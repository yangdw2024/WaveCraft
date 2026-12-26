import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Download,
  FilePlus2,
  FolderOpen,
  Loader2,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { api } from '../api/client';
import {
  CHART_STYLE_PRESETS,
  type ChartStylePreset,
} from '../utils/chartTheme';
import {
  HA_TO_UNIT,
  buildCombinedOriginWorksheetTxt,
  buildOriginPlotAndScatterTxt,
  convertEnergyUnit,
  convertHartreeDelta,
  createDemoEnergyPathways,
  type EnergyPathway,
  type EnergyStepNode,
  type EnergyUnit,
} from '../utils/energyProfile';
import { getErrorMessage } from '../utils/error';
import { FloatingPlotCard } from './FloatingPlotCard';

const ENERGY_PROFILE_STORAGE_KEY = 'wavecraft_energy_profile_state_v1';

const PATHWAY_COLORS = [
  '#0072B2', // Okabe-Ito Blue
  '#D55E00', // Okabe-Ito Vermilion
  '#009E73', // Okabe-Ito Bluish Green
  '#CC79A7', // Okabe-Ito Reddish Purple
  '#E69F00', // Okabe-Ito Orange
  '#111827', // Classic Ink
];

type ConnectorMode = 'dashed' | 'solid' | 'bezier';
type ThermoField = 'gibbs' | 'electronic' | 'enthalpy' | 'zpe';

function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const EnergyProfilePanel: React.FC = () => {
  const [pathways, setPathways] = useState<EnergyPathway[]>(() => {
    try {
      const raw = localStorage.getItem(ENERGY_PROFILE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.pathways) && parsed.pathways.length > 0) {
          return parsed.pathways;
        }
      }
    } catch {
      // ignore storage errors
    }
    return createDemoEnergyPathways();
  });
  const [activePathId, setActivePathId] = useState<string>(() => pathways[0]?.id || 'path-s0');
  const [unit, setUnit] = useState<EnergyUnit>(() => {
    try {
      const raw = localStorage.getItem(ENERGY_PROFILE_STORAGE_KEY);
      const u = raw ? JSON.parse(raw)?.unit : null;
      if (u === 'kcal/mol' || u === 'kJ/mol' || u === 'eV' || u === 'cm-1') return u;
    } catch {
      // ignore
    }
    return 'kcal/mol';
  });
  const [thermoField, setThermoField] = useState<ThermoField>('gibbs');
  const [includeExcited, setIncludeExcited] = useState<boolean>(true);
  const [presetKey, setPresetKey] = useState<string>('acs-bold');
  const [connectorMode, setConnectorMode] = useState<ConnectorMode>('dashed');
  const [plateauWidth, setPlateauWidth] = useState<number>(0.44);
  const [plateauStroke, setPlateauStroke] = useState<number>(3.6);
  const [decimals, setDecimals] = useState<number>(1);
  const [showValues, setShowValues] = useState<boolean>(true);
  const [showTsBadge, setShowTsBadge] = useState<boolean>(true);
  const [showGrid, setShowGrid] = useState<boolean>(false);
  const [reverseY, setReverseY] = useState<boolean>(false);
  const [yMinInput, setYMinInput] = useState<string>('');
  const [yMaxInput, setYMaxInput] = useState<string>('');
  const [yTitle, setYTitle] = useState<string>('Relative Free Energy ΔG');
  const [showStyleCard, setShowStyleCard] = useState<boolean>(false);

  const [batchPathsText, setBatchPathsText] = useState<string>('');
  const [extracting, setExtracting] = useState<boolean>(false);
  const [extractMsg, setExtractMsg] = useState<string | null>(null);
  const [extractWarnings, setExtractWarnings] = useState<string[]>([]);
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(
        ENERGY_PROFILE_STORAGE_KEY,
        JSON.stringify({ pathways, unit, yTitle }),
      );
    } catch {
      // ignore quota errors
    }
  }, [pathways, unit, yTitle]);

  const handleUnitChange = (nextUnit: EnergyUnit) => {
    if (nextUnit === unit) return;
    setPathways((prev) =>
      prev.map((p) => ({
        ...p,
        steps: p.steps.map((s) => ({
          ...s,
          energy: Number(convertEnergyUnit(s.energy, unit, nextUnit).toFixed(decimals >= 2 ? decimals : 2)),
        })),
      })),
    );
    setYMinInput('');
    setYMaxInput('');
    setUnit(nextUnit);
  };

  const chartStyle: ChartStylePreset['config'] = useMemo(
    () => (CHART_STYLE_PRESETS.find((p) => p.id === presetKey) || CHART_STYLE_PRESETS[0]).config,
    [presetKey],
  );

  const activePath = useMemo(
    () => pathways.find((p) => p.id === activePathId) || pathways[0] || null,
    [pathways, activePathId],
  );

  const handleBrowseAddFile = async () => {
    try {
      const res = await api.openNativeFileDialog({ multiple: true });
      const fps = res.file_paths && res.file_paths.length > 0
        ? res.file_paths
        : res.file_path
          ? [res.file_path]
          : [];
      if (fps.length > 0) {
        setBatchPathsText((prev) => {
          const existing = prev.trim();
          return existing ? `${existing}\n${fps.join('\n')}` : fps.join('\n');
        });
      }
    } catch (e) {
      setExtractMsg(`无法打开文件对话框：${getErrorMessage(e)}`);
    }
  };

  const handleExtractFromLogs = async () => {
    const paths = batchPathsText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (paths.length === 0) {
      setExtractMsg('请先添加至少一个 Gaussian / ORCA 输出文件路径（每行一个）');
      return;
    }
    setExtracting(true);
    setExtractMsg(null);
    setExtractWarnings([]);
    try {
      const res = await api.extractEnergyProfile(paths);
      if (res.points.length === 0) {
        const errDetail = res.errors.map((e) => `${e.file_path}: ${e.error}`).join('；');
        setExtractMsg(`未能提取到有效能量：${errDetail || '无有效文件'}`);
        return;
      }

      const warningsList: string[] = [];
      for (const pt of res.points) {
        if (pt.warnings && pt.warnings.length > 0) {
          for (const w of pt.warnings) warningsList.push(`[${pt.label}] ${w}`);
        } else if (pt.normal_termination === false) {
          warningsList.push(`[${pt.label}] 文件未正常结束 (non-normal termination)，请核实结果可靠性。`);
        }
      }

      // P0-03: Forbid silent mixing of thermal G/H/ZPE with bare electronic energy E_elec!
      const rawFieldOf = (pt: (typeof res.points)[number], field: ThermoField): number | null => {
        if (field === 'gibbs') return pt.gibbs_free_energy_ha ?? null;
        if (field === 'enthalpy') return pt.enthalpy_ha ?? null;
        if (field === 'zpe') return pt.zpe_corrected_ha ?? null;
        return pt.electronic_energy_ha ?? null;
      };

      let effectiveField: ThermoField = thermoField;
      if (thermoField !== 'electronic') {
        const missingThermo = res.points.filter((pt) => rawFieldOf(pt, thermoField) === null);
        if (missingThermo.length > 0) {
          warningsList.unshift(
            `已禁止混用热化学能与纯电子能：以下 ${missingThermo.length} 个文件缺少 ${thermoField.toUpperCase()} 数据（${missingThermo.map((p) => p.label).join(', ')}），全部驻点已统一回退为纯电子能 (ΔE_elec) 以保证物理基准一致。`,
          );
          effectiveField = 'electronic';
        }
      }

      const validPts = res.points
        .map((pt, i) => ({ pt, rawHa: rawFieldOf(pt, effectiveField), idx: i }))
        .filter((x) => x.rawHa !== null);

      if (validPts.length === 0) {
        setExtractMsg('文件中未找到 SCF / Gibbs 能量记录');
        setExtractWarnings(warningsList);
        return;
      }

      const refHa = validPts[0].rawHa as number;
      const groundSteps: EnergyStepNode[] = validPts.map(({ pt, rawHa, idx }) => ({
        id: `ext-g-${idx}-${Date.now()}`,
        xIndex: idx,
        label: pt.is_ts && !pt.label.toUpperCase().includes('TS') ? `${pt.label} (TS)` : pt.label,
        energy: Number(convertHartreeDelta((rawHa as number) - refHa, unit).toFixed(2)),
        isTs: pt.is_ts,
        sourceFile: pt.file_path,
      }));

      const groundName =
        effectiveField === 'gibbs'
          ? 'S0 自由能路径 (ΔG)'
          : effectiveField === 'enthalpy'
            ? 'S0 热焓路径 (ΔH)'
            : effectiveField === 'zpe'
              ? 'S0 零点能路径 (ΔE+ZPE)'
              : 'S0 电子能路径 (ΔE)';

      const newPathways: EnergyPathway[] = [
        {
          id: `path-ground-${Date.now()}`,
          name: groundName,
          color: PATHWAY_COLORS[0],
          steps: groundSteps,
        },
      ];

      // P0-03: Align S1/T1 excited-state energies consistently on top of each point's ground baseline:
      // ΔE(S1/T1) = (groundHa - refHa) + E_exc(eV) / HA_TO_UNIT['eV']
      // Never subtract Gibbs G from raw TD-DFT electronic total energy!
      if (includeExcited) {
        const s1Steps: EnergyStepNode[] = [];
        const t1Steps: EnergyStepNode[] = [];
        validPts.forEach(({ pt, rawHa, idx }) => {
          const groundDeltaHa = (rawHa as number) - refHa;
          const s1 =
            pt.excited_states.find((s) => s.spin_label.startsWith('S')) ||
            pt.excited_states.find((s) => !s.spin_label.startsWith('T'));
          const t1 = pt.excited_states.find((s) => s.spin_label.startsWith('T'));
          if (s1 && Number.isFinite(s1.excitation_ev)) {
            const s1DeltaHa = groundDeltaHa + s1.excitation_ev / HA_TO_UNIT['eV'];
            s1Steps.push({
              id: `ext-s1-${idx}-${Date.now()}`,
              xIndex: idx,
              label: `${pt.label} (${s1.spin_label})`,
              energy: Number(convertHartreeDelta(s1DeltaHa, unit).toFixed(2)),
              isTs: pt.is_ts,
              sourceFile: pt.file_path,
            });
          }
          if (t1 && Number.isFinite(t1.excitation_ev)) {
            const t1DeltaHa = groundDeltaHa + t1.excitation_ev / HA_TO_UNIT['eV'];
            t1Steps.push({
              id: `ext-t1-${idx}-${Date.now()}`,
              xIndex: idx,
              label: `${pt.label} (${t1.spin_label})`,
              energy: Number(convertHartreeDelta(t1DeltaHa, unit).toFixed(2)),
              isTs: pt.is_ts,
              sourceFile: pt.file_path,
            });
          }
        });
        if (s1Steps.length > 0) {
          newPathways.push({
            id: `path-s1-${Date.now()}`,
            name: 'S1 激发态路径',
            color: PATHWAY_COLORS[1],
            steps: s1Steps,
          });
        }
        if (t1Steps.length > 0) {
          newPathways.push({
            id: `path-t1-${Date.now()}`,
            name: 'T1 三重态路径',
            color: PATHWAY_COLORS[2],
            dashed: true,
            steps: t1Steps,
          });
        }
      }

      setPathways(newPathways);
      setActivePathId(newPathways[0].id);
      setYTitle(effectiveField === 'gibbs' ? 'Relative Free Energy ΔG' : 'Relative Energy ΔE');
      setExtractWarnings(warningsList);
      const tsCount = validPts.filter((x) => x.pt.is_ts).length;
      const errNote = res.errors.length > 0 ? `（跳过 ${res.errors.length} 个异常文件）` : '';
      setExtractMsg(
        `已从 ${validPts.length} 个量子化学输出文件提取相对能量（参考态：${validPts[0].pt.label} = 0.0 ${unit}，口径：${effectiveField}，自动识别 ${tsCount} 个 TS 过渡态）${errNote}`,
      );
    } catch (e) {
      setExtractMsg(`提取失败：${getErrorMessage(e)}`);
    } finally {
      setExtracting(false);
    }
  };

  const moveStep = (pathId: string, stepId: string, delta: -1 | 1) => {
    const target = pathways.find((p) => p.id === pathId);
    if (!target) return;
    const sorted = [...target.steps].sort((a, b) => a.xIndex - b.xIndex);
    const pos = sorted.findIndex((s) => s.id === stepId);
    const swapPos = pos + delta;
    if (pos < 0 || swapPos < 0 || swapPos >= sorted.length) return;
    const curX = sorted[pos].xIndex;
    const otherX = sorted[swapPos].xIndex;
    const otherId = sorted[swapPos].id;
    updatePathway(pathId, {
      steps: target.steps.map((s) => {
        if (s.id === stepId) return { ...s, xIndex: otherX };
        if (s.id === otherId) return { ...s, xIndex: curX };
        return s;
      }),
    });
  };

  const handleExportProjectJson = () => {
    downloadTextFile(
      'wavecraft_energy_profile.wavecraft.json',
      JSON.stringify({ version: 1, unit, yTitle, pathways }, null, 2),
      'application/json;charset=utf-8',
    );
  };

  const handleImportProjectJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (Array.isArray(parsed?.pathways) && parsed.pathways.length > 0) {
        setPathways(parsed.pathways);
        setActivePathId(parsed.pathways[0].id);
        if (parsed.unit === 'kcal/mol' || parsed.unit === 'kJ/mol' || parsed.unit === 'eV' || parsed.unit === 'cm-1') {
          setUnit(parsed.unit);
        }
        if (typeof parsed.yTitle === 'string' && parsed.yTitle.trim()) {
          setYTitle(parsed.yTitle);
        }
        setExtractMsg(`已导入能垒工程文件 ${file.name}（${parsed.pathways.length} 条路径）`);
      }
    } catch (err) {
      setExtractMsg(`导入能垒 JSON 失败：${getErrorMessage(err)}`);
    }
  };

  const addPathway = () => {
    const idx = pathways.length;
    const id = `path-${Date.now()}`;
    const next: EnergyPathway = {
      id,
      name: `路径 ${idx + 1}`,
      color: PATHWAY_COLORS[idx % PATHWAY_COLORS.length],
      steps: [
        { id: `${id}-0`, xIndex: 0, label: 'R', energy: 0 },
        { id: `${id}-1`, xIndex: 1, label: 'TS', energy: 15, isTs: true },
        { id: `${id}-2`, xIndex: 2, label: 'P', energy: -5 },
      ],
    };
    setPathways((prev) => [...prev, next]);
    setActivePathId(id);
  };

  const removePathway = (id: string) => {
    if (pathways.length <= 1) return;
    const remaining = pathways.filter((p) => p.id !== id);
    setPathways(remaining);
    if (activePathId === id) setActivePathId(remaining[0].id);
  };

  const updatePathway = (id: string, patch: Partial<EnergyPathway>) => {
    setPathways((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  const addStep = (pathId: string) => {
    const target = pathways.find((p) => p.id === pathId);
    if (!target) return;
    const nextX = target.steps.length > 0 ? Math.max(...target.steps.map((s) => s.xIndex)) + 1 : 0;
    updatePathway(pathId, {
      steps: [
        ...target.steps,
        { id: `step-${Date.now()}`, xIndex: nextX, label: `S${nextX}`, energy: 0 },
      ],
    });
  };

  const updateStep = (pathId: string, stepId: string, patch: Partial<EnergyStepNode>) => {
    const target = pathways.find((p) => p.id === pathId);
    if (!target) return;
    updatePathway(pathId, {
      steps: target.steps.map((s) => (s.id === stepId ? { ...s, ...patch } : s)),
    });
  };

  const deleteStep = (pathId: string, stepId: string) => {
    const target = pathways.find((p) => p.id === pathId);
    if (!target) return;
    updatePathway(pathId, { steps: target.steps.filter((s) => s.id !== stepId) });
  };

  // Compute SVG geometry
  const svgW = 860;
  const svgH = 440;
  const margin = { top: 44, right: 32, bottom: 54, left: 78 };
  const plotW = svgW - margin.left - margin.right;
  const plotH = svgH - margin.top - margin.bottom;

  const { xMin, xMax, yMin, yMax } = useMemo(() => {
    const allSteps = pathways.flatMap((p) => p.steps);
    if (allSteps.length === 0) {
      return { xMin: -0.6, xMax: 3.6, yMin: -10, yMax: 30 };
    }
    const xs = allSteps.map((s) => s.xIndex);
    const ys = allSteps.map((s) => s.energy);
    const minX = Math.min(...xs) - 0.65;
    const maxX = Math.max(...xs) + 0.65;
    const rawYMin = Math.min(...ys);
    const rawYMax = Math.max(...ys);
    const spanY = Math.max(5, rawYMax - rawYMin);
    const autoYMin = rawYMin - spanY * 0.18;
    const autoYMax = rawYMax + spanY * 0.22;
    const parsedMin = yMinInput.trim() !== '' && Number.isFinite(Number(yMinInput)) ? Number(yMinInput) : autoYMin;
    const parsedMax = yMaxInput.trim() !== '' && Number.isFinite(Number(yMaxInput)) ? Number(yMaxInput) : autoYMax;
    return parsedMax > parsedMin
      ? { xMin: minX, xMax: maxX, yMin: parsedMin, yMax: parsedMax }
      : { xMin: minX, xMax: maxX, yMin: autoYMin, yMax: autoYMax };
  }, [pathways, yMinInput, yMaxInput]);

  const toX = (x: number) => margin.left + ((x - xMin) / Math.max(1e-6, xMax - xMin)) * plotW;
  const toY = (y: number) => {
    const frac = (y - yMin) / Math.max(1e-6, yMax - yMin);
    return reverseY ? margin.top + frac * plotH : margin.top + (1 - frac) * plotH;
  };

  const yTicks = useMemo(() => {
    const count = 6;
    return Array.from({ length: count }, (_, i) => yMin + ((yMax - yMin) * i) / (count - 1));
  }, [yMin, yMax]);

  const exportSvg = () => {
    const svg = svgRef.current;
    if (!svg) return;
    const xml = new XMLSerializer().serializeToString(svg);
    downloadTextFile('wavecraft_energy_profile.svg', xml, 'image/svg+xml;charset=utf-8');
  };

  const exportPng = (scale = 3) => {
    const svg = svgRef.current;
    if (!svg) return;
    const xml = new XMLSerializer().serializeToString(svg);
    const img = new Image();
    const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = svgW * scale;
      canvas.height = svgH * scale;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        if (chartStyle.bgKind !== 'transparent') {
          ctx.fillStyle = chartStyle.bgColor;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0);
        const a = document.createElement('a');
        a.href = canvas.toDataURL('image/png');
        a.download = `wavecraft_energy_profile_${scale}x.png`;
        a.click();
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const exportOriginCombined = () => {
    const txt = buildCombinedOriginWorksheetTxt(pathways, unit, plateauWidth, decimals);
    downloadTextFile('wavecraft_energy_profile_origin_all.txt', txt);
  };

  const exportOriginFiles = (targetPathways: EnergyPathway[]) => {
    for (const p of targetPathways) {
      const { safeSlug, plotTxt, scatterTxt } = buildOriginPlotAndScatterTxt(p, plateauWidth, decimals);
      downloadTextFile(`${safeSlug}_plot.txt`, plotTxt);
      downloadTextFile(`${safeSlug}_scatter.txt`, scatterTxt);
    }
  };

  // Same-xIndex vertical label collision avoidance (minimum 14px separation)
  const labelYOffsetMap = useMemo(() => {
    const byX = new Map<number, Array<{ id: string; py: number }>>();
    for (const p of pathways) {
      for (const s of p.steps) {
        const key = Math.round(s.xIndex * 10);
        const list = byX.get(key) || [];
        list.push({ id: s.id, py: toY(s.energy) });
        byX.set(key, list);
      }
    }
    const offsets = new Map<string, number>();
    for (const list of byX.values()) {
      list.sort((a, b) => a.py - b.py);
      let prevValY = -1e9;
      for (const item of list) {
        let off = 0;
        const desiredValY = item.py - 8;
        if (desiredValY - prevValY < 16) {
          off = prevValY + 16 - desiredValY;
        }
        offsets.set(item.id, off);
        prevValY = desiredValY + off;
      }
    }
    return offsets;
  }, [pathways, yMin, yMax, reverseY]);

  const fontScale = chartStyle.fontScale || 1.1;
  const fontFamily = chartStyle.fontFamily || 'Arial, sans-serif';
  const fontWeight = chartStyle.fontWeight || '700';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold text-slate-100 flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-amber-400" />
            反应与激发态能垒图工坊 (Energy Profile + Origin 导出)
          </h4>
          <p className="text-[11px] text-slate-400">
            支持多电子态 / 多路径对比，一键从 Gaussian / ORCA 日志提取 ΔG / ΔE / TS / S₁ / T₁，直接导出出版级 SVG/PNG 或 Origin 兼容的 plot.txt + scatter.txt。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowStyleCard((v) => !v)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-xs text-slate-100 flex items-center gap-1.5"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-400" /> 绘图样式
          </button>
          <button
            type="button"
            onClick={exportSvg}
            className="px-2.5 py-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/20 text-xs text-cyan-300 flex items-center gap-1"
          >
            <Download className="w-3.5 h-3.5" /> SVG
          </button>
          <button
            type="button"
            onClick={() => exportPng(3)}
            className="px-2.5 py-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-xs text-sky-300 flex items-center gap-1"
          >
            <Download className="w-3.5 h-3.5" /> 3× PNG
          </button>
          <button
            type="button"
            onClick={exportOriginCombined}
            className="px-2.5 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 text-xs text-amber-200 font-semibold flex items-center gap-1"
            title="导出合并单文件 Origin 工作表（含全部路径坐标与标签，避免浏览器拦截多文件下载）"
          >
            <Download className="w-3.5 h-3.5" /> Origin (单文件汇总)
          </button>
          <button
            type="button"
            onClick={handleExportProjectJson}
            className="px-2 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 flex items-center gap-1"
            title="保存能垒工程 JSON 以便日后继续编辑"
          >
            <Download className="w-3.5 h-3.5" /> JSON
          </button>
          <label className="px-2 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 flex items-center gap-1 cursor-pointer">
            <Upload className="w-3.5 h-3.5" /> 导入
            <input type="file" accept=".json" className="hidden" onChange={handleImportProjectJson} />
          </label>
        </div>
      </div>

      {/* Batch log extractor */}
      <div className="rounded-xl border border-slate-700/60 bg-slate-900/45 p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
            <FilePlus2 className="w-3.5 h-3.5 text-emerald-400" />
            从 Gaussian / ORCA 输出文件自动提取能量（第 1 行作为参考态 0.0）
          </span>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={thermoField}
              onChange={(e) => setThermoField(e.target.value as ThermoField)}
              className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
            >
              <option value="gibbs">优先 Gibbs 自由能 (G)</option>
              <option value="electronic">纯电子能 (SCF E)</option>
              <option value="enthalpy">热焓 (H)</option>
              <option value="zpe">零点能校正 (E+ZPE)</option>
            </select>
            <select
              value={unit}
              onChange={(e) => handleUnitChange(e.target.value as EnergyUnit)}
              className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
            >
              <option value="kcal/mol">kcal/mol</option>
              <option value="kJ/mol">kJ/mol</option>
              <option value="eV">eV</option>
              <option value="cm-1">cm⁻¹</option>
            </select>
            <label className="flex items-center gap-1 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={includeExcited}
                onChange={(e) => setIncludeExcited(e.target.checked)}
              />
              自动追加 TD-DFT (S₁/T₁)
            </label>
          </div>
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <textarea
            rows={2}
            value={batchPathsText}
            onChange={(e) => setBatchPathsText(e.target.value)}
            placeholder="每行输入一个 .log / .out / .fchk 路径（按反应坐标顺序：R → TS1 → IM1 → P），或点击右侧「浏览追加」"
            className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-100"
          />
          <div className="flex sm:flex-col gap-1.5">
            <button
              type="button"
              onClick={handleBrowseAddFile}
              className="px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 flex items-center justify-center gap-1 whitespace-nowrap"
            >
              <FolderOpen className="w-3.5 h-3.5" /> 浏览追加
            </button>
            <button
              type="button"
              onClick={handleExtractFromLogs}
              disabled={extracting}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-1 whitespace-nowrap disabled:opacity-50"
            >
              {extracting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <TrendingUp className="w-3.5 h-3.5" />}
              一键提取绘图
            </button>
          </div>
        </div>
        {extractMsg && (
          <div className="text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-2.5 py-1.5">
            {extractMsg}
          </div>
        )}
        {extractWarnings.length > 0 && (
          <div className="text-[11px] text-amber-200 bg-amber-500/10 border border-amber-500/35 rounded-lg px-2.5 py-2 space-y-1">
            <div className="font-semibold flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>能量一致性与收敛性提示 ({extractWarnings.length})</span>
            </div>
            {extractWarnings.map((w, idx) => (
              <div key={idx} className="leading-snug text-amber-100/90">
                • {w}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Publication SVG preview (right-click opens FloatingPlotCard) */}
      <div
        className="w-full max-w-full overflow-auto rounded-xl border border-slate-700/70 bg-slate-950/60 p-2"
        onContextMenu={(e) => {
          e.preventDefault();
          setShowStyleCard(true);
        }}
        title="右键图表可打开可拖动绘图样式卡片"
      >
        <svg
          ref={svgRef}
          width={svgW}
          height={svgH}
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="w-full h-auto block"
          xmlns="http://www.w3.org/2000/svg"
          style={{ background: chartStyle.bgKind === 'transparent' ? 'transparent' : chartStyle.bgColor }}
        >
          {chartStyle.bgKind !== 'transparent' && (
            <rect x={0} y={0} width={svgW} height={svgH} fill={chartStyle.bgColor} />
          )}

          {/* Optional subtle grid */}
          {showGrid &&
            yTicks.map((tv, i) => (
              <line
                key={`g-${i}`}
                x1={margin.left}
                x2={svgW - margin.right}
                y1={toY(tv)}
                y2={toY(tv)}
                stroke={chartStyle.gridColor}
                strokeDasharray="3 3"
                strokeWidth={1}
              />
            ))}

          {/* Plot frame */}
          <rect
            x={margin.left}
            y={margin.top}
            width={plotW}
            height={plotH}
            fill="none"
            stroke={chartStyle.borderColor}
            strokeWidth={1.6}
          />

          {/* Y ticks & labels */}
          {yTicks.map((tv, i) => {
            const py = toY(tv);
            return (
              <g key={`yt-${i}`}>
                <line
                  x1={margin.left}
                  x2={margin.left - 6}
                  y1={py}
                  y2={py}
                  stroke={chartStyle.borderColor}
                  strokeWidth={1.4}
                />
                <text
                  x={margin.left - 10}
                  y={py + 4}
                  textAnchor="end"
                  fontSize={11 * fontScale}
                  fontWeight={fontWeight}
                  fontFamily={fontFamily}
                  fill={chartStyle.textColor}
                >
                  {tv.toFixed(decimals)}
                </text>
              </g>
            );
          })}

          {/* Axis titles */}
          <text
            x={margin.left + plotW / 2}
            y={svgH - 14}
            textAnchor="middle"
            fontSize={12.5 * fontScale}
            fontWeight={fontWeight}
            fontFamily={fontFamily}
            fill={chartStyle.textColor}
          >
            Reaction Coordinate
          </text>
          <text
            x={22}
            y={margin.top + plotH / 2}
            textAnchor="middle"
            fontSize={12.5 * fontScale}
            fontWeight={fontWeight}
            fontFamily={fontFamily}
            fill={chartStyle.textColor}
            transform={`rotate(-90, 22, ${margin.top + plotH / 2})`}
          >
            {`${yTitle} (${unit})`}
          </text>

          {/* Pathways */}
          {pathways.map((p) => {
            const sorted = [...p.steps].sort((a, b) => a.xIndex - b.xIndex);
            const half = plateauWidth / 2;
            return (
              <g key={p.id}>
                {/* Connectors */}
                {sorted.slice(0, -1).map((curr, idx) => {
                  const next = sorted[idx + 1];
                  const x1 = toX(curr.xIndex + half);
                  const y1 = toY(curr.energy);
                  const x2 = toX(next.xIndex - half);
                  const y2 = toY(next.energy);
                  if (connectorMode === 'bezier') {
                    const cx = (x1 + x2) / 2;
                    return (
                      <path
                        key={`c-${curr.id}-${next.id}`}
                        d={`M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`}
                        fill="none"
                        stroke={p.color}
                        strokeWidth={1.8}
                        strokeDasharray={p.dashed ? '6 4' : undefined}
                        opacity={0.85}
                      />
                    );
                  }
                  return (
                    <line
                      key={`c-${curr.id}-${next.id}`}
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={p.color}
                      strokeWidth={1.6}
                      strokeDasharray={connectorMode === 'dashed' || p.dashed ? '5 4' : undefined}
                      opacity={0.85}
                    />
                  );
                })}

                {/* Plateaus & labels */}
                {sorted.map((s) => {
                  const xl = toX(s.xIndex - half);
                  const xr = toX(s.xIndex + half);
                  const xm = (xl + xr) / 2;
                  const py = toY(s.energy);
                  const valText = s.energy.toFixed(decimals);
                  return (
                    <g key={s.id}>
                      <line
                        x1={xl}
                        y1={py}
                        x2={xr}
                        y2={py}
                        stroke={p.color}
                        strokeWidth={plateauStroke}
                        strokeLinecap="round"
                      />
                      {showValues && (
                        <text
                          x={xm}
                          y={py - 8 + (labelYOffsetMap.get(s.id) || 0)}
                          textAnchor="middle"
                          fontSize={10.5 * fontScale}
                          fontWeight={fontWeight}
                          fontFamily={fontFamily}
                          fill={p.color}
                        >
                          {valText}
                        </text>
                      )}
                      <text
                        x={xm}
                        y={py + 16 + (labelYOffsetMap.get(s.id) || 0)}
                        textAnchor="middle"
                        fontSize={10 * fontScale}
                        fontWeight={fontWeight}
                        fontFamily={fontFamily}
                        fill={chartStyle.textColor}
                      >
                        {showTsBadge && s.isTs && !s.label.includes('‡') ? `${s.label}‡` : s.label}
                      </text>
                    </g>
                  );
                })}
              </g>
            );
          })}

          {/* Wrapping Legend (3 items per row so >=4 pathways never clip off right edge) */}
          <g transform={`translate(${margin.left + 12}, ${margin.top + 14})`}>
            {pathways.map((p, i) => {
              const col = i % 3;
              const row = Math.floor(i / 3);
              return (
              <g key={`leg-${p.id}`} transform={`translate(${col * 220}, ${row * 20})`}>
                <line
                  x1={0}
                  x2={22}
                  y1={0}
                  y2={0}
                  stroke={p.color}
                  strokeWidth={3.2}
                  strokeDasharray={p.dashed ? '5 3' : undefined}
                />
                <text
                  x={28}
                  y={4}
                  fontSize={10.5 * fontScale}
                  fontWeight={fontWeight}
                  fontFamily={fontFamily}
                  fill={chartStyle.textColor}
                >
                  {p.name}
                </text>
              </g>
              );
            })}
          </g>
        </svg>
      </div>

      {/* Pathway tabs & interactive table editor */}
      <div className="rounded-xl border border-slate-700/60 bg-slate-900/45 p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {pathways.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setActivePathId(p.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 border ${
                  activePath?.id === p.id
                    ? 'border-cyan-400/70 bg-cyan-500/15 text-cyan-200'
                    : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <span className="w-2.5 h-2.5 rounded-full" style={{ background: p.color }} />
                {p.name}
              </button>
            ))}
            <button
              type="button"
              onClick={addPathway}
              className="px-2 py-1 rounded-lg border border-dashed border-slate-600 hover:border-cyan-400 text-xs text-slate-300 flex items-center gap-1"
            >
              <Plus className="w-3 h-3" /> 新增路径/电子态
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              const demo = createDemoEnergyPathways();
              setPathways(demo);
              setActivePathId(demo[0].id);
            }}
            className="px-2 py-1 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 flex items-center gap-1"
          >
            <RotateCcw className="w-3 h-3" /> 恢复示例
          </button>
        </div>

        {activePath && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <input
                value={activePath.name}
                onChange={(e) => updatePathway(activePath.id, { name: e.target.value })}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-100 w-44"
              />
              <input
                type="color"
                value={activePath.color}
                onChange={(e) => updatePathway(activePath.id, { color: e.target.value })}
                className="w-8 h-7 rounded border border-slate-700 bg-slate-950 cursor-pointer"
                title="路径颜色"
              />
              <label className="flex items-center gap-1 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(activePath.dashed)}
                  onChange={(e) => updatePathway(activePath.id, { dashed: e.target.checked })}
                />
                虚线连线
              </label>
              <button
                type="button"
                onClick={() => addStep(activePath.id)}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 flex items-center gap-1"
              >
                <Plus className="w-3 h-3" /> 添加驻点
              </button>
              <button
                type="button"
                onClick={() => exportOriginFiles([activePath])}
                className="px-2.5 py-1 rounded-lg border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-200 flex items-center gap-1"
              >
                <Download className="w-3 h-3" /> 导出本路径 Origin
              </button>
              {pathways.length > 1 && (
                <button
                  type="button"
                  onClick={() => removePathway(activePath.id)}
                  className="px-2 py-1 rounded-lg border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 flex items-center gap-1 ml-auto"
                >
                  <Trash2 className="w-3 h-3" /> 删除路径
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-1.5 px-2">坐标 X</th>
                    <th className="py-1.5 px-2">驻点名称</th>
                    <th className="py-1.5 px-2">相对能量 ({unit})</th>
                    <th className="py-1.5 px-2">过渡态 (TS)</th>
                    <th className="py-1.5 px-2 text-right">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {[...activePath.steps]
                    .sort((a, b) => a.xIndex - b.xIndex)
                    .map((step) => (
                      <tr key={step.id} className="border-b border-slate-800/60">
                        <td className="py-1 px-2">
                          <input
                            type="number"
                            step="1"
                            value={step.xIndex}
                            onChange={(e) =>
                              updateStep(activePath.id, step.id, { xIndex: Number(e.target.value) || 0 })
                            }
                            className="w-16 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 font-mono text-slate-100"
                          />
                        </td>
                        <td className="py-1 px-2">
                          <input
                            value={step.label}
                            onChange={(e) => updateStep(activePath.id, step.id, { label: e.target.value })}
                            className="w-36 rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-slate-100"
                          />
                        </td>
                        <td className="py-1 px-2">
                          <input
                            type="number"
                            step="0.1"
                            value={step.energy}
                            onChange={(e) =>
                              updateStep(activePath.id, step.id, { energy: Number(e.target.value) || 0 })
                            }
                            className="w-24 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 font-mono text-slate-100"
                          />
                        </td>
                        <td className="py-1 px-2">
                          <input
                            type="checkbox"
                            checked={Boolean(step.isTs)}
                            onChange={(e) => updateStep(activePath.id, step.id, { isTs: e.target.checked })}
                          />
                        </td>
                        <td className="py-1 px-2 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => moveStep(activePath.id, step.id, -1)}
                            className="text-slate-400 hover:text-cyan-300 p-1"
                            title="左移 / 提前一步"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveStep(activePath.id, step.id, 1)}
                            className="text-slate-400 hover:text-cyan-300 p-1"
                            title="右移 / 延后一步"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteStep(activePath.id, step.id)}
                            className="text-rose-400 hover:text-rose-300 p-1"
                            title="删除驻点"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Draggable / Resizable FloatingPlotCard */}
      <FloatingPlotCard
        open={showStyleCard}
        onClose={() => setShowStyleCard(false)}
        title="能垒图出版样式设置"
        storageKey="wavecraft_energy_profile_style_card"
        widthClass="w-[min(420px,92vw)]"
      >
        <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2.5 text-xs p-1">
          <label className="space-y-1">
            <span className="text-slate-400">出图主题预设</span>
            <select
              value={presetKey}
              onChange={(e) => setPresetKey(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100"
            >
              {CHART_STYLE_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.shortName}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">连线风格</span>
            <select
              value={connectorMode}
              onChange={(e) => setConnectorMode(e.target.value as ConnectorMode)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100"
            >
              <option value="dashed">经典虚线折线</option>
              <option value="solid">实线折线</option>
              <option value="bezier">平滑贝塞尔曲线</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">平台宽度 ({plateauWidth.toFixed(2)})</span>
            <input
              type="range"
              min={0.2}
              max={0.75}
              step={0.02}
              value={plateauWidth}
              onChange={(e) => setPlateauWidth(Number(e.target.value))}
              className="w-full"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">平台线宽 ({plateauStroke.toFixed(1)}px)</span>
            <input
              type="range"
              min={2}
              max={6}
              step={0.2}
              value={plateauStroke}
              onChange={(e) => setPlateauStroke(Number(e.target.value))}
              className="w-full"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">能量小数位</span>
            <select
              value={decimals}
              onChange={(e) => setDecimals(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100"
            >
              <option value={1}>1 位小数</option>
              <option value={2}>2 位小数</option>
              <option value={3}>3 位小数</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">纵轴标题</span>
            <input
              value={yTitle}
              onChange={(e) => setYTitle(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">Y 轴下限（留空自动）</span>
            <input
              value={yMinInput}
              onChange={(e) => setYMinInput(e.target.value)}
              placeholder="自动"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-slate-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">Y 轴上限（留空自动）</span>
            <input
              value={yMaxInput}
              onChange={(e) => setYMaxInput(e.target.value)}
              placeholder="自动"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-slate-100"
            />
          </label>
        </div>
        <div className="flex flex-wrap gap-3 pt-2 text-xs text-slate-300">
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={showValues} onChange={(e) => setShowValues(e.target.checked)} />
            显示能量数值
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={showTsBadge} onChange={(e) => setShowTsBadge(e.target.checked)} />
            TS 自动加 ‡
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} />
            辅助网格
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={reverseY} onChange={(e) => setReverseY(e.target.checked)} />
            Y 轴反轴
          </label>
        </div>
      </FloatingPlotCard>
    </div>
  );
};
