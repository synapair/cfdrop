// The main window: top bar, the three screens, and everything that floats above them.

using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Effects;
using System.Windows.Shapes;
using System.Windows.Shell;
using System.Windows.Threading;
// `Icon` alone would mean the window's own icon here.
using Symbol = CFDrop.Icon;

namespace CFDrop;

internal sealed class MainWindow : Window
{
    private const double TopBarHeight = 52;
    /// <summary>Below this width the navigation shows icons only and the upload form uses one column.</summary>
    private const double WideLayout = 1024;

    private static readonly (string Name, Symbol Icon, string Key)[] Tabs =
    [
        ("upload", Symbol.CloudUpload, "nav.upload"), ("history", Symbol.History, "nav.history"),
        ("settings", Symbol.Settings, "nav.settings"),
    ];

    private readonly AppModel _model;
    private readonly Border _top = new() { Height = TopBarHeight };
    private readonly Grid _pages = new();
    private readonly DockPanel _content = new();
    private readonly Border _scrim;
    private readonly Grid _dialog = new() { Visibility = Visibility.Collapsed };
    private readonly Border _drop;
    private readonly Stack _toasts;
    private readonly Dictionary<string, RadioButton> _tabs = [];
    private readonly Dictionary<string, ScrollViewer> _screens = [];
    private readonly Grid _root;
    private object[] _views = [];
    private UploadView? _upload;
    private Action? _dialogClosed;
    private bool _wide = true;
    private bool _labels = true;
    private double _labeledWidth;

    public MainWindow(AppModel model)
    {
        _model = model;
        Title = "CF Drop";
        // On a small screen a taller window would hide its title bar above the top edge.
        var screen = SystemParameters.WorkArea;
        (Width, Height) = (Math.Min(1140, screen.Width), Math.Min(780, screen.Height));
        (MinWidth, MinHeight) = (780, 600);
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        UseLayoutRounding = true;
        AllowDrop = true;
        SetResourceReference(BackgroundProperty, "Background");
        SetResourceReference(ForegroundProperty, "Foreground");
        SetResourceReference(FontFamilyProperty, "TextFont");
        FontSize = 14;
        WindowChrome.SetWindowChrome(this, new WindowChrome
        {
            CaptionHeight = TopBarHeight, GlassFrameThickness = new Thickness(0, 0, 0, 1), CornerRadius = default,
            UseAeroCaptionButtons = false,
        });

        DockPanel.SetDock(_top, Dock.Top);
        _content.Children.Add(_top);
        _content.Children.Add(_pages);
        _scrim = new Border { Visibility = Visibility.Collapsed }.Paint(Border.BackgroundProperty, "Overlay");
        _scrim.MouseLeftButtonUp += (_, _) => CloseDialog();
        WindowChrome.SetIsHitTestVisibleInChrome(_scrim, true);
        WindowChrome.SetIsHitTestVisibleInChrome(_dialog, true);
        _drop = new Border { Visibility = Visibility.Collapsed, IsHitTestVisible = false }
            .Paint(Border.BackgroundProperty, "Overlay");
        _toasts = Ui.Column(8);
        _toasts.HorizontalAlignment = HorizontalAlignment.Right;
        _toasts.VerticalAlignment = VerticalAlignment.Bottom;
        _toasts.MaxWidth = 380;
        _toasts.Margin = new Thickness(20);
        _root = new Grid { Children = { _content, _scrim, _dialog, _drop, _toasts } };
        Content = _root;

        SourceInitialized += (_, _) => Theme.ApplyFrame(this);
        SizeChanged += (_, _) => UpdateLayoutMode();
        // A maximized window without a system frame reaches past the screen edges by the frame's width.
        StateChanged += (_, _) =>
        {
            var frame = SystemParameters.WindowResizeBorderThickness;
            _root.Margin = WindowState == WindowState.Maximized
                ? new Thickness(frame.Left + 4, frame.Top + 4, frame.Right + 4, frame.Bottom + 4)
                : default;
            RefreshTop();
        };
        _model.ToastRequested += ShowToast;
        Build();
    }

    protected override void OnClosed(EventArgs e)
    {
        _model.ToastRequested -= ShowToast;
        ForgetViews();
        _model.Forget(this);
        base.OnClosed(e);
    }

    /// <summary>Stops updating the current screens; they are about to be replaced.</summary>
    private void ForgetViews()
    {
        foreach (var view in _views) _model.Forget(view);
        _views = [];
        _model.Forget(this);
    }

    /// <summary>Builds everything that contains text; runs again when the language changes.</summary>
    private void Build()
    {
        CloseDialog();
        ForgetViews();
        _model.Listen(Build, Topic.Language);
        _pages.Children.Clear();
        _screens.Clear();
        _upload = null;
        if (_model.Config == null)
        {
            var notice = _model.BootError is { } error
                ? Ui.Banner(Tone.Danger, Ui.Selectable(error).Grow())
                : Ui.LoadingState("");
            notice.MaxWidth = 520;
            notice.VerticalAlignment = VerticalAlignment.Center;
            _pages.Children.Add(notice);
            RefreshTop();
            return;
        }

        _upload = new UploadView(_model);
        var history = new HistoryView(_model, this);
        var settings = new SettingsView(_model);
        _views = [_upload, _upload.Options, history, settings];
        AddScreen("upload", _upload);
        AddScreen("history", history);
        AddScreen("settings", settings);

        var panel = new Grid
        {
            MaxWidth = 460, VerticalAlignment = VerticalAlignment.Center,
            Children =
            {
                new Rectangle { RadiusX = 18, RadiusY = 18, StrokeThickness = 2, StrokeDashArray = [3.5, 2.5] }
                    .Paint(Shape.FillProperty, "Surface").Paint(Shape.StrokeProperty, "Primary"),
                Padded(Ui.Column(
                    14, Ui.Round(Symbol.CloudUpload, 26, "Brand", "Surface"),
                    Ui.Text(_model.T("upload.dropOverlay"), 17, FontWeights.Bold, wrap: true).Centered()), 28, 44),
            },
        };
        _drop.Child = panel;

        _model.Listen(RefreshTop, Topic.Config, Topic.History, Topic.Theme);
        _model.Listen(ShowTab, Topic.Tab);
        _model.Listen(ShowDeviceDialog, Topic.Dialog);
        _upload.SetWide(_wide);
        RefreshTop();
        ShowTab();
    }

    private static Border Padded(UIElement child, double horizontal, double vertical) =>
        new() { Padding = new Thickness(horizontal, vertical, horizontal, vertical), Child = child };

    private void AddScreen(string name, UIElement view)
    {
        var page = Ui.Column(48, view, Footer());
        page.MaxWidth = 1016;
        page.Margin = new Thickness(32, 36, 32, 32);
        var scroller = new ScrollViewer
        {
            Content = page, VerticalScrollBarVisibility = ScrollBarVisibility.Auto, Focusable = false,
            HorizontalScrollBarVisibility = ScrollBarVisibility.Disabled,
        };
        _screens[name] = scroller;
        _pages.Children.Add(scroller);
    }

    private void ShowTab()
    {
        foreach (var (name, screen) in _screens)
        {
            screen.Show(name == _model.Tab);
            // Each screen starts at its top.
            screen.ScrollToTop();
        }
        if (_tabs.TryGetValue(_model.Tab, out var tab)) tab.IsChecked = true;
    }

    private void UpdateLayoutMode()
    {
        var wide = ActualWidth >= WideLayout;
        if (wide != _wide)
        {
            _wide = wide;
            _upload?.SetWide(wide);
        }
        if (LabelsFit != _labels) RefreshTop();
    }

    // Top bar

    private bool LabelsFit => (ActualWidth > 0 ? ActualWidth : Width) >= _labeledWidth;

    /// <summary>Labels differ in length between languages, so the bar itself tells whether they fit.</summary>
    private void RefreshTop()
    {
        _labeledWidth = BuildTop(labels: true);
        _labels = LabelsFit;
        if (!_labels) BuildTop(labels: false);
    }

    /// <summary>Returns the width that shows every part of the bar.</summary>
    private double BuildTop(bool labels)
    {
        var product = Ui.Row(
            10, LogoMark(), Ui.Heading("CF Drop"),
            labels ? Ui.Badge("BYOA") : null);
        product.Margin = new Thickness(20, 0, 0, 0);
        product.HorizontalAlignment = HorizontalAlignment.Left;

        var tabs = Ui.Row(4);
        tabs.HorizontalAlignment = HorizontalAlignment.Center;
        var actions = Ui.Row(8);
        actions.HorizontalAlignment = HorizontalAlignment.Right;
        _tabs.Clear();
        if (_model is { Config: { } config, Info: { } info })
        {
            foreach (var (name, icon, key) in Tabs) tabs.Children.Add(TabButton(name, icon, _model.T(key), labels));
            actions.Fill(ThemeButton(), LanguageMenu(info, config), AccountButton(config));
        }
        actions.Children.Add(CaptionButtons());

        var layout = new Grid();
        layout.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        layout.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        layout.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(labels ? 1.5 : 2.4, GridUnitType.Star) });
        Grid.SetColumn(tabs, 1);
        Grid.SetColumn(actions, 2);
        layout.Children.Add(product);
        layout.Children.Add(tabs);
        layout.Children.Add(actions);
        WindowChrome.SetIsHitTestVisibleInChrome(tabs, true);
        WindowChrome.SetIsHitTestVisibleInChrome(actions, true);
        _top.Child = layout;
        _top.BorderThickness = new Thickness(0, 0, 0, 1);
        _top.SetResourceReference(Border.BorderBrushProperty, "Border");

        // The side columns never get narrower than their content: that would cut off the close button.
        foreach (var part in new FrameworkElement[] { product, tabs, actions })
        {
            part.Measure(new Size(double.PositiveInfinity, TopBarHeight));
        }
        layout.ColumnDefinitions[0].MinWidth = product.DesiredSize.Width;
        layout.ColumnDefinitions[2].MinWidth = actions.DesiredSize.Width;
        return product.DesiredSize.Width + tabs.DesiredSize.Width + actions.DesiredSize.Width + 24;
    }

    private static FrameworkElement LogoMark()
    {
        var holder = new ContentControl { Content = Ui.Glyph(Symbol.Logo, 22), Focusable = false };
        holder.Foreground = new SolidColorBrush(Color.FromRgb(0xF4, 0x7D, 0x20));
        return holder;
    }

    private RadioButton TabButton(string name, Symbol icon, string title, bool labels)
    {
        var count = name == "history" ? _model.History.RecentCount : 0;
        var active = name == _model.Tab;
        FrameworkElement? badge = null;
        if (count > 0)
        {
            badge = new Border
            {
                Height = 18, MinWidth = 18, CornerRadius = new CornerRadius(9), BorderThickness = new Thickness(1),
                Padding = new Thickness(5, 0, 5, 0), VerticalAlignment = VerticalAlignment.Center,
                Child = Ui.Text(count.ToString(), 11, FontWeights.SemiBold, active ? "Brand" : "MutedForeground", mono: true),
            }
            .Paint(Border.BackgroundProperty, active ? "BrandSoft" : "Surface")
            .Paint(Border.BorderBrushProperty, active ? "BrandBorder" : "Border");
        }
        var tab = new RadioButton
        {
            Style = Ui.StyleOf("Tab"), GroupName = "tabs", IsChecked = active, Height = 32, FontSize = 14,
            Padding = new Thickness(labels ? 14 : 10, 0, labels ? 14 : 10, 0), ToolTip = title,
            Content = Ui.Row(8, Ui.Glyph(icon, 15), labels ? Ui.Label(title) : null, badge),
        }.Named(title);
        Ui.SetRadius(tab, new CornerRadius(16));
        tab.Checked += (_, _) =>
        {
            var focused = tab.IsKeyboardFocused;
            _model.SetTab(name);
            RefreshTop(); // Replaces this button.
            if (focused) _tabs[name].Focus();
        };
        _tabs[name] = tab;
        return tab;
    }

    private Button ThemeButton() => Ui.IconButton(
        Theme.IconFor(Theme.Preference), $"{_model.T("settings.themeLabel")}: {_model.T(Theme.LabelKey(Theme.Preference))}",
        () =>
        {
            var next = (Array.IndexOf(Theme.Preferences, Theme.Preference) + 1) % Theme.Preferences.Length;
            Theme.Select(Theme.Preferences[next]);
            _model.Publish(Topic.Theme);
        });

    private ComboBox LanguageMenu(HostInfo info, SafeConfig config)
    {
        var menu = Ui.Select(
            info.Locales.Select(locale => (locale.Code, locale.Name)).ToList(), config.Language, _model.SetLanguage);
        (menu.Height, menu.FontSize) = (32, 13);
        menu.VerticalAlignment = VerticalAlignment.Center;
        menu.ToolTip = _model.T("settings.languageLabel");
        return menu.Named(_model.T("settings.languageLabel"));
    }

    private Button AccountButton(SafeConfig config)
    {
        if (!config.HasCredentials)
        {
            return Ui.Button(
                _model.T("auth.signInOAuth"), _model.SignIn, "Primary", ButtonSize.Small, busy: _model.AuthBusy);
        }
        var label = config.UserEmail
            ?? _model.T(config.AuthMode == "oauth" ? "auth.connectedOAuth" : "auth.connectedToken");
        var button = Ui.Button(label, () => _model.SetTab("settings"), size: ButtonSize.Small);
        var dot = new Ellipse { Width = 7, Height = 7, VerticalAlignment = VerticalAlignment.Center }
            .Paint(Shape.FillProperty, "Success");
        button.Content = Ui.Row(8, dot, Ui.Label(label));
        button.MaxWidth = 220;
        button.ToolTip = label;
        return button;
    }

    private UIElement CaptionButtons()
    {
        Button Caption(string glyph, string name, Action action, string style = "Caption")
        {
            var button = new Button { Style = Ui.StyleOf(style), Content = glyph, IsTabStop = false }.Named(name);
            Ui.SetRadius(button, new CornerRadius(0));
            button.Click += (_, _) => action();
            return button;
        }
        var maximized = WindowState == WindowState.Maximized;
        return Ui.Row(
            0, Caption("\uE921", _model.T("menu.minimize"), () => SystemCommands.MinimizeWindow(this)),
            Caption(
                maximized ? "\uE923" : "\uE922", _model.T("menu.zoom"), () =>
                {
                    if (maximized) SystemCommands.RestoreWindow(this);
                    else SystemCommands.MaximizeWindow(this);
                }),
            Caption("\uE8BB", _model.T("common.close"), Close, "CaptionClose"));
    }

    private FrameworkElement Footer()
    {
        Button Link(string label, string address)
        {
            var link = Ui.Button(label, () => _model.OpenLink(address), "Link");
            (link.Height, link.FontSize, link.Padding) = (20, 12, default);
            return link;
        }
        var info = _model.Info!;
        var line = Ui.Row(
            8, Ui.Hint($"CF Drop v{info.Version}"), Ui.Hint("\u00b7"), Ui.Hint(_model.T("footer.madeBy")),
            Link(info.Links.AuthorName, info.Links.AuthorUrl), Ui.Hint("\u00b7"),
            Link(_model.T("footer.sourceCode"), info.Links.RepositoryUrl));
        line.HorizontalAlignment = HorizontalAlignment.Center;
        return Ui.Column(24, Ui.Line(), line);
    }

    // Keyboard: OnKeyDown only sees keys that the focused control did not use itself.

    protected override void OnKeyDown(KeyEventArgs e)
    {
        base.OnKeyDown(e);
        if (e.Handled || _model.Config == null) return;
        var open = _dialog.Visibility == Visibility.Visible;
        if (e.Key == Key.Escape && open)
        {
            CloseDialog();
            e.Handled = true;
            return;
        }
        if (Keyboard.Modifiers != ModifierKeys.Control || open) return;
        e.Handled = true;
        switch (e.Key)
        {
            case Key.D1: _model.SetTab("upload"); break;
            case Key.D2: _model.SetTab("history"); break;
            case Key.D3 or Key.OemComma: _model.SetTab("settings"); break;
            case Key.O: UploadView.ChooseFiles(_model); break;
            case Key.Enter when _model.Tab == "upload": _model.Upload(); break;
            case Key.V: _model.Paste(); break;
            case Key.W: Close(); break;
            default: e.Handled = false; break;
        }
    }

    // Files dropped anywhere on the window

    protected override void OnPreviewDragOver(DragEventArgs e)
    {
        var accepted = e.Data.GetDataPresent(DataFormats.FileDrop) && !_model.Uploading && _model.Config != null;
        e.Effects = accepted ? DragDropEffects.Copy : DragDropEffects.None;
        e.Handled = true;
        _drop.Show(accepted);
    }

    protected override void OnPreviewDragLeave(DragEventArgs e)
    {
        base.OnPreviewDragLeave(e);
        // Also raised when moving between controls; hide only when the pointer left the window.
        var point = e.GetPosition(_root);
        if (point.X <= 0 || point.Y <= 0 || point.X >= _root.ActualWidth || point.Y >= _root.ActualHeight) _drop.Show(false);
    }

    protected override void OnPreviewDrop(DragEventArgs e)
    {
        _drop.Show(false);
        e.Handled = true;
        if (e.Data.GetData(DataFormats.FileDrop) is string[] paths) _model.AddFiles(paths);
    }

    // Messages

    private void ShowToast(string message, ToastKind kind, double seconds)
    {
        var text = Ui.Text(message, 13, wrap: true).Grow();
        System.Windows.Automation.AutomationProperties.SetLiveSetting(
            text, System.Windows.Automation.AutomationLiveSetting.Polite);
        Border toast = null!;
        void Dismiss() => _toasts.Children.Remove(toast);
        toast = new Border
        {
            CornerRadius = new CornerRadius(12), BorderThickness = new Thickness(1), Padding = new Thickness(13, 7, 7, 7),
            HorizontalAlignment = HorizontalAlignment.Right,
            Effect = new DropShadowEffect { BlurRadius = 20, ShadowDepth = 5, Direction = 270, Opacity = 0.14 },
            Child = Ui.Row(12, text, Ui.IconButton(Symbol.Close, _model.T("common.close"), Dismiss, "Ghost", 13)),
        }
        .Paint(Border.BackgroundProperty, "Surface")
        .Paint(Border.BorderBrushProperty, kind switch
        {
            ToastKind.Success => "SuccessBorder",
            ToastKind.Error => "DangerBorder",
            _ => "Input",
        });
        while (_toasts.Children.Count > 3) _toasts.Children.RemoveAt(0);
        _toasts.Children.Add(toast);
        System.Windows.Automation.Peers.UIElementAutomationPeer.CreatePeerForElement(text)
            ?.RaiseAutomationEvent(System.Windows.Automation.Peers.AutomationEvents.LiveRegionChanged);
        var timer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(seconds) };
        timer.Tick += (_, _) =>
        {
            timer.Stop();
            Dismiss();
        };
        timer.Start();
    }

    // Dialogs

    private void ShowDialogPanel(string title, Action? closed, params UIElement?[] children)
    {
        var header = Ui.Row(
            8, Ui.Text(title, 17, FontWeights.Bold, wrap: true).Grow(),
            Ui.IconButton(Symbol.Close, _model.T("common.close"), CloseDialog, "Ghost"));
        UIElement?[] all = [header, .. children];
        _dialog.Children.Clear();
        _dialog.Children.Add(new Border
        {
            MaxWidth = 520, Margin = new Thickness(20), CornerRadius = new CornerRadius(18),
            BorderThickness = new Thickness(1), Padding = new Thickness(25), VerticalAlignment = VerticalAlignment.Center,
            Effect = new DropShadowEffect { BlurRadius = 48, ShadowDepth = 16, Direction = 270, Opacity = 0.25 },
            Child = Ui.Column(18, all),
        }.Paint(Border.BackgroundProperty, "Surface").Paint(Border.BorderBrushProperty, "Border"));
        _dialogClosed = closed;
        SetDialogVisible(true);
        _dialog.MoveFocus(new TraversalRequest(FocusNavigationDirection.First));
    }

    private void SetDialogVisible(bool visible)
    {
        _scrim.Show(visible);
        _dialog.Show(visible);
        // Keeps the Tab key inside the dialog.
        _content.IsHitTestVisible = !visible;
        KeyboardNavigation.SetTabNavigation(_content, visible ? KeyboardNavigationMode.None : KeyboardNavigationMode.Continue);
    }

    private void CloseDialog()
    {
        if (_dialog.Visibility != Visibility.Visible) return;
        var closed = _dialogClosed;
        _dialogClosed = null;
        SetDialogVisible(false);
        closed?.Invoke();
    }

    /// <summary>The dialog closes unless `work` returns false.</summary>
    public void Confirm(string title, string message, string action, Func<Task<bool>> work)
    {
        var buttons = Ui.Row(8);
        buttons.HorizontalAlignment = HorizontalAlignment.Right;
        void Show(bool busy) => buttons.Fill(
            Ui.Button(_model.T("common.cancel"), CloseDialog, "Ghost", ButtonSize.Small, enabled: !busy),
            Ui.Button(action, Run, "Danger", ButtonSize.Small, busy: busy));
        async void Run()
        {
            Show(true);
            if (await work()) CloseDialog();
            else Show(false);
        }
        Show(false);
        ShowDialogPanel(title, null, Ui.Text(message, 15, color: "MutedForeground", wrap: true), buttons);
    }

    public async void ShowStats(string slug)
    {
        var body = Ui.Column(18, Ui.LoadingState(_model.T("common.loading")));
        var done = Ui.Button(_model.T("common.close"), CloseDialog, size: ButtonSize.Small);
        done.HorizontalAlignment = HorizontalAlignment.Right;
        ShowDialogPanel(_model.T("history.statsTitle", ("slug", slug)), null, body, done);
        body.Fill(HistoryView.StatsContent(_model, await _model.LoadStats(slug)));
    }

    private void ShowDeviceDialog()
    {
        if (_model.DeviceSession is not { } session)
        {
            _dialogClosed = null;
            CloseDialog();
            return;
        }
        var code = Ui.Selectable(session.UserCode, 28, mono: true);
        code.FontWeight = FontWeights.Bold;
        code.HorizontalAlignment = HorizontalAlignment.Center;
        var codeBox = Ui.Box(code, 16, 16).Paint(Border.BackgroundProperty, "Muted");
        ShowDialogPanel(
            _model.T("auth.deviceTitle"), _model.CancelDeviceSignIn,
            Ui.Text(_model.T("auth.deviceDesc"), 15, color: "MutedForeground", wrap: true), codeBox,
            Ui.Row(
                12, Ui.CopyButton(_model, session.UserCode, _model.T("auth.deviceCopyCode"), "Secondary", ButtonSize.Medium),
                Ui.Spacer(),
                Ui.Button(
                    _model.T("auth.deviceOpenLink"),
                    () => _model.OpenLink(session.VerificationUriComplete ?? session.VerificationUri), "Primary",
                    icon: Symbol.ExternalLink)),
            Ui.Row(
                8, Ui.Spinner(), Ui.Text(_model.T("auth.deviceWaiting"), color: "MutedForeground").Grow(),
                Ui.Button(_model.T("common.cancel"), CloseDialog, "Ghost", ButtonSize.Small)));
    }
}
