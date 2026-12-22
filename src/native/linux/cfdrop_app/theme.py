"""Colors, styles, and icons. The values come from `design.py`, which is generated from the
web UI's design tokens."""

import json
from pathlib import Path

from gi.repository import Gdk, Gio, GLib, Graphene, Gsk, Gtk

from . import design

PREFERENCES = ("system", "light", "dark")
ICONS = {"system": "monitor", "light": "sun", "dark": "moon"}
LABELS = {
    "system": "settings.themeSystem",
    "light": "settings.themeLight",
    "dark": "settings.themeDark",
}

TONES = {
    "neutral": ("@muted_foreground", "transparent", "@border"),
    "accent": ("@brand", "@brand_soft", "@brand_border"),
    "success": ("@success", "@success_soft", "@success_border"),
    "warning": ("@warning", "@warning_soft", "@warning_border"),
    "danger": ("@danger", "@danger_soft", "@danger_border"),
}
CATEGORIES = ("image", "video", "audio", "document", "archive", "code", "binary")

STYLES = """
window.cfdrop { background: @background; color: @foreground; font-size: 14px; }
.cfdrop label.muted, .cfdrop .muted { color: @muted_foreground; }
.cfdrop .hint { color: @faint_foreground; font-size: 12px; }
.cfdrop .error { color: @danger; font-size: 12px; font-weight: 500; }
.cfdrop .mono { font-family: monospace; font-size: 12px; }
.cfdrop .title { font-size: 30px; font-weight: 800; letter-spacing: -0.9px; }
.cfdrop .subtitle { font-size: 15px; color: @muted_foreground; }
.cfdrop .heading { font-size: 17px; font-weight: 700; letter-spacing: -0.3px; }
.cfdrop .section { font-size: 11.5px; font-weight: 700; letter-spacing: 1.4px; color: @faint_foreground; }
.cfdrop .field-label { font-size: 13px; font-weight: 600; }
.cfdrop .strong { font-size: 13.5px; font-weight: 600; }
.cfdrop .small { font-size: 12px; }
.cfdrop .brand { color: @brand; }
.cfdrop .dot { color: @success; }
.cfdrop .metric { font-size: 24px; font-weight: 800; letter-spacing: -0.7px; }
.cfdrop .total { font-size: 28px; font-weight: 800; }
.cfdrop .code { font-family: monospace; font-size: 28px; font-weight: 700; letter-spacing: 4.5px;
  padding: 16px; border-radius: 12px; background: @muted; border: 1px solid @border; }

.cfdrop .topbar { min-height: 52px; padding: 0 12px; border-bottom: 1px solid @border; }
.cfdrop .logo { color: #f47d20; }
.cfdrop separator { background: @border; min-height: 1px; }
.cfdrop scrolledwindow, .cfdrop viewport { background: transparent; border: none; }

.cfdrop .card { background: @surface; border: 1px solid @border; border-radius: 16px; padding: 24px; }
.cfdrop .row { border: 1px solid @border; border-radius: 12px; padding: 16px 18px; }
.cfdrop .row.compact { padding: 10px 12px; }
.cfdrop .row.hoverable:hover { border-color: @input; }
.cfdrop .share-row { padding: 12px 16px; border-bottom: 1px solid @border; }
.cfdrop .banner { border: 1px solid; border-radius: 12px; padding: 14px 16px; font-size: 13.5px; }
.cfdrop .banner label { color: @foreground; }
.cfdrop .banner label.muted { color: @muted_foreground; }
.cfdrop .badge { border: 1px solid; border-radius: 99px; padding: 0 10px; min-height: 20px;
  font-size: 12px; font-weight: 600; }
.cfdrop .badge.mono { font-family: monospace; font-size: 11px; }
.cfdrop .pill { background: @muted; border: 1px solid @border; border-radius: 99px;
  padding: 0 14px; min-height: 32px; color: @muted_foreground; }
.cfdrop .round { border: 1px solid @border; border-radius: 99px; background: @surface;
  min-width: 50px; min-height: 50px; }
.cfdrop .round.plain { background: @muted; color: @faint_foreground; }
.cfdrop .file-icon { border: 1px solid @border; border-radius: 10px; min-width: 36px; min-height: 36px; }
.cfdrop .key { font-size: 11px; font-weight: 600; border-radius: 5px; padding: 0 6px; min-height: 17px;
  color: @faint_foreground; background: @muted; border: 1px solid @border; }
.cfdrop button.primary:not(:disabled) .key { color: white; background: alpha(white, 0.15);
  border-color: alpha(white, 0.25); }

.cfdrop button { background: @surface; color: @foreground; border: 1px solid @input;
  border-radius: 10px; min-height: 38px; min-width: 0; padding: 0 16px; font-size: 14px;
  font-weight: 600; box-shadow: none; text-shadow: none; transition: 120ms ease-out; }
.cfdrop button:hover { background: @hover; border-color: @border_strong; }
.cfdrop button:disabled { opacity: 0.5; }
.cfdrop button.small, .cfdrop button.icon { min-height: 30px; border-radius: 8px; padding: 0 12px;
  font-size: 13px; }
.cfdrop button.icon { min-width: 30px; padding: 0; }
.cfdrop button.large { min-height: 46px; padding: 0 24px; font-size: 15px; }
.cfdrop button.primary { background: @primary; border-color: @primary; color: @primary_foreground; }
.cfdrop button.primary:hover { background: @primary_hover; border-color: @primary_hover; }
.cfdrop button.primary:disabled { background: @muted; border-color: @border; color: @faint_foreground;
  opacity: 1; }
.cfdrop button.ghost { background: transparent; border-color: transparent; color: @muted_foreground; }
.cfdrop button.ghost:hover { background: @hover; color: @foreground; }
.cfdrop button.danger { color: @danger; border-color: @danger_border; }
.cfdrop button.danger:hover { background: @danger; border-color: @danger; color: white; }
.cfdrop button.copied { color: @success; background: @success_soft; border-color: @success_border; }
.cfdrop button.link { background: transparent; border: none; padding: 0; min-height: 0;
  font-size: 12px; font-weight: 500; color: @muted_foreground; }
.cfdrop button.link:hover { color: @brand; text-decoration: underline; }
.cfdrop *:focus-visible { outline: 2px solid @brand; outline-offset: 2px; }

.cfdrop button.tab { min-height: 32px; border: none; border-radius: 99px; background: transparent;
  color: @muted_foreground; }
.cfdrop button.tab:hover, .cfdrop button.tab:checked { background: @hover; color: @foreground; }
.cfdrop .count { font-family: monospace; font-size: 11px; font-weight: 600; border-radius: 99px;
  min-width: 6px; min-height: 16px; padding: 0 6px; color: @muted_foreground; background: @surface;
  border: 1px solid @border; }
.cfdrop button.tab:checked .count { color: @brand; background: @brand_soft; border-color: @brand_border; }
.cfdrop windowcontrols button { min-height: 24px; min-width: 24px; padding: 0; border: none;
  border-radius: 99px; background: transparent; }
.cfdrop windowcontrols button:hover { background: @hover; }

.cfdrop .segments { background: @muted; border: 1px solid @border; border-radius: 10px; padding: 2px; }
.cfdrop .segments button { min-height: 26px; padding: 0 10px; font-size: 12.5px; border-radius: 8px;
  border: 1px solid transparent; background: transparent; color: @muted_foreground; }
.cfdrop .segments button:hover { color: @foreground; }
.cfdrop .segments button:checked { background: @surface; border-color: @input; color: @foreground; }

.cfdrop entry, .cfdrop dropdown > button, .cfdrop .readonly, .cfdrop spinbutton {
  background: @surface; color: @foreground; border: 1px solid @input; border-radius: 10px;
  min-height: 38px; padding: 0 12px; font-size: 14px; font-weight: 400; box-shadow: none; outline: none; }
.cfdrop entry:hover, .cfdrop dropdown > button:hover { border-color: @border_strong; }
.cfdrop entry:focus-within { border-color: @brand; box-shadow: 0 0 0 3px @brand_soft; outline: none; }
.cfdrop entry.invalid { border-color: @danger; }
.cfdrop entry.invalid:focus-within { box-shadow: 0 0 0 3px @danger_soft; }
.cfdrop entry.mono, .cfdrop dropdown.mono > button, .cfdrop .readonly { font-family: monospace;
  font-size: 13px; }
.cfdrop entry > text > placeholder { color: @faint_foreground; }
.cfdrop .readonly { background: @muted; }
.cfdrop dropdown.small > button { min-height: 30px; border-radius: 8px; padding: 0 10px;
  font-size: 13px; font-weight: 500; }
.cfdrop popover > contents { background: @surface; color: @foreground; border: 1px solid @border;
  border-radius: 12px; }
.cfdrop popover row:hover { background: @hover; }

.cfdrop switch { background: @surface; border: 1px solid @input; border-radius: 99px;
  min-width: 38px; min-height: 21px; padding: 2px; }
.cfdrop switch:checked { background: @primary; border-color: @primary; }
.cfdrop switch > slider { background: white; border: none; border-radius: 99px; min-width: 17px;
  min-height: 17px; box-shadow: 0 1px 2px alpha(black, 0.3); }
.cfdrop switch > image { opacity: 0; }

.cfdrop button.dropzone { padding: 44px 24px 36px; border-radius: 16px; background: @muted;
  border: 2px dashed @border_strong; font-weight: 400; }
.cfdrop button.dropzone:hover { background: @brand_soft; border-color: @brand; }
.cfdrop button.dropzone:hover .round { border-color: @brand_border; }
.cfdrop .fake-button { background: @surface; border: 1px solid @input; border-radius: 8px;
  padding: 0 12px; min-height: 30px; font-size: 13px; font-weight: 600; }

.cfdrop .scrim { background: @overlay; }
.cfdrop .dialog { background: @surface; border: 1px solid @border; border-radius: 18px; padding: 26px;
  box-shadow: 0 16px 48px alpha(black, 0.25); }
.cfdrop .drop-panel { background: @surface; border: 2px dashed @primary; border-radius: 18px;
  padding: 44px 28px; }
.cfdrop .toast { background: @surface; border: 1px solid @input; border-radius: 12px;
  padding: 8px 8px 8px 14px; font-size: 13px; box-shadow: 0 6px 24px alpha(black, 0.12); }
.cfdrop .toast.success { border-color: @success_border; }
.cfdrop .toast.warning { border-color: @warning_border; }
.cfdrop .toast.error { border-color: @danger_border; color: @foreground; }
.cfdrop .step { border-radius: 99px; min-width: 20px; min-height: 20px; }
.cfdrop .step.done { background: @success_soft; color: @success; }
.cfdrop .step.failed { background: @danger; color: white; }
.cfdrop .step.waiting { border: 2px solid @border_strong; min-width: 16px; min-height: 16px; }
.cfdrop levelbar trough { background: @hover; border: none; border-radius: 99px; padding: 0; min-height: 8px; }
.cfdrop levelbar block { min-height: 8px; border: none; border-radius: 99px; background: transparent; }
.cfdrop levelbar block.filled { background: @primary; }
.cfdrop .footer { background: @muted; border-top: 1px solid @border; padding: 0 16px; min-height: 55px; }
"""


def build_css(dark):
    tokens = design.DARK if dark else design.LIGHT
    # Tokens get a prefix, so they cannot clash with names of the desktop's own theme.
    lines = [f"@define-color cf_{name} {value};" for name, value in tokens.items()]
    styles = STYLES
    for tone, (text, fill, border) in TONES.items():
        styles += f".cfdrop .badge.{tone}, .cfdrop .banner.{tone} "
        styles += f"{{ color: {text}; background: {fill}; border-color: {border}; }}\n"
    for category in CATEGORIES:
        color = f"@cat_{category}"
        styles += f".cfdrop .file-icon.{category} {{ color: {color}; background: alpha({color}, 0.1); }}\n"
    # Longest names first: "border" is also the start of "border_strong".
    for name in sorted(tokens, key=len, reverse=True):
        styles = styles.replace(f"@{name}", f"@cf_{name}")
    return "\n".join(lines) + styles


class Theme:
    """Applies light or dark colors, following the desktop's setting unless one was chosen."""

    def __init__(self):
        self._provider = Gtk.CssProvider()
        Gtk.StyleContext.add_provider_for_display(
            Gdk.Display.get_default(), self._provider, Gtk.STYLE_PROVIDER_PRIORITY_USER
        )
        self._file = Path(GLib.get_user_config_dir()) / "cfdrop" / "desktop.json"
        self.preference = self._load()
        self._system_dark = False
        self._portal = None
        self._watch_system()
        self.apply()

    def _load(self):
        try:
            value = json.loads(self._file.read_text()).get("theme")
        except (OSError, ValueError, AttributeError):
            value = None
        return value if value in PREFERENCES else "system"

    def select(self, preference):
        self.preference = preference
        try:
            self._file.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            self._file.write_text(json.dumps({"theme": preference}))
        except OSError:
            pass  # The choice still applies until the app is closed.
        self.apply()

    def apply(self):
        dark = self._system_dark if self.preference == "system" else self.preference == "dark"
        Gtk.Settings.get_default().set_property("gtk-application-prefer-dark-theme", dark)
        self._provider.load_from_data(build_css(dark), -1)

    def _watch_system(self):
        """GTK itself does not report the desktop's dark mode; the settings portal does."""
        name = "org.freedesktop.portal.Desktop"
        interface = "org.freedesktop.portal.Settings"
        key = ("org.freedesktop.appearance", "color-scheme")
        try:
            self._portal = Gio.DBusProxy.new_for_bus_sync(
                Gio.BusType.SESSION, Gio.DBusProxyFlags.NONE, None, name,
                "/org/freedesktop/portal/desktop", interface, None,
            )
            reply = self._portal.call_sync(
                "Read", GLib.Variant("(ss)", key), Gio.DBusCallFlags.NONE, 1000, None
            )
            self._system_dark = reply.unpack()[0] == 1
        except GLib.Error:
            return  # No portal on this desktop: stay light.

        def changed(_proxy, _sender, signal, parameters):
            if signal != "SettingChanged":
                return
            namespace, setting, value = parameters.unpack()
            if (namespace, setting) == key:
                self._system_dark = value == 1
                self.apply()

        self._portal.connect("g-signal", changed)


class Icon(Gtk.Widget):
    """An icon from the shared set, drawn in the current text color."""

    __gtype_name__ = "CFDropIcon"

    def __init__(self, name, size=16, css_class=None):
        super().__init__(
            halign=Gtk.Align.CENTER, valign=Gtk.Align.CENTER, accessible_role=Gtk.AccessibleRole.PRESENTATION
        )
        path, self._box, self._stroke = design.ICONS[name]
        self._path = Gsk.Path.parse(path)
        self._size = size
        if css_class:
            self.add_css_class(css_class)

    def do_measure(self, _orientation, _for_size):
        return self._size, self._size, -1, -1

    def do_snapshot(self, snapshot):
        scale = self._size / self._box
        snapshot.save()
        snapshot.translate(
            Graphene.Point().init(
                (self.get_width() - self._size) / 2, (self.get_height() - self._size) / 2
            )
        )
        snapshot.scale(scale, scale)
        if self._stroke:
            stroke = Gsk.Stroke.new(self._stroke)
            stroke.set_line_cap(Gsk.LineCap.ROUND)
            stroke.set_line_join(Gsk.LineJoin.ROUND)
            snapshot.append_stroke(self._path, stroke, self.get_color())
        else:
            snapshot.append_fill(self._path, Gsk.FillRule.EVEN_ODD, self.get_color())
        snapshot.restore()
