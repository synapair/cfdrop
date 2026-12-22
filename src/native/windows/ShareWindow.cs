// The small "Share with CF Drop" window: upload progress and links of a quick share.

using System;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Shapes;
// `Icon` alone would mean the window's own icon here.
using Symbol = CFDrop.Icon;

namespace CFDrop;

internal sealed class ShareWindow : Window
{
    private readonly AppModel _model;
    private readonly Action _openApp;
    private readonly Stack _summary = Ui.Row(8);
    private readonly Stack _jobs = Ui.Column(0);
    private readonly Stack _buttons = Ui.Row(8);

    public ShareWindow(AppModel model, Action openApp)
    {
        _model = model;
        _openApp = openApp;
        (Width, Height, MinWidth, MinHeight) = (460, 370, 380, 270);
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        UseLayoutRounding = true;
        SetResourceReference(BackgroundProperty, "Background");
        SetResourceReference(ForegroundProperty, "Foreground");
        SetResourceReference(FontFamilyProperty, "TextFont");

        _summary.Margin = new Thickness(16, 0, 16, 0);
        var header = new Border { Height = 44, BorderThickness = new Thickness(0, 0, 0, 1), Child = _summary }
            .Paint(Border.BorderBrushProperty, "Border");
        var footer = new Border
        {
            Height = 56, BorderThickness = new Thickness(0, 1, 0, 0), Padding = new Thickness(16, 0, 16, 0), Child = _buttons,
        }.Paint(Border.BackgroundProperty, "Muted").Paint(Border.BorderBrushProperty, "Border");
        DockPanel.SetDock(header, Dock.Top);
        DockPanel.SetDock(footer, Dock.Bottom);
        Content = new DockPanel
        {
            Children =
            {
                header, footer,
                new ScrollViewer { Content = _jobs, VerticalScrollBarVisibility = ScrollBarVisibility.Auto, Focusable = false },
            },
        };
        SourceInitialized += (_, _) => Theme.ApplyFrame(this);
        _model.Listen(Refresh, Topic.Share, Topic.Language);
        Refresh();
    }

    protected override void OnClosed(EventArgs e)
    {
        _model.Forget(this);
        base.OnClosed(e);
    }

    protected override void OnKeyDown(KeyEventArgs e)
    {
        base.OnKeyDown(e);
        if (e.Key == Key.Escape) Close();
    }

    private void Refresh()
    {
        var jobs = _model.ShareJobs;
        var done = jobs.Where(job => job.Status == "done").ToList();
        var failed = jobs.Where(job => job.Status == "failed").ToList();
        var active = jobs.Count - done.Count - failed.Count;
        var summary = active > 0 ? _model.T("share.summaryUploading", ("count", active))
            : failed.Count > 0 ? _model.T("share.summaryFailed", ("count", failed.Count))
            : done.Count > 1 ? _model.T("share.summaryDoneMulti", ("count", done.Count))
            : _model.T(done.Count == 1 ? "share.summaryDone" : "common.loading");
        Title = _model.T("share.windowTitle");
        _summary.Fill(active > 0 || jobs.Count == 0 ? Ui.Spinner() : null, Ui.Text(summary, 14, FontWeights.SemiBold).Grow());
        _jobs.Fill(jobs.Select(JobRow));

        var signedOut = failed.Any(job => job.ErrorCode == "notSignedIn");
        _buttons.Fill(
            Ui.Button(_model.T("share.openApp"), _openApp, signedOut ? "Primary" : "Secondary", ButtonSize.Small),
            Ui.Spacer(),
            done.Count > 1
                ? Ui.CopyButton(
                    _model, string.Join(Environment.NewLine, done.Select(job => job.PublicUrl)), _model.T("share.copyAll"),
                    "Ghost", silent: true)
                : null,
            Ui.Button(_model.T("common.close"), Close, "Ghost", ButtonSize.Small));
    }

    private UIElement JobRow(ShareJob job)
    {
        var (detail, color) = job.Status switch
        {
            "done" => (job.PublicUrl ?? "", "Brand"),
            "failed" when job.ErrorCode == "notSignedIn" => (_model.T("share.notSignedIn"), "Danger"),
            "failed" => (job.Error ?? _model.T("share.statusFailed"), "Danger"),
            "uploading" => (_model.T("share.statusUploading"), "MutedForeground"),
            _ => ($"{job.SizeLabel} \u00b7 {_model.T("share.statusQueued")}", "MutedForeground"),
        };
        var text = Ui.Text(detail, 12, color: color, mono: job.Status == "done", wrap: job.Status == "failed");
        text.ToolTip = detail;
        FrameworkElement marker = job.Status switch
        {
            "done" => Ui.CopyButton(_model, detail, _model.T("share.copyLink"), "Ghost", silent: true),
            "failed" => new Border
            {
                Width = 20, Height = 20, CornerRadius = new CornerRadius(10), VerticalAlignment = VerticalAlignment.Center,
                Child = Ui.Glyph(Symbol.Close, 11, "Surface"),
            }.Paint(Border.BackgroundProperty, "Danger"),
            "uploading" => Ui.Spinner(),
            _ => new Ellipse { Width = 20, Height = 20, StrokeThickness = 2, VerticalAlignment = VerticalAlignment.Center }
                .Paint(Shape.StrokeProperty, "BorderStrong"),
        };
        return new Border
        {
            BorderThickness = new Thickness(0, 0, 0, 1), Padding = new Thickness(16, 12, 16, 12),
            Child = Ui.Row(
                12, Ui.FileIcon(job.Category), Ui.Column(2, Ui.Text(job.FileName, weight: FontWeights.Medium), text).Grow(), marker),
        }.Paint(Border.BorderBrushProperty, "Border");
    }
}
