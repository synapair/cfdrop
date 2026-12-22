"""Runs cfdrop-host, the helper process with CF Drop's shared core, and talks to it over
stdin/stdout: one JSON object per line (see src/native/host/protocol.ts, which documents every
method and the shape of the dictionaries used in this app).

Also holds the few lines needed to use `await` on top of the GTK main loop:

    async def load():
        config = await host.call("getConfig")

    spawn(load())
"""

import json
import os
from pathlib import Path

from gi.repository import Gio, GLib


class HostError(Exception):
    """An error message from the core, ready to be shown."""


class Pending:
    """A result that arrives later. Settles once; further results are ignored."""

    def __init__(self):
        self._outcome = None
        self._callback = None

    def resolve(self, value=None):
        self._settle(value, None)

    def reject(self, error):
        self._settle(None, error)

    def _settle(self, value, error):
        if self._outcome is None:
            self._outcome = (value, error)
            if self._callback:
                self._callback(value, error)

    def then(self, callback):
        self._callback = callback
        if self._outcome is not None:
            callback(*self._outcome)

    def __await__(self):
        return (yield self)


def spawn(coroutine):
    """Runs a coroutine that awaits `Pending` objects on the GTK main loop."""

    def advance(value, error):
        try:
            waiting = coroutine.throw(error) if error else coroutine.send(value)
        except StopIteration:
            return
        waiting.then(advance)

    advance(None, None)


def sleep(seconds):
    pending = Pending()

    def done():
        pending.resolve()
        return GLib.SOURCE_REMOVE

    GLib.timeout_add(int(seconds * 1000), done)
    return pending


def host_path():
    """`CFDROP_HOST` overrides the installed helper during development."""
    return os.environ.get("CFDROP_HOST") or str(Path(__file__).resolve().parent.parent / "cfdrop-host")


class HostClient:
    def __init__(self, on_event):
        self._on_event = on_event
        self._process = None
        self._input = None
        self._pending = {}
        self._next_id = 1
        # Shown when the helper stops in the middle of a call.
        self.stopped_message = "CF Drop's helper process stopped. Please try again."

    def call(self, method, **params):
        pending = Pending()
        request_id = self._next_id
        self._next_id += 1
        line = json.dumps({"id": request_id, "method": method, "params": params}) + "\n"
        try:
            # Starts the helper on first use, and again if it stopped.
            if self._process is None:
                self._start()
            self._pending[request_id] = pending
            self._input.write_all(line.encode(), None)
        except GLib.Error:
            self._pending.pop(request_id, None)
            pending.reject(HostError(self.stopped_message))
        return pending

    def stop(self):
        """Closing stdin makes the helper exit."""
        if self._input:
            try:
                self._input.close(None)
            except GLib.Error:
                pass

    def _start(self):
        flags = Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE
        process = Gio.Subprocess.new([host_path()], flags)
        self._process = process
        self._input = process.get_stdin_pipe()
        self._read(process, Gio.DataInputStream.new(process.get_stdout_pipe()))

    def _read(self, process, stream):
        def received(source, result):
            try:
                line, _length = source.read_line_finish_utf8(result)
            except GLib.Error:
                line = None
            if line is None:
                self._stopped(process)
                return
            self._read(process, stream)
            self._receive(line)

        stream.read_line_async(GLib.PRIORITY_DEFAULT, None, received)

    def _stopped(self, process):
        if process is not self._process:
            return
        self._process = self._input = None
        waiting, self._pending = self._pending, {}
        for pending in waiting.values():
            pending.reject(HostError(self.stopped_message))

    def _receive(self, line):
        try:
            message = json.loads(line)
        except ValueError:
            return
        if "event" in message:
            self._on_event(message["event"], message.get("data"))
            return
        pending = self._pending.pop(message.get("id"), None)
        if pending is None:
            return
        if message.get("ok"):
            pending.resolve(message.get("data"))
        else:
            pending.reject(HostError(message.get("error") or self.stopped_message))
