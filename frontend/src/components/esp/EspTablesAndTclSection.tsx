import React from 'react';
import { Check, Copy, Download, FileCode2, Layers } from 'lucide-react';
import { ExportToolbar } from '../ExportToolbar';
import {
  DESCRIPTOR_ROWS,
  downloadTextFile,
  fmtNum,
  HARTREE_TO_KCAL,
} from './espSuiteHelpers';
import type { EspSuiteController } from './useEspSuiteController';

export const EspTablesAndTclSection: React.FC<{ ctrl: EspSuiteController }> = ({ ctrl }) => {
  const {
    entries,
    activeEntry,
    descriptorExportRows,
    extremaFilter,
    setExtremaFilter,
    extremaExportRows,
    filteredExtrema,
    copiedTcl,
    setCopiedTcl,
    tclColorMethod,
    setTclColorMethod,
    tclMaterial,
    setTclMaterial,
    tclOpacity,
    setTclOpacity,
    tclRes,
    setTclRes,
    tclIso,
    setTclIso,
    tclLowAu,
    setTclLowAu,
    tclHighAu,
    setTclHighAu,
    tclShowExtrema,
    setTclShowExtrema,
    tclBusy,
    handleRegenerateTcl,
  } = ctrl;

  if (entries.length === 0) return null;

  return (
    <>
          {/* Full 25-Descriptor Matrix Table */}
          <div className="glass-panel rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-cyan-400" />
                <h4 className="text-xs font-bold text-slate-100">
                  定量 ESP 表面描述符汇总（Multiwfn Menu 12 · {entries.length} 个体系）
                </h4>
              </div>
              <ExportToolbar
                title={
                  entries.length === 1
                    ? `${entries[0].displayName}_esp_descriptors`
                    : `esp_descriptors_compare_${entries.length}mol`
                }
                rows={descriptorExportRows}
              />
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-800">
              <table className="w-full text-xs">
                <thead className="bg-slate-900/90 text-slate-300 border-b border-slate-800">
                  <tr>
                    <th className="text-left px-3 py-2 font-semibold">描述符</th>
                    <th className="text-left px-2 py-2 font-semibold text-slate-400">单位</th>
                    {entries.map((e) => (
                      <th key={`th_${e.id}`} className="text-right px-3 py-2 font-bold">
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className="w-2.5 h-2.5 rounded-sm inline-block"
                            style={{ backgroundColor: e.color }}
                          />
                          {e.displayName}
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 font-mono">
                  {DESCRIPTOR_ROWS.map((row) => (
                    <tr key={`${row.key}_${row.unit}`} className="hover:bg-slate-900/40">
                      <td className="px-3 py-1.5 font-sans text-slate-200">{row.label}</td>
                      <td className="px-2 py-1.5 text-slate-400">{row.unit}</td>
                      {entries.map((e) => (
                        <td key={`td_${e.id}_${row.key}`} className="px-3 py-1.5 text-right text-slate-100">
                          {fmtNum(e.dataset.descriptors[row.key], row.digits)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Extrema Table + Universal Portable VMD Script */}
          {activeEntry && (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              <div className="glass-panel rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-slate-100">
                      表面极值点明细 · {activeEntry.displayName}
                    </h4>
                    <p className="text-[11px] font-mono text-slate-400">
                      共 {activeEntry.dataset.extrema_stats?.total ?? activeEntry.dataset.extrema.length} 个（极大值 {activeEntry.dataset.extrema_stats?.max_count ?? 0} · 极小值 {activeEntry.dataset.extrema_stats?.min_count ?? 0}）
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="flex rounded-lg overflow-hidden border border-slate-800 bg-slate-950 text-[11px]">
                      {(
                        [
                          ['all', '全部'],
                          ['max', '极大'],
                          ['min', '极小'],
                        ] as const
                      ).map(([k, lbl]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setExtremaFilter(k)}
                          className={`px-2 py-1 cursor-pointer transition-colors duration-75 ${
                            extremaFilter === k
                              ? 'bg-sky-500/25 text-sky-200 font-bold'
                              : 'text-slate-400'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                    <ExportToolbar
                      title={`${activeEntry.displayName}_esp_extrema`}
                      rows={extremaExportRows}
                    />
                  </div>
                </div>

                <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-800">
                  <table className="w-full text-[11px] font-mono">
                    <thead className="sticky top-0 bg-slate-900 text-slate-300 border-b border-slate-800">
                      <tr>
                        <th className="text-left px-2.5 py-1.5">#</th>
                        <th className="text-left px-2 py-1.5">类型</th>
                        <th className="text-right px-2 py-1.5">X (Å)</th>
                        <th className="text-right px-2 py-1.5">Y (Å)</th>
                        <th className="text-right px-2 py-1.5">Z (Å)</th>
                        <th className="text-right px-2.5 py-1.5">ESP (kcal/mol)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {filteredExtrema.slice(0, 120).map((pt) => (
                        <tr key={`ex_${pt.index}`} className="hover:bg-slate-900/40">
                          <td className="px-2.5 py-1 text-slate-400">{pt.index}</td>
                          <td className={`px-2 py-1 font-sans font-semibold ${pt.kind === 'max' ? 'text-rose-400' : 'text-sky-400'}`}>
                            {pt.kind === 'max' ? '极大' : '极小'}
                          </td>
                          <td className="px-2 py-1 text-right text-slate-300">{pt.x.toFixed(2)}</td>
                          <td className="px-2 py-1 text-right text-slate-300">{pt.y.toFixed(2)}</td>
                          <td className="px-2 py-1 text-right text-slate-300">{pt.z.toFixed(2)}</td>
                          <td className={`px-2.5 py-1 text-right font-bold ${pt.value_kcal >= 0 ? 'text-rose-300' : 'text-sky-300'}`}>
                            {pt.value_kcal.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Universal Portable VMD Script */}
              <div className="glass-panel rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FileCode2 className="w-4 h-4 text-emerald-400" />
                    <h4 className="text-xs font-bold text-slate-100">
                      通用可移植 VMD 渲染脚本（相对路径 · 跨平台）
                    </h4>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(activeEntry.dataset.vmd_tcl);
                        setCopiedTcl(true);
                        window.setTimeout(() => setCopiedTcl(false), 1800);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 flex items-center gap-1 cursor-pointer"
                    >
                      {copiedTcl ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedTcl ? '已复制' : '复制'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          `${activeEntry.displayName}_draw_ESP.tcl`,
                          activeEntry.dataset.vmd_tcl,
                        )
                      }
                      className="px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>下载 .tcl</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono">
                  <label className="space-y-0.5 text-slate-300">
                    <span className="font-sans text-[10px] text-slate-400">VMD 色阶</span>
                    <select
                      value={tclColorMethod}
                      onChange={(e) => setTclColorMethod(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-slate-100"
                    >
                      <option value="BWR">BWR (蓝白红)</option>
                      <option value="BGR">BGR (蓝绿红)</option>
                      <option value="RWB">RWB (红白蓝)</option>
                      <option value="RGB">RGB (红绿蓝)</option>
                      <option value="Viridis">Viridis</option>
                    </select>
                  </label>
                  <label className="space-y-0.5 text-slate-300">
                    <span className="font-sans text-[10px] text-slate-400">表面材质</span>
                    <select
                      value={tclMaterial}
                      onChange={(e) => setTclMaterial(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-slate-100"
                    >
                      <option value="EdgyGlass">EdgyGlass</option>
                      <option value="Glossy">Glossy</option>
                      <option value="AOShiny">AOShiny</option>
                      <option value="Transparent">Transparent</option>
                      <option value="Diffuse">Diffuse</option>
                    </select>
                  </label>
                  <label className="space-y-0.5 text-slate-300">
                    <span className="font-sans text-[10px] text-slate-400">不透明度</span>
                    <input
                      type="number"
                      step={0.05}
                      min={0.1}
                      max={1}
                      value={tclOpacity}
                      onChange={(e) => setTclOpacity(Math.max(0.1, Math.min(1, parseFloat(e.target.value) || 0.7)))}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-slate-100"
                    />
                  </label>
                  <label className="space-y-0.5 text-slate-300">
                    <span className="font-sans text-[10px] text-slate-400">分辨率 (px)</span>
                    <input
                      type="number"
                      step={200}
                      min={800}
                      max={3840}
                      value={tclRes}
                      onChange={(e) => setTclRes(Math.max(800, Math.min(3840, Number(e.target.value) || 1600)))}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-slate-100"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                  <label className="flex items-center gap-1 text-slate-300">
                    <span>iso</span>
                    <input
                      type="number"
                      step={0.0005}
                      value={tclIso}
                      onChange={(e) => setTclIso(parseFloat(e.target.value) || 0.001)}
                      className="w-20 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-slate-100"
                    />
                  </label>
                  <label className="flex items-center gap-1 text-sky-300">
                    <span>min</span>
                    <input
                      type="number"
                      step={0.005}
                      value={tclLowAu}
                      onChange={(e) => setTclLowAu(parseFloat(e.target.value) || -0.042)}
                      className="w-20 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-sky-200"
                    />
                  </label>
                  <label className="flex items-center gap-1 text-rose-300">
                    <span>max</span>
                    <input
                      type="number"
                      step={0.005}
                      value={tclHighAu}
                      onChange={(e) => setTclHighAu(parseFloat(e.target.value) || 0.028)}
                      className="w-20 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-rose-200"
                    />
                  </label>
                  <span className="text-slate-400 text-[10px]">
                    ({(tclLowAu * HARTREE_TO_KCAL).toFixed(1)}~{(tclHighAu * HARTREE_TO_KCAL).toFixed(1)} kcal/mol)
                  </span>
                  <label className="flex items-center gap-1 font-sans text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={tclShowExtrema}
                      onChange={(e) => setTclShowExtrema(e.target.checked)}
                      className="accent-sky-400"
                    />
                    <span>极值点</span>
                  </label>
                  <button
                    type="button"
                    disabled={tclBusy}
                    onClick={handleRegenerateTcl}
                    className="px-2.5 py-1 rounded-lg bg-sky-500/20 border border-sky-400/40 text-sky-200 font-semibold cursor-pointer font-sans"
                  >
                    {tclBusy ? '更新中...' : '更新脚本'}
                  </button>
                </div>

                <pre className="max-h-48 overflow-auto rounded-xl bg-slate-950 border border-slate-800 p-3 text-[11px] font-mono text-slate-200 leading-relaxed">
                  {activeEntry.dataset.vmd_tcl}
                </pre>

                <div className="flex flex-wrap gap-1.5 text-[10px] font-mono">
                  {(
                    [
                      ['sum_txt', 'sum.txt'],
                      ['surfarea_txt', 'surfarea.txt'],
                      ['vtx_pdb', 'vtx.pdb'],
                      ['surfanalysis_pdb', 'surfanalysis.pdb'],
                      ['mol_pdb', 'mol.pdb'],
                      ['density_cub', 'density/surf.cub'],
                      ['totesp_cub', 'ESP/mapfunc.cub'],
                      ['fchk', 'wavefunction'],
                    ] as const
                  ).map(([k, label]) => {
                    const present = Boolean(activeEntry.dataset.files[k]);
                    return (
                      <span
                        key={k}
                        className={`px-2 py-0.5 rounded-md border ${
                          present
                            ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                            : 'bg-slate-900 border-slate-800 text-slate-500'
                        }`}
                      >
                        {present ? '✓' : '—'} {label}
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
    </>
  );
};
