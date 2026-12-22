# CF Drop Desktop (native apps)

One native app per OS, all drawing the same design on top of one shared core.

```
src/native/
|-- host/                   # cfdrop-host: runs src/core for the apps, JSON lines over stdin/stdout
|   |-- protocol.ts         # The contract: every method and event
|   `-- host.ts             # Their implementation
|-- macos/                  # SwiftUI (macOS 13+)
|   `-- QuickActions/       # Finder right-click extensions
|-- windows/                # WPF on .NET 10 (Windows 10 1809+)
|-- linux/                  # GTK 4.14+ with Python
|-- scripts/                # Builds and packaging, design token generator
`-- tests/                  # Tests of the shared part
```

The apps only draw. Sizes, dates, validation, URL previews, filtering, and the texts in all seven
languages come from the host, so a change there reaches every OS. Colors and icons are generated
from the web UI (`src/ui`) with `npm run native:design`; a test fails when they are out of date.

## Commands

| Command | What it does |
| :--- | :--- |
| `npm run native:mac -- --run` | Build the Mac app and start it. |
| `npm run native:mac` / `native:windows` / `native:linux` | Build the packages for that OS into `release/`. |
| `npm run native:design` | Regenerate colors and icons after changing them in `src/ui`. |
| `npm run test:native` | Test the shared part. |
| `xvfb-run python3 src/native/linux/tests/test_app.py` | Run the real Linux app on a virtual display. |

## Adding something to all three apps

1. Declare the method in `host/protocol.ts` and implement it in `host/host.ts`.
2. Call it from `AppModel.swift`, `AppModel.cs`, and `model.py`.
3. Draw it in the view files, which are named and ordered alike: upload, history, settings, share.

## Right-click sharing

"Share with CF Drop" uploads the selected files with the default settings, copies the links, and
notifies. "Open in CF Drop" stages them in the main window.

| OS | How | Hands the files to the app |
| :--- | :--- | :--- |
| macOS | Finder Quick Action extensions in `Contents/PlugIns` | Distributed notification, repeated until the app answers (the App Sandbox drops launch arguments) |
| Windows | `HKCU\Software\Classes\*\shell\CFDrop.{Share,Open}`, written by the installed app, removed by the uninstaller | `cfdrop-app [--share] <files>`; a named pipe reaches the running app |
| Linux | Nautilus scripts, Nemo actions, Dolphin service menu under `~/.local/share` | `cfdrop-app [--share] <files>`; GApplication reaches the running app |
