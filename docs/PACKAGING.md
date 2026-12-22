# Packaging & Distribution Guide

CF Drop (`cfdrop`) is structured so every release tag (`vX.Y.Z`) produces deterministic artifacts and ready-to-publish manifests across major package managers.

## Releasing a Version

```bash
npm run bump -- 1.2.3   # package.json files, lockfile, constants, manifests, CHANGELOG, Worker bundle
npm run check
git commit -am "chore: release v1.2.3"
git tag v1.2.3
git push origin main v1.2.3
```

The release workflow stops right away when the tag and `package.json` differ. Without the bump, the
CLI reports the old version and npm skips the release because that version already exists.

## Release Artifacts Matrix

When `.github/workflows/release.yml` runs on a `v*` tag, it builds and publishes:

| Category | Artifact Filename(s) | Consumers |
| :--- | :--- | :--- |
| **CLI Archives** | `cfdrop-cli-{darwin-arm64,darwin-x64,linux-x64,linux-arm64}.tar.gz`, `cfdrop-cli-windows-x64.zip` | Homebrew Formula, Scoop, WinGet, Arch Linux AUR |
| **Standalone CLI Binaries** | `cfdrop-{darwin-arm64,darwin-x64,linux-x64,linux-arm64}`, `cfdrop-windows-x64.exe` | Direct `curl` / GitHub Releases downloads |
| **Linux System Packages** | `cfdrop_<ver>_{amd64,arm64}.deb`, `cfdrop-<ver>-1.{x86_64,aarch64}.rpm`, `cfdrop_<ver>_{x86_64,aarch64}.apk` | Debian/Ubuntu (`apt`/`dpkg`), Fedora/RHEL (`dnf`/`rpm`), Alpine (`apk`) |
| **Desktop App (macOS)** | `cfdrop-app-darwin-{arm64,x64}.app.zip` (contains `CF Drop.app`), `cfdrop-app-darwin-{arm64,x64}.dmg`. Needs macOS 13 or newer | Homebrew Cask (`brew install --cask`), direct download |
| **Desktop App (Windows)** | `cfdrop-app-windows-{x64,arm64}-setup.exe` (Inno Setup, per user, .NET included; the app adds its Explorer menu entries on first launch and the uninstaller removes them) | Direct download |
| **Desktop App (Linux)** | `cfdrop-app-linux-{x64,arm64}.{deb,rpm,tar.gz}`. Needs GTK 4.14 or newer | Direct download, `apt install ./cfdrop-app-linux-x64.deb` |
| **Checksums & Manifests** | `SHA256SUMS.txt`, `cfdrop-package-manifests.tar.gz` | Checksum verification & automated tap/bucket sync |

---

## Desktop App

The native apps live in [`src/native`](../src/native/README.md). Each one is built on its own OS;
the results go to `src/native/release/`.

```bash
npm run native:mac       # needs the Xcode Command Line Tools
npm run native:windows   # needs the .NET 10 SDK and Inno Setup 6
npm run native:linux     # .tar.gz; also .deb and .rpm when nFPM is installed
```

Add `-- --arch=x64`, `-- --arch=arm64`, or `-- --arch=all` to choose the processor.

The macOS app is ad-hoc signed, which lets it run on Apple Silicon but still triggers a Gatekeeper
warning for downloaded copies. The Windows installer is unsigned, so SmartScreen warns as well.
Shipping without these warnings needs an Apple Developer ID (plus notarization) and a Windows code
signing certificate.

The Finder Quick Action extensions in `src/native/macos/QuickActions` are signed with the App
Sandbox entitlement and embedded in `CF Drop.app/Contents/PlugIns`.

The previous Electron app is still in `src/app` and can be packaged with `npm run package:app`. It
is no longer part of a release and will be removed once the native apps have proven themselves.

---

## Automated Manifest Stamping

After building release artifacts or downloading a release's `SHA256SUMS.txt`, stamp all manifests in one command:

```bash
node scripts/update-package-manifests.mjs \
  --version=1.2.3 \
  --checksums=artifacts/SHA256SUMS.txt
```

Then run `npm run verify` to confirm version parity across every `package.json`, the TypeScript constants, and every package manifest.

---

## Publishing Per Package Manager

### 1. npm (`cfdrop-cli`)

- **Manifest**: [`package.json`](../package.json) (`bin.cfdrop`, `files`, `exports`, `publishConfig`, `prepublishOnly`).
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
