"""External large-system OPV & cross-engine (Gaussian/ORCA/REST/CalChem) validation runner.

Zero personal paths are hardcoded in this script. Supply a JSON config file listing
your local wavefunction/cube/log benchmarks (see --help) to reproduce the full
WaveCraft vs. Multiwfn validation matrix on multi-GB OPV tetramers, NFAs, and
cross-engine `.fchk`/`.out` files.
"""

from __future__ import annotations

import argparse
import http.client
import json
import os
import re
import secrets
import subprocess
import sys
import tempfile
import time
import urllib.parse
from pathlib import Path


def call_api(port: int, method: str, path: str, token: str | None = None, payload: dict | None = None, timeout: int = 180) -> tuple[int, dict | str, float]:
    hdr = {"Origin": f"http://127.0.0.1:{port}"}
    if path == "/api/session" and os.environ.get("WAVECRAFT_AUTH_TOKEN"):
        hdr["X-WaveCraft-Boot"] = os.environ["WAVECRAFT_AUTH_TOKEN"]
    body = None
    if token:
        hdr["X-WaveCraft-Token"] = token
    if payload is not None:
        hdr["Content-Type"] = "application/json"
        body = json.dumps(payload).encode("utf-8")
    t0 = time.perf_counter()
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=timeout)
    try:
        conn.request(method, path, body=body, headers=hdr)
        resp = conn.getresponse()
        raw = resp.read().decode("utf-8", errors="replace")
        dt_ms = (time.perf_counter() - t0) * 1000.0
        try:
            return resp.status, json.loads(raw) if raw else {}, dt_ms
        except Exception:
            return resp.status, raw[:400], dt_ms
    finally:
        conn.close()


def run_multiwfn_info(mwfn: Path, wfn_path: Path, timeout_s: int = 180) -> dict:
    with tempfile.TemporaryDirectory(prefix="wc_mw_bench_") as tmp:
        t0 = time.perf_counter()
        try:
            proc = subprocess.run(
                [str(mwfn), str(wfn_path)],
                input="q\n",
                text=True,
                encoding="utf-8",
                errors="replace",
                capture_output=True,
                cwd=tmp,
                timeout=timeout_s,
            )
            dt_ms = (time.perf_counter() - t0) * 1000.0
            out = (proc.stdout or "") + "\n" + (proc.stderr or "")
        except subprocess.TimeoutExpired:
            return {"ok": False, "error": f"timeout>{timeout_s}s"}

    atoms = re.search(r"Atoms:\s*(\d+)", out)
    basis = re.search(r"Basis functions:\s*(\d+)", out)
    # Multiwfn prints e.g. "Note: Orbital   133 is HOMO, energy:   -0.207058 a.u.   -5.634346 eV"
    homo = re.search(r"Orbital\s+(\d+)\s+is\s+HOMO,\s*energy:\s*[-0-9.]+\s*a\.u\.\s*([-0-9.]+)\s*eV", out)
    lumo = re.search(r"Orbital\s+(\d+)\s+is\s+LUMO,\s*energy:\s*[-0-9.]+\s*a\.u\.\s*([-0-9.]+)\s*eV", out)
    gap = re.search(r"HOMO-LUMO gap:\s*[-0-9.]+\s*a\.u\.\s*([-0-9.]+)\s*eV", out)
    # Fallback energy parse
    tot_e = re.search(r"Total energy:\s*([-0-9.]+)\s*Hartree", out)
    return {
        "ok": proc.returncode == 0 and atoms is not None,
        "rc": proc.returncode,
        "ms": round(dt_ms, 1),
        "atoms": int(atoms.group(1)) if atoms else None,
        "basis": int(basis.group(1)) if basis else None,
        "homo_idx": int(homo.group(1)) if homo else None,
        "homo_ev": float(homo.group(2)) if homo else None,
        "lumo_ev": float(lumo.group(2)) if lumo else None,
        "gap_ev": float(gap.group(1)) if gap else (round(float(lumo.group(2)) - float(homo.group(2)), 6) if homo and lumo else None),
        "energy_ha": float(tot_e.group(1)) if tot_e else None,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", required=True, help="JSON config describing local systems to benchmark")
    parser.add_argument("--exe", required=True, help="Path to wavecraft-app executable")
    parser.add_argument("--multiwfn", default=None, help="Path to Multiwfn executable for cross-checks")
    parser.add_argument("--port", type=int, default=18448)
    parser.add_argument("--out", default=None, help="Optional JSON output report path")
    args = parser.parse_args()

    cfg = json.loads(Path(args.config).read_text(encoding="utf-8"))
    mwfn = Path(args.multiwfn) if args.multiwfn else None
    exe = Path(args.exe)

    os.environ["WAVECRAFT_AUTH_TOKEN"] = secrets.token_hex(24)
    srv = subprocess.Popen(
        [str(exe), "--port", str(args.port), "--no-open"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    report: dict = {"wavefunctions": [], "cubes": [], "esp_folders": []}
    try:
        for _ in range(40):
            try:
                st, _, _ = call_api(args.port, "GET", "/api/health", timeout=5)
                if st == 200:
                    break
            except Exception:
                time.sleep(0.25)
        _, sess, _ = call_api(args.port, "GET", "/api/session", timeout=5)
        tok = sess["token"]

        print("=== 1. WAVEFUNCTION INSPECT & CROSS-ENGINE ACCURACY ===")
        for item in cfg.get("wavefunctions", []):
            label = item["label"]
            path = Path(item["path"])
            check_mw = bool(item.get("check_multiwfn", False))
            if not path.is_file():
                print(f"[SKIP] {label}: missing file")
                continue
            size_mb = round(path.stat().st_size / (1024 * 1024), 2)
            st, data, dt_ms = call_api(args.port, "POST", "/api/inspect", tok, {"file_path": str(path)}, timeout=180)
            row: dict = {"label": label, "ext": path.suffix.lower(), "size_mb": size_mb, "wc_status": st, "wc_ms": round(dt_ms, 2)}
            if st == 200 and isinstance(data, dict):
                s = data.get("summary") or {}
                row.update({
                    "wc_atoms": s.get("num_atoms") or len(data.get("atoms", [])),
                    "wc_basis": s.get("num_basis_functions"),
                    "wc_energy_ha": s.get("total_energy_hartree"),
                    "wc_homo_ev": s.get("homo_energy_ev"),
                    "wc_lumo_ev": s.get("lumo_energy_ev"),
                    "wc_gap_ev": s.get("homo_lumo_gap_ev"),
                })
                if check_mw and mwfn and mwfn.is_file():
                    mw = run_multiwfn_info(mwfn, path, timeout_s=int(item.get("mw_timeout_s", 120)))
                    row["mw"] = mw
                    if mw.get("ok") and row["wc_gap_ev"] is not None and mw.get("gap_ev") is not None:
                        row["delta_gap_ev"] = round(abs(row["wc_gap_ev"] - mw["gap_ev"]), 6)
            else:
                row["wc_error"] = str(data)[:220]
            report["wavefunctions"].append(row)
            dg = row.get("delta_gap_ev")
            print(
                f"[{'PASS' if st == 200 else 'FAIL'}] {label:28s} {size_mb:7.2f} MB | "
                f"WC {dt_ms:7.1f} ms | atoms={row.get('wc_atoms')} basis={row.get('wc_basis')} "
                f"gap={row.get('wc_gap_ev')} | dGap={dg if dg is not None else '-'} | "
                f"{'MW ' + str(row['mw']['ms']) + ' ms' if 'mw' in row and row['mw'].get('ok') else ''}"
            )

        print("\n=== 2. REAL LARGE VOLUMETRIC CUBE & MARCHING CUBES ===")
        for item in cfg.get("cubes", []):
            label = item["label"]
            path = Path(item["path"])
            iso = float(item.get("isovalue", 0.001))
            if not path.is_file():
                continue
            size_mb = round(path.stat().st_size / (1024 * 1024), 2)
            st, data, dt_ms = call_api(args.port, "POST", "/api/inspect", tok, {"file_path": str(path)}, timeout=180)
            row = {"label": label, "size_mb": size_mb, "inspect_status": st, "inspect_ms": round(dt_ms, 2)}
            if st == 200 and isinstance(data, dict):
                row["atoms"] = len(data.get("atoms", []))
            report["cubes"].append(row)
            print(f"[{'PASS' if st == 200 else 'FAIL'}] {label:28s} {size_mb:7.2f} MB | inspect={dt_ms:7.1f} ms | status={st}")

        print("\n=== 3. REAL OPV ESP SUITE FOLDERS ===")
        for item in cfg.get("esp_folders", []):
            label = item["label"]
            folder = Path(item["path"])
            if not folder.is_dir():
                continue
            st, data, dt_ms = call_api(args.port, "POST", "/api/esp-suite/load-folder", tok, {"dir_path": str(folder), "bin_width": 5.0, "x_min": -45.0, "x_max": 45.0}, timeout=120)
            row = {"label": label, "status": st, "ms": round(dt_ms, 1)}
            if st == 200 and isinstance(data, dict):
                esp = data.get("descriptors") or {}
                bins = data.get("histogram") or []
                peak = max((b.get("pct", 0.0) for b in bins), default=0.0)
                row.update({
                    "vs_min_kcal": esp.get("vs_min_kcal"),
                    "vs_max_kcal": esp.get("vs_max_kcal"),
                    "mpi_kcal": esp.get("mpi_kcal"),
                    "polar_area_pct": esp.get("polar_area_pct"),
                    "vtx_count": data.get("vtx_count"),
                    "peak_bin_pct": round(peak, 2),
                })
            else:
                row["error"] = str(data)[:200]
            report["esp_folders"].append(row)
            print(f"[{'PASS' if st == 200 else 'FAIL'}] {label:28s} | {dt_ms:7.1f} ms | vtx={row.get('vtx_count')} mpi={row.get('mpi_kcal')} peak={row.get('peak_bin_pct')}%")

    finally:
        srv.terminate()
        try:
            srv.wait(timeout=5)
        except Exception:
            srv.kill()

    if args.out:
        Path(args.out).write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
