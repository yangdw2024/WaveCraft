import React from 'react';
import {
  BarChart3,
  ClipboardPaste,
  Download,
  FolderOpen,
  Loader2,
  Play,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  exportSvgElementAsPng,
  exportSvgElementAsSvg,
  fmtNum,
} from './espSuiteHelpers';
import { EspHistogramSvg } from './EspHistogramSvg';
import type { EspSuiteController } from './useEspSuiteController';

export const EspWorkflowAndChartCard: React.FC<{ ctrl: EspSuiteController }> = ({ ctrl }) => {
  const {
    inspection,
    inputMode,
    setInputMode,
    isoVal,
    setIsoVal,
    spacing,
    setSpacing,
    fragment,
    setFragment,
    nBins,
    setNBins,
    runRangeMin,
    setRunRangeMin,
    runRangeMax,
    setRunRangeMax,
    exportCubes,
    setExportCubes,
    dirInput,
    setDirInput,
    pasteLabel,
    setPasteLabel,
    pasteText,
    setPasteText,
    entries,
    setEntries,
    setActiveId,
    layout,
    setLayout,
    busy,
    error,
    setSettingsOpen,
    style,
    svgRef,
    hasWavefunction,
    activeEntry,
    handleRunMenu12,
    loadFolder,
    handlePickFolder,
    handleParsePasted,
    removeEntry,
    activeColorbarGradient,
    activeSourceLabel,
  } = ctrl;

  return (
    <>
      {/* Universal Workflow Input Card */}
      <div className="glass-panel rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-sky-400" />
            <div>
              <h3 className="text-sm font-bold text-slate-100">
                通用 ESP 定量分析与直方图工作流（Multiwfn Menu 12）
              </h3>
              <p className="text-[11px] text-slate-400">
                支持任意波函数文件一键跑完 Multiwfn <code className="font-mono">12→0→9</code>（自定义区间数与范围、自动保存 <code className="font-mono">sum.txt</code> / <code className="font-mono">surfarea.txt</code> / <code className="font-mono">vtx.pdb</code> / <code className="font-mono">draw_ESP.tcl</code>），也支持复用已有目录或直接粘贴终端文本。
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-[11px] font-mono text-sky-300">
            已载入 {entries.length} 个体系
          </span>
        </div>

        {/* 3 Universal Entry Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {(
            [
              ['run', Play, '一键计算 (Menu 12)'],
              ['folder', FolderOpen, '导入已有目录'],
              ['paste', ClipboardPaste, '粘贴终端文本'],
            ] as const
          ).map(([mode, Icon, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => setInputMode(mode)}
              className={`px-3 py-1.5 rounded-xl border flex items-center gap-1.5 cursor-pointer transition-colors duration-75 ${
                inputMode === mode
                  ? 'bg-sky-500/20 border-sky-400/50 text-sky-200 font-bold'
                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* Mode A: One-Click Multiwfn Menu 12 */}
        {inputMode === 'run' && (
          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
              <span>
                当前波函数：
                {inspection ? (
                  <strong className="text-slate-200 font-mono ml-1">{inspection.file_name}</strong>
                ) : (
                  <span className="text-amber-300 ml-1">请先在左侧「波函数中心」载入 .fchk / .wfn / .wfx</span>
                )}
              </span>
              <span className="font-mono text-[10px] text-slate-500">
                12 → 1 → 1 → iso → 3 → spacing → 0 → 2 / 5 / 6 / 9 (kcal/mol)
              </span>
            </div>

            <div className="flex flex-wrap items-end gap-2.5">
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">等值面 ρ (a.u.)</span>
                <input
                  type="number"
                  step={0.0005}
                  min={0.0001}
                  value={isoVal}
                  onChange={(e) => setIsoVal(Math.max(0.0001, Number(e.target.value) || 0.001))}
                  className="block w-24 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 font-mono text-slate-100"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">格点间距 (Bohr)</span>
                <select
                  value={spacing}
                  onChange={(e) => setSpacing(Number(e.target.value))}
                  className="block bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 font-mono text-slate-100"
                >
                  <option value={0.30}>0.30 (极速)</option>
                  <option value={0.25}>0.25 (标准推荐)</option>
                  <option value={0.20}>0.20 (精细)</option>
                  <option value={0.15}>0.15 (发表级/慢)</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">片段 (all 或 1-10)</span>
                <input
                  type="text"
                  value={fragment}
                  onChange={(e) => setFragment(e.target.value)}
                  className="block w-24 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 font-mono text-slate-100"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">区间数 N (12→9)</span>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min={2}
                    max={100}
                    value={nBins}
                    onChange={(e) => setNBins(Math.max(2, Math.min(100, Math.round(Number(e.target.value) || 10))))}
                    className="w-16 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 font-mono text-slate-100"
                  />
                  {[5, 10, 14, 20].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setNBins(preset)}
                      className={`px-2 py-1 rounded-lg border font-mono text-[10px] cursor-pointer ${
                        nBins === preset
                          ? 'bg-sky-500/25 border-sky-400/50 text-sky-200 font-bold'
                          : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </label>

              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">范围 (kcal/mol)</span>
                <div className="flex items-center gap-1 font-mono">
                  <input
                    type="number"
                    step={5}
                    value={runRangeMin}
                    onChange={(e) => setRunRangeMin(Number(e.target.value))}
                    className="w-16 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-slate-100"
                  />
                  <span className="text-slate-500">~</span>
                  <input
                    type="number"
                    step={5}
                    value={runRangeMax}
                    onChange={(e) => setRunRangeMax(Number(e.target.value))}
                    className="w-16 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-slate-100"
                  />
                </div>
              </label>

              <label className="flex items-center gap-1.5 cursor-pointer text-slate-300 pb-1">
                <input
                  type="checkbox"
                  checked={exportCubes}
                  onChange={(e) => setExportCubes(e.target.checked)}
                  className="accent-sky-400"
                />
                <span>导出 Cube</span>
              </label>

              <button
                type="button"
                disabled={busy || !hasWavefunction}
                onClick={handleRunMenu12}
                className="px-4 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 hover:from-sky-400 hover:to-cyan-400 text-slate-950 font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                <span>{busy ? '正在运行 Menu 12...' : '运行并加入对比'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Mode B: Import Existing Folder */}
        {inputMode === 'folder' && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePickFolder}
              disabled={busy}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 hover:from-sky-400 hover:to-cyan-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <FolderOpen className="w-4 h-4" />}
              <span>选择 ESP 输出目录</span>
            </button>

            <input
              type="text"
              value={dirInput}
              onChange={(e) => setDirInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') loadFolder(dirInput);
              }}
              placeholder="粘贴 ESP 目录路径（含 *_sum.txt / *_vtx.pdb）..."
              className="flex-1 min-w-[220px] bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-500"
            />

            <button
              type="button"
              onClick={() => loadFolder(dirInput)}
              disabled={busy || !dirInput.trim()}
              className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-100 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>加入对比</span>
            </button>
          </div>
        )}

        {/* Mode C: Paste Terminal Text */}
        {inputMode === 'paste' && (
          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={pasteLabel}
                onChange={(e) => setPasteLabel(e.target.value)}
                placeholder="体系名称（如 H2O / Donor-A）"
                className="w-48 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100"
              />
              <span className="text-[11px] text-slate-400">
                直接粘贴 Multiwfn <code className="font-mono">Summary of surface analysis</code> 或 <code className="font-mono">12→9</code> 区间表输出
              </span>
              <button
                type="button"
                disabled={busy || !pasteText.trim()}
                onClick={handleParsePasted}
                className="ml-auto px-3.5 py-1.5 rounded-lg bg-sky-500 text-slate-950 font-bold cursor-pointer disabled:opacity-50"
              >
                {busy ? '解析中...' : '解析并加入对比'}
              </button>
            </div>
            <textarea
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              rows={4}
              placeholder="粘贴包含 Vs,min / SASA / MPI 或 Begin End Center Area % 的 Multiwfn 输出..."
              className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 font-mono text-[11px] text-slate-100"
            />
          </div>
        )}

        {/* Loaded Chips */}
        {entries.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {entries.map((entry) => {
              const isAct = entry.id === activeEntry?.id;
              return (
                <div
                  key={entry.id}
                  onClick={() => setActiveId(entry.id)}
                  className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl border text-xs cursor-pointer transition-colors duration-75 ${
                    isAct
                      ? 'bg-sky-500/15 border-sky-400/60 text-slate-100'
                      : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  <input
                    type="color"
                    value={entry.color}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) =>
                      setEntries((prev) =>
                        prev.map((it) =>
                          it.id === entry.id ? { ...it, color: e.target.value } : it,
                        ),
                      )
                    }
                    className="w-4 h-4 rounded border-0 bg-transparent cursor-pointer"
                    title="自定义该体系颜色"
                  />
                  <input
                    type="text"
                    value={entry.displayName}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) =>
                      setEntries((prev) =>
                        prev.map((it) =>
                          it.id === entry.id ? { ...it, displayName: e.target.value } : it,
                        ),
                      )
                    }
                    className="w-24 bg-transparent border-b border-transparent focus:border-sky-400 outline-none font-semibold text-xs"
                    title="点击修改图例/标题名称"
                  />
                  {entry.dataset.vtx_count > 0 ? (
                    <span className="font-mono text-[10px] text-slate-400">
                      {(entry.dataset.vtx_count / 1000).toFixed(0)}k pts
                    </span>
                  ) : (
                    <span className="font-mono text-[10px] text-slate-400">
                      {entry.dataset.surfarea_bins.length} bins
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      removeEntry(entry.id);
                    }}
                    className="text-slate-500 hover:text-rose-400 cursor-pointer"
                    title="移除该体系"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {error}
        </div>
      )}

      {entries.length === 0 ? (
        <div className="glass-panel rounded-2xl p-10 text-center space-y-2 border border-dashed border-slate-800">
          <BarChart3 className="w-10 h-10 mx-auto text-sky-400/70" />
          <p className="text-sm font-semibold text-slate-200">
            一键运行 Multiwfn Menu 12，或导入已有目录 / 粘贴终端文本即可出图
          </p>
          <p className="text-xs text-slate-400 max-w-xl mx-auto">
            完全通用：支持任意闭/开壳层有机或无机分子、任意区间数（5 / 10 / 14 / 20...）、WaveCraft 全系科学调色板（BWR / Coolwarm / RdBu / Multiwfn 彩虹 / Viridis / Plasma / Inferno / 自定义单色与三段渐变）、多分子期刊配色对比及便携相对路径 VMD 脚本。
          </p>
        </div>
      ) : (
          <div className="glass-panel rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-sky-400" />
                <h4 className="text-xs font-bold text-slate-100">
                  ESP 面积分布直方图（论文级 · 右键图表可调调色板与参数）
                </h4>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                {entries.length > 1 && (
                  <div className="flex items-center rounded-xl overflow-hidden border border-slate-800 bg-slate-950 text-[11px]">
                    {(
                      [
                        ['single', '单图'],
                        ['grouped', '分组'],
                        ['overlay', '叠加'],
                        ['grid', '并列小图'],
                      ] as const
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setLayout(mode)}
                        className={`px-2.5 py-1 cursor-pointer transition-colors duration-75 ${
                          layout === mode
                            ? 'bg-sky-500/25 text-sky-200 font-bold'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-100 flex items-center gap-1.5 cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400" />
                  <span>绘图设置 / 调色板</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (!svgRef.current) return;
                    const name =
                      layout === 'single' && activeEntry
                        ? `${activeEntry.displayName}_esp_hist.png`
                        : `wavecraft_esp_compare_${entries.length}mol.png`;
                    exportSvgElementAsPng(svgRef.current, name, style.bg, 4);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>PNG (4×)</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (!svgRef.current) return;
                    const name =
                      layout === 'single' && activeEntry
                        ? `${activeEntry.displayName}_esp_hist.svg`
                        : `wavecraft_esp_compare_${entries.length}mol.svg`;
                    exportSvgElementAsSvg(svgRef.current, name);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>SVG</span>
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-800/80 p-3 overflow-x-auto bg-slate-950/60">
              <EspHistogramSvg ctrl={ctrl} />
              {style.barColorMode !== 'solid' && (layout === 'single' || layout === 'grid' || entries.length === 1) && (
                <div className="mt-2 flex items-center justify-center gap-2 text-[10px] font-mono text-slate-400">
                  <span>负电势 (富电子)</span>
                  <div
                    className="w-44 h-2.5 rounded-full border border-slate-700/60"
                    style={{ background: activeColorbarGradient }}
                  />
                  <span>正电势 (缺电子)</span>
                </div>
              )}
            </div>

            {activeEntry && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                <span>
                  当前聚焦：<strong className="text-slate-200">{activeEntry.displayName}</strong>
                  {' · '}
                  {activeSourceLabel}
                </span>
                <span>
                  MPI = {fmtNum(activeEntry.dataset.descriptors.mpi_kcal, 2)} kcal/mol ({fmtNum(activeEntry.dataset.descriptors.mpi_ev, 3)} eV) · 极性面积 = {fmtNum(activeEntry.dataset.descriptors.polar_area_pct, 2)}%
                </span>
              </div>
            )}
          </div>
      )}
    </>
  );
};
