"""Integrity & version-sync checks for the WaveCraft Scientific Validation Suite.

Runs with Python stdlib unittest (zero external dependencies) across Linux,
macOS, and Windows in CI.
"""

from __future__ import annotations

import json
import re
import unittest
from pathlib import Path

SUITE_DIR = Path(__file__).resolve().parent
REPO_ROOT = SUITE_DIR.parent.parent
MANIFEST_PATH = SUITE_DIR / "expected_manifest.json"
MAX_FIXTURE_BYTES = 2 * 1024 * 1024  # 2 MB hard repository discipline limit


class ValidationSuiteIntegrityTest(unittest.TestCase):
    def test_manifest_and_fixtures_present_and_compact(self) -> None:
        self.assertTrue(MANIFEST_PATH.is_file(), f"Missing {MANIFEST_PATH}")
        data = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
        self.assertIsInstance(data, dict)
        self.assertGreaterEqual(len(data), 16, "Expected >= 16 benchmark fixtures")

        fixtures_dir = SUITE_DIR / "fixtures"
        total_bytes = 0
        for filename in data:
            fpath = fixtures_dir / filename
            self.assertTrue(fpath.is_file(), f"Missing fixture: fixtures/{filename}")
            size = fpath.stat().st_size
            self.assertGreater(size, 0, f"Empty fixture: {filename}")
            self.assertLess(
                size,
                MAX_FIXTURE_BYTES,
                f"Fixture exceeds 2 MB Git guardrail: {filename} ({size} bytes)",
            )
            total_bytes += size

        self.assertLess(
            total_bytes,
            4 * 1024 * 1024,
            f"Total fixture suite unexpectedly large: {total_bytes} bytes",
        )

    def test_manifest_versions_synchronized(self) -> None:
        import wavecraft_gui

        cargo_toml = (REPO_ROOT / "Cargo.toml").read_text(encoding="utf-8")
        app_cargo_toml = (
            REPO_ROOT / "crates" / "wavecraft-app" / "Cargo.toml"
        ).read_text(encoding="utf-8")
        pyproject = (REPO_ROOT / "pyproject.toml").read_text(encoding="utf-8")
        citation_cff = (REPO_ROOT / "CITATION.cff").read_text(encoding="utf-8")
        frontend_pkg = json.loads(
            (REPO_ROOT / "frontend" / "package.json").read_text(encoding="utf-8")
        )
        npm_pkg = json.loads(
            (REPO_ROOT / "npm" / "package.json").read_text(encoding="utf-8")
        )

        cargo_ver = re.search(r'^version\s*=\s*"([^"]+)"', cargo_toml, re.M)
        app_core_dep_ver = re.search(
            r'wavecraft-core\s*=\s*\{[^}]*version\s*=\s*"([^"]+)"', app_cargo_toml
        )
        py_ver = re.search(r'^version\s*=\s*"([^"]+)"', pyproject, re.M)
        cff_ver = re.search(r'^version:\s*"([^"]+)"', citation_cff, re.M)
        self.assertIsNotNone(cargo_ver)
        self.assertIsNotNone(app_core_dep_ver)
        self.assertIsNotNone(py_ver)
        self.assertIsNotNone(cff_ver)

        expected = wavecraft_gui.__version__
        self.assertEqual(cargo_ver.group(1), expected)
        self.assertEqual(app_core_dep_ver.group(1), expected)
        self.assertEqual(py_ver.group(1), expected)
        self.assertEqual(cff_ver.group(1), expected)
        self.assertEqual(frontend_pkg["version"], expected)
        self.assertEqual(npm_pkg["version"], expected)

    def test_conda_forge_and_homebrew_recipes_synchronized(self) -> None:
        import importlib.util
        import wavecraft_gui

        spec = importlib.util.spec_from_file_location(
            "sync_distro_recipes", REPO_ROOT / "scripts" / "sync_distro_recipes.py"
        )
        self.assertIsNotNone(spec)
        assert spec is not None and spec.loader is not None
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)

        expected = wavecraft_gui.__version__
        errors = mod.validate_recipes(expected)
        self.assertEqual(errors, [], f"Distro recipe validation errors: {errors}")

        fake_sums = "\n".join(
            [
                f"{'a' * 64}  wavecraft-v{expected}-macos-arm64.tar.gz",
                f"{'b' * 64}  wavecraft-v{expected}-macos-x86_64.tar.gz",
                f"{'c' * 64}  wavecraft-v{expected}-linux-x86_64.tar.gz",
            ]
        )
        sums_map = mod.parse_sha256sums_map(fake_sums)
        stamped = mod.render_stamped_homebrew_formula(
            mod.HOMEBREW_FORMULA.read_text(encoding="utf-8"), expected, sums_map
        )
        self.assertIn(f'sha256 "{"a" * 64}"', stamped)
        self.assertIn(f'sha256 "{"b" * 64}"', stamped)
        self.assertIn(f'sha256 "{"c" * 64}"', stamped)


if __name__ == "__main__":
    unittest.main()
