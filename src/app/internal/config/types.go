package config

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
