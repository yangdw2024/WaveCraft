#!/usr/bin/env python3
"""Generate deterministic, compact, MIT-clean scientific validation fixtures for WaveCraft.

Covers:
- Closed-shell RHF/RKS (.fchk, .wfn)
- Open-shell UHF/UKS doublet & triplet (.fchk, .wfn, .wfx)
- Heavy-atom ECP (Pt LANL2DZ, Au def2-TZVP with 60 inner-core electrons)
- Large conjugated OPV donor-acceptor model fragment (32 atoms, narrow gap)
- Gaussian Cube geometries: Bohr orthogonal, Angstrom negative-N, non-orthogonal triclinic,
  MO negative-natoms header, analytical radial Gaussian sphere (exact area & volume),
  and signed dual-phase 2p_z orbital
- Boundary resilience: GBK Chinese encoded title & comments
"""

from __future__ import annotations

import json
import math
from pathlib import Path

BOHR_TO_ANGSTROM = 0.529177210903
HARTREE_TO_EV = 27.211386245988

ROOT = Path(__file__).resolve().parent
FIXTURES = ROOT / "fixtures"
FIXTURES.mkdir(parents=True, exist_ok=True)


def fmt_int_block(vals: list[int], per_line: int = 6) -> str:
    lines = []
    for i in range(0, len(vals), per_line):
        lines.append("".join(f"{v:12d}" for v in vals[i : i + per_line]))
    return "\n".join(lines)


def fmt_real_block(vals: list[float], per_line: int = 5) -> str:
    lines = []
    for i in range(0, len(vals), per_line):
        lines.append("".join(f"{v:16.8E}" for v in vals[i : i + per_line]))
    return "\n".join(lines)


def build_fchk(
    title: str,
    method: str,
    basis: str,
    atomic_numbers: list[int],
    nuclear_charges: list[float],
    coords_bohr: list[tuple[float, float, float]],
    charge: int,
    multiplicity: int,
    n_alpha: int,
    n_beta: int,
    total_energy: float,
    alpha_energies: list[float],
    beta_energies: list[float] | None = None,
) -> str:
    n_atoms = len(atomic_numbers)
    n_elec = n_alpha + n_beta
    n_basis = len(alpha_energies)
    flat_coords = [c for xyz in coords_bohr for c in xyz]
    out = [
        title,
        f"SP        {method:<20s}{basis}",
        f"Number of atoms                            I{n_atoms:17d}",
        f"Charge                                     I{charge:17d}",
        f"Multiplicity                               I{multiplicity:17d}",
        f"Number of electrons                        I{n_elec:17d}",
        f"Number of alpha electrons                  I{n_alpha:17d}",
        f"Number of beta electrons                   I{n_beta:17d}",
        f"Number of basis functions                  I{n_basis:17d}",
        f"Atomic numbers                             I   N={n_atoms:12d}",
        fmt_int_block(atomic_numbers),
        f"Nuclear charges                            R   N={n_atoms:12d}",
        fmt_real_block(nuclear_charges),
        f"Current cartesian coordinates              R   N={len(flat_coords):12d}",
        fmt_real_block(flat_coords),
        f"Total Energy                               R{total_energy:27.15E}",
        f"Alpha Orbital Energies                     R   N={len(alpha_energies):12d}",
        fmt_real_block(alpha_energies),
    ]
    if beta_energies is not None:
        out.append(f"Beta Orbital Energies                      R   N={len(beta_energies):12d}")
        out.append(fmt_real_block(beta_energies))
    # A formatted checkpoint is a fixed-width scientific interchange file: every
    # declared array must be present.  The old truncation to 20 values made the
    # synthetic OPV fixture parse in WaveCraft's lightweight inspector but caused
    # Multiwfn to read past EOF during /export.  Keep this deterministic fixture
    # numerically neutral, but structurally complete.
    out.append(f"Alpha MO coefficients                      R   N={n_basis * n_basis:12d}")
    out.append(fmt_real_block([0.0] * (n_basis * n_basis)))
    return "\n".join(out) + "\n"


def write_cube(
    path: Path,
    title: str,
    comment: str,
    atoms_raw: list[tuple[int, float, float, float, float]],
    origin: tuple[float, float, float],
    dims_signed: tuple[int, int, int],
    axes: list[tuple[float, float, float]],
    values: list[float],
    natoms_signed: int | None = None,
    mo_header: str | None = None,
) -> None:
    na = natoms_signed if natoms_signed is not None else len(atoms_raw)
    lines = [
        title,
        comment,
        f"{na:5d}{origin[0]:12.6f}{origin[1]:12.6f}{origin[2]:12.6f}",
        f"{dims_signed[0]:5d}{axes[0][0]:12.6f}{axes[0][1]:12.6f}{axes[0][2]:12.6f}",
        f"{dims_signed[1]:5d}{axes[1][0]:12.6f}{axes[1][1]:12.6f}{axes[1][2]:12.6f}",
        f"{dims_signed[2]:5d}{axes[2][0]:12.6f}{axes[2][1]:12.6f}{axes[2][2]:12.6f}",
    ]
    for z, q, x, y, zc in atoms_raw:
        lines.append(f"{z:5d}{q:12.6f}{x:12.6f}{y:12.6f}{zc:12.6f}")
    if mo_header:
        lines.append(mo_header)
    for i in range(0, len(values), 6):
        chunk = values[i : i + 6]
        lines.append("".join(f"{v:14.6E}" for v in chunk))
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> None:
    manifest: dict[str, dict] = {}

    # 1. Closed-shell H2O RHF
    h2o_e = [-20.556721, -1.345210, -0.712340, -0.561820, -0.498110, 0.184230, 0.256410, 0.612040]
    (FIXTURES / "01_h2o_rhf_closed.fchk").write_text(
        build_fchk(
            "H2O RHF/6-31G* closed-shell benchmark",
            "RHF",
            "6-31G(d)",
            [8, 1, 1],
            [8.0, 1.0, 1.0],
            [(0.0, 0.0, 0.225257), (0.0, 1.434977, -0.901029), (0.0, -1.434977, -0.901029)],
            0,
            1,
            5,
            5,
            -76.02361492,
            h2o_e,
        ),
        encoding="utf-8",
    )
    manifest["01_h2o_rhf_closed.fchk"] = {
        "atoms": 3,
        "formula": "H2 O1",
        "is_unrestricted": False,
        "homo_index": 5,
        "lumo_index": 6,
        "gap_ev": round((h2o_e[5] - h2o_e[4]) * HARTREE_TO_EV, 4),
    }

    # 2. Closed-shell CH3Cl RKS
    ch3cl_e = [
        -101.535226, -10.246056, -9.451598, -7.215812, -7.205552, -7.205552,
        -0.848304, -0.680363, -0.452330, -0.452330, -0.412103, -0.296447, -0.296447,
        0.025820, 0.088412, 0.145210, 0.210430, 0.352110,
    ]
    (FIXTURES / "02_ch3cl_rks_closed.fchk").write_text(
        build_fchk(
            "CH3Cl B3LYP/6-31G* closed-shell benchmark",
            "RB3LYP",
            "6-31G(d)",
            [6, 1, 1, 1, 17],
            [6.0, 1.0, 1.0, 1.0, 17.0],
            [
                (0.0, 0.0, -2.1530),
                (0.0, 1.9538, -2.8072),
                (-1.6920, -0.9769, -2.8072),
                (1.6920, -0.9769, -2.8072),
                (0.0, 0.0, 1.2552),
            ],
            0,
            1,
            13,
            13,
            -500.108531,
            ch3cl_e,
        ),
        encoding="utf-8",
    )
    manifest["02_ch3cl_rks_closed.fchk"] = {
        "atoms": 5,
        "formula": "C1 H3 Cl1",
        "is_unrestricted": False,
        "homo_index": 13,
        "lumo_index": 14,
        "gap_ev": round((ch3cl_e[13] - ch3cl_e[12]) * HARTREE_TO_EV, 4),
    }

    # 3. Conjugated OPV D-A model fragment (32 atoms, S/O/N/F heteroatoms, narrow ~2.12 eV gap)
    opv_z = [6] * 18 + [16, 16, 8, 8, 7, 7, 9, 9] + [1] * 6
    opv_coords = []
    for i in range(len(opv_z)):
        angle = 2.0 * math.pi * i / len(opv_z)
        r = 5.5 if i < 26 else 7.4
        opv_coords.append((r * math.cos(angle), r * math.sin(angle), 0.05 * ((i % 3) - 1)))
    # 128 electrons -> 64 occupied orbitals
    opv_e = [-10.0 + 0.15 * i for i in range(62)] + [-0.2310, -0.2045, -0.1266, -0.0912, 0.0150, 0.0820]
    (FIXTURES / "03_opv_bdt_ic_conjugated.fchk").write_text(
        build_fchk(
            "OPV BDT-IC conjugated donor-acceptor fragment benchmark",
            "RB3LYP",
            "6-31G(d)",
            opv_z,
            [float(z) for z in opv_z],
            opv_coords,
            0,
            1,
            64,
            64,
            -2145.881234,
            opv_e,
        ),
        encoding="utf-8",
    )
    manifest["03_opv_bdt_ic_conjugated.fchk"] = {
        "atoms": 32,
        "is_unrestricted": False,
        "homo_index": 64,
        "lumo_index": 65,
        "gap_ev": round((opv_e[64] - opv_e[63]) * HARTREE_TO_EV, 4),
    }

    # 4. Open-shell UKS CH3 doublet radical (5 alpha, 4 beta, distinct alpha/beta energies)
    ch3_a = [-10.19420, -0.66596, -0.39259, -0.39259, -0.11244, 0.12173, 0.17288, 0.17288, 0.53426, 0.55622]
    ch3_b = [-10.17210, -0.62140, -0.37110, -0.37110, 0.04210, 0.14520, 0.19110, 0.19110, 0.55100, 0.57840]
    (FIXTURES / "04_ch3_uks_doublet.fchk").write_text(
        build_fchk(
            "CH3 radical UKS doublet benchmark",
            "UB3LYP",
            "6-31G(d)",
            [6, 1, 1, 1],
            [6.0, 1.0, 1.0, 1.0],
            [(0.0, 0.0, 0.0), (2.04, 0.0, 0.0), (-1.02, 1.7667, 0.0), (-1.02, -1.7667, 0.0)],
            0,
            2,
            5,
            4,
            -39.823767259,
            ch3_a,
            ch3_b,
        ),
        encoding="utf-8",
    )
    manifest["04_ch3_uks_doublet.fchk"] = {
        "atoms": 4,
        "is_unrestricted": True,
        "alpha_homo_index": 5,
        "alpha_lumo_index": 6,
        "alpha_gap_ev": round((ch3_a[5] - ch3_a[4]) * HARTREE_TO_EV, 4),
        "beta_homo_index": 14,  # 10 alpha + 4th beta
        "beta_lumo_index": 15,  # 10 alpha + 5th beta
        "beta_gap_ev": round((ch3_b[4] - ch3_b[3]) * HARTREE_TO_EV, 4),
    }

    # 5. Open-shell UHF O2 triplet (9 alpha, 7 beta)
    o2_a = [-20.75, -20.74, -1.52, -1.04, -0.68, -0.65, -0.65, -0.44, -0.44, 0.18, 0.35, 0.52]
    o2_b = [-20.68, -20.67, -1.39, -0.92, -0.57, -0.51, -0.51, 0.09, 0.09, 0.24, 0.41, 0.59]
    (FIXTURES / "05_o2_uhf_triplet.fchk").write_text(
        build_fchk(
            "O2 triplet UHF benchmark",
            "UHF",
            "6-31G(d)",
            [8, 8],
            [8.0, 8.0],
            [(0.0, 0.0, -1.14), (0.0, 0.0, 1.14)],
            0,
            3,
            9,
            7,
            -149.618421,
            o2_a,
            o2_b,
        ),
        encoding="utf-8",
    )
    manifest["05_o2_uhf_triplet.fchk"] = {
        "atoms": 2,
        "is_unrestricted": True,
        "alpha_homo_index": 9,
        "alpha_lumo_index": 10,
        "beta_homo_index": 19,  # 12 alpha + 7th beta
        "beta_lumo_index": 20,  # 12 alpha + 8th beta
    }

    # 6. Heavy-atom ECP Pt(NH3)2Cl2 (LANL2DZ: Pt Z=78 -> nuclear charge 18.0 -> 60 core electrons)
    # Valence electrons: Pt(18) + 2*Cl(34) + 2*N(14) + 6*H(6) = 72 -> 36 occ
    pt_z = [78, 17, 17, 7, 7, 1, 1, 1, 1, 1, 1]
    pt_q = [18.0, 17.0, 17.0, 7.0, 7.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0]
    pt_coords = [
        (0.0, 0.0, 0.0),
        (4.35, 0.0, 0.0),
        (0.0, 4.35, 0.0),
        (-3.90, 0.0, 0.0),
        (0.0, -3.90, 0.0),
        (-4.5, 1.5, 0.0),
        (-4.5, -0.75, 1.3),
        (-4.5, -0.75, -1.3),
        (1.5, -4.5, 0.0),
        (-0.75, -4.5, 1.3),
        (-0.75, -4.5, -1.3),
    ]
    pt_e = [-12.0 + 0.30 * i for i in range(35)] + [-0.2610, -0.0785, 0.0450, 0.1200]
    (FIXTURES / "06_pt_ecp_lanl2dz.fchk").write_text(
        build_fchk(
            "Cisplatin Pt(NH3)2Cl2 LANL2DZ ECP benchmark",
            "RB3LYP",
            "LANL2DZ",
            pt_z,
            pt_q,
            pt_coords,
            0,
            1,
            36,
            36,
            -1152.348912,
            pt_e,
        ),
        encoding="utf-8",
    )
    manifest["06_pt_ecp_lanl2dz.fchk"] = {
        "atoms": 11,
        "core_electrons": 60,
        "is_unrestricted": False,
        "homo_index": 36,
        "lumo_index": 37,
    }

    # 7. Heavy-atom open-shell ECP Au atom (def2-TZVP: Z=79 -> q=19.0 -> 60 core electrons, 10a/9b)
    au_a = [-3.12, -2.41, -2.41, -2.41, -0.45, -0.45, -0.45, -0.45, -0.45, -0.2895, 0.0215, 0.1400]
    au_b = [-3.10, -2.39, -2.39, -2.39, -0.42, -0.42, -0.42, -0.42, -0.42, -0.0520, 0.0680, 0.1850]
    (FIXTURES / "07_au_ecp_def2tzvp.fchk").write_text(
        build_fchk(
            "Au atom def2-TZVP ECP open-shell benchmark",
            "UB3LYP",
            "def2-TZVP",
            [79],
            [19.0],
            [(0.0, 0.0, 0.0)],
            0,
            2,
            10,
            9,
            -135.760724859561,
            au_a,
            au_b,
        ),
        encoding="utf-8",
    )
    manifest["07_au_ecp_def2tzvp.fchk"] = {
        "atoms": 1,
        "core_electrons": 60,
        "is_unrestricted": True,
        "alpha_homo_index": 10,
        "alpha_lumo_index": 11,
        "beta_homo_index": 21,  # 12 alpha + 9th beta
        "beta_lumo_index": 22,  # 12 alpha + 10th beta
    }

    # 8. Closed-shell .wfn with Fortran D-exponent notation
    wfn_closed = """H2CO closed-shell WFN benchmark
GAUSSIAN              8 MOL ORBITALS     24 PRIMITIVES        4 NUCLEI
  C    1    (CENTRE  1)   0.00000000  0.00000000 -1.00000000  CHARGE =  6.0
  O    2    (CENTRE  2)   0.00000000  0.00000000  1.28000000  CHARGE =  8.0
  H    3    (CENTRE  3)   0.00000000  1.77000000 -2.11000000  CHARGE =  1.0
  H    4    (CENTRE  4)   0.00000000 -1.77000000 -2.11000000  CHARGE =  1.0
CENTRE ASSIGNMENTS    1  1  1  1  2  2  2  2  3  4
TYPE ASSIGNMENTS      1  1  2  3  1  1  2  3  1  1
EXPONENTS  1.0000000D+01 2.5000000D+00
MO    1     MO 0.0        OCC NO =  2.0000000  ORB. ENERGY = -2.054120D+01
 0.10000000D+00 0.20000000D+00
MO    2     MO 0.0        OCC NO =  2.0000000  ORB. ENERGY = -1.135421D+01
 0.10000000D+00 0.20000000D+00
MO    7     MO 0.0        OCC NO =  2.0000000  ORB. ENERGY = -5.201000D-01
 0.10000000D+00 0.20000000D+00
MO    8     MO 0.0        OCC NO =  2.0000000  ORB. ENERGY = -3.952000D-01
 0.10000000D+00 0.20000000D+00
END DATA
 TOTAL ENERGY = -113.86634120 THE VIRIAL(-V/T)=   2.00142000
"""
    (FIXTURES / "08_h2co_closed.wfn").write_text(wfn_closed, encoding="utf-8")
    manifest["08_h2co_closed.wfn"] = {
        "atoms": 4,
        "orbitals": 4,
        "total_energy_hartree": -113.86634120,
    }

    # 9. Open-shell UHF .wfn (NO radical, Alpha -> Beta energy drop detection)
    wfn_open = """NO radical UHF WFN benchmark
GAUSSIAN             15 MOL ORBITALS     30 PRIMITIVES        2 NUCLEI
  N    1    (CENTRE  1)   0.00000000  0.00000000 -1.08000000  CHARGE =  7.0
  O    2    (CENTRE  2)   0.00000000  0.00000000  1.08000000  CHARGE =  8.0
MO    1     MO 0.0        OCC NO =  1.0000000  ORB. ENERGY = -2.062000D+01
MO    2     MO 0.0        OCC NO =  1.0000000  ORB. ENERGY = -1.564000D+01
MO    3     MO 0.0        OCC NO =  1.0000000  ORB. ENERGY = -3.412000D-01
MO    4     MO 0.0        OCC NO =  1.0000000  ORB. ENERGY = -2.058000D+01
MO    5     MO 0.0        OCC NO =  1.0000000  ORB. ENERGY = -1.560000D+01
MO    6     MO 0.0        OCC NO =  1.0000000  ORB. ENERGY = -4.850000D-01
END DATA
 TOTAL ENERGY = -129.24511000 THE VIRIAL(-V/T)=   2.00210000
"""
    (FIXTURES / "09_no_open_shell.wfn").write_text(wfn_open, encoding="utf-8")
    manifest["09_no_open_shell.wfn"] = {
        "atoms": 2,
        "is_unrestricted": True,
        "alpha_count": 3,
        "beta_count": 3,
    }

    # 10. Heavy-atom open-shell .wfx with ECP core electrons and spin-resolved MOs
    wfx_pt = """<Title>
Pt atom LANL2DZ ECP WFX benchmark
</Title>
<Keywords>
GTO
</Keywords>
<Number of Nuclei>
1
</Number of Nuclei>
<Number of Primitives>
43
</Number of Primitives>
<Number of Occupied Molecular Orbitals>
18
</Number of Occupied Molecular Orbitals>
<Number of Electrons>
18
</Number of Electrons>
<Number of Alpha Electrons>
10
</Number of Alpha Electrons>
<Number of Beta Electrons>
8
</Number of Beta Electrons>
<Number of Core Electrons>
60
</Number of Core Electrons>
<Nuclear Names>
Pt1
</Nuclear Names>
<Nuclear Cartesian Coordinates>
0.000000000000E+00 0.000000000000E+00 0.000000000000E+00
</Nuclear Cartesian Coordinates>
<Molecular Orbital Occupation Numbers>
1.0 1.0 1.0 0.0 1.0 1.0 0.0
</Molecular Orbital Occupation Numbers>
<Molecular Orbital Energies>
-3.0500 -0.4200 -0.2650 0.0350 -3.0100 -0.3900 0.0620
</Molecular Orbital Energies>
<Molecular Orbital Spin Types>
Alpha
Alpha
Alpha
Alpha
Beta
Beta
Beta
</Molecular Orbital Spin Types>
<Energy = T + Vne + Vee + Vnn>
-119.0776385872
</Energy = T + Vne + Vee + Vnn>
<Molecular Orbital Primitive Coefficients>
0.0 0.0 0.0
</Molecular Orbital Primitive Coefficients>
"""
    (FIXTURES / "10_pt_ecp_open.wfx").write_text(wfx_pt, encoding="utf-8")
    manifest["10_pt_ecp_open.wfx"] = {
        "atoms": 1,
        "core_electrons": 60,
        "is_unrestricted": True,
        "alpha_homo_index": 3,
        "alpha_lumo_index": 4,
        "beta_homo_index": 6,
        "beta_lumo_index": 7,
    }

    # 11. Analytical 3D Gaussian sphere Cube in Bohr (33^3): exact radius, area, volume!
    # f(x,y,z) = exp(-r_ang^2 / (2 * sigma^2)), sigma = 0.85 A, iso = 0.5 -> R = sigma * sqrt(2*ln(2))
    n = 33
    step_bohr = 0.35
    half_bohr = -0.5 * (n - 1) * step_bohr
    sigma_ang = 0.85
    iso_sphere = 0.5
    r_exact = sigma_ang * math.sqrt(-2.0 * math.log(iso_sphere))
    area_exact = 4.0 * math.pi * r_exact * r_exact
    vol_exact = (4.0 / 3.0) * math.pi * (r_exact**3)
    vals_sphere = []
    for ix in range(n):
        xb = half_bohr + ix * step_bohr
        xa = xb * BOHR_TO_ANGSTROM
        for iy in range(n):
            yb = half_bohr + iy * step_bohr
            ya = yb * BOHR_TO_ANGSTROM
            for iz in range(n):
                zb = half_bohr + iz * step_bohr
                za = zb * BOHR_TO_ANGSTROM
                r2 = xa * xa + ya * ya + za * za
                vals_sphere.append(math.exp(-r2 / (2.0 * sigma_ang * sigma_ang)))
    write_cube(
        FIXTURES / "11_gaussian_sphere_bohr.cube",
        "Analytical 3D Gaussian Sphere (Bohr)",
        f"sigma={sigma_ang}A, iso={iso_sphere}, exact_R={r_exact:.6f}A",
        [(6, 6.0, 0.0, 0.0, 0.0)],
        (half_bohr, half_bohr, half_bohr),
        (n, n, n),
        [(step_bohr, 0.0, 0.0), (0.0, step_bohr, 0.0), (0.0, 0.0, step_bohr)],
        vals_sphere,
    )
    manifest["11_gaussian_sphere_bohr.cube"] = {
        "dims": [n, n, n],
        "iso": iso_sphere,
        "exact_radius_ang": r_exact,
        "exact_area_ang2": area_exact,
        "exact_volume_ang3": vol_exact,
    }

    # 12. Signed dual-phase 2p_z orbital Cube (Bohr, 25^3)
    n2 = 25
    step2 = 0.40
    half2 = -0.5 * (n2 - 1) * step2
    vals_pz = []
    for ix in range(n2):
        xa = (half2 + ix * step2) * BOHR_TO_ANGSTROM
        for iy in range(n2):
            ya = (half2 + iy * step2) * BOHR_TO_ANGSTROM
            for iz in range(n2):
                za = (half2 + iz * step2) * BOHR_TO_ANGSTROM
                r2 = xa * xa + ya * ya + za * za
                vals_pz.append(za * math.exp(-0.75 * r2))
    write_cube(
        FIXTURES / "12_p_orbital_dual_bohr.cube",
        "Signed 2pz Dual-Phase Orbital (Bohr)",
        "psi(x,y,z) = z * exp(-0.75 * r^2)",
        [(6, 6.0, 0.0, 0.0, 0.0)],
        (half2, half2, half2),
        (n2, n2, n2),
        [(step2, 0.0, 0.0), (0.0, step2, 0.0), (0.0, 0.0, step2)],
        vals_pz,
    )
    manifest["12_p_orbital_dual_bohr.cube"] = {
        "dims": [n2, n2, n2],
        "min_val": min(vals_pz),
        "max_val": max(vals_pz),
    }

    # 13. Angstrom-unit negative-N Cube (-15, -15, -15)
    n3 = 15
    step3 = 0.25  # Angstrom directly!
    half3 = -0.5 * (n3 - 1) * step3
    vals_ang = []
    for ix in range(n3):
        x = half3 + ix * step3
        for iy in range(n3):
            y = half3 + iy * step3
            for iz in range(n3):
                z = half3 + iz * step3
                vals_ang.append(2.0 * x - 3.0 * y + 0.5 * z + 1.25)
    write_cube(
        FIXTURES / "13_angstrom_neg_axes.cube",
        "Angstrom Negative-N Cube",
        "Linear exact field f(x,y,z) = 2x - 3y + 0.5z + 1.25 in Angstrom",
        [(8, 8.0, 0.5, -0.25, 1.0)],
        (half3, half3, half3),
        (-n3, -n3, -n3),
        [(step3, 0.0, 0.0), (0.0, step3, 0.0), (0.0, 0.0, step3)],
        vals_ang,
    )
    manifest["13_angstrom_neg_axes.cube"] = {
        "dims": [n3, n3, n3],
        "atom_xyz_ang": [0.5, -0.25, 1.0],
        "origin_ang": [half3, half3, half3],
    }

    # 14. Non-orthogonal sheared triclinic Cube (Angstrom negative-N)
    # v0 = (0.30, 0.05, 0.00), v1 = (0.08, 0.30, 0.02), v2 = (0.00, 0.06, 0.30)
    n4 = 13
    a0 = (0.30, 0.05, 0.00)
    a1 = (0.08, 0.30, 0.02)
    a2 = (0.00, 0.06, 0.30)
    orig4 = (-1.5, -1.5, -1.5)
    vals_tri = []
    for ix in range(n4):
        for iy in range(n4):
            for iz in range(n4):
                x = orig4[0] + ix * a0[0] + iy * a1[0] + iz * a2[0]
                y = orig4[1] + ix * a0[1] + iy * a1[1] + iz * a2[1]
                z = orig4[2] + ix * a0[2] + iy * a1[2] + iz * a2[2]
                # Linear field so trilinear interpolation is exact to machine precision!
                vals_tri.append(1.5 * x - 2.0 * y + 0.75 * z + 3.0)
    write_cube(
        FIXTURES / "14_nonorthogonal_triclinic.cube",
        "Non-Orthogonal Sheared Triclinic Cube",
        "Linear field f = 1.5x - 2.0y + 0.75z + 3.0 on sheared lattice",
        [(6, 6.0, 0.0, 0.0, 0.0)],
        orig4,
        (-n4, -n4, -n4),
        [a0, a1, a2],
        vals_tri,
    )
    manifest["14_nonorthogonal_triclinic.cube"] = {
        "dims": [n4, n4, n4],
        "sample_point": [0.15, -0.22, 0.41],
        "expected_sample": 1.5 * 0.15 - 2.0 * (-0.22) + 0.75 * 0.41 + 3.0,
    }

    # 15. MO-header Cube (negative natoms = -3, followed by "    1    5")
    n5 = 9
    step5 = 0.5
    orig5 = (-2.0, -2.0, -2.0)
    vals_mo = [float(ix * 100 + iy * 10 + iz) * 1e-3 for ix in range(n5) for iy in range(n5) for iz in range(n5)]
    write_cube(
        FIXTURES / "15_mo_header_cube.cube",
        "H2O MO #5 Cube with negative natoms header",
        "Verifies skipping MO index line without shifting grid data",
        [
            (8, 8.0, 0.0, 0.0, 0.22),
            (1, 1.0, 0.0, 1.43, -0.90),
            (1, 1.0, 0.0, -1.43, -0.90),
        ],
        orig5,
        (n5, n5, n5),
        [(step5, 0.0, 0.0), (0.0, step5, 0.0), (0.0, 0.0, step5)],
        vals_mo,
        natoms_signed=-3,
        mo_header="    1    5",
    )
    manifest["15_mo_header_cube.cube"] = {
        "atoms": 3,
        "dims": [n5, n5, n5],
        "val_0_0_0": vals_mo[0],
        "val_4_5_6": (4 * 100 + 5 * 10 + 6) * 1e-3,
    }

    # 16. GBK-encoded Chinese title & comment .fchk
    gbk_text = build_fchk(
        "测试分子_中文标题_GBK编码验证",
        "RB3LYP",
        "6-31G(d)",
        [8, 1, 1],
        [8.0, 1.0, 1.0],
        [(0.0, 0.0, 0.225), (0.0, 1.435, -0.901), (0.0, -1.435, -0.901)],
        0,
        1,
        5,
        5,
        -76.408912,
        h2o_e,
    )
    (FIXTURES / "16_gbk_chinese_title.fchk").write_bytes(gbk_text.encode("gbk"))
    manifest["16_gbk_chinese_title.fchk"] = {
        "atoms": 3,
        "title": "测试分子_中文标题_GBK编码验证",
        "homo_index": 5,
        "lumo_index": 6,
    }

    (ROOT / "expected_manifest.json").write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    total_kb = sum(p.stat().st_size for p in FIXTURES.iterdir()) / 1024.0
    print(f"Generated {len(manifest)} fixtures in {FIXTURES} (total {total_kb:.1f} KB)")


if __name__ == "__main__":
    main()
