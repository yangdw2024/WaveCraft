use axum::{extract::State, http::StatusCode, response::IntoResponse, Json};
use std::fs;
use std::path::Path;
use wavecraft_core::commands::CommandGenerator;
use wavecraft_core::parser::{
    parse_bond_orders, parse_charges, parse_chg_file, parse_orbital_composition,
};

use crate::security::strip_matching_outer_quotes;
use crate::state::{err_resp, resolve_multiwfn_timeout, ApiError, AppState};
use crate::{
    persist_task_structured_artifacts, require_wavefunction_file, BondReq, ChargeCompareReq,
    ChargeReq, OrbitalCompReq, OrbitalCubeReq,
};

fn require_charge_input_file(
    file_path: &str,
    method: &str,
) -> Result<(), (StatusCode, Json<ApiError>)> {
    if CommandGenerator::charge_requires_wavefunction(method) {
        require_wavefunction_file(file_path, &format!("原子电荷分析 ({method})"))?;
    }
    let clean = strip_matching_outer_quotes(file_path);
    let clean = clean.strip_prefix(r"\\?\").unwrap_or(clean);
    let p = Path::new(clean);
    let meta = fs::metadata(p).map_err(|_| {
        err_resp(
            StatusCode::BAD_REQUEST,
            format!("输入文件不存在或不可读: {clean}"),
        )
    })?;
    if !meta.is_file() {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            format!("输入路径不是普通文件: {clean}"),
        ));
    }
    if meta.len() == 0 {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            format!("输入文件为空 (0 字节)，无法执行原子电荷分析 ({method})"),
        ));
    }
    let (atoms, _summary, _orbs) = wavecraft_core::parser::quick_inspect_file(p);
    if atoms.is_empty() {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            format!("未能从输入文件解析出有效原子结构，文件可能已截断或损坏: {clean}"),
        ));
    }
    Ok(())
}

pub(crate) async fn charges_handler(
    State(state): State<AppState>,
    Json(req): Json<ChargeReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    let cmds = CommandGenerator::charge_commands(&req.method)
        .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))?;
    require_charge_input_file(&req.file_path, &req.method)?;
    if CommandGenerator::charge_requires_2026_12(&req.method) || req.method == "AIM" {
        let ver = state.engine.probe_multiwfn_version().await;
        let contract = wavecraft_core::menu_contract::resolve_contract_for_release(
            ver.release_date.as_deref().or(ver.version.as_deref()),
        )
        .ok();
        let supported = ver.supports_2026_12_charges()
            && contract.as_ref().is_none_or(|c| c.supports_hly_charge);
        if !supported {
            let hint = if req.method == "AIM" {
                "旧版 Multiwfn 3.8 请在「全功能菜单」中使用 Menu 17 盆分析计算 AIM 电荷，或切换至 Multiwfn 2026.12.11+"
            } else {
                "旧版 Menu 7 仅支持至 20 MBIS，请在引擎设置中切换至 Multiwfn 2026.12.11+（支持 QEq/EQEq/EEQBC/HLY/MMFF94/AM1-BCC/ABCG2）"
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
    if req
        .methods
        .iter()
        .any(|m| CommandGenerator::charge_requires_wavefunction(m))
    {
        require_wavefunction_file(&req.file_path, "多方法原子电荷对比")?;
    } else {
        require_charge_input_file(&req.file_path, "QEq")?;
    }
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
    .map_err(|e| {
        err_resp(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("等值面计算线程异常: {e}"),
        )
    })?;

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
