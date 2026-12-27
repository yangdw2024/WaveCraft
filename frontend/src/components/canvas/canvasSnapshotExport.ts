import type React from 'react';
import * as THREE from 'three';
import type { ColorStops } from '../../utils/isosurfaceColoring';
import {
  drawPublicationColorbar,
  renderStandaloneColorbarPng,
  type PublicationBgMode,
  type SecondaryEspUnit,
} from '../../utils/publicationExport';
import { exportCanvasFigure, type ExportFigureFormat } from '../../utils/figureExport';
import type { DualIsosurfaceResult } from '../../types/quantum';

export function exportPublicationSnapshot(params: {
  rendererRef: React.RefObject<THREE.WebGLRenderer | null>;
  sceneRef: React.RefObject<THREE.Scene | null>;
  cameraRef: React.RefObject<THREE.PerspectiveCamera | null>;
  containerRef: React.RefObject<HTMLDivElement | null>;
  isosurface?: DualIsosurfaceResult | null;
  espPalette?: { mode: string; stops: ColorStops };
  espSecondaryUnit: SecondaryEspUnit;
  bgMode?: PublicationBgMode;
  scaleFactor?: number;
  includeColorbar?: boolean;
  format?: ExportFigureFormat;
}): void {
  const {
    rendererRef,
    sceneRef,
    cameraRef,
    containerRef,
    isosurface,
    espPalette,
    espSecondaryUnit,
    bgMode = 'dark',
    scaleFactor = 1,
    includeColorbar = false,
    format = 'png-600',
  } = params;
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    const container = containerRef.current;
    if (!renderer || !scene || !camera || !container) return;

    const origW = Math.max(container.clientWidth, 320);
    const origH = Math.max(container.clientHeight, 260);
    const origPixelRatio = renderer.getPixelRatio();
    const origBg = scene.background;

    // Temporarily hide selection rings and reset selection emissive highlights so exported figure is 100% pure
    const hiddenObjects: THREE.Object3D[] = [];
    const restoredEmissives: { mat: THREE.MeshStandardMaterial; intensity: number }[] = [];
    scene.traverse((obj) => {
      if (obj.userData?.isSelectionRing && obj.visible) {
        obj.visible = false;
        hiddenObjects.push(obj);
      }
      if (obj instanceof THREE.Mesh && obj.userData?.atomIndex !== undefined) {
        const mat = obj.material as THREE.MeshStandardMaterial;
        if (mat && mat.emissiveIntensity > 0) {
          restoredEmissives.push({ mat, intensity: mat.emissiveIntensity });
          mat.emissiveIntensity = 0;
        }
      }
    });

    if (bgMode === 'transparent') {
      scene.background = null;
      renderer.setClearColor(0x000000, 0);
    } else if (bgMode === 'white') {
      scene.background = new THREE.Color('#ffffff');
      renderer.setClearColor(0xffffff, 1);
    } else {
      scene.background = new THREE.Color('#070b12');
      renderer.setClearColor(0x070b12, 1);
    }

    const effectiveScale = Math.max(1, Math.min(4, scaleFactor));
    renderer.setPixelRatio(effectiveScale);
    renderer.setSize(origW, origH, false);
    renderer.render(scene, camera);

    const hasMappedScale =
      includeColorbar &&
      (isosurface?.color_scale === 'bwr' || isosurface?.color_scale === 'bgr');

    const renderW = renderer.domElement.width;
    const renderH = renderer.domElement.height;
    const footerH = hasMappedScale ? Math.round(135 * effectiveScale) : 0;
    const outCanvas = document.createElement('canvas');
    outCanvas.width = renderW;
    outCanvas.height = renderH + footerH;
    const ctx = outCanvas.getContext('2d');
    if (ctx) {
      if (bgMode === 'white') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);
      } else if (bgMode === 'dark') {
        ctx.fillStyle = '#070b12';
        ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);
      }
      ctx.drawImage(renderer.domElement, 0, 0);
      if (hasMappedScale) {
        const barW = Math.round(renderW * 0.64);
        const barX = Math.round((renderW - barW) / 2);
        const barH = Math.round(22 * effectiveScale);
        const barY = renderH + Math.round((footerH - barH) / 2);
        const [minAu, maxAu] = isosurface?.color_range ??
          (isosurface?.color_scale === 'bwr' ? [-0.042, 0.028] : [-0.05, 0.05]);
        drawPublicationColorbar(ctx, {
          x: barX,
          y: barY,
          width: barW,
          barHeight: barH,
          minAu,
          maxAu,
          colorScale: isosurface?.color_scale === 'bwr' ? 'bwr' : 'bgr',
          stops: espPalette?.stops,
          secondaryUnit: espSecondaryUnit,
          darkText: bgMode !== 'dark',
          scaleFactor: effectiveScale,
        });
      }
    }

    // Restore interactive viewport seamlessly
    scene.background = origBg;
    renderer.setClearColor(0x070b12, 1);
    renderer.setPixelRatio(origPixelRatio);
    renderer.setSize(origW, origH, false);
    for (const obj of hiddenObjects) obj.visible = true;
    for (const item of restoredEmissives) item.mat.emissiveIntensity = item.intensity;
    renderer.render(scene, camera);

    const suffix =
      bgMode === 'transparent'
        ? `pub_${effectiveScale}x_transparent`
        : bgMode === 'white'
          ? `pub_${effectiveScale}x_white`
          : `view_${effectiveScale}x`;
    exportCanvasFigure(outCanvas, `wavecraft_3d_${suffix}`, format, bgMode === 'transparent');

}

export function exportStandaloneEspColorbar(params: {
  isosurface?: DualIsosurfaceResult | null;
  espSecondaryUnit: SecondaryEspUnit;
  pubBgMode: PublicationBgMode;
  espPalette?: { mode: string; stops: ColorStops };
}): void {
  const { isosurface, espSecondaryUnit, pubBgMode, espPalette } = params;
  const scaleType: 'bwr' | 'bgr' = isosurface?.color_scale === 'bgr' ? 'bgr' : 'bwr';
  const [minAu, maxAu] =
    isosurface?.color_range ?? (scaleType === 'bwr' ? [-0.042, 0.028] : [-0.04, 0.02]);
  const url = renderStandaloneColorbarPng(
    minAu,
    maxAu,
    scaleType,
    espSecondaryUnit,
    pubBgMode,
    espPalette?.stops,
  );
  if (!url) return;
  const a = document.createElement('a');
  a.href = url;
  a.download = `wavecraft_${scaleType}_colorbar_kcal_${espSecondaryUnit.replace(/\./g, '')}.png`;
  a.click();
}
