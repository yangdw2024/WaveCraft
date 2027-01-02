use super::colormap::invert_3x3_cols;
use super::colormap::{bgr_color_map_range, bwr_color_map_range, three_stop_color_map};
use super::tables::{EDGE_TABLE, TRI_TABLE};
use super::{CubeData, DualIsosurfaceResult, IsosurfaceMesh};
use rayon::prelude::*;

#[derive(Default, Clone, Copy)]
struct MarchingCubesColoring<'a> {
    color_cube: Option<&'a CubeData>,
    color_mode: Option<&'a str>,
    color_range: Option<[f64; 2]>,
    custom_stops: Option<[[f32; 3]; 3]>,
}

impl CubeData {
    pub fn extract_dual_isosurface(&self, isovalue: f64) -> DualIsosurfaceResult {
        self.extract_dual_isosurface_with_options(isovalue, false)
    }

    pub fn extract_dual_isosurface_with_options(
        &self,
        isovalue: f64,
        full_res: bool,
    ) -> DualIsosurfaceResult {
        self.extract_mapped_isosurface_with_options(isovalue, None, "dual", None, None, full_res)
    }

    pub fn extract_mapped_isosurface(
        &self,
        isovalue: f64,
        color_cube: Option<&CubeData>,
        color_mode: &str,
    ) -> DualIsosurfaceResult {
        self.extract_mapped_isosurface_with_range(isovalue, color_cube, color_mode, None)
    }

    pub fn extract_mapped_isosurface_with_range(
        &self,
        isovalue: f64,
        color_cube: Option<&CubeData>,
        color_mode: &str,
        custom_range: Option<[f64; 2]>,
    ) -> DualIsosurfaceResult {
        self.extract_mapped_isosurface_with_palette(
            isovalue,
            color_cube,
            color_mode,
            custom_range,
            None,
        )
    }

    pub fn extract_mapped_isosurface_with_palette(
        &self,
        isovalue: f64,
        color_cube: Option<&CubeData>,
        color_mode: &str,
        custom_range: Option<[f64; 2]>,
        custom_stops: Option<[[f32; 3]; 3]>,
    ) -> DualIsosurfaceResult {
        self.extract_mapped_isosurface_with_options(
            isovalue,
            color_cube,
            color_mode,
            custom_range,
            custom_stops,
            false,
        )
    }

    pub fn extract_mapped_isosurface_with_options(
        &self,
        isovalue: f64,
        color_cube: Option<&CubeData>,
        color_mode: &str,
        custom_range: Option<[f64; 2]>,
        custom_stops: Option<[[f32; 3]; 3]>,
        full_res: bool,
    ) -> DualIsosurfaceResult {
        let iso = if isovalue.is_finite() {
            isovalue.abs().max(1e-6)
        } else {
            0.03
        };
        let explicit_range = if color_cube.is_some() {
            custom_range.filter(|r| r[0].is_finite() && r[1].is_finite() && r[1] > r[0])
        } else {
            None
        };

        let (positive, surface_value_range, applied_range, applied_stride) = self
            .marching_cubes_with_stats(
                iso,
                false,
                MarchingCubesColoring {
                    color_cube,
                    color_mode: Some(color_mode),
                    color_range: explicit_range,
                    custom_stops,
                },
                full_res,
            );
        let has_negative = color_cube.is_none() && self.min_value <= -iso;
        let negative = if has_negative {
            let (neg_mesh, _, _, _) = self.marching_cubes_with_stats(
                iso,
                true,
                MarchingCubesColoring::default(),
                full_res,
            );
            if neg_mesh.triangle_count > 0 {
                Some(neg_mesh)
            } else {
                None
            }
        } else {
            None
        };

        let scale_str = if color_cube.is_some() {
            if color_mode.eq_ignore_ascii_case("bwr") {
                Some("bwr".to_string())
            } else {
                Some("bgr".to_string())
            }
        } else {
            None
        };

        DualIsosurfaceResult {
            isovalue: iso,
            has_negative: negative.is_some(),
            positive,
            negative,
            metadata: self.metadata(),
            color_scale: scale_str,
            color_range: applied_range,
            surface_value_range,
            applied_stride: Some(applied_stride),
        }
    }

    /// Outward physical Cartesian normal direction (-nabla f in Angstrom coordinates).
    /// Accounts for anisotropic step sizes, negative axis directions, and non-orthogonal lattices via A^{-T}.
    fn gradient_at(
        &self,
        ix: usize,
        iy: usize,
        iz: usize,
        inv_axes: Option<&[[f64; 3]; 3]>,
    ) -> [f64; 3] {
        let [nx, ny, nz] = self.dims;
        let df_di = if ix > 0 && ix + 1 < nx {
            (self.get(ix + 1, iy, iz) - self.get(ix - 1, iy, iz)) * 0.5
        } else if ix + 1 < nx {
            self.get(ix + 1, iy, iz) - self.get(ix, iy, iz)
        } else if ix > 0 {
            self.get(ix, iy, iz) - self.get(ix - 1, iy, iz)
        } else {
            0.0
        };
        let df_dj = if iy > 0 && iy + 1 < ny {
            (self.get(ix, iy + 1, iz) - self.get(ix, iy - 1, iz)) * 0.5
        } else if iy + 1 < ny {
            self.get(ix, iy + 1, iz) - self.get(ix, iy, iz)
        } else if iy > 0 {
            self.get(ix, iy, iz) - self.get(ix, iy - 1, iz)
        } else {
            0.0
        };
        let df_dk = if iz > 0 && iz + 1 < nz {
            (self.get(ix, iy, iz + 1) - self.get(ix, iy, iz - 1)) * 0.5
        } else if iz + 1 < nz {
            self.get(ix, iy, iz + 1) - self.get(ix, iy, iz)
        } else if iz > 0 {
            self.get(ix, iy, iz) - self.get(ix, iy, iz - 1)
        } else {
            0.0
        };

        if let Some(inv) = inv_axes {
            // grad_cart = A^{-T} * grad_grid
            let gx = inv[0][0] * df_di + inv[1][0] * df_dj + inv[2][0] * df_dk;
            let gy = inv[0][1] * df_di + inv[1][1] * df_dj + inv[2][1] * df_dk;
            let gz = inv[0][2] * df_di + inv[1][2] * df_dj + inv[2][2] * df_dk;
            [-gx, -gy, -gz]
        } else {
            [-df_di, -df_dj, -df_dk]
        }
    }

    fn marching_cubes_with_stats(
        &self,
        isovalue: f64,
        negate: bool,
        coloring: MarchingCubesColoring<'_>,
        full_res: bool,
    ) -> (IsosurfaceMesh, Option<[f64; 2]>, Option<[f64; 2]>, usize) {
        let MarchingCubesColoring {
            color_cube,
            color_mode,
            color_range,
            custom_stops,
        } = coloring;
        let [nx, ny, nz] = self.dims;
        if nx < 2 || ny < 2 || nz < 2 {
            return (
                IsosurfaceMesh {
                    positions: Vec::new(),
                    normals: Vec::new(),
                    colors: None,
                    scalars: color_cube.map(|_| Vec::new()),
                    indices: Vec::new(),
                    vertex_count: 0,
                    triangle_count: 0,
                },
                None,
                color_range,
                1usize,
            );
        }

        // Stride down large grids (> 160 on any axis) by default for responsive WebGL preview,
        // unless `full_res` (stride=1) is explicitly requested for lossless inspection/export.
        let max_dim = nx.max(ny).max(nz);
        let stride = if !full_res && max_dim > 160 {
            2usize
        } else {
            1usize
        };
        let inv_axes = invert_3x3_cols(&self.axes);

        let mut positions: Vec<f32> = Vec::new();
        let mut normals: Vec<f32> = Vec::new();
        let color_inv = color_cube.and_then(|cc| invert_3x3_cols(&cc.axes));
        let mut sampled_vals = Vec::new();
        let mut indices: Vec<u32> = Vec::new();
        let mut surf_min = f64::INFINITY;
        let mut surf_max = f64::NEG_INFINITY;

        // Corner offsets in (ix, iy, iz) following Paul Bourke convention
        const CORNER_OFFSETS: [[usize; 3]; 8] = [
            [0, 0, 0],
            [1, 0, 0],
            [1, 1, 0],
            [0, 1, 0],
            [0, 0, 1],
            [1, 0, 1],
            [1, 1, 1],
            [0, 1, 1],
        ];

        const EDGE_CONN: [[usize; 2]; 12] = [
            [0, 1],
            [1, 2],
            [2, 3],
            [3, 0],
            [4, 5],
            [5, 6],
            [6, 7],
            [7, 4],
            [0, 4],
            [1, 5],
            [2, 6],
            [3, 7],
        ];

        let sign = if negate { -1.0f64 } else { 1.0f64 };

        // Cache an edge at its lower endpoint, keyed by axis. Only Y/Z edges
        // on the far face survive into the next X slab.
        const UNUSED: [u32; 3] = [u32::MAX; 3];
        let cells = [nx, ny, nz].map(|n| (n - 1) / stride);
        let width = cells[2] + 1;
        const BLOCK: usize = 8;

        struct SlabChunk {
            positions: Vec<f32>,
            normals: Vec<f32>,
            sampled_vals: Vec<f32>,
            indices: Vec<u32>,
            surf_min: f64,
            surf_max: f64,
        }

        let extract_slab = |x_start: usize, x_end: usize| -> SlabChunk {
            let mut l_positions: Vec<f32> = Vec::new();
            let mut l_normals: Vec<f32> = Vec::new();
            let mut l_sampled_vals: Vec<f32> = Vec::new();
            let mut l_indices: Vec<u32> = Vec::new();
            let mut l_surf_min = f64::INFINITY;
            let mut l_surf_max = f64::NEG_INFINITY;

            let mut near = vec![UNUSED; (cells[1] + 1) * width];
            let mut far = near.clone();
            let mut active = Vec::new();
            let below = |i, j, k| self.get(i * stride, j * stride, k * stride) * sign < isovalue;
            for x in x_start..x_end {
                std::mem::swap(&mut near, &mut far);
                far.fill(UNUSED);
                if (x - x_start).is_multiple_of(BLOCK) {
                    let bx_end = (x + BLOCK).min(x_end);
                    active.clear();
                    for y in (0..cells[1]).step_by(BLOCK) {
                        for z in (0..cells[2]).step_by(BLOCK) {
                            let end_y = (y + BLOCK).min(cells[1]);
                            let end_z = (z + BLOCK).min(cells[2]);
                            let first = below(x, y, z);
                            let crosses = (x..=bx_end).any(|i| {
                                (y..=end_y).any(|j| (z..=end_z).any(|k| below(i, j, k) != first))
                            });
                            if crosses {
                                active.push((y..end_y, z..end_z));
                            }
                        }
                    }
                }
                let ix = x * stride;
                for (ys, zs) in &active {
                    for y in ys.clone() {
                        let iy = y * stride;
                        for z in zs.clone() {
                            let iz = z * stride;
                            let mut vals = [0.0f64; 8];
                            let mut cube_index = 0usize;

                            for c in 0..8 {
                                let gx = ix + CORNER_OFFSETS[c][0] * stride;
                                let gy = iy + CORNER_OFFSETS[c][1] * stride;
                                let gz = iz + CORNER_OFFSETS[c][2] * stride;
                                let v = self.get(gx, gy, gz) * sign;
                                vals[c] = v;
                                if v < isovalue {
                                    cube_index |= 1 << c;
                                }
                            }

                            let edges = EDGE_TABLE[cube_index];
                            if edges == 0 {
                                continue;
                            }

                            let mut vertex = [0u32; 12];
                            for (e, &[a, b]) in EDGE_CONN.iter().enumerate() {
                                if edges & (1 << e) == 0 {
                                    continue;
                                }
                                let p = CORNER_OFFSETS[a];
                                let q = CORNER_OFFSETS[b];
                                let axis = if p[0] != q[0] {
                                    0
                                } else if p[1] != q[1] {
                                    1
                                } else {
                                    2
                                };
                                let slab = if p[0].min(q[0]) == 0 {
                                    &mut near
                                } else {
                                    &mut far
                                };
                                let key = (y + p[1].min(q[1])) * width + z + p[2].min(q[2]);
                                let id = &mut slab[key][axis];
                                if *id == u32::MAX {
                                    *id = (l_positions.len() / 3) as u32;
                                    let delta = vals[b] - vals[a];
                                    let mu = if delta.abs() < 1e-12 {
                                        0.5
                                    } else {
                                        ((isovalue - vals[a]) / delta).clamp(0.0, 1.0)
                                    };
                                    let endpoint = |[i, j, k]: [usize; 3]| {
                                        let (i, j, k) =
                                            (ix + i * stride, iy + j * stride, iz + k * stride);
                                        (
                                            self.voxel_pos(i as f64, j as f64, k as f64),
                                            self.gradient_at(i, j, k, inv_axes.as_ref()),
                                        )
                                    };
                                    let (pa, ga) = endpoint(p);
                                    let (pb, gb) = endpoint(q);
                                    let pos = [0, 1, 2].map(|k| pa[k] + mu * (pb[k] - pa[k]));
                                    let n =
                                        [0, 1, 2].map(|k| sign * (ga[k] + mu * (gb[k] - ga[k])));
                                    let len = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
                                    l_positions.extend(pos.map(|v| v as f32));
                                    l_normals.extend(if len > 1e-12 {
                                        n.map(|v| (v / len) as f32)
                                    } else {
                                        [0., 0., 1.]
                                    });
                                    if let Some(cc) = color_cube {
                                        let val = cc.sample_at_with_inv(
                                            pos[0],
                                            pos[1],
                                            pos[2],
                                            color_inv.as_ref(),
                                        );
                                        if val.is_finite() {
                                            l_surf_min = l_surf_min.min(val);
                                            l_surf_max = l_surf_max.max(val);
                                            l_sampled_vals.push(val as f32);
                                        } else {
                                            l_sampled_vals.push(0.0);
                                        }
                                    }
                                }
                                vertex[e] = *id;
                            }

                            let tri_row = &TRI_TABLE[cube_index];
                            let mut t = 0;
                            while t + 2 < 16 && tri_row[t] != -1 {
                                let e0 = vertex[tri_row[t] as usize];
                                let mut e1 = vertex[tri_row[t + 1] as usize];
                                let mut e2 = vertex[tri_row[t + 2] as usize];
                                // Wind the emitted triangle to match its outward gradient normals.
                                let [v0, v1, v2] = [e0, e1, e2].map(|i| {
                                    [0, 1, 2].map(|k| l_positions[3 * i as usize + k] as f64)
                                });
                                let ab = [v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]];
                                let ac = [v2[0] - v0[0], v2[1] - v0[1], v2[2] - v0[2]];
                                let face_n = [
                                    ab[1] * ac[2] - ab[2] * ac[1],
                                    ab[2] * ac[0] - ab[0] * ac[2],
                                    ab[0] * ac[1] - ab[1] * ac[0],
                                ];
                                let avg_n = [0, 1, 2].map(|k| {
                                    (l_normals[3 * e0 as usize + k]
                                        + l_normals[3 * e1 as usize + k]
                                        + l_normals[3 * e2 as usize + k])
                                        as f64
                                });
                                let dot = face_n[0] * avg_n[0]
                                    + face_n[1] * avg_n[1]
                                    + face_n[2] * avg_n[2];
                                if dot < 0.0 {
                                    std::mem::swap(&mut e1, &mut e2);
                                }

                                l_indices.extend([e0, e1, e2]);
                                t += 3;
                            }
                        }
                    }
                }
            }

            SlabChunk {
                positions: l_positions,
                normals: l_normals,
                sampled_vals: l_sampled_vals,
                indices: l_indices,
                surf_min: l_surf_min,
                surf_max: l_surf_max,
            }
        };

        // Keep small/medium grids as a single slab for maximal edge welding;
        // split large grids (>= 48 X cells) across rayon worker threads.
        let slab_ranges: Vec<(usize, usize)> = if cells[0] >= 48 {
            let n_slabs = rayon::current_num_threads().clamp(2, 8);
            let step = cells[0].div_ceil(n_slabs).max(BLOCK);
            (0..cells[0])
                .step_by(step)
                .map(|xs| (xs, (xs + step).min(cells[0])))
                .collect()
        } else {
            vec![(0, cells[0])]
        };
        let chunks: Vec<SlabChunk> = if slab_ranges.len() >= 2 {
            slab_ranges
                .par_iter()
                .map(|&(xs, xe)| extract_slab(xs, xe))
                .collect()
        } else {
            slab_ranges
                .iter()
                .map(|&(xs, xe)| extract_slab(xs, xe))
                .collect()
        };

        for chunk in chunks {
            if chunk.positions.is_empty() {
                continue;
            }
            let base = (positions.len() / 3) as u32;
            positions.extend(chunk.positions);
            normals.extend(chunk.normals);
            sampled_vals.extend(chunk.sampled_vals);
            indices.extend(chunk.indices.into_iter().map(|idx| idx + base));
            surf_min = surf_min.min(chunk.surf_min);
            surf_max = surf_max.max(chunk.surf_max);
        }

        let vertex_count = positions.len() / 3;
        let triangle_count = indices.len() / 3;

        let surface_value_range =
            if color_cube.is_some() && surf_min.is_finite() && surf_max.is_finite() {
                Some([surf_min, surf_max])
            } else {
                None
            };

        let applied_range = if color_cube.is_some() {
            if let Some([lo, hi]) =
                color_range.filter(|r| r[0].is_finite() && r[1].is_finite() && r[1] > r[0])
            {
                Some([lo, hi])
            } else if color_mode.is_some_and(|m| m.eq_ignore_ascii_case("bwr")) {
                if let Some([smin, smax]) = surface_value_range {
                    if (smax - smin) > 1e-9 {
                        Some([smin, smax])
                    } else {
                        Some([smin - 0.01, smax + 0.01])
                    }
                } else {
                    Some([-0.04, 0.04])
                }
            } else {
                Some([-0.05, 0.05])
            }
        } else {
            None
        };

        let colors = if color_cube.is_some() {
            let is_bwr = color_mode.is_some_and(|m| m.eq_ignore_ascii_case("bwr"));
            let bounds =
                applied_range.unwrap_or(if is_bwr { [-0.04, 0.04] } else { [-0.05, 0.05] });
            let mut rgb_buf = Vec::with_capacity(sampled_vals.len() * 3);
            for &sample in &sampled_vals {
                let val = f64::from(sample);
                let rgb = if let Some(stops) = custom_stops {
                    three_stop_color_map(val, bounds[0], bounds[1], stops)
                } else if is_bwr {
                    bwr_color_map_range(val, bounds[0], bounds[1])
                } else {
                    bgr_color_map_range(val, bounds[0], bounds[1])
                };
                rgb_buf.extend_from_slice(&rgb);
            }
            Some(rgb_buf)
        } else {
            None
        };

        (
            IsosurfaceMesh {
                positions,
                normals,
                colors,
                scalars: color_cube.map(|_| sampled_vals),
                indices,
                vertex_count,
                triangle_count,
            },
            surface_value_range,
            applied_range,
            stride,
        )
    }
}
