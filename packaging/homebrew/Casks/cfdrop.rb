cask "cfdrop" do
  arch arm: "arm64", intel: "x64"

  version "0.2.1"
  sha256 arm:   "8554b29c4a9d75e74c1dae6c1268dac363906d4478809d7790ad7afc7e6096e6",
         intel: "c364936b7c42b2d6aebe4e2398f6c46e931728284488598121acf2e38b201442"

  url "https://github.com/synapair/cfdrop/releases/download/v#{version}/cfdrop-app-darwin-#{arch}.app.zip"
  name "CF Drop"
  desc "Share files from your own Cloudflare account"
  homepage "https://github.com/synapair/cfdrop"

  livecheck do
    url :url
    strategy :github_latest
  end

  depends_on macos: ">= :ventura"

  app "CF Drop.app"

  # The Services entries were created by versions before the native app.
  zap trash: [
    "~/.config/cfdrop",
    "~/Library/Application Support/CF Drop",
    "~/Library/Preferences/dev.cfdrop.app.plist",
    "~/Library/Services/CF Drop - Open.workflow",
    "~/Library/Services/CF Drop - Share.workflow",
  ]
end
