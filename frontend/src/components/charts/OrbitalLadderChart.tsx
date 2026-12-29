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
import type { OrbitalInfo } from '../../types/quantum';

export const OrbitalLadderChart: React.FC<{
  orbitals: OrbitalInfo[];
  selectedOrbital?: number;
  onSelectOrbital?: (idx: number) => void;
}> = ({ orbitals, selectedOrbital, onSelectOrbital }) => {
  if (orbitals.length === 0) return null;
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

  const homoIdx = orbitals.reduce((acc, o) => (o.occupancy > 0.01 ? Math.max(acc, o.index) : acc), 0);
  const [customSpan, setCustomSpan] = useState<number | null>(null);
  const windowCount = customSpan ?? (isMaximized ? 12 : 7);
  const windowOrbs = orbitals
    .filter((o) => Math.abs(o.index - homoIdx) <= windowCount && o.energy_ev > -45 && o.energy_ev < 45)
    .sort((a, b) => b.energy_ev - a.energy_ev || b.index - a.index);
  if (windowOrbs.length === 0) return null;

  const w = isMaximized ? 900 : 540;
  const padT = 36;
  const padB = 22;
  const rowStep = isMaximized ? 30 : 24;
  const h = Math.max(340, padT + padB + windowOrbs.length * rowStep);

  const content = (
    <div
      className={`glass-panel rounded-2xl p-4 transition-all duration-300 ${
        isMaximized
          ? 'fixed inset-4 z-[90] bg-[#070b12] flex flex-col gap-3 shadow-2xl border border-sky-500/40 overflow-y-auto'
          : 'space-y-3 h-full flex flex-col min-h-0'
      }`}
    >
      <div className="shrink-0 flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-bold text-slate-200">
            前线分子轨道能级阶梯 (点击任意轨道剖析成分)
          </span>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
            HOMO: #{homoIdx}
          </span>
          <select
            value={windowCount}
            onChange={(e) => setCustomSpan(Number(e.target.value))}
            title="调整显示的 HOMO/LUMO 上下轨道数量"
            className="text-[10px] font-mono bg-slate-900 border border-slate-700 rounded-md px-1.5 py-0.5 text-slate-200 cursor-pointer"
          >
            <option value={5}>±5 条</option>
            <option value={7}>±7 条</option>
            <option value={12}>±12 条</option>
            <option value={20}>±20 条</option>
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <ChartStyleToolbar
            style={style}
            onChange={updateStyle}
            onApplyAll={applyToAll}
            onExport={(fmt) => exportSvgFigure(svgRef.current, 'wavecraft_mo_ladder', fmt, style, w, h)}
          />
          <Tooltip content={isMaximized ? '退出全屏 (Esc)' : '全屏放大图表'}>
            <button
              type="button"
              onClick={() => setIsMaximized(!isMaximized)}
              className={`p-1 rounded-lg border transition cursor-pointer flex items-center gap-1 ${
                isMaximized
                  ? 'bg-amber-500/20 border-amber-400/40 text-amber-200 px-2'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-sky-300'
              }`}
            >
              {isMaximized ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              {isMaximized && <span className="text-[11px] font-semibold">退出全屏</span>}
            </button>
          </Tooltip>
        </div>
      </div>

      <div className={`relative w-full flex items-start justify-center overflow-auto ${isMaximized ? 'flex-1 min-h-0' : 'flex-1 min-h-[240px]'}`}>
        <svg
          id="wc-svg-mo-ladder"
          ref={svgRef}
          viewBox={`0 0 ${w} ${h}`}
          style={chartContainerCss(style)}
          className="w-full h-auto max-w-full rounded-xl border border-slate-300/60"
        >
          <SvgThemeScope style={style} scopeId="wc-svg-mo-ladder" />
          {windowOrbs.map((orb, rowIdx) => {
            const y = padT + rowIdx * rowStep + 10;
            const isOcc = orb.occupancy > 0.01;
            const isSel = selectedOrbital === orb.index;
            const stroke = isSel ? '#facc15' : isOcc ? '#38bdf8' : '#a78bfa';
            const midX1 = isMaximized ? 200 : 130;
            const midX2 = isMaximized ? 560 : 335;
            return (
              <g
                key={`${orb.index}-${orb.spin_type}`}
                onClick={() => onSelectOrbital?.(orb.index)}
                className="cursor-pointer"
              >
                {orb.label === 'LUMO' && (
                  <line
                    x1={24}
                    y1={y + rowStep * 0.5}
                    x2={w - 24}
                    y2={y + rowStep * 0.5}
                    stroke="rgba(148,163,184,0.22)"
                    strokeDasharray="4 4"
                  />
                )}
                <line
                  x1={midX1}
                  y1={y}
                  x2={midX2}
                  y2={y}
                  stroke={stroke}
                  strokeWidth={isSel || orb.label === 'HOMO' || orb.label === 'LUMO' ? 3.2 : 1.8}
                />
                <text x={midX1 - 10} y={y + 4} textAnchor="end" fill="#cbd5e1" fontSize={isMaximized ? '12' : '10.5'} fontFamily="monospace">
                  MO {orb.index} {orb.label ? `(${orb.label})` : ''}
                </text>
                <text x={midX2 + 10} y={y + 4} fill={stroke} fontSize={isMaximized ? '12' : '10.5'} fontFamily="monospace">
                  {orb.energy_ev.toFixed(2)} eV · 电子占据数 {orb.occupancy.toFixed(1)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );

  return isMaximized ? createPortal(content, document.body) : content;
};

// 4. DosChart: Total Density of States (TDOS) with Frontier Window, Clear HOMO/LUMO Callouts, and Box/L-Axes Toggle
