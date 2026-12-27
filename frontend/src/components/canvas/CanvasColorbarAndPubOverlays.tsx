import React from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Camera,
  Check,
  Compass,
  Copy,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  GripHorizontal,
  Hash,
  Layers,
  Maximize2,
  Minimize2,
  MousePointer2,
  Move,
  Palette,
  PenTool,
  Redo2,
  RotateCw,
  Ruler,
  Scan,
  Tag,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  auToEv,
  auToKcal,
  formatSigned,
} from '../../utils/publicationExport';
import { ColorPickerDialog, ColorSwatchButton } from '../ColorPickerDialog';
import { Tooltip } from '../Tooltip';
import { DEFAULT_PLANARITY_VISUAL, type RenderStyle } from './canvasHelpers';
import { InteractiveHtmlButton } from './InteractiveHtmlButton';
import type { Molecule3DController } from './useMolecule3DController';

export const CanvasColorbarAndPubOverlays: React.FC<{ ctrl: Molecule3DController }> = ({ ctrl }) => {
  const {
    atoms,
    charges,
    isosurface,
    scalarOverlay,
    atomDeviations,
    planarityStyle,
    isoOpacity,
    isoPosColor,
    isoNegColor,
    espPalette,
    customColorScale,
    onColorScaleChange,
    title,
    cameraRef,
    controlsRef,
    centerOffsetRef,
    vibAtomsRef,
    bondItemsRef,
    canvasBg,
    bgrEditOpen,
    setBgrEditOpen,
    bgrDraft,
    setBgrDraft,
    style,
    colorByCharge,
    showIso,
    isoWireframe,
    pubPanelOpen,
    setPubPanelOpen,
    pubBgMode,
    setPubBgMode,
    pubScale,
    setPubScale,
    pubIncludeColorbar,
    setPubIncludeColorbar,
    espSecondaryUnit,
    setEspSecondaryUnit,
    exportSnapshot,
    exportStandaloneColorbar,
  } = ctrl;

  return (
    <>
        {/* Floating Scientific BGR Colorbar (for mapped NCI / IGMH — defaults to VMD IGM_inter.vmd [-0.05, +0.05] BGR) */}
        {isosurface?.color_scale === 'bgr' && !pubPanelOpen && (() => {
          const activeMin = customColorScale?.min ?? isosurface.color_range?.[0] ?? -0.05;
          const activeMax = customColorScale?.max ?? isosurface.color_range?.[1] ?? 0.05;
          const activeLow = customColorScale?.low ?? '#0000ff';
          const activeMid = customColorScale?.mid ?? '#00ff00';
          const activeHigh = customColorScale?.high ?? '#ff0000';
          const midVal = (activeMin + activeMax) * 0.5;
          const isVmdPreset =
            Math.abs(activeMin + 0.05) < 1e-6 &&
            Math.abs(activeMax - 0.05) < 1e-6 &&
            activeLow.toLowerCase() === '#0000ff' &&
            activeMid.toLowerCase() === '#00ff00' &&
            activeHigh.toLowerCase() === '#ff0000';
          const isClassicPreset =
            Math.abs(activeMin + 0.04) < 1e-6 &&
            Math.abs(activeMax - 0.02) < 1e-6 &&
            activeLow.toLowerCase() === '#0d40f2' &&
            activeMid.toLowerCase() === '#0dd926' &&
            activeHigh.toLowerCase() === '#f21f1f';
          const presetActiveCls =
            'px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/60 text-sky-100 font-semibold cursor-pointer';
          const presetIdleCls =
            'px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-300 hover:text-white cursor-pointer';
          return (
            <div className="absolute top-3 right-3 z-20 pointer-events-auto bg-[#0a101e]/96 border border-slate-700/85 rounded-xl p-2.5 shadow-xl flex flex-col gap-1.5 w-56">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-100">
                <span>sign(λ₂)ρ 映射色阶</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-cyan-300 text-[10px]">a.u.</span>
                  {onColorScaleChange && (
                    <button
                      type="button"
                      onClick={() => setBgrEditOpen((v) => !v)}
                      title="自定义色阶范围与停靠颜色 (支持专业调色板)"
                      className={`p-0.5 rounded border text-[10px] flex items-center gap-0.5 cursor-pointer transition ${
                        bgrEditOpen
                          ? 'bg-sky-500/25 border-sky-400/50 text-sky-200'
                          : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
                      }`}
                    >
                      <Palette className="w-3 h-3" />
                      <span>调色</span>
                    </button>
                  )}
                </div>
              </div>
              <div
                className="h-3 rounded-full w-full border border-slate-700/60 shadow-inner"
                style={{
                  background: `linear-gradient(to right, ${activeLow} 0%, ${activeMid} 50%, ${activeHigh} 100%)`,
                }}
              />
              <div className="flex justify-between text-[10px] font-mono text-slate-300">
                <span style={{ color: activeLow === '#0000ff' ? '#60a5fa' : activeLow }}>
                  &le; {activeMin.toFixed(2)}
                </span>
                <span style={{ color: activeMid === '#00ff00' ? '#4ade80' : activeMid }}>
                  {midVal.toFixed(2)}
                </span>
                <span style={{ color: activeHigh === '#ff0000' ? '#f87171' : activeHigh }}>
                  &ge; {activeMax >= 0 ? `+${activeMax.toFixed(2)}` : activeMax.toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between text-[10px] text-slate-300 leading-tight pt-0.5 border-t border-slate-800">
                <span className="text-blue-300">强吸引</span>
                <span className="text-emerald-300">范德华/π-π</span>
                <span className="text-rose-300">位阻排斥</span>
              </div>

              {bgrEditOpen && onColorScaleChange && (
                <div className="mt-1 pt-2 border-t border-slate-800 space-y-2 text-[10px]">
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        const cfg = { min: -0.05, max: 0.05, low: '#0000ff', mid: '#00ff00', high: '#ff0000' };
                        setBgrDraft(cfg);
                        onColorScaleChange(cfg);
                      }}
                      className={`${isVmdPreset ? presetActiveCls : presetIdleCls} transition`}
                    >
                      VMD默认 (-0.05~+0.05)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const cfg = { min: -0.04, max: 0.02, low: '#0d40f2', mid: '#0dd926', high: '#f21f1f' };
                        setBgrDraft(cfg);
                        onColorScaleChange(cfg);
                      }}
                      className={`${isClassicPreset ? presetActiveCls : presetIdleCls} transition`}
                    >
                      经典 (-0.04~+0.02)
                    </button>
                    {!isVmdPreset && !isClassicPreset && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/40 text-amber-200">
                        自定义
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <label className="flex flex-col gap-0.5 text-slate-400">
                      <span>下限 (a.u.)</span>
                      <input
                        type="number"
                        step="0.005"
                        value={bgrDraft.min}
                        onChange={(e) => setBgrDraft((d) => ({ ...d, min: Number(e.target.value) }))}
                        className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono text-slate-100"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5 text-slate-400">
                      <span>上限 (a.u.)</span>
                      <input
                        type="number"
                        step="0.005"
                        value={bgrDraft.max}
                        onChange={(e) => setBgrDraft((d) => ({ ...d, max: Number(e.target.value) }))}
                        className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono text-slate-100"
                      />
                    </label>
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <ColorSwatchButton
                      value={bgrDraft.low}
                      onChange={(low) => setBgrDraft((d) => ({ ...d, low }))}
                      title="选择色阶下限颜色 (吸引)"
                      label="低"
                      className="flex-1 justify-center py-0.5 px-1"
                    />
                    <ColorSwatchButton
                      value={bgrDraft.mid}
                      onChange={(mid) => setBgrDraft((d) => ({ ...d, mid }))}
                      title="选择色阶中值颜色 (范德华)"
                      label="中"
                      className="flex-1 justify-center py-0.5 px-1"
                    />
                    <ColorSwatchButton
                      value={bgrDraft.high}
                      onChange={(high) => setBgrDraft((d) => ({ ...d, high }))}
                      title="选择色阶上限颜色 (排斥)"
                      label="高"
                      className="flex-1 justify-center py-0.5 px-1"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (bgrDraft.max > bgrDraft.min) {
                        onColorScaleChange(bgrDraft);
                      }
                    }}
                    className="w-full py-1 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold cursor-pointer transition"
                  >
                    应用自定义色阶
                  </button>
                </div>
              )}
            </div>
          );
        })()}

        {/* Publication-Grade High-DPI Export Popover */}
        {pubPanelOpen && (
          <div className="absolute top-3 right-3 z-30 pointer-events-auto w-72 max-w-[calc(100%-1.5rem)] max-h-[calc(100%-1.5rem)] overflow-y-auto bg-[#0a101e] border border-emerald-500/50 rounded-2xl p-3.5 shadow-2xl space-y-2.5 text-xs">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <span className="font-bold text-emerald-300">出版级高 DPI 论文出图</span>
              <button
                onClick={() => setPubPanelOpen(false)}
                className="text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="space-y-1">
              <div className="text-[10px] text-slate-400">画布背景</div>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    ['transparent', '透明背景'],
                    ['white', '纯白底'],
                    ['dark', '暗黑底'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    onClick={() => setPubBgMode(mode)}
                    className={`px-2 py-1 rounded-lg text-[11px] border cursor-pointer transition ${
                      pubBgMode === mode
                        ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200 font-semibold'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] text-slate-400">超采样分辨率</span>
              <div className="flex gap-1">
                {[2, 3, 4].map((s) => (
                  <button
                    key={s}
                    onClick={() => setPubScale(s)}
                    className={`px-2 py-0.5 rounded-md font-mono text-[10px] border cursor-pointer ${
                      pubScale === s
                        ? 'bg-sky-500/20 border-sky-400/50 text-sky-200 font-bold'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`}
                  >
                    {s}× {s === 3 ? '(300 DPI)' : ''}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pubIncludeColorbar}
                  onChange={(e) => setPubIncludeColorbar(e.target.checked)}
                  className="accent-emerald-400"
                />
                <span>叠加双单位色标</span>
              </label>
              <div className="flex items-center gap-1 text-[10px] font-mono">
                <span className="text-slate-500">kcal +</span>
                {(['a.u.', 'eV'] as const).map((u) => (
                  <button
                    key={u}
                    onClick={() => setEspSecondaryUnit(u)}
                    className={`px-1.5 py-0.5 rounded border cursor-pointer ${
                      espSecondaryUnit === u
                        ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-1 gap-1.5 pt-1">
              <button
                onClick={() => {
                  exportSnapshot(pubBgMode, pubScale, pubIncludeColorbar, pubScale >= 4 ? 'png-600' : 'png-300');
                  setPubPanelOpen(false);
                }}
                className="w-full py-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 text-slate-950 font-bold text-xs cursor-pointer"
              >
                导出出版级 PNG ({pubScale}×)
              </button>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  onClick={() => {
                    exportSnapshot(pubBgMode, Math.max(3, pubScale), pubIncludeColorbar, 'tiff-600');
                    setPubPanelOpen(false);
                  }}
                  className="py-1 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-amber-200 text-[11px] font-semibold cursor-pointer"
                >
                  TIFF (600 DPI)
                </button>
                <button
                  onClick={() => {
                    exportSnapshot(pubBgMode, Math.max(3, pubScale), pubIncludeColorbar, 'pdf');
                    setPubPanelOpen(false);
                  }}
                  className="py-1 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-sky-200 text-[11px] font-semibold cursor-pointer"
                >
                  PDF (ACS 6.5in)
                </button>
              </div>
              {cameraRef.current && controlsRef.current && (
                <InteractiveHtmlButton
                  title={title} atoms={atoms} atomInstances={vibAtomsRef} bondInstances={bondItemsRef}
                  camera={cameraRef.current} target={controlsRef.current.target} center={centerOffsetRef.current}
                  background={canvasBg} iso={isosurface} positive={isoPosColor} negative={isoNegColor}
                  opacity={isoOpacity} visible={showIso} wireframe={isoWireframe} palette={customColorScale}
                  onDone={() => setPubPanelOpen(false)}
                />
              )}
              <button
                onClick={exportStandaloneColorbar}
                className="w-full py-1 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 text-[11px] cursor-pointer"
              >
                单独导出统一双单位 BWR 色标 PNG
              </button>
            </div>
          </div>
        )}

        {/* Floating Scientific Dual-Unit BWR Colorbar (for ESP) */}
        {isosurface?.color_scale === 'bwr' && !pubPanelOpen && (() => {
          const [minAu, maxAu] = isosurface.color_range ?? [-0.042, 0.028];
          const midAu = 0.5 * (minAu + maxAu);
          const secVal = (v: number) =>
            espSecondaryUnit === 'eV' ? formatSigned(auToEv(v), 2) : formatSigned(v, 3);
          return (
            <div className="absolute bottom-12 sm:bottom-auto sm:top-3 right-3 pointer-events-auto bg-[#0a101e]/96 border border-slate-700/85 rounded-xl p-2.5 shadow-xl flex flex-col gap-1.5 w-60">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-100">
                <span>ESP 静电势双单位 {espPalette?.mode === 'custom' ? '自定义' : espPalette ? 'BGR' : 'BWR'}</span>
                <button
                  onClick={() =>
                    setEspSecondaryUnit((u) => (u === 'a.u.' ? 'eV' : 'a.u.'))
                  }
                  className="font-mono text-cyan-300 text-[10px] px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 hover:border-cyan-400 cursor-pointer"
                  title="点击切换副单位: a.u. / eV"
                >
                  kcal/mol · {espSecondaryUnit}
                </button>
              </div>
              {/* Primary ticks: kcal/mol */}
              <div className="flex justify-between text-[10px] font-mono text-slate-100">
                <span className="text-blue-300">{formatSigned(auToKcal(minAu), 1)}</span>
                <span className="text-slate-100">{formatSigned(auToKcal(midAu), 1)}</span>
                <span className="text-rose-300">{formatSigned(auToKcal(maxAu), 1)}</span>
              </div>
              <div
                className="h-3 rounded-full w-full border border-slate-700/60 shadow-inner"
                style={{
                  background:
                    espPalette ? `linear-gradient(to right, ${espPalette.stops.join(',')})`
                      : 'linear-gradient(to right, #1a1aff 0%, #ffffff 50%, #ff1a1a 100%)',
                }}
              />
              {/* Secondary ticks: a.u. or eV */}
              <div className="flex justify-between text-[10px] font-mono text-slate-300">
                <span className="text-blue-300">{secVal(minAu)}</span>
                <span className="text-slate-200">{secVal(midAu)}</span>
                <span className="text-rose-300">{secVal(maxAu)}</span>
              </div>
              <div className="flex justify-between items-center text-[10px] text-slate-300 pt-0.5 border-t border-slate-800">
                <span className="text-blue-300">富电子 (−)</span>
                <button
                  onClick={exportStandaloneColorbar}
                  className="text-emerald-300 hover:underline cursor-pointer"
                >
                  导出色标
                </button>
                <span className="text-rose-300">缺电子 (+)</span>
              </div>
            </div>
          );
        })()}

        {/* Floating BWR Planarity Deviation Colorbar (VMD MPP.vmd style) */}
        {atomDeviations && atomDeviations.length > 0 && isosurface?.color_scale !== 'bwr' && !pubPanelOpen && (() => {
          const effP = planarityStyle || DEFAULT_PLANARITY_VISUAL;
          const autoMax = Math.max(0.5, ...atomDeviations.map((d) => Math.abs(d.deviation_angstrom)));
          const lim = effP.autoLimit ? autoMax : Math.max(0.05, effP.limitAngstrom);
          return (
            <div className="absolute top-3 right-3 pointer-events-auto bg-[#0a101e]/94 border border-slate-700/85 rounded-xl p-2.5 shadow-xl flex flex-col gap-1.5 w-52">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-100">
                <span>MPP 平面偏离 d_s</span>
                <span className="font-mono text-cyan-300 text-[10px]">Å (BWR)</span>
              </div>
              <div className="flex justify-between text-[10px] font-mono">
                <span className="text-blue-300">-{lim.toFixed(2)}</span>
                <span className="text-slate-100">0.00</span>
                <span className="text-rose-300">+{lim.toFixed(2)}</span>
              </div>
              <div
                className="h-2.5 rounded-full w-full border border-slate-700/60"
                style={{
                  background: 'linear-gradient(to right, #1f1fff 0%, #ffffff 50%, #ff1f1f 100%)',
                }}
              />
              {effP.overflowBlack && (
                <div className="text-[10px] text-slate-400 text-center">
                  |d_s| &gt; {lim.toFixed(2)} Å 以深色溢出显示
                </div>
              )}
            </div>
          );
        })()}

        {/* CDFT / Atom Scalar Overlay Colorbar */}
        {scalarOverlay && scalarOverlay.values.length > 0 && !(atomDeviations && atomDeviations.length > 0) && !pubPanelOpen && (
          <div className="absolute top-3 right-3 pointer-events-none bg-[#0a101e]/94 border border-slate-700/85 rounded-xl p-2.5 shadow-xl flex flex-col gap-1.5 w-56">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-100">
              <span>{scalarOverlay.title}</span>
              <span className="font-mono text-violet-300 text-[10px]">{scalarOverlay.unit}</span>
            </div>
            <div className="flex justify-between text-[10px] font-mono">
              <span className={scalarOverlay.mode === 'diverging' ? 'text-rose-300' : 'text-slate-300'}>
                {scalarOverlay.mode === 'diverging'
                  ? `-${Math.max(Math.abs(scalarOverlay.min), Math.abs(scalarOverlay.max)).toFixed(3)}`
                  : scalarOverlay.min.toFixed(3)}
              </span>
              {scalarOverlay.mode === 'diverging' && <span className="text-slate-100">0.000</span>}
              <span
                className={
                  scalarOverlay.mode === 'f_plus'
                    ? 'text-emerald-300'
                    : scalarOverlay.mode === 'f_minus'
                      ? 'text-rose-300'
                      : scalarOverlay.mode === 'f_zero'
                        ? 'text-violet-300'
                        : 'text-sky-300'
                }
              >
                {scalarOverlay.mode === 'diverging'
                  ? `+${Math.max(Math.abs(scalarOverlay.min), Math.abs(scalarOverlay.max)).toFixed(3)}`
                  : scalarOverlay.max.toFixed(3)}
              </span>
            </div>
            <div
              className="h-2.5 rounded-full w-full border border-slate-700/60"
              style={{
                background:
                  scalarOverlay.mode === 'diverging'
                    ? 'linear-gradient(to right, #f22938 0%, #f2f2f5 50%, #2470f5 100%)'
                    : scalarOverlay.mode === 'f_plus'
                      ? 'linear-gradient(to right, #f0f5f2 0%, #10b981 100%)'
                      : scalarOverlay.mode === 'f_minus'
                        ? 'linear-gradient(to right, #f5f0f0 0%, #e11d48 100%)'
                        : 'linear-gradient(to right, #f2f0f7 0%, #7c3aed 100%)',
              }}
            />
            {(scalarOverlay.negLabel || scalarOverlay.posLabel) && (
              <div className="flex justify-between text-[10px] text-slate-300">
                <span className="text-rose-300">{scalarOverlay.negLabel || ''}</span>
                <span className="text-sky-300">{scalarOverlay.posLabel || ''}</span>
              </div>
            )}
          </div>
        )}

        {/* Atomic Charge RWB Colorbar Overlay (publication-ready, matches chargeToHexColor) */}
        {colorByCharge && charges && charges.length > 0 && !scalarOverlay && !(atomDeviations && atomDeviations.length > 0) && !pubPanelOpen && (
          <div className="absolute top-3 right-3 pointer-events-none bg-[#0a101e]/94 border border-slate-700/85 rounded-xl p-2.5 shadow-xl flex flex-col gap-1.5 w-52">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-100">
              <span>原子净电荷 q</span>
              <span className="font-mono text-cyan-300 text-[10px]">e (RWB)</span>
            </div>
            <div className="flex justify-between text-[10px] font-mono">
              <span className="text-rose-300">-1.00</span>
              <span className="text-slate-100">0.00</span>
              <span className="text-sky-300">+1.00</span>
            </div>
            <div
              className="h-2.5 rounded-full w-full border border-slate-700/60"
              style={{
                background: 'linear-gradient(to right, #eb4d42 0%, #ebebf0 50%, #3d8ff2 100%)',
              }}
            />
            <div className="flex justify-between text-[10px] text-slate-300">
              <span className="text-rose-300">富电子 (−)</span>
              <span className="text-sky-300">缺电子 (+)</span>
            </div>
          </div>
        )}

    </>
  );
};
