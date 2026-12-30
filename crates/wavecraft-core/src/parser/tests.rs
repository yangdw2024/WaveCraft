use encoding_rs::GBK;
use super::*;

    #[test]
    fn test_parse_orbitals_and_gap() {
        let sample = r#"
 Orb:    12 Ene(au/eV):  -0.296447   -8.0667 Occ: 2.000000 Type:A+B
 Orb:    13 Ene(au/eV):  -0.296447   -8.0667 Occ: 2.000000 Type:A+B
 Orb:    14 Ene(au/eV):   0.025820    0.7026 Occ: 0.000000 Type:A+B
"#;
        let orbs = parse_orbitals(sample);
        assert_eq!(orbs.len(), 3);
        assert_eq!(orbs[1].label.as_deref(), Some("HOMO"));
        assert_eq!(orbs[2].label.as_deref(), Some("LUMO"));
        let mut summary = WavefunctionSummary::default();
        enrich_homo_lumo(&mut summary, &orbs);
        assert!((summary.homo_lumo_gap_ev.unwrap() - 8.7693).abs() < 1e-3);
    }

    #[test]
    fn test_parse_critical_points_multiwfn38_cpprop_format() {
        let cps_txt = "  2\n   1   0.00000000  -4.68040757   0.00000000  1\n   2   0.00000000   0.00000000   0.00000000  3\n";
        let cpprop_txt = r#"
 ----------------   CP     1,     Type (3,-3)   ----------------
 Density of all electrons:  0.4233954160E+00
 Laplacian of electron density: -0.1889174879E+02
 Electron localization function (ELF):  0.9999616866E+00
 ----------------   CP     2,     Type (3,+1)   ----------------
 Density of all electrons:  0.2091230000E-01
 Laplacian of electron density:  0.1589000000E+00
 Electron localization function (ELF):  0.7123400000E-01
"#;
        let cps = parse_critical_points("", Some(cps_txt), Some(cpprop_txt));
        assert_eq!(cps.len(), 2);
        assert!((cps[0].rho.unwrap() - 0.423395416).abs() < 1e-6);
        assert!((cps[0].laplacian.unwrap() + 18.89174879).abs() < 1e-5);
        assert!((cps[0].elf.unwrap() - 0.9999616866).abs() < 1e-6);
        assert!((cps[1].rho.unwrap() - 0.0209123).abs() < 1e-6);
        assert!((cps[1].laplacian.unwrap() - 0.1589).abs() < 1e-6);
    }

    #[test]
    fn test_parse_aromaticity_multiwfn38_outputs() {
        let out = r#"
 HOMA value is    0.987406
 Bird aromaticity index is   99.999997
 The multicenter bond order:    0.0862804242
 PDI value is    0.104762
 FLU value is    0.000000
 Shannon aromaticity index:    0.000000
"#;
        let res = parse_aromaticity(out);
        assert!((res.homa.unwrap() - 0.987406).abs() < 1e-6);
        assert!((res.bird.unwrap() - 99.999997).abs() < 1e-5);
        assert!((res.mci.unwrap() - 0.0862804242).abs() < 1e-6);
        assert!((res.pdi.unwrap() - 0.104762).abs() < 1e-6);
        assert!((res.flu.unwrap() - 0.0).abs() < 1e-6);
        assert!((res.shannon_index.unwrap() - 0.0).abs() < 1e-6);
    }

    #[test]
    fn test_parse_nci_points_2d_grid_preserves_mid_band_without_gap() {
        use std::fmt::Write;
        let mut txt = String::new();
        // 80,000 dense baseline points (< 0.002)
        for i in 0..80_000 {
            let x = -0.05 + 0.10 * ((i % 400) as f64 / 399.0);
            let y = 0.00005 + 0.0018 * ((i / 400) as f64 / 200.0);
            let _ = writeln!(txt, "{y:.6} 0.0 0.0 {x:.6}");
        }
        // 25,000 points forming a continuous H-bond spike from y=0.002 to y=0.050
        for i in 0..25_000 {
            let frac = i as f64 / 24_999.0;
            let y = 0.002 + 0.048 * frac;
            let x = -0.025 + 0.004 * ((i % 25) as f64 / 24.0 - 0.5);
            let _ = writeln!(txt, "{y:.6} 0.0 0.0 {x:.6}");
        }
        let sampled = parse_nci_points(&txt, 24_000);
        assert!(sampled.len() <= 24_000);
        assert!(sampled.len() > 1_000);
        // Crucial regression check: mid-band [0.003, 0.012) must remain densely populated (never decimated into a blank gap)
        let mid_band = sampled
            .iter()
            .filter(|p| p.rdg >= 0.003 && p.rdg < 0.012)
            .count();
        let top_band = sampled.iter().filter(|p| p.rdg >= 0.020).count();
        assert!(mid_band >= 150, "mid_band too sparse ({mid_band}), risk of missing chunk!");
        assert!(top_band >= 150, "top_band too sparse ({top_band})");
    }

    #[test]
    fn test_pbc_cif_poscar_and_pdb_cryst1_parsers() {
        let cif = r#"
data_hex_cof
_cell_length_a    22.55600
_cell_length_b    22.55600
_cell_length_c     6.80000
_cell_angle_alpha 90.0
_cell_angle_beta  90.0
_cell_angle_gamma 120.0
_symmetry_space_group_name_H-M 'P 1'
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
O1 O 0.5000(2) 0.5000 0.2500
C1 C 0.0000 0.5000 0.0000
"#;
        let (atoms, summary, _) = parse_cif_stream(std::io::Cursor::new(cif.as_bytes()));
        assert_eq!(atoms.len(), 2);
        let cell = summary.unit_cell.expect("CIF unit cell parsed");
        assert!((cell.gamma - 120.0).abs() < 1e-6);
        assert_eq!(cell.space_group.as_deref(), Some("P 1"));
        assert!((atoms[0].z - 1.7).abs() < 1e-5);
        assert!((atoms[1].x - (-5.639)).abs() < 1e-3);

        let poscar = "\
Si diamond
1.0
  0.000000 2.715000 2.715000
  2.715000 0.000000 2.715000
  2.715000 2.715000 0.000000
Si
2
Direct
  0.00 0.00 0.00
  0.25 0.25 0.25
";
        let (patoms, psummary, _) = parse_poscar_stream(std::io::Cursor::new(poscar.as_bytes()));
        assert_eq!(patoms.len(), 2);
        let pcell = psummary.unit_cell.expect("POSCAR unit cell parsed");
        assert!((pcell.alpha - 60.0).abs() < 1e-4);
        assert!((patoms[1].x - 1.3575).abs() < 1e-4);

        let pdb = "CRYST1    5.589    5.589    4.695  90.00  90.00  90.00 P -4 21 m\nHETATM    1  C   URE A   1       0.000   2.794   1.541  1.00  0.00           C\nEND\n";
        let (datoms, dsummary, _) = parse_pdb_stream(std::io::Cursor::new(pdb.as_bytes()));
        assert_eq!(datoms.len(), 1);
        let dcell = dsummary.unit_cell.expect("PDB CRYST1 parsed");
        assert!((dcell.a - 5.589).abs() < 1e-4);
        assert_eq!(dcell.source, "PDB CRYST1");
    }

    #[test]
    fn test_parse_nci_points_single_fragment_intramolecular_fallback() {
        let txt = "\
0.00000000E+00 0.01500000E+00 0.01500000E+00 -0.02000000E+00
0.00000000E+00 0.03200000E+00 0.03200000E+00  0.01800000E+00
";
        let pts = parse_nci_points(txt, 1000);
        assert_eq!(pts.len(), 2, "Single-fragment intramolecular IGM/IGMH must fall back to dg_intra");
        assert!((pts[0].rdg - 0.015).abs() < 1e-6);
        assert!((pts[1].rdg - 0.032).abs() < 1e-6);
    }

    #[test]
    fn test_parse_bond_orders_laplacian_and_ibsi() {
        let lbo = "\
 The bond orders >=  0.050000
 #    1:    1(C )    2(H ):  0.826834
 #    2:    1(C )    5(Cl):  0.419510
";
        let lbo_entries = parse_bond_orders(lbo);
        assert_eq!(lbo_entries.len(), 2);
        assert_eq!(lbo_entries[0].atom1, "1(C)");
        assert_eq!(lbo_entries[0].atom2, "2(H)");
        assert!((lbo_entries[0].bond_order - 0.826834).abs() < 1e-6);

        let ibsi = "\
    1(C )    2(H )  Dist:  1.0903   Int(dg_pair): 0.45052   IBSI: 0.66878
    1(C )    5(Cl)  Dist:  1.8035   Int(dg_pair): 0.58930   IBSI: 0.31974
";
        let ibsi_entries = parse_bond_orders(ibsi);
        assert_eq!(ibsi_entries.len(), 2);
        assert!((ibsi_entries[0].bond_order - 0.66878).abs() < 1e-6);
        assert!((ibsi_entries[1].bond_order - 0.31974).abs() < 1e-6);
    }

    #[test]
    fn test_compute_bonds_single_double_triple_and_aromatic() {
        let mk = |idx: usize, sym: &str, x: f64, y: f64, z: f64| make_atom(idx, sym, x, y, z);
        // C-C single (1.53 A)
        let b_single = compute_bonds(&[mk(1, "C", 0.0, 0.0, 0.0), mk(2, "C", 1.53, 0.0, 0.0)]);
        assert_eq!(b_single.len(), 1);
        assert!((b_single[0].order - 1.0).abs() < 1e-6);

        // C=C double (1.33 A)
        let b_double = compute_bonds(&[mk(1, "C", 0.0, 0.0, 0.0), mk(2, "C", 1.33, 0.0, 0.0)]);
        assert_eq!(b_double.len(), 1);
        assert!((b_double[0].order - 2.0).abs() < 1e-6);

        // C#C triple (1.20 A)
        let b_triple = compute_bonds(&[mk(1, "C", 0.0, 0.0, 0.0), mk(2, "C", 1.20, 0.0, 0.0)]);
        assert_eq!(b_triple.len(), 1);
        assert!((b_triple[0].order - 3.0).abs() < 1e-6);

        // Benzene 6-membered aromatic ring (R = 1.395 A => C-C = 1.395 A => order 1.5)
        let mut ring = Vec::new();
        for k in 0..6 {
            let ang = (k as f64) * std::f64::consts::PI / 3.0;
            ring.push(mk(k + 1, "C", 1.395 * ang.cos(), 1.395 * ang.sin(), 0.0));
        }
        let b_arom = compute_bonds(&ring);
        assert_eq!(b_arom.len(), 6);
        assert!(b_arom.iter().all(|b| (b.order - 1.5).abs() < 1e-6));
    }

    #[test]
    fn test_decode_text_bytes_utf16_utf8_and_gbk() {
        let sample = "IR SPECTRUM\n  6:  1306.12  0.0020  10.16  0.0004 (0 0 0)\n";
        // UTF-16LE with BOM (Windows PowerShell redirection format)
        let mut u16le = vec![0xFFu8, 0xFEu8];
        for cu in sample.encode_utf16() {
            u16le.extend_from_slice(&cu.to_le_bytes());
        }
        assert_eq!(decode_text_bytes(&u16le), sample);

        // UTF-16BE with BOM
        let mut u16be = vec![0xFEu8, 0xFFu8];
        for cu in sample.encode_utf16() {
            u16be.extend_from_slice(&cu.to_be_bytes());
        }
        assert_eq!(decode_text_bytes(&u16be), sample);

        // UTF-8 BOM
        let mut u8bom = vec![0xEFu8, 0xBBu8, 0xBFu8];
        u8bom.extend_from_slice(sample.as_bytes());
        assert_eq!(decode_text_bytes(&u8bom), sample);

        // GBK Chinese bytes
        let (gbk_bytes, _, _) = GBK.encode("甲烷频率计算");
        assert_eq!(decode_text_bytes(&gbk_bytes), "甲烷频率计算");
    }

    #[test]
    fn test_parse_orca_ch4_ir_spectrum_ignores_scf_and_orbital_tables() {
        let orca_ch4 = "\
                                 * O   R   C   A *
                         Program Version 6.0.1  -  RELEASE   -
  1   -40.123456    0.000000    0.010000
  2   -40.234567   -0.020000    0.008700
 12   -40.512345    0.000000    0.000000

----------------
ORBITAL ENERGIES
----------------
  NO   OCC          E(Eh)            E(eV)
   0   2.0000     -9.894200      -269.2561
   1   2.0000     -0.623100       -16.9554

-----------------------
VIBRATIONAL FREQUENCIES
-----------------------
     0:       0.00 cm**-1
     1:       0.00 cm**-1
     2:       0.00 cm**-1
     3:       0.00 cm**-1
     4:       0.00 cm**-1
     5:       0.00 cm**-1
     6:    1306.12 cm**-1
     7:    1306.15 cm**-1
     8:    1306.18 cm**-1
     9:    1534.40 cm**-1
    10:    1534.42 cm**-1
    11:    2917.05 cm**-1
    12:    3019.20 cm**-1
    13:    3019.25 cm**-1
    14:    3019.30 cm**-1

-----------
IR SPECTRUM
-----------

 Mode   freq       eps      Int      T**2         TX        TY        TZ
       cm**-1   L/(mol*cm) km/mol    a.u.
----------------------------------------------------------------------------
  6:   1306.12   0.002910   14.70  0.000695  ( 0.026363  0.000000  0.000000)
  7:   1306.15   0.002910   14.70  0.000695  ( 0.000000  0.026363  0.000000)
  8:   1306.18   0.002910   14.70  0.000695  ( 0.000000  0.000000  0.026363)
  9:   1534.40   0.000000    0.00  0.000000  ( 0.000000  0.000000  0.000000)
 10:   1534.42   0.000000    0.00  0.000000  ( 0.000000  0.000000  0.000000)
 11:   2917.05   0.000000    0.00  0.000000  ( 0.000000  0.000000  0.000000)
 12:   3019.20   0.004420   22.34  0.000456  ( 0.021354  0.000000  0.000000)
 13:   3019.25   0.004420   22.34  0.000456  ( 0.000000  0.021354  0.000000)
 14:   3019.30   0.004420   22.34  0.000456  ( 0.000000  0.000000  0.021354)

* The epsilon (eps) is given for a Dirac delta lineshape.
The first frequency considered to be a vibration is 6

Summary of contributions to the inner energy U:
Electronic energy                ...   -40.51234500 Eh
Zero point energy                ...     0.04450000 Eh
Total correction                         0.04730000 Eh
Total Enthalpy                   ...   -40.46410000 Eh
Final Gibbs free energy          ...   -40.48520000 Eh
G-E(el)                          ...     0.02714500 Eh
";
        let peaks = parse_spectrum_peaks(orca_ch4, "IR");
        assert_eq!(peaks.len(), 9, "CH4 has exactly 9 vibrational modes in ORCA IR SPECTRUM");
        assert_eq!(peaks[0].index, 6);
        assert!((peaks[0].x_value - 1306.12).abs() < 1e-6);
        assert!((peaks[0].intensity - 14.70).abs() < 1e-6);
        assert!((peaks[3].intensity - 0.0).abs() < 1e-6);
        assert_eq!(peaks[8].index, 14);
        assert!((peaks[8].x_value - 3019.30).abs() < 1e-6);
        assert!((peaks[8].intensity - 22.34).abs() < 1e-6);

        let curve = build_spectrum_curve(&peaks, "IR", 20.0, "Gaussian", 300);
        assert!(curve.y_values.iter().copied().fold(0.0, f64::max) > 40.0);

        let thermo = parse_thermochemistry(orca_ch4);
        assert_eq!(thermo.frequencies.len(), 9);
        assert!((thermo.zero_point_energy.unwrap() - 0.0445).abs() < 1e-6);
        assert!((thermo.thermal_energy.unwrap() - 0.0473).abs() < 1e-6);
        assert!((thermo.enthalpy.unwrap() - (-40.4641 - -40.512345)).abs() < 1e-6);
        assert!((thermo.gibbs_free_energy.unwrap() - 0.027145).abs() < 1e-6);
    }

    #[test]
    fn test_parse_orca_log_without_ir_block_returns_empty_not_garbage() {
        let orca_sp = "\
                                 * O   R   C   A *
  1   -40.123456    0.000000    0.010000
  2   -40.234567   -0.020000    0.008700
ORBITAL ENERGIES
   0   2.0000     -9.894200      -269.2561
   1   2.0000     -0.623100       -16.9554
FINAL SINGLE POINT ENERGY -40.512345
";
        let peaks = parse_spectrum_peaks(orca_sp, "IR");
        assert!(peaks.is_empty(), "ORCA log without IR SPECTRUM must not scrape SCF/orbital rows");
    }

    #[test]
    fn test_parse_orca_legacy_ir_and_raman_formats() {
        let orca4_ir = "\
-----------
IR SPECTRUM
-----------
Mode   freq (cm**-1)   T**2         TX         TY         TZ
------------------------------------------------------------
  6:   1306.12         0.000695  ( 0.026363  0.000000  0.000000)
";
        let p_ir = parse_spectrum_peaks(orca4_ir, "IR");
        assert_eq!(p_ir.len(), 1);
        assert!((p_ir[0].x_value - 1306.12).abs() < 1e-6);
        assert!((p_ir[0].intensity - 0.000695).abs() < 1e-6);
        assert!(p_ir[0].label.contains("T²="));

        let orca_raman = "\
--------------
RAMAN SPECTRUM
--------------
 Mode   freq       Activity     Depolarization
       cm**-1     A**4/amu
-----------------------------------------------
  6:   1306.12      0.543210     0.750000
 11:   2917.05    112.400000     0.000000
";
        let p_ra = parse_spectrum_peaks(orca_raman, "Raman");
        assert_eq!(p_ra.len(), 2);
        assert!((p_ra[1].x_value - 2917.05).abs() < 1e-6);
        assert!((p_ra[1].intensity - 112.4).abs() < 1e-6);
    }

    #[test]
    fn test_parse_orca_uvvis_and_ecd_spectra() {
        let orca6_td = "\
                                 * O   R   C   A *
-----------------------------------------------------------------------------
         ABSORPTION SPECTRUM VIA TRANSITION ELECTRIC DIPOLE MOMENTS
-----------------------------------------------------------------------------
     Transition      Energy     Energy  Wavelength fosc(D2)      D2        DX        DY        DZ
                      (eV)      (cm-1)    (nm)                 (au**2)    (au)      (au)      (au)
-----------------------------------------------------------------------------
0-1A -> 1-1A         3.500000   28229.4   354.2   0.450000000   5.2500   0.1  0.2  2.2
0-1A -> 2-1A         4.800000   38714.6   258.3   0.120000000   1.0200   0.5  0.1  0.8

-----------
CD SPECTRUM
-----------
     Transition      Energy     Energy  Wavelength    R         MX        MY        MZ
                      (eV)      (cm-1)    (nm)    (1e-40*cgs)  (au)      (au)      (au)
-----------------------------------------------------------------------------
0-1A -> 1-1A         3.500000   28229.4   354.2   -15.2500      0.1       0.2       0.3
0-1A -> 2-1A         4.800000   38714.6   258.3    22.8000      0.1       0.2       0.3
";
        let uv = parse_spectrum_peaks(orca6_td, "UV-Vis");
        assert_eq!(uv.len(), 2);
        assert!((uv[0].x_value - 354.2).abs() < 1e-6);
        assert!((uv[0].intensity - 0.45).abs() < 1e-6);

        let ecd = parse_spectrum_peaks(orca6_td, "ECD");
        assert_eq!(ecd.len(), 2);
        assert!((ecd[0].intensity - (-15.25)).abs() < 1e-6);
        assert!((ecd[1].intensity - 22.80).abs() < 1e-6);
    }

    #[test]
    fn test_parse_orca_utf16le_coordinates_and_energy() {
        let orca_ch4 = "\
                                 * O   R   C   A *
---------------------------------
CARTESIAN COORDINATES (ANGSTROEM)
---------------------------------
  C      0.000000    0.000000    0.000000
  H      0.629118    0.629118    0.629118
  H     -0.629118   -0.629118    0.629118
  H     -0.629118    0.629118   -0.629118
  H      0.629118   -0.629118   -0.629118

----------------------------
FINAL SINGLE POINT ENERGY      -40.5123456789
";
        let (atoms, summary, _) =
            parse_gaussian_log_stream(std::io::Cursor::new(orca_ch4.as_bytes()));
        assert_eq!(atoms.len(), 5);
        assert_eq!(summary.formula.as_deref(), Some("CH4"));
        assert!((summary.total_energy_hartree.unwrap() - (-40.5123456789)).abs() < 1e-9);
    }

    #[test]
    fn test_gaussian_ir_only_does_not_spoof_raman_vcd_or_roa() {
        let gaussian_ir_only = "\
 Entering Link 1
 Gaussian, Inc.
 Frequencies --   100.0000               200.0000               300.0000
 IR Inten    --    12.3456                56.7890                90.1234
";
        let ir = parse_spectrum_peaks(gaussian_ir_only, "IR");
        assert_eq!(ir.len(), 3);
        assert!((ir[2].intensity - 90.1234).abs() < 1e-6);

        assert!(parse_spectrum_peaks(gaussian_ir_only, "Raman").is_empty());
        assert!(parse_spectrum_peaks(gaussian_ir_only, "VCD").is_empty());
        assert!(parse_spectrum_peaks(gaussian_ir_only, "ROA").is_empty());
    }

    #[test]
    fn test_natural_orbital_zero_energies_do_not_report_zero_gap() {
        let mut summary = WavefunctionSummary::default();
        let orbitals = vec![
            OrbitalInfo {
                index: 1,
                energy_hartree: 0.0,
                energy_ev: 0.0,
                occupancy: 2.0,
                spin_type: "A+B".to_string(),
                label: None,
            },
            OrbitalInfo {
                index: 2,
                energy_hartree: 0.0,
                energy_ev: 0.0,
                occupancy: 1.9727,
                spin_type: "A+B".to_string(),
                label: None,
            },
            OrbitalInfo {
                index: 3,
                energy_hartree: 0.0,
                energy_ev: 0.0,
                occupancy: 0.0273,
                spin_type: "A+B".to_string(),
                label: None,
            },
        ];
        enrich_homo_lumo(&mut summary, &orbitals);
        assert!(summary.homo_energy_ev.is_none());
        assert!(summary.lumo_energy_ev.is_none());
        assert!(summary.homo_lumo_gap_ev.is_none());
        assert!(summary.homo_index.is_none());
        assert!(summary.lumo_index.is_none());
    }

    #[test]
    fn test_parse_aim_paths_bohr_to_angstrom() {
        let sample = "\
        2

Path index:         1
        2
  0.0000000000E+00  0.0000000000E+00  0.0000000000E+00
  1.0000000000E+00  0.0000000000E+00  0.0000000000E+00

Path index:         2
        2
  0.0  1.0  0.0
  0.0  2.0  0.0
";
        let paths = parse_aim_paths(sample);
        assert_eq!(paths.len(), 2);
        assert_eq!(paths[0].index, 1);
        assert_eq!(paths[0].points.len(), 2);
        assert!((paths[0].points[1][0] - BOHR_TO_ANGSTROM).abs() < 1e-6);
        assert!((paths[1].points[1][1] - 2.0 * BOHR_TO_ANGSTROM).abs() < 1e-6);
    }

    #[test]
    fn test_parse_fuzzy_lidi_wrapped_matrix() {
        let sample = "\
Localization index:
  1(C ): 4.240   2(C ): 4.240   3(C ): 4.240   4(C ): 4.240   5(C ): 4.240   6(C ): 4.240
 Total delocalization index matrix *********************
             1             2             3             4             5
     1    4.240    1.469    0.106    0.105    0.106
     2    1.469    4.240    1.469    0.106    0.105
     3    0.106    1.469    4.240    1.469    0.106
     4    0.105    0.106    1.469    4.240    1.469
     5    0.106    0.105    0.106    1.469    4.240
     6    1.469    0.106    0.105    0.106    1.469
             6
     1    1.469
     2    0.106
     3    0.105
     4    0.106
     5    1.469
     6    4.240

";
        let res = parse_fuzzy_lidi(sample);
        assert_eq!(res.li_entries.len(), 6);
        assert_eq!(res.di_matrix.len(), 6);
        assert_eq!(res.di_matrix[0].len(), 6);
        assert!((res.di_matrix[0][5] - 1.469).abs() < 1e-6);
        assert!((res.di_matrix[5][0] - 1.469).abs() < 1e-6);
        assert!((res.di_matrix[5][5] - 4.240).abs() < 1e-6);
    }

    #[test]
    fn test_parse_electron_hole_and_nto_outputs() {
        let eh_out = "\
 D_x:   0.514  D_y:   0.011  D_z:   0.002    D index:   0.514 Angstrom
 Sr index (integral of Sr function):   0.52361 a.u.
 RMSD of hole in X/Y/Z:       1.447   1.161   0.438   Norm:   1.906 Angstrom
 RMSD of electron in X/Y/Z:   1.591   0.973   0.632   Norm:   1.969 Angstrom
 H_x:  1.519  H_y:  1.067  H_z:  0.535  H_CT:  1.519  H index:  1.938 Angstrom
 t index: -1.005 Angstrom
 Hole delocalization index (HDI):      22.05
 Electron delocalization index (EDI):  17.17
 Ghost-hunter index:    -19.262 eV, 1st term:  8.771 eV, 2nd term:    28.032 eV
 Excitation energy of this state:     3.907 eV
";
        let m = parse_electron_hole_metrics(eh_out);
        assert!((m.d_index_angstrom.unwrap() - 0.514).abs() < 1e-6);
        assert!((m.sr_index.unwrap() - 0.52361).abs() < 1e-6);
        assert!((m.h_index_angstrom.unwrap() - 1.938).abs() < 1e-6);
        assert!((m.t_index_angstrom.unwrap() - (-1.005)).abs() < 1e-6);
        assert!((m.hdi.unwrap() - 22.05).abs() < 1e-6);
        assert!((m.edi.unwrap() - 17.17).abs() < 1e-6);
        assert!((m.excitation_energy_ev.unwrap() - 3.907).abs() < 1e-6);

        let nto_out = "\
 The highest 10 eigenvalues of NTO pairs:
    0.992492    0.008236    0.000339    0.000172    0.000149
 Sum of all eigenvalues:  1.001632
";
        let n = parse_nto_eigenvalues(nto_out);
        assert_eq!(n.eigenvalues.len(), 5);
        assert!((n.eigenvalue_sum.unwrap() - 1.001632).abs() < 1e-6);
        assert!(n.dominant_weight_pct.unwrap() > 99.0);
    }

    #[test]
    fn test_parse_ifct_result_exact_stdout() {
        let sample = "\
 Contribution of each fragment to hole and electron:
  1  Hole:   1.79 %     Electron:   2.00 %
  2  Hole:  98.21 %     Electron:  98.00 %
 Variation of population number of fragment  1:   0.00214
 Variation of population number of fragment  2:  -0.00214
 Intrafragment electron redistribution of fragment  1:   0.00036
 Intrafragment electron redistribution of fragment  2:   0.96246
 Transferred electrons between fragments:
  1 ->  2:   0.01752       1 <-  2:   0.01966     Net  1 ->  2:  -0.00214
 Intrinsic charge transfer percentage, CT(%):      3.718 %
 Intrinsic local excitation percentage, LE(%):    96.282 %
 Apparent charge transfer percentage, CT(%):       0.214 %
 Apparent local excitation percentage, LE(%):     99.786 %
";
        let r = parse_ifct_result(sample, 2);
        assert_eq!(r.fragments.len(), 2);
        assert_eq!(r.transfer_matrix.len(), 2);
        assert!((r.transfer_matrix[0][0] - 0.00036).abs() < 1e-6);
        assert!((r.transfer_matrix[1][1] - 0.96246).abs() < 1e-6);
        assert!((r.transfer_matrix[0][1] - 0.01752).abs() < 1e-6);
        assert!((r.transfer_matrix[1][0] - 0.01966).abs() < 1e-6);
        assert!((r.intrinsic_ct_pct.unwrap() - 3.718).abs() < 1e-6);
        assert!((r.intrinsic_le_pct.unwrap() - 96.282).abs() < 1e-6);
    }

    #[test]
    fn test_full_118_element_periodic_table_and_uks_bond_order_guard() {
        // P0-06: Heavy metals, lanthanides, actinides, superheavy Z=1..=118
        for (z, sym) in [
            (1u8, "H"), (26, "Fe"), (44, "Ru"), (46, "Pd"), (55, "Cs"),
            (57, "La"), (63, "Eu"), (77, "Ir"), (78, "Pt"), (79, "Au"),
            (82, "Pb"), (92, "U"), (118, "Og"),
        ] {
            assert_eq!(atomic_symbol(z), sym);
            let atom = make_atom(1, sym, 0.0, 0.0, 0.0);
            assert_eq!(atom.atomic_number, z);
            assert_eq!(atom.symbol, sym);
            assert!(atom.covalent_radius > 0.2);
            assert!(atom.vdw_radius >= atom.covalent_radius);
        }

        // P0-02: Real Multiwfn UKS Menu 9 prints Alpha/Beta/Total lines followed by deprecated mixed table
        let uks_bo = "\
 Bond orders with absolute value >= 0.050000:
    #     1:    1(C )    2(C ) Alpha:   0.512000 Beta:   0.488000 Total:   1.000000
 Bond order from mixed alpha&beta density matrix:
    #     1:    1(C )    2(C )  0.000200
";
        let parsed = parse_bond_orders(uks_bo);
        assert_eq!(parsed.len(), 1);
        assert!((parsed[0].bond_order - 1.000000).abs() < 1e-6);

        // P2-01: Negative Mulliken orbital composition must not be dropped (sorted descending)
        let neg_comp = " Atom     1(C ) :   -1.2500 %\n Atom     2(N ) :  101.2500 %\n";
        let comps = parse_orbital_composition(neg_comp);
        assert_eq!(comps.len(), 2);
        assert!((comps[0].percentage - 101.25).abs() < 1e-6);
        assert!((comps[1].percentage - (-1.25)).abs() < 1e-6);
    }

    #[test]
    fn test_round2_p0_molden_input_cif_sym_and_td_freq_split() {
        // R2-P0-08: compound ORCA extension normalization
        assert_eq!(canonical_qc_extension(Path::new("/tmp/orca.molden.input")), "molden");
        assert_eq!(canonical_qc_extension(Path::new("/tmp/wave.BMWFN")), "bmwfn");

        // R2-P0-09: combined TD+Freq log requesting IR must NOT return UV-Vis wavelengths (nm)
        let td_freq = "\
 Excitation energies and oscillator strengths:
 Excited State   1:   Singlet-A      3.1000 eV  399.95 nm  f=0.4500  <S**2>=0.000
 Frequencies --   1500.1234   1650.5678
 IR Inten    --     12.3400     56.7800
";
        let ir = parse_spectrum_peaks(td_freq, "IR");
        assert_eq!(ir.len(), 2);
        assert!((ir[0].x_value - 1500.1234).abs() < 1e-3);
        let uv = parse_spectrum_peaks(td_freq, "UV-Vis");
        assert_eq!(uv.len(), 1);
        assert!((uv[0].x_value - 399.95).abs() < 1e-2);
        // P1: ECD without R(length)/R(velocity) must NOT spoof positive f
        let ecd = parse_spectrum_peaks(td_freq, "ECD");
        assert!(ecd.is_empty());

        // R2-P0-10: non-P1 CIF expands symmetry operations
        let cif = "\
data_test
_cell_length_a 5.0
_cell_length_b 5.0
_cell_length_c 5.0
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_symmetry_equiv_pos_as_xyz
'x, y, z'
'-x, -y, -z'
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C 0.25 0.25 0.25
";
        let (atoms, summary, _) = parse_cif_stream(std::io::Cursor::new(cif.as_bytes()));
        assert_eq!(atoms.len(), 2);
        assert_eq!(summary.num_atoms, Some(2));

        // Glued negative Gaussian frequency values (e.g. "-123.4567-234.5678")
        let glued = "\
 Harmonic frequencies (cm**-1)
 Frequencies --   -123.4567-234.5678   1500.0000
 IR Inten    --     10.0000     20.0000     30.0000
";
        let g_ir = parse_spectrum_peaks(glued, "IR");
        assert_eq!(g_ir.len(), 3);
        assert!((g_ir[0].x_value - (-123.4567)).abs() < 1e-4);
        assert!((g_ir[1].x_value - (-234.5678)).abs() < 1e-4);
        assert!((g_ir[2].x_value - 1500.0).abs() < 1e-4);
    }

    #[test]
    fn test_gaussian_log_leading_space_glued_and_placeholder_eigenvalues() {
        // Exact NH3BF3_freq.out 51-char leading-space layout (WC-01 regression):
        // Previously off-by-1 slicing extracted trailing digit "5" / "9" as +5/+9 Ha (+244.90 eV).
        let nh3bf3_style = "\
 Standard orientation:
 ---------------------------------------------------------------------
 Center     Atomic      Atomic             Coordinates (Angstroms)
 Number     Number       Type             X           Y           Z
 ---------------------------------------------------------------------
      1          7           0        0.000000    0.000000    0.000000
      2          5           0        0.000000    0.000000    1.600000
 ---------------------------------------------------------------------
 Alpha  occ. eigenvalues --  -24.64251 -24.64251 -24.64251 -14.42195  -6.84131
 Alpha  occ. eigenvalues --   -0.33645
 Alpha virt. eigenvalues --    0.02381   0.09614   0.09614   0.23035   0.26583
";
        let (_, sum, orbs) = parse_gaussian_log_stream(std::io::Cursor::new(nh3bf3_style.as_bytes()));
        assert_eq!(orbs.len(), 11);
        assert!((orbs[0].energy_hartree - (-24.64251)).abs() < 1e-5);
        assert!((orbs[5].energy_hartree - (-0.33645)).abs() < 1e-5);
        assert!((orbs[6].energy_hartree - 0.02381).abs() < 1e-5);
        let gap = sum.homo_lumo_gap_ev.expect("gap must be Some");
        assert!(gap > 9.0 && gap < 10.5, "expected ~9.80 eV gap, got {gap}");

        // Glued negative deep-core Fortran 5F10.5 values
        let glued = "\
 Standard orientation:
 ---------------------------------------------------------------------
 Center     Atomic      Atomic             Coordinates (Angstroms)
 Number     Number       Type             X           Y           Z
 ---------------------------------------------------------------------
      1         79           0        0.000000    0.000000    0.000000
 ---------------------------------------------------------------------
 Alpha  occ. eigenvalues -- -1000.12345-1000.54321 -123.45678  -10.00000   -0.30000
 Alpha virt. eigenvalues --    0.10000    0.20000
";
        let (_, _, gorbs) = parse_gaussian_log_stream(std::io::Cursor::new(glued.as_bytes()));
        assert_eq!(gorbs.len(), 7);
        assert!((gorbs[0].energy_hartree - (-1000.12345)).abs() < 1e-5);
        assert!((gorbs[1].energy_hartree - (-1000.54321)).abs() < 1e-5);
        assert!((gorbs[4].energy_hartree - (-0.30000)).abs() < 1e-5);

        // Multi-step opt where Step 1 omits virtual eigenvalues + trailing all-zero Pop=Regular block
        let multi_and_zero = "\
 Standard orientation:
 ---------------------------------------------------------------------
 Center     Atomic      Atomic             Coordinates (Angstroms)
 Number     Number       Type             X           Y           Z
 ---------------------------------------------------------------------
      1          1           0        0.000000    0.000000    0.000000
      2          1           0        0.000000    0.000000    0.740000
 ---------------------------------------------------------------------
 Alpha  occ. eigenvalues --  -0.50000  -0.40000
 Standard orientation:
 ---------------------------------------------------------------------
 Center     Atomic      Atomic             Coordinates (Angstroms)
 Number     Number       Type             X           Y           Z
 ---------------------------------------------------------------------
      1          1           0        0.000000    0.000000    0.000000
      2          1           0        0.000000    0.000000    0.740000
 ---------------------------------------------------------------------
 Alpha  occ. eigenvalues --  -0.58000
 Alpha virt. eigenvalues --   0.15000   0.60000
 Orbital energies and kinetic energies (alpha):
 ------------------------------------
 Alpha  occ. eigenvalues --    0.00000    0.00000
 Alpha virt. eigenvalues --   -4.11900    0.00000
";
        let (_, msum, morbs) = parse_gaussian_log_stream(std::io::Cursor::new(multi_and_zero.as_bytes()));
        assert_eq!(morbs.len(), 3, "must discard Step 1 occ-only and trailing all-zero block");
        assert!((morbs[0].energy_hartree - (-0.58)).abs() < 1e-5);
        assert!(msum.homo_lumo_gap_ev.unwrap() > 19.0);
    }

    #[test]
    fn test_open_shell_cross_spin_gap_avoids_negative_global_gap() {
        // Alpha HOMO (-0.2759 eV) > Beta LUMO (-5.9762 eV) like ethanol_triplet.fch
        let orbs = vec![
            OrbitalInfo { index: 1, energy_hartree: -0.01014, energy_ev: -0.2759, occupancy: 1.0, spin_type: "Alpha".into(), label: None },
            OrbitalInfo { index: 2, energy_hartree: 0.08719, energy_ev: 2.3725, occupancy: 0.0, spin_type: "Alpha".into(), label: None },
            OrbitalInfo { index: 3, energy_hartree: -0.37301, energy_ev: -10.1501, occupancy: 1.0, spin_type: "Beta".into(), label: None },
            OrbitalInfo { index: 4, energy_hartree: -0.21962, energy_ev: -5.9762, occupancy: 0.0, spin_type: "Beta".into(), label: None },
        ];
        let mut s = WavefunctionSummary::default();
        enrich_homo_lumo(&mut s, &orbs);
        assert!((s.alpha_gap_ev.unwrap() - 2.6484).abs() < 1e-3);
        assert!((s.beta_gap_ev.unwrap() - 4.1739).abs() < 1e-3);
        assert!(s.homo_lumo_gap_ev.is_none(), "cross-spin negative gap must be None");
    }
