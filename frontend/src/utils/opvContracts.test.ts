import { describe, expect, it } from 'vitest';
import {
  buildMolNovaSceneContract,
  buildOpvMoleculeContract,
  ECOFIG_STYLE_SCHEMA,
  MOLNOVA_SCENE_SCHEMA,
  OPV_MOLECULE_SCHEMA,
} from './opvContracts';
import type { MoleculeInspection } from '../types/quantum';

const mockInspection: MoleculeInspection = {
  file_path: '/workspace_runs/examples/Y6_opt.fchk',
  file_name: 'Y6_opt.fchk',
  extension: 'fchk',
  file_size: 20480,
  summary: {
    formula: 'C82H86F4N8O2S5',
    total_energy_hartree: -5432.123456,
    homo_energy_ev: -5.65,
    lumo_energy_ev: -3.62,
    homo_lumo_gap_ev: 2.03,
    net_charge: 0,
    multiplicity: 1,
    num_atoms: 2,
    num_electrons: 750,
    alpha_electrons: 375,
    beta_electrons: 375,
    num_basis_functions: 1400,
    num_gtfs: 2800,
    virial_ratio: 2.001,
    dipole_moment: 0.88,
    molecular_weight: 1451.9,
    point_group: 'C1',
    wavefunction_type: 'RKS',
    occ_start: 1,
    occ_end: 375,
    homo_index: 375,
    lumo_index: 376,
    title: 'Y6 NFA ground state',
  },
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
      symbol: 'F',
      atomic_number: 9,
      x: 0,
      y: 0,
      z: 1.35,
      color: '#90e050',
      covalent_radius: 0.57,
      vdw_radius: 1.47,
    },
  ],
  bonds: [{ atom1: 1, atom2: 2, symbol1: 'C', symbol2: 'F', length: 1.35, order: 1 }],
  orbitals: [],
  raw_output: '',
};

describe('opvContracts (opv.molecule.v1 + molnova.scene.v1)', () => {
  it('generates relative-path opv.molecule.v1 and inline-XYZ opv.molecule.v1 with quantum metrics', () => {
    const rel = buildOpvMoleculeContract(mockInspection, { useRelativeXyz: true });
    expect(rel.schema).toBe(OPV_MOLECULE_SCHEMA);
    expect(rel.molecule.name).toBe('Y6_opt');
    expect(rel.molecule.geometry_xyz).toBe('Y6_opt_coords.xyz');
    expect(rel.quantum_metrics?.homo_lumo_gap_ev).toBe(2.03);

    const inline = buildOpvMoleculeContract(mockInspection, { useRelativeXyz: false });
    expect(inline.molecule.geometry_xyz).toContain('2\nWaveCraft Y6_opt');
  });

  it('generates molnova.scene.v1 with ecofig.style.v1 and strictly relative paths', () => {
    const scene = buildMolNovaSceneContract({
      title: 'Y6 IGMH Dimer',
      baseStem: '/workspace_runs/tmp/Y6_dimer.fchk',
      cubeFileNames: ['/workspace_runs/tmp/Y6_dimer_dg_inter.cub', '/workspace_runs/tmp/Y6_dimer_sl2r.cub'],
    });
    expect(scene.schema).toBe(MOLNOVA_SCENE_SCHEMA);
    expect(scene.style_contract).toBe(ECOFIG_STYLE_SCHEMA);
    expect(scene.inputs.structure).toBe('Y6_dimer_coords.xyz');
    expect(scene.inputs.volumetric_cubes).toHaveLength(1);
    expect(scene.inputs.volumetric_cubes[0].path).toBe('Y6_dimer_dg_inter.cub');
    expect(scene.inputs.volumetric_cubes[0].color_cube).toBe('Y6_dimer_sl2r.cub');
    expect(scene.lighting.renderer).toBe('pathtrace');
    expect(scene.lighting.spp).toBe(64);
    expect(scene.overlays?.show_colorbar).toBe(true);
  });

  it('pairs WaveCraft ESP density and totesp cubes with edgy_glass and bwr colormap', () => {
    const scene = buildMolNovaSceneContract({
      title: 'TT4F ESP Studio',
      baseStem: 'TT4F.fchk',
      background: 'white',
      cubeFileNames: ['density.cub', 'totesp.cub'],
      renderer: 'pathtrace',
      spp: 64,
      dpi: 600,
    });
    expect(scene.background).toBe('white');
    expect(scene.inputs.volumetric_cubes).toHaveLength(1);
    expect(scene.inputs.volumetric_cubes[0].path).toBe('density.cub');
    expect(scene.inputs.volumetric_cubes[0].color_cube).toBe('totesp.cub');
    expect(scene.inputs.volumetric_cubes[0].colormap).toBe('bwr');
    expect(scene.inputs.volumetric_cubes[0].material).toBe('edgy_glass');
    expect(scene.overlays?.show_colorbar).toBe(true);
  });
});
