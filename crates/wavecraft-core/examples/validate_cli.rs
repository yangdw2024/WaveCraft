//! CLI helper for WaveCraft Scientific Validation Suite.
//! Usage:
//!   validate_cli inspect <file_path>
//!   validate_cli cube <cube_path> [isovalue]
//!   validate_cli mwfn-inspect <multiwfn_exe> <file_path>

use std::env;
use std::path::Path;
use std::time::Instant;

use wavecraft_core::config::WaveCraftConfig;
use wavecraft_core::cube::CubeData;
use wavecraft_core::engine::MultiwfnEngine;
use wavecraft_core::gto::{evaluate_mo_point_bohr, extract_zero_disk_mo_payload};
use wavecraft_core::parser::quick_inspect_file;

#[tokio::main]
async fn main() {
    let args: Vec<String> = env::args().collect();
    if args.len() < 3 {
        eprintln!("Usage: validate_cli <inspect|cube|mwfn-inspect> ...");
        std::process::exit(2);
    }

    match args[1].as_str() {
        "inspect" => {
            let p = Path::new(&args[2]);
            let t0 = Instant::now();
            let (atoms, summary, orbitals) = quick_inspect_file(p);
            let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;
            let out = serde_json::json!({
                "mode": "quick_inspect_file",
                "elapsed_ms": elapsed_ms,
                "atom_count": atoms.len(),
                "orbital_count": orbitals.len(),
                "summary": summary,
            });
            match serde_json::to_string(&out) {
                Ok(json) => println!("{json}"),
                Err(e) => {
                    eprintln!("JSON serialization error: {e}");
                    std::process::exit(1);
                }
            }
        }
        "cube" => {
            let p = Path::new(&args[2]);
            let iso: f64 = args.get(3).and_then(|s| s.parse().ok()).unwrap_or(0.001);
            let t0 = Instant::now();
            let cube = CubeData::from_file(p).expect("parse cube");
            let parse_ms = t0.elapsed().as_secs_f64() * 1000.0;
            let t1 = Instant::now();
            let dual = cube.extract_dual_isosurface(iso);
            let mc_ms = t1.elapsed().as_secs_f64() * 1000.0;
            let out = serde_json::json!({
                "mode": "cube",
                "parse_ms": parse_ms,
                "mc_ms": mc_ms,
                "dims": cube.dims,
                "origin_ang": cube.origin,
                "axes_ang": cube.axes,
                "atom_count": cube.atoms.len(),
                "voxel_count": cube.values.len(),
                "min_value": cube.min_value,
                "max_value": cube.max_value,
                "first_6_values": &cube.values[..cube.values.len().min(6)],
                "last_6_values": &cube.values[cube.values.len().saturating_sub(6)..],
                "isovalue": iso,
                "positive_triangles": dual.positive.triangle_count,
                "positive_area_ang2": dual.positive.surface_area(),
                "positive_volume_ang3": dual.positive.signed_volume(),
                "has_negative": dual.has_negative,
                "negative_triangles": dual.negative.as_ref().map(|m| m.triangle_count).unwrap_or(0),
            });
            match serde_json::to_string(&out) {
                Ok(json) => println!("{json}"),
                Err(e) => {
                    eprintln!("JSON serialization error: {e}");
                    std::process::exit(1);
                }
            }
        }
        "mwfn-inspect" => {
            if args.len() < 4 {
                eprintln!("Usage: validate_cli mwfn-inspect <multiwfn_exe> <file_path>");
                std::process::exit(2);
            }
            let mwfn = args[2].clone();
            let target = args[3].clone();
            let cfg = WaveCraftConfig {
                multiwfn_path: Some(mwfn),
                ..Default::default()
            };
            let engine = MultiwfnEngine::new(cfg);
            let t0 = Instant::now();
            let insp = engine
                .inspect_molecule(&target)
                .await
                .expect("mwfn inspect failed");
            let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;
            let out = serde_json::json!({
                "mode": "mwfn_inspect",
                "elapsed_ms": elapsed_ms,
                "atom_count": insp.atoms.len(),
                "bond_count": insp.bonds.len(),
                "orbital_count": insp.orbitals.len(),
                "summary": insp.summary,
            });
            match serde_json::to_string(&out) {
                Ok(json) => println!("{json}"),
                Err(e) => {
                    eprintln!("JSON serialization error: {e}");
                    std::process::exit(1);
                }
            }
        }
        "eval-mo" => {
            if args.len() < 7 {
                eprintln!(
                    "Usage: validate_cli eval-mo <file_path> <mo_idx> <x_bohr> <y_bohr> <z_bohr>"
                );
                std::process::exit(2);
            }
            let p = Path::new(&args[2]);
            let mo: usize = args[3].parse().expect("mo_idx");
            let xb: f64 = args[4].parse().expect("x_bohr");
            let yb: f64 = args[5].parse().expect("y_bohr");
            let zb: f64 = args[6].parse().expect("z_bohr");
            let payload =
                extract_zero_disk_mo_payload(p, mo, "Coarse").expect("extract zero disk mo");
            let val = evaluate_mo_point_bohr(&payload.primitives, [xb, yb, zb]);
            println!(
                "{}",
                serde_json::json!({
                    "orbital_index": payload.orbital_index,
                    "source_format": payload.source_format,
                    "num_primitives": payload.num_primitives,
                    "value": val,
                })
            );
        }
        other => {
            eprintln!("Unknown mode: {other}");
            std::process::exit(2);
        }
    }
}
