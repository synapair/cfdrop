# Packaging & Distribution Guide

CF Drop (`cfdrop`) is structured so every release tag (`vX.Y.Z`) produces deterministic artifacts and ready-to-publish manifests across major package managers.

## Release Artifacts Matrix

When `.github/workflows/release.yml` runs on a `v*` tag, it builds and publishes:

| Category | Artifact Filename(s) | Consumers |
| :--- | :--- | :--- |
| **CLI Archives** | `cfdrop-cli-{darwin-arm64,darwin-x64,linux-x64,linux-arm64}.tar.gz`, `cfdrop-cli-windows-x64.zip` | Homebrew Formula, Scoop, WinGet, Arch Linux AUR |
| **Standalone CLI Binaries** | `cfdrop-{darwin-arm64,darwin-x64,linux-x64,linux-arm64}`, `cfdrop-windows-x64.exe` | Direct `curl` / GitHub Releases downloads |
| **Linux System Packages** | `cfdrop_<ver>_linux_{amd64,arm64}.{deb,rpm,apk}` | Debian/Ubuntu (`apt`/`dpkg`), Fedora/RHEL (`dnf`/`rpm`), Alpine (`apk`) |
| **Desktop App (macOS)** | `cfdrop-app-darwin-{arm64,x64}.app.zip` (contains `CF Drop.app`), `cfdrop-app-darwin-{arm64,x64}.dmg` | Homebrew Cask (`brew install --cask`), direct download |
| **Desktop App (Windows)** | `cfdrop-app-windows-{x64,arm64}-setup.exe` (NSIS installer; the app adds its Explorer menu entries on first launch and the uninstaller removes them) | Direct download |
| **Desktop App (Linux)** | `cfdrop-app-linux-{x64,arm64}.{AppImage,deb}` | Direct download, `apt install ./cfdrop-app-linux-x64.deb` |
| **Checksums & Manifests** | `SHA256SUMS.txt`, `cfdrop-package-manifests.tar.gz` | Checksum verification & automated tap/bucket sync |

---

## Desktop App (Electron)

The desktop app in `src/app` is packaged with [electron-builder](https://www.electron.build/) using
[`src/app/electron-builder.yml`](../src/app/electron-builder.yml). The release workflow runs it on
macOS, Windows, and Linux runners. To build locally for the current OS:

```bash
npm run package:app          # installers and archives in src/app/release/
npm run package:app -- --dir # unpacked app only, faster for testing
```

The macOS build is ad-hoc signed, which lets it run on Apple Silicon but still triggers a
Gatekeeper warning for downloaded copies. To ship a Developer ID-signed and notarized build,
follow the comments in `electron-builder.yml` and add the signing secrets to the release workflow.

On macOS, `npm run build` (in `src/app`) also compiles the Finder Quick Action extensions in
`src/app/native/macos` with `swiftc`, so the Xcode Command Line Tools are needed
(`xcode-select --install`; GitHub's macOS runners have them). They are signed ad hoc with the
App Sandbox entitlement and embedded in `CF Drop.app/Contents/PlugIns`.

When packaging on a Mac from a folder that `codesign` cannot write extended attributes to (for
example a network or VM share), point the output to a local folder:
`npm run package:app -- --mac dir -c.directories.output=$HOME/Desktop/cfdrop-build`.

---

## Automated Manifest Stamping

After building release artifacts or downloading a release's `SHA256SUMS.txt`, stamp all manifests in one command:

```bash
node scripts/update-package-manifests.mjs \
  --version=0.2.0 \
  --checksums=artifacts/SHA256SUMS.txt
```

Then run `npm run verify` to confirm version parity across every `package.json`, the TypeScript constants, and every package manifest.

---

## Publishing Per Package Manager

### 1. npm (`cfdrop`)

- **Manifest**: [`package.json`](../package.json) (`bin.cfdrop`, `files`, `exports`, `publishConfig.provenance = true`, `prepublishOnly`).
- **Dry-run verification**:
  ```bash
  npm pack --dry-run
  ```
- **Automated CI publish**: Configure `NPM_TOKEN` in GitHub repository secrets. `.github/workflows/release.yml` automatically runs `npm publish --provenance --access public` with OIDC provenance (`id-token: write`) on `v*` tags.

### 2. Homebrew Formula & Cask (`synapair/homebrew-tap`)

- **Formula** (`cfdrop` CLI for macOS & Linux): [`packaging/homebrew/cfdrop.rb`](../packaging/homebrew/cfdrop.rb) -> copy to `Formula/cfdrop.rb` in `synapair/homebrew-tap`.
- **Cask** (`CF Drop.app` native macOS app): [`packaging/homebrew/Casks/cfdrop.rb`](../packaging/homebrew/Casks/cfdrop.rb) -> copy to `Casks/cfdrop.rb` in `synapair/homebrew-tap`.
- **User install**:
  ```bash
  brew install synapair/tap/cfdrop
  brew install --cask synapair/tap/cfdrop
  ```

### 3. Scoop (`Windows`)

- **Manifest**: [`packaging/scoop/cfdrop.json`](../packaging/scoop/cfdrop.json) (includes `checkver` and `autoupdate` wired to `SHA256SUMS.txt`).
- Copy `cfdrop.json` into `bucket/cfdrop.json` in `synapair/scoop-bucket` (or submit to `ScoopInstaller/Main`).

### 4. WinGet (`microsoft/winget-pkgs`)

- **Manifests** (v1.6.0 multi-file format):
  - [`packaging/winget/synapair.cfdrop.yaml`](../packaging/winget/synapair.cfdrop.yaml)
  - [`packaging/winget/synapair.cfdrop.installer.yaml`](../packaging/winget/synapair.cfdrop.installer.yaml)
  - [`packaging/winget/synapair.cfdrop.locale.en-US.yaml`](../packaging/winget/synapair.cfdrop.locale.en-US.yaml)
- Submit under `manifests/s/synapair/cfdrop/<version>/` in `microsoft/winget-pkgs` (or validate locally with `winget validate --manifest packaging/winget`).

### 5. Arch Linux AUR (`cfdrop-bin`)

- **Manifests**: [`packaging/aur/PKGBUILD`](../packaging/aur/PKGBUILD) and [`packaging/aur/.SRCINFO`](../packaging/aur/.SRCINFO).
- Supports both `x86_64` and `aarch64`. Push both files to `ssh://aur@aur.archlinux.org/cfdrop-bin.git`.

### 6. Debian / Ubuntu (`.deb`), Fedora / RHEL (`.rpm`), Alpine (`.apk`)

- **Manifest**: [`packaging/nfpm/nfpm.yaml`](../packaging/nfpm/nfpm.yaml).
- Built automatically in `.github/workflows/release.yml`, or locally via [nFPM](https://nfpm.goreleaser.com/):
  ```bash
  NFPM_ARCH=amd64 NFPM_BIN=./dist/bin/cfdrop-linux-x64 \
    nfpm package -f packaging/nfpm/nfpm.yaml -p deb -t dist/bin/
  ```

### 7. Nix / NixOS (`flake.nix`)

- **Manifest**: [`flake.nix`](../flake.nix).
- Zero-dependency source derivation wrapping `src/cli/index.ts` on `nodejs_22` across `x86_64-linux`, `aarch64-linux`, `x86_64-darwin`, and `aarch64-darwin`:
  ```bash
  nix run github:synapair/cfdrop -- --version
  nix profile install github:synapair/cfdrop
  ```
