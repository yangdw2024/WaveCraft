import { useMemo, useRef, useState } from 'react';
import { api } from '../../api/client';
import type {
  EspHistogramBin,
  EspSuiteDataset,
  MoleculeInspection,
} from '../../types/quantum';
import { getErrorMessage } from '../../utils/error';
import {
  ESP_BAR_PALETTES,
  JOURNAL_MULTI_PALETTES,
  sampleEspBarColor,
} from '../../utils/espColormaps';
import {
  DEFAULT_STYLE,
  DESCRIPTOR_ROWS,
  fmtNum,
  type CompareLayout,
  type HistogramStyle,
  type InputMode,
  type LoadedEspEntry,
} from './espSuiteHelpers';

export function useEspSuiteController(inspection: MoleculeInspection | null) {
  const [inputMode, setInputMode] = useState<InputMode>('run');

  // Mode A: One-click universal Multiwfn Menu 12 runner
  const [isoVal, setIsoVal] = useState<number>(0.001);
  const [spacing, setSpacing] = useState<number>(0.25);
  const [fragment, setFragment] = useState<string>('all');
  const [nBins, setNBins] = useState<number>(10);
  const [runRangeMin, setRunRangeMin] = useState<number>(-45);
  const [runRangeMax, setRunRangeMax] = useState<number>(45);
  const [exportCubes, setExportCubes] = useState<boolean>(false);

  // Mode B: Import existing folder
  const [dirInput, setDirInput] = useState('');

  // Mode C: Paste Multiwfn text
  const [pasteLabel, setPasteLabel] = useState('');
  const [pasteText, setPasteText] = useState('');

  const [entries, setEntries] = useState<LoadedEspEntry[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [layout, setLayout] = useState<CompareLayout>('single');
  const [busy, setBusy] = useState(false);
  const [rebinBusy, setRebinBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [style, setStyle] = useState<HistogramStyle>(DEFAULT_STYLE);

  // Streaming vtx.pdb re-bin params
  const [binWidth, setBinWidth] = useState<number>(5);
  const [xMin, setXMin] = useState<number>(-35);
  const [xMax, setXMax] = useState<number>(35);

  // Universal portable VMD options
  const [extremaFilter, setExtremaFilter] = useState<'all' | 'max' | 'min'>('all');
  const [tclIso, setTclIso] = useState<number>(0.001);
  const [tclLowAu, setTclLowAu] = useState<number>(-0.042);
  const [tclHighAu, setTclHighAu] = useState<number>(0.028);
  const [tclColorMethod, setTclColorMethod] = useState<string>('BWR');
  const [tclMaterial, setTclMaterial] = useState<string>('EdgyGlass');
  const [tclOpacity, setTclOpacity] = useState<number>(0.7);
  const [tclRes, setTclRes] = useState<number>(1600);
  const [tclShowExtrema, setTclShowExtrema] = useState<boolean>(true);
  const [tclBusy, setTclBusy] = useState(false);
  const [copiedTcl, setCopiedTcl] = useState(false);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const hasWavefunction = Boolean(inspection && inspection.capabilities?.has_wavefunction !== false);

  const activeEntry = useMemo(
    () => entries.find((e) => e.id === activeId) ?? entries[0] ?? null,
    [entries, activeId],
  );

  const upsertDataset = (data: EspSuiteDataset, customName?: string) => {
    setEntries((prev) => {
      const palette =
        JOURNAL_MULTI_PALETTES[style.multiPaletteKey]?.colors ??
        JOURNAL_MULTI_PALETTES.npg.colors;
      const existingIdx =
        data.source_mode !== 'pasted-text'
          ? prev.findIndex((item) => item.dataset.dir_path === data.dir_path)
          : -1;
      if (existingIdx >= 0) {
        const next = [...prev];
        next[existingIdx] = { ...next[existingIdx], dataset: data };
        setActiveId(next[existingIdx].id);
        return next;
      }
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const color = palette[prev.length % palette.length];
      const nextEntry: LoadedEspEntry = {
        id,
        dataset: data,
        displayName: customName?.trim() || data.label,
        color,
      };
      if (prev.length >= 1 && layout === 'single') {
        setLayout('grouped');
      }
      setActiveId(id);
      return [...prev, nextEntry];
    });
  };

  const applyJournalPalette = (key: string) => {
    const colors = JOURNAL_MULTI_PALETTES[key]?.colors;
    if (!colors) return;
    setStyle((prev) => ({ ...prev, multiPaletteKey: key }));
    setEntries((prev) =>
      prev.map((item, idx) => ({ ...item, color: colors[idx % colors.length] })),
    );
  };

  const handleRunMenu12 = async () => {
    if (!inspection) return;
    setBusy(true);
    setError(null);
    try {
      const data = await api.runEspSuiteMenu12({
        file_path: inspection.file_path,
        isovalue: isoVal,
        grid_spacing: spacing,
        fragment: fragment.trim() || 'all',
        range_min_kcal: runRangeMin,
        range_max_kcal: runRangeMax,
        n_bins: nBins,
        export_cubes: exportCubes,
      });
      setXMin(runRangeMin);
      setXMax(runRangeMax);
      setBinWidth(Math.max(0.5, Number(((runRangeMax - runRangeMin) / Math.max(2, nBins)).toFixed(2))));
      upsertDataset(data);
    } catch (e: unknown) {
      setError(getErrorMessage(e, '运行 Multiwfn Menu 12 ESP 工作流失败'));
    } finally {
      setBusy(false);
    }
  };

  const loadFolder = async (folderPath: string) => {
    const trimmed = folderPath.trim();
    if (!trimmed) return;
    setBusy(true);
    setError(null);
    try {
      const data = await api.loadEspSuiteFolder({
        dir_path: trimmed,
        bin_width: binWidth,
        x_min: xMin,
        x_max: xMax,
        isovalue: tclIso,
        color_low_au: tclLowAu,
        color_high_au: tclHighAu,
      });
      upsertDataset(data);
      setDirInput('');
    } catch (e: unknown) {
      setError(getErrorMessage(e, '载入 ESP 目录失败'));
    } finally {
      setBusy(false);
    }
  };

  const handlePickFolder = async () => {
    try {
      const res = await api.openNativeFolderDialog();
      if (!res.cancelled && res.dir_path) {
        await loadFolder(res.dir_path);
      }
    } catch (e: unknown) {
      setError(getErrorMessage(e, '打开系统目录选择器失败'));
    }
  };

  const handleParsePasted = async () => {
    if (!pasteText.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const data = await api.parseEspSuiteText({
        label: pasteLabel.trim() || `mol_${entries.length + 1}`,
        sum_text: pasteText,
        surfarea_text: pasteText,
      });
      upsertDataset(data, pasteLabel.trim() || undefined);
      setPasteLabel('');
      setPasteText('');
    } catch (e: unknown) {
      setError(getErrorMessage(e, '解析粘贴文本失败'));
    } finally {
      setBusy(false);
    }
  };

  const handleRebinAll = async () => {
    if (entries.length === 0) return;
    setRebinBusy(true);
    setError(null);
    try {
      const updated = await Promise.all(
        entries.map(async (entry) => {
          const vtxPath = entry.dataset.files.vtx_pdb;
          if (!vtxPath) return entry;
          const res = await api.rebinEspSuite({
            vtx_pdb_path: vtxPath,
            bin_width: binWidth,
            x_min: xMin,
            x_max: xMax,
          });
          return {
            ...entry,
            dataset: {
              ...entry.dataset,
              histogram: res.histogram,
              vtx_count: res.vtx_count,
              vtx_min_kcal: res.vtx_min_kcal,
              vtx_max_kcal: res.vtx_max_kcal,
            },
          };
        }),
      );
      setEntries(updated);
      setStyle((prev) => ({ ...prev, dataSource: 'vtx' }));
    } catch (e: unknown) {
      setError(getErrorMessage(e, '重分箱失败'));
    } finally {
      setRebinBusy(false);
    }
  };

  const handleRegenerateTcl = async () => {
    if (!activeEntry) return;
    setTclBusy(true);
    setError(null);
    try {
      const f = activeEntry.dataset.files;
      const baseOf = (p?: string | null) =>
        p ? p.split(/[/\\]/).pop() || undefined : undefined;
      const res = await api.generateEspSuiteVmdTcl({
        prefix: activeEntry.displayName || activeEntry.dataset.label,
        isovalue: tclIso,
        color_low_au: tclLowAu,
        color_high_au: tclHighAu,
        color_method: tclColorMethod,
        material: tclMaterial,
        opacity: tclOpacity,
        resolution: tclRes,
        show_extrema: tclShowExtrema,
        mol_pdb: baseOf(f.mol_pdb),
        density_cub: baseOf(f.density_cub),
        totesp_cub: baseOf(f.totesp_cub),
        surfanalysis_pdb: baseOf(f.surfanalysis_pdb),
      });
      setEntries((prev) =>
        prev.map((item) =>
          item.id === activeEntry.id
            ? { ...item, dataset: { ...item.dataset, vmd_tcl: res.vmd_tcl } }
            : item,
        ),
      );
    } catch (e: unknown) {
      setError(getErrorMessage(e, '生成 VMD 脚本失败'));
    } finally {
      setTclBusy(false);
    }
  };

  const getBins = (entry: LoadedEspEntry): EspHistogramBin[] => {
    if (style.dataSource === 'surfarea' && entry.dataset.surfarea_bins.length > 0) {
      return entry.dataset.surfarea_bins;
    }
    if (style.dataSource === 'vtx' && entry.dataset.histogram.length > 0) {
      return entry.dataset.histogram;
    }
    // auto: prefer exact Multiwfn 12->9 integrated area table when live/pasted, else vtx.pdb histogram
    if (
      (entry.dataset.source_mode === 'menu12-live' ||
        entry.dataset.source_mode === 'pasted-text') &&
      entry.dataset.surfarea_bins.length > 0
    ) {
      return entry.dataset.surfarea_bins;
    }
    return entry.dataset.histogram.length > 0
      ? entry.dataset.histogram
      : entry.dataset.surfarea_bins;
  };

  const getBarFill = (
    entry: LoadedEspEntry,
    bin: EspHistogramBin,
    rangeMin: number,
    rangeMax: number,
  ) => {
    const span = Math.max(1e-6, rangeMax - rangeMin);
    const t = (bin.center_kcal - rangeMin) / span;
    return sampleEspBarColor(style.barColorMode, t, entry.color, style.customStops);
  };

  const removeEntry = (id: string) => {
    setEntries((prev) => {
      const next = prev.filter((e) => e.id !== id);
      if (activeId === id) {
        setActiveId(next[0]?.id ?? null);
      }
      if (next.length <= 1) {
        setLayout('single');
      }
      return next;
    });
  };

  const descriptorExportRows = useMemo(() => {
    return DESCRIPTOR_ROWS.map((row) => {
      const obj: Record<string, string> = {
        描述符: row.label,
        单位: row.unit,
      };
      entries.forEach((e) => {
        obj[e.displayName] = fmtNum(e.dataset.descriptors[row.key], row.digits);
      });
      return obj;
    });
  }, [entries]);

  const filteredExtrema = useMemo(() => {
    if (!activeEntry) return [];
    const list = activeEntry.dataset.extrema;
    const filtered =
      extremaFilter === 'all' ? list : list.filter((pt) => pt.kind === extremaFilter);
    return [...filtered].sort((a, b) => Math.abs(b.value_kcal) - Math.abs(a.value_kcal));
  }, [activeEntry, extremaFilter]);

  const extremaExportRows = useMemo(
    () =>
      filteredExtrema.map((pt) => ({
        序号: pt.index,
        类型: pt.kind === 'max' ? '极大值 (Vs,max)' : '极小值 (Vs,min)',
        'X (Å)': pt.x.toFixed(3),
        'Y (Å)': pt.y.toFixed(3),
        'Z (Å)': pt.z.toFixed(3),
        'ESP (kcal/mol)': pt.value_kcal.toFixed(2),
      })),
    [filteredExtrema],
  );

  const isDarkBg = style.bg === 'dark';
  const fgColor = isDarkBg ? '#f1f5f9' : '#111827';
  const gridColor = isDarkBg ? '#334155' : '#e5e7eb';
  const bgFill =
    style.bg === 'transparent' ? 'none' : isDarkBg ? '#0f172a' : '#ffffff';

  const activePaletteDef = ESP_BAR_PALETTES.find((p) => p.id === style.barColorMode);
  const activeColorbarGradient =
    style.barColorMode === 'custom-gradient'
      ? `linear-gradient(90deg, ${style.customStops[0]}, ${style.customStops[1]}, ${style.customStops[2]})`
      : activePaletteDef?.preview;


  const activeSourceLabel = activeEntry
    ? style.dataSource === 'surfarea' ||
      (style.dataSource === 'auto' &&
        (activeEntry.dataset.source_mode === 'menu12-live' ||
          activeEntry.dataset.source_mode === 'pasted-text') &&
        activeEntry.dataset.surfarea_bins.length > 0)
      ? `Multiwfn 12→9 原生精确区间表 (${getBins(activeEntry).length} 档)`
      : `vtx.pdb 流式直方图 (${activeEntry.dataset.vtx_count.toLocaleString()} 顶点，实测 ${fmtNum(activeEntry.dataset.vtx_min_kcal, 2)} ~ ${fmtNum(activeEntry.dataset.vtx_max_kcal, 2)} kcal/mol)`
    : '';


  return {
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
    activeId,
    setActiveId,
    layout,
    setLayout,
    busy,
    rebinBusy,
    error,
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
    extremaFilter,
    setExtremaFilter,
    tclIso,
    setTclIso,
    tclLowAu,
    setTclLowAu,
    tclHighAu,
    setTclHighAu,
    tclColorMethod,
    setTclColorMethod,
    tclMaterial,
    setTclMaterial,
    tclOpacity,
    setTclOpacity,
    tclRes,
    setTclRes,
    tclShowExtrema,
    setTclShowExtrema,
    tclBusy,
    copiedTcl,
    setCopiedTcl,
    svgRef,
    hasWavefunction,
    activeEntry,
    applyJournalPalette,
    handleRunMenu12,
    loadFolder,
    handlePickFolder,
    handleParsePasted,
    handleRebinAll,
    handleRegenerateTcl,
    getBins,
    getBarFill,
    removeEntry,
    descriptorExportRows,
    filteredExtrema,
    extremaExportRows,
    isDarkBg,
    fgColor,
    gridColor,
    bgFill,
    activePaletteDef,
    activeColorbarGradient,
    activeSourceLabel,
  };
}

export type EspSuiteController = ReturnType<typeof useEspSuiteController>;
