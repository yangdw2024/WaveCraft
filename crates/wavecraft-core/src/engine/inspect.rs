use super::converters::{
    convert_gaussian_chk_to_fchk, convert_orca_gbw_to_molden, convert_orca_json_to_molden,
    looks_like_orca_json, merge_summary,
};
use super::types::*;
use super::{strip_matching_quotes, MultiwfnEngine};
use crate::commands::CommandGenerator;
use crate::parser::{
    compute_bonds, compute_formula, enrich_homo_lumo, parse_orbitals, parse_wfn_info,
    parse_xyz_text, quick_inspect_file, scan_format_markers,
};
use std::fs;
use std::path::{Path, PathBuf};

impl MultiwfnEngine {
    /// Stream the primary input off the async runtime, without buffering large wavefunctions.
    pub async fn input_digest(path: String) -> Option<String> {
        tokio::task::spawn_blocking(move || {
            use std::io::Read;
            let mut f = std::fs::File::open(path).ok()?;
            if !f.metadata().ok()?.is_file() {
                return None;
            }
            let mut ctx = ring::digest::Context::new(&ring::digest::SHA256);
            let mut buf = vec![0; 128 * 1024];
            loop {
                let n = f.read(&mut buf).ok()?;
                if n == 0 {
                    break;
                }
                ctx.update(&buf[..n]);
            }
            Some(
                ctx.finish()
                    .as_ref()
                    .iter()
                    .map(|v| format!("{v:02x}"))
                    .collect::<String>(),
            )
        })
        .await
        .ok()
        .flatten()
    }

    pub async fn inspect_molecule(&self, file_path: &str) -> Result<MoleculeInspection, String> {
        let clean_path = strip_matching_quotes(file_path);
        let clean_path = clean_path.strip_prefix(r"\\?\").unwrap_or(clean_path);
        let path = Path::new(clean_path);
        if !path.exists() {
            return Err(format!("文件不存在: {clean_path}"));
        }

        let file_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(clean_path)
            .to_string();
        let extension = crate::parser::canonical_qc_extension(path);
        let file_size = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
        if file_size == 0 {
            return Err(format!("文件为空 (0 字节)，无法解析: {file_name}"));
        }

        let path_owned = path.to_path_buf();
        let ((mut atoms, mut summary, mut orbitals), format_markers) =
            tokio::task::spawn_blocking(move || {
                let quick = quick_inspect_file(&path_owned);
                let markers = scan_format_markers(&path_owned);
                (quick, markers)
            })
            .await
            .map_err(|e| format!("分子结构解析线程异常: {e}"))?;
        let mut raw_output = String::new();

        let mut multiwfn_err: Option<String> = None;
        let mut orca_conv_err: Option<String> = None;
        let mut converted_from: Option<String> = None;
        let mut effective_path_buf = PathBuf::from(clean_path);
        let mut effective_ext = extension.clone();

        // Strategy 1 & 2: Auto-convert ORCA .gbw (via multi-version orca_2mkl) or ORCA .json
        // (via orca_2json -> orca_2mkl) into an isolated ASCII-safe .molden.input so users
        // don't need manual settings.ini edits and multi-ORCA machines auto-select the right version.
        if extension == "gbw" {
            let cfg_snap = self.config.read().await.clone();
            match convert_orca_gbw_to_molden(
                path,
                &cfg_snap.work_dir_root,
                cfg_snap.multiwfn_path.as_deref(),
            )
            .await
            {
                Ok(molden_path) => {
                    effective_path_buf = molden_path;
                    effective_ext = "molden".to_string();
                    converted_from =
                        Some("ORCA .gbw → .molden.input（orca_2mkl 自动转换）".to_string());
                }
                Err(gbw_e) => {
                    // Fallback: check if a sibling <stem>.json (from orca_2json) sits next to the .gbw
                    let sibling_json = path.with_extension("json");
                    if sibling_json.is_file() && looks_like_orca_json(&sibling_json) {
                        match convert_orca_json_to_molden(
                            &sibling_json,
                            &cfg_snap.work_dir_root,
                            cfg_snap.multiwfn_path.as_deref(),
                        )
                        .await
                        {
                            Ok(molden_path) => {
                                effective_path_buf = molden_path;
                                effective_ext = "molden".to_string();
                                converted_from = Some(
                                    "ORCA .gbw 同目录 .json → .molden.input（orca_2mkl 自动转换）"
                                        .to_string(),
                                );
                            }
                            Err(json_e) => {
                                orca_conv_err =
                                    Some(format!("{gbw_e}; 同目录 .json 中转也失败: {json_e}"));
                            }
                        }
                    } else {
                        orca_conv_err = Some(gbw_e);
                    }
                }
            }
        } else if extension == "chk" {
            let cfg_snap = self.config.read().await.clone();
            match convert_gaussian_chk_to_fchk(
                path,
                &cfg_snap.work_dir_root,
                cfg_snap.multiwfn_path.as_deref(),
            )
            .await
            {
                Ok(fchk_path) => {
                    effective_path_buf = fchk_path;
                    effective_ext = "fchk".to_string();
                    converted_from = Some("Gaussian .chk → .fchk（formchk 自动转换）".to_string());
                }
                Err(chk_e) => {
                    orca_conv_err = Some(chk_e);
                }
            }
        } else if extension == "json" && looks_like_orca_json(path) {
            let cfg_snap = self.config.read().await.clone();
            match convert_orca_json_to_molden(
                path,
                &cfg_snap.work_dir_root,
                cfg_snap.multiwfn_path.as_deref(),
            )
            .await
            {
                Ok(molden_path) => {
                    effective_path_buf = molden_path;
                    effective_ext = "molden".to_string();
                    converted_from =
                        Some("ORCA .json → .molden.input（orca_2mkl 自动转换）".to_string());
                }
                Err(json_e) => {
                    return Err(format!(
                        "无法通过本机 orca_2json + orca_2mkl 解析 ORCA 波函数 JSON ({file_name})。请确认本机已安装 ORCA 并将 orca_2json / orca_2mkl 加入 PATH（或在 Multiwfn settings.ini 配置 orca_2mklpath=）。详情: {json_e}"
                    ));
                }
            }
        }

        let effective_path_str = effective_path_buf.to_string_lossy().to_string();

        // For all supported quantum formats, call Multiwfn to enrich orbitals, properties & geometry
        let is_wfn_binary_or_rich = matches!(
            effective_ext.as_str(),
            "fch"
                | "fchk"
                | "wfn"
                | "wfx"
                | "mwfn"
                | "bmwfn"
                | "mokp"
                | "47"
                | "gms"
                | "molden"
                | "gbw"
                | "chk"
                | "pdb"
                | "xyz"
                | "gjf"
                | "com"
                | "out"
                | "log"
                | "cub"
                | "cube"
        );
        // Fast-path for multi-hundred-MB / multi-GB Gaussian .fch/.fchk files (e.g. OPV tetramers):
        // when the native Rust streaming parser already extracted full geometry, energy, and orbitals
        // with 0.00e+00 Ha parity vs Multiwfn, skip blocking synchronous Multiwfn startup on open.
        // Actual analysis endpoints still invoke Multiwfn on demand.
        const LARGE_FCHK_FAST_OPEN_BYTES: u64 = 64 * 1024 * 1024;
        let skip_mwfn_on_large_fchk = matches!(effective_ext.as_str(), "fch" | "fchk")
            && file_size >= LARGE_FCHK_FAST_OPEN_BYTES
            && !atoms.is_empty()
            && !orbitals.is_empty()
            && summary.total_energy_hartree.is_some();
        if is_wfn_binary_or_rich && !skip_mwfn_on_large_fchk {
            match self
                .run_multiwfn(
                    &effective_path_str,
                    &CommandGenerator::wfn_inspect_and_xyz(),
                    &format!("解析波函数: {file_name}"),
                    60,
                )
                .await
            {
                Ok(res) => {
                    raw_output = res.stdout.clone();
                    let parsed_summary = parse_wfn_info(&res.stdout);
                    merge_summary(&mut summary, parsed_summary);

                    let parsed_orbitals = parse_orbitals(&res.stdout);
                    if !parsed_orbitals.is_empty() {
                        orbitals = parsed_orbitals;
                        enrich_homo_lumo(&mut summary, &orbitals);
                    }

                    let xyz_path = Path::new(&res.run_dir).join("wavecraft_geom.xyz");
                    if xyz_path.exists() {
                        if let Ok(xyz_content) = fs::read_to_string(&xyz_path) {
                            let parsed_atoms = parse_xyz_text(&xyz_content);
                            if !parsed_atoms.is_empty() {
                                atoms = parsed_atoms;
                            }
                        }
                    }
                }
                Err(e) => {
                    multiwfn_err = Some(e);
                }
            }
        }

        if summary.formula.is_none() && !atoms.is_empty() {
            summary.formula = Some(compute_formula(&atoms));
        }
        if summary.num_atoms.is_none() && !atoms.is_empty() {
            summary.num_atoms = Some(atoms.len());
        }

        let has_valid_data = !atoms.is_empty()
            || !orbitals.is_empty()
            || summary.num_atoms.unwrap_or(0) > 0
            || summary.num_electrons.is_some()
            || summary.total_energy_hartree.is_some();
        if !has_valid_data {
            if extension == "gbw" {
                let detail = match (orca_conv_err.as_deref(), multiwfn_err.as_deref()) {
                    (Some(a), Some(b)) if !a.is_empty() && !b.is_empty() => {
                        format!("{a} | Multiwfn: {b}")
                    }
                    (Some(a), _) if !a.is_empty() => a.to_string(),
                    (_, Some(b)) => b.to_string(),
                    _ => String::new(),
                };
                let sibling_molden = [
                    path.with_extension("molden.input"),
                    path.with_extension("molden"),
                ]
                .into_iter()
                .find(|p| p.is_file());
                let sibling_hint = match sibling_molden {
                    Some(p) => format!(
                        " 检测到同目录已有 {}，可直接加载该文件。",
                        p.file_name()
                            .and_then(|s| s.to_str())
                            .unwrap_or(".molden.input")
                    ),
                    None => String::new(),
                };
                let is_version_mismatch = detail.contains("TOrcaInfo")
                    || detail.contains("Data_size")
                    || detail.to_ascii_lowercase().contains("incompatible");
                let extra_guidance = if is_version_mismatch {
                    "检测到 ORCA 跨版本 .gbw 二进制结构不兼容（生成该文件的 ORCA 版本与本机 orca_2mkl 不一致）。建议：① 在原 ORCA 版本中运行 `orca_2mkl <basename> -molden` 生成通用的 .molden.input 再导入；② 或用原版本 `orca_2json` 先转为 .json，再在当前 ORCA 版本转回 .gbw（同时确认 settings.ini 中 orca_2mklpath= 路径正确）。"
                } else {
                    "请确认已在 Multiwfn 安装目录的 settings.ini 中正确配置 orca_2mklpath= 指向与该 .gbw 同版本的 ORCA orca_2mkl 可执行文件；若涉及不同 ORCA 版本间传输，可先用原版本 `orca_2mkl <basename> -molden` 转为 .molden.input，或通过 `orca_2json` 经 .json 格式中转。"
                };
                return Err(format!(
                    "无法通过 Multiwfn 读取 ORCA .gbw 文件 ({file_name})。{extra_guidance}{sibling_hint}{}",
                    if detail.is_empty() { String::new() } else { format!(" 详情: {detail}") }
                ));
            }
            if extension == "chk" {
                let detail = match (orca_conv_err.as_deref(), multiwfn_err.as_deref()) {
                    (Some(a), Some(b)) if !a.is_empty() && !b.is_empty() => {
                        format!("{a} | Multiwfn: {b}")
                    }
                    (Some(a), _) if !a.is_empty() => a.to_string(),
                    (_, Some(b)) => b.to_string(),
                    _ => String::new(),
                };
                return Err(format!(
                    "无法通过 Multiwfn 读取 Gaussian .chk 文件 ({file_name})。请确认已在 Multiwfn 安装目录的 settings.ini 中正确配置 formchkpath= 指向 formchk 可执行文件（或将 formchk 加入系统 PATH / GAUSS_EXEDIR），或先用 formchk 转为 .fchk。{}",
                    if detail.is_empty() { String::new() } else { format!(" 详情: {detail}") }
                ));
            }
            return Err(format!(
                "无法解析有效分子结构或波函数数据: {file_name}（文件可能已损坏、为空或不是受支持的量子化学格式）"
            ));
        }

        {
            let mut cfg = self.config.write().await;
            cfg.add_recent_file(clean_path);
            let _ = cfg.save();
        }

        let bonds = compute_bonds(&atoms);
        if summary.homo_lumo_gap_ev.is_none() && !orbitals.is_empty() {
            enrich_homo_lumo(&mut summary, &orbitals);
        }
        let capabilities = build_format_capabilities(
            &extension,
            &effective_ext,
            converted_from,
            &summary,
            &orbitals,
            &atoms,
            &format_markers,
        );

        Ok(MoleculeInspection {
            input_sha256: Self::input_digest(effective_path_str.clone()).await,
            file_path: effective_path_str,
            file_name,
            extension: extension.clone(),
            file_size,
            atoms,
            bonds,
            summary,
            orbitals,
            raw_output,
            capabilities,
        })
    }
}
