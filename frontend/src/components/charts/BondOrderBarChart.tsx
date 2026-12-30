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
import type { BondOrderEntry } from '../../types/quantum';

export const BondOrderBarChart: React.FC<{ bonds: BondOrderEntry[]; method: string }> = ({
  bonds,
  method,
}) => {
  const top = bonds.slice(0, 16);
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

  if (top.length === 0) return null;

  const maxBo = Math.max(1.2, ...top.map((b) => Math.abs(b.bond_order)));
  const w = isMaximized ? 1100 : 680;
  const h = isMaximized ? Math.max(450, top.length * 32 + 60) : Math.max(240, top.length * 26 + 56);
  const padL = 128;
  const padR = 65;
  const padT = 32;
  const plotW = w - padL - padR;

  return (
    <div
      className={`glass-panel rounded-2xl p-4 transition-all duration-300 ${
        isMaximized
          ? 'fixed inset-4 z-[90] bg-[#070b12] flex flex-col justify-between shadow-2xl border border-sky-500/40 overflow-y-auto'
          : 'space-y-3'
      }`}
    >
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-slate-200">
            {method} 键级强度分布 (Top {top.length})
          </span>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-sky-300">
            最大键级: {maxBo.toFixed(3)}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <ChartStyleToolbar
            style={style}
            onChange={updateStyle}
            onApplyAll={applyToAll}
            onExport={(fmt) => exportSvgFigure(svgRef.current, `wavecraft_bond_orders_${method}`, fmt, style, w, h)}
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
          id="wc-svg-bonds"
          ref={svgRef}
          viewBox={`0 0 ${w} ${h}`}
          style={chartContainerCss(style)}
          className="w-full h-auto rounded-xl border border-slate-300/60"
        >
          <SvgThemeScope style={style} scopeId="wc-svg-bonds" />
          {top.map((b, i) => {
            const stepY = isMaximized ? 32 : 26;
            const y = padT + i * stepY;
            const bw = (Math.max(0, b.bond_order) / maxBo) * plotW;
            const color = b.bond_order > 1.75 ? style.secondaryColor : b.bond_order > 1.2 ? style.primaryColor : style.accentColor;
            return (
              <g key={`${b.atom1}-${b.atom2}-${i}`}>
                <text x={padL - 10} y={y + 13} textAnchor="end" fill="#cbd5e1" fontSize={isMaximized ? '12' : '11'} fontFamily="monospace">
                  {b.atom1} — {b.atom2}
                </text>
                <rect x={padL} y={y + 2} width={plotW} height={isMaximized ? 18 : 15} rx={4} fill="rgba(30,41,59,0.5)" />
                <rect x={padL} y={y + 2} width={Math.max(3, bw)} height={isMaximized ? 18 : 15} rx={4} fill={color} fillOpacity={0.88} />
                <text x={padL + bw + 8} y={y + 13} fill="#e2e8f0" fontSize={isMaximized ? '11.5' : '10.5'} fontFamily="monospace">
                  {b.bond_order.toFixed(4)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};

// 3. OrbitalLadderChart: Frontier MO Energy Ladder
