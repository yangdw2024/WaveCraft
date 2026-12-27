import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { ColorStops } from '../../utils/isosurfaceColoring';
import type { ExportFigureFormat } from '../../utils/figureExport';
import type { PublicationBgMode, SecondaryEspUnit } from '../../utils/publicationExport';
import type {
  AimBondPath,
  AromaticRingOverlay,
  Atom3D,
  AtomScalarOverlay,
  BondLink,
  BondOrderEntry,
  ChargeEntry,
  CriticalPoint,
  DualIsosurfaceResult,
  UnitCell,
  VibrationalMode,
} from '../../types/quantum';
import { MolecularControls } from '../MolecularControls';
import {
  formatAtomSelectionRanges,
  type CustomColorScaleConfig,
  type DipoleArrowStyleConfig,
  type FragmentDipoleVector,
  type FragmentStyleSpec,
  type PlanarityVisualConfig,
  type RenderStyle,
} from './canvasHelpers';
import {
  applyCameraPresetView,
  formatGeometryMeasurementText,
  nudgeCameraPan,
  nudgeCameraZoom,
  resetIsometricCameraView,
  pickAtomFromPointerClick,
  projectBoxOrLassoAtomSelection,
} from './canvasCameraAndPicking';
import {
  exportPublicationSnapshot,
  exportStandaloneEspColorbar,
} from './canvasSnapshotExport';
import type {
  AtomInstance,
  BondInstance,
  createMoleculeTransforms,
} from './moleculeInstances';
import { useWebglSceneLifecycle } from './useWebglSceneLifecycle';

const CANVAS_BG_STORAGE_KEY = 'wavecraft_3d_canvas_bg_v1';

export interface Molecule3DCanvasProps {
  atoms: Atom3D[];
  bonds: BondLink[];
  charges?: ChargeEntry[];
  bondOrders?: BondOrderEntry[];
  isosurface?: DualIsosurfaceResult | null;
  criticalPoints?: CriticalPoint[];
  aimBondPaths?: AimBondPath[];
  scalarOverlay?: AtomScalarOverlay | null;
  aromaticRings?: AromaticRingOverlay[];
  dipoleVector?: { x: number; y: number; z: number; total?: number } | null;
  fragmentDipoles?: FragmentDipoleVector[];
  dipoleStyle?: DipoleArrowStyleConfig;
  atomDeviations?: { atom_index: number; deviation_angstrom: number }[];
  planeEquation?: [number, number, number, number] | null;
  planarityStyle?: PlanarityVisualConfig;
  unitCell?: UnitCell | null;
  fragmentStyles?: FragmentStyleSpec[];
  isoOpacity?: number;
  isoPosColor?: string;
  isoNegColor?: string;
  onIsoOpacityChange?: (v: number) => void;
  /** Whether full-resolution stride=1 isosurface extraction is active for >160-axis cubes */
  isoFullRes?: boolean;
  /** Toggle callback between stride=2 interactive preview and stride=1 lossless full-res mesh */
  onToggleIsoFullRes?: (fullRes: boolean) => void;
  onSelectFragmentAtoms?: (rangeExpr: string) => void;
  /** Synchronized atom indices (1-based) to highlight from bond/angle/dihedral tables (2=bond, 3=angle, 4=dihedral) */
  highlightedAtoms?: number[];
  /** Optional HUD label for the currently highlighted geometry element */
  highlightLabel?: string;
  /** Optional custom color scale (range + 3 stops) for BGR/BWR mapped surfaces */
  espPalette?: { mode: string; stops: ColorStops };
  customColorScale?: CustomColorScaleConfig;
  /** Callback when user edits the colorbar range or stop colors */
  onColorScaleChange?: (cfg: CustomColorScaleConfig) => void;
  /** Optional vibrational normal mode for GaussView-style 3D oscillation & vector arrows */
  vibrationalMode?: VibrationalMode | null;
  /** Whether vibrational animation is playing */
  vibPlaying?: boolean;
  /** Visual amplitude multiplier (default 1.0) */
  vibAmplitude?: number;
  /** Oscillation speed multiplier (default 1.0) */
  vibSpeed?: number;
  /** Show equilibrium displacement vector arrows */
  vibShowVectors?: boolean;
  title?: string;
  heightClass?: string;
  defaultHeight?: number;
  resizable?: boolean;
}

export function useMolecule3DController({
  atoms,
  bonds,
  charges,
  bondOrders,
  isosurface,
  criticalPoints,
  aimBondPaths,
  scalarOverlay,
  aromaticRings,
  dipoleVector,
  fragmentDipoles,
  dipoleStyle,
  atomDeviations,
  planeEquation,
  planarityStyle,
  unitCell,
  fragmentStyles,
  isoOpacity = 0.62,
  isoPosColor = '#0ea5e9',
  isoNegColor = '#f43f5e',
  onIsoOpacityChange,
  isoFullRes,
  onToggleIsoFullRes,
  onSelectFragmentAtoms,
  highlightedAtoms,
  highlightLabel,
  espPalette,
  customColorScale,
  onColorScaleChange,
  vibrationalMode = null,
  vibPlaying = false,
  vibAmplitude = 1.0,
  vibSpeed = 1.0,
  vibShowVectors = false,
  title = '3D 量子分子视口',
  heightClass = 'h-[500px]',
  defaultHeight,
  resizable = true,
}: Molecule3DCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<MolecularControls | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const invalidate = useRef<() => void>(() => {});
  const selectionRingsRef = useRef<THREE.Mesh[]>([]);
  const labelScopeUserSetRef = useRef(false);
  const centerOffsetRef = useRef<THREE.Vector3>(new THREE.Vector3());
  const vibAtomsRef = useRef<AtomInstance[]>([]);
  const bondItemsRef = useRef<BondInstance[]>([]);
  const transformsRef = useRef<ReturnType<typeof createMoleculeTransforms> | null>(null);

  // Dynamic Viewport Height & Fullscreen Maximize state (responsive to screen height)
  const initialHeight = useMemo(() => {
    const base = defaultHeight
      ? defaultHeight
      : (() => {
          const match = heightClass.match(/h-\[(\d+)px\]/);
          return match ? parseInt(match[1], 10) : 480;
        })();
    if (typeof window !== 'undefined' && window.innerHeight > 0) {
      const cap = Math.max(360, Math.round(window.innerHeight * 0.62));
      return Math.min(base, cap);
    }
    return base;
  }, [defaultHeight, heightClass]);

  const [viewportHeight, setViewportHeight] = useState<number>(initialHeight);
  const [isMaximized, setIsMaximized] = useState(false);
  const [isDraggingHeight, setIsDraggingHeight] = useState(false);
  const dragStartYRef = useRef(0);
  const dragStartHeightRef = useRef(0);

  // 3D Viewport Background Color (persisted across sessions)
  const [canvasBg, setCanvasBg] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(CANVAS_BG_STORAGE_KEY);
      if (saved && /^#[0-9a-fA-F]{6}$/.test(saved)) return saved;
    } catch {
      // ignore
    }
    return '#070b12';
  });
  const [bgPickerOpen, setBgPickerOpen] = useState(false);
  const [showBondOrders, setShowBondOrders] = useState(true);
  const [bgrEditOpen, setBgrEditOpen] = useState(false);
  const [bgrDraft, setBgrDraft] = useState<CustomColorScaleConfig>(() => ({
    min: customColorScale?.min ?? -0.05,
    max: customColorScale?.max ?? 0.05,
    low: customColorScale?.low ?? '#0000ff',
    mid: customColorScale?.mid ?? '#00ff00',
    high: customColorScale?.high ?? '#ff0000',
  }));

  useEffect(() => {
    if (customColorScale) {
      setBgrDraft(customColorScale);
    }
  }, [customColorScale]);

  const updateCanvasBg = (hex: string) => {
    setCanvasBg(hex);
    try {
      localStorage.setItem(CANVAS_BG_STORAGE_KEY, hex);
    } catch {
      // ignore
    }
  };

  // Rotation control mode: trackball (unconstrained 360° tumbling with no polar lock) vs orbit
  // 3D Rotation control mode: 'free' = 360° unconstrained molecular trackball tumbling ("上下翻转"); 'horizon' = locked world-Y up
  const [rotationMode, setRotationMode] = useState<'free' | 'horizon'>('free');
  const [controlPreset, setControlPreset] = useState<'wavecraft' | 'gaussview' | 'vmd' | 'pymol'>(() => {
    try {
      const saved = localStorage.getItem('wavecraft_3d_control_preset');
      if (saved === 'wavecraft' || saved === 'gaussview' || saved === 'vmd' || saved === 'pymol') return saved;
    } catch {
      // ignore
    }
    return 'wavecraft';
  });
  const [dragAction, setDragAction] = useState<'rotate' | 'pan'>('rotate');
  const [selectMode, setSelectMode] = useState<'none' | 'box' | 'lasso'>('none');
  const [boxSelect, setBoxSelect] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [lassoPoints, setLassoPoints] = useState<{ x: number; y: number }[]>([]);
  const isDrawingSelectionRef = useRef(false);
  const [copiedRange, setCopiedRange] = useState(false);

  const [style, setStyle] = useState<RenderStyle>('ball-stick');
  const [autoRotate, setAutoRotate] = useState(false);
  const autoRotateRef = useRef(false);
  autoRotateRef.current = autoRotate;

  // 独立控制: 元素符号 (showSymbols) 与原子序号 (showIndices) 分离，默认全部关闭 (Default OFF)
  const [showSymbols, setShowSymbols] = useState(false);
  const [showIndices, setShowIndices] = useState(false);
  const [labelScope, setLabelScope] = useState<'all' | 'heavy' | 'selected'>('all');
  const labelsRef = useRef<{ sprite: THREE.Sprite; atomIndex: number; pos: THREE.Vector3; radius: number }[]>([]);
  const pickableObjectsRef = useRef<THREE.Object3D[]>([]);
  const [colorByCharge, setColorByCharge] = useState(false);
  const [showChargeValues, setShowChargeValues] = useState(false);
  const [showIso, setShowIso] = useState(true);
  const [isoWireframe, setIsoWireframe] = useState(false);
  const [antiClip, setAntiClip] = useState(true);
  const maxMolRadiusRef = useRef<number>(4.0);
  const [pubPanelOpen, setPubPanelOpen] = useState(false);
  const [pubBgMode, setPubBgMode] = useState<PublicationBgMode>('transparent');
  const [pubScale, setPubScale] = useState<number>(3);
  const [pubIncludeColorbar, setPubIncludeColorbar] = useState(true);
  const [espSecondaryUnit, setEspSecondaryUnit] = useState<SecondaryEspUnit>('a.u.');
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const undoStackRef = useRef<number[][]>([]);
  const redoStackRef = useRef<number[][]>([]);
  const [historyVersion, setHistoryVersion] = useState(0);

  const commitSelection = (nextOrUpdater: number[] | ((prev: number[]) => number[])) => {
    setSelectedIndices((prev) => {
      const next = typeof nextOrUpdater === 'function' ? nextOrUpdater(prev) : nextOrUpdater;
      if (prev.length === next.length && prev.every((v, i) => v === next[i])) {
        return prev;
      }
      undoStackRef.current.push(prev);
      if (undoStackRef.current.length > 40) undoStackRef.current.shift();
      redoStackRef.current = [];
      setHistoryVersion((v) => v + 1);
      return next;
    });
  };

  const undoSelection = () => {
    const prev = undoStackRef.current.pop();
    if (!prev) return;
    setSelectedIndices((curr) => {
      redoStackRef.current.push(curr);
      setHistoryVersion((v) => v + 1);
      return prev;
    });
  };

  const redoSelection = () => {
    const next = redoStackRef.current.pop();
    if (!next) return;
    setSelectedIndices((curr) => {
      undoStackRef.current.push(curr);
      setHistoryVersion((v) => v + 1);
      return next;
    });
  };

  // Keyboard shortcut listener: F (Fullscreen), Esc (Exit Fullscreen / Clear Selection), Ctrl+Z/Y (Undo/Redo)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redoSelection();
        else undoSelection();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redoSelection();
        return;
      }
      if (e.key === 'f' || e.key === 'F') {
        setIsMaximized((v) => !v);
      } else if (e.key === 'Escape') {
        if (isMaximized) setIsMaximized(false);
        else if (selectMode !== 'none') setSelectMode('none');
        else if (selectedIndices.length > 0) commitSelection([]);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMaximized, selectMode, selectedIndices.length]);

  const startDragHeight = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsDraggingHeight(true);
    dragStartYRef.current = e.clientY;
    dragStartHeightRef.current = viewportHeight;

    const onMouseMove = (ev: MouseEvent) => {
      const delta = ev.clientY - dragStartYRef.current;
      const nextH = Math.max(260, Math.min(1200, dragStartHeightRef.current + delta));
      setViewportHeight(nextH);
    };

    const onMouseUp = () => {
      setIsDraggingHeight(false);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const setCameraPreset = (view: 'side' | 'top' | 'front' | 'fit') => {
    applyCameraPresetView({
      view,
      cam: cameraRef.current,
      ctrl: controlsRef.current,
      center: centerOffsetRef.current,
      atoms,
      isosurface,
      invalidate: () => invalidate.current(),
    });
  };

  const setCameraPresetRef = useRef(setCameraPreset);
  setCameraPresetRef.current = setCameraPreset;

  // Auto-default labelScope to heavy atoms on large >150-atom molecules (unless user overrode)
  useEffect(() => {
    if (!labelScopeUserSetRef.current) {
      setLabelScope(atoms.length > 150 ? 'heavy' : 'all');
    }
  }, [atoms.length]);

  // AI Agent & External Software Command Listener
  useEffect(() => {
    const handle3DAction = (ev: Event) => {
      const customEv = ev as CustomEvent<{ action: string; value?: unknown }>;
      if (!customEv.detail) return;
      const { action, value } = customEv.detail;
      if (action === 'setStyle' && (value === 'ball-stick' || value === 'spacefill' || value === 'wireframe' || value === 'licorice')) {
        setStyle(value);
      } else if (action === 'setShowSymbols') {
        setShowSymbols(Boolean(value));
      } else if (action === 'setShowIndices') {
        setShowIndices(Boolean(value));
      } else if (action === 'toggleSymbols') {
        setShowSymbols((v) => !v);
      } else if (action === 'toggleIndices') {
        setShowIndices((v) => !v);
      } else if (action === 'resetCamera' || action === 'fit') {
        setCameraPresetRef.current('fit');
      } else if (action === 'setCameraPreset' && (value === 'side' || value === 'top' || value === 'front' || value === 'fit')) {
        setCameraPresetRef.current(value);
      } else if (action === 'setRotationMode' && (value === 'free' || value === 'horizon')) {
        setRotationMode(value);
      } else if (action === 'setSelectMode') {
        setSelectMode(value === 'box' || value === 'lasso' ? value : 'none');
      } else if (action === 'clearSelection') {
        commitSelection([]);
      }
    };
    window.addEventListener('wavecraft-3d-action', handle3DAction);
    return () => window.removeEventListener('wavecraft-3d-action', handle3DAction);
  }, []);

  const chargeMap = useMemo(() => {
    const m = new Map<number, number>();
    if (charges) {
      for (const c of charges) m.set(c.index, c.charge);
    }
    return m;
  }, [charges]);

  const bondOrderMap = useMemo(() => {
    const m = new Map<string, number>();
    if (bondOrders) {
      for (const b of bondOrders) {
        const key =
          b.atom1_index < b.atom2_index
            ? `${b.atom1_index}-${b.atom2_index}`
            : `${b.atom2_index}-${b.atom1_index}`;
        m.set(key, b.bond_order);
      }
    }
    return m;
  }, [bondOrders]);

  useEffect(() => {
    if (charges && charges.length > 0) {
      setColorByCharge(true);
    }
  }, [charges]);

  useEffect(() => {
    setSelectedIndices((prev) => prev.filter((idx) => atoms.some((a) => a.index === idx)));
  }, [atoms]);

  const measurementText = useMemo(
    () => formatGeometryMeasurementText(selectedIndices, atoms, chargeMap),
    [selectedIndices, atoms, chargeMap],
  );

  const moleculeCenter = useMemo(() => {
    const c = new THREE.Vector3();
    if (atoms.length > 0) {
      for (const a of atoms) {
        c.x += a.x;
        c.y += a.y;
        c.z += a.z;
      }
      c.divideScalar(atoms.length);
    }
    return c;
  }, [atoms]);

  useWebglSceneLifecycle({
    atoms,
    bonds,
    isosurface,
    criticalPoints,
    aimBondPaths,
    scalarOverlay,
    aromaticRings,
    dipoleVector,
    fragmentDipoles,
    dipoleStyle,
    atomDeviations,
    planeEquation,
    planarityStyle,
    unitCell,
    fragmentStyles,
    isoOpacity,
    isoPosColor,
    isoNegColor,
    highlightedAtoms,
    vibrationalMode,
    vibPlaying,
    vibAmplitude,
    vibSpeed,
    vibShowVectors,
    canvasBg,
    rotationMode,
    dragAction,
    controlPreset,
    selectMode,
    style,
    autoRotate,
    showSymbols,
    showIndices,
    labelScope,
    colorByCharge,
    showChargeValues,
    showIso,
    isoWireframe,
    antiClip,
    showBondOrders,
    selectedIndices,
    chargeMap,
    bondOrderMap,
    moleculeCenter,
    containerRef,
    rendererRef,
    cameraRef,
    controlsRef,
    sceneRef,
    invalidate,
    selectionRingsRef,
    centerOffsetRef,
    vibAtomsRef,
    bondItemsRef,
    transformsRef,
    labelsRef,
    pickableObjectsRef,
    maxMolRadiusRef,
    setCameraPresetRef,
  });

  // Dedicated on-screen D-pad navigation helpers
  const nudgePan = (dx: number, dy: number) =>
    nudgeCameraPan(cameraRef.current, controlsRef.current, dx, dy, () => invalidate.current());
  const nudgeZoom = (factor: number) =>
    nudgeCameraZoom(cameraRef.current, controlsRef.current, factor, antiClip, maxMolRadiusRef.current, () => invalidate.current());

  const recenterOrigin = () => {
    setCameraPreset('fit');
  };

  const selectionRangeExpr = useMemo(
    () => formatAtomSelectionRanges(selectedIndices),
    [selectedIndices]
  );

  const handleCanvasClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (selectMode !== 'none') return;
    if ((controlsRef.current?.lastDragDistance ?? 0) > 4) return;
    if (vibAtomsRef.current.length === 0) return;
    pickAtomFromPointerClick({
      e,
      el: containerRef.current,
      cam: cameraRef.current,
      pickableObjects: pickableObjectsRef.current,
      selectedIndices,
      commitSelection,
    });
  };

  const handleViewportMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (selectMode === 'none' || e.button !== 0) return;
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    isDrawingSelectionRef.current = true;
    if (selectMode === 'box') {
      setBoxSelect({ x1: x, y1: y, x2: x, y2: y });
    } else if (selectMode === 'lasso') {
      setLassoPoints([{ x, y }]);
    }
  };

  const handleViewportMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isDrawingSelectionRef.current || selectMode === 'none') return;
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    if (selectMode === 'box') {
      setBoxSelect((prev) => (prev ? { ...prev, x2: x, y2: y } : null));
    } else if (selectMode === 'lasso') {
      setLassoPoints((prev) => {
        const last = prev[prev.length - 1];
        if (!last || Math.hypot(x - last.x, y - last.y) >= 4) {
          return [...prev, { x, y }];
        }
        return prev;
      });
    }
  };

  const handleViewportMouseUp = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isDrawingSelectionRef.current || selectMode === 'none') return;
    isDrawingSelectionRef.current = false;
    const el = containerRef.current;
    const cam = cameraRef.current;
    if (!el || !cam) {
      setBoxSelect(null);
      setLassoPoints([]);
      return;
    }
    const picked = projectBoxOrLassoAtomSelection({
      selectMode,
      boxSelect,
      lassoPoints,
      atoms,
      el,
      cam,
      center: centerOffsetRef.current,
    });
    if (picked.length > 0) {
      if (e.shiftKey) commitSelection((prev) => [...new Set([...prev, ...picked])]);
      else if (e.altKey) {
        const rm = new Set(picked);
        commitSelection((prev) => prev.filter((id) => !rm.has(id)));
      } else commitSelection(picked);
    } else if (!e.shiftKey && !e.altKey && selectedIndices.length > 0) {
      commitSelection([]);
    }
    setBoxSelect(null);
    setLassoPoints([]);
  };

  const resetView = () =>
    resetIsometricCameraView(cameraRef.current, controlsRef.current, atoms, centerOffsetRef.current, () => invalidate.current());

  const exportSnapshot = (
    bgMode: PublicationBgMode = 'dark',
    scaleFactor = 1,
    includeColorbar = false,
    format: ExportFigureFormat = 'png-600',
  ) => {
    exportPublicationSnapshot({
      rendererRef,
      sceneRef,
      cameraRef,
      containerRef,
      isosurface,
      espPalette,
      espSecondaryUnit,
      bgMode,
      scaleFactor,
      includeColorbar,
      format,
    });
  };

  const exportStandaloneColorbar = () => {
    exportStandaloneEspColorbar({
      isosurface,
      espSecondaryUnit,
      pubBgMode,
      espPalette,
    });
  };

  return {
    atoms,
    bonds,
    charges,
    bondOrders,
    isosurface,
    criticalPoints,
    aimBondPaths,
    scalarOverlay,
    aromaticRings,
    dipoleVector,
    fragmentDipoles,
    dipoleStyle,
    atomDeviations,
    planeEquation,
    planarityStyle,
    unitCell,
    fragmentStyles,
    isoOpacity,
    isoPosColor,
    isoNegColor,
    onIsoOpacityChange,
    isoFullRes,
    onToggleIsoFullRes,
    onSelectFragmentAtoms,
    highlightedAtoms,
    highlightLabel,
    espPalette,
    customColorScale,
    onColorScaleChange,
    vibrationalMode,
    vibPlaying,
    vibAmplitude,
    vibSpeed,
    vibShowVectors,
    title,
    heightClass,
    defaultHeight,
    resizable,
    containerRef,
    rendererRef,
    cameraRef,
    controlsRef,
    sceneRef,
    labelScopeUserSetRef,
    centerOffsetRef,
    vibAtomsRef,
    bondItemsRef,
    undoStackRef,
    redoStackRef,
    viewportHeight,
    setViewportHeight,
    isMaximized,
    setIsMaximized,
    isDraggingHeight,
    canvasBg,
    updateCanvasBg,
    bgPickerOpen,
    setBgPickerOpen,
    showBondOrders,
    setShowBondOrders,
    bgrEditOpen,
    setBgrEditOpen,
    bgrDraft,
    setBgrDraft,
    rotationMode,
    setRotationMode,
    controlPreset,
    setControlPreset,
    dragAction,
    setDragAction,
    selectMode,
    setSelectMode,
    boxSelect,
    lassoPoints,
    copiedRange,
    setCopiedRange,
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
    antiClip,
    setAntiClip,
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
    selectedIndices,
    historyVersion,
    commitSelection,
    undoSelection,
    redoSelection,
    startDragHeight,
    setCameraPreset,
    measurementText,
    nudgePan,
    nudgeZoom,
    recenterOrigin,
    selectionRangeExpr,
    handleCanvasClick,
    handleViewportMouseDown,
    handleViewportMouseMove,
    handleViewportMouseUp,
    resetView,
    exportSnapshot,
    exportStandaloneColorbar,
  };
}

export type Molecule3DController = ReturnType<typeof useMolecule3DController>;
