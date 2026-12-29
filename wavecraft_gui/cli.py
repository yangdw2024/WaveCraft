#!/usr/bin/env python3
"""CLI entrypoint for WaveCraft with bundled-wheel preference and resilient 3-OS auto-download."""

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
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path

from wavecraft_gui import __version__

REPO = "yangdw2024/WaveCraft"
_SHA_LINE_RE = re.compile(r"^([0-9a-fA-F]{64})\s+\*?(.+)$")
_CHUNK_BYTES = 128 * 1024
_RETRYABLE_HTTP_CODES = frozenset({408, 429, 500, 502, 503, 504})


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


def _format_bytes(n: int) -> str:
    if n >= 1024 * 1024:
        return f"{n / (1024 * 1024):.1f} MB"
    if n >= 1024:
        return f"{n / 1024:.0f} KB"
    return f"{n} B"


def _download_with_urllib(
    url: str, timeout: float, show_progress: bool, bypass_proxy: bool = False
) -> bytes:
    handlers: list[urllib.request.BaseHandler] = [_HttpsOnlyRedirectHandler()]
    if bypass_proxy:
        handlers.insert(0, urllib.request.ProxyHandler({}))
    opener = urllib.request.build_opener(*handlers)
    req = urllib.request.Request(
        url, headers={"User-Agent": f"wavecraft-py/{__version__}"}
    )
    with opener.open(req, timeout=timeout) as resp:
        total_hdr = resp.headers.get("Content-Length")
        total = int(total_hdr) if total_hdr and total_hdr.isdigit() else 0
        buf = bytearray()
        last_report = 0.0
        while True:
            chunk = resp.read(_CHUNK_BYTES)
            if not chunk:
                break
            buf.extend(chunk)
            now = time.monotonic()
            if show_progress and total >= 256 * 1024 and (now - last_report >= 0.4 or len(buf) >= total):
                pct = min(100.0, len(buf) * 100.0 / total)
                end_ch = "\n" if len(buf) >= total else "\r"
                print(
                    f"[WaveCraft] Downloading: {_format_bytes(len(buf))} / {_format_bytes(total)} ({pct:.0f}%)",
                    end=end_ch,
                    flush=True,
                )
                last_report = now
        if show_progress and total >= 256 * 1024 and last_report > 0 and len(buf) < total:
            print("", flush=True)
        return bytes(buf)


def _download_with_curl(url: str, timeout: float, bypass_proxy: bool = False) -> bytes:
    """Fallback to OS native curl (Schannel on Windows, libcurl TLS on Linux/macOS)."""
    curl_bin = shutil.which("curl.exe" if sys.platform == "win32" else "curl")
    if not curl_bin:
        raise FileNotFoundError("curl executable not found in PATH")
    cmd = [
        curl_bin,
        "--fail",
        "--silent",
        "--show-error",
        "--location",
        "--proto",
        "=https",
        "--proto-redir",
        "=https",
        "--connect-timeout",
        "15",
        "--max-time",
        str(int(max(20.0, timeout))),
        "--retry",
        "2",
        "--retry-delay",
        "1",
        "-A",
        f"wavecraft-py/{__version__}",
    ]
    if bypass_proxy:
        cmd.extend(["--noproxy", "*"])
    cmd.append(url)
    proc = subprocess.run(cmd, capture_output=True, check=False)
    if proc.returncode != 0:
        detail = proc.stderr.decode("utf-8", errors="replace").strip()
        raise OSError(f"curl exited with code {proc.returncode}: {detail}")
    return proc.stdout


def _https_get_bytes(
    url: str, timeout: float = 30.0, retries: int = 3, show_progress: bool = False
) -> bytes:
    """HTTPS GET with retries, streaming progress, OS curl TLS fallback, and direct fallback."""
    if not url.startswith("https://"):
        raise ValueError(f"Refusing non-HTTPS URL: {url}")

    attempts: list[tuple[str, bool]] = []
    for _ in range(max(1, retries)):
        attempts.append(("urllib", False))
    attempts.append(("curl", False))
    attempts.append(("urllib", True))
    attempts.append(("curl", True))

    last_exc: Exception | None = None
    for idx, (mode, bypass_proxy) in enumerate(attempts):
        try:
            if mode == "urllib":
                return _download_with_urllib(
                    url, timeout=timeout, show_progress=show_progress, bypass_proxy=bypass_proxy
                )
            if show_progress:
                via = "direct" if bypass_proxy else "native TLS"
                print(f"[WaveCraft] Retrying download via curl ({via})...", flush=True)
            return _download_with_curl(url, timeout=timeout, bypass_proxy=bypass_proxy)
        except urllib.error.HTTPError as exc:
            last_exc = exc
            if exc.code not in _RETRYABLE_HTTP_CODES:
                raise
        except (OSError, urllib.error.URLError, TimeoutError) as exc:
            last_exc = exc
            err_text = str(exc)
            # If Python OpenSSL fails TLS handshake on the first try, jump straight to curl fallback
            if mode == "urllib" and not bypass_proxy and ("SSL" in err_text or "EOF" in err_text):
                try:
                    if show_progress:
                        print("[WaveCraft] Python TLS failed, retrying via system curl...", flush=True)
                    return _download_with_curl(url, timeout=timeout, bypass_proxy=False)
                except (OSError, ValueError) as curl_exc:
                    last_exc = curl_exc
        if idx < min(retries - 1, len(attempts) - 1):
            time.sleep(min(4.0, 0.8 * (2 ** idx)))

    assert last_exc is not None
    raise last_exc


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


def _replace_with_retry(src: Path, dst: Path, retries: int = 5) -> None:
    """Move staged directory into place with brief retries for Windows Defender scan locks."""
    for attempt in range(retries):
        try:
            os.replace(src, dst)
            return
        except OSError:
            if attempt == retries - 1:
                raise
            time.sleep(0.4 * (attempt + 1))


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
            _replace_with_retry(staged_folder, final_dir)
        except OSError:
            if not final_exe.is_file():
                shutil.copytree(staged_folder, final_dir, dirs_exist_ok=True)
    finally:
        shutil.rmtree(tmp_stage, ignore_errors=True)

    if not final_exe.is_file():
        raise FileNotFoundError(f"Extracted archive missing expected binary: {final_exe}")
    return final_exe


def _find_local_binary() -> Path | None:
    explicit = os.environ.get("WAVECRAFT_BIN", "").strip()
    if explicit:
        ep = Path(explicit)
        if ep.is_file():
            return ep

    pkg_dir = Path(__file__).resolve().parent
    bin_name = "wavecraft-app.exe" if sys.platform == "win32" else "wavecraft-app"
    bundled = pkg_dir / "assets" / bin_name
    if bundled.is_file():
        return bundled

    # Only use workspace release binary when invoked inside a WaveCraft source checkout
    if (Path.cwd() / "crates" / "wavecraft-core" / "Cargo.toml").is_file():
        repo_bin = Path.cwd() / "target" / "release" / bin_name
        if repo_bin.is_file():
            return repo_bin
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
    print(f"[WaveCraft] Fetching native binary {asset_name}...", flush=True)
    sums_bytes = _https_get_bytes(f"{base_url}/SHA256SUMS.txt", timeout=25.0, retries=3)
    archive_bytes = _https_get_bytes(
        f"{base_url}/{asset_name}", timeout=120.0, retries=3, show_progress=True
    )
    exe_path = verify_and_extract_native_binary(
        archive_bytes=archive_bytes,
        sums_text=sums_bytes.decode("utf-8", errors="replace"),
        asset_name=asset_name,
        folder_name=folder_name,
        bin_name=info["bin"],
        ext=info["ext"],
        cache_dir=cache_dir,
    )
    print(f"[WaveCraft] Verified SHA-256 and cached native binary at {exe_path}", flush=True)
    return exe_path


def _pause_if_interactive_windows_error(args: argparse.Namespace) -> None:
    """Keep Windows console open on failure so double-clicking wavecraft-gui.exe shows errors."""
    if sys.platform != "win32":
        return
    if args.no_open or args.self_test or args.version:
        return
    if os.environ.get("WAVECRAFT_NO_PAUSE") == "1":
        return
    try:
        if sys.stdin and sys.stdin.isatty():
            input("\n[WaveCraft] Press Enter to close this window...")
    except (EOFError, OSError):
        pass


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
        print(f"wavecraft-gui {__version__}", flush=True)
        return 0

    binary: Path | None = None
    try:
        binary = _ensure_native_binary()
    except (OSError, ValueError, urllib.error.URLError, tarfile.TarError, zipfile.BadZipFile) as exc:
        print(f"[WaveCraft] Prebuilt binary auto-download failed: {exc}", file=sys.stderr, flush=True)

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
            "\nError: wavecraft-app binary not found and could not be downloaded from GitHub Releases.\n"
            f"  1. Re-run `pip install -U wavecraft-gui` (v{__version__}+ ships bundled Windows/Linux/macOS wheels),\n"
            f"  2. Or download manually from https://github.com/{REPO}/releases/tag/v{__version__},\n"
            "  3. Or set HTTPS_PROXY if your network cannot reach github.com directly.\n",
            file=sys.stderr,
            flush=True,
        )
        _pause_if_interactive_windows_error(args)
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
        rc = subprocess.call(cmd)
    except KeyboardInterrupt:
        return 0
    if rc != 0:
        _pause_if_interactive_windows_error(args)
    return rc


if __name__ == "__main__":
    sys.exit(main())
