import { useState, type RefObject } from 'react';
import * as THREE from 'three';
import { FileCode } from 'lucide-react';
import type { Atom3D, DualIsosurfaceResult } from '../../types/quantum';
import { triggerBlobDownload } from '../../utils/figureExport';
import type { InteractiveScene } from '../../utils/interactiveHtmlExport';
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function download() {
    setBusy(true);
    setError('');
    try {
      const scene = captureScene(props);
      const { exportInteractiveHtml } = await import('../../utils/interactiveHtmlExport');
      const html = await exportInteractiveHtml(scene);
      triggerBlobDownload(new Blob([html], { type: 'text/html;charset=utf-8' }), 'wavecraft_3d.html');
      props.onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'HTML 导出失败');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={download}
        className="flex items-center justify-center gap-1.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-emerald-500/40 text-emerald-200 text-[11px] font-semibold cursor-pointer disabled:opacity-60"
      >
        <FileCode className="w-3.5 h-3.5" />
        {busy ? '正在导出…' : '交互式 3D HTML'}
      </button>
      {error && <span role="alert" className="text-rose-300">{error}</span>}
    </>
  );
}
