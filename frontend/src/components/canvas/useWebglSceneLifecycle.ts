import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type {
  AimBondPath,
  AromaticRingOverlay,
  Atom3D,
  AtomScalarOverlay,
  BondLink,
  CriticalPoint,
  DualIsosurfaceResult,
  UnitCell,
  VibrationalMode,
} from '../../types/quantum';
import { MolecularControls } from '../MolecularControls';
import {
  buildMeshGeometry,
  updateMeshColors,
  type DipoleArrowStyleConfig,
  type FragmentDipoleVector,
  type FragmentStyleSpec,
  type PlanarityVisualConfig,
  type RenderStyle,
} from './canvasHelpers';
import {
  createMoleculeTransforms,
  disposeObject,
  type AtomInstance,
  type BondInstance,
} from './moleculeInstances';
import { populateSkeletonAtomsAndBonds } from './skeletonAtomsBonds';
import { buildVibrationalArrowsGroup, populateQuantumOverlays } from './skeletonOverlays';

export interface WebglSceneLifecycleParams {
  atoms: Atom3D[];
  bonds: BondLink[];
  isosurface?: DualIsosurfaceResult | null;
  criticalPoints?: CriticalPoint[];
  aimBondPaths?: AimBondPath[];
  scalarOverlay?: AtomScalarOverlay | null;
  aromaticRings?: AromaticRingOverlay[];
  dipoleVector?: { x: number; y: number; z: number; total?: number } | null;
  fragmentDipoles?: FragmentDipoleVector[];
  dipoleStyle?: DipoleArrowStyleConfig;
  atomDeviations?: { atom_index: number; deviation_angstrom: number }[];
  planeEquation?: [number, number, number, number] | null;
  planarityStyle?: PlanarityVisualConfig;
  unitCell?: UnitCell | null;
  fragmentStyles?: FragmentStyleSpec[];
  isoOpacity: number;
  isoPosColor: string;
  isoNegColor: string;
  highlightedAtoms?: number[];
  vibrationalMode: VibrationalMode | null;
  vibPlaying: boolean;
  vibAmplitude: number;
  vibSpeed: number;
  vibShowVectors: boolean;
  canvasBg: string;
  rotationMode: 'free' | 'horizon';
  dragAction: 'rotate' | 'pan';
  controlPreset: 'wavecraft' | 'gaussview' | 'vmd' | 'pymol';
  selectMode: 'none' | 'box' | 'lasso';
  style: RenderStyle;
  autoRotate: boolean;
  showSymbols: boolean;
  showIndices: boolean;
  labelScope: 'all' | 'heavy' | 'selected';
  colorByCharge: boolean;
  showChargeValues: boolean;
  showIso: boolean;
  isoWireframe: boolean;
  antiClip: boolean;
  showBondOrders: boolean;
  selectedIndices: number[];
  chargeMap: Map<number, number>;
  bondOrderMap: Map<string, number>;
  moleculeCenter: THREE.Vector3;
  containerRef: React.RefObject<HTMLDivElement | null>;
  rendererRef: React.MutableRefObject<THREE.WebGLRenderer | null>;
  cameraRef: React.MutableRefObject<THREE.PerspectiveCamera | null>;
  controlsRef: React.MutableRefObject<MolecularControls | null>;
  sceneRef: React.MutableRefObject<THREE.Scene | null>;
  invalidate: React.MutableRefObject<() => void>;
  selectionRingsRef: React.MutableRefObject<THREE.Mesh[]>;
  centerOffsetRef: React.MutableRefObject<THREE.Vector3>;
  vibAtomsRef: React.MutableRefObject<AtomInstance[]>;
  bondItemsRef: React.MutableRefObject<BondInstance[]>;
  transformsRef: React.MutableRefObject<ReturnType<typeof createMoleculeTransforms> | null>;
  labelsRef: React.MutableRefObject<
    { sprite: THREE.Sprite; atomIndex: number; pos: THREE.Vector3; radius: number }[]
  >;
  pickableObjectsRef: React.MutableRefObject<THREE.Object3D[]>;
  maxMolRadiusRef: React.MutableRefObject<number>;
  setCameraPresetRef: React.MutableRefObject<(view: 'side' | 'top' | 'front' | 'fit') => void>;
}

export function useWebglSceneLifecycle(params: WebglSceneLifecycleParams): void {
  const {
    atoms,
    bonds,
    isosurface,
    criticalPoints,
    aimBondPaths,
    scalarOverlay,
    aromaticRings,
    dipoleVector,
    fragmentDipoles,
    dipoleStyle,
    atomDeviations,
    planeEquation,
    planarityStyle,
    unitCell,
    fragmentStyles,
    isoOpacity,
    isoPosColor,
    isoNegColor,
    highlightedAtoms,
    vibrationalMode,
    vibPlaying,
    vibAmplitude,
    vibSpeed,
    vibShowVectors,
    canvasBg,
    rotationMode,
    dragAction,
    controlPreset,
    selectMode,
    style,
    autoRotate,
    showSymbols,
    showIndices,
    labelScope,
    colorByCharge,
    showChargeValues,
    showIso,
    isoWireframe,
    antiClip,
    showBondOrders,
    selectedIndices,
    chargeMap,
    bondOrderMap,
    moleculeCenter,
    containerRef,
    rendererRef,
    cameraRef,
    controlsRef,
    sceneRef,
    invalidate,
    selectionRingsRef,
    centerOffsetRef,
    vibAtomsRef,
    bondItemsRef,
    transformsRef,
    labelsRef,
    pickableObjectsRef,
    maxMolRadiusRef,
    setCameraPresetRef,
  } = params;

  const isoGroupRef = useRef<THREE.Group | null>(null);
  const isoMatRefs = useRef<{
    posMat: THREE.MeshPhysicalMaterial | null;
    negMat: THREE.MeshPhysicalMaterial | null;
    posDepth: THREE.Mesh | null;
    negDepth: THREE.Mesh | null;
    posMesh: THREE.Mesh | null;
    negMesh: THREE.Mesh | null;
    posHasColors: boolean;
    negHasColors: boolean;
  }>({
    posMat: null,
    negMat: null,
    posDepth: null,
    negDepth: null,
    posMesh: null,
    negMesh: null,
    posHasColors: false,
    negHasColors: false,
  });
  const vibModeRef = useRef<VibrationalMode | null>(vibrationalMode);
  const vibPlayingRef = useRef<boolean>(vibPlaying);
  const vibAmplitudeRef = useRef<number>(vibAmplitude);
  const vibSpeedRef = useRef<number>(vibSpeed);
  const vibPhaseRef = useRef<number>(0);
  const vibLastTimeRef = useRef<number>(0);
  const vibArrowsGroupRef = useRef<THREE.Group | null>(null);
  const autoRotateRef = useRef<boolean>(autoRotate);
  const lastMoleculeKeyRef = useRef<string>('');
  const hasFittedVisibleRef = useRef<boolean>(false);

  vibModeRef.current = vibrationalMode;
  vibPlayingRef.current = vibPlaying;
  vibAmplitudeRef.current = vibAmplitude;
  vibSpeedRef.current = vibSpeed;
  autoRotateRef.current = autoRotate;

  // Setup Three.js scene once
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(canvasBg);
    sceneRef.current = scene;

    const width = Math.max(el.clientWidth, 320);
    const height = Math.max(el.clientHeight, 260);
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.05, 500);
    camera.position.set(0, 0, 10);
    cameraRef.current = camera;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        preserveDrawingBuffer: true,
        alpha: true,
      });
    } catch {
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    el.innerHTML = '';
    el.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const controls = new MolecularControls(camera, renderer.domElement, {
      rotationMode,
      rotateSpeed: 1.0,
      panSpeed: 1.0,
      enableDamping: true,
      dampingFactor: 0.08,
    });
    controls.dragAction = dragAction;
    controlsRef.current = controls;

    // Studio three-point lighting
    const ambient = new THREE.AmbientLight(0xdbeafe, 0.75);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
    keyLight.position.set(8, 12, 14);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.65);
    rimLight.position.set(-10, -8, -10);
    scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0xa78bfa, 0.35);
    fillLight.position.set(0, -10, 6);
    scene.add(fillLight);

    let rafId = 0;
    let wasVibrating = false;
    const visible = () => !document.hidden && el.clientWidth > 10 && el.clientHeight > 10;
    const schedule = () => {
      if (!visible()) {
        cancelAnimationFrame(rafId);
        rafId = 0;
        vibLastTimeRef.current = 0;
      } else if (!rafId) {
        rafId = requestAnimationFrame(animate);
      }
    };
    invalidate.current = schedule;
    controls.onChange = schedule;
    document.addEventListener('visibilitychange', schedule);
    let lastObservedW = 0;
    const ro = new ResizeObserver(() => {
      if (!containerRef.current || !rendererRef.current || !cameraRef.current) return;
      const w = containerRef.current.clientWidth;
      const h = containerRef.current.clientHeight;
      schedule();
      if (w <= 10 || h <= 10) {
        lastObservedW = 0;
        return; // workspace is hidden (display: none)
      }
      cameraRef.current.aspect = w / h;
      cameraRef.current.updateProjectionMatrix();
      rendererRef.current.setSize(w, h);
      controlsRef.current?.handleResize?.();

      // When tab switches from hidden (w=0) to visible, or hasn't been fitted yet, automatically center camera!
      if ((lastObservedW <= 10 && w > 50) || !hasFittedVisibleRef.current) {
        hasFittedVisibleRef.current = true;
        requestAnimationFrame(() => {
          setCameraPresetRef.current('fit');
        });
      }
      lastObservedW = w;
    });
    ro.observe(el);

    const handleWorkspaceSwitch = () => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setCameraPresetRef.current('fit');
        });
      });
    };
    window.addEventListener('wavecraft-workspace-switch', handleWorkspaceSwitch);
    window.addEventListener('wavecraft-fit-3d', handleWorkspaceSwitch);

    const dir = new THREE.Vector3();
    const animate = () => {
      rafId = 0;
      if (!visible()) return;
      const ctrl = controlsRef.current;
      if (autoRotateRef.current && camera && ctrl) {
        const offset = camera.position.clone().sub(ctrl.target);
        offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.01);
        camera.position.copy(ctrl.target).add(offset);
        camera.lookAt(ctrl.target);
      }
      ctrl?.update();

      // 1. Direct O(k) billboarding for selection rings (zero per-frame scene.traverse!)
      if (camera && selectionRingsRef.current.length > 0) {
        const rings = selectionRingsRef.current;
        for (let i = 0; i < rings.length; i++) {
          rings[i].quaternion.copy(camera.quaternion);
        }
      }

      // 2. Dynamically orient each atom label sprite on the front hemisphere surface facing the camera
      if (camera && labelsRef.current.length > 0) {
        const camPos = camera.position;
        const labels = labelsRef.current;
        for (let i = 0; i < labels.length; i++) {
          const item = labels[i];
          dir.subVectors(camPos, item.pos).normalize();
          item.sprite.position.copy(item.pos).addScaledVector(dir, item.radius * 0.95 + 0.04);
        }
      }

      // 3. Adaptive near/far clip planes based on camera distance for rock-solid WebGL Z-buffer precision
      if (camera && ctrl) {
        const camDist = camera.position.distanceTo(ctrl.target);
        const targetNear = Math.max(0.05, Math.min(camDist * 0.025, 1.2));
        const targetFar = Math.max(600, camDist * 10 + maxMolRadiusRef.current * 4);
        if (Math.abs(camera.near - targetNear) > 0.02 || Math.abs(camera.far - targetFar) > 50) {
          camera.near = targetNear;
          camera.far = targetFar;
          camera.updateProjectionMatrix();
        }
      }

      // 4. GaussView-style vibrational normal-mode oscillation (zero allocation, preserves camera)
      const activeMode = vibModeRef.current;
      if (activeMode || wasVibrating) {
        wasVibrating = !!activeMode;
        const nowMs = performance.now();
        const dt = vibLastTimeRef.current > 0 ? Math.min(0.05, (nowMs - vibLastTimeRef.current) / 1000) : 0;
        vibLastTimeRef.current = nowMs;

        if (activeMode && vibPlayingRef.current) {
          vibPhaseRef.current += dt * 4.5 * Math.max(0.1, vibSpeedRef.current);
        } else if (!activeMode) {
          vibPhaseRef.current = 0;
        }

        const sinVal = activeMode ? Math.sin(vibPhaseRef.current) : 0;
        let maxDisp = 1e-6;
        if (activeMode) {
          for (let i = 0; i < activeMode.displacements.length; i++) {
            const d = activeMode.displacements[i];
            const n = Math.hypot(d[0], d[1], d[2]);
            if (n > maxDisp) maxDisp = n;
          }
        }
        const scale = activeMode ? (0.55 * Math.max(0.05, vibAmplitudeRef.current) * sinVal) / maxDisp : 0;

        transformsRef.current?.(activeMode, scale);
      }

      renderer.render(scene, camera);
      if (autoRotateRef.current || (activeMode && vibPlayingRef.current)) schedule();
    };
    schedule();

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener('wavecraft-workspace-switch', handleWorkspaceSwitch);
      window.removeEventListener('wavecraft-fit-3d', handleWorkspaceSwitch);
      document.removeEventListener('visibilitychange', schedule);
      invalidate.current = () => {};
      controls.dispose();
      disposeObject(scene);
      transformsRef.current = null;
      renderer.dispose();
      renderer.domElement.remove();
      rendererRef.current = null;
      sceneRef.current = null;
      controlsRef.current = null;
    };
  }, []);

  // Synchronize rotationMode ('free' | 'horizon'), dragAction, and controlPreset seamlessly
  useEffect(() => {
    if (controlsRef.current) {
      controlsRef.current.rotationMode = rotationMode;
      controlsRef.current.dragAction = dragAction;
      controlsRef.current.controlPreset = controlPreset;
      controlsRef.current.enabled = selectMode === 'none';
    }
    invalidate.current();
  }, [rotationMode, dragAction, controlPreset, selectMode]);

  useEffect(() => {
    invalidate.current();
  }, [autoRotate, vibrationalMode, vibPlaying, vibAmplitude, vibSpeed]);

  const positiveGeometry = useRef<THREE.BufferGeometry | null>(null);
  useEffect(() => {
    const colors = isosurface?.positive.colors;
    const linearColors = isosurface?.positive.linear_colors;
    const geom = positiveGeometry.current;
    if (colors && geom && geom.getAttribute('position').count * 3 === colors.length) {
      updateMeshColors(geom, colors, linearColors);
      invalidate.current();
    }
  }, [isosurface?.positive.colors, isosurface?.positive.linear_colors]);

  // Layer 2 (Stratified): Dedicated Isosurface Geometry Layer (never rebuilds atoms/bonds or runs on opacity drag)
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (isoGroupRef.current) {
      disposeObject(isoGroupRef.current);
      scene.remove(isoGroupRef.current);
      isoGroupRef.current = null;
    }
    positiveGeometry.current = null;
    isoMatRefs.current = {
      posMat: null,
      negMat: null,
      posDepth: null,
      negDepth: null,
      posMesh: null,
      negMesh: null,
      posHasColors: false,
      negHasColors: false,
    };

    if (!isosurface) {
      invalidate.current();
      return;
    }

    const isoGroup = new THREE.Group();
    isoGroup.name = 'wavecraft-iso-group';
    isoGroup.visible = showIso;
    const center = moleculeCenter;
    centerOffsetRef.current.copy(center);
    const isOpaque = isoOpacity >= 0.99;

    const addLobe = (
      meshData: NonNullable<DualIsosurfaceResult['positive']>,
      colorHex: number,
      isPos: boolean
    ) => {
      const hasColors = !!(meshData.colors && meshData.colors.length > 0);
      const geom = buildMeshGeometry(meshData);
      if (isPos) positiveGeometry.current = geom;

      const depthMat = new THREE.MeshBasicMaterial({
        colorWrite: false,
        depthWrite: true,
        depthTest: true,
        transparent: true,
        opacity: 1.0,
        side: THREE.FrontSide,
      });
      const depthMesh = new THREE.Mesh(geom, depthMat);
      depthMesh.position.set(-center.x, -center.y, -center.z);
      depthMesh.renderOrder = 10;
      depthMesh.visible = !isOpaque && !isoWireframe;
      isoGroup.add(depthMesh);

      const mat = new THREE.MeshPhysicalMaterial({
        color: hasColors ? 0xffffff : colorHex,
        vertexColors: hasColors,
        transparent: !isOpaque,
        opacity: isOpaque ? 1.0 : isoOpacity,
        roughness: 0.28,
        metalness: 0.08,
        side: isoWireframe ? THREE.DoubleSide : THREE.FrontSide,
        wireframe: isoWireframe,
        depthWrite: isOpaque,
        depthTest: true,
        depthFunc: THREE.LessEqualDepth,
      });
      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.set(-center.x, -center.y, -center.z);
      mesh.renderOrder = isOpaque ? 2 : 11;
      isoGroup.add(mesh);

      if (isPos) {
        isoMatRefs.current.posMat = mat;
        isoMatRefs.current.posDepth = depthMesh;
        isoMatRefs.current.posMesh = mesh;
        isoMatRefs.current.posHasColors = hasColors;
      } else {
        isoMatRefs.current.negMat = mat;
        isoMatRefs.current.negDepth = depthMesh;
        isoMatRefs.current.negMesh = mesh;
        isoMatRefs.current.negHasColors = hasColors;
      }
    };

    if (isosurface.positive && isosurface.positive.triangle_count > 0) {
      addLobe(isosurface.positive, new THREE.Color(isoPosColor || '#0ea5e9').getHex(), true);
    }
    if (isosurface.negative && isosurface.negative.triangle_count > 0) {
      addLobe(isosurface.negative, new THREE.Color(isoNegColor || '#f43f5e').getHex(), false);
    }

    scene.add(isoGroup);
    isoGroupRef.current = isoGroup;
    invalidate.current();
  }, [
    atoms,
    moleculeCenter,
    isosurface?.positive.positions,
    isosurface?.positive.indices,
    isosurface?.positive.normals,
    isosurface?.positive.colors,
    isosurface?.color_range?.[0],
    isosurface?.color_range?.[1],
    isosurface?.negative,
  ]);

  // Layer 3 (Stratified): Zero-rebuild Material-Only updates (instant 60fps opacity slider / wireframe / color pick)
  useEffect(() => {
    const isoGroup = isoGroupRef.current;
    if (!isoGroup) return;
    isoGroup.visible = showIso;
    const isOpaque = isoOpacity >= 0.99;
    const refs = isoMatRefs.current;
    const apply = (
      mat: THREE.MeshPhysicalMaterial | null,
      depth: THREE.Mesh | null,
      mesh: THREE.Mesh | null,
      hasColors: boolean,
      hex: string
    ) => {
      if (!mat) return;
      if (!hasColors) mat.color.set(hex);
      mat.transparent = !isOpaque;
      mat.opacity = isOpaque ? 1.0 : isoOpacity;
      mat.wireframe = isoWireframe;
      mat.side = isoWireframe ? THREE.DoubleSide : THREE.FrontSide;
      mat.depthWrite = isOpaque;
      mat.needsUpdate = true;
      if (depth) depth.visible = !isOpaque && !isoWireframe;
      if (mesh) mesh.renderOrder = isOpaque ? 2 : 11;
    };
    apply(refs.posMat, refs.posDepth, refs.posMesh, refs.posHasColors, isoPosColor || '#0ea5e9');
    apply(refs.negMat, refs.negDepth, refs.negMesh, refs.negHasColors, isoNegColor || '#f43f5e');
    invalidate.current();
  }, [showIso, isoOpacity, isoPosColor, isoNegColor, isoWireframe]);

  // Layer 1: Populate / update molecular skeleton & overlays
  useEffect(() => {
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!scene || !camera || !controls) return;

    const prevGroup = scene.getObjectByName('wavecraft-mol-group');
    if (prevGroup) {
      disposeObject(prevGroup);
      scene.remove(prevGroup);
    }
    selectionRingsRef.current = [];

    const group = new THREE.Group();
    group.name = 'wavecraft-mol-group';

    const { center, effPlanarity, effDipole, hasPlanarityColor } = populateSkeletonAtomsAndBonds({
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
    });

    populateQuantumOverlays({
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
    });

    scene.add(group);

    // Auto-center and fit camera squarely whenever molecule changes or loads
    if (atoms.length > 0) {
      let maxR = 2.0;
      for (const a of atoms) {
        const d = Math.hypot(a.x - center.x, a.y - center.y, a.z - center.z);
        if (d > maxR) maxR = d;
      }
      if (isosurface) maxR *= 1.25;
      maxMolRadiusRef.current = maxR;
      controls.minDistance = antiClip ? Math.max(1.2, maxR * 0.45) : 0.25;

      const currentMolKey = `${atoms.length}_${atoms[0].x.toFixed(2)}_${atoms[atoms.length - 1].z.toFixed(2)}_${criticalPoints?.length || 0}`;
      if (lastMoleculeKeyRef.current !== currentMolKey) {
        lastMoleculeKeyRef.current = currentMolKey;
        hasFittedVisibleRef.current = false;
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            setCameraPresetRef.current('fit');
          });
        });
      }
    }
    invalidate.current();
  }, [
    atoms,
    bonds,
    style,
    colorByCharge,
    showChargeValues,
    chargeMap,
    bondOrderMap,
    selectedIndices,
    dipoleVector,
    fragmentDipoles,
    dipoleStyle,
    atomDeviations,
    planeEquation,
    planarityStyle,
    unitCell,
    fragmentStyles,
    criticalPoints,
    aimBondPaths,
    scalarOverlay,
    aromaticRings,
    showSymbols,
    showIndices,
    labelScope,
    antiClip,
    showBondOrders,
    highlightedAtoms,
  ]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (vibArrowsGroupRef.current) {
      scene.remove(vibArrowsGroupRef.current);
      disposeObject(vibArrowsGroupRef.current);
      vibArrowsGroupRef.current = null;
    }
    if (!vibrationalMode || !vibShowVectors || vibAtomsRef.current.length === 0) return;
    const arrowGroup = buildVibrationalArrowsGroup({
      vibrationalMode,
      vibAmplitude,
      atomItems: vibAtomsRef.current,
    });
    scene.add(arrowGroup);
    vibArrowsGroupRef.current = arrowGroup;
    return () => {
      if (vibArrowsGroupRef.current === arrowGroup) {
        scene.remove(arrowGroup);
        disposeObject(arrowGroup);
        vibArrowsGroupRef.current = null;
      }
    };
  }, [vibrationalMode, vibShowVectors, vibAmplitude, atoms]);

  useEffect(() => {
    if (sceneRef.current) {
      sceneRef.current.background = new THREE.Color(canvasBg);
      invalidate.current();
    }
  }, [canvasBg]);

  useEffect(() => {
    if (controlsRef.current) {
      controlsRef.current.minDistance = antiClip
        ? Math.max(1.2, maxMolRadiusRef.current * 0.45)
        : 0.25;
    }
  }, [antiClip]);
}
