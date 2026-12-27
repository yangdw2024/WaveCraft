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

export const AimAndViewportPane: React.FC<{ ctrl: AdvancedToolsController }> = ({ ctrl }) => {
  const {
    inspection,
    cps,
    bondPaths,
    showAimPaths,
    setShowAimPaths,
    aromaticRings,
    setAromaticRings,
    showAromaticRings,
    setShowAromaticRings,
    highlightedAtoms,
    setHighlightedAtoms,
    highlightLabel,
    setHighlightLabel,
    cdftMetric,
    setCdftMetric,
    show3dCdft,
    setShow3dCdft,
    showCdftLabels,
    setShowCdftLabels,
    stdout,
    cdftEntries,
    multipoleRes,
    fragDipoleRes,
    planarityRes,
    show3dDipole,
    setShow3dDipole,
    show3dPlanarity,
    setShow3dPlanarity,
    dipoleStyleOpen,
    setDipoleStyleOpen,
    planarityStyleOpen,
    setPlanarityStyleOpen,
    dipoleStyle,
    setDipoleStyle,
    fragDipoleOverrides,
    setFragDipoleOverrides,
    FRAG_DIPOLE_PALETTE,
    planarityStyle,
    setPlanarityStyle,
    busy,
    memoDipoleVector,
    memoFragmentDipoles,
    cdftOverlay,
    runAim,
  } = ctrl;

  return (
          <div className="space-y-4">
            <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <GitMerge className="w-4 h-4 text-orange-400" />
                <h3 className="text-sm font-bold text-slate-100">
                  AIM QTAIM 临界点拓扑分析
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <ExportToolbar
                  title={`${inspection?.file_name || 'mol'}_aim_cps`}
                  rows={cps}
                  rawText={stdout}
                />
                <button
                  disabled={busy || !inspection}
                  onClick={runAim}
                  className="px-4 py-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                  <span>搜索全部临界点</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 px-1 text-[11px] text-slate-300">
              {(multipoleRes?.dipole_xyz_debye || (fragDipoleRes && fragDipoleRes.fragments.length > 0)) && (
                <>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={show3dDipole}
                      onChange={(e) => setShow3dDipole(e.target.checked)}
                      className="accent-amber-400"
                    />
                    <span>
                      3D 偶极箭头
                      {multipoleRes?.dipole_debye != null ? ` (总 ${multipoleRes.dipole_debye.toFixed(2)} D)` : ''}
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setDipoleStyleOpen(true)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-amber-200 cursor-pointer"
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                    <span>偶极箭头样式</span>
                  </button>
                </>
              )}
              {planarityRes && planarityRes.atom_deviations.length > 0 && (
                <>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={show3dPlanarity}
                      onChange={(e) => {
                        setShow3dPlanarity(e.target.checked);
                        if (e.target.checked) setShow3dCdft(false);
                      }}
                      className="accent-cyan-400"
                    />
                    <span>3D 平面性 BWR 着色 (MPP={planarityRes.mpp_angstrom?.toFixed(3)} Å)</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setPlanarityStyleOpen(true)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 text-cyan-200 cursor-pointer"
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                    <span>平面性 VMD 样式</span>
                  </button>
                </>
              )}
              {bondPaths.length > 0 && (
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showAimPaths}
                    onChange={(e) => setShowAimPaths(e.target.checked)}
                    className="accent-orange-400"
                  />
                  <span>3D AIM 键径 ({bondPaths.length} 条)</span>
                </label>
              )}
              {aromaticRings.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showAromaticRings}
                      onChange={(e) => setShowAromaticRings(e.target.checked)}
                      className="accent-emerald-400"
                    />
                    <span>3D 芳香性环面 ({aromaticRings.length} 环)</span>
                  </label>
                  {aromaticRings.map((r, ri) => (
                    <span key={ri} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 font-mono text-[10px]">
                      {r.label}
                      <button
                        type="button"
                        onClick={() => setAromaticRings((prev) => prev.filter((_, idx) => idx !== ri))}
                        className="hover:text-rose-300 cursor-pointer"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                  {aromaticRings.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setAromaticRings([])}
                      className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-400 hover:text-rose-300 text-[10px] cursor-pointer"
                    >
                      清空环面
                    </button>
                  )}
                </div>
              )}
              {cdftEntries.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={show3dCdft}
                      onChange={(e) => {
                        setShow3dCdft(e.target.checked);
                        if (e.target.checked) setShow3dPlanarity(false);
                      }}
                      className="accent-violet-400"
                    />
                    <span>3D CDFT 着色</span>
                  </label>
                  {show3dCdft && (
                    <>
                      {(
                        [
                          ['dual_descriptor', 'Δf'],
                          ['f_plus', 'f⁺'],
                          ['f_minus', 'f⁻'],
                          ['f_zero', 'f⁰'],
                        ] as [CdftMetric, string][]
                      ).map(([k, lbl]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setCdftMetric(k)}
                          className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold cursor-pointer ${
                            cdftMetric === k
                              ? 'bg-violet-500/25 border-violet-400/60 text-violet-100'
                              : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setShowCdftLabels((v) => !v)}
                        className={`px-2 py-0.5 rounded-md border text-[10.5px] cursor-pointer ${
                          showCdftLabels
                            ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                            : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        数值: {showCdftLabels ? '开' : '关'}
                      </button>
                    </>
                  )}
                </div>
              )}
              {highlightedAtoms.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setHighlightedAtoms([]);
                    setHighlightLabel('');
                  }}
                  className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/40 text-amber-200 cursor-pointer"
                >
                  清除高亮 ({highlightLabel})
                </button>
              )}
            </div>

            <FloatingPlotCard
              open={dipoleStyleOpen}
              title="3D 偶极矩箭头可视化参数"
              subtitle="拖动标题栏移动 · 实时预览"
              storageKey="dipole_style_card"
              onClose={() => setDipoleStyleOpen(false)}
              onReset={() => {
                setDipoleStyle(DEFAULT_DIPOLE_STYLE);
                setFragDipoleOverrides({});
              }}
            >
                <div className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-3 text-xs">
                  <label className="space-y-1">
                    <span className="text-slate-400 block">总偶极箭头颜色</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={dipoleStyle.color}
                        onChange={(e) => setDipoleStyle((s) => ({ ...s, color: e.target.value }))}
                        className="w-8 h-7 rounded bg-transparent cursor-pointer border border-slate-700"
                      />
                      <span className="font-mono text-slate-200">{dipoleStyle.color}</span>
                    </div>
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400 block">长度缩放 ({dipoleStyle.scale.toFixed(2)}×)</span>
                    <input
                      type="range"
                      min={0.3}
                      max={2.5}
                      step={0.05}
                      value={dipoleStyle.scale}
                      onChange={(e) => setDipoleStyle((s) => ({ ...s, scale: Number(e.target.value) }))}
                      className="w-full accent-amber-400"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400 block">箭杆半径 ({dipoleStyle.shaftRadius.toFixed(2)})</span>
                    <input
                      type="range"
                      min={0.04}
                      max={0.28}
                      step={0.01}
                      value={dipoleStyle.shaftRadius}
                      onChange={(e) => setDipoleStyle((s) => ({ ...s, shaftRadius: Number(e.target.value) }))}
                      className="w-full accent-amber-400"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400 block">箭头锥体半径 ({dipoleStyle.headRadius.toFixed(2)})</span>
                    <input
                      type="range"
                      min={0.12}
                      max={0.55}
                      step={0.02}
                      value={dipoleStyle.headRadius}
                      onChange={(e) => setDipoleStyle((s) => ({ ...s, headRadius: Number(e.target.value) }))}
                      className="w-full accent-amber-400"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400 block">箭头长度占比 ({Math.round(dipoleStyle.headLengthRatio * 100)}%)</span>
                    <input
                      type="range"
                      min={0.14}
                      max={0.45}
                      step={0.02}
                      value={dipoleStyle.headLengthRatio}
                      onChange={(e) => setDipoleStyle((s) => ({ ...s, headLengthRatio: Number(e.target.value) }))}
                      className="w-full accent-amber-400"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400 block">总偶极起点</span>
                    <select
                      value={dipoleStyle.originMode}
                      onChange={(e) =>
                        setDipoleStyle((s) => ({ ...s, originMode: e.target.value as 'centroid' | 'origin' }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-slate-100"
                    >
                      <option value="centroid">分子几何中心（推荐）</option>
                      <option value="origin">笛卡尔坐标原点 (0,0,0)</option>
                    </select>
                  </label>
                </div>
                <div className="flex flex-wrap items-center gap-4 pt-3 mt-3 border-t border-slate-800 text-xs text-slate-200">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dipoleStyle.showLabel}
                      onChange={(e) => setDipoleStyle((s) => ({ ...s, showLabel: e.target.checked }))}
                      className="accent-amber-400"
                    />
                    <span>显示 Debye 数值角标</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dipoleStyle.showComponents}
                      onChange={(e) => setDipoleStyle((s) => ({ ...s, showComponents: e.target.checked }))}
                      className="accent-amber-400"
                    />
                    <span>叠加 X/Y/Z 分量箭头</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dipoleStyle.showFragments}
                      onChange={(e) => setDipoleStyle((s) => ({ ...s, showFragments: e.target.checked }))}
                      className="accent-cyan-400"
                    />
                    <span>显示片段偶极箭头</span>
                  </label>
                </div>
                {fragDipoleRes && fragDipoleRes.fragments.length > 0 && (
                  <div className="pt-3 mt-3 border-t border-slate-800 space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-cyan-300">各片段独立样式（颜色 / 长度 / 粗细 / 文字）</span>
                      <button
                        type="button"
                        onClick={() => setFragDipoleOverrides({})}
                        className="text-slate-400 hover:text-slate-200 underline cursor-pointer"
                      >
                        重置全部片段
                      </button>
                    </div>
                    <div className="space-y-2 max-h-[240px] overflow-y-auto pr-1">
                      {fragDipoleRes.fragments.map((f, idx) => {
                        const ov = fragDipoleOverrides[f.label] || {};
                        const defaultCol = FRAG_DIPOLE_PALETTE[idx % FRAG_DIPOLE_PALETTE.length];
                        const effCol = ov.color ?? defaultCol;
                        const effVisible = ov.visible !== false;
                        const effLabel = ov.showLabel !== undefined ? ov.showLabel : dipoleStyle.showLabel;
                        const effScale = ov.scale ?? dipoleStyle.scale;
                        const effShaft = ov.shaftRadius ?? Number((dipoleStyle.shaftRadius * 0.85).toFixed(2));
                        const effHead = ov.headRadius ?? Number((dipoleStyle.headRadius * 0.85).toFixed(2));
                        const updateOv = (patch: Partial<typeof ov>) =>
                          setFragDipoleOverrides((prev) => ({
                            ...prev,
                            [f.label]: { ...(prev[f.label] || {}), ...patch },
                          }));
                        return (
                          <div
                            key={f.label}
                            className="rounded-lg bg-slate-950/80 border border-slate-800 p-2 space-y-1.5 text-[11px]"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={effVisible}
                                  onChange={(e) => updateOv({ visible: e.target.checked })}
                                  className="accent-cyan-400"
                                  title="显示/隐藏该片段箭头"
                                />
                                <input
                                  type="color"
                                  value={effCol}
                                  onChange={(e) => updateOv({ color: e.target.value })}
                                  className="w-6 h-5 rounded bg-transparent cursor-pointer border border-slate-700"
                                  title="该片段箭头颜色"
                                />
                                <span className="font-semibold text-slate-200">{f.label}</span>
                                <span className="text-slate-500 font-mono">
                                  ({f.atom_expr}) · {(f.dipole_debye ?? 0).toFixed(2)} D
                                </span>
                              </div>
                              <label className="flex items-center gap-1 cursor-pointer text-slate-300">
                                <input
                                  type="checkbox"
                                  checked={effLabel}
                                  onChange={(e) => updateOv({ showLabel: e.target.checked })}
                                  className="accent-cyan-400"
                                />
                                <span>文字角标</span>
                              </label>
                            </div>
                            <div className="grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-2">
                              <label className="space-y-0.5">
                                <span className="text-slate-400 block">长度 ({effScale.toFixed(2)}×)</span>
                                <input
                                  type="range"
                                  min={0.3}
                                  max={3.0}
                                  step={0.05}
                                  value={effScale}
                                  onChange={(e) => updateOv({ scale: Number(e.target.value) })}
                                  className="w-full accent-cyan-400"
                                />
                              </label>
                              <label className="space-y-0.5">
                                <span className="text-slate-400 block">箭杆 ({effShaft.toFixed(2)})</span>
                                <input
                                  type="range"
                                  min={0.04}
                                  max={0.28}
                                  step={0.01}
                                  value={effShaft}
                                  onChange={(e) => updateOv({ shaftRadius: Number(e.target.value) })}
                                  className="w-full accent-cyan-400"
                                />
                              </label>
                              <label className="space-y-0.5">
                                <span className="text-slate-400 block">箭头 ({effHead.toFixed(2)})</span>
                                <input
                                  type="range"
                                  min={0.12}
                                  max={0.55}
                                  step={0.02}
                                  value={effHead}
                                  onChange={(e) => updateOv({ headRadius: Number(e.target.value) })}
                                  className="w-full accent-cyan-400"
                                />
                              </label>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </FloatingPlotCard>

            <FloatingPlotCard
              open={planarityStyleOpen}
              title="平面性 (MPP/SDP) VMD 出版级着色参数"
              subtitle="参考 CPK + BWR + 轮廓描边工作流"
              storageKey="planarity_style_card"
              onClose={() => setPlanarityStyleOpen(false)}
              onReset={() => setPlanarityStyle(DEFAULT_PLANARITY_VISUAL)}
            >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer pt-4">
                    <input
                      type="checkbox"
                      checked={planarityStyle.autoLimit}
                      onChange={(e) => setPlanarityStyle((s) => ({ ...s, autoLimit: e.target.checked }))}
                      className="accent-cyan-400"
                    />
                    <span>自动对称色标范围 (±max|d_s|)</span>
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400 block">
                      手动色标上限 (±{planarityStyle.limitAngstrom.toFixed(2)} Å)
                    </span>
                    <input
                      type="number"
                      min={0.1}
                      max={15}
                      step={0.1}
                      disabled={planarityStyle.autoLimit}
                      value={planarityStyle.limitAngstrom}
                      onChange={(e) =>
                        setPlanarityStyle((s) => ({ ...s, limitAngstrom: Math.max(0.1, Number(e.target.value) || 2.0) }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 font-mono text-slate-100 disabled:opacity-40"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400 block">拟合平面透明度 ({Math.round(planarityStyle.planeOpacity * 100)}%)</span>
                    <input
                      type="range"
                      min={0.05}
                      max={0.65}
                      step={0.03}
                      value={planarityStyle.planeOpacity}
                      onChange={(e) => setPlanarityStyle((s) => ({ ...s, planeOpacity: Number(e.target.value) }))}
                      className="w-full accent-cyan-400"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400 block">拟合平面颜色</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={planarityStyle.planeColor}
                        onChange={(e) => setPlanarityStyle((s) => ({ ...s, planeColor: e.target.value }))}
                        className="w-8 h-7 rounded bg-transparent cursor-pointer border border-slate-700"
                      />
                      <span className="font-mono text-slate-200">{planarityStyle.planeColor}</span>
                    </div>
                  </label>
                </div>
                <div className="flex flex-wrap items-center gap-4 pt-3 mt-3 border-t border-slate-800 text-xs text-slate-200">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={planarityStyle.vmdOutline}
                      onChange={(e) => setPlanarityStyle((s) => ({ ...s, vmdOutline: e.target.checked }))}
                      className="accent-cyan-400"
                    />
                    <span>VMD 风格深色描边轮廓</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={planarityStyle.showPlane}
                      onChange={(e) => setPlanarityStyle((s) => ({ ...s, showPlane: e.target.checked }))}
                      className="accent-cyan-400"
                    />
                    <span>叠加最小二乘拟合平面</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={planarityStyle.overflowBlack}
                      onChange={(e) => setPlanarityStyle((s) => ({ ...s, overflowBlack: e.target.checked }))}
                      className="accent-amber-400"
                    />
                    <span>|d_s| 超限深色溢出 (对齐 VMD MPP.vmd)</span>
                  </label>
                </div>
              </FloatingPlotCard>

            <Molecule3DCanvas
              atoms={inspection?.atoms || []}
              bonds={inspection?.bonds || []}
              criticalPoints={cps}
              aimBondPaths={showAimPaths ? bondPaths : undefined}
              aromaticRings={showAromaticRings ? aromaticRings : undefined}
              scalarOverlay={cdftOverlay}
              highlightedAtoms={highlightedAtoms}
              highlightLabel={highlightLabel}
              dipoleVector={memoDipoleVector}
              fragmentDipoles={memoFragmentDipoles}
              dipoleStyle={dipoleStyle}
              atomDeviations={show3dPlanarity ? planarityRes?.atom_deviations : undefined}
              planeEquation={show3dPlanarity ? planarityRes?.plane_equation : undefined}
              planarityStyle={planarityStyle}
              title={`3D 高级量子图谱 (${cps.length} CP${showAimPaths && bondPaths.length ? ` · ${bondPaths.length} 键径` : ''}${showAromaticRings && aromaticRings.length ? ` · ${aromaticRings[0].label}` : ''}${show3dCdft && cdftOverlay ? ` · ${cdftOverlay.title}` : ''}${show3dDipole && multipoleRes?.dipole_xyz_debye ? ' · 偶极矢量' : ''}${show3dPlanarity && planarityRes ? ' · MPP BWR' : ''})`}
              heightClass="h-[420px]"
            />

            <div className="glass-panel rounded-2xl p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-slate-200">
                  临界点数据明细 ({cps.length} 个)
                </h4>
                <ExportToolbar
                  title={`${inspection?.file_name || 'mol'}_aim_critical_points`}
                  rows={cps.map((cp) => ({
                    CP: `#${cp.index}`,
                    类型: cp.cp_type_label,
                    X_A: Number(cp.x.toFixed(5)),
                    Y_A: Number(cp.y.toFixed(5)),
                    Z_A: Number(cp.z.toFixed(5)),
                    rho: cp.rho !== undefined && cp.rho !== null ? Number(cp.rho.toFixed(6)) : '',
                    laplacian: cp.laplacian !== undefined && cp.laplacian !== null ? Number(cp.laplacian.toFixed(6)) : '',
                    ELF: cp.elf !== undefined && cp.elf !== null ? Number(cp.elf.toFixed(6)) : '',
                  }))}
                  rawText={stdout}
                />
              </div>
              <div className="min-h-[160px] max-h-[70vh] resize-y overflow-y-auto rounded-xl border border-slate-800">
                <table className="w-full text-xs font-mono">
                  <thead className="bg-slate-900 text-slate-400 sticky top-0">
                    <tr>
                      <th className="py-1.5 px-2 text-left">CP</th>
                      <th className="py-1.5 px-2 text-left">类型</th>
                      <th className="py-1.5 px-2 text-right">坐标 (Å)</th>
                      <th className="py-1.5 px-2 text-right">ρ(r)</th>
                      <th className="py-1.5 px-2 text-right">∇²ρ(r)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {cps.map((cp) => (
                      <tr key={cp.index} className="hover:bg-slate-800/40">
                        <td className="py-1 px-2 text-slate-300">#{cp.index}</td>
                        <td className="py-1 px-2 text-orange-300">{cp.cp_type_label}</td>
                        <td className="py-1 px-2 text-right text-slate-400">
                          ({cp.x.toFixed(2)}, {cp.y.toFixed(2)}, {cp.z.toFixed(2)})
                        </td>
                        <td className="py-1 px-2 text-right text-sky-300">
                          {cp.rho !== undefined && cp.rho !== null ? cp.rho.toFixed(4) : '—'}
                        </td>
                        <td className="py-1 px-2 text-right text-cyan-300">
                          {cp.laplacian !== undefined && cp.laplacian !== null
                            ? cp.laplacian.toFixed(4)
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <AimBcpScatterChart cps={cps} name={(inspection?.file_name || 'mol').replace(/\.[^.]+$/, '')} />
            </div>
          </div>
  );
};
