class Cfdrop < Formula
  desc "CF Drop — BYOA static file hosting & sharing on Cloudflare Workers, R2, and KV"
  homepage "https://github.com/synapair/cfdrop"
  version "0.2.1"
  license "MIT"

  on_macos do
    if Hardware::CPU.arm?
      url "https://github.com/synapair/cfdrop/releases/download/v#{version}/cfdrop-cli-darwin-arm64.tar.gz"
      sha256 "40467a81bb9edf399902f7e6e3a49dfbaed1fd3469679125f470a90c70a54f2a"
    else
      url "https://github.com/synapair/cfdrop/releases/download/v#{version}/cfdrop-cli-darwin-x64.tar.gz"
      sha256 "6dcc53488104cc3a52894e8d867e9d7903157eb55684da11191b85290c5932c8"
    end
  end

  on_linux do
    if Hardware::CPU.arm?
      url "https://github.com/synapair/cfdrop/releases/download/v#{version}/cfdrop-cli-linux-arm64.tar.gz"
      sha256 "2d18d9125a5ce673456ea1a619f102fc5e74c523f48c178f2f881453aeaa1c65"
    else
      url "https://github.com/synapair/cfdrop/releases/download/v#{version}/cfdrop-cli-linux-x64.tar.gz"
      sha256 "88f60789bd632346e6188821a9a5ba8de96e6f1e0a0769759400cc016694f4ab"
    end
  end

  def install
    bin.install "cfdrop"
  end

  test do
    assert_match "CF Drop (cfdrop) v#{version}", shell_output("#{bin}/cfdrop --version")
  end
end
