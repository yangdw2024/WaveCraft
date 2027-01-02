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
    #[serde(default)]
    pub normal_termination: bool,
    #[serde(default)]
    pub converged: bool,
    #[serde(default)]
    pub energy_method: String,
    #[serde(default)]
    pub warnings: Vec<String>,
}

fn parse_fortran_f64(raw: &str) -> Option<f64> {
    raw.trim()
        .replace(['D', 'd'], "e")
        .parse::<f64>()
        .ok()
        .filter(|v| v.is_finite())
}

/// Extract thermochemistry, electronic/correlated/TD-DFT total energy, termination status,
/// TS imaginary frequencies, and TD-DFT excited-state energies from a Gaussian `.log/.out/.fchk`
/// or ORCA `.out` text content.
pub fn parse_energy_profile_text(
    text: &str,
    label: &str,
    file_path: &str,
) -> EnergyProfileExtractedPoint {
    static RE_G_SCF: OnceLock<Regex> = OnceLock::new();
    static RE_G_POSTHF: OnceLock<Regex> = OnceLock::new();
    static RE_G_CCSDT: OnceLock<Regex> = OnceLock::new();
    static RE_G_TD_TOT: OnceLock<Regex> = OnceLock::new();
    static RE_G_ZPE: OnceLock<Regex> = OnceLock::new();
    static RE_G_H: OnceLock<Regex> = OnceLock::new();
    static RE_G_G: OnceLock<Regex> = OnceLock::new();
    static RE_G_ZPE_CORR: OnceLock<Regex> = OnceLock::new();
    static RE_G_H_CORR: OnceLock<Regex> = OnceLock::new();
    static RE_G_G_CORR: OnceLock<Regex> = OnceLock::new();
    static RE_G_FREQ: OnceLock<Regex> = OnceLock::new();
    static RE_G_TD: OnceLock<Regex> = OnceLock::new();
    static RE_O_SPE: OnceLock<Regex> = OnceLock::new();
    static RE_O_H: OnceLock<Regex> = OnceLock::new();
    static RE_O_G: OnceLock<Regex> = OnceLock::new();
    static RE_O_FREQ: OnceLock<Regex> = OnceLock::new();
    static RE_O_TD: OnceLock<Regex> = OnceLock::new();
    static RE_FCHK_E: OnceLock<Regex> = OnceLock::new();

    let re_g_scf = RE_G_SCF.get_or_init(|| {
        Regex::new(r"SCF Done:\s+E\([^)]+\)\s*=\s*([+-]?\d+(?:\.\d+)?(?:[EeDd][+-]?\d+)?)")
            .expect("valid regex")
    });
    // Double-hybrid (B2PLYP, mPW2PLYP, DSD-PBEP86, etc.) and MP2 total energy (Fortran D exponent)
    let re_g_posthf = RE_G_POSTHF.get_or_init(|| {
        Regex::new(
            r"(?:EUMP2|E\((?:U?B2PLYP|U?mPW2PLYP|U?DSD|U?PBE0-DH|U?XYG3|CORR)[^)]*\))\s*=\s*([+-]?\d+(?:\.\d+)?(?:[EeDd][+-]?\d+)?)",
        )
        .expect("valid regex")
    });
    let re_g_ccsdt = RE_G_CCSDT.get_or_init(|| {
        Regex::new(r"CCSD\(T\)\s*=\s*([+-]?\d+(?:\.\d+)?(?:[EeDd][+-]?\d+)?)").expect("valid regex")
    });
    let re_g_td_tot = RE_G_TD_TOT.get_or_init(|| {
        Regex::new(
            r"Total Energy,\s*E\(TD-HF/TD-DFT\)\s*=\s*([+-]?\d+(?:\.\d+)?(?:[EeDd][+-]?\d+)?)",
        )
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
    let re_g_zpe_corr = RE_G_ZPE_CORR.get_or_init(|| {
        Regex::new(r"Zero-point correction=\s*([+-]?\d+(?:\.\d+)?)").expect("valid regex")
    });
    let re_g_h_corr = RE_G_H_CORR.get_or_init(|| {
        Regex::new(r"Thermal correction to Enthalpy=\s*([+-]?\d+(?:\.\d+)?)").expect("valid regex")
    });
    let re_g_g_corr = RE_G_G_CORR.get_or_init(|| {
        Regex::new(r"Thermal correction to Gibbs Free Energy=\s*([+-]?\d+(?:\.\d+)?)")
            .expect("valid regex")
    });
    let re_g_freq =
        RE_G_FREQ.get_or_init(|| Regex::new(r"Frequencies\s+--\s+(.+)").expect("valid regex"));
    // Accept full symmetry labels including Cs A'/A" and open-shell spin values like 2.012-A
    let re_g_td = RE_G_TD.get_or_init(|| {
        Regex::new(
            r"Excited State\s+(\d+):\s+(\S+)\s+([+-]?\d+(?:\.\d+)?)\s+eV\s+[0-9.]+\s+nm\s+f=([+-]?\d+(?:\.\d+)?)",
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
        Regex::new(r"STATE\s+(\d+):\s+E=\s*([+-]?\d+(?:\.\d+)?)\s*au\s+([+-]?\d+(?:\.\d+)?)\s*eV")
            .expect("valid regex")
    });
    let re_fchk_e = RE_FCHK_E.get_or_init(|| {
        Regex::new(r"^Total Energy\s+R\s+([+-]?\d+(?:\.\d+)?(?:[EeDd][+-]?\d+)?)")
            .expect("valid regex")
    });

    let mut software = "Unknown";
    let mut link_idx: usize = 0;
    let mut electronic_energy_ha: Option<f64> = None;
    // Wait: we track td_target_energy_ha separately so TD-DFT target state energy
    // (E_S0 + ΔE_exc) never overwrites ground-state electronic_energy_ha and gets double-counted!
    let mut td_target_energy_ha: Option<f64> = None;
    let mut energy_method = String::new();
    let mut scf_energy_for_td_ha: Option<f64> = None;
    let mut zpe_corrected_ha: Option<f64> = None;
    let mut enthalpy_ha: Option<f64> = None;
    let mut gibbs_free_energy_ha: Option<f64> = None;
    let mut zpe_corr_ha: Option<f64> = None;
    let mut enthalpy_corr_ha: Option<f64> = None;
    let mut gibbs_corr_ha: Option<f64> = None;
    let mut thermo_link_idx: Option<usize> = None;
    let mut energy_link_idx: usize = 0;

    let mut all_freqs: Vec<f64> = Vec::new();
    let mut raw_excited: Vec<(usize, String, f64, Option<f64>)> = Vec::new();
    let mut in_orca_vib = false;
    let mut orca_td_spin_prefix = "ES";
    let mut orca_seen_triplets = false;
    let mut g_singlet_n: usize = 0;
    let mut g_triplet_n: usize = 0;

    let mut normal_term_seen = false;
    let mut error_term_seen = false;
    let mut last_term_is_error = false;
    let mut has_opt_keyword = false;
    let mut opt_converged = false;
    let mut scf_not_converged = false;

    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.contains("Entering Link 1") || trimmed.starts_with("--Link1--") {
            link_idx += 1;
        }
        if software == "Unknown" {
            if trimmed.contains("Gaussian, Inc.") || trimmed.starts_with("Entering Gaussian System")
            {
                software = "Gaussian";
            } else if trimmed.contains("* O   R   C   A *")
                || (trimmed.contains("Program Version") && trimmed.contains("ORCA"))
            {
                software = "ORCA";
            } else if trimmed.starts_with("Number of atoms") && trimmed.contains(" I ") {
                software = "FCHK";
            }
        }

        // Termination & convergence diagnostics
        if trimmed.contains("Normal termination of Gaussian")
            || trimmed.contains("****ORCA TERMINATED NORMALLY****")
        {
            normal_term_seen = true;
            last_term_is_error = false;
        } else if trimmed.contains("Error termination")
            || trimmed.contains("ORCA finished by error termination")
            || trimmed.contains("aborting the run")
        {
            error_term_seen = true;
            last_term_is_error = true;
        }
        if trimmed.contains("Stationary point found.")
            || trimmed.contains("THE OPTIMIZATION HAS CONVERGED")
            || trimmed.contains("HURRAY")
        {
            opt_converged = true;
        }
        if trimmed.contains("Convergence failure")
            || trimmed.contains("SCF NOT CONVERGED")
            || trimmed.contains("Number of steps exceeded")
        {
            scf_not_converged = true;
        }
        if trimmed.starts_with('#')
            && (trimmed.to_ascii_lowercase().contains(" opt")
                || trimmed.to_ascii_lowercase().contains("opt=")
                || trimmed.to_ascii_lowercase().contains("opt("))
        {
            has_opt_keyword = true;
        }

        // Electronic / correlated / TD-DFT total energies
        if let Some(c) = re_g_scf.captures(trimmed) {
            if let Some(v) = parse_fortran_f64(&c[1]) {
                electronic_energy_ha = Some(v);
                scf_energy_for_td_ha = Some(v);
                energy_method = "SCF".to_string();
                energy_link_idx = link_idx;
                if software == "Unknown" {
                    software = "Gaussian";
                }
            }
        } else if let Some(c) = re_g_posthf.captures(trimmed) {
            if let Some(v) = parse_fortran_f64(&c[1]) {
                electronic_energy_ha = Some(v);
                energy_method = "Post-HF/Double-Hybrid".to_string();
                energy_link_idx = link_idx;
            }
        } else if let Some(c) = re_g_ccsdt.captures(trimmed) {
            if let Some(v) = parse_fortran_f64(&c[1]) {
                electronic_energy_ha = Some(v);
                energy_method = "CCSD(T)".to_string();
                energy_link_idx = link_idx;
            }
        } else if let Some(c) = re_g_td_tot.captures(trimmed) {
            if let Some(v) = parse_fortran_f64(&c[1]) {
                td_target_energy_ha = Some(v);
                if electronic_energy_ha.is_none() {
                    electronic_energy_ha = Some(v);
                }
                if energy_method.is_empty() {
                    energy_method = "TD-DFT".to_string();
                }
                energy_link_idx = link_idx;
            }
        } else if let Some(c) = re_o_spe.captures(trimmed) {
            if let Some(v) = parse_fortran_f64(&c[1]) {
                electronic_energy_ha = Some(v);
                scf_energy_for_td_ha = Some(v);
                energy_method = "ORCA SPE".to_string();
                energy_link_idx = link_idx;
                if software == "Unknown" {
                    software = "ORCA";
                }
            }
        } else if let Some(c) = re_fchk_e.captures(trimmed) {
            if let Some(v) = parse_fortran_f64(&c[1]) {
                electronic_energy_ha = Some(v);
                scf_energy_for_td_ha = Some(v);
                energy_method = "FCHK Total Energy".to_string();
                software = "FCHK";
            }
        }

        // Thermochemistry sums & corrections
        if let Some(c) = re_g_zpe_corr.captures(trimmed) {
            zpe_corr_ha = parse_fortran_f64(&c[1]);
        }
        if let Some(c) = re_g_h_corr.captures(trimmed) {
            enthalpy_corr_ha = parse_fortran_f64(&c[1]);
        }
        if let Some(c) = re_g_g_corr.captures(trimmed) {
            gibbs_corr_ha = parse_fortran_f64(&c[1]);
        }
        if let Some(c) = re_g_zpe.captures(trimmed) {
            zpe_corrected_ha = parse_fortran_f64(&c[1]);
            thermo_link_idx = Some(link_idx);
        }
        if let Some(c) = re_g_h.captures(trimmed) {
            enthalpy_ha = parse_fortran_f64(&c[1]);
            thermo_link_idx = Some(link_idx);
        } else if let Some(c) = re_o_h.captures(trimmed) {
            enthalpy_ha = parse_fortran_f64(&c[1]);
            thermo_link_idx = Some(link_idx);
        }
        if let Some(c) = re_g_g.captures(trimmed) {
            gibbs_free_energy_ha = parse_fortran_f64(&c[1]);
            thermo_link_idx = Some(link_idx);
        } else if let Some(c) = re_o_g.captures(trimmed) {
            gibbs_free_energy_ha = parse_fortran_f64(&c[1]);
            thermo_link_idx = Some(link_idx);
        }

        // Reset frequencies at the start of each new frequency section (fixes --Link1-- double count)
        if trimmed.contains("Harmonic frequencies (cm**-1)") {
            all_freqs.clear();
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

        // Gaussian TD-DFT block reset per optimization step
        if trimmed.contains("Excitation energies and oscillator strengths:") {
            raw_excited.clear();
            g_singlet_n = 0;
            g_triplet_n = 0;
        }
        if let Some(c) = re_g_td.captures(trimmed) {
            if let (Ok(idx), Ok(ev)) = (c[1].parse::<usize>(), c[3].parse::<f64>()) {
                let raw_sym = c[2].to_string();
                let low_sym = raw_sym.to_ascii_lowercase();
                let spin_label = if low_sym.starts_with("singlet") {
                    g_singlet_n += 1;
                    format!("S{g_singlet_n}")
                } else if low_sym.starts_with("triplet") {
                    g_triplet_n += 1;
                    format!("T{g_triplet_n}")
                } else {
                    format!("ES{idx}({raw_sym})")
                };
                let osc = c[4].parse::<f64>().ok().filter(|v| v.is_finite());
                raw_excited.push((idx, spin_label, ev, osc));
            }
        }

        // ORCA TD-DFT/TDA block headers: preserve Singlets when Triplets block follows in same step
        if trimmed.contains("TD-DFT/TDA EXCITED STATES")
            || trimmed.contains("TD-DFT EXCITED STATES")
        {
            let up = trimmed.to_ascii_uppercase();
            if up.contains("(TRIPLETS)") {
                orca_td_spin_prefix = "T";
                orca_seen_triplets = true;
            } else {
                // New Singlets or general block starts a fresh geometry step
                if !raw_excited.is_empty() && (orca_seen_triplets || up.contains("(SINGLETS)")) {
                    raw_excited.clear();
                    orca_seen_triplets = false;
                }
                orca_td_spin_prefix = if up.contains("(SINGLETS)") { "S" } else { "ES" };
            }
        }
        if let Some(c) = re_o_td.captures(trimmed) {
            if let (Ok(idx), Ok(ev)) = (c[1].parse::<usize>(), c[3].parse::<f64>()) {
                let lbl = format!("{orca_td_spin_prefix}{idx}");
                // Replace only if same spin_label already exists from an earlier opt step
                if raw_excited
                    .iter()
                    .any(|(_, existing, _, _)| existing == &lbl)
                {
                    raw_excited.clear();
                }
                raw_excited.push((idx, lbl, ev, None));
            }
        }
    }

    let mut warnings: Vec<String> = Vec::new();

    // Synthesize high-level SP + low-level thermal correction when --Link1-- updated electronic energy later
    if let (Some(e_hi), Some(t_link)) = (electronic_energy_ha, thermo_link_idx) {
        if energy_link_idx > t_link {
            if let Some(gc) = gibbs_corr_ha {
                gibbs_free_energy_ha = Some(e_hi + gc);
            }
            if let Some(hc) = enthalpy_corr_ha {
                enthalpy_ha = Some(e_hi + hc);
            }
            if let Some(zc) = zpe_corr_ha {
                zpe_corrected_ha = Some(e_hi + zc);
            }
            warnings.push(
                "检测到 --Link1-- 多步任务：已自动合成高水平单点电子能 + 前步热力学自由能校正 (E_SP + G_corr)".to_string(),
            );
        }
    }

    let is_fchk = software == "FCHK";
    let normal_termination = if is_fchk {
        electronic_energy_ha.is_some()
    } else {
        normal_term_seen && !last_term_is_error
    };
    let converged = if is_fchk {
        true
    } else if last_term_is_error || scf_not_converged {
        false
    } else if has_opt_keyword {
        opt_converged && normal_termination
    } else {
        normal_termination
    };

    if last_term_is_error || (error_term_seen && !normal_termination) {
        warnings.push(
            "任务异常终止 (Error termination / 未正常结束)，提取的最后一步能量可能并非收敛驻点！"
                .to_string(),
        );
    } else if scf_not_converged {
        warnings.push("日志中检测到 SCF/几何未收敛告警，请核验该驻点可靠性".to_string());
    } else if has_opt_keyword && !opt_converged {
        warnings.push("几何优化未发现收敛标记 (Stationary point found / HURRAY)".to_string());
    }

    let imaginary_freq_count = all_freqs.iter().filter(|&&f| f < -1.0).count();
    let lowest_freq_cm1 = all_freqs.iter().copied().reduce(f64::min);
    let is_ts = imaginary_freq_count >= 1;

    // Derive ground-state baseline for excited-state alignment:
    // Prefer explicit SCF energy; never add ΔE_exc on top of E(TD-HF/TD-DFT).
    let base_e = scf_energy_for_td_ha.or_else(|| {
        if td_target_energy_ha == electronic_energy_ha {
            None
        } else {
            electronic_energy_ha
        }
    });
    let excited_states = raw_excited
        .into_iter()
        .take(20)
        .map(
            |(state_index, spin_label, excitation_ev, oscillator_strength)| {
                let total_energy_ha = base_e
                    .map(|e0| e0 + excitation_ev / HARTREE_TO_EV)
                    .or(td_target_energy_ha);
                ExtractedExcitedState {
                    state_index,
                    spin_label,
                    excitation_ev,
                    total_energy_ha,
                    oscillator_strength,
                }
            },
        )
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
        normal_termination,
        converged,
        energy_method,
        warnings,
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
 Harmonic frequencies (cm**-1)
 Frequencies --  -384.2150                124.5500                410.1200
 Zero-point correction=                           0.098559 (Hartree/Particle)
 Thermal correction to Enthalpy=                  0.106159
 Thermal correction to Gibbs Free Energy=         0.067425
 Sum of electronic and zero-point Energies=         -232.150100
 Sum of electronic and thermal Enthalpies=          -232.142500
 Sum of electronic and thermal Free Energies=       -232.181234
 Excitation energies and oscillator strengths:
 Excited State   1:   Singlet-A'     3.9070 eV  317.34 nm  f=0.4512  <S**2>=0.000
 Excited State   2:   Triplet-A\"     2.7500 eV  450.85 nm  f=0.0000  <S**2>=2.000
 Normal termination of Gaussian 16
";
        let pt = parse_energy_profile_text(log, "TS1", "jobs/TS1.log");
        assert_eq!(pt.software, "Gaussian");
        assert!(pt.normal_termination);
        assert!(pt.converged);
        assert!((pt.electronic_energy_ha.unwrap() + 232.248659123).abs() < 1e-8);
        assert!((pt.gibbs_free_energy_ha.unwrap() + 232.181234).abs() < 1e-6);
        assert!(pt.is_ts);
        assert_eq!(pt.imaginary_freq_count, 1);
        assert!((pt.lowest_freq_cm1.unwrap() + 384.215).abs() < 1e-3);
        assert_eq!(pt.excited_states.len(), 2);
        assert_eq!(pt.excited_states[0].spin_label, "S1");
        assert_eq!(pt.excited_states[1].spin_label, "T1");
        assert!((pt.excited_states[0].excitation_ev - 3.907).abs() < 1e-4);

        // R2-P0-03: TD-DFT target total energy line must NEVER overwrite S0 baseline and double-count ΔE_exc
        let s1_opt = "\
 Entering Gaussian System, Link 0=g16
 SCF Done:  E(RB3LYP) =  -100.000000     A.U. after   8 cycles
 Excited State   1:   Singlet-A      2.7211 eV  455.63 nm  f=0.5000  <S**2>=0.000
 Total Energy, E(TD-HF/TD-DFT) =  -99.900000
 Normal termination of Gaussian 16
";
        let s1_pt = parse_energy_profile_text(s1_opt, "S1opt", "jobs/s1.log");
        assert!((s1_pt.electronic_energy_ha.unwrap() + 100.0).abs() < 1e-6);
        assert!((s1_pt.excited_states[0].total_energy_ha.unwrap() + 99.9).abs() < 1e-4);
    }

    #[test]
    fn test_parse_double_hybrid_link1_and_crashed_job() {
        let dh_link1 = "\
 Entering Gaussian System, Link 0=g16
 SCF Done:  E(RB3LYP) =  -100.000000     A.U. after   8 cycles
 Harmonic frequencies (cm**-1)
 Frequencies --  -250.0  100.0  200.0
 Thermal correction to Gibbs Free Energy=         0.050000
 Sum of electronic and thermal Free Energies=      -99.950000
 Normal termination of Gaussian 16
 Entering Link 1 = g16
 SCF Done:  E(RB2PLYP) = -100.100000     A.U. after   8 cycles
 E2(B2PLYP) = -0.300000D+00  E(B2PLYP) = -0.100400000D+03
 Normal termination of Gaussian 16
";
        let pt = parse_energy_profile_text(dh_link1, "DH_TS", "jobs/dh.log");
        assert!(pt.normal_termination);
        assert!((pt.electronic_energy_ha.unwrap() + 100.4).abs() < 1e-6);
        // High-level SP (-100.4) + low-level G_corr (+0.05) = -100.35
        assert!((pt.gibbs_free_energy_ha.unwrap() + 100.35).abs() < 1e-6);
        assert_eq!(pt.imaginary_freq_count, 1);

        let crashed = "\
 Entering Gaussian System, Link 0=g16
 # opt freq b3lyp/def2svp
 SCF Done:  E(RB3LYP) =  -100.000000     A.U. after   8 cycles
 Error termination via Lnk1e in l9999.exe
";
        let bad = parse_energy_profile_text(crashed, "BadTS", "jobs/bad.log");
        assert!(!bad.normal_termination);
        assert!(!bad.converged);
        assert!(!bad.warnings.is_empty());
    }

    #[test]
    fn test_parse_orca_thermo_and_singlets_plus_triplets() {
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
 TD-DFT/TDA EXCITED STATES (SINGLETS)
 STATE  1:  E=   0.143580 au      3.907 eV    31512.0 cm**-1
 TD-DFT/TDA EXCITED STATES (TRIPLETS)
 STATE  1:  E=   0.100000 au      2.721 eV    21947.0 cm**-1
 ****ORCA TERMINATED NORMALLY****
";
        let pt = parse_energy_profile_text(out, "R1", "jobs/R1.out");
        assert_eq!(pt.software, "ORCA");
        assert!(pt.normal_termination);
        assert!(pt.converged);
        assert!(!pt.is_ts);
        assert!((pt.gibbs_free_energy_ha.unwrap() + 40.4521).abs() < 1e-6);
        assert_eq!(pt.excited_states.len(), 2);
        assert_eq!(pt.excited_states[0].spin_label, "S1");
        assert_eq!(pt.excited_states[1].spin_label, "T1");
    }
}
