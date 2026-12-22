// Data exchanged with cfdrop-host. Mirrors src/native/host/protocol.ts.

using System.Collections.Generic;

namespace CFDrop;

internal sealed record SafeConfig(
    string AccountId, string AuthMode, bool HasCredentials, string? UserEmail, string? MaskedToken,
    string WorkerName, string R2BucketName, string StorageMode, string KvNamespaceTitle,
    string? CustomDomain, string SiteTitle, string Language);

internal sealed record LocaleOption(string Code, string Name);
internal sealed record HostLinks(string AuthorName, string AuthorUrl, string RepositoryUrl);
internal sealed record HostInfo(
    string Version, SafeConfig Config, Dictionary<string, string> Messages, List<LocaleOption> Locales,
    HostLinks Links);

/// <summary>Only the values that are set are changed.</summary>
internal sealed record SettingsUpdate
{
    public string? AccountId { get; init; }
    public string? ApiToken { get; init; }
    public string? WorkerName { get; init; }
    public string? R2BucketName { get; init; }
    public string? KvNamespaceTitle { get; init; }
    public string? StorageMode { get; init; }
    public string? CustomDomain { get; init; }
    public string? SiteTitle { get; init; }
    public string? Language { get; init; }
}

internal sealed record Account(string Id, string Name);
internal sealed record Worker(string Name, bool? IsConfiguredDefault = null);
internal sealed record WorkerDiscovery(List<Worker> Workers, string? Subdomain = null, string? CustomDomain = null);

internal sealed record ServiceStatus(
    bool Ok, string? Subdomain, int? Count, bool? NotEnabled, string? DashboardUrl, string? Error);
internal sealed record Diagnostics(ServiceStatus Workers, ServiceStatus Kv, ServiceStatus R2);

internal sealed record LoginResult(SafeConfig Config, List<Account>? Accounts);
internal sealed record DeviceSession(
    string SessionId, string UserCode, string VerificationUri, string? VerificationUriComplete, double Interval);
internal sealed record DeviceStatus(string Status, SafeConfig? Config, List<Account>? Accounts, string? Error);

internal sealed record StagedFile(
    string Id, string Path, string FileName, long Size, string SizeLabel, string TypeLabel, string Category,
    bool IsEmpty, bool OpenedFromOs);

internal sealed record UploadForm(
    string WorkerName, bool CustomWorkerMode, string SlugMode, string AutoSlugPreview, string CustomSlug,
    string CachePreset, string CustomCacheHeader, string ExpirationPreset, string CustomExpiresLocal,
    bool PasswordEnabled, string Password, bool TrackingEnabled);

internal sealed record UploadDescription(
    string EndpointHost, string PreviewBase, string PreviewSlug, bool ShowCustomWorkerInput, bool WorkerInvalid,
    bool SlugInvalid, bool ExpiresInvalid);

internal sealed record UploadResult(
    string Slug, string FileName, string SizeLabel, string Category, string StorageLabel, string PublicUrl,
    string Markdown, bool PasswordProtected, bool TrackingEnabled, bool R2FallbackUsed);
internal sealed record UploadBatch(List<UploadResult> Results, string? Error);
internal sealed record DeployResult(string WorkerBaseUrl);

internal sealed record HistoryItem(
    string Key, string Slug, string FileName, string Category, string? WorkerName, string? StorageLabel,
    string PublicUrl, bool CanOpenUrl, string SizeLabel, string DateLabel, string? ExpiresLabel, bool Expired,
    bool PasswordProtected, bool TrackingEnabled);
internal sealed record HistoryMetrics(int Files, string VolumeLabel, int Protected, int Tracked);
internal sealed record HistoryPage(List<HistoryItem> Items, int Total, int RecentCount, HistoryMetrics Metrics);

internal sealed record CountryCount(string Code, int Count, double Share);
internal sealed record AccessEntry(string Country, string DateLabel, string Detail);
internal sealed record FileStats(
    int TotalViews, string LastAccessLabel, List<CountryCount> Countries, List<AccessEntry> Recent);

internal sealed record ShareJob(
    string Id, string FileName, string SizeLabel, string Category, string Status, string? PublicUrl, string? Error,
    string? ErrorCode);
internal sealed record LaunchRequest(List<string> Share, List<string> Open);

// Events

internal sealed record ProgressUpdate(string TaskId, string Step);
internal sealed record OpenUrl(string Url);
internal sealed record ShareJobsUpdate(List<ShareJob> Jobs, bool Busy);
internal sealed record ShareFinished(string ClipboardText, string Title, string Body, bool Failed);
