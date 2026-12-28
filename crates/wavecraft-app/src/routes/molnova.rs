use axum::{extract::State, http::StatusCode, response::IntoResponse, Json};
use serde::Deserialize;
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use uuid::Uuid;

use crate::security::{sanitize_report_filename, validate_molnova_executable};
use crate::state::{err_resp, ApiError, AppState};

fn detect_molnova_binary(work_dir_root: &str) -> Option<(PathBuf, String)> {
    if let Ok(raw) = env::var("MOLNOVA_BIN") {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            if let Ok(valid) = validate_molnova_executable(trimmed, work_dir_root) {
                return Some((valid, "MOLNOVA_BIN".to_string()));
            }
        }
    }

    let path_var = env::var_os("PATH")?;
    let candidates: &[&str] = if cfg!(windows) {
        &["molnova.exe", "molnova"]
    } else {
        &["molnova"]
    };
    for dir in env::split_paths(&path_var) {
        for bin_name in candidates {
            let candidate = dir.join(bin_name);
            if candidate.is_file() {
                let s = candidate.to_string_lossy();
                if let Ok(valid) = validate_molnova_executable(&s, work_dir_root) {
                    return Some((valid, "PATH".to_string()));
                }
            }
        }
    }
    None
}

fn clean_display_path(p: &Path) -> String {
    let s = p.to_string_lossy().to_string();
    s.strip_prefix(r"\\?\").unwrap_or(&s).to_string()
}

pub(crate) async fn molnova_status_handler(State(state): State<AppState>) -> impl IntoResponse {
    let cfg = state.engine.get_config().await;
    match detect_molnova_binary(&cfg.work_dir_root) {
        Some((bin, source)) => Json(serde_json::json!({
            "found": true,
            "binary_path": clean_display_path(&bin),
            "source": source,
        })),
        None => Json(serde_json::json!({
            "found": false,
            "binary_path": serde_json::Value::Null,
            "source": serde_json::Value::Null,
        })),
    }
}

#[derive(Deserialize)]
pub(crate) struct LaunchMolNovaReq {
    pub(crate) scene_json: String,
    #[serde(default)]
    pub(crate) xyz_content: Option<String>,
    #[serde(default)]
    pub(crate) stem: Option<String>,
}

pub(crate) async fn launch_molnova_handler(
    State(state): State<AppState>,
    Json(req): Json<LaunchMolNovaReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    let parsed: serde_json::Value = serde_json::from_str(&req.scene_json).map_err(|e| {
        err_resp(
            StatusCode::BAD_REQUEST,
            format!("molnova.scene.v1 JSON 解析失败: {e}"),
        )
    })?;
    let schema = parsed.get("schema").and_then(|v| v.as_str()).unwrap_or("");
    if schema != wavecraft_core::MOLNOVA_SCENE_SCHEMA {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            format!(
                "不支持的场景契约 '{schema}'（需要 {}）",
                wavecraft_core::MOLNOVA_SCENE_SCHEMA
            ),
        ));
    }

    let cfg = state.engine.get_config().await;
    let raw_stem = req
        .stem
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("wavecraft_scene");
    let safe_stem = sanitize_report_filename(raw_stem)
        .unwrap_or_else(|_| "wavecraft_scene".to_string());
    let short_id = &Uuid::new_v4().simple().to_string()[..8];
    let handoff_dir = PathBuf::from(&cfg.work_dir_root)
        .join("molnova_handoff")
        .join(format!("{safe_stem}_{short_id}"));
    fs::create_dir_all(&handoff_dir)
        .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, format!("创建场景目录失败: {e}")))?;

    if let Some(xyz) = req
        .xyz_content
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let xyz_path = handoff_dir.join(format!("{safe_stem}.xyz"));
        fs::write(&xyz_path, xyz).map_err(|e| {
            err_resp(
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("写入伴随 XYZ 坐标失败: {e}"),
            )
        })?;
    }

    let scene_path = handoff_dir.join(format!("{safe_stem}.molnova.scene.v1.json"));
    let pretty = serde_json::to_string_pretty(&parsed).unwrap_or(req.scene_json);
    fs::write(&scene_path, pretty).map_err(|e| {
        err_resp(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("写入 molnova.scene.v1 清单失败: {e}"),
        )
    })?;

    let scene_display = clean_display_path(&scene_path);
    let Some((bin_path, source)) = detect_molnova_binary(&cfg.work_dir_root) else {
        return Ok(Json(serde_json::json!({
            "ok": false,
            "launched": false,
            "scene_path": scene_display,
            "message": "未在 PATH 或 MOLNOVA_BIN 检测到本机 MolNova，已将场景包暂存本地，可手动打开或先安装 MolNova。"
        })));
    };

    let mut cmd = Command::new(&bin_path);
    cmd.arg(&scene_path)
        .current_dir(&handoff_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    cmd.spawn().map_err(|e| {
        err_resp(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("唤起 MolNova 进程失败: {e}"),
        )
    })?;

    Ok(Json(serde_json::json!({
        "ok": true,
        "launched": true,
        "binary_path": clean_display_path(&bin_path),
        "source": source,
        "scene_path": scene_display,
        "message": format!("已通过 {source} 唤起 MolNova 加载 600 DPI 场景包"),
    })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn molnova_executable_rejects_non_allowlisted_and_workdir_paths() {
        let base = std::env::temp_dir().join(format!("wc_molnova_sec_{}", Uuid::new_v4().simple()));
        let work_root = base.join("workspace_runs");
        let bin_dir = base.join("bin");
        let _ = fs::create_dir_all(&work_root);
        let _ = fs::create_dir_all(&bin_dir);

        let bad_name = bin_dir.join("cmd.exe");
        let _ = fs::write(&bad_name, b"stub");
        assert!(validate_molnova_executable(&bad_name.to_string_lossy(), &work_root.to_string_lossy()).is_err());

        let inside_work = work_root.join("molnova.exe");
        let _ = fs::write(&inside_work, b"stub");
        assert!(validate_molnova_executable(&inside_work.to_string_lossy(), &work_root.to_string_lossy()).is_err());

        let valid_bin = bin_dir.join("molnova.exe");
        let _ = fs::write(&valid_bin, b"stub");
        assert!(validate_molnova_executable(&valid_bin.to_string_lossy(), &work_root.to_string_lossy()).is_ok());

        let _ = fs::remove_dir_all(&base);
    }
}
