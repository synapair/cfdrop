package cloudflare

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"dev.cfdrop/app/internal/config"
	"dev.cfdrop/app/internal/crypto"
)

type OAuthEndpoints struct {
	AuthorizationEndpoint       string `json:"authorization_endpoint"`
	TokenEndpoint               string `json:"token_endpoint"`
	DeviceAuthorizationEndpoint string `json:"device_authorization_endpoint"`
	RevocationEndpoint          string `json:"revocation_endpoint"`
	UserinfoEndpoint            string `json:"userinfo_endpoint"`
}

func DiscoverOAuthEndpoints(issuerURL string, httpClient *http.Client) OAuthEndpoints {
	base := strings.TrimRight(issuerURL, "/")
	if base == "" {
		base = config.DefaultOAuthIssuerURL
	}
	fallback := OAuthEndpoints{
		AuthorizationEndpoint:       base + "/oauth2/auth",
		TokenEndpoint:               base + "/oauth2/token",
		DeviceAuthorizationEndpoint: base + "/oauth2/device/auth",
		RevocationEndpoint:          base + "/oauth2/revoke",
		UserinfoEndpoint:            base + "/oauth2/userinfo",
	}
	if httpClient == nil {
		httpClient = http.DefaultClient
	}
	resp, err := httpClient.Get(base + "/.well-known/openid-configuration")
	if err != nil {
		return fallback
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fallback
	}
	var doc OAuthEndpoints
	if err := json.NewDecoder(resp.Body).Decode(&doc); err != nil {
		return fallback
	}
	if doc.AuthorizationEndpoint == "" {
		doc.AuthorizationEndpoint = fallback.AuthorizationEndpoint
	}
	if doc.TokenEndpoint == "" {
		doc.TokenEndpoint = fallback.TokenEndpoint
	}
	if doc.DeviceAuthorizationEndpoint == "" {
		doc.DeviceAuthorizationEndpoint = fallback.DeviceAuthorizationEndpoint
	}
	if doc.RevocationEndpoint == "" {
		doc.RevocationEndpoint = fallback.RevocationEndpoint
	}
	if doc.UserinfoEndpoint == "" {
		doc.UserinfoEndpoint = fallback.UserinfoEndpoint
	}
	return doc
}

type rawTokenResponse struct {
	AccessToken      string `json:"access_token"`
	RefreshToken     string `json:"refresh_token"`
	ExpiresIn        int64  `json:"expires_in"`
	Scope            string `json:"scope"`
	TokenType        string `json:"token_type"`
	Error            string `json:"error"`
	ErrorDescription string `json:"error_description"`
}

func buildTokenSet(raw rawTokenResponse, clientID, issuerURL, prevRefresh string) (*config.OAuthTokenSet, error) {
	if raw.AccessToken == "" {
		msg := raw.ErrorDescription
		if msg == "" {
			msg = raw.Error
		}
		if msg == "" {
			msg = "missing access_token"
		}
		return nil, errors.New("OAuth token exchange failed: " + msg)
	}
	now := time.Now().UTC()
	var expiresAt string
	if raw.ExpiresIn > 0 {
		expiresAt = now.Add(time.Duration(raw.ExpiresIn) * time.Second).Format("2006-01-02T15:04:05.000Z")
	}
	refresh := raw.RefreshToken
	if refresh == "" {
		refresh = prevRefresh
	}
	tokType := raw.TokenType
	if tokType == "" {
		tokType = "Bearer"
	}
	return &config.OAuthTokenSet{
		AccessToken:  raw.AccessToken,
		RefreshToken: refresh,
		ExpiresAt:    expiresAt,
		Scope:        raw.Scope,
		TokenType:    tokType,
		ClientID:     clientID,
		IssuerURL:    strings.TrimRight(issuerURL, "/"),
		ObtainedAt:   now.Format("2006-01-02T15:04:05.000Z"),
	}, nil
}

func fetchUserEmail(userinfoEndpoint, accessToken string, httpClient *http.Client) string {
	if httpClient == nil {
		httpClient = http.DefaultClient
	}
	if userinfoEndpoint != "" {
		req, err := http.NewRequest(http.MethodGet, userinfoEndpoint, nil)
		if err == nil {
			req.Header.Set("Authorization", "Bearer "+accessToken)
			req.Header.Set("Accept", "application/json")
			if resp, err := httpClient.Do(req); err == nil {
				defer resp.Body.Close()
				if resp.StatusCode >= 200 && resp.StatusCode < 300 {
					var data struct {
						Email             string `json:"email"`
						PreferredUsername string `json:"preferred_username"`
					}
					if json.NewDecoder(resp.Body).Decode(&data) == nil {
						if data.Email != "" {
							return data.Email
						}
						if data.PreferredUsername != "" {
							return data.PreferredUsername
						}
					}
				}
			}
		}
	}
	req, err := http.NewRequest(http.MethodGet, "https://api.cloudflare.com/client/v4/user", nil)
	if err == nil {
		req.Header.Set("Authorization", "Bearer "+accessToken)
		req.Header.Set("Accept", "application/json")
		if resp, err := httpClient.Do(req); err == nil {
			defer resp.Body.Close()
			if resp.StatusCode >= 200 && resp.StatusCode < 300 {
				var data struct {
					Result struct {
						Email string `json:"email"`
					} `json:"result"`
				}
				if json.NewDecoder(resp.Body).Decode(&data) == nil && data.Result.Email != "" {
					return data.Result.Email
				}
			}
		}
	}
	return ""
}

func oauthCallbackHTML(success bool, message string) string {
	accent := "#ef4444"
	heading := "Authentication Failed"
	icon := "!"
	if success {
		accent = "#22c55e"
		heading = "Authentication Successful"
		icon = "✓"
	}
	replacer := strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;")
	safeMsg := replacer.Replace(message)
	return fmt.Sprintf(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>CF Drop — Cloudflare OAuth</title>
  <style>
    :root {
      color-scheme: dark light;
      --bg-canvas: #090b10;
      --bg-glow: rgba(244, 125, 32, 0.11);
      --bg-surface: #121722;
      --border-subtle: rgba(148, 163, 184, 0.14);
      --text-primary: #f1f5f9;
      --text-secondary: #94a3b8;
      --shadow: 0 24px 60px rgba(0, 0, 0, 0.55);
    }
    @media (prefers-color-scheme: light) {
      :root {
        --bg-canvas: #f6f8fb;
        --bg-glow: rgba(244, 125, 32, 0.09);
        --bg-surface: #ffffff;
        --border-subtle: #e2e8f0;
        --text-primary: #0f172a;
        --text-secondary: #475569;
        --shadow: 0 20px 50px rgba(15, 23, 42, 0.09);
      }
    }
    * { box-sizing: border-box; }
    body { margin:0; min-height:100vh; display:flex; flex-direction:column; align-items:center; justify-content:center;
           background-color:var(--bg-canvas); background-image:radial-gradient(640px circle at 50%% 0%%, var(--bg-glow), transparent 70%%);
           color:var(--text-primary); font-family:-apple-system,BlinkMacSystemFont,"Inter","Segoe UI",Roboto,sans-serif; padding:24px; }
    .brand { display:flex; align-items:center; gap:9px; margin-bottom:18px; font-weight:700; font-size:15px; letter-spacing:-0.02em; }
    .card { max-width:420px; width:100%%; background:var(--bg-surface); border:1px solid var(--border-subtle); border-radius:20px;
            padding:30px 28px; text-align:center; box-shadow:var(--shadow); }
    .dot { width:48px; height:48px; border-radius:14px; background:%s1f; border:1.5px solid %s66;
           color:%s; display:grid; place-items:center; font-size:1.4rem; font-weight:700; margin:0 auto 16px; }
    h1 { margin:0 0 8px; font-size:19px; font-weight:700; letter-spacing:-0.025em; color:var(--text-primary); }
    p { margin:0; font-size:13.75px; color:var(--text-secondary); line-height:1.55; }
  </style>
</head>
<body>
  <div class="brand">
    <svg width="24" height="24" viewBox="0 0 1024 1024" aria-hidden="true"><path fill="#f47d20" fill-rule="evenodd" d="M241.5,769.04h511.43c87.58.27,158.8-70.52,159.07-158.1.26-87-69.61-157.96-156.59-159.05,4.38-104.28-76.6-192.37-180.88-196.75-83.93-3.53-160.12,48.77-186.99,128.36-63.31-20.07-130.91,14.97-150.98,78.29-4.98,15.69-6.68,32.24-5,48.62-71.32,5.5-124.67,67.77-119.17,139.08,5.2,67.46,61.45,119.54,129.11,119.55ZM511.09,414.86c34.36,50.22,92.51,130.83,92.51,183.69s-41.42,92.51-92.51,92.51-92.51-41.42-92.51-92.51,58.15-133.48,92.51-183.69Z"/></svg>
    <span>CF Drop</span>
  </div>
  <main class="card">
    <div class="dot">%s</div>
    <h1>%s</h1>
    <p>%s</p>
  </main>
</body>
</html>`, accent, accent, accent, icon, heading, safeMsg)
}

func LoginWithBrowserPkce(
	ctx context.Context,
	cfg *config.ResolvedConfig,
	clientIDOverride string,
	httpClient *http.Client,
	onAuthURL func(authorizeURL string),
) (*config.OAuthTokenSet, error) {
	if httpClient == nil {
		httpClient = http.DefaultClient
	}
	clientID := strings.TrimSpace(clientIDOverride)
	if clientID == "" {
		clientID = cfg.OAuth.ClientID
	}
	if clientID == "" {
		return nil, errors.New("OAuth clientId is required")
	}

	endpoints := DiscoverOAuthEndpoints(cfg.OAuth.IssuerURL, httpClient)
	pkce, err := crypto.GeneratePkcePair()
	if err != nil {
		return nil, err
	}
	expectedState, err := crypto.GenerateRandomSecret(24)
	if err != nil {
		return nil, err
	}

	parsedRedirect, err := url.Parse(cfg.OAuth.RedirectURI)
	if err != nil {
		return nil, err
	}
	host := parsedRedirect.Hostname()
	if host == "" || host == "localhost" {
		host = "127.0.0.1"
	}
	port := parsedRedirect.Port()
	if port == "" {
		port = "8976"
	}
	callbackPath := parsedRedirect.Path
	if callbackPath == "" {
		callbackPath = "/oauth/callback"
	}

	ln, err := net.Listen("tcp", net.JoinHostPort(host, port))
	if err != nil {
		return nil, fmt.Errorf("failed to start local OAuth callback server: %w", err)
	}
	defer ln.Close()

	effectiveRedirect := parsedRedirect.String()
	if port == "0" {
		u := *parsedRedirect
		u.Host = ln.Addr().String()
		effectiveRedirect = u.String()
	}

	type result struct {
		tok *config.OAuthTokenSet
		err error
	}
	resCh := make(chan result, 1)

	mux := http.NewServeMux()
	mux.HandleFunc(callbackPath, func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		if errParam := q.Get("error"); errParam != "" {
			msg := q.Get("error_description")
			if msg == "" {
				msg = errParam
			}
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(http.StatusBadRequest)
			_, _ = io.WriteString(w, oauthCallbackHTML(false, msg))
			select {
			case resCh <- result{err: errors.New("OAuth authorization denied: " + msg)}:
			default:
			}
			return
		}
		if q.Get("state") != expectedState {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(http.StatusBadRequest)
			_, _ = io.WriteString(w, oauthCallbackHTML(false, "State verification failed."))
			select {
			case resCh <- result{err: errors.New("OAuth state mismatch")}:
			default:
			}
			return
		}
		code := q.Get("code")
		if code == "" {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(http.StatusBadRequest)
			_, _ = io.WriteString(w, oauthCallbackHTML(false, "Missing authorization code."))
			select {
			case resCh <- result{err: errors.New("OAuth callback missing code")}:
			default:
			}
			return
		}

		form := url.Values{}
		form.Set("grant_type", "authorization_code")
		form.Set("client_id", clientID)
		form.Set("code", code)
		form.Set("redirect_uri", effectiveRedirect)
		form.Set("code_verifier", pkce.CodeVerifier)
		if cfg.OAuth.ClientSecret != "" {
			form.Set("client_secret", cfg.OAuth.ClientSecret)
		}

		resp, err := httpClient.PostForm(endpoints.TokenEndpoint, form)
		if err != nil {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(http.StatusInternalServerError)
			_, _ = io.WriteString(w, oauthCallbackHTML(false, err.Error()))
			select {
			case resCh <- result{err: err}:
			default:
			}
			return
		}
		defer resp.Body.Close()
		var raw rawTokenResponse
		_ = json.NewDecoder(resp.Body).Decode(&raw)
		if resp.StatusCode < 200 || resp.StatusCode >= 300 || raw.Error != "" {
			msg := raw.ErrorDescription
			if msg == "" {
				msg = raw.Error
			}
			if msg == "" {
				msg = fmt.Sprintf("HTTP %d", resp.StatusCode)
			}
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(http.StatusInternalServerError)
			_, _ = io.WriteString(w, oauthCallbackHTML(false, msg))
			select {
			case resCh <- result{err: errors.New(msg)}:
			default:
			}
			return
		}

		tok, err := buildTokenSet(raw, clientID, cfg.OAuth.IssuerURL, "")
		if err != nil {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(http.StatusInternalServerError)
			_, _ = io.WriteString(w, oauthCallbackHTML(false, err.Error()))
			select {
			case resCh <- result{err: err}:
			default:
			}
			return
		}
		tok.UserEmail = fetchUserEmail(endpoints.UserinfoEndpoint, tok.AccessToken, httpClient)
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.WriteHeader(http.StatusOK)
		_, _ = io.WriteString(w, oauthCallbackHTML(true, "You are now signed in to CF Drop. You can close this tab and return to the app."))
		select {
		case resCh <- result{tok: tok}:
		default:
		}
	})

	srv := &http.Server{Handler: mux}
	go func() { _ = srv.Serve(ln) }()
	defer func() {
		shutCtx, cancel := context.WithTimeout(context.Background(), time.Second)
		defer cancel()
		_ = srv.Shutdown(shutCtx)
	}()

	authURL, _ := url.Parse(endpoints.AuthorizationEndpoint)
	aq := authURL.Query()
	aq.Set("response_type", "code")
	aq.Set("client_id", clientID)
	aq.Set("redirect_uri", effectiveRedirect)
	aq.Set("scope", strings.Join(cfg.OAuth.Scopes, " "))
	aq.Set("state", expectedState)
	aq.Set("code_challenge", pkce.CodeChallenge)
	aq.Set("code_challenge_method", pkce.CodeChallengeMethod)
	authURL.RawQuery = aq.Encode()

	if onAuthURL != nil {
		onAuthURL(authURL.String())
	}

	timer := time.NewTimer(3 * time.Minute)
	defer timer.Stop()

	select {
	case <-ctx.Done():
		return nil, errors.New("OAuth login cancelled")
	case <-timer.C:
		return nil, errors.New("OAuth login timed out waiting for browser callback")
	case r := <-resCh:
		return r.tok, r.err
	}
}

type DeviceCodePromptInfo struct {
	UserCode                string
	VerificationURI         string
	VerificationURIComplete string
	ExpiresIn               int
	Interval                int
	DeviceCode              string
	Endpoints               OAuthEndpoints
	ClientID                string
}

func StartDeviceAuthorization(cfg *config.ResolvedConfig, clientIDOverride string, httpClient *http.Client) (*DeviceCodePromptInfo, error) {
	if httpClient == nil {
		httpClient = http.DefaultClient
	}
	clientID := strings.TrimSpace(clientIDOverride)
	if clientID == "" {
		clientID = cfg.OAuth.ClientID
	}
	endpoints := DiscoverOAuthEndpoints(cfg.OAuth.IssuerURL, httpClient)
	form := url.Values{}
	form.Set("client_id", clientID)
	form.Set("scope", strings.Join(cfg.OAuth.Scopes, " "))

	resp, err := httpClient.PostForm(endpoints.DeviceAuthorizationEndpoint, form)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	var raw struct {
		DeviceCode              string `json:"device_code"`
		UserCode                string `json:"user_code"`
		VerificationURI         string `json:"verification_uri"`
		VerificationURIComplete string `json:"verification_uri_complete"`
		ExpiresIn               int    `json:"expires_in"`
		Interval                int    `json:"interval"`
		Error                   string `json:"error"`
		ErrorDescription        string `json:"error_description"`
	}
	_ = json.NewDecoder(resp.Body).Decode(&raw)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 || raw.Error != "" || raw.DeviceCode == "" || raw.UserCode == "" {
		msg := raw.ErrorDescription
		if msg == "" {
			msg = raw.Error
		}
		if msg == "" {
			msg = "invalid device authorization response"
		}
		return nil, fmt.Errorf("OAuth device authorization failed (%d): %s", resp.StatusCode, msg)
	}
	if raw.ExpiresIn <= 0 {
		raw.ExpiresIn = 600
	}
	if raw.Interval <= 0 {
		raw.Interval = 5
	}
	if raw.VerificationURI == "" {
		raw.VerificationURI = strings.TrimRight(cfg.OAuth.IssuerURL, "/") + "/oauth2/device"
	}
	return &DeviceCodePromptInfo{
		UserCode:                raw.UserCode,
		VerificationURI:         raw.VerificationURI,
		VerificationURIComplete: raw.VerificationURIComplete,
		ExpiresIn:               raw.ExpiresIn,
		Interval:                raw.Interval,
		DeviceCode:              raw.DeviceCode,
		Endpoints:               endpoints,
		ClientID:                clientID,
	}, nil
}

func PollDeviceAuthorization(ctx context.Context, cfg *config.ResolvedConfig, info *DeviceCodePromptInfo, httpClient *http.Client) (*config.OAuthTokenSet, error) {
	if httpClient == nil {
		httpClient = http.DefaultClient
	}
	interval := time.Duration(info.Interval) * time.Second
	if interval < time.Second {
		interval = 5 * time.Second
	}
	deadline := time.Now().Add(time.Duration(info.ExpiresIn) * time.Second)

	for time.Now().Before(deadline) {
		timer := time.NewTimer(interval)
		select {
		case <-ctx.Done():
			timer.Stop()
			return nil, errors.New("OAuth device login cancelled")
		case <-timer.C:
		}

		form := url.Values{}
		form.Set("grant_type", "urn:ietf:params:oauth:grant-type:device_code")
		form.Set("device_code", info.DeviceCode)
		form.Set("client_id", info.ClientID)
		if cfg.OAuth.ClientSecret != "" {
			form.Set("client_secret", cfg.OAuth.ClientSecret)
		}
		resp, err := httpClient.PostForm(info.Endpoints.TokenEndpoint, form)
		if err != nil {
			return nil, err
		}
		var raw rawTokenResponse
		_ = json.NewDecoder(resp.Body).Decode(&raw)
		resp.Body.Close()

		if resp.StatusCode >= 200 && resp.StatusCode < 300 && raw.AccessToken != "" {
			tok, err := buildTokenSet(raw, info.ClientID, cfg.OAuth.IssuerURL, "")
			if err != nil {
				return nil, err
			}
			tok.UserEmail = fetchUserEmail(info.Endpoints.UserinfoEndpoint, tok.AccessToken, httpClient)
			return tok, nil
		}
		switch raw.Error {
		case "authorization_pending":
			continue
		case "slow_down":
			interval += 5 * time.Second
			continue
		case "expired_token":
			return nil, errors.New("device authorization code expired")
		case "access_denied":
			return nil, errors.New("OAuth authorization was denied by the user")
		default:
			msg := raw.ErrorDescription
			if msg == "" {
				msg = raw.Error
			}
			return nil, fmt.Errorf("OAuth device token polling failed: %s", msg)
		}
	}
	return nil, errors.New("OAuth device authorization timed out")
}

func IsTokenExpiringSoon(tok *config.OAuthTokenSet) bool {
	if tok == nil || tok.ExpiresAt == "" {
		return false
	}
	exp, err := time.Parse(time.RFC3339Nano, tok.ExpiresAt)
	if err != nil {
		exp, err = time.Parse(time.RFC3339, tok.ExpiresAt)
		if err != nil {
			return false
		}
	}
	return time.Now().Add(60 * time.Second).After(exp)
}

func ResolveValidAuthConfig(cfg *config.ResolvedConfig, httpClient *http.Client) (*config.ResolvedConfig, error) {
	if cfg.AuthMode != "oauth" || cfg.OAuthTokens == nil || !IsTokenExpiringSoon(cfg.OAuthTokens) {
		return cfg, nil
	}
	if cfg.OAuthTokens.RefreshToken == "" {
		return nil, errors.New("OAuth access token expired and no refresh token is available; please sign in again")
	}
	if httpClient == nil {
		httpClient = http.DefaultClient
	}
	issuer := cfg.OAuthTokens.IssuerURL
	if issuer == "" {
		issuer = config.DefaultOAuthIssuerURL
	}
	endpoints := DiscoverOAuthEndpoints(issuer, httpClient)
	form := url.Values{}
	form.Set("grant_type", "refresh_token")
	form.Set("refresh_token", cfg.OAuthTokens.RefreshToken)
	form.Set("client_id", cfg.OAuthTokens.ClientID)
	if cfg.OAuth.ClientSecret != "" {
		form.Set("client_secret", cfg.OAuth.ClientSecret)
	}
	resp, err := httpClient.PostForm(endpoints.TokenEndpoint, form)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	var raw rawTokenResponse
	_ = json.NewDecoder(resp.Body).Decode(&raw)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 || raw.Error != "" {
		return nil, fmt.Errorf("failed to refresh OAuth token (%d): %s", resp.StatusCode, raw.ErrorDescription)
	}
	refreshed, err := buildTokenSet(raw, cfg.OAuthTokens.ClientID, issuer, cfg.OAuthTokens.RefreshToken)
	if err != nil {
		return nil, err
	}
	if refreshed.UserEmail == "" {
		refreshed.UserEmail = cfg.OAuthTokens.UserEmail
	}
	if err := config.SaveOAuthTokens(cfg.OAuthTokenPath, refreshed); err != nil {
		return nil, err
	}
	cfg.OAuthTokens = refreshed
	cfg.APIToken = refreshed.AccessToken
	return cfg, nil
}

func LogoutOAuth(tokenPath, clientSecret string, httpClient *http.Client) error {
	if httpClient == nil {
		httpClient = http.DefaultClient
	}
	existing, _ := config.LoadOAuthTokens(tokenPath)
	if existing != nil && existing.ClientID != "" {
		endpoints := DiscoverOAuthEndpoints(existing.IssuerURL, httpClient)
		tokenToRevoke := existing.RefreshToken
		if tokenToRevoke == "" {
			tokenToRevoke = existing.AccessToken
		}
		form := url.Values{}
		form.Set("token", tokenToRevoke)
		form.Set("client_id", existing.ClientID)
		if clientSecret != "" {
			form.Set("client_secret", clientSecret)
		}
		_, _ = httpClient.PostForm(endpoints.RevocationEndpoint, form)
	}
	_, err := config.DeleteOAuthTokens(tokenPath)
	return err
}
