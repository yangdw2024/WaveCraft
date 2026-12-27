use std::time::Instant;
use super::proc_guard::is_internal_rundir_file;
use super::converters::looks_like_orca_json;
use crate::commands::CommandGenerator;
use super::*;
use std::fs;
use std::path::Path;
use uuid::Uuid;

    #[test]
    fn test_patch_settings_ini_low_mem_and_progress_parser() {
        let sample = "  isilent= 0 // silent\n  nthreads= 8 // parallel\n  ompstacksize= 400000000 // stack\n  cubegenpath= \"/opt/g16/cubegen\"\n  iESPcode= 2 // Libreta\n";
        let normal = patch_settings_ini_text(sample, 8, false);
        assert!(normal.contains("isilent= 1"));
        assert!(normal.contains("nthreads= 8"));
        assert!(normal.contains("ompstacksize= 100000000"));
        assert!(normal.contains("iESPcode= 2"));
        assert!(normal.contains("cubegenpath= \"/opt/g16/cubegen\""));

        let low_mem = patch_settings_ini_text(sample, 8, true);
        assert!(low_mem.contains("isilent= 1"));
        assert!(low_mem.contains("nthreads= 4"));
        assert!(low_mem.contains("ompstacksize= 64000000"));
        assert!(low_mem.contains("iESPcode= 1"));
        assert!(low_mem.contains("cubegenpath= none"));

        assert_eq!(extract_progress_pct("Progress: [#####-----]   48.5 %"), Some(48.5));
        assert_eq!(extract_progress_pct("Completed 100%"), Some(100.0));
        assert_eq!(extract_progress_pct("Normal text without percent"), None);
    }

    #[test]
    fn test_patch_settings_ini_esprhoiso_and_internal_esp_overrides() {
        let sample = "  isilent= 0 // silent\n  nthreads= 8 // parallel\n  ompstacksize= 400000000 // stack\n  cubegenpath= \"/opt/g16/cubegen\"\n  iESPcode= 2 // Libreta\n  ESPrhoiso= 0 // shell\n  ESPrhonlay= 1 // layers\n";
        let overrides = MultiwfnSettingsOverrides {
            esprhoiso: Some(0.001),
            esprhonlay: Some(1),
            force_internal_esp: true,
            max_threads_override: None,
        };
        let out = patch_settings_ini_text_with_overrides(sample, 8, false, &overrides);
        assert!(out.contains("cubegenpath= none"));
        assert!(out.contains("ESPrhoiso= 0.001"));
        assert!(out.contains("ESPrhonlay= 1"));
        assert!(out.contains("iESPcode= 2"));
        assert!(out.contains("nthreads= 8"));

        // Low-memory retry still keeps the shell override and switches to iESPcode=1.
        let low_mem = patch_settings_ini_text_with_overrides(sample, 8, true, &overrides);
        assert!(low_mem.contains("iESPcode= 1"));
        assert!(low_mem.contains("nthreads= 4"));
        assert!(low_mem.contains("ESPrhoiso= 0.001"));
        assert!(low_mem.contains("ESPrhonlay= 1"));
        assert!(low_mem.contains("cubegenpath= none"));

        // Missing keys are appended so Multiwfn still sees the override.
        let appended = patch_settings_ini_text_with_overrides("  isilent= 0\n", 8, false, &overrides);
        assert!(appended.contains("ESPrhoiso= 0.001"));
        assert!(appended.contains("ESPrhonlay= 1"));
        assert!(appended.contains("cubegenpath= none"));

        // Default overrides must not alter the user's existing settings.ini values.
        let unchanged = patch_settings_ini_text_with_overrides(
            sample,
            8,
            false,
            &MultiwfnSettingsOverrides::default(),
        );
        assert!(unchanged.contains("ESPrhoiso= 0"));
        assert!(unchanged.contains("cubegenpath= \"/opt/g16/cubegen\""));
        assert!(unchanged.contains("iESPcode= 2"));
    }

    #[tokio::test]
    async fn test_real_multiwfn_ch3cl_pipeline() {
        let Ok(example_path_owned) = std::env::var("WAVECRAFT_TEST_FCHK") else {
            return;
        };
        let Ok(mwfn_path) = std::env::var("MULTIWFN_EXE") else {
            return;
        };
        let example_path = example_path_owned.as_str();
        if !Path::new(example_path).exists() || !Path::new(&mwfn_path).exists() {
            return;
        }
        let cfg = WaveCraftConfig {
            multiwfn_path: Some(mwfn_path),
            ..Default::default()
        };
        let engine = MultiwfnEngine::new(cfg);

        let insp = engine
            .inspect_molecule(example_path)
            .await
            .expect("inspect CH3Cl.fchk should succeed");
        assert_eq!(insp.atoms.len(), 5);
        assert_eq!(insp.bonds.len(), 4);
        assert_eq!(insp.orbitals.len(), 40);
        assert!(insp.summary.homo_lumo_gap_ev.is_some());

        let chg_res = engine
            .run_multiwfn(
                example_path,
                &CommandGenerator::charge_commands("ADCH").unwrap(),
                "test_adch",
                60,
            )
            .await
            .expect("ADCH charge calculation should succeed");
        let chg_file = chg_res
            .generated_files
            .iter()
            .find(|f| f.to_lowercase().ends_with(".chg"))
            .expect("ADCH should write .chg file");
        let charges = crate::parser::parse_chg_file(&fs::read_to_string(chg_file).unwrap());
        assert_eq!(charges.len(), 5);

        let orb_comp_res = engine
            .run_multiwfn(
                example_path,
                &CommandGenerator::orbital_composition_commands(13, "Hirshfeld"),
                "test_hirshfeld_orb_comp",
                60,
            )
            .await
            .expect("Hirshfeld orbital composition should succeed");
        let comps = crate::parser::parse_orbital_composition(&orb_comp_res.stdout);
        assert_eq!(comps.len(), 5);

        let aim_res = engine
            .run_multiwfn(
                example_path,
                &CommandGenerator::aim_topology_commands(),
                "test_aim",
                60,
            )
            .await
            .expect("AIM topology should succeed");
        let cps_file = aim_res
            .generated_files
            .iter()
            .find(|f| f.to_lowercase().ends_with("cps.txt"))
            .expect("AIM should produce CPs.txt");
        let cps = crate::parser::parse_critical_points(
            &aim_res.stdout,
            Some(&fs::read_to_string(cps_file).unwrap()),
            None,
        );
        assert!(cps.len() >= 5);

        let nci_res = engine
            .run_multiwfn(
                example_path,
                &CommandGenerator::weak_interaction_commands("NCI", "Coarse", "scatter", None),
                "test_nci_scatter",
                60,
            )
            .await
            .expect("NCI scatter should succeed");
        let nci_file = nci_res
            .generated_files
            .iter()
            .find(|f| f.to_lowercase().ends_with("output.txt"))
            .expect("NCI should produce output.txt");
        let nci_pts = crate::parser::parse_nci_points(&fs::read_to_string(nci_file).unwrap(), 1000);
        assert!(!nci_pts.is_empty());

        for method in ["IGM", "mIGM"] {
            let igm_res = engine
                .run_multiwfn(
                    example_path,
                    &CommandGenerator::weak_interaction_commands_for_wfn(
                        method,
                        "Coarse",
                        "both",
                        Some("1-2"),
                        true,
                    ),
                    &format!("test_{method}_wfn"),
                    60,
                )
                .await
                .unwrap_or_else(|e| panic!("{method} on CH3Cl.fchk should succeed: {e}"));
            let igm_out = igm_res
                .generated_files
                .iter()
                .find(|f| f.to_lowercase().ends_with("output.txt"))
                .unwrap_or_else(|| panic!("{method} should produce output.txt"));
            let igm_pts = crate::parser::parse_nci_points(&fs::read_to_string(igm_out).unwrap(), 1000);
            assert!(
                !igm_pts.is_empty(),
                "{method} scatter_points must not be empty on wavefunction files"
            );
            assert!(
                igm_res.cube_id.is_some(),
                "{method} must produce dg_inter/dg cube"
            );
            assert!(
                igm_res.color_cube_id.is_some(),
                "{method} must produce sl2r color cube"
            );
        }

        let (exp_cmds, exp_name) = CommandGenerator::export_commands("xyz").unwrap();
        let exp_res = engine
            .run_multiwfn(example_path, &exp_cmds, "test_export_xyz", 60)
            .await
            .expect("Export xyz should succeed");
        assert!(Path::new(&exp_res.run_dir).join(exp_name).exists());

        if let Some(ex_dir) = engine.get_config().await.examples_dir {
            let uv_file = Path::new(&ex_dir).join("spectra").join("indigo_TD-B3LYP_water.out");
            if uv_file.exists() {
                let peaks = crate::parser::parse_spectrum_peaks(
                    &fs::read_to_string(&uv_file).unwrap(),
                    "UV-Vis",
                );
                assert!(!peaks.is_empty());
                let curve = crate::parser::build_spectrum_curve(&peaks, "UV-Vis", 20.0, "Gaussian", 200);
                assert_eq!(curve.x_values.len(), 200);
            }

            let ir_file = Path::new(&ex_dir).join("spectra").join("NH3BF3_freq.out");
            if ir_file.exists() {
                let peaks = crate::parser::parse_spectrum_peaks(
                    &fs::read_to_string(&ir_file).unwrap(),
                    "IR",
                );
                assert!(!peaks.is_empty());
                let curve = crate::parser::build_spectrum_curve(&peaks, "IR", 25.0, "Gaussian", 200);
                assert_eq!(curve.x_values.len(), 200);
            }
        }

        let dos_curve = crate::parser::build_dos_curve(&insp.orbitals, 0.6, "Gaussian", 250);
        assert_eq!(dos_curve.points.len(), 250);
        assert!(dos_curve.gap_ev.is_some());

        let examples = engine.get_config().await.list_example_files();
        assert!(
            examples.iter().any(|e| e.name == "NH3BF3_freq.out"),
            "NH3BF3_freq.out should be included in listed examples"
        );
        assert!(
            examples.iter().any(|e| e.name == "indigo_TD-B3LYP_water.out"),
            "indigo_TD-B3LYP_water.out should be included in listed examples"
        );

        // Verify new Line (Menu 3), Fuzzy (Menu 15), CDFT (Menu 22), Multipole (Menu 300-5), and full catalog
        let line_res = engine
            .run_multiwfn(
                example_path,
                &CommandGenerator::line_commands("density", 1, 5).unwrap(),
                "test_line",
                60,
            )
            .await
            .expect("Line profile should succeed");
        let line_file = line_res
            .generated_files
            .iter()
            .find(|f| f.to_lowercase().ends_with("line.txt"))
            .expect("Line should produce *line.txt");
        let line_pts = crate::parser::parse_line_txt(&fs::read_to_string(line_file).unwrap());
        assert!(!line_pts.is_empty());

        let fuzzy_res = engine
            .run_multiwfn(
                example_path,
                &CommandGenerator::fuzzy_commands("li_di"),
                "test_fuzzy",
                60,
            )
            .await
            .expect("Fuzzy LI/DI should succeed");
        let fuzzy = crate::parser::parse_fuzzy_lidi(&fuzzy_res.stdout);
        assert_eq!(fuzzy.li_entries.len(), 5);

        let cdft_res = engine
            .run_multiwfn(
                example_path,
                &CommandGenerator::cdft_commands("ow_fukui"),
                "test_cdft",
                60,
            )
            .await
            .expect("CDFT OW Fukui should succeed");
        assert!(!cdft_res.stdout.is_empty());

        let mp_res = engine
            .run_multiwfn(
                example_path,
                &CommandGenerator::multipole_commands(),
                "test_multipole",
                60,
            )
            .await
            .expect("Multipole should succeed");
        assert!(!mp_res.stdout.is_empty());

        let catalog = crate::menu_catalog::build_full_menu_catalog();
        assert!(catalog.len() >= 25, "Catalog should cover all major Multiwfn menus");

        let cube_res = engine
            .run_multiwfn(
                example_path,
                &CommandGenerator::realspace_cube_commands("density", "Coarse").unwrap(),
                "test_density_cube",
                60,
            )
            .await
            .expect("Density cube generation should succeed");
        let cid = cube_res.cube_id.expect("cube_id must be cached");
        let cube = engine.get_cached_cube(&cid).await.expect("cube in cache");
        let iso = cube.extract_dual_isosurface(0.05);
        assert!(iso.positive.triangle_count > 100);
    }

    #[tokio::test]
    async fn test_inspect_rejects_empty_and_corrupt_files_without_polluting_recent_files() {
        let tmp = std::env::temp_dir().join(format!("wc_inspect_guard_{}", Uuid::new_v4().simple()));
        fs::create_dir_all(&tmp).unwrap();
        let empty_f = tmp.join("empty.fchk");
        let corrupt_f = tmp.join("corrupt.fchk");
        fs::write(&empty_f, b"").unwrap();
        fs::write(&corrupt_f, [0x00u8, 0xFF, 0xFE, 0x01, 0x02, 0xAB, 0xCD]).unwrap();

        let cfg = WaveCraftConfig {
            multiwfn_path: None,
            examples_dir: None,
            work_dir_root: tmp.to_string_lossy().to_string(),
            recent_files: Vec::new(),
            ..WaveCraftConfig::default()
        };
        let engine = MultiwfnEngine::new(cfg);

        assert!(engine.inspect_molecule(empty_f.to_str().unwrap()).await.is_err());
        assert!(engine.inspect_molecule(corrupt_f.to_str().unwrap()).await.is_err());
        assert!(
            engine.get_config().await.recent_files.is_empty(),
            "Invalid files must not be recorded in recent_files"
        );

        // .gbw and .chk should fail with explicit settings.ini hints when Multiwfn/orca_2mkl/formchk is unavailable
        let gbw_f = tmp.join("orca_mol.gbw");
        let chk_f = tmp.join("gauss_mol.chk");
        fs::write(&gbw_f, b"ORCA_GBW_BINARY_PLACEHOLDER").unwrap();
        fs::write(&chk_f, b"GAUSSIAN_CHK_BINARY_PLACEHOLDER").unwrap();
        let gbw_err = engine.inspect_molecule(gbw_f.to_str().unwrap()).await.unwrap_err();
        let chk_err = engine.inspect_molecule(chk_f.to_str().unwrap()).await.unwrap_err();
        assert!(gbw_err.contains("orca_2mklpath="), "Unexpected .gbw error: {gbw_err}");
        assert!(chk_err.contains("formchkpath="), "Unexpected .chk error: {chk_err}");

        let orca_json_f = tmp.join("water_orca.json");
        let plain_json_f = tmp.join("config.json");
        fs::write(
            &orca_json_f,
            r#"{"Molecule":{"CoordinateUnits":"Bohrs","Atoms":[{"ElementLabel":"O"}],"MolecularOrbitals":{"MOs":[]}}}"#,
        )
        .unwrap();
        fs::write(&plain_json_f, r#"{"hello":"world"}"#).unwrap();
        assert!(looks_like_orca_json(&orca_json_f));
        assert!(!looks_like_orca_json(&plain_json_f));

        let b1 = parse_multiwfn_banner(" Multiwfn -- A Multifunctional Wavefunction Analyzer\n Version 3.8, update date: 2026-Jan-7\n");
        assert_eq!(b1.version.as_deref(), Some("3.8"));
        assert_eq!(b1.release_date.as_deref(), Some("2026-Jan-7"));

        let b2 = parse_multiwfn_banner(" Multiwfn -- A Multifunctional Wavefunction Analyzer\n Version 2026.12.11 (release date is the same as version name)\n");
        assert_eq!(b2.version.as_deref(), Some("2026.12.11"));
        assert_eq!(b2.release_date.as_deref(), Some("2026.12.11"));

        let b2 = parse_multiwfn_banner(" Version 3.8(dev), release date: 2024-Oct-15\n");
        assert_eq!(b2.version.as_deref(), Some("3.8(dev)"));
        assert_eq!(b2.release_date.as_deref(), Some("2024-Oct-15"));

        let _ = fs::remove_dir_all(&tmp);
    }

    #[tokio::test]
    async fn test_active_run_guard_cleans_up_on_drop() {
        let engine = MultiwfnEngine::new(WaveCraftConfig::default());
        let (tx, _rx) = tokio::sync::oneshot::channel();
        {
            let mut active = engine.active_runs.write().await;
            active.insert(
                "ghost_task_1".to_string(),
                ActiveTaskSlot {
                    progress: ActiveTaskProgress {
                        task_id: "ghost_task_1".to_string(),
                        name: "test".to_string(),
                        input_file: "mol.fchk".to_string(),
                        started_at: "now".to_string(),
                        elapsed_ms: 0,
                        latest_line: "running".to_string(),
                        progress_pct: None,
                        low_mem_retry: false,
                    },
                    started_instant: Instant::now(),
                    cancel_tx: Some(tx),
                    run_dir: None,
                    owner_job_id: None,
                },
            );
        }
        assert_eq!(engine.list_active_tasks().await.len(), 1);
        {
            // Simulate Axum dropping an in-flight handler future on browser reload/disconnect
            let _guard = ActiveRunGuard::new(Arc::clone(&engine.active_runs), "ghost_task_1".to_string());
        }
        assert_eq!(
            engine.list_active_tasks().await.len(),
            0,
            "ActiveRunGuard Drop must remove cancelled task from active_runs"
        );
        // R2-P0-05: protect staged inputs and control files during OOM retry & artifact scanning
        assert!(is_internal_rundir_file("settings.ini"));
        assert!(is_internal_rundir_file("input_0.fchk"));
        assert!(is_internal_rundir_file("input_int.molden.input"));
        assert!(is_internal_rundir_file("aux_in_1.log"));
        assert!(is_internal_rundir_file("nouseout"));
        assert!(!is_internal_rundir_file("density.cub"));
        assert!(!is_internal_rundir_file("CPprop.txt"));

        // Verify cancel_tasks_for_owner only cancels tasks owned by that batch job_id
        let (tx_fg, mut rx_fg) = tokio::sync::oneshot::channel();
        let (tx_b1, mut rx_b1) = tokio::sync::oneshot::channel();
        {
            let mut active = engine.active_runs.write().await;
            let mk = |id: &str, tx, owner: Option<&str>| ActiveTaskSlot {
                progress: ActiveTaskProgress {
                    task_id: id.to_string(),
                    name: id.to_string(),
                    input_file: "same_mol.fchk".to_string(),
                    started_at: "now".to_string(),
                    elapsed_ms: 0,
                    latest_line: "running".to_string(),
                    progress_pct: None,
                    low_mem_retry: false,
                },
                started_instant: Instant::now(),
                cancel_tx: Some(tx),
                run_dir: None,
                owner_job_id: owner.map(str::to_string),
            };
            active.insert("fg_task".to_string(), mk("fg_task", tx_fg, None));
            active.insert("batch_task".to_string(), mk("batch_task", tx_b1, Some("job_abc")));
        }
        assert_eq!(engine.cancel_tasks_for_owner("job_abc").await, 1);
        assert!(rx_b1.try_recv().is_ok(), "batch task must be cancelled");
        assert!(rx_fg.try_recv().is_err(), "foreground task on same file must NOT be cancelled");
    }
