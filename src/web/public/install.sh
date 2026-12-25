#!/bin/sh
# Installs or updates the CF Drop desktop app on Linux:
#
#   curl -fsSL https://cfdrop.synapair.com/install.sh | sh
#
# Downloads the package of the latest release from GitHub, checks its SHA-256, and installs it with
# apt, dnf, or zypper, which ask for your password. Source: https://github.com/synapair/cfdrop
set -eu

RELEASES="https://github.com/synapair/cfdrop/releases"

fail() {
  echo "$1" >&2
  exit 1
}

has() {
  command -v "$1" > /dev/null 2>&1
}

as_root() {
  if [ "$(id -u)" -eq 0 ]; then
    "$@"
  elif has sudo; then
    sudo "$@"
  else
    fail "This needs administrator rights. Install sudo, or run it as root."
  fi
}

# In a function, so that nothing runs if the download of this script is cut off.
main() {
  [ "$(uname -s)" = Linux ] || fail "This script is for Linux. Other downloads: $RELEASES/latest"
  case "$(uname -m)" in
    x86_64 | amd64) arch=x64 ;;
    aarch64 | arm64) arch=arm64 ;;
    *) fail "CF Drop has no build for $(uname -m)." ;;
  esac
  if has apt-get; then
    format=deb
  elif has dnf || has zypper; then
    format=rpm
  else
    fail "No apt, dnf, or zypper here. Use the .tar.gz from $RELEASES/latest"
  fi
  for tool in curl sha256sum; do
    has "$tool" || fail "Install $tool first."
  done

  file="cfdrop-app-linux-$arch.$format"
  folder=$(mktemp -d)
  trap 'rm -rf "$folder"' EXIT
  # apt reads the package as another user.
  chmod 755 "$folder"
  cd "$folder"

  echo "Downloading $file"
  curl -fL --progress-bar -o "$file" "$RELEASES/latest/download/$file"
  curl -fsSL -o SHA256SUMS.txt "$RELEASES/latest/download/SHA256SUMS.txt"
  grep " $file\$" SHA256SUMS.txt | sha256sum -c - > /dev/null 2>&1 ||
    fail "The download is damaged. Try again."

  echo "Installing. This waits if another installation or an automatic update is running."
  if [ "$format" = deb ]; then
    as_root apt-get -o DPkg::Lock::Timeout=1800 install -y "./$file" ||
      fail "Not installed. CF Drop needs Ubuntu 24.04, Debian 13, or newer."
  elif has dnf; then
    as_root dnf install -y "./$file" || fail "Not installed. CF Drop needs Fedora 40 or newer."
  else
    as_root zypper --non-interactive install --allow-unsigned-rpm "./$file" ||
      fail "Not installed. CF Drop needs GTK 4.14 or newer."
  fi
  echo "Done. Open CF Drop from your apps, or run: cfdrop-app"
}

main
