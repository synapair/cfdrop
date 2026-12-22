"""The main window (top bar, three screens, dialogs, messages) and the small quick share window."""

from gi.repository import Gdk, GLib, Gtk

from .core import spawn
from .history import HistoryView, stats_content
from .settings import SettingsView
from .theme import ICONS, LABELS, PREFERENCES, Icon
from .upload import UploadView, choose_files, file_drop_target
from .widgets import (
    CENTER, END, START, banner, button, clamp, column, copy_button, file_icon, loading_state,
    name_widget, replace_children, row, select, spacer, text,
)

TABS = (("upload", "cloud-upload", "nav.upload"), ("history", "history", "nav.history"),
        ("settings", "settings", "nav.settings"))
# Below this width the navigation shows icons only and the upload form uses one column.
WIDE = 1024


class MainWindow(Gtk.ApplicationWindow):
    def __init__(self, app, model, theme):
        super().__init__(
            application=app, title="CF Drop", default_width=1140, default_height=780, css_classes=["cfdrop"]
        )
        self.set_size_request(780, 600)
        self._model = model
        self._theme = theme
        self._wide = True
        self._close_dialog = None

        self._top = Gtk.Box()
        # An empty title bar widget turns off the desktop's own one; the top bar replaces it.
        self.set_titlebar(Gtk.Box(visible=False))
        self._stack = Gtk.Stack(vhomogeneous=False)
        self._scrollers = {}
        self._views = []
        self._content = column(Gtk.WindowHandle(child=self._top), self._stack, spacing=0)
        self._stack.set_vexpand(True)
        self._top.set_hexpand(True)

        self._scrim = Gtk.Box(css_classes=["scrim"], visible=False)
        self._dialog = Gtk.Box(halign=CENTER, valign=CENTER, visible=False)
        self._drop = Gtk.Box(css_classes=["scrim"], visible=False, can_target=False)
        self._toasts = column(spacing=8, halign=END, valign=END, margin_end=20, margin_bottom=20)
        overlay = Gtk.Overlay(child=self._content)
        for layer in (self._scrim, self._dialog, self._drop, self._toasts):
            overlay.add_overlay(layer)
        self.set_child(clamp(overlay, 100_000, self._width_changed))

        click = Gtk.GestureClick()
        click.connect("released", lambda *_: self.close_dialog())
        self._scrim.add_controller(click)
        keys = Gtk.EventControllerKey()
        keys.connect("key-pressed", self._key_pressed)
        self.add_controller(keys)
        self.add_controller(file_drop_target(model, lambda shown: self._drop.set_visible(shown)))

        self._build()

    # Structure

    def _build(self):
        """Builds everything that contains text; runs again when the language changes."""
        model = self._model
        self.forget_views()
        self.close_dialog()
        while child := self._stack.get_first_child():
            self._stack.remove(child)
        if model.boot_error or not model.config:
            notice = banner("danger", text(model.boot_error, wrap=True)) if model.boot_error else loading_state("")
            self._stack.add_child(clamp(notice, 520, margin_top=80))
            replace_children(self._top, [self._top_bar([], [])])
            return

        self._upload = UploadView(model, self)
        self._settings = SettingsView(model, self._theme)
        history = HistoryView(model, self)
        self._views = [self._upload, self._upload.options, history, self._settings]
        self._upload.set_wide(self._wide)
        for name, view in (("upload", self._upload), ("history", history), ("settings", self._settings)):
            page = column(view, self._footer(), spacing=0, margin_top=36, margin_bottom=32, margin_start=32, margin_end=32)
            scroller = Gtk.ScrolledWindow(child=clamp(page, 1080), hscrollbar_policy=Gtk.PolicyType.NEVER)
            self._scrollers[name] = scroller
            self._stack.add_named(scroller, name)

        overlay_title = text(model.t("upload.dropOverlay"), "heading", wrap=True, xalign=0.5)
        circle = row(Icon("cloud-upload", 26, "brand"), css="round", halign=CENTER)
        circle.get_first_child().set_hexpand(True)
        panel = column(circle, overlay_title, spacing=14, css="drop-panel", valign=CENTER)
        replace_children(self._drop, [clamp(panel, 460, hexpand=True)])

        model.listen("config history theme", self._refresh_top)
        model.listen("theme", self._settings.show_theme)
        model.listen("tab", self._show_tab)
        self._refresh_top()
        self._show_tab()

    def forget_views(self):
        """Stops updating the current screens; they are about to be replaced."""
        for view in self._views:
            self._model.forget(view)
        self._views = []
        self._model.forget(self)
        self._model.listen("language", self._build)
        self._model.listen("toast", self._show_toast)
        self._model.listen("dialog", self._show_device_dialog)

    def _show_tab(self):
        name = self._model.tab
        self._stack.set_visible_child_name(name)
        # Each screen starts at its top.
        self._scrollers[name].get_vadjustment().set_value(0)
        for tab, toggle in self._tabs.items():
            toggle.set_active(tab == name)

    def _width_changed(self, width):
        wide = width >= WIDE
        if wide != self._wide:
            self._wide = wide
            if self._model.config:
                self._upload.set_wide(wide)
                self._refresh_top()

    # Top bar

    def _top_bar(self, tabs, actions):
        name = text("CF Drop", "heading")
        product = row(Icon("logo", 22, "logo"), name, text("BYOA", "badge neutral", valign=CENTER) if self._wide else None, spacing=10)
        bar = Gtk.CenterBox(css_classes=["topbar"], hexpand=True)
        bar.set_start_widget(row(Gtk.WindowControls(side=Gtk.PackType.START), product, spacing=10, valign=CENTER))
        bar.set_center_widget(row(*tabs, spacing=4, valign=CENTER))
        bar.set_end_widget(row(*actions, Gtk.WindowControls(side=Gtk.PackType.END), valign=CENTER))
        return bar

    def _refresh_top(self):
        model = self._model
        t, config = model.t, model.config
        self._tabs = {}
        for name, icon, key in TABS:
            count = model.history["recentCount"] if name == "history" else 0
            content = row(
                Icon(icon, 15), text(t(key)) if self._wide else None,
                text(str(count), "count", valign=CENTER, xalign=0.5) if count else None,
            )
            toggle = Gtk.ToggleButton(child=content, css_classes=["tab"], active=name == model.tab, tooltip_text=t(key))
            toggle.connect("clicked", self._tab_clicked, name)
            self._tabs[name] = name_widget(toggle, t(key))

        preference = self._theme.preference
        theme = button(
            action=self._next_theme, icon=ICONS[preference], css="icon",
            tooltip=f"{t('settings.themeLabel')}: {t(LABELS[preference])}",
        )
        language = select(
            [(item["code"], item["name"]) for item in model.info["locales"]], config["language"],
            model.set_language, css="small", valign=CENTER, tooltip_text=t("settings.languageLabel"),
        )
        if model.signed_in:
            fallback = t("auth.connectedOAuth" if config["authMode"] == "oauth" else "auth.connectedToken")
            label = text(config.get("userEmail") or fallback, ellipsize=True)
            label.set_max_width_chars(24)
            account = Gtk.Button(child=row(text("\u25cf", "small dot"), label), css_classes=["small"])
            account.connect("clicked", lambda _button: model.set_tab("settings"))
        else:
            account = button(t("auth.signInOAuth"), model.sign_in, css="primary small", busy=model.auth_busy)
        replace_children(self._top, [self._top_bar(self._tabs.values(), [theme, language, account])])

    def _tab_clicked(self, toggle, name):
        toggle.set_active(True)  # Clicking the current tab must not turn it off.
        self._model.set_tab(name)

    def _next_theme(self):
        following = PREFERENCES[(PREFERENCES.index(self._theme.preference) + 1) % len(PREFERENCES)]
        self._theme.select(following)
        self._model.publish("theme")

    def _footer(self):
        model = self._model
        links = model.info["links"]

        def link(label, address):
            return button(label, lambda: model.open_link(address), css="link")

        return column(
            Gtk.Separator(),
            row(
                text(f"CF Drop v{model.info['version']}", "hint"), text("\u00b7", "hint"),
                text(model.t("footer.madeBy"), "hint"), link(links["authorName"], links["authorUrl"]),
                text("\u00b7", "hint"), link(model.t("footer.sourceCode"), links["repositoryUrl"]),
                halign=CENTER,
            ),
            spacing=24, margin_top=48,
        )

    # Keyboard: only reached when the focused widget did not use the key itself.

    def _key_pressed(self, _controller, key, _code, state):
        model = self._model
        if key == Gdk.KEY_Escape and self._dialog.get_visible():
            self.close_dialog()
            return True
        if not state & Gdk.ModifierType.CONTROL_MASK or self._dialog.get_visible() or not model.config:
            return False
        tabs = {Gdk.KEY_1: "upload", Gdk.KEY_2: "history", Gdk.KEY_3: "settings", Gdk.KEY_comma: "settings"}
        if key in tabs:
            model.set_tab(tabs[key])
        elif key == Gdk.KEY_o:
            choose_files(model, self)
        elif key in (Gdk.KEY_Return, Gdk.KEY_KP_Enter) and model.tab == "upload":
            model.upload()
        elif key == Gdk.KEY_v:
            return model.paste()
        elif key == Gdk.KEY_w:
            self.close()
        elif key == Gdk.KEY_q:
            self.get_application().quit()
        else:
            return False
        return True

    # Messages

    def _show_toast(self, message, kind, seconds):
        toast = row(css=f"toast {kind}", spacing=12, halign=END)
        label = text(message, wrap=True, hexpand=True)
        label.set_max_width_chars(44)

        def dismiss():
            if toast.get_parent():
                self._toasts.remove(toast)
            return GLib.SOURCE_REMOVE

        toast.append(label)
        toast.append(button(action=dismiss, icon="close", icon_size=13, css="ghost icon", tooltip=self._model.t("common.close")))
        self._toasts.append(toast)
        while len(list(self._toasts)) > 4:
            self._toasts.remove(self._toasts.get_first_child())
        GLib.timeout_add(int(seconds * 1000), dismiss)

    # Dialogs

    def show_dialog(self, title, children, on_close=None):
        header = row(
            text(title, "heading", wrap=True, hexpand=True),
            button(action=self.close_dialog, icon="close", css="ghost icon", tooltip=self._model.t("common.close")),
        )
        panel = column(header, *children, spacing=18, css="dialog")
        panel.set_size_request(520, -1)
        replace_children(self._dialog, [clamp(panel, 520)])
        self._close_dialog = on_close
        self._set_dialog_visible(True)
        self._dialog.child_focus(Gtk.DirectionType.TAB_FORWARD)

    def _set_dialog_visible(self, visible):
        self._scrim.set_visible(visible)
        self._dialog.set_visible(visible)
        self._content.set_can_focus(not visible)

    def close_dialog(self):
        if self._dialog.get_visible():
            on_close, self._close_dialog = self._close_dialog, None
            self._set_dialog_visible(False)
            if on_close:
                on_close()

    def confirm(self, title, message, action, work):
        """`work` is an async function; the dialog closes unless it returns False."""
        buttons = row(halign=END)

        def show(busy):
            replace_children(buttons, [
                button(self._model.t("common.cancel"), self.close_dialog, css="ghost small", sensitive=not busy),
                button(action, lambda: spawn(run()), css="danger small", busy=busy),
            ])

        async def run():
            show(True)
            if await work() is False:
                show(False)
            else:
                self.close_dialog()

        show(False)
        self.show_dialog(title, [text(message, "subtitle", wrap=True), buttons])

    def show_stats(self, slug):
        model = self._model
        body = column(loading_state(model.t("common.loading")), spacing=18)
        done = button(model.t("common.close"), self.close_dialog, css="small", halign=END)
        self.show_dialog(model.t("history.statsTitle", slug=slug), [body, done])

        async def load():
            replace_children(body, stats_content(model, await model.load_stats(slug)))

        spawn(load())

    def _show_device_dialog(self):
        model = self._model
        session = model.device_session
        if session is None:
            self._close_dialog = None
            self.close_dialog()
            return
        t = model.t
        address = session.get("verificationUriComplete") or session["verificationUri"]
        self.show_dialog(
            t("auth.deviceTitle"),
            [
                text(t("auth.deviceDesc"), "subtitle", wrap=True),
                text(session["userCode"], "code", selectable=True, xalign=0.5),
                row(
                    copy_button(model, session["userCode"], t("auth.deviceCopyCode"), css=""), spacer(),
                    button(t("auth.deviceOpenLink"), lambda: model.open_link(address), icon="external-link", css="primary"),
                ),
                row(
                    Gtk.Spinner(spinning=True), text(t("auth.deviceWaiting"), "muted"), spacer(),
                    button(t("common.cancel"), self.close_dialog, css="ghost small"),
                ),
            ],
            on_close=model.cancel_device_sign_in,
        )


class ShareWindow(Gtk.ApplicationWindow):
    """Progress and links of files shared from the file manager."""

    def __init__(self, app, model, open_app):
        super().__init__(application=app, default_width=460, default_height=340, css_classes=["cfdrop"])
        self.set_size_request(380, 240)
        self._model = model
        self._open_app = open_app
        self._summary = row(margin_start=16, margin_end=16, valign=CENTER)
        self._summary.set_size_request(-1, 44)
        self._jobs = column(spacing=0)
        self._footer = row(css="footer")
        self.set_child(column(
            self._summary, Gtk.Separator(),
            Gtk.ScrolledWindow(child=self._jobs, hscrollbar_policy=Gtk.PolicyType.NEVER, vexpand=True),
            self._footer, spacing=0,
        ))
        keys = Gtk.EventControllerKey()
        keys.connect("key-pressed", self._key_pressed)
        self.add_controller(keys)
        model.listen("share language", self._refresh)
        self._refresh()

    def _key_pressed(self, _controller, key, _code, _state):
        if key == Gdk.KEY_Escape:
            self.close()
            return True
        return False

    def _refresh(self):
        model = self._model
        t, jobs = model.t, model.share_jobs
        done = [job for job in jobs if job["status"] == "done"]
        failed = [job for job in jobs if job["status"] == "failed"]
        active = len(jobs) - len(done) - len(failed)
        if active:
            summary = t("share.summaryUploading", count=active)
        elif failed:
            summary = t("share.summaryFailed", count=len(failed))
        elif len(done) > 1:
            summary = t("share.summaryDoneMulti", count=len(done))
        else:
            summary = t("share.summaryDone" if done else "common.loading")
        self.set_title(t("share.windowTitle"))
        spinner = Gtk.Spinner(spinning=True) if active or not jobs else None
        replace_children(self._summary, [spinner, text(summary, "strong")])
        replace_children(self._jobs, map(self._job, jobs))

        signed_out = any(job.get("errorCode") == "notSignedIn" for job in failed)
        links = "\n".join(job["publicUrl"] for job in done)
        replace_children(self._footer, [
            button(t("share.openApp"), self._open_app, css="primary small" if signed_out else "small"),
            spacer(),
            copy_button(model, links, t("share.copyAll"), css="ghost small", silent=True) if len(done) > 1 else None,
            button(t("common.close"), self.close, css="ghost small"),
        ])

    def _job(self, job):
        t = self._model.t
        status = job["status"]
        waiting = row(css="step waiting", valign=CENTER, halign=START)
        if status == "done":
            detail, css = job["publicUrl"], "mono brand"
            marker = copy_button(self._model, detail, t("share.copyLink"), css="ghost small", silent=True)
        elif status == "failed":
            detail, css = job.get("error") or t("share.statusFailed"), "error"
            if job.get("errorCode") == "notSignedIn":
                detail = t("share.notSignedIn")
            marker = row(Icon("close", 11), css="step failed", valign=CENTER)
            marker.get_first_child().set_hexpand(True)
        elif status == "uploading":
            detail, css, marker = t("share.statusUploading"), "small muted", Gtk.Spinner(spinning=True)
        else:
            detail, css, marker = f"{job['sizeLabel']} \u00b7 {t('share.statusQueued')}", "small muted", waiting
        return row(
            file_icon(job["category"]),
            column(text(job["fileName"], "strong", ellipsize=True), text(detail, css, wrap=status == "failed", ellipsize=status != "failed"), spacing=2, hexpand=True),
            marker, spacing=12, css="share-row",
        )
