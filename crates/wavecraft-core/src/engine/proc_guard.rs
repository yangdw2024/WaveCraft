use std::fs;
use std::path::{Path, PathBuf};

/// Returns true if a file inside a WaveCraft `run_*` directory is an internal
/// control or staged-input file (never an analysis artifact, never deleted on OOM retry).
pub(crate) fn is_internal_rundir_file(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower == "settings.ini"
        || lower == "nouseout"
        || lower.starts_with("input_0.")
        || lower.starts_with("input_int.")
        || lower.starts_with("aux_in_")
}

/// Stage an input file inside `run_dir` under a pure ASCII, space-free short filename whenever
/// the original path contains non-ASCII characters (Chinese, Greek `α`/`π`, accented letters)
/// or spaces/quotes that break Fortran `list-directed I/O` or Windows ACP/GBK code pages.
///
/// Uses zero-copy `fs::hard_link` first (same volume), falling back to `fs::copy` across volumes.
/// Preserves compound `.molden.input` extension so Multiwfn recognizes the format automatically.
pub(crate) fn stage_ascii_file_in_rundir(
    src_path: &str,
    run_dir: &Path,
    stem: &str,
) -> Result<String, String> {
    let needs_staging = !src_path.is_ascii()
        || src_path
            .chars()
            .any(|c| c.is_whitespace() || matches!(c, '\'' | '"' | ',' | ';'));
    if !needs_staging {
        return Ok(src_path.to_string());
    }

    let src = Path::new(src_path);
    if !src.is_file() {
        return Err(format!("需要暂存的输入文件不存在: {src_path}"));
    }

    let lower = src_path.to_ascii_lowercase();
    let suffix = if lower.ends_with(".molden.input") {
        "molden.input".to_string()
    } else {
        src.extension()
            .and_then(|e| e.to_str())
            .filter(|e| !e.is_empty() && e.chars().all(|c| c.is_ascii_alphanumeric()))
            .unwrap_or("dat")
            .to_string()
    };

    let staged_name = format!("{stem}.{suffix}");
    let dst = run_dir.join(&staged_name);
    if !dst.exists() && fs::hard_link(src, &dst).is_err() {
        fs::copy(src, &dst)
            .map_err(|e| format!("无法将非 ASCII 路径文件暂存至 ASCII 沙盒 ({src_path}): {e}"))?;
    }
    Ok(staged_name)
}

/// Automatically stage any command line that points to an existing local file containing
/// non-ASCII characters or whitespace (e.g., DIPRO `frag1_file`/`frag2_file`, Menu 18
/// `excit_log_path`), returning pure ASCII relative filenames inside `run_dir`.
pub(crate) fn stage_ascii_command_paths(commands: &[String], run_dir: &Path) -> Vec<String> {
    let mut out = Vec::with_capacity(commands.len());
    let mut aux_idx = 0usize;
    for cmd in commands {
        let trimmed = cmd.trim();
        let looks_like_path = trimmed.len() >= 3
            && (trimmed.contains('\\') || trimmed.contains('/') || trimmed.contains('.'))
            && (!trimmed.is_ascii() || trimmed.chars().any(char::is_whitespace));
        if looks_like_path && Path::new(trimmed).is_file() {
            aux_idx += 1;
            if let Ok(staged) =
                stage_ascii_file_in_rundir(trimmed, run_dir, &format!("aux_in_{aux_idx}"))
            {
                out.push(staged);
                continue;
            }
        }
        out.push(cmd.clone());
    }
    out
}

/// Bounded stdout/stderr buffer that preserves both the leading header (first `HEAD_CAP` bytes)
/// and a rolling tail (last `TAIL_CAP` bytes) so large outputs never discard final tables or
/// trailing `forrtl` error messages.
pub(crate) struct HeadTailBuffer {
    head: Vec<u8>,
    tail: std::collections::VecDeque<u8>,
    head_cap: usize,
    tail_cap: usize,
    truncated: bool,
}

impl HeadTailBuffer {
    pub(crate) fn new(head_cap: usize, tail_cap: usize) -> Self {
        Self {
            head: Vec::with_capacity(head_cap.min(65536)),
            tail: std::collections::VecDeque::new(),
            head_cap,
            tail_cap,
            truncated: false,
        }
    }

    pub(crate) fn push_slice(&mut self, data: &[u8]) {
        if self.head.len() < self.head_cap {
            let room = self.head_cap - self.head.len();
            if data.len() <= room {
                self.head.extend_from_slice(data);
                return;
            }
            self.head.extend_from_slice(&data[..room]);
            self.push_tail(&data[room..]);
        } else {
            self.push_tail(data);
        }
    }

    fn push_tail(&mut self, data: &[u8]) {
        if self.tail_cap == 0 {
            self.truncated = true;
            return;
        }
        if data.len() >= self.tail_cap {
            self.tail.clear();
            self.tail
                .extend(&data[data.len() - self.tail_cap..]);
            self.truncated = true;
            return;
        }
        let overflow = (self.tail.len() + data.len()).saturating_sub(self.tail_cap);
        if overflow > 0 {
            self.tail.drain(..overflow);
            self.truncated = true;
        }
        self.tail.extend(data);
    }

    pub(crate) fn is_truncated(&self) -> bool {
        self.truncated
    }

    pub(crate) fn into_bytes(mut self) -> Vec<u8> {
        if !self.truncated {
            self.head.extend(self.tail);
            return self.head;
        }
        let marker = b"\n... [WaveCraft: output truncated in middle; head & tail preserved] ...\n";
        let mut out = Vec::with_capacity(self.head.len() + marker.len() + self.tail.len());
        out.extend_from_slice(&self.head);
        out.extend_from_slice(marker);
        let (a, b) = self.tail.as_slices();
        out.extend_from_slice(a);
        out.extend_from_slice(b);
        out
    }
}

/// RAII process-tree guard:
/// - On Windows, binds the spawned child PID to a Job Object configured with
///   `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` so dropping the guard (including on Axum client
///   disconnect / Future cancellation) immediately kills Multiwfn AND grandchildren (`cubegen`).
/// - On Unix, sends `SIGKILL` to the child's process group (`-pgid`) on Drop unless disarmed.
pub(crate) struct ProcessTreeGuard {
    #[cfg(windows)]
    job_handle: *mut std::ffi::c_void,
    #[cfg(unix)]
    pgid: Option<u32>,
    armed: bool,
}

// Safety: Windows Job HANDLE is an OS kernel handle safe to send/close from any thread.
unsafe impl Send for ProcessTreeGuard {}
unsafe impl Sync for ProcessTreeGuard {}

#[cfg(windows)]
#[repr(C)]
struct JobObjectBasicLimitInformation {
    per_process_user_time_limit: i64,
    per_job_user_time_limit: i64,
    limit_flags: u32,
    minimum_working_set_size: usize,
    maximum_working_set_size: usize,
    active_process_limit: u32,
    affinity: usize,
    priority_class: u32,
    scheduling_class: u32,
}

#[cfg(windows)]
#[repr(C)]
struct IoCounters {
    read_operation_count: u64,
    write_operation_count: u64,
    other_operation_count: u64,
    read_transfer_count: u64,
    write_transfer_count: u64,
    other_transfer_count: u64,
}

#[cfg(windows)]
#[repr(C)]
struct JobObjectExtendedLimitInformation {
    basic_limit_information: JobObjectBasicLimitInformation,
    io_info: IoCounters,
    process_memory_limit: usize,
    job_memory_limit: usize,
    peak_process_memory_used: usize,
    peak_job_memory_used: usize,
}

#[cfg(windows)]
#[link(name = "kernel32")]
unsafe extern "system" {
    fn CreateJobObjectW(
        lp_job_attributes: *mut std::ffi::c_void,
        lp_name: *const u16,
    ) -> *mut std::ffi::c_void;
    fn SetInformationJobObject(
        h_job: *mut std::ffi::c_void,
        job_object_info_class: u32,
        lp_job_object_info: *const std::ffi::c_void,
        cb_job_object_info_length: u32,
    ) -> i32;
    fn AssignProcessToJobObject(
        h_job: *mut std::ffi::c_void,
        h_process: *mut std::ffi::c_void,
    ) -> i32;
    fn OpenProcess(
        dw_desired_access: u32,
        b_inherit_handle: i32,
        dw_process_id: u32,
    ) -> *mut std::ffi::c_void;
    fn TerminateJobObject(h_job: *mut std::ffi::c_void, u_exit_code: u32) -> i32;
    fn CloseHandle(h_object: *mut std::ffi::c_void) -> i32;
}

impl ProcessTreeGuard {
    pub(crate) fn attach(pid: Option<u32>) -> Self {
        #[cfg(windows)]
        {
            const JOB_OBJECT_EXTENDED_LIMIT_INFORMATION: u32 = 9;
            const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE: u32 = 0x2000;
            const PROCESS_SET_QUOTA: u32 = 0x0100;
            const PROCESS_TERMINATE: u32 = 0x0001;

            let mut job_handle = std::ptr::null_mut();
            if let Some(p) = pid {
                unsafe {
                    let h_job = CreateJobObjectW(std::ptr::null_mut(), std::ptr::null());
                    if !h_job.is_null() {
                        let mut info: JobObjectExtendedLimitInformation = std::mem::zeroed();
                        info.basic_limit_information.limit_flags =
                            JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
                        let ok = SetInformationJobObject(
                            h_job,
                            JOB_OBJECT_EXTENDED_LIMIT_INFORMATION,
                            &info as *const _ as *const std::ffi::c_void,
                            std::mem::size_of::<JobObjectExtendedLimitInformation>() as u32,
                        );
                        if ok != 0 {
                            let h_proc = OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, 0, p);
                            if !h_proc.is_null() {
                                let assigned = AssignProcessToJobObject(h_job, h_proc);
                                CloseHandle(h_proc);
                                if assigned == 0 {
                                    CloseHandle(h_job);
                                } else {
                                    job_handle = h_job;
                                }
                            } else {
                                CloseHandle(h_job);
                            }
                        } else {
                            CloseHandle(h_job);
                        }
                    }
                }
            }
            Self {
                job_handle,
                armed: true,
            }
        }
        #[cfg(unix)]
        {
            Self {
                pgid: pid,
                armed: true,
            }
        }
    }

    pub(crate) fn kill_now(&mut self) {
        self.armed = false;
        #[cfg(windows)]
        {
            if !self.job_handle.is_null() {
                unsafe {
                    let _ = TerminateJobObject(self.job_handle, 1);
                    let _ = CloseHandle(self.job_handle);
                }
                self.job_handle = std::ptr::null_mut();
            }
        }
        #[cfg(unix)]
        {
            if let Some(pgid) = self.pgid.take() {
                // Guard pgid > 1 so kill(-pgid, SIGKILL) can never signal init/user process group (-1/0).
                if pgid > 1 {
                    unsafe extern "C" {
                        fn kill(pid: i32, sig: i32) -> i32;
                    }
                    const SIGKILL: i32 = 9;
                    unsafe {
                        let _ = kill(-(pgid as i32), SIGKILL);
                    }
                }
            }
        }
    }

    pub(crate) fn disarm(&mut self) {
        self.armed = false;
    }
}

impl Drop for ProcessTreeGuard {
    fn drop(&mut self) {
        if self.armed {
            self.kill_now();
        } else {
            #[cfg(windows)]
            if !self.job_handle.is_null() {
                unsafe {
                    let _ = CloseHandle(self.job_handle);
                }
                self.job_handle = std::ptr::null_mut();
            }
        }
    }
}

/// Estimate heap memory usage of a `CubeData` instance in bytes for byte-bounded LRU/FIFO cache.
pub(crate) fn cube_estimated_bytes(cube: &crate::cube::CubeData) -> usize {
    cube.values.len().saturating_mul(std::mem::size_of::<f64>()) + 4096
}

/// Remove stale converted artifact directories older than `max_age_secs` inside `work_dir_root`.
pub(crate) fn prune_stale_converted_dirs(work_dir_root: &str, max_age_secs: u64) {
    let now = std::time::SystemTime::now();
    for sub in ["gaussian_converted", "orca_converted"] {
        let dir = PathBuf::from(work_dir_root).join(sub);
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let p = entry.path();
            let old = entry
                .metadata()
                .ok()
                .and_then(|m| m.modified().ok())
                .and_then(|m| now.duration_since(m).ok())
                .map(|d| d.as_secs() > max_age_secs)
                .unwrap_or(false);
            if old {
                if p.is_dir() {
                    let _ = fs::remove_dir_all(&p);
                } else {
                    let _ = fs::remove_file(&p);
                }
            }
        }
    }
}
