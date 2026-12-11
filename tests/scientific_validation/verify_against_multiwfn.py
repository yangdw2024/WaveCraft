#!/usr/bin/env python3
"""Cross-validate WaveCraft Rust core against a local Multiwfn 3.8 installation.

Zero hardcoded machine paths: pass `--multiwfn <exe>` and `--examples <dir>`,
or set `MULTIWFN_EXE` and `WAVECRAFT_EXAMPLES_DIR` environment variables.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

BOHR_TO_ANGSTROM = 0.529177210903


def find_multiwfn(cli_arg: str | None) -> Path | None:
    if cli_arg:
        p = Path(cli_arg)
        if p.is_file():
            return p
    for key in ("MULTIWFN_EXE", "WAVECRAFT_MULTIWFN_PATH", "Multiwfnpath"):
        val = os.environ.get(key)
        if not val:
            continue
        p = Path(val)
        if p.is_file():
            return p
        if p.is_dir():
            for name in ("Multiwfn.exe", "Multiwfn_noGUI", "Multiwfn"):
                cand = p / name
                if cand.is_file():
                    return cand
    for name in ("Multiwfn.exe", "Multiwfn_noGUI", "Multiwfn"):
        hit = shutil.which(name)
        if hit:
            return Path(hit)
    return None


def parse_cube_reference_python(cube_path: Path) -> dict:
    """Independent pure-Python Gaussian Cube reference parser for point-by-point diff."""
    lines = cube_path.read_text(encoding="utf-8", errors="replace").splitlines()
    p3 = lines[2].split()
    natoms = abs(int(p3[0]))
    has_mo = int(p3[0]) < 0
    dims = []
    axes = []
    origin_ang_flag = False
    for i in range(3):
        parts = lines[3 + i].split()
        n_raw = int(parts[0])
        if i == 0 and n_raw < 0:
            origin_ang_flag = True
        scale = 1.0 if n_raw < 0 else BOHR_TO_ANGSTROM
        dims.append(abs(n_raw))
        axes.append([float(parts[j].replace("D", "e")) * scale for j in (1, 2, 3)])
    oscale = 1.0 if origin_ang_flag else BOHR_TO_ANGSTROM
    origin = [float(p3[j].replace("D", "e")) * oscale for j in (1, 2, 3)]
    tokens = []
    for l in lines[6 + natoms :]:
        tokens.extend(l.split())
    offset = 0
    if has_mo and tokens:
        offset = 1 + int(tokens[0])
    expected = dims[0] * dims[1] * dims[2]
    vals = [float(t.replace("D", "e")) for t in tokens[offset : offset + expected]]
    return {
        "dims": dims,
        "origin_ang": origin,
        "axes_ang": axes,
        "atom_count": natoms,
        "voxel_count": len(vals),
        "min_value": min(vals),
        "max_value": max(vals),
        "first_6_values": vals[:6],
        "last_6_values": vals[-6:],
    }


def run_mwfn_surface_menu12(mwfn: Path, fchk: Path) -> dict:
    """Run Multiwfn 3.8 Menu 12 quantitative molecular surface analysis (rho=0.001 a.u.)."""
    with tempfile.TemporaryDirectory() as td:
        p = subprocess.run(
            [str(mwfn), str(fchk)],
            input="12\n0\n-1\n-1\nq\n",
            text=True,
            capture_output=True,
            cwd=td,
            timeout=120,
        )
        out = p.stdout
        m_vol = re.search(r"Volume:\s+[-+\d.]+\s+Bohr\^3\s+\(\s*([-+\d.]+)\s+Angstrom\^3\)", out)
        m_area = re.search(r"Overall surface area:\s+[-+\d.]+\s+Bohr\^2\s+\(\s*([-+\d.]+)\s+Angstrom\^2\)", out)
        return {
            "volume_ang3": float(m_vol.group(1)) if m_vol else None,
            "area_ang2": float(m_area.group(1)) if m_area else None,
        }


def run_validate_cli(repo_root: Path, *cli_args: str) -> dict:
    exe = repo_root / "target" / "release" / "examples" / ("validate_cli.exe" if os.name == "nt" else "validate_cli")
    if not exe.exists():
        subprocess.run(
            ["cargo", "build", "--release", "-p", "wavecraft-qc-core", "--example", "validate_cli"],
            cwd=str(repo_root),
            check=True,
        )
    p = subprocess.run([str(exe), *cli_args], capture_output=True, text=True, check=True)
    return json.loads(p.stdout)


def main() -> None:
    parser = argparse.ArgumentParser(description="Cross-validate WaveCraft against Multiwfn 3.8")
    parser.add_argument("--multiwfn", help="Path to Multiwfn executable")
    parser.add_argument("--examples", help="Path to Multiwfn examples directory")
    parser.add_argument("--extra-fchk", action="append", default=[], help="Optional extra large .fchk files")
    parser.add_argument("--json-out", help="Optional path to save JSON benchmark report")
    args = parser.parse_args()

    repo_root = Path(__file__).resolve().parents[2]
    mwfn = find_multiwfn(args.multiwfn)
    if mwfn is None:
        raise SystemExit("Multiwfn executable not found. Pass --multiwfn or set MULTIWFN_EXE.")
    examples_dir = Path(args.examples) if args.examples else (mwfn.parent / "examples")

    # Build validate_cli once
    subprocess.run(
        ["cargo", "build", "--release", "-p", "wavecraft-qc-core", "--example", "validate_cli"],
        cwd=str(repo_root),
        check=True,
    )

    candidate_cases = [
        ("H2O (closed RHF)", "H2O.fch"),
        ("CH3Cl (closed RKS)", "CH3Cl.fchk"),
        ("Oxirane (closed RKS)", "oxirane.fchk"),
        ("Butadiene (conjugated)", "butadiene.fch"),
        ("CH3 radical (open UKS doublet)", "CDA/CH3CH3/CH3_1_UKS.fch"),
        ("NH2 radical (open UKS doublet)", "CDA/CH3NH2/NH2.fch"),
        ("Ethanol triplet (open UKS)", "ethanol_triplet.fch"),
        ("Au atom (ECP def2-TZVP open)", "Au_def2TZVP.fch"),
        ("Pt(NH3)2Cl2 (ECP closed)", "CDA/Pt(NH3)2Cl2/Pt(NH3)2Cl2.fch"),
        ("Pt atom (ECP open .wfx)", "Pt_lanl2.wfx"),
        ("Cl atom (ECP .wfx)", "Cl_lanl2.wfx"),
        ("H2CO (closed .wfn)", "H2CO.wfn"),
        ("H2O triplet (open .wfn)", "H2O_m3ub3lyp.wfn"),
        ("2-Pyridoxine dimer (H-bond .wfn)", "2-pyridoxine_2-aminopyridine.wfn"),
    ]

    wavefunction_results = []
    for label, rel in candidate_cases:
        fpath = examples_dir / rel
        if not fpath.is_file():
            continue
        quick = run_validate_cli(repo_root, "inspect", str(fpath))
        mwfn_res = run_validate_cli(repo_root, "mwfn-inspect", str(mwfn), str(fpath))

        q_sum = quick["summary"]
        m_sum = mwfn_res["summary"]
        gap_delta = None
        if q_sum.get("homo_lumo_gap_ev") is not None and m_sum.get("homo_lumo_gap_ev") is not None:
            gap_delta = abs(q_sum["homo_lumo_gap_ev"] - m_sum["homo_lumo_gap_ev"])

        rec = {
            "label": label,
            "file": rel,
            "size_kb": round(fpath.stat().st_size / 1024.0, 1),
            "quick_ms": round(quick["elapsed_ms"], 2),
            "mwfn_ms": round(mwfn_res["elapsed_ms"], 1),
            "atoms_quick": quick["atom_count"],
            "atoms_mwfn": mwfn_res["atom_count"],
            "orbs_quick": quick["orbital_count"],
            "orbs_mwfn": mwfn_res["orbital_count"],
            "unrestricted_mwfn": m_sum.get("is_unrestricted"),
            "core_electrons_mwfn": m_sum.get("core_electrons"),
            "alpha_homo": m_sum.get("alpha_homo_index") or m_sum.get("homo_index"),
            "alpha_lumo": m_sum.get("alpha_lumo_index") or m_sum.get("lumo_index"),
            "beta_homo": m_sum.get("beta_homo_index"),
            "beta_lumo": m_sum.get("beta_lumo_index"),
            "gap_ev_quick": q_sum.get("homo_lumo_gap_ev"),
            "gap_ev_mwfn": m_sum.get("homo_lumo_gap_ev"),
            "gap_delta_ev": round(gap_delta, 6) if gap_delta is not None else None,
            "beta_gap_ev_mwfn": m_sum.get("beta_gap_ev"),
        }
        wavefunction_results.append(rec)

    # Extra large user files (e.g., OPV dimer) — benchmarked locally, never committed
    for extra in args.extra_fchk:
        ep = Path(extra)
        if ep.is_file():
            quick = run_validate_cli(repo_root, "inspect", str(ep))
            wavefunction_results.append({
                "label": f"Large OPV dimer ({ep.name})",
                "file": ep.name,
                "size_kb": round(ep.stat().st_size / 1024.0, 1),
                "quick_ms": round(quick["elapsed_ms"], 2),
                "mwfn_ms": None,
                "atoms_quick": quick["atom_count"],
                "atoms_mwfn": None,
                "orbs_quick": quick["orbital_count"],
                "orbs_mwfn": None,
                "unrestricted_mwfn": quick["summary"].get("is_unrestricted"),
                "core_electrons_mwfn": quick["summary"].get("core_electrons"),
                "alpha_homo": quick["summary"].get("homo_index"),
                "alpha_lumo": quick["summary"].get("lumo_index"),
                "beta_homo": None,
                "beta_lumo": None,
                "gap_ev_quick": quick["summary"].get("homo_lumo_gap_ev"),
                "gap_ev_mwfn": None,
                "gap_delta_ev": None,
                "beta_gap_ev_mwfn": None,
            })

    # Cube & Marching Cubes vs Multiwfn 3.8 Menu 12 surface area/volume on H2O & CH3Cl
    cube_results = []
    for cname, rel in [("H2O", "H2O.fch"), ("CH3Cl", "CH3Cl.fchk")]:
        fpath = examples_dir / rel
        if not fpath.is_file():
            continue
        with tempfile.TemporaryDirectory() as td:
            # Generate medium-quality density + totesp cube via Multiwfn 3.8
            subprocess.run(
                [str(mwfn), str(fpath)],
                input="5\n1\n2\n2\n0\n5\n12\n1\n2\n0\nq\n",
                text=True,
                capture_output=True,
                cwd=td,
                timeout=180,
            )
            dens_cub = next(Path(td).glob("*density.cub"), None)
            esp_cub = next(Path(td).glob("*totesp.cub"), None)
            m12 = run_mwfn_surface_menu12(mwfn, fpath)
            if dens_cub:
                wc_dens = run_validate_cli(repo_root, "cube", str(dens_cub), "0.001")
                py_dens = parse_cube_reference_python(dens_cub)
                max_val_diff = max(
                    abs(a - b)
                    for a, b in zip(
                        wc_dens["first_6_values"] + wc_dens["last_6_values"],
                        py_dens["first_6_values"] + py_dens["last_6_values"],
                    )
                )
                area_diff_pct = (
                    abs(wc_dens["positive_area_ang2"] - m12["area_ang2"]) / m12["area_ang2"] * 100.0
                    if m12["area_ang2"]
                    else None
                )
                vol_diff_pct = (
                    abs(wc_dens["positive_volume_ang3"] - m12["volume_ang3"]) / m12["volume_ang3"] * 100.0
                    if m12["volume_ang3"]
                    else None
                )
                cube_results.append({
                    "molecule": cname,
                    "dims": wc_dens["dims"],
                    "voxel_count": wc_dens["voxel_count"],
                    "parse_ms": round(wc_dens["parse_ms"], 2),
                    "mc_ms": round(wc_dens["mc_ms"], 2),
                    "max_pointwise_diff": max_val_diff,
                    "mc_triangles": wc_dens["positive_triangles"],
                    "mc_area_ang2": round(wc_dens["positive_area_ang2"], 3),
                    "mwfn_menu12_area_ang2": m12["area_ang2"],
                    "area_rel_diff_pct": round(area_diff_pct, 2) if area_diff_pct is not None else None,
                    "mc_volume_ang3": round(wc_dens["positive_volume_ang3"], 3),
                    "mwfn_menu12_volume_ang3": m12["volume_ang3"],
                    "vol_rel_diff_pct": round(vol_diff_pct, 2) if vol_diff_pct is not None else None,
                    "esp_cube_present": esp_cub is not None,
                })

    report = {
        "wavefunction_benchmarks": wavefunction_results,
        "cube_and_marching_cubes_benchmarks": cube_results,
    }
    text = json.dumps(report, indent=2, ensure_ascii=False)
    print(text)
    if args.json_out:
        Path(args.json_out).write_text(text + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
