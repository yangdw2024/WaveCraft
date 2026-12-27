import { getErrorMessage } from '../../utils/error';
import React, { useMemo, useRef, useState, useEffect } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FileCode,
  FolderOpen,
  FolderOutput,
  GitMerge,
  Hexagon,
  History,
  Loader2,
  Play,
  RotateCcw,
  Search,
  Send,
  Share2,
  SlidersHorizontal,
  Square,
  Star,
  Terminal,
  Trash2,
  Maximize2,
  Minimize2,
  X,
} from 'lucide-react';
import { api } from '../../api/client';
import { isAbortError, useAbortableRequest } from '../../hooks/useAbortableRequest';
import { autoSplitFragmentExpr } from '../../utils/fragments';
import type {
  AimBondPath,
  AromaticityResult,
  AromaticRingOverlay,
  AtomScalarOverlay,
  BatchJobRecord,
  BatchJobSnapshot,
  CdftAtomEntry,
  CdftMetric,
  CriticalPoint,
  CustomMenuTemplate,
  EspSurfaceResult,
  FragmentDipoleResponse,
  FuzzyResult,
  GeneratedFileInfo,
  MenuCategory,
  MenuFunctionTemplate,
  MoleculeInspection,
  MultipoleResult,
  PlanarityResult,
  ReusedAnalysisPayload,
  TaskRecord,
  BatchWorkflowRow,
} from '../../types/quantum';
import {
  DEFAULT_DIPOLE_STYLE,
  DEFAULT_PLANARITY_VISUAL,
  Molecule3DCanvas,
  type DipoleArrowStyleConfig,
  type PlanarityVisualConfig,
} from '../../components/Molecule3DCanvas';
import { FuzzyDiHeatmap } from '../../components/FuzzyDiHeatmap';
import { AimBcpScatterChart, CdftBarChart, MultiMolMetricBarChart, type ComparisonBarItem } from '../../components/MiniCharts';
import { ExcitedStatePanel } from '../../components/ExcitedStatePanel';
import { BatchQueueSection } from './BatchQueueSection';
import { PbcBandDosPanel } from '../../components/PbcBandDosPanel';
import { ElectronicCouplingPanel } from '../../components/ElectronicCouplingPanel';
import { EnergyProfilePanel } from '../../components/EnergyProfilePanel';
import {
  buildGaussianNicsGjf,
  buildOrcaNicsInp,
  computeRingNicsPoints,
  detectMolecularRings,
  parseGaussianNicsLog,
  type ParsedNicsValue,
} from '../../utils/nics';
import { FloatingPlotCard } from '../../components/FloatingPlotCard';
import { ExportToolbar } from '../../components/ExportToolbar';
import { ExpandableConsole } from '../../components/ExpandableConsole';
import { Tooltip } from '../../components/Tooltip';
import { ResizableSplitPane } from '../../components/ResizableSplitPane';
import { ResizablePanel } from '../../components/ResizablePanel';
import { CapabilityNotice } from '../../components/CapabilityNotice';
import type { AdvancedToolsController } from './useAdvancedToolsController';

export const PlanarityAndEspSection: React.FC<{ ctrl: AdvancedToolsController }> = ({ ctrl }) => {
  const {
    inspection,
    planarityRes,
    heavyOnly,
    setHeavyOnly,
    espRes,
    espSpacing,
    setEspSpacing,
    setShow3dPlanarity,
    setPlanarityStyleOpen,
    busy,
    handleExportPlanarityVmdScript,
    runPlanarity,
    runEspSurface,
  } = ctrl;

  return (
      <ResizableSplitPane
        storageKey="adv_mpp_esp"
        defaultSplit={50}
        left={
          <ResizablePanel
            storageKey="adv_mpp_panel"
            defaultHeight={340}
            minHeight={200}
            header={
              <div className="flex flex-wrap items-center justify-between gap-2 w-full">
                <h3 className="text-sm font-bold text-slate-100">
                  分子平面性 MPP / SDP (Menu 26-3)
                </h3>
                <div className="flex items-center gap-2 flex-wrap">
                  <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={heavyOnly}
                      onChange={(e) => setHeavyOnly(e.target.checked)}
                    />
                    <span>仅重原子</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleExportPlanarityVmdScript}
                    className="px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 text-[11px] text-cyan-200 cursor-pointer"
                    title="导出 CPK + BWR d_s 着色与轮廓描边的 VMD 脚本（无硬编码路径）"
                  >
                    导出 VMD 脚本
                  </button>
                  <ExportToolbar
                    title={`${inspection?.file_name || 'mol'}_mpp_planarity`}
                    rows={planarityRes?.atom_deviations}
                  />
                  <button
                    disabled={busy || !inspection}
                    onClick={runPlanarity}
                    className="px-3.5 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-400/35 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    计算 MPP / SDP
                  </button>
                </div>
              </div>
            }
            bodyClassName="p-4 space-y-3"
          >
            {planarityRes ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                  <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                    MPP: <b className="text-amber-300">{planarityRes.mpp_angstrom?.toFixed(4) ?? '—'} Å</b>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                    SDP: <b className="text-sky-300">{planarityRes.sdp_angstrom?.toFixed(4) ?? '—'} Å</b>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                    Max+: <b className="text-rose-300">{planarityRes.max_positive_angstrom?.toFixed(3) ?? '—'} Å</b>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                    Max-: <b className="text-cyan-300">{planarityRes.max_negative_angstrom?.toFixed(3) ?? '—'} Å</b>
                  </div>
                </div>
                {planarityRes.plane_equation && (
                  <div className="flex items-center justify-between flex-wrap gap-2 text-[11px] font-mono text-slate-400 px-2 py-1 rounded-lg bg-slate-900/60 border border-slate-800">
                    <span>
                      拟合平面: {planarityRes.plane_equation[0].toFixed(4)}x + {planarityRes.plane_equation[1].toFixed(4)}y + {planarityRes.plane_equation[2].toFixed(4)}z + {planarityRes.plane_equation[3].toFixed(4)} = 0
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setShow3dPlanarity(true);
                        setPlanarityStyleOpen(true);
                      }}
                      className="text-cyan-300 hover:underline cursor-pointer"
                    >
                      调色与平面样式
                    </button>
                  </div>
                )}
                {planarityRes.atom_deviations.length > 0 && (
                  <div className="overflow-y-auto rounded-xl border border-slate-800">
                    <table className="w-full text-xs font-mono">
                      <thead className="bg-slate-900 text-slate-400 sticky top-0">
                        <tr>
                          <th className="py-1.5 px-2 text-left">原子</th>
                          <th className="py-1.5 px-2 text-right">平面偏离 d_s (Å)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {planarityRes.atom_deviations.map((a) => (
                          <tr key={a.atom_index}>
                            <td className="py-1 px-2 text-slate-200">{a.atom_index}({a.element})</td>
                            <td className={`py-1 px-2 text-right ${a.deviation_angstrom >= 0 ? 'text-rose-300' : 'text-sky-300'}`}>
                              {a.deviation_angstrom.toFixed(5)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-xl">
                点击「计算 MPP / SDP」获取分子最小二乘拟合平面偏离指标与原子偏离明细
              </div>
            )}
          </ResizablePanel>
        }
        right={
          <ResizablePanel
            storageKey="adv_esp_surface_panel"
            defaultHeight={340}
            minHeight={200}
            header={
              <div className="flex flex-wrap items-center justify-between gap-2 w-full">
                <h3 className="text-sm font-bold text-slate-100">
                  ESP 分子表面定量分析 (Menu 12)
                </h3>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-400">步长:</span>
                  <input
                    type="number"
                    step={0.05}
                    min={0.15}
                    max={0.5}
                    value={espSpacing}
                    onChange={(e) => setEspSpacing(Number(e.target.value) || 0.25)}
                    className="w-16 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-xs font-mono text-slate-200"
                  />
                  <ExportToolbar
                    title={`${inspection?.file_name || 'mol'}_esp_surface_stats`}
                    rows={espRes ? [espRes as Record<string, any>] : undefined}
                  />
                  <button
                    disabled={busy || !inspection}
                    onClick={runEspSurface}
                    className="px-3.5 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-400/35 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    计算 ESP 表面描述符
                  </button>
                </div>
              </div>
            }
            bodyClassName="p-4 space-y-3"
          >
            {espRes ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs font-mono">
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  Vs,min: <b className="text-sky-300">{espRes.vs_min_kcal?.toFixed(2) ?? '—'} kcal/mol</b>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  Vs,max: <b className="text-rose-300">{espRes.vs_max_kcal?.toFixed(2) ?? '—'} kcal/mol</b>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  MPI: <b className="text-amber-300">{espRes.mpi_kcal?.toFixed(3) ?? '—'} kcal/mol</b>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  总表面积: <b className="text-slate-200">{espRes.overall_area_angstrom2?.toFixed(2) ?? '—'} Å²</b>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  σ²_tot: <b className="text-violet-300">{espRes.sigma2_tot_kcal2?.toFixed(2) ?? '—'}</b>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  ν / Π: <b className="text-emerald-300">{espRes.balance_nu?.toFixed(4) ?? '—'} / {espRes.internal_charge_sep_pi_kcal?.toFixed(2) ?? '—'}</b>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  极性面积比: <b className="text-cyan-300">{espRes.polar_area_pct?.toFixed(1) ?? '—'}%</b>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  体积: <b className="text-slate-200">{espRes.volume_angstrom3?.toFixed(2) ?? '—'} Å³</b>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  密度: <b className="text-slate-200">{espRes.density_g_cm3?.toFixed(3) ?? '—'} g/cm³</b>
                </div>
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-xl">
                点击「计算 ESP 表面描述符」提取 0.001 a.u. 电子密度面上的 Vs,min / Vs,max / MPI / σ² / ν / Π
              </div>
            )}
          </ResizablePanel>
        }
      />
  );
};
