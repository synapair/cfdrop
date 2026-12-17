//go:build (!darwin && !windows && !linux) || (darwin && !cgo) || (linux && !cgo)

package webview

import (
	"os"
	"os/exec"
	"os/signal"
	"runtime"
	"strings"
	"syscall"
)

type fallbackWebView struct {
	opts Options
	done chan struct{}
}

func New(opts Options) (Handle, error) {
	return &fallbackWebView{
		opts: opts,
		done: make(chan struct{}),
	}, nil
}

func (f *fallbackWebView) Run() error {
	_ = f.OpenExternal(f.opts.URL)
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, os.Interrupt, syscall.SIGTERM)
	select {
	case <-sig:
	case <-f.done:
	}
	return nil
}

func (f *fallbackWebView) Focus()             {}
func (f *fallbackWebView) EvalJS(_ string)    {}
func (f *fallbackWebView) PickFiles() ([]string, error) { return []string{}, nil }

func (f *fallbackWebView) CopyText(text string) error {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		cmd = exec.Command("pbcopy")
	default:
		if _, err := exec.LookPath("wl-copy"); err == nil {
			cmd = exec.Command("wl-copy")
		} else if _, err := exec.LookPath("xclip"); err == nil {
			cmd = exec.Command("xclip", "-selection", "clipboard")
		} else {
			cmd = exec.Command("xsel", "--clipboard", "--input")
		}
	}
	cmd.Stdin = strings.NewReader(text)
	return cmd.Run()
}

func (f *fallbackWebView) OpenExternal(rawURL string) error {
	if runtime.GOOS == "darwin" {
		return exec.Command("open", rawURL).Start()
	}
	return exec.Command("xdg-open", rawURL).Start()
}

func (f *fallbackWebView) Quit() {
	select {
	case <-f.done:
	default:
		close(f.done)
	}
}
