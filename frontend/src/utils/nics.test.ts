import { describe, expect, it } from 'vitest';
import {
  buildGaussianNicsGjf,
  buildOrcaNicsInp,
  computeRingNicsPoints,
  detectMolecularRings,
  parseGaussianNicsLog,
} from './nics';
import type { Atom3D, BondLink } from '../types/quantum';

const makeC = (index: number, x: number, y: number, z = 0): Atom3D => ({
  index,
  symbol: 'C',
  atomic_number: 6,
  x,
  y,
  z,
  color: '#64748b',
  covalent_radius: 0.76,
  vdw_radius: 1.7,
});

const benzeneAtoms: Atom3D[] = [0, 1, 2, 3, 4, 5].map((i) => {
  const a = (i * Math.PI) / 3;
  return makeC(i + 1, Math.cos(a) * 1.39, Math.sin(a) * 1.39, 0);
});

const benzeneBonds: BondLink[] = [0, 1, 2, 3, 4, 5].map((i) => ({
  atom1: i + 1,
  atom2: ((i + 1) % 6) + 1,
  symbol1: 'C',
  symbol2: 'C',
  length: 1.39,
  order: 1.5,
}));

describe('NICS utilities', () => {
  it('detects 6-membered ring and computes exact Bq(0)/Bq(1) coordinates', () => {
    const rings = detectMolecularRings(benzeneAtoms, benzeneBonds);
    expect(rings).toHaveLength(1);
    expect(rings[0]).toEqual([1, 2, 3, 4, 5, 6]);

    const geom = computeRingNicsPoints(benzeneAtoms, rings[0]);
    expect(geom).not.toBeNull();
    expect(geom!.bq0[0]).toBeCloseTo(0, 5);
    expect(geom!.bq0[1]).toBeCloseTo(0, 5);
    expect(Math.abs(geom!.bq1Plus[2])).toBeCloseTo(1.0, 5);

    const gjf = buildGaussianNicsGjf(benzeneAtoms, [geom!]);
    expect(gjf).toContain('NMR=GIAO');
    expect(gjf).toContain('Bq');

    const inp = buildOrcaNicsInp(benzeneAtoms, [geom!]);
    expect(inp).toContain('NMR');
    expect(inp).toContain('H:');
  });

  it('parses Gaussian GIAO NMR shielding tensors for NICS(0) and NICS(1)_zz', () => {
    const log = `
  7  Bq   Isotropic =     8.0500   Anisotropy =    15.0000
   XX=    3.0500   YX=    0.0000   ZX=    0.0000
   XY=    0.0000   YY=    3.0500   ZY=    0.0000
   XZ=    0.0000   YZ=    0.0000   ZZ=   18.0500
  8  Bq   Isotropic =    10.2000   Anisotropy =    25.0000
   XX=    0.4000   YX=    0.0000   ZX=    0.0000
   XY=    0.0000   YY=    0.4000   ZY=    0.0000
   XZ=    0.0000   YZ=    0.0000   ZZ=   29.8000
`;
    const vals = parseGaussianNicsLog(log, [[0, 0, 1]]);
    expect(vals).toHaveLength(2);
    expect(vals[0].nicsPpm).toBeCloseTo(-8.05, 4);
    expect(vals[1].nicsPpm).toBeCloseTo(-10.2, 4);
    expect(vals[1].nicsZzPpm).toBeCloseTo(-29.8, 4);
  });
});
