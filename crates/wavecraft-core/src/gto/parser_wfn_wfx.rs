use std::fs;
use std::path::Path;

use crate::parser::decode_text_bytes;

use super::harmonics::wfn_primitive_type_lxyz;
use super::parser::{finalize_payload, MIN_PRIMITIVE_WEIGHT};
use super::{GtoPrimitiveTerm, ZeroDiskMoBasisPayload};

pub(super) fn parse_wfn_zero_disk(
    path: &Path,
    orbital_index: usize,
    grid_quality: &str,
    orb_meta: Option<&crate::parser::OrbitalInfo>,
) -> Result<ZeroDiskMoBasisPayload, String> {
    let raw = fs::read(path).map_err(|e| format!("无法读取 WFN 文件: {e}"))?;
    let text = decode_text_bytes(&raw);

    let mut atoms_bohr: Vec<[f64; 3]> = Vec::new();
    let mut centres: Vec<usize> = Vec::new();
    let mut types: Vec<usize> = Vec::new();
    let mut exponents: Vec<f64> = Vec::new();
    let mut mo_seen = 0usize;
    let mut collecting_target = false;
    let mut target_coeffs: Vec<f64> = Vec::new();
    let mut target_eh = 0.0f64;
    let mut target_occ = 0.0f64;

    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("END DATA") {
            break;
        }
        if line.contains("(CENTRE") && line.contains("CHARGE =") {
            if let Some(after) = line.split(')').nth(1) {
                let toks: Vec<&str> = after.split_whitespace().collect();
                if toks.len() >= 3 {
                    if let (Ok(x), Ok(y), Ok(z)) = (
                        toks[0].replace(['D', 'd'], "E").parse::<f64>(),
                        toks[1].replace(['D', 'd'], "E").parse::<f64>(),
                        toks[2].replace(['D', 'd'], "E").parse::<f64>(),
                    ) {
                        atoms_bohr.push([x, y, z]);
                    }
                }
            }
        } else if let Some(rest) = line.strip_prefix("CENTRE ASSIGNMENTS") {
            for tok in rest.split_whitespace() {
                if let Ok(v) = tok.parse::<usize>() {
                    centres.push(v);
                }
            }
        } else if let Some(rest) = line.strip_prefix("TYPE ASSIGNMENTS") {
            for tok in rest.split_whitespace() {
                if let Ok(v) = tok.parse::<usize>() {
                    types.push(v);
                }
            }
        } else if let Some(rest) = line.strip_prefix("EXPONENTS") {
            for tok in rest.split_whitespace() {
                if let Ok(v) = tok.replace(['D', 'd'], "E").parse::<f64>() {
                    exponents.push(v);
                }
            }
        } else if trimmed.starts_with("MO ") && trimmed.contains("OCC NO") {
            if collecting_target {
                break;
            }
            mo_seen += 1;
            let file_mo_num = trimmed
                .split_whitespace()
                .nth(1)
                .and_then(|s| s.parse::<usize>().ok())
                .unwrap_or(mo_seen);
            if mo_seen == orbital_index || file_mo_num == orbital_index {
                collecting_target = true;
                if let Some(occ_part) = trimmed.split("OCC NO =").nth(1) {
                    if let Some(occ_tok) = occ_part.split_whitespace().next() {
                        target_occ = occ_tok
                            .replace(['D', 'd'], "E")
                            .parse::<f64>()
                            .unwrap_or(0.0);
                    }
                }
                if let Some(e_part) = trimmed.split("ENERGY =").nth(1) {
                    if let Some(e_tok) = e_part.split_whitespace().next() {
                        target_eh = e_tok.replace(['D', 'd'], "E").parse::<f64>().unwrap_or(0.0);
                    }
                }
            }
        } else if collecting_target {
            for tok in trimmed.split_whitespace() {
                if let Ok(v) = tok.replace(['D', 'd'], "E").parse::<f64>() {
                    target_coeffs.push(v);
                }
            }
        }
    }

    let n_prim = centres.len().min(types.len()).min(exponents.len());
    if atoms_bohr.is_empty() || n_prim == 0 {
        return Err("WFN 文件缺少原子坐标或原函数定义 (CENTRE/TYPE/EXPONENTS)".to_string());
    }
    if target_coeffs.len() < n_prim {
        return Err(format!(
            "WFN 轨道 #{orbital_index} 原函数系数数量 ({}) 少于原函数总数 ({n_prim})",
            target_coeffs.len()
        ));
    }

    let mut primitives = Vec::new();
    for i in 0..n_prim {
        let c = target_coeffs[i];
        if c.abs() < MIN_PRIMITIVE_WEIGHT {
            continue;
        }
        let center = atoms_bohr
            .get(centres[i].saturating_sub(1))
            .copied()
            .ok_or_else(|| format!("WFN CENTRE ASSIGNMENTS 越界: #{}", centres[i]))?;
        let [lx, ly, lz] = wfn_primitive_type_lxyz(types[i])?;
        primitives.push(GtoPrimitiveTerm {
            center_bohr: [center[0] as f32, center[1] as f32, center[2] as f32],
            alpha: exponents[i] as f32,
            lx,
            ly,
            lz,
            coeff: c as f32,
        });
    }
    if primitives.is_empty() {
        return Err("所选 WFN 轨道展开系数全为 0".to_string());
    }
    let spin_fb = if target_occ > 1.5 { "A+B" } else { "Alpha" }.to_string();
    Ok(finalize_payload(
        orbital_index,
        "wfn",
        grid_quality,
        &atoms_bohr,
        primitives,
        (None, target_eh, target_occ, spin_fb),
        orb_meta,
    ))
}

fn extract_xml_tag<'a>(content: &'a str, tag: &str) -> Option<&'a str> {
    let open = format!("<{tag}>");
    let close = format!("</{tag}>");
    let start = content.find(&open)? + open.len();
    let end = start + content[start..].find(&close)?;
    Some(content[start..end].trim())
}

pub(super) fn parse_wfx_zero_disk(
    path: &Path,
    orbital_index: usize,
    grid_quality: &str,
    orb_meta: Option<&crate::parser::OrbitalInfo>,
) -> Result<ZeroDiskMoBasisPayload, String> {
    let raw = fs::read(path).map_err(|e| format!("无法读取 WFX 文件: {e}"))?;
    let content = decode_text_bytes(&raw);

    let coords_flat: Vec<f64> = extract_xml_tag(&content, "Nuclear Cartesian Coordinates")
        .unwrap_or("")
        .split_whitespace()
        .filter_map(|s| s.replace(['D', 'd'], "E").parse::<f64>().ok())
        .collect();
    let atoms_bohr: Vec<[f64; 3]> = coords_flat.as_chunks::<3>().0.to_vec();

    let centres: Vec<usize> = extract_xml_tag(&content, "Primitive Centers")
        .unwrap_or("")
        .split_whitespace()
        .filter_map(|s| s.parse::<usize>().ok())
        .collect();
    let types: Vec<usize> = extract_xml_tag(&content, "Primitive Types")
        .unwrap_or("")
        .split_whitespace()
        .filter_map(|s| s.parse::<usize>().ok())
        .collect();
    let exponents: Vec<f64> = extract_xml_tag(&content, "Primitive Exponents")
        .unwrap_or("")
        .split_whitespace()
        .filter_map(|s| s.replace(['D', 'd'], "E").parse::<f64>().ok())
        .collect();

    let n_prim = centres.len().min(types.len()).min(exponents.len());
    if atoms_bohr.is_empty() || n_prim == 0 {
        return Err(
            "WFX 文件缺少完整的 <Primitive Centers/Types/Exponents> 原函数定义".to_string(),
        );
    }

    let mo_block = extract_xml_tag(&content, "Molecular Orbital Primitive Coefficients")
        .ok_or_else(|| {
            "WFX 文件缺少 <Molecular Orbital Primitive Coefficients> 数据段".to_string()
        })?;

    let mut target_coeffs: Vec<f64> = Vec::new();
    let mut mo_seq = 0usize;
    let mut in_target = false;
    let mut cursor = 0usize;
    while let Some(rel_open) = mo_block[cursor..].find("<MO Number>") {
        let num_start = cursor + rel_open + "<MO Number>".len();
        let Some(rel_close) = mo_block[num_start..].find("</MO Number>") else {
            break;
        };
        let num_str = mo_block[num_start..num_start + rel_close].trim();
        mo_seq += 1;
        let file_mo = num_str.parse::<usize>().unwrap_or(mo_seq);
        let coeff_start = num_start + rel_close + "</MO Number>".len();
        let coeff_end = mo_block[coeff_start..]
            .find("<MO Number>")
            .map(|off| coeff_start + off)
            .unwrap_or(mo_block.len());

        if mo_seq == orbital_index || file_mo == orbital_index {
            in_target = true;
            for tok in mo_block[coeff_start..coeff_end].split_whitespace() {
                if let Ok(v) = tok.replace(['D', 'd'], "E").parse::<f64>() {
                    target_coeffs.push(v);
                }
            }
            break;
        }
        cursor = coeff_end;
    }

    if !in_target || target_coeffs.len() < n_prim {
        return Err(format!(
            "WFX 轨道 #{orbital_index} 原函数系数数量 ({}) 少于原函数总数 ({n_prim})",
            target_coeffs.len()
        ));
    }

    let mut primitives = Vec::new();
    for i in 0..n_prim {
        let c = target_coeffs[i];
        if c.abs() < MIN_PRIMITIVE_WEIGHT {
            continue;
        }
        let center = atoms_bohr
            .get(centres[i].saturating_sub(1))
            .copied()
            .ok_or_else(|| format!("WFX Primitive Centers 越界: #{}", centres[i]))?;
        let [lx, ly, lz] = wfn_primitive_type_lxyz(types[i])?;
        primitives.push(GtoPrimitiveTerm {
            center_bohr: [center[0] as f32, center[1] as f32, center[2] as f32],
            alpha: exponents[i] as f32,
            lx,
            ly,
            lz,
            coeff: c as f32,
        });
    }
    if primitives.is_empty() {
        return Err("所选 WFX 轨道展开系数全为 0".to_string());
    }

    Ok(finalize_payload(
        orbital_index,
        "wfx",
        grid_quality,
        &atoms_bohr,
        primitives,
        (None, 0.0, 0.0, "Alpha".to_string()),
        orb_meta,
    ))
}
