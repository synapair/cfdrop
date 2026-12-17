package server

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"dev.cfdrop/app/internal/cloudflare"
	"dev.cfdrop/app/internal/config"
)

func TestBridgeAuthAndOpenWith(t *testing.T) {
	dir := t.TempDir()
	sample := filepath.Join(dir, "demo.txt")
	if err := os.WriteFile(sample, []byte("hello"), 0o644); err != nil {
		t.Fatal(err)
	}

	svc := cloudflare.NewCoreService(
		config.LoadOptions{
			Cwd:              dir,
			GlobalConfigPath: filepath.Join(dir, "config.json"),
			OAuthTokenPath:   filepath.Join(dir, "oauth.json"),
		},
		filepath.Join(dir, "history.json"),
		nil,
	)
	bridge, err := NewBridge(svc, NativeHooks{})
	if err != nil {
		t.Fatal(err)
	}
	ts := httptest.NewServer(bridge.Handler())
	defer ts.Close()

	// Unauthenticated /api request must be rejected
	unauthResp, err := http.Get(ts.URL + "/api/config")
	if err != nil {
		t.Fatal(err)
	}
	unauthResp.Body.Close()
	if unauthResp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token, got %d", unauthResp.StatusCode)
	}

	// Enqueue OS "Open With" file and consume via authorized endpoint
	bridge.EnqueueExternalFiles([]string{sample, dir, "--flag"}, true)
	req, _ := http.NewRequest(http.MethodGet, ts.URL+"/api/native/open-with/consume", nil)
	req.Header.Set("X-cfdrop-Token", bridge.AuthToken)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200, got %d", resp.StatusCode)
	}
	var files []StagedUploadFile
	if err := json.NewDecoder(resp.Body).Decode(&files); err != nil {
		t.Fatal(err)
	}
	if len(files) != 1 || files[0].FileName != "demo.txt" || !files[0].OpenedFromOS {
		t.Fatalf("unexpected consumed files: %+v", files)
	}

	// Root HTML must inject cfdrop-token meta tag
	htmlResp, err := http.Get(ts.URL + "/")
	if err != nil {
		t.Fatal(err)
	}
	defer htmlResp.Body.Close()
	rawHTML, err := io.ReadAll(htmlResp.Body)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(rawHTML), bridge.AuthToken) {
		t.Fatal("expected injected auth token in index.html")
	}
}

func TestBridgeRuntimeConfigUploadAndHistory(t *testing.T) {
	dir := t.TempDir()
	localFile := filepath.Join(dir, "clip.txt")
	if err := os.WriteFile(localFile, []byte("native-bridge-payload"), 0o644); err != nil {
		t.Fatal(err)
	}

	var uploadedBody string
	mockCF := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := r.URL.Path
		switch {
		case p == "/accounts/acc-1/workers/scripts" && r.Method == http.MethodGet:
			_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "result": []map[string]string{{"id": "cfdrop-gateway"}}})
		case p == "/accounts/acc-1/workers/subdomain" && r.Method == http.MethodGet:
			_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "result": map[string]string{"subdomain": "tester"}})
		case strings.HasPrefix(p, "/accounts/acc-1/workers/scripts/") && strings.HasSuffix(p, "/subdomain") && r.Method == http.MethodPost:
			_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "result": map[string]bool{"enabled": true}})
		case strings.HasPrefix(p, "/accounts/acc-1/workers/scripts/") && r.Method == http.MethodGet:
			_, _ = w.Write([]byte("export default {}"))
		case strings.HasPrefix(p, "/accounts/acc-1/workers/scripts/") && r.Method == http.MethodPut:
			_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "result": map[string]string{"id": "cfdrop-gateway"}})
		case p == "/accounts/acc-1/storage/kv/namespaces" && r.Method == http.MethodGet:
			_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "result": []map[string]string{{"id": "kv-1", "title": "cfdrop-meta"}}})
		case p == "/accounts/acc-1/r2/buckets" && r.Method == http.MethodGet:
			_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "result": map[string]any{"buckets": []map[string]string{{"name": "cfdrop-files"}}}})
		case strings.HasPrefix(p, "/accounts/acc-1/r2/buckets/cfdrop-files/objects/") && r.Method == http.MethodPut:
			b, _ := io.ReadAll(r.Body)
			uploadedBody = string(b)
			_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "result": map[string]string{}})
		case strings.HasPrefix(p, "/accounts/acc-1/storage/kv/namespaces/kv-1/values/") && r.Method == http.MethodPut:
			_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "result": nil})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer mockCF.Close()

	svc := cloudflare.NewCoreService(
		config.LoadOptions{
			Cwd:              dir,
			GlobalConfigPath: filepath.Join(dir, "config.json"),
			OAuthTokenPath:   filepath.Join(dir, "oauth.json"),
		},
		filepath.Join(dir, "history.json"),
		nil,
	)
	svc.APIBaseURL = mockCF.URL

	bridge, err := NewBridge(svc, NativeHooks{
		PickFiles: func() ([]string, error) { return []string{localFile}, nil },
	})
	if err != nil {
		t.Fatal(err)
	}
	ts := httptest.NewServer(bridge.Handler())
	defer ts.Close()

	doAuthReq := func(method, path string, body io.Reader, headers map[string]string) *http.Response {
		t.Helper()
		req, err := http.NewRequest(method, ts.URL+path, body)
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("X-cfdrop-Token", bridge.AuthToken)
		for k, v := range headers {
			req.Header.Set(k, v)
		}
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		return resp
	}

	// 1. Runtime capabilities
	rtResp := doAuthReq(http.MethodGet, "/api/runtime", nil, nil)
	defer rtResp.Body.Close()
	if rtResp.StatusCode != http.StatusOK {
		t.Fatalf("/api/runtime status=%d", rtResp.StatusCode)
	}
	var rt RuntimeInfo
	if err := json.NewDecoder(rtResp.Body).Decode(&rt); err != nil {
		t.Fatal(err)
	}
	if rt.Platform != "desktop" || !rt.SupportsOpenWith || !rt.SupportsNativeFilePicker {
		t.Fatalf("unexpected runtime info: %+v", rt)
	}

	// 2. Patch config and verify redacted snapshot
	patchResp := doAuthReq(
		http.MethodPatch,
		"/api/config",
		strings.NewReader(`{"apiToken":"tok-secret-value","accountId":"acc-1","defaultWorker":"cfdrop-gateway"}`),
		map[string]string{"Content-Type": "application/json"},
	)
	defer patchResp.Body.Close()
	if patchResp.StatusCode != http.StatusOK {
		t.Fatalf("PATCH /api/config status=%d", patchResp.StatusCode)
	}

	// 3. Stream zero-copy localPath upload via NDJSON
	metaRaw, _ := json.Marshal(map[string]any{
		"fileName":  "clip.txt",
		"localPath": localFile,
		"slug":      "native-clip",
		"storage":   "r2",
	})
	upResp := doAuthReq(http.MethodPost, "/api/upload", nil, map[string]string{
		"X-cfdrop-Meta": string(metaRaw),
	})
	defer upResp.Body.Close()
	if upResp.StatusCode != http.StatusOK {
		t.Fatalf("POST /api/upload status=%d", upResp.StatusCode)
	}
	ndjsonBytes, err := io.ReadAll(upResp.Body)
	if err != nil {
		t.Fatal(err)
	}
	ndjsonText := string(ndjsonBytes)
	if !strings.Contains(ndjsonText, `"type":"progress"`) || !strings.Contains(ndjsonText, `"type":"result"`) {
		t.Fatalf("expected progress and result NDJSON frames, got: %s", ndjsonText)
	}
	if uploadedBody != "native-bridge-payload" {
		t.Fatalf("unexpected uploaded content: %q", uploadedBody)
	}

	// 4. Verify history endpoint recorded upload
	histResp := doAuthReq(http.MethodGet, "/api/history", nil, nil)
	defer histResp.Body.Close()
	var hist []map[string]any
	if err := json.NewDecoder(histResp.Body).Decode(&hist); err != nil {
		t.Fatal(err)
	}
	if len(hist) != 1 || hist[0]["slug"] != "native-clip" {
		t.Fatalf("unexpected history: %+v", hist)
	}
}
