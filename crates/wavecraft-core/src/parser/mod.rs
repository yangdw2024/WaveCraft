pub mod coupling;
pub mod energy_profile;
pub use coupling::{
    parse_transfer_integral, CouplingMatrix, TransferIntegralPair, TransferIntegralResult,
};
pub use energy_profile::{
    extract_energy_profile_point, parse_energy_profile_text, EnergyProfileExtractedPoint,
    ExtractedExcitedState,
};

/// Compile a static regex exactly once using OnceLock (zero repeated compile overhead).
macro_rules! cached_re {
    ($pat:expr) => {{
        static RE: ::std::sync::OnceLock<::regex::Regex> = ::std::sync::OnceLock::new();
        RE.get_or_init(|| ::regex::Regex::new($pat).expect("valid static regex"))
    }};
}

mod periodic;
mod types;
pub use periodic::*;
pub use types::*;

use std::fs;
use std::io::Read;
use std::path::Path;

use crate::cube::{BOHR_TO_ANGSTROM, HARTREE_TO_EV};

/// Lightweight marker scan over text-based quantum chemistry logs (.out/.log). It lets the
/// inspection result honestly report which analyses are possible (frequencies, TD-DFT excited
/// states, thermochemistry, printed orbital eigenvalues) without requiring a Multiwfn run.
pub fn scan_format_markers(path: &Path) -> FormatMarkers {
    let mut markers = FormatMarkers::default();
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();
    if !matches!(ext.as_str(), "out" | "log") {
        return markers;
    }
    let Ok(mut file) = fs::File::open(path) else {
        return markers;
    };
    let mut bom = [0u8; 2];
    let n_bom = file.read(&mut bom).unwrap_or(0);
    let _ = std::io::Seek::seek(&mut file, std::io::SeekFrom::Start(0));
    let is_utf16 = n_bom == 2 && (bom == [0xFF, 0xFE] || bom == [0xFE, 0xFF]);

    let scan_line = |markers: &mut FormatMarkers, line: &str| {
        if line.contains("Standard orientation:")
            || line.contains("Input orientation:")
            || line.contains("CARTESIAN COORDINATES (ANGSTROEM)")
            || line.contains("CARTESIAN COORDINATES (A.U.)")
        {
            markers.geometry = true;
        }
        if line.contains("SCF Done:")
            || line.contains("FINAL SINGLE POINT ENERGY")
            || line.contains("Total Energy")
            || line.contains("E(B3LYP)")
            || line.contains("E(UHF)")
            || line.contains("E(RHF)")
        {
            markers.energy = true;
        }
        if line.contains("Frequencies --")
            || line.contains("VIBRATIONAL FREQUENCIES")
            || line.contains("NORMAL MODES")
            || line.contains("IR SPECTRUM")
            || line.contains("RAMAN SPECTRUM")
        {
            markers.vibrational = true;
        }
        if (line.contains("Excited State") && (line.contains("f=") || line.contains("eV")))
            || line.contains("ABSORPTION SPECTRUM VIA TRANSITION ELECTRIC DIPOLE MOMENTS")
            || line.contains("TD-DFT/TDA EXCITED STATES")
            || line.contains("ORCA EXCITED STATES")
            || line.contains("CIS/TD")
        {
            markers.excited = true;
        }
        if line.contains("Zero-point correction=")
            || line.contains("Thermal correction to Gibbs Free Energy=")
            || line.contains("Sum of electronic and thermal Free Energies=")
            || line.contains("GIBBS FREE ENERGY")
            || line.contains("Final Gibbs free energy")
        {
            markers.thermochemistry = true;
        }
        if line.contains("eigenvalues --")
            || line.contains("ORBITAL ENERGIES")
            || (line.contains("Alpha") && line.contains("virt."))
        {
            markers.orbital_table = true;
        }
    };

    if is_utf16 {
        let meta_len = file.metadata().map(|m| m.len()).unwrap_or(0);
        if meta_len <= 64 * 1024 * 1024 {
            let mut raw = Vec::new();
            if file.read_to_end(&mut raw).is_ok() {
                let decoded = decode_text_bytes(&raw);
                for line in decoded.lines() {
                    scan_line(&mut markers, line);
                }
                return markers;
            }
        }
    }

    let reader = std::io::BufReader::with_capacity(128 * 1024, file);
    for line in LossyLines::new(reader) {
        scan_line(&mut markers, &line);
    }
    markers
}

/// Fast direct parser for quantum chemistry formats. Uses BufReader streaming with early exit
/// so even multi-GB files (e.g. 5GB .fchk, 10GB .cube, 2GB .out) are parsed in milliseconds without high memory usage.
/// Normalize compound quantum-chemistry extensions (e.g., ORCA `*.molden.input` → `"molden"`).
pub fn canonical_qc_extension(path: &Path) -> String {
    let fname_lower = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if fname_lower.ends_with(".molden.input") || fname_lower.ends_with(".molden.gz") {
        return "molden".to_string();
    }
    path.extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
}

pub fn quick_inspect_file(path: &Path) -> (Vec<Atom3D>, WavefunctionSummary, Vec<OrbitalInfo>) {
    let ext = canonical_qc_extension(path);
    let file_name_upper = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_ascii_uppercase();

    let Ok(mut file) = fs::File::open(path) else {
        return (Vec::new(), WavefunctionSummary::default(), Vec::new());
    };
    if matches!(ext.as_str(), "out" | "log") {
        let mut bom = [0u8; 2];
        let n_bom = file.read(&mut bom).unwrap_or(0);
        let _ = std::io::Seek::seek(&mut file, std::io::SeekFrom::Start(0));
        if n_bom == 2 && (bom == [0xFF, 0xFE] || bom == [0xFE, 0xFF]) {
            let meta_len = file.metadata().map(|m| m.len()).unwrap_or(0);
            if meta_len <= 64 * 1024 * 1024 {
                let mut raw = Vec::new();
                if file.read_to_end(&mut raw).is_ok() {
                    let decoded = decode_text_bytes(&raw);
                    return parse_gaussian_log_stream(std::io::Cursor::new(decoded.as_bytes()));
                }
            }
        }
    }
    let reader = std::io::BufReader::with_capacity(128 * 1024, file);

    if file_name_upper.starts_with("POSCAR")
        || file_name_upper.starts_with("CONTCAR")
        || ext == "vasp"
    {
        return parse_poscar_stream(reader);
    }

    match ext.as_str() {
        "fch" | "fchk" => parse_fchk_stream(reader),
        "cub" | "cube" => parse_cube_stream(reader),
        "xyz" => parse_xyz_stream(reader),
        "pdb" => parse_pdb_stream(reader),
        "cif" => parse_cif_stream(reader),
        "wfn" => parse_wfn_stream(reader),
        "wfx" => parse_wfx_stream(reader),
        "gjf" | "com" => parse_gjf_stream(reader),
        "out" | "log" => parse_gaussian_log_stream(reader),
        "molden" => parse_molden_stream(reader),
        _ => (Vec::new(), WavefunctionSummary::default(), Vec::new()),
    }
}

fn tag_orbital_label(orb_num: usize, homo_idx: usize) -> Option<String> {
    if homo_idx == 0 {
        return None;
    }
    if orb_num == homo_idx {
        Some("HOMO".to_string())
    } else if orb_num + 1 == homo_idx {
        Some("HOMO-1".to_string())
    } else if orb_num + 2 == homo_idx {
        Some("HOMO-2".to_string())
    } else if orb_num == homo_idx + 1 {
        Some("LUMO".to_string())
    } else if orb_num == homo_idx + 2 {
        Some("LUMO+1".to_string())
    } else if orb_num == homo_idx + 3 {
        Some("LUMO+2".to_string())
    } else {
        None
    }
}

fn tag_spin_orbital_label(local_num: usize, homo_local: usize, spin_tag: &str) -> Option<String> {
    if homo_local == 0 {
        return None;
    }
    if local_num == homo_local {
        Some(format!("HOMO({spin_tag})"))
    } else if local_num + 1 == homo_local {
        Some(format!("HOMO-1({spin_tag})"))
    } else if local_num == homo_local + 1 {
        Some(format!("LUMO({spin_tag})"))
    } else if local_num == homo_local + 2 {
        Some(format!("LUMO+1({spin_tag})"))
    } else {
        None
    }
}

pub(super) fn assign_orbital_labels(orbitals: &mut [OrbitalInfo]) {
    let has_spin_split = orbitals
        .iter()
        .any(|o| o.spin_type == "Alpha" || o.spin_type == "Beta");
    if has_spin_split {
        let mut alpha_pos = 0usize;
        let mut alpha_homo = 0usize;
        let mut beta_pos = 0usize;
        let mut beta_homo = 0usize;
        for o in orbitals.iter() {
            if o.spin_type == "Beta" {
                beta_pos += 1;
                if o.occupancy > 0.01 {
                    beta_homo = beta_pos;
                }
            } else {
                alpha_pos += 1;
                if o.occupancy > 0.01 {
                    alpha_homo = alpha_pos;
                }
            }
        }
        let mut a_i = 0usize;
        let mut b_i = 0usize;
        for o in orbitals.iter_mut() {
            if o.spin_type == "Beta" {
                b_i += 1;
                o.label = tag_spin_orbital_label(b_i, beta_homo, "β");
            } else {
                a_i += 1;
                o.label = tag_spin_orbital_label(a_i, alpha_homo, "α");
            }
        }
    } else {
        let homo_idx = orbitals
            .iter()
            .filter(|o| o.occupancy > 0.01)
            .map(|o| o.index)
            .max()
            .unwrap_or(0);
        for orb in orbitals.iter_mut() {
            orb.label = tag_orbital_label(orb.index, homo_idx);
        }
    }
}

pub fn enrich_homo_lumo(summary: &mut WavefunctionSummary, orbitals: &[OrbitalInfo]) {
    let round4 = |v: f64| (v * 10000.0).round() / 10000.0;
    // Natural orbitals (UNO/CCSD/MP2) in .wfn/.wfx typically carry placeholder 0.0
    // energies and fractional occupancies. Never fabricate a misleading 0.0 eV gap.
    let all_energies_zero = !orbitals.is_empty()
        && orbitals
            .iter()
            .all(|o| o.energy_hartree.abs() < 1e-12 && o.energy_ev.abs() < 1e-12);
    let has_fractional_occ = orbitals.iter().any(|o| {
        let occ = o.occupancy;
        occ > 0.02 && occ < 1.98 && (occ - 1.0).abs() > 0.02
    });
    if all_energies_zero {
        summary.homo_energy_ev = None;
        summary.lumo_energy_ev = None;
        summary.homo_lumo_gap_ev = None;
        summary.alpha_homo_energy_ev = None;
        summary.alpha_lumo_energy_ev = None;
        summary.alpha_gap_ev = None;
        summary.beta_homo_energy_ev = None;
        summary.beta_lumo_energy_ev = None;
        summary.beta_gap_ev = None;
        if has_fractional_occ {
            summary.homo_index = None;
            summary.lumo_index = None;
            summary.alpha_homo_index = None;
            summary.alpha_lumo_index = None;
            summary.beta_homo_index = None;
            summary.beta_lumo_index = None;
        }
        return;
    }

    let has_beta = orbitals.iter().any(|o| o.spin_type == "Beta");

    if has_beta {
        summary.is_unrestricted = Some(true);
        let alpha_orbs: Vec<&OrbitalInfo> =
            orbitals.iter().filter(|o| o.spin_type != "Beta").collect();
        let beta_orbs: Vec<&OrbitalInfo> =
            orbitals.iter().filter(|o| o.spin_type == "Beta").collect();

        let (a_homo, a_lumo) = frontier_pair(&alpha_orbs);
        if let Some(h) = a_homo {
            summary.alpha_homo_index = Some(h.index);
            summary.alpha_homo_energy_ev = Some(round4(h.energy_ev));
        }
        if let Some(l) = a_lumo {
            summary.alpha_lumo_index = Some(l.index);
            summary.alpha_lumo_energy_ev = Some(round4(l.energy_ev));
        }
        if let (Some(he), Some(le)) = (summary.alpha_homo_energy_ev, summary.alpha_lumo_energy_ev) {
            summary.alpha_gap_ev = Some(round4(le - he));
        }

        let (b_homo, b_lumo) = frontier_pair(&beta_orbs);
        if let Some(h) = b_homo {
            summary.beta_homo_index = Some(h.index);
            summary.beta_homo_energy_ev = Some(round4(h.energy_ev));
        }
        if let Some(l) = b_lumo {
            summary.beta_lumo_index = Some(l.index);
            summary.beta_lumo_energy_ev = Some(round4(l.energy_ev));
        }
        if let (Some(he), Some(le)) = (summary.beta_homo_energy_ev, summary.beta_lumo_energy_ev) {
            summary.beta_gap_ev = Some(round4(le - he));
        }

        // Global frontier across both Alpha and Beta spin channels:
        // HOMO = highest occupied across both spins, LUMO = lowest virtual across both spins.
        let global_homo = match (a_homo, b_homo) {
            (Some(a), Some(b)) => Some(if b.energy_ev > a.energy_ev { b } else { a }),
            (Some(a), None) => Some(a),
            (None, Some(b)) => Some(b),
            (None, None) => None,
        };
        let global_lumo = match (a_lumo, b_lumo) {
            (Some(a), Some(b)) => Some(if b.energy_ev < a.energy_ev { b } else { a }),
            (Some(a), None) => Some(a),
            (None, Some(b)) => Some(b),
            (None, None) => None,
        };
        if let Some(h) = global_homo {
            summary.homo_index = Some(h.index);
            summary.homo_energy_ev = Some(round4(h.energy_ev));
        }
        if let Some(l) = global_lumo {
            summary.lumo_index = Some(l.index);
            summary.lumo_energy_ev = Some(round4(l.energy_ev));
        }
        if let (Some(he), Some(le)) = (summary.homo_energy_ev, summary.lumo_energy_ev) {
            // For open-shell systems with cross-spin frontier inversion (e.g. alpha SOMO
            // lying above beta LUMO in a triplet), avoid presenting a misleading negative
            // global gap; alpha_gap_ev and beta_gap_ev remain populated per spin channel.
            summary.homo_lumo_gap_ev = if le >= he {
                Some(round4(le - he))
            } else {
                None
            };
        }
        return;
    }

    let refs: Vec<&OrbitalInfo> = orbitals.iter().collect();
    let (last_occ, first_vir) = frontier_pair(&refs);
    if let Some(h) = last_occ {
        summary.homo_index = Some(h.index);
        summary.homo_energy_ev = Some(round4(h.energy_ev));
    }
    if let Some(l) = first_vir {
        summary.lumo_index = Some(l.index);
        summary.lumo_energy_ev = Some(round4(l.energy_ev));
    }
    if let (Some(he), Some(le)) = (summary.homo_energy_ev, summary.lumo_energy_ev) {
        summary.homo_lumo_gap_ev = Some(round4(le - he));
    }
}

fn frontier_pair<'a>(
    orbs: &[&'a OrbitalInfo],
) -> (Option<&'a OrbitalInfo>, Option<&'a OrbitalInfo>) {
    let mut last_occ: Option<&'a OrbitalInfo> = None;
    let mut first_vir: Option<&'a OrbitalInfo> = None;
    for &orb in orbs {
        if orb.occupancy > 0.01 {
            last_occ = Some(orb);
        } else if first_vir.is_none() {
            first_vir = Some(orb);
        }
    }
    (last_occ, first_vir)
}

mod fchk;
mod multiwfn_out;
mod spectra;
mod structure;
mod wfn_wfx;

use fchk::{parse_cube_stream, parse_fchk_stream, parse_gaussian_log_stream};
pub use multiwfn_out::*;
pub use spectra::*;
pub use structure::parse_xyz_text;
use structure::{
    parse_cif_stream, parse_gjf_stream, parse_pdb_stream, parse_poscar_stream, parse_xyz_stream,
};
use wfn_wfx::{parse_molden_stream, parse_wfn_stream, parse_wfx_stream};

#[cfg(test)]
mod tests;
