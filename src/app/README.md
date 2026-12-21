# CF Drop desktop app

Electron app for macOS, Windows, and Linux. The screens come from the shared React UI
(`src/ui`), and all Cloudflare work is done by the shared TypeScript core (`src/core`), the same
code the CLI runs.

## Layout

```text
src/app/
├── electron/                 # Main process and preload (Node.js side)
│   ├── main.ts               # Entry point: single instance, app lifecycle, files from the OS
│   ├── launch-args.ts        # Command line: files to open, or `--share` files to upload now
│   ├── quick-share.ts        # "Share with CF Drop": batch, upload, copy links, notify
│   ├── shell-integration.ts  # Right-click menu entries for Finder, Explorer, and Linux file managers
│   ├── window.ts             # Main and share windows, and their security settings
│   ├── menu.ts               # Application menu
│   ├── ipc-contract.ts       # Typed list of every call the UI can make (shared with the renderer)
│   ├── ipc.ts                # Implements those calls, mostly by forwarding to src/core
│   ├── preload.ts            # Exposes the calls to the page as window.cfdrop
│   ├── opened-files.ts       # Turns "Open With" / Dock / context menu paths into upload entries
│   └── paths.ts              # Build output locations and URL checks
├── src/                      # Renderer (browser side)
│   ├── main.tsx              # Main window: mounts <CfDropApp> from @cfdrop/ui
│   ├── desktop-adapter.ts    # CfDropAdapter implemented on window.cfdrop
│   └── share/                # The small "Share with CF Drop" window (share.html)
├── public/theme-init.js      # Sets light/dark before first paint
├── native/macos/             # Finder Quick Action extensions (Swift), built into Contents/PlugIns
├── packaging/app-icon.svg    # Icon source: edit it, then run `npm run icons`
├── build/                    # Generated icons and the Windows installer script (electron-builder resources)
├── tests/                    # node --test unit tests
├── electron-builder.yml      # Packaging for each OS
├── vite.config.ts            # Renderer build (+ Content Security Policy for production)
└── scripts/
    ├── build-electron.mjs    # Bundles electron/ with esbuild into out/
    ├── build-mac-extensions.mjs # Compiles and signs the Quick Action extensions (macOS only)
    ├── build-icons.mjs       # Regenerates build/icon.* from packaging/app-icon.svg
    └── dev.mjs               # Vite dev server + Electron with restart on change
```

## Commands

Run from the repository root:

| Command | What it does |
| :--- | :--- |
| `npm run dev:app` | Start the app with hot reload for the UI; the main process restarts on change. |
| `npm run app` | Build everything into `out/` and launch it. |
| `npm run package:app` | Build installers for the current OS into `release/`. |
| `npm run test:app` | Run the unit tests in `tests/`. |

## Right-click integration

"Share with CF Drop" uploads the selected files at once with the default settings, copies the
links, and notifies. "Open in CF Drop" stages them in the main window.

| OS | How | Hands the files to the app |
| :--- | :--- | :--- |
| macOS | Finder Quick Action extensions in `Contents/PlugIns` (`native/macos/QuickAction.swift`), titled in the system language | Distributed notification `dev.cfdrop.app.quick-action` (see `parseQuickActionMessage`) |
| Windows | `HKCU\Software\Classes\*\shell\CFDrop.{Share,Open}`, written on launch in the app's language; removed by the uninstaller | `cfdrop-app [--share] <files>` |
| Linux | Nautilus scripts, Nemo actions, and a Dolphin service menu under `~/.local/share`, in the app's language | `cfdrop-app [--share] <files>` |

On macOS the extensions run in the App Sandbox, where launch arguments do not reach the app, so
they message it instead: they start CF Drop hidden if it is not running (so only the share
window appears), then repeat the message until the app answers. Web pages cannot send these
messages, which is why there is no URL scheme.

On Windows and Linux a second launch hands its arguments to the running app (single instance),
so files selected together arrive as one batch. To try the Windows and Linux entries from a
development build, start it with `CFDROP_SHELL_INTEGRATION=1`. The macOS extensions exist only
in packaged builds (`npm run package -- --mac dir`), which need the Xcode Command Line Tools.

## Adding a call from the UI to the main process

1. Add the method to `DesktopRpc` in `electron/ipc-contract.ts`.
2. Implement it in `createHandlers()` in `electron/ipc.ts`.
3. Call it with `bridge.invoke("yourMethod", ...)` in `src/desktop-adapter.ts`.

TypeScript checks that all three agree (`npm run typecheck:all`).

## Security

The page runs with `contextIsolation`, `sandbox`, and no Node.js access. It can only call the
methods listed in `ipc-contract.ts`, and `ipc.ts` rejects calls from any page other than the
app's own. External links open in the default browser, navigation away from the app is blocked,
and every permission request (camera, notifications, and so on) is denied.
