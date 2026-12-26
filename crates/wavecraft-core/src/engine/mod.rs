use chrono::Utc;
#[cfg(windows)]
use encoding_rs::GBK;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::io::AsyncWriteExt;
use tokio::process::Command;
use tokio::sync::RwLock;
use uuid::Uuid;

use crate::commands::CommandGenerator;
use crate::config::WaveCraftConfig;
use crate::cube::CubeData;
use crate::parser::{
    compute_bonds, compute_formula, enrich_homo_lumo, parse_orbitals, parse_wfn_info,
    parse_xyz_text, quick_inspect_file, scan_format_markers,
};

mod converters;
mod proc_guard;
mod types;
pub use types::*;
use converters::{
    convert_gaussian_chk_to_fchk, convert_orca_gbw_to_molden, convert_orca_json_to_molden,
    decode_process_bytes, looks_like_orca_json, merge_summary,
};
use proc_guard::{
    cube_estimated_bytes, is_internal_rundir_file, prune_stale_converted_dirs,
    stage_ascii_command_paths, stage_ascii_file_in_rundir, HeadTailBuffer, ProcessTreeGuard,
};

pub struct MultiwfnEngine {
    pub config: RwLock<WaveCraftConfig>,
    pub tasks: RwLock<Vec<TaskRecord>>,
    pub cube_cache: RwLock<HashMap<String, Arc<CubeData>>>,
    cube_cache_order: RwLock<std::collections::VecDeque<(String, usize)>>,
    pub version_cache: RwLock<Option<(String, MultiwfnVersionInfo)>>,
    pub active_runs: Arc<RwLock<HashMap<String, ActiveTaskSlot>>>,
    pub interactive_sessions: RwLock<HashMap<String, InteractiveSessionHandle>>,
    pub global_batch_sem: Arc<tokio::sync::Semaphore>,
}

/// RAII guard that guarantees an entry inserted into `active_runs` is removed even if
/// the owning request Future is cancelled/dropped mid-flight (e.g. browser reload or
/// client disconnect) or panics.
struct ActiveRunGuard {
    active_runs: Arc<RwLock<HashMap<String, ActiveTaskSlot>>>,
    task_id: String,
    cleared: bool,
}

impl ActiveRunGuard {
    fn new(active_runs: Arc<RwLock<HashMap<String, ActiveTaskSlot>>>, task_id: String) -> Self {
        Self {
            active_runs,
            task_id,
            cleared: false,
        }
    }

    async fn remove_now(&mut self) {
        if !self.cleared {
            self.cleared = true;
            self.active_runs.write().await.remove(&self.task_id);
        }
    }
}

impl Drop for ActiveRunGuard {
    fn drop(&mut self) {
        if !self.cleared {
            self.cleared = true;
            if let Ok(mut guard) = self.active_runs.try_write() {
                guard.remove(&self.task_id);
            } else if let Ok(handle) = tokio::runtime::Handle::try_current() {
                let map = Arc::clone(&self.active_runs);
                let id = std::mem::take(&mut self.task_id);
                handle.spawn(async move {
                    map.write().await.remove(&id);
                });
            }
        }
    }
}

fn strip_matching_quotes(s: &str) -> &str {
    let t = s.trim();
    if t.len() >= 2
        && ((t.starts_with('"') && t.ends_with('"')) || (t.starts_with('\'') && t.ends_with('\'')))
    {
        t[1..t.len() - 1].trim()
    } else {
        t
    }
}

impl MultiwfnEngine {
    pub fn new(config: WaveCraftConfig) -> Self {
        Self {
            config: RwLock::new(config),
            tasks: RwLock::new(Vec::new()),
            cube_cache: RwLock::new(HashMap::new()),
            cube_cache_order: RwLock::new(std::collections::VecDeque::new()),
            version_cache: RwLock::new(None),
            active_runs: Arc::new(RwLock::new(HashMap::new())),
            interactive_sessions: RwLock::new(HashMap::new()),
            global_batch_sem: Arc::new(tokio::sync::Semaphore::new(4)),
        }
    }

    pub async fn list_active_tasks(&self) -> Vec<ActiveTaskProgress> {
        let guard = self.active_runs.read().await;
        guard
            .values()
            .map(|slot| {
                let mut p = slot.progress.clone();
                p.elapsed_ms = slot.started_instant.elapsed().as_millis() as u64;
                p
            })
            .collect()
    }

    pub async fn cancel_active_task(&self, task_id: &str) -> bool {
        let mut guard = self.active_runs.write().await;
        if let Some(slot) = guard.get_mut(task_id) {
            if let Some(tx) = slot.cancel_tx.take() {
                let _ = tx.send(());
                return true;
            }
        }
        false
    }

    /// Cancel only active Multiwfn subprocesses owned by a specific batch `job_id`,
    /// never disturbing foreground single-molecule analyses on the same file.
    pub async fn cancel_tasks_for_owner(&self, owner_job_id: &str) -> usize {
        let mut guard = self.active_runs.write().await;
        let mut cancelled = 0usize;
        for slot in guard.values_mut() {
            if slot.owner_job_id.as_deref() == Some(owner_job_id) {
                if let Some(tx) = slot.cancel_tx.take() {
                    let _ = tx.send(());
                    cancelled += 1;
                }
            }
        }
        cancelled
    }

    pub async fn register_task_artifact(&self, task_id: &str, file_path: String) {
        let mut list = self.tasks.write().await;
        if let Some(t) = list.iter_mut().find(|x| x.id == task_id) {
            if !t.generated_files.contains(&file_path) {
                t.generated_files.push(file_path);
            }
        }
    }

    pub async fn record_synthetic_task_artifact(
        &self,
        name: &str,
        input_file: &str,
        file_path: String,
    ) {
        let task_id = format!("art_{}", &Uuid::new_v4().simple().to_string()[..8]);
        let now = Utc::now().to_rfc3339();
        let rec = TaskRecord {
            id: task_id,
            name: name.to_string(),
            input_file: input_file.to_string(),
            commands: Vec::new(),
            status: TaskStatus::Completed,
            started_at: now.clone(),
            completed_at: Some(now),
            duration_ms: Some(0),
            error: None,
            generated_files: vec![file_path],
        };
        let mut list = self.tasks.write().await;
        list.insert(0, rec);
        if list.len() > 150 {
            list.truncate(150);
        }
    }

    pub async fn list_all_generated_files(&self) -> Vec<GeneratedFileInfo> {
        let mut out: Vec<GeneratedFileInfo> = Vec::new();
        let mut seen = std::collections::HashSet::new();
        let tasks_snap = self.tasks.read().await.clone();
        for t in tasks_snap {
            let mol_name = Path::new(&t.input_file)
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_string();
            let ts = t.completed_at.clone().unwrap_or_else(|| t.started_at.clone());
            for f in &t.generated_files {
                let p = Path::new(f);
                if !p.is_file() || !seen.insert(f.clone()) {
                    continue;
                }
                let name = p
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or(f)
                    .to_string();
                if name.eq_ignore_ascii_case("settings.ini") || name.eq_ignore_ascii_case("wavecraft_geom.xyz") {
                    continue;
                }
                let extension = p
                    .extension()
                    .and_then(|s| s.to_str())
                    .unwrap_or("")
                    .to_lowercase();
                let size_bytes = fs::metadata(p).map(|m| m.len()).unwrap_or(0);
                out.push(GeneratedFileInfo {
                    name,
                    path: f.clone(),
                    extension,
                    size_bytes,
                    task_name: t.name.clone(),
                    task_id: t.id.clone(),
                    created_at: ts.clone(),
                    molecule_name: mol_name.clone(),
                });
            }
        }
        let sessions_snap: Vec<(String, PathBuf, String)> = {
            let guard = self.interactive_sessions.read().await;
            guard
                .values()
                .map(|s| (s.session_id.clone(), s.work_dir.clone(), s.input_file.clone()))
                .collect()
        };
        for (sid, dir, inp) in sessions_snap {
            let mol_name = Path::new(&inp)
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_string();
            for mut f in scan_workdir_files(&dir, "交互式 Multiwfn 终端", &sid) {
                if seen.insert(f.path.clone()) {
                    f.molecule_name = mol_name.clone();
                    out.push(f);
                }
            }
        }
        // Sort reverse-chronologically (newest first)
        out.sort_by(|a, b| b.created_at.cmp(&a.created_at).then_with(|| a.name.cmp(&b.name)));
        out
    }

    pub async fn start_interactive_session(
        &self,
        input_file: &str,
        initial_commands: &[String],
    ) -> Result<InteractivePollResponse, String> {
        use tokio::io::AsyncReadExt;

        let clean_input = strip_matching_quotes(input_file);
        let clean_input = clean_input.strip_prefix(r"\\?\").unwrap_or(clean_input);
        let cfg = self.config.read().await.clone();
        let mwfn_path = cfg
            .multiwfn_path
            .as_deref()
            .filter(|p| Path::new(p).exists())
            .ok_or_else(|| {
                "未找到 Multiwfn.exe，请在系统设置中配置正确路径或设置 Multiwfnpath 环境变量"
                    .to_string()
            })?;
        if !Path::new(clean_input).exists() {
            return Err(format!("输入文件不存在: {clean_input}"));
        }

        // Stop existing old sessions if more than 3 are open to prevent zombie buildup
        {
            let mut sessions = self.interactive_sessions.write().await;
            if sessions.len() >= 3 {
                let oldest_keys: Vec<String> = sessions.keys().take(sessions.len() - 2).cloned().collect();
                for k in oldest_keys {
                    if let Some(mut old) = sessions.remove(&k) {
                        if let Some(tx) = old.kill_tx.take() {
                            let _ = tx.send(());
                        }
                    }
                }
            }
        }

        let session_id = format!("int_{}", &Uuid::new_v4().simple().to_string()[..8]);
        let work_dir = PathBuf::from(&cfg.work_dir_root).join(format!("run_{session_id}"));
        fs::create_dir_all(&work_dir).map_err(|e| format!("无法创建交互工作目录: {e}"))?;
        write_safe_settings_ini(
            mwfn_path,
            &work_dir,
            cfg.default_threads,
            false,
            false,
            &MultiwfnSettingsOverrides::default(),
        );

        let staged_input = stage_ascii_file_in_rundir(clean_input, &work_dir, "input_int")?;

        let mut cmd = Command::new(mwfn_path);
        cmd.arg(&staged_input)
            .current_dir(&work_dir)
            .kill_on_drop(true)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        if let Some(mwfn_parent) = Path::new(mwfn_path).parent() {
            cmd.env("Multiwfnpath", mwfn_parent);
        }
        #[cfg(windows)]
        {
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        #[cfg(unix)]
        {
            cmd.process_group(0);
        }

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("启动 Multiwfn 交互终端失败: {e}"))?;
        let mut child_stdin = child
            .stdin
            .take()
            .ok_or_else(|| "无法连接 Multiwfn 标准输入".to_string())?;
        let mut child_stdout = child
            .stdout
            .take()
            .ok_or_else(|| "无法连接 Multiwfn 标准输出".to_string())?;
        let mut child_stderr = child.stderr.take();

        let (stdin_tx, mut stdin_rx) = tokio::sync::mpsc::unbounded_channel::<String>();
        let (kill_tx, mut kill_rx) = tokio::sync::oneshot::channel::<()>();
        let buffer = Arc::new(tokio::sync::Mutex::new(InteractiveBuffer {
            text: String::new(),
            alive: true,
            exit_code: None,
            command_history: Vec::new(),
        }));

        // Reader task for stdout
        let buf_out = buffer.clone();
        tokio::spawn(async move {
            let mut chunk = [0u8; 4096];
            loop {
                match child_stdout.read(&mut chunk).await {
                    Ok(0) | Err(_) => break,
                    Ok(n) => {
                        let decoded = decode_process_bytes(&chunk[..n]);
                        let mut b = buf_out.lock().await;
                        b.text.push_str(&decoded);
                        if b.text.len() > 2 * 1024 * 1024 {
                            let trim_at = b.text.len() - 1024 * 1024;
                            let safe_at = b.text.ceil_char_boundary(trim_at);
                            b.text.drain(..safe_at);
                        }
                    }
                }
            }
        });

        // Reader task for stderr
        if let Some(mut se) = child_stderr.take() {
            let buf_err = buffer.clone();
            tokio::spawn(async move {
                let mut chunk = [0u8; 2048];
                loop {
                    match se.read(&mut chunk).await {
                        Ok(0) | Err(_) => break,
                        Ok(n) => {
                            let decoded = decode_process_bytes(&chunk[..n]);
                            let mut b = buf_err.lock().await;
                            b.text.push_str(&decoded);
                        }
                    }
                }
            });
        }

        // Writer + lifecycle supervisor task
        let buf_life = buffer.clone();
        tokio::spawn(async move {
            loop {
                tokio::select! {
                    maybe_line = stdin_rx.recv() => {
                        match maybe_line {
                            Some(line) => {
                                let payload = format!("{line}\n");
                                #[cfg(windows)]
                                let bytes: Vec<u8> = {
                                    let (enc, _, _) = GBK.encode(&payload);
                                    enc.into_owned()
                                };
                                #[cfg(not(windows))]
                                let bytes: Vec<u8> = payload.into_bytes();
                                if child_stdin.write_all(&bytes).await.is_err() {
                                    break;
                                }
                                let _ = child_stdin.flush().await;
                            }
                            None => break,
                        }
                    }
                    _ = &mut kill_rx => {
                        Self::terminate_child_tree(&mut child).await;
                        break;
                    }
                    status = child.wait() => {
                        let code = status.ok().and_then(|s| s.code());
                        let mut b = buf_life.lock().await;
                        b.alive = false;
                        b.exit_code = code;
                        return;
                    }
                }
            }
            let code = child.wait().await.ok().and_then(|s| s.code());
            let mut b = buf_life.lock().await;
            b.alive = false;
            b.exit_code = code;
        });

        // Feed optional template prefix commands (stripping trailing 'q' so session stays alive!)
        let mut prefix_cmds: Vec<String> = initial_commands.to_vec();
        while prefix_cmds
            .last()
            .is_some_and(|c| c.trim().eq_ignore_ascii_case("q") || c.trim().is_empty())
        {
            prefix_cmds.pop();
        }
        if !prefix_cmds.is_empty() {
            tokio::time::sleep(Duration::from_millis(350)).await;
            for line in &prefix_cmds {
                {
                    let mut b = buffer.lock().await;
                    b.command_history.push(line.clone());
                    b.text.push_str(&format!("\n>>> [模板注入] {line}\n"));
                }
                let _ = stdin_tx.send(line.clone());
                tokio::time::sleep(Duration::from_millis(180)).await;
            }
        } else {
            tokio::time::sleep(Duration::from_millis(280)).await;
        }

        let handle = InteractiveSessionHandle {
            session_id: session_id.clone(),
            input_file: clean_input.to_string(),
            work_dir: work_dir.clone(),
            stdin_tx,
            kill_tx: Some(kill_tx),
            buffer: buffer.clone(),
        };
        {
            let mut sessions = self.interactive_sessions.write().await;
            sessions.insert(session_id.clone(), handle);
        }

        self.poll_interactive_session(&session_id, 0).await
    }

    pub async fn send_interactive_input(&self, session_id: &str, input: &str) -> Result<(), String> {
        Self::validate_command_line_safe(input, None)?;
        let (tx, buf) = {
            let guard = self.interactive_sessions.read().await;
            let Some(sess) = guard.get(session_id) else {
                return Err("交互式 Multiwfn 会话不存在或已关闭".to_string());
            };
            (sess.stdin_tx.clone(), sess.buffer.clone())
        };
        {
            let mut b = buf.lock().await;
            if !b.alive {
                return Err("当前 Multiwfn 进程已退出，请点击「启动/重启交互窗口」".to_string());
            }
            b.command_history.push(input.to_string());
            b.text.push_str(&format!("\n>>> {input}\n"));
        }
        tx.send(input.to_string())
            .map_err(|_| "向 Multiwfn 发送指令失败（通道已断开）".to_string())
    }

    pub async fn poll_interactive_session(
        &self,
        session_id: &str,
        cursor: usize,
    ) -> Result<InteractivePollResponse, String> {
        let (buf, work_dir, input_file) = {
            let guard = self.interactive_sessions.read().await;
            let Some(sess) = guard.get(session_id) else {
                return Err("交互式 Multiwfn 会话不存在".to_string());
            };
            (
                sess.buffer.clone(),
                sess.work_dir.clone(),
                sess.input_file.clone(),
            )
        };
        let (chunk, next_cursor, alive, exit_code, command_history) = {
            let b = buf.lock().await;
            let len = b.text.len();
            let start = if cursor <= len {
                b.text.ceil_char_boundary(cursor)
            } else {
                0
            };
            (
                b.text[start..].to_string(),
                len,
                b.alive,
                b.exit_code,
                b.command_history.clone(),
            )
        };
        let generated_files = scan_workdir_files(&work_dir, "交互式 Multiwfn 终端", session_id);
        Ok(InteractivePollResponse {
            session_id: session_id.to_string(),
            alive,
            exit_code,
            chunk,
            next_cursor,
            work_dir: work_dir.to_string_lossy().to_string(),
            input_file,
            command_history,
            generated_files,
        })
    }

    pub async fn stop_interactive_session(&self, session_id: &str) -> Result<(), String> {
        let mut guard = self.interactive_sessions.write().await;
        if let Some(sess) = guard.get_mut(session_id) {
            let _ = sess.stdin_tx.send("q".to_string());
            if let Some(tx) = sess.kill_tx.take() {
                let _ = tx.send(());
            }
            let mut b = sess.buffer.lock().await;
            b.alive = false;
            return Ok(());
        }
        Err("未找到对应的交互式会话".to_string())
    }

    /// Probe and cache Multiwfn's startup banner (`Version 3.8, update date: YYYY-Mon-D`).
    pub async fn probe_multiwfn_version(&self) -> MultiwfnVersionInfo {
        let mwfn_path = {
            let cfg = self.config.read().await;
            cfg.multiwfn_path.clone()
        };
        let Some(mwfn_path) = mwfn_path.filter(|p| Path::new(p).is_file()) else {
            return MultiwfnVersionInfo::default();
        };
        {
            let guard = self.version_cache.read().await;
            if let Some((cached_path, info)) = guard.as_ref() {
                if cached_path == &mwfn_path {
                    return info.clone();
                }
            }
        }
        let info = probe_multiwfn_banner_exe(Path::new(&mwfn_path)).await;
        let mut guard = self.version_cache.write().await;
        *guard = Some((mwfn_path, info.clone()));
        info
    }

    pub async fn get_config(&self) -> WaveCraftConfig {
        self.config.read().await.clone()
    }

    pub async fn update_config(&self, mut new_cfg: WaveCraftConfig) -> Result<WaveCraftConfig, String> {
        if new_cfg.work_dir_root.trim().is_empty() {
            new_cfg.work_dir_root = WaveCraftConfig::default_work_dir_root();
        }
        let _ = fs::create_dir_all(&new_cfg.work_dir_root);
        new_cfg.save()?;
        let mut guard = self.config.write().await;
        *guard = new_cfg.clone();
        Ok(new_cfg)
    }

    pub async fn list_tasks(&self) -> Vec<TaskRecord> {
        self.tasks.read().await.clone()
    }

    pub async fn clear_tasks(&self) {
        self.tasks.write().await.clear();
    }

    pub async fn cache_cube(&self, cube_id: String, cube: CubeData) -> Arc<CubeData> {
        const MAX_CUBE_CACHE_BYTES: usize = 512 * 1024 * 1024;
        const MAX_CUBE_CACHE_ITEMS: usize = 24;
        let est_bytes = cube_estimated_bytes(&cube);
        let arc = Arc::new(cube);
        let mut cache = self.cube_cache.write().await;
        let mut order = self.cube_cache_order.write().await;

        // Refresh existing entry position if overwritten
        if cache.contains_key(&cube_id) {
            order.retain(|(k, _)| k != &cube_id);
        }
        let mut total_bytes: usize = order.iter().map(|(_, b)| *b).sum();
        while (order.len() >= MAX_CUBE_CACHE_ITEMS
            || total_bytes.saturating_add(est_bytes) > MAX_CUBE_CACHE_BYTES)
            && !order.is_empty()
        {
            if let Some((oldest_key, oldest_bytes)) = order.pop_front() {
                cache.remove(&oldest_key);
                total_bytes = total_bytes.saturating_sub(oldest_bytes);
            }
        }
        cache.insert(cube_id.clone(), arc.clone());
        order.push_back((cube_id, est_bytes));
        arc
    }

    pub async fn get_cached_cube(&self, cube_id: &str) -> Option<Arc<CubeData>> {
        self.cube_cache.read().await.get(cube_id).cloned()
    }

    pub async fn inspect_molecule(&self, file_path: &str) -> Result<MoleculeInspection, String> {
        let clean_path = strip_matching_quotes(file_path);
        let clean_path = clean_path.strip_prefix(r"\\?\").unwrap_or(clean_path);
        let path = Path::new(clean_path);
        if !path.exists() {
            return Err(format!("文件不存在: {clean_path}"));
        }

        let file_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(clean_path)
            .to_string();
        let extension = crate::parser::canonical_qc_extension(path);
        let file_size = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
        if file_size == 0 {
            return Err(format!("文件为空 (0 字节)，无法解析: {file_name}"));
        }

        let path_owned = path.to_path_buf();
        let ((mut atoms, mut summary, mut orbitals), format_markers) =
            tokio::task::spawn_blocking(move || {
                let quick = quick_inspect_file(&path_owned);
                let markers = scan_format_markers(&path_owned);
                (quick, markers)
            })
            .await
            .map_err(|e| format!("分子结构解析线程异常: {e}"))?;
        let mut raw_output = String::new();

        let mut multiwfn_err: Option<String> = None;
        let mut orca_conv_err: Option<String> = None;
        let mut converted_from: Option<String> = None;
        let mut effective_path_buf = PathBuf::from(clean_path);
        let mut effective_ext = extension.clone();

        // Strategy 1 & 2: Auto-convert ORCA .gbw (via multi-version orca_2mkl) or ORCA .json
        // (via orca_2json -> orca_2mkl) into an isolated ASCII-safe .molden.input so users
        // don't need manual settings.ini edits and multi-ORCA machines auto-select the right version.
        if extension == "gbw" {
            let cfg_snap = self.config.read().await.clone();
            match convert_orca_gbw_to_molden(
                path,
                &cfg_snap.work_dir_root,
                cfg_snap.multiwfn_path.as_deref(),
            )
            .await
            {
                Ok(molden_path) => {
                    effective_path_buf = molden_path;
                    effective_ext = "molden".to_string();
                    converted_from = Some("ORCA .gbw → .molden.input（orca_2mkl 自动转换）".to_string());
                }
                Err(gbw_e) => {
                    // Fallback: check if a sibling <stem>.json (from orca_2json) sits next to the .gbw
                    let sibling_json = path.with_extension("json");
                    if sibling_json.is_file() && looks_like_orca_json(&sibling_json) {
                        match convert_orca_json_to_molden(
                            &sibling_json,
                            &cfg_snap.work_dir_root,
                            cfg_snap.multiwfn_path.as_deref(),
                        )
                        .await
                        {
                            Ok(molden_path) => {
                                effective_path_buf = molden_path;
                                effective_ext = "molden".to_string();
                                converted_from = Some("ORCA .gbw 同目录 .json → .molden.input（orca_2mkl 自动转换）".to_string());
                            }
                            Err(json_e) => {
                                orca_conv_err = Some(format!("{gbw_e}; 同目录 .json 中转也失败: {json_e}"));
                            }
                        }
                    } else {
                        orca_conv_err = Some(gbw_e);
                    }
                }
            }
        } else if extension == "chk" {
            let cfg_snap = self.config.read().await.clone();
            match convert_gaussian_chk_to_fchk(
                path,
                &cfg_snap.work_dir_root,
                cfg_snap.multiwfn_path.as_deref(),
            )
            .await
            {
                Ok(fchk_path) => {
                    effective_path_buf = fchk_path;
                    effective_ext = "fchk".to_string();
                    converted_from = Some("Gaussian .chk → .fchk（formchk 自动转换）".to_string());
                }
                Err(chk_e) => {
                    orca_conv_err = Some(chk_e);
                }
            }
        } else if extension == "json" && looks_like_orca_json(path) {
            let cfg_snap = self.config.read().await.clone();
            match convert_orca_json_to_molden(
                path,
                &cfg_snap.work_dir_root,
                cfg_snap.multiwfn_path.as_deref(),
            )
            .await
            {
                Ok(molden_path) => {
                    effective_path_buf = molden_path;
                    effective_ext = "molden".to_string();
                    converted_from = Some("ORCA .json → .molden.input（orca_2mkl 自动转换）".to_string());
                }
                Err(json_e) => {
                    return Err(format!(
                        "无法通过本机 orca_2json + orca_2mkl 解析 ORCA 波函数 JSON ({file_name})。请确认本机已安装 ORCA 并将 orca_2json / orca_2mkl 加入 PATH（或在 Multiwfn settings.ini 配置 orca_2mklpath=）。详情: {json_e}"
                    ));
                }
            }
        }

        let effective_path_str = effective_path_buf.to_string_lossy().to_string();

        // For all supported quantum formats, call Multiwfn to enrich orbitals, properties & geometry
        let is_wfn_binary_or_rich = matches!(
            effective_ext.as_str(),
            "fch"
                | "fchk"
                | "wfn"
                | "wfx"
                | "mwfn"
                | "bmwfn"
                | "mokp"
                | "47"
                | "gms"
                | "molden"
                | "gbw"
                | "chk"
                | "pdb"
                | "xyz"
                | "gjf"
                | "com"
                | "out"
                | "log"
                | "cub"
                | "cube"
        );
        // Fast-path for multi-hundred-MB / multi-GB Gaussian .fch/.fchk files (e.g. OPV tetramers):
        // when the native Rust streaming parser already extracted full geometry, energy, and orbitals
        // with 0.00e+00 Ha parity vs Multiwfn, skip blocking synchronous Multiwfn startup on open.
        // Actual analysis endpoints still invoke Multiwfn on demand.
        const LARGE_FCHK_FAST_OPEN_BYTES: u64 = 64 * 1024 * 1024;
        let skip_mwfn_on_large_fchk = matches!(effective_ext.as_str(), "fch" | "fchk")
            && file_size >= LARGE_FCHK_FAST_OPEN_BYTES
            && !atoms.is_empty()
            && !orbitals.is_empty()
            && summary.total_energy_hartree.is_some();
        if is_wfn_binary_or_rich && !skip_mwfn_on_large_fchk {
            match self
                .run_multiwfn(
                    &effective_path_str,
                    &CommandGenerator::wfn_inspect_and_xyz(),
                    &format!("解析波函数: {file_name}"),
                    60,
                )
                .await
            {
                Ok(res) => {
                    raw_output = res.stdout.clone();
                    let parsed_summary = parse_wfn_info(&res.stdout);
                    merge_summary(&mut summary, parsed_summary);

                    let parsed_orbitals = parse_orbitals(&res.stdout);
                    if !parsed_orbitals.is_empty() {
                        orbitals = parsed_orbitals;
                        enrich_homo_lumo(&mut summary, &orbitals);
                    }

                    let xyz_path = Path::new(&res.run_dir).join("wavecraft_geom.xyz");
                    if xyz_path.exists() {
                        if let Ok(xyz_content) = fs::read_to_string(&xyz_path) {
                            let parsed_atoms = parse_xyz_text(&xyz_content);
                            if !parsed_atoms.is_empty() {
                                atoms = parsed_atoms;
                            }
                        }
                    }
                }
                Err(e) => {
                    multiwfn_err = Some(e);
                }
            }
        }

        if summary.formula.is_none() && !atoms.is_empty() {
            summary.formula = Some(compute_formula(&atoms));
        }
        if summary.num_atoms.is_none() && !atoms.is_empty() {
            summary.num_atoms = Some(atoms.len());
        }

        let has_valid_data = !atoms.is_empty()
            || !orbitals.is_empty()
            || summary.num_atoms.unwrap_or(0) > 0
            || summary.num_electrons.is_some()
            || summary.total_energy_hartree.is_some();
        if !has_valid_data {
            if extension == "gbw" {
                let detail = match (orca_conv_err.as_deref(), multiwfn_err.as_deref()) {
                    (Some(a), Some(b)) if !a.is_empty() && !b.is_empty() => format!("{a} | Multiwfn: {b}"),
                    (Some(a), _) if !a.is_empty() => a.to_string(),
                    (_, Some(b)) => b.to_string(),
                    _ => String::new(),
                };
                let sibling_molden = [
                    path.with_extension("molden.input"),
                    path.with_extension("molden"),
                ]
                .into_iter()
                .find(|p| p.is_file());
                let sibling_hint = match sibling_molden {
                    Some(p) => format!(
                        " 检测到同目录已有 {}，可直接加载该文件。",
                        p.file_name().and_then(|s| s.to_str()).unwrap_or(".molden.input")
                    ),
                    None => String::new(),
                };
                let is_version_mismatch = detail.contains("TOrcaInfo")
                    || detail.contains("Data_size")
                    || detail.to_ascii_lowercase().contains("incompatible");
                let extra_guidance = if is_version_mismatch {
                    "检测到 ORCA 跨版本 .gbw 二进制结构不兼容（生成该文件的 ORCA 版本与本机 orca_2mkl 不一致）。建议：① 在原 ORCA 版本中运行 `orca_2mkl <basename> -molden` 生成通用的 .molden.input 再导入；② 或用原版本 `orca_2json` 先转为 .json，再在当前 ORCA 版本转回 .gbw（同时确认 settings.ini 中 orca_2mklpath= 路径正确）。"
                } else {
                    "请确认已在 Multiwfn 安装目录的 settings.ini 中正确配置 orca_2mklpath= 指向与该 .gbw 同版本的 ORCA orca_2mkl 可执行文件；若涉及不同 ORCA 版本间传输，可先用原版本 `orca_2mkl <basename> -molden` 转为 .molden.input，或通过 `orca_2json` 经 .json 格式中转。"
                };
                return Err(format!(
                    "无法通过 Multiwfn 读取 ORCA .gbw 文件 ({file_name})。{extra_guidance}{sibling_hint}{}",
                    if detail.is_empty() { String::new() } else { format!(" 详情: {detail}") }
                ));
            }
            if extension == "chk" {
                let detail = match (orca_conv_err.as_deref(), multiwfn_err.as_deref()) {
                    (Some(a), Some(b)) if !a.is_empty() && !b.is_empty() => format!("{a} | Multiwfn: {b}"),
                    (Some(a), _) if !a.is_empty() => a.to_string(),
                    (_, Some(b)) => b.to_string(),
                    _ => String::new(),
                };
                return Err(format!(
                    "无法通过 Multiwfn 读取 Gaussian .chk 文件 ({file_name})。请确认已在 Multiwfn 安装目录的 settings.ini 中正确配置 formchkpath= 指向 formchk 可执行文件（或将 formchk 加入系统 PATH / GAUSS_EXEDIR），或先用 formchk 转为 .fchk。{}",
                    if detail.is_empty() { String::new() } else { format!(" 详情: {detail}") }
                ));
            }
            return Err(format!(
                "无法解析有效分子结构或波函数数据: {file_name}（文件可能已损坏、为空或不是受支持的量子化学格式）"
            ));
        }

        {
            let mut cfg = self.config.write().await;
            cfg.add_recent_file(clean_path);
            let _ = cfg.save();
        }

        let bonds = compute_bonds(&atoms);
        if summary.homo_lumo_gap_ev.is_none() && !orbitals.is_empty() {
            enrich_homo_lumo(&mut summary, &orbitals);
        }
        let capabilities = build_format_capabilities(
            &extension,
            &effective_ext,
            converted_from,
            &summary,
            &orbitals,
            &atoms,
            &format_markers,
        );

        Ok(MoleculeInspection {
            file_path: effective_path_str,
            file_name,
            extension: extension.clone(),
            file_size,
            atoms,
            bonds,
            summary,
            orbitals,
            raw_output,
            capabilities,
        })
    }

    /// Validate a single interactive/raw Multiwfn command line against control chars and path traversal.
    fn validate_command_line_safe(line: &str, line_num: Option<usize>) -> Result<(), String> {
        let prefix = line_num
            .map(|n| format!("第 {n} 行命令"))
            .unwrap_or_else(|| "输入指令".to_string());
        if line.len() > 512 {
            return Err(format!("{prefix}长度超过 512 字符上限，已拒绝执行。"));
        }
        if line.contains('\0') || line.chars().any(|ch| ch.is_control() && ch != '\t') {
            return Err(format!(
                "{prefix}包含非法控制字符或空字节，已拒绝执行。"
            ));
        }
        let trimmed = line.trim();
        let bytes = trimmed.as_bytes();
        let has_drive_prefix = bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':';
        if trimmed.contains("..")
            || trimmed.contains('/')
            || trimmed.contains('\\')
            || has_drive_prefix
            || trimmed.starts_with('~')
        {
            return Err(format!(
                "安全拦截: {prefix}包含路径分隔符或目录穿越段 (.. / \\ ~ / 盘符)，仅允许在当前隔离工作目录内读写文件名。"
            ));
        }
        Ok(())
    }

    /// Validate raw/custom Multiwfn command sequences before spawning a subprocess.
    pub fn validate_raw_commands(commands: &[String]) -> Result<(), String> {
        if commands.is_empty() || commands.iter().all(|c| c.trim().is_empty()) {
            return Err("命令序列不能为空，请输入至少一条有效的 Multiwfn 菜单指令。".to_string());
        }
        if commands.len() > 200 {
            return Err(format!(
                "命令序列行数 ({}) 超过安全上限（最多 200 行），请精简后重试。",
                commands.len()
            ));
        }
        for (idx, line) in commands.iter().enumerate() {
            Self::validate_command_line_safe(line, Some(idx + 1))?;
        }
        Ok(())
    }

    /// Recursively copy a small directory (e.g. Multiwfn `examples/atmrad` for Hirshfeld-I).
    fn copy_dir_recursive(src: &Path, dst: &Path) -> std::io::Result<()> {
        fs::create_dir_all(dst)?;
        for entry in fs::read_dir(src)? {
            let entry = entry?;
            let ty = entry.file_type()?;
            let to = dst.join(entry.file_name());
            if ty.is_dir() {
                Self::copy_dir_recursive(&entry.path(), &to)?;
            } else if ty.is_file() {
                fs::copy(entry.path(), to)?;
            }
        }
        Ok(())
    }

    /// Prune oldest `run_*` working directories beyond `keep_latest` while protecting
    /// live interactive session directories (`run_int_*`) and cleaning stale converted artifacts.
    fn prune_old_run_dirs(
        work_dir_root: &str,
        keep_latest: usize,
        protected_dirs: &std::collections::HashSet<PathBuf>,
    ) {
        prune_stale_converted_dirs(work_dir_root, 24 * 3600);
        let Ok(entries) = fs::read_dir(work_dir_root) else {
            return;
        };
        let mut runs: Vec<(std::time::SystemTime, PathBuf)> = entries
            .flatten()
            .filter_map(|e| {
                let p = e.path();
                if !p.is_dir() || protected_dirs.contains(&p) {
                    return None;
                }
                let name = p.file_name()?.to_str()?;
                if !name.starts_with("run_") || name.starts_with("run_int_") {
                    return None;
                }
                let mtime = e
                    .metadata()
                    .ok()
                    .and_then(|m| m.modified().ok())
                    .unwrap_or(std::time::UNIX_EPOCH);
                Some((mtime, p))
            })
            .collect();
        if runs.len() <= keep_latest {
            return;
        }
        runs.sort_by_key(|a| std::cmp::Reverse(a.0));
        for (_, old_dir) in runs.into_iter().skip(keep_latest) {
            let _ = fs::remove_dir_all(old_dir);
        }
    }

    /// Run a Multiwfn command sequence.
    ///
    /// `timeout_secs == 0` means unlimited: the process runs to completion (or until the user
    /// cancels it via `/api/tasks/{id}/cancel`), matching native Multiwfn behavior. Any positive
    /// value enforces a wall-clock timeout in seconds.
    pub async fn run_multiwfn(
        &self,
        input_file: &str,
        commands: &[String],
        task_name: &str,
        timeout_secs: u64,
    ) -> Result<CalculationResult, String> {
        self.run_multiwfn_with_settings(
            input_file,
            commands,
            task_name,
            timeout_secs,
            &MultiwfnSettingsOverrides::default(),
        )
        .await
    }

    /// Like [`Self::run_multiwfn`], but applies optional per-run `settings.ini` overrides.
    ///
    /// Used by the ESP-mapped surface path to enable Multiwfn's native `ESPrhoiso` isosurface-shell
    /// acceleration without changing general realspace/quantitative ESP runs.
    pub async fn run_multiwfn_with_settings(
        &self,
        input_file: &str,
        commands: &[String],
        task_name: &str,
        timeout_secs: u64,
        settings_overrides: &MultiwfnSettingsOverrides,
    ) -> Result<CalculationResult, String> {
        self.run_multiwfn_with_settings_and_owner(
            input_file,
            commands,
            task_name,
            timeout_secs,
            settings_overrides,
            None,
        )
        .await
    }

    pub async fn run_multiwfn_with_settings_and_owner(
        &self,
        input_file: &str,
        commands: &[String],
        task_name: &str,
        timeout_secs: u64,
        settings_overrides: &MultiwfnSettingsOverrides,
        owner_job_id: Option<&str>,
    ) -> Result<CalculationResult, String> {
        let clean_input = strip_matching_quotes(input_file);
        let clean_input = clean_input.strip_prefix(r"\\?\").unwrap_or(clean_input);
        let cfg = self.config.read().await.clone();
        let mwfn_path = cfg
            .multiwfn_path
            .as_deref()
            .filter(|p| Path::new(p).exists())
            .ok_or_else(|| {
                "未找到 Multiwfn.exe，请在系统设置中配置正确路径或设置 Multiwfnpath 环境变量"
                    .to_string()
            })?;

        if !Path::new(clean_input).exists() {
            return Err(format!("输入文件不存在: {clean_input}"));
        }

        let task_id = Uuid::new_v4().to_string()[..8].to_string();
        let run_dir = PathBuf::from(&cfg.work_dir_root).join(format!("run_{task_id}"));
        fs::create_dir_all(&run_dir).map_err(|e| format!("无法创建计算工作目录: {e}"))?;
        let protected: std::collections::HashSet<PathBuf> = {
            let mut set: std::collections::HashSet<PathBuf> = self
                .interactive_sessions
                .read()
                .await
                .values()
                .map(|s| PathBuf::from(&s.work_dir))
                .collect();
            for slot in self.active_runs.read().await.values() {
                if let Some(rd) = &slot.run_dir {
                    set.insert(rd.clone());
                }
            }
            set.insert(run_dir.clone());
            set
        };
        Self::prune_old_run_dirs(&cfg.work_dir_root, 50, &protected);

        // Stage non-ASCII / space-containing paths into `run_dir` under pure ASCII short names
        // so Fortran Multiwfn never breaks on Windows UTF-8 Beta / non-GBK characters (e.g. π, α).
        let staged_input = stage_ascii_file_in_rundir(clean_input, &run_dir, "input_0")?;
        let staged_commands = stage_ascii_command_paths(commands, &run_dir);

        // Hirshfeld-I (Menu 7 -> 15) requires `examples/atmrad/` in cwd to avoid calling Gaussian interactively.
        if commands.len() >= 2 && commands[0] == "7" && commands[1] == "15" {
            let mut atmrad_src = cfg
                .examples_dir
                .as_deref()
                .map(|e| PathBuf::from(e).join("atmrad"))
                .filter(|p| p.is_dir());
            if atmrad_src.is_none() {
                if let Some(parent) = Path::new(mwfn_path).parent() {
                    let cand = parent.join("examples").join("atmrad");
                    if cand.is_dir() {
                        atmrad_src = Some(cand);
                    }
                }
            }
            if let Some(src) = atmrad_src {
                let dst = run_dir.join("atmrad");
                if !dst.exists() {
                    let _ = Self::copy_dir_recursive(&src, &dst);
                }
            }
        }

        let started_at = Utc::now().to_rfc3339();
        let task_record = TaskRecord {
            id: task_id.clone(),
            name: task_name.to_string(),
            input_file: clean_input.to_string(),
            commands: commands.to_vec(),
            status: TaskStatus::Running,
            started_at: started_at.clone(),
            completed_at: None,
            duration_ms: None,
            error: None,
            generated_files: Vec::new(),
        };
        {
            let mut list = self.tasks.write().await;
            list.insert(0, task_record);
            if list.len() > 100 {
                list.truncate(100);
            }
        }

        let start = Instant::now();
        let mut disable_cubegen = false;
        let mut low_mem_mode = false;
        let mut retry_reason: Option<&'static str> = None;
        // When cubegen is used, Multiwfn forwards the `nthreads` setting to it. cubegen
        // reserves per-thread memory before computing the ESP at fitting points, so start with
        // a conservative thread budget (4) and drop to 2 on the first cubegen OOM failure.
        let mut cubegen_thread_cap: usize = 4;

        let (stdout, stderr, exit_code, success) = loop {
            let eff_threads = if disable_cubegen && !low_mem_mode {
                cfg.default_threads.clamp(1, 8)
            } else if !disable_cubegen && !low_mem_mode && !settings_overrides.force_internal_esp {
                cfg.default_threads.min(cubegen_thread_cap)
            } else {
                cfg.default_threads
            };
            write_safe_settings_ini(
                mwfn_path,
                &run_dir,
                eff_threads,
                disable_cubegen,
                low_mem_mode,
                settings_overrides,
            );

            let (cancel_tx, mut cancel_rx) = tokio::sync::oneshot::channel::<()>();
            {
                let mut active = self.active_runs.write().await;
                active.insert(
                    task_id.clone(),
                    ActiveTaskSlot {
                        progress: ActiveTaskProgress {
                            task_id: task_id.clone(),
                            name: task_name.to_string(),
                            input_file: clean_input.to_string(),
                            started_at: started_at.clone(),
                            elapsed_ms: start.elapsed().as_millis() as u64,
                            latest_line: if low_mem_mode {
                                "检测到内存受限 (forrtl 41)，已自动切换低内存引擎 (iESPcode=1) 重新计算中...".to_string()
                            } else if disable_cubegen {
                                "检测到外部 cubegen 内存受限，已自动切换 Multiwfn 内置快速 Libreta 引擎重新计算中...".to_string()
                            } else {
                                "正在启动 Multiwfn 引擎并读取波函数...".to_string()
                            },
                            progress_pct: None,
                            low_mem_retry: low_mem_mode || disable_cubegen,
                        },
                        started_instant: start,
                        cancel_tx: Some(cancel_tx),
                        run_dir: Some(run_dir.clone()),
                        owner_job_id: owner_job_id.map(str::to_string),
                    },
                );
            }

            let mut active_guard = ActiveRunGuard::new(Arc::clone(&self.active_runs), task_id.clone());
            if let Some(slot) = self.active_runs.write().await.get_mut(&task_id) {
                slot.run_dir = Some(run_dir.clone());
            }

            let exec_res = self
                .spawn_and_stream_multiwfn(
                    mwfn_path,
                    &staged_input,
                    &run_dir,
                    &staged_commands,
                    &task_id,
                    timeout_secs,
                    &mut cancel_rx,
                )
                .await;

            active_guard.remove_now().await;

            let (out_str, err_str, code, ok) = match exec_res {
                Ok(v) => v,
                Err(err_msg) => {
                    let duration_ms = start.elapsed().as_millis();
                    self.finish_task_failed(&task_id, duration_ms, &err_msg)
                        .await;
                    return Err(err_msg);
                }
            };

            let combined_lower = format!("{out_str}\n{err_str}").to_ascii_lowercase();
            let nouseout_lower = fs::read_to_string(run_dir.join("nouseout"))
                .unwrap_or_default()
                .to_ascii_lowercase();
            let is_cubegen_oom = nouseout_lower.contains("galloc")
                || nouseout_lower.contains("could not allocate memory")
                || combined_lower.contains("galloc: could not allocate memory")
                || (combined_lower.contains("cubegen")
                    && (combined_lower.contains("espresult.cub") || code == 29))
            || nouseout_lower.contains("out-of-memory error in routine")
            || nouseout_lower.contains("use %mem");
            let is_libreta_oom = code == 41
                || combined_lower.contains("forrtl: severe (41)")
                || combined_lower.contains("insufficient virtual memory");

            if is_cubegen_oom && !disable_cubegen {
                if cubegen_thread_cap > 2 {
                    // cubegen ran out of memory with the initial thread budget; retry once
                    // with a smaller thread budget (2) while keeping the external cubegen.
                    cubegen_thread_cap = 2;
                    if let Ok(entries) = fs::read_dir(&run_dir) {
                        for entry in entries.flatten() {
                            let fname = entry.file_name();
                            if !is_internal_rundir_file(&fname.to_string_lossy()) {
                                let _ = fs::remove_file(entry.path());
                            }
                        }
                    }
                    continue;
                }
                disable_cubegen = true;
                retry_reason = Some("cubegen");
                if let Ok(entries) = fs::read_dir(&run_dir) {
                    for entry in entries.flatten() {
                        let fname = entry.file_name();
                        if !is_internal_rundir_file(&fname.to_string_lossy()) {
                            let _ = fs::remove_file(entry.path());
                        }
                    }
                }
                continue;
            }
            if is_libreta_oom && !low_mem_mode {
                disable_cubegen = true;
                low_mem_mode = true;
                retry_reason = Some("libreta_oom");
                if let Ok(entries) = fs::read_dir(&run_dir) {
                    for entry in entries.flatten() {
                        let fname = entry.file_name();
                        if !is_internal_rundir_file(&fname.to_string_lossy()) {
                            let _ = fs::remove_file(entry.path());
                        }
                    }
                }
                continue;
            }

            let final_stdout = if ok {
                match retry_reason {
                    Some("libreta_oom") => format!(
                        "[WaveCraft 自动容错] 检测到 LIBRETA 虚拟内存不足 (forrtl 41)，已自动切换低内存 ESP 引擎 (cubegenpath=none, iESPcode=1, ompstacksize=64MB) 并计算成功。\n{out_str}"
                    ),
                    Some("cubegen") => format!(
                        "[WaveCraft 自动容错] 检测到外部 cubegen 空间分配受限，已自动切换 Multiwfn 内置快速 Libreta ESP 引擎 (cubegenpath=none, iESPcode=2) 并计算成功。\n{out_str}"
                    ),
                    _ => out_str,
                }
            } else {
                out_str
            };
            break (final_stdout, err_str, code, ok);
        };

        let duration_ms = start.elapsed().as_millis();

        let mut generated_files = Vec::new();
        let mut cube_path: Option<String> = None;
        let mut color_cube_path: Option<String> = None;
        if let Ok(entries) = fs::read_dir(&run_dir) {
            let mut cube_candidates: Vec<String> = Vec::new();
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_file() {
                    let fname = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
                    if is_internal_rundir_file(fname) {
                        continue;
                    }
                    let s = p.to_string_lossy().to_string();
                    let lower = s.to_lowercase();
                    if lower.ends_with(".cub") || lower.ends_with(".cube") {
                        if lower.contains("sl2r") || lower.contains("func1") || lower.contains("totesp") {
                            color_cube_path = Some(s.clone());
                        }
                        cube_candidates.push(s.clone());
                    }
                    generated_files.push(s);
                }
            }
            if !cube_candidates.is_empty() {
                let priority = |p: &str| -> u8 {
                    let name = Path::new(p)
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or("")
                        .to_lowercase();
                    if name.contains("dg_inter") {
                        0
                    } else if name.contains("func2") || name.contains("rdg") || name.contains("density") {
                        1
                    } else if name == "dg.cub" {
                        2
                    } else if name.contains("sl2r") || name.contains("func1") || name.contains("totesp") {
                        9
                    } else {
                        3
                    }
                };
                cube_candidates.sort_by_key(|p| priority(p));
                cube_path = cube_candidates.into_iter().next();
            }
        }

        let combined_lower = format!("{stdout}\n{stderr}").to_ascii_lowercase();
        let has_forrtl_syntax = combined_lower.contains("forrtl: severe (59)")
            || combined_lower.contains("list-directed i/o syntax error");
        let has_forrtl_eof = combined_lower.contains("forrtl: severe (24)")
            || combined_lower.contains("end-of-file during read");
        let has_forrtl_oom = exit_code == 41
            || combined_lower.contains("forrtl: severe (41)")
            || combined_lower.contains("insufficient virtual memory");
        let has_unrecognized_cmd = combined_lower.contains("unable to recognize the command")
            || combined_lower.contains("error: invalid input");
        let has_mkl_error = combined_lower.contains("intel mkl error:");

        if !success
            || has_unrecognized_cmd
            || has_mkl_error
            || (generated_files.is_empty() && (has_forrtl_syntax || has_forrtl_eof))
        {
            let code = exit_code;
            // Multiwfn exits with code 24 (forrtl end-of-file) after cleanly exporting
            // real output files (output.txt / .cub, excluding settings.ini) in IGM/IGMH workflows.
            if !(code == 24
                && !generated_files.is_empty()
                && !has_forrtl_syntax
                && !has_unrecognized_cmd
                && !has_mkl_error)
            {
                let tail: String = stdout
                    .lines()
                    .rev()
                    .take(15)
                    .collect::<Vec<_>>()
                    .into_iter()
                    .rev()
                    .collect::<Vec<_>>()
                    .join("\n");
                let err_msg = if has_forrtl_oom {
                    format!("系统可用虚拟内存不足 (forrtl 41)：WaveCraft 已自动尝试切换低内存引擎 (iESPcode=1) 仍内存不足，请关闭部分高内存程序或将并行线程数调低至 2 后重试。\n{stderr}\n{tail}")
                } else if has_mkl_error {
                    format!("Multiwfn 底层数值库报错 (Intel MKL ERROR)：当前输入文件可能缺少波函数系数（如直接使用了 .log/.out/.xyz/.pdb）或与该分析模式不兼容。请改用 .fchk/.fch/.wfn/.wfx/.molden.input 波函数文件重试。\n{stderr}\n{tail}")
                } else if has_unrecognized_cmd {
                    format!("Multiwfn 无法识别输入命令（Error: Unable to recognize the command），请检查菜单编号或命令拼写。\n{tail}")
                } else if has_forrtl_syntax {
                    format!("Multiwfn 输入格式错误 (forrtl 59)：命令参数类型与当前菜单要求不匹配，请检查指令行内容。\n{stderr}\n{tail}")
                } else if has_forrtl_eof || code == 24 {
                    format!("Multiwfn 提前遇到输入结束 (forrtl 24)：命令序列不完整、菜单号错误或缺少退出指令 q。\n{stderr}\n{tail}")
                } else {
                    format!("Multiwfn 非零退出码 ({code}): {stderr}\n{tail}")
                };
                self.finish_task_failed(&task_id, duration_ms, &err_msg)
                    .await;
                return Err(err_msg);
            }
        }

        let mut cube_id: Option<String> = None;
        if let Some(ref cpath) = cube_path {
            let p_owned = cpath.clone();
            if let Ok(Ok(cube)) = tokio::task::spawn_blocking(move || CubeData::from_file(&p_owned)).await {
                let cid = format!("cube_{task_id}");
                self.cache_cube(cid.clone(), cube).await;
                cube_id = Some(cid);
            }
        }

        let mut color_cube_id: Option<String> = None;
        if let Some(ref ccpath) = color_cube_path {
            let p_owned = ccpath.clone();
            if let Ok(Ok(ccube)) = tokio::task::spawn_blocking(move || CubeData::from_file(&p_owned)).await {
                let ccid = format!("color_{task_id}");
                self.cache_cube(ccid.clone(), ccube).await;
                color_cube_id = Some(ccid);
            }
        }

        self.finish_task_ok(&task_id, duration_ms, generated_files.clone())
            .await;

        Ok(CalculationResult {
            task_id,
            duration_ms,
            stdout,
            stderr,
            run_dir: run_dir.to_string_lossy().to_string(),
            generated_files,
            cube_id,
            cube_path,
            color_cube_id,
            color_cube_path,
        })
    }

    /// Kill a Multiwfn child process together with any subprocesses it spawned (e.g. Gaussian
    /// `cubegen` during ESP/RESP evaluation). On Windows `Child::kill` only terminates the direct
    /// child, which would otherwise leave `cubegen` running after a manual cancel or timeout.
    async fn terminate_child_tree(child: &mut tokio::process::Child) {
        #[cfg(windows)]
        if let Some(pid) = child.id() {
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            let mut tk = Command::new("taskkill");
            tk.args(["/F", "/T", "/PID", &pid.to_string()])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .creation_flags(CREATE_NO_WINDOW);
            let _ = tk.status().await;
        }
        #[cfg(unix)]
        if let Some(pid) = child.id() {
            let mut kl = Command::new("kill");
            kl.args(["-9", &format!("-{pid}")])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            let _ = kl.status().await;
        }
        let _ = child.kill().await;
    }

    #[allow(clippy::too_many_arguments)]
    async fn spawn_and_stream_multiwfn(
        &self,
        mwfn_path: &str,
        clean_input: &str,
        run_dir: &Path,
        commands: &[String],
        task_id: &str,
        timeout_secs: u64,
        cancel_rx: &mut tokio::sync::oneshot::Receiver<()>,
    ) -> Result<(String, String, i32, bool), String> {
        use tokio::io::AsyncReadExt;

        let mut cmd = Command::new(mwfn_path);
        cmd.arg(clean_input)
            .current_dir(run_dir)
            .kill_on_drop(true)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        if let Some(mwfn_parent) = Path::new(mwfn_path).parent() {
            cmd.env("Multiwfnpath", mwfn_parent);
        }

        #[cfg(windows)]
        {
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        #[cfg(unix)]
        {
            cmd.process_group(0);
        }

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("启动 Multiwfn 进程失败: {e}"))?;
        let mut proc_guard = ProcessTreeGuard::attach(child.id());

        let joined = format!("{}\n", commands.join("\n"));
        #[cfg(windows)]
        let stdin_bytes: Vec<u8> = {
            let (encoded, _, _) = GBK.encode(&joined);
            encoded.into_owned()
        };
        #[cfg(not(windows))]
        let stdin_bytes: Vec<u8> = joined.into_bytes();

        if let Some(mut stdin) = child.stdin.take() {
            let _ = stdin.write_all(&stdin_bytes).await;
            let _ = stdin.flush().await;
            drop(stdin);
        }

        let mut child_stdout = child
            .stdout
            .take()
            .ok_or_else(|| "无法接管 Multiwfn stdout".to_string())?;
        let mut child_stderr = child.stderr.take();

        const HEAD_CAP: usize = 512 * 1024;
        const TAIL_CAP: usize = 3_500 * 1024;
        let mut stdout_buf = HeadTailBuffer::new(HEAD_CAP, TAIL_CAP);
        let stderr_arc = Arc::new(tokio::sync::Mutex::new(HeadTailBuffer::new(
            128 * 1024,
            512 * 1024,
        )));
        let stderr_clone = stderr_arc.clone();
        let stderr_task = tokio::spawn(async move {
            if let Some(mut se) = child_stderr.take() {
                let mut tmp = [0u8; 2048];
                while let Ok(n) = se.read(&mut tmp).await {
                    if n == 0 {
                        break;
                    }
                    let mut g = stderr_clone.lock().await;
                    g.push_slice(&tmp[..n]);
                }
            }
        });

        // `timeout_secs == 0` = unlimited (native Multiwfn style), only manual cancellation stops it.
        let deadline = (timeout_secs > 0)
            .then(|| tokio::time::Instant::now() + Duration::from_secs(timeout_secs));
        let mut chunk = [0u8; 4096];
        let mut timed_out = false;
        let mut cancelled = false;

        loop {
            let read_res: std::io::Result<usize> = if let Some(dl) = deadline {
                let rem = dl.saturating_duration_since(tokio::time::Instant::now());
                if rem.is_zero() {
                    timed_out = true;
                    break;
                }
                tokio::select! {
                    _ = &mut *cancel_rx => {
                        cancelled = true;
                        break;
                    }
                    res = tokio::time::timeout(rem, child_stdout.read(&mut chunk)) => match res {
                        Ok(v) => v,
                        Err(_) => {
                            timed_out = true;
                            break;
                        }
                    }
                }
            } else {
                tokio::select! {
                    _ = &mut *cancel_rx => {
                        cancelled = true;
                        break;
                    }
                    res = child_stdout.read(&mut chunk) => res,
                }
            };

            match read_res {
                Ok(0) => break,
                Ok(n) => {
                    stdout_buf.push_slice(&chunk[..n]);
                    let decoded_chunk = decode_process_bytes(&chunk[..n]);
                    if let Some(last_meaningful) = decoded_chunk
                        .split(['\r', '\n'])
                        .map(str::trim)
                        .rfind(|s| !s.is_empty() && s.len() > 2)
                    {
                        let pct = extract_progress_pct(last_meaningful);
                        let mut active = self.active_runs.write().await;
                        if let Some(slot) = active.get_mut(task_id) {
                            slot.progress.latest_line = last_meaningful.chars().take(160).collect();
                            if pct.is_some() {
                                slot.progress.progress_pct = pct;
                            }
                        }
                    }
                }
                Err(_) => break,
            }
        }

        if cancelled {
            proc_guard.kill_now();
            Self::terminate_child_tree(&mut child).await;
            let _ = child.wait().await;
            return Err("用户已手动中止当前 Multiwfn 计算任务。".to_string());
        }
        if timed_out {
            proc_guard.kill_now();
            Self::terminate_child_tree(&mut child).await;
            let _ = child.wait().await;
            return Err(format!("Multiwfn 计算超时（超过 {timeout_secs} 秒），可减小网格精度或点击取消重跑。"));
        }

        let status = tokio::time::timeout(Duration::from_secs(15), child.wait())
            .await
            .map_err(|_| "等待 Multiwfn 退出超时".to_string())?
            .map_err(|e| format!("等待 Multiwfn 进程失败: {e}"))?;
        proc_guard.disarm();
        let _ = tokio::time::timeout(Duration::from_secs(3), stderr_task).await;

        let stdout_truncated = stdout_buf.is_truncated();
        let mut stdout = decode_process_bytes(&stdout_buf.into_bytes());
        if stdout_truncated {
            stdout.push_str("\n\n...[WaveCraft: 标准输出超过 4 MB 上限，已自动保留首部与尾部关键结果]...");
        }
        let stderr_bytes = std::mem::replace(
            &mut *stderr_arc.lock().await,
            HeadTailBuffer::new(0, 0),
        )
        .into_bytes();
        let stderr = decode_process_bytes(&stderr_bytes);
        Ok((stdout, stderr, status.code().unwrap_or(-1), status.success()))
    }

    async fn finish_task_ok(&self, task_id: &str, duration_ms: u128, files: Vec<String>) {
        let mut list = self.tasks.write().await;
        if let Some(t) = list.iter_mut().find(|x| x.id == task_id) {
            t.status = TaskStatus::Completed;
            t.completed_at = Some(Utc::now().to_rfc3339());
            t.duration_ms = Some(duration_ms);
            t.generated_files = files;
        }
    }

    async fn finish_task_failed(&self, task_id: &str, duration_ms: u128, err: &str) {
        let mut list = self.tasks.write().await;
        if let Some(t) = list.iter_mut().find(|x| x.id == task_id) {
            t.status = TaskStatus::Failed;
            t.completed_at = Some(Utc::now().to_rfc3339());
            t.duration_ms = Some(duration_ms);
            t.error = Some(err.to_string());
        }
    }
    /// Prompt-Aware interactive state-machine runner for Multiwfn menus that may vary across
    /// Multiwfn 3.8(dev) release dates (e.g. Menu 20 optional `which kind of sign(lambda2)rho?`).
    /// Reads stdout incrementally and only sends each command when its expected prompt appears,
    /// cleanly skipping `optional: true` steps if the next step's prompt appears first.
    ///
    /// `total_timeout_secs == 0` disables the overall wall-clock deadline while preserving
    /// each step's own prompt timeout. Positive values cap the whole interaction.
    pub async fn run_multiwfn_interactive(
        &self,
        input_file: &str,
        steps: &[PromptStep],
        task_name: &str,
        total_timeout_secs: u64,
    ) -> Result<CalculationResult, String> {
        use tokio::io::AsyncReadExt;

        let clean_input = strip_matching_quotes(input_file);
        let clean_input = clean_input.strip_prefix(r"\\?\").unwrap_or(clean_input);
        let cfg = self.config.read().await.clone();
        let mwfn_path = cfg
            .multiwfn_path
            .as_deref()
            .filter(|p| Path::new(p).exists())
            .ok_or_else(|| {
                "未找到 Multiwfn.exe，请在系统设置中配置正确路径或设置 Multiwfnpath 环境变量"
                    .to_string()
            })?;

        let task_id = Uuid::new_v4().simple().to_string()[..8].to_string();
        let run_dir = PathBuf::from(&cfg.work_dir_root).join(format!("run_{task_id}"));
        fs::create_dir_all(&run_dir).map_err(|e| format!("无法创建任务工作目录: {e}"))?;

        let mut ini_content = String::new();
        if let Some(mwfn_dir) = Path::new(mwfn_path).parent() {
            let orig_ini = mwfn_dir.join("settings.ini");
            if orig_ini.is_file() {
                if let Ok(orig) = fs::read_to_string(&orig_ini) {
                    ini_content = orig;
                }
            }
        }
        if !ini_content.is_empty() {
            ini_content.push('\n');
        }
        ini_content.push_str(&format!(
            "isilent= 1\nnthreads= {}\niloadasxyz= 0\n",
            cfg.default_threads.clamp(1, 32)
        ));
        let _ = fs::write(run_dir.join("settings.ini"), ini_content);

        let staged_input = stage_ascii_file_in_rundir(clean_input, &run_dir, "input_0")?;
        let started = Instant::now();
        let mut cmd = Command::new(mwfn_path);
        cmd.arg(&staged_input)
            .current_dir(&run_dir)
            .kill_on_drop(true)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .env("KMP_STACKSIZE", "200000000")
            .env("OMP_NUM_THREADS", cfg.default_threads.clamp(1, 32).to_string());

        #[cfg(windows)]
        {
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        #[cfg(unix)]
        {
            cmd.process_group(0);
        }

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("启动 Multiwfn 交互进程失败: {e}"))?;
        let mut _proc_guard = ProcessTreeGuard::attach(child.id());
        let mut stdin = child
            .stdin
            .take()
            .ok_or_else(|| "无法接管 Multiwfn stdin".to_string())?;
        let mut stdout = child
            .stdout
            .take()
            .ok_or_else(|| "无法接管 Multiwfn stdout".to_string())?;
        // Drain stderr concurrently to prevent >64 KB pipe deadlock during interactive runs.
        if let Some(mut se) = child.stderr.take() {
            tokio::spawn(async move {
                let mut sink = [0u8; 2048];
                while let Ok(n) = se.read(&mut sink).await {
                    if n == 0 {
                        break;
                    }
                }
            });
        }

        let mut all_bytes: Vec<u8> = Vec::with_capacity(16384);
        let mut scan_offset: usize = 0;
        let mut step_idx: usize = 0;
        let mut buf = [0u8; 4096];

        let deadline = (total_timeout_secs > 0)
            .then(|| tokio::time::Instant::now() + Duration::from_secs(total_timeout_secs));

        while step_idx < steps.len() {
            let step = &steps[step_idx];
            let prompt_deadline =
                tokio::time::Instant::now() + Duration::from_secs(step.timeout_secs.max(5));
            let step_deadline = match deadline {
                Some(dl) => std::cmp::min(dl, prompt_deadline),
                None => prompt_deadline,
            };

            let matched_idx: Option<usize> = loop {
                let tail = decode_process_bytes(&all_bytes[scan_offset..]);
                let tail_lower = tail.to_ascii_lowercase();

                if step.expect_any.is_empty()
                    || step
                        .expect_any
                        .iter()
                        .any(|pat| tail_lower.contains(&pat.to_ascii_lowercase()))
                {
                    break Some(step_idx);
                }

                // If current step is optional, check whether a subsequent step's prompt already arrived!
                if step.optional {
                    let mut skipped_to = None;
                    for (next_i, next_step) in steps.iter().enumerate().skip(step_idx + 1) {
                        if next_step
                            .expect_any
                            .iter()
                            .any(|pat| tail_lower.contains(&pat.to_ascii_lowercase()))
                        {
                            skipped_to = Some(next_i);
                            break;
                        }
                        if !next_step.optional {
                            break;
                        }
                    }
                    if let Some(target_i) = skipped_to {
                        break Some(target_i);
                    }
                }

                let now = tokio::time::Instant::now();
                if now >= step_deadline {
                    break None;
                }
                match tokio::time::timeout(step_deadline - now, stdout.read(&mut buf)).await {
                    Ok(Ok(0)) => break None, // EOF
                    Ok(Ok(n)) => all_bytes.extend_from_slice(&buf[..n]),
                    Ok(Err(_)) | Err(_) => break None,
                }
            };

            match matched_idx {
                Some(idx) => {
                    let line = format!("{}\n", steps[idx].send);
                    stdin
                        .write_all(line.as_bytes())
                        .await
                        .map_err(|e| format!("向 Multiwfn 交互写入指令失败: {e}"))?;
                    let _ = stdin.flush().await;
                    scan_offset = all_bytes.len();
                    step_idx = idx + 1;
                }
                None => {
                    if step.optional {
                        step_idx += 1;
                        continue;
                    }
                    Self::terminate_child_tree(&mut child).await;
                    let _ = child.wait().await;
                    let recent_txt = decode_process_bytes(&all_bytes[all_bytes.len().saturating_sub(600)..]);
                    return Err(format!(
                        "Multiwfn 交互状态机在步骤 #{} ({task_name}) 未匹配到预期提示 {:?}（可能是新版 Multiwfn 菜单变更）。最后输出: {}",
                        step_idx + 1,
                        step.expect_any,
                        recent_txt.trim()
                    ));
                }
            }
        }

        // Send graceful exit and drain remaining stdout
        let _ = stdin.write_all(b"q\n").await;
        let _ = stdin.shutdown().await;
        drop(stdin);

        let drain_cap = match deadline {
            Some(dl) => dl
                .saturating_duration_since(tokio::time::Instant::now())
                .max(Duration::from_secs(5)),
            None => Duration::from_secs(30),
        };
        let _ = tokio::time::timeout(drain_cap, async {
            while let Ok(n) = stdout.read(&mut buf).await {
                if n == 0 {
                    break;
                }
                all_bytes.extend_from_slice(&buf[..n]);
            }
        })
        .await;

        let exit_status = tokio::time::timeout(Duration::from_secs(10), child.wait())
            .await
            .ok()
            .and_then(|r| r.ok());
        // R2-P0-04: Process has been reaped; disarm guard so Drop never signals a recycled PGID.
        if exit_status.is_some() {
            _proc_guard.disarm();
        }
        let _ = exit_status;
        let stdout_text = decode_process_bytes(&all_bytes);

        let mut generated_files = Vec::new();
        if let Ok(entries) = fs::read_dir(&run_dir) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_file() {
                    let name = p.file_name().and_then(|s| s.to_str()).unwrap_or("");
                    if !is_internal_rundir_file(name) {
                        generated_files.push(p.to_string_lossy().to_string());
                    }
                }
            }
        }

        Ok(CalculationResult {
            task_id,
            run_dir: run_dir.to_string_lossy().to_string(),
            stdout: stdout_text,
            stderr: String::new(),
            duration_ms: started.elapsed().as_millis(),
            generated_files,
            cube_id: None,
            cube_path: None,
            color_cube_id: None,
            color_cube_path: None,
        })
    }

    /// Built-in Multiwfn Contract Self-Test (Contract Smoke):
    /// Verifies that the installed Multiwfn binary still matches WaveCraft's menu sequences & parsers
    /// across 8 core scientific modules in ~10-20s.
    pub async fn run_contract_self_test(&self, custom_sample: Option<&str>) -> SelfTestReport {
        use crate::parser::{
            build_dos_curve, parse_aromaticity, parse_bond_orders, parse_charges,
            parse_critical_points, parse_mpp_planarity, parse_nci_points_packed,
        };

        let t_total = Instant::now();
        let version_info = self.probe_multiwfn_version().await;
        let cfg = self.config.read().await.clone();

        // Pick built-in benzene.fch or CH3Cl.fchk unless custom sample provided
        let sample_path = if let Some(s) = custom_sample.filter(|x| Path::new(x).is_file()) {
            s.to_string()
        } else if let Some(ref ex) = cfg.examples_dir {
            let ex_p = Path::new(ex);
            let candidates = [ex_p.join("benzene.fch"), ex_p.join("CH3Cl.fchk")];
            candidates
                .into_iter()
                .find(|p| p.is_file())
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or_default()
        } else {
            String::new()
        };

        let mut checks: Vec<SelfTestCheck> = Vec::new();
        if sample_path.is_empty() {
            checks.push(SelfTestCheck {
                id: "sample_discovery".to_string(),
                name: "内置示例波函数探测".to_string(),
                passed: false,
                duration_ms: 0,
                detail: "未找到 benzene.fch 或 CH3Cl.fchk，请在设置中配置 Multiwfn examples 目录或指定测试文件".to_string(),
            });
            return SelfTestReport {
                ok: false,
                multiwfn_version: version_info,
                sample_file: sample_path,
                passed: 0,
                total: 1,
                duration_ms: t_total.elapsed().as_millis() as u64,
                checks,
            };
        }

        // 1. Inspect wavefunction
        let t0 = Instant::now();
        let mut insp_orbitals = Vec::new();
        match self.inspect_molecule(&sample_path).await {
            Ok(insp) => {
                let ok = !insp.atoms.is_empty() && !insp.orbitals.is_empty();
                let atom_count = insp.atoms.len();
                let orb_count = insp.orbitals.len();
                insp_orbitals = insp.orbitals;
                checks.push(SelfTestCheck {
                    id: "inspect".to_string(),
                    name: "波函数加载与前线轨道解析".to_string(),
                    passed: ok,
                    duration_ms: t0.elapsed().as_millis() as u64,
                    detail: format!("atoms={atom_count} orbitals={orb_count}"),
                });
            }
            Err(e) => checks.push(SelfTestCheck {
                id: "inspect".to_string(),
                name: "波函数加载与前线轨道解析".to_string(),
                passed: false,
                duration_ms: t0.elapsed().as_millis() as u64,
                detail: e,
            }),
        }

        // 2. Menu 7: Hirshfeld charges
        let t0 = Instant::now();
        if let Ok(cmds) = CommandGenerator::charge_commands("Hirshfeld") {
            match self.run_multiwfn(&sample_path, &cmds, "自检: Hirshfeld 电荷", 60).await {
                Ok(res) => {
                    let chg = parse_charges(&res.stdout);
                    checks.push(SelfTestCheck {
                        id: "charges_hirshfeld".to_string(),
                        name: "Menu 7 · Hirshfeld 原子电荷".to_string(),
                        passed: !chg.is_empty(),
                        duration_ms: t0.elapsed().as_millis() as u64,
                        detail: format!("parsed_atoms={}", chg.len()),
                    });
                }
                Err(e) => checks.push(SelfTestCheck {
                    id: "charges_hirshfeld".to_string(),
                    name: "Menu 7 · Hirshfeld 原子电荷".to_string(),
                    passed: false,
                    duration_ms: t0.elapsed().as_millis() as u64,
                    detail: e,
                }),
            }
        }

        // 3. Menu 9: Mayer bond orders
        let t0 = Instant::now();
        if let Ok(cmds) = CommandGenerator::bond_order_commands("Mayer") {
            match self.run_multiwfn(&sample_path, &cmds, "自检: Mayer 键级", 60).await {
                Ok(res) => {
                    let bos = parse_bond_orders(&res.stdout);
                    checks.push(SelfTestCheck {
                        id: "bonds_mayer".to_string(),
                        name: "Menu 9 · Mayer 键级".to_string(),
                        passed: !bos.is_empty(),
                        duration_ms: t0.elapsed().as_millis() as u64,
                        detail: format!("parsed_bonds={}", bos.len()),
                    });
                }
                Err(e) => checks.push(SelfTestCheck {
                    id: "bonds_mayer".to_string(),
                    name: "Menu 9 · Mayer 键级".to_string(),
                    passed: false,
                    duration_ms: t0.elapsed().as_millis() as u64,
                    detail: e,
                }),
            }
        }

        // 4. Menu 5: Orbital Cube + Marching Cubes
        let t0 = Instant::now();
        let orb_cmds = CommandGenerator::orbital_cube_commands(1, "Coarse");
        match self.run_multiwfn(&sample_path, &orb_cmds, "自检: MO Cube", 60).await {
            Ok(res) => {
                let mut tris = 0usize;
                if let Some(ref cid) = res.cube_id {
                    if let Some(cube) = self.get_cached_cube(cid).await {
                        let iso = cube.extract_dual_isosurface(0.05);
                        tris = iso.positive.triangle_count
                            + iso.negative.as_ref().map(|m| m.triangle_count).unwrap_or(0);
                    }
                }
                checks.push(SelfTestCheck {
                    id: "cube_mo".to_string(),
                    name: "Menu 5 · MO Cube 导出与 Marching Cubes".to_string(),
                    passed: res.cube_id.is_some() && tris > 0,
                    duration_ms: t0.elapsed().as_millis() as u64,
                    detail: format!("cube_id={:?} triangles={tris}", res.cube_id),
                });
            }
            Err(e) => checks.push(SelfTestCheck {
                id: "cube_mo".to_string(),
                name: "Menu 5 · MO Cube 导出与 Marching Cubes".to_string(),
                passed: false,
                duration_ms: t0.elapsed().as_millis() as u64,
                detail: e,
            }),
        }

        // 5. Menu 2: QTAIM topology CPprop.txt
        let t0 = Instant::now();
        let aim_cmds = CommandGenerator::aim_topology_commands();
        match self.run_multiwfn(&sample_path, &aim_cmds, "自检: QTAIM 临界点", 60).await {
            Ok(res) => {
                let mut cps_opt = None;
                let mut cpprop_opt = None;
                for gf in &res.generated_files {
                    let lower = gf.to_ascii_lowercase();
                    if lower.ends_with("cps.txt") {
                        cps_opt = fs::read_to_string(gf).ok();
                    } else if lower.ends_with("cpprop.txt") {
                        cpprop_opt = fs::read_to_string(gf).ok();
                    }
                }
                let cps =
                    parse_critical_points(&res.stdout, cps_opt.as_deref(), cpprop_opt.as_deref());
                let has_rho = cps.iter().any(|c| c.rho.is_some());
                checks.push(SelfTestCheck {
                    id: "qtaim_aim".to_string(),
                    name: "Menu 2 · QTAIM 临界点与 CPprop.txt".to_string(),
                    passed: !cps.is_empty() && has_rho,
                    duration_ms: t0.elapsed().as_millis() as u64,
                    detail: format!("critical_points={} has_rho={has_rho}", cps.len()),
                });
            }
            Err(e) => checks.push(SelfTestCheck {
                id: "qtaim_aim".to_string(),
                name: "Menu 2 · QTAIM 临界点与 CPprop.txt".to_string(),
                passed: false,
                duration_ms: t0.elapsed().as_millis() as u64,
                detail: e,
            }),
        }

        // 6. Menu 200/21: MPP Planarity
        let t0 = Instant::now();
        let mpp_cmds = CommandGenerator::mpp_planarity_commands(true);
        match self.run_multiwfn(&sample_path, &mpp_cmds, "自检: MPP 平面性", 60).await {
            Ok(res) => {
                let mpp = parse_mpp_planarity(&res.stdout);
                checks.push(SelfTestCheck {
                    id: "planarity_mpp".to_string(),
                    name: "Menu 200/21 · MPP/SDP 平面性".to_string(),
                    passed: mpp.mpp_angstrom.is_some(),
                    duration_ms: t0.elapsed().as_millis() as u64,
                    detail: format!("mpp={:?} sdp={:?}", mpp.mpp_angstrom, mpp.sdp_angstrom),
                });
            }
            Err(e) => checks.push(SelfTestCheck {
                id: "planarity_mpp".to_string(),
                name: "Menu 200/21 · MPP/SDP 平面性".to_string(),
                passed: false,
                duration_ms: t0.elapsed().as_millis() as u64,
                detail: e,
            }),
        }

        // 7. TDOS curve built from inspected orbitals
        let t0 = Instant::now();
        let dos = build_dos_curve(&insp_orbitals, 0.6, "Gaussian", 200);
        checks.push(SelfTestCheck {
            id: "tdos".to_string(),
            name: "TDOS 态密度曲线构建".to_string(),
            passed: !dos.points.is_empty(),
            duration_ms: t0.elapsed().as_millis() as u64,
            detail: format!("points={} gap_ev={:?}", dos.points.len(), dos.gap_ev),
        });

        // 8. Menu 20 (Prompt-Aware Interactive): NCI / RDG scatter
        let t0 = Instant::now();
        let nci_steps = vec![
            PromptStep {
                expect_any: vec!["main function menu".into(), "please select".into()],
                send: "20".into(),
                optional: false,
                timeout_secs: 15,
            },
            PromptStep {
                expect_any: vec!["visual study of weak interaction".into(), "nci".into()],
                send: "1".into(),
                optional: false,
                timeout_secs: 15,
            },
            PromptStep {
                expect_any: vec!["grid".into(), "spacing".into(), "quality".into()],
                send: "1".into(),
                optional: false,
                timeout_secs: 15,
            },
            PromptStep {
                expect_any: vec!["output".into(), "scatter".into(), "0 return".into()],
                send: "2".into(),
                optional: false,
                timeout_secs: 45,
            },
            PromptStep {
                expect_any: vec!["0 return".into(), "output".into()],
                send: "0".into(),
                optional: true,
                timeout_secs: 15,
            },
        ];
        match self
            .run_multiwfn_interactive(&sample_path, &nci_steps, "自检: Menu 20 交互式 NCI", 90)
            .await
        {
            Ok(res) => {
                let out_txt = Path::new(&res.run_dir).join("output.txt");
                let packed_cnt = if out_txt.is_file() {
                    fs::read_to_string(&out_txt)
                        .map(|t| parse_nci_points_packed(&t, 1000, 10000).packed_xy.len() / 2)
                        .unwrap_or(0)
                } else {
                    0
                };
                checks.push(SelfTestCheck {
                    id: "weak_nci_interactive".to_string(),
                    name: "Menu 20 · Prompt-Aware 交互式 NCI/RDG".to_string(),
                    passed: packed_cnt > 100,
                    duration_ms: t0.elapsed().as_millis() as u64,
                    detail: format!("packed_points={packed_cnt}"),
                });
            }
            Err(e) => checks.push(SelfTestCheck {
                id: "weak_nci_interactive".to_string(),
                name: "Menu 20 · Prompt-Aware 交互式 NCI/RDG".to_string(),
                passed: false,
                duration_ms: t0.elapsed().as_millis() as u64,
                detail: e,
            }),
        }

        // Optional 9. Aromaticity HOMA (if benzene.fch)
        if sample_path.to_ascii_lowercase().contains("benzene") {
            let t0 = Instant::now();
            if let Ok(cmds) = CommandGenerator::aromaticity_commands("HOMA", "1,2,3,4,5,6") {
                match self.run_multiwfn(&sample_path, &cmds, "自检: 苯环 HOMA", 60).await {
                    Ok(res) => {
                        let arom = parse_aromaticity(&res.stdout);
                        let ok = arom.homa.is_some_and(|v| (v - 0.987).abs() < 0.05);
                        checks.push(SelfTestCheck {
                            id: "aromaticity_homa".to_string(),
                            name: "Menu 25 · 芳香性 HOMA (苯环)".to_string(),
                            passed: ok,
                            duration_ms: t0.elapsed().as_millis() as u64,
                            detail: format!("homa={:?}", arom.homa),
                        });
                    }
                    Err(e) => checks.push(SelfTestCheck {
                        id: "aromaticity_homa".to_string(),
                        name: "Menu 25 · 芳香性 HOMA (苯环)".to_string(),
                        passed: false,
                        duration_ms: t0.elapsed().as_millis() as u64,
                        detail: e,
                    }),
                }
            }
        }

        let passed = checks.iter().filter(|c| c.passed).count();
        let total = checks.len();
        SelfTestReport {
            ok: passed == total && total > 0,
            multiwfn_version: version_info,
            sample_file: sample_path,
            passed,
            total,
            duration_ms: t_total.elapsed().as_millis() as u64,
            checks,
        }
    }
}


mod banner;
mod settings;
pub use banner::parse_multiwfn_banner;
pub(crate) use banner::probe_multiwfn_banner_exe;
pub use settings::{extract_progress_pct, patch_settings_ini_text, patch_settings_ini_text_with_overrides, MultiwfnSettingsOverrides};
pub(crate) use settings::{scan_workdir_files, write_safe_settings_ini};


#[cfg(test)]
mod tests;
