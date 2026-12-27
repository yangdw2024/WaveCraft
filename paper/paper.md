---
title: 'WaveCraft: A Zero-Disk WebGPU and Rust Workbench for High-Throughput Multiwfn Wavefunction Analysis'
tags:
  - quantum chemistry
  - wavefunction analysis
  - Multiwfn
  - WebGPU
  - Rust
  - organic photovoltaics
authors:
  - name: Dewu Yang
    orcid: 0009-0006-6247-4924
    affiliation: 1
affiliations:
  - name: Department of Chemistry, Yanbian University, Yanji, Jilin 133002, China
    index: 1
date: 27 December 2026
bibliography: paper.bib
---

# Summary

Electronic wavefunction analysis bridges raw self-consistent field (SCF) or post-Hartree--Fock calculations and physical insight into chemical bonding, charge transfer, noncovalent interactions, and optical excitations. **Multiwfn** [@Lu2012Multiwfn; @Lu2024Multiwfn] has become one of the most comprehensive wavefunction analysis engines in computational chemistry, supporting hundreds of real-space, Hilbert-space, conceptual DFT, and excited-state descriptors across Gaussian, ORCA, CP2K, Q-Chem, and periodic codes. However, driving large-scale comparative workflows, inspecting multi-hundred-megabyte wavefunctions, and rendering publication-quality interactive 3D molecular orbitals or electrostatic potential (ESP) surfaces across heterogeneous desktop and Linux high-performance computing (HPC) environments still impose substantial friction due to text-menu orchestration, intermediate `.cub` disk I/O bottlenecks, and graphics driver constraints on headless nodes.

**WaveCraft** (`v4.1.5`, archived on Zenodo [@Yang2026WaveCraft]) is an open-source (MIT) hybrid Rust, React 19, Three.js, and WebGPU workbench that pairs a memory-safe native Rust core (`wavecraft-qc-core` + `wavecraft-app`) with a GPU-accelerated browser interface. WaveCraft combines deterministic, version-aware Multiwfn orchestration (including Multiwfn `2026.12.24+` irreducible representation purity decomposition, `POD2L`/`DIPRO` electronic coupling, OpenMP two-electron integrals, binary `.bmwfn` wavefunctions, and `EEQBC`/`QEq`/`EQEq` rapid charges [@Froitzheim2025EEQBC; @Rappe1991QEq; @Wilmer2012EQEq]) with an independent, zero-disk in-memory Gaussian-type orbital (GTO) evaluator and WebGPU WGSL `@compute` shader pipeline for real-time 3D orbital visualization.

# Statement of Need

Researchers studying conjugated organic semiconductors, organic photovoltaics (OPVs), photocatalysts, and organometallic complexes routinely screen dozens to hundreds of donor/acceptor conformers and dimers. Traditional visualization workflows suffer from three bottlenecks:

1. **Disk-bound volumetric `.cub` generation**: Evaluating a single molecular orbital on a fine 3D grid and writing a formatted Gaussian `.cub` file to disk introduces multi-hundred-megabyte I/O overhead and prevents zero-latency interactive isovalue exploration.
2. **Menu drift and subprocess safety**: As Multiwfn evolves rapidly, hardcoded integer keystroke scripts silently break or misroute submenus across versions, while unvalidated user inputs risk path-traversal or zombie processes.
3. **Ecosystem fragmentation across QC, MD, and 600 DPI figure pipelines**: Wavefunction descriptors (frontier orbital levels, ESP extrema, IGMH `@Lu2022IGMH`, and fragment transfer integrals) frequently have to be re-parsed manually before feeding force-field builders or publication renderers.

WaveCraft addresses these needs for both interactive learners and high-throughput computational chemists without modifying or redistributing proprietary binaries.

# Architecture and Key Capabilities

WaveCraft enforces a strict modular architecture (over 70 focused Rust and TypeScript modules, zero production `.unwrap()` calls, and Linux `glibc <= 2.17` binary compatibility for RHEL/Rocky 8+ HPC clusters):

- **Zero-Disk In-Memory GTO Extraction and WebGPU WGSL Compute Pipeline**: `wavecraft-qc-core` directly parses Cartesian and Schlegel--Frisch [@Schlegel1995Spherical] (`5D`, `7F`, `9G`) spherical-harmonic shells and MO coefficients from `.fchk`/`.fch` (including shared `SP` shells and unrestricted $\alpha/\beta$ spin slicing), `.molden`/`.molden.input` (automatically detecting and renormalizing ORCA `orca_2mkl` pre-normalized primitive contractions via shell self-overlap), `.wfn`, `.wfx`, and bridged `.mwfn`/`.bmwfn` files [@Lu2021Mwfn]. Pre-normalized primitives stream directly to a client-side WebGPU WGSL `@compute @workgroup_size(4, 4, 4)` shader utilizing 64-primitive workgroup shared-memory tiling (`var<workgroup> tile_prims`), paired with an automatic off-main-thread Web Worker CPU fallback and slab-welded Marching Cubes [@Lorensen1987MarchingCubes] for zero-network isovalue scrubbing.
- **Version-Fingerprinted Multiwfn `2026.12.24+` Integration**: A bundled contract resolver (`menu_contracts.json`) inspects the active Multiwfn release banner and fails closed on legacy binaries while exposing modern analyses: point-group orbital and Slater-determinant electronic-state irreducible representation (IRREP) purity decomposition (`Menu 6 -> 39`, resolving broken-symmetry `?` orbitals and high-order $D_{9h}$ / $D_{\infty h}$ / $K_h$ groups), `POD2L`/`DIPRO` DFT fragment electronic coupling (`Menu 300 -> 12`), two-electron Coulomb $(ii|jj)$ and exchange $(ij|ij)$ integrals (`Menu 200 -> 17`), binary `.bmwfn` conversion (`Menu 100 -> 2 -> 40`), and 23 population/charge models including geometry-only `EEQBC`, `QEq`, `EQEq`, `MMFF94`, `AM1-BCC`, and `ABCG2` alongside `HLY` [@Hu2007HLY], `ADCH` [@Lu2012ADCH], and `IGMH` [@Lu2022IGMH].
- **Cross-Platform Distribution and Ecosystem Interoperability**: Native prebuilt bundles (`windows-x86_64`, `linux-x86_64`, `macos-arm64`, `macos-x86_64`) are distributed via GitHub Releases, PyPI (`wavecraft-gui`), npm (`@yangdw2024/wavecraft`), `conda-forge` (`rattler-build` CEP-13 `v1`), and Homebrew, with lossless binary glTF 2.0 (`.glb`), `opv.molecule.v1`, and `molnova.scene.v1` (`ecofig.style.v1`) scene export.

# Scientific Validation and Benchmarks

Every analytical parser and numerical evaluator in WaveCraft is continuously verified against Multiwfn (`2026.12.26`). Table 1 summarizes pointwise orbital wavefunction parity $\psi_i(\mathbf{r})$ at off-symmetry probe coordinates $\mathbf{r} = (0.7, -0.4, 0.9)\ \text{Bohr}$ across eight representative closed-shell, open-shell, diffuse `SP`, high-angular-momentum (`5D`/`7F`), ECP, and ORCA `orca_2mkl` systems, demonstrating agreement better than $10^{-8}\ \text{a.u.}$ across all formats with zero subprocess overhead.

| Benchmark System | Basis / Format Feature | Orbital | WaveCraft (a.u.) | $|\Delta\psi|$ vs. Multiwfn (a.u.) |
| :--- | :--- | :--- | ---: | ---: |
| `benzene.fch` | RHF Cartesian GTO | MO #21 | `+0.0347018700` | `4.39e-09` |
| `CH3Cl_631+Gxx.fch` | Shared diffuse `SP` shells | MO #13 | `+0.2165201950` | `6.01e-09` |
| `Au_def2TZVP.fch` | UHF `5D` + `7F` spherical | MO #10 / #19 | `-0.0029671212` | `8.77e-09` |
| `CO.molden` | ORCA `orca_2mkl` `[5D]` | MO #7 | `-0.0955162724` | `7.58e-09` |
| `HNO2_FOD.molden.input` | Fractional occ. `[5D]` | MO #12 | `-0.0972536006` | `6.01e-10` |
| `benzene.wfn` | Expanded Cartesian GTFs | MO #21 | `+0.0347018695` | `4.71e-10` |
| `Cl_lanl2.wfx` | Open-shell ECP `.wfx` | MO #4 | `-0.0885786319` | `1.89e-10` |

# Acknowledgements

The author gratefully acknowledges Prof. Tian Lu (Beijing Kein Research Center for Natural Sciences) for developing and maintaining Multiwfn and documenting the `.mwfn`/`.bmwfn` wavefunction specifications.

# References
