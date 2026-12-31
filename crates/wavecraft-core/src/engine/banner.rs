use std::path::Path;
use std::process::Stdio;
use std::sync::OnceLock;
use std::time::Duration;
use regex::Regex;
use tokio::process::Command;
use super::converters::decode_process_bytes;
use super::MultiwfnVersionInfo;

fn strip_ansi_sgr(input: &str) -> std::borrow::Cow<'_, str> {
    static SGR_RE: OnceLock<Option<Regex>> = OnceLock::new();
    let re = SGR_RE.get_or_init(|| Regex::new(r"\x1b\[[0-9;]*m").ok());
    match re {
        Some(r) => r.replace_all(input, ""),
        None => std::borrow::Cow::Borrowed(input),
    }
}

/// Parse Multiwfn's startup banner:
/// - legacy: `Version 3.8, update date: 2026-Jan-7`
/// - 2026.12+: `Version 2026.12.11 (release date is the same as version name)`
pub fn parse_multiwfn_banner(output: &str) -> MultiwfnVersionInfo {
    let plain = strip_ansi_sgr(output);
    for line in plain.lines() {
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
    let probe_dir = std::env::temp_dir().join(format!(
        "wc_probe_{}",
        uuid::Uuid::new_v4().simple()
    ));
    let _ = std::fs::create_dir_all(&probe_dir);
    let _ = std::fs::write(probe_dir.join("settings.ini"), "isilent= 1\nnthreads= 1\n");

    let mut cmd = Command::new(mwfn_exe);
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .current_dir(&probe_dir);
    if let Some(dir) = mwfn_exe.parent() {
        cmd.env("Multiwfnpath", dir);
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
    let child = match cmd.spawn() {
        Ok(c) => c,
        Err(_) => {
            let _ = std::fs::remove_dir_all(&probe_dir);
            return MultiwfnVersionInfo::default();
        }
    };
    let res = tokio::time::timeout(Duration::from_secs(5), child.wait_with_output()).await;
    let _ = std::fs::remove_dir_all(&probe_dir);
    let Ok(Ok(out)) = res else {
        return MultiwfnVersionInfo::default();
    };
    let text = decode_process_bytes(&out.stdout);
    parse_multiwfn_banner(&text)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_linux_ansi_colored_2026_12_28_banner() {
        let raw = "\x1b[1;32m Version 2026.12.28 (release date is the same as version name)\x1b[0m\n";
        let info = parse_multiwfn_banner(raw);
        assert_eq!(info.version.as_deref(), Some("2026.12.28"));
        assert_eq!(info.release_date.as_deref(), Some("2026.12.28"));
        assert!(info.supports_2026_12_24_features());
    }

    #[test]
    fn parses_legacy_ansi_banner() {
        let raw = "\x1b[36mVersion 3.8, update date: 2026-Jan-7\x1b[0m\n";
        let info = parse_multiwfn_banner(raw);
        assert_eq!(info.version.as_deref(), Some("3.8"));
        assert_eq!(info.release_date.as_deref(), Some("2026-Jan-7"));
        assert!(!info.supports_2026_12_24_features());
    }
}
