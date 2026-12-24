// "Account & Settings": sign-in, Cloudflare resources, and appearance.

using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;

namespace CFDrop;

internal sealed class SettingsView : ContentControl
{
    private readonly AppModel _model;
    private readonly Stack _authentication = Ui.Column(0);
    private readonly Flow _buttons = Ui.Wrap(8, 12);
    private readonly CheckBox _rotate;
    private readonly Stack _results = Ui.Column(20);
    private readonly Dictionary<string, (Control Control, TextBlock Error)> _fields = [];
    private readonly PasswordBox _token;
    private readonly ComboBox _storage;
    private readonly Border _theme;
    private readonly List<(string Value, string Label)> _storageOptions;

    private SettingsUpdate _draft = new();
    private SettingsUpdate? _loaded;
    private Dictionary<string, string> _errors = [];
    private string? _busy;
    private Diagnostics? _diagnostics;

    public SettingsView(AppModel model)
    {
        _model = model;
        Focusable = false;
        // In a plain string, the underscore of AUTH_SECRET would mark a keyboard shortcut and disappear.
        var rotate = model.T("settings.rotateSecretLabel");
        _rotate = new CheckBox { Content = Ui.Label(rotate), FontSize = 12.5 }.Named(rotate);
        _storageOptions =
        [
            ("auto", model.T("settings.storageAuto")), ("r2", model.T("settings.storageR2")),
            ("kv", model.T("settings.storageKv")),
        ];
        _storage = Ui.Select(_storageOptions, null, value => Edit(_draft with { StorageMode = value }));
        _token = Ui.SecretEntry(
            "", value => Edit(_draft with { ApiToken = value.Trim() is { Length: > 0 } token ? token : null }),
            model.T("settings.apiTokenPlaceholder"));

        var left = Ui.Column(
            16, TextField("accountId", "settings.accountIdLabel", value => _draft with { AccountId = value }),
            Ui.Field(model.T("settings.apiTokenLabel"), _token),
            TextField(
                "workerName", "field.worker.label", value => _draft with { WorkerName = value }, "field.worker.placeholder"),
            TextField(
                "customDomain", "settings.customDomainLabel", value => _draft with { CustomDomain = value },
                "settings.customDomainPlaceholder"));
        var right = Ui.Column(
            16, TextField("r2BucketName", "settings.r2BucketLabel", value => _draft with { R2BucketName = value }),
            TextField("kvNamespaceTitle", "settings.kvTitleLabel", value => _draft with { KvNamespaceTitle = value }),
            Ui.Field(model.T("settings.storageModeLabel"), _storage),
            TextField("siteTitle", "settings.siteTitleLabel", value => _draft with { SiteTitle = value }, mono: false));
        var columns = new Stack { Gap = 16, Equal = true };
        columns.Fill(left, right);

        _theme = Ui.Segments(
            model.T("settings.themeLabel"),
            Theme.Preferences.Select(value => (value, model.T(Theme.LabelKey(value)))).ToList(), Theme.Preference,
            SelectTheme);
        var language = Ui.Select(
            model.Info!.Locales.Select(locale => (locale.Code, $"{locale.Name} ({locale.Code})")).ToList(),
            model.Config!.Language, model.SetLanguage);
        language.Width = 240;

        Content = Ui.Column(
            16, Ui.PageHeader(model.T("settings.title"), model.T("settings.subtitle")), _authentication,
            Ui.Card(model.T("settings.resourcesSection"), null, columns, Ui.Wrap(8, 12, _buttons, _rotate), _results),
            Ui.Card(
                model.T("settings.appearanceSection"), null,
                Ui.Row(
                    16, Ui.Field(model.T("settings.themeLabel"), _theme), Ui.Spacer(),
                    Ui.Field(model.T("settings.languageLabel"), language))));
        model.Listen(Refresh, Topic.Config);
        model.Listen(RefreshResults, Topic.Progress);
        model.Listen(ShowTheme, Topic.Theme);
        Refresh();
    }

    private FrameworkElement TextField(
        string name, string label, Func<string, SettingsUpdate> change, string? placeholder = null, bool mono = true)
    {
        var entry = Ui.Entry("", value => Edit(change(value)), placeholder == null ? "" : _model.T(placeholder), mono);
        var error = Ui.Error("");
        error.Show(false);
        _fields[name] = (entry, error);
        return Ui.Field(_model.T(label), entry, error);
    }

    private void SetText(string name, string? value) => ((TextBox)_fields[name].Control).Text = value ?? "";

    private void Refresh()
    {
        LoadConfig();
        _authentication.Fill(Authentication(_model.Config!));
        RefreshButtons();
        RefreshResults();
    }

    /// <summary>Fills the form when the saved settings have changed.</summary>
    private void LoadConfig()
    {
        var config = _model.Config!;
        var saved = new SettingsUpdate
        {
            AccountId = config.AccountId, WorkerName = config.WorkerName, R2BucketName = config.R2BucketName,
            KvNamespaceTitle = config.KvNamespaceTitle, StorageMode = config.StorageMode,
            CustomDomain = config.CustomDomain ?? "", SiteTitle = config.SiteTitle,
        };
        if (saved == _loaded) return;
        _loaded = saved;
        _draft = saved;
        SetText("accountId", saved.AccountId);
        SetText("workerName", saved.WorkerName);
        SetText("customDomain", saved.CustomDomain);
        SetText("r2BucketName", saved.R2BucketName);
        SetText("kvNamespaceTitle", saved.KvNamespaceTitle);
        SetText("siteTitle", saved.SiteTitle);
        _storage.SelectedIndex = _storageOptions.FindIndex(option => option.Value == saved.StorageMode);
    }

    private async void Edit(SettingsUpdate draft)
    {
        _draft = draft;
        if (await _model.ValidateSettings(draft) is not { } errors) return;
        _errors = errors;
        foreach (var (name, (control, error)) in _fields)
        {
            var key = errors.GetValueOrDefault(name);
            Ui.SetInvalid(control, key != null);
            error.Show(key != null);
            error.Text = key == null ? "" : _model.T(key);
        }
        RefreshButtons();
    }

    // Authentication

    private Border Authentication(SafeConfig config)
    {
        var connected = config.AuthMode != "none";
        var status = !connected
            ? Ui.Badge(_model.T("auth.notConnected"), Tone.Warning, dot: true)
            : Ui.Badge(
                config.AuthMode == "oauth"
                    ? config.UserEmail ?? _model.T("auth.connectedOAuth")
                    : $"{_model.T("auth.connectedToken")} ({config.MaskedToken})",
                Tone.Success, dot: true);
        var idle = !_model.AuthBusy;
        FrameworkElement? account = null;
        if (_model.Accounts.Count > 0)
        {
            var menu = Ui.Select(
                _model.Accounts.Select(item => (item.Id, $"{item.Name} ({item.Id[..Math.Min(8, item.Id.Length)]}\u2026)")).ToList(),
                config.AccountId, id => _ = _model.SaveSettings(new SettingsUpdate { AccountId = id }));
            account = Ui.Field(_model.T("auth.accountLabel"), menu);
            account.HorizontalAlignment = HorizontalAlignment.Left;
            account.Width = 440;
        }
        return Ui.Card(
            _model.T("settings.authSection"), status, Ui.Hint(_model.T("settings.oauthSectionDesc")),
            Ui.Wrap(
                8, 8, Ui.Button(_model.T("auth.signInOAuth"), _model.SignIn, "Primary", busy: !idle),
                Ui.Button(_model.T("auth.signInDevice"), _model.StartDeviceSignIn, enabled: idle),
                connected ? Ui.Button(_model.T("auth.signOut"), _model.SignOut, "Danger", enabled: idle) : null),
            account);
    }

    // Resources

    private void RefreshButtons()
    {
        var idle = _busy == null;
        var ready = idle && _model.SignedIn;
        _buttons.Fill(
            Ui.Button(
                _model.T("settings.saveButton"), () => Run("save", Save), "Primary", busy: _busy == "save",
                enabled: idle && _errors.Count == 0),
            Ui.Button(_model.T("settings.testConnection"), () => Run("test", Test), busy: _busy == "test", enabled: ready),
            Ui.Button(_model.T("settings.deployGateway"), () => Run("deploy", Deploy), busy: _busy == "deploy", enabled: ready));
        _rotate.IsEnabled = ready;
    }

    private async void Run(string action, Func<Task> work)
    {
        _busy = action;
        RefreshButtons();
        await work();
        _busy = null;
        RefreshButtons();
        RefreshResults();
    }

    private async Task Save()
    {
        if (!await _model.SaveSettings(_draft)) return;
        _token.Clear();
        _model.Toast(_model.T("settings.savedToast"), ToastKind.Success);
    }

    private async Task Test()
    {
        _diagnostics = null;
        RefreshResults();
        _diagnostics = await _model.TestConnection();
    }

    private async Task Deploy()
    {
        if (await _model.DeployWorker(_draft.WorkerName ?? "", _rotate.IsChecked == true)) _rotate.IsChecked = false;
    }

    private void RefreshResults()
    {
        _results.Fill(
            _diagnostics != null ? Tiles(_diagnostics) : null,
            _model.DeploySteps.Count > 0 ? Ui.ProgressSteps(_model, _model.DeploySteps) : null);
        _results.Show(_results.Children.Count > 0);
    }

    private Stack Tiles(Diagnostics result)
    {
        var config = _model.Config!;
        var subdomain = result.Workers.Subdomain;
        var tiles = new Stack { Gap = 12, Equal = true };
        tiles.Fill(
            Tile(
                "settings.diagWorkers", result.Workers, _model.T("settings.diagOk"),
                subdomain == null ? _model.T("settings.diagOk") : $"{subdomain}.workers.dev"),
            Tile(
                "settings.diagKv", result.Kv, _model.T("settings.diagCount", ("count", result.Kv.Count ?? 0)),
                config.KvNamespaceTitle),
            Tile(
                "settings.diagR2", result.R2, _model.T("settings.diagCount", ("count", result.R2.Count ?? 0)),
                config.R2BucketName));
        return tiles;
    }

    private Border Tile(string title, ServiceStatus service, string status, string detail)
    {
        var fallback = service.NotEnabled == true;
        var (tone, border) = service.Ok ? (Tone.Success, "SuccessBorder")
            : fallback ? (Tone.Warning, "WarningBorder")
            : (Tone.Danger, "DangerBorder");
        var label = service.Ok ? status : _model.T(fallback ? "settings.diagFallback" : "settings.diagError");
        UIElement info = fallback && service.DashboardUrl != null
            ? Ui.Button(
                _model.T("settings.enableR2Link"), () => _model.OpenLink(service.DashboardUrl), "Ghost", ButtonSize.Small,
                Icon.ExternalLink, 13)
            : Ui.Selectable(service.Ok ? detail : service.Error ?? "", 12, "MutedForeground", mono: true);
        return Ui.Box(
            Ui.Column(6, Ui.Row(8, Ui.Strong(_model.T(title)).Grow(), Ui.Badge(label, tone)), info), 16, 14, border);
    }

    // Appearance

    private void SelectTheme(string preference)
    {
        if (preference == Theme.Preference) return;
        Theme.Select(preference);
        _model.Publish(Topic.Theme);
    }

    /// <summary>Follows a change made with the button in the top bar.</summary>
    private void ShowTheme() => Ui.SelectSegment(_theme, Array.IndexOf(Theme.Preferences, Theme.Preference));
}
