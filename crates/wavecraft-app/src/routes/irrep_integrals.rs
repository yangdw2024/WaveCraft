use axum::{extract::State, http::StatusCode, response::IntoResponse, Json};
use serde::Deserialize;
use std::fs;
use std::path::Path;
use wavecraft_core::commands::CommandGenerator;
use wavecraft_core::parser::{parse_orbital_irrep_report, parse_two_electron_integrals};

use crate::state::{err_resp, resolve_multiwfn_timeout, ApiError, AppState};
use crate::{persist_task_structured_artifacts, require_wavefunction_file};

#[derive(Deserialize)]
pub(crate) struct OrbitalIrrepReq {
    pub(crate) file_path: String,
    #[serde(default)]
    pub(crate) scope: Option<String>,
    #[serde(default)]
    pub(crate) purity_tolerance: Option<String>,
    #[serde(default)]
    pub(crate) abelian_only: Option<bool>,
    pub(crate) timeout_secs: Option<u64>,
}

#[derive(Deserialize)]
pub(crate) struct TwoElectronIntegralReq {
    pub(crate) file_path: String,
    pub(crate) orb_i: usize,
    pub(crate) orb_j: usize,
    #[serde(default)]
    pub(crate) range_sep_omega: Option<f64>,
    pub(crate) timeout_secs: Option<u64>,
}

pub(crate) async fn orbital_irrep_handler(
    State(state): State<AppState>,
    Json(req): Json<OrbitalIrrepReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    require_wavefunction_file(&req.file_path, "轨道与电子态不可约表示分析 (Menu 6→39)")?;
    let ver = state.engine.probe_multiwfn_version().await;
    if !ver.supports_2026_12_16_irrep() {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            format!(
                "当前 Multiwfn 版本 ({}) 不支持 Menu 6→39 不可约表示与纯度分解，请升级至 Multiwfn 2026.12.24+。",
                ver.display_label()
            ),
        ));
    }

    let scope = req.scope.as_deref().unwrap_or("occupied");
    let tol = req.purity_tolerance.as_deref().unwrap_or("normal");
    let abelian = req.abelian_only.unwrap_or(false);
    let cmds = CommandGenerator::orbital_irrep_commands(scope, tol, abelian)
        .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))?;
    let timeout_secs = resolve_multiwfn_timeout(&state, req.timeout_secs).await;

    let res = state
        .engine
        .run_multiwfn(
            &req.file_path,
            &cmds,
            "轨道与电子态不可约表示 (Menu 6→39)",
            timeout_secs,
        )
        .await
        .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, e))?;

    let mut orbsym_txt: Option<String> = None;
    for gf in &res.generated_files {
        let is_orbsym = Path::new(gf)
            .file_name()
            .and_then(|n| n.to_str())
            .is_some_and(|n| n.eq_ignore_ascii_case("orbsym.txt"));
        if is_orbsym {
            orbsym_txt = fs::read_to_string(gf).ok();
            break;
        }
    }

    let report = parse_orbital_irrep_report(&res.stdout, orbsym_txt.as_deref());
    if !report.orbitals.is_empty() {
        let mut csv =
            String::from("orbital_index,spin_type,energy_ev,occupancy,irrep,purity_pct,details\n");
        for o in &report.orbitals {
            csv.push_str(&format!(
                "{},{},{:.4},{:.5},{},{:.2},\"{}\"\n",
                o.index,
                o.spin_type,
                o.energy_ev,
                o.occupancy,
                o.irrep,
                o.purity_pct,
                o.details.as_deref().unwrap_or("").replace('"', "'")
            ));
        }
        let report_json = serde_json::to_value(&report).unwrap_or(serde_json::Value::Null);
        persist_task_structured_artifacts(
            &state.engine,
            &res.task_id,
            &res.run_dir,
            &req.file_path,
            "orbital_irrep_purity",
            Some(&csv),
            Some(&report_json),
        )
        .await;
    }

    Ok(Json(serde_json::json!({
        "task_id": res.task_id,
        "duration_ms": res.duration_ms,
        "report": report,
        "stdout": res.stdout,
    })))
}

pub(crate) async fn two_electron_integrals_handler(
    State(state): State<AppState>,
    Json(req): Json<TwoElectronIntegralReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    require_wavefunction_file(&req.file_path, "双电子库仑与交换排斥积分 (Menu 200→17)")?;
    let ver = state.engine.probe_multiwfn_version().await;
    if !ver.supports_2026_12_21_coupling() {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            format!(
                "当前 Multiwfn 版本 ({}) 不含 OpenMP 重写版 Menu 200→17 双电子积分引擎，请升级至 Multiwfn 2026.12.24+。",
                ver.display_label()
            ),
        ));
    }

    let cmds = CommandGenerator::two_electron_orbital_integral_commands(
        req.orb_i,
        req.orb_j,
        req.range_sep_omega,
    )
    .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))?;
    let timeout_secs = resolve_multiwfn_timeout(&state, req.timeout_secs).await;

    let res = state
        .engine
        .run_multiwfn(
            &req.file_path,
            &cmds,
            &format!("双电子库仑/交换积分 (#{}, #{})", req.orb_i, req.orb_j),
            timeout_secs,
        )
        .await
        .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, e))?;

    let op_label = req
        .range_sep_omega
        .map(|w| format!("erf({w:.4}·r12)/r12"))
        .unwrap_or_else(|| "1/r12".to_string());

    let parsed = parse_two_electron_integrals(&res.stdout, req.orb_i, req.orb_j, &op_label)
        .ok_or_else(|| {
            err_resp(
                StatusCode::BAD_REQUEST,
                "未能从 Multiwfn 输出中解析出双电子积分，请检查分子轨道编号是否在有效范围内。",
            )
        })?;

    let json_val = serde_json::to_value(&parsed).unwrap_or(serde_json::Value::Null);
    persist_task_structured_artifacts(
        &state.engine,
        &res.task_id,
        &res.run_dir,
        &req.file_path,
        &format!("orb2e_{}_{}", req.orb_i, req.orb_j),
        None,
        Some(&json_val),
    )
    .await;

    Ok(Json(serde_json::json!({
        "task_id": res.task_id,
        "duration_ms": res.duration_ms,
        "result": parsed,
        "stdout": res.stdout,
    })))
}
