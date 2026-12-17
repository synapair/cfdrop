package crypto

import (
	"crypto/sha256"
	"encoding/base64"
	"strings"
	"testing"
)

func TestHashAndVerifyPassword(t *testing.T) {
	hash1, err := HashPassword("super-secret-pass")
	if err != nil {
		t.Fatalf("HashPassword failed: %v", err)
	}
	hash2, err := HashPassword("super-secret-pass")
	if err != nil {
		t.Fatalf("HashPassword failed: %v", err)
	}
	if !strings.HasPrefix(hash1, "pbkdf2_sha256$100000$") {
		t.Fatalf("unexpected hash format: %s", hash1)
	}
	if hash1 == hash2 {
		t.Fatal("expected unique salts per hash")
	}
	if !VerifyPassword("super-secret-pass", hash1) {
		t.Fatal("expected password to verify")
	}
	if VerifyPassword("wrong-password", hash1) {
		t.Fatal("expected wrong password to fail")
	}
	if VerifyPassword("super-secret-pass", "invalid$hash") {
		t.Fatal("expected invalid hash to fail")
	}
}

func TestPkcePair(t *testing.T) {
	pair, err := GeneratePkcePair()
	if err != nil {
		t.Fatalf("GeneratePkcePair failed: %v", err)
	}
	if pair.CodeChallengeMethod != "S256" || len(pair.CodeVerifier) < 43 {
		t.Fatalf("unexpected PKCE pair: %+v", pair)
	}
	sum := sha256.Sum256([]byte(pair.CodeVerifier))
	want := base64.RawURLEncoding.EncodeToString(sum[:])
	if pair.CodeChallenge != want {
		t.Fatalf("challenge mismatch: got %s want %s", pair.CodeChallenge, want)
	}
}
