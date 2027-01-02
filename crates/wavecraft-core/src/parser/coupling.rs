use regex::Regex;
use serde::{Deserialize, Serialize};
use std::sync::OnceLock;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TransferIntegralPair {
    pub channel: String,
    pub orbitals_label: String,
    pub raw_e1_ev: Option<f64>,
    pub raw_e2_ev: Option<f64>,
    pub raw_j12_mev: Option<f64>,
    pub raw_s12: Option<f64>,
    pub eff_e1_ev: Option<f64>,
    pub eff_e2_ev: Option<f64>,
    pub delta_e_mev: Option<f64>,
    pub delta_e_ev: Option<f64>,
    pub j_eff_signed_mev: Option<f64>,
    pub j_eff_abs_mev: Option<f64>,
    pub j_eff_abs_ev: Option<f64>,
    pub j_eff_abs_au: Option<f64>,
    pub near_degenerate_note: Option<String>,
    pub state_avg_12_mev: Option<f64>,
    pub state_avg_21_mev: Option<f64>,
    pub j_rss_mev: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CouplingMatrix {
    pub row_labels: Vec<String>,
    pub col_labels: Vec<String>,
    pub values_mev: Vec<Vec<f64>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TransferIntegralResult {
    pub method: String,
    pub spin_type: String,
    pub frag1_expr: String,
    pub frag2_expr: String,
    pub hole: Option<TransferIntegralPair>,
    pub electron: Option<TransferIntegralPair>,
    pub matrix: Option<CouplingMatrix>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub beta_hole: Option<TransferIntegralPair>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub beta_electron: Option<TransferIntegralPair>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub beta_matrix: Option<CouplingMatrix>,
}

fn parse_pair_section(channel: &str, lines: &[&str]) -> Option<TransferIntegralPair> {
    static RE_RAW_E: OnceLock<Regex> = OnceLock::new();
    static RE_RAW_JS: OnceLock<Regex> = OnceLock::new();
    static RE_EFF_E: OnceLock<Regex> = OnceLock::new();
    static RE_DELTA_E: OnceLock<Regex> = OnceLock::new();
    static RE_JEFF_SIGNED: OnceLock<Regex> = OnceLock::new();
    static RE_JEFF_ABS: OnceLock<Regex> = OnceLock::new();
    static RE_STATE_AVG_12: OnceLock<Regex> = OnceLock::new();
    static RE_STATE_AVG_21: OnceLock<Regex> = OnceLock::new();
    static RE_JRSS: OnceLock<Regex> = OnceLock::new();

    let re_raw_e = RE_RAW_E.get_or_init(|| {
        Regex::new(r"e_1\s*=\s*([+-]?\d+(?:\.\d+)?)\s*eV,\s*e_2\s*=\s*([+-]?\d+(?:\.\d+)?)\s*eV")
            .expect("valid regex")
    });
    let re_raw_js = RE_RAW_JS.get_or_init(|| {
        Regex::new(r"J_12\s*=\s*([+-]?\d+(?:\.\d+)?)\s*meV,\s*S_12\s*=\s*([+-]?\d+(?:\.\d+)?)")
            .expect("valid regex")
    });
    let re_eff_e = RE_EFF_E.get_or_init(|| {
        Regex::new(
            r"e_1\^eff\s*=\s*([+-]?\d+(?:\.\d+)?)\s*eV,\s*e_2\^eff\s*=\s*([+-]?\d+(?:\.\d+)?)\s*eV",
        )
        .expect("valid regex")
    });
    let re_delta_e = RE_DELTA_E.get_or_init(|| {
        Regex::new(
            r"Delta_e\s*=\s*([+-]?\d+(?:\.\d+)?)\s*meV\s*\(\s*([+-]?\d+(?:\.\d+)?)\s*eV\s*\)",
        )
        .expect("valid regex")
    });
    let re_jeff_signed = RE_JEFF_SIGNED.get_or_init(|| {
        Regex::new(r"J_eff\s*\(signed\)\s*:\s*([+-]?\d+(?:\.\d+)?)\s*meV").expect("valid regex")
    });
    let re_jeff_abs = RE_JEFF_ABS.get_or_init(|| {
        Regex::new(
            r"\|J_eff\|\s*:\s*([+-]?\d+(?:\.\d+)?)\s*meV\s*\|\s*([+-]?\d+(?:\.\d+)?)\s*eV\s*\|\s*([+-]?\d+(?:\.\d+)?)\s*a\.u\.",
        )
        .expect("valid regex")
    });
    let re_avg12 = RE_STATE_AVG_12.get_or_init(|| {
        Regex::new(r"State-avg\s+J_eff\s*\(1->2\)\s*:\s*([+-]?\d+(?:\.\d+)?)\s*meV")
            .expect("valid regex")
    });
    let re_avg21 = RE_STATE_AVG_21.get_or_init(|| {
        Regex::new(r"State-avg\s+J_eff\s*\(2->1\)\s*:\s*([+-]?\d+(?:\.\d+)?)\s*meV")
            .expect("valid regex")
    });
    let re_jrss = RE_JRSS.get_or_init(|| {
        Regex::new(r"Root-sum-square\s+J_RSS\s*:\s*([+-]?\d+(?:\.\d+)?)\s*meV")
            .expect("valid regex")
    });

    let mut pair = TransferIntegralPair {
        channel: channel.to_string(),
        orbitals_label: String::new(),
        raw_e1_ev: None,
        raw_e2_ev: None,
        raw_j12_mev: None,
        raw_s12: None,
        eff_e1_ev: None,
        eff_e2_ev: None,
        delta_e_mev: None,
        delta_e_ev: None,
        j_eff_signed_mev: None,
        j_eff_abs_mev: None,
        j_eff_abs_ev: None,
        j_eff_abs_au: None,
        near_degenerate_note: None,
        state_avg_12_mev: None,
        state_avg_21_mev: None,
        j_rss_mev: None,
    };

    for &line in lines {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("Orbitals") {
            if let Some((_, rhs)) = rest.split_once(':') {
                pair.orbitals_label = rhs.trim().to_string();
            }
        }
        if let Some(c) = re_raw_e.captures(trimmed) {
            pair.raw_e1_ev = c[1].parse().ok();
            pair.raw_e2_ev = c[2].parse().ok();
        }
        if let Some(c) = re_raw_js.captures(trimmed) {
            pair.raw_j12_mev = c[1].parse().ok();
            pair.raw_s12 = c[2].parse().ok();
        }
        if let Some(c) = re_eff_e.captures(trimmed) {
            pair.eff_e1_ev = c[1].parse().ok();
            pair.eff_e2_ev = c[2].parse().ok();
        }
        if let Some(c) = re_delta_e.captures(trimmed) {
            pair.delta_e_mev = c[1].parse().ok();
            pair.delta_e_ev = c[2].parse().ok();
        }
        if let Some(c) = re_jeff_signed.captures(trimmed) {
            pair.j_eff_signed_mev = c[1].parse().ok();
        }
        if let Some(c) = re_jeff_abs.captures(trimmed) {
            pair.j_eff_abs_mev = c[1].parse().ok();
            pair.j_eff_abs_ev = c[2].parse().ok();
            pair.j_eff_abs_au = c[3].parse().ok();
        }
        if trimmed.starts_with("* Near-degenerate subspace") {
            pair.near_degenerate_note = Some(trimmed.trim_start_matches("* ").to_string());
        }
        if let Some(c) = re_avg12.captures(trimmed) {
            pair.state_avg_12_mev = c[1].parse().ok();
        }
        if let Some(c) = re_avg21.captures(trimmed) {
            pair.state_avg_21_mev = c[1].parse().ok();
        }
        if let Some(c) = re_jrss.captures(trimmed) {
            pair.j_rss_mev = c[1].parse().ok();
        }
    }

    if pair.j_eff_abs_mev.is_some()
        || pair.j_eff_signed_mev.is_some()
        || !pair.orbitals_label.is_empty()
    {
        Some(pair)
    } else {
        None
    }
}

fn parse_spin_block_pairs(
    block: &[&str],
) -> (Option<TransferIntegralPair>, Option<TransferIntegralPair>) {
    let hole_start = block
        .iter()
        .position(|l| l.contains("Hole Transfer Integral"));
    let elec_start = block
        .iter()
        .position(|l| l.contains("Electron Transfer Integral"));
    let hole = hole_start.and_then(|s| {
        let end = elec_start.filter(|&e| e > s).unwrap_or(block.len());
        parse_pair_section("hole", &block[s..end])
    });
    let electron = elec_start.and_then(|s| parse_pair_section("electron", &block[s..]));
    (hole, electron)
}

fn parse_matrix_at(lines: &[&str], header_idx: usize) -> Option<CouplingMatrix> {
    let col_line = lines.get(header_idx + 1)?.trim();
    let col_tokens: Vec<&str> = col_line.split_whitespace().collect();
    if col_tokens.len() < 2 || !col_tokens.len().is_multiple_of(2) {
        return None;
    }
    let mut col_labels = Vec::with_capacity(col_tokens.len() / 2);
    for chunk in col_tokens.chunks(2) {
        col_labels.push(format!("{} {}", chunk[0], chunk[1]));
    }
    let ncols = col_labels.len();

    let mut row_labels = Vec::new();
    let mut values_mev = Vec::new();
    for &line in &lines[header_idx + 2..] {
        let trimmed = line.trim();
        if trimmed.is_empty()
            || trimmed.starts_with("---")
            || trimmed.starts_with("Post-processing")
            || trimmed.contains("Pairwise |J_eff| matrix")
        {
            break;
        }
        let toks: Vec<&str> = trimmed.split_whitespace().collect();
        if toks.len() < ncols + 2 {
            break;
        }
        let row_label = format!("{} {}", toks[0], toks[1]);
        let mut row_vals = Vec::with_capacity(ncols);
        let mut ok = true;
        for &tok in &toks[2..2 + ncols] {
            match tok.parse::<f64>() {
                Ok(v) if v.is_finite() => row_vals.push(v),
                _ => {
                    ok = false;
                    break;
                }
            }
        }
        if !ok {
            break;
        }
        row_labels.push(row_label);
        values_mev.push(row_vals);
    }

    if row_labels.is_empty() {
        None
    } else {
        Some(CouplingMatrix {
            row_labels,
            col_labels,
            values_mev,
        })
    }
}

fn parse_all_pairwise_matrices(lines: &[&str]) -> (Option<CouplingMatrix>, Option<CouplingMatrix>) {
    let mut alpha_or_restricted: Option<CouplingMatrix> = None;
    let mut beta: Option<CouplingMatrix> = None;
    for (idx, line) in lines.iter().enumerate() {
        if !line.contains("Pairwise |J_eff| matrix [meV]") {
            continue;
        }
        let Some(mat) = parse_matrix_at(lines, idx) else {
            continue;
        };
        let lower = line.to_ascii_lowercase();
        let prev_is_beta = idx > 0
            && lines[idx.saturating_sub(3)..idx]
                .iter()
                .any(|l| l.to_ascii_lowercase().contains("beta"));
        if lower.contains("beta") || prev_is_beta {
            beta = Some(mat);
        } else if alpha_or_restricted.is_none() {
            alpha_or_restricted = Some(mat);
        } else if beta.is_none() {
            beta = Some(mat);
        }
    }
    (alpha_or_restricted, beta)
}

/// Parse Multiwfn `2026.12.21+` Menu 300 -> 12 (POD2L / DIPRO) stdout into structured results.
/// Properly splits Unrestricted Alpha and Beta spin blocks to prevent cross-spin overwrite.
pub fn parse_transfer_integral(
    stdout: &str,
    method: &str,
    frag1_expr: &str,
    frag2_expr: &str,
) -> TransferIntegralResult {
    let lines: Vec<&str> = stdout.lines().collect();
    let post_start = lines
        .iter()
        .position(|l| l.contains("Post-processing menu"))
        .unwrap_or(lines.len());
    let main_lines = &lines[..post_start];

    let mut banner_indices: Vec<(usize, String)> = Vec::new();
    for (idx, line) in main_lines.iter().enumerate() {
        let t = line.trim();
        if (t.contains("POD2L Results [") || t.contains("DIPRO Results [")) && t.contains(']') {
            if let Some(start) = t.find('[') {
                if let Some(end_rel) = t[start + 1..].find(']') {
                    let label = t[start + 1..start + 1 + end_rel].trim().to_string();
                    banner_indices.push((idx, label));
                }
            }
        }
    }

    let mut hole: Option<TransferIntegralPair> = None;
    let mut electron: Option<TransferIntegralPair> = None;
    let mut beta_hole: Option<TransferIntegralPair> = None;
    let mut beta_electron: Option<TransferIntegralPair> = None;
    let mut spin_type = "Restricted (Alpha&Beta)".to_string();

    if banner_indices.is_empty() {
        let (h, e) = parse_spin_block_pairs(main_lines);
        hole = h;
        electron = e;
    } else {
        let has_beta_banner = banner_indices.iter().any(|(_, lbl)| {
            lbl.to_ascii_lowercase().contains("beta")
                && !lbl.to_ascii_lowercase().contains("restricted")
        });
        spin_type = if has_beta_banner {
            "Unrestricted (Alpha & Beta)".to_string()
        } else {
            banner_indices[0].1.clone()
        };

        for (i, (start_idx, label)) in banner_indices.iter().enumerate() {
            let end_idx = banner_indices
                .get(i + 1)
                .map(|(n, _)| *n)
                .unwrap_or(main_lines.len());
            let block = &main_lines[*start_idx..end_idx];
            let (h, e) = parse_spin_block_pairs(block);
            let low = label.to_ascii_lowercase();
            if low.contains("beta") && !low.contains("restricted") && !low.contains("alpha") {
                beta_hole = h;
                beta_electron = e;
            } else {
                hole = h;
                electron = e;
            }
        }
    }

    let (matrix, beta_matrix) = parse_all_pairwise_matrices(&lines);

    TransferIntegralResult {
        method: method.to_uppercase(),
        spin_type,
        frag1_expr: frag1_expr.to_string(),
        frag2_expr: frag2_expr.to_string(),
        hole,
        electron,
        matrix,
        beta_hole,
        beta_electron,
        beta_matrix,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_pod2l_and_matrix_verbatim() {
        let sample = "\
       ------------ POD2L Results [Restricted (Alpha&Beta)] ------------

             -------- Hole Transfer Integral (HOMO - HOMO) --------
  Orbitals          : Frag 1 orb   8 (H) <--> Frag 2 orb   5 (H)
  Raw site energies : e_1 =   -3.7661 eV,  e_2 =  -12.6755 eV
  Raw coupling/ovlp : J_12 =     0.0000 meV,  S_12 = -0.000000
  Eff. site energies: e_1^eff =   -3.7661 eV,  e_2^eff =  -12.6755 eV
  Site energy diff. : Delta_e =  8909.4254 meV  (   8.9094 eV)
  J_eff (signed)    :      0.0000 meV
  |J_eff|           :      0.0000 meV |  0.000000 eV |  0.00000000 a.u.

  * Near-degenerate subspace (<=0.05 eV): Frag 1 (1) x Frag 2 (2)
  State-avg J_eff (1->2):     0.0387 meV |  0.000039 eV
  State-avg J_eff (2->1):     0.0274 meV |  0.000027 eV
  Root-sum-square J_RSS :     0.0387 meV |  0.000039 eV

           -------- Electron Transfer Integral (LUMO - LUMO) --------
  Orbitals          : Frag 1 orb   9 (L) <--> Frag 2 orb   6 (L)
  Raw site energies : e_1 =    1.3458 eV,  e_2 =    7.3876 eV
  Raw coupling/ovlp : J_12 =  -651.1657 meV,  S_12 = -0.355261
  Eff. site energies: e_1^eff =    1.5010 eV,  e_2^eff =    7.9644 eV
  Site energy diff. : Delta_e = -6463.4176 meV  (  -6.4634 eV)
  J_eff (signed)    :   1030.1858 meV
  |J_eff|           :   1030.1858 meV |  1.030186 eV |  0.03785863 a.u.

                   ---------- Post-processing menu ----------
 Pairwise |J_eff| matrix [meV] (rows: Frag 1, cols: Frag 2):
               6 H-2     7 H-1     8 H       9 L
    6 H-2      14.016     0.000    44.124     0.000
    7 H-1       0.000    16.868     0.000     0.000
    8 H        44.124     0.000   249.879     0.000
    9 L         0.000     0.000     0.000   313.337
";
        let res = parse_transfer_integral(sample, "POD2L", "1-2", "3-6");
        assert_eq!(res.method, "POD2L");
        assert_eq!(res.spin_type, "Restricted (Alpha&Beta)");
        assert!(res.beta_hole.is_none());
        assert!(res.beta_electron.is_none());
        let h = res.hole.as_ref().expect("hole");
        assert!((h.delta_e_ev.unwrap() - 8.9094).abs() < 1e-4);
        assert!((h.j_rss_mev.unwrap() - 0.0387).abs() < 1e-4);
        let e = res.electron.as_ref().expect("electron");
        assert!((e.j_eff_abs_mev.unwrap() - 1030.1858).abs() < 1e-4);
        let m = res.matrix.as_ref().expect("matrix");
        assert_eq!(m.row_labels.len(), 4);
        assert!((m.values_mev[2][2] - 249.879).abs() < 1e-3);
    }

    #[test]
    fn test_parse_uks_pod2l_separates_alpha_and_beta_without_cross_spin_bleed() {
        let uks = "\
       ------------ POD2L Results [Alpha spin] ------------
             -------- Hole Transfer Integral (HOMO - HOMO) --------
  Orbitals          : Frag 1 orb   7 (H) <--> Frag 2 orb   7 (H)
  |J_eff|           :    412.5000 meV |  0.412500 eV |  0.01515900 a.u.
           -------- Electron Transfer Integral (LUMO - LUMO) --------
  Orbitals          : Frag 1 orb   8 (L) <--> Frag 2 orb   8 (L)
  |J_eff|           :    896.3700 meV |  0.896370 eV |  0.03294100 a.u.

       ------------ POD2L Results [Beta spin] ------------
             -------- Hole Transfer Integral (HOMO - HOMO) --------
  Orbitals          : Frag 1 orb   6 (H) <--> Frag 2 orb   6 (H)
  |J_eff|           :    120.2500 meV |  0.120250 eV |  0.00441900 a.u.
  * Near-degenerate subspace (<=0.05 eV): Frag 1 (2) x Frag 2 (2)
  Root-sum-square J_RSS :    175.0000 meV |  0.175000 eV
           -------- Electron Transfer Integral (LUMO - LUMO) --------
  Orbitals          : Frag 1 orb   7 (L) <--> Frag 2 orb   7 (L)
  |J_eff|           :      0.0000 meV |  0.000000 eV |  0.00000000 a.u.

                   ---------- Post-processing menu ----------
 Pairwise |J_eff| matrix [meV] [Alpha] (rows: Frag 1, cols: Frag 2):
               7 H       8 L
    7 H       412.500     12.000
    8 L        12.000    896.370
 Pairwise |J_eff| matrix [meV] [Beta] (rows: Frag 1, cols: Frag 2):
               6 H       7 L
    6 H       120.250      5.000
    7 L         5.000      0.000
";
        let res = parse_transfer_integral(uks, "POD2L", "1-4", "5-9");
        assert_eq!(res.spin_type, "Unrestricted (Alpha & Beta)");
        let ah = res.hole.as_ref().expect("alpha hole");
        let ae = res.electron.as_ref().expect("alpha electron");
        let bh = res.beta_hole.as_ref().expect("beta hole");
        let be = res.beta_electron.as_ref().expect("beta electron");
        assert!((ah.j_eff_abs_mev.unwrap() - 412.5).abs() < 1e-4);
        assert!((ae.j_eff_abs_mev.unwrap() - 896.37).abs() < 1e-4);
        // Critical: Beta Hole J_RSS must stay on Beta Hole, NEVER bleed into Alpha or Beta Electron
        assert!(ae.j_rss_mev.is_none());
        assert!(be.j_rss_mev.is_none());
        assert!((bh.j_rss_mev.unwrap() - 175.0).abs() < 1e-4);
        assert!((be.j_eff_abs_mev.unwrap() - 0.0).abs() < 1e-4);
        assert!((res.matrix.as_ref().unwrap().values_mev[1][1] - 896.37).abs() < 1e-3);
        assert!((res.beta_matrix.as_ref().unwrap().values_mev[0][0] - 120.25).abs() < 1e-3);
    }
}
