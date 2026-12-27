import React from 'react';
import { Palette } from 'lucide-react';
import { FloatingPlotCard } from '../FloatingPlotCard';
import {
  ESP_BAR_PALETTES,
  JOURNAL_MULTI_PALETTES,
  SOLID_SWATCHES,
} from '../../utils/espColormaps';
import { DEFAULT_STYLE, type ExportBg } from './espSuiteHelpers';
import type { EspSuiteController } from './useEspSuiteController';

export const EspHistogramSettingsModal: React.FC<{ ctrl: EspSuiteController }> = ({ ctrl }) => {
  const {
    settingsOpen,
    setSettingsOpen,
    style,
    setStyle,
    binWidth,
    setBinWidth,
    xMin,
    setXMin,
    xMax,
    setXMax,
    activeEntry,
    entries,
    setEntries,
    applyJournalPalette,
    rebinBusy,
    handleRebinAll,
  } = ctrl;

  return (
      <FloatingPlotCard
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        title="ESP 直方图出版级绘图设置与调色板"
        subtitle="支持全系科学色板、自定义单色/三段渐变、期刊对比配色与实时重分箱"
        storageKey="esp_suite_hist"
        widthClass="w-[min(700px,94vw)]"
        onReset={() => {
          setStyle(DEFAULT_STYLE);
          setBinWidth(5);
          setXMin(-35);
          setXMax(35);
        }}
      >
        <div className="space-y-4 text-xs">
          {/* Palette Section */}
          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5">
            <div className="flex items-center gap-1.5 font-semibold text-sky-300">
              <Palette className="w-3.5 h-3.5" />
              <span>科学调色板（单图 / 并列小图）</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {ESP_BAR_PALETTES.map((pal) => (
                <button
                  key={pal.id}
                  type="button"
                  onClick={() => setStyle((s) => ({ ...s, barColorMode: pal.id }))}
                  className={`p-1.5 rounded-lg border text-left cursor-pointer transition-colors duration-75 ${
                    style.barColorMode === pal.id
                      ? 'bg-sky-500/20 border-sky-400/60 text-slate-100'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-600'
                  }`}
                >
                  <div
                    className="h-2.5 w-full rounded-sm mb-1"
                    style={{ background: pal.preview }}
                  />
                  <div className="text-[10px] font-medium truncate">{pal.label}</div>
                </button>
              ))}
            </div>

            {style.barColorMode === 'solid' && activeEntry && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-[11px] text-slate-400">当前体系单色：</span>
                {SOLID_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() =>
                      setEntries((prev) =>
                        prev.map((it) =>
                          it.id === activeEntry.id ? { ...it, color: hex } : it,
                        ),
                      )
                    }
                    className={`w-5 h-5 rounded-md border cursor-pointer ${
                      activeEntry.color.toLowerCase() === hex.toLowerCase()
                        ? 'border-white scale-110'
                        : 'border-slate-700'
                    }`}
                    style={{ backgroundColor: hex }}
                    title={hex}
                  />
                ))}
                <input
                  type="color"
                  value={activeEntry.color}
                  onChange={(e) =>
                    setEntries((prev) =>
                      prev.map((it) =>
                        it.id === activeEntry.id ? { ...it, color: e.target.value } : it,
                      ),
                    )
                  }
                  className="w-7 h-6 rounded border-0 bg-transparent cursor-pointer"
                  title="任意自定义颜色"
                />
              </div>
            )}

            {style.barColorMode === 'custom-gradient' && (
              <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px]">
                {(['低 (负电势)', '中 (零点)', '高 (正电势)'] as const).map((lbl, idx) => (
                  <label key={lbl} className="flex items-center gap-1.5 text-slate-300">
                    <span>{lbl}</span>
                    <input
                      type="color"
                      value={style.customStops[idx]}
                      onChange={(e) =>
                        setStyle((s) => {
                          const next: [string, string, string] = [...s.customStops];
                          next[idx] = e.target.value;
                          return { ...s, customStops: next };
                        })
                      }
                      className="w-7 h-6 rounded border-0 bg-transparent cursor-pointer"
                    />
                  </label>
                ))}
              </div>
            )}

            {entries.length > 1 && (
              <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-400 mr-1">多分子期刊配色：</span>
                {Object.entries(JOURNAL_MULTI_PALETTES).map(([key, def]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => applyJournalPalette(key)}
                    className={`px-2 py-1 rounded-lg border text-[10px] flex items-center gap-1 cursor-pointer ${
                      style.multiPaletteKey === key
                        ? 'bg-sky-500/20 border-sky-400/50 text-sky-200 font-bold'
                        : 'bg-slate-900 border-slate-800 text-slate-300'
                    }`}
                  >
                    <span className="inline-flex gap-0.5">
                      {def.colors.slice(0, 4).map((c) => (
                        <span
                          key={c}
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </span>
                    <span>{def.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Data Source & Rebinning */}
          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-sky-300">数据来源与分箱参数</span>
              <div className="flex rounded-lg overflow-hidden border border-slate-800 bg-slate-900 text-[10px]">
                {(
                  [
                    ['auto', '智能'],
                    ['surfarea', 'Multiwfn 12→9 原生表'],
                    ['vtx', 'vtx.pdb 流式分箱'],
                  ] as const
                ).map(([src, lbl]) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setStyle((s) => ({ ...s, dataSource: src }))}
                    className={`px-2 py-1 cursor-pointer ${
                      style.dataSource === src
                        ? 'bg-sky-500/25 text-sky-200 font-bold'
                        : 'text-slate-400'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <label className="space-y-1">
                <span className="text-slate-400">vtx 柱宽 (kcal/mol)</span>
                <input
                  type="number"
                  step={0.5}
                  min={0.5}
                  max={25}
                  value={binWidth}
                  onChange={(e) => setBinWidth(Math.max(0.5, Number(e.target.value) || 5))}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 font-mono text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">X 下限</span>
                <input
                  type="number"
                  step={5}
                  value={xMin}
                  onChange={(e) => setXMin(Number(e.target.value))}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 font-mono text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">X 上限</span>
                <input
                  type="number"
                  step={5}
                  value={xMax}
                  onChange={(e) => setXMax(Number(e.target.value))}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 font-mono text-slate-100"
                />
              </label>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                disabled={rebinBusy || entries.length === 0}
                onClick={handleRebinAll}
                className="px-3 py-1 rounded-lg bg-sky-500 text-slate-950 font-bold cursor-pointer disabled:opacity-50"
              >
                {rebinBusy ? '重分箱中...' : '对 vtx.pdb 应用重分箱'}
              </button>
            </div>
          </div>

          {/* Typography & Layout */}
          <div className="grid grid-cols-3 gap-3">
            <label className="space-y-1">
              <span className="text-slate-400">图表字体</span>
              <select
                value={style.fontFamily}
                onChange={(e) => setStyle((s) => ({ ...s, fontFamily: e.target.value }))}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-slate-100"
              >
                <option value="Arial, Helvetica, sans-serif">Arial</option>
                <option value="'Times New Roman', serif">Times New Roman</option>
                <option value="Helvetica, Arial, sans-serif">Helvetica</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">导出背景</span>
              <select
                value={style.bg}
                onChange={(e) =>
                  setStyle((s) => ({ ...s, bg: e.target.value as ExportBg }))
                }
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-slate-100"
              >
                <option value="white">纯白（论文印刷）</option>
                <option value="transparent">透明（PPT/AI）</option>
                <option value="dark">深色（屏幕展示）</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">柱宽占比 ({Math.round(style.barFillRatio * 100)}%)</span>
              <input
                type="range"
                min={0.55}
                max={0.98}
                step={0.02}
                value={style.barFillRatio}
                onChange={(e) =>
                  setStyle((s) => ({ ...s, barFillRatio: parseFloat(e.target.value) }))
                }
                className="w-full accent-sky-400 mt-1.5"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-slate-300">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={style.showPeakLabel}
                onChange={(e) =>
                  setStyle((s) => ({ ...s, showPeakLabel: e.target.checked }))
                }
                className="accent-sky-400"
              />
              <span>峰值标注</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={style.showZeroLine}
                onChange={(e) =>
                  setStyle((s) => ({ ...s, showZeroLine: e.target.checked }))
                }
                className="accent-sky-400"
              />
              <span>零线</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={style.showGrid}
                onChange={(e) =>
                  setStyle((s) => ({ ...s, showGrid: e.target.checked }))
                }
                className="accent-sky-400"
              />
              <span>虚线网格</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={style.showTopRightSpines}
                onChange={(e) =>
                  setStyle((s) => ({ ...s, showTopRightSpines: e.target.checked }))
                }
                className="accent-sky-400"
              />
              <span>闭合边框</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={style.yMaxAuto}
                onChange={(e) =>
                  setStyle((s) => ({ ...s, yMaxAuto: e.target.checked }))
                }
                className="accent-sky-400"
              />
              <span>Y 上限自动</span>
            </label>
            {!style.yMaxAuto && (
              <input
                type="number"
                min={5}
                max={100}
                step={5}
                value={style.yMax}
                onChange={(e) =>
                  setStyle((s) => ({ ...s, yMax: Math.max(5, Number(e.target.value) || 30) }))
                }
                className="w-16 bg-slate-950 border border-slate-800 rounded-lg px-2 py-0.5 font-mono text-slate-100"
              />
            )}
          </div>
        </div>
      </FloatingPlotCard>
  );
};
