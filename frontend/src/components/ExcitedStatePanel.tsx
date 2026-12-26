import React, { useEffect, useRef, useState } from 'react';
import { FolderOpen, Loader2, Sparkles, Copy, Check, Download } from 'lucide-react';
import { api } from '../api/client';
import { isAbortError, useAbortableRequest } from '../hooks/useAbortableRequest';
import { autoSplitFragmentExpr } from '../utils/fragments';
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
  const [busy, setBusy] = useState<'he' | 'nto' | 'ifct' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<ElectronHoleMetrics | null>(null);
  const [iso, setIso] = useState<DualIsosurfaceResult | null>(null);
  const [nto, setNto] = useState<NtoData | null>(null);
  const [ntoFchPath, setNtoFchPath] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [ifctFragExpr, setIfctFragExpr] = useState('');
  const [ifctPart, setIfctPart] = useState<'hirshfeld' | 'mulliken'>('hirshfeld');
  const [ifctRes, setIfctRes] = useState<{
    fragments: { index: number; hole_pct: number; electron_pct: number; delta_population: number; intra_redistribution: number }[];
    transfer_matrix: number[][];
    intrinsic_ct_pct?: number | null;
    intrinsic_le_pct?: number | null;
    apparent_ct_pct?: number | null;
    apparent_le_pct?: number | null;
  } | null>(null);
  const ifctSvgRef = useRef<SVGSVGElement | null>(null);
  const prevMolPathRef = useRef<string | null>(null);
  const { nextSignal, abort: abortPending } = useAbortableRequest();

  useEffect(() => {
    const cur = inspection?.file_path || null;
    if (prevMolPathRef.current && prevMolPathRef.current !== cur) {
      abortPending();
      setBusy(null);
      setExcitLogPath('');
      setStateIndex(1);
      setError(null);
      setMetrics(null);
      setIso(null);
      setNto(null);
      setNtoFchPath(null);
      setIfctRes(null);
      setIfctFragExpr('');
    }
    prevMolPathRef.current = cur;
  }, [inspection?.file_path, abortPending]);

  const runIfct = async () => {
    if (!inspection?.file_path || !excitLogPath.trim()) {
      setError('请先载入基态波函数 (.fch/.fchk) 并选择对应的 TD-DFT 输出文件 (.out/.log)');
      return;
    }
    const frags = ifctFragExpr
      .split(/[;；\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (frags.length < 2) {
      setError('IFCT 至少需要 2 个片段（用分号分隔，如 1-10; 11-26）');
      return;
    }
    const signal = nextSignal();
    setBusy('ifct');
    setError(null);
    try {
      const res = await api.calculateIfct(
        {
          file_path: inspection.file_path,
          excit_log_path: excitLogPath.trim(),
          state_index: stateIndex,
          partition: ifctPart,
          fragments: frags,
        },
        signal
      );
      if (signal.aborted) return;
      setIfctRes(res.ifct);
    } catch (e) {
      if (signal.aborted || isAbortError(e)) return;
      setError(getErrorMessage(e) || 'IFCT 片段间电荷转移分析失败');
    } finally {
      if (!signal.aborted) setBusy(null);
    }
  };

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
    if (!inspection?.file_path || !excitLogPath.trim()) {
      setError('请先载入基态波函数 (.fch/.fchk) 并选择对应的 TD-DFT 输出文件 (.out/.log)');
      return;
    }
    const signal = nextSignal();
    setBusy('he');
    setError(null);
    try {
      const res = await api.calculateElectronHole(
        {
          file_path: inspection.file_path,
          excit_log_path: excitLogPath.trim(),
          state_index: stateIndex,
          grid_quality: gridQuality,
          isovalue,
        },
        signal
      );
      if (signal.aborted) return;
      setMetrics(res.metrics);
      setIso(res.isosurface || null);
    } catch (e) {
      if (signal.aborted || isAbortError(e)) return;
      setError(getErrorMessage(e) || '电子-空穴分析失败');
    } finally {
      if (!signal.aborted) setBusy(null);
    }
  };

  const runNto = async () => {
    if (!inspection?.file_path || !excitLogPath.trim()) {
      setError('请先载入基态波函数 (.fch/.fchk) 并选择对应的 TD-DFT 输出文件 (.out/.log)');
      return;
    }
    const signal = nextSignal();
    setBusy('nto');
    setError(null);
    try {
      const res = await api.calculateNto(
        {
          file_path: inspection.file_path,
          excit_log_path: excitLogPath.trim(),
          state_index: stateIndex,
        },
        signal
      );
      if (signal.aborted) return;
      setNto(res.nto);
      setNtoFchPath(res.nto_fch_path || null);
    } catch (e) {
      if (signal.aborted || isAbortError(e)) return;
      setError(getErrorMessage(e) || 'NTO 分析失败');
    } finally {
      if (!signal.aborted) setBusy(null);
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

      {/* IFCT Interfragment Charge Transfer Matrix Heatmap (Menu 18-8) */}
      <div className="pt-2 border-t border-slate-800 space-y-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-cyan-200">
            IFCT 片段间电荷转移热图 (Menu 18-8)
          </span>
          <button
            type="button"
            disabled={!inspection || inspection.atoms.length < 2}
            onClick={() => {
              const expr = autoSplitFragmentExpr(inspection!.atoms, inspection!.bonds || []);
              if (expr) setIfctFragExpr(expr);
            }}
            className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300 hover:text-white cursor-pointer text-[11px] disabled:opacity-40"
          >
            自动分片
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={ifctFragExpr}
            onChange={(e) => setIfctFragExpr(e.target.value)}
            placeholder="片段原子范围（分号分隔，如 1-10; 11-26）"
            className="flex-1 min-w-[200px] bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 font-mono text-slate-100"
          />
          <select
            value={ifctPart}
            onChange={(e) => setIfctPart(e.target.value as 'hirshfeld' | 'mulliken')}
            className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-slate-200"
          >
            <option value="hirshfeld">Hirshfeld (稳健推荐)</option>
            <option value="mulliken">Mulliken (快速)</option>
          </select>
          <button
            type="button"
            disabled={!!busy || !inspection}
            onClick={runIfct}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/45 text-cyan-200 font-semibold cursor-pointer disabled:opacity-50"
          >
            {busy === 'ifct' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            计算 IFCT 热图
          </button>
        </div>
        {ifctRes && ifctRes.transfer_matrix.length > 0 && (() => {
          const mat = ifctRes.transfer_matrix;
          const n = mat.length;
          const maxV = Math.max(0.01, ...mat.flat());
          const cell = n <= 4 ? 78 : Math.max(46, Math.floor(320 / n));
          const padL = 62, padT = 50, padR = 24, padB = 34;
          const W = padL + n * cell + padR;
          const H = padT + n * cell + padB;
          const exportIfctSvg = () => {
            if (!ifctSvgRef.current) return;
            const xml = new XMLSerializer().serializeToString(ifctSvgRef.current);
            const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `ifct_s${stateIndex}_heatmap.svg`;
            a.click();
            URL.revokeObjectURL(url);
          };
          return (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                <div className="flex flex-wrap gap-2">
                  <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-sky-300">
                    本征 CT: <b>{ifctRes.intrinsic_ct_pct?.toFixed(2) ?? '—'}%</b>
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-emerald-300">
                    本征 LE: <b>{ifctRes.intrinsic_le_pct?.toFixed(2) ?? '—'}%</b>
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-amber-300">
                    表观 CT: <b>{ifctRes.apparent_ct_pct?.toFixed(2) ?? '—'}%</b>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={exportIfctSvg}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-200 cursor-pointer"
                >
                  <Download className="w-3 h-3" /> SVG
                </button>
              </div>
              <div className="overflow-x-auto rounded-xl border border-slate-800 bg-white p-2 inline-block">
                <svg ref={ifctSvgRef} width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block" style={{ fontFamily: 'Arial, sans-serif', background: '#ffffff' }}>
                  <text x={W / 2} y={20} textAnchor="middle" fill="#0f172a" fontSize={12} fontWeight="bold">
                    IFCT 片段间电子转移矩阵 (S{stateIndex}, 单位: e)
                  </text>
                  {mat.map((_, j) => (
                    <text key={`c-${j}`} x={padL + j * cell + cell / 2} y={padT - 8} textAnchor="middle" fill="#0f172a" fontSize={11} fontWeight="bold">
                      至 F{j + 1}
                    </text>
                  ))}
                  {mat.map((row, i) => (
                    <g key={`r-${i}`}>
                      <text x={padL - 8} y={padT + i * cell + cell / 2 + 4} textAnchor="end" fill="#0f172a" fontSize={11} fontWeight="bold">
                        自 F{i + 1}
                      </text>
                      {row.map((val, j) => {
                        const t = Math.min(1, Math.max(0, val / maxV));
                        const r = Math.round(239 * (1 - t) + 14 * t);
                        const g = Math.round(246 * (1 - t) + 116 * t);
                        const b = Math.round(255 * (1 - t) + 144 * t);
                        return (
                          <g key={`cell-${i}-${j}`}>
                            <rect x={padL + j * cell} y={padT + i * cell} width={cell - 2} height={cell - 2} rx={5} fill={`rgb(${r},${g},${b})`} stroke="#ffffff" strokeWidth={1.5} />
                            <text x={padL + j * cell + (cell - 2) / 2} y={padT + i * cell + (cell - 2) / 2 + 4} textAnchor="middle" fill={t > 0.55 ? '#ffffff' : '#0f172a'} fontSize={11} fontWeight="bold">
                              {val.toFixed(4)}
                            </text>
                          </g>
                        );
                      })}
                    </g>
                  ))}
                  <text x={W / 2} y={H - 10} textAnchor="middle" fill="#64748b" fontSize={9.5}>
                    对角线: 片段内局域重分布 (LE) · 非对角线: F_i → F_j 电荷转移电子数 (CT)
                  </text>
                </svg>
              </div>
            </div>
          );
        })()}
      </div>
    </div>
  );
};
