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
import type { DosCurve } from '../../types/quantum';

export const DosChart: React.FC<{ curve: DosCurve }> = ({ curve }) => {
  if (!curve.points.length) return null;
  const [isMaximized, setIsMaximized] = useState(false);
  const [energyWindow, setEnergyWindow] = useState<'frontier' | 'valence' | 'full'>('frontier');
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isMaximized) {
        setIsMaximized(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMaximized]);

  const { style, updateStyle, applyToAll } = useChartStyle();

  const handleExport = (fmt: ExportFigureFormat) => {
    exportSvgFigure(svgRef.current, `wavecraft_tdos_${curve.broadening}`, fmt, style, w, h);
  };

  const homoE = curve.homo_energy_ev ?? null;
  const lumoE = curve.lumo_energy_ev ?? null;
  const gapEv = homoE !== null && lumoE !== null ? lumoE - homoE : null;

  const visiblePoints = useMemo(() => {
    if (energyWindow === 'full') return curve.points;
    let lo = -20;
    let hi = 10;
    if (energyWindow === 'frontier' && homoE !== null && lumoE !== null) {
      lo = Math.floor(homoE - 8);
      hi = Math.ceil(lumoE + 8);
    }
    const filtered = curve.points.filter((p) => p.energy_ev >= lo && p.energy_ev <= hi);
    return filtered.length >= 10 ? filtered : curve.points;
  }, [curve.points, energyWindow, homoE, lumoE]);

  const w = isMaximized ? 1160 : 740;
  const h = isMaximized ? 580 : 370;
  const padL = 68;
  const padR = 26;
  const padT = 36;
  const padB = 52;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const minE = visiblePoints[0].energy_ev;
  const maxE = visiblePoints[visiblePoints.length - 1].energy_ev;
  const maxD = Math.max(0.1, ...visiblePoints.map((p) => p.tdos)) * 1.12;

  const xOf = (e: number) => padL + ((e - minE) / Math.max(1e-6, maxE - minE)) * plotW;
  const yOf = (d: number) => padT + (1 - Math.max(0, d) / maxD) * plotH;

  const pathD = visiblePoints
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(p.energy_ev).toFixed(1)},${yOf(p.tdos).toFixed(1)}`)
    .join(' ');

  const areaD = `${pathD} L${xOf(maxE).toFixed(1)},${padT + plotH} L${xOf(minE).toFixed(1)},${padT + plotH} Z`;
  const occPts = homoE !== null ? visiblePoints.filter((p) => p.energy_ev <= homoE) : [];
  const occAreaD =
    occPts.length >= 2
      ? occPts
          .map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(p.energy_ev).toFixed(1)},${yOf(p.tdos).toFixed(1)}`)
          .join(' ') +
        ` L${xOf(occPts[occPts.length - 1].energy_ev).toFixed(1)},${padT + plotH} L${xOf(occPts[0].energy_ev).toFixed(1)},${padT + plotH} Z`
      : '';
  const xTicks = [0, 0.2, 0.4, 0.6, 0.8, 1].map((f) => minE + (maxE - minE) * f);
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => maxD * f);
  const showHomo = homoE !== null && homoE >= minE && homoE <= maxE;
  const showLumo = lumoE !== null && lumoE >= minE && lumoE <= maxE;

  const content = (
    <div
      className={`glass-panel rounded-2xl p-4 transition-all duration-300 ${
        isMaximized
          ? 'fixed inset-0 z-[9999] bg-[#06090f] p-6 flex flex-col justify-between overflow-auto'
          : 'space-y-2.5'
      }`}
    >
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-bold text-slate-200">
            态密度谱图 TDOS ({curve.broadening})
          </span>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-800/80 text-sky-300">
            FWHM = {curve.fwhm_ev.toFixed(2)} eV
          </span>
          {homoE !== null && (
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              HOMO: {homoE.toFixed(2)} eV
            </span>
          )}
          {lumoE !== null && (
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30">
              LUMO: {lumoE.toFixed(2)} eV
            </span>
          )}
          {gapEv !== null && (
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
              Eg = {gapEv.toFixed(2)} eV
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <select
            value={energyWindow}
            onChange={(e) => setEnergyWindow(e.target.value as 'frontier' | 'valence' | 'full')}
            className="text-[11px] bg-slate-900 border border-slate-700 rounded-md px-2 py-0.5 text-slate-200"
            title="切换能量窗口：前线窗口聚焦 HOMO/LUMO 带隙附近，最易读懂"
          >
            <option value="frontier">前线窗口 (HOMO-8 ~ LUMO+8 eV)</option>
            <option value="valence">价带/导带 (-20 ~ +10 eV)</option>
            <option value="full">完整能量范围</option>
          </select>

          <ChartStyleToolbar
            style={style}
            onChange={updateStyle}
            onApplyAll={applyToAll}
            onExport={handleExport}
          />

          <Tooltip
            content={isMaximized ? '退出全屏模式 (Esc)' : '全屏沉浸高分辨率查看态密度谱图'}
            title="视口模式"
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

      {/* Physical explanation legend so users immediately understand the two vertical dashed lines */}
      <div className="px-3 py-1.5 rounded-lg bg-slate-900/75 border border-slate-800 text-[11px] text-slate-300 flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-3.5 h-0.5 border-t-2 border-dashed border-emerald-400" />
          <span><b className="text-emerald-300">左虚线 HOMO</b>：最高占据轨道（左侧阴影为电子占据态）</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-3.5 h-0.5 border-t-2 border-dashed border-rose-400" />
          <span><b className="text-rose-300">右虚线 LUMO</b>：最低未占轨道（右侧为空轨道虚态，中间空白为带隙 Eg）</span>
        </span>
      </div>

      <div className="relative w-full flex items-center justify-center overflow-hidden">
        <svg
          id="wc-svg-tdos"
          ref={svgRef}
          viewBox={`0 0 ${w} ${h}`}
          style={chartContainerCss(style)}
          className={`${isMaximized ? 'max-h-[74vh] w-auto max-w-full' : 'w-full h-auto'} rounded-xl border border-slate-300/60`}
        >
          <SvgThemeScope style={style} scopeId="wc-svg-tdos" />
          <defs>
            <linearGradient id="tdosFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={style.primaryColor} stopOpacity="0.34" />
              <stop offset="100%" stopColor={style.primaryColor} stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {/* Optional subtle background grid */}
          {xTicks.slice(1, -1).map((ev, i) => (
            <line
              key={`xg-${i}`}
              data-grid="true"
              x1={xOf(ev)}
              y1={padT}
              x2={xOf(ev)}
              y2={padT + plotH}
              stroke={style.gridColor}
              strokeDasharray="3 3"
            />
          ))}
          {yTicks.slice(1, -1).map((yv, i) => (
            <line
              key={`yg-${i}`}
              data-grid="true"
              x1={padL}
              y1={yOf(yv)}
              x2={padL + plotW}
              y2={yOf(yv)}
              stroke={style.gridColor}
              strokeDasharray="3 3"
            />
          ))}

          {/* Shaded HOMO-LUMO Band Gap */}
          {showHomo && showLumo && lumoE! > homoE! && (
            <g>
              <rect
                x={xOf(homoE!)}
                y={padT}
                width={Math.max(2, xOf(lumoE!) - xOf(homoE!))}
                height={plotH}
                fill="rgba(245,158,11,0.12)"
              />
              {gapEv !== null && (
                <text
                  data-keep-fill="true"
                  x={(xOf(homoE!) + xOf(lumoE!)) / 2}
                  y={padT + 18}
                  textAnchor="middle"
                  fill="#d97706"
                  fontSize={11.5 * style.fontScale}
                >
                  Eg = {gapEv.toFixed(2)} eV
                </text>
              )}
            </g>
          )}

          {/* Occupied & Total TDOS fill + curve */}
          <path d={areaD} fill="url(#tdosFill)" />
          {occAreaD && <path d={occAreaD} fill={style.accentColor} fillOpacity="0.22" />}
          <path d={pathD} fill="none" stroke={style.primaryColor} strokeWidth="2.3" />

          {/* Crisp HOMO & LUMO Vertical Dashed Lines (NEVER overridden by grid CSS!) */}
          {showHomo && (
            <g>
              <line
                x1={xOf(homoE!)}
                y1={padT}
                x2={xOf(homoE!)}
                y2={padT + plotH}
                stroke={style.accentColor}
                strokeWidth="2.0"
                strokeDasharray="6 4"
              />
              <text
                data-keep-fill="true"
                x={xOf(homoE!) - 6}
                y={padT + 34}
                textAnchor="end"
                fill={style.accentColor}
                fontSize={11 * style.fontScale}
              >
                HOMO ({homoE!.toFixed(2)})
              </text>
            </g>
          )}
          {showLumo && (
            <g>
              <line
                x1={xOf(lumoE!)}
                y1={padT}
                x2={xOf(lumoE!)}
                y2={padT + plotH}
                stroke={style.secondaryColor}
                strokeWidth="2.0"
                strokeDasharray="6 4"
              />
              <text
                data-keep-fill="true"
                x={xOf(lumoE!) + 6}
                y={padT + 34}
                textAnchor="start"
                fill={style.secondaryColor}
                fontSize={11 * style.fontScale}
              >
                LUMO ({lumoE!.toFixed(2)})
              </text>
            </g>
          )}

          {/* Ticks (X + Y) */}
          {xTicks.map((ev, i) => {
            const x = xOf(ev);
            return (
              <g key={`xt-${i}`}>
                <line data-axis="true" x1={x} y1={padT + plotH} x2={x} y2={padT + plotH - 5} stroke={style.borderColor} strokeWidth="1.3" />
                <text x={x} y={padT + plotH + 18} textAnchor="middle" fontSize={11 * style.fontScale}>
                  {ev.toFixed(1)}
                </text>
              </g>
            );
          })}
          {yTicks.map((yv, i) => {
            const y = yOf(yv);
            return (
              <g key={`yt-${i}`}>
                <line data-axis="true" x1={padL} y1={y} x2={padL + 5} y2={y} stroke={style.borderColor} strokeWidth="1.3" />
                <text x={padL - 8} y={y + 4} textAnchor="end" fontSize={11 * style.fontScale}>
                  {yv.toFixed(1)}
                </text>
              </g>
            );
          })}

          {/* Axis Frame (4-sided Box OR Bottom-Left L-Axes) */}
          <SvgAxisFrame
            axisFrame={style.axisFrame}
            padL={padL}
            padT={padT}
            plotW={plotW}
            plotH={plotH}
            borderColor={style.borderColor}
          />

          <text x={padL + plotW / 2} y={h - 9} textAnchor="middle" fontSize={12.5 * style.fontScale}>
            Energy (eV)
          </text>
          <text
            x={18}
            y={padT + plotH / 2}
            textAnchor="middle"
            fontSize={12.5 * style.fontScale}
            transform={`rotate(-90 18 ${padT + plotH / 2})`}
          >
            TDOS (states/eV)
          </text>
        </svg>
      </div>
    </div>
  );

  return isMaximized ? createPortal(content, document.body) : content;
};

// 5. SpectrumChart: Publication-Grade UV-Vis (Dual-Y) / IR (Descending cm^-1) / Raman / ECD / VCD
