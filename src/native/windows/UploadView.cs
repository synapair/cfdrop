// "Upload & Share": the drop area and file list on one side, the delivery options on the other.

using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using Microsoft.Win32;

namespace CFDrop;

internal sealed class UploadView : ContentControl
{
    private readonly AppModel _model;
    private readonly Stack _endpoint = Ui.Row(0);
    private readonly Stack _banners = Ui.Column(16);
    private readonly Stack _staged = Ui.Column(8);
    private readonly Stack _status = Ui.Column(16);
    private readonly Stack _submit = Ui.Column(10);
    private readonly Stack _files;
    private readonly Border _formCard;
    private readonly Grid _columns = new();
    private readonly Button _drop;

    public UploadView(AppModel model)
    {
        _model = model;
        Focusable = false;
        Options = new UploadOptions(model);
        _drop = DropArea();
        _files = Ui.Column(16, Ui.Card(null, null, _drop, _staged), _status);
        _formCard = Ui.Card(null, null, Options, _submit);
        _columns.Children.Add(_files);
        _columns.Children.Add(_formCard);
        Content = Ui.Column(
            16, Ui.PageHeader(model.T("upload.title"), model.T("upload.subtitle"), _endpoint), _banners, _columns);

        model.Listen(Refresh, Topic.Config, Topic.Files);
        model.Listen(RefreshStatus, Topic.Progress);
        model.Listen(RefreshEndpoint, Topic.FormInfo);
        SetWide(true);
        Refresh();
    }

    public UploadOptions Options { get; }

    public static void ChooseFiles(AppModel model)
    {
        if (model.Uploading) return;
        model.SetTab("upload");
        var dialog = new OpenFileDialog { Multiselect = true, Title = model.T("upload.pickFiles") };
        if (dialog.ShowDialog(Application.Current.MainWindow) == true) model.AddFiles(dialog.FileNames);
    }

    public void SetWide(bool wide)
    {
        _columns.ColumnDefinitions.Clear();
        _columns.RowDefinitions.Clear();
        if (wide)
        {
            _columns.ColumnDefinitions.Add(new ColumnDefinition());
            _columns.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(24) });
            _columns.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(464) });
        }
        else
        {
            _columns.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            _columns.RowDefinitions.Add(new RowDefinition { Height = new GridLength(24) });
            _columns.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        }
        Grid.SetColumn(_formCard, wide ? 2 : 0);
        Grid.SetRow(_formCard, wide ? 0 : 2);
    }

    private void Refresh()
    {
        RefreshEndpoint();
        _banners.Fill(_model.SignedIn ? null : SignInBanner(), OpenWithBanner());
        _banners.Show(_banners.Children.Count > 0);
        _drop.IsEnabled = Options.IsEnabled = _staged.IsEnabled = !_model.Uploading;
        _staged.Fill(_model.Files.Count > 0 ? StagedFiles() : []);
        _staged.Show(_model.Files.Count > 0);
        RefreshStatus();
        RefreshSubmit();
    }

    private void RefreshEndpoint()
    {
        _endpoint.Children.Clear();
        if (_model is { SignedIn: true, FormInfo: { } info })
        {
            _endpoint.Children.Add(Ui.Badge(info.EndpointHost, mono: true, icon: Icon.Globe));
        }
    }

    private Border SignInBanner() => Ui.Banner(
        Tone.Warning,
        Ui.Column(
            2, Ui.Strong(_model.T("auth.connectPromptTitle")),
            Ui.Text(_model.T("auth.connectPromptDesc"), 12.5, color: "MutedForeground", wrap: true)).Grow(),
        Ui.Button(_model.T("auth.signInOAuth"), _model.SignIn, "Primary", ButtonSize.Small, busy: _model.AuthBusy),
        Ui.Button(
            _model.T("auth.signInDevice"), _model.StartDeviceSignIn, size: ButtonSize.Small, enabled: !_model.AuthBusy));

    private Border? OpenWithBanner()
    {
        if (_model.OpenWithCount == 0 || _model.Files.Count == 0) return null;
        var message = _model.OpenWithCount == 1
            ? _model.T("openWith.bannerSingle", ("fileName", _model.Files[0].FileName))
            : _model.T("openWith.bannerMulti", ("count", _model.OpenWithCount));
        return Ui.Banner(
            Tone.Accent, Ui.Badge(_model.T("openWith.badge"), Tone.Accent), Ui.Text(message, 13.5, wrap: true).Grow(),
            Ui.IconButton(Icon.Close, _model.T("common.close"), _model.HideOpenWith, "Ghost"));
    }

    private Button DropArea()
    {
        var title = Ui.Heading(_model.T("upload.dropTitle")).Centered();
        title.TextWrapping = TextWrapping.Wrap;
        title.Margin = new Thickness(0, 16, 0, 0);
        var hint = Ui.Text(_model.T("upload.dropHint"), 13.5, color: "MutedForeground", wrap: true).Centered();
        hint.MaxWidth = 480;
        hint.Margin = new Thickness(0, 6, 0, 0);
        // The whole area is one button; this only looks like one.
        var pick = new Border
        {
            Height = 32, CornerRadius = new CornerRadius(8), BorderThickness = new Thickness(1),
            Padding = new Thickness(11, 0, 11, 0), Margin = new Thickness(0, 20, 0, 0),
            HorizontalAlignment = HorizontalAlignment.Center,
            Child = Ui.Row(8, Ui.Text(_model.T("upload.pickFiles"), 13, FontWeights.SemiBold), Ui.KeyHint("Ctrl O")),
        }.Paint(Border.BackgroundProperty, "Surface").Paint(Border.BorderBrushProperty, "Input");
        var area = new Button
        {
            Style = (Style)Application.Current.FindResource("DropZone"),
            Content = Ui.Column(0, Ui.Round(Icon.CloudUpload, 26, "Brand", "Surface"), title, hint, pick),
        };
        area.Click += (_, _) => ChooseFiles(_model);
        return area.Named(_model.T("upload.dropTitle"));
    }

    private IEnumerable<UIElement?> StagedFiles()
    {
        var files = _model.Files;
        var total = files.Count == 1 ? files[0].SizeLabel : FormatSize(files.Sum(file => file.Size));
        yield return Ui.Row(
            8, Ui.FieldLabel(_model.T("upload.stagedCount", ("count", files.Count))), Ui.Badge(total, mono: true),
            Ui.Spacer(), Ui.Button(_model.T("upload.clearQueue"), _model.ClearFiles, "Ghost", ButtonSize.Small));
        foreach (var file in files)
        {
            var name = Ui.Strong(file.FileName);
            name.ToolTip = file.Path;
            yield return Ui.Box(
                Ui.Row(
                    12, Ui.FileIcon(file.Category, file.Path),
                    Ui.Column(
                        3, name,
                        Ui.Wrap(
                            6, 4, Ui.Text($"{file.SizeLabel}  \u00b7", 12, color: "MutedForeground"),
                            Ui.Badge(file.TypeLabel, mono: true),
                            file.OpenedFromOs ? Ui.Badge(_model.T("openWith.badge"), Tone.Accent) : null,
                            file.IsEmpty ? Ui.Badge(_model.T("upload.emptyFile"), Tone.Warning) : null)).Grow(),
                    Ui.IconButton(
                        Icon.Trash, $"{_model.T("upload.removeFile")}: {file.FileName}", () => _model.RemoveFile(file),
                        "Ghost")),
                12, 10);
        }
    }

    /// <summary>Same format as `formatFileSize` in src/shared/upload-helpers.ts.</summary>
    private static string FormatSize(long bytes)
    {
        if (bytes < 1024) return $"{bytes} B";
        string[] units = ["KB", "MB", "GB", "TB"];
        var value = bytes / 1024.0;
        var unit = 0;
        for (; value >= 1024 && unit < units.Length - 1; unit++) value /= 1024;
        return $"{value.ToString(value >= 100 ? "F0" : "F1", CultureInfo.InvariantCulture)} {units[unit]}";
    }

    private void RefreshStatus()
    {
        _status.Fill(
            _model.UploadError is { } error ? Ui.Banner(Tone.Danger, Ui.Selectable(error, 13.5).Grow()) : null,
            _model.Uploading && _model.UploadSteps.Count > 0 ? Ui.ProgressSteps(_model, _model.UploadSteps) : null,
            _model.UploadResults.Count > 0 ? Results() : null);
        _status.Show(_status.Children.Count > 0);
    }

    private Border Results() => Ui.Card(
        _model.T("upload.successTitle"), Icon.Check,
        Ui.Button(_model.T("upload.uploadAnother"), _model.ResetUpload, "Ghost", ButtonSize.Small),
        [Ui.Column(12, [.. _model.UploadResults.Select(Result)])]);

    private UIElement Result(UploadResult result)
    {
        var url = Ui.Selectable(result.PublicUrl, 12, "MutedForeground", mono: true);
        url.TextWrapping = TextWrapping.NoWrap;
        url.VerticalAlignment = VerticalAlignment.Center;
        var pill = new Border
        {
            Height = 34, CornerRadius = new CornerRadius(17), BorderThickness = new Thickness(1),
            Padding = new Thickness(13, 0, 13, 0), Child = url,
        }.Paint(Border.BackgroundProperty, "Muted").Paint(Border.BorderBrushProperty, "Border");
        return Ui.Box(Ui.Column(
            12,
            Ui.Row(
                10, Ui.FileIcon(result.Category),
                Ui.Column(
                    3, Ui.Strong(result.FileName),
                    Ui.Row(
                        6, Ui.Text($"{result.SizeLabel}  \u00b7", 12, color: "MutedForeground"),
                        Ui.Badge(result.StorageLabel, mono: true))).Grow(),
                result.PasswordProtected ? Ui.Badge(_model.T("history.protectedBadge"), Tone.Warning, icon: Icon.Lock) : null,
                result.TrackingEnabled ? Ui.Badge(_model.T("history.trackedBadge"), Tone.Success) : null),
            pill,
            Ui.Wrap(
                8, 8, Ui.CopyButton(_model, result.PublicUrl, _model.T("upload.copyUrl")),
                Ui.CopyButton(_model, result.Markdown, _model.T("upload.copyMarkdown"), "Secondary"),
                Ui.Button(
                    _model.T("upload.openUrl"), () => _model.OpenLink(result.PublicUrl), size: ButtonSize.Small,
                    icon: Icon.ExternalLink)),
            result.R2FallbackUsed
                ? Ui.Banner(Tone.Warning, Ui.Text(_model.T("upload.fallbackNotice"), 12, wrap: true).Grow())
                : null), 16);
    }

    private void RefreshSubmit()
    {
        var count = _model.Files.Count;
        var ready = _model.SignedIn && count > 0;
        var title = _model.Uploading ? _model.T("upload.uploading")
            : count > 1 ? _model.T("upload.submitMulti", ("count", count))
            : _model.T("upload.submitSingle");
        var submit = Ui.Button(
            title, _model.Upload, "Primary", ButtonSize.Large, Icon.CloudUpload, 18, _model.Uploading, ready,
            extra: _model.Uploading ? null : Ui.KeyHint("Ctrl \u21b5", onPrimary: ready));
        // Say why the button is disabled.
        var reason = _model.Uploading || ready
            ? null
            : Ui.Hint(_model.T(_model.SignedIn ? "upload.noFileSelected" : "upload.signInHint")).Centered();
        _submit.Fill(submit, reason);
    }
}

/// <summary>The form. Its text fields stay in place while the parts around them are updated.</summary>
internal sealed class UploadOptions : ContentControl
{
    private const string CustomWorker = "\0custom";

    private readonly AppModel _model;
    private readonly Stack _workerRefresh = Ui.Row(0);
    private readonly Stack _workerField = Ui.Row(8);
    private readonly TextBlock _workerError;
    private readonly TextBox _slugAuto = Ui.ReadOnly("");
    private readonly Stack _slugAutoRow;
    private readonly TextBox _slugEntry;
    private readonly TextBlock _slugError, _slugHint;
    private readonly TextBlock _previewBase = Ui.Text("", 12, color: "MutedForeground", mono: true);
    private readonly TextBlock _previewSlug = Ui.Text("", 12, FontWeights.SemiBold, "Brand", mono: true);
    private readonly Border _preview;
    private readonly Border _cachePresets;
    private readonly TextBlock _cacheHint;
    private readonly TextBox _cacheEntry;
    private readonly DateTimeButton _expiresDate;
    private readonly TextBlock _expiresError;
    private readonly TextBox _passwordVisible;
    private readonly PasswordBox _passwordHidden;
    private readonly Button _passwordReveal;
    private readonly Stack _passwordRow;
    private bool? _customWorkerShown;
    private bool _passwordShown;

    private UploadForm Form => _model.Form;

    public UploadOptions(AppModel model)
    {
        _model = model;
        Focusable = false;
        var t = (string key) => model.T(key);

        _workerError = Ui.Error(t("field.worker.invalid"));
        var worker = Ui.Column(
            6, Ui.Row(8, Ui.FieldLabel(t("field.worker.label")).Grow(), _workerRefresh), _workerField, _workerError);

        _slugAutoRow = Ui.Row(
            8, _slugAuto.Grow().Named(t("field.slug.label")),
            Ui.Button(t("field.slug.regenerate"), model.NewSlug, size: ButtonSize.Small, icon: Icon.Refresh, iconSize: 13));
        _slugEntry = Ui.Entry(
            Form.CustomSlug, value => model.SetForm(Form with { CustomSlug = value }), t("field.slug.placeholder"), true)
            .Named(t("field.slug.label"));
        _slugError = Ui.Error(t("field.slug.invalid"));
        _slugHint = Ui.Hint(t("field.slug.multiHint"));
        // The slug (the part people edit) is measured first, so only the host gets shortened.
        var previewText = new DockPanel { HorizontalAlignment = HorizontalAlignment.Left };
        DockPanel.SetDock(_previewSlug, Dock.Right);
        previewText.Children.Add(_previewSlug);
        previewText.Children.Add(_previewBase);
        _preview = new Border
        {
            Height = 34, CornerRadius = new CornerRadius(17), BorderThickness = new Thickness(1),
            Padding = new Thickness(13, 0, 13, 0), Child = previewText,
        }.Paint(Border.BackgroundProperty, "Muted").Paint(Border.BorderBrushProperty, "Border");
        var slugMode = Segments(
            "field.slug.label", Form.SlugMode, value => Form with { SlugMode = value },
            ("auto", "field.slug.modeAuto"), ("custom", "field.slug.modeCustom"));
        var slug = Ui.Column(
            6, Ui.Row(8, Ui.FieldLabel(t("field.slug.label")).Grow(), slugMode), _slugAutoRow, _slugEntry, _slugError,
            _slugHint, _preview);

        _cachePresets = Segments(
            "field.cache.label", Form.CachePreset, value => Form with { CachePreset = value },
            ("no-store", "field.cache.presetNoStore"), ("1h", "field.cache.preset1h"), ("1d", "field.cache.preset1d"),
            ("7d", "field.cache.preset7d"), ("30d", "field.cache.preset30d"), ("custom", "field.cache.presetCustom"));
        _cacheHint = Ui.Hint(t("field.cache.passwordOverride"));
        _cacheEntry = Ui.Entry(
            Form.CustomCacheHeader, value => model.SetForm(Form with { CustomCacheHeader = value }),
            t("field.cache.customPlaceholder"), true).Named(t("field.cache.label"));
        var cache = Ui.Column(6, Ui.FieldLabel(t("field.cache.label")), _cachePresets, _cacheHint, _cacheEntry);

        _expiresDate = new DateTimeButton(
            Form.CustomExpiresLocal, value => model.SetForm(Form with { CustomExpiresLocal = value }))
            .Named(t("field.expires.label"));
        _expiresError = Ui.Error(t("field.expires.invalidFuture"));
        var expiration = Ui.Column(
            6, Ui.FieldLabel(t("field.expires.label")),
            Segments(
                "field.expires.label", Form.ExpirationPreset, value => Form with { ExpirationPreset = value },
                ("never", "field.expires.never"), ("1h", "field.expires.1h"), ("24h", "field.expires.24h"),
                ("7d", "field.expires.7d"), ("custom", "field.expires.custom")),
            _expiresDate, _expiresError);

        // WPF has separate controls for hidden and visible passwords; both edit the same value.
        _passwordVisible = Ui.Entry(Form.Password, SetPassword, t("field.password.placeholder"), true)
            .Named(t("field.password.label"));
        _passwordHidden = Ui.SecretEntry(Form.Password, SetPassword, t("field.password.placeholder"))
            .Named(t("field.password.label"));
        _passwordReveal = Ui.Button(
            t("field.password.show"), () => ShowPassword(!_passwordShown), size: ButtonSize.Small);
        _passwordRow = Ui.Row(
            8, new Grid { Children = { _passwordVisible, _passwordHidden } }.Grow(), _passwordReveal,
            Ui.Button(t("field.password.generate"), GeneratePassword, size: ButtonSize.Small));
        var password = Ui.Column(
            8,
            Ui.SwitchRow(
                t("field.password.label"), t("field.password.desc"), Form.PasswordEnabled,
                on => model.SetForm(Form with { PasswordEnabled = on }), Icon.Lock),
            _passwordRow);
        var tracker = Ui.SwitchRow(
            t("field.tracker.label"), t("field.tracker.desc"), Form.TrackingEnabled,
            on => model.SetForm(Form with { TrackingEnabled = on }));

        Content = Ui.Column(
            20, Ui.Column(12, Ui.Section(t("section.destination")), worker, slug), Ui.Line(),
            Ui.Column(12, Ui.Section(t("section.lifecycle")), cache, expiration), Ui.Line(),
            Ui.Column(12, Ui.Section(t("section.security")), password, tracker));

        ShowPassword(false);
        model.Listen(RefreshWorker, Topic.Workers);
        model.Listen(Refresh, Topic.Form, Topic.FormInfo, Topic.Files);
        RefreshWorker();
    }

    private Border Segments(
        string label, string selected, Func<string, UploadForm> change, params (string Value, string Key)[] options) =>
        Ui.Segments(
            _model.T(label), options.Select(option => (option.Value, _model.T(option.Key))).ToList(), selected,
            value => _model.SetForm(change(value)));

    private void SetPassword(string value) => _model.SetForm(Form with { Password = value });

    private void ShowPassword(bool shown)
    {
        _passwordShown = shown;
        _passwordVisible.Show(shown);
        _passwordHidden.Show(!shown);
        var label = _model.T(shown ? "field.password.hide" : "field.password.show");
        _passwordReveal.Content = Ui.Label(label);
        _passwordReveal.Named(label);
    }

    private void GeneratePassword()
    {
        _model.NewPassphrase();
        ShowPassword(true);
    }

    private void RefreshWorker()
    {
        _workerRefresh.Fill(Ui.Button(
            _model.T("field.worker.refresh"), _model.RefreshWorkers, "Ghost", ButtonSize.Small, Icon.Refresh, 13,
            _model.LoadingWorkers, _model.SignedIn));
        _customWorkerShown = null;
        Refresh();
    }

    /// <summary>Rebuilds the worker field only when it switches between menu and text field, so
    /// typing is not interrupted.</summary>
    private void ShowWorker(bool custom)
    {
        if (_customWorkerShown == custom) return;
        _customWorkerShown = custom;
        var label = _model.T("field.worker.label");
        var workers = _model.Discovery.Workers;
        if (custom)
        {
            var entry = Ui.Entry(
                Form.WorkerName, value => _model.SetForm(Form with { WorkerName = value.ToLowerInvariant() }),
                _model.T("field.worker.placeholder"), true);
            entry.CharacterCasing = CharacterCasing.Lower;
            var back = workers.Count == 0 ? null : Ui.Button(
                _model.T("field.worker.useExisting"),
                () => _model.SetForm(Form with { CustomWorkerMode = false, WorkerName = workers[0].Name }),
                size: ButtonSize.Small);
            _workerField.Fill(entry.Named(label).Grow(), back);
            return;
        }
        var options = workers
            .Select(worker => (worker.Name, worker.Name + (worker.IsConfiguredDefault == true ? " \u2605" : "")))
            .Append((CustomWorker, _model.T("field.worker.customOption")))
            .ToList();
        var menu = Ui.Select(options, Form.WorkerName, ChooseWorker, mono: true);
        _workerField.Fill(menu.Named(label).Grow());
    }

    private void ChooseWorker(string name)
    {
        var custom = name == CustomWorker;
        _model.SetForm(Form with { CustomWorkerMode = custom, WorkerName = custom ? "" : name });
    }

    private void Refresh()
    {
        var info = _model.FormInfo;
        var automatic = Form.SlugMode == "auto";
        var customExpiry = Form.ExpirationPreset == "custom";
        ShowWorker(Form.CustomWorkerMode || info is { ShowCustomWorkerInput: true });
        _workerError.Show(info is { WorkerInvalid: true });

        _slugAuto.Text = Form.AutoSlugPreview;
        _slugAutoRow.Show(automatic);
        _slugEntry.Show(!automatic);
        var slugInvalid = info is { SlugInvalid: true };
        Ui.SetInvalid(_slugEntry, slugInvalid);
        _slugError.Show(slugInvalid);
        _slugHint.Show(!slugInvalid && !automatic && _model.Files.Count > 1);
        _preview.Show(info != null);
        if (info != null)
        {
            _previewBase.Text = info.PreviewBase;
            _previewSlug.Text = info.PreviewSlug;
            _preview.ToolTip = info.PreviewBase + info.PreviewSlug;
        }

        _cachePresets.IsEnabled = !Form.PasswordEnabled;
        _cachePresets.Opacity = Form.PasswordEnabled ? 0.5 : 1;
        _cacheHint.Show(Form.PasswordEnabled);
        _cacheEntry.Show(Form.CachePreset == "custom" && !Form.PasswordEnabled);

        _expiresDate.Show(customExpiry);
        _expiresError.Show(customExpiry && info is { ExpiresInvalid: true });
        // The date button always shows a date, so the form needs one too.
        if (customExpiry && Form.CustomExpiresLocal.Length == 0) _expiresDate.Publish();

        _passwordRow.Show(Form.PasswordEnabled);
        if (_passwordVisible.Text != Form.Password) _passwordVisible.Text = Form.Password;
        if (_passwordHidden.Password != Form.Password) _passwordHidden.Password = Form.Password;
    }
}

/// <summary>Shows a local date and time; a popup with a calendar changes it.</summary>
internal sealed class DateTimeButton : ContentControl
{
    private const string WireFormat = "yyyy-MM-dd'T'HH:mm";

    private readonly Action<string> _changed;
    private readonly Button _button;
    private readonly Popup _popup;
    private DateTime _value;

    public DateTimeButton(string value, Action<string> changed)
    {
        _changed = changed;
        Focusable = false;
        HorizontalAlignment = HorizontalAlignment.Left;
        if (!DateTime.TryParseExact(value, WireFormat, CultureInfo.InvariantCulture, DateTimeStyles.None, out _value))
        {
            _value = DateTime.Now.AddDays(1);
        }

        var calendar = new System.Windows.Controls.Calendar
        {
             SelectedDate = _value.Date, DisplayDate = _value, DisplayDateStart = DateTime.Today,
        };
        calendar.SelectedDatesChanged += (_, _) =>
        {
            if (calendar.SelectedDate is { } day) Change(day.Date + _value.TimeOfDay);
            // The calendar otherwise keeps the mouse, and the next click elsewhere is lost.
            System.Windows.Input.Mouse.Capture(null);
        };
        var hour = TimePart(24, _value.Hour, picked => Change(_value.Date.AddHours(picked).AddMinutes(_value.Minute)));
        var minute = TimePart(60, _value.Minute, picked => Change(_value.Date.AddHours(_value.Hour).AddMinutes(picked)));
        var time = Ui.Row(8, hour, Ui.Text(":"), minute);
        time.HorizontalAlignment = HorizontalAlignment.Center;

        _button = Ui.Button("", () => _popup!.IsOpen = true);
        _popup = new Popup
        {
            PlacementTarget = _button, Placement = PlacementMode.Bottom, StaysOpen = false, AllowsTransparency = true,
            Child = new Border
            {
                CornerRadius = new CornerRadius(12), BorderThickness = new Thickness(1), Padding = new Thickness(12),
                Margin = new Thickness(0, 4, 0, 0), Child = Ui.Column(12, calendar, time),
            }.Paint(Border.BackgroundProperty, "Surface").Paint(Border.BorderBrushProperty, "Border"),
        };
        Content = new Grid { Children = { _button, _popup } };
        ShowValue();
    }

    private static ComboBox TimePart(int count, int selected, Action<int> changed)
    {
        var options = Enumerable.Range(0, count).Select(number => (number.ToString(), number.ToString("00"))).ToList();
        var part = Ui.Select(options, selected.ToString(), value => changed(int.Parse(value, CultureInfo.InvariantCulture)));
        part.Width = 76;
        return part;
    }

    private void Change(DateTime value)
    {
        _value = value;
        Publish();
    }

    public void Publish()
    {
        ShowValue();
        _changed(_value.ToString(WireFormat, CultureInfo.InvariantCulture));
    }

    private void ShowValue() => _button.Content = Ui.Label(_value.ToString("yyyy-MM-dd  HH:mm", CultureInfo.InvariantCulture));
}
