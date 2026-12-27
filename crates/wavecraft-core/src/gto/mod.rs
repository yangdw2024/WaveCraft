mod eval;
mod harmonics;
mod parser;
mod parser_wfn_wfx;

#[cfg(test)]
mod tests;

pub use eval::{evaluate_mo_cube_cpu, evaluate_mo_point_bohr};
pub use parser::extract_zero_disk_mo_payload;

use serde::{Deserialize, Serialize};

use crate::cube::BOHR_TO_ANGSTROM;

/// Single pre-normalized, pre-contracted Cartesian Gaussian primitive term for one MO:
/// `\psi(r_bohr) = \sum_p coeff * (x - cx)^lx * (y - cy)^ly * (z - cz)^lz * exp(-alpha * |r - c|^2)`.
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct GtoPrimitiveTerm {
    pub center_bohr: [f32; 3],
    pub alpha: f32,
    pub lx: u8,
    pub ly: u8,
    pub lz: u8,
    pub coeff: f32,
}

/// Complete zero-disk MO evaluation payload ready for WebGPU WGSL compute shader
/// or off-main-thread Web Worker / Rayon CPU grid evaluation without spawning Multiwfn
/// or writing intermediate `.cub` files to disk.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ZeroDiskMoBasisPayload {
    pub orbital_index: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub orbital_label: Option<String>,
    pub energy_hartree: f64,
    pub energy_ev: f64,
    pub occupancy: f64,
    pub spin_type: String,
    pub source_format: String,
    pub num_atoms: usize,
    pub num_primitives: usize,
    pub grid_quality: String,
    pub grid_dims: [usize; 3],
    pub origin_bohr: [f64; 3],
    pub step_bohr: [f64; 3],
    pub origin_angstrom: [f64; 3],
    pub step_angstrom: [f64; 3],
    pub bounds_angstrom: [[f64; 2]; 3],
    pub primitives: Vec<GtoPrimitiveTerm>,
}

/// Compute an adaptive, aspect-ratio-preserving 3D grid bounding box in Bohr around atomic centers.
pub fn compute_mo_grid_box(
    coords_bohr: &[[f64; 3]],
    grid_quality: &str,
) -> ([usize; 3], [f64; 3], [f64; 3]) {
    let target_max_dim: usize = match grid_quality.trim().to_ascii_lowercase().as_str() {
        "fine" | "high" => 96,
        "medium" | "med" => 72,
        _ => 52,
    };
    let pad_bohr = 4.5_f64;

    let (mut min_b, mut max_b) = if let Some(&first) = coords_bohr.first() {
        (first, first)
    } else {
        ([-2.0, -2.0, -2.0], [2.0, 2.0, 2.0])
    };
    for c in coords_bohr.iter().skip(1) {
        for axis in 0..3 {
            if c[axis] < min_b[axis] {
                min_b[axis] = c[axis];
            }
            if c[axis] > max_b[axis] {
                max_b[axis] = c[axis];
            }
        }
    }
    let spans = [
        (max_b[0] - min_b[0] + 2.0 * pad_bohr).max(6.0),
        (max_b[1] - min_b[1] + 2.0 * pad_bohr).max(6.0),
        (max_b[2] - min_b[2] + 2.0 * pad_bohr).max(6.0),
    ];
    let max_span = spans[0].max(spans[1]).max(spans[2]);
    let base_step = max_span / ((target_max_dim.saturating_sub(1)).max(24) as f64);

    let mut dims = [0usize; 3];
    let mut origin_bohr = [0.0f64; 3];
    let mut step_bohr = [0.0f64; 3];
    for axis in 0..3 {
        let n = ((spans[axis] / base_step).round() as usize).clamp(24, 128);
        dims[axis] = n;
        let actual_span = ((n - 1) as f64) * base_step;
        let center = 0.5 * (min_b[axis] + max_b[axis]);
        origin_bohr[axis] = center - 0.5 * actual_span;
        step_bohr[axis] = base_step;
    }
    (dims, origin_bohr, step_bohr)
}

pub(crate) fn bounds_angstrom_from_bohr(
    dims: [usize; 3],
    origin_bohr: [f64; 3],
    step_bohr: [f64; 3],
) -> (
    [f64; 3],
    [f64; 3],
    [[f64; 2]; 3],
) {
    let origin_ang = [
        origin_bohr[0] * BOHR_TO_ANGSTROM,
        origin_bohr[1] * BOHR_TO_ANGSTROM,
        origin_bohr[2] * BOHR_TO_ANGSTROM,
    ];
    let step_ang = [
        step_bohr[0] * BOHR_TO_ANGSTROM,
        step_bohr[1] * BOHR_TO_ANGSTROM,
        step_bohr[2] * BOHR_TO_ANGSTROM,
    ];
    let bounds = [
        [
            origin_ang[0],
            origin_ang[0] + ((dims[0].saturating_sub(1)) as f64) * step_ang[0],
        ],
        [
            origin_ang[1],
            origin_ang[1] + ((dims[1].saturating_sub(1)) as f64) * step_ang[1],
        ],
        [
            origin_ang[2],
            origin_ang[2] + ((dims[2].saturating_sub(1)) as f64) * step_ang[2],
        ],
    ];
    (origin_ang, step_ang, bounds)
}
