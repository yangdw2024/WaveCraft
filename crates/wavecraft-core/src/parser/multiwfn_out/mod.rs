use regex::Regex;
use serde::{Deserialize, Serialize};

use super::*;

mod electronic;
mod esp_vmd;
mod excited;
mod irrep_integrals;
mod nci_topo;

pub use electronic::*;
pub use esp_vmd::*;
pub use excited::*;
pub use irrep_integrals::*;
pub use nci_topo::*;

pub fn parse_wfn_info(output: &str) -> WavefunctionSummary {
    let mut info = WavefunctionSummary::default();

    let cap_f64 = |pat: &str| -> Option<f64> {
        Regex::new(pat)
            .ok()?
            .captures(output)?
            .get(1)?
            .as_str()
            .trim()
            .parse::<f64>()
            .ok()
    };
    let cap_usize = |pat: &str| -> Option<usize> {
        Regex::new(pat)
            .ok()?
            .captures(output)?
            .get(1)?
            .as_str()
            .trim()
            .parse::<usize>()
            .ok()
    };
    let cap_str = |pat: &str| -> Option<String> {
        Some(
            Regex::new(pat)
                .ok()?
                .captures(output)?
                .get(1)?
                .as_str()
                .trim()
                .to_string(),
        )
    };

    info.total_energy_hartree = cap_f64(r"(?i)Total energy\s*[:=]\s*([-+\d.Ee]+)");
    info.virial_ratio = cap_f64(r"(?i)Virial ratio\s*[:=]\s*([-+\d.Ee]+)");
    info.num_electrons = cap_f64(r"(?i)Total/Alpha/Beta electrons:\s*([\d.]+)");
    info.alpha_electrons = cap_f64(r"(?i)Total/Alpha/Beta electrons:\s*[\d.]+\s+([\d.]+)");
    info.beta_electrons = cap_f64(r"(?i)Total/Alpha/Beta electrons:\s*[\d.]+\s+[\d.]+\s+([\d.]+)");
    info.num_basis_functions = cap_usize(r"(?i)Basis functions:\s*(\d+)");
    info.num_gtfs = cap_usize(r"(?i)GTFs:\s*(\d+)");
    info.num_atoms = cap_usize(r"(?i)Atoms:\s*(\d+)");
    info.net_charge = cap_f64(r"(?i)Net charge:\s*([-+\d.]+)");
    info.multiplicity = cap_usize(r"(?i)Expected multiplicity:\s*(\d+)");
    info.molecular_weight = cap_f64(r"(?i)Molecule weight:\s*([\d.]+)");
    info.point_group = cap_str(r"(?i)Point group:\s*(\S+)");
    info.formula = cap_str(r"(?i)Formula:\s*(.+?)\s{2,}Total atoms");
    if info.formula.is_none() {
        info.formula = cap_str(r"(?i)Formula:\s*(\S+(?:\s+\S+)*)");
    }
    info.title = cap_str(r"(?i)Title line of this file:\s*(.+)");

    if let Some(caps) = cached_re!(r"(?i)Orbitals from\s+(\d+)\s+to\s+(\d+)\s+are occupied")
        .captures(output)
    {
        info.occ_start = caps[1].parse().ok();
        info.occ_end = caps[2].parse().ok();
    } else if let Some(caps) = cached_re!(r"(?i)Orbitals from\s+\d+\s+to\s+\d+\s+are alpha,\s*from\s+(\d+)\s+to\s+(\d+)\s+are occupied")
    .captures(output)
    {
        info.occ_start = caps[1].parse().ok();
        info.occ_end = caps[2].parse().ok();
    }

    if let Some(c) = cap_usize(r"(?i)total inner-core electrons:\s*(\d+)")
        .or_else(|| cap_usize(r"(?i)represents\s+(\d+)\s+inner-core electrons"))
    {
        info.core_electrons = Some(c);
    }

    let lower_out = output.to_lowercase();
    if lower_out.contains("unrestricted single-determinant") {
        info.wavefunction_type = Some("UHF/UKS".to_string());
        info.is_unrestricted = Some(true);
    } else if lower_out.contains("restricted single-determinant") {
        info.wavefunction_type = Some("RHF/RKS".to_string());
        info.is_unrestricted = Some(false);
    } else if lower_out.contains("restricted open-shell") {
        info.wavefunction_type = Some("ROHF/ROKS".to_string());
        info.is_unrestricted = Some(true);
    }

    info
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AimBondPath {
    pub index: usize,
    pub points: Vec<[f64; 3]>,
}

/// Parse Multiwfn Menu 2 -> 8 -> -5 -> 4 (`paths.txt`) into Ångström polylines.
pub fn parse_aim_paths(content: &str) -> Vec<AimBondPath> {
    let mut paths: Vec<AimBondPath> = Vec::new();
    let mut current_idx: Option<usize> = None;
    let mut current_pts: Vec<[f64; 3]> = Vec::new();
    let mut expected_remaining: Option<usize> = None;

    let flush = |idx: &mut Option<usize>, pts: &mut Vec<[f64; 3]>, out: &mut Vec<AimBondPath>| {
        if let Some(i) = idx.take() {
            if pts.len() >= 2 {
                out.push(AimBondPath {
                    index: i,
                    points: std::mem::take(pts),
                });
            } else {
                pts.clear();
            }
        }
    };

    for raw in content.lines() {
        let line = raw.trim();
        if line.is_empty() {
            continue;
        }
        if let Some(rest) = line.strip_prefix("Path index:") {
            flush(&mut current_idx, &mut current_pts, &mut paths);
            current_idx = rest.trim().parse::<usize>().ok();
            expected_remaining = None;
            continue;
        }
        if current_idx.is_none() {
            continue;
        }
        if expected_remaining.is_none() {
            if let Ok(n) = line.parse::<usize>() {
                expected_remaining = Some(n);
                continue;
            }
        }
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() >= 3 {
            if let (Ok(xb), Ok(yb), Ok(zb)) = (
                parts[0].parse::<f64>(),
                parts[1].parse::<f64>(),
                parts[2].parse::<f64>(),
            ) {
                if xb.is_finite() && yb.is_finite() && zb.is_finite() {
                    current_pts.push([
                        xb * BOHR_TO_ANGSTROM,
                        yb * BOHR_TO_ANGSTROM,
                        zb * BOHR_TO_ANGSTROM,
                    ]);
                    if let Some(rem) = expected_remaining.as_mut() {
                        *rem = rem.saturating_sub(1);
                    }
                }
            }
        }
    }
    flush(&mut current_idx, &mut current_pts, &mut paths);
    paths
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LinePoint {
    pub x_angstrom: f64,
    pub y_angstrom: f64,
    pub z_angstrom: f64,
    pub dist_angstrom: f64,
    pub value: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FuzzyLiEntry {
    pub index: usize,
    pub element: String,
    pub localization_index: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct FuzzyResult {
    pub li_entries: Vec<FuzzyLiEntry>,
    pub di_matrix: Vec<Vec<f64>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct MultipoleResult {
    pub dipole_debye: Option<f64>,
    pub dipole_xyz_debye: Option<[f64; 3]>,
    pub spatial_extent_r2: Option<f64>,
    pub quadrupole_xx_yy_zz: Option<[f64; 3]>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct FuzzyFragmentDipole {
    pub num_electrons: Option<f64>,
    pub net_charge: Option<f64>,
    pub dipole_debye: Option<f64>,
    pub dipole_xyz_debye: Option<[f64; 3]>,
    pub dipole_xyz_au: Option<[f64; 3]>,
    pub spatial_extent_r2: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CdftAtomEntry {
    pub index: usize,
    pub element: String,
    pub f_minus: Option<f64>,
    pub f_plus: Option<f64>,
    pub f_zero: Option<f64>,
    pub dual_descriptor: Option<f64>,
}

pub fn parse_line_txt(content: &str) -> Vec<LinePoint> {
    let mut pts = Vec::new();
    let mut origin: Option<[f64; 3]> = None;
    for line in content.lines() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() >= 5 {
            if let (Ok(xb), Ok(yb), Ok(zb), Ok(db), Ok(val)) = (
                parts[0].parse::<f64>(),
                parts[1].parse::<f64>(),
                parts[2].parse::<f64>(),
                parts[3].parse::<f64>(),
                parts[4].parse::<f64>(),
            ) {
                let _ = origin.get_or_insert([xb, yb, zb]);
                pts.push(LinePoint {
                    x_angstrom: xb * BOHR_TO_ANGSTROM,
                    y_angstrom: yb * BOHR_TO_ANGSTROM,
                    z_angstrom: zb * BOHR_TO_ANGSTROM,
                    dist_angstrom: db * BOHR_TO_ANGSTROM,
                    value: val,
                });
                continue;
            }
        }
        if parts.len() >= 4 {
            if let (Ok(xb), Ok(yb), Ok(zb), Ok(val)) = (
                parts[0].parse::<f64>(),
                parts[1].parse::<f64>(),
                parts[2].parse::<f64>(),
                parts[3].parse::<f64>(),
            ) {
                let o = origin.get_or_insert([xb, yb, zb]);
                let dist_b =
                    ((xb - o[0]).powi(2) + (yb - o[1]).powi(2) + (zb - o[2]).powi(2)).sqrt();
                pts.push(LinePoint {
                    x_angstrom: xb * BOHR_TO_ANGSTROM,
                    y_angstrom: yb * BOHR_TO_ANGSTROM,
                    z_angstrom: zb * BOHR_TO_ANGSTROM,
                    dist_angstrom: dist_b * BOHR_TO_ANGSTROM,
                    value: val,
                });
            }
        }
    }
    if pts.len() > 400 {
        let step = (pts.len() / 350).max(1);
        pts = pts.into_iter().step_by(step).collect();
    }
    pts
}

pub fn parse_fuzzy_lidi(output: &str) -> FuzzyResult {
    let mut res = FuzzyResult::default();
    if let Some(idx) = output.find("Localization index:") {
        let slice = &output[idx..];
        let mut end = slice
            .find("Total delocalization")
            .unwrap_or(slice.len().min(1500));
        while end > 0 && !slice.is_char_boundary(end) {
            end -= 1;
        }
        let re = cached_re!(r"(\d+)\(([A-Za-z]+)\s*\):\s*([-+\d.]+)");
        for caps in re.captures_iter(&slice[..end]) {
            if let (Ok(i), Ok(v)) = (caps[1].parse::<usize>(), caps[3].parse::<f64>()) {
                res.li_entries.push(FuzzyLiEntry {
                    index: i,
                    element: caps[2].trim().to_string(),
                    localization_index: v,
                });
            }
        }
    }
    if let Some(idx) = output.find("Total delocalization index matrix") {
        let slice = &output[idx..];
        let mut current_cols: Vec<usize> = Vec::new();
        let mut entries: std::collections::BTreeMap<usize, std::collections::BTreeMap<usize, f64>> =
            std::collections::BTreeMap::new();
        let mut max_dim: usize = 0;

        for line in slice.lines().skip(1) {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                if !entries.is_empty() {
                    break;
                }
                continue;
            }
            let parts: Vec<&str> = trimmed.split_whitespace().collect();
            if parts.is_empty() {
                continue;
            }
            // Stop at next section banner or summary line
            if trimmed.starts_with('*')
                || trimmed.starts_with("Note:")
                || trimmed.starts_with("Total ")
            {
                if !entries.is_empty() {
                    break;
                }
                continue;
            }
            // Wrapped column header row (all pure integers: e.g. "1  2  3  4  5" or "6  7  8  9  10")
            if parts.iter().all(|p| p.parse::<usize>().is_ok()) {
                let cols: Vec<usize> = parts
                    .iter()
                    .filter_map(|p| p.parse::<usize>().ok())
                    .collect();
                if !cols.is_empty() {
                    for &c in &cols {
                        max_dim = max_dim.max(c);
                    }
                    current_cols = cols;
                }
                continue;
            }
            // Data row: "<row_idx> <val1> <val2> ..."
            if let Ok(row_idx) = parts[0].parse::<usize>() {
                let vals: Vec<f64> = parts[1..]
                    .iter()
                    .filter_map(|s| s.parse::<f64>().ok())
                    .collect();
                if !vals.is_empty() && row_idx >= 1 {
                    max_dim = max_dim.max(row_idx);
                    let row_map = entries.entry(row_idx).or_default();
                    for (k, v) in vals.into_iter().enumerate() {
                        let col_idx = if k < current_cols.len() {
                            current_cols[k]
                        } else {
                            k + 1
                        };
                        max_dim = max_dim.max(col_idx);
                        row_map.insert(col_idx, v);
                    }
                }
            } else if !entries.is_empty() {
                break;
            }
        }

        if max_dim > 0 && !entries.is_empty() {
            let mut mat = vec![vec![0.0_f64; max_dim]; max_dim];
            for (r, cols) in entries {
                if r >= 1 && r <= max_dim {
                    for (c, v) in cols {
                        if c >= 1 && c <= max_dim {
                            mat[r - 1][c - 1] = v;
                        }
                    }
                }
            }
            res.di_matrix = mat;
        }
    }
    res
}

pub fn parse_multipole(output: &str) -> MultipoleResult {
    let mut res = MultipoleResult::default();
    if let Some(caps) =
        cached_re!(r"(?i)Dipole moment \(Debye\):\s*([-+\d.Ee]+)\s+([-+\d.Ee]+)\s+([-+\d.Ee]+)")
            .captures(output)
    {
        if let (Ok(x), Ok(y), Ok(z)) = (
            caps[1].parse::<f64>(),
            caps[2].parse::<f64>(),
            caps[3].parse::<f64>(),
        ) {
            res.dipole_xyz_debye = Some([x, y, z]);
        }
    }
    if let Some(caps) =
        cached_re!(r"(?i)Magnitude of dipole moment:\s*[-+\d.]+\s*a\.u\.\s*([-+\d.]+)\s*Debye")
            .captures(output)
    {
        res.dipole_debye = caps[1].parse::<f64>().ok();
    } else if let Some(caps) =
        cached_re!(r"(?i)Norm of dipole moment:\s*[-+\d.]+\s*a\.u\.\s*([-+\d.]+)\s*Debye")
            .captures(output)
    {
        res.dipole_debye = caps[1].parse::<f64>().ok();
    }
    if let Some(caps) =
        cached_re!(r"(?i)Electronic spatial extent\s*<R\^2>:\s*([-+\d.Ee]+)").captures(output)
    {
        res.spatial_extent_r2 = caps[1].parse::<f64>().ok();
    }
    // Parse Standard Cartesian Quadrupole XX, YY, ZZ
    let mut in_std_quad = false;
    let (mut qxx, mut qyy, mut qzz) = (None, None, None);
    let re_xx = cached_re!(r"(?i)\bXX=\s*([-+\d.Ee]+)");
    let re_yy = cached_re!(r"(?i)\bYY=\s*([-+\d.Ee]+)");
    let re_zz = cached_re!(r"(?i)\bZZ=\s*([-+\d.Ee]+)");
    for line in output.lines() {
        let t = line.trim();
        if t.contains("Quadrupole moments (Standard Cartesian form)") {
            in_std_quad = true;
            continue;
        }
        if in_std_quad {
            if (t.contains("Traceless") || t.contains("Octopole") || t.is_empty())
                && qxx.is_some()
                && qyy.is_some()
                && qzz.is_some()
            {
                break;
            }
            if qxx.is_none() {
                if let Some(c) = re_xx.captures(t) {
                    qxx = c[1].parse::<f64>().ok();
                }
            }
            if qyy.is_none() {
                if let Some(c) = re_yy.captures(t) {
                    qyy = c[1].parse::<f64>().ok();
                }
            }
            if qzz.is_none() {
                if let Some(c) = re_zz.captures(t) {
                    qzz = c[1].parse::<f64>().ok();
                }
            }
        }
    }
    if let (Some(xx), Some(yy), Some(zz)) = (qxx, qyy, qzz) {
        res.quadrupole_xx_yy_zz = Some([xx, yy, zz]);
    }
    res
}

/// Parse the fragment summary printed by Multiwfn Menu 15 -> -5 -> 2 -> 1.
pub fn parse_fuzzy_fragment_multipole(stdout: &str) -> FuzzyFragmentDipole {
    let mut res = FuzzyFragmentDipole::default();
    let tail = stdout
        .find("Molecular dipole and multipole moments")
        .map(|i| &stdout[i..])
        .unwrap_or(stdout);

    if let Some(c) =
        cached_re!(r"(?i)Total number of electrons:\s*([-+\d.Ee]+)\s+Net charge:\s*([-+\d.Ee]+)")
            .captures(tail)
    {
        res.num_electrons = c[1].parse().ok();
        res.net_charge = c[2].parse().ok();
    }
    if let Some(c) = cached_re!(
        r"(?i)Molecular dipole moment \(a\.u\.\):\s*([-+\d.Ee]+)\s+([-+\d.Ee]+)\s+([-+\d.Ee]+)"
    )
    .captures(tail)
    {
        if let (Ok(x), Ok(y), Ok(z)) = (c[1].parse(), c[2].parse(), c[3].parse()) {
            res.dipole_xyz_au = Some([x, y, z]);
        }
    }
    if let Some(c) = cached_re!(
        r"(?i)Molecular dipole moment \(Debye\):\s*([-+\d.Ee]+)\s+([-+\d.Ee]+)\s+([-+\d.Ee]+)"
    )
    .captures(tail)
    {
        if let (Ok(x), Ok(y), Ok(z)) = (
            c[1].parse::<f64>(),
            c[2].parse::<f64>(),
            c[3].parse::<f64>(),
        ) {
            res.dipole_xyz_debye = Some([x, y, z]);
            res.dipole_debye = Some((x * x + y * y + z * z).sqrt());
        }
    }
    if let Some(c) = cached_re!(
        r"(?i)Magnitude of molecular dipole moment \(a\.u\.&Debye\):\s*[-+\d.Ee]+\s+([-+\d.Ee]+)"
    )
    .captures(tail)
    {
        if let Ok(mag) = c[1].parse::<f64>() {
            res.dipole_debye = Some(mag);
        }
    }
    if let Some(c) = cached_re!(r"(?i)Molecular electronic spatial extent\s*<r\^2>:\s*([-+\d.Ee]+)")
        .captures(tail)
    {
        res.spatial_extent_r2 = c[1].parse().ok();
    }
    res
}

pub fn parse_cdft_fukui(output: &str) -> Vec<CdftAtomEntry> {
    let mut entries = Vec::new();
    let re = cached_re!(
        r"^\s*(\d+)\(([A-Za-z]+)\s*\)\s+([-+\d.]+)\s+([-+\d.]+)\s+([-+\d.]+)\s+([-+\d.]+)"
    );
    for line in output.lines() {
        if let Some(caps) = re.captures(line) {
            if let Ok(idx) = caps[1].parse::<usize>() {
                entries.push(CdftAtomEntry {
                    index: idx,
                    element: caps[2].trim().to_string(),
                    f_minus: caps[3].parse::<f64>().ok(),
                    f_plus: caps[4].parse::<f64>().ok(),
                    f_zero: caps[5].parse::<f64>().ok(),
                    dual_descriptor: caps[6].parse::<f64>().ok(),
                });
            }
        }
    }
    entries
}
