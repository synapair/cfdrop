package cloudflare

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"net/url"
	"regexp"
	"strings"
)

var enableR2Pattern = regexp.MustCompile(`(?i)enable\s+R2`)

type APIErrorItem struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

type APIError struct {
	Status   int
	Endpoint string
	Message  string
	Errors   []APIErrorItem
}

func (e *APIError) Error() string {
	return e.Message
}

func IsR2NotEnabledError(err error) bool {
	var apiErr *APIError
	if !errors.As(err, &apiErr) {
		return false
	}
	for _, item := range apiErr.Errors {
		if item.Code == 10042 {
			return true
		}
	}
	return enableR2Pattern.MatchString(apiErr.Message)
}

func GetR2DashboardURL(accountID string) string {
	return "https://dash.cloudflare.com/" + url.PathEscape(accountID) + "/r2/overview"
}

type AccountInfo struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type KvNamespaceInfo struct {
	ID    string `json:"id"`
	Title string `json:"title"`
}

type KvKeyEntry struct {
	Name string `json:"name"`
}

type R2BucketInfo struct {
	Name string `json:"name"`
}

type WorkerScriptInfo struct {
	ID         string `json:"id"`
	ModifiedOn string `json:"modified_on,omitempty"`
}

type WorkerBinding struct {
	Type        string `json:"type"`
	Name        string `json:"name"`
	NamespaceID string `json:"namespace_id,omitempty"`
	BucketName  string `json:"bucket_name,omitempty"`
	Text        string `json:"text,omitempty"`
}

type WorkerDeployMetadata struct {
	MainModule        string          `json:"main_module"`
	CompatibilityDate string          `json:"compatibility_date"`
	Bindings          []WorkerBinding `json:"bindings"`
	KeepBindings      []string        `json:"keep_bindings,omitempty"`
}

type WorkersDiag struct {
	OK        bool   `json:"ok"`
	Subdomain string `json:"subdomain,omitempty"`
	Error     string `json:"error,omitempty"`
}

type KvDiag struct {
	OK    bool   `json:"ok"`
	Count *int   `json:"count,omitempty"`
	Error string `json:"error,omitempty"`
}

type R2Diag struct {
	OK           bool   `json:"ok"`
	NotEnabled   bool   `json:"notEnabled,omitempty"`
	DashboardURL string `json:"dashboardUrl,omitempty"`
	Count        *int   `json:"count,omitempty"`
	Error        string `json:"error,omitempty"`
}

type ConnectionDiagnostics struct {
	OK      bool        `json:"ok"`
	Workers WorkersDiag `json:"workers"`
	KV      KvDiag      `json:"kv"`
	R2      R2Diag      `json:"r2"`
}

type cfEnvelope[T any] struct {
	Success    bool `json:"success"`
	Result     T    `json:"result"`
	ResultInfo struct {
		Cursor string `json:"cursor"`
	} `json:"result_info"`
	Errors []APIErrorItem `json:"errors"`
}

type Client struct {
	AccountID  string
	APIToken   string
	APIBaseURL string
	HTTPClient *http.Client
}

func NewClient(accountID, apiToken string, httpClient *http.Client) (*Client, error) {
	if accountID == "" {
		return nil, errors.New("Cloudflare accountId is required")
	}
	if apiToken == "" {
		return nil, errors.New("Cloudflare apiToken is required")
	}
	if httpClient == nil {
		httpClient = http.DefaultClient
	}
	return &Client{
		AccountID:  accountID,
		APIToken:   apiToken,
		APIBaseURL: "https://api.cloudflare.com/client/v4",
		HTTPClient: httpClient,
	}, nil
}

func formatCFError(prefix string, status int, path string, body []byte) *APIError {
	var parsed struct {
		Errors []APIErrorItem `json:"errors"`
	}
	_ = json.Unmarshal(body, &parsed)
	detail := strings.TrimSpace(string(body))
	if len(parsed.Errors) > 0 {
		parts := make([]string, 0, len(parsed.Errors))
		for _, e := range parsed.Errors {
			parts = append(parts, fmt.Sprintf("[%d] %s", e.Code, e.Message))
		}
		detail = strings.Join(parts, "; ")
	}
	return &APIError{
		Status:   status,
		Endpoint: path,
		Message:  fmt.Sprintf("%s (%d): %s", prefix, status, detail),
		Errors:   parsed.Errors,
	}
}

func requestJSON[T any](c *Client, method, path string, payload any) (T, error) {
	var zero T
	var bodyReader io.Reader
	if payload != nil {
		raw, err := json.Marshal(payload)
		if err != nil {
			return zero, err
		}
		bodyReader = bytes.NewReader(raw)
	}
	req, err := http.NewRequest(method, strings.TrimRight(c.APIBaseURL, "/")+path, bodyReader)
	if err != nil {
		return zero, err
	}
	req.Header.Set("Authorization", "Bearer "+c.APIToken)
	if payload != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := c.HTTPClient.Do(req)
	if err != nil {
		return zero, err
	}
	defer resp.Body.Close()
	rawResp, err := io.ReadAll(resp.Body)
	if err != nil {
		return zero, err
	}
	var env cfEnvelope[T]
	if err := json.Unmarshal(rawResp, &env); err != nil {
		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			return zero, formatCFError(fmt.Sprintf("Cloudflare API %s %s failed", method, path), resp.StatusCode, path, rawResp)
		}
		return zero, &APIError{
			Status:   resp.StatusCode,
			Endpoint: path,
			Message:  fmt.Sprintf("unexpected non-JSON response from Cloudflare API %s %s", method, path),
		}
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 || !env.Success {
		return zero, formatCFError(fmt.Sprintf("Cloudflare API %s %s failed", method, path), resp.StatusCode, path, rawResp)
	}
	return env.Result, nil
}

func ListAccountsWithToken(accessToken, baseURL string, httpClient *http.Client) ([]AccountInfo, error) {
	if baseURL == "" {
		baseURL = "https://api.cloudflare.com/client/v4"
	}
	if httpClient == nil {
		httpClient = http.DefaultClient
	}
	path := "/accounts?per_page=50"
	req, err := http.NewRequest(http.MethodGet, strings.TrimRight(baseURL, "/")+path, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)
	req.Header.Set("Accept", "application/json")
	resp, err := httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	rawResp, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}
	var env cfEnvelope[[]AccountInfo]
	if err := json.Unmarshal(rawResp, &env); err != nil || resp.StatusCode < 200 || resp.StatusCode >= 300 || !env.Success {
		return nil, formatCFError("Failed to list Cloudflare accounts", resp.StatusCode, path, rawResp)
	}
	if env.Result == nil {
		return []AccountInfo{}, nil
	}
	return env.Result, nil
}

func (c *Client) GetWorkersSubdomain() (string, error) {
	res, err := requestJSON[struct {
		Subdomain string `json:"subdomain"`
	}](c, http.MethodGet, "/accounts/"+c.AccountID+"/workers/subdomain", nil)
	if err != nil {
		return "", err
	}
	if res.Subdomain == "" {
		return "", errors.New("could not resolve Cloudflare workers.dev subdomain")
	}
	return res.Subdomain, nil
}

func (c *Client) ListWorkerScripts() ([]WorkerScriptInfo, error) {
	res, err := requestJSON[[]WorkerScriptInfo](c, http.MethodGet, "/accounts/"+c.AccountID+"/workers/scripts", nil)
	if err != nil {
		return nil, err
	}
	if res == nil {
		return []WorkerScriptInfo{}, nil
	}
	return res, nil
}

func (c *Client) WorkerExists(scriptName string) (bool, error) {
	path := "/accounts/" + c.AccountID + "/workers/scripts/" + url.PathEscape(scriptName)
	req, err := http.NewRequest(http.MethodGet, strings.TrimRight(c.APIBaseURL, "/")+path, nil)
	if err != nil {
		return false, err
	}
	req.Header.Set("Authorization", "Bearer "+c.APIToken)
	resp, err := c.HTTPClient.Do(req)
	if err != nil {
		return false, err
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusNotFound {
		return false, nil
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		body, _ := io.ReadAll(resp.Body)
		return false, formatCFError(fmt.Sprintf("Failed to inspect Worker %q", scriptName), resp.StatusCode, path, body)
	}
	return true, nil
}

func (c *Client) DeployWorkerModule(scriptName, moduleCode string, metadata WorkerDeployMetadata) error {
	path := "/accounts/" + c.AccountID + "/workers/scripts/" + url.PathEscape(scriptName)
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)

	metaHeader := make(textproto.MIMEHeader)
	metaHeader.Set("Content-Disposition", `form-data; name="metadata"`)
	metaHeader.Set("Content-Type", "application/json")
	metaPart, err := mw.CreatePart(metaHeader)
	if err != nil {
		return err
	}
	metaBytes, err := json.Marshal(metadata)
	if err != nil {
		return err
	}
	if _, err := metaPart.Write(metaBytes); err != nil {
		return err
	}

	scriptHeader := make(textproto.MIMEHeader)
	scriptHeader.Set("Content-Disposition", fmt.Sprintf(`form-data; name="%s"; filename="%s"`, metadata.MainModule, metadata.MainModule))
	scriptHeader.Set("Content-Type", "application/javascript+module")
	scriptPart, err := mw.CreatePart(scriptHeader)
	if err != nil {
		return err
	}
	if _, err := scriptPart.Write([]byte(moduleCode)); err != nil {
		return err
	}
	if err := mw.Close(); err != nil {
		return err
	}

	req, err := http.NewRequest(http.MethodPut, strings.TrimRight(c.APIBaseURL, "/")+path, &body)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+c.APIToken)
	req.Header.Set("Content-Type", mw.FormDataContentType())

	resp, err := c.HTTPClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	rawResp, _ := io.ReadAll(resp.Body)
	var env cfEnvelope[json.RawMessage]
	_ = json.Unmarshal(rawResp, &env)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 || !env.Success {
		return formatCFError(fmt.Sprintf("Failed to deploy Worker %q", scriptName), resp.StatusCode, path, rawResp)
	}
	return nil
}

func (c *Client) EnableWorkersDevSubdomain(scriptName string) error {
	path := "/accounts/" + c.AccountID + "/workers/scripts/" + url.PathEscape(scriptName) + "/subdomain"
	_, err := requestJSON[json.RawMessage](c, http.MethodPost, path, map[string]bool{"enabled": true})
	return err
}

func (c *Client) ListKvNamespaces() ([]KvNamespaceInfo, error) {
	return requestJSON[[]KvNamespaceInfo](c, http.MethodGet, "/accounts/"+c.AccountID+"/storage/kv/namespaces?per_page=100", nil)
}

func (c *Client) CreateKvNamespace(title string) (KvNamespaceInfo, error) {
	return requestJSON[KvNamespaceInfo](c, http.MethodPost, "/accounts/"+c.AccountID+"/storage/kv/namespaces", map[string]string{"title": title})
}

func (c *Client) EnsureKvNamespace(title, explicitID string) (id string, resolvedTitle string, created bool, err error) {
	if explicitID != "" {
		return explicitID, title, false, nil
	}
	list, err := c.ListKvNamespaces()
	if err != nil {
		return "", "", false, err
	}
	for _, ns := range list {
		if ns.Title == title {
			return ns.ID, ns.Title, false, nil
		}
	}
	ns, err := c.CreateKvNamespace(title)
	if err != nil {
		return "", "", false, err
	}
	return ns.ID, ns.Title, true, nil
}

func (c *Client) PutKvValue(namespaceID, key string, data []byte, contentType string) error {
	path := "/accounts/" + c.AccountID + "/storage/kv/namespaces/" + url.PathEscape(namespaceID) + "/values/" + url.PathEscape(key)
	req, err := http.NewRequest(http.MethodPut, strings.TrimRight(c.APIBaseURL, "/")+path, bytes.NewReader(data))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+c.APIToken)
	req.Header.Set("Content-Type", contentType)
	resp, err := c.HTTPClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		raw, _ := io.ReadAll(resp.Body)
		return formatCFError(fmt.Sprintf("Failed to write KV key %q", key), resp.StatusCode, path, raw)
	}
	return nil
}

func (c *Client) GetKvValue(namespaceID, key string) (string, bool, error) {
	path := "/accounts/" + c.AccountID + "/storage/kv/namespaces/" + url.PathEscape(namespaceID) + "/values/" + url.PathEscape(key)
	req, err := http.NewRequest(http.MethodGet, strings.TrimRight(c.APIBaseURL, "/")+path, nil)
	if err != nil {
		return "", false, err
	}
	req.Header.Set("Authorization", "Bearer "+c.APIToken)
	resp, err := c.HTTPClient.Do(req)
	if err != nil {
		return "", false, err
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusNotFound {
		return "", false, nil
	}
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		return "", false, err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", false, formatCFError(fmt.Sprintf("Failed to read KV key %q", key), resp.StatusCode, path, raw)
	}
	return string(raw), true, nil
}

func (c *Client) DeleteKvValue(namespaceID, key string) error {
	path := "/accounts/" + c.AccountID + "/storage/kv/namespaces/" + url.PathEscape(namespaceID) + "/values/" + url.PathEscape(key)
	req, err := http.NewRequest(http.MethodDelete, strings.TrimRight(c.APIBaseURL, "/")+path, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+c.APIToken)
	resp, err := c.HTTPClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusNotFound && (resp.StatusCode < 200 || resp.StatusCode >= 300) {
		raw, _ := io.ReadAll(resp.Body)
		return formatCFError(fmt.Sprintf("Failed to delete KV key %q", key), resp.StatusCode, path, raw)
	}
	return nil
}

func (c *Client) ListKvKeys(namespaceID, prefix string) ([]KvKeyEntry, error) {
	var all []KvKeyEntry
	cursor := ""
	for page := 0; page < 10; page++ {
		vals := url.Values{}
		if prefix != "" {
			vals.Set("prefix", prefix)
		}
		if cursor != "" {
			vals.Set("cursor", cursor)
		}
		query := ""
		if enc := vals.Encode(); enc != "" {
			query = "?" + enc
		}
		path := "/accounts/" + c.AccountID + "/storage/kv/namespaces/" + url.PathEscape(namespaceID) + "/keys" + query
		req, err := http.NewRequest(http.MethodGet, strings.TrimRight(c.APIBaseURL, "/")+path, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("Authorization", "Bearer "+c.APIToken)
		resp, err := c.HTTPClient.Do(req)
		if err != nil {
			return nil, err
		}
		rawResp, readErr := io.ReadAll(resp.Body)
		resp.Body.Close()
		if readErr != nil {
			return nil, readErr
		}
		var env cfEnvelope[[]KvKeyEntry]
		if err := json.Unmarshal(rawResp, &env); err != nil || resp.StatusCode < 200 || resp.StatusCode >= 300 || !env.Success {
			return nil, formatCFError(fmt.Sprintf("Cloudflare API GET %s failed", path), resp.StatusCode, path, rawResp)
		}
		all = append(all, env.Result...)
		next := strings.TrimSpace(env.ResultInfo.Cursor)
		if next == "" || next == cursor {
			break
		}
		cursor = next
	}
	return all, nil
}

func (c *Client) ListR2Buckets() ([]R2BucketInfo, error) {
	rawResult, err := requestJSON[json.RawMessage](c, http.MethodGet, "/accounts/"+c.AccountID+"/r2/buckets", nil)
	if err != nil {
		return nil, err
	}
	var list []R2BucketInfo
	if err := json.Unmarshal(rawResult, &list); err == nil {
		return list, nil
	}
	var wrapped struct {
		Buckets []R2BucketInfo `json:"buckets"`
	}
	if err := json.Unmarshal(rawResult, &wrapped); err == nil && wrapped.Buckets != nil {
		return wrapped.Buckets, nil
	}
	return []R2BucketInfo{}, nil
}

func (c *Client) CreateR2Bucket(name string) error {
	_, err := requestJSON[R2BucketInfo](c, http.MethodPost, "/accounts/"+c.AccountID+"/r2/buckets", map[string]string{"name": name})
	return err
}

func (c *Client) EnsureR2Bucket(name string) (bool, error) {
	buckets, err := c.ListR2Buckets()
	if err != nil {
		return false, err
	}
	for _, b := range buckets {
		if b.Name == name {
			return false, nil
		}
	}
	if err := c.CreateR2Bucket(name); err != nil {
		return false, err
	}
	return true, nil
}

func encodeR2Key(objectKey string) string {
	segs := strings.Split(objectKey, "/")
	for i, s := range segs {
		segs[i] = url.PathEscape(s)
	}
	return strings.Join(segs, "/")
}

func (c *Client) PutR2Object(bucketName, objectKey string, body io.Reader, contentLength int64, contentType string) error {
	path := "/accounts/" + c.AccountID + "/r2/buckets/" + url.PathEscape(bucketName) + "/objects/" + encodeR2Key(objectKey)
	req, err := http.NewRequest(http.MethodPut, strings.TrimRight(c.APIBaseURL, "/")+path, body)
	if err != nil {
		return err
	}
	if contentLength >= 0 {
		req.ContentLength = contentLength
	}
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	req.Header.Set("Authorization", "Bearer "+c.APIToken)
	req.Header.Set("Content-Type", contentType)
	resp, err := c.HTTPClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		raw, _ := io.ReadAll(resp.Body)
		return formatCFError(fmt.Sprintf("Failed to upload R2 object %q", objectKey), resp.StatusCode, path, raw)
	}
	return nil
}

func (c *Client) DeleteR2Object(bucketName, objectKey string) error {
	path := "/accounts/" + c.AccountID + "/r2/buckets/" + url.PathEscape(bucketName) + "/objects/" + encodeR2Key(objectKey)
	req, err := http.NewRequest(http.MethodDelete, strings.TrimRight(c.APIBaseURL, "/")+path, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+c.APIToken)
	resp, err := c.HTTPClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusNotFound && (resp.StatusCode < 200 || resp.StatusCode >= 300) {
		raw, _ := io.ReadAll(resp.Body)
		return formatCFError(fmt.Sprintf("Failed to delete R2 object %q", objectKey), resp.StatusCode, path, raw)
	}
	return nil
}

func (c *Client) VerifyConnection() ConnectionDiagnostics {
	var (
		sub        string
		workersErr error
		kvList     []KvNamespaceInfo
		kvErr      error
		r2List     []R2BucketInfo
		r2Err      error
	)

	done := make(chan struct{}, 3)
	go func() { sub, workersErr = c.GetWorkersSubdomain(); done <- struct{}{} }()
	go func() { kvList, kvErr = c.ListKvNamespaces(); done <- struct{}{} }()
	go func() { r2List, r2Err = c.ListR2Buckets(); done <- struct{}{} }()
	for i := 0; i < 3; i++ {
		<-done
	}

	diag := ConnectionDiagnostics{}
	if workersErr == nil {
		diag.Workers = WorkersDiag{OK: true, Subdomain: sub}
	} else {
		diag.Workers = WorkersDiag{OK: false, Error: workersErr.Error()}
	}
	if kvErr == nil {
		cnt := len(kvList)
		diag.KV = KvDiag{OK: true, Count: &cnt}
	} else {
		diag.KV = KvDiag{OK: false, Error: kvErr.Error()}
	}
	if r2Err == nil {
		cnt := len(r2List)
		diag.R2 = R2Diag{OK: true, Count: &cnt}
	} else if IsR2NotEnabledError(r2Err) {
		diag.R2 = R2Diag{
			OK:           false,
			NotEnabled:   true,
			DashboardURL: GetR2DashboardURL(c.AccountID),
			Error:        r2Err.Error(),
		}
	} else {
		diag.R2 = R2Diag{OK: false, Error: r2Err.Error()}
	}
	diag.OK = diag.Workers.OK && diag.KV.OK && (diag.R2.OK || diag.R2.NotEnabled)
	return diag
}
