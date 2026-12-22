// Windows, menus, and everything macOS hands to the app: files opened with "Open With" or
// dropped on the Dock icon, and the Finder Quick Actions.

import AppKit
import SwiftUI
@preconcurrency import UserNotifications

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate {
  let model = AppModel()
  private var mainWindow: NSWindow?
  private(set) var shareWindow: NSWindow?
  /// Whether the user has opened the main window in this session (see `quitIfDone`).
  private var mainWindowOpened = false
  private var openedFilesAtLaunch = false
  private var quickActions: QuickActionListener?

  // MARK: Launch

  func applicationWillFinishLaunching(_ notification: Notification) {
    model.theme.apply()
    NSWindow.allowsAutomaticWindowTabbing = false
    model.onLanguageChanged = { [weak self] in self?.languageChanged() }
    model.onSignedIn = { [weak self] in self?.showMainWindow() }
    model.onShareIdle = { [weak self] in self?.quitIfDone() }
    model.onShareFinished = { [weak self] in self?.notify($0) }
    quickActions = QuickActionListener { [weak self] action, paths in
      if action == "share" {
        self?.share(paths)
      } else {
        self?.openFiles(paths.map { URL(fileURLWithPath: $0) })
      }
    }
  }

  func applicationDidFinishLaunching(_ notification: Notification) {
    MainMenu.install(model: model, target: self)
    if Bundle.main.bundleIdentifier != nil { UNUserNotificationCenter.current().delegate = self }
    Task { await model.start() }

    let paths = CommandLine.arguments.dropFirst().filter { !$0.hasPrefix("-") }
    if CommandLine.arguments.contains("--share"), !paths.isEmpty {
      share(paths)
    } else if NSApp.isHidden && !openedFilesAtLaunch {
      // Started hidden by a Finder Quick Action, whose message follows. The Dock icon opens the
      // main window.
    } else {
      showMainWindow()
    }
    #if DEBUG
      Snapshots.runIfRequested(self)
    #endif
  }

  func application(_ application: NSApplication, open urls: [URL]) {
    openedFilesAtLaunch = true
    openFiles(urls)
  }

  private func openFiles(_ urls: [URL]) {
    model.addFiles(urls, openedFromOs: true)
    showMainWindow()
  }

  func share(_ paths: [String]) {
    model.share(paths: paths)
    showShareWindow()
  }

  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
    if mainWindow == nil && shareWindow == nil { showMainWindow() }
    return true
  }

  func applicationWillTerminate(_ notification: Notification) { model.host.stop() }

  // MARK: Windows

  func showMainWindow() {
    if mainWindow == nil {
      let window = makeWindow(
        size: NSSize(width: 1140, height: 780), minSize: NSSize(width: 780, height: 600),
        content: RootView())
      window.title = "CF Drop"
      window.titleVisibility = .hidden
      window.titlebarAppearsTransparent = true
      window.styleMask.insert(.fullSizeContentView)
      // An empty unified toolbar makes the title bar as tall as the top bar, which centers the
      // window buttons in it.
      window.toolbar = NSToolbar()
      window.toolbarStyle = .unified
      window.titlebarSeparatorStyle = .none
      window.setFrameAutosaveName("main")
      mainWindow = window
      mainWindowOpened = true
    }
    present(mainWindow)
  }

  private func showShareWindow() {
    if shareWindow == nil {
      let window = makeWindow(
        size: NSSize(width: 460, height: 340), minSize: NSSize(width: 380, height: 268),
        content: ShareView(
          openApp: { [weak self] in self?.showMainWindow() },
          close: { [weak self] in self?.shareWindow?.close() }))
      window.title = model.t("share.windowTitle")
      window.collectionBehavior = .fullScreenNone
      shareWindow = window
    }
    present(shareWindow)
  }

  private func makeWindow(size: NSSize, minSize: NSSize, content: some View) -> NSWindow {
    let window = NSWindow(
      contentRect: NSRect(origin: .zero, size: size),
      styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
    window.isReleasedWhenClosed = false
    window.backgroundColor = NSColor(Palette.background)
    window.contentView = NSHostingView(rootView: content.environmentObject(model))
    window.contentMinSize = minSize
    window.setContentSize(size)
    window.center()
    window.delegate = self
    return window
  }

  private func present(_ window: NSWindow?) {
    NSApp.unhide(nil)
    window?.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
  }

  func windowWillClose(_ notification: Notification) {
    let window = notification.object as? NSWindow
    if window === mainWindow { mainWindow = nil }
    if window === shareWindow { shareWindow = nil }
    DispatchQueue.main.async { self.quitIfDone() }
  }

  /// The app normally stays in the Dock without windows. Started only to share files, it quits
  /// once the share window is closed and nothing is uploading.
  private func quitIfDone() {
    if mainWindow == nil, shareWindow == nil, !model.shareBusy, !mainWindowOpened {
      NSApp.terminate(nil)
    }
  }

  // MARK: Language and OS integration

  private func languageChanged() {
    MainMenu.install(model: model, target: self)
    shareWindow?.title = model.t("share.windowTitle")
    syncShellIntegration()
  }

  /// Registers the bundled Quick Actions with Finder (packaged app only).
  private func syncShellIntegration() {
    let bundle = Bundle.main.bundleURL
    guard bundle.pathExtension == "app", let executable = Bundle.main.executablePath else { return }
    Task {
      _ = try? await model.host.call(
        "syncShellIntegration",
        ["executablePath": executable, "appBundlePath": bundle.path], as: Ignored.self)
    }
  }

  private func notify(_ result: ShareFinished) {
    guard Bundle.main.bundleIdentifier != nil else { return }
    let content = UNMutableNotificationContent()
    content.title = result.title
    content.body = result.body
    content.userInfo = ["failed": result.failed]
    let request = UNNotificationRequest(
      identifier: UUID().uuidString, content: content, trigger: nil)
    UNUserNotificationCenter.current().requestAuthorization(options: [.alert]) { granted, _ in
      if granted { UNUserNotificationCenter.current().add(request) }
    }
  }

  // MARK: Menu actions

  private func show(_ tab: AppTab) {
    model.tab = tab
    showMainWindow()
  }
  @objc func showUpload() { show(.upload) }
  @objc func showHistory() { show(.history) }
  @objc func showSettings() { show(.settings) }
  @objc func chooseFiles() {
    showMainWindow()
    model.pickFiles()
  }
  @objc func openSourceCode() { model.openLink(model.info?.links.repositoryUrl) }
  @objc func openAuthor() { model.openLink(model.info?.links.authorUrl) }
  @objc func reportIssue() {
    model.openLink(model.info.map { "\($0.links.repositoryUrl)/issues/new/choose" })
  }

  /// Reached when no text field takes the Paste command: adds copied files or an image.
  @objc func paste(_ sender: Any?) {
    if !model.pasteFiles() { NSSound.beep() }
  }

  @objc func showAbout() {
    let centered = NSMutableParagraphStyle()
    centered.alignment = .center
    let credits = NSMutableAttributedString(string: "\(model.t("app.tagline"))\n\n")
    if let links = model.info?.links {
      for (index, link) in [
        (links.authorName, links.authorUrl), (model.t("footer.sourceCode"), links.repositoryUrl),
      ].enumerated() {
        if index > 0 { credits.append(NSAttributedString(string: "  ·  ")) }
        credits.append(NSAttributedString(string: link.0, attributes: [.link: link.1]))
      }
    }
    credits.addAttributes(
      [.paragraphStyle: centered, .font: NSFont.systemFont(ofSize: 11)],
      range: NSRange(location: 0, length: credits.length))
    credits.addAttribute(
      .foregroundColor, value: NSColor.labelColor,
      range: NSRange(location: 0, length: credits.length))
    NSApp.activate(ignoringOtherApps: true)
    NSApp.orderFrontStandardAboutPanel(options: [
      .applicationName: "CF Drop",
      .applicationVersion: model.info?.version ?? "",
      .version: "",
      .credits: credits,
    ])
  }
}

extension AppDelegate: UNUserNotificationCenterDelegate {
  nonisolated func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse
  ) async {
    let failed = response.notification.request.content.userInfo["failed"] as? Bool ?? false
    await MainActor.run { failed ? showMainWindow() : showShareWindow() }
  }

  nonisolated func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification
  ) async -> UNNotificationPresentationOptions { [.banner] }
}
