// Finder Quick Action extension ("Share with CF Drop" / "Open in CF Drop").
//
// One source file builds both extensions; `CFDropAction` in the extension's Info.plist picks
// the behaviour. The extension only collects the selected files and hands them to the
// containing CF Drop.app, which does the actual work.
//
// Extensions run in the App Sandbox, where launch arguments never reach the app. So the
// extension starts CF Drop if needed (hidden, so no main window appears), then posts a distributed notification whose object is
// {"id", "action", "paths"} as JSON, repeating it until the app answers on
// "<name>.ack.<id>". The app side is `listenForQuickActions` in electron/main.ts. Web pages
// cannot post these notifications, unlike a URL scheme.
//
// Built by scripts/build-mac-extensions.mjs and embedded in Contents/PlugIns by electron-builder.

import AppKit
import Foundation

@objc(QuickActionHandler)
final class QuickActionHandler: NSObject, NSExtensionRequestHandling {
  func beginRequest(with context: NSExtensionContext) {
    let providers = context.inputItems
      .compactMap { $0 as? NSExtensionItem }
      .flatMap { $0.attachments ?? [] }

    collectFileURLs(from: providers) { urls in
      guard !urls.isEmpty else {
        context.completeRequest(returningItems: nil, completionHandler: nil)
        return
      }
      Self.handOff(urls) {
        context.completeRequest(returningItems: nil, completionHandler: nil)
      }
    }
  }

  private func collectFileURLs(from providers: [NSItemProvider], done: @escaping ([URL]) -> Void) {
    let group = DispatchGroup()
    let lock = NSLock()
    var urls: [(Int, URL)] = []

    for (index, provider) in providers.enumerated() {
      // Finder registers each file under its own type (public.png, public.folder, ...) and
      // returns its file URL for that type; some hosts use public.file-url instead.
      let types = provider.registeredTypeIdentifiers
      guard let type = types.first(where: { $0 == "public.file-url" }) ?? types.first else { continue }
      group.enter()
      provider.loadItem(forTypeIdentifier: type, options: nil) { item, _ in
        defer { group.leave() }
        guard let url = Self.fileURL(from: item) else { return }
        lock.lock()
        urls.append((index, url))
        lock.unlock()
      }
    }

    // Keep the order of the Finder selection.
    group.notify(queue: .main) { done(urls.sorted { $0.0 < $1.0 }.map { $0.1 }) }
  }

  /// The item is the file URL itself, or its data representation.
  private static func fileURL(from item: NSSecureCoding?) -> URL? {
    var url: URL?
    if let value = item as? URL {
      url = value
    } else if let data = item as? Data {
      url = URL(dataRepresentation: data, relativeTo: nil)
    }
    guard let url, url.isFileURL else { return nil }
    return url
  }

  /// `.../CF Drop.app/Contents/PlugIns/<name>.appex` -> `.../CF Drop.app`
  private static var containingApp: URL {
    Bundle.main.bundleURL
      .deletingLastPathComponent()
      .deletingLastPathComponent()
      .deletingLastPathComponent()
  }

  private static let notification = "dev.cfdrop.app.quick-action"
  private static let retryInterval: TimeInterval = 0.15
  private static let maxAttempts = 100  // 15 seconds, enough for a cold start.

  private static func handOff(_ urls: [URL], done: @escaping () -> Void) {
    let id = UUID().uuidString
    let action = Bundle.main.object(forInfoDictionaryKey: "CFDropAction") as? String ?? "open"
    let body: [String: Any] = ["id": id, "action": action, "paths": urls.map(\.path)]
    guard
      let data = try? JSONSerialization.data(withJSONObject: body),
      let message = String(data: data, encoding: .utf8)
    else { return done() }

    let center = DistributedNotificationCenter.default()
    var answered = false
    let observer = center.addObserver(
      forName: Notification.Name("\(notification).ack.\(id)"), object: nil, queue: .main
    ) { _ in answered = true }

    let app = containingApp
    let bundleID = Bundle(url: app)?.bundleIdentifier ?? "dev.cfdrop.app"
    var launched = false
    func launchIfNeeded() {
      guard !launched, NSRunningApplication.runningApplications(withBundleIdentifier: bundleID).isEmpty
      else { return }
      launched = true
      // Start hidden: the app then opens only the window this action needs, not the main one.
      let configuration = NSWorkspace.OpenConfiguration()
      configuration.hides = true
      configuration.activates = false
      NSWorkspace.shared.openApplication(at: app, configuration: configuration) { _, _ in }
    }

    // Repeat until the app answers: it may be starting, or (if it was just quitting) need a
    // fresh start, which `launchIfNeeded` checks on every attempt.
    var attempts = 0
    Timer.scheduledTimer(withTimeInterval: retryInterval, repeats: true) { timer in
      if answered || attempts >= maxAttempts {
        timer.invalidate()
        center.removeObserver(observer)
        done()
        return
      }
      attempts += 1
      launchIfNeeded()
      center.postNotificationName(
        Notification.Name(notification), object: message, userInfo: nil, deliverImmediately: true)
    }
  }
}
