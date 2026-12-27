use encoding_rs::{GBK, UTF_16BE, UTF_16LE};
use serde::{Deserialize, Serialize};
use std::io::{BufRead, Read};

pub(crate) const MAX_LINE_BYTES: u64 = 4 * 1024 * 1024;
pub(crate) const MAX_STREAM_ARRAY_ITEMS: usize = 2_000_000;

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
pub(crate) struct LossyLines<R: BufRead> {
    reader: R,
    buf: Vec<u8>,
}

impl<R: BufRead> LossyLines<R> {
    pub(crate) fn new(reader: R) -> Self {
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

pub(crate) fn vectors_to_cell_params(v: [[f64; 3]; 3]) -> (f64, f64, f64, f64, f64, f64) {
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
