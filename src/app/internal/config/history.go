package config

import (
	"encoding/json"
	"os"
	"path/filepath"
)

func LoadUploadHistory(filePath string) ([]UploadHistoryEntry, error) {
	if filePath == "" {
		filePath = GetUploadHistoryPath()
	}
	data, err := os.ReadFile(filePath)
	if err != nil {
		return []UploadHistoryEntry{}, nil
	}
	var items []UploadHistoryEntry
	if err := json.Unmarshal(data, &items); err != nil || items == nil {
		return []UploadHistoryEntry{}, nil
	}
	return items, nil
}

func SaveUploadHistory(entries []UploadHistoryEntry, filePath string) error {
	if filePath == "" {
		filePath = GetUploadHistoryPath()
	}
	if err := os.MkdirAll(filepath.Dir(filePath), 0o755); err != nil {
		return err
	}
	if entries == nil {
		entries = []UploadHistoryEntry{}
	}
	data, err := json.MarshalIndent(entries, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(filePath, append(data, '\n'), 0o600)
}

func AppendUploadHistory(entry UploadHistoryEntry, filePath string) ([]UploadHistoryEntry, error) {
	existing, _ := LoadUploadHistory(filePath)
	next := []UploadHistoryEntry{entry}
	for _, item := range existing {
		if item.Slug == entry.Slug && item.WorkerName == entry.WorkerName {
			continue
		}
		next = append(next, item)
		if len(next) >= 200 {
			break
		}
	}
	if err := SaveUploadHistory(next, filePath); err != nil {
		return nil, err
	}
	return next, nil
}

func RemoveUploadHistoryEntry(slug, filePath string) error {
	existing, _ := LoadUploadHistory(filePath)
	var next []UploadHistoryEntry
	for _, item := range existing {
		if item.Slug != slug {
			next = append(next, item)
		}
	}
	return SaveUploadHistory(next, filePath)
}

func ClearUploadHistory(filePath string) error {
	return SaveUploadHistory([]UploadHistoryEntry{}, filePath)
}
