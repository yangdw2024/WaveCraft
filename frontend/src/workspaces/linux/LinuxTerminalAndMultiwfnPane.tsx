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

export const LinuxTerminalAndMultiwfnPane: React.FC<{ ctrl: LinuxServerController }> = ({ ctrl }) => {
  const {
    inspection,
    activeServer,
    testing,
    connected,
    detectedScheduler,
    fetchingFile,
    uploadingLocal,
    shellCmd,
    setShellCmd,
    runningCmd,
    cmdStdout,
    setCmdStdout,
    cmdExitCode,
    setCmdExitCode,
    cmdHistory,
    historyCursor,
    setHistoryCursor,
    historyDraftRef,
    remoteTargetFile,
    setRemoteTargetFile,
    remoteCommands,
    setRemoteCommands,
    runningMultiwfn,
    multiwfnStdout,
    setMultiwfnStdout,
    multiwfnExitCode,
    setMultiwfnExitCode,
    multiwfnCreatedFiles,
    detectedMultiwfnPaths,
    effectiveRemoteDir,
    shortenDir,
    promptPrefix,
    kernelOptions,
    effectiveKernel,
    quickCommands,
    updateActiveServer,
    testConnection,
    handleFetchAndLoad,
    handleQuickUploadAndTarget,
    runShellCommand,
    runRemoteMultiwfn,
  } = ctrl;

  return (
          <div className="space-y-4">
            {/* Scheduler-Aware Remote Shell Terminal */}
            <div className="glass-panel rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h3 className="text-xs font-bold text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
                  <Terminal className="w-3.5 h-3.5 text-cyan-400" />
                  <span>
                    远程交互式终端
                    {detectedScheduler === 'slurm'
                      ? ' (Slurm)'
                      : detectedScheduler === 'sge'
                      ? ' (SGE)'
                      : detectedScheduler === 'pbs'
                      ? ' (PBS)'
                      : detectedScheduler === 'none'
                      ? ' (无作业调度器)'
                      : ' (连接后自动识别调度器)'}
                  </span>
                </h3>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {runningCmd && (
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-200 border border-cyan-400/40 flex items-center gap-1">
                      <Loader2 className="w-2.5 h-2.5 animate-spin" />
                      执行中...
                    </span>
                  )}
                  {cmdExitCode !== null && (
                    <span
                      className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${
                        cmdExitCode === 0
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                      }`}
                    >
                      退出状态码: {cmdExitCode}
                    </span>
                  )}
                </div>
              </div>

              {/* Scheduler-matched Quick Commands */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] text-slate-400">
                  {detectedScheduler === 'slurm'
                    ? 'Slurm 快速指令:'
                    : detectedScheduler === 'sge'
                    ? 'SGE 快速指令:'
                    : detectedScheduler === 'pbs'
                    ? 'PBS 快速指令:'
                    : '通用快速指令:'}
                </span>
                {quickCommands.map((item) => (
                  <button
                    key={item.label}
                    onClick={() => {
                      setShellCmd(item.cmd);
                      runShellCommand(item.cmd);
                    }}
                    className="px-2 py-0.5 rounded-lg bg-slate-900 border border-slate-800 hover:border-cyan-500/40 text-[11px] font-mono text-slate-300 hover:text-cyan-200 transition cursor-pointer"
                    title={item.cmd}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {connected === true && detectedScheduler === 'unknown' && (
                <p className="text-[11px] text-amber-300/90">
                  尚未识别调度器类型：点击上方「测试并连接服务器」或下方「只读节点探空」会自动探测 Slurm / SGE / PBS。
                </p>
              )}

              {/* Terminal Input (auto-growing & scrollable textarea) */}
              <div className="flex items-end gap-2">
                <div className="flex-1 min-w-0 bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 flex items-start gap-1.5 focus-within:border-cyan-500/60">
                  <span
                    className="text-cyan-400 font-mono text-[11px] max-w-[38%] truncate shrink-0 select-none pt-0.5"
                    title={promptPrefix()}
                  >
                    {promptPrefix()}
                  </span>
                  <textarea
                    rows={1}
                    value={shellCmd}
                    onChange={(e) => {
                      setShellCmd(e.target.value);
                      setHistoryCursor(null);
                      const el = e.currentTarget;
                      el.style.height = 'auto';
                      el.style.height = `${Math.min(128, Math.max(24, el.scrollHeight))}px`;
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        const cmdToRun = shellCmd;
                        e.currentTarget.style.height = '24px';
                        runShellCommand(cmdToRun);
                      } else if (e.key === 'ArrowUp' && !shellCmd.includes('\n')) {
                        e.preventDefault();
                        if (cmdHistory.length === 0) return;
                        if (historyCursor === null) {
                          historyDraftRef.current = shellCmd;
                          const idx = cmdHistory.length - 1;
                          setHistoryCursor(idx);
                          setShellCmd(cmdHistory[idx]);
                        } else if (historyCursor > 0) {
                          const idx = historyCursor - 1;
                          setHistoryCursor(idx);
                          setShellCmd(cmdHistory[idx]);
                        }
                      } else if (e.key === 'ArrowDown' && !shellCmd.includes('\n')) {
                        e.preventDefault();
                        if (historyCursor === null) return;
                        if (historyCursor < cmdHistory.length - 1) {
                          const idx = historyCursor + 1;
                          setHistoryCursor(idx);
                          setShellCmd(cmdHistory[idx]);
                        } else {
                          setHistoryCursor(null);
                          setShellCmd(historyDraftRef.current);
                        }
                      } else if (e.key === 'l' && e.ctrlKey) {
                        e.preventDefault();
                        setCmdStdout('');
                        setCmdExitCode(null);
                      } else if (e.key === 'c' && e.ctrlKey && runningCmd) {
                        e.preventDefault();
                        setCmdStdout(
                          (prev) =>
                            `${prev ? prev + '\n' : ''}^C [提示] 已记录中断请求；当前远程同步调用仍在执行，若需强制终止可在新终端执行 kill / pkill 对应进程。`
                        );
                      }
                    }}
                    className="flex-1 min-w-0 bg-transparent py-0.5 text-xs font-mono text-slate-100 placeholder-slate-600 focus:outline-none resize-none overflow-y-auto max-h-32 leading-relaxed"
                    placeholder="输入命令，如: ll · cd .. · pwd · Enter 执行 / Shift+Enter 换行 / ↑↓ 历史"
                  />
                </div>
                <button
                  disabled={runningCmd}
                  onClick={() => runShellCommand(shellCmd)}
                  className="px-3.5 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {runningCmd ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                  <span>执行</span>
                </button>
                <button
                  disabled={!runningCmd}
                  onClick={() => {
                    setCmdStdout(
                      (prev) =>
                        `${prev ? prev + '\n' : ''}^C [提示] 已向本地显示层发送中断提示；若远程命令仍在运行，请用新指令 kill/pkill 清理。`
                    );
                  }}
                  className="px-2.5 py-2 rounded-xl bg-slate-900 hover:bg-rose-500/20 border border-slate-700 hover:border-rose-400/50 text-slate-300 hover:text-rose-200 text-xs flex items-center gap-1 cursor-pointer disabled:opacity-30 shrink-0"
                  title="中断当前等待（远程 SSH 同步命令可能仍在执行）"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>中断</span>
                </button>
              </div>

              <div className="flex items-center gap-2 text-[10px] text-slate-500 flex-wrap">
                <span className="flex items-center gap-1">
                  <ArrowUp className="w-3 h-3" /> ↑ / ↓ 浏览历史命令
                </span>
                <span>·</span>
                <span>支持内置 cd / pwd / history / clear（Ctrl+L 清屏）</span>
                <span>·</span>
                <span>已自动加载 ~/.bashrc 与 ll / la / l 别名</span>
              </div>

              <ExpandableConsole
                title="交互终端会话流"
                content={cmdStdout}
                placeholder={`${promptPrefix()}# 在此输入命令并与远程 Shell 会话式交互；支持 cd 切换 cwd、↑↓ 历史、Ctrl+L 清屏、Ctrl+C 中断提示...`}
                initialHeight={240}
                onClear={() => {
                  setCmdStdout('');
                  setCmdExitCode(null);
                }}
              />
            </div>

            {/* Remote Multiwfn Execution Engine */}
            <div className="glass-panel rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-xs font-bold text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-blue-400" />
                  <span>远程 Multiwfn 算力卸载引擎 (远程内核可选 · 输出自动回传)</span>
                </h3>
                <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                  <span className="text-slate-400">远程计算内核:</span>
                  <select
                    value={effectiveKernel}
                    onChange={(e) => updateActiveServer({ remote_multiwfn_path: e.target.value })}
                    className="bg-slate-950 border border-emerald-500/40 rounded-lg px-2 py-1 text-[11px] font-mono text-emerald-200 max-w-[260px]"
                    title="选择或查看远程 Multiwfn 可执行内核（连接/探测后自动填充）"
                  >
                    {kernelOptions.length > 0 && (
                      <optgroup label={`已探测/已配置 (${kernelOptions.length})`}>
                        {kernelOptions.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <optgroup label="PATH 回退命令">
                      <option value="Multiwfn_noGUI">Multiwfn_noGUI (PATH 查找)</option>
                      <option value="Multiwfn">Multiwfn (PATH 查找)</option>
                    </optgroup>
                  </select>
                  <input
                    value={activeServer.remote_multiwfn_path || ''}
                    onChange={(e) => updateActiveServer({ remote_multiwfn_path: e.target.value })}
                    placeholder="或手动填写绝对路径"
                    className="w-44 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-[11px] font-mono text-cyan-200"
                    title="当前使用的远程 Multiwfn 可执行文件路径，支持直接编辑或点击右侧重新探测"
                  />
                  <button
                    type="button"
                    disabled={testing}
                    onClick={testConnection}
                    className="px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-sky-200 cursor-pointer transition"
                    title="重新探测远程服务器上的 Multiwfn / Multiwfn_noGUI 路径"
                  >
                    {testing ? '探测中...' : '探测内核'}
                  </button>
                </div>
              </div>

              {/* Remote kernel status notice */}
              {testing ? (
                <div className="text-[11px] px-2.5 py-1.5 rounded-lg bg-sky-500/10 border border-sky-400/30 text-sky-200 flex items-center gap-1.5">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  正在扫描远程服务器上的 Multiwfn_noGUI / Multiwfn 与作业调度器...
                </div>
              ) : detectedMultiwfnPaths.length > 0 ? (
                <div className="text-[11px] px-2.5 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 flex items-center gap-1.5 flex-wrap">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    已探测到 {detectedMultiwfnPaths.length} 个远程 Multiwfn 内核，可在下拉框切换；当前远程执行将调用：
                  </span>
                  <code className="font-mono text-emerald-100 bg-slate-950/60 px-1.5 py-0.5 rounded">
                    {effectiveKernel}
                  </code>
                  {!connected && <span className="text-amber-300">（尚未连接，执行前请先「测试并连接服务器」）</span>}
                </div>
              ) : connected ? (
                <div className="text-[11px] px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 flex items-start gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    未在远程 PATH 或常见目录发现 Multiwfn_noGUI / Multiwfn。当前会回退调用
                    <code className="font-mono mx-1">{effectiveKernel}</code>
                    ，如提示 command not found：请点击「探测内核」重扫，或在左侧 SFTP 上传 Multiwfn 可执行文件后在此填写其绝对路径（例如
                    <code className="font-mono mx-1">~/Multiwfn_3.8_dev_bin_Linux_noGUI/Multiwfn_noGUI</code>）。
                  </span>
                </div>
              ) : (
                <div className="text-[11px] px-2.5 py-1.5 rounded-lg bg-slate-900/70 border border-slate-700/70 text-slate-300 flex items-start gap-1.5">
                  <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-cyan-300" />
                  <span>
                    尚未连接服务器：点击右上「测试并连接服务器」（或此处「探测内核」）会自动探测远程 Multiwfn
                    可执行路径并填入上方下拉框；也可以手动填写绝对路径。远程 Multiwfn 与本地 WaveCraft
                    使用同一个内核程序，计算完成后会自动把新生成的波函数/输出文件拉回本地用于 3D 与图表可视化。
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
                <div className="md:col-span-5 space-y-2">
                  <div>
                    <label className="text-[11px] font-semibold text-slate-400 block mb-1">
                      远程目标文件 (在左侧点击或手动填入)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        value={remoteTargetFile}
                        onChange={(e) => setRemoteTargetFile(e.target.value)}
                        className="flex-1 min-w-0 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-200"
                        placeholder="点击左侧文件名自动填入，或输入远端波函数路径"
                      />
                      <button
                        type="button"
                        disabled={!inspection?.file_path || uploadingLocal}
                        onClick={handleQuickUploadAndTarget}
                        className="px-2 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 text-[11px] text-emerald-200 disabled:opacity-40 flex items-center gap-1 cursor-pointer shrink-0"
                        title="将当前载入的本地波函数上传到远程当前目录，并自动填入为下方目标文件"
                      >
                        <Upload className="w-3 h-3" />
                        <span>上传当前</span>
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] font-semibold text-slate-400 block mb-1">
                      Multiwfn 输入命令序列 (每行一条；执行内核: {effectiveKernel})
                    </label>
                    <textarea
                      rows={4}
                      value={remoteCommands}
                      onChange={(e) => setRemoteCommands(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2 text-xs font-mono text-cyan-300 focus:outline-none focus:border-blue-500/60"
                      placeholder="0&#10;1&#10;q"
                    />
                  </div>

                  <button
                    disabled={runningMultiwfn || !remoteTargetFile.trim()}
                    onClick={runRemoteMultiwfn}
                    className="w-full py-2 rounded-xl bg-gradient-to-r from-blue-500 to-indigo-600 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 transition shadow-lg shadow-blue-500/20"
                  >
                    {runningMultiwfn ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Play className="w-3.5 h-3.5" />
                    )}
                    <span>在远程节点执行 Multiwfn 并回传新文件</span>
                  </button>
                  <p className="text-[10px] text-slate-500 leading-snug">
                    提示：常用输出如 cube / fchk 会写入当前远程目录 {shortenDir(effectiveRemoteDir)}；执行结束后自动探测新增文件，并自动拉取第一个可载入的波函数文件到本地 WaveCraft。
                  </p>
                </div>

                <div className="md:col-span-7 min-w-0">
                  <ExpandableConsole
                    title="远程 Multiwfn 标准输出流"
                    content={multiwfnStdout}
                    placeholder="远程 Multiwfn 执行输出将实时显示于此；退出码也会在完成后显示..."
                    initialHeight={248}
                    onClear={() => {
                      setMultiwfnStdout('');
                      setMultiwfnExitCode(null);
                    }}
                    headerBadge={
                      multiwfnExitCode !== null ? (
                        <span
                          className={`text-[10px] font-mono px-1.5 py-0.5 rounded-full ${
                            multiwfnExitCode === 0
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                          }`}
                        >
                          exit {multiwfnExitCode}
                        </span>
                      ) : undefined
                    }
                  />
                </div>
              </div>

              {/* Newly created remote outputs with one-click pull-back */}
              {multiwfnCreatedFiles.length > 0 && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-2.5 space-y-1.5">
                  <div className="text-[11px] font-semibold text-emerald-200 flex items-center justify-between gap-2 flex-wrap">
                    <span className="flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      远程 Multiwfn 新生成 {multiwfnCreatedFiles.length} 个文件（可一键拉回本地可视化）
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">
                      目录: {shortenDir(effectiveRemoteDir)}
                    </span>
                  </div>
                  <div className="space-y-1">
                    {multiwfnCreatedFiles.map((f) => {
                      const loadable = LOADABLE_EXTS.has(extLower(f.name));
                      return (
                        <div
                          key={f.path}
                          className="flex items-center justify-between gap-2 flex-wrap text-[11px] font-mono bg-slate-950/50 border border-slate-800/80 rounded-lg px-2 py-1"
                        >
                          <span className="text-slate-200 truncate" title={f.path}>
                            {f.name}{' '}
                            <span className="text-slate-500">
                              ({f.size > 1024 * 1024 ? `${(f.size / 1024 / 1024).toFixed(2)} MB` : `${(f.size / 1024).toFixed(1)} KB`})
                            </span>
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => setRemoteTargetFile(f.path)}
                              className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-cyan-200 cursor-pointer"
                              title="将该文件设为下一次远程 Multiwfn 的输入文件"
                            >
                              设为输入
                            </button>
                            {loadable && (
                              <button
                                type="button"
                                disabled={fetchingFile === f.path}
                                onClick={() => handleFetchAndLoad(f.path, true)}
                                className="px-2 py-0.5 rounded bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 disabled:opacity-50 flex items-center gap-1 cursor-pointer"
                              >
                                {fetchingFile === f.path ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Download className="w-3 h-3" />
                                )}
                                <span>拉取并可视化</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={fetchingFile === f.path}
                              onClick={() => handleFetchAndLoad(f.path, false)}
                              className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 disabled:opacity-50 cursor-pointer"
                            >
                              仅拉取
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
  );
};
