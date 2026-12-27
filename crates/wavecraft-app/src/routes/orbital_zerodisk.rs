use axum::{extract::State, http::StatusCode, response::IntoResponse, Json};
use serde::Deserialize;
use std::path::PathBuf;
use std::time::Instant;
use uuid::Uuid;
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

/// Extract pre-contracted, pre-normalized Cartesian GTO primitives for WebGPU WGSL
/// client-side orbital evaluation (`0` Multiwfn subprocesses, `0` `.cub` disk writes).
pub(crate) async fn orbital_zero_disk_basis_handler(
    Json(req): Json<ZeroDiskBasisReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    require_wavefunction_file(&req.file_path, "WebGPU 零落盘分子轨道实时预览")?;
    let path = sanitize_wavefunction_path(&req.file_path);
    let grid = req.grid_quality.unwrap_or_else(|| "Medium".to_string());
    let orb = req.orbital_index;

    let t0 = Instant::now();
    let payload = tokio::task::spawn_blocking(move || extract_zero_disk_mo_payload(&path, orb, &grid))
        .await
        .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, format!("基组提取线程异常: {e}")))?
        .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))?;
    let duration_ms = t0.elapsed().as_millis() as u64;

    Ok(Json(serde_json::json!({
        "duration_ms": duration_ms,
        "payload": payload,
    })))
}

/// Server-side multi-core Rayon zero-disk MO evaluation fallback (still `0` Multiwfn subprocesses
/// and `0` `.cub` disk writes), caching the in-memory `CubeData` in the bounded LRU cache.
pub(crate) async fn orbital_zero_disk_cube_handler(
    State(state): State<AppState>,
    Json(req): Json<ZeroDiskCubeReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    require_wavefunction_file(&req.file_path, "零落盘分子轨道网格计算")?;
    let path = sanitize_wavefunction_path(&req.file_path);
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
    .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, format!("零落盘网格计算线程异常: {e}")))?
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
