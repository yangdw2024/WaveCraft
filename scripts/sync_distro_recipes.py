#!/usr/bin/env python3
"""Synchronize and validate WaveCraft conda-forge (rattler-build) & Homebrew recipes.

Modes:
1. `--check`: Verify version alignment and structural rules across:
   - `packaging/conda-forge/recipe.yaml` (CEP-13 / rattler-build v1 noarch PyPI recipe)
   - `packaging/conda-forge/native-recipe.yaml` (rattler-build v1 native Rust+Frontend recipe)
   - `packaging/homebrew/wavecraft.rb` (Homebrew Formula for macOS arm64/x86_64 + Linux x86_64)
2. `--stamp-release --sha256sums <SHA256SUMS.txt> --out-dir <dist>`:
   Inject real release tarball SHA-256 digests into `dist/wavecraft.rb` so users can run:
   `brew install https://github.com/yangdw2024/WaveCraft/releases/latest/download/wavecraft.rb`
"""

from __future__ import annotations

import argparse
import hashlib
import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
CONDA_PYPI_RECIPE = REPO_ROOT / "packaging" / "conda-forge" / "recipe.yaml"
CONDA_NATIVE_RECIPE = REPO_ROOT / "packaging" / "conda-forge" / "native-recipe.yaml"
HOMEBREW_FORMULA = REPO_ROOT / "packaging" / "homebrew" / "wavecraft.rb"

_SHA_LINE_RE = re.compile(r"^([0-9a-fA-F]{64})\s+\*?(.+)$")


def read_canonical_version(root: Path = REPO_ROOT) -> str:
    cargo_txt = (root / "Cargo.toml").read_text(encoding="utf-8")
    m = re.search(r'^version\s*=\s*"([^"]+)"', cargo_txt, re.M)
    if not m:
        raise RuntimeError("Could not extract workspace version from Cargo.toml")
    return m.group(1)


def parse_sha256sums_map(sums_text: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for raw in sums_text.splitlines():
        m = _SHA_LINE_RE.match(raw.strip())
        if m:
            out[Path(m.group(2).strip()).name] = m.group(1).lower()
    return out


def sync_recipe_versions(version: str, pypi_sdist_sha256: str | None = None) -> None:
    for recipe_path in (CONDA_PYPI_RECIPE, CONDA_NATIVE_RECIPE):
        txt = recipe_path.read_text(encoding="utf-8")
        txt = re.sub(r'(^\s*version:\s*)"[^"]+"', rf'\1"{version}"', txt, flags=re.M)
        if pypi_sdist_sha256 and recipe_path == CONDA_PYPI_RECIPE:
            txt = re.sub(
                r'(^\s*sha256:\s*)"?[0-9a-fA-F]{64}"?',
                rf'\1{pypi_sdist_sha256.lower()}',
                txt,
                flags=re.M,
            )
        recipe_path.write_text(txt, encoding="utf-8")

    rb = HOMEBREW_FORMULA.read_text(encoding="utf-8")
    rb = re.sub(r'(^\s*version\s+)"[^"]+"', rf'\1"{version}"', rb, flags=re.M)
    rb = re.sub(
        r"/releases/download/v[0-9]+\.[0-9]+\.[0-9]+/wavecraft-v[0-9]+\.[0-9]+\.[0-9]+-",
        f"/releases/download/v{version}/wavecraft-v{version}-",
        rb,
    )
    HOMEBREW_FORMULA.write_text(rb, encoding="utf-8")


def render_stamped_homebrew_formula(
    formula_text: str, version: str, sums_map: dict[str, str]
) -> str:
    required = {
        "macos-arm64": f"wavecraft-v{version}-macos-arm64.tar.gz",
        "macos-x86_64": f"wavecraft-v{version}-macos-x86_64.tar.gz",
        "linux-x86_64": f"wavecraft-v{version}-linux-x86_64.tar.gz",
    }
    out = formula_text
    for label, fname in required.items():
        digest = sums_map.get(fname)
        if not digest:
            raise ValueError(f"Missing SHA-256 entry for {fname} ({label}) in SHA256SUMS.txt")
        pattern = re.compile(
            rf'(url\s+"[^"]*{re.escape(fname)}"\s*\n\s*sha256\s+")([0-9a-fA-F]{{64}})(")'
        )
        out, count = pattern.subn(rf"\g<1>{digest}\g<3>", out, count=1)
        if count != 1:
            raise ValueError(f"Failed to stamp sha256 for {fname} in Homebrew formula")
    return out


def validate_recipes(expected_version: str) -> list[str]:
    errors: list[str] = []
    for recipe_path in (CONDA_PYPI_RECIPE, CONDA_NATIVE_RECIPE):
        if not recipe_path.is_file():
            errors.append(f"Missing conda-forge rattler-build recipe: {recipe_path}")
            continue
        txt = recipe_path.read_text(encoding="utf-8")
        if "schema_version: 1" not in txt:
            errors.append(f"{recipe_path.name}: missing 'schema_version: 1' (CEP-13 rattler-build)")
        m = re.search(r'^\s*version:\s*"([^"]+)"', txt, re.M)
        if not m or m.group(1) != expected_version:
            errors.append(
                f"{recipe_path.name}: version={m.group(1) if m else None} != {expected_version}"
            )
        if "license: MIT" not in txt:
            errors.append(f"{recipe_path.name}: missing 'license: MIT'")
        if "recipe-maintainers:" not in txt:
            errors.append(f"{recipe_path.name}: missing 'recipe-maintainers'")
        sha_m = re.search(r'^\s*sha256:\s*"?([0-9a-fA-F]{64})"?', txt, re.M)
        if not sha_m:
            errors.append(f"{recipe_path.name}: missing valid 64-hex sha256")
        elif sha_m.group(1) == "0" * 64:
            errors.append(f"{recipe_path.name}: sha256 is still an all-zero placeholder")
        if recipe_path == CONDA_PYPI_RECIPE and "${{ python_min }}" not in txt:
            errors.append(f"{recipe_path.name}: missing CFEP-25 '${{{{ python_min }}}}' constraint")

    if not HOMEBREW_FORMULA.is_file():
        errors.append(f"Missing Homebrew formula: {HOMEBREW_FORMULA}")
    else:
        rb = HOMEBREW_FORMULA.read_text(encoding="utf-8")
        if "class Wavecraft < Formula" not in rb:
            errors.append("wavecraft.rb: missing 'class Wavecraft < Formula'")
        m = re.search(r'^\s*version\s+"([^"]+)"', rb, re.M)
        if not m or m.group(1) != expected_version:
            errors.append(
                f"wavecraft.rb: version={m.group(1) if m else None} != {expected_version}"
            )
        for label in ("macos-arm64", "macos-x86_64", "linux-x86_64"):
            expected_asset = f"wavecraft-v{expected_version}-{label}.tar.gz"
            if expected_asset not in rb:
                errors.append(f"wavecraft.rb: missing asset URL for {expected_asset}")
        if "test do" not in rb or "wavecraft --version" not in rb:
            errors.append("wavecraft.rb: missing 'test do' block")
    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Validate recipes match Cargo.toml")
    parser.add_argument("--sync-version", action="store_true", help="Sync recipe versions to Cargo.toml")
    parser.add_argument("--pypi-sdist", type=Path, default=None, help="Optional sdist .tar.gz to stamp sha256")
    parser.add_argument("--stamp-release", action="store_true", help="Stamp Homebrew formula from SHA256SUMS.txt")
    parser.add_argument("--sha256sums", type=Path, default=None, help="Path to SHA256SUMS.txt")
    parser.add_argument("--out-dir", type=Path, default=None, help="Output directory for stamped wavecraft.rb")
    args = parser.parse_args()

    version = read_canonical_version()

    if args.sync_version:
        sdist_sha = None
        if args.pypi_sdist and args.pypi_sdist.is_file():
            sdist_sha = hashlib.sha256(args.pypi_sdist.read_bytes()).hexdigest()
        sync_recipe_versions(version, sdist_sha)
        print(f"[OK] Synced conda-forge & Homebrew recipes to v{version}")

    if args.check:
        errs = validate_recipes(version)
        if errs:
            for e in errs:
                print(f"[ERROR] {e}", file=sys.stderr)
            return 1
        print(f"[PASS] conda-forge (rattler-build v1) & Homebrew recipes verified for v{version}")

    if args.stamp_release:
        if not args.sha256sums or not args.out_dir:
            print("--stamp-release requires --sha256sums and --out-dir", file=sys.stderr)
            return 2
        sums_map = parse_sha256sums_map(args.sha256sums.read_text(encoding="utf-8"))
        stamped_rb = render_stamped_homebrew_formula(
            HOMEBREW_FORMULA.read_text(encoding="utf-8"), version, sums_map
        )
        args.out_dir.mkdir(parents=True, exist_ok=True)
        out_rb = args.out_dir / "wavecraft.rb"
        out_rb.write_text(stamped_rb, encoding="utf-8")
        print(f"[OK] Stamped release Homebrew formula -> {out_rb}")

    return 0


if __name__ == "__main__":
    sys.exit(main())
