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
import type { LinePoint } from '../../types/quantum';

export const LineProfileChart: React.FC<{
  points: LinePoint[];
  title: string;
}> = ({ points, title }) => {
  const [isMaximized, setIsMaximized] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const { style, updateStyle, applyToAll } = useChartStyle();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isMaximized) setIsMaximized(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMaximized]);

  if (points.length === 0) return null;

  const w = isMaximized ? 1100 : 720;
  const h = isMaximized ? 560 : 250;
  const padL = 62;
  const padR = 24;
  const padT = 30;
  const padB = 38;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const minX = points[0].dist_angstrom;
  const maxX = points[points.length - 1].dist_angstrom;
  const minY = Math.min(...points.map((p) => p.value));
  const maxY = Math.max(...points.map((p) => p.value));
  const spanY = Math.max(1e-9, maxY - minY);

  const xOf = (x: number) => padL + ((x - minX) / Math.max(1e-6, maxX - minX)) * plotW;
  const yOf = (y: number) => padT + (1 - (y - minY) / spanY) * plotH;

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(p.dist_angstrom).toFixed(1)},${yOf(p.value).toFixed(1)}`)
    .join(' ');

  return (
    <div
      className={`glass-panel rounded-2xl p-4 transition-all duration-300 ${
        isMaximized
          ? 'fixed inset-4 z-[90] bg-[#070b12] flex flex-col justify-between shadow-2xl border border-sky-500/40'
          : 'space-y-3'
      }`}
    >
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-slate-200">
            {title} ({points.length} 采样点)
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <ChartStyleToolbar
            style={style}
            onChange={updateStyle}
            onApplyAll={applyToAll}
            onExport={(fmt) => exportSvgFigure(svgRef.current, 'wavecraft_line_profile', fmt, style, w, h)}
          />
          <Tooltip content={isMaximized ? '退出全屏 (Esc)' : '全屏放大图表'}>
            <button
              onClick={() => setIsMaximized(!isMaximized)}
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

      <div className="relative w-full flex items-center justify-center overflow-hidden">
        <svg
          id="wc-svg-line-profile"
          ref={svgRef}
          viewBox={`0 0 ${w} ${h}`}
          style={chartContainerCss(style)}
          className="w-full h-auto rounded-xl border border-slate-300/60"
        >
          <SvgThemeScope style={style} scopeId="wc-svg-line-profile" />
          <path d={linePath} fill="none" stroke={style.primaryColor} strokeWidth="2.3" />
          <SvgAxisFrame
            axisFrame={style.axisFrame}
            padL={padL}
            padT={padT}
            plotW={plotW}
            plotH={plotH}
            borderColor={style.borderColor}
          />
          {[0, 0.25, 0.5, 0.75, 1].map((f, i) => {
            const xv = minX + (maxX - minX) * f;
            return (
              <text key={i} x={xOf(xv)} y={padT + plotH + 15} textAnchor="middle" fill="#94a3b8" fontSize="10" fontFamily="monospace">
                {xv.toFixed(2)}
              </text>
            );
          })}
          <text x={padL - 8} y={padT + 8} textAnchor="end" fill="#94a3b8" fontSize="10" fontFamily="monospace">
            {maxY.toExponential(1)}
          </text>
          <text x={padL - 8} y={padT + plotH} textAnchor="end" fill="#94a3b8" fontSize="10" fontFamily="monospace">
            {minY.toExponential(1)}
          </text>
          <text x={padL + plotW / 2} y={h - 6} textAnchor="middle" fill="#cbd5e1" fontSize="11">
            沿键轴路径距离 (Å)
          </text>
        </svg>
      </div>
    </div>
  );
};
