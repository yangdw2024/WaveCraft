import { describe, expect, it } from 'vitest';
import {
  buildOriginPlotAndScatterTxt,
  convertHartreeDelta,
  createDemoEnergyPathways,
} from '../energyProfile';

describe('energyProfile utilities', () => {
  it('converts Hartree deltas accurately across kcal/mol, kJ/mol, and eV', () => {
    expect(convertHartreeDelta(1, 'kcal/mol')).toBeCloseTo(627.509474, 4);
    expect(convertHartreeDelta(1, 'kJ/mol')).toBeCloseTo(2625.499639, 4);
    expect(convertHartreeDelta(1, 'eV')).toBeCloseTo(27.211386, 4);
  });

  it('generates Origin-compatible plot.txt and scatter.txt for multi-step pathways', () => {
    const [s0] = createDemoEnergyPathways();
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
  });
});
