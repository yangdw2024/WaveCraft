use std::io::BufRead;

use super::*;

pub(super) fn parse_wfn_stream<R: BufRead>(
    reader: R,
) -> (Vec<Atom3D>, WavefunctionSummary, Vec<OrbitalInfo>) {
    let mut summary = WavefunctionSummary::default();
    let mut atoms = Vec::new();
    let mut orbitals = Vec::new();

    let re_atom = cached_re!(
        r"^\s*([A-Za-z]{1,2})\s+\d+\s+\(CENTRE\s+\d+\)\s+([-+]?\d+\.?\d*(?:[eEdD][-+]?\d+)?)\s+([-+]?\d+\.?\d*(?:[eEdD][-+]?\d+)?)\s+([-+]?\d+\.?\d*(?:[eEdD][-+]?\d+)?)\s+CHARGE\s*=\s*([-+]?\d+\.?\d*)"
    );

    let re_mo = cached_re!(
        r"^\s*MO\s+(\d+)\s+(?:MO\s+[\d.]+\s+)?OCC\s+NO\s*=\s*([-+]?\d+\.?\d*)\s+ORB\.\s*ENERGY\s*=\s*([-+]?\d+\.?\d*(?:[eEdD][-+]?\d+)?)"
    );

    let re_energy = cached_re!(r"TOTAL\s+ENERGY\s*=\s*([-+]?\d+\.?\d*(?:[eEdD][-+]?\d+)?)");

    for line in LossyLines::new(reader) {
        if line.contains("MOL ORBITALS") && line.contains("NUCLEI") {
            let parts: Vec<&str> = line.split_whitespace().collect();
            for i in 0..parts.len() {
                if parts[i] == "NUCLEI" && i > 0 {
                    summary.num_atoms = parts[i - 1].parse().ok();
                } else if parts[i] == "PRIMITIVES" && i > 0 {
                    summary.num_gtfs = parts[i - 1].parse().ok();
                }
            }
        } else if let Some(caps) = re_atom.captures(&line) {
            let sym = &caps[1];
            let x_bohr = caps[2]
                .replace(['d', 'D'], "e")
                .parse::<f64>()
                .unwrap_or(0.0);
            let y_bohr = caps[3]
                .replace(['d', 'D'], "e")
                .parse::<f64>()
                .unwrap_or(0.0);
            let z_bohr = caps[4]
                .replace(['d', 'D'], "e")
                .parse::<f64>()
                .unwrap_or(0.0);
            let x = x_bohr * BOHR_TO_ANGSTROM;
            let y = y_bohr * BOHR_TO_ANGSTROM;
            let z = z_bohr * BOHR_TO_ANGSTROM;
            let atom = make_atom(atoms.len() + 1, sym, x, y, z);
            // WFN "CHARGE =" is the nuclear / ECP effective core charge Z_eff, NOT atomic partial charge.
            // Accumulate ECP core electrons (Z - Z_eff) into summary instead of polluting Atom3D.charge.
            if let Ok(z_eff) = caps[5].parse::<f64>() {
                if atom.atomic_number > 0 && z_eff.is_finite() {
                    let core = (atom.atomic_number as f64 - z_eff).round();
                    if core >= 1.0 {
                        *summary.core_electrons.get_or_insert(0) += core as usize;
                    }
                }
            }
            atoms.push(atom);
        } else if let Some(caps) = re_mo.captures(&line) {
            let idx = caps[1].parse::<usize>().unwrap_or(orbitals.len() + 1);
            let occ = caps[2].parse::<f64>().unwrap_or(0.0);
            let energy_au = caps[3]
                .replace(['d', 'D'], "e")
                .parse::<f64>()
                .unwrap_or(0.0);
            let energy_ev = energy_au * HARTREE_TO_EV;
            let spin_type = if occ > 1.5 { "A+B" } else { "Alpha" };
            orbitals.push(OrbitalInfo {
                index: idx,
                energy_hartree: energy_au,
                energy_ev,
                occupancy: occ,
                spin_type: spin_type.to_string(),
                label: None,
            });
        } else if let Some(caps) = re_energy.captures(&line) {
            summary.total_energy_hartree = caps[1].replace(['d', 'D'], "e").parse::<f64>().ok();
        }
    }

    // Detect UHF split in .wfn (when orbitals drop back in energy from Alpha to Beta)
    if orbitals.iter().all(|o| o.occupancy <= 1.05) && orbitals.len() >= 2 {
        let mut split_idx: Option<usize> = None;
        for i in 1..orbitals.len() {
            if orbitals[i].energy_hartree + 0.5 < orbitals[i - 1].energy_hartree {
                split_idx = Some(i);
                break;
            }
        }
        if let Some(sp) = split_idx {
            for (i, orb) in orbitals.iter_mut().enumerate() {
                orb.spin_type = if i < sp {
                    "Alpha".to_string()
                } else {
                    "Beta".to_string()
                };
            }
            summary.is_unrestricted = Some(true);
            summary.wavefunction_type = Some("UHF/UKS".to_string());
        }
    }

    if !orbitals.is_empty() {
        let total_ele: f64 = orbitals.iter().map(|o| o.occupancy).sum();
        if total_ele > 0.0 {
            summary.num_electrons = Some(total_ele);
        }
        assign_orbital_labels(&mut orbitals);
        enrich_homo_lumo(&mut summary, &orbitals);
    }
    summary.num_atoms = Some(atoms.len());
    summary.formula = Some(compute_formula(&atoms));

    (atoms, summary, orbitals)
}

fn parse_wfx_direct(content: &str) -> (Vec<Atom3D>, WavefunctionSummary, Vec<OrbitalInfo>) {
    let mut summary = WavefunctionSummary::default();

    let extract_tag = |tag: &str| -> Option<String> {
        let open = format!("<{tag}>");
        let close = format!("</{tag}>");
        if let Some(start) = content.find(&open) {
            if let Some(end) = content[start..].find(&close) {
                return Some(content[start + open.len()..start + end].trim().to_string());
            }
        }
        None
    };

    if let Some(t) = extract_tag("Title") {
        summary.title = Some(t);
    }
    if let Some(s) = extract_tag("Number of Nuclei").and_then(|s| s.parse().ok()) {
        summary.num_atoms = Some(s);
    }
    if let Some(s) = extract_tag("Number of Electrons").and_then(|s| s.parse().ok()) {
        summary.num_electrons = Some(s);
    }
    if let Some(s) = extract_tag("Number of Alpha Electrons").and_then(|s| s.parse().ok()) {
        summary.alpha_electrons = Some(s);
    }
    if let Some(s) = extract_tag("Number of Beta Electrons").and_then(|s| s.parse().ok()) {
        summary.beta_electrons = Some(s);
    }
    if let Some(s) = extract_tag("Number of Core Electrons").and_then(|s| s.parse().ok()) {
        summary.core_electrons = Some(s);
    }
    if let Some(s) = extract_tag("Energy = T + Vne + Vee + Vnn").and_then(|s| s.parse().ok()) {
        summary.total_energy_hartree = Some(s);
    } else if let Some(s) = extract_tag("Total Energy").and_then(|s| s.parse().ok()) {
        summary.total_energy_hartree = Some(s);
    }

    let mut names = Vec::new();
    if let Some(n_text) = extract_tag("Nuclear Names") {
        for tok in n_text.split_whitespace() {
            let sym = tok.trim_end_matches(|c: char| c.is_ascii_digit());
            names.push(sym.to_string());
        }
    }

    let mut coords_bohr = Vec::new();
    if let Some(c_text) = extract_tag("Nuclear Cartesian Coordinates") {
        for tok in c_text.split_whitespace() {
            if let Ok(v) = tok.replace(['D', 'd'], "e").parse::<f64>() {
                coords_bohr.push(v);
            }
        }
    }

    let mut atoms = Vec::new();
    let num = names.len().min(coords_bohr.len() / 3);
    for i in 0..num {
        let sym = &names[i];
        let x = coords_bohr[i * 3] * BOHR_TO_ANGSTROM;
        let y = coords_bohr[i * 3 + 1] * BOHR_TO_ANGSTROM;
        let z = coords_bohr[i * 3 + 2] * BOHR_TO_ANGSTROM;
        atoms.push(make_atom(i + 1, sym, x, y, z));
    }

    let mut energies: Vec<f64> = Vec::new();
    if let Some(e_text) = extract_tag("Molecular Orbital Energies") {
        for tok in e_text.split_whitespace() {
            if let Ok(v) = tok.replace(['D', 'd'], "e").parse::<f64>() {
                energies.push(v);
            }
        }
    }
    let mut occs: Vec<f64> = Vec::new();
    if let Some(o_text) = extract_tag("Molecular Orbital Occupation Numbers") {
        for tok in o_text.split_whitespace() {
            if let Ok(v) = tok.replace(['D', 'd'], "e").parse::<f64>() {
                occs.push(v);
            }
        }
    }
    let mut spins: Vec<String> = Vec::new();
    if let Some(s_text) = extract_tag("Molecular Orbital Spin Types") {
        for line in s_text.lines() {
            let t = line.trim();
            if t.is_empty() {
                continue;
            }
            let lower = t.to_lowercase();
            if lower.contains("alpha") && lower.contains("beta") {
                spins.push("A+B".to_string());
            } else if lower.contains("beta") {
                spins.push("Beta".to_string());
            } else {
                spins.push("Alpha".to_string());
            }
        }
    }

    let mut orbitals = Vec::new();
    for (idx, &eh) in energies.iter().enumerate() {
        let occ = occs.get(idx).copied().unwrap_or(0.0);
        let spin = spins.get(idx).cloned().unwrap_or_else(|| {
            if occ > 1.5 {
                "A+B".to_string()
            } else {
                "Alpha".to_string()
            }
        });
        orbitals.push(OrbitalInfo {
            index: idx + 1,
            energy_hartree: eh,
            energy_ev: eh * HARTREE_TO_EV,
            occupancy: occ,
            spin_type: spin,
            label: None,
        });
    }

    if !orbitals.is_empty() {
        let unrestricted = orbitals.iter().any(|o| o.spin_type == "Beta");
        summary.is_unrestricted = Some(unrestricted);
        summary.wavefunction_type = Some(if unrestricted {
            "UHF/UKS".to_string()
        } else {
            "RHF/RKS".to_string()
        });
        assign_orbital_labels(&mut orbitals);
        enrich_homo_lumo(&mut summary, &orbitals);
    }

    summary.num_atoms = Some(atoms.len());
    summary.formula = Some(compute_formula(&atoms));

    (atoms, summary, orbitals)
}

pub(super) fn parse_wfx_stream<R: BufRead>(
    reader: R,
) -> (Vec<Atom3D>, WavefunctionSummary, Vec<OrbitalInfo>) {
    // Skip the bulky <Molecular Orbital Primitive Coefficients> body while continuing to
    // read trailing metadata sections such as <Energy = T + Vne + Vee + Vnn>.
    let mut content = String::new();
    let mut skip_mo_coeffs = false;
    let mut kept_lines = 0usize;
    for l in LossyLines::new(reader) {
        if l.contains("<Molecular Orbital Primitive Coefficients>") {
            skip_mo_coeffs = true;
            continue;
        }
        if skip_mo_coeffs {
            if l.contains("</Molecular Orbital Primitive Coefficients>") {
                skip_mo_coeffs = false;
            }
            continue;
        }
        if kept_lines < 20_000 {
            content.push_str(&l);
            content.push('\n');
            kept_lines += 1;
        }
    }
    parse_wfx_direct(&content)
}

pub(super) fn parse_molden_stream<R: BufRead>(
    reader: R,
) -> (Vec<Atom3D>, WavefunctionSummary, Vec<OrbitalInfo>) {
    let mut summary = WavefunctionSummary::default();
    let mut section = "";
    let mut is_au = true;
    let mut atoms = Vec::new();
    let mut orbitals: Vec<OrbitalInfo> = Vec::new();

    let mut in_mo = false;
    let mut seen_mo_header = false;
    let mut in_mo_coeffs = false;
    let mut cur_eh = 0.0f64;
    let mut cur_occ = 0.0f64;
    let mut cur_spin = "Alpha".to_string();

    let flush_mo = |orbitals: &mut Vec<OrbitalInfo>, eh: f64, occ: f64, spin: &str| {
        let idx = orbitals.len() + 1;
        let spin_out = if occ > 1.5 {
            "A+B".to_string()
        } else {
            spin.to_string()
        };
        orbitals.push(OrbitalInfo {
            index: idx,
            energy_hartree: eh,
            energy_ev: eh * HARTREE_TO_EV,
            occupancy: occ,
            spin_type: spin_out,
            label: None,
        });
    };

    for line in LossyLines::new(reader) {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if trimmed.starts_with('[') {
            if in_mo && seen_mo_header {
                flush_mo(&mut orbitals, cur_eh, cur_occ, &cur_spin);
                seen_mo_header = false;
                in_mo_coeffs = false;
            }
            let upper = trimmed.to_ascii_uppercase();
            if upper.starts_with("[ATOMS]") {
                section = "atoms";
                is_au = upper.contains("AU");
                in_mo = false;
            } else if upper.starts_with("[TITLE]") {
                section = "title";
                in_mo = false;
            } else if upper.starts_with("[MO]") {
                section = "mo";
                in_mo = true;
            } else {
                section = "other";
                in_mo = false;
            }
            continue;
        }

        if section == "title" && summary.title.is_none() {
            summary.title = Some(trimmed.to_string());
        } else if section == "atoms" {
            let parts: Vec<&str> = trimmed.split_whitespace().collect();
            if parts.len() >= 6 {
                let sym = parts[0];
                let scale = if is_au { BOHR_TO_ANGSTROM } else { 1.0 };
                if let (Ok(x), Ok(y), Ok(z)) = (
                    parts[3].replace(['D', 'd'], "E").parse::<f64>(),
                    parts[4].replace(['D', 'd'], "E").parse::<f64>(),
                    parts[5].replace(['D', 'd'], "E").parse::<f64>(),
                ) {
                    atoms.push(make_atom(
                        atoms.len() + 1,
                        sym,
                        x * scale,
                        y * scale,
                        z * scale,
                    ));
                }
            }
        } else if in_mo {
            let lower = trimmed.to_ascii_lowercase();
            if lower.starts_with("sym=") {
                if seen_mo_header && in_mo_coeffs {
                    flush_mo(&mut orbitals, cur_eh, cur_occ, &cur_spin);
                }
                seen_mo_header = true;
                in_mo_coeffs = false;
                cur_eh = 0.0;
                cur_occ = 0.0;
                cur_spin = "Alpha".to_string();
            } else if lower.starts_with("ene=") {
                if seen_mo_header && in_mo_coeffs {
                    flush_mo(&mut orbitals, cur_eh, cur_occ, &cur_spin);
                    cur_occ = 0.0;
                    cur_spin = "Alpha".to_string();
                }
                seen_mo_header = true;
                in_mo_coeffs = false;
                if let Some((_, v)) = trimmed.split_once('=') {
                    cur_eh = v
                        .trim()
                        .replace(['D', 'd'], "E")
                        .parse::<f64>()
                        .unwrap_or(0.0);
                }
            } else if lower.starts_with("spin=") {
                if let Some((_, v)) = trimmed.split_once('=') {
                    cur_spin = if v.trim().eq_ignore_ascii_case("beta") {
                        "Beta".to_string()
                    } else {
                        "Alpha".to_string()
                    };
                }
            } else if lower.starts_with("occup=") {
                if let Some((_, v)) = trimmed.split_once('=') {
                    cur_occ = v
                        .trim()
                        .replace(['D', 'd'], "E")
                        .parse::<f64>()
                        .unwrap_or(0.0);
                }
            } else if seen_mo_header {
                in_mo_coeffs = true;
            }
        }
    }
    if in_mo && seen_mo_header {
        flush_mo(&mut orbitals, cur_eh, cur_occ, &cur_spin);
    }

    if !orbitals.is_empty() {
        let total_ele: f64 = orbitals.iter().map(|o| o.occupancy).sum();
        if total_ele > 0.0 {
            summary.num_electrons = Some(total_ele);
        }
        let unrestricted = orbitals.iter().any(|o| o.spin_type == "Beta");
        summary.is_unrestricted = Some(unrestricted);
        summary.wavefunction_type = Some(if unrestricted {
            "UHF/UKS".to_string()
        } else {
            "RHF/RKS".to_string()
        });
        assign_orbital_labels(&mut orbitals);
        enrich_homo_lumo(&mut summary, &orbitals);
    }

    summary.num_atoms = Some(atoms.len());
    summary.formula = Some(compute_formula(&atoms));
    (atoms, summary, orbitals)
}
