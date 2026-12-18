package server

import (
	"crypto/subtle"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"dev.cfdrop/app/internal/assets"
	"dev.cfdrop/app/internal/cloudflare"
	"dev.cfdrop/app/internal/crypto"
	"dev.cfdrop/app/internal/mime"
)

const MaxUploadBytes = 300 * 1024 * 1024

type StagedUploadFile struct {
	ID           string `json:"id"`
	FileName     string `json:"fileName"`
	Size         int64  `json:"size"`
	ContentType  string `json:"contentType"`
	LocalPath    string `json:"localPath,omitempty"`
	OpenedFromOS bool   `json:"openedFromOs,omitempty"`
}

type RuntimeInfo struct {
	Platform                 string `json:"platform"`
	OS                       string `json:"os"`
	Version                  string `json:"version"`
	SupportsOpenWith         bool   `json:"supportsOpenWith"`
	SupportsNativeFilePicker bool   `json:"supportsNativeFilePicker"`
}

type NativeHooks struct {
	PickFiles    func() ([]string, error)
	CopyText     func(text string) error
	OpenExternal func(url string) error
}

type Bridge struct {
	Service   *cloudflare.CoreService
	Hooks     NativeHooks
	AuthToken string

	uiFS       fs.FS
	mu         sync.Mutex
	pendingOS  []StagedUploadFile
	sseClients map[chan []StagedUploadFile]struct{}
	listener   net.Listener
	httpServer *http.Server
	baseURL    string
}

func NewBridge(service *cloudflare.CoreService, hooks NativeHooks) (*Bridge, error) {
	tok, err := crypto.GenerateRandomSecret(24)
	if err != nil {
		return nil, err
	}
	uiFS, err := assets.UIFS()
	if err != nil {
		return nil, err
	}
	return &Bridge{
		Service:    service,
		Hooks:      hooks,
		AuthToken:  tok,
		uiFS:       uiFS,
		sseClients: make(map[chan []StagedUploadFile]struct{}),
	}, nil
}

func InspectLocalFiles(paths []string, openedFromOS bool) []StagedUploadFile {
	out := make([]StagedUploadFile, 0, len(paths))
	seen := map[string]bool{}
	for idx, raw := range paths {
		trimmed := strings.TrimSpace(raw)
		if trimmed == "" || strings.HasPrefix(trimmed, "-") {
			continue
		}
		if strings.HasPrefix(strings.ToLower(trimmed), "file://") {
			if u, err := url.Parse(trimmed); err == nil {
				trimmed = u.Path
			}
		}
		abs, err := filepath.Abs(trimmed)
		if err != nil || seen[abs] {
			continue
		}
		info, err := os.Stat(abs)
		if err != nil || info.IsDir() {
			continue
		}
		seen[abs] = true
		name := filepath.Base(abs)
		out = append(out, StagedUploadFile{
			ID:           fmt.Sprintf("%d-%d-%s", time.Now().UnixNano(), idx, name),
			FileName:     name,
			Size:         info.Size(),
			ContentType:  mime.DetectMimeType(name),
			LocalPath:    abs,
			OpenedFromOS: openedFromOS,
		})
	}
	return out
}

func (b *Bridge) EnqueueExternalFiles(paths []string, openedFromOS bool) {
	staged := InspectLocalFiles(paths, openedFromOS)
	if len(staged) == 0 {
		return
	}
	b.mu.Lock()
	if len(b.sseClients) == 0 {
		b.pendingOS = append(b.pendingOS, staged...)
		b.mu.Unlock()
		return
	}
	clients := make([]chan []StagedUploadFile, 0, len(b.sseClients))
	for ch := range b.sseClients {
		clients = append(clients, ch)
	}
	b.mu.Unlock()

	for _, ch := range clients {
		select {
		case ch <- staged:
		default:
		}
	}
}

func (b *Bridge) Start() (string, error) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return "", err
	}
	b.listener = ln
	b.baseURL = "http://" + ln.Addr().String()
	b.httpServer = &http.Server{Handler: b.Handler()}
	go func() {
		_ = b.httpServer.Serve(ln)
	}()
	return b.baseURL, nil
}

func (b *Bridge) Close() error {
	if b.httpServer != nil {
		return b.httpServer.Close()
	}
	return nil
}

func (b *Bridge) BaseURL() string {
	return b.baseURL
}

func (b *Bridge) EntryURL() string {
	return b.baseURL + "/?token=" + url.QueryEscape(b.AuthToken)
}

func (b *Bridge) authorize(r *http.Request) bool {
	if b.AuthToken == "" {
		return true
	}
	provided := r.Header.Get("X-cfdrop-Token")
	if provided == "" {
		provided = r.URL.Query().Get("token")
	}
	return subtle.ConstantTimeCompare([]byte(provided), []byte(b.AuthToken)) == 1
}

func sendJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func sendError(w http.ResponseWriter, status int, err error) {
	msg := ""
	if err != nil {
		msg = err.Error()
	}
	sendJSON(w, status, map[string]string{"error": msg})
}

func writeNDJSON(w http.ResponseWriter, flusher http.Flusher, frame any) {
	raw, _ := json.Marshal(frame)
	_, _ = w.Write(append(raw, '\n'))
	if flusher != nil {
		flusher.Flush()
	}
}

func mappedOSName() string {
	switch runtime.GOOS {
	case "darwin":
		return "darwin"
	case "windows":
		return "win32"
	default:
		return "linux"
	}
}

func isSafeExternalURL(raw string) bool {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return false
	}
	return u.Scheme == "https" || u.Scheme == "http"
}

func (b *Bridge) Handler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := r.URL.Path
		if strings.HasPrefix(p, "/api/") {
			if !b.authorize(r) {
				sendError(w, http.StatusUnauthorized, fmt.Errorf("unauthorized local API request"))
				return
			}
			b.handleAPI(w, r)
			return
		}
		b.serveStatic(w, r)
	})
}

func (b *Bridge) serveStatic(w http.ResponseWriter, r *http.Request) {
	clean := strings.TrimPrefix(r.URL.Path, "/")
	if clean == "" {
		clean = "index.html"
	}
	clean = filepath.ToSlash(filepath.Clean(clean))
	if strings.HasPrefix(clean, "..") {
		http.NotFound(w, r)
		return
	}

	data, err := fs.ReadFile(b.uiFS, clean)
	if err != nil {
		if filepath.Ext(clean) == "" {
			clean = "index.html"
			data, err = fs.ReadFile(b.uiFS, clean)
		}
		if err != nil {
			http.NotFound(w, r)
			return
		}
	}

	ct := mime.DetectMimeType(clean)
	w.Header().Set("Content-Type", ct)
	if clean == "index.html" {
		w.Header().Set("Cache-Control", "no-store")
		injected := strings.Replace(
			string(data),
			"<head>",
			fmt.Sprintf(`<head><meta name="cfdrop-token" content="%s" />`, b.AuthToken),
			1,
		)
		_, _ = io.WriteString(w, injected)
		return
	}
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	_, _ = w.Write(data)
}
