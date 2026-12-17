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
	"dev.cfdrop/app/internal/config"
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

	uiFS        fs.FS
	mu          sync.Mutex
	pendingOS   []StagedUploadFile
	sseClients  map[chan []StagedUploadFile]struct{}
	listener    net.Listener
	httpServer  *http.Server
	baseURL     string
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

func (b *Bridge) handleAPI(w http.ResponseWriter, r *http.Request) {
	p := r.URL.Path
	m := r.Method

	switch {
	case m == http.MethodGet && p == "/api/runtime":
		sendJSON(w, http.StatusOK, RuntimeInfo{
			Platform:                 "desktop",
			OS:                       mappedOSName(),
			Version:                  config.GatewayVersion,
			SupportsOpenWith:         true,
			SupportsNativeFilePicker: b.Hooks.PickFiles != nil,
		})

	case m == http.MethodGet && p == "/api/config":
		snap, err := b.Service.GetSafeConfig()
		if err != nil {
			sendError(w, http.StatusInternalServerError, err)
			return
		}
		sendJSON(w, http.StatusOK, snap)

	case m == http.MethodPatch && p == "/api/config":
		var patch config.SettingsUpdateInput
		if err := json.NewDecoder(io.LimitReader(r.Body, 1024*1024)).Decode(&patch); err != nil {
			sendError(w, http.StatusBadRequest, err)
			return
		}
		snap, err := b.Service.UpdateSettings(patch)
		if err != nil {
			sendError(w, http.StatusBadRequest, err)
			return
		}
		sendJSON(w, http.StatusOK, snap)

	case m == http.MethodPost && p == "/api/connection/verify":
		diag, err := b.Service.VerifyConnection()
		if err != nil {
			sendError(w, http.StatusBadRequest, err)
			return
		}
		sendJSON(w, http.StatusOK, diag)

	case m == http.MethodGet && p == "/api/accounts":
		list, err := b.Service.ListAccounts()
		if err != nil {
			sendError(w, http.StatusBadRequest, err)
			return
		}
		sendJSON(w, http.StatusOK, list)

	case m == http.MethodGet && p == "/api/workers":
		res, err := b.Service.ListWorkers()
		if err != nil {
			sendError(w, http.StatusInternalServerError, err)
			return
		}
		sendJSON(w, http.StatusOK, res)

	case m == http.MethodPost && p == "/api/auth/oauth/pkce":
		var body struct {
			ClientID string `json:"clientId"`
		}
		_ = json.NewDecoder(io.LimitReader(r.Body, 64*1024)).Decode(&body)
		res, err := b.Service.LoginWithBrowserPkce(r.Context(), body.ClientID)
		if err != nil {
			sendError(w, http.StatusBadRequest, err)
			return
		}
		sendJSON(w, http.StatusOK, res)

	case m == http.MethodPost && p == "/api/auth/oauth/device/start":
		var body struct {
			ClientID string `json:"clientId"`
		}
		_ = json.NewDecoder(io.LimitReader(r.Body, 64*1024)).Decode(&body)
		res, err := b.Service.StartDeviceFlow(body.ClientID)
		if err != nil {
			sendError(w, http.StatusBadRequest, err)
			return
		}
		sendJSON(w, http.StatusOK, res)

	case m == http.MethodGet && strings.HasPrefix(p, "/api/auth/oauth/device/status/"):
		sessID, _ := url.PathUnescape(strings.TrimPrefix(p, "/api/auth/oauth/device/status/"))
		sendJSON(w, http.StatusOK, b.Service.PollDeviceFlow(sessID))

	case m == http.MethodPost && strings.HasPrefix(p, "/api/auth/oauth/device/cancel/"):
		sessID, _ := url.PathUnescape(strings.TrimPrefix(p, "/api/auth/oauth/device/cancel/"))
		b.Service.CancelDeviceFlow(sessID)
		sendJSON(w, http.StatusOK, map[string]bool{"ok": true})

	case m == http.MethodPost && p == "/api/auth/logout":
		snap, err := b.Service.Logout()
		if err != nil {
			sendError(w, http.StatusInternalServerError, err)
			return
		}
		sendJSON(w, http.StatusOK, snap)

	case m == http.MethodPost && p == "/api/upload":
		rawMeta := r.Header.Get("X-cfdrop-Meta")
		if rawMeta == "" {
			sendError(w, http.StatusBadRequest, fmt.Errorf("missing X-cfdrop-Meta header"))
			return
		}
		decodedMeta, err := url.PathUnescape(rawMeta)
		if err != nil {
			sendError(w, http.StatusBadRequest, err)
			return
		}
		var meta struct {
			FileName    string `json:"fileName"`
			LocalPath   string `json:"localPath"`
			ContentType string `json:"contentType"`
			WorkerName  string `json:"workerName"`
			Slug        string `json:"slug"`
			Cache       string `json:"cache"`
			Expires     string `json:"expires"`
			Password    string `json:"password"`
			Track       *bool  `json:"track"`
			Storage     string `json:"storage"`
			ForceDeploy bool   `json:"forceDeploy"`
		}
		if err := json.Unmarshal([]byte(decodedMeta), &meta); err != nil {
			sendError(w, http.StatusBadRequest, err)
			return
		}

		var content []byte
		if meta.LocalPath == "" {
			limited := io.LimitReader(r.Body, MaxUploadBytes+1)
			buf, err := io.ReadAll(limited)
			if err != nil {
				sendError(w, http.StatusBadRequest, err)
				return
			}
			if len(buf) > MaxUploadBytes {
				sendError(w, http.StatusRequestEntityTooLarge, fmt.Errorf("payload exceeds maximum allowed size"))
				return
			}
			content = buf
		}

		w.Header().Set("Content-Type", "application/x-ndjson; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		flusher, _ := w.(http.Flusher)

		res, err := b.Service.Upload(meta.WorkerName, cloudflare.UploadInput{
			FileName:    meta.FileName,
			LocalPath:   meta.LocalPath,
			Content:     content,
			ContentType: meta.ContentType,
			Slug:        meta.Slug,
			Cache:       meta.Cache,
			Expires:     meta.Expires,
			Password:    meta.Password,
			Track:       meta.Track,
			Storage:     meta.Storage,
			ForceDeploy: meta.ForceDeploy,
			OnProgress: func(ev cloudflare.ProgressEvent) {
				writeNDJSON(w, flusher, map[string]any{"type": "progress", "event": ev})
			},
		})
		if err != nil {
			writeNDJSON(w, flusher, map[string]any{"type": "error", "error": err.Error()})
			return
		}
		writeNDJSON(w, flusher, map[string]any{"type": "result", "data": res})

	case m == http.MethodPost && p == "/api/deploy":
		var body struct {
			WorkerName       string `json:"workerName"`
			RotateAuthSecret bool   `json:"rotateAuthSecret"`
		}
		_ = json.NewDecoder(io.LimitReader(r.Body, 64*1024)).Decode(&body)
		w.Header().Set("Content-Type", "application/x-ndjson; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		flusher, _ := w.(http.Flusher)

		res, err := b.Service.DeployWorker(body.WorkerName, body.RotateAuthSecret, func(ev cloudflare.ProgressEvent) {
			writeNDJSON(w, flusher, map[string]any{"type": "progress", "event": ev})
		})
		if err != nil {
			writeNDJSON(w, flusher, map[string]any{"type": "error", "error": err.Error()})
			return
		}
		writeNDJSON(w, flusher, map[string]any{"type": "result", "data": res})

	case m == http.MethodGet && p == "/api/history":
		items, err := b.Service.GetUploadHistory()
		if err != nil {
			sendError(w, http.StatusInternalServerError, err)
			return
		}
		sendJSON(w, http.StatusOK, items)

	case m == http.MethodDelete && p == "/api/history":
		if err := b.Service.ClearUploadHistory(); err != nil {
			sendError(w, http.StatusInternalServerError, err)
			return
		}
		sendJSON(w, http.StatusOK, map[string]bool{"ok": true})

	case m == http.MethodGet && p == "/api/files":
		worker := r.URL.Query().Get("worker")
		res, err := b.Service.ListHostedFiles(worker)
		if err != nil {
			sendError(w, http.StatusBadRequest, err)
			return
		}
		sendJSON(w, http.StatusOK, res)

	case m == http.MethodGet && p == "/api/files/stats":
		slug := r.URL.Query().Get("slug")
		if slug == "" {
			sendError(w, http.StatusBadRequest, fmt.Errorf("missing slug query parameter"))
			return
		}
		res, err := b.Service.GetFileStats(slug)
		if err != nil {
			sendError(w, http.StatusBadRequest, err)
			return
		}
		sendJSON(w, http.StatusOK, res)

	case m == http.MethodDelete && p == "/api/files":
		slug := r.URL.Query().Get("slug")
		if slug == "" {
			sendError(w, http.StatusBadRequest, fmt.Errorf("missing slug query parameter"))
			return
		}
		deleted, normSlug, err := b.Service.DeleteHostedFile(slug)
		if err != nil {
			sendError(w, http.StatusBadRequest, err)
			return
		}
		sendJSON(w, http.StatusOK, map[string]any{"deleted": deleted, "slug": normSlug})

	case m == http.MethodPost && p == "/api/native/pick-files":
		if b.Hooks.PickFiles == nil {
			sendJSON(w, http.StatusOK, []StagedUploadFile{})
			return
		}
		paths, err := b.Hooks.PickFiles()
		if err != nil {
			sendError(w, http.StatusInternalServerError, err)
			return
		}
		sendJSON(w, http.StatusOK, InspectLocalFiles(paths, false))

	case m == http.MethodPost && p == "/api/native/copy":
		var body struct {
			Text string `json:"text"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 256*1024)).Decode(&body); err != nil {
			sendError(w, http.StatusBadRequest, err)
			return
		}
		if b.Hooks.CopyText == nil {
			sendError(w, http.StatusNotImplemented, fmt.Errorf("native clipboard unavailable"))
			return
		}
		if err := b.Hooks.CopyText(body.Text); err != nil {
			sendError(w, http.StatusInternalServerError, err)
			return
		}
		sendJSON(w, http.StatusOK, map[string]bool{"ok": true})

	case m == http.MethodPost && p == "/api/native/open-external":
		var body struct {
			URL string `json:"url"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 16*1024)).Decode(&body); err != nil {
			sendError(w, http.StatusBadRequest, err)
			return
		}
		if !isSafeExternalURL(body.URL) {
			sendError(w, http.StatusBadRequest, fmt.Errorf("only http:// and https:// URLs can be opened"))
			return
		}
		if b.Hooks.OpenExternal != nil {
			if err := b.Hooks.OpenExternal(body.URL); err != nil {
				sendError(w, http.StatusInternalServerError, err)
				return
			}
		}
		sendJSON(w, http.StatusOK, map[string]bool{"ok": true})

	case m == http.MethodGet && p == "/api/native/open-with/consume":
		b.mu.Lock()
		items := b.pendingOS
		b.pendingOS = nil
		b.mu.Unlock()
		if items == nil {
			items = []StagedUploadFile{}
		}
		sendJSON(w, http.StatusOK, items)

	case m == http.MethodGet && p == "/api/native/events":
		flusher, ok := w.(http.Flusher)
		if !ok {
			sendError(w, http.StatusInternalServerError, fmt.Errorf("streaming unsupported"))
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Connection", "keep-alive")

		ch := make(chan []StagedUploadFile, 8)
		b.mu.Lock()
		b.sseClients[ch] = struct{}{}
		b.mu.Unlock()
		defer func() {
			b.mu.Lock()
			delete(b.sseClients, ch)
			b.mu.Unlock()
		}()

		_, _ = io.WriteString(w, ": connected\n\n")
		flusher.Flush()

		for {
			select {
			case <-r.Context().Done():
				return
			case files := <-ch:
				raw, _ := json.Marshal(files)
				_, _ = fmt.Fprintf(w, "event: external-files\ndata: %s\n\n", raw)
				flusher.Flush()
			}
		}

	default:
		sendError(w, http.StatusNotFound, fmt.Errorf("not found: %s %s", m, p))
	}
}
