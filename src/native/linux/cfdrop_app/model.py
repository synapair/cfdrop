"""The state of the app and everything it asks cfdrop-host to do. The views read this model,
call its methods, and redraw when a topic they listen to is published."""

from pathlib import Path
from tempfile import mkdtemp
from urllib.parse import urlsplit
from uuid import uuid4

from gi.repository import Gdk, GLib, Gtk

from .core import HostClient, HostError, Pending, sleep, spawn

EMPTY_HISTORY = {
    "items": [], "total": 0, "recentCount": 0,
    "metrics": {"files": 0, "volumeLabel": "", "protected": 0, "tracked": 0},
}


class Model:
    def __init__(self):
        self.host = HostClient(self._handle)
        self._listeners = {}
        self._ready = None

        self.info = None
        self.boot_error = None
        self.config = None
        self.messages = {}
        self.tab = "upload"

        self.auth_busy = False
        self.accounts = []
        self.device_session = None
        self.workers = []
        self.subdomain = None
        self.loading_workers = False

        self.files = []
        self.open_with_count = 0
        self.form = None
        self.form_info = None
        self.uploading = False
        self.upload_steps = []
        self.upload_error = None
        self.upload_results = []

        self.history = EMPTY_HISTORY
        self.history_loading = False
        self.history_source = "recent"
        self.history_filter = "all"
        self.history_query = ""

        self.deploy_steps = []
        self.share_jobs = []
        self.share_busy = False

        self._describe_id = self._history_id = self._validate_id = 0
        self._upload_task = self._deploy_task = ""

    # Topics

    def listen(self, topics, callback):
        for topic in topics.split():
            self._listeners.setdefault(topic, []).append(callback)

    def forget(self, owner):
        """Removes the listeners that are methods of `owner` (a closed window or replaced view)."""
        for topic, callbacks in self._listeners.items():
            self._listeners[topic] = [
                callback for callback in callbacks if getattr(callback, "__self__", None) is not owner
            ]

    def publish(self, topics, *values):
        for topic in topics.split():
            for callback in list(self._listeners.get(topic, [])):
                callback(*values)

    # Text

    def t(self, key, **values):
        message = self.messages.get(key, key)
        for name, value in values.items():
            message = message.replace("{" + name + "}", str(value))
        return message

    @property
    def signed_in(self):
        return bool(self.config and self.config["hasCredentials"])

    # Startup

    def ready(self):
        """Loads the configuration and texts once; every caller waits for the same load."""
        if self._ready is None:
            self._ready = _Shared()
            spawn(self._boot())
        return self._ready.wait()

    async def _boot(self):
        try:
            self.info = await self.host.call("initialize")
            self.messages = self.info["messages"]
            self.host.stopped_message = self.t("app.hostStopped")
            self.form = await self.host.call("newUploadForm")
            self._set_config(self.info["config"])
            self.reload_history()
        except HostError as error:
            self.boot_error = str(error)
        self.publish("language")
        self._ready.done()

    def _set_config(self, config):
        previous, self.config = self.config, config
        if not self.workers or previous["workerName"] != config["workerName"]:
            self.workers = [{"name": config["workerName"], "isConfiguredDefault": True}]
            if not self.form["customWorkerMode"]:
                self.form["workerName"] = config["workerName"]
        self.describe_form()
        self.publish("config workers")
        # Signed out, these calls can only fail.
        if config["hasCredentials"] and (
            not (previous and previous["hasCredentials"]) or previous["accountId"] != config["accountId"]
        ):
            self.refresh_workers()
            spawn(self._load_accounts())

    async def _load_accounts(self):
        try:
            self.accounts = await self.host.call("listAccounts")
        except HostError:
            self.accounts = []
        self.publish("config")

    # Messages and system

    def toast(self, message, kind="info", seconds=3.6):
        self.publish("toast", message, kind, seconds)

    def report(self, error, seconds=5):
        self.toast(str(error), "error", seconds)

    def copy(self, content, silent=False):
        Gdk.Display.get_default().get_clipboard().set(content)
        if not silent:
            self.toast(self.t("common.copied"), "success")

    def open_link(self, address):
        """Only web links may be opened; this keeps file and custom schemes out."""
        if address and urlsplit(address).scheme in ("https", "http"):
            Gtk.UriLauncher.new(address).launch(None, None, None)

    def _handle(self, event, data):
        if event == "progress":
            for task, steps in ((self._upload_task, self.upload_steps), (self._deploy_task, self.deploy_steps)):
                if data["taskId"] == task:
                    # Steps can repeat; keep each once, at its latest position.
                    if data["step"] in steps:
                        steps.remove(data["step"])
                    steps.append(data["step"])
            self.publish("progress")
        elif event == "openUrl":
            self.open_link(data["url"])
        elif event == "shareJobs":
            self.share_jobs, self.share_busy = data["jobs"], data["busy"]
            self.publish("share")
            if not self.share_busy:
                self.reload_history()
                self.publish("share-idle")
        elif event == "shareFinished":
            if data["clipboardText"]:
                self.copy(data["clipboardText"], silent=True)
            self.publish("share-finished", data)

    def set_tab(self, tab):
        if tab != self.tab:
            self.tab = tab
            self.publish("tab")

    # Sign-in

    def _run_auth(self, work):
        if self.auth_busy:
            return

        async def run():
            self.auth_busy = True
            self.publish("config")
            try:
                await work()
            except HostError as error:
                self.report(error)
            finally:
                self.auth_busy = False
                self.publish("config")

        spawn(run())

    def sign_in(self):
        async def work():
            self.toast(self.t("auth.signingIn"), seconds=4)
            self._finish_sign_in(await self.host.call("loginWithBrowser"))

        self._run_auth(work)

    def _finish_sign_in(self, result):
        self._set_config(result["config"])
        self.accounts = result.get("accounts") or []
        self.toast(self.t("auth.signedInToast"), "success")
        self.publish("config signed-in")

    def start_device_sign_in(self):
        async def work():
            self.device_session = await self.host.call("startDeviceFlow")
            self.publish("dialog")
            spawn(self._poll_device(self.device_session))

        self._run_auth(work)

    async def _poll_device(self, session):
        while True:
            await sleep(max(1.5, session["interval"]))
            if self.device_session is not session:
                return
            try:
                status = await self.host.call("pollDeviceFlow", sessionId=session["sessionId"])
            except HostError as error:
                status = {"status": "error", "error": str(error)}
            if self.device_session is not session:
                return
            if status["status"] == "pending":
                continue
            self.device_session = None
            self.publish("dialog")
            if status["status"] == "completed":
                self._finish_sign_in(status)
            elif status["status"] == "error":
                self.toast(status.get("error") or self.t("auth.deviceFailed"), "error", 5)
            return

    def cancel_device_sign_in(self):
        session, self.device_session = self.device_session, None
        self.publish("dialog")
        if session:
            self.host.call("cancelDeviceFlow", sessionId=session["sessionId"])

    def sign_out(self):
        async def work():
            self._set_config(await self.host.call("logout"))
            self.accounts = []
            self.toast(self.t("auth.signedOutToast"))
            self.reload_history()

        self._run_auth(work)

    # Settings

    async def save_settings(self, **update):
        try:
            self._set_config(await self.host.call("updateSettings", **update))
            return True
        except HostError as error:
            self.report(error)
            return False

    def set_language(self, code):
        async def work():
            try:
                self.messages = await self.host.call("getMessages", language=code)
                self.host.stopped_message = self.t("app.hostStopped")
                self._set_config(await self.host.call("updateSettings", language=code))
                self.publish("language")
                self.reload_history()
            except HostError as error:
                self.report(error)

        if code != self.config["language"]:
            spawn(work())

    async def validate_settings(self, update):
        """Returns the errors by field, or None if a newer check has started since."""
        self._validate_id += 1
        current = self._validate_id
        try:
            errors = await self.host.call("validateSettings", **update)
        except HostError:
            errors = {}
        return errors if current == self._validate_id else None

    async def test_connection(self):
        try:
            return await self.host.call("verifyConnection")
        except HostError as error:
            self.report(error)
            return None

    async def deploy_worker(self, name, rotate_secret):
        self._deploy_task = str(uuid4())
        self.deploy_steps = []
        try:
            result = await self.host.call(
                "deployWorker", taskId=self._deploy_task, workerName=name, rotateAuthSecret=rotate_secret
            )
            self.toast(self.t("settings.deploySuccess", url=result["workerBaseUrl"]), "success", 4.5)
            return True
        except HostError as error:
            self.report(error)
            return False
        finally:
            self.deploy_steps = []
            self.publish("progress")

    def refresh_workers(self):
        async def work():
            self.loading_workers = True
            self.publish("workers")
            try:
                found = await self.host.call("listWorkers")
                self.workers, self.subdomain = found["workers"], found.get("subdomain")
                self.describe_form()
            except HostError:
                pass  # Offline: keep the configured worker in the list.
            self.loading_workers = False
            self.publish("workers")

        spawn(work())

    # Upload

    def add_files(self, paths, opened_from_os=False, cwd=None):
        async def work():
            await self.ready()
            try:
                files = await self.host.call(
                    "stageFiles", paths=paths, openedFromOs=opened_from_os, **({"cwd": cwd} if cwd else {})
                )
            except HostError as error:
                self.report(error)
                return
            known = {file["path"] for file in self.files}
            new = [file for file in files if file["path"] not in known]
            self.upload_results, self.upload_error = [], None
            if opened_from_os:
                self.files = new + self.files
                self.open_with_count += len(files)
            else:
                self.files = self.files + new
            self.publish("files")

        if paths and not self.uploading:
            self.set_tab("upload")
            spawn(work())

    def paste(self):
        """Adds the files or image on the clipboard. Returns False when it holds neither."""
        clipboard = Gdk.Display.get_default().get_clipboard()
        formats = clipboard.get_formats()
        kind = next((kind for kind in (Gdk.FileList, Gdk.Texture) if formats.contain_gtype(kind)), None)
        if kind is None or self.uploading:
            return False

        def read(source, result):
            try:
                value = source.read_value_finish(result)
            except GLib.Error:
                return
            if kind is Gdk.FileList:
                paths = [file.get_path() for file in value.get_files() if file.get_path()]
            else:
                # The core uploads files from disk, so a pasted image becomes a temporary PNG.
                path = Path(mkdtemp(prefix="cfdrop-paste-")) / "image.png"
                paths = [str(path)] if value.save_to_png(str(path)) else []
            if paths:
                self.add_files(paths)
                self.toast(self.t("upload.pasteAdded", count=len(paths)), "success")

        clipboard.read_value_async(kind, GLib.PRIORITY_DEFAULT, None, read)
        return True

    def remove_file(self, file):
        self.files = [other for other in self.files if other["id"] != file["id"]]
        if not self.files:
            self.open_with_count = 0
        self.publish("files")

    def clear_files(self):
        self.files, self.open_with_count = [], 0
        self.publish("files")

    def reset_upload(self):
        self.upload_results, self.upload_steps = [], []
        self.clear_files()

    def hide_open_with(self):
        self.open_with_count = 0
        self.publish("files")

    def set_form(self, **values):
        if any(self.form[name] != value for name, value in values.items()):
            self.form.update(values)
            self.publish("form")
            self.describe_form()

    def fill_form(self, name, method):
        """Sets a form field to a random value from the core."""

        async def work():
            try:
                self.set_form(**{name: await self.host.call(method)})
            except HostError as error:
                self.report(error)

        spawn(work())

    def describe_form(self):
        async def work():
            self._describe_id += 1
            current = self._describe_id
            discovery = {"workers": [worker["name"] for worker in self.workers]}
            if self.subdomain:
                discovery["subdomain"] = self.subdomain
            if self.config.get("customDomain"):
                discovery["customDomain"] = self.config["customDomain"]
            try:
                info = await self.host.call("describeUpload", form=self.form, discovery=discovery)
            except HostError:
                return
            if current == self._describe_id:
                self.form_info = info
                self.publish("form-info")

        spawn(work())

    def upload(self):
        if self.uploading or not self.signed_in or not self.files:
            return
        files = [{"path": file["path"], "fileName": file["fileName"]} for file in self.files]

        async def work():
            self._upload_task = str(uuid4())
            self.upload_error, self.upload_results, self.upload_steps = None, [], []
            self.uploading = True
            self.publish("files")
            try:
                batch = await self.host.call("upload", taskId=self._upload_task, files=files, form=dict(self.form))
                self.upload_results = batch["results"]
                self.upload_error = batch.get("error")
                if self.upload_error:
                    self.toast(self.upload_error, "error", 5)
                else:
                    self.open_with_count = 0
                    self.fill_form("autoSlugPreview", "randomSlug")
                    self.toast(self.t("upload.successTitle"), "success")
                if self.upload_results:
                    self.reload_history()
                    self.refresh_workers()
            except HostError as error:
                self.upload_error = str(error)
            self.uploading = False
            self.publish("files")

        spawn(work())

    # History

    def set_history(self, **values):
        changed = False
        for name, value in values.items():
            if getattr(self, f"history_{name}") != value:
                setattr(self, f"history_{name}", value)
                changed = True
        if changed:
            self.reload_history()

    def reload_history(self, refresh=False):
        async def work():
            self._history_id += 1
            current = self._history_id
            self.history_loading = self.history_source == "remote" and self.signed_in
            if self.history_loading:
                self.publish("history")
            try:
                page = await self.host.call(
                    "queryHistory", source=self.history_source, query=self.history_query,
                    filter=self.history_filter, refresh=refresh,
                )
            except HostError as error:
                page = None
                if current == self._history_id:
                    self.report(error, 3.6)
            if current != self._history_id:
                return
            self.history = page or self.history
            self.history_loading = False
            self.publish("history")

        spawn(work())

    async def clear_history(self):
        try:
            await self.host.call("clearHistory")
            self.toast(self.t("history.clearedToast"), "success")
        except HostError as error:
            self.report(error)
        self.reload_history()

    async def delete_file(self, slug):
        try:
            await self.host.call("deleteHostedFile", slug=slug)
        except HostError as error:
            self.report(error, 3.6)
            return False
        self.toast(self.t("history.deletedToast", slug=slug), "success")
        self.reload_history()
        return True

    async def load_stats(self, slug):
        try:
            return await self.host.call("getFileStats", slug=slug)
        except HostError as error:
            self.report(error, 3.6)
            return None

    # Quick share

    def share(self, paths, cwd):
        async def work():
            await self.ready()
            try:
                await self.host.call("share", paths=paths, cwd=cwd)
            except HostError as error:
                self.share_busy = False
                self.report(error)
                self.publish("share share-idle")

        self.share_busy = True
        spawn(work())


class _Shared:
    """One result that several callers can await."""

    def __init__(self):
        self._waiting = []
        self._done = False

    def wait(self):
        pending = Pending()
        if self._done:
            pending.resolve()
        else:
            self._waiting.append(pending)
        return pending

    def done(self):
        self._done = True
        for pending in self._waiting:
            pending.resolve()
