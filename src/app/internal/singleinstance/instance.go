package singleinstance

import (
	"bufio"
	"encoding/json"
	"net"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

type Message struct {
	Paths []string `json:"paths,omitempty"`
	Focus bool     `json:"focus,omitempty"`
}

func lockEndpointPath() string {
	if runtime.GOOS == "windows" {
		base := os.Getenv("LOCALAPPDATA")
		if base == "" {
			base = os.TempDir()
		}
		return filepath.Join(base, "cfdrop", "cfdrop.port")
	}
	if xdg := strings.TrimSpace(os.Getenv("XDG_RUNTIME_DIR")); xdg != "" {
		return filepath.Join(xdg, "cfdrop.sock")
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".config", "cfdrop", "cfdrop.sock")
}

// TryForward attempts to connect to an already-running instance and forward argv paths.
// Returns true if an existing instance accepted the message.
func TryForward(paths []string) bool {
	endpoint := lockEndpointPath()
	var conn net.Conn
	var err error

	if runtime.GOOS == "windows" {
		raw, readErr := os.ReadFile(endpoint)
		if readErr != nil {
			return false
		}
		addr := strings.TrimSpace(string(raw))
		if addr == "" {
			return false
		}
		conn, err = net.DialTimeout("tcp", addr, 500*time.Millisecond)
	} else {
		conn, err = net.DialTimeout("unix", endpoint, 500*time.Millisecond)
	}
	if err != nil {
		return false
	}
	defer conn.Close()

	payload, _ := json.Marshal(Message{Paths: paths, Focus: true})
	_, _ = conn.Write(append(payload, '\n'))
	return true
}

// Listen starts the single-instance listener and invokes handler whenever another instance forwards files.
func Listen(handler func(Message)) (func(), error) {
	endpoint := lockEndpointPath()
	if err := os.MkdirAll(filepath.Dir(endpoint), 0o755); err != nil {
		return func() {}, err
	}

	var ln net.Listener
	var err error
	if runtime.GOOS == "windows" {
		ln, err = net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			return func() {}, err
		}
		_ = os.WriteFile(endpoint, []byte(ln.Addr().String()), 0o600)
	} else {
		_ = os.Remove(endpoint)
		ln, err = net.Listen("unix", endpoint)
		if err != nil {
			return func() {}, err
		}
		_ = os.Chmod(endpoint, 0o600)
	}

	go func() {
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			go func(c net.Conn) {
				defer c.Close()
				scanner := bufio.NewScanner(c)
				if scanner.Scan() {
					var msg Message
					if json.Unmarshal(scanner.Bytes(), &msg) == nil && handler != nil {
						handler(msg)
					}
				}
			}(conn)
		}
	}()

	cleanup := func() {
		_ = ln.Close()
		_ = os.Remove(endpoint)
	}
	return cleanup, nil
}
