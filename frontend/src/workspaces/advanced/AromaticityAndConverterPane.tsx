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

export const AromaticityAndConverterPane: React.FC<{ ctrl: AdvancedToolsController }> = ({ ctrl }) => {
  const {
    inspection,
    aromMethod,
    setAromMethod,
    ringAtoms,
    setRingAtoms,
    aromRes,
    setAromaticRings,
    setShowAromaticRings,
    aromCompareItems,
    setAromCompareItems,
    multiRingAppend,
    setMultiRingAppend,
    detectedRings,
    setDetectedRings,
    nicsValues,
    setNicsValues,
    nicsNotice,
    setNicsNotice,
    exportFmt,
    setExportFmt,
    exportedInfo,
    stdout,
    setStdout,
    busy,
    runAromaticity,
    runExport,
  } = ctrl;

  return (
          <div className="space-y-4">
            {/* Aromaticity */}
            <div className="glass-panel rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Hexagon className="w-4 h-4 text-sky-400" />
                  <h3 className="text-sm font-bold text-slate-100">
                    芳香性与电子离域分析 (Menu 25)
                  </h3>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <select
                  value={aromMethod}
                  onChange={(e) => setAromMethod(e.target.value)}
                  className="flex-1 min-w-[160px] bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-100"
                >
                  <option value="HOMA">HOMA 几何芳香性 (Menu 25-6)</option>
                  <option value="Bird">Bird 芳香性指数 (Menu 25-6)</option>
                  <option value="PDI">PDI 对位离域指数 (Menu 15-5)</option>
                  <option value="FLU">FLU 芳香性波动指数 (Menu 15-6)</option>
                  <option value="MCI">MCI 多中心键级 (Menu 25-1)</option>
                  <option value="Shannon">Shannon 芳香性指数 (Menu 2-20)</option>
                </select>
                <button
                  disabled={busy || !inspection}
                  onClick={runAromaticity}
                  className="px-4 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-400/35 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  计算指数
                </button>
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-slate-400 shrink-0">
                    {aromMethod === 'Shannon' ? '环上 BCP 序号' : '环原子序号'}
                  </span>
                  <input
                    type="text"
                    value={ringAtoms}
                    onChange={(e) => setRingAtoms(e.target.value)}
                    placeholder={
                      aromMethod === 'Shannon'
                        ? '先执行左侧 AIM，填入环上 BCP 序号如 13,14,15,16,17,18'
                        : '按成键顺序填入，如 1,2,3,4,5,6'
                    }
                    className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs font-mono text-slate-100"
                  />
                </div>
                <p className="text-[10px] text-slate-500">
                  {aromMethod === 'Shannon'
                    ? '提示：Shannon 芳香性需输入环骨架上各键临界点 (3,-1) 的 CP 序号。'
                    : '提示：请按环上原子成键连接顺序输入序号（逗号分隔，例如苯环 1,2,3,4,5,6）。'}
                </p>
              </div>
              {aromRes && (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-3 gap-2 text-xs font-mono">
                    <div className="p-2 rounded-lg bg-slate-900 border border-slate-800">
                      HOMA: <b className="text-emerald-300">{aromRes.homa !== null && aromRes.homa !== undefined ? aromRes.homa.toFixed(4) : '—'}</b>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-900 border border-slate-800">
                      Bird: <b className="text-cyan-300">{aromRes.bird !== null && aromRes.bird !== undefined ? aromRes.bird.toFixed(4) : '—'}</b>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-900 border border-slate-800">
                      PDI: <b className="text-amber-300">{aromRes.pdi !== null && aromRes.pdi !== undefined ? aromRes.pdi.toFixed(4) : '—'}</b>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-900 border border-slate-800">
                      FLU: <b className="text-violet-300">{aromRes.flu !== null && aromRes.flu !== undefined ? aromRes.flu.toFixed(4) : '—'}</b>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-900 border border-slate-800">
                      MCI: <b className="text-rose-300">{aromRes.mci !== null && aromRes.mci !== undefined ? aromRes.mci.toFixed(4) : '—'}</b>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-900 border border-slate-800">
                      Shannon: <b className="text-sky-300">{aromRes.shannon_index !== null && aromRes.shannon_index !== undefined ? aromRes.shannon_index.toFixed(6) : '—'}</b>
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        const val =
                          aromMethod === 'HOMA' ? aromRes.homa
                            : aromMethod === 'Bird' ? aromRes.bird
                              : aromMethod === 'PDI' ? aromRes.pdi
                                : aromMethod === 'FLU' ? aromRes.flu
                                  : aromMethod === 'MCI' ? aromRes.mci
                                    : aromRes.shannon_index;
                        if (typeof val !== 'number' || !Number.isFinite(val)) return;
                        const label = (inspection?.file_name || 'mol').replace(/\.[^.]+$/, '');
                        const id = `${label}_${aromMethod}_${ringAtoms}`;
                        setAromCompareItems((prev) =>
                          prev.some((x) => x.id === id)
                            ? prev
                            : [...prev, { id, label, value: val, sublabel: aromMethod }],
                        );
                      }}
                      className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-[11px] font-semibold cursor-pointer"
                    >
                      + 加入多分子芳香性对比
                    </button>
                  </div>
                </div>
              )}
              {aromCompareItems.length > 0 && (
                <MultiMolMetricBarChart
                  title="多分子芳香性指数横向对比"
                  unit={aromMethod}
                  items={aromCompareItems}
                  onRemove={(id) => setAromCompareItems((prev) => prev.filter((x) => x.id !== id))}
                  onClear={() => setAromCompareItems([])}
                />
              )}

              {/* Multi-Ring PAH Detection & NICS(0)/NICS(1)_zz Input Generator + NMR Parser */}
              <div className="pt-2.5 border-t border-slate-800 space-y-2 text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={multiRingAppend}
                      onChange={(e) => setMultiRingAppend(e.target.checked)}
                      className="accent-emerald-400"
                    />
                    <span>多环叠加着色模式</span>
                  </label>
                  <button
                    type="button"
                    disabled={!inspection}
                    onClick={() => {
                      if (!inspection) return;
                      const found = detectMolecularRings(inspection.atoms, inspection.bonds || []);
                      setDetectedRings(found);
                      if (found.length > 0) setRingAtoms(found[0].join(','));
                      setNicsNotice(found.length > 0 ? `检测到 ${found.length} 个 5/6 元环` : '未检测到 5/6 元重原子环');
                    }}
                    className="px-2.5 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-sky-200 cursor-pointer disabled:opacity-40"
                  >
                    自动检测分子环
                  </button>
                </div>
                {detectedRings.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {detectedRings.map((ring, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setRingAtoms(ring.join(','))}
                        className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 hover:border-emerald-400/50 text-slate-200 font-mono text-[10px] cursor-pointer"
                      >
                        R{idx + 1}: {ring.join(',')}
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!inspection}
                    onClick={() => {
                      if (!inspection) return;
                      const ringsToUse = detectedRings.length > 0 ? detectedRings : [ringAtoms.split(/[,\s，]+/).map((s) => parseInt(s, 10)).filter((n) => n >= 1)];
                      const geoms = ringsToUse.map((r) => computeRingNicsPoints(inspection.atoms, r)).filter((g): g is NonNullable<typeof g> => Boolean(g));
                      if (geoms.length === 0) { setNicsNotice('请先填写有效环原子序号'); return; }
                      const txt = buildGaussianNicsGjf(inspection.atoms, geoms, inspection.summary?.net_charge ?? 0, inspection.summary?.multiplicity ?? 1);
                      const gjfUrl = URL.createObjectURL(new Blob([txt], { type: 'text/plain;charset=utf-8' }));
                      const a = document.createElement('a');
                      a.href = gjfUrl;
                      a.download = `${(inspection.file_name || 'mol').replace(/\.[^.]+$/, '')}_nics.gjf`;
                      a.click();
                      URL.revokeObjectURL(gjfUrl);
                      setNicsNotice(`已生成 ${geoms.length} 环 NICS(0)/NICS(1) Bq 虚原子 Gaussian 输入 (.gjf)`);
                    }}
                    className="px-2 py-0.5 rounded bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/40 text-indigo-200 cursor-pointer disabled:opacity-40"
                  >
                    导出 NICS .gjf
                  </button>
                  <button
                    type="button"
                    disabled={!inspection}
                    onClick={() => {
                      if (!inspection) return;
                      const ringsToUse = detectedRings.length > 0 ? detectedRings : [ringAtoms.split(/[,\s，]+/).map((s) => parseInt(s, 10)).filter((n) => n >= 1)];
                      const geoms = ringsToUse.map((r) => computeRingNicsPoints(inspection.atoms, r)).filter((g): g is NonNullable<typeof g> => Boolean(g));
                      if (geoms.length === 0) { setNicsNotice('请先填写有效环原子序号'); return; }
                      const txt = buildOrcaNicsInp(inspection.atoms, geoms, inspection.summary?.net_charge ?? 0, inspection.summary?.multiplicity ?? 1);
                      const inpUrl = URL.createObjectURL(new Blob([txt], { type: 'text/plain;charset=utf-8' }));
                      const a = document.createElement('a');
                      a.href = inpUrl;
                      a.download = `${(inspection.file_name || 'mol').replace(/\.[^.]+$/, '')}_nics.inp`;
                      a.click();
                      URL.revokeObjectURL(inpUrl);
                      setNicsNotice(`已生成 ${geoms.length} 环 NICS(0)/NICS(1) Bq 虚原子 ORCA 输入 (.inp)`);
                    }}
                    className="px-2 py-0.5 rounded bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 text-violet-200 cursor-pointer disabled:opacity-40"
                  >
                    导出 NICS .inp
                  </button>
                  <label className="px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 cursor-pointer">
                    导入 NMR 日志解析 NICS
                    <input
                      type="file"
                      accept=".log,.out,.txt"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        const text = await file.text();
                        const ringsToUse = detectedRings.length > 0 ? detectedRings : [ringAtoms.split(/[,\s，]+/).map((s) => parseInt(s, 10)).filter((n) => n >= 1)];
                        const geoms = inspection ? ringsToUse.map((r) => computeRingNicsPoints(inspection.atoms, r)).filter((g): g is NonNullable<typeof g> => Boolean(g)) : [];
                        const parsed = parseGaussianNicsLog(text, geoms.map((g) => g.normal));
                        setNicsValues(parsed);
                        setNicsNotice(parsed.length > 0 ? `已从 ${file.name} 解析出 ${parsed.length} 个 Bq 虚原子 NICS 张量` : '未检测到 Gaussian Bq NMR 屏蔽张量');
                        if (parsed.length > 0 && geoms.length > 0) {
                          const nicsOverlays: AromaticRingOverlay[] = geoms.map((g, idx) => {
                            const n1 = parsed[idx * 2 + 1];
                            const n0 = parsed[idx * 2];
                            const val = n1?.nicsZzPpm ?? n0?.nicsPpm ?? 0;
                            const lbl = n1?.nicsZzPpm != null ? `NICS(1)_zz=${n1.nicsZzPpm.toFixed(1)}` : `NICS(0)=${(n0?.nicsPpm ?? 0).toFixed(1)}`;
                            return {
                              atomIndices: g.atomIndices,
                              method: 'NICS',
                              value: val,
                              label: lbl,
                              color: val <= -10 ? '#10b981' : val < 5 ? '#f59e0b' : '#f43f5e',
                            };
                          });
                          setAromaticRings(nicsOverlays);
                          setShowAromaticRings(true);
                        }
                      }}
                    />
                  </label>
                </div>
                {nicsNotice && <div className="text-[10.5px] text-slate-400">{nicsNotice}</div>}
                {nicsValues.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 font-mono text-[10.5px]">
                    {nicsValues.map((nv) => (
                      <span key={nv.bqIndex} className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-emerald-300">
                        {nv.label}: {nv.nicsPpm.toFixed(2)} ppm
                        {nv.nicsZzPpm != null ? ` (zz: ${nv.nicsZzPpm.toFixed(2)})` : ''}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Multi-format Converter */}
            <div className="glass-panel rounded-2xl p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Share2 className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-bold text-slate-100">
                  波函数与结构格式转换 (Menu 100-2)
                </h3>
              </div>
              <div className="flex gap-2">
                <select
                  value={exportFmt}
                  onChange={(e) => setExportFmt(e.target.value)}
                  className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-100"
                >
                  <option value="xyz">XYZ 笛卡尔坐标 (.xyz)</option>
                  <option value="pdb">PDB 结构格式 (.pdb)</option>
                  <option value="wfn">WFN 波函数格式 (.wfn)</option>
                  <option value="wfx">WFX 扩展波函数 (.wfx)</option>
                  <option value="molden">Molden 格式 (.molden)</option>
                  <option value="mwfn">Multiwfn 现代波函数 (.mwfn)</option>
                <option value="bmwfn">Multiwfn 二进制波函数 (.bmwfn, 2026.12.24+)</option>
                  <option value="fch">Gaussian FCHK (.fch)</option>
                </select>
                <button
                  disabled={busy || !inspection}
                  onClick={runExport}
                  className="px-4 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-400/35 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  转换导出
                </button>
              </div>
              {exportedInfo && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-emerald-300 font-mono">
                      {exportedInfo.filename} ({(exportedInfo.size_bytes / 1024).toFixed(1)} KB)
                    </span>
                    <a
                      href={api.downloadUrl(exportedInfo.exported_path)}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500 text-slate-950 font-bold hover:bg-emerald-400"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>下载文件</span>
                    </a>
                  </div>
                  <pre className="max-h-36 overflow-auto rounded-xl bg-slate-950 border border-slate-800 p-2.5 text-[11px] font-mono text-slate-300">
                    {exportedInfo.preview}
                  </pre>
                </div>
              )}
            </div>

            <div className="glass-panel rounded-2xl p-4">
              <ExpandableConsole
                title="原始计算输出"
                content={stdout}
                placeholder="执行 AIM 或芳香性分析后，Multiwfn 终端输出将显示于此。"
                initialHeight={180}
                onClear={() => setStdout('')}
              />
            </div>
          </div>
  );
};
