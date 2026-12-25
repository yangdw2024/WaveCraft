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

    if pair.j_eff_abs_mev.is_some() || pair.j_eff_signed_mev.is_some() || !pair.orbitals_label.is_empty() {
        Some(pair)
    } else {
        None
    }
}

fn parse_pairwise_matrix(lines: &[&str]) -> Option<CouplingMatrix> {
    let header_idx = lines
        .iter()
        .position(|l| l.contains("Pairwise |J_eff| matrix [meV]"))?;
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
        if trimmed.is_empty() || trimmed.starts_with("---") || trimmed.starts_with("Post-processing") {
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

/// Parse Multiwfn `2026.12.21+` Menu 300 -> 12 (POD2L / DIPRO) stdout into structured results.
pub fn parse_transfer_integral(
    stdout: &str,
    method: &str,
    frag1_expr: &str,
    frag2_expr: &str,
) -> TransferIntegralResult {
    let lines: Vec<&str> = stdout.lines().collect();

    let spin_type = lines
        .iter()
        .find_map(|l| {
            let t = l.trim();
            if (t.contains("POD2L Results [") || t.contains("DIPRO Results [")) && t.contains(']') {
                let start = t.find('[')? + 1;
                let end = t[start..].find(']')? + start;
                Some(t[start..end].trim().to_string())
            } else {
                None
            }
        })
        .unwrap_or_else(|| "Restricted (Alpha&Beta)".to_string());

    let hole_start = lines
        .iter()
        .position(|l| l.contains("Hole Transfer Integral"));
    let elec_start = lines
        .iter()
        .position(|l| l.contains("Electron Transfer Integral"));
    let post_start = lines
        .iter()
        .position(|l| l.contains("Post-processing menu"))
        .unwrap_or(lines.len());

    let hole = hole_start.and_then(|s| {
        let end = elec_start.filter(|&e| e > s).unwrap_or(post_start).min(lines.len());
        parse_pair_section("hole", &lines[s..end])
    });

    let electron = elec_start.and_then(|s| {
        let end = post_start.max(s).min(lines.len());
        parse_pair_section("electron", &lines[s..end])
    });

    let matrix = parse_pairwise_matrix(&lines);

    TransferIntegralResult {
        method: method.to_uppercase(),
        spin_type,
        frag1_expr: frag1_expr.to_string(),
        frag2_expr: frag2_expr.to_string(),
        hole,
        electron,
        matrix,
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
        let h = res.hole.as_ref().expect("hole");
        assert!((h.delta_e_ev.unwrap() - 8.9094).abs() < 1e-4);
        assert!((h.j_rss_mev.unwrap() - 0.0387).abs() < 1e-4);
        assert!((h.state_avg_12_mev.unwrap() - 0.0387).abs() < 1e-4);

        let e = res.electron.as_ref().expect("electron");
        assert!((e.j_eff_abs_mev.unwrap() - 1030.1858).abs() < 1e-4);
        assert!((e.raw_s12.unwrap() + 0.355261).abs() < 1e-6);

        let m = res.matrix.as_ref().expect("matrix");
        assert_eq!(m.row_labels.len(), 4);
        assert_eq!(m.col_labels.len(), 4);
        assert!((m.values_mev[2][2] - 249.879).abs() < 1e-3);
        assert!((m.values_mev[3][3] - 313.337).abs() < 1e-3);
    }
}
