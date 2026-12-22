import React, { useState } from 'react';
import { FolderOpen, Loader2, Sparkles, Copy, Check } from 'lucide-react';
import { api } from '../api/client';
import { getErrorMessage } from '../utils/error';
import type { DualIsosurfaceResult, MoleculeInspection } from '../types/quantum';
import { Molecule3DCanvas } from './Molecule3DCanvas';

interface ElectronHoleMetrics {
  excitation_energy_ev?: number | null;
  d_index_angstrom?: number | null;
  sr_index?: number | null;
  h_index_angstrom?: number | null;
  h_ct_angstrom?: number | null;
  t_index_angstrom?: number | null;
  hdi?: number | null;
  edi?: number | null;
  hole_rmsd_angstrom?: number | null;
  electron_rmsd_angstrom?: number | null;
}

interface NtoData {
  eigenvalues: number[];
  eigenvalue_sum?: number | null;
  dominant_weight_pct?: number | null;
}

export const ExcitedStatePanel: React.FC<{ inspection: MoleculeInspection | null }> = ({
  inspection,
}) => {
  const [excitLogPath, setExcitLogPath] = useState('');
  const [stateIndex, setStateIndex] = useState(1);
  const [gridQuality, setGridQuality] = useState<'low' | 'medium' | 'high'>('low');
  const [isovalue, setIsovalue] = useState(0.002);
  const [busy, setBusy] = useState<'he' | 'nto' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<ElectronHoleMetrics | null>(null);
  const [iso, setIso] = useState<DualIsosurfaceResult | null>(null);
  const [nto, setNto] = useState<NtoData | null>(null);
  const [ntoFchPath, setNtoFchPath] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleBrowseLog = async () => {
    try {
      const res = await api.openNativeFileDialog();
      if (!res.cancelled && res.file_path) {
        setExcitLogPath(res.file_path);
      }
    } catch (e) {
      setError(getErrorMessage(e) || '打开文件选择框失败');
    }
  };

  const runHoleElectron = async () => {
    if (!inspection || !excitLogPath.trim()) {
      setError('请先载入基态波函数 (.fch/.fchk) 并选择对应的 TD-DFT 输出文件 (.out/.log)');
      return;
    }
    setBusy('he');
    setError(null);
    try {
      const res = await api.calculateElectronHole({
        file_path: inspection.file_path,
        excit_log_path: excitLogPath.trim(),
        state_index: stateIndex,
        grid_quality: gridQuality,
        isovalue,
      });
      setMetrics(res.metrics);
      setIso(res.isosurface || null);
    } catch (e) {
      setError(getErrorMessage(e) || '电子-空穴分析失败');
    } finally {
      setBusy(null);
    }
  };

  const runNto = async () => {
    if (!inspection || !excitLogPath.trim()) {
      setError('请先载入基态波函数 (.fch/.fchk) 并选择对应的 TD-DFT 输出文件 (.out/.log)');
      return;
    }
    setBusy('nto');
    setError(null);
    try {
      const res = await api.calculateNto({
        file_path: inspection.file_path,
        excit_log_path: excitLogPath.trim(),
        state_index: stateIndex,
      });
      setNto(res.nto);
      setNtoFchPath(res.nto_fch_path || null);
    } catch (e) {
      setError(getErrorMessage(e) || 'NTO 分析失败');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="glass-panel rounded-2xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-sky-400" />
          <h3 className="text-sm font-bold text-slate-100">
            激发态电子-空穴分析 (Menu 18-1) &amp; NTO 自然跃迁轨道 (Menu 18-6)
          </h3>
        </div>
        <span className="text-[10.5px] font-mono text-slate-400">
          蓝 = 空穴 (Hole) · 绿 = 电子 (Electron)
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <input
          value={excitLogPath}
          onChange={(e) => setExcitLogPath(e.target.value)}
          placeholder="选择对应的 TD-DFT 输出文件 (.out / .log，如 D-pi-A.out)"
          className="flex-1 min-w-[240px] bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 font-mono text-slate-100"
        />
        <button
          type="button"
          onClick={handleBrowseLog}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 cursor-pointer"
        >
          <FolderOpen className="w-3.5 h-3.5" />
          浏览
        </button>
        <label className="inline-flex items-center gap-1 text-slate-300">
          激发态 S
          <input
            type="number"
            min={1}
            max={50}
            value={stateIndex}
            onChange={(e) => setStateIndex(Math.max(1, Number(e.target.value) || 1))}
            className="w-14 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 font-mono text-slate-100"
          />
        </label>
        <select
          value={gridQuality}
          onChange={(e) => setGridQuality(e.target.value as 'low' | 'medium' | 'high')}
          className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-slate-200"
        >
          <option value="low">低网格 (快速)</option>
          <option value="medium">中等网格</option>
          <option value="high">精细网格</option>
        </select>
        <label className="inline-flex items-center gap-1 text-slate-300">
          ISO
          <input
            type="number"
            step={0.0005}
            min={0.0001}
            max={0.05}
            value={isovalue}
            onChange={(e) => setIsovalue(Math.max(0.0001, Number(e.target.value) || 0.002))}
            className="w-20 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 font-mono text-slate-100"
          />
        </label>
        <button
          type="button"
          disabled={!!busy || !inspection}
          onClick={runHoleElectron}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/45 text-sky-200 font-semibold cursor-pointer disabled:opacity-50"
        >
          {busy === 'he' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          计算电子-空穴
        </button>
        <button
          type="button"
          disabled={!!busy || !inspection}
          onClick={runNto}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/45 text-emerald-200 font-semibold cursor-pointer disabled:opacity-50"
        >
          {busy === 'nto' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          生成 NTO
        </button>
      </div>

      {error && (
        <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {error}
        </div>
      )}

      {metrics && (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-2 text-xs font-mono">
          {[
            ['激发能 E', metrics.excitation_energy_ev, 'eV'],
            ['D 指数', metrics.d_index_angstrom, 'Å'],
            ['Sr 指数', metrics.sr_index, ''],
            ['H 指数', metrics.h_index_angstrom, 'Å'],
            ['t 指数', metrics.t_index_angstrom, 'Å'],
            ['HDI (空穴)', metrics.hdi, ''],
            ['EDI (电子)', metrics.edi, ''],
          ].map(([lbl, val, unit]) => (
            <div key={String(lbl)} className="p-2 rounded-lg bg-slate-900 border border-slate-800">
              <div className="text-[10px] text-slate-400">{lbl}</div>
              <div className="text-cyan-300 font-bold">
                {typeof val === 'number' ? `${val.toFixed(3)} ${unit}` : '—'}
              </div>
            </div>
          ))}
        </div>
      )}

      {iso && (
        <Molecule3DCanvas
          atoms={inspection?.atoms || []}
          bonds={inspection?.bonds || []}
          isosurface={iso}
          isoPosColor="#2563eb"
          isoNegColor="#10b981"
          isoOpacity={0.85}
          title={`S${stateIndex} 电子-空穴分布（蓝=空穴 · 绿=电子 · iso=${isovalue}）`}
          heightClass="h-[380px]"
        />
      )}

      {nto && nto.eigenvalues.length > 0 && (
        <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-emerald-300">
              NTO 主跃迁权重：{nto.dominant_weight_pct?.toFixed(2) ?? '—'}%（特征值总和 {nto.eigenvalue_sum?.toFixed(4) ?? '—'}）
            </span>
            {ntoFchPath && (
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(ntoFchPath);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-200 cursor-pointer"
              >
                {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                复制 NTO .fch 路径
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
            {nto.eigenvalues.slice(0, 8).map((ev, i) => (
              <span key={i} className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-200">
                NTO#{i + 1}: <b className={i === 0 ? 'text-emerald-300' : 'text-slate-300'}>{(ev * 100).toFixed(2)}%</b>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
