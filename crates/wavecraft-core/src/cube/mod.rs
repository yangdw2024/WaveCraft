mod colormap;
mod io;
mod isosurface;
mod memory_budget;
mod slice2d;
mod tables;

#[cfg(test)]
mod tests;

pub use colormap::{
    bgr_color_map, bgr_color_map_range, bwr_color_map, bwr_color_map_range, parse_hex_rgb,
    three_stop_color_map,
};
pub use memory_budget::*;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CubeAtom {
    pub index: usize,
    pub atomic_number: u8,
    pub symbol: String,
    pub charge: f64,
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CubeMetadata {
    pub title: String,
    pub comment: String,
    pub dimensions: [usize; 3],
    pub origin_angstrom: [f64; 3],
    pub step_angstrom: [[f64; 3]; 3],
    pub bounds_angstrom: [[f64; 2]; 3],
    pub min_value: f64,
    pub max_value: f64,
    pub atom_count: usize,
    pub voxel_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectedAtom2D {
    pub index: usize,
    pub symbol: String,
    pub u: f64,
    pub v: f64,
    pub dist_to_plane: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Slice2DData {
    pub plane: String,
    pub slice_index: usize,
    pub max_index: usize,
    pub slice_coord_angstrom: f64,
    pub width: usize,
    pub height: usize,
    pub extent: [f64; 4], // [u_min, u_max, v_min, v_max]
    pub u_label: String,
    pub v_label: String,
    pub values: Vec<f32>,
    pub slice_min: f64,
    pub slice_max: f64,
    pub global_min: f64,
    pub global_max: f64,
    pub projected_atoms: Vec<ProjectedAtom2D>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IsosurfaceMesh {
    pub positions: Vec<f32>,
    pub normals: Vec<f32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub colors: Option<Vec<f32>>,
    /// Raw mapped field values in the color cube's physical units.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scalars: Option<Vec<f32>>,
    pub indices: Vec<u32>,
    pub vertex_count: usize,
    pub triangle_count: usize,
}

impl IsosurfaceMesh {
    /// Total surface area of the triangle mesh in Å² (assuming positions are in Å).
    pub fn surface_area(&self) -> f64 {
        let mut area = 0.0f64;
        let (tris, _) = self.indices.as_chunks::<3>();
        for tri in tris {
            let i0 = (tri[0] as usize) * 3;
            let i1 = (tri[1] as usize) * 3;
            let i2 = (tri[2] as usize) * 3;
            if i2 + 2 >= self.positions.len() {
                continue;
            }
            let ax = (self.positions[i1] - self.positions[i0]) as f64;
            let ay = (self.positions[i1 + 1] - self.positions[i0 + 1]) as f64;
            let az = (self.positions[i1 + 2] - self.positions[i0 + 2]) as f64;
            let bx = (self.positions[i2] - self.positions[i0]) as f64;
            let by = (self.positions[i2 + 1] - self.positions[i0 + 1]) as f64;
            let bz = (self.positions[i2 + 2] - self.positions[i0 + 2]) as f64;
            let cx = ay * bz - az * by;
            let cy = az * bx - ax * bz;
            let cz = ax * by - ay * bx;
            area += 0.5 * (cx * cx + cy * cy + cz * cz).sqrt();
        }
        area
    }

    /// Enclosed signed volume of a closed triangle mesh in Å³ via the divergence theorem.
    pub fn signed_volume(&self) -> f64 {
        let mut vol6 = 0.0f64;
        let (tris, _) = self.indices.as_chunks::<3>();
        for tri in tris {
            let i0 = (tri[0] as usize) * 3;
            let i1 = (tri[1] as usize) * 3;
            let i2 = (tri[2] as usize) * 3;
            if i2 + 2 >= self.positions.len() {
                continue;
            }
            let x0 = self.positions[i0] as f64;
            let y0 = self.positions[i0 + 1] as f64;
            let z0 = self.positions[i0 + 2] as f64;
            let x1 = self.positions[i1] as f64;
            let y1 = self.positions[i1 + 1] as f64;
            let z1 = self.positions[i1 + 2] as f64;
            let x2 = self.positions[i2] as f64;
            let y2 = self.positions[i2 + 1] as f64;
            let z2 = self.positions[i2 + 2] as f64;
            let cx = y1 * z2 - z1 * y2;
            let cy = z1 * x2 - x1 * z2;
            let cz = x1 * y2 - y1 * x2;
            vol6 += x0 * cx + y0 * cy + z0 * cz;
        }
        vol6 / 6.0
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DualIsosurfaceResult {
    pub isovalue: f64,
    pub has_negative: bool,
    pub positive: IsosurfaceMesh,
    pub negative: Option<IsosurfaceMesh>,
    pub metadata: CubeMetadata,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color_scale: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color_range: Option<[f64; 2]>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub surface_value_range: Option<[f64; 2]>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub applied_stride: Option<usize>,
}

/// WCISO001: 8-byte magic, little-endian u32 UTF-8 JSON length, JSON, zero padding
/// to a multiple of four bytes, then positive and (if present) negative lobes.
/// Each lobe stores little-endian positions and normals (3V f32 each), indices
/// (3T u32), optional scalars (V f32), and optional sRGB colors (3V f32).
pub fn encode_dual_isosurface_binary(
    surface: &DualIsosurfaceResult,
    include_colors: bool,
) -> Vec<u8> {
    let has_colors =
        |m: &IsosurfaceMesh| m.colors.is_some() && (include_colors || m.scalars.is_none());
    let describe = |m: &IsosurfaceMesh| {
        serde_json::json!({
            "vertex_count": m.vertex_count,
            "triangle_count": m.triangle_count,
            "has_scalars": m.scalars.is_some(),
            "has_colors": has_colors(m),
        })
    };
    let header = serde_json::json!({
        "isovalue": surface.isovalue,
        "metadata": surface.metadata,
        "color_scale": surface.color_scale,
        "surface_value_range": surface.surface_value_range,
        "color_range": surface.color_range,
        "applied_stride": surface.applied_stride,
        "positive": describe(&surface.positive),
        "negative": surface.negative.as_ref().map(describe),
    })
    .to_string();
    let mut bytes = Vec::new();
    bytes.extend_from_slice(b"WCISO001");
    bytes.extend_from_slice(&(header.len() as u32).to_le_bytes());
    bytes.extend_from_slice(header.as_bytes());
    bytes.resize(bytes.len().next_multiple_of(4), 0);
    for mesh in std::iter::once(&surface.positive).chain(&surface.negative) {
        let colors = mesh.colors.as_ref().filter(|_| has_colors(mesh));
        bytes.reserve(
            4 * (mesh.positions.len()
                + mesh.normals.len()
                + mesh.indices.len()
                + mesh.scalars.as_ref().map_or(0, Vec::len)
                + colors.map_or(0, Vec::len)),
        );
        for &x in mesh.positions.iter().chain(&mesh.normals) {
            bytes.extend_from_slice(&x.to_le_bytes());
        }
        for &i in &mesh.indices {
            bytes.extend_from_slice(&i.to_le_bytes());
        }
        for &x in mesh.scalars.iter().chain(colors).flatten() {
            bytes.extend_from_slice(&x.to_le_bytes());
        }
    }
    bytes
}

#[derive(Debug, Clone)]
pub struct CubeData {
    pub title: String,
    pub comment: String,
    pub dims: [usize; 3],
    pub origin: [f64; 3],     // Angstrom
    pub axes: [[f64; 3]; 3],  // Angstrom per step
    pub atoms: Vec<CubeAtom>, // Coordinates in Angstrom
    pub values: Vec<f64>,     // Row-major (ix, iy, iz) where iz is fastest (f64 precision)
    pub min_value: f64,
    pub max_value: f64,
}
