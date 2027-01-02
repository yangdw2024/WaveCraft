use super::super::*;
use std::collections::BTreeMap;

pub fn parse_orbitals(output: &str) -> Vec<OrbitalInfo> {
    // 1. Restricted format (Multiwfn 3.8):
    //    Orb:    13 Ene(au/eV):  -0.296447   -8.0667 Occ: 2.000000 Type:A+B
    let re_restricted = cached_re!(
        r"Orb:\s*(\d+)\s+Ene\(au/eV\):\s*([-+\d.Ee]+)\s+([-+\d.Ee]+)\s+Occ:\s*([-+\d.Ee]+)\s+Type:\s*(\S+)"
    );

    // 2. Unrestricted format (Multiwfn 3.8):
    //    5          E(au/eV):    -0.11244      -3.0597 Occ: 1.000000 Typ: A
    //   25 (     4) E(au/eV):    -0.39259     -10.6828 Occ: 1.000000 Typ: B
    let re_unrestricted = cached_re!(
        r"(?m)^\s*(\d+)\s*(?:\(\s*\d+\s*\))?\s+E(?:ne)?\(au/eV\):\s*([-+\d.Ee]+)\s+([-+\d.Ee]+)\s+Occ:\s*([-+\d.Ee]+)\s+Typ(?:e)?:\s*(\S+)"
    );

    let normalize_spin = |raw_spin: &str| -> String {
        match raw_spin.trim().to_uppercase().as_str() {
            "A" | "ALPHA" => "Alpha".to_string(),
            "B" | "BETA" => "Beta".to_string(),
            "A+B" | "AB" | "ALPHA+BETA" => "A+B".to_string(),
            other => other.to_string(),
        }
    };

    let mut raw: Vec<OrbitalInfo> = Vec::new();
    for caps in re_restricted.captures_iter(output) {
        let index = caps[1].parse::<usize>().unwrap_or(0);
        let energy_hartree = caps[2].parse::<f64>().unwrap_or(0.0);
        let energy_ev = caps[3].parse::<f64>().unwrap_or(0.0);
        let occupancy = caps[4].parse::<f64>().unwrap_or(0.0);
        let spin_type = normalize_spin(&caps[5]);
        if index > 0 {
            raw.push(OrbitalInfo {
                index,
                energy_hartree,
                energy_ev,
                occupancy,
                spin_type,
                label: None,
            });
        }
    }

    if raw.is_empty() {
        for caps in re_unrestricted.captures_iter(output) {
            let index = caps[1].parse::<usize>().unwrap_or(0);
            let energy_hartree = caps[2].parse::<f64>().unwrap_or(0.0);
            let energy_ev = caps[3].parse::<f64>().unwrap_or(0.0);
            let occupancy = caps[4].parse::<f64>().unwrap_or(0.0);
            let spin_type = normalize_spin(&caps[5]);
            if index > 0 {
                raw.push(OrbitalInfo {
                    index,
                    energy_hartree,
                    energy_ev,
                    occupancy,
                    spin_type,
                    label: None,
                });
            }
        }
    }

    // Deduplicate by index + spin_type
    let mut dedup: Vec<OrbitalInfo> = Vec::new();
    for item in raw {
        if !dedup
            .iter()
            .any(|x| x.index == item.index && x.spin_type == item.spin_type)
        {
            dedup.push(item);
        }
    }

    assign_orbital_labels(&mut dedup);
    dedup
}

pub fn parse_charges(output: &str) -> Vec<ChargeEntry> {
    let patterns = [
        cached_re!(r"(?i)Atom\s+(\d+)\(([A-Za-z]+)\s*\).*?Net charge:\s*([-+\d.]+)"),
        cached_re!(r"(?i)Atom\s+(\d+)\(([A-Za-z]+)\s*\).*?Atomic charge:\s*([-+\d.]+)"),
        cached_re!(r"(?m)^\s*Atom\s+(\d+)\(([A-Za-z]+)\s*\):\s+([-+\d.]+)"),
        cached_re!(
            r"(?i)(?:Hirshfeld|ADCH|CM5|CHELPG|MK|RESP|MBIS|Becke|Gasteiger|AIM)\s+(?:atomic\s+)?charge\s+of\s+atom\s+(\d+)\(([A-Za-z]+)\s*\)\s+is\s+([-+\d.]+)"
        ),
        cached_re!(r"(?m)^\s*(\d+)\(([A-Za-z]+)\s*\)\s+([-+\d.]+)\s*$"),
        // Multiwfn 2026.12+ AM1-BCC / ABCG2 summary table:
        //   1(C )   11   -0.153443   0.267900   0.114457
        cached_re!(r"(?m)^\s*(\d+)\(([A-Za-z]+)\s*\)\s+\d+\s+[-+\d.]+\s+[-+\d.]+\s+([-+\d.]+)\s*$"),
        // Multiwfn UKS 5-column Mulliken/Lowdin summary (without .chg):
        //   Atom    1(C )  Alpha:   3.1234  Beta:   2.9876  Net:  -0.1110
        cached_re!(
            r"(?i)Atom\s+(\d+)\(([A-Za-z]+)\s*\)\s+Alpha:\s*[-+\d.]+\s+Beta:\s*[-+\d.]+\s+(?:Net|Charge|Total).*?([-+\d.]+)"
        ),
        cached_re!(
            r"(?m)^\s*(\d+)\(([A-Za-z]+)\s*\)\s+[-+\d.]+\s+[-+\d.]+\s+[-+\d.]+\s+([-+\d.]+)\s*$"
        ),
        cached_re!(r"(?m)^\s*(\d+)\s+([A-Za-z]{1,3})\s+([-+\d.]+)\s*$"),
    ];

    for pat in &patterns {
        let mut found: BTreeMap<usize, ChargeEntry> = BTreeMap::new();
        for caps in pat.captures_iter(output) {
            if let (Ok(idx), Ok(val)) = (caps[1].parse::<usize>(), caps[3].parse::<f64>()) {
                if val.abs() <= 50.0 {
                    found.insert(
                        idx,
                        ChargeEntry {
                            index: idx,
                            element: caps[2].trim().to_string(),
                            charge: val,
                        },
                    );
                }
            }
        }
        if !found.is_empty() {
            return found.into_values().collect();
        }
    }
    Vec::new()
}

pub fn parse_chg_file(content: &str) -> Vec<ChargeEntry> {
    let mut res = Vec::new();
    for (i, line) in content.lines().enumerate() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() >= 5 {
            // Standard Multiwfn .chg format: Elem X Y Z Charge
            if let Ok(chg) = parts[4].parse::<f64>() {
                res.push(ChargeEntry {
                    index: i + 1,
                    element: parts[0].to_string(),
                    charge: chg,
                });
                continue;
            }
        }
        if parts.len() >= 3 {
            if let (Ok(idx), Ok(chg)) = (parts[0].parse::<usize>(), parts[2].parse::<f64>()) {
                res.push(ChargeEntry {
                    index: idx,
                    element: parts[1].to_string(),
                    charge: chg,
                });
            }
        }
    }
    res
}

pub fn parse_bond_orders(output: &str) -> Vec<BondOrderEntry> {
    let mut entries = Vec::new();

    // Stop before Multiwfn's deprecated mixed alpha&beta density matrix table
    // ("simply ignore below output") which otherwise fools the closed-shell regex on UKS files.
    let clean_output = match output.find("Bond order from mixed alpha&beta density matrix") {
        Some(pos) => &output[..pos],
        None => output,
    };

    // 1. Unrestricted (UHF/UKS) Multiwfn Menu 9 (Mayer, Wiberg, Mulliken, Fuzzy):
    //   #    8:    5(C )    9(H ) Alpha:   0.228842 Beta:  0.001501 Total:  0.230343
    let re_uks = cached_re!(
        r"#\s*\d+:\s*(\d+)\(([A-Za-z]+)\s*\)\s+(\d+)\(([A-Za-z]+)\s*\):?\s+Alpha:\s*[-+\d.]+\s+Beta:\s*[-+\d.]+\s+Total:\s*([-+\d.]+)"
    );
    for caps in re_uks.captures_iter(clean_output) {
        if let (Ok(a1), Ok(a2), Ok(bo)) = (
            caps[1].parse::<usize>(),
            caps[3].parse::<usize>(),
            caps[5].parse::<f64>(),
        ) {
            entries.push(BondOrderEntry {
                atom1_index: a1,
                atom2_index: a2,
                atom1: format!("{}({})", a1, caps[2].trim()),
                atom2: format!("{}({})", a2, caps[4].trim()),
                bond_order: bo,
            });
        }
    }

    // 2. Closed-shell Multiwfn standard & Laplacian (LBO):
    //   #    1:         1(C )    2(H )    0.93327430
    //   #    1:    1(C )    2(H ):  0.826834
    if entries.is_empty() {
        let re1 = cached_re!(
            r"#\s*\d+:\s*(\d+)\(([A-Za-z]+)\s*\)\s+(\d+)\(([A-Za-z]+)\s*\):?\s+([-+\d.]+)"
        );
        for caps in re1.captures_iter(clean_output) {
            if let (Ok(a1), Ok(a2), Ok(bo)) = (
                caps[1].parse::<usize>(),
                caps[3].parse::<usize>(),
                caps[5].parse::<f64>(),
            ) {
                entries.push(BondOrderEntry {
                    atom1_index: a1,
                    atom2_index: a2,
                    atom1: format!("{}({})", a1, caps[2].trim()),
                    atom2: format!("{}({})", a2, caps[4].trim()),
                    bond_order: bo,
                });
            }
        }
    }

    if entries.is_empty() {
        // Multiwfn IBSI (Menu 9 -> 10):
        //    1(C )    2(H )  Dist:  1.0903   Int(dg_pair): 0.45052   IBSI: 0.66878
        let re_ibsi = cached_re!(
            r"(?m)^\s*(\d+)\(([A-Za-z]+)\s*\)\s+(\d+)\(([A-Za-z]+)\s*\)\s+Dist:\s*[-+\d.]+\s+Int\([^)]*\):\s*[-+\d.]+\s+IBSI:\s*([-+\d.]+)"
        );
        for caps in re_ibsi.captures_iter(output) {
            if let (Ok(a1), Ok(a2), Ok(bo)) = (
                caps[1].parse::<usize>(),
                caps[3].parse::<usize>(),
                caps[5].parse::<f64>(),
            ) {
                entries.push(BondOrderEntry {
                    atom1_index: a1,
                    atom2_index: a2,
                    atom1: format!("{}({})", a1, caps[2].trim()),
                    atom2: format!("{}({})", a2, caps[4].trim()),
                    bond_order: bo,
                });
            }
        }
    }

    if entries.is_empty() {
        let re2 =
            cached_re!(r"(?i)bond order\s+between\s+atom\s+(\d+)\s+and\s+(\d+).*?:\s*([-+\d.]+)");
        for caps in re2.captures_iter(output) {
            if let (Ok(a1), Ok(a2), Ok(bo)) = (
                caps[1].parse::<usize>(),
                caps[2].parse::<usize>(),
                caps[3].parse::<f64>(),
            ) {
                entries.push(BondOrderEntry {
                    atom1_index: a1,
                    atom2_index: a2,
                    atom1: format!("Atom {a1}"),
                    atom2: format!("Atom {a2}"),
                    bond_order: bo,
                });
            }
        }
    }

    entries.sort_by(|a, b| {
        b.bond_order
            .partial_cmp(&a.bond_order)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    entries
}

pub fn parse_orbital_composition(output: &str) -> Vec<OrbitalCompositionEntry> {
    let mut items = Vec::new();
    // Matches lines including negative Mulliken contributions (e.g. "-10.11 %")
    let re = cached_re!(r"(?m)^\s*(?:Atom\s+)?(\d+)\(([A-Za-z]+)\s*\)\s*[: ]\s*([-+]?[\d.]+)\s*%");
    for caps in re.captures_iter(output) {
        if let (Ok(idx), Ok(pct)) = (caps[1].parse::<usize>(), caps[3].parse::<f64>()) {
            items.push(OrbitalCompositionEntry {
                atom_index: idx,
                element: caps[2].trim().to_string(),
                percentage: pct,
                s_pct: None,
                p_pct: None,
                d_pct: None,
            });
        }
    }
    items.sort_by(|a, b| {
        b.percentage
            .partial_cmp(&a.percentage)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    items
}
