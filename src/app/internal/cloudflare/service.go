package cloudflare

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"sync"

	"dev.cfdrop/app/internal/config"
	"dev.cfdrop/app/internal/crypto"
)

type WorkerOption struct {
	Name                string `json:"name"`
	ModifiedOn          string `json:"modifiedOn,omitempty"`
	IsConfiguredDefault bool   `json:"isConfiguredDefault,omitempty"`
}

type WorkerDiscoveryResult struct {
	Workers      []WorkerOption `json:"workers"`
	Subdomain    string         `json:"subdomain,omitempty"`
	CustomDomain string         `json:"customDomain,omitempty"`
	Error        string         `json:"error,omitempty"`
}

type OAuthLoginResult struct {
	Config   config.SafeConfigSnapshot `json:"config"`
	Accounts []AccountInfo             `json:"accounts"`
}

type DeviceFlowStartResult struct {
	SessionID               string `json:"sessionId"`
	UserCode                string `json:"userCode"`
	VerificationURI         string `json:"verificationUri"`
	VerificationURIComplete string `json:"verificationUriComplete,omitempty"`
	ExpiresIn               int    `json:"expiresIn"`
	Interval                int    `json:"interval"`
}

type DeviceFlowStatusResult struct {
	Status   string                     `json:"status"` // "pending" | "completed" | "error" | "cancelled"
	Config   *config.SafeConfigSnapshot `json:"config,omitempty"`
	Accounts []AccountInfo              `json:"accounts,omitempty"`
	Error    string                     `json:"error,omitempty"`
}

type deviceSession struct {
	cancel context.CancelFunc
	status DeviceFlowStatusResult
}

type CoreService struct {
	LoadOpts       config.LoadOptions
	HistoryPath    string
	HTTPClient     *http.Client
	APIBaseURL     string
	OpenExternalFn func(url string) error

	mu             sync.Mutex
	deviceSessions map[string]*deviceSession
}

func NewCoreService(opts config.LoadOptions, historyPath string, openExternal func(string) error) *CoreService {
	if historyPath == "" {
		historyPath = config.GetUploadHistoryPath()
	}
	return &CoreService{
		LoadOpts:       opts,
		HistoryPath:    historyPath,
		HTTPClient:     http.DefaultClient,
		OpenExternalFn: openExternal,
		deviceSessions: make(map[string]*deviceSession),
	}
}

func (s *CoreService) loadResolved(workerOverride string) (*config.ResolvedConfig, error) {
	opts := s.LoadOpts
	if workerOverride != "" {
		opts.WorkerOverride = workerOverride
	}
	return config.LoadConfig(opts)
}

func (s *CoreService) createClient(workerOverride string) (*config.ResolvedConfig, *Client, error) {
	loaded, err := s.loadResolved(workerOverride)
	if err != nil {
		return nil, nil, err
	}
	active, err := ResolveValidAuthConfig(loaded, s.HTTPClient)
	if err != nil {
		return nil, nil, err
	}
	if active.AccountID == "" || active.APIToken == "" {
		return nil, nil, errors.New("missing Cloudflare credentials: configure Account ID and sign in or provide an API Token")
	}
	c, err := NewClient(active.AccountID, active.APIToken, s.HTTPClient)
	if err != nil {
		return nil, nil, err
	}
	if s.APIBaseURL != "" {
		c.APIBaseURL = s.APIBaseURL
	}
	return active, c, nil
}

func (s *CoreService) GetSafeConfig() (config.SafeConfigSnapshot, error) {
	cfg, err := s.loadResolved("")
	if err != nil {
		return config.SafeConfigSnapshot{}, err
	}
	return cfg.ToSafeSnapshot(), nil
}

func (s *CoreService) UpdateSettings(patch config.SettingsUpdateInput) (config.SafeConfigSnapshot, error) {
	cfg, err := config.UpdateSettings(s.LoadOpts, patch)
	if err != nil {
		return config.SafeConfigSnapshot{}, err
	}
	return cfg.ToSafeSnapshot(), nil
}

func (s *CoreService) VerifyConnection() (ConnectionDiagnostics, error) {
	_, client, err := s.createClient("")
	if err != nil {
		return ConnectionDiagnostics{}, err
	}
	return client.VerifyConnection(), nil
}

func (s *CoreService) ListAccounts() ([]AccountInfo, error) {
	loaded, err := s.loadResolved("")
	if err != nil {
		return nil, err
	}
	active, err := ResolveValidAuthConfig(loaded, s.HTTPClient)
	if err != nil || active.APIToken == "" {
		return []AccountInfo{}, nil
	}
	return ListAccountsWithToken(active.APIToken, s.APIBaseURL, s.HTTPClient)
}

func (s *CoreService) ListWorkers() (WorkerDiscoveryResult, error) {
	cfg, err := s.loadResolved("")
	if err != nil {
		return WorkerDiscoveryResult{}, err
	}
	if cfg.AccountID == "" || cfg.APIToken == "" {
		return WorkerDiscoveryResult{
			Workers:      []WorkerOption{{Name: cfg.WorkerName, IsConfiguredDefault: true}},
			CustomDomain: cfg.CustomDomain,
		}, nil
	}
	_, client, err := s.createClient("")
	if err != nil {
		return WorkerDiscoveryResult{
			Workers:      []WorkerOption{{Name: cfg.WorkerName, IsConfiguredDefault: true}},
			CustomDomain: cfg.CustomDomain,
			Error:        err.Error(),
		}, nil
	}

	scripts, scriptsErr := client.ListWorkerScripts()
	subdomain, _ := client.GetWorkersSubdomain()

	var workers []WorkerOption
	seen := map[string]bool{}
	if scriptsErr == nil {
		for _, sc := range scripts {
			seen[sc.ID] = true
			workers = append(workers, WorkerOption{
				Name:                sc.ID,
				ModifiedOn:          sc.ModifiedOn,
				IsConfiguredDefault: sc.ID == cfg.WorkerName,
			})
		}
	}
	if !seen[cfg.WorkerName] {
		workers = append([]WorkerOption{{Name: cfg.WorkerName, IsConfiguredDefault: true}}, workers...)
	}
	return WorkerDiscoveryResult{
		Workers:      workers,
		Subdomain:    subdomain,
		CustomDomain: cfg.CustomDomain,
	}, nil
}

func (s *CoreService) finalizeOAuthSession(tok *config.OAuthTokenSet, tokenPath string) (OAuthLoginResult, error) {
	if err := config.SaveOAuthTokens(tokenPath, tok); err != nil {
		return OAuthLoginResult{}, err
	}
	accounts, err := ListAccountsWithToken(tok.AccessToken, s.APIBaseURL, s.HTTPClient)
	if err != nil {
		accounts = []AccountInfo{}
	}
	cur, err := s.loadResolved("")
	if err == nil {
		clearTok := cur.AuthMode == "api-token"
		target := "global"
		if cur.AccountID == "" && len(accounts) > 0 {
			accID := accounts[0].ID
			_, _ = s.UpdateSettings(config.SettingsUpdateInput{
				AccountID:     &accID,
				ClearAPIToken: &clearTok,
				SaveTarget:    &target,
			})
		} else if clearTok {
			_, _ = s.UpdateSettings(config.SettingsUpdateInput{
				ClearAPIToken: &clearTok,
				SaveTarget:    &target,
			})
		}
	}
	snap, err := s.GetSafeConfig()
	if err != nil {
		return OAuthLoginResult{}, err
	}
	return OAuthLoginResult{Config: snap, Accounts: accounts}, nil
}

func (s *CoreService) LoginWithBrowserPkce(ctx context.Context, clientID string) (OAuthLoginResult, error) {
	cfg, err := s.loadResolved("")
	if err != nil {
		return OAuthLoginResult{}, err
	}
	tok, err := LoginWithBrowserPkce(ctx, cfg, clientID, s.HTTPClient, func(authURL string) {
		if s.OpenExternalFn != nil {
			_ = s.OpenExternalFn(authURL)
		}
	})
	if err != nil {
		return OAuthLoginResult{}, err
	}
	return s.finalizeOAuthSession(tok, cfg.OAuthTokenPath)
}

func (s *CoreService) StartDeviceFlow(clientID string) (DeviceFlowStartResult, error) {
	cfg, err := s.loadResolved("")
	if err != nil {
		return DeviceFlowStartResult{}, err
	}
	info, err := StartDeviceAuthorization(cfg, clientID, s.HTTPClient)
	if err != nil {
		return DeviceFlowStartResult{}, err
	}
	sessionID, err := crypto.GenerateRandomSecret(16)
	if err != nil {
		return DeviceFlowStartResult{}, err
	}
	ctx, cancel := context.WithCancel(context.Background())
	sess := &deviceSession{
		cancel: cancel,
		status: DeviceFlowStatusResult{Status: "pending"},
	}

	s.mu.Lock()
	s.deviceSessions[sessionID] = sess
	s.mu.Unlock()

	go func() {
		tok, err := PollDeviceAuthorization(ctx, cfg, info, s.HTTPClient)
		s.mu.Lock()
		defer s.mu.Unlock()
		if ctx.Err() != nil {
			sess.status = DeviceFlowStatusResult{Status: "cancelled"}
			return
		}
		if err != nil {
			sess.status = DeviceFlowStatusResult{Status: "error", Error: err.Error()}
			return
		}
		res, err := s.finalizeOAuthSession(tok, cfg.OAuthTokenPath)
		if err != nil {
			sess.status = DeviceFlowStatusResult{Status: "error", Error: err.Error()}
			return
		}
		sess.status = DeviceFlowStatusResult{
			Status:   "completed",
			Config:   &res.Config,
			Accounts: res.Accounts,
		}
	}()

	return DeviceFlowStartResult{
		SessionID:               sessionID,
		UserCode:                info.UserCode,
		VerificationURI:         info.VerificationURI,
		VerificationURIComplete: info.VerificationURIComplete,
		ExpiresIn:               info.ExpiresIn,
		Interval:                info.Interval,
	}, nil
}

func (s *CoreService) PollDeviceFlow(sessionID string) DeviceFlowStatusResult {
	s.mu.Lock()
	defer s.mu.Unlock()
	sess, ok := s.deviceSessions[sessionID]
	if !ok {
		return DeviceFlowStatusResult{Status: "error", Error: "Device login session not found or expired."}
	}
	if sess.status.Status != "pending" {
		snap := sess.status
		delete(s.deviceSessions, sessionID)
		return snap
	}
	return sess.status
}

func (s *CoreService) CancelDeviceFlow(sessionID string) {
	s.mu.Lock()
	sess, ok := s.deviceSessions[sessionID]
	if ok {
		delete(s.deviceSessions, sessionID)
	}
	s.mu.Unlock()
	if ok {
		sess.cancel()
	}
}

func (s *CoreService) Logout() (config.SafeConfigSnapshot, error) {
	cfg, err := s.loadResolved("")
	if err != nil {
		return config.SafeConfigSnapshot{}, err
	}
	_ = LogoutOAuth(cfg.OAuthTokenPath, cfg.OAuth.ClientSecret, s.HTTPClient)
	if cfg.AuthMode == "api-token" {
		clearTok := true
		target := "global"
		_, _ = s.UpdateSettings(config.SettingsUpdateInput{
			ClearAPIToken: &clearTok,
			SaveTarget:    &target,
		})
	}
	return s.GetSafeConfig()
}

func (s *CoreService) Upload(workerName string, input UploadInput) (*UploadResult, error) {
	cfg, client, err := s.createClient(strings.TrimSpace(workerName))
	if err != nil {
		return nil, err
	}
	return UploadFile(cfg, client, input, s.HistoryPath)
}

func (s *CoreService) DeployWorker(workerName string, rotateAuthSecret bool, onProgress ProgressFunc) (*DeployGatewayResult, error) {
	cfg, client, err := s.createClient(strings.TrimSpace(workerName))
	if err != nil {
		return nil, err
	}
	return DeployGateway(DeployGatewayOptions{
		Config:           cfg,
		Client:           client,
		RotateAuthSecret: rotateAuthSecret,
		OnProgress:       onProgress,
	})
}

func (s *CoreService) GetUploadHistory() ([]config.UploadHistoryEntry, error) {
	return config.LoadUploadHistory(s.HistoryPath)
}

func (s *CoreService) ClearUploadHistory() error {
	return config.ClearUploadHistory(s.HistoryPath)
}

func (s *CoreService) ListHostedFiles(workerName string) (*HostedFilesResult, error) {
	cfg, client, err := s.createClient(strings.TrimSpace(workerName))
	if err != nil {
		return nil, err
	}
	return ListFiles(cfg, client)
}

func (s *CoreService) GetFileStats(slug string) (*TrackerSummary, error) {
	cfg, client, err := s.createClient("")
	if err != nil {
		return nil, err
	}
	return GetFileStats(cfg, client, slug)
}

func (s *CoreService) DeleteHostedFile(slug string) (bool, string, error) {
	cfg, client, err := s.createClient("")
	if err != nil {
		return false, "", err
	}
	return DeleteFile(cfg, client, slug, s.HistoryPath)
}
