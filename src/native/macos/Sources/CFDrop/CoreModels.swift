// Data exchanged with cfdrop-host. Mirrors src/native/host/protocol.ts.

import Foundation

struct SafeConfig: Decodable, Equatable {
  var accountId: String
  var authMode: String
  var hasCredentials: Bool
  var userEmail: String?
  var maskedToken: String?
  var workerName: String
  var r2BucketName: String
  var storageMode: String
  var kvNamespaceTitle: String
  var customDomain: String?
  var siteTitle: String
  var language: String
}

struct LocaleOption: Decodable, Hashable {
  var code: String
  var name: String
}

struct HostInfo: Decodable {
  struct Links: Decodable {
    var authorName: String
    var authorUrl: String
    var repositoryUrl: String
  }
  var version: String
  var config: SafeConfig
  var messages: [String: String]
  var locales: [LocaleOption]
  var links: Links
}

struct SettingsUpdate: Encodable {
  var accountId: String?
  var apiToken: String?
  var workerName: String?
  var r2BucketName: String?
  var kvNamespaceTitle: String?
  var storageMode: String?
  var customDomain: String?
  var siteTitle: String?
  var language: String?
}

struct Account: Decodable, Hashable {
  var id: String
  var name: String
}

struct WorkerDiscovery: Decodable {
  struct Worker: Decodable, Hashable {
    var name: String
    var isConfiguredDefault: Bool?
  }
  var workers: [Worker]
  var subdomain: String?
  var customDomain: String?
}

struct Diagnostics: Decodable {
  struct Service: Decodable {
    var ok: Bool
    var subdomain: String?
    var count: Int?
    var notEnabled: Bool?
    var dashboardUrl: String?
    var error: String?
  }
  var workers: Service
  var kv: Service
  var r2: Service
}

struct LoginResult: Decodable {
  var config: SafeConfig
  var accounts: [Account]
}

struct DeviceSession: Decodable, Equatable {
  var sessionId: String
  var userCode: String
  var verificationUri: String
  var verificationUriComplete: String?
  var interval: Double
}

struct DeviceStatus: Decodable {
  var status: String
  var config: SafeConfig?
  var accounts: [Account]?
  var error: String?
}

enum FileCategory: String, Decodable {
  case image, video, audio, document, archive, code, binary
}

struct StagedFile: Decodable, Identifiable, Equatable {
  var id: String
  var path: String
  var fileName: String
  var size: Int
  var sizeLabel: String
  var typeLabel: String
  var category: FileCategory
  var isEmpty: Bool
  var openedFromOs: Bool
}

struct UploadForm: Codable, Equatable {
  var workerName: String
  var customWorkerMode: Bool
  var slugMode: String
  var autoSlugPreview: String
  var customSlug: String
  var cachePreset: String
  var customCacheHeader: String
  var expirationPreset: String
  var customExpiresLocal: String
  var passwordEnabled: Bool
  var password: String
  var trackingEnabled: Bool
}

struct UploadDescription: Decodable, Equatable {
  var endpointHost = ""
  var previewBase = ""
  var previewSlug = ""
  var showCustomWorkerInput = false
  var workerInvalid = false
  var slugInvalid = false
  var expiresInvalid = false
}

struct UploadResult: Decodable, Identifiable {
  var slug: String
  var fileName: String
  var sizeLabel: String
  var category: FileCategory
  var storageLabel: String
  var publicUrl: String
  var markdown: String
  var passwordProtected: Bool
  var trackingEnabled: Bool
  var r2FallbackUsed: Bool
  var id: String { slug }
}

struct UploadBatch: Decodable {
  var results: [UploadResult]
  var error: String?
}

struct DeployResult: Decodable {
  var workerBaseUrl: String
}

struct HistoryItem: Decodable, Identifiable {
  var key: String
  var slug: String
  var fileName: String
  var category: FileCategory
  var workerName: String?
  var storageLabel: String?
  var publicUrl: String
  var canOpenUrl: Bool
  var sizeLabel: String
  var dateLabel: String
  var expiresLabel: String?
  var expired: Bool
  var passwordProtected: Bool
  var trackingEnabled: Bool
  var id: String { key }
}

struct HistoryPage: Decodable {
  struct Metrics: Decodable {
    var files = 0
    var volumeLabel = ""
    var protected = 0
    var tracked = 0
  }
  var items: [HistoryItem] = []
  var total = 0
  var recentCount = 0
  var metrics = Metrics()
}

struct FileStats: Decodable {
  struct Country: Decodable, Hashable {
    var code: String
    var count: Int
    var share: Double
  }
  struct Access: Decodable, Hashable {
    var country: String
    var dateLabel: String
    var detail: String
  }
  var totalViews: Int
  var lastAccessLabel: String
  var countries: [Country]
  var recent: [Access]
}

struct ShareJob: Decodable, Identifiable, Equatable {
  var id: String
  var fileName: String
  var sizeLabel: String
  var category: FileCategory
  var status: String
  var publicUrl: String?
  var error: String?
  var errorCode: String?
}

struct LaunchRequest: Decodable {
  var share: [String]
  var open: [String]
}

// Events

struct ProgressUpdate: Decodable {
  var taskId: String
  var step: String
}

struct ShareJobsUpdate: Decodable {
  var jobs: [ShareJob]
  var busy: Bool
}

struct ShareFinished: Decodable {
  var clipboardText: String
  var title: String
  var body: String
  var failed: Bool
}

enum HostEvent {
  case progress(ProgressUpdate)
  case openUrl(String)
  case shareJobs(ShareJobsUpdate)
  case shareFinished(ShareFinished)
}
