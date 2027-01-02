use regex::Regex;
use serde::{Deserialize, Serialize};
use std::sync::OnceLock;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct OrbitalIrrepEntry {
    pub index: usize,
    pub beta_sub_index: Option<usize>,
    pub energy_ev: f64,
    pub occupancy: f64,
    pub spin_type: String,
    pub irrep: String,
    pub purity_pct: f64,
    pub details: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct OrbitalIrrepReport {
    pub active_group: Option<String>,
    pub max_sym_err_angstrom: Option<f64>,
    pub geom_tol_angstrom: Option<f64>,
    pub purity_threshold_pct: Option<f64>,
    pub electronic_state_irrep: Option<String>,
    pub electronic_state_purity_pct: Option<f64>,
    pub count_summary: Vec<String>,
    pub orbitals: Vec<OrbitalIrrepEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct TwoElectronOrbitalIntegralResult {
    pub orb_i: usize,
    pub orb_j: usize,
    pub operator: String,
    pub coulomb_au: f64,
    pub coulomb_ev: f64,
    pub coulomb_kcal_mol: f64,
    pub exchange_au: f64,
    pub exchange_ev: f64,
    pub exchange_kcal_mol: f64,
    pub singlet_triplet_split_2k_ev: f64,
    pub exchange_to_coulomb_ratio: f64,
}

static ACTIVE_GRP_RE: OnceLock<Option<Regex>> = OnceLock::new();
static DET_GRP_RE: OnceLock<Option<Regex>> = OnceLock::new();
static PURITY_HDR_RE: OnceLock<Option<Regex>> = OnceLock::new();
static STATE_IRREP_RE: OnceLock<Option<Regex>> = OnceLock::new();
static ORB_ROW_RE: OnceLock<Option<Regex>> = OnceLock::new();
static COULOMB_RE: OnceLock<Option<Regex>> = OnceLock::new();
static EXCHANGE_RE: OnceLock<Option<Regex>> = OnceLock::new();

fn parse_irrep_table_rows(table_src: &str) -> Vec<OrbitalIrrepEntry> {
    let row_re = ORB_ROW_RE.get_or_init(|| {
        Regex::new(
            r"(?m)^[ \t]*(\d+)(?:\([ \t]*(\d+)\))?[ \t]+([-+\d.Ee]+)[ \t]+([-+\d.Ee]+)[ \t]+(A\+B|A|B)[ \t]+(\S+)[ \t]+([\d.]+)%[ \t]*([^\r\n]*)\r?$",
        )
        .ok()
    });
    let Some(re) = row_re.as_ref() else {
        return Vec::new();
    };
    let mut rows = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for cap in re.captures_iter(table_src) {
        let Ok(index) = cap[1].parse::<usize>() else {
            continue;
        };
        let beta_sub_index = cap.get(2).and_then(|m| m.as_str().parse::<usize>().ok());
        let Ok(energy_ev) = cap[3].parse::<f64>() else {
            continue;
        };
        let Ok(occupancy) = cap[4].parse::<f64>() else {
            continue;
        };
        let spin_type = cap[5].trim().to_string();
        let irrep = cap[6].trim().to_string();
        let Ok(purity_pct) = cap[7].parse::<f64>() else {
            continue;
        };
        let details = cap
            .get(8)
            .map(|m| m.as_str().trim())
            .filter(|s| !s.is_empty())
            .map(String::from);
        if seen.insert((index, spin_type.clone())) {
            rows.push(OrbitalIrrepEntry {
                index,
                beta_sub_index,
                energy_ev,
                occupancy,
                spin_type,
                irrep,
                purity_pct,
                details,
            });
        }
    }
    rows
}

/// Parse Multiwfn `2026.12.16+` Menu `6 -> 39` orbital and electronic-state irreducible
/// representation output (combining `stdout` state/summary metadata with optional `orbsym.txt`).
pub fn parse_orbital_irrep_report(stdout: &str, orbsym_txt: Option<&str>) -> OrbitalIrrepReport {
    let mut report = OrbitalIrrepReport::default();

    let active_re = ACTIVE_GRP_RE.get_or_init(|| {
        Regex::new(
            r"(?i)Active group:\s*([^\s,(]+)[,\s]+(?:\(\s*)?Max sym err\s*[:=]\s*([\d.]+)\s*A[,\s]+(?:geom\s+)?tol\s*[:=]\s*([\d.]+)\s*A",
        )
        .ok()
    });
    let det_re = DET_GRP_RE.get_or_init(|| {
        Regex::new(
            r"(?i)Determined orbital irreps under\s+(\S+)\s*\(purity threshold\s*=\s*([\d.]+)%\)",
        )
        .ok()
    });
    let pur_re =
        PURITY_HDR_RE.get_or_init(|| Regex::new(r"(?i)Purity threshold\s*[:=]\s*([\d.]+)%").ok());
    let state_re = STATE_IRREP_RE.get_or_init(|| {
        Regex::new(r"(?i)Electronic state irrep:\s*(\S+)\s*\(Purity\s*:\s*([\d.]+)%\)").ok()
    });

    for src in [orbsym_txt.unwrap_or(""), stdout] {
        if report.active_group.is_none() {
            if let Some(re) = active_re.as_ref() {
                if let Some(cap) = re.captures(src) {
                    report.active_group = Some(cap[1].trim().to_string());
                    report.max_sym_err_angstrom = cap[2].parse().ok();
                    report.geom_tol_angstrom = cap[3].parse().ok();
                }
            }
        }
        if let Some(re) = det_re.as_ref() {
            if let Some(cap) = re.captures(src) {
                if report.active_group.is_none() {
                    report.active_group = Some(cap[1].trim().to_string());
                }
                if report.purity_threshold_pct.is_none() {
                    report.purity_threshold_pct = cap[2].parse().ok();
                }
            }
        }
        if report.purity_threshold_pct.is_none() {
            if let Some(re) = pur_re.as_ref() {
                if let Some(cap) = re.captures(src) {
                    report.purity_threshold_pct = cap[1].parse().ok();
                }
            }
        }
    }

    if let Some(re) = state_re.as_ref() {
        if let Some(cap) = re.captures(stdout) {
            report.electronic_state_irrep = Some(cap[1].trim().to_string());
            report.electronic_state_purity_pct = cap[2].parse().ok();
        }
    }

    let mut in_summary = false;
    for raw_line in stdout.lines() {
        let line = raw_line.trim();
        if line.eq_ignore_ascii_case("Irrep orbital count summary:") {
            in_summary = true;
            continue;
        }
        if in_summary {
            if line.is_empty()
                || line.starts_with("Electronic state irrep:")
                || line.starts_with("Refresh the determined")
                || line.starts_with("----------")
            {
                if !report.count_summary.is_empty() || line.starts_with("Electronic state") {
                    in_summary = false;
                }
                continue;
            }
            report.count_summary.push(line.to_string());
        }
    }

    if let Some(txt) = orbsym_txt {
        report.orbitals = parse_irrep_table_rows(txt);
    }
    if report.orbitals.is_empty() {
        report.orbitals = parse_irrep_table_rows(stdout);
    }

    report
}

/// Parse Multiwfn `2026.12.21+` Menu `200 -> 17 -> 1` two-electron Coulomb `(ii|jj)` and
/// exchange `(ij|ij)` orbital integrals.
pub fn parse_two_electron_integrals(
    stdout: &str,
    orb_i: usize,
    orb_j: usize,
    operator: &str,
) -> Option<TwoElectronOrbitalIntegralResult> {
    let coul_re = COULOMB_RE.get_or_init(|| {
        Regex::new(
            r"(?is)Coulomb integral \(ii\|jj\):\s*([-+\d.Ee]+)\s*a\.u\.\s*\(\s*([-+\d.Ee]+)\s*eV,\s*([-+\d.Ee]+)\s*kcal/mol\)",
        )
        .ok()
    });
    let exch_re = EXCHANGE_RE.get_or_init(|| {
        Regex::new(
            r"(?is)Exchange integral \(ij\|ij\):\s*([-+\d.Ee]+)\s*a\.u\.\s*\(\s*([-+\d.Ee]+)\s*eV,\s*([-+\d.Ee]+)\s*kcal/mol\)",
        )
        .ok()
    });
    let c_cap = coul_re.as_ref()?.captures(stdout)?;
    let k_cap = exch_re.as_ref()?.captures(stdout)?;

    let coulomb_au = c_cap[1].parse::<f64>().ok()?;
    let coulomb_ev = c_cap[2].parse::<f64>().ok()?;
    let coulomb_kcal_mol = c_cap[3].parse::<f64>().ok()?;
    let exchange_au = k_cap[1].parse::<f64>().ok()?;
    let exchange_ev = k_cap[2].parse::<f64>().ok()?;
    let exchange_kcal_mol = k_cap[3].parse::<f64>().ok()?;
    let ratio = if coulomb_au.abs() > 1e-14 {
        exchange_au / coulomb_au
    } else {
        0.0
    };

    Some(TwoElectronOrbitalIntegralResult {
        orb_i,
        orb_j,
        operator: operator.to_string(),
        coulomb_au,
        coulomb_ev,
        coulomb_kcal_mol,
        exchange_au,
        exchange_ev,
        exchange_kcal_mol,
        singlet_triplet_split_2k_ev: 2.0 * exchange_ev,
        exchange_to_coulomb_ratio: ratio,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_irrep_closed_and_broken_symmetry() {
        let stdout = r#"
 Active group: D6h,  Max sym err:  0.00012 A  (tol=  0.0100 A)
 Determined orbital irreps under D6h (purity threshold = 75.00%):
    Orb(beta)      Ene(eV)     Occ     Type  Irrep  Purity  Details
 -----------------------------------------------------------------------------
      1           -284.540   1.00000    A    ?       67.8%  (2nd: B1u 32.2%)
     14            -18.564   1.00000    A    B1u     91.8%  (2nd: E1u 8.2%)
     21            -13.000   1.00000    A    E1g    100.0%
    104(   2)     -284.367   1.00000    B    ?       65.3%  (2nd: A1g 34.7%)
    122(  20)      -12.865   1.00000    B    E1g    100.0%
 Irrep orbital count summary:
 Alpha: 2A1g 2E1g 5E2g 1A2u 1B1u 1B2u 5E1u 4?
 Beta: 2A1g 1E1g 5E2g 1A2u 1B1u 1B2u 5E1u 4?
 Electronic state irrep: 2E1g (Purity: 99.48%)
"#;
        let rep = parse_orbital_irrep_report(stdout, None);
        assert_eq!(rep.active_group.as_deref(), Some("D6h"));
        assert_eq!(rep.electronic_state_irrep.as_deref(), Some("2E1g"));
        assert_eq!(rep.electronic_state_purity_pct, Some(99.48));
        assert_eq!(rep.count_summary.len(), 2);
        assert_eq!(rep.orbitals.len(), 5);
        assert_eq!(rep.orbitals[0].irrep, "?");
        assert_eq!(rep.orbitals[0].details.as_deref(), Some("(2nd: B1u 32.2%)"));
        assert_eq!(rep.orbitals[3].index, 104);
        assert_eq!(rep.orbitals[3].beta_sub_index, Some(2));
        assert_eq!(rep.orbitals[3].spin_type, "B");
    }

    #[test]
    fn test_parse_two_electron_integrals() {
        let stdout = r#"
 Calculating...
 Coulomb integral (ii|jj):
     0.1362689075 a.u. (     3.708066 eV,      85.5101 kcal/mol)
 Exchange integral (ij|ij):
     0.0078130187 a.u. (     0.212603 eV,       4.9027 kcal/mol)
"#;
        let res = parse_two_electron_integrals(stdout, 84, 85, "1/r12");
        assert!(res.is_some());
        let r = res.unwrap_or_else(|| unreachable!());
        assert_eq!(r.orb_i, 84);
        assert_eq!(r.orb_j, 85);
        assert!((r.coulomb_ev - 3.708066).abs() < 1e-6);
        assert!((r.exchange_ev - 0.212603).abs() < 1e-6);
        assert!((r.singlet_triplet_split_2k_ev - 0.425206).abs() < 1e-6);
    }
}
