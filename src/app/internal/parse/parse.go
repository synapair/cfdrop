package parse

import (
	"crypto/rand"
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const slugAlphabet = "abcdefghjkmnpqrstuvwxyz23456789"

var (
	durationRe   = regexp.MustCompile(`^(\d+)(s|m|h|d|w|y)$`)
	digitsOnlyRe = regexp.MustCompile(`^\d+$`)
	workerNameRe = regexp.MustCompile(`^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$`)
	unsafeSlugRe = regexp.MustCompile(`[\s?#%]`)
)

var unitSeconds = map[string]int64{
	"s": 1,
	"m": 60,
	"h": 3600,
	"d": 86400,
	"w": 604800,
	"y": 31536000,
}

// ParseDurationToSeconds parses shorthand durations like "1h", "24h", "7d".
func ParseDurationToSeconds(input string) (int64, bool) {
	trimmed := strings.ToLower(strings.TrimSpace(input))
	m := durationRe.FindStringSubmatch(trimmed)
	if m == nil {
		return 0, false
	}
	val, err := strconv.ParseInt(m[1], 10, 64)
	if err != nil || val <= 0 {
		return 0, false
	}
	return val * unitSeconds[m[2]], true
}

// ParseCacheControl converts a preset, integer seconds, or raw directive into a Cache-Control header.
func ParseCacheControl(input string) (string, error) {
	trimmed := strings.TrimSpace(input)
	if trimmed == "" {
		return "", errors.New("cache control value must not be empty")
	}
	lower := strings.ToLower(trimmed)
	if lower == "no-store" || lower == "none" || lower == "0" {
		return "no-store", nil
	}
	if lower == "no-cache" {
		return "no-cache", nil
	}
	if digitsOnlyRe.MatchString(trimmed) {
		sec, err := strconv.ParseInt(trimmed, 10, 64)
		if err == nil {
			return fmt.Sprintf("public, max-age=%d", sec), nil
		}
	}
	if sec, ok := ParseDurationToSeconds(trimmed); ok {
		return fmt.Sprintf("public, max-age=%d", sec), nil
	}
	if strings.ContainsAny(trimmed, "\r\n") {
		return "", errors.New("invalid Cache-Control header: newline characters are not allowed")
	}
	if strings.Contains(trimmed, "=") || strings.Contains(trimmed, ",") {
		return trimmed, nil
	}
	return "", fmt.Errorf("invalid cache option %q", input)
}

// ParseExpiration parses a duration ("1h", "24h", "7d") or RFC3339 timestamp into an ISO-8601 UTC string.
func ParseExpiration(input string, now time.Time) (string, error) {
	trimmed := strings.TrimSpace(input)
	if trimmed == "" {
		return "", errors.New("expiration value must not be empty")
	}
	if sec, ok := ParseDurationToSeconds(trimmed); ok {
		target := now.UTC().Add(time.Duration(sec) * time.Second)
		return target.Format("2006-01-02T15:04:05.000Z"), nil
	}
	parsed, err := time.Parse(time.RFC3339Nano, trimmed)
	if err != nil {
		parsed, err = time.Parse(time.RFC3339, trimmed)
	}
	if err != nil {
		return "", fmt.Errorf("invalid expires option %q", input)
	}
	if !parsed.After(now) {
		return "", fmt.Errorf("expiration timestamp %q must be in the future", trimmed)
	}
	return parsed.UTC().Format("2006-01-02T15:04:05.000Z"), nil
}

// NormalizeSlug validates and trims a public URL slug.
func NormalizeSlug(raw string) (string, error) {
	trimmed := strings.Trim(strings.TrimSpace(raw), "/")
	if trimmed == "" {
		return "", errors.New("slug must not be empty")
	}
	if strings.Contains(trimmed, "..") || strings.Contains(trimmed, "\\") || unsafeSlugRe.MatchString(trimmed) {
		return "", fmt.Errorf("invalid slug %q", raw)
	}
	if strings.HasPrefix(trimmed, "_cfdrop/") || trimmed == "_health" {
		return "", fmt.Errorf("slug %q uses a reserved gateway path prefix", raw)
	}
	return trimmed, nil
}

// GenerateRandomSlug creates a URL-safe random slug.
func GenerateRandomSlug(length int) string {
	if length <= 0 {
		length = 8
	}
	buf := make([]byte, length)
	_, _ = rand.Read(buf)
	out := make([]byte, length)
	for i, b := range buf {
		out[i] = slugAlphabet[int(b)%len(slugAlphabet)]
	}
	return string(out)
}

// BuildPublicURL encodes slug path segments and joins them with baseURL.
func BuildPublicURL(baseURL, slug string) string {
	cleanBase := strings.TrimRight(baseURL, "/")
	cleanSlug := strings.Trim(slug, "/")
	segments := strings.Split(cleanSlug, "/")
	for i, seg := range segments {
		segments[i] = url.PathEscape(seg)
	}
	return cleanBase + "/" + strings.Join(segments, "/")
}

// IsValidWorkerName validates Cloudflare Worker script names.
func IsValidWorkerName(name string) bool {
	return workerNameRe.MatchString(strings.TrimSpace(name))
}
