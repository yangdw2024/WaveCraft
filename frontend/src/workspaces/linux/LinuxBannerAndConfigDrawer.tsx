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

export const LinuxBannerAndConfigDrawer: React.FC<{ ctrl: LinuxServerController }> = ({ ctrl }) => {
  const {
    servers,
    selectedServerId,
    setSelectedServerId,
    showConfig,
    setShowConfig,
    activeServer,
    testing,
    connected,
    setConnected,
    statusMsg,
    setStatusMsg,
    remoteUname,
    setRemoteHome,
    remoteMultiwfnFound,
    setRemoteMultiwfnFound,
    detectedScheduler,
    setDetectedScheduler,
    setCurrentRemoteDir,
    remoteFiles,
    preview,
    setPreview,
    setMultiwfnCreatedFiles,
    probeTimeoutSecs,
    setProbeTimeoutSecs,
    cmdTimeoutSecs,
    setCmdTimeoutSecs,
    remoteMwfnTimeoutSecs,
    setRemoteMwfnTimeoutSecs,
    setHpcProbeOut,
    setDetectedMultiwfnPaths,
    effectiveRemoteDir,
    shortenDir,
    handleAddCustomSshNode,
    updateActiveServer,
    saveConfiguration,
    testConnection,
  } = ctrl;

  return (
    <>
      {/* Top Banner: Connection Status & Server Profile Picker */}
      {preview && (
        <RemoteCubePreview request={preview} files={remoteFiles.filter(isCube)} onClose={() => setPreview(null)} />
      )}
      <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-slate-950 via-cyan-950/20 to-slate-950 border-cyan-500/20">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-400 to-blue-600 flex items-center justify-center text-slate-950 font-bold shadow-lg shadow-cyan-500/25">
            <Server className="w-6 h-6 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-bold text-slate-100">
                Linux 智算中心 · 远程集群与超算交互通道
              </h2>
              {connected === true && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-mono text-emerald-300 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  已连接至 {activeServer.is_wsl ? activeServer.distro || 'WSL2' : activeServer.host}
                </span>
              )}
              {connected === false && (
                <span className="px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/30 text-[10px] font-mono text-rose-300 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                  未连接 / 连接失败
                </span>
              )}
              {connected === true && detectedScheduler !== 'unknown' && (
                <span
                  className={`px-2 py-0.5 rounded-full border text-[10px] font-mono ${
                    detectedScheduler === 'none'
                      ? 'bg-slate-800/70 border-slate-600/60 text-slate-300'
                      : 'bg-sky-500/15 border-sky-400/40 text-sky-200'
                  }`}
                  title="连接时自动探测的作业调度器"
                >
                  调度器: {detectedScheduler === 'none' ? '未检测到' : detectedScheduler.toUpperCase()}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-0.5 flex items-center gap-2 flex-wrap">
              <span>打通本地 WaveCraft 与 Linux 超算集群</span>
              <span className="text-slate-600">|</span>
              <span className="font-mono text-cyan-300 font-semibold">
                {activeServer.is_wsl
                  ? `WSL2:${activeServer.distro || 'Ubuntu'}`
                  : `${activeServer.username}@${activeServer.host}:${activeServer.port}`}
              </span>
              {remoteUname && (
                <>
                  <span className="text-slate-600">|</span>
                  <span className="text-slate-400 font-mono">
                    {remoteUname.split(' ')[0]} {remoteUname.split(' ')[2] || ''}
                  </span>
                </>
              )}
              {remoteMultiwfnFound && (
                <>
                  <span className="text-slate-600">|</span>
                  <span className="text-emerald-400 font-mono">Multiwfn: {remoteMultiwfnFound}</span>
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={selectedServerId}
            onChange={(e) => {
              const id = e.target.value;
              setSelectedServerId(id);
              const found = servers.find((s) => s.id === id);
              if (found?.remote_work_dir) setCurrentRemoteDir(found.remote_work_dir);
              setConnected(null);
              setStatusMsg('');
              setDetectedScheduler('unknown');
              setDetectedMultiwfnPaths(found?.remote_multiwfn_path ? [found.remote_multiwfn_path] : []);
              setRemoteMultiwfnFound(found?.remote_multiwfn_path || null);
              setRemoteHome('');
              setMultiwfnCreatedFiles([]);
              setHpcProbeOut('');
            }}
            className="bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-cyan-200 font-mono"
            title="切换已保存的服务器或自动发现的 ~/.ssh/config 集群别名"
          >
            {servers.length === 0 ? (
              <option value="">(未检测到节点 · 点击添加或配置 ~/.ssh/config)</option>
            ) : (
              servers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))
            )}
          </select>

          <button
            type="button"
            onClick={handleAddCustomSshNode}
            className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 cursor-pointer"
            title="手动添加一个 SSH 计算节点"
          >
            + 新增 SSH 节点
          </button>

          <button
            disabled={testing}
            onClick={testConnection}
            className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:brightness-110 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition shadow-lg shadow-cyan-500/20"
          >
            {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5" />}
            <span>{testing ? '探测中...' : '测试并连接服务器'}</span>
          </button>

          <button
            onClick={() => setShowConfig((v) => !v)}
            className={`px-3 py-1.5 rounded-xl border text-xs font-medium transition cursor-pointer flex items-center gap-1.5 ${
              showConfig
                ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                : 'bg-slate-900 border-slate-800 text-slate-300 hover:text-white'
            }`}
          >
            <Settings2 className="w-3.5 h-3.5" />
            <span>配置与凭证</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <div
          className={`p-2.5 rounded-xl text-xs flex items-center gap-2 ${
            connected
              ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-200'
              : 'bg-slate-900 border border-slate-800 text-slate-300'
          }`}
        >
          <AlertCircle className="w-4 h-4 text-cyan-400 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* Expandable Configuration Drawer */}
      {showConfig && (
        <div className="glass-panel rounded-2xl p-4 space-y-4 border border-cyan-500/30 bg-slate-950/90">
          <div className="flex items-center gap-2 pb-2 border-b border-slate-800 flex-wrap">
            <span className="text-xs font-medium text-slate-400">连接模式:</span>
            <button
              onClick={() => updateActiveServer({ is_wsl: true, host: 'wsl' })}
              className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer transition ${
                activeServer.is_wsl
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40 shadow-sm'
                  : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
              }`}
            >
              本地 WSL2 原生极速 (免 SSH 服务)
            </button>
            <button
              onClick={() =>
                updateActiveServer({ is_wsl: false, host: activeServer.host === 'wsl' ? '' : activeServer.host })
              }
              className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer transition ${
                !activeServer.is_wsl
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-400/40 shadow-sm'
                  : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
              }`}
            >
              远程 SSH / 超算集群
            </button>
            {activeServer.is_wsl && (
              <span className="text-[11px] text-emerald-400 ml-auto font-mono bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                ✓ 原生支持 \\wsl$\{activeServer.distro || 'Ubuntu'} 极速文件流
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">服务器名称 (备注)</label>
              <input
                value={activeServer.name}
                onChange={(e) => updateActiveServer({ name: e.target.value })}
                className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-200"
                placeholder="校级超算节点 / 本地 WSL2"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">
                {activeServer.is_wsl ? 'WSL 分发版名称 (Distro)' : '主机 IP / 域名或 SSH 别名 (Host)'}
              </label>
              <input
                value={activeServer.is_wsl ? activeServer.distro || 'Ubuntu' : activeServer.host}
                onChange={(e) =>
                  activeServer.is_wsl
                    ? updateActiveServer({ distro: e.target.value, host: 'wsl' })
                    : updateActiveServer({ host: e.target.value })
                }
                className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-1.5 text-xs font-mono text-slate-200"
                placeholder={
                  activeServer.is_wsl ? '填写 wsl -l -q 查到的发行版名' : '填写 IP / 域名 或 ~/.ssh/config 别名'
                }
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">
                {activeServer.is_wsl ? '端口 (WSL 内部免配)' : '端口 (Port)'}
              </label>
              <input
                type="number"
                disabled={activeServer.is_wsl}
                value={activeServer.port}
                onChange={(e) => updateActiveServer({ port: Number(e.target.value) || 22 })}
                className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-1.5 text-xs font-mono text-slate-200 disabled:opacity-40"
                placeholder="22"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">用户名 (Username)</label>
              <input
                value={activeServer.username}
                onChange={(e) => updateActiveServer({ username: e.target.value })}
                className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-1.5 text-xs font-mono text-slate-200"
                placeholder="ubuntu 或 calc"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">
                SSH 密码 (留空则使用密钥)
              </label>
              <input
                type="password"
                value={activeServer.password || ''}
                onChange={(e) => updateActiveServer({ password: e.target.value })}
                className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-1.5 text-xs font-mono text-slate-200"
                placeholder="••••••••"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">
                私钥文件路径 (SSH Key Path)
              </label>
              <input
                value={activeServer.key_path || ''}
                onChange={(e) => updateActiveServer({ key_path: e.target.value })}
                className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-1.5 text-xs font-mono text-slate-200"
                placeholder="~/.ssh/id_rsa"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">
                远程 Multiwfn 路径 (连接时自动探测，可手动切换)
              </label>
              <input
                value={activeServer.remote_multiwfn_path || ''}
                onChange={(e) => updateActiveServer({ remote_multiwfn_path: e.target.value })}
                className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-1.5 text-xs font-mono text-slate-200"
                placeholder="连接时自动检测或手动填写可执行路径"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-slate-800/80">
            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">
                只读探针超时阈值 (s)
              </label>
              <input
                type="number"
                min={5}
                max={120}
                value={probeTimeoutSecs}
                onChange={(e) => setProbeTimeoutSecs(Math.max(5, Number(e.target.value) || 18))}
                className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-1.5 text-xs font-mono text-slate-200"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">
                远程终端指令超时 (s)
              </label>
              <input
                type="number"
                min={10}
                max={1800}
                value={cmdTimeoutSecs}
                onChange={(e) => setCmdTimeoutSecs(Math.max(10, Number(e.target.value) || 60))}
                className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-1.5 text-xs font-mono text-slate-200"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">
                远程 Multiwfn 卸载超时 (s，0=无限制)
              </label>
              <input
                type="number"
                min={0}
                value={remoteMwfnTimeoutSecs}
                onChange={(e) => setRemoteMwfnTimeoutSecs(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
                placeholder="0 = 无限制"
                className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-1.5 text-xs font-mono text-slate-200"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              onClick={saveConfiguration}
              className="px-4 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
            >
              <Save className="w-3.5 h-3.5 text-cyan-400" />
              <span>保存配置到本地</span>
            </button>
          </div>
        </div>
      )}

      {/* Proportions & Layout Controls */}
      <div className="flex items-center justify-between flex-wrap gap-2 px-1">
        <div className="flex items-center gap-1.5 text-xs text-slate-400">
          <Terminal className="w-3.5 h-3.5 text-cyan-400" />
          <span>双栏等高自适应 · 支持拖拽分栏宽度、SFTP 列表高度、面板全屏与上下拖拽控制台</span>
        </div>
        <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
          <span>当前目录:</span>
          <span className="font-mono text-cyan-300">{shortenDir(effectiveRemoteDir)}</span>
        </div>
      </div>

    </>
  );
};
