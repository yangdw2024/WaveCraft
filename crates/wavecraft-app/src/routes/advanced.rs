use axum::{extract::State, http::StatusCode, response::IntoResponse, Json};
use serde::Deserialize;
use std::fs;
use std::path::Path;
use wavecraft_core::commands::CommandGenerator;
use wavecraft_core::engine::MultiwfnEngine;
use wavecraft_core::parser::{
    extract_energy_profile_point, parse_aim_paths, parse_aromaticity, parse_bond_orders,
    parse_cdft_fukui, parse_charges, parse_critical_points, parse_electron_hole_metrics,
    parse_esp_surface, parse_fuzzy_fragment_multipole, parse_fuzzy_lidi, parse_ifct_result,
    parse_line_txt, parse_mpp_planarity, parse_multipole, parse_nto_eigenvalues,
    parse_transfer_integral,
};

use crate::state::{err_resp, resolve_multiwfn_timeout, ApiError, AppState};
use crate::{
    persist_task_structured_artifacts, require_wavefunction_file, EspSurfaceReq, ExecuteRawReq,
    ExportReq, LineReq, PlanarityReq, SimpleFileReq,
};

pub(crate) async fn aim_handler(
    State(state): State<AppState>,
    Json(req): Json<SimpleFileReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    require_wavefunction_file(&req.file_path, "AIM 临界点拓扑分析")?;
    let cmds = CommandGenerator::aim_topology_commands();
    let timeout_secs = resolve_multiwfn_timeout(&state, req.timeout_secs).await;
    let res = state
        .engine
        .run_multiwfn(&req.file_path, &cmds, "AIM 临界点拓扑分析", timeout_secs)
        .await
        .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, e))?;

    let mut cps_txt: Option<String> = None;
    let mut cpprop_txt: Option<String> = None;
    let mut paths_txt: Option<String> = None;
    for gf in &res.generated_files {
        let fname = Path::new(gf)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_lowercase();
        if fname == "cps.txt" {
            cps_txt = fs::read_to_string(gf).ok();
        } else if fname.ends_with("cpprop.txt") {
            cpprop_txt = fs::read_to_string(gf).ok();
        } else if fname == "paths.txt" {
            paths_txt = fs::read_to_string(gf).ok();
        }
    }

    let critical_points =
        parse_critical_points(&res.stdout, cps_txt.as_deref(), cpprop_txt.as_deref());
    let bond_paths = paths_txt
        .as_deref()
        .map(parse_aim_paths)
        .unwrap_or_default();
    if !critical_points.is_empty() {
        let mut csv = String::from("index,type_code,type_label,x,y,z,rho,laplacian,elf\n");
        for cp in &critical_points {
            csv.push_str(&format!(
                "{},{},{},{:.6},{:.6},{:.6},{},{},{}\n",
                cp.index,
                cp.cp_type_code,
                cp.cp_type_label,
                cp.x,
                cp.y,
                cp.z,
                cp.rho.map(|v| format!("{v:.6}")).unwrap_or_default(),
                cp.laplacian.map(|v| format!("{v:.6}")).unwrap_or_default(),
                cp.elf.map(|v| format!("{v:.6}")).unwrap_or_default()
            ));
        }
        let aim_json = serde_json::json!({
            "critical_points": critical_points,
            "bond_paths": bond_paths,
        });
        persist_task_structured_artifacts(
            &state.engine,
            &res.task_id,
            &res.run_dir,
            &req.file_path,
            "aim_critical_points",
            Some(&csv),
            Some(&aim_json),
        )
        .await;
    }

    Ok(Json(serde_json::json!({
        "task_id": res.task_id,
        "critical_points": critical_points,
        "bond_paths": bond_paths,
        "duration_ms": res.duration_ms,
        "stdout": res.stdout,
    })))
}

pub(crate) async fn aromaticity_handler(
    State(state): State<AppState>,
    Json(req): Json<SimpleFileReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    let method = req.method.unwrap_or_else(|| "HOMA".to_string());
    let ring_atoms = req.ring_atoms.unwrap_or_default();
    let cmds = CommandGenerator::aromaticity_commands(&method, &ring_atoms)
        .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))?;
    let timeout_secs = resolve_multiwfn_timeout(&state, req.timeout_secs).await;
    let res = state
        .engine
        .run_multiwfn(
            &req.file_path,
            &cmds,
            &format!("芳香性分析 ({method})"),
            timeout_secs,
        )
        .await
        .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, e))?;
    let aromaticity = parse_aromaticity(&res.stdout);
    let arom_json = serde_json::json!({
        "method": method,
        "ring_atoms": ring_atoms,
        "aromaticity": aromaticity,
    });
    persist_task_structured_artifacts(
        &state.engine,
        &res.task_id,
        &res.run_dir,
        &req.file_path,
        &format!("aromaticity_{}", method.to_lowercase()),
        None,
        Some(&arom_json),
    )
    .await;
    Ok(Json(serde_json::json!({
        "task_id": res.task_id,
        "method": method,
        "ring_atoms": ring_atoms,
        "aromaticity": aromaticity,
        "duration_ms": res.duration_ms,
        "stdout": res.stdout,
    })))
}

pub(crate) async fn export_handler(
    State(state): State<AppState>,
    Json(req): Json<ExportReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    if req.format.trim().eq_ignore_ascii_case("bmwfn") {
        let ver = state.engine.probe_multiwfn_version().await;
        if !ver.supports_2026_12_24_features() {
            return Err(err_resp(
                StatusCode::BAD_REQUEST,
                format!(
                    "导出 .bmwfn 二进制波函数需要 Multiwfn 2026.12.24 及以上版本（当前检测到 {}）",
                    ver.display_label()
                ),
            ));
        }
    }
    let (cmds, filename) = CommandGenerator::export_commands(&req.format)
        .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))?;
    let timeout_secs = resolve_multiwfn_timeout(&state, req.timeout_secs).await;
    let res = state
        .engine
        .run_multiwfn(
            &req.file_path,
            &cmds,
            &format!("导出格式 ({})", req.format),
            timeout_secs,
        )
        .await
        .map_err(|e| {
            // A malformed/truncated wavefunction is an input defect. Returning
            // 400 keeps Multiwfn's EOF from being disguised as a server fault.
            let lower = e.to_ascii_lowercase();
            let status = if lower.contains("forrtl 24")
                || lower.contains("forrtl: severe (24)")
                || e.contains("提前遇到输入结束")
                || e.contains("输入文件不存在")
            {
                StatusCode::BAD_REQUEST
            } else {
                StatusCode::INTERNAL_SERVER_ERROR
            };
            err_resp(status, e)
        })?;

    let target = Path::new(&res.run_dir).join(&filename);
    let size_bytes = fs::metadata(&target).map(|m| m.len()).unwrap_or(0);
    let preview = fs::read_to_string(&target)
        .map(|s| s.chars().take(6000).collect::<String>())
        .unwrap_or_default();

    Ok(Json(serde_json::json!({
        "task_id": res.task_id,
        "filename": filename,
        "exported_path": target.to_string_lossy().to_string(),
        "size_bytes": size_bytes,
        "preview": preview,
        "duration_ms": res.duration_ms,
    })))
}

pub(crate) async fn execute_raw_handler(
    State(state): State<AppState>,
    Json(req): Json<ExecuteRawReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    MultiwfnEngine::validate_raw_commands(&req.commands)
        .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))?;
    let name = req
        .task_name
        .unwrap_or_else(|| "自定义 Multiwfn 指令".to_string());
    let timeout_secs = resolve_multiwfn_timeout(&state, req.timeout_secs).await;
    let before = MultiwfnEngine::input_digest(req.file_path.clone()).await;
    let res = state
        .engine
        .run_multiwfn(&req.file_path, &req.commands, &name, timeout_secs)
        .await
        .map_err(|e| {
            let status = if e.contains("forrtl 59")
                || e.contains("forrtl 24")
                || e.contains("无法识别输入命令")
                || e.contains("输入文件不存在")
            {
                StatusCode::BAD_REQUEST
            } else {
                StatusCode::INTERNAL_SERVER_ERROR
            };
            err_resp(status, e)
        })?;

    let after = MultiwfnEngine::input_digest(req.file_path.clone()).await;
    let input_sha256 = before.filter(|hash| Some(hash) == after.as_ref());
    let charges = parse_charges(&res.stdout);
    let bond_orders = parse_bond_orders(&res.stdout);
    let mut slice_2d = None;
    let isosurface: Option<serde_json::Value> = None;
    if let Some(ref cid) = res.cube_id {
        if let Some(cube) = state.engine.get_cached_cube(cid).await {
            slice_2d = Some(cube.extract_slice("xy", None));
        }
    }

    Ok(Json(serde_json::json!({
        "task_id": res.task_id,
        "duration_ms": res.duration_ms,
        "stdout": res.stdout,
        "stderr": res.stderr,
        "generated_files": res.generated_files,
        "input_sha256": input_sha256,
        "cube_id": res.cube_id,
        "charges": charges,
        "bond_orders": bond_orders,
        "slice_2d": slice_2d,
        "isosurface": isosurface,
    })))
}

pub(crate) async fn line_handler(
    State(state): State<AppState>,
    Json(req): Json<LineReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    let cmds = CommandGenerator::line_commands(&req.func_id, req.atom1, req.atom2)
        .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))?;
    let timeout_secs = resolve_multiwfn_timeout(&state, req.timeout_secs).await;
    let res = state
        .engine
        .run_multiwfn(
            &req.file_path,
            &cmds,
            &format!("线性质剖面 {} ({}-{})", req.func_id, req.atom1, req.atom2),
            timeout_secs,
        )
        .await
        .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, e))?;

    let mut points = Vec::new();
    for gf in &res.generated_files {
        if gf.to_lowercase().ends_with("line.txt") {
            if let Ok(c) = fs::read_to_string(gf) {
                points = parse_line_txt(&c);
                break;
            }
        }
    }

    Ok(Json(serde_json::json!({
        "task_id": res.task_id,
        "func_id": req.func_id,
        "atom1": req.atom1,
        "atom2": req.atom2,
        "points": points,
        "duration_ms": res.duration_ms,
        "stdout": res.stdout,
    })))
}

pub(crate) async fn fuzzy_handler(
    State(state): State<AppState>,
    Json(req): Json<SimpleFileReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    require_wavefunction_file(&req.file_path, "Fuzzy 原子空间分析")?;
    let analysis = req.method.unwrap_or_else(|| "li_di".to_string());
    if matches!(analysis.to_ascii_lowercase().as_str(), "pdi" | "flu") {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            format!(
                "Fuzzy {} 需要输入具体成环原子序号，请使用「高级量子工具 → 芳香性 ({})」接口",
                analysis.to_uppercase(),
                analysis.to_uppercase()
            ),
        ));
    }
    let cmds = CommandGenerator::fuzzy_commands(&analysis);
    let timeout_secs = resolve_multiwfn_timeout(&state, req.timeout_secs).await;
    let res = state
        .engine
        .run_multiwfn(
            &req.file_path,
            &cmds,
            &format!("Fuzzy 原子空间 ({analysis})"),
            timeout_secs,
        )
        .await
        .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, e))?;
    let fuzzy = parse_fuzzy_lidi(&res.stdout);
    if let Ok(fj) = serde_json::to_value(&fuzzy) {
        persist_task_structured_artifacts(
            &state.engine,
            &res.task_id,
            &res.run_dir,
            &req.file_path,
            &format!("fuzzy_{analysis}"),
            None,
            Some(&fj),
        )
        .await;
    }
    Ok(Json(serde_json::json!({
        "task_id": res.task_id,
        "analysis": analysis,
        "fuzzy": fuzzy,
        "duration_ms": res.duration_ms,
        "stdout": res.stdout,
    })))
}

pub(crate) async fn cdft_handler(
    State(state): State<AppState>,
    Json(req): Json<SimpleFileReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    require_wavefunction_file(&req.file_path, "概念密度泛函 (CDFT) 分析")?;
    let mode = req.method.unwrap_or_else(|| "ow_fukui".to_string());
    if mode.eq_ignore_ascii_case("ow_fukui") {
        if let Ok(insp) = state.engine.inspect_molecule(&req.file_path).await {
            if insp.summary.is_unrestricted == Some(true) {
                return Err(err_resp(
                    StatusCode::BAD_REQUEST,
                    "轨道权重简缩 Fukui 函数 (Menu 22->6) 仅支持闭壳层 RHF/RKS 波函数；开壳层体系请使用三态有限差分法 (Menu 22->1) 或全功能菜单交互终端。",
                ));
            }
        }
    }
    let cmds = CommandGenerator::cdft_commands(&mode);
    let timeout_secs = resolve_multiwfn_timeout(&state, req.timeout_secs).await;
    let res = state
        .engine
        .run_multiwfn(
            &req.file_path,
            &cmds,
            &format!("概念 DFT ({mode})"),
            timeout_secs,
        )
        .await
        .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, e))?;
    let entries = parse_cdft_fukui(&res.stdout);
    if !entries.is_empty() {
        let mut csv = String::from("atom_index,element,f_minus,f_plus,f_zero,dual_descriptor\n");
        for e in &entries {
            csv.push_str(&format!(
                "{},{},{},{},{},{}\n",
                e.index,
                e.element,
                e.f_minus.map(|v| format!("{v:.6}")).unwrap_or_default(),
                e.f_plus.map(|v| format!("{v:.6}")).unwrap_or_default(),
                e.f_zero.map(|v| format!("{v:.6}")).unwrap_or_default(),
                e.dual_descriptor
                    .map(|v| format!("{v:.6}"))
                    .unwrap_or_default()
            ));
        }
        persist_task_structured_artifacts(
            &state.engine,
            &res.task_id,
            &res.run_dir,
            &req.file_path,
            &format!("cdft_{mode}"),
            Some(&csv),
            None,
        )
        .await;
    }
    Ok(Json(serde_json::json!({
        "task_id": res.task_id,
        "mode": mode,
        "entries": entries,
        "duration_ms": res.duration_ms,
        "stdout": res.stdout,
    })))
}

#[derive(Deserialize)]
pub(crate) struct FragmentMultipoleReq {
    file_path: String,
    fragments: Vec<String>,
    partition: Option<String>,
    origin_mode: Option<String>,
    timeout_secs: Option<u64>,
}

pub(crate) fn parse_atom_indices_expr(expr: &str, max_atoms: usize) -> Result<Vec<usize>, String> {
    let mut indices = Vec::new();
    for raw in expr.split([',', '，', ' ']) {
        let tok = raw.trim();
        if tok.is_empty() {
            continue;
        }
        if let Some((a_s, b_s)) = tok.split_once('-') {
            let a: usize = a_s
                .trim()
                .parse()
                .map_err(|_| format!("片段原子范围格式无效: {tok}"))?;
            let b: usize = b_s
                .trim()
                .parse()
                .map_err(|_| format!("片段原子范围格式无效: {tok}"))?;
            if a == 0 || b == 0 || a > b {
                return Err(format!("片段原子范围非法 (需 1 ≤ 起始 ≤ 结束): {tok}"));
            }
            if b > max_atoms {
                return Err(format!("片段原子序号 {b} 超出分子总原子数 {max_atoms}"));
            }
            for i in a..=b {
                if !indices.contains(&i) {
                    indices.push(i);
                }
            }
        } else {
            let i: usize = tok
                .parse()
                .map_err(|_| format!("片段原子序号无效: {tok}"))?;
            if i == 0 || i > max_atoms {
                return Err(format!("片段原子序号 {i} 超出有效范围 1..={max_atoms}"));
            }
            if !indices.contains(&i) {
                indices.push(i);
            }
        }
    }
    if indices.is_empty() {
        return Err("片段原子列表不能为空（示例: 1-12 或 1,3,5-8）".to_string());
    }
    Ok(indices)
}

pub(crate) async fn multipole_handler(
    State(state): State<AppState>,
    Json(req): Json<SimpleFileReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    require_wavefunction_file(&req.file_path, "电偶极/多极矩分析")?;
    let cmds = CommandGenerator::multipole_commands();
    let timeout_secs = resolve_multiwfn_timeout(&state, req.timeout_secs).await;
    let res = state
        .engine
        .run_multiwfn(&req.file_path, &cmds, "电偶极/多极矩与 <R^2>", timeout_secs)
        .await
        .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, e))?;
    let multipole = parse_multipole(&res.stdout);
    if let Ok(mj) = serde_json::to_value(&multipole) {
        let csv = format!(
            "metric,value,unit\ndipole_total,{},Debye\ndipole_x,{},Debye\ndipole_y,{},Debye\ndipole_z,{},Debye\nspatial_extent_r2,{},a.u.\n",
            multipole.dipole_debye.map(|v| format!("{v:.6}")).unwrap_or_default(),
            multipole.dipole_xyz_debye.map(|a| format!("{:.6}", a[0])).unwrap_or_default(),
            multipole.dipole_xyz_debye.map(|a| format!("{:.6}", a[1])).unwrap_or_default(),
            multipole.dipole_xyz_debye.map(|a| format!("{:.6}", a[2])).unwrap_or_default(),
            multipole.spatial_extent_r2.map(|v| format!("{v:.6}")).unwrap_or_default(),
        );
        persist_task_structured_artifacts(
            &state.engine,
            &res.task_id,
            &res.run_dir,
            &req.file_path,
            "multipole",
            Some(&csv),
            Some(&mj),
        )
        .await;
    }
    Ok(Json(serde_json::json!({
        "task_id": res.task_id,
        "multipole": multipole,
        "duration_ms": res.duration_ms,
        "stdout": res.stdout,
    })))
}

pub(crate) async fn fragment_multipole_handler(
    State(state): State<AppState>,
    Json(req): Json<FragmentMultipoleReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    require_wavefunction_file(&req.file_path, "片段偶极矩分析")?;
    let fragments: Vec<String> = req
        .fragments
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    if fragments.is_empty() {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            "请至少提供一个片段原子范围（如 1-12; 13-25）",
        ));
    }
    if fragments.len() > 8 {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            "单次最多支持同时计算 8 个片段的偶极矩",
        ));
    }

    let inspect = state
        .engine
        .inspect_molecule(&req.file_path)
        .await
        .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))?;
    let max_atoms = inspect.atoms.len();
    let partition = req.partition.as_deref().unwrap_or("becke").to_string();
    let origin_mode = req.origin_mode.as_deref().unwrap_or("centroid").to_string();
    let timeout_secs = resolve_multiwfn_timeout(&state, req.timeout_secs).await;
    const ANG_TO_BOHR: f64 = 1.889_726_124_625_77;

    let mut validated: Vec<(String, Vec<usize>, [f64; 3])> = Vec::new();
    for expr in &fragments {
        let idxs = parse_atom_indices_expr(expr, max_atoms)
            .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))?;
        let mut cx = 0.0f64;
        let mut cy = 0.0f64;
        let mut cz = 0.0f64;
        let mut count = 0usize;
        for &ai in &idxs {
            if let Some(a) = inspect.atoms.iter().find(|a| a.index == ai) {
                cx += a.x;
                cy += a.y;
                cz += a.z;
                count += 1;
            }
        }
        let centroid = if count > 0 {
            [cx / count as f64, cy / count as f64, cz / count as f64]
        } else {
            [0.0, 0.0, 0.0]
        };
        validated.push((expr.clone(), idxs, centroid));
    }

    let mut frag_results = Vec::new();
    let mut combined_stdout = String::new();
    let mut total_dur = 0u128;
    let mut last_task_id = String::new();
    let mut last_run_dir = String::new();

    for (fi, (expr, idxs, centroid_ang)) in validated.iter().enumerate() {
        let ref_bohr = if origin_mode == "centroid" {
            Some([
                centroid_ang[0] * ANG_TO_BOHR,
                centroid_ang[1] * ANG_TO_BOHR,
                centroid_ang[2] * ANG_TO_BOHR,
            ])
        } else {
            None
        };
        let origin_ang = if origin_mode == "centroid" {
            *centroid_ang
        } else {
            [0.0, 0.0, 0.0]
        };
        let cmds = CommandGenerator::fragment_multipole_commands(expr, &partition, ref_bohr);
        let label = format!("片段 {}", fi + 1);
        let res = state
            .engine
            .run_multiwfn(
                &req.file_path,
                &cmds,
                &format!("片段偶极矩 ({label}: {expr})"),
                timeout_secs,
            )
            .await
            .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, e))?;
        total_dur += res.duration_ms;
        last_task_id = res.task_id.clone();
        last_run_dir = res.run_dir.clone();
        combined_stdout.push_str(&format!("\n=== {label} ({expr}) ===\n"));
        combined_stdout.push_str(&res.stdout);

        let parsed = parse_fuzzy_fragment_multipole(&res.stdout);
        frag_results.push(serde_json::json!({
            "label": label,
            "atom_expr": expr,
            "atom_count": idxs.len(),
            "partition": partition,
            "origin_mode": origin_mode,
            "origin_angstrom": origin_ang,
            "num_electrons": parsed.num_electrons,
            "net_charge": parsed.net_charge,
            "dipole_debye": parsed.dipole_debye,
            "dipole_xyz_debye": parsed.dipole_xyz_debye,
            "dipole_xyz_au": parsed.dipole_xyz_au,
            "spatial_extent_r2": parsed.spatial_extent_r2,
        }));
    }

    // Compute pairwise dipole angles (degrees) between fragments
    let mut pairwise_angles = Vec::new();
    for i in 0..frag_results.len() {
        for j in (i + 1)..frag_results.len() {
            let vi = frag_results[i]["dipole_xyz_debye"]
                .as_array()
                .filter(|a| a.len() == 3)
                .map(|a| {
                    [
                        a[0].as_f64().unwrap_or(0.0),
                        a[1].as_f64().unwrap_or(0.0),
                        a[2].as_f64().unwrap_or(0.0),
                    ]
                });
            let vj = frag_results[j]["dipole_xyz_debye"]
                .as_array()
                .filter(|a| a.len() == 3)
                .map(|a| {
                    [
                        a[0].as_f64().unwrap_or(0.0),
                        a[1].as_f64().unwrap_or(0.0),
                        a[2].as_f64().unwrap_or(0.0),
                    ]
                });
            if let (Some(a), Some(b)) = (vi, vj) {
                let na = (a[0] * a[0] + a[1] * a[1] + a[2] * a[2]).sqrt();
                let nb = (b[0] * b[0] + b[1] * b[1] + b[2] * b[2]).sqrt();
                if na > 1e-6 && nb > 1e-6 {
                    let cos_t =
                        ((a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (na * nb)).clamp(-1.0, 1.0);
                    pairwise_angles.push(serde_json::json!({
                        "pair": format!("片段 {} - 片段 {}", i + 1, j + 1),
                        "angle_deg": cos_t.acos().to_degrees(),
                    }));
                }
            }
        }
    }

    let mut csv = String::from(
        "label,atom_expr,atom_count,partition,origin_mode,net_charge,dipole_total_debye,mu_x_debye,mu_y_debye,mu_z_debye,r2_au\n",
    );
    for fr in &frag_results {
        let xyz = fr["dipole_xyz_debye"].as_array();
        csv.push_str(&format!(
            "{},{},{},{},{},{},{},{},{},{},{}\n",
            fr["label"].as_str().unwrap_or(""),
            fr["atom_expr"].as_str().unwrap_or("").replace(',', ";"),
            fr["atom_count"].as_u64().unwrap_or(0),
            partition,
            origin_mode,
            fr["net_charge"]
                .as_f64()
                .map(|v| format!("{v:.6}"))
                .unwrap_or_default(),
            fr["dipole_debye"]
                .as_f64()
                .map(|v| format!("{v:.6}"))
                .unwrap_or_default(),
            xyz.and_then(|a| a.first())
                .and_then(|v| v.as_f64())
                .map(|v| format!("{v:.6}"))
                .unwrap_or_default(),
            xyz.and_then(|a| a.get(1))
                .and_then(|v| v.as_f64())
                .map(|v| format!("{v:.6}"))
                .unwrap_or_default(),
            xyz.and_then(|a| a.get(2))
                .and_then(|v| v.as_f64())
                .map(|v| format!("{v:.6}"))
                .unwrap_or_default(),
            fr["spatial_extent_r2"]
                .as_f64()
                .map(|v| format!("{v:.4}"))
                .unwrap_or_default(),
        ));
    }
    let json_payload = serde_json::json!({
        "partition": partition,
        "origin_mode": origin_mode,
        "fragments": frag_results,
        "pairwise_angles": pairwise_angles,
    });
    if !last_task_id.is_empty() {
        persist_task_structured_artifacts(
            &state.engine,
            &last_task_id,
            &last_run_dir,
            &req.file_path,
            "fragment_dipole",
            Some(&csv),
            Some(&json_payload),
        )
        .await;
    }

    Ok(Json(serde_json::json!({
        "task_id": last_task_id,
        "partition": partition,
        "origin_mode": origin_mode,
        "fragments": frag_results,
        "pairwise_angles": pairwise_angles,
        "duration_ms": total_dur,
        "stdout": combined_stdout,
    })))
}

pub(crate) async fn planarity_handler(
    State(state): State<AppState>,
    Json(req): Json<PlanarityReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    let heavy_only = req.heavy_only.unwrap_or(true);
    let cmds = CommandGenerator::mpp_planarity_commands(heavy_only);
    let timeout_secs = resolve_multiwfn_timeout(&state, req.timeout_secs).await;
    let res = state
        .engine
        .run_multiwfn(&req.file_path, &cmds, "分子平面性 (MPP/SDP)", timeout_secs)
        .await
        .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, e))?;
    let planarity = parse_mpp_planarity(&res.stdout);
    let mut csv = format!(
        "# MPP (Angstrom): {}\n# SDP (Angstrom): {}\n# Max positive (Angstrom): {}\n# Max negative (Angstrom): {}\n# Heavy atoms only: {}\natom_index,element,deviation_angstrom\n",
        planarity.mpp_angstrom.map(|v| format!("{v:.6}")).unwrap_or_default(),
        planarity.sdp_angstrom.map(|v| format!("{v:.6}")).unwrap_or_default(),
        planarity.max_positive_angstrom.map(|v| format!("{v:.6}")).unwrap_or_default(),
        planarity.max_negative_angstrom.map(|v| format!("{v:.6}")).unwrap_or_default(),
        heavy_only
    );
    for a in &planarity.atom_deviations {
        csv.push_str(&format!(
            "{},{},{:.6}\n",
            a.atom_index, a.element, a.deviation_angstrom
        ));
    }
    let pj = serde_json::json!({
        "heavy_only": heavy_only,
        "planarity": planarity,
    });
    persist_task_structured_artifacts(
        &state.engine,
        &res.task_id,
        &res.run_dir,
        &req.file_path,
        "mpp_planarity",
        Some(&csv),
        Some(&pj),
    )
    .await;
    Ok(Json(serde_json::json!({
        "task_id": res.task_id,
        "heavy_only": heavy_only,
        "planarity": planarity,
        "duration_ms": res.duration_ms,
        "stdout": res.stdout,
    })))
}

pub(crate) async fn esp_surface_handler(
    State(state): State<AppState>,
    Json(req): Json<EspSurfaceReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    require_wavefunction_file(&req.file_path, "ESP 分子表面定量分析 (Menu 12)")?;
    let spacing = req.grid_spacing.unwrap_or(0.25);
    let cmds = CommandGenerator::esp_surface_commands(spacing);
    let timeout_secs = resolve_multiwfn_timeout(&state, req.timeout_secs).await;
    let res = state
        .engine
        .run_multiwfn(&req.file_path, &cmds, "ESP 分子表面定量分析", timeout_secs)
        .await
        .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, e))?;
    let esp = parse_esp_surface(&res.stdout);
    let ej = serde_json::json!({
        "grid_spacing_bohr": spacing,
        "esp": esp,
    });
    let csv = format!(
        "metric,value,unit\nvolume,{},Angstrom^3\noverall_area,{},Angstrom^2\nvs_min,{},kcal/mol\nvs_max,{},kcal/mol\nsigma2_tot,{},(kcal/mol)^2\nbalance_nu,{},\npi_internal_charge_sep,{},kcal/mol\nmpi,{},kcal/mol\npolar_area_pct,{},%\nnonpolar_area_pct,{},%\n",
        esp.volume_angstrom3.map(|v| format!("{v:.4}")).unwrap_or_default(),
        esp.overall_area_angstrom2.map(|v| format!("{v:.4}")).unwrap_or_default(),
        esp.vs_min_kcal.map(|v| format!("{v:.4}")).unwrap_or_default(),
        esp.vs_max_kcal.map(|v| format!("{v:.4}")).unwrap_or_default(),
        esp.sigma2_tot_kcal2.map(|v| format!("{v:.4}")).unwrap_or_default(),
        esp.balance_nu.map(|v| format!("{v:.6}")).unwrap_or_default(),
        esp.internal_charge_sep_pi_kcal.map(|v| format!("{v:.4}")).unwrap_or_default(),
        esp.mpi_kcal.map(|v| format!("{v:.4}")).unwrap_or_default(),
        esp.polar_area_pct.map(|v| format!("{v:.2}")).unwrap_or_default(),
        esp.nonpolar_area_pct.map(|v| format!("{v:.2}")).unwrap_or_default(),
    );
    persist_task_structured_artifacts(
        &state.engine,
        &res.task_id,
        &res.run_dir,
        &req.file_path,
        "esp_surface_stats",
        Some(&csv),
        Some(&ej),
    )
    .await;
    Ok(Json(serde_json::json!({
        "task_id": res.task_id,
        "grid_spacing": spacing,
        "esp": esp,
        "duration_ms": res.duration_ms,
        "stdout": res.stdout,
    })))
}

#[derive(Deserialize)]
pub(crate) struct ExcitedStateReq {
    file_path: String,
    excit_log_path: String,
    state_index: Option<usize>,
    grid_quality: Option<String>,
    isovalue: Option<f64>,
    #[serde(default)]
    omit_inline_mesh: Option<bool>,
    timeout_secs: Option<u64>,
}

fn validate_excited_common<'a>(
    file_path: &str,
    excit_log_path: &'a str,
    state_index: Option<usize>,
) -> Result<(&'a str, usize), (StatusCode, Json<ApiError>)> {
    if file_path.contains('\0') || file_path.contains('\r') || file_path.contains('\n') {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            "安全拦截: file_path 包含非法换行或空字节",
        ));
    }
    let log_path = crate::security::strip_matching_outer_quotes(excit_log_path.trim());
    if log_path.contains('\0') || log_path.contains('\r') || log_path.contains('\n') {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            "安全拦截: excit_log_path 包含非法换行或空字节",
        ));
    }
    if log_path.is_empty() || !Path::new(log_path).is_file() {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            format!("激发态 TD-DFT 输出文件不存在: {log_path}"),
        ));
    }
    let state_idx = match state_index {
        None => 1,
        Some(0) => {
            return Err(err_resp(
                StatusCode::BAD_REQUEST,
                "激发态序号 state_index 必须 >= 1（S1 起算）",
            ));
        }
        Some(n) if n > 200 => {
            return Err(err_resp(
                StatusCode::BAD_REQUEST,
                format!("激发态序号 state_index 超出合理范围 (1..=200): {n}"),
            ));
        }
        Some(n) => n,
    };
    Ok((log_path, state_idx))
}

pub(crate) async fn electron_hole_handler(
    State(state): State<AppState>,
    Json(req): Json<ExcitedStateReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    require_wavefunction_file(&req.file_path, "激发态电子-空穴分析 (Menu 18-1)")?;
    let (log_path, state_idx) =
        validate_excited_common(&req.file_path, &req.excit_log_path, req.state_index)?;
    let grid_q = req.grid_quality.unwrap_or_else(|| "low".to_string());
    let iso = req.isovalue.unwrap_or(0.002).clamp(1e-5, 0.5);
    let cmds = CommandGenerator::electron_hole_commands(log_path, state_idx, &grid_q);
    let timeout_secs = resolve_multiwfn_timeout(&state, req.timeout_secs).await;
    let res = state
        .engine
        .run_multiwfn(
            &req.file_path,
            &cmds,
            &format!("激发态电子-空穴分析 (S{state_idx})"),
            timeout_secs,
        )
        .await
        .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, e))?;

    let metrics = parse_electron_hole_metrics(&res.stdout);
    let hole_path = Path::new(&res.run_dir).join("hole.cub");
    let elec_path = Path::new(&res.run_dir).join("electron.cub");
    let omit_inline = req.omit_inline_mesh.unwrap_or(false);
    let mut isosurface: Option<wavecraft_core::cube::DualIsosurfaceResult> = None;
    let mut hole_cube_id: Option<String> = None;
    let mut elec_cube_id: Option<String> = None;

    if hole_path.is_file() && elec_path.is_file() {
        let hp = hole_path.clone();
        let ep = elec_path.clone();
        let parsed = tokio::task::spawn_blocking(move || {
            let hc = wavecraft_core::cube::CubeData::from_file(&hp).ok()?;
            let ec = wavecraft_core::cube::CubeData::from_file(&ep).ok()?;
            let iso_opt = if omit_inline {
                None
            } else {
                let mut combined = hc.extract_dual_isosurface(iso);
                let elec_iso = ec.extract_dual_isosurface(iso);
                combined.has_negative = elec_iso.positive.triangle_count > 0;
                combined.negative = if combined.has_negative {
                    Some(elec_iso.positive)
                } else {
                    None
                };
                Some(combined)
            };
            Some((hc, ec, iso_opt))
        })
        .await
        .ok()
        .flatten();
        if let Some((hc, ec, iso_opt)) = parsed {
            let hid = format!("hole_{}", res.task_id);
            let eid = format!("elec_{}", res.task_id);
            state.engine.cache_cube(hid.clone(), hc).await;
            state.engine.cache_cube(eid.clone(), ec).await;
            hole_cube_id = Some(hid);
            elec_cube_id = Some(eid);
            isosurface = iso_opt;
        }
    }

    if let Ok(mj) = serde_json::to_value(&metrics) {
        persist_task_structured_artifacts(
            &state.engine,
            &res.task_id,
            &res.run_dir,
            &req.file_path,
            &format!("electron_hole_s{state_idx}"),
            None,
            Some(&mj),
        )
        .await;
    }

    Ok(Json(serde_json::json!({
        "task_id": res.task_id,
        "state_index": state_idx,
        "isovalue": iso,
        "metrics": metrics,
        "isosurface": isosurface,
        "hole_cube_id": hole_cube_id,
        "electron_cube_id": elec_cube_id,
        "hole_cube_path": hole_path.is_file().then(|| hole_path.to_string_lossy().to_string()),
        "electron_cube_path": elec_path.is_file().then(|| elec_path.to_string_lossy().to_string()),
        "duration_ms": res.duration_ms,
        "stdout": res.stdout,
    })))
}

pub(crate) async fn nto_handler(
    State(state): State<AppState>,
    Json(req): Json<ExcitedStateReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    require_wavefunction_file(&req.file_path, "自然跃迁轨道 NTO 分析 (Menu 18-6)")?;
    let (log_path, state_idx) =
        validate_excited_common(&req.file_path, &req.excit_log_path, req.state_index)?;
    let out_name = format!("nto_s{state_idx}.fch");
    let cmds = CommandGenerator::nto_commands(log_path, state_idx, &out_name);
    let timeout_secs = resolve_multiwfn_timeout(&state, req.timeout_secs).await;
    let res = state
        .engine
        .run_multiwfn(
            &req.file_path,
            &cmds,
            &format!("NTO 自然跃迁轨道 (S{state_idx})"),
            timeout_secs,
        )
        .await
        .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, e))?;

    let nto = parse_nto_eigenvalues(&res.stdout);
    let out_path = Path::new(&res.run_dir).join(&out_name);
    Ok(Json(serde_json::json!({
        "task_id": res.task_id,
        "state_index": state_idx,
        "nto": nto,
        "nto_fch_path": out_path.is_file().then(|| out_path.to_string_lossy().to_string()),
        "duration_ms": res.duration_ms,
        "stdout": res.stdout,
    })))
}

#[derive(Deserialize)]
pub(crate) struct IfctReq {
    file_path: String,
    excit_log_path: String,
    state_index: Option<usize>,
    partition: Option<String>,
    fragments: Vec<String>,
    timeout_secs: Option<u64>,
}

pub(crate) async fn ifct_handler(
    State(state): State<AppState>,
    Json(req): Json<IfctReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    require_wavefunction_file(&req.file_path, "IFCT 片段间电荷转移分析 (Menu 18-8)")?;
    let (log_path, state_idx) =
        validate_excited_common(&req.file_path, &req.excit_log_path, req.state_index)?;
    let clean_frags: Vec<String> = req
        .fragments
        .iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    if clean_frags.len() < 2 {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            "IFCT 至少需要定义 2 个片段（例如 1-10; 11-26）",
        ));
    }
    if clean_frags.len() > 16 {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            format!("IFCT 片段数量超出安全上限 (<= 16): {}", clean_frags.len()),
        ));
    }
    let inspection = state
        .engine
        .inspect_molecule(&req.file_path)
        .await
        .map_err(|e| err_resp(StatusCode::BAD_REQUEST, format!("无法解析分子原子数: {e}")))?;
    let max_atoms = inspection.atoms.len();
    for f in &clean_frags {
        if !f
            .chars()
            .all(|c| c.is_ascii_digit() || matches!(c, ',' | '-' | ' '))
        {
            return Err(err_resp(
                StatusCode::BAD_REQUEST,
                format!("IFCT 片段原子范围格式不合法: {f}"),
            ));
        }
        parse_atom_indices_expr(f, max_atoms).map_err(|e| {
            err_resp(
                StatusCode::BAD_REQUEST,
                format!("IFCT 片段范围越界或无效 ({f}): {e}"),
            )
        })?;
    }
    let partition = req.partition.unwrap_or_else(|| "hirshfeld".to_string());
    let cmds = CommandGenerator::ifct_commands(log_path, state_idx, &partition, &clean_frags);
    let timeout_secs = resolve_multiwfn_timeout(&state, req.timeout_secs).await;
    let res = state
        .engine
        .run_multiwfn(
            &req.file_path,
            &cmds,
            &format!("IFCT 片段间电荷转移 (S{state_idx})"),
            timeout_secs,
        )
        .await
        .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, e))?;

    let ifct = parse_ifct_result(&res.stdout, clean_frags.len());
    if let Ok(ij) = serde_json::to_value(&ifct) {
        persist_task_structured_artifacts(
            &state.engine,
            &res.task_id,
            &res.run_dir,
            &req.file_path,
            &format!("ifct_s{state_idx}"),
            None,
            Some(&ij),
        )
        .await;
    }

    Ok(Json(serde_json::json!({
        "task_id": res.task_id,
        "state_index": state_idx,
        "partition": partition,
        "fragments": clean_frags,
        "ifct": ifct,
        "duration_ms": res.duration_ms,
        "stdout": res.stdout,
    })))
}

#[derive(Deserialize)]
pub(crate) struct TransferIntegralReq {
    file_path: String,
    method: Option<String>,
    frag1: String,
    frag2: String,
    frag1_file: Option<String>,
    frag2_file: Option<String>,
    frontier_span: Option<usize>,
    timeout_secs: Option<u64>,
}

fn has_basis_function_format(path: &str) -> bool {
    let lower = path.trim().to_ascii_lowercase();
    if lower.ends_with(".molden.input") {
        return true;
    }
    let ext = Path::new(&lower)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("");
    matches!(
        ext,
        "fch" | "fchk" | "molden" | "mwfn" | "bmwfn" | "47" | "gms"
    )
}

pub(crate) async fn transfer_integral_handler(
    State(state): State<AppState>,
    Json(req): Json<TransferIntegralReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    if req.file_path.contains('\0') || req.file_path.contains('\r') || req.file_path.contains('\n')
    {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            "文件路径包含非法控制字符",
        ));
    }
    let ver = state.engine.probe_multiwfn_version().await;
    if !ver.supports_2026_12_21_coupling() {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            format!(
                "片段电荷转移积分 / 电子耦合 (POD2L / DIPRO, Menu 300→12) 需要 Multiwfn 2026.12.21 及以上版本；当前检测到 {}，请在引擎设置中切换至 Multiwfn 2026.12.24+",
                ver.display_label()
            ),
        ));
    }

    require_wavefunction_file(&req.file_path, "电子耦合 / 电荷转移积分 (Menu 300-12)")?;
    if !has_basis_function_format(&req.file_path) {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            "POD2L / DIPRO 电子耦合需要包含完整基组信息的波函数文件（.fchk / .fch / .molden / .mwfn / .bmwfn）；.wfn/.wfx 仅含原函数，请改用 .fchk 或 .molden.input",
        ));
    }

    let method = req
        .method
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("POD2L")
        .to_uppercase();
    if !matches!(method.as_str(), "POD2L" | "DIPRO") {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            format!("不支持的电子耦合方法: {method}，仅支持 POD2L 或 DIPRO"),
        ));
    }

    let inspection = state
        .engine
        .inspect_molecule(&req.file_path)
        .await
        .map_err(|e| err_resp(StatusCode::BAD_REQUEST, format!("无法解析分子原子数: {e}")))?;
    let max_atoms = inspection.atoms.len();
    let idx1 = parse_atom_indices_expr(req.frag1.trim(), max_atoms)
        .map_err(|e| err_resp(StatusCode::BAD_REQUEST, format!("片段 1 范围无效: {e}")))?;
    let idx2 = parse_atom_indices_expr(req.frag2.trim(), max_atoms)
        .map_err(|e| err_resp(StatusCode::BAD_REQUEST, format!("片段 2 范围无效: {e}")))?;
    if idx1.iter().any(|a| idx2.contains(a)) {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            "片段 1 与片段 2 存在重叠原子，请确保两个片段互斥",
        ));
    }

    let clean_f1_file = req
        .frag1_file
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let clean_f2_file = req
        .frag2_file
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    if method == "DIPRO" {
        for (label, p_opt) in [("片段 1", clean_f1_file), ("片段 2", clean_f2_file)] {
            let p = p_opt.ok_or_else(|| {
                err_resp(
                    StatusCode::BAD_REQUEST,
                    format!("DIPRO 方法需要提供{label}波函数文件路径 (.fch/.fchk/.molden/.mwfn)"),
                )
            })?;
            if p.contains('\0') || p.contains('\r') || p.contains('\n') {
                return Err(err_resp(
                    StatusCode::BAD_REQUEST,
                    format!("{label}文件路径包含非法控制字符"),
                ));
            }
            require_wavefunction_file(p, "DIPRO 片段波函数")?;
            if !has_basis_function_format(p) {
                return Err(err_resp(
                    StatusCode::BAD_REQUEST,
                    format!("{label}文件缺少基组信息，DIPRO 需要 .fchk/.fch/.molden/.mwfn"),
                ));
            }
        }
    }

    let frontier_span = req.frontier_span.unwrap_or(2).clamp(1, 4);
    let cmds = CommandGenerator::transfer_integral_commands(
        &method,
        req.frag1.trim(),
        req.frag2.trim(),
        clean_f1_file,
        clean_f2_file,
        frontier_span,
    )
    .map_err(|e| err_resp(StatusCode::BAD_REQUEST, e))?;

    let timeout_secs = resolve_multiwfn_timeout(&state, req.timeout_secs).await;
    let res = state
        .engine
        .run_multiwfn(
            &req.file_path,
            &cmds,
            &format!("电子耦合 {method} (Menu 300-12)"),
            timeout_secs,
        )
        .await
        .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, e))?;

    let coupling =
        parse_transfer_integral(&res.stdout, &method, req.frag1.trim(), req.frag2.trim());
    if coupling.hole.is_none()
        && coupling.electron.is_none()
        && coupling.beta_hole.is_none()
        && coupling.beta_electron.is_none()
    {
        let err_lines: Vec<&str> = res
            .stdout
            .lines()
            .map(str::trim)
            .filter(|l| {
                let low = l.to_ascii_lowercase();
                low.starts_with("error:") || low.contains("mismatch") || low.contains("failed")
            })
            .take(4)
            .collect();
        let detail = if err_lines.is_empty() {
            "Multiwfn 未输出有效的 POD2L / DIPRO 电子耦合结果，请确认波函数含基组信息且片段划分正确。".to_string()
        } else {
            format!("电子耦合计算未成功: {}", err_lines.join(" | "))
        };
        return Err(err_resp(StatusCode::UNPROCESSABLE_ENTITY, detail));
    }

    let mut csv = String::from("spin,channel,orbitals,e1_eff_ev,e2_eff_ev,delta_e_mev,s12,j_eff_signed_mev,j_eff_abs_mev,j_eff_abs_ev,j_rss_mev\n");
    for (spin, pair_opt) in [
        ("Alpha/Restricted", coupling.hole.as_ref()),
        ("Alpha/Restricted", coupling.electron.as_ref()),
        ("Beta", coupling.beta_hole.as_ref()),
        ("Beta", coupling.beta_electron.as_ref()),
    ] {
        if let Some(pair) = pair_opt {
            csv.push_str(&format!(
                "{},{},\"{}\",{},{},{},{},{},{},{},{}\n",
                spin,
                pair.channel,
                pair.orbitals_label.replace('"', "'"),
                pair.eff_e1_ev
                    .map(|v| format!("{v:.4}"))
                    .unwrap_or_default(),
                pair.eff_e2_ev
                    .map(|v| format!("{v:.4}"))
                    .unwrap_or_default(),
                pair.delta_e_mev
                    .map(|v| format!("{v:.4}"))
                    .unwrap_or_default(),
                pair.raw_s12.map(|v| format!("{v:.6}")).unwrap_or_default(),
                pair.j_eff_signed_mev
                    .map(|v| format!("{v:.4}"))
                    .unwrap_or_default(),
                pair.j_eff_abs_mev
                    .map(|v| format!("{v:.4}"))
                    .unwrap_or_default(),
                pair.j_eff_abs_ev
                    .map(|v| format!("{v:.6}"))
                    .unwrap_or_default(),
                pair.j_rss_mev
                    .map(|v| format!("{v:.4}"))
                    .unwrap_or_default(),
            ));
        }
    }
    if let Ok(cj) = serde_json::to_value(&coupling) {
        persist_task_structured_artifacts(
            &state.engine,
            &res.task_id,
            &res.run_dir,
            &req.file_path,
            &format!("transfer_integral_{}", method.to_lowercase()),
            Some(&csv),
            Some(&cj),
        )
        .await;
    }

    Ok(Json(serde_json::json!({
        "task_id": res.task_id,
        "coupling": coupling,
        "duration_ms": res.duration_ms,
        "stdout": res.stdout,
    })))
}

#[derive(Deserialize)]
pub(crate) struct EnergyProfileExtractReq {
    file_paths: Vec<String>,
}

pub(crate) async fn energy_profile_extract_handler(
    Json(req): Json<EnergyProfileExtractReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    if req.file_paths.is_empty() {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            "请至少提供一个 Gaussian/ORCA 输出文件路径 (.log/.out/.fchk)",
        ));
    }
    if req.file_paths.len() > 64 {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            format!("单次最多提取 64 个文件，当前传入 {}", req.file_paths.len()),
        ));
    }

    let raw_paths = req.file_paths;
    let (points, errors) = tokio::task::spawn_blocking(move || {
        let mut points = Vec::new();
        let mut errors = Vec::new();
        for raw in &raw_paths {
            let p_str = crate::security::strip_matching_outer_quotes(raw);
            let p_str = p_str.strip_prefix(r"\\?\").unwrap_or(p_str);
            if p_str.contains('\0') || p_str.contains('\r') || p_str.contains('\n') {
                errors.push(serde_json::json!({
                    "file_path": raw,
                    "error": "路径包含非法控制字符"
                }));
                continue;
            }
            if Path::new(p_str)
                .components()
                .any(|c| matches!(c, std::path::Component::ParentDir))
            {
                errors.push(serde_json::json!({
                    "file_path": raw,
                    "error": "安全拦截: 路径不允许包含 .. 穿越段"
                }));
                continue;
            }
            let ext = Path::new(p_str)
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            if !matches!(ext.as_str(), "log" | "out" | "fch" | "fchk") {
                errors.push(serde_json::json!({
                    "file_path": raw,
                    "error": format!("不支持的文件格式 (.{ext})，仅支持 .log / .out / .fch / .fchk")
                }));
                continue;
            }
            match extract_energy_profile_point(p_str) {
                Ok(pt) => points.push(pt),
                Err(e) => errors.push(serde_json::json!({
                    "file_path": raw,
                    "error": e
                })),
            }
        }
        (points, errors)
    })
    .await
    .map_err(|e| {
        err_resp(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("能量提取线程异常: {e}"),
        )
    })?;

    Ok(Json(serde_json::json!({
        "points": points,
        "errors": errors,
    })))
}
