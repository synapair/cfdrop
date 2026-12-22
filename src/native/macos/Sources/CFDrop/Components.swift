// The building blocks of every screen: the SwiftUI counterparts of src/ui/src/components/ui.

import SwiftUI

// MARK: - Buttons

enum ButtonVariant { case primary, secondary, ghost, danger, copied }
enum ButtonSize {
  case small, medium, large, icon

  var height: CGFloat {
    switch self {
    case .small, .icon: return 32
    case .medium: return 40
    case .large: return 48
    }
  }
  var radius: CGFloat { self == .small || self == .icon ? 8 : 10 }
  var padding: CGFloat {
    switch self {
    case .small: return 12
    case .medium: return 16
    case .large: return 24
    case .icon: return 0
    }
  }
  var font: Font {
    switch self {
    case .small, .icon: return .ui(13, .semibold)
    case .medium: return .ui(14, .semibold)
    case .large: return .ui(15, .semibold)
    }
  }
}

struct AppButtonStyle: ButtonStyle {
  var variant: ButtonVariant = .secondary
  var size: ButtonSize = .medium

  func makeBody(configuration: Configuration) -> some View {
    StyledLabel(variant: variant, size: size, configuration: configuration)
  }

  private struct StyledLabel: View {
    let variant: ButtonVariant
    let size: ButtonSize
    let configuration: ButtonStyleConfiguration
    @Environment(\.isEnabled) private var isEnabled
    @State private var hovering = false

    private var active: Bool { isEnabled && (hovering || configuration.isPressed) }

    private var foreground: Color {
      switch variant {
      case .primary: return isEnabled ? Palette.primaryForeground : Palette.faintForeground
      case .secondary: return Palette.foreground
      case .ghost: return active ? Palette.foreground : Palette.mutedForeground
      case .danger: return active ? .white : Palette.danger
      case .copied: return Palette.success
      }
    }
    private var background: Color {
      switch variant {
      case .primary:
        return isEnabled ? (active ? Palette.primaryHover : Palette.primary) : Palette.muted
      case .secondary: return Palette.surface
      case .ghost: return active ? Palette.hover : .clear
      case .danger: return active ? Palette.danger : .clear
      case .copied: return Palette.successSoft
      }
    }
    private var border: Color {
      switch variant {
      case .primary: return isEnabled ? .clear : Palette.input
      case .secondary: return active ? Palette.borderStrong : Palette.input
      case .ghost: return .clear
      case .danger: return active ? Palette.danger : Palette.dangerBorder
      case .copied: return Palette.successBorder
      }
    }

    var body: some View {
      configuration.label
        .font(size.font)
        .lineLimit(1)
        .foregroundStyle(foreground)
        .padding(.horizontal, size.padding)
        .frame(width: size == .icon ? 32 : nil, height: size.height)
        .frame(maxWidth: size == .large ? .infinity : nil)
        .background(background, in: RoundedRectangle(cornerRadius: size.radius))
        .overlay(RoundedRectangle(cornerRadius: size.radius).strokeBorder(border))
        .contentShape(RoundedRectangle(cornerRadius: size.radius))
        .opacity(isEnabled || variant == .primary ? 1 : 0.5)
        .animation(.easeOut(duration: 0.12), value: active)
        .onHover { hovering = $0 }
    }
  }
}

struct AppButton: View {
  var title: String = ""
  var icon: IconName?
  var iconSize: CGFloat = 14
  var variant: ButtonVariant = .secondary
  var size: ButtonSize = .medium
  var loading = false
  /// Accessible name and tooltip; needed when there is only an icon.
  var help: String?
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      HStack(spacing: 8) {
        if loading {
          Spinner()
        } else if let icon {
          IconView(icon, size: iconSize)
        }
        if !title.isEmpty { Text(title) }
      }
    }
    .buttonStyle(AppButtonStyle(variant: variant, size: size))
    .disabled(loading)
    .modifier(OptionalHelp(text: help))
  }
}

private struct OptionalHelp: ViewModifier {
  let text: String?
  func body(content: Content) -> some View {
    if let text {
      content.help(text).accessibilityLabel(text)
    } else {
      content
    }
  }
}

/// Copies text, then shows a check mark for a moment.
struct CopyButton: View {
  @EnvironmentObject private var model: AppModel
  let text: String
  let label: String
  var variant: ButtonVariant = .primary
  var size: ButtonSize = .small
  var help: String?
  var silent = false
  @State private var copied = false

  var body: some View {
    AppButton(
      title: copied ? model.t("upload.copiedShort") : label, icon: copied ? .check : .copy,
      variant: copied ? .copied : variant, size: size, help: help
    ) {
      model.copy(text, silent: silent)
      copied = true
      Task {
        try? await Task.sleep(nanoseconds: 1_800_000_000)
        copied = false
      }
    }
  }
}

// MARK: - Small elements

struct Spinner: View {
  var size: CGFloat = 15
  @State private var spinning = false
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    Circle()
      .trim(from: 0, to: 0.75)
      .stroke(style: StrokeStyle(lineWidth: 2))
      .rotationEffect(.degrees(spinning ? 360 : 0))
      .animation(
        reduceMotion ? nil : .linear(duration: 0.9).repeatForever(autoreverses: false),
        value: spinning
      )
      .frame(width: size - 2, height: size - 2)
      .padding(1)
      .onAppear { spinning = true }
      .accessibilityHidden(true)
  }
}

enum Tone {
  case neutral, accent, success, warning, danger

  var text: Color {
    switch self {
    case .neutral: return Palette.mutedForeground
    case .accent: return Palette.brand
    case .success: return Palette.success
    case .warning: return Palette.warning
    case .danger: return Palette.danger
    }
  }
  var fill: Color {
    switch self {
    case .neutral: return .clear
    case .accent: return Palette.brandSoft
    case .success: return Palette.successSoft
    case .warning: return Palette.warningSoft
    case .danger: return Palette.dangerSoft
    }
  }
  var border: Color {
    switch self {
    case .neutral: return Palette.border
    case .accent: return Palette.brandBorder
    case .success: return Palette.successBorder
    case .warning: return Palette.warningBorder
    case .danger: return Palette.dangerBorder
    }
  }
}

struct Badge: View {
  let text: String
  var tone: Tone = .neutral
  var mono = false
  var icon: IconName?
  var dot = false

  init(_ text: String, tone: Tone = .neutral, mono: Bool = false, icon: IconName? = nil, dot: Bool = false) {
    self.text = text
    self.tone = tone
    self.mono = mono
    self.icon = icon
    self.dot = dot
  }

  var body: some View {
    HStack(spacing: 6) {
      if dot { Circle().fill(tone.text).frame(width: 7, height: 7) }
      if let icon { IconView(icon, size: 11) }
      Text(text).lineLimit(1).truncationMode(.middle)
    }
    .font(mono ? .mono(11, .semibold) : .ui(12, .semibold))
    .foregroundStyle(tone.text)
    .padding(.horizontal, 10)
    .frame(height: 22)
    .background(tone.fill, in: Capsule())
    .overlay(Capsule().strokeBorder(tone.border))
  }
}

struct KeyHint: View {
  let keys: String
  var onPrimary = false
  @Environment(\.isEnabled) private var isEnabled

  var body: some View {
    Text(keys)
      .font(.ui(11, .semibold))
      .padding(.horizontal, 6)
      .frame(minWidth: 20, minHeight: 19)
      .foregroundStyle(onPrimary && isEnabled ? Color.white : Palette.faintForeground)
      .background(
        onPrimary && isEnabled ? Color.white.opacity(0.15) : Palette.muted,
        in: RoundedRectangle(cornerRadius: 5)
      )
      .overlay(
        RoundedRectangle(cornerRadius: 5)
          .strokeBorder(onPrimary && isEnabled ? Color.white.opacity(0.25) : Palette.border)
      )
      .accessibilityHidden(true)
  }
}

struct FileIcon: View {
  let category: FileCategory
  /// Images show a thumbnail when the file is on this Mac.
  var path: String?
  @State private var thumbnail: NSImage?

  private var style: (icon: IconName, color: Color) {
    switch category {
    case .image: return (.image, Palette.catImage)
    case .video: return (.video, Palette.catVideo)
    case .audio: return (.audio, Palette.catAudio)
    case .document: return (.fileText, Palette.catDocument)
    case .archive: return (.archive, Palette.catArchive)
    case .code: return (.code, Palette.catCode)
    case .binary: return (.file, Palette.catBinary)
    }
  }

  var body: some View {
    ZStack {
      if let thumbnail {
        Image(nsImage: thumbnail).resizable().scaledToFill()
      } else {
        (category == .binary ? Palette.hover : style.color.opacity(0.1))
        IconView(style.icon, size: 18).foregroundStyle(style.color)
      }
    }
    .frame(width: 38, height: 38)
    .clipShape(RoundedRectangle(cornerRadius: 10))
    .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(Palette.border))
    .accessibilityHidden(true)
    .task(id: path) {
      guard category == .image, let path else { return }
      thumbnail = await Self.loadThumbnail(path)
    }
  }

  private static func loadThumbnail(_ path: String) async -> NSImage? {
    let image = await Task.detached(priority: .utility) { () -> CGImage? in
      let options: [CFString: Any] = [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: 120,
      ]
      guard let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil)
      else { return nil }
      return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    }.value
    return image.map { NSImage(cgImage: $0, size: .zero) }
  }
}

// MARK: - Containers

struct Card<Content: View, Actions: View>: View {
  var title: String?
  var titleIcon: IconName?
  @ViewBuilder var actions: Actions
  @ViewBuilder var content: Content

  var body: some View {
    VStack(alignment: .leading, spacing: 20) {
      if let title {
        HStack(spacing: 12) {
          HStack(spacing: 8) {
            if let titleIcon { IconView(titleIcon, size: 18).foregroundStyle(Palette.success) }
            Text(title).font(.ui(17, .bold)).tracking(-0.3)
          }
          .accessibilityAddTraits(.isHeader)
          Spacer(minLength: 0)
          actions
        }
      }
      content
    }
    .padding(24)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Palette.surface, in: RoundedRectangle(cornerRadius: 16))
    .overlay(RoundedRectangle(cornerRadius: 16).strokeBorder(Palette.border))
  }
}

extension Card where Actions == EmptyView {
  init(title: String? = nil, @ViewBuilder content: () -> Content) {
    self.init(title: title, titleIcon: nil, actions: { EmptyView() }, content: content)
  }
}

struct Banner<Content: View>: View {
  var tone: Tone
  var compact = false
  @ViewBuilder var content: Content

  var body: some View {
    HStack(spacing: 14) { content }
      .font(.ui(compact ? 12 : 13.5))
      .padding(.horizontal, compact ? 12 : 16)
      .padding(.vertical, compact ? 8 : 14)
      .frame(maxWidth: .infinity, alignment: .leading)
      .background(tone.fill, in: RoundedRectangle(cornerRadius: 12))
      .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(tone.border))
  }
}

struct PageHeader<Actions: View>: View {
  let title: String
  let subtitle: String
  @ViewBuilder var actions: Actions

  var body: some View {
    HStack(alignment: .bottom, spacing: 16) {
      VStack(alignment: .leading, spacing: 6) {
        Text(title).font(.ui(30, .heavy)).tracking(-0.9)
          .accessibilityAddTraits(.isHeader)
        Text(subtitle).font(.ui(15)).foregroundStyle(Palette.mutedForeground)
          .fixedSize(horizontal: false, vertical: true)
      }
      Spacer(minLength: 0)
      actions
    }
    .padding(.bottom, 12)
  }
}

struct EmptyState<Action: View>: View {
  let icon: IconName
  let message: String
  @ViewBuilder var action: Action

  var body: some View {
    VStack(spacing: 12) {
      IconView(icon, size: 24)
        .foregroundStyle(Palette.faintForeground)
        .frame(width: 52, height: 52)
        .background(Palette.muted, in: Circle())
        .overlay(Circle().strokeBorder(Palette.border))
      Hint(message).multilineTextAlignment(.center)
      action
    }
    .padding(.horizontal, 20)
    .padding(.vertical, 40)
    .frame(maxWidth: .infinity)
  }
}

struct LoadingState: View {
  let label: String
  var body: some View {
    HStack(spacing: 8) {
      Spinner()
      Text(label)
    }
    .foregroundStyle(Palette.mutedForeground)
    .padding(.vertical, 24)
    .frame(maxWidth: .infinity)
  }
}

/// Lays children out in rows, wrapping like text.
struct FlowLayout: Layout {
  var spacing: CGFloat = 8
  var rowSpacing: CGFloat?

  private func rows(_ subviews: Subviews, width: CGFloat) -> [(range: Range<Int>, size: CGSize)] {
    var rows: [(Range<Int>, CGSize)] = []
    var start = 0
    var size = CGSize.zero
    for index in subviews.indices {
      let item = subviews[index].sizeThatFits(ProposedViewSize(width: width, height: nil))
      let next = size.width + (index == start ? 0 : spacing) + item.width
      if index > start, next > width + 0.5 {
        rows.append((start..<index, size))
        start = index
        size = item
      } else {
        size = CGSize(width: next, height: max(size.height, item.height))
      }
    }
    if start < subviews.count { rows.append((start..<subviews.count, size)) }
    return rows
  }

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let rows = rows(subviews, width: proposal.width ?? .infinity)
    let gaps = CGFloat(max(0, rows.count - 1)) * (rowSpacing ?? spacing)
    return CGSize(
      width: rows.map(\.size.width).max() ?? 0, height: rows.map(\.size.height).reduce(gaps, +))
  }

  func placeSubviews(
    in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()
  ) {
    var y = bounds.minY
    for row in rows(subviews, width: bounds.width) {
      var x = bounds.minX
      for index in row.range {
        let size = subviews[index].sizeThatFits(ProposedViewSize(width: bounds.width, height: nil))
        subviews[index].place(
          at: CGPoint(x: x, y: y + (row.size.height - size.height) / 2),
          proposal: ProposedViewSize(size))
        x += size.width + spacing
      }
      y += row.size.height + (rowSpacing ?? spacing)
    }
  }
}

// MARK: - Form fields

struct FieldLabel: View {
  let text: String
  var icon: IconName?
  init(_ text: String, icon: IconName? = nil) {
    self.text = text
    self.icon = icon
  }
  var body: some View {
    HStack(spacing: 6) {
      if let icon { IconView(icon, size: 14) }
      Text(text)
    }
    .font(.ui(13, .semibold))
    .foregroundStyle(Palette.foreground)
  }
}

struct Hint: View {
  let text: String
  init(_ text: String) { self.text = text }
  var body: some View {
    Text(text).font(.ui(12)).foregroundStyle(Palette.faintForeground)
      .fixedSize(horizontal: false, vertical: true)
  }
}

struct ErrorText: View {
  let text: String
  init(_ text: String) { self.text = text }
  var body: some View {
    Text(text).font(.ui(12, .medium)).foregroundStyle(Palette.danger)
      .fixedSize(horizontal: false, vertical: true)
  }
}

struct SectionTitle: View {
  let text: String
  init(_ text: String) { self.text = text }
  var body: some View {
    Text(text.uppercased()).font(.ui(11.5, .bold)).tracking(1.4)
      .foregroundStyle(Palette.faintForeground)
      .accessibilityAddTraits(.isHeader)
  }
}

/// The border, fill, and focus ring shared by text fields and menus.
private struct ControlChrome: ViewModifier {
  var focused = false
  var invalid = false
  var readOnly = false
  @State private var hovering = false

  func body(content: Content) -> some View {
    let accent = invalid ? Palette.danger : Palette.brand
    let border =
      invalid || focused ? accent : hovering && !readOnly ? Palette.borderStrong : Palette.input
    content
      .padding(.horizontal, 12)
      .frame(height: 40)
      .background(readOnly ? Palette.muted : Palette.surface, in: RoundedRectangle(cornerRadius: 10))
      .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(border))
      .overlay(
        RoundedRectangle(cornerRadius: 12)
          .stroke(focused ? (invalid ? Palette.dangerSoft : Palette.brandSoft) : .clear, lineWidth: 3)
          .padding(-2)
      )
      .onHover { hovering = $0 }
  }
}

struct AppTextField: View {
  /// Accessible name; the visible label sits above the field.
  let label: String
  @Binding var text: String
  var placeholder = ""
  var mono = false
  var secure = false
  var invalid = false
  var leadingIcon: IconName?
  @FocusState private var focused: Bool
  @Environment(\.isEnabled) private var isEnabled

  var body: some View {
    HStack(spacing: 8) {
      if let leadingIcon { IconView(leadingIcon).foregroundStyle(Palette.faintForeground) }
      Group {
        let prompt = Text(placeholder).foregroundColor(Palette.faintForeground)
        if secure {
          SecureField(label, text: $text, prompt: prompt)
        } else {
          TextField(label, text: $text, prompt: prompt)
        }
      }
      .textFieldStyle(.plain)
      .labelsHidden()
      .autocorrectionDisabled()
      .font(mono ? .mono(13) : .ui(14))
      .focused($focused)
    }
    .modifier(ControlChrome(focused: focused, invalid: invalid))
    .contentShape(Rectangle())
    .onTapGesture { focused = true }
    .opacity(isEnabled ? 1 : 0.6)
  }
}

struct ReadOnlyField: View {
  let text: String
  var body: some View {
    Text(text).font(.mono(13)).textSelection(.enabled)
      .frame(maxWidth: .infinity, alignment: .leading)
      .modifier(ControlChrome(readOnly: true))
  }
}

/// A date and time that looks like the other fields and opens a calendar.
struct DateField: View {
  let label: String
  @Binding var date: Date
  let locale: Locale
  @State private var open = false

  var body: some View {
    Button {
      open = true
    } label: {
      HStack {
        Text(date.formatted(Date.FormatStyle(date: .abbreviated, time: .shortened, locale: locale)))
          .font(.ui(14))
        Spacer(minLength: 8)
        Image(systemName: "calendar").font(.system(size: 12))
          .foregroundStyle(Palette.faintForeground)
      }
      .modifier(ControlChrome(focused: open))
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel(label)
    .popover(isPresented: $open, arrowEdge: .bottom) {
      VStack(spacing: 12) {
        DatePicker(label, selection: $date, in: Date()..., displayedComponents: .date)
          .datePickerStyle(.graphical)
        DatePicker(label, selection: $date, in: Date()..., displayedComponents: .hourAndMinute)
          .datePickerStyle(.stepperField)
      }
      .labelsHidden()
      .environment(\.locale, locale)
      .padding(16)
    }
  }
}

struct SelectOption<Value: Hashable>: Hashable {
  let value: Value
  let label: String
}

/// A native pop-up menu that looks like the other fields.
struct AppSelect<Value: Hashable>: View {
  let label: String
  let options: [SelectOption<Value>]
  @Binding var selection: Value
  var mono = false
  @Environment(\.isEnabled) private var isEnabled

  var body: some View {
    Menu {
      Picker(label, selection: $selection) {
        ForEach(options, id: \.self) { Text($0.label).tag($0.value) }
      }
      .pickerStyle(.inline)
      .labelsHidden()
    } label: {
      HStack {
        Text(options.first { $0.value == selection }?.label ?? "")
          .font(mono ? .mono(13) : .ui(14))
          .foregroundStyle(Palette.foreground)
          .lineLimit(1)
        Spacer(minLength: 8)
        Image(systemName: "chevron.up.chevron.down")
          .font(.system(size: 10, weight: .semibold))
          .foregroundStyle(Palette.faintForeground)
      }
      .modifier(ControlChrome())
      .contentShape(Rectangle())
    }
    .menuStyle(.button)
    .buttonStyle(.plain)
    .menuIndicator(.hidden)
    .accessibilityLabel(label)
    .opacity(isEnabled ? 1 : 0.6)
  }
}

struct SegmentedControl<Value: Hashable>: View {
  let label: String
  let options: [SelectOption<Value>]
  @Binding var selection: Value
  @Environment(\.isEnabled) private var isEnabled

  var body: some View {
    FlowLayout(spacing: 2) {
      ForEach(options, id: \.self) { option in
        Segment(title: option.label, selected: option.value == selection) {
          selection = option.value
        }
      }
    }
    .padding(3)
    .background(Palette.muted, in: RoundedRectangle(cornerRadius: 10))
    .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(Palette.border))
    .opacity(isEnabled ? 1 : 0.45)
    .accessibilityElement(children: .contain)
    .accessibilityLabel(label)
  }

  private struct Segment: View {
    let title: String
    let selected: Bool
    let action: () -> Void
    @State private var hovering = false

    var body: some View {
      Button(action: action) {
        Text(title)
          .font(.ui(12.5, selected ? .semibold : .medium))
          .lineLimit(1)
          .foregroundStyle(selected || hovering ? Palette.foreground : Palette.mutedForeground)
          .padding(.horizontal, 10)
          .frame(height: 27)
          .background(selected ? Palette.surface : .clear, in: RoundedRectangle(cornerRadius: 7))
          .overlay(RoundedRectangle(cornerRadius: 7).strokeBorder(selected ? Palette.input : .clear))
          .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .onHover { hovering = $0 }
      .accessibilityAddTraits(selected ? .isSelected : [])
    }
  }
}

private struct SwitchStyle: ToggleStyle {
  func makeBody(configuration: Configuration) -> some View {
    Button {
      configuration.isOn.toggle()
    } label: {
      HStack(spacing: 12) {
        configuration.label
        Spacer(minLength: 0)
        Capsule()
          .fill(configuration.isOn ? Palette.primary : Palette.surface)
          .overlay(Capsule().strokeBorder(configuration.isOn ? Palette.primary : Palette.input))
          .overlay(alignment: configuration.isOn ? .trailing : .leading) {
            Circle().fill(.white)
              .shadow(color: .black.opacity(0.22), radius: 1.2, y: 0.8)
              .frame(width: 17, height: 17)
              .padding(3)
          }
          .frame(width: 40, height: 23)
          .animation(.easeOut(duration: 0.15), value: configuration.isOn)
      }
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    // Announced as a switch with an on/off value instead of a button.
    .accessibilityRepresentation {
      Toggle(isOn: configuration.$isOn) { configuration.label }
    }
  }
}

struct SwitchRow: View {
  let title: String
  var icon: IconName?
  let description: String
  @Binding var isOn: Bool

  var body: some View {
    Toggle(isOn: $isOn) {
      VStack(alignment: .leading, spacing: 2) {
        FieldLabel(title, icon: icon)
        Hint(description)
      }
    }
    .toggleStyle(SwitchStyle())
    .padding(.horizontal, 14)
    .padding(.vertical, 12)
    .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Palette.border))
  }
}

/// Label, control, and an optional error, stacked.
struct Field<Content: View>: View {
  var label: String
  var error: String?
  @ViewBuilder var content: Content

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      FieldLabel(label)
      content
      if let error { ErrorText(error) }
    }
  }
}

struct Hairline: View {
  var body: some View { Palette.border.frame(height: 1).accessibilityHidden(true) }
}

struct ProgressSteps: View {
  @EnvironmentObject private var model: AppModel
  let steps: [String]

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      ForEach(Array(steps.enumerated()), id: \.element) { index, step in
        let done = step == "complete" || index < steps.count - 1
        HStack(spacing: 10) {
          if done { IconView(.check, size: 14) } else { Spinner() }
          Text(model.t("progress.\(step)"))
        }
        .font(.ui(13, done ? .regular : .semibold))
        .foregroundStyle(done ? Palette.success : Palette.foreground)
      }
    }
    .padding(16)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Palette.muted, in: RoundedRectangle(cornerRadius: 12))
    .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Palette.border))
  }
}

/// A dialog inside the window, dimming the page behind it. Escape and a click outside close it.
struct ModalPanel<Content: View>: View {
  @EnvironmentObject private var model: AppModel
  let title: String
  let onClose: () -> Void
  @ViewBuilder var content: Content

  var body: some View {
    ZStack {
      Palette.overlay.ignoresSafeArea().onTapGesture(perform: onClose)
      VStack(alignment: .leading, spacing: 16) {
        HStack {
          Text(title).font(.ui(17, .bold)).tracking(-0.3).lineLimit(1)
            .accessibilityAddTraits(.isHeader)
          Spacer()
          AppButton(
            icon: .close, iconSize: 15, variant: .ghost, size: .icon, help: model.t("common.close"),
            action: onClose
          )
          .keyboardShortcut(.cancelAction)
        }
        content
      }
      .padding(28)
      .frame(maxWidth: 520)
      .background(Palette.surface, in: RoundedRectangle(cornerRadius: 18))
      .overlay(RoundedRectangle(cornerRadius: 18).strokeBorder(Palette.border))
      .shadow(color: .black.opacity(0.18), radius: 24, y: 12)
      .padding(20)
      .accessibilityElement(children: .contain)
      .accessibilityAddTraits(.isModal)
    }
  }
}
