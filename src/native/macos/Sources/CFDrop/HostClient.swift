// Runs cfdrop-host, the helper process with CF Drop's shared core, and talks to it over
// stdin/stdout: one JSON object per line (see src/native/host/protocol.ts).

import Foundation

struct HostError: LocalizedError {
  let message: String
  var errorDescription: String? { message }
}

struct NoParams: Encodable {}

/// Used for calls whose result does not matter.
struct Ignored: Decodable {
  init(from decoder: Decoder) throws {}
}

@MainActor
final class HostClient {
  var onEvent: ((HostEvent) -> Void)?
  /// Shown when the helper stops in the middle of a call.
  var stoppedMessage = "CF Drop's helper process stopped. Please try again."

  private var process: Process?
  private var input: FileHandle?
  private var pending: [Int: CheckedContinuation<Data, Error>] = [:]
  private var nextID = 1

  /// `CFDROP_HOST` overrides the bundled helper during development.
  private static var executableURL: URL {
    if let path = ProcessInfo.processInfo.environment["CFDROP_HOST"] {
      return URL(fileURLWithPath: path)
    }
    return Bundle.main.bundleURL.appendingPathComponent("Contents/MacOS/cfdrop-host")
  }

  func call<Result: Decodable>(
    _ method: String, _ params: some Encodable = NoParams(), as type: Result.Type = Result.self
  ) async throws -> Result {
    let input = try startIfNeeded()
    let id = nextID
    nextID += 1
    var line = try JSONEncoder().encode(Request(id: id, method: method, params: params))
    line.append(0x0A)
    let reply: Data = try await withCheckedThrowingContinuation { continuation in
      pending[id] = continuation
      do {
        try input.write(contentsOf: line)
      } catch {
        pending.removeValue(forKey: id)?.resume(throwing: HostError(message: stoppedMessage))
      }
    }
    return try JSONDecoder().decode(Reply<Result>.self, from: reply).data
  }

  /// Closing stdin makes the helper exit.
  func stop() {
    try? input?.close()
    input = nil
  }

  private struct Request<Params: Encodable>: Encodable {
    let id: Int
    let method: String
    let params: Params
  }
  private struct Reply<Payload: Decodable>: Decodable { let data: Payload }
  private struct Header: Decodable {
    var id: Int?
    var ok: Bool?
    var error: String?
    var event: String?
  }

  /// Starts the helper on first use, and again if it stopped.
  private func startIfNeeded() throws -> FileHandle {
    if let input, process?.isRunning == true { return input }

    let process = Process()
    process.executableURL = Self.executableURL
    let stdin = Pipe()
    let stdout = Pipe()
    process.standardInput = stdin
    process.standardOutput = stdout

    let lines = LineBuffer()
    stdout.fileHandleForReading.readabilityHandler = { [weak self] handle in
      let data = handle.availableData
      if data.isEmpty {
        handle.readabilityHandler = nil
        return
      }
      let complete = lines.append(data)
      guard !complete.isEmpty else { return }
      DispatchQueue.main.async {
        MainActor.assumeIsolated { complete.forEach { self?.receive($0) } }
      }
    }
    process.terminationHandler = { [weak self] stopped in
      DispatchQueue.main.async {
        MainActor.assumeIsolated { self?.hostStopped(stopped) }
      }
    }
    do {
      try process.run()
    } catch {
      throw HostError(message: stoppedMessage)
    }
    self.process = process
    input = stdin.fileHandleForWriting
    return stdin.fileHandleForWriting
  }

  private func hostStopped(_ stopped: Process) {
    guard stopped === process else { return }
    process = nil
    input = nil
    let waiting = pending.values
    pending = [:]
    waiting.forEach { $0.resume(throwing: HostError(message: stoppedMessage)) }
  }

  private func receive(_ line: Data) {
    let decoder = JSONDecoder()
    guard let header = try? decoder.decode(Header.self, from: line) else { return }
    if let id = header.id {
      guard let continuation = pending.removeValue(forKey: id) else { return }
      if header.ok == true {
        continuation.resume(returning: line)
      } else {
        continuation.resume(throwing: HostError(message: header.error ?? stoppedMessage))
      }
      return
    }
    func payload<T: Decodable>(_ type: T.Type) -> T? {
      try? decoder.decode(Reply<T>.self, from: line).data
    }
    switch header.event {
    case "progress": payload(ProgressUpdate.self).map { onEvent?(.progress($0)) }
    case "openUrl": payload([String: String].self)?["url"].map { onEvent?(.openUrl($0)) }
    case "shareJobs": payload(ShareJobsUpdate.self).map { onEvent?(.shareJobs($0)) }
    case "shareFinished": payload(ShareFinished.self).map { onEvent?(.shareFinished($0)) }
    default: break
    }
  }
}

/// Splits the helper's output into lines. Only used from the pipe's serial read handler.
private final class LineBuffer: @unchecked Sendable {
  private var buffer = Data()

  func append(_ data: Data) -> [Data] {
    buffer.append(data)
    var lines: [Data] = []
    while let newline = buffer.firstIndex(of: 0x0A) {
      lines.append(buffer.subdata(in: buffer.startIndex..<newline))
      buffer.removeSubrange(buffer.startIndex...newline)
    }
    return lines
  }
}
