import type React from 'react';
import * as THREE from 'three';
import type { Atom3D, DualIsosurfaceResult } from '../../types/quantum';
import type { MolecularControls } from '../MolecularControls';
import { pointInPolygon } from './canvasHelpers';

export function applyCameraPresetView(params: {
  view: 'side' | 'top' | 'front' | 'fit';
  cam: THREE.PerspectiveCamera | null;
  ctrl: MolecularControls | null;
  center: THREE.Vector3;
  atoms: Atom3D[];
  isosurface?: DualIsosurfaceResult | null;
  invalidate: () => void;
}): void {
  const { view, cam, ctrl, center, atoms, isosurface, invalidate } = params;
  if (!cam || !ctrl) return;
  let maxR = 2.0;
  let minX = 0, maxX = 0, minY = 0, maxY = 0, minZ = 0, maxZ = 0;
  if (atoms.length > 0) {
    minX = atoms[0].x - center.x; maxX = minX;
    minY = atoms[0].y - center.y; maxY = minY;
    minZ = atoms[0].z - center.z; maxZ = minZ;
    for (const a of atoms) {
      const dx = a.x - center.x;
      const dy = a.y - center.y;
      const dz = a.z - center.z;
      const d = Math.hypot(dx, dy, dz);
      if (d > maxR) maxR = d;
      if (dx < minX) minX = dx; if (dx > maxX) maxX = dx;
      if (dy < minY) minY = dy; if (dy > maxY) maxY = dy;
      if (dz < minZ) minZ = dz; if (dz > maxZ) maxZ = dz;
    }
  }
  if (isosurface) maxR *= 1.35;

  const aspect = Math.max(0.4, cam.aspect || 1.6);
  const halfFovRad = THREE.MathUtils.degToRad(cam.fov * 0.5);
  const fitDistVert = (maxR * 1.45) / Math.tan(halfFovRad);
  const fitDistHoriz = (maxR * 1.45) / (Math.tan(halfFovRad) * aspect);
  const dist = Math.max(Math.max(fitDistVert, fitDistHoriz), 3.6);

  ctrl.rotVelocity.set(0, 0);
  ctrl.panVelocity.set(0, 0);
  ctrl.target.set(0, 0, 0);

  if (view === 'side') {
    cam.position.set(dist * 1.4, 0, 0);
    cam.up.set(0, 0, 1);
  } else if (view === 'top') {
    cam.position.set(0, dist * 1.4, 0);
    cam.up.set(0, 0, -1);
  } else if (view === 'front') {
    cam.position.set(0, 0, dist * 1.4);
    cam.up.set(0, 1, 0);
  } else {
    const spanX = maxX - minX;
    const spanY = maxY - minY;
    const spanZ = maxZ - minZ;
    if (spanZ < 0.35 * Math.max(spanX, spanY)) {
      cam.position.set(dist * 0.95, dist * 0.85, dist * 1.25);
    } else if (spanX < 0.35 * Math.max(spanY, spanZ)) {
      cam.position.set(dist * 1.25, dist * 0.85, dist * 0.95);
    } else {
      cam.position.set(dist * 1.05, dist * 0.75, dist * 1.2);
    }
    cam.up.set(0, 1, 0);
  }
  cam.lookAt(0, 0, 0);
  cam.updateProjectionMatrix();
  ctrl.update();
  invalidate();
}

export function formatGeometryMeasurementText(
  selectedIndices: number[],
  atoms: Atom3D[],
  chargeMap: Map<number, number>,
): string {
  if (selectedIndices.length === 0) return '点击原子可测距 / 键角 / 二面角';
  const picked = selectedIndices
    .map((id) => atoms.find((a) => a.index === id))
    .filter((x): x is Atom3D => !!x);
  if (picked.length === 1) {
    const a = picked[0];
    const q = chargeMap.get(a.index);
    return `已选 ${a.symbol}${a.index} (${a.x.toFixed(3)}, ${a.y.toFixed(3)}, ${a.z.toFixed(3)} Å)${
      q !== undefined ? ` · q=${q.toFixed(4)}` : ''
    }`;
  }
  if (picked.length === 2) {
    const [a, b] = picked;
    const dist = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    return `距离 ${a.symbol}${a.index}—${b.symbol}${b.index} = ${dist.toFixed(4)} Å`;
  }
  if (picked.length === 3) {
    const [a, b, c] = picked;
    const v1 = new THREE.Vector3(a.x - b.x, a.y - b.y, a.z - b.z);
    const v2 = new THREE.Vector3(c.x - b.x, c.y - b.y, c.z - b.z);
    const angle = THREE.MathUtils.radToDeg(v1.angleTo(v2));
    return `键角 ∠(${a.symbol}${a.index}-${b.symbol}${b.index}-${c.symbol}${c.index}) = ${angle.toFixed(2)}°`;
  }
  if (picked.length === 4) {
    const [a, b, c, d] = picked;
    const b1 = new THREE.Vector3(b.x - a.x, b.y - a.y, b.z - a.z);
    const b2 = new THREE.Vector3(c.x - b.x, c.y - b.y, c.z - b.z).normalize();
    const b3 = new THREE.Vector3(d.x - c.x, d.y - c.y, d.z - c.z);
    const n1 = new THREE.Vector3().crossVectors(b1, b2);
    const n2 = new THREE.Vector3().crossVectors(b2, b3);
    const crossN = new THREE.Vector3().crossVectors(n1, n2);
    const sinPhi = crossN.dot(b2);
    const cosPhi = n1.dot(n2);
    const dihedral = THREE.MathUtils.radToDeg(Math.atan2(sinPhi, cosPhi));
    return `二面角 φ(${a.symbol}${a.index}-${b.symbol}${b.index}-${c.symbol}${c.index}-${d.symbol}${d.index}) = ${dihedral.toFixed(2)}°`;
  }
  return `已选 ${picked.length} 个原子`;
}

export function pickAtomFromPointerClick(params: {
  e: React.MouseEvent<HTMLDivElement>;
  el: HTMLDivElement | null;
  cam: THREE.PerspectiveCamera | null;
  pickableObjects: THREE.Object3D[];
  selectedIndices: number[];
  commitSelection: (nextOrUpdater: number[] | ((prev: number[]) => number[])) => void;
}): void {
  const { e, el, cam, pickableObjects, selectedIndices, commitSelection } = params;
  if (!el || !cam) return;
  const rect = el.getBoundingClientRect();
  const mouse = new THREE.Vector2(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -((e.clientY - rect.top) / rect.height) * 2 + 1,
  );
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(mouse, cam);
  const hits = raycaster.intersectObjects(pickableObjects, false);
  if (hits.length > 0) {
    const { object, instanceId } = hits[0];
    const atomIdx: number | undefined =
      instanceId === undefined
        ? object.userData.atomIndex
        : object.userData.atomIndices[instanceId];
    if (atomIdx !== undefined) {
      const multi = e.ctrlKey || e.metaKey || e.shiftKey;
      commitSelection((prev) => {
        if (prev.includes(atomIdx)) return prev.filter((x) => x !== atomIdx);
        const next = [...prev, atomIdx];
        if (multi) return next;
        return next.length > 4 ? next.slice(next.length - 4) : next;
      });
    }
  } else if (selectedIndices.length > 0 && !(e.ctrlKey || e.metaKey || e.shiftKey)) {
    commitSelection([]);
  }
}

export function projectBoxOrLassoAtomSelection(params: {
  selectMode: 'none' | 'box' | 'lasso';
  boxSelect: { x1: number; y1: number; x2: number; y2: number } | null;
  lassoPoints: { x: number; y: number }[];
  atoms: Atom3D[];
  el: HTMLDivElement;
  cam: THREE.PerspectiveCamera;
  center: THREE.Vector3;
}): number[] {
  const { selectMode, boxSelect, lassoPoints, atoms, el, cam, center } = params;
  const w = el.clientWidth;
  const h = el.clientHeight;
  cam.updateMatrixWorld();
  const proj = new THREE.Vector3();
  const picked: number[] = [];

  if (selectMode === 'box' && boxSelect) {
    const minX = Math.min(boxSelect.x1, boxSelect.x2);
    const maxX = Math.max(boxSelect.x1, boxSelect.x2);
    const minY = Math.min(boxSelect.y1, boxSelect.y2);
    const maxY = Math.max(boxSelect.y1, boxSelect.y2);
    if (maxX - minX > 4 && maxY - minY > 4) {
      for (const a of atoms) {
        proj.set(a.x - center.x, a.y - center.y, a.z - center.z).project(cam);
        if (proj.z >= 1) continue;
        const sx = (proj.x * 0.5 + 0.5) * w;
        const sy = (-proj.y * 0.5 + 0.5) * h;
        if (sx >= minX && sx <= maxX && sy >= minY && sy <= maxY) {
          picked.push(a.index);
        }
      }
    }
  } else if (selectMode === 'lasso' && lassoPoints.length >= 3) {
    for (const a of atoms) {
      proj.set(a.x - center.x, a.y - center.y, a.z - center.z).project(cam);
      if (proj.z >= 1) continue;
      const sx = (proj.x * 0.5 + 0.5) * w;
      const sy = (-proj.y * 0.5 + 0.5) * h;
      if (pointInPolygon(sx, sy, lassoPoints)) {
        picked.push(a.index);
      }
    }
  }
  return picked;
}

export function nudgeCameraPan(
  cam: THREE.PerspectiveCamera | null,
  ctrl: MolecularControls | null,
  dx: number,
  dy: number,
  invalidate: () => void,
): void {
  if (!cam || !ctrl) return;
  const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0).normalize();
  const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1).normalize();
  const dist = cam.position.distanceTo(ctrl.target);
  const step = Math.max(0.3, dist * 0.08);
  const shift = new THREE.Vector3().addScaledVector(right, dx * step).addScaledVector(up, dy * step);
  cam.position.add(shift);
  ctrl.target.add(shift);
  ctrl.update();
  invalidate();
}

export function nudgeCameraZoom(
  cam: THREE.PerspectiveCamera | null,
  ctrl: MolecularControls | null,
  factor: number,
  antiClip: boolean,
  maxMolRadius: number,
  invalidate: () => void,
): void {
  if (!cam || !ctrl) return;
  const offset = cam.position.clone().sub(ctrl.target);
  const minLen = antiClip ? Math.max(1.2, maxMolRadius * 0.45) : 0.25;
  const newLen = Math.max(minLen, Math.min(300, offset.length() * factor));
  offset.setLength(newLen);
  cam.position.copy(ctrl.target).add(offset);
  ctrl.update();
  invalidate();
}

export function resetIsometricCameraView(
  cam: THREE.PerspectiveCamera | null,
  ctrl: MolecularControls | null,
  atoms: Atom3D[],
  center: THREE.Vector3,
  invalidate: () => void,
): void {
  if (!cam || !ctrl) return;
  let maxR = 2.0;
  for (const a of atoms) {
    const d = Math.hypot(a.x - center.x, a.y - center.y, a.z - center.z);
    if (d > maxR) maxR = d;
  }
  cam.position.set(maxR * 2.0, maxR * 1.15, maxR * 2.5);
  ctrl.target.set(0, 0, 0);
  ctrl.update();
  invalidate();
}
