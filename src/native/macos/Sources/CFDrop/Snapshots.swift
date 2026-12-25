#if DEBUG
  // Development only: `CFDROP_SNAPSHOTS=<folder>` draws every screen to PNG files and quits, so
  // the design can be checked without screen recording permission. It also clicks in the title bar and
  // exits with an error if that does not work; `tests/smoke.sh` runs it like that.

  import AppKit

  @MainActor
  enum Snapshots {
    static func runIfRequested(_ delegate: AppDelegate) {
      let environment = ProcessInfo.processInfo.environment
      guard let folder = environment["CFDROP_SNAPSHOTS"] else { return }
      let files = (environment["CFDROP_SNAPSHOT_FILES"] ?? "").split(separator: ":").map(String.init)
      Task {
        await delegate.model.start()
        let clickable = await capture(delegate, into: URL(fileURLWithPath: folder), files: files)
        delegate.model.host.stop()
        exit(clickable ? 0 : 1)
      }
    }

    private static func settle() async { try? await Task.sleep(nanoseconds: 700_000_000) }

    /// The window as it is on the screen. An app may take pictures of its own windows without
    /// permission, but newer SDKs hide the function. Drawing the views into a bitmap instead leaves
    /// out scrolled content on macOS 26.
    private static func picture(of window: NSWindow) -> NSBitmapImageRep? {
      typealias CreateImage = @convention(c) (CGRect, UInt32, UInt32, UInt32) -> Unmanaged<CGImage>?
      guard let symbol = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "CGWindowListCreateImage")
      else { return nil }
      let onlyThisWindow: UInt32 = 1 << 3
      let withoutShadow: UInt32 = 1 << 0
      return unsafeBitCast(symbol, to: CreateImage.self)(
        .null, onlyThisWindow, UInt32(window.windowNumber), withoutShadow
      ).map { NSBitmapImageRep(cgImage: $0.takeRetainedValue()) }
    }

    private static func scrollView(in view: NSView) -> NSScrollView? {
      if let scroll = view as? NSScrollView { return scroll }
      return view.subviews.lazy.compactMap { scrollView(in: $0) }.first
    }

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

    private static func capture(
      _ delegate: AppDelegate, into folder: URL, files: [String]
    ) async -> Bool {
      let model = delegate.model
      guard let window = NSApp.windows.first(where: { $0.title == "CF Drop" }) else {
        print("The main window did not open")
        return false
      }
      func save(_ name: String, of window: NSWindow) async {
        await settle()
        guard let image = picture(of: window) else { return }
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
      // Nothing of a scrolled page may show through the top bar.
      window.setContentSize(NSSize(width: 1140, height: 600))
      model.tab = .upload
      await settle()
      if let view = window.contentView, let scroll = scrollView(in: view) {
        scroll.contentView.scroll(to: NSPoint(x: 0, y: 150))
        scroll.reflectScrolledClipView(scroll.contentView)
      }
      await save("upload-scrolled", of: window)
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
      let tabOpens = model.tab == .history
      await click(window, x: 837, fromTop: TopBar.height / 2)
      let themeChanges = model.theme != theme
      model.theme = theme
      print("Title bar clicks: tab \(tabOpens), theme \(themeChanges)")
      // Events sent by hand skip the system's own handling of the title bar, so also check which
      // view is under the pointer: the drag area belongs in the gaps only.
      var dragged: [Int] = []
      if let frame = window.contentView?.superview {
        dragged = stride(from: 90, to: Int(frame.bounds.width), by: 10).filter { x in
          let point = NSPoint(x: CGFloat(x), y: frame.bounds.height - TopBar.height / 2)
          return frame.hitTest(point).map { String(describing: type(of: $0)) } == "DragView"
        }
      }
      print("Title bar drag area: \(dragged)")
      let gapsDrag = dragged.contains(250) && dragged.contains(780)
      let controlsDrag = dragged.contains { (290...720).contains($0) || (830...1110).contains($0) }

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
      return tabOpens && themeChanges && gapsDrag && !controlsDrag
    }
  }
#endif
