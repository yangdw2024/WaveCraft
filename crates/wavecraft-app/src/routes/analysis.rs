use axum::{
    extract::{Path as AxumPath, Query, State},
    http::{header, HeaderValue, StatusCode},
    response::IntoResponse,
    Json,
};
use serde::Deserialize;
use std::fs;
use std::path::{Path, PathBuf};
use wavecraft_core::commands::CommandGenerator;
use wavecraft_core::cube::{DualIsosurfaceResult, Slice2DData};
use wavecraft_core::engine::MultiwfnSettingsOverrides;
use wavecraft_core::parser::{
    build_dos_curve, build_spectrum_curve, decode_text_bytes, parse_bond_orders, parse_charges,
    parse_chg_file, parse_nci_points_packed, parse_nci_points_raw_xy, parse_orbital_composition,
    parse_orbitals, parse_spectrum_peaks, parse_thermochemistry, quick_inspect_file,
};

use crate::security::strip_matching_outer_quotes;
use crate::state::{err_resp, resolve_multiwfn_timeout, ApiError, AppState};
use crate::{
    persist_synthetic_csv_artifact, persist_task_structured_artifacts, require_wavefunction_file,
    BondReq, ChargeCompareReq, ChargeReq, DosReq, EspMappedReq, IsoQuery, OrbitalCompReq,
    OrbitalCubeReq, RealspaceReq, SliceQuery, SpectrumReq, WeakReq,
};

pub(crate) async fn charges_handler(
    State(state): State<AppState>,
    Json(req): Json<ChargeReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    require_wavefunction_file(&req.file_path, &format!("原子电荷分析 ({})", req.method))?;
    let cmds = CommandGenerator::charge_commands(&req.method)
        .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))?;
    if CommandGenerator::charge_requires_2026_12(&req.method) || req.method == "AIM" {
        let ver = state.engine.probe_multiwfn_version().await;
        // Fail-closed via live menu_contract.rs resolution + version gate so legacy Multiwfn 3.8
        // never silently misinterprets Menu 7 -> 27 as Hirshfeld.
        let contract = wavecraft_core::menu_contract::resolve_contract_for_release(
            ver.release_date.as_deref().or(ver.version.as_deref()),
        )
        .ok();
        let supported = ver.supports_2026_12_charges()
            && contract.as_ref().is_none_or(|c| c.supports_hly_charge);
        if !supported {
            let hint = if req.method == "AIM" {
                "旧版 Multiwfn 3.8 请在「全功能菜单」中使用 Menu 17 盆分析计算 AIM 电荷，或切换至 Multiwfn 2026.12.11+（已内置 Menu 7→14 一键 AIM 电荷）"
            } else {
                "旧版 Menu 7 仅支持至 20 MBIS，请在引擎设置中切换至 Multiwfn 2026.12.11+"
            };
            return Err(err_resp(
                StatusCode::BAD_REQUEST,
                format!(
                    "当前 Multiwfn 版本 ({}) 不支持一键 {} 电荷：{}。",
                    ver.display_label(),
                    req.method,
                    hint
                ),
            ));
        }
    }
    let timeout_secs = resolve_multiwfn_timeout(&state, req.timeout_secs).await;
    let res = state
        .engine
        .run_multiwfn(
            &req.file_path,
            &cmds,
            &format!("电荷分析 ({})", req.method),
            timeout_secs,
        )
        .await
        .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, e))?;

    let mut charges = Vec::new();
    for gf in &res.generated_files {
        if gf.to_lowercase().ends_with(".chg") {
            if let Ok(c) = fs::read_to_string(gf) {
                charges = parse_chg_file(&c);
                if !charges.is_empty() {
                    break;
                }
            }
        }
    }
    if charges.is_empty() {
        charges = parse_charges(&res.stdout);
    }

    if !charges.is_empty() {
        let mut csv = String::from("atom_index,element,charge\n");
        for c in &charges {
            csv.push_str(&format!("{},{},{:.6}\n", c.index, c.element, c.charge));
        }
        persist_task_structured_artifacts(
            &state.engine,
            &res.task_id,
            &res.run_dir,
            &req.file_path,
            &format!("charges_{}", req.method.to_lowercase()),
            Some(&csv),
            None,
        )
        .await;
    }

    Ok(Json(serde_json::json!({
        "task_id": res.task_id,
        "method": req.method,
        "charges": charges,
        "duration_ms": res.duration_ms,
        "stdout": res.stdout,
    })))
}

pub(crate) async fn charges_compare_handler(
    State(state): State<AppState>,
    Json(req): Json<ChargeCompareReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    require_wavefunction_file(&req.file_path, "多方法原子电荷对比")?;
    let timeout_secs = resolve_multiwfn_timeout(&state, req.timeout_secs).await;
    let mut series = Vec::new();
    let mut ver_cache: Option<wavecraft_core::engine::MultiwfnVersionInfo> = None;
    for method in req.methods.into_iter().take(6) {
        let Ok(cmds) = CommandGenerator::charge_commands(&method) else {
            continue;
        };
        if CommandGenerator::charge_requires_2026_12(&method) || method == "AIM" {
            let ver = if let Some(ref v) = ver_cache {
                v.clone()
            } else {
                let probed = state.engine.probe_multiwfn_version().await;
                ver_cache = Some(probed.clone());
                probed
            };
            if !ver.supports_2026_12_charges() {
                continue;
            }
        }
        if let Ok(res) = state
            .engine
            .run_multiwfn(
                &req.file_path,
                &cmds,
                &format!("电荷对比 ({method})"),
                timeout_secs,
            )
            .await
        {
            let mut charges = Vec::new();
            for gf in &res.generated_files {
                if gf.to_lowercase().ends_with(".chg") {
                    if let Ok(c) = fs::read_to_string(gf) {
                        charges = parse_chg_file(&c);
                        if !charges.is_empty() {
                            break;
                        }
                    }
                }
            }
            if charges.is_empty() {
                charges = parse_charges(&res.stdout);
            }
            series.push(serde_json::json!({
                "method": method,
                "charges": charges,
                "duration_ms": res.duration_ms,
            }));
        }
    }
    Ok(Json(serde_json::json!({ "series": series })))
}

pub(crate) async fn bonds_handler(
    State(state): State<AppState>,
    Json(req): Json<BondReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    require_wavefunction_file(&req.file_path, &format!("键级分析 ({})", req.method))?;
    let cmds = CommandGenerator::bond_order_commands(&req.method)
        .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))?;
    let timeout_secs = resolve_multiwfn_timeout(&state, req.timeout_secs).await;
    let res = state
        .engine
        .run_multiwfn(
            &req.file_path,
            &cmds,
            &format!("键级分析 ({})", req.method),
            timeout_secs,
        )
        .await
        .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, e))?;

    let bond_orders = parse_bond_orders(&res.stdout);
    if !bond_orders.is_empty() {
        let mut csv = String::from("atom1_index,atom1,atom2_index,atom2,bond_order\n");
        for b in &bond_orders {
            csv.push_str(&format!(
                "{},{},{},{},{:.6}\n",
                b.atom1_index, b.atom1, b.atom2_index, b.atom2, b.bond_order
            ));
        }
        persist_task_structured_artifacts(
            &state.engine,
            &res.task_id,
            &res.run_dir,
            &req.file_path,
            &format!("bonds_{}", req.method.to_lowercase()),
            Some(&csv),
            None,
        )
        .await;
    }
    Ok(Json(serde_json::json!({
        "task_id": res.task_id,
        "method": req.method,
        "bond_orders": bond_orders,
        "duration_ms": res.duration_ms,
        "stdout": res.stdout,
    })))
}

pub(crate) async fn orbital_comp_handler(
    State(state): State<AppState>,
    Json(req): Json<OrbitalCompReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    require_wavefunction_file(&req.file_path, "分子轨道成分分析")?;
    let method = req.method.unwrap_or_else(|| "Mulliken".to_string());
    let cmds = CommandGenerator::orbital_composition_commands(req.orbital_index, &method);
    let timeout_secs = resolve_multiwfn_timeout(&state, req.timeout_secs).await;
    let res = state
        .engine
        .run_multiwfn(
            &req.file_path,
            &cmds,
            &format!("轨道 #{} 成分 ({})", req.orbital_index, method),
            timeout_secs,
        )
        .await
        .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, e))?;
    let compositions = parse_orbital_composition(&res.stdout);
    if !compositions.is_empty() {
        let mut csv = String::from("atom_index,element,percentage,s_pct,p_pct,d_pct\n");
        for c in &compositions {
            csv.push_str(&format!(
                "{},{},{:.4},{},{},{}\n",
                c.atom_index,
                c.element,
                c.percentage,
                c.s_pct.map(|v| format!("{v:.4}")).unwrap_or_default(),
                c.p_pct.map(|v| format!("{v:.4}")).unwrap_or_default(),
                c.d_pct.map(|v| format!("{v:.4}")).unwrap_or_default()
            ));
        }
        persist_task_structured_artifacts(
            &state.engine,
            &res.task_id,
            &res.run_dir,
            &req.file_path,
            &format!("mo{}_comp_{}", req.orbital_index, method.to_lowercase()),
            Some(&csv),
            None,
        )
        .await;
    }
    Ok(Json(serde_json::json!({
        "task_id": res.task_id,
        "orbital_index": req.orbital_index,
        "method": method,
        "compositions": compositions,
        "duration_ms": res.duration_ms,
        "stdout": res.stdout,
    })))
}

pub(crate) async fn orbital_cube_handler(
    State(state): State<AppState>,
    Json(req): Json<OrbitalCubeReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    let grid = req.grid_quality.unwrap_or_else(|| "Coarse".to_string());
    let iso = req.isovalue.unwrap_or(0.03);
    let cmds = CommandGenerator::orbital_cube_commands(req.orbital_index, &grid);
    let timeout_secs = resolve_multiwfn_timeout(&state, req.timeout_secs).await;
    let res = state
        .engine
        .run_multiwfn(
            &req.file_path,
            &cmds,
            &format!("分子轨道 #{} Cube ({})", req.orbital_index, grid),
            timeout_secs,
        )
        .await
        .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, e))?;

    let Some(cube_id) = res.cube_id.clone() else {
        let detail = if let Some(ref cpath) = res.cube_path {
            match wavecraft_core::CubeData::from_file(cpath) {
                Ok(_) => format!("Cube 文件已生成但未能加入缓存: {cpath}"),
                Err(e) => format!("Multiwfn 已生成 Cube ({cpath})，但解析失败: {e}"),
            }
        } else {
            let tail: String = res
                .stdout
                .lines()
                .rev()
                .take(8)
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect::<Vec<_>>()
                .join("\n");
            format!("Multiwfn 未生成轨道 Cube 文件（可改用较粗网格或检查日志）。\n{tail}")
        };
        return Err(err_resp(StatusCode::INTERNAL_SERVER_ERROR, detail));
    };
    let cube = state
        .engine
        .get_cached_cube(&cube_id)
        .await
        .ok_or_else(|| err_resp(StatusCode::INTERNAL_SERVER_ERROR, "Cube 缓存未命中"))?;
    let omit_mesh = req.omit_inline_mesh.unwrap_or(false);
    let full_res = req.full_res.unwrap_or(false);
    let cube_clone = cube.clone();
    let (slice_2d, isosurface) = tokio::task::spawn_blocking(move || {
        let s = cube_clone.extract_slice("xy", None);
        let iso_m = if omit_mesh {
            None
        } else {
            Some(cube_clone.extract_dual_isosurface_with_options(iso, full_res))
        };
        (s, iso_m)
    })
    .await
    .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, format!("等值面计算线程异常: {e}")))?;

    Ok(Json(serde_json::json!({
        "task_id": res.task_id,
        "cube_id": cube_id,
        "cube_path": res.cube_path,
        "duration_ms": res.duration_ms,
        "slice_2d": slice_2d,
        "isosurface": isosurface,
        "stdout": res.stdout,
    })))
}

pub(crate) async fn realspace_handler(
    State(state): State<AppState>,
    Json(req): Json<RealspaceReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    require_wavefunction_file(&req.file_path, &format!("实空间函数计算 ({})", req.func_id))?;
    let grid = req.grid_quality.unwrap_or_else(|| "Coarse".to_string());
    let iso = req.isovalue.unwrap_or(0.05);
    let plane = req.plane.unwrap_or_else(|| "xy".to_string());
    let cmds = CommandGenerator::realspace_cube_commands(&req.func_id, &grid)
        .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))?;
    let timeout_secs = resolve_multiwfn_timeout(&state, req.timeout_secs).await;
    let res = state
        .engine
        .run_multiwfn(
            &req.file_path,
            &cmds,
            &format!("实空间函数 {} ({})", req.func_id, grid),
            timeout_secs,
        )
        .await
        .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, e))?;

    let Some(cube_id) = res.cube_id.clone() else {
        let detail = if let Some(ref cpath) = res.cube_path {
            match wavecraft_core::CubeData::from_file(cpath) {
                Ok(_) => format!("Cube 文件已生成但未能加入缓存: {cpath}"),
                Err(e) => format!("Multiwfn 已生成 Cube ({cpath})，但解析失败: {e}"),
            }
        } else {
            let tail: String = res
                .stdout
                .lines()
                .rev()
                .take(8)
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect::<Vec<_>>()
                .join("\n");
            format!("Multiwfn 未生成实空间 Cube 文件（可改用较粗网格或检查日志）。\n{tail}")
        };
        return Err(err_resp(StatusCode::INTERNAL_SERVER_ERROR, detail));
    };
    let cube = state
        .engine
        .get_cached_cube(&cube_id)
        .await
        .ok_or_else(|| err_resp(StatusCode::INTERNAL_SERVER_ERROR, "Cube 缓存未命中"))?;
    let omit_mesh = req.omit_inline_mesh.unwrap_or(false);
    let full_res = req.full_res.unwrap_or(false);
    let cube_clone = cube.clone();
    let plane_clone = plane.clone();
    let slice_idx = req.slice_index;
    let (slice_2d, isosurface) = tokio::task::spawn_blocking(move || {
        let s = cube_clone.extract_slice(&plane_clone, slice_idx);
        let iso_m = if omit_mesh {
            None
        } else {
            Some(cube_clone.extract_dual_isosurface_with_options(iso, full_res))
        };
        (s, iso_m)
    })
    .await
    .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, format!("实空间等值面线程异常: {e}")))?;

    Ok(Json(serde_json::json!({
        "task_id": res.task_id,
        "cube_id": cube_id,
        "cube_path": res.cube_path,
        "duration_ms": res.duration_ms,
        "slice_2d": slice_2d,
        "isosurface": isosurface,
        "stdout": res.stdout,
    })))
}

pub(crate) async fn cube_slice_handler(
    State(state): State<AppState>,
    AxumPath(cube_id): AxumPath<String>,
    Query(q): Query<SliceQuery>,
) -> Result<Json<Slice2DData>, (StatusCode, Json<ApiError>)> {
    let cube = state
        .engine
        .get_cached_cube(&cube_id)
        .await
        .ok_or_else(|| err_resp(StatusCode::NOT_FOUND, "Cube 缓存不存在或已过期"))?;
    let plane = q.plane.unwrap_or_else(|| "xy".to_string());
    Ok(Json(cube.extract_slice(&plane, q.index)))
}

pub(crate) fn parse_custom_stops(
    low: Option<&str>,
    mid: Option<&str>,
    high: Option<&str>,
) -> Option<[[f32; 3]; 3]> {
    let l = wavecraft_core::cube::parse_hex_rgb(low?)?;
    let m = wavecraft_core::cube::parse_hex_rgb(mid?)?;
    let h = wavecraft_core::cube::parse_hex_rgb(high?)?;
    Some([l, m, h])
}

#[derive(Deserialize)]
pub(crate) struct CubeStreamQuery {
    /// Start voxel index (0-based).
    offset: Option<usize>,
    /// Max number of voxels to return (capped at 1,048,576 voxels = 4 MiB float32 LE per chunk).
    limit: Option<usize>,
}

const MAX_CUBE_STREAM_CHUNK_VOXELS: usize = 1_048_576; // 4 MiB float32 LE per request

/// Bounded binary float32-LE chunked volume endpoint for large/periodic cubes.
/// Eliminates massive JSON serialization spikes (inspired by MatterViz stream broker:
/// https://github.com/Stardust0831/Multiwfn).
pub(crate) async fn cube_stream_handler(
    State(state): State<AppState>,
    AxumPath(cube_id): AxumPath<String>,
    Query(q): Query<CubeStreamQuery>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    let cube = state
        .engine
        .get_cached_cube(&cube_id)
        .await
        .ok_or_else(|| err_resp(StatusCode::NOT_FOUND, "Cube 缓存不存在或已过期"))?;
    let total = cube.values.len();
    let offset = q.offset.unwrap_or(0).min(total);
    let limit = q
        .limit
        .unwrap_or(MAX_CUBE_STREAM_CHUNK_VOXELS)
        .clamp(1, MAX_CUBE_STREAM_CHUNK_VOXELS);
    let end = offset.saturating_add(limit).min(total);

    let mut bytes = Vec::with_capacity((end - offset) * 4);
    for &v in &cube.values[offset..end] {
        bytes.extend_from_slice(&(v as f32).to_le_bytes());
    }
    let next_offset = if end < total { end } else { total };
    let eof = end >= total;

    Ok((
        StatusCode::OK,
        [
            (axum::http::header::CONTENT_TYPE, "application/octet-stream".to_string()),
            (
                axum::http::header::HeaderName::from_static("x-cube-dims"),
                format!("{},{},{}", cube.dims[0], cube.dims[1], cube.dims[2]),
            ),
            (
                axum::http::header::HeaderName::from_static("x-cube-total-voxels"),
                total.to_string(),
            ),
            (
                axum::http::header::HeaderName::from_static("x-cube-offset"),
                offset.to_string(),
            ),
            (
                axum::http::header::HeaderName::from_static("x-cube-next-offset"),
                next_offset.to_string(),
            ),
            (
                axum::http::header::HeaderName::from_static("x-cube-eof"),
                eof.to_string(),
            ),
            (
                axum::http::header::HeaderName::from_static("x-cube-min"),
                format!("{:.8e}", cube.min_value),
            ),
            (
                axum::http::header::HeaderName::from_static("x-cube-max"),
                format!("{:.8e}", cube.max_value),
            ),
        ],
        bytes,
    ))
}

pub(crate) async fn system_memory_handler() -> impl IntoResponse {
    Json(wavecraft_core::cube::current_memory_budget())
}

pub(crate) async fn cube_isosurface_handler(
    State(state): State<AppState>,
    AxumPath(cube_id): AxumPath<String>,
    Query(q): Query<IsoQuery>,
) -> Result<Json<DualIsosurfaceResult>, (StatusCode, Json<ApiError>)> {
    extract_cube_surface(state, cube_id, q).await.map(Json)
}

pub(crate) async fn cube_isosurface_binary_handler(
    State(state): State<AppState>,
    AxumPath(cube_id): AxumPath<String>,
    Query(q): Query<IsoQuery>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    let include_colors = q.include_colors.unwrap_or(false);
    let surface = extract_cube_surface(state, cube_id, q).await?;
    let bytes = wavecraft_core::cube::encode_dual_isosurface_binary(&surface, include_colors);
    Ok(([(axum::http::header::CONTENT_TYPE, "application/octet-stream")], bytes))
}

pub(crate) async fn extract_cube_surface(
    state: AppState,
    cube_id: String,
    q: IsoQuery,
) -> Result<DualIsosurfaceResult, (StatusCode, Json<ApiError>)> {
    let cube = state
        .engine
        .get_cached_cube(&cube_id)
        .await
        .ok_or_else(|| err_resp(StatusCode::NOT_FOUND, "Cube 缓存不存在或已过期"))?;
    let iso = q.isovalue.unwrap_or(0.03);
    let color_cube = if let Some(ref ccid) = q.color_cube_id {
        state.engine.get_cached_cube(ccid).await
    } else {
        None
    };
    let mode = q.color_mode.unwrap_or_else(|| "bgr".to_string());
    let custom_range = match (q.color_min, q.color_max) {
        (Some(lo), Some(hi)) if hi > lo => Some([lo, hi]),
        _ => None,
    };
    let custom_stops = parse_custom_stops(
        q.color_low.as_deref(),
        q.color_mid.as_deref(),
        q.color_high.as_deref(),
    );
    let full_res = q.full_res.unwrap_or(false);
    tokio::task::spawn_blocking(move || {
        cube.extract_mapped_isosurface_with_options(
            iso,
            color_cube.as_deref(),
            &mode,
            custom_range,
            custom_stops,
            full_res,
        )
    })
    .await
    .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, format!("等值面映射线程异常: {e}")))
}

pub(crate) async fn esp_mapped_surface_handler(
    State(state): State<AppState>,
    Json(req): Json<EspMappedReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    require_wavefunction_file(&req.file_path, "ESP 映射表面分析")?;
    let grid = req.grid_quality.unwrap_or_else(|| "Medium".to_string());
    let iso = req.isovalue.unwrap_or(0.001);
    let use_auto = req.auto_range.unwrap_or(true);
    let custom_range = if use_auto {
        None
    } else {
        match (req.color_min_au, req.color_max_au) {
            (Some(lo), Some(hi)) if lo.is_finite() && hi.is_finite() && hi > lo => Some([lo, hi]),
            _ => None,
        }
    };
    let cmds = CommandGenerator::esp_mapped_surface_commands(&grid);
    let timeout_secs = resolve_multiwfn_timeout(&state, req.timeout_secs).await;

    // The default ESP mapped surface request uses the ρ=0.001 density isosurface; use
    // Multiwfn's native shell optimization (ESPrhoiso=0.001, ESPrhonlay=1, internal ESP)
    // only for that isovalue. Other isovalues must keep the full-grid ESP cube.
    let shell_optimized = (iso - 0.001).abs() <= 1e-9;
    let shell_overrides = MultiwfnSettingsOverrides {
        esprhoiso: Some(0.001),
        esprhonlay: Some(1),
        force_internal_esp: true,
        max_threads_override: None,
    };
    let res = if shell_optimized {
        state
            .engine
            .run_multiwfn_with_settings(
                &req.file_path,
                &cmds,
                &format!("ESP 映射表面 ({grid}, ρ={iso:.4} a.u.)"),
                timeout_secs,
                &shell_overrides,
            )
            .await
    } else {
        state
            .engine
            .run_multiwfn(
                &req.file_path,
                &cmds,
                &format!("ESP 映射表面 ({grid}, ρ={iso:.4} a.u.)"),
                timeout_secs,
            )
            .await
    }
    .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, e))?;

    let mut isosurface = None;
    let mut slice_2d = None;
    let mut applied_range = [-0.042, 0.028];
    let mut surface_range: Option<[f64; 2]> = None;
    if let Some(ref cid) = res.cube_id {
        if let Some(density_cube) = state.engine.get_cached_cube(cid).await {
            let esp_cube = if let Some(ref ccid) = res.color_cube_id {
                state.engine.get_cached_cube(ccid).await
            } else {
                None
            };
            // The shell-optimized ESP cube is zero outside the rho=0.001 shell,
            // so its slices would be empty; keep the full-grid density slice.
            if let Some(ref ec) = esp_cube {
                if !shell_optimized {
                    slice_2d = Some(ec.extract_slice("xy", None));
                } else {
                    slice_2d = Some(density_cube.extract_slice("xy", None));
                }
            } else {
                slice_2d = Some(density_cube.extract_slice("xy", None));
            }
            let custom_stops = parse_custom_stops(
                req.color_low.as_deref(),
                req.color_mid.as_deref(),
                req.color_high.as_deref(),
            );
            let dc_clone = density_cube.clone();
            let ec_clone = esp_cube.clone();
            let full_res = req.full_res.unwrap_or(false);
            let iso_res = tokio::task::spawn_blocking(move || {
                dc_clone.extract_mapped_isosurface_with_options(
                    iso,
                    ec_clone.as_deref(),
                    "bwr",
                    custom_range,
                    custom_stops,
                    full_res,
                )
            })
            .await
            .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, format!("ESP 等值面线程异常: {e}")))?;
            if let Some(r) = iso_res.color_range {
                applied_range = r;
            }
            if let Some([lo, hi]) = iso_res.surface_value_range {
                if lo.abs() < 1e-12 && hi.abs() < 1e-12 {
                    return Err(err_resp(
                        StatusCode::INTERNAL_SERVER_ERROR,
                        "Multiwfn 生成的 ESP 表面数值全为 0.0：请确认输入文件包含完整波函数系数（.fchk/.fch/.wfn/.wfx/.molden.input）且未被底层 MKL/LIBRETA 报错中断。",
                    ));
                }
            }
            surface_range = iso_res.surface_value_range;
            if !req.omit_inline_mesh.unwrap_or(false) {
                isosurface = Some(iso_res);
            }
        }
    }

    Ok(Json(serde_json::json!({
        "task_id": res.task_id,
        "cube_id": res.cube_id,
        "color_cube_id": res.color_cube_id,
        "slice_2d": slice_2d,
        "isosurface": isosurface,
        "color_range_au": applied_range,
        "surface_range_au": surface_range,
        "shell_optimized": shell_optimized,
        "duration_ms": res.duration_ms,
        "stdout": res.stdout,
    })))
}

pub(crate) async fn dos_handler(
    State(state): State<AppState>,
    Json(req): Json<DosReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    let fwhm = req.fwhm_ev.unwrap_or(0.6);
    let broadening = req.broadening.unwrap_or_else(|| "Gaussian".to_string());
    let num_points = req.num_points.unwrap_or(400);

    let mut orbitals = Vec::new();
    let mut stdout = String::new();
    let mut duration_ms = 0u128;

    let (_, _, quick_orbs) = quick_inspect_file(Path::new(&req.file_path));
    if !quick_orbs.is_empty() {
        orbitals = quick_orbs;
    }

    if orbitals.is_empty() {
        let cmds = vec!["6".into(), "3".into(), "-1".into(), "q".into()];
        let timeout_secs = resolve_multiwfn_timeout(&state, req.timeout_secs).await;
        let res = state
            .engine
            .run_multiwfn(&req.file_path, &cmds, "DOS 轨道能级提取", timeout_secs)
            .await
            .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, e))?;
        orbitals = parse_orbitals(&res.stdout);
        stdout = res.stdout;
        duration_ms = res.duration_ms;
    }

    let curve = build_dos_curve(&orbitals, fwhm, &broadening, num_points);
    if !curve.points.is_empty() {
        let mut csv = String::from("energy_ev,tdos,occupied_dos,virtual_dos\n");
        for pt in &curve.points {
            csv.push_str(&format!(
                "{:.6},{:.6},{:.6},{:.6}\n",
                pt.energy_ev, pt.tdos, pt.occupied_dos, pt.virtual_dos
            ));
        }
        persist_synthetic_csv_artifact(
            &state.engine,
            &format!("DOS 态密度 ({broadening})"),
            &req.file_path,
            "tdos",
            &csv,
        )
        .await;
    }
    Ok(Json(serde_json::json!({
        "curve": curve,
        "orbitals": orbitals,
        "duration_ms": duration_ms,
        "stdout": stdout,
    })))
}

pub(crate) async fn spectrum_handler(
    State(state): State<AppState>,
    Json(req): Json<SpectrumReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    let fwhm = req.fwhm.unwrap_or(0.0);
    let broadening = req.broadening.unwrap_or_else(|| "Gaussian".to_string());
    let num_points = req.num_points.unwrap_or(450);

    let clean_path = strip_matching_outer_quotes(&req.file_path);
    let p = Path::new(clean_path);
    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !matches!(ext.as_str(), "out" | "log" | "txt" | "dat" | "csv") {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            "仅支持读取 .out / .log / .txt / .dat / .csv 光谱数据文件",
        ));
    }
    let p_owned = p.to_path_buf();
    let spec_type_clone = req.spec_type.clone();
    let broadening_clone = broadening.clone();
    let (peaks, thermo, normal_modes, curve) = tokio::task::spawn_blocking(move || {
        let meta = fs::metadata(&p_owned).map_err(|e| format!("无法访问光谱文件: {e}"))?;
        if !meta.is_file() || meta.len() > 64 * 1024 * 1024 {
            return Err("光谱输入文件不是普通文件或体积超过 64 MB 安全上限".to_string());
        }
        let raw_bytes = fs::read(&p_owned).map_err(|e| format!("读取光谱输入文件失败: {e}"))?;
        let content = decode_text_bytes(&raw_bytes);
        let peaks = parse_spectrum_peaks(&content, &spec_type_clone);
        if peaks.is_empty() {
            return Err(format!(
                "该文件不包含 {} 光谱数据，请确认输入文件类型是否匹配。",
                spec_type_clone
            ));
        }
        let thermo = parse_thermochemistry(&content);
        let st_upper = spec_type_clone.to_ascii_uppercase();
        let normal_modes =
            if st_upper.contains("IR") || st_upper.contains("RAMAN") || st_upper.contains("VCD") {
                wavecraft_core::parser::parse_normal_modes(&content)
            } else {
                Vec::new()
            };
        let curve = build_spectrum_curve(&peaks, &spec_type_clone, fwhm, &broadening_clone, num_points);
        Ok((peaks, thermo, normal_modes, curve))
    })
    .await
    .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, format!("光谱解析线程异常: {e}")))?
    .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))?;
    if !curve.x_values.is_empty() {
        let mut csv = format!("x_{},intensity\n", req.spec_type.to_lowercase());
        for (x, y) in curve.x_values.iter().zip(curve.y_values.iter()) {
            csv.push_str(&format!("{x:.6},{y:.6}\n"));
        }
        persist_synthetic_csv_artifact(
            &state.engine,
            &format!("光谱分析 ({})", req.spec_type),
            clean_path,
            &format!("spectrum_{}", req.spec_type.to_lowercase()),
            &csv,
        )
        .await;
    }

    Ok(Json(serde_json::json!({
        "curve": curve,
        "thermochemistry": thermo,
        "peak_count": peaks.len(),
        "normal_modes": normal_modes,
    })))
}

pub(crate) async fn weak_interaction_handler(
    State(state): State<AppState>,
    Json(req): Json<WeakReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    let clean_path = strip_matching_outer_quotes(&req.file_path);
    let clean_path = clean_path.strip_prefix(r"\\?\").unwrap_or(clean_path);
    let path_obj = Path::new(clean_path);
    if !path_obj.is_file() {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            format!("输入文件不存在或不可读: {clean_path}"),
        ));
    }

    let (quick_atoms, quick_summary, _quick_orbitals) = quick_inspect_file(path_obj);
    let num_atoms = quick_summary
        .num_atoms
        .or((!quick_atoms.is_empty()).then_some(quick_atoms.len()));
    let has_wavefunction = CommandGenerator::path_likely_has_wavefunction(clean_path);

    if !has_wavefunction && CommandGenerator::weak_interaction_requires_wavefunction(&req.method) {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            format!(
                "当前文件不含波函数信息，{} 分析需要 .fchk/.fch/.wfn/.wfx/.molden 等波函数文件；纯坐标文件请改用 IGM、mIGM 或 Promolecular NCI",
                req.method
            ),
        ));
    }

    CommandGenerator::validate_weak_fragments(req.fragment_atoms.as_deref(), num_atoms)
        .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))?;

    let grid = req.grid_quality.unwrap_or_else(|| "Coarse".to_string());
    let mode = req.output_mode.unwrap_or_else(|| "scatter".to_string());
    let iso = req.isovalue.unwrap_or_else(|| {
        let m = req.method.to_uppercase();
        if m.contains("IGM") {
            0.005
        } else {
            0.5
        }
    });
    let cmds = CommandGenerator::weak_interaction_commands_for_wfn(
        &req.method,
        &grid,
        &mode,
        req.fragment_atoms.as_deref(),
        has_wavefunction,
    );

    let timeout_secs = resolve_multiwfn_timeout(&state, req.timeout_secs).await;
    let res = state
        .engine
        .run_multiwfn(
            clean_path,
            &cmds,
            &format!("弱相互作用 {} ({})", req.method, mode),
            timeout_secs,
        )
        .await
        .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, e))?;

pub(crate) fn encode_base64_f32_le(vals: &[f32]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut bytes = Vec::with_capacity(vals.len() * 4);
    for &v in vals {
        bytes.extend_from_slice(&v.to_le_bytes());
    }
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3f) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

    let mut scatter_points = Vec::new();
    let mut scatter_packed_b64 = String::new();
    let mut scatter_packed_count = 0usize;
    let mut scatter_raw_count = 0usize;
    let mut scatter_is_intra = false;
    for gf in &res.generated_files {
        let lower = gf.to_lowercase();
        if lower.ends_with("output.txt") {
            if let Ok(txt) = fs::read_to_string(gf) {
                let packed = parse_nci_points_packed(&txt, 12_000, 120_000);
                scatter_points = packed.points;
                scatter_packed_count = packed.packed_xy.len() / 2;
                scatter_raw_count = packed.raw_count;
                scatter_is_intra = packed.is_intra;
                if !packed.packed_xy.is_empty() {
                    scatter_packed_b64 = encode_base64_f32_le(&packed.packed_xy);
                }
                break;
            }
        }
    }

    let omit_mesh = req.omit_inline_mesh.unwrap_or(false);
    let full_res = req.full_res.unwrap_or(false);
    let mut slice_2d = None;
    let mut isosurface = None;
    if let Some(ref cid) = res.cube_id {
        if let Some(cube) = state.engine.get_cached_cube(cid).await {
            let color_cube = if let Some(ref ccid) = res.color_cube_id {
                state.engine.get_cached_cube(ccid).await
            } else {
                None
            };
            let (s, iso_m) = tokio::task::spawn_blocking(move || {
                let s = cube.extract_slice("xy", None);
                let iso_m = if omit_mesh {
                    None
                } else {
                    Some(cube.extract_mapped_isosurface_with_options(
                        iso,
                        color_cube.as_deref(),
                        "bgr",
                        None,
                        None,
                        full_res,
                    ))
                };
                (s, iso_m)
            })
            .await
            .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, format!("弱相互作用等值面线程异常: {e}")))?;
            slice_2d = Some(s);
            isosurface = iso_m;
        }
    }

    Ok(Json(serde_json::json!({
        "task_id": res.task_id,
        "method": req.method,
        "mode": mode,
        "scatter_points": scatter_points,
        "scatter_packed_b64": scatter_packed_b64,
        "scatter_packed_count": scatter_packed_count,
        "scatter_raw_count": scatter_raw_count,
        "scatter_is_intra": scatter_is_intra,
        "cube_id": res.cube_id,
        "color_cube_id": res.color_cube_id,
        "slice_2d": slice_2d,
        "isosurface": isosurface,
        "duration_ms": res.duration_ms,
        "stdout": res.stdout,
    })))
}

pub(crate) async fn weak_interaction_raw_scatter_handler(
    State(state): State<AppState>,
    axum::extract::Path(task_id): axum::extract::Path<String>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    if task_id.is_empty()
        || task_id.len() > 64
        || !task_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(ApiError {
                error: "无效的任务 ID".to_string(),
            }),
        ));
    }
    let cfg = state.engine.get_config().await;
    let output_path = PathBuf::from(&cfg.work_dir_root)
        .join(format!("run_{task_id}"))
        .join("output.txt");
    if !output_path.is_file() {
        return Err((
            StatusCode::NOT_FOUND,
            Json(ApiError {
                error: "未找到该任务的原始散点输出文件 (output.txt)".to_string(),
            }),
        ));
    }
    let (xy_f32, is_intra) = tokio::task::spawn_blocking(move || {
        let txt = fs::read_to_string(&output_path).map_err(|e| e.to_string())?;
        Ok::<(Vec<f32>, bool), String>(parse_nci_points_raw_xy(&txt))
    })
    .await
    .map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ApiError {
                error: format!("任务线程异常: {e}"),
            }),
        )
    })?
    .map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ApiError {
                error: format!("读取原始散点失败: {e}"),
            }),
        )
    })?;

    let point_count = xy_f32.len() / 2;
    let mut bytes = Vec::with_capacity(xy_f32.len() * 4);
    for v in xy_f32 {
        bytes.extend_from_slice(&v.to_le_bytes());
    }
    let mut resp_headers = axum::http::HeaderMap::new();
    resp_headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/octet-stream"),
    );
    if let Ok(v) = HeaderValue::from_str(&point_count.to_string()) {
        resp_headers.insert(
            axum::http::header::HeaderName::from_static("x-wavecraft-point-count"),
            v,
        );
    }
    resp_headers.insert(
        axum::http::header::HeaderName::from_static("x-wavecraft-is-intra"),
        HeaderValue::from_static(if is_intra { "1" } else { "0" }),
    );
    Ok((resp_headers, bytes))
}


