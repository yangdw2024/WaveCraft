import { useIsosurfaceRequest } from '../hooks/useIsosurfaceRequest';
import React, { useEffect, useRef, useState } from 'react';
import { Boxes, Cpu, Loader2, Palette, Sparkles, Zap } from 'lucide-react';
import { api } from '../api/client';
import type { DualIsosurfaceResult, MoleculeInspection } from '../types/quantum';
import { Molecule3DCanvas } from '../components/Molecule3DCanvas';
import { ResizableSplitPane } from '../components/ResizableSplitPane';
import { CapabilityNotice } from '../components/CapabilityNotice';
import { ColorSwatchButton } from '../components/ColorPickerDialog';
import {
  computeZeroDiskMoSurface,
  probeWebGpuSupport,
  reextractZeroDiskMoSurface,
  type WebGpuProbeStatus,
  type ZeroDiskMoCachedVolume,
} from '../utils/webgpuMo/zeroDiskMoClient';
import {
  AtomCoordinatesPanel,
  StructureGeometryPanel,
  useGeometryTables,
} from './orbital/GeometryAndCoordsPanels';
import { OrbitalIrrepAndIntegralPanel } from './orbital/OrbitalIrrepAndIntegralPanel';
import type { OrbitalIrrepReport } from '../types/irrepIntegrals';

const ORBITAL_COLOR_PRESETS: Array<{ id: string; label: string; pos: string; neg: string }> = [
  { id: 'blue-red', label: '经典蓝/红', pos: '#0ea5e9', neg: '#f43f5e' },
  { id: 'cyan-violet', label: '期刊青/紫', pos: '#06b6d4', neg: '#8b5cf6' },
  { id: 'gaussview', label: 'GaussView 绿/红', pos: '#16a34a', neg: '#dc2626' },
  { id: 'green-purple', label: '绿/紫 (Chem. Mater.)', pos: '#10b981', neg: '#9333ea' },
  { id: 'okabe', label: '蓝/金 (Nature 色盲友好)', pos: '#0072B2', neg: '#E69F00' },
  { id: 'teal-orange', label: '青/橙 (Adv. Mater.)', pos: '#0d9488', neg: '#f97316' },
];

const ZERO_DISK_EXTS = new Set(['fch', 'fchk', 'molden', 'wfn', 'wfx', 'mwfn', 'bmwfn']);

function supportsZeroDiskGto(inspection: MoleculeInspection | null): boolean {
  if (!inspection) return false;
  const fname = (inspection.file_name || inspection.file_path || '').toLowerCase();
  if (fname.endsWith('.molden.input')) return true;
  const ext = (inspection.extension || '').toLowerCase().replace(/^\./, '');
  return ZERO_DISK_EXTS.has(ext);
}

interface Props {
  inspection: MoleculeInspection | null;
}

export const StructureOrbitalWorkspace: React.FC<Props> = ({ inspection }) => {
  const [orbitalIdx, setOrbitalIdx] = useState<number>(1);
  const [engineMode, setEngineMode] = useState<'webgpu-zerodisk' | 'multiwfn'>('webgpu-zerodisk');
  const [webgpuStatus, setWebgpuStatus] = useState<WebGpuProbeStatus | null>(null);
  const [zeroDiskVolume, setZeroDiskVolume] = useState<ZeroDiskMoCachedVolume | null>(null);
  const [gridQuality, setGridQuality] = useState<string>('Medium');
  const [isovalue, setIsovalue] = useState<number>(0.03);
  const [isoOpacity, setIsoOpacity] = useState<number>(0.68);
  const [isoPosColor, setIsoPosColor] = useState<string>('#0ea5e9');
  const [isoNegColor, setIsoNegColor] = useState<string>('#f43f5e');
  const [cubeId, setCubeId] = useState<string | null>(null);
  const [isosurface, setIsosurface] = useState<DualIsosurfaceResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [durationMs, setDurationMs] = useState<number | null>(null);
  const [scRepeats, setScRepeats] = useState<[number, number, number]>([1, 1, 1]);
  const [scBusy, setScBusy] = useState(false);
  const [supercellData, setSupercellData] = useState<{
    atoms: NonNullable<MoleculeInspection['atoms']>;
    bonds: NonNullable<MoleculeInspection['bonds']>;
    unit_cell: NonNullable<NonNullable<MoleculeInspection['summary']>['unit_cell']>;
    repeats: [number, number, number];
    formula: string;
  } | null>(null);
  const [isoFullRes, setIsoFullRes] = useState(false);
  const [highlightedAtoms, setHighlightedAtoms] = useState<number[]>([]);
  const [highlightLabel, setHighlightLabel] = useState<string>('');
  const [irrepReport, setIrrepReport] = useState<OrbitalIrrepReport | null>(null);

  const zeroDiskAbortRef = useRef<AbortController | null>(null);
  const isoRequest = useIsosurfaceRequest(cubeId, setIsosurface, setError);
  const canZeroDisk = supportsZeroDiskGto(inspection);

  useEffect(() => {
    let alive = true;
    probeWebGpuSupport().then((st) => {
      if (alive) setWebgpuStatus(st);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (inspection?.summary?.homo_index) {
      setOrbitalIdx(inspection.summary.homo_index);
    } else {
      setOrbitalIdx(1);
    }
    setEngineMode(supportsZeroDiskGto(inspection) ? 'webgpu-zerodisk' : 'multiwfn');
    setZeroDiskVolume(null);
    setCubeId(null);
    setIsosurface(null);
    setError(null);
    setSupercellData(null);
    setScRepeats([1, 1, 1]);
    setIrrepReport(null);
  }, [inspection?.file_path]);

  const applySupercell = async (na: number, nb: number, nc: number) => {
    const cell = inspection?.summary?.unit_cell;
    if (!inspection || !cell) return;
    setScRepeats([na, nb, nc]);
    if (na === 1 && nb === 1 && nc === 1) {
      setSupercellData(null);
      return;
    }
    setScBusy(true);
    setError(null);
    try {
      const res = await api.buildSupercell({
        atoms: inspection.atoms,
        unit_cell: cell,
        na,
        nb,
        nc,
      });
      setSupercellData(res);
    } catch (e: unknown) {
      setError((e instanceof Error ? e.message : String(e)) || '构建超胞失败');
    } finally {
      setScBusy(false);
    }
  };

  const runOrbitalCube = async (targetOrb?: number, forcedMode?: 'webgpu-zerodisk' | 'multiwfn') => {
    if (!inspection) return;
    isoRequest.cancel();
    zeroDiskAbortRef.current?.abort();
    const ctrl = new AbortController();
    zeroDiskAbortRef.current = ctrl;

    const orb = targetOrb ?? orbitalIdx;
    const activeMode = forcedMode ?? (canZeroDisk ? engineMode : 'multiwfn');
    setOrbitalIdx(orb);
    setBusy(true);
    setError(null);

    try {
      if (activeMode === 'webgpu-zerodisk' && canZeroDisk) {
        const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const basisRes = await api.getZeroDiskOrbitalBasis(
          inspection.file_path,
          orb,
          gridQuality,
          ctrl.signal
        );
        const { volume, surface } = await computeZeroDiskMoSurface(
          basisRes.payload,
          isovalue,
          true,
          ctrl.signal
        );
        const totalMs = Math.max(
          1,
          Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0)
        );
        setCubeId(null);
        setZeroDiskVolume(volume);
        setIsosurface(surface);
        setDurationMs(totalMs);
      } else {
        const res = await api.computeOrbitalCube(
          inspection.file_path,
          orb,
          gridQuality,
          isovalue,
          ctrl.signal,
          isoFullRes
        );
        setZeroDiskVolume(null);
        setCubeId(res.cube_id);
        setIsosurface(res.isosurface);
        setDurationMs(res.duration_ms);
      }
    } catch (e: unknown) {
      if (ctrl.signal.aborted) return;
      const msg = (e instanceof Error ? e.message : String(e)) || '计算轨道等值面失败';
      // Seamless automatic fallback to Multiwfn if a synthetic test stub has all-zero MO coefficients
      if (activeMode === 'webgpu-zerodisk' && msg.includes('全为 0')) {
        try {
          const res = await api.computeOrbitalCube(
            inspection.file_path,
            orb,
            gridQuality,
            isovalue,
            ctrl.signal,
            isoFullRes
          );
          setEngineMode('multiwfn');
          setZeroDiskVolume(null);
          setCubeId(res.cube_id);
          setIsosurface(res.isosurface);
          setDurationMs(res.duration_ms);
          return;
        } catch {
          // keep original error if Multiwfn is also unavailable
        }
      }
      setError(msg);
    } finally {
      if (!ctrl.signal.aborted) {
        setBusy(false);
      }
    }
  };

  const handleIsoChange = (newIso: number) => {
    setIsovalue(newIso);
    if (zeroDiskVolume && !cubeId) {
      zeroDiskAbortRef.current?.abort();
      const ctrl = new AbortController();
      zeroDiskAbortRef.current = ctrl;
      reextractZeroDiskMoSurface(zeroDiskVolume, newIso, true, ctrl.signal)
        .then((surf) => {
          if (!ctrl.signal.aborted) setIsosurface(surf);
        })
        .catch(() => {});
      return;
    }
    isoRequest.request(newIso, isoFullRes ? { full_res: true } : undefined);
  };

  const handleToggleIsoFullRes = (nextFullRes: boolean) => {
    setIsoFullRes(nextFullRes);
    if (zeroDiskVolume && !cubeId) {
      reextractZeroDiskMoSurface(zeroDiskVolume, isovalue, nextFullRes)
        .then((surf) => setIsosurface(surf))
        .catch(() => {});
      return;
    }
    isoRequest.request(isovalue, nextFullRes ? { full_res: true } : undefined);
  };

  const homo = inspection?.summary?.homo_index;
  const lumo = inspection?.summary?.lumo_index;
  const selectedOrbInfo = inspection?.orbitals.find((o) => o.index === orbitalIdx);
  const geometryTables = useGeometryTables(inspection);

  return (
    <ResizableSplitPane
      storageKey="structure_orbital"
      defaultSplit={62}
      left={
        <div className="space-y-4">
          <CapabilityNotice
            inspection={inspection}
            needs={['orbital_surface']}
            title="当前文件仅支持三维结构与几何测量；HOMO/LUMO 轨道等值面不可用"
          />
          {inspection?.summary?.unit_cell && (
            <div className="glass-panel rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 font-mono text-[11px] text-cyan-200">
                <span className="font-semibold text-cyan-300">晶胞超胞 (PBC)</span>
                <span>
                  a={(supercellData?.unit_cell.a ?? inspection.summary.unit_cell.a).toFixed(2)} Å ·
                  b={(supercellData?.unit_cell.b ?? inspection.summary.unit_cell.b).toFixed(2)} Å ·
                  c={(supercellData?.unit_cell.c ?? inspection.summary.unit_cell.c).toFixed(2)} Å
                </span>
                {supercellData && (
                  <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/40 text-cyan-200">
                    {supercellData.repeats.join('×')} · {supercellData.atoms.length} 原子
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {(['a', 'b', 'c'] as const).map((axis, idx) => (
                  <label
                    key={axis}
                    className="flex items-center gap-1 text-[11px] text-slate-300 font-mono"
                  >
                    {axis}
                    <select
                      value={scRepeats[idx]}
                      onChange={(e) => {
                        const next: [number, number, number] = [...scRepeats] as [
                          number,
                          number,
                          number,
                        ];
                        next[idx] = Number(e.target.value);
                        setScRepeats(next);
                      }}
                      className="bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-slate-100 text-[11px]"
                    >
                      {[1, 2, 3, 4, 5].map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                <button
                  type="button"
                  disabled={scBusy}
                  onClick={() => applySupercell(scRepeats[0], scRepeats[1], scRepeats[2])}
                  className="px-2.5 py-1 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 hover:bg-cyan-500/30 font-semibold text-[11px] cursor-pointer disabled:opacity-50"
                >
                  {scBusy ? '生成中…' : '应用超胞'}
                </button>
                {supercellData && (
                  <button
                    type="button"
                    onClick={() => applySupercell(1, 1, 1)}
                    className="px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 hover:text-white text-[11px] cursor-pointer"
                  >
                    还原单胞
                  </button>
                )}
              </div>
            </div>
          )}
          <Molecule3DCanvas
            atoms={supercellData?.atoms || inspection?.atoms || []}
            bonds={supercellData?.bonds || inspection?.bonds || []}
            unitCell={supercellData?.unit_cell || inspection?.summary?.unit_cell}
            isosurface={isosurface}
            isoOpacity={isoOpacity}
            isoPosColor={isoPosColor}
            isoNegColor={isoNegColor}
            onIsoOpacityChange={setIsoOpacity}
            isoFullRes={zeroDiskVolume ? true : isoFullRes}
            onToggleIsoFullRes={handleToggleIsoFullRes}
            highlightedAtoms={highlightedAtoms}
            highlightLabel={highlightLabel}
            title={
              isosurface
                ? `3D 分子轨道 #${orbitalIdx} 等值面 (±${isovalue.toFixed(3)} a.u.${zeroDiskVolume ? ' · 零落盘 WGSL' : ''})`
                : '3D 分子结构交互测量视口'
            }
            heightClass="h-[540px]"
          />

          <StructureGeometryPanel
            inspection={inspection}
            geometryTables={geometryTables}
            highlightedAtoms={highlightedAtoms}
            onSelectHighlight={(atoms, label) => {
              setHighlightedAtoms(atoms);
              setHighlightLabel(label);
            }}
          />
        </div>
      }
      right={
        <div className="space-y-4">
          <div className="glass-panel rounded-2xl p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Boxes className="w-4 h-4 text-sky-400" />
                <h3 className="text-sm font-bold text-slate-100">3D 分子轨道等值面引擎</h3>
              </div>
              {durationMs !== null && (
                <span className="text-[11px] font-mono text-emerald-400">
                  {durationMs < 1000 ? `${durationMs} ms` : `${(durationMs / 1000).toFixed(2)}s`}
                </span>
              )}
            </div>

            {/* Dual-Engine Selector: WebGPU WGSL Zero-Disk vs Multiwfn Cube */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={!canZeroDisk && !!inspection}
                onClick={() => setEngineMode('webgpu-zerodisk')}
                title="直接解析 .fchk/.molden/.wfn/.wfx 基组并通过 WebGPU WGSL 计算着色器在显存内实时求值，无需生成磁盘 .cub 文件或启动 Multiwfn"
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-40 ${
                  engineMode === 'webgpu-zerodisk' && (canZeroDisk || !inspection)
                    ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Zap className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">WebGPU 零落盘预览</span>
              </button>
              <button
                type="button"
                onClick={() => setEngineMode('multiwfn')}
                title="调用本机 Multiwfn 菜单 5 → 4 生成标准轨道 .cub 并提取等值面"
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  engineMode === 'multiwfn' || (!canZeroDisk && !!inspection)
                    ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Cpu className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Multiwfn Cube (5→4)</span>
              </button>
            </div>

            {engineMode === 'webgpu-zerodisk' && (canZeroDisk || !inspection) ? (
              <div className="px-2.5 py-2 rounded-xl bg-slate-900/80 border border-slate-800 text-[11px] text-slate-300 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-cyan-300">
                    {webgpuStatus?.available ? 'WGSL GPU 计算着色器已就绪' : '离主线程 Worker 内存直算已就绪'}
                  </span>
                  <span className="font-mono text-[10px] text-slate-400 truncate max-w-[160px]">
                    {zeroDiskVolume
                      ? `${zeroDiskVolume.payload.num_primitives} 原函数 · ${zeroDiskVolume.payload.grid_dims.join('×')}`
                      : '零 .cub 落盘 · 免外部进程'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  内存直读 GTO 壳层与球谐/笛卡尔系数，滑块拖动阈值零网络往返实时重提双相等值面。
                </p>
              </div>
            ) : (
              <p className="text-xs text-slate-400 leading-relaxed">
                调用 Multiwfn <code className="text-sky-300">菜单 5 → 4</code>{' '}
                导出轨道三维网格，并由 Rust Marching Cubes 实时提取正负双相（蓝/红）等值面。
              </p>
            )}

            {homo && (
              <div className="grid grid-cols-4 gap-1.5">
                {[
                  { label: 'HOMO-1', idx: Math.max(1, homo - 1) },
                  { label: 'HOMO', idx: homo },
                  { label: 'LUMO', idx: lumo || homo + 1 },
                  { label: 'LUMO+1', idx: (lumo || homo + 1) + 1 },
                ].map((btn) => (
                  <button
                    key={btn.label}
                    disabled={busy || !inspection}
                    onClick={() => runOrbitalCube(btn.idx)}
                    className={`py-1.5 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                      orbitalIdx === btn.idx
                        ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                        : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-sky-500/40'
                    }`}
                  >
                    {btn.label} (#{btn.idx})
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">轨道序号</label>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, inspection?.orbitals.length || 999)}
                  value={orbitalIdx}
                  onChange={(e) => setOrbitalIdx(Math.max(1, Number(e.target.value)))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-200"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">网格精度</label>
                <select
                  value={gridQuality}
                  onChange={(e) => setGridQuality(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-200"
                >
                  <option value="Coarse">粗糙 (极速预览)</option>
                  <option value="Medium">中等 (推荐平衡)</option>
                  <option value="Fine">精细 (发表级)</option>
                </select>
              </div>
            </div>

            {selectedOrbInfo && (
              <div className="px-3 py-2 rounded-xl bg-slate-900/80 border border-slate-800 text-xs flex flex-wrap items-center justify-between gap-1.5 font-mono">
                <span className="text-slate-300 flex items-center gap-1.5">
                  <span>MO #{selectedOrbInfo.index} {selectedOrbInfo.label || ''}</span>
                  {(() => {
                    const ir = irrepReport?.orbitals.find((o) => o.index === selectedOrbInfo.index);
                    return ir ? (
                      <span className="px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-400/40 text-violet-200 text-[10.5px]">
                        {ir.irrep} · {ir.purity_pct.toFixed(1)}%
                      </span>
                    ) : null;
                  })()}
                </span>
                <span className="text-cyan-300">
                  {selectedOrbInfo.energy_ev.toFixed(3)} eV (Occ {selectedOrbInfo.occupancy})
                </span>
              </div>
            )}

            <div>
              <div className="flex justify-between items-center text-[11px] text-slate-300 mb-1">
                <span>等值面阈值 (Isovalue)</span>
                <div className="flex items-center gap-1 font-mono text-sky-300">
                  <span>±</span>
                  <input
                    type="number"
                    step={0.002}
                    min={0.0005}
                    value={isovalue}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      if (Number.isFinite(v) && v > 0) handleIsoChange(v);
                    }}
                    className="w-20 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[11px] text-sky-300"
                    title="可直接输入任意正等值面阈值"
                  />
                  <span>a.u.</span>
                </div>
              </div>
              <input
                type="range"
                min={0.005}
                max={0.12}
                step={0.005}
                value={Math.min(0.12, Math.max(0.005, isovalue))}
                onChange={(e) => handleIsoChange(parseFloat(e.target.value))}
                className="w-full accent-sky-400 cursor-pointer"
              />
            </div>

            <div className="space-y-2 pt-1 border-t border-slate-800/80">
              <div className="flex items-center justify-between text-[11px] text-slate-300">
                <span className="flex items-center gap-1.5 font-semibold">
                  <Palette className="w-3.5 h-3.5 text-cyan-400" />
                  <span>轨道正负相位配色</span>
                </span>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1 text-[10px] text-slate-300 cursor-pointer">
                    <input
                      type="color"
                      value={isoPosColor}
                      onChange={(e) => setIsoPosColor(e.target.value)}
                      className="w-4 h-4 rounded bg-transparent border-0 p-0 cursor-pointer"
                      title="自选正相位 (+) 颜色"
                    />
                    <span>正相(+)</span>
                  </label>
                  <label className="inline-flex items-center gap-1 text-[10px] text-slate-300 cursor-pointer">
                    <input
                      type="color"
                      value={isoNegColor}
                      onChange={(e) => setIsoNegColor(e.target.value)}
                      className="w-4 h-4 rounded bg-transparent border-0 p-0 cursor-pointer"
                      title="自选负相位 (-) 颜色"
                    />
                    <span>负相(-)</span>
                  </label>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ORBITAL_COLOR_PRESETS.map((p) => {
                  const active =
                    isoPosColor.toLowerCase() === p.pos.toLowerCase() &&
                    isoNegColor.toLowerCase() === p.neg.toLowerCase();
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setIsoPosColor(p.pos);
                        setIsoNegColor(p.neg);
                      }}
                      className={`px-2 py-1 rounded-lg border text-[10px] flex items-center gap-1.5 transition cursor-pointer ${
                        active
                          ? 'bg-sky-500/20 border-sky-400 text-sky-100 font-semibold'
                          : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: p.pos }}
                      />
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: p.neg }}
                      />
                      <span className="whitespace-nowrap">{p.label}</span>
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-2 mt-2 pt-2 border-t border-slate-800/70">
                <span className="text-[10px] text-slate-400 shrink-0">自定义调色板:</span>
                <ColorSwatchButton
                  value={isoPosColor}
                  onChange={setIsoPosColor}
                  title="自定义正相位 (+) 轨道颜色"
                  label="正相位 (+)"
                  className="flex-1 justify-center"
                />
                <ColorSwatchButton
                  value={isoNegColor}
                  onChange={setIsoNegColor}
                  title="自定义负相位 (−) 轨道颜色"
                  label="负相位 (−)"
                  className="flex-1 justify-center"
                />
              </div>
            </div>

            <button
              disabled={busy || !inspection}
              onClick={() => runOrbitalCube()}
              className="w-full py-2.5 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 hover:from-sky-400 hover:to-cyan-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50"
            >
              {busy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : engineMode === 'webgpu-zerodisk' && canZeroDisk ? (
                <Zap className="w-4 h-4" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              <span>
                {busy
                  ? '正在生成三维轨道网格...'
                  : engineMode === 'webgpu-zerodisk' && canZeroDisk
                    ? '零落盘极速渲染 3D 分子轨道'
                    : '计算并渲染 3D 分子轨道'}
              </span>
            </button>

            {error && (
              <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                {error}
              </div>
            )}
          </div>

          <OrbitalIrrepAndIntegralPanel
            inspection={inspection}
            activeOrbitalIdx={orbitalIdx}
            onSelectOrbital={(idx) => runOrbitalCube(idx)}
            onIrrepReportReady={setIrrepReport}
          />

          <AtomCoordinatesPanel
            inspection={inspection}
            highlightedAtoms={highlightedAtoms}
            onSelectHighlight={(atoms, label) => {
              setHighlightedAtoms(atoms);
              setHighlightLabel(label);
            }}
          />
        </div>
      }
    />
  );
};
