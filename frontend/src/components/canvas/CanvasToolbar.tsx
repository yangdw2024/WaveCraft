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

export const CanvasToolbar: React.FC<{ ctrl: Molecule3DController }> = ({ ctrl }) => {
  const {
    atoms,
    bonds,
    charges,
    isosurface,
    isoFullRes,
    onToggleIsoFullRes,
    title,
    resizable,
    labelScopeUserSetRef,
    viewportHeight,
    setViewportHeight,
    isMaximized,
    setIsMaximized,
    canvasBg,
    updateCanvasBg,
    setBgPickerOpen,
    showBondOrders,
    setShowBondOrders,
    rotationMode,
    setRotationMode,
    controlPreset,
    setControlPreset,
    dragAction,
    setDragAction,
    style,
    setStyle,
    autoRotate,
    setAutoRotate,
    showSymbols,
    setShowSymbols,
    showIndices,
    setShowIndices,
    labelScope,
    setLabelScope,
    colorByCharge,
    setColorByCharge,
    showChargeValues,
    setShowChargeValues,
    showIso,
    setShowIso,
    isoWireframe,
    setIsoWireframe,
    pubPanelOpen,
    setPubPanelOpen,
    setCameraPreset,
    exportSnapshot,
  } = ctrl;

  return (
      <div className="px-3.5 py-2.5 border-b border-slate-800/80 flex items-center justify-between gap-2 flex-wrap bg-slate-950/70">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-slate-200">{title}</span>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-slate-800 text-slate-400">
            {atoms.length} 原子 · {bonds.length} 键
          </span>
          {isosurface && (
            <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-sky-500/15 text-sky-300 border border-sky-500/25">
              等值面 {(isosurface.positive.triangle_count + (isosurface.negative?.triangle_count || 0)).toLocaleString()} 三角面
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {/* Quick Camera Angles: Front (+Z), Side (+X), Top (+Y), Reset */}
          <div className="flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5 text-[11px]">
            <Tooltip content="标准 XY 正视图（沿 +Z 轴正视共轭分子平面）" title="标准正视图">
              <button
                onClick={() => setCameraPreset('front')}
                className="px-2 py-0.5 rounded text-slate-300 hover:text-cyan-300 hover:bg-slate-800 transition cursor-pointer font-medium"
              >
                正视
              </button>
            </Tooltip>
            <Tooltip content="垂直于二聚体堆积平面，观察层间距与夹心层" title="90° 侧视角">
              <button
                onClick={() => setCameraPreset('side')}
                className="px-2 py-0.5 rounded text-slate-400 hover:text-cyan-300 hover:bg-slate-800 transition cursor-pointer"
              >
                侧视
              </button>
            </Tooltip>
            <Tooltip content="从上方俯瞰分子平面骨架" title="顶视图">
              <button
                onClick={() => setCameraPreset('top')}
                className="px-2 py-0.5 rounded text-slate-400 hover:text-cyan-300 hover:bg-slate-800 transition cursor-pointer"
              >
                顶视
              </button>
            </Tooltip>
            <Tooltip content="自适应重置三维视口居中与轴测投影" title="视口复位">
              <button
                onClick={() => setCameraPreset('fit')}
                className="px-2 py-0.5 rounded text-slate-400 hover:text-cyan-300 hover:bg-slate-800 transition cursor-pointer"
              >
                复位
              </button>
            </Tooltip>
          </div>

          {(['ball-stick', 'spacefill', 'wireframe', 'licorice'] as RenderStyle[]).map((s) => (
            <Tooltip
              key={s}
              content={`切换为${
                s === 'ball-stick'
                  ? '球棍模型 (Ball-Stick)'
                  : s === 'spacefill'
                    ? '范德华空间填充模型 (CPK)'
                    : s === 'licorice'
                      ? '甘草棒模型 (Licorice · 原子与键等粗平滑管道)'
                      : '纯线框模型 (Wireframe)'
              }`}
            >
              <button
                onClick={() => setStyle(s)}
                className={`px-2 py-1 rounded-lg text-[11px] font-medium transition cursor-pointer ${
                  style === s
                    ? 'bg-sky-500/20 text-sky-300 border border-sky-400/40'
                    : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
                }`}
              >
                {s === 'ball-stick'
                  ? '球棍'
                  : s === 'spacefill'
                    ? '空间填充'
                    : s === 'licorice'
                      ? '甘草棒'
                      : '线框'}
              </button>
            </Tooltip>
          ))}

          {charges && charges.length > 0 && (
            <>
              <Tooltip content="按原子电荷量为原子渲染红-白-蓝色阶 (负电荷暖红，正电荷冷蓝)" title="原子电荷着色">
                <button
                  onClick={() => setColorByCharge((v) => !v)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-medium transition cursor-pointer ${
                    colorByCharge
                      ? 'bg-rose-500/20 text-rose-200 border border-rose-400/40'
                      : 'bg-slate-900 text-slate-400 border border-slate-800'
                  }`}
                >
                  电荷着色
                </button>
              </Tooltip>
              {colorByCharge && (
                <Tooltip content="切换 3D 原子球上的电荷数值标签（顶刊论文配图推荐关闭，搭配右上角色标）" title="显示/隐藏电荷数值">
                  <button
                    onClick={() => setShowChargeValues((v) => !v)}
                    className={`px-2 py-1 rounded-lg text-[11px] font-medium transition cursor-pointer ${
                      showChargeValues
                        ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
                        : 'bg-slate-900 text-slate-400 border border-slate-800'
                    }`}
                  >
                    {showChargeValues ? '数值: 开' : '数值: 关'}
                  </button>
                </Tooltip>
              )}
            </>
          )}

          {isosurface && (
            <>
              <Tooltip content="显示或隐藏 3D 空间等值面网格" title="等值面可见性">
                <button
                  onClick={() => setShowIso((v) => !v)}
                  className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] transition cursor-pointer ${
                    showIso
                      ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40'
                      : 'bg-slate-900 text-slate-400 border border-slate-800'
                  }`}
                >
                  {showIso ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                  <span>等值面</span>
                </button>
              </Tooltip>

              <Tooltip content="以纯三角网格模式透视内部空间结构" title="等值面线框">
                <button
                  onClick={() => setIsoWireframe((v) => !v)}
                  className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] transition cursor-pointer ${
                    isoWireframe
                      ? 'bg-violet-500/20 text-violet-200 border border-violet-400/40'
                      : 'bg-slate-900 text-slate-400 border border-slate-800'
                  }`}
                >
                  <Layers className="w-3 h-3" />
                  <span>网格</span>
                </button>
              </Tooltip>

              {(() => {
                const dims = isosurface.metadata?.dimensions;
                const maxDim = dims ? Math.max(dims[0] || 0, dims[1] || 0, dims[2] || 0) : 0;
                const stride = isosurface.applied_stride ?? (maxDim > 160 && !isoFullRes ? 2 : 1);
                if (maxDim <= 160 && stride === 1) return null;
                const isExact = stride === 1 || Boolean(isoFullRes);
                const dimLabel = dims ? `${dims[0]}×${dims[1]}×${dims[2]}` : '>160';
                if (!onToggleIsoFullRes) {
                  return (
                    <span
                      title={`体素网格 ${dimLabel} · 当前抽样步长 stride=${stride}`}
                      className="px-2 py-1 rounded-lg text-[11px] font-mono bg-slate-900 text-slate-400 border border-slate-800"
                    >
                      {isExact ? '1:1 全精度' : '1:2 预览'}
                    </span>
                  );
                }
                return (
                  <Tooltip
                    title="大网格等值面精度切换"
                    content={
                      isExact
                        ? `当前: 1:1 无损全分辨率网格 (${dimLabel}, stride=1) · 点击切回极速预览`
                        : `当前: 1:2 交互预览降采样 (${dimLabel}, stride=2) · 点击切换 1:1 无损全精度`
                    }
                  >
                    <button
                      type="button"
                      onClick={() => onToggleIsoFullRes(!isExact)}
                      className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-mono transition cursor-pointer ${
                        isExact
                          ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/40'
                          : 'bg-amber-500/15 text-amber-200 border border-amber-400/35 hover:bg-amber-500/25'
                      }`}
                    >
                      <span>{isExact ? '1:1 全精度' : '1:2 预览'}</span>
                    </button>
                  </Tooltip>
                );
              })()}
            </>
          )}

          {/* 独立 元素符号 按钮 (默认关闭) */}
          <Tooltip
            content={
              showSymbols
                ? '当前: 开启元素符号 (如 C, H, O, Cl) · 点击关闭'
                : '当前: 关闭元素符号 (默认关闭) · 点击开启'
            }
            title={`元素标签: ${showSymbols ? '开' : '关'}`}
          >
            <button
              onClick={() => setShowSymbols((v) => !v)}
              className={`flex items-center gap-1 px-2 py-1 rounded-lg border transition cursor-pointer text-xs ${
                showSymbols
                  ? 'bg-sky-500/20 border-sky-400/50 text-sky-200 shadow-[0_0_10px_rgba(56,189,248,0.25)]'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-300'
              }`}
            >
              <Tag className="w-3.5 h-3.5" />
              <span className="text-[10px] font-medium">元素</span>
            </button>
          </Tooltip>

          {/* 独立 原子序号 按钮 (默认关闭) */}
          <Tooltip
            content={
              showIndices
                ? '当前: 开启原子序号 (如 #1, #2, #5) · 点击关闭'
                : '当前: 关闭原子序号 (默认关闭) · 点击开启'
            }
            title={`原子序号: ${showIndices ? '开' : '关'}`}
          >
            <button
              onClick={() => setShowIndices((v) => !v)}
              className={`flex items-center gap-1 px-2 py-1 rounded-lg border transition cursor-pointer text-xs ${
                showIndices
                  ? 'bg-indigo-500/20 border-indigo-400/50 text-indigo-200 shadow-[0_0_10px_rgba(99,102,241,0.25)]'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-300'
              }`}
            >
              <Hash className="w-3.5 h-3.5" />
              <span className="text-[10px] font-medium">序号</span>
            </button>
          </Tooltip>

          {/* 仅在元素或序号开启时呈现显示范围切换 */}
          {(showSymbols || showIndices) && (
            <Tooltip
              content={
                labelScope === 'all'
                  ? '当前显示范围: 所有原子 · 点击切换为仅非氢原子'
                  : labelScope === 'heavy'
                    ? '当前显示范围: 仅非氢重原子 · 点击切换为仅选中原子'
                    : '当前显示范围: 仅选中原子 · 点击切换为所有原子'
              }
              title={`显示范围: ${
                labelScope === 'all' ? '全部' : labelScope === 'heavy' ? '非氢' : '仅选中'
              }`}
            >
              <button
                onClick={() => {
                  labelScopeUserSetRef.current = true;
                  setLabelScope((prev) => {
                    if (prev === 'all') return 'heavy';
                    if (prev === 'heavy') return 'selected';
                    return 'all';
                  });
                }}
                className="flex items-center gap-1 px-2 py-1 rounded-lg border border-cyan-500/30 bg-cyan-950/40 text-cyan-300 transition cursor-pointer text-xs hover:border-cyan-400/60"
              >
                <span className="text-[10px] text-slate-400">范围:</span>
                <span className="text-[10px] font-medium">
                  {labelScope === 'all' ? '全部' : labelScope === 'heavy' ? '非氢' : '仅选中'}
                </span>
              </button>
            </Tooltip>
          )}

          <Tooltip
            content={
              showBondOrders
                ? '当前已开启自动单/双/三键与芳香键(1.5)渲染；点击切换为统一单键'
                : '当前为统一单键模式；点击开启单/双/三键与芳香键识别渲染'
            }
            title="单/双/三键显示"
          >
            <button
              onClick={() => setShowBondOrders((v) => !v)}
              className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition cursor-pointer ${
                showBondOrders
                  ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
                  : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
              }`}
            >
              <span className="font-mono text-[10px]">≡</span>
              <span>{showBondOrders ? '单/双/三键' : '仅单键'}</span>
            </button>
          </Tooltip>

          {/* Always-visible 3D Canvas Background Color Selector (Presets + Professional Color Picker) */}
          <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-lg px-1.5 py-0.5">
            <span className="text-[10px] text-slate-400 hidden md:inline">底色:</span>
            {(
              [
                ['#070b12', '深空暗底'],
                ['#ffffff', '纯白底'],
                ['#f1f5f9', '论文浅灰'],
              ] as const
            ).map(([hex, tip]) => (
              <button
                key={hex}
                type="button"
                onClick={() => updateCanvasBg(hex)}
                title={tip}
                className={`w-4 h-4 rounded-sm border cursor-pointer transition ${
                  canvasBg.toLowerCase() === hex
                    ? 'border-sky-400 ring-1 ring-sky-400 scale-110'
                    : 'border-slate-600 hover:border-slate-400'
                }`}
                style={{ backgroundColor: hex }}
              />
            ))}
            <Tooltip content="打开专业调色板自定义任意 3D 画布背景底色" title="自定义底色">
              <button
                type="button"
                onClick={() => setBgPickerOpen(true)}
                className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-200 cursor-pointer transition"
              >
                <Palette className="w-3 h-3 text-sky-400" />
                <span className="hidden xl:inline">调色板</span>
              </button>
            </Tooltip>
          </div>

          <Tooltip content="围绕分子质心轴平滑自动旋转" title="自动旋转">
            <button
              onClick={() => setAutoRotate((v) => !v)}
              className={`p-1.5 rounded-lg border transition cursor-pointer ${
                autoRotate
                  ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                  : 'bg-slate-900 border-slate-800 text-slate-400'
              }`}
            >
              <RotateCw className={`w-3.5 h-3.5 ${autoRotate ? 'animate-spin' : ''}`} />
            </button>
          </Tooltip>

          <Tooltip
            content={
              rotationMode === 'free'
                ? '当前: 360°自由立体翻转（支持上下连续翻转、零极点卡死、零视角反转）· 点击切换为水平锁定'
                : '当前: 水平锁定环绕（保持重力向上）· 点击切换为 360°自由翻转'
            }
            title="空间翻转模式"
          >
            <button
              onClick={() => setRotationMode((m) => (m === 'free' ? 'horizon' : 'free'))}
              className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition cursor-pointer ${
                rotationMode === 'free'
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40 shadow-sm'
                  : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
              }`}
            >
              <Compass className="w-3.5 h-3.5" />
              <span>{rotationMode === 'free' ? '360°自由翻转' : '水平锁定'}</span>
            </button>
          </Tooltip>

          <Tooltip
            content="切换左键拖拽行为：默认左键旋转/右键平移；开启「左键平移」后可直接左键拖移分子位置（适合触控板）"
            title="左键移动/平移"
            position="bottom"
          >
            <button
              onClick={() => setDragAction((a) => (a === 'rotate' ? 'pan' : 'rotate'))}
              className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition cursor-pointer ${
                dragAction === 'pan'
                  ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/40 shadow-sm'
                  : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
              }`}
            >
              <Move className="w-3.5 h-3.5" />
              <span>{dragAction === 'pan' ? '平移中' : '平移'}</span>
            </button>
          </Tooltip>

          <Tooltip
            content="切换键鼠操作习惯预设（支持 Shift+左键绕屏幕法线 Z 轴滚转）：WaveCraft 默认 / GaussView (Shift+左键平移, 右键缩放) / VMD / PyMOL (中键平移, 右键缩放)"
            title="键鼠交互习惯预设"
            position="bottom"
          >
            <select
              value={controlPreset}
              onChange={(e) => {
                const v = e.target.value as 'wavecraft' | 'gaussview' | 'vmd' | 'pymol';
                setControlPreset(v);
                try {
                  localStorage.setItem('wavecraft_3d_control_preset', v);
                } catch {
                  // ignore
                }
              }}
              aria-label="3D 键鼠习惯预设"
              className="px-1.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-[10px] text-slate-300 hover:text-white cursor-pointer"
            >
              <option value="wavecraft">WaveCraft</option>
              <option value="gaussview">GaussView</option>
              <option value="vmd">VMD</option>
              <option value="pymol">PyMOL</option>
            </select>
          </Tooltip>

          {/* Quick height presets */}
          {!isMaximized && resizable && (
            <div className="hidden sm:flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5 text-[10px] font-mono">
              <Tooltip content="视口高度 380px，紧凑型展示" title="紧凑尺寸" position="bottom">
                <button
                  onClick={() => setViewportHeight(380)}
                  className={`px-1.5 py-0.5 rounded transition cursor-pointer ${
                    viewportHeight <= 400 ? 'bg-sky-500/20 text-sky-300 font-bold' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  紧凑
                </button>
              </Tooltip>
              <Tooltip content="视口高度 540px，兼顾结构与参数" title="标准尺寸" position="bottom">
                <button
                  onClick={() => setViewportHeight(540)}
                  className={`px-1.5 py-0.5 rounded transition cursor-pointer ${
                    viewportHeight > 400 && viewportHeight <= 600 ? 'bg-sky-500/20 text-sky-300 font-bold' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  标准
                </button>
              </Tooltip>
              <Tooltip content="视口高度 760px，超大视界精细剖析" title="大屏巨幕" position="bottom">
                <button
                  onClick={() => setViewportHeight(760)}
                  className={`px-1.5 py-0.5 rounded transition cursor-pointer ${
                    viewportHeight > 600 ? 'bg-sky-500/20 text-sky-300 font-bold' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  巨幕
                </button>
              </Tooltip>
            </div>
          )}

          {/* Fullscreen / Maximize */}
          <Tooltip
            content={isMaximized ? "退出全屏视口模式" : "铺满全屏沉浸式观察分子 3D 几何构型与等值面"}
            title={isMaximized ? "退出全屏" : "全屏放大"}
            shortcut="F / Esc"
            position="bottom"
          >
            <button
              onClick={() => setIsMaximized((v) => !v)}
              className={`p-1.5 rounded-lg border transition cursor-pointer ${
                isMaximized
                  ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-sky-300'
              }`}
            >
              {isMaximized ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          </Tooltip>

          <Tooltip content="快捷导出当前 3D 视口高保真 PNG" title="快捷截图" position="bottom">
            <button
              onClick={() => exportSnapshot('dark', 2, false)}
              className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-400 hover:text-sky-300 transition cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
            </button>
          </Tooltip>

          <Tooltip
            content="导出 300-DPI 透明/纯白出版级论文插图，支持一键叠加双单位 BWR 色标 (kcal/mol & a.u./eV)"
            title="出版级科研出图"
            position="bottom"
          >
            <button
              onClick={() => setPubPanelOpen((v) => !v)}
              className={`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition cursor-pointer ${
                pubPanelOpen
                  ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                  : 'bg-slate-900 border-slate-800 text-slate-300 hover:text-emerald-300 hover:border-emerald-500/40'
              }`}
            >
              <Download className="w-3 h-3" />
              <span>出版出图</span>
            </button>
          </Tooltip>
        </div>
      </div>

  );
};
