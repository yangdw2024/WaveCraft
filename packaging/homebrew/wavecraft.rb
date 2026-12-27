class Wavecraft < Formula
  desc "Rust + Three.js/WebGPU quantum chemistry wavefunction workbench for Multiwfn"
  homepage "https://github.com/yangdw2024/WaveCraft"
  version "4.1.5"
  license "MIT"

  on_macos do
    if Hardware::CPU.arm?
      url "https://github.com/yangdw2024/WaveCraft/releases/download/v4.1.5/wavecraft-v4.1.5-macos-arm64.tar.gz"
      sha256 "0000000000000000000000000000000000000000000000000000000000000000"
    else
      url "https://github.com/yangdw2024/WaveCraft/releases/download/v4.1.5/wavecraft-v4.1.5-macos-x86_64.tar.gz"
      sha256 "0000000000000000000000000000000000000000000000000000000000000000"
    end
  end

  on_linux do
    if Hardware::CPU.intel?
      url "https://github.com/yangdw2024/WaveCraft/releases/download/v4.1.5/wavecraft-v4.1.5-linux-x86_64.tar.gz"
      sha256 "0000000000000000000000000000000000000000000000000000000000000000"
    end
  end

  head "https://github.com/yangdw2024/WaveCraft.git", branch: "main"

  on_system :linux, macos: :ventura_or_newer do
    if build.head?
      depends_on "node" => :build
      depends_on "pnpm" => :build
      depends_on "rust" => :build
    end
  end

  def install
    if build.head?
      system "pnpm", "--dir", "frontend", "install", "--frozen-lockfile"
      system "pnpm", "--dir", "frontend", "run", "build"
      system "cargo", "build", "--release", "--locked", "-p", "wavecraft-app"
      libexec.install "target/release/wavecraft-app"
      (libexec/"frontend").install "frontend/dist"
      (libexec/"scripts").install "scripts/linux_bridge.py", "scripts/remote_cube.py"
    else
      libexec.install "wavecraft-app"
      (libexec/"frontend").install "frontend/dist"
      (libexec/"scripts").install "scripts/linux_bridge.py", "scripts/remote_cube.py"
    end
    chmod 0755, libexec/"wavecraft-app"
    bin.install_symlink libexec/"wavecraft-app" => "wavecraft"
    bin.install_symlink libexec/"wavecraft-app" => "wavecraft-app"
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/wavecraft --version")
    port = free_port
    pid = fork do
      exec bin/"wavecraft", "--port", port.to_s, "--no-open"
    end
    sleep 1.2
    begin
      health = shell_output("curl -fsS http://127.0.0.1:#{port}/api/health")
      assert_match version.to_s, health
    ensure
      Process.kill("TERM", pid)
      Process.wait(pid)
    end
  end
end
