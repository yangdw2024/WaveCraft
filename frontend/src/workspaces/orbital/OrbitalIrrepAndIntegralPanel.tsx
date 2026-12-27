import React, { useEffect, useState } from 'react';
import { Atom, GitCommitHorizontal, Loader2, Play, ShieldCheck } from 'lucide-react';
import { api } from '../../api/client';
import { isAbortError, useAbortableRequest } from '../../hooks/useAbortableRequest';
import type { MoleculeInspection } from '../../types/quantum';
import type {
  OrbitalIrrepEntry,
  OrbitalIrrepReport,
  TwoElectronOrbitalIntegralResult,
} from '../../types/irrepIntegrals';

interface Props {
  inspection: MoleculeInspection | null;
  activeOrbitalIdx: number;
  onSelectOrbital: (orbIdx: number) => void;
  onIrrepReportReady?: (report: OrbitalIrrepReport | null) => void;
}

export const OrbitalIrrepAndIntegralPanel: React.FC<Props> = ({
  inspection,
  activeOrbitalIdx,
  onSelectOrbital,
  onIrrepReportReady,
}) => {
  const [tab, setTab] = useState<'irrep' | 'two-electron'>('irrep');
  const [scope, setScope] = useState<'occupied' | 'valence' | 'all'>('occupied');
  const [tol, setTol] = useState<'tight' | 'normal' | 'loose'>('normal');
  const [abelianOnly, setAbelianOnly] = useState(false);
  const [irrepBusy, setIrrepBusy] = useState(false);
  const [irrepError, setIrrepError] = useState<string | null>(null);
  const [irrepReport, setIrrepReport] = useState<OrbitalIrrepReport | null>(null);
  const [irrepMs, setIrrepMs] = useState<number | null>(null);

  const homo = inspection?.summary?.homo_index ?? 1;
  const lumo = inspection?.summary?.lumo_index ?? homo + 1;
  const [orbI, setOrbI] = useState<number>(homo);
  const [orbJ, setOrbJ] = useState<number>(lumo);
  const [omegaText, setOmegaText] = useState<string>('');
  const [intBusy, setIntBusy] = useState(false);
  const [intError, setIntError] = useState<string | null>(null);
  const [intResult, setIntResult] = useState<TwoElectronOrbitalIntegralResult | null>(null);
  const [intMs, setIntMs] = useState<number | null>(null);

  const irrepAbort = useAbortableRequest();
  const intAbort = useAbortableRequest();

  useEffect(() => {
    irrepAbort.abort();
    intAbort.abort();
    setIrrepReport(null);
    setIrrepError(null);
    setIrrepMs(null);
    setIntResult(null);
    setIntError(null);
    setIntMs(null);
    onIrrepReportReady?.(null);
    const h = inspection?.summary?.homo_index ?? 1;
    const l = inspection?.summary?.lumo_index ?? h + 1;
    setOrbI(h);
    setOrbJ(l);
  }, [inspection?.file_path]);

  const runIrrep = async () => {
    if (!inspection?.file_path) return;
    const sig = irrepAbort.nextSignal();
    setIrrepBusy(true);
    setIrrepError(null);
    try {
      const res = await api.computeOrbitalIrrep(
        {
          file_path: inspection.file_path,
          scope,
          purity_tolerance: tol,
          abelian_only: abelianOnly,
        },
        sig
      );
      if (sig.aborted) return;
      setIrrepReport(res.report);
      setIrrepMs(res.duration_ms);
      onIrrepReportReady?.(res.report);
    } catch (e: unknown) {
      if (sig.aborted || isAbortError(e)) return;
      setIrrepError((e instanceof Error ? e.message : String(e)) || '不可约表示判定失败');
    } finally {
      if (!sig.aborted) setIrrepBusy(false);
    }
  };

  const runTwoElectron = async () => {
    if (!inspection?.file_path) return;
    const sig = intAbort.nextSignal();
    setIntBusy(true);
    setIntError(null);
    try {
      const omegaVal = omegaText.trim() ? Number(omegaText.trim()) : null;
      const res = await api.computeTwoElectronIntegrals(
        {
          file_path: inspection.file_path,
          orb_i: orbI,
          orb_j: orbJ,
          range_sep_omega: omegaVal,
        },
        sig
      );
      if (sig.aborted) return;
      setIntResult(res.result);
      setIntMs(res.duration_ms);
    } catch (e: unknown) {
      if (sig.aborted || isAbortError(e)) return;
      setIntError((e instanceof Error ? e.message : String(e)) || '双电子积分计算失败');
    } finally {
      if (!sig.aborted) setIntBusy(false);
    }
  };

  const renderPurityBadge = (row: OrbitalIrrepEntry) => {
    const isQuestion = row.irrep === '?';
    return (
      <span
        className={`px-1.5 py-0.5 rounded font-mono text-[10.5px] font-semibold ${
          isQuestion
            ? 'bg-amber-500/20 text-amber-200 border border-amber-400/40'
            : 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/35'
        }`}
      >
        {row.irrep} · {row.purity_pct.toFixed(1)}%
      </span>
    );
  };

  return (
    <div className="glass-panel rounded-2xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="grid grid-cols-2 gap-1.5 flex-1">
          <button
            type="button"
            onClick={() => setTab('irrep')}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border flex items-center justify-center gap-1.5 cursor-pointer transition ${
              tab === 'irrep'
                ? 'bg-violet-500/20 border-violet-400/50 text-violet-200'
                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">不可约表示与纯度 (6→39)</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('two-electron')}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border flex items-center justify-center gap-1.5 cursor-pointer transition ${
              tab === 'two-electron'
                ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <GitCommitHorizontal className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">库仑/交换积分 (200→17)</span>
          </button>
        </div>
      </div>

      {tab === 'irrep' ? (
        <div className="space-y-2.5">
          <p className="text-[11px] text-slate-400 leading-relaxed">
            调用 Multiwfn <code className="text-violet-300">2026.12.24+ Menu 6 → 39</code> 判定完整点群（含高阶 D₉h、线性 D∞h、原子球群 Kₕ）轨道与 Slater 行列式电子态不可约表示，并对破缺问号轨道给出纯度百分比分解。
          </p>
          <div className="grid grid-cols-2 gap-2">
            <select
              value={scope}
              onChange={(e) => setScope(e.target.value as 'occupied' | 'valence' | 'all')}
              className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-200"
            >
              <option value="occupied">全部占据轨道 (默认)</option>
              <option value="valence">价层占据轨道</option>
              <option value="all">全部轨道 (含虚轨道)</option>
            </select>
            <select
              value={tol}
              onChange={(e) => setTol(e.target.value as 'tight' | 'normal' | 'loose')}
              className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-200"
            >
              <option value="tight">严格阈值 (≥99%)</option>
              <option value="normal">标准阈值 (≥90%)</option>
              <option value="loose">宽松破缺阈值 (≥75%)</option>
            </select>
          </div>
          <div className="flex items-center justify-between gap-2">
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={abelianOnly}
                onChange={(e) => setAbelianOnly(e.target.checked)}
                className="rounded border-slate-700 bg-slate-900"
              />
              <span>仅使用最大阿贝尔子群</span>
            </label>
            <button
              type="button"
              disabled={irrepBusy || !inspection}
              onClick={runIrrep}
              className="px-3.5 py-1.5 rounded-xl bg-violet-500/25 hover:bg-violet-500/35 border border-violet-400/40 text-violet-100 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {irrepBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              <span>判定不可约表示</span>
            </button>
          </div>

          {irrepError && (
            <div className="p-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-[11px] text-rose-300">
              {irrepError}
            </div>
          )}

          {irrepReport && (
            <div className="space-y-2 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-900/90 border border-slate-800 text-[11px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-violet-300">
                    点群: {irrepReport.active_group || '—'}
                  </span>
                  {irrepReport.electronic_state_irrep && (
                    <span className="px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-400/40 text-violet-100 font-mono">
                      电子态: {irrepReport.electronic_state_irrep} (
                      {(irrepReport.electronic_state_purity_pct ?? 100).toFixed(2)}%)
                    </span>
                  )}
                </div>
                {irrepMs !== null && (
                  <span className="font-mono text-[10px] text-emerald-400">{irrepMs} ms</span>
                )}
              </div>
              {irrepReport.count_summary.length > 0 && (
                <div className="px-2.5 py-1.5 rounded-lg bg-slate-950/70 border border-slate-800/80 font-mono text-[10.5px] text-slate-300 space-y-0.5">
                  {irrepReport.count_summary.map((line, i) => (
                    <div key={i}>{line}</div>
                  ))}
                </div>
              )}
              <div className="max-h-48 overflow-auto rounded-xl border border-slate-800 bg-slate-950/60">
                <table className="w-full text-[11px] font-mono">
                  <thead className="bg-slate-900/90 text-slate-400 sticky top-0">
                    <tr>
                      <th className="text-left px-2 py-1">MO</th>
                      <th className="text-right px-2 py-1">E (eV)</th>
                      <th className="text-left px-2 py-1">Irrep / 纯度</th>
                      <th className="text-left px-2 py-1">次要分量</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {irrepReport.orbitals.map((row) => {
                      const active = row.index === activeOrbitalIdx;
                      return (
                        <tr
                          key={`${row.index}-${row.spin_type}`}
                          onClick={() => onSelectOrbital(row.index)}
                          className={`cursor-pointer transition ${
                            active ? 'bg-violet-500/15 text-white' : 'hover:bg-slate-900/70 text-slate-300'
                          }`}
                        >
                          <td className="px-2 py-1 whitespace-nowrap">
                            #{row.index}
                            {row.spin_type !== 'A+B' ? ` (${row.spin_type})` : ''}
                          </td>
                          <td className="px-2 py-1 text-right whitespace-nowrap">
                            {row.energy_ev.toFixed(2)}
                          </td>
                          <td className="px-2 py-1 whitespace-nowrap">{renderPurityBadge(row)}</td>
                          <td className="px-2 py-1 text-[10px] text-amber-300/90 truncate max-w-[130px]">
                            {row.details || '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          <p className="text-[11px] text-slate-400 leading-relaxed">
            调用 Multiwfn <code className="text-amber-300">2026.12.24+ Menu 200 → 17</code> OpenMP 并行引擎计算任意轨道对的库仑积分 <code className="text-slate-200">(ii|jj)</code> 与交换积分 <code className="text-slate-200">(ij|ij)</code>，定量剖析 CT/LE 激发特征与 <code className="text-slate-200">ΔE_ST ≈ 2K</code>。
          </p>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[10px] text-slate-400 mb-0.5">轨道 i</label>
              <input
                type="number"
                min={1}
                value={orbI}
                onChange={(e) => setOrbI(Math.max(1, Number(e.target.value)))}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-xs font-mono text-slate-200"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-400 mb-0.5">轨道 j</label>
              <input
                type="number"
                min={1}
                value={orbJ}
                onChange={(e) => setOrbJ(Math.max(1, Number(e.target.value)))}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-xs font-mono text-slate-200"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-400 mb-0.5">ω (可选 Bohr⁻¹)</label>
              <input
                type="text"
                placeholder="默认 1/r12"
                value={omegaText}
                onChange={(e) => setOmegaText(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-xs font-mono text-slate-200"
              />
            </div>
          </div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setOrbI(homo);
                  setOrbJ(lumo);
                }}
                className="px-2 py-1 rounded-lg bg-slate-900 border border-slate-800 text-[10.5px] text-slate-300 hover:border-amber-400/40 cursor-pointer"
              >
                HOMO–LUMO
              </button>
              <button
                type="button"
                onClick={() => {
                  setOrbI(Math.max(1, homo - 1));
                  setOrbJ(homo);
                }}
                className="px-2 py-1 rounded-lg bg-slate-900 border border-slate-800 text-[10.5px] text-slate-300 hover:border-amber-400/40 cursor-pointer"
              >
                HOMO-1–HOMO
              </button>
            </div>
            <button
              type="button"
              disabled={intBusy || !inspection}
              onClick={runTwoElectron}
              className="px-3.5 py-1.5 rounded-xl bg-amber-500/25 hover:bg-amber-500/35 border border-amber-400/40 text-amber-100 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {intBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Atom className="w-3.5 h-3.5" />}
              <span>计算 J / K 积分</span>
            </button>
          </div>

          {intError && (
            <div className="p-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-[11px] text-rose-300">
              {intError}
            </div>
          )}

          {intResult && (
            <div className="grid grid-cols-2 gap-2 pt-1 font-mono text-xs">
              <div className="rounded-xl bg-slate-900/90 border border-slate-800 p-2.5">
                <div className="text-[10px] text-slate-400">库仑积分 J = (ii|jj)</div>
                <div className="text-sm font-bold text-sky-300">{intResult.coulomb_ev.toFixed(4)} eV</div>
                <div className="text-[10px] text-slate-500">{intResult.coulomb_au.toFixed(6)} a.u.</div>
              </div>
              <div className="rounded-xl bg-slate-900/90 border border-slate-800 p-2.5">
                <div className="text-[10px] text-slate-400">交换积分 K = (ij|ij)</div>
                <div className="text-sm font-bold text-amber-300">{intResult.exchange_ev.toFixed(4)} eV</div>
                <div className="text-[10px] text-slate-500">{intResult.exchange_au.toFixed(6)} a.u.</div>
              </div>
              <div className="rounded-xl bg-slate-900/90 border border-slate-800 p-2.5">
                <div className="text-[10px] text-slate-400">单组态 ΔE_ST ≈ 2K</div>
                <div className="text-xs font-bold text-emerald-300">
                  {intResult.singlet_triplet_split_2k_ev.toFixed(4)} eV
                </div>
              </div>
              <div className="rounded-xl bg-slate-900/90 border border-slate-800 p-2.5">
                <div className="text-[10px] text-slate-400">空间重叠敏感比 K / J</div>
                <div className="text-xs font-bold text-violet-300">
                  {(intResult.exchange_to_coulomb_ratio * 100).toFixed(2)}%
                  {intMs !== null ? ` · ${intMs}ms` : ''}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
