use crate::parser::{
    Atom3D, BondLink, FormatCapabilities, FormatMarkers, OrbitalInfo, WavefunctionSummary,
};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum TaskStatus {
    Running,
    Completed,
    Failed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TaskRecord {
    pub id: String,
    pub name: String,
    pub input_file: String,
    pub commands: Vec<String>,
    pub status: TaskStatus,
    pub started_at: String,
    pub completed_at: Option<String>,
    pub duration_ms: Option<u128>,
    pub error: Option<String>,
    pub generated_files: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CalculationResult {
    pub task_id: String,
    pub duration_ms: u128,
    pub stdout: String,
    pub stderr: String,
    pub run_dir: String,
    pub generated_files: Vec<String>,
    pub cube_id: Option<String>,
    pub cube_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color_cube_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color_cube_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MoleculeInspection {
    #[serde(default)]
    pub input_sha256: Option<String>,
    pub file_path: String,
    pub file_name: String,
    pub extension: String,
    pub file_size: u64,
    pub atoms: Vec<Atom3D>,
    pub bonds: Vec<BondLink>,
    pub summary: WavefunctionSummary,
    pub orbitals: Vec<OrbitalInfo>,
    pub raw_output: String,
    #[serde(default)]
    pub capabilities: FormatCapabilities,
}

fn format_family_for(ext: &str) -> &'static str {
    match ext {
        "fch" | "fchk" => "Gaussian 格式化检查点波函数 (.fchk/.fch)",
        "wfn" => "Gaussian WFN 波函数 (.wfn)",
        "wfx" => "Extended Wavefunction 波函数 (.wfx)",
        "mwfn" => "Multiwfn 原生波函数 (.mwfn)",
        "bmwfn" => "Multiwfn 二进制波函数 (.bmwfn, 2026.12.24+)",
        "mokp" => "CP2K 全 k 点周期性波函数 (.mokp, 2026.12.24+)",
        "molden" => "Molden 波函数 (.molden / .molden.input)",
        "gbw" => "ORCA 波函数 (.gbw)",
        "chk" => "Gaussian 检查点 (.chk)",
        "json" => "ORCA JSON 波函数 (.json)",
        "xyz" => "XYZ 几何坐标 (.xyz)",
        "pdb" => "PDB 结构文件 (.pdb)",
        "cif" => "CIF 晶体结构 (.cif)",
        "vasp" => "VASP 晶体结构 (POSCAR/CONTCAR)",
        "gjf" | "com" => "Gaussian 输入文件 (.gjf/.com)",
        "cub" | "cube" => "Gaussian cube 三维格点 (.cube)",
        "out" | "log" => "Gaussian / ORCA 文本输出日志 (.log/.out)",
        "mol" => "MDL Mol 结构文件 (.mol)",
        "cml" => "CML 结构文件 (.cml)",
        _ => "其他 / 未知格式",
    }
}

pub fn build_format_capabilities(
    source_ext: &str,
    effective_ext: &str,
    converted_from: Option<String>,
    summary: &WavefunctionSummary,
    orbitals: &[OrbitalInfo],
    atoms: &[Atom3D],
    markers: &FormatMarkers,
) -> FormatCapabilities {
    let wavefunction_exts = [
        "fch", "fchk", "wfn", "wfx", "mwfn", "bmwfn", "mokp", "molden",
    ];
    let has_geometry = !atoms.is_empty() || summary.num_atoms.unwrap_or(0) > 0;
    let has_energy = summary.total_energy_hartree.is_some();
    let has_orbital_energies = !orbitals.is_empty();
    let has_homo_lumo = summary.homo_energy_ev.is_some() && summary.lumo_energy_ev.is_some();
    let has_wavefunction = wavefunction_exts.contains(&effective_ext)
        || (source_ext == "json" && converted_from.is_some());
    let has_vibrational_frequencies = markers.vibrational;
    let has_excited_states = markers.excited;
    let has_thermochemistry = markers.thermochemistry;

    let mut supported: Vec<String> = Vec::new();
    let mut limitations: Vec<String> = Vec::new();
    let mut remediation: Vec<String> = Vec::new();

    if has_geometry {
        supported.push("三维分子结构预览".to_string());
    }
    if has_energy {
        supported.push("电子能量".to_string());
    }
    if has_orbital_energies {
        supported.push("轨道能级 / TDOS / PDOS".to_string());
    }
    if has_homo_lumo {
        supported.push("HOMO-LUMO 能隙".to_string());
    }
    if has_wavefunction {
        supported.push("HOMO/LUMO 轨道与 NTO 等值面".to_string());
        supported.push("原子电荷 (Hirshfeld/ADCH/CM5/RESP)".to_string());
        supported.push("键级 (Mayer/Wiberg/Fuzzy/IBSI)".to_string());
        supported.push("ESP 表面 / AIM 拓扑".to_string());
        supported.push("弱相互作用 (IGMH/RDG/NCI)".to_string());
    }
    if has_vibrational_frequencies {
        supported.push("IR / Raman / VCD 振动光谱".to_string());
    }
    if has_excited_states {
        supported.push("UV-Vis / ECD 电子光谱".to_string());
    }
    if has_thermochemistry {
        supported.push("热化学修正 (ZPE / G / H / S)".to_string());
    }

    let wavefunction_note = if has_wavefunction {
        "包含完整波函数（基组与分子轨道系数），可供 Multiwfn 执行轨道等值面、电荷、键级、ESP、AIM、IGMH 等全部基于波函数的分析。".to_string()
    } else if has_orbital_energies && matches!(source_ext, "log" | "out") {
        "已从日志中解析出打印的轨道本征值，可用于 HOMO-LUMO 能隙、能级阶梯与 DOS/PDOS 展示；但轨道等值面、ESP、AIM、电荷、键级与 IGMH 等需要波函数系数的分析仍不可用。".to_string()
    } else {
        "当前文件不包含可由 Multiwfn 读取的波函数系数，仅能使用上方列出的项目。".to_string()
    };

    if !has_wavefunction {
        match source_ext {
            "log" | "out" => {
                limitations.push(
                    "文本日志不含基组与 MO 系数，无法计算轨道等值面、ESP、AIM、原子电荷、键级、IGMH/RESP 等基于波函数的分析。".to_string(),
                );
                remediation.push(
                    "Gaussian：在含 chk 的任务结束后运行 `formchk job.chk job.fchk`（或在 Multiwfn 的 settings.ini 配置 formchkpath=）；ORCA：运行 `orca_2mkl job -molden` 生成 job.molden.input。随后载入生成的 .fchk / .molden.input 即可解锁全部波函数分析。".to_string(),
                );
            }
            "cif" | "vasp" => {
                limitations.push(
                    "周期性晶体结构（含晶胞参数）：已支持 3D 晶胞框与结构预览；PBC 能带、态密度与周期性波函数分析正在本地开发中。".to_string(),
                );
            }
            "xyz" | "pdb" | "mol" | "cml" => {
                limitations.push(
                    "仅含原子坐标，不含电子结构/波函数，无法直接做轨道、电荷、能级、弱相互作用或光谱分析。".to_string(),
                );
                remediation.push(
                    "在 Gaussian（如 `#p B3LYP/def2SVP pop=full`）或 ORCA（`! B3LYP def2-SVP`）中对同一结构做单点计算，并保存 .fchk（formchk）或 .molden.input（orca_2mkl -molden）后载入。".to_string(),
                );
            }
            "gjf" | "com" => {
                limitations.push(
                    "仅为 Gaussian 输入文件，尚未运行计算，不含能量、轨道、频率或激发态数据。"
                        .to_string(),
                );
                remediation.push(
                    "用 Gaussian 运行该输入（按需加入 `freq` / `td`），保存 .chk 后执行 `formchk job.chk job.fchk` 再载入 WaveCraft。".to_string(),
                );
            }
            "cub" | "cube" => {
                limitations
                    .push("仅含三维空间格点数据，不含分子轨道系数与基函数信息。".to_string());
                remediation.push(
                    "载入生成该 cube 的原始波函数文件（.fchk / .molden.input / .wfn）以进行轨道、电荷与弱相互作用分析。".to_string(),
                );
            }
            _ => {}
        }
    } else if !has_orbital_energies {
        limitations.push("已识别为波函数文件，但本次未能解析出分子轨道能量（可能尚未配置 Multiwfn 或文件结构异常）。请确认 Multiwfn 路径配置正确后重新加载，或检查文件是否完整。".to_string());
        remediation.push(
            "在首页「Multiwfn 核心配置」中确认可执行文件路径有效，然后重新载入该波函数文件。"
                .to_string(),
        );
    }
    if !has_vibrational_frequencies && matches!(source_ext, "log" | "out") {
        remediation.push("如需 IR/Raman 光谱，请在 Gaussian 输入中加入 `freq`（或 ORCA `! Freq`）并载入对应的 .log/.out 输出文件。".to_string());
    }
    if !has_excited_states && matches!(source_ext, "log" | "out") {
        remediation.push("如需 UV-Vis/ECD 光谱，请运行含 TD-DFT 的任务（Gaussian `# td` 或 ORCA `%tddft`）并载入其 .log/.out。".to_string());
    }

    FormatCapabilities {
        source_extension: source_ext.to_string(),
        format_family: format_family_for(if source_ext == "json" {
            effective_ext
        } else {
            source_ext
        })
        .to_string(),
        converted_from,
        has_geometry,
        has_energy,
        has_wavefunction,
        has_orbital_energies,
        has_homo_lumo,
        has_vibrational_frequencies,
        has_excited_states,
        has_thermochemistry,
        wavefunction_note,
        supported_analyses: supported,
        limitations,
        remediation,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct MultiwfnVersionInfo {
    pub version: Option<String>,
    pub release_date: Option<String>,
    pub banner_line: Option<String>,
}

impl MultiwfnVersionInfo {
    /// Parse `YYYY.MM.DD` / `YYYY-MM-DD` / `YYYY-Mon-DD` style Multiwfn version or release date
    /// into `(year, month, day)`. Falls back to `release_date` for `3.8(dev)` builds.
    pub fn parsed_ymd(&self) -> Option<(u32, u32, u32)> {
        fn parse_date_str(raw: &str) -> Option<(u32, u32, u32)> {
            let s = raw.trim();
            let month_from_name = |m: &str| -> Option<u32> {
                match m.to_ascii_lowercase().get(0..3)? {
                    "jan" => Some(1),
                    "feb" => Some(2),
                    "mar" => Some(3),
                    "apr" => Some(4),
                    "may" => Some(5),
                    "jun" => Some(6),
                    "jul" => Some(7),
                    "aug" => Some(8),
                    "sep" => Some(9),
                    "oct" => Some(10),
                    "nov" => Some(11),
                    "dec" => Some(12),
                    _ => None,
                }
            };
            let parts: Vec<&str> = s.split(['.', '-', '/']).filter(|p| !p.is_empty()).collect();
            if parts.len() >= 3 {
                if let Ok(y) = parts[0].parse::<u32>() {
                    if y >= 2020 {
                        let m = parts[1]
                            .parse::<u32>()
                            .ok()
                            .or_else(|| month_from_name(parts[1]))?;
                        let d = parts[2].parse::<u32>().ok()?;
                        return Some((y, m, d));
                    }
                }
            } else if parts.len() == 2 {
                if let (Ok(y), Ok(m)) = (parts[0].parse::<u32>(), parts[1].parse::<u32>()) {
                    if y >= 2020 {
                        return Some((y, m, 1));
                    }
                }
            }
            None
        }

        self.version
            .as_deref()
            .and_then(parse_date_str)
            .or_else(|| self.release_date.as_deref().and_then(parse_date_str))
    }

    /// Returns true when the detected Multiwfn version is at least `(year, month, day)`.
    pub fn supports_version_at_least(&self, min_year: u32, min_month: u32, min_day: u32) -> bool {
        self.parsed_ymd()
            .map(|ymd| ymd >= (min_year, min_month, min_day))
            .unwrap_or(false)
    }

    /// Returns true when the detected Multiwfn version is `2026.12` or newer
    /// (supporting Menu 7 -> 27 HLY, 28 MMFF94, 29 AM1-BCC, 30 ABCG2, 14 AIM).
    pub fn supports_2026_12_charges(&self) -> bool {
        self.supports_version_at_least(2026, 12, 1)
    }

    /// Returns true when the detected Multiwfn version is `2026.12.16` or newer
    /// (supporting Menu 6 -> 39 orbital & electronic-state IRREP and purity analysis).
    pub fn supports_2026_12_16_irrep(&self) -> bool {
        self.supports_version_at_least(2026, 12, 16)
    }

    /// Returns true when the detected Multiwfn version is `2026.12.21` or newer
    /// (supporting Menu 300 -> 12 POD2L / DIPRO charge transfer integral).
    pub fn supports_2026_12_21_coupling(&self) -> bool {
        self.supports_version_at_least(2026, 12, 21)
    }

    /// Returns true when the detected Multiwfn version is `2026.12.24` or newer
    /// (supporting `.bmwfn` / `.mokp` formats and Menu 300 -> 13 explicit solvation clusters).
    pub fn supports_2026_12_24_features(&self) -> bool {
        self.supports_version_at_least(2026, 12, 24)
    }

    pub fn display_label(&self) -> String {
        match (self.version.as_deref(), self.release_date.as_deref()) {
            (Some(v), Some(d)) if v != d => format!("{v} ({d})"),
            (Some(v), _) => v.to_string(),
            (None, Some(d)) => d.to_string(),
            (None, None) => "unknown".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SelfTestCheck {
    pub id: String,
    pub name: String,
    pub passed: bool,
    pub duration_ms: u64,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SelfTestReport {
    pub ok: bool,
    pub multiwfn_version: MultiwfnVersionInfo,
    pub sample_file: String,
    pub passed: usize,
    pub total: usize,
    pub duration_ms: u64,
    pub checks: Vec<SelfTestCheck>,
}

#[derive(Debug, Clone)]
pub struct PromptStep {
    pub expect_any: Vec<String>,
    pub send: String,
    pub optional: bool,
    pub timeout_secs: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActiveTaskProgress {
    pub task_id: String,
    pub name: String,
    pub input_file: String,
    pub started_at: String,
    pub elapsed_ms: u64,
    pub latest_line: String,
    pub progress_pct: Option<f32>,
    pub low_mem_retry: bool,
}

pub struct ActiveTaskSlot {
    pub progress: ActiveTaskProgress,
    pub started_instant: Instant,
    pub cancel_tx: Option<tokio::sync::oneshot::Sender<()>>,
    pub run_dir: Option<PathBuf>,
    pub owner_job_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GeneratedFileInfo {
    pub name: String,
    pub path: String,
    pub extension: String,
    pub size_bytes: u64,
    pub task_name: String,
    pub task_id: String,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub molecule_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InteractivePollResponse {
    pub session_id: String,
    pub alive: bool,
    pub exit_code: Option<i32>,
    pub chunk: String,
    pub next_cursor: usize,
    pub work_dir: String,
    pub input_file: String,
    pub command_history: Vec<String>,
    pub generated_files: Vec<GeneratedFileInfo>,
}

pub struct InteractiveBuffer {
    pub text: String,
    pub alive: bool,
    pub exit_code: Option<i32>,
    pub command_history: Vec<String>,
}

pub struct InteractiveSessionHandle {
    pub session_id: String,
    pub input_file: String,
    pub work_dir: PathBuf,
    pub stdin_tx: tokio::sync::mpsc::UnboundedSender<String>,
    pub kill_tx: Option<tokio::sync::oneshot::Sender<()>>,
    pub buffer: Arc<tokio::sync::Mutex<InteractiveBuffer>>,
}
