package config

import (
	"os"
	"path/filepath"
	"testing"
)

func TestLayeredConfigAndHistory(t *testing.T) {
	dir := t.TempDir()
	globalPath := filepath.Join(dir, "global.json")
	projDir := filepath.Join(dir, "proj")
	subDir := filepath.Join(projDir, "sub")
	if err := os.MkdirAll(subDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(globalPath, []byte(`{"accountId":"acc-global","apiToken":"tok-global","workerName":"w-global"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(projDir, ".cfdroprc.json"), []byte(`{"workerName":"w-proj","r2BucketName":"b-proj"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("CF_API_TOKEN", "tok-env")

	cfg, err := LoadConfig(LoadOptions{
		Cwd:              subDir,
		GlobalConfigPath: globalPath,
		OAuthTokenPath:   filepath.Join(dir, "oauth.json"),
		WorkerOverride:   "w-override",
	})
	if err != nil {
		t.Fatal(err)
	}
	if cfg.AccountID != "acc-global" || cfg.APIToken != "tok-env" || cfg.WorkerName != "w-override" || cfg.R2BucketName != "b-proj" {
		t.Fatalf("unexpected resolved config: %+v", cfg)
	}
	if cfg.Language != "en" {
		t.Fatalf("expected default language en, got %q", cfg.Language)
	}

	histPath := filepath.Join(dir, "history.json")
	if _, err := AppendUploadHistory(UploadHistoryEntry{ID: "1", Slug: "a", WorkerName: "w", FileName: "a.txt", PublicURL: "https://example.com/a"}, histPath); err != nil {
		t.Fatal(err)
	}
	if _, err := AppendUploadHistory(UploadHistoryEntry{ID: "2", Slug: "a", WorkerName: "w", FileName: "a2.txt", PublicURL: "https://example.com/a"}, histPath); err != nil {
		t.Fatal(err)
	}
	items, err := LoadUploadHistory(histPath)
	if err != nil || len(items) != 1 || items[0].FileName != "a2.txt" {
		t.Fatalf("unexpected history: %+v err=%v", items, err)
	}
}
