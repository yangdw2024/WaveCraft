import React, { useMemo, useRef, useState } from 'react';
import { Download, Image as ImageIcon } from 'lucide-react';
import type { FuzzyLiEntry } from '../types/quantum';

type PaletteId = 'viridis' | 'plasma' | 'blues' | 'icefire';

const PALETTES: Record<PaletteId, { label: string; stops: [number, number, number][] }> = {
  viridis: {
    label: 'Viridis',
    stops: [
      [68, 1, 84],
      [59, 82, 139],
      [33, 145, 140],
      [94, 201, 98],
      [253, 231, 37],
    ],
  },
  plasma: {
    label: 'Plasma',
    stops: [
      [13, 8, 135],
      [126, 3, 168],
      [204, 71, 120],
      [248, 149, 64],
      [240, 249, 33],
    ],
  },
  blues: {
    label: 'Blues',
    stops: [
      [247, 251, 255],
      [198, 219, 239],
      [107, 174, 214],
      [33, 113, 181],
      [8, 48, 107],
    ],
  },
  icefire: {
    label: 'Ice-Cyan',
    stops: [
      [12, 20, 38],
      [23, 74, 126],
      [14, 165, 233],
      [45, 212, 191],
      [254, 240, 138],
    ],
  },
};

function interpolateRgb(palette: PaletteId, tRaw: number): string {
  const t = Math.max(0, Math.min(1, tRaw));
  const stops = PALETTES[palette].stops;
  const scaled = t * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(scaled));
  const f = scaled - idx;
  const a = stops[idx];
  const b = stops[idx + 1];
  const r = Math.round(a[0] + (b[0] - a[0]) * f);
  const g = Math.round(a[1] + (b[1] - a[1]) * f);
  const bl = Math.round(a[2] + (b[2] - a[2]) * f);
  return `rgb(${r}, ${g}, ${bl})`;
}

function luminanceOf(palette: PaletteId, tRaw: number): number {
  const t = Math.max(0, Math.min(1, tRaw));
  const stops = PALETTES[palette].stops;
  const scaled = t * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(scaled));
  const f = scaled - idx;
  const a = stops[idx];
  const b = stops[idx + 1];
  const r = a[0] + (b[0] - a[0]) * f;
  const g = a[1] + (b[1] - a[1]) * f;
  const bl = a[2] + (b[2] - a[2]) * f;
  return (0.299 * r + 0.587 * g + 0.114 * bl) / 255;
}

export interface FuzzyDiHeatmapProps {
  liEntries: FuzzyLiEntry[];
  diMatrix: number[][];
  moleculeName?: string;
  onSelectPair?: (atom1: number, atom2: number, di: number) => void;
}

export const FuzzyDiHeatmap: React.FC<FuzzyDiHeatmapProps> = ({
  liEntries,
  diMatrix,
  moleculeName = 'molecule',
  onSelectPair,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [palette, setPalette] = useState<PaletteId>('viridis');
  const [whiteBg, setWhiteBg] = useState(true);
  const [showNumbers, setShowNumbers] = useState(diMatrix.length <= 16);
  const [hover, setHover] = useState<{ i: number; j: number; val: number } | null>(null);
  const MAX_WINDOW = 60;
  const [winStart, setWinStart] = useState(0);

  const n = diMatrix.length;
  const effectiveStart = Math.min(winStart, Math.max(0, n - MAX_WINDOW));
  const winLen = Math.min(n - effectiveStart, MAX_WINDOW);
  const winEnd = effectiveStart + winLen;
  const labels = useMemo(
    () =>
      Array.from({ length: winLen }, (_, k) => {
        const i = effectiveStart + k;
        const entry = liEntries[i];
        return entry ? `${entry.element}${entry.index}` : `#${i + 1}`;
      }),
    [liEntries, winLen, effectiveStart],
  );

  const maxOffDiag = useMemo(() => {
    let m = 0;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < (diMatrix[i]?.length || 0); j++) {
        if (i !== j) {
          m = Math.max(m, diMatrix[i][j]);
        }
      }
    }
    return m > 1e-6 ? m : 1.0;
  }, [diMatrix, n]);

  const cellSize = winLen <= 8 ? 52 : winLen <= 16 ? 38 : Math.max(16, Math.floor(540 / winLen));
  const padLeft = 62;
  const padTop = 58;
  const padRight = 92;
  const padBottom = 34;
  const gridPx = cellSize * winLen;
  const svgW = padLeft + gridPx + padRight;
  const svgH = padTop + gridPx + padBottom;
  const textColor = whiteBg ? '#0f172a' : '#e2e8f0';
  const subColor = whiteBg ? '#475569' : '#94a3b8';
  const bgColor = whiteBg ? '#ffffff' : '#0b1220';
  const fontFamily = 'Arial, Helvetica, sans-serif';

  const handleExportSvg = () => {
    if (!svgRef.current) return;
    const xml = new XMLSerializer().serializeToString(svgRef.current);
    const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${moleculeName.replace(/\.[^.]+$/, '')}_fuzzy_di_heatmap.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPng = () => {
    if (!svgRef.current) return;
    const xml = new XMLSerializer().serializeToString(svgRef.current);
    const img = new Image();
    const scale = 3;
    const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }));
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = svgW * scale;
      c.height = svgH * scale;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0);
        c.toBlob((blob) => {
          if (!blob) return;
          const pngUrl = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = pngUrl;
          a.download = `${moleculeName.replace(/\.[^.]+$/, '')}_fuzzy_di_heatmap_3x.png`;
          a.click();
          URL.revokeObjectURL(pngUrl);
        }, 'image/png');
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  if (n === 0) return null;

  const gradId = `fuzzy_di_grad_${palette}`;
  const stops = PALETTES[palette].stops;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          {(Object.keys(PALETTES) as PaletteId[]).map((pid) => (
            <button
              key={pid}
              type="button"
              onClick={() => setPalette(pid)}
              className={`px-2 py-0.5 rounded-md border cursor-pointer transition ${
                palette === pid
                  ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200 font-semibold'
                  : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
            >
              {PALETTES[pid].label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setWhiteBg((v) => !v)}
            className="px-2 py-0.5 rounded-md border border-slate-700 bg-slate-900 text-slate-300 hover:text-white cursor-pointer"
          >
            {whiteBg ? '白底 (出版)' : '暗底'}
          </button>
          <button
            type="button"
            onClick={() => setShowNumbers((v) => !v)}
            className="px-2 py-0.5 rounded-md border border-slate-700 bg-slate-900 text-slate-300 hover:text-white cursor-pointer"
          >
            {showNumbers ? '隐藏数值' : '显示数值'}
          </button>
          {n > MAX_WINDOW && (
            <div className="flex items-center gap-1 ml-1 px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-400/30 text-amber-200">
              <span>
                窗口 {effectiveStart + 1}–{winEnd} / {n}
              </span>
              <button
                type="button"
                disabled={effectiveStart === 0}
                onClick={() => setWinStart(Math.max(0, effectiveStart - MAX_WINDOW))}
                className="px-1.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
              >
                ◀
              </button>
              <button
                type="button"
                disabled={winEnd >= n}
                onClick={() => setWinStart(Math.min(n - MAX_WINDOW, effectiveStart + MAX_WINDOW))}
                className="px-1.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
              >
                ▶
              </button>
            </div>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleExportSvg}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 cursor-pointer"
          >
            <Download className="w-3 h-3" />
            <span>SVG</span>
          </button>
          <button
            type="button"
            onClick={handleExportPng}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 cursor-pointer"
          >
            <ImageIcon className="w-3 h-3" />
            <span>PNG</span>
          </button>
        </div>
      </div>

      <div className="w-full max-w-full overflow-auto rounded-xl border border-slate-800 p-2 bg-slate-950/60">
        <svg
          ref={svgRef}
          width={svgW}
          height={svgH}
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="mx-auto block max-w-full h-auto rounded-lg"
          style={{ background: bgColor, fontFamily }}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="1" x2="0" y2="0">
              {stops.map((rgb, idx) => (
                <stop
                  key={idx}
                  offset={`${(idx / (stops.length - 1)) * 100}%`}
                  stopColor={`rgb(${rgb[0]},${rgb[1]},${rgb[2]})`}
                />
              ))}
            </linearGradient>
          </defs>

          <text
            x={padLeft + gridPx / 2}
            y={22}
            textAnchor="middle"
            fill={textColor}
            fontSize={13}
            fontWeight="bold"
          >
            Fuzzy 离域指数矩阵热图 (DI, 非对角最大 = {maxOffDiag.toFixed(3)})
          </text>

          {/* Column Labels */}
          {labels.map((lbl, j) => (
            <text
              key={`col-${j}`}
              x={padLeft + j * cellSize + cellSize / 2}
              y={padTop - 8}
              textAnchor="middle"
              fill={textColor}
              fontSize={winLen <= 12 ? 11 : 9}
              fontWeight="bold"
            >
              {lbl}
            </text>
          ))}

          {/* Row Labels & Heatmap Cells (60×60 windowed for large molecules) */}
          {Array.from({ length: winLen }, (_, ri) => {
            const absI = effectiveStart + ri;
            const row = diMatrix[absI] || [];
            return (
            <g key={`row-${absI}`}>
              <text
                x={padLeft - 8}
                y={padTop + ri * cellSize + cellSize / 2 + 4}
                textAnchor="end"
                fill={textColor}
                fontSize={winLen <= 12 ? 11 : 9}
                fontWeight="bold"
              >
                {labels[ri]}
              </text>
              {Array.from({ length: winLen }, (_, cj) => {
                const absJ = effectiveStart + cj;
                const val = row[absJ] ?? 0;
                const isDiag = absI === absJ;
                const t = isDiag ? 0 : Math.min(1, Math.max(0, val / maxOffDiag));
                const fill = isDiag
                  ? whiteBg
                    ? '#e2e8f0'
                    : '#1e293b'
                  : interpolateRgb(palette, t);
                const cellTextColor = isDiag
                  ? subColor
                  : luminanceOf(palette, t) > 0.56
                    ? '#0f172a'
                    : '#f8fafc';
                const isHovered = hover?.i === ri && hover?.j === cj;
                return (
                  <g
                    key={`cell-${absI}-${absJ}`}
                    style={{ cursor: onSelectPair ? 'pointer' : 'default' }}
                    onMouseEnter={() => setHover({ i: ri, j: cj, val })}
                    onMouseLeave={() => setHover(null)}
                    onClick={() => {
                      if (!isDiag && onSelectPair) {
                        const a1 = liEntries[absI]?.index ?? absI + 1;
                        const a2 = liEntries[absJ]?.index ?? absJ + 1;
                        onSelectPair(a1, a2, val);
                      }
                    }}
                  >
                    <rect
                      x={padLeft + cj * cellSize}
                      y={padTop + ri * cellSize}
                      width={cellSize - 1}
                      height={cellSize - 1}
                      rx={3}
                      fill={fill}
                      stroke={isHovered ? '#f59e0b' : whiteBg ? '#ffffff' : '#0b1220'}
                      strokeWidth={isHovered ? 2.2 : 1}
                    />
                    {showNumbers && (
                      <text
                        x={padLeft + cj * cellSize + (cellSize - 1) / 2}
                        y={padTop + ri * cellSize + (cellSize - 1) / 2 + 4}
                        textAnchor="middle"
                        fill={cellTextColor}
                        fontSize={cellSize >= 44 ? 10 : cellSize >= 32 ? 8.5 : 7}
                        fontWeight="bold"
                      >
                        {isDiag ? '—' : val.toFixed(2)}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
            );
          })}

          {/* Colorbar */}
          <rect
            x={padLeft + gridPx + 20}
            y={padTop}
            width={16}
            height={gridPx}
            rx={3}
            fill={`url(#${gradId})`}
            stroke={subColor}
            strokeWidth={0.8}
          />
          {[0, 0.25, 0.5, 0.75, 1].map((frac) => (
            <g key={`tick-${frac}`}>
              <line
                x1={padLeft + gridPx + 36}
                x2={padLeft + gridPx + 41}
                y1={padTop + (1 - frac) * gridPx}
                y2={padTop + (1 - frac) * gridPx}
                stroke={textColor}
                strokeWidth={1}
              />
              <text
                x={padLeft + gridPx + 45}
                y={padTop + (1 - frac) * gridPx + 3.5}
                fill={textColor}
                fontSize={10}
                fontWeight="bold"
              >
                {(frac * maxOffDiag).toFixed(2)}
              </text>
            </g>
          ))}

          {/* Footer caption */}
          <text
            x={padLeft + gridPx / 2}
            y={svgH - 12}
            textAnchor="middle"
            fill={subColor}
            fontSize={10}
          >
            {hover
              ? `${labels[hover.i]} – ${labels[hover.j]} : ${hover.i === hover.j ? '对角线 (原子本身，请查看上方 LI)' : `DI = ${hover.val.toFixed(4)} 电子对`}`
              : '提示：悬停查看精确 DI 值 · 点击非对角格子可在 3D 视口联动高亮原子对'}
          </text>
        </svg>
      </div>
    </div>
  );
};
