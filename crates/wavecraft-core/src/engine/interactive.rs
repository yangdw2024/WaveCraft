use super::converters::decode_process_bytes;
use super::proc_guard::{is_internal_rundir_file, stage_ascii_file_in_rundir, ProcessTreeGuard};
use super::settings::{scan_workdir_files, write_safe_settings_ini, MultiwfnSettingsOverrides};
use super::types::*;
use super::{strip_matching_quotes, MultiwfnEngine};
#[cfg(windows)]
use encoding_rs::GBK;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::io::AsyncWriteExt;
use tokio::process::Command;
use uuid::Uuid;

impl MultiwfnEngine {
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
                let oldest_keys: Vec<String> =
                    sessions.keys().take(sessions.len() - 2).cloned().collect();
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

    pub async fn send_interactive_input(
        &self,
        session_id: &str,
        input: &str,
    ) -> Result<(), String> {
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
            .env(
                "OMP_NUM_THREADS",
                cfg.default_threads.clamp(1, 32).to_string(),
            );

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
                    let recent_txt =
                        decode_process_bytes(&all_bytes[all_bytes.len().saturating_sub(600)..]);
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
}
