import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, AlertTriangle, ChevronLeft, ChevronRight, Columns, LayoutGrid, Loader2, MoveUpRight, Pause, Play, Rows, Sparkles, Waves } from 'lucide-react';
import { api } from '../../api/client';
import { isAbortError, useAbortableRequest } from '../../hooks/useAbortableRequest';
import type {
  DosCurve,
  DualIsosurfaceResult,
  ExampleFileInfo,
  MoleculeInspection,
  NciPoint,
  OrbitalInfo,
  SpectrumCurve,
  VibrationalMode,
} from '../../types/quantum';
import {
  DosChart,
  NciScatterChart,
  SpectrumChart,
} from '../../components/ScientificChart';
import { Molecule3DCanvas, type CustomColorScaleConfig, type FragmentStyleSpec } from '../../components/Molecule3DCanvas';
import {
  DEFAULT_FRAG_COLORS,
  computeFragmentStyleSpecs,
  defaultFragmentStyle,
  enableDistinctFragmentTint,
  parseFragmentRaw,
  syncFragmentStylesForList,
  type FragmentStyleEntry,
} from '../../utils/weakInteractionFragments';
import { ExportToolbar } from '../../components/ExportToolbar';
import { MultiMolSpectrumCompare } from '../../components/MultiMolSpectrumCompare';
import { Tooltip } from '../../components/Tooltip';
import { ResizableSplitPane } from '../../components/ResizableSplitPane';
import { ExpandableConsole } from '../../components/ExpandableConsole';
import { CapabilityNotice } from '../../components/CapabilityNotice';


export const DosWorkspace: React.FC<{
  inspection: MoleculeInspection | null;
}> = ({ inspection }) => {
  const [fwhm, setFwhm] = useState(0.6);
  const [broadening, setBroadening] = useState<'Gaussian' | 'Lorentzian'>('Gaussian');
  const [curve, setCurve] = useState<DosCurve | null>(null);
  const [orbitals, setOrbitals] = useState<OrbitalInfo[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { nextSignal } = useAbortableRequest();

  const runDos = async (nextFwhm?: number, nextBroad?: 'Gaussian' | 'Lorentzian') => {
    if (!inspection?.file_path) return;
    const signal = nextSignal();
    setBusy(true);
    setError(null);
    try {
      const res = await api.calculateDos(
        {
          file_path: inspection.file_path,
          fwhm_ev: nextFwhm ?? fwhm,
          broadening: nextBroad ?? broadening,
        },
        signal
      );
      if (signal.aborted) return;
      setCurve(res.curve);
      setOrbitals(res.orbitals);
    } catch (e: unknown) {
      if (signal.aborted || isAbortError(e)) return;
      setError((e instanceof Error ? e.message : String(e)) || 'DOS 计算失败');
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <CapabilityNotice
        inspection={inspection}
        needs={['orbital_levels']}
        title="当前文件未解析到轨道能级：无法绘制总态密度 TDOS / PDOS"
      />
      <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Activity className="w-4 h-4 text-sky-400" />
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-400">展宽函数</span>
            <select
              value={broadening}
              onChange={(e) => {
                const b = e.target.value as 'Gaussian' | 'Lorentzian';
                setBroadening(b);
                if (curve) runDos(fwhm, b);
              }}
              className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-100"
            >
              <option value="Gaussian">高斯展宽 (Gaussian)</option>
              <option value="Lorentzian">洛伦兹展宽 (Lorentzian)</option>
            </select>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-400">FWHM (eV)</span>
            <input
              type="range"
              min={0.1}
              max={2.0}
              step={0.05}
              value={fwhm}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                setFwhm(v);
              }}
              className="w-28 accent-sky-400 cursor-pointer"
            />
            <span className="font-mono text-sky-300 w-10">{fwhm.toFixed(2)}</span>
          </div>
          <button
            disabled={busy || !inspection}
            onClick={() => runDos()}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            <span>生成 TDOS 谱图</span>
          </button>
        </div>

        <ExportToolbar
          title={`${inspection?.file_name || 'mol'}_dos`}
          rows={curve?.points}
        />
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {error}
        </div>
      )}

      <ResizableSplitPane
        storageKey="dos_workspace"
        defaultSplit={66}
        left={
          <div className="glass-panel rounded-2xl p-4">
            {curve ? (
              <DosChart curve={curve} />
            ) : (
              <div className="min-h-[240px] h-[340px] resize-y overflow-auto flex items-center justify-center text-xs text-slate-500">
                点击「生成 TDOS 谱图」绘制总态密度、占据态与虚态密度曲线
              </div>
            )}
          </div>
        }
        right={
          <div className="glass-panel rounded-2xl p-4">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <h3 className="text-xs font-bold text-slate-200 uppercase tracking-wider">
                分子轨道能级表 ({(orbitals.length ? orbitals : inspection?.orbitals || []).length})
              </h3>
              <ExportToolbar
                title={`${inspection?.file_name || 'mol'}_mo_energies`}
                rows={(orbitals.length ? orbitals : inspection?.orbitals || []).map((o) => ({
                  MO: o.index,
                  标签: o.label || '',
                  自旋: o.spin_type || 'Alpha',
                  能量_eV: Number(o.energy_ev.toFixed(4)),
                  占据数: Number(o.occupancy.toFixed(2)),
                }))}
              />
            </div>
            <div className="min-h-[180px] max-h-[70vh] resize-y overflow-y-auto rounded-xl border border-slate-800">
              <table className="w-full text-xs font-mono">
                <thead className="bg-slate-900 text-slate-400 sticky top-0">
                  <tr>
                    <th className="py-1.5 px-2 text-left">MO</th>
                    <th className="py-1.5 px-2 text-right">能量 (eV)</th>
                    <th className="py-1.5 px-2 text-right">占据</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {(orbitals.length ? orbitals : inspection?.orbitals || []).map((o) => (
                    <tr
                      key={`${o.index}-${o.spin_type}`}
                      className={
                        o.label === 'HOMO' || o.label === 'LUMO'
                          ? 'bg-sky-500/10 text-sky-200 font-semibold'
                          : 'hover:bg-slate-800/40'
                      }
                    >
                      <td className="py-1 px-2">
                        #{o.index} {o.label ? `(${o.label})` : ''}
                      </td>
                      <td className="py-1 px-2 text-right">{o.energy_ev.toFixed(3)}</td>
                      <td className="py-1 px-2 text-right">{o.occupancy.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        }
      />
    </div>
  );
};
