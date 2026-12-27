import React, { useMemo, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import type { MoleculeInspection } from '../../types/quantum';
import { ExportToolbar } from '../../components/ExportToolbar';
import { ResizablePanel } from '../../components/ResizablePanel';

export interface GeometryTablesData {
  lengths: { atoms: [number, number]; label: string; length: number; order: number }[];
  angles: { atoms: [number, number, number]; label: string; angle: number }[];
  dihedrals: { atoms: [number, number, number, number]; label: string; dihedral: number }[];
}

export function useGeometryTables(inspection: MoleculeInspection | null): GeometryTablesData {
  return useMemo(() => {
    const atoms = inspection?.atoms || [];
    const covBonds = inspection?.bonds || [];
    const atomById = new Map(atoms.map((a) => [a.index, a]));
    const adj = new Map<number, number[]>();
    for (const b of covBonds) {
      if (!adj.has(b.atom1)) adj.set(b.atom1, []);
      if (!adj.has(b.atom2)) adj.set(b.atom2, []);
      adj.get(b.atom1)!.push(b.atom2);
      adj.get(b.atom2)!.push(b.atom1);
    }

    const lengths = covBonds.map((b) => ({
      atoms: [b.atom1, b.atom2] as [number, number],
      label: `${b.symbol1}${b.atom1}—${b.symbol2}${b.atom2}`,
      length: b.length,
      order: b.order,
    }));

    const angles: { atoms: [number, number, number]; label: string; angle: number }[] = [];
    for (const [centerIdx, nbrs] of adj.entries()) {
      const c = atomById.get(centerIdx);
      if (!c) continue;
      for (let i = 0; i < nbrs.length; i++) {
        for (let j = i + 1; j < nbrs.length; j++) {
          const a = atomById.get(nbrs[i]);
          const b = atomById.get(nbrs[j]);
          if (!a || !b) continue;
          const v1x = a.x - c.x,
            v1y = a.y - c.y,
            v1z = a.z - c.z;
          const v2x = b.x - c.x,
            v2y = b.y - c.y,
            v2z = b.z - c.z;
          const n1 = Math.hypot(v1x, v1y, v1z);
          const n2 = Math.hypot(v2x, v2y, v2z);
          if (n1 < 1e-6 || n2 < 1e-6) continue;
          const cosT = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y + v1z * v2z) / (n1 * n2)));
          angles.push({
            atoms: [a.index, c.index, b.index],
            label: `${a.symbol}${a.index}–${c.symbol}${c.index}–${b.symbol}${b.index}`,
            angle: (Math.acos(cosT) * 180) / Math.PI,
          });
          if (angles.length >= 600) break;
        }
        if (angles.length >= 600) break;
      }
      if (angles.length >= 600) break;
    }

    const dihedrals: { atoms: [number, number, number, number]; label: string; dihedral: number }[] =
      [];
    for (const bond of covBonds) {
      const b = atomById.get(bond.atom1);
      const c = atomById.get(bond.atom2);
      if (!b || !c) continue;
      const bNbrs = (adj.get(b.index) || []).filter((x) => x !== c.index);
      const cNbrs = (adj.get(c.index) || []).filter((x) => x !== b.index);
      for (const aIdx of bNbrs) {
        const a = atomById.get(aIdx);
        if (!a) continue;
        for (const dIdx of cNbrs) {
          if (dIdx === aIdx) continue;
          const d = atomById.get(dIdx);
          if (!d) continue;
          const b1x = b.x - a.x,
            b1y = b.y - a.y,
            b1z = b.z - a.z;
          const b2x = c.x - b.x,
            b2y = c.y - b.y,
            b2z = c.z - b.z;
          const b3x = d.x - c.x,
            b3y = d.y - c.y,
            b3z = d.z - c.z;
          const b2n = Math.hypot(b2x, b2y, b2z);
          if (b2n < 1e-6) continue;
          const u2x = b2x / b2n,
            u2y = b2y / b2n,
            u2z = b2z / b2n;
          const n1x = b1y * u2z - b1z * u2y;
          const n1y = b1z * u2x - b1x * u2z;
          const n1z = b1x * u2y - b1y * u2x;
          const n2x = u2y * b3z - u2z * b3y;
          const n2y = u2z * b3x - u2x * b3z;
          const n2z = u2x * b3y - u2y * b3x;
          const m1x = n1y * n2z - n1z * n2y;
          const m1y = n1z * n2x - n1x * n2z;
          const m1z = n1x * n2y - n1y * n2x;
          const deg =
            (Math.atan2(
              m1x * u2x + m1y * u2y + m1z * u2z,
              n1x * n2x + n1y * n2y + n1z * n2z
            ) *
              180) /
            Math.PI;
          dihedrals.push({
            atoms: [a.index, b.index, c.index, d.index],
            label: `${a.symbol}${a.index}–${b.symbol}${b.index}–${c.symbol}${c.index}–${d.symbol}${d.index}`,
            dihedral: deg,
          });
          if (dihedrals.length >= 600) break;
        }
        if (dihedrals.length >= 600) break;
      }
      if (dihedrals.length >= 600) break;
    }
    return { lengths, angles, dihedrals };
  }, [inspection]);
}

export const StructureGeometryPanel: React.FC<{
  inspection: MoleculeInspection | null;
  geometryTables: GeometryTablesData;
  highlightedAtoms: number[];
  onSelectHighlight: (atoms: number[], label: string) => void;
}> = ({ inspection, geometryTables, highlightedAtoms, onSelectHighlight }) => {
  const [geomTab, setGeomTab] = useState<'lengths' | 'angles' | 'dihedrals'>('lengths');

  return (
    <ResizablePanel
      storageKey="structure_geom_table"
      defaultHeight={260}
      minHeight={160}
      header={
        <div className="flex items-center justify-between gap-2 w-full flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            {(
              [
                ['lengths', `键长 (${geometryTables.lengths.length})`],
                ['angles', `键角 (${geometryTables.angles.length})`],
                ['dihedrals', `二面角 (${geometryTables.dihedrals.length})`],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setGeomTab(k)}
                className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                  geomTab === k
                    ? 'bg-sky-500/20 border border-sky-400/50 text-sky-200'
                    : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {lbl}
              </button>
            ))}
            {highlightedAtoms.length > 0 && (
              <button
                type="button"
                onClick={() => onSelectHighlight([], '')}
                className="px-2 py-0.5 rounded-lg text-[10px] bg-amber-500/15 border border-amber-400/40 text-amber-200 hover:bg-amber-500/25 cursor-pointer"
              >
                清除 3D 高亮
              </button>
            )}
          </div>
          <ExportToolbar
            title={`${inspection?.file_name || 'molecule'}_${geomTab}`}
            rows={
              geomTab === 'lengths'
                ? geometryTables.lengths.map((r) => ({
                    化学键: r.label,
                    键长_Angstrom: Number(r.length.toFixed(4)),
                    推测键级: r.order,
                  }))
                : geomTab === 'angles'
                  ? geometryTables.angles.map((r) => ({
                      键角三原子: r.label,
                      角度_deg: Number(r.angle.toFixed(2)),
                    }))
                  : geometryTables.dihedrals.map((r) => ({
                      二面角四原子: r.label,
                      二面角_deg: Number(r.dihedral.toFixed(2)),
                    }))
            }
          />
        </div>
      }
      bodyClassName="p-3"
    >
      {geomTab === 'lengths' && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2">
          {geometryTables.lengths.map((r, i) => {
            const active =
              highlightedAtoms.length === 2 &&
              highlightedAtoms[0] === r.atoms[0] &&
              highlightedAtoms[1] === r.atoms[1];
            return (
              <button
                key={i}
                type="button"
                onClick={() =>
                  onSelectHighlight(r.atoms, `键长 ${r.label} = ${r.length.toFixed(4)} Å`)
                }
                className={`px-2.5 py-2 rounded-xl border text-xs flex items-center justify-between cursor-pointer transition ${
                  active
                    ? 'bg-amber-500/20 border-amber-400 text-amber-100 ring-1 ring-amber-400/50'
                    : 'bg-slate-900/70 border-slate-800 hover:border-sky-400/50 text-slate-300'
                }`}
              >
                <span className="font-mono truncate">{r.label}</span>
                <span className="text-sky-300 font-mono font-semibold shrink-0 ml-1">
                  {r.length.toFixed(3)} Å
                </span>
              </button>
            );
          })}
        </div>
      )}

      {geomTab === 'angles' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {geometryTables.angles.map((r, i) => {
            const active =
              highlightedAtoms.length === 3 &&
              highlightedAtoms[0] === r.atoms[0] &&
              highlightedAtoms[1] === r.atoms[1] &&
              highlightedAtoms[2] === r.atoms[2];
            return (
              <button
                key={i}
                type="button"
                onClick={() =>
                  onSelectHighlight(r.atoms, `键角 ∠(${r.label}) = ${r.angle.toFixed(2)}°`)
                }
                className={`px-2.5 py-2 rounded-xl border text-xs flex items-center justify-between cursor-pointer transition ${
                  active
                    ? 'bg-amber-500/20 border-amber-400 text-amber-100 ring-1 ring-amber-400/50'
                    : 'bg-slate-900/70 border-slate-800 hover:border-emerald-400/50 text-slate-300'
                }`}
              >
                <span className="font-mono truncate">{r.label}</span>
                <span className="text-emerald-300 font-mono font-semibold shrink-0 ml-1">
                  {r.angle.toFixed(2)}°
                </span>
              </button>
            );
          })}
        </div>
      )}

      {geomTab === 'dihedrals' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {geometryTables.dihedrals.map((r, i) => {
            const active =
              highlightedAtoms.length === 4 &&
              highlightedAtoms[0] === r.atoms[0] &&
              highlightedAtoms[1] === r.atoms[1] &&
              highlightedAtoms[2] === r.atoms[2] &&
              highlightedAtoms[3] === r.atoms[3];
            return (
              <button
                key={i}
                type="button"
                onClick={() =>
                  onSelectHighlight(r.atoms, `二面角 φ(${r.label}) = ${r.dihedral.toFixed(2)}°`)
                }
                className={`px-2.5 py-2 rounded-xl border text-xs flex items-center justify-between cursor-pointer transition ${
                  active
                    ? 'bg-amber-500/20 border-amber-400 text-amber-100 ring-1 ring-amber-400/50'
                    : 'bg-slate-900/70 border-slate-800 hover:border-violet-400/50 text-slate-300'
                }`}
              >
                <span className="font-mono truncate">{r.label}</span>
                <span className="text-violet-300 font-mono font-semibold shrink-0 ml-1">
                  {r.dihedral.toFixed(2)}°
                </span>
              </button>
            );
          })}
        </div>
      )}
    </ResizablePanel>
  );
};

export const AtomCoordinatesPanel: React.FC<{
  inspection: MoleculeInspection | null;
  highlightedAtoms: number[];
  onSelectHighlight: (atoms: number[], label: string) => void;
}> = ({ inspection, highlightedAtoms, onSelectHighlight }) => {
  const [copiedXyz, setCopiedXyz] = useState(false);

  const handleDownloadXyz = () => {
    const atoms = inspection?.atoms || [];
    if (!atoms.length) return;
    const lines = [
      String(atoms.length),
      `${inspection?.file_name || 'molecule'} exported by WaveCraft (Angstrom)`,
      ...atoms.map(
        (a) =>
          `${a.symbol.padEnd(4, ' ')} ${a.x.toFixed(6).padStart(13, ' ')} ${a.y.toFixed(6).padStart(13, ' ')} ${a.z.toFixed(6).padStart(13, ' ')}`
      ),
    ];
    const blob = new Blob([lines.join('\n') + '\n'], { type: 'chemical/x-xyz;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const base = (inspection?.file_name || 'molecule').replace(/\.[^.]+$/, '');
    a.download = `${base}_coords.xyz`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyXyz = async () => {
    if (!inspection?.atoms?.length) return;
    const body = inspection.atoms
      .map(
        (a) =>
          `${a.symbol.padEnd(4, ' ')} ${a.x.toFixed(6).padStart(13, ' ')} ${a.y.toFixed(6).padStart(13, ' ')} ${a.z.toFixed(6).padStart(13, ' ')}`
      )
      .join('\n');
    try {
      await navigator.clipboard.writeText(body);
      setCopiedXyz(true);
      setTimeout(() => setCopiedXyz(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <ResizablePanel
      storageKey="structure_atom_coords"
      defaultHeight={380}
      minHeight={180}
      header={
        <div className="flex items-center justify-between gap-2 w-full flex-wrap">
          <h3 className="text-xs font-bold text-slate-200 uppercase tracking-wider">
            笛卡尔原子坐标 (Å) · {inspection?.atoms.length || 0} 原子
          </h3>
          <div className="flex items-center gap-1.5 flex-wrap">
            {inspection && inspection.atoms.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleDownloadXyz}
                  title="导出标准 .xyz 分子坐标文件（可直接导入 GaussView/VMD/ORCA/Multiwfn）"
                  className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-400/40 font-semibold transition cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>.xyz</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyXyz}
                  title="复制纯笛卡尔坐标块（可直接粘贴进 Gaussian .gjf / ORCA .inp）"
                  className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] bg-slate-800/90 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition cursor-pointer"
                >
                  {copiedXyz ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedXyz ? '已复制坐标' : '复制坐标'}</span>
                </button>
              </>
            )}
            <ExportToolbar
              title={`${inspection?.file_name || 'molecule'}_xyz_coords`}
              rows={inspection?.atoms.map((a) => ({
                序号: a.index,
                元素: a.symbol,
                X_A: Number(a.x.toFixed(6)),
                Y_A: Number(a.y.toFixed(6)),
                Z_A: Number(a.z.toFixed(6)),
              }))}
            />
          </div>
        </div>
      }
    >
      <table className="w-full text-xs font-mono">
        <thead className="bg-slate-900/95 text-slate-400 sticky top-0 z-10">
          <tr>
            <th className="py-1.5 px-2 text-left">#</th>
            <th className="py-1.5 px-2 text-left">元素</th>
            <th className="py-1.5 px-2 text-right">X</th>
            <th className="py-1.5 px-2 text-right">Y</th>
            <th className="py-1.5 px-2 text-right">Z</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-800/60">
          {(inspection?.atoms || []).map((a) => {
            const isSel = highlightedAtoms.length === 1 && highlightedAtoms[0] === a.index;
            return (
              <tr
                key={a.index}
                onClick={() =>
                  onSelectHighlight(
                    [a.index],
                    `原子 #${a.index} ${a.symbol} (${a.x.toFixed(4)}, ${a.y.toFixed(4)}, ${a.z.toFixed(4)} Å)`
                  )
                }
                className={`cursor-pointer transition ${
                  isSel ? 'bg-amber-500/20 text-amber-100' : 'hover:bg-slate-800/50'
                }`}
              >
                <td className="py-1 px-2 text-slate-400">{a.index}</td>
                <td className="py-1 px-2 font-semibold text-sky-300">{a.symbol}</td>
                <td className="py-1 px-2 text-right">{a.x.toFixed(4)}</td>
                <td className="py-1 px-2 text-right">{a.y.toFixed(4)}</td>
                <td className="py-1 px-2 text-right">{a.z.toFixed(4)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </ResizablePanel>
  );
};
