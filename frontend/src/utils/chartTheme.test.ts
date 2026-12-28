import { describe, expect, it } from 'vitest';
import {
  applyPreset,
  DEFAULT_CHART_STYLE,
  ECOFIG_STYLE_SCHEMA,
  parseEcoFigStyle,
  resolvePrintSizePreset,
  serializeEcoFigStyle,
} from './chartTheme';

describe('ecofig.style.v1 contract & print sizing', () => {
  it('round-trips ecofig.style.v1 JSON with printSizeId preserved', () => {
    const custom = {
      ...applyPreset('nature-clean', DEFAULT_CHART_STYLE),
      paletteId: 'okabe-ito',
      primaryColor: '#0072B2',
      secondaryColor: '#D55E00',
      accentColor: '#009E73',
      printSizeId: 'acs-double' as const,
    };
    const payload = serializeEcoFigStyle(custom);
    expect(payload.schema).toBe(ECOFIG_STYLE_SCHEMA);
    expect(payload.dpi).toBe(600);
    expect(payload.printSizeId).toBe('acs-double');

    const restored = parseEcoFigStyle(JSON.stringify(payload));
    expect(restored.presetId).toBe('nature-clean');
    expect(restored.paletteId).toBe('okabe-ito');
    expect(restored.primaryColor).toBe('#0072B2');
    expect(restored.printSizeId).toBe('acs-double');
    expect(restored.showGrid).toBe(false);
  });

  it('rejects mismatched schema or malformed JSON fail-closed', () => {
    expect(() => parseEcoFigStyle('{bad json')).toThrow(/JSON/);
    expect(() => parseEcoFigStyle(JSON.stringify({ schema: 'wrong.v1' }))).toThrow(/ecofig\.style\.v1/);
  });

  it('resolves 1:1 physical print size presets cleanly', () => {
    const single = resolvePrintSizePreset('acs-single');
    expect(single.widthIn).toBeCloseTo(3.25, 2);
    expect(single.heightIn).toBeCloseTo(2.4, 2);
    const fallback = resolvePrintSizePreset(undefined);
    expect(fallback.id).toBe('auto');
    expect(fallback.widthIn).toBeNull();
  });
});
