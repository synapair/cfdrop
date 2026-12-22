// The menu bar, in the app's language.

import AppKit

@MainActor
enum MainMenu {
  static func install(model: AppModel, target: AppDelegate) {
    let main = NSMenu()

    func submenu(_ title: String, _ items: [NSMenuItem]) -> NSMenu {
      let menu = NSMenu(title: title)
      items.forEach(menu.addItem)
      let item = NSMenuItem(title: title, action: nil, keyEquivalent: "")
      item.submenu = menu
      main.addItem(item)
      return menu
    }
    func item(
      _ key: String, _ action: Selector?, _ shortcut: String = "",
      _ modifiers: NSEvent.ModifierFlags = .command, target: AnyObject? = nil
    ) -> NSMenuItem {
      let item = NSMenuItem(title: model.t(key), action: action, keyEquivalent: shortcut)
      item.keyEquivalentModifierMask = modifiers
      item.target = target
      return item
    }

    let services = NSMenuItem(title: model.t("menu.services"), action: nil, keyEquivalent: "")
    services.submenu = NSMenu()
    NSApp.servicesMenu = services.submenu
    _ = submenu(
      "CF Drop",
      [
        item("menu.about", #selector(AppDelegate.showAbout), target: target),
        .separator(),
        item("menu.settings", #selector(AppDelegate.showSettings), ",", target: target),
        .separator(),
        services,
        .separator(),
        item("menu.hide", #selector(NSApplication.hide(_:)), "h"),
        item(
          "menu.hideOthers", #selector(NSApplication.hideOtherApplications(_:)), "h",
          [.command, .option]),
        item("menu.showAll", #selector(NSApplication.unhideAllApplications(_:))),
        .separator(),
        item("menu.quit", #selector(NSApplication.terminate(_:)), "q"),
      ])
    _ = submenu(
      model.t("menu.file"),
      [
        item("menu.openFiles", #selector(AppDelegate.chooseFiles), "o", target: target),
        .separator(),
        item("menu.closeWindow", #selector(NSWindow.performClose(_:)), "w"),
      ])
    _ = submenu(
      model.t("menu.edit"),
      [
        item("menu.undo", Selector(("undo:")), "z"),
        item("menu.redo", Selector(("redo:")), "z", [.command, .shift]),
        .separator(),
        item("menu.cut", #selector(NSText.cut(_:)), "x"),
        item("menu.copy", #selector(NSText.copy(_:)), "c"),
        item("menu.paste", #selector(NSText.paste(_:)), "v"),
        item("menu.selectAll", #selector(NSText.selectAll(_:)), "a"),
      ])
    _ = submenu(
      model.t("menu.view"),
      [
        item("nav.upload", #selector(AppDelegate.showUpload), "1", target: target),
        item("nav.history", #selector(AppDelegate.showHistory), "2", target: target),
        item("nav.settings", #selector(AppDelegate.showSettings), "3", target: target),
        .separator(),
        item(
          "menu.fullScreen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
      ])
    NSApp.windowsMenu = submenu(
      model.t("menu.window"),
      [
        item("menu.minimize", #selector(NSWindow.performMiniaturize(_:)), "m"),
        item("menu.zoom", #selector(NSWindow.performZoom(_:))),
        .separator(),
        item("menu.bringAllToFront", #selector(NSApplication.arrangeInFront(_:))),
      ])
    NSApp.helpMenu = submenu(
      model.t("menu.help"),
      [
        item("footer.sourceCode", #selector(AppDelegate.openSourceCode), target: target),
        item("menu.reportIssue", #selector(AppDelegate.reportIssue), target: target),
        .separator(),
        {
          let author = item("", #selector(AppDelegate.openAuthor), target: target)
          author.title = model.info?.links.authorName ?? ""
          return author
        }(),
      ])
    NSApp.mainMenu = main
  }
}
