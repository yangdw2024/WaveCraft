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
import type { SpectrumCurve } from '../../types/quantum';

export const SpectrumChart: React.FC<{ curve: SpectrumCurve }> = ({ curve }) => {
  const [hovered, setHovered] = useState<number | null>(null);
  const [isMaximized, setIsMaximized] = useState(false);
  const [plotCardOpen, setPlotCardOpen] = useState(false);
  const specUpper = (curve?.spectrum_type || '').toUpperCase();
  const isIrLike = specUpper.includes('IR') || specUpper.includes('VCD');
  const isUvVis = specUpper.includes('UV');
  const isSignedChiral =
    specUpper.includes('ECD') || specUpper.includes('VCD') || specUpper.includes('ROA');
  const { settings, update, reset, typeKey } = useSpectrumPlotSettings(specUpper);
  const reverseX = effectiveReverseX(settings, specUpper);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const { style, updateStyle, applyToAll } = useChartStyle();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isMaximized) {
        setIsMaximized(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMaximized]);

  if (!curve || curve.x_values.length === 0) return null;

  const w = isMaximized ? 1100 : 740;
  const h = isMaximized ? 560 : 366;
  const padT = 38;
  const padB = 48;
  const showRightAxis = isUvVis && settings.showRightAxis;
  const padL = 68;
  const padR = showRightAxis ? 68 : 26;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const handleExport = (fmt: ExportFigureFormat) => {
    exportSvgFigure(
      svgRef.current,
      `wavecraft_spectrum_${(curve.spectrum_type || 'spec').replace(/[^a-zA-Z0-9_-]+/g, '_')}`,
      fmt,
      style,
      w,
      h
    );
  };

  // ---- Data extents ----
  let xDataMin = curve.x_values[0];
  let xDataMax = curve.x_values[0];
  for (const xv of curve.x_values) {
    if (xv < xDataMin) xDataMin = xv;
    if (xv > xDataMax) xDataMax = xv;
  }

  // Dual-Y for UV-Vis: Left Y = broadened epsilon curve, Right Y = oscillator strength f sticks
  // Signed Y for ECD/VCD: preserves negative Cotton-effect bands cleanly!
  const rawMinY = isSignedChiral
    ? Math.min(0, ...curve.y_values, ...curve.peaks.map((p) => p.intensity))
    : 0;
  const rawMaxY = Math.max(
    1e-5,
    ...curve.y_values,
    ...(isUvVis ? [] : curve.peaks.map((p) => p.intensity))
  );
  const autoYMin = isSignedChiral ? rawMinY * 1.12 : 0;
  const autoYMax = rawMaxY * 1.12;

  const rawRightMax = Math.max(
    1e-5,
    ...curve.peaks.map((p) => Math.abs(p.intensity))
  );
  const autoRightMax = rawRightMax * 1.15;

  const xRange = resolveLinearRange(
    settings.xAuto,
    settings.xMin,
    settings.xMax,
    xDataMin,
    xDataMax
  );
  const yRange = resolveLinearRange(
    settings.yAuto,
    settings.yMin,
    settings.yMax,
    autoYMin,
    autoYMax
  );
  const rightRange = resolveLinearRange(
    settings.rightAuto,
    settings.rightMin,
    settings.rightMax,
    0,
    autoRightMax
  );

  const minX = xRange.min;
  const maxX = xRange.max;
  const minY = yRange.min;
  const maxY = yRange.max;
  const rightMin = rightRange.min;
  const rightMax = rightRange.max;

  const xTicks = buildLinearTicks(minX, maxX, settings.xTicks);
  const yTicks = buildLinearTicks(minY, maxY, settings.yTicks);
  const rTicks = buildLinearTicks(rightMin, rightMax, settings.rightTicks);

  const xOf = (x: number) => {
    const frac = (x - minX) / Math.max(1e-9, maxX - minX);
    return padL + (reverseX ? 1 - frac : frac) * plotW;
  };
  const revY = Boolean(settings.reverseY);
  const yOf = (y: number) => {
    const frac = (y - minY) / Math.max(1e-9, maxY - minY);
    return revY ? padT + frac * plotH : padT + (1 - frac) * plotH;
  };
  const yOfStick = (f: number) => {
    if (!isUvVis) return yOf(f);
    const frac = (f - rightMin) / Math.max(1e-9, rightMax - rightMin);
    return revY ? padT + frac * plotH : padT + (1 - frac) * plotH;
  };
  const yZeroRaw = yOf(0);
  const yZero = Math.min(padT + plotH, Math.max(padT, yZeroRaw));

  const curveColor = settings.curveColor || style.primaryColor;
  const stickColor = settings.stickColor || style.secondaryColor;
  const rightColor = settings.stickColor || style.secondaryColor || '#e11d48';
  const annotationColor = settings.annotationColor || '#dc2626';
  const gridColor = style.gridColor || 'rgba(148,163,184,0.25)';

  const linePath = curve.x_values
    .map(
      (x, i) =>
        `${i === 0 ? 'M' : 'L'}${xOf(x).toFixed(2)},${yOf(curve.y_values[i]).toFixed(2)}`
    )
    .join(' ');
  const areaPath = `${linePath} L${xOf(curve.x_values[curve.x_values.length - 1]).toFixed(2)},${yZero.toFixed(2)} L${xOf(curve.x_values[0]).toFixed(2)},${yZero.toFixed(2)} Z`;

  // Pick strongest peaks, filtered by relative intensity threshold, for crisp callouts
  const maxPeakAbs = Math.max(1e-9, ...curve.peaks.map((p) => Math.abs(p.intensity)));
  const minPeakAbs = (maxPeakAbs * sanitizeSettings(settings).annotationThresholdPct) / 100;
  const topPeaks = settings.showAnnotations
    ? [...curve.peaks]
        .filter((p) => Math.abs(p.intensity) >= minPeakAbs && Math.abs(p.intensity) > 0)
        .sort((a, b) => Math.abs(b.intensity) - Math.abs(a.intensity))
        .slice(0, settings.annotationTopN)
    : [];

  const annotationUnit = settings.annotationShowUnit
    ? isIrLike || specUpper.includes('RAMAN')
      ? ' cm⁻¹'
      : isUvVis
        ? ' nm'
        : ''
    : '';

  const legendItems: Array<{ color: string; label: string; kind: 'line' | 'stick' }> = [];
  if (settings.showCurve) {
    legendItems.push({ color: curveColor, label: '展宽包络曲线', kind: 'line' });
  }
  if (settings.showSticks) {
    legendItems.push({
      color: stickColor,
      label: isUvVis ? '振子强度 f' : '峰位棒',
      kind: 'stick',
    });
  }
  if (settings.showAnnotations && topPeaks.length > 0) {
    legendItems.push({ color: annotationColor, label: '最强峰位标注', kind: 'line' });
  }
  const legendW = 118;
  const legendH = legendItems.length * 15 + 12;
  const legendX = padL + plotW - legendW - 8;
  const legendY = padT + 8;

  const content = (
    <div
      className={`glass-panel rounded-2xl p-4 transition-all duration-300 ${
        isMaximized
          ? 'fixed inset-4 z-[90] bg-[#070b12] flex flex-col justify-between gap-3 shadow-2xl border border-sky-500/40 overflow-y-auto'
          : 'space-y-3'
      }`}
    >
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-bold text-slate-200">
            {curve.spectrum_type || '模拟展宽'} 光谱曲线
          </span>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-800/80 text-violet-300">
            {curve.peaks.length} 个特征峰
            {isIrLike ? ' · 高→低波数' : isUvVis ? ' · 双Y轴 (ε / f)' : ''}
          </span>
          <button
            type="button"
            onClick={() => update({ reverseX: !reverseX })}
            className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-700 text-[10px] text-slate-300 hover:text-sky-300 cursor-pointer"
            title="切换 X 轴方向"
          >
            {reverseX ? 'X轴: 降序 (高→低)' : 'X轴: 升序 (低→高)'}
          </button>
          <button
            type="button"
            onClick={() => setPlotCardOpen((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10.5px] font-medium cursor-pointer transition ${
              plotCardOpen
                ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-sky-300'
            }`}
            title="打开可拖动绘图参数浮窗（也可直接右键光谱图弹出）"
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span>绘图参数</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <ChartStyleToolbar
            style={style}
            onChange={updateStyle}
            onApplyAll={applyToAll}
            onExport={handleExport}
          />

          <Tooltip
            content={isMaximized ? '退出全屏模式 (Esc)' : '全屏沉浸高分辨率查看光谱图与跃迁棒'}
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

      <div
        className="relative w-full flex items-center justify-center overflow-hidden"
        onContextMenu={(e) => {
          e.preventDefault();
          setPlotCardOpen(true);
        }}
        title="右键可弹出可拖动绘图参数卡片"
      >
        <svg
          id="wc-svg-spectrum"
          ref={svgRef}
          viewBox={`0 0 ${w} ${h}`}
          style={chartContainerCss(style)}
          className="w-full h-auto rounded-xl border border-slate-300/60"
        >
          <SvgThemeScope style={style} scopeId="wc-svg-spectrum" />
          <defs>
            <linearGradient id="spectFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={curveColor} stopOpacity="1" />
              <stop offset="100%" stopColor={curveColor} stopOpacity="0.06" />
            </linearGradient>
            <clipPath id="wc-spec-plot-clip">
              <rect x={padL} y={padT} width={plotW} height={plotH} />
            </clipPath>
          </defs>

          {/* Optional Grid: honors BOTH global ChartStyleToolbar showGrid and spectrum showGrid */}
          {style.showGrid && settings.showGrid && (
            <g>
              {xTicks.map((xv, i) => (
                <line
                  key={`gx-${i}`}
                  data-grid="true"
                  x1={xOf(xv)}
                  y1={padT}
                  x2={xOf(xv)}
                  y2={padT + plotH}
                  stroke={gridColor}
                  strokeWidth="1"
                  opacity="0.75"
                />
              ))}
              {yTicks.map((yv, i) => (
                <line
                  key={`gy-${i}`}
                  data-grid="true"
                  x1={padL}
                  y1={yOf(yv)}
                  x2={padL + plotW}
                  y2={yOf(yv)}
                  stroke={gridColor}
                  strokeWidth="1"
                  opacity="0.75"
                />
              ))}
            </g>
          )}

          {/* Zero baseline for signed ECD/VCD */}
          {isSignedChiral && (
            <line
              x1={padL}
              y1={yZero}
              x2={padL + plotW}
              y2={yZero}
              stroke="#64748b"
              strokeWidth="1"
              strokeDasharray="4 3"
            />
          )}

          <g clipPath="url(#wc-spec-plot-clip)">
            {/* Area fill under curve */}
            {settings.showFill && (
              <path d={areaPath} fill="url(#spectFill)" fillOpacity={settings.fillOpacity} />
            )}

            {/* Stick peaks */}
            {settings.showSticks &&
              curve.peaks.map((p, idx) => {
                const sx = xOf(p.x_value);
                const rawSy = yOfStick(p.intensity);
                const sy = Math.min(padT + plotH, Math.max(padT, rawSy));
                const isHov = hovered === idx;
                if (sx < padL - 1 || sx > padL + plotW + 1) return null;
                return (
                  <g
                    key={p.index || idx}
                    onMouseEnter={() => setHovered(idx)}
                    onMouseLeave={() => setHovered(null)}
                    className="cursor-pointer"
                  >
                    <title>
                      {`#${p.index}: ${p.x_value.toFixed(3)}${annotationUnit} · 强度 ${p.intensity.toFixed(4)}`}
                    </title>
                    <line
                      x1={sx}
                      y1={yZero}
                      x2={sx}
                      y2={sy}
                      stroke={stickColor}
                      strokeWidth={isHov ? settings.stickWidth * 1.7 : settings.stickWidth}
                      opacity={isHov ? 1 : settings.stickOpacity}
                    />
                    <circle
                      cx={sx}
                      cy={sy}
                      r={isHov ? 3.8 : Math.min(3.2, 1.7 + settings.stickWidth * 0.35)}
                      fill={stickColor}
                      opacity={isHov ? 1 : Math.max(0.75, settings.stickOpacity)}
                    />
                  </g>
                );
              })}

            {/* Broadened envelope curve */}
            {settings.showCurve && (
              <path
                d={linePath}
                fill="none"
                stroke={curveColor}
                strokeWidth={settings.curveWidth}
                strokeOpacity={settings.curveOpacity}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )}

            {/* Peak callouts (top-N filtered by relative intensity threshold) */}
            {topPeaks.map((pk, i) => {
              const sx = xOf(pk.x_value);
              if (sx < padL || sx > padL + plotW) return null;
              let nearestIdx = 0;
              let bestDx = Infinity;
              for (let j = 0; j < curve.x_values.length; j++) {
                const dx = Math.abs(curve.x_values[j] - pk.x_value);
                if (dx < bestDx) {
                  bestDx = dx;
                  nearestIdx = j;
                }
              }
              const envY = yOf(curve.y_values[nearestIdx] ?? 0);
              const stickY = yOfStick(pk.intensity);
              const anchorY =
                (pk.intensity >= 0) !== revY
                  ? Math.min(stickY, envY) - 8
                  : Math.max(stickY, envY) + 14;
              const sy = Math.max(padT + 14, Math.min(padT + plotH - 8, anchorY));
              return (
                <text
                  key={`pk-${i}`}
                  x={sx}
                  y={sy}
                  textAnchor="middle"
                  fill={annotationColor}
                  data-keep-fill="true"
                  fontSize="10"
                  fontWeight="700"
                  fontFamily="monospace"
                >
                  {`${pk.x_value.toFixed(settings.annotationPrecision)}${annotationUnit}`}
                </text>
              );
            })}
          </g>

          {/* Axis Frame (4-sided Box OR Bottom-Left L-Axes) */}
          <SvgAxisFrame
            axisFrame={style.axisFrame}
            padL={padL}
            padT={padT}
            plotW={plotW}
            plotH={plotH}
            borderColor={style.borderColor}
          />

          {/* X ticks */}
          {xTicks.map((xv, i) => (
            <g key={`sxt-${i}`}>
              <line
                x1={xOf(xv)}
                y1={padT + plotH}
                x2={xOf(xv)}
                y2={padT + plotH - 5}
                stroke={style.borderColor || '#475569'}
                strokeWidth="1.2"
              />
              <text
                x={xOf(xv)}
                y={padT + plotH + 17}
                textAnchor="middle"
                fill={style.textColor || '#94a3b8'}
                fontSize="11"
                fontFamily="monospace"
              >
                {formatAxisTick(xv, settings.xPrecision)}
              </text>
            </g>
          ))}

          {/* Left Y ticks */}
          {yTicks.map((yv, i) => (
            <g key={`syt-${i}`}>
              <line
                x1={padL}
                y1={yOf(yv)}
                x2={padL + 5}
                y2={yOf(yv)}
                stroke={style.borderColor || '#475569'}
                strokeWidth="1.2"
              />
              <text
                x={padL - 7}
                y={yOf(yv) + 4}
                textAnchor="end"
                fill={style.textColor || '#94a3b8'}
                fontSize="10.5"
                fontFamily="monospace"
              >
                {formatAxisTick(yv, settings.yPrecision)}
              </text>
            </g>
          ))}

          {/* Right Y ticks (Oscillator Strength f for UV-Vis) */}
          {showRightAxis &&
            rTicks.map((fv, i) => {
              const ry = padT + (1 - (fv - rightMin) / Math.max(1e-9, rightMax - rightMin)) * plotH;
              return (
                <g key={`ryt-${i}`}>
                  <line
                    x1={padL + plotW}
                    y1={ry}
                    x2={padL + plotW - 5}
                    y2={ry}
                    stroke={rightColor}
                    strokeWidth="1.2"
                  />
                  <text
                    x={padL + plotW + 7}
                    y={ry + 4}
                    textAnchor="start"
                    fill={rightColor}
                    data-keep-fill="true"
                    fontSize="10.5"
                    fontFamily="monospace"
                  >
                    {formatAxisTick(fv, settings.rightPrecision)}
                  </text>
                </g>
              );
            })}

          {/* Legend */}
          {settings.showLegend && legendItems.length > 0 && (
            <g>
              <rect
                x={legendX}
                y={legendY}
                width={legendW}
                height={legendH}
                rx="6"
                fill={style.bgKind === 'transparent' ? 'rgba(255,255,255,0.78)' : style.bgColor}
                fillOpacity={style.bgKind === 'transparent' ? 0.85 : 0.88}
                stroke={style.borderColor}
                strokeWidth="0.8"
              />
              {legendItems.map((it, idx) => {
                const ly = legendY + 14 + idx * 15;
                return (
                  <g key={idx}>
                    {it.kind === 'stick' ? (
                      <>
                        <line
                          x1={legendX + 8}
                          y1={ly}
                          x2={legendX + 22}
                          y2={ly}
                          stroke={it.color}
                          strokeWidth="1.8"
                        />
                        <circle cx={legendX + 15} cy={ly} r="2.2" fill={it.color} />
                      </>
                    ) : (
                      <line
                        x1={legendX + 8}
                        y1={ly}
                        x2={legendX + 22}
                        y2={ly}
                        stroke={it.color}
                        strokeWidth="2.2"
                      />
                    )}
                    <text x={legendX + 28} y={ly + 3.5} fontSize="9.5">
                      {it.label}
                    </text>
                  </g>
                );
              })}
            </g>
          )}

          <text
            x={padL + plotW / 2}
            y={h - 8}
            textAnchor="middle"
            fill={style.textColor || '#cbd5e1'}
            fontSize="12"
            fontWeight="700"
          >
            {settings.xLabel ||
              curve.x_label ||
              (isIrLike ? 'Wavenumber (cm⁻¹)' : 'Wavelength (nm)')}
          </text>
          <text
            x={18}
            y={padT + plotH / 2}
            textAnchor="middle"
            fill={style.textColor || '#cbd5e1'}
            fontSize="12"
            fontWeight="700"
            transform={`rotate(-90 18 ${padT + plotH / 2})`}
          >
            {settings.yLabel ||
              curve.y_label ||
              (isUvVis ? 'ε (L mol⁻¹ cm⁻¹)' : 'Intensity')}
          </text>
          {showRightAxis && (
            <text
              x={w - 12}
              y={padT + plotH / 2}
              textAnchor="middle"
              fill={rightColor}
              data-keep-fill="true"
              fontSize="11.5"
              fontWeight="700"
              transform={`rotate(90 ${w - 12} ${padT + plotH / 2})`}
            >
              {settings.rightLabel || 'Oscillator Strength (f)'}
            </text>
          )}
        </svg>
      </div>
      <div className="text-[10.5px] text-slate-500">
        提示：点击上方「绘图参数」或直接<span className="text-sky-400">右键光谱图</span>可弹出可拖动参数卡片（当前谱类型：{typeKey}，修改实时生效且不遮挡曲线）。
      </div>
      {createPortal(
        <FloatingPlotCard
          open={plotCardOpen}
          onClose={() => setPlotCardOpen(false)}
          title={`光谱绘图参数 · ${typeKey}`}
          subtitle="按谱类型独立记忆 · 拖动标题栏移动"
          storageKey={`spectrum_plot_${typeKey}`}
          onReset={reset}
        >
          <SpectrumPlotControls
            embedded={true}
            settings={settings}
            onChange={update}
            onReset={reset}
            isUvVis={isUvVis}
            isIrLike={isIrLike}
            xDataRange={[xDataMin, xDataMax]}
            yDataRange={[rawMinY, rawMaxY]}
            rightDataRange={[0, rawRightMax]}
            xInvalid={xRange.invalid}
            yInvalid={yRange.invalid}
            rightInvalid={rightRange.invalid}
          />
        </FloatingPlotCard>,
        document.body
      )}
    </div>
  );

  return isMaximized ? createPortal(content, document.body) : content;
};

// Official Multiwfn BGR palette presets matching IGMscatter.gnu / RDGscatter.gnu / IRIscatter.gnu
