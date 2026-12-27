import React, { useRef, useState } from 'react';
import { api } from '../../api/client';
import type { CubeRequest } from '../../api/remoteCube';
import type { MoleculeInspection, RemoteFileInfo, RemoteServerProfile } from '../../types/quantum';
import { getErrorMessage } from '../../utils/error';
import { baseName } from '../../utils/remoteHelpers';

export interface BaseRemoteConn {
  host: string;
  port: number;
  username: string;
  password?: string;
  key_path?: string;
  is_wsl?: boolean;
  distro?: string;
}

export function useRemoteSftpAndEditor(params: {
  inspection: MoleculeInspection | null;
  onSelectFile?: (path: string) => void;
  activeServer: RemoteServerProfile;
  baseConn: BaseRemoteConn;
  remoteHome: string;
  connected: boolean | null;
  setConnected: React.Dispatch<React.SetStateAction<boolean | null>>;
}) {
  const { inspection, onSelectFile, activeServer, baseConn, remoteHome, connected, setConnected } = params;

  // Remote File Browser
  const [currentRemoteDir, setCurrentRemoteDir] = useState<string>('~');
  const [filterPattern, setFilterPattern] = useState<string>('*.fchk');
  const [remoteFiles, setRemoteFiles] = useState<RemoteFileInfo[]>([]);
  const [preview, setPreview] = useState<CubeRequest | null>(null);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [fetchingFile, setFetchingFile] = useState<string | null>(null);
  const [fetchNotice, setFetchNotice] = useState<string | null>(null);
  const [uploadingLocal, setUploadingLocal] = useState(false);
  const uploadInputRef = useRef<HTMLInputElement>(null);

  // Remote SFTP Text Editor
  const [editorPath, setEditorPath] = useState<string | null>(null);
  const [editorContent, setEditorContent] = useState<string>('');
  const [editorOriginal, setEditorOriginal] = useState<string>('');
  const [editorLoading, setEditorLoading] = useState(false);
  const [editorSaving, setEditorSaving] = useState(false);
  const [editorError, setEditorError] = useState<string | null>(null);

  // Layout Flexibility & Fullscreen state
  const [sftpListHeight, setSftpListHeight] = useState<number | null>(null);
  const [sftpMaximized, setSftpMaximized] = useState<boolean>(false);
  const [isDraggingSftp, setIsDraggingSftp] = useState<boolean>(false);
  const sftpStartYRef = useRef(0);
  const sftpStartHRef = useRef(0);
  const sftpListRef = useRef<HTMLDivElement>(null);

  const effectiveRemoteDir =
    currentRemoteDir && currentRemoteDir !== '~'
      ? currentRemoteDir
      : remoteHome || currentRemoteDir || '~';

  const startDragSftp = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsDraggingSftp(true);
    sftpStartYRef.current = e.clientY;
    sftpStartHRef.current =
      sftpListRef.current?.getBoundingClientRect().height || sftpListHeight || 360;

    const onMouseMove = (ev: MouseEvent) => {
      const delta = ev.clientY - sftpStartYRef.current;
      const nextH = Math.max(140, Math.min(1200, Math.round(sftpStartHRef.current + delta)));
      setSftpListHeight(nextH);
    };

    const onMouseUp = () => {
      setIsDraggingSftp(false);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const refreshRemoteFiles = async (dirToRead = currentRemoteDir, patternOverride?: string) => {
    const dir =
      dirToRead && dirToRead !== '~' ? dirToRead : remoteHome || dirToRead || '~';
    setLoadingFiles(true);
    try {
      const res = await api.listRemoteFiles({
        ...baseConn,
        remote_dir: dir,
        pattern: patternOverride ?? filterPattern,
      });

      if (res.ok) {
        setRemoteFiles(res.files || []);
        setCurrentRemoteDir(res.current_dir || dir);
        if (connected === null) setConnected(true);
      }
    } catch (e: unknown) {
      console.warn('获取远程文件列表失败:', e);
    } finally {
      setLoadingFiles(false);
    }
  };

  const handleFetchAndLoad = async (remotePath: string, autoLoad = true) => {
    setFetchingFile(remotePath);
    setFetchNotice(`正在从服务器拉取 ${remotePath}...`);
    try {
      const res = await api.fetchRemoteFile({
        ...baseConn,
        remote_path: remotePath,
      });

      if (res.ok) {
        if (autoLoad && onSelectFile && res.local_path) {
          setFetchNotice(`${res.message} · 正在载入 WaveCraft 视口...`);
          onSelectFile(res.local_path);
        } else {
          setFetchNotice(`${res.message} · 本地路径: ${res.local_path}`);
        }
      } else {
        setFetchNotice(`拉取失败: ${res.error}`);
      }
    } catch (e: unknown) {
      setFetchNotice(`拉取失败: ${getErrorMessage(e)}`);
    } finally {
      setFetchingFile(null);
    }
  };

  const uploadLocalToRemote = async (
    localPath: string,
    remoteName: string | undefined,
    fallbackLabel: string,
  ) => {
    if (!activeServer.host && !activeServer.is_wsl) {
      setFetchNotice('请先添加/选择服务器并填写连接配置');
      return null;
    }
    const label = remoteName || baseName(localPath);
    setUploadingLocal(true);
    setFetchNotice(`正在上传 ${label} 到 ${effectiveRemoteDir}...`);
    try {
      const res = await api.uploadRemoteFile({
        ...baseConn,
        local_path: localPath,
        remote_dir: effectiveRemoteDir || '~',
        remote_name: remoteName,
      });
      setFetchNotice(res.message || fallbackLabel);
      refreshRemoteFiles(effectiveRemoteDir);
      return res;
    } catch (e: unknown) {
      setFetchNotice(`上传失败: ${getErrorMessage(e)}`);
      return null;
    } finally {
      setUploadingLocal(false);
    }
  };

  const handleUploadCurrentFile = async () => {
    if (!inspection?.file_path) {
      setFetchNotice('当前没有载入本地分子/波函数文件');
      return;
    }
    await uploadLocalToRemote(inspection.file_path, inspection.file_name, '上传完成');
  };

  const handleUploadLocalPicker = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (!file) return;
    try {
      setFetchNotice(`正在缓存本地文件 ${file.name}...`);
      const up = await api.uploadFile(file);
      await uploadLocalToRemote(up.file_path, file.name, '上传完成');
    } catch (e: unknown) {
      setFetchNotice(`上传失败: ${getErrorMessage(e)}`);
    }
  };

  const editorDirty = editorPath !== null && editorContent !== editorOriginal;

  const openRemoteEditor = async (remotePath: string) => {
    setEditorPath(remotePath);
    setEditorContent('');
    setEditorOriginal('');
    setEditorError(null);
    setEditorLoading(true);
    try {
      const res = await api.readRemoteFile({ ...baseConn, remote_path: remotePath });
      setEditorContent(res.content || '');
      setEditorOriginal(res.content || '');
    } catch (e: unknown) {
      setEditorError(getErrorMessage(e) || '读取远程文件失败');
    } finally {
      setEditorLoading(false);
    }
  };

  const closeRemoteEditor = () => {
    if (editorDirty && !window.confirm('编辑器有未保存的修改，确定关闭？')) return;
    setEditorPath(null);
    setEditorContent('');
    setEditorOriginal('');
    setEditorError(null);
  };

  const saveRemoteEditor = async () => {
    if (!editorPath) return;
    setEditorSaving(true);
    setEditorError(null);
    try {
      const res = await api.writeRemoteFile({
        ...baseConn,
        remote_path: editorPath,
        content: editorContent,
      });
      setEditorOriginal(editorContent);
      setFetchNotice(`✅ ${res.message || `已保存 ${editorPath}`}`);
      refreshRemoteFiles(effectiveRemoteDir);
    } catch (e: unknown) {
      setEditorError(`保存失败: ${getErrorMessage(e)}`);
    } finally {
      setEditorSaving(false);
    }
  };

  const navUpDir = () => {
    const dir = effectiveRemoteDir;
    const parts = dir.replace(/\\/g, '/').split('/').filter(Boolean);
    if (parts.length <= 1) {
      refreshRemoteFiles('/');
    } else {
      parts.pop();
      refreshRemoteFiles('/' + parts.join('/'));
    }
  };

  return {
    currentRemoteDir,
    setCurrentRemoteDir,
    filterPattern,
    setFilterPattern,
    remoteFiles,
    setRemoteFiles,
    preview,
    setPreview,
    loadingFiles,
    setLoadingFiles,
    fetchingFile,
    setFetchingFile,
    fetchNotice,
    setFetchNotice,
    uploadingLocal,
    setUploadingLocal,
    uploadInputRef,
    editorPath,
    setEditorPath,
    editorContent,
    setEditorContent,
    editorOriginal,
    setEditorOriginal,
    editorLoading,
    setEditorLoading,
    editorSaving,
    setEditorSaving,
    editorError,
    setEditorError,
    sftpListHeight,
    setSftpListHeight,
    sftpMaximized,
    setSftpMaximized,
    isDraggingSftp,
    setIsDraggingSftp,
    sftpListRef,
    effectiveRemoteDir,
    startDragSftp,
    refreshRemoteFiles,
    handleFetchAndLoad,
    uploadLocalToRemote,
    handleUploadCurrentFile,
    handleUploadLocalPicker,
    editorDirty,
    openRemoteEditor,
    closeRemoteEditor,
    saveRemoteEditor,
    navUpDir,
  };
}
