"""Broad multi-molecule functional regression & stress matrix for WaveCraft.

Sweeps 30+ diverse standard-sized molecules (closed-shell, open-shell UKS/triplet,
heavy-atom ECP, weak-interaction dimers, bio/organic .pdb/.xyz/.gjf, and 6 spectra
types) across every core WaveCraft API endpoint to expose real functional bugs,
parser regressions, charge-conservation errors, and Multiwfn contract drift.

Zero personal paths are hardcoded. Auto-discovers Multiwfn examples near --multiwfn
or WAVECRAFT_MULTIWFN_PATH.

Usage:
  python tests/scientific_validation/full_functional_matrix.py \
      --exe target/release/wavecraft-app.exe \
      --multiwfn /path/to/Multiwfn \
      --out matrix_report.json
"""

from __future__ import annotations

import argparse
import http.client
import json
import os
import secrets
import shutil
import subprocess
import sys
import time
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")


MOLECULE_SPECS = [
    # Closed-shell .fch / .fchk
    "H2O.fch", "H2O2.fch", "CH3Cl.fchk", "CH3Cl_631+Gxx.fch",
    "CO.fch", "N2.fch", "oxirane.fchk", "benzene.fch", "biphenyl.fch",
    "butadiene.fch", "CH3CONH2.fch", "ClPO2.fch", "cycloheptatriene.fch",
    # Open-shell / triplet / radical
    "ethanol_triplet.fch", "H2O_m3ub3lyp.wfn", "C4H8-UNO.wfn",
    # Heavy-atom ECP
    "Au_def2TZVP.fch", "Pt_lanl2.wfx", "Cl_lanl2.wfx", "Pt(NH3)2Cl2.wfn",
    # Weak-interaction / organic / bio
    "C2H4_HF.wfn", "PhenolDimer.wfn", "dopamine.wfn", "uracil.wfn",
    "COBH3_CCSD.wfn", "ClF3.wfn",
    # Geometries
    "C60.xyz", "C60_coronene.pdb", "DNA.pdb", "Azobenzene.gjf", "Ferrocene.gjf",
]

SPECTRA_SPECS = [
    ("spectra/NH3BF3_freq.out", "IR"),
    ("spectra/2-methyloxirane_Raman.out", "Raman"),
    ("spectra/acetic_acid_TDDFT.out", "UV-Vis"),
    ("spectra/indigo_TD-B3LYP_water.out", "UV-Vis"),
    ("spectra/Asn_TDDFT.out", "ECD"),
    ("spectra/S-methyloxirane_VCD.out", "VCD"),
    ("spectra/S-methyloxirane_ROA.out", "ROA"),
]


def detect_multiwfn(explicit: str | None) -> Path | None:
    if explicit and Path(explicit).is_file():
        return Path(explicit)
    env_p = os.environ.get("WAVECRAFT_MULTIWFN_PATH", "").strip()
    if env_p and Path(env_p).is_file():
        return Path(env_p)
    for name in ("Multiwfn_noGUI", "Multiwfn", "Multiwfn.exe", "Multiwfn_noGUI.exe"):
        hit = shutil.which(name)
        if hit:
            return Path(hit)
    return None


def find_examples(mwfn: Path, explicit: str | None) -> Path | None:
    if explicit and Path(explicit).is_dir():
        return Path(explicit)
    for p in (mwfn.parent, mwfn.parent.parent):
        cand = p / "examples"
        if cand.is_dir():
            return cand
    return None


def api(
    port: int,
    method: str,
    path: str,
    token: str | None = None,
    payload: dict | None = None,
    timeout: int = 90,
    boot_token: str | None = None,
) -> tuple[int, dict | bytes | str, float]:
    hdr = {"Origin": f"http://127.0.0.1:{port}"}
    if path == "/api/session":
        boot = boot_token or os.environ.get("WAVECRAFT_AUTH_TOKEN")
        if boot:
            hdr["X-WaveCraft-Boot"] = boot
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
        raw = resp.read()
        dt = (time.perf_counter() - t0) * 1000.0
        ctype = resp.getheader("Content-Type", "")
        if "application/octet-stream" in ctype:
            return resp.status, raw, dt
        txt = raw.decode("utf-8", errors="replace")
        try:
            return resp.status, json.loads(txt) if txt else {}, dt
        except Exception:
            return resp.status, txt[:300], dt
    except Exception as exc:
        return 0, f"EXC:{type(exc).__name__}:{exc}", (time.perf_counter() - t0) * 1000.0
    finally:
        conn.close()


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--exe", required=True)
    ap.add_argument("--multiwfn", default=None)
    ap.add_argument("--examples", default=None)
    ap.add_argument("--port", type=int, default=18460)
    ap.add_argument("--boot-token", default=None, help="Per-launch bootstrap token for /api/session")
    ap.add_argument("--out", default=None)
    args = ap.parse_args()

    mwfn = detect_multiwfn(args.multiwfn)
    if not mwfn:
        print("Multiwfn not found; pass --multiwfn or set WAVECRAFT_MULTIWFN_PATH.")
        return 2
    examples = find_examples(mwfn, args.examples)
    if not examples:
        print(f"examples/ directory not found near {mwfn}")
        return 2

    os.environ["WAVECRAFT_AUTH_TOKEN"] = args.boot_token or secrets.token_hex(24)
    srv = subprocess.Popen(
        [args.exe, "--port", str(args.port), "--no-open"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    results: list[dict] = []

    def rec(group: str, name: str, ok: bool, ms: float, detail: str) -> None:
        results.append({"group": group, "name": name, "ok": ok, "ms": round(ms, 1), "detail": detail})
        mark = "PASS" if ok else "FAIL"
        print(f"[{mark}] [{group:11s}] {name:38s} {ms:7.1f} ms | {detail}")

    try:
        for _ in range(40):
            st, _, _ = api(args.port, "GET", "/api/health", timeout=5)
            if st == 200:
                break
            time.sleep(0.25)
        _, sess, _ = api(args.port, "GET", "/api/session", timeout=5, boot_token=args.boot_token)
        tok = sess["token"]

        # Ensure server points at our Multiwfn
        st_cfg, cfg, _ = api(args.port, "GET", "/api/config", tok)
        if st_cfg == 200 and isinstance(cfg, dict) and cfg.get("multiwfn_path") != str(mwfn):
            cfg["multiwfn_path"] = str(mwfn)
            api(args.port, "POST", "/api/config", tok, cfg)

        # 1. Inspect 31 diverse molecules
        print("\n=== 1. MULTI-MOLECULE INSPECT SWEEP ===")
        for rel in MOLECULE_SPECS:
            fp = examples / rel
            if not fp.is_file():
                continue
            st, d, dt = api(args.port, "POST", "/api/inspect", tok, {"file_path": str(fp)})
            ok = st == 200 and isinstance(d, dict) and len(d.get("atoms", [])) > 0
            atoms = len(d.get("atoms", [])) if isinstance(d, dict) else 0
            gap = (d.get("summary") or {}).get("homo_lumo_gap_ev") if isinstance(d, dict) else None
            rec("inspect", rel, ok, dt, f"st={st} atoms={atoms} gap={gap}" if ok else f"st={st} err={str(d)[:100]}")

        # 2. Spectra inspect + broadening (6 types, 7 files)
        print("\n=== 2. SPECTRA SUITE (IR/Raman/UV-Vis/ECD/VCD/ROA) ===")
        for rel, stype in SPECTRA_SPECS:
            fp = examples / rel
            if not fp.is_file():
                continue
            st, d, dt = api(args.port, "POST", "/api/spectrum", tok, {"file_path": str(fp), "spec_type": stype})
            curve = d.get("curve") if isinstance(d, dict) else {}
            peaks = len((curve or {}).get("peaks", []))
            curve_n = len((curve or {}).get("x_values", []))
            x_lbl = (curve or {}).get("x_label", "")
            ok = st == 200 and peaks > 0
            rec("spectrum", f"{Path(rel).name} ({stype})", ok, dt, f"peaks={peaks} pts={curve_n} x={x_lbl}" if ok else f"st={st} peaks={peaks} x={x_lbl} err={str(d)[:90]}")

        # 3. Atomic charges (8 schemes x 3 molecules = 24 checks)
        print("\n=== 3. ATOMIC CHARGES (8 SCHEMES x 3 MOLECULES) ===")
        for mol in ("H2O.fch", "CH3Cl.fchk", "oxirane.fchk"):
            fp = str(examples / mol)
            for method in ("Hirshfeld", "ADCH", "Mulliken", "CM5", "HLY", "MMFF94", "AM1-BCC", "ABCG2"):
                st, d, dt = api(args.port, "POST", "/api/charges", tok, {"file_path": fp, "method": method})
                chg = d.get("charges", []) if isinstance(d, dict) else []
                qsum = sum(c["charge"] for c in chg) if chg else 999.0
                ok = st == 200 and len(chg) > 0 and abs(qsum) < 1e-2
                rec("charges", f"{mol} · {method}", ok, dt, f"n={len(chg)} sum={qsum:+.6f}" if ok else f"st={st} n={len(chg)} sum={qsum} err={str(d)[:80]}")

        # 4. Bond orders (3 schemes x 3 molecules)
        print("\n=== 4. BOND ORDERS ===")
        for mol in ("CO.fch", "CH3Cl.fchk", "benzene.fch"):
            fp = str(examples / mol)
            for method in ("Mayer", "Wiberg", "Fuzzy"):
                st, d, dt = api(args.port, "POST", "/api/bonds", tok, {"file_path": fp, "method": method})
                bos = d.get("bond_orders", []) if isinstance(d, dict) else []
                ok = st == 200 and len(bos) > 0
                rec("bonds", f"{mol} · {method}", ok, dt, f"n={len(bos)}" if ok else f"st={st} err={str(d)[:90]}")

        # 5. Orbitals, Realspace, Binary WCISO001 ESP, DOS
        print("\n=== 5. ORBITALS / REALSPACE / WCISO001 / DOS ===")
        for mol, mo_idx in (("H2O.fch", 5), ("CO.fch", 7), ("benzene.fch", 21)):
            fp = str(examples / mol)
            st, d, dt = api(args.port, "POST", "/api/orbital/composition", tok, {"file_path": fp, "orbital_index": mo_idx, "method": "Hirshfeld"})
            comps = d.get("compositions", d.get("entries", [])) if isinstance(d, dict) else []
            ok = st == 200 and len(comps) > 0
            rec("orb-comp", f"{mol} MO#{mo_idx}", ok, dt, f"n={len(comps)}" if ok else f"st={st} err={str(d)[:90]}")

            st, d, dt = api(args.port, "POST", "/api/orbital/cube", tok, {"file_path": fp, "orbital_index": mo_idx, "grid_quality": "Coarse", "isovalue": 0.03})
            tris = ((d.get("isosurface") or {}).get("positive") or {}).get("triangle_count", 0) if isinstance(d, dict) else 0
            ok = st == 200 and tris > 0
            rec("mo-cube", f"{mol} MO#{mo_idx} (Coarse)", ok, dt, f"tris={tris}" if ok else f"st={st} err={str(d)[:90]}")

        for mol in ("H2O.fch", "CH3Cl.fchk", "oxirane.fchk"):
            fp = str(examples / mol)
            st, d, dt = api(args.port, "POST", "/api/realspace/esp-mapped", tok, {"file_path": fp, "grid_quality": "Coarse", "isovalue": 0.001, "auto_range": True})
            cid = d.get("cube_id") if isinstance(d, dict) else None
            ccid = d.get("color_cube_id") if isinstance(d, dict) else None
            if st == 200 and cid:
                bst, braw, bdt = api(args.port, "GET", f"/api/cube/{cid}/isosurface/binary?isovalue=0.001&color_cube_id={ccid}&color_mode=bwr", tok)
                magic_ok = bst == 200 and isinstance(braw, bytes) and braw[:8] == b"WCISO001"
                rec("esp+wciso", mol, magic_ok, dt + bdt, f"bytes={len(braw) if isinstance(braw, bytes) else 0}")
            else:
                rec("esp+wciso", mol, False, dt, f"st={st} err={str(d)[:90]}")

            st, d, dt = api(args.port, "POST", "/api/dos", tok, {"file_path": fp})
            pts = len((d.get("curve") or {}).get("points", [])) if isinstance(d, dict) else 0
            rec("dos", mol, st == 200 and pts > 0, dt, f"pts={pts}" if st == 200 else f"st={st} err={str(d)[:90]}")

        # 6. Weak interactions (IGMH / NCI)
        print("\n=== 6. WEAK INTERACTIONS (IGMH / NCI) ===")
        for mol, frags in (("C2H4_HF.wfn", "1-6;7-8"), ("PhenolDimer.wfn", "1-13;14-26")):
            fp = str(examples / mol)
            if not Path(fp).is_file():
                continue
            for method in ("IGMH", "NCI"):
                payload = {"file_path": fp, "method": method, "grid_quality": "Coarse"}
                if method == "IGMH":
                    payload["fragment_atoms"] = frags
                st, d, dt = api(args.port, "POST", "/api/weak-interaction", tok, payload)
                scatter_n = d.get("scatter_raw_count", d.get("scatter_packed_count", len(d.get("scatter_points", [])))) if isinstance(d, dict) else 0
                ok = st == 200 and scatter_n > 0
                rec("weak", f"{mol} · {method}", ok, dt, f"scatter={scatter_n}" if ok else f"st={st} err={str(d)[:90]}")

        # 7. Advanced (AIM, Planarity, Aromaticity, Multipole, Line, Export, ESP Suite)
        print("\n=== 7. ADVANCED & ESP SUITE ===")
        st, d, dt = api(args.port, "POST", "/api/aim", tok, {"file_path": str(examples / "H2O.fch")})
        cps = len(d.get("critical_points", [])) if isinstance(d, dict) else 0
        rec("advanced", "AIM critical points (H2O.fch)", st == 200 and cps >= 3, dt, f"cps={cps}" if st == 200 else f"st={st} err={str(d)[:80]}")

        st, d, dt = api(args.port, "POST", "/api/planarity", tok, {"file_path": str(examples / "benzene.fch"), "heavy_only": True})
        mpp = ((d.get("planarity") or {}).get("mpp_angstrom")) if isinstance(d, dict) else None
        rec("advanced", "MPP planarity (benzene.fch)", st == 200 and mpp is not None and mpp < 0.01, dt, f"mpp={mpp} A")

        st, d, dt = api(args.port, "POST", "/api/aromaticity", tok, {"file_path": str(examples / "benzene.fch"), "method": "HOMA", "ring_atoms": "1,2,3,4,5,6"})
        rec("advanced", "HOMA aromaticity (benzene.fch)", st == 200, dt, f"st={st} err={'' if st == 200 else str(d)[:80]}")

        st, d, dt = api(args.port, "POST", "/api/multipole", tok, {"file_path": str(examples / "H2O.fch")})
        dip = (d.get("multipole") or {}).get("dipole_debye") if isinstance(d, dict) else None
        rec("advanced", "Dipole/Multipole (H2O.fch)", st == 200 and dip is not None, dt, f"dipole={dip} D")

        st, d, dt = api(args.port, "POST", "/api/line", tok, {"file_path": str(examples / "CO.fch"), "func_id": "density", "atom1": 1, "atom2": 2})
        lpts = len(d.get("points", [])) if isinstance(d, dict) else 0
        rec("advanced", "1D Line profile (CO.fch)", st == 200 and lpts > 10, dt, f"pts={lpts}")

        st, d, dt = api(args.port, "POST", "/api/export", tok, {"file_path": str(examples / "CH3Cl.fchk"), "format": "xyz"})
        rec("advanced", "Format export xyz (CH3Cl.fchk)", st == 200, dt, f"st={st}")

        for mol in ("H2O.fch", "CH3Cl.fchk"):
            st, d, dt = api(args.port, "POST", "/api/esp-suite/run-menu12", tok, {
                "file_path": str(examples / mol), "isovalue": 0.001, "grid_spacing": 0.25,
                "fragment": "all", "range_min_kcal": -45.0, "range_max_kcal": 45.0, "n_bins": 10,
            })
            bins = d.get("histogram", []) if isinstance(d, dict) else []
            bsum = sum(b.get("pct", 0.0) for b in bins) if bins else 0.0
            rec("esp-suite", f"Menu 12->9 ({mol})", st == 200 and len(bins) == 10 and 95.0 <= bsum <= 105.0, dt, f"bins={len(bins)} sum={bsum:.2f}%" if st == 200 else f"st={st} err={str(d)[:90]}")

        # 8. Confirm zero ghost live tasks after 90+ requests
        st_lt, d_lt, dt_lt = api(args.port, "GET", "/api/tasks/live", tok)
        active = d_lt.get("active") if isinstance(d_lt, dict) else None
        rec("cleanup", "Zero ghost tasks after 90+ API calls", st_lt == 200 and active == [], dt_lt, f"active={active}")

    finally:
        srv.terminate()
        try:
            srv.wait(timeout=5)
        except Exception:
            srv.kill()

    passed = sum(1 for r in results if r["ok"])
    failed = len(results) - passed
    print(f"\n=== FULL FUNCTIONAL MATRIX SUMMARY: {passed} PASS / {failed} FAIL (total {len(results)}) ===")
    if args.out:
        Path(args.out).write_text(json.dumps({"passed": passed, "failed": failed, "total": len(results), "results": results}, ensure_ascii=False, indent=2), encoding="utf-8")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
