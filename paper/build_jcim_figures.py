"""Deterministic 600 DPI figure builder for the WaveCraft ChemRxiv Preprint & ACS JCIM Application Note.

Reads repository showcase renders from ../docs/assets/ using strictly relative paths,
applies clean viewport framing (zero local drive paths, zero truncated UI chrome),
and writes 600 DPI publication PNGs into ./figures/ following ecofig.style.v1 (Okabe-Ito).
"""
from pathlib import Path
import numpy as np
from PIL import Image
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.patches as patches

HERE = Path(__file__).resolve().parent
ASSETS = HERE.parent / "docs" / "assets"
FIG_DIR = HERE / "figures"
FIG_DIR.mkdir(parents=True, exist_ok=True)

plt.rcParams["font.sans-serif"] = ["DejaVu Sans", "Arial", "Liberation Sans"]
plt.rcParams["axes.unicode_minus"] = False


def load_rgb(name: str) -> Image.Image:
    return Image.open(ASSETS / name).convert("RGB")


def crop_frac(im: Image.Image, box_frac: tuple[float, float, float, float]) -> Image.Image:
    w, h = im.size
    return im.crop((
        int(w * box_frac[0]),
        int(h * box_frac[1]),
        int(w * box_frac[2]),
        int(h * box_frac[3]),
    ))


def build_toc_graphic() -> Path:
    """Exact ACS 3.25 x 1.75 in @ 600 DPI (1950 x 1050 px) clean TOC graphic."""
    fig = plt.figure(figsize=(3.25, 1.75), dpi=600, facecolor="#FFFFFF")
    bg_ax = fig.add_axes([0, 0, 1, 1], frameon=False)
    bg_ax.set_xlim(0, 3.25)
    bg_ax.set_ylim(0, 1.75)
    bg_ax.axis("off")

    outer = patches.FancyBboxPatch(
        (0.03, 0.04), 3.19, 1.67,
        boxstyle="round,pad=0.015,rounding_size=0.05",
        linewidth=0.85, edgecolor="#CBD5E1", facecolor="#F8FAFC", zorder=1
    )
    bg_ax.add_patch(outer)

    banner = patches.FancyBboxPatch(
        (0.08, 1.44), 3.09, 0.22,
        boxstyle="round,pad=0.01,rounding_size=0.04",
        linewidth=0, facecolor="#0F172A", zorder=2
    )
    bg_ax.add_patch(banner)
    bg_ax.text(
        1.625, 1.55,
        "WaveCraft v4.1.5  ·  Zero-Disk WebGPU + Rust Multiwfn Workbench",
        ha="center", va="center", color="#FFFFFF",
        fontsize=4.95, fontweight="bold", zorder=3
    )

    # Pure 3D molecule-only crops (zero cut-off toolbar chrome or CJK controls)
    im_orb = crop_frac(load_rgb("wavecraft_orbital_homo.png"), (0.285, 0.305, 0.560, 0.650))
    ax_l = fig.add_axes([0.030, 0.255, 0.248, 0.515])
    ax_l.imshow(im_orb)
    ax_l.set_xticks([])
    ax_l.set_yticks([])
    for sp in ax_l.spines.values():
        sp.set_edgecolor("#94A3B8")
        sp.set_linewidth(0.75)

    bg_ax.text(
        0.50, 0.285, "WebGPU 3D MO\n|Δψ| < 10⁻⁸ a.u.",
        ha="center", va="center", color="#0F172A",
        fontsize=5.0, fontweight="bold", zorder=4
    )

    c_x, c_w = 1.00, 1.25
    boxes = [
        (1.07, "#0072B2", "#EFF6FF", "In-Memory Rust GTO Core", ".fchk / .molden / .wfn / .bmwfn"),
        (0.68, "#009E73", "#ECFDF5", "WGSL 4×4×4 Tiled Compute", "0 .cub Disk I/O · Live Isovalue"),
        (0.29, "#D55E00", "#FFF7ED", "Multiwfn 2026.12.26 Suite", "IRREP · 2e (ii|jj) · 23 Charges"),
    ]
    for y0, edge, fill, line1, line2 in boxes:
        card = patches.FancyBboxPatch(
            (c_x, y0), c_w, 0.29,
            boxstyle="round,pad=0.01,rounding_size=0.04",
            linewidth=0.85, edgecolor=edge, facecolor=fill, zorder=3
        )
        bg_ax.add_patch(card)
        bg_ax.text(c_x + c_w / 2, y0 + 0.19, line1, ha="center", va="center",
                   color=edge, fontsize=4.8, fontweight="bold", zorder=4)
        bg_ax.text(c_x + c_w / 2, y0 + 0.08, line2, ha="center", va="center",
                   color="#334155", fontsize=4.35, zorder=4)

    im_esp = crop_frac(load_rgb("wavecraft_esp_bwr.png"), (0.675, 0.510, 0.855, 0.765))
    ax_r = fig.add_axes([0.722, 0.255, 0.248, 0.515])
    ax_r.imshow(im_esp)
    ax_r.set_xticks([])
    ax_r.set_yticks([])
    for sp in ax_r.spines.values():
        sp.set_edgecolor("#94A3B8")
        sp.set_linewidth(0.75)

    bg_ax.text(
        2.75, 0.285, "ESP & IGMH Surfaces\n5.63 GB in 41.3 ms",
        ha="center", va="center", color="#0F172A",
        fontsize=5.0, fontweight="bold", zorder=4
    )

    ov = fig.add_axes([0, 0, 1, 1], frameon=False)
    ov.set_xlim(0, 3.25)
    ov.set_ylim(0, 1.75)
    ov.axis("off")
    ov.set_zorder(12)
    arrow_kw = dict(arrowstyle="-|>,head_length=0.22,head_width=0.14", lw=0.95, color="#0072B2")
    ov.annotate("", xy=(0.985, 0.87), xytext=(0.905, 0.87), arrowprops=arrow_kw)
    ov.annotate("", xy=(2.340, 0.87), xytext=(2.260, 0.87), arrowprops=arrow_kw)

    bg_ax.text(
        1.625, 0.115,
        "MIT Open Source  ·  Win / Linux (glibc 2.17) / macOS  ·  PyPI · npm · crates.io",
        ha="center", va="center", color="#475569", fontsize=4.15, fontweight="bold", zorder=4
    )

    out_path = FIG_DIR / "toc_graphic.png"
    fig.savefig(out_path, dpi=600)
    plt.close(fig)
    return out_path


def build_fig1_workbench() -> Path:
    """Clean 4-panel 600 DPI workbench showcase (6.50 x 3.90 in, zero local drive paths)."""
    # Crop sidebar & legacy header chrome with uniform aspect ratios across all 4 panels
    panels = [
        ("wavecraft_orbital_homo.png", (0.128, 0.085, 0.988, 0.945), "(a) Zero-Disk 3D Frontier Orbital (Benzene HOMO)"),
        ("wavecraft_esp_bwr.png", (0.128, 0.145, 0.988, 0.960), "(b) Dual-Unit BWR ESP Surface & 2D Contour (H₂O)"),
        ("wavecraft_nci_rdg.png", (0.128, 0.145, 0.988, 0.960), "(c) IGMH 3D Isosurface & sign(λ₂)ρ Scatter (C₂H₄···HF)"),
        ("wavecraft_multimol_homo_lumo.png", (0.128, 0.085, 0.988, 0.945), "(d) Multi-Molecule HOMO/LUMO Energy Diagram"),
    ]
    fig = plt.figure(figsize=(6.50, 3.95), dpi=600, facecolor="#FFFFFF")
    positions = [
        (0.008, 0.515, 0.480, 0.420),
        (0.512, 0.515, 0.480, 0.420),
        (0.008, 0.020, 0.480, 0.420),
        (0.512, 0.020, 0.480, 0.420),
    ]
    for (fname, box, title), (x0, y0, pw, ph) in zip(panels, positions):
        im = crop_frac(load_rgb(fname), box)
        ax = fig.add_axes([x0, y0, pw, ph])
        ax.imshow(im)
        ax.set_xticks([])
        ax.set_yticks([])
        for sp in ax.spines.values():
            sp.set_edgecolor("#CBD5E1")
            sp.set_linewidth(0.8)
        ax.set_title(title, loc="left", fontsize=7.0, fontweight="bold", color="#0F172A", pad=4.0)

    out_path = FIG_DIR / "fig1_workbench.png"
    fig.savefig(out_path, dpi=600)
    plt.close(fig)
    return out_path


def build_fig2_benchmarks() -> Path:
    """600 DPI Okabe-Ito accuracy & OPV scaling figure (6.50 x 2.75 in, zero overlap)."""
    fig = plt.figure(figsize=(6.50, 2.75), dpi=600, facecolor="#FFFFFF")
    fig.text(0.012, 0.940, "(a) Zero-Disk GTO Numerical Parity",
             fontsize=8.4, fontweight="bold", color="#0F172A", va="center")
    fig.text(0.512, 0.940, "(b) Large OPV Wavefunction Scaling",
             fontsize=8.4, fontweight="bold", color="#0F172A", va="center")

    ax1 = fig.add_axes([0.218, 0.19, 0.268, 0.64])
    systems_a = [
        "Cl (ECP .wfx)",
        "Benzene (.wfn)",
        "HNO₂ (FOD .molden)",
        "Benzene (RHF .fch)",
        "CH₃Cl (SP .fch)",
        "CO (ORCA 5D)",
        "Au (UHF 5D/7F)",
    ]
    errs_a = np.array([1.89e-10, 4.71e-10, 6.01e-10, 4.39e-9, 6.01e-9, 7.58e-9, 8.77e-9])
    y_a = np.arange(len(systems_a))
    bars_a = ax1.barh(y_a, errs_a, height=0.58, color="#0072B2", edgecolor="#0B3B60", linewidth=0.6)
    ax1.axvline(1.0e-8, color="#D55E00", linestyle="--", linewidth=1.1, zorder=4)
    ax1.text(1.22e-8, 0.10, "10⁻⁸ a.u.\nparity gate", color="#D55E00", fontsize=6.4, fontweight="bold", va="bottom")
    ax1.set_xscale("log")
    ax1.set_xlim(8e-11, 1.35e-7)
    ax1.set_yticks(y_a)
    ax1.set_yticklabels(systems_a, fontsize=6.9, fontweight="bold", color="#0F172A")
    ax1.tick_params(axis="x", labelsize=6.8, width=0.9)
    ax1.tick_params(axis="y", width=0.9)
    ax1.set_xlabel("Pointwise |Δψ(r)| vs. Multiwfn (a.u.)", fontsize=7.4, fontweight="bold", color="#0F172A")
    ax1.spines["top"].set_visible(False)
    ax1.spines["right"].set_visible(False)
    ax1.spines["left"].set_linewidth(0.95)
    ax1.spines["bottom"].set_linewidth(0.95)
    ax1.grid(axis="x", linestyle=":", alpha=0.45, color="#94A3B8")
    for bar, val in zip(bars_a, errs_a):
        # Place labels cleanly to the right with white halo so vertical dashed line never obscures text
        ax1.text(
            val * 1.18, bar.get_y() + bar.get_height() / 2, f"{val:.2e}",
            va="center", ha="left", fontsize=6.0, color="#0F172A", fontweight="bold",
            bbox=dict(facecolor="#FFFFFF", edgecolor="none", pad=0.6, alpha=0.88),
            zorder=5
        )

    ax2 = fig.add_axes([0.678, 0.19, 0.305, 0.60])
    systems_b = [
        "BTP-4Br (272 MB)",
        "NFA-B (332 MB)",
        "p2-D18 (413 MB)",
        "p4-D18 (1.56 GB)",
        "p4-PM6 (5.63 GB)",
    ]
    t_full = np.array([1118.0, 1247.8, 1544.4, 6315.5, 37218.5])
    t_fast = np.array([33.6, 24.6, 19.9, 32.1, 41.3])
    speedups = ["33×", "51×", "78×", "197×", "901×"]
    y_b = np.arange(len(systems_b))
    h = 0.35
    ax2.barh(y_b + h / 2, t_full, height=h, color="#94A3B8", edgecolor="#64748B", linewidth=0.5, label="Full File Parse")
    bars_fast = ax2.barh(y_b - h / 2, t_fast, height=h, color="#009E73", edgecolor="#065F46", linewidth=0.6, label="128 KB Early-Exit")
    ax2.set_xscale("log")
    ax2.set_xlim(8.0, 1.8e5)
    ax2.set_yticks(y_b)
    ax2.set_yticklabels(systems_b, fontsize=6.9, fontweight="bold", color="#0F172A")
    ax2.tick_params(axis="x", labelsize=6.8, width=0.9)
    ax2.tick_params(axis="y", width=0.9)
    ax2.set_xlabel("Inspection Latency (ms, log scale)", fontsize=7.4, fontweight="bold", color="#0F172A")
    ax2.spines["top"].set_visible(False)
    ax2.spines["right"].set_visible(False)
    ax2.spines["left"].set_linewidth(0.95)
    ax2.spines["bottom"].set_linewidth(0.95)
    ax2.grid(axis="x", linestyle=":", alpha=0.45, color="#94A3B8")
    ax2.legend(loc="lower center", bbox_to_anchor=(0.48, 1.02), ncol=2, frameon=False,
               fontsize=6.5, handlelength=1.2, columnspacing=1.0)
    for bar, tf, sp_txt in zip(bars_fast, t_fast, speedups):
        ax2.text(tf * 1.18, bar.get_y() + bar.get_height() / 2, f"{tf:.1f} ms ({sp_txt})",
                 va="center", ha="left", fontsize=6.0, color="#007A59", fontweight="bold")

    out_path = FIG_DIR / "fig2_benchmarks.png"
    fig.savefig(out_path, dpi=600)
    plt.close(fig)
    return out_path


if __name__ == "__main__":
    for fn in (build_toc_graphic, build_fig1_workbench, build_fig2_benchmarks):
        p = fn()
        print("GENERATED:", p.name, Image.open(p).size)
