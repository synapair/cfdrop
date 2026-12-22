// Receives "Share with CF Drop" and "Open in CF Drop" from the Finder Quick Actions.
//
// The extensions (QuickActions/QuickAction.swift) run in the App Sandbox, where launch arguments
// do not reach the app. They post a distributed notification with a JSON message and repeat it
// until it is answered on "<name>.ack.<id>". Web pages cannot post these, unlike a URL scheme.

import Foundation

@MainActor
final class QuickActionListener {
  private static let name = "dev.cfdrop.app.quick-action"
  nonisolated private static let maxFiles = 1000

  struct Message: Decodable, Equatable {
    var id: String
    var action: String
    var paths: [String]

    /// Returns nil for anything but a well-formed request.
    static func parse(_ text: String?) -> Message? {
      guard let text, text.utf8.count <= 1_000_000,
        let message = try? JSONDecoder().decode(Message.self, from: Data(text.utf8)),
        UUID(uuidString: message.id) != nil,
        ["share", "open"].contains(message.action),
        !message.paths.isEmpty, message.paths.count <= maxFiles,
        message.paths.allSatisfy({ $0.hasPrefix("/") && !$0.contains("\0") })
      else { return nil }
      return message
    }
  }

  private var handled = Set<String>()
  private var observer: NSObjectProtocol?

  init(onRequest: @escaping @MainActor (_ action: String, _ paths: [String]) -> Void) {
    let center = DistributedNotificationCenter.default()
    observer = center.addObserver(
      forName: Notification.Name(Self.name), object: nil, queue: .main
    ) { [weak self] notification in
      let text = notification.object as? String
      MainActor.assumeIsolated {
        guard let self, let message = Message.parse(text) else { return }
        center.postNotificationName(
          Notification.Name("\(Self.name).ack.\(message.id)"), object: nil, userInfo: nil,
          deliverImmediately: true)
        if self.handled.insert(message.id).inserted { onRequest(message.action, message.paths) }
      }
    }
  }
}
