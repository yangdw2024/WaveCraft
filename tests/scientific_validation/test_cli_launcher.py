"""Unit tests for cross-platform SHA-256-verified auto-download in wavecraft_gui.cli."""

from __future__ import annotations

import hashlib
import io
import tarfile
import tempfile
import unittest
import zipfile
from pathlib import Path

from wavecraft_gui import cli


class CliNativeDownloadTest(unittest.TestCase):
    def test_platform_asset_info_matrix(self) -> None:
        self.assertEqual(
            cli.platform_asset_info("Windows", "AMD64")["label"], "windows-x86_64"
        )
        self.assertEqual(
            cli.platform_asset_info("Linux", "x86_64")["label"], "linux-x86_64"
        )
        self.assertEqual(
            cli.platform_asset_info("Darwin", "arm64")["label"], "macos-arm64"
        )
        self.assertEqual(
            cli.platform_asset_info("Darwin", "x86_64")["label"], "macos-x86_64"
        )
        self.assertIsNone(cli.platform_asset_info("Linux", "armv7l"))

    def test_parse_sha256sums_handles_star_and_relative_paths(self) -> None:
        digest = "a" * 64
        text = f"{digest}  *dist/wavecraft-v4.0.37-linux-x86_64.tar.gz\n"
        self.assertEqual(
            cli.parse_sha256sums(text, "wavecraft-v4.0.37-linux-x86_64.tar.gz"),
            digest,
        )
        self.assertIsNone(cli.parse_sha256sums(text, "other.tar.gz"))

    def test_verify_and_extract_zip_and_rejects_mismatch(self) -> None:
        folder = "wavecraft-v4.0.37-windows-x86_64"
        asset = f"{folder}.zip"
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as zf:
            zf.writestr(f"{folder}/wavecraft-app.exe", b"MZstub")
        raw = buf.getvalue()
        sha = hashlib.sha256(raw).hexdigest()
        with tempfile.TemporaryDirectory() as tmp:
            exe = cli.verify_and_extract_native_binary(
                raw, f"{sha}  {asset}\n", asset, folder, "wavecraft-app.exe", ".zip", Path(tmp)
            )
            self.assertTrue(exe.is_file())
            with self.assertRaises(ValueError):
                cli.verify_and_extract_native_binary(
                    raw, f"{'0' * 64}  {asset}\n", asset, folder, "wavecraft-app.exe", ".zip", Path(tmp)
                )

    def test_safe_extract_rejects_zip_slip_and_tar_symlink(self) -> None:
        bad_zip = io.BytesIO()
        with zipfile.ZipFile(bad_zip, "w") as zf:
            zf.writestr("../escape.txt", b"boom")
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(ValueError):
                cli.safe_extract_archive(bad_zip.getvalue(), ".zip", Path(tmp))

        bad_tar = io.BytesIO()
        with tarfile.open(fileobj=bad_tar, mode="w:gz") as tf:
            ti = tarfile.TarInfo("evil_link")
            ti.type = tarfile.SYMTYPE
            ti.linkname = "/etc/passwd"
            tf.addfile(ti)
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(ValueError):
                cli.safe_extract_archive(bad_tar.getvalue(), ".tar.gz", Path(tmp))

    def test_https_get_bytes_falls_back_to_curl_on_ssl_eof(self) -> None:
        from unittest import mock

        with (
            mock.patch.object(
                cli,
                "_download_with_urllib",
                side_effect=OSError("[SSL: UNEXPECTED_EOF_WHILE_READING] EOF"),
            ),
            mock.patch.object(cli, "_download_with_curl", return_value=b"CURL_OK") as m_curl,
        ):
            data = cli._https_get_bytes("https://example.com/test.zip", retries=1)
        self.assertEqual(data, b"CURL_OK")
        m_curl.assert_called()

    def test_https_get_bytes_refuses_plain_http(self) -> None:
        with self.assertRaises(ValueError):
            cli._https_get_bytes("http://example.com/insecure.zip")

    def test_find_local_binary_prefers_explicit_and_ignores_unrelated_cwd(self) -> None:
        from unittest import mock
        import os

        with tempfile.TemporaryDirectory() as tmp:
            fake_exe = Path(tmp) / "custom_wavecraft.exe"
            fake_exe.write_bytes(b"MZ")
            with mock.patch.dict(os.environ, {"WAVECRAFT_BIN": str(fake_exe)}):
                self.assertEqual(cli._find_local_binary(), fake_exe)

            # A stray target/release/wavecraft-app(.exe) without Cargo.toml must NOT hijack
            stray = Path(tmp) / "target" / "release"
            stray.mkdir(parents=True)
            bin_name = "wavecraft-app.exe" if cli.sys.platform == "win32" else "wavecraft-app"
            (stray / bin_name).write_bytes(b"MZ")
            with (
                mock.patch.dict(os.environ, {"WAVECRAFT_BIN": ""}),
                mock.patch.object(cli.Path, "cwd", return_value=Path(tmp)),
            ):
                self.assertIsNone(cli._find_local_binary())


if __name__ == "__main__":
    unittest.main()
