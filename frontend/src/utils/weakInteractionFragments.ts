import type { FragmentStyleSpec } from '../components/Molecule3DCanvas';

export const DEFAULT_FRAG_COLORS = [
  '#38bdf8',
  '#fb7185',
  '#34d399',
  '#fbbf24',
  '#a78bfa',
  '#f97316',
  '#22d3ee',
  '#e879f9',
] as const;

export interface FragmentStyleEntry {
  color: string;
  tint: boolean;
  opacity: number;
}

export function defaultFragmentStyle(index: number): FragmentStyleEntry {
  return {
    color: DEFAULT_FRAG_COLORS[index % DEFAULT_FRAG_COLORS.length],
    tint: false,
    opacity: 1.0,
  };
}

export function parseFragmentRaw(raw: string): string[] {
  return raw
    .split(/[;|\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Keeps at least 2 style slots so single-fragment input (e.g. `1-14` paired with
 * implicit complement `c`) never discards Fragment 2's tint/opacity settings.
 */
export function syncFragmentStylesForList(
  prev: FragmentStyleEntry[],
  nextListLength: number
): FragmentStyleEntry[] {
  const count = Math.max(2, nextListLength);
  return Array.from({ length: count }, (_, i) => prev[i] || defaultFragmentStyle(i));
}

export function enableDistinctFragmentTint(
  prev: FragmentStyleEntry[],
  activeFragments: string[],
  fragmentList: string[]
): { nextList: string[]; nextStyles: FragmentStyleEntry[] } {
  const nextList =
    activeFragments.length >= 2 && fragmentList.length < activeFragments.length
      ? [...activeFragments]
      : fragmentList;
  const count = Math.max(2, activeFragments.length >= 2 ? activeFragments.length : nextList.length);
  const nextStyles = Array.from({ length: count }, (_, i) => ({
    color: prev[i]?.color || DEFAULT_FRAG_COLORS[i % DEFAULT_FRAG_COLORS.length],
    tint: true,
    opacity: prev[i]?.opacity ?? 1.0,
  }));
  return { nextList, nextStyles };
}

export function expandFragmentAtomExpr(expr: string, totalAtoms: number): number[] {
  const res: number[] = [];
  for (const tok of expr.split(/[\s,]+/).filter(Boolean)) {
    const mRange = /^(\d+)-(\d+)$/.exec(tok);
    const mSingle = /^(\d+)$/.exec(tok);
    if (mRange) {
      const a = Number(mRange[1]);
      const b = Number(mRange[2]);
      if (a >= 1 && b >= a && b <= totalAtoms) {
        for (let k = a; k <= b; k++) res.push(k);
      }
    } else if (mSingle) {
      const a = Number(mSingle[1]);
      if (a >= 1 && a <= totalAtoms) res.push(a);
    }
  }
  return res;
}

export function computeFragmentStyleSpecs(
  totalAtoms: number,
  activeFragments: string[],
  fragStyles: FragmentStyleEntry[],
  isIgm: boolean
): FragmentStyleSpec[] {
  if (totalAtoms <= 0 || activeFragments.length === 0 || !isIgm) return [];
  const used = new Set<number>();
  const specs: FragmentStyleSpec[] = [];
  const compIdx = activeFragments.findIndex((f) => f.toLowerCase() === 'c');

  activeFragments.forEach((expr, fi) => {
    const low = expr.toLowerCase();
    if (low === 'c' || low === 'a') return;
    const ids = expandFragmentAtomExpr(expr, totalAtoms);
    ids.forEach((id) => used.add(id));
    const st = fragStyles[fi] || defaultFragmentStyle(fi);
    if (ids.length > 0 && (st.tint || st.opacity < 0.999)) {
      specs.push({ atomIndices: ids, color: st.tint ? st.color : null, opacity: st.opacity });
    }
  });

  if (used.size > 0) {
    const compIds: number[] = [];
    for (let i = 1; i <= totalAtoms; i++) {
      if (!used.has(i)) compIds.push(i);
    }
    if (compIds.length > 0) {
      const styleIdx = compIdx >= 0 ? compIdx : activeFragments.length === 1 ? 1 : -1;
      if (styleIdx >= 0) {
        const st = fragStyles[styleIdx] || defaultFragmentStyle(styleIdx);
        if (st.tint || st.opacity < 0.999) {
          specs.push({
            atomIndices: compIds,
            color: st.tint ? st.color : null,
            opacity: st.opacity,
          });
        }
      }
    }
  }

  return specs;
}
