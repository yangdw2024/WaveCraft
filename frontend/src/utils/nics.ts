import type { Atom3D, BondLink } from '../types/quantum';

export interface RingGeometry {
  atomIndices: number[];
  centroid: [number, number, number];
  normal: [number, number, number];
  bq0: [number, number, number];
  bq1Plus: [number, number, number];
  bq1Minus: [number, number, number];
}

export interface ParsedNicsValue {
  bqIndex: number;
  label: string;
  isoPpm: number;
  nicsPpm: number;
  nicsZzPpm?: number;
}

/** Detect unique simple 5- and 6-membered rings from molecular connectivity. */
export function detectMolecularRings(atoms: Atom3D[], bonds: BondLink[], maxRings = 24): number[][] {
  const heavySet = new Set(atoms.filter((a) => a.symbol !== 'H').map((a) => a.index));
  const adj = new Map<number, number[]>();
  for (const b of bonds) {
    if (!heavySet.has(b.atom1) || !heavySet.has(b.atom2)) continue;
    if (!adj.has(b.atom1)) adj.set(b.atom1, []);
    if (!adj.has(b.atom2)) adj.set(b.atom2, []);
    adj.get(b.atom1)!.push(b.atom2);
    adj.get(b.atom2)!.push(b.atom1);
  }

  const seen = new Set<string>();
  const rings: number[][] = [];
  const startNodes = [...heavySet].sort((a, b) => a - b);

  for (const start of startNodes) {
    if (rings.length >= maxRings) break;
    const dfs = (path: number[]) => {
      if (rings.length >= maxRings) return;
      const cur = path[path.length - 1];
      const nbrs = adj.get(cur) || [];
      for (const nxt of nbrs) {
        if (nxt === start && (path.length === 5 || path.length === 6)) {
          // Reject chorded rings (e.g., fused 4-membered or bridged [2.2.1] outer cycles)
          let hasChord = false;
          for (let i = 0; i < path.length && !hasChord; i++) {
            const ni = adj.get(path[i]) || [];
            for (let j = i + 2; j < path.length; j++) {
              if (i === 0 && j === path.length - 1) continue;
              if (ni.includes(path[j])) {
                hasChord = true;
                break;
              }
            }
          }
          if (hasChord) continue;
          const canon = [...path].sort((a, b) => a - b).join(',');
          if (!seen.has(canon)) {
            seen.add(canon);
            rings.push([...path]);
          }
          continue;
        }
        if (nxt <= start || path.length >= 6 || path.includes(nxt)) continue;
        path.push(nxt);
        dfs(path);
        path.pop();
      }
    };
    dfs([start]);
  }
  return rings;
}

/** Compute exact ring centroid Bq(0) and unit-normal Bq(1)± ghost atom positions (1.0 Å offset). */
export function computeRingNicsPoints(atoms: Atom3D[], atomIndices: number[]): RingGeometry | null {
  const map = new Map(atoms.map((a) => [a.index, a]));
  const pts = atomIndices
    .map((idx) => map.get(idx))
    .filter((a): a is Atom3D => Boolean(a));
  if (pts.length < 3) return null;

  let cx = 0, cy = 0, cz = 0;
  for (const p of pts) {
    cx += p.x;
    cy += p.y;
    cz += p.z;
  }
  cx /= pts.length;
  cy /= pts.length;
  cz /= pts.length;

  // Newell's normal for best-fit orientation regardless of slight non-planarity
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    nx += (a.y - b.y) * (a.z + b.z);
    ny += (a.z - b.z) * (a.x + b.x);
    nz += (a.x - b.x) * (a.y + b.y);
  }
  const nLen = Math.hypot(nx, ny, nz);
  if (nLen < 1e-6) {
    nx = 0; ny = 0; nz = 1;
  } else {
    nx /= nLen; ny /= nLen; nz /= nLen;
  }

  return {
    atomIndices,
    centroid: [cx, cy, cz],
    normal: [nx, ny, nz],
    bq0: [cx, cy, cz],
    bq1Plus: [cx + nx, cy + ny, cz + nz],
    bq1Minus: [cx - nx, cy - ny, cz - nz],
  };
}

export function buildGaussianNicsGjf(
  atoms: Atom3D[],
  rings: RingGeometry[],
  charge = 0,
  multiplicity = 1,
  level = 'B3LYP/6-311+G(d,p)',
  title = 'WaveCraft NICS(0)/NICS(1) GIAO',
): string {
  const lines = [
    '%nprocshared=8',
    '%mem=8GB',
    `#p ${level} NMR=GIAO`,
    '',
    title,
    '',
    `${charge} ${multiplicity}`,
  ];
  for (const a of atoms) {
    lines.push(`${a.symbol.padEnd(3)} ${a.x.toFixed(6).padStart(12)} ${a.y.toFixed(6).padStart(12)} ${a.z.toFixed(6).padStart(12)}`);
  }
  for (const r of rings) {
    lines.push(`Bq  ${r.bq0[0].toFixed(6).padStart(12)} ${r.bq0[1].toFixed(6).padStart(12)} ${r.bq0[2].toFixed(6).padStart(12)}`);
    lines.push(`Bq  ${r.bq1Plus[0].toFixed(6).padStart(12)} ${r.bq1Plus[1].toFixed(6).padStart(12)} ${r.bq1Plus[2].toFixed(6).padStart(12)}`);
  }
  lines.push('', '');
  return lines.join('\n');
}

export function buildOrcaNicsInp(
  atoms: Atom3D[],
  rings: RingGeometry[],
  charge = 0,
  multiplicity = 1,
  level = 'B3LYP def2-TZVP',
): string {
  const lines = [
    `! ${level} NMR TightSCF`,
    '%pal nprocs 8 end',
    `* xyz ${charge} ${multiplicity}`,
  ];
  for (const a of atoms) {
    lines.push(`${a.symbol.padEnd(3)} ${a.x.toFixed(6).padStart(12)} ${a.y.toFixed(6).padStart(12)} ${a.z.toFixed(6).padStart(12)}`);
  }
  for (const r of rings) {
    lines.push(`H:  ${r.bq0[0].toFixed(6).padStart(12)} ${r.bq0[1].toFixed(6).padStart(12)} ${r.bq0[2].toFixed(6).padStart(12)} # Bq(0)`);
    lines.push(`H:  ${r.bq1Plus[0].toFixed(6).padStart(12)} ${r.bq1Plus[1].toFixed(6).padStart(12)} ${r.bq1Plus[2].toFixed(6).padStart(12)} # Bq(1)`);
  }
  lines.push('*', '');
  return lines.join('\n');
}

/**
 * Parse real Gaussian GIAO NMR shielding tensors on ghost `Bq` atoms.
 * Returns exact NICS = -sigma_iso and NICS_zz = -sigma_proj (projected along ring normal when provided).
 */
export function parseGaussianNicsLog(
  logText: string,
  ringNormals?: [number, number, number][],
): ParsedNicsValue[] {
  const out: ParsedNicsValue[] = [];
  const blockRe =
    /^\s*(\d+)\s+Bq\s+Isotropic\s*=\s*([-+\d.]+)\s+Anisotropy\s*=\s*[-+\d.]+\s*\r?\n\s*XX=\s*([-+\d.]+)\s+YX=\s*([-+\d.]+)\s+ZX=\s*([-+\d.]+)\s*\r?\n\s*XY=\s*([-+\d.]+)\s+YY=\s*([-+\d.]+)\s+ZY=\s*([-+\d.]+)\s*\r?\n\s*XZ=\s*([-+\d.]+)\s+YZ=\s*([-+\d.]+)\s+ZZ=\s*([-+\d.]+)/gm;

  let m: RegExpExecArray | null;
  let bqOrder = 0;
  while ((m = blockRe.exec(logText)) !== null) {
    const idx = parseInt(m[1], 10);
    const iso = parseFloat(m[2]);
    const xx = parseFloat(m[3]);
    const yx = parseFloat(m[4]);
    const zx = parseFloat(m[5]);
    const xy = parseFloat(m[6]);
    const yy = parseFloat(m[7]);
    const zy = parseFloat(m[8]);
    const xz = parseFloat(m[9]);
    const yz = parseFloat(m[10]);
    const zz = parseFloat(m[11]);

    const ringIdx = Math.floor(bqOrder / 2);
    const isOne = bqOrder % 2 === 1;
    const n = ringNormals?.[ringIdx] || [0, 0, 1];
    // Symmetric projection n^T * sigma * n
    const proj =
      n[0] * (xx * n[0] + xy * n[1] + xz * n[2]) +
      n[1] * (yx * n[0] + yy * n[1] + yz * n[2]) +
      n[2] * (zx * n[0] + zy * n[1] + zz * n[2]);

    out.push({
      bqIndex: idx,
      label: isOne ? `R${ringIdx + 1} NICS(1)` : `R${ringIdx + 1} NICS(0)`,
      isoPpm: iso,
      nicsPpm: -iso,
      nicsZzPpm: -proj,
    });
    bqOrder += 1;
  }
  if (out.length > 0) return out;

  // Fallback: ORCA 5/6 NMR output (ghost `H:` atoms printed in `CHEMICAL SHIELDINGS (ppm)`)
  // Parse ghost atom indices from the echoed input (`H: ...`) or `Total shielding tensor (ppm)` blocks.
  const ghostIndices = new Set<number>();
  const inputCoordRe = /^\|\s*\d+>\s*([A-Za-z]{1,2}:?)\s+[-+\d.]+\s+[-+\d.]+\s+[-+\d.]+/gm;
  let atomOrder = 0;
  let cm: RegExpExecArray | null;
  while ((cm = inputCoordRe.exec(logText)) !== null) {
    if (cm[1].endsWith(':')) ghostIndices.add(atomOrder);
    atomOrder += 1;
  }

  const orcaTensorRe =
    /Nucleus\s+(\d+)[A-Za-z]+\s*:[\s\S]*?Total shielding tensor \(ppm\)\s*:\s*\r?\n\s*([-+\d.]+)\s+([-+\d.]+)\s+([-+\d.]+)\s*\r?\n\s*([-+\d.]+)\s+([-+\d.]+)\s+([-+\d.]+)\s*\r?\n\s*([-+\d.]+)\s+([-+\d.]+)\s+([-+\d.]+)[\s\S]*?Total\s+[-+\d.]+\s+[-+\d.]+\s+[-+\d.]+\s+iso\s*=\s*([-+\d.]+)/g;
  let om: RegExpExecArray | null;
  while ((om = orcaTensorRe.exec(logText)) !== null) {
    const idx = parseInt(om[1], 10);
    if (ghostIndices.size > 0 && !ghostIndices.has(idx)) continue;
    const xx = parseFloat(om[2]), xy = parseFloat(om[3]), xz = parseFloat(om[4]);
    const yx = parseFloat(om[5]), yy = parseFloat(om[6]), yz = parseFloat(om[7]);
    const zx = parseFloat(om[8]), zy = parseFloat(om[9]), zz = parseFloat(om[10]);
    const iso = parseFloat(om[11]);

    const ringIdx = Math.floor(bqOrder / 2);
    const isOne = bqOrder % 2 === 1;
    const n = ringNormals?.[ringIdx] || [0, 0, 1];
    const proj =
      n[0] * (xx * n[0] + xy * n[1] + xz * n[2]) +
      n[1] * (yx * n[0] + yy * n[1] + yz * n[2]) +
      n[2] * (zx * n[0] + zy * n[1] + zz * n[2]);

    out.push({
      bqIndex: idx,
      label: isOne ? `R${ringIdx + 1} NICS(1)` : `R${ringIdx + 1} NICS(0)`,
      isoPpm: iso,
      nicsPpm: -iso,
      nicsZzPpm: -proj,
    });
    bqOrder += 1;
  }
  return out;
}
