""""History & Hosted Files": recent uploads from this device and the files hosted on Cloudflare."""

from gi.repository import Gtk, Pango

from .widgets import (
    CENTER, badge, button, card, column, copy_button, empty_state, file_icon, loading_state, name_widget,
    page_header, replace_children, row, segmented, text, wrap,
)


class HistoryView(Gtk.Box):
    def __init__(self, model, window):
        super().__init__(orientation=Gtk.Orientation.VERTICAL, spacing=16)
        self._model = model
        self._window = window
        self._actions = row()
        self._metrics = row(spacing=12, homogeneous=True)
        self._list = column(spacing=10)
        self.append(page_header(model.t("history.title"), model.t("history.subtitle"), self._actions))
        self.append(self._metrics)
        self.append(self._filters())
        self.append(self._list)
        model.listen("history config", self._refresh)
        self._refresh()

    def _filters(self):
        model = self._model
        t = model.t
        self._search = Gtk.Entry(
            text=model.history_query, placeholder_text=t("history.searchPlaceholder"), hexpand=True,
            primary_icon_name="system-search-symbolic", primary_icon_activatable=False,
        )
        self._search.connect("changed", self._searched)
        self._search.connect("icon-press", lambda entry, _position: entry.set_text(""))
        self._filter = segmented(
            t("history.filterLabel"),
            [
                ("all", t("history.filterAll")),
                ("protected", t("history.protectedBadge")),
                ("tracked", t("history.trackedBadge")),
            ],
            model.history_filter, lambda value: model.set_history(filter=value),
        )
        return row(name_widget(self._search, t("history.searchLabel")), self._filter, spacing=12)

    def _searched(self, entry):
        query = entry.get_text()
        entry.set_icon_from_icon_name(
            Gtk.EntryIconPosition.SECONDARY, "edit-clear-symbolic" if query else None
        )
        self._model.set_history(query=query)

    def _clear_filters(self):
        self._search.set_text("")
        self._filter.get_first_child().set_active(True)

    def _refresh(self):
        model = self._model
        t = model.t
        page = model.history
        remote = model.history_source == "remote"

        sources = segmented(
            t("history.title"),
            [("recent", f"{t('history.tabRecent')} ({page['recentCount']})"), ("remote", t("history.tabRemote"))],
            model.history_source, lambda value: model.set_history(source=value),
        )
        extra = None
        if remote:
            extra = button(
                t("history.refresh"), lambda: model.reload_history(refresh=True), icon="refresh", css="small",
                busy=model.history_loading, sensitive=model.signed_in,
            )
        elif page["recentCount"]:
            extra = button(t("history.clearLocal"), self._confirm_clear, css="ghost small")
        replace_children(self._actions, [sources, extra])

        metrics = page["metrics"]
        self._metrics.set_visible(page["total"] > 0)
        replace_children(self._metrics, [
            column(text(t(key).upper(), "section"), text(str(value), "metric"), spacing=4, css="row")
            for key, value in (
                ("history.metricFiles", metrics["files"]),
                ("history.metricVolume", metrics["volumeLabel"]),
                ("history.metricProtected", metrics["protected"]),
                ("history.metricTracked", metrics["tracked"]),
            )
        ])

        if model.history_loading:
            children = [card(loading_state(t("common.loading")))]
        elif page["items"]:
            children = [self._row(item) for item in page["items"]]
        else:
            children = [card(self._empty(page, remote))]
        replace_children(self._list, children)

    def _empty(self, page, remote):
        model = self._model
        t = model.t
        if remote and not model.signed_in:
            action = button(t("history.goToSettings"), lambda: model.set_tab("settings"), css="primary small")
            return empty_state("history", t("history.remoteSignedOut"), action)
        if page["total"] and (model.history_query or model.history_filter != "all"):
            action = button(t("history.clearFilters"), self._clear_filters, css="small")
            return empty_state("history", t("history.noMatches"), action)
        action = button(
            t("history.goToUpload"), lambda: model.set_tab("upload"), icon="cloud-upload", css="primary small"
        )
        return empty_state("history", t("history.emptyRemote" if remote else "history.emptyRecent"), action)

    def _row(self, item):
        model = self._model
        t = model.t
        name, url, slug = item["fileName"], item["publicUrl"], item["slug"]
        title = text(name, "strong", ellipsize=True)
        title.set_width_chars(min(len(name), 16))
        details = [item["sizeLabel"], item["dateLabel"], item.get("expiresLabel")]

        analytics = trash = None
        if model.signed_in:
            if item["trackingEnabled"]:
                analytics = button(
                    t("history.stats"), lambda: self._window.show_stats(slug), icon="bar-chart", css="small"
                )
            trash = button(
                action=lambda: self._confirm_delete(slug, name), icon="trash", css="danger icon",
                tooltip=f"{t('history.delete')}: {name}",
            )
        return row(
            file_icon(item["category"]),
            column(
                wrap(
                    title,
                    badge(item["workerName"], mono=True) if item.get("workerName") else None,
                    badge(item["storageLabel"], mono=True) if item.get("storageLabel") else None,
                    badge(t("history.protectedBadge"), "warning", icon="lock") if item["passwordProtected"] else None,
                    badge(t("history.trackedBadge"), "success") if item["trackingEnabled"] else None,
                    badge(t("history.expiredBadge"), "danger") if item["expired"] else None,
                    row_spacing=4,
                ),
                text(url, "mono muted", ellipsize=True),
                text("  \u00b7  ".join(filter(None, details)), "small muted", wrap=True),
                spacing=4, hexpand=True,
            ),
            copy_button(model, url, t("upload.copyUrl"), tooltip=f"{t('upload.copyUrl')}: {name}"),
            button(
                action=lambda: model.open_link(url), icon="external-link", css="icon",
                tooltip=f"{t('upload.openUrl')}: {name}",
            ) if item["canOpenUrl"] else None,
            analytics, trash,
            spacing=8, css="row hoverable",
        )

    def _confirm_clear(self):
        model = self._model
        self._window.confirm(
            model.t("history.clearTitle"),
            model.t("history.clearConfirm", count=model.history["recentCount"]),
            model.t("history.clearLocal"), model.clear_history,
        )

    def _confirm_delete(self, slug, name):
        model = self._model
        self._window.confirm(
            model.t("history.deleteTitle"),
            model.t("history.deleteConfirm", fileName=name, slug=slug),
            model.t("history.delete"), lambda: model.delete_file(slug),
        )


def stats_content(model, stats):
    """The body of the analytics dialog."""
    t = model.t
    if not stats:
        return [empty_state("bar-chart", t("history.statsEmpty"))]
    children = [
        row(
            column(text(t("history.statsTotalViews"), "hint"), text(str(stats["totalViews"]), "total"), spacing=0, hexpand=True),
            column(text(t("history.statsLastAccess"), "hint", xalign=1), text(stats["lastAccessLabel"], "muted", xalign=1), spacing=2),
        )
    ]
    if stats["countries"]:
        bars = []
        for country in stats["countries"]:
            bar = Gtk.LevelBar(value=max(0.06, country["share"]), hexpand=True, valign=CENTER)
            code = badge(country["code"], mono=True)
            code.set_size_request(46, -1)
            count = text(str(country["count"]), "mono", xalign=1)
            count.set_width_chars(6)
            bars.append(row(code, bar, count, spacing=10))
        children.append(column(text(t("history.statsCountries"), "field-label"), *bars))
    if stats["recent"]:
        rows = []
        for access in stats["recent"]:
            detail = text(access["detail"], "hint", ellipsize=True, xalign=1, hexpand=True)
            detail.set_ellipsize(Pango.EllipsizeMode.END)
            rows.append(row(badge(access["country"], mono=True), text(access["dateLabel"], "small"), detail))
        scroller = Gtk.ScrolledWindow(
            child=column(*rows), hscrollbar_policy=Gtk.PolicyType.NEVER, max_content_height=190,
            propagate_natural_height=True,
        )
        children.append(column(text(t("history.statsRecent"), "field-label"), scroller))
    return children
