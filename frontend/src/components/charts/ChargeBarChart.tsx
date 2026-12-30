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
import type { ChargeEntry } from '../../types/quantum';

type ChargeFilterMode = 'top-extrema' | 'heavy-only' | 'by-element' | 'all';

export const ChargeBarChart: React.FC<{ charges: ChargeEntry[]; method: string }> = ({
  charges,
  method,
}) => {
  const [isMaximized, setIsMaximized] = useState(false);
  const [filterMode, setFilterMode] = useState<ChargeFilterMode>(
    charges.length > 36 ? 'top-extrema' : 'all'
  );
  const [showValues, setShowValues] = useState<boolean>(charges.length <= 28);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const { style, updateStyle, applyToAll } = useChartStyle();

  useEffect(() => {
    setFilterMode(charges.length > 36 ? 'top-extrema' : 'all');
    setShowValues(charges.length <= 28);
  }, [charges.length]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isMaximized) setIsMaximized(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMaximized]);

  const displayedItems = useMemo(() => {
    if (filterMode === 'by-element') {
      const groups = new Map<string, number[]>();
      for (const c of charges) {
        const arr = groups.get(c.element) || [];
        arr.push(c.charge);
        groups.set(c.element, arr);
      }
      return Array.from(groups.entries()).map(([el, vals], idx) => {
        const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
        const minV = Math.min(...vals);
        const maxV = Math.max(...vals);
        return {
          key: `el-${el}`,
          label: `${el} (n=${vals.length})`,
          charge: mean,
          detail: `${el} 共 ${vals.length} 原子 · 均值 ${mean.toFixed(4)} e (范围 ${minV.toFixed(3)} ~ ${maxV.toFixed(3)} e)`,
          index: idx + 1,
        };
      });
    }
    let subset = charges;
    if (filterMode === 'heavy-only') {
      const heavy = charges.filter((c) => c.element !== 'H');
      subset = heavy.length > 0 ? heavy : charges;
    } else if (filterMode === 'top-extrema' && charges.length > 24) {
      const pos = [...charges].filter((c) => c.charge >= 0).sort((a, b) => b.charge - a.charge).slice(0, 12);
      const neg = [...charges].filter((c) => c.charge < 0).sort((a, b) => a.charge - b.charge).slice(0, 12);
      subset = [...pos, ...neg].sort((a, b) => a.index - b.index);
    }
    return subset.map((c) => ({
      key: `atom-${c.index}`,
      label: `${c.element}${c.index}`,
      charge: c.charge,
      detail: `${c.element}${c.index}: ${c.charge >= 0 ? '+' : ''}${c.charge.toFixed(5)} e`,
      index: c.index,
    }));
  }, [charges, filterMode]);

  const maxAbs = Math.max(0.15, ...displayedItems.map((c) => Math.abs(c.charge))) * 1.12;
  if (charges.length === 0 || displayedItems.length === 0) return null;
  const w = isMaximized ? 1160 : 720;
  const h = isMaximized ? 560 : 330;
  const padL = 58;
  const padR = 22;
  const padT = 32;
  const padB = 56;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const zeroY = padT + plotH / 2;
  const barSlot = plotW / Math.max(1, displayedItems.length);
  const barW = Math.max(2, Math.min(44, barSlot * 0.7));
  const canShowNumbers = showValues && displayedItems.length <= 32;
  const xLabelStep = Math.max(1, Math.ceil(displayedItems.length / (isMaximized ? 34 : 20)));
  const rotateXLabels = displayedItems.length > 14;

  const content = (
    <div
      className={`glass-panel rounded-2xl p-4 transition-all duration-300 ${
        isMaximized
          ? 'fixed inset-0 z-[90] bg-[#06090f] p-6 flex flex-col justify-between overflow-auto'
          : 'space-y-2.5'
      }`}
    >
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-bold text-slate-200">
            {method} 原子净电荷分布 (e)
          </span>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-sky-300">
            显示 {displayedItems.length} / {charges.length} 原子 · 极值: ±{(maxAbs / 1.12).toFixed(3)} e
          </span>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <select
            value={filterMode}
            onChange={(e) => {
              const m = e.target.value as ChargeFilterMode;
              setFilterMode(m);
              if (m === 'top-extrema' || m === 'by-element') setShowValues(true);
              else if (m === 'all' && charges.length > 32) setShowValues(false);
            }}
            className="text-[11px] bg-slate-900 border border-slate-700 rounded-md px-2 py-0.5 text-slate-200"
            title="大分子推荐切换为「极值 Top 24」或「按元素均值」避免柱条与数字重叠"
          >
            <option value="top-extrema">极值 Top 24 (大分子推荐)</option>
            <option value="heavy-only">仅重原子 (非H)</option>
            <option value="by-element">按元素统计均值</option>
            <option value="all">全部原子 ({charges.length})</option>
          </select>

          <label className="inline-flex items-center gap-1 text-[10px] text-slate-300 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={showValues}
              onChange={(e) => setShowValues(e.target.checked)}
              className="accent-cyan-400"
            />
            <span>数值</span>
          </label>

          <ChartStyleToolbar
            style={style}
            onChange={updateStyle}
            onApplyAll={applyToAll}
            onExport={(fmt) => exportSvgFigure(svgRef.current, `wavecraft_charges_${method}`, fmt, style, w, h)}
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

      <div className="relative w-full flex flex-col items-center justify-center overflow-hidden">
        <svg
          id="wc-svg-charges"
          ref={svgRef}
          viewBox={`0 0 ${w} ${h}`}
          style={chartContainerCss(style)}
          className={`${isMaximized ? 'max-h-[78vh] w-auto max-w-full' : 'w-full h-auto'} rounded-xl border border-slate-300/60`}
        >
          <SvgThemeScope style={style} scopeId="wc-svg-charges" />
          <line x1={padL} y1={zeroY} x2={padL + plotW} y2={zeroY} stroke={style.borderColor} strokeWidth="1" strokeDasharray="4 3" opacity="0.65" />
          {[-maxAbs, -maxAbs / 2, 0, maxAbs / 2, maxAbs].map((val, i) => {
            const y = zeroY - (val / maxAbs) * (plotH / 2);
            return (
              <g key={i}>
                {i > 0 && i < 4 && (
                  <line data-grid="true" x1={padL} y1={y} x2={padL + plotW} y2={y} stroke={style.gridColor} strokeDasharray="3 3" />
                )}
                <line data-axis="true" x1={padL} y1={y} x2={padL + 5} y2={y} stroke={style.borderColor} strokeWidth="1.1" />
                <text x={padL - 8} y={y + 4} textAnchor="end" fontSize={10.5 * style.fontScale}>
                  {val.toFixed(2)}
                </text>
              </g>
            );
          })}

          {displayedItems.map((c, idx) => {
            const cx = padL + idx * barSlot + barSlot / 2;
            const bh = (Math.abs(c.charge) / maxAbs) * (plotH / 2);
            const y = c.charge >= 0 ? zeroY - bh : zeroY;
            const fill = c.charge >= 0 ? style.primaryColor : style.secondaryColor;
            const isHov = hoveredIdx === idx;
            return (
              <g
                key={c.key}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="cursor-pointer"
              >
                <rect
                  x={cx - barW / 2}
                  y={y}
                  width={barW}
                  height={Math.max(1.5, bh)}
                  rx={barW > 8 ? 3 : 1}
                  fill={fill}
                  fillOpacity={isHov ? 1 : 0.88}
                />
                {canShowNumbers && (
                  <text
                    x={cx}
                    y={c.charge >= 0 ? Math.max(padT + 10, y - 4) : Math.min(padT + plotH - 4, y + bh + 11)}
                    textAnchor="middle"
                    fontSize={Math.min(10.5, Math.max(8, barSlot * 0.38)) * style.fontScale}
                  >
                    {c.charge.toFixed(2)}
                  </text>
                )}
                {idx % xLabelStep === 0 && (
                  <text
                    x={cx}
                    y={padT + plotH + (rotateXLabels ? 16 : 18)}
                    textAnchor={rotateXLabels ? 'end' : 'middle'}
                    fontSize={10 * style.fontScale}
                    transform={rotateXLabels ? `rotate(-38 ${cx} ${padT + plotH + 16})` : undefined}
                  >
                    {c.label}
                  </text>
                )}
              </g>
            );
          })}

          <SvgAxisFrame
            axisFrame={style.axisFrame}
            padL={padL}
            padT={padT}
            plotW={plotW}
            plotH={plotH}
            borderColor={style.borderColor}
          />

          <text
            x={16}
            y={padT + plotH / 2}
            textAnchor="middle"
            fontSize={11.5 * style.fontScale}
            transform={`rotate(-90 16 ${padT + plotH / 2})`}
          >
            Net Charge (e)
          </text>
        </svg>

        {hoveredIdx !== null && displayedItems[hoveredIdx] && (
          <div className="mt-2 w-full px-3 py-1 rounded-lg bg-slate-900/90 border border-slate-700 text-[11px] font-mono text-sky-200 text-center">
            {displayedItems[hoveredIdx].detail}
          </div>
        )}
      </div>
    </div>
  );

  return isMaximized ? createPortal(content, document.body) : content;
};

// 2. BondOrderBarChart: Covalent Bond Order Strengths
