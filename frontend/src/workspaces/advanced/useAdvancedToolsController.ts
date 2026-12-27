import { getErrorMessage } from '../../utils/error';
import React, { useMemo, useRef, useState, useEffect } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FileCode,
  FolderOpen,
  FolderOutput,
  GitMerge,
  Hexagon,
  History,
  Loader2,
  Play,
  RotateCcw,
  Search,
  Send,
  Share2,
  SlidersHorizontal,
  Square,
  Star,
  Terminal,
  Trash2,
  Maximize2,
  Minimize2,
  X,
} from 'lucide-react';
import { api } from '../../api/client';
import { isAbortError, useAbortableRequest } from '../../hooks/useAbortableRequest';
import { autoSplitFragmentExpr } from '../../utils/fragments';
import type {
  AimBondPath,
  AromaticityResult,
  AromaticRingOverlay,
  AtomScalarOverlay,
  BatchJobRecord,
  BatchJobSnapshot,
  CdftAtomEntry,
  CdftMetric,
  CriticalPoint,
  CustomMenuTemplate,
  EspSurfaceResult,
  FragmentDipoleResponse,
  FuzzyResult,
  GeneratedFileInfo,
  MenuCategory,
  MenuFunctionTemplate,
  MoleculeInspection,
  MultipoleResult,
  PlanarityResult,
  ReusedAnalysisPayload,
  TaskRecord,
  BatchWorkflowRow,
} from '../../types/quantum';
import {
  DEFAULT_DIPOLE_STYLE,
  DEFAULT_PLANARITY_VISUAL,
  Molecule3DCanvas,
  type DipoleArrowStyleConfig,
  type PlanarityVisualConfig,
} from '../../components/Molecule3DCanvas';
import { FuzzyDiHeatmap } from '../../components/FuzzyDiHeatmap';
import { AimBcpScatterChart, CdftBarChart, MultiMolMetricBarChart, type ComparisonBarItem } from '../../components/MiniCharts';
import { ExcitedStatePanel } from '../../components/ExcitedStatePanel';
import { BatchQueueSection } from './BatchQueueSection';
import { PbcBandDosPanel } from '../../components/PbcBandDosPanel';
import { ElectronicCouplingPanel } from '../../components/ElectronicCouplingPanel';
import { EnergyProfilePanel } from '../../components/EnergyProfilePanel';
import {
  buildGaussianNicsGjf,
  buildOrcaNicsInp,
  computeRingNicsPoints,
  detectMolecularRings,
  parseGaussianNicsLog,
  type ParsedNicsValue,
} from '../../utils/nics';
import { FloatingPlotCard } from '../../components/FloatingPlotCard';
import { ExportToolbar } from '../../components/ExportToolbar';
import { ExpandableConsole } from '../../components/ExpandableConsole';
import { Tooltip } from '../../components/Tooltip';
import { ResizableSplitPane } from '../../components/ResizableSplitPane';
import { ResizablePanel } from '../../components/ResizablePanel';
import { CapabilityNotice } from '../../components/CapabilityNotice';

export interface UseAdvancedToolsControllerArgs {
  inspection: MoleculeInspection | null;
  reusedPayload?: ReusedAnalysisPayload | null;
  onReusedPayloadConsumed?: () => void;
}

export function useAdvancedToolsController({
  inspection,
  reusedPayload,
  onReusedPayloadConsumed,
}: UseAdvancedToolsControllerArgs) {
  const [cps, setCps] = useState<CriticalPoint[]>([]);
  const [bondPaths, setBondPaths] = useState<AimBondPath[]>([]);
  const [showAimPaths, setShowAimPaths] = useState(true);
  const [aromMethod, setAromMethod] = useState('HOMA');
  const [ringAtoms, setRingAtoms] = useState('1,2,3,4,5,6');
  const [aromRes, setAromRes] = useState<AromaticityResult | null>(null);
  const [aromaticRings, setAromaticRings] = useState<AromaticRingOverlay[]>([]);
  const [showAromaticRings, setShowAromaticRings] = useState(true);
  const [aromCompareItems, setAromCompareItems] = useState<ComparisonBarItem[]>([]);
  const [multiRingAppend, setMultiRingAppend] = useState(true);
  const [detectedRings, setDetectedRings] = useState<number[][]>([]);
  const [nicsValues, setNicsValues] = useState<ParsedNicsValue[]>([]);
  const [nicsNotice, setNicsNotice] = useState<string | null>(null);
  const [fuzzyView, setFuzzyView] = useState<'heatmap' | 'table'>('heatmap');
  const [highlightedAtoms, setHighlightedAtoms] = useState<number[]>([]);
  const [highlightLabel, setHighlightLabel] = useState<string>('');
  const [cdftMetric, setCdftMetric] = useState<CdftMetric>('dual_descriptor');
  const [show3dCdft, setShow3dCdft] = useState(false);
  const [showCdftLabels, setShowCdftLabels] = useState(false);
  const [exportFmt, setExportFmt] = useState('xyz');
  const [exportedInfo, setExportedInfo] = useState<{
    filename: string;
    exported_path: string;
    size_bytes: number;
    preview: string;
  } | null>(null);
  const [stdout, setStdout] = useState('');
  const [fuzzyRes, setFuzzyRes] = useState<FuzzyResult | null>(null);
  const [cdftEntries, setCdftEntries] = useState<CdftAtomEntry[]>([]);
  const [multipoleRes, setMultipoleRes] = useState<MultipoleResult | null>(null);
  const [fragExpr, setFragExpr] = useState('');
  const [fragPartition, setFragPartition] = useState<'becke' | 'hirshfeld'>('becke');
  const [fragOriginMode, setFragOriginMode] = useState<'centroid' | 'origin'>('centroid');
  const [fragDipoleRes, setFragDipoleRes] = useState<FragmentDipoleResponse | null>(null);
  const [planarityRes, setPlanarityRes] = useState<PlanarityResult | null>(null);
  const [heavyOnly, setHeavyOnly] = useState(true);
  const [espRes, setEspRes] = useState<EspSurfaceResult | null>(null);
  const [espSpacing, setEspSpacing] = useState(0.25);
  const [show3dDipole, setShow3dDipole] = useState(true);
  const [show3dPlanarity, setShow3dPlanarity] = useState(false);
  const [dipoleStyleOpen, setDipoleStyleOpen] = useState(false);
  const [planarityStyleOpen, setPlanarityStyleOpen] = useState(false);
  const [dipoleStyle, setDipoleStyle] = useState<DipoleArrowStyleConfig>(DEFAULT_DIPOLE_STYLE);
  const [fragDipoleOverrides, setFragDipoleOverrides] = useState<
    Record<
      string,
      {
        visible?: boolean;
        color?: string;
        scale?: number;
        shaftRadius?: number;
        headRadius?: number;
        headLengthRatio?: number;
        showLabel?: boolean;
      }
    >
  >({});
  const FRAG_DIPOLE_PALETTE = ['#06b6d4', '#ec4899', '#8b5cf6', '#10b981', '#eab308', '#f97316'];
  const [planarityStyle, setPlanarityStyle] = useState<PlanarityVisualConfig>(DEFAULT_PLANARITY_VISUAL);
  const [reuseBanner, setReuseBanner] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { nextSignal, abort: abortPending } = useAbortableRequest();

  // Auto-ingest reused JSON artifact loaded from Export Hub (zero recomputation!)
  useEffect(() => {
    if (!reusedPayload) return;
    const { kind, data, source_name } = reusedPayload;
    if (kind === 'planarity_json') {
      const pl = data.planarity || data;
      setPlanarityRes(pl as PlanarityResult);
      setShow3dPlanarity(true);
      if (typeof data.heavy_only === 'boolean') setHeavyOnly(data.heavy_only);
    } else if (kind === 'multipole_json') {
      setMultipoleRes(data as MultipoleResult);
      setShow3dDipole(true);
    } else if (kind === 'fragment_dipole_json') {
      setFragDipoleRes(data as FragmentDipoleResponse);
      setShow3dDipole(true);
    } else if (kind === 'esp_surface_json') {
      setEspRes(data as EspSurfaceResult);
    } else if (kind === 'aim_json' && Array.isArray(data.critical_points)) {
      setCps(data.critical_points as CriticalPoint[]);
      if (Array.isArray(data.bond_paths)) {
        setBondPaths(data.bond_paths as AimBondPath[]);
      }
    }
    setReuseBanner(`已直接复用历史结果：${source_name}（零重算，已同步载入图表与 3D 视口）`);
    const t = window.setTimeout(() => setReuseBanner(null), 5000);
    onReusedPayloadConsumed?.();
    return () => window.clearTimeout(t);
  }, [reusedPayload, onReusedPayloadConsumed]);

  const handleExportPlanarityVmdScript = () => {
    const autoMax =
      planarityRes && planarityRes.atom_deviations.length > 0
        ? Math.max(0.5, ...planarityRes.atom_deviations.map((d) => Math.abs(d.deviation_angstrom)))
        : 2.0;
    const lim = planarityStyle.autoLimit ? autoMax : Math.max(0.05, planarityStyle.limitAngstrom);
    const stem = (inspection?.file_name || 'molecule').replace(/\.[^.]+$/, '');
    const vmdScript = [
      '# WaveCraft MPP/SDP Planarity Publication VMD Script',
      `# Workflow: load ${stem}.pqr (generated by Multiwfn 26 -> 3 -> export pqr) in VMD, then: source ${stem}_mpp.vmd`,
      'set molid [molinfo top]',
      'if {$molid == -1} {',
      `    puts "Please load ${stem}.pqr into VMD first!"`,
      '    return',
      '}',
      'mol delrep all $molid',
      'mol representation CPK 1.0 0.3 24 24',
      'mol color Charge',
      'mol selection all',
      'mol material Opaque',
      'mol addrep $molid',
      `mol scaleminmax 0 $molid -${lim.toFixed(3)} ${lim.toFixed(3)}`,
      'color scale method BWR',
      'color Display Background white',
      'material change ambient Opaque 0.08',
      'material change mirror Opaque 0.0',
      'material change outline Opaque 4.0',
      'material change outlinewidth Opaque 0.5',
      'light 3 on',
      'display update',
      `puts "MPP/SDP BWR range applied: -${lim.toFixed(3)} to +${lim.toFixed(3)} Angstrom"`,
    ].join('\n');
    const blob = new Blob([vmdScript + '\n'], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${stem}_mpp.vmd`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const runFragmentDipole = async () => {
    if (!inspection?.file_path) return;
    const fragments = fragExpr
      .split(/[;；\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (fragments.length === 0) {
      setError('请先填写片段原子范围（用分号分隔多个片段，例如: 1-12; 13-25）');
      return;
    }
    const signal = nextSignal();
    setBusy(true);
    setError(null);
    try {
      const res = await api.calculateFragmentMultipole(
        {
          file_path: inspection.file_path,
          fragments,
          partition: fragPartition,
          origin_mode: fragOriginMode,
        },
        signal
      );
      if (signal.aborted) return;
      setFragDipoleRes(res);
      setShow3dDipole(true);
      setStdout(res.stdout);
    } catch (e: unknown) {
      if (signal.aborted || isAbortError(e)) return;
      setError(getErrorMessage(e) || '片段偶极矩计算失败');
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };

  const runPlanarity = async () => {
    if (!inspection?.file_path) return;
    const signal = nextSignal();
    setBusy(true);
    setError(null);
    try {
      const res = await api.calculatePlanarity(inspection.file_path, heavyOnly, signal);
      if (signal.aborted) return;
      setPlanarityRes(res.planarity);
      setStdout(res.stdout);
    } catch (e: unknown) {
      if (signal.aborted || isAbortError(e)) return;
      setError(getErrorMessage(e) || 'MPP/SDP 平面性分析失败');
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };

  const runEspSurface = async () => {
    if (!inspection?.file_path) return;
    const signal = nextSignal();
    setBusy(true);
    setError(null);
    try {
      const res = await api.calculateEspSurface(inspection.file_path, espSpacing, signal);
      if (signal.aborted) return;
      setEspRes(res.esp);
      setStdout(res.stdout);
    } catch (e: unknown) {
      if (signal.aborted || isAbortError(e)) return;
      setError(getErrorMessage(e) || 'ESP 分子表面分析失败');
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };

  const memoDipoleVector = useMemo(
    () =>
      show3dDipole && multipoleRes?.dipole_xyz_debye
        ? {
            x: multipoleRes.dipole_xyz_debye[0],
            y: multipoleRes.dipole_xyz_debye[1],
            z: multipoleRes.dipole_xyz_debye[2],
            total: multipoleRes.dipole_debye ?? undefined,
          }
        : null,
    [show3dDipole, multipoleRes]
  );

  const memoFragmentDipoles = useMemo(
    () =>
      show3dDipole && fragDipoleRes
        ? fragDipoleRes.fragments
            .filter((f) => f.dipole_xyz_debye)
            .map((f, idx) => {
              const ov = fragDipoleOverrides[f.label] || {};
              return {
                label: f.label,
                x: f.dipole_xyz_debye![0],
                y: f.dipole_xyz_debye![1],
                z: f.dipole_xyz_debye![2],
                total: f.dipole_debye ?? undefined,
                origin: f.origin_angstrom,
                color: ov.color ?? FRAG_DIPOLE_PALETTE[idx % FRAG_DIPOLE_PALETTE.length],
                visible: ov.visible,
                scale: ov.scale,
                shaftRadius: ov.shaftRadius,
                headRadius: ov.headRadius,
                headLengthRatio: ov.headLengthRatio,
                showLabel: ov.showLabel,
              };
            })
        : undefined,
    [show3dDipole, fragDipoleRes, fragDipoleOverrides]
  );

  const runFuzzy = async () => {
    if (!inspection?.file_path) return;
    const signal = nextSignal();
    setBusy(true);
    setError(null);
    try {
      const res = await api.calculateFuzzy(inspection.file_path, 'li_di', signal);
      if (signal.aborted) return;
      setFuzzyRes(res.fuzzy);
      setStdout(res.stdout);
    } catch (e: unknown) {
      if (signal.aborted || isAbortError(e)) return;
      setError(getErrorMessage(e) || 'Fuzzy 原子空间分析失败');
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };

  const prevMolPathRef = useRef<string | null>(null);
  useEffect(() => {
    const cur = inspection?.file_path || null;
    if (prevMolPathRef.current && prevMolPathRef.current !== cur) {
      abortPending();
      setBusy(false);
      setCps([]);
      setBondPaths([]);
      setAromRes(null);
      setAromaticRings([]);
      setDetectedRings([]);
      setNicsValues([]);
      setNicsNotice(null);
      setEspRes(null);
      setExportedInfo(null);
      setFuzzyRes(null);
      setCdftEntries([]);
      setShow3dCdft(false);
      setHighlightedAtoms([]);
      setHighlightLabel('');
      setMultipoleRes(null);
      setFragDipoleRes(null);
      setPlanarityRes(null);
      setShow3dPlanarity(false);
    }
    prevMolPathRef.current = cur;
  }, [inspection?.file_path]);

  const cdftOverlay = useMemo<AtomScalarOverlay | null>(() => {
    if (!show3dCdft || cdftEntries.length === 0) return null;
    const vals: { atom_index: number; value: number }[] = [];
    for (const e of cdftEntries) {
      const v =
        cdftMetric === 'f_plus'
          ? e.f_plus
          : cdftMetric === 'f_minus'
            ? e.f_minus
            : cdftMetric === 'f_zero'
              ? e.f_zero
              : e.dual_descriptor;
      if (typeof v === 'number' && Number.isFinite(v)) {
        vals.push({ atom_index: e.index, value: v });
      }
    }
    if (vals.length === 0) return null;
    const nums = vals.map((v) => v.value);
    const min = Math.min(...nums);
    const max = Math.max(...nums);
    if (cdftMetric === 'dual_descriptor') {
      return {
        title: 'CDFT 双描述符 Δf',
        unit: 'f⁺ − f⁻',
        mode: 'diverging',
        values: vals,
        min,
        max,
        negLabel: '亲电进攻 (f⁻)',
        posLabel: '亲核进攻 (f⁺)',
        showValues: showCdftLabels,
      };
    }
    if (cdftMetric === 'f_plus') {
      return {
        title: 'Fukui 函数 f⁺',
        unit: '亲核位点',
        mode: 'f_plus',
        values: vals,
        min: Math.min(0, min),
        max: Math.max(0.01, max),
        posLabel: '强亲核进攻',
        showValues: showCdftLabels,
      };
    }
    if (cdftMetric === 'f_minus') {
      return {
        title: 'Fukui 函数 f⁻',
        unit: '亲电位点',
        mode: 'f_minus',
        values: vals,
        min: Math.min(0, min),
        max: Math.max(0.01, max),
        negLabel: '强亲电进攻',
        showValues: showCdftLabels,
      };
    }
    return {
      title: 'Fukui 函数 f⁰',
      unit: '自由基位点',
      mode: 'f_zero',
      values: vals,
      min: Math.min(0, min),
      max: Math.max(0.01, max),
      posLabel: '强自由基反应',
      showValues: showCdftLabels,
    };
  }, [show3dCdft, cdftEntries, cdftMetric, showCdftLabels]);

  const runCdftAndMultipole = async () => {
    if (!inspection?.file_path) return;
    const signal = nextSignal();
    setBusy(true);
    setError(null);
    try {
      const [cRes, mRes] = await Promise.all([
        api.calculateCdft(inspection.file_path, 'ow_fukui', signal),
        api.calculateMultipole(inspection.file_path, signal),
      ]);
      if (signal.aborted) return;
      setCdftEntries(cRes.entries);
      if (cRes.entries.length > 0) {
        setShow3dCdft(true);
        setShow3dPlanarity(false);
      }
      setMultipoleRes(mRes.multipole);
      setStdout(cRes.stdout + '\n\n' + mRes.stdout);
    } catch (e: unknown) {
      if (signal.aborted || isAbortError(e)) return;
      setError(getErrorMessage(e) || 'CDFT / 电多极矩分析失败');
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };

  const runAim = async () => {
    if (!inspection?.file_path) return;
    const signal = nextSignal();
    setBusy(true);
    setError(null);
    try {
      const res = await api.calculateAim(inspection.file_path, signal);
      if (signal.aborted) return;
      setCps(res.critical_points);
      setBondPaths(res.bond_paths || []);
      setShowAimPaths(true);
      setStdout(res.stdout);
    } catch (e: unknown) {
      if (signal.aborted || isAbortError(e)) return;
      setError(getErrorMessage(e) || 'AIM 拓扑分析失败');
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };

  const runAromaticity = async () => {
    if (!inspection?.file_path) return;
    if (!ringAtoms.trim()) {
      setError('请先填写环原子序号（例如苯环输入 1,2,3,4,5,6；Shannon 指数请填写环上 BCP 临界点序号）');
      return;
    }
    const signal = nextSignal();
    setBusy(true);
    setError(null);
    try {
      const res = await api.calculateAromaticity(
        inspection.file_path,
        aromMethod,
        ringAtoms.trim(),
        signal
      );
      if (signal.aborted) return;
      setAromRes(res.aromaticity);
      setStdout(res.stdout);
      // Add 3D shaded ring overlay for atom-based indices
      if (aromMethod !== 'Shannon') {
        const parsedIdx = ringAtoms
          .split(/[,\s，;]+/)
          .map((s) => parseInt(s.trim(), 10))
          .filter((n) => Number.isFinite(n) && n >= 1);
        const ar = res.aromaticity;
        const val =
          aromMethod === 'HOMA'
            ? ar.homa
            : aromMethod === 'Bird'
              ? ar.bird
              : aromMethod === 'PDI'
                ? ar.pdi
                : aromMethod === 'FLU'
                  ? ar.flu
                  : aromMethod === 'MCI'
                    ? ar.mci
                    : null;
        if (parsedIdx.length >= 3 && typeof val === 'number' && Number.isFinite(val)) {
          const ringKey = [...parsedIdx].sort((a, b) => a - b).join(',');
          const newRing: AromaticRingOverlay = {
            atomIndices: parsedIdx,
            method: aromMethod,
            value: val,
            label: `${aromMethod} = ${val.toFixed(3)}`,
          };
          setAromaticRings((prev) => {
            if (!multiRingAppend) return [newRing];
            const filtered = prev.filter(
              (r) => [...r.atomIndices].sort((a, b) => a - b).join(',') !== ringKey,
            );
            return [...filtered, newRing];
          });
          setShowAromaticRings(true);
        }
      }
    } catch (e: unknown) {
      if (signal.aborted || isAbortError(e)) return;
      setError(getErrorMessage(e) || '芳香性计算失败');
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };

  const runExport = async () => {
    if (!inspection) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.exportStructure(inspection.file_path, exportFmt);
      setExportedInfo(res);
    } catch (e: unknown) {
      setError(getErrorMessage(e) || '文件导出失败');
    } finally {
      setBusy(false);
    }
  };

  return {
    inspection,
    cps,
    setCps,
    bondPaths,
    showAimPaths,
    setShowAimPaths,
    aromMethod,
    setAromMethod,
    ringAtoms,
    setRingAtoms,
    aromRes,
    aromaticRings,
    setAromaticRings,
    showAromaticRings,
    setShowAromaticRings,
    aromCompareItems,
    setAromCompareItems,
    multiRingAppend,
    setMultiRingAppend,
    detectedRings,
    setDetectedRings,
    nicsValues,
    setNicsValues,
    nicsNotice,
    setNicsNotice,
    fuzzyView,
    setFuzzyView,
    highlightedAtoms,
    setHighlightedAtoms,
    highlightLabel,
    setHighlightLabel,
    cdftMetric,
    setCdftMetric,
    show3dCdft,
    setShow3dCdft,
    showCdftLabels,
    setShowCdftLabels,
    exportFmt,
    setExportFmt,
    exportedInfo,
    stdout,
    setStdout,
    fuzzyRes,
    cdftEntries,
    multipoleRes,
    fragExpr,
    setFragExpr,
    fragPartition,
    setFragPartition,
    fragOriginMode,
    setFragOriginMode,
    fragDipoleRes,
    planarityRes,
    heavyOnly,
    setHeavyOnly,
    espRes,
    espSpacing,
    setEspSpacing,
    show3dDipole,
    setShow3dDipole,
    show3dPlanarity,
    setShow3dPlanarity,
    dipoleStyleOpen,
    setDipoleStyleOpen,
    planarityStyleOpen,
    setPlanarityStyleOpen,
    dipoleStyle,
    setDipoleStyle,
    fragDipoleOverrides,
    setFragDipoleOverrides,
    FRAG_DIPOLE_PALETTE,
    planarityStyle,
    setPlanarityStyle,
    reuseBanner,
    busy,
    error,
    setError,
    abortPending,
    handleExportPlanarityVmdScript,
    runFragmentDipole,
    runPlanarity,
    runEspSurface,
    memoDipoleVector,
    memoFragmentDipoles,
    runFuzzy,
    cdftOverlay,
    runCdftAndMultipole,
    runAim,
    runAromaticity,
    runExport,
  };
}

export type AdvancedToolsController = ReturnType<typeof useAdvancedToolsController>;
