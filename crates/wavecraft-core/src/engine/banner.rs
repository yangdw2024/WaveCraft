use std::path::Path;
use std::process::Stdio;
use std::time::Duration;
use tokio::process::Command;
use super::converters::decode_process_bytes;
use super::MultiwfnVersionInfo;

/// Parse Multiwfn's startup banner:
/// - legacy: `Version 3.8, update date: 2026-Jan-7`
/// - 2026.12+: `Version 2026.12.11 (release date is the same as version name)`
pub fn parse_multiwfn_banner(output: &str) -> MultiwfnVersionInfo {
    for line in output.lines() {
        let trimmed = line.trim();
        let lower = trimmed.to_ascii_lowercase();
        if lower.starts_with("version ") {
            let after_ver = trimmed[8..].trim();
            if lower.contains("release date is the same as version") {
                let ver_tok = after_ver
                    .split_whitespace()
                    .next()
                    .map(|s| s.trim_end_matches(',').to_string())
                    .filter(|s| !s.is_empty());
                return MultiwfnVersionInfo {
                    version: ver_tok.clone(),
                    release_date: ver_tok,
                    banner_line: Some(trimmed.to_string()),
                };
            }
            let mut parts = after_ver.splitn(2, ',');
            let version = parts
                .next()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            let release_date = parts.next().and_then(|rest| {
                let r_lower = rest.to_ascii_lowercase();
                for marker in ["update date:", "release date:", "date:"] {
                    if let Some(idx) = r_lower.find(marker) {
                        let d = rest[idx + marker.len()..].trim();
                        if !d.is_empty() {
                            return Some(d.to_string());
                        }
                    }
                }
                None
            });
            return MultiwfnVersionInfo {
                version,
                release_date,
                banner_line: Some(trimmed.to_string()),
            };
        }
    }
    MultiwfnVersionInfo::default()
}

pub(crate) async fn probe_multiwfn_banner_exe(mwfn_exe: &Path) -> MultiwfnVersionInfo {
    let mut cmd = Command::new(mwfn_exe);
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(dir) = mwfn_exe.parent() {
        cmd.current_dir(dir);
    }
    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let Ok(child) = cmd.spawn() else {
        return MultiwfnVersionInfo::default();
    };
    let Ok(Ok(out)) = tokio::time::timeout(Duration::from_secs(5), child.wait_with_output()).await
    else {
        return MultiwfnVersionInfo::default();
    };
    let text = decode_process_bytes(&out.stdout);
    parse_multiwfn_banner(&text)
}
