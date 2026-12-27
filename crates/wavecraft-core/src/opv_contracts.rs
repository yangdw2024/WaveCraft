use crate::parser::{Atom3D, WavefunctionSummary};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

pub const OPV_MOLECULE_SCHEMA: &str = "opv.molecule.v1";
pub const MOLNOVA_SCENE_SCHEMA: &str = "molnova.scene.v1";
pub const ECOFIG_STYLE_SCHEMA: &str = "ecofig.style.v1";

fn default_extraction_method() -> String {
    "wavecraft".to_string()
}

fn default_confidence() -> f64 {
    1.0
}

fn default_role() -> String {
    "acceptor".to_string()
}

fn default_multiplicity() -> u32 {
    1
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct OpvMoleculeSource {
    #[serde(default)]
    pub doi: String,
    #[serde(default)]
    pub title: String,
    #[serde(default = "default_extraction_method")]
    pub extraction_method: String,
    #[serde(default = "default_confidence")]
    pub confidence: f64,
}

impl Default for OpvMoleculeSource {
    fn default() -> Self {
        Self {
            doi: String::new(),
            title: String::new(),
            extraction_method: default_extraction_method(),
            confidence: default_confidence(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct OpvMoleculeSpec {
    pub name: String,
    #[serde(default = "default_role")]
    pub role: String,
    #[serde(default)]
    pub smiles: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub repeat_unit_smiles: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub polymer_class: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unit2_smiles: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unit1_mol_frac: Option<f64>,
    #[serde(default)]
    pub charge: i32,
    #[serde(default = "default_multiplicity")]
    pub multiplicity: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub geometry_xyz: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct OpvDeviceMetrics {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blend_partner: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pce_pct: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub voc_v: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub jsc_ma_cm2: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ff_pct: Option<f64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct OpvQuantumMetrics {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub formula: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub total_energy_hartree: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub homo_ev: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lumo_ev: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub homo_lumo_gap_ev: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct OpvMoleculeV1 {
    pub schema: String,
    #[serde(default)]
    pub source: OpvMoleculeSource,
    pub molecule: OpvMoleculeSpec,
    #[serde(default)]
    pub device_metrics: OpvDeviceMetrics,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quantum_metrics: Option<OpvQuantumMetrics>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MolNovaLighting {
    pub style: String,
    pub ao_samples: u32,
    pub ao_ambient: f64,
    pub ao_direct: f64,
    pub shadows: String,
}

impl Default for MolNovaLighting {
    fn default() -> Self {
        Self {
            style: "ao-glossy-tachyon".to_string(),
            ao_samples: 32,
            ao_ambient: 0.80,
            ao_direct: 0.42,
            shadows: "soft".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MolNovaVolumetricCube {
    pub path: String,
    #[serde(default)]
    pub color_cube: Option<String>,
    pub isovalue: f64,
    pub colormap: String,
    pub range: [f64; 2],
    pub material: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MolNovaSceneInputs {
    pub structure: String,
    #[serde(default)]
    pub trajectory: Option<String>,
    #[serde(default)]
    pub topology: Option<String>,
    #[serde(default)]
    pub volumetric_cubes: Vec<MolNovaVolumetricCube>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MolNovaLayer {
    pub selection: String,
    pub style: String,
    pub ball_scale: f64,
    pub bond_radius: f64,
    pub color_mode: String,
    pub accent_color: String,
    pub material: String,
    pub opacity: f64,
}

impl Default for MolNovaLayer {
    fn default() -> Self {
        Self {
            selection: "all".to_string(),
            style: "cpk_ball_stick".to_string(),
            ball_scale: 0.85,
            bond_radius: 0.30,
            color_mode: "element_okabe_ito".to_string(),
            accent_color: "#0072B2".to_string(),
            material: "ao_chalky".to_string(),
            opacity: 1.0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MolNovaSceneV1 {
    pub schema: String,
    pub style_contract: String,
    pub title: String,
    pub preset: String,
    pub background: String,
    pub projection: String,
    pub resolution: [u32; 2],
    pub dpi: u32,
    pub lighting: MolNovaLighting,
    pub inputs: MolNovaSceneInputs,
    pub layers: Vec<MolNovaLayer>,
}

pub fn validate_relative_contract_filename(rel: &str) -> Result<String, String> {
    let trimmed = rel.trim();
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        return Err("跨仓契约文件路径不能为空或为相对目录符号".to_string());
    }
    let has_forbidden = trimmed.chars().any(|c| {
        c.is_control() || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|')
    });
    if has_forbidden || trimmed.contains("..") {
        return Err(format!(
            "安全拦截: 跨仓契约仅允许同目录纯相对文件名，禁止包含路径分隔符或驱动器前缀 ({trimmed})"
        ));
    }
    Ok(trimmed.to_string())
}

pub fn sanitize_contract_stem(raw: &str) -> String {
    let cleaned: String = raw
        .trim()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches('_');
    if trimmed.is_empty() {
        "opv_molecule".to_string()
    } else {
        trimmed.chars().take(64).collect()
    }
}

pub fn parse_opv_molecule_v1(raw_json: &str) -> Result<OpvMoleculeV1, String> {
    let contract: OpvMoleculeV1 = serde_json::from_str(raw_json)
        .map_err(|e| format!("解析 opv.molecule.v1 JSON 失败: {e}"))?;
    if contract.schema.trim() != OPV_MOLECULE_SCHEMA {
        return Err(format!(
            "不支持的分子契约 schema: '{}'（期望 '{}'）",
            contract.schema, OPV_MOLECULE_SCHEMA
        ));
    }
    if contract.molecule.name.trim().is_empty() {
        return Err("opv.molecule.v1 缺少有效的 molecule.name 字段".to_string());
    }
    Ok(contract)
}

fn validate_inline_xyz_payload(xyz: &str) -> Result<String, String> {
    let normalized = xyz.replace("\r\n", "\n");
    let lines: Vec<&str> = normalized.lines().collect();
    if lines.len() < 3 {
        return Err("内嵌 geometry_xyz 行数不足，至少需要原子数、注释行与 1 行原子坐标".to_string());
    }
    let natoms: usize = lines[0]
        .trim()
        .parse()
        .map_err(|_| "内嵌 geometry_xyz 首行不是有效的原子数整数".to_string())?;
    if natoms == 0 || natoms > 100_000 {
        return Err(format!("内嵌 geometry_xyz 原子数超出合法范围: {natoms}"));
    }
    let coord_lines = lines
        .iter()
        .skip(2)
        .filter(|l| !l.trim().is_empty())
        .count();
    if coord_lines < natoms {
        return Err(format!(
            "内嵌 geometry_xyz 坐标行数不足: 声明 {natoms} 个原子，实际仅 {coord_lines} 行"
        ));
    }
    Ok(normalized)
}

pub fn resolve_opv_molecule_structure(
    raw_json: &str,
    source_json_path: Option<&Path>,
    staging_dir: &Path,
) -> Result<(PathBuf, OpvMoleculeV1), String> {
    let contract = parse_opv_molecule_v1(raw_json)?;
    let geom_raw = contract
        .molecule
        .geometry_xyz
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    if let Some(geom) = geom_raw {
        if geom.contains('\n') {
            let valid_xyz = validate_inline_xyz_payload(geom)?;
            fs::create_dir_all(staging_dir)
                .map_err(|e| format!("创建 OPV 契约暂存目录失败: {e}"))?;
            let stem = sanitize_contract_stem(&contract.molecule.name);
            let mut hash: u64 = 0xcbf29ce484222325;
            for b in valid_xyz.as_bytes() {
                hash ^= u64::from(*b);
                hash = hash.wrapping_mul(0x100000001b3);
            }
            let dest = staging_dir.join(format!("opv_{stem}_{hash:08x}.xyz"));
            fs::write(&dest, valid_xyz)
                .map_err(|e| format!("写入内嵌 XYZ 结构文件失败: {e}"))?;
            return Ok((dest, contract));
        }

        let safe_name = validate_relative_contract_filename(geom)?;
        let parent = source_json_path
            .and_then(|p| p.parent())
            .filter(|p| !p.as_os_str().is_empty())
            .ok_or_else(|| {
                format!(
                    "契约引用了同目录相对结构文件 '{safe_name}'，但当前为纯文本/浏览器单文件上传模式；请改用带内嵌坐标的 opv.molecule.v1 或通过本地路径打开"
                )
            })?;
        let parent_canon = fs::canonicalize(parent)
            .map_err(|e| format!("无法访问契约所在目录: {e}"))?;
        let candidate = parent_canon.join(&safe_name);
        let candidate_canon = fs::canonicalize(&candidate)
            .map_err(|_| format!("未在契约同目录找到关联结构文件: {safe_name}"))?;
        if !candidate_canon.starts_with(&parent_canon) || !candidate_canon.is_file() {
            return Err(format!(
                "安全拦截: 关联结构文件 '{safe_name}' 越出契约所在目录或不是普通文件"
            ));
        }
        return Ok((candidate_canon, contract));
    }

    if let Some(parent) = source_json_path
        .and_then(|p| p.parent())
        .filter(|p| !p.as_os_str().is_empty())
    {
        if let Ok(parent_canon) = fs::canonicalize(parent) {
            let fallback_name = format!("{}.xyz", sanitize_contract_stem(&contract.molecule.name));
            let candidate = parent_canon.join(&fallback_name);
            if let Ok(candidate_canon) = fs::canonicalize(&candidate) {
                if candidate_canon.starts_with(&parent_canon) && candidate_canon.is_file() {
                    return Ok((candidate_canon, contract));
                }
            }
        }
    }

    Err("opv.molecule.v1 未包含 geometry_xyz 坐标数据，且同目录无匹配 .xyz 结构文件".to_string())
}

pub fn format_atoms_as_xyz(title: &str, atoms: &[Atom3D]) -> String {
    let clean_title = title.replace(['\r', '\n'], " ");
    let mut out = format!("{}\n{}\n", atoms.len(), clean_title.trim());
    for a in atoms {
        out.push_str(&format!(
            "{:<3} {:>14.8} {:>14.8} {:>14.8}\n",
            a.symbol, a.x, a.y, a.z
        ));
    }
    out
}

pub fn build_opv_molecule_from_summary(
    name: &str,
    structure_rel: Option<&str>,
    summary: &WavefunctionSummary,
    atoms: &[Atom3D],
) -> Result<OpvMoleculeV1, String> {
    let clean_name = if name.trim().is_empty() {
        "wavecraft_molecule".to_string()
    } else {
        name.trim().to_string()
    };
    let geometry_xyz = match structure_rel {
        Some(rel) => Some(validate_relative_contract_filename(rel)?),
        None if !atoms.is_empty() => Some(format_atoms_as_xyz(&clean_name, atoms)),
        None => None,
    };
    let charge = summary
        .net_charge
        .map(|q| q.round() as i32)
        .unwrap_or(0);
    let multiplicity = summary
        .multiplicity
        .and_then(|m| u32::try_from(m).ok())
        .unwrap_or(1)
        .max(1);

    Ok(OpvMoleculeV1 {
        schema: OPV_MOLECULE_SCHEMA.to_string(),
        source: OpvMoleculeSource::default(),
        molecule: OpvMoleculeSpec {
            name: clean_name,
            role: default_role(),
            smiles: String::new(),
            repeat_unit_smiles: None,
            polymer_class: None,
            unit2_smiles: None,
            unit1_mol_frac: None,
            charge,
            multiplicity,
            geometry_xyz,
        },
        device_metrics: OpvDeviceMetrics::default(),
        quantum_metrics: Some(OpvQuantumMetrics {
            formula: summary.formula.clone(),
            total_energy_hartree: summary.total_energy_hartree,
            homo_ev: summary.homo_energy_ev,
            lumo_ev: summary.lumo_energy_ev,
            homo_lumo_gap_ev: summary.homo_lumo_gap_ev,
        }),
    })
}

pub fn validate_or_build_molnova_scene_v1(
    provided_json: Option<&str>,
    default_title: &str,
    structure_rel: &str,
    extra_cubes: Vec<MolNovaVolumetricCube>,
) -> Result<MolNovaSceneV1, String> {
    let valid_struct = validate_relative_contract_filename(structure_rel)?;
    let mut sanitized_cubes = Vec::with_capacity(extra_cubes.len());
    for mut c in extra_cubes {
        c.path = validate_relative_contract_filename(&c.path)?;
        if let Some(cc) = &c.color_cube {
            c.color_cube = Some(validate_relative_contract_filename(cc)?);
        }
        sanitized_cubes.push(c);
    }

    if let Some(raw) = provided_json.map(str::trim).filter(|s| !s.is_empty()) {
        let mut scene: MolNovaSceneV1 = serde_json::from_str(raw)
            .map_err(|e| format!("解析 molnova.scene.v1 JSON 失败: {e}"))?;
        if scene.schema.trim() != MOLNOVA_SCENE_SCHEMA {
            return Err(format!(
                "不支持的场景契约 schema: '{}'（期望 '{}'）",
                scene.schema, MOLNOVA_SCENE_SCHEMA
            ));
        }
        scene.style_contract = ECOFIG_STYLE_SCHEMA.to_string();
        scene.inputs.structure = if scene.inputs.structure.trim().is_empty() {
            valid_struct
        } else {
            validate_relative_contract_filename(&scene.inputs.structure)?
        };
        if let Some(traj) = &scene.inputs.trajectory {
            scene.inputs.trajectory = Some(validate_relative_contract_filename(traj)?);
        }
        if let Some(top) = &scene.inputs.topology {
            scene.inputs.topology = Some(validate_relative_contract_filename(top)?);
        }
        for cube in &mut scene.inputs.volumetric_cubes {
            cube.path = validate_relative_contract_filename(&cube.path)?;
            if let Some(cc) = &cube.color_cube {
                cube.color_cube = Some(validate_relative_contract_filename(cc)?);
            }
        }
        if scene.inputs.volumetric_cubes.is_empty() && !sanitized_cubes.is_empty() {
            scene.inputs.volumetric_cubes = sanitized_cubes;
        }
        if scene.layers.is_empty() {
            scene.layers.push(MolNovaLayer::default());
        }
        return Ok(scene);
    }

    Ok(MolNovaSceneV1 {
        schema: MOLNOVA_SCENE_SCHEMA.to_string(),
        style_contract: ECOFIG_STYLE_SCHEMA.to_string(),
        title: default_title.to_string(),
        preset: "journal-glossy-cpk".to_string(),
        background: "transparent".to_string(),
        projection: "orthographic".to_string(),
        resolution: [3840, 2160],
        dpi: 600,
        lighting: MolNovaLighting::default(),
        inputs: MolNovaSceneInputs {
            structure: valid_struct,
            trajectory: None,
            topology: None,
            volumetric_cubes: sanitized_cubes,
        },
        layers: vec![MolNovaLayer::default()],
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_resolve_inline_opv_molecule_v1() {
        let tmp = std::env::temp_dir().join("wavecraft_opv_test_inline");
        let _ = fs::remove_dir_all(&tmp);
        let json = r#"{
            "schema": "opv.molecule.v1",
            "source": { "doi": "10.1021/acs.jpclett.6b00001", "title": "Y6 Benchmark" },
            "molecule": {
                "name": "Water-Probe",
                "role": "acceptor",
                "smiles": "O",
                "charge": 0,
                "multiplicity": 1,
                "geometry_xyz": "3\nwater\nO 0.0 0.0 0.1173\nH 0.0 0.7572 -0.4692\nH 0.0 -0.7572 -0.4692\n"
            },
            "device_metrics": { "pce_pct": 18.4, "voc_v": 0.85 }
        }"#;
        let (xyz_path, contract) = resolve_opv_molecule_structure(json, None, &tmp).unwrap();
        assert!(xyz_path.is_file());
        assert_eq!(contract.molecule.name, "Water-Probe");
        assert_eq!(contract.device_metrics.pce_pct, Some(18.4));
        let content = fs::read_to_string(&xyz_path).unwrap();
        assert!(content.starts_with("3\nwater\nO "));
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn test_resolve_sibling_opv_molecule_and_reject_traversal() {
        let tmp = std::env::temp_dir().join("wavecraft_opv_test_sibling");
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();
        let sibling_xyz = tmp.join("BTP-eC9.xyz");
        fs::write(&sibling_xyz, "1\nC\nC 0.0 0.0 0.0\n").unwrap();
        let json_file = tmp.join("BTP-eC9.opv.molecule.v1.json");
        let valid_json = r#"{
            "schema": "opv.molecule.v1",
            "molecule": { "name": "BTP-eC9", "geometry_xyz": "BTP-eC9.xyz" }
        }"#;
        let (resolved, _) =
            resolve_opv_molecule_structure(valid_json, Some(&json_file), &tmp).unwrap();
        assert_eq!(resolved, fs::canonicalize(&sibling_xyz).unwrap());

        let traversal_json = r#"{
            "schema": "opv.molecule.v1",
            "molecule": { "name": "Evil", "geometry_xyz": "../outside.xyz" }
        }"#;
        assert!(resolve_opv_molecule_structure(traversal_json, Some(&json_file), &tmp).is_err());
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn test_molnova_scene_enforces_relative_paths() {
        let cube = MolNovaVolumetricCube {
            path: "dimer_dg_inter.cub".to_string(),
            color_cube: Some("dimer_sl2r.cub".to_string()),
            isovalue: 0.005,
            colormap: "bgr".to_string(),
            range: [-0.05, 0.05],
            material: "glossy".to_string(),
        };
        let scene = validate_or_build_molnova_scene_v1(
            None,
            "Y6 Dimer IGMH",
            "dimer_coords.xyz",
            vec![cube],
        )
        .unwrap();
        assert_eq!(scene.schema, "molnova.scene.v1");
        assert_eq!(scene.style_contract, "ecofig.style.v1");
        assert_eq!(scene.inputs.volumetric_cubes.len(), 1);

        let bad = validate_or_build_molnova_scene_v1(
            None,
            "Leak",
            "/tmp/abs_coords.xyz",
            Vec::new(),
        );
        assert!(bad.is_err());
    }
}
