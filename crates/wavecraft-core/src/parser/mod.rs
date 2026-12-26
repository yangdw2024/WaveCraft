use encoding_rs::{GBK, UTF_16BE, UTF_16LE};

pub mod coupling;
pub mod energy_profile;
pub use coupling::{
    parse_transfer_integral, CouplingMatrix, TransferIntegralPair, TransferIntegralResult,
};
pub use energy_profile::{
    extract_energy_profile_point, parse_energy_profile_text, EnergyProfileExtractedPoint,
    ExtractedExcitedState,
};

/// Compile a static regex exactly once using OnceLock (zero repeated compile overhead).
macro_rules! cached_re {
    ($pat:expr) => {{
        static RE: ::std::sync::OnceLock<::regex::Regex> = ::std::sync::OnceLock::new();
        RE.get_or_init(|| ::regex::Regex::new($pat).expect("valid static regex"))
    }};
}
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::io::{BufRead, Read};
use std::path::Path;

use crate::cube::{BOHR_TO_ANGSTROM, HARTREE_TO_EV};

pub(super) const MAX_LINE_BYTES: u64 = 4 * 1024 * 1024;
pub(super) const MAX_STREAM_ARRAY_ITEMS: usize = 2_000_000;

/// Decode raw text bytes from quantum chemistry outputs into a UTF-8 `String`.
/// Handles UTF-16LE/BE BOM (e.g. Windows PowerShell `orca job.inp > job.out`),
/// UTF-8 BOM, plain UTF-8, and GBK (Windows Chinese locales).
pub fn decode_text_bytes(bytes: &[u8]) -> String {
    if bytes.starts_with(&[0xFF, 0xFE]) {
        let (cow, _) = UTF_16LE.decode_without_bom_handling(&bytes[2..]);
        return cow.into_owned();
    }
    if bytes.starts_with(&[0xFE, 0xFF]) {
        let (cow, _) = UTF_16BE.decode_without_bom_handling(&bytes[2..]);
        return cow.into_owned();
    }
    let slice = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);
    if let Ok(s) = std::str::from_utf8(slice) {
        return s.to_string();
    }
    let (cow, _, _) = GBK.decode(slice);
    cow.into_owned()
}

/// Byte-level streaming line reader that handles both UTF-8 and GBK (Windows Chinese locales)
/// without silently dropping non-UTF-8 lines, while bounding maximum single-line allocation.
pub(super) struct LossyLines<R: BufRead> {
    reader: R,
    buf: Vec<u8>,
}

impl<R: BufRead> LossyLines<R> {
    pub(super) fn new(reader: R) -> Self {
        Self {
            reader,
            buf: Vec::with_capacity(256),
        }
    }
}

impl<R: BufRead> Iterator for LossyLines<R> {
    type Item = String;

    fn next(&mut self) -> Option<Self::Item> {
        self.buf.clear();
        let mut limited = (&mut self.reader).take(MAX_LINE_BYTES);
        match limited.read_until(b'\n', &mut self.buf) {
            Ok(0) | Err(_) => None,
            Ok(_) => {
                while matches!(self.buf.last(), Some(b'\n' | b'\r')) {
                    self.buf.pop();
                }
                if let Ok(s) = std::str::from_utf8(&self.buf) {
                    Some(s.to_string())
                } else {
                    let (cow, _, _) = GBK.decode(&self.buf);
                    Some(cow.into_owned())
                }
            }
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Atom3D {
    pub index: usize,
    pub symbol: String,
    pub atomic_number: u8,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub color: String,
    pub covalent_radius: f64,
    pub vdw_radius: f64,
    pub charge: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BondLink {
    pub atom1: usize,
    pub atom2: usize,
    pub symbol1: String,
    pub symbol2: String,
    pub length: f64,
    pub order: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UnitCell {
    pub a: f64,
    pub b: f64,
    pub c: f64,
    pub alpha: f64,
    pub beta: f64,
    pub gamma: f64,
    /// Lattice vectors `[a_vec, b_vec, c_vec]` in Angstrom.
    pub vectors: [[f64; 3]; 3],
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub space_group: Option<String>,
    pub source: String,
}

/// Convert crystallographic cell parameters `(a, b, c, alpha, beta, gamma)` (Å, deg)
/// into Cartesian lattice vectors `[a_vec, b_vec, c_vec]` using the standard convention
/// where `a` lies along +X and `b` lies in the XY plane.
pub fn unit_cell_vectors(
    a: f64,
    b: f64,
    c: f64,
    alpha_deg: f64,
    beta_deg: f64,
    gamma_deg: f64,
) -> [[f64; 3]; 3] {
    let alpha = alpha_deg.to_radians();
    let beta = beta_deg.to_radians();
    let gamma = gamma_deg.to_radians();
    let cos_a = alpha.cos();
    let cos_b = beta.cos();
    let cos_g = gamma.cos();
    let sin_g = gamma.sin().max(1e-9);

    let ax = a;
    let bx = b * cos_g;
    let by = b * sin_g;
    let cx = c * cos_b;
    let cy = c * (cos_a - cos_b * cos_g) / sin_g;
    let cz_sq = (c * c - cx * cx - cy * cy).max(0.0);
    let cz = cz_sq.sqrt();
    [[ax, 0.0, 0.0], [bx, by, 0.0], [cx, cy, cz]]
}

pub(super) fn vectors_to_cell_params(v: [[f64; 3]; 3]) -> (f64, f64, f64, f64, f64, f64) {
    let norm = |u: [f64; 3]| (u[0] * u[0] + u[1] * u[1] + u[2] * u[2]).sqrt();
    let dot = |u: [f64; 3], w: [f64; 3]| u[0] * w[0] + u[1] * w[1] + u[2] * w[2];
    let a = norm(v[0]);
    let b = norm(v[1]);
    let c = norm(v[2]);
    let angle = |u: [f64; 3], w: [f64; 3], lu: f64, lw: f64| -> f64 {
        if lu < 1e-9 || lw < 1e-9 {
            return 90.0;
        }
        (dot(u, w) / (lu * lw)).clamp(-1.0, 1.0).acos().to_degrees()
    };
    let alpha = angle(v[1], v[2], b, c);
    let beta = angle(v[0], v[2], a, c);
    let gamma = angle(v[0], v[1], a, b);
    (a, b, c, alpha, beta, gamma)
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct WavefunctionSummary {
    pub formula: Option<String>,
    pub total_energy_hartree: Option<f64>,
    pub virial_ratio: Option<f64>,
    pub num_electrons: Option<f64>,
    pub alpha_electrons: Option<f64>,
    pub beta_electrons: Option<f64>,
    pub num_basis_functions: Option<usize>,
    pub num_gtfs: Option<usize>,
    pub num_atoms: Option<usize>,
    pub net_charge: Option<f64>,
    pub multiplicity: Option<usize>,
    pub dipole_moment: Option<f64>,
    pub molecular_weight: Option<f64>,
    pub point_group: Option<String>,
    pub wavefunction_type: Option<String>,
    pub occ_start: Option<usize>,
    pub occ_end: Option<usize>,
    pub homo_index: Option<usize>,
    pub lumo_index: Option<usize>,
    pub homo_energy_ev: Option<f64>,
    pub lumo_energy_ev: Option<f64>,
    pub homo_lumo_gap_ev: Option<f64>,
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_unrestricted: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub core_electrons: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alpha_homo_index: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alpha_lumo_index: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alpha_homo_energy_ev: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alpha_lumo_energy_ev: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alpha_gap_ev: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub beta_homo_index: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub beta_lumo_index: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub beta_homo_energy_ev: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub beta_lumo_energy_ev: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub beta_gap_ev: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unit_cell: Option<UnitCell>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct FormatCapabilities {
    pub source_extension: String,
    pub format_family: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub converted_from: Option<String>,
    pub has_geometry: bool,
    pub has_energy: bool,
    pub has_wavefunction: bool,
    pub has_orbital_energies: bool,
    pub has_homo_lumo: bool,
    pub has_vibrational_frequencies: bool,
    pub has_excited_states: bool,
    pub has_thermochemistry: bool,
    pub wavefunction_note: String,
    pub supported_analyses: Vec<String>,
    pub limitations: Vec<String>,
    pub remediation: Vec<String>,
}

#[derive(Debug, Clone, Default)]
pub struct FormatMarkers {
    pub geometry: bool,
    pub energy: bool,
    pub vibrational: bool,
    pub excited: bool,
    pub thermochemistry: bool,
    pub orbital_table: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OrbitalInfo {
    pub index: usize,
    pub energy_hartree: f64,
    pub energy_ev: f64,
    pub occupancy: f64,
    pub spin_type: String,
    pub label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChargeEntry {
    pub index: usize,
    pub element: String,
    pub charge: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BondOrderEntry {
    pub atom1_index: usize,
    pub atom2_index: usize,
    pub atom1: String,
    pub atom2: String,
    pub bond_order: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OrbitalCompositionEntry {
    pub atom_index: usize,
    pub element: String,
    pub percentage: f64,
    pub s_pct: Option<f64>,
    pub p_pct: Option<f64>,
    pub d_pct: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DosPoint {
    pub energy_ev: f64,
    pub tdos: f64,
    pub occupied_dos: f64,
    pub virtual_dos: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DosCurve {
    pub points: Vec<DosPoint>,
    pub homo_energy_ev: Option<f64>,
    pub lumo_energy_ev: Option<f64>,
    pub gap_ev: Option<f64>,
    pub fwhm_ev: f64,
    pub broadening: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpectrumPeak {
    pub index: usize,
    pub x_value: f64, // cm^-1 for IR/Raman/VCD/ROA, eV or nm for UV-Vis/ECD, ppm for NMR
    pub energy_ev: Option<f64>,
    pub wavelength_nm: Option<f64>,
    pub intensity: f64,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpectrumCurve {
    pub x_values: Vec<f64>,
    pub y_values: Vec<f64>,
    pub peaks: Vec<SpectrumPeak>,
    pub x_label: String,
    pub y_label: String,
    pub spectrum_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CriticalPoint {
    pub index: usize,
    pub cp_type_code: i32, // 1=(3,-3) NCP, 2=(3,-1) BCP, 3=(3,+1) RCP, 4=(3,+3) CCP
    pub cp_type_label: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub rho: Option<f64>,
    pub laplacian: Option<f64>,
    pub elf: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NciPoint {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub sign_lambda2_rho: f64,
    pub rdg: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dg_intra: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dg_total: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct AromaticityResult {
    pub nics_values: Vec<f64>,
    pub flu: Option<f64>,
    pub homa: Option<f64>,
    pub bird: Option<f64>,
    pub mci: Option<f64>,
    pub pdi: Option<f64>,
    pub shannon_index: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ThermochemistryInfo {
    pub zero_point_energy: Option<f64>,
    pub thermal_energy: Option<f64>,
    pub enthalpy: Option<f64>,
    pub gibbs_free_energy: Option<f64>,
    pub entropy: Option<f64>,
    pub heat_capacity: Option<f64>,
    pub temperature: Option<f64>,
    pub frequencies: Vec<f64>,
}

/// Normal-mode vibrational eigenvector parsed from Gaussian `.log`/`.out` or ORCA `.out`.
/// Validation bounds (`<= 2000` atoms, `<= 3N` modes) inspired by MatterViz frequency viewer
/// (https://github.com/Stardust0831/Multiwfn).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VibrationalMode {
    pub index: usize,
    pub frequency_cm1: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ir_intensity: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub raman_activity: Option<f64>,
    pub is_imaginary: bool,
    pub label: String,
    /// Per-atom Cartesian displacement vectors `[dx, dy, dz]` in atom order.
    pub displacements: Vec<[f64; 3]>,
}

pub struct ElementMeta {
    pub z: u8,
    pub symbol: &'static str,
    pub name_zh: &'static str,
    pub color: &'static str,
    pub covalent_radius: f64,
    pub vdw_radius: f64,
}

const ELEMENTS: [ElementMeta; 119] = [
    ElementMeta { z: 0, symbol: "Bq", name_zh: "虚原子", color: "#94a3b8", covalent_radius: 0.30, vdw_radius: 1.00 },
    ElementMeta { z: 1, symbol: "H", name_zh: "氢", color: "#f8fafc", covalent_radius: 0.31, vdw_radius: 1.20 },
    ElementMeta { z: 2, symbol: "He", name_zh: "氦", color: "#67e8f9", covalent_radius: 0.28, vdw_radius: 1.40 },
    ElementMeta { z: 3, symbol: "Li", name_zh: "锂", color: "#c084fc", covalent_radius: 1.28, vdw_radius: 1.82 },
    ElementMeta { z: 4, symbol: "Be", name_zh: "铍", color: "#84cc16", covalent_radius: 0.96, vdw_radius: 1.53 },
    ElementMeta { z: 5, symbol: "B", name_zh: "硼", color: "#fda4af", covalent_radius: 0.84, vdw_radius: 1.92 },
    ElementMeta { z: 6, symbol: "C", name_zh: "碳", color: "#64748b", covalent_radius: 0.76, vdw_radius: 1.70 },
    ElementMeta { z: 7, symbol: "N", name_zh: "氮", color: "#3b82f6", covalent_radius: 0.71, vdw_radius: 1.55 },
    ElementMeta { z: 8, symbol: "O", name_zh: "氧", color: "#ef4444", covalent_radius: 0.66, vdw_radius: 1.52 },
    ElementMeta { z: 9, symbol: "F", name_zh: "氟", color: "#22c55e", covalent_radius: 0.57, vdw_radius: 1.47 },
    ElementMeta { z: 10, symbol: "Ne", name_zh: "氖", color: "#38bdf8", covalent_radius: 0.58, vdw_radius: 1.54 },
    ElementMeta { z: 11, symbol: "Na", name_zh: "钠", color: "#a855f7", covalent_radius: 1.66, vdw_radius: 2.27 },
    ElementMeta { z: 12, symbol: "Mg", name_zh: "镁", color: "#4ade80", covalent_radius: 1.41, vdw_radius: 1.73 },
    ElementMeta { z: 13, symbol: "Al", name_zh: "铝", color: "#94a3b8", covalent_radius: 1.21, vdw_radius: 1.84 },
    ElementMeta { z: 14, symbol: "Si", name_zh: "硅", color: "#fbbf24", covalent_radius: 1.11, vdw_radius: 2.10 },
    ElementMeta { z: 15, symbol: "P", name_zh: "磷", color: "#f97316", covalent_radius: 1.07, vdw_radius: 1.80 },
    ElementMeta { z: 16, symbol: "S", name_zh: "硫", color: "#eab308", covalent_radius: 1.05, vdw_radius: 1.80 },
    ElementMeta { z: 17, symbol: "Cl", name_zh: "氯", color: "#10b981", covalent_radius: 1.02, vdw_radius: 1.75 },
    ElementMeta { z: 18, symbol: "Ar", name_zh: "氩", color: "#22d3ee", covalent_radius: 1.06, vdw_radius: 1.88 },
    ElementMeta { z: 19, symbol: "K", name_zh: "钾", color: "#9333ea", covalent_radius: 2.03, vdw_radius: 2.75 },
    ElementMeta { z: 20, symbol: "Ca", name_zh: "钙", color: "#16a34a", covalent_radius: 1.76, vdw_radius: 2.31 },
    ElementMeta { z: 21, symbol: "Sc", name_zh: "钪", color: "#cbd5e1", covalent_radius: 1.70, vdw_radius: 2.11 },
    ElementMeta { z: 22, symbol: "Ti", name_zh: "钛", color: "#94a3b8", covalent_radius: 1.60, vdw_radius: 2.00 },
    ElementMeta { z: 23, symbol: "V", name_zh: "钒", color: "#94a3b8", covalent_radius: 1.53, vdw_radius: 2.00 },
    ElementMeta { z: 24, symbol: "Cr", name_zh: "铬", color: "#60a5fa", covalent_radius: 1.39, vdw_radius: 2.00 },
    ElementMeta { z: 25, symbol: "Mn", name_zh: "锰", color: "#c084fc", covalent_radius: 1.39, vdw_radius: 2.00 },
    ElementMeta { z: 26, symbol: "Fe", name_zh: "铁", color: "#ea580c", covalent_radius: 1.32, vdw_radius: 2.00 },
    ElementMeta { z: 27, symbol: "Co", name_zh: "钴", color: "#f472b6", covalent_radius: 1.26, vdw_radius: 2.00 },
    ElementMeta { z: 28, symbol: "Ni", name_zh: "镍", color: "#22c55e", covalent_radius: 1.24, vdw_radius: 1.63 },
    ElementMeta { z: 29, symbol: "Cu", name_zh: "铜", color: "#d97706", covalent_radius: 1.32, vdw_radius: 1.40 },
    ElementMeta { z: 30, symbol: "Zn", name_zh: "锌", color: "#64748b", covalent_radius: 1.22, vdw_radius: 1.39 },
    ElementMeta { z: 31, symbol: "Ga", name_zh: "镓", color: "#a16207", covalent_radius: 1.22, vdw_radius: 1.87 },
    ElementMeta { z: 32, symbol: "Ge", name_zh: "锗", color: "#0d9488", covalent_radius: 1.20, vdw_radius: 2.11 },
    ElementMeta { z: 33, symbol: "As", name_zh: "砷", color: "#a855f7", covalent_radius: 1.19, vdw_radius: 1.85 },
    ElementMeta { z: 34, symbol: "Se", name_zh: "硒", color: "#f59e0b", covalent_radius: 1.20, vdw_radius: 1.90 },
    ElementMeta { z: 35, symbol: "Br", name_zh: "溴", color: "#b91c1c", covalent_radius: 1.20, vdw_radius: 1.85 },
    ElementMeta { z: 36, symbol: "Kr", name_zh: "氪", color: "#38bdf8", covalent_radius: 1.16, vdw_radius: 2.02 },
    ElementMeta { z: 37, symbol: "Rb", name_zh: "铷", color: "#7e22ce", covalent_radius: 2.20, vdw_radius: 3.03 },
    ElementMeta { z: 38, symbol: "Sr", name_zh: "锶", color: "#15803d", covalent_radius: 1.95, vdw_radius: 2.49 },
    ElementMeta { z: 39, symbol: "Y", name_zh: "钇", color: "#67e8f9", covalent_radius: 1.90, vdw_radius: 2.32 },
    ElementMeta { z: 40, symbol: "Zr", name_zh: "锆", color: "#38bdf8", covalent_radius: 1.75, vdw_radius: 2.23 },
    ElementMeta { z: 41, symbol: "Nb", name_zh: "铌", color: "#0ea5e9", covalent_radius: 1.64, vdw_radius: 2.18 },
    ElementMeta { z: 42, symbol: "Mo", name_zh: "钼", color: "#0284c7", covalent_radius: 1.54, vdw_radius: 2.17 },
    ElementMeta { z: 43, symbol: "Tc", name_zh: "锝", color: "#0d9488", covalent_radius: 1.47, vdw_radius: 2.16 },
    ElementMeta { z: 44, symbol: "Ru", name_zh: "钌", color: "#06b6d4", covalent_radius: 1.46, vdw_radius: 2.05 },
    ElementMeta { z: 45, symbol: "Rh", name_zh: "铑", color: "#0891b2", covalent_radius: 1.42, vdw_radius: 2.00 },
    ElementMeta { z: 46, symbol: "Pd", name_zh: "钯", color: "#0e7490", covalent_radius: 1.39, vdw_radius: 1.63 },
    ElementMeta { z: 47, symbol: "Ag", name_zh: "银", color: "#cbd5e1", covalent_radius: 1.45, vdw_radius: 1.72 },
    ElementMeta { z: 48, symbol: "Cd", name_zh: "镉", color: "#fde047", covalent_radius: 1.44, vdw_radius: 1.58 },
    ElementMeta { z: 49, symbol: "In", name_zh: "铟", color: "#a16207", covalent_radius: 1.42, vdw_radius: 1.93 },
    ElementMeta { z: 50, symbol: "Sn", name_zh: "锡", color: "#64748b", covalent_radius: 1.39, vdw_radius: 2.17 },
    ElementMeta { z: 51, symbol: "Sb", name_zh: "锑", color: "#9333ea", covalent_radius: 1.39, vdw_radius: 2.06 },
    ElementMeta { z: 52, symbol: "Te", name_zh: "碲", color: "#d97706", covalent_radius: 1.38, vdw_radius: 2.06 },
    ElementMeta { z: 53, symbol: "I", name_zh: "碘", color: "#7e22ce", covalent_radius: 1.39, vdw_radius: 1.98 },
    ElementMeta { z: 54, symbol: "Xe", name_zh: "氙", color: "#0284c7", covalent_radius: 1.40, vdw_radius: 2.16 },
    ElementMeta { z: 55, symbol: "Cs", name_zh: "铯", color: "#6b21a8", covalent_radius: 2.44, vdw_radius: 3.43 },
    ElementMeta { z: 56, symbol: "Ba", name_zh: "钡", color: "#15803d", covalent_radius: 2.15, vdw_radius: 2.68 },
    ElementMeta { z: 57, symbol: "La", name_zh: "镧", color: "#38bdf8", covalent_radius: 2.07, vdw_radius: 2.43 },
    ElementMeta { z: 58, symbol: "Ce", name_zh: "铈", color: "#fef08a", covalent_radius: 2.04, vdw_radius: 2.42 },
    ElementMeta { z: 59, symbol: "Pr", name_zh: "镨", color: "#bbf7d0", covalent_radius: 2.03, vdw_radius: 2.40 },
    ElementMeta { z: 60, symbol: "Nd", name_zh: "钕", color: "#86efac", covalent_radius: 2.01, vdw_radius: 2.39 },
    ElementMeta { z: 61, symbol: "Pm", name_zh: "钷", color: "#6ee7b7", covalent_radius: 1.99, vdw_radius: 2.38 },
    ElementMeta { z: 62, symbol: "Sm", name_zh: "钐", color: "#4ade80", covalent_radius: 1.98, vdw_radius: 2.36 },
    ElementMeta { z: 63, symbol: "Eu", name_zh: "铕", color: "#34d399", covalent_radius: 1.98, vdw_radius: 2.35 },
    ElementMeta { z: 64, symbol: "Gd", name_zh: "钆", color: "#2dd4bf", covalent_radius: 1.96, vdw_radius: 2.34 },
    ElementMeta { z: 65, symbol: "Tb", name_zh: "铽", color: "#14b8a6", covalent_radius: 1.94, vdw_radius: 2.33 },
    ElementMeta { z: 66, symbol: "Dy", name_zh: "镝", color: "#10b981", covalent_radius: 1.92, vdw_radius: 2.31 },
    ElementMeta { z: 67, symbol: "Ho", name_zh: "钬", color: "#059669", covalent_radius: 1.92, vdw_radius: 2.30 },
    ElementMeta { z: 68, symbol: "Er", name_zh: "铒", color: "#047857", covalent_radius: 1.89, vdw_radius: 2.29 },
    ElementMeta { z: 69, symbol: "Tm", name_zh: "铥", color: "#0d9488", covalent_radius: 1.90, vdw_radius: 2.27 },
    ElementMeta { z: 70, symbol: "Yb", name_zh: "镱", color: "#0f766e", covalent_radius: 1.87, vdw_radius: 2.26 },
    ElementMeta { z: 71, symbol: "Lu", name_zh: "镥", color: "#115e59", covalent_radius: 1.87, vdw_radius: 2.24 },
    ElementMeta { z: 72, symbol: "Hf", name_zh: "铪", color: "#38bdf8", covalent_radius: 1.75, vdw_radius: 2.23 },
    ElementMeta { z: 73, symbol: "Ta", name_zh: "钽", color: "#0ea5e9", covalent_radius: 1.70, vdw_radius: 2.22 },
    ElementMeta { z: 74, symbol: "W", name_zh: "钨", color: "#0284c7", covalent_radius: 1.62, vdw_radius: 2.18 },
    ElementMeta { z: 75, symbol: "Re", name_zh: "铼", color: "#38bdf8", covalent_radius: 1.51, vdw_radius: 2.05 },
    ElementMeta { z: 76, symbol: "Os", name_zh: "锇", color: "#1d4ed8", covalent_radius: 1.44, vdw_radius: 2.16 },
    ElementMeta { z: 77, symbol: "Ir", name_zh: "铱", color: "#1e40af", covalent_radius: 1.41, vdw_radius: 2.13 },
    ElementMeta { z: 78, symbol: "Pt", name_zh: "铂", color: "#cbd5e1", covalent_radius: 1.36, vdw_radius: 1.75 },
    ElementMeta { z: 79, symbol: "Au", name_zh: "金", color: "#facc15", covalent_radius: 1.36, vdw_radius: 1.66 },
    ElementMeta { z: 80, symbol: "Hg", name_zh: "汞", color: "#94a3b8", covalent_radius: 1.32, vdw_radius: 1.55 },
    ElementMeta { z: 81, symbol: "Tl", name_zh: "铊", color: "#9a3412", covalent_radius: 1.45, vdw_radius: 1.96 },
    ElementMeta { z: 82, symbol: "Pb", name_zh: "铅", color: "#475569", covalent_radius: 1.46, vdw_radius: 2.02 },
    ElementMeta { z: 83, symbol: "Bi", name_zh: "铋", color: "#9333ea", covalent_radius: 1.48, vdw_radius: 2.07 },
    ElementMeta { z: 84, symbol: "Po", name_zh: "钋", color: "#b45309", covalent_radius: 1.40, vdw_radius: 1.97 },
    ElementMeta { z: 85, symbol: "At", name_zh: "砹", color: "#78350f", covalent_radius: 1.50, vdw_radius: 2.02 },
    ElementMeta { z: 86, symbol: "Rn", name_zh: "氡", color: "#0369a1", covalent_radius: 1.50, vdw_radius: 2.20 },
    ElementMeta { z: 87, symbol: "Fr", name_zh: "钫", color: "#581c87", covalent_radius: 2.60, vdw_radius: 3.48 },
    ElementMeta { z: 88, symbol: "Ra", name_zh: "镭", color: "#166534", covalent_radius: 2.21, vdw_radius: 2.83 },
    ElementMeta { z: 89, symbol: "Ac", name_zh: "锕", color: "#38bdf8", covalent_radius: 2.15, vdw_radius: 2.47 },
    ElementMeta { z: 90, symbol: "Th", name_zh: "钍", color: "#0ea5e9", covalent_radius: 2.06, vdw_radius: 2.45 },
    ElementMeta { z: 91, symbol: "Pa", name_zh: "镤", color: "#0284c7", covalent_radius: 2.00, vdw_radius: 2.43 },
    ElementMeta { z: 92, symbol: "U", name_zh: "铀", color: "#0369a1", covalent_radius: 1.96, vdw_radius: 2.41 },
    ElementMeta { z: 93, symbol: "Np", name_zh: "镎", color: "#075985", covalent_radius: 1.90, vdw_radius: 2.39 },
    ElementMeta { z: 94, symbol: "Pu", name_zh: "钚", color: "#1d4ed8", covalent_radius: 1.87, vdw_radius: 2.43 },
    ElementMeta { z: 95, symbol: "Am", name_zh: "镅", color: "#4f46e5", covalent_radius: 1.80, vdw_radius: 2.44 },
    ElementMeta { z: 96, symbol: "Cm", name_zh: "锔", color: "#6d28d9", covalent_radius: 1.69, vdw_radius: 2.45 },
    ElementMeta { z: 97, symbol: "Bk", name_zh: "锫", color: "#7c3aed", covalent_radius: 1.68, vdw_radius: 2.44 },
    ElementMeta { z: 98, symbol: "Cf", name_zh: "锎", color: "#9333ea", covalent_radius: 1.68, vdw_radius: 2.45 },
    ElementMeta { z: 99, symbol: "Es", name_zh: "锿", color: "#a855f7", covalent_radius: 1.65, vdw_radius: 2.45 },
    ElementMeta { z: 100, symbol: "Fm", name_zh: "镄", color: "#c026d3", covalent_radius: 1.67, vdw_radius: 2.45 },
    ElementMeta { z: 101, symbol: "Md", name_zh: "钔", color: "#db2777", covalent_radius: 1.73, vdw_radius: 2.46 },
    ElementMeta { z: 102, symbol: "No", name_zh: "锘", color: "#be185d", covalent_radius: 1.76, vdw_radius: 2.46 },
    ElementMeta { z: 103, symbol: "Lr", name_zh: "铹", color: "#9f1239", covalent_radius: 1.61, vdw_radius: 2.46 },
    ElementMeta { z: 104, symbol: "Rf", name_zh: "𬬻", color: "#dc2626", covalent_radius: 1.57, vdw_radius: 2.30 },
    ElementMeta { z: 105, symbol: "Db", name_zh: "𬭊", color: "#e11d48", covalent_radius: 1.49, vdw_radius: 2.30 },
    ElementMeta { z: 106, symbol: "Sg", name_zh: "𬭳", color: "#ef4444", covalent_radius: 1.43, vdw_radius: 2.30 },
    ElementMeta { z: 107, symbol: "Bh", name_zh: "𬭛", color: "#f97316", covalent_radius: 1.41, vdw_radius: 2.30 },
    ElementMeta { z: 108, symbol: "Hs", name_zh: "𬭶", color: "#ea580c", covalent_radius: 1.34, vdw_radius: 2.30 },
    ElementMeta { z: 109, symbol: "Mt", name_zh: "鿏", color: "#c2410c", covalent_radius: 1.29, vdw_radius: 2.30 },
    ElementMeta { z: 110, symbol: "Ds", name_zh: "𫟼", color: "#9a3412", covalent_radius: 1.28, vdw_radius: 2.30 },
    ElementMeta { z: 111, symbol: "Rg", name_zh: "𬬭", color: "#b45309", covalent_radius: 1.21, vdw_radius: 2.30 },
    ElementMeta { z: 112, symbol: "Cn", name_zh: "鿔", color: "#d97706", covalent_radius: 1.22, vdw_radius: 2.30 },
    ElementMeta { z: 113, symbol: "Nh", name_zh: "鿭", color: "#64748b", covalent_radius: 1.36, vdw_radius: 2.30 },
    ElementMeta { z: 114, symbol: "Fl", name_zh: "𫓧", color: "#475569", covalent_radius: 1.43, vdw_radius: 2.30 },
    ElementMeta { z: 115, symbol: "Mc", name_zh: "镆", color: "#6b21a8", covalent_radius: 1.62, vdw_radius: 2.30 },
    ElementMeta { z: 116, symbol: "Lv", name_zh: "𫟷", color: "#7e22ce", covalent_radius: 1.75, vdw_radius: 2.30 },
    ElementMeta { z: 117, symbol: "Ts", name_zh: "鿬", color: "#86198f", covalent_radius: 1.65, vdw_radius: 2.30 },
    ElementMeta { z: 118, symbol: "Og", name_zh: "气", color: "#0369a1", covalent_radius: 1.57, vdw_radius: 2.30 },
];

pub fn element_by_z(z: u8) -> &'static ElementMeta {
    ELEMENTS.get(z as usize).unwrap_or(&ELEMENTS[0])
}

pub fn element_by_symbol(sym: &str) -> &'static ElementMeta {
    let clean = sym.trim();
    ELEMENTS
        .iter()
        .find(|e| e.symbol.eq_ignore_ascii_case(clean))
        .unwrap_or(&ELEMENTS[0])
}

pub fn atomic_symbol(z: u8) -> &'static str {
    element_by_z(z).symbol
}

pub fn make_atom(index: usize, symbol_or_z: &str, x: f64, y: f64, z: f64) -> Atom3D {
    let meta = if let Ok(zn) = symbol_or_z.trim().parse::<u8>() {
        element_by_z(zn)
    } else {
        element_by_symbol(symbol_or_z)
    };
    let sym = if meta.z == 0 && !symbol_or_z.trim().is_empty() {
        symbol_or_z.trim().to_string()
    } else {
        meta.symbol.to_string()
    };
    Atom3D {
        index,
        symbol: sym,
        atomic_number: meta.z,
        x,
        y,
        z,
        color: meta.color.to_string(),
        covalent_radius: meta.covalent_radius,
        vdw_radius: meta.vdw_radius,
        charge: None,
    }
}

fn is_monovalent_terminal(z: u8) -> bool {
    matches!(z, 1 | 9 | 17 | 35 | 53) // H, F, Cl, Br, I
}

fn infer_pair_bond_order(z1: u8, z2: u8, dist: f64, sum_rcov: f64) -> f64 {
    if is_monovalent_terminal(z1) || is_monovalent_terminal(z2) {
        return 1.0;
    }
    let (lo, hi) = if z1 <= z2 { (z1, z2) } else { (z2, z1) };
    match (lo, hi) {
        // C-C: triple <= 1.24, double <= 1.36, aromatic/conjugated 1.36..1.43, single > 1.43
        (6, 6) => {
            if dist <= 1.24 {
                3.0
            } else if dist <= 1.36 {
                2.0
            } else {
                1.0
            }
        }
        // C-N: triple <= 1.19, double <= 1.32, single > 1.32
        (6, 7) => {
            if dist <= 1.19 {
                3.0
            } else if dist <= 1.32 {
                2.0
            } else {
                1.0
            }
        }
        // C-O: triple (CO) <= 1.16, double (C=O) <= 1.27, single > 1.27
        (6, 8) => {
            if dist <= 1.16 {
                3.0
            } else if dist <= 1.27 {
                2.0
            } else {
                1.0
            }
        }
        // N-N: triple <= 1.14, double <= 1.29
        (7, 7) => {
            if dist <= 1.14 {
                3.0
            } else if dist <= 1.29 {
                2.0
            } else {
                1.0
            }
        }
        // N-O: double <= 1.25
        (7, 8) => {
            if dist <= 1.25 {
                2.0
            } else {
                1.0
            }
        }
        // O-O: double (O2) <= 1.26
        (8, 8) => {
            if dist <= 1.26 {
                2.0
            } else {
                1.0
            }
        }
        // C-S: double (C=S) <= 1.66
        (6, 16) => {
            if dist <= 1.66 {
                2.0
            } else {
                1.0
            }
        }
        // O-S (S=O) <= 1.52, O-P (P=O) <= 1.54
        (8, 16) => {
            if dist <= 1.52 {
                2.0
            } else {
                1.0
            }
        }
        (8, 15) => {
            if dist <= 1.54 {
                2.0
            } else {
                1.0
            }
        }
        // General heuristic for other p-block multiple bonds
        _ => {
            if dist < 0.78 * sum_rcov {
                3.0
            } else if dist < 0.87 * sum_rcov {
                2.0
            } else {
                1.0
            }
        }
    }
}

fn is_aromatic_bond_length(z1: u8, z2: u8, dist: f64) -> bool {
    let (lo, hi) = if z1 <= z2 { (z1, z2) } else { (z2, z1) };
    match (lo, hi) {
        (6, 6) => (1.35..=1.445).contains(&dist),
        (6, 7) => (1.30..=1.41).contains(&dist),
        (7, 7) => (1.27..=1.39).contains(&dist),
        (6, 8) => (1.31..=1.40).contains(&dist),
        (6, 16) => (1.67..=1.77).contains(&dist),
        (7, 8) => (1.30..=1.42).contains(&dist),
        _ => false,
    }
}

pub fn compute_bonds(atoms: &[Atom3D]) -> Vec<BondLink> {
    let mut bonds = Vec::new();
    let n = atoms.len();
    for i in 0..n {
        for j in (i + 1)..n {
            let a = &atoms[i];
            let b = &atoms[j];
            let dx = a.x - b.x;
            let dy = a.y - b.y;
            let dz = a.z - b.z;
            let dist = (dx * dx + dy * dy + dz * dz).sqrt();
            let sum_rcov = a.covalent_radius + b.covalent_radius;
            let threshold = 1.25 * sum_rcov;
            if dist > 0.35 && dist <= threshold {
                let order = infer_pair_bond_order(a.atomic_number, b.atomic_number, dist, sum_rcov);
                bonds.push(BondLink {
                    atom1: a.index,
                    atom2: b.index,
                    symbol1: a.symbol.clone(),
                    symbol2: b.symbol.clone(),
                    length: (dist * 10000.0).round() / 10000.0,
                    order,
                });
            }
        }
    }

    // Detect 5- and 6-membered conjugated/aromatic rings and mark their ring bonds as order 1.5
    if !bonds.is_empty() && n <= 2500 {
        let mut idx_by_atom: std::collections::HashMap<usize, usize> =
            std::collections::HashMap::with_capacity(n);
        for (pos, a) in atoms.iter().enumerate() {
            idx_by_atom.insert(a.index, pos);
        }
        let mut adj: Vec<Vec<(usize, usize)>> = vec![Vec::new(); n];
        for (bi, b) in bonds.iter().enumerate() {
            if let (Some(&u), Some(&v)) = (idx_by_atom.get(&b.atom1), idx_by_atom.get(&b.atom2)) {
                adj[u].push((v, bi));
                adj[v].push((u, bi));
            }
        }
        let mut aromatic_bond_flags = vec![false; bonds.len()];
        for (bi, b) in bonds.iter().enumerate() {
            let (Some(&u), Some(&v)) = (idx_by_atom.get(&b.atom1), idx_by_atom.get(&b.atom2)) else {
                continue;
            };
            if !is_aromatic_bond_length(atoms[u].atomic_number, atoms[v].atomic_number, b.length) {
                continue;
            }
            // BFS for shortest alternate path between u and v using only aromatic-eligible edges of length 4 or 5 (5- or 6-membered ring)
            let mut visited = vec![false; n];
            let mut queue = std::collections::VecDeque::new();
            visited[u] = true;
            queue.push_back((u, 0usize));
            let mut in_arom_ring = false;
            while let Some((cur, depth)) = queue.pop_front() {
                if depth >= 5 {
                    continue;
                }
                for &(nxt, eidx) in &adj[cur] {
                    if eidx == bi {
                        continue;
                    }
                    let eb = &bonds[eidx];
                    if !is_aromatic_bond_length(
                        atoms[cur].atomic_number,
                        atoms[nxt].atomic_number,
                        eb.length,
                    ) {
                        continue;
                    }
                    if nxt == v && (depth == 3 || depth == 4) {
                        in_arom_ring = true;
                        break;
                    }
                    if !visited[nxt] && nxt != v {
                        visited[nxt] = true;
                        queue.push_back((nxt, depth + 1));
                    }
                }
                if in_arom_ring {
                    break;
                }
            }
            if in_arom_ring {
                aromatic_bond_flags[bi] = true;
            }
        }
        for (bi, is_arom) in aromatic_bond_flags.into_iter().enumerate() {
            if is_arom {
                bonds[bi].order = 1.5;
            }
        }
    }

    bonds
}

pub fn compute_formula(atoms: &[Atom3D]) -> String {
    if atoms.is_empty() {
        return String::new();
    }
    let mut counts: BTreeMap<String, usize> = BTreeMap::new();
    for a in atoms {
        *counts.entry(a.symbol.clone()).or_insert(0) += 1;
    }
    // Hill system: C first, then H, then alphabetical
    let mut parts = Vec::new();
    if let Some(c) = counts.remove("C") {
        parts.push(if c == 1 {
            "C".to_string()
        } else {
            format!("C{c}")
        });
        if let Some(h) = counts.remove("H") {
            parts.push(if h == 1 {
                "H".to_string()
            } else {
                format!("H{h}")
            });
        }
    }
    for (sym, cnt) in counts {
        parts.push(if cnt == 1 {
            sym
        } else {
            format!("{sym}{cnt}")
        });
    }
    parts.join("")
}

/// Lightweight marker scan over text-based quantum chemistry logs (.out/.log). It lets the
/// inspection result honestly report which analyses are possible (frequencies, TD-DFT excited
/// states, thermochemistry, printed orbital eigenvalues) without requiring a Multiwfn run.
pub fn scan_format_markers(path: &Path) -> FormatMarkers {
    let mut markers = FormatMarkers::default();
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();
    if !matches!(ext.as_str(), "out" | "log") {
        return markers;
    }
    let Ok(mut file) = fs::File::open(path) else {
        return markers;
    };
    let mut bom = [0u8; 2];
    let n_bom = file.read(&mut bom).unwrap_or(0);
    let _ = std::io::Seek::seek(&mut file, std::io::SeekFrom::Start(0));
    let is_utf16 = n_bom == 2 && (bom == [0xFF, 0xFE] || bom == [0xFE, 0xFF]);

    let scan_line = |markers: &mut FormatMarkers, line: &str| {
        if line.contains("Standard orientation:")
            || line.contains("Input orientation:")
            || line.contains("CARTESIAN COORDINATES (ANGSTROEM)")
            || line.contains("CARTESIAN COORDINATES (A.U.)")
        {
            markers.geometry = true;
        }
        if line.contains("SCF Done:")
            || line.contains("FINAL SINGLE POINT ENERGY")
            || line.contains("Total Energy")
            || line.contains("E(B3LYP)")
            || line.contains("E(UHF)")
            || line.contains("E(RHF)")
        {
            markers.energy = true;
        }
        if line.contains("Frequencies --")
            || line.contains("VIBRATIONAL FREQUENCIES")
            || line.contains("NORMAL MODES")
            || line.contains("IR SPECTRUM")
            || line.contains("RAMAN SPECTRUM")
        {
            markers.vibrational = true;
        }
        if (line.contains("Excited State") && (line.contains("f=") || line.contains("eV")))
            || line.contains("ABSORPTION SPECTRUM VIA TRANSITION ELECTRIC DIPOLE MOMENTS")
            || line.contains("TD-DFT/TDA EXCITED STATES")
            || line.contains("ORCA EXCITED STATES")
            || line.contains("CIS/TD")
        {
            markers.excited = true;
        }
        if line.contains("Zero-point correction=")
            || line.contains("Thermal correction to Gibbs Free Energy=")
            || line.contains("Sum of electronic and thermal Free Energies=")
            || line.contains("GIBBS FREE ENERGY")
            || line.contains("Final Gibbs free energy")
        {
            markers.thermochemistry = true;
        }
        if line.contains("eigenvalues --")
            || line.contains("ORBITAL ENERGIES")
            || (line.contains("Alpha") && line.contains("virt."))
        {
            markers.orbital_table = true;
        }
    };

    if is_utf16 {
        let meta_len = file.metadata().map(|m| m.len()).unwrap_or(0);
        if meta_len <= 64 * 1024 * 1024 {
            let mut raw = Vec::new();
            if file.read_to_end(&mut raw).is_ok() {
                let decoded = decode_text_bytes(&raw);
                for line in decoded.lines() {
                    scan_line(&mut markers, line);
                }
                return markers;
            }
        }
    }

    let reader = std::io::BufReader::with_capacity(128 * 1024, file);
    for line in LossyLines::new(reader) {
        scan_line(&mut markers, &line);
    }
    markers
}

/// Fast direct parser for quantum chemistry formats. Uses BufReader streaming with early exit
/// so even multi-GB files (e.g. 5GB .fchk, 10GB .cube, 2GB .out) are parsed in milliseconds without high memory usage.
/// Normalize compound quantum-chemistry extensions (e.g., ORCA `*.molden.input` → `"molden"`).
pub fn canonical_qc_extension(path: &Path) -> String {
    let fname_lower = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if fname_lower.ends_with(".molden.input") || fname_lower.ends_with(".molden.gz") {
        return "molden".to_string();
    }
    path.extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
}

pub fn quick_inspect_file(path: &Path) -> (Vec<Atom3D>, WavefunctionSummary, Vec<OrbitalInfo>) {
    let ext = canonical_qc_extension(path);
    let file_name_upper = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_ascii_uppercase();

    let Ok(mut file) = fs::File::open(path) else {
        return (Vec::new(), WavefunctionSummary::default(), Vec::new());
    };
    if matches!(ext.as_str(), "out" | "log") {
        let mut bom = [0u8; 2];
        let n_bom = file.read(&mut bom).unwrap_or(0);
        let _ = std::io::Seek::seek(&mut file, std::io::SeekFrom::Start(0));
        if n_bom == 2 && (bom == [0xFF, 0xFE] || bom == [0xFE, 0xFF]) {
            let meta_len = file.metadata().map(|m| m.len()).unwrap_or(0);
            if meta_len <= 64 * 1024 * 1024 {
                let mut raw = Vec::new();
                if file.read_to_end(&mut raw).is_ok() {
                    let decoded = decode_text_bytes(&raw);
                    return parse_gaussian_log_stream(std::io::Cursor::new(decoded.as_bytes()));
                }
            }
        }
    }
    let reader = std::io::BufReader::with_capacity(128 * 1024, file);

    if file_name_upper.starts_with("POSCAR") || file_name_upper.starts_with("CONTCAR") || ext == "vasp" {
        return parse_poscar_stream(reader);
    }

    match ext.as_str() {
        "fch" | "fchk" => parse_fchk_stream(reader),
        "cub" | "cube" => parse_cube_stream(reader),
        "xyz" => parse_xyz_stream(reader),
        "pdb" => parse_pdb_stream(reader),
        "cif" => parse_cif_stream(reader),
        "wfn" => parse_wfn_stream(reader),
        "wfx" => parse_wfx_stream(reader),
        "gjf" | "com" => parse_gjf_stream(reader),
        "out" | "log" => parse_gaussian_log_stream(reader),
        "molden" => parse_molden_stream(reader),
        _ => (Vec::new(), WavefunctionSummary::default(), Vec::new()),
    }
}

fn tag_orbital_label(orb_num: usize, homo_idx: usize) -> Option<String> {
    if homo_idx == 0 {
        return None;
    }
    if orb_num == homo_idx {
        Some("HOMO".to_string())
    } else if orb_num + 1 == homo_idx {
        Some("HOMO-1".to_string())
    } else if orb_num + 2 == homo_idx {
        Some("HOMO-2".to_string())
    } else if orb_num == homo_idx + 1 {
        Some("LUMO".to_string())
    } else if orb_num == homo_idx + 2 {
        Some("LUMO+1".to_string())
    } else if orb_num == homo_idx + 3 {
        Some("LUMO+2".to_string())
    } else {
        None
    }
}

fn tag_spin_orbital_label(local_num: usize, homo_local: usize, spin_tag: &str) -> Option<String> {
    if homo_local == 0 {
        return None;
    }
    if local_num == homo_local {
        Some(format!("HOMO({spin_tag})"))
    } else if local_num + 1 == homo_local {
        Some(format!("HOMO-1({spin_tag})"))
    } else if local_num == homo_local + 1 {
        Some(format!("LUMO({spin_tag})"))
    } else if local_num == homo_local + 2 {
        Some(format!("LUMO+1({spin_tag})"))
    } else {
        None
    }
}

pub(super) fn assign_orbital_labels(orbitals: &mut [OrbitalInfo]) {
    let has_spin_split = orbitals
        .iter()
        .any(|o| o.spin_type == "Alpha" || o.spin_type == "Beta");
    if has_spin_split {
        let mut alpha_pos = 0usize;
        let mut alpha_homo = 0usize;
        let mut beta_pos = 0usize;
        let mut beta_homo = 0usize;
        for o in orbitals.iter() {
            if o.spin_type == "Beta" {
                beta_pos += 1;
                if o.occupancy > 0.01 {
                    beta_homo = beta_pos;
                }
            } else {
                alpha_pos += 1;
                if o.occupancy > 0.01 {
                    alpha_homo = alpha_pos;
                }
            }
        }
        let mut a_i = 0usize;
        let mut b_i = 0usize;
        for o in orbitals.iter_mut() {
            if o.spin_type == "Beta" {
                b_i += 1;
                o.label = tag_spin_orbital_label(b_i, beta_homo, "β");
            } else {
                a_i += 1;
                o.label = tag_spin_orbital_label(a_i, alpha_homo, "α");
            }
        }
    } else {
        let homo_idx = orbitals
            .iter()
            .filter(|o| o.occupancy > 0.01)
            .map(|o| o.index)
            .max()
            .unwrap_or(0);
        for orb in orbitals.iter_mut() {
            orb.label = tag_orbital_label(orb.index, homo_idx);
        }
    }
}

pub fn enrich_homo_lumo(summary: &mut WavefunctionSummary, orbitals: &[OrbitalInfo]) {
    let round4 = |v: f64| (v * 10000.0).round() / 10000.0;
    // Natural orbitals (UNO/CCSD/MP2) in .wfn/.wfx typically carry placeholder 0.0
    // energies and fractional occupancies. Never fabricate a misleading 0.0 eV gap.
    let all_energies_zero = !orbitals.is_empty()
        && orbitals
            .iter()
            .all(|o| o.energy_hartree.abs() < 1e-12 && o.energy_ev.abs() < 1e-12);
    let has_fractional_occ = orbitals.iter().any(|o| {
        let occ = o.occupancy;
        occ > 0.02 && occ < 1.98 && (occ - 1.0).abs() > 0.02
    });
    if all_energies_zero {
        summary.homo_energy_ev = None;
        summary.lumo_energy_ev = None;
        summary.homo_lumo_gap_ev = None;
        summary.alpha_homo_energy_ev = None;
        summary.alpha_lumo_energy_ev = None;
        summary.alpha_gap_ev = None;
        summary.beta_homo_energy_ev = None;
        summary.beta_lumo_energy_ev = None;
        summary.beta_gap_ev = None;
        if has_fractional_occ {
            summary.homo_index = None;
            summary.lumo_index = None;
            summary.alpha_homo_index = None;
            summary.alpha_lumo_index = None;
            summary.beta_homo_index = None;
            summary.beta_lumo_index = None;
        }
        return;
    }

    let has_beta = orbitals.iter().any(|o| o.spin_type == "Beta");

    if has_beta {
        summary.is_unrestricted = Some(true);
        let alpha_orbs: Vec<&OrbitalInfo> =
            orbitals.iter().filter(|o| o.spin_type != "Beta").collect();
        let beta_orbs: Vec<&OrbitalInfo> =
            orbitals.iter().filter(|o| o.spin_type == "Beta").collect();

        let (a_homo, a_lumo) = frontier_pair(&alpha_orbs);
        if let Some(h) = a_homo {
            summary.alpha_homo_index = Some(h.index);
            summary.alpha_homo_energy_ev = Some(round4(h.energy_ev));
        }
        if let Some(l) = a_lumo {
            summary.alpha_lumo_index = Some(l.index);
            summary.alpha_lumo_energy_ev = Some(round4(l.energy_ev));
        }
        if let (Some(he), Some(le)) = (summary.alpha_homo_energy_ev, summary.alpha_lumo_energy_ev) {
            summary.alpha_gap_ev = Some(round4(le - he));
        }

        let (b_homo, b_lumo) = frontier_pair(&beta_orbs);
        if let Some(h) = b_homo {
            summary.beta_homo_index = Some(h.index);
            summary.beta_homo_energy_ev = Some(round4(h.energy_ev));
        }
        if let Some(l) = b_lumo {
            summary.beta_lumo_index = Some(l.index);
            summary.beta_lumo_energy_ev = Some(round4(l.energy_ev));
        }
        if let (Some(he), Some(le)) = (summary.beta_homo_energy_ev, summary.beta_lumo_energy_ev) {
            summary.beta_gap_ev = Some(round4(le - he));
        }

        // Global frontier across both Alpha and Beta spin channels:
        // HOMO = highest occupied across both spins, LUMO = lowest virtual across both spins.
        let global_homo = match (a_homo, b_homo) {
            (Some(a), Some(b)) => Some(if b.energy_ev > a.energy_ev { b } else { a }),
            (Some(a), None) => Some(a),
            (None, Some(b)) => Some(b),
            (None, None) => None,
        };
        let global_lumo = match (a_lumo, b_lumo) {
            (Some(a), Some(b)) => Some(if b.energy_ev < a.energy_ev { b } else { a }),
            (Some(a), None) => Some(a),
            (None, Some(b)) => Some(b),
            (None, None) => None,
        };
        if let Some(h) = global_homo {
            summary.homo_index = Some(h.index);
            summary.homo_energy_ev = Some(round4(h.energy_ev));
        }
        if let Some(l) = global_lumo {
            summary.lumo_index = Some(l.index);
            summary.lumo_energy_ev = Some(round4(l.energy_ev));
        }
        if let (Some(he), Some(le)) = (summary.homo_energy_ev, summary.lumo_energy_ev) {
            summary.homo_lumo_gap_ev = Some(round4(le - he));
        }
        return;
    }

    let refs: Vec<&OrbitalInfo> = orbitals.iter().collect();
    let (last_occ, first_vir) = frontier_pair(&refs);
    if let Some(h) = last_occ {
        summary.homo_index = Some(h.index);
        summary.homo_energy_ev = Some(round4(h.energy_ev));
    }
    if let Some(l) = first_vir {
        summary.lumo_index = Some(l.index);
        summary.lumo_energy_ev = Some(round4(l.energy_ev));
    }
    if let (Some(he), Some(le)) = (summary.homo_energy_ev, summary.lumo_energy_ev) {
        summary.homo_lumo_gap_ev = Some(round4(le - he));
    }
}

fn frontier_pair<'a>(orbs: &[&'a OrbitalInfo]) -> (Option<&'a OrbitalInfo>, Option<&'a OrbitalInfo>) {
    let mut last_occ: Option<&'a OrbitalInfo> = None;
    let mut first_vir: Option<&'a OrbitalInfo> = None;
    for &orb in orbs {
        if orb.occupancy > 0.01 {
            last_occ = Some(orb);
        } else if first_vir.is_none() {
            first_vir = Some(orb);
        }
    }
    (last_occ, first_vir)
}

mod fchk;
mod multiwfn_out;
mod spectra;
mod structure;
mod wfn_wfx;

use fchk::{parse_cube_stream, parse_fchk_stream, parse_gaussian_log_stream};
pub use multiwfn_out::*;
pub use spectra::*;
pub use structure::parse_xyz_text;
use structure::{
    parse_cif_stream, parse_gjf_stream, parse_pdb_stream, parse_poscar_stream, parse_xyz_stream,
};
use wfn_wfx::{parse_molden_stream, parse_wfn_stream, parse_wfx_stream};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_orbitals_and_gap() {
        let sample = r#"
 Orb:    12 Ene(au/eV):  -0.296447   -8.0667 Occ: 2.000000 Type:A+B
 Orb:    13 Ene(au/eV):  -0.296447   -8.0667 Occ: 2.000000 Type:A+B
 Orb:    14 Ene(au/eV):   0.025820    0.7026 Occ: 0.000000 Type:A+B
"#;
        let orbs = parse_orbitals(sample);
        assert_eq!(orbs.len(), 3);
        assert_eq!(orbs[1].label.as_deref(), Some("HOMO"));
        assert_eq!(orbs[2].label.as_deref(), Some("LUMO"));
        let mut summary = WavefunctionSummary::default();
        enrich_homo_lumo(&mut summary, &orbs);
        assert!((summary.homo_lumo_gap_ev.unwrap() - 8.7693).abs() < 1e-3);
    }

    #[test]
    fn test_parse_critical_points_multiwfn38_cpprop_format() {
        let cps_txt = "  2\n   1   0.00000000  -4.68040757   0.00000000  1\n   2   0.00000000   0.00000000   0.00000000  3\n";
        let cpprop_txt = r#"
 ----------------   CP     1,     Type (3,-3)   ----------------
 Density of all electrons:  0.4233954160E+00
 Laplacian of electron density: -0.1889174879E+02
 Electron localization function (ELF):  0.9999616866E+00
 ----------------   CP     2,     Type (3,+1)   ----------------
 Density of all electrons:  0.2091230000E-01
 Laplacian of electron density:  0.1589000000E+00
 Electron localization function (ELF):  0.7123400000E-01
"#;
        let cps = parse_critical_points("", Some(cps_txt), Some(cpprop_txt));
        assert_eq!(cps.len(), 2);
        assert!((cps[0].rho.unwrap() - 0.423395416).abs() < 1e-6);
        assert!((cps[0].laplacian.unwrap() + 18.89174879).abs() < 1e-5);
        assert!((cps[0].elf.unwrap() - 0.9999616866).abs() < 1e-6);
        assert!((cps[1].rho.unwrap() - 0.0209123).abs() < 1e-6);
        assert!((cps[1].laplacian.unwrap() - 0.1589).abs() < 1e-6);
    }

    #[test]
    fn test_parse_aromaticity_multiwfn38_outputs() {
        let out = r#"
 HOMA value is    0.987406
 Bird aromaticity index is   99.999997
 The multicenter bond order:    0.0862804242
 PDI value is    0.104762
 FLU value is    0.000000
 Shannon aromaticity index:    0.000000
"#;
        let res = parse_aromaticity(out);
        assert!((res.homa.unwrap() - 0.987406).abs() < 1e-6);
        assert!((res.bird.unwrap() - 99.999997).abs() < 1e-5);
        assert!((res.mci.unwrap() - 0.0862804242).abs() < 1e-6);
        assert!((res.pdi.unwrap() - 0.104762).abs() < 1e-6);
        assert!((res.flu.unwrap() - 0.0).abs() < 1e-6);
        assert!((res.shannon_index.unwrap() - 0.0).abs() < 1e-6);
    }

    #[test]
    fn test_parse_nci_points_2d_grid_preserves_mid_band_without_gap() {
        use std::fmt::Write;
        let mut txt = String::new();
        // 80,000 dense baseline points (< 0.002)
        for i in 0..80_000 {
            let x = -0.05 + 0.10 * ((i % 400) as f64 / 399.0);
            let y = 0.00005 + 0.0018 * ((i / 400) as f64 / 200.0);
            let _ = writeln!(txt, "{y:.6} 0.0 0.0 {x:.6}");
        }
        // 25,000 points forming a continuous H-bond spike from y=0.002 to y=0.050
        for i in 0..25_000 {
            let frac = i as f64 / 24_999.0;
            let y = 0.002 + 0.048 * frac;
            let x = -0.025 + 0.004 * ((i % 25) as f64 / 24.0 - 0.5);
            let _ = writeln!(txt, "{y:.6} 0.0 0.0 {x:.6}");
        }
        let sampled = parse_nci_points(&txt, 24_000);
        assert!(sampled.len() <= 24_000);
        assert!(sampled.len() > 1_000);
        // Crucial regression check: mid-band [0.003, 0.012) must remain densely populated (never decimated into a blank gap)
        let mid_band = sampled
            .iter()
            .filter(|p| p.rdg >= 0.003 && p.rdg < 0.012)
            .count();
        let top_band = sampled.iter().filter(|p| p.rdg >= 0.020).count();
        assert!(mid_band >= 150, "mid_band too sparse ({mid_band}), risk of missing chunk!");
        assert!(top_band >= 150, "top_band too sparse ({top_band})");
    }

    #[test]
    fn test_pbc_cif_poscar_and_pdb_cryst1_parsers() {
        let cif = r#"
data_hex_cof
_cell_length_a    22.55600
_cell_length_b    22.55600
_cell_length_c     6.80000
_cell_angle_alpha 90.0
_cell_angle_beta  90.0
_cell_angle_gamma 120.0
_symmetry_space_group_name_H-M 'P 1'
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
O1 O 0.5000(2) 0.5000 0.2500
C1 C 0.0000 0.5000 0.0000
"#;
        let (atoms, summary, _) = parse_cif_stream(std::io::Cursor::new(cif.as_bytes()));
        assert_eq!(atoms.len(), 2);
        let cell = summary.unit_cell.expect("CIF unit cell parsed");
        assert!((cell.gamma - 120.0).abs() < 1e-6);
        assert_eq!(cell.space_group.as_deref(), Some("P 1"));
        assert!((atoms[0].z - 1.7).abs() < 1e-5);
        assert!((atoms[1].x - (-5.639)).abs() < 1e-3);

        let poscar = "\
Si diamond
1.0
  0.000000 2.715000 2.715000
  2.715000 0.000000 2.715000
  2.715000 2.715000 0.000000
Si
2
Direct
  0.00 0.00 0.00
  0.25 0.25 0.25
";
        let (patoms, psummary, _) = parse_poscar_stream(std::io::Cursor::new(poscar.as_bytes()));
        assert_eq!(patoms.len(), 2);
        let pcell = psummary.unit_cell.expect("POSCAR unit cell parsed");
        assert!((pcell.alpha - 60.0).abs() < 1e-4);
        assert!((patoms[1].x - 1.3575).abs() < 1e-4);

        let pdb = "CRYST1    5.589    5.589    4.695  90.00  90.00  90.00 P -4 21 m\nHETATM    1  C   URE A   1       0.000   2.794   1.541  1.00  0.00           C\nEND\n";
        let (datoms, dsummary, _) = parse_pdb_stream(std::io::Cursor::new(pdb.as_bytes()));
        assert_eq!(datoms.len(), 1);
        let dcell = dsummary.unit_cell.expect("PDB CRYST1 parsed");
        assert!((dcell.a - 5.589).abs() < 1e-4);
        assert_eq!(dcell.source, "PDB CRYST1");
    }

    #[test]
    fn test_parse_nci_points_single_fragment_intramolecular_fallback() {
        let txt = "\
0.00000000E+00 0.01500000E+00 0.01500000E+00 -0.02000000E+00
0.00000000E+00 0.03200000E+00 0.03200000E+00  0.01800000E+00
";
        let pts = parse_nci_points(txt, 1000);
        assert_eq!(pts.len(), 2, "Single-fragment intramolecular IGM/IGMH must fall back to dg_intra");
        assert!((pts[0].rdg - 0.015).abs() < 1e-6);
        assert!((pts[1].rdg - 0.032).abs() < 1e-6);
    }

    #[test]
    fn test_parse_bond_orders_laplacian_and_ibsi() {
        let lbo = "\
 The bond orders >=  0.050000
 #    1:    1(C )    2(H ):  0.826834
 #    2:    1(C )    5(Cl):  0.419510
";
        let lbo_entries = parse_bond_orders(lbo);
        assert_eq!(lbo_entries.len(), 2);
        assert_eq!(lbo_entries[0].atom1, "1(C)");
        assert_eq!(lbo_entries[0].atom2, "2(H)");
        assert!((lbo_entries[0].bond_order - 0.826834).abs() < 1e-6);

        let ibsi = "\
    1(C )    2(H )  Dist:  1.0903   Int(dg_pair): 0.45052   IBSI: 0.66878
    1(C )    5(Cl)  Dist:  1.8035   Int(dg_pair): 0.58930   IBSI: 0.31974
";
        let ibsi_entries = parse_bond_orders(ibsi);
        assert_eq!(ibsi_entries.len(), 2);
        assert!((ibsi_entries[0].bond_order - 0.66878).abs() < 1e-6);
        assert!((ibsi_entries[1].bond_order - 0.31974).abs() < 1e-6);
    }

    #[test]
    fn test_compute_bonds_single_double_triple_and_aromatic() {
        let mk = |idx: usize, sym: &str, x: f64, y: f64, z: f64| make_atom(idx, sym, x, y, z);
        // C-C single (1.53 A)
        let b_single = compute_bonds(&[mk(1, "C", 0.0, 0.0, 0.0), mk(2, "C", 1.53, 0.0, 0.0)]);
        assert_eq!(b_single.len(), 1);
        assert!((b_single[0].order - 1.0).abs() < 1e-6);

        // C=C double (1.33 A)
        let b_double = compute_bonds(&[mk(1, "C", 0.0, 0.0, 0.0), mk(2, "C", 1.33, 0.0, 0.0)]);
        assert_eq!(b_double.len(), 1);
        assert!((b_double[0].order - 2.0).abs() < 1e-6);

        // C#C triple (1.20 A)
        let b_triple = compute_bonds(&[mk(1, "C", 0.0, 0.0, 0.0), mk(2, "C", 1.20, 0.0, 0.0)]);
        assert_eq!(b_triple.len(), 1);
        assert!((b_triple[0].order - 3.0).abs() < 1e-6);

        // Benzene 6-membered aromatic ring (R = 1.395 A => C-C = 1.395 A => order 1.5)
        let mut ring = Vec::new();
        for k in 0..6 {
            let ang = (k as f64) * std::f64::consts::PI / 3.0;
            ring.push(mk(k + 1, "C", 1.395 * ang.cos(), 1.395 * ang.sin(), 0.0));
        }
        let b_arom = compute_bonds(&ring);
        assert_eq!(b_arom.len(), 6);
        assert!(b_arom.iter().all(|b| (b.order - 1.5).abs() < 1e-6));
    }

    #[test]
    fn test_decode_text_bytes_utf16_utf8_and_gbk() {
        let sample = "IR SPECTRUM\n  6:  1306.12  0.0020  10.16  0.0004 (0 0 0)\n";
        // UTF-16LE with BOM (Windows PowerShell redirection format)
        let mut u16le = vec![0xFFu8, 0xFEu8];
        for cu in sample.encode_utf16() {
            u16le.extend_from_slice(&cu.to_le_bytes());
        }
        assert_eq!(decode_text_bytes(&u16le), sample);

        // UTF-16BE with BOM
        let mut u16be = vec![0xFEu8, 0xFFu8];
        for cu in sample.encode_utf16() {
            u16be.extend_from_slice(&cu.to_be_bytes());
        }
        assert_eq!(decode_text_bytes(&u16be), sample);

        // UTF-8 BOM
        let mut u8bom = vec![0xEFu8, 0xBBu8, 0xBFu8];
        u8bom.extend_from_slice(sample.as_bytes());
        assert_eq!(decode_text_bytes(&u8bom), sample);

        // GBK Chinese bytes
        let (gbk_bytes, _, _) = GBK.encode("甲烷频率计算");
        assert_eq!(decode_text_bytes(&gbk_bytes), "甲烷频率计算");
    }

    #[test]
    fn test_parse_orca_ch4_ir_spectrum_ignores_scf_and_orbital_tables() {
        let orca_ch4 = "\
                                 * O   R   C   A *
                         Program Version 6.0.1  -  RELEASE   -
  1   -40.123456    0.000000    0.010000
  2   -40.234567   -0.020000    0.008700
 12   -40.512345    0.000000    0.000000

----------------
ORBITAL ENERGIES
----------------
  NO   OCC          E(Eh)            E(eV)
   0   2.0000     -9.894200      -269.2561
   1   2.0000     -0.623100       -16.9554

-----------------------
VIBRATIONAL FREQUENCIES
-----------------------
     0:       0.00 cm**-1
     1:       0.00 cm**-1
     2:       0.00 cm**-1
     3:       0.00 cm**-1
     4:       0.00 cm**-1
     5:       0.00 cm**-1
     6:    1306.12 cm**-1
     7:    1306.15 cm**-1
     8:    1306.18 cm**-1
     9:    1534.40 cm**-1
    10:    1534.42 cm**-1
    11:    2917.05 cm**-1
    12:    3019.20 cm**-1
    13:    3019.25 cm**-1
    14:    3019.30 cm**-1

-----------
IR SPECTRUM
-----------

 Mode   freq       eps      Int      T**2         TX        TY        TZ
       cm**-1   L/(mol*cm) km/mol    a.u.
----------------------------------------------------------------------------
  6:   1306.12   0.002910   14.70  0.000695  ( 0.026363  0.000000  0.000000)
  7:   1306.15   0.002910   14.70  0.000695  ( 0.000000  0.026363  0.000000)
  8:   1306.18   0.002910   14.70  0.000695  ( 0.000000  0.000000  0.026363)
  9:   1534.40   0.000000    0.00  0.000000  ( 0.000000  0.000000  0.000000)
 10:   1534.42   0.000000    0.00  0.000000  ( 0.000000  0.000000  0.000000)
 11:   2917.05   0.000000    0.00  0.000000  ( 0.000000  0.000000  0.000000)
 12:   3019.20   0.004420   22.34  0.000456  ( 0.021354  0.000000  0.000000)
 13:   3019.25   0.004420   22.34  0.000456  ( 0.000000  0.021354  0.000000)
 14:   3019.30   0.004420   22.34  0.000456  ( 0.000000  0.000000  0.021354)

* The epsilon (eps) is given for a Dirac delta lineshape.
The first frequency considered to be a vibration is 6

Summary of contributions to the inner energy U:
Electronic energy                ...   -40.51234500 Eh
Zero point energy                ...     0.04450000 Eh
Total correction                         0.04730000 Eh
Total Enthalpy                   ...   -40.46410000 Eh
Final Gibbs free energy          ...   -40.48520000 Eh
G-E(el)                          ...     0.02714500 Eh
";
        let peaks = parse_spectrum_peaks(orca_ch4, "IR");
        assert_eq!(peaks.len(), 9, "CH4 has exactly 9 vibrational modes in ORCA IR SPECTRUM");
        assert_eq!(peaks[0].index, 6);
        assert!((peaks[0].x_value - 1306.12).abs() < 1e-6);
        assert!((peaks[0].intensity - 14.70).abs() < 1e-6);
        assert!((peaks[3].intensity - 0.0).abs() < 1e-6);
        assert_eq!(peaks[8].index, 14);
        assert!((peaks[8].x_value - 3019.30).abs() < 1e-6);
        assert!((peaks[8].intensity - 22.34).abs() < 1e-6);

        let curve = build_spectrum_curve(&peaks, "IR", 20.0, "Gaussian", 300);
        assert!(curve.y_values.iter().copied().fold(0.0, f64::max) > 40.0);

        let thermo = parse_thermochemistry(orca_ch4);
        assert_eq!(thermo.frequencies.len(), 9);
        assert!((thermo.zero_point_energy.unwrap() - 0.0445).abs() < 1e-6);
        assert!((thermo.thermal_energy.unwrap() - 0.0473).abs() < 1e-6);
        assert!((thermo.enthalpy.unwrap() - (-40.4641 - -40.512345)).abs() < 1e-6);
        assert!((thermo.gibbs_free_energy.unwrap() - 0.027145).abs() < 1e-6);
    }

    #[test]
    fn test_parse_orca_log_without_ir_block_returns_empty_not_garbage() {
        let orca_sp = "\
                                 * O   R   C   A *
  1   -40.123456    0.000000    0.010000
  2   -40.234567   -0.020000    0.008700
ORBITAL ENERGIES
   0   2.0000     -9.894200      -269.2561
   1   2.0000     -0.623100       -16.9554
FINAL SINGLE POINT ENERGY -40.512345
";
        let peaks = parse_spectrum_peaks(orca_sp, "IR");
        assert!(peaks.is_empty(), "ORCA log without IR SPECTRUM must not scrape SCF/orbital rows");
    }

    #[test]
    fn test_parse_orca_legacy_ir_and_raman_formats() {
        let orca4_ir = "\
-----------
IR SPECTRUM
-----------
Mode   freq (cm**-1)   T**2         TX         TY         TZ
------------------------------------------------------------
  6:   1306.12         0.000695  ( 0.026363  0.000000  0.000000)
";
        let p_ir = parse_spectrum_peaks(orca4_ir, "IR");
        assert_eq!(p_ir.len(), 1);
        assert!((p_ir[0].x_value - 1306.12).abs() < 1e-6);
        assert!((p_ir[0].intensity - 0.000695).abs() < 1e-6);
        assert!(p_ir[0].label.contains("T²="));

        let orca_raman = "\
--------------
RAMAN SPECTRUM
--------------
 Mode   freq       Activity     Depolarization
       cm**-1     A**4/amu
-----------------------------------------------
  6:   1306.12      0.543210     0.750000
 11:   2917.05    112.400000     0.000000
";
        let p_ra = parse_spectrum_peaks(orca_raman, "Raman");
        assert_eq!(p_ra.len(), 2);
        assert!((p_ra[1].x_value - 2917.05).abs() < 1e-6);
        assert!((p_ra[1].intensity - 112.4).abs() < 1e-6);
    }

    #[test]
    fn test_parse_orca_uvvis_and_ecd_spectra() {
        let orca6_td = "\
                                 * O   R   C   A *
-----------------------------------------------------------------------------
         ABSORPTION SPECTRUM VIA TRANSITION ELECTRIC DIPOLE MOMENTS
-----------------------------------------------------------------------------
     Transition      Energy     Energy  Wavelength fosc(D2)      D2        DX        DY        DZ
                      (eV)      (cm-1)    (nm)                 (au**2)    (au)      (au)      (au)
-----------------------------------------------------------------------------
0-1A -> 1-1A         3.500000   28229.4   354.2   0.450000000   5.2500   0.1  0.2  2.2
0-1A -> 2-1A         4.800000   38714.6   258.3   0.120000000   1.0200   0.5  0.1  0.8

-----------
CD SPECTRUM
-----------
     Transition      Energy     Energy  Wavelength    R         MX        MY        MZ
                      (eV)      (cm-1)    (nm)    (1e-40*cgs)  (au)      (au)      (au)
-----------------------------------------------------------------------------
0-1A -> 1-1A         3.500000   28229.4   354.2   -15.2500      0.1       0.2       0.3
0-1A -> 2-1A         4.800000   38714.6   258.3    22.8000      0.1       0.2       0.3
";
        let uv = parse_spectrum_peaks(orca6_td, "UV-Vis");
        assert_eq!(uv.len(), 2);
        assert!((uv[0].x_value - 354.2).abs() < 1e-6);
        assert!((uv[0].intensity - 0.45).abs() < 1e-6);

        let ecd = parse_spectrum_peaks(orca6_td, "ECD");
        assert_eq!(ecd.len(), 2);
        assert!((ecd[0].intensity - (-15.25)).abs() < 1e-6);
        assert!((ecd[1].intensity - 22.80).abs() < 1e-6);
    }

    #[test]
    fn test_parse_orca_utf16le_coordinates_and_energy() {
        let orca_ch4 = "\
                                 * O   R   C   A *
---------------------------------
CARTESIAN COORDINATES (ANGSTROEM)
---------------------------------
  C      0.000000    0.000000    0.000000
  H      0.629118    0.629118    0.629118
  H     -0.629118   -0.629118    0.629118
  H     -0.629118    0.629118   -0.629118
  H      0.629118   -0.629118   -0.629118

----------------------------
FINAL SINGLE POINT ENERGY      -40.5123456789
";
        let (atoms, summary, _) =
            parse_gaussian_log_stream(std::io::Cursor::new(orca_ch4.as_bytes()));
        assert_eq!(atoms.len(), 5);
        assert_eq!(summary.formula.as_deref(), Some("CH4"));
        assert!((summary.total_energy_hartree.unwrap() - (-40.5123456789)).abs() < 1e-9);
    }

    #[test]
    fn test_gaussian_ir_only_does_not_spoof_raman_vcd_or_roa() {
        let gaussian_ir_only = "\
 Entering Link 1
 Gaussian, Inc.
 Frequencies --   100.0000               200.0000               300.0000
 IR Inten    --    12.3456                56.7890                90.1234
";
        let ir = parse_spectrum_peaks(gaussian_ir_only, "IR");
        assert_eq!(ir.len(), 3);
        assert!((ir[2].intensity - 90.1234).abs() < 1e-6);

        assert!(parse_spectrum_peaks(gaussian_ir_only, "Raman").is_empty());
        assert!(parse_spectrum_peaks(gaussian_ir_only, "VCD").is_empty());
        assert!(parse_spectrum_peaks(gaussian_ir_only, "ROA").is_empty());
    }

    #[test]
    fn test_natural_orbital_zero_energies_do_not_report_zero_gap() {
        let mut summary = WavefunctionSummary::default();
        let orbitals = vec![
            OrbitalInfo {
                index: 1,
                energy_hartree: 0.0,
                energy_ev: 0.0,
                occupancy: 2.0,
                spin_type: "A+B".to_string(),
                label: None,
            },
            OrbitalInfo {
                index: 2,
                energy_hartree: 0.0,
                energy_ev: 0.0,
                occupancy: 1.9727,
                spin_type: "A+B".to_string(),
                label: None,
            },
            OrbitalInfo {
                index: 3,
                energy_hartree: 0.0,
                energy_ev: 0.0,
                occupancy: 0.0273,
                spin_type: "A+B".to_string(),
                label: None,
            },
        ];
        enrich_homo_lumo(&mut summary, &orbitals);
        assert!(summary.homo_energy_ev.is_none());
        assert!(summary.lumo_energy_ev.is_none());
        assert!(summary.homo_lumo_gap_ev.is_none());
        assert!(summary.homo_index.is_none());
        assert!(summary.lumo_index.is_none());
    }

    #[test]
    fn test_parse_aim_paths_bohr_to_angstrom() {
        let sample = "\
        2

Path index:         1
        2
  0.0000000000E+00  0.0000000000E+00  0.0000000000E+00
  1.0000000000E+00  0.0000000000E+00  0.0000000000E+00

Path index:         2
        2
  0.0  1.0  0.0
  0.0  2.0  0.0
";
        let paths = parse_aim_paths(sample);
        assert_eq!(paths.len(), 2);
        assert_eq!(paths[0].index, 1);
        assert_eq!(paths[0].points.len(), 2);
        assert!((paths[0].points[1][0] - BOHR_TO_ANGSTROM).abs() < 1e-6);
        assert!((paths[1].points[1][1] - 2.0 * BOHR_TO_ANGSTROM).abs() < 1e-6);
    }

    #[test]
    fn test_parse_fuzzy_lidi_wrapped_matrix() {
        let sample = "\
Localization index:
  1(C ): 4.240   2(C ): 4.240   3(C ): 4.240   4(C ): 4.240   5(C ): 4.240   6(C ): 4.240
 Total delocalization index matrix *********************
             1             2             3             4             5
     1    4.240    1.469    0.106    0.105    0.106
     2    1.469    4.240    1.469    0.106    0.105
     3    0.106    1.469    4.240    1.469    0.106
     4    0.105    0.106    1.469    4.240    1.469
     5    0.106    0.105    0.106    1.469    4.240
     6    1.469    0.106    0.105    0.106    1.469
             6
     1    1.469
     2    0.106
     3    0.105
     4    0.106
     5    1.469
     6    4.240

";
        let res = parse_fuzzy_lidi(sample);
        assert_eq!(res.li_entries.len(), 6);
        assert_eq!(res.di_matrix.len(), 6);
        assert_eq!(res.di_matrix[0].len(), 6);
        assert!((res.di_matrix[0][5] - 1.469).abs() < 1e-6);
        assert!((res.di_matrix[5][0] - 1.469).abs() < 1e-6);
        assert!((res.di_matrix[5][5] - 4.240).abs() < 1e-6);
    }

    #[test]
    fn test_parse_electron_hole_and_nto_outputs() {
        let eh_out = "\
 D_x:   0.514  D_y:   0.011  D_z:   0.002    D index:   0.514 Angstrom
 Sr index (integral of Sr function):   0.52361 a.u.
 RMSD of hole in X/Y/Z:       1.447   1.161   0.438   Norm:   1.906 Angstrom
 RMSD of electron in X/Y/Z:   1.591   0.973   0.632   Norm:   1.969 Angstrom
 H_x:  1.519  H_y:  1.067  H_z:  0.535  H_CT:  1.519  H index:  1.938 Angstrom
 t index: -1.005 Angstrom
 Hole delocalization index (HDI):      22.05
 Electron delocalization index (EDI):  17.17
 Ghost-hunter index:    -19.262 eV, 1st term:  8.771 eV, 2nd term:    28.032 eV
 Excitation energy of this state:     3.907 eV
";
        let m = parse_electron_hole_metrics(eh_out);
        assert!((m.d_index_angstrom.unwrap() - 0.514).abs() < 1e-6);
        assert!((m.sr_index.unwrap() - 0.52361).abs() < 1e-6);
        assert!((m.h_index_angstrom.unwrap() - 1.938).abs() < 1e-6);
        assert!((m.t_index_angstrom.unwrap() - (-1.005)).abs() < 1e-6);
        assert!((m.hdi.unwrap() - 22.05).abs() < 1e-6);
        assert!((m.edi.unwrap() - 17.17).abs() < 1e-6);
        assert!((m.excitation_energy_ev.unwrap() - 3.907).abs() < 1e-6);

        let nto_out = "\
 The highest 10 eigenvalues of NTO pairs:
    0.992492    0.008236    0.000339    0.000172    0.000149
 Sum of all eigenvalues:  1.001632
";
        let n = parse_nto_eigenvalues(nto_out);
        assert_eq!(n.eigenvalues.len(), 5);
        assert!((n.eigenvalue_sum.unwrap() - 1.001632).abs() < 1e-6);
        assert!(n.dominant_weight_pct.unwrap() > 99.0);
    }

    #[test]
    fn test_parse_ifct_result_exact_stdout() {
        let sample = "\
 Contribution of each fragment to hole and electron:
  1  Hole:   1.79 %     Electron:   2.00 %
  2  Hole:  98.21 %     Electron:  98.00 %
 Variation of population number of fragment  1:   0.00214
 Variation of population number of fragment  2:  -0.00214
 Intrafragment electron redistribution of fragment  1:   0.00036
 Intrafragment electron redistribution of fragment  2:   0.96246
 Transferred electrons between fragments:
  1 ->  2:   0.01752       1 <-  2:   0.01966     Net  1 ->  2:  -0.00214
 Intrinsic charge transfer percentage, CT(%):      3.718 %
 Intrinsic local excitation percentage, LE(%):    96.282 %
 Apparent charge transfer percentage, CT(%):       0.214 %
 Apparent local excitation percentage, LE(%):     99.786 %
";
        let r = parse_ifct_result(sample, 2);
        assert_eq!(r.fragments.len(), 2);
        assert_eq!(r.transfer_matrix.len(), 2);
        assert!((r.transfer_matrix[0][0] - 0.00036).abs() < 1e-6);
        assert!((r.transfer_matrix[1][1] - 0.96246).abs() < 1e-6);
        assert!((r.transfer_matrix[0][1] - 0.01752).abs() < 1e-6);
        assert!((r.transfer_matrix[1][0] - 0.01966).abs() < 1e-6);
        assert!((r.intrinsic_ct_pct.unwrap() - 3.718).abs() < 1e-6);
        assert!((r.intrinsic_le_pct.unwrap() - 96.282).abs() < 1e-6);
    }

    #[test]
    fn test_full_118_element_periodic_table_and_uks_bond_order_guard() {
        // P0-06: Heavy metals, lanthanides, actinides, superheavy Z=1..=118
        for (z, sym) in [
            (1u8, "H"), (26, "Fe"), (44, "Ru"), (46, "Pd"), (55, "Cs"),
            (57, "La"), (63, "Eu"), (77, "Ir"), (78, "Pt"), (79, "Au"),
            (82, "Pb"), (92, "U"), (118, "Og"),
        ] {
            assert_eq!(atomic_symbol(z), sym);
            let atom = make_atom(1, sym, 0.0, 0.0, 0.0);
            assert_eq!(atom.atomic_number, z);
            assert_eq!(atom.symbol, sym);
            assert!(atom.covalent_radius > 0.2);
            assert!(atom.vdw_radius >= atom.covalent_radius);
        }

        // P0-02: Real Multiwfn UKS Menu 9 prints Alpha/Beta/Total lines followed by deprecated mixed table
        let uks_bo = "\
 Bond orders with absolute value >= 0.050000:
    #     1:    1(C )    2(C ) Alpha:   0.512000 Beta:   0.488000 Total:   1.000000
 Bond order from mixed alpha&beta density matrix:
    #     1:    1(C )    2(C )  0.000200
";
        let parsed = parse_bond_orders(uks_bo);
        assert_eq!(parsed.len(), 1);
        assert!((parsed[0].bond_order - 1.000000).abs() < 1e-6);

        // P2-01: Negative Mulliken orbital composition must not be dropped (sorted descending)
        let neg_comp = " Atom     1(C ) :   -1.2500 %\n Atom     2(N ) :  101.2500 %\n";
        let comps = parse_orbital_composition(neg_comp);
        assert_eq!(comps.len(), 2);
        assert!((comps[0].percentage - 101.25).abs() < 1e-6);
        assert!((comps[1].percentage - (-1.25)).abs() < 1e-6);
    }

    #[test]
    fn test_round2_p0_molden_input_cif_sym_and_td_freq_split() {
        // R2-P0-08: compound ORCA extension normalization
        assert_eq!(canonical_qc_extension(Path::new("/tmp/orca.molden.input")), "molden");
        assert_eq!(canonical_qc_extension(Path::new("/tmp/wave.BMWFN")), "bmwfn");

        // R2-P0-09: combined TD+Freq log requesting IR must NOT return UV-Vis wavelengths (nm)
        let td_freq = "\
 Excitation energies and oscillator strengths:
 Excited State   1:   Singlet-A      3.1000 eV  399.95 nm  f=0.4500  <S**2>=0.000
 Frequencies --   1500.1234   1650.5678
 IR Inten    --     12.3400     56.7800
";
        let ir = parse_spectrum_peaks(td_freq, "IR");
        assert_eq!(ir.len(), 2);
        assert!((ir[0].x_value - 1500.1234).abs() < 1e-3);
        let uv = parse_spectrum_peaks(td_freq, "UV-Vis");
        assert_eq!(uv.len(), 1);
        assert!((uv[0].x_value - 399.95).abs() < 1e-2);
        // P1: ECD without R(length)/R(velocity) must NOT spoof positive f
        let ecd = parse_spectrum_peaks(td_freq, "ECD");
        assert!(ecd.is_empty());

        // R2-P0-10: non-P1 CIF expands symmetry operations
        let cif = "\
data_test
_cell_length_a 5.0
_cell_length_b 5.0
_cell_length_c 5.0
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_symmetry_equiv_pos_as_xyz
'x, y, z'
'-x, -y, -z'
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C 0.25 0.25 0.25
";
        let (atoms, summary, _) = parse_cif_stream(std::io::Cursor::new(cif.as_bytes()));
        assert_eq!(atoms.len(), 2);
        assert_eq!(summary.num_atoms, Some(2));

        // Glued negative Gaussian frequency values (e.g. "-123.4567-234.5678")
        let glued = "\
 Harmonic frequencies (cm**-1)
 Frequencies --   -123.4567-234.5678   1500.0000
 IR Inten    --     10.0000     20.0000     30.0000
";
        let g_ir = parse_spectrum_peaks(glued, "IR");
        assert_eq!(g_ir.len(), 3);
        assert!((g_ir[0].x_value - (-123.4567)).abs() < 1e-4);
        assert!((g_ir[1].x_value - (-234.5678)).abs() < 1e-4);
        assert!((g_ir[2].x_value - 1500.0).abs() < 1e-4);
    }
}
