package parse

import (
	"testing"
	"time"
)

func TestParseCacheControl(t *testing.T) {
	cases := map[string]string{
		"no-store":                    "no-store",
		"0":                           "no-store",
		"1h":                          "public, max-age=3600",
		"1d":                          "public, max-age=86400",
		"7d":                          "public, max-age=604800",
		"120":                         "public, max-age=120",
		"public, max-age=60, no-vary": "public, max-age=60, no-vary",
	}
	for in, want := range cases {
		got, err := ParseCacheControl(in)
		if err != nil {
			t.Fatalf("ParseCacheControl(%q) err: %v", in, err)
		}
		if got != want {
			t.Fatalf("ParseCacheControl(%q) = %q, want %q", in, got, want)
		}
	}
	if _, err := ParseCacheControl("bad-value"); err == nil {
		t.Fatal("expected error for invalid cache option")
	}
}

func TestParseExpirationAndSlug(t *testing.T) {
	now := time.Date(2026, 6, 1, 0, 0, 0, 0, time.UTC)
	got, err := ParseExpiration("24h", now)
	if err != nil || got != "2026-06-02T00:00:00.000Z" {
		t.Fatalf("unexpected expiration: %s err=%v", got, err)
	}
	if _, err := ParseExpiration("2026-05-01T00:00:00Z", now); err == nil {
		t.Fatal("expected past timestamp to fail")
	}
	slug, err := NormalizeSlug("/docs/report.pdf/")
	if err != nil || slug != "docs/report.pdf" {
		t.Fatalf("unexpected slug: %q err=%v", slug, err)
	}
	if _, err := NormalizeSlug("../secret"); err == nil {
		t.Fatal("expected traversal slug to fail")
	}
	u := BuildPublicURL("https://drop.example.workers.dev/", "q4/my report.pdf")
	if u != "https://drop.example.workers.dev/q4/my%20report.pdf" {
		t.Fatalf("unexpected public URL: %s", u)
	}
}
