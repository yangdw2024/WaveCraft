use super::converters::decode_process_bytes;
use super::proc_guard::{
    is_internal_rundir_file, stage_ascii_command_paths, stage_ascii_file_in_rundir, HeadTailBuffer,
    ProcessTreeGuard,
};
use super::settings::{extract_progress_pct, write_safe_settings_ini, MultiwfnSettingsOverrides};
use super::types::*;
use super::{strip_matching_quotes, ActiveRunGuard, MultiwfnEngine};
use crate::cube::CubeData;
use chrono::Utc;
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

/// Only the file prompts of these complete batch templates can import siblings.
/// Never give Multiwfn a writeable hard link to the user's auxiliary input.
fn stage_menu_siblings(input: &Path, cmds: &mut [String], dir: &Path) -> Result<(), String> {
    let args: Vec<_> = cmds.iter().map(String::as_str).collect();
    let (count, extensions): (usize, &[&str]) = match args.as_slice() {
        ["15", "13", _, "0", "q"] => (1, &["wfn", "wfx", "mwfn", "fchk", "fch"]),
        ["16", "2", _, _, "0", "-1", "q"] | ["23", "2", _, _, "0", "-10", "q"] => {
            (2, &["fch", "fchk", "mwfn"])
        }
        ["18", "1", _, "1", "1", "1", "0", "0", "0", "q"]
        | ["18", "4", _, "1-3", "0", "q"]
        | ["18", "14", _, "1", "n", "n", "0", "q"] => (1, &["out", "log"]),
        _ => return Ok(()),
    };
    for (idx, arg) in cmds[2..2 + count].iter_mut().enumerate() {
        let Some((stem, ext)) = arg.rsplit_once('.') else {
            continue;
        };
        let ext = ext.to_ascii_lowercase();
        if !extensions.contains(&ext.as_str())
            || stem.is_empty()
            || !stem
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"_-+.".contains(&b))
            || stem.contains("..")
            || stem.starts_with('.')
            || stem.ends_with('.')
            || stem.starts_with("aux_in_")
        {
            continue;
        }
        let parent = input.canonicalize().map_err(|e| e.to_string())?;
        let Some(parent) = parent.parent() else {
            continue;
        };
        let src = parent.join(&*arg);
        if !src.exists() {
            continue;
        }
        if !src.symlink_metadata().is_ok_and(|m| m.is_file())
            || src.canonicalize().map_err(|e| e.to_string())?.parent() != Some(parent)
        {
            return Err("辅助文件必须是主文件同目录的普通文件".into());
        }
        let name = format!("aux_in_menu_{idx}.{ext}");
        let mut from = fs::File::open(&src).map_err(|e| e.to_string())?;
        let mut to = fs::File::create_new(dir.join(&name)).map_err(|e| e.to_string())?;
        std::io::copy(&mut from, &mut to).map_err(|e| e.to_string())?;
        *arg = name;
    }
    Ok(())
}

#[cfg(test)]
#[test]
fn stage_only_scientific_siblings_for_known_prompts() {
    let root = std::env::temp_dir().join(Uuid::new_v4().to_string());
    let dir = root.join("run");
    fs::create_dir_all(&dir).unwrap();
    let input = root.join("mol.fch");
    fs::write(&input, "mol").unwrap();
    fs::write(root.join("D-pi-A.out"), "data").unwrap();
    fs::write(root.join("other.ini"), "private").unwrap();
    for arg in ["../D-pi-A.out", "other.ini", "D-pi-A.out"] {
        let mut cmds = ["18", "4", arg, "1-3", "0", "q"].map(String::from);
        stage_menu_siblings(&input, &mut cmds, &dir).unwrap();
        if arg == "D-pi-A.out" {
            let p = dir.join(&cmds[2]);
            assert_eq!(fs::read(&p).unwrap(), b"data");
            fs::write(p, "changed").unwrap();
            assert_eq!(fs::read(root.join(arg)).unwrap(), b"data");
        } else {
            assert_eq!(cmds[2], arg);
            assert_eq!(fs::read_dir(&dir).unwrap().count(), 0);
        }
    }
    fs::remove_dir_all(root).unwrap();
}

impl MultiwfnEngine {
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
        let mut staged_commands = stage_ascii_command_paths(commands, &run_dir);
        stage_menu_siblings(Path::new(clean_input), &mut staged_commands, &run_dir)?;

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

            let mut active_guard =
                ActiveRunGuard::new(Arc::clone(&self.active_runs), task_id.clone());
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
                        if lower.contains("sl2r")
                            || lower.contains("func1")
                            || lower.contains("totesp")
                        {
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
                    } else if name.contains("func2")
                        || name.contains("rdg")
                        || name.contains("density")
                    {
                        1
                    } else if name == "dg.cub" {
                        2
                    } else if name.contains("sl2r")
                        || name.contains("func1")
                        || name.contains("totesp")
                    {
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
            if let Ok(Ok(cube)) =
                tokio::task::spawn_blocking(move || CubeData::from_file(&p_owned)).await
            {
                let cid = format!("cube_{task_id}");
                self.cache_cube(cid.clone(), cube).await;
                cube_id = Some(cid);
            }
        }

        let mut color_cube_id: Option<String> = None;
        if let Some(ref ccpath) = color_cube_path {
            let p_owned = ccpath.clone();
            if let Ok(Ok(ccube)) =
                tokio::task::spawn_blocking(move || CubeData::from_file(&p_owned)).await
            {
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
    pub(super) async fn terminate_child_tree(child: &mut tokio::process::Child) {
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
            return Err(format!(
                "Multiwfn 计算超时（超过 {timeout_secs} 秒），可减小网格精度或点击取消重跑。"
            ));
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
            stdout.push_str(
                "\n\n...[WaveCraft: 标准输出超过 4 MB 上限，已自动保留首部与尾部关键结果]...",
            );
        }
        let stderr_bytes =
            std::mem::replace(&mut *stderr_arc.lock().await, HeadTailBuffer::new(0, 0))
                .into_bytes();
        let stderr = decode_process_bytes(&stderr_bytes);
        Ok((
            stdout,
            stderr,
            status.code().unwrap_or(-1),
            status.success(),
        ))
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
}
