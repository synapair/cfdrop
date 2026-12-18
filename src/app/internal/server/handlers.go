package server

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"

	"dev.cfdrop/app/internal/cloudflare"
	"dev.cfdrop/app/internal/config"
)

func decodeJSON(r *http.Request, maxBytes int64, dst any) error {
	return json.NewDecoder(io.LimitReader(r.Body, maxBytes)).Decode(dst)
}

func streamNDJSON(w http.ResponseWriter, run func(onProgress func(cloudflare.ProgressEvent)) (any, error)) {
	w.Header().Set("Content-Type", "application/x-ndjson; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	flusher, _ := w.(http.Flusher)

	res, err := run(func(ev cloudflare.ProgressEvent) {
		writeNDJSON(w, flusher, map[string]any{"type": "progress", "event": ev})
	})
	if err != nil {
		writeNDJSON(w, flusher, map[string]any{"type": "error", "error": err.Error()})
		return
	}
	writeNDJSON(w, flusher, map[string]any{"type": "result", "data": res})
}

func (b *Bridge) handleAPI(w http.ResponseWriter, r *http.Request) {
	p := r.URL.Path
	m := r.Method

	switch {
	case b.handleConfigAPI(w, r, m, p):
	case b.handleAuthAPI(w, r, m, p):
	case m == http.MethodPost && p == "/api/upload":
		b.handleUpload(w, r)
	case m == http.MethodPost && p == "/api/deploy":
		b.handleDeploy(w, r)
	case b.handleFilesAPI(w, r, m, p):
	case b.handleNativeAPI(w, r, m, p):
	default:
		sendError(w, http.StatusNotFound, fmt.Errorf("not found: %s %s", m, p))
	}
}

func (b *Bridge) handleConfigAPI(w http.ResponseWriter, r *http.Request, m, p string) bool {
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
			return true
		}
		sendJSON(w, http.StatusOK, snap)
	case m == http.MethodPatch && p == "/api/config":
		var patch config.SettingsUpdateInput
		if err := decodeJSON(r, 1024*1024, &patch); err != nil {
			sendError(w, http.StatusBadRequest, err)
			return true
		}
		snap, err := b.Service.UpdateSettings(patch)
		if err != nil {
			sendError(w, http.StatusBadRequest, err)
			return true
		}
		sendJSON(w, http.StatusOK, snap)
	case m == http.MethodPost && p == "/api/connection/verify":
		diag, err := b.Service.VerifyConnection()
		if err != nil {
			sendError(w, http.StatusBadRequest, err)
			return true
		}
		sendJSON(w, http.StatusOK, diag)
	case m == http.MethodGet && p == "/api/accounts":
		list, err := b.Service.ListAccounts()
		if err != nil {
			sendError(w, http.StatusBadRequest, err)
			return true
		}
		sendJSON(w, http.StatusOK, list)
	case m == http.MethodGet && p == "/api/workers":
		res, err := b.Service.ListWorkers()
		if err != nil {
			sendError(w, http.StatusInternalServerError, err)
			return true
		}
		sendJSON(w, http.StatusOK, res)
	default:
		return false
	}
	return true
}

func (b *Bridge) handleAuthAPI(w http.ResponseWriter, r *http.Request, m, p string) bool {
	switch {
	case m == http.MethodPost && p == "/api/auth/oauth/pkce":
		var body struct {
			ClientID string `json:"clientId"`
		}
		_ = decodeJSON(r, 64*1024, &body)
		res, err := b.Service.LoginWithBrowserPkce(r.Context(), body.ClientID)
		if err != nil {
			sendError(w, http.StatusBadRequest, err)
			return true
		}
		sendJSON(w, http.StatusOK, res)
	case m == http.MethodPost && p == "/api/auth/oauth/device/start":
		var body struct {
			ClientID string `json:"clientId"`
		}
		_ = decodeJSON(r, 64*1024, &body)
		res, err := b.Service.StartDeviceFlow(body.ClientID)
		if err != nil {
			sendError(w, http.StatusBadRequest, err)
			return true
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
			return true
		}
		sendJSON(w, http.StatusOK, snap)
	default:
		return false
	}
	return true
}

func (b *Bridge) handleUpload(w http.ResponseWriter, r *http.Request) {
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
		buf, err := io.ReadAll(io.LimitReader(r.Body, MaxUploadBytes+1))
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

	streamNDJSON(w, func(onProgress func(cloudflare.ProgressEvent)) (any, error) {
		return b.Service.Upload(meta.WorkerName, cloudflare.UploadInput{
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
			OnProgress:  onProgress,
		})
	})
}

func (b *Bridge) handleDeploy(w http.ResponseWriter, r *http.Request) {
	var body struct {
		WorkerName       string `json:"workerName"`
		RotateAuthSecret bool   `json:"rotateAuthSecret"`
	}
	_ = decodeJSON(r, 64*1024, &body)
	streamNDJSON(w, func(onProgress func(cloudflare.ProgressEvent)) (any, error) {
		return b.Service.DeployWorker(body.WorkerName, body.RotateAuthSecret, onProgress)
	})
}

func (b *Bridge) handleFilesAPI(w http.ResponseWriter, r *http.Request, m, p string) bool {
	switch {
	case m == http.MethodGet && p == "/api/history":
		items, err := b.Service.GetUploadHistory()
		if err != nil {
			sendError(w, http.StatusInternalServerError, err)
			return true
		}
		sendJSON(w, http.StatusOK, items)
	case m == http.MethodDelete && p == "/api/history":
		if err := b.Service.ClearUploadHistory(); err != nil {
			sendError(w, http.StatusInternalServerError, err)
			return true
		}
		sendJSON(w, http.StatusOK, map[string]bool{"ok": true})
	case m == http.MethodGet && p == "/api/files":
		res, err := b.Service.ListHostedFiles(r.URL.Query().Get("worker"))
		if err != nil {
			sendError(w, http.StatusBadRequest, err)
			return true
		}
		sendJSON(w, http.StatusOK, res)
	case m == http.MethodGet && p == "/api/files/stats":
		slug := r.URL.Query().Get("slug")
		if slug == "" {
			sendError(w, http.StatusBadRequest, fmt.Errorf("missing slug query parameter"))
			return true
		}
		res, err := b.Service.GetFileStats(slug)
		if err != nil {
			sendError(w, http.StatusBadRequest, err)
			return true
		}
		sendJSON(w, http.StatusOK, res)
	case m == http.MethodDelete && p == "/api/files":
		slug := r.URL.Query().Get("slug")
		if slug == "" {
			sendError(w, http.StatusBadRequest, fmt.Errorf("missing slug query parameter"))
			return true
		}
		deleted, normSlug, err := b.Service.DeleteHostedFile(slug)
		if err != nil {
			sendError(w, http.StatusBadRequest, err)
			return true
		}
		sendJSON(w, http.StatusOK, map[string]any{"deleted": deleted, "slug": normSlug})
	default:
		return false
	}
	return true
}

func (b *Bridge) handleNativeAPI(w http.ResponseWriter, r *http.Request, m, p string) bool {
	switch {
	case m == http.MethodPost && p == "/api/native/pick-files":
		if b.Hooks.PickFiles == nil {
			sendJSON(w, http.StatusOK, []StagedUploadFile{})
			return true
		}
		paths, err := b.Hooks.PickFiles()
		if err != nil {
			sendError(w, http.StatusInternalServerError, err)
			return true
		}
		sendJSON(w, http.StatusOK, InspectLocalFiles(paths, false))
	case m == http.MethodPost && p == "/api/native/copy":
		var body struct {
			Text string `json:"text"`
		}
		if err := decodeJSON(r, 256*1024, &body); err != nil {
			sendError(w, http.StatusBadRequest, err)
			return true
		}
		if b.Hooks.CopyText == nil {
			sendError(w, http.StatusNotImplemented, fmt.Errorf("native clipboard unavailable"))
			return true
		}
		if err := b.Hooks.CopyText(body.Text); err != nil {
			sendError(w, http.StatusInternalServerError, err)
			return true
		}
		sendJSON(w, http.StatusOK, map[string]bool{"ok": true})
	case m == http.MethodPost && p == "/api/native/open-external":
		var body struct {
			URL string `json:"url"`
		}
		if err := decodeJSON(r, 16*1024, &body); err != nil {
			sendError(w, http.StatusBadRequest, err)
			return true
		}
		if !isSafeExternalURL(body.URL) {
			sendError(w, http.StatusBadRequest, fmt.Errorf("only http:// and https:// URLs can be opened"))
			return true
		}
		if b.Hooks.OpenExternal != nil {
			if err := b.Hooks.OpenExternal(body.URL); err != nil {
				sendError(w, http.StatusInternalServerError, err)
				return true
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
		b.handleNativeEvents(w, r)
	default:
		return false
	}
	return true
}

func (b *Bridge) handleNativeEvents(w http.ResponseWriter, r *http.Request) {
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
}
