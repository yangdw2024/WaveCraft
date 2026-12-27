use serde::Deserialize;

#[derive(Deserialize)]
pub(crate) struct InspectReq {
    pub(crate) file_path: String,
}

#[derive(Deserialize)]
pub(crate) struct ChargeReq {
    pub(crate) file_path: String,
    pub(crate) method: String,
    pub(crate) timeout_secs: Option<u64>,
}

#[derive(Deserialize)]
pub(crate) struct ChargeCompareReq {
    pub(crate) file_path: String,
    pub(crate) methods: Vec<String>,
    pub(crate) timeout_secs: Option<u64>,
}

#[derive(Deserialize)]
pub(crate) struct BondReq {
    pub(crate) file_path: String,
    pub(crate) method: String,
    pub(crate) timeout_secs: Option<u64>,
}

#[derive(Deserialize)]
pub(crate) struct OrbitalCompReq {
    pub(crate) file_path: String,
    pub(crate) orbital_index: usize,
    pub(crate) method: Option<String>,
    pub(crate) timeout_secs: Option<u64>,
}

#[derive(Deserialize)]
pub(crate) struct OrbitalCubeReq {
    pub(crate) file_path: String,
    pub(crate) orbital_index: usize,
    pub(crate) grid_quality: Option<String>,
    pub(crate) isovalue: Option<f64>,
    #[serde(default)]
    pub(crate) omit_inline_mesh: Option<bool>,
    #[serde(default)]
    pub(crate) full_res: Option<bool>,
    pub(crate) timeout_secs: Option<u64>,
}

#[derive(Deserialize)]
pub(crate) struct RealspaceReq {
    pub(crate) file_path: String,
    pub(crate) func_id: String,
    pub(crate) grid_quality: Option<String>,
    pub(crate) isovalue: Option<f64>,
    pub(crate) plane: Option<String>,
    pub(crate) slice_index: Option<usize>,
    #[serde(default)]
    pub(crate) omit_inline_mesh: Option<bool>,
    #[serde(default)]
    pub(crate) full_res: Option<bool>,
    pub(crate) timeout_secs: Option<u64>,
}

#[derive(Deserialize)]
pub(crate) struct SliceQuery {
    pub(crate) plane: Option<String>,
    pub(crate) index: Option<usize>,
}

#[derive(Deserialize)]
pub(crate) struct IsoQuery {
    pub(crate) include_colors: Option<bool>,
    pub(crate) isovalue: Option<f64>,
    pub(crate) color_cube_id: Option<String>,
    pub(crate) color_mode: Option<String>,
    pub(crate) color_min: Option<f64>,
    pub(crate) color_max: Option<f64>,
    pub(crate) color_low: Option<String>,
    pub(crate) color_mid: Option<String>,
    pub(crate) color_high: Option<String>,
    #[serde(default)]
    pub(crate) full_res: Option<bool>,
}

#[derive(Deserialize)]
pub(crate) struct EspMappedReq {
    pub(crate) file_path: String,
    pub(crate) grid_quality: Option<String>,
    pub(crate) isovalue: Option<f64>,
    pub(crate) color_min_au: Option<f64>,
    pub(crate) color_max_au: Option<f64>,
    pub(crate) auto_range: Option<bool>,
    pub(crate) color_low: Option<String>,
    pub(crate) color_mid: Option<String>,
    pub(crate) color_high: Option<String>,
    #[serde(default)]
    pub(crate) omit_inline_mesh: Option<bool>,
    #[serde(default)]
    pub(crate) full_res: Option<bool>,
    pub(crate) timeout_secs: Option<u64>,
}

#[derive(Deserialize)]
pub(crate) struct DosReq {
    pub(crate) file_path: String,
    pub(crate) fwhm_ev: Option<f64>,
    pub(crate) broadening: Option<String>,
    pub(crate) num_points: Option<usize>,
    pub(crate) timeout_secs: Option<u64>,
}

#[derive(Deserialize)]
pub(crate) struct SpectrumReq {
    pub(crate) file_path: String,
    pub(crate) spec_type: String,
    pub(crate) fwhm: Option<f64>,
    pub(crate) broadening: Option<String>,
    pub(crate) num_points: Option<usize>,
}

#[derive(Deserialize)]
pub(crate) struct WeakReq {
    pub(crate) file_path: String,
    pub(crate) method: String,
    pub(crate) grid_quality: Option<String>,
    pub(crate) output_mode: Option<String>,
    pub(crate) fragment_atoms: Option<String>,
    pub(crate) isovalue: Option<f64>,
    #[serde(default)]
    pub(crate) omit_inline_mesh: Option<bool>,
    #[serde(default)]
    pub(crate) full_res: Option<bool>,
    pub(crate) timeout_secs: Option<u64>,
}

#[derive(Deserialize)]
pub(crate) struct SimpleFileReq {
    pub(crate) file_path: String,
    pub(crate) method: Option<String>,
    pub(crate) ring_atoms: Option<String>,
    pub(crate) timeout_secs: Option<u64>,
}

#[derive(Deserialize)]
pub(crate) struct PlanarityReq {
    pub(crate) file_path: String,
    pub(crate) heavy_only: Option<bool>,
    pub(crate) timeout_secs: Option<u64>,
}

#[derive(Deserialize)]
pub(crate) struct EspSurfaceReq {
    pub(crate) file_path: String,
    pub(crate) grid_spacing: Option<f64>,
    pub(crate) timeout_secs: Option<u64>,
}

#[derive(Deserialize)]
pub(crate) struct ExportReq {
    pub(crate) file_path: String,
    pub(crate) format: String,
    pub(crate) timeout_secs: Option<u64>,
}

#[derive(Deserialize)]
pub(crate) struct ExecuteRawReq {
    pub(crate) file_path: String,
    pub(crate) commands: Vec<String>,
    pub(crate) task_name: Option<String>,
    pub(crate) timeout_secs: Option<u64>,
}

#[derive(Deserialize)]
pub(crate) struct LineReq {
    pub(crate) file_path: String,
    pub(crate) func_id: String,
    pub(crate) atom1: usize,
    pub(crate) atom2: usize,
    pub(crate) timeout_secs: Option<u64>,
}

#[derive(Deserialize)]
pub(crate) struct DownloadQuery {
    pub(crate) path: String,
}
