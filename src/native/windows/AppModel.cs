// The state of the app and everything it asks cfdrop-host to do. The views read this model, call
// its methods, and redraw when a topic they listen to is published.

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Media.Imaging;

namespace CFDrop;

internal enum Topic
{
    Language, Config, Workers, Files, Progress, Form, FormInfo, History, Tab, Theme, Dialog, Share,
}

internal enum ToastKind { Info, Success, Error }

internal sealed class AppModel
{
    private static readonly HistoryPage EmptyHistory = new([], 0, 0, new(0, "", 0, 0));

    private readonly List<(Topic Topic, Action Callback)> _listeners = [];
    private Task? _ready;
    private int _describeId, _historyId, _validateId;
    private string _uploadTask = "", _deployTask = "";

    public AppModel() => Host = new HostClient(Handle);

    public HostClient Host { get; }
    public HostInfo? Info { get; private set; }
    public string? BootError { get; private set; }
    public SafeConfig? Config { get; private set; }
    public string Tab { get; private set; } = "upload";
    private Dictionary<string, string> _messages = [];

    public bool AuthBusy { get; private set; }
    public List<Account> Accounts { get; private set; } = [];
    public DeviceSession? DeviceSession { get; private set; }
    public WorkerDiscovery Discovery { get; private set; } = new([]);
    public bool LoadingWorkers { get; private set; }

    public List<StagedFile> Files { get; private set; } = [];
    public int OpenWithCount { get; private set; }
    public UploadForm Form { get; private set; } =
        new("", false, "auto", "", "", "1h", "", "never", "", false, "", false);
    public UploadDescription? FormInfo { get; private set; }
    public bool Uploading { get; private set; }
    public List<string> UploadSteps { get; } = [];
    public string? UploadError { get; private set; }
    public List<UploadResult> UploadResults { get; private set; } = [];

    public HistoryPage History { get; private set; } = EmptyHistory;
    public bool HistoryLoading { get; private set; }
    public string HistorySource { get; private set; } = "recent";
    public string HistoryFilter { get; private set; } = "all";
    public string HistoryQuery { get; private set; } = "";

    public List<string> DeploySteps { get; } = [];
    public List<ShareJob> ShareJobs { get; private set; } = [];
    public bool ShareBusy { get; private set; }

    public event Action<string, ToastKind, double>? ToastRequested;
    public event Action? SignedInFromBrowser;
    public event Action? ShareIdle;
    public event Action<ShareFinished>? ShareCompleted;

    // Topics

    public void Listen(Action callback, params Topic[] topics)
    {
        foreach (var topic in topics) _listeners.Add((topic, callback));
    }

    /// <summary>Removes the listeners that are methods of a closed window or replaced view.</summary>
    public void Forget(object owner) => _listeners.RemoveAll(entry => entry.Callback.Target == owner);

    public void Publish(params Topic[] topics)
    {
        foreach (var (topic, callback) in _listeners.ToList())
        {
            if (topics.Contains(topic)) callback();
        }
    }

    // Text

    public string T(string key, params (string Name, object Value)[] values)
    {
        var message = _messages.GetValueOrDefault(key, key);
        foreach (var (name, value) in values) message = message.Replace("{" + name + "}", value.ToString());
        return message;
    }

    public bool SignedIn => Config?.HasCredentials ?? false;

    // Startup

    /// <summary>Loads the configuration and texts once; every caller waits for the same load.</summary>
    public Task Ready() => _ready ??= Boot();

    private async Task Boot()
    {
        try
        {
            Info = await Host.Call<HostInfo>("initialize");
            _messages = Info.Messages;
            Host.StoppedMessage = T("app.hostStopped");
            Form = await Host.Call<UploadForm>("newUploadForm");
            SetConfig(Info.Config);
            ReloadHistory();
        }
        catch (HostException error)
        {
            BootError = error.Message;
        }
        Publish(Topic.Language);
    }

    private void SetConfig(SafeConfig config)
    {
        var previous = Config;
        Config = config;
        if (Discovery.Workers.Count == 0 || previous?.WorkerName != config.WorkerName)
        {
            Discovery = Discovery with { Workers = [new(config.WorkerName, true)] };
            if (!Form.CustomWorkerMode) Form = Form with { WorkerName = config.WorkerName };
        }
        Discovery = Discovery with { CustomDomain = config.CustomDomain };
        DescribeForm();
        Publish(Topic.Config, Topic.Workers);
        // Signed out, these calls can only fail.
        if (config.HasCredentials && (previous is not { HasCredentials: true } || previous.AccountId != config.AccountId))
        {
            RefreshWorkers();
            LoadAccounts();
        }
    }

    private async void LoadAccounts()
    {
        try
        {
            Accounts = await Host.Call<List<Account>>("listAccounts");
        }
        catch (HostException)
        {
            Accounts = [];
        }
        Publish(Topic.Config);
    }

    // Messages and system

    public void Toast(string message, ToastKind kind = ToastKind.Info, double seconds = 3.6) =>
        ToastRequested?.Invoke(message, kind, seconds);

    private void Report(HostException error, double seconds = 5) => Toast(error.Message, ToastKind.Error, seconds);

    public void Copy(string text, bool silent = false)
    {
        var copied = true;
        try
        {
            Clipboard.SetDataObject(text, copy: true);
        }
        catch (ExternalException)
        {
            copied = false; // Another program is holding the clipboard.
        }
        if (!silent) Toast(T(copied ? "common.copied" : "common.copyFailed"), copied ? ToastKind.Success : ToastKind.Error);
    }

    /// <summary>Only web links may be opened; this keeps file and custom schemes out.</summary>
    public void OpenLink(string? address)
    {
        if (!Uri.TryCreate(address, UriKind.Absolute, out var url) || url.Scheme is not ("https" or "http")) return;
        try
        {
            Process.Start(new ProcessStartInfo(url.AbsoluteUri) { UseShellExecute = true })?.Dispose();
        }
        catch (System.ComponentModel.Win32Exception)
        {
            // No browser is set up.
        }
    }

    private void Handle(string name, JsonElement data)
    {
        switch (name)
        {
            case "progress":
                var update = HostClient.Parse<ProgressUpdate>(data);
                if (update.TaskId == _uploadTask) AddStep(UploadSteps, update.Step);
                if (update.TaskId == _deployTask) AddStep(DeploySteps, update.Step);
                Publish(Topic.Progress);
                break;
            case "openUrl":
                OpenLink(HostClient.Parse<OpenUrl>(data).Url);
                break;
            case "shareJobs":
                var jobs = HostClient.Parse<ShareJobsUpdate>(data);
                (ShareJobs, ShareBusy) = (jobs.Jobs, jobs.Busy);
                Publish(Topic.Share);
                if (!ShareBusy)
                {
                    ReloadHistory();
                    ShareIdle?.Invoke();
                }
                break;
            case "shareFinished":
                var finished = HostClient.Parse<ShareFinished>(data);
                if (finished.ClipboardText.Length > 0) Copy(finished.ClipboardText, silent: true);
                ShareCompleted?.Invoke(finished);
                break;
        }
    }

    /// <summary>Steps can repeat; keep each once, at its latest position.</summary>
    private static void AddStep(List<string> steps, string step)
    {
        steps.Remove(step);
        steps.Add(step);
    }

    public void SetTab(string tab)
    {
        if (tab == Tab) return;
        Tab = tab;
        Publish(Topic.Tab);
    }

    // Sign-in

    private async void RunAuth(Func<Task> work)
    {
        if (AuthBusy) return;
        AuthBusy = true;
        Publish(Topic.Config);
        try
        {
            await work();
        }
        catch (HostException error)
        {
            Report(error);
        }
        AuthBusy = false;
        Publish(Topic.Config);
    }

    public void SignIn() => RunAuth(async () =>
    {
        Toast(T("auth.signingIn"), seconds: 4);
        FinishSignIn(await Host.Call<LoginResult>("loginWithBrowser"));
    });

    private void FinishSignIn(LoginResult result)
    {
        SetConfig(result.Config);
        Accounts = result.Accounts ?? [];
        Publish(Topic.Config);
        Toast(T("auth.signedInToast"), ToastKind.Success);
        SignedInFromBrowser?.Invoke();
    }

    public void StartDeviceSignIn() => RunAuth(async () =>
    {
        DeviceSession = await Host.Call<DeviceSession>("startDeviceFlow");
        Publish(Topic.Dialog);
        PollDevice(DeviceSession);
    });

    private async void PollDevice(DeviceSession session)
    {
        while (true)
        {
            await Task.Delay(TimeSpan.FromSeconds(Math.Max(1.5, session.Interval)));
            if (DeviceSession != session) return;
            DeviceStatus status;
            try
            {
                status = await Host.Call<DeviceStatus>("pollDeviceFlow", new { sessionId = session.SessionId });
            }
            catch (HostException error)
            {
                status = new("error", null, null, error.Message);
            }
            if (DeviceSession != session) return;
            if (status.Status == "pending") continue;
            DeviceSession = null;
            Publish(Topic.Dialog);
            if (status is { Status: "completed", Config: { } config }) FinishSignIn(new(config, status.Accounts));
            else if (status.Status == "error") Toast(status.Error ?? T("auth.deviceFailed"), ToastKind.Error, 5);
            return;
        }
    }

    public async void CancelDeviceSignIn()
    {
        if (DeviceSession is not { } session) return;
        DeviceSession = null;
        Publish(Topic.Dialog);
        try
        {
            await Host.Call("cancelDeviceFlow", new { sessionId = session.SessionId });
        }
        catch (HostException)
        {
            // The code expires by itself.
        }
    }

    public void SignOut() => RunAuth(async () =>
    {
        SetConfig(await Host.Call<SafeConfig>("logout"));
        Accounts = [];
        Toast(T("auth.signedOutToast"));
        ReloadHistory();
    });

    // Settings

    public async Task<bool> SaveSettings(SettingsUpdate update)
    {
        try
        {
            SetConfig(await Host.Call<SafeConfig>("updateSettings", update));
            return true;
        }
        catch (HostException error)
        {
            Report(error);
            return false;
        }
    }

    public async void SetLanguage(string code)
    {
        if (code == Config?.Language) return;
        try
        {
            _messages = await Host.Call<Dictionary<string, string>>("getMessages", new { language = code });
            Host.StoppedMessage = T("app.hostStopped");
            SetConfig(await Host.Call<SafeConfig>("updateSettings", new SettingsUpdate { Language = code }));
            Publish(Topic.Language);
            ReloadHistory();
        }
        catch (HostException error)
        {
            Report(error);
        }
    }

    /// <summary>Returns the errors by field, or null if a newer check has started since.</summary>
    public async Task<Dictionary<string, string>?> ValidateSettings(SettingsUpdate update)
    {
        var current = ++_validateId;
        Dictionary<string, string> errors;
        try
        {
            errors = await Host.Call<Dictionary<string, string>>("validateSettings", update);
        }
        catch (HostException)
        {
            errors = [];
        }
        return current == _validateId ? errors : null;
    }

    public async Task<Diagnostics?> TestConnection()
    {
        try
        {
            return await Host.Call<Diagnostics>("verifyConnection");
        }
        catch (HostException error)
        {
            Report(error);
            return null;
        }
    }

    public async Task<bool> DeployWorker(string name, bool rotateSecret)
    {
        _deployTask = Guid.NewGuid().ToString();
        DeploySteps.Clear();
        try
        {
            var result = await Host.Call<DeployResult>(
                "deployWorker", new { taskId = _deployTask, workerName = name, rotateAuthSecret = rotateSecret });
            Toast(T("settings.deploySuccess", ("url", result.WorkerBaseUrl)), ToastKind.Success, 4.5);
            return true;
        }
        catch (HostException error)
        {
            Report(error);
            return false;
        }
        finally
        {
            DeploySteps.Clear();
            Publish(Topic.Progress);
        }
    }

    public async void RefreshWorkers()
    {
        LoadingWorkers = true;
        Publish(Topic.Workers);
        try
        {
            Discovery = await Host.Call<WorkerDiscovery>("listWorkers");
            DescribeForm();
        }
        catch (HostException)
        {
            // Offline: keep the configured worker in the list.
        }
        LoadingWorkers = false;
        Publish(Topic.Workers);
    }

    // Upload

    public async void AddFiles(IReadOnlyList<string> paths, bool openedFromOs = false, string? cwd = null)
    {
        if (paths.Count == 0 || Uploading) return;
        SetTab("upload");
        await Ready();
        try
        {
            var files = await Host.Call<List<StagedFile>>("stageFiles", new { paths, openedFromOs, cwd });
            var known = Files.Select(file => file.Path).ToHashSet(StringComparer.OrdinalIgnoreCase);
            var added = files.Where(file => !known.Contains(file.Path)).ToList();
            UploadResults = [];
            UploadError = null;
            Files = openedFromOs ? [.. added, .. Files] : [.. Files, .. added];
            if (openedFromOs) OpenWithCount += files.Count;
            Publish(Topic.Files);
        }
        catch (HostException error)
        {
            Report(error);
        }
    }

    /// <summary>Adds the files or image on the clipboard. Returns false when it holds neither.</summary>
    public bool Paste()
    {
        if (Uploading) return false;
        List<string> paths = [];
        try
        {
            if (Clipboard.ContainsFileDropList()) paths = [.. Clipboard.GetFileDropList().Cast<string>()];
            else if (Clipboard.ContainsImage() && Clipboard.GetImage() is { } image) paths = [SavePasted(image)];
        }
        catch (Exception error) when (error is ExternalException or IOException or UnauthorizedAccessException)
        {
            return false;
        }
        if (paths.Count == 0) return false;
        AddFiles(paths);
        Toast(T("upload.pasteAdded", ("count", paths.Count)), ToastKind.Success);
        return true;
    }

    /// <summary>The core uploads files from disk, so a pasted image becomes a temporary PNG.</summary>
    private static string SavePasted(BitmapSource image)
    {
        var folder = Directory.CreateTempSubdirectory("cfdrop-paste-").FullName;
        var path = Path.Combine(folder, "image.png");
        var encoder = new PngBitmapEncoder();
        encoder.Frames.Add(BitmapFrame.Create(image));
        using var stream = File.Create(path);
        encoder.Save(stream);
        return path;
    }

    public void RemoveFile(StagedFile file)
    {
        Files = Files.Where(other => other.Id != file.Id).ToList();
        if (Files.Count == 0) OpenWithCount = 0;
        Publish(Topic.Files);
    }

    public void ClearFiles()
    {
        Files = [];
        OpenWithCount = 0;
        Publish(Topic.Files);
    }

    public void ResetUpload()
    {
        UploadResults = [];
        UploadSteps.Clear();
        ClearFiles();
    }

    public void HideOpenWith()
    {
        OpenWithCount = 0;
        Publish(Topic.Files);
    }

    public void SetForm(UploadForm form)
    {
        if (form == Form) return;
        Form = form;
        Publish(Topic.Form);
        DescribeForm();
    }

    public async void NewSlug()
    {
        try
        {
            var slug = await Host.Call<string>("randomSlug");
            SetForm(Form with { AutoSlugPreview = slug });
        }
        catch (HostException error)
        {
            Report(error);
        }
    }

    public async void NewPassphrase()
    {
        try
        {
            var password = await Host.Call<string>("randomPassphrase");
            SetForm(Form with { Password = password });
        }
        catch (HostException error)
        {
            Report(error);
        }
    }

    private async void DescribeForm()
    {
        var current = ++_describeId;
        var discovery = new
        {
            workers = Discovery.Workers.Select(worker => worker.Name),
            subdomain = Discovery.Subdomain,
            customDomain = Discovery.CustomDomain,
        };
        try
        {
            var info = await Host.Call<UploadDescription>("describeUpload", new { form = Form, discovery });
            if (current != _describeId) return;
            FormInfo = info;
            Publish(Topic.FormInfo);
        }
        catch (HostException)
        {
            // Keep the previous preview.
        }
    }

    public async void Upload()
    {
        if (Uploading || !SignedIn || Files.Count == 0) return;
        _uploadTask = Guid.NewGuid().ToString();
        UploadError = null;
        UploadResults = [];
        UploadSteps.Clear();
        Uploading = true;
        Publish(Topic.Files);
        try
        {
            var files = Files.Select(file => new { path = file.Path, fileName = file.FileName });
            var batch = await Host.Call<UploadBatch>("upload", new { taskId = _uploadTask, files, form = Form });
            UploadResults = batch.Results;
            UploadError = batch.Error;
            if (UploadError is { } message) Toast(message, ToastKind.Error, 5);
            else
            {
                OpenWithCount = 0;
                NewSlug();
                Toast(T("upload.successTitle"), ToastKind.Success);
            }
            if (UploadResults.Count > 0)
            {
                ReloadHistory();
                RefreshWorkers();
            }
        }
        catch (HostException error)
        {
            UploadError = error.Message;
        }
        Uploading = false;
        Publish(Topic.Files);
    }

    // History

    public void ShowHistory(string? source = null, string? filter = null, string? query = null)
    {
        var next = (source ?? HistorySource, filter ?? HistoryFilter, query ?? HistoryQuery);
        if (next == (HistorySource, HistoryFilter, HistoryQuery)) return;
        (HistorySource, HistoryFilter, HistoryQuery) = next;
        ReloadHistory();
    }

    public async void ReloadHistory(bool refresh = false)
    {
        var current = ++_historyId;
        HistoryLoading = HistorySource == "remote" && SignedIn;
        if (HistoryLoading) Publish(Topic.History);
        HistoryPage? page = null;
        try
        {
            page = await Host.Call<HistoryPage>(
                "queryHistory", new { source = HistorySource, query = HistoryQuery, filter = HistoryFilter, refresh });
        }
        catch (HostException error)
        {
            if (current == _historyId) Report(error, 3.6);
        }
        if (current != _historyId) return;
        History = page ?? History;
        HistoryLoading = false;
        Publish(Topic.History);
    }

    public async Task<bool> ClearHistory()
    {
        try
        {
            await Host.Call("clearHistory");
            Toast(T("history.clearedToast"), ToastKind.Success);
        }
        catch (HostException error)
        {
            Report(error);
        }
        ReloadHistory();
        return true;
    }

    public async Task<bool> DeleteFile(string slug)
    {
        try
        {
            await Host.Call("deleteHostedFile", new { slug });
        }
        catch (HostException error)
        {
            Report(error, 3.6);
            return false;
        }
        Toast(T("history.deletedToast", ("slug", slug)), ToastKind.Success);
        ReloadHistory();
        return true;
    }

    public async Task<FileStats?> LoadStats(string slug)
    {
        try
        {
            return await Host.CallOptional<FileStats>("getFileStats", new { slug });
        }
        catch (HostException error)
        {
            Report(error, 3.6);
            return null;
        }
    }

    // Quick share

    public async void Share(IReadOnlyList<string> paths, string cwd)
    {
        ShareBusy = true;
        await Ready();
        try
        {
            await Host.Call("share", new { paths, cwd });
        }
        catch (HostException error)
        {
            ShareBusy = false;
            Report(error);
            Publish(Topic.Share);
            ShareIdle?.Invoke();
        }
    }
}
