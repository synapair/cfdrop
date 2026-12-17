package cloudflare

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"dev.cfdrop/app/internal/config"
)

func TestCoreServiceUploadListDelete(t *testing.T) {
	var mu sync.Mutex
	kvStore := map[string]string{}
	r2Store := map[string][]byte{}
	workers := map[string]bool{}

	mockCF := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		p := r.URL.Path
		switch {
		case p == "/accounts/acc-123/workers/scripts" && r.Method == http.MethodGet:
			_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "result": []map[string]string{{"id": "cfdrop-gateway"}}})
		case p == "/accounts/acc-123/workers/subdomain" && r.Method == http.MethodGet:
			_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "result": map[string]string{"subdomain": "demo-user"}})
		case strings.HasPrefix(p, "/accounts/acc-123/workers/scripts/") && strings.HasSuffix(p, "/subdomain") && r.Method == http.MethodPost:
			_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "result": map[string]bool{"enabled": true}})
		case strings.HasPrefix(p, "/accounts/acc-123/workers/scripts/") && r.Method == http.MethodGet:
			name := strings.TrimPrefix(p, "/accounts/acc-123/workers/scripts/")
			if !workers[name] {
				w.WriteHeader(http.StatusNotFound)
				return
			}
			_, _ = w.Write([]byte("export default {}"))
		case strings.HasPrefix(p, "/accounts/acc-123/workers/scripts/") && r.Method == http.MethodPut:
			name := strings.TrimPrefix(p, "/accounts/acc-123/workers/scripts/")
			workers[name] = true
			_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "result": map[string]string{"id": name}})
		case p == "/accounts/acc-123/storage/kv/namespaces" && r.Method == http.MethodGet:
			_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "result": []map[string]string{{"id": "kv-1", "title": "cfdrop-meta"}}})
		case p == "/accounts/acc-123/r2/buckets" && r.Method == http.MethodGet:
			_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "result": map[string]any{"buckets": []map[string]string{{"name": "cfdrop-files"}}}})
		case strings.HasPrefix(p, "/accounts/acc-123/r2/buckets/cfdrop-files/objects/"):
			key, _ := url.PathUnescape(strings.TrimPrefix(p, "/accounts/acc-123/r2/buckets/cfdrop-files/objects/"))
			if r.Method == http.MethodPut {
				b, _ := io.ReadAll(r.Body)
				r2Store[key] = b
				_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "result": map[string]string{}})
			} else if r.Method == http.MethodDelete {
				delete(r2Store, key)
				_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "result": map[string]string{}})
			}
		case strings.HasPrefix(p, "/accounts/acc-123/storage/kv/namespaces/kv-1/values/"):
			key, _ := url.PathUnescape(strings.TrimPrefix(p, "/accounts/acc-123/storage/kv/namespaces/kv-1/values/"))
			if r.Method == http.MethodPut {
				b, _ := io.ReadAll(r.Body)
				kvStore[key] = string(b)
				_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "result": nil})
			} else if r.Method == http.MethodGet {
				val, ok := kvStore[key]
				if !ok {
					w.WriteHeader(http.StatusNotFound)
					return
				}
				_, _ = w.Write([]byte(val))
			} else if r.Method == http.MethodDelete {
				delete(kvStore, key)
				_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "result": nil})
			}
		case p == "/accounts/acc-123/storage/kv/namespaces/kv-1/keys" && r.Method == http.MethodGet:
			var keys []map[string]string
			for k := range kvStore {
				if strings.HasPrefix(k, "meta:") {
					keys = append(keys, map[string]string{"name": k})
				}
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "result": keys})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer mockCF.Close()

	dir := t.TempDir()
	svc := NewCoreService(
		config.LoadOptions{
			Cwd:              dir,
			GlobalConfigPath: filepath.Join(dir, "config.json"),
			OAuthTokenPath:   filepath.Join(dir, "oauth.json"),
		},
		filepath.Join(dir, "history.json"),
		nil,
	)
	svc.APIBaseURL = mockCF.URL
	svc.HTTPClient = mockCF.Client()

	acc := "acc-123"
	tok := "tok-secret-9999"
	snap, err := svc.UpdateSettings(config.SettingsUpdateInput{AccountID: &acc, APIToken: &tok})
	if err != nil {
		t.Fatal(err)
	}
	if !snap.HasCredentials || snap.Language != "en" {
		t.Fatalf("unexpected snapshot: %+v", snap)
	}

	track := true
	res, err := svc.Upload("cfdrop-gateway", UploadInput{
		FileName: "hello.txt",
		Content:  []byte("Hello Native App!"),
		Slug:     "team/hello.txt",
		Cache:    "1d",
		Expires:  "24h",
		Password: "demo-password",
		Track:    &track,
	})
	if err != nil {
		t.Fatal(err)
	}
	if res.PublicURL != "https://cfdrop-gateway.demo-user.workers.dev/team/hello.txt" {
		t.Fatalf("unexpected URL: %s", res.PublicURL)
	}
	if res.EffectiveCacheControl != "private, no-store" || !res.GatewayDeployed {
		t.Fatalf("unexpected upload result: %+v", res)
	}

	hist, err := svc.GetUploadHistory()
	if err != nil || len(hist) != 1 {
		t.Fatalf("expected 1 history item, got %+v err=%v", hist, err)
	}

	deleted, _, err := svc.DeleteHostedFile("team/hello.txt")
	if err != nil || !deleted {
		t.Fatalf("delete failed: deleted=%v err=%v", deleted, err)
	}
	if len(r2Store) != 0 {
		t.Fatalf("expected R2 store empty after delete, got %d", len(r2Store))
	}
}
