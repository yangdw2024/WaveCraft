use crate::config::WaveCraftConfig;
use crate::cube::CubeData;
use chrono::Utc;
use proc_guard::cube_estimated_bytes;
use settings::scan_workdir_files;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tokio::sync::RwLock;
use uuid::Uuid;

mod banner;
mod command_guard;
mod converters;
mod inspect;
mod interactive;
mod proc_guard;
mod runner;
mod selftest;
mod settings;
mod types;

pub use banner::parse_multiwfn_banner;
pub(crate) use banner::probe_multiwfn_banner_exe;
pub use settings::{
    extract_progress_pct, patch_settings_ini_text, patch_settings_ini_text_with_overrides,
    MultiwfnSettingsOverrides,
};
pub use types::*;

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
pub(super) struct ActiveRunGuard {
    active_runs: Arc<RwLock<HashMap<String, ActiveTaskSlot>>>,
    task_id: String,
    cleared: bool,
}

impl ActiveRunGuard {
    pub(super) fn new(
        active_runs: Arc<RwLock<HashMap<String, ActiveTaskSlot>>>,
        task_id: String,
    ) -> Self {
        Self {
            active_runs,
            task_id,
            cleared: false,
        }
    }

    pub(super) async fn remove_now(&mut self) {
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

pub(super) fn strip_matching_quotes(s: &str) -> &str {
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
            let ts = t
                .completed_at
                .clone()
                .unwrap_or_else(|| t.started_at.clone());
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
                if name.eq_ignore_ascii_case("settings.ini")
                    || name.eq_ignore_ascii_case("wavecraft_geom.xyz")
                {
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
                .map(|s| {
                    (
                        s.session_id.clone(),
                        s.work_dir.clone(),
                        s.input_file.clone(),
                    )
                })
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
        out.sort_by(|a, b| {
            b.created_at
                .cmp(&a.created_at)
                .then_with(|| a.name.cmp(&b.name))
        });
        out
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

    pub async fn update_config(
        &self,
        mut new_cfg: WaveCraftConfig,
    ) -> Result<WaveCraftConfig, String> {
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
}

#[cfg(test)]
mod tests;
