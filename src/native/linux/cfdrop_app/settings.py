""""Account & Settings": sign-in, Cloudflare resources, and appearance."""

from gi.repository import Gtk

from .core import spawn
from .theme import LABELS, PREFERENCES
from .widgets import (
    END, START, badge, button, card, column, entry, field, mark_invalid, page_header, progress_steps,
    replace_children, row, segmented, select, spacer, text, wrap,
)

# (setting, label, placeholder), in the order of the two columns.
LEFT_FIELDS = (
    ("accountId", "settings.accountIdLabel", None),
    ("apiToken", "settings.apiTokenLabel", "settings.apiTokenPlaceholder"),
    ("workerName", "field.worker.label", "field.worker.placeholder"),
    ("customDomain", "settings.customDomainLabel", "settings.customDomainPlaceholder"),
)
RIGHT_FIELDS = (
    ("r2BucketName", "settings.r2BucketLabel", None),
    ("kvNamespaceTitle", "settings.kvTitleLabel", None),
    ("storageMode", "settings.storageModeLabel", None),
    ("siteTitle", "settings.siteTitleLabel", None),
)


class SettingsView(Gtk.Box):
    def __init__(self, model, theme):
        super().__init__(orientation=Gtk.Orientation.VERTICAL, spacing=16)
        self._model = model
        self._theme = theme
        self._draft = {}
        self._entries = {}
        self._errors = {}
        self._loaded = None
        self._busy = None
        self._diagnostics = None
        self._auth = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
        self._buttons = Gtk.Box()
        self._rotate = Gtk.CheckButton(label=model.t("settings.rotateSecretLabel"))
        self._results = column(spacing=20)
        self.append(page_header(model.t("settings.title"), model.t("settings.subtitle")))
        self.append(self._auth)
        self.append(self._resources())
        self.append(self._appearance())
        model.listen("config", self._refresh)
        model.listen("progress", self._refresh_results)
        self._refresh()

    def _refresh(self):
        self._load_config()
        replace_children(self._auth, [self._authentication()])
        self._refresh_buttons()
        self._refresh_results()

    # Authentication

    def _authentication(self):
        model = self._model
        t, config = model.t, model.config
        connected = config["authMode"] != "none"
        if not connected:
            status = badge(t("auth.notConnected"), "warning", dot=True)
        elif config["authMode"] == "oauth":
            status = badge(config.get("userEmail") or t("auth.connectedOAuth"), "success", dot=True)
        else:
            status = badge(f"{t('auth.connectedToken')} ({config.get('maskedToken') or ''})", "success", dot=True)

        idle = not model.auth_busy
        sign_out = None
        if connected:
            sign_out = button(t("auth.signOut"), model.sign_out, css="danger", sensitive=idle)
        account = None
        if model.accounts:
            menu = select(
                [(item["id"], f"{item['name']} ({item['id'][:8]}\u2026)") for item in model.accounts],
                config["accountId"], lambda value: spawn(model.save_settings(accountId=value)),
            )
            account = field(t("auth.accountLabel"), menu)
            account.set_halign(START)
        return card(
            text(t("settings.oauthSectionDesc"), "hint", wrap=True),
            wrap(
                button(t("auth.signInOAuth"), model.sign_in, css="primary", busy=not idle),
                button(t("auth.signInDevice"), model.start_device_sign_in, sensitive=idle),
                sign_out,
            ),
            account, title=t("settings.authSection"), actions=status,
        )

    # Resources

    def _resources(self):
        columns = [column(*map(self._field, fields), spacing=16) for fields in (LEFT_FIELDS, RIGHT_FIELDS)]
        return card(
            row(*columns, spacing=16, homogeneous=True),
            wrap(self._buttons, self._rotate, row_spacing=12),
            self._results,
            title=self._model.t("settings.resourcesSection"),
        )

    def _field(self, description):
        name, label, placeholder = description
        t = self._model.t
        if name == "storageMode":
            options = [
                ("auto", t("settings.storageAuto")), ("r2", t("settings.storageR2")), ("kv", t("settings.storageKv")),
            ]
            self._storage_values = [value for value, _ in options]
            self._storage = select(options, None, lambda value: self._edit("storageMode", value))
            return field(t(label), self._storage)
        widget = entry(
            "", lambda value: self._edit(name, value), t(placeholder) if placeholder else "",
            mono=name != "siteTitle", secret=name == "apiToken",
        )
        error = text("", "error", wrap=True, visible=False)
        self._entries[name] = (widget, error)
        return field(t(label), widget, error)

    def _load_config(self):
        """Fills the form when the saved settings have changed."""
        config = self._model.config
        names = [name for name, *_ in LEFT_FIELDS + RIGHT_FIELDS if name != "apiToken"]
        saved = {name: config.get(name) or "" for name in names}
        if saved == self._loaded:
            return
        self._loaded = saved
        self._draft = dict(saved)
        for name, (widget, _error) in self._entries.items():
            widget.set_text(saved.get(name, ""))
        self._storage.set_selected(self._storage_values.index(saved["storageMode"]))

    def _update(self):
        update = {name: value.strip() if name == "apiToken" else value for name, value in self._draft.items()}
        if not update.get("apiToken"):
            update.pop("apiToken", None)  # Blank keeps the saved token.
        return update

    def _edit(self, name, value):
        self._draft[name] = value

        async def validate():
            errors = await self._model.validate_settings(self._update())
            if errors is None:
                return
            self._errors = errors
            for key, (widget, error) in self._entries.items():
                mark_invalid(widget, key in errors)
                error.set_visible(key in errors)
                error.set_label(self._model.t(errors[key]) if key in errors else "")
            self._refresh_buttons()

        spawn(validate())

    def _refresh_buttons(self):
        t = self._model.t
        connected = self._model.signed_in
        idle = self._busy is None
        replace_children(self._buttons, [wrap(
            button(t("settings.saveButton"), lambda: self._run("save", self._save()), css="primary",
                   busy=self._busy == "save", sensitive=idle and not self._errors),
            button(t("settings.testConnection"), lambda: self._run("test", self._test()),
                   busy=self._busy == "test", sensitive=idle and connected),
            button(t("settings.deployGateway"), lambda: self._run("deploy", self._deploy()),
                   busy=self._busy == "deploy", sensitive=idle and connected),
        )])
        self._rotate.set_sensitive(idle and connected)

    def _run(self, action, work):
        async def run():
            self._busy = action
            self._refresh_buttons()
            await work
            self._busy = None
            self._refresh_buttons()
            self._refresh_results()

        spawn(run())

    async def _save(self):
        if await self._model.save_settings(**self._update()):
            self._entries["apiToken"][0].set_text("")
            self._model.toast(self._model.t("settings.savedToast"), "success")

    async def _test(self):
        self._diagnostics = None
        self._refresh_results()
        self._diagnostics = await self._model.test_connection()

    async def _deploy(self):
        if await self._model.deploy_worker(self._draft["workerName"], self._rotate.get_active()):
            self._rotate.set_active(False)

    def _refresh_results(self):
        model = self._model
        tiles = self._tiles(self._diagnostics) if self._diagnostics else None
        steps = progress_steps(model, model.deploy_steps) if model.deploy_steps else None
        replace_children(self._results, [tiles, steps])
        self._results.set_visible(bool(tiles or steps))

    def _tiles(self, result):
        t, config = self._model.t, self._model.config
        workers, kv, r2 = result["workers"], result["kv"], result["r2"]
        subdomain = workers.get("subdomain")
        return row(
            self._tile("settings.diagWorkers", workers, t("settings.diagOk"),
                       f"{subdomain}.workers.dev" if subdomain else t("settings.diagOk")),
            self._tile("settings.diagKv", kv, t("settings.diagCount", count=kv.get("count") or 0),
                       config["kvNamespaceTitle"]),
            self._tile("settings.diagR2", r2, t("settings.diagCount", count=r2.get("count") or 0),
                       config["r2BucketName"]),
            spacing=12, homogeneous=True,
        )

    def _tile(self, title, service, status, detail):
        t = self._model.t
        fallback = bool(service.get("notEnabled"))
        if service["ok"]:
            state = badge(status, "success")
        elif fallback:
            state = badge(t("settings.diagFallback"), "warning")
        else:
            state = badge(t("settings.diagError"), "danger")
        if fallback and service.get("dashboardUrl"):
            info = button(
                t("settings.enableR2Link"), lambda: self._model.open_link(service["dashboardUrl"]),
                icon="external-link", icon_size=13, css="ghost small",
            )
        else:
            info = text(detail if service["ok"] else service.get("error") or "", "mono muted", wrap=True, selectable=True)
        return column(row(text(t(title), "strong"), spacer(), state), info, spacing=6, css="row")

    # Appearance

    def _appearance(self):
        model = self._model
        t = model.t
        theme = segmented(
            t("settings.themeLabel"), [(value, t(LABELS[value])) for value in PREFERENCES],
            self._theme.preference, self._select_theme,
        )
        language = select(
            [(item["code"], f"{item['name']} ({item['code']})") for item in model.info["locales"]],
            model.config["language"], model.set_language,
        )
        self._theme_buttons = theme
        choice = field(t("settings.languageLabel"), language)
        choice.set_halign(END)
        choice.set_size_request(240, -1)
        return card(
            row(field(t("settings.themeLabel"), theme), spacer(), choice, spacing=16),
            title=t("settings.appearanceSection"),
        )

    def _select_theme(self, preference):
        if preference != self._theme.preference:
            self._theme.select(preference)
            self._model.publish("theme")

    def show_theme(self):
        """Follows a change made with the button in the top bar."""
        index = PREFERENCES.index(self._theme.preference)
        child = self._theme_buttons.get_first_child()
        for _ in range(index):
            child = child.get_next_sibling()
        child.set_active(True)
