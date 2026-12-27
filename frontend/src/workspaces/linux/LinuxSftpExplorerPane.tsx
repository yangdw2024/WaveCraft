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

export const LinuxSftpExplorerPane: React.FC<{ ctrl: LinuxServerController }> = ({ ctrl }) => {
  const {
    inspection,
    activeServer,
    currentRemoteDir,
    setCurrentRemoteDir,
    filterPattern,
    setFilterPattern,
    remoteFiles,
    setPreview,
    loadingFiles,
    fetchingFile,
    fetchNotice,
    uploadingLocal,
    uploadInputRef,
    remoteTargetFile,
    setRemoteTargetFile,
    hpcProfiles,
    sftpListHeight,
    setSftpListHeight,
    sftpMaximized,
    setSftpMaximized,
    isDraggingSftp,
    sftpListRef,
    baseConn,
    effectiveRemoteDir,
    shortenDir,
    startDragSftp,
    refreshRemoteFiles,
    handleFetchAndLoad,
    handleUploadCurrentFile,
    handleUploadLocalPicker,
    openRemoteEditor,
    navUpDir,
  } = ctrl;

  return (
          <div
            className={`${
              sftpMaximized
                ? 'fixed inset-4 z-[9999] rounded-2xl bg-[#070b12] border border-cyan-500/50 shadow-2xl p-6 flex flex-col gap-3'
                : 'glass-panel rounded-2xl p-4 gap-3 flex flex-col h-full min-h-[460px]'
            }`}
          >
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h3 className="text-xs font-bold text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
                <FolderOpen className="w-3.5 h-3.5 text-cyan-400" />
                <span>远程文件系统 · SFTP 编辑 / 上传 / 拉取</span>
              </h3>

              <div className="flex items-center gap-1">
                <input
                  ref={uploadInputRef}
                  type="file"
                  className="hidden"
                  onChange={handleUploadLocalPicker}
                />
                <button
                  type="button"
                  disabled={!inspection?.file_path || uploadingLocal}
                  onClick={handleUploadCurrentFile}
                  className="px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 text-[11px] font-semibold text-emerald-200 disabled:opacity-40 flex items-center gap-1 cursor-pointer transition"
                  title={
                    inspection?.file_path
                      ? `上传当前载入文件 ${inspection.file_name} 到 ${shortenDir(effectiveRemoteDir)}`
                      : '请先在波函数中心载入本地文件'
                  }
                >
                  {uploadingLocal ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
                  <span>上传当前</span>
                </button>
                <button
                  type="button"
                  disabled={uploadingLocal}
                  onClick={() => uploadInputRef.current?.click()}
                  className="px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] text-slate-200 disabled:opacity-40 flex items-center gap-1 cursor-pointer transition"
                  title="从本机选择任意文件上传到当前远程目录"
                >
                  <UploadCloud className="w-3 h-3 text-cyan-300" />
                  <span>上传本地…</span>
                </button>
                <button
                  disabled={loadingFiles}
                  onClick={() => refreshRemoteFiles(effectiveRemoteDir)}
                  className="text-[11px] text-cyan-400 hover:text-cyan-300 flex items-center gap-1 cursor-pointer px-1.5"
                >
                  <RefreshCw className={`w-3 h-3 ${loadingFiles ? 'animate-spin' : ''}`} />
                  <span>刷新</span>
                </button>

                <Tooltip content={sftpMaximized ? '还原窗口' : '全屏最大化文件浏览器'}>
                  <button
                    onClick={() => setSftpMaximized(!sftpMaximized)}
                    className="p-1 rounded-lg bg-slate-900 border border-slate-800 hover:border-cyan-500/40 text-slate-400 hover:text-cyan-300 cursor-pointer transition"
                  >
                    {sftpMaximized ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                  </button>
                </Tooltip>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-1.5">
                <button
                  onClick={navUpDir}
                  className="px-2 py-1 rounded-lg bg-slate-900 border border-slate-800 hover:border-slate-700 text-xs text-slate-300 cursor-pointer"
                  title="返回上一级目录"
                >
                  &larr; 上级
                </button>
                <input
                  value={currentRemoteDir}
                  onChange={(e) => setCurrentRemoteDir(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && refreshRemoteFiles(currentRemoteDir)}
                  className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1 text-xs font-mono text-slate-200"
                  placeholder="~/jobs"
                />
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] text-slate-400">过滤格式:</span>
                {(['*.fchk', '*.gjf', '*.log', '*.sh', '*.cub*', '*'] as const).map((pat) => (
                  <button
                    key={pat}
                    onClick={() => {
                      setFilterPattern(pat);
                      refreshRemoteFiles(currentRemoteDir, pat);
                    }}
                    className={`px-2 py-0.5 rounded text-[10px] font-mono cursor-pointer transition ${
                      filterPattern === pat
                        ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/50'
                        : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
                    }`}
                  >
                    {pat}
                  </button>
                ))}
                <span className="text-[10px] text-slate-500 ml-auto hidden sm:inline">
                  点击文件填入远程目标 · 点 ✎ 在线编辑 / 保存
                </span>
              </div>
            </div>

            {fetchNotice && (
              <div className="p-2 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-[11px] text-cyan-200 break-all">
                {fetchNotice}
              </div>
            )}

            <div
              ref={sftpListRef}
              style={!sftpMaximized && sftpListHeight !== null ? { height: `${sftpListHeight}px` } : undefined}
              className={`w-full overflow-y-auto rounded-xl border border-slate-800 bg-slate-950/60 divide-y divide-slate-800/60 ${
                sftpMaximized
                  ? 'flex-1 min-h-0'
                  : sftpListHeight !== null
                  ? 'flex-none'
                  : 'flex-1 min-h-[160px]'
              }`}
            >
              {remoteFiles.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center p-8 text-center text-xs text-slate-500">
                  <HardDrive className="w-8 h-8 text-slate-700 mb-2" />
                  <p>该目录下暂无匹配文件，或尚未连接到服务器</p>
                  <p className="text-[10px] text-slate-600 mt-1">
                    点击上方「测试并连接服务器」加载文件树，或用「上传当前 / 上传本地…」传输文件
                  </p>
                </div>
              ) : (
                remoteFiles.map((file) => {
                  const editable = !file.is_dir && EDITABLE_EXTS.has(extLower(file.name));
                  const loadable = !file.is_dir && LOADABLE_EXTS.has(extLower(file.name));
                  const selected = remoteTargetFile === file.path;
                  return (
                    <div
                      key={file.path}
                      className={`p-2.5 flex items-center justify-between gap-2 transition group text-xs ${
                        selected ? 'bg-cyan-500/10' : 'hover:bg-slate-900/60'
                      }`}
                    >
                      <div
                        className="flex items-center gap-2 min-w-0 cursor-pointer flex-1"
                        title={file.path}
                        onClick={() => {
                          if (file.is_dir) {
                            refreshRemoteFiles(file.path);
                          } else {
                            setRemoteTargetFile(file.path);
                          }
                        }}
                      >
                        {file.is_dir ? (
                          <Folder className="w-4 h-4 text-amber-400 shrink-0" />
                        ) : file.is_quantum_file ? (
                          <HardDrive className="w-4 h-4 text-cyan-400 shrink-0" />
                        ) : (
                          <FileText className="w-4 h-4 text-slate-500 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <p
                            className={`font-mono truncate transition-colors ${
                              selected ? 'text-cyan-200 font-semibold' : 'text-slate-200 group-hover:text-cyan-300'
                            }`}
                          >
                            {file.name}
                          </p>
                          <p className="text-[10px] text-slate-500 font-mono">
                            {file.is_dir
                              ? '目录'
                              : `${(file.size / 1024 / 1024).toFixed(2)} MB · ${(file.ext || '—').replace('.', '').toUpperCase() || 'FILE'}`}
                          </p>
                        </div>
                      </div>

                      {!file.is_dir && (
                        <div className="flex items-center gap-1 shrink-0">
                          {isCube(file) && (
                            <button
                              onClick={() => setPreview({
                                ...baseConn, remote_path: file.path,
                                allowed_workdir: hpcProfiles.find(p => p.id === activeServer.id)?.allowed_workdir,
                              })}
                              className="px-2 py-1 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-400/30 text-[11px] text-emerald-200 flex items-center gap-1 cursor-pointer"
                            >
                              <Box className="w-3 h-3" />远程流式预览
                            </button>
                          )}
                          {editable && (
                            <button
                              onClick={() => openRemoteEditor(file.path)}
                              className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-slate-200 flex items-center gap-1 cursor-pointer transition"
                              title="在线编辑远程文本文件（.gjf / .sh / .log 等），保存后直接写回服务器"
                            >
                              <Pencil className="w-3 h-3 text-amber-300" />
                              <span>编辑</span>
                            </button>
                          )}
                          <button
                            disabled={fetchingFile === file.path}
                            onClick={() => handleFetchAndLoad(file.path, loadable)}
                            className="px-2 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-[11px] font-semibold text-cyan-200 flex items-center gap-1 transition cursor-pointer disabled:opacity-50"
                            title={
                              loadable
                                ? '下载到本地并立即在 WaveCraft 中载入 3D 分子视口'
                                : '下载到本地缓存目录（可在本地编辑器查看）'
                            }
                          >
                            {fetchingFile === file.path ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Download className="w-3 h-3 text-cyan-300" />
                            )}
                            <span>{loadable ? '拉取并载入' : '拉取'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {!sftpMaximized && (
              <div
                onMouseDown={startDragSftp}
                onDoubleClick={() => setSftpListHeight(null)}
                className={`w-full h-2.5 flex items-center justify-center cursor-row-resize rounded-md transition select-none group shrink-0 ${
                  isDraggingSftp ? 'bg-cyan-500/40' : 'hover:bg-cyan-500/20'
                }`}
                title="按住上下拖拽自由调节文件列表高度（双击恢复自适应等高填充）"
              >
                <div className="w-12 h-1 rounded-full bg-slate-700 group-hover:bg-cyan-400 transition" />
              </div>
            )}
          </div>
  );
};
