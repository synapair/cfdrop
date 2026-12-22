import AppKit

// A write to a helper process that just stopped must fail with an error, not end the app.
signal(SIGPIPE, SIG_IGN)

MainActor.assumeIsolated {
  let app = NSApplication.shared
  let delegate = AppDelegate()
  app.delegate = delegate
  app.setActivationPolicy(.regular)
  // `run` does not return, which keeps the delegate (a weak reference in NSApplication) alive.
  app.run()
}
