<div align="center">

<svg width="78" height="78" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="WaveCraft Logo">
  <rect width="64" height="64" rx="16" fill="#0B1324"/>
  <rect x="1" y="1" width="62" height="62" rx="15" stroke="#38BDF8" stroke-opacity="0.38" stroke-width="2"/>
  <ellipse cx="32" cy="32" rx="20" ry="8.5" transform="rotate(-45 32 32)" stroke="#38BDF8" stroke-width="3.2" stroke-linecap="round"/>
  <ellipse cx="32" cy="32" rx="20" ry="8.5" transform="rotate(45 32 32)" stroke="#2DD4BF" stroke-width="3.2" stroke-linecap="round"/>
  <circle cx="32" cy="32" r="3.6" fill="#818CF8"/>
</svg>

# WaveCraft

**WebGL + WebGPU &amp; Rust zero-disk quantum chemistry wavefunction workbench for Multiwfn 3.8 / 2026.12 — Three.js WebGL2 3D rendering, optional WebGPU WGSL zero-disk MO compute (auto CPU fallback), offline platform wheels, and `< 10⁻⁸ a.u.` GTO parity.**

[![CI](https://github.com/yangdw2024/WaveCraft/actions/workflows/ci.yml/badge.svg)](https://github.com/yangdw2024/WaveCraft/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/yangdw2024/WaveCraft?color=0ea5e9&label=Release)](https://github.com/yangdw2024/WaveCraft/releases)
[![PyPI](https://img.shields.io/pypi/v/wavecraft-gui?color=2563eb&label=PyPI)](https://pypi.org/project/wavecraft-gui/)
[![npm](https://img.shields.io/npm/v/@yangdw2024/wavecraft?color=dc2626&label=npm)](https://www.npmjs.com/package/@yangdw2024/wavecraft)
[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.24931956.svg)](https://doi.org/10.5281/zenodo.24931956)
[![License: MIT](https://img.shields.io/badge/License-MIT-10b981.svg)](./LICENSE)

<p>
  <a href="https://yangdw2024.github.io/WaveCraft/">Website</a> ·
  <a href="https://yangdw2024.github.io/WaveCraft/demo.html">Live 3D Playground</a> ·
  <a href="https://yangdw2024.github.io/WaveCraft/manual.html">Interactive Manual</a> ·
  <a href="./docs/TUTORIAL.md">中文教程</a> ·
  <a href="./docs/VALIDATION.md">Validation Report</a> ·
  <a href="./docs/OPV_ECOSYSTEM_BLUEPRINT.md">Ecosystem</a>
</p>

<p><strong>English</strong> · <a href="./README_ZH.md">简体中文</a></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/hero-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./docs/assets/hero-light.svg" />
  <img src="./docs/assets/hero-light.svg" width="900" alt="WaveCraft v4.1.11 Dual-Engine Architecture" />
</picture>

</div>

> **Scientific honesty notice (`v4.1.11`)**: WaveCraft wraps and visualizes **Multiwfn** (`3.8` / `2026.12.28`) alongside a native Rust `f64` GTO/Cube/Marching Cubes core. It does **not** bundle Multiwfn binaries. Periodic parsing (`.cif` / VASP / CP2K), `AI Quantum Agent`, and `Linux HPC Center` are **Experimental / Optional**; HTTP `200` never replaces convergence checks or reference validation. See [`docs/VALIDATION.md`](./docs/VALIDATION.md).

---

## Install in 30 Seconds

### Python (`pip` · Offline Platform Wheels) · Node.js (`npx`) · Source

```bash
# Recommended: self-contained platform wheels (zero runtime GitHub download)
pip install -U --no-cache-dir wavecraft-gui
wavecraft

# Instant CLI run via Node.js (SHA-256 verified, fail-closed HTTPS)
npx @yangdw2024/wavecraft

# Homebrew (macOS arm64/Intel & Linux)
brew install --formula https://github.com/yangdw2024/WaveCraft/releases/latest/download/wavecraft.rb
```

> **PEP 668 note (Debian 12 / Ubuntu 24.04 / Homebrew Python)**: Use `pipx install wavecraft-gui`, `uv tool install wavecraft-gui`, or `npx @yangdw2024/wavecraft`.
>
> **Ask your AI Agent to install it**:
> ```text
> Install WaveCraft (pip install -U --no-cache-dir wavecraft-gui), run `wavecraft-gui --version`, confirm Multiwfn is detected via PATH or Multiwfnpath, and verify `/api/health` responds cleanly.
> ```

### Direct GitHub Release Portable Bundles (`v4.1.11`)

| Platform | Archive | Launch Command |
| :--- | :--- | :--- |
| **Windows (x64)** | [`wavecraft-v4.1.11-windows-x86_64.zip`](https://github.com/yangdw2024/WaveCraft/releases/latest) | Double-click **`WaveCraft.bat`** (or `wavecraft-app.exe`) |
| **Linux (x64, glibc ≤ 2.17)** | [`wavecraft-v4.1.11-linux-x86_64.tar.gz`](https://github.com/yangdw2024/WaveCraft/releases/latest) | `./start_wavecraft.sh` |
| **macOS (Apple Silicon)** | [`wavecraft-v4.1.11-macos-arm64.tar.gz`](https://github.com/yangdw2024/WaveCraft/releases/latest) | `./start_wavecraft.sh` *(auto-clears quarantine)* |
| **macOS (Intel)** | [`wavecraft-v4.1.11-macos-x86_64.tar.gz`](https://github.com/yangdw2024/WaveCraft/releases/latest) | `./start_wavecraft.sh` |
| **Checksums** | [`SHA256SUMS.txt`](https://github.com/yangdw2024/WaveCraft/releases/latest/download/SHA256SUMS.txt) | Byte-for-byte release integrity manifest |

Default URL: `http://127.0.0.1:18420` (`--port <PORT>`, `--no-open`, `--self-test`, `--version`).

---

## Verified Benchmarks & Parity

<p align="center">
  <img src="./docs/assets/bench_overview.svg" width="900" alt="WaveCraft v4.1.11 Verified Benchmarks Summary" />
</p>

| Verification Domain | Reference Ground Truth | Measured Result |
| :--- | :--- | :--- |
| **Cube Voxel Parsing** | Independent `f64` / NumPy (`4` Cubes, `1,325,699` voxels) | Max diff **`0.00e+00`** |
| **Marching Cubes Area (`ρ=0.001`)** | Multiwfn Menu 12 (`H2O` `43.15` / `CH3Cl` `80.87 Å²`) | **`43.29`** (**0.31%**) / **`81.06 Å²`** (**0.24%**) |
| **Marching Cubes Volume (`ρ=0.001`)** | Multiwfn Menu 12 (`H2O` `26.24` / `CH3Cl` `63.16 Å³`) | **`26.40`** (**0.60%**) / **`63.49 Å³`** (**0.52%**) |
| **GTO Zero-Disk Parity** | Multiwfn `2026.12.26` (`8` systems, `5D/7F/9G` shells) | **`< 10⁻⁸ a.u.`** RMSE |
| **Header Streaming Scan** | `p4-PM6` (`5.63 GB`, `626` atoms, 128 KB chunk scan) | **`41.3 ms`** (**901×** vs full parse) |
| **Linux Functional Matrix** | Independent Multiwfn `2026.12.28 noGUI` (after ANSI + export fixes) | **`96 / 96`** matrix · **`78 / 78`** API calls |
| **Gaussian `.out`/`.log` Parser** | `7` official `.out` fixtures + `ethanol_triplet.fch` | Exact Fortran `5F10.5` parsing; no negative open-shell global gaps |

Full error matrices and reproduction scripts: [`docs/VALIDATION.md`](./docs/VALIDATION.md) & [`tests/scientific_validation/`](./tests/scientific_validation/).

---

## Visual Showcase

| Dark Workspace (`深空蓝` · File Hub) | Light Workspace (`科研纯白` · Projector / Paper Mode) |
| :---: | :---: |
| ![WaveCraft Dark File Hub](docs/assets/wavecraft_home_dark.png) | ![WaveCraft Light File Hub](docs/assets/wavecraft_home_light.png) |

| 3D Frontier Orbital (`benzene.fch` HOMO #21 · Zero-Disk WGSL) | ESP Mapped Surface (`H2O.fch` · Dual-Unit BWR Colorbar) |
| :---: | :---: |
| ![HOMO Orbital Isosurface](docs/assets/wavecraft_orbital_homo.png) | ![ESP Mapped Surface BWR](docs/assets/wavecraft_esp_bwr.png) |

| Weak Interaction (`C2H4_HF.wfn` IGMH · 79k Scatter) | Gaussian IR & Mode 11 Linkage (`NH3BF3_freq.out` · `1303 cm⁻¹`) |
| :---: | :---: |
| ![Weak Interaction IGMH](docs/assets/wavecraft_nci_rdg.png) | ![Gaussian IR and 3D Mode Linkage](docs/assets/wavecraft_orca_vibration.png) |

| Multi-Molecule HOMO/LUMO Diagram (`H2O` · `CH3Cl` · `benzene`) | Multi-Molecule UV-Vis Overlay (`acetic_acid` · `Asn` · `indigo`) |
| :---: | :---: |
| ![Multi-Molecule HOMO LUMO](docs/assets/wavecraft_multimol_homo_lumo.png) | ![Multi-Molecule UV-Vis](docs/assets/wavecraft_multimol_uvvis.png) |

| ESP Suite · Multi-Mol Comparison (`H2O` vs `CH3Cl`) | ESP Suite · Universal Menu `12→9` (`H2O` BWR Area Histogram) |
| :---: | :---: |
| ![ESP Suite Multi-Mol Compare](docs/assets/wavecraft_esp_suite_compare.png) | ![ESP Suite BWR Histogram](docs/assets/wavecraft_esp_suite_viridis.png) |

---

## Capability Matrix (4 Groups · 14 Workspaces)

| Capability | Status | Key Features |
| :--- | :---: | :--- |
| **File Hub & Zero-Copy Inspect** | `Production` | 128 KB streaming early-exit for multi-GB `.fchk`/`.molden`/`.wfn`/`.bmwfn`, native OS picker, Multiwfn example library |
| **3D Structure & Zero-Disk MO** | `Production` | Three.js WebGL2 3D viewport + optional WebGPU WGSL `4×4×4` tiled MO compute (auto Web Worker CPU fallback) + Multiwfn Cube, IRREP (`6→39`), 2e integrals (`200→17`), `.glb` & 2×–4× PNG |
| **Real-Space & Universal ESP Suite** | `Production` | 14 fields, dual-unit BWR colorbars, Menu `12→0→9` streaming `vtx.pdb` re-binning, 10 colormaps, 25-descriptor 3-line tables |
| **Atomic Charges (`23` schemes)** | `Production` | Includes `EEQBC`, `QEq`, `EQEq`, `HLY`, `MMFF94`, `AM1-BCC`, `ABCG2` (ANSI-safe version guard), multi-fragment `;`-separated `Δq` |
| **Bond Orders & Orbital Composition** | `Production` | Mayer / Wiberg / FBO / LBO / Mulliken / IBSI; resizable MO ladder (`±5..±20`) + multi-mol HOMO/LUMO diagram |
| **DOS, Spectra & 3D Vibrations** | `Production` | ORCA 4–7 & Gaussian IR/Raman/UV-Vis/ECD/VCD/NMR, 3D normal-mode vectors, isolated `compare` multi-mol overlay controls |
| **Weak Interactions & Exports** | `Production` | NCI / IGM / IGMH / mIGM / IRI / DORI, synchronized 4-layout fragment tinting, `.47`/`.mwfn`/`.bmwfn` exports, offline 3D HTML |
| **Advanced Tools & CLI Menu** | `Production` | QTAIM, aromaticity, Fuzzy LI/DI, CDFT, fragment dipoles, MPP/SDP planarity, `POD2L`/`DIPRO`, 120+ menu templates, batch queue |
| **AI Quantum Agent & Linux HPC** | `Extended` | Prompt relay / Ollama / official CLI bridges (SSRF guarded), SSH/WSL2 SFTP, read-only Slurm/SGE/PBS probe, remote Cube stream |
| **Periodic Systems (`.cif`/VASP/CP2K)** | `Preview` | Supercell expansion & `ISPIN=2` / `.pdos` parsing with `|det| > 1e-8` guards; external solid-state parity pending |

---

## Ecosystem Integration

| Repository | Role in the OPV / QC Pipeline |
| :--- | :--- |
| **[`CalChem`](https://github.com/yangdw2024/CalChem)** | Pure-Rust + dynamic-CUDA SCF / TD-DFT / gradient engine producing `.fchk` & `QCSchema` |
| **[`MolForge`](https://github.com/yangdw2024/MolForge)** | 2D/3D molecular builder, conformer prep & multi-engine scheduler (`opv.molecule.v1`) |
| **`WaveCraft` *(this repo)*** | Multiwfn wavefunction analysis, WebGL2 + WebGPU zero-disk MO & `ecofig.style.v1` 2D figure master |
| **[`MolNova`](https://github.com/yangdw2024/MolNova)** | Native Rust `wgpu` 600 DPI path-traced 3D renderer & large-scale trajectory viewer (`molnova.scene.v1`) |

---

## Troubleshooting & Known Limits

- **No bundled Multiwfn**: Install [Multiwfn](http://sobereva.com/multiwfn/) separately and place it on `PATH` or set `Multiwfnpath` / `WAVECRAFT_MULTIWFN_PATH`.
- **Wavefunction-only `HTTP 400`**: `.log`/`.out`/`.xyz`/`.pdb` files cannot run ESP/AIM/IGMH/Charges; convert via `formchk` or `orca_2mkl job -molden`.
- **Legacy `3.8` vs `2026.12+`**: `HLY`, `MMFF94`, `AM1-BCC`, and `ABCG2` fail closed on legacy Multiwfn `3.8` (which silently falls through to Hirshfeld).
- **WebGL vs WebGPU**: Three.js **WebGL2** renders all 3D molecules, isosurfaces, ESP maps, and vibration vectors. **WebGPU** is used solely as an optional WGSL compute accelerator for zero-disk MO evaluation (with automatic **Web Worker CPU fallback** on browsers/GPUs without WebGPU).
- **Large grids (`max dim > 160`)**: Real-time WebGL Marching Cubes strides by 2; use Multiwfn Menu 12 outputs for exact quantitative surface descriptors.
- **Unverified edges**: Hardware discrete-GPU WebGPU stress tests, FOX7/large-scale OPV original pairs, and third-party read-back of exported `.47`/`.mwfn` remain outside our automated claim scope.

## Citation & Acknowledgements

WaveCraft calls **Multiwfn** (free & open-source Fortran 95 software by **Prof. Tian Lu / sobereva**). **When publishing results obtained via Multiwfn (directly or through WaveCraft), you must cite both core Multiwfn papers** (plus method-specific papers prompted by Multiwfn):

1. Tian Lu, Feiwu Chen, *Multiwfn: A multifunctional wavefunction analyzer*, *J. Comput. Chem.* **2012**, *33*, 580–592. DOI: [`10.1002/jcc.22885`](https://doi.org/10.1002/jcc.22885)
2. Tian Lu, *A comprehensive electron wavefunction analysis toolbox for chemists, Multiwfn*, *J. Chem. Phys.* **2024**, *161*, 082503. DOI: [`10.1063/5.0216272`](https://doi.org/10.1063/5.0216272)

Optional WaveCraft software citation (does not replace the Multiwfn citations above):
- **WaveCraft**: `yangdw2024/WaveCraft`, Zenodo Concept DOI: [`10.5281/zenodo.24931956`](https://doi.org/10.5281/zenodo.24931956) ([`CITATION.cff`](CITATION.cff))

**Community Acknowledgements**:
- Thanks to **[@Stardust0831](https://github.com/Stardust0831) (Jiacheng Xu)** for **PR #1–#4** (ESP polarity/BGR colorbar, indexed Marching Cubes & `WCISO001` streaming, standalone gzip 3D HTML export, remote HPC Cube streaming; inspired in part by [`janosh/matterviz`](https://github.com/janosh/matterviz)).
- Thanks to **Computational Chemistry Commune (`bbs.keinsci.com`)** users for real-world bug reports and verification feedback.
