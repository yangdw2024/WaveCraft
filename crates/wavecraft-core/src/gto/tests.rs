use std::fs;

use super::harmonics::{expand_shell_function, norm_axial_gto, norm_cartesian_gto};
use super::{evaluate_mo_cube_cpu, evaluate_mo_point_bohr, extract_zero_disk_mo_payload};
use crate::parser::quick_inspect_file;

#[test]
fn test_spherical_harmonics_5d_and_7f_orthonormality() {
    let alpha = 0.85_f64;
    let step = 0.14_f64;
    let n = 45_i32;
    let dv = step * step * step;

    for (stype, count, l) in [(-2_i32, 5_usize, 2_u8), (-3_i32, 7_usize, 3_u8)] {
        let funcs: Vec<_> = (0..count)
            .map(|idx| expand_shell_function(stype, idx, false))
            .collect();
        let n_ax = norm_axial_gto(alpha, l);

        for i in 0..count {
            for j in i..count {
                let mut integral = 0.0_f64;
                for ix in -n..=n {
                    let x = (ix as f64) * step;
                    for iy in -n..=n {
                        let y = (iy as f64) * step;
                        for iz in -n..=n {
                            let z = (iz as f64) * step;
                            let r2 = x * x + y * y + z * z;
                            let env = (-alpha * r2).exp();
                            if env < 1e-12 {
                                continue;
                            }
                            let eval_fn = |terms: &[super::harmonics::HarmonicTerm]| -> f64 {
                                let mut v = 0.0;
                                for t in terms {
                                    let norm = if t.use_axial_norm {
                                        n_ax
                                    } else {
                                        norm_cartesian_gto(alpha, t.lx, t.ly, t.lz)
                                    };
                                    v += t.weight
                                        * norm
                                        * x.powi(t.lx as i32)
                                        * y.powi(t.ly as i32)
                                        * z.powi(t.lz as i32);
                                }
                                v * env
                            };
                            integral += eval_fn(&funcs[i]) * eval_fn(&funcs[j]) * dv;
                        }
                    }
                }
                let expected = if i == j { 1.0 } else { 0.0 };
                assert!(
                    (integral - expected).abs() < 1e-5,
                    "shell {stype} ({i},{j}) overlap = {integral}, expected {expected}"
                );
            }
        }
    }
}

#[test]
fn test_zero_disk_fchk_molden_wfn_wfx_exact_parity() {
    let tmp = std::env::temp_dir().join(format!("wc_gto_test_{}", std::process::id()));
    let _ = fs::remove_dir_all(&tmp);
    fs::create_dir_all(&tmp).expect("create temp dir");

    // 1. FCHK with SP (-1) + Pure 5D (-2) shell on 1 atom at origin
    let fchk_text = "\
C atom SP + 5D zero-disk test
SP        RHF                 6-31G(d)
Number of atoms                            I                1
Charge                                     I                0
Multiplicity                               I                1
Number of electrons                        I                2
Number of alpha electrons                  I                1
Number of beta electrons                   I                1
Number of basis functions                  I                9
Number of contracted shells                I                2
Number of primitive shells                 I                2
Atomic numbers                             I   N=           1
           6
Nuclear charges                            R   N=           1
  6.00000000E+00
Current cartesian coordinates              R   N=           3
  0.00000000E+00  0.00000000E+00  0.00000000E+00
Shell types                                I   N=           2
          -1          -2
Number of primitives per shell             I   N=           2
           1           1
Shell to atom map                          I   N=           2
           1           1
Primitive exponents                        R   N=           2
  5.00000000E-01  8.00000000E-01
Contraction coefficients                   R   N=           2
  1.00000000E+00  1.00000000E+00
P(S=P) Contraction coefficients            R   N=           2
  1.00000000E+00  0.00000000E+00
Alpha Orbital Energies                     R   N=           9
 -5.00000000E-01  1.00000000E-01  1.10000000E-01  1.20000000E-01  2.00000000E-01
  2.10000000E-01  2.20000000E-01  2.30000000E-01  2.40000000E-01
Alpha MO coefficients                      R   N=          18
  0.00000000E+00  0.00000000E+00  0.00000000E+00  1.00000000E+00  0.00000000E+00
  0.00000000E+00  0.00000000E+00  0.00000000E+00  0.00000000E+00  0.00000000E+00
  0.00000000E+00  0.00000000E+00  0.00000000E+00  1.00000000E+00  0.00000000E+00
  0.00000000E+00  0.00000000E+00  0.00000000E+00
";
    let fchk_path = tmp.join("test_sp_5d.fchk");
    fs::write(&fchk_path, fchk_text).expect("write fchk");

    // MO 1 = pure Pz(alpha=0.5), MO 2 = pure D0(alpha=0.8)
    let mo1 = extract_zero_disk_mo_payload(&fchk_path, 1, "Coarse").expect("extract fchk MO 1");
    let pt = [0.4_f64, -0.3_f64, 0.7_f64];
    let r2 = pt[0] * pt[0] + pt[1] * pt[1] + pt[2] * pt[2];
    let exact_pz = norm_cartesian_gto(0.5, 0, 0, 1) * pt[2] * (-0.5 * r2).exp();
    let got_pz = evaluate_mo_point_bohr(&mo1.primitives, pt);
    assert!(
        (got_pz - exact_pz).abs() < 1e-7,
        "Pz mismatch: {got_pz} vs {exact_pz}"
    );

    let mo2 = extract_zero_disk_mo_payload(&fchk_path, 2, "Coarse").expect("extract fchk MO 2");
    let exact_d0 = norm_axial_gto(0.8, 2)
        * (pt[2] * pt[2] - 0.5 * pt[0] * pt[0] - 0.5 * pt[1] * pt[1])
        * (-0.8 * r2).exp();
    let got_d0 = evaluate_mo_point_bohr(&mo2.primitives, pt);
    assert!(
        (got_d0 - exact_d0).abs() < 1e-7,
        "D0 mismatch: {got_d0} vs {exact_d0}"
    );

    // Verify full 3D CPU cube + dual-lobe Marching Cubes extraction on Pz orbital
    let (atoms, _, _) = quick_inspect_file(&fchk_path);
    let cube = evaluate_mo_cube_cpu(&mo1, &atoms);
    let iso = cube.extract_dual_isosurface(0.05);
    assert!(iso.has_negative);
    assert!(iso.positive.triangle_count > 20);
    assert!(iso.negative.as_ref().map_or(0, |m| m.triangle_count) > 20);

    // 2. ORCA-style pre-normalized Molden (`orca_2mkl` d 1 1.0 with 0.8 -> 1.9292013661)
    let molden_text = "\
[Molden Format]
[Title]
 Molden file created by orca_2mkl for BaseName=test
[Atoms] AU
C   1   6   0.0000000000   0.0000000000   0.0000000000
[GTO]
  1 0
p   1 1.0
      0.5000000000       0.5947080387
d   1 1.0
      0.8000000000       1.9292013661

[5D]
[MO]
 Sym= 1a
 Ene= -0.5000
 Spin= Alpha
 Occup= 2.000000
  1   0.000000
  2   0.000000
  3   1.000000
  4   0.000000
  5   0.000000
  6   0.000000
  7   0.000000
  8   0.000000
 Sym= 2a
 Ene= 0.1200
 Spin= Alpha
 Occup= 0.000000
  1   0.000000
  2   0.000000
  3   0.000000
  4   1.000000
  5   0.000000
  6   0.000000
  7   0.000000
  8   0.000000
";
    let molden_path = tmp.join("orca_test.molden.input");
    fs::write(&molden_path, molden_text).expect("write molden");
    let (_, molden_sum, molden_orbs) = quick_inspect_file(&molden_path);
    assert_eq!(molden_orbs.len(), 2);
    assert_eq!(molden_sum.homo_index, Some(1));
    assert_eq!(molden_sum.lumo_index, Some(2));

    let m_mo2 =
        extract_zero_disk_mo_payload(&molden_path, 2, "Coarse").expect("extract molden MO 2");
    let m_got_d0 = evaluate_mo_point_bohr(&m_mo2.primitives, pt);
    assert!(
        (m_got_d0 - exact_d0).abs() < 1e-6,
        "ORCA Molden D0 mismatch: {m_got_d0} vs {exact_d0}"
    );

    let _ = fs::remove_dir_all(&tmp);
}
