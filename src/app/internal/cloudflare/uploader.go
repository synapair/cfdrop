package cloudflare

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"time"

	"dev.cfdrop/app/internal/config"
	"dev.cfdrop/app/internal/crypto"
	"dev.cfdrop/app/internal/mime"
	"dev.cfdrop/app/internal/parse"
)

type FileMetadata struct {
	Slug            string            `json:"slug"`
	Storage         string            `json:"storage,omitempty"`
	R2Key           string            `json:"r2Key"`
	KVBlobKey       string            `json:"kvBlobKey,omitempty"`
	FileName        string            `json:"fileName"`
	ContentType     string            `json:"contentType"`
	Size            int64             `json:"size"`
	CacheControl    string            `json:"cacheControl"`
	ExpiresAt       string            `json:"expiresAt,omitempty"`
	PasswordHash    string            `json:"passwordHash,omitempty"`
	TrackingEnabled bool              `json:"trackingEnabled"`
	CreatedAt       string            `json:"createdAt"`
	CustomMeta      map[string]string `json:"customMeta,omitempty"`
}

type TrackerEvent struct {
	AccessedAt string `json:"accessedAt"`
	Slug       string `json:"slug"`
	Method     string `json:"method"`
	Country    string `json:"country"`
	Region     string `json:"region,omitempty"`
	Colo       string `json:"colo,omitempty"`
	UserAgent  string `json:"userAgent,omitempty"`
	Referer    string `json:"referer,omitempty"`
}

type TrackerSummary struct {
	Slug           string         `json:"slug"`
	TotalViews     int            `json:"totalViews"`
	LastAccessedAt string         `json:"lastAccessedAt"`
	Countries      map[string]int `json:"countries"`
	Recent         []TrackerEvent `json:"recent"`
}

type UploadInput struct {
	FileName    string
	LocalPath   string
	Content     []byte
	ContentType string
	Size        int64
	Slug        string
	Cache       string
	Expires     string
	Password    string
	Track       *bool
	Storage     string
	ForceDeploy bool
	OnProgress  ProgressFunc
}

type UploadResult struct {
	PublicURL             string                    `json:"publicUrl"`
	WorkerBaseURL         string                    `json:"workerBaseUrl"`
	Metadata              FileMetadata              `json:"metadata"`
	EffectiveCacheControl string                    `json:"effectiveCacheControl"`
	GatewayDeployed       bool                      `json:"gatewayDeployed"`
	StorageBackend        string                    `json:"storageBackend"`
	R2FallbackUsed        bool                      `json:"r2FallbackUsed"`
	HistoryEntry          config.UploadHistoryEntry `json:"historyEntry"`
}

func UploadFile(cfg *config.ResolvedConfig, client *Client, input UploadInput, historyPath string) (*UploadResult, error) {
	var size int64
	var contentReader func() (io.ReadCloser, error)

	if input.LocalPath != "" {
		info, err := os.Stat(input.LocalPath)
		if err != nil {
			return nil, err
		}
		if info.IsDir() {
			return nil, fmt.Errorf("expected a file, got directory %q", input.LocalPath)
		}
		size = info.Size()
		if input.FileName == "" {
			input.FileName = filepath.Base(input.LocalPath)
		}
		contentReader = func() (io.ReadCloser, error) {
			return os.Open(input.LocalPath)
		}
	} else {
		size = int64(len(input.Content))
		contentReader = func() (io.ReadCloser, error) {
			return io.NopCloser(bytes.NewReader(input.Content)), nil
		}
	}

	slug := input.Slug
	if slug != "" {
		var err error
		slug, err = parse.NormalizeSlug(slug)
		if err != nil {
			return nil, err
		}
	} else {
		slug = parse.GenerateRandomSlug(8)
	}

	contentType := input.ContentType
	if contentType == "" {
		contentType = mime.DetectMimeType(input.FileName)
	}
	cacheRaw := input.Cache
	if cacheRaw == "" {
		cacheRaw = cfg.DefaultCache
	}
	cacheControl, err := parse.ParseCacheControl(cacheRaw)
	if err != nil {
		return nil, err
	}

	var expiresAt string
	if input.Expires != "" {
		expiresAt, err = parse.ParseExpiration(input.Expires, time.Now().UTC())
		if err != nil {
			return nil, err
		}
	}

	var passwordHash string
	if input.Password != "" {
		passwordHash, err = crypto.HashPassword(input.Password)
		if err != nil {
			return nil, err
		}
	}
	effectiveCache := cacheControl
	if passwordHash != "" {
		effectiveCache = "private, no-store"
	}

	trackingEnabled := cfg.DefaultTrack
	if input.Track != nil {
		trackingEnabled = *input.Track
	}

	requestedStorage := input.Storage
	if requestedStorage == "" {
		requestedStorage = cfg.StorageMode
	}
	if requestedStorage == "" {
		requestedStorage = "auto"
	}

	exists, err := client.WorkerExists(cfg.WorkerName)
	if err != nil {
		return nil, err
	}
	needsDeploy := input.ForceDeploy || !exists

	var (
		kvID           string
		r2Bucket       = cfg.R2BucketName
		workerBaseURL  string
		gatewayDeployed bool
		storageBackend = "r2"
		r2FallbackUsed bool
	)

	if needsDeploy {
		deployed, err := DeployGateway(DeployGatewayOptions{
			Config:      cfg,
			Client:      client,
			StorageMode: requestedStorage,
			OnProgress:  input.OnProgress,
		})
		if err != nil {
			return nil, err
		}
		kvID = deployed.KVNamespaceID
		if deployed.R2BucketName != "" {
			r2Bucket = deployed.R2BucketName
		}
		workerBaseURL = deployed.WorkerBaseURL
		storageBackend = deployed.StorageBackend
		r2FallbackUsed = deployed.R2FallbackUsed
		gatewayDeployed = true
	} else {
		emit(input.OnProgress, "resolve-resources", fmt.Sprintf("Resolving resources for %q...", cfg.WorkerName))
		kvID, _, _, err = client.EnsureKvNamespace(cfg.KVNamespaceTitle, cfg.KVNamespaceID)
		if err != nil {
			return nil, err
		}
		if requestedStorage == "kv" {
			storageBackend = "kv"
		} else {
			if _, err := client.EnsureR2Bucket(cfg.R2BucketName); err != nil {
				if requestedStorage == "auto" && IsR2NotEnabledError(err) {
					storageBackend = "kv"
					r2FallbackUsed = true
				} else {
					return nil, err
				}
			}
		}
		workerBaseURL, err = ResolveWorkerBaseURL(cfg, client)
		if err != nil {
			return nil, err
		}
	}

	r2Key := "files/" + slug + "/" + input.FileName
	var kvBlobKey string

	if storageBackend == "kv" {
		if size > config.KVMaxBlobBytes {
			return nil, fmt.Errorf(
				"file %q (%.1f MB) exceeds the 25 MB Workers KV limit; enable Cloudflare R2 at %s",
				input.FileName,
				float64(size)/(1024*1024),
				GetR2DashboardURL(cfg.AccountID),
			)
		}
		kvBlobKey = "blob:" + slug
		emit(input.OnProgress, "upload-r2", fmt.Sprintf("Uploading %s to Workers KV...", input.FileName))
		rc, err := contentReader()
		if err != nil {
			return nil, err
		}
		rawBytes, err := io.ReadAll(rc)
		_ = rc.Close()
		if err != nil {
			return nil, err
		}
		if err := client.PutKvValue(kvID, kvBlobKey, rawBytes, "application/octet-stream"); err != nil {
			return nil, err
		}
	} else {
		emit(input.OnProgress, "upload-r2", fmt.Sprintf("Uploading %s to R2...", input.FileName))
		rc, err := contentReader()
		if err != nil {
			return nil, err
		}
		err = client.PutR2Object(r2Bucket, r2Key, rc, size, contentType)
		_ = rc.Close()
		if err != nil {
			return nil, err
		}
	}

	nowISO := time.Now().UTC().Format("2006-01-02T15:04:05.000Z")
	meta := FileMetadata{
		Slug:            slug,
		Storage:         storageBackend,
		R2Key:           r2Key,
		KVBlobKey:       kvBlobKey,
		FileName:        input.FileName,
		ContentType:     contentType,
		Size:            size,
		CacheControl:    cacheControl,
		ExpiresAt:       expiresAt,
		PasswordHash:    passwordHash,
		TrackingEnabled: trackingEnabled,
		CreatedAt:       nowISO,
	}

	emit(input.OnProgress, "write-metadata", "Writing metadata to KV...")
	metaBytes, err := json.Marshal(meta)
	if err != nil {
		return nil, err
	}
	if err := client.PutKvValue(kvID, "meta:"+slug, metaBytes, "text/plain; charset=utf-8"); err != nil {
		return nil, err
	}

	publicURL := parse.BuildPublicURL(workerBaseURL, slug)
	emit(input.OnProgress, "complete", "Uploaded successfully: "+publicURL)

	histEntry := config.UploadHistoryEntry{
		ID:                    fmt.Sprintf("%d-%s", time.Now().UnixMilli(), slug),
		Slug:                  slug,
		PublicURL:             publicURL,
		WorkerName:            cfg.WorkerName,
		FileName:              input.FileName,
		ContentType:           contentType,
		Size:                  size,
		StorageBackend:        storageBackend,
		CacheControl:          cacheControl,
		EffectiveCacheControl: effectiveCache,
		ExpiresAt:             expiresAt,
		PasswordProtected:     passwordHash != "",
		TrackingEnabled:       trackingEnabled,
		UploadedAt:            nowISO,
		SourcePath:            input.LocalPath,
	}
	_, _ = config.AppendUploadHistory(histEntry, historyPath)

	return &UploadResult{
		PublicURL:             publicURL,
		WorkerBaseURL:         workerBaseURL,
		Metadata:              meta,
		EffectiveCacheControl: effectiveCache,
		GatewayDeployed:       gatewayDeployed,
		StorageBackend:        storageBackend,
		R2FallbackUsed:        r2FallbackUsed,
		HistoryEntry:          histEntry,
	}, nil
}

type HostedFilesResult struct {
	Files         []FileMetadata `json:"files"`
	WorkerBaseURL string         `json:"workerBaseUrl"`
	WorkerName    string         `json:"workerName"`
}

func ListFiles(cfg *config.ResolvedConfig, client *Client) (*HostedFilesResult, error) {
	kvID, _, _, err := client.EnsureKvNamespace(cfg.KVNamespaceTitle, cfg.KVNamespaceID)
	if err != nil {
		return nil, err
	}
	keys, err := client.ListKvKeys(kvID, "meta:")
	if err != nil {
		return nil, err
	}
	baseURL, err := ResolveWorkerBaseURL(cfg, client)
	if err != nil {
		return nil, err
	}

	files := make([]FileMetadata, 0, len(keys))
	for _, k := range keys {
		raw, ok, err := client.GetKvValue(kvID, k.Name)
		if err != nil || !ok {
			continue
		}
		var meta FileMetadata
		if json.Unmarshal([]byte(raw), &meta) == nil {
			files = append(files, meta)
		}
	}
	sort.Slice(files, func(i, j int) bool {
		return files[i].CreatedAt > files[j].CreatedAt
	})
	return &HostedFilesResult{
		Files:         files,
		WorkerBaseURL: baseURL,
		WorkerName:    cfg.WorkerName,
	}, nil
}

func GetFileStats(cfg *config.ResolvedConfig, client *Client, slugInput string) (*TrackerSummary, error) {
	slug, err := parse.NormalizeSlug(slugInput)
	if err != nil {
		return nil, err
	}
	kvID, _, _, err := client.EnsureKvNamespace(cfg.KVNamespaceTitle, cfg.KVNamespaceID)
	if err != nil {
		return nil, err
	}
	raw, ok, err := client.GetKvValue(kvID, "track:summary:"+slug)
	if err != nil {
		return nil, err
	}
	if !ok {
		return nil, nil
	}
	var summary TrackerSummary
	if err := json.Unmarshal([]byte(raw), &summary); err != nil {
		return nil, err
	}
	return &summary, nil
}

func DeleteFile(cfg *config.ResolvedConfig, client *Client, slugInput, historyPath string) (bool, string, error) {
	slug, err := parse.NormalizeSlug(slugInput)
	if err != nil {
		return false, "", err
	}
	kvID, _, _, err := client.EnsureKvNamespace(cfg.KVNamespaceTitle, cfg.KVNamespaceID)
	if err != nil {
		return false, slug, err
	}
	metaKey := "meta:" + slug
	raw, ok, err := client.GetKvValue(kvID, metaKey)
	if err != nil {
		return false, slug, err
	}
	if !ok {
		_ = config.RemoveUploadHistoryEntry(slug, historyPath)
		return false, slug, nil
	}
	var meta FileMetadata
	if err := json.Unmarshal([]byte(raw), &meta); err != nil {
		return false, slug, err
	}
	if meta.Storage == "kv" {
		blobKey := meta.KVBlobKey
		if blobKey == "" {
			blobKey = "blob:" + slug
		}
		if err := client.DeleteKvValue(kvID, blobKey); err != nil {
			return false, slug, err
		}
	} else {
		if err := client.DeleteR2Object(cfg.R2BucketName, meta.R2Key); err != nil && !IsR2NotEnabledError(err) {
			return false, slug, err
		}
	}
	if err := client.DeleteKvValue(kvID, metaKey); err != nil {
		return false, slug, err
	}
	_ = client.DeleteKvValue(kvID, "track:summary:"+slug)
	if eventKeys, err := client.ListKvKeys(kvID, "track:event:"+slug+":"); err == nil {
		for _, k := range eventKeys {
			_ = client.DeleteKvValue(kvID, k.Name)
		}
	}
	_ = config.RemoveUploadHistoryEntry(slug, historyPath)
	return true, slug, nil
}
