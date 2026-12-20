cask "cfdrop" do
  arch arm: "arm64", intel: "x64"

  version "0.2.1"
  sha256 arm:   "0000000000000000000000000000000000000000000000000000000000000000",
         intel: "0000000000000000000000000000000000000000000000000000000000000000"

  url "https://github.com/synapair/cfdrop/releases/download/v#{version}/cfdrop-app-darwin-#{arch}.app.zip"
  name "CF Drop"
  desc "BYOA static file hosting & sharing on Cloudflare Workers, R2, and Workers KV"
  homepage "https://github.com/synapair/cfdrop"

  livecheck do
    url :url
    strategy :github_latest
  end

  app "CF Drop.app"

  zap trash: [
    "~/.config/cfdrop",
  ]
end
