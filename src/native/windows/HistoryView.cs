// "History & Hosted Files": recent uploads from this device and the files hosted on Cloudflare.

using System.Collections.Generic;
using System.Linq;
using System.Windows;
using System.Windows.Controls;

namespace CFDrop;

internal sealed class HistoryView : ContentControl
{
    private readonly AppModel _model;
    private readonly MainWindow _window;
    private readonly Stack _actions = Ui.Row(8);
    private readonly Stack _metrics = new() { Gap = 12, Equal = true };
    private readonly Stack _list = Ui.Column(10);
    private readonly TextBox _search;
    private readonly Button _clear;
    private readonly Border _filter;

    public HistoryView(AppModel model, MainWindow window)
    {
        _model = model;
        _window = window;
        Focusable = false;

        _search = Ui.Entry(model.HistoryQuery, Search, model.T("history.searchPlaceholder"))
            .Named(model.T("history.searchLabel"));
        _search.Padding = new Thickness(36, 0, 36, 0);
        var icon = Ui.Glyph(Icon.Search, 16, "FaintForeground");
        icon.HorizontalAlignment = HorizontalAlignment.Left;
        icon.Margin = new Thickness(13, 0, 0, 0);
        icon.IsHitTestVisible = false;
        _clear = Ui.IconButton(Icon.Close, model.T("common.close"), _search.Clear, "Ghost", 13);
        _clear.HorizontalAlignment = HorizontalAlignment.Right;
        _clear.Margin = new Thickness(0, 0, 4, 0);
        _clear.Show(model.HistoryQuery.Length > 0);
        _filter = Ui.Segments(
            model.T("history.filterLabel"),
            [
                ("all", model.T("history.filterAll")), ("protected", model.T("history.protectedBadge")),
                ("tracked", model.T("history.trackedBadge")),
            ],
            model.HistoryFilter, value => model.ShowHistory(filter: value));

        Content = Ui.Column(
            16, Ui.PageHeader(model.T("history.title"), model.T("history.subtitle"), _actions), _metrics,
            Ui.Row(12, new Grid { Children = { _search, icon, _clear } }.Grow(), _filter), _list);
        model.Listen(Refresh, Topic.History, Topic.Config);
        Refresh();
    }

    private void Search(string query)
    {
        _clear.Show(query.Length > 0);
        _model.ShowHistory(query: query);
    }

    private void ClearFilters()
    {
        _search.Clear();
        Ui.SelectSegment(_filter, 0);
    }

    private void Refresh()
    {
        var page = _model.History;
        var remote = _model.HistorySource == "remote";

        var sources = Ui.Segments(
            _model.T("history.title"),
            [
                ("recent", $"{_model.T("history.tabRecent")} ({page.RecentCount})"),
                ("remote", _model.T("history.tabRemote")),
            ],
            _model.HistorySource, value => _model.ShowHistory(source: value));
        Button? extra = null;
        if (remote)
        {
            extra = Ui.Button(
                _model.T("history.refresh"), () => _model.ReloadHistory(refresh: true), size: ButtonSize.Small,
                icon: Icon.Refresh, busy: _model.HistoryLoading, enabled: _model.SignedIn);
        }
        else if (page.RecentCount > 0)
        {
            extra = Ui.Button(_model.T("history.clearLocal"), ConfirmClear, "Ghost", ButtonSize.Small);
        }
        _actions.Fill(sources, extra);

        _metrics.Show(page.Total > 0);
        _metrics.Fill(
            Metric("history.metricFiles", page.Metrics.Files.ToString()),
            Metric("history.metricVolume", page.Metrics.VolumeLabel),
            Metric("history.metricProtected", page.Metrics.Protected.ToString()),
            Metric("history.metricTracked", page.Metrics.Tracked.ToString()));

        if (_model.HistoryLoading) _list.Fill(Ui.Card(null, null, Ui.LoadingState(_model.T("common.loading"))));
        else if (page.Items.Count > 0) _list.Fill(page.Items.Select(Row));
        else _list.Fill(Ui.Card(null, null, Empty(page, remote)));
    }

    private Border Metric(string key, string value) =>
        Ui.Box(Ui.Column(4, Ui.Section(_model.T(key)), Ui.Text(value, 24, FontWeights.ExtraBold)));

    private FrameworkElement Empty(HistoryPage page, bool remote)
    {
        if (remote && !_model.SignedIn)
        {
            return Ui.EmptyState(Icon.History, _model.T("history.remoteSignedOut"), Ui.Button(
                _model.T("history.goToSettings"), () => _model.SetTab("settings"), "Primary", ButtonSize.Small));
        }
        if (page.Total > 0 && (_model.HistoryQuery.Length > 0 || _model.HistoryFilter != "all"))
        {
            return Ui.EmptyState(Icon.History, _model.T("history.noMatches"), Ui.Button(
                _model.T("history.clearFilters"), ClearFilters, size: ButtonSize.Small));
        }
        return Ui.EmptyState(
            Icon.History, _model.T(remote ? "history.emptyRemote" : "history.emptyRecent"),
            Ui.Button(
                _model.T("history.goToUpload"), () => _model.SetTab("upload"), "Primary", ButtonSize.Small, Icon.CloudUpload));
    }

    private UIElement Row(HistoryItem item)
    {
        var name = Ui.Strong(item.FileName);
        name.ToolTip = item.FileName;
        var url = Ui.Text(item.PublicUrl, 12, color: "MutedForeground", mono: true);
        url.ToolTip = item.PublicUrl;
        string?[] details = [item.SizeLabel, item.DateLabel, item.ExpiresLabel];
        return Ui.Box(Ui.Row(
            8, Ui.FileIcon(item.Category),
            Ui.Column(
                4,
                Ui.Wrap(
                    8, 4, name, item.WorkerName is { } worker ? Ui.Badge(worker, mono: true) : null,
                    item.StorageLabel is { } storage ? Ui.Badge(storage, mono: true) : null,
                    item.PasswordProtected ? Ui.Badge(_model.T("history.protectedBadge"), Tone.Warning, icon: Icon.Lock) : null,
                    item.TrackingEnabled ? Ui.Badge(_model.T("history.trackedBadge"), Tone.Success) : null,
                    item.Expired ? Ui.Badge(_model.T("history.expiredBadge"), Tone.Danger) : null),
                url, Ui.Text(string.Join("  \u00b7  ", details.Where(detail => detail != null)), 12, color: "MutedForeground"))
                .Grow(),
            Ui.CopyButton(
                _model, item.PublicUrl, _model.T("upload.copyUrl"), tooltip: $"{_model.T("upload.copyUrl")}: {item.FileName}"),
            item.CanOpenUrl
                ? Ui.IconButton(
                    Icon.ExternalLink, $"{_model.T("upload.openUrl")}: {item.FileName}", () => _model.OpenLink(item.PublicUrl))
                : null,
            item.TrackingEnabled && _model.SignedIn
                ? Ui.Button(
                    _model.T("history.stats"), () => _window.ShowStats(item.Slug), size: ButtonSize.Small, icon: Icon.BarChart)
                : null,
            _model.SignedIn
                ? Ui.IconButton(Icon.Trash, $"{_model.T("history.delete")}: {item.FileName}", () => ConfirmDelete(item), "Danger")
                : null));
    }

    private void ConfirmClear() => _window.Confirm(
        _model.T("history.clearTitle"), _model.T("history.clearConfirm", ("count", _model.History.RecentCount)),
        _model.T("history.clearLocal"), _model.ClearHistory);

    private void ConfirmDelete(HistoryItem item) => _window.Confirm(
        _model.T("history.deleteTitle"),
        _model.T("history.deleteConfirm", ("fileName", item.FileName), ("slug", item.Slug)),
        _model.T("history.delete"), () => _model.DeleteFile(item.Slug));

    /// <summary>The body of the analytics dialog.</summary>
    public static IEnumerable<UIElement?> StatsContent(AppModel model, FileStats? stats)
    {
        if (stats == null)
        {
            yield return Ui.EmptyState(Icon.BarChart, model.T("history.statsEmpty"));
            yield break;
        }
        yield return Ui.Row(
            16,
            Ui.Column(
                0, Ui.Hint(model.T("history.statsTotalViews")),
                Ui.Text(stats.TotalViews.ToString(), 28, FontWeights.ExtraBold)).Grow(),
            Ui.Column(
                2, Ui.Hint(model.T("history.statsLastAccess")), Ui.Text(stats.LastAccessLabel, color: "MutedForeground")));
        if (stats.Countries.Count > 0)
        {
            yield return Ui.Column(
                8, [Ui.FieldLabel(model.T("history.statsCountries")), .. stats.Countries.Select(CountryRow)]);
        }
        if (stats.Recent.Count > 0)
        {
            var rows = Ui.Column(8, [.. stats.Recent.Select(AccessRow)]);
            yield return Ui.Column(
                8, Ui.FieldLabel(model.T("history.statsRecent")),
                new ScrollViewer { Content = rows, MaxHeight = 190, VerticalScrollBarVisibility = ScrollBarVisibility.Auto });
        }
    }

    private static UIElement CountryRow(CountryCount country)
    {
        var code = Ui.Badge(country.Code, mono: true);
        code.MinWidth = 46;
        // The filled part takes its share of the width.
        var share = double.Clamp(country.Share, 0.06, 1);
        var filled = new Border { CornerRadius = new CornerRadius(4) }.Paint(Border.BackgroundProperty, "Primary");
        var bar = new Grid
        {
            ColumnDefinitions =
            {
                new ColumnDefinition { Width = new GridLength(share, GridUnitType.Star) },
                new ColumnDefinition { Width = new GridLength(1 - share, GridUnitType.Star) },
            },
            Children = { filled },
        };
        var track = new Border
        {
            Height = 8, CornerRadius = new CornerRadius(4), VerticalAlignment = VerticalAlignment.Center, Child = bar,
        }.Paint(Border.BackgroundProperty, "Hover");
        var count = Ui.Text(country.Count.ToString(), 12.5, mono: true);
        count.MinWidth = 48;
        count.TextAlignment = TextAlignment.Right;
        return Ui.Row(10, code, track.Grow(), count);
    }

    private static UIElement AccessRow(AccessEntry access)
    {
        var detail = Ui.Text(access.Detail, 12, color: "FaintForeground");
        detail.TextAlignment = TextAlignment.Right;
        return Ui.Row(8, Ui.Badge(access.Country, mono: true), Ui.Text(access.DateLabel, 12), detail.Grow());
    }
}
