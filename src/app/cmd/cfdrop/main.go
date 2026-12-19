package main

import (
	"fmt"
	"os"
	"strings"

	"dev.cfdrop/app/internal/cloudflare"
	"dev.cfdrop/app/internal/config"
	"dev.cfdrop/app/internal/server"
	"dev.cfdrop/app/internal/singleinstance"
	"dev.cfdrop/app/internal/webview"
)

func extractArgPaths(args []string) []string {
	var paths []string
	for _, a := range args {
		trimmed := strings.TrimSpace(a)
		if trimmed == "" || strings.HasPrefix(trimmed, "-") {
			continue
		}
		paths = append(paths, trimmed)
	}
	return paths
}

func main() {
	for _, arg := range os.Args[1:] {
		if arg == "-v" || arg == "--version" {
			fmt.Printf("%s (cfdrop) v%s\n", config.AppDisplayName, config.GatewayVersion)
			return
		}
	}

	initialPaths := extractArgPaths(os.Args[1:])
	if singleinstance.TryForward(initialPaths) {
		return
	}

	var wv webview.Handle
	svc := cloudflare.NewCoreService(config.LoadOptions{}, "", func(url string) error {
		if wv != nil {
			return wv.OpenExternal(url)
		}
		return nil
	})

	bridge, err := server.NewBridge(svc, server.NativeHooks{})
	if err != nil {
		fmt.Fprintf(os.Stderr, "failed to initialize bridge: %v\n", err)
		os.Exit(1)
	}

	if _, err := bridge.Start(); err != nil {
		fmt.Fprintf(os.Stderr, "failed to start local server: %v\n", err)
		os.Exit(1)
	}
	defer bridge.Close()

	if len(initialPaths) > 0 {
		bridge.EnqueueExternalFiles(initialPaths, true)
	}

	wv, err = webview.New(webview.Options{
		Title:     config.AppDisplayName,
		URL:       bridge.EntryURL(),
		Width:     1140,
		Height:    780,
		MinWidth:  780,
		MinHeight: 600,
		OnFilesDropped: func(paths []string) {
			bridge.EnqueueExternalFiles(paths, true)
			if wv != nil {
				wv.Focus()
			}
		},
		OnDragStateChanged: func(active bool) {
			if wv == nil {
				return
			}
			flag := "false"
			if active {
				flag = "true"
			}
			wv.EvalJS("window.dispatchEvent(new CustomEvent('cfdrop-native-drag',{detail:" + flag + "}))")
		},
	})
	if err != nil {
		fmt.Fprintf(os.Stderr, "failed to initialize native window: %v\n", err)
		os.Exit(1)
	}

	bridge.Hooks = server.NativeHooks{
		PickFiles:    wv.PickFiles,
		CopyText:     wv.CopyText,
		OpenExternal: wv.OpenExternal,
	}

	stopInstance, err := singleinstance.Listen(func(msg singleinstance.Message) {
		if len(msg.Paths) > 0 {
			bridge.EnqueueExternalFiles(msg.Paths, true)
		}
		if msg.Focus {
			wv.Focus()
		}
	})
	if err == nil {
		defer stopInstance()
	}

	if err := wv.Run(); err != nil {
		fmt.Fprintf(os.Stderr, "native runtime error: %v\n", err)
		os.Exit(1)
	}
}
