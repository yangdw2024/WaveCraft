import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../api/client';
import type { MoleculeInspection, RemoteServerProfile } from '../../types/quantum';
import { getErrorMessage } from '../../utils/error';
import {
  EMPTY_SERVER,
  HISTORY_KEY,
  LOADABLE_EXTS,
  extLower,
  isJobInputCompatible,
  joinRemotePath,
  normalizeScheduler,
  resolveDirTarget,
  shDirArg,
  type JobSoftware,
  type QuickCmd,
  type SchedulerKind,
} from '../../utils/remoteHelpers';
import {
  buildGaussianGjfInput,
  buildSchedulerQuickCommands,
  discoverRemoteAndHpcProfiles,
  type HpcClusterProfileItem,
} from './linuxHpcHelpers';
import { useRemoteSftpAndEditor } from './useRemoteSftpAndEditor';

export interface LinuxServerWorkspaceProps {
  inspection: MoleculeInspection | null;
  onSelectFile?: (path: string) => void;
}

export function useLinuxServerController({
  inspection,
  onSelectFile,
}: LinuxServerWorkspaceProps) {
  const [servers, setServers] = useState<RemoteServerProfile[]>([]);
  const [selectedServerId, setSelectedServerId] = useState<string>('');
  const [showConfig, setShowConfig] = useState(false);

  const activeServer =
    servers.find((s) => s.id === selectedServerId) || servers[0] || EMPTY_SERVER;

  const [testing, setTesting] = useState(false);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [remoteUname, setRemoteUname] = useState<string>('');
  const [remoteCpu, setRemoteCpu] = useState<string>('');
  const [remoteHome, setRemoteHome] = useState<string>('');
  const [remoteMultiwfnFound, setRemoteMultiwfnFound] = useState<string | null>(null);
  const [detectedScheduler, setDetectedScheduler] = useState<SchedulerKind>('unknown');

  const baseConn = {
    host: activeServer.host,
    port: activeServer.port,
    username: activeServer.username,
    password: activeServer.password || undefined,
    key_path: activeServer.key_path || undefined,
    is_wsl: activeServer.is_wsl,
    distro: activeServer.distro,
  };

  const sftp = useRemoteSftpAndEditor({
    inspection,
    onSelectFile,
    activeServer,
    baseConn,
    remoteHome,
    connected,
    setConnected,
  });
  const {
    currentRemoteDir,
    setCurrentRemoteDir,
    effectiveRemoteDir,
    refreshRemoteFiles,
    handleFetchAndLoad,
    uploadLocalToRemote,
    setFetchNotice,
  } = sftp;

  const [shellCmd, setShellCmd] = useState<string>('');
  const [runningCmd, setRunningCmd] = useState(false);
  const [cmdStdout, setCmdStdout] = useState<string>('');
  const [cmdExitCode, setCmdExitCode] = useState<number | null>(null);
  const [cmdHistory, setCmdHistory] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        return parsed.filter((x): x is string => typeof x === 'string').slice(-100);
      }
    } catch {
      // ignore
    }
    return [];
  });
  const [historyCursor, setHistoryCursor] = useState<number | null>(null);
  const historyDraftRef = useRef<string>('');
  const prevDirRef = useRef<string>('');

  const [remoteTargetFile, setRemoteTargetFile] = useState<string>('');
  const [remoteCommands, setRemoteCommands] = useState<string>('0\n1\nq');
  const [runningMultiwfn, setRunningMultiwfn] = useState(false);
  const [multiwfnStdout, setMultiwfnStdout] = useState<string>('');
  const [multiwfnExitCode, setMultiwfnExitCode] = useState<number | null>(null);
  const [multiwfnCreatedFiles, setMultiwfnCreatedFiles] = useState<
    Array<{ name: string; path: string; size: number }>
  >([]);
  const [probeTimeoutSecs, setProbeTimeoutSecs] = useState<number>(18);
  const [cmdTimeoutSecs, setCmdTimeoutSecs] = useState<number>(60);
  const [remoteMwfnTimeoutSecs, setRemoteMwfnTimeoutSecs] = useState<number>(0);

  const [hpcProfiles, setHpcProfiles] = useState<HpcClusterProfileItem[]>([]);
  const [selectedHpcId, setSelectedHpcId] = useState<string>('');
  const [probingHpc, setProbingHpc] = useState(false);
  const [hpcProbeOut, setHpcProbeOut] = useState<string>('');
  const [detectedMultiwfnPaths, setDetectedMultiwfnPaths] = useState<string[]>([]);
  const [copiedScript, setCopiedScript] = useState(false);
  const [jobSoftware, setJobSoftware] = useState<JobSoftware>('gaussian');
  const [jobSchedulerOverride, setJobSchedulerOverride] = useState<
    'auto' | 'slurm' | 'sge' | 'pbs'
  >('auto');
  const [jobPartition, setJobPartition] = useState<string>('');
  const [jobExcludeNodes, setJobExcludeNodes] = useState<string>('');
  const [jobScratchRoot, setJobScratchRoot] = useState<string>('/tmp');
  const [jobCpus, setJobCpus] = useState<number>(8);
  const [jobMemGb, setJobMemGb] = useState<number>(16);
  const [jobMaxCpusSafe, setJobMaxCpusSafe] = useState<string>('');
  const [jobMaxMemSafe, setJobMaxMemSafe] = useState<string>('');
  const [jobG16MemRatio, setJobG16MemRatio] = useState<number>(0.82);
  const [jobKmpStacksize, setJobKmpStacksize] = useState<string>('200000000');
  const [jobScriptPreview, setJobScriptPreview] = useState<string>('');
  const [jobWarnings, setJobWarnings] = useState<string[]>([]);
  const [jobInputFile, setJobInputFile] = useState<string>('job.gjf');
  const [gjfRoute, setGjfRoute] = useState<string>('#p B3LYP/6-31G(d) opt freq');
  const [gjfCharge, setGjfCharge] = useState<string>('0');
  const [gjfMultiplicity, setGjfMultiplicity] = useState<string>('1');
  const [generatedGjf, setGeneratedGjf] = useState<string>('');
  const [uploadingJobInput, setUploadingJobInput] = useState(false);
  const [inputUploadNotice, setInputUploadNotice] = useState<string>('');

  const activeHpcProfile = hpcProfiles.find((p) => p.id === selectedHpcId) || null;

  const shortenDir = (dir: string): string => {
    if (remoteHome && (dir === remoteHome || dir.startsWith(remoteHome + '/'))) {
      return '~' + dir.slice(remoteHome.length);
    }
    return dir || '~';
  };

  const promptPrefix = (): string => {
    const user =
      activeServer.username || (activeServer.is_wsl ? activeServer.distro || 'wsl' : 'user');
    const host = activeServer.is_wsl
      ? activeServer.distro || 'wsl'
      : activeServer.host || 'remote';
    return `${user}@${host}:${shortenDir(effectiveRemoteDir)}$ `;
  };

  const jobInputCompatible = isJobInputCompatible(jobSoftware, jobInputFile);

  const kernelOptions = useMemo(() => {
    const set = new Set<string>();
    for (const p of detectedMultiwfnPaths) if (p) set.add(p);
    if (activeServer.remote_multiwfn_path) set.add(activeServer.remote_multiwfn_path);
    return Array.from(set);
  }, [detectedMultiwfnPaths, activeServer.remote_multiwfn_path]);

  const effectiveKernel =
    activeServer.remote_multiwfn_path || detectedMultiwfnPaths[0] || 'Multiwfn_noGUI';

  const quickCommands: QuickCmd[] = useMemo(
    () => buildSchedulerQuickCommands(detectedScheduler),
    [detectedScheduler],
  );

  useEffect(() => {
    if (inspection) {
      setJobInputFile(inspection.file_name);
      const s = inspection.summary || {};
      setGjfCharge(String(s.net_charge ?? 0));
      setGjfMultiplicity(String(s.multiplicity ?? 1));
    } else {
      setJobInputFile(
        jobSoftware === 'multiwfn'
          ? 'job.fchk'
          : jobSoftware === 'orca'
            ? 'job.inp'
            : jobSoftware === 'gromacs'
              ? 'job.tpr'
              : 'job.gjf',
      );
    }
    setGeneratedGjf('');
    setJobWarnings([]);
    setInputUploadNotice('');
  }, [inspection?.file_path, jobSoftware]);

  useEffect(() => {
    if (!activeHpcProfile) return;
    if (activeHpcProfile.default_partition) setJobPartition(activeHpcProfile.default_partition);
    if (activeHpcProfile.exclude_nodes) setJobExcludeNodes(activeHpcProfile.exclude_nodes);
    if (activeHpcProfile.scratch_root) setJobScratchRoot(activeHpcProfile.scratch_root);
    setJobMaxCpusSafe(activeHpcProfile.max_cpus_safe ? String(activeHpcProfile.max_cpus_safe) : '');
    setJobMaxMemSafe(
      activeHpcProfile.max_mem_gb_safe ? String(activeHpcProfile.max_mem_gb_safe) : '',
    );
  }, [selectedHpcId]);

  useEffect(() => {
    discoverRemoteAndHpcProfiles().then(({ mergedServers, profiles, defaultHpcId }) => {
      if (profiles.length > 0) {
        setHpcProfiles(profiles);
        if (defaultHpcId) setSelectedHpcId(defaultHpcId);
      }
      setServers(mergedServers);
      if (mergedServers.length > 0) {
        setSelectedServerId(mergedServers[0].id);
        setCurrentRemoteDir(mergedServers[0].remote_work_dir || '~');
        if (mergedServers[0].remote_multiwfn_path) {
          setDetectedMultiwfnPaths([mergedServers[0].remote_multiwfn_path]);
          setRemoteMultiwfnFound(mergedServers[0].remote_multiwfn_path);
        }
      }
    });
  }, []);

  const saveCmdHistory = (entry: string) => {
    if (!entry) return;
    setCmdHistory((prev) => {
      if (prev[prev.length - 1] === entry) return prev;
      const next = [...prev, entry].slice(-100);
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleAddCustomSshNode = () => {
    const id = `custom-${Date.now().toString(36)}`;
    const node: RemoteServerProfile = {
      id,
      name: '新建 SSH 计算节点',
      host: '',
      port: 22,
      username: '',
      password: '',
      key_path: '',
      remote_work_dir: '~',
      remote_multiwfn_path: '',
      is_wsl: false,
    };
    setServers((prev) => [node, ...prev]);
    setSelectedServerId(id);
    setShowConfig(true);
    setConnected(null);
  };

  const updateActiveServer = (partial: Partial<RemoteServerProfile>) => {
    setServers((prev) => {
      const exists = prev.some((s) => s.id === selectedServerId);
      if (!exists) {
        return [{ ...EMPTY_SERVER, id: selectedServerId || 'custom-1', ...partial }];
      }
      return prev.map((s) => (s.id === selectedServerId ? { ...s, ...partial } : s));
    });
  };

  const saveConfiguration = async () => {
    try {
      await api.saveRemoteConfig({ servers });
      setStatusMsg('远程配置保存成功！');
      setTimeout(() => setStatusMsg(''), 3000);
    } catch (e: unknown) {
      alert(`保存失败: ${getErrorMessage(e)}`);
    }
  };

  const testConnection = async () => {
    setTesting(true);
    setConnected(null);
    setStatusMsg(
      activeServer.is_wsl ? '正在连接本地 WSL2 实例...' : '正在通过 SSH 探测远程 Linux 节点...',
    );
    try {
      const res = await api.testRemoteServer(baseConn);
      if (res.ok) {
        setConnected(true);
        setStatusMsg(res.message);
        setRemoteUname(res.uname || 'Linux');
        setRemoteCpu(res.cpu_model || (res.cpu_cores ? `${res.cpu_cores} 核心` : 'Linux 节点'));
        const detected =
          Array.isArray(res.detected_multiwfn_paths) && res.detected_multiwfn_paths.length > 0
            ? res.detected_multiwfn_paths
            : res.remote_multiwfn_path
              ? [res.remote_multiwfn_path]
              : [];
        setDetectedMultiwfnPaths(detected);
        setRemoteMultiwfnFound(detected[0] || null);
        setDetectedScheduler(normalizeScheduler(res.scheduler));
        if (res.remote_home) setRemoteHome(res.remote_home);
        if (detected.length > 0) {
          updateActiveServer({ remote_multiwfn_path: detected[0] });
        }
        const dirToList =
          (!currentRemoteDir || currentRemoteDir === '~' || currentRemoteDir === '/home') &&
          res.remote_home
            ? res.remote_home
            : currentRemoteDir;
        if (dirToList !== currentRemoteDir) setCurrentRemoteDir(dirToList);
        const matchedProfile = hpcProfiles.find((p) => p.ssh_host === activeServer.host);
        if (matchedProfile) setSelectedHpcId(matchedProfile.id);
        refreshRemoteFiles(dirToList);
      } else {
        setConnected(false);
        setStatusMsg(res.error || '连接被拒绝');
      }
    } catch (e: unknown) {
      setConnected(false);
      setStatusMsg(`连接异常: ${getErrorMessage(e)}`);
    } finally {
      setTesting(false);
    }
  };

  const handleHpcReadonlyProbe = async () => {
    if (activeHpcProfile && activeHpcProfile.transport === 'web-cdp') {
      setHpcProbeOut(
        `[提示] 「${activeHpcProfile.name}」为纯 Web 门户超算（通道 web-cdp，无直连 22 端口 SSH）。\n请在上方下拉框切换为 SSH 直连集群（例如 ~/.ssh/config 发现的节点）执行探空，或直接使用右侧安全作业脚本生成器生成脚本复制到 Web 门户提交。`,
      );
      return;
    }
    setProbingHpc(true);
    setHpcProbeOut('');
    try {
      const payload =
        activeHpcProfile && activeHpcProfile.transport === 'ssh' && activeHpcProfile.ssh_host
          ? {
              ssh_host: activeHpcProfile.ssh_host,
              scheduler: activeHpcProfile.scheduler,
              timeout: probeTimeoutSecs,
            }
          : { ...baseConn, scheduler: 'auto', timeout: probeTimeoutSecs };
      const res = await api.probeHpcCluster(payload);
      const probedSched = normalizeScheduler(res.scheduler);
      if (probedSched === 'slurm' || probedSched === 'sge' || probedSched === 'pbs') {
        setJobSchedulerOverride(probedSched);
        setDetectedScheduler(probedSched);
      }
      if (res.nodes && res.nodes.length > 0 && !jobPartition) {
        const firstPart = res.nodes[0].partition;
        if (firstPart) setJobPartition(firstPart);
      }
      const probeMwfn = (res.detected_multiwfn_paths || []).filter(Boolean);
      if (probeMwfn.length > 0) {
        setDetectedMultiwfnPaths((prev) => Array.from(new Set([...prev, ...probeMwfn])));
        if (!activeServer.remote_multiwfn_path) {
          updateActiveServer({ remote_multiwfn_path: probeMwfn[0] });
        }
        setRemoteMultiwfnFound((prev) => prev || probeMwfn[0]);
      }
      const swLines = Object.entries(res.software || {})
        .map(([k, v]) => `  - ${k}: ${v}`)
        .join('\n');
      setHpcProbeOut(
        `[只读探针] 通道: ${res.transport} | 调度器: ${res.scheduler}\n主机: ${res.host_info}\n\n--- 节点与资源 ---\n${res.nodes_raw || '(无输出)'}\n\n--- 个人队列 ---\n${res.queue_raw || '(当前无排队/运行作业)'}\n\n--- 已探测计算软件 ---\n${swLines || '(未在 PATH 检测到常用计算软件)'}`,
      );
    } catch (e: unknown) {
      setHpcProbeOut(`❌ 只读探针失败: ${getErrorMessage(e) || '请检查 SSH 免密配置或 WSL 状态'}`);
    } finally {
      setProbingHpc(false);
    }
  };

  const handleQuickUploadAndTarget = async () => {
    if (!inspection?.file_path) {
      setFetchNotice('当前没有载入本地波函数文件');
      return;
    }
    const res = await uploadLocalToRemote(inspection.file_path, inspection.file_name, '上传完成');
    if (res?.remote_path) setRemoteTargetFile(res.remote_path);
  };

  const runShellCommand = async (cmdToRun = shellCmd) => {
    const raw = cmdToRun.trim();
    if (!raw) return;
    saveCmdHistory(raw);
    setHistoryCursor(null);
    const prompt = promptPrefix();
    const cwd = effectiveRemoteDir;
    const home = remoteHome || '~';
    const append = (block: string) => setCmdStdout((prev) => (prev ? `${prev}\n${block}` : block));

    if (raw === 'clear' || raw === 'cls' || raw === 'clear;') {
      setCmdStdout('');
      setCmdExitCode(null);
      setShellCmd('');
      return;
    }
    if (raw === 'pwd') {
      append(`${prompt}${raw}\n${cwd}`);
      setCmdExitCode(0);
      setShellCmd('');
      return;
    }
    if (raw === 'history') {
      const list = cmdHistory.map((c, i) => `${String(i + 1).padStart(4)}  ${c}`).join('\n');
      append(`${prompt}${raw}\n${list || '(暂无历史命令)'}`);
      setCmdExitCode(0);
      setShellCmd('');
      return;
    }

    const cdMatch = raw.match(/^cd(?:\s+(.+))?$/);
    if (cdMatch) {
      let arg = (cdMatch[1] || '~').trim();
      if (arg === '-') arg = prevDirRef.current || home;
      const target = resolveDirTarget(arg, cwd, home);
      setRunningCmd(true);
      try {
        const res = await api.execRemoteCmd({
          ...baseConn,
          command: `cd -- ${shDirArg(target)} && pwd -P`,
          work_dir: cwd,
          exec_timeout: Math.min(cmdTimeoutSecs, 20),
        });
        if (res.exit_code === 0 && (res.stdout || '').trim()) {
          const lines = (res.stdout || '').trim().split(/\r?\n/);
          const newDir = lines[lines.length - 1].trim();
          prevDirRef.current = cwd;
          setCurrentRemoteDir(newDir);
          refreshRemoteFiles(newDir);
          append(`${prompt}${raw}`);
          setCmdExitCode(0);
          setShellCmd('');
        } else {
          const msg = ((res.stderr || res.stdout) || '').trim() || `无法进入目录: ${target}`;
          append(`${prompt}${raw}\n${msg}\n[exit code ${res.exit_code}]`);
          setCmdExitCode(res.exit_code);
          setShellCmd('');
        }
      } catch (e: unknown) {
        append(`${prompt}${raw}\n执行错误: ${getErrorMessage(e)}\n[exit code -1]`);
        setCmdExitCode(-1);
      } finally {
        setRunningCmd(false);
      }
      return;
    }

    setRunningCmd(true);
    try {
      const res = await api.execRemoteCmd({
        ...baseConn,
        command: raw,
        work_dir: cwd,
        exec_timeout: cmdTimeoutSecs,
      });
      const out = (res.stdout || '').trimEnd();
      const err = (res.stderr || '').trimEnd();
      const body =
        [out, err ? (out ? `\n[stderr]\n${err}` : err) : ''].filter(Boolean).join('') ||
        '命令执行完成（无输出）';
      const exitTag = res.exit_code === 0 ? '' : `\n[exit code ${res.exit_code}]`;
      append(`${prompt}${raw}\n${body}${exitTag}`);
      setCmdExitCode(res.exit_code);
      setShellCmd('');
    } catch (e: unknown) {
      append(`${prompt}${raw}\n执行错误: ${getErrorMessage(e)}\n[exit code -1]`);
      setCmdExitCode(-1);
    } finally {
      setRunningCmd(false);
    }
  };

  const runRemoteMultiwfn = async () => {
    if (!remoteTargetFile.trim()) {
      alert('请先在左侧选择或输入远程波函数文件路径');
      return;
    }
    setRunningMultiwfn(true);
    setMultiwfnCreatedFiles([]);
    setMultiwfnExitCode(null);
    try {
      const cmds = remoteCommands.split(/\r?\n/).map((s) => s.trimEnd());
      const res = await api.execRemoteMultiwfn({
        ...baseConn,
        remote_file: remoteTargetFile.trim(),
        commands: cmds,
        multiwfn_bin: effectiveKernel,
        work_dir: effectiveRemoteDir,
        exec_timeout: remoteMwfnTimeoutSecs,
      });
      setMultiwfnExitCode(typeof res.exit_code === 'number' ? res.exit_code : null);
      setMultiwfnStdout(res.stdout || res.stderr || 'Multiwfn 执行完成');
      const created = res.created_files || [];
      if (created.length > 0) {
        setMultiwfnCreatedFiles(created);
        refreshRemoteFiles(effectiveRemoteDir);
        const firstLoadable = created.find((f) => LOADABLE_EXTS.has(extLower(f.name)));
        if (firstLoadable) {
          handleFetchAndLoad(firstLoadable.path, true);
        } else {
          setFetchNotice(`远程 Multiwfn 新生成 ${created.length} 个文件，可在右侧结果列表一键拉取`);
        }
      }
    } catch (e: unknown) {
      setMultiwfnStdout(`远程 Multiwfn 执行异常: ${getErrorMessage(e)}`);
    } finally {
      setRunningMultiwfn(false);
    }
  };

  const handleGenerateGjf = () => {
    if (!inspection || !inspection.atoms || inspection.atoms.length === 0) {
      alert('当前未载入分子坐标，无法生成 .gjf 输入文件。请先在「波函数中心」载入 .fchk / .log 等文件。');
      return;
    }
    const built = buildGaussianGjfInput({
      inspection,
      jobInputFile,
      gjfCharge,
      gjfMultiplicity,
      gjfRoute,
      jobCpus,
      jobMemGb,
    });
    setGeneratedGjf(built.gjf);
    setJobInputFile(built.filename);
    setInputUploadNotice(built.notice);
    setJobWarnings([]);
  };

  const handleUploadJobInput = async () => {
    setInputUploadNotice('');
    setUploadingJobInput(true);
    try {
      if (jobSoftware === 'gaussian' && generatedGjf) {
        const remotePath = joinRemotePath(
          effectiveRemoteDir || '~',
          jobInputFile.trim() || 'job.gjf',
        );
        const res = await api.writeRemoteFile({
          ...baseConn,
          remote_path: remotePath,
          content: generatedGjf,
        });
        setInputUploadNotice(
          `✅ 已上传生成的 Gaussian 输入文件到 ${res.remote_path} (${res.bytes_written} bytes)`,
        );
        refreshRemoteFiles(effectiveRemoteDir);
      } else if (inspection?.file_path) {
        const res = await api.uploadRemoteFile({
          ...baseConn,
          local_path: inspection.file_path,
          remote_dir: effectiveRemoteDir || '~',
          remote_name: jobInputFile.trim() || inspection.file_name,
        });
        setInputUploadNotice(`✅ ${res.message || '输入文件已上传到远程'}`);
        refreshRemoteFiles(effectiveRemoteDir);
      } else {
        setInputUploadNotice(
          '当前没有载入本地文件，请先在「波函数中心」载入或手动在 SFTP 编辑器中创建输入文件',
        );
      }
    } catch (e: unknown) {
      setInputUploadNotice(`上传失败: ${getErrorMessage(e)}`);
    } finally {
      setUploadingJobInput(false);
    }
  };

  const handleGenerateHpcScript = async () => {
    try {
      const effSched: 'slurm' | 'sge' | 'pbs' =
        jobSchedulerOverride !== 'auto'
          ? jobSchedulerOverride
          : detectedScheduler === 'slurm' ||
              detectedScheduler === 'sge' ||
              detectedScheduler === 'pbs'
            ? detectedScheduler
            : activeHpcProfile?.scheduler === 'sge' ||
                activeHpcProfile?.scheduler === 'pbs' ||
                activeHpcProfile?.scheduler === 'slurm'
              ? (activeHpcProfile.scheduler as 'slurm' | 'sge' | 'pbs')
              : 'slurm';
      const maxCpusNum = parseInt(jobMaxCpusSafe, 10);
      const maxMemNum = parseInt(jobMaxMemSafe, 10);
      const inputFile = jobInputFile.trim() || 'job.gjf';
      const res = await api.generateHpcJobScript({
        software: jobSoftware,
        scheduler: effSched,
        job_name: inputFile.replace(/\.[^.]+$/, '') || 'wavecraft_job',
        input_file: inputFile,
        cpus: jobCpus,
        mem_gb: jobMemGb,
        partition: jobPartition.trim(),
        exclude_nodes: jobExcludeNodes.trim(),
        allowed_workdir: activeHpcProfile?.allowed_workdir || '',
        max_cpus_safe: Number.isFinite(maxCpusNum) && maxCpusNum > 0 ? maxCpusNum : null,
        max_mem_gb_safe: Number.isFinite(maxMemNum) && maxMemNum > 0 ? maxMemNum : null,
        scratch_mode: activeHpcProfile?.scratch_mode || 'tmp',
        scratch_root: jobScratchRoot.trim() || '/tmp',
        g16_mem_ratio: jobG16MemRatio,
        kmp_stacksize: jobKmpStacksize.trim() || '200000000',
        remote_multiwfn_path: effectiveKernel || 'Multiwfn_noGUI',
      });
      setJobScriptPreview(res.script);
      setJobWarnings(res.warnings || []);
    } catch (e: unknown) {
      setJobScriptPreview(`# 生成失败: ${getErrorMessage(e)}`);
      setJobWarnings([`脚本生成失败: ${getErrorMessage(e)}`]);
    }
  };

  return {
    inspection,
    onSelectFile,
    servers,
    setServers,
    selectedServerId,
    setSelectedServerId,
    showConfig,
    setShowConfig,
    activeServer,
    testing,
    setTesting,
    connected,
    setConnected,
    statusMsg,
    setStatusMsg,
    remoteUname,
    setRemoteUname,
    remoteCpu,
    setRemoteCpu,
    remoteHome,
    setRemoteHome,
    remoteMultiwfnFound,
    setRemoteMultiwfnFound,
    detectedScheduler,
    setDetectedScheduler,
    ...sftp,
    shellCmd,
    setShellCmd,
    runningCmd,
    setRunningCmd,
    cmdStdout,
    setCmdStdout,
    cmdExitCode,
    setCmdExitCode,
    cmdHistory,
    setCmdHistory,
    historyCursor,
    setHistoryCursor,
    historyDraftRef,
    remoteTargetFile,
    setRemoteTargetFile,
    remoteCommands,
    setRemoteCommands,
    runningMultiwfn,
    setRunningMultiwfn,
    multiwfnStdout,
    setMultiwfnStdout,
    multiwfnExitCode,
    setMultiwfnExitCode,
    multiwfnCreatedFiles,
    setMultiwfnCreatedFiles,
    probeTimeoutSecs,
    setProbeTimeoutSecs,
    cmdTimeoutSecs,
    setCmdTimeoutSecs,
    remoteMwfnTimeoutSecs,
    setRemoteMwfnTimeoutSecs,
    hpcProfiles,
    setHpcProfiles,
    selectedHpcId,
    setSelectedHpcId,
    probingHpc,
    setProbingHpc,
    hpcProbeOut,
    setHpcProbeOut,
    detectedMultiwfnPaths,
    setDetectedMultiwfnPaths,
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
    setJobScriptPreview,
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
    baseConn,
    shortenDir,
    promptPrefix,
    jobInputCompatible,
    kernelOptions,
    effectiveKernel,
    quickCommands,
    handleAddCustomSshNode,
    updateActiveServer,
    saveConfiguration,
    testConnection,
    handleHpcReadonlyProbe,
    handleQuickUploadAndTarget,
    runShellCommand,
    runRemoteMultiwfn,
    handleGenerateGjf,
    handleUploadJobInput,
    handleGenerateHpcScript,
  };
}

export type LinuxServerController = ReturnType<typeof useLinuxServerController>;
