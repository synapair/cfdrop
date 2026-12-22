// Colors, fonts, and icons. The values come from Generated/Design.swift, which is generated from
// the web UI's styles, so both always match.

import AppKit
import SwiftUI

enum Palette {
  /// A color that follows the window's light or dark appearance. Values are 0xAARRGGBB.
  static func make(light: UInt32, dark: UInt32) -> Color {
    func color(_ argb: UInt32) -> NSColor {
      NSColor(
        srgbRed: CGFloat((argb >> 16) & 0xFF) / 255,
        green: CGFloat((argb >> 8) & 0xFF) / 255,
        blue: CGFloat(argb & 0xFF) / 255,
        alpha: CGFloat(argb >> 24) / 255)
    }
    let (lightColor, darkColor) = (color(light), color(dark))
    return Color(
      nsColor: NSColor(name: nil) { appearance in
        appearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua ? darkColor : lightColor
      })
  }

  static let logo = make(light: 0xFFF4_7D20, dark: 0xFFF4_7D20)
}

enum ThemePreference: String, CaseIterable {
  case system, light, dark

  static var saved: ThemePreference {
    get { UserDefaults.standard.string(forKey: "theme").flatMap(ThemePreference.init) ?? .system }
    set { UserDefaults.standard.set(newValue.rawValue, forKey: "theme") }
  }

  var next: ThemePreference {
    let all = Self.allCases
    return all[(all.firstIndex(of: self)! + 1) % all.count]
  }

  var icon: IconName {
    switch self {
    case .system: return .monitor
    case .light: return .sun
    case .dark: return .moon
    }
  }

  var labelKey: String { "settings.theme\(rawValue.capitalized)" }

  @MainActor func apply() {
    switch self {
    case .system: NSApp.appearance = nil
    case .light: NSApp.appearance = NSAppearance(named: .aqua)
    case .dark: NSApp.appearance = NSAppearance(named: .darkAqua)
    }
  }
}

/// Draws the generated path data (absolute M, L, C, and Z commands only).
struct IconShape: Shape {
  let icon: IconName

  func path(in rect: CGRect) -> Path {
    let (data, box, _) = icon.drawing
    let scale = min(rect.width, rect.height) / box
    var path = Path()
    var tokens = data.split(separator: " ")[...]
    func point() -> CGPoint {
      let x = Double(tokens.removeFirst()) ?? 0
      let y = Double(tokens.removeFirst()) ?? 0
      return CGPoint(x: rect.minX + x * scale, y: rect.minY + y * scale)
    }
    while let command = tokens.popFirst() {
      switch command {
      case "M": path.move(to: point())
      case "L": path.addLine(to: point())
      case "C":
        let (first, second, end) = (point(), point(), point())
        path.addCurve(to: end, control1: first, control2: second)
      default: path.closeSubpath()
      }
    }
    return path
  }
}

struct IconView: View {
  let icon: IconName
  var size: CGFloat = 15

  init(_ icon: IconName, size: CGFloat = 15) {
    self.icon = icon
    self.size = size
  }

  var body: some View {
    let (_, box, stroke) = icon.drawing
    Group {
      if stroke > 0 {
        IconShape(icon: icon).stroke(
          style: StrokeStyle(lineWidth: stroke * size / box, lineCap: .round, lineJoin: .round))
      } else {
        IconShape(icon: icon).fill(style: FillStyle(eoFill: true))
      }
    }
    .frame(width: size, height: size)
    .accessibilityHidden(true)
  }
}

extension Font {
  static func ui(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font {
    .system(size: size, weight: weight)
  }
  static func mono(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font {
    .system(size: size, weight: weight, design: .monospaced)
  }
}
