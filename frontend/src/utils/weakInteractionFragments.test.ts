import { describe, expect, it } from 'vitest';
import weakSrc from '../workspaces/dos_spectrum_weak/WeakInteractionWorkspace.tsx?raw';
import lifecycleSrc from '../components/canvas/useWebglSceneLifecycle.ts?raw';
import {
  DEFAULT_FRAG_COLORS,
  computeFragmentStyleSpecs,
  defaultFragmentStyle,
  enableDistinctFragmentTint,
  parseFragmentRaw,
  syncFragmentStylesForList,
} from './weakInteractionFragments';

describe('weakInteractionFragments regression guards', () => {
  it('syncs single-line multi-fragment input (1-231; 232-430) and tints both monomers', () => {
    const raw = '1-231; 232-430';
    const active = parseFragmentRaw(raw);
    expect(active).toEqual(['1-231', '232-430']);

    const synced = syncFragmentStylesForList([defaultFragmentStyle(0)], active.length);
    expect(synced).toHaveLength(2);

    const { nextList, nextStyles } = enableDistinctFragmentTint(synced, active, ['']);
    expect(nextList).toEqual(['1-231', '232-430']);
    expect(nextStyles).toHaveLength(2);
    expect(nextStyles[0].tint).toBe(true);
    expect(nextStyles[1].tint).toBe(true);
    expect(nextStyles[0].color).not.toBe(nextStyles[1].color);

    const specs = computeFragmentStyleSpecs(430, active, nextStyles, true);
    expect(specs).toHaveLength(2);
    expect(specs[0].atomIndices).toHaveLength(231);
    expect(specs[1].atomIndices).toHaveLength(199);
    expect(specs[0].color).toBe(DEFAULT_FRAG_COLORS[0]);
    expect(specs[1].color).toBe(DEFAULT_FRAG_COLORS[1]);
  });

  it('preserves Fragment 2 style slot for single-fragment + implicit complement c', () => {
    const active = parseFragmentRaw('1-14');
    const customPrev = [
      { color: '#112233', tint: true, opacity: 1.0 },
      { color: '#445566', tint: true, opacity: 0.7 },
    ];
    const synced = syncFragmentStylesForList(customPrev, active.length);
    expect(synced).toHaveLength(2);
    expect(synced[1]).toEqual(customPrev[1]);

    const specs = computeFragmentStyleSpecs(25, active, synced, true);
    expect(specs).toHaveLength(2);
    expect(specs[0]).toEqual({
      atomIndices: Array.from({ length: 14 }, (_, i) => i + 1),
      color: '#112233',
      opacity: 1.0,
    });
    expect(specs[1]).toEqual({
      atomIndices: Array.from({ length: 11 }, (_, i) => i + 15),
      color: '#445566',
      opacity: 0.7,
    });
  });

  it('tints 3+ fragments including explicit complement c and disables tint for non-IGM methods', () => {
    const active = parseFragmentRaw('1-5; 6-14; c');
    const { nextStyles } = enableDistinctFragmentTint([], active, active);
    const specs = computeFragmentStyleSpecs(25, active, nextStyles, true);
    expect(specs).toHaveLength(3);
    expect(specs.map((s) => s.atomIndices.length)).toEqual([5, 9, 11]);
    expect(computeFragmentStyleSpecs(25, active, nextStyles, false)).toEqual([]);
  });

  it('enforces single-source WeakInteractionWorkspace 3D/scatter rendering and real color array deps', () => {
    const weakStart = weakSrc.indexOf('export const WeakInteractionWorkspace');
    expect(weakStart).toBeGreaterThan(0);
    const weakBody = weakSrc.slice(weakStart);
    const canvasMounts = weakBody.match(/<Molecule3DCanvas\b/g) || [];
    const scatterMounts = weakBody.match(/<NciScatterChart\b/g) || [];
    expect(canvasMounts).toHaveLength(1);
    expect(scatterMounts).toHaveLength(1);
    expect(weakBody).toContain('fragmentStyles={computedFragmentStyles}');
    expect(weakBody).toContain('customColorScale={bgrColorScale}');
    expect(weakBody).toContain('onColorScaleChange={handleWeakColorScaleChange}');
    expect(weakBody).toContain('colorScale={bgrColorScale}');

    expect(lifecycleSrc).not.toContain('!!isosurface?.positive.colors?.length');
    expect(lifecycleSrc).toContain('isosurface?.positive.colors,');
  });
});
