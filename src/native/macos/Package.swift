// swift-tools-version:5.9
import PackageDescription

let package = Package(
  name: "CFDrop",
  platforms: [.macOS(.v13)],
  targets: [
    .executableTarget(name: "CFDrop", path: "Sources/CFDrop")
  ]
)
