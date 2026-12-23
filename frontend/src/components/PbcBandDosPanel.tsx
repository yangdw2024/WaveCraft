import React, { useRef, useState } from 'react';
import { Download, FolderOpen, Layers, Loader2 } from 'lucide-react';
import { api } from '../api/client';
import { getErrorMessage } from '../utils/error';

interface PbcDosData {
  fermi_ev?: number;
  energies_rel_ev?: number[];
  energies_ev?: number[];
  dos_up?: number[];
  dos_down?: number[];
  total_dos_up?: number[];
  total_dos_down?: number[];
  energies?: number[];
}

interface PbcBandData {
  fermi_ev?: number;
  k_distances?: number[];
  bands?: number[][];
  band_gap_ev?: number | null;
}

export const PbcBandDosPanel: React.FC = () => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dosPath, setDosPath] = useState('');
  const [bandPath, setBandPath] = useState('');
  const [fermiEv, setFermiEv] = useState('');
  const [dosData, setDosData] = useState<PbcDosData | null>(null);
  const [bandData, setBandData] = useState<PbcBandData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [whiteBg, setWhiteBg] = useState(true);

  const browseFile = async (setter: (p: string) => void) => {
    try {
      const res = await api.openNativeFileDialog();
      if (!res.cancelled && res.file_path) setter(res.file_path);
    } catch (e) {
      setError(getErrorMessage(e) || '打开文件选择框失败');
    }
  };

  const loadElectronic = async () => {
    if (!dosPath.trim() && !bandPath.trim()) {
      setError('请至少选择一个 VASP DOSCAR / CP2K .pdos 或 VASP EIGENVAL 文件');
      return;
    }
    setBusy(true);
    setError(null);
    const ef = fermiEv.trim() ? Number(fermiEv) : undefined;
    try {
      if (dosPath.trim()) {
        const res = await api.parsePbcElectronic({
          file_path: dosPath.trim(),
          fermi_ev: ef,
        });
        setDosData(res.data as PbcDosData);
      }
      if (bandPath.trim()) {
        const res = await api.parsePbcElectronic({
          file_path: bandPath.trim(),
          kind: 'eigenval',
          fermi_ev: ef,
        });
        setBandData(res.data as PbcBandData);
      }
    } catch (e) {
      setError(getErrorMessage(e) || '解析 PBC 电子结构文件失败');
    } finally {
      setBusy(false);
    }
  };

  const dosE = dosData?.energies_rel_ev || dosData?.energies_ev || dosData?.energies || [];
  const dosUp = dosData?.total_dos_up || dosData?.dos_up || [];
  const dosDn = dosData?.total_dos_down || dosData?.dos_down || [];
  const bands = bandData?.bands || [];
  const kDist = bandData?.k_distances || [];
  const hasPlot = dosE.length > 1 || (bands.length > 0 && kDist.length > 1);

  const exportSvg = () => {
    if (!svgRef.current) return;
    const xml = new XMLSerializer().serializeToString(svgRef.current);
    const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'pbc_band_pdos.svg';
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderSvg = () => {
    const W = 760;
    const H = 310;
    const padT = 34;
    const padB = 40;
    const padL = 56;
    const bg = whiteBg ? '#ffffff' : '#0b1220';
    const fg = whiteBg ? '#0f172a' : '#e2e8f0';
    const sub = whiteBg ? '#64748b' : '#94a3b8';
    const allE: number[] = [...dosE];
    const bandsDown: number[][] = (bandData as { bands_down?: number[][] } | null)?.bands_down || [];
    if (bands.length > 0) {
      for (const b of bands.slice(0, 60)) {
        for (const ev of b) if (Number.isFinite(ev)) allE.push(ev);
      }
      for (const b of bandsDown.slice(0, 60)) {
        for (const ev of b) if (Number.isFinite(ev)) allE.push(ev);
      }
    }
    const rawMin = allE.length ? Math.min(...allE) : -6;
    const rawMax = allE.length ? Math.max(...allE) : 6;
    let eMin = Math.max(-10, rawMin);
    let eMax = Math.min(10, rawMax);
    if (!Number.isFinite(eMin) || !Number.isFinite(eMax) || eMin >= eMax - 1e-4) {
      eMin = Number.isFinite(rawMin) ? rawMin : -6;
      eMax = Number.isFinite(rawMax) ? rawMax : 6;
      if (eMax <= eMin + 1e-4) {
        eMin -= 0.5;
        eMax += 0.5;
      }
    }
    const yOf = (e: number) => padT + (H - padT - padB) * (1 - (e - eMin) / Math.max(1e-6, eMax - eMin));
    const fermiY = yOf(0);
    const hasBand = bands.length > 0 && kDist.length > 1;
    const hasDos = dosE.length > 1;
    const bandW = hasBand ? (hasDos ? 400 : 660) : 0;
    const dosX0 = hasBand ? padL + bandW + 24 : padL;
    const dosW = hasDos ? (hasBand ? W - dosX0 - 28 : 660) : 0;
    const kMax = Math.max(1e-6, ...(kDist.length ? kDist : [1]));
    const dMax = Math.max(1e-6, ...dosUp.map(Math.abs), ...dosDn.map(Math.abs), 1);

    return (
      <svg ref={svgRef} width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block" style={{ background: bg, fontFamily: 'Arial, sans-serif' }}>
        <defs>
          {hasBand && (
            <clipPath id="pbc-band-clip">
              <rect x={padL} y={padT} width={bandW} height={H - padT - padB} />
            </clipPath>
          )}
          {hasDos && (
            <clipPath id="pbc-dos-clip">
              <rect x={dosX0} y={padT} width={dosW} height={H - padT - padB} />
            </clipPath>
          )}
        </defs>
        <text x={W / 2} y={20} textAnchor="middle" fill={fg} fontSize={13} fontWeight="bold">
          PBC 固体能带结构 &amp; 态密度联图 (E − E_F = 0 eV)
          {bandData?.band_gap_ev != null ? ` · 带隙 ${bandData.band_gap_ev.toFixed(3)} eV` : ''}
        </text>
        {/* Fermi Line */}
        {0 >= eMin && 0 <= eMax && (
          <line x1={padL} x2={W - 28} y1={fermiY} y2={fermiY} stroke="#e11d48" strokeDasharray="5 3" strokeWidth={1.1} />
        )}
        {/* Band panel */}
        {hasBand && (
          <g>
            <rect x={padL} y={padT} width={bandW} height={H - padT - padB} fill="none" stroke={fg} strokeWidth={1.2} />
            <g clipPath="url(#pbc-band-clip)">
              {bands.slice(0, 60).map((b, bi) => {
                const pts = b
                  .slice(0, kDist.length)
                  .map((ev, ki) => `${(padL + (kDist[ki] / kMax) * bandW).toFixed(1)},${yOf(ev).toFixed(1)}`)
                  .join(' ');
                return <polyline key={`up-${bi}`} fill="none" stroke="#0284c7" strokeWidth={1.2} points={pts} opacity={0.85} />;
              })}
              {bandsDown.slice(0, 60).map((b, bi) => {
                const pts = b
                  .slice(0, kDist.length)
                  .map((ev, ki) => `${(padL + (kDist[ki] / kMax) * bandW).toFixed(1)},${yOf(ev).toFixed(1)}`)
                  .join(' ');
                return <polyline key={`dn-${bi}`} fill="none" stroke="#7c3aed" strokeWidth={1.1} strokeDasharray="3 2" points={pts} opacity={0.8} />;
              })}
            </g>
            <text x={padL + bandW / 2} y={H - 12} textAnchor="middle" fill={sub} fontSize={10} fontWeight="bold">k-path</text>
          </g>
        )}
        {/* DOS panel */}
        {hasDos && (
          <g>
            <rect x={dosX0} y={padT} width={dosW} height={H - padT - padB} fill="none" stroke={fg} strokeWidth={1.2} />
            <g clipPath="url(#pbc-dos-clip)">
              <polyline
                fill="none"
                stroke="#10b981"
                strokeWidth={1.5}
                points={dosE
                  .map((ev, i) => `${(dosX0 + (Math.abs(dosUp[i] || 0) / dMax) * dosW * 0.92).toFixed(1)},${yOf(ev).toFixed(1)}`)
                  .join(' ')}
              />
              {dosDn.length === dosE.length && dosDn.some((v) => Math.abs(v) > 1e-6) && (
                <polyline
                  fill="none"
                  stroke="#7c3aed"
                  strokeWidth={1.3}
                  strokeDasharray="3 2"
                  points={dosE
                    .map((ev, i) => `${(dosX0 + (Math.abs(dosDn[i] || 0) / dMax) * dosW * 0.92).toFixed(1)},${yOf(ev).toFixed(1)}`)
                    .join(' ')}
                />
              )}
            </g>
            <text x={dosX0 + dosW / 2} y={H - 12} textAnchor="middle" fill={sub} fontSize={10} fontWeight="bold">DOS / PDOS</text>
          </g>
        )}
        {/* Y ticks */}
        {[0, 0.25, 0.5, 0.75, 1].map((f) => {
          const ev = eMin + f * (eMax - eMin);
          return (
            <text key={f} x={padL - 8} y={yOf(ev) + 3.5} textAnchor="end" fill={fg} fontSize={9.5} fontWeight="bold">
              {ev.toFixed(1)}
            </text>
          );
        })}
        <text transform={`translate(16,${padT + (H - padT - padB) / 2}) rotate(-90)`} textAnchor="middle" fill={fg} fontSize={10.5} fontWeight="bold">
          E − E_F (eV)
        </text>
      </svg>
    );
  };

  return (
    <div className="glass-panel rounded-2xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-emerald-400" />
          <h3 className="text-sm font-bold text-slate-100">
            PBC 周期性固体能带 &amp; PDOS 联图（Experimental · VASP / CP2K）
          </h3>
        </div>
        {hasPlot && (
          <div className="flex items-center gap-1.5 text-[11px]">
            <button type="button" onClick={() => setWhiteBg((v) => !v)} className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300 cursor-pointer">
              {whiteBg ? '白底' : '暗底'}
            </button>
            <button type="button" onClick={exportSvg} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-200 cursor-pointer">
              <Download className="w-3 h-3" /> SVG
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
        <div className="flex items-center gap-1.5">
          <input value={dosPath} onChange={(e) => setDosPath(e.target.value)} placeholder="DOS 文件：VASP DOSCAR 或 CP2K .pdos" className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 font-mono text-slate-100" />
          <button type="button" onClick={() => browseFile(setDosPath)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-slate-200 cursor-pointer">
            <FolderOpen className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="flex items-center gap-1.5">
          <input value={bandPath} onChange={(e) => setBandPath(e.target.value)} placeholder="能带文件：VASP EIGENVAL (可选)" className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 font-mono text-slate-100" />
          <button type="button" onClick={() => browseFile(setBandPath)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-slate-200 cursor-pointer">
            <FolderOpen className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <label className="inline-flex items-center gap-1.5 text-slate-300">
          费米能级 E_F (eV, 可选):
          <input value={fermiEv} onChange={(e) => setFermiEv(e.target.value)} placeholder="自动读取" className="w-24 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 font-mono text-slate-100" />
        </label>
        <button type="button" disabled={busy} onClick={loadElectronic} className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/45 text-emerald-200 font-semibold cursor-pointer disabled:opacity-50">
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          解析并绘制联图
        </button>
      </div>

      {error && (
        <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {error}
        </div>
      )}

      {hasPlot && (
        <div className="w-full overflow-hidden rounded-xl border border-slate-800">
          {renderSvg()}
        </div>
      )}
    </div>
  );
};
