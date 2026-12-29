#!/usr/bin/env python3
"""Build platform-bundled PEP 427 PyPI wheels from SHA-256-verified GitHub Release archives.

Keeps `sdist` and `py3-none-any.whl` intact for conda-forge / universal fallback,
while adding self-contained `win_amd64`, `manylinux_2_17_x86_64`, `macosx_11_0_arm64`,
and `macosx_10_12_x86_64` wheels so `pip install -U wavecraft-gui` works offline
via PyPI / regional mirrors with zero runtime GitHub download.
"""

from __future__ import annotations

import argparse
import base64
import csv
import hashlib
import io
import re
import shutil
import tarfile
import tempfile
import zipfile
from pathlib import Path

PLATFORM_SPECS: list[tuple[str, str, str, str]] = [
    ("windows-x86_64", ".zip", "wavecraft-app.exe", "py3-none-win_amd64"),
    ("linux-x86_64", ".tar.gz", "wavecraft-app", "py3-none-manylinux_2_17_x86_64"),
    ("macos-arm64", ".tar.gz", "wavecraft-app", "py3-none-macosx_11_0_arm64"),
    ("macos-x86_64", ".tar.gz", "wavecraft-app", "py3-none-macosx_10_12_x86_64"),
]

_SHA_RE = re.compile(r"^([0-9a-fA-F]{64})\s+\*?(.+)$")


def parse_sha256sums(sums_text: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for raw in sums_text.splitlines():
        m = _SHA_RE.match(raw.strip())
        if m:
            out[Path(m.group(2).strip()).name] = m.group(1).lower()
    return out


def _sha256_b64(data: bytes) -> str:
    digest = hashlib.sha256(data).digest()
    return "sha256=" + base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


def build_platform_wheel(
    base_whl: Path,
    archive_path: Path,
    version: str,
    label: str,
    ext: str,
    bin_name: str,
    wheel_tag: str,
    out_dir: Path,
) -> Path:
    folder_name = f"wavecraft-v{version}-{label}"
    out_whl = out_dir / f"wavecraft_gui-{version}-{wheel_tag}.whl"
    out_dir.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="wc_whl_") as td:
        td_path = Path(td)
        whl_stage = td_path / "whl"
        arc_stage = td_path / "arc"
        whl_stage.mkdir()
        arc_stage.mkdir()

        with zipfile.ZipFile(base_whl, "r") as zf:
            zf.extractall(whl_stage)

        if ext == ".zip":
            with zipfile.ZipFile(archive_path, "r") as zf:
                zf.extractall(arc_stage)
        elif ext == ".tar.gz":
            with tarfile.open(archive_path, "r:gz") as tf:
                tf.extractall(arc_stage)
        else:
            raise ValueError(f"Unsupported archive extension: {ext}")

        src_root = arc_stage / folder_name
        src_bin = src_root / bin_name
        src_dist = src_root / "frontend" / "dist"
        src_scripts = src_root / "scripts"
        if not src_bin.is_file():
            raise FileNotFoundError(f"Archive missing binary: {src_bin}")
        if not (src_dist / "index.html").is_file():
            raise FileNotFoundError(f"Archive missing frontend/dist/index.html: {src_dist}")
        if not (src_scripts / "linux_bridge.py").is_file():
            raise FileNotFoundError(f"Archive missing scripts/linux_bridge.py: {src_scripts}")

        assets_dir = whl_stage / "wavecraft_gui" / "assets"
        if assets_dir.exists():
            shutil.rmtree(assets_dir)
        assets_dir.mkdir(parents=True)
        shutil.copy2(src_bin, assets_dir / bin_name)
        shutil.copytree(src_dist, assets_dir / "frontend" / "dist")
        shutil.copytree(src_scripts, assets_dir / "scripts")

        dist_info = next(whl_stage.glob("wavecraft_gui-*.dist-info"))
        wheel_meta = dist_info / "WHEEL"
        meta_lines = []
        for line in wheel_meta.read_text(encoding="utf-8").splitlines():
            if line.startswith("Root-Is-Purelib:"):
                meta_lines.append("Root-Is-Purelib: false")
            elif line.startswith("Tag:"):
                meta_lines.append(f"Tag: {wheel_tag}")
            else:
                meta_lines.append(line)
        wheel_meta.write_text("\n".join(meta_lines) + "\n", encoding="utf-8")

        record_path = dist_info / "RECORD"
        record_rel = record_path.relative_to(whl_stage).as_posix()

        files = sorted(
            p for p in whl_stage.rglob("*") if p.is_file() and p != record_path
        )
        records: list[tuple[str, str, str]] = []
        with zipfile.ZipFile(out_whl, "w", compression=zipfile.ZIP_DEFLATED) as out_zf:
            for f in files:
                rel = f.relative_to(whl_stage).as_posix()
                data = f.read_bytes()
                zi = zipfile.ZipInfo(rel, date_time=(2026, 1, 1, 0, 0, 0))
                zi.compress_type = zipfile.ZIP_DEFLATED
                if rel == f"wavecraft_gui/assets/{bin_name}" and not bin_name.endswith(".exe"):
                    zi.external_attr = (0o100755 << 16)
                else:
                    zi.external_attr = (0o100644 << 16)
                out_zf.writestr(zi, data)
                records.append((rel, _sha256_b64(data), str(len(data))))

            rec_buf = io.StringIO()
            writer = csv.writer(rec_buf, lineterminator="\n")
            for row in records:
                writer.writerow(row)
            writer.writerow((record_rel, "", ""))
            rec_bytes = rec_buf.getvalue().encode("utf-8")
            rec_zi = zipfile.ZipInfo(record_rel, date_time=(2026, 1, 1, 0, 0, 0))
            rec_zi.compress_type = zipfile.ZIP_DEFLATED
            rec_zi.external_attr = (0o100644 << 16)
            out_zf.writestr(rec_zi, rec_bytes)

    verify_wheel(out_whl, bin_name)
    return out_whl


def verify_wheel(whl_path: Path, bin_name: str) -> None:
    with zipfile.ZipFile(whl_path, "r") as zf:
        names = set(zf.namelist())
    required = {
        f"wavecraft_gui/assets/{bin_name}",
        "wavecraft_gui/assets/frontend/dist/index.html",
        "wavecraft_gui/assets/scripts/linux_bridge.py",
    }
    missing = required - names
    if missing:
        raise ValueError(f"{whl_path.name} missing required entries: {sorted(missing)}")
    bad = [n for n in names if "frontend_dist" in n]
    if bad:
        raise ValueError(f"{whl_path.name} contains forbidden frontend_dist paths: {bad[:3]}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--version", required=True, help="Release version (without leading v)")
    parser.add_argument("--base-wheel", type=Path, required=True, help="Pure-Python py3-none-any.whl")
    parser.add_argument("--release-dir", type=Path, required=True, help="Dir containing release archives + SHA256SUMS.txt")
    parser.add_argument("--out-dir", type=Path, required=True, help="Output directory for platform wheels")
    args = parser.parse_args()

    sums_file = args.release_dir / "SHA256SUMS.txt"
    sums_map = parse_sha256sums(sums_file.read_text(encoding="utf-8"))

    for label, ext, bin_name, wheel_tag in PLATFORM_SPECS:
        archive_name = f"wavecraft-v{args.version}-{label}{ext}"
        archive_path = args.release_dir / archive_name
        if not archive_path.is_file():
            print(f"[SKIP] Missing archive {archive_name}")
            continue
        expected = sums_map.get(archive_name)
        actual = hashlib.sha256(archive_path.read_bytes()).hexdigest().lower()
        if not expected or actual != expected:
            raise ValueError(f"SHA-256 verification failed for {archive_name}: expected={expected}, actual={actual}")
        whl = build_platform_wheel(
            base_whl=args.base_wheel,
            archive_path=archive_path,
            version=args.version,
            label=label,
            ext=ext,
            bin_name=bin_name,
            wheel_tag=wheel_tag,
            out_dir=args.out_dir,
        )
        print(f"[OK] Built & verified {whl.name} ({whl.stat().st_size / (1024*1024):.2f} MB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
