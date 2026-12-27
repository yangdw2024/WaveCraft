import React, { useMemo, useState } from 'react';
import { BarChart3, Layers, Link2, Loader2, Play, Zap } from 'lucide-react';
import { api } from '../../api/client';
import { isAbortError, useAbortableRequest } from '../../hooks/useAbortableRequest';
import type {
  BondOrderEntry,
  ChargeEntry,
  MoleculeInspection,
  OrbitalCompositionEntry,
} from '../../types/quantum';
import { Molecule3DCanvas } from '../../components/Molecule3DCanvas';
import {
  BondOrderBarChart,
  ChargeBarChart,
  OrbitalLadderChart,
} from '../../components/ScientificChart';
import { MultiMolMetricBarChart, type ComparisonBarItem } from '../../components/MiniCharts';
import { ExportToolbar } from '../../components/ExportToolbar';
import { MultiMolEnergyDiagram } from '../../components/MultiMolEnergyDiagram';
import { ResizableSplitPane } from '../../components/ResizableSplitPane';
import { ResizablePanel } from '../../components/ResizablePanel';
import { CapabilityNotice } from '../../components/CapabilityNotice';


const BOND_METHODS = [
  'Mayer 键级',
  'Wiberg 键级 (Lowdin 基)',
  'Fuzzy 键级 (FBO)',
  'Laplacian 键级 (LBO)',
  'Mulliken 键级',
  'IBSI 本征键强指数',
  '占据扰动 Mayer 键级',
];

function parseAtomIdx(label: string): number | null {
  const m = /^(\d+)/.exec(label.trim());
  return m ? parseInt(m[1], 10) : null;
}

export const BondOrderWorkspace: React.FC<{
  inspection: MoleculeInspection | null;
}> = ({ inspection }) => {
  const [method, setMethod] = useState('Mayer 键级');
  const [bonds, setBonds] = useState<BondOrderEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [stdout, setStdout] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [durationMs, setDurationMs] = useState<number | null>(null);
  const [geomTab, setGeomTab] = useState<'orders' | 'lengths' | 'angles' | 'dihedrals'>('lengths');
  const [highlightedAtoms, setHighlightedAtoms] = useState<number[]>([]);
  const [highlightLabel, setHighlightLabel] = useState<string>('');
  const [bondCompareItems, setBondCompareItems] = useState<ComparisonBarItem[]>([]);

  // Compute all covalent bond lengths, bond angles (i-j-k), and dihedrals (i-j-k-l) from current structure
  const geometryTables = useMemo(() => {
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
      label: `${b.symbol1}${b.atom1} – ${b.symbol2}${b.atom2}`,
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
          const v1x = a.x - c.x, v1y = a.y - c.y, v1z = a.z - c.z;
          const v2x = b.x - c.x, v2y = b.y - c.y, v2z = b.z - c.z;
          const n1 = Math.hypot(v1x, v1y, v1z);
          const n2 = Math.hypot(v2x, v2y, v2z);
          if (n1 < 1e-6 || n2 < 1e-6) continue;
          const cosT = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y + v1z * v2z) / (n1 * n2)));
          const deg = (Math.acos(cosT) * 180) / Math.PI;
          angles.push({
            atoms: [a.index, c.index, b.index],
            label: `${a.symbol}${a.index}–${c.symbol}${c.index}–${b.symbol}${b.index}`,
            angle: deg,
          });
          if (angles.length >= 600) break;
        }
        if (angles.length >= 600) break;
      }
      if (angles.length >= 600) break;
    }

    const dihedrals: { atoms: [number, number, number, number]; label: string; dihedral: number }[] = [];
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
          const b1x = b.x - a.x, b1y = b.y - a.y, b1z = b.z - a.z;
          const b2x = c.x - b.x, b2y = c.y - b.y, b2z = c.z - b.z;
          const b3x = d.x - c.x, b3y = d.y - c.y, b3z = d.z - c.z;
          const b2n = Math.hypot(b2x, b2y, b2z);
          if (b2n < 1e-6) continue;
          const u2x = b2x / b2n, u2y = b2y / b2n, u2z = b2z / b2n;
          const n1x = b1y * u2z - b1z * u2y;
          const n1y = b1z * u2x - b1x * u2z;
          const n1z = b1x * u2y - b1y * u2x;
          const n2x = u2y * b3z - u2z * b3y;
          const n2y = u2z * b3x - u2x * b3z;
          const n2z = u2x * b3y - u2y * b3x;
          const m1x = n1y * n2z - n1z * n2y;
          const m1y = n1z * n2x - n1x * n2z;
          const m1z = n1x * n2y - n1y * n2x;
          const sinP = m1x * u2x + m1y * u2y + m1z * u2z;
          const cosP = n1x * n2x + n1y * n2y + n1z * n2z;
          const deg = (Math.atan2(sinP, cosP) * 180) / Math.PI;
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

  const { nextSignal } = useAbortableRequest();

  const runBonds = async () => {
    if (!inspection?.file_path) return;
    const signal = nextSignal();
    setBusy(true);
    setError(null);
    try {
      const res = await api.calculateBondOrders(inspection.file_path, method, signal);
      if (signal.aborted) return;
      setBonds(res.bond_orders);
      setGeomTab('orders');
      setStdout(res.stdout);
      setDurationMs(res.duration_ms);
    } catch (e: unknown) {
      if (signal.aborted || isAbortError(e)) return;
      setError((e instanceof Error ? e.message : String(e)) || '键级计算失败');
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <CapabilityNotice
        inspection={inspection}
        needs={['bonds']}
        title="当前文件不含完整波函数：键级（Mayer/Wiberg/Fuzzy/IBSI）计算不可用（几何键长/键角/二面角仍可查看）"
      />
      <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Link2 className="w-4 h-4 text-cyan-400" />
          <select
            value={method}
            onChange={(e) => setMethod(e.target.value)}
            className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 min-w-[220px]"
          >
            {BOND_METHODS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <button
            disabled={busy || !inspection}
            onClick={runBonds}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-sky-500 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            <span>计算键级</span>
          </button>
        </div>

        <div className="flex items-center gap-3">
          {durationMs !== null && (
            <span className="text-xs font-mono text-emerald-300">
              {(durationMs / 1000).toFixed(2)}s · {bonds.length} 对成键
            </span>
          )}
          <ExportToolbar
            title={`${inspection?.file_name || 'mol'}_bond_orders`}
            rows={bonds}
            rawText={stdout}
          />
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {error}
        </div>
      )}

      <ResizableSplitPane
        storageKey="bond_order_workspace"
        defaultSplit={52}
        left={
          <div className="space-y-4">
            <Molecule3DCanvas
              atoms={inspection?.atoms || []}
              bonds={inspection?.bonds || []}
              bondOrders={bonds}
              highlightedAtoms={highlightedAtoms}
              highlightLabel={highlightLabel}
              title={`3D 键级与几何联动可视化 (${method})`}
              heightClass="h-[460px]"
            />
          </div>
        }
        right={
          <div className="space-y-4">
            <div className="glass-panel rounded-2xl p-4 space-y-2.5">
              {bonds.length > 0 ? (
                <>
                  <BondOrderBarChart bonds={bonds} method={method} />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        const top = [...bonds].sort((a, b) => b.bond_order - a.bond_order)[0];
                        if (!top) return;
                        const mol = (inspection?.file_name || 'mol').replace(/\.[^.]+$/, '');
                        const id = `${mol}_${top.atom1}_${top.atom2}_${method}`;
                        setBondCompareItems((prev) =>
                          prev.some((x) => x.id === id)
                            ? prev
                            : [...prev, { id, label: mol, value: top.bond_order, sublabel: `${top.atom1}-${top.atom2}` }],
                        );
                      }}
                      className="px-2.5 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 text-[11px] font-semibold cursor-pointer"
                    >
                      + 加入关键键级对比
                    </button>
                  </div>
                </>
              ) : (
                <div className="h-[260px] flex items-center justify-center text-xs text-slate-500">
                  点击「计算键级」解析化学键级矩阵
                </div>
              )}
              {bondCompareItems.length > 0 && (
                <MultiMolMetricBarChart
                  title="多分子最大/关键键级对比"
                  unit={method}
                  items={bondCompareItems}
                  onRemove={(id) => setBondCompareItems((prev) => prev.filter((x) => x.id !== id))}
                  onClear={() => setBondCompareItems([])}
                />
              )}
            </div>

            <div className="glass-panel rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1 flex-wrap">
                  {(
                    [
                      ['lengths', `键长 (${geometryTables.lengths.length})`],
                      ['angles', `键角 (${geometryTables.angles.length})`],
                      ['dihedrals', `二面角 (${geometryTables.dihedrals.length})`],
                      ['orders', `键级 (${bonds.length})`],
                    ] as const
                  ).map(([tabKey, tabLabel]) => (
                    <button
                      key={tabKey}
                      type="button"
                      onClick={() => setGeomTab(tabKey)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                        geomTab === tabKey
                          ? 'bg-cyan-500/20 border border-cyan-400/50 text-cyan-200'
                          : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {tabLabel}
                    </button>
                  ))}
                  {highlightedAtoms.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setHighlightedAtoms([]);
                        setHighlightLabel('');
                      }}
                      className="px-2 py-1 rounded-lg text-[10px] bg-amber-500/15 border border-amber-400/40 text-amber-200 hover:bg-amber-500/25 cursor-pointer"
                    >
                      清除 3D 高亮
                    </button>
                  )}
                </div>
                <ExportToolbar
                  title={`${inspection?.file_name || 'mol'}_${geomTab}_table`}
                  rows={
                    geomTab === 'orders'
                      ? bonds.map((b) => ({
                          原子1: b.atom1,
                          原子2: b.atom2,
                          键级值: Number(b.bond_order.toFixed(5)),
                        }))
                      : geomTab === 'lengths'
                        ? geometryTables.lengths.map((r) => ({
                            化学键: r.label,
                            键长_A: Number(r.length.toFixed(4)),
                            推定键级: r.order,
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
              <div className="text-[11px] text-slate-400">
                点击任意表格行即可在左侧 3D 结构中同步高亮对应的 2 / 3 / 4 个原子与键角/二面角。
              </div>
              <div className="min-h-[160px] max-h-[65vh] resize-y overflow-y-auto rounded-xl border border-slate-800">
                {geomTab === 'orders' && (
                  <table className="w-full text-xs font-mono">
                    <thead className="bg-slate-900 text-slate-400 sticky top-0">
                      <tr>
                        <th className="py-2 px-3 text-left">原子 1</th>
                        <th className="py-2 px-3 text-left">原子 2</th>
                        <th className="py-2 px-3 text-right">键级值</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {bonds.map((b, i) => {
                        const i1 = parseAtomIdx(b.atom1);
                        const i2 = parseAtomIdx(b.atom2);
                        const isSel =
                          i1 !== null &&
                          i2 !== null &&
                          highlightedAtoms.length === 2 &&
                          highlightedAtoms[0] === i1 &&
                          highlightedAtoms[1] === i2;
                        return (
                          <tr
                            key={i}
                            onClick={() => {
                              if (i1 !== null && i2 !== null) {
                                setHighlightedAtoms([i1, i2]);
                                setHighlightLabel(
                                  `${method}: ${b.atom1} – ${b.atom2} = ${b.bond_order.toFixed(4)}`
                                );
                              }
                            }}
                            className={`cursor-pointer transition ${
                              isSel ? 'bg-amber-500/20 text-amber-100' : 'hover:bg-slate-800/50'
                            }`}
                          >
                            <td className="py-1.5 px-3 text-slate-200">{b.atom1}</td>
                            <td className="py-1.5 px-3 text-slate-200">{b.atom2}</td>
                            <td className="py-1.5 px-3 text-right text-cyan-300 font-semibold">
                              {b.bond_order.toFixed(5)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}

                {geomTab === 'lengths' && (
                  <table className="w-full text-xs font-mono">
                    <thead className="bg-slate-900 text-slate-400 sticky top-0">
                      <tr>
                        <th className="py-2 px-3 text-left">原子对</th>
                        <th className="py-2 px-3 text-center">类型</th>
                        <th className="py-2 px-3 text-right">键长 (Å)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {geometryTables.lengths.map((r, i) => {
                        const isSel =
                          highlightedAtoms.length === 2 &&
                          highlightedAtoms[0] === r.atoms[0] &&
                          highlightedAtoms[1] === r.atoms[1];
                        const orderTag =
                          r.order >= 2.5 ? '三键 ≡' : r.order >= 1.75 ? '双键 =' : r.order >= 1.25 ? '芳香 1.5' : '单键 −';
                        return (
                          <tr
                            key={i}
                            onClick={() => {
                              setHighlightedAtoms(r.atoms);
                              setHighlightLabel(`键长 ${r.label} = ${r.length.toFixed(4)} Å (${orderTag})`);
                            }}
                            className={`cursor-pointer transition ${
                              isSel ? 'bg-amber-500/20 text-amber-100' : 'hover:bg-slate-800/50'
                            }`}
                          >
                            <td className="py-1.5 px-3 text-slate-200">{r.label}</td>
                            <td className="py-1.5 px-3 text-center text-sky-300 text-[10px]">{orderTag}</td>
                            <td className="py-1.5 px-3 text-right text-cyan-300 font-semibold">
                              {r.length.toFixed(4)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}

                {geomTab === 'angles' && (
                  <table className="w-full text-xs font-mono">
                    <thead className="bg-slate-900 text-slate-400 sticky top-0">
                      <tr>
                        <th className="py-2 px-3 text-left">三原子键角</th>
                        <th className="py-2 px-3 text-right">角度 (°)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {geometryTables.angles.map((r, i) => {
                        const isSel =
                          highlightedAtoms.length === 3 &&
                          highlightedAtoms[0] === r.atoms[0] &&
                          highlightedAtoms[1] === r.atoms[1] &&
                          highlightedAtoms[2] === r.atoms[2];
                        return (
                          <tr
                            key={i}
                            onClick={() => {
                              setHighlightedAtoms(r.atoms);
                              setHighlightLabel(`键角 ∠(${r.label}) = ${r.angle.toFixed(2)}°`);
                            }}
                            className={`cursor-pointer transition ${
                              isSel ? 'bg-amber-500/20 text-amber-100' : 'hover:bg-slate-800/50'
                            }`}
                          >
                            <td className="py-1.5 px-3 text-slate-200">{r.label}</td>
                            <td className="py-1.5 px-3 text-right text-emerald-300 font-semibold">
                              {r.angle.toFixed(2)}°
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}

                {geomTab === 'dihedrals' && (
                  <table className="w-full text-xs font-mono">
                    <thead className="bg-slate-900 text-slate-400 sticky top-0">
                      <tr>
                        <th className="py-2 px-3 text-left">四原子二面角</th>
                        <th className="py-2 px-3 text-right">二面角 (°)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {geometryTables.dihedrals.map((r, i) => {
                        const isSel =
                          highlightedAtoms.length === 4 &&
                          highlightedAtoms[0] === r.atoms[0] &&
                          highlightedAtoms[1] === r.atoms[1] &&
                          highlightedAtoms[2] === r.atoms[2] &&
                          highlightedAtoms[3] === r.atoms[3];
                        return (
                          <tr
                            key={i}
                            onClick={() => {
                              setHighlightedAtoms(r.atoms);
                              setHighlightLabel(`二面角 φ(${r.label}) = ${r.dihedral.toFixed(2)}°`);
                            }}
                            className={`cursor-pointer transition ${
                              isSel ? 'bg-amber-500/20 text-amber-100' : 'hover:bg-slate-800/50'
                            }`}
                          >
                            <td className="py-1.5 px-3 text-slate-200">{r.label}</td>
                            <td className="py-1.5 px-3 text-right text-violet-300 font-semibold">
                              {r.dihedral.toFixed(2)}°
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        }
      />
    </div>
  );
};
