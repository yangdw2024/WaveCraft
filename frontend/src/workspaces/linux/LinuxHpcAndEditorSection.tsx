import { getErrorMessage } from '../../utils/error';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUp,
  Box,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  FileText,
  Folder,
  FolderOpen,
  HardDrive,
  Info,
  Loader2,
  Maximize2,
  Minimize2,
  Pencil,
  Play,
  RefreshCw,
  Save,
  Server,
  Settings2,
  Terminal,
  Trash2,
  Upload,
  UploadCloud,
  X,
  Zap,
} from 'lucide-react';
import { api } from '../../api/client';
import { RemoteCubePreview, isCube } from '../RemoteCubePreview';
import type { CubeRequest } from '../../api/remoteCube';
import { ExpandableConsole } from '../../components/ExpandableConsole';
import { Tooltip } from '../../components/Tooltip';
import { ResizableSplitPane } from '../../components/ResizableSplitPane';
import { ResizablePanel } from '../../components/ResizablePanel';
import type { MoleculeInspection, RemoteFileInfo, RemoteServerProfile } from '../../types/quantum';
import {
  EDITABLE_EXTS,
  EMPTY_SERVER,
  HISTORY_KEY,
  LOADABLE_EXTS,
  baseName,
  extLower,
  isJobInputCompatible,
  jobInputRule,
  joinRemotePath,
  normalizeScheduler,
  resolveDirTarget,
  shDirArg,
  shQuote,
} from '../../utils/remoteHelpers';
import type { JobSoftware, QuickCmd, SchedulerKind } from '../../utils/remoteHelpers';
import type { LinuxServerController } from './useLinuxServerController';

export const LinuxHpcAndEditorSection: React.FC<{ ctrl: LinuxServerController }> = ({ ctrl }) => {
  const {
    inspection,
    detectedScheduler,
    editorPath,
    editorContent,
    setEditorContent,
    editorLoading,
    editorSaving,
    editorError,
    hpcProfiles,
    selectedHpcId,
    setSelectedHpcId,
    probingHpc,
    hpcProbeOut,
    setHpcProbeOut,
    copiedScript,
    setCopiedScript,
    jobSoftware,
    setJobSoftware,
    jobSchedulerOverride,
    setJobSchedulerOverride,
    jobPartition,
    setJobPartition,
    jobExcludeNodes,
    setJobExcludeNodes,
    jobScratchRoot,
    setJobScratchRoot,
    jobCpus,
    setJobCpus,
    jobMemGb,
    setJobMemGb,
    jobMaxCpusSafe,
    setJobMaxCpusSafe,
    jobMaxMemSafe,
    setJobMaxMemSafe,
    jobG16MemRatio,
    setJobG16MemRatio,
    jobKmpStacksize,
    setJobKmpStacksize,
    jobScriptPreview,
    jobWarnings,
    jobInputFile,
    setJobInputFile,
    gjfRoute,
    setGjfRoute,
    gjfCharge,
    setGjfCharge,
    gjfMultiplicity,
    setGjfMultiplicity,
    generatedGjf,
    uploadingJobInput,
    inputUploadNotice,
    activeHpcProfile,
    jobInputCompatible,
    effectiveKernel,
    handleHpcReadonlyProbe,
    editorDirty,
    closeRemoteEditor,
    saveRemoteEditor,
    handleGenerateGjf,
    handleUploadJobInput,
    handleGenerateHpcScript,
  } = ctrl;

  return (
    <>
      {/* HPC Copilot Integration Panel: Zero-Hardcoding External Profiles, Read-Only Probe & Guardrailed Job Generator */}
      <div className="glass-panel rounded-2xl p-4 border border-emerald-500/25 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-emerald-400" />
            <span className="text-xs font-bold text-slate-100">
              超算集群只读探针与安全作业脚本引擎 (自动发现 ~/.ssh/config · 100% 只读探空 · 安全护栏 · 输入类型校验)
            </span>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {hpcProfiles.length > 0 ? (
              <select
                value={selectedHpcId}
                onChange={(e) => setSelectedHpcId(e.target.value)}
                className="bg-slate-900 border border-emerald-500/40 rounded-lg px-2 py-1 text-xs text-emerald-200 font-mono"
              >
                {hpcProfiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.transport} / {p.scheduler})
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-[11px] text-slate-400">
                未检测到 SSH 别名或外部 Profile（将对上方手动配置的节点执行只读探测）
              </span>
            )}
            <button
              disabled={probingHpc || activeHpcProfile?.transport === 'web-cdp'}
              onClick={handleHpcReadonlyProbe}
              title={
                activeHpcProfile?.transport === 'web-cdp'
                  ? '该配置为纯 Web 门户集群 (web-cdp)，无法直连 22 端口 SSH；请切换为 SSH 集群或在右侧生成作业脚本'
                  : '100% 只读探测集群节点空闲与个人作业队列（不修改任何文件或任务）'
              }
              className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {probingHpc ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              <span>{activeHpcProfile?.transport === 'web-cdp' ? 'Web 门户无直连 SSH' : '100% 只读节点探空'}</span>
            </button>
          </div>
        </div>

        {activeHpcProfile && (
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300 font-mono">
              通道: {activeHpcProfile.transport}
            </span>
            <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300 font-mono">
              调度器: {activeHpcProfile.scheduler}
            </span>
            {detectedScheduler !== 'unknown' && (
              <span className="px-2 py-0.5 rounded bg-sky-500/15 border border-sky-400/40 text-sky-200 font-mono">
                已探测: {detectedScheduler === 'none' ? '无作业调度器' : detectedScheduler.toUpperCase()}
              </span>
            )}
            {activeHpcProfile.max_cpus_safe && (
              <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-200 font-mono">
                安全核数上限: {activeHpcProfile.max_cpus_safe}
              </span>
            )}
            {activeHpcProfile.max_mem_gb_safe && (
              <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-200 font-mono">
                安全内存上限: {activeHpcProfile.max_mem_gb_safe} GB
              </span>
            )}
            {activeHpcProfile.exclude_nodes && (
              <span className="px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/40 text-rose-200 font-mono">
                排除节点: {activeHpcProfile.exclude_nodes}
              </span>
            )}
            {activeHpcProfile.transport === 'web-cdp' && (
              <span className="text-cyan-300">
                提示: 仅支持浏览器 Web 门户的超算集群（KKVIEW/Open OnDemand），可直接复制右侧生成的安全脚本粘贴至网页终端提交。
              </span>
            )}
          </div>
        )}

        <ResizableSplitPane
          storageKey="hpc_probe_and_script"
          defaultSplit={46}
          showPresets={false}
          left={
            <ExpandableConsole
              title="只读集群探针输出 (自动识别 Slurm / SGE / PBS 节点与队列)"
              content={hpcProbeOut}
              placeholder="点击右上角「100% 只读节点探空」即可无副作用探测节点空位、个人作业队列与可用量化软件..."
              initialHeight={300}
              onClear={() => setHpcProbeOut('')}
            />
          }
          right={
            <ResizablePanel
              storageKey="hpc_job_script_preview"
              defaultHeight={390}
              minHeight={240}
              header={
                <div className="flex flex-wrap items-center justify-between gap-2 w-full">
                  <span className="text-xs font-semibold text-cyan-300">
                    安全护栏作业脚本预览 (零写盘 · 阈值可改 · 输入类型自动校验)
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <select
                      value={jobSoftware}
                      onChange={(e) => setJobSoftware(e.target.value as JobSoftware)}
                      className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-slate-200"
                    >
                      <option value="gaussian">Gaussian 16</option>
                      <option value="multiwfn">Multiwfn_noGUI</option>
                      <option value="orca">ORCA</option>
                      <option value="gromacs">GROMACS</option>
                    </select>
                    <select
                      value={jobSchedulerOverride}
                      onChange={(e) => setJobSchedulerOverride(e.target.value as 'auto' | 'slurm' | 'sge' | 'pbs')}
                      className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-slate-200 font-mono"
                      title="调度器类型 (连接/探针自动识别，可手动覆盖)"
                    >
                      <option value="auto">
                        调度器: 自动 (
                        {detectedScheduler === 'slurm' || detectedScheduler === 'sge' || detectedScheduler === 'pbs'
                          ? detectedScheduler.toUpperCase()
                          : '探测后识别'}
                        )
                      </option>
                      <option value="slurm">Slurm</option>
                      <option value="sge">SGE</option>
                      <option value="pbs">PBS</option>
                    </select>
                    <input
                      type="number"
                      min={1}
                      max={512}
                      value={jobCpus}
                      onChange={(e) => setJobCpus(Number(e.target.value) || 8)}
                      className="w-14 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-slate-200 font-mono"
                      title="请求 CPU 核数"
                    />
                    <span className="text-[10px] text-slate-400">核</span>
                    <input
                      type="number"
                      min={1}
                      max={2048}
                      value={jobMemGb}
                      onChange={(e) => setJobMemGb(Number(e.target.value) || 16)}
                      className="w-14 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-slate-200 font-mono"
                      title="请求内存 GB"
                    />
                    <span className="text-[10px] text-slate-400">GB</span>
                    <button
                      onClick={handleGenerateHpcScript}
                      className="px-2.5 py-0.5 rounded bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer"
                    >
                      生成脚本
                    </button>
                    <button
                      type="button"
                      disabled={!jobScriptPreview}
                      onClick={() => {
                        if (!jobScriptPreview) return;
                        navigator.clipboard.writeText(jobScriptPreview);
                        setCopiedScript(true);
                        setTimeout(() => setCopiedScript(false), 1800);
                      }}
                      className="px-2.5 py-0.5 rounded bg-emerald-600/80 hover:bg-emerald-500 disabled:opacity-40 text-white font-semibold inline-flex items-center gap-1 cursor-pointer transition"
                      title="直接复制生成的安全作业脚本"
                    >
                      {copiedScript ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedScript ? '已复制' : '复制脚本'}</span>
                    </button>
                  </div>
                </div>
              }
              bodyClassName="p-3 flex flex-col gap-2"
            >
              {/* Loaded file -> job input mapping + editable input filename */}
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] shrink-0">
                <span className="text-slate-400">当前载入文件:</span>
                <span
                  className="font-mono text-slate-200 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 max-w-[180px] truncate"
                  title={inspection?.file_path || '未载入'}
                >
                  {inspection ? inspection.file_name : '(未载入)'}
                </span>
                <span className="text-slate-500">→</span>
                <span className="text-slate-400">作业输入文件:</span>
                <input
                  value={jobInputFile}
                  onChange={(e) => setJobInputFile(e.target.value)}
                  placeholder={
                    jobSoftware === 'multiwfn'
                      ? 'job.fchk'
                      : jobSoftware === 'orca'
                      ? 'job.inp'
                      : jobSoftware === 'gromacs'
                      ? 'job.tpr'
                      : 'job.gjf'
                  }
                  className={`w-52 bg-slate-900 border rounded px-2 py-0.5 font-mono focus:outline-none ${
                    jobInputCompatible
                      ? 'border-slate-700 text-slate-100 focus:border-cyan-500/60'
                      : 'border-rose-500/60 text-rose-200 focus:border-rose-400'
                  }`}
                  title="作业脚本实际传入计算软件的输入文件名（可手动修改为远端已有文件名）"
                />
                <span
                  className={`px-1.5 py-0.5 rounded border font-mono text-[10px] ${
                    jobInputCompatible
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                      : 'bg-rose-500/10 border-rose-500/40 text-rose-300'
                  }`}
                >
                  {jobInputCompatible ? '✓ 类型匹配' : '✗ 类型不匹配'}
                </span>
                <button
                  type="button"
                  disabled={uploadingJobInput || !inspection?.file_path}
                  onClick={handleUploadJobInput}
                  className="px-2 py-0.5 rounded bg-emerald-600/80 hover:bg-emerald-500 disabled:opacity-40 text-white font-semibold inline-flex items-center gap-1 cursor-pointer transition"
                  title="把作业输入文件上传到远程当前目录（Gaussian 已生成 .gjf 时上传生成的文本，否则上传当前载入文件并重命名为上面的文件名）"
                >
                  {uploadingJobInput ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
                  <span>上传输入文件到远程</span>
                </button>
              </div>

              {/* Input type mismatch alert + Gaussian .gjf generator */}
              {!jobInputCompatible && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 space-y-2 shrink-0">
                  <div className="text-[11px] text-amber-200 flex items-start gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
                    <span className="leading-relaxed">
                      <b>输入文件类型不匹配：</b>
                      {jobSoftware === 'gaussian'
                        ? 'Gaussian 16'
                        : jobSoftware === 'orca'
                        ? 'ORCA'
                        : jobSoftware === 'multiwfn'
                        ? 'Multiwfn'
                        : 'GROMACS'}{' '}
                      需要 {jobInputRule(jobSoftware)}，但当前作业输入文件为{' '}
                      <code className="font-mono text-rose-200">{jobInputFile || '(空)'}</code>
                      {inspection ? `（来自当前载入的 ${inspection.file_name}）` : '（尚未载入本地文件）'}。
                      {jobSoftware === 'gaussian' &&
                        ' .fchk/.log 等波函数或日志文件不能直接作为 g16 输入，请先由当前分子结构生成 .gjf 输入文件，或手动改成远端已有 .gjf 文件名。'}
                      {jobSoftware === 'multiwfn' &&
                        ' 请改填远程已有的 .fchk/.wfn/.wfx 等波函数文件名，或先上传当前波函数文件。'}
                    </span>
                  </div>

                  {jobSoftware === 'gaussian' && (
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-1.5 items-center text-[11px]">
                      <input
                        value={gjfRoute}
                        onChange={(e) => setGjfRoute(e.target.value)}
                        placeholder="#p B3LYP/6-31G(d) opt freq"
                        className="md:col-span-6 bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono text-slate-100"
                        title="Gaussian 路由卡（默认仅作示例，可自由改为实际泛函/基组/任务关键词）"
                      />
                      <input
                        value={gjfCharge}
                        onChange={(e) => setGjfCharge(e.target.value)}
                        className="md:col-span-1 bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono text-slate-100"
                        title="分子总电荷（默认来自当前波函数摘要，可手动修改）"
                      />
                      <input
                        value={gjfMultiplicity}
                        onChange={(e) => setGjfMultiplicity(e.target.value)}
                        className="md:col-span-1 bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono text-slate-100"
                        title="自旋多重度（默认来自当前波函数摘要，可手动修改）"
                      />
                      <button
                        type="button"
                        disabled={!inspection?.atoms?.length}
                        onClick={handleGenerateGjf}
                        className="md:col-span-4 px-2 py-1 rounded bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition"
                        title="用当前载入分子的三维坐标生成合法的 Gaussian 16 .gjf 输入文本供上传/脚本使用"
                      >
                        <FileText className="w-3 h-3" />
                        <span>由当前分子结构生成 .gjf</span>
                      </button>
                    </div>
                  )}
                  {jobSoftware === 'gaussian' && !inspection?.atoms?.length && (
                    <p className="text-[10px] text-amber-200/80">
                      当前未载入分子坐标：请先在「波函数中心」打开一个 .fchk / .log / .xyz 文件，再点击生成 .gjf。
                    </p>
                  )}
                  {jobSoftware !== 'gaussian' && (
                    <p className="text-[10px] text-amber-200/80">
                      可将上方「作业输入文件」改为 {jobInputRule(jobSoftware)} 中的文件名（例如 {jobSoftware === 'multiwfn' ? 'job.fchk' : jobSoftware === 'orca' ? 'job.inp' : 'job.tpr'}），并点击「上传输入文件到远程」传至当前远端目录。
                    </p>
                  )}
                </div>
              )}

              {generatedGjf && (
                <div className="rounded-xl border border-cyan-500/30 bg-slate-950/60 p-2 space-y-1 shrink-0">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-cyan-200 font-semibold flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      已生成 Gaussian 输入（{jobInputFile}，共 {inspection?.atoms?.length || 0} 个原子坐标）
                    </span>
                    <span className="text-[10px] text-slate-500">
                      点击上方「上传输入文件到远程」可写入远程当前目录，再生成脚本提交
                    </span>
                  </div>
                  <pre className="max-h-28 overflow-auto text-[10px] font-mono text-slate-300 bg-slate-950 border border-slate-800 rounded p-2 whitespace-pre-wrap select-text">
                    {generatedGjf}
                  </pre>
                </div>
              )}

              {inputUploadNotice && (
                <div
                  className={`text-[11px] px-2 py-1 rounded border shrink-0 ${
                    inputUploadNotice.startsWith('✅')
                      ? 'text-emerald-200 bg-emerald-500/10 border-emerald-500/30'
                      : inputUploadNotice.includes('失败')
                      ? 'text-rose-200 bg-rose-500/10 border-rose-500/30'
                      : 'text-cyan-200 bg-cyan-500/10 border-cyan-500/30'
                  }`}
                >
                  {inputUploadNotice}
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px] font-mono shrink-0">
                <input
                  value={jobPartition}
                  onChange={(e) => setJobPartition(e.target.value)}
                  placeholder="队列/分区 (如 all.q)"
                  className="bg-slate-900 border border-slate-700 rounded px-2 py-0.5 text-slate-200"
                  title="目标队列或分区 (可手动填写/修改)"
                />
                <input
                  value={jobScratchRoot}
                  onChange={(e) => setJobScratchRoot(e.target.value)}
                  placeholder="暂存路径 (/tmp)"
                  className="bg-slate-900 border border-slate-700 rounded px-2 py-0.5 text-slate-200"
                  title="计算节点高速暂存根目录 (默认 /tmp)"
                />
                <input
                  value={jobExcludeNodes}
                  onChange={(e) => setJobExcludeNodes(e.target.value)}
                  placeholder="排除节点 (可选)"
                  className="bg-slate-900 border border-slate-700 rounded px-2 py-0.5 text-slate-200"
                  title="需要排除的节点名列表"
                />
                <input
                  value={jobMaxCpusSafe}
                  onChange={(e) => setJobMaxCpusSafe(e.target.value)}
                  placeholder="安全核上限 (可选)"
                  className="bg-slate-900 border border-slate-700 rounded px-2 py-0.5 text-slate-200"
                  title="MAX_CPUS_SAFE 上限，超出自动钳制；留空则不限"
                />
                <input
                  value={jobMaxMemSafe}
                  onChange={(e) => setJobMaxMemSafe(e.target.value)}
                  placeholder="安全内存上限 GB (可选)"
                  className="bg-slate-900 border border-slate-700 rounded px-2 py-0.5 text-slate-200"
                  title="MAX_MEM_GB_SAFE 上限，超出自动钳制；留空则不限"
                />
                <input
                  type="number"
                  min={0.3}
                  max={0.95}
                  step={0.02}
                  value={jobG16MemRatio}
                  onChange={(e) => setJobG16MemRatio(Number(e.target.value) || 0.82)}
                  className="bg-slate-900 border border-slate-700 rounded px-2 py-0.5 text-slate-200"
                  title="Gaussian %mem 占物理内存安全比例 (默认 0.82)"
                />
                <input
                  value={jobKmpStacksize}
                  onChange={(e) => setJobKmpStacksize(e.target.value)}
                  placeholder="KMP_STACKSIZE"
                  className="bg-slate-900 border border-slate-700 rounded px-2 py-0.5 text-slate-200"
                  title="Multiwfn/OpenMP 线程栈大小 (默认 200000000)"
                />
                <div
                  className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-400 truncate"
                  title={`远程 Multiwfn 内核: ${effectiveKernel}`}
                >
                  内核: {baseName(effectiveKernel)}
                </div>
              </div>

              {jobWarnings.length > 0 && (
                <div className="text-[11px] text-amber-200 bg-amber-500/10 border border-amber-500/40 rounded px-2.5 py-1.5 shrink-0 space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold text-amber-300">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>脚本生成警告 ({jobWarnings.length})</span>
                  </div>
                  {jobWarnings.map((w, i) => (
                    <div key={i} className="leading-snug pl-5">
                      • {w}
                    </div>
                  ))}
                </div>
              )}

              <pre className="flex-1 min-h-0 text-[11px] font-mono text-slate-300 bg-slate-950 border border-slate-800 rounded-lg p-2.5 overflow-auto whitespace-pre-wrap select-text">
                {jobScriptPreview ||
                  '# 点击「生成脚本」按 Profile 安全红线自动生成带 /tmp 暂存与 trap 回收的作业脚本...\n# 脚本中的输入文件名取自上方「作业输入文件」，若类型不匹配会在此前给出警告。'}
              </pre>
            </ResizablePanel>
          }
        />
      </div>

      {/* Remote SFTP Text Editor Modal */}
      {editorPath !== null && (
        <div className="fixed inset-0 z-[9998] bg-black/65 backdrop-blur-sm flex items-center justify-center p-3 md:p-6">
          <div className="w-full h-full max-w-[1600px] glass-panel rounded-2xl border border-cyan-500/50 shadow-2xl flex flex-col overflow-hidden">
            <div className="shrink-0 px-4 py-2.5 border-b border-slate-800 flex items-center justify-between gap-2 flex-wrap bg-slate-950/50">
              <div className="flex items-center gap-2 min-w-0">
                <Pencil className="w-4 h-4 text-amber-300 shrink-0" />
                <span className="text-xs font-bold text-slate-100">远程 SFTP 在线编辑器</span>
                <code
                  className="text-[11px] font-mono text-cyan-200 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 truncate max-w-[46vw]"
                  title={editorPath}
                >
                  {editorPath}
                </code>
                {editorDirty && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-[10px] text-amber-200 font-mono">
                    未保存修改
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={editorLoading || editorSaving}
                  onClick={() => navigator.clipboard.writeText(editorContent)}
                  className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 hover:border-slate-500 text-xs text-slate-200 flex items-center gap-1 cursor-pointer disabled:opacity-40"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>复制</span>
                </button>
                <button
                  type="button"
                  disabled={editorLoading || editorSaving || !editorDirty}
                  onClick={saveRemoteEditor}
                  className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer transition"
                  title="写回远程服务器 (Ctrl+S)"
                >
                  {editorSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  <span>{editorSaving ? '保存中...' : '保存到远程'}</span>
                </button>
                <button
                  type="button"
                  onClick={closeRemoteEditor}
                  className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 hover:border-rose-400/60 text-xs text-slate-200 hover:text-rose-200 flex items-center gap-1 cursor-pointer transition"
                  title="关闭 (Esc)"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>关闭</span>
                </button>
              </div>
            </div>
            <div className="flex-1 min-h-0 flex flex-col p-3 gap-2">
              {editorError && (
                <div className="shrink-0 text-[11px] px-2.5 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/40 text-rose-200 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{editorError}</span>
                </div>
              )}
              {editorLoading ? (
                <div className="flex-1 flex items-center justify-center text-xs text-slate-400 gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
                  正在从远程读取 {baseName(editorPath)} ...
                </div>
              ) : (
                <textarea
                  autoFocus
                  spellCheck={false}
                  value={editorContent}
                  onChange={(e) => setEditorContent(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                      e.preventDefault();
                      if (editorDirty && !editorSaving) saveRemoteEditor();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      closeRemoteEditor();
                    }
                  }}
                  className="flex-1 min-h-0 w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs font-mono leading-relaxed text-slate-100 focus:outline-none focus:border-cyan-500/60 resize-none"
                  placeholder="远程文件内容..."
                />
              )}
              <div className="shrink-0 flex items-center justify-between text-[10px] text-slate-500 flex-wrap gap-1">
                <span>支持直接编辑 .gjf / .sh / .log / .inp / .txt 等文本文件；Ctrl+S 保存到远程，Esc 关闭。</span>
                <span className="font-mono">
                  {editorContent.length} 字符 · {editorContent.split(/\r?\n/).length} 行
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
