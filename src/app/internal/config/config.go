package config

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
)

const (
	DefaultWorkerName        = "cfdrop-gateway"
	DefaultR2BucketName      = "cfdrop-files"
	DefaultKVNamespaceTitle  = "cfdrop-meta"
	DefaultCompatibilityDate = "2025-01-01"
	DefaultLocale            = "en"
	DefaultOAuthClientID     = "bb129fa485d56e71cbb9cec02abfdf03"
	DefaultOAuthIssuerURL    = "https://dash.cloudflare.com"
	DefaultOAuthRedirectURI  = "http://127.0.0.1:8976/oauth/callback"
	GatewayVersion           = "0.1.0"
	KVMaxBlobBytes           = 25 * 1024 * 1024
)

var DefaultOAuthScopes = []string{
	"workers-scripts.edit",
	"workers-scripts.admin",
	"workers-kv-storage.write",
	"workers-r2-bucket-item.write",
	"workers-r2.write",
	"account-settings.read",
	"user-details.read",
	"offline_access",
}

var SupportedLocales = map[string]bool{
	"en": true, "ja": true, "zh": true, "ko": true, "es": true, "fr": true, "de": true,
}

func NormalizeLocale(raw, fallback string) string {
	if fallback == "" {
		fallback = DefaultLocale
	}
	cleaned := strings.ToLower(strings.ReplaceAll(strings.TrimSpace(raw), "_", "-"))
	if cleaned == "" {
		return fallback
	}
	if SupportedLocales[cleaned] {
		return cleaned
	}
	primary := strings.Split(cleaned, "-")[0]
	if SupportedLocales[primary] {
		return primary
	}
	return fallback
}

type OAuthClientConfig struct {
	ClientID     string   `json:"clientId,omitempty"`
	ClientSecret string   `json:"clientSecret,omitempty"`
	RedirectURI  string   `json:"redirectUri,omitempty"`
	Scopes       []string `json:"scopes,omitempty"`
	IssuerURL    string   `json:"issuerUrl,omitempty"`
}

type OAuthTokenSet struct {
	AccessToken  string `json:"accessToken"`
	RefreshToken string `json:"refreshToken,omitempty"`
	ExpiresAt    string `json:"expiresAt,omitempty"`
	Scope        string `json:"scope,omitempty"`
	TokenType    string `json:"tokenType,omitempty"`
	UserEmail    string `json:"userEmail,omitempty"`
	ClientID     string `json:"clientId"`
	IssuerURL    string `json:"issuerUrl"`
	ObtainedAt   string `json:"obtainedAt"`
}

type ConfigFile struct {
	AccountID         string             `json:"accountId,omitempty"`
	APIToken          string             `json:"apiToken,omitempty"`
	OAuth             *OAuthClientConfig `json:"oauth,omitempty"`
	WorkerName        string             `json:"workerName,omitempty"`
	R2BucketName      string             `json:"r2BucketName,omitempty"`
	StorageMode       string             `json:"storageMode,omitempty"`
	KVNamespaceID     string             `json:"kvNamespaceId,omitempty"`
	KVNamespaceTitle  string             `json:"kvNamespaceTitle,omitempty"`
	DefaultCache      string             `json:"defaultCache,omitempty"`
	DefaultTrack      *bool              `json:"defaultTrack,omitempty"`
	CustomDomain      string             `json:"customDomain,omitempty"`
	CompatibilityDate string             `json:"compatibilityDate,omitempty"`
	SiteTitle         string             `json:"siteTitle,omitempty"`
	Language          string             `json:"language,omitempty"`
}

type ResolvedOAuth struct {
	ClientID     string
	ClientSecret string
	RedirectURI  string
	Scopes       []string
	IssuerURL    string
}

type ResolvedConfig struct {
	AccountID         string
	APIToken          string
	AuthMode          string // "oauth" | "api-token" | "none"
	OAuth             ResolvedOAuth
	OAuthTokens       *OAuthTokenSet
	OAuthTokenPath    string
	WorkerName        string
	R2BucketName      string
	StorageMode       string // "auto" | "r2" | "kv"
	KVNamespaceID     string
	KVNamespaceTitle  string
	DefaultCache      string
	DefaultTrack      bool
	CustomDomain      string
	CompatibilityDate string
	SiteTitle         string
	Language          string
	LoadedSources     []string
}

type SafeConfigSnapshot struct {
	AccountID        string   `json:"accountId"`
	AuthMode         string   `json:"authMode"`
	HasCredentials   bool     `json:"hasCredentials"`
	UserEmail        string   `json:"userEmail,omitempty"`
	TokenExpiresAt   string   `json:"tokenExpiresAt,omitempty"`
	MaskedToken      string   `json:"maskedToken,omitempty"`
	WorkerName       string   `json:"workerName"`
	R2BucketName     string   `json:"r2BucketName"`
	StorageMode      string   `json:"storageMode"`
	KVNamespaceID    string   `json:"kvNamespaceId,omitempty"`
	KVNamespaceTitle string   `json:"kvNamespaceTitle"`
	DefaultCache     string   `json:"defaultCache"`
	DefaultTrack     bool     `json:"defaultTrack"`
	CustomDomain     string   `json:"customDomain,omitempty"`
	SiteTitle        string   `json:"siteTitle"`
	Language         string   `json:"language"`
	OAuthClientID    string   `json:"oauthClientId"`
	OAuthRedirectURI string   `json:"oauthRedirectUri"`
	LoadedSources    []string `json:"loadedSources"`
}

type SettingsUpdateInput struct {
	AccountID        *string `json:"accountId,omitempty"`
	APIToken         *string `json:"apiToken,omitempty"`
	ClearAPIToken    *bool   `json:"clearApiToken,omitempty"`
	WorkerName       *string `json:"workerName,omitempty"`
	R2BucketName     *string `json:"r2BucketName,omitempty"`
	StorageMode      *string `json:"storageMode,omitempty"`
	KVNamespaceTitle *string `json:"kvNamespaceTitle,omitempty"`
	DefaultCache     *string `json:"defaultCache,omitempty"`
	DefaultTrack     *bool   `json:"defaultTrack,omitempty"`
	CustomDomain     *string `json:"customDomain,omitempty"`
	SiteTitle        *string `json:"siteTitle,omitempty"`
	Language         *string `json:"language,omitempty"`
	OAuthClientID    *string `json:"oauthClientId,omitempty"`
	SaveTarget       *string `json:"saveTarget,omitempty"`
}

type UploadHistoryEntry struct {
	ID                    string `json:"id"`
	Slug                  string `json:"slug"`
	PublicURL             string `json:"publicUrl"`
	WorkerName            string `json:"workerName"`
	FileName              string `json:"fileName"`
	ContentType           string `json:"contentType"`
	Size                  int64  `json:"size"`
	StorageBackend        string `json:"storageBackend"`
	CacheControl          string `json:"cacheControl"`
	EffectiveCacheControl string `json:"effectiveCacheControl"`
	ExpiresAt             string `json:"expiresAt,omitempty"`
	PasswordProtected     bool   `json:"passwordProtected"`
	TrackingEnabled       bool   `json:"trackingEnabled"`
	UploadedAt            string `json:"uploadedAt"`
	SourcePath            string `json:"sourcePath,omitempty"`
}

func configBaseDir() string {
	if xdg := strings.TrimSpace(os.Getenv("XDG_CONFIG_HOME")); xdg != "" {
		return filepath.Join(xdg, "cfdrop")
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".config", "cfdrop")
}

func GetGlobalConfigPath() string {
	return filepath.Join(configBaseDir(), "config.json")
}

func GetOAuthTokenPath() string {
	return filepath.Join(configBaseDir(), "oauth-tokens.json")
}

func GetUploadHistoryPath() string {
	return filepath.Join(configBaseDir(), "history.json")
}

func readConfigFileIfExists(path string) (*ConfigFile, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, nil
		}
		return nil, err
	}
	var cfg ConfigFile
	if err := json.Unmarshal(data, &cfg); err != nil {
		return nil, err
	}
	return &cfg, nil
}

func FindProjectConfigPath(startDir string) string {
	if startDir == "" {
		startDir, _ = os.Getwd()
	}
	cur, err := filepath.Abs(startDir)
	if err != nil {
		return ""
	}
	for {
		for _, name := range []string{".cfdroprc.json", "cfdrop.config.json"} {
			candidate := filepath.Join(cur, name)
			if info, err := os.Stat(candidate); err == nil && !info.IsDir() {
				return candidate
			}
		}
		parent := filepath.Dir(cur)
		if parent == cur {
			return ""
		}
		cur = parent
	}
}

type LoadOptions struct {
	Cwd              string
	GlobalConfigPath string
	OAuthTokenPath   string
	WorkerOverride   string
}

func applyLayer(dst *ConfigFile, src *ConfigFile) {
	if src == nil {
		return
	}
	if src.AccountID != "" {
		dst.AccountID = src.AccountID
	}
	if src.APIToken != "" {
		dst.APIToken = src.APIToken
	}
	if src.WorkerName != "" {
		dst.WorkerName = src.WorkerName
	}
	if src.R2BucketName != "" {
		dst.R2BucketName = src.R2BucketName
	}
	if src.StorageMode != "" {
		dst.StorageMode = src.StorageMode
	}
	if src.KVNamespaceID != "" {
		dst.KVNamespaceID = src.KVNamespaceID
	}
	if src.KVNamespaceTitle != "" {
		dst.KVNamespaceTitle = src.KVNamespaceTitle
	}
	if src.DefaultCache != "" {
		dst.DefaultCache = src.DefaultCache
	}
	if src.DefaultTrack != nil {
		v := *src.DefaultTrack
		dst.DefaultTrack = &v
	}
	if src.CustomDomain != "" {
		dst.CustomDomain = src.CustomDomain
	}
	if src.CompatibilityDate != "" {
		dst.CompatibilityDate = src.CompatibilityDate
	}
	if src.SiteTitle != "" {
		dst.SiteTitle = src.SiteTitle
	}
	if src.Language != "" {
		dst.Language = src.Language
	}
	if src.OAuth != nil {
		if dst.OAuth == nil {
			dst.OAuth = &OAuthClientConfig{}
		}
		if src.OAuth.ClientID != "" {
			dst.OAuth.ClientID = src.OAuth.ClientID
		}
		if src.OAuth.ClientSecret != "" {
			dst.OAuth.ClientSecret = src.OAuth.ClientSecret
		}
		if src.OAuth.RedirectURI != "" {
			dst.OAuth.RedirectURI = src.OAuth.RedirectURI
		}
		if src.OAuth.IssuerURL != "" {
			dst.OAuth.IssuerURL = src.OAuth.IssuerURL
		}
		if len(src.OAuth.Scopes) > 0 {
			dst.OAuth.Scopes = append([]string(nil), src.OAuth.Scopes...)
		}
	}
}

func readEnvLayer() *ConfigFile {
	cfg := &ConfigFile{}
	cfg.AccountID = strings.TrimSpace(os.Getenv("CF_ACCOUNT_ID"))
	cfg.APIToken = strings.TrimSpace(os.Getenv("CF_API_TOKEN"))
	cfg.WorkerName = strings.TrimSpace(os.Getenv("CF_WORKER_NAME"))
	cfg.R2BucketName = strings.TrimSpace(os.Getenv("CF_R2_BUCKET"))
	mode := strings.ToLower(strings.TrimSpace(os.Getenv("CF_STORAGE_MODE")))
	if mode == "auto" || mode == "r2" || mode == "kv" {
		cfg.StorageMode = mode
	}
	cfg.KVNamespaceID = strings.TrimSpace(os.Getenv("CF_KV_NAMESPACE_ID"))
	cfg.KVNamespaceTitle = strings.TrimSpace(os.Getenv("CF_KV_NAMESPACE_TITLE"))
	cfg.DefaultCache = strings.TrimSpace(os.Getenv("CF_DEFAULT_CACHE"))
	if tr := strings.ToLower(strings.TrimSpace(os.Getenv("CF_DEFAULT_TRACK"))); tr != "" {
		b := tr == "1" || tr == "true" || tr == "yes"
		cfg.DefaultTrack = &b
	}
	cfg.CustomDomain = strings.TrimSpace(os.Getenv("CF_CUSTOM_DOMAIN"))
	cfg.SiteTitle = strings.TrimSpace(os.Getenv("CF_SITE_TITLE"))
	if lang := strings.TrimSpace(os.Getenv("CF_DROP_LANG")); lang != "" {
		cfg.Language = NormalizeLocale(lang, DefaultLocale)
	}
	oauth := &OAuthClientConfig{
		ClientID:     strings.TrimSpace(os.Getenv("CF_OAUTH_CLIENT_ID")),
		ClientSecret: strings.TrimSpace(os.Getenv("CF_OAUTH_CLIENT_SECRET")),
		RedirectURI:  strings.TrimSpace(os.Getenv("CF_OAUTH_REDIRECT_URI")),
		IssuerURL:    strings.TrimSpace(os.Getenv("CF_OAUTH_ISSUER_URL")),
	}
	if rawScopes := strings.TrimSpace(os.Getenv("CF_OAUTH_SCOPES")); rawScopes != "" {
		for _, s := range strings.FieldsFunc(rawScopes, func(r rune) bool { return r == ' ' || r == ',' || r == '\t' }) {
			if s != "" {
				oauth.Scopes = append(oauth.Scopes, s)
			}
		}
	}
	if oauth.ClientID != "" || oauth.ClientSecret != "" || oauth.RedirectURI != "" || oauth.IssuerURL != "" || len(oauth.Scopes) > 0 {
		cfg.OAuth = oauth
	}
	return cfg
}

func LoadConfig(opts LoadOptions) (*ResolvedConfig, error) {
	globalPath := opts.GlobalConfigPath
	if globalPath == "" {
		globalPath = GetGlobalConfigPath()
	}
	oauthTokenPath := opts.OAuthTokenPath
	if oauthTokenPath == "" {
		oauthTokenPath = GetOAuthTokenPath()
	}

	var loadedSources []string
	merged := &ConfigFile{}

	if gCfg, err := readConfigFileIfExists(globalPath); err != nil {
		return nil, err
	} else if gCfg != nil {
		applyLayer(merged, gCfg)
		loadedSources = append(loadedSources, globalPath)
	}

	if projectPath := FindProjectConfigPath(opts.Cwd); projectPath != "" {
		if pCfg, err := readConfigFileIfExists(projectPath); err != nil {
			return nil, err
		} else if pCfg != nil {
			applyLayer(merged, pCfg)
			loadedSources = append(loadedSources, projectPath)
		}
	}

	applyLayer(merged, readEnvLayer())
	if w := strings.TrimSpace(opts.WorkerOverride); w != "" {
		merged.WorkerName = w
	}

	oauthTokens, _ := LoadOAuthTokens(oauthTokenPath)

	authMode := "none"
	effectiveToken := ""
	if tok := strings.TrimSpace(merged.APIToken); tok != "" {
		authMode = "api-token"
		effectiveToken = tok
	} else if oauthTokens != nil && oauthTokens.AccessToken != "" {
		authMode = "oauth"
		effectiveToken = oauthTokens.AccessToken
	}

	clientID := DefaultOAuthClientID
	clientSecret := ""
	redirectURI := DefaultOAuthRedirectURI
	issuerURL := DefaultOAuthIssuerURL
	scopes := append([]string(nil), DefaultOAuthScopes...)
	if merged.OAuth != nil {
		if merged.OAuth.ClientID != "" {
			clientID = merged.OAuth.ClientID
		}
		if merged.OAuth.ClientSecret != "" {
			clientSecret = merged.OAuth.ClientSecret
		}
		if merged.OAuth.RedirectURI != "" {
			redirectURI = merged.OAuth.RedirectURI
		}
		if merged.OAuth.IssuerURL != "" {
			issuerURL = strings.TrimRight(merged.OAuth.IssuerURL, "/")
		}
		if len(merged.OAuth.Scopes) > 0 {
			scopes = merged.OAuth.Scopes
		}
	}
	seenScopes := map[string]bool{}
	var normScopes []string
	for _, s := range scopes {
		if s == "workers-scripts.write" {
			s = "workers-scripts.edit"
		}
		if !seenScopes[s] {
			seenScopes[s] = true
			normScopes = append(normScopes, s)
		}
	}

	workerName := merged.WorkerName
	if workerName == "" {
		workerName = DefaultWorkerName
	}
	r2Bucket := merged.R2BucketName
	if r2Bucket == "" {
		r2Bucket = DefaultR2BucketName
	}
	storageMode := merged.StorageMode
	if storageMode != "auto" && storageMode != "r2" && storageMode != "kv" {
		storageMode = "auto"
	}
	kvTitle := merged.KVNamespaceTitle
	if kvTitle == "" {
		kvTitle = DefaultKVNamespaceTitle
	}
	defaultCache := merged.DefaultCache
	if defaultCache == "" {
		defaultCache = "1h"
	}
	defaultTrack := false
	if merged.DefaultTrack != nil {
		defaultTrack = *merged.DefaultTrack
	}
	compatDate := merged.CompatibilityDate
	if compatDate == "" {
		compatDate = DefaultCompatibilityDate
	}
	siteTitle := merged.SiteTitle
	if siteTitle == "" {
		siteTitle = "cfdrop"
	}
	if loadedSources == nil {
		loadedSources = []string{}
	}

	return &ResolvedConfig{
		AccountID: merged.AccountID,
		APIToken:  effectiveToken,
		AuthMode:  authMode,
		OAuth: ResolvedOAuth{
			ClientID:     clientID,
			ClientSecret: clientSecret,
			RedirectURI:  redirectURI,
			Scopes:       normScopes,
			IssuerURL:    issuerURL,
		},
		OAuthTokens:       oauthTokens,
		OAuthTokenPath:    oauthTokenPath,
		WorkerName:        workerName,
		R2BucketName:      r2Bucket,
		StorageMode:       storageMode,
		KVNamespaceID:     merged.KVNamespaceID,
		KVNamespaceTitle:  kvTitle,
		DefaultCache:      defaultCache,
		DefaultTrack:      defaultTrack,
		CustomDomain:      strings.TrimRight(merged.CustomDomain, "/"),
		CompatibilityDate: compatDate,
		SiteTitle:         siteTitle,
		Language:          NormalizeLocale(merged.Language, DefaultLocale),
		LoadedSources:     loadedSources,
	}, nil
}

func MaskToken(token string) string {
	trimmed := strings.TrimSpace(token)
	if trimmed == "" {
		return ""
	}
	if len([]rune(trimmed)) <= 10 {
		return "••••••"
	}
	return trimmed[:4] + "••••" + trimmed[len(trimmed)-4:]
}

func (c *ResolvedConfig) ToSafeSnapshot() SafeConfigSnapshot {
	snap := SafeConfigSnapshot{
		AccountID:        c.AccountID,
		AuthMode:         c.AuthMode,
		HasCredentials:   c.AccountID != "" && c.APIToken != "",
		MaskedToken:      MaskToken(c.APIToken),
		WorkerName:       c.WorkerName,
		R2BucketName:     c.R2BucketName,
		StorageMode:      c.StorageMode,
		KVNamespaceID:    c.KVNamespaceID,
		KVNamespaceTitle: c.KVNamespaceTitle,
		DefaultCache:     c.DefaultCache,
		DefaultTrack:     c.DefaultTrack,
		CustomDomain:     c.CustomDomain,
		SiteTitle:        c.SiteTitle,
		Language:         c.Language,
		OAuthClientID:    c.OAuth.ClientID,
		OAuthRedirectURI: c.OAuth.RedirectURI,
		LoadedSources:    c.LoadedSources,
	}
	if c.OAuthTokens != nil {
		snap.UserEmail = c.OAuthTokens.UserEmail
		snap.TokenExpiresAt = c.OAuthTokens.ExpiresAt
	}
	return snap
}

func SaveConfigFile(filePath string, cfg *ConfigFile) error {
	if err := os.MkdirAll(filepath.Dir(filePath), 0o755); err != nil {
		return err
	}
	data, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(filePath, append(data, '\n'), 0o600)
}

func UpdateSettings(opts LoadOptions, patch SettingsUpdateInput) (*ResolvedConfig, error) {
	targetPath := opts.GlobalConfigPath
	if targetPath == "" {
		targetPath = GetGlobalConfigPath()
	}
	if patch.SaveTarget != nil && *patch.SaveTarget == "project" {
		if existingProj := FindProjectConfigPath(opts.Cwd); existingProj != "" {
			targetPath = existingProj
		} else {
			cwd := opts.Cwd
			if cwd == "" {
				cwd, _ = os.Getwd()
			}
			targetPath = filepath.Join(cwd, ".cfdroprc.json")
		}
	}

	existing, err := readConfigFileIfExists(targetPath)
	if err != nil || existing == nil {
		existing = &ConfigFile{}
	}

	if patch.AccountID != nil {
		existing.AccountID = strings.TrimSpace(*patch.AccountID)
	}
	if patch.ClearAPIToken != nil && *patch.ClearAPIToken {
		existing.APIToken = ""
	} else if patch.APIToken != nil && strings.TrimSpace(*patch.APIToken) != "" {
		existing.APIToken = strings.TrimSpace(*patch.APIToken)
	}
	if patch.WorkerName != nil {
		existing.WorkerName = strings.TrimSpace(*patch.WorkerName)
	}
	if patch.R2BucketName != nil {
		existing.R2BucketName = strings.TrimSpace(*patch.R2BucketName)
	}
	if patch.StorageMode != nil {
		existing.StorageMode = *patch.StorageMode
	}
	if patch.KVNamespaceTitle != nil {
		existing.KVNamespaceTitle = strings.TrimSpace(*patch.KVNamespaceTitle)
	}
	if patch.DefaultCache != nil {
		existing.DefaultCache = strings.TrimSpace(*patch.DefaultCache)
	}
	if patch.DefaultTrack != nil {
		v := *patch.DefaultTrack
		existing.DefaultTrack = &v
	}
	if patch.CustomDomain != nil {
		existing.CustomDomain = strings.TrimRight(strings.TrimSpace(*patch.CustomDomain), "/")
	}
	if patch.SiteTitle != nil {
		existing.SiteTitle = strings.TrimSpace(*patch.SiteTitle)
	}
	if patch.Language != nil {
		existing.Language = NormalizeLocale(*patch.Language, DefaultLocale)
	}
	if patch.OAuthClientID != nil {
		if existing.OAuth == nil {
			existing.OAuth = &OAuthClientConfig{}
		}
		existing.OAuth.ClientID = strings.TrimSpace(*patch.OAuthClientID)
	}

	if err := SaveConfigFile(targetPath, existing); err != nil {
		return nil, err
	}
	return LoadConfig(opts)
}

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
