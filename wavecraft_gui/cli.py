#!/usr/bin/env python3
"""CLI entrypoint for WaveCraft with SHA-256-verified 3-OS native binary auto-download."""

from __future__ import annotations

import argparse
import hashlib
import io
import os
import platform
import re
import secrets
import shutil
import stat
import subprocess
import sys
import tarfile
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path

from wavecraft_gui import __version__

REPO = "yangdw2024/WaveCraft"
_SHA_LINE_RE = re.compile(r"^([0-9a-fA-F]{64})\s+\*?(.+)$")


def platform_asset_info(
    sys_name: str | None = None, machine: str | None = None
) -> dict[str, str] | None:
    """Map OS + CPU architecture to the matching GitHub Release prebuilt archive."""
    os_name = (sys_name or platform.system()).lower()
    arch = (machine or platform.machine()).lower()
    is_x64 = arch in ("x86_64", "amd64")
    is_arm64 = arch in ("arm64", "aarch64")

    if os_name == "windows" and is_x64:
        return {"label": "windows-x86_64", "ext": ".zip", "bin": "wavecraft-app.exe"}
    if os_name == "linux" and is_x64:
        return {"label": "linux-x86_64", "ext": ".tar.gz", "bin": "wavecraft-app"}
    if os_name == "darwin" and is_arm64:
        return {"label": "macos-arm64", "ext": ".tar.gz", "bin": "wavecraft-app"}
    if os_name == "darwin" and is_x64:
        return {"label": "macos-x86_64", "ext": ".tar.gz", "bin": "wavecraft-app"}
    return None


def get_cache_root() -> Path:
    custom = os.environ.get("WAVECRAFT_CACHE_DIR", "").strip()
    if custom:
        return Path(custom)
    if platform.system().lower() == "windows":
        local_app = os.environ.get("LOCALAPPDATA", "").strip()
        base = Path(local_app) if local_app else Path.home() / "AppData" / "Local"
        return base / "WaveCraft" / "bin"
    xdg = os.environ.get("XDG_CACHE_HOME", "").strip()
    base = Path(xdg) if xdg else Path.home() / ".cache"
    return base / "wavecraft" / "bin"


def parse_sha256sums(text: str, target_filename: str) -> str | None:
    for raw in text.splitlines():
        m = _SHA_LINE_RE.match(raw.strip())
        if m and Path(m.group(2).strip()).name == target_filename:
            return m.group(1).lower()
    return None


class _HttpsOnlyRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        resolved = urllib.parse.urljoin(req.full_url, newurl)
        if not resolved.startswith("https://"):
            raise ValueError(f"Refusing non-HTTPS redirect: {resolved}")
        return super().redirect_request(req, fp, code, msg, headers, resolved)


def _https_get_bytes(url: str, timeout: float = 30.0) -> bytes:
    if not url.startswith("https://"):
        raise ValueError(f"Refusing non-HTTPS URL: {url}")
    opener = urllib.request.build_opener(_HttpsOnlyRedirectHandler())
    req = urllib.request.Request(
        url, headers={"User-Agent": f"wavecraft-py/{__version__}"}
    )
    with opener.open(req, timeout=timeout) as resp:
        return resp.read()


def _ensure_within(dest_root: Path, member_path: Path) -> None:
    root_resolved = dest_root.resolve()
    target_resolved = member_path.resolve()
    if target_resolved != root_resolved and root_resolved not in target_resolved.parents:
        raise ValueError(f"Refusing unsafe archive path: {member_path}")


def safe_extract_archive(archive_bytes: bytes, ext: str, dest_dir: Path) -> None:
    """Safely extract `.zip` or `.tar.gz` bytes with strict path-traversal protection."""
    dest_dir.mkdir(parents=True, exist_ok=True)
    if ext == ".zip":
        with zipfile.ZipFile(io.BytesIO(archive_bytes)) as zf:
            for info in zf.infolist():
                target = dest_dir / info.filename
                _ensure_within(dest_dir, target)
            zf.extractall(dest_dir)
    elif ext == ".tar.gz":
        with tarfile.open(fileobj=io.BytesIO(archive_bytes), mode="r:gz") as tf:
            for member in tf.getmembers():
                if member.issym() or member.islnk():
                    raise ValueError(f"Refusing symlink inside archive: {member.name}")
                target = dest_dir / member.name
                _ensure_within(dest_dir, target)
            tf.extractall(dest_dir)
    else:
        raise ValueError(f"Unsupported archive extension: {ext}")


def verify_and_extract_native_binary(
    archive_bytes: bytes,
    sums_text: str,
    asset_name: str,
    folder_name: str,
    bin_name: str,
    ext: str,
    cache_dir: Path,
) -> Path:
    expected_sha = parse_sha256sums(sums_text, asset_name)
    if not expected_sha:
        raise ValueError(f"SHA256SUMS.txt does not contain checksum for {asset_name}")
    actual_sha = hashlib.sha256(archive_bytes).hexdigest().lower()
    if actual_sha != expected_sha:
        raise ValueError(
            f"SHA-256 mismatch for {asset_name} (expected {expected_sha}, got {actual_sha})"
        )
    cache_dir.mkdir(parents=True, exist_ok=True)
    final_dir = cache_dir / folder_name
    final_exe = final_dir / bin_name
    if final_exe.is_file():
        return final_exe

    tmp_stage = cache_dir / f".extract_{os.getpid()}_{secrets.token_hex(4)}"
    try:
        safe_extract_archive(archive_bytes, ext, tmp_stage)
        staged_folder = tmp_stage / folder_name
        staged_exe = staged_folder / bin_name
        if not staged_exe.is_file():
            raise FileNotFoundError(f"Extracted archive missing expected binary: {staged_exe}")
        if sys.platform != "win32":
            staged_exe.chmod(staged_exe.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
        if sys.platform == "darwin":
            subprocess.run(
                ["xattr", "-dr", "com.apple.quarantine", str(staged_folder)],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                check=False,
            )
        try:
            os.replace(staged_folder, final_dir)
        except OSError:
            # Concurrent launcher may have populated final_dir already
            if not final_exe.is_file():
                shutil.copytree(staged_folder, final_dir, dirs_exist_ok=True)
    finally:
        shutil.rmtree(tmp_stage, ignore_errors=True)

    if not final_exe.is_file():
        raise FileNotFoundError(f"Extracted archive missing expected binary: {final_exe}")
    return final_exe


def _find_local_binary() -> Path | None:
    pkg_dir = Path(__file__).resolve().parent
    bin_name = "wavecraft-app.exe" if sys.platform == "win32" else "wavecraft-app"
    candidates = [
        pkg_dir / "assets" / bin_name,
        Path.cwd() / "target" / "release" / bin_name,
    ]
    for c in candidates:
        if c.exists() and c.is_file():
            return c
    return None


def _ensure_native_binary() -> Path | None:
    local = _find_local_binary()
    if local is not None:
        return local

    info = platform_asset_info()
    if info is None:
        return None

    folder_name = f"wavecraft-v{__version__}-{info['label']}"
    asset_name = f"{folder_name}{info['ext']}"
    cache_dir = get_cache_root() / __version__ / info["label"]
    cached_exe = cache_dir / folder_name / info["bin"]
    if cached_exe.is_file():
        return cached_exe

    custom_base = os.environ.get("WAVECRAFT_RELEASE_BASE_URL", "").strip().rstrip("/")
    if custom_base:
        if not custom_base.startswith("https://"):
            raise ValueError(f"WAVECRAFT_RELEASE_BASE_URL must use https://: {custom_base}")
        base_url = custom_base
    else:
        base_url = f"https://github.com/{REPO}/releases/download/v{__version__}"
    print(f"[WaveCraft] Fetching native binary {asset_name}...")
    sums_bytes = _https_get_bytes(f"{base_url}/SHA256SUMS.txt", timeout=25.0)
    archive_bytes = _https_get_bytes(f"{base_url}/{asset_name}", timeout=120.0)
    exe_path = verify_and_extract_native_binary(
        archive_bytes=archive_bytes,
        sums_text=sums_bytes.decode("utf-8", errors="replace"),
        asset_name=asset_name,
        folder_name=folder_name,
        bin_name=info["bin"],
        ext=info["ext"],
        cache_dir=cache_dir,
    )
    print(f"[WaveCraft] Verified SHA-256 and cached native binary at {exe_path}")
    return exe_path


def main() -> int:
    parser = argparse.ArgumentParser(
        prog="wavecraft",
        description="WaveCraft v4.1 - Quantum Chemistry Wavefunction Analysis Workbench for Multiwfn 3.8 / 2026.12",
    )
    parser.add_argument("--port", type=int, default=18420, help="HTTP server port (default: 18420)")
    parser.add_argument(
        "--auth-token",
        type=str,
        default=None,
        help="Explicit bootstrap token (#boot=<TOKEN>) for headless / SSH port-forwarding",
    )
    parser.add_argument("--no-open", action="store_true", help="Do not auto-open desktop window")
    parser.add_argument(
        "--self-test",
        action="store_true",
        help="Run built-in Multiwfn compatibility contract self-test and exit",
    )
    parser.add_argument("--version", action="store_true", help="Print version and exit")
    args = parser.parse_args()

    if args.version:
        print(f"wavecraft-gui {__version__}")
        return 0

    binary: Path | None = None
    try:
        binary = _ensure_native_binary()
    except (OSError, ValueError, urllib.error.URLError, tarfile.TarError, zipfile.BadZipFile) as exc:
        print(f"[WaveCraft] Prebuilt binary auto-download failed: {exc}", file=sys.stderr)

    if binary is None:
        if shutil.which("cargo") and (Path.cwd() / "crates" / "wavecraft-core" / "Cargo.toml").exists():
            cmd = ["cargo", "run", "--release", "--bin", "wavecraft-app", "--"]
            if args.self_test:
                cmd.append("--self-test")
            else:
                cmd.extend(["--port", str(args.port)])
                if args.auth_token:
                    cmd.extend(["--auth-token", args.auth_token])
                if args.no_open:
                    cmd.append("--no-open")
            return subprocess.call(cmd)
        print(
            "Error: wavecraft-app binary not found and could not be downloaded from GitHub Releases.\n"
            f"Download manually from https://github.com/{REPO}/releases or build from source with `cargo build --release`.",
            file=sys.stderr,
        )
        return 1

    cmd = [str(binary)]
    if args.self_test:
        cmd.append("--self-test")
    else:
        cmd.extend(["--port", str(args.port)])
        if args.auth_token:
            cmd.extend(["--auth-token", args.auth_token])
        if args.no_open:
            cmd.append("--no-open")

    try:
        return subprocess.call(cmd)
    except KeyboardInterrupt:
        return 0


if __name__ == "__main__":
    sys.exit(main())
