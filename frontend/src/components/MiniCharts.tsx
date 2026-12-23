import React, { useRef, useState } from 'react';
import { Download } from 'lucide-react';
import type { CdftAtomEntry, CriticalPoint } from '../types/quantum';

function downloadSvg(svg: SVGSVGElement | null, filename: string) {
  if (!svg) return;
  const xml = new XMLSerializer().serializeToString(svg);
  const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Grouped publication bar chart for CDFT Fukui f-, f+, and dual descriptor Δf. */
export const CdftBarChart: React.FC<{ entries: CdftAtomEntry[]; name?: string }> = ({
  entries,
  name = 'cdft',
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [whiteBg, setWhiteBg] = useState(true);
  if (entries.length === 0) return null;

  const shown = entries.slice(0, 24);
  const maxAbs = Math.max(
    0.05,
    ...shown.flatMap((e) => [
      Math.abs(e.f_minus ?? 0),
      Math.abs(e.f_plus ?? 0),
      Math.abs(e.dual_descriptor ?? 0),
    ]),
  );
  const w = Math.max(520, shown.length * 46 + 90);
  const h = 230;
  const padL = 52;
  const padR = 20;
  const padT = 34;
  const padB = 42;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const zeroY = padT + plotH / 2;
  const scaleY = (v: number) => zeroY - (v / maxAbs) * (plotH * 0.44);
  const fg = whiteBg ? '#0f172a' : '#e2e8f0';
  const sub = whiteBg ? '#64748b' : '#94a3b8';
  const bg = whiteBg ? '#ffffff' : '#0b1220';
  const groupW = plotW / shown.length;
  const barW = Math.max(5, Math.min(13, (groupW - 8) / 3));

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[11px]">
        <div className="flex items-center gap-3 text-slate-300">
          <span className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-rose-500 inline-block" />f⁻ 亲电</span>
          <span className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" />f⁺ 亲核</span>
          <span className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-sky-500 inline-block" />Δf 双描述符</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => setWhiteBg((v) => !v)} className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300 cursor-pointer">
            {whiteBg ? '白底' : '暗底'}
          </button>
          <button type="button" onClick={() => downloadSvg(svgRef.current, `${name}_cdft_bars.svg`)} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-200 cursor-pointer">
            <Download className="w-3 h-3" /> SVG
          </button>
        </div>
      </div>
      <div className="w-full overflow-x-auto rounded-xl border border-slate-800">
        <svg ref={svgRef} width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="h-auto block" style={{ minWidth: w, background: bg, fontFamily: 'Arial, sans-serif' }}>
          <text x={w / 2} y={19} textAnchor="middle" fill={fg} fontSize={12} fontWeight="bold">
            CDFT 简缩 Fukui 函数与双描述符 Δf 分布
          </text>
          <line x1={padL} x2={w - padR} y1={zeroY} y2={zeroY} stroke={sub} strokeWidth={1} />
          <line x1={padL} x2={padL} y1={padT} y2={h - padB} stroke={sub} strokeWidth={1} />
          {[-1, -0.5, 0, 0.5, 1].map((frac) => {
            const val = frac * maxAbs;
            const y = scaleY(val);
            return (
              <g key={frac}>
                <line x1={padL - 4} x2={padL} y1={y} y2={y} stroke={fg} strokeWidth={1} />
                <text x={padL - 7} y={y + 3.5} textAnchor="end" fill={fg} fontSize={9.5} fontWeight="bold">
                  {val.toFixed(2)}
                </text>
              </g>
            );
          })}
          {shown.map((e, i) => {
            const cx = padL + i * groupW + groupW / 2;
            const vals: [number, string][] = [
              [e.f_minus ?? 0, '#e11d48'],
              [e.f_plus ?? 0, '#10b981'],
              [e.dual_descriptor ?? 0, '#0284c7'],
            ];
            return (
              <g key={e.index}>
                {vals.map(([v, col], k) => {
                  const yTop = Math.min(zeroY, scaleY(v));
                  const bh = Math.max(1, Math.abs(scaleY(v) - zeroY));
                  return (
                    <rect
                      key={k}
                      x={cx - (1.5 * barW) + k * barW}
                      y={yTop}
                      width={barW - 1}
                      height={bh}
                      fill={col}
                      rx={1.5}
                    >
                      <title>{`${e.element}${e.index}: ${v.toFixed(4)}`}</title>
                    </rect>
                  );
                })}
                <text x={cx} y={h - padB + 15} textAnchor="middle" fill={fg} fontSize={9.5} fontWeight="bold">
                  {`${e.element}${e.index}`}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};

/** Publication scatter plot classifying AIM BCPs (3,-1) into covalent vs closed-shell interactions. */
export const AimBcpScatterChart: React.FC<{ cps: CriticalPoint[]; name?: string }> = ({
  cps,
  name = 'aim',
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [whiteBg, setWhiteBg] = useState(true);
  const [hover, setHover] = useState<CriticalPoint | null>(null);

  const bcps = cps.filter(
    (c) =>
      c.cp_type_code === 2 &&
      typeof c.rho === 'number' &&
      typeof c.laplacian === 'number' &&
      Number.isFinite(c.rho) &&
      Number.isFinite(c.laplacian),
  );
  if (bcps.length === 0) return null;

  const rhos = bcps.map((c) => c.rho!);
  const laps = bcps.map((c) => c.laplacian!);
  const minR = 0;
  const maxR = Math.max(0.05, ...rhos) * 1.1;
  const minL = Math.min(-0.1, ...laps) * 1.12;
  const maxL = Math.max(0.1, ...laps) * 1.12;
  const w = 520;
  const h = 235;
  const padL = 62;
  const padR = 20;
  const padT = 32;
  const padB = 40;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const xOf = (r: number) => padL + ((r - minR) / (maxR - minR)) * plotW;
  const yOf = (l: number) => padT + plotH - ((l - minL) / (maxL - minL)) * plotH;
  const zeroY = yOf(0);
  const fg = whiteBg ? '#0f172a' : '#e2e8f0';
  const sub = whiteBg ? '#64748b' : '#94a3b8';
  const bg = whiteBg ? '#ffffff' : '#0b1220';

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-slate-300 font-semibold">
          BCP 拓扑分类图：ρ(r) vs ∇²ρ(r)（共 {bcps.length} 个键临界点）
        </span>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => setWhiteBg((v) => !v)} className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300 cursor-pointer">
            {whiteBg ? '白底' : '暗底'}
          </button>
          <button type="button" onClick={() => downloadSvg(svgRef.current, `${name}_bcp_rho_lap.svg`)} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-200 cursor-pointer">
            <Download className="w-3 h-3" /> SVG
          </button>
        </div>
      </div>
      <div className="w-full overflow-hidden rounded-xl border border-slate-800">
        <svg ref={svgRef} width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="w-full h-auto block" style={{ background: bg, fontFamily: 'Arial, sans-serif' }}>
          {/* Shaded interaction zones */}
          <rect x={padL} y={padT} width={plotW} height={Math.max(0, zeroY - padT)} fill="#f59e0b" fillOpacity={0.09} />
          <rect x={padL} y={zeroY} width={plotW} height={Math.max(0, padT + plotH - zeroY)} fill="#0ea5e9" fillOpacity={0.09} />
          <line x1={padL} x2={padL + plotW} y1={zeroY} y2={zeroY} stroke="#64748b" strokeDasharray="4 3" strokeWidth={1.2} />
          <rect x={padL} y={padT} width={plotW} height={plotH} fill="none" stroke={fg} strokeWidth={1.2} />

          <text x={w / 2} y={18} textAnchor="middle" fill={fg} fontSize={12} fontWeight="bold">
            AIM BCP (3,−1)：ρ(r) 与 ∇²ρ(r) 化学键分区
          </text>
          <text x={padL + plotW - 6} y={padT + 14} textAnchor="end" fill="#b45309" fontSize={9.5} fontWeight="bold">
            闭壳层 / 氢键 / vdW (∇²ρ &gt; 0)
          </text>
          <text x={padL + 8} y={padT + plotH - 8} textAnchor="start" fill="#0369a1" fontSize={9.5} fontWeight="bold">
            共价键主导 (∇²ρ &lt; 0)
          </text>

          {[0, 0.25, 0.5, 0.75, 1].map((f) => {
            const rv = minR + f * (maxR - minR);
            const lv = minL + f * (maxL - minL);
            return (
              <g key={f}>
                <text x={xOf(rv)} y={padT + plotH + 15} textAnchor="middle" fill={fg} fontSize={9.5} fontWeight="bold">
                  {rv.toFixed(2)}
                </text>
                <text x={padL - 7} y={yOf(lv) + 3.5} textAnchor="end" fill={fg} fontSize={9.5} fontWeight="bold">
                  {lv.toFixed(2)}
                </text>
              </g>
            );
          })}

          {bcps.map((c) => {
            const cx = xOf(c.rho!);
            const cy = yOf(c.laplacian!);
            const isCov = c.laplacian! < 0;
            return (
              <circle
                key={c.index}
                cx={cx}
                cy={cy}
                r={hover?.index === c.index ? 7 : 5}
                fill={isCov ? '#0284c7' : '#f59e0b'}
                stroke={whiteBg ? '#ffffff' : '#0b1220'}
                strokeWidth={1.3}
                style={{ cursor: 'pointer' }}
                onMouseEnter={() => setHover(c)}
                onMouseLeave={() => setHover(null)}
              >
                <title>{`BCP #${c.index}: ρ=${c.rho!.toFixed(4)}, ∇²ρ=${c.laplacian!.toFixed(4)}`}</title>
              </circle>
            );
          })}

          <text x={padL + plotW / 2} y={h - 6} textAnchor="middle" fill={sub} fontSize={10} fontWeight="bold">
            {hover
              ? `BCP #${hover.index} — ρ(r) = ${hover.rho!.toFixed(4)} a.u. · ∇²ρ(r) = ${hover.laplacian!.toFixed(4)} a.u.`
              : 'ρ(r) at BCP (a.u.)'}
          </text>
        </svg>
      </div>
    </div>
  );
};

export interface ComparisonBarItem {
  id: string;
  label: string;
  value: number;
  sublabel?: string;
  color?: string;
}

/** Universal multi-molecule comparison bar chart (charges, bond orders, aromaticity). */
export const MultiMolMetricBarChart: React.FC<{
  title: string;
  unit: string;
  items: ComparisonBarItem[];
  onRemove?: (id: string) => void;
  onClear?: () => void;
}> = ({ title, unit, items, onRemove, onClear }) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [whiteBg, setWhiteBg] = useState(true);
  if (items.length === 0) return null;

  const palette = ['#0284c7', '#10b981', '#f59e0b', '#e11d48', '#7c3aed', '#0891b2'];
  const vals = items.map((i) => i.value);
  const minV = Math.min(0, ...vals);
  const maxV = Math.max(0.01, ...vals);
  const span = Math.max(1e-6, maxV - minV);
  const w = Math.max(460, items.length * 76 + 90);
  const h = 215;
  const padL = 54;
  const padR = 20;
  const padT = 32;
  const padB = 46;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const yOf = (v: number) => padT + plotH - ((v - minV) / span) * (plotH * 0.88);
  const zeroY = yOf(0);
  const fg = whiteBg ? '#0f172a' : '#e2e8f0';
  const sub = whiteBg ? '#64748b' : '#94a3b8';
  const bg = whiteBg ? '#ffffff' : '#0b1220';
  const step = plotW / items.length;
  const bw = Math.min(44, step * 0.62);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          {items.map((it) => (
            <span key={it.id} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-200 font-mono">
              {it.label}: {it.value.toFixed(3)}
              {onRemove && (
                <button type="button" onClick={() => onRemove(it.id)} className="text-slate-500 hover:text-rose-400 cursor-pointer ml-0.5">×</button>
              )}
            </span>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => setWhiteBg((v) => !v)} className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300 cursor-pointer">
            {whiteBg ? '白底' : '暗底'}
          </button>
          <button type="button" onClick={() => downloadSvg(svgRef.current, `${title.replace(/\s+/g, '_')}.svg`)} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-200 cursor-pointer">
            <Download className="w-3 h-3" /> SVG
          </button>
          {onClear && (
            <button type="button" onClick={onClear} className="px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/35 text-rose-300 cursor-pointer">清空</button>
          )}
        </div>
      </div>
      <div className="w-full overflow-x-auto rounded-xl border border-slate-800">
        <svg ref={svgRef} width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="h-auto block" style={{ minWidth: w, background: bg, fontFamily: 'Arial, sans-serif' }}>
          <text x={w / 2} y={19} textAnchor="middle" fill={fg} fontSize={12} fontWeight="bold">
            {title} ({unit})
          </text>
          <line x1={padL} x2={w - padR} y1={zeroY} y2={zeroY} stroke={sub} strokeWidth={1} />
          <line x1={padL} x2={padL} y1={padT} y2={h - padB} stroke={sub} strokeWidth={1} />
          {items.map((it, idx) => {
            const cx = padL + idx * step + step / 2;
            const yTop = Math.min(zeroY, yOf(it.value));
            const bh = Math.max(2, Math.abs(yOf(it.value) - zeroY));
            const col = it.color || palette[idx % palette.length];
            const valY =
              it.value >= 0
                ? Math.max(padT + 10, yTop - 4)
                : yTop + bh + 11 > h - padB - 2
                  ? Math.max(padT + 10, zeroY - 5)
                  : yTop + bh + 11;
            return (
              <g key={it.id}>
                <rect x={cx - bw / 2} y={yTop} width={bw} height={bh} fill={col} rx={3} />
                <text x={cx} y={valY} textAnchor="middle" fill={fg} fontSize={10} fontWeight="bold">
                  {it.value.toFixed(3)}
                </text>
                <text x={cx} y={h - padB + 15} textAnchor="middle" fill={fg} fontSize={9.5} fontWeight="bold">
                  {it.label.length > 14 ? `${it.label.slice(0, 12)}…` : it.label}
                </text>
                {it.sublabel && (
                  <text x={cx} y={h - padB + 28} textAnchor="middle" fill={sub} fontSize={8.5}>
                    {it.sublabel}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
