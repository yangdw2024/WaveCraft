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


const CHARGE_METHODS: { id: string; desc: string }[] = [
  { id: 'ADCH', desc: '原子偶极矩校正 Hirshfeld（物理意义与 ESP 重现极佳，综合推荐）' },
  { id: 'Hirshfeld', desc: '基于自由原子密度比例划分，对基组极不敏感' },
  { id: 'Hirshfeld-I', desc: '迭代自洽 Hirshfeld，改善了经典 Hirshfeld 电荷偏小的问题' },
  { id: 'CM5', desc: 'Charge Model 5，经验参数化改善偶极矩表现' },
  { id: 'Mulliken', desc: '经典基函数布居分析，计算极快但对基组敏感' },
  { id: 'Lowdin', desc: '基于 Lowdin 对称正交化的原子布居电荷' },
  { id: 'SCPA', desc: 'Ros-Schuit 对称化修正 Mulliken 布居' },
  { id: 'VDD', desc: 'Voronoi 变形密度电荷，适合大分子体系' },
  { id: 'Becke', desc: 'Becke 模糊多中心空间划分积分电荷' },
  { id: 'CHELPG', desc: '三维网格静电势拟合电荷，常用于力场参数化' },
  { id: 'MK', desc: 'Merz-Kollmann 分子表面静电势拟合电荷' },
  { id: 'RESP', desc: 'AMBER 标准受限静电势拟合电荷' },
  { id: 'AIM', desc: 'QTAIM Bader 原子盆积分电荷（物理基础最严格）' },
  { id: 'MBIS', desc: '最小基迭代 Stockholder 电荷' },
  { id: 'EEM', desc: '电负性均衡快速经验电荷' },
  { id: 'Gasteiger', desc: 'PEOE 经验轨道电负性电荷' },
  { id: 'EEQBC', desc: 'Grimme 2025 键容量电负性均衡极速电荷：仅需坐标、支持 1-103 号元素并抑制虚假长程电荷转移（Multiwfn 2026.12+）' },
  { id: 'QEq', desc: 'Rappe-Goddard 电负性均衡极速电荷：仅需坐标，千原子级毫秒完成（Multiwfn 2026.12+）' },
  { id: 'EQEq', desc: '扩展 QEq 极速电荷：仅需坐标，改善多价金属/MOF/无机固体过极化（Multiwfn 2026.12+）' },
  { id: 'HLY', desc: 'Hu-Lu-Yang 空间等价静电势拟合电荷（Multiwfn 2026.12+）' },
  { id: 'MMFF94', desc: 'Merck 分子力场 94 原子电荷，极速计算（Multiwfn 2026.12+）' },
  { id: 'AM1-BCC', desc: 'AM1 键电荷校正有机力场原子电荷（Multiwfn 2026.12+）' },
  { id: 'ABCG2', desc: '改进版 AM1-BCC 有机 MD 力场电荷（Multiwfn 2026.12+）' },
];

export const GEOMETRY_ONLY_CHARGE_METHODS = new Set([
  'EEQBC',
  'QEq',
  'EQEq',
  'MMFF94',
  'AM1-BCC',
  'ABCG2',
  'EEM',
  'Gasteiger',
]);

export const ChargeAnalysisWorkspace: React.FC<{
  inspection: MoleculeInspection | null;
}> = ({ inspection }) => {
  const [method, setMethod] = useState('ADCH');
  const [charges, setCharges] = useState<ChargeEntry[]>([]);
  const [compareSeries, setCompareSeries] = useState<
    { method: string; charges: ChargeEntry[]; duration_ms: number }[]
  >([]);
  const [busy, setBusy] = useState(false);
  const [stdout, setStdout] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [durationMs, setDurationMs] = useState<number | null>(null);
  const [highlightedChargeAtom, setHighlightedChargeAtom] = useState<number[]>([]);
  const [highlightedChargeLabel, setHighlightedChargeLabel] = useState<string>('');
  const [fragExpr, setFragExpr] = useState<string>('');
  const [fragCompareItems, setFragCompareItems] = useState<ComparisonBarItem[]>([]);

  const fragChargeSummary = useMemo(() => {
    if (!charges.length || !fragExpr.trim()) return [] as { label: string; expr: string; count: number; sum: number }[];
    const qMap = new Map(charges.map((c) => [c.index, c.charge]));
    const total = inspection?.atoms.length || charges.length;
    const expand = (expr: string): number[] => {
      const ids: number[] = [];
      for (const tok of expr.split(/[\s,]+/).filter(Boolean)) {
        const mr = /^(\d+)-(\d+)$/.exec(tok);
        const ms = /^(\d+)$/.exec(tok);
        if (mr) {
          const a = Number(mr[1]);
          const b = Number(mr[2]);
          for (let k = Math.max(1, a); k <= Math.min(total, b); k++) ids.push(k);
        } else if (ms) {
          const a = Number(ms[1]);
          if (a >= 1 && a <= total) ids.push(a);
        }
      }
      return Array.from(new Set(ids));
    };
    const parts = fragExpr.split(/[;|\n]+/).map((s) => s.trim()).filter(Boolean);
    const used = new Set<number>();
    const out: { label: string; expr: string; count: number; sum: number }[] = [];
    const overlaps = new Set<number>();
    parts.forEach((p, i) => {
      if (p.toLowerCase() === 'c') return;
      const ids = expand(p);
      ids.forEach((id) => {
        if (used.has(id)) overlaps.add(id);
        used.add(id);
      });
      const sum = ids.reduce((acc, id) => acc + (qMap.get(id) ?? 0), 0);
      if (ids.length) {
        const dupMark = ids.some((id) => overlaps.has(id)) ? '（含重叠）' : '';
        out.push({ label: `片段 ${i + 1}${dupMark}`, expr: p, count: ids.length, sum });
      }
    });
    const compIds = Array.from({ length: total }, (_, i) => i + 1).filter((id) => !used.has(id));
    if (used.size > 0 && compIds.length > 0) {
      const sum = compIds.reduce((acc, id) => acc + (qMap.get(id) ?? 0), 0);
      const explicitComp = parts.length === 1 || parts.some((p) => p.toLowerCase() === 'c');
      out.push({
        label: explicitComp ? '互补集 c' : '未分配原子（不守恒提示）',
        expr: `${compIds.length} 原子`,
        count: compIds.length,
        sum,
      });
    }
    return out;
  }, [charges, fragExpr, inspection]);

  const methodMeta = CHARGE_METHODS.find((m) => m.id === method);
  const { nextSignal } = useAbortableRequest();

  const runCharge = async () => {
    if (!inspection?.file_path) return;
    const signal = nextSignal();
    setBusy(true);
    setError(null);
    try {
      const res = await api.calculateCharges(inspection.file_path, method, signal);
      if (signal.aborted) return;
      setCharges(res.charges);
      setStdout(res.stdout);
      setDurationMs(res.duration_ms);
    } catch (e: unknown) {
      if (signal.aborted || isAbortError(e)) return;
      setError((e instanceof Error ? e.message : String(e)) || '电荷计算失败');
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };

  const runCompare = async () => {
    if (!inspection?.file_path) return;
    const signal = nextSignal();
    setBusy(true);
    setError(null);
    try {
      const res = await api.compareCharges(
        inspection.file_path,
        ['Mulliken', 'Hirshfeld', 'ADCH', 'CM5'],
        signal
      );
      if (signal.aborted) return;
      setCompareSeries(res.series);
      if (res.series.length > 0) {
        const adch = res.series.find((s) => s.method === 'ADCH') || res.series[0];
        setCharges(adch.charges);
      }
    } catch (e: unknown) {
      if (signal.aborted || isAbortError(e)) return;
      setError((e instanceof Error ? e.message : String(e)) || '多方法对比失败');
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };

  const totalCharge = charges.reduce((s, c) => s + c.charge, 0);

  return (
    <div className="space-y-4">
      {!GEOMETRY_ONLY_CHARGE_METHODS.has(method) && (
        <CapabilityNotice
          inspection={inspection}
          needs={['charges']}
          title="当前文件不含波函数：请切换至 EEQBC / QEq / EQEq / MMFF94 等仅需原子坐标的极速电荷模型，或载入波函数文件"
        />
      )}
      <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Zap className="w-4 h-4 text-sky-400" />
          <select
            value={method}
            onChange={(e) => setMethod(e.target.value)}
            className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 min-w-[180px]"
          >
            {CHARGE_METHODS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.id} 电荷
              </option>
            ))}
          </select>

          <button
            disabled={busy || !inspection}
            onClick={runCharge}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            <span>计算 {method} 电荷</span>
          </button>

          <button
            disabled={busy || !inspection}
            onClick={runCompare}
            className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-sky-200 border border-slate-700 text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>四模型横向对比 (Mulliken/Hirshfeld/ADCH/CM5)</span>
          </button>
        </div>

        <div className="flex items-center gap-3">
          {durationMs !== null && (
            <span className="text-xs font-mono text-emerald-300">
              {(durationMs / 1000).toFixed(2)}s · ∑q = {totalCharge.toFixed(4)}
            </span>
          )}
          <ExportToolbar
            title={`${inspection?.file_name || 'mol'}_${method}_charges`}
            rows={charges}
            rawText={stdout}
          />
        </div>
      </div>

      {methodMeta && (
        <div className="px-4 py-2 rounded-xl bg-slate-900/70 border border-slate-800 text-xs text-slate-300">
          <span className="text-sky-300 font-semibold mr-2">{method}:</span>
          {methodMeta.desc}
        </div>
      )}

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {error}
        </div>
      )}

      <ResizableSplitPane
        storageKey="charge_workspace"
        defaultSplit={52}
        left={
          <div className="space-y-4">
            <Molecule3DCanvas
              atoms={inspection?.atoms || []}
              bonds={inspection?.bonds || []}
              charges={charges}
              highlightedAtoms={highlightedChargeAtom}
              highlightLabel={highlightedChargeLabel}
              title={`3D 静电电荷着色模型 (${method})`}
              heightClass="h-[460px]"
            />

            {/* Publication-grade Fragment Net Charge (Donor/Acceptor Δq) Calculator */}
            <div className="glass-panel rounded-2xl p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <h3 className="text-xs font-bold text-slate-200 uppercase tracking-wider">
                    片段净电荷与电荷转移 (Δq)
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    支持任意多片段求和，用分号 <code className="text-sky-300">;</code> 分隔（如 <code className="text-sky-300">1-30; 31-60; 61-90</code> 或 <code className="text-sky-300">1-4; c</code>）
                  </p>
                </div>
                {inspection && inspection.atoms.length >= 2 && (
                  <button
                    type="button"
                    onClick={() => {
                      const n = inspection.atoms.length;
                      setFragExpr(`1-${Math.floor(n / 2)}; c`);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-sky-200 cursor-pointer"
                  >
                    快速对半划分
                  </button>
                )}
              </div>
              <input
                value={fragExpr}
                onChange={(e) => setFragExpr(e.target.value)}
                placeholder="输入片段原子序号（如 1-4; 5 或 1-6; c）"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 font-mono text-xs text-slate-100 focus:outline-none focus:border-sky-500/60"
              />
              {fragChargeSummary.length > 0 && (
                <div className="space-y-2.5 pt-1">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {fragChargeSummary.map((f) => (
                      <div
                        key={f.label + f.expr}
                        className="px-3 py-2 rounded-xl bg-slate-950/90 border border-slate-800 flex flex-col gap-0.5"
                      >
                        <span className="text-[10px] text-slate-400">
                          {f.label} ({f.count} 原子)
                        </span>
                        <span
                          className={`text-sm font-mono font-bold ${
                            f.sum > 0.005 ? 'text-sky-300' : f.sum < -0.005 ? 'text-rose-300' : 'text-slate-200'
                          }`}
                        >
                          {f.sum >= 0 ? `+${f.sum.toFixed(4)}` : f.sum.toFixed(4)} e
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        const f0 = fragChargeSummary[0];
                        const mol = (inspection?.file_name || 'mol').replace(/\.[^.]+$/, '');
                        const id = `${mol}_${method}_${f0.expr}`;
                        setFragCompareItems((prev) =>
                          prev.some((x) => x.id === id)
                            ? prev
                            : [...prev, { id, label: mol, value: f0.sum, sublabel: `${method} (${f0.expr})` }],
                        );
                      }}
                      className="px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 text-[11px] font-semibold cursor-pointer"
                    >
                      + 加入多分子 Δq 对比
                    </button>
                  </div>
                </div>
              )}
              {fragCompareItems.length > 0 && (
                <MultiMolMetricBarChart
                  title="多分子片段净电荷 (Δq) 对比"
                  unit="e"
                  items={fragCompareItems}
                  onRemove={(id) => setFragCompareItems((prev) => prev.filter((x) => x.id !== id))}
                  onClear={() => setFragCompareItems([])}
                />
              )}
            </div>
          </div>
        }
        right={
          <div className="space-y-4">
            <div className="glass-panel rounded-2xl p-4">
              {charges.length > 0 ? (
                <ChargeBarChart charges={charges} method={method} />
              ) : (
                <div className="h-[300px] flex items-center justify-center text-xs text-slate-500">
                  点击「计算电荷」生成交互式柱状图与 3D 电荷映射
                </div>
              )}
            </div>

            {/* Data Table (Freely Resizable Vertically + Click Row to Highlight Atom in 3D) */}
            <ResizablePanel
              storageKey="charge_data_table"
              defaultHeight={320}
              minHeight={180}
              header={
                <div className="flex items-center justify-between gap-2 w-full flex-wrap">
                  <div className="flex items-center gap-2">
                    <h3 className="text-xs font-bold text-slate-200 uppercase tracking-wider">
                      原子净电荷数据表 ({charges.length})
                    </h3>
                    {highlightedChargeAtom.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setHighlightedChargeAtom([]);
                          setHighlightedChargeLabel('');
                        }}
                        className="px-2 py-0.5 rounded-lg text-[10px] bg-amber-500/15 border border-amber-400/40 text-amber-200 cursor-pointer"
                      >
                        清除高亮
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {charges.length > 0 && inspection && (
                      <button
                        type="button"
                        onClick={() => {
                          const lines = charges.map((c) => {
                            const a = inspection.atoms.find((x) => x.index === c.index);
                            return `${c.element.padEnd(4, ' ')} ${(a?.x ?? 0).toFixed(6).padStart(12, ' ')} ${(a?.y ?? 0).toFixed(6).padStart(12, ' ')} ${(a?.z ?? 0).toFixed(6).padStart(12, ' ')} ${c.charge.toFixed(6).padStart(12, ' ')}`;
                          });
                          const blob = new Blob([lines.join('\n') + '\n'], { type: 'text/plain;charset=utf-8' });
                          const url = URL.createObjectURL(blob);
                          const link = document.createElement('a');
                          link.href = url;
                          link.download = `${(inspection.file_name || 'mol').replace(/\.[^.]+$/, '')}_${method}.chg`;
                          link.click();
                          URL.revokeObjectURL(url);
                        }}
                        title="导出标准 Multiwfn / Sobtop / GROMACS .chg 电荷坐标文件"
                        className="px-2 py-1 rounded-lg text-[11px] bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-400/40 font-semibold transition cursor-pointer"
                      >
                        .chg
                      </button>
                    )}
                    <ExportToolbar
                      title={`${inspection?.file_name || 'mol'}_${method}_charge_table`}
                      rows={charges.map((c) => {
                        const row: Record<string, any> = {
                          序号: c.index,
                          元素: c.element,
                          [`${method}_e`]: Number(c.charge.toFixed(5)),
                        };
                        for (const s of compareSeries.filter((x) => x.method !== method)) {
                          const m = s.charges.find((x) => x.index === c.index);
                          row[`${s.method}_e`] = m ? Number(m.charge.toFixed(5)) : '';
                        }
                        return row;
                      })}
                    />
                  </div>
                </div>
              }
            >
              <table className="w-full text-xs font-mono">
                <thead className="bg-slate-900 text-slate-400 sticky top-0 z-10">
                  <tr>
                    <th className="py-2 px-3 text-left">原子</th>
                    <th className="py-2 px-3 text-right">{method} 电荷 (e)</th>
                    {compareSeries
                      .filter((s) => s.method !== method)
                      .map((s) => (
                        <th key={s.method} className="py-2 px-3 text-right">
                          {s.method}
                        </th>
                      ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {charges.map((c) => {
                    const isSel = highlightedChargeAtom.length === 1 && highlightedChargeAtom[0] === c.index;
                    return (
                      <tr
                        key={c.index}
                        onClick={() => {
                          setHighlightedChargeAtom([c.index]);
                          setHighlightedChargeLabel(
                            `原子 #${c.index} (${c.element}) ${method} 电荷 = ${c.charge >= 0 ? '+' : ''}${c.charge.toFixed(5)} e`
                          );
                        }}
                        className={`cursor-pointer transition ${
                          isSel ? 'bg-amber-500/20 text-amber-100' : 'hover:bg-slate-800/50'
                        }`}
                      >
                        <td className="py-1.5 px-3 text-slate-200">
                          {c.index} ({c.element})
                        </td>
                        <td
                          className={`py-1.5 px-3 text-right font-semibold ${
                            c.charge >= 0 ? 'text-sky-300' : 'text-rose-300'
                          }`}
                        >
                          {c.charge >= 0 ? '+' : ''}
                          {c.charge.toFixed(5)}
                        </td>
                        {compareSeries
                          .filter((s) => s.method !== method)
                          .map((s) => {
                            const match = s.charges.find((x) => x.index === c.index);
                            return (
                              <td key={s.method} className="py-1.5 px-3 text-right text-slate-300">
                                {match ? match.charge.toFixed(4) : '—'}
                              </td>
                            );
                          })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </ResizablePanel>
          </div>
        }
      />
    </div>
  );
};
