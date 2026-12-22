"""Pre-release live Multiwfn canary probe suite (stdlib only).

Runs minimal end-to-end probes against an installed Multiwfn binary using
small bundled example wavefunctions (H2O.fch / CH3Cl.fchk). On failure, dumps
the exact captured stdout snapshot to a JSON report so upstream menu shifts
can be diagnosed within seconds.

Usage:
  python tests/scientific_validation/canary_probe_multiwfn.py
  python tests/scientific_validation/canary_probe_multiwfn.py --multiwfn /path/to/Multiwfn
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import tempfile
import time
from pathlib import Path


def detect_multiwfn(explicit: str | None) -> Path | None:
    if explicit:
        p = Path(explicit)
        return p if p.is_file() else None
    env_p = os.environ.get("WAVECRAFT_MULTIWFN_PATH", "").strip()
    if env_p and Path(env_p).is_file():
        return Path(env_p)
    for name in ("Multiwfn_noGUI", "Multiwfn", "Multiwfn.exe", "Multiwfn_noGUI.exe"):
        found = shutil.which(name)
        if found:
            return Path(found)
    return None


def find_examples_dir(mwfn: Path) -> Path | None:
    for parent in (mwfn.parent, mwfn.parent.parent):
        cand = parent / "examples"
        if cand.is_dir():
            return cand
    return None


def run_mwfn(mwfn: Path, wfn_file: Path, commands: list[str], cwd: Path, timeout_s: int = 45) -> tuple[int, str, float]:
    stdin_data = "\n".join(commands) + "\n"
    t0 = time.perf_counter()
    proc = subprocess.run(
        [str(mwfn), str(wfn_file)],
        input=stdin_data,
        text=True,
        encoding="utf-8",
        errors="replace",
        capture_output=True,
        cwd=str(cwd),
        timeout=timeout_s,
    )
    dt = time.perf_counter() - t0
    return proc.returncode, (proc.stdout or "") + "\n" + (proc.stderr or ""), dt


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--multiwfn", default=None, help="Path to Multiwfn executable")
    parser.add_argument("--report", default=None, help="Optional JSON report output path")
    args = parser.parse_args()

    mwfn = detect_multiwfn(args.multiwfn)
    if not mwfn:
        print("Multiwfn executable not found. Pass --multiwfn or set WAVECRAFT_MULTIWFN_PATH.")
        return 2

    examples = find_examples_dir(mwfn)
    if not examples:
        print(f"Multiwfn examples directory not found near {mwfn}")
        return 2

    h2o = examples / "H2O.fch"
    ch3cl = examples / "CH3Cl.fchk"
    if not h2o.is_file() or not ch3cl.is_file():
        print(f"Expected H2O.fch and CH3Cl.fchk in {examples}")
        return 2

    results: list[dict] = []
    with tempfile.TemporaryDirectory(prefix="wc_canary_") as tmp:
        cwd = Path(tmp)

        # 1. Banner & version probe
        rc, out, dt = run_mwfn(mwfn, h2o, ["q"], cwd, timeout_s=15)
        m_ver = re.search(r"Version\s+([0-9A-Za-z.\-]+)", out)
        version = m_ver.group(1) if m_ver else "unknown"
        ok_banner = rc == 0 and m_ver is not None
        results.append({"probe": "banner_version", "ok": ok_banner, "version": version, "elapsed_s": round(dt, 3), "stdout_tail": out[-600:] if not ok_banner else ""})
        print(f"[{'PASS' if ok_banner else 'FAIL'}] banner_version -> {version} ({dt:.2f}s)")

        # 2. Menu 7 atomic charges (Hirshfeld + ADCH)
        for label, seq, marker in [
            ("menu7_hirshfeld", ["7", "1", "0", "0", "q"], "Hirshfeld"),
            ("menu7_adch", ["7", "11", "0", "0", "q"], "ADCH"),
        ]:
            rc, out, dt = run_mwfn(mwfn, ch3cl, seq, cwd)
            ok = marker.lower() in out.lower() and "Summing up all charges" in out
            results.append({"probe": label, "ok": ok, "rc": rc, "elapsed_s": round(dt, 3), "stdout_tail": out[-1200:] if not ok else ""})
            print(f"[{'PASS' if ok else 'FAIL'}] {label} ({dt:.2f}s)")

        # 3. Menu 9 Mayer bond order
        rc, out, dt = run_mwfn(mwfn, ch3cl, ["9", "1", "0", "q"], cwd)
        ok_bo = "Mayer bond order" in out or "Bond orders" in out
        results.append({"probe": "menu9_mayer_bond_order", "ok": ok_bo, "rc": rc, "elapsed_s": round(dt, 3), "stdout_tail": out[-1200:] if not ok_bo else ""})
        print(f"[{'PASS' if ok_bo else 'FAIL'}] menu9_mayer_bond_order ({dt:.2f}s)")

        # 4. Menu 12 -> 0 -> 9 ESP surface descriptors + kcal/mol unit prompt check (3)
        rc, out, dt = run_mwfn(mwfn, h2o, ["12", "1", "1", "0.001", "3", "0.25", "0", "9", "all", "-45,45", "10", "3", "-1", "-1", "q"], cwd, timeout_s=60)
        ok_esp = ("Minimal value:" in out or "Overall surface area" in out) and ("kcal/mol" in out)
        results.append({"probe": "menu12_esp_hist_kcal_unit3", "ok": ok_esp, "rc": rc, "elapsed_s": round(dt, 3), "stdout_tail": out[-1500:] if not ok_esp else ""})
        print(f"[{'PASS' if ok_esp else 'FAIL'}] menu12_esp_hist_kcal_unit3 ({dt:.2f}s)")

        # 5. Menu 5 MO cube export (H2O HOMO = MO #5)
        rc, out, dt = run_mwfn(mwfn, h2o, ["5", "4", "5", "1", "2", "0", "q"], cwd, timeout_s=30)
        cube_exists = any(cwd.glob("*.cub"))
        ok_cube = cube_exists
        results.append({"probe": "menu5_mo_cube_export", "ok": ok_cube, "rc": rc, "elapsed_s": round(dt, 3), "stdout_tail": out[-1200:] if not ok_cube else ""})
        print(f"[{'PASS' if ok_cube else 'FAIL'}] menu5_mo_cube_export ({dt:.2f}s)")

    if args.report:
        Path(args.report).write_text(json.dumps({"multiwfn": str(mwfn), "results": results}, indent=2, ensure_ascii=False), encoding="utf-8")

    passed = sum(1 for r in results if r["ok"])
    failed = len(results) - passed
    print(f"\nCANARY PROBE SUMMARY: {passed}/{len(results)} PASS")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
