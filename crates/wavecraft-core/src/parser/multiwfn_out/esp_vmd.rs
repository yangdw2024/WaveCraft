use super::super::LossyLines;
use regex::Regex;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct EspSurfaceResult {
    pub volume_angstrom3: Option<f64>,
    pub density_g_cm3: Option<f64>,
    pub vs_min_kcal: Option<f64>,
    pub vs_max_kcal: Option<f64>,
    pub overall_area_angstrom2: Option<f64>,
    pub positive_area_angstrom2: Option<f64>,
    pub negative_area_angstrom2: Option<f64>,
    #[serde(default)]
    pub overall_avg_kcal: Option<f64>,
    #[serde(default)]
    pub positive_avg_kcal: Option<f64>,
    #[serde(default)]
    pub negative_avg_kcal: Option<f64>,
    pub sigma2_tot_kcal2: Option<f64>,
    pub sigma2_pos_kcal2: Option<f64>,
    pub sigma2_neg_kcal2: Option<f64>,
    pub balance_nu: Option<f64>,
    #[serde(default)]
    pub sigma2_nu_product_kcal2: Option<f64>,
    pub internal_charge_sep_pi_kcal: Option<f64>,
    pub mpi_ev: Option<f64>,
    pub mpi_kcal: Option<f64>,
    #[serde(default)]
    pub nonpolar_area_angstrom2: Option<f64>,
    pub nonpolar_area_pct: Option<f64>,
    #[serde(default)]
    pub polar_area_angstrom2: Option<f64>,
    pub polar_area_pct: Option<f64>,
    #[serde(default)]
    pub overall_skewness: Option<f64>,
    #[serde(default)]
    pub positive_skewness: Option<f64>,
    #[serde(default)]
    pub negative_skewness: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EspHistogramBin {
    pub begin_kcal: f64,
    pub end_kcal: f64,
    pub center_kcal: f64,
    pub area_angstrom2: Option<f64>,
    pub count: usize,
    pub pct: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EspSurfaceExtremum {
    pub index: usize,
    pub kind: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub value_kcal: f64,
}

pub(super) fn cap_f64_re(re: &Regex, text: &str) -> Option<f64> {
    re.captures(text)?.get(1)?.as_str().parse::<f64>().ok()
}

pub fn parse_esp_surface(stdout: &str) -> EspSurfaceResult {
    EspSurfaceResult {
        volume_angstrom3: cap_f64_re(
            cached_re!(r"Volume:\s+[-+\d.]+\s+Bohr\^3\s+\(\s*([-+\d.]+)\s+Angstrom\^3\)"),
            stdout,
        ),
        density_g_cm3: cap_f64_re(
            cached_re!(r"Estimated density according to mass and volume.*?:\s+([-+\d.]+)"),
            stdout,
        ),
        vs_min_kcal: cap_f64_re(
            cached_re!(r"Minimal value:\s+([-+\d.]+)\s+kcal/mol"),
            stdout,
        ),
        vs_max_kcal: cap_f64_re(
            cached_re!(r"Maximal value:\s+([-+\d.]+)\s+kcal/mol"),
            stdout,
        ),
        overall_area_angstrom2: cap_f64_re(
            cached_re!(
                r"Overall surface area:\s+[-+\d.]+\s+Bohr\^2\s+\(\s*([-+\d.]+)\s+Angstrom\^2\)"
            ),
            stdout,
        ),
        positive_area_angstrom2: cap_f64_re(
            cached_re!(
                r"Positive surface area:\s+[-+\d.]+\s+Bohr\^2\s+\(\s*([-+\d.]+)\s+Angstrom\^2\)"
            ),
            stdout,
        ),
        negative_area_angstrom2: cap_f64_re(
            cached_re!(
                r"Negative surface area:\s+[-+\d.]+\s+Bohr\^2\s+\(\s*([-+\d.]+)\s+Angstrom\^2\)"
            ),
            stdout,
        ),
        overall_avg_kcal: cap_f64_re(
            cached_re!(
                r"Overall average value:\s+[-+\d.]+\s+a\.u\.\s+\(\s*([-+\d.]+)\s+kcal/mol\)"
            ),
            stdout,
        ),
        positive_avg_kcal: cap_f64_re(
            cached_re!(
                r"Positive average value:\s+[-+\d.]+\s+a\.u\.\s+\(\s*([-+\d.]+)\s+kcal/mol\)"
            ),
            stdout,
        ),
        negative_avg_kcal: cap_f64_re(
            cached_re!(
                r"Negative average value:\s+[-+\d.]+\s+a\.u\.\s+\(\s*([-+\d.]+)\s+kcal/mol\)"
            ),
            stdout,
        ),
        sigma2_tot_kcal2: cap_f64_re(
            cached_re!(
                r"Overall variance \(sigma\^2_tot\):\s+[-+\d.]+\s+a\.u\.\^2\s+\(\s*([-+\d.]+)\s+\(kcal/mol\)\^2\)"
            ),
            stdout,
        ),
        sigma2_pos_kcal2: cap_f64_re(
            cached_re!(
                r"Positive variance:\s+[-+\d.]+\s+a\.u\.\^2\s+\(\s*([-+\d.]+)\s+\(kcal/mol\)\^2\)"
            ),
            stdout,
        ),
        sigma2_neg_kcal2: cap_f64_re(
            cached_re!(
                r"Negative variance:\s+[-+\d.]+\s+a\.u\.\^2\s+\(\s*([-+\d.]+)\s+\(kcal/mol\)\^2\)"
            ),
            stdout,
        ),
        balance_nu: cap_f64_re(
            cached_re!(r"Balance of charges \(nu\):\s+([-+\d.]+)"),
            stdout,
        ),
        sigma2_nu_product_kcal2: cap_f64_re(
            cached_re!(
                r"Product of sigma\^2_tot and nu:\s+[-+\d.]+\s+a\.u\.\^2\s+\(\s*([-+\d.]+)\s+\(kcal/mol\)\^2\)"
            ),
            stdout,
        ),
        internal_charge_sep_pi_kcal: cap_f64_re(
            cached_re!(
                r"Internal charge separation \(Pi\):\s+[-+\d.]+\s+a\.u\.\s+\(\s*([-+\d.]+)\s+kcal/mol\)"
            ),
            stdout,
        ),
        mpi_ev: cap_f64_re(
            cached_re!(r"Molecular polarity index \(MPI\):\s+([-+\d.]+)\s+eV"),
            stdout,
        ),
        mpi_kcal: cap_f64_re(
            cached_re!(
                r"Molecular polarity index \(MPI\):\s+[-+\d.]+\s+eV\s+\(\s*([-+\d.]+)\s+kcal/mol\)"
            ),
            stdout,
        ),
        nonpolar_area_angstrom2: cap_f64_re(
            cached_re!(r"Nonpolar surface area.*?:\s+([-+\d.]+)\s+Angstrom\^2"),
            stdout,
        ),
        nonpolar_area_pct: cap_f64_re(
            cached_re!(r"Nonpolar surface area.*?Angstrom\^2\s+\(\s*([-+\d.]+)\s*%\)"),
            stdout,
        ),
        polar_area_angstrom2: cap_f64_re(
            cached_re!(r"Polar surface area.*?:\s+([-+\d.]+)\s+Angstrom\^2"),
            stdout,
        ),
        polar_area_pct: cap_f64_re(
            cached_re!(r"Polar surface area.*?Angstrom\^2\s+\(\s*([-+\d.]+)\s*%\)"),
            stdout,
        ),
        overall_skewness: cap_f64_re(cached_re!(r"Overall skewness:\s+([-+\d.Ee]+)"), stdout),
        positive_skewness: cap_f64_re(cached_re!(r"Positive skewness:\s+([-+\d.Ee]+)"), stdout),
        negative_skewness: cap_f64_re(cached_re!(r"Negative skewness:\s+([-+\d.Ee]+)"), stdout),
    }
}

/// Parse Multiwfn's `surfarea.txt` table (`Begin End Center Area %`).
pub fn parse_esp_surfarea_txt(text: &str) -> Vec<EspHistogramBin> {
    let mut bins = Vec::new();
    for line in text.lines() {
        let cols: Vec<&str> = line.split_whitespace().collect();
        if cols.len() != 5 {
            continue;
        }
        let (Ok(begin), Ok(end), Ok(center), Ok(area), Ok(pct)) = (
            cols[0].parse::<f64>(),
            cols[1].parse::<f64>(),
            cols[2].parse::<f64>(),
            cols[3].parse::<f64>(),
            cols[4].parse::<f64>(),
        ) else {
            continue;
        };
        if begin.is_finite() && end.is_finite() && center.is_finite() && pct.is_finite() {
            bins.push(EspHistogramBin {
                begin_kcal: begin,
                end_kcal: end,
                center_kcal: center,
                area_angstrom2: if area.is_finite() { Some(area) } else { None },
                count: 0,
                pct,
            });
        }
    }
    bins
}

/// Stream a Multiwfn `vtx.pdb` file (hundreds of thousands of `HETATM` surface vertices,
/// B-factor column 61-66 = ESP in kcal/mol) into an area-% histogram in constant memory.
pub fn compute_esp_histogram_from_vtx_pdb<R: std::io::BufRead>(
    reader: R,
    bin_width: f64,
    x_min: f64,
    x_max: f64,
) -> (Vec<EspHistogramBin>, usize, f64, f64) {
    let bw = if bin_width.is_finite() && bin_width >= 0.5 {
        bin_width.min(25.0)
    } else {
        5.0
    };
    let (lo, hi) = if x_min.is_finite() && x_max.is_finite() && x_max > x_min {
        (x_min, x_max)
    } else {
        (-35.0, 35.0)
    };
    let n_bins = (((hi - lo) / bw).ceil() as usize).clamp(1, 200);
    let mut counts = vec![0usize; n_bins];
    let mut total = 0usize;
    let mut in_range = 0usize;
    let mut vmin = f64::INFINITY;
    let mut vmax = f64::NEG_INFINITY;

    for line in LossyLines::new(reader) {
        if !line.starts_with("HETATM") || line.len() < 66 {
            continue;
        }
        let Some(slice) = line.get(60..66) else {
            continue;
        };
        let Ok(val) = slice.trim().parse::<f64>() else {
            continue;
        };
        if !val.is_finite() {
            continue;
        }
        total += 1;
        if val < vmin {
            vmin = val;
        }
        if val > vmax {
            vmax = val;
        }
        if val >= lo && val <= hi {
            let idx = (((val - lo) / bw).floor() as usize).min(n_bins - 1);
            counts[idx] += 1;
            in_range += 1;
        }
    }

    let denom = if in_range > 0 { in_range as f64 } else { 1.0 };
    let bins = (0..n_bins)
        .map(|i| {
            let begin = lo + i as f64 * bw;
            let end = (begin + bw).min(hi);
            EspHistogramBin {
                begin_kcal: begin,
                end_kcal: end,
                center_kcal: 0.5 * (begin + end),
                area_angstrom2: None,
                count: counts[i],
                pct: (counts[i] as f64 / denom) * 100.0,
            }
        })
        .collect();

    if total == 0 {
        (bins, 0, 0.0, 0.0)
    } else {
        (bins, total, vmin, vmax)
    }
}

/// Parse local surface ESP extrema from Multiwfn `surfanalysis.pdb`
/// (`name C` = positive maxima, `name O` = negative minima, B-factor = kcal/mol).
pub fn parse_esp_extrema_from_pdb(text: &str) -> Vec<EspSurfaceExtremum> {
    let mut extrema = Vec::new();
    for line in text.lines() {
        if !(line.starts_with("HETATM") || line.starts_with("ATOM  ")) || line.len() < 54 {
            continue;
        }
        let atom_name = line.get(12..16).unwrap_or("").trim();
        let kind = match atom_name {
            "C" => "max",
            "O" => "min",
            _ => continue,
        };
        let (Ok(x), Ok(y), Ok(z)) = (
            line.get(30..38).unwrap_or("").trim().parse::<f64>(),
            line.get(38..46).unwrap_or("").trim().parse::<f64>(),
            line.get(46..54).unwrap_or("").trim().parse::<f64>(),
        ) else {
            continue;
        };
        let raw_bfac = line.get(60..66).unwrap_or("").trim();
        // Anions with ESP < -99.99 kcal/mol overflow PDB F6.2 as "******";
        // never silently replace overflow with 0.0 kcal/mol.
        let value_kcal = if raw_bfac.contains('*') {
            continue;
        } else if let Ok(v) = raw_bfac.parse::<f64>() {
            v
        } else {
            continue;
        };
        if x.is_finite() && y.is_finite() && z.is_finite() && value_kcal.is_finite() {
            extrema.push(EspSurfaceExtremum {
                index: extrema.len() + 1,
                kind: kind.to_string(),
                x,
                y,
                z,
                value_kcal,
            });
        }
    }
    extrema
}

/// Options for generating a portable, universal VMD ESP surface rendering script.
#[derive(Debug, Clone)]
pub struct VmdEspOptions<'a> {
    pub prefix: &'a str,
    pub isovalue: f64,
    pub color_low_au: f64,
    pub color_high_au: f64,
    pub color_method: &'a str,
    pub material: &'a str,
    pub opacity: f64,
    pub resolution: u32,
    pub show_extrema: bool,
    pub mol_pdb: Option<&'a str>,
    pub density_cub: Option<&'a str>,
    pub totesp_cub: Option<&'a str>,
    pub surfanalysis_pdb: Option<&'a str>,
}

/// Generate a portable, relative-path VMD BWR EdgyGlass ESP rendering script (zero hardcoded paths).
pub fn generate_vmd_esp_tcl(
    prefix: &str,
    isovalue: f64,
    color_low_au: f64,
    color_high_au: f64,
) -> String {
    generate_vmd_esp_tcl_with_files(
        prefix,
        isovalue,
        color_low_au,
        color_high_au,
        None,
        None,
        None,
        None,
    )
}

fn sanitize_tcl_filename(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or(name);
    base.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.') {
                c
            } else {
                '_'
            }
        })
        .collect()
}

/// Generate a portable, relative-path VMD BWR EdgyGlass ESP rendering script using actual discovered basenames.
#[allow(clippy::too_many_arguments)]
pub fn generate_vmd_esp_tcl_with_files(
    prefix: &str,
    isovalue: f64,
    color_low_au: f64,
    color_high_au: f64,
    mol_pdb: Option<&str>,
    density_cub: Option<&str>,
    totesp_cub: Option<&str>,
    surfanalysis_pdb: Option<&str>,
) -> String {
    generate_vmd_esp_tcl_with_options(&VmdEspOptions {
        prefix,
        isovalue,
        color_low_au,
        color_high_au,
        color_method: "BWR",
        material: "EdgyGlass",
        opacity: 0.70,
        resolution: 1600,
        show_extrema: true,
        mol_pdb,
        density_cub,
        totesp_cub,
        surfanalysis_pdb,
    })
}

/// Generate a portable, universal VMD ESP rendering script with customizable color scale, material,
/// opacity, resolution, and extrema toggle (zero hardcoded machine paths).
pub fn generate_vmd_esp_tcl_with_options(opts: &VmdEspOptions<'_>) -> String {
    let safe_prefix = sanitize_tcl_filename(opts.prefix);
    let p = if safe_prefix.is_empty() {
        "mol"
    } else {
        &safe_prefix
    };
    let mol_file = opts
        .mol_pdb
        .map(sanitize_tcl_filename)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("{p}_mol.pdb"));
    let dens_file = opts
        .density_cub
        .map(sanitize_tcl_filename)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("{p}_density.cub"));
    let esp_file = opts
        .totesp_cub
        .map(sanitize_tcl_filename)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("{p}_totesp.cub"));
    let ext_file = opts
        .surfanalysis_pdb
        .map(sanitize_tcl_filename)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("{p}_surfanalysis.pdb"));

    let color_method = match opts.color_method.trim().to_ascii_uppercase().as_str() {
        "BWR" => "BWR",
        "BGR" => "BGR",
        "RWB" => "RWB",
        "RGB" => "RGB",
        "BLW" | "BLK" | "BLKW" => "BlkW",
        "VIRIDIS" => "Viridis",
        _ => "BWR",
    };
    let material = match opts.material.trim() {
        "EdgyGlass" | "Glossy" | "Transparent" | "AOShiny" | "Diffuse" | "Glass1" => {
            opts.material.trim()
        }
        _ => "EdgyGlass",
    };
    let opacity = opts.opacity.clamp(0.10, 1.00);
    let res = opts.resolution.clamp(800, 3840);
    let iso = opts.isovalue.clamp(0.0001, 1.0);
    let (lo, hi) = if opts.color_low_au.is_finite()
        && opts.color_high_au.is_finite()
        && opts.color_high_au > opts.color_low_au
    {
        (opts.color_low_au, opts.color_high_au)
    } else {
        (-0.042, 0.028)
    };

    let extrema_block = if opts.show_extrema {
        format!(
            r#"
mol new {ext_file}
set exid [molinfo top]
mol modstyle 0 $exid VDW 0.07 20
mol modselect 0 $exid {{name C}}
mol modcolor 0 $exid colorid 32
mol addrep $exid
mol modstyle 1 $exid VDW 0.07 20
mol modselect 1 $exid {{name O}}
mol modcolor 1 $exid colorid 21
"#
        )
    } else {
        String::new()
    };

    let material_block = if material == "EdgyGlass" {
        format!(
            r#"material change transparency EdgyGlass 1.0
material change specular EdgyGlass 0.15
material change shininess EdgyGlass 0.95
material change opacity EdgyGlass {opacity:.2}
material change outlinewidth EdgyGlass 0.9
material change outline EdgyGlass 0
"#
        )
    } else {
        format!("material change opacity {material} {opacity:.2}\n")
    };

    format!(
        r#"# WaveCraft Universal Portable VMD ESP Surface Script (Relative Paths Only)
# Usage: vmd -dispdev win -e {p}_draw_ESP.tcl
color scale method {color_method}
color Display Background white
axes location Off
display depthcue off
display rendermode GLSL
light 2 on
light 3 on

{material_block}mol new {mol_file}
mol modstyle 0 top CPK 1.0 0.3 22 0

mol new {dens_file}
mol addfile {esp_file}
set cubid [molinfo top]
mol addrep $cubid
mol modstyle 0 $cubid Isosurface {iso:.4} 0 0 0 1 1
mol modmaterial 0 $cubid {material}
mol modcolor 0 $cubid Volume 1
mol scaleminmax $cubid 0 {lo:.4} {hi:.4}
{extrema_block}
display projection Orthographic
display resetview
scale by 1.25
display resize {res} {res}
# Optional Tachyon offline render (requires tachyon on PATH):
# render Tachyon {p}_esp.bmp "tachyon" -aasamples 12 %s -format BMP -o {p}_esp.bmp
"#
    )
}
