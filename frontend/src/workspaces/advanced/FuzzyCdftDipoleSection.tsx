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

export const FuzzyCdftDipoleSection: React.FC<{ ctrl: AdvancedToolsController }> = ({ ctrl }) => {
  const {
    inspection,
    fuzzyView,
    setFuzzyView,
    setHighlightedAtoms,
    setHighlightLabel,
    fuzzyRes,
    cdftEntries,
    multipoleRes,
    fragExpr,
    setFragExpr,
    fragPartition,
    setFragPartition,
    fragOriginMode,
    setFragOriginMode,
    fragDipoleRes,
    setDipoleStyleOpen,
    dipoleStyle,
    setDipoleStyle,
    busy,
    runFragmentDipole,
    runFuzzy,
    runCdftAndMultipole,
  } = ctrl;

  return (
      <ResizableSplitPane
        storageKey="adv_fuzzy_cdft"
        defaultSplit={46}
        left={
          <ResizablePanel
            storageKey="adv_fuzzy_panel"
            defaultHeight={620}
            minHeight={220}
            header={
              <div className="flex items-center justify-between gap-2 flex-wrap w-full">
                <h3 className="text-sm font-bold text-slate-100">
                  Fuzzy 模糊原子空间 · 局域/离域指数 (Menu 15)
                </h3>
                <div className="flex items-center gap-2">
                  <ExportToolbar
                    title={`${inspection?.file_name || 'mol'}_fuzzy_li`}
                    rows={fuzzyRes?.li_entries}
                  />
                  <button
                    disabled={busy || !inspection}
                    onClick={runFuzzy}
                    className="px-3.5 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-400/35 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    计算 LI / DI 矩阵
                  </button>
                </div>
              </div>
            }
            bodyClassName="p-4 space-y-3"
          >
            {fuzzyRes && fuzzyRes.li_entries.length > 0 ? (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  {fuzzyRes.li_entries.map((e) => (
                    <div
                      key={e.index}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs font-mono"
                    >
                      <span className="text-slate-400">
                        {e.index}({e.element}):{' '}
                      </span>
                      <span className="text-cyan-300 font-bold">{e.localization_index.toFixed(3)}</span>
                    </div>
                  ))}
                </div>
                {fuzzyRes.di_matrix.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setFuzzyView('heatmap')}
                        className={`px-2.5 py-1 rounded-lg border cursor-pointer font-semibold ${
                          fuzzyView === 'heatmap'
                            ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                            : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        矩阵热图 (出版级)
                      </button>
                      <button
                        type="button"
                        onClick={() => setFuzzyView('table')}
                        className={`px-2.5 py-1 rounded-lg border cursor-pointer font-semibold ${
                          fuzzyView === 'table'
                            ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                            : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        数值明细表
                      </button>
                    </div>
                    {fuzzyView === 'heatmap' ? (
                      <FuzzyDiHeatmap
                        liEntries={fuzzyRes.li_entries}
                        diMatrix={fuzzyRes.di_matrix}
                        moleculeName={inspection?.file_name}
                        onSelectPair={(a1, a2, di) => {
                          setHighlightedAtoms([a1, a2]);
                          setHighlightLabel(`DI(${a1}-${a2}) = ${di.toFixed(3)}`);
                        }}
                      />
                    ) : (
                      <div className="overflow-auto rounded-xl border border-slate-800">
                        <table className="w-full text-[11px] font-mono">
                          <thead className="bg-slate-900 text-slate-400 sticky top-0">
                            <tr>
                              <th className="py-1 px-2 text-left">DI 矩阵</th>
                              {fuzzyRes.di_matrix[0].map((_, j) => (
                                <th key={j} className="py-1 px-2 text-right">
                                  #{j + 1}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/60">
                            {fuzzyRes.di_matrix.map((row, i) => (
                              <tr key={i}>
                                <td className="py-1 px-2 text-slate-400">#{i + 1}</td>
                                {row.map((val, j) => (
                                  <td key={j} className="py-1 px-2 text-right text-slate-200">
                                    {val.toFixed(3)}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-xl">
                点击「计算 LI / DI 矩阵」解析原子电子定域化指数与多原子键共享电子对数
              </div>
            )}
          </ResizablePanel>
        }
        right={
          <ResizablePanel
            storageKey="adv_cdft_dipole_panel"
            defaultHeight={620}
            minHeight={240}
            header={
              <div className="flex items-center justify-between gap-2 flex-wrap w-full">
                <h3 className="text-sm font-bold text-slate-100">
                  概念 DFT (OW-Fukui) 与总/片段电偶极矩 (Menu 22 / 300 / 15)
                </h3>
                <div className="flex items-center gap-2">
                  <ExportToolbar
                    title={`${inspection?.file_name || 'mol'}_cdft_multipole`}
                    rows={
                      cdftEntries.length > 0
                        ? cdftEntries
                        : multipoleRes
                          ? [
                              {
                                Dipole_Debye: multipoleRes.dipole_debye,
                                Mu_X: multipoleRes.dipole_xyz_debye?.[0],
                                Mu_Y: multipoleRes.dipole_xyz_debye?.[1],
                                Mu_Z: multipoleRes.dipole_xyz_debye?.[2],
                                R2_au: multipoleRes.spatial_extent_r2,
                              },
                            ]
                          : undefined
                    }
                  />
                  <button
                    disabled={busy || !inspection}
                    onClick={runCdftAndMultipole}
                    className="px-3.5 py-1.5 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 text-violet-200 border border-violet-400/35 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    计算反应性与总偶极矩
                  </button>
                </div>
              </div>
            }
            bodyClassName="p-4 space-y-3"
          >
            {multipoleRes && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs font-mono">
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  总偶极矩:{' '}
                  <b className="text-sky-300">
                    {multipoleRes.dipole_debye !== undefined && multipoleRes.dipole_debye !== null
                      ? `${multipoleRes.dipole_debye.toFixed(4)} Debye`
                      : '—'}
                  </b>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  分量 (X, Y, Z):{' '}
                  <b className="text-amber-300">
                    {multipoleRes.dipole_xyz_debye
                      ? multipoleRes.dipole_xyz_debye.map((v) => v.toFixed(2)).join(', ')
                      : '—'}
                  </b>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  电子空间范围 &lt;R²&gt;:{' '}
                  <b className="text-violet-300">
                    {multipoleRes.spatial_extent_r2 !== undefined &&
                    multipoleRes.spatial_extent_r2 !== null
                      ? `${multipoleRes.spatial_extent_r2.toFixed(2)} a.u.`
                      : '—'}
                  </b>
                </div>
              </div>
            )}

            {/* Fragment Dipole Moment (Multiwfn Menu 15 -> -5 -> 2 -> 1) */}
            <div className="rounded-xl bg-slate-950/75 border border-slate-800 p-3 space-y-2">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-xs font-semibold text-cyan-200">
                  片段偶极矩 (Multiwfn Menu 15 模糊原子空间积分)
                </span>
                <div className="flex items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    disabled={!inspection || inspection.atoms.length < 2}
                    onClick={() => {
                      const expr = autoSplitFragmentExpr(
                        inspection!.atoms,
                        inspection!.bonds || [],
                      );
                      if (expr) setFragExpr(expr);
                    }}
                    className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300 hover:text-white cursor-pointer disabled:opacity-40"
                    title="优先按共价键连通分子自动识别独立片段（如 C2H4_HF → 1-6; 7-8）；单连通分子则按原子序号对半拆分"
                  >
                    自动分片
                  </button>
                  <button
                    type="button"
                    onClick={() => setDipoleStyle((s) => ({ ...s, showLabel: !s.showLabel }))}
                    className={`px-2 py-0.5 rounded border cursor-pointer ${
                      dipoleStyle.showLabel
                        ? 'bg-cyan-500/20 border-cyan-400/45 text-cyan-200'
                        : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                    }`}
                    title="一键显示或隐藏 3D 偶极矩 Debye 数值文字角标"
                  >
                    {dipoleStyle.showLabel ? '隐藏角标' : '显示角标'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDipoleStyleOpen(true)}
                    className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/35 text-amber-200 hover:bg-amber-500/25 cursor-pointer"
                  >
                    箭头样式
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <input
                  value={fragExpr}
                  onChange={(e) => setFragExpr(e.target.value)}
                  placeholder="输入片段原子范围（分号分隔多个，如 1-12; 13-25）"
                  className="flex-1 min-w-[200px] bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono text-slate-100"
                />
                <select
                  value={fragPartition}
                  onChange={(e) => setFragPartition(e.target.value as 'becke' | 'hirshfeld')}
                  className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-slate-200"
                >
                  <option value="becke">Becke 分区</option>
                  <option value="hirshfeld">Hirshfeld 分区</option>
                </select>
                <select
                  value={fragOriginMode}
                  onChange={(e) => setFragOriginMode(e.target.value as 'centroid' | 'origin')}
                  className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-slate-200"
                  title="带电片段偶极矩依赖参考原点，推荐使用片段质心"
                >
                  <option value="centroid">参考原点: 片段质心</option>
                  <option value="origin">参考原点: (0,0,0)</option>
                </select>
                <button
                  type="button"
                  disabled={busy || !inspection}
                  onClick={runFragmentDipole}
                  className="px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 font-semibold cursor-pointer disabled:opacity-50"
                >
                  计算片段偶极矩
                </button>
              </div>
              {fragDipoleRes && fragDipoleRes.fragments.length > 0 && (
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] text-slate-400">
                      注：片段净电荷非零时，偶极矩值随参考原点变化（当前：{fragDipoleRes.origin_mode === 'centroid' ? '各片段质心' : '坐标原点 (0,0,0)'} · {fragDipoleRes.partition}）
                    </span>
                    <ExportToolbar
                      title={`${inspection?.file_name || 'mol'}_fragment_dipoles`}
                      rows={fragDipoleRes.fragments.map((f) => ({
                        片段: f.label,
                        原子范围: f.atom_expr,
                        净电荷: f.net_charge != null ? Number(f.net_charge.toFixed(4)) : '',
                        总偶极_Debye: f.dipole_debye != null ? Number(f.dipole_debye.toFixed(4)) : '',
                        Mu_X: f.dipole_xyz_debye?.[0] != null ? Number(f.dipole_xyz_debye[0].toFixed(4)) : '',
                        Mu_Y: f.dipole_xyz_debye?.[1] != null ? Number(f.dipole_xyz_debye[1].toFixed(4)) : '',
                        Mu_Z: f.dipole_xyz_debye?.[2] != null ? Number(f.dipole_xyz_debye[2].toFixed(4)) : '',
                        R2_au: f.spatial_extent_r2 != null ? Number(f.spatial_extent_r2.toFixed(2)) : '',
                      }))}
                    />
                  </div>
                  <div className="overflow-x-auto rounded-lg border border-slate-800">
                    <table className="w-full text-[11px] font-mono">
                      <thead className="bg-slate-900 text-slate-400">
                        <tr>
                          <th className="py-1 px-2 text-left">片段</th>
                          <th className="py-1 px-2 text-left">范围</th>
                          <th className="py-1 px-2 text-right">净电荷</th>
                          <th className="py-1 px-2 text-right">|μ| (D)</th>
                          <th className="py-1 px-2 text-right">μx, μy, μz (D)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {fragDipoleRes.fragments.map((f) => (
                          <tr key={f.label}>
                            <td className="py-1 px-2 text-cyan-300 font-semibold">{f.label}</td>
                            <td className="py-1 px-2 text-slate-400">{f.atom_expr}</td>
                            <td className="py-1 px-2 text-right text-slate-200">
                              {f.net_charge?.toFixed(4) ?? '—'}
                            </td>
                            <td className="py-1 px-2 text-right text-amber-300 font-bold">
                              {f.dipole_debye?.toFixed(4) ?? '—'}
                            </td>
                            <td className="py-1 px-2 text-right text-slate-300">
                              {f.dipole_xyz_debye
                                ? f.dipole_xyz_debye.map((v) => v.toFixed(2)).join(', ')
                                : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {fragDipoleRes.pairwise_angles.length > 0 && (
                    <div className="flex flex-wrap gap-2 text-[11px] font-mono">
                      {fragDipoleRes.pairwise_angles.map((pa) => (
                        <span
                          key={pa.pair}
                          className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-emerald-300"
                        >
                          {pa.pair} 夹角: {pa.angle_deg.toFixed(2)}°
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {cdftEntries.length > 0 ? (
              <div className="space-y-3">
                <CdftBarChart entries={cdftEntries} name={(inspection?.file_name || 'mol').replace(/\.[^.]+$/, '')} />
                <div className="overflow-y-auto rounded-xl border border-slate-800">
                <table className="w-full text-xs font-mono">
                  <thead className="bg-slate-900 text-slate-400 sticky top-0">
                    <tr>
                      <th className="py-1.5 px-2 text-left">原子</th>
                      <th className="py-1.5 px-2 text-right">f⁻ (亲电)</th>
                      <th className="py-1.5 px-2 text-right">f⁺ (亲核)</th>
                      <th className="py-1.5 px-2 text-right">Δf (双描述符)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {cdftEntries.map((c) => (
                      <tr key={c.index}>
                        <td className="py-1 px-2 text-slate-200">
                          {c.index}({c.element})
                        </td>
                        <td className="py-1 px-2 text-right text-sky-300">
                          {c.f_minus?.toFixed(4) ?? '—'}
                        </td>
                        <td className="py-1 px-2 text-right text-emerald-300">
                          {c.f_plus?.toFixed(4) ?? '—'}
                        </td>
                        <td className="py-1 px-2 text-right text-violet-300">
                          {c.dual_descriptor?.toFixed(4) ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </div>
            ) : (
              <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-xl">
                点击「计算反应性与总偶极矩」一键获取轨道权重 Fukui 指标及偶极矩/空间范围
              </div>
            )}
          </ResizablePanel>
        }
      />
  );
};
