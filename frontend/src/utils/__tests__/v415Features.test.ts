import { describe, expect, it } from 'vitest';
import { deriveCapabilities } from '../formatCapabilities';
import { GEOMETRY_ONLY_CHARGE_METHODS } from '../../workspaces/ChargeBondOrbitalsWorkspaces';
import type { MoleculeInspection } from '../../types/quantum';

function mockInspection(ext: string): MoleculeInspection {
  return {
    file_path: `/tmp/sample.${ext}`,
    file_name: `sample.${ext}`,
    extension: ext,
    file_size: 1024,
    atoms: [
      {
        index: 1,
        symbol: 'C',
        atomic_number: 6,
        x: 0,
        y: 0,
        z: 0,
        color: '#909090',
        covalent_radius: 0.76,
        vdw_radius: 1.7,
      },
      {
        index: 2,
        symbol: 'O',
        atomic_number: 8,
        x: 0,
        y: 0,
        z: 1.13,
        color: '#FF0D0D',
        covalent_radius: 0.66,
        vdw_radius: 1.52,
      },
    ],
    bonds: [{ atom1: 0, atom2: 1, symbol1: 'C', symbol2: 'O', length: 1.13, order: 1 }],
    orbitals: [],
    summary: { num_atoms: 2 },
    raw_output: '',
  };
}

describe('WaveCraft v4.1.5 Multiwfn 2026.12.24+ capabilities', () => {
  it('recognizes binary .bmwfn and k-point .mokp as full wavefunction formats', () => {
    const bmwfnCaps = deriveCapabilities(mockInspection('bmwfn'));
    const mokpCaps = deriveCapabilities(mockInspection('mokp'));
    expect(bmwfnCaps.has_wavefunction).toBe(true);
    expect(mokpCaps.has_wavefunction).toBe(true);
  });

  it('unlocks geometry-only rapid atomic charge methods (EEQBC/QEq/EQEq/MMFF94) on .xyz files', () => {
    const xyzCaps = deriveCapabilities(mockInspection('xyz'));
    expect(xyzCaps.has_geometry).toBe(true);
    expect(xyzCaps.has_wavefunction).toBe(false);
    expect(xyzCaps.supported_analyses.some((s) => s.includes('EEQBC'))).toBe(true);
    expect(GEOMETRY_ONLY_CHARGE_METHODS.has('EEQBC')).toBe(true);
    expect(GEOMETRY_ONLY_CHARGE_METHODS.has('QEq')).toBe(true);
    expect(GEOMETRY_ONLY_CHARGE_METHODS.has('EQEq')).toBe(true);
    expect(GEOMETRY_ONLY_CHARGE_METHODS.has('ADCH')).toBe(false);
  });
});
