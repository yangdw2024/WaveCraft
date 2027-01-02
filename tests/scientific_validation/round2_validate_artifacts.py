"""Strict structural validation for real WaveCraft export artifacts."""

from __future__ import annotations

import argparse
import math
import re
from pathlib import Path


def xyz(path: Path) -> dict:
    lines = path.read_text(encoding="utf-8").splitlines()
    n = int(lines[0].strip())
    rows = [line.split() for line in lines[2:] if line.strip()]
    assert len(rows) == n, (len(rows), n)
    elements = [row[0] for row in rows]
    coords = [[float(v) for v in row[1:4]] for row in rows]
    assert all(len(row) == 3 and all(math.isfinite(v) for v in row) for row in coords)
    return {"atoms": n, "elements": sorted(set(elements)), "coordinate_columns": 3, "unit": "Angstrom (Multiwfn XYZ convention)"}


def cube(path: Path) -> dict:
    lines = path.read_text(encoding="ascii", errors="strict").splitlines()
    head = lines[2].split()
    natoms = abs(int(head[0]))
    dims = [int(lines[i].split()[0]) for i in (3, 4, 5)]
    units = "Angstrom" if any(int(lines[i].split()[0]) < 0 for i in (3, 4, 5)) else "Bohr"
    atom_start = 6
    atoms = lines[atom_start : atom_start + natoms]
    values = [float(v) for line in lines[atom_start + natoms :] for v in line.split()]
    expected = dims[0] * dims[1] * dims[2]
    assert len(atoms) == natoms and len(values) == expected, (len(atoms), natoms, len(values), expected)
    assert all(math.isfinite(v) for v in values)
    return {"atoms": natoms, "dimensions": dims, "unit": units, "grid_values": len(values), "min": min(values), "max": max(values)}


def fchk(path: Path) -> dict:
    text = path.read_text(encoding="ascii", errors="strict")
    def integer(label: str) -> int:
        m = re.search(rf"^{re.escape(label)}\s+I\s+(-?\d+)\s*$", text, re.MULTILINE)
        assert m, label
        return int(m.group(1))
    def count(label: str) -> int:
        m = re.search(rf"^{re.escape(label)}\s+[RI]\s+N=\s*(\d+)\s*$", text, re.MULTILINE)
        assert m, label
        return int(m.group(1))
    return {
        "atoms": integer("Number of atoms"),
        "basis_functions": integer("Number of basis functions"),
        "atomic_numbers_declared": count("Atomic numbers"),
        "nuclear_charges_declared": count("Nuclear charges"),
        "coordinates_declared": count("Current cartesian coordinates"),
        "alpha_coefficients_declared": count("Alpha MO coefficients"),
        "bytes": path.stat().st_size,
    }


def mwfn(path: Path) -> dict:
    lines = path.read_text(encoding="ascii", errors="strict").splitlines()
    center_line = next(line for line in lines if line.startswith("Ncenter="))
    n = int(center_line.split("=")[1])
    start = lines.index("$Centers") + 1
    rows = [line for line in lines[start:] if re.match(r"^\s*\d+\s+\S+\s+\d+", line)]
    assert len(rows) >= n, (len(rows), n)
    return {"atoms": n, "center_rows": n, "bytes": path.stat().st_size}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--xyz", type=Path, required=True)
    ap.add_argument("--cube", type=Path, required=True)
    ap.add_argument("--fchk", type=Path, required=True)
    ap.add_argument("--mwfn", type=Path, required=True)
    ap.add_argument("--expected-atoms", type=int, default=None, help="Optional expected atom count check")
    args = ap.parse_args()
    result = {"xyz": xyz(args.xyz), "cube": cube(args.cube), "fchk": fchk(args.fchk), "mwfn": mwfn(args.mwfn)}
    counts = {result[k]["atoms"] for k in ("xyz", "cube", "fchk", "mwfn")}
    assert len(counts) == 1, f"Atom count mismatch across formats: {result}"
    if args.expected_atoms is not None:
        assert next(iter(counts)) == args.expected_atoms, (counts, args.expected_atoms)
    print(result)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
