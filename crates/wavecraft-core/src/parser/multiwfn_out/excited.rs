use serde::{Deserialize, Serialize};

use super::esp_vmd::cap_f64_re;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ElectronHoleMetrics {
    pub excitation_energy_ev: Option<f64>,
    pub d_index_angstrom: Option<f64>,
    pub sr_index: Option<f64>,
    pub h_index_angstrom: Option<f64>,
    pub h_ct_angstrom: Option<f64>,
    pub t_index_angstrom: Option<f64>,
    pub hdi: Option<f64>,
    pub edi: Option<f64>,
    pub hole_rmsd_angstrom: Option<f64>,
    pub electron_rmsd_angstrom: Option<f64>,
    pub ghost_hunter_ev: Option<f64>,
}

pub fn parse_electron_hole_metrics(stdout: &str) -> ElectronHoleMetrics {
    ElectronHoleMetrics {
        excitation_energy_ev: cap_f64_re(
            cached_re!(r"(?i)Excitation energy of this state:\s*([-+\d.Ee]+)\s*eV"),
            stdout,
        ),
        d_index_angstrom: cap_f64_re(
            cached_re!(r"(?i)\bD index:\s*([-+\d.Ee]+)\s*Angstrom"),
            stdout,
        ),
        sr_index: cap_f64_re(
            cached_re!(r"(?i)\bSr index[^:]*:\s*([-+\d.Ee]+)"),
            stdout,
        ),
        h_index_angstrom: cap_f64_re(
            cached_re!(r"(?i)\bH index:\s*([-+\d.Ee]+)\s*Angstrom"),
            stdout,
        ),
        h_ct_angstrom: cap_f64_re(
            cached_re!(r"(?i)\bH_CT:\s*([-+\d.Ee]+)"),
            stdout,
        ),
        t_index_angstrom: cap_f64_re(
            cached_re!(r"(?i)\bt index:\s*([-+\d.Ee]+)\s*Angstrom"),
            stdout,
        ),
        hdi: cap_f64_re(
            cached_re!(r"(?i)Hole delocalization index \(HDI\):\s*([-+\d.Ee]+)"),
            stdout,
        ),
        edi: cap_f64_re(
            cached_re!(r"(?i)Electron delocalization index \(EDI\):\s*([-+\d.Ee]+)"),
            stdout,
        ),
        hole_rmsd_angstrom: cap_f64_re(
            cached_re!(r"(?i)RMSD of hole in X/Y/Z:.*?Norm:\s*([-+\d.Ee]+)\s*Angstrom"),
            stdout,
        ),
        electron_rmsd_angstrom: cap_f64_re(
            cached_re!(r"(?i)RMSD of electron in X/Y/Z:.*?Norm:\s*([-+\d.Ee]+)\s*Angstrom"),
            stdout,
        ),
        ghost_hunter_ev: cap_f64_re(
            cached_re!(r"(?i)Ghost-hunter index:\s*([-+\d.Ee]+)\s*eV"),
            stdout,
        ),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct NtoResult {
    pub eigenvalues: Vec<f64>,
    pub eigenvalue_sum: Option<f64>,
    pub dominant_weight_pct: Option<f64>,
}

pub fn parse_nto_eigenvalues(stdout: &str) -> NtoResult {
    let mut res = NtoResult::default();
    let re_sum = cached_re!(r"(?i)Sum of all eigenvalues:\s*([-+\d.Ee]+)");
    if let Some(pos) = stdout.find("The highest 10 eigenvalues of NTO pairs:") {
        let slice = &stdout[pos..];
        for line in slice.lines().skip(1) {
            let t = line.trim();
            if t.is_empty() || t.starts_with("Sum of all") {
                if let Some(sum) = cap_f64_re(re_sum, t) {
                    res.eigenvalue_sum = Some(sum);
                }
                if t.starts_with("Sum of all") {
                    break;
                }
                continue;
            }
            let vals: Vec<f64> = t
                .split_whitespace()
                .filter_map(|tok| tok.parse::<f64>().ok())
                .collect();
            if vals.is_empty() {
                break;
            }
            res.eigenvalues.extend(vals);
        }
    }
    if let Some(&first) = res.eigenvalues.first() {
        let denom = res
            .eigenvalue_sum
            .filter(|&s| s > 1e-6)
            .unwrap_or(1.0);
        res.dominant_weight_pct = Some((first / denom) * 100.0);
    }
    res
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct IfctFragment {
    pub index: usize,
    pub hole_pct: f64,
    pub electron_pct: f64,
    pub delta_population: f64,
    pub intra_redistribution: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct IfctResult {
    pub fragments: Vec<IfctFragment>,
    pub transfer_matrix: Vec<Vec<f64>>,
    pub intrinsic_ct_pct: Option<f64>,
    pub intrinsic_le_pct: Option<f64>,
    pub apparent_ct_pct: Option<f64>,
    pub apparent_le_pct: Option<f64>,
}

pub fn parse_ifct_result(stdout: &str, num_fragments: usize) -> IfctResult {
    let mut res = IfctResult::default();
    let mut frags: std::collections::BTreeMap<usize, IfctFragment> =
        std::collections::BTreeMap::new();

    let re_contrib = cached_re!(
        r"(?m)^\s*(\d+)\s+Hole:\s*([-+\d.]+)\s*%\s+Electron:\s*([-+\d.]+)\s*%"
    );
    for c in re_contrib.captures_iter(stdout) {
        if let (Ok(i), Ok(h), Ok(e)) = (
            c[1].parse::<usize>(),
            c[2].parse::<f64>(),
            c[3].parse::<f64>(),
        ) {
            let entry = frags.entry(i).or_insert_with(|| IfctFragment {
                index: i,
                ..Default::default()
            });
            entry.hole_pct = h;
            entry.electron_pct = e;
        }
    }

    let re_var = cached_re!(r"Variation of population number of fragment\s+(\d+):\s*([-+\d.Ee]+)");
    for c in re_var.captures_iter(stdout) {
        if let (Ok(i), Ok(v)) = (c[1].parse::<usize>(), c[2].parse::<f64>()) {
            frags
                .entry(i)
                .or_insert_with(|| IfctFragment {
                    index: i,
                    ..Default::default()
                })
                .delta_population = v;
        }
    }

    let re_intra =
        cached_re!(r"Intrafragment electron redistribution of fragment\s+(\d+):\s*([-+\d.Ee]+)");
    for c in re_intra.captures_iter(stdout) {
        if let (Ok(i), Ok(v)) = (c[1].parse::<usize>(), c[2].parse::<f64>()) {
            frags
                .entry(i)
                .or_insert_with(|| IfctFragment {
                    index: i,
                    ..Default::default()
                })
                .intra_redistribution = v;
        }
    }

    let n = num_fragments.max(frags.keys().copied().max().unwrap_or(0));
    let mut mat = vec![vec![0.0_f64; n]; n];
    for (&i, f) in &frags {
        if i >= 1 && i <= n {
            mat[i - 1][i - 1] = f.intra_redistribution;
        }
    }

    let re_pair = cached_re!(
        r"(?m)^\s*(\d+)\s*->\s*(\d+):\s*([-+\d.Ee]+)\s+\d+\s*<-\s*\d+:\s*([-+\d.Ee]+)"
    );
    for c in re_pair.captures_iter(stdout) {
        if let (Ok(i), Ok(j), Ok(fwd), Ok(rev)) = (
            c[1].parse::<usize>(),
            c[2].parse::<usize>(),
            c[3].parse::<f64>(),
            c[4].parse::<f64>(),
        ) {
            if i >= 1 && i <= n && j >= 1 && j <= n {
                mat[i - 1][j - 1] = fwd;
                mat[j - 1][i - 1] = rev;
            }
        }
    }

    res.fragments = frags.into_values().collect();
    res.transfer_matrix = mat;
    res.intrinsic_ct_pct = cap_f64_re(
        cached_re!(r"Intrinsic charge transfer percentage,\s*CT\(%\):\s*([-+\d.Ee]+)"),
        stdout,
    );
    res.intrinsic_le_pct = cap_f64_re(
        cached_re!(r"Intrinsic local excitation percentage,\s*LE\(%\):\s*([-+\d.Ee]+)"),
        stdout,
    );
    res.apparent_ct_pct = cap_f64_re(
        cached_re!(r"Apparent charge transfer percentage,\s*CT\(%\):\s*([-+\d.Ee]+)"),
        stdout,
    );
    res.apparent_le_pct = cap_f64_re(
        cached_re!(r"Apparent local excitation percentage,\s*LE\(%\):\s*([-+\d.Ee]+)"),
        stdout,
    );
    res
}
