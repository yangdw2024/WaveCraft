/// Parse a `#RRGGBB` or `RRGGBB` hex string into linear `[0.0..1.0; 3]` RGB.
pub fn parse_hex_rgb(hex: &str) -> Option<[f32; 3]> {
    let s = hex.trim().strip_prefix('#').unwrap_or(hex.trim());
    if s.len() != 6 {
        return None;
    }
    let r = u8::from_str_radix(&s[0..2], 16).ok()?;
    let g = u8::from_str_radix(&s[2..4], 16).ok()?;
    let b = u8::from_str_radix(&s[4..6], 16).ok()?;
    Some([r as f32 / 255.0, g as f32 / 255.0, b as f32 / 255.0])
}

/// Generic 3-stop piecewise-linear colormap over `[min_val, max_val]`.
pub fn three_stop_color_map(
    val: f64,
    min_val: f64,
    max_val: f64,
    stops: [[f32; 3]; 3],
) -> [f32; 3] {
    let span = (max_val - min_val).max(1e-9);
    let t = ((val - min_val) / span).clamp(0.0, 1.0) as f32;
    let (c0, c1, u) = if t < 0.5 {
        (stops[0], stops[1], t * 2.0)
    } else {
        (stops[1], stops[2], (t - 0.5) * 2.0)
    };
    [
        c0[0] * (1.0 - u) + c1[0] * u,
        c0[1] * (1.0 - u) + c1[1] * u,
        c0[2] * (1.0 - u) + c1[2] * u,
    ]
}

/// VMD-standard Blue-Green-Red (BGR) colormap for `sign(lambda2)rho` (IGMH / RDG / NCI).
/// Matches Multiwfn's official `IGM_inter.vmd` (`color scale method BGR`, `scaleminmax -0.05 0.05`):
/// Blue `(0.0, 0.0, 1.0)` at `<= min_val` -> Green `(0.0, 1.0, 0.0)` at midpoint -> Red `(1.0, 0.0, 0.0)` at `>= max_val`.
pub fn bgr_color_map_range(val: f64, min_val: f64, max_val: f64) -> [f32; 3] {
    three_stop_color_map(
        val,
        min_val,
        max_val,
        [[0.0, 0.0, 1.0], [0.0, 1.0, 0.0], [1.0, 0.0, 0.0]],
    )
}

pub fn bgr_color_map(val: f64) -> [f32; 3] {
    // Default VMD IGMH/RDG symmetric range [-0.05, +0.05] a.u.
    bgr_color_map_range(val, -0.05, 0.05)
}

/// VMD-standard Blue-White-Red (BWR) colormap for Electrostatic Potential (ESP) in a.u.
/// Blue (0.10, 0.10, 1.00) = negative ESP / electron-rich (<= min_au)
/// White (1.00, 1.00, 1.00) = midpoint
/// Red (1.00, 0.10, 0.10) = positive ESP / electron-deficient (>= max_au)
pub fn bwr_color_map_range(val_au: f64, min_au: f64, max_au: f64) -> [f32; 3] {
    let span = (max_au - min_au).max(1e-9);
    let t = ((val_au - min_au) / span).clamp(0.0, 1.0) as f32;
    if t < 0.5 {
        let u = t * 2.0; // 0.0 -> Blue, 1.0 -> White
        let r = 0.10 * (1.0 - u) + 1.00 * u;
        let g = 0.10 * (1.0 - u) + 1.00 * u;
        let b = 1.00;
        [r, g, b]
    } else {
        let u = (t - 0.5) * 2.0; // 0.0 -> White, 1.0 -> Red
        let r = 1.00;
        let g = 1.00 * (1.0 - u) + 0.10 * u;
        let b = 1.00 * (1.0 - u) + 0.10 * u;
        [r, g, b]
    }
}

pub fn bwr_color_map(val_au: f64) -> [f32; 3] {
    // Default symmetric ESP range [-0.04, +0.04] a.u. (~[-25.1, +25.1] kcal/mol)
    bwr_color_map_range(val_au, -0.04, 0.04)
}

/// Invert a 3x3 matrix whose columns are the lattice step vectors `axes[0]`, `axes[1]`, `axes[2]`.
pub(super) fn invert_3x3_cols(axes: &[[f64; 3]; 3]) -> Option<[[f64; 3]; 3]> {
    let m00 = axes[0][0];
    let m01 = axes[1][0];
    let m02 = axes[2][0];
    let m10 = axes[0][1];
    let m11 = axes[1][1];
    let m12 = axes[2][1];
    let m20 = axes[0][2];
    let m21 = axes[1][2];
    let m22 = axes[2][2];

    let c00 = m11 * m22 - m12 * m21;
    let c01 = -(m10 * m22 - m12 * m20);
    let c02 = m10 * m21 - m11 * m20;

    let c10 = -(m01 * m22 - m02 * m21);
    let c11 = m00 * m22 - m02 * m20;
    let c12 = -(m00 * m21 - m01 * m20);

    let c20 = m01 * m12 - m02 * m11;
    let c21 = -(m00 * m12 - m02 * m10);
    let c22 = m00 * m11 - m01 * m10;

    let det = m00 * c00 + m01 * c01 + m02 * c02;
    if det.abs() < 1e-18 {
        return None;
    }
    let inv_det = 1.0 / det;
    // Adjugate (transpose of cofactor matrix) / det, stored row-major
    Some([
        [c00 * inv_det, c10 * inv_det, c20 * inv_det],
        [c01 * inv_det, c11 * inv_det, c21 * inv_det],
        [c02 * inv_det, c12 * inv_det, c22 * inv_det],
    ])
}

pub(super) fn parse_cube_float(tok: &str) -> Option<f64> {
    if let Ok(v) = tok.parse::<f64>() {
        return Some(v);
    }
    if tok.contains('D') || tok.contains('d') {
        return tok.replace(['D', 'd'], "e").parse::<f64>().ok();
    }
    None
}

pub(super) fn finite_or(val: f64, fallback: f64) -> f64 {
    if val.is_finite() {
        val
    } else {
        fallback
    }
}
