#if DEBUG
  // Development only: `CFDROP_SNAPSHOTS=<folder>` draws every screen to PNG files and quits, so
  // the design can be checked without screen recording permission.

  import AppKit

  @MainActor
  enum Snapshots {
    static func runIfRequested(_ delegate: AppDelegate) {
      let environment = ProcessInfo.processInfo.environment
      guard let folder = environment["CFDROP_SNAPSHOTS"] else { return }
      let files = (environment["CFDROP_SNAPSHOT_FILES"] ?? "").split(separator: ":").map(String.init)
      Task {
        await delegate.model.start()
        await capture(delegate, into: URL(fileURLWithPath: folder), files: files)
        NSApp.terminate(nil)
      }
    }

    private static func settle() async { try? await Task.sleep(nanoseconds: 700_000_000) }

    /// Clicks through the window, as the mouse would, without Accessibility permission.
    private static func click(_ window: NSWindow, x: CGFloat, fromTop: CGFloat) async {
      let location = NSPoint(x: x, y: window.frame.height - fromTop)
      for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
        guard
          let event = NSEvent.mouseEvent(
            with: type, location: location, modifierFlags: [],
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
            context: nil, eventNumber: 0, clickCount: 1, pressure: 1)
        else { return }
        NSApp.sendEvent(event)
      }
      await settle()
    }

    private static func capture(_ delegate: AppDelegate, into folder: URL, files: [String]) async {
      let model = delegate.model
      guard let window = NSApp.windows.first(where: { $0.title == "CF Drop" }) else { return }
      func save(_ name: String, of window: NSWindow) async {
        await settle()
        // The frame view includes the title bar and its buttons.
        guard let view = window.contentView?.superview,
          let image = view.bitmapImageRepForCachingDisplay(in: view.bounds)
        else { return }
        view.cacheDisplay(in: view.bounds, to: image)
        try? image.representation(using: .png, properties: [:])?
          .write(to: folder.appendingPathComponent("\(name).png"))
      }
      let theme = model.theme
      for appearance in [ThemePreference.light, .dark] {
        appearance.apply()
        for (label, size) in [
          ("wide", NSSize(width: 1140, height: 1000)), ("narrow", NSSize(width: 780, height: 1000)),
        ] {
          window.setContentSize(size)
          for tab in AppTab.allCases {
            model.tab = tab
            await save("\(tab.rawValue)-\(label)-\(appearance.rawValue)", of: window)
          }
        }
      }
      ThemePreference.light.apply()
      window.setContentSize(NSSize(width: 1140, height: 1180))
      if !files.isEmpty {
        model.addFiles(files.map { URL(fileURLWithPath: $0) }, openedFromOs: true)
        model.form?.slugMode = "custom"
        model.form?.customSlug = "docs/a b"
        model.form?.expirationPreset = "custom"
        model.form?.passwordEnabled = true
        await save("upload-files", of: window)
      }

      // The tabs sit in the title bar area, where the system could swallow clicks.
      window.setContentSize(NSSize(width: 1140, height: 780))
      model.tab = .upload
      await settle()
      await click(window, x: 480, fromTop: TopBar.height / 2)
      print("Title bar click opens History: \(model.tab == .history)")
      // Events sent by hand skip the system's own handling of the title bar, so also check which
      // view is under the pointer: the drag area belongs in the gaps only.
      if let frame = window.contentView?.superview {
        let dragged = stride(from: CGFloat(90), to: frame.bounds.width, by: 10).filter { x in
          let point = NSPoint(x: x, y: frame.bounds.height - TopBar.height / 2)
          return frame.hitTest(point).map { String(describing: type(of: $0)) } == "DragView"
        }
        print("Title bar drag area: \(dragged.map { Int($0) })")
      }

      if let item = model.history.items.first {
        model.dialog = .delete(slug: item.slug, fileName: item.fileName)
        model.toast(model.t("common.copied"), .success)
        await save("dialog", of: window)
        model.dialog = nil
      }
      if !files.isEmpty {
        delegate.share(files)
        await settle()
        if let share = delegate.shareWindow { await save("share", of: share) }
      }
      theme.apply()
    }
  }
#endif
