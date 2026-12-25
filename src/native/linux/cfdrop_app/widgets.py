"""The building blocks of every screen: the GTK counterparts of src/ui/src/components/ui."""

from gi.repository import Gdk, GdkPixbuf, Gio, GLib, Gtk, Pango

from .core import sleep, spawn
from .theme import Icon

VERTICAL = Gtk.Orientation.VERTICAL
HORIZONTAL = Gtk.Orientation.HORIZONTAL
START, CENTER, END, FILL = Gtk.Align.START, Gtk.Align.CENTER, Gtk.Align.END, Gtk.Align.FILL

FILE_ICONS = {
    "image": "image",
    "video": "video",
    "audio": "audio",
    "document": "file-text",
    "archive": "archive",
    "code": "code",
    "binary": "file",
}


def box(orientation, spacing, *children, css="", **properties):
    widget = Gtk.Box(orientation=orientation, spacing=spacing, css_classes=css.split(), **properties)
    for child in children:
        if child is not None:
            widget.append(child)
    return widget


def row(*children, spacing=8, **properties):
    return box(HORIZONTAL, spacing, *children, **properties)


def column(*children, spacing=8, **properties):
    return box(VERTICAL, spacing, *children, **properties)


def text(content, css="", wrap=False, ellipsize=False, selectable=False, xalign=0, **properties):
    label = Gtk.Label(
        label=content, css_classes=css.split(), xalign=xalign, selectable=selectable, **properties
    )
    if wrap:
        label.set_wrap(True)
        label.set_wrap_mode(Pango.WrapMode.WORD_CHAR)
        label.set_natural_wrap_mode(Gtk.NaturalWrapMode.NONE)
        if xalign == 0.5:
            label.set_justify(Gtk.Justification.CENTER)
    if ellipsize:
        label.set_ellipsize(Pango.EllipsizeMode.MIDDLE)
        label.set_tooltip_text(content)
    return label


def spacer():
    return Gtk.Box(hexpand=True)


def name_widget(widget, name):
    """Sets the accessible name, for controls whose visible label is a separate widget."""
    widget.update_property([Gtk.AccessibleProperty.LABEL], [name])
    return widget


def replace_children(container, children):
    while child := container.get_first_child():
        container.remove(child)
    for child in children:
        if child is not None:
            container.append(child)


# Layout


class Clamp(Gtk.LayoutManager):
    """Centers one child and limits its width. Reports width changes, for responsive layouts."""

    __gtype_name__ = "CFDropClamp"

    def __init__(self, maximum, on_width=None, shrink=False):
        super().__init__()
        self._maximum = maximum
        self._shrink = shrink
        self._on_width = on_width
        self._width = -1

    def do_get_request_mode(self, _widget):
        return Gtk.SizeRequestMode.HEIGHT_FOR_WIDTH

    def do_measure(self, widget, orientation, for_size):
        child = widget.get_first_child()
        if child is None:
            return 0, 0, -1, -1
        if orientation == VERTICAL and for_size > self._maximum:
            for_size = self._maximum
        minimum, natural, _, _ = child.measure(orientation, for_size)
        if orientation == HORIZONTAL:
            natural = max(minimum, min(natural, self._maximum))
            if self._shrink:
                minimum = 0
        return minimum, natural, -1, -1

    def do_allocate(self, widget, width, height, _baseline):
        child = widget.get_first_child()
        if child is None:
            return
        area = Gdk.Rectangle()
        area.width = max(child.measure(HORIZONTAL, -1)[0], min(width, self._maximum))
        area.x = max(0, (width - area.width) // 2)
        area.height = height
        child.size_allocate(area, -1)
        if self._on_width and width != self._width:
            self._width = width
            # The tree must not change during layout.
            GLib.idle_add(lambda: self._on_width(width) and False)


class Wrap(Gtk.LayoutManager):
    """Lays children out in rows, wrapping like text."""

    __gtype_name__ = "CFDropWrap"

    def __init__(self, spacing=8, row_spacing=8):
        super().__init__()
        self._spacing = spacing
        self._row_spacing = row_spacing

    def do_get_request_mode(self, _widget):
        return Gtk.SizeRequestMode.HEIGHT_FOR_WIDTH

    def _rows(self, widget, width):
        rows, current, used = [], [], 0
        child = widget.get_first_child()
        while child:
            if child.should_layout():
                minimum, natural, _, _ = child.measure(HORIZONTAL, -1)
                if width >= 0:
                    natural = max(minimum, min(natural, width))
                height = child.measure(VERTICAL, natural)[1]
                if current and width >= 0 and used + self._spacing + natural > width:
                    rows.append(current)
                    current, used = [], 0
                used += natural + (self._spacing if current else 0)
                current.append((child, natural, height))
            child = child.get_next_sibling()
        if current:
            rows.append(current)
        return rows

    def do_measure(self, widget, orientation, for_size):
        if orientation == HORIZONTAL:
            sizes = [item for line in self._rows(widget, -1) for item in line]
            minimum = max((child.measure(HORIZONTAL, -1)[0] for child, _, _ in sizes), default=0)
            natural = sum(width for _, width, _ in sizes) + self._spacing * max(0, len(sizes) - 1)
            return minimum, max(minimum, natural), -1, -1
        rows = self._rows(widget, for_size)
        height = sum(max(item[2] for item in line) for line in rows)
        height += self._row_spacing * max(0, len(rows) - 1)
        return height, height, -1, -1

    def do_allocate(self, widget, width, _height, _baseline):
        y = 0
        for line in self._rows(widget, width):
            tallest = max(item[2] for item in line)
            x = 0
            for child, child_width, child_height in line:
                area = Gdk.Rectangle()
                area.x, area.y = x, y + (tallest - child_height) // 2
                area.width, area.height = child_width, child_height
                child.size_allocate(area, -1)
                x += child_width + self._spacing
            y += tallest + self._row_spacing


def clamp(child, maximum, on_width=None, shrink=False, **properties):
    """With `shrink` the child does not limit how narrow the window can get; `on_width` has to
    replace it with one that fits."""
    widget = Gtk.Box(**properties)
    widget.set_layout_manager(Clamp(maximum, on_width, shrink))
    widget.append(child)
    return widget


def wrap(*children, spacing=8, row_spacing=8, **properties):
    widget = row(*children, **properties)
    widget.set_layout_manager(Wrap(spacing, row_spacing))
    return widget


# Buttons


def button(label="", action=None, icon=None, css="", tooltip=None, busy=False, sensitive=True,
           icon_size=14, extra=None, **properties):
    """`css` picks the look: primary, ghost, danger, small, large, icon."""
    leading = Gtk.Spinner(spinning=True) if busy else Icon(icon, icon_size) if icon else None
    content = row(leading, text(label) if label else None, extra, halign=CENTER)
    widget = Gtk.Button(
        child=content, css_classes=css.split(), sensitive=sensitive and not busy, valign=CENTER, **properties
    )
    if tooltip:
        widget.set_tooltip_text(tooltip)
        name_widget(widget, tooltip)
    if action:
        widget.connect("clicked", lambda _button: action())
    return widget


def copy_button(model, content, label, css="primary small", tooltip=None, silent=False):
    """Copies text, then shows a check mark for a moment."""
    widget = button(label, icon="copy", css=css, tooltip=tooltip)
    classes = css.split()

    async def copied():
        model.copy(content, silent)
        widget.set_child(row(Icon("check", 14), text(model.t("upload.copiedShort")), halign=CENTER))
        widget.set_css_classes([name for name in classes if name not in ("primary", "ghost")] + ["copied"])
        await sleep(1.8)
        widget.set_child(row(Icon("copy", 14), text(label), halign=CENTER))
        widget.set_css_classes(classes)

    widget.connect("clicked", lambda _button: spawn(copied()))
    return widget


# Small elements


def badge(label, tone="neutral", mono=False, icon=None, dot=False):
    marker = text("\u25cf", "small") if dot else Icon(icon, 11) if icon else None
    content = text(label)
    # Ellipsizing makes the minimum width tiny; keep short badges whole.
    if len(label) > 24:
        content.set_ellipsize(Pango.EllipsizeMode.MIDDLE)
        content.set_width_chars(12)
    return row(
        marker, content, spacing=6, css=f"badge {tone}" + (" mono" if mono else ""), valign=CENTER, halign=START
    )


def file_icon(category, path=None):
    """An icon by file type; images show a thumbnail when the file is on this computer."""
    holder = Gtk.Overlay(
        child=row(Icon(FILE_ICONS[category], 18, None), css=f"file-icon {category}", overflow=Gtk.Overflow.HIDDEN),
        valign=START,
    )
    holder.get_child().get_first_child().set_hexpand(True)
    if category == "image" and path:
        _load_thumbnail(holder, path)
    return holder


def _load_thumbnail(holder, path):
    def opened(file, result):
        try:
            stream = file.read_finish(result)
        except GLib.Error:
            return
        GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(stream, 114, 114, True, None, decoded)

    def decoded(_source, result):
        try:
            pixbuf = GdkPixbuf.Pixbuf.new_from_stream_finish(result)
        except GLib.Error:
            return  # Not a readable image: keep the icon.
        picture = Gtk.Picture.new_for_paintable(Gdk.Texture.new_for_pixbuf(pixbuf))
        picture.set_content_fit(Gtk.ContentFit.COVER)
        picture.set_overflow(Gtk.Overflow.HIDDEN)
        picture.add_css_class("file-icon")
        holder.add_overlay(picture)

    Gio.File.new_for_path(path).read_async(GLib.PRIORITY_LOW, None, opened)


# Containers


def card(*children, title=None, title_icon=None, actions=None):
    header = None
    if title:
        icon = Icon(title_icon, 18, "heading") if title_icon else None
        header = row(icon, text(title, "heading"), spacer(), actions)
    return column(header, *children, spacing=20, css="card")


def banner(tone, *children):
    return row(*children, spacing=14, css=f"banner {tone}")


def page_header(title, subtitle, actions=None):
    titles = column(text(title, "title", wrap=True), text(subtitle, "subtitle", wrap=True), spacing=6, hexpand=True)
    if actions:
        actions.set_valign(END)
    return row(titles, actions, spacing=16, margin_bottom=12)


def empty_state(icon, message, action=None):
    circle = row(Icon(icon, 24), css="round plain", halign=CENTER)
    circle.get_first_child().set_hexpand(True)
    if action:
        action.set_halign(CENTER)
    return column(
        circle, text(message, "hint", wrap=True, xalign=0.5), action,
        spacing=12, halign=CENTER, margin_top=40, margin_bottom=40,
    )


def loading_state(label):
    return row(
        Gtk.Spinner(spinning=True), text(label, "muted"), halign=CENTER, margin_top=24, margin_bottom=24
    )


def progress_steps(model, steps):
    """The steps so far; the last one is still running."""
    lines = []
    for index, step in enumerate(steps):
        done = step == "complete" or index < len(steps) - 1
        marker = row(Icon("check", 12), css="step done") if done else Gtk.Spinner(spinning=True)
        if done:
            marker.get_first_child().set_hexpand(True)
        lines.append(row(marker, text(model.t(f"progress.{step}"), "muted" if done else ""), spacing=10))
    return column(*lines, spacing=10, css="row")


# Form fields


def field(label, control, error=None):
    return column(text(label, "field-label"), name_widget(control, label), error, spacing=6)


def entry(value="", on_change=None, placeholder="", mono=False, secret=False):
    widget = Gtk.Entry(
        text=value, placeholder_text=placeholder, hexpand=True, css_classes=["mono"] if mono else [], visibility=not secret
    )
    if on_change:
        widget.connect("changed", lambda source: on_change(source.get_text()))
    return widget


def mark_invalid(widget, invalid):
    if invalid:
        widget.add_css_class("invalid")
    else:
        widget.remove_css_class("invalid")
    state = Gtk.AccessibleInvalidState.TRUE if invalid else Gtk.AccessibleInvalidState.FALSE
    widget.update_state([Gtk.AccessibleState.INVALID], [state])


def select(options, selected, on_select, css="", **properties):
    """`options` is a list of (value, label)."""
    values = [value for value, _ in options]
    widget = Gtk.DropDown.new_from_strings([label for _, label in options])
    widget.set_css_classes(css.split())
    for name, value in properties.items():
        widget.set_property(name, value)
    if selected in values:
        widget.set_selected(values.index(selected))
    widget.connect("notify::selected", lambda source, _spec: on_select(values[source.get_selected()]))
    return widget


def segmented(label, options, selected, on_select):
    """`options` is a list of (value, label)."""
    group = Gtk.Box(css_classes=["segments"], halign=START, valign=CENTER)
    first = None
    for value, title in options:
        toggle = Gtk.ToggleButton(label=title, active=value == selected)
        if first:
            toggle.set_group(first)
        first = first or toggle
        toggle.connect("toggled", lambda source, chosen=value: on_select(chosen) if source.get_active() else None)
        group.append(toggle)
    return name_widget(group, label)


def switch_row(title, description, active, on_toggle, icon=None):
    switch = name_widget(Gtk.Switch(active=active, valign=CENTER), title)
    switch.connect("notify::active", lambda source, _spec: on_toggle(source.get_active()))
    heading = row(Icon(icon, 14) if icon else None, text(title, "strong"))
    content = row(column(heading, text(description, "hint", wrap=True), spacing=2, hexpand=True), switch, spacing=12, css="row")
    click = Gtk.GestureClick()
    click.connect("released", lambda *_: switch.set_active(not switch.get_active()))
    content.get_first_child().add_controller(click)
    return content
