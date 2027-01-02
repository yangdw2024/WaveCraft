use super::{CommandGenerator, REALSPACE_FUNCTIONS};

impl CommandGenerator {
    /// Multiwfn Menu 18 -> 1: Excited-state Hole-Electron analysis + export `hole.cub` & `electron.cub`.
    pub fn electron_hole_commands(
        excit_log_path: &str,
        state_index: usize,
        grid_quality: &str,
    ) -> Vec<String> {
        let grid_opt = match grid_quality.trim().to_ascii_lowercase().as_str() {
            "high" | "fine" => "3",
            "medium" | "med" => "2",
            _ => "1",
        };
        let state = state_index.max(1);
        vec![
            "18".into(),
            "1".into(),
            excit_log_path.to_string(),
            state.to_string(),
            "1".into(),
            grid_opt.into(),
            "10".into(),
            "1".into(),
            "11".into(),
            "1".into(),
            "0".into(),
            "0".into(),
            "0".into(),
            "q".into(),
        ]
    }

    /// Multiwfn Menu 18 -> 6: Natural Transition Orbitals (NTO) exported as `.fch`.
    pub fn nto_commands(
        excit_log_path: &str,
        state_index: usize,
        out_filename: &str,
    ) -> Vec<String> {
        let state = state_index.max(1);
        vec![
            "18".into(),
            "6".into(),
            excit_log_path.to_string(),
            state.to_string(),
            "2".into(),
            out_filename.to_string(),
            "0".into(),
            "q".into(),
        ]
    }

    /// Multiwfn Menu 18 -> 8: Interfragment Charge Transfer (IFCT) analysis.
    pub fn ifct_commands(
        excit_log_path: &str,
        state_index: usize,
        partition: &str,
        fragments: &[String],
    ) -> Vec<String> {
        let part_opt = if partition.trim().eq_ignore_ascii_case("mulliken") {
            "1"
        } else {
            "2"
        };
        let state = state_index.max(1);
        let mut cmds = vec![
            "18".into(),
            "8".into(),
            part_opt.into(),
            excit_log_path.to_string(),
            state.to_string(),
            fragments.len().to_string(),
        ];
        for f in fragments {
            cmds.push(f.trim().to_string());
        }
        cmds.push("0".into());
        cmds.push("0".into());
        cmds.push("q".into());
        cmds
    }

    pub fn aromaticity_commands(method: &str, ring_atoms: &str) -> Result<Vec<String>, String> {
        let cleaned = ring_atoms.trim();
        if cleaned.is_empty() {
            return Err(
                "请输入环原子序号（按成键顺序，例如苯环输入 1,2,3,4,5,6；Shannon 指数请输入环上 BCP 临界点序号）"
                    .to_string(),
            );
        }
        if !cleaned
            .chars()
            .all(|c| c.is_ascii_digit() || matches!(c, ',' | '-' | ' '))
        {
            return Err(
                "环原子序号格式不合法，仅允许数字、逗号、连字符和空格（例如 1,2,3,4,5,6）"
                    .to_string(),
            );
        }

        let lower = method.to_lowercase();
        let cmds = if lower.contains("homa") {
            vec![
                "25".into(),
                "6".into(),
                "0".into(),
                cleaned.into(),
                "q".into(),
                "-1".into(),
                "0".into(),
                "q".into(),
            ]
        } else if lower.contains("bird") {
            vec![
                "25".into(),
                "6".into(),
                "2".into(),
                cleaned.into(),
                "q".into(),
                "-1".into(),
                "0".into(),
                "q".into(),
            ]
        } else if lower.contains("pdi") {
            // Multiwfn 3.8: Menu 15 -> 5 (PDI in fuzzy atomic space)
            vec![
                "15".into(),
                "5".into(),
                cleaned.into(),
                "q".into(),
                "0".into(),
                "q".into(),
            ]
        } else if lower.contains("flu") {
            // Multiwfn 3.8: Menu 15 -> 6 (FLU in fuzzy atomic space)
            vec![
                "15".into(),
                "6".into(),
                cleaned.into(),
                "q".into(),
                "0".into(),
                "q".into(),
            ]
        } else if lower.contains("shannon") {
            // Multiwfn 3.8: Menu 2 -> 2 -> 3 (search CPs) -> 20 (Shannon aromaticity via ring CP indices)
            vec![
                "2".into(),
                "2".into(),
                "3".into(),
                "20".into(),
                cleaned.into(),
                "q".into(),
                "-10".into(),
                "q".into(),
            ]
        } else {
            // Multiwfn 3.8: Menu 25 -> 1 (Multicenter bond order / MCI)
            vec![
                "25".into(),
                "1".into(),
                cleaned.into(),
                "0".into(),
                "0".into(),
                "q".into(),
            ]
        };
        Ok(cmds)
    }

    pub fn export_commands(format: &str) -> Result<(Vec<String>, String), String> {
        let (fmt_num, ext) = match format.trim().to_lowercase().as_str() {
            "pdb" => ("1", "pdb"),
            "xyz" => ("2", "xyz"),
            "chg" => ("3", "chg"),
            "wfx" => ("4", "wfx"),
            "wfn" => ("5", "wfn"),
            "molden" => ("6", "molden"),
            "fch" | "fchk" => ("7", "fch"),
            "47" => ("8", "47"),
            "mwfn" => ("32", "mwfn"),
            "bmwfn" => ("40", "bmwfn"),
            other => return Err(format!("不支持导出格式: {other}")),
        };
        let filename = format!("wavecraft_export.{ext}");
        let mut cmds = vec!["100".into(), "2".into(), fmt_num.into(), filename.clone()];
        if matches!(ext, "bmwfn" | "mwfn" | "47") {
            // .47 asks whether to write Fock matrix (0=do not write).
            // .mwfn/.bmwfn ask export content (0=wavefunction only, 1=+density, 2=+overlap).
            cmds.push("0".into());
        }
        cmds.push("0".into());
        cmds.push("q".into());
        Ok((cmds, filename))
    }

    pub fn line_commands(func_id: &str, atom1: usize, atom2: usize) -> Result<Vec<String>, String> {
        let menu_num = if let Ok(n) = func_id.parse::<u32>() {
            n
        } else {
            REALSPACE_FUNCTIONS
                .iter()
                .find(|f| {
                    f.id.eq_ignore_ascii_case(func_id) || f.name.eq_ignore_ascii_case(func_id)
                })
                .map(|f| f.menu_num)
                .ok_or_else(|| format!("未知实空间函数: {func_id}"))?
        };
        Ok(vec![
            "3".into(),
            menu_num.to_string(),
            "1".into(),
            format!("{atom1},{atom2}"),
            "2".into(),
            "0".into(),
            "q".into(),
        ])
    }

    pub fn fuzzy_commands(analysis: &str) -> Vec<String> {
        match analysis.to_lowercase().as_str() {
            "multipole" => vec!["15".into(), "2".into(), "0".into(), "q".into()],
            "pdi" => vec!["15".into(), "5".into(), "0".into(), "q".into()],
            "flu" => vec!["15".into(), "6".into(), "0".into(), "q".into()],
            "polar" | "c6" => vec!["15".into(), "13".into(), "0".into(), "q".into()],
            _ => vec!["15".into(), "4".into(), "n".into(), "0".into(), "q".into()], // LI & DI
        }
    }

    pub fn cdft_commands(mode: &str) -> Vec<String> {
        let sub = match mode.to_lowercase().as_str() {
            "superdeloc" => "8",
            _ => "6", // condensed OW Fukui & dual descriptor
        };
        vec!["22".into(), sub.into(), "0".into(), "q".into()]
    }

    pub fn multipole_commands() -> Vec<String> {
        vec!["300".into(), "5".into(), "0".into(), "q".into()]
    }

    /// Generate Multiwfn Menu 15 commands to compute exact fuzzy-atomic-space
    /// dipole/multipole moments for a user-defined atom fragment.
    ///
    /// `partition`: `"becke"` (default, Multiwfn sub-option 1) or `"hirshfeld"` (sub-option 2).
    /// `ref_point_bohr`: optional gauge origin `(x, y, z)` in Bohr (set via Menu 15 -> -10).
    pub fn fragment_multipole_commands(
        atom_expr: &str,
        partition: &str,
        ref_point_bohr: Option<[f64; 3]>,
    ) -> Vec<String> {
        let mut cmds = vec!["15".into()];
        let part_code = match partition.trim().to_ascii_lowercase().as_str() {
            // Option 3 uses built-in radial atomic densities (preferred over 2, which requires atomic .wfn files)
            "hirshfeld" => Some("3"),
            "hirshfeld-i" | "hirshfeldi" => Some("4"),
            "mbis" => Some("5"),
            _ => None, // Becke is Multiwfn Menu 15 default
        };
        if let Some(code) = part_code {
            cmds.push("-1".into());
            cmds.push(code.into());
        }
        if let Some([rx, ry, rz]) = ref_point_bohr {
            cmds.push("-10".into());
            cmds.push(format!("{rx:.6},{ry:.6},{rz:.6}"));
            cmds.push("1".into()); // Unit: 1 = Bohr
        }
        cmds.push("-5".into());
        cmds.push(atom_expr.trim().to_string());
        cmds.push("2".into());
        cmds.push("1".into());
        cmds.push("0".into());
        cmds.push("q".into());
        cmds
    }

    /// Generate Multiwfn `2026.12.21+` Menu 300 -> 12 commands for fragment charge transfer
    /// integral (electronic coupling) via POD2L (single file) or DIPRO (requires frag1/frag2 files).
    pub fn transfer_integral_commands(
        method: &str,
        frag1: &str,
        frag2: &str,
        frag1_file: Option<&str>,
        frag2_file: Option<&str>,
        frontier_span: usize,
    ) -> Result<Vec<String>, String> {
        let f1 = frag1.trim();
        let f2 = frag2.trim();
        if f1.is_empty() || f2.is_empty() {
            return Err("片段 1 与片段 2 原子范围均不能为空".to_string());
        }
        let span = frontier_span.clamp(1, 4);
        let is_dipro = method.trim().eq_ignore_ascii_case("dipro");
        let mut cmds = vec![
            "300".into(),
            "12".into(),
            "2".into(),
            f1.to_string(),
            f2.to_string(),
        ];
        if is_dipro {
            let p1 = frag1_file
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "DIPRO 方法必须提供片段 1 波函数文件路径".to_string())?;
            let p2 = frag2_file
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "DIPRO 方法必须提供片段 2 波函数文件路径".to_string())?;
            cmds.push("2".into());
            cmds.push(p1.to_string());
            cmds.push(p2.to_string());
        } else {
            cmds.push("1".into()); // POD2L (single-file recommended)
        }
        // Print pairwise frontier |J_eff| matrix (H-span .. L+span)
        cmds.push("2".into());
        cmds.push(span.to_string());
        // Clean exit from post-processing -> Menu 300 -> Main menu -> quit
        cmds.push("0".into());
        cmds.push("0".into());
        cmds.push("q".into());
        Ok(cmds)
    }

    /// Generate Multiwfn `2026.12.16+` Menu `6 -> 39` commands to determine orbital & electronic-state
    /// irreducible representations (IRREP) and percentage purity decomposition, exporting `orbsym.txt`.
    pub fn orbital_irrep_commands(
        scope: &str,
        purity_tolerance: &str,
        abelian_only: bool,
    ) -> Result<Vec<String>, String> {
        let mut cmds: Vec<String> = vec!["6".into(), "39".into()];
        if abelian_only {
            cmds.push("6".into());
        }

        let scope_trimmed = scope.trim();
        let scope_lower = scope_trimmed.to_ascii_lowercase();
        cmds.push("3".into());
        match scope_lower.as_str() {
            "valence" | "1" => cmds.push("1".into()),
            "" | "occupied" | "occ" | "2" => cmds.push("2".into()),
            "all" | "3" => cmds.push("3".into()),
            _ => {
                if !scope_trimmed
                    .chars()
                    .all(|c| c.is_ascii_digit() || matches!(c, ',' | '-' | ' '))
                {
                    return Err(format!("自定义轨道范围格式不合法: {scope_trimmed}"));
                }
                cmds.push("4".into());
                cmds.push(scope_trimmed.to_string());
            }
        }

        let tol_trimmed = purity_tolerance.trim();
        let tol_lower = tol_trimmed.to_ascii_lowercase();
        let tol_arg = match tol_lower.as_str() {
            "tight" | "1" | "99" | "99%" => "1".to_string(),
            "" | "normal" | "2" | "90" | "90%" => "2".to_string(),
            "loose" | "3" | "75" | "75%" => "3".to_string(),
            _ => {
                let cleaned = tol_trimmed.trim_end_matches('%').trim();
                let val = cleaned
                    .parse::<f64>()
                    .map_err(|_| format!("不可约表示纯度阈值不合法: {tol_trimmed}"))?;
                if !(50.0..=100.0).contains(&val) {
                    return Err("纯度阈值必须在 50% 至 100% 之间".to_string());
                }
                format!("{val:.1}")
            }
        };

        cmds.push("2".into());
        cmds.push(tol_arg);
        cmds.push("y".into());
        cmds.push("7".into());
        cmds.push("0".into());
        cmds.push("-1".into());
        cmds.push("q".into());
        Ok(cmds)
    }

    /// Generate Multiwfn `2026.12.21+` Menu `200 -> 17 -> 1` commands to evaluate two-electron
    /// Coulomb `(ii|jj)` and exchange `(ij|ij)` integrals between two orbitals.
    pub fn two_electron_orbital_integral_commands(
        orb_i: usize,
        orb_j: usize,
        range_sep_omega: Option<f64>,
    ) -> Result<Vec<String>, String> {
        if orb_i == 0 || orb_j == 0 {
            return Err("分子轨道编号必须从 1 开始".to_string());
        }
        let mut cmds: Vec<String> = vec!["200".into(), "17".into()];
        if let Some(omega) = range_sep_omega {
            if !omega.is_finite() || omega <= 0.0 || omega > 10.0 {
                return Err("范围分离参数 ω 必须在 (0, 10] Bohr⁻¹ 范围内".to_string());
            }
            cmds.push("-1".into());
            cmds.push("2".into());
            cmds.push(format!("{omega:.4}"));
        }
        cmds.push("1".into());
        cmds.push(format!("{orb_i},{orb_j}"));
        cmds.push(String::new());
        cmds.push("0".into());
        cmds.push("0".into());
        cmds.push("q".into());
        Ok(cmds)
    }
}
