use crate::parser::WavefunctionSummary;
use encoding_rs::GBK;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;
use tokio::process::Command;
use uuid::Uuid;

pub(crate) fn discover_gaussian_formchk_candidates(multiwfn_path: Option<&str>) -> Vec<PathBuf> {
    let exe_name = if cfg!(windows) {
        "formchk.exe"
    } else {
        "formchk"
    };
    let mut found: Vec<PathBuf> = Vec::new();
    let mut seen: std::collections::HashSet<PathBuf> = std::collections::HashSet::new();

    let mut push_if_file = |cand: PathBuf| {
        if cand.is_file() {
            let key = fs::canonicalize(&cand).unwrap_or_else(|_| cand.clone());
            if seen.insert(key) {
                found.push(cand);
            }
        }
    };

    // 1. Multiwfn settings.ini `formchkpath=`
    if let Some(mwfn) = multiwfn_path {
        if let Some(ini) = Path::new(mwfn).parent().map(|d| d.join("settings.ini")) {
            if let Ok(content) = fs::read_to_string(ini) {
                for line in content.lines() {
                    let trimmed = line.trim();
                    let lower = trimmed.to_ascii_lowercase();
                    if let Some(rest) = lower.strip_prefix("formchkpath=") {
                        let raw_val = &trimmed[trimmed.len() - rest.len()..];
                        let val = raw_val
                            .split("//")
                            .next()
                            .unwrap_or("")
                            .trim()
                            .trim_matches('"')
                            .trim_matches('\'');
                        if !val.is_empty() {
                            push_if_file(PathBuf::from(val));
                        }
                    }
                }
            }
        }
    }

    // 2. GAUSS_EXEDIR / G16ROOT env vars
    for env_key in ["GAUSS_EXEDIR", "G16ROOT", "G09ROOT"] {
        if let Some(val) = std::env::var_os(env_key) {
            for dir in std::env::split_paths(&val) {
                push_if_file(dir.join(exe_name));
                push_if_file(dir.join("g16").join(exe_name));
            }
        }
    }

    // 3. PATH
    if let Some(path_os) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_os) {
            push_if_file(dir.join(exe_name));
        }
    }

    found
}

/// Convert a Gaussian `.chk` binary checkpoint file into an ASCII-safe `.fchk` inside an isolated workspace dir.
pub(super) async fn convert_gaussian_chk_to_fchk(
    chk_path: &Path,
    work_dir_root: &str,
    multiwfn_path: Option<&str>,
) -> Result<PathBuf, String> {
    let candidates = discover_gaussian_formchk_candidates(multiwfn_path);
    if candidates.is_empty() {
        return Err("本机未探测到 formchk 可执行文件".to_string());
    }

    let conv_dir = PathBuf::from(work_dir_root)
        .join("gaussian_converted")
        .join(format!("chk_{}", &Uuid::new_v4().simple().to_string()[..8]));
    fs::create_dir_all(&conv_dir).map_err(|e| format!("创建 formchk 转换目录失败: {e}"))?;
    let staged_chk = conv_dir.join("wavecraft_g16.chk");
    let out_fchk = conv_dir.join("wavecraft_g16.fchk");
    fs::copy(chk_path, &staged_chk).map_err(|e| format!("复制 .chk 到临时目录失败: {e}"))?;

    let mut errors = Vec::new();
    for fchk_bin in &candidates {
        let _ = fs::remove_file(&out_fchk);
        match run_orca_cli(
            fchk_bin,
            &["wavecraft_g16.chk", "wavecraft_g16.fchk"],
            &conv_dir,
            60,
        )
        .await
        {
            Ok(_)
                if out_fchk.is_file()
                    && fs::metadata(&out_fchk).map(|m| m.len()).unwrap_or(0) > 64 =>
            {
                let _ = fs::remove_file(&staged_chk);
                return Ok(out_fchk);
            }
            Ok(out) => errors.push(format!(
                "{} 未生成有效 .fchk ({})",
                fchk_bin.display(),
                out.lines().last().unwrap_or("").trim()
            )),
            Err(e) => errors.push(e),
        }
    }
    let _ = fs::remove_dir_all(&conv_dir);
    Err(errors.join(" ; "))
}

pub(super) fn decode_process_bytes(bytes: &[u8]) -> String {
    if let Ok(s) = std::str::from_utf8(bytes) {
        s.to_string()
    } else {
        let (cow, _, _) = GBK.decode(bytes);
        cow.into_owned()
    }
}

pub(super) fn merge_summary(dst: &mut WavefunctionSummary, src: WavefunctionSummary) {
    if src.formula.is_some() {
        dst.formula = src.formula;
    }
    if src.total_energy_hartree.is_some() {
        dst.total_energy_hartree = src.total_energy_hartree;
    }
    if src.virial_ratio.is_some() {
        dst.virial_ratio = src.virial_ratio;
    }
    if src.num_electrons.is_some() {
        dst.num_electrons = src.num_electrons;
    }
    if src.alpha_electrons.is_some() {
        dst.alpha_electrons = src.alpha_electrons;
    }
    if src.beta_electrons.is_some() {
        dst.beta_electrons = src.beta_electrons;
    }
    if src.num_basis_functions.is_some() {
        dst.num_basis_functions = src.num_basis_functions;
    }
    if src.num_gtfs.is_some() {
        dst.num_gtfs = src.num_gtfs;
    }
    if src.num_atoms.is_some() {
        dst.num_atoms = src.num_atoms;
    }
    if src.net_charge.is_some() {
        dst.net_charge = src.net_charge;
    }
    if src.multiplicity.is_some() {
        dst.multiplicity = src.multiplicity;
    }
    if src.molecular_weight.is_some() {
        dst.molecular_weight = src.molecular_weight;
    }
    if src.point_group.is_some() {
        dst.point_group = src.point_group;
    }
    if src.wavefunction_type.is_some() {
        dst.wavefunction_type = src.wavefunction_type;
    }
    if src.occ_start.is_some() {
        dst.occ_start = src.occ_start;
    }
    if src.occ_end.is_some() {
        dst.occ_end = src.occ_end;
    }
    if src.title.is_some() {
        dst.title = src.title;
    }
    if src.is_unrestricted.is_some() {
        dst.is_unrestricted = src.is_unrestricted;
    }
    if src.core_electrons.is_some() {
        dst.core_electrons = src.core_electrons;
    }
}

/// Quickly check whether a `.json` file looks like an ORCA wavefunction JSON produced by `orca_2json`.
pub(super) fn looks_like_orca_json(path: &Path) -> bool {
    use std::io::Read;
    let Ok(mut f) = fs::File::open(path) else {
        return false;
    };
    let mut buf = vec![0u8; 8192];
    let n = f.read(&mut buf).unwrap_or(0);
    if n == 0 {
        return false;
    }
    let head = String::from_utf8_lossy(&buf[..n]);
    head.contains("\"Molecule\"")
        && (head.contains("\"MolecularOrbitals\"")
            || head.contains("\"Atoms\"")
            || head.contains("\"CoordinateUnits\""))
}

/// Extract `orca_2mklpath=` from Multiwfn's `settings.ini` if present.
pub(super) fn read_orca_2mkl_from_settings_ini(multiwfn_path: Option<&str>) -> Option<PathBuf> {
    let mwfn = multiwfn_path?;
    let ini = Path::new(mwfn).parent()?.join("settings.ini");
    let content = fs::read_to_string(ini).ok()?;
    for line in content.lines() {
        let trimmed = line.trim();
        let lower = trimmed.to_ascii_lowercase();
        if let Some(rest) = lower.strip_prefix("orca_2mklpath=") {
            let raw_val = &trimmed[trimmed.len() - rest.len()..];
            let val = raw_val
                .split("//")
                .next()
                .unwrap_or("")
                .trim()
                .trim_matches('"')
                .trim_matches('\'');
            if !val.is_empty() {
                let p = PathBuf::from(val);
                if p.is_file() {
                    return Some(p);
                }
            }
        }
    }
    None
}

/// Discover all locally installed ORCA utility binaries (`orca_2mkl` or `orca_2json`) across
/// Multiwfn's `settings.ini` (+ sibling ORCA version folders), `ORCA_HOME`/`ORCA_DIR`, `PATH`,
/// and standard system roots — zero personal hardcoded paths.
pub(crate) fn discover_orca_tool_candidates(
    tool_stem: &str,
    multiwfn_path: Option<&str>,
) -> Vec<PathBuf> {
    let exe_name = if cfg!(windows) {
        format!("{tool_stem}.exe")
    } else {
        tool_stem.to_string()
    };
    let mut found: Vec<PathBuf> = Vec::new();
    let mut seen: std::collections::HashSet<PathBuf> = std::collections::HashSet::new();

    fn push_if_file(
        cand: PathBuf,
        found: &mut Vec<PathBuf>,
        seen: &mut std::collections::HashSet<PathBuf>,
    ) {
        if cand.is_file() {
            let key = fs::canonicalize(&cand).unwrap_or_else(|_| cand.clone());
            if seen.insert(key) {
                found.push(cand);
            }
        }
    }

    fn scan_orca_parent(
        orca_dir: &Path,
        exe_name: &str,
        found: &mut Vec<PathBuf>,
        seen: &mut std::collections::HashSet<PathBuf>,
    ) {
        if let Some(parent) = orca_dir.parent() {
            if let Ok(rd) = fs::read_dir(parent) {
                for entry in rd.flatten() {
                    let p = entry.path();
                    if p.is_dir() {
                        let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
                        if name.contains("orca") {
                            push_if_file(p.join(exe_name), found, seen);
                        }
                    }
                }
            }
        }
    }

    // 1. Multiwfn settings.ini `orca_2mklpath=` + sibling ORCA versions
    if let Some(ini_mkl) = read_orca_2mkl_from_settings_ini(multiwfn_path) {
        if tool_stem == "orca_2mkl" {
            push_if_file(ini_mkl.clone(), &mut found, &mut seen);
        } else if let Some(dir) = ini_mkl.parent() {
            push_if_file(dir.join(&exe_name), &mut found, &mut seen);
        }
        if let Some(dir) = ini_mkl.parent() {
            scan_orca_parent(dir, &exe_name, &mut found, &mut seen);
        }
    }

    // 2. ORCA_HOME / ORCA_DIR env vars
    for env_key in ["ORCA_HOME", "ORCA_DIR"] {
        if let Some(val) = std::env::var_os(env_key) {
            let dir = PathBuf::from(val);
            push_if_file(dir.join(&exe_name), &mut found, &mut seen);
            scan_orca_parent(&dir, &exe_name, &mut found, &mut seen);
        }
    }

    // 3. All matching directories in PATH (+ sibling ORCA versions next to them)
    if let Some(path_os) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_os) {
            let cand = dir.join(&exe_name);
            if cand.is_file() {
                push_if_file(cand, &mut found, &mut seen);
                scan_orca_parent(&dir, &exe_name, &mut found, &mut seen);
            }
        }
    }

    // 4. Generic OS install roots via env vars (zero hardcoded drive letters)
    let mut generic_roots: Vec<PathBuf> = Vec::new();
    if cfg!(windows) {
        if let Some(pf) = std::env::var_os("ProgramFiles") {
            generic_roots.push(PathBuf::from(pf));
        }
    } else {
        generic_roots.push(PathBuf::from("/opt"));
        generic_roots.push(PathBuf::from("/usr/local"));
        generic_roots.push(PathBuf::from("/usr/bin"));
    }
    for rp in generic_roots {
        if rp.is_dir() {
            push_if_file(rp.join(&exe_name), &mut found, &mut seen);
            if let Ok(rd) = fs::read_dir(&rp) {
                for entry in rd.flatten() {
                    let p = entry.path();
                    if p.is_dir()
                        && entry
                            .file_name()
                            .to_string_lossy()
                            .to_ascii_lowercase()
                            .contains("orca")
                    {
                        push_if_file(p.join(&exe_name), &mut found, &mut seen);
                    }
                }
            }
        }
    }

    found
}

pub(super) async fn run_orca_cli(
    bin: &Path,
    args: &[&str],
    cwd: &Path,
    timeout_secs: u64,
) -> Result<String, String> {
    let mut cmd = Command::new(bin);
    cmd.args(args)
        .current_dir(cwd)
        .kill_on_drop(true)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let child = cmd
        .spawn()
        .map_err(|e| format!("启动 {} 失败: {e}", bin.display()))?;
    let output = tokio::time::timeout(Duration::from_secs(timeout_secs), child.wait_with_output())
        .await
        .map_err(|_| format!("{} 执行超时 ({timeout_secs}s)", bin.display()))?
        .map_err(|e| format!("等待 {} 输出失败: {e}", bin.display()))?;

    let combined = format!(
        "{}\n{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    if output.status.success() {
        Ok(combined)
    } else {
        let snippet: String = combined
            .lines()
            .filter(|l| !l.trim().is_empty())
            .rev()
            .take(4)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect::<Vec<_>>()
            .join(" | ");
        Err(format!(
            "{} 失败 (exit={:?}): {}",
            bin.file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("orca_tool"),
            output.status.code(),
            snippet
        ))
    }
}

/// Convert an ORCA `.gbw` file to `.molden.input` inside an isolated ASCII-safe workspace directory,
/// automatically trying every locally installed ORCA version's `orca_2mkl`.
pub(super) async fn convert_orca_gbw_to_molden(
    gbw_path: &Path,
    work_dir_root: &str,
    multiwfn_path: Option<&str>,
) -> Result<PathBuf, String> {
    let candidates = discover_orca_tool_candidates("orca_2mkl", multiwfn_path);
    if candidates.is_empty() {
        return Err("本机未探测到任何 orca_2mkl 可执行文件".to_string());
    }

    let conv_dir = PathBuf::from(work_dir_root)
        .join("orca_converted")
        .join(format!("gbw_{}", &Uuid::new_v4().simple().to_string()[..8]));
    fs::create_dir_all(&conv_dir).map_err(|e| format!("创建 ORCA 转换目录失败: {e}"))?;
    let staged_gbw = conv_dir.join("wavecraft_orca.gbw");
    fs::copy(gbw_path, &staged_gbw).map_err(|e| format!("复制 .gbw 到临时目录失败: {e}"))?;

    let mut errors = Vec::new();
    for mkl_bin in &candidates {
        let out_molden = conv_dir.join("wavecraft_orca.molden.input");
        let _ = fs::remove_file(&out_molden);
        match run_orca_cli(mkl_bin, &["wavecraft_orca", "-molden"], &conv_dir, 45).await {
            Ok(_)
                if out_molden.is_file()
                    && fs::metadata(&out_molden).map(|m| m.len()).unwrap_or(0) > 64 =>
            {
                let _ = fs::remove_file(&staged_gbw);
                return Ok(out_molden);
            }
            Ok(out) => {
                errors.push(format!(
                    "{} 未生成有效 .molden.input ({})",
                    mkl_bin.display(),
                    out.lines().last().unwrap_or("").trim()
                ));
            }
            Err(e) => {
                errors.push(e);
            }
        }
    }
    let _ = fs::remove_dir_all(&conv_dir);
    Err(errors.join(" ; "))
}

/// Convert a cross-version ORCA `.json` (exported via `orca_2json`) into `.molden.input`
/// by invoking local `orca_2json <base> -gbw` followed by matching `orca_2mkl <base> -molden`.
pub(super) async fn convert_orca_json_to_molden(
    json_path: &Path,
    work_dir_root: &str,
    multiwfn_path: Option<&str>,
) -> Result<PathBuf, String> {
    let json_bins = discover_orca_tool_candidates("orca_2json", multiwfn_path);
    if json_bins.is_empty() {
        return Err("本机未探测到 orca_2json 可执行文件".to_string());
    }

    let conv_dir = PathBuf::from(work_dir_root)
        .join("orca_converted")
        .join(format!(
            "json_{}",
            &Uuid::new_v4().simple().to_string()[..8]
        ));
    fs::create_dir_all(&conv_dir).map_err(|e| format!("创建 ORCA JSON 转换目录失败: {e}"))?;
    let staged_json = conv_dir.join("wavecraft_orca.json");
    fs::copy(json_path, &staged_json).map_err(|e| format!("复制 .json 到临时目录失败: {e}"))?;

    let mkl_name = if cfg!(windows) {
        "orca_2mkl.exe"
    } else {
        "orca_2mkl"
    };
    let mut errors = Vec::new();
    for jbin in &json_bins {
        let out_gbw_copy = conv_dir.join("wavecraft_orca_copy.gbw");
        let out_gbw_plain = conv_dir.join("wavecraft_orca.gbw");
        let _ = fs::remove_file(&out_gbw_copy);
        let _ = fs::remove_file(&out_gbw_plain);

        if let Err(e) = run_orca_cli(jbin, &["wavecraft_orca.json", "-gbw"], &conv_dir, 45).await {
            errors.push(e);
            continue;
        }
        let (gbw_stem, generated_gbw) = if out_gbw_copy.is_file() {
            ("wavecraft_orca_copy", out_gbw_copy)
        } else if out_gbw_plain.is_file() {
            ("wavecraft_orca", out_gbw_plain)
        } else {
            errors.push(format!("{} 未生成 .gbw 文件", jbin.display()));
            continue;
        };
        let out_molden = conv_dir.join(format!("{gbw_stem}.molden.input"));
        let _ = fs::remove_file(&out_molden);

        // Prefer the matching orca_2mkl in the exact same ORCA directory!
        let sibling_mkl = jbin
            .parent()
            .map(|d| d.join(mkl_name))
            .filter(|p| p.is_file());
        let mkl_bin = sibling_mkl.or_else(|| {
            discover_orca_tool_candidates("orca_2mkl", multiwfn_path)
                .into_iter()
                .next()
        });
        let Some(mkl_bin) = mkl_bin else {
            errors.push("已生成 .gbw 但未找到配套 orca_2mkl".to_string());
            continue;
        };
        match run_orca_cli(&mkl_bin, &[gbw_stem, "-molden"], &conv_dir, 45).await {
            Ok(_)
                if out_molden.is_file()
                    && fs::metadata(&out_molden).map(|m| m.len()).unwrap_or(0) > 64 =>
            {
                let _ = fs::remove_file(&staged_json);
                let _ = fs::remove_file(&generated_gbw);
                return Ok(out_molden);
            }
            Ok(_) => errors.push("orca_2mkl 未输出有效 .molden.input".to_string()),
            Err(e) => errors.push(e),
        }
    }
    let _ = fs::remove_dir_all(&conv_dir);
    Err(errors.join(" ; "))
}
