use axum::{extract::State, http::StatusCode, response::IntoResponse, Json};
use serde::Deserialize;
use serde_json::{json, Value};
use std::env;
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Instant;
use uuid::Uuid;

use crate::security::{validate_molnova_executable, verify_download_within_workdir};
use crate::state::{err_resp, ApiError, AppState};

const MCP_PROTOCOL_VERSION: &str = "2024-11-05";

fn default_pathtrace_true() -> bool {
    true
}

fn default_spp_64() -> u32 {
    64
}

fn default_dpi_600() -> u32 {
    600
}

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

fn probe_molnova_version(bin_path: &Path) -> Option<String> {
    let mut child = Command::new(bin_path)
        .arg("--version")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let stdout = child.stdout.take()?;
    let reader_handle = std::thread::spawn(move || {
        let mut buf = Vec::new();
        let _ = std::io::Read::read_to_end(&mut BufReader::new(stdout), &mut buf);
        buf
    });
    let deadline = Instant::now() + std::time::Duration::from_secs(5);
    let status = loop {
        match child.try_wait() {
            Ok(Some(st)) => break st,
            Ok(None) if Instant::now() < deadline => {
                std::thread::sleep(std::time::Duration::from_millis(25));
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    };
    if !status.success() {
        return None;
    }
    let out_bytes = reader_handle.join().ok()?;
    let text = String::from_utf8_lossy(&out_bytes);
    let first = text.lines().next()?.trim();
    let ver = first
        .strip_prefix("molnova")
        .or_else(|| first.strip_prefix("MolNova"))
        .map(str::trim)
        .unwrap_or(first)
        .trim_start_matches('v')
        .trim();
    if ver.is_empty() {
        None
    } else {
        Some(ver.to_string())
    }
}

fn version_at_least(ver: &str, min_major: u32, min_minor: u32, min_patch: u32) -> bool {
    let mut parts = ver
        .split(|c: char| !c.is_ascii_digit())
        .filter(|s| !s.is_empty())
        .filter_map(|s| s.parse::<u32>().ok());
    let major = parts.next().unwrap_or(0);
    let minor = parts.next().unwrap_or(0);
    let patch = parts.next().unwrap_or(0);
    (major, minor, patch) >= (min_major, min_minor, min_patch)
}

fn clean_display_path(p: &Path) -> String {
    let s = p.to_string_lossy().to_string();
    s.strip_prefix(r"\\?\").unwrap_or(&s).to_string()
}

pub(crate) fn sanitize_scene_stem(raw: &str) -> String {
    let base = raw
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(raw)
        .trim();
    let cleaned: String = base
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '_' || c == '-' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches('_');
    let clipped: String = trimmed.chars().take(64).collect();
    if clipped.is_empty() {
        "wavecraft_scene".to_string()
    } else {
        clipped
    }
}

fn resolve_safe_structure_filename(parsed: &Value, safe_stem: &str) -> String {
    let candidate = parsed
        .get("inputs")
        .and_then(|v| v.get("structure"))
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    if !candidate.is_empty()
        && !candidate.contains('/')
        && !candidate.contains('\\')
        && !candidate.contains("..")
        && !candidate.contains(':')
        && !candidate.bytes().any(|b| b < 0x20)
    {
        let lower = candidate.to_ascii_lowercase();
        if lower.ends_with(".xyz") || lower.ends_with(".pdb") || lower.ends_with(".cif") {
            return candidate.to_string();
        }
    }
    format!("{safe_stem}_coords.xyz")
}

fn is_safe_cube_filename(name: &str) -> bool {
    !name.is_empty()
        && !name.contains('/')
        && !name.contains('\\')
        && !name.contains("..")
        && !name.contains(':')
        && !name.bytes().any(|b| b < 0x20)
        && {
            let low = name.to_ascii_lowercase();
            low.ends_with(".cub") || low.ends_with(".cube")
        }
}

struct StagedHandoff {
    handoff_dir: PathBuf,
    scene_path: PathBuf,
    scene_filename: String,
    safe_stem: String,
    staged_cubes: Vec<String>,
}

#[derive(Default)]
struct StageRenderOverrides {
    resolution: Option<[u32; 2]>,
    dpi: Option<u32>,
    pathtrace: Option<(bool, u32)>,
}

fn stage_molnova_handoff(
    work_dir_root: &str,
    scene_json: &str,
    xyz_content: Option<&str>,
    stem: Option<&str>,
    cube_paths: &[String],
    overrides: &StageRenderOverrides,
) -> Result<StagedHandoff, (StatusCode, Json<ApiError>)> {
    let mut parsed: Value = serde_json::from_str(scene_json).map_err(|e| {
        err_resp(
            StatusCode::BAD_REQUEST,
            format!("molnova.scene.v1 JSON 解析失败: {e}"),
        )
    })?;
    let schema = parsed.get("schema").and_then(Value::as_str).unwrap_or("");
    if schema != wavecraft_core::MOLNOVA_SCENE_SCHEMA {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            format!(
                "不支持的场景契约 '{schema}'（需要 {}）",
                wavecraft_core::MOLNOVA_SCENE_SCHEMA
            ),
        ));
    }

    let raw_stem = stem
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| parsed.get("title").and_then(Value::as_str))
        .unwrap_or("wavecraft_scene");
    let safe_stem = sanitize_scene_stem(raw_stem);
    let short_id = &Uuid::new_v4().simple().to_string()[..8];
    let handoff_dir = PathBuf::from(work_dir_root)
        .join("molnova_handoff")
        .join(format!("{safe_stem}_{short_id}"));
    fs::create_dir_all(&handoff_dir).map_err(|e| {
        err_resp(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("创建 MolNova 场景暂存目录失败: {e}"),
        )
    })?;

    // Stage companion XYZ geometry matching `inputs.structure` exactly
    let structure_filename = resolve_safe_structure_filename(&parsed, &safe_stem);
    if let Some(xyz) = xyz_content.map(str::trim).filter(|s| !s.is_empty()) {
        let xyz_path = handoff_dir.join(&structure_filename);
        fs::write(&xyz_path, xyz).map_err(|e| {
            err_resp(
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("写入伴随 XYZ 坐标失败: {e}"),
            )
        })?;
        if let Some(inputs) = parsed.get_mut("inputs").and_then(Value::as_object_mut) {
            inputs.insert("structure".to_string(), json!(structure_filename));
        }
    }

    // Fail-closed stage volumetric .cub/.cube files strictly from within work_dir_root
    let mut staged_cubes = Vec::new();
    for raw_cube in cube_paths {
        let trimmed = raw_cube.trim();
        if trimmed.is_empty() {
            continue;
        }
        let canon = verify_download_within_workdir(work_dir_root, trimmed).map_err(|code| {
            err_resp(
                code,
                format!("安全拦截: 体数据 Cube 文件不在 WaveCraft 工作目录内或不存在 ({trimmed})"),
            )
        })?;
        let fname = canon
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_string();
        if !is_safe_cube_filename(&fname) {
            return Err(err_resp(
                StatusCode::BAD_REQUEST,
                format!("安全拦截: 仅允许暂存 .cub / .cube 体数据文件，收到 '{fname}'"),
            ));
        }
        let dst = handoff_dir.join(&fname);
        fs::copy(&canon, &dst).map_err(|e| {
            err_resp(
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("复制体数据文件 '{fname}' 到场景目录失败: {e}"),
            )
        })?;
        staged_cubes.push(fname);
    }

    // Apply explicit render overrides if requested
    if let Some([w, h]) = overrides.resolution {
        if let Some(obj) = parsed.as_object_mut() {
            obj.insert(
                "resolution".to_string(),
                json!([w.clamp(320, 4096), h.clamp(240, 4096)]),
            );
        }
    }
    if let Some(dpi) = overrides.dpi {
        if let Some(obj) = parsed.as_object_mut() {
            obj.insert("dpi".to_string(), json!(dpi.clamp(72, 1200)));
        }
    }
    if let Some((use_pt, spp)) = overrides.pathtrace {
        if let Some(obj) = parsed.as_object_mut() {
            let lighting = obj
                .entry("lighting".to_string())
                .or_insert_with(|| json!({}));
            if let Some(lobj) = lighting.as_object_mut() {
                lobj.insert(
                    "renderer".to_string(),
                    json!(if use_pt { "pathtrace" } else { "raster" }),
                );
                lobj.insert("spp".to_string(), json!(spp.clamp(1, 256)));
            }
        }
    }

    let scene_filename = format!("{safe_stem}.molnova.scene.v1.json");
    let scene_path = handoff_dir.join(&scene_filename);
    let pretty = serde_json::to_string_pretty(&parsed).unwrap_or_else(|_| scene_json.to_string());
    fs::write(&scene_path, pretty).map_err(|e| {
        err_resp(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("写入 molnova.scene.v1 清单失败: {e}"),
        )
    })?;

    Ok(StagedHandoff {
        handoff_dir,
        scene_path,
        scene_filename,
        safe_stem,
        staged_cubes,
    })
}

#[derive(Debug)]
struct McpRenderResult {
    mcp_server_version: Option<String>,
    structured: Value,
}

fn parse_mcp_tool_response(
    init_resp: Option<&Value>,
    call_resp: &Value,
) -> Result<McpRenderResult, String> {
    let mcp_server_version = init_resp
        .and_then(|v| v.get("result"))
        .and_then(|v| v.get("serverInfo"))
        .and_then(|v| v.get("version"))
        .and_then(Value::as_str)
        .map(str::to_string);

    if let Some(err) = call_resp.get("error") {
        let msg = err
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("unknown JSON-RPC error");
        return Err(format!("MolNova MCP JSON-RPC 错误: {msg}"));
    }

    let result = call_resp
        .get("result")
        .ok_or_else(|| "MolNova MCP 响应缺少 result 字段".to_string())?;

    if result.get("isError").and_then(Value::as_bool) == Some(true) {
        let err_txt = result
            .get("content")
            .and_then(Value::as_array)
            .and_then(|arr| arr.first())
            .and_then(|item| item.get("text"))
            .and_then(Value::as_str)
            .unwrap_or("MolNova MCP 工具执行失败");
        return Err(err_txt.to_string());
    }

    let structured = result
        .get("structuredContent")
        .cloned()
        .or_else(|| {
            result
                .get("content")
                .and_then(Value::as_array)
                .and_then(|arr| arr.first())
                .and_then(|item| item.get("text"))
                .and_then(Value::as_str)
                .and_then(|t| serde_json::from_str::<Value>(t).ok())
        })
        .ok_or_else(|| "MolNova MCP 响应缺少 structuredContent".to_string())?;

    Ok(McpRenderResult {
        mcp_server_version,
        structured,
    })
}

fn invoke_molnova_mcp_render(
    bin_path: &Path,
    handoff_dir: &Path,
    scene_filename: &str,
    output_filename: &str,
    pathtrace: bool,
    spp: u32,
    dpi: u32,
) -> Result<McpRenderResult, String> {
    // Strictly confine MolNova MCP to `handoff_dir` (no --allow-external-paths!)
    let mut child = Command::new(bin_path)
        .arg("mcp")
        .arg("--root-dir")
        .arg(handoff_dir)
        .current_dir(handoff_dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("启动 molnova mcp 进程失败: {e}"))?;

    let init_req = json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {
            "protocolVersion": MCP_PROTOCOL_VERSION,
            "capabilities": {},
            "clientInfo": {
                "name": "wavecraft",
                "version": env!("CARGO_PKG_VERSION")
            }
        }
    });
    let call_req = json!({
        "jsonrpc": "2.0",
        "id": 2,
        "method": "tools/call",
        "params": {
            "name": "render_scene_v1",
            "arguments": {
                "scene_path": scene_filename,
                "output_path": output_filename,
                "pathtrace": pathtrace,
                "spp": spp.clamp(1, 256),
                "dpi": dpi.clamp(72, 1200)
            }
        }
    });

    {
        let mut stdin = child
            .stdin
            .take()
            .ok_or_else(|| "无法打开 molnova mcp stdin 管道".to_string())?;
        let init_line = serde_json::to_string(&init_req)
            .map_err(|e| format!("序列化 MCP initialize 请求失败: {e}"))?;
        let call_line = serde_json::to_string(&call_req)
            .map_err(|e| format!("序列化 MCP tools/call 请求失败: {e}"))?;
        writeln!(stdin, "{init_line}")
            .and_then(|_| writeln!(stdin, "{call_line}"))
            .and_then(|_| stdin.flush())
            .map_err(|e| format!("写入 molnova mcp stdin 失败: {e}"))?;
        // Dropping stdin sends clean EOF so `molnova mcp` exits after answering id=2.
    }

    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "无法打开 molnova mcp stdout 管道".to_string())?;
    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| "无法打开 molnova mcp stderr 管道".to_string())?;

    // Drain stderr concurrently on a background thread so a chatty MolNova MCP process
    // can never deadlock the parent on a full OS stderr pipe buffer.
    let stderr_handle = std::thread::spawn(move || {
        let mut buf = Vec::new();
        let _ = std::io::Read::read_to_end(&mut BufReader::new(stderr), &mut buf);
        String::from_utf8_lossy(&buf).into_owned()
    });
    let (tx, rx) = std::sync::mpsc::channel::<Result<(Option<Value>, Option<Value>), String>>();
    let stdout_handle = std::thread::spawn(move || {
        let mut init_resp: Option<Value> = None;
        let mut call_resp: Option<Value> = None;
        for line_res in BufReader::new(stdout).lines() {
            let line = match line_res {
                Ok(l) => l,
                Err(e) => {
                    let _ = tx.send(Err(format!("读取 molnova mcp stdout 失败: {e}")));
                    return;
                }
            };
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            if let Ok(val) = serde_json::from_str::<Value>(trimmed) {
                match val.get("id").and_then(Value::as_i64) {
                    Some(1) => init_resp = Some(val),
                    Some(2) => {
                        call_resp = Some(val);
                        break;
                    }
                    _ => {}
                }
            }
        }
        let _ = tx.send(Ok((init_resp, call_resp)));
    });

    let timeout_secs: u64 = env::var("MOLNOVA_MCP_TIMEOUT_SECS")
        .ok()
        .and_then(|s| s.trim().parse::<u64>().ok())
        .filter(|&v| v > 0)
        .unwrap_or(180)
        .clamp(5, 900);
    let recv_res = rx.recv_timeout(std::time::Duration::from_secs(timeout_secs));
    let (init_resp, call_resp) = match recv_res {
        Ok(Ok(pair)) => pair,
        Ok(Err(e)) => {
            let _ = child.kill();
            let _ = child.wait();
            return Err(e);
        }
        Err(_) => {
            let _ = child.kill();
            let _ = child.wait();
            return Err(format!(
                "molnova mcp 渲染超时（超过 {timeout_secs}s），已强制终止子进程"
            ));
        }
    };

    let wait_deadline = Instant::now() + std::time::Duration::from_secs(5);
    let exit_status = loop {
        match child.try_wait() {
            Ok(Some(st)) => break Some(st),
            Ok(None) if Instant::now() < wait_deadline => {
                std::thread::sleep(std::time::Duration::from_millis(25));
            }
            _ => {
                let _ = child.kill();
                break child.wait().ok();
            }
        }
    };
    let _ = stdout_handle.join();
    let stderr_snippet = stderr_handle.join().unwrap_or_default();

    if let Some(resp) = call_resp {
        return parse_mcp_tool_response(init_resp.as_ref(), &resp);
    }

    let trimmed_err = stderr_snippet.trim();
    Err(format!(
        "molnova mcp 未返回 render_scene_v1 响应 (exit={:?}){}",
        exit_status.and_then(|s| s.code()),
        if trimmed_err.is_empty() {
            String::new()
        } else {
            format!(": {trimmed_err}")
        }
    ))
}

pub(crate) async fn molnova_status_handler(State(state): State<AppState>) -> impl IntoResponse {
    let cfg = state.engine.get_config().await;
    match detect_molnova_binary(&cfg.work_dir_root) {
        Some((bin, source)) => {
            let bin_for_probe = bin.clone();
            let version = tokio::task::spawn_blocking(move || probe_molnova_version(&bin_for_probe))
                .await
                .ok()
                .flatten();
            let supports_pathtrace = version
                .as_deref()
                .is_some_and(|v| version_at_least(v, 4, 3, 4));
            let supports_mcp = version
                .as_deref()
                .is_some_and(|v| version_at_least(v, 4, 3, 5));
            Json(json!({
                "found": true,
                "binary_path": clean_display_path(&bin),
                "source": source,
                "version": version,
                "supports_pathtrace": supports_pathtrace,
                "supports_mcp": supports_mcp,
            }))
        }
        None => Json(json!({
            "found": false,
            "binary_path": Value::Null,
            "source": Value::Null,
            "version": Value::Null,
            "supports_pathtrace": false,
            "supports_mcp": false,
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
    #[serde(default)]
    pub(crate) cube_paths: Vec<String>,
}

pub(crate) async fn launch_molnova_handler(
    State(state): State<AppState>,
    Json(req): Json<LaunchMolNovaReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    let cfg = state.engine.get_config().await;
    let staged = stage_molnova_handoff(
        &cfg.work_dir_root,
        &req.scene_json,
        req.xyz_content.as_deref(),
        req.stem.as_deref(),
        &req.cube_paths,
        &StageRenderOverrides::default(),
    )?;

    let scene_display = clean_display_path(&staged.scene_path);
    let Some((bin_path, source)) = detect_molnova_binary(&cfg.work_dir_root) else {
        return Ok(Json(json!({
            "ok": false,
            "launched": false,
            "scene_path": scene_display,
            "staged_cubes": staged.staged_cubes,
            "message": "未在 PATH 或 MOLNOVA_BIN 检测到本机 MolNova，已将场景包与伴随 Cube 暂存本地，可手动打开或先安装 MolNova (pip install molnova)。"
        })));
    };

    let mut cmd = Command::new(&bin_path);
    cmd.arg(&staged.scene_path)
        .current_dir(&staged.handoff_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    cmd.spawn().map_err(|e| {
        err_resp(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("唤起 MolNova 进程失败: {e}"),
        )
    })?;

    Ok(Json(json!({
        "ok": true,
        "launched": true,
        "binary_path": clean_display_path(&bin_path),
        "source": source,
        "scene_path": scene_display,
        "staged_cubes": staged.staged_cubes,
        "message": format!("已通过 {source} 唤起 MolNova 加载 600 DPI 场景包（含 {} 个体数据）", staged.staged_cubes.len()),
    })))
}

#[derive(Deserialize)]
pub(crate) struct RenderMolNovaReq {
    pub(crate) scene_json: String,
    #[serde(default)]
    pub(crate) xyz_content: Option<String>,
    #[serde(default)]
    pub(crate) stem: Option<String>,
    #[serde(default)]
    pub(crate) cube_paths: Vec<String>,
    #[serde(default = "default_pathtrace_true")]
    pub(crate) pathtrace: bool,
    #[serde(default = "default_spp_64")]
    pub(crate) spp: u32,
    #[serde(default = "default_dpi_600")]
    pub(crate) dpi: u32,
    #[serde(default)]
    pub(crate) resolution: Option<[u32; 2]>,
    #[serde(default)]
    pub(crate) format: Option<String>,
}

pub(crate) async fn render_molnova_handler(
    State(state): State<AppState>,
    Json(req): Json<RenderMolNovaReq>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    let cfg = state.engine.get_config().await;
    let Some((bin_path, source)) = detect_molnova_binary(&cfg.work_dir_root) else {
        return Err(err_resp(
            StatusCode::BAD_REQUEST,
            "未检测到本机 MolNova 可执行文件，请先执行 `pip install -U molnova` 或配置 MOLNOVA_BIN 环境变量。".to_string(),
        ));
    };

    let spp = req.spp.clamp(1, 256);
    let dpi = req.dpi.clamp(72, 1200);
    let staged = stage_molnova_handoff(
        &cfg.work_dir_root,
        &req.scene_json,
        req.xyz_content.as_deref(),
        req.stem.as_deref(),
        &req.cube_paths,
        &StageRenderOverrides {
            resolution: req.resolution,
            dpi: Some(dpi),
            pathtrace: Some((req.pathtrace, spp)),
        },
    )?;

    let ext = match req
        .format
        .as_deref()
        .map(|s| s.trim().to_ascii_lowercase())
        .as_deref()
    {
        Some("tif") | Some("tiff") => "tiff",
        _ => "png",
    };
    let mode_tag = if req.pathtrace {
        format!("pathtrace_{spp}spp")
    } else {
        "raster_ssaa".to_string()
    };
    let output_filename = format!("{}_{mode_tag}_{dpi}dpi.{ext}", staged.safe_stem);
    let expected_out_path = staged.handoff_dir.join(&output_filename);

    let bin_clone = bin_path.clone();
    let dir_clone = staged.handoff_dir.clone();
    let scene_name = staged.scene_filename.clone();
    let out_name = output_filename.clone();
    let use_pt = req.pathtrace;
    let t0 = Instant::now();

    let mcp_res = tokio::task::spawn_blocking(move || {
        invoke_molnova_mcp_render(
            &bin_clone,
            &dir_clone,
            &scene_name,
            &out_name,
            use_pt,
            spp,
            dpi,
        )
    })
    .await
    .map_err(|e| {
        err_resp(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("MolNova MCP 渲染线程异常: {e}"),
        )
    })?
    .map_err(|msg| err_resp(StatusCode::INTERNAL_SERVER_ERROR, msg))?;

    let elapsed_ms = t0.elapsed().as_millis() as u64;
    if !expected_out_path.is_file() {
        return Err(err_resp(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!(
                "MolNova MCP 返回成功但输出文件不存在: {}",
                clean_display_path(&expected_out_path)
            ),
        ));
    }

    let file_size = fs::metadata(&expected_out_path)
        .map(|m| m.len())
        .unwrap_or(0);
    let out_display = clean_display_path(&expected_out_path);
    let scene_display = clean_display_path(&staged.scene_path);
    let sha256 = mcp_res
        .structured
        .get("sha256")
        .and_then(Value::as_str)
        .unwrap_or("");
    let resolution = mcp_res
        .structured
        .get("resolution")
        .cloned()
        .unwrap_or_else(|| json!(req.resolution.unwrap_or([2400, 1800])));
    let renderer = mcp_res
        .structured
        .get("renderer")
        .and_then(Value::as_str)
        .unwrap_or(if req.pathtrace { "pathtrace" } else { "raster" });
    let atom_count = mcp_res
        .structured
        .get("atom_count")
        .and_then(Value::as_u64)
        .unwrap_or(0);

    Ok(Json(json!({
        "ok": true,
        "output_path": out_display,
        "filename": output_filename,
        "scene_path": scene_display,
        "binary_path": clean_display_path(&bin_path),
        "source": source,
        "mcp_server": "molnova-mcp",
        "mcp_server_version": mcp_res.mcp_server_version,
        "sha256": sha256,
        "file_size_bytes": file_size,
        "resolution": resolution,
        "dpi": dpi,
        "renderer": renderer,
        "spp": spp,
        "atom_count": atom_count,
        "staged_cubes": staged.staged_cubes,
        "elapsed_ms": elapsed_ms,
        "message": format!(
            "已通过 molnova mcp ({} · {} DPI · {} ms) 渲染出版级插图",
            if renderer == "pathtrace" { format!("WGSL 路径追踪 {spp} spp") } else { "SSAA 栅格化".to_string() },
            dpi,
            elapsed_ms
        ),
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
        assert!(
            validate_molnova_executable(&bad_name.to_string_lossy(), &work_root.to_string_lossy())
                .is_err()
        );

        let inside_work = work_root.join("molnova.exe");
        let _ = fs::write(&inside_work, b"stub");
        assert!(validate_molnova_executable(
            &inside_work.to_string_lossy(),
            &work_root.to_string_lossy()
        )
        .is_err());

        let valid_bin = bin_dir.join("molnova.exe");
        let _ = fs::write(&valid_bin, b"stub");
        assert!(validate_molnova_executable(
            &valid_bin.to_string_lossy(),
            &work_root.to_string_lossy()
        )
        .is_ok());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn stage_handoff_aligns_xyz_name_and_guards_cube_boundaries() {
        let base =
            std::env::temp_dir().join(format!("wc_molnova_stage_{}", Uuid::new_v4().simple()));
        let work_root = base.join("workspace_runs");
        let outside_dir = base.join("outside");
        let _ = fs::create_dir_all(&work_root);
        let _ = fs::create_dir_all(&outside_dir);

        let valid_cube = work_root.join("density.cub");
        let outside_cube = outside_dir.join("secret.cub");
        let non_cube = work_root.join("notes.txt");
        let _ = fs::write(&valid_cube, b"CUBE_DATA");
        let _ = fs::write(&outside_cube, b"OUTSIDE");
        let _ = fs::write(&non_cube, b"TEXT");

        let scene_json = json!({
            "schema": wavecraft_core::MOLNOVA_SCENE_SCHEMA,
            "title": "TT4F ESP",
            "inputs": {
                "structure": "TT4F_coords.xyz",
                "volumetric_cubes": [
                    { "path": "density.cub", "isovalue": 0.001 }
                ]
            }
        })
        .to_string();

        // Valid cube inside work_dir_root stages cleanly & XYZ matches `TT4F_coords.xyz`
        let ok = match stage_molnova_handoff(
            &work_root.to_string_lossy(),
            &scene_json,
            Some("1\nH\nH 0.0 0.0 0.0\n"),
            Some("TT4F"),
            &[valid_cube.to_string_lossy().to_string()],
            &StageRenderOverrides {
                resolution: Some([1280, 720]),
                dpi: Some(600),
                pathtrace: Some((true, 32)),
            },
        ) {
            Ok(s) => s,
            Err((code, Json(err))) => panic!("staging valid bundle failed ({code}): {}", err.error),
        };
        assert!(ok.handoff_dir.join("TT4F_coords.xyz").is_file());
        assert!(ok.handoff_dir.join("density.cub").is_file());
        assert_eq!(ok.staged_cubes, vec!["density.cub"]);

        // Cube outside work_dir_root must fail closed
        let err_outside = stage_molnova_handoff(
            &work_root.to_string_lossy(),
            &scene_json,
            None,
            Some("TT4F"),
            &[outside_cube.to_string_lossy().to_string()],
            &StageRenderOverrides::default(),
        );
        assert!(err_outside.is_err());

        // Non-cube file inside work_dir_root must fail closed
        let err_ext = stage_molnova_handoff(
            &work_root.to_string_lossy(),
            &scene_json,
            None,
            Some("TT4F"),
            &[non_cube.to_string_lossy().to_string()],
            &StageRenderOverrides::default(),
        );
        assert!(err_ext.is_err());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn parse_mcp_response_handles_ok_and_error_envelopes() {
        let init = json!({
            "jsonrpc": "2.0",
            "id": 1,
            "result": { "serverInfo": { "name": "molnova-mcp", "version": "4.3.5" } }
        });
        let ok_call = json!({
            "jsonrpc": "2.0",
            "id": 2,
            "result": {
                "isError": false,
                "structuredContent": { "sha256": "abc123", "dpi": 600, "renderer": "pathtrace" }
            }
        });
        let parsed = parse_mcp_tool_response(Some(&init), &ok_call).expect("valid MCP envelope");
        assert_eq!(parsed.mcp_server_version.as_deref(), Some("4.3.5"));
        assert_eq!(parsed.structured["dpi"], 600);

        let err_call = json!({
            "jsonrpc": "2.0",
            "id": 2,
            "result": {
                "isError": true,
                "content": [{ "type": "text", "text": "error: missing cube" }]
            }
        });
        assert!(parse_mcp_tool_response(Some(&init), &err_call).is_err());
        assert!(version_at_least("4.3.5", 4, 3, 5));
        assert!(!version_at_least("4.3.3", 4, 3, 5));
    }
}
