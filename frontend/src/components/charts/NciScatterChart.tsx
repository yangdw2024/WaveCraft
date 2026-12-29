import React, { useMemo, useRef, useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Maximize2, Minimize2, SlidersHorizontal, Sparkles } from 'lucide-react';
import { Tooltip } from '../Tooltip';
import { ChartStyleToolbar } from '../ChartStyleToolbar';
import { SpectrumPlotControls } from '../SpectrumPlotControls';
import { FloatingPlotCard } from '../FloatingPlotCard';
import { api } from '../../api/client';
import { isDarkStyle, useChartStyle, type ChartStyleConfig } from '../../utils/chartTheme';
import {
  buildLinearTicks,
  effectiveReverseX,
  formatAxisTick,
  resolveLinearRange,
  sanitizeSettings,
  useSpectrumPlotSettings,
} from '../../utils/spectrumPlotSettings';
import { exportCanvasFigure, exportSvgFigure, type ExportFigureFormat } from '../../utils/figureExport';
import { chartContainerCss, SvgAxisFrame, SvgThemeScope } from './chartPrimitives';
import type { NciPoint } from '../../types/quantum';

function bgrPaletteRange(method: string, xBound: number): [number, number, number] {
  const m = method.toUpperCase();
  if (m.includes('IGM')) return [-xBound, 0, xBound];
  if (m.includes('IRI') || m.includes('DORI')) return [-0.04, 0, 0.02];
  return [-0.035, -0.0075, 0.02]; // NCI / RDG
}

function bgrScatterRgb(val: number, cMin: number, cMid: number, cMax: number, darkMode: boolean): [number, number, number] {
  const blue: [number, number, number] = darkMode ? [28, 108, 255] : [0, 32, 235];
  const green: [number, number, number] = darkMode ? [16, 224, 96] : [0, 196, 48];
  const red: [number, number, number] = darkMode ? [245, 52, 64] : [230, 16, 16];
  if (val <= cMin) return blue;
  if (val >= cMax) return red;
  if (val < cMid) {
    const u = (val - cMin) / Math.max(1e-6, cMid - cMin);
    return [
      Math.round(blue[0] * (1 - u) + green[0] * u),
      Math.round(blue[1] * (1 - u) + green[1] * u),
      Math.round(blue[2] * (1 - u) + green[2] * u),
    ];
  }
  const u = (val - cMid) / Math.max(1e-6, cMax - cMid);
  return [
    Math.round(green[0] * (1 - u) + red[0] * u),
    Math.round(green[1] * (1 - u) + red[1] * u),
    Math.round(green[2] * (1 - u) + red[2] * u),
  ];
}

function decodePackedXy(b64?: string): Float32Array | null {
  if (!b64) return null;
  try {
    const bin = atob(b64);
    const len = bin.length;
    if (len < 8 || len % 8 !== 0) return null;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return new Float32Array(bytes.buffer);
  } catch {
    return null;
  }
}

// 6. NciScatterChart: Publication-Grade HiDPI GPU Canvas IGMH/RDG/IRI 2D Scatter Chart
function hexToRgbTuple(hex: string): [number, number, number] {
  const c = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(c)) return [0, 0, 255];
  return [
    parseInt(c.slice(0, 2), 16),
    parseInt(c.slice(2, 4), 16),
    parseInt(c.slice(4, 6), 16),
  ];
}

function customThreeStopRgb(
  val: number,
  cMin: number,
  cMax: number,
  lowHex: string,
  midHex: string,
  highHex: string
): [number, number, number] {
  const span = Math.max(1e-9, cMax - cMin);
  const t = Math.max(0, Math.min(1, (val - cMin) / span));
  const c0 = hexToRgbTuple(lowHex);
  const c1 = hexToRgbTuple(midHex);
  const c2 = hexToRgbTuple(highHex);
  const [a, b, u] = t < 0.5 ? [c0, c1, t * 2] : [c1, c2, (t - 0.5) * 2];
  return [
    Math.round(a[0] * (1 - u) + b[0] * u),
    Math.round(a[1] * (1 - u) + b[1] * u),
    Math.round(a[2] * (1 - u) + b[2] * u),
  ];
}

export const NciScatterChart: React.FC<{
  points: NciPoint[];
  method: string;
  packedXyB64?: string;
  rawCount?: number;
  isIntra?: boolean;
  taskId?: string;
  colorScale?: { min: number; max: number; low: string; mid: string; high: string };
}> = ({ points, method, packedXyB64, rawCount, isIntra, taskId, colorScale }) => {
  const [customMinY, setCustomMinY] = useState<number>(0);
  const [customMaxY, setCustomMaxY] = useState<number | 'auto'>('auto');
  const [xMinCustom, setXMinCustom] = useState<number>(-0.05);
  const [xMaxCustom, setXMaxCustom] = useState<number>(0.05);
  const [axisPanelOpen, setAxisPanelOpen] = useState(false);
  const [pointSize, setPointSize] = useState<'fine' | 'std' | 'bold'>('std');
  const [isMaximized, setIsMaximized] = useState(false);
  const [hoverCoord, setHoverCoord] = useState<{ x: number; y: number } | null>(null);
  const [useFullRaw, setUseFullRaw] = useState(false);
  const [fullRawXy, setFullRawXy] = useState<Float32Array | null>(null);
  const [loadingFullRaw, setLoadingFullRaw] = useState(false);
  const [fullRawError, setFullRawError] = useState<string>('');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { style, updateStyle, applyToAll } = useChartStyle();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isMaximized) setIsMaximized(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMaximized]);

  useEffect(() => {
    setCustomMaxY('auto');
  }, [method]);

  // Reset cached full-raw buffer whenever a new calculation finishes
  useEffect(() => {
    setUseFullRaw(false);
    setFullRawXy(null);
    setFullRawError('');
  }, [taskId, packedXyB64]);

  const toggleFullRawMode = async () => {
    if (useFullRaw) {
      setUseFullRaw(false);
      return;
    }
    if (fullRawXy && fullRawXy.length > 0) {
      setUseFullRaw(true);
      return;
    }
    if (!taskId) return;
    setLoadingFullRaw(true);
    setFullRawError('');
    try {
      const res = await api.fetchWeakInteractionRawScatter(taskId);
      setFullRawXy(res.xy);
      setUseFullRaw(true);
    } catch (e: unknown) {
      setFullRawError((e instanceof Error ? e.message : String(e)) || '全量原始点加载失败');
    } finally {
      setLoadingFullRaw(false);
    }
  };

  const isIgm =
    method.toUpperCase().includes('IGM') ||
    points.some((p) => p.dg_intra !== undefined && p.dg_intra !== null);
  const isIri = method.toUpperCase().includes('IRI');
  const isIntraIgm =
    Boolean(isIntra) ||
    (isIgm &&
      points.length > 0 &&
      points.every((p) => p.dg_intra != null && Math.abs(p.rdg - p.dg_intra) < 1e-9));

  // Decode ultra-HD Float32Array (up to 120,000 points); fallback cleanly to JSON points
  const packedXyData = useMemo(() => {
    const decoded = decodePackedXy(packedXyB64);
    if (decoded && decoded.length >= 2) return decoded;
    const arr = new Float32Array(points.length * 2);
    for (let i = 0; i < points.length; i++) {
      arr[i * 2] = points[i].sign_lambda2_rho;
      arr[i * 2 + 1] = points[i].rdg;
    }
    return arr;
  }, [packedXyB64, points]);

  const xyData = useFullRaw && fullRawXy && fullRawXy.length >= 2 ? fullRawXy : packedXyData;
  const renderedPts = xyData.length / 2;

  const minX = xMinCustom;
  const maxX = xMaxCustom > xMinCustom ? xMaxCustom : xMinCustom + 0.02;
  const xSpan = Math.max(1e-6, maxX - minX);

  const rawMaxY = useMemo(() => {
    let m = 0;
    for (let i = 0; i < xyData.length; i += 2) {
      const x = xyData[i];
      const y = xyData[i + 1];
      if (x >= minX && x <= maxX && y > m) m = y;
    }
    return m;
  }, [xyData, minX, maxX]);

  const autoMaxY = isIgm
    ? Math.max(0.02, rawMaxY * 1.15)
    : isIri
    ? Math.min(5.0, Math.max(1.0, rawMaxY * 1.05))
    : Math.min(2.0, Math.max(0.5, rawMaxY * 1.05));
  const minY = Math.max(0, Number.isFinite(customMinY) ? customMinY : 0);
  const maxY =
    customMaxY === 'auto'
      ? Math.max(minY + 1e-4, autoMaxY)
      : Math.max(minY + 1e-4, customMaxY);
  const ySpan = Math.max(1e-6, maxY - minY);

  const w = isMaximized ? 1140 : 780;
  const h = isMaximized ? 640 : 465;
  const padL = Math.round(78 + (style.fontScale - 1) * 34);
  const padR = Math.round(98 + (style.fontScale - 1) * 36);
  const padT = 24;
  const padB = Math.round(62 + (style.fontScale - 1) * 28);
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const yAxisLabel = isIntraIgm
    ? 'δg_intra (a.u.)'
    : isIgm
    ? 'δg_inter (a.u.)'
    : isIri
    ? 'IRI (a.u.)'
    : 'RDG';

  const drawChartToCanvas = (canvas: HTMLCanvasElement, scale: number) => {
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(scale, scale);

    const dark = isDarkStyle(style);
    const fg = style.textColor;
    const muted = style.subTextColor;
    const borderCol = style.borderColor;
    const gridCol = style.gridColor;
    const zeroCol = dark ? 'rgba(148,163,184,0.36)' : 'rgba(15,23,42,0.26)';
    const fw = style.fontWeight;
    const ff = style.fontFamily;
    const tickFs = Math.round(13.5 * style.fontScale * 10) / 10;
    const titleFs = Math.round(16 * style.fontScale * 10) / 10;
    const cbFs = Math.round(12.5 * style.fontScale * 10) / 10;

    // Background (clear for true Alpha transparent mode)
    ctx.clearRect(0, 0, w, h);
    if (style.bgKind === 'solid') {
      ctx.fillStyle = style.bgColor;
      ctx.fillRect(0, 0, w, h);
    }

    // Optional subtle gridlines inside plot area
    const xTicks = [minX, minX + xSpan * 0.25, minX + xSpan * 0.5, minX + xSpan * 0.75, maxX];
    const yTicks = [minY, minY + 0.25 * ySpan, minY + 0.5 * ySpan, minY + 0.75 * ySpan, maxY];

    if (style.showGrid) {
      ctx.lineWidth = 0.85;
      for (const xt of xTicks) {
        const px = padL + ((xt - minX) / xSpan) * plotW;
        ctx.strokeStyle = Math.abs(xt) < 1e-9 ? zeroCol : gridCol;
        ctx.setLineDash(Math.abs(xt) < 1e-9 ? [4, 3] : [2, 3]);
        ctx.beginPath();
        ctx.moveTo(px, padT);
        ctx.lineTo(px, padT + plotH);
        ctx.stroke();
      }
      for (const yt of yTicks) {
        const py = padT + (1 - (yt - minY) / ySpan) * plotH;
        ctx.strokeStyle = gridCol;
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(padL, py);
        ctx.lineTo(padL + plotW, py);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    // Clip to plot box & render ALL active points (sub-pixel 120k OR lossless 100% raw) via 65 BGR buckets
    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, plotW, plotH);
    ctx.clip();

    const defaultRange = bgrPaletteRange(method, Math.max(Math.abs(minX), Math.abs(maxX)));
    const cMin = colorScale ? colorScale.min : defaultRange[0];
    const cMax = colorScale ? colorScale.max : defaultRange[2];
    const cMid = colorScale ? (colorScale.min + colorScale.max) * 0.5 : defaultRange[1];
    const evalScatterRgb = (val: number): [number, number, number] =>
      colorScale
        ? customThreeStopRgb(val, cMin, cMax, colorScale.low, colorScale.mid, colorScale.high)
        : bgrScatterRgb(val, cMin, cMid, cMax, dark);
    const numBuckets = 65;
    const bucketColors: string[] = new Array(numBuckets);
    const buckets: number[][] = Array.from({ length: numBuckets }, () => []);
    for (let b = 0; b < numBuckets; b++) {
      const val = cMin + (b / (numBuckets - 1)) * (cMax - cMin);
      const [r, g, bl] = evalScatterRgb(val);
      bucketColors[b] = `rgb(${r},${g},${bl})`;
    }

    const invX = plotW / xSpan;
    const invY = plotH / ySpan;
    const baseR = pointSize === 'fine' ? 0.95 : pointSize === 'bold' ? 1.85 : 1.35;
    const radius = isMaximized ? baseR * 1.2 : baseR;
    const diam = radius * 2;
    const fastRectMode = radius <= 1.1 || renderedPts > 200_000;

    for (let i = 0; i < xyData.length; i += 2) {
      const x = xyData[i];
      const y = xyData[i + 1];
      if (x < minX || x > maxX || y < minY || y > maxY) continue;
      const px = padL + (x - minX) * invX;
      const py = padT + plotH - (y - minY) * invY;
      const t = Math.max(0, Math.min(1, (x - cMin) / Math.max(1e-6, cMax - cMin)));
      const bIdx = Math.round(t * (numBuckets - 1));
      buckets[bIdx].push(px, py);
    }

    // Draw filled pixel-crisp squares/circles per bucket (fast GPU batching, solid continuous density)
    for (let b = 0; b < numBuckets; b++) {
      const arr = buckets[b];
      if (arr.length === 0) continue;
      ctx.fillStyle = bucketColors[b];
      if (fastRectMode) {
        for (let k = 0; k < arr.length; k += 2) {
          ctx.fillRect(arr[k] - radius, arr[k + 1] - radius, diam, diam);
        }
      } else {
        ctx.beginPath();
        for (let k = 0; k < arr.length; k += 2) {
          const cx = arr[k];
          const cy = arr[k + 1];
          ctx.moveTo(cx + radius, cy);
          ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        }
        ctx.fill();
      }
    }
    ctx.restore();

    // Publication frame border (supports 4-sided Box vs Bottom-Left L-Axes!) + inward tick marks
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 2.0;
    if (style.axisFrame === 'l-axes') {
      ctx.beginPath();
      ctx.moveTo(padL, padT);
      ctx.lineTo(padL, padT + plotH);
      ctx.lineTo(padL + plotW, padT + plotH);
      ctx.stroke();
    } else {
      ctx.strokeRect(padL, padT, plotW, plotH);
    }

    ctx.font = `${fw} ${tickFs}px ${ff}`;
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const xt of xTicks) {
      const px = padL + ((xt - minX) / (maxX - minX)) * plotW;
      ctx.beginPath();
      ctx.moveTo(px, padT + plotH);
      ctx.lineTo(px, padT + plotH - 7);
      if (style.axisFrame !== 'l-axes') {
        ctx.moveTo(px, padT);
        ctx.lineTo(px, padT + 7);
      }
      ctx.stroke();
      ctx.fillText(xt === 0 ? '0.00' : xt.toFixed(3).replace(/0$/, ''), px, padT + plotH + 8);
    }

    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const yt of yTicks) {
      const py = padT + (1 - (yt - minY) / ySpan) * plotH;
      ctx.beginPath();
      ctx.moveTo(padL, py);
      ctx.lineTo(padL + 7, py);
      if (style.axisFrame !== 'l-axes') {
        ctx.moveTo(padL + plotW, py);
        ctx.lineTo(padL + plotW - 7, py);
      }
      ctx.stroke();
      const label = maxY < 0.1 ? yt.toFixed(3) : maxY < 1.0 ? yt.toFixed(2) : yt.toFixed(1);
      ctx.fillText(label, padL - 9, py);
    }

    // Axis Titles (larger & bold by default for publication clarity)
    ctx.font = `${fw} ${titleFs}px ${ff}`;
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText('sign(λ₂)ρ (a.u.)', padL + plotW / 2, h - 8);

    ctx.save();
    ctx.translate(14, padT + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(yAxisLabel, 0, 0);
    ctx.restore();

    // Right-hand framed BGR Colorbar (matching gnuplot IGMscatter.gnu / RDGscatter.gnu & synced with custom colorScale)
    const cbX = padL + plotW + 18;
    const cbW = 16;
    const grad = ctx.createLinearGradient(0, padT + plotH, 0, padT);
    const [r0, g0, b0] = evalScatterRgb(cMin);
    const [r1, g1, b1] = evalScatterRgb(cMid);
    const [r2, g2, b2] = evalScatterRgb(cMax);
    const midStop = Math.max(0.05, Math.min(0.95, (cMid - cMin) / Math.max(1e-6, cMax - cMin)));
    grad.addColorStop(0, `rgb(${r0},${g0},${b0})`);
    grad.addColorStop(midStop, `rgb(${r1},${g1},${b1})`);
    grad.addColorStop(1, `rgb(${r2},${g2},${b2})`);
    ctx.fillStyle = grad;
    ctx.fillRect(cbX, padT, cbW, plotH);
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(cbX, padT, cbW, plotH);

    ctx.font = `${fw} ${cbFs}px ${ff}`;
    ctx.fillStyle = muted;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const cbVals = [cMax, (cMax + cMid) / 2, cMid, (cMid + cMin) / 2, cMin];
    for (const cv of cbVals) {
      const frac = 1 - (cv - cMin) / Math.max(1e-6, cMax - cMin);
      const cy = padT + frac * plotH;
      ctx.beginPath();
      ctx.moveTo(cbX + cbW, cy);
      ctx.lineTo(cbX + cbW + 5, cy);
      ctx.stroke();
      const txt = cv >= 0 ? `+${cv.toFixed(3)}` : cv.toFixed(3);
      ctx.fillText(txt, cbX + cbW + 8, Math.min(padT + plotH - 6, Math.max(padT + 7, cy)));
    }

    ctx.restore();
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.max(2, window.devicePixelRatio || 2);
    drawChartToCanvas(canvas, dpr);
  });

  const handleExport = (format: ExportFigureFormat) => {
    const scale = format === 'png-600' || format === 'tiff-600' || format === 'pdf' ? 3.5 : 2.0;
    const off = document.createElement('canvas');
    drawChartToCanvas(off, scale);
    const suffix = useFullRaw ? 'fullraw' : 'hd';
    exportCanvasFigure(
      off,
      `wavecraft_${method.toLowerCase()}_scatter_${suffix}`,
      format,
      style.bgKind === 'transparent'
    );
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width) * w;
    const my = ((e.clientY - rect.top) / rect.height) * h;
    if (mx >= padL && mx <= padL + plotW && my >= padT && my <= padT + plotH) {
      const x = minX + ((mx - padL) / plotW) * (maxX - minX);
      const y = (1 - (my - padT) / plotH) * maxY;
      setHoverCoord({ x, y });
    } else {
      setHoverCoord(null);
    }
  };

  return (
    <div
      className={`glass-panel rounded-2xl p-4 transition-all duration-300 ${
        isMaximized
          ? 'fixed inset-4 z-[90] bg-[#070b12] flex flex-col justify-between shadow-2xl border border-sky-500/40'
          : 'space-y-3'
      }`}
    >
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-bold text-slate-200">
            {method} 弱相互作用二维散点图
          </span>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-sky-300">
            {useFullRaw
              ? `全量无损 ${renderedPts.toLocaleString()} / ${(rawCount || renderedPts).toLocaleString()} 点 (100%)`
              : rawCount && rawCount > renderedPts
              ? `原始 ${rawCount.toLocaleString()} 点 · 亚像素 ${renderedPts.toLocaleString()} 点`
              : `GPU 渲染 ${renderedPts.toLocaleString()} 点`}
          </span>
          {taskId && rawCount && rawCount > packedXyData.length / 2 && (
            <button
              type="button"
              disabled={loadingFullRaw}
              onClick={toggleFullRawMode}
              className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded border font-semibold transition cursor-pointer ${
                useFullRaw
                  ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50'
                  : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-emerald-400/50 hover:text-emerald-200'
              }`}
              title="一键直读 Multiwfn output.txt 全部原始网格点（0 降采样，与 gnuplot 100% 完全一致）"
            >
              <Sparkles className="w-3 h-3" />
              <span>{loadingFullRaw ? '加载全量点...' : useFullRaw ? '已启用全量 100%' : '全量 100%'}</span>
            </button>
          )}
          {fullRawError && (
            <span className="text-[10px] text-rose-400">{fullRawError}</span>
          )}
          {hoverCoord && (
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30 text-emerald-300">
              sign(λ₂)ρ = {hoverCoord.x.toFixed(4)} · {yAxisLabel.split(' ')[0]} = {hoverCoord.y.toFixed(4)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <div className="flex items-center rounded-lg bg-slate-900 border border-slate-800 p-0.5 text-[10px]">
            {([['fine', '细'], ['std', '标准'], ['bold', '饱满']] as const).map(([k, lbl]) => (
              <button
                key={k}
                onClick={() => setPointSize(k)}
                className={`px-1.5 py-0.5 rounded cursor-pointer transition ${
                  pointSize === k ? 'bg-sky-500/25 text-sky-300 font-semibold' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setAxisPanelOpen((v) => !v)}
            className={`px-2 py-0.5 rounded-lg border text-[10px] font-mono cursor-pointer transition ${
              axisPanelOpen
                ? 'bg-sky-500/20 border-sky-400/50 text-sky-200 font-semibold'
                : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-sky-400'
            }`}
            title="自定义 X / Y 坐标轴上下限（默认可一键复位）"
          >
            XY 轴: [{minX.toFixed(2)}, {maxX >= 0 ? `+${maxX.toFixed(2)}` : maxX.toFixed(2)}] · Y≤{maxY.toFixed(isIgm ? 3 : 2)}
          </button>

          <ChartStyleToolbar
            style={style}
            onChange={updateStyle}
            onApplyAll={applyToAll}
            onExport={handleExport}
          />

          <Tooltip
            content={isMaximized ? '退出全屏模式 (Esc)' : '全屏放大散点图'}
            title="视口模式"
            shortcut="[F]"
          >
            <button
              onClick={() => setIsMaximized((v) => !v)}
              className={`p-1 rounded-lg border transition cursor-pointer ${
                isMaximized
                  ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-sky-300'
              }`}
            >
              {isMaximized ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          </Tooltip>
        </div>
      </div>

      {axisPanelOpen && (
        <div className="p-2.5 rounded-xl bg-slate-950/90 border border-slate-800 flex flex-wrap items-center gap-2.5 text-[11px] font-mono">
          <label className="flex items-center gap-1 text-slate-300">
            <span>X下限:</span>
            <input
              type="number"
              step="0.005"
              value={xMinCustom}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (Number.isFinite(v)) setXMinCustom(v);
              }}
              className="w-20 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-sky-200"
            />
          </label>
          <label className="flex items-center gap-1 text-slate-300">
            <span>X上限:</span>
            <input
              type="number"
              step="0.005"
              value={xMaxCustom}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (Number.isFinite(v)) setXMaxCustom(v);
              }}
              className="w-20 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-sky-200"
            />
          </label>
          <label className="flex items-center gap-1 text-slate-300">
            <span>Y下限:</span>
            <input
              type="number"
              step="0.005"
              min={0}
              value={customMinY}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (Number.isFinite(v) && v >= 0) setCustomMinY(v);
              }}
              className="w-20 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-emerald-200"
            />
          </label>
          <label className="flex items-center gap-1 text-slate-300">
            <span>Y上限:</span>
            <input
              type="number"
              step="0.005"
              min={0.001}
              value={customMaxY === 'auto' ? Number(autoMaxY.toFixed(4)) : customMaxY}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (Number.isFinite(v) && v > 0) setCustomMaxY(v);
              }}
              className="w-20 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-emerald-200"
            />
          </label>
          <div className="flex items-center gap-1 flex-wrap">
            {([
              ['±0.05 (VMD默认)', -0.05, 0.05],
              ['±0.03', -0.03, 0.03],
              ['±0.02', -0.02, 0.02],
              ['±0.08', -0.08, 0.08],
            ] as const).map(([lbl, lo, hi]) => (
              <button
                key={lbl}
                type="button"
                onClick={() => {
                  setXMinCustom(lo);
                  setXMaxCustom(hi);
                }}
                className="px-1.5 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[10px] text-slate-300 cursor-pointer"
              >
                {lbl}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setCustomMinY(0);
                setCustomMaxY('auto');
              }}
              className="px-1.5 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 text-[10px] text-emerald-200 cursor-pointer"
            >
              Y自动
            </button>
          </div>
        </div>
      )}

      <div className="relative w-full flex items-center justify-center overflow-hidden">
        <canvas
          ref={canvasRef}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverCoord(null)}
          style={{ aspectRatio: `${w} / ${h}`, ...chartContainerCss(style) }}
          className="w-full h-auto rounded-xl border border-slate-300/80 cursor-crosshair"
        />
      </div>
    </div>
  );
};

// 7. LineProfileChart: 1D Real Space Density Line Profile
