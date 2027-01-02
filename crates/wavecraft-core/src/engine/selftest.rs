use super::types::*;
use super::MultiwfnEngine;
use crate::commands::CommandGenerator;
use std::fs;
use std::path::Path;
use std::time::Instant;

impl MultiwfnEngine {
    /// Built-in Multiwfn Contract Self-Test (Contract Smoke):
    /// Verifies that the installed Multiwfn binary still matches WaveCraft's menu sequences & parsers
    /// across 8 core scientific modules in ~10-20s.
    pub async fn run_contract_self_test(&self, custom_sample: Option<&str>) -> SelfTestReport {
        use crate::parser::{
            build_dos_curve, parse_aromaticity, parse_bond_orders, parse_charges,
            parse_critical_points, parse_mpp_planarity, parse_nci_points_packed,
        };

        let t_total = Instant::now();
        let version_info = self.probe_multiwfn_version().await;
        let cfg = self.config.read().await.clone();

        // Pick built-in benzene.fch or CH3Cl.fchk unless custom sample provided
        let sample_path = if let Some(s) = custom_sample.filter(|x| Path::new(x).is_file()) {
            s.to_string()
        } else if let Some(ref ex) = cfg.examples_dir {
            let ex_p = Path::new(ex);
            let candidates = [ex_p.join("benzene.fch"), ex_p.join("CH3Cl.fchk")];
            candidates
                .into_iter()
                .find(|p| p.is_file())
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or_default()
        } else {
            String::new()
        };

        let mut checks: Vec<SelfTestCheck> = Vec::new();
        if sample_path.is_empty() {
            checks.push(SelfTestCheck {
                id: "sample_discovery".to_string(),
                name: "内置示例波函数探测".to_string(),
                passed: false,
                duration_ms: 0,
                detail: "未找到 benzene.fch 或 CH3Cl.fchk，请在设置中配置 Multiwfn examples 目录或指定测试文件".to_string(),
            });
            return SelfTestReport {
                ok: false,
                multiwfn_version: version_info,
                sample_file: sample_path,
                passed: 0,
                total: 1,
                duration_ms: t_total.elapsed().as_millis() as u64,
                checks,
            };
        }

        // 1. Inspect wavefunction
        let t0 = Instant::now();
        let mut insp_orbitals = Vec::new();
        match self.inspect_molecule(&sample_path).await {
            Ok(insp) => {
                let ok = !insp.atoms.is_empty() && !insp.orbitals.is_empty();
                let atom_count = insp.atoms.len();
                let orb_count = insp.orbitals.len();
                insp_orbitals = insp.orbitals;
                checks.push(SelfTestCheck {
                    id: "inspect".to_string(),
                    name: "波函数加载与前线轨道解析".to_string(),
                    passed: ok,
                    duration_ms: t0.elapsed().as_millis() as u64,
                    detail: format!("atoms={atom_count} orbitals={orb_count}"),
                });
            }
            Err(e) => checks.push(SelfTestCheck {
                id: "inspect".to_string(),
                name: "波函数加载与前线轨道解析".to_string(),
                passed: false,
                duration_ms: t0.elapsed().as_millis() as u64,
                detail: e,
            }),
        }

        // 2. Menu 7: Hirshfeld charges
        let t0 = Instant::now();
        if let Ok(cmds) = CommandGenerator::charge_commands("Hirshfeld") {
            match self
                .run_multiwfn(&sample_path, &cmds, "自检: Hirshfeld 电荷", 60)
                .await
            {
                Ok(res) => {
                    let chg = parse_charges(&res.stdout);
                    checks.push(SelfTestCheck {
                        id: "charges_hirshfeld".to_string(),
                        name: "Menu 7 · Hirshfeld 原子电荷".to_string(),
                        passed: !chg.is_empty(),
                        duration_ms: t0.elapsed().as_millis() as u64,
                        detail: format!("parsed_atoms={}", chg.len()),
                    });
                }
                Err(e) => checks.push(SelfTestCheck {
                    id: "charges_hirshfeld".to_string(),
                    name: "Menu 7 · Hirshfeld 原子电荷".to_string(),
                    passed: false,
                    duration_ms: t0.elapsed().as_millis() as u64,
                    detail: e,
                }),
            }
        }

        // 3. Menu 9: Mayer bond orders
        let t0 = Instant::now();
        if let Ok(cmds) = CommandGenerator::bond_order_commands("Mayer") {
            match self
                .run_multiwfn(&sample_path, &cmds, "自检: Mayer 键级", 60)
                .await
            {
                Ok(res) => {
                    let bos = parse_bond_orders(&res.stdout);
                    checks.push(SelfTestCheck {
                        id: "bonds_mayer".to_string(),
                        name: "Menu 9 · Mayer 键级".to_string(),
                        passed: !bos.is_empty(),
                        duration_ms: t0.elapsed().as_millis() as u64,
                        detail: format!("parsed_bonds={}", bos.len()),
                    });
                }
                Err(e) => checks.push(SelfTestCheck {
                    id: "bonds_mayer".to_string(),
                    name: "Menu 9 · Mayer 键级".to_string(),
                    passed: false,
                    duration_ms: t0.elapsed().as_millis() as u64,
                    detail: e,
                }),
            }
        }

        // 4. Menu 5: Orbital Cube + Marching Cubes
        let t0 = Instant::now();
        let orb_cmds = CommandGenerator::orbital_cube_commands(1, "Coarse");
        match self
            .run_multiwfn(&sample_path, &orb_cmds, "自检: MO Cube", 60)
            .await
        {
            Ok(res) => {
                let mut tris = 0usize;
                if let Some(ref cid) = res.cube_id {
                    if let Some(cube) = self.get_cached_cube(cid).await {
                        let iso = cube.extract_dual_isosurface(0.05);
                        tris = iso.positive.triangle_count
                            + iso.negative.as_ref().map(|m| m.triangle_count).unwrap_or(0);
                    }
                }
                checks.push(SelfTestCheck {
                    id: "cube_mo".to_string(),
                    name: "Menu 5 · MO Cube 导出与 Marching Cubes".to_string(),
                    passed: res.cube_id.is_some() && tris > 0,
                    duration_ms: t0.elapsed().as_millis() as u64,
                    detail: format!("cube_id={:?} triangles={tris}", res.cube_id),
                });
            }
            Err(e) => checks.push(SelfTestCheck {
                id: "cube_mo".to_string(),
                name: "Menu 5 · MO Cube 导出与 Marching Cubes".to_string(),
                passed: false,
                duration_ms: t0.elapsed().as_millis() as u64,
                detail: e,
            }),
        }

        // 5. Menu 2: QTAIM topology CPprop.txt
        let t0 = Instant::now();
        let aim_cmds = CommandGenerator::aim_topology_commands();
        match self
            .run_multiwfn(&sample_path, &aim_cmds, "自检: QTAIM 临界点", 60)
            .await
        {
            Ok(res) => {
                let mut cps_opt = None;
                let mut cpprop_opt = None;
                for gf in &res.generated_files {
                    let lower = gf.to_ascii_lowercase();
                    if lower.ends_with("cps.txt") {
                        cps_opt = fs::read_to_string(gf).ok();
                    } else if lower.ends_with("cpprop.txt") {
                        cpprop_opt = fs::read_to_string(gf).ok();
                    }
                }
                let cps =
                    parse_critical_points(&res.stdout, cps_opt.as_deref(), cpprop_opt.as_deref());
                let has_rho = cps.iter().any(|c| c.rho.is_some());
                checks.push(SelfTestCheck {
                    id: "qtaim_aim".to_string(),
                    name: "Menu 2 · QTAIM 临界点与 CPprop.txt".to_string(),
                    passed: !cps.is_empty() && has_rho,
                    duration_ms: t0.elapsed().as_millis() as u64,
                    detail: format!("critical_points={} has_rho={has_rho}", cps.len()),
                });
            }
            Err(e) => checks.push(SelfTestCheck {
                id: "qtaim_aim".to_string(),
                name: "Menu 2 · QTAIM 临界点与 CPprop.txt".to_string(),
                passed: false,
                duration_ms: t0.elapsed().as_millis() as u64,
                detail: e,
            }),
        }

        // 6. Menu 200/21: MPP Planarity
        let t0 = Instant::now();
        let mpp_cmds = CommandGenerator::mpp_planarity_commands(true);
        match self
            .run_multiwfn(&sample_path, &mpp_cmds, "自检: MPP 平面性", 60)
            .await
        {
            Ok(res) => {
                let mpp = parse_mpp_planarity(&res.stdout);
                checks.push(SelfTestCheck {
                    id: "planarity_mpp".to_string(),
                    name: "Menu 200/21 · MPP/SDP 平面性".to_string(),
                    passed: mpp.mpp_angstrom.is_some(),
                    duration_ms: t0.elapsed().as_millis() as u64,
                    detail: format!("mpp={:?} sdp={:?}", mpp.mpp_angstrom, mpp.sdp_angstrom),
                });
            }
            Err(e) => checks.push(SelfTestCheck {
                id: "planarity_mpp".to_string(),
                name: "Menu 200/21 · MPP/SDP 平面性".to_string(),
                passed: false,
                duration_ms: t0.elapsed().as_millis() as u64,
                detail: e,
            }),
        }

        // 7. TDOS curve built from inspected orbitals
        let t0 = Instant::now();
        let dos = build_dos_curve(&insp_orbitals, 0.6, "Gaussian", 200);
        checks.push(SelfTestCheck {
            id: "tdos".to_string(),
            name: "TDOS 态密度曲线构建".to_string(),
            passed: !dos.points.is_empty(),
            duration_ms: t0.elapsed().as_millis() as u64,
            detail: format!("points={} gap_ev={:?}", dos.points.len(), dos.gap_ev),
        });

        // 8. Menu 20 (Prompt-Aware Interactive): NCI / RDG scatter
        let t0 = Instant::now();
        let nci_steps = vec![
            PromptStep {
                expect_any: vec!["main function menu".into(), "please select".into()],
                send: "20".into(),
                optional: false,
                timeout_secs: 15,
            },
            PromptStep {
                expect_any: vec!["visual study of weak interaction".into(), "nci".into()],
                send: "1".into(),
                optional: false,
                timeout_secs: 15,
            },
            PromptStep {
                expect_any: vec!["grid".into(), "spacing".into(), "quality".into()],
                send: "1".into(),
                optional: false,
                timeout_secs: 15,
            },
            PromptStep {
                expect_any: vec!["output".into(), "scatter".into(), "0 return".into()],
                send: "2".into(),
                optional: false,
                timeout_secs: 45,
            },
            PromptStep {
                expect_any: vec!["0 return".into(), "output".into()],
                send: "0".into(),
                optional: true,
                timeout_secs: 15,
            },
        ];
        match self
            .run_multiwfn_interactive(&sample_path, &nci_steps, "自检: Menu 20 交互式 NCI", 90)
            .await
        {
            Ok(res) => {
                let out_txt = Path::new(&res.run_dir).join("output.txt");
                let packed_cnt = if out_txt.is_file() {
                    fs::read_to_string(&out_txt)
                        .map(|t| parse_nci_points_packed(&t, 1000, 10000).packed_xy.len() / 2)
                        .unwrap_or(0)
                } else {
                    0
                };
                checks.push(SelfTestCheck {
                    id: "weak_nci_interactive".to_string(),
                    name: "Menu 20 · Prompt-Aware 交互式 NCI/RDG".to_string(),
                    passed: packed_cnt > 100,
                    duration_ms: t0.elapsed().as_millis() as u64,
                    detail: format!("packed_points={packed_cnt}"),
                });
            }
            Err(e) => checks.push(SelfTestCheck {
                id: "weak_nci_interactive".to_string(),
                name: "Menu 20 · Prompt-Aware 交互式 NCI/RDG".to_string(),
                passed: false,
                duration_ms: t0.elapsed().as_millis() as u64,
                detail: e,
            }),
        }

        // Optional 9. Aromaticity HOMA (if benzene.fch)
        if sample_path.to_ascii_lowercase().contains("benzene") {
            let t0 = Instant::now();
            if let Ok(cmds) = CommandGenerator::aromaticity_commands("HOMA", "1,2,3,4,5,6") {
                match self
                    .run_multiwfn(&sample_path, &cmds, "自检: 苯环 HOMA", 60)
                    .await
                {
                    Ok(res) => {
                        let arom = parse_aromaticity(&res.stdout);
                        let ok = arom.homa.is_some_and(|v| (v - 0.987).abs() < 0.05);
                        checks.push(SelfTestCheck {
                            id: "aromaticity_homa".to_string(),
                            name: "Menu 25 · 芳香性 HOMA (苯环)".to_string(),
                            passed: ok,
                            duration_ms: t0.elapsed().as_millis() as u64,
                            detail: format!("homa={:?}", arom.homa),
                        });
                    }
                    Err(e) => checks.push(SelfTestCheck {
                        id: "aromaticity_homa".to_string(),
                        name: "Menu 25 · 芳香性 HOMA (苯环)".to_string(),
                        passed: false,
                        duration_ms: t0.elapsed().as_millis() as u64,
                        detail: e,
                    }),
                }
            }
        }

        let passed = checks.iter().filter(|c| c.passed).count();
        let total = checks.len();
        SelfTestReport {
            ok: passed == total && total > 0,
            multiwfn_version: version_info,
            sample_file: sample_path,
            passed,
            total,
            duration_ms: t_total.elapsed().as_millis() as u64,
            checks,
        }
    }
}
