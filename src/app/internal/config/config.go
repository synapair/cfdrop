package config

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
)

const (
	AppDisplayName           = "CF Drop"
	AppName                  = "cfdrop"
	DefaultWorkerName        = "cfdrop"
	DefaultR2BucketName      = "cfdrop"
	DefaultKVNamespaceTitle  = "cfdrop"
	DefaultSiteTitle         = "CF Drop"
	DefaultCompatibilityDate = "2025-01-01"
	DefaultLocale            = "en"
	DefaultOAuthClientID     = "bb129fa485d56e71cbb9cec02abfdf03"
	DefaultOAuthIssuerURL    = "https://dash.cloudflare.com"
	DefaultOAuthRedirectURI  = "http://127.0.0.1:8976/oauth/callback"
	GatewayVersion           = "0.2.0"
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

func firstEnv(keys ...string) string {
	for _, k := range keys {
		if v := strings.TrimSpace(os.Getenv(k)); v != "" {
			return v
		}
	}
	return ""
}

func readEnvLayer() *ConfigFile {
	cfg := &ConfigFile{}
	cfg.AccountID = firstEnv("CFDROP_ACCOUNT_ID", "CF_ACCOUNT_ID")
	cfg.APIToken = firstEnv("CFDROP_API_TOKEN", "CF_API_TOKEN")
	cfg.WorkerName = firstEnv("CFDROP_WORKER_NAME", "CF_WORKER_NAME")
	cfg.R2BucketName = firstEnv("CFDROP_R2_BUCKET", "CF_R2_BUCKET")
	mode := strings.ToLower(firstEnv("CFDROP_STORAGE_MODE", "CF_STORAGE_MODE"))
	if mode == "auto" || mode == "r2" || mode == "kv" {
		cfg.StorageMode = mode
	}
	cfg.KVNamespaceID = firstEnv("CFDROP_KV_NAMESPACE_ID", "CF_KV_NAMESPACE_ID")
	cfg.KVNamespaceTitle = firstEnv("CFDROP_KV_NAMESPACE_TITLE", "CF_KV_NAMESPACE_TITLE")
	cfg.DefaultCache = firstEnv("CFDROP_DEFAULT_CACHE", "CF_DEFAULT_CACHE")
	if tr := strings.ToLower(firstEnv("CFDROP_DEFAULT_TRACK", "CF_DEFAULT_TRACK")); tr != "" {
		b := tr == "1" || tr == "true" || tr == "yes"
		cfg.DefaultTrack = &b
	}
	cfg.CustomDomain = firstEnv("CFDROP_CUSTOM_DOMAIN", "CF_CUSTOM_DOMAIN")
	cfg.SiteTitle = firstEnv("CFDROP_SITE_TITLE", "CF_SITE_TITLE")
	if lang := firstEnv("CFDROP_LANG", "CF_DROP_LANG"); lang != "" {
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
		siteTitle = DefaultSiteTitle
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
