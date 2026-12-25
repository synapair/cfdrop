"""Runs the real app against the real core, in a throwaway configuration:

    xvfb-run python3 src/native/linux/tests/test_app.py

Needs GTK 4.14 and Node.js. With CFDROP_SNAPSHOTS=<folder> every screen is also saved as a PNG.
"""

import os
import sys
import tempfile
import traceback
from pathlib import Path

NATIVE = Path(__file__).resolve().parents[2]
WORK = Path(tempfile.mkdtemp(prefix="cfdrop-test-"))
HOST = WORK / "cfdrop-host"
HOST.write_text(f'#!/bin/sh\nexec node "{NATIVE}/host/index.ts"\n')
HOST.chmod(0o755)
os.environ.update(CFDROP_HOST=str(HOST), XDG_CONFIG_HOME=str(WORK / "config"), HOME=str(WORK))
os.environ.pop("CFDROP_LAUNCHER", None)
# A virtual display has no accessibility bus, which GTK would report as a warning.
os.environ.setdefault("GTK_A11Y", "none")
os.chdir(WORK)
sys.path.insert(0, str(NATIVE / "linux"))

from cfdrop_app import app as app_module  # noqa: E402
from cfdrop_app.core import HostError, sleep, spawn  # noqa: E402
from gi.repository import Gio, GLib, Graphene, Gtk  # noqa: E402

SNAPSHOTS = os.environ.get("CFDROP_SNAPSHOTS")
result = 1


async def snapshot(window, name):
    await sleep(0.5)
    if not SNAPSHOTS:
        return
    paintable = Gtk.WidgetPaintable.new(window)
    width, height = window.get_width(), window.get_height()
    canvas = Gtk.Snapshot()
    paintable.snapshot(canvas, width, height)
    area = Graphene.Rect().init(0, 0, width, height)
    texture = window.get_native().get_renderer().render_texture(canvas.to_node(), area)
    texture.save_to_png(str(Path(SNAPSHOTS) / f"{name}.png"))


async def check(app):
    model = app.model
    await model.ready()
    assert not model.boot_error, model.boot_error
    window = app._main
    assert window.get_mapped()

    for theme in ("light", "dark"):
        app._theme.select(theme)
        for tab in ("upload", "history", "settings"):
            model.set_tab(tab)
            await snapshot(window, f"{tab}-{theme}")
    app._theme.select("light")

    (WORK / "a b.txt").write_text("hello")
    (WORK / "empty.txt").touch()
    model.add_files(["a b.txt", "empty.txt"], opened_from_os=True, cwd=str(WORK))
    await sleep(0.8)
    assert [file["fileName"] for file in model.files] == ["a b.txt", "empty.txt"]
    assert model.tab == "upload" and model.open_with_count == 2

    model.set_form(slugMode="custom", customSlug="bad slug", expirationPreset="custom", passwordEnabled=True)
    await sleep(0.5)
    assert model.form_info["slugInvalid"] and model.form["customExpiresLocal"]
    await snapshot(window, "upload-files")

    errors = await model.validate_settings({"workerName": "Bad Name"})
    assert "workerName" in errors

    model.set_language("ja")
    await sleep(1)
    assert model.config["language"] == "ja"
    model.set_tab("history")
    await snapshot(window, "history-ja")
    model.set_tab("upload")
    # In steps, like dragging the edge: the form changes to one column on the way.
    for width in (1000, 800):
        window.set_default_size(width, 700)
        await sleep(0.5)
    assert window._width < 850, f"The window stays {window._width} px wide"
    assert not window._wide and window._top_bar_widths[window._top_bar_style] <= window._width
    await snapshot(window, "upload-narrow-ja")
    window.set_default_size(1500, 780)
    await sleep(0.5)
    assert window._wide and window._top_bar_style == 0

    window.confirm("Title", "Message", "Delete", model.clear_history)
    await snapshot(window, "dialog")
    window.close_dialog()

    app._show_share()
    model.share(["a b.txt"], str(WORK))
    await sleep(1)
    assert model.share_jobs[0]["errorCode"] == "notSignedIn" and not model.share_busy
    await snapshot(app._share, "share")

    # The helper is started again after it stopped.
    model.host._process.force_exit()
    await sleep(0.5)
    assert (await model.host.call("getConfig"))["language"] == "ja"
    try:
        await model.host.call("missing")
    except HostError:
        return
    raise AssertionError("An unknown method must fail.")


def main():
    # GTK reports mistakes in widgets and CSS as warnings; they count as failures here.
    warnings = []

    def log(level, fields, _count, _data):
        if level & (GLib.LogLevelFlags.LEVEL_DEBUG | GLib.LogLevelFlags.LEVEL_INFO):
            return GLib.LogWriterOutput.HANDLED
        message = GLib.log_writer_format_fields(level, fields, False)
        print(message, file=sys.stderr)
        if level & (GLib.LogLevelFlags.LEVEL_CRITICAL | GLib.LogLevelFlags.LEVEL_WARNING) and "Gtk" in message:
            warnings.append(message)
        return GLib.LogWriterOutput.HANDLED

    GLib.log_set_writer_func(log, None)
    app = app_module.App()
    app.set_flags(app.get_flags() | Gio.ApplicationFlags.NON_UNIQUE)

    async def run():
        global result
        try:
            await check(app)
            assert not warnings, "GTK warnings:\n" + "\n".join(warnings)
            result = 0
            print("ok")
        except Exception:
            traceback.print_exc()
            if os.environ.get("GITHUB_ACTIONS"):
                # Shown on the run's summary page.
                print("::error::" + traceback.format_exc().replace("%", "%25").replace("\n", "%0A"))
        app.quit()

    def start(_app):
        GLib.timeout_add(1000, lambda: spawn(run()) and False)

    def give_up():
        print("Timed out", file=sys.stderr)
        app.quit()

    app.connect_after("startup", start)
    GLib.timeout_add_seconds(60, give_up)
    app.run(["cfdrop-app"])
    return result


sys.exit(main())
