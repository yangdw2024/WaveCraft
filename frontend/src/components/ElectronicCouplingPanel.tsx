import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FolderOpen, GitMerge, Loader2, Play, Sparkles, Download } from 'lucide-react';
import { api } from '../api/client';
import { isAbortError, useAbortableRequest } from '../hooks/useAbortableRequest';
import type { MoleculeInspection, TransferIntegralPair, TransferIntegralResult } from '../types/quantum';
import { autoSplitFragmentExpr } from '../utils/fragments';
import { getErrorMessage } from '../utils/error';
import { ExportToolbar } from './ExportToolbar';

type HeatmapPalette = 'viridis' | 'plasma' | 'blues';

function lerpColor(stops: [number, number, number][], t: number): string {
  const clamped = Math.max(0, Math.min(1, t));
  const scaled = clamped * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  const a = stops[idx];
  const b = stops[idx + 1];
  const r = Math.round(a[0] + (b[0] - a[0]) * frac);
  const g = Math.round(a[1] + (b[1] - a[1]) * frac);
  const bl = Math.round(a[2] + (b[2] - a[2]) * frac);
  return `rgb(${r},${g},${bl})`;
}

const PALETTES: Record<HeatmapPalette, [number, number, number][]> = {
  viridis: [
    [68, 1, 84],
    [59, 82, 139],
    [33, 145, 140],
    [94, 201, 98],
    [253, 231, 37],
  ],
  plasma: [
    [13, 8, 135],
    [126, 3, 168],
    [204, 71, 120],
    [248, 149, 64],
    [240, 249, 33],
  ],
  blues: [
    [247, 251, 255],
    [198, 219, 239],
    [107, 174, 214],
    [33, 113, 181],
    [8, 48, 107],
  ],
};

function fmtNum(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return v.toFixed(digits);
}

const PairCard: React.FC<{ title: string; accent: string; pair: TransferIntegralPair | null | undefined }> = ({
  title,
  accent,
  pair,
}) => (
  <div className="rounded-xl border border-slate-700/60 bg-slate-900/50 p-3 space-y-2">
    <div className="flex items-center justify-between gap-2">
      <span className={`text-xs font-bold ${accent}`}>{title}</span>
      <span className="text-[11px] font-mono text-slate-400 truncate">
        {pair?.orbitals_label || '暂无数据'}
      </span>
    </div>
    {pair ? (
      <>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="rounded-lg bg-slate-950/60 border border-slate-800 px-2.5 py-1.5">
            <div className="text-[10px] text-slate-400">|J_eff| (meV)</div>
            <div className={`text-sm font-mono font-bold ${accent}`}>{fmtNum(pair.j_eff_abs_mev, 2)}</div>
          </div>
          <div className="rounded-lg bg-slate-950/60 border border-slate-800 px-2.5 py-1.5">
            <div className="text-[10px] text-slate-400">|J_eff| (eV)</div>
            <div className="text-sm font-mono font-semibold text-slate-200">{fmtNum(pair.j_eff_abs_ev, 4)}</div>
          </div>
          <div className="rounded-lg bg-slate-950/60 border border-slate-800 px-2.5 py-1.5">
            <div className="text-[10px] text-slate-400">重叠积分 S₁₂</div>
            <div className="text-sm font-mono text-slate-200">{fmtNum(pair.raw_s12, 4)}</div>
          </div>
          <div className="rounded-lg bg-slate-950/60 border border-slate-800 px-2.5 py-1.5">
            <div className="text-[10px] text-slate-400">位点能差 Δe (eV)</div>
            <div className="text-sm font-mono text-slate-200">{fmtNum(pair.delta_e_ev, 4)}</div>
          </div>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-400 font-mono">
          <span>e₁ᵉᶠᶠ = {fmtNum(pair.eff_e1_ev, 3)} eV</span>
          <span>e₂ᵉᶠᶠ = {fmtNum(pair.eff_e2_ev, 3)} eV</span>
          <span>J_eff(signed) = {fmtNum(pair.j_eff_signed_mev, 2)} meV</span>
        </div>
        {pair.near_degenerate_note && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200 space-y-0.5">
            <div className="font-semibold">近简并子空间修正 ({pair.near_degenerate_note})</div>
            <div className="flex flex-wrap gap-3 font-mono">
              {pair.j_rss_mev !== null && pair.j_rss_mev !== undefined && (
                <span>J_RSS = {fmtNum(pair.j_rss_mev, 2)} meV</span>
              )}
              {pair.state_avg_12_mev !== null && pair.state_avg_12_mev !== undefined && (
                <span>State-avg (1→2) = {fmtNum(pair.state_avg_12_mev, 2)} meV</span>
              )}
              {pair.state_avg_21_mev !== null && pair.state_avg_21_mev !== undefined && (
                <span>State-avg (2→1) = {fmtNum(pair.state_avg_21_mev, 2)} meV</span>
              )}
            </div>
          </div>
        )}
      </>
    ) : (
      <div className="text-xs text-slate-500">点击上方「计算电子耦合」运行 Multiwfn Menu 300→12。</div>
    )}
  </div>
);

export const ElectronicCouplingPanel: React.FC<{
  inspection: MoleculeInspection | null;
  onStdout?: (stdout: string) => void;
}> = ({ inspection, onStdout }) => {
  const [method, setMethod] = useState<'POD2L' | 'DIPRO'>('POD2L');
  const [frag1, setFrag1] = useState('');
  const [frag2, setFrag2] = useState('');
  const [frag1File, setFrag1File] = useState('');
  const [frag2File, setFrag2File] = useState('');
  const [frontierSpan, setFrontierSpan] = useState(2);
  const [palette, setPalette] = useState<HeatmapPalette>('viridis');
  const [whiteBg, setWhiteBg] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TransferIntegralResult | null>(null);
  const [spinView, setSpinView] = useState<'alpha' | 'beta'>('alpha');
  const [durationMs, setDurationMs] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const { nextSignal, abort: abortPending } = useAbortableRequest();

  const hasBetaSpin = Boolean(result?.beta_hole || result?.beta_electron || result?.beta_matrix);
  const activeHole = spinView === 'beta' && hasBetaSpin ? result?.beta_hole : result?.hole;
  const activeElectron = spinView === 'beta' && hasBetaSpin ? result?.beta_electron : result?.electron;
  const activeMatrix = spinView === 'beta' && hasBetaSpin ? result?.beta_matrix : result?.matrix;

  useEffect(() => {
    abortPending();
    setLoading(false);
    setResult(null);
    setError(null);
    setDurationMs(null);
    if (inspection && inspection.atoms.length >= 2) {
      const auto = autoSplitFragmentExpr(inspection.atoms, inspection.bonds);
      const parts = auto.split(';').map((s: string) => s.trim()).filter(Boolean);
      if (parts.length >= 2) {
        setFrag1(parts[0]);
        setFrag2(parts[1]);
      } else {
        const half = Math.max(1, Math.floor(inspection.atoms.length / 2));
        setFrag1(`1-${half}`);
        setFrag2(`${half + 1}-${inspection.atoms.length}`);
      }
    } else {
      setFrag1('');
      setFrag2('');
    }
  }, [inspection?.file_path]);

  const handleAutoSplit = () => {
    if (!inspection || inspection.atoms.length < 2) return;
    const auto = autoSplitFragmentExpr(inspection.atoms, inspection.bonds);
    const parts = auto.split(';').map((s: string) => s.trim()).filter(Boolean);
    if (parts.length >= 2) {
      setFrag1(parts[0]);
      setFrag2(parts[1]);
    }
  };

  const browseFragmentFile = async (which: 1 | 2) => {
    try {
      const res = await api.openNativeFileDialog();
      if (res.file_path) {
        if (which === 1) setFrag1File(res.file_path);
        else setFrag2File(res.file_path);
      }
    } catch {
      // user cancelled or dialog unavailable
    }
  };

  const handleRun = async () => {
    if (!inspection?.file_path) return;
    const signal = nextSignal();
    setLoading(true);
    setError(null);
    try {
      const res = await api.calculateTransferIntegral(
        {
          file_path: inspection.file_path,
          method,
          frag1: frag1.trim(),
          frag2: frag2.trim(),
          frag1_file: method === 'DIPRO' ? frag1File.trim() : undefined,
          frag2_file: method === 'DIPRO' ? frag2File.trim() : undefined,
          frontier_span: frontierSpan,
        },
        signal
      );
      if (signal.aborted) return;
      setResult(res.coupling);
      setDurationMs(res.duration_ms);
      onStdout?.(res.stdout);
    } catch (e) {
      if (signal.aborted || isAbortError(e)) return;
      setError(getErrorMessage(e));
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  };

  const matrixMax = useMemo(() => {
    if (!activeMatrix) return 1;
    let m = 0;
    for (const row of activeMatrix.values_mev) {
      for (const v of row) {
        if (Number.isFinite(v) && Math.abs(v) > m) m = Math.abs(v);
      }
    }
    return m > 0 ? m : 1;
  }, [activeMatrix]);

  const exportRows = useMemo(() => {
    if (!result) return [];
    const rows: Record<string, string | number>[] = [];
    const entries: Array<[string, TransferIntegralPair | null | undefined]> = [
      ['Alpha Hole (HOMO-HOMO)', result.hole],
      ['Alpha Electron (LUMO-LUMO)', result.electron],
      ['Beta Hole (HOMO-HOMO)', result.beta_hole],
      ['Beta Electron (LUMO-LUMO)', result.beta_electron],
    ];
    for (const [label, pair] of entries) {
      if (!pair) continue;
      rows.push({
        Channel: hasBetaSpin ? label : label.replace(/^Alpha /, ''),
        Orbitals: pair.orbitals_label,
        'e1_eff (eV)': pair.eff_e1_ev ?? '',
        'e2_eff (eV)': pair.eff_e2_ev ?? '',
        'Delta_e (eV)': pair.delta_e_ev ?? '',
        S12: pair.raw_s12 ?? '',
        'J_eff_signed (meV)': pair.j_eff_signed_mev ?? '',
        '|J_eff| (meV)': pair.j_eff_abs_mev ?? '',
        '|J_eff| (eV)': pair.j_eff_abs_ev ?? '',
        'J_RSS (meV)': pair.j_rss_mev ?? '',
      });
    }
    return rows;
  }, [result, hasBetaSpin]);

  const downloadMatrixSvg = () => {
    const svg = svgRef.current;
    if (!svg) return;
    const xml = new XMLSerializer().serializeToString(svg);
    const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `wavecraft_coupling_${method.toLowerCase()}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const cellSize = 62;
  const padLeft = 86;
  const padTop = 46;
  const padRight = 24;
  const padBottom = 26;
  const mat = activeMatrix;
  const svgW = mat ? padLeft + mat.col_labels.length * cellSize + padRight : 420;
  const svgH = mat ? padTop + mat.row_labels.length * cellSize + padBottom : 260;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold text-slate-100 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-cyan-400" />
            片段电荷转移积分 / 电子耦合 (Menu 300-12 · Multiwfn 2026.12.21+)
          </h4>
          <p className="text-[11px] text-slate-400">
            电子耦合积分 V₁₂ 按物理定义在任意<strong>成对片段</strong>间计算（POD2L 仅需单份波函数；DIPRO 需片段 1/2 波函数）。
            对于 3 个及以上多片段体系，可对不同片段对两两计算组装 N×N 耦合矩阵，或使用激发态 <strong>IFCT (Menu 18→8)</strong> 直接获取多片段转移矩阵。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {exportRows.length > 0 && (
            <ExportToolbar
              title={`Electronic_Coupling_${method}`}
              rows={exportRows}
            />
          )}
        </div>
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-2.5 rounded-xl border border-slate-700/60 bg-slate-900/40 p-3">
        <label className="space-y-1 text-xs">
          <span className="text-slate-400">计算方法</span>
          <select
            value={method}
            onChange={(e) => setMethod(e.target.value as 'POD2L' | 'DIPRO')}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
          >
            <option value="POD2L">POD2L（单文件推荐）</option>
            <option value="DIPRO">DIPRO（二聚体投影）</option>
          </select>
        </label>

        <label className="space-y-1 text-xs">
          <span className="text-slate-400">片段 1 原子范围</span>
          <input
            value={frag1}
            onChange={(e) => setFrag1(e.target.value)}
            placeholder="例如 1-12"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-100"
          />
        </label>

        <label className="space-y-1 text-xs">
          <span className="text-slate-400">片段 2 原子范围</span>
          <input
            value={frag2}
            onChange={(e) => setFrag2(e.target.value)}
            placeholder="例如 13-24"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-100"
          />
        </label>

        <label className="space-y-1 text-xs">
          <span className="text-slate-400">前线矩阵范围</span>
          <select
            value={frontierSpan}
            onChange={(e) => setFrontierSpan(Number(e.target.value))}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
          >
            <option value={1}>H-1 ~ L+1 (4×4)</option>
            <option value={2}>H-2 ~ L+2 (6×6 推荐)</option>
            <option value={3}>H-3 ~ L+3 (8×8)</option>
          </select>
        </label>
      </div>

      {method === 'DIPRO' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 rounded-xl border border-slate-700/60 bg-slate-900/40 p-3">
          <div className="space-y-1 text-xs">
            <span className="text-slate-400">片段 1 波函数文件 (.fch/.fchk/.mwfn)</span>
            <div className="flex gap-1.5">
              <input
                value={frag1File}
                onChange={(e) => setFrag1File(e.target.value)}
                placeholder="输入或浏览 frag1.fch"
                className="flex-1 min-w-0 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-100"
              />
              <button
                type="button"
                onClick={() => browseFragmentFile(1)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs flex items-center gap-1 whitespace-nowrap"
              >
                <FolderOpen className="w-3.5 h-3.5" /> 浏览
              </button>
            </div>
          </div>
          <div className="space-y-1 text-xs">
            <span className="text-slate-400">片段 2 波函数文件 (.fch/.fchk/.mwfn)</span>
            <div className="flex gap-1.5">
              <input
                value={frag2File}
                onChange={(e) => setFrag2File(e.target.value)}
                placeholder="输入或浏览 frag2.fch"
                className="flex-1 min-w-0 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-100"
              />
              <button
                type="button"
                onClick={() => browseFragmentFile(2)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs flex items-center gap-1 whitespace-nowrap"
              >
                <FolderOpen className="w-3.5 h-3.5" /> 浏览
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleAutoSplit}
          disabled={!inspection}
          className="px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-700 text-xs text-slate-200 flex items-center gap-1.5 disabled:opacity-50"
        >
          <GitMerge className="w-3.5 h-3.5 text-cyan-400" /> 拓扑自动分片
        </button>
        <button
          type="button"
          onClick={handleRun}
          disabled={loading || !inspection || !frag1.trim() || !frag2.trim()}
          className="px-4 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
          {loading ? '正在计算电子耦合...' : `计算 ${method} 电子耦合`}
        </button>
        {durationMs !== null && (
          <span className="text-[11px] font-mono text-emerald-400">
            已完成 · {(durationMs / 1000).toFixed(2)}s · {result?.spin_type}
          </span>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}

      {hasBetaSpin && (
        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-400">开壳层自旋通道 (UKS/UHF):</span>
          <div className="inline-flex rounded-lg border border-slate-700 bg-slate-950 p-0.5">
            <button
              type="button"
              onClick={() => setSpinView('alpha')}
              className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                spinView === 'alpha' ? 'bg-sky-500/25 text-sky-200' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Alpha (α) 自旋
            </button>
            <button
              type="button"
              onClick={() => setSpinView('beta')}
              className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                spinView === 'beta' ? 'bg-rose-500/25 text-rose-200' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Beta (β) 自旋
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        <PairCard
          title={hasBetaSpin ? `空穴传输积分 (${spinView === 'beta' ? 'β' : 'α'}) · Hole` : '空穴传输积分 · Hole (HOMO–HOMO)'}
          accent="text-sky-400"
          pair={activeHole}
        />
        <PairCard
          title={hasBetaSpin ? `电子传输积分 (${spinView === 'beta' ? 'β' : 'α'}) · Electron` : '电子传输积分 · Electron (LUMO–LUMO)'}
          accent="text-emerald-400"
          pair={activeElectron}
        />
      </div>

      {mat && (
        <div className="rounded-xl border border-slate-700/60 bg-slate-900/50 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-200">
              前线轨道成对耦合矩阵 |J_eff| (meV) · 行: 片段 1 / 列: 片段 2
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <select
                value={palette}
                onChange={(e) => setPalette(e.target.value as HeatmapPalette)}
                className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-200"
              >
                <option value="viridis">Viridis</option>
                <option value="plasma">Plasma</option>
                <option value="blues">Blues</option>
              </select>
              <button
                type="button"
                onClick={() => setWhiteBg((v) => !v)}
                className="px-2 py-1 rounded-md border border-slate-700 bg-slate-800 text-[11px] text-slate-200"
              >
                {whiteBg ? '白底出版图' : '暗底预览'}
              </button>
              <button
                type="button"
                onClick={downloadMatrixSvg}
                className="px-2.5 py-1 rounded-md border border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/20 text-[11px] text-cyan-300 flex items-center gap-1"
              >
                <Download className="w-3 h-3" /> 导出 SVG
              </button>
            </div>
          </div>
          <div className="w-full max-w-full overflow-auto rounded-lg border border-slate-800">
            <svg
              ref={svgRef}
              width={svgW}
              height={svgH}
              viewBox={`0 0 ${svgW} ${svgH}`}
              xmlns="http://www.w3.org/2000/svg"
              style={{ display: 'block', background: whiteBg ? '#ffffff' : '#0b1220' }}
            >
              {mat.col_labels.map((col, ci) => (
                <text
                  key={`c-${ci}`}
                  x={padLeft + ci * cellSize + cellSize / 2}
                  y={padTop - 12}
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight="700"
                  fontFamily="Arial, sans-serif"
                  fill={whiteBg ? '#0f172a' : '#e2e8f0'}
                >
                  {col}
                </text>
              ))}
              {mat.row_labels.map((row, ri) => (
                <g key={`r-${ri}`}>
                  <text
                    x={padLeft - 10}
                    y={padTop + ri * cellSize + cellSize / 2 + 4}
                    textAnchor="end"
                    fontSize="11"
                    fontWeight="700"
                    fontFamily="Arial, sans-serif"
                    fill={whiteBg ? '#0f172a' : '#e2e8f0'}
                  >
                    {row}
                  </text>
                  {mat.values_mev[ri]?.map((val, ci) => {
                    const norm = Math.abs(val) / matrixMax;
                    const fill = lerpColor(PALETTES[palette], norm);
                    const textDark = palette === 'blues' ? norm < 0.55 : norm > 0.65;
                    return (
                      <g key={`cell-${ri}-${ci}`}>
                        <rect
                          x={padLeft + ci * cellSize}
                          y={padTop + ri * cellSize}
                          width={cellSize - 2}
                          height={cellSize - 2}
                          rx="4"
                          fill={fill}
                        >
                          <title>{`Frag1 ${row} ↔ Frag2 ${mat.col_labels[ci]}: ${val.toFixed(3)} meV`}</title>
                        </rect>
                        <text
                          x={padLeft + ci * cellSize + (cellSize - 2) / 2}
                          y={padTop + ri * cellSize + (cellSize - 2) / 2 + 4}
                          textAnchor="middle"
                          fontSize="10.5"
                          fontWeight="700"
                          fontFamily="Arial, sans-serif"
                          fill={textDark ? '#0f172a' : '#ffffff'}
                        >
                          {val >= 1000 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2)}
                        </text>
                      </g>
                    );
                  })}
                </g>
              ))}
            </svg>
          </div>
        </div>
      )}
    </div>
  );
};
