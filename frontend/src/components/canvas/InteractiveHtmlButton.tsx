import { useState, type RefObject } from 'react';
import * as THREE from 'three';
import { Box, ExternalLink, FileCode, Layers } from 'lucide-react';
import { api } from '../../api/client';
import type { Atom3D, DualIsosurfaceResult } from '../../types/quantum';
import { triggerBlobDownload } from '../../utils/figureExport';
import type { InteractiveScene } from '../../utils/interactiveHtmlExport';
import { buildMolNovaSceneContract, sanitizeContractStem } from '../../utils/opvContracts';
import type { AtomInstance, BondInstance } from './moleculeInstances';
import type { CustomColorScaleConfig } from './canvasHelpers';

interface Props {
  title: string;
  atoms: Atom3D[];
  atomInstances: RefObject<AtomInstance[]>;
  bondInstances: RefObject<BondInstance[]>;
  camera: THREE.PerspectiveCamera;
  target: THREE.Vector3;
  center: THREE.Vector3;
  background: string;
  iso?: DualIsosurfaceResult | null;
  positive: string;
  negative: string;
  opacity: number;
  visible: boolean;
  wireframe: boolean;
  palette?: CustomColorScaleConfig;
  onDone: () => void;
}

function captureScene(props: Props): InteractiveScene {
  const { title, atoms, atomInstances, bondInstances, camera, target, center, iso, palette } = props;
  const up = new THREE.Vector3(0, 1, 0);
  const dir = new THREE.Vector3();
  const perp = new THREE.Vector3();
  const ref = new THREE.Vector3();
  const mid = new THREE.Vector3();
  const quat = new THREE.Quaternion();

  const capturedAtoms = atomInstances.current.map((item) => {
    const mat = item.mesh?.material as THREE.MeshStandardMaterial | undefined;
    return {
      position: item.position.clone().add(center).toArray() as [number, number, number],
      radius: item.radius,
      color: mat ? mat.color.getHex() : item.color,
      opacity: mat ? mat.opacity : 1,
      symbol: atoms[item.index - 1]?.symbol ?? atoms[item.dispIndex]?.symbol ?? 'X',
    };
  });

  const capturedBonds = bondInstances.current.map((bond) => {
    const a = atomInstances.current[bond.idx1]?.position ?? new THREE.Vector3();
    const b = atomInstances.current[bond.idx2]?.position ?? new THREE.Vector3();
    dir.subVectors(b, a);
    const len = dir.length();
    if (len > 1e-6) dir.divideScalar(len);
    quat.setFromUnitVectors(up, len > 1e-6 ? dir : up);
    mid.lerpVectors(a, b, 0.5 + bond.dashFrac);
    if (bond.offset && len > 1e-6) {
      if (Math.abs(dir.z) < 0.9) ref.set(0, 0, 1);
      else ref.set(1, 0, 0);
      mid.addScaledVector(perp.crossVectors(dir, ref).normalize(), bond.offset);
    }
    mid.add(center);
    const mat = bond.mesh?.material as THREE.MeshStandardMaterial | undefined;
    return {
      position: mid.toArray() as [number, number, number],
      radius: bond.radius,
      length: len * bond.lenScale,
      rotation: quat.toArray() as [number, number, number, number],
      color: mat ? mat.color.getHex() : bond.color,
      opacity: mat ? mat.opacity : 1,
    };
  });

  const esp = iso?.color_scale === 'bwr';
  const stops = esp ? ['#1a1aff', '#ffffff', '#ff1a1a']
    : palette ? [palette.low, palette.mid, palette.high] : ['#0000ff', '#00ff00', '#ff0000'];
  return {
    title,
    background: new THREE.Color(props.background).getHex(),
    atoms: capturedAtoms,
    bonds: capturedBonds,
    camera: {
      target: target.clone().add(center).toArray() as [number, number, number],
      rotation: camera.quaternion.clone().invert().toArray() as [number, number, number, number],
      distance: camera.position.distanceTo(target),
      fov: camera.getEffectiveFOV(),
    },
    surface: iso ? {
      layers: [
        { mesh: iso.positive, color: new THREE.Color(props.positive).getHex() },
        ...(iso.negative ? [{ mesh: iso.negative, color: new THREE.Color(props.negative).getHex() }] : []),
      ],
      isovalue: iso.isovalue,
      opacity: props.opacity,
      visible: props.visible,
      wireframe: props.wireframe,
      legend: iso.color_range ? { range: iso.color_range, stops, esp } : undefined,
    } : undefined,
  };
}

export function InteractiveHtmlButton(props: Props) {
  const [busyMode, setBusyMode] = useState<'html' | 'glb' | 'molnova' | 'molnova-launch' | null>(null);
  const [error, setError] = useState('');
  const [statusNote, setStatusNote] = useState('');
  const slug = sanitizeContractStem(props.title || 'wavecraft_3d');

  async function downloadHtml() {
    setBusyMode('html');
    setError('');
    try {
      const scene = captureScene(props);
      const { exportInteractiveHtml } = await import('../../utils/interactiveHtmlExport');
      const html = await exportInteractiveHtml(scene);
      triggerBlobDownload(
        new Blob([html], { type: 'text/html;charset=utf-8' }),
        `${slug}_3d.html`
      );
      props.onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'HTML 导出失败');
    } finally {
      setBusyMode(null);
    }
  }

  async function downloadGlb() {
    setBusyMode('glb');
    setError('');
    try {
      const scene = captureScene(props);
      const { exportSceneToGlb } = await import('../../utils/glbExport');
      const glbBytes = exportSceneToGlb(scene);
      const copy = new Uint8Array(glbBytes.byteLength);
      copy.set(glbBytes);
      triggerBlobDownload(
        new Blob([copy.buffer], { type: 'model/gltf-binary' }),
        `${slug}.glb`
      );
      props.onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'GLB 导出失败');
    } finally {
      setBusyMode(null);
    }
  }

  function downloadMolNovaScene() {
    setBusyMode('molnova');
    setError('');
    setStatusNote('');
    try {
      const manifest = buildMolNovaSceneContract({
        title: props.title || slug,
        baseStem: slug,
        background: props.background,
        iso: props.visible ? props.iso : null,
      });
      triggerBlobDownload(
        new Blob([JSON.stringify(manifest, null, 2)], {
          type: 'application/json;charset=utf-8',
        }),
        `${slug}.molnova.scene.v1.json`
      );
      props.onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'MolNova 场景导出失败');
    } finally {
      setBusyMode(null);
    }
  }

  async function launchInMolNova() {
    setBusyMode('molnova-launch');
    setError('');
    setStatusNote('');
    try {
      const manifest = buildMolNovaSceneContract({
        title: props.title || slug,
        baseStem: slug,
        background: props.background,
        iso: props.visible ? props.iso : null,
      });
      const xyzLines = [
        String(props.atoms.length),
        `${props.title || slug} · WaveCraft molnova.scene.v1 handoff`,
        ...props.atoms.map(
          (a) => `${a.symbol} ${a.x.toFixed(6)} ${a.y.toFixed(6)} ${a.z.toFixed(6)}`
        ),
      ];
      const res = await api.launchMolNova({
        scene_json: JSON.stringify(manifest, null, 2),
        xyz_content: props.atoms.length > 0 ? xyzLines.join('\n') : undefined,
        stem: slug,
      });
      if (res.launched) {
        setStatusNote(res.message);
      } else {
        setError(res.message);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '唤起 MolNova 失败');
    } finally {
      setBusyMode(null);
    }
  }

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        disabled={busyMode !== null}
        onClick={downloadHtml}
        className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-emerald-500/40 text-emerald-200 text-[11px] font-semibold cursor-pointer disabled:opacity-60"
      >
        <FileCode className="w-3.5 h-3.5" />
        {busyMode === 'html' ? '正在导出…' : '交互式 3D HTML'}
      </button>
      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          disabled={busyMode !== null}
          onClick={downloadGlb}
          title="导出标准 glTF 2.0 二进制 3D 模型（可直接拖入 PowerPoint 365、Blender、Keynote 与系统 3D 查看器）"
          className="flex items-center justify-center gap-1 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-cyan-500/40 text-cyan-200 text-[11px] font-semibold cursor-pointer disabled:opacity-60"
        >
          <Box className="w-3.5 h-3.5" />
          {busyMode === 'glb' ? '生成中…' : '3D 模型 (.glb)'}
        </button>
        <button
          type="button"
          disabled={busyMode !== null}
          onClick={downloadMolNovaScene}
          title="导出 OPV 生态跨仓渲染契约 molnova.scene.v1 + ecofig.style.v1"
          className="flex items-center justify-center gap-1 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-violet-500/40 text-violet-200 text-[11px] font-semibold cursor-pointer disabled:opacity-60"
        >
          <Layers className="w-3.5 h-3.5" />
          <span>MolNova 场景</span>
        </button>
      </div>
      <button
        type="button"
        disabled={busyMode !== null}
        onClick={launchInMolNova}
        title="通过白名单探测本机 PATH / MOLNOVA_BIN 一键唤起 MolNova 进行 600 DPI 离线 AO 出版渲染"
        className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-xl bg-violet-500/15 hover:bg-violet-500/25 border border-violet-400/50 text-violet-100 text-[11px] font-semibold cursor-pointer disabled:opacity-60"
      >
        <ExternalLink className="w-3.5 h-3.5" />
        {busyMode === 'molnova-launch' ? '正在唤起 MolNova…' : '一键在 MolNova 中渲染 (600 DPI)'}
      </button>
      {statusNote && <span className="text-emerald-300 block text-[11px]">{statusNote}</span>}
      {error && <span role="alert" className="text-rose-300 block text-[11px]">{error}</span>}
    </div>
  );
}
