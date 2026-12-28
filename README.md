<div align="center">

# WaveCraft

**High-Performance Rust + WebGL Quantum Chemistry Wavefunction Workbench for Multiwfn 3.8 / 2026.12**

[![CI](https://github.com/yangdw2024/WaveCraft/actions/workflows/ci.yml/badge.svg)](https://github.com/yangdw2024/WaveCraft/actions/workflows/ci.yml)
[![PyPI](https://img.shields.io/pypi/v/wavecraft-gui.svg)](https://pypi.org/project/wavecraft-gui/)
[![npm](https://img.shields.io/npm/v/@yangdw2024/wavecraft.svg)](https://www.npmjs.com/package/@yangdw2024/wavecraft)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.24931956.svg)](https://doi.org/10.5281/zenodo.24931956)
[![Release](https://img.shields.io/github/v/release/yangdw2024/WaveCraft?style=flat-square&color=2563eb&label=Release)](https://github.com/yangdw2024/WaveCraft/releases) [![Website](https://img.shields.io/badge/Website-Live_Portal-2563eb?style=flat-square&logo=githubpages&logoColor=white)](https://yangdw2024.github.io/WaveCraft/) [![Platform](https://img.shields.io/badge/platform-Windows_%7C_macOS_%7C_Linux-475569?style=flat-square)](https://github.com/yangdw2024/WaveCraft/)

English | [简体中文](README_ZH.md) | [**Live 3D Playground (No Install)**](https://yangdw2024.github.io/WaveCraft/demo.html) | [Complete Tutorial (中文教程)](docs/TUTORIAL.md) | [Scientific Validation Report](docs/VALIDATION.md)

> **`v4.1.x LTS` Stability Line**: WaveCraft `v4.1.6` completes the v4.1 architecture, Multiwfn `2026.12.26` feature closure, and end-to-end 3D UI regression hardening. Maintenance releases follow a calm biweekly/monthly cadence focused on real user issues, Multiwfn contract stability, and cross-platform packaging.

</div>

---

WaveCraft pairs a native **Rust** computational core (Tokio async Multiwfn process isolation, 128 KB early-exit zero-copy streaming parsers, full-precision `f64` Gaussian Cube & Marching Cubes engine) with a **React 19 + TypeScript + Three.js (WebGL)** desktop workbench — featuring **6 refined dark themes + 3 crisp light/white themes**, **custom global font selection** (System, KaiTi, SimSun, Microsoft YaHei, `Times New Roman`, `Georgia`, `Arial`, monospace, or custom font name, `12–26 px`), and a **4-group collapsible sidebar**.

## Visual Showcase

| Dark Workspace (`深空蓝` · File Hub) | Light Workspace (`科研纯白` · Projector / Paper Mode) |
| :---: | :---: |
| ![WaveCraft Dark File Hub](docs/assets/wavecraft_home_dark.png) | ![WaveCraft Light File Hub](docs/assets/wavecraft_home_light.png) |

| 3D Frontier Orbital (`benzene.fch` HOMO · 36k Triangles) | ESP Mapped Surface (`H2O.fch` · Dual-Unit BWR Colorbar) |
| :---: | :---: |
| ![HOMO Orbital Isosurface](docs/assets/wavecraft_orbital_homo.png) | ![ESP Mapped Surface BWR](docs/assets/wavecraft_esp_bwr.png) |

| Weak Interaction (`C2H4_HF.wfn` IGMH · 79k Scatter) | ORCA IR & 3D Normal-Mode Vectors (`CH4.out`) |
| :---: | :---: |
| ![Weak Interaction IGMH](docs/assets/wavecraft_nci_rdg.png) | ![ORCA IR 3D Vibration Vectors](docs/assets/wavecraft_orca_vibration.png) |

| Multi-Molecule HOMO/LUMO Energy Diagram | Multi-Molecule UV-Vis Overlay (0–1 Normalized) |
| :---: | :---: |
| ![Multi-Molecule HOMO LUMO](docs/assets/wavecraft_multimol_homo_lumo.png) | ![Multi-Molecule UV-Vis](docs/assets/wavecraft_multimol_uvvis.png) |

| ESP Suite · Multi-Mol Comparison & 25 Descriptors | ESP Suite · Universal Menu `12→9` (`Viridis` Palette) |
| :---: | :---: |
| ![ESP Suite Multi-Mol Compare](docs/assets/wavecraft_esp_suite_compare.png) | ![ESP Suite Viridis Histogram](docs/assets/wavecraft_esp_suite_viridis.png) |

---

## Module Guide (4 Collapsible Sidebar Groups · 14 Workspaces)

### 1. Data & 3D Viewport
- **File Hub (`波函数中心`)**: Native OS file picker for zero-copy multi-GB inspection (189.4 MB OPV dimer parsed in **20.5 ms**), built-in Multiwfn example library browser, recent files, and engine/thread configuration.
- **3D Structure & Orbitals (`3D 结构与轨道`)**: Dual-engine molecular orbital rendering — **WebGPU WGSL Zero-Disk Real-Time MO Preview** (`4×4×4` tiled compute shader evaluating `.fchk`/`.molden`/`.wfn`/`.wfx` plus bridged `.bmwfn`/`.mwfn` GTO shells in memory with `< 1e-8 a.u.` parity vs. Multiwfn `2026.12.26`, zero `.cub` disk writes, zero subprocess overhead, and live zero-latency Isovalue scrubbing, with automatic Web Worker CPU fallback) alongside **Multiwfn Cube (`Menu 5 → 4`)**; built-in **Orbital & Electronic-State IRREP + Purity Decomposition (`Menu 6 → 39`, `orbsym.txt`)** and **OpenMP 2e Coulomb `(ii|jj)` / Exchange `(ij|ij)` Integrals (`Menu 200 → 17`, `ΔE_ST ≈ 2K`)**; Ball-stick / CPK Spacefill / Wireframe / Licorice styles, atom distance/angle/dihedral picking, box/lasso selection with undo/redo, binary `.glb` 3D export, and **2×–4× transparent/white PNG export** (always decoupled from UI theme).
- **Real-Space Analysis (`实空间分析`)**: 14 real-space fields with 2D slice heatmaps and 3D isosurfaces, **ESP-mapped surfaces** ($\rho = 0.001\text{ a.u.}$) with VMD-standard dual-unit BWR colorbars (`kcal/mol` + `a.u.`/`eV`), bounded `float32`-LE cube streaming (`/api/cube/{id}/stream`), OS RAM headroom guards, and the built-in **Universal ESP Publication Suite** (one-click Multiwfn Menu `12→0→9` with custom interval count & optional cube export, zero-recompute folder import, pasted-text parsing, streaming `vtx.pdb` re-binning, 10 scientific colormaps + 4 journal palettes, 25-descriptor multi-molecule comparison table with CSV/Word/LaTeX export, and configurable relative-path VMD `.tcl` generator).

### 2. Electronic Structure & Spectra
- **Atomic Charges (`原子电荷`)**: **23 schemes** (including Multiwfn `2026.12.24+` `EEQBC`, `QEq`, `EQEq`, `HLY`, `MMFF94`, `AM1-BCC`, `ABCG2` with fail-closed version guard on legacy `3.8`, plus geometry-only fast charge evaluation directly on `.xyz` / `.pdb` / `.cif` / `.mol2` structures), 3D charge coloring, and multi-model comparison tables.
- **Bond Orders (`键级分析`)**: Mayer, Wiberg, Fuzzy (FBO), Laplacian (LBO), Mulliken, and IBSI with interactive charts and CSV / Word / LaTeX export.
- **Orbital Composition (`轨道成分`)**: Single-molecule MO breakdown **plus Multi-Molecule HOMO/LUMO Energy Level Diagrams** (hollow bars, filled bars, level lines, adaptive spacing, optional transparent MO thumbnails, reference level line, draggable `FloatingPlotCard`). State persists across TopBar molecule switching.
- **DOS (`DOS 态密度`)**: Gaussian/Lorentzian broadened TDOS with HOMO/LUMO markers, band gap callout, journal presets, and 7 export formats.
- **Spectra (`光谱分析`)**: **ORCA 4–7 & Gaussian** IR / Raman / UV-Vis / ECD / VCD / NMR parsing (auto UTF-16LE/UTF-8/GBK decoding), IR default double-reversed axes, **GaussView-style click-to-animate 3D normal modes & displacement vectors**, and **Multi-Molecule Spectrum Overlays** (normalized 0–1).
- **Weak Interactions (`弱相互作用`)**: NCI(RDG) / IGM / IGMH / mIGM / IRI / DORI with BFS covalent-bond fragment auto-detection, properly cased `sign(λ₂)ρ` labels, synchronized BGR colorbars, and full-precision raw binary scatter export.

### 3. Advanced & Export Tools
- **Advanced Quantum Tools (`高级量子工具`)**: QTAIM critical points, aromaticity (HOMA/Bird/PDI/FLU/MCI/Shannon), Fuzzy LI/DI, Conceptual DFT (OW-Fukui), **fragment dipole moments** (BFS auto-split + per-fragment styles/visibility), MPP/SDP planarity with 3D $d_s$ BWR coloring, ESP surface descriptors, and **async batch queue** (up to 500 molecules with resume).
- **Function Menu (`全功能菜单 CLI`)**: 30 categories / 120+ Multiwfn menu templates, embedded interactive console, raw-command escape hatch, custom JSON templates, and `.sh` / `.bat` script export.
- **Export Hub (`导出与归档`)**: Custom output directory, automatic pre-overwrite backups, one-click archive rollback, existing-artifact reuse scanning, and **RFC 5987 UTF-8 safe download headers** (zero CJK filename mojibake).

### 4. AI Agent & HPC
- **AI Quantum Agent (`AI 量子智能体`)**: Default zero-key **Prompt Relay**, local **Ollama**, allowlisted official CLI bridges (`codex` / `gemini`), and custom OpenAI-compatible endpoints with strict SSRF & server-key isolation; `DOMPurify`-sanitized Markdown/KaTeX rendering.
- **Linux HPC Center (`Linux 智算中心`)**: Auto-discovers `~/.ssh/config` and WSL2 distros, SFTP file manager, remote terminal, remote Multiwfn offload, read-only Slurm/SGE/PBS cluster probe, and safe job script generator (passwords/keys stripped before disk write).

---

## Scientific Validation Summary

WaveCraft maintains a public, reproducible [**Scientific Validation Suite**](tests/scientific_validation/) (`16` self-contained fixtures + `15` live Multiwfn benchmarks). Full error matrices and reproduction commands are in [**`docs/VALIDATION.md`**](docs/VALIDATION.md).

| Verification Domain | Reference Ground Truth | Measured Result |
| :--- | :--- | :--- |
| Gaussian Cube scalar parsing (`531k` voxels) | Independent `f64` reference parser | Max pointwise diff **`0.000e+00`** (`< 1e-6` gate) |
| Marching Cubes surface area (`H2O` / `CH3Cl`, $\rho=0.001$) | Multiwfn Menu 12 (`43.15` / `80.87 Å²`) | **`43.29`** (**0.31%**) / **`81.06 Å²`** (**0.24%**) |
| Marching Cubes enclosed volume (`H2O` / `CH3Cl`) | Multiwfn Menu 12 (`26.24` / `63.16 Å³`) | **`26.40`** (**0.60%**) / **`63.49 Å³`** (**0.52%**) |
| Frontier orbital gaps (closed, open UKS, ECP Pt/Au) | Live Multiwfn (`9` `.fch/.fchk` systems) | **`0.0000 eV`** delta across all 9 systems |
| OPV tetramers & NFAs (`Y6`/`BTP-4Br`/`NFA-B`/`p4-D18`/`p4-PM6`) + `G16`/`CalChem`/`REST` | Live Multiwfn `2026.12.11` (`9` cross-checked) | **`0.00e+00 Ha`** `ΔE` across all 9; **`p4-PM6` 5.63 GB (626 atoms)** opens in **`41.3 ms`** (`901×` faster) |
| Real OPV ESP Suite (`NFA-A` / `NFA-B`, `114k–130k` vertices) | Multiwfn Menu `12→0→9` outputs | **`19.8–37.0 ms`** streaming re-binning + 25 descriptors |

---

## Quick Start

### Option 1: GitHub Releases Portable Bundle (Recommended — No Python / Node.js Required)

Download the prebuilt archive for your platform from [GitHub Releases (Latest)](https://github.com/yangdw2024/WaveCraft/releases/latest), extract, and run directly:

| Platform | Package | How to Launch |
| :--- | :--- | :--- |
| **Windows (x64)** | `wavecraft-v*-windows-x86_64.zip` | Extract and double-click **`WaveCraft.bat`** (or `wavecraft-app.exe`) — auto-opens your browser |
| **Linux (x64)** | `wavecraft-v*-linux-x86_64.tar.gz` | Extract and run `./start_wavecraft.sh` (or `./wavecraft-app`) |
| **macOS (Apple Silicon)** | `wavecraft-v*-macos-arm64.tar.gz` | Extract and run `./start_wavecraft.sh` *(clears Gatekeeper quarantine automatically)* |
| **macOS (Intel)** | `wavecraft-v*-macos-x86_64.tar.gz` | Extract and run `./start_wavecraft.sh` *(or `xattr -d com.apple.quarantine ./wavecraft-app`)* |

- All release archives are accompanied by `SHA256SUMS.txt` for integrity verification. If WaveCraft is already running, launching it again reuses the running server and opens the browser window directly.
- **Mainland China / Slow GitHub Downloads**: Prefix any GitHub Release asset URL with a community download mirror (e.g., `https://ghfast.top/<release_asset_url>`), or use the `pip` / `npx` CLI alternatives below.

### Option 2: npm / npx (CLI Alternative)
```bash
npx @yangdw2024/wavecraft
```
Auto-downloads the SHA-256-verified native binary for your OS from GitHub Releases (no system Python / PEP 668 issues), falling back gracefully to the Python launcher if needed.

### Option 3: PyPI (CLI Alternative)
```bash
pip install -U wavecraft-gui
wavecraft
```
*(Auto-fetches and verifies the same 4-target prebuilt native binary. On PEP 668 systems such as Debian 12 / Ubuntu 24.04 / Homebrew macOS, use `pipx install wavecraft-gui` or `uv tool install wavecraft-gui`.)*

### Option 4: Homebrew (macOS Apple Silicon / Intel & Linux)
```bash
brew install --formula https://github.com/yangdw2024/WaveCraft/releases/latest/download/wavecraft.rb
wavecraft
```
*(Installs the SHA-256-stamped prebuilt native binary + SPA bundle directly into Homebrew Cellar; also supports `--HEAD` from-source builds via `packaging/homebrew/wavecraft.rb`.)*

### Option 5: Conda / Mamba / Pixi (`rattler-build` CEP-13 Recipes)
```bash
# Build & install the conda-forge v1 noarch recipe or native Rust+Frontend recipe locally:
rattler-build build --recipe packaging/conda-forge/recipe.yaml
# Or native binary package:
rattler-build build --recipe packaging/conda-forge/native-recipe.yaml
```

### Option 6: Build from Source
```bash
cd frontend && pnpm install --frozen-lockfile && pnpm run build && cd ..
export Multiwfnpath=/path/to/Multiwfn_2026.12.11_bin_Linux_noGUI   # Linux / macOS
cargo run --release --bin wavecraft-app -- --port 18420
```

Default URL: `http://127.0.0.1:18420` (supports `--port <PORT>`, `--no-open`, `--self-test`, `--version`).

---

## Common Errors & Troubleshooting

| Symptom | Cause & Fix |
| :--- | :--- |
| `400` error when running ESP / Charges / Bonds / AIM / IGMH | Input is a log/coordinate file (`.log`/`.out`/`.xyz`/`.pdb`) without wavefunction data. Convert via `formchk` or `orca_2mkl job -molden` first. |
| `HLY` / `MMFF94` / `AM1-BCC` / `ABCG2` blocked | These Menu 7 (`27..30`) schemes require **Multiwfn `2026.12.11+`**. Legacy `3.8 (2026-Jan-7)` silently falls through to Hirshfeld, so WaveCraft fails closed. |
| `pip install` fails with `externally-managed-environment` (PEP 668) | Use `npx @yangdw2024/wavecraft`, `pipx install wavecraft-gui`, or `uv tool install wavecraft-gui`. |
| `.gbw` or `.chk` conversion fails | Binary checkpoints are version/platform bound. Export `.molden.input` (same ORCA version) or `.fchk` on the originating machine. |
| Empty intermolecular IGMH surface | Without fragment splits, Multiwfn outputs only `δg_intra`. Click auto-fill fragments (e.g., `1-6; c` where `c` is the complementary set). |
| `forrtl 59` / `forrtl 24` in raw console | `59` = wrong input type (e.g., dipole origin `-10` expects two lines: coords + unit `1/2`); `24` = command stream ended early without `q`. |
| Does Light/Dark UI theme affect exported figures? | No. UI themes, fonts, and sizes affect only the chrome; 3D/SVG publication exports stay strictly transparent or pure white. |

---

## Ecosystem Boundaries

- **WaveCraft** (this repo): Wavefunction & real-space analysis workbench built around **Multiwfn**.
- **CalChem**: Standalone quantum chemistry SCF/optimization solver core.
- **MolForge**: AI-native molecular preparation, geometry editing, and workflow orchestration.
- **MolNova**: Native GPU molecular/trajectory visualization engine.

## Known Limitations

- **Multiwfn Menu Contract**: Automated command scripts are calibrated against **Multiwfn `2026.12.11`** (backward-compatible with `3.8 / 2026-Jan-7`); older 3.7 builds should use the raw command runner.
- **Large Grid Striding**: Volumetric cubes with `max(nx, ny, nz) > 160` stride by 2 during real-time WebGL Marching Cubes rendering; use Multiwfn Menu 12 outputs for exact quantitative surface descriptors.
- **Periodic Systems (`Experimental`)**: `crates/wavecraft-core/src/pbc.rs` provides experimental parsing for `.cif`, VASP `POSCAR`/`DOSCAR`/`EIGENVAL`, and CP2K `.pdos` plus supercell expansion (with `|det(lattice)| > 1e-8` guards); periodic wavefunctions and external solid-state benchmark parity are not yet validated.
- **External Binary**: WaveCraft does not bundle Multiwfn; install [Multiwfn](http://sobereva.com/multiwfn/) separately and place it on `PATH` or set `Multiwfnpath`.

## Module Boundaries: Core vs. Extended

- **Core (Primary focus)**: File Hub, 3D Structure & Orbitals, Real-Space & Universal ESP Suite, Atomic Charges, Bond Orders, Orbital Composition & Multi-Mol HOMO/LUMO, DOS, Spectra & 3D Vibration Sync, Weak Interactions (NCI/IGM/IGMH/IRI/DORI), Publication Export & Standalone 3D HTML.
- **Extended (Maintenance mode / optional)**: `AI Quantum Agent`, `Linux HPC Center` (incl. remote Cube streaming), and `Experimental` periodic parsing (`.cif` / VASP / CP2K).

## Citation & Acknowledgements

WaveCraft relies on **Multiwfn** (free & open-source Fortran 95 software by **Prof. Tian Lu / sobereva**). **If you use Multiwfn (directly or via WaveCraft) in published research, you must cite both core Multiwfn papers** (plus any method-specific papers prompted by Multiwfn, e.g. MPI/IGMH/ESP):

1. Tian Lu, Feiwu Chen, *Multiwfn: A multifunctional wavefunction analyzer*, *J. Comput. Chem.* **2012**, *33*, 580–592. DOI: [`10.1002/jcc.22885`](https://doi.org/10.1002/jcc.22885)
2. Tian Lu, *A comprehensive electron wavefunction analysis toolbox for chemists, Multiwfn*, *J. Chem. Phys.* **2024**, *161*, 082503. DOI: [`10.1063/5.0216272`](https://doi.org/10.1063/5.0216272)

If WaveCraft's GUI, ESP Suite, or publication export workflows also helped your work, citing WaveCraft's permanent **Zenodo Concept DOI** (always resolves to the latest release) is appreciated *(optional; never replaces the two Multiwfn citations above)*:

- **WaveCraft**: `yangdw2024/WaveCraft`, Zenodo Concept DOI: [`10.5281/zenodo.24931956`](https://doi.org/10.5281/zenodo.24931956) (see [`CITATION.cff`](CITATION.cff))

**Community Acknowledgements**:
- Heartfelt thanks to **[@Stardust0831](https://github.com/Stardust0831) (Jiacheng Xu)** for contributing **PR #1** (ESP polarity & BGR colorbar consistency), **PR #2** (indexed Marching Cubes, `WCISO001` binary streaming, decoupled ESP recoloring & `InstancedMesh` batching), **PR #3** (standalone gzip-compressed offline 3D HTML export), and **PR #4** (remote HPC Cube streaming over SSH/WSL).
- Key visualization and streaming patterns in PR #2/#3/#4 are inspired by and adapted from **[`janosh/matterviz`](https://github.com/janosh/matterviz)** (rolling edge-cache Marching Cubes, gzip standalone HTML export, and remote volume streaming protocol).
- Thanks to the **Computational Chemistry Commune (`bbs.keinsci.com`)** users for real-world bug reports and feedback.

## Links

- **GitHub**: https://github.com/yangdw2024/WaveCraft
- **PyPI**: https://pypi.org/project/wavecraft-gui/
- **npm**: https://www.npmjs.com/package/@yangdw2024/wavecraft
- **Validation Report**: [docs/VALIDATION.md](docs/VALIDATION.md)
