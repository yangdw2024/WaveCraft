use regex::Regex;
use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io::Read;
use std::path::Path;
use std::sync::OnceLock;

use super::decode_text_bytes;
use crate::cube::HARTREE_TO_EV;

const MAX_ENERGY_PROFILE_BYTES: u64 = 64 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExtractedExcitedState {
    pub state_index: usize,
    pub spin_label: String,
    pub excitation_ev: f64,
    pub total_energy_ha: Option<f64>,
    pub oscillator_strength: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EnergyProfileExtractedPoint {
    pub label: String,
    pub file_path: String,
    pub software: String,
    pub electronic_energy_ha: Option<f64>,
    pub zpe_corrected_ha: Option<f64>,
    pub enthalpy_ha: Option<f64>,
    pub gibbs_free_energy_ha: Option<f64>,
    pub imaginary_freq_count: usize,
    pub lowest_freq_cm1: Option<f64>,
    pub is_ts: bool,
    pub excited_states: Vec<ExtractedExcitedState>,
}

/// Extract thermochemistry, electronic energy, TS imaginary frequencies, and TD-DFT
/// excited-state energies from a Gaussian `.log/.out/.fchk` or ORCA `.out` text content.
pub fn parse_energy_profile_text(
    text: &str,
    label: &str,
    file_path: &str,
) -> EnergyProfileExtractedPoint {
    static RE_G_SCF: OnceLock<Regex> = OnceLock::new();
    static RE_G_ZPE: OnceLock<Regex> = OnceLock::new();
    static RE_G_H: OnceLock<Regex> = OnceLock::new();
    static RE_G_G: OnceLock<Regex> = OnceLock::new();
    static RE_G_FREQ: OnceLock<Regex> = OnceLock::new();
    static RE_G_TD: OnceLock<Regex> = OnceLock::new();
    static RE_O_SPE: OnceLock<Regex> = OnceLock::new();
    static RE_O_H: OnceLock<Regex> = OnceLock::new();
    static RE_O_G: OnceLock<Regex> = OnceLock::new();
    static RE_O_FREQ: OnceLock<Regex> = OnceLock::new();
    static RE_O_TD: OnceLock<Regex> = OnceLock::new();
    static RE_FCHK_E: OnceLock<Regex> = OnceLock::new();

    let re_g_scf = RE_G_SCF.get_or_init(|| {
        Regex::new(r"SCF Done:\s+E\([^)]+\)\s*=\s*([+-]?\d+(?:\.\d+)?(?:[Ee][+-]?\d+)?)")
            .expect("valid regex")
    });
    let re_g_zpe = RE_G_ZPE.get_or_init(|| {
        Regex::new(r"Sum of electronic and zero-point Energies=\s*([+-]?\d+(?:\.\d+)?)")
            .expect("valid regex")
    });
    let re_g_h = RE_G_H.get_or_init(|| {
        Regex::new(r"Sum of electronic and thermal Enthalpies=\s*([+-]?\d+(?:\.\d+)?)")
            .expect("valid regex")
    });
    let re_g_g = RE_G_G.get_or_init(|| {
        Regex::new(r"Sum of electronic and thermal Free Energies=\s*([+-]?\d+(?:\.\d+)?)")
            .expect("valid regex")
    });
    let re_g_freq =
        RE_G_FREQ.get_or_init(|| Regex::new(r"Frequencies\s+--\s+(.+)").expect("valid regex"));
    let re_g_td = RE_G_TD.get_or_init(|| {
        Regex::new(
            r"Excited State\s+(\d+):\s+([A-Za-z0-9\-?]+)\s+([+-]?\d+(?:\.\d+)?)\s+eV\s+[0-9.]+\s+nm\s+f=([+-]?\d+(?:\.\d+)?)",
        )
        .expect("valid regex")
    });

    let re_o_spe = RE_O_SPE.get_or_init(|| {
        Regex::new(r"FINAL SINGLE POINT ENERGY\s+([+-]?\d+(?:\.\d+)?)").expect("valid regex")
    });
    let re_o_h = RE_O_H.get_or_init(|| {
        Regex::new(r"Total [Ee]nthalpy\s*\.+\s*([+-]?\d+(?:\.\d+)?)\s*Eh").expect("valid regex")
    });
    let re_o_g = RE_O_G.get_or_init(|| {
        Regex::new(r"Final Gibbs free energy\s*\.+\s*([+-]?\d+(?:\.\d+)?)\s*Eh")
            .expect("valid regex")
    });
    let re_o_freq = RE_O_FREQ.get_or_init(|| {
        Regex::new(r"^\s*\d+:\s+([+-]?\d+(?:\.\d+)?)\s+cm\*\*-1").expect("valid regex")
    });
    let re_o_td = RE_O_TD.get_or_init(|| {
        Regex::new(
            r"STATE\s+(\d+):\s+E=\s*([+-]?\d+(?:\.\d+)?)\s*au\s+([+-]?\d+(?:\.\d+)?)\s*eV",
        )
        .expect("valid regex")
    });
    let re_fchk_e = RE_FCHK_E.get_or_init(|| {
        Regex::new(r"^Total Energy\s+R\s+([+-]?\d+(?:\.\d+)?(?:[Ee][+-]?\d+)?)")
            .expect("valid regex")
    });

    let mut software = "Unknown";
    let mut electronic_energy_ha: Option<f64> = None;
    let mut zpe_corrected_ha: Option<f64> = None;
    let mut enthalpy_ha: Option<f64> = None;
    let mut gibbs_free_energy_ha: Option<f64> = None;
    let mut all_freqs: Vec<f64> = Vec::new();
    let mut raw_excited: Vec<(usize, String, f64, Option<f64>)> = Vec::new();
    let mut in_orca_vib = false;

    for line in text.lines() {
        let trimmed = line.trim();
        if software == "Unknown" {
            if trimmed.contains("Gaussian, Inc.") || trimmed.starts_with("Entering Gaussian System") {
                software = "Gaussian";
            } else if trimmed.contains("* O   R   C   A *") || trimmed.contains("Program Version") && trimmed.contains("ORCA") {
                software = "ORCA";
            } else if trimmed.starts_with("Number of atoms") && trimmed.contains(" I ") {
                software = "FCHK";
            }
        }

        if let Some(c) = re_g_scf.captures(trimmed) {
            if let Ok(v) = c[1].parse::<f64>() {
                if v.is_finite() {
                    electronic_energy_ha = Some(v);
                    if software == "Unknown" {
                        software = "Gaussian";
                    }
                }
            }
        } else if let Some(c) = re_o_spe.captures(trimmed) {
            if let Ok(v) = c[1].parse::<f64>() {
                if v.is_finite() {
                    electronic_energy_ha = Some(v);
                    if software == "Unknown" {
                        software = "ORCA";
                    }
                }
            }
        } else if let Some(c) = re_fchk_e.captures(trimmed) {
            if let Ok(v) = c[1].parse::<f64>() {
                if v.is_finite() {
                    electronic_energy_ha = Some(v);
                    software = "FCHK";
                }
            }
        }

        if let Some(c) = re_g_zpe.captures(trimmed) {
            zpe_corrected_ha = c[1].parse::<f64>().ok().filter(|v| v.is_finite());
        }
        if let Some(c) = re_g_h.captures(trimmed) {
            enthalpy_ha = c[1].parse::<f64>().ok().filter(|v| v.is_finite());
        } else if let Some(c) = re_o_h.captures(trimmed) {
            enthalpy_ha = c[1].parse::<f64>().ok().filter(|v| v.is_finite());
        }
        if let Some(c) = re_g_g.captures(trimmed) {
            gibbs_free_energy_ha = c[1].parse::<f64>().ok().filter(|v| v.is_finite());
        } else if let Some(c) = re_o_g.captures(trimmed) {
            gibbs_free_energy_ha = c[1].parse::<f64>().ok().filter(|v| v.is_finite());
        }

        if let Some(c) = re_g_freq.captures(trimmed) {
            for tok in c[1].split_whitespace() {
                if let Ok(f) = tok.parse::<f64>() {
                    if f.is_finite() {
                        all_freqs.push(f);
                    }
                }
            }
        }

        if trimmed.contains("VIBRATIONAL FREQUENCIES") {
            in_orca_vib = true;
            all_freqs.clear();
        } else if in_orca_vib {
            if trimmed.starts_with("NORMAL MODES") || trimmed.starts_with("IR SPECTRUM") {
                in_orca_vib = false;
            } else if let Some(c) = re_o_freq.captures(line) {
                if let Ok(f) = c[1].parse::<f64>() {
                    if f.is_finite() && f.abs() > 1e-4 {
                        all_freqs.push(f);
                    }
                }
            }
        }

        if let Some(c) = re_g_td.captures(trimmed) {
            if let (Ok(idx), Ok(ev)) = (c[1].parse::<usize>(), c[3].parse::<f64>()) {
                let raw_sym = c[2].to_string();
                let prefix = if raw_sym.to_ascii_lowercase().starts_with("singlet") {
                    format!("S{idx}")
                } else if raw_sym.to_ascii_lowercase().starts_with("triplet") {
                    format!("T{idx}")
                } else {
                    format!("ES{idx}")
                };
                let osc = c[4].parse::<f64>().ok().filter(|v| v.is_finite());
                // Replace if multiple TD steps (e.g. opt td) appear: keep last step per state_index
                if idx == 1 {
                    raw_excited.clear();
                }
                raw_excited.push((idx, prefix, ev, osc));
            }
        } else if let Some(c) = re_o_td.captures(trimmed) {
            if let (Ok(idx), Ok(ev)) = (c[1].parse::<usize>(), c[3].parse::<f64>()) {
                if idx == 1 {
                    raw_excited.clear();
                }
                raw_excited.push((idx, format!("ES{idx}"), ev, None));
            }
        }
    }

    let imaginary_freq_count = all_freqs.iter().filter(|&&f| f < -1.0).count();
    let lowest_freq_cm1 = all_freqs.iter().copied().reduce(f64::min);
    let is_ts = imaginary_freq_count >= 1;

    let base_e = electronic_energy_ha;
    let excited_states = raw_excited
        .into_iter()
        .take(12)
        .map(|(state_index, spin_label, excitation_ev, oscillator_strength)| {
            let total_energy_ha = base_e.map(|e0| e0 + excitation_ev / HARTREE_TO_EV);
            ExtractedExcitedState {
                state_index,
                spin_label,
                excitation_ev,
                total_energy_ha,
                oscillator_strength,
            }
        })
        .collect();

    EnergyProfileExtractedPoint {
        label: label.to_string(),
        file_path: file_path.to_string(),
        software: software.to_string(),
        electronic_energy_ha,
        zpe_corrected_ha,
        enthalpy_ha,
        gibbs_free_energy_ha,
        imaginary_freq_count,
        lowest_freq_cm1,
        is_ts,
        excited_states,
    }
}

pub fn extract_energy_profile_point(path: &str) -> Result<EnergyProfileExtractedPoint, String> {
    let p = Path::new(path);
    if !p.is_file() {
        return Err(format!("文件不存在或不是普通文件: {path}"));
    }
    let meta = std::fs::metadata(p).map_err(|e| format!("无法读取文件元数据: {e}"))?;
    if meta.len() > MAX_ENERGY_PROFILE_BYTES {
        return Err(format!(
            "文件体积超出能量提取安全上限 (64 MB): {:.1} MB",
            meta.len() as f64 / (1024.0 * 1024.0)
        ));
    }
    let f = File::open(p).map_err(|e| format!("无法打开文件: {e}"))?;
    let mut buf = Vec::with_capacity(meta.len().min(4 * 1024 * 1024) as usize);
    f.take(MAX_ENERGY_PROFILE_BYTES)
        .read_to_end(&mut buf)
        .map_err(|e| format!("读取文件失败: {e}"))?;
    let text = decode_text_bytes(&buf);
    let label = p
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("State")
        .to_string();
    Ok(parse_energy_profile_text(&text, &label, path))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_gaussian_ts_and_tddft() {
        let log = "\
 Entering Gaussian System, Link 0=g16
 SCF Done:  E(RB3LYP) =  -232.248659123     A.U. after   12 cycles
 Frequencies --  -384.2150                124.5500                410.1200
 Sum of electronic and zero-point Energies=         -232.150100
 Sum of electronic and thermal Enthalpies=          -232.142500
 Sum of electronic and thermal Free Energies=       -232.181234
 Excited State   1:   Singlet-A      3.9070 eV  317.34 nm  f=0.4512  <S**2>=0.000
 Excited State   2:   Triplet-A      2.7500 eV  450.85 nm  f=0.0000  <S**2>=2.000
";
        let pt = parse_energy_profile_text(log, "TS1", "jobs/TS1.log");
        assert_eq!(pt.software, "Gaussian");
        assert!((pt.electronic_energy_ha.unwrap() + 232.248659123).abs() < 1e-8);
        assert!((pt.gibbs_free_energy_ha.unwrap() + 232.181234).abs() < 1e-6);
        assert!(pt.is_ts);
        assert_eq!(pt.imaginary_freq_count, 1);
        assert!((pt.lowest_freq_cm1.unwrap() + 384.215).abs() < 1e-3);
        assert_eq!(pt.excited_states.len(), 2);
        assert_eq!(pt.excited_states[0].spin_label, "S1");
        assert_eq!(pt.excited_states[1].spin_label, "T2");
        assert!((pt.excited_states[0].excitation_ev - 3.907).abs() < 1e-4);
    }

    #[test]
    fn test_parse_orca_thermo_and_excited() {
        let out = "\
 * O   R   C   A *
 FINAL SINGLE POINT ENERGY      -40.481234567890
 VIBRATIONAL FREQUENCIES
   0:      0.00 cm**-1
   6:    1325.44 cm**-1
   7:    1540.12 cm**-1
 IR SPECTRUM
 Total Enthalpy                    ...    -40.43100000 Eh
 Final Gibbs free energy         ...    -40.45210000 Eh
 STATE  1:  E=   0.143580 au      3.907 eV    31512.0 cm**-1
";
        let pt = parse_energy_profile_text(out, "R1", "jobs/R1.out");
        assert_eq!(pt.software, "ORCA");
        assert!(!pt.is_ts);
        assert_eq!(pt.imaginary_freq_count, 0);
        assert!((pt.gibbs_free_energy_ha.unwrap() + 40.4521).abs() < 1e-6);
        assert_eq!(pt.excited_states.len(), 1);
        assert!((pt.excited_states[0].excitation_ev - 3.907).abs() < 1e-4);
    }
}
