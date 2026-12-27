"""Deterministic 600 DPI figure builder for the WaveCraft ACS JCIM Application Note.

Reads repository showcase renders from ../docs/assets/ using strictly relative paths
and writes 600 DPI publication PNGs into ./figures/.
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


def crop_3d_viewport(im: Image.Image, box_frac: tuple[float, float, float, float]) -> Image.Image:
    w, h = im.size
    return im.crop((
        int(w * box_frac[0]),
        int(h * box_frac[1]),
        int(w * box_frac[2]),
        int(h * box_frac[3]),
    ))


def build_toc_graphic() -> Path:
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
        fontsize=5.0, fontweight="bold", zorder=3
    )

    im_orb = crop_3d_viewport(load_rgb("wavecraft_orbital_homo.png"), (0.31, 0.22, 0.61, 0.78))
    ax_l = fig.add_axes([0.030, 0.24, 0.245, 0.52])
    ax_l.imshow(im_orb)
    ax_l.set_xticks([])
    ax_l.set_yticks([])
    for sp in ax_l.spines.values():
        sp.set_edgecolor("#94A3B8")
        sp.set_linewidth(0.75)

    bg_ax.text(
        0.50, 0.29, "WebGPU 3D MO\n|Δψ| < 10⁻⁸ a.u.",
        ha="center", va="center", color="#0F172A",
        fontsize=5.2, fontweight="bold", zorder=4
    )

    c_x, c_w = 1.00, 1.25
    boxes = [
        (1.07, "#1E3A8A", "#EFF6FF", "In-Memory Rust GTO Core", ".fchk / .molden / .wfn / .bmwfn"),
        (0.68, "#0F766E", "#F0FDFA", "WGSL 4×4×4 Tiled Compute", "0 .cub Disk I/O · Live Isovalue"),
        (0.29, "#9A3412", "#FFF7ED", "Multiwfn 2026.12.26 Suite", "IRREP · 2e (ii|jj) · 23 Charges"),
    ]
    for y0, edge, fill, line1, line2 in boxes:
        card = patches.FancyBboxPatch(
            (c_x, y0), c_w, 0.29,
            boxstyle="round,pad=0.01,rounding_size=0.04",
            linewidth=0.8, edgecolor=edge, facecolor=fill, zorder=3
        )
        bg_ax.add_patch(card)
        bg_ax.text(c_x + c_w / 2, y0 + 0.19, line1, ha="center", va="center",
                   color=edge, fontsize=4.85, fontweight="bold", zorder=4)
        bg_ax.text(c_x + c_w / 2, y0 + 0.08, line2, ha="center", va="center",
                   color="#334155", fontsize=4.45, zorder=4)

    im_esp = crop_3d_viewport(load_rgb("wavecraft_nci_rdg.png"), (0.28, 0.30, 0.56, 0.86))
    ax_r = fig.add_axes([0.725, 0.24, 0.245, 0.52])
    ax_r.imshow(im_esp)
    ax_r.set_xticks([])
    ax_r.set_yticks([])
    for sp in ax_r.spines.values():
        sp.set_edgecolor("#94A3B8")
        sp.set_linewidth(0.75)

    bg_ax.text(
        2.75, 0.29, "ESP & IGMH Surfaces\n5.63 GB in 41.3 ms",
        ha="center", va="center", color="#0F172A",
        fontsize=5.2, fontweight="bold", zorder=4
    )

    ov = fig.add_axes([0, 0, 1, 1], frameon=False)
    ov.set_xlim(0, 3.25)
    ov.set_ylim(0, 1.75)
    ov.axis("off")
    ov.set_zorder(12)
    arrow_kw = dict(arrowstyle="-|>,head_length=0.22,head_width=0.14", lw=0.95, color="#1D4ED8")
    ov.annotate("", xy=(0.985, 0.86), xytext=(0.905, 0.86), arrowprops=arrow_kw)
    ov.annotate("", xy=(2.345, 0.86), xytext=(2.265, 0.86), arrowprops=arrow_kw)

    bg_ax.text(
        1.625, 0.115,
        "MIT Open Source  ·  Windows / Linux (glibc 2.17) / macOS  ·  PyPI & conda-forge",
        ha="center", va="center", color="#475569", fontsize=4.35, fontweight="bold", zorder=4
    )

    out_path = FIG_DIR / "toc_graphic.png"
    fig.savefig(out_path, dpi=600)
    plt.close(fig)
    return out_path


def build_fig1_workbench() -> Path:
    panels = [
        ("wavecraft_home_light.png", "(a) File Hub & Zero-Copy Wavefunction Inspector"),
        ("wavecraft_orbital_homo.png", "(b) Zero-Disk 3D Frontier Orbital (Benzene HOMO)"),
        ("wavecraft_esp_bwr.png", "(c) Dual-Unit BWR ESP Surface (ρ = 0.001 a.u.)"),
        ("wavecraft_nci_rdg.png", "(d) IGMH Isosurface & sign(λ₂)ρ Scatter Plot"),
    ]
    fig = plt.figure(figsize=(6.50, 3.90), dpi=600, facecolor="#FFFFFF")
    positions = [
        (0.006, 0.515, 0.482, 0.422),
        (0.512, 0.515, 0.482, 0.422),
        (0.006, 0.020, 0.482, 0.422),
        (0.512, 0.020, 0.482, 0.422),
    ]
    for (fname, title), (x0, y0, pw, ph) in zip(panels, positions):
        im = load_rgb(fname)
        ax = fig.add_axes([x0, y0, pw, ph])
        ax.imshow(im)
        ax.set_xticks([])
        ax.set_yticks([])
        for sp in ax.spines.values():
            sp.set_edgecolor("#CBD5E1")
            sp.set_linewidth(0.8)
        ax.set_title(title, loc="left", fontsize=7.2, fontweight="bold", color="#0F172A", pad=4.0)

    out_path = FIG_DIR / "fig1_workbench.png"
    fig.savefig(out_path, dpi=600)
    plt.close(fig)
    return out_path


def build_fig2_benchmarks() -> Path:
    fig = plt.figure(figsize=(6.50, 2.60), dpi=600, facecolor="#FFFFFF")
    fig.text(0.012, 0.925, "(a) Zero-Disk GTO Numerical Parity",
             fontsize=8.6, fontweight="bold", color="#0F172A", va="center")
    fig.text(0.512, 0.925, "(b) Large OPV Wavefunction Scaling",
             fontsize=8.6, fontweight="bold", color="#0F172A", va="center")

    ax1 = fig.add_axes([0.215, 0.20, 0.265, 0.64])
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
    bars_a = ax1.barh(y_a, errs_a, height=0.58, color="#1D4ED8", edgecolor="#1E3A8A", linewidth=0.6)
    ax1.axvline(1.0e-8, color="#DC2626", linestyle="--", linewidth=1.0)
    ax1.text(1.12e-8, 0.25, "10⁻⁸ a.u.\ngate", color="#DC2626", fontsize=6.6, fontweight="bold", va="bottom")
    ax1.set_xscale("log")
    ax1.set_xlim(8e-11, 6.0e-8)
    ax1.set_yticks(y_a)
    ax1.set_yticklabels(systems_a, fontsize=7.1, fontweight="bold", color="#0F172A")
    ax1.tick_params(axis="x", labelsize=7.0)
    ax1.set_xlabel("Pointwise |Δψ(r)| vs. Multiwfn (a.u.)", fontsize=7.6, fontweight="bold", color="#0F172A")
    ax1.spines["top"].set_visible(False)
    ax1.spines["right"].set_visible(False)
    ax1.grid(axis="x", linestyle=":", alpha=0.45, color="#94A3B8")
    for bar, val in zip(bars_a, errs_a):
        ax1.text(val * 1.14, bar.get_y() + bar.get_height() / 2, f"{val:.2e}",
                 va="center", ha="left", fontsize=6.1, color="#1E293B", fontweight="bold")

    ax2 = fig.add_axes([0.680, 0.20, 0.300, 0.64])
    systems_b = [
        "BTP-4Br (272 MB)",
        "HDO-4Cl (332 MB)",
        "p2-D18 (413 MB)",
        "p4-D18 (1.56 GB)",
        "p4-PM6 (5.63 GB)",
    ]
    t_full = np.array([1118.0, 1247.8, 1544.4, 6315.5, 37218.5])
    t_fast = np.array([33.6, 24.6, 19.9, 32.1, 41.3])
    speedups = ["33×", "51×", "78×", "197×", "901×"]
    y_b = np.arange(len(systems_b))
    h = 0.34
    ax2.barh(y_b + h / 2, t_full, height=h, color="#94A3B8", edgecolor="#64748B", linewidth=0.5, label="Full File Parse")
    bars_fast = ax2.barh(y_b - h / 2, t_fast, height=h, color="#0F766E", edgecolor="#115E59", linewidth=0.6, label="128 KB Early-Exit")
    ax2.set_xscale("log")
    ax2.set_xlim(8.0, 1.5e5)
    ax2.set_yticks(y_b)
    ax2.set_yticklabels(systems_b, fontsize=7.1, fontweight="bold", color="#0F172A")
    ax2.tick_params(axis="x", labelsize=7.0)
    ax2.set_xlabel("Inspection Latency (ms, log scale)", fontsize=7.6, fontweight="bold", color="#0F172A")
    ax2.spines["top"].set_visible(False)
    ax2.spines["right"].set_visible(False)
    ax2.grid(axis="x", linestyle=":", alpha=0.45, color="#94A3B8")
    ax2.legend(loc="lower center", bbox_to_anchor=(0.48, 0.99), ncol=2, frameon=False,
               fontsize=6.5, handlelength=1.2, columnspacing=1.0)
    for bar, tf, sp_txt in zip(bars_fast, t_fast, speedups):
        ax2.text(tf * 1.15, bar.get_y() + bar.get_height() / 2, f"{tf:.1f} ms ({sp_txt})",
                 va="center", ha="left", fontsize=6.1, color="#0F766E", fontweight="bold")

    out_path = FIG_DIR / "fig2_benchmarks.png"
    fig.savefig(out_path, dpi=600)
    plt.close(fig)
    return out_path


if __name__ == "__main__":
    for fn in (build_toc_graphic, build_fig1_workbench, build_fig2_benchmarks):
        p = fn()
        print("GENERATED:", p.name, Image.open(p).size)
