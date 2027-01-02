mod dialogs;
mod dto;
mod routes;
mod security;
pub(crate) use dto::*;
#[cfg(test)]
use routes::advanced::parse_atom_indices_expr;
use routes::advanced::{
    aim_handler, aromaticity_handler, cdft_handler, electron_hole_handler,
    energy_profile_extract_handler, esp_surface_handler, execute_raw_handler, export_handler,
    fragment_multipole_handler, fuzzy_handler, ifct_handler, line_handler, multipole_handler,
    nto_handler, planarity_handler, transfer_integral_handler,
};
use routes::analysis::{
    cube_isosurface_binary_handler, cube_isosurface_handler, cube_slice_handler,
    cube_stream_handler, dos_handler, esp_mapped_surface_handler, realspace_handler,
    spectrum_handler, system_memory_handler, weak_interaction_handler,
    weak_interaction_raw_scatter_handler,
};
use routes::charges_bonds::{
    bonds_handler, charges_compare_handler, charges_handler, orbital_comp_handler,
    orbital_cube_handler,
};
use routes::download::download_handler;
use routes::irrep_integrals::{orbital_irrep_handler, two_electron_integrals_handler};
use routes::molnova::{launch_molnova_handler, molnova_status_handler, render_molnova_handler};
use routes::system::{
    clear_tasks_handler, examples_handler, get_config_handler, health_handler, inspect_handler,
    list_tasks_handler, menu_catalog_handler, multiwfn_autodetect_handler,
    multiwfn_self_test_handler, opv_import_molecule_handler, update_config_handler, upload_handler,
};

#[cfg(test)]
use routes::download::build_content_disposition;

mod state;
use dialogs::{dialog_open_file_handler, dialog_open_folder_handler};
use routes::agent::{
    agent_bridge_test_handler, agent_bridges_handler, agent_chat_handler, agent_models_handler,
};
use routes::archive::{
    archive_history_handler, archive_rollback_handler, archive_scan_existing_handler,
    export_save_handler,
};
use routes::batch::{
    batch_job_cancel_handler, batch_job_create_handler, batch_job_rollback_handler,
    batch_job_status_handler, batch_jobs_list_handler, batch_scan_dir_handler,
    batch_workflow_handler,
};
use routes::docs::{manual_info_handler, sobko_search_handler};
use routes::esp_suite::{
    esp_suite_load_folder_handler, esp_suite_parse_text_handler, esp_suite_rebin_handler,
    esp_suite_run_menu12_handler, esp_suite_vmd_tcl_handler,
};
use routes::interactive::{
    cancel_task_handler, interactive_export_files_handler, interactive_poll_handler,
    interactive_send_handler, interactive_start_handler, interactive_stop_handler,
    live_tasks_handler, session_artifacts_handler,
};
use routes::orbital_zerodisk::{orbital_zero_disk_basis_handler, orbital_zero_disk_cube_handler};
use routes::pbc::{pbc_parse_electronic_handler, pbc_supercell_handler};
use routes::remote::{
    custom_templates_get_handler, custom_templates_save_handler, remote_config_get_handler,
    remote_config_save_handler, remote_cube_handler, remote_exec_cmd_handler,
    remote_exec_multiwfn_handler, remote_fetch_handler, remote_files_handler,
    remote_hpc_gen_job_handler, remote_hpc_probe_handler, remote_hpc_profiles_handler,
    remote_read_file_handler, remote_test_handler, remote_upload_file_handler,
    remote_write_file_handler,
};
use security::{
    constant_time_eq, is_allowed_local_host, is_allowed_local_origin, strip_matching_outer_quotes,
};
use state::{err_resp, load_batch_jobs_from_disk, ApiError, AppState};

use axum::{
    extract::{DefaultBodyLimit, Request, State},
    http::{header, HeaderValue, Method, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use std::env;
use std::fs;
#[cfg(test)]
use std::net::IpAddr;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tower_http::cors::{AllowOrigin, CorsLayer};
use tower_http::services::{ServeDir, ServeFile};
use tracing::{info, warn};
use uuid::Uuid;

use wavecraft_core::commands::CommandGenerator;
use wavecraft_core::config::WaveCraftConfig;
use wavecraft_core::engine::MultiwfnEngine;

async fn api_security_middleware(
    State(state): State<AppState>,
    req: Request,
    next: Next,
) -> Result<Response, (StatusCode, Json<ApiError>)> {
    // 1. Strict Host header check to defeat DNS Rebinding
    let Some(host_val) = req
        .headers()
        .get(header::HOST)
        .and_then(|v| v.to_str().ok())
    else {
        return Err(err_resp(
            StatusCode::FORBIDDEN,
            "安全拦截: 缺少 Host 请求头",
        ));
    };
    if !is_allowed_local_host(host_val, state.port) {
        return Err(err_resp(
            StatusCode::FORBIDDEN,
            "安全拦截: 非本机回环 Host 请求已被拒绝",
        ));
    }

    // 2. Strict Origin & Sec-Fetch-Site check to block cross-site / file:// ("null") requests
    if let Some(origin_val) = req
        .headers()
        .get(header::ORIGIN)
        .and_then(|v| v.to_str().ok())
    {
        if !is_allowed_local_origin(origin_val, state.port) {
            return Err(err_resp(
                StatusCode::FORBIDDEN,
                "安全拦截: 跨源或 file:// Origin 请求已被拒绝",
            ));
        }
    }
    if let Some(sfs) = req
        .headers()
        .get("sec-fetch-site")
        .and_then(|v| v.to_str().ok())
    {
        if sfs.eq_ignore_ascii_case("cross-site") {
            return Err(err_resp(
                StatusCode::FORBIDDEN,
                "安全拦截: 跨站浏览器请求 (Sec-Fetch-Site: cross-site) 已被拒绝",
            ));
        }
    }

    if req.method() == Method::OPTIONS {
        return Ok(next.run(req).await);
    }

    // 3. Session token enforcement (exempting /health and same-origin token bootstrap /session)
    let raw_path = req.uri().path();
    let path = raw_path.strip_prefix("/api").unwrap_or(raw_path);
    let is_session_path = path == "/session";
    let is_public_bootstrap = (path == "/health" || is_session_path) && req.method() == Method::GET;
    if !is_public_bootstrap {
        let header_tok = req
            .headers()
            .get("x-wavecraft-token")
            .and_then(|v| v.to_str().ok());
        let query_tok = if path == "/download" && req.method() == Method::GET {
            req.uri().query().and_then(|q| {
                q.split('&').find_map(|kv| {
                    let (k, v) = kv.split_once('=')?;
                    if k == "token" {
                        Some(v)
                    } else {
                        None
                    }
                })
            })
        } else {
            None
        };

        let cookie_tok = req
            .headers()
            .get(header::COOKIE)
            .and_then(|v| v.to_str().ok())
            .and_then(|hdr| {
                hdr.split(';').find_map(|part| {
                    let (k, v) = part.trim().split_once('=')?;
                    if k == "wavecraft_session" {
                        Some(v.trim())
                    } else {
                        None
                    }
                })
            });

        let provided = header_tok.or(cookie_tok).or(query_tok).unwrap_or("");
        if !constant_time_eq(provided, &state.session_token) {
            return Err(err_resp(
                StatusCode::UNAUTHORIZED,
                "未授权访问: 缺少或无效的本地会话令牌 (X-WaveCraft-Token)",
            ));
        }
    }

    let mut resp = next.run(req).await;
    resp.headers_mut().insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    if is_session_path {
        resp.headers_mut()
            .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    }
    Ok(resp)
}

async fn session_handler(
    State(state): State<AppState>,
    req: Request,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    // P0-14: Fail-closed session bootstrap on multi-user / shared loopback hosts.
    // Callers must present the per-launch boot nonce (?boot=<nonce> or X-WaveCraft-Boot)
    // or an already-valid X-WaveCraft-Token.
    let header_boot = req
        .headers()
        .get("x-wavecraft-boot")
        .and_then(|v| v.to_str().ok());
    let query_boot = req.uri().query().and_then(|q| {
        q.split('&').find_map(|kv| {
            let (k, v) = kv.split_once('=')?;
            if k == "boot" {
                Some(v)
            } else {
                None
            }
        })
    });
    let header_tok = req
        .headers()
        .get("x-wavecraft-token")
        .and_then(|v| v.to_str().ok());

    let cookie_tok = req
        .headers()
        .get(header::COOKIE)
        .and_then(|v| v.to_str().ok())
        .and_then(|hdr| {
            hdr.split(';').find_map(|part| {
                let (k, v) = part.trim().split_once('=')?;
                if k == "wavecraft_session" {
                    Some(v.trim())
                } else {
                    None
                }
            })
        });

    let boot_ok = header_boot
        .or(query_boot)
        .is_some_and(|b| constant_time_eq(b, &state.boot_nonce));
    let tok_ok = header_tok
        .or(cookie_tok)
        .is_some_and(|t| constant_time_eq(t, &state.session_token));

    if !boot_ok && !tok_ok {
        return Err(err_resp(
            StatusCode::UNAUTHORIZED,
            "未授权访问: 缺少或无效的本地启动引导令牌 (#boot)。请通过 WaveCraft 自动打开的完整 URL（含 #boot=...）或使用 WAVECRAFT_AUTH_TOKEN 访问。",
        ));
    }

    // R2-P0-06: Issue HttpOnly; SameSite=Strict session cookie so new tabs, bookmarks,
    // and localhost/127.0.0.1 refreshes stay authenticated without exposing tokens in URLs.
    let mut headers = axum::http::HeaderMap::new();
    let cookie_val = format!(
        "wavecraft_session={}; HttpOnly; SameSite=Strict; Path=/",
        *state.session_token
    );
    if let Ok(hv) = HeaderValue::from_str(&cookie_val) {
        headers.insert(header::SET_COOKIE, hv);
    }

    Ok((
        headers,
        Json(serde_json::json!({
            "token": *state.session_token,
        })),
    ))
}

fn safe_artifact_stem(input_file: &str) -> String {
    let clean = strip_matching_outer_quotes(input_file);
    let clean = clean.strip_prefix(r"\\?\").unwrap_or(clean);
    let raw = Path::new(clean)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("molecule");
    let stem: String = raw
        .chars()
        .map(|c| {
            if matches!(
                c,
                '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' | '\0'
            ) {
                '_'
            } else {
                c
            }
        })
        .collect();
    if stem.trim().is_empty() || stem == "." || stem == ".." {
        "molecule".to_string()
    } else {
        stem
    }
}

pub(crate) async fn persist_task_structured_artifacts(
    engine: &MultiwfnEngine,
    task_id: &str,
    run_dir: &str,
    input_file: &str,
    suffix: &str,
    csv_content: Option<&str>,
    json_val: Option<&serde_json::Value>,
) {
    let dir = Path::new(run_dir);
    if fs::create_dir_all(dir).is_err() {
        return;
    }
    let stem = safe_artifact_stem(input_file);
    let clean_suffix: String = suffix
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '_' || c == '-' {
                c
            } else {
                '_'
            }
        })
        .collect();
    if let Some(csv) = csv_content {
        let p = dir.join(format!("{stem}_{clean_suffix}.csv"));
        if fs::write(&p, csv).is_ok() {
            engine
                .register_task_artifact(task_id, p.to_string_lossy().to_string())
                .await;
        }
    }
    if let Some(val) = json_val {
        if let Ok(pretty) = serde_json::to_string_pretty(val) {
            let p = dir.join(format!("{stem}_{clean_suffix}.json"));
            if fs::write(&p, pretty).is_ok() {
                engine
                    .register_task_artifact(task_id, p.to_string_lossy().to_string())
                    .await;
            }
        }
    }
}

pub(crate) async fn persist_synthetic_csv_artifact(
    engine: &MultiwfnEngine,
    task_name: &str,
    input_file: &str,
    suffix: &str,
    csv_content: &str,
) {
    let cfg = engine.get_config().await;
    let dir = PathBuf::from(&cfg.work_dir_root).join("artifacts");
    if fs::create_dir_all(&dir).is_err() {
        return;
    }
    let stem = safe_artifact_stem(input_file);
    let clean_suffix: String = suffix
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '_' || c == '-' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let ts = chrono::Utc::now().format("%Y%m%d_%H%M%S");
    let p = dir.join(format!("{stem}_{clean_suffix}_{ts}.csv"));
    if fs::write(&p, csv_content).is_ok() {
        engine
            .record_synthetic_task_artifact(task_name, input_file, p.to_string_lossy().to_string())
            .await;
    }
}

pub(crate) fn require_wavefunction_file(
    file_path: &str,
    analysis_label: &str,
) -> Result<(), (StatusCode, Json<ApiError>)> {
    let clean = strip_matching_outer_quotes(file_path);
    let clean = clean.strip_prefix(r"\\?\").unwrap_or(clean);
    if !Path::new(clean).is_file() {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            format!("输入文件不存在或不可读: {clean}"),
        ));
    }
    if !CommandGenerator::path_likely_has_wavefunction(clean) {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            format!(
                "当前文件不含完整波函数系数（基组/MO），无法执行{analysis_label}。文本输出日志（.log/.out）与纯坐标文件（.xyz/.pdb）不适用于该分析，请改用对应的 .fchk/.fch/.wfn/.wfx/.mwfn/.molden.input 文件（Gaussian: `formchk job.chk job.fchk`；ORCA: `orca_2mkl job -molden`）。"
            ),
        ));
    }
    Ok(())
}

fn push_exe_dist_candidates(candidates: &mut Vec<PathBuf>, exe_path: &Path) {
    if let Some(dir) = exe_path.parent() {
        candidates.push(dir.join("frontend").join("dist"));
        candidates.push(dir.join("dist"));
        if let Some(parent1) = dir.parent() {
            // Cargo repo root (`target/release/wavecraft-app` -> `frontend/dist`)
            candidates.push(parent1.join("frontend").join("dist"));
            // FHS / conda-forge (`$PREFIX/bin/wavecraft-app` -> `$PREFIX/share/wavecraft/frontend/dist`)
            candidates.push(
                parent1
                    .join("share")
                    .join("wavecraft")
                    .join("frontend")
                    .join("dist"),
            );
            candidates.push(parent1.join("share").join("wavecraft").join("dist"));
            // Homebrew Cellar / Tap (`$PREFIX/bin/wavecraft` -> `$PREFIX/libexec/frontend/dist`)
            candidates.push(parent1.join("libexec").join("frontend").join("dist"));
            if let Some(parent2) = parent1.parent() {
                candidates.push(parent2.join("frontend").join("dist"));
            }
        }
    }
}

fn find_frontend_dist() -> Option<PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(explicit) = env::var("WAVECRAFT_FRONTEND_DIST") {
        let trimmed = explicit.trim();
        if !trimmed.is_empty() {
            candidates.push(PathBuf::from(trimmed));
        }
    }
    if let Ok(cwd) = env::current_dir() {
        candidates.push(cwd.join("frontend").join("dist"));
    }
    if let Ok(exe) = env::current_exe() {
        push_exe_dist_candidates(&mut candidates, &exe);
        if let Ok(canon) = fs::canonicalize(&exe) {
            if canon != exe {
                push_exe_dist_candidates(&mut candidates, &canon);
            }
        }
    }
    candidates
        .into_iter()
        .find(|p| p.join("index.html").exists())
}

async fn no_cache_html_middleware(req: Request, next: Next) -> Response {
    let is_html_route = req.uri().path() == "/" || req.uri().path().ends_with(".html");
    let mut resp = next.run(req).await;
    if is_html_route {
        resp.headers_mut().insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("no-store, no-cache, must-revalidate"),
        );
    }
    resp
}

fn write_session_boot_file(port: u16, boot_nonce: &str, session_token: &str) -> Option<PathBuf> {
    let dir = WaveCraftConfig::data_root_dir().join("config");
    fs::create_dir_all(&dir).ok()?;
    let path = dir.join(format!("session_port_{port}.json"));
    let body = serde_json::json!({
        "port": port,
        "boot_nonce": boot_nonce,
        "session_token": session_token,
        "pid": std::process::id(),
        "url": format!("http://127.0.0.1:{port}/#boot={boot_nonce}"),
    });
    let serialized = serde_json::to_string_pretty(&body).ok()?;
    #[cfg(unix)]
    {
        use std::io::Write;
        use std::os::unix::fs::OpenOptionsExt;
        let mut f = fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .mode(0o600)
            .open(&path)
            .ok()?;
        f.write_all(serialized.as_bytes()).ok()?;
    }
    #[cfg(not(unix))]
    {
        fs::write(&path, serialized).ok()?;
    }
    Some(path)
}

fn read_existing_boot_url(port: u16) -> Option<String> {
    let path = WaveCraftConfig::data_root_dir()
        .join("config")
        .join(format!("session_port_{port}.json"));
    let text = fs::read_to_string(path).ok()?;
    let val: serde_json::Value = serde_json::from_str(&text).ok()?;
    let nonce = val["boot_nonce"].as_str()?.trim();
    if nonce.is_empty() {
        return None;
    }
    Some(format!("http://127.0.0.1:{port}/#boot={nonce}"))
}

fn launch_desktop_browser(url: &str, port: u16) {
    #[cfg(windows)]
    {
        let _ = port;
        let mut edge_candidates: Vec<PathBuf> = Vec::new();
        for env_key in ["PROGRAMFILES(X86)", "PROGRAMFILES"] {
            if let Ok(root) = env::var(env_key) {
                edge_candidates.push(
                    PathBuf::from(root)
                        .join("Microsoft")
                        .join("Edge")
                        .join("Application")
                        .join("msedge.exe"),
                );
            }
        }
        for edge in edge_candidates {
            if edge.exists()
                && std::process::Command::new(&edge)
                    .arg(format!("--app={url}"))
                    .arg("--window-size=1600,980")
                    .spawn()
                    .is_ok()
            {
                return;
            }
        }
        let mut fallback = std::process::Command::new("cmd");
        fallback.args(["/C", "start", "", url]);
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            fallback.creation_flags(CREATE_NO_WINDOW);
        }
        let _ = fallback.spawn();
    }
    #[cfg(target_os = "macos")]
    {
        let _ = port;
        let _ = std::process::Command::new("open").arg(url).spawn();
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let has_gui = env::var_os("DISPLAY").is_some() || env::var_os("WAYLAND_DISPLAY").is_some();
        if !has_gui {
            info!(
                "检测到无图形桌面环境 (DISPLAY/WAYLAND_DISPLAY 未设置)，已跳过 xdg-open。请通过 SSH 端口转发访问: ssh -L {port}:127.0.0.1:{port} <user>@<host> 然后在本地浏览器打开: {url}"
            );
            return;
        }
        let _ = std::process::Command::new("xdg-open").arg(url).spawn();
    }
}

const FAVICON_SVG: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#818cf8"/></linearGradient></defs><rect width="64" height="64" rx="14" fill="#0f172a"/><path d="M12 36c6-16 12-16 18 0s12 16 22-8" fill="none" stroke="url(#g)" stroke-width="5.5" stroke-linecap="round"/><circle cx="21" cy="24" r="4" fill="#38bdf8"/><circle cx="44" cy="40" r="4" fill="#a78bfa"/></svg>"##;

async fn favicon_handler() -> impl IntoResponse {
    (
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "image/svg+xml"),
            (header::CACHE_CONTROL, "public, max-age=86400"),
        ],
        FAVICON_SVG,
    )
}

#[tokio::main]
async fn main() {
    let args: Vec<String> = env::args().collect();
    if args.iter().any(|a| a == "-V" || a == "--version") {
        println!("wavecraft-app {}", env!("CARGO_PKG_VERSION"));
        return;
    }
    if args.iter().any(|a| a == "-h" || a == "--help") {
        println!(
            "WaveCraft {} - Quantum Chemistry Wavefunction Analysis Workbench\n\n\
             Usage: wavecraft-app [OPTIONS]\n\n\
             Options:\n  \
             --port <PORT>          HTTP server port (default: 18420)\n  \
             --auth-token <TOKEN>   Explicit bootstrap token (#boot=<TOKEN>) for headless / SSH forwarding\n  \
             --no-open              Do not auto-open desktop browser window (alias: --no-browser)\n  \
             --self-test            Run Multiwfn contract compatibility self-test and exit\n  \
             -V, --version          Print version and exit\n  \
             -h, --help             Print help and exit",
            env!("CARGO_PKG_VERSION")
        );
        return;
    }

    if args.iter().any(|a| a == "--self-test") {
        let cfg = WaveCraftConfig::load_or_create();
        let engine = MultiwfnEngine::new(cfg);
        let report = engine.run_contract_self_test(None).await;
        println!(
            "=== WaveCraft {} Multiwfn Contract Self-Test ===",
            env!("CARGO_PKG_VERSION")
        );
        println!(
            "Multiwfn: {} (release/update date: {})",
            report
                .multiwfn_version
                .version
                .as_deref()
                .unwrap_or("unknown"),
            report
                .multiwfn_version
                .release_date
                .as_deref()
                .unwrap_or("unknown")
        );
        println!("Sample: {}", report.sample_file);
        for c in &report.checks {
            println!(
                "[{}] {} ({} ms) - {}",
                if c.passed { "PASS" } else { "FAIL" },
                c.name,
                c.duration_ms,
                c.detail
            );
        }
        println!(
            "SUMMARY: {}/{} passed in {} ms -> {}",
            report.passed,
            report.total,
            report.duration_ms,
            if report.ok { "OK" } else { "FAILED" }
        );
        if !report.ok {
            std::process::exit(1);
        }
        return;
    }

    tracing_subscriber::fmt()
        .with_ansi(!cfg!(windows))
        .with_env_filter(
            env::var("RUST_LOG")
                .unwrap_or_else(|_| "wavecraft_app=info,wavecraft_core=info".into()),
        )
        .init();

    let no_open = args.iter().any(|a| a == "--no-open" || a == "--no-browser");
    let mut port: u16 = 18420;
    let mut explicit_boot_token: Option<String> = env::var("WAVECRAFT_AUTH_TOKEN")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| s.len() >= 8);
    for window in args.windows(2) {
        if window[0] == "--port" {
            if let Ok(p) = window[1].parse::<u16>() {
                port = p;
            }
        } else if window[0] == "--auth-token" {
            let tok = window[1].trim();
            if tok.len() >= 8 {
                explicit_boot_token = Some(tok.to_string());
            } else {
                eprintln!("警告: --auth-token 长度需 >= 8 字符，已回退为随机引导令牌");
            }
        }
    }

    let cfg = WaveCraftConfig::load_or_create();
    info!("WaveCraft v4.1 Core 启动中...");
    info!("Multiwfn 路径: {:?}", cfg.multiwfn_path);
    info!("示例目录: {:?}", cfg.examples_dir);

    let session_token = Arc::new(format!(
        "{}{}",
        Uuid::new_v4().simple(),
        Uuid::new_v4().simple()
    ));
    let boot_nonce_str = explicit_boot_token.unwrap_or_else(|| Uuid::new_v4().simple().to_string());
    let boot_nonce = Arc::new(boot_nonce_str.clone());
    let restored_jobs = load_batch_jobs_from_disk(&cfg.work_dir_root);
    let engine = Arc::new(MultiwfnEngine::new(cfg));
    let state = AppState {
        engine,
        session_token: session_token.clone(),
        boot_nonce: boot_nonce.clone(),
        port,
        batch_jobs: Arc::new(tokio::sync::RwLock::new(restored_jobs)),
    };

    #[cfg_attr(not(debug_assertions), allow(unused_mut))]
    let mut allowed_origin_strings = vec![
        format!("http://127.0.0.1:{port}"),
        format!("http://localhost:{port}"),
    ];
    #[cfg(debug_assertions)]
    {
        allowed_origin_strings.push("http://127.0.0.1:5173".to_string());
        allowed_origin_strings.push("http://localhost:5173".to_string());
    }
    let allowed_origins = allowed_origin_strings
        .into_iter()
        .filter_map(|o| HeaderValue::from_str(&o).ok())
        .collect::<Vec<_>>();

    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::list(allowed_origins))
        .allow_methods([Method::GET, Method::POST, Method::DELETE, Method::OPTIONS])
        .allow_headers([
            header::CONTENT_TYPE,
            header::AUTHORIZATION,
            header::HeaderName::from_static("x-wavecraft-token"),
            header::HeaderName::from_static("x-wavecraft-boot"),
        ]);

    let api_routes = Router::new()
        .route("/health", get(health_handler))
        .route("/multiwfn/self-test", post(multiwfn_self_test_handler))
        .route("/session", get(session_handler))
        .route(
            "/config",
            get(get_config_handler).post(update_config_handler),
        )
        .route("/multiwfn/autodetect", post(multiwfn_autodetect_handler))
        .route("/examples", get(examples_handler))
        .route("/menu-catalog", get(menu_catalog_handler))
        .route(
            "/tasks",
            get(list_tasks_handler).delete(clear_tasks_handler),
        )
        .route("/tasks/live", get(live_tasks_handler))
        .route("/tasks/{task_id}/cancel", post(cancel_task_handler))
        .route("/session/artifacts", get(session_artifacts_handler))
        .route(
            "/multiwfn/interactive/start",
            post(interactive_start_handler),
        )
        .route("/multiwfn/interactive/send", post(interactive_send_handler))
        .route("/multiwfn/interactive/poll", get(interactive_poll_handler))
        .route("/multiwfn/interactive/stop", post(interactive_stop_handler))
        .route(
            "/multiwfn/interactive/export-files",
            post(interactive_export_files_handler),
        )
        .route(
            "/upload",
            post(upload_handler).layer(DefaultBodyLimit::max(1024 * 1024 * 1024)),
        )
        .route("/dialog/open-file", post(dialog_open_file_handler))
        .route("/dialog/folder", post(dialog_open_folder_handler))
        .route("/inspect", post(inspect_handler))
        .route("/opv/import-molecule", post(opv_import_molecule_handler))
        .route("/opv/molnova-status", get(molnova_status_handler))
        .route("/opv/launch-molnova", post(launch_molnova_handler))
        .route("/opv/render-molnova", post(render_molnova_handler))
        .route("/charges", post(charges_handler))
        .route("/charges/compare", post(charges_compare_handler))
        .route("/bonds", post(bonds_handler))
        .route("/orbital/composition", post(orbital_comp_handler))
        .route("/orbital/cube", post(orbital_cube_handler))
        .route(
            "/orbital/zero-disk/basis",
            post(orbital_zero_disk_basis_handler),
        )
        .route(
            "/orbital/zero-disk/cube",
            post(orbital_zero_disk_cube_handler),
        )
        .route("/orbital/irrep", post(orbital_irrep_handler))
        .route(
            "/orbital/two-electron",
            post(two_electron_integrals_handler),
        )
        .route("/realspace", post(realspace_handler))
        .route("/realspace/esp-mapped", post(esp_mapped_surface_handler))
        .route("/cube/{cube_id}/slice", get(cube_slice_handler))
        .route("/cube/{cube_id}/isosurface", get(cube_isosurface_handler))
        .route(
            "/cube/{cube_id}/isosurface/binary",
            get(cube_isosurface_binary_handler),
        )
        .route("/cube/{cube_id}/stream", get(cube_stream_handler))
        .route("/system/memory", get(system_memory_handler))
        .route("/dos", post(dos_handler))
        .route("/spectrum", post(spectrum_handler))
        .route("/weak-interaction", post(weak_interaction_handler))
        .route(
            "/weak-interaction/{task_id}/raw-scatter",
            get(weak_interaction_raw_scatter_handler),
        )
        .route("/aim", post(aim_handler))
        .route("/aromaticity", post(aromaticity_handler))
        .route("/excited/hole-electron", post(electron_hole_handler))
        .route("/excited/nto", post(nto_handler))
        .route("/excited/ifct", post(ifct_handler))
        .route(
            "/coupling/transfer-integral",
            post(transfer_integral_handler),
        )
        .route(
            "/energy-profile/extract",
            post(energy_profile_extract_handler),
        )
        .route("/line", post(line_handler))
        .route("/fuzzy", post(fuzzy_handler))
        .route("/cdft", post(cdft_handler))
        .route("/multipole", post(multipole_handler))
        .route("/multipole/fragments", post(fragment_multipole_handler))
        .route("/planarity", post(planarity_handler))
        .route("/pbc/supercell", post(pbc_supercell_handler))
        .route("/pbc/parse-electronic", post(pbc_parse_electronic_handler))
        .route("/esp-surface", post(esp_surface_handler))
        .route(
            "/esp-suite/load-folder",
            post(esp_suite_load_folder_handler),
        )
        .route("/esp-suite/run-menu12", post(esp_suite_run_menu12_handler))
        .route("/esp-suite/parse-text", post(esp_suite_parse_text_handler))
        .route("/esp-suite/rebin", post(esp_suite_rebin_handler))
        .route("/esp-suite/vmd-tcl", post(esp_suite_vmd_tcl_handler))
        .route("/workflow/osc-batch", post(batch_workflow_handler))
        .route("/batch/scan-dir", post(batch_scan_dir_handler))
        .route(
            "/batch/jobs",
            get(batch_jobs_list_handler).post(batch_job_create_handler),
        )
        .route("/batch/jobs/{job_id}", get(batch_job_status_handler))
        .route(
            "/batch/jobs/{job_id}/cancel",
            post(batch_job_cancel_handler),
        )
        .route(
            "/batch/jobs/{job_id}/rollback",
            post(batch_job_rollback_handler),
        )
        .route("/export", post(export_handler))
        .route("/export-save", post(export_save_handler))
        .route("/archive/history", get(archive_history_handler))
        .route(
            "/archive/scan-existing",
            post(archive_scan_existing_handler),
        )
        .route(
            "/archive/rollback/{snapshot_id}",
            post(archive_rollback_handler),
        )
        .route("/sobko/search", post(sobko_search_handler))
        .route("/manual/info", get(manual_info_handler))
        .route("/agent/chat", post(agent_chat_handler))
        .route("/agent/models", post(agent_models_handler))
        .route("/agent/bridges", get(agent_bridges_handler))
        .route("/agent/bridges/test", post(agent_bridge_test_handler))
        .route("/remote/test", post(remote_test_handler))
        .route("/remote/files", post(remote_files_handler))
        .route("/remote/fetch", post(remote_fetch_handler))
        .route("/remote/cube/{operation}", post(remote_cube_handler))
        .route("/remote/read-file", post(remote_read_file_handler))
        .route("/remote/write-file", post(remote_write_file_handler))
        .route("/remote/upload-file", post(remote_upload_file_handler))
        .route("/remote/exec-cmd", post(remote_exec_cmd_handler))
        .route("/remote/exec-multiwfn", post(remote_exec_multiwfn_handler))
        .route("/remote/hpc-profiles", get(remote_hpc_profiles_handler))
        .route("/remote/hpc-probe", post(remote_hpc_probe_handler))
        .route("/remote/hpc-gen-job", post(remote_hpc_gen_job_handler))
        .route(
            "/remote/config",
            get(remote_config_get_handler).post(remote_config_save_handler),
        )
        .route(
            "/menu/custom-templates",
            get(custom_templates_get_handler).post(custom_templates_save_handler),
        )
        .route("/execute-raw", post(execute_raw_handler))
        .route("/download", get(download_handler))
        .layer(DefaultBodyLimit::max(16 * 1024 * 1024))
        .layer(middleware::from_fn_with_state(
            state.clone(),
            api_security_middleware,
        ));

    let mut app = Router::new()
        .route("/favicon.ico", get(favicon_handler))
        .nest("/api", api_routes)
        .with_state(state);

    if let Some(dist_dir) = find_frontend_dist() {
        info!("托管静态前端目录: {:?}", dist_dir);
        let index_file = dist_dir.join("index.html");
        let serve = ServeDir::new(dist_dir).not_found_service(ServeFile::new(index_file));
        app = app.fallback_service(serve);
    } else {
        warn!("未检测到 frontend/dist，仅启动 API 模式 (请先执行前端构建或使用 Vite 开发服务器)");
    }

    let app = app
        .layer(middleware::from_fn(no_cache_html_middleware))
        .layer(cors);
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let url = format!("http://127.0.0.1:{port}");
    let boot_url = format!("{url}/#boot={boot_nonce_str}");

    let listener = match tokio::net::TcpListener::bind(addr).await {
        Ok(l) => l,
        Err(e) => {
            if !no_open && probe_existing_wavecraft(&url).await {
                let open_target = read_existing_boot_url(port).unwrap_or_else(|| url.clone());
                info!("检测到 WaveCraft 已在 {url} 运行，正在直接打开浏览器窗口...");
                launch_desktop_browser(&open_target, port);
                return;
            }
            eprintln!(
                "WaveCraft 启动失败：无法绑定 {url}（{e}）。若端口已被占用，请使用 --port 指定其他端口。"
            );
            std::process::exit(1);
        }
    };

    if let Some(tok_file) = write_session_boot_file(port, &boot_nonce_str, &session_token) {
        info!("本地会话引导令牌已写入: {}", tok_file.display());
    }
    info!("WaveCraft 服务监听于 {url}");
    info!("安全访问入口 (含引导令牌): {boot_url}");

    if !no_open {
        let launch_url = boot_url.clone();
        tokio::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(350)).await;
            launch_desktop_browser(&launch_url, port);
        });
    }

    if let Err(e) = axum::serve(listener, app).await {
        eprintln!("WaveCraft HTTP 服务运行异常：{e}");
        std::process::exit(1);
    }
}

async fn probe_existing_wavecraft(base_url: &str) -> bool {
    let client = match reqwest::Client::builder()
        .timeout(std::time::Duration::from_millis(1200))
        .no_proxy()
        .build()
    {
        Ok(c) => c,
        Err(_) => return false,
    };
    let health_url = format!("{base_url}/api/health");
    match client.get(&health_url).send().await {
        Ok(resp) if resp.status().is_success() => {
            let body = resp.text().await.unwrap_or_default();
            body.contains("\"status\"") || body.contains("\"version\"")
        }
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::routes::agent::{resolve_llm_defaults, resolve_windows_npm_cmd_shim};
    use crate::routes::archive::{
        execute_archive_rollback, save_archive_history, scan_existing_analysis_files,
        write_export_file_with_backup, ArchiveExportRecord,
    };
    use crate::routes::remote::{
        custom_templates_path, remote_config_path, strip_remote_server_secrets,
    };
    use crate::security::{
        build_safe_llm_client, is_disallowed_llm_ip, sanitize_report_filename,
        validate_export_target_dir,
    };
    use crate::security::{validate_multiwfn_executable, verify_download_within_workdir};
    use crate::state::resolve_timeout_value;
    use wavecraft_core::parser::{parse_fuzzy_fragment_multipole, parse_mpp_planarity};

    #[test]
    fn test_local_host_and_origin_guards() {
        assert!(is_allowed_local_host("127.0.0.1:18420", 18420));
        assert!(is_allowed_local_host("localhost:18420", 18420));
        assert!(is_allowed_local_host("[::1]:18420", 18420));
        #[cfg(debug_assertions)]
        assert!(is_allowed_local_host("127.0.0.1:5173", 18420));
        #[cfg(not(debug_assertions))]
        assert!(!is_allowed_local_host("127.0.0.1:5173", 18420));
        assert!(is_allowed_local_host("127.0.0.1", 80));
        assert!(!is_allowed_local_host("127.0.0.1:9999", 18420));
        assert!(!is_allowed_local_host("127.0.0.1", 18420));
        assert!(!is_allowed_local_host(
            "evil-rebind.example.com:18420",
            18420
        ));
        assert!(!is_allowed_local_host(
            &format!("{}:18420", IpAddr::from([192, 168, 1, 50])),
            18420
        ));

        assert!(is_allowed_local_origin("http://127.0.0.1:18420", 18420));
        #[cfg(debug_assertions)]
        assert!(is_allowed_local_origin("http://localhost:5173", 18420));
        #[cfg(not(debug_assertions))]
        assert!(!is_allowed_local_origin("http://localhost:5173", 18420));
        assert!(!is_allowed_local_origin("null", 18420));
        assert!(!is_allowed_local_origin("file://", 18420));
        assert!(!is_allowed_local_origin("https://evil.example", 18420));
    }

    #[test]
    fn test_resolve_timeout_value_supports_unlimited() {
        assert_eq!(resolve_timeout_value(None, 0), 0);
        assert_eq!(resolve_timeout_value(None, 3600), 3600);
        assert_eq!(resolve_timeout_value(Some(0), 3600), 0);
        assert_eq!(resolve_timeout_value(Some(120), 3600), 120);
    }

    #[test]
    fn test_multiwfn_executable_allowlist_blocks_arbitrary_shells() {
        let tmp = env::temp_dir().join(format!("wavecraft_exec_guard_{}", Uuid::new_v4().simple()));
        fs::create_dir_all(&tmp).unwrap();
        let fake_shell = tmp.join("powershell.exe");
        let valid_mwfn = tmp.join("Multiwfn_noGUI.exe");
        fs::write(&fake_shell, b"fake").unwrap();
        fs::write(&valid_mwfn, b"mwfn").unwrap();

        assert!(validate_multiwfn_executable(fake_shell.to_str().unwrap()).is_err());
        assert!(validate_multiwfn_executable(valid_mwfn.to_str().unwrap()).is_ok());

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn test_download_sandbox_and_export_path_traversal_guards() {
        let tmp = env::temp_dir().join(format!("wavecraft_dl_guard_{}", Uuid::new_v4().simple()));
        let work_root = tmp.join("workspace_runs");
        let outside = tmp.join("secret_outside.txt");
        fs::create_dir_all(&work_root).unwrap();
        let inside = work_root.join("wavecraft_export.xyz");
        fs::write(&inside, b"1\nH\nH 0 0 0\n").unwrap();
        fs::write(&outside, b"TOP_SECRET").unwrap();

        assert!(verify_download_within_workdir(
            work_root.to_str().unwrap(),
            inside.to_str().unwrap()
        )
        .is_ok());
        assert_eq!(
            verify_download_within_workdir(work_root.to_str().unwrap(), outside.to_str().unwrap())
                .unwrap_err(),
            StatusCode::FORBIDDEN
        );

        assert!(sanitize_report_filename("benzene_report.md").is_ok());
        assert!(sanitize_report_filename("../escape.md").is_err());
        assert!(sanitize_report_filename("sub/escape.html").is_err());
        assert!(sanitize_report_filename("payload.bat").is_err());

        assert!(validate_export_target_dir(Path::new("./wavecraft_exports")).is_ok());
        assert!(validate_export_target_dir(Path::new("../outside")).is_err());
        assert!(validate_export_target_dir(Path::new("/home/user/.ssh")).is_err());

        let _ = fs::remove_dir_all(&tmp);
    }

    #[tokio::test]
    async fn test_llm_ssrf_and_server_key_isolation() {
        // 1. Metadata & LAN IPs blocked; loopback allowed for local LLM proxy
        assert!(is_disallowed_llm_ip(IpAddr::from([169, 254, 169, 254])));
        assert!(is_disallowed_llm_ip(IpAddr::from([10, 0, 0, 5])));
        assert!(is_disallowed_llm_ip(IpAddr::from([192, 168, 1, 1])));
        assert!(is_disallowed_llm_ip(IpAddr::from([0, 0, 0, 0])));
        assert!(!is_disallowed_llm_ip(IpAddr::from([127, 0, 0, 1])));

        assert!(
            build_safe_llm_client("http://169.254.169.254/latest/meta-data/", 5)
                .await
                .is_err()
        );
        assert!(build_safe_llm_client("file:///etc/passwd", 5)
            .await
            .is_err());
        assert!(
            build_safe_llm_client("http://invalid.nonexistent.internal/v1/models", 5)
                .await
                .is_err()
        );
        assert!(build_safe_llm_client("http://127.0.0.1:11434/v1/models", 5)
            .await
            .is_ok());

        // 2. Unconfigured default URL must be empty (zero hardcoded developer proxy)
        env::remove_var("WAVECRAFT_LLM_CONFIG");
        env::remove_var("WAVECRAFT_LLM_BASE_URL");
        env::remove_var("OPENAI_BASE_URL");
        let (empty_url, _, _) = resolve_llm_defaults(None, None, None);
        assert_eq!(empty_url, "");

        // 3. Custom api_url must NEVER receive fallback server env API key
        let cfg_file = env::temp_dir().join(format!("wc_llm_cfg_{}.json", Uuid::new_v4().simple()));
        fs::write(
            &cfg_file,
            r#"{"base_url":"http://127.0.0.1:11434/v1","api_key":"server-secret-token"}"#,
        )
        .unwrap();
        env::set_var("WAVECRAFT_LLM_CONFIG", &cfg_file);

        let (_, same_key, _) = resolve_llm_defaults(None, None, None);
        assert_eq!(same_key, "server-secret-token");

        let (_, custom_url_key, _) =
            resolve_llm_defaults(Some("https://attacker.example/v1"), None, None);
        assert_eq!(custom_url_key, "");

        env::remove_var("WAVECRAFT_LLM_CONFIG");
        let _ = fs::remove_file(&cfg_file);
    }

    #[test]
    fn test_remote_config_strips_passwords_and_keys() {
        let raw = serde_json::json!({
            "servers": [
                {
                    "id": "s1",
                    "host": "cluster.example.edu",
                    "password": "super_secret_password",
                    "key_data": "mock_private_key_blob"
                }
            ]
        });
        let clean = strip_remote_server_secrets(raw);
        let s0 = &clean["servers"][0];
        assert!(s0.get("password").is_none());
        assert!(s0.get("key_data").is_none());
        assert_eq!(s0["host"], "cluster.example.edu");
    }

    #[test]
    fn test_strip_matching_outer_quotes_preserves_5prime_filenames() {
        assert_eq!(strip_matching_outer_quotes("5'-GMP.fchk"), "5'-GMP.fchk");
        assert_eq!(
            strip_matching_outer_quotes("\"5'-GMP.fchk\""),
            "5'-GMP.fchk"
        );
    }

    #[test]
    fn test_resolve_windows_npm_cmd_shim_and_traversal_guard() {
        let dir = env::temp_dir().join(format!("wc_shim_{}", Uuid::new_v4().simple()));
        let js_dir = dir.join("node_modules").join("demo");
        fs::create_dir_all(&js_dir).unwrap();
        let entry = js_dir.join("cli.js");
        fs::write(&entry, "console.log('ok');").unwrap();
        let fake_node = dir.join("node.exe");
        fs::write(&fake_node, b"MZ").unwrap();

        let good_cmd = dir.join("demo.cmd");
        fs::write(
            &good_cmd,
            "@ECHO off\r\n\"%_prog%\"  \"%dp0%\\node_modules\\demo\\cli.js\" %*\r\n",
        )
        .unwrap();
        let resolved = resolve_windows_npm_cmd_shim(&good_cmd);
        assert!(resolved.is_some());
        let (node_p, js_p) = resolved.unwrap();
        assert_eq!(node_p, fake_node);
        assert_eq!(js_p, entry);

        // Traversal attempt in .cmd must be rejected
        let bad_cmd = dir.join("evil.cmd");
        fs::write(&bad_cmd, "\"%_prog%\" \"%dp0%\\..\\evil.js\" %*\r\n").unwrap();
        assert!(resolve_windows_npm_cmd_shim(&bad_cmd).is_none());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_archive_export_backup_and_rollback() {
        let tmp = env::temp_dir().join(format!("wc_arch_rb_{}", Uuid::new_v4().simple()));
        let work_root = tmp.join("work_root");
        let target_dir = tmp.join("exports");
        fs::create_dir_all(&work_root).unwrap();
        fs::create_dir_all(&target_dir).unwrap();

        let existing_file = target_dir.join("mol_analysis_report.md");
        let new_file = target_dir.join("mol_mpp_planarity.csv");
        fs::write(&existing_file, "ORIGINAL_REPORT_V1").unwrap();

        let snapshot_id = "exp_test_001".to_string();
        let backup_dir = work_root.join("archive_backups").join(&snapshot_id);
        let mut backups = Vec::new();
        let mut written = Vec::new();

        write_export_file_with_backup(
            &existing_file,
            "OVERWRITTEN_REPORT_V2",
            &backup_dir,
            &mut backups,
            &mut written,
        );
        write_export_file_with_backup(
            &new_file,
            "atom,dev\n1,0.01\n",
            &backup_dir,
            &mut backups,
            &mut written,
        );
        assert_eq!(
            fs::read_to_string(&existing_file).unwrap(),
            "OVERWRITTEN_REPORT_V2"
        );
        assert!(new_file.is_file());

        let record = ArchiveExportRecord {
            snapshot_id: snapshot_id.clone(),
            timestamp: chrono::Utc::now().to_rfc3339(),
            molecule_name: "mol.fchk".to_string(),
            target_dir: target_dir.to_string_lossy().to_string(),
            files_written: written,
            overwritten_backups: backups,
            rolled_back: false,
            rolled_back_at: None,
        };
        save_archive_history(work_root.to_str().unwrap(), &[record]).unwrap();

        let (restored, removed, _) =
            execute_archive_rollback(work_root.to_str().unwrap(), &snapshot_id).unwrap();
        assert_eq!(restored, 1);
        assert_eq!(removed, 1);
        assert_eq!(
            fs::read_to_string(&existing_file).unwrap(),
            "ORIGINAL_REPORT_V1"
        );
        assert!(!new_file.exists());

        // Second rollback must fail closed
        assert!(execute_archive_rollback(work_root.to_str().unwrap(), &snapshot_id).is_err());

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn test_remote_and_custom_template_paths_follow_data_root_dir() {
        let root = WaveCraftConfig::data_root_dir().join("config");
        assert_eq!(remote_config_path(), root.join("remote_servers.json"));
        assert_eq!(custom_templates_path(), root.join("custom_templates.json"));
    }

    #[test]
    fn test_require_wavefunction_file_fail_closed() {
        let tmp = std::env::temp_dir().join(format!("wc_wfn_guard_{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();
        for name in ["freq.log", "opt.out", "geom.xyz", "mol.pdb"] {
            let p = tmp.join(name);
            fs::write(&p, "dummy").unwrap();
            let err = require_wavefunction_file(p.to_str().unwrap(), "ESP 映射表面分析");
            assert!(err.is_err(), "{name} must be rejected");
            let (status, _) = err.unwrap_err();
            assert_eq!(status, StatusCode::BAD_REQUEST, "{name} must return 400");
        }
        for name in [
            "mol.fchk",
            "mol.fch",
            "mol.wfn",
            "mol.wfx",
            "mol.molden.input",
        ] {
            let p = tmp.join(name);
            fs::write(&p, "dummy").unwrap();
            assert!(
                require_wavefunction_file(p.to_str().unwrap(), "ESP 映射表面分析").is_ok(),
                "{name} must be accepted"
            );
        }
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn test_parse_atom_indices_and_fragment_dipole_parser() {
        assert_eq!(
            parse_atom_indices_expr("1-3, 5, 7-8", 10).unwrap(),
            vec![1, 2, 3, 5, 7, 8]
        );
        assert!(parse_atom_indices_expr("0-2", 10).is_err());
        assert!(parse_atom_indices_expr("1-15", 10).is_err());
        assert!(parse_atom_indices_expr("5-2", 10).is_err());
        assert!(parse_atom_indices_expr("", 10).is_err());

        let sample_frag = r#"
              *****  Molecular dipole and multipole moments  *****
 Total number of electrons:     50.033972   Net charge:   -0.033972
 Molecular dipole moment (a.u.):       0.076119     -2.155341      0.356749
 Molecular dipole moment (Debye):      0.193474     -5.478329      0.906766
 Magnitude of molecular dipole moment (a.u.&Debye):      2.185991      5.556235
 Molecular electronic spatial extent <r^2>:     1826.310529
"#;
        let parsed = parse_fuzzy_fragment_multipole(sample_frag);
        assert!((parsed.net_charge.unwrap() + 0.033972).abs() < 1e-6);
        assert!((parsed.dipole_debye.unwrap() - 5.556235).abs() < 1e-5);
        assert!((parsed.dipole_xyz_debye.unwrap()[1] + 5.478329).abs() < 1e-5);
        assert!((parsed.spatial_extent_r2.unwrap() - 1826.310529).abs() < 1e-4);

        let sample_plane = " Plane equation: A=   0.00019  B=   0.00184  C=   1.00000  D=   0.00136\n Molecular planarity parameter (MPP) is    0.217020 Angstrom\n";
        let pl = parse_mpp_planarity(sample_plane);
        let eq = pl.plane_equation.expect("plane equation must be parsed");
        assert!((eq[2] - 1.0).abs() < 1e-5);
        assert!((eq[3] - 0.00136).abs() < 1e-6);
    }

    #[test]
    fn test_scan_existing_analysis_files_reuses_json() {
        let tmp = std::env::temp_dir().join(format!("wc_scan_reuse_{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();
        fs::write(
            tmp.join("mol_mpp_planarity.json"),
            r#"{"heavy_only":true,"planarity":{"mpp_angstrom":0.217,"sdp_angstrom":0.79,"atom_deviations":[]}}"#,
        )
        .unwrap();
        fs::write(tmp.join("mol_report.md"), "# Report").unwrap();
        fs::write(tmp.join("unrelated.txt"), "skip me").unwrap();

        let found = scan_existing_analysis_files(&tmp);
        assert_eq!(found.len(), 2);
        let plan_item = found
            .iter()
            .find(|v| v["kind"] == "planarity_json")
            .expect("should find planarity json");
        assert_eq!(
            plan_item["reusable_json"]["planarity"]["mpp_angstrom"].as_f64(),
            Some(0.217)
        );
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn test_content_disposition_rfc5987_chinese_and_injection() {
        assert_eq!(
            build_content_disposition("report.xyz"),
            "attachment; filename=\"report.xyz\""
        );
        assert_eq!(
            build_content_disposition("bad\"\r\nname.txt"),
            "attachment; filename=\"bad___name.txt\""
        );
        let cn = build_content_disposition("苯_报告.txt");
        assert!(
            cn.contains("filename*=UTF-8''"),
            "missing RFC 5987 UTF-8 param: {cn}"
        );
        assert!(
            cn.contains("%E8%8B%AF"),
            "expected UTF-8 percent-encoding for 苯: {cn}"
        );
        assert!(cn.is_ascii(), "header value must remain pure ASCII: {cn}");
    }

    #[tokio::test]
    async fn test_boot_nonce_session_guard_work_dir_and_raw_command_sandbox() {
        use crate::security::validate_work_dir_root;

        // 1. P0-14: /api/session must fail-closed (401) without boot nonce and succeed (200) with it
        let cfg = WaveCraftConfig::default();
        let state = AppState {
            engine: Arc::new(MultiwfnEngine::new(cfg)),
            session_token: Arc::new("secret-session-tok-123456".to_string()),
            boot_nonce: Arc::new("boot-nonce-abcdef123456".to_string()),
            port: 18420,
            batch_jobs: Arc::new(tokio::sync::RwLock::new(std::collections::HashMap::new())),
        };
        let req_unauth = axum::http::Request::builder()
            .uri("/session")
            .body(axum::body::Body::empty())
            .unwrap();
        let res_unauth = session_handler(State(state.clone()), req_unauth).await;
        assert!(res_unauth.is_err());
        assert_eq!(res_unauth.err().unwrap().0, StatusCode::UNAUTHORIZED);

        let req_auth = axum::http::Request::builder()
            .uri("/session?boot=boot-nonce-abcdef123456")
            .body(axum::body::Body::empty())
            .unwrap();
        let res_auth = session_handler(State(state), req_auth).await;
        assert!(res_auth.is_ok());

        // 2. P0-15 & R2-P0-01: work_dir_root allows data_root/workspace_runs, blocks data_root/config and data_root/bin
        let ws_runs = WaveCraftConfig::data_root_dir().join("workspace_runs");
        let cfg_dir = WaveCraftConfig::data_root_dir().join("config");
        assert!(validate_work_dir_root(ws_runs.to_str().unwrap()).is_ok());
        assert!(validate_work_dir_root(cfg_dir.to_str().unwrap()).is_err());
        let tmp = env::temp_dir().join(format!("wc_wd_guard_{}", Uuid::new_v4().simple()));
        fs::create_dir_all(&tmp).unwrap();
        assert!(validate_work_dir_root(tmp.to_str().unwrap()).is_err());
        fs::write(tmp.join(".wavecraft_workdir"), "ok").unwrap();
        assert!(validate_work_dir_root(tmp.to_str().unwrap()).is_ok());
        let _ = fs::remove_dir_all(&tmp);

        // 3. P0-15: validate_raw_commands blocks path separators and traversal
        assert!(
            MultiwfnEngine::validate_raw_commands(&["100".into(), "2".into(), "7".into()]).is_ok()
        );
        assert!(MultiwfnEngine::validate_raw_commands(&["../evil.txt".into()]).is_err());
        assert!(MultiwfnEngine::validate_raw_commands(&["/etc/passwd".into()]).is_err());
        assert!(MultiwfnEngine::validate_raw_commands(&[r"X:\outside\evil.txt".into()]).is_err());
    }
}
