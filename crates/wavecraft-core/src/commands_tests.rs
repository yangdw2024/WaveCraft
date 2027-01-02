use super::*;

#[test]
fn test_igmh_multi_fragment_command_generation() {
    let c1 = CommandGenerator::weak_interaction_commands("IGMH", "Coarse", "both", None);
    assert_eq!(c1, vec!["20", "11", "1", "a", "1", "2", "3", "0", "0", "q"]);

    let c2 = CommandGenerator::weak_interaction_commands("IGMH", "Coarse", "both", Some("1-3"));
    assert_eq!(
        c2,
        vec!["20", "11", "2", "1-3", "c", "1", "2", "3", "0", "0", "q"]
    );

    let c3 = CommandGenerator::weak_interaction_commands(
        "IGMH",
        "Medium",
        "scatter",
        Some("1-3; 4-6; 7-9"),
    );
    assert_eq!(
        c3,
        vec!["20", "11", "3", "1-3", "4-6", "7-9", "2", "2", "0", "0", "q"]
    );

    let c4 = CommandGenerator::weak_interaction_commands(
        "mIGM",
        "Coarse",
        "cube",
        Some("1-2; 3-4; 5-6; c"),
    );
    assert_eq!(
        c4,
        vec!["20", "-10", "4", "1-2", "3-4", "5-6", "c", "1", "3", "0", "0", "q"]
    );

    let c5 = CommandGenerator::weak_interaction_commands_for_wfn(
        "IGM",
        "Coarse",
        "both",
        Some("1-14"),
        true,
    );
    assert_eq!(
        c5,
        vec!["20", "10", "2", "1-14", "c", "1", "1", "2", "3", "0", "0", "q"]
    );
    let c6 =
        CommandGenerator::weak_interaction_commands_for_wfn("mIGM", "Medium", "both", None, true);
    assert_eq!(
        c6,
        vec!["20", "-10", "1", "a", "1", "2", "2", "3", "0", "0", "q"]
    );
    let c7 = CommandGenerator::weak_interaction_commands_for_wfn(
        "IGMH",
        "Coarse",
        "both",
        Some("1-14"),
        true,
    );
    assert_eq!(
        c7,
        vec!["20", "11", "2", "1-14", "c", "1", "2", "3", "0", "0", "q"]
    );
}

#[test]
fn test_weak_fragment_validation_and_wfn_detection() {
    assert!(CommandGenerator::path_likely_has_wavefunction("dimer.wfn"));
    assert!(CommandGenerator::path_likely_has_wavefunction("mol.fchk"));
    assert!(CommandGenerator::path_likely_has_wavefunction("mol.bmwfn"));
    assert!(CommandGenerator::path_likely_has_wavefunction("cp2k.mokp"));
    assert!(CommandGenerator::path_likely_has_wavefunction(
        "orca.molden.input"
    ));
    assert!(!CommandGenerator::path_likely_has_wavefunction("coord.xyz"));
    assert!(!CommandGenerator::path_likely_has_wavefunction(
        "protein.pdb"
    ));

    assert!(CommandGenerator::weak_interaction_requires_wavefunction(
        "IGMH"
    ));
    assert!(CommandGenerator::weak_interaction_requires_wavefunction(
        "NCI"
    ));
    assert!(!CommandGenerator::weak_interaction_requires_wavefunction(
        "IGM"
    ));
    assert!(!CommandGenerator::weak_interaction_requires_wavefunction(
        "mIGM"
    ));
    assert!(!CommandGenerator::weak_interaction_requires_wavefunction(
        "PROMOL_NCI"
    ));

    assert!(CommandGenerator::validate_weak_fragments(None, Some(25)).is_ok());
    assert!(CommandGenerator::validate_weak_fragments(Some("1-14"), Some(25)).is_ok());
    assert!(CommandGenerator::validate_weak_fragments(Some("1-5; 6-14; c"), Some(25)).is_ok());
    assert!(CommandGenerator::validate_weak_fragments(Some("1-999; c"), Some(25)).is_err());
    assert!(CommandGenerator::validate_weak_fragments(Some("1-25; c"), Some(25)).is_err());
    assert!(CommandGenerator::validate_weak_fragments(Some("1-25"), Some(25)).is_err());
    assert!(CommandGenerator::validate_weak_fragments(Some("c; 1-5"), Some(25)).is_err());
    assert!(CommandGenerator::validate_weak_fragments(Some("10-5"), Some(25)).is_err());
    assert!(CommandGenerator::validate_weak_fragments(Some("0-3"), Some(25)).is_err());
    assert!(CommandGenerator::validate_weak_fragments(Some("foo"), Some(25)).is_err());
}

#[test]
fn test_ibsi_and_2026_12_24_command_sequences() {
    assert_eq!(
        CommandGenerator::bond_order_commands("IBSI").unwrap_or_default(),
        vec!["9", "10", "1", "0", "0", "0", "q"]
    );
    assert_eq!(
        CommandGenerator::bond_order_commands("Laplacian").unwrap_or_default(),
        vec!["9", "8", "n", "0", "q"]
    );
    assert_eq!(
        CommandGenerator::charge_commands("QEq").unwrap_or_default(),
        vec!["7", "24", "1", "y", "-1", "0", "q"]
    );
    assert_eq!(
        CommandGenerator::charge_commands("EQEq").unwrap_or_default(),
        vec!["7", "24", "3", "y", "-1", "0", "q"]
    );
    assert_eq!(
        CommandGenerator::charge_commands("EEQBC").unwrap_or_default(),
        vec!["7", "25", "0", "y", "-1", "0", "q"]
    );
    assert!(!CommandGenerator::charge_requires_wavefunction("EEQBC"));
    assert!(!CommandGenerator::charge_requires_wavefunction("QEq"));
    assert!(!CommandGenerator::charge_requires_wavefunction("EQEq"));
    assert!(CommandGenerator::charge_requires_wavefunction("ADCH"));

    assert_eq!(
        CommandGenerator::orbital_irrep_commands("occupied", "normal", false).unwrap_or_default(),
        vec!["6", "39", "3", "2", "2", "2", "y", "7", "0", "-1", "q"]
    );
    assert_eq!(
        CommandGenerator::orbital_irrep_commands("all", "85", true).unwrap_or_default(),
        vec!["6", "39", "6", "3", "3", "2", "85.0", "y", "7", "0", "-1", "q"]
    );
    assert_eq!(
        CommandGenerator::two_electron_orbital_integral_commands(84, 85, None).unwrap_or_default(),
        vec!["200", "17", "1", "84,85", "", "0", "0", "q"]
    );
}
