package singleinstance

import (
	"os"
	"testing"
	"time"
)

func TestListenAndTryForward(t *testing.T) {
	tempDir, err := os.MkdirTemp("/tmp", "cfd-si-")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(tempDir) })
	t.Setenv("XDG_RUNTIME_DIR", tempDir)
	t.Setenv("LOCALAPPDATA", tempDir)

	if TryForward([]string{"/tmp/not-listening.txt"}) {
		t.Fatal("expected TryForward to return false when no instance is listening")
	}

	received := make(chan Message, 1)
	cleanup, err := Listen(func(msg Message) {
		received <- msg
	})
	if err != nil {
		t.Fatalf("Listen failed: %v", err)
	}
	defer cleanup()

	expected := []string{"/tmp/sample.txt", "/tmp/photo.png"}
	if !TryForward(expected) {
		t.Fatal("expected TryForward to succeed while listener is active")
	}

	select {
	case msg := <-received:
		if !msg.Focus {
			t.Fatal("expected Focus=true on forwarded message")
		}
		if len(msg.Paths) != 2 || msg.Paths[0] != expected[0] || msg.Paths[1] != expected[1] {
			t.Fatalf("unexpected forwarded paths: %+v", msg.Paths)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for forwarded single-instance message")
	}

	cleanup()
	if TryForward([]string{"/tmp/after-cleanup.txt"}) {
		t.Fatal("expected TryForward to return false after listener cleanup")
	}
}
