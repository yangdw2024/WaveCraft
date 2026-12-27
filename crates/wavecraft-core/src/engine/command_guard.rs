use super::types::*;
use std::fs;
use std::path::{Path, PathBuf};
use super::proc_guard::{prune_stale_converted_dirs};
use super::settings::{MultiwfnSettingsOverrides};
use super::{MultiwfnEngine};

impl MultiwfnEngine {
    /// Validate a single interactive/raw Multiwfn command line against control chars and path traversal.
    pub(super) fn validate_command_line_safe(line: &str, line_num: Option<usize>) -> Result<(), String> {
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
    pub(super) fn copy_dir_recursive(src: &Path, dst: &Path) -> std::io::Result<()> {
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
    pub(super) fn prune_old_run_dirs(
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

}
