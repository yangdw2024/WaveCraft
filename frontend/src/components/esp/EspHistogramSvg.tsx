import React from 'react';
import type { EspHistogramBin } from '../../types/quantum';
import {
  computeXTicks,
  computeYTicks,
  niceUpper,
  type LoadedEspEntry,
} from './espSuiteHelpers';
import type { EspSuiteController } from './useEspSuiteController';

export const EspHistogramSvg: React.FC<{ ctrl: EspSuiteController }> = ({ ctrl }) => {
  const {
    entries,
    activeEntry,
    layout,
    style,
    xMin,
    xMax,
    fgColor,
    gridColor,
    isDarkBg,
    bgFill,
    svgRef,
    setSettingsOpen,
    getBins,
    getBarFill,
  } = ctrl;

  const renderSinglePanel = (
    entry: LoadedEspEntry,
    ox: number,
    oy: number,
    panelW: number,
    panelH: number,
    showYLabel: boolean,
    sharedYMax?: number,
    keyPrefix = 'single',
  ) => {
    const bins = getBins(entry);
    const padL = showYLabel ? 78 : 54;
    const padR = 24;
    const padT = 48;
    const padB = 64;
    const plotW = Math.max(120, panelW - padL - padR);
    const plotH = Math.max(100, panelH - padT - padB);

    const effXMin = bins.length > 0 ? Math.min(...bins.map((b) => b.begin_kcal)) : xMin;
    const effXMax = bins.length > 0 ? Math.max(...bins.map((b) => b.end_kcal)) : xMax;
    const xSpan = Math.max(1, effXMax - effXMin);

    const peakBin = bins.reduce<EspHistogramBin | null>(
      (best, b) => (!best || b.pct > best.pct ? b : best),
      null,
    );
    const yMax = sharedYMax ?? (style.yMaxAuto ? niceUpper(peakBin?.pct ?? 20) : style.yMax);

    const xToPx = (val: number) => ox + padL + ((val - effXMin) / xSpan) * plotW;
    const yToPx = (pct: number) => oy + padT + plotH - (Math.min(pct, yMax) / yMax) * plotH;

    const xTicks = computeXTicks(effXMin, effXMax);
    const yTicks = computeYTicks(yMax);
    const axisY = oy + padT + plotH;
    const axisX = ox + padL;

    return (
      <g key={`${keyPrefix}_${entry.id}`}>
        <text
          x={axisX}
          y={oy + 30}
          fill={fgColor}
          fontFamily={style.fontFamily}
          fontSize={style.titleSize}
          fontWeight={700}
        >
          {entry.displayName}
        </text>

        {style.showGrid &&
          yTicks.map((t) => (
            <line
              key={`gy_${t}`}
              x1={axisX}
              x2={axisX + plotW}
              y1={yToPx(t)}
              y2={yToPx(t)}
              stroke={gridColor}
              strokeWidth={0.9}
              strokeDasharray="4 4"
            />
          ))}

        {style.showZeroLine && effXMin < 0 && effXMax > 0 && (
          <line
            x1={xToPx(0)}
            x2={xToPx(0)}
            y1={oy + padT}
            y2={axisY}
            stroke={isDarkBg ? '#94a3b8' : '#6b7280'}
            strokeWidth={1.1}
            strokeDasharray="5 4"
          />
        )}

        {bins.map((b, idx) => {
          const fullW = ((b.end_kcal - b.begin_kcal) / xSpan) * plotW;
          const barW = Math.max(1.5, fullW * style.barFillRatio);
          const bx = xToPx(b.center_kcal) - barW / 2;
          const by = yToPx(b.pct);
          const bh = Math.max(0, axisY - by);
          const fill = getBarFill(entry, b, effXMin, effXMax);
          const isPeak = peakBin && idx === bins.indexOf(peakBin) && b.pct > 0;
          return (
            <g key={`bar_${idx}`}>
              <rect x={bx} y={by} width={barW} height={bh} fill={fill}>
                <title>
                  {`${entry.displayName} [${b.begin_kcal.toFixed(1)}, ${b.end_kcal.toFixed(1)}] kcal/mol: ${b.pct.toFixed(2)}%${b.area_angstrom2 != null ? ` · ${b.area_angstrom2.toFixed(2)} Å²` : ''}${b.count > 0 ? ` (${b.count.toLocaleString()} pts)` : ''}`}
                </title>
              </rect>
              {style.showPeakLabel && isPeak && (
                <text
                  x={xToPx(b.center_kcal)}
                  y={Math.max(oy + padT + 14, by - 7)}
                  textAnchor="middle"
                  fill={fgColor}
                  fontFamily={style.fontFamily}
                  fontSize={Math.max(11, style.tickSize - 1)}
                  fontWeight={700}
                >
                  {`${b.pct.toFixed(1)}%`}
                </text>
              )}
            </g>
          );
        })}

        <line x1={axisX} x2={axisX} y1={oy + padT} y2={axisY} stroke={fgColor} strokeWidth={style.strokeWidth} />
        <line x1={axisX} x2={axisX + plotW} y1={axisY} y2={axisY} stroke={fgColor} strokeWidth={style.strokeWidth} />
        {style.showTopRightSpines && (
          <>
            <line x1={axisX} x2={axisX + plotW} y1={oy + padT} y2={oy + padT} stroke={fgColor} strokeWidth={style.strokeWidth} />
            <line x1={axisX + plotW} x2={axisX + plotW} y1={oy + padT} y2={axisY} stroke={fgColor} strokeWidth={style.strokeWidth} />
          </>
        )}

        {yTicks.map((t) => (
          <g key={`yt_${t}`}>
            <line x1={axisX - 6} x2={axisX} y1={yToPx(t)} y2={yToPx(t)} stroke={fgColor} strokeWidth={style.strokeWidth * 0.8} />
            <text
              x={axisX - 11}
              y={yToPx(t) + style.tickSize * 0.35}
              textAnchor="end"
              fill={fgColor}
              fontFamily={style.fontFamily}
              fontSize={style.tickSize}
            >
              {t}
            </text>
          </g>
        ))}

        {xTicks.map((t) => (
          <g key={`xt_${t}`}>
            <line x1={xToPx(t)} x2={xToPx(t)} y1={axisY} y2={axisY + 6} stroke={fgColor} strokeWidth={style.strokeWidth * 0.8} />
            <text
              x={xToPx(t)}
              y={axisY + style.tickSize + 10}
              textAnchor="middle"
              fill={fgColor}
              fontFamily={style.fontFamily}
              fontSize={style.tickSize}
            >
              {t < 0 ? `−${Math.abs(t)}` : t}
            </text>
          </g>
        ))}

        <text
          x={axisX + plotW / 2}
          y={oy + panelH - 14}
          textAnchor="middle"
          fill={fgColor}
          fontFamily={style.fontFamily}
          fontSize={style.labelSize}
        >
          ESP (kcal/mol)
        </text>
        {showYLabel && (
          <text
            x={ox + 22}
            y={oy + padT + plotH / 2}
            textAnchor="middle"
            fill={fgColor}
            fontFamily={style.fontFamily}
            fontSize={style.labelSize}
            transform={`rotate(-90 ${ox + 22} ${oy + padT + plotH / 2})`}
          >
            Area (%)
          </text>
        )}
      </g>
    );
  };

  const renderMultiCompareSvg = () => {
    const activeEntries = layout === 'single' && activeEntry ? [activeEntry] : entries;
    if (activeEntries.length === 0) return null;

    if (layout === 'single' || activeEntries.length === 1) {
      const W = 620;
      const H = 480;
      return (
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="w-full max-w-[660px] h-auto mx-auto block rounded-xl"
          style={{ background: bgFill === 'none' ? undefined : bgFill }}
          onContextMenu={(e) => {
            e.preventDefault();
            setSettingsOpen(true);
          }}
        >
          {bgFill !== 'none' && <rect x={0} y={0} width={W} height={H} fill={bgFill} />}
          {renderSinglePanel(activeEntries[0], 0, 0, W, H, true, undefined, 's')}
        </svg>
      );
    }

    if (layout === 'grid') {
      const cols = activeEntries.length <= 2 ? 2 : activeEntries.length <= 4 ? 2 : 3;
      const rows = Math.ceil(activeEntries.length / cols);
      const cellW = 540;
      const cellH = 420;
      const W = cols * cellW;
      const H = rows * cellH;
      const maxPeak = Math.max(
        1,
        ...activeEntries.flatMap((e) => getBins(e).map((b) => b.pct)),
      );
      const sharedYMax = style.yMaxAuto ? niceUpper(maxPeak) : style.yMax;
      return (
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-auto mx-auto block rounded-xl"
          style={{ background: bgFill === 'none' ? undefined : bgFill }}
          onContextMenu={(e) => {
            e.preventDefault();
            setSettingsOpen(true);
          }}
        >
          {bgFill !== 'none' && <rect x={0} y={0} width={W} height={H} fill={bgFill} />}
          {activeEntries.map((entry, idx) => {
            const c = idx % cols;
            const r = Math.floor(idx / cols);
            return renderSinglePanel(
              entry,
              c * cellW,
              r * cellH,
              cellW,
              cellH,
              c === 0,
              sharedYMax,
              'grid',
            );
          })}
        </svg>
      );
    }

    const W = 760;
    const H = 480;
    const padL = 78;
    const padR = 28;
    const padT = 56;
    const padB = 64;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const allBins = activeEntries.flatMap((e) => getBins(e));
    const effXMin = allBins.length > 0 ? Math.min(...allBins.map((b) => b.begin_kcal)) : xMin;
    const effXMax = allBins.length > 0 ? Math.max(...allBins.map((b) => b.end_kcal)) : xMax;
    const xSpan = Math.max(1, effXMax - effXMin);
    const maxPeak = Math.max(1, ...allBins.map((b) => b.pct));
    const yMax = style.yMaxAuto ? niceUpper(maxPeak) : style.yMax;

    const xToPx = (val: number) => padL + ((val - effXMin) / xSpan) * plotW;
    const yToPx = (pct: number) => padT + plotH - (Math.min(pct, yMax) / yMax) * plotH;
    const axisY = padT + plotH;
    const xTicks = computeXTicks(effXMin, effXMax);
    const yTicks = computeYTicks(yMax);
    const nMol = activeEntries.length;

    return (
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="w-full max-w-[820px] h-auto mx-auto block rounded-xl"
        style={{ background: bgFill === 'none' ? undefined : bgFill }}
        onContextMenu={(e) => {
          e.preventDefault();
          setSettingsOpen(true);
        }}
      >
        {bgFill !== 'none' && <rect x={0} y={0} width={W} height={H} fill={bgFill} />}

        <g transform={`translate(${padL}, 24)`}>
          {activeEntries.map((entry, idx) => (
            <g key={`leg_${entry.id}`} transform={`translate(${idx * 145}, 0)`}>
              <rect
                x={0}
                y={-10}
                width={14}
                height={11}
                rx={2}
                fill={entry.color}
                fillOpacity={layout === 'overlay' ? 0.65 : 1}
              />
              <text
                x={20}
                y={0}
                fill={fgColor}
                fontFamily={style.fontFamily}
                fontSize={13}
                fontWeight={700}
              >
                {entry.displayName}
              </text>
            </g>
          ))}
        </g>

        {style.showGrid &&
          yTicks.map((t) => (
            <line
              key={`mgy_${t}`}
              x1={padL}
              x2={padL + plotW}
              y1={yToPx(t)}
              y2={yToPx(t)}
              stroke={gridColor}
              strokeWidth={0.9}
              strokeDasharray="4 4"
            />
          ))}

        {style.showZeroLine && effXMin < 0 && effXMax > 0 && (
          <line
            x1={xToPx(0)}
            x2={xToPx(0)}
            y1={padT}
            y2={axisY}
            stroke={isDarkBg ? '#94a3b8' : '#6b7280'}
            strokeWidth={1.1}
            strokeDasharray="5 4"
          />
        )}

        {activeEntries.map((entry, mIdx) => {
          const bins = getBins(entry);
          const peakBin = bins.reduce<EspHistogramBin | null>(
            (best, b) => (!best || b.pct > best.pct ? b : best),
            null,
          );
          return (
            <g key={`mseries_${entry.id}`}>
              {bins.map((b, idx) => {
                const fullW = ((b.end_kcal - b.begin_kcal) / xSpan) * plotW;
                const innerW = fullW * style.barFillRatio;
                const barW =
                  layout === 'grouped'
                    ? Math.max(1.2, innerW / nMol)
                    : Math.max(1.5, innerW);
                const bx =
                  layout === 'grouped'
                    ? xToPx(b.center_kcal) - innerW / 2 + mIdx * barW
                    : xToPx(b.center_kcal) - barW / 2;
                const by = yToPx(b.pct);
                const bh = Math.max(0, axisY - by);
                const isPeak = peakBin && idx === bins.indexOf(peakBin) && b.pct > 0;
                return (
                  <g key={`mb_${mIdx}_${idx}`}>
                    <rect
                      x={bx}
                      y={by}
                      width={barW}
                      height={bh}
                      fill={entry.color}
                      fillOpacity={layout === 'overlay' ? 0.52 : 0.96}
                      stroke={layout === 'overlay' ? entry.color : 'none'}
                      strokeWidth={layout === 'overlay' ? 1.1 : 0}
                    >
                      <title>
                        {`${entry.displayName} [${b.begin_kcal.toFixed(1)}, ${b.end_kcal.toFixed(1)}] kcal/mol: ${b.pct.toFixed(2)}%`}
                      </title>
                    </rect>
                    {style.showPeakLabel && isPeak && (
                      <text
                        x={bx + barW / 2}
                        y={Math.max(
                          padT + 14,
                          by - 6 - (layout === 'overlay' ? mIdx * 12 : 0),
                        )}
                        textAnchor="middle"
                        fill={entry.color}
                        fontFamily={style.fontFamily}
                        fontSize={11}
                        fontWeight={700}
                      >
                        {`${b.pct.toFixed(1)}%`}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          );
        })}

        <line x1={padL} x2={padL} y1={padT} y2={axisY} stroke={fgColor} strokeWidth={style.strokeWidth} />
        <line x1={padL} x2={padL + plotW} y1={axisY} y2={axisY} stroke={fgColor} strokeWidth={style.strokeWidth} />
        {style.showTopRightSpines && (
          <>
            <line x1={padL} x2={padL + plotW} y1={padT} y2={padT} stroke={fgColor} strokeWidth={style.strokeWidth} />
            <line x1={padL + plotW} x2={padL + plotW} y1={padT} y2={axisY} stroke={fgColor} strokeWidth={style.strokeWidth} />
          </>
        )}

        {yTicks.map((t) => (
          <g key={`myt_${t}`}>
            <line x1={padL - 6} x2={padL} y1={yToPx(t)} y2={yToPx(t)} stroke={fgColor} strokeWidth={style.strokeWidth * 0.8} />
            <text
              x={padL - 11}
              y={yToPx(t) + style.tickSize * 0.35}
              textAnchor="end"
              fill={fgColor}
              fontFamily={style.fontFamily}
              fontSize={style.tickSize}
            >
              {t}
            </text>
          </g>
        ))}

        {xTicks.map((t) => (
          <g key={`mxt_${t}`}>
            <line x1={xToPx(t)} x2={xToPx(t)} y1={axisY} y2={axisY + 6} stroke={fgColor} strokeWidth={style.strokeWidth * 0.8} />
            <text
              x={xToPx(t)}
              y={axisY + style.tickSize + 10}
              textAnchor="middle"
              fill={fgColor}
              fontFamily={style.fontFamily}
              fontSize={style.tickSize}
            >
              {t < 0 ? `−${Math.abs(t)}` : t}
            </text>
          </g>
        ))}

        <text
          x={padL + plotW / 2}
          y={H - 14}
          textAnchor="middle"
          fill={fgColor}
          fontFamily={style.fontFamily}
          fontSize={style.labelSize}
        >
          ESP (kcal/mol)
        </text>
        <text
          x={22}
          y={padT + plotH / 2}
          textAnchor="middle"
          fill={fgColor}
          fontFamily={style.fontFamily}
          fontSize={style.labelSize}
          transform={`rotate(-90 22 ${padT + plotH / 2})`}
        >
          Area (%)
        </text>
      </svg>
    );
  };

  return renderMultiCompareSvg();
};
