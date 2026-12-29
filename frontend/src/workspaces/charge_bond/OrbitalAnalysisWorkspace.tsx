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


export const OrbitalAnalysisWorkspace: React.FC<{
  inspection: MoleculeInspection | null;
}> = ({ inspection }) => {
  const [orbTab, setOrbTab] = useState<'single' | 'compare'>('single');
  const [orbitalIdx, setOrbitalIdx] = useState<number>(
    inspection?.summary?.homo_index || 1
  );
  const [method, setMethod] = useState('Hirshfeld');
  const [comps, setComps] = useState<OrbitalCompositionEntry[]>([]);
  const [stdout, setStdout] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  React.useEffect(() => {
    setComps([]);
    setStdout('');
    setError(null);
    if (inspection?.summary?.homo_index) {
      setOrbitalIdx(inspection.summary.homo_index);
    } else {
      setOrbitalIdx(1);
    }
  }, [inspection?.file_path, inspection?.summary?.homo_index]);

  const { nextSignal } = useAbortableRequest();

  const runComp = async (idx?: number) => {
    if (!inspection?.file_path) return;
    const signal = nextSignal();
    const target = idx ?? orbitalIdx;
    setOrbitalIdx(target);
    setBusy(true);
    setError(null);
    try {
      const res = await api.calculateOrbitalComposition(
        inspection.file_path,
        target,
        method,
        signal
      );
      if (signal.aborted) return;
      setComps(res.compositions);
      setStdout(res.stdout);
    } catch (e: unknown) {
      if (signal.aborted || isAbortError(e)) return;
      setError((e instanceof Error ? e.message : String(e)) || '轨道成分分析失败');
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setOrbTab('single')}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
            orbTab === 'single'
              ? 'bg-violet-500/20 border-violet-400/50 text-violet-200'
              : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
          }`}
        >
          单分子轨道成分与能级阶梯
        </button>
        <button
          type="button"
          onClick={() => setOrbTab('compare')}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
            orbTab === 'compare'
              ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
              : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
          }`}
        >
          多分子 HOMO/LUMO 能级对比图
        </button>
      </div>

      {orbTab === 'compare' ? (
        <MultiMolEnergyDiagram currentInspection={inspection} />
      ) : (
      <>
      <CapabilityNotice
        inspection={inspection}
        needs={['orbital_levels', 'orbital_surface']}
      />
      <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Layers className="w-4 h-4 text-violet-400" />
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-400">轨道序号</span>
            <input
              type="number"
              min={1}
              max={Math.max(1, inspection?.orbitals.length || 999)}
              value={orbitalIdx}
              onChange={(e) => setOrbitalIdx(Math.max(1, Number(e.target.value)))}
              className="w-20 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono text-slate-100"
            />
          </div>
          <select
            value={method}
            onChange={(e) => setMethod(e.target.value)}
            className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-100"
          >
            <option value="Hirshfeld">Hirshfeld 划分 (基组无关推荐)</option>
            <option value="Becke">Becke 划分</option>
            <option value="Mulliken">Mulliken 划分</option>
            <option value="SCPA">SCPA 划分</option>
          </select>
          <button
            disabled={busy || !inspection}
            onClick={() => runComp()}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-violet-500 to-sky-500 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            <span>剖析 MO #{orbitalIdx} 成分</span>
          </button>
        </div>

        <ExportToolbar
          title={`${inspection?.file_name || 'mol'}_MO${orbitalIdx}_composition`}
          rows={comps}
          rawText={stdout}
        />
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {error}
        </div>
      )}

      <ResizableSplitPane
        storageKey="orbital_composition"
        defaultSplit={50}
        left={
          <ResizablePanel
            storageKey="orbital_ladder_panel"
            defaultHeight={460}
            minHeight={260}
            bodyClassName="p-3"
            header={
              <span className="text-xs font-bold text-slate-200">
                前线轨道能级阶梯（可拖拽缩放）
              </span>
            }
          >
            <OrbitalLadderChart
              orbitals={inspection?.orbitals || []}
              selectedOrbital={orbitalIdx}
              onSelectOrbital={(idx) => runComp(idx)}
            />
          </ResizablePanel>
        }
        right={
          <ResizablePanel
            storageKey="orbital_composition_panel"
            defaultHeight={460}
            minHeight={260}
            bodyClassName="p-4 space-y-3"
            header={
              <div className="flex items-center justify-between gap-2 flex-wrap w-full">
                <h3 className="text-xs font-bold text-slate-200 tracking-wider">
                  原子轨道成分贡献 (MO #{orbitalIdx} · {method})
                </h3>
                <ExportToolbar
                  title={`${inspection?.file_name || 'mol'}_MO${orbitalIdx}_${method}`}
                  rows={comps.map((c) => ({
                    原子序号: c.atom_index,
                    元素: c.element,
                    贡献百分比: Number(c.percentage.toFixed(3)),
                  }))}
                />
              </div>
            }
          >
            {comps.length > 0 ? (
              <div className="space-y-2 pr-1">
                {comps.map((c) => (
                  <div key={c.atom_index} className="space-y-1">
                    <div className="flex justify-between text-xs font-mono">
                      <span className="text-slate-200">
                        原子 {c.atom_index} ({c.element})
                      </span>
                      <span className="text-violet-300 font-semibold">
                        {c.percentage.toFixed(2)}%
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-900 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-violet-500 to-sky-400"
                        style={{ width: `${Math.min(100, c.percentage)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <pre className="h-full min-h-[180px] overflow-auto rounded-xl bg-slate-950 border border-slate-800 p-3 text-[11px] font-mono text-slate-300 whitespace-pre-wrap">
                {stdout || '在左侧点击任意能级条或点击「剖析成分」查看轨道原子贡献详情'}
              </pre>
            )}
          </ResizablePanel>
        }
      />
      </>
      )}
    </div>
  );
};
