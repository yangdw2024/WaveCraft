use super::colormap::invert_3x3_cols;
use super::{CubeData, ProjectedAtom2D, Slice2DData};

impl CubeData {
    pub fn extract_slice(&self, plane: &str, index: Option<usize>) -> Slice2DData {
        let [nx, ny, nz] = self.dims;
        let p0 = self.voxel_pos(0.0, 0.0, 0.0);
        let p_max = self.voxel_pos(
            (nx.saturating_sub(1)) as f64,
            (ny.saturating_sub(1)) as f64,
            (nz.saturating_sub(1)) as f64,
        );

        let plane_lower = plane.to_lowercase();
        let (width, height, max_idx, slice_idx, slice_coord, extent, u_label, v_label, values) =
            match plane_lower.as_str() {
                "xz" => {
                    let max_i = ny.saturating_sub(1);
                    let iy = index.unwrap_or(ny / 2).min(max_i);
                    let mut vals = Vec::with_capacity(nx * nz);
                    for iz in 0..nz {
                        for ix in 0..nx {
                            vals.push(self.get(ix, iy, iz) as f32);
                        }
                    }
                    let coord = self.voxel_pos(0.0, iy as f64, 0.0)[1];
                    (
                        nx,
                        nz,
                        max_i,
                        iy,
                        coord,
                        [p0[0], p_max[0], p0[2], p_max[2]],
                        "X (Å)".to_string(),
                        "Z (Å)".to_string(),
                        vals,
                    )
                }
                "yz" => {
                    let max_i = nx.saturating_sub(1);
                    let ix = index.unwrap_or(nx / 2).min(max_i);
                    let mut vals = Vec::with_capacity(ny * nz);
                    for iz in 0..nz {
                        for iy in 0..ny {
                            vals.push(self.get(ix, iy, iz) as f32);
                        }
                    }
                    let coord = self.voxel_pos(ix as f64, 0.0, 0.0)[0];
                    (
                        ny,
                        nz,
                        max_i,
                        ix,
                        coord,
                        [p0[1], p_max[1], p0[2], p_max[2]],
                        "Y (Å)".to_string(),
                        "Z (Å)".to_string(),
                        vals,
                    )
                }
                _ => {
                    let max_i = nz.saturating_sub(1);
                    let iz = index.unwrap_or(nz / 2).min(max_i);
                    let mut vals = Vec::with_capacity(nx * ny);
                    for iy in 0..ny {
                        for ix in 0..nx {
                            vals.push(self.get(ix, iy, iz) as f32);
                        }
                    }
                    let coord = self.voxel_pos(0.0, 0.0, iz as f64)[2];
                    (
                        nx,
                        ny,
                        max_i,
                        iz,
                        coord,
                        [p0[0], p_max[0], p0[1], p_max[1]],
                        "X (Å)".to_string(),
                        "Y (Å)".to_string(),
                        vals,
                    )
                }
            };

        let mut slice_min = f64::INFINITY;
        let mut slice_max = f64::NEG_INFINITY;
        for &v in &values {
            let vf = v as f64;
            if vf < slice_min {
                slice_min = vf;
            }
            if vf > slice_max {
                slice_max = vf;
            }
        }
        if !slice_min.is_finite() {
            slice_min = 0.0;
            slice_max = 0.0;
        }

        let projected_atoms = self
            .atoms
            .iter()
            .map(|a| {
                let (u, v, dist) = match plane_lower.as_str() {
                    "xz" => (a.x, a.z, (a.y - slice_coord).abs()),
                    "yz" => (a.y, a.z, (a.x - slice_coord).abs()),
                    _ => (a.x, a.y, (a.z - slice_coord).abs()),
                };
                ProjectedAtom2D {
                    index: a.index,
                    symbol: a.symbol.clone(),
                    u,
                    v,
                    dist_to_plane: dist,
                }
            })
            .collect();

        Slice2DData {
            plane: if plane_lower == "xz" || plane_lower == "yz" {
                plane_lower
            } else {
                "xy".to_string()
            },
            slice_index: slice_idx,
            max_index: max_idx,
            slice_coord_angstrom: slice_coord,
            width,
            height,
            extent,
            u_label,
            v_label,
            values,
            slice_min,
            slice_max,
            global_min: self.min_value,
            global_max: self.max_value,
            projected_atoms,
        }
    }

    /// Trilinear interpolation supporting arbitrary orthogonal and non-orthogonal 3x3 lattice vectors.
    pub fn sample_at(&self, x: f64, y: f64, z: f64) -> f64 {
        self.sample_at_with_inv(x, y, z, invert_3x3_cols(&self.axes).as_ref())
    }

    pub(super) fn sample_at_with_inv(
        &self,
        x: f64,
        y: f64,
        z: f64,
        inv: Option<&[[f64; 3]; 3]>,
    ) -> f64 {
        let dx = x - self.origin[0];
        let dy = y - self.origin[1];
        let dz = z - self.origin[2];

        let Some(inv) = inv else {
            return 0.0;
        };

        let gx_raw = inv[0][0] * dx + inv[0][1] * dy + inv[0][2] * dz;
        let gy_raw = inv[1][0] * dx + inv[1][1] * dy + inv[1][2] * dz;
        let gz_raw = inv[2][0] * dx + inv[2][1] * dy + inv[2][2] * dz;

        let gx = gx_raw.clamp(0.0, (self.dims[0].saturating_sub(1)) as f64);
        let gy = gy_raw.clamp(0.0, (self.dims[1].saturating_sub(1)) as f64);
        let gz = gz_raw.clamp(0.0, (self.dims[2].saturating_sub(1)) as f64);

        let x0 = (gx.floor() as usize).min(self.dims[0] - 1);
        let x1 = (x0 + 1).min(self.dims[0] - 1);
        let fx = gx - x0 as f64;

        let y0 = (gy.floor() as usize).min(self.dims[1] - 1);
        let y1 = (y0 + 1).min(self.dims[1] - 1);
        let fy = gy - y0 as f64;

        let z0 = (gz.floor() as usize).min(self.dims[2] - 1);
        let z1 = (z0 + 1).min(self.dims[2] - 1);
        let fz = gz - z0 as f64;

        let c000 = self.get(x0, y0, z0);
        let c100 = self.get(x1, y0, z0);
        let c010 = self.get(x0, y1, z0);
        let c110 = self.get(x1, y1, z0);
        let c001 = self.get(x0, y0, z1);
        let c101 = self.get(x1, y0, z1);
        let c011 = self.get(x0, y1, z1);
        let c111 = self.get(x1, y1, z1);

        let c00 = c000 * (1.0 - fx) + c100 * fx;
        let c10 = c010 * (1.0 - fx) + c110 * fx;
        let c01 = c001 * (1.0 - fx) + c101 * fx;
        let c11 = c011 * (1.0 - fx) + c111 * fx;

        let c0 = c00 * (1.0 - fy) + c10 * fy;
        let c1 = c01 * (1.0 - fy) + c11 * fy;

        c0 * (1.0 - fz) + c1 * fz
    }
}
