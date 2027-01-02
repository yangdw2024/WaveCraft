use std::fs;
use std::path::PathBuf;
use wavecraft_core::commands::CommandGenerator;
use wavecraft_core::config::WaveCraftConfig;
use wavecraft_core::engine::MultiwfnEngine;
use wavecraft_core::parser::{
    parse_chg_file, parse_orbital_irrep_report, parse_two_electron_integrals,
};

fn resolve_multiwfn_example(name: &str) -> Option<PathBuf> {
    let mwfn_exe = WaveCraftConfig::detect_multiwfn_path()?;
    let candidate = PathBuf::from(mwfn_exe)
        .parent()?
        .join("examples")
        .join(name);
    candidate.is_file().then_some(candidate)
}

#[tokio::test]
async fn test_multiwfn_2026_12_24_plus_live_irrep_eeqbc_2e_and_bmwfn() {
    let mut cfg = WaveCraftConfig::default();
    let tmp_work = std::env::temp_dir().join(format!("wc_v416_test_{}", std::process::id()));
    let _ = fs::create_dir_all(&tmp_work);
    cfg.work_dir_root = tmp_work.to_string_lossy().to_string();

    let engine = MultiwfnEngine::new(cfg);
    let ver = engine.probe_multiwfn_version().await;
    if !ver.supports_2026_12_24_features() {
        let explicit_mwfn = std::env::var("MULTIWFN_EXE")
            .ok()
            .or_else(|| std::env::var("WAVECRAFT_MULTIWFN_PATH").ok())
            .is_some_and(|v| !v.trim().is_empty());
        assert!(
            !(explicit_mwfn && ver.version.is_none()),
            "Explicit Multiwfn executable was configured, but banner parsed as unknown: {ver:?}"
        );
        // CI runners without Multiwfn 2026.12.24+ still verify deterministic parser & command contracts.
        assert!(!CommandGenerator::charge_requires_wavefunction("EEQBC"));
        assert!(!CommandGenerator::charge_requires_wavefunction("QEq"));
        assert!(CommandGenerator::charge_requires_wavefunction("ADCH"));
        for (fmt, code) in [("47", "8"), ("mwfn", "32"), ("bmwfn", "40")] {
            let (cmds, _) = CommandGenerator::export_commands(fmt).expect("export command");
            assert_eq!(
                cmds,
                vec![
                    "100",
                    "2",
                    code,
                    &format!("wavecraft_export.{fmt}"),
                    "0",
                    "0",
                    "q"
                ]
            );
        }
        let _ = fs::remove_dir_all(&tmp_work);
        return;
    }

    let (Some(h2o), Some(o2)) = (
        resolve_multiwfn_example("H2O.fch"),
        resolve_multiwfn_example("O2.fch"),
    ) else {
        let _ = fs::remove_dir_all(&tmp_work);
        return;
    };

    // 1. Live Menu 6 -> 39 IRREP & Purity on closed-shell H2O (C2v) & open-shell O2 (Dinfh)
    let irrep_cmds = CommandGenerator::orbital_irrep_commands("occupied", "tight", false)
        .expect("valid irrep commands");
    let ir_res = engine
        .run_multiwfn(&h2o.to_string_lossy(), &irrep_cmds, "test_h2o_irrep", 30)
        .await
        .expect("Multiwfn 6->39 H2O run");
    let orbsym_txt = ir_res
        .generated_files
        .iter()
        .find(|f| f.to_ascii_lowercase().ends_with("orbsym.txt"))
        .and_then(|f| fs::read_to_string(f).ok());
    let rep = parse_orbital_irrep_report(&ir_res.stdout, orbsym_txt.as_deref());
    assert_eq!(rep.active_group.as_deref(), Some("C2v"));
    assert_eq!(rep.electronic_state_irrep.as_deref(), Some("1A1"));
    assert!(!rep.orbitals.is_empty());

    let o2_res = engine
        .run_multiwfn(&o2.to_string_lossy(), &irrep_cmds, "test_o2_irrep", 30)
        .await
        .expect("Multiwfn 6->39 O2 run");
    let o2_orbsym = o2_res
        .generated_files
        .iter()
        .find(|f| f.to_ascii_lowercase().ends_with("orbsym.txt"))
        .and_then(|f| fs::read_to_string(f).ok());
    let o2_rep = parse_orbital_irrep_report(&o2_res.stdout, o2_orbsym.as_deref());
    assert_eq!(o2_rep.active_group.as_deref(), Some("Dinfh"));
    assert_eq!(o2_rep.electronic_state_irrep.as_deref(), Some("3SGg-"));

    // 2. Live Geometry-Only EEQBC / QEq / EQEq on a pure .xyz file (0 wavefunction coefficients)
    let xyz_file = tmp_work.join("water_geom_only.xyz");
    fs::write(
        &xyz_file,
        "3\nwater geometry only\nO  0.000000  0.000000  0.117300\nH  0.000000  0.757200 -0.469200\nH  0.000000 -0.757200 -0.469200\n",
    )
    .expect("write xyz");
    for method in ["EEQBC", "QEq", "EQEq"] {
        let chg_cmds = CommandGenerator::charge_commands(method).expect("charge cmds");
        let chg_res = engine
            .run_multiwfn(&xyz_file.to_string_lossy(), &chg_cmds, method, 30)
            .await
            .expect("geometry-only fast charge run");
        let chg_path = chg_res
            .generated_files
            .iter()
            .find(|f| f.to_ascii_lowercase().ends_with(".chg"))
            .expect(".chg file exported");
        let parsed_chg = parse_chg_file(&fs::read_to_string(chg_path).expect("read .chg"));
        assert_eq!(
            parsed_chg.len(),
            3,
            "{method} should produce 3 atomic charges"
        );
        let sum_q: f64 = parsed_chg.iter().map(|c| c.charge).sum();
        assert!(
            sum_q.abs() < 1e-5,
            "{method} net charge conservation failed: {sum_q}"
        );
        assert!(
            parsed_chg[0].charge < 0.0,
            "{method} oxygen should carry negative charge"
        );
    }

    // 3. Live Menu 200 -> 17 Two-Electron Coulomb & Exchange Integrals
    let int_cmds =
        CommandGenerator::two_electron_orbital_integral_commands(4, 5, None).expect("2e cmds");
    let int_res = engine
        .run_multiwfn(&h2o.to_string_lossy(), &int_cmds, "test_h2o_2e", 30)
        .await
        .expect("Multiwfn 200->17 run");
    let parsed_2e =
        parse_two_electron_integrals(&int_res.stdout, 4, 5, "1/r12").expect("parse 2e output");
    assert!(parsed_2e.coulomb_au > 0.1);
    assert!(parsed_2e.exchange_au > 0.0 && parsed_2e.exchange_au < parsed_2e.coulomb_au);

    // 4. Live Menu 100 -> 2 -> 40 Binary .bmwfn export & reload inspection
    let (bm_cmds, bm_name) = CommandGenerator::export_commands("bmwfn").expect("bmwfn cmds");
    let bm_res = engine
        .run_multiwfn(&h2o.to_string_lossy(), &bm_cmds, "test_bmwfn_export", 30)
        .await
        .expect("bmwfn export");
    let bm_file = PathBuf::from(&bm_res.run_dir).join(&bm_name);
    assert!(bm_file.is_file(), ".bmwfn binary file must be created");
    let bm_insp = engine
        .inspect_molecule(&bm_file.to_string_lossy())
        .await
        .expect("reload and inspect .bmwfn");
    assert_eq!(bm_insp.atoms.len(), 3);
    assert!(!bm_insp.orbitals.is_empty());

    let _ = fs::remove_dir_all(&tmp_work);
}
