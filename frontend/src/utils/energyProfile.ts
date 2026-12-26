export type EnergyUnit = 'kcal/mol' | 'kJ/mol' | 'eV' | 'cm-1';

export const HA_TO_UNIT: Record<EnergyUnit, number> = {
  'kcal/mol': 627.509474,
  'kJ/mol': 2625.499639,
  eV: 27.211386245988,
  'cm-1': 219474.6313632,
};

export interface EnergyStepNode {
  id: string;
  xIndex: number; // reaction coordinate index (0, 1, 2, ...)
  label: string;
  energy: number; // relative energy in active unit (or raw Hartree converted)
  isTs?: boolean;
  sourceFile?: string;
}

export interface EnergyPathway {
  id: string;
  name: string;
  color: string;
  dashed?: boolean;
  steps: EnergyStepNode[];
}

export interface OriginEnergyExport {
  pathwayName: string;
  safeSlug: string;
  plotTxt: string;
  scatterTxt: string;
}

export function convertHartreeDelta(deltaHa: number, unit: EnergyUnit): number {
  return deltaHa * HA_TO_UNIT[unit];
}

export function convertEnergyUnit(value: number, from: EnergyUnit, to: EnergyUnit): number {
  if (from === to) return value;
  return (value / HA_TO_UNIT[from]) * HA_TO_UNIT[to];
}

export function sanitizeSlug(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[^a-zA-Z0-9_\-\u4e00-\u9fa5]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'pathway';
}

/**
 * Generate Origin-ready `plot.txt` (polyline plateau + connecting segments)
 * and `scatter.txt` (plateau midpoint coordinates + label + value),
 * compatible with the classic Sobereva / PlotEne.py Origin workflow.
 */
export function buildOriginPlotAndScatterTxt(
  pathway: EnergyPathway,
  plateauWidth = 0.42,
  decimals = 2,
): OriginEnergyExport {
  const w = Math.max(0.1, Math.min(0.85, plateauWidth));
  const half = w / 2;
  const sorted = [...pathway.steps].sort((a, b) => a.xIndex - b.xIndex);

  const plotLines: string[] = [
    `# Origin Energy Profile Polyline (${pathway.name})`,
    '# X\tY',
  ];
  const scatterLines: string[] = [
    `# Origin Energy Profile Labels (${pathway.name})`,
    '# X\tY\tLabel\tEnergy',
  ];

  for (const step of sorted) {
    const xLeft = step.xIndex - half;
    const xRight = step.xIndex + half;
    const yStr = step.energy.toFixed(decimals);
    plotLines.push(`${xLeft.toFixed(4)}\t${yStr}`);
    plotLines.push(`${xRight.toFixed(4)}\t${yStr}`);
    const tag = step.isTs && !step.label.toUpperCase().includes('TS')
      ? `${step.label} (TS)`
      : step.label;
    scatterLines.push(`${step.xIndex.toFixed(4)}\t${yStr}\t${tag}\t${yStr}`);
  }

  return {
    pathwayName: pathway.name,
    safeSlug: sanitizeSlug(pathway.name),
    plotTxt: plotLines.join('\n') + '\n',
    scatterTxt: scatterLines.join('\n') + '\n',
  };
}

/**
 * Combine all pathways into a single multi-column Origin tab-separated worksheet
 * (avoids browser multi-download blocking when exporting 3+ pathways at once).
 */
export function buildCombinedOriginWorksheetTxt(
  pathways: EnergyPathway[],
  unit: EnergyUnit,
  plateauWidth = 0.42,
  decimals = 2,
): string {
  const w = Math.max(0.1, Math.min(0.85, plateauWidth));
  const half = w / 2;
  const cols: Array<{ headerX: string; headerY: string; rows: Array<[string, string]> }> = [];
  let maxRows = 0;

  for (const p of pathways) {
    const sorted = [...p.steps].sort((a, b) => a.xIndex - b.xIndex);
    const rows: Array<[string, string]> = [];
    for (const s of sorted) {
      const yStr = s.energy.toFixed(decimals);
      rows.push([(s.xIndex - half).toFixed(4), yStr]);
      rows.push([(s.xIndex + half).toFixed(4), yStr]);
    }
    maxRows = Math.max(maxRows, rows.length);
    cols.push({
      headerX: `X_${sanitizeSlug(p.name)}`,
      headerY: `Y_${sanitizeSlug(p.name)} (${unit})`,
      rows,
    });
  }

  const lines: string[] = [
    `# WaveCraft Combined Origin Energy Profile Worksheet (${pathways.length} pathways, unit: ${unit})`,
    cols.flatMap((c) => [c.headerX, c.headerY]).join('\t'),
  ];
  for (let r = 0; r < maxRows; r++) {
    lines.push(
      cols
        .flatMap((c) => (r < c.rows.length ? c.rows[r] : ['', '']))
        .join('\t'),
    );
  }
  lines.push('');
  lines.push('# --- Plateau Midpoint Labels (for Origin Scatter / Text Label Layer) ---');
  lines.push('Pathway\tX\tY\tLabel\tIsTS');
  for (const p of pathways) {
    const sorted = [...p.steps].sort((a, b) => a.xIndex - b.xIndex);
    for (const s of sorted) {
      lines.push(
        `${p.name}\t${s.xIndex.toFixed(4)}\t${s.energy.toFixed(decimals)}\t${s.label}\t${s.isTs ? 'TS' : ''}`,
      );
    }
  }
  return lines.join('\n') + '\n';
}

export function createDemoEnergyPathways(): EnergyPathway[] {
  return [
    {
      id: 'path-s0',
      name: 'S0 基态路径',
      color: '#0072B2',
      dashed: false,
      steps: [
        { id: 's0-0', xIndex: 0, label: 'R', energy: 0.0 },
        { id: 's0-1', xIndex: 1, label: 'RC', energy: -4.2 },
        { id: 's0-2', xIndex: 2, label: 'TS1', energy: 18.6, isTs: true },
        { id: 's0-3', xIndex: 3, label: 'IM1', energy: 5.4 },
        { id: 's0-4', xIndex: 4, label: 'TS2', energy: 14.1, isTs: true },
        { id: 's0-5', xIndex: 5, label: 'P', energy: -12.8 },
      ],
    },
    {
      id: 'path-s1',
      name: 'S1 激发态路径',
      color: '#D55E00',
      dashed: false,
      steps: [
        { id: 's1-0', xIndex: 0, label: 'R*', energy: 42.5 },
        { id: 's1-2', xIndex: 2, label: 'TS1*', energy: 49.2, isTs: true },
        { id: 's1-3', xIndex: 3, label: 'MECP', energy: 26.8 },
        { id: 's1-5', xIndex: 5, label: 'P*', energy: 18.4 },
      ],
    },
  ];
}
