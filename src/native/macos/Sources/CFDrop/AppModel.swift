// The state of the app and everything it asks cfdrop-host to do. The views only read this model
// and call its methods.

import AppKit
import SwiftUI

enum AppTab: String, CaseIterable { case upload, history, settings }

/// Dialogs opened by a screen but drawn over the whole window.
enum AppDialog {
  case stats(slug: String)
  case delete(slug: String, fileName: String)
  case clearHistory
}

struct Toast: Identifiable, Equatable {
  enum Kind { case info, success, warning, error }
  let id = UUID()
  let message: String
  let kind: Kind
}

@MainActor
final class AppModel: ObservableObject {
  let host = HostClient()

  @Published private(set) var info: HostInfo?
  @Published private(set) var bootError: String?
  @Published private(set) var config: SafeConfig?
  @Published private(set) var messages: [String: String] = [:]
  @Published var tab: AppTab = .upload
  @Published var dialog: AppDialog?
  @Published private(set) var toasts: [Toast] = []
  @Published var theme = ThemePreference.saved {
    didSet {
      ThemePreference.saved = theme
      theme.apply()
    }
  }

  // Sign-in and account
  @Published private(set) var authBusy = false
  @Published private(set) var accounts: [Account] = []
  @Published private(set) var deviceSession: DeviceSession?
  @Published private(set) var discovery = WorkerDiscovery(workers: [])
  @Published private(set) var loadingWorkers = false

  // Upload
  @Published private(set) var stagedFiles: [StagedFile] = []
  @Published var openWithCount = 0
  @Published var form: UploadForm? {
    didSet { if form != oldValue { describeForm() } }
  }
  @Published private(set) var formInfo = UploadDescription()
  @Published private(set) var uploading = false
  @Published private(set) var uploadSteps: [String] = []
  @Published private(set) var uploadError: String?
  @Published private(set) var uploadResults: [UploadResult] = []

  // History
  @Published private(set) var history = HistoryPage()
  @Published private(set) var historyLoading = false
  @Published var historySource = "recent" { didSet { reloadHistory() } }
  @Published var historyFilter = "all" { didSet { reloadHistory() } }
  @Published var historyQuery = "" { didSet { reloadHistory() } }

  // Deploying from the settings screen
  @Published private(set) var deploySteps: [String] = []

  // Quick share
  @Published private(set) var shareJobs: [ShareJob] = []
  @Published private(set) var shareBusy = false

  /// Hooks for the app delegate, which owns the windows.
  var onLanguageChanged: () -> Void = {}
  var onSignedIn: () -> Void = {}
  var onShareFinished: (ShareFinished) -> Void = { _ in }
  var onShareIdle: () -> Void = {}

  private var bootTask: Task<Void, Never>?
  private var describeTask: Task<Void, Never>?
  private var historyTask: Task<Void, Never>?
  private var deviceTask: Task<Void, Never>?
  private var uploadTaskID = ""
  private var deployTaskID = ""

  init() {
    host.onEvent = { [weak self] in self?.handle($0) }
  }

  // MARK: - Text

  func t(_ key: String, _ values: [String: CustomStringConvertible] = [:]) -> String {
    values.reduce(messages[key] ?? key) { text, value in
      text.replacingOccurrences(of: "{\(value.key)}", with: value.value.description)
    }
  }

  var signedIn: Bool { config?.hasCredentials ?? false }

  // MARK: - Startup

  /// Loads the configuration and texts. Safe to call again; later calls wait for the first.
  func start() async {
    if bootTask == nil {
      bootTask = Task { await boot() }
    }
    await bootTask?.value
  }

  private func boot() async {
    do {
      let info: HostInfo = try await host.call("initialize")
      self.info = info
      messages = info.messages
      host.stoppedMessage = t("app.hostStopped")
      setConfig(info.config)
      form = try await host.call("newUploadForm")
      onLanguageChanged()
      reloadHistory()
    } catch {
      bootError = error.localizedDescription
      bootTask = nil
    }
  }

  private func setConfig(_ next: SafeConfig) {
    let previous = config
    config = next
    if discovery.workers.isEmpty || previous?.workerName != next.workerName {
      discovery.workers = [.init(name: next.workerName, isConfiguredDefault: true)]
      if form?.customWorkerMode == false { form?.workerName = next.workerName }
    }
    discovery.customDomain = next.customDomain
    describeForm()
    // Signed out, these calls can only fail.
    if next.hasCredentials,
      previous?.hasCredentials != true || previous?.accountId != next.accountId
    {
      refreshWorkers()
      Task { accounts = (try? await host.call("listAccounts")) ?? [] }
    }
  }

  // MARK: - Toasts

  func toast(_ message: String, _ kind: Toast.Kind = .info, seconds: Double = 3.6) {
    let toast = Toast(message: message, kind: kind)
    withAnimation(.easeOut(duration: 0.18)) { toasts = toasts.suffix(3) + [toast] }
    NSAccessibility.post(
      element: NSApp as Any, notification: .announcementRequested,
      userInfo: [.announcement: message, .priority: NSAccessibilityPriorityLevel.high.rawValue])
    Task {
      try? await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000))
      dismiss(toast)
    }
  }

  func dismiss(_ toast: Toast) {
    withAnimation(.easeOut(duration: 0.18)) { toasts.removeAll { $0.id == toast.id } }
  }

  private func report(_ error: Error, seconds: Double = 5) {
    toast(error.localizedDescription, .error, seconds: seconds)
  }

  // MARK: - System

  func copy(_ text: String, silent: Bool = false) {
    NSPasteboard.general.clearContents()
    let copied = NSPasteboard.general.setString(text, forType: .string)
    if !silent { toast(t(copied ? "common.copied" : "common.copyFailed"), copied ? .success : .error) }
  }

  /// Only web links may be opened; this keeps file and custom schemes out.
  func openLink(_ address: String?) {
    guard let address, let url = URL(string: address),
      ["https", "http"].contains(url.scheme?.lowercased())
    else { return }
    NSWorkspace.shared.open(url)
  }

  private func handle(_ event: HostEvent) {
    switch event {
    case .progress(let update):
      if update.taskId == uploadTaskID { uploadSteps.moveToEnd(update.step) }
      if update.taskId == deployTaskID { deploySteps.moveToEnd(update.step) }
    case .openUrl(let url): openLink(url)
    case .shareJobs(let update):
      shareJobs = update.jobs
      shareBusy = update.busy
      if !update.busy {
        reloadHistory()
        onShareIdle()
      }
    case .shareFinished(let result):
      if !result.clipboardText.isEmpty { copy(result.clipboardText, silent: true) }
      onShareFinished(result)
    }
  }

  // MARK: - Sign-in

  func signIn() {
    guard !authBusy else { return }
    authBusy = true
    toast(t("auth.signingIn"), .info, seconds: 4)
    Task {
      defer { authBusy = false }
      do {
        finishSignIn(try await host.call("loginWithBrowser", as: LoginResult.self))
      } catch { report(error) }
    }
  }

  private func finishSignIn(_ result: LoginResult) {
    setConfig(result.config)
    accounts = result.accounts
    toast(t("auth.signedInToast"), .success)
    onSignedIn()
  }

  func startDeviceSignIn() {
    guard !authBusy else { return }
    authBusy = true
    Task {
      defer { authBusy = false }
      do {
        let session: DeviceSession = try await host.call("startDeviceFlow")
        deviceSession = session
        deviceTask = Task { await pollDeviceSignIn(session) }
      } catch { report(error) }
    }
  }

  private func pollDeviceSignIn(_ session: DeviceSession) async {
    while !Task.isCancelled {
      try? await Task.sleep(nanoseconds: UInt64(max(1.5, session.interval) * 1_000_000_000))
      guard !Task.isCancelled else { return }
      do {
        let status: DeviceStatus = try await host.call(
          "pollDeviceFlow", ["sessionId": session.sessionId])
        guard !Task.isCancelled else { return }
        if status.status == "pending" { continue }
        deviceSession = nil
        if status.status == "completed", let config = status.config {
          finishSignIn(LoginResult(config: config, accounts: status.accounts ?? []))
        } else if status.status == "error" {
          toast(status.error ?? t("auth.deviceFailed"), .error, seconds: 5)
        }
      } catch {
        deviceSession = nil
        report(error)
      }
      return
    }
  }

  func cancelDeviceSignIn() {
    guard let session = deviceSession else { return }
    deviceTask?.cancel()
    deviceSession = nil
    Task { _ = try? await host.call("cancelDeviceFlow", ["sessionId": session.sessionId], as: Ignored.self) }
  }

  func signOut() {
    guard !authBusy else { return }
    authBusy = true
    Task {
      defer { authBusy = false }
      do {
        setConfig(try await host.call("logout"))
        accounts = []
        toast(t("auth.signedOutToast"))
        reloadHistory()
      } catch { report(error) }
    }
  }

  // MARK: - Settings

  func saveSettings(_ update: SettingsUpdate) async -> Bool {
    do {
      setConfig(try await host.call("updateSettings", update))
      return true
    } catch {
      report(error)
      return false
    }
  }

  func setLanguage(_ code: String) {
    guard code != config?.language else { return }
    Task {
      do {
        messages = try await host.call("getMessages", ["language": code])
        host.stoppedMessage = t("app.hostStopped")
        setConfig(try await host.call("updateSettings", SettingsUpdate(language: code)))
        onLanguageChanged()
        reloadHistory()
      } catch { report(error) }
    }
  }

  func validateSettings(_ update: SettingsUpdate) async -> [String: String] {
    (try? await host.call("validateSettings", update)) ?? [:]
  }

  func testConnection() async -> Diagnostics? {
    do { return try await host.call("verifyConnection") } catch {
      report(error)
      return nil
    }
  }

  func deployWorker(name: String, rotateSecret: Bool) async -> Bool {
    struct Params: Encodable {
      let taskId: String
      let workerName: String
      let rotateAuthSecret: Bool
    }
    deployTaskID = UUID().uuidString
    deploySteps = []
    defer { deploySteps = [] }
    do {
      let result: DeployResult = try await host.call(
        "deployWorker",
        Params(taskId: deployTaskID, workerName: name, rotateAuthSecret: rotateSecret))
      toast(t("settings.deploySuccess", ["url": result.workerBaseUrl]), .success, seconds: 4.5)
      return true
    } catch {
      report(error)
      return false
    }
  }

  func refreshWorkers() {
    loadingWorkers = true
    Task {
      defer { loadingWorkers = false }
      // Offline: keep the configured worker in the list.
      guard let found: WorkerDiscovery = try? await host.call("listWorkers") else { return }
      discovery = found
      describeForm()
    }
  }

  // MARK: - Upload

  private struct StageParams: Encodable {
    let paths: [String]
    let openedFromOs: Bool
  }

  func addFiles(_ urls: [URL], openedFromOs: Bool = false) {
    let paths = urls.filter(\.isFileURL).map(\.path)
    guard !paths.isEmpty, !uploading else { return }
    tab = .upload
    Task {
      await start()
      do {
        let params = StageParams(paths: paths, openedFromOs: openedFromOs)
        let files: [StagedFile] = try await host.call("stageFiles", params)
        let known = Set(stagedFiles.map(\.path))
        let new = files.filter { !known.contains($0.path) }
        uploadResults = []
        uploadError = nil
        if openedFromOs {
          stagedFiles = new + stagedFiles
          openWithCount += files.count
        } else {
          stagedFiles += new
        }
      } catch { report(error) }
    }
  }

  func pickFiles() {
    guard !uploading else { return }
    tab = .upload
    let panel = NSOpenPanel()
    panel.allowsMultipleSelection = true
    panel.canChooseDirectories = false
    let finish: (NSApplication.ModalResponse) -> Void = { [weak self] response in
      if response == .OK { self?.addFiles(panel.urls) }
    }
    if let window = NSApp.mainWindow {
      panel.beginSheetModal(for: window, completionHandler: finish)
    } else {
      panel.begin(completionHandler: finish)
    }
  }

  /// Adds the files or image on the clipboard. Returns false when it holds neither.
  @discardableResult
  func pasteFiles() -> Bool {
    let pasteboard = NSPasteboard.general
    var urls =
      pasteboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true])
      as? [URL] ?? []
    if urls.isEmpty, let image = NSImage(pasteboard: pasteboard), let file = Self.savePasted(image) {
      urls = [file]
    }
    guard !urls.isEmpty, !uploading else { return false }
    addFiles(urls)
    toast(t("upload.pasteAdded", ["count": urls.count]), .success)
    return true
  }

  /// The core uploads files from disk, so a pasted image becomes a temporary PNG.
  private static func savePasted(_ image: NSImage) -> URL? {
    guard let tiff = image.tiffRepresentation,
      let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:])
    else { return nil }
    let folder = FileManager.default.temporaryDirectory
      .appendingPathComponent("cfdrop-paste-\(UUID().uuidString)")
    let file = folder.appendingPathComponent("image.png")
    do {
      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      try png.write(to: file)
      return file
    } catch { return nil }
  }

  func removeFile(_ file: StagedFile) {
    stagedFiles.removeAll { $0.id == file.id }
    if stagedFiles.isEmpty { openWithCount = 0 }
  }

  func clearFiles() {
    stagedFiles = []
    openWithCount = 0
  }

  func resetUpload() {
    uploadResults = []
    uploadSteps = []
    clearFiles()
  }

  func newSlug() {
    Task { if let slug: String = try? await host.call("randomSlug") { form?.autoSlugPreview = slug } }
  }

  func newPassphrase() {
    Task { if let value: String = try? await host.call("randomPassphrase") { form?.password = value } }
  }

  private func describeForm() {
    struct Discovery: Encodable {
      let workers: [String]
      let subdomain: String?
      let customDomain: String?
    }
    struct Params: Encodable {
      let form: UploadForm
      let discovery: Discovery
    }
    guard let form else { return }
    let params = Params(
      form: form,
      discovery: Discovery(
        workers: discovery.workers.map(\.name), subdomain: discovery.subdomain,
        customDomain: discovery.customDomain))
    describeTask?.cancel()
    describeTask = Task {
      guard let info: UploadDescription = try? await host.call("describeUpload", params),
        !Task.isCancelled
      else { return }
      formInfo = info
    }
  }

  func upload() {
    struct File: Encodable {
      let path: String
      let fileName: String
    }
    struct Params: Encodable {
      let taskId: String
      let files: [File]
      let form: UploadForm
    }
    guard !uploading, signedIn, !stagedFiles.isEmpty, let form else { return }
    uploadTaskID = UUID().uuidString
    uploadError = nil
    uploadResults = []
    uploadSteps = []
    uploading = true
    let files = stagedFiles.map { File(path: $0.path, fileName: $0.fileName) }
    Task {
      defer { uploading = false }
      do {
        let batch: UploadBatch = try await host.call(
          "upload", Params(taskId: uploadTaskID, files: files, form: form))
        uploadResults = batch.results
        if let error = batch.error {
          uploadError = error
          toast(error, .error, seconds: 5)
        } else {
          openWithCount = 0
          newSlug()
          toast(t("upload.successTitle"), .success)
        }
        if !batch.results.isEmpty {
          reloadHistory()
          refreshWorkers()
        }
      } catch {
        uploadError = error.localizedDescription
      }
    }
  }

  // MARK: - History

  func reloadHistory(refresh: Bool = false) {
    struct Params: Encodable {
      let source: String
      let query: String
      let filter: String
      let refresh: Bool
    }
    let params = Params(
      source: historySource, query: historyQuery, filter: historyFilter, refresh: refresh)
    historyTask?.cancel()
    historyLoading = params.source == "remote" && signedIn
    historyTask = Task {
      do {
        let page: HistoryPage = try await host.call("queryHistory", params)
        guard !Task.isCancelled else { return }
        history = page
      } catch {
        guard !Task.isCancelled else { return }
        report(error, seconds: 3.6)
      }
      historyLoading = false
    }
  }

  func clearHistory() {
    Task {
      do {
        _ = try await host.call("clearHistory", as: Ignored.self)
        reloadHistory()
        toast(t("history.clearedToast"), .success)
      } catch { report(error) }
    }
  }

  func deleteFile(slug: String) async -> Bool {
    do {
      _ = try await host.call("deleteHostedFile", ["slug": slug], as: Ignored.self)
      toast(t("history.deletedToast", ["slug": slug]), .success)
      reloadHistory()
      return true
    } catch {
      report(error, seconds: 3.6)
      return false
    }
  }

  func loadStats(slug: String) async -> FileStats? {
    do {
      return try await host.call("getFileStats", ["slug": slug], as: FileStats?.self)
    } catch {
      report(error, seconds: 3.6)
      return nil
    }
  }

  // MARK: - Quick share

  func share(paths: [String]) {
    shareBusy = true
    Task {
      await start()
      do {
        _ = try await host.call("share", ["paths": paths], as: Ignored.self)
      } catch {
        shareBusy = false
        report(error)
        onShareIdle()
      }
    }
  }
}

extension Array where Element == String {
  /// Progress steps can repeat; keep each once, at its latest position.
  fileprivate mutating func moveToEnd(_ step: String) {
    if let index = firstIndex(of: step) {
      if index == count - 1 { return }
      remove(at: index)
    }
    append(step)
  }
}
