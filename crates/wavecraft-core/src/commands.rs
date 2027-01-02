use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RealspaceFunctionDef {
    pub id: &'static str,
    pub menu_num: u32,
    pub name: &'static str,
    pub formula: &'static str,
    pub description: &'static str,
    pub signed: bool,
}

pub const REALSPACE_FUNCTIONS: &[RealspaceFunctionDef] = &[
    RealspaceFunctionDef {
        id: "density",
        menu_num: 1,
        name: "电子密度 ρ(r)",
        formula: "ρ(r)",
        description:
            "三维空间电子概率分布，是 AIM 拓扑分析、原子电荷划分及静电势计算的基础物理量。",
        signed: false,
    },
    RealspaceFunctionDef {
        id: "gradient_norm",
        menu_num: 2,
        name: "密度梯度模 |∇ρ(r)|",
        formula: "|∇ρ(r)|",
        description: "电子密度空间变化速率，可用于识别原子壳层结构与成键区域边界。",
        signed: false,
    },
    RealspaceFunctionDef {
        id: "laplacian",
        menu_num: 3,
        name: "密度拉普拉斯 ∇²ρ(r)",
        formula: "∇²ρ(r)",
        description: "负值表示电子局部聚集（共价键、孤对电子），正值表示电子耗竭（闭壳层作用）。",
        signed: true,
    },
    RealspaceFunctionDef {
        id: "elf",
        menu_num: 9,
        name: "电子定域化函数 ELF",
        formula: "ELF(r) ∈ [0, 1]",
        description:
            "Becke-Edgecombe 定域化指标，越接近 1 表示电子定域越强（共价键、孤对电子、壳层）。",
        signed: false,
    },
    RealspaceFunctionDef {
        id: "lol",
        menu_num: 10,
        name: "局部轨道定位函数 LOL",
        formula: "LOL(r) ∈ [0, 1]",
        description: "基于动能密度的轨道定域化指标，在划分原子壳层与共价区域时图像通常更锐利。",
        signed: false,
    },
    RealspaceFunctionDef {
        id: "esp",
        menu_num: 12,
        name: "总静电势 ESP",
        formula: "V_tot(r)",
        description:
            "核电荷正电势与电子云负电势的叠加，直接反映亲核/亲电反应活性位点与非共价识别。",
        signed: true,
    },
    RealspaceFunctionDef {
        id: "rdg",
        menu_num: 13,
        name: "约化密度梯度 RDG",
        formula: "s(r) = |∇ρ| / [2(3π²)^(1/3) ρ^(4/3)]",
        description: "NCI 弱相互作用可视化核心物理量，在氢键/范德华相互作用区域呈现特征低值尖峰。",
        signed: false,
    },
    RealspaceFunctionDef {
        id: "sign_lambda2_rho",
        menu_num: 15,
        name: "sign(λ₂)ρ(r)",
        formula: "sign(λ₂)·ρ(r)",
        description:
            "以密度 Hessian 第二特征值符号区分弱相互作用性质：负值吸引（氢键），正值排斥（位阻）。",
        signed: true,
    },
    RealspaceFunctionDef {
        id: "ked_k",
        menu_num: 6,
        name: "Hamiltonian 动能密度 K(r)",
        formula: "K(r)",
        description:
            "共价成键区域通常具有负的 K(r) 或显著正的 |V|/G 特征，用于 Cremer-Kraka 成键判据。",
        signed: true,
    },
    RealspaceFunctionDef {
        id: "ked_g",
        menu_num: 7,
        name: "Lagrange 动能密度 G(r)",
        formula: "G(r) ≥ 0",
        description: "恒非负的局部动能密度，常与势能密度 V(r) 配合表征化学键的共价性与离子性。",
        signed: false,
    },
    RealspaceFunctionDef {
        id: "alie",
        menu_num: 18,
        name: "平均局部电离能 ALIE",
        formula: "Ī(r)",
        description: "衡量空间各处电离一个电子所需平均能量，极小值点精准对应亲电进攻最活跃位点。",
        signed: false,
    },
    RealspaceFunctionDef {
        id: "iri",
        menu_num: 24,
        name: "相互作用区域指示函数 IRI",
        formula: "IRI(r) = |∇ρ| / ρ^a",
        description:
            "Lu & Chen 提出的新一代实空间指标，可在同一等值面上同时揭示化学键与弱相互作用。",
        signed: false,
    },
    RealspaceFunctionDef {
        id: "spin_density",
        menu_num: 5,
        name: "自旋密度 ρ_α - ρ_β",
        formula: "ρ_s(r)",
        description: "仅适用于开壳层体系（UHF/UKS/ROHF），揭示未成对单电子的空间自旋极化分布。",
        signed: true,
    },
    RealspaceFunctionDef {
        id: "info_entropy",
        menu_num: 11,
        name: "局部信息熵",
        formula: "S_L(r)",
        description: "电子密度分布的信息论测度，用于研究电子离域与芳香性特征。",
        signed: false,
    },
];

pub struct CommandGenerator;

impl CommandGenerator {
    pub fn grid_code(grid_quality: &str) -> &'static str {
        let lower = grid_quality.trim().to_lowercase();
        match lower.as_str() {
            "coarse" | "low" | "1" | "粗糙" => "1",
            "medium" | "2" | "中等" | "中" => "2",
            "fine" | "high" | "3" | "精细" => "3",
            "ultra" | "ultrafine" | "ultra fine" | "4" | "超精细" => "4",
            _ => "1",
        }
    }

    pub fn wfn_inspect_and_xyz() -> Vec<String> {
        vec![
            "6".into(),
            "3".into(),
            "-1".into(),
            "100".into(),
            "2".into(),
            "2".into(),
            "wavecraft_geom.xyz".into(),
            "0".into(),
            "q".into(),
        ]
    }

    pub fn charge_commands(method: &str) -> Result<Vec<String>, String> {
        let cmds: Vec<&str> = match method {
            "Hirshfeld" => vec!["7", "1", "1", "y", "0", "q"],
            "VDD" => vec!["7", "2", "1", "y", "0", "q"],
            "Mulliken" => vec!["7", "5", "1", "y", "0", "0", "q"],
            "Lowdin" => vec!["7", "6", "lowdin_pop.txt", "y", "0", "q"],
            "SCPA" => vec!["7", "7", "y", "0", "q"],
            "Becke" => vec!["7", "10", "0", "y", "0", "q"],
            "ADCH" => vec!["7", "11", "1", "y", "0", "q"],
            "CHELPG" => vec!["7", "12", "1", "y", "0", "0", "q"],
            "MK" => vec!["7", "13", "1", "y", "0", "0", "q"],
            // Multiwfn 2026.12+ built-in Menu 7 -> 14 AIM atomic charge (legacy 3.8 uses Menu 17 basin analysis)
            "AIM" => vec!["7", "14", "1", "y", "0", "q"],
            // Requires `atmrad/` directory in run_dir (staged automatically by MultiwfnEngine)
            "Hirshfeld-I" => vec!["7", "15", "1", "y", "0", "q"],
            "CM5" => vec!["7", "16", "1", "y", "0", "q"],
            "EEM" => vec!["7", "17", "g", "0", "y", "-1", "0", "q"],
            "RESP" => vec!["7", "18", "1", "y", "0", "0", "q"],
            "Gasteiger" => vec!["7", "19", "y", "0", "q"],
            "MBIS" => vec!["7", "20", "1", "y", "0", "q"],
            // Multiwfn 2026.12+ additive Menu 7 entries (no index conflict with 3.8 / 2026-Jan-7)
            "QEq" => vec!["7", "24", "1", "y", "-1", "0", "q"],
            "EQEq" => vec!["7", "24", "3", "y", "-1", "0", "q"],
            "EEQBC" => vec!["7", "25", "0", "y", "-1", "0", "q"],
            "HLY" => vec!["7", "27", "1", "y", "0", "0", "q"],
            "MMFF94" => vec!["7", "28", "0", "y", "-1", "0", "q"],
            "AM1-BCC" => vec!["7", "29", "0", "y", "-1", "0", "q"],
            "ABCG2" => vec!["7", "30", "0", "y", "-1", "0", "q"],
            other => return Err(format!("不支持的电荷计算方法: {other}")),
        };
        Ok(cmds.into_iter().map(String::from).collect())
    }

    /// Returns true if the atomic charge method was introduced in Multiwfn 2026.12+
    /// (Menu 7 -> 24..30). Running these sequences on legacy Multiwfn 3.8 (2026-Jan-7)
    /// must be blocked so Multiwfn cannot misinterpret subsequent menu inputs.
    pub fn charge_requires_2026_12(method: &str) -> bool {
        matches!(
            method,
            "QEq" | "EQEq" | "EEQBC" | "HLY" | "MMFF94" | "AM1-BCC" | "ABCG2"
        )
    }

    /// Returns true when the charge method requires electronic wavefunction basis/density data.
    /// Geometry-driven electronegativity equilibration and force-field charge models (`QEq`, `EQEq`,
    /// `EEQBC`, `MMFF94`, `AM1-BCC`, `ABCG2`, `EEM`, `Gasteiger`) run directly on `.xyz`/`.pdb`/`.cif`/`.mol2`.
    pub fn charge_requires_wavefunction(method: &str) -> bool {
        !matches!(
            method,
            "QEq" | "EQEq" | "EEQBC" | "MMFF94" | "AM1-BCC" | "ABCG2" | "EEM" | "Gasteiger"
        )
    }

    pub fn bond_order_commands(method: &str) -> Result<Vec<String>, String> {
        let lower = method.to_lowercase();
        let cmds: Vec<&str> = if lower.contains("mayer") && lower.contains("occ") {
            return Err("轨道分解 Mayer 键级 (Menu 9->6) 需指定特定原子对序号，请在「全功能菜单」交互终端中运行".to_string());
        } else if lower.contains("mayer") {
            vec!["9", "1", "n", "0", "q"]
        } else if lower.contains("wiberg") {
            vec!["9", "3", "n", "0", "q"]
        } else if lower.contains("mulliken") {
            vec!["9", "4", "n", "0", "q"]
        } else if lower.contains("fuzzy") || lower.contains("模糊") {
            vec!["9", "7", "n", "0", "q"]
        } else if lower.contains("laplacian") || lower.contains("拉普拉斯") {
            vec!["9", "8", "n", "0", "q"]
        } else if lower.contains("ibsi") {
            vec!["9", "10", "1", "0", "0", "0", "q"]
        } else if lower.contains("av1245") {
            return Err("AV1245 (Menu 9->11) 需指定环原子序列，请在「高级量子工具 → 芳香性」或全功能菜单中运行".to_string());
        } else if lower.contains("multicenter") || lower.contains("多中心") {
            return Err("多中心键级 (Menu 9->2 / MCI) 需指定成环原子序列，请在「高级量子工具 → 芳香性 (MCI)」中运行".to_string());
        } else if lower.contains("nao") {
            return Err("NAO 键级 (Menu 9->9) 需提供 NBO .47 / 含 NAO 矩阵文件与原子对，请在全功能菜单中运行".to_string());
        } else {
            return Err(format!("不支持的键级方法: {method}"));
        };
        Ok(cmds.into_iter().map(String::from).collect())
    }

    pub fn realspace_cube_commands(
        func_id: &str,
        grid_quality: &str,
    ) -> Result<Vec<String>, String> {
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
        let grid = Self::grid_code(grid_quality);
        Ok(vec![
            "5".into(),
            menu_num.to_string(),
            grid.into(),
            "2".into(),
            "0".into(),
            "q".into(),
        ])
    }

    /// Generate co-registered electron density + total ESP cubes on the exact same grid
    /// (Multiwfn Menu 5 -> 1 -> grid -> 2 -> 0 -> 5 -> 12 -> 1 -> 2 -> 0 -> q).
    pub fn esp_mapped_surface_commands(grid_quality: &str) -> Vec<String> {
        let grid = Self::grid_code(grid_quality);
        vec![
            "5".into(),
            "1".into(),
            grid.into(),
            "2".into(),
            "0".into(),
            "5".into(),
            "12".into(),
            "1".into(),
            "2".into(),
            "0".into(),
            "q".into(),
        ]
    }

    pub fn orbital_cube_commands(orbital_index: usize, grid_quality: &str) -> Vec<String> {
        let grid = Self::grid_code(grid_quality);
        vec![
            "5".into(),
            "4".into(),
            orbital_index.to_string(),
            grid.into(),
            "2".into(),
            "0".into(),
            "q".into(),
        ]
    }

    pub fn orbital_composition_commands(orbital_index: usize, method: &str) -> Vec<String> {
        match method.to_lowercase().as_str() {
            "hirshfeld" => vec![
                "8".into(),
                "8".into(),
                "1".into(),
                orbital_index.to_string(),
                "0".into(),
                "-10".into(),
                "q".into(),
            ],
            "becke" => vec![
                "8".into(),
                "9".into(),
                orbital_index.to_string(),
                "0".into(),
                "-10".into(),
                "q".into(),
            ],
            "scpa" => vec![
                "8".into(),
                "3".into(),
                orbital_index.to_string(),
                "0".into(),
                "-10".into(),
                "q".into(),
            ],
            "nao" => vec![
                "8".into(),
                "7".into(),
                orbital_index.to_string(),
                "0".into(),
                "-10".into(),
                "q".into(),
            ],
            "stout-politzer" | "sp" => vec![
                "8".into(),
                "2".into(),
                orbital_index.to_string(),
                "0".into(),
                "-10".into(),
                "q".into(),
            ],
            _ => vec![
                "8".into(),
                "1".into(),
                orbital_index.to_string(),
                "0".into(),
                "-10".into(),
                "q".into(),
            ],
        }
    }

    pub fn aim_topology_commands() -> Vec<String> {
        vec![
            "2".into(),
            "2".into(),
            "3".into(),
            "7".into(),
            "0".into(),
            "8".into(),
            "-5".into(),
            "4".into(),
            "0".into(),
            "-4".into(),
            "4".into(),
            "0".into(),
            "-10".into(),
            "q".into(),
        ]
    }

    pub fn path_likely_has_wavefunction(file_path: &str) -> bool {
        let lower = file_path.trim().to_ascii_lowercase();
        if lower.ends_with(".molden.input") {
            return true;
        }
        let ext = std::path::Path::new(&lower)
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("");
        matches!(
            ext,
            "fch"
                | "fchk"
                | "wfn"
                | "wfx"
                | "mwfn"
                | "bmwfn"
                | "mokp"
                | "molden"
                | "gbw"
                | "chk"
                | "47"
                | "gms"
        )
    }

    pub fn weak_interaction_requires_wavefunction(method: &str) -> bool {
        !matches!(
            method.trim().to_uppercase().as_str(),
            "IGM" | "MIGM" | "PROMOL_NCI"
        )
    }

    pub fn validate_weak_fragments(
        fragment_atoms: Option<&str>,
        num_atoms: Option<usize>,
    ) -> Result<(), String> {
        let frags: Vec<&str> = fragment_atoms
            .unwrap_or("")
            .split([';', '|', '\n'])
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .collect();
        if frags.is_empty() {
            return Ok(());
        }

        let max_track = num_atoms.filter(|&n| n > 0 && n <= 200_000);
        let mut covered = max_track.map(|n| vec![false; n + 1]);
        let mut has_all_wildcard = false;

        for (idx, frag) in frags.iter().enumerate() {
            if frag.eq_ignore_ascii_case("c") {
                if idx == 0 {
                    return Err(
                        "互补集 c 不能作为第 1 个片段，请先指定具体原子范围（例如 1-14; c）"
                            .to_string(),
                    );
                }
                if let Some(ref cov) = covered {
                    let remaining = cov[1..].iter().filter(|&&used| !used).count();
                    if remaining == 0 {
                        return Err(format!(
                            "前面的片段已覆盖全部 {} 个原子，互补集 c 为空，无法划分多片段",
                            cov.len() - 1
                        ));
                    }
                }
                continue;
            }
            if frag.eq_ignore_ascii_case("a") {
                if frags.len() > 1 {
                    return Err("多片段模式下不能使用全体原子通配符 a，请填写具体原子序号或范围（例如 1-14; c）".to_string());
                }
                has_all_wildcard = true;
                continue;
            }

            let tokens: Vec<&str> = frag
                .split([',', ' ', '\t'])
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .collect();
            if tokens.is_empty() {
                return Err(format!("片段 {} 为空，请检查分号分隔格式", idx + 1));
            }

            for tok in tokens {
                if let Some((a_str, b_str)) = tok.split_once('-') {
                    let a = a_str.trim().parse::<usize>().map_err(|_| {
                        format!("片段原子范围格式无效: '{tok}'（示例: 1-14 或 1,3,5-8）")
                    })?;
                    let b = b_str.trim().parse::<usize>().map_err(|_| {
                        format!("片段原子范围格式无效: '{tok}'（示例: 1-14 或 1,3,5-8）")
                    })?;
                    if a == 0 || b == 0 {
                        return Err(format!("原子序号必须从 1 开始，不能为 0: '{tok}'"));
                    }
                    if a > b {
                        return Err(format!("原子范围起始序号不能大于结束序号: '{tok}'"));
                    }
                    if let Some(max_n) = num_atoms {
                        if b > max_n {
                            return Err(format!(
                                "片段原子范围 '{tok}' 超出当前分子总原子数 ({max_n})"
                            ));
                        }
                    }
                    if let Some(ref mut cov) = covered {
                        cov[a..=b].fill(true);
                    }
                } else {
                    let a = tok.parse::<usize>().map_err(|_| {
                        format!("片段原子序号格式无效: '{tok}'（示例: 1-14 或 1,3,5-8；末尾可用 c 表示互补集）")
                    })?;
                    if a == 0 {
                        return Err("原子序号必须从 1 开始，不能为 0".to_string());
                    }
                    if let Some(max_n) = num_atoms {
                        if a > max_n {
                            return Err(format!("片段原子序号 {a} 超出当前分子总原子数 ({max_n})"));
                        }
                    }
                    if let Some(ref mut cov) = covered {
                        cov[a] = true;
                    }
                }
            }
        }

        if frags.len() == 1 && !has_all_wildcard {
            if let Some(ref cov) = covered {
                let remaining = cov[1..].iter().filter(|&&used| !used).count();
                if remaining == 0 {
                    return Err(format!(
                        "单片段已包含全部 {} 个原子，自动互补集 c 为空；若分析单分子内作用请留空片段框，双片段请仅填写部分原子（如 1-{}）",
                        cov.len() - 1,
                        (cov.len() - 1) / 2
                    ));
                }
            }
        }

        Ok(())
    }

    pub fn weak_interaction_commands(
        method: &str,
        grid_quality: &str,
        output_mode: &str,
        fragment_atoms: Option<&str>,
    ) -> Vec<String> {
        Self::weak_interaction_commands_for_wfn(
            method,
            grid_quality,
            output_mode,
            fragment_atoms,
            false,
        )
    }

    pub fn weak_interaction_commands_for_wfn(
        method: &str,
        grid_quality: &str,
        output_mode: &str,
        fragment_atoms: Option<&str>,
        has_wavefunction: bool,
    ) -> Vec<String> {
        let upper = method.trim().to_uppercase();
        let submenu = match upper.as_str() {
            "NCI" | "RDG" => "1",
            "PROMOL_NCI" => "2",
            "ANCI" => "3",
            "IRI" => "4",
            "DORI" => "5",
            "VDW" => "6",
            "IGM" => "10",
            "MIGM" => "-10",
            "IGMH" => "11",
            _ => "1",
        };
        let grid = Self::grid_code(grid_quality);
        let mut cmds = vec!["20".to_string(), submenu.to_string()];

        // IGM (10), mIGM (-10), IGMH (11) ask: "How many fragments will be defined?"
        if matches!(submenu, "10" | "-10" | "11") {
            let frags: Vec<String> = fragment_atoms
                .unwrap_or("")
                .split([';', '|', '\n'])
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(String::from)
                .collect();
            if frags.is_empty() {
                // Single fragment (whole system)
                cmds.extend(["1".into(), "a".into()]);
            } else if frags.len() == 1 {
                // Two fragments: user-supplied fragment 1 + complementary set 'c'
                cmds.extend(["2".into(), frags[0].clone(), "c".into()]);
            } else {
                // Arbitrary N >= 2 fragments (supports atom ranges & trailing 'c')
                cmds.push(frags.len().to_string());
                cmds.extend(frags);
            }
        }

        // Multiwfn 3.8 Menu 20 -> 10 (IGM) / -10 (mIGM) asks an extra question
        // when the input file contains wavefunction information:
        // "which kind of sign(lambda2)rho would you like to use? (1: actual electron density)"
        if has_wavefunction && matches!(submenu, "10" | "-10") {
            cmds.push("1".into());
        }

        cmds.push(grid.into());

        match output_mode.to_lowercase().as_str() {
            "cube" => cmds.push("3".into()),
            "both" => {
                cmds.push("2".into());
                cmds.push("3".into());
            }
            _ => cmds.push("2".into()), // scatter -> output.txt
        }

        // Return cleanly from sub-menu -> Menu 20 -> Main menu -> quit (exit code 0 on Multiwfn 3.8)
        cmds.push("0".into());
        cmds.push("0".into());
        cmds.push("q".into());
        cmds
    }

    pub fn mpp_planarity_commands(heavy_only: bool) -> Vec<String> {
        vec![
            "26".into(),
            "3".into(),
            if heavy_only { "h".into() } else { "a".into() },
            "n".into(),
            "0".into(),
            "-10".into(),
            "q".into(),
        ]
    }

    pub fn esp_surface_commands(grid_spacing: f64) -> Vec<String> {
        let spacing = grid_spacing.clamp(0.10, 0.50);
        vec![
            "12".into(),
            "3".into(),
            format!("{spacing:.2}"),
            "0".into(),
            "-1".into(),
            "-1".into(),
            "q".into(),
        ]
    }
}

#[path = "commands_advanced.rs"]
mod commands_advanced;

#[cfg(test)]
#[path = "commands_tests.rs"]
mod tests;
