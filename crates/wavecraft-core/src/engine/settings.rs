use super::GeneratedFileInfo;
use chrono::Utc;
use std::fs;
use std::path::{Path, PathBuf};

/// Optional per-run Multiwfn `settings.ini` overrides.
#[derive(Debug, Clone, Default)]
pub struct MultiwfnSettingsOverrides {
    /// Value for Multiwfn's `ESPrhoiso`: evaluate ESP only on grid layers around the electron
    /// density isosurface of this value (exact at isosurface vertices when paired with `esprhonlay=1`).
    pub esprhoiso: Option<f64>,
    /// Value for `ESPrhonlay` (number of boundary grid layers around the isosurface).
    pub esprhonlay: Option<u32>,
    /// Force `cubegenpath= none` so Multiwfn's built-in ESP evaluator (and `ESPrhoiso`) is used.
    pub force_internal_esp: bool,
    /// Optional upper bound on `nthreads` for this run (e.g. batch queue thread budgeting).
    pub max_threads_override: Option<usize>,
}

/// Safely rewrite Multiwfn's `settings.ini` for headless CLI execution and virtual-memory protection.
///
/// - Forces `isilent= 1` so Dislin GUI popups never block.
/// - Applies `nthreads` (capped to `<= 4` in `low_mem_mode`).
/// - Caps `ompstacksize` to `100_000_000` (100 MB/thread) normally or `64_000_000` (64 MB/thread)
///   in `low_mem_mode` so 8+ threads never reserve multi-GB virtual stack upfront.
/// - In `low_mem_mode` (triggered automatically after `forrtl: severe (41)`), forces `iESPcode= 1`
///   (Multiwfn internal non-LIBRETA ESP code) to eliminate LIBRETA multi-GB GTF-pair allocation.
pub fn patch_settings_ini_text(ini_text: &str, threads: usize, low_mem_mode: bool) -> String {
    patch_settings_ini_text_with_overrides(
        ini_text,
        threads,
        low_mem_mode,
        &MultiwfnSettingsOverrides::default(),
    )
}

/// Same as [`patch_settings_ini_text`], plus optional per-run overrides.
pub fn patch_settings_ini_text_with_overrides(
    ini_text: &str,
    threads: usize,
    low_mem_mode: bool,
    overrides: &MultiwfnSettingsOverrides,
) -> String {
    let base_threads = overrides
        .max_threads_override
        .map(|cap| threads.min(cap.max(1)))
        .unwrap_or(threads);
    let eff_threads = if low_mem_mode {
        base_threads.clamp(1, 4)
    } else {
        base_threads.clamp(1, 32)
    };
    let max_stack: u64 = if low_mem_mode {
        64_000_000
    } else {
        100_000_000
    };
    let mut saw_silent = false;
    let mut saw_threads = false;
    let mut saw_stack = false;
    let mut saw_iesp = false;
    let mut saw_cubegen = false;
    let mut saw_esprhoiso = false;
    let mut saw_esprhonlay = false;
    let internal_esp = low_mem_mode || overrides.force_internal_esp;

    let mut out_lines: Vec<String> = Vec::new();
    for line in ini_text.lines() {
        let trimmed = line.trim_start();
        let lower = trimmed.to_ascii_lowercase();
        if lower.starts_with("isilent=") {
            saw_silent = true;
            out_lines.push("  isilent= 1".to_string());
        } else if lower.starts_with("nthreads=") {
            saw_threads = true;
            out_lines.push(format!("  nthreads= {eff_threads}"));
        } else if lower.starts_with("ompstacksize=") {
            saw_stack = true;
            let current_val = trimmed
                .split_once('=')
                .and_then(|(_, rhs)| rhs.split("//").next())
                .and_then(|s| s.trim().parse::<u64>().ok())
                .unwrap_or(400_000_000);
            let safe_val = current_val.min(max_stack).max(16_000_000);
            out_lines.push(format!("  ompstacksize= {safe_val}"));
        } else if lower.starts_with("iespcode=") && low_mem_mode {
            saw_iesp = true;
            out_lines.push("  iESPcode= 1".to_string());
        } else if lower.starts_with("cubegenpath=") && internal_esp {
            saw_cubegen = true;
            out_lines.push("  cubegenpath= none".to_string());
        } else if lower.starts_with("esprhoiso=") {
            if let Some(v) = overrides.esprhoiso {
                saw_esprhoiso = true;
                out_lines.push(format!("  ESPrhoiso= {v}"));
            } else {
                out_lines.push(line.to_string());
            }
        } else if lower.starts_with("esprhonlay=") {
            if let Some(n) = overrides.esprhonlay {
                saw_esprhonlay = true;
                out_lines.push(format!("  ESPrhonlay= {n}"));
            } else {
                out_lines.push(line.to_string());
            }
        } else {
            out_lines.push(line.to_string());
        }
    }

    if !saw_silent {
        out_lines.push("  isilent= 1".to_string());
    }
    if !saw_threads {
        out_lines.push(format!("  nthreads= {eff_threads}"));
    }
    if !saw_stack {
        out_lines.push(format!("  ompstacksize= {max_stack}"));
    }
    if low_mem_mode && !saw_iesp {
        out_lines.push("  iESPcode= 1".to_string());
    }
    if internal_esp && !saw_cubegen {
        out_lines.push("  cubegenpath= none".to_string());
    }
    if let Some(v) = overrides.esprhoiso {
        if !saw_esprhoiso {
            out_lines.push(format!("  ESPrhoiso= {v}"));
        }
    }
    if let Some(n) = overrides.esprhonlay {
        if !saw_esprhonlay {
            out_lines.push(format!("  ESPrhonlay= {n}"));
        }
    }
    out_lines.join("\n") + "\n"
}

/// Dynamically discover Gaussian `cubegen` binary at runtime (via `GAUSS_EXEDIR` or `PATH`, zero hardcoded paths).
pub(crate) fn discover_cubegen_exe() -> Option<PathBuf> {
    let exe_name = if cfg!(windows) {
        "cubegen.exe"
    } else {
        "cubegen"
    };
    if let Ok(gdir) = std::env::var("GAUSS_EXEDIR") {
        let p = PathBuf::from(gdir.trim()).join(exe_name);
        if p.is_file() {
            return Some(p);
        }
    }
    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let p = dir.join(exe_name);
            if p.is_file() {
                return Some(p);
            }
        }
    }
    None
}

pub(crate) fn write_safe_settings_ini(
    mwfn_path: &str,
    run_dir: &Path,
    threads: usize,
    disable_cubegen: bool,
    low_mem_mode: bool,
    overrides: &MultiwfnSettingsOverrides,
) {
    let orig_text = Path::new(mwfn_path)
        .parent()
        .map(|p| p.join("settings.ini"))
        .filter(|p| p.is_file())
        .and_then(|p| fs::read_to_string(p).ok())
        .unwrap_or_default();
    // Multiwfn forwards the `nthreads` setting to the Gaussian cubegen utility, and cubegen
    // reserves per-thread memory before computing the ESP at fitting points. Large thread
    // counts make cubegen fail with an out-of-memory error (routine ShPair-CalcS2-2), so cap
    // the thread count when cubegen is going to be used.
    let mut eff_threads = threads;
    if !disable_cubegen
        && !low_mem_mode
        && !overrides.force_internal_esp
        && discover_cubegen_exe().is_some()
    {
        eff_threads = eff_threads.min(4);
    }
    let mut patched =
        patch_settings_ini_text_with_overrides(&orig_text, eff_threads, low_mem_mode, overrides);
    if disable_cubegen {
        let mut saw = false;
        let mut replaced_lines = Vec::new();
        for line in patched.lines() {
            if line
                .trim_start()
                .to_ascii_lowercase()
                .starts_with("cubegenpath=")
            {
                saw = true;
                replaced_lines.push("  cubegenpath= none".to_string());
            } else {
                replaced_lines.push(line.to_string());
            }
        }
        if !saw {
            replaced_lines.push("  cubegenpath= none".to_string());
        }
        patched = replaced_lines.join("\n") + "\n";
    } else if !low_mem_mode
        && !overrides.force_internal_esp
        && patched.to_ascii_lowercase().contains("cubegenpath= none")
    {
        // If settings.ini has `cubegenpath= none` and Gaussian cubegen is in GAUSS_EXEDIR/PATH, wire it automatically for faster ESP
        if let Some(cg) = discover_cubegen_exe() {
            let cg_str = cg.to_string_lossy();
            let mut replaced_lines = Vec::new();
            for line in patched.lines() {
                if line
                    .trim_start()
                    .to_ascii_lowercase()
                    .starts_with("cubegenpath=")
                {
                    replaced_lines.push(format!("  cubegenpath= \"{cg_str}\""));
                } else {
                    replaced_lines.push(line.to_string());
                }
            }
            patched = replaced_lines.join("\n") + "\n";
        }
    }
    let _ = fs::write(run_dir.join("settings.ini"), patched);
}

pub(crate) fn scan_workdir_files(
    dir: &Path,
    task_name: &str,
    task_id: &str,
) -> Vec<GeneratedFileInfo> {
    let mut files = Vec::new();
    let Ok(entries) = fs::read_dir(dir) else {
        return files;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_file() {
            continue;
        }
        let name = p
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_string();
        if name.is_empty() || name.eq_ignore_ascii_case("settings.ini") {
            continue;
        }
        let extension = p
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_lowercase();
        let meta = fs::metadata(&p).ok();
        let size_bytes = meta.as_ref().map(|m| m.len()).unwrap_or(0);
        let created_at = meta
            .and_then(|m| m.modified().ok())
            .map(|st| chrono::DateTime::<Utc>::from(st).to_rfc3339())
            .unwrap_or_else(|| Utc::now().to_rfc3339());
        files.push(GeneratedFileInfo {
            name,
            path: p.to_string_lossy().to_string(),
            extension,
            size_bytes,
            task_name: task_name.to_string(),
            task_id: task_id.to_string(),
            created_at,
            molecule_name: String::new(),
        });
    }
    files.sort_by(|a, b| a.name.cmp(&b.name));
    files
}

/// Extract numeric percentage (0.0..=100.0) from Multiwfn progress output lines like `Progress: [###...] 45.2 %`.
pub fn extract_progress_pct(line: &str) -> Option<f32> {
    let pct_idx = line.rfind('%')?;
    let prefix = &line[..pct_idx];
    let num_str: String = prefix
        .chars()
        .rev()
        .skip_while(|c| c.is_whitespace())
        .take_while(|c| c.is_ascii_digit() || *c == '.')
        .collect::<String>()
        .chars()
        .rev()
        .collect();
    if num_str.is_empty() {
        return None;
    }
    let val = num_str.parse::<f32>().ok()?;
    if (0.0..=100.0).contains(&val) {
        Some(val)
    } else {
        None
    }
}
