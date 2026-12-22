""""Upload & Share": the drop area and file list on one side, the delivery options on the other."""

from datetime import datetime, timedelta

from gi.repository import Gdk, GLib, Gtk, Pango

from .theme import Icon
from .widgets import (
    CENTER, END, START, badge, banner, button, card, clamp, column, copy_button, entry, file_icon,
    mark_invalid, name_widget, page_header, progress_steps, replace_children, row, segmented, select,
    spacer, switch_row, text, wrap,
)

CUSTOM_WORKER = "\0custom"


def choose_files(model, window):
    def chosen(dialog, result):
        try:
            files = dialog.open_multiple_finish(result)
        except GLib.Error:
            return  # Closed without choosing.
        model.add_files([file.get_path() for file in files if file.get_path()])

    if not model.uploading:
        model.set_tab("upload")
        Gtk.FileDialog(title=model.t("upload.pickFiles")).open_multiple(window, None, chosen)


def format_size(size):
    """Same format as `formatFileSize` in src/shared/upload-helpers.ts."""
    if size < 1024:
        return f"{size} B"
    for unit in ("KB", "MB", "GB", "TB"):
        size /= 1024
        if size < 1024 or unit == "TB":
            return f"{size:.0f} {unit}" if size >= 100 else f"{size:.1f} {unit}"


class UploadView(Gtk.Box):
    def __init__(self, model, window):
        super().__init__(orientation=Gtk.Orientation.VERTICAL, spacing=16)
        self._model = model
        self._window = window
        self._endpoint = Gtk.Box()
        self._banners = column(spacing=16)
        self._staged = column()
        self._status = column(spacing=16)
        self._submit = column(spacing=10)
        self._drop = self._drop_area()
        self.options = UploadOptions(model)

        files = column(card(self._drop, self._staged), self._status, spacing=16, hexpand=True, valign=START)
        self._form = card(self.options, self._submit)
        self._form.set_valign(START)
        self._columns = row(files, self._form, spacing=24)

        self.append(page_header(model.t("upload.title"), model.t("upload.subtitle"), self._endpoint))
        self.append(self._banners)
        self.append(self._columns)

        model.listen("config files", self._refresh)
        model.listen("progress", self._refresh_status)
        model.listen("form-info", self._refresh_endpoint)
        self._refresh()

    def set_wide(self, wide):
        self._columns.set_orientation(Gtk.Orientation.HORIZONTAL if wide else Gtk.Orientation.VERTICAL)
        self._form.set_size_request(464 if wide else -1, -1)

    def _refresh(self):
        model = self._model
        self._refresh_endpoint()
        replace_children(
            self._banners, [self._sign_in_banner() if not model.signed_in else None, self._open_with_banner()]
        )
        self._banners.set_visible(self._banners.get_first_child() is not None)
        self._drop.set_sensitive(not model.uploading)
        self.options.set_sensitive(not model.uploading)
        self._staged.set_visible(bool(model.files))
        self._staged.set_sensitive(not model.uploading)
        replace_children(self._staged, self._staged_files() if model.files else [])
        self._refresh_status()
        self._refresh_submit()

    def _refresh_endpoint(self):
        model = self._model
        shown = model.signed_in and model.form_info
        replace_children(
            self._endpoint, [badge(model.form_info["endpointHost"], mono=True, icon="globe")] if shown else []
        )

    def _sign_in_banner(self):
        t = self._model.t
        return banner(
            "warning",
            column(
                text(t("auth.connectPromptTitle"), "strong", wrap=True),
                text(t("auth.connectPromptDesc"), "muted small", wrap=True),
                spacing=2, hexpand=True,
            ),
            button(t("auth.signInOAuth"), self._model.sign_in, css="primary small", busy=self._model.auth_busy),
            button(
                t("auth.signInDevice"), self._model.start_device_sign_in, css="small",
                sensitive=not self._model.auth_busy,
            ),
        )

    def _open_with_banner(self):
        model = self._model
        if not model.open_with_count or not model.files:
            return None
        message = (
            model.t("openWith.bannerSingle", fileName=model.files[0]["fileName"])
            if model.open_with_count == 1
            else model.t("openWith.bannerMulti", count=model.open_with_count)
        )
        return banner(
            "accent",
            badge(model.t("openWith.badge"), "accent"),
            text(message, wrap=True, hexpand=True),
            button(action=model.hide_open_with, icon="close", css="ghost icon", tooltip=model.t("common.close")),
        )

    def _drop_area(self):
        t = self._model.t
        circle = row(Icon("cloud-upload", 26, "brand"), css="round", halign=CENTER)
        circle.get_first_child().set_hexpand(True)
        hint = text(t("upload.dropHint"), "muted", wrap=True, xalign=0.5)
        content = column(
            circle,
            text(t("upload.dropTitle"), "heading", wrap=True, xalign=0.5, margin_top=16),
            clamp(hint, 480, margin_top=6),
            row(
                text(t("upload.pickFiles")), text("Ctrl O", "key", valign=CENTER),
                css="fake-button", halign=CENTER, margin_top=20,
            ),
            spacing=0,
        )
        area = Gtk.Button(child=content, css_classes=["dropzone"])
        area.connect("clicked", lambda _button: choose_files(self._model, self._window))
        return name_widget(area, t("upload.dropTitle"))

    def _staged_files(self):
        model = self._model
        files = model.files
        total = files[0]["sizeLabel"] if len(files) == 1 else format_size(sum(file["size"] for file in files))
        yield row(
            text(model.t("upload.stagedCount", count=len(files)), "field-label"),
            badge(total, mono=True),
            spacer(),
            button(model.t("upload.clearQueue"), model.clear_files, css="ghost small"),
        )
        for file in files:
            name = text(file["fileName"], "strong", ellipsize=True)
            name.set_tooltip_text(file["path"])
            yield row(
                file_icon(file["category"], file["path"]),
                column(
                    name,
                    wrap(
                        text(f"{file['sizeLabel']}  \u00b7", "muted small"),
                        badge(file["typeLabel"], mono=True),
                        badge(model.t("openWith.badge"), "accent") if file["openedFromOs"] else None,
                        badge(model.t("upload.emptyFile"), "warning") if file["isEmpty"] else None,
                        spacing=6, row_spacing=4,
                    ),
                    spacing=3, hexpand=True,
                ),
                button(
                    action=lambda file=file: model.remove_file(file), icon="trash", css="ghost icon",
                    tooltip=f"{model.t('upload.removeFile')}: {file['fileName']}",
                ),
                spacing=12, css="row compact",
            )

    def _refresh_status(self):
        model = self._model
        failed = text(model.upload_error, wrap=True, selectable=True) if model.upload_error else None
        replace_children(
            self._status,
            [
                banner("danger", failed) if failed else None,
                progress_steps(model, model.upload_steps) if model.uploading and model.upload_steps else None,
                self._results() if model.upload_results else None,
            ],
        )
        self._status.set_visible(self._status.get_first_child() is not None)

    def _results(self):
        model = self._model
        another = button(model.t("upload.uploadAnother"), model.reset_upload, css="ghost small")
        results = column(*map(self._result, model.upload_results), spacing=12)
        return card(results, title=model.t("upload.successTitle"), title_icon="check", actions=another)

    def _result(self, result):
        model = self._model
        url = result["publicUrl"]
        return column(
            row(
                file_icon(result["category"]),
                column(
                    text(result["fileName"], "strong", ellipsize=True),
                    row(
                        text(f"{result['sizeLabel']}  \u00b7", "muted small"),
                        badge(result["storageLabel"], mono=True), spacing=6,
                    ),
                    spacing=3, hexpand=True,
                ),
                badge(model.t("history.protectedBadge"), "warning", icon="lock") if result["passwordProtected"] else None,
                badge(model.t("history.trackedBadge"), "success") if result["trackingEnabled"] else None,
                spacing=10,
            ),
            text(url, "pill mono", ellipsize=True, selectable=True),
            wrap(
                copy_button(model, url, model.t("upload.copyUrl")),
                copy_button(model, result["markdown"], model.t("upload.copyMarkdown"), css="small"),
                button(model.t("upload.openUrl"), lambda: model.open_link(url), icon="external-link", css="small"),
            ),
            banner("warning", text(model.t("upload.fallbackNotice"), wrap=True)) if result["r2FallbackUsed"] else None,
            spacing=12, css="row",
        )

    def _refresh_submit(self):
        model = self._model
        count = len(model.files)
        if model.uploading:
            title = model.t("upload.uploading")
        elif count > 1:
            title = model.t("upload.submitMulti", count=count)
        else:
            title = model.t("upload.submitSingle")
        ready = model.signed_in and count > 0
        key = None if model.uploading else text("Ctrl \u21b5", "key", valign=CENTER)
        submit = button(
            title, model.upload, icon="cloud-upload", icon_size=18, css="primary large", busy=model.uploading,
            sensitive=ready, extra=key, hexpand=True,
        )
        # Say why the button is disabled.
        reason = None
        if not model.uploading and not ready:
            message = model.t("upload.noFileSelected" if model.signed_in else "upload.signInHint")
            reason = text(message, "hint", wrap=True, xalign=0.5)
        replace_children(self._submit, [submit, reason])


class UploadOptions(Gtk.Box):
    """The form. Its text fields stay in place while the parts around them are updated."""

    def __init__(self, model):
        super().__init__(orientation=Gtk.Orientation.VERTICAL, spacing=20)
        self._model = model
        t = model.t
        self._worker_box = row()
        self._worker_mode = None
        self._worker_refresh = Gtk.Box(halign=END)
        self._worker_error = text(t("field.worker.invalid"), "error", wrap=True)
        worker = column(
            row(text(t("field.worker.label"), "field-label"), spacer(), self._worker_refresh),
            self._worker_box, self._worker_error, spacing=6,
        )

        tracker = switch_row(
            t("field.tracker.label"), t("field.tracker.desc"), model.form["trackingEnabled"],
            lambda on: model.set_form(trackingEnabled=on),
        )
        self.append(self._section("section.destination", worker, self._slug()))
        self.append(Gtk.Separator())
        self.append(self._section("section.lifecycle", self._cache(), self._expiration()))
        self.append(Gtk.Separator())
        self.append(self._section("section.security", self._password(), tracker))

        model.listen("workers", self._refresh_worker)
        model.listen("form form-info files", self._refresh)
        self._refresh_worker()
        self._refresh()

    def _section(self, key, *children):
        return column(text(self._model.t(key).upper(), "section"), *children, spacing=12)

    def _set(self, name):
        return lambda value: self._model.set_form(**{name: value})

    def _segments(self, label, name, options):
        t = self._model.t
        pairs = [(value, t(key)) for value, key in options]
        return segmented(t(label), pairs, self._model.form[name], self._set(name))

    # Worker

    def _refresh_worker(self):
        model = self._model
        t = model.t
        replace_children(
            self._worker_refresh,
            [button(t("field.worker.refresh"), model.refresh_workers, icon="refresh", icon_size=13,
                    css="ghost small", busy=model.loading_workers, sensitive=model.signed_in)],
        )
        self._worker_mode = None
        self._refresh()

    def _show_worker(self, custom):
        """Rebuilds the worker field only when it switches between menu and text field, so typing
        is not interrupted."""
        model = self._model
        if self._worker_mode == custom:
            return
        self._worker_mode = custom
        t = model.t
        names = [worker["name"] for worker in model.workers]
        if custom:
            field = entry(model.form["workerName"], self._set("workerName"), t("field.worker.placeholder"), mono=True)
            back = button(
                t("field.worker.useExisting"),
                lambda: model.set_form(customWorkerMode=False, workerName=names[0]), css="small",
            ) if names else None
            children = [name_widget(field, t("field.worker.label")), back]
        else:
            options = [
                (worker["name"], worker["name"] + (" \u2605" if worker.get("isConfiguredDefault") else ""))
                for worker in model.workers
            ] + [(CUSTOM_WORKER, t("field.worker.customOption"))]

            def chosen(name):
                is_custom = name == CUSTOM_WORKER
                model.set_form(customWorkerMode=is_custom, workerName="" if is_custom else name)

            menu = select(options, model.form["workerName"], chosen, css="mono", hexpand=True)
            children = [name_widget(menu, t("field.worker.label"))]
        replace_children(self._worker_box, children)

    # Slug

    def _slug(self):
        model = self._model
        t = model.t
        self._slug_auto = text("", "readonly", selectable=True, hexpand=True)
        self._slug_auto_row = row(
            self._slug_auto,
            button(t("field.slug.regenerate"), lambda: model.fill_form("autoSlugPreview", "randomSlug"),
                   icon="refresh", icon_size=13, css="small"),
        )
        self._slug_entry = name_widget(
            entry(model.form["customSlug"], self._set("customSlug"), t("field.slug.placeholder"), mono=True),
            t("field.slug.label"),
        )
        self._slug_error = text(t("field.slug.invalid"), "error", wrap=True)
        self._slug_hint = text(t("field.slug.multiHint"), "hint", wrap=True)
        # The host is shortened first, so the slug (the part people edit) stays visible.
        self._preview_base = text("", ellipsize=True)
        self._preview_base.set_ellipsize(Pango.EllipsizeMode.END)
        self._preview_slug = text("", "brand strong")
        self._preview_slug.set_max_width_chars(28)
        self._preview = row(self._preview_base, self._preview_slug, spacing=0, css="pill mono")
        modes = self._segments(
            "field.slug.label", "slugMode",
            [("auto", "field.slug.modeAuto"), ("custom", "field.slug.modeCustom")],
        )
        return column(
            row(text(t("field.slug.label"), "field-label"), spacer(), modes),
            self._slug_auto_row, self._slug_entry, self._slug_error, self._slug_hint, self._preview, spacing=6,
        )

    # Cache and expiration

    def _cache(self):
        t = self._model.t
        self._cache_presets = self._segments("field.cache.label", "cachePreset", [
            ("no-store", "field.cache.presetNoStore"), ("1h", "field.cache.preset1h"),
            ("1d", "field.cache.preset1d"), ("7d", "field.cache.preset7d"),
            ("30d", "field.cache.preset30d"), ("custom", "field.cache.presetCustom"),
        ])
        self._cache_hint = text(t("field.cache.passwordOverride"), "hint", wrap=True)
        self._cache_entry = name_widget(
            entry(self._model.form["customCacheHeader"], self._set("customCacheHeader"),
                  t("field.cache.customPlaceholder"), mono=True),
            t("field.cache.label"),
        )
        return column(
            text(t("field.cache.label"), "field-label"), self._cache_presets, self._cache_hint,
            self._cache_entry, spacing=6,
        )

    def _expiration(self):
        t = self._model.t
        self._expires_date = DateTimeButton(self._model.form["customExpiresLocal"], self._set("customExpiresLocal"))
        self._expires_error = text(t("field.expires.invalidFuture"), "error", wrap=True)
        return column(
            text(t("field.expires.label"), "field-label"),
            self._segments("field.expires.label", "expirationPreset", [
                ("never", "field.expires.never"), ("1h", "field.expires.1h"),
                ("24h", "field.expires.24h"), ("7d", "field.expires.7d"),
                ("custom", "field.expires.custom"),
            ]),
            name_widget(self._expires_date, t("field.expires.label")), self._expires_error, spacing=6,
        )

    # Password

    def _password(self):
        model = self._model
        t = model.t
        toggle = switch_row(
            t("field.password.label"), t("field.password.desc"), model.form["passwordEnabled"],
            self._set("passwordEnabled"), icon="lock",
        )
        self._password_entry = name_widget(
            entry(model.form["password"], self._set("password"), t("field.password.placeholder"), mono=True, secret=True),
            t("field.password.label"),
        )
        reveal = Gtk.Button(label=t("field.password.show"), css_classes=["small"], valign=CENTER)

        def show(visible):
            self._password_entry.set_visibility(visible)
            reveal.set_label(t("field.password.hide" if visible else "field.password.show"))

        def generate():
            model.fill_form("password", "randomPassphrase")
            show(True)

        reveal.connect("clicked", lambda _button: show(not self._password_entry.get_visibility()))
        self._password_row = row(
            self._password_entry, reveal, button(t("field.password.generate"), generate, css="small")
        )
        return column(toggle, self._password_row)

    # Updates

    def _refresh(self):
        form, info = self._model.form, self._model.form_info
        automatic = form["slugMode"] == "auto"
        custom_expiry = form["expirationPreset"] == "custom"
        self._show_worker(form["customWorkerMode"] or bool(info and info["showCustomWorkerInput"]))

        self._slug_auto.set_label(form["autoSlugPreview"])
        self._slug_auto_row.set_visible(automatic)
        self._slug_entry.set_visible(not automatic)
        self._cache_presets.set_sensitive(not form["passwordEnabled"])
        self._cache_hint.set_visible(form["passwordEnabled"])
        self._cache_entry.set_visible(form["cachePreset"] == "custom" and not form["passwordEnabled"])
        self._expires_date.set_visible(custom_expiry)
        # The date button always shows a date, so the form needs one too.
        if custom_expiry and not form["customExpiresLocal"]:
            self._expires_date.publish()
        self._password_row.set_visible(form["passwordEnabled"])
        if self._password_entry.get_text() != form["password"]:
            self._password_entry.set_text(form["password"])

        invalid = info or {"workerInvalid": False, "slugInvalid": False, "expiresInvalid": False}
        self._worker_error.set_visible(invalid["workerInvalid"])
        mark_invalid(self._slug_entry, invalid["slugInvalid"])
        self._slug_error.set_visible(invalid["slugInvalid"])
        self._slug_hint.set_visible(not invalid["slugInvalid"] and not automatic and len(self._model.files) > 1)
        self._expires_error.set_visible(custom_expiry and invalid["expiresInvalid"])
        self._preview.set_visible(info is not None)
        if info:
            self._preview_base.set_label(info["previewBase"])
            self._preview_slug.set_label(info["previewSlug"])
            self._preview.set_tooltip_text(info["previewBase"] + info["previewSlug"])


class DateTimeButton(Gtk.MenuButton):
    """Shows a local date and time; a popover with a calendar changes it."""

    def __init__(self, value, on_change):
        super().__init__(halign=START)
        self._on_change = on_change
        try:
            when = datetime.fromisoformat(value)
        except ValueError:
            when = datetime.now() + timedelta(days=1)
        self._calendar = Gtk.Calendar()
        self._calendar.select_day(GLib.DateTime.new_local(when.year, when.month, when.day, 0, 0, 0))
        self._hour = Gtk.SpinButton.new_with_range(0, 23, 1)
        self._minute = Gtk.SpinButton.new_with_range(0, 59, 1)
        self._hour.set_value(when.hour)
        self._minute.set_value(when.minute)
        time = row(self._hour, text(":"), self._minute, halign=CENTER)
        self.set_popover(Gtk.Popover(child=column(self._calendar, time, spacing=12)))
        self._update_label()
        self._calendar.connect("day-selected", lambda _calendar: self.publish())
        for field in (self._hour, self._minute):
            field.connect("value-changed", lambda _field: self.publish())

    def _value(self):
        day = self._calendar.get_date()
        return datetime(
            day.get_year(), day.get_month(), day.get_day_of_month(),
            self._hour.get_value_as_int(), self._minute.get_value_as_int(),
        )

    def _update_label(self):
        self.set_label(self._value().strftime("%Y-%m-%d  %H:%M"))

    def publish(self):
        self._update_label()
        self._on_change(self._value().strftime("%Y-%m-%dT%H:%M"))


def file_drop_target(model, on_hover):
    """Accepts files dropped anywhere on the window."""
    target = Gtk.DropTarget.new(Gdk.FileList, Gdk.DragAction.COPY)

    def dropped(_target, value, _x, _y):
        on_hover(False)
        paths = [file.get_path() for file in value.get_files() if file.get_path()]
        model.add_files(paths)
        return bool(paths)

    def entered(_target, _x, _y):
        on_hover(not model.uploading)
        return Gdk.DragAction.COPY

    target.connect("drop", dropped)
    target.connect("enter", entered)
    target.connect("leave", lambda _target: on_hover(False))
    return target
