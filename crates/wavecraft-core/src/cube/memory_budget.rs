use serde::{Deserialize, Serialize};
#[cfg(target_os = "linux")]
use std::fs;

pub const BOHR_TO_ANGSTROM: f64 = 0.529_177_210_903;
pub const HARTREE_TO_KCAL: f64 = 627.509_474_063_1;
pub const HARTREE_TO_EV: f64 = 27.211_386_245_988;
pub const MAX_CUBE_ATOMS: usize = 200_000;
pub const MAX_CUBE_VOXELS: usize = 32_000_000;
pub const MEMORY_RESERVE_MIN_BYTES: u64 = 2 * 1024 * 1024 * 1024; // 2 GiB

/// Snapshot of system memory headroom used to guard large volumetric grid operations.
/// Inspired by MatterViz's dynamic memory budget guard (https://github.com/Stardust0831/Multiwfn).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MemoryBudgetInfo {
    pub available_bytes: Option<u64>,
    pub reserve_bytes: u64,
    pub usable_bytes: Option<u64>,
    pub max_cube_voxels: usize,
    pub safe_cube_voxels: usize,
}

/// Probe currently available physical memory without external dependencies.
pub fn available_system_memory_bytes() -> Option<u64> {
    #[cfg(target_os = "linux")]
    {
        let content = fs::read_to_string("/proc/meminfo").ok()?;
        for line in content.lines() {
            if let Some(rest) = line.strip_prefix("MemAvailable:") {
                let kb: u64 = rest.split_whitespace().next()?.parse().ok()?;
                return Some(kb.saturating_mul(1024));
            }
        }
        None
    }
    #[cfg(target_os = "windows")]
    {
        #[repr(C)]
        struct MemoryStatusEx {
            dw_length: u32,
            dw_memory_load: u32,
            ull_total_phys: u64,
            ull_avail_phys: u64,
            ull_total_page_file: u64,
            ull_avail_page_file: u64,
            ull_total_virtual: u64,
            ull_avail_virtual: u64,
            ull_avail_extended_virtual: u64,
        }
        extern "system" {
            fn GlobalMemoryStatusEx(lp_buffer: *mut MemoryStatusEx) -> i32;
        }
        let mut status = MemoryStatusEx {
            dw_length: std::mem::size_of::<MemoryStatusEx>() as u32,
            dw_memory_load: 0,
            ull_total_phys: 0,
            ull_avail_phys: 0,
            ull_total_page_file: 0,
            ull_avail_page_file: 0,
            ull_total_virtual: 0,
            ull_avail_virtual: 0,
            ull_avail_extended_virtual: 0,
        };
        // SAFETY: `status` is properly initialized with `dw_length` set to its exact struct size.
        let ok = unsafe { GlobalMemoryStatusEx(&mut status) };
        if ok != 0 && status.ull_avail_phys > 0 {
            Some(status.ull_avail_phys)
        } else {
            None
        }
    }
    #[cfg(target_os = "macos")]
    {
        extern "C" {
            fn sysctlbyname(
                name: *const core::ffi::c_char,
                oldp: *mut core::ffi::c_void,
                oldlenp: *mut usize,
                newp: *mut core::ffi::c_void,
                newlen: usize,
            ) -> core::ffi::c_int;
        }
        let mut total_bytes: u64 = 0;
        let mut size = std::mem::size_of::<u64>();
        let key = b"hw.memsize\0";
        // SAFETY: `key` is NUL-terminated ASCII, `oldp`/`oldlenp` point to initialized stack storage.
        let rc = unsafe {
            sysctlbyname(
                key.as_ptr() as *const core::ffi::c_char,
                (&mut total_bytes as *mut u64).cast(),
                &mut size,
                std::ptr::null_mut(),
                0,
            )
        };
        if rc == 0 && total_bytes > 0 {
            // Conservatively estimate 50% of physical RAM available when vm_statistics64 is not queried.
            Some(total_bytes / 2)
        } else {
            None
        }
    }
    #[cfg(not(any(target_os = "linux", target_os = "windows", target_os = "macos")))]
    {
        None
    }
}

/// Compute the safe memory budget, reserving `max(2 GiB, 20% of available RAM)`.
pub fn current_memory_budget() -> MemoryBudgetInfo {
    let available = available_system_memory_bytes();
    let (reserve_bytes, usable_bytes, safe_cube_voxels) = match available {
        Some(avail) => {
            let reserve = MEMORY_RESERVE_MIN_BYTES.max(avail / 5);
            let usable = avail.saturating_sub(reserve);
            // Budget ~16 bytes/voxel (f32 grid + working buffer for marching cubes / coloring).
            let safe_voxels = (usable / 16).min(MAX_CUBE_VOXELS as u64) as usize;
            (reserve, Some(usable), safe_voxels)
        }
        None => (MEMORY_RESERVE_MIN_BYTES, None, MAX_CUBE_VOXELS),
    };
    MemoryBudgetInfo {
        available_bytes: available,
        reserve_bytes,
        usable_bytes,
        max_cube_voxels: MAX_CUBE_VOXELS,
        safe_cube_voxels,
    }
}

/// Fail-closed check ensuring a cube allocation fits inside both static limits and live RAM headroom.
pub fn check_cube_memory_budget(voxel_count: usize, atom_count: usize) -> Result<(), String> {
    if atom_count > MAX_CUBE_ATOMS {
        return Err(format!(
            "Cube 原子数 ({atom_count}) 超出安全上限 {MAX_CUBE_ATOMS}"
        ));
    }
    if voxel_count > MAX_CUBE_VOXELS {
        return Err(format!(
            "Cube 体素数 ({voxel_count}) 超出安全上限 {MAX_CUBE_VOXELS}"
        ));
    }
    let budget = current_memory_budget();
    let est_bytes = (voxel_count as u64).saturating_mul(16);
    // Always allow small cubes (<= 16 MiB) on normal laptops unless available RAM is critically low (< 64 MiB),
    // while keeping the full max(2 GiB, 20%) headroom reserve strictly enforced for large volumetric grids.
    const SMALL_CUBE_BYTES: u64 = 16 * 1024 * 1024;
    const CRITICAL_AVAIL_BYTES: u64 = 64 * 1024 * 1024;
    if est_bytes <= SMALL_CUBE_BYTES {
        if let Some(avail) = budget.available_bytes {
            if avail < CRITICAL_AVAIL_BYTES {
                return Err(format!(
                    "系统当前可用内存极低（仅 {:.1} MB），暂缓载入 Cube（预估 {:.1} MB）。",
                    avail as f64 / (1024.0 * 1024.0),
                    est_bytes as f64 / (1024.0 * 1024.0)
                ));
            }
        }
        return Ok(());
    }
    if let Some(usable) = budget.usable_bytes {
        if est_bytes > usable {
            return Err(format!(
                "当前可用内存不足以安全载入该 Cube（预估需 {:.1} MB，保留系统缓冲后可用 {:.1} MB）。请改用较粗网格或关闭其他占内存程序。",
                est_bytes as f64 / (1024.0 * 1024.0),
                usable as f64 / (1024.0 * 1024.0)
            ));
        }
    }
    Ok(())
}

