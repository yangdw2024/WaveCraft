import { getErrorMessage } from '../utils/error';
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
import { api } from '../api/client';
import { autoSplitFragmentExpr } from '../utils/fragments';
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
} from '../types/quantum';
import {
  DEFAULT_DIPOLE_STYLE,
  DEFAULT_PLANARITY_VISUAL,
  Molecule3DCanvas,
  type DipoleArrowStyleConfig,
  type PlanarityVisualConfig,
} from '../components/Molecule3DCanvas';
import { FuzzyDiHeatmap } from '../components/FuzzyDiHeatmap';
import { AimBcpScatterChart, CdftBarChart, MultiMolMetricBarChart, type ComparisonBarItem } from '../components/MiniCharts';
import { ExcitedStatePanel } from '../components/ExcitedStatePanel';
import { PbcBandDosPanel } from '../components/PbcBandDosPanel';
import { ElectronicCouplingPanel } from '../components/ElectronicCouplingPanel';
import { EnergyProfilePanel } from '../components/EnergyProfilePanel';
import {
  buildGaussianNicsGjf,
  buildOrcaNicsInp,
  computeRingNicsPoints,
  detectMolecularRings,
  parseGaussianNicsLog,
  type ParsedNicsValue,
} from '../utils/nics';
import { FloatingPlotCard } from '../components/FloatingPlotCard';
import { ExportToolbar } from '../components/ExportToolbar';
import { ExpandableConsole } from '../components/ExpandableConsole';
import { Tooltip } from '../components/Tooltip';
import { ResizableSplitPane } from '../components/ResizableSplitPane';
import { ResizablePanel } from '../components/ResizablePanel';
import { CapabilityNotice } from '../components/CapabilityNotice';

export const AdvancedToolsWorkspace: React.FC<{
  inspection: MoleculeInspection | null;
  reusedPayload?: ReusedAnalysisPayload | null;
  onReusedPayloadConsumed?: () => void;
}> = ({ inspection, reusedPayload, onReusedPayloadConsumed }) => {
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
  const [browsingBatchDir, setBrowsingBatchDir] = useState(false);
  const [batchScanDir, setBatchScanDir] = useState('');
  const [batchRecursive, setBatchRecursive] = useState(false);
  const [batchPathsText, setBatchPathsText] = useState(
    '/path/to/mol01.fchk\n/path/to/mol02.fchk\n/path/to/mol03.fchk'
  );
  const [batchIncludeDipole, setBatchIncludeDipole] = useState(true);
  const [batchIncludeMpp, setBatchIncludeMpp] = useState(true);
  const [batchIncludeEsp, setBatchIncludeEsp] = useState(false);
  const [batchConcurrency, setBatchConcurrency] = useState(2);
  const [batchJobId, setBatchJobId] = useState<string | null>(null);
  const [batchJobStatus, setBatchJobStatus] = useState<string>('');
  const [batchSnapshots, setBatchSnapshots] = useState<BatchJobSnapshot[]>([]);
  const [persistedBatchJobs, setPersistedBatchJobs] = useState<BatchJobRecord[]>([]);
  const [batchNotice, setBatchNotice] = useState<string | null>(null);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number; succeeded: number; failed: number }>({
    done: 0,
    total: 0,
    succeeded: 0,
    failed: 0,
  });
  const [batchRows, setBatchRows] = useState<
    (BatchWorkflowRow & { status?: string; error?: string | null; duration_ms?: number })[]
  >([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPersistedJobIntoUi = (job: BatchJobRecord) => {
    setBatchJobId(job.job_id);
    setBatchJobStatus(job.status);
    setBatchRows(job.rows);
    setBatchSnapshots(job.snapshots || []);
    setBatchProgress({
      done: job.done,
      total: job.total,
      succeeded: job.succeeded,
      failed: job.failed,
    });
    setBatchPathsText(job.rows.map((r) => r.file_path).join('\n'));
    if (job.include_dipole !== undefined) setBatchIncludeDipole(job.include_dipole);
    if (job.include_mpp !== undefined) setBatchIncludeMpp(job.include_mpp);
    if (job.include_esp !== undefined) setBatchIncludeEsp(job.include_esp);
    setBatchConcurrency(job.concurrency || 2);
  };

  // Restore persisted queue state on startup so restarting WaveCraft never loses batch jobs!
  useEffect(() => {
    api
      .listBatchJobs()
      .then((res) => {
        const list = res.jobs || [];
        setPersistedBatchJobs(list);
        if (list.length > 0 && !batchJobId) {
          loadPersistedJobIntoUi(list[0]);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!batchJobId || batchJobStatus !== 'running') return;
    const timer = window.setInterval(async () => {
      try {
        const snap = await api.getBatchJob(batchJobId);
        setBatchRows(snap.rows);
        setBatchJobStatus(snap.status);
        setBatchSnapshots(snap.snapshots || []);
        setBatchProgress({
          done: snap.done,
          total: snap.total,
          succeeded: snap.succeeded,
          failed: snap.failed,
        });
        if (snap.status !== 'running') {
          setBusy(false);
          api.listBatchJobs().then((r) => setPersistedBatchJobs(r.jobs || [])).catch(() => {});
        }
      } catch {
        // transient poll error
      }
    }, 900);
    return () => window.clearInterval(timer);
  }, [batchJobId, batchJobStatus]);

  const handleRollbackBatch = async (
    mode: 'reset_failed' | 'reset_all' | 'restore_snapshot',
    snapshotIndex?: number
  ) => {
    if (!batchJobId) return;
    setError(null);
    try {
      const updated = await api.rollbackBatchJob(batchJobId, mode, snapshotIndex);
      loadPersistedJobIntoUi(updated);
      setBatchNotice(
        mode === 'reset_all'
          ? '已回滚队列全部条目至初始待运行状态（回滚前自动保存了备份快照）'
          : mode === 'restore_snapshot'
            ? `已回滚恢复至历史快照 #${(snapshotIndex ?? 0) + 1}`
            : '已将失败/跳过项回滚重置为 pending，可随时断点续跑'
      );
      setTimeout(() => setBatchNotice(null), 4000);
      api.listBatchJobs().then((r) => setPersistedBatchJobs(r.jobs || [])).catch(() => {});
    } catch (e: unknown) {
      setError(getErrorMessage(e) || '队列状态回滚失败');
    }
  };

  const handleExportBatchWorkflowScript = (fmt: 'py' | 'sh' | 'bat' | 'json') => {
    const filePaths = batchPathsText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (filePaths.length === 0) return;

    let content = '';
    let filename = `wavecraft_batch_workflow.${fmt}`;
    if (fmt === 'json') {
      content = JSON.stringify(
        {
          version: 1,
          exported_at: new Date().toISOString(),
          include_dipole: batchIncludeDipole,
          include_mpp: batchIncludeMpp,
          include_esp: batchIncludeEsp,
          concurrency: batchConcurrency,
          file_paths: filePaths,
          rows: batchRows,
        },
        null,
        2
      );
      filename = 'wavecraft_batch_queue_state.json';
    } else if (fmt === 'py') {
      const pyFiles = JSON.stringify(filePaths, null, 2);
      content = `#!/usr/bin/env python3
"""WaveCraft Reproducible Multiwfn Batch Workflow Script"""
import os, subprocess, sys
from pathlib import Path

MULTIWFN = os.environ.get("MULTIWFN_BIN", "Multiwfn")
FILES = ${pyFiles}

def run_mwfn(f: str, cmds: list[str], tag: str):
    p = subprocess.run([MULTIWFN, f], input="\\n".join(cmds) + "\\n", text=True, capture_output=True)
    out_log = Path(f).with_suffix(f".{tag}.mwfn.log")
    out_log.write_text(p.stdout, encoding="utf-8", errors="replace")
    print(f"[{tag}] {Path(f).name}: exit={p.returncode} -> {out_log.name}")

for fp in FILES:
    if not Path(fp).is_file():
        print(f"[SKIP] Not found: {fp}")
        continue
${batchIncludeDipole ? '    run_mwfn(fp, ["300", "5", "0", "q"], "dipole")\n' : ''}${batchIncludeMpp ? '    run_mwfn(fp, ["200", "21", "a", "q"], "mpp")\n' : ''}${batchIncludeEsp ? '    run_mwfn(fp, ["12", "3", "0.35", "0", "-1", "q"], "esp")\n' : ''}print("Batch workflow completed.")
`;
    } else if (fmt === 'sh') {
      const bashArr = filePaths.map((f) => `  "${f.replace(/"/g, '\\"')}"`).join('\n');
      content = `#!/bin/bash
# WaveCraft Reproducible Multiwfn Batch Workflow (Linux / HPC)
set -e
MULTIWFN="\${MULTIWFN_BIN:-Multiwfn}"
FILES=(
${bashArr}
)
for fp in "\${FILES[@]}"; do
  echo "=== Processing: $fp ==="
${batchIncludeDipole ? '  printf "300\\n5\\n0\\nq\\n" | "$MULTIWFN" "$fp" > "${fp}.dipole.log"\n' : ''}${batchIncludeMpp ? '  printf "200\\n21\\na\\nq\\n" | "$MULTIWFN" "$fp" > "${fp}.mpp.log"\n' : ''}${batchIncludeEsp ? '  printf "12\\n3\\n0.35\\n0\\n-1\\nq\\n" | "$MULTIWFN" "$fp" > "${fp}.esp.log"\n' : ''}done
echo "All molecules completed."
`;
    } else {
      const lines = [
        '@echo off',
        'chcp 65001 >nul',
        'setlocal enabledelayedexpansion',
        'if "%MULTIWFN_BIN%"=="" set "MULTIWFN_BIN=Multiwfn.exe"',
        ...filePaths.flatMap((fp) => {
          const safe = fp.replace(/"/g, '');
          const blk = [`echo === Processing: ${safe} ===`];
          if (batchIncludeDipole) blk.push(`(echo 300& echo 5& echo 0& echo q) | "%MULTIWFN_BIN%" "${safe}" > "${safe}.dipole.log"`);
          if (batchIncludeMpp) blk.push(`(echo 200& echo 21& echo a& echo q) | "%MULTIWFN_BIN%" "${safe}" > "${safe}.mpp.log"`);
          if (batchIncludeEsp) blk.push(`(echo 12& echo 3& echo 0.35& echo 0& echo -1& echo q) | "%MULTIWFN_BIN%" "${safe}" > "${safe}.esp.log"`);
          return blk;
        }),
        'echo Batch workflow completed.',
      ];
      content = lines.join('\r\n') + '\r\n';
    }
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportBatchJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (Array.isArray(parsed.file_paths) && parsed.file_paths.length > 0) {
        setBatchPathsText(parsed.file_paths.join('\n'));
      }
      if (typeof parsed.include_dipole === 'boolean') setBatchIncludeDipole(parsed.include_dipole);
      if (typeof parsed.include_mpp === 'boolean') setBatchIncludeMpp(parsed.include_mpp);
      if (typeof parsed.include_esp === 'boolean') setBatchIncludeEsp(parsed.include_esp);
      if (typeof parsed.concurrency === 'number') setBatchConcurrency(parsed.concurrency);
      if (Array.isArray(parsed.rows)) setBatchRows(parsed.rows);
      setBatchNotice('已从 JSON 快照恢复批量队列配置与状态');
      setTimeout(() => setBatchNotice(null), 3500);
    } catch (err: unknown) {
      setError(`导入队列快照失败: ${getErrorMessage(err, '') || 'JSON 格式错误'}`);
    }
  };

  const handleScanBatchDir = async () => {
    if (!batchScanDir.trim()) return;
    setError(null);
    try {
      const res = await api.scanBatchDir({
        dir_path: batchScanDir.trim(),
        recursive: batchRecursive,
      });
      if (res.file_paths.length === 0) {
        setError('指定目录未发现支持的波函数文件 (.fchk/.fch/.wfn/.wfx/.molden/.gbw/.chk)');
        return;
      }
      setBatchPathsText(res.file_paths.join('\n'));
    } catch (e: unknown) {
      setError(getErrorMessage(e) || '目录扫描失败');
    }
  };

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

  const handleBrowseBatchDir = async () => {
    setBrowsingBatchDir(true);
    setError(null);
    try {
      const res = await api.openNativeFolderDialog();
      if (!res.cancelled && res.dir_path) {
        setBatchScanDir(res.dir_path);
      }
    } catch (e: unknown) {
      setError(getErrorMessage(e) || '打开目录选择窗口失败');
    } finally {
      setBrowsingBatchDir(false);
    }
  };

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
    if (!inspection) return;
    const fragments = fragExpr
      .split(/[;；\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (fragments.length === 0) {
      setError('请先填写片段原子范围（用分号分隔多个片段，例如: 1-12; 13-25）');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api.calculateFragmentMultipole({
        file_path: inspection.file_path,
        fragments,
        partition: fragPartition,
        origin_mode: fragOriginMode,
      });
      setFragDipoleRes(res);
      setShow3dDipole(true);
      setStdout(res.stdout);
    } catch (e: unknown) {
      setError(getErrorMessage(e) || '片段偶极矩计算失败');
    } finally {
      setBusy(false);
    }
  };

  const runPlanarity = async () => {
    if (!inspection) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.calculatePlanarity(inspection.file_path, heavyOnly);
      setPlanarityRes(res.planarity);
      setStdout(res.stdout);
    } catch (e: unknown) {
      setError(getErrorMessage(e) || 'MPP/SDP 平面性分析失败');
    } finally {
      setBusy(false);
    }
  };

  const runEspSurface = async () => {
    if (!inspection) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.calculateEspSurface(inspection.file_path, espSpacing);
      setEspRes(res.esp);
      setStdout(res.stdout);
    } catch (e: unknown) {
      setError(getErrorMessage(e) || 'ESP 分子表面分析失败');
    } finally {
      setBusy(false);
    }
  };

  const runBatchWorkflow = async (retryFailedOnly = false) => {
    const file_paths = batchPathsText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (file_paths.length === 0) return;
    const skip_paths = retryFailedOnly
      ? batchRows.filter((r) => r.status === 'done').map((r) => r.file_path)
      : [];
    setBusy(true);
    setError(null);
    try {
      const created = await api.createBatchJob({
        file_paths,
        include_dipole: batchIncludeDipole,
        include_mpp: batchIncludeMpp,
        include_esp: batchIncludeEsp,
        esp_grid_spacing: 0.35,
        concurrency: batchConcurrency,
        skip_paths,
      });
      setBatchJobId(created.job_id);
      setBatchJobStatus('running');
      setBatchProgress({ done: skip_paths.length, total: created.total, succeeded: skip_paths.length, failed: 0 });
      const snap = await api.getBatchJob(created.job_id);
      setBatchRows(snap.rows);
    } catch (e: unknown) {
      setError(getErrorMessage(e) || '提交异步多分子批量队列失败');
      setBusy(false);
    }
  };

  const cancelBatchJob = async () => {
    if (!batchJobId) return;
    try {
      await api.cancelBatchJob(batchJobId);
      setBatchJobStatus('cancelled');
      setBusy(false);
    } catch {
      // ignore
    }
  };

  const runFuzzy = async () => {
    if (!inspection) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.calculateFuzzy(inspection.file_path, 'li_di');
      setFuzzyRes(res.fuzzy);
      setStdout(res.stdout);
    } catch (e: unknown) {
      setError(getErrorMessage(e) || 'Fuzzy 原子空间分析失败');
    } finally {
      setBusy(false);
    }
  };

  const prevMolPathRef = useRef<string | null>(null);
  useEffect(() => {
    const cur = inspection?.file_path || null;
    if (prevMolPathRef.current && prevMolPathRef.current !== cur) {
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
    if (!inspection) return;
    setBusy(true);
    setError(null);
    try {
      const [cRes, mRes] = await Promise.all([
        api.calculateCdft(inspection.file_path, 'ow_fukui'),
        api.calculateMultipole(inspection.file_path),
      ]);
      setCdftEntries(cRes.entries);
      if (cRes.entries.length > 0) {
        setShow3dCdft(true);
        setShow3dPlanarity(false);
      }
      setMultipoleRes(mRes.multipole);
      setStdout(cRes.stdout + '\n\n' + mRes.stdout);
    } catch (e: unknown) {
      setError(getErrorMessage(e) || 'CDFT / 电多极矩分析失败');
    } finally {
      setBusy(false);
    }
  };

  const runAim = async () => {
    if (!inspection) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.calculateAim(inspection.file_path);
      setCps(res.critical_points);
      setBondPaths(res.bond_paths || []);
      setShowAimPaths(true);
      setStdout(res.stdout);
    } catch (e: unknown) {
      setError(getErrorMessage(e) || 'AIM 拓扑分析失败');
    } finally {
      setBusy(false);
    }
  };

  const runAromaticity = async () => {
    if (!inspection) return;
    if (!ringAtoms.trim()) {
      setError('请先填写环原子序号（例如苯环输入 1,2,3,4,5,6；Shannon 指数请填写环上 BCP 临界点序号）');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api.calculateAromaticity(
        inspection.file_path,
        aromMethod,
        ringAtoms.trim()
      );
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
      setError(getErrorMessage(e) || '芳香性计算失败');
    } finally {
      setBusy(false);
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

  return (
    <div className="space-y-4">
      <CapabilityNotice
        inspection={inspection}
        needs={['advanced']}
        title="当前文件不含完整波函数：AIM 拓扑、芳香性、CDFT 等高级波函数分析不可用"
      />
      {reuseBanner && (
        <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{reuseBanner}</span>
        </div>
      )}
      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {error}
        </div>
      )}

      <ResizableSplitPane
        storageKey="aim_topology"
        defaultSplit={58}
        left={
          <div className="space-y-4">
            <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <GitMerge className="w-4 h-4 text-orange-400" />
                <h3 className="text-sm font-bold text-slate-100">
                  AIM QTAIM 临界点拓扑分析
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <ExportToolbar
                  title={`${inspection?.file_name || 'mol'}_aim_cps`}
                  rows={cps}
                  rawText={stdout}
                />
                <button
                  disabled={busy || !inspection}
                  onClick={runAim}
                  className="px-4 py-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                  <span>搜索全部临界点</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 px-1 text-[11px] text-slate-300">
              {(multipoleRes?.dipole_xyz_debye || (fragDipoleRes && fragDipoleRes.fragments.length > 0)) && (
                <>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={show3dDipole}
                      onChange={(e) => setShow3dDipole(e.target.checked)}
                      className="accent-amber-400"
                    />
                    <span>
                      3D 偶极箭头
                      {multipoleRes?.dipole_debye != null ? ` (总 ${multipoleRes.dipole_debye.toFixed(2)} D)` : ''}
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setDipoleStyleOpen(true)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-amber-200 cursor-pointer"
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                    <span>偶极箭头样式</span>
                  </button>
                </>
              )}
              {planarityRes && planarityRes.atom_deviations.length > 0 && (
                <>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={show3dPlanarity}
                      onChange={(e) => {
                        setShow3dPlanarity(e.target.checked);
                        if (e.target.checked) setShow3dCdft(false);
                      }}
                      className="accent-cyan-400"
                    />
                    <span>3D 平面性 BWR 着色 (MPP={planarityRes.mpp_angstrom?.toFixed(3)} Å)</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setPlanarityStyleOpen(true)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 text-cyan-200 cursor-pointer"
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                    <span>平面性 VMD 样式</span>
                  </button>
                </>
              )}
              {bondPaths.length > 0 && (
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showAimPaths}
                    onChange={(e) => setShowAimPaths(e.target.checked)}
                    className="accent-orange-400"
                  />
                  <span>3D AIM 键径 ({bondPaths.length} 条)</span>
                </label>
              )}
              {aromaticRings.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showAromaticRings}
                      onChange={(e) => setShowAromaticRings(e.target.checked)}
                      className="accent-emerald-400"
                    />
                    <span>3D 芳香性环面 ({aromaticRings.length} 环)</span>
                  </label>
                  {aromaticRings.map((r, ri) => (
                    <span key={ri} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 font-mono text-[10px]">
                      {r.label}
                      <button
                        type="button"
                        onClick={() => setAromaticRings((prev) => prev.filter((_, idx) => idx !== ri))}
                        className="hover:text-rose-300 cursor-pointer"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                  {aromaticRings.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setAromaticRings([])}
                      className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-400 hover:text-rose-300 text-[10px] cursor-pointer"
                    >
                      清空环面
                    </button>
                  )}
                </div>
              )}
              {cdftEntries.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={show3dCdft}
                      onChange={(e) => {
                        setShow3dCdft(e.target.checked);
                        if (e.target.checked) setShow3dPlanarity(false);
                      }}
                      className="accent-violet-400"
                    />
                    <span>3D CDFT 着色</span>
                  </label>
                  {show3dCdft && (
                    <>
                      {(
                        [
                          ['dual_descriptor', 'Δf'],
                          ['f_plus', 'f⁺'],
                          ['f_minus', 'f⁻'],
                          ['f_zero', 'f⁰'],
                        ] as [CdftMetric, string][]
                      ).map(([k, lbl]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setCdftMetric(k)}
                          className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold cursor-pointer ${
                            cdftMetric === k
                              ? 'bg-violet-500/25 border-violet-400/60 text-violet-100'
                              : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setShowCdftLabels((v) => !v)}
                        className={`px-2 py-0.5 rounded-md border text-[10.5px] cursor-pointer ${
                          showCdftLabels
                            ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                            : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        数值: {showCdftLabels ? '开' : '关'}
                      </button>
                    </>
                  )}
                </div>
              )}
              {highlightedAtoms.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setHighlightedAtoms([]);
                    setHighlightLabel('');
                  }}
                  className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/40 text-amber-200 cursor-pointer"
                >
                  清除高亮 ({highlightLabel})
                </button>
              )}
            </div>

            <FloatingPlotCard
              open={dipoleStyleOpen}
              title="3D 偶极矩箭头可视化参数"
              subtitle="拖动标题栏移动 · 实时预览"
              storageKey="dipole_style_card"
              onClose={() => setDipoleStyleOpen(false)}
              onReset={() => {
                setDipoleStyle(DEFAULT_DIPOLE_STYLE);
                setFragDipoleOverrides({});
              }}
            >
                <div className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-3 text-xs">
                  <label className="space-y-1">
                    <span className="text-slate-400 block">总偶极箭头颜色</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={dipoleStyle.color}
                        onChange={(e) => setDipoleStyle((s) => ({ ...s, color: e.target.value }))}
                        className="w-8 h-7 rounded bg-transparent cursor-pointer border border-slate-700"
                      />
                      <span className="font-mono text-slate-200">{dipoleStyle.color}</span>
                    </div>
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400 block">长度缩放 ({dipoleStyle.scale.toFixed(2)}×)</span>
                    <input
                      type="range"
                      min={0.3}
                      max={2.5}
                      step={0.05}
                      value={dipoleStyle.scale}
                      onChange={(e) => setDipoleStyle((s) => ({ ...s, scale: Number(e.target.value) }))}
                      className="w-full accent-amber-400"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400 block">箭杆半径 ({dipoleStyle.shaftRadius.toFixed(2)})</span>
                    <input
                      type="range"
                      min={0.04}
                      max={0.28}
                      step={0.01}
                      value={dipoleStyle.shaftRadius}
                      onChange={(e) => setDipoleStyle((s) => ({ ...s, shaftRadius: Number(e.target.value) }))}
                      className="w-full accent-amber-400"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400 block">箭头锥体半径 ({dipoleStyle.headRadius.toFixed(2)})</span>
                    <input
                      type="range"
                      min={0.12}
                      max={0.55}
                      step={0.02}
                      value={dipoleStyle.headRadius}
                      onChange={(e) => setDipoleStyle((s) => ({ ...s, headRadius: Number(e.target.value) }))}
                      className="w-full accent-amber-400"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400 block">箭头长度占比 ({Math.round(dipoleStyle.headLengthRatio * 100)}%)</span>
                    <input
                      type="range"
                      min={0.14}
                      max={0.45}
                      step={0.02}
                      value={dipoleStyle.headLengthRatio}
                      onChange={(e) => setDipoleStyle((s) => ({ ...s, headLengthRatio: Number(e.target.value) }))}
                      className="w-full accent-amber-400"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400 block">总偶极起点</span>
                    <select
                      value={dipoleStyle.originMode}
                      onChange={(e) =>
                        setDipoleStyle((s) => ({ ...s, originMode: e.target.value as 'centroid' | 'origin' }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-slate-100"
                    >
                      <option value="centroid">分子几何中心（推荐）</option>
                      <option value="origin">笛卡尔坐标原点 (0,0,0)</option>
                    </select>
                  </label>
                </div>
                <div className="flex flex-wrap items-center gap-4 pt-3 mt-3 border-t border-slate-800 text-xs text-slate-200">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dipoleStyle.showLabel}
                      onChange={(e) => setDipoleStyle((s) => ({ ...s, showLabel: e.target.checked }))}
                      className="accent-amber-400"
                    />
                    <span>显示 Debye 数值角标</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dipoleStyle.showComponents}
                      onChange={(e) => setDipoleStyle((s) => ({ ...s, showComponents: e.target.checked }))}
                      className="accent-amber-400"
                    />
                    <span>叠加 X/Y/Z 分量箭头</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dipoleStyle.showFragments}
                      onChange={(e) => setDipoleStyle((s) => ({ ...s, showFragments: e.target.checked }))}
                      className="accent-cyan-400"
                    />
                    <span>显示片段偶极箭头</span>
                  </label>
                </div>
                {fragDipoleRes && fragDipoleRes.fragments.length > 0 && (
                  <div className="pt-3 mt-3 border-t border-slate-800 space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-cyan-300">各片段独立样式（颜色 / 长度 / 粗细 / 文字）</span>
                      <button
                        type="button"
                        onClick={() => setFragDipoleOverrides({})}
                        className="text-slate-400 hover:text-slate-200 underline cursor-pointer"
                      >
                        重置全部片段
                      </button>
                    </div>
                    <div className="space-y-2 max-h-[240px] overflow-y-auto pr-1">
                      {fragDipoleRes.fragments.map((f, idx) => {
                        const ov = fragDipoleOverrides[f.label] || {};
                        const defaultCol = FRAG_DIPOLE_PALETTE[idx % FRAG_DIPOLE_PALETTE.length];
                        const effCol = ov.color ?? defaultCol;
                        const effVisible = ov.visible !== false;
                        const effLabel = ov.showLabel !== undefined ? ov.showLabel : dipoleStyle.showLabel;
                        const effScale = ov.scale ?? dipoleStyle.scale;
                        const effShaft = ov.shaftRadius ?? Number((dipoleStyle.shaftRadius * 0.85).toFixed(2));
                        const effHead = ov.headRadius ?? Number((dipoleStyle.headRadius * 0.85).toFixed(2));
                        const updateOv = (patch: Partial<typeof ov>) =>
                          setFragDipoleOverrides((prev) => ({
                            ...prev,
                            [f.label]: { ...(prev[f.label] || {}), ...patch },
                          }));
                        return (
                          <div
                            key={f.label}
                            className="rounded-lg bg-slate-950/80 border border-slate-800 p-2 space-y-1.5 text-[11px]"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={effVisible}
                                  onChange={(e) => updateOv({ visible: e.target.checked })}
                                  className="accent-cyan-400"
                                  title="显示/隐藏该片段箭头"
                                />
                                <input
                                  type="color"
                                  value={effCol}
                                  onChange={(e) => updateOv({ color: e.target.value })}
                                  className="w-6 h-5 rounded bg-transparent cursor-pointer border border-slate-700"
                                  title="该片段箭头颜色"
                                />
                                <span className="font-semibold text-slate-200">{f.label}</span>
                                <span className="text-slate-500 font-mono">
                                  ({f.atom_expr}) · {(f.dipole_debye ?? 0).toFixed(2)} D
                                </span>
                              </div>
                              <label className="flex items-center gap-1 cursor-pointer text-slate-300">
                                <input
                                  type="checkbox"
                                  checked={effLabel}
                                  onChange={(e) => updateOv({ showLabel: e.target.checked })}
                                  className="accent-cyan-400"
                                />
                                <span>文字角标</span>
                              </label>
                            </div>
                            <div className="grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-2">
                              <label className="space-y-0.5">
                                <span className="text-slate-400 block">长度 ({effScale.toFixed(2)}×)</span>
                                <input
                                  type="range"
                                  min={0.3}
                                  max={3.0}
                                  step={0.05}
                                  value={effScale}
                                  onChange={(e) => updateOv({ scale: Number(e.target.value) })}
                                  className="w-full accent-cyan-400"
                                />
                              </label>
                              <label className="space-y-0.5">
                                <span className="text-slate-400 block">箭杆 ({effShaft.toFixed(2)})</span>
                                <input
                                  type="range"
                                  min={0.04}
                                  max={0.28}
                                  step={0.01}
                                  value={effShaft}
                                  onChange={(e) => updateOv({ shaftRadius: Number(e.target.value) })}
                                  className="w-full accent-cyan-400"
                                />
                              </label>
                              <label className="space-y-0.5">
                                <span className="text-slate-400 block">箭头 ({effHead.toFixed(2)})</span>
                                <input
                                  type="range"
                                  min={0.12}
                                  max={0.55}
                                  step={0.02}
                                  value={effHead}
                                  onChange={(e) => updateOv({ headRadius: Number(e.target.value) })}
                                  className="w-full accent-cyan-400"
                                />
                              </label>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </FloatingPlotCard>

            <FloatingPlotCard
              open={planarityStyleOpen}
              title="平面性 (MPP/SDP) VMD 出版级着色参数"
              subtitle="参考 CPK + BWR + 轮廓描边工作流"
              storageKey="planarity_style_card"
              onClose={() => setPlanarityStyleOpen(false)}
              onReset={() => setPlanarityStyle(DEFAULT_PLANARITY_VISUAL)}
            >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer pt-4">
                    <input
                      type="checkbox"
                      checked={planarityStyle.autoLimit}
                      onChange={(e) => setPlanarityStyle((s) => ({ ...s, autoLimit: e.target.checked }))}
                      className="accent-cyan-400"
                    />
                    <span>自动对称色标范围 (±max|d_s|)</span>
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400 block">
                      手动色标上限 (±{planarityStyle.limitAngstrom.toFixed(2)} Å)
                    </span>
                    <input
                      type="number"
                      min={0.1}
                      max={15}
                      step={0.1}
                      disabled={planarityStyle.autoLimit}
                      value={planarityStyle.limitAngstrom}
                      onChange={(e) =>
                        setPlanarityStyle((s) => ({ ...s, limitAngstrom: Math.max(0.1, Number(e.target.value) || 2.0) }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 font-mono text-slate-100 disabled:opacity-40"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400 block">拟合平面透明度 ({Math.round(planarityStyle.planeOpacity * 100)}%)</span>
                    <input
                      type="range"
                      min={0.05}
                      max={0.65}
                      step={0.03}
                      value={planarityStyle.planeOpacity}
                      onChange={(e) => setPlanarityStyle((s) => ({ ...s, planeOpacity: Number(e.target.value) }))}
                      className="w-full accent-cyan-400"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400 block">拟合平面颜色</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={planarityStyle.planeColor}
                        onChange={(e) => setPlanarityStyle((s) => ({ ...s, planeColor: e.target.value }))}
                        className="w-8 h-7 rounded bg-transparent cursor-pointer border border-slate-700"
                      />
                      <span className="font-mono text-slate-200">{planarityStyle.planeColor}</span>
                    </div>
                  </label>
                </div>
                <div className="flex flex-wrap items-center gap-4 pt-3 mt-3 border-t border-slate-800 text-xs text-slate-200">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={planarityStyle.vmdOutline}
                      onChange={(e) => setPlanarityStyle((s) => ({ ...s, vmdOutline: e.target.checked }))}
                      className="accent-cyan-400"
                    />
                    <span>VMD 风格深色描边轮廓</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={planarityStyle.showPlane}
                      onChange={(e) => setPlanarityStyle((s) => ({ ...s, showPlane: e.target.checked }))}
                      className="accent-cyan-400"
                    />
                    <span>叠加最小二乘拟合平面</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={planarityStyle.overflowBlack}
                      onChange={(e) => setPlanarityStyle((s) => ({ ...s, overflowBlack: e.target.checked }))}
                      className="accent-amber-400"
                    />
                    <span>|d_s| 超限深色溢出 (对齐 VMD MPP.vmd)</span>
                  </label>
                </div>
              </FloatingPlotCard>

            <Molecule3DCanvas
              atoms={inspection?.atoms || []}
              bonds={inspection?.bonds || []}
              criticalPoints={cps}
              aimBondPaths={showAimPaths ? bondPaths : undefined}
              aromaticRings={showAromaticRings ? aromaticRings : undefined}
              scalarOverlay={cdftOverlay}
              highlightedAtoms={highlightedAtoms}
              highlightLabel={highlightLabel}
              dipoleVector={
                show3dDipole && multipoleRes?.dipole_xyz_debye
                  ? {
                      x: multipoleRes.dipole_xyz_debye[0],
                      y: multipoleRes.dipole_xyz_debye[1],
                      z: multipoleRes.dipole_xyz_debye[2],
                      total: multipoleRes.dipole_debye ?? undefined,
                    }
                  : null
              }
              fragmentDipoles={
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
                  : undefined
              }
              dipoleStyle={dipoleStyle}
              atomDeviations={show3dPlanarity ? planarityRes?.atom_deviations : undefined}
              planeEquation={show3dPlanarity ? planarityRes?.plane_equation : undefined}
              planarityStyle={planarityStyle}
              title={`3D 高级量子图谱 (${cps.length} CP${showAimPaths && bondPaths.length ? ` · ${bondPaths.length} 键径` : ''}${showAromaticRings && aromaticRings.length ? ` · ${aromaticRings[0].label}` : ''}${show3dCdft && cdftOverlay ? ` · ${cdftOverlay.title}` : ''}${show3dDipole && multipoleRes?.dipole_xyz_debye ? ' · 偶极矢量' : ''}${show3dPlanarity && planarityRes ? ' · MPP BWR' : ''})`}
              heightClass="h-[420px]"
            />

            <div className="glass-panel rounded-2xl p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-slate-200">
                  临界点数据明细 ({cps.length} 个)
                </h4>
                <ExportToolbar
                  title={`${inspection?.file_name || 'mol'}_aim_critical_points`}
                  rows={cps.map((cp) => ({
                    CP: `#${cp.index}`,
                    类型: cp.cp_type_label,
                    X_A: Number(cp.x.toFixed(5)),
                    Y_A: Number(cp.y.toFixed(5)),
                    Z_A: Number(cp.z.toFixed(5)),
                    rho: cp.rho !== undefined && cp.rho !== null ? Number(cp.rho.toFixed(6)) : '',
                    laplacian: cp.laplacian !== undefined && cp.laplacian !== null ? Number(cp.laplacian.toFixed(6)) : '',
                    ELF: cp.elf !== undefined && cp.elf !== null ? Number(cp.elf.toFixed(6)) : '',
                  }))}
                  rawText={stdout}
                />
              </div>
              <div className="min-h-[160px] max-h-[70vh] resize-y overflow-y-auto rounded-xl border border-slate-800">
                <table className="w-full text-xs font-mono">
                  <thead className="bg-slate-900 text-slate-400 sticky top-0">
                    <tr>
                      <th className="py-1.5 px-2 text-left">CP</th>
                      <th className="py-1.5 px-2 text-left">类型</th>
                      <th className="py-1.5 px-2 text-right">坐标 (Å)</th>
                      <th className="py-1.5 px-2 text-right">ρ(r)</th>
                      <th className="py-1.5 px-2 text-right">∇²ρ(r)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {cps.map((cp) => (
                      <tr key={cp.index} className="hover:bg-slate-800/40">
                        <td className="py-1 px-2 text-slate-300">#{cp.index}</td>
                        <td className="py-1 px-2 text-orange-300">{cp.cp_type_label}</td>
                        <td className="py-1 px-2 text-right text-slate-400">
                          ({cp.x.toFixed(2)}, {cp.y.toFixed(2)}, {cp.z.toFixed(2)})
                        </td>
                        <td className="py-1 px-2 text-right text-sky-300">
                          {cp.rho !== undefined && cp.rho !== null ? cp.rho.toFixed(4) : '—'}
                        </td>
                        <td className="py-1 px-2 text-right text-cyan-300">
                          {cp.laplacian !== undefined && cp.laplacian !== null
                            ? cp.laplacian.toFixed(4)
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <AimBcpScatterChart cps={cps} name={(inspection?.file_name || 'mol').replace(/\.[^.]+$/, '')} />
            </div>
          </div>
        }
        right={
          <div className="space-y-4">
            {/* Aromaticity */}
            <div className="glass-panel rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Hexagon className="w-4 h-4 text-sky-400" />
                  <h3 className="text-sm font-bold text-slate-100">
                    芳香性与电子离域分析 (Menu 25)
                  </h3>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <select
                  value={aromMethod}
                  onChange={(e) => setAromMethod(e.target.value)}
                  className="flex-1 min-w-[160px] bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-100"
                >
                  <option value="HOMA">HOMA 几何芳香性 (Menu 25-6)</option>
                  <option value="Bird">Bird 芳香性指数 (Menu 25-6)</option>
                  <option value="PDI">PDI 对位离域指数 (Menu 15-5)</option>
                  <option value="FLU">FLU 芳香性波动指数 (Menu 15-6)</option>
                  <option value="MCI">MCI 多中心键级 (Menu 25-1)</option>
                  <option value="Shannon">Shannon 芳香性指数 (Menu 2-20)</option>
                </select>
                <button
                  disabled={busy || !inspection}
                  onClick={runAromaticity}
                  className="px-4 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-400/35 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  计算指数
                </button>
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-slate-400 shrink-0">
                    {aromMethod === 'Shannon' ? '环上 BCP 序号' : '环原子序号'}
                  </span>
                  <input
                    type="text"
                    value={ringAtoms}
                    onChange={(e) => setRingAtoms(e.target.value)}
                    placeholder={
                      aromMethod === 'Shannon'
                        ? '先执行左侧 AIM，填入环上 BCP 序号如 13,14,15,16,17,18'
                        : '按成键顺序填入，如 1,2,3,4,5,6'
                    }
                    className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs font-mono text-slate-100"
                  />
                </div>
                <p className="text-[10px] text-slate-500">
                  {aromMethod === 'Shannon'
                    ? '提示：Shannon 芳香性需输入环骨架上各键临界点 (3,-1) 的 CP 序号。'
                    : '提示：请按环上原子成键连接顺序输入序号（逗号分隔，例如苯环 1,2,3,4,5,6）。'}
                </p>
              </div>
              {aromRes && (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-3 gap-2 text-xs font-mono">
                    <div className="p-2 rounded-lg bg-slate-900 border border-slate-800">
                      HOMA: <b className="text-emerald-300">{aromRes.homa !== null && aromRes.homa !== undefined ? aromRes.homa.toFixed(4) : '—'}</b>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-900 border border-slate-800">
                      Bird: <b className="text-cyan-300">{aromRes.bird !== null && aromRes.bird !== undefined ? aromRes.bird.toFixed(4) : '—'}</b>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-900 border border-slate-800">
                      PDI: <b className="text-amber-300">{aromRes.pdi !== null && aromRes.pdi !== undefined ? aromRes.pdi.toFixed(4) : '—'}</b>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-900 border border-slate-800">
                      FLU: <b className="text-violet-300">{aromRes.flu !== null && aromRes.flu !== undefined ? aromRes.flu.toFixed(4) : '—'}</b>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-900 border border-slate-800">
                      MCI: <b className="text-rose-300">{aromRes.mci !== null && aromRes.mci !== undefined ? aromRes.mci.toFixed(4) : '—'}</b>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-900 border border-slate-800">
                      Shannon: <b className="text-sky-300">{aromRes.shannon_index !== null && aromRes.shannon_index !== undefined ? aromRes.shannon_index.toFixed(6) : '—'}</b>
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        const val =
                          aromMethod === 'HOMA' ? aromRes.homa
                            : aromMethod === 'Bird' ? aromRes.bird
                              : aromMethod === 'PDI' ? aromRes.pdi
                                : aromMethod === 'FLU' ? aromRes.flu
                                  : aromMethod === 'MCI' ? aromRes.mci
                                    : aromRes.shannon_index;
                        if (typeof val !== 'number' || !Number.isFinite(val)) return;
                        const label = (inspection?.file_name || 'mol').replace(/\.[^.]+$/, '');
                        const id = `${label}_${aromMethod}_${ringAtoms}`;
                        setAromCompareItems((prev) =>
                          prev.some((x) => x.id === id)
                            ? prev
                            : [...prev, { id, label, value: val, sublabel: aromMethod }],
                        );
                      }}
                      className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-[11px] font-semibold cursor-pointer"
                    >
                      + 加入多分子芳香性对比
                    </button>
                  </div>
                </div>
              )}
              {aromCompareItems.length > 0 && (
                <MultiMolMetricBarChart
                  title="多分子芳香性指数横向对比"
                  unit={aromMethod}
                  items={aromCompareItems}
                  onRemove={(id) => setAromCompareItems((prev) => prev.filter((x) => x.id !== id))}
                  onClear={() => setAromCompareItems([])}
                />
              )}

              {/* Multi-Ring PAH Detection & NICS(0)/NICS(1)_zz Input Generator + NMR Parser */}
              <div className="pt-2.5 border-t border-slate-800 space-y-2 text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={multiRingAppend}
                      onChange={(e) => setMultiRingAppend(e.target.checked)}
                      className="accent-emerald-400"
                    />
                    <span>多环叠加着色模式</span>
                  </label>
                  <button
                    type="button"
                    disabled={!inspection}
                    onClick={() => {
                      if (!inspection) return;
                      const found = detectMolecularRings(inspection.atoms, inspection.bonds || []);
                      setDetectedRings(found);
                      if (found.length > 0) setRingAtoms(found[0].join(','));
                      setNicsNotice(found.length > 0 ? `检测到 ${found.length} 个 5/6 元环` : '未检测到 5/6 元重原子环');
                    }}
                    className="px-2.5 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-sky-200 cursor-pointer disabled:opacity-40"
                  >
                    自动检测分子环
                  </button>
                </div>
                {detectedRings.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {detectedRings.map((ring, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setRingAtoms(ring.join(','))}
                        className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 hover:border-emerald-400/50 text-slate-200 font-mono text-[10px] cursor-pointer"
                      >
                        R{idx + 1}: {ring.join(',')}
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!inspection}
                    onClick={() => {
                      if (!inspection) return;
                      const ringsToUse = detectedRings.length > 0 ? detectedRings : [ringAtoms.split(/[,\s，]+/).map((s) => parseInt(s, 10)).filter((n) => n >= 1)];
                      const geoms = ringsToUse.map((r) => computeRingNicsPoints(inspection.atoms, r)).filter((g): g is NonNullable<typeof g> => Boolean(g));
                      if (geoms.length === 0) { setNicsNotice('请先填写有效环原子序号'); return; }
                      const txt = buildGaussianNicsGjf(inspection.atoms, geoms, inspection.summary?.net_charge ?? 0, inspection.summary?.multiplicity ?? 1);
                      const a = document.createElement('a');
                      a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain;charset=utf-8' }));
                      a.download = `${(inspection.file_name || 'mol').replace(/\.[^.]+$/, '')}_nics.gjf`;
                      a.click();
                      setNicsNotice(`已生成 ${geoms.length} 环 NICS(0)/NICS(1) Bq 虚原子 Gaussian 输入 (.gjf)`);
                    }}
                    className="px-2 py-0.5 rounded bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/40 text-indigo-200 cursor-pointer disabled:opacity-40"
                  >
                    导出 NICS .gjf
                  </button>
                  <button
                    type="button"
                    disabled={!inspection}
                    onClick={() => {
                      if (!inspection) return;
                      const ringsToUse = detectedRings.length > 0 ? detectedRings : [ringAtoms.split(/[,\s，]+/).map((s) => parseInt(s, 10)).filter((n) => n >= 1)];
                      const geoms = ringsToUse.map((r) => computeRingNicsPoints(inspection.atoms, r)).filter((g): g is NonNullable<typeof g> => Boolean(g));
                      if (geoms.length === 0) { setNicsNotice('请先填写有效环原子序号'); return; }
                      const txt = buildOrcaNicsInp(inspection.atoms, geoms, inspection.summary?.net_charge ?? 0, inspection.summary?.multiplicity ?? 1);
                      const a = document.createElement('a');
                      a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain;charset=utf-8' }));
                      a.download = `${(inspection.file_name || 'mol').replace(/\.[^.]+$/, '')}_nics.inp`;
                      a.click();
                      setNicsNotice(`已生成 ${geoms.length} 环 NICS(0)/NICS(1) Bq 虚原子 ORCA 输入 (.inp)`);
                    }}
                    className="px-2 py-0.5 rounded bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 text-violet-200 cursor-pointer disabled:opacity-40"
                  >
                    导出 NICS .inp
                  </button>
                  <label className="px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 cursor-pointer">
                    导入 NMR 日志解析 NICS
                    <input
                      type="file"
                      accept=".log,.out,.txt"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        const text = await file.text();
                        const ringsToUse = detectedRings.length > 0 ? detectedRings : [ringAtoms.split(/[,\s，]+/).map((s) => parseInt(s, 10)).filter((n) => n >= 1)];
                        const geoms = inspection ? ringsToUse.map((r) => computeRingNicsPoints(inspection.atoms, r)).filter((g): g is NonNullable<typeof g> => Boolean(g)) : [];
                        const parsed = parseGaussianNicsLog(text, geoms.map((g) => g.normal));
                        setNicsValues(parsed);
                        setNicsNotice(parsed.length > 0 ? `已从 ${file.name} 解析出 ${parsed.length} 个 Bq 虚原子 NICS 张量` : '未检测到 Gaussian Bq NMR 屏蔽张量');
                        if (parsed.length > 0 && geoms.length > 0) {
                          const nicsOverlays: AromaticRingOverlay[] = geoms.map((g, idx) => {
                            const n1 = parsed[idx * 2 + 1];
                            const n0 = parsed[idx * 2];
                            const val = n1?.nicsZzPpm ?? n0?.nicsPpm ?? 0;
                            const lbl = n1?.nicsZzPpm != null ? `NICS(1)_zz=${n1.nicsZzPpm.toFixed(1)}` : `NICS(0)=${(n0?.nicsPpm ?? 0).toFixed(1)}`;
                            return {
                              atomIndices: g.atomIndices,
                              method: 'NICS',
                              value: val,
                              label: lbl,
                              color: val <= -10 ? '#10b981' : val < 5 ? '#f59e0b' : '#f43f5e',
                            };
                          });
                          setAromaticRings(nicsOverlays);
                          setShowAromaticRings(true);
                        }
                      }}
                    />
                  </label>
                </div>
                {nicsNotice && <div className="text-[10.5px] text-slate-400">{nicsNotice}</div>}
                {nicsValues.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 font-mono text-[10.5px]">
                    {nicsValues.map((nv) => (
                      <span key={nv.bqIndex} className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-emerald-300">
                        {nv.label}: {nv.nicsPpm.toFixed(2)} ppm
                        {nv.nicsZzPpm != null ? ` (zz: ${nv.nicsZzPpm.toFixed(2)})` : ''}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Multi-format Converter */}
            <div className="glass-panel rounded-2xl p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Share2 className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-bold text-slate-100">
                  波函数与结构格式转换 (Menu 100-2)
                </h3>
              </div>
              <div className="flex gap-2">
                <select
                  value={exportFmt}
                  onChange={(e) => setExportFmt(e.target.value)}
                  className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-100"
                >
                  <option value="xyz">XYZ 笛卡尔坐标 (.xyz)</option>
                  <option value="pdb">PDB 结构格式 (.pdb)</option>
                  <option value="wfn">WFN 波函数格式 (.wfn)</option>
                  <option value="wfx">WFX 扩展波函数 (.wfx)</option>
                  <option value="molden">Molden 格式 (.molden)</option>
                  <option value="mwfn">Multiwfn 现代波函数 (.mwfn)</option>
                <option value="bmwfn">Multiwfn 二进制波函数 (.bmwfn, 2026.12.24+)</option>
                  <option value="fch">Gaussian FCHK (.fch)</option>
                </select>
                <button
                  disabled={busy || !inspection}
                  onClick={runExport}
                  className="px-4 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-400/35 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  转换导出
                </button>
              </div>
              {exportedInfo && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-emerald-300 font-mono">
                      {exportedInfo.filename} ({(exportedInfo.size_bytes / 1024).toFixed(1)} KB)
                    </span>
                    <a
                      href={api.downloadUrl(exportedInfo.exported_path)}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500 text-slate-950 font-bold hover:bg-emerald-400"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>下载文件</span>
                    </a>
                  </div>
                  <pre className="max-h-36 overflow-auto rounded-xl bg-slate-950 border border-slate-800 p-2.5 text-[11px] font-mono text-slate-300">
                    {exportedInfo.preview}
                  </pre>
                </div>
              )}
            </div>

            <div className="glass-panel rounded-2xl p-4">
              <ExpandableConsole
                title="原始计算输出"
                content={stdout}
                placeholder="执行 AIM 或芳香性分析后，Multiwfn 终端输出将显示于此。"
                initialHeight={180}
                onClear={() => setStdout('')}
              />
            </div>
          </div>
        }
      />

      {/* Fuzzy Atomic Space (Menu 15) & CDFT + Total/Fragment Dipole (Menu 22 / 300 / 15) */}
      <ResizableSplitPane
        storageKey="adv_fuzzy_cdft"
        defaultSplit={46}
        left={
          <ResizablePanel
            storageKey="adv_fuzzy_panel"
            defaultHeight={620}
            minHeight={220}
            header={
              <div className="flex items-center justify-between gap-2 flex-wrap w-full">
                <h3 className="text-sm font-bold text-slate-100">
                  Fuzzy 模糊原子空间 · 局域/离域指数 (Menu 15)
                </h3>
                <div className="flex items-center gap-2">
                  <ExportToolbar
                    title={`${inspection?.file_name || 'mol'}_fuzzy_li`}
                    rows={fuzzyRes?.li_entries}
                  />
                  <button
                    disabled={busy || !inspection}
                    onClick={runFuzzy}
                    className="px-3.5 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-400/35 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    计算 LI / DI 矩阵
                  </button>
                </div>
              </div>
            }
            bodyClassName="p-4 space-y-3"
          >
            {fuzzyRes && fuzzyRes.li_entries.length > 0 ? (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  {fuzzyRes.li_entries.map((e) => (
                    <div
                      key={e.index}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs font-mono"
                    >
                      <span className="text-slate-400">
                        {e.index}({e.element}):{' '}
                      </span>
                      <span className="text-cyan-300 font-bold">{e.localization_index.toFixed(3)}</span>
                    </div>
                  ))}
                </div>
                {fuzzyRes.di_matrix.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setFuzzyView('heatmap')}
                        className={`px-2.5 py-1 rounded-lg border cursor-pointer font-semibold ${
                          fuzzyView === 'heatmap'
                            ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                            : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        矩阵热图 (出版级)
                      </button>
                      <button
                        type="button"
                        onClick={() => setFuzzyView('table')}
                        className={`px-2.5 py-1 rounded-lg border cursor-pointer font-semibold ${
                          fuzzyView === 'table'
                            ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                            : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        数值明细表
                      </button>
                    </div>
                    {fuzzyView === 'heatmap' ? (
                      <FuzzyDiHeatmap
                        liEntries={fuzzyRes.li_entries}
                        diMatrix={fuzzyRes.di_matrix}
                        moleculeName={inspection?.file_name}
                        onSelectPair={(a1, a2, di) => {
                          setHighlightedAtoms([a1, a2]);
                          setHighlightLabel(`DI(${a1}-${a2}) = ${di.toFixed(3)}`);
                        }}
                      />
                    ) : (
                      <div className="overflow-auto rounded-xl border border-slate-800">
                        <table className="w-full text-[11px] font-mono">
                          <thead className="bg-slate-900 text-slate-400 sticky top-0">
                            <tr>
                              <th className="py-1 px-2 text-left">DI 矩阵</th>
                              {fuzzyRes.di_matrix[0].map((_, j) => (
                                <th key={j} className="py-1 px-2 text-right">
                                  #{j + 1}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/60">
                            {fuzzyRes.di_matrix.map((row, i) => (
                              <tr key={i}>
                                <td className="py-1 px-2 text-slate-400">#{i + 1}</td>
                                {row.map((val, j) => (
                                  <td key={j} className="py-1 px-2 text-right text-slate-200">
                                    {val.toFixed(3)}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-xl">
                点击「计算 LI / DI 矩阵」解析原子电子定域化指数与多原子键共享电子对数
              </div>
            )}
          </ResizablePanel>
        }
        right={
          <ResizablePanel
            storageKey="adv_cdft_dipole_panel"
            defaultHeight={620}
            minHeight={240}
            header={
              <div className="flex items-center justify-between gap-2 flex-wrap w-full">
                <h3 className="text-sm font-bold text-slate-100">
                  概念 DFT (OW-Fukui) 与总/片段电偶极矩 (Menu 22 / 300 / 15)
                </h3>
                <div className="flex items-center gap-2">
                  <ExportToolbar
                    title={`${inspection?.file_name || 'mol'}_cdft_multipole`}
                    rows={
                      cdftEntries.length > 0
                        ? cdftEntries
                        : multipoleRes
                          ? [
                              {
                                Dipole_Debye: multipoleRes.dipole_debye,
                                Mu_X: multipoleRes.dipole_xyz_debye?.[0],
                                Mu_Y: multipoleRes.dipole_xyz_debye?.[1],
                                Mu_Z: multipoleRes.dipole_xyz_debye?.[2],
                                R2_au: multipoleRes.spatial_extent_r2,
                              },
                            ]
                          : undefined
                    }
                  />
                  <button
                    disabled={busy || !inspection}
                    onClick={runCdftAndMultipole}
                    className="px-3.5 py-1.5 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 text-violet-200 border border-violet-400/35 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    计算反应性与总偶极矩
                  </button>
                </div>
              </div>
            }
            bodyClassName="p-4 space-y-3"
          >
            {multipoleRes && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs font-mono">
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  总偶极矩:{' '}
                  <b className="text-sky-300">
                    {multipoleRes.dipole_debye !== undefined && multipoleRes.dipole_debye !== null
                      ? `${multipoleRes.dipole_debye.toFixed(4)} Debye`
                      : '—'}
                  </b>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  分量 (X, Y, Z):{' '}
                  <b className="text-amber-300">
                    {multipoleRes.dipole_xyz_debye
                      ? multipoleRes.dipole_xyz_debye.map((v) => v.toFixed(2)).join(', ')
                      : '—'}
                  </b>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  电子空间范围 &lt;R²&gt;:{' '}
                  <b className="text-violet-300">
                    {multipoleRes.spatial_extent_r2 !== undefined &&
                    multipoleRes.spatial_extent_r2 !== null
                      ? `${multipoleRes.spatial_extent_r2.toFixed(2)} a.u.`
                      : '—'}
                  </b>
                </div>
              </div>
            )}

            {/* Fragment Dipole Moment (Multiwfn Menu 15 -> -5 -> 2 -> 1) */}
            <div className="rounded-xl bg-slate-950/75 border border-slate-800 p-3 space-y-2">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-xs font-semibold text-cyan-200">
                  片段偶极矩 (Multiwfn Menu 15 模糊原子空间积分)
                </span>
                <div className="flex items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    disabled={!inspection || inspection.atoms.length < 2}
                    onClick={() => {
                      const expr = autoSplitFragmentExpr(
                        inspection!.atoms,
                        inspection!.bonds || [],
                      );
                      if (expr) setFragExpr(expr);
                    }}
                    className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300 hover:text-white cursor-pointer disabled:opacity-40"
                    title="优先按共价键连通分子自动识别独立片段（如 C2H4_HF → 1-6; 7-8）；单连通分子则按原子序号对半拆分"
                  >
                    自动分片
                  </button>
                  <button
                    type="button"
                    onClick={() => setDipoleStyle((s) => ({ ...s, showLabel: !s.showLabel }))}
                    className={`px-2 py-0.5 rounded border cursor-pointer ${
                      dipoleStyle.showLabel
                        ? 'bg-cyan-500/20 border-cyan-400/45 text-cyan-200'
                        : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                    }`}
                    title="一键显示或隐藏 3D 偶极矩 Debye 数值文字角标"
                  >
                    {dipoleStyle.showLabel ? '隐藏角标' : '显示角标'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDipoleStyleOpen(true)}
                    className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/35 text-amber-200 hover:bg-amber-500/25 cursor-pointer"
                  >
                    箭头样式
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <input
                  value={fragExpr}
                  onChange={(e) => setFragExpr(e.target.value)}
                  placeholder="输入片段原子范围（分号分隔多个，如 1-12; 13-25）"
                  className="flex-1 min-w-[200px] bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono text-slate-100"
                />
                <select
                  value={fragPartition}
                  onChange={(e) => setFragPartition(e.target.value as 'becke' | 'hirshfeld')}
                  className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-slate-200"
                >
                  <option value="becke">Becke 分区</option>
                  <option value="hirshfeld">Hirshfeld 分区</option>
                </select>
                <select
                  value={fragOriginMode}
                  onChange={(e) => setFragOriginMode(e.target.value as 'centroid' | 'origin')}
                  className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-slate-200"
                  title="带电片段偶极矩依赖参考原点，推荐使用片段质心"
                >
                  <option value="centroid">参考原点: 片段质心</option>
                  <option value="origin">参考原点: (0,0,0)</option>
                </select>
                <button
                  type="button"
                  disabled={busy || !inspection}
                  onClick={runFragmentDipole}
                  className="px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 font-semibold cursor-pointer disabled:opacity-50"
                >
                  计算片段偶极矩
                </button>
              </div>
              {fragDipoleRes && fragDipoleRes.fragments.length > 0 && (
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] text-slate-400">
                      注：片段净电荷非零时，偶极矩值随参考原点变化（当前：{fragDipoleRes.origin_mode === 'centroid' ? '各片段质心' : '坐标原点 (0,0,0)'} · {fragDipoleRes.partition}）
                    </span>
                    <ExportToolbar
                      title={`${inspection?.file_name || 'mol'}_fragment_dipoles`}
                      rows={fragDipoleRes.fragments.map((f) => ({
                        片段: f.label,
                        原子范围: f.atom_expr,
                        净电荷: f.net_charge != null ? Number(f.net_charge.toFixed(4)) : '',
                        总偶极_Debye: f.dipole_debye != null ? Number(f.dipole_debye.toFixed(4)) : '',
                        Mu_X: f.dipole_xyz_debye?.[0] != null ? Number(f.dipole_xyz_debye[0].toFixed(4)) : '',
                        Mu_Y: f.dipole_xyz_debye?.[1] != null ? Number(f.dipole_xyz_debye[1].toFixed(4)) : '',
                        Mu_Z: f.dipole_xyz_debye?.[2] != null ? Number(f.dipole_xyz_debye[2].toFixed(4)) : '',
                        R2_au: f.spatial_extent_r2 != null ? Number(f.spatial_extent_r2.toFixed(2)) : '',
                      }))}
                    />
                  </div>
                  <div className="overflow-x-auto rounded-lg border border-slate-800">
                    <table className="w-full text-[11px] font-mono">
                      <thead className="bg-slate-900 text-slate-400">
                        <tr>
                          <th className="py-1 px-2 text-left">片段</th>
                          <th className="py-1 px-2 text-left">范围</th>
                          <th className="py-1 px-2 text-right">净电荷</th>
                          <th className="py-1 px-2 text-right">|μ| (D)</th>
                          <th className="py-1 px-2 text-right">μx, μy, μz (D)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {fragDipoleRes.fragments.map((f) => (
                          <tr key={f.label}>
                            <td className="py-1 px-2 text-cyan-300 font-semibold">{f.label}</td>
                            <td className="py-1 px-2 text-slate-400">{f.atom_expr}</td>
                            <td className="py-1 px-2 text-right text-slate-200">
                              {f.net_charge?.toFixed(4) ?? '—'}
                            </td>
                            <td className="py-1 px-2 text-right text-amber-300 font-bold">
                              {f.dipole_debye?.toFixed(4) ?? '—'}
                            </td>
                            <td className="py-1 px-2 text-right text-slate-300">
                              {f.dipole_xyz_debye
                                ? f.dipole_xyz_debye.map((v) => v.toFixed(2)).join(', ')
                                : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {fragDipoleRes.pairwise_angles.length > 0 && (
                    <div className="flex flex-wrap gap-2 text-[11px] font-mono">
                      {fragDipoleRes.pairwise_angles.map((pa) => (
                        <span
                          key={pa.pair}
                          className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-emerald-300"
                        >
                          {pa.pair} 夹角: {pa.angle_deg.toFixed(2)}°
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {cdftEntries.length > 0 ? (
              <div className="space-y-3">
                <CdftBarChart entries={cdftEntries} name={(inspection?.file_name || 'mol').replace(/\.[^.]+$/, '')} />
                <div className="overflow-y-auto rounded-xl border border-slate-800">
                <table className="w-full text-xs font-mono">
                  <thead className="bg-slate-900 text-slate-400 sticky top-0">
                    <tr>
                      <th className="py-1.5 px-2 text-left">原子</th>
                      <th className="py-1.5 px-2 text-right">f⁻ (亲电)</th>
                      <th className="py-1.5 px-2 text-right">f⁺ (亲核)</th>
                      <th className="py-1.5 px-2 text-right">Δf (双描述符)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {cdftEntries.map((c) => (
                      <tr key={c.index}>
                        <td className="py-1 px-2 text-slate-200">
                          {c.index}({c.element})
                        </td>
                        <td className="py-1 px-2 text-right text-sky-300">
                          {c.f_minus?.toFixed(4) ?? '—'}
                        </td>
                        <td className="py-1 px-2 text-right text-emerald-300">
                          {c.f_plus?.toFixed(4) ?? '—'}
                        </td>
                        <td className="py-1 px-2 text-right text-violet-300">
                          {c.dual_descriptor?.toFixed(4) ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </div>
            ) : (
              <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-xl">
                点击「计算反应性与总偶极矩」一键获取轨道权重 Fukui 指标及偶极矩/空间范围
              </div>
            )}
          </ResizablePanel>
        }
      />

      {/* MPP/SDP 平面性 (Menu 26-3) & ESP 表面定量描述符 (Menu 12) */}
      <ResizableSplitPane
        storageKey="adv_mpp_esp"
        defaultSplit={50}
        left={
          <ResizablePanel
            storageKey="adv_mpp_panel"
            defaultHeight={340}
            minHeight={200}
            header={
              <div className="flex flex-wrap items-center justify-between gap-2 w-full">
                <h3 className="text-sm font-bold text-slate-100">
                  分子平面性 MPP / SDP (Menu 26-3)
                </h3>
                <div className="flex items-center gap-2 flex-wrap">
                  <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={heavyOnly}
                      onChange={(e) => setHeavyOnly(e.target.checked)}
                    />
                    <span>仅重原子</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleExportPlanarityVmdScript}
                    className="px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 text-[11px] text-cyan-200 cursor-pointer"
                    title="导出 CPK + BWR d_s 着色与轮廓描边的 VMD 脚本（无硬编码路径）"
                  >
                    导出 VMD 脚本
                  </button>
                  <ExportToolbar
                    title={`${inspection?.file_name || 'mol'}_mpp_planarity`}
                    rows={planarityRes?.atom_deviations}
                  />
                  <button
                    disabled={busy || !inspection}
                    onClick={runPlanarity}
                    className="px-3.5 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-400/35 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    计算 MPP / SDP
                  </button>
                </div>
              </div>
            }
            bodyClassName="p-4 space-y-3"
          >
            {planarityRes ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                  <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                    MPP: <b className="text-amber-300">{planarityRes.mpp_angstrom?.toFixed(4) ?? '—'} Å</b>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                    SDP: <b className="text-sky-300">{planarityRes.sdp_angstrom?.toFixed(4) ?? '—'} Å</b>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                    Max+: <b className="text-rose-300">{planarityRes.max_positive_angstrom?.toFixed(3) ?? '—'} Å</b>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                    Max-: <b className="text-cyan-300">{planarityRes.max_negative_angstrom?.toFixed(3) ?? '—'} Å</b>
                  </div>
                </div>
                {planarityRes.plane_equation && (
                  <div className="flex items-center justify-between flex-wrap gap-2 text-[11px] font-mono text-slate-400 px-2 py-1 rounded-lg bg-slate-900/60 border border-slate-800">
                    <span>
                      拟合平面: {planarityRes.plane_equation[0].toFixed(4)}x + {planarityRes.plane_equation[1].toFixed(4)}y + {planarityRes.plane_equation[2].toFixed(4)}z + {planarityRes.plane_equation[3].toFixed(4)} = 0
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setShow3dPlanarity(true);
                        setPlanarityStyleOpen(true);
                      }}
                      className="text-cyan-300 hover:underline cursor-pointer"
                    >
                      调色与平面样式
                    </button>
                  </div>
                )}
                {planarityRes.atom_deviations.length > 0 && (
                  <div className="overflow-y-auto rounded-xl border border-slate-800">
                    <table className="w-full text-xs font-mono">
                      <thead className="bg-slate-900 text-slate-400 sticky top-0">
                        <tr>
                          <th className="py-1.5 px-2 text-left">原子</th>
                          <th className="py-1.5 px-2 text-right">平面偏离 d_s (Å)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {planarityRes.atom_deviations.map((a) => (
                          <tr key={a.atom_index}>
                            <td className="py-1 px-2 text-slate-200">{a.atom_index}({a.element})</td>
                            <td className={`py-1 px-2 text-right ${a.deviation_angstrom >= 0 ? 'text-rose-300' : 'text-sky-300'}`}>
                              {a.deviation_angstrom.toFixed(5)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-xl">
                点击「计算 MPP / SDP」获取分子最小二乘拟合平面偏离指标与原子偏离明细
              </div>
            )}
          </ResizablePanel>
        }
        right={
          <ResizablePanel
            storageKey="adv_esp_surface_panel"
            defaultHeight={340}
            minHeight={200}
            header={
              <div className="flex flex-wrap items-center justify-between gap-2 w-full">
                <h3 className="text-sm font-bold text-slate-100">
                  ESP 分子表面定量分析 (Menu 12)
                </h3>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-400">步长:</span>
                  <input
                    type="number"
                    step={0.05}
                    min={0.15}
                    max={0.5}
                    value={espSpacing}
                    onChange={(e) => setEspSpacing(Number(e.target.value) || 0.25)}
                    className="w-16 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-xs font-mono text-slate-200"
                  />
                  <ExportToolbar
                    title={`${inspection?.file_name || 'mol'}_esp_surface_stats`}
                    rows={espRes ? [espRes as Record<string, any>] : undefined}
                  />
                  <button
                    disabled={busy || !inspection}
                    onClick={runEspSurface}
                    className="px-3.5 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-400/35 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    计算 ESP 表面描述符
                  </button>
                </div>
              </div>
            }
            bodyClassName="p-4 space-y-3"
          >
            {espRes ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs font-mono">
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  Vs,min: <b className="text-sky-300">{espRes.vs_min_kcal?.toFixed(2) ?? '—'} kcal/mol</b>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  Vs,max: <b className="text-rose-300">{espRes.vs_max_kcal?.toFixed(2) ?? '—'} kcal/mol</b>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  MPI: <b className="text-amber-300">{espRes.mpi_kcal?.toFixed(3) ?? '—'} kcal/mol</b>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  总表面积: <b className="text-slate-200">{espRes.overall_area_angstrom2?.toFixed(2) ?? '—'} Å²</b>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  σ²_tot: <b className="text-violet-300">{espRes.sigma2_tot_kcal2?.toFixed(2) ?? '—'}</b>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  ν / Π: <b className="text-emerald-300">{espRes.balance_nu?.toFixed(4) ?? '—'} / {espRes.internal_charge_sep_pi_kcal?.toFixed(2) ?? '—'}</b>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  极性面积比: <b className="text-cyan-300">{espRes.polar_area_pct?.toFixed(1) ?? '—'}%</b>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  体积: <b className="text-slate-200">{espRes.volume_angstrom3?.toFixed(2) ?? '—'} Å³</b>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  密度: <b className="text-slate-200">{espRes.density_g_cm3?.toFixed(3) ?? '—'} g/cm³</b>
                </div>
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-xl">
                点击「计算 ESP 表面描述符」提取 0.001 a.u. 电子密度面上的 Vs,min / Vs,max / MPI / σ² / ν / Π
              </div>
            )}
          </ResizablePanel>
        }
      />

      {/* 异步多分子批量处理队列引擎（最多 500 分子 · 并发控制 · 取消/断点续跑） */}
      <ResizablePanel
        storageKey="adv_batch_queue_panel"
        defaultHeight={420}
        minHeight={240}
        header={
          <div className="flex flex-wrap items-center justify-between gap-2 w-full">
            <div>
              <h3 className="text-sm font-bold text-slate-100">
                异步多分子批量分析队列（支持 500 分子 · 并发控制 · 目录扫描 · 断点续跑）
              </h3>
              <p className="text-xs text-slate-400">
                后台非阻塞队列执行（永不因大批量超时断连），单分子错误独立隔离并显示原因，支持一键三线表导出
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="flex items-center gap-1 text-slate-300 cursor-pointer">
              <input type="checkbox" checked={batchIncludeDipole} onChange={(e) => setBatchIncludeDipole(e.target.checked)} />
              <span>偶极矩</span>
            </label>
            <label className="flex items-center gap-1 text-slate-300 cursor-pointer">
              <input type="checkbox" checked={batchIncludeMpp} onChange={(e) => setBatchIncludeMpp(e.target.checked)} />
              <span>MPP/SDP</span>
            </label>
            <label className="flex items-center gap-1 text-slate-300 cursor-pointer">
              <input type="checkbox" checked={batchIncludeEsp} onChange={(e) => setBatchIncludeEsp(e.target.checked)} />
              <span>ESP(耗时)</span>
            </label>
            <select
              value={batchConcurrency}
              onChange={(e) => setBatchConcurrency(Number(e.target.value))}
              className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-200"
            >
              {[1, 2, 3, 4].map((c) => (
                <option key={c} value={c}>
                  {c} 并发
                </option>
              ))}
            </select>
            {batchJobStatus === 'running' ? (
              <button
                onClick={cancelBatchJob}
                className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs cursor-pointer"
              >
                中止队列
              </button>
            ) : (
              <>
                <button
                  disabled={busy}
                  onClick={() => runBatchWorkflow(false)}
                  className="px-4 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                  <span>启动异步批量队列</span>
                </button>
                {batchRows.some((r) => r.status === 'error' || r.status === 'skipped') && (
                  <button
                    disabled={busy}
                    onClick={() => runBatchWorkflow(true)}
                    className="px-3 py-1.5 rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-200 font-semibold text-xs cursor-pointer"
                  >
                    断点续跑/重试失败
                  </button>
                )}
              </>
            )}
            <ExportToolbar title="wavecraft_batch_summary" rows={batchRows} />
          </div>
        </div>
        }
        bodyClassName="p-4 space-y-3 flex flex-col"
      >

        {/* Folder scanner */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            value={batchScanDir}
            onChange={(e) => setBatchScanDir(e.target.value)}
            placeholder="输入包含波函数文件的文件夹路径，或点击右侧「浏览目录」/「扫描目录」..."
            className="flex-1 min-w-[240px] bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs font-mono text-slate-200"
          />
          <button
            type="button"
            disabled={browsingBatchDir}
            onClick={handleBrowseBatchDir}
            className="px-3 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-xs text-sky-200 cursor-pointer flex items-center gap-1.5 font-semibold disabled:opacity-50"
          >
            {browsingBatchDir ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FolderOpen className="w-3.5 h-3.5" />}
            <span>浏览目录</span>
          </button>
          <label className="flex items-center gap-1 text-xs text-slate-400 cursor-pointer">
            <input type="checkbox" checked={batchRecursive} onChange={(e) => setBatchRecursive(e.target.checked)} />
            <span>递归子目录</span>
          </label>
          <button
            type="button"
            onClick={handleScanBatchDir}
            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-sky-200 cursor-pointer"
          >
            扫描目录
          </button>
        </div>

        {/* Queue Persistence, Rollback Snapshots & Reproducible Workflow Script Export Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-900/75 border border-slate-800 text-[11px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-slate-300 font-semibold">
              <History className="w-3.5 h-3.5 text-sky-400" />
              <span>状态持久化与回滚:</span>
            </span>
            {persistedBatchJobs.length > 0 && (
              <select
                value={batchJobId || ''}
                onChange={(e) => {
                  const found = persistedBatchJobs.find((j) => j.job_id === e.target.value);
                  if (found) loadPersistedJobIntoUi(found);
                }}
                className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-0.5 text-[11px] text-slate-200"
                title="自动从磁盘恢复历史队列记录"
              >
                {persistedBatchJobs.map((j) => (
                  <option key={j.job_id} value={j.job_id}>
                    {j.job_id} ({j.status} · {j.succeeded}/{j.total})
                  </option>
                ))}
              </select>
            )}
            {batchJobId && batchJobStatus !== 'running' && (
              <>
                <button
                  type="button"
                  onClick={() => handleRollbackBatch('reset_failed')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-amber-200 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>回滚失败项</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleRollbackBatch('reset_all')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>重置全部</span>
                </button>
                {batchSnapshots.length > 0 && (
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value !== '') {
                        handleRollbackBatch('restore_snapshot', Number(e.target.value));
                        e.target.value = '';
                      }
                    }}
                    className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-0.5 text-[11px] text-cyan-200"
                  >
                    <option value="">恢复检查点快照 ({batchSnapshots.length})...</option>
                    {batchSnapshots.map((s, idx) => (
                      <option key={idx} value={idx}>
                        #{idx + 1} {s.label} ({s.succeeded}/{s.rows.length})
                      </option>
                    ))}
                  </select>
                )}
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-slate-400">
              <FileCode className="w-3.5 h-3.5 text-emerald-400" />
              <span>导出工作流脚本:</span>
            </span>
            {(['py', 'sh', 'bat', 'json'] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => handleExportBatchWorkflowScript(fmt)}
                className="px-2 py-0.5 rounded-lg bg-slate-950 hover:bg-emerald-500/20 border border-slate-700 hover:border-emerald-400/40 text-slate-200 font-mono cursor-pointer"
              >
                .{fmt}
              </button>
            ))}
            <label className="px-2 py-0.5 rounded-lg bg-slate-950 hover:bg-sky-500/20 border border-slate-700 hover:border-sky-400/40 text-sky-300 cursor-pointer">
              导入JSON
              <input type="file" accept=".json,application/json" onChange={handleImportBatchJson} className="hidden" />
            </label>
          </div>
        </div>

        {batchNotice && (
          <div className="px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-xs text-emerald-200">
            {batchNotice}
          </div>
        )}

        {batchProgress.total > 0 && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] font-mono text-slate-300">
              <span>
                队列状态: <b className="text-sky-300">{batchJobStatus || 'ready'}</b> ({batchProgress.done}/{batchProgress.total})
              </span>
              <span>
                成功 <b className="text-emerald-300">{batchProgress.succeeded}</b> · 失败{' '}
                <b className="text-rose-300">{batchProgress.failed}</b>
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-900 overflow-hidden border border-slate-800">
              <div
                className="h-full bg-gradient-to-r from-sky-500 to-emerald-400 transition-all duration-300"
                style={{ width: `${Math.min(100, (batchProgress.done / Math.max(1, batchProgress.total)) * 100)}%` }}
              />
            </div>
          </div>
        )}

        <textarea
          value={batchPathsText}
          onChange={(e) => setBatchPathsText(e.target.value)}
          rows={3}
          className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-xs font-mono text-slate-200"
          placeholder="每行输入一个波函数文件绝对路径 (.fchk / .wfn / .gbw / .molden / .chk)..."
        />

        {batchRows.length > 0 && (
          <div className="flex-1 min-h-[140px] overflow-auto rounded-xl border border-slate-800">
            <table className="w-full text-xs font-mono">
              <thead className="bg-slate-900 text-slate-400 sticky top-0">
                <tr>
                  <th className="py-2 px-3 text-left">分子</th>
                  <th className="py-2 px-2 text-center">状态</th>
                  <th className="py-2 px-3 text-right">原子数</th>
                  <th className="py-2 px-3 text-right">HOMO (eV)</th>
                  <th className="py-2 px-3 text-right">LUMO (eV)</th>
                  <th className="py-2 px-3 text-right">Gap (eV)</th>
                  <th className="py-2 px-3 text-right">Dipole (D)</th>
                  <th className="py-2 px-3 text-right">MPP (Å)</th>
                  <th className="py-2 px-3 text-right">SDP (Å)</th>
                  {batchIncludeEsp && <th className="py-2 px-3 text-right">Vs,min / Vs,max / MPI</th>}
                  <th className="py-2 px-3 text-left">备注 / 错误</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {batchRows.map((r) => (
                  <tr key={r.file_path} className="hover:bg-slate-900/50">
                    <td className="py-1.5 px-3 text-slate-100 font-semibold">{r.name}</td>
                    <td className="py-1.5 px-2 text-center">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] ${
                          r.status === 'done'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : r.status === 'error'
                              ? 'bg-rose-500/15 text-rose-300'
                              : r.status === 'running'
                                ? 'bg-sky-500/20 text-sky-300'
                                : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {r.status || 'done'}
                      </span>
                    </td>
                    <td className="py-1.5 px-3 text-right text-slate-300">{r.atom_count}</td>
                    <td className="py-1.5 px-3 text-right text-sky-300">{r.homo_ev?.toFixed(2) ?? '—'}</td>
                    <td className="py-1.5 px-3 text-right text-emerald-300">{r.lumo_ev?.toFixed(2) ?? '—'}</td>
                    <td className="py-1.5 px-3 text-right text-amber-300">{r.gap_ev?.toFixed(2) ?? '—'}</td>
                    <td className="py-1.5 px-3 text-right text-violet-300">{r.dipole_debye?.toFixed(2) ?? '—'}</td>
                    <td className="py-1.5 px-3 text-right text-amber-200">{r.mpp_angstrom?.toFixed(3) ?? '—'}</td>
                    <td className="py-1.5 px-3 text-right text-cyan-200">{r.sdp_angstrom?.toFixed(3) ?? '—'}</td>
                    {batchIncludeEsp && (
                      <td className="py-1.5 px-3 text-right text-rose-300">
                        {r.esp
                          ? `${r.esp.vs_min_kcal?.toFixed(1) ?? '—'} / ${r.esp.vs_max_kcal?.toFixed(1) ?? '—'} / ${r.esp.mpi_kcal?.toFixed(2) ?? '—'}`
                          : '—'}
                      </td>
                    )}
                    <td className="py-1.5 px-3 text-left text-[11px] text-rose-300 max-w-[220px] truncate" title={r.error || ''}>
                      {r.error || (r.duration_ms ? `${(r.duration_ms / 1000).toFixed(1)}s` : '—')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ResizablePanel>

      {/* P2: Excited-State Electron-Hole (Menu 18-1) & NTO (Menu 18-6) */}
      <ExcitedStatePanel inspection={inspection} />

      {/* Multiwfn 2026.12.21+: POD2L / DIPRO Electronic Coupling (Menu 300-12) */}
      <ResizablePanel
        storageKey="adv_coupling_panel"
        defaultHeight={560}
        minHeight={320}
        className="glass-panel rounded-2xl p-4"
        bodyClassName="overflow-y-auto pr-1"
      >
        <ElectronicCouplingPanel inspection={inspection} onStdout={(s) => setStdout(s)} />
      </ResizablePanel>

      {/* Reaction & Excited-State Energy Profile + Origin plot.txt / scatter.txt Export */}
      <ResizablePanel
        storageKey="adv_energy_profile_panel"
        defaultHeight={680}
        minHeight={360}
        className="glass-panel rounded-2xl p-4"
        bodyClassName="overflow-y-auto pr-1"
      >
        <EnergyProfilePanel />
      </ResizablePanel>

      {/* P2: PBC Band Structure + PDOS Linked Chart (Experimental) */}
      <PbcBandDosPanel />
    </div>
  );
};


export { FunctionMenuWorkspace } from './MenuExplorerWorkspace';
