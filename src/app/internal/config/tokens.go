package config

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
)

func LoadOAuthTokens(filePath string) (*OAuthTokenSet, error) {
	data, err := os.ReadFile(filePath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, nil
		}
		return nil, err
	}
	var tok OAuthTokenSet
	if err := json.Unmarshal(data, &tok); err != nil || tok.AccessToken == "" {
		return nil, nil
	}
	if tok.IssuerURL == "" {
		tok.IssuerURL = DefaultOAuthIssuerURL
	}
	return &tok, nil
}

func SaveOAuthTokens(filePath string, tok *OAuthTokenSet) error {
	if err := os.MkdirAll(filepath.Dir(filePath), 0o755); err != nil {
		return err
	}
	data, err := json.MarshalIndent(tok, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(filePath, append(data, '\n'), 0o600)
}

func DeleteOAuthTokens(filePath string) (bool, error) {
	err := os.Remove(filePath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return false, nil
		}
		return false, err
	}
	return true, nil
}
