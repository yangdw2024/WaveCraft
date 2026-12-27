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
import { CanvasColorbarAndPubOverlays } from './CanvasColorbarAndPubOverlays';

export const CanvasViewportStage: React.FC<{ ctrl: Molecule3DController }> = ({ ctrl }) => {
  const {
    atoms,
    isosurface,
    isoOpacity,
    onIsoOpacityChange,
    onSelectFragmentAtoms,
    highlightedAtoms,
    highlightLabel,
    title,
    resizable,
    containerRef,
    undoStackRef,
    redoStackRef,
    viewportHeight,
    isMaximized,
    isDraggingHeight,
    canvasBg,
    updateCanvasBg,
    bgPickerOpen,
    setBgPickerOpen,
    dragAction,
    setDragAction,
    selectMode,
    setSelectMode,
    boxSelect,
    lassoPoints,
    copiedRange,
    setCopiedRange,
    style,
    antiClip,
    setAntiClip,
    selectedIndices,
    historyVersion,
    commitSelection,
    undoSelection,
    redoSelection,
    startDragHeight,
    measurementText,
    nudgePan,
    nudgeZoom,
    recenterOrigin,
    selectionRangeExpr,
    handleCanvasClick,
    handleViewportMouseDown,
    handleViewportMouseMove,
    handleViewportMouseUp,
  } = ctrl;

  return (
    <>
      <div
        className="relative w-full bg-[#070b12] overflow-hidden select-none"
        style={{
          height: isMaximized ? 'calc(100vh - 80px)' : `${viewportHeight}px`,
        }}
      >
        <div
          ref={containerRef}
          onClick={handleCanvasClick}
          onContextMenu={(e) => e.preventDefault()}
          className={`w-full h-full ${
            selectMode !== 'none'
              ? 'cursor-crosshair'
              : dragAction === 'pan'
                ? 'cursor-move'
                : 'cursor-grab active:cursor-grabbing'
          }`}
        />

        {/* Dedicated interactive overlay during Box & Lasso mode to cleanly intercept drag events */}
        {selectMode !== 'none' && (
          <div
            className="absolute inset-0 z-20 cursor-crosshair"
            onMouseDown={handleViewportMouseDown}
            onMouseMove={handleViewportMouseMove}
            onMouseUp={handleViewportMouseUp}
          />
        )}

        {/* Box & Lasso Selection Live Overlay */}
        {(boxSelect || lassoPoints.length > 0) && (
          <svg className="pointer-events-none absolute inset-0 w-full h-full z-20">
            {boxSelect && (
              <rect
                x={Math.min(boxSelect.x1, boxSelect.x2)}
                y={Math.min(boxSelect.y1, boxSelect.y2)}
                width={Math.abs(boxSelect.x2 - boxSelect.x1)}
                height={Math.abs(boxSelect.y2 - boxSelect.y1)}
                fill="rgba(56, 189, 248, 0.14)"
                stroke="#38bdf8"
                strokeWidth="1.5"
                strokeDasharray="5 3"
                rx="4"
              />
            )}
            {lassoPoints.length > 1 && (
              <polygon
                points={lassoPoints.map((p) => `${p.x},${p.y}`).join(' ')}
                fill="rgba(168, 85, 247, 0.16)"
                stroke="#c084fc"
                strokeWidth="1.75"
                strokeDasharray="5 3"
              />
            )}
          </svg>
        )}

        {/* Top-Left Floating Interaction Mode & 3D Navigation Dock (Always Visible) */}
        {atoms.length > 0 && (
          <div className="absolute top-3 left-3 z-30 pointer-events-auto flex flex-col gap-1.5">
            {/* Mode Switcher: Rotate / Pan / Box Select / Lasso Select */}
            <div className="flex items-center gap-0.5 bg-[#0a101e] border border-slate-700/90 rounded-xl p-1 shadow-xl text-xs">
              <Tooltip content="左键旋转分子；按住 Ctrl/Shift 点击原子可多选" title="浏览/旋转" position="bottom">
                <button
                  onClick={() => {
                    setSelectMode('none');
                    setDragAction('rotate');
                  }}
                  className={`flex items-center gap-1 px-2 py-1 rounded-lg transition cursor-pointer ${
                    selectMode === 'none' && dragAction === 'rotate'
                      ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <MousePointer2 className="w-3 h-3" />
                  <span>旋转</span>
                </button>
              </Tooltip>

              <Tooltip content="左键直接平移分子位置（也可直接用右侧方向键微调）" title="平移模式" position="bottom">
                <button
                  onClick={() => {
                    setSelectMode('none');
                    setDragAction('pan');
                  }}
                  className={`flex items-center gap-1 px-2 py-1 rounded-lg transition cursor-pointer ${
                    selectMode === 'none' && dragAction === 'pan'
                      ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/40 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Move className="w-3 h-3" />
                  <span>平移</span>
                </button>
              </Tooltip>

              <Tooltip content="左键拖拽拉出矩形框批量选中原子（按住 Shift 加选，Alt 减选）" title="矩形框选" position="bottom">
                <button
                  onClick={() => setSelectMode((m) => (m === 'box' ? 'none' : 'box'))}
                  className={`flex items-center gap-1 px-2 py-1 rounded-lg transition cursor-pointer ${
                    selectMode === 'box'
                      ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/40 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Scan className="w-3 h-3" />
                  <span>框选</span>
                </button>
              </Tooltip>

              <Tooltip content="左键自由手绘闭合套索，精准选中不规则分子片段（支持 Shift 加选 / Alt 减选）" title="套索多选" position="bottom">
                <button
                  onClick={() => setSelectMode((m) => (m === 'lasso' ? 'none' : 'lasso'))}
                  className={`flex items-center gap-1 px-2 py-1 rounded-lg transition cursor-pointer ${
                    selectMode === 'lasso'
                      ? 'bg-violet-500/25 text-violet-200 border border-violet-400/40 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <PenTool className="w-3 h-3" />
                  <span>套索</span>
                </button>
              </Tooltip>
            </div>

            {/* Dedicated On-Screen Move / Center / Zoom Bar */}
            <div className="inline-flex self-start items-center gap-1 bg-[#0a101e] border border-slate-700/90 rounded-xl p-1 shadow-xl">
              <Tooltip content="向左移动" position="bottom">
                <button
                  onClick={() => nudgePan(1, 0)}
                  className="p-1 rounded-lg bg-slate-900/90 hover:bg-slate-800 text-slate-300 hover:text-sky-300 transition cursor-pointer"
                >
                  <ArrowLeft className="w-3 h-3" />
                </button>
              </Tooltip>
              <Tooltip content="向上移动" position="bottom">
                <button
                  onClick={() => nudgePan(0, -1)}
                  className="p-1 rounded-lg bg-slate-900/90 hover:bg-slate-800 text-slate-300 hover:text-sky-300 transition cursor-pointer"
                >
                  <ArrowUp className="w-3 h-3" />
                </button>
              </Tooltip>
              <Tooltip content="向下移动" position="bottom">
                <button
                  onClick={() => nudgePan(0, 1)}
                  className="p-1 rounded-lg bg-slate-900/90 hover:bg-slate-800 text-slate-300 hover:text-sky-300 transition cursor-pointer"
                >
                  <ArrowDown className="w-3 h-3" />
                </button>
              </Tooltip>
              <Tooltip content="向右移动" position="bottom">
                <button
                  onClick={() => nudgePan(-1, 0)}
                  className="p-1 rounded-lg bg-slate-900/90 hover:bg-slate-800 text-slate-300 hover:text-sky-300 transition cursor-pointer"
                >
                  <ArrowRight className="w-3 h-3" />
                </button>
              </Tooltip>

              <div className="w-px h-4 bg-slate-800 mx-0.5" />

              <Tooltip content="把旋转中心归位到分子质心（解决平移后旋转偏心）" title="中心归位" position="bottom">
                <button
                  onClick={recenterOrigin}
                  className="p-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 text-sky-300 border border-sky-400/30 transition cursor-pointer"
                >
                  <Crosshair className="w-3 h-3" />
                </button>
              </Tooltip>
              <Tooltip content="放大分子" position="bottom">
                <button
                  onClick={() => nudgeZoom(0.84)}
                  className="p-1 rounded-lg bg-slate-900/90 hover:bg-slate-800 text-slate-300 hover:text-sky-300 transition cursor-pointer"
                >
                  <ZoomIn className="w-3 h-3" />
                </button>
              </Tooltip>
              <Tooltip content="缩小分子" position="bottom">
                <button
                  onClick={() => nudgeZoom(1.18)}
                  className="p-1 rounded-lg bg-slate-900/90 hover:bg-slate-800 text-slate-300 hover:text-sky-300 transition cursor-pointer"
                >
                  <ZoomOut className="w-3 h-3" />
                </button>
              </Tooltip>
            </div>
          </div>
        )}

        {/* Synchronized Table Highlight HUD Banner */}
        {highlightLabel && highlightedAtoms && highlightedAtoms.length >= 1 && (
          <div className="absolute bottom-12 left-3 z-30 pointer-events-none bg-[#0a101e]/95 border border-amber-400/60 text-amber-200 px-3 py-1.5 rounded-xl shadow-xl text-xs font-mono flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
            <span>{highlightLabel}</span>
          </div>
        )}

        <CanvasColorbarAndPubOverlays ctrl={ctrl} />
        {/* Empty State */}
        {atoms.length === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-500 pointer-events-none">
            <p className="text-sm font-medium">暂无三维分子结构</p>
            <p className="text-xs mt-1">请在顶部加载波函数或分子坐标文件</p>
          </div>
        )}

        {/* Bottom HUD: Measurement + Multi-Selection Range & Fragment Binding */}
        <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none flex-wrap">
          <div className="pointer-events-auto flex items-center gap-2 flex-wrap px-3 py-1.5 rounded-xl bg-[#0a101e] border border-slate-700/90 text-xs text-slate-200 shadow-lg">
            <Ruler className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span className="font-mono">
              {selectedIndices.length > 4
                ? `已选 ${selectedIndices.length} 个原子 · 范围: ${selectionRangeExpr}`
                : measurementText}
            </span>
            {selectedIndices.length > 0 && (
              <>
                <Tooltip content={`复制 Multiwfn 原子序号范围: ${selectionRangeExpr}`} position="top">
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(selectionRangeExpr);
                      setCopiedRange(true);
                      setTimeout(() => setCopiedRange(false), 1800);
                    }}
                    className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 font-mono text-[10px] transition cursor-pointer"
                  >
                    {copiedRange ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedRange ? '已复制' : selectionRangeExpr}</span>
                  </button>
                </Tooltip>

                {onSelectFragmentAtoms && (
                  <Tooltip content="直接将当前选中的原子范围填入弱相互作用「片段1」输入框" title="联动分析" position="top">
                    <button
                      onClick={() => onSelectFragmentAtoms(selectionRangeExpr)}
                      className="px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-300 border border-emerald-400/35 text-[10px] font-semibold transition cursor-pointer"
                    >
                      设为片段1
                    </button>
                  </Tooltip>
                )}

                <Tooltip content="反选当前分子中未选中的其余原子" position="top">
                  <button
                    onClick={() => {
                      const sel = new Set(selectedIndices);
                      commitSelection(atoms.filter((a) => !sel.has(a.index)).map((a) => a.index));
                    }}
                    className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] transition cursor-pointer"
                  >
                    反选
                  </button>
                </Tooltip>

                <button
                  onClick={() => commitSelection([])}
                  className="flex items-center gap-0.5 text-slate-400 hover:text-rose-300 text-[10px] cursor-pointer"
                >
                  <X className="w-3 h-3" />
                  <span>清除</span>
                </button>
              </>
            )}
            {(undoStackRef.current.length > 0 || redoStackRef.current.length > 0 || historyVersion > 0) && (
              <div className="flex items-center gap-0.5 pl-1 border-l border-slate-800">
                <Tooltip content="撤销上一步选择" shortcut="Ctrl+Z" position="top">
                  <button
                    disabled={undoStackRef.current.length === 0}
                    onClick={undoSelection}
                    className="p-0.5 rounded text-slate-400 hover:text-sky-300 disabled:opacity-30 cursor-pointer disabled:cursor-default"
                  >
                    <Undo2 className="w-3 h-3" />
                  </button>
                </Tooltip>
                <Tooltip content="重做选择" shortcut="Ctrl+Y" position="top">
                  <button
                    disabled={redoStackRef.current.length === 0}
                    onClick={redoSelection}
                    className="p-0.5 rounded text-slate-400 hover:text-sky-300 disabled:opacity-30 cursor-pointer disabled:cursor-default"
                  >
                    <Redo2 className="w-3 h-3" />
                  </button>
                </Tooltip>
              </div>
            )}
          </div>

          {isosurface && onIsoOpacityChange && (
            <div className="pointer-events-auto flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#0a101e] border border-slate-700/90 text-xs text-slate-200 shadow-lg flex-wrap">
              <button
                type="button"
                onClick={() => setAntiClip((v) => !v)}
                className={`px-2 py-0.5 rounded-lg border text-[11px] font-semibold cursor-pointer transition ${
                  antiClip
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                    : 'bg-slate-900 border-slate-700 text-slate-400'
                }`}
                title="限制相机最小缩放距离，防止缩进等值面内部引发穿透/截断"
              >
                {antiClip ? '防穿透锁定' : '自由穿行'}
              </button>
              <button
                type="button"
                onClick={() => onIsoOpacityChange(isoOpacity >= 0.99 ? 0.68 : 1.0)}
                className={`px-2 py-0.5 rounded-lg border text-[11px] font-semibold cursor-pointer transition ${
                  isoOpacity >= 0.99
                    ? 'bg-sky-500/25 border-sky-400/60 text-sky-100'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-sky-400'
                }`}
                title="100% 实心表面不透底；<100% 采用前表面深度预写半透明壳层，背面的轨道/碎片不会穿透前景"
              >
                {isoOpacity >= 0.99 ? '实心表面' : '半透壳层'}
              </button>
              <span>透明度</span>
              <input
                type="range"
                min={0.15}
                max={1.0}
                step={0.05}
                value={isoOpacity}
                onChange={(e) => onIsoOpacityChange(parseFloat(e.target.value))}
                className="w-20 accent-sky-400 cursor-pointer"
              />
              <span className="font-mono w-9 text-right">{Math.round(isoOpacity * 100)}%</span>
            </div>
          )}
        </div>
      </div>

      {/* Draggable Height Resize Handle */}
      {resizable && !isMaximized && (
        <div
          onMouseDown={startDragHeight}
          className={`w-full h-3 bg-slate-900/90 hover:bg-sky-500/30 border-t border-slate-800 flex items-center justify-center cursor-row-resize transition select-none group ${
            isDraggingHeight ? 'bg-sky-500/40' : ''
          }`}
          title="上下拖拽动态调整视口高度"
        >
          <div className="flex items-center gap-1.5 text-slate-500 group-hover:text-sky-300 transition-colors">
            <GripHorizontal className="w-3.5 h-3.5" />
            <span className="text-[10px] font-mono opacity-0 group-hover:opacity-100 transition-opacity">
              {viewportHeight}px (拖拽自由伸缩)
            </span>
          </div>
        </div>
      )}
      <ColorPickerDialog
        open={bgPickerOpen}
        value={canvasBg}
        title="自定义 3D 画布背景底色 / Select 3D Background Color"
        onConfirm={(hex) => {
          updateCanvasBg(hex);
          setBgPickerOpen(false);
        }}
        onCancel={() => setBgPickerOpen(false)}
      />
    </>
  );
};
