import * as THREE from 'three';
import type {
  AimBondPath,
  AromaticRingOverlay,
  Atom3D,
  CriticalPoint,
  UnitCell,
  VibrationalMode,
} from '../../types/quantum';
import {
  aromaticValueToHex,
  type DipoleArrowStyleConfig,
  type FragmentDipoleVector,
  type PlanarityVisualConfig,
} from './canvasHelpers';
import { makeTextBadgeSprite } from './canvasSprites';
import type { AtomInstance } from './moleculeInstances';

export interface PopulateQuantumOverlaysParams {
  group: THREE.Group;
  center: THREE.Vector3;
  atoms: Atom3D[];
  criticalPoints?: CriticalPoint[];
  aimBondPaths?: AimBondPath[];
  aromaticRings?: AromaticRingOverlay[];
  hasPlanarityColor: boolean;
  effPlanarity: PlanarityVisualConfig;
  planeEquation?: [number, number, number, number] | null;
  dipoleVector?: { x: number; y: number; z: number; total?: number } | null;
  fragmentDipoles?: FragmentDipoleVector[];
  effDipole: DipoleArrowStyleConfig;
  unitCell?: UnitCell | null;
}

export function populateQuantumOverlays(params: PopulateQuantumOverlaysParams): void {
  const {
    group,
    center,
    atoms,
    criticalPoints,
    aimBondPaths,
    aromaticRings,
    hasPlanarityColor,
    effPlanarity,
    planeEquation,
    dipoleVector,
    fragmentDipoles,
    effDipole,
    unitCell,
  } = params;

    // Critical Points & Curved QTAIM Gradient Bond Paths (AIM Topology)
    if (criticalPoints && criticalPoints.length > 0) {
      const cpGeo = new THREE.SphereGeometry(0.11, 20, 16);
      for (const cp of criticalPoints) {
        const cpColor =
          cp.cp_type_code === 1
            ? 0xc084fc
            : cp.cp_type_code === 2
              ? 0xf97316
              : cp.cp_type_code === 3
                ? 0xfacc15
                : 0x22c55e;
        const cpMat = new THREE.MeshStandardMaterial({
          color: cpColor,
          emissive: cpColor,
          emissiveIntensity: 0.35,
          roughness: 0.2,
        });
        const m = new THREE.Mesh(cpGeo, cpMat);
        m.position.set(cp.x - center.x, cp.y - center.y, cp.z - center.z);
        group.add(m);
      }
    }

    if (aimBondPaths && aimBondPaths.length > 0) {
      const pathMat = new THREE.MeshStandardMaterial({
        color: 0xfb923c,
        emissive: 0xea580c,
        emissiveIntensity: 0.55,
        roughness: 0.3,
        metalness: 0.1,
      });
      for (const bp of aimBondPaths) {
        if (!bp.points || bp.points.length < 2) continue;
        const vecs = bp.points.map(
          (p) => new THREE.Vector3(p[0] - center.x, p[1] - center.y, p[2] - center.z)
        );
        const curve = new THREE.CatmullRomCurve3(vecs);
        const segs = Math.max(8, Math.min(48, vecs.length));
        const tubeGeo = new THREE.TubeGeometry(curve, segs, 0.032, 8, false);
        const mesh = new THREE.Mesh(tubeGeo, pathMat);
        mesh.renderOrder = 3;
        group.add(mesh);
      }
    }

    // Aromaticity Shaded Ring Plane + Perimeter + Centroid Score Badge
    if (aromaticRings && aromaticRings.length > 0 && atoms.length > 0) {
      const atomMap = new Map(atoms.map((a) => [a.index, a]));
      for (const ring of aromaticRings) {
        const ringPts = ring.atomIndices
          .map((idx) => atomMap.get(idx))
          .filter((a): a is Atom3D => Boolean(a))
          .map((a) => new THREE.Vector3(a.x - center.x, a.y - center.y, a.z - center.z));
        if (ringPts.length < 3) continue;
        const centroid = new THREE.Vector3();
        for (const p of ringPts) centroid.add(p);
        centroid.divideScalar(ringPts.length);

        const colHex = ring.color || aromaticValueToHex(ring.method, ring.value);
        const colNum = new THREE.Color(colHex).getHex();

        // Translucent polygon fan from centroid
        const verts: number[] = [];
        for (let i = 0; i < ringPts.length; i++) {
          const p1 = ringPts[i];
          const p2 = ringPts[(i + 1) % ringPts.length];
          verts.push(
            centroid.x, centroid.y, centroid.z,
            p1.x, p1.y, p1.z,
            p2.x, p2.y, p2.z,
          );
        }
        const fanGeo = new THREE.BufferGeometry();
        fanGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
        fanGeo.computeVertexNormals();
        const fanMat = new THREE.MeshBasicMaterial({
          color: colNum,
          transparent: true,
          opacity: 0.32,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const fanMesh = new THREE.Mesh(fanGeo, fanMat);
        fanMesh.renderOrder = 4;
        group.add(fanMesh);

        // Glowing perimeter ring tube
        const ringCurve = new THREE.CatmullRomCurve3(ringPts, true, 'catmullrom', 0.08);
        const perimGeo = new THREE.TubeGeometry(ringCurve, Math.max(24, ringPts.length * 8), 0.048, 8, true);
        const perimMat = new THREE.MeshStandardMaterial({
          color: colNum,
          emissive: colNum,
          emissiveIntensity: 0.65,
          roughness: 0.25,
        });
        group.add(new THREE.Mesh(perimGeo, perimMat));

        // Floating centroid score pill badge
        const badge = makeTextBadgeSprite(ring.label, colHex, '#0b1220');
        if (badge) {
          badge.position.copy(centroid).add(new THREE.Vector3(0, 0.25, 0));
          badge.renderOrder = 25;
          group.add(badge);
        }
      }
    }

    // Optional fitted least-squares MPP/SDP reference plane
    if (hasPlanarityColor && effPlanarity.showPlane && planeEquation && atoms.length > 0) {
      const [pa, pb, pc, pd] = planeEquation;
      const normal = new THREE.Vector3(pa, pb, pc);
      const nLen = normal.length();
      if (nLen > 1e-6) {
        normal.divideScalar(nLen);
        let maxR = 2.0;
        for (const a of atoms) {
          const r = Math.hypot(a.x - center.x, a.y - center.y, a.z - center.z);
          if (r > maxR) maxR = r;
        }
        const distCenter = (pa * center.x + pb * center.y + pc * center.z + pd) / nLen;
        const planeOrigin = normal.clone().multiplyScalar(-distCenter);
        const side = maxR * 2.1;
        const planeGeo = new THREE.PlaneGeometry(side, side);
        const planeMat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(effPlanarity.planeColor || '#38bdf8'),
          transparent: true,
          opacity: Math.max(0.05, Math.min(0.65, effPlanarity.planeOpacity)),
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const planeMesh = new THREE.Mesh(planeGeo, planeMat);
        planeMesh.position.copy(planeOrigin);
        planeMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
        group.add(planeMesh);
      }
    }

    const addDipoleArrow = (
      vec: THREE.Vector3,
      originLocal: THREE.Vector3,
      colorHex: string,
      length: number,
      shaftR: number,
      headR: number,
      headRatio: number,
      label?: string
    ) => {
      const mag = vec.length();
      if (mag <= 1e-4) return;
      const safeLen = Math.max(0.6, length);
      const headLen = safeLen * Math.max(0.12, Math.min(0.5, headRatio));
      const shaftLen = Math.max(0.2, safeLen - headLen);
      const dirVec = vec.clone().normalize();

      const arrowGroup = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(colorHex),
        emissive: new THREE.Color(colorHex),
        emissiveIntensity: 0.22,
        roughness: 0.22,
        metalness: 0.35,
      });
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(shaftR, shaftR, shaftLen, 20), mat);
      shaft.position.y = shaftLen / 2;
      arrowGroup.add(shaft);

      const cone = new THREE.Mesh(new THREE.ConeGeometry(headR, headLen, 24), mat);
      cone.position.y = shaftLen + headLen / 2;
      arrowGroup.add(cone);

      arrowGroup.position.copy(originLocal);
      arrowGroup.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dirVec);
      group.add(arrowGroup);

      if (label) {
        const sp = makeTextBadgeSprite(label, colorHex);
        sp.position.copy(originLocal.clone().add(dirVec.clone().multiplyScalar(safeLen + 0.65)));
        group.add(sp);
      }
    };

    // 3D Total Dipole Moment Vector Arrow (proportional to molecular span * user scale)
    if (dipoleVector) {
      const dv = new THREE.Vector3(dipoleVector.x, dipoleVector.y, dipoleVector.z);
      const mag = dv.length();
      if (mag > 1e-4) {
        let maxR = 1.5;
        for (const a of atoms) {
          const r = Math.hypot(a.x - center.x, a.y - center.y, a.z - center.z);
          if (r > maxR) maxR = r;
        }
        const baseLen = Math.max(2.2, Math.min(8.0, maxR * 0.85));
        const arrowLen = baseLen * Math.max(0.25, Math.min(3.0, effDipole.scale));
        const dirVec = dv.clone().normalize();
        const originLocal =
          effDipole.originMode === 'origin'
            ? new THREE.Vector3(-center.x, -center.y, -center.z)
            : dirVec.clone().multiplyScalar(-arrowLen * 0.32);

        addDipoleArrow(
          dv,
          originLocal,
          effDipole.color || '#f59e0b',
          arrowLen,
          effDipole.shaftRadius,
          effDipole.headRadius,
          effDipole.headLengthRatio,
          effDipole.showLabel ? `μ = ${(dipoleVector.total ?? mag).toFixed(2)} D` : undefined
        );

        if (effDipole.showComponents) {
          const comps: Array<[THREE.Vector3, string, string]> = [
            [new THREE.Vector3(dv.x, 0, 0), '#ef4444', `μx ${dv.x.toFixed(2)}`],
            [new THREE.Vector3(0, dv.y, 0), '#10b981', `μy ${dv.y.toFixed(2)}`],
            [new THREE.Vector3(0, 0, dv.z), '#3b82f6', `μz ${dv.z.toFixed(2)}`],
          ];
          for (const [cv, col, lbl] of comps) {
            const cm = cv.length();
            if (cm > 0.05) {
              addDipoleArrow(
                cv,
                originLocal,
                col,
                arrowLen * (cm / mag),
                effDipole.shaftRadius * 0.6,
                effDipole.headRadius * 0.65,
                effDipole.headLengthRatio,
                effDipole.showLabel ? lbl : undefined
              );
            }
          }
        }
      }
    }

    // Optional 3D Fragment Dipole Arrows (anchored at each fragment centroid)
    if (effDipole.showFragments && fragmentDipoles && fragmentDipoles.length > 0) {
      let maxR = 1.5;
      for (const a of atoms) {
        const r = Math.hypot(a.x - center.x, a.y - center.y, a.z - center.z);
        if (r > maxR) maxR = r;
      }
      const refMag = Math.max(
        1.0,
        ...fragmentDipoles.map((fd) => fd.total ?? Math.hypot(fd.x, fd.y, fd.z))
      );
      const fragPalette = ['#06b6d4', '#ec4899', '#8b5cf6', '#10b981', '#eab308', '#f97316'];
      fragmentDipoles.forEach((fd, idx) => {
        if (fd.visible === false) return;
        const fv = new THREE.Vector3(fd.x, fd.y, fd.z);
        const fmag = fv.length();
        if (fmag <= 1e-4) return;
        const originLocal = new THREE.Vector3(
          fd.origin[0] - center.x,
          fd.origin[1] - center.y,
          fd.origin[2] - center.z
        );
        const fScale = fd.scale ?? effDipole.scale;
        const flen =
          Math.max(1.4, Math.min(6.0, maxR * 0.55)) *
          Math.max(0.35, Math.min(1.4, fmag / refMag)) *
          Math.max(0.25, Math.min(3.5, fScale));
        const col = fd.color || fragPalette[idx % fragPalette.length];
        const fShaft = fd.shaftRadius ?? effDipole.shaftRadius * 0.85;
        const fHead = fd.headRadius ?? effDipole.headRadius * 0.85;
        const fHeadRatio = fd.headLengthRatio ?? effDipole.headLengthRatio;
        const fShowLabel = fd.showLabel !== undefined ? fd.showLabel : effDipole.showLabel;
        addDipoleArrow(
          fv,
          originLocal,
          col,
          flen,
          fShaft,
          fHead,
          fHeadRatio,
          fShowLabel ? `${fd.label}: ${(fd.total ?? fmag).toFixed(2)} D` : undefined
        );
      });
    }

    // Optional PBC Unit-Cell Parallelepiped Wireframe Box (a=red, b=green, c=blue)
    if (unitCell && unitCell.vectors?.length === 3) {
      const o = new THREE.Vector3(-center.x, -center.y, -center.z);
      const va = new THREE.Vector3(...unitCell.vectors[0]);
      const vb = new THREE.Vector3(...unitCell.vectors[1]);
      const vc = new THREE.Vector3(...unitCell.vectors[2]);
      const p000 = o.clone();
      const p100 = o.clone().add(va);
      const p010 = o.clone().add(vb);
      const p001 = o.clone().add(vc);
      const p110 = p100.clone().add(vb);
      const p101 = p100.clone().add(vc);
      const p011 = p010.clone().add(vc);
      const p111 = p110.clone().add(vc);

      const addEdge = (u: THREE.Vector3, v: THREE.Vector3, colorHex: number, opacity = 0.85) => {
        const g = new THREE.BufferGeometry().setFromPoints([u, v]);
        const m = new THREE.LineBasicMaterial({ color: colorHex, transparent: opacity < 1, opacity });
        group.add(new THREE.Line(g, m));
      };
      // Crystallographic basis axes at origin
      addEdge(p000, p100, 0xef4444, 1.0); // a (red)
      addEdge(p000, p010, 0x22c55e, 1.0); // b (green)
      addEdge(p000, p001, 0x3b82f6, 1.0); // c (blue)
      // Remaining 9 parallelepiped edges
      addEdge(p100, p110, 0x38bdf8, 0.65);
      addEdge(p100, p101, 0x38bdf8, 0.65);
      addEdge(p010, p110, 0x38bdf8, 0.65);
      addEdge(p010, p011, 0x38bdf8, 0.65);
      addEdge(p001, p101, 0x38bdf8, 0.65);
      addEdge(p001, p011, 0x38bdf8, 0.65);
      addEdge(p110, p111, 0x38bdf8, 0.65);
      addEdge(p101, p111, 0x38bdf8, 0.65);
      addEdge(p011, p111, 0x38bdf8, 0.65);
    }
}

export function buildVibrationalArrowsGroup(params: {
  vibrationalMode: VibrationalMode;
  vibAmplitude: number;
  atomItems: AtomInstance[];
}): THREE.Group {
  const { vibrationalMode, vibAmplitude, atomItems } = params;
  const arrowGroup = new THREE.Group();
  arrowGroup.name = 'vibrational-vectors';
  let maxDisp = 1e-6;
  for (const d of vibrationalMode.displacements) {
    const n = Math.hypot(d[0], d[1], d[2]);
    if (n > maxDisp) maxDisp = n;
  }
  const arrowColor = vibrationalMode.is_imaginary ? 0xf59e0b : 0x22d3ee;
  const visualScale = (1.35 * Math.max(0.2, vibAmplitude)) / maxDisp;

  for (const item of atomItems) {
    if (item.dispIndex >= vibrationalMode.displacements.length) continue;
    const d = vibrationalMode.displacements[item.dispIndex];
    const norm = Math.hypot(d[0], d[1], d[2]);
    if (norm < maxDisp * 0.06) continue;
    const dirVec = new THREE.Vector3(d[0], d[1], d[2]).normalize();
    const length = Math.max(0.22, norm * visualScale);
    const arrow = new THREE.ArrowHelper(
      dirVec,
      item.base,
      length,
      arrowColor,
      Math.min(0.28, length * 0.34),
      Math.min(0.16, length * 0.2),
    );
    arrowGroup.add(arrow);
  }
  return arrowGroup;
}
