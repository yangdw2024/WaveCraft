use axum::{
    extract::{Multipart, State},
    http::StatusCode,
    response::IntoResponse,
    Json,
};
use serde::Deserialize;
use std::fs;
use std::path::{Path, PathBuf};
use tracing::info;
use wavecraft_core::commands::REALSPACE_FUNCTIONS;
use wavecraft_core::config::WaveCraftConfig;
use wavecraft_core::menu_catalog::build_full_menu_catalog;

use crate::security::{
    strip_matching_outer_quotes, validate_multiwfn_executable, validate_multiwfn_not_in_workdir,
};
use crate::state::{err_resp, ApiError, AppState};
use crate::InspectReq;

pub(crate) async fn health_handler(State(state): State<AppState>) -> impl IntoResponse {
    let cfg = state.engine.get_config().await;
    let mwfn_exists = cfg
        .multiwfn_path
        .as_deref()
        .map(|p| Path::new(p).exists())
        .unwrap_or(false);
    let mwfn_ver = if mwfn_exists {
        state.engine.probe_multiwfn_version().await
    } else {
        Default::default()
    };
    let contract_id = wavecraft_core::menu_contract::resolve_contract_for_release(
        mwfn_ver
            .release_date
            .as_deref()
            .or(mwfn_ver.version.as_deref()),
    )
    .ok()
    .map(|c| c.id);
    Json(serde_json::json!({
        "status": "ok",
        "version": env!("CARGO_PKG_VERSION"),
        "engine": "WaveCraft Rust Core",
        "multiwfn_found": mwfn_exists,
        "multiwfn_version": mwfn_ver.version,
        "multiwfn_release_date": mwfn_ver.release_date,
        "multiwfn_banner": mwfn_ver.banner_line,
        "menu_contract_id": contract_id,
        "threads": cfg.default_threads,
    }))
}

#[derive(Deserialize, Default)]
pub(crate) struct SelfTestReq {
    file_path: Option<String>,
}

pub(crate) async fn multiwfn_self_test_handler(
    State(state): State<AppState>,
    body: Option<Json<SelfTestReq>>,
) -> impl IntoResponse {
    let custom = body.and_then(|Json(r)| r.file_path);
    let report = state.engine.run_contract_self_test(custom.as_deref()).await;
    Json(report)
}

pub(crate) async fn get_config_handler(State(state): State<AppState>) -> impl IntoResponse {
    Json(state.engine.get_config().await)
}

pub(crate) async fn update_config_handler(
    State(state): State<AppState>,
    Json(cfg): Json<WaveCraftConfig>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    let cur_cfg = state.engine.get_config().await;
    if let Some(ref mp) = cfg.multiwfn_path {
        if !mp.trim().is_empty() {
            validate_multiwfn_executable(mp).map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))?;
            validate_multiwfn_not_in_workdir(mp, &cur_cfg.work_dir_root)
                .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))?;
            validate_multiwfn_not_in_workdir(mp, &cfg.work_dir_root)
                .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))?;
        }
    }
    if let Err(e) = crate::security::validate_work_dir_root(&cfg.work_dir_root) {
        return Err(err_resp(StatusCode::BAD_REQUEST, e));
    }
    state
        .engine
        .update_config(cfg)
        .await
        .map(Json)
        .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))
}

#[derive(Deserialize, Default)]
pub(crate) struct MultiwfnAutodetectReq {
    apply: Option<bool>,
    dir: Option<String>,
}

pub(crate) async fn multiwfn_autodetect_handler(
    State(state): State<AppState>,
    body: Option<Json<MultiwfnAutodetectReq>>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<ApiError>)> {
    let req = body.map(|Json(r)| r).unwrap_or_default();
    let apply = req.apply.unwrap_or(true);
    let previous_path = state.engine.get_config().await.multiwfn_path;
    let custom_dir = req
        .dir
        .as_deref()
        .map(strip_matching_outer_quotes)
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let detection = if let Some(dir) = custom_dir {
        let p = Path::new(dir);
        if !p.is_dir() {
            return Err(err_resp(
                StatusCode::BAD_REQUEST,
                format!("指定目录不存在或不是文件夹: {dir}"),
            ));
        }
        match WaveCraftConfig::detect_multiwfn_in_dir(p) {
            Some(found) => {
                let resolved = fs::canonicalize(&found).unwrap_or(found);
                let s = resolved.to_string_lossy().to_string();
                let clean = s.strip_prefix(r"\\?\").unwrap_or(&s).to_string();
                wavecraft_core::MultiwfnDetection {
                    found: true,
                    path: Some(clean),
                    source: "手动指定目录".to_string(),
                    searched_roots: vec![p.to_string_lossy().to_string()],
                    env_vars_checked: Vec::new(),
                    env_vars_set: Vec::new(),
                }
            }
            None => wavecraft_core::MultiwfnDetection {
                found: false,
                path: None,
                source: String::new(),
                searched_roots: vec![p.to_string_lossy().to_string()],
                env_vars_checked: Vec::new(),
                env_vars_set: Vec::new(),
            },
        }
    } else {
        WaveCraftConfig::detect_multiwfn_detailed()
    };

    let mut applied = false;
    let mut hints: Vec<String> = Vec::new();
    let message = if let Some(path) = detection.path.clone() {
        if apply {
            let mut cfg = state.engine.get_config().await;
            if let Err(e) = validate_multiwfn_executable(&path)
                .and_then(|_| validate_multiwfn_not_in_workdir(&path, &cfg.work_dir_root))
            {
                return Err(err_resp(StatusCode::BAD_REQUEST, e));
            }
            cfg.multiwfn_path = Some(path.clone());
            state
                .engine
                .update_config(cfg)
                .await
                .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))?;
            applied = true;
            format!(
                "已自动发现并连接 Multiwfn：{}（来源：{}）。",
                path, detection.source
            )
        } else {
            format!("已发现 Multiwfn：{}（来源：{}）。", path, detection.source)
        }
    } else {
        hints.push("从官方下载页获取 Multiwfn：http://sobereva.com/multiwfn/download.html ，解压到不含中文/空格的目录（例如 X:\\Multiwfn\\Multiwfn_3.8_bin_Win64\\）。".to_string());
        hints.push("可执行文件名需为 Multiwfn.exe / Multiwfn_noGUI.exe（Windows）或 Multiwfn_noGUI（Linux/macOS）。".to_string());
        hints.push("也可设置环境变量 WAVECRAFT_MULTIWFN_PATH 指向可执行文件完整路径，然后重启 WaveCraft；或在下方「可执行文件路径」直接粘贴完整路径并点击保存。".to_string());
        if !detection.env_vars_set.is_empty() {
            hints.push(format!(
                "检测到以下相关环境变量，但未指向有效可执行文件：{}",
                detection.env_vars_set.join("；")
            ));
        }
        "未在本机常见位置自动发现 Multiwfn 可执行文件。请按下方指引手动指定路径或配置环境变量。"
            .to_string()
    };

    Ok(Json(serde_json::json!({
        "found": detection.found,
        "multiwfn_path": detection.path,
        "previous_path": previous_path,
        "changed": detection.path.is_some() && detection.path != previous_path,
        "applied": applied,
        "source": detection.source,
        "searched_roots": detection.searched_roots,
        "env_vars_checked": detection.env_vars_checked,
        "env_vars_set": detection.env_vars_set,
        "message": message,
        "hints": hints,
    })))
}

pub(crate) async fn examples_handler(State(state): State<AppState>) -> impl IntoResponse {
    let cfg = state.engine.get_config().await;
    Json(cfg.list_example_files())
}

pub(crate) async fn menu_catalog_handler() -> impl IntoResponse {
    Json(serde_json::json!({
        "categories": build_full_menu_catalog(),
        "realspace_functions": REALSPACE_FUNCTIONS,
    }))
}

pub(crate) async fn list_tasks_handler(State(state): State<AppState>) -> impl IntoResponse {
    Json(state.engine.list_tasks().await)
}

pub(crate) async fn clear_tasks_handler(State(state): State<AppState>) -> impl IntoResponse {
    state.engine.clear_tasks().await;
    Json(serde_json::json!({ "cleared": true }))
}

pub(crate) async fn upload_handler(
    State(state): State<AppState>,
    mut multipart: Multipart,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    let cfg = state.engine.get_config().await;
    let upload_dir = PathBuf::from(&cfg.work_dir_root).join("uploads");
    fs::create_dir_all(&upload_dir).map_err(|e| {
        err_resp(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("创建上传目录失败: {e}"),
        )
    })?;

    if let Some(mut field) = multipart
        .next_field()
        .await
        .map_err(|e| err_resp(StatusCode::BAD_REQUEST, format!("读取上传流失败: {e}")))?
    {
        let raw_name = field.file_name().unwrap_or("uploaded.fchk").to_string();
        let clean_name = Path::new(&raw_name)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("uploaded.fchk")
            .trim()
            .to_string();
        let has_invalid_char = clean_name.chars().any(|c| {
            c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*')
        });
        if clean_name.is_empty()
            || clean_name == "."
            || clean_name == ".."
            || clean_name.ends_with('.')
            || clean_name.ends_with(' ')
            || has_invalid_char
        {
            return Err(err_resp(
                StatusCode::BAD_REQUEST,
                "非法文件名：包含系统不允许的字符或路径段",
            ));
        }
        let upper_name = clean_name.to_ascii_uppercase();
        let ext = Path::new(&clean_name)
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        let allowed_no_ext = matches!(
            upper_name.as_str(),
            "DOSCAR" | "EIGENVAL" | "POSCAR" | "CONTCAR"
        );
        let allowed_ext = matches!(
            ext.as_str(),
            "fch"
                | "fchk"
                | "wfn"
                | "wfx"
                | "mwfn"
                | "bmwfn"
                | "mokp"
                | "molden"
                | "gbw"
                | "chk"
                | "pdb"
                | "xyz"
                | "cub"
                | "cube"
                | "out"
                | "log"
                | "gjf"
                | "com"
                | "mol"
                | "mol2"
                | "cif"
                | "poscar"
                | "vasp"
                | "pdos"
                | "dos"
                | "dat"
                | "txt"
                | "chg"
                | "pqr"
                | "inp"
                | "json"
                | "47"
                | "31"
                | "37"
        );
        if !allowed_no_ext && !allowed_ext {
            return Err(err_resp(
                StatusCode::BAD_REQUEST,
                format!("安全拦截: 不支持的上传文件类型 (.{ext})，仅允许受支持的量子化学/结构/电子态文件"),
            ));
        }
        let unique_prefix = &uuid::Uuid::new_v4().simple().to_string()[..8];
        let dest = upload_dir.join(format!("{unique_prefix}_{clean_name}"));

        let mut file = tokio::fs::File::create(&dest).await.map_err(|e| {
            err_resp(
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("创建目标文件失败: {e}"),
            )
        })?;

        let mut total_bytes: usize = 0;
        while let Some(chunk) = field
            .chunk()
            .await
            .map_err(|e| err_resp(StatusCode::BAD_REQUEST, format!("读取文件块失败: {e}")))?
        {
            total_bytes += chunk.len();
            tokio::io::AsyncWriteExt::write_all(&mut file, &chunk)
                .await
                .map_err(|e| {
                    err_resp(
                        StatusCode::INTERNAL_SERVER_ERROR,
                        format!("写入文件失败: {e}"),
                    )
                })?;
        }
        tokio::io::AsyncWriteExt::flush(&mut file).await.ok();
        drop(file);

        if ext == "json" {
            if total_bytes > 4 * 1024 * 1024 {
                let _ = fs::remove_file(&dest);
                return Err(err_resp(
                    StatusCode::BAD_REQUEST,
                    "安全拦截: JSON 契约文件体积超出 4 MB 安全上限",
                ));
            }
            let raw_json = fs::read_to_string(&dest).map_err(|e| {
                let _ = fs::remove_file(&dest);
                err_resp(
                    StatusCode::BAD_REQUEST,
                    format!("读取 UTF-8 JSON 契约失败: {e}"),
                )
            })?;
            let (staged_xyz, contract) =
                wavecraft_core::resolve_opv_molecule_structure(&raw_json, None, &upload_dir)
                    .map_err(|e| {
                        let _ = fs::remove_file(&dest);
                        err_resp(
                            StatusCode::BAD_REQUEST,
                            format!("安全拦截: 仅支持有效的 opv.molecule.v1 分子契约 JSON ({e})"),
                        )
                    })?;
            let _ = fs::remove_file(&dest);
            let mut xyz_path_str = staged_xyz.to_string_lossy().to_string();
            if let Ok(c) = fs::canonicalize(&staged_xyz) {
                let s = c.to_string_lossy().to_string();
                xyz_path_str = s.strip_prefix(r"\\?\").unwrap_or(&s).to_string();
            }
            info!(
                "成功导入 opv.molecule.v1 分子契约: {} -> {}",
                contract.molecule.name, xyz_path_str
            );
            return Ok(Json(serde_json::json!({
                "file_path": xyz_path_str,
                "file_name": clean_name,
                "size_bytes": total_bytes,
                "opv_contract": contract,
            })));
        }

        let mut file_path = dest.to_string_lossy().to_string();
        if let Ok(c) = fs::canonicalize(&dest) {
            let s = c.to_string_lossy().to_string();
            file_path = s.strip_prefix(r"\\?\").unwrap_or(&s).to_string();
        }

        info!("成功接收上传文件: {clean_name} ({total_bytes} 字节), 路径: {file_path}");

        return Ok(Json(serde_json::json!({
            "file_path": file_path,
            "file_name": clean_name,
            "size_bytes": total_bytes,
        })));
    }

    Err(err_resp(StatusCode::BAD_REQUEST, "未收到有效文件字段"))
}

pub(crate) async fn inspect_handler(
    State(state): State<AppState>,
    Json(req): Json<InspectReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    let clean_path = strip_matching_outer_quotes(&req.file_path);
    let clean_path = clean_path.strip_prefix(r"\\?\").unwrap_or(clean_path);
    if clean_path.to_ascii_lowercase().ends_with(".json") {
        let cfg = state.engine.get_config().await;
        let staging_dir = PathBuf::from(&cfg.work_dir_root).join("uploads");
        let raw_json = fs::read_to_string(clean_path).map_err(|e| {
            err_resp(
                StatusCode::BAD_REQUEST,
                format!("读取 opv.molecule.v1 契约文件失败: {e}"),
            )
        })?;
        let (resolved_path, _) = wavecraft_core::resolve_opv_molecule_structure(
            &raw_json,
            Some(Path::new(clean_path)),
            &staging_dir,
        )
        .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))?;
        let resolved_str = resolved_path.to_string_lossy().to_string();
        let resolved_clean = resolved_str.strip_prefix(r"\\?\").unwrap_or(&resolved_str);
        return state
            .engine
            .inspect_molecule(resolved_clean)
            .await
            .map(Json)
            .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e));
    }
    state
        .engine
        .inspect_molecule(clean_path)
        .await
        .map(Json)
        .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))
}

#[derive(Deserialize)]
pub(crate) struct OpvImportReq {
    #[serde(default)]
    pub(crate) file_path: Option<String>,
    #[serde(default)]
    pub(crate) raw_json: Option<String>,
}

pub(crate) async fn opv_import_molecule_handler(
    State(state): State<AppState>,
    Json(req): Json<OpvImportReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    let cfg = state.engine.get_config().await;
    let staging_dir = PathBuf::from(&cfg.work_dir_root).join("uploads");
    let source_path_buf = req
        .file_path
        .as_deref()
        .map(strip_matching_outer_quotes)
        .map(|s| s.strip_prefix(r"\\?\").unwrap_or(s))
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from);

    let json_payload = if let Some(raw) = req
        .raw_json
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        raw.to_string()
    } else if let Some(ref p) = source_path_buf {
        fs::read_to_string(p).map_err(|e| {
            err_resp(
                StatusCode::BAD_REQUEST,
                format!("读取 opv.molecule.v1 文件失败: {e}"),
            )
        })?
    } else {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            "请提供 opv.molecule.v1 的 raw_json 文本或本地文件路径 file_path",
        ));
    };

    let (resolved_path, contract) = wavecraft_core::resolve_opv_molecule_structure(
        &json_payload,
        source_path_buf.as_deref(),
        &staging_dir,
    )
    .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))?;

    let raw_resolved = resolved_path.to_string_lossy().to_string();
    let clean_resolved = raw_resolved
        .strip_prefix(r"\\?\")
        .unwrap_or(&raw_resolved)
        .to_string();
    let inspection = state
        .engine
        .inspect_molecule(&clean_resolved)
        .await
        .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))?;

    Ok(Json(serde_json::json!({
        "ok": true,
        "resolved_file_path": clean_resolved,
        "contract": contract,
        "inspection": inspection,
    })))
}
