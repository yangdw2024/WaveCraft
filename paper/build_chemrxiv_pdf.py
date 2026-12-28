"""Build publication-grade two-column ChemRxiv Preprint PDF from paper/ figures & text.

Uses zero hardcoded personal paths (dynamically locates Chrome/Edge/Chromium) and
produces a print-ready US Letter PDF at ./WaveCraft_ChemRxiv_Preprint.pdf (gitignored)
with no unaccepted journal masthead, embedded 600 DPI figures, and 17 ACS-formatted DOIs.
"""
from __future__ import annotations

import base64
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
FIG_DIR = HERE / "figures"
OUT_PDF = HERE / "WaveCraft_ChemRxiv_Preprint.pdf"


def find_chromium() -> str:
    env_bin = os.environ.get("WAVECRAFT_CHROME_BIN", "").strip()
    if env_bin and Path(env_bin).is_file():
        return env_bin
    for name in ("chrome", "google-chrome", "chromium", "chromium-browser", "msedge"):
        found = shutil.which(name)
        if found:
            return found
    prog_files = [
        os.environ.get("PROGRAMFILES", ""),
        os.environ.get("PROGRAMFILES(X86)", ""),
        os.environ.get("LOCALAPPDATA", ""),
    ]
    rel_candidates = [
        ("Google", "Chrome", "Application", "chrome.exe"),
        ("Microsoft", "Edge", "Application", "msedge.exe"),
    ]
    for base in prog_files:
        if not base:
            continue
        for rel in rel_candidates:
            cand = Path(base).joinpath(*rel)
            if cand.is_file():
                return str(cand)
    raise RuntimeError("No Chrome/Edge/Chromium binary found for headless PDF compilation.")


def img_data_uri(name: str) -> str:
    p = FIG_DIR / name
    if not p.is_file():
        raise FileNotFoundError(f"Missing 600 DPI figure: {p}. Run build_jcim_figures.py first.")
    b64 = base64.b64encode(p.read_bytes()).decode("ascii")
    return f"data:image/png;base64,{b64}"


def render_html() -> str:
    toc_uri = img_data_uri("toc_graphic.png")
    fig1_uri = img_data_uri("fig1_workbench.png")
    fig2_uri = img_data_uri("fig2_benchmarks.png")

    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>WaveCraft: Zero-Disk WebGPU and Rust Workbench for Multiwfn Wavefunction Analysis</title>
<style>
  @page {{
    size: letter;
    margin: 0.72in 0.72in 0.78in 0.72in;
    @top-left {{
      content: "ChemRxiv Preprint · Computational Chemistry Software";
      font-family: "Times New Roman", Georgia, serif;
      font-size: 8pt;
      font-style: italic;
      color: #475569;
    }}
    @top-right {{
      content: "Yang (2026)";
      font-family: "Times New Roman", Georgia, serif;
      font-size: 8pt;
      color: #475569;
    }}
    @bottom-center {{
      content: counter(page);
      font-family: "Times New Roman", Georgia, serif;
      font-size: 8.5pt;
      color: #475569;
    }}
  }}
  @page :first {{
    @top-left {{ content: none; }}
    @top-right {{ content: none; }}
  }}
  * {{ box-sizing: border-box; }}
  body {{
    margin: 0;
    font-family: "Times New Roman", Times, Georgia, serif;
    font-size: 9.6pt;
    line-height: 1.38;
    color: #0f172a;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }}
  .header-block {{
    margin-bottom: 11pt;
  }}
  .kicker {{
    font-family: "Arial", "DejaVu Sans", sans-serif;
    font-size: 7.5pt;
    font-weight: 700;
    letter-spacing: 0.08em;
    color: #1e3a8a;
    margin-bottom: 4pt;
  }}
  h1.title {{
    margin: 0 0 6pt 0;
    font-size: 16.5pt;
    line-height: 1.18;
    font-weight: 700;
    color: #0f172a;
  }}
  .authors {{
    font-size: 10.5pt;
    font-weight: 700;
    margin: 0 0 2pt 0;
  }}
  .affil {{
    font-size: 9pt;
    font-style: italic;
    color: #334155;
    margin: 0 0 2pt 0;
  }}
  .corresp {{
    font-size: 8.2pt;
    color: #475569;
    margin: 0 0 7pt 0;
  }}
  .rule {{
    border: 0;
    border-top: 0.8pt solid #0f172a;
    margin: 6pt 0;
  }}
  .abstract {{
    font-size: 8.9pt;
    line-height: 1.36;
    text-align: justify;
    margin: 4pt 0 5pt 0;
  }}
  .keywords {{
    font-size: 8.6pt;
    margin: 0 0 6pt 0;
  }}
  .toc-wrap {{
    text-align: center;
    margin: 5pt 0 3pt 0;
  }}
  .toc-label {{
    font-family: "Arial", "DejaVu Sans", sans-serif;
    font-size: 7.4pt;
    font-weight: 700;
    color: #0f172a;
    margin-bottom: 3pt;
  }}
  .toc-wrap img {{
    width: 3.25in;
    height: auto;
    display: inline-block;
  }}
  .two-col {{
    column-count: 2;
    column-gap: 0.24in;
    text-align: justify;
    hyphens: auto;
  }}
  h2 {{
    font-family: "Arial", "DejaVu Sans", sans-serif;
    font-size: 9.4pt;
    font-weight: 700;
    color: #0f172a;
    text-transform: uppercase;
    text-align: left;
    letter-spacing: 0.03em;
    margin: 10pt 0 4pt 0;
    break-after: avoid;
    page-break-after: avoid;
  }}
  h3 {{
    font-family: "Times New Roman", Georgia, serif;
    font-size: 9.5pt;
    font-weight: 700;
    font-style: italic;
    text-align: left;
    color: #0f172a;
    margin: 7pt 0 2.5pt 0;
    break-after: avoid;
    page-break-after: avoid;
  }}
  p {{
    margin: 0 0 5pt 0;
  }}
  code, .mono {{
    font-family: "Consolas", "DejaVu Sans Mono", monospace;
    font-size: 8.2pt;
  }}
  sup.cite {{
    font-size: 6.8pt;
    color: #1e3a8a;
    margin-left: 0.5pt;
  }}
  a {{
    color: #1e3a8a;
    text-decoration: none;
    overflow-wrap: anywhere;
    word-break: break-word;
  }}
  .eq-row {{
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin: 5pt 0 6pt 0;
    padding: 2pt 0;
    break-inside: avoid;
  }}
  .eq-math {{
    flex: 1;
    text-align: center;
    font-family: "Cambria Math", "Times New Roman", serif;
    font-size: 9.6pt;
  }}
  .eq-num {{
    font-size: 9pt;
    color: #334155;
    margin-left: 6pt;
    white-space: nowrap;
  }}
  .full-span {{
    column-span: all;
    margin: 8pt 0 9pt 0;
    break-inside: avoid;
    page-break-inside: avoid;
  }}
  figure {{
    margin: 0;
  }}
  figure img {{
    width: 100%;
    height: auto;
    display: block;
  }}
  figcaption {{
    font-size: 8.3pt;
    line-height: 1.32;
    color: #1e293b;
    margin-top: 4pt;
    text-align: justify;
  }}
  figcaption .cap-lbl {{
    font-family: "Arial", "DejaVu Sans", sans-serif;
    font-weight: 700;
    color: #0f172a;
  }}
  .table-cap {{
    font-size: 8.4pt;
    line-height: 1.3;
    margin-bottom: 4pt;
    color: #0f172a;
    text-align: left;
  }}
  .table-cap .cap-lbl {{
    font-family: "Arial", "DejaVu Sans", sans-serif;
    font-weight: 700;
  }}
  table.booktabs {{
    width: 100%;
    border-collapse: collapse;
    font-size: 8.0pt;
    line-height: 1.28;
    border-top: 1.2pt solid #0f172a;
    border-bottom: 1.2pt solid #0f172a;
  }}
  table.booktabs th {{
    font-family: "Arial", "DejaVu Sans", sans-serif;
    font-size: 7.6pt;
    font-weight: 700;
    text-align: left;
    padding: 4pt 5pt;
    border-bottom: 0.7pt solid #0f172a;
    color: #0f172a;
  }}
  table.booktabs td {{
    padding: 3pt 5pt;
    vertical-align: middle;
  }}
  table.booktabs th.num, table.booktabs td.num {{
    text-align: right;
    font-variant-numeric: tabular-nums;
  }}
  table.booktabs th.ctr, table.booktabs td.ctr {{
    text-align: center;
  }}
  .table-note {{
    font-size: 7.6pt;
    color: #475569;
    margin-top: 3pt;
    text-align: left;
  }}
  ol.refs {{
    margin: 4pt 0 0 0;
    padding-left: 16pt;
    font-size: 7.8pt;
    line-height: 1.30;
    text-align: left;
  }}
  ol.refs li {{
    margin-bottom: 2.5pt;
    break-inside: avoid;
  }}
  .frac {{
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    vertical-align: middle;
    margin: 0 2pt;
    font-size: 8.6pt;
    line-height: 1.05;
  }}
  .frac .num-part {{ border-bottom: 0.6pt solid #0f172a; padding: 0 2pt; }}
  .frac .den-part {{ padding: 0 2pt; }}
</style>
</head>
<body>
  <div class="header-block">
    <div class="kicker">PREPRINT &nbsp;&middot;&nbsp; COMPUTATIONAL CHEMISTRY SOFTWARE &nbsp;&middot;&nbsp; SUBMITTED TO CHEMRXIV</div>
    <h1 class="title">WaveCraft: Zero-Disk WebGPU and Rust Workbench for Multiwfn Wavefunction Analysis</h1>
    <p class="authors">Dewu Yang<sup>*</sup></p>
    <p class="affil">Independent Researcher</p>
    <p class="corresp"><sup>*</sup>Corresponding Author. E-mail: <a href="mailto:yangdw2021@gmail.com">yangdw2021@gmail.com</a> &nbsp;|&nbsp; ORCID: <a href="https://orcid.org/0009-0006-6247-4924">0009-0006-6247-4924</a> &nbsp;|&nbsp; Code: <a href="https://github.com/yangdw2024/WaveCraft">github.com/yangdw2024/WaveCraft</a></p>
    <hr class="rule" />
    <p class="abstract">
      <strong>ABSTRACT:</strong> Quantitative electronic wavefunction analysis is central to interpreting chemical bonding, noncovalent interactions, and frontier-orbital energetics, yet high-throughput visual workflows remain constrained by multi-hundred-megabyte Gaussian cube (<code>.cub</code>) disk I/O and version-sensitive terminal menu scripts. We present WaveCraft (<code>v4.1.5</code>), an open-source (MIT) Rust and WebGPU desktop workbench that couples an in-memory Gaussian-type orbital (GTO) evaluator and 4 &times; 4 &times; 4 tiled WGSL compute shaders with deterministic, version-fingerprinted orchestration of Multiwfn (<code>2026.12.26</code>). Across closed-shell, open-shell unrestricted, effective-core-potential, and ORCA <code>orca_2mkl</code> spherical-harmonic wavefunctions, WaveCraft reproduces Multiwfn orbital amplitudes to better than 10<sup>&minus;8</sup>&nbsp;a.u. without writing intermediate cube files while inspecting multi-gigabyte organic photovoltaic tetramers up to 5.63&nbsp;GB (<code>p4-PM6</code>, 626 atoms) in 41.3&nbsp;ms (901&times; faster than full-file parsing). Prebuilt native bundles for Windows, Linux (<code>glibc &le; 2.17</code>), and macOS, alongside PyPI, npm, <code>crates.io</code>, Homebrew, a <code>conda-forge</code> recipe (<code>staged-recipes</code> PR #36418), and a zero-install browser 3D playground, provide an accessible, reproducible bridge between quantum-chemical calculations, molecular dynamics charge parameterization, and publication-grade 3D visualization.
    </p>
    <p class="keywords"><strong>KEYWORDS:</strong> <em>quantum chemistry; wavefunction analysis; Multiwfn; WebGPU; Rust; organic photovoltaics</em></p>
    <div class="toc-wrap">
      <div class="toc-label">Graphical Abstract / Table of Contents Graphic</div>
      <img src="{toc_uri}" alt="WaveCraft Graphical Abstract" />
    </div>
    <hr class="rule" />
  </div>

  <div class="two-col">
    <h2>1. Introduction</h2>
    <p>
      Electronic wavefunction post-processing translates raw self-consistent field (SCF) and post-Hartree&ndash;Fock outputs into physically interpretable descriptors of covalent bonding, charge transfer, steric repulsion, and optical excitations. Over the past decade, Multiwfn<sup class="cite">1,2</sup> has become an indispensable calculation engine across computational chemistry, supporting real-space, Hilbert-space, conceptual density functional theory (DFT), and population analyses for wavefunctions produced by Gaussian, ORCA,<sup class="cite">3</sup> Q-Chem, CP2K, and related electronic-structure packages. In routine research, however, interactive molecular orbital (MO), electrostatic potential (ESP), and weak-interaction analyses typically rely on multi-tool chains combining terminal Multiwfn sessions with external viewers such as VMD<sup class="cite">4</sup> or Avogadro.<sup class="cite">5</sup>
    </p>
    <p>
      When screening dozens to hundreds of donor&ndash;acceptor conformers, photocatalysts, or transition-metal complexes, three engineering bottlenecks emerge. First, conventional orbital and surface workflows are disk-bound: evaluating even a single frontier orbital on a fine three-dimensional grid and serializing a formatted Gaussian <code>.cub</code> file introduces hundreds of megabytes of disk I/O and prevents continuous, real-time isovalue exploration. Second, as Multiwfn evolves rapidly&mdash;incorporating modern descriptors such as the independent gradient model based on Hirshfeld partition (IGMH)<sup class="cite">6,7</sup> alongside updated submenus&mdash;hardcoded integer keystroke scripts frequently drift across binary releases, silently misrouting commands or failing on legacy builds. Third, transferring computed frontier-orbital levels, surface ESP extrema, and atomic partial charges into downstream molecular dynamics (MD) force-field builders or 600&nbsp;DPI publication figures often requires ad hoc text parsing.
    </p>
    <p>
      To resolve these bottlenecks in alignment with community standards for open research software in cheminformatics and molecular modeling,<sup class="cite">8</sup> we developed WaveCraft (<code>v4.1.5</code>),<sup class="cite">9</sup> an MIT-licensed Rust and WebGPU workbench. WaveCraft neither modifies nor redistributes proprietary third-party binaries; instead, it pairs an independent, memory-safe Rust wavefunction parser and browser-side WebGPU WGSL <code>@compute</code> orbital engine with a fail-closed, version-fingerprinted Multiwfn (<code>2026.12.26</code>) process orchestrator. This hybrid design delivers zero-disk interactive 3D frontier-orbital rendering, sub-50&nbsp;ms inspection of multi-gigabyte formatted checkpoint files, and one-click access to Multiwfn's analytical modules across Windows, Linux high-performance computing (HPC) clusters, and macOS.
    </p>

    <h2>2. Software Architecture and Mathematical Formulation</h2>

    <h3>2.1 Modular Rust Core and 128 KB Early-Exit Streaming</h3>
    <p>
      WaveCraft separates low-level numerical parsing (<code>wavecraft-qc-core</code>) from asynchronous HTTP/WebSocket serving (<code>wavecraft-app</code>, built on Tokio and Axum) and the client-side React&nbsp;19, TypeScript, and Three.js interface. Across more than 70 modular Rust and TypeScript source files, production code paths enforce strict error propagation with zero <code>.unwrap()</code> calls, bounded memory guards, and Linux <code>glibc &le; 2.17</code> binary linkage compatible with enterprise RHEL and Rocky Linux 8+ compute nodes.
    </p>
    <p>
      Large quantum-chemical checkpoint files often exceed several gigabytes due to dense two-electron or Hessian blocks located after the basis-set and orbital-energy headers. For files &ge;&nbsp;64&nbsp;MB, WaveCraft's <code>/api/inspect</code> endpoint engages a zero-copy 128&nbsp;KB early-exit streaming scanner with automatic UTF-8, UTF-16LE, and GBK (<code>LossyLines</code>) byte decoding. Atomic coordinates, effective-core-potential (ECP) inner-core electron counts, spin-resolved &alpha;/&beta; occupations, and HOMO&ndash;LUMO gaps are extracted in tens of milliseconds without loading multi-gigabyte trailing matrices into RAM.
    </p>

    <h3>2.2 Zero-Disk In-Memory GTO Evaluation and WebGPU Compute</h3>
    <p>
      To eliminate intermediate <code>.cub</code> files during orbital exploration, WaveCraft extracts contracted Gaussian-type orbital (GTO) shells and molecular orbital coefficient matrices directly into memory from <code>.fchk</code>/<code>.fch</code> (including shared diffuse <code>SP</code> shells and unrestricted spin channels), <code>.molden</code> and <code>.molden.input</code>, <code>.wfn</code>, <code>.wfx</code>, and Multiwfn <code>.mwfn</code>/<code>.bmwfn</code> archives.<sup class="cite">10,11</sup> Defining the nuclear displacement <strong>r</strong><sub>&mu;</sub> = <strong>r</strong> &minus; <strong>R</strong><sub>&mu;</sub> (<em>r</em><sub>&mu;</sub> = &Vert;<strong>r</strong><sub>&mu;</sub>&Vert;), each molecular orbital amplitude at real-space position <strong>r</strong> = (<em>x</em>, <em>y</em>, <em>z</em>) is evaluated as
    </p>
    <div class="eq-row">
      <div class="eq-math">
        &psi;<sub><em>i</em></sub>(<strong>r</strong>) = &sum;<sub>&mu;=1</sub><sup><em>N</em></sup> &sum;<sub><em>p</em>=1</sub><sup><em>K</em><sub>&mu;</sub></sup> <em>C</em><sub>&mu;<em>i</em></sub> &thinsp;<em>d&#771;</em><sub>&mu;<em>p</em></sub> &thinsp;<em>S</em><sub><em>lm</em></sub>(<strong>r</strong><sub>&mu;</sub>) &thinsp;e<sup>&minus;&alpha;<sub>&mu;<em>p</em></sub><em>r</em><sub>&mu;</sub><sup>2</sup></sup>
      </div>
      <div class="eq-num">(1)</div>
    </div>
    <p>
      where <em>C</em><sub>&mu;<em>i</em></sub> is the MO coefficient of basis function &mu; centered at <strong>R</strong><sub>&mu;</sub>, <em>S</em><sub><em>lm</em></sub>(<strong>r</strong><sub>&mu;</sub>) denotes either Cartesian polynomial prefactors or Schlegel&ndash;Frisch pure real solid harmonics (<code>5D</code>, <code>7F</code>, <code>9G</code>),<sup class="cite">10</sup> and <em>d&#771;</em><sub>&mu;<em>p</em></sub> incorporates primitive normalization and contraction weights. Because utilities such as ORCA's <code>orca_2mkl</code> emit pre-normalized primitive contractions inside <code>.molden</code> files, WaveCraft analytically integrates each contracted shell's self-overlap on ingest and renormalizes <em>d&#771;</em><sub>&mu;<em>p</em></sub> whenever deviation from unity is detected.
    </p>
    <p>
      Pre-normalized primitive arrays stream to a WebGPU WGSL <code>@compute @workgroup_size(4, 4, 4)</code> kernel that cooperatively loads batches of 64 primitives into workgroup shared memory (<code>var&lt;workgroup&gt; tile_prims</code>) and applies per-shell bounding-sphere radial cutoffs before accumulating eq&nbsp;1. When WebGPU is unavailable on older remote desktops, execution falls back transparently to an off-main-thread Web Worker evaluator. Isosurfaces are extracted via a slab-welded Marching Cubes engine<sup class="cite">12</sup> that caches the scalar field in memory, permitting continuous positive/negative lobe isovalue scrubbing with zero network round-trips and zero disk writes.
    </p>

    <div class="full-span">
      <figure>
        <img src="{fig1_uri}" alt="WaveCraft v4.1.5 four-panel workbench overview" />
        <figcaption>
          <span class="cap-lbl">Figure 1.</span> Overview of the WaveCraft (<code>v4.1.5</code>) workbench across four representative workflows: <strong>(a)</strong> zero-disk WebGPU 3D frontier-orbital isosurface rendering (<code>benzene.fch</code> HOMO, 36,000 triangles) with live isovalue scrubbing and atomic geometry tables; <strong>(b)</strong> real-space ESP-mapped &rho; = 0.001&nbsp;a.u. molecular surface and 2D contour heatmap (<code>H2O.fch</code>) with dual-unit VMD blue&ndash;white&ndash;red (BWR) colorbars (<code>kcal/mol</code> and <code>a.u.</code>); <strong>(c)</strong> synchronized 3D IGMH noncovalent interaction isosurface and two-dimensional sign(&lambda;<sub>2</sub>)&rho; scatter plot (<code>C2H4_HF.wfn</code>); and <strong>(d)</strong> comparative multi-molecule HOMO/LUMO energy-level diagram adhering to the <code>ecofig.style.v1</code> publication preset.
        </figcaption>
      </figure>
    </div>

    <h3>2.3 Version-Fingerprinted Multiwfn 2026.12.26 Orchestration</h3>
    <p>
      For real-space integrations and population analyses delegated to Multiwfn, WaveCraft resolves submenu paths through a declarative contract table (<code>menu_contracts.json</code>) matched against the binary's startup release banner. If a user invokes a Multiwfn <code>2026.12</code> capability while pointing to an older <code>3.8</code> executable whose submenu indices would otherwise silently fall through to Hirshfeld charges, WaveCraft fails closed with an explicit <code>HTTP 400</code> version diagnostic.
    </p>
    <p>
      Deep integration with Multiwfn <code>2026.12.24&ndash;2026.12.26</code> exposes four newly introduced quantum-chemical capabilities directly inside the graphical workbench. First, point-group orbital and Slater-determinant electronic-state irreducible representation (IRREP) purity decomposition (<code>Menu 6 &rarr; 39</code>, exporting <code>orbsym.txt</code>) resolves long-standing <code>?</code> symmetry-assignment failures encountered in broken-symmetry or degenerate Gaussian calculations, supporting Abelian and high-order point groups including <em>D</em><sub>9<em>h</em></sub>, <em>D</em><sub>&infin;<em>h</em></sub>, and <em>K</em><sub><em>h</em></sub>. Second, OpenMP-accelerated two-electron Coulomb <em>J</em><sub><em>ij</em></sub> = (<em>ii</em>|<em>jj</em>) and exchange <em>K</em><sub><em>ij</em></sub> = (<em>ij</em>|<em>ij</em>) integrals (<code>Menu 200 &rarr; 17</code>, in Mulliken notation) enable rapid estimation of vertical first-order singlet&ndash;triplet HOMO&ndash;LUMO exchange splittings:
    </p>
    <div class="eq-row">
      <div class="eq-math">
        &Delta;<em>E</em><sub>ST</sub> &approx; 2<em>K</em><sub>HL</sub> = 2(&psi;<sub>H</sub>&psi;<sub>L</sub> | &psi;<sub>H</sub>&psi;<sub>L</sub>)
      </div>
      <div class="eq-num">(2)</div>
    </div>
    <p>
      Third, WaveCraft exposes <code>POD2L</code> and <code>DIPRO</code> fragment electronic coupling (<code>Menu 300 &rarr; 12</code>), binary <code>.bmwfn</code> high-speed storage (<code>Menu 100 &rarr; 2 &rarr; 40</code>), and 23 atomic charge schemes spanning wavefunction-derived models&mdash;including atomic dipole moment corrected Hirshfeld (ADCH)<sup class="cite">13</sup> and Hu&ndash;Lu&ndash;Yang (HLY) ESP fitting<sup class="cite">14</sup>&mdash;as well as geometry-only force-field charges (<code>QEq</code>,<sup class="cite">15</sup> <code>EQEq</code>,<sup class="cite">16</sup> <code>EEQBC</code>,<sup class="cite">17</sup> <code>MMFF94</code>, <code>AM1-BCC</code>, and <code>ABCG2</code>) directly on <code>.xyz</code>, <code>.pdb</code>, <code>.cif</code>, and <code>.mol2</code> structures. Fourth, quantitative molecular surface analysis (<code>Menu 12</code>, accelerated by Multiwfn's Libreta integral engine) computes 25 surface descriptors on the &rho; = 0.001&nbsp;a.u. van der Waals isosurface, including extrema (<em>V</em><sub><em>s</em>,min</sub>, <em>V</em><sub><em>s</em>,max</sub>) and the molecular polarity index (MPI) over <em>N</em><sub><em>v</em></sub> surface vertices of area <em>A</em><sub><em>k</em></sub> and total area <em>A</em>:
    </p>
    <div class="eq-row">
      <div class="eq-math">
        MPI = <span class="frac"><span class="num-part">1</span><span class="den-part"><em>A</em></span></span> &sum;<sub><em>k</em>=1</sub><sup><em>N</em><sub><em>v</em></sub></sup> |<em>V</em><sub><em>s</em></sub>(<strong>r</strong><sub><em>k</em></sub>)| <em>A</em><sub><em>k</em></sub>
      </div>
      <div class="eq-num">(3)</div>
    </div>

    <h2>3. Installation, Workflows, and Ecosystem Interoperability</h2>
    <p>
      WaveCraft requires zero Python or Node.js runtime dependencies for end users. Standalone native archives (<code>windows-x86_64</code>, <code>linux-x86_64</code>, <code>macos-arm64</code>, and <code>macos-x86_64</code>), verified by <code>SHA256SUMS.txt</code>, launch a local loopback server and open the GPU-accelerated browser workbench directly. Command-line installation is supported via PyPI (<code>pip install wavecraft-gui</code>), npm (<code>npx @yangdw2024/wavecraft</code>), <code>crates.io</code> (<code>wavecraft-qc-core</code> and <code>wavecraft-app</code>), Homebrew, and a CEP-13 <code>conda-forge</code> recipe (<code>staged-recipes</code> PR #36418). A zero-install, zero-CDN WebGL2 interactive 3D playground (<a href="https://yangdw2024.github.io/WaveCraft/demo.html">yangdw2024.github.io/WaveCraft/demo.html</a>) allows readers to inspect orbitals, dual-unit ESP, IGMH, vibrational modes, and local <code>.xyz</code>/<code>.cub</code> files directly in any modern browser.
    </p>
    <p>
      The desktop interface organizes 14 specialized workspaces into four collapsible groups (Figure&nbsp;1): <em>(i)</em> <strong>Data &amp; 3D Viewport</strong> (File Hub, 3D Structure &amp; Orbitals with IRREP and 2e integral panels, and Real-Space Analysis housing the Universal ESP Publication Suite); <em>(ii)</em> <strong>Electronic Structure &amp; Spectra</strong> (23-scheme Atomic Charges, Bond Orders, single- and multi-molecule HOMO/LUMO Orbital Composition diagrams, density of states, click-to-animate ORCA 4&ndash;7 and Gaussian 3D normal-mode Spectra, and Weak Interactions covering NCI, IGM, IGMH, mIGM, IRI, and DORI with breadth-first covalent fragment auto-detection); <em>(iii)</em> <strong>Advanced &amp; Export Tools</strong> (QTAIM critical points, HOMA/FLU/MCI aromaticity, orbital-weighted Fukui indices, MPP/SDP molecular planarity, a 500-molecule asynchronous batch queue, a 120-template Function Menu console, and an RFC&nbsp;5987 UTF-8 safe Export Hub); and <em>(iv)</em> <strong>AI Agent &amp; Linux HPC Center</strong>.
    </p>
    <p>
      In a typical donor&ndash;acceptor screening workflow, a researcher drops a batch of <code>.fchk</code> or <code>.molden</code> files into the File Hub, compares aligned multi-molecule frontier-orbital energy diagrams, scrubs 3D WebGPU orbital isosurfaces in real time, and invokes the Universal ESP Publication Suite (<code>Menu 12 &rarr; 0 &rarr; 9</code>). The suite streams <code>vtx.pdb</code> surface vertices in under 40&nbsp;ms for re-binned area distributions across 10 scientific colormaps, exports 25-descriptor comparative tables to CSV, Word, or LaTeX, and writes portable relative-path VMD <code>.tcl</code> scripts. Two-dimensional charts support portable <code>ecofig.style.v1</code> JSON style serialization and 1:1 physical journal print sizing (ACS single/double column, Nature, and TOC at 600&nbsp;DPI), while 3D scenes export losslessly as binary glTF&nbsp;2.0 (<code>.glb</code>), <code>opv.molecule.v1</code> payloads, and <code>molnova.scene.v1</code> manifests with allowlisted local <code>MolNova</code> 600&nbsp;DPI rendering handoff.
    </p>

    <div class="full-span">
      <div class="table-cap"><span class="cap-lbl">Table 1.</span> Pointwise Zero-Disk GTO Wavefunction Accuracy at Off-Symmetry Probe Coordinate <strong>r</strong> = (0.7, &minus;0.4, 0.9)&nbsp;Bohr Compared against Multiwfn (<code>2026.12.26</code>)</div>
      <table class="booktabs">
        <thead>
          <tr>
            <th>Benchmark System</th>
            <th>Basis &amp; Format Feature</th>
            <th class="ctr">Orbital</th>
            <th class="num">WaveCraft &psi;(<strong>r</strong>) (a.u.)</th>
            <th class="num">|&Delta;&psi;| vs. Multiwfn (a.u.)</th>
          </tr>
        </thead>
        <tbody>
          <tr><td><code>benzene.fch</code></td><td>RHF Cartesian GTO</td><td class="ctr">MO #21</td><td class="num">+0.0347018700</td><td class="num">4.39 &times; 10<sup>&minus;9</sup></td></tr>
          <tr><td><code>CH3Cl_631+Gxx.fch</code></td><td>Shared diffuse <code>SP</code> shells</td><td class="ctr">MO #13</td><td class="num">+0.2165201950</td><td class="num">6.01 &times; 10<sup>&minus;9</sup></td></tr>
          <tr><td><code>Au_def2TZVP.fch</code></td><td>UHF <code>5D</code> + <code>7F</code> spherical (60 ECP e<sup>&minus;</sup>)</td><td class="ctr">MO #10 / #19</td><td class="num">&minus;0.0029671212</td><td class="num">8.77 &times; 10<sup>&minus;9</sup></td></tr>
          <tr><td><code>CO.molden</code></td><td>ORCA <code>orca_2mkl</code> <code>[5D]</code> renormalization</td><td class="ctr">MO #7</td><td class="num">&minus;0.0955162724</td><td class="num">7.58 &times; 10<sup>&minus;9</sup></td></tr>
          <tr><td><code>HNO2_FOD.molden.input</code></td><td>Fractional occupation <code>[5D]</code></td><td class="ctr">MO #12</td><td class="num">&minus;0.0972536006</td><td class="num">6.01 &times; 10<sup>&minus;10</sup></td></tr>
          <tr><td><code>benzene.wfn</code></td><td>Expanded Cartesian GTF primitives</td><td class="ctr">MO #21</td><td class="num">+0.0347018695</td><td class="num">4.71 &times; 10<sup>&minus;10</sup></td></tr>
          <tr><td><code>Cl_lanl2.wfx</code></td><td>Open-shell ECP <code>.wfx</code> (10 core e<sup>&minus;</sup>)</td><td class="ctr">MO #4</td><td class="num">&minus;0.0885786319</td><td class="num">1.89 &times; 10<sup>&minus;10</sup></td></tr>
        </tbody>
      </table>
    </div>

    <div class="full-span">
      <figure>
        <img src="{fig2_uri}" alt="WaveCraft v4.1.5 numerical parity and OPV scaling benchmarks" />
        <figcaption>
          <span class="cap-lbl">Figure 2.</span> Quantitative accuracy and scaling benchmarks of WaveCraft (<code>v4.1.5</code>): <strong>(a)</strong> log-scale pointwise orbital amplitude deviation |&Delta;&psi;(<strong>r</strong>)| at <strong>r</strong> = (0.7, &minus;0.4, 0.9)&nbsp;Bohr relative to Multiwfn <code>2026.12.26</code> across seven wavefunction formats and angular-momentum types (vermilion dashed line marks the 10<sup>&minus;8</sup>&nbsp;a.u. acceptance threshold); and <strong>(b)</strong> multi-hundred-megabyte to multi-gigabyte organic photovoltaic <code>.fchk</code> inspection latency comparing full-file parsing against WaveCraft's 128&nbsp;KB early-exit streaming engine (33&times; to 901&times; speedup up to 5.63&nbsp;GB <code>p4-PM6</code>).
        </figcaption>
      </figure>
    </div>

    <h2>4. Validation Benchmarks and Organic Photovoltaic Case Studies</h2>

    <h3>4.1 Analytical CI Suite and Pointwise GTO Parity</h3>
    <p>
      WaveCraft separates self-contained analytical unit tests from external reference benchmarks. On every continuous-integration push across Linux, macOS, and Windows, <code>cargo test --workspace</code> executes 16 zero-dependency scientific fixtures verifying closed-shell RHF/RKS, open-shell UKS doublet and UHF triplet frontier-orbital gaps (&lt;&nbsp;10<sup>&minus;4</sup>&nbsp;eV), Pt and Au 60-core-electron ECP parsing, Fortran <code>D</code>-exponent <code>.wfn</code> spin-channel energy-reset detection, non-orthogonal triclinic lattice trilinear interpolation (&lt;&nbsp;10<sup>&minus;5</sup> off-grid error), and radial Gaussian Marching Cubes surface integration.
    </p>
    <p>
      To validate the zero-disk GTO evaluator (eq&nbsp;1) against Multiwfn (<code>2026.12.26</code>), orbital amplitudes &psi;<sub><em>i</em></sub>(<strong>r</strong>) were evaluated at an off-symmetry probe point <strong>r</strong> = (0.7, &minus;0.4, 0.9)&nbsp;Bohr across seven representative formats and basis-set topologies (Table&nbsp;1 and Figure&nbsp;2a). Across Cartesian RHF shells, shared diffuse <code>SP</code> shells (<code>CH3Cl</code>), open-shell UHF <code>5D</code> + <code>7F</code> spherical harmonics with 60 ECP core electrons (<code>Au</code>), ORCA <code>orca_2mkl</code> pre-normalized <code>[5D]</code> contractions (<code>CO</code>), fractional-occupation orbitals (<code>HNO2</code>), and expanded <code>.wfn</code>/<code>.wfx</code> primitives, absolute deviations |&Delta;&psi;| remain between 1.89 &times; 10<sup>&minus;10</sup> and 8.77 &times; 10<sup>&minus;9</sup>&nbsp;a.u., well within the 10<sup>&minus;8</sup>&nbsp;a.u. acceptance gate. On ~531,000-voxel &rho; = 0.001&nbsp;a.u. grids, WaveCraft's Marching Cubes extractor completes in 2.17&ndash;2.61&nbsp;ms and matches Multiwfn <code>Menu 12</code> marching-tetrahedra surface areas within 0.31% (<code>H2O</code>: 43.286 vs. 43.154&nbsp;&Aring;<sup>2</sup>) and 0.24% (<code>CH3Cl</code>: 81.062 vs. 80.870&nbsp;&Aring;<sup>2</sup>), while confirming a 3.40&times; Libreta ESP speedup on a 25-atom hydrogen-bonded dimer (5.214&nbsp;s &rarr; 1.532&nbsp;s, &Delta;Area = 0.00000&nbsp;&Aring;<sup>2</sup>).
    </p>

    <div class="full-span">
      <div class="table-cap"><span class="cap-lbl">Table 2.</span> Cross-Engine Energy Parity and Multi-Gigabyte Organic Photovoltaic Wavefunction Scaling Benchmarks</div>
      <table class="booktabs">
        <thead>
          <tr>
            <th>System (Engine)</th>
            <th>Size / Scale</th>
            <th class="num">&Delta;<em>E</em> vs. Multiwfn (Ha)</th>
            <th class="num">Gap (eV)</th>
            <th class="num">Inspect Latency (Speedup)</th>
          </tr>
        </thead>
        <tbody>
          <tr><td><code>c4h4s</code> (G16 / CalChem <code>5d</code>)</td><td>1.44 MB &middot; 9 at. / 185 bf</td><td class="num">0.00 &times; 10<sup>0</sup></td><td class="num">6.0388</td><td class="num">128.1 ms (&Delta;Gap = 0.0000)</td></tr>
          <tr><td><code>Caffeine</code> (REST)</td><td>1.11 MB &middot; 24 at. / 216 bf</td><td class="num">0.00 &times; 10<sup>0</sup></td><td class="num">5.1321</td><td class="num">116.5 ms (full parse)</td></tr>
          <tr><td><code>DNTT</code> (G16 / CalChem <code>5d</code>)</td><td>14.75 MB &middot; 36 at. / 616 bf</td><td class="num">0.00 &times; 10<sup>0</sup></td><td class="num">3.3064</td><td class="num">143.4 ms (&Delta;Gap = 0.0000)</td></tr>
          <tr><td><code>Y6</code> / <code>BTP-4F</code> (G16)</td><td>251.95 MB &middot; 199 at. / 2,494 bf</td><td class="num">0.00 &times; 10<sup>0</sup></td><td class="num">2.0283</td><td class="num">Fast-path &ge; 64 MB</td></tr>
          <tr><td><code>BTP-4Br</code> (G16)</td><td>272.38 MB &middot; 199 at. / 2,598 bf</td><td class="num">0.00 &times; 10<sup>0</sup></td><td class="num">2.0077</td><td class="num">1,118.0 &rarr; <strong>33.6 ms (33&times;)</strong></td></tr>
          <tr><td><code>NFA-A</code> (G16)</td><td>255.05 MB &middot; 199 at. / 2,510 bf</td><td class="num">0.00 &times; 10<sup>0</sup></td><td class="num">2.0331</td><td class="num">ESP 114k vtx: <strong>19.8 ms</strong></td></tr>
          <tr><td><code>NFA-B</code> (G16)</td><td>332.18 MB &middot; 231 at. / 2,862 bf</td><td class="num">0.00 &times; 10<sup>0</sup></td><td class="num">2.1651</td><td class="num">1,247.8 &rarr; <strong>24.6 ms (51&times;)</strong></td></tr>
          <tr><td><code>p2-D18</code> dimer (G16)</td><td>412.70 MB &middot; 364 atoms</td><td class="num">&minus;13,691.011281<sup>a</sup></td><td class="num">2.3897</td><td class="num">1,544.4 &rarr; <strong>19.9 ms (78&times;)</strong></td></tr>
          <tr><td><code>p4-D18</code> tetramer (G16)</td><td>1.56 GB &middot; 726 atoms</td><td class="num">&minus;27,380.846800<sup>a</sup></td><td class="num">2.3201</td><td class="num">6,315.5 &rarr; <strong>32.1 ms (197&times;)</strong></td></tr>
          <tr><td><code>p4-PM6</code> (<code>wdef2TZVP</code>, G16)</td><td>5.63 GB &middot; 626 atoms</td><td class="num">&minus;24,693.428619<sup>a</sup></td><td class="num">5.6987</td><td class="num">37,218.5 &rarr; <strong>41.3 ms (901&times;)</strong></td></tr>
        </tbody>
      </table>
      <div class="table-note"><sup>a</sup>Total SCF energies (Ha) extracted directly via the 128&nbsp;KB early-exit header stream on multi-hundred-megabyte to 5.63&nbsp;GB oligomers (<code>at.</code> = atoms; <code>bf</code> = basis functions).</div>
    </div>

    <h3>4.2 Cross-Engine Parity and Multi-Gigabyte OPV Scaling</h3>
    <p>
      Organic photovoltaic donor polymers and Y6-class non-fullerene acceptors (NFAs) routinely contain 200&ndash;750 atoms and 2,500+ basis functions, producing formatted checkpoint files between 250&nbsp;MB and 5.6&nbsp;GB that stall conventional desktop visualizers. We benchmarked WaveCraft across multi-engine reference systems generated by Gaussian&nbsp;16, CalChem, REST, and ORCA alongside full-scale NFA monomers (<code>Y6</code>/<code>BTP-4F</code>, <code>BTP-4Br</code>, <code>NFA-A</code>, <code>NFA-B</code>) and conjugated donor oligomers (<code>p2-D18</code>, <code>p4-D18</code>, and <code>p4-PM6</code>; Table&nbsp;2 and Figure&nbsp;2b).
    </p>
    <p>
      Across every cross-checked system&mdash;including linearly dependent <code>5d</code> basis sets in <code>DNTT</code> (616 basis functions)&mdash;WaveCraft reproduces Multiwfn total SCF energies to bit-identical precision (&Delta;<em>E</em> = 0.00 &times; 10<sup>0</sup>&nbsp;Ha) and yields zero HOMO&ndash;LUMO gap discrepancy (&Delta;Gap = 0.0000&nbsp;eV) between Gaussian&nbsp;16 and CalChem wavefunctions. Activating the 128&nbsp;KB early-exit fast path reduces <code>/api/inspect</code> latency on <code>BTP-4Br</code> (272.38&nbsp;MB) from 1,118.0&nbsp;ms to 33.6&nbsp;ms (33&times;), on <code>NFA-B</code> (332.18&nbsp;MB) from 1,247.8&nbsp;ms to 24.6&nbsp;ms (51&times;), on the <code>p4-D18</code> tetramer (1.56&nbsp;GB, 726 atoms) from 6,315.5&nbsp;ms to 32.1&nbsp;ms (197&times;), and on the <code>p4-PM6</code> tetramer (<code>wdef2TZVP</code>, 5.63&nbsp;GB, 626 atoms) from 37,218.5&nbsp;ms to 41.3&nbsp;ms (901&times;). Furthermore, in comparative halogenation studies of asymmetric <code>NFA-A</code> (114,431 surface vertices) and <code>NFA-B</code> (129,510 vertices), the Universal ESP Publication Suite re-bins precomputed <code>Menu 12</code> vertex clouds in 19.8&nbsp;ms and 37.0&nbsp;ms, respectively, resolving subtle electrostatic shifts (<em>V</em><sub><em>s</em>,min</sub> = &minus;32.30 vs. &minus;34.30&nbsp;kcal/mol; <em>V</em><sub><em>s</em>,max</sub> = +26.67 vs. +24.10&nbsp;kcal/mol; MPI = 7.37 vs. 6.95&nbsp;kcal/mol) that govern intermolecular donor&ndash;acceptor packing and charge generation.
    </p>

    <h3>4.3 Methodological Scope and Long-Term Maintenance</h3>
    <p>
      WaveCraft transparently surfaces operational boundaries in the user interface. First, for ultra-fine volumetric cubes exceeding 160<sup>3</sup> voxels, interactive viewport preview defaults to <code>stride = 2</code> to sustain 60&nbsp;fps camera rotation while exposing a one-click <code>1:1</code> full-resolution (<code>stride = 1</code>) override for final mesh export; quantitative ESP descriptors (eq&nbsp;3) always read full-precision Multiwfn <code>Menu 12</code> integrations. Second, experimental periodic parsers (<code>.cif</code> symmetry expansion, VASP <code>DOSCAR</code>/<code>EIGENVAL</code>, and CP2K <code>.pdos</code>) are included for crystal structure inspection, whereas periodic Bloch-wavefunction evaluation is scheduled for future releases alongside continued Multiwfn contract updates.
    </p>

    <h2>5. Data and Software Availability</h2>
    <p>
      WaveCraft (<code>v4.1.5</code>) is open-source software released under the permissive MIT License, allowing unrestricted academic, educational, and commercial use without registration or fee. Source code, cross-platform prebuilt binaries (<code>Windows x64</code>, <code>Linux x64 glibc &le; 2.17</code>, <code>macOS arm64/x64</code>), <code>menu_contracts.json</code> specifications, and the 16-fixture automated scientific validation suite (<code>tests/scientific_validation/</code>) are publicly available without login at <a href="https://github.com/yangdw2024/WaveCraft">https://github.com/yangdw2024/WaveCraft</a> (live documentation portal: <a href="https://yangdw2024.github.io/WaveCraft/">https://yangdw2024.github.io/WaveCraft/</a>; zero-install interactive 3D playground: <a href="https://yangdw2024.github.io/WaveCraft/demo.html">https://yangdw2024.github.io/WaveCraft/demo.html</a>) and permanently archived on Zenodo at <a href="https://doi.org/10.5281/zenodo.25469910">https://doi.org/10.5281/zenodo.25469910</a> (concept record: <a href="https://doi.org/10.5281/zenodo.24931956">https://doi.org/10.5281/zenodo.24931956</a>). Command-line distributions are hosted on PyPI (<a href="https://pypi.org/project/wavecraft-gui/">pypi.org/project/wavecraft-gui</a>), npm (<a href="https://www.npmjs.com/package/@yangdw2024/wavecraft">@yangdw2024/wavecraft</a>), and <code>crates.io</code> (<a href="https://crates.io/crates/wavecraft-qc-core">wavecraft-qc-core</a> and <a href="https://crates.io/crates/wavecraft-app">wavecraft-app</a>), with a CEP-13 <code>conda-forge</code> submission (<code>staged-recipes</code> PR #36418). Multiwfn is independently available from <a href="http://sobereva.com/multiwfn/">http://sobereva.com/multiwfn/</a>.
    </p>

    <h2>Author Information</h2>
    <p>
      <strong>Corresponding Author:</strong> Dewu Yang &mdash; <em>Independent Researcher</em>; ORCID: <a href="https://orcid.org/0009-0006-6247-4924">0009-0006-6247-4924</a>; E-mail: <a href="mailto:yangdw2021@gmail.com">yangdw2021@gmail.com</a>.<br />
      <strong>Notes:</strong> The author declares no competing financial interest.
    </p>

    <h2>Acknowledgments</h2>
    <p>
      The author gratefully acknowledges Prof. Tian Lu (Beijing Kein Research Center for Natural Sciences) for developing and maintaining Multiwfn and for publicly documenting the <code>.mwfn</code> and <code>.bmwfn</code> electronic wavefunction specifications.
    </p>

    <h2>References</h2>
    <ol class="refs">
      <li>Lu, T.; Chen, F. Multiwfn: A Multifunctional Wavefunction Analyzer. <em>J. Comput. Chem.</em> <strong>2012</strong>, <em>33</em> (5), 580&ndash;592. DOI: <a href="https://doi.org/10.1002/jcc.22885">10.1002/jcc.22885</a>.</li>
      <li>Lu, T. A Comprehensive Electron Wavefunction Analysis Toolbox for Chemists, Multiwfn. <em>J. Chem. Phys.</em> <strong>2024</strong>, <em>161</em> (8), 082503. DOI: <a href="https://doi.org/10.1063/5.0216272">10.1063/5.0216272</a>.</li>
      <li>Neese, F. Software Update: The ORCA Program System&mdash;Version 6.0. <em>WIREs Comput. Mol. Sci.</em> <strong>2025</strong>, <em>15</em> (2), e70019. DOI: <a href="https://doi.org/10.1002/wcms.70019">10.1002/wcms.70019</a>.</li>
      <li>Humphrey, W.; Dalke, A.; Schulten, K. VMD: Visual Molecular Dynamics. <em>J. Mol. Graphics</em> <strong>1996</strong>, <em>14</em> (1), 33&ndash;38. DOI: <a href="https://doi.org/10.1016/0263-7855(96)00018-5">10.1016/0263-7855(96)00018-5</a>.</li>
      <li>Hanwell, M. D.; Curtis, D. E.; Lonie, D. C.; Vandermeersch, T.; Zurek, E.; Hutchison, G. R. Avogadro: An Advanced Semantic Chemical Editor, Visualization, and Analysis Platform. <em>J. Cheminf.</em> <strong>2012</strong>, <em>4</em> (1), 17. DOI: <a href="https://doi.org/10.1186/1758-2946-4-17">10.1186/1758-2946-4-17</a>.</li>
      <li>Johnson, E. R.; Keinan, S.; Mori-S&aacute;nchez, P.; Contreras-Garc&iacute;a, J.; Cohen, A. J.; Yang, W. Revealing Noncovalent Interactions. <em>J. Am. Chem. Soc.</em> <strong>2010</strong>, <em>132</em> (18), 6498&ndash;6506. DOI: <a href="https://doi.org/10.1021/ja100936w">10.1021/ja100936w</a>.</li>
      <li>Lu, T.; Chen, Q. Independent Gradient Model Based on Hirshfeld Partition: A New Method for Visual Study of Interactions in Chemical Systems. <em>J. Comput. Chem.</em> <strong>2022</strong>, <em>43</em> (8), 539&ndash;555. DOI: <a href="https://doi.org/10.1002/jcc.26812">10.1002/jcc.26812</a>.</li>
      <li>Nunes-Alves, A.; Amaro, R. E.; Choong, Y. M.; Cournia, Z.; He, X.; Isayev, O.; Kitchin, J. R.; Merz, K. M., Jr. Application Notes in JCIM: A Home for Data, Software, and Web-Based Services in Cheminformatics and Molecular Modeling. <em>J. Chem. Inf. Model.</em> <strong>2026</strong>, <em>66</em> (17), 10447&ndash;10449. DOI: <a href="https://doi.org/10.1021/acs.jcim.6c02729">10.1021/acs.jcim.6c02729</a>.</li>
      <li>Yang, D. WaveCraft: High-Performance Rust and WebGPU Quantum Chemistry Wavefunction Analysis Workbench, Version 4.1.5. <em>Zenodo</em> <strong>2026</strong>. DOI: <a href="https://doi.org/10.5281/zenodo.25469910">10.5281/zenodo.25469910</a> (Concept DOI: <a href="https://doi.org/10.5281/zenodo.24931956">10.5281/zenodo.24931956</a>).</li>
      <li>Schlegel, H. B.; Frisch, M. J. Transformation between Cartesian and Pure Spherical Harmonic Gaussians. <em>Int. J. Quantum Chem.</em> <strong>1995</strong>, <em>54</em> (2), 83&ndash;87. DOI: <a href="https://doi.org/10.1002/qua.560540202">10.1002/qua.560540202</a>.</li>
      <li>Lu, T.; Chen, Q. mwfn: A Strict, Concise and Extensible Format for Electronic Wavefunction Storage and Exchange. <em>ChemRxiv</em> <strong>2021</strong>. DOI: <a href="https://doi.org/10.26434/chemrxiv-2021-lt04f-v6">10.26434/chemrxiv-2021-lt04f-v6</a>.</li>
      <li>Lorensen, W. E.; Cline, H. E. Marching Cubes: A High Resolution 3D Surface Construction Algorithm. In <em>Proceedings of SIGGRAPH '87</em>; ACM: New York, <strong>1987</strong>; pp 163&ndash;169. DOI: <a href="https://doi.org/10.1145/37402.37422">10.1145/37402.37422</a>.</li>
      <li>Lu, T.; Chen, F. Atomic Dipole Moment Corrected Hirshfeld Population Method. <em>J. Theor. Comput. Chem.</em> <strong>2012</strong>, <em>11</em> (1), 163&ndash;183. DOI: <a href="https://doi.org/10.1142/S0219633612500113">10.1142/S0219633612500113</a>.</li>
      <li>Hu, H.; Lu, Z.; Yang, W. Fitting Molecular Electrostatic Potentials from Quantum Mechanical Calculations. <em>J. Chem. Theory Comput.</em> <strong>2007</strong>, <em>3</em> (3), 1004&ndash;1013. DOI: <a href="https://doi.org/10.1021/ct600295n">10.1021/ct600295n</a>.</li>
      <li>Rappe, A. K.; Goddard, W. A., III. Charge Equilibration for Molecular Dynamics Simulations. <em>J. Phys. Chem.</em> <strong>1991</strong>, <em>95</em> (8), 3358&ndash;3363. DOI: <a href="https://doi.org/10.1021/j100161a070">10.1021/j100161a070</a>.</li>
      <li>Wilmer, C. E.; Kim, K. C.; Snurr, R. Q. An Extended Charge Equilibration Method. <em>J. Phys. Chem. Lett.</em> <strong>2012</strong>, <em>3</em> (17), 2506&ndash;2511. DOI: <a href="https://doi.org/10.1021/jz3008485">10.1021/jz3008485</a>.</li>
      <li>Froitzheim, T.; Mueller, M.; Hansen, A.; Grimme, S. Bond Capacity Electronegativity Equilibration for General-Purpose Atomic Charge Calculation. <em>J. Chem. Phys.</em> <strong>2025</strong>, <em>162</em> (21), 214109. DOI: <a href="https://doi.org/10.1063/5.0268596">10.1063/5.0268596</a>.</li>
    </ol>
  </div>
</body>
</html>
"""


def main() -> int:
    browser = find_chromium()
    html = render_html()
    with tempfile.TemporaryDirectory(prefix="wc_chemrxiv_") as tmp:
        html_path = Path(tmp) / "preprint.html"
        html_path.write_text(html, encoding="utf-8")
        cmd = [
            browser,
            "--headless=new",
            "--disable-gpu",
            "--no-pdf-header-footer",
            f"--print-to-pdf={OUT_PDF}",
            html_path.as_uri(),
        ]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
        if res.returncode != 0 or not OUT_PDF.is_file():
            print(res.stderr, file=sys.stderr)
            return 1
    print(f"GENERATED: {OUT_PDF.name} ({OUT_PDF.stat().st_size:,} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
