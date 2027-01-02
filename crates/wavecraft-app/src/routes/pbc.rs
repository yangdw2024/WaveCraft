use axum::{http::StatusCode, response::IntoResponse, Json};
use serde::Deserialize;
use std::path::PathBuf;

use crate::security::strip_matching_outer_quotes;

#[derive(Debug, Deserialize)]
pub(crate) struct PbcSupercellRequest {
    atoms: Vec<wavecraft_core::Atom3D>,
    unit_cell: wavecraft_core::UnitCell,
    na: usize,
    nb: usize,
    nc: usize,
}

pub(crate) async fn pbc_supercell_handler(
    Json(req): Json<PbcSupercellRequest>,
) -> impl IntoResponse {
    match tokio::task::spawn_blocking(move || {
        wavecraft_core::build_supercell(&req.atoms, &req.unit_cell, req.na, req.nb, req.nc)
    })
    .await
    {
        Ok(Ok(res)) => (
            StatusCode::OK,
            Json(serde_json::to_value(res).unwrap_or_default()),
        ),
        Ok(Err(msg)) => (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": msg })),
        ),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": format!("超胞计算线程异常: {e}") })),
        ),
    }
}

#[derive(Debug, Deserialize)]
pub(crate) struct PbcParseElectronicRequest {
    file_path: String,
    kind: Option<String>,
    fermi_ev: Option<f64>,
}

pub(crate) async fn pbc_parse_electronic_handler(
    Json(req): Json<PbcParseElectronicRequest>,
) -> impl IntoResponse {
    let raw = strip_matching_outer_quotes(req.file_path.trim());
    if raw.is_empty() || raw.contains('\0') || raw.contains('\r') || raw.contains('\n') {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "安全拦截: 非法文件路径" })),
        );
    }
    let path = PathBuf::from(&raw);
    if path
        .components()
        .any(|c| matches!(c, std::path::Component::ParentDir))
    {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "安全拦截: 不允许包含路径穿越段 (..)" })),
        );
    }
    let fname_upper = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_uppercase();
    let allowed_pbc = fname_upper.contains("DOSCAR")
        || fname_upper.contains("EIGENVAL")
        || fname_upper.ends_with(".PDOS")
        || fname_upper.ends_with(".DOS")
        || fname_upper.ends_with(".DAT")
        || fname_upper.ends_with(".BAND")
        || fname_upper.ends_with(".TXT");
    if !allowed_pbc {
        return (
            StatusCode::BAD_REQUEST,
            Json(
                serde_json::json!({ "error": "安全拦截: 仅支持 DOSCAR / EIGENVAL / .pdos / .dos / .dat / .band / .txt 电子态文件" }),
            ),
        );
    }
    if !path.is_file() {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": format!("文件不存在: {}", path.display()) })),
        );
    }
    let kind_req = req.kind.clone();
    let fermi_ev = req.fermi_ev;
    let parsed = tokio::task::spawn_blocking(move || -> Result<serde_json::Value, String> {
        let meta = std::fs::metadata(&path).map_err(|e| format!("读取文件信息失败: {e}"))?;
        if meta.len() > 32 * 1024 * 1024 {
            return Err("文件超过 32 MB 解析上限".to_string());
        }
        let raw_bytes = std::fs::read(&path).map_err(|e| format!("读取文件失败: {e}"))?;
        let content = wavecraft_core::parser::decode_text_bytes(&raw_bytes);
        let name_upper = path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_ascii_uppercase();
        let kind = kind_req
            .as_deref()
            .unwrap_or_else(|| {
                if name_upper.contains("EIGENVAL") {
                    "eigenval"
                } else if name_upper.ends_with(".PDOS") {
                    "cp2k_pdos"
                } else {
                    "doscar"
                }
            })
            .to_ascii_lowercase();

        match kind.as_str() {
            "eigenval" | "band" => {
                let data = wavecraft_core::parse_vasp_eigenval(&content, fermi_ev)?;
                Ok(serde_json::json!({ "kind": "band", "data": data }))
            }
            "cp2k_pdos" | "pdos" => {
                let data = wavecraft_core::parse_cp2k_pdos(&content)?;
                Ok(serde_json::json!({ "kind": "dos", "data": data }))
            }
            _ => {
                let data = wavecraft_core::parse_vasp_doscar(&content)?;
                Ok(serde_json::json!({ "kind": "dos", "data": data }))
            }
        }
    })
    .await;

    match parsed {
        Ok(Ok(val)) => (StatusCode::OK, Json(val)),
        Ok(Err(msg)) => (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": msg })),
        ),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": format!("PBC 电子态解析线程异常: {e}") })),
        ),
    }
}
