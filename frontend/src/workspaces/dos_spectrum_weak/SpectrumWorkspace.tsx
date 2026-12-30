import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, AlertTriangle, ChevronLeft, ChevronRight, Columns, LayoutGrid, Loader2, MoveUpRight, Pause, Play, Rows, Sparkles, Waves } from 'lucide-react';
import { api } from '../../api/client';
import { isAbortError, useAbortableRequest } from '../../hooks/useAbortableRequest';
import type {
  DosCurve,
  DualIsosurfaceResult,
  ExampleFileInfo,
  MoleculeInspection,
  NciPoint,
  OrbitalInfo,
  SpectrumCurve,
  VibrationalMode,
} from '../../types/quantum';
import {
  DosChart,
  NciScatterChart,
  SpectrumChart,
} from '../../components/ScientificChart';
import { Molecule3DCanvas, type CustomColorScaleConfig, type FragmentStyleSpec } from '../../components/Molecule3DCanvas';
import {
  DEFAULT_FRAG_COLORS,
  computeFragmentStyleSpecs,
  defaultFragmentStyle,
  enableDistinctFragmentTint,
  parseFragmentRaw,
  syncFragmentStylesForList,
  type FragmentStyleEntry,
} from '../../utils/weakInteractionFragments';
import { ExportToolbar } from '../../components/ExportToolbar';
import { MultiMolSpectrumCompare } from '../../components/MultiMolSpectrumCompare';
import { Tooltip } from '../../components/Tooltip';
import { ResizableSplitPane } from '../../components/ResizableSplitPane';
import { ExpandableConsole } from '../../components/ExpandableConsole';
import { CapabilityNotice } from '../../components/CapabilityNotice';


function inferSpecTypeFromName(fileName?: string): string {
  const lower = (fileName || '').toLowerCase();
  if (lower.includes('vcd')) return 'VCD';
  if (lower.includes('ecd') || lower.includes('asn_tddft')) return 'ECD';
  if (lower.includes('raman')) return 'Raman';
  if (lower.includes('freq') || lower.includes('_ir')) return 'IR';
  return 'UV-Vis';
}

export const SpectrumWorkspace: React.FC<{
  inspection: MoleculeInspection | null;
  examples: ExampleFileInfo[];
  onSelectFile: (path: string) => void;
}> = ({ inspection, examples, onSelectFile }) => {
  const [specTab, setSpecTab] = useState<'single' | 'compare'>('single');
  const [specType, setSpecType] = useState(() => inferSpecTypeFromName(inspection?.file_name));
  const [broadening, setBroadening] = useState<'Gaussian' | 'Lorentzian'>('Gaussian');
  const [fwhm, setFwhm] = useState(20);
  const [curve, setCurve] = useState<SpectrumCurve | null>(null);
  const [normalModes, setNormalModes] = useState<VibrationalMode[]>([]);
  const [selectedModeIdx, setSelectedModeIdx] = useState<number | null>(null);
  const [vibPlaying, setVibPlaying] = useState(false);
  const [vibAmplitude, setVibAmplitude] = useState(1.2);
  const [vibSpeed, setVibSpeed] = useState(1.0);
  const [vibShowVectors, setVibShowVectors] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeMode =
    selectedModeIdx !== null && selectedModeIdx >= 0 && selectedModeIdx < normalModes.length
      ? normalModes[selectedModeIdx]
      : null;

  const findMatchingModeIndex = (freq: number): number | null => {
    if (normalModes.length === 0) return null;
    let bestIdx = -1;
    let bestDiff = Infinity;
    for (let i = 0; i < normalModes.length; i++) {
      const diff = Math.abs(normalModes[i].frequency_cm1 - freq);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    return bestDiff <= 2.5 ? bestIdx : null;
  };

  // Clear stale spectrum data and auto-match vibrational/electronic mode when switching files
  useEffect(() => {
    setCurve(null);
    setNormalModes([]);
    setSelectedModeIdx(null);
    setVibPlaying(false);
    setError(null);
    if (!inspection) return;
    const caps = inspection.capabilities;
    if (caps?.has_vibrational_frequencies && !caps?.has_excited_states) {
      setSpecType((prev) =>
        prev === 'IR' || prev === 'Raman' || prev === 'VCD' ? prev : 'IR'
      );
    } else if (caps?.has_excited_states && !caps?.has_vibrational_frequencies) {
      setSpecType((prev) =>
        prev === 'UV-Vis' || prev === 'ECD' ? prev : inferSpecTypeFromName(inspection.file_name)
      );
    }
  }, [inspection?.file_path]);

  const spectralExamples = examples
    .filter((e) => {
      const rel = e.relative_path.toLowerCase();
      return (
        rel.startsWith('spectra/') &&
        (rel.endsWith('.out') || rel.endsWith('.log')) &&
        !rel.includes('nmr/tms')
      );
    })
    .sort((a, b) => {
      const score = (n: string) => {
        const l = n.toLowerCase();
        if (l.includes('indigo_td-b3lyp_water')) return 0;
        if (l.includes('nh3bf3_freq')) return 1;
        if (l.includes('2-methyloxirane_raman')) return 2;
        if (l.includes('acetic_acid_tddft')) return 3;
        return 4;
      };
      return score(a.name) - score(b.name);
    });

  const { nextSignal } = useAbortableRequest();

  const runSpectrum = async () => {
    if (!inspection?.file_path) return;
    const ext = inspection.extension.toLowerCase();
    if (!['out', 'log', 'txt', 'dat', 'csv'].includes(ext)) {
      setError(
        `当前文件 ${inspection.file_name} (.${inspection.extension}) 仅含基态结构/波函数，不包含振动频率或激发态跃迁数据；请打开含 # freq 或 # td 的 .out/.log 输出文件，或点击上方推荐示例。`
      );
      return;
    }
    const signal = nextSignal();
    setBusy(true);
    setError(null);
    try {
      const res = await api.calculateSpectrum(
        {
          file_path: inspection.file_path,
          spec_type: specType,
          fwhm,
          broadening,
        },
        signal
      );
      if (signal.aborted) return;
      setCurve(res.curve);
      const modes = res.normal_modes || [];
      setNormalModes(modes);
      if (modes.length > 0) {
        // Default to the strongest active peak (pause-first like MatterViz; user clicks row or Play)
        let best = 0;
        let bestScore = -1;
        modes.forEach((m, i) => {
          const s = (specType === 'Raman' ? m.raman_activity : m.ir_intensity) ?? 0;
          if (s > bestScore) {
            bestScore = s;
            best = i;
          }
        });
        setSelectedModeIdx(best);
        setVibPlaying(false);
      } else {
        setSelectedModeIdx(null);
        setVibPlaying(false);
      }
      if (res.peak_count === 0) {
        setError(
          '当前文件未检测到可用的振动频率（Gaussian IR Inten / ORCA IR SPECTRUM / RAMAN SPECTRUM）或激发态跃迁数据。请确认计算任务已包含 # freq 或 ! Freq / ! NumFreq，或从上方推荐示例一键切换测试。'
        );
      }
    } catch (e: unknown) {
      if (signal.aborted || isAbortError(e)) return;
      setError((e instanceof Error ? e.message : String(e)) || '光谱解析失败');
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };

  const spectrumNeeds =
    specType === 'IR' || specType === 'Raman' || specType === 'VCD'
      ? ['spectrum_ir']
      : ['spectrum_electronic'];

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setSpecTab('single')}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
            specTab === 'single'
              ? 'bg-violet-500/20 border-violet-400/50 text-violet-200'
              : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
          }`}
        >
          单分子光谱与 3D 振动联动
        </button>
        <button
          type="button"
          onClick={() => setSpecTab('compare')}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
            specTab === 'compare'
              ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
              : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
          }`}
        >
          多分子光谱叠加对比（UV-Vis / IR / Raman）
        </button>
      </div>

      {specTab === 'compare' ? (
        <MultiMolSpectrumCompare
          currentInspection={inspection}
          defaultSpecType={specType}
          defaultBroadening={broadening}
          defaultFwhm={fwhm}
        />
      ) : (
      <>
      <CapabilityNotice
        inspection={inspection}
        needs={spectrumNeeds}
        title={
          specType === 'IR' || specType === 'Raman' || specType === 'VCD'
            ? '当前文件未检测到振动频率数据：IR / Raman / VCD 振动光谱不可用'
            : '当前文件未检测到 TD-DFT 激发态数据：UV-Vis / ECD 电子光谱不可用'
        }
      />
      <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Waves className="w-4 h-4 text-violet-400" />
          <select
            value={specType}
            onChange={(e) => setSpecType(e.target.value)}
            className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-100"
          >
            <option value="UV-Vis">UV-Vis 紫外-可见吸收光谱</option>
            <option value="IR">IR 红外振动光谱</option>
            <option value="Raman">Raman 拉曼光谱</option>
            <option value="ECD">ECD 电子圆二色谱</option>
            <option value="VCD">VCD 振动圆二色谱</option>
          </select>

          <select
            value={broadening}
            onChange={(e) => setBroadening(e.target.value as 'Gaussian' | 'Lorentzian')}
            className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-100"
          >
            <option value="Gaussian">高斯展宽</option>
            <option value="Lorentzian">洛伦兹展宽</option>
          </select>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-400">FWHM</span>
            <input
              type="number"
              min={1}
              max={200}
              value={fwhm}
              onChange={(e) => setFwhm(Number(e.target.value))}
              className="w-16 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 font-mono text-slate-100"
            />
          </div>

          <button
            disabled={busy || !inspection}
            onClick={runSpectrum}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            <span>模拟展宽光谱</span>
          </button>
        </div>

        <ExportToolbar
          title={`${inspection?.file_name || 'spec'}_${specType}`}
          rows={curve?.peaks}
        />
      </div>

      {/* Quick Spectral Example Switcher */}
      {spectralExamples.length > 0 && (
        <div className="flex items-center gap-2 flex-wrap text-xs">
          <span className="text-slate-400">推荐光谱测试文件:</span>
          {spectralExamples.slice(0, 6).map((ex) => (
            <button
              key={ex.path}
              onClick={() => {
                const lower = ex.name.toLowerCase();
                if (lower.includes('freq')) setSpecType('IR');
                else if (lower.includes('raman')) setSpecType('Raman');
                else setSpecType('UV-Vis');
                onSelectFile(ex.path);
              }}
              className={`px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                inspection?.file_path === ex.path
                  ? 'bg-violet-500/20 border-violet-400 text-violet-200'
                  : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-violet-500/40'
              }`}
            >
              {ex.name}
            </button>
          ))}
        </div>
      )}

      {/* Crystal-clear file requirement guidance when a ground-state wavefunction (.fchk/.wfn/.xyz) is loaded */}
      {inspection &&
        !['out', 'log', 'txt', 'dat', 'csv'].includes(inspection.extension.toLowerCase()) && (
          <div className="p-3.5 rounded-2xl bg-sky-500/10 border border-sky-400/35 text-xs text-slate-200 space-y-2">
            <div className="font-bold text-sky-300 flex items-center gap-2">
              <span>光谱分析输入文件说明（当前已载入：{inspection.file_name}）</span>
            </div>
            <p className="text-slate-300 leading-relaxed">
              当前文件为 <code className="px-1 py-0.5 rounded bg-slate-900 text-amber-300">.{inspection.extension}</code>（仅包含基态结构/波函数，不包含振动频率或电子激发态跃迁信息），因此无法直接展宽光谱。
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] font-mono">
              <div className="p-2 rounded-xl bg-slate-950/80 border border-slate-800">
                <span className="text-emerald-300 font-bold">IR / Raman / VCD 振动光谱：</span>
                <span className="text-slate-300">需加载含频率分析（Gaussian <code className="text-sky-300"># freq</code> 或 ORCA <code className="text-sky-300">! Freq</code>）的 <code className="text-amber-300">.log / .out</code> 输出文件</span>
              </div>
              <div className="p-2 rounded-xl bg-slate-950/80 border border-slate-800">
                <span className="text-violet-300 font-bold">UV-Vis / ECD 电子吸收光谱：</span>
                <span className="text-slate-300">需加载含激发态计算（Gaussian <code className="text-sky-300"># td</code> 或 ORCA <code className="text-sky-300">%tddft</code>）的 <code className="text-amber-300">.log / .out</code> 输出文件（或两列数据 <code className="text-amber-300">.txt/.csv</code>）</span>
              </div>
            </div>
            <p className="text-[11px] text-slate-400">
              普通几何优化（仅 <code className="text-slate-300">Opt</code>）或基态单点（仅 <code className="text-slate-300">SP</code>）结果不含上述数据。您可以点击顶部「打开文件」载入自己的 <code className="text-slate-300">.log/.out</code>，或直接点击上方推荐的 Multiwfn 光谱示例文件立即体验！
            </p>
          </div>
        )}

      {error && (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
          {error}
        </div>
      )}

      <ResizableSplitPane
        storageKey="spectrum_workspace"
        defaultSplit={66}
        left={
          <div className="space-y-4">
            <div className="glass-panel rounded-2xl p-4">
              {curve && curve.peaks.length > 0 ? (
                <SpectrumChart curve={curve} />
              ) : (
                <div className="min-h-[240px] h-[340px] resize-y overflow-auto flex items-center justify-center text-xs text-slate-500">
                  选择含频率/TDDFT 激发态的 .out/.log 文件并点击「模拟展宽光谱」
                </div>
              )}
            </div>

            {normalModes.length > 0 && inspection && inspection.atoms.length > 0 && (
              <div className="glass-panel rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-cyan-300">
                      3D 分子振动模式联动（GaussView 模式）
                    </span>
                    {activeMode && (
                      <span
                        className={`text-[11px] font-mono px-2 py-0.5 rounded-full border ${
                          activeMode.is_imaginary
                            ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                            : 'bg-cyan-500/15 border-cyan-400/40 text-cyan-200'
                        }`}
                      >
                        Mode {activeMode.index} · {activeMode.frequency_cm1.toFixed(2)} cm⁻¹
                        {activeMode.is_imaginary ? ' · 虚频' : ''}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap text-xs">
                    <button
                      onClick={() =>
                        setSelectedModeIdx((prev) =>
                          prev === null ? 0 : (prev - 1 + normalModes.length) % normalModes.length
                        )
                      }
                      className="p-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 hover:border-cyan-400/60 cursor-pointer"
                      title="上一振动模式"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => setVibPlaying((p) => !p)}
                      className={`px-3 py-1 rounded-lg border font-semibold flex items-center gap-1 cursor-pointer ${
                        vibPlaying
                          ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                          : 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
                      }`}
                    >
                      {vibPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      <span>{vibPlaying ? '暂停' : '播放振动'}</span>
                    </button>
                    <button
                      onClick={() =>
                        setSelectedModeIdx((prev) =>
                          prev === null ? 0 : (prev + 1) % normalModes.length
                        )
                      }
                      className="p-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 hover:border-cyan-400/60 cursor-pointer"
                      title="下一振动模式"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => setVibShowVectors((v) => !v)}
                      className={`px-2.5 py-1 rounded-lg border flex items-center gap-1 cursor-pointer ${
                        vibShowVectors
                          ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                          : 'bg-slate-900 border-slate-700 text-slate-400'
                      }`}
                      title="显示/隐藏位移矢量箭头"
                    >
                      <MoveUpRight className="w-3.5 h-3.5" />
                      <span>矢量箭头</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-300">
                  <label className="flex items-center gap-2">
                    <span className="text-slate-400">振幅</span>
                    <input
                      type="range"
                      min={0.2}
                      max={3.0}
                      step={0.1}
                      value={vibAmplitude}
                      onChange={(e) => setVibAmplitude(Number(e.target.value))}
                      className="w-24 accent-cyan-400"
                    />
                    <span className="font-mono w-9">{vibAmplitude.toFixed(1)}×</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <span className="text-slate-400">速度</span>
                    <input
                      type="range"
                      min={0.4}
                      max={2.5}
                      step={0.1}
                      value={vibSpeed}
                      onChange={(e) => setVibSpeed(Number(e.target.value))}
                      className="w-24 accent-cyan-400"
                    />
                    <span className="font-mono w-9">{vibSpeed.toFixed(1)}×</span>
                  </label>
                  <span className="text-slate-500">
                    提示：点击右侧振动峰表格任意行（或聚焦表格按 ↑/↓）即可实时切换振动模式并保持当前视角。
                  </span>
                </div>

                <Molecule3DCanvas
                  atoms={inspection.atoms}
                  bonds={inspection.bonds}
                  vibrationalMode={activeMode}
                  vibPlaying={vibPlaying}
                  vibAmplitude={vibAmplitude}
                  vibSpeed={vibSpeed}
                  vibShowVectors={vibShowVectors}
                  title={
                    activeMode
                      ? `振动预览 · Mode ${activeMode.index} (${activeMode.frequency_cm1.toFixed(1)} cm⁻¹)`
                      : '振动预览'
                  }
                  heightClass="h-[340px]"
                  defaultHeight={340}
                />
              </div>
            )}
          </div>
        }
        right={
          <div className="glass-panel rounded-2xl p-4">
            <div className="flex items-center justify-between gap-2 mb-2.5 flex-wrap">
              <h3 className="text-xs font-bold text-slate-200 uppercase tracking-wider">
                跃迁 / 振动峰列表 ({curve?.peaks.length || 0})
                {normalModes.length > 0 && (
                  <span className="ml-2 text-[10px] normal-case text-cyan-300">
                    点击行同步 3D 振动
                  </span>
                )}
              </h3>
              <ExportToolbar
                title={`${inspection?.file_name || 'spec'}_${specType}_peaks`}
                rows={curve?.peaks.map((p) => ({
                  序号: p.index,
                  位置: Number(p.x_value.toFixed(4)),
                  强度: Number(p.intensity.toFixed(6)),
                }))}
              />
            </div>
            <div
              tabIndex={0}
              onKeyDown={(e) => {
                if (normalModes.length === 0) return;
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setSelectedModeIdx((prev) =>
                    prev === null ? 0 : Math.min(normalModes.length - 1, prev + 1)
                  );
                  setVibPlaying(true);
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setSelectedModeIdx((prev) =>
                    prev === null ? 0 : Math.max(0, prev - 1)
                  );
                  setVibPlaying(true);
                } else if (e.key === ' ') {
                  e.preventDefault();
                  setVibPlaying((p) => !p);
                }
              }}
              className="min-h-[180px] max-h-[75vh] resize-y overflow-y-auto rounded-xl border border-slate-800 focus:outline-none focus:ring-1 focus:ring-cyan-500/40"
            >
              <table className="w-full text-xs font-mono">
                <thead className="bg-slate-900 text-slate-400 sticky top-0">
                  <tr>
                    <th className="py-1.5 px-2 text-left">#</th>
                    <th className="py-1.5 px-2 text-right">位置</th>
                    <th className="py-1.5 px-2 text-right">强度</th>
                    {normalModes.length > 0 && (
                      <th className="py-1.5 px-2 text-center">模式</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {(curve?.peaks || []).map((p, idx) => {
                    const matchedIdx = findMatchingModeIndex(p.x_value);
                    const isSelected = matchedIdx !== null && matchedIdx === selectedModeIdx;
                    const isImag = p.x_value < 0;
                    return (
                      <tr
                        key={`${p.index}-${idx}`}
                        onClick={() => {
                          if (matchedIdx !== null) {
                            setSelectedModeIdx(matchedIdx);
                            setVibPlaying(true);
                          }
                        }}
                        className={`transition ${
                          matchedIdx !== null ? 'cursor-pointer' : ''
                        } ${
                          isSelected
                            ? 'bg-cyan-500/20 text-cyan-100 ring-1 ring-inset ring-cyan-400/50'
                            : 'hover:bg-slate-800/50'
                        }`}
                      >
                        <td className="py-1 px-2 text-slate-400">{p.index}</td>
                        <td
                          className={`py-1 px-2 text-right ${
                            isImag ? 'text-amber-300 font-semibold' : 'text-violet-300'
                          }`}
                        >
                          {p.x_value.toFixed(2)}
                        </td>
                        <td className="py-1 px-2 text-right text-slate-200">
                          {p.intensity.toFixed(4)}
                        </td>
                        {normalModes.length > 0 && (
                          <td className="py-1 px-2 text-center">
                            {matchedIdx !== null ? (
                              <span
                                className={`inline-block px-1.5 py-0.5 rounded text-[10px] ${
                                  isSelected
                                    ? 'bg-cyan-400/30 text-cyan-100 font-bold'
                                    : isImag
                                      ? 'bg-amber-500/20 text-amber-200'
                                      : 'bg-slate-800 text-slate-400'
                                }`}
                              >
                                {isSelected ? (vibPlaying ? '振动中' : '已选中') : isImag ? '虚频' : '联动'}
                              </span>
                            ) : (
                              <span className="text-slate-600">-</span>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        }
      />
      </>
      )}
    </div>
  );
};
