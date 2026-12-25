// The main window: top bar, the three screens, and everything that floats above them.

import SwiftUI
import UniformTypeIdentifiers

/// Below this window width the navigation shows icons only and the upload form uses one column.
let wideLayoutWidth: CGFloat = 1024

private struct WideLayoutKey: EnvironmentKey { static let defaultValue = true }
extension EnvironmentValues {
  var wideLayout: Bool {
    get { self[WideLayoutKey.self] }
    set { self[WideLayoutKey.self] = newValue }
  }
}

struct RootView: View {
  @EnvironmentObject private var model: AppModel
  @State private var dropTargeted = false

  var body: some View {
    GeometryReader { geometry in
      content
        .environment(\.wideLayout, geometry.size.width >= wideLayoutWidth)
    }
    .frame(minWidth: 780, minHeight: 572)
    .background(Palette.background)
    .foregroundStyle(Palette.foreground)
    .font(.ui(14))
    .tint(Palette.primary)
    .ignoresSafeArea()
  }

  @ViewBuilder private var content: some View {
    if let error = model.bootError {
      Banner(tone: .danger) { Text(error) }.frame(maxWidth: 520).padding(32)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    } else if let config = model.config {
      ZStack {
        VStack(spacing: 0) {
          // In front of the scroll view: it reaches up behind the title bar, where macOS 26 adds a
          // view for its edge effect that would take every click meant for the top bar.
          TopBar(config: config).zIndex(1)
          ScrollView {
            VStack(spacing: 0) {
              switch model.tab {
              case .upload: UploadView()
              case .history: HistoryView()
              case .settings: SettingsView(config: config)
              }
              Footer()
            }
            .frame(maxWidth: 1016)
            .padding(.horizontal, 32)
            .padding(.top, 36)
            .padding(.bottom, 32)
            .frame(maxWidth: .infinity)
          }
          // Each screen starts at its top.
          .id(model.tab)
        }
        .accessibilityHidden(hasDialog)
        .disabled(hasDialog)

        dialogs
        if dropTargeted { DropOverlay() }
        ToastStack()
      }
      .onDrop(of: [.fileURL], isTargeted: $dropTargeted, perform: acceptDrop)
    } else {
      LoadingState(label: "").frame(maxHeight: .infinity)
    }
  }

  private var hasDialog: Bool { model.dialog != nil }

  @ViewBuilder private var dialogs: some View {
    if let dialog = model.dialog {
      switch dialog {
      case .stats(let slug): StatsDialog(slug: slug) { model.dialog = nil }
      case .delete(let slug, let name):
        DeleteDialog(slug: slug, fileName: name) { model.dialog = nil }
      case .clearHistory:
        ConfirmDialog(
          title: model.t("history.clearTitle"),
          message: model.t("history.clearConfirm", ["count": model.history.recentCount]),
          action: model.t("history.clearLocal"), busy: false,
          onCancel: { model.dialog = nil },
          onConfirm: {
            model.dialog = nil
            model.clearHistory()
          })
      }
    }
  }

  private func acceptDrop(_ providers: [NSItemProvider]) -> Bool {
    guard !model.uploading else { return false }
    Task { @MainActor in
      var urls: [URL] = []
      for provider in providers {
        if let url = await provider.fileURL() { urls.append(url) }
      }
      model.addFiles(urls)
    }
    return true
  }
}

extension NSItemProvider {
  fileprivate func fileURL() async -> URL? {
    await withCheckedContinuation { continuation in
      _ = loadObject(ofClass: URL.self) { url, _ in continuation.resume(returning: url) }
    }
  }
}

/// Empty space of the top bar drags the window, like a title bar.
private struct WindowDragArea: NSViewRepresentable {
  final class DragView: NSView {
    override var mouseDownCanMoveWindow: Bool { true }
    override func mouseUp(with event: NSEvent) {
      if event.clickCount == 2 { window?.performZoom(nil) }
    }
  }
  func makeNSView(context: Context) -> NSView { DragView() }
  func updateNSView(_ view: NSView, context: Context) {}
}

/// Goes behind the controls of the top bar. macOS lets the whole title bar area drag the window,
/// also where the app draws buttons, so moving is off while the pointer is over them.
private struct WindowDragGuard: NSViewRepresentable {
  final class GuardView: NSView {
    override func hitTest(_ point: NSPoint) -> NSView? { nil }
    override func updateTrackingAreas() {
      super.updateTrackingAreas()
      trackingAreas.forEach(removeTrackingArea)
      addTrackingArea(
        NSTrackingArea(
          rect: .zero, options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect],
          owner: self))
    }
    override func mouseEntered(with event: NSEvent) { window?.isMovable = false }
    override func mouseExited(with event: NSEvent) { window?.isMovable = true }
  }
  func makeNSView(context: Context) -> NSView { GuardView() }
  func updateNSView(_ view: NSView, context: Context) {}
}

struct TopBar: View {
  static let height: CGFloat = 52
  /// The close, minimize, and zoom buttons are larger from macOS 26 on.
  private static var windowButtonsWidth: CGFloat {
    if #available(macOS 26.0, *) { return 96 }
    return 86
  }
  @EnvironmentObject private var model: AppModel
  @Environment(\.wideLayout) private var wide
  let config: SafeConfig

  var body: some View {
    HStack(spacing: 16) {
      HStack(spacing: 10) {
        IconView(.logo, size: 22).foregroundStyle(Palette.logo)
        Text(model.t("app.name")).font(.ui(17, .bold)).tracking(-0.3).fixedSize()
        if wide {
          // Left out when long tab titles need the space.
          ViewThatFits(in: .horizontal) {
            Text(verbatim: "BYOA").font(.ui(10.5, .bold)).tracking(1.3).fixedSize()
              .foregroundStyle(Palette.faintForeground)
              .padding(.horizontal, 8)
              .frame(height: 20)
              .overlay(Capsule().strokeBorder(Palette.border))
            Color.clear.frame(width: 0, height: 20)
          }
        }
      }
      dragArea
      HStack(spacing: 4) {
        tabButton(.upload, icon: .cloudUpload, key: "nav.upload")
        tabButton(.history, icon: .history, key: "nav.history", count: model.history.recentCount)
        tabButton(.settings, icon: .settings, key: "nav.settings")
      }
      .accessibilityElement(children: .contain)
      .accessibilityLabel(model.t("nav.ariaLabel"))
      .background(WindowDragGuard())
      dragArea
      HStack(spacing: 8) {
        AppButton(
          icon: model.theme.icon, size: .icon,
          help: "\(model.t("settings.themeLabel")): \(model.t(model.theme.labelKey))"
        ) { model.theme = model.theme.next }
        languageMenu
        account
      }
      .background(WindowDragGuard())
    }
    .padding(.leading, Self.windowButtonsWidth)
    .padding(.trailing, 20)
    .frame(height: Self.height)
    .background(Palette.background)  // The page scrolls behind it.
    .overlay(alignment: .bottom) { Hairline() }
  }

  /// Only the gaps: behind the whole bar, the drag area would take the clicks meant for the controls.
  private var dragArea: some View {
    Spacer(minLength: 0).frame(maxHeight: .infinity).background(WindowDragArea())
  }

  private func tabButton(_ tab: AppTab, icon: IconName, key: String, count: Int = 0) -> some View {
    TabButton(
      title: model.t(key), icon: icon, count: count, showTitle: wide, active: model.tab == tab
    ) { model.tab = tab }
  }

  private var languageMenu: some View {
    let current = model.info?.locales.first { $0.code == config.language }?.name ?? ""
    return Menu {
      ForEach(model.info?.locales ?? [], id: \.code) { locale in
        Toggle(
          locale.name,
          isOn: Binding(
            get: { locale.code == config.language }, set: { _ in model.setLanguage(locale.code) }))
      }
    } label: {
      HStack(spacing: 6) {
        IconView(.globe, size: 13).foregroundStyle(Palette.mutedForeground)
        Text(current).font(.ui(13, .medium)).foregroundStyle(Palette.foreground)
      }
      .padding(.horizontal, 10)
      .frame(height: 32)
      .background(Palette.surface, in: RoundedRectangle(cornerRadius: 8))
      .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Palette.border))
      .contentShape(Rectangle())
    }
    .menuStyle(.button)
    .buttonStyle(.plain)
    .menuIndicator(.hidden)
    .fixedSize()
    .accessibilityLabel(model.t("settings.languageLabel"))
  }

  @ViewBuilder private var account: some View {
    if config.hasCredentials {
      Button {
        model.tab = .settings
      } label: {
        HStack(spacing: 8) {
          Circle().fill(Palette.success).frame(width: 7, height: 7)
          Text(
            config.userEmail
              ?? model.t(config.authMode == "oauth" ? "auth.connectedOAuth" : "auth.connectedToken")
          )
          .truncationMode(.middle)
          .frame(maxWidth: 200)
          .fixedSize()
        }
      }
      .buttonStyle(AppButtonStyle(variant: .secondary, size: .small))
    } else {
      AppButton(
        title: model.t("auth.signInOAuth"), variant: .primary, size: .small,
        loading: model.authBusy, action: model.signIn
      )
      .fixedSize()
    }
  }
}

private struct TabButton: View {
  let title: String
  let icon: IconName
  let count: Int
  let showTitle: Bool
  let active: Bool
  let action: () -> Void
  @State private var hovering = false

  var body: some View {
    Button(action: action) {
      HStack(spacing: 8) {
        IconView(icon, size: 15)
        if showTitle { Text(title).font(.ui(14, .semibold)).fixedSize() }
        if count > 0 {
          Text("\(count)").font(.mono(11, .semibold))
            .padding(.horizontal, 6)
            .frame(minWidth: 18, minHeight: 18)
            .foregroundStyle(active ? Palette.brand : Palette.mutedForeground)
            .background(active ? Palette.brandSoft : Palette.surface, in: Capsule())
            .overlay(Capsule().strokeBorder(active ? Palette.brandBorder : Palette.border))
        }
      }
      .foregroundStyle(active || hovering ? Palette.foreground : Palette.mutedForeground)
      .padding(.horizontal, showTitle ? 14 : 10)
      .frame(height: 32)
      .background(active || hovering ? Palette.hover : .clear, in: Capsule())
      .contentShape(Capsule())
    }
    .buttonStyle(.plain)
    .onHover { hovering = $0 }
    .help(title)
    .accessibilityLabel(title)
    .accessibilityAddTraits(active ? .isSelected : [])
  }
}

private struct Footer: View {
  @EnvironmentObject private var model: AppModel

  var body: some View {
    VStack(spacing: 24) {
      Hairline()
      if let info = model.info {
        HStack(spacing: 8) {
          Text("CF Drop v\(info.version)")
          Text("·")
          HStack(spacing: 4) {
            Text(model.t("footer.madeBy"))
            FooterLink(title: info.links.authorName, url: info.links.authorUrl)
          }
          Text("·")
          FooterLink(title: model.t("footer.sourceCode"), url: info.links.repositoryUrl)
        }
        .font(.ui(12))
        .foregroundStyle(Palette.faintForeground)
      }
    }
    .padding(.top, 48)
  }
}

private struct FooterLink: View {
  @EnvironmentObject private var model: AppModel
  let title: String
  let url: String
  @State private var hovering = false

  var body: some View {
    Button {
      model.openLink(url)
    } label: {
      Text(title).font(.ui(12, .medium)).underline(hovering)
        .foregroundStyle(hovering ? Palette.brand : Palette.mutedForeground)
    }
    .buttonStyle(.plain)
    .onHover { hovering = $0 }
    .accessibilityAddTraits(.isLink)
  }
}

private struct ToastStack: View {
  @EnvironmentObject private var model: AppModel

  var body: some View {
    VStack(alignment: .trailing, spacing: 8) {
      ForEach(model.toasts) { toast in
        HStack(spacing: 12) {
          Text(toast.message).font(.ui(13)).fixedSize(horizontal: false, vertical: true)
          AppButton(
            icon: .close, iconSize: 13, variant: .ghost, size: .icon, help: model.t("common.close")
          ) { model.dismiss(toast) }
        }
        .padding(.leading, 14)
        .padding(.trailing, 8)
        .padding(.vertical, 8)
        .background(Palette.surface, in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(border(toast.kind)))
        .shadow(color: .black.opacity(0.12), radius: 12, y: 6)
        .frame(maxWidth: 380, alignment: .trailing)
        .transition(.move(edge: .bottom).combined(with: .opacity))
      }
    }
    .padding(20)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomTrailing)
  }

  private func border(_ kind: Toast.Kind) -> Color {
    switch kind {
    case .info: return Palette.input
    case .success: return Palette.successBorder
    case .warning: return Palette.warningBorder
    case .error: return Palette.dangerBorder
    }
  }
}

private struct DropOverlay: View {
  @EnvironmentObject private var model: AppModel

  var body: some View {
    ZStack {
      Palette.overlay
      VStack(spacing: 14) {
        IconView(.cloudUpload, size: 26).foregroundStyle(Palette.brand)
          .frame(width: 52, height: 52)
          .overlay(Circle().strokeBorder(Palette.brandBorder))
        Text(model.t("upload.dropOverlay")).font(.ui(17, .bold)).multilineTextAlignment(.center)
      }
      .padding(.horizontal, 28)
      .padding(.vertical, 44)
      .frame(maxWidth: 460)
      .background(Palette.surface, in: RoundedRectangle(cornerRadius: 18))
      .overlay(
        RoundedRectangle(cornerRadius: 18)
          .strokeBorder(Palette.primary, style: StrokeStyle(lineWidth: 2, dash: [7, 5])))
    }
    .allowsHitTesting(false)
  }
}

// MARK: - Dialogs

struct ConfirmDialog: View {
  @EnvironmentObject private var model: AppModel
  let title: String
  let message: String
  let action: String
  let busy: Bool
  let onCancel: () -> Void
  let onConfirm: () -> Void

  var body: some View {
    ModalPanel(title: title, onClose: { if !busy { onCancel() } }) {
      Text(message).font(.ui(15)).foregroundStyle(Palette.mutedForeground)
        .fixedSize(horizontal: false, vertical: true)
      HStack(spacing: 8) {
        Spacer()
        AppButton(title: model.t("common.cancel"), variant: .ghost, size: .small, action: onCancel)
          .disabled(busy)
        AppButton(title: action, variant: .danger, size: .small, loading: busy, action: onConfirm)
      }
    }
  }
}

private struct DeleteDialog: View {
  @EnvironmentObject private var model: AppModel
  let slug: String
  let fileName: String
  let onClose: () -> Void
  @State private var busy = false

  var body: some View {
    ConfirmDialog(
      title: model.t("history.deleteTitle"),
      message: model.t("history.deleteConfirm", ["fileName": fileName, "slug": slug]),
      action: model.t("history.delete"), busy: busy, onCancel: onClose
    ) {
      busy = true
      Task {
        if await model.deleteFile(slug: slug) { onClose() }
        busy = false
      }
    }
  }
}

private struct StatsDialog: View {
  @EnvironmentObject private var model: AppModel
  let slug: String
  let onClose: () -> Void
  @State private var stats: FileStats?
  @State private var loading = true

  var body: some View {
    ModalPanel(title: model.t("history.statsTitle", ["slug": slug]), onClose: onClose) {
      if loading {
        LoadingState(label: model.t("common.loading"))
      } else if let stats {
        details(stats)
      } else {
        EmptyState(icon: .barChart, message: model.t("history.statsEmpty")) { EmptyView() }
      }
      HStack {
        Spacer()
        AppButton(title: model.t("common.close"), size: .small, action: onClose)
      }
    }
    .task {
      stats = await model.loadStats(slug: slug)
      loading = false
    }
  }

  @ViewBuilder private func details(_ stats: FileStats) -> some View {
    HStack(alignment: .top) {
      VStack(alignment: .leading, spacing: 0) {
        Hint(model.t("history.statsTotalViews"))
        Text("\(stats.totalViews)").font(.ui(28, .heavy)).monospacedDigit()
      }
      Spacer()
      VStack(alignment: .trailing, spacing: 2) {
        Hint(model.t("history.statsLastAccess"))
        Text(stats.lastAccessLabel).foregroundStyle(Palette.mutedForeground)
      }
    }
    if !stats.countries.isEmpty {
      VStack(alignment: .leading, spacing: 8) {
        FieldLabel(model.t("history.statsCountries"))
        ForEach(stats.countries, id: \.self) { country in
          HStack(spacing: 10) {
            Badge(country.code, mono: true).frame(width: 46, alignment: .leading)
            GeometryReader { geometry in
              Capsule().fill(Palette.hover)
              Capsule().fill(Palette.primary)
                .frame(width: geometry.size.width * max(0.06, country.share))
            }
            .frame(height: 8)
            Text("\(country.count)").font(.mono(12.5)).frame(width: 48, alignment: .trailing)
          }
          .accessibilityElement(children: .combine)
        }
      }
    }
    if !stats.recent.isEmpty {
      VStack(alignment: .leading, spacing: 8) {
        FieldLabel(model.t("history.statsRecent"))
        ScrollView {
          VStack(spacing: 8) {
            ForEach(Array(stats.recent.enumerated()), id: \.offset) { _, access in
              HStack(spacing: 8) {
                Badge(access.country, mono: true)
                Text(access.dateLabel)
                Spacer()
                Text(access.detail).lineLimit(1).foregroundStyle(Palette.faintForeground)
                  .frame(maxWidth: 210, alignment: .trailing)
              }
              .font(.ui(12))
              .padding(.horizontal, 10)
              .padding(.vertical, 6)
              .background(Palette.muted, in: RoundedRectangle(cornerRadius: 10))
            }
          }
        }
        .frame(maxHeight: 190)
      }
    }
  }
}
