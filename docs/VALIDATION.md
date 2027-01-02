# WaveCraft Scientific Validation Report

> **Contract Reference**: Multiwfn **`2026.12.11` – `2026.12.28`** (Libreta ESP engine) — backward-compatible with Multiwfn 3.8 (`2026-Jan-7`)  
> **Automated Suite**: [`tests/scientific_validation/`](../tests/scientific_validation/) + [`crates/wavecraft-core/tests/scientific_validation.rs`](../crates/wavecraft-core/tests/scientific_validation.rs) + [`crates/wavecraft-core/tests/multiwfn_2026_12_26_validation.rs`](../crates/wavecraft-core/tests/multiwfn_2026_12_26_validation.rs)  
> **Reproducibility Script**: [`tests/scientific_validation/verify_against_multiwfn.py`](../tests/scientific_validation/verify_against_multiwfn.py) · [`tests/scientific_validation/full_functional_matrix.py`](../tests/scientific_validation/full_functional_matrix.py)

WaveCraft separates **internal unit tests** from **external reference validation**. Every core parser (`crates/wavecraft-core/src/parser.rs`) and volumetric Marching Cubes engine (`crates/wavecraft-core/src/cube.rs`) is validated against both closed-form analytical ground truth (running on every CI push without external binaries) and live **Multiwfn 3.8** outputs across closed-shell, open-shell UHF/UKS, heavy-atom ECP, and large conjugated organic photovoltaic (OPV) systems.

---

## 1. Automated CI Validation Matrix (16 Standard Fixtures · Zero External Dependencies)

Executed via `cargo test --workspace` on Linux (`ubuntu-latest`), macOS (`macos-latest`), and Windows (`windows-latest`):

| # | Fixture | Category | Verified Scientific Properties | Tolerance / Acceptance Gate | Status |
| :--- | :--- | :--- | :--- | :--- | :---: |
| 01 | `01_h2o_rhf_closed.fchk` | Closed-shell RHF | 3 atoms, 8 MOs, `occ=2.0`, HOMO=5 / LUMO=6, gap | `< 1e-4 eV` vs exact $\Delta\varepsilon \cdot 27.211386$ | PASS |
| 02 | `02_ch3cl_rks_closed.fchk` | Closed-shell RKS | 5 atoms, 18 MOs, HOMO=13 / LUMO=14, C–Cl bond | `< 1e-4 eV` | PASS |
| 03 | `03_opv_bdt_ic_conjugated.fchk` | Conjugated OPV D–A | 32 atoms (C/S/O/N/F/H), 68 MOs, narrow gap (`2.1198 eV`) | `< 1e-3 eV` | PASS |
| 04 | `04_ch3_uks_doublet.fchk` | Open-shell UKS doublet | 5α/4β electrons, 20 spin MOs (`occ=1.0`), α-HOMO=5 / β-HOMO=14 | Distinct α & β gaps `< 1e-4 eV` | PASS |
| 05 | `05_o2_uhf_triplet.fchk` | Open-shell UHF triplet | 9α/7β electrons, 24 spin MOs, α-HOMO=9 / β-HOMO=19 | Exact α/β frontier indices | PASS |
| 06 | `06_pt_ecp_lanl2dz.fchk` | Heavy-atom ECP (closed) | Cisplatin Pt (`Z=78`, $Q_{\text{nuc}}=18.0$), **60 inner-core electrons** | Exact ECP core count (`60`) | PASS |
| 07 | `07_au_ecp_def2tzvp.fchk` | Heavy-atom ECP (open) | Au (`Z=79`, $Q_{\text{nuc}}=19.0$), 10α/9β, **60 core electrons** | Exact ECP core + α/β frontiers | PASS |
| 08 | `08_h2co_closed.wfn` | Closed-shell `.wfn` | Fortran `D`-exponent floats, `TOTAL ENERGY`, `OCC=2.0` | `< 1e-5 Hartree` | PASS |
| 09 | `09_no_open_shell.wfn` | Open-shell UHF `.wfn` | `OCC=1.0` Alpha→Beta energy reset split detection | Exact 3α / 3β channel split | PASS |
| 10 | `10_pt_ecp_open.wfx` | Heavy-atom open `.wfx` | `<Number of Core Electrons>`, XML spin-resolved MOs | Exact core (`60`) + α/β HOMO/LUMO | PASS |
| 11 | `11_gaussian_sphere_bohr.cube` | Bohr Cube + Marching Cubes | $33^3$ radial Gaussian; exact $R, 4\pi R^2, \frac{4}{3}\pi R^3$; Bohr round-trip | Value `< 1e-6`; area `< 2%`; vol `< 2.5%`; 100% outward normals | PASS |
| 12 | `12_p_orbital_dual_bohr.cube` | Signed Dual-Phase Orbital | $2p_z$ positive/negative lobes, symmetric area/volume, opposite $z$ centroids | Lobe symmetry `< 1e-4` | PASS |
| 13 | `13_angstrom_neg_axes.cube` | Angstrom Negative-$N$ Cube | Negative $N_x, N_y, N_z$ (`scale = 1.0`), quick stream + full parse | `< 1e-5` coords & off-grid `sample_at` | PASS |
| 14 | `14_nonorthogonal_triclinic.cube` | Non-Orthogonal Triclinic | Sheared off-diagonal 3×3 lattice, full $A^{-1}$ trilinear interpolation | `< 1e-5` at arbitrary off-grid points | PASS |
| 15 | `15_mo_header_cube.cube` | MO Negative-`natoms` Cube | `natoms = -3` + MO index line skipping with zero voxel shift | `< 1e-6` exact voxel alignment | PASS |
| 16 | `16_gbk_chinese_title.fchk` | GBK Chinese Encoding | Real GBK-encoded title bytes via `LossyLines` byte stream | Zero dropped lines, exact title decoded | PASS |

Additional runtime boundary & contract tests in `scientific_validation.rs`:
- **128 KB Early-Exit Stress Test**: Runtime-generated **25 MB** `.fchk` inside a Chinese directory path (`测试目录_中文路径/大分子_二聚体_25MB.fchk`) parses all 32 atoms + 68 orbitals in **< 20 ms** (budget `< 250 ms`).
- **VMD BWR Dual-Unit ESP Colormap Test**: Verifies negative ESP (`-0.042 a.u.` / `-26.36 kcal/mol`) maps to Blue `(0.10, 0.10, 1.00)`, midpoint (`-0.007 a.u.`) to Pure White `(1.00, 1.00, 1.00)`, and positive ESP (`+0.028 a.u.` / `+17.57 kcal/mol`) to Red `(1.00, 0.10, 0.10)`.
- **Multiwfn 3.8 Stdout Format Variants**: Verifies both closed-shell (`Orb: ... Ene(au/eV): ... Type:A+B`) and open-shell (`5 E(au/eV): ... Typ: A`, `25 ( 4) E(au/eV): ... Typ: B`) parsers plus ECP core-electron extraction.
- **Cross-Platform Multiwfn Discovery**: Verifies `WaveCraftConfig::detect_multiwfn_in_dir` across platform binary names (`Multiwfn.exe`, `Multiwfn_noGUI`, `Multiwfn`).

---

## 2. Live Multiwfn 3.8 Cross-Validation Benchmarks (15 Real Systems)

Measured locally against **Multiwfn 3.8 (`2026-Jan-7`, Win64)** using `tests/scientific_validation/verify_against_multiwfn.py`:

### 2.1 Wavefunction & Frontier Orbital Accuracy (`quick_inspect_file` vs `Multiwfn 3.8`)

| System | Format | Size | Quick Stream | Multiwfn 3.8 | Atoms (WC / MW) | Orbitals (WC / MW) | Spin / ECP Core | α HOMO–LUMO Gap (eV) | β Gap (eV) | `\|ΔGap\|` (eV) |
| :--- | :--- | ---: | ---: | ---: | :---: | :---: | :---: | ---: | ---: | ---: |
| `H2O` (closed RHF) | `.fch` | 28.7 KB | 0.42 ms | 164.3 ms | 3 / 3 | 25 / 25 | RHF | 9.7229 | — | **0.0000** |
| `CH3Cl` (closed RKS) | `.fchk` | 57.7 KB | 0.39 ms | 82.5 ms | 5 / 5 | 40 / 40 | RKS | 8.7693 | — | **0.0000** |
| `Oxirane` (closed RKS) | `.fchk` | 91.7 KB | 0.49 ms | 87.0 ms | 7 / 7 | 53 / 53 | RKS | 10.1392 | — | **0.0000** |
| `Butadiene` (conjugated) | `.fch` | 220.0 KB | 0.56 ms | 87.2 ms | 10 / 10 | 90 / 90 | RKS | 5.6107 | — | **0.0000** |
| `CH3•` radical (UKS doublet) | `.fch` | 26.4 KB | 0.16 ms | 91.3 ms | 4 / 4 | 42 / 42 | UKS (α/β) | 6.3721 | 7.6231 | **0.0000** |
| `NH2•` radical (UKS doublet) | `.fch` | 43.6 KB | 0.29 ms | 95.1 ms | 3 / 3 | 50 / 50 | UKS (α/β) | 10.6448 | 5.1913 | **0.0000** |
| `Ethanol` triplet (UKS) | `.fch` | 295.0 KB | 0.57 ms | 94.3 ms | 9 / 9 | 150 / 150 | UKS (α/β) | 2.6484 | 4.1739 | **0.0000** |
| `Au` atom (def2-TZVP ECP) | `.fch` | 184.8 KB | 0.55 ms | 83.5 ms | 1 / 1 | 80 / 80 | UKS · **60 core** | 6.2116 | 3.4769 | **0.0000** |
| `Pt(NH3)2Cl2` (LANL2DZ ECP) | `.fch` | 266.8 KB | 0.62 ms | 97.9 ms | 11 / 11 | 98 / 98 | RKS · **60 core** | 4.4825 | — | **0.0000** |
| `Pt` atom (LANL2DZ ECP) | `.wfx` | 23.0 KB | 0.39 ms | 92.2 ms | 1 / 1 | 18 / 18 | UKS · **60 core** | N/A* | N/A* | Exact occ |
| `Cl` atom (LANL2DZ ECP) | `.wfx` | 6.5 KB | 0.35 ms | 80.0 ms | 1 / 1 | 7 / 7 | UKS · **10 core** | N/A* | N/A* | Exact occ |
| `H2CO` | `.wfn` | 10.9 KB | 1.62 ms | 87.8 ms | 4 / 4 | 8 / 8 | RHF | N/A* | — | Exact occ |
| `H2O` triplet | `.wfn` | 7.8 KB | 1.80 ms | 83.2 ms | 3 / 3 | 10 / 10 | UKS (6α/4β) | N/A* | N/A* | Exact occ |
| `2-Pyridoxine` H-bonded dimer | `.wfn` | 411.7 KB | 2.64 ms | 90.2 ms | 25 / 25 | 50 / 50 | RKS | N/A* | — | Exact occ |
| Real OPV Dimer (`216 atoms`) | `.fchk` | **189.4 MB** | **20.53 ms** | — | 216 | 2,096 | RKS | 1.9477 | — | Early-exit |

*\*Note: Standard AIM `.wfn` and `.wfx` files store occupied molecular orbitals only (no virtual orbitals), so LUMO and HOMO–LUMO gap are accurately reported as `N/A` by both Multiwfn and WaveCraft.*

### 2.2 Gaussian Cube & Marching Cubes vs Multiwfn 3.8 Menu 12 Molecular Surface ($\rho = 0.001\text{ a.u.}$)

Cubes generated by Multiwfn 3.8 (`Menu 5 -> 1 -> 2` Medium grid, ~530k voxels) and compared directly against Multiwfn 3.8's native `Menu 12` marching-tetrahedra quantitative molecular surface integration:

| Molecule | Grid Dims | Voxels | Cube Parse | Marching Cubes | Max Pointwise Value Diff | Triangles | WaveCraft Area (Å²) | Multiwfn M12 Area (Å²) | Area Diff | WaveCraft Vol (Å³) | Multiwfn M12 Vol (Å³) | Vol Diff |
| :--- | :---: | ---: | ---: | ---: | :---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `H2O` | `73×91×80` | 531,440 | 14.42 ms | 2.17 ms | **`0.000e+00`** | 16,736 | 43.286 | 43.154 | **0.31%** | 26.398 | 26.241 | **0.60%** |
| `CH3Cl` | `81×78×84` | 530,712 | 15.45 ms | 2.61 ms | **`0.000e+00`** | 22,556 | 81.062 | 80.870 | **0.24%** | 63.493 | 63.164 | **0.52%** |

### 2.3 Multiwfn `2026-Jan-7` vs `2026.12.11` (Libreta ESP) Menu 12 Surface Benchmark

Side-by-side local Windows benchmark of `Menu 12 -> 3 -> 0.25 -> 0 -> -1 -> q` (note: `2026.12.11` ran at its default 4 threads vs `2026-Jan-7` at 8 threads, yet still achieved significant Libreta acceleration):

| System | `2026-Jan-7` Time | `2026.12.11` Time | Speedup | Area Δ (Å²) | Vol Δ (Å³) | `Vs,min` Δ (kcal/mol) | `Vs,max` Δ (kcal/mol) | `MPI` Δ (kcal/mol) | `ν` Δ |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `CH3Cl.fchk` (5 atoms) | 0.223 s | **0.191 s** | **1.17×** | **0.00000** | **0.00000** | 0.00011 | 0.00008 | **0.00000** | **0.00000** |
| `2-pyridoxine_2-aminopyridine.wfn` (25 atoms) | 5.214 s | **1.532 s** | **3.40×** | **0.00000** | **0.00000** | 0.00025 | 0.00018 | 0.00001 | **0.00000** |

*Both versions produce identical surface areas/volumes (`Δ = 0.00000`) and agree within `≤ 0.00026 kcal/mol` on electrostatic extrema and average values (`Menu 12` interactive command sequence verified 100% compatible).*

### 2.4 Multiwfn `2026.12.11` Atomic Charges (`HLY`, `MMFF94`, `AM1-BCC`, `ABCG2`) & Dual-Version Guard

Verified live via WaveCraft HTTP API against both **Windows `2026.12.11`**, **Windows legacy `3.8 (2026-Jan-7)`**, and **WSL2 `Linux_noGUI 2026.12.11`** on `CH3Cl.fchk`:

| Method | Menu Path | Win `2026.12.11` Net Sum | Win `3.8 (2026-Jan-7)` | WSL2 `2026.12.11` `max\|Δq\|` vs Win |
| :--- | :---: | ---: | :--- | :---: |
| `HLY` | `7 → 27` | **`+0.00000000`** | Blocked (`HTTP 400` version guard) | **`0.00e+00`** |
| `MMFF94` | `7 → 28` | **`+0.00000000`** | Blocked (`HTTP 400` version guard) | **`0.00e+00`** |
| `AM1-BCC` | `7 → 29` | **`+0.00000000`** | Blocked (`HTTP 400` version guard) | Upstream Linux SCF note* |
| `ABCG2` | `7 → 30` | **`+0.00000000`** | Blocked (`HTTP 400` version guard) | Upstream Linux SCF note* |

*\*Upstream disclosure: On `CH3Cl.fchk`, the upstream `Multiwfn_noGUI 2026.12.11` (Linux) binary converges the single-point AM1 NDDO SCF to `+268.88 eV` (vs `-543.40 eV` on Windows `2026.12.11`), while the BCC bond-charge shifts remain identical (`C: +0.267900, H: -0.039300, Cl: -0.150000`).*

### 2.5 Multiwfn Version × Module Compatibility Matrix

| Module / Feature | Multiwfn `3.8 (2026-Jan-7)` | Multiwfn `2026.12.11` | Notes / Fallback |
| :--- | :---: | :---: | :--- |
| Wavefunction inspection / orbitals / gap | ✅ Verified | ✅ Verified | Native Rust streaming parser (no Multiwfn needed) |
| ESP surface analysis (`Menu 12 → 0 → 9`, 25 descriptors) | ✅ Verified | ✅ Verified (`1.17–3.40×` Libreta speedup) | Area/Vol Δ = `0.00000`; `unit 3 = kcal/mol` |
| Classic charges (Hirshfeld/ADCH/CM5/CHELPG/MK/RESP/MBIS/etc.) | ✅ Verified | ✅ Verified | 16 schemes |
| New charges (`HLY` / `MMFF94` / `AM1-BCC` / `ABCG2`, `7 → 27..30`) | 🛡️ Fail-Closed (`HTTP 400`) | ✅ Verified | Legacy `3.8` silently falls through to Hirshfeld; blocked explicitly |
| Bond orders (Mayer/Wiberg/Fuzzy/Laplacian/IBSI) | ✅ Verified | ✅ Verified | — |
| Weak interactions (NCI/IGM/IGMH/mIGM/IRI/DORI) | ✅ Verified | ✅ Verified | BFS fragment auto-detection |
| Spectra / 3D normal-mode sync (ORCA/Gaussian) | ✅ Verified | ✅ Verified | Native Rust parser (auto UTF-16LE/UTF-8/GBK) |
| Arbitrary custom CLI sequences | Raw Console | Raw Console | `Function Menu` escape hatch |

### 2.6 Large-Scale OPV Tetramers (`p4-PM6` up to `5.63 GB`, `p4-D18`), Y6-Class NFAs & Cross-Engine Validation

Reproduced locally using [`tests/scientific_validation/verify_opv_and_cross_engine.py`](../tests/scientific_validation/verify_opv_and_cross_engine.py) (zero hardcoded paths; supply a local config JSON) against **Multiwfn `2026.12.11`**, **Gaussian 16**, **CalChem**, **REST**, and **ORCA**. All 9 cross-checked systems match Multiwfn `2026.12.11` total energies to **`0.00e+00 Ha`** (bit-identical):

| System (Engine) | Size | Atoms | Basis | `ΔE` vs Multiwfn `2026.12.11` | Gap (eV) | `/api/inspect` (Before → Fast-Path) | Speedup |
| :--- | ---: | ---: | ---: | :---: | ---: | ---: | ---: |
| `c4h4s` (Gaussian 16, `5d`) | 1.44 MB | 9 | 185 | **`0.00e+00 Ha`** | 6.0388 | 129.7 ms | — |
| `c4h4s` (CalChem, `5d`) | 0.81 MB | 9 | 185 | **`0.00e+00 Ha`** | 6.0388 | 128.1 ms (`ΔGap vs G16 = 0.0000`) | — |
| `Caffeine` SP (REST) | 1.11 MB | 24 | 216 | **`0.00e+00 Ha`** | 5.1321 | 116.5 ms | — |
| `optfreq.out` (ORCA) | 0.88 MB | 24 | — | `E = -680.045151 Ha` | N/A | 113.4 ms | — |
| `DNTT` (Gaussian 16, `5d lindep`) | 14.75 MB | 36 | 616 | **`0.00e+00 Ha`** | 3.3064 | 143.4 ms | — |
| `DNTT` (CalChem, `5d lindep`) | 8.74 MB | 36 | 616 | **`0.00e+00 Ha`** | 3.3064 | 161.0 ms (`ΔGap vs G16 = 0.0000`) | — |
| `Y6` (`BTP-4F`, G16) | 251.95 MB | 199 | 2,494 | **`0.00e+00 Ha`** | 2.0283 | 1,111.5 ms (fast-path threshold lowered to 64 MB) | — |
| `BTP-4Br` (G16) | 272.38 MB | 199 | 2,598 | **`0.00e+00 Ha`** | 2.0077 | 1,118.0 ms → **33.6 ms** | **33×** |
| `NFA-A` (B3LYP, G16) | 255.05 MB | 199 | 2,510 | **`0.00e+00 Ha`** | 2.0331 | 884.7 ms | — |
| `NFA-B` (B3LYP, G16) | 332.18 MB | 231 | 2,862 | **`0.00e+00 Ha`** | 2.1651 | 1,247.8 ms → **24.6 ms** | **51×** |
| `p2-D18` dimer (OPT, G16) | 412.70 MB | 364 | — | `E = -13691.011281 Ha` | 2.3897 | 1,544.4 ms → **19.9 ms** | **78×** |
| `p4-D18` tetramer (OPT, G16) | **1.56 GB** | **726** | — | `E = -27380.846800 Ha` | 2.3201 | 6,315.5 ms → **32.1 ms** | **197×** |
| `p4-PM6` tetramer (OPT, G16) | **1.73 GB** | **626** | — | `E = -24688.470382 Ha` | 5.7464 | 7,200.7 ms → **30.1 ms** | **239×** |
| `p4-PM6` tetramer (B3LYP, G16) | **2.49 GB** | **626** | — | `E = -24695.794702 Ha` | 2.3116 | 14,010.0 ms → **75.6 ms** | **185×** |
| **`p4-PM6` tetramer (`wdef2TZVP`, G16)** | **5.63 GB** | **626** | — | `E = -24693.428619 Ha` | 5.6987 | **37,218.5 ms → 41.3 ms** | **901×** |

*Real large volumetric Cubes & ESP Suite folders*:
- `NFA-C_density.cub` (**24.35 MB**) inspect: `289.2 ms` (`HTTP 200`); `NFA-A_surf.cub` (**80.56 MB**) inspect: `635.9 ms` (`HTTP 200`).
- `NFA-A` ESP Suite (**114,431** vertices): **`19.8 ms`**, `Vs,min = -32.30 kcal/mol`, `Vs,max = +26.67 kcal/mol`, `MPI = 7.37 kcal/mol`, polar area `28.04%`, peak `[0, 5] = 26.71%`.
- `NFA-B` ESP Suite (**129,510** vertices): **`37.0 ms`**, `Vs,min = -34.30 kcal/mol`, `Vs,max = +24.10 kcal/mol`, `MPI = 6.95 kcal/mol`, polar area `22.46%`, peak `[0, 5] = 30.97%`.

*Note: Files `≥ 64 MB` use WaveCraft's native Rust early-exit parser on `/api/inspect` (zero-copy preview in `20–76 ms` even for `5.63 GB` `.fchk` files). Actual analysis actions (charges, bond orders, MO cubes, ESP, IGMH) continue to invoke Multiwfn on demand.*

### 2.7 `v4.1.9`–`v4.1.11` Regression & Multiwfn `2026.12.26–2026.12.28` Audits

| Verification Track | Evidence / Test File (Committed in Git) | Recorded Outcome | Scope & Transparency Note |
| :--- | :--- | :--- | :--- |
| **Gaussian `.out`/`.log` `5F10.5` eigenvalue parser & open-shell cross-spin gap** | `crates/wavecraft-core/src/parser/tests.rs` (unit tests for leading-space `5F10.5`, glued deep-core values, multi-step Opt reset, zero-placeholder blocks, and α/β cross-spin gap) | 7 official `.out` examples (`NH3BF3_freq`, `2-methyloxirane_Raman`, `acetic_acid_TDDFT`, `Asn_TDDFT`, `S-methyloxirane_VCD`, `S-methyloxirane_ROA`, `Acetaldehyde`) + `ethanol_triplet.fch` (`gap=None`, `α=2.6484 eV`, `β=4.1739 eV`) | Synthetic unit tests run in CI on every push; live Multiwfn example checks run locally |
| **Multiwfn `2026.12.24+` IRREP (`6→39`), `EEQBC`/`QEq`/`EQEq`, 2e integrals, `.47`/`.mwfn`/`.bmwfn` exports & ANSI banner guard** | `crates/wavecraft-core/tests/multiwfn_2026_12_26_validation.rs` + `tests/scientific_validation/full_functional_matrix.py` | Independent Linux `Multiwfn 2026.12.28 noGUI` audit rose from `84/96` → **`96/96`** matrix (`65/78` → **`78/78`** API calls) after ANSI SGR stripping and `.47`/`.mwfn` `"0"` exit prompt fixes | CI validates deterministic command/parser contracts; live Multiwfn assertions run when `MULTIWFN_EXE` / `WAVECRAFT_MULTIWFN_PATH` is set |
| **Real export & MO Cube artifact probes** | `tests/scientific_validation/round2_cube_probe.py`, `round2_real_export_probe.py`, `round2_validate_artifacts.py` | Parameterized callers (zero hardcoded paths) verify SHA-256, non-empty ASCII/finite Cube voxels, `.fchk` array counts, `.mwfn` `$Centers`, and `.xyz` columns | Large raw `.zip` evidence bundles and private OPV wavefunctions are intentionally excluded from Git |
| **PBC solid-state reference unit benchmarks** | `crates/wavecraft-core/src/pbc.rs` (`#[cfg(test)]`) | Diamond Si (`Fd-3m`, `a=5.43095 Å`, density `2.3291 g/cm³`, `2×2×2` supercell 64 atoms), hexagonal graphene (`γ=120°`) + CP2K `.pdos`, VASP `ISPIN=2` 5-col `EIGENVAL` | Unit-level parser & geometry validation; external solid-state DFT code parity remains `Preview` |
| **Frontend & WebGPU MO unit suite** | `frontend/src/utils/webgpuMo/webgpuMo.test.ts` + 24 other Vitest suites | **`25/25` test files, `81/81` tests** passing in CI (`pnpm test`) | Hardware discrete-GPU WebGPU stress tests are **not** automated in CI |

**Evidence Provenance (What Is vs. Is Not Committed in Git)**:
- **Committed & CI-reproducible**: `tests/scientific_validation/fixtures/01..16`, `crates/wavecraft-core/tests/*.rs`, `tests/scientific_validation/*.py`, `frontend/src/**/*.test.ts`, and `docs/assets/wavecraft_*.png` (live `v4.1.11` captures).
- **Intentionally excluded from Git** (binary/hygiene policy): multi-MB `WaveCraft-*.zip` raw test bundles, external proprietary/unpublished OPV `.fchk` files, and local scratch logs. Third-party independent reproducibility of the `p4-PM6` (`5.63 GB`) and `GTO 5D/7F/9G` benchmark tables therefore requires supplying equivalent local Gaussian/ORCA/Multiwfn files.

---

## 3. Known Limitations & Method Boundaries

In accordance with open-source scientific transparency:
1. **Multiwfn Menu Version Contract**: Automated CLI command sequences (`crates/wavecraft-core/src/commands.rs`) are verified against **Multiwfn `2026.12.11`** (and `3.8 / 2026-Jan-7`). Earlier 3.7 or future builds that renumber interactive submenus may require using the *Function Menu / Raw Command Runner* workspace.
2. **Large Volumetric Grid Striding & `1:1` Full-Resolution Override**: For WebGL responsiveness, `CubeData::marching_cubes` defaults to `stride = 2` interactive preview whenever `max(nx, ny, nz) > 160` (e.g., Ultra-fine `200³` grids), and exposes an explicit **`1:1 全精度` (`full_res = true`, `stride = 1`)** toggle in the 3D viewport HUD and `/api/cube/{id}/isosurface` endpoints for lossless mesh extraction. Exact quantitative surface descriptors (`Vs,min`, `Vs,max`, `MPI`, `σ²`, `ν`, `Π`) continue to be read directly from Multiwfn Menu 12.
3. **Unrestricted Orbitals in `.wfn`**: Standard `.wfn` files do not tag `Alpha` vs `Beta` explicitly; WaveCraft detects UHF splits via orbital energy resets (`occ <= 1.05`), and always defers to Multiwfn's authoritative orbital listing when Multiwfn is available.
4. **Periodic / Solid-State Systems (`Experimental`)**: WaveCraft includes experimental parsers (`crates/wavecraft-core/src/pbc.rs`) for `.cif` symmetry expansion, supercell tiling (`|det(lattice)| > 1e-8` guard), VASP `DOSCAR`/`EIGENVAL`, and CP2K `.pdos`, covered by unit tests — however, they have **not yet** been cross-validated against external solid-state benchmark suites, and periodic wavefunctions remain outside current scope.

---

## 4. Reproducing These Benchmarks Locally

```bash
# 1. Run self-contained Rust Scientific Validation Suite (no Multiwfn required)
cargo test --workspace

# 2. Run live Multiwfn 3.8 cross-validation (requires local Multiwfn 3.8)
python tests/scientific_validation/verify_against_multiwfn.py \
  --multiwfn /path/to/Multiwfn \
  --examples /path/to/Multiwfn/examples

# 3. Run broad 96-check multi-molecule functional matrix (31 molecules, 6 spectra, 8 charges, etc.)
python tests/scientific_validation/full_functional_matrix.py \
  --exe target/release/wavecraft-app \
  --multiwfn /path/to/Multiwfn \
  --out matrix_report.json
```
