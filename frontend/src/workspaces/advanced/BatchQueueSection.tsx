import React, { useEffect, useState } from 'react';
import { FileCode, FolderOpen, History, Loader2, Play, RotateCcw } from 'lucide-react';
import { api } from '../../api/client';
import { getErrorMessage } from '../../utils/error';
import type {
  BatchJobRecord,
  BatchJobSnapshot,
  BatchWorkflowRow,
} from '../../types/quantum';
import { ExportToolbar } from '../../components/ExportToolbar';
import { ResizablePanel } from '../../components/ResizablePanel';

interface BatchQueueSectionProps {
  onError: (msg: string | null) => void;
}

export const BatchQueueSection: React.FC<BatchQueueSectionProps> = ({ onError }) => {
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
  const [batchProgress, setBatchProgress] = useState<{
    done: number;
    total: number;
    succeeded: number;
    failed: number;
  }>({
    done: 0,
    total: 0,
    succeeded: 0,
    failed: 0,
  });
  const [batchRows, setBatchRows] = useState<
    (BatchWorkflowRow & { status?: string; error?: string | null; duration_ms?: number })[]
  >([]);
  const [busy, setBusy] = useState(false);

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
          api
            .listBatchJobs()
            .then((r) => setPersistedBatchJobs(r.jobs || []))
            .catch(() => {});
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
    onError(null);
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
      api
        .listBatchJobs()
        .then((r) => setPersistedBatchJobs(r.jobs || []))
        .catch(() => {});
    } catch (e: unknown) {
      onError(getErrorMessage(e) || '队列状态回滚失败');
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
${batchIncludeDipole ? '    run_mwfn(fp, ["300", "5", "0", "q"], "dipole")\n' : ''}${batchIncludeMpp ? '    run_mwfn(fp, ["26", "3", "a", "n", "0", "-10", "q"], "mpp")\n' : ''}${batchIncludeEsp ? '    run_mwfn(fp, ["12", "3", "0.35", "0", "-1", "-1", "q"], "esp")\n' : ''}print("Batch workflow completed.")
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
${batchIncludeDipole ? '  printf "300\\n5\\n0\\nq\\n" | "$MULTIWFN" "$fp" > "${fp}.dipole.log"\n' : ''}${batchIncludeMpp ? '  printf "26\\n3\\na\\nn\\n0\\n-10\\nq\\n" | "$MULTIWFN" "$fp" > "${fp}.mpp.log"\n' : ''}${batchIncludeEsp ? '  printf "12\\n3\\n0.35\\n0\\n-1\\n-1\\nq\\n" | "$MULTIWFN" "$fp" > "${fp}.esp.log"\n' : ''}done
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
          if (batchIncludeDipole) {
            blk.push(
              `(echo 300& echo 5& echo 0& echo q) | "%MULTIWFN_BIN%" "${safe}" > "${safe}.dipole.log"`
            );
          }
          if (batchIncludeMpp) {
            blk.push(
              `(echo 26& echo 3& echo a& echo n& echo 0& echo -10& echo q) | "%MULTIWFN_BIN%" "${safe}" > "${safe}.mpp.log"`
            );
          }
          if (batchIncludeEsp) {
            blk.push(
              `(echo 12& echo 3& echo 0.35& echo 0& echo -1& echo -1& echo q) | "%MULTIWFN_BIN%" "${safe}" > "${safe}.esp.log"`
            );
          }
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
      onError(`导入队列快照失败: ${getErrorMessage(err, '') || 'JSON 格式错误'}`);
    }
  };

  const handleScanBatchDir = async () => {
    if (!batchScanDir.trim()) return;
    onError(null);
    try {
      const res = await api.scanBatchDir({
        dir_path: batchScanDir.trim(),
        recursive: batchRecursive,
      });
      if (res.file_paths.length === 0) {
        onError('指定目录未发现支持的波函数文件 (.fchk/.fch/.wfn/.wfx/.molden/.gbw/.chk)');
        return;
      }
      setBatchPathsText(res.file_paths.join('\n'));
    } catch (e: unknown) {
      onError(getErrorMessage(e) || '目录扫描失败');
    }
  };

  const handleBrowseBatchDir = async () => {
    setBrowsingBatchDir(true);
    onError(null);
    try {
      const res = await api.openNativeFolderDialog();
      if (!res.cancelled && res.dir_path) {
        setBatchScanDir(res.dir_path);
      }
    } catch (e: unknown) {
      onError(getErrorMessage(e) || '打开目录选择窗口失败');
    } finally {
      setBrowsingBatchDir(false);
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
    onError(null);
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
      setBatchProgress({
        done: skip_paths.length,
        total: created.total,
        succeeded: skip_paths.length,
        failed: 0,
      });
      const snap = await api.getBatchJob(created.job_id);
      setBatchRows(snap.rows);
    } catch (e: unknown) {
      onError(getErrorMessage(e) || '提交异步多分子批量队列失败');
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

  return (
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
              <input
                type="checkbox"
                checked={batchIncludeDipole}
                onChange={(e) => setBatchIncludeDipole(e.target.checked)}
              />
              <span>偶极矩</span>
            </label>
            <label className="flex items-center gap-1 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={batchIncludeMpp}
                onChange={(e) => setBatchIncludeMpp(e.target.checked)}
              />
              <span>MPP/SDP</span>
            </label>
            <label className="flex items-center gap-1 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={batchIncludeEsp}
                onChange={(e) => setBatchIncludeEsp(e.target.checked)}
              />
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
                  {busy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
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
          {browsingBatchDir ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <FolderOpen className="w-3.5 h-3.5" />
          )}
          <span>浏览目录</span>
        </button>
        <label className="flex items-center gap-1 text-xs text-slate-400 cursor-pointer">
          <input
            type="checkbox"
            checked={batchRecursive}
            onChange={(e) => setBatchRecursive(e.target.checked)}
          />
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
            <input
              type="file"
              accept=".json,application/json"
              onChange={handleImportBatchJson}
              className="hidden"
            />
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
              队列状态: <b className="text-sky-300">{batchJobStatus || 'ready'}</b> (
              {batchProgress.done}/{batchProgress.total})
            </span>
            <span>
              成功 <b className="text-emerald-300">{batchProgress.succeeded}</b> · 失败{' '}
              <b className="text-rose-300">{batchProgress.failed}</b>
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-900 overflow-hidden border border-slate-800">
            <div
              className="h-full bg-gradient-to-r from-sky-500 to-emerald-400 transition-all duration-300"
              style={{
                width: `${Math.min(100, (batchProgress.done / Math.max(1, batchProgress.total)) * 100)}%`,
              }}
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
                  <td className="py-1.5 px-3 text-right text-sky-300">
                    {r.homo_ev?.toFixed(2) ?? '—'}
                  </td>
                  <td className="py-1.5 px-3 text-right text-emerald-300">
                    {r.lumo_ev?.toFixed(2) ?? '—'}
                  </td>
                  <td className="py-1.5 px-3 text-right text-amber-300">
                    {r.gap_ev?.toFixed(2) ?? '—'}
                  </td>
                  <td className="py-1.5 px-3 text-right text-violet-300">
                    {r.dipole_debye?.toFixed(2) ?? '—'}
                  </td>
                  <td className="py-1.5 px-3 text-right text-amber-200">
                    {r.mpp_angstrom?.toFixed(3) ?? '—'}
                  </td>
                  <td className="py-1.5 px-3 text-right text-cyan-200">
                    {r.sdp_angstrom?.toFixed(3) ?? '—'}
                  </td>
                  {batchIncludeEsp && (
                    <td className="py-1.5 px-3 text-right text-rose-300">
                      {r.esp
                        ? `${r.esp.vs_min_kcal?.toFixed(1) ?? '—'} / ${r.esp.vs_max_kcal?.toFixed(1) ?? '—'} / ${r.esp.mpi_kcal?.toFixed(2) ?? '—'}`
                        : '—'}
                    </td>
                  )}
                  <td
                    className="py-1.5 px-3 text-left text-[11px] text-rose-300 max-w-[220px] truncate"
                    title={r.error || ''}
                  >
                    {r.error || (r.duration_ms ? `${(r.duration_ms / 1000).toFixed(1)}s` : '—')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ResizablePanel>
  );
};
