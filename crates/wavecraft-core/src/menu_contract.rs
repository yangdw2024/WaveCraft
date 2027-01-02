use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::sync::OnceLock;

const BUNDLED_CONTRACTS_JSON: &str = include_str!("../menu_contracts.json");

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct MenuKeywordRule {
    pub keywords: Vec<String>,
    pub fallback_code: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct EspSurfaceContract {
    pub main_keywords: Vec<String>,
    pub set_isovalue_keywords: Vec<String>,
    pub spacing_keywords: Vec<String>,
    pub start_keywords: Vec<String>,
    pub histogram_keywords: Vec<String>,
    pub unit_kcal_keywords: Vec<String>,
    pub unit_kcal_fallback_code: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct ChargeMenuContract {
    pub main_keywords: Vec<String>,
    pub methods: BTreeMap<String, MenuKeywordRule>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct MenuContractEntry {
    pub id: String,
    pub supports_hly_charge: bool,
    pub esp_surface_menu: EspSurfaceContract,
    pub charge_menu: ChargeMenuContract,
}

#[derive(Debug, Clone, Deserialize)]
struct EspSurfaceOverride {
    unit_kcal_fallback_code: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct ChargeMenuOverride {
    methods: Option<BTreeMap<String, MenuKeywordRule>>,
}

#[derive(Debug, Clone, Deserialize)]
struct MenuContractOverride {
    id: String,
    min_release_date: String,
    supports_hly_charge: Option<bool>,
    esp_surface_menu: Option<EspSurfaceOverride>,
    charge_menu: Option<ChargeMenuOverride>,
}

#[derive(Debug, Clone, Deserialize)]
struct MenuContractFile {
    default: MenuContractEntry,
    overrides: Vec<MenuContractOverride>,
}

static CONTRACTS: OnceLock<Result<MenuContractFile, String>> = OnceLock::new();
static LINE_OPT_RE: OnceLock<Option<Regex>> = OnceLock::new();
static INLINE_OPT_RE: OnceLock<Option<Regex>> = OnceLock::new();

fn contracts_file() -> Result<&'static MenuContractFile, String> {
    match CONTRACTS.get_or_init(|| {
        serde_json::from_str::<MenuContractFile>(BUNDLED_CONTRACTS_JSON)
            .map_err(|e| format!("解析内置 menu_contracts.json 失败: {e}"))
    }) {
        Ok(f) => Ok(f),
        Err(e) => Err(e.clone()),
    }
}

/// Normalize Multiwfn release date strings like `"2026.12.11"`, `"2026-Jan-7"`, or `"2026-12-11"`
/// into comparable `"YYYY-MM-DD"` format.
pub fn normalize_release_date(raw: &str) -> Option<String> {
    let s = raw.trim();
    if s.is_empty() {
        return None;
    }
    let parts: Vec<&str> = s.split(['.', '-', '/']).collect();
    if parts.len() != 3 {
        return None;
    }
    let year: u32 = parts[0].parse().ok()?;
    let month: u32 = match parts[1].to_ascii_lowercase().as_str() {
        "jan" | "1" | "01" => 1,
        "feb" | "2" | "02" => 2,
        "mar" | "3" | "03" => 3,
        "apr" | "4" | "04" => 4,
        "may" | "5" | "05" => 5,
        "jun" | "6" | "06" => 6,
        "jul" | "7" | "07" => 7,
        "aug" | "8" | "08" => 8,
        "sep" | "9" | "09" => 9,
        "oct" | "10" => 10,
        "nov" | "11" => 11,
        "dec" | "12" => 12,
        _ => return None,
    };
    let day: u32 = parts[2].parse().ok()?;
    if !(1..=31).contains(&day) {
        return None;
    }
    Some(format!("{year:04}-{month:02}-{day:02}"))
}

/// Build the effective bundled contract for a detected Multiwfn release date.
pub fn resolve_contract_for_release(
    release_date: Option<&str>,
) -> Result<MenuContractEntry, String> {
    let file = contracts_file()?;
    let mut active = file.default.clone();
    let Some(norm) = release_date.and_then(normalize_release_date) else {
        return Ok(active);
    };

    for ov in &file.overrides {
        if norm >= ov.min_release_date {
            active.id = ov.id.clone();
            if let Some(flag) = ov.supports_hly_charge {
                active.supports_hly_charge = flag;
            }
            if let Some(esp_ov) = &ov.esp_surface_menu {
                if let Some(code) = &esp_ov.unit_kcal_fallback_code {
                    active.esp_surface_menu.unit_kcal_fallback_code = code.clone();
                }
            }
            if let Some(chg_ov) = &ov.charge_menu {
                if let Some(methods) = &chg_ov.methods {
                    for (k, v) in methods {
                        active.charge_menu.methods.insert(k.clone(), v.clone());
                    }
                }
            }
        }
    }
    Ok(active)
}

/// Parse Multiwfn menu lines such as `"  5 Hirshfeld atomic charge"` or `"-1 Return"`
/// as well as inline colon-separated unit choices like `"1: a.u., 2: eV, 3: kcal/mol"`.
pub fn parse_menu_options(stdout: &str) -> Vec<(String, String)> {
    let line_re = LINE_OPT_RE.get_or_init(|| Regex::new(r"^\s*(-?\d+)\s+([^\r\n:]+?)\s*$").ok());
    let inline_re = INLINE_OPT_RE.get_or_init(|| Regex::new(r"(-?\d+)\s*:\s*([^,\r\n;]+)").ok());

    let mut out = Vec::new();
    for line in stdout.lines() {
        let mut matched_inline = false;
        if line.contains(':') {
            if let Some(re) = inline_re.as_ref() {
                let matches: Vec<_> = re.captures_iter(line).collect();
                if matches.len() >= 2 {
                    matched_inline = true;
                    for cap in matches {
                        out.push((cap[1].trim().to_string(), cap[2].trim().to_string()));
                    }
                }
            }
        }
        if !matched_inline {
            if let Some(re) = line_re.as_ref() {
                if let Some(cap) = re.captures(line) {
                    let desc = cap[2].trim();
                    // Skip purely numeric table rows
                    if desc.chars().any(|c| c.is_ascii_alphabetic()) {
                        out.push((cap[1].trim().to_string(), desc.to_string()));
                    }
                }
            }
        }
    }
    out
}

/// Resolve a menu option number semantically by case-insensitive keyword matching.
/// Fails closed if no option matches so silent wrong-menu execution never happens.
pub fn resolve_menu_choice(stdout: &str, keywords: &[&str]) -> Result<String, String> {
    let opts = parse_menu_options(stdout);
    let lowered_keys: Vec<String> = keywords.iter().map(|k| k.to_ascii_lowercase()).collect();
    for (code, desc) in &opts {
        let d = desc.to_ascii_lowercase();
        if lowered_keys.iter().any(|k| d.contains(k.as_str())) {
            return Ok(code.clone());
        }
    }
    let preview: Vec<String> = opts
        .iter()
        .take(12)
        .map(|(c, d)| format!("{c}: {d}"))
        .collect();
    Err(format!(
        "无法按关键字 {:?} 匹配 Multiwfn 菜单选项（已捕获前 {} 项: [{}]）",
        keywords,
        preview.len(),
        preview.join(" | ")
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_release_date_normalization_and_override() {
        assert_eq!(
            normalize_release_date("2026-Jan-7").as_deref(),
            Some("2026-01-07")
        );
        assert_eq!(
            normalize_release_date("2026.12.11").as_deref(),
            Some("2026-12-11")
        );
        assert_eq!(normalize_release_date("invalid"), None);

        let old_c = resolve_contract_for_release(Some("2026-Jan-7")).ok();
        assert_eq!(old_c.as_ref().map(|c| c.supports_hly_charge), Some(false));
        assert_eq!(old_c.as_ref().map(|c| c.id.as_str()), Some("default_3.8"));

        let new_c = resolve_contract_for_release(Some("2026.12.11")).ok();
        assert_eq!(new_c.as_ref().map(|c| c.supports_hly_charge), Some(true));
        assert_eq!(
            new_c.as_ref().map(|c| c.id.as_str()),
            Some("multiwfn_2026_12_11")
        );
        assert_eq!(
            new_c
                .as_ref()
                .map(|c| c.esp_surface_menu.unit_kcal_fallback_code.as_str()),
            Some("3")
        );
    }

    #[test]
    fn test_semantic_resolution_inline_unit_and_menu7_shift() {
        let unit_prompt = "Select unit for output: 1: a.u., 2: eV, 3: kcal/mol\n";
        assert_eq!(
            resolve_menu_choice(unit_prompt, &["kcal/mol"])
                .ok()
                .as_deref(),
            Some("3")
        );
        assert_eq!(
            resolve_menu_choice(unit_prompt, &["ev"]).ok().as_deref(),
            Some("2")
        );

        // Simulate Multiwfn shifting Hirshfeld from 1 to 2 and adding HLY at 19
        let shifted_menu = "\
 -1 Return
  1 Mulliken atomic charge
  2 Hirshfeld atomic charge
 19 Hu-Lu-Yang (HLY) atomic charge
";
        assert_eq!(
            resolve_menu_choice(shifted_menu, &["hirshfeld"])
                .ok()
                .as_deref(),
            Some("2")
        );
        assert_eq!(
            resolve_menu_choice(shifted_menu, &["hly", "hu-lu-yang"])
                .ok()
                .as_deref(),
            Some("19")
        );
        assert!(resolve_menu_choice(shifted_menu, &["nonexistent_method"]).is_err());
    }
}
