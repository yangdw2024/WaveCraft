use axum::{extract::State, http::StatusCode, response::IntoResponse, Json};
use serde::Deserialize;
use std::path::{Path, PathBuf};
use std::time::Instant;
use uuid::Uuid;
use wavecraft_core::commands::CommandGenerator;
use wavecraft_core::gto::{evaluate_mo_cube_cpu, extract_zero_disk_mo_payload};
use wavecraft_core::parser::quick_inspect_file;

use crate::require_wavefunction_file;
use crate::security::strip_matching_outer_quotes;
use crate::state::{err_resp, ApiError, AppState};

#[derive(Deserialize)]
pub(crate) struct ZeroDiskBasisReq {
    pub(crate) file_path: String,
    pub(crate) orbital_index: usize,
    #[serde(default)]
    pub(crate) grid_quality: Option<String>,
}

#[derive(Deserialize)]
pub(crate) struct ZeroDiskCubeReq {
    pub(crate) file_path: String,
    pub(crate) orbital_index: usize,
    #[serde(default)]
    pub(crate) grid_quality: Option<String>,
    #[serde(default)]
    pub(crate) isovalue: Option<f64>,
    #[serde(default)]
    pub(crate) full_res: Option<bool>,
}

fn sanitize_wavefunction_path(raw: &str) -> PathBuf {
    let clean = strip_matching_outer_quotes(raw);
    let clean = clean.strip_prefix(r"\\?\").unwrap_or(clean);
    PathBuf::from(clean)
}

async fn resolve_gto_readable_path(
    state: &AppState,
    path: PathBuf,
) -> Result<PathBuf, (StatusCode, Json<ApiError>)> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !matches!(ext.as_str(), "bmwfn" | "mwfn") {
        return Ok(path);
    }
    let (cmds, expected_name) = CommandGenerator::export_commands("fch")
        .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))?;
    let path_str = path.to_string_lossy().to_string();
    let res = state
        .engine
        .run_multiwfn(&path_str, &cmds, "桥接 .bmwfn/.mwfn 基组供 WebGPU 预览", 60)
        .await
        .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))?;
    let converted = Path::new(&res.run_dir).join(&expected_name);
    if converted.is_file() {
        return Ok(converted);
    }
    for gf in &res.generated_files {
        if gf.to_ascii_lowercase().ends_with(".fch") && Path::new(gf).is_file() {
            return Ok(PathBuf::from(gf));
        }
    }
    Err(err_resp(
        StatusCode::BAD_REQUEST,
        "无法将 .bmwfn/.mwfn 桥接为 WebGPU 基组结构，请切换至 Multiwfn Cube (5→4) 模式。",
    ))
}

pub(crate) async fn orbital_zero_disk_basis_handler(
    State(state): State<AppState>,
    Json(req): Json<ZeroDiskBasisReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    require_wavefunction_file(&req.file_path, "WebGPU 零落盘分子轨道实时预览")?;
    let orig_path = sanitize_wavefunction_path(&req.file_path);
    let path = resolve_gto_readable_path(&state, orig_path).await?;
    let grid = req.grid_quality.unwrap_or_else(|| "Medium".to_string());
    let orb = req.orbital_index;

    let t0 = Instant::now();
    let payload =
        tokio::task::spawn_blocking(move || extract_zero_disk_mo_payload(&path, orb, &grid))
            .await
            .map_err(|e| {
                err_resp(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    format!("基组提取线程异常: {e}"),
                )
            })?
            .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))?;
    let duration_ms = t0.elapsed().as_millis() as u64;

    Ok(Json(serde_json::json!({
        "duration_ms": duration_ms,
        "payload": payload,
    })))
}

pub(crate) async fn orbital_zero_disk_cube_handler(
    State(state): State<AppState>,
    Json(req): Json<ZeroDiskCubeReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    require_wavefunction_file(&req.file_path, "零落盘分子轨道网格计算")?;
    let orig_path = sanitize_wavefunction_path(&req.file_path);
    let path = resolve_gto_readable_path(&state, orig_path).await?;
    let grid = req.grid_quality.unwrap_or_else(|| "Medium".to_string());
    let iso = req.isovalue.unwrap_or(0.03);
    let full_res = req.full_res.unwrap_or(false);
    let orb = req.orbital_index;

    let t0 = Instant::now();
    let (payload, cube, slice_2d, isosurface) = tokio::task::spawn_blocking(move || {
        let payload = extract_zero_disk_mo_payload(&path, orb, &grid)?;
        let (atoms, _, _) = quick_inspect_file(&path);
        let cube = evaluate_mo_cube_cpu(&payload, &atoms);
        let slice_2d = cube.extract_slice("xy", None);
        let iso_mesh = cube.extract_dual_isosurface_with_options(iso, full_res);
        Ok::<_, String>((payload, cube, slice_2d, iso_mesh))
    })
    .await
    .map_err(|e| {
        err_resp(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("零落盘网格计算线程异常: {e}"),
        )
    })?
    .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))?;

    let duration_ms = t0.elapsed().as_millis() as u64;
    let cube_id = format!("zerodisk_{}", Uuid::new_v4().simple());
    let _ = state.engine.cache_cube(cube_id.clone(), cube).await;

    Ok(Json(serde_json::json!({
        "cube_id": cube_id,
        "duration_ms": duration_ms,
        "source_format": payload.source_format,
        "num_primitives": payload.num_primitives,
        "grid_dims": payload.grid_dims,
        "slice_2d": slice_2d,
        "isosurface": isosurface,
    })))
}
