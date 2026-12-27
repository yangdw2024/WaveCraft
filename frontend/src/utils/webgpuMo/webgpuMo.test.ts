import { describe, expect, it } from 'vitest';
import type { ZeroDiskMoBasisPayload } from '../../types/quantum';
import {
  evaluateMoFieldCpu,
  ORBITAL_WGSL_SHADER,
  packPrimitivesForWgsl,
} from './wgslOrbitalCompute';
import { extractDualIsosurfaceFromField } from './zeroDiskMarchingCubes';

const BOHR_TO_ANG = 0.529177210903;

function buildAnalytical2pzPayload(): ZeroDiskMoBasisPayload {
  const alpha = 0.5;
  // Normalized 2p_z GTO at origin: N(0.5, 0, 0, 1) = (2*0.5/pi)^0.75 * sqrt(4*0.5)
  const normPz = Math.pow((2 * alpha) / Math.PI, 0.75) * Math.sqrt(4 * alpha);
  const n = 33;
  const originBohr: [number, number, number] = [-4.0, -4.0, -4.0];
  const stepBohr: [number, number, number] = [0.25, 0.25, 0.25];
  const originAng: [number, number, number] = [
    originBohr[0] * BOHR_TO_ANG,
    originBohr[1] * BOHR_TO_ANG,
    originBohr[2] * BOHR_TO_ANG,
  ];
  const stepAng: [number, number, number] = [
    stepBohr[0] * BOHR_TO_ANG,
    stepBohr[1] * BOHR_TO_ANG,
    stepBohr[2] * BOHR_TO_ANG,
  ];

  return {
    orbital_index: 1,
    orbital_label: 'HOMO',
    energy_hartree: -0.42,
    energy_ev: -11.4288,
    occupancy: 2.0,
    spin_type: 'A+B',
    source_format: 'fchk',
    num_atoms: 1,
    num_primitives: 1,
    grid_quality: 'Coarse',
    grid_dims: [n, n, n],
    origin_bohr: originBohr,
    step_bohr: stepBohr,
    origin_angstrom: originAng,
    step_angstrom: stepAng,
    bounds_angstrom: [
      [originAng[0], originAng[0] + (n - 1) * stepAng[0]],
      [originAng[1], originAng[1] + (n - 1) * stepAng[1]],
      [originAng[2], originAng[2] + (n - 1) * stepAng[2]],
    ],
    primitives: [
      {
        center_bohr: [0, 0, 0],
        alpha,
        lx: 0,
        ly: 0,
        lz: 1,
        coeff: normPz,
      },
    ],
  };
}

describe('WebGPU WGSL Zero-Disk MO Compute & Marching Cubes Pipeline', () => {
  it('validates WGSL compute shader workgroup uniformity and storage layout', () => {
    expect(ORBITAL_WGSL_SHADER).toContain('@compute @workgroup_size(4, 4, 4)');
    expect(ORBITAL_WGSL_SHADER).toContain('var<workgroup> tile_prims: array<PrimitiveTerm, 64>');
    expect(ORBITAL_WGSL_SHADER).toContain('workgroupBarrier();');

    const payload = buildAnalytical2pzPayload();
    const packed = packPrimitivesForWgsl(payload.primitives);
    expect(packed.length).toBe(8);
    expect(packed[3]).toBeCloseTo(0.5, 6);
    expect(packed[6]).toBe(1); // lz = 1
  });

  it('evaluates 2p_z scalar field accurately and extracts symmetric dual-phase lobes', () => {
    const payload = buildAnalytical2pzPayload();
    const field = evaluateMoFieldCpu(payload);
    expect(field.length).toBe(33 * 33 * 33);

    // Check analytical value at (ix=18, iy=15, iz=20) -> (0.5, -0.25, 1.0) Bohr
    const ix = 18;
    const iy = 15;
    const iz = 20;
    const x = -4.0 + ix * 0.25;
    const y = -4.0 + iy * 0.25;
    const z = -4.0 + iz * 0.25;
    const exact = payload.primitives[0].coeff * z * Math.exp(-0.5 * (x * x + y * y + z * z));
    const got = field[(ix * 33 + iy) * 33 + iz];
    expect(Math.abs(got - exact)).toBeLessThan(1e-6);

    const dual = extractDualIsosurfaceFromField(field, payload, 0.08, true);
    expect(dual.has_negative).toBe(true);
    expect(dual.positive.triangle_count).toBeGreaterThan(40);
    expect(dual.negative?.triangle_count).toBe(dual.positive.triangle_count);
    expect(dual.positive.positions).toBeInstanceOf(Float32Array);
    expect(dual.positive.normals).toBeInstanceOf(Float32Array);
    expect(dual.positive.indices).toBeInstanceOf(Uint32Array);
    expect(dual.applied_stride).toBe(1);
  });
});
