#[cfg(windows)]
use crate::security::strip_matching_outer_quotes;
use crate::{err_resp, ApiError};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::Json;
use serde::Deserialize;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

#[derive(Deserialize, Default)]
pub(crate) struct OpenFileDialogReq {
    /// `"quantum"` (default) or `"executable"` (for Multiwfn.exe / binaries)
    pub(crate) mode: Option<String>,
    /// Allow selecting multiple files (e.g. Energy Profile batch extraction)
    pub(crate) multiple: Option<bool>,
}

static DIALOG_OPEN_LOCK: AtomicBool = AtomicBool::new(false);

struct DialogLockGuard;
impl Drop for DialogLockGuard {
    fn drop(&mut self) {
        DIALOG_OPEN_LOCK.store(false, Ordering::SeqCst);
    }
}

#[cfg(windows)]
#[allow(unsafe_code)]
fn open_native_file_dialog_win32(executable_mode: bool, multiple: bool) -> Vec<String> {
    use std::ffi::OsString;
    use std::os::windows::ffi::OsStringExt;

    #[repr(C)]
    #[allow(non_snake_case)]
    struct OpenFileNameW {
        lStructSize: u32,
        hwndOwner: isize,
        hInstance: isize,
        lpstrFilter: *const u16,
        lpstrCustomFilter: *mut u16,
        nMaxCustFilter: u32,
        nFilterIndex: u32,
        lpstrFile: *mut u16,
        nMaxFile: u32,
        lpstrFileTitle: *mut u16,
        nMaxFileTitle: u32,
        lpstrInitialDir: *const u16,
        lpstrTitle: *const u16,
        Flags: u32,
        nFileOffset: u16,
        nFileExtension: u16,
        lpstrDefExt: *const u16,
        lCustData: isize,
        lpfnHook: isize,
        lpTemplateName: *const u16,
        pvReserved: *mut core::ffi::c_void,
        dwReserved: u32,
        FlagsEx: u32,
    }

    #[link(name = "user32")]
    unsafe extern "system" {
        fn GetForegroundWindow() -> isize;
    }
    #[link(name = "comdlg32")]
    unsafe extern "system" {
        fn GetOpenFileNameW(lpofn: *mut OpenFileNameW) -> i32;
    }

    let mut file_buf = vec![0u16; 65536];
    let filter_str = if executable_mode {
        "Multiwfn / Executable (*.exe;*.cmd;*.bat)\0*.exe;*.cmd;*.bat\0All Files (*.*)\0*.*\0\0"
    } else {
        "Quantum Chemistry Files (*.fchk;*.fch;*.wfn;*.wfx;*.mwfn;*.bmwfn;*.mokp;*.molden;*.molden.input;*.gbw;*.json;*.chk;*.pdb;*.xyz;*.mol2;*.cif;*.cub;*.cube;*.out;*.log;*.gjf;*.com)\0*.fchk;*.fch;*.wfn;*.wfx;*.mwfn;*.bmwfn;*.mokp;*.molden;*.molden.input;*.gbw;*.json;*.chk;*.pdb;*.xyz;*.mol2;*.cif;*.cub;*.cube;*.out;*.log;*.gjf;*.com\0All Files (*.*)\0*.*\0\0"
    };
    let filter_w: Vec<u16> = filter_str.encode_utf16().collect();
    let title_str = if executable_mode {
        "WaveCraft - 选择 Multiwfn 可执行程序\0"
    } else if multiple {
        "WaveCraft - 多选量子化学计算日志/波函数文件\0"
    } else {
        "WaveCraft - 选择量子化学计算与波函数文件 (零拷贝直读)\0"
    };
    let title_w: Vec<u16> = title_str.encode_utf16().collect();
    let hwnd = unsafe { GetForegroundWindow() };

    const OFN_ALLOWMULTISELECT: u32 = 0x0000_0200;
    const OFN_PATHMUSTEXIST: u32 = 0x0000_0800;
    const OFN_FILEMUSTEXIST: u32 = 0x0000_1000;
    const OFN_NOCHANGEDIR: u32 = 0x0000_0008;
    const OFN_EXPLORER: u32 = 0x0008_0000;

    let mut flags = OFN_PATHMUSTEXIST | OFN_FILEMUSTEXIST | OFN_NOCHANGEDIR | OFN_EXPLORER;
    if multiple {
        flags |= OFN_ALLOWMULTISELECT;
    }

    let mut ofn = OpenFileNameW {
        lStructSize: std::mem::size_of::<OpenFileNameW>() as u32,
        hwndOwner: hwnd,
        hInstance: 0,
        lpstrFilter: filter_w.as_ptr(),
        lpstrCustomFilter: std::ptr::null_mut(),
        nMaxCustFilter: 0,
        nFilterIndex: 1,
        lpstrFile: file_buf.as_mut_ptr(),
        nMaxFile: file_buf.len() as u32,
        lpstrFileTitle: std::ptr::null_mut(),
        nMaxFileTitle: 0,
        lpstrInitialDir: std::ptr::null(),
        lpstrTitle: title_w.as_ptr(),
        Flags: flags,
        nFileOffset: 0,
        nFileExtension: 0,
        lpstrDefExt: std::ptr::null(),
        lCustData: 0,
        lpfnHook: 0,
        lpTemplateName: std::ptr::null(),
        pvReserved: std::ptr::null_mut(),
        dwReserved: 0,
        FlagsEx: 0,
    };

    let ok = unsafe { GetOpenFileNameW(&mut ofn) };
    if ok == 0 {
        return Vec::new();
    }
    // Parse NUL-separated entries; with OFN_ALLOWMULTISELECT, multiple files return
    // `dir\0file1\0file2\0\0`, whereas single file returns `fullpath\0\0`.
    let mut parts: Vec<String> = Vec::new();
    let mut pos = 0usize;
    while pos < file_buf.len() {
        let Some(rel) = file_buf[pos..].iter().position(|&c| c == 0) else {
            break;
        };
        if rel == 0 {
            break;
        }
        let s = OsString::from_wide(&file_buf[pos..pos + rel])
            .to_string_lossy()
            .into_owned();
        parts.push(s);
        pos += rel + 1;
    }
    if parts.len() <= 1 {
        return parts;
    }
    let dir = std::path::PathBuf::from(&parts[0]);
    parts[1..]
        .iter()
        .map(|name| dir.join(name).to_string_lossy().into_owned())
        .collect()
}

pub(crate) async fn dialog_open_file_handler(
    body: Option<Json<OpenFileDialogReq>>,
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    if DIALOG_OPEN_LOCK
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err(err_resp(
            StatusCode::CONFLICT,
            "已有文件选择窗口打开中，请先完成选择或关闭窗口",
        ));
    }

    let req = body.map(|Json(r)| r).unwrap_or_default();
    let executable_mode = req
        .mode
        .as_deref()
        .is_some_and(|m| m.eq_ignore_ascii_case("executable"));
    let multiple = req.multiple.unwrap_or(false) && !executable_mode;

    tokio::task::spawn_blocking(move || {
        let _guard = DialogLockGuard;
        #[cfg(windows)]
        {
            let selected = open_native_file_dialog_win32(executable_mode, multiple);
            let valid: Vec<String> = selected
                .into_iter()
                .filter_map(|raw| {
                    let clean = strip_matching_outer_quotes(&raw);
                    let clean = clean.strip_prefix(r"\\?\").unwrap_or(clean);
                    (!clean.is_empty() && Path::new(clean).exists()).then(|| clean.to_string())
                })
                .collect();
            if let Some(first) = valid.first().cloned() {
                return Ok(Json(serde_json::json!({
                    "file_path": first,
                    "file_paths": valid,
                    "cancelled": false,
                })));
            }
            Ok(Json(serde_json::json!({
                "file_path": null,
                "file_paths": [],
                "cancelled": true,
            })))
        }
        #[cfg(target_os = "macos")]
        {
            let prompt = if executable_mode {
                "WaveCraft - Select Multiwfn executable"
            } else {
                "WaveCraft - Select quantum chemistry file"
            };
            let script = if multiple {
                format!(
                    "set fs to choose file with prompt \"{prompt}\" with multiple selections allowed\n\
                     set out to \"\"\n\
                     repeat with f in fs\n\
                       set out to out & (POSIX path of f) & linefeed\n\
                     end repeat\n\
                     return out"
                )
            } else {
                format!("POSIX path of (choose file with prompt \"{prompt}\")")
            };
            let out = std::process::Command::new("osascript")
                .args(["-e", &script])
                .output()
                .map_err(|e| err_resp(StatusCode::SERVICE_UNAVAILABLE, format!("无法启动 macOS 文件对话框: {e}")))?;
            let valid: Vec<String> = String::from_utf8_lossy(&out.stdout)
                .lines()
                .map(str::trim)
                .filter(|s| !s.is_empty() && Path::new(s).exists())
                .map(String::from)
                .collect();
            if let Some(first) = valid.first().cloned() {
                return Ok(Json(serde_json::json!({
                    "file_path": first,
                    "file_paths": valid,
                    "cancelled": false,
                })));
            }
            Ok(Json(serde_json::json!({
                "file_path": null,
                "file_paths": [],
                "cancelled": true,
            })))
        }
        #[cfg(all(unix, not(target_os = "macos")))]
        {
            let has_gui = std::env::var_os("DISPLAY").is_some()
                || std::env::var_os("WAYLAND_DISPLAY").is_some();
            if !has_gui {
                return Err(err_resp(
                    StatusCode::SERVICE_UNAVAILABLE,
                    "当前运行在无图形桌面环境（如 SSH 终端），无法弹出系统文件选择框；请直接粘贴路径或点击「上传本地文件」。",
                ));
            }
            let title = if executable_mode {
                "--title=WaveCraft - Select Multiwfn executable"
            } else {
                "--title=WaveCraft - Select wavefunction file"
            };
            let mut z_args = vec!["--file-selection", title];
            if multiple {
                z_args.push("--multiple");
                z_args.push("--separator=\n");
            }
            let output = std::process::Command::new("zenity")
                .args(&z_args)
                .output()
                .or_else(|_| {
                    let mut k_args = vec!["--getopenfilename", "."];
                    if multiple {
                        k_args.push("--multiple");
                        k_args.push("--separate-output");
                    }
                    std::process::Command::new("kdialog").args(&k_args).output()
                });
            match output {
                Ok(out) => {
                    let valid: Vec<String> = String::from_utf8_lossy(&out.stdout)
                        .lines()
                        .map(str::trim)
                        .filter(|s| !s.is_empty() && Path::new(s).exists())
                        .map(String::from)
                        .collect();
                    if let Some(first) = valid.first().cloned() {
                        return Ok(Json(serde_json::json!({
                            "file_path": first,
                            "file_paths": valid,
                            "cancelled": false,
                        })));
                    }
                    Ok(Json(serde_json::json!({
                        "file_path": null,
                        "file_paths": [],
                        "cancelled": true,
                    })))
                }
                Err(_) => Err(err_resp(
                    StatusCode::SERVICE_UNAVAILABLE,
                    "本机未检测到 zenity 或 kdialog 图形对话框程序，请安装 zenity 或直接输入/上传文件。",
                )),
            }
        }
    })
    .await
    .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, format!("调用文件对话框失败: {e}")))?
}

#[cfg(windows)]
#[allow(unsafe_code)]
fn open_native_folder_dialog_win32() -> Option<String> {
    use std::ffi::OsString;
    use std::os::windows::ffi::OsStringExt;

    #[repr(C)]
    #[allow(non_snake_case)]
    struct BrowseInfoW {
        hwndOwner: isize,
        pidlRoot: *const core::ffi::c_void,
        pszDisplayName: *mut u16,
        lpszTitle: *const u16,
        ulFlags: u32,
        lpfn: *const core::ffi::c_void,
        lParam: isize,
        iImage: i32,
    }

    #[link(name = "user32")]
    unsafe extern "system" {
        fn GetForegroundWindow() -> isize;
    }
    #[link(name = "ole32")]
    unsafe extern "system" {
        fn CoInitializeEx(pv_reserved: *mut core::ffi::c_void, dw_co_init: u32) -> i32;
        fn CoTaskMemFree(pv: *mut core::ffi::c_void);
    }
    #[link(name = "shell32")]
    unsafe extern "system" {
        fn SHBrowseForFolderW(lpbi: *mut BrowseInfoW) -> *mut core::ffi::c_void;
        fn SHGetPathFromIDListW(pidl: *const core::ffi::c_void, psz_path: *mut u16) -> i32;
    }

    const COINIT_APARTMENTTHREADED: u32 = 0x2;
    const BIF_RETURNONLYFSDIRS: u32 = 0x0001;
    const BIF_EDITBOX: u32 = 0x0010;
    const BIF_NEWDIALOGSTYLE: u32 = 0x0040;

    unsafe {
        let _ = CoInitializeEx(std::ptr::null_mut(), COINIT_APARTMENTTHREADED);
    }

    let mut display_buf = vec![0u16; 512];
    let title_w: Vec<u16> = "WaveCraft - 选择目标文件夹\0".encode_utf16().collect();
    let hwnd = unsafe { GetForegroundWindow() };

    let mut bi = BrowseInfoW {
        hwndOwner: hwnd,
        pidlRoot: std::ptr::null(),
        pszDisplayName: display_buf.as_mut_ptr(),
        lpszTitle: title_w.as_ptr(),
        ulFlags: BIF_RETURNONLYFSDIRS | BIF_EDITBOX | BIF_NEWDIALOGSTYLE,
        lpfn: std::ptr::null(),
        lParam: 0,
        iImage: 0,
    };

    let pidl = unsafe { SHBrowseForFolderW(&mut bi) };
    if pidl.is_null() {
        return None;
    }

    let mut path_buf = vec![0u16; 1024];
    let ok = unsafe { SHGetPathFromIDListW(pidl, path_buf.as_mut_ptr()) };
    unsafe { CoTaskMemFree(pidl) };
    if ok != 0 {
        let len = path_buf
            .iter()
            .position(|&c| c == 0)
            .unwrap_or(path_buf.len());
        let path = OsString::from_wide(&path_buf[..len])
            .to_string_lossy()
            .into_owned();
        if !path.is_empty() {
            return Some(path);
        }
    }
    None
}

pub(crate) async fn dialog_open_folder_handler(
) -> Result<impl IntoResponse, (StatusCode, Json<ApiError>)> {
    if DIALOG_OPEN_LOCK
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err(err_resp(
            StatusCode::CONFLICT,
            "已有系统选择窗口打开中，请先完成选择或关闭窗口",
        ));
    }

    tokio::task::spawn_blocking(move || {
        let _guard = DialogLockGuard;
        #[cfg(windows)]
        {
            if let Some(selected) = open_native_folder_dialog_win32() {
                let clean = strip_matching_outer_quotes(&selected);
                let clean = clean.strip_prefix(r"\\?\").unwrap_or(clean);
                if !clean.is_empty() && Path::new(clean).is_dir() {
                    return Ok(Json(serde_json::json!({
                        "dir_path": clean,
                        "cancelled": false,
                    })));
                }
            }
            Ok(Json(serde_json::json!({
                "dir_path": null,
                "cancelled": true,
            })))
        }
        #[cfg(target_os = "macos")]
        {
            let script = r#"POSIX path of (choose folder with prompt "WaveCraft - Select folder")"#;
            if let Ok(out) = std::process::Command::new("osascript")
                .args(["-e", script])
                .output()
            {
                let clean = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if !clean.is_empty() && Path::new(&clean).is_dir() {
                    return Ok(Json(serde_json::json!({
                        "dir_path": clean,
                        "cancelled": false,
                    })));
                }
            }
            Ok(Json(serde_json::json!({
                "dir_path": null,
                "cancelled": true,
            })))
        }
        #[cfg(all(unix, not(target_os = "macos")))]
        {
            let has_gui = std::env::var_os("DISPLAY").is_some()
                || std::env::var_os("WAYLAND_DISPLAY").is_some();
            if !has_gui {
                return Err(err_resp(
                    StatusCode::SERVICE_UNAVAILABLE,
                    "当前运行在无图形桌面环境（如 SSH 终端），无法弹出文件夹选择框，请直接手动输入目录路径。",
                ));
            }
            let output = std::process::Command::new("zenity")
                .args([
                    "--file-selection",
                    "--directory",
                    "--title=WaveCraft - Select folder",
                ])
                .output()
                .or_else(|_| {
                    std::process::Command::new("kdialog")
                        .args(["--getexistingdirectory", "."])
                        .output()
                });
            match output {
                Ok(out) => {
                    let clean = String::from_utf8_lossy(&out.stdout).trim().to_string();
                    if !clean.is_empty() && Path::new(&clean).is_dir() {
                        return Ok(Json(serde_json::json!({
                            "dir_path": clean,
                            "cancelled": false,
                        })));
                    }
                    Ok(Json(serde_json::json!({
                        "dir_path": null,
                        "cancelled": true,
                    })))
                }
                Err(_) => Err(err_resp(
                    StatusCode::SERVICE_UNAVAILABLE,
                    "本机未检测到 zenity 或 kdialog 图形对话框程序，请直接手动输入目录路径。",
                )),
            }
        }
    })
    .await
    .map_err(|e| err_resp(StatusCode::INTERNAL_SERVER_ERROR, format!("调用文件夹对话框失败: {e}")))?
}
