"""Starts the app, and receives files from the command line and the file manager menus."""

import os
import sys

import gi

gi.require_version("Gtk", "4.0")
gi.require_version("Gsk", "4.0")
gi.require_version("Gdk", "4.0")

from gi.repository import Gio, GLib, Gtk  # noqa: E402

from .core import spawn  # noqa: E402
from .model import Model  # noqa: E402
from .theme import Theme  # noqa: E402
from .window import MainWindow, ShareWindow  # noqa: E402

APP_ID = "dev.cfdrop.app"


class App(Gtk.Application):
    def __init__(self):
        # One instance per user: later launches send their arguments to the running app.
        super().__init__(application_id=APP_ID, flags=Gio.ApplicationFlags.HANDLES_COMMAND_LINE)
        self.model = Model()
        self._theme = None
        self._main = None
        self._share = None

    def do_startup(self):
        Gtk.Application.do_startup(self)
        self._theme = Theme()
        Gtk.Window.set_default_icon_name("cfdrop-app")
        action = Gio.SimpleAction.new("open-main", None)
        action.connect("activate", lambda *_: self.show_main())
        self.add_action(action)
        self.model.listen("language", self._sync_file_manager)
        self.model.listen("signed-in", self.show_main)
        self.model.listen("share-finished", self._notify)
        self.model.listen("share-idle", self._release_share)
        self._share_held = False

    def do_shutdown(self):
        self.model.host.stop()
        Gtk.Application.do_shutdown(self)

    def do_activate(self):
        self.show_main()

    def do_command_line(self, command_line):
        args = command_line.get_arguments()[1:]
        cwd = command_line.get_cwd() or os.getcwd()
        self.hold()  # Stay alive until a window is open.
        spawn(self._launch(args, cwd))
        return 0

    async def _launch(self, args, cwd):
        if not args:
            self.show_main()
        await self.model.ready()
        if args and not self.model.boot_error:
            request = await self.model.host.call("parseLaunchArgs", args=args)
            if request["share"]:
                self._show_share()
                if not self._share_held:
                    self._share_held = True
                    self.hold()  # Uploads continue when the share window is closed.
                self.model.share(request["share"], cwd)
            else:
                self.show_main()
                self.model.add_files(request["open"], opened_from_os=True, cwd=cwd)
        elif args:
            self.show_main()
        self.release()

    def _release_share(self):
        if self._share_held:
            self._share_held = False
            self.release()

    def show_main(self):
        if self._main is None:
            self._main = MainWindow(self, self.model, self._theme)
            self._main.connect("close-request", self._main_closed)
        self._main.present()

    def _main_closed(self, _window):
        self._main.forget_views()
        self.model.forget(self._main)
        self._main = None

    def _show_share(self):
        if self._share is None:
            self._share = ShareWindow(self, self.model, self.show_main)
            self._share.connect("close-request", self._share_closed)
        self._share.present()

    def _share_closed(self, _window):
        self.model.forget(self._share)
        self._share = None

    def _notify(self, result):
        notification = Gio.Notification.new(result["title"])
        notification.set_body(result["body"])
        notification.set_default_action("app.open-main")
        self.send_notification("share", notification)

    def _sync_file_manager(self):
        """Adds "Share with CF Drop" to Nautilus, Nemo, and Dolphin (installed app only)."""
        launcher = os.environ.get("CFDROP_LAUNCHER")
        if launcher and self.model.config:
            self.model.host.call("syncShellIntegration", executablePath=launcher)


def main(argv):
    GLib.set_prgname(APP_ID)
    GLib.set_application_name("CF Drop")
    if not Gtk.init_check():
        print("CF Drop needs a graphical desktop session.", file=sys.stderr)
        return 1
    return App().run(argv)
