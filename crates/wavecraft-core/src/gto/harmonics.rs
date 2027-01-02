use std::f64::consts::PI;

/// `(2n - 1)!!` double factorial for `n = 0..=6` (`(-1)!! = 1`).
#[inline]
pub(crate) fn double_factorial_2n_minus_1(n: u8) -> f64 {
    match n {
        0 | 1 => 1.0,
        2 => 3.0,
        3 => 15.0,
        4 => 105.0,
        5 => 945.0,
        _ => {
            let mut acc = 1.0f64;
            let mut k = 2u32 * (n as u32) - 1;
            while k > 1 {
                acc *= k as f64;
                k -= 2;
            }
            acc
        }
    }
}

/// Normalization constant `N(alpha, lx, ly, lz)` of a Cartesian Gaussian primitive
/// `x^lx * y^ly * z^lz * exp(-alpha * r^2)` in atomic units (Bohr).
#[inline]
pub(crate) fn norm_cartesian_gto(alpha: f64, lx: u8, ly: u8, lz: u8) -> f64 {
    if alpha <= 0.0 || !alpha.is_finite() {
        return 0.0;
    }
    let l_tot = (lx + ly + lz) as i32;
    let base = (2.0 * alpha / PI).powf(0.75);
    let radial = (4.0 * alpha).powf(0.5 * (l_tot as f64));
    let denom = (double_factorial_2n_minus_1(lx)
        * double_factorial_2n_minus_1(ly)
        * double_factorial_2n_minus_1(lz))
    .sqrt();
    base * radial / denom
}

/// Axial normalization `N(alpha, L, 0, 0)` used when expanding unit-normalized real solid
/// spherical harmonics `P_{L,m}(x, y, z)` (`\int_{S^2} |P_{L,m}|^2 d\Omega = 4\pi / (2L + 1)`).
#[inline]
pub(crate) fn norm_axial_gto(alpha: f64, l: u8) -> f64 {
    norm_cartesian_gto(alpha, l, 0, 0)
}

/// Self-overlap `S = \sum_{a,b} d_a d_b (2 sqrt(alpha_a alpha_b) / (alpha_a + alpha_b))^(L + 3/2)`
/// of a contracted shell whose primitives carry `N(alpha_a, lx, ly, lz)`.
pub(crate) fn shell_contraction_self_overlap(exps: &[f64], coeffs: &[f64], l: u8) -> f64 {
    let power = (l as f64) + 1.5;
    let mut s = 0.0f64;
    for (i, (&ai, &ci)) in exps.iter().zip(coeffs.iter()).enumerate() {
        if ai <= 0.0 {
            continue;
        }
        s += ci * ci;
        for (&aj, &cj) in exps.iter().zip(coeffs.iter()).skip(i + 1) {
            if aj <= 0.0 {
                continue;
            }
            let ratio = (2.0 * (ai * aj).sqrt()) / (ai + aj);
            s += 2.0 * ci * cj * ratio.powf(power);
        }
    }
    s
}

/// Renormalize contraction weights `{d_a}` in place so `<Phi | Phi> = 1`.
pub(crate) fn renormalize_shell_contractions(exps: &[f64], coeffs: &mut [f64], l: u8) {
    let s = shell_contraction_self_overlap(exps, coeffs, l);
    if s > 1e-24 && s.is_finite() {
        let inv = 1.0 / s.sqrt();
        for c in coeffs.iter_mut() {
            *c *= inv;
        }
    }
}

/// One monomial term `(lx, ly, lz, weight, use_axial_norm)` in the expansion of a basis function.
#[derive(Debug, Clone, Copy)]
pub(crate) struct HarmonicTerm {
    pub lx: u8,
    pub ly: u8,
    pub lz: u8,
    pub weight: f64,
    pub use_axial_norm: bool,
}

/// Number of basis functions in a Gaussian / Molden shell code:
/// `0=S(1), 1=P(3), -1=SP(4), 2=6D(6), -2=5D(5), 3=10F(10), -3=7F(7), 4=15G(15), -4=9G(9)`.
pub(crate) fn shell_basis_count(shell_type: i32) -> Result<usize, String> {
    match shell_type {
        0 => Ok(1),
        1 => Ok(3),
        -1 => Ok(4),
        2 => Ok(6),
        -2 => Ok(5),
        3 => Ok(10),
        -3 => Ok(7),
        4 => Ok(15),
        -4 => Ok(9),
        other => Err(format!(
            "暂不支持角动量壳层类型编码 {other}（支持 S/P/SP/D/F/G）"
        )),
    }
}

/// Expand the `func_idx`-th basis function of a shell into Cartesian polynomial terms
/// following Schlegel & Frisch (Int. J. Quantum Chem. 1995, 54, 83-87), Gaussian `.fchk`,
/// and Molden (`[5D]`/`[7F]`/`[9G]` + ORCA `orca_2mkl` `m >= 3` phase rule).
pub(crate) fn expand_shell_function(
    shell_type: i32,
    func_idx: usize,
    is_orca_molden: bool,
) -> Vec<HarmonicTerm> {
    let cart = |lx: u8, ly: u8, lz: u8| HarmonicTerm {
        lx,
        ly,
        lz,
        weight: 1.0,
        use_axial_norm: false,
    };
    let sph = |lx: u8, ly: u8, lz: u8, weight: f64| HarmonicTerm {
        lx,
        ly,
        lz,
        weight,
        use_axial_norm: true,
    };

    match shell_type {
        0 => vec![cart(0, 0, 0)],
        1 => match func_idx {
            0 => vec![cart(1, 0, 0)],
            1 => vec![cart(0, 1, 0)],
            _ => vec![cart(0, 0, 1)],
        },
        -1 => match func_idx {
            0 => vec![cart(0, 0, 0)],
            1 => vec![cart(1, 0, 0)],
            2 => vec![cart(0, 1, 0)],
            _ => vec![cart(0, 0, 1)],
        },
        // Cartesian 6D (same order in Gaussian .fchk and Molden: XX, YY, ZZ, XY, XZ, YZ)
        2 => match func_idx {
            0 => vec![cart(2, 0, 0)],
            1 => vec![cart(0, 2, 0)],
            2 => vec![cart(0, 0, 2)],
            3 => vec![cart(1, 1, 0)],
            4 => vec![cart(1, 0, 1)],
            _ => vec![cart(0, 1, 1)],
        },
        // Pure Spherical 5D (Gaussian .fchk & Molden: D0, D+1, D-1, D+2, D-2)
        -2 => {
            let s3 = 3.0_f64.sqrt();
            match func_idx {
                0 => vec![sph(0, 0, 2, 1.0), sph(2, 0, 0, -0.5), sph(0, 2, 0, -0.5)],
                1 => vec![sph(1, 0, 1, s3)],
                2 => vec![sph(0, 1, 1, s3)],
                3 => vec![sph(2, 0, 0, 0.5 * s3), sph(0, 2, 0, -0.5 * s3)],
                _ => vec![sph(1, 1, 0, s3)],
            }
        }
        // Cartesian 10F (Gaussian .fchk & Molden: XXX, YYY, ZZZ, XYY, XXY, XXZ, XZZ, YZZ, YYZ, XYZ)
        3 => match func_idx {
            0 => vec![cart(3, 0, 0)],
            1 => vec![cart(0, 3, 0)],
            2 => vec![cart(0, 0, 3)],
            3 => vec![cart(1, 2, 0)],
            4 => vec![cart(2, 1, 0)],
            5 => vec![cart(2, 0, 1)],
            6 => vec![cart(1, 0, 2)],
            7 => vec![cart(0, 1, 2)],
            8 => vec![cart(0, 2, 1)],
            _ => vec![cart(1, 1, 1)],
        },
        // Pure Spherical 7F (F0, F+1, F-1, F+2, F-2, F+3, F-3)
        -3 => {
            let c1 = (3.0_f64 / 8.0).sqrt();
            let c2 = 15.0_f64.sqrt();
            let sign3 = if is_orca_molden { -1.0 } else { 1.0 };
            let c3 = sign3 * (5.0_f64 / 8.0).sqrt();
            match func_idx {
                0 => vec![sph(0, 0, 3, 1.0), sph(2, 0, 1, -1.5), sph(0, 2, 1, -1.5)],
                1 => vec![sph(1, 0, 2, 4.0 * c1), sph(3, 0, 0, -c1), sph(1, 2, 0, -c1)],
                2 => vec![sph(0, 1, 2, 4.0 * c1), sph(2, 1, 0, -c1), sph(0, 3, 0, -c1)],
                3 => vec![sph(2, 0, 1, 0.5 * c2), sph(0, 2, 1, -0.5 * c2)],
                4 => vec![sph(1, 1, 1, c2)],
                5 => vec![sph(3, 0, 0, c3), sph(1, 2, 0, -3.0 * c3)],
                _ => vec![sph(2, 1, 0, 3.0 * c3), sph(0, 3, 0, -c3)],
            }
        }
        // Cartesian 15G (Gaussian .fchk & Molden order: ZZZZ..XXXX varies; Molden: XXXX, YYYY, ZZZZ, XXXY, XXXZ, YYYX, YYYZ, ZZZX, ZZZY, XXYY, XXZZ, YYZZ, XXYZ, YYXZ, ZZXY)
        4 => {
            const G_CART: [[u8; 3]; 15] = [
                [0, 0, 4],
                [0, 1, 3],
                [0, 2, 2],
                [0, 3, 1],
                [0, 4, 0],
                [1, 0, 3],
                [1, 1, 2],
                [1, 2, 1],
                [1, 3, 0],
                [2, 0, 2],
                [2, 1, 1],
                [2, 2, 0],
                [3, 0, 1],
                [3, 1, 0],
                [4, 0, 0],
            ];
            let [lx, ly, lz] = G_CART[func_idx.min(14)];
            vec![cart(lx, ly, lz)]
        }
        // Pure Spherical 9G (G0, G+1, G-1, G+2, G-2, G+3, G-3, G+4, G-4)
        -4 => {
            let c1 = (5.0_f64 / 8.0).sqrt();
            let s5 = 5.0_f64.sqrt();
            let sign34 = if is_orca_molden { -1.0 } else { 1.0 };
            let c3 = sign34 * (35.0_f64 / 8.0).sqrt();
            let s35 = sign34 * 35.0_f64.sqrt();
            match func_idx {
                0 => vec![
                    sph(0, 0, 4, 1.0),
                    sph(4, 0, 0, 0.375),
                    sph(0, 4, 0, 0.375),
                    sph(2, 0, 2, -3.0),
                    sph(0, 2, 2, -3.0),
                    sph(2, 2, 0, 0.75),
                ],
                1 => vec![
                    sph(1, 0, 3, 4.0 * c1),
                    sph(3, 0, 1, -3.0 * c1),
                    sph(1, 2, 1, -3.0 * c1),
                ],
                2 => vec![
                    sph(0, 1, 3, 4.0 * c1),
                    sph(2, 1, 1, -3.0 * c1),
                    sph(0, 3, 1, -3.0 * c1),
                ],
                3 => vec![
                    sph(2, 0, 2, 1.5 * s5),
                    sph(0, 2, 2, -1.5 * s5),
                    sph(4, 0, 0, -0.25 * s5),
                    sph(0, 4, 0, 0.25 * s5),
                ],
                4 => vec![
                    sph(1, 1, 2, 3.0 * s5),
                    sph(3, 1, 0, -0.5 * s5),
                    sph(1, 3, 0, -0.5 * s5),
                ],
                5 => vec![sph(3, 0, 1, c3), sph(1, 2, 1, -3.0 * c3)],
                6 => vec![sph(2, 1, 1, 3.0 * c3), sph(0, 3, 1, -c3)],
                7 => vec![
                    sph(4, 0, 0, 0.125 * s35),
                    sph(2, 2, 0, -0.75 * s35),
                    sph(0, 4, 0, 0.125 * s35),
                ],
                _ => vec![sph(3, 1, 0, 0.5 * s35), sph(1, 3, 0, -0.5 * s35)],
            }
        }
        _ => Vec::new(),
    }
}

/// AIMPAC `.wfn` / `.wfx` primitive `TYPE ASSIGNMENTS` (`1..=35`) -> `(lx, ly, lz)`.
pub(crate) fn wfn_primitive_type_lxyz(type_id: usize) -> Result<[u8; 3], String> {
    const TABLE: [[u8; 3]; 35] = [
        [0, 0, 0], // 1: S
        [1, 0, 0], // 2: X
        [0, 1, 0], // 3: Y
        [0, 0, 1], // 4: Z
        [2, 0, 0], // 5: XX
        [0, 2, 0], // 6: YY
        [0, 0, 2], // 7: ZZ
        [1, 1, 0], // 8: XY
        [1, 0, 1], // 9: XZ
        [0, 1, 1], // 10: YZ
        [3, 0, 0], // 11: XXX
        [0, 3, 0], // 12: YYY
        [0, 0, 3], // 13: ZZZ
        [2, 1, 0], // 14: XXY
        [2, 0, 1], // 15: XXZ
        [0, 2, 1], // 16: YYZ
        [1, 2, 0], // 17: XYY
        [1, 0, 2], // 18: XZZ
        [0, 1, 2], // 19: YZZ
        [1, 1, 1], // 20: XYZ
        [4, 0, 0], // 21: XXXX
        [0, 4, 0], // 22: YYYY
        [0, 0, 4], // 23: ZZZZ
        [3, 1, 0], // 24: XXXY
        [3, 0, 1], // 25: XXXZ
        [1, 3, 0], // 26: XYYY
        [0, 3, 1], // 27: YYYZ
        [1, 0, 3], // 28: XZZZ
        [0, 1, 3], // 29: YZZZ
        [2, 2, 0], // 30: XXYY
        [2, 0, 2], // 31: XXZZ
        [0, 2, 2], // 32: YYZZ
        [2, 1, 1], // 33: XXYZ
        [1, 2, 1], // 34: XYYZ
        [1, 1, 2], // 35: XYZZ
    ];
    if (1..=TABLE.len()).contains(&type_id) {
        Ok(TABLE[type_id - 1])
    } else {
        Err(format!(
            "不支持的 WFN/WFX 原函数类型编号 {type_id}（支持 1..=35）"
        ))
    }
}
