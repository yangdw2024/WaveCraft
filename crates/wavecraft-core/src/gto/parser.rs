use std::f64::consts::PI;
use std::fs;
use std::io::BufReader;
use std::path::Path;

use crate::cube::{BOHR_TO_ANGSTROM, HARTREE_TO_EV};
use crate::parser::{canonical_qc_extension, decode_text_bytes, quick_inspect_file, LossyLines};

use super::harmonics::{
    expand_shell_function, norm_axial_gto, norm_cartesian_gto, renormalize_shell_contractions,
    shell_basis_count, shell_contraction_self_overlap,
};
use super::parser_wfn_wfx::{parse_wfn_zero_disk, parse_wfx_zero_disk};
use super::{
    bounds_angstrom_from_bohr, compute_mo_grid_box, GtoPrimitiveTerm, ZeroDiskMoBasisPayload,
};

pub(super) const MIN_PRIMITIVE_WEIGHT: f64 = 1e-10;

#[derive(Debug, Clone)]
struct ContractedShell {
    center_bohr: [f64; 3],
    shell_type: i32,
    exponents: Vec<f64>,
    coeffs: Vec<f64>,
    sp_p_coeffs: Vec<f64>,
}

struct RawMoldenShell {
    atom_1based: usize,
    stype_base: i32,
    exps: Vec<f64>,
    c1: Vec<f64>,
    c2: Vec<f64>,
}

/// Extract a zero-disk pre-normalized Cartesian GTO primitive list for `orbital_index` (1-based)
/// directly from `.fchk`/`.fch`, `.molden`/`.molden.input`, `.wfn`, or `.wfx`.
pub fn extract_zero_disk_mo_payload(
    path: &Path,
    orbital_index: usize,
    grid_quality: &str,
) -> Result<ZeroDiskMoBasisPayload, String> {
    if orbital_index == 0 {
        return Err("轨道序号必须从 1 开始".to_string());
    }
    if !path.is_file() {
        return Err(format!("波函数文件不存在: {}", path.display()));
    }
    let ext = canonical_qc_extension(path);
    let (_atoms, _summary, orbitals) = quick_inspect_file(path);
    let orb_meta = orbitals.iter().find(|o| o.index == orbital_index).cloned();

    match ext.as_str() {
        "fch" | "fchk" => parse_fchk_zero_disk(path, orbital_index, grid_quality, orb_meta.as_ref()),
        "molden" => parse_molden_zero_disk(path, orbital_index, grid_quality, orb_meta.as_ref()),
        "wfn" => parse_wfn_zero_disk(path, orbital_index, grid_quality, orb_meta.as_ref()),
        "wfx" => parse_wfx_zero_disk(path, orbital_index, grid_quality, orb_meta.as_ref()),
        other => Err(format!(
            "零落盘 WebGPU 轨道引擎仅支持包含完整 GTO 基组/原函数的 .fchk/.fch/.molden(.input)/.wfn/.wfx 文件（当前格式: .{other}）"
        )),
    }
}

fn assemble_contracted_primitives(
    shells: &[ContractedShell],
    mo_coeffs: &[f64],
    is_orca_molden: bool,
) -> Result<Vec<GtoPrimitiveTerm>, String> {
    let total_basis: usize = shells
        .iter()
        .map(|s| shell_basis_count(s.shell_type))
        .collect::<Result<Vec<_>, _>>()?
        .into_iter()
        .sum();

    if mo_coeffs.len() < total_basis {
        return Err(format!(
            "MO 系数数量 ({}) 少于基函数总数 ({total_basis})，请确认波函数文件包含有效的非全零 MO 系数矩阵",
            mo_coeffs.len()
        ));
    }

    let mut out = Vec::new();
    let mut mu_cursor = 0usize;
    for shell in shells {
        let n_funcs = shell_basis_count(shell.shell_type)?;
        let l_abs = shell.shell_type.unsigned_abs() as u8;
        let mut s_coeffs = shell.coeffs.clone();
        if shell.shell_type == -1 {
            renormalize_shell_contractions(&shell.exponents, &mut s_coeffs, 0);
        } else {
            renormalize_shell_contractions(&shell.exponents, &mut s_coeffs, l_abs);
        }
        let mut sp_p = shell.sp_p_coeffs.clone();
        if shell.shell_type == -1 {
            renormalize_shell_contractions(&shell.exponents, &mut sp_p, 1);
        }

        for f_idx in 0..n_funcs {
            let c_mo = mo_coeffs[mu_cursor + f_idx];
            if c_mo.abs() < MIN_PRIMITIVE_WEIGHT {
                continue;
            }
            let terms = expand_shell_function(shell.shell_type, f_idx, is_orca_molden);
            let radial_coeffs = if shell.shell_type == -1 && f_idx > 0 {
                &sp_p
            } else {
                &s_coeffs
            };
            let l_func: u8 = if shell.shell_type == -1 {
                if f_idx == 0 {
                    0
                } else {
                    1
                }
            } else {
                l_abs
            };

            for (&alpha, &d_k) in shell.exponents.iter().zip(radial_coeffs.iter()) {
                if alpha <= 0.0 || d_k.abs() < 1e-14 {
                    continue;
                }
                for term in &terms {
                    let norm = if term.use_axial_norm {
                        norm_axial_gto(alpha, l_func)
                    } else {
                        norm_cartesian_gto(alpha, term.lx, term.ly, term.lz)
                    };
                    let w = c_mo * d_k * term.weight * norm;
                    if w.abs() >= MIN_PRIMITIVE_WEIGHT {
                        out.push(GtoPrimitiveTerm {
                            center_bohr: [
                                shell.center_bohr[0] as f32,
                                shell.center_bohr[1] as f32,
                                shell.center_bohr[2] as f32,
                            ],
                            alpha: alpha as f32,
                            lx: term.lx,
                            ly: term.ly,
                            lz: term.lz,
                            coeff: w as f32,
                        });
                    }
                }
            }
        }
        mu_cursor += n_funcs;
    }

    if out.is_empty() {
        return Err(
            "所选分子轨道有效展开系数全为 0（可能为截断测试桩或空轨道），请改用完整波函数文件"
                .to_string(),
        );
    }
    Ok(out)
}

pub(super) fn finalize_payload(
    orbital_index: usize,
    source_format: &str,
    grid_quality: &str,
    atoms_bohr: &[[f64; 3]],
    primitives: Vec<GtoPrimitiveTerm>,
    fallback_meta: (Option<String>, f64, f64, String),
    orb_meta: Option<&crate::parser::OrbitalInfo>,
) -> ZeroDiskMoBasisPayload {
    let (dims, origin_bohr, step_bohr) = compute_mo_grid_box(atoms_bohr, grid_quality);
    let (origin_angstrom, step_angstrom, bounds_angstrom) =
        bounds_angstrom_from_bohr(dims, origin_bohr, step_bohr);
    let (fb_label, fb_eh, fb_occ, fb_spin) = fallback_meta;
    let energy_hartree = orb_meta.map(|o| o.energy_hartree).unwrap_or(fb_eh);
    let energy_ev = orb_meta
        .map(|o| o.energy_ev)
        .unwrap_or(energy_hartree * HARTREE_TO_EV);
    let occupancy = orb_meta.map(|o| o.occupancy).unwrap_or(fb_occ);
    let spin_type = orb_meta.map(|o| o.spin_type.clone()).unwrap_or(fb_spin);
    let orbital_label = orb_meta.and_then(|o| o.label.clone()).or(fb_label);
    let num_primitives = primitives.len();

    ZeroDiskMoBasisPayload {
        orbital_index,
        orbital_label,
        energy_hartree,
        energy_ev,
        occupancy,
        spin_type,
        source_format: source_format.to_string(),
        num_atoms: atoms_bohr.len(),
        num_primitives,
        grid_quality: grid_quality.to_string(),
        grid_dims: dims,
        origin_bohr,
        step_bohr,
        origin_angstrom,
        step_angstrom,
        bounds_angstrom,
        primitives,
    }
}

fn read_fchk_int_block<I: Iterator<Item = String>>(lines: &mut I, count: usize) -> Vec<i32> {
    let mut out = Vec::with_capacity(count.min(65536));
    while out.len() < count {
        let Some(l) = lines.next() else { break };
        let prev = out.len();
        for tok in l.split_whitespace() {
            if let Ok(v) = tok.parse::<i32>() {
                out.push(v);
                if out.len() == count {
                    break;
                }
            }
        }
        if out.len() == prev {
            break;
        }
    }
    out
}

fn read_fchk_real_block<I: Iterator<Item = String>>(lines: &mut I, count: usize) -> Vec<f64> {
    let mut out = Vec::with_capacity(count.min(65536));
    while out.len() < count {
        let Some(l) = lines.next() else { break };
        let prev = out.len();
        for tok in l.split_whitespace() {
            if let Ok(v) = tok.replace(['D', 'd'], "E").parse::<f64>() {
                out.push(if v.is_finite() { v } else { 0.0 });
                if out.len() == count {
                    break;
                }
            }
        }
        if out.len() == prev {
            break;
        }
    }
    out
}

fn read_fchk_real_subslice<I: Iterator<Item = String>>(
    lines: &mut I,
    total_count: usize,
    start_idx: usize,
    slice_len: usize,
) -> Vec<f64> {
    let mut out = Vec::with_capacity(slice_len);
    let end_idx = start_idx.saturating_add(slice_len);
    let mut seen = 0usize;
    while seen < total_count {
        let Some(l) = lines.next() else { break };
        let prev_seen = seen;
        for tok in l.split_whitespace() {
            if let Ok(v) = tok.replace(['D', 'd'], "E").parse::<f64>() {
                if seen >= start_idx && seen < end_idx {
                    out.push(if v.is_finite() { v } else { 0.0 });
                }
                seen += 1;
                if seen >= total_count {
                    break;
                }
            }
        }
        if seen == prev_seen {
            break;
        }
    }
    out
}

fn parse_fchk_header_count(line: &str) -> usize {
    line.split_whitespace()
        .last()
        .and_then(|s| s.parse::<usize>().ok())
        .unwrap_or(0)
}

fn parse_fchk_zero_disk(
    path: &Path,
    orbital_index: usize,
    grid_quality: &str,
    orb_meta: Option<&crate::parser::OrbitalInfo>,
) -> Result<ZeroDiskMoBasisPayload, String> {
    let file = fs::File::open(path).map_err(|e| format!("无法读取 FCHK 文件: {e}"))?;
    let mut lines = LossyLines::new(BufReader::with_capacity(128 * 1024, file));

    let mut n_basis: usize = 0;
    let mut n_indep: Option<usize> = None;
    let mut coords_bohr_flat: Vec<f64> = Vec::new();
    let mut shell_types: Vec<i32> = Vec::new();
    let mut prims_per_shell: Vec<i32> = Vec::new();
    let mut shell_to_atom: Vec<i32> = Vec::new();
    let mut shell_coords_flat: Vec<f64> = Vec::new();
    let mut prim_exps: Vec<f64> = Vec::new();
    let mut contr_coeffs: Vec<f64> = Vec::new();
    let mut sp_p_coeffs: Vec<f64> = Vec::new();
    let mut alpha_energies: Vec<f64> = Vec::new();
    let mut beta_energies: Vec<f64> = Vec::new();
    let mut target_mo_coeffs: Vec<f64> = Vec::new();
    let mut target_is_beta = false;

    while let Some(line) = lines.next() {
        if line.starts_with("Number of basis functions ") {
            n_basis = parse_fchk_header_count(&line);
        } else if line.starts_with("Number of independent functions ") {
            n_indep = Some(parse_fchk_header_count(&line));
        } else if line.starts_with("Current cartesian coordinates ") {
            coords_bohr_flat = read_fchk_real_block(&mut lines, parse_fchk_header_count(&line));
        } else if line.starts_with("Shell types ") {
            shell_types = read_fchk_int_block(&mut lines, parse_fchk_header_count(&line));
        } else if line.starts_with("Number of primitives per shell ") {
            prims_per_shell = read_fchk_int_block(&mut lines, parse_fchk_header_count(&line));
        } else if line.starts_with("Shell to atom map ") {
            shell_to_atom = read_fchk_int_block(&mut lines, parse_fchk_header_count(&line));
        } else if line.starts_with("Coordinates of each shell ") {
            shell_coords_flat = read_fchk_real_block(&mut lines, parse_fchk_header_count(&line));
        } else if line.starts_with("Primitive exponents ") {
            prim_exps = read_fchk_real_block(&mut lines, parse_fchk_header_count(&line));
        } else if line.starts_with("Contraction coefficients ") {
            contr_coeffs = read_fchk_real_block(&mut lines, parse_fchk_header_count(&line));
        } else if line.starts_with("P(S=P) Contraction coefficients ") {
            sp_p_coeffs = read_fchk_real_block(&mut lines, parse_fchk_header_count(&line));
        } else if line.starts_with("Alpha Orbital Energies ") {
            alpha_energies = read_fchk_real_block(&mut lines, parse_fchk_header_count(&line));
        } else if line.starts_with("Beta Orbital Energies ") {
            beta_energies = read_fchk_real_block(&mut lines, parse_fchk_header_count(&line));
        } else if line.starts_with("Alpha MO coefficients ") {
            let total = parse_fchk_header_count(&line);
            let n_alpha_mo = if !alpha_energies.is_empty() {
                alpha_energies.len()
            } else {
                n_indep.unwrap_or(n_basis).max(1)
            };
            let stride = if n_basis > 0 {
                n_basis
            } else {
                total / n_alpha_mo.max(1)
            };
            if orbital_index <= n_alpha_mo {
                let start = (orbital_index - 1) * stride;
                target_mo_coeffs = read_fchk_real_subslice(&mut lines, total, start, stride);
                break;
            } else {
                let _ = read_fchk_real_subslice(&mut lines, total, total, 0);
            }
        } else if line.starts_with("Beta MO coefficients ") {
            let total = parse_fchk_header_count(&line);
            let n_alpha_mo = alpha_energies.len();
            let n_beta_mo = beta_energies.len();
            if orbital_index > n_alpha_mo && orbital_index <= n_alpha_mo + n_beta_mo {
                let local_idx = orbital_index - n_alpha_mo;
                let stride = if n_basis > 0 {
                    n_basis
                } else {
                    total / n_beta_mo.max(1)
                };
                let start = (local_idx - 1) * stride;
                target_mo_coeffs = read_fchk_real_subslice(&mut lines, total, start, stride);
                target_is_beta = true;
                break;
            }
        }
    }

    if shell_types.is_empty() || prims_per_shell.len() != shell_types.len() {
        return Err(
            "FCHK 文件缺少完整的基组壳层定义 (Shell types / Number of primitives per shell)"
                .to_string(),
        );
    }
    let atoms_bohr: Vec<[f64; 3]> = coords_bohr_flat.as_chunks::<3>().0.to_vec();
    if atoms_bohr.is_empty() {
        return Err("FCHK 文件未包含有效的笛卡尔原子坐标".to_string());
    }
    if target_mo_coeffs.is_empty() {
        return Err(format!("FCHK 文件中未找到轨道 #{orbital_index} 的 MO 系数"));
    }

    let mut shells = Vec::with_capacity(shell_types.len());
    let mut prim_cursor = 0usize;
    for (s_idx, (&stype, &n_prim_i32)) in shell_types.iter().zip(prims_per_shell.iter()).enumerate()
    {
        let n_prim = (n_prim_i32.max(0)) as usize;
        if prim_cursor + n_prim > prim_exps.len() || prim_cursor + n_prim > contr_coeffs.len() {
            return Err("FCHK 原函数指数或收缩系数数组长度与壳层声明不一致".to_string());
        }
        let center_bohr = if s_idx * 3 + 2 < shell_coords_flat.len() {
            [
                shell_coords_flat[s_idx * 3],
                shell_coords_flat[s_idx * 3 + 1],
                shell_coords_flat[s_idx * 3 + 2],
            ]
        } else {
            let atom_1based = shell_to_atom.get(s_idx).copied().unwrap_or(1).max(1) as usize;
            atoms_bohr
                .get(atom_1based - 1)
                .copied()
                .ok_or_else(|| format!("FCHK Shell to atom map 越界: 原子 #{atom_1based}"))?
        };
        let sp_slice = if stype == -1 {
            if prim_cursor + n_prim > sp_p_coeffs.len() {
                return Err("FCHK SP 共享壳层缺少 P(S=P) Contraction coefficients".to_string());
            }
            sp_p_coeffs[prim_cursor..prim_cursor + n_prim].to_vec()
        } else {
            Vec::new()
        };
        shells.push(ContractedShell {
            center_bohr,
            shell_type: stype,
            exponents: prim_exps[prim_cursor..prim_cursor + n_prim].to_vec(),
            coeffs: contr_coeffs[prim_cursor..prim_cursor + n_prim].to_vec(),
            sp_p_coeffs: sp_slice,
        });
        prim_cursor += n_prim;
    }

    let primitives = assemble_contracted_primitives(&shells, &target_mo_coeffs, false)?;
    let spin_fb = if target_is_beta { "Beta" } else { "Alpha" }.to_string();
    Ok(finalize_payload(
        orbital_index,
        "fchk",
        grid_quality,
        &atoms_bohr,
        primitives,
        (None, 0.0, 0.0, spin_fb),
        orb_meta,
    ))
}

fn parse_molden_zero_disk(
    path: &Path,
    orbital_index: usize,
    grid_quality: &str,
    orb_meta: Option<&crate::parser::OrbitalInfo>,
) -> Result<ZeroDiskMoBasisPayload, String> {
    let raw = fs::read(path).map_err(|e| format!("无法读取 Molden 文件: {e}"))?;
    let text = decode_text_bytes(&raw);
    let mut lines = text.lines().peekable();

    let mut is_orca_header = false;
    let mut atoms_bohr: Vec<[f64; 3]> = Vec::new();
    let mut raw_shells: Vec<RawMoldenShell> = Vec::new();
    let mut use_5d = false;
    let mut use_7f = false;
    let mut use_9g = false;

    let mut target_mo_coeffs: Vec<(usize, f64)> = Vec::new();
    let mut target_eh = 0.0f64;
    let mut target_occ = 0.0f64;
    let mut target_spin = "Alpha".to_string();
    let mut found_target_mo = false;

    #[derive(PartialEq, Eq)]
    enum Section {
        None,
        Title,
        Atoms(bool),
        Gto,
        Mo,
    }
    let mut sec = Section::None;

    while let Some(raw_line) = lines.next() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if trimmed.starts_with('[') {
            let upper = trimmed.to_ascii_uppercase();
            if upper.starts_with("[TITLE]") {
                sec = Section::Title;
                continue;
            } else if upper.starts_with("[ATOMS]") {
                sec = Section::Atoms(upper.contains("AU"));
                continue;
            } else if upper.starts_with("[GTO]") {
                sec = Section::Gto;
                continue;
            } else if upper.starts_with("[5D7F]") || upper.starts_with("[5D]") {
                use_5d = true;
                if upper.contains("7F") || !upper.contains("10F") {
                    use_7f = true;
                }
                sec = Section::None;
                continue;
            } else if upper.starts_with("[5D10F]") {
                use_5d = true;
                use_7f = false;
                sec = Section::None;
                continue;
            } else if upper.starts_with("[7F]") {
                use_7f = true;
                sec = Section::None;
                continue;
            } else if upper.starts_with("[9G]") {
                use_9g = true;
                sec = Section::None;
                continue;
            } else if upper.starts_with("[MO]") {
                sec = Section::Mo;
                break;
            } else {
                sec = Section::None;
                continue;
            }
        }

        match sec {
            Section::Title => {
                if trimmed.to_ascii_lowercase().contains("orca_2mkl") {
                    is_orca_header = true;
                }
            }
            Section::Atoms(is_au) => {
                let parts: Vec<&str> = trimmed.split_whitespace().collect();
                if parts.len() >= 6 {
                    let scale = if is_au { 1.0 } else { 1.0 / BOHR_TO_ANGSTROM };
                    if let (Ok(x), Ok(y), Ok(z)) = (
                        parts[3].replace(['D', 'd'], "E").parse::<f64>(),
                        parts[4].replace(['D', 'd'], "E").parse::<f64>(),
                        parts[5].replace(['D', 'd'], "E").parse::<f64>(),
                    ) {
                        atoms_bohr.push([x * scale, y * scale, z * scale]);
                    }
                }
            }
            Section::Gto => {
                let hdr: Vec<&str> = trimmed.split_whitespace().collect();
                let Ok(atom_1based) = hdr[0].parse::<usize>() else {
                    continue;
                };
                while let Some(&next_raw) = lines.peek() {
                    let st = next_raw.trim();
                    if st.is_empty() {
                        let _ = lines.next();
                        break;
                    }
                    if st.starts_with('[') {
                        break;
                    }
                    let sparts: Vec<&str> = st.split_whitespace().collect();
                    if sparts.len() >= 2 && sparts[0].chars().all(|c| c.is_ascii_alphabetic()) {
                        let _ = lines.next();
                        let sym = sparts[0].to_ascii_lowercase();
                        let n_prim = sparts[1].parse::<usize>().unwrap_or(0);
                        let stype_base = match sym.as_str() {
                            "s" => 0,
                            "p" => 1,
                            "sp" => -1,
                            "d" => 2,
                            "f" => 3,
                            "g" => 4,
                            other => return Err(format!("Molden 暂不支持壳层符号 '{other}'")),
                        };
                        let mut exps = Vec::with_capacity(n_prim);
                        let mut c1 = Vec::with_capacity(n_prim);
                        let mut c2 = Vec::with_capacity(if stype_base == -1 { n_prim } else { 0 });
                        for _ in 0..n_prim {
                            let Some(pline) = lines.next() else { break };
                            let ptoks: Vec<&str> = pline.split_whitespace().collect();
                            if ptoks.len() >= 2 {
                                let a = ptoks[0]
                                    .replace(['D', 'd'], "E")
                                    .parse::<f64>()
                                    .unwrap_or(0.0);
                                let d1 = ptoks[1]
                                    .replace(['D', 'd'], "E")
                                    .parse::<f64>()
                                    .unwrap_or(0.0);
                                exps.push(a);
                                c1.push(d1);
                                if stype_base == -1 {
                                    let d2 = ptoks
                                        .get(2)
                                        .and_then(|s| {
                                            s.replace(['D', 'd'], "E").parse::<f64>().ok()
                                        })
                                        .unwrap_or(0.0);
                                    c2.push(d2);
                                }
                            }
                        }
                        raw_shells.push(RawMoldenShell {
                            atom_1based,
                            stype_base,
                            exps,
                            c1,
                            c2,
                        });
                    } else {
                        break;
                    }
                }
            }
            Section::None | Section::Mo => {}
        }
    }

    if sec == Section::Mo {
        let mut current_mo = 0usize;
        let mut cur_eh = 0.0f64;
        let mut cur_occ = 0.0f64;
        let mut cur_spin = "Alpha".to_string();
        let mut in_coeffs = false;

        for raw_line in lines {
            let trimmed = raw_line.trim();
            if trimmed.is_empty() {
                continue;
            }
            if trimmed.starts_with('[') {
                break;
            }
            let lower = trimmed.to_ascii_lowercase();
            if lower.starts_with("sym=") || lower.starts_with("ene=") {
                if lower.starts_with("sym=") || (in_coeffs && lower.starts_with("ene=")) {
                    if current_mo == orbital_index && !target_mo_coeffs.is_empty() {
                        break;
                    }
                    current_mo += 1;
                    in_coeffs = false;
                }
                if lower.starts_with("ene=") {
                    if current_mo == 0 {
                        current_mo = 1;
                    }
                    if let Some((_, val)) = trimmed.split_once('=') {
                        cur_eh = val
                            .trim()
                            .replace(['D', 'd'], "E")
                            .parse::<f64>()
                            .unwrap_or(0.0);
                    }
                }
                continue;
            }
            if lower.starts_with("spin=") {
                if let Some((_, val)) = trimmed.split_once('=') {
                    cur_spin = if val.trim().eq_ignore_ascii_case("beta") {
                        "Beta".to_string()
                    } else {
                        "Alpha".to_string()
                    };
                }
                continue;
            }
            if lower.starts_with("occup=") {
                if let Some((_, val)) = trimmed.split_once('=') {
                    cur_occ = val
                        .trim()
                        .replace(['D', 'd'], "E")
                        .parse::<f64>()
                        .unwrap_or(0.0);
                }
                continue;
            }

            in_coeffs = true;
            if current_mo == orbital_index {
                found_target_mo = true;
                target_eh = cur_eh;
                target_occ = cur_occ;
                target_spin.clone_from(&cur_spin);
                let mut it = trimmed.split_whitespace();
                if let (Some(idx_s), Some(c_s)) = (it.next(), it.next()) {
                    if let (Ok(b_idx), Ok(c_val)) = (
                        idx_s.parse::<usize>(),
                        c_s.replace(['D', 'd'], "E").parse::<f64>(),
                    ) {
                        target_mo_coeffs.push((b_idx, c_val));
                    }
                }
            } else if current_mo > orbital_index {
                break;
            }
        }
    }

    if atoms_bohr.is_empty() || raw_shells.is_empty() {
        return Err("Molden 文件缺少 [Atoms] 或 [GTO] 基组信息".to_string());
    }
    if !found_target_mo || target_mo_coeffs.is_empty() {
        return Err(format!(
            "Molden 文件中未找到轨道 #{orbital_index} 的 [MO] 系数"
        ));
    }

    let mut err_unnorm = 0.0f64;
    let mut err_prenorm = 0.0f64;
    for rs in &raw_shells {
        let l = if rs.stype_base == -1 {
            0u8
        } else {
            rs.stype_base.unsigned_abs() as u8
        };
        let s_u = shell_contraction_self_overlap(&rs.exps, &rs.c1, l);
        if s_u > 1e-30 {
            err_unnorm += s_u.ln().abs();
        }
        let unscaled: Vec<f64> = rs
            .exps
            .iter()
            .zip(rs.c1.iter())
            .map(|(&a, &c)| {
                let factor = (2.0 * a / PI).powf(0.75) * (4.0 * a).powf(0.5 * (l as f64));
                if factor > 1e-30 {
                    c / factor
                } else {
                    c
                }
            })
            .collect();
        let s_p = shell_contraction_self_overlap(&rs.exps, &unscaled, l);
        if s_p > 1e-30 {
            err_prenorm += s_p.ln().abs();
        }
    }
    let is_prenorm_gto = is_orca_header || (err_prenorm + 0.25 < err_unnorm);

    let mut shells = Vec::with_capacity(raw_shells.len());
    let mut total_basis = 0usize;
    for rs in raw_shells {
        let center_bohr = atoms_bohr
            .get(rs.atom_1based.saturating_sub(1))
            .copied()
            .ok_or_else(|| format!("Molden [GTO] 原子索引越界: #{}", rs.atom_1based))?;
        let stype = match rs.stype_base {
            2 if use_5d => -2,
            3 if use_7f => -3,
            4 if use_9g => -4,
            other => other,
        };
        let l_main = if stype == -1 {
            0u8
        } else {
            stype.unsigned_abs() as u8
        };
        let coeffs = if is_prenorm_gto {
            rs.exps
                .iter()
                .zip(rs.c1.iter())
                .map(|(&a, &c)| {
                    let f = (2.0 * a / PI).powf(0.75) * (4.0 * a).powf(0.5 * (l_main as f64));
                    if f > 1e-30 {
                        c / f
                    } else {
                        c
                    }
                })
                .collect()
        } else {
            rs.c1
        };
        let sp_p_coeffs = if stype == -1 && is_prenorm_gto {
            rs.exps
                .iter()
                .zip(rs.c2.iter())
                .map(|(&a, &c)| {
                    let f = (2.0 * a / PI).powf(0.75) * (4.0 * a).powf(0.5);
                    if f > 1e-30 {
                        c / f
                    } else {
                        c
                    }
                })
                .collect()
        } else {
            rs.c2
        };
        total_basis += shell_basis_count(stype)?;
        shells.push(ContractedShell {
            center_bohr,
            shell_type: stype,
            exponents: rs.exps,
            coeffs,
            sp_p_coeffs,
        });
    }

    let mut dense_mo = vec![0.0f64; total_basis];
    for (b_idx, c_val) in target_mo_coeffs {
        if (1..=total_basis).contains(&b_idx) {
            dense_mo[b_idx - 1] = c_val;
        }
    }

    let primitives = assemble_contracted_primitives(&shells, &dense_mo, is_orca_header)?;
    Ok(finalize_payload(
        orbital_index,
        "molden",
        grid_quality,
        &atoms_bohr,
        primitives,
        (None, target_eh, target_occ, target_spin),
        orb_meta,
    ))
}
