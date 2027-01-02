use rayon::prelude::*;

use crate::cube::{CubeAtom, CubeData};
use crate::parser::Atom3D;

use super::{GtoPrimitiveTerm, ZeroDiskMoBasisPayload};

const EXP_CUTOFF_ARG: f64 = 26.0; // exp(-26) ≈ 5.1e-12

#[inline]
fn pow_small_int(base: f64, exp: u8) -> f64 {
    match exp {
        0 => 1.0,
        1 => base,
        2 => base * base,
        3 => base * base * base,
        4 => {
            let b2 = base * base;
            b2 * b2
        }
        _ => base.powi(exp as i32),
    }
}

/// Evaluate `\psi(point_bohr)` analytically from a pre-normalized Cartesian GTO primitive list.
pub fn evaluate_mo_point_bohr(primitives: &[GtoPrimitiveTerm], point_bohr: [f64; 3]) -> f64 {
    let [px, py, pz] = point_bohr;
    let mut sum = 0.0f64;
    for p in primitives {
        let dx = px - (p.center_bohr[0] as f64);
        let dy = py - (p.center_bohr[1] as f64);
        let dz = pz - (p.center_bohr[2] as f64);
        let r2 = dx * dx + dy * dy + dz * dz;
        let alpha = p.alpha as f64;
        let arg = alpha * r2;
        if arg > EXP_CUTOFF_ARG {
            continue;
        }
        let ang = pow_small_int(dx, p.lx) * pow_small_int(dy, p.ly) * pow_small_int(dz, p.lz);
        sum += (p.coeff as f64) * ang * (-arg).exp();
    }
    sum
}

/// Evaluate an entire 3D molecular orbital grid on multi-core CPU (`rayon`) with zero disk I/O,
/// returning a standard `CubeData` compatible with Marching Cubes and 2D slice extraction.
pub fn evaluate_mo_cube_cpu(payload: &ZeroDiskMoBasisPayload, atoms: &[Atom3D]) -> CubeData {
    let [nx, ny, nz] = payload.grid_dims;
    let slice_stride = ny * nz;
    let total_voxels = nx * slice_stride;
    let ox = payload.origin_bohr[0];
    let oy = payload.origin_bohr[1];
    let oz = payload.origin_bohr[2];
    let sx = payload.step_bohr[0];
    let sy = payload.step_bohr[1];
    let sz = payload.step_bohr[2];
    let prims = &payload.primitives;

    let mut values = vec![0.0f64; total_voxels];
    values
        .par_chunks_mut(slice_stride.max(1))
        .enumerate()
        .for_each(|(ix, x_plane)| {
            let x = ox + (ix as f64) * sx;
            for iy in 0..ny {
                let y = oy + (iy as f64) * sy;
                let row_off = iy * nz;
                for iz in 0..nz {
                    let z = oz + (iz as f64) * sz;
                    x_plane[row_off + iz] = evaluate_mo_point_bohr(prims, [x, y, z]);
                }
            }
        });

    let mut min_val = f64::INFINITY;
    let mut max_val = f64::NEG_INFINITY;
    for &vf in &values {
        if vf < min_val {
            min_val = vf;
        }
        if vf > max_val {
            max_val = vf;
        }
    }
    if !min_val.is_finite() {
        min_val = 0.0;
        max_val = 0.0;
    }

    let cube_atoms: Vec<CubeAtom> = atoms
        .iter()
        .map(|a| CubeAtom {
            index: a.index,
            atomic_number: a.atomic_number,
            symbol: a.symbol.clone(),
            charge: a.atomic_number as f64,
            x: a.x,
            y: a.y,
            z: a.z,
        })
        .collect();

    let [dsx, dsy, dsz] = payload.step_angstrom;
    CubeData {
        title: format!(
            "WaveCraft Zero-Disk MO #{} ({})",
            payload.orbital_index,
            payload
                .orbital_label
                .as_deref()
                .unwrap_or(&payload.spin_type)
        ),
        comment: format!(
            "Evaluated directly from {} GTO basis ({} primitives)",
            payload.source_format, payload.num_primitives
        ),
        dims: payload.grid_dims,
        origin: payload.origin_angstrom,
        axes: [[dsx, 0.0, 0.0], [0.0, dsy, 0.0], [0.0, 0.0, dsz]],
        atoms: cube_atoms,
        values,
        min_value: min_val,
        max_value: max_val,
    }
}
