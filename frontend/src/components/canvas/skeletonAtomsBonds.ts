import type React from 'react';
import * as THREE from 'three';
import type {
  Atom3D,
  AtomScalarOverlay,
  BondLink,
} from '../../types/quantum';
import {
  DEFAULT_DIPOLE_STYLE,
  DEFAULT_PLANARITY_VISUAL,
  chargeToHexColor,
  deviationToBwrHex,
  scalarToOverlayHex,
  type DipoleArrowStyleConfig,
  type FragmentStyleSpec,
  type PlanarityVisualConfig,
  type RenderStyle,
} from './canvasHelpers';
import { createAtomLabelSprite } from './canvasSprites';
import {
  batchOpaque,
  createMoleculeTransforms,
  type AtomInstance,
  type BondInstance,
} from './moleculeInstances';

export interface PopulateAtomsBondsParams {
  group: THREE.Group;
  atoms: Atom3D[];
  bonds: BondLink[];
  style: RenderStyle;
  colorByCharge: boolean;
  showChargeValues: boolean;
  chargeMap: Map<number, number>;
  bondOrderMap: Map<string, number>;
  selectedIndices: number[];
  atomDeviations?: { atom_index: number; deviation_angstrom: number }[];
  planarityStyle?: PlanarityVisualConfig;
  dipoleStyle?: DipoleArrowStyleConfig;
  scalarOverlay?: AtomScalarOverlay | null;
  fragmentStyles?: FragmentStyleSpec[];
  showBondOrders: boolean;
  highlightedAtoms?: number[];
  showSymbols: boolean;
  showIndices: boolean;
  labelScope: 'all' | 'heavy' | 'selected';
  moleculeCenter: THREE.Vector3;
  centerOffsetRef: React.MutableRefObject<THREE.Vector3>;
  vibAtomsRef: React.MutableRefObject<AtomInstance[]>;
  bondItemsRef: React.MutableRefObject<BondInstance[]>;
  transformsRef: React.MutableRefObject<ReturnType<typeof createMoleculeTransforms> | null>;
  pickableObjectsRef: React.MutableRefObject<THREE.Object3D[]>;
  selectionRingsRef: React.MutableRefObject<THREE.Mesh[]>;
  labelsRef: React.MutableRefObject<
    { sprite: THREE.Sprite; atomIndex: number; pos: THREE.Vector3; radius: number }[]
  >;
}

export function populateSkeletonAtomsAndBonds(params: PopulateAtomsBondsParams) {
  const {
    group,
    atoms,
    bonds,
    style,
    colorByCharge,
    showChargeValues,
    chargeMap,
    bondOrderMap,
    selectedIndices,
    atomDeviations,
    planarityStyle,
    dipoleStyle,
    scalarOverlay,
    fragmentStyles,
    showBondOrders,
    highlightedAtoms,
    showSymbols,
    showIndices,
    labelScope,
    moleculeCenter,
    centerOffsetRef,
    vibAtomsRef,
    bondItemsRef,
    transformsRef,
    pickableObjectsRef,
    selectionRingsRef,
    labelsRef,
  } = params;

    const atomItems: AtomInstance[] = [];
    const bondItems: BondInstance[] = [];
    vibAtomsRef.current = atomItems;
    const atomArrayIdxByNum = new Map<number, number>();
    pickableObjectsRef.current = [];
    labelsRef.current = [];

    // Use synchronous molecule centroid shared with Layer 2
    const center = moleculeCenter.clone();
    centerOffsetRef.current.copy(center);

    const sphereGeo = new THREE.SphereGeometry(1, 32, 24);
    const cylGeo = new THREE.CylinderGeometry(1, 1, 1, 18);

    const effPlanarity = planarityStyle || DEFAULT_PLANARITY_VISUAL;
    const effDipole = dipoleStyle || DEFAULT_DIPOLE_STYLE;
    const devMap = new Map<number, number>();
    let maxAbsDev = 0.5;
    if (atomDeviations && atomDeviations.length > 0) {
      for (const d of atomDeviations) {
        devMap.set(d.atom_index, d.deviation_angstrom);
        maxAbsDev = Math.max(maxAbsDev, Math.abs(d.deviation_angstrom));
      }
    }
    const devLimit = effPlanarity.autoLimit ? maxAbsDev : Math.max(0.05, effPlanarity.limitAngstrom);
    const hasPlanarityColor = Boolean(atomDeviations && atomDeviations.length > 0);
    const scalarMap = new Map<number, number>();
    if (scalarOverlay && scalarOverlay.values.length > 0) {
      for (const sv of scalarOverlay.values) {
        scalarMap.set(sv.atom_index, sv.value);
      }
    }
    const outlineMat =
      hasPlanarityColor && effPlanarity.vmdOutline
        ? new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.BackSide })
        : null;

    // Optional per-fragment custom color & opacity map
    const fragStyleMap = new Map<number, { color?: string | null; opacity: number }>();
    if (fragmentStyles && fragmentStyles.length > 0) {
      for (const fs of fragmentStyles) {
        const op = Math.max(0.05, Math.min(1.0, fs.opacity));
        for (const idx of fs.atomIndices) {
          fragStyleMap.set(idx, { color: fs.color, opacity: op });
        }
      }
    }

    const outlineInstances: { pos: THREE.Vector3; radius: number }[] = [];
    const atomFinish = {
      roughness: hasPlanarityColor ? 0.22 : 0.25,
      metalness: hasPlanarityColor ? 0.08 : 0.15,
    };
    const bondFinish = { roughness: 0.35, metalness: 0.2 };
    for (const atom of atoms) {
      let radius = Math.max(0.22, atom.covalent_radius * 0.42);
      if (style === 'spacefill') radius = atom.vdw_radius * 0.72;
      if (style === 'wireframe') radius = 0.09;
      if (style === 'licorice') radius = 0.16;

      const q = chargeMap.get(atom.index);
      const dev = devMap.get(atom.index);
      const scVal = scalarMap.get(atom.index);
      const fs = fragStyleMap.get(atom.index);
      const atomOpacity = fs ? fs.opacity : 1.0;
      const colorHex =
        dev !== undefined
          ? deviationToBwrHex(dev, devLimit, effPlanarity.overflowBlack)
          : scVal !== undefined && scalarOverlay
            ? scalarToOverlayHex(scVal, scalarOverlay.min, scalarOverlay.max, scalarOverlay.mode)
            : colorByCharge && q !== undefined
              ? chargeToHexColor(q)
              : fs?.color
                ? new THREE.Color(fs.color).getHex()
                : new THREE.Color(atom.color || '#94a3b8').getHex();

      const isSelected = selectedIndices.includes(atom.index);
      const item: AtomInstance = {
        index: atom.index, color: colorHex, radius, dispIndex: atomItems.length,
        base: new THREE.Vector3(atom.x, atom.y, atom.z).sub(center),
        position: new THREE.Vector3(),
      };
      atomArrayIdxByNum.set(atom.index, atomItems.length);
      atomItems.push(item);
      if (isSelected || atomOpacity < 0.999) {
        const mat = new THREE.MeshStandardMaterial({
          ...atomFinish, color: colorHex,
          transparent: atomOpacity < 0.999, opacity: atomOpacity, depthWrite: atomOpacity >= 0.5,
          emissive: isSelected ? 0x38bdf8 : 0, emissiveIntensity: isSelected ? 0.55 : 0,
        });
        item.mesh = new THREE.Mesh(sphereGeo, mat);
        item.mesh.userData.atomIndex = atom.index;
        group.add(item.mesh);
        pickableObjectsRef.current.push(item.mesh);
      }

      if (outlineMat && dev !== undefined) {
        outlineInstances.push({ pos: item.base, radius: radius * 1.11 });
      }

      if (isSelected) {
        const ringGeo = new THREE.RingGeometry(radius * 1.25, radius * 1.45, 32);
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          side: THREE.DoubleSide,
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        item.ring = ring;
        ring.userData = { atomIndex: atom.index, isSelectionRing: true };
        group.add(ring);
        selectionRingsRef.current.push(ring);
        pickableObjectsRef.current.push(ring);
      }
    }

    // Batched InstancedMesh for VMD dark back-face outlines (1 draw call instead of N meshes!)
    if (outlineMat && outlineInstances.length > 0) {
      const outlineInst = new THREE.InstancedMesh(sphereGeo, outlineMat, outlineInstances.length);
      const dummy = new THREE.Object3D();
      for (let oi = 0; oi < outlineInstances.length; oi++) {
        dummy.position.copy(outlineInstances[oi].pos);
        dummy.scale.setScalar(outlineInstances[oi].radius);
        dummy.updateMatrix();
        outlineInst.setMatrixAt(oi, dummy.matrix);
      }
      outlineInst.instanceMatrix.needsUpdate = true;
      group.add(outlineInst);
    } else if (outlineMat) {
      outlineMat.dispose();
    }

    // Bonds
    if (style !== 'spacefill') {
      for (const bond of bonds) {
        const idx1 = atomArrayIdxByNum.get(bond.atom1);
        const idx2 = atomArrayIdxByNum.get(bond.atom2);
        if (idx1 === undefined || idx2 === undefined) continue;
        if (atomItems[idx1].base.distanceTo(atomItems[idx2].base) < 1e-4) continue;
        const key =
          bond.atom1 < bond.atom2
            ? `${bond.atom1}-${bond.atom2}`
            : `${bond.atom2}-${bond.atom1}`;
        const realOrder = bondOrderMap.get(key) ?? bond.order;

        const baseRadius =
          style === 'wireframe'
            ? 0.045
            : style === 'licorice'
              ? 0.16
              : 0.092;

        const hasExplicitOrder = bondOrderMap.has(key);
        const fs1 = fragStyleMap.get(bond.atom1);
        const fs2 = fragStyleMap.get(bond.atom2);
        const bondOpacity = Math.min(fs1?.opacity ?? 1.0, fs2?.opacity ?? 1.0);
        const sameFragColor =
          fs1?.color && fs2?.color && fs1.color.toLowerCase() === fs2.color.toLowerCase()
            ? new THREE.Color(fs1.color).getHex()
            : null;
        const color = sameFragColor ?? (hasExplicitOrder && realOrder >= 1.4 ? 0x38bdf8 : 0x64748b);
        const material = bondOpacity < 0.999 ? new THREE.MeshStandardMaterial({
          ...bondFinish, color, transparent: true, opacity: bondOpacity, depthWrite: bondOpacity >= 0.5,
        }) : undefined;
        const addCyl = (radius: number, offset = 0, lenScale = 1, dashFrac = 0) => {
          const mesh = material && new THREE.Mesh(cylGeo, material);
          if (mesh) group.add(mesh);
          bondItems.push({ idx1, idx2, color, mesh, radius, offset, lenScale, dashFrac });
        };

        if (showBondOrders && style !== 'licorice' && realOrder >= 2.5) {
          // Triple bond: 3 parallel cylinders
          const r = baseRadius * 0.58;
          const sep = r * 2.25;
          addCyl(r);
          addCyl(r, sep, 0.92);
          addCyl(r, -sep, 0.92);
        } else if (showBondOrders && style !== 'licorice' && realOrder >= 1.75) {
          // Double bond: 2 parallel cylinders
          const r = baseRadius * 0.68;
          const sep = r * 1.45;
          addCyl(r, sep, 0.95);
          addCyl(r, -sep, 0.95);
        } else if (showBondOrders && style !== 'licorice' && realOrder >= 1.25) {
          // Aromatic / conjugated 1.5 bond: 1 solid + 1 dashed parallel cylinder
          const r = baseRadius * 0.68;
          const sep = r * 1.4;
          addCyl(r, sep, 1.0);
          const dashCount = 4;
          const dashLenFrac = 0.78 / (dashCount * 2 - 1);
          for (let d = 0; d < dashCount; d++) {
            const frac = -0.39 + (d / Math.max(1, dashCount - 1)) * 0.78;
            addCyl(r * 0.78, -sep, dashLenFrac, frac);
          }
        } else {
          // Single bond (uniform radius unless explicit quantum bondOrders overlay is active)
          const bondRadius =
            style === 'wireframe'
              ? 0.045
              : style === 'licorice'
                ? 0.16
                : hasExplicitOrder
                  ? Math.min(0.16, 0.075 + Math.max(0, realOrder - 0.5) * 0.035)
                  : 0.092;
          addCyl(bondRadius);
        }
      }
    }

    const spheres = batchOpaque(group, sphereGeo, atomFinish, atomItems);
    if (spheres) {
      spheres.userData.atomIndices = atomItems.filter(a => !a.mesh).map(a => a.index);
      pickableObjectsRef.current.push(spheres);
    }
    if (atoms.length === 0) {
      sphereGeo.dispose();
    }
    const cylinders = batchOpaque(group, cylGeo, bondFinish, bondItems);
    if (!cylinders && !bondItems.some((b) => b.mesh)) {
      cylGeo.dispose();
    }
    bondItemsRef.current = bondItems;
    transformsRef.current = createMoleculeTransforms(atomItems, bondItems, spheres, cylinders);
    transformsRef.current(null, 0);

    // Synchronized Table -> 3D Geometry Highlight (1=atom, 2=bond, 3=angle, 4=dihedral)
    if (highlightedAtoms && highlightedAtoms.length >= 1) {
      const hAtomMap = new Map<number, Atom3D>();
      for (const a of atoms) hAtomMap.set(a.index, a);
      const hUp = new THREE.Vector3(0, 1, 0);
      const hPts: { atom: Atom3D; pos: THREE.Vector3 }[] = [];
      for (const idx of highlightedAtoms) {
        const a = hAtomMap.get(idx);
        if (a) {
          hPts.push({
            atom: a,
            pos: new THREE.Vector3(a.x - center.x, a.y - center.y, a.z - center.z),
          });
        }
      }
      if (hPts.length >= 1) {
        const haloMat = new THREE.MeshBasicMaterial({
          color: 0xf59e0b,
          transparent: true,
          opacity: 0.42,
          depthWrite: false,
        });
        for (const hp of hPts) {
          const halo = new THREE.Mesh(
            new THREE.SphereGeometry(Math.max(0.42, hp.atom.covalent_radius * 0.68), 20, 16),
            haloMat
          );
          halo.position.copy(hp.pos);
          group.add(halo);
        }
        if (hPts.length >= 2) {
          const hCylGeo = new THREE.CylinderGeometry(1, 1, 1, 16);
          const tubeMat = new THREE.MeshStandardMaterial({
            color: 0xfbbf24,
            emissive: 0xf59e0b,
            emissiveIntensity: 0.55,
            roughness: 0.25,
          });
          let addedHCyl = false;
          for (let k = 0; k < hPts.length - 1; k++) {
            const pA = hPts[k].pos;
            const pB = hPts[k + 1].pos;
            const seg = new THREE.Vector3().subVectors(pB, pA);
            const segLen = seg.length();
            if (segLen > 1e-4) {
              const cyl = new THREE.Mesh(hCylGeo, tubeMat);
              cyl.position.copy(pA).add(pB).multiplyScalar(0.5);
              cyl.quaternion.setFromUnitVectors(hUp, seg.clone().normalize());
              cyl.scale.set(0.145, segLen, 0.145);
              group.add(cyl);
              addedHCyl = true;
            }
          }
          if (!addedHCyl) {
            hCylGeo.dispose();
            tubeMat.dispose();
          }
        }
        // Angle arc for 3 highlighted atoms (a - b - c)
        if (hPts.length === 3) {
          const v1 = new THREE.Vector3().subVectors(hPts[0].pos, hPts[1].pos).normalize();
          const v2 = new THREE.Vector3().subVectors(hPts[2].pos, hPts[1].pos).normalize();
          const arcR = 0.72;
          const arcPts: THREE.Vector3[] = [];
          for (let s = 0; s <= 18; s++) {
            const t = s / 18;
            const dirVec = new THREE.Vector3().copy(v1).lerp(v2, t).normalize().multiplyScalar(arcR);
            arcPts.push(hPts[1].pos.clone().add(dirVec));
          }
          const arcGeom = new THREE.BufferGeometry().setFromPoints(arcPts);
          const arcLine = new THREE.Line(
            arcGeom,
            new THREE.LineBasicMaterial({ color: 0x38bdf8, linewidth: 2 })
          );
          group.add(arcLine);
        }
        // Translucent dihedral wing triangles for 4 highlighted atoms (a - b - c - d)
        if (hPts.length === 4) {
          const wingGeom = new THREE.BufferGeometry();
          const p0 = hPts[0].pos;
          const p1 = hPts[1].pos;
          const p2 = hPts[2].pos;
          const p3 = hPts[3].pos;
          wingGeom.setAttribute(
            'position',
            new THREE.Float32BufferAttribute(
              [
                p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z,
                p1.x, p1.y, p1.z, p2.x, p2.y, p2.z, p3.x, p3.y, p3.z,
              ],
              3
            )
          );
          wingGeom.computeVertexNormals();
          const wingMat = new THREE.MeshBasicMaterial({
            color: 0x38bdf8,
            transparent: true,
            opacity: 0.24,
            side: THREE.DoubleSide,
            depthWrite: false,
          });
          group.add(new THREE.Mesh(wingGeom, wingMat));
        }
      }
    }

    // Native WebGL Sprite Atom Labels (Zero lag, dual-color crisp pill, camera-facing anchor)
    const showScalarLabels = Boolean(scalarOverlay?.showValues && scalarMap.size > 0);
    const shouldRenderLabels =
      (showSymbols ||
        showIndices ||
        showScalarLabels ||
        (colorByCharge && showChargeValues && chargeMap.size > 0)) &&
      atoms.length > 0;
    if (shouldRenderLabels) {
      const labeledAtoms = atoms.filter((a) => {
        if (labelScope === 'selected') {
          return selectedIndices.includes(a.index);
        }
        if (labelScope === 'heavy') {
          return a.symbol !== 'H' || selectedIndices.includes(a.index);
        }
        return true;
      });

      for (const a of labeledAtoms) {
        const q = chargeMap.get(a.index);
        const scVal = scalarMap.get(a.index);
        const chargeText =
          showScalarLabels && scVal !== undefined
            ? `${scVal >= 0 ? '+' : ''}${scVal.toFixed(3)}`
            : colorByCharge && showChargeValues && q !== undefined
              ? `${q >= 0 ? '+' : ''}${q.toFixed(2)}`
              : undefined;
        const isSelected = selectedIndices.includes(a.index);
        const sprite = createAtomLabelSprite(
          a.symbol,
          a.index,
          showSymbols,
          showIndices,
          chargeText,
          isSelected
        );
        if (!sprite) continue;
        const radius =
          style === 'spacefill'
            ? a.vdw_radius * 0.72
            : style === 'wireframe'
              ? 0.14
              : style === 'licorice'
                ? 0.16
                : Math.max(0.22, a.covalent_radius * 0.42);
        const atomPos = new THREE.Vector3(a.x - center.x, a.y - center.y, a.z - center.z);
        sprite.position.copy(atomPos);
        group.add(sprite);
        labelsRef.current.push({ sprite, atomIndex: a.index, pos: atomPos, radius });
        pickableObjectsRef.current.push(sprite);
      }
    }

  return {
    center,
    effPlanarity,
    effDipole,
    hasPlanarityColor,
  };
}
