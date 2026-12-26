import { describe, expect, it } from 'vitest';
import {
  buildCombinedOriginWorksheetTxt,
  buildOriginPlotAndScatterTxt,
  convertEnergyUnit,
  convertHartreeDelta,
  createDemoEnergyPathways,
} from '../energyProfile';

describe('energyProfile utilities', () => {
  it('converts Hartree deltas accurately across kcal/mol, kJ/mol, and eV', () => {
    expect(convertHartreeDelta(1, 'kcal/mol')).toBeCloseTo(627.509474, 4);
    expect(convertHartreeDelta(1, 'kJ/mol')).toBeCloseTo(2625.499639, 4);
    expect(convertHartreeDelta(1, 'eV')).toBeCloseTo(27.211386, 4);
  });

  it('scales existing relative energies accurately when switching units', () => {
    expect(convertEnergyUnit(23.060548, 'kcal/mol', 'eV')).toBeCloseTo(1.0, 3);
    expect(convertEnergyUnit(1.0, 'eV', 'kcal/mol')).toBeCloseTo(23.060548, 3);
    expect(convertEnergyUnit(10.0, 'kcal/mol', 'kJ/mol')).toBeCloseTo(41.84, 2);
    expect(convertEnergyUnit(5.5, 'eV', 'eV')).toBe(5.5);
  });

  it('generates Origin-compatible plot.txt, scatter.txt, and combined single-file worksheet', () => {
    const pathways = createDemoEnergyPathways();
    const [s0] = pathways;
    const out = buildOriginPlotAndScatterTxt(s0, 0.4, 2);
    expect(out.safeSlug).toBe('S0_基态路径');
    const plotRows = out.plotTxt
      .trim()
      .split('\n')
      .filter((l) => !l.startsWith('#'));
    // 6 steps => 12 polyline vertices (left + right edge per plateau)
    expect(plotRows).toHaveLength(12);
    expect(plotRows[0]).toBe('-0.2000\t0.00');
    expect(plotRows[1]).toBe('0.2000\t0.00');

    const scatterRows = out.scatterTxt
      .trim()
      .split('\n')
      .filter((l) => !l.startsWith('#'));
    expect(scatterRows).toHaveLength(6);
    expect(scatterRows[2]).toContain('TS1');
    expect(scatterRows[2]).toContain('18.60');

    const combined = buildCombinedOriginWorksheetTxt(pathways, 'kcal/mol', 0.4, 2);
    expect(combined).toContain('X_S0_基态路径\tY_S0_基态路径 (kcal/mol)');
    expect(combined).toContain('X_S1_激发态路径\tY_S1_激发态路径 (kcal/mol)');
    expect(combined).toContain('TS1*');
  });
});
