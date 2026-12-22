import * as THREE from 'three';

/**
 * Renders a crisp pill-shaped atom label sprite (symbol, index, optional charge).
 * Returns null if no label content is enabled or 2D canvas context is unavailable.
 */
export function createAtomLabelSprite(
  symbol: string,
  index: number,
  showSymbol: boolean,
  showIndex: boolean,
  chargeText?: string,
  isSelected: boolean = false
): THREE.Sprite | null {
  if (!showSymbol && !showIndex && !chargeText) {
    return null;
  }

  const canvas = document.createElement('canvas');
  const dpr = 3;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }

  const symbolFont = '700 20px "Segoe UI", system-ui, -apple-system, Arial, sans-serif';
  const indexFont = '600 16px "Segoe UI", system-ui, -apple-system, Arial, sans-serif';
  const chargeFont = '500 13px "Segoe UI", system-ui, -apple-system, Arial, sans-serif';

  let symW = 0;
  if (showSymbol) {
    ctx.font = symbolFont;
    symW = Math.ceil(ctx.measureText(symbol).width);
  }

  const indexStr = showSymbol ? `${index}` : `#${index}`;
  let idxW = 0;
  if (showIndex) {
    ctx.font = indexFont;
    idxW = Math.ceil(ctx.measureText(indexStr).width);
  }

  let chgW = 0;
  if (chargeText) {
    ctx.font = chargeFont;
    chgW = Math.ceil(ctx.measureText(chargeText).width) + 4;
  }

  const padX = 7;
  const spacing = showSymbol && showIndex ? 3 : 0;
  const w = symW + spacing + idxW + chgW + padX * 2;
  const h = 26;

  canvas.width = w * dpr;
  canvas.height = h * dpr;
  ctx.scale(dpr, dpr);

  const r = 6;
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(w - r, 0);
  ctx.quadraticCurveTo(w, 0, w, r);
  ctx.lineTo(w, h - r);
  ctx.quadraticCurveTo(w, h, w - r, h);
  ctx.lineTo(r, h);
  ctx.quadraticCurveTo(0, h, 0, h - r);
  ctx.lineTo(0, r);
  ctx.quadraticCurveTo(0, 0, r, 0);
  ctx.closePath();

  ctx.fillStyle = isSelected ? 'rgba(8, 47, 73, 0.94)' : 'rgba(10, 16, 30, 0.90)';
  ctx.fill();
  ctx.strokeStyle = isSelected ? '#38bdf8' : 'rgba(148, 163, 184, 0.55)';
  ctx.lineWidth = isSelected ? 1.8 : 1.0;
  ctx.stroke();

  ctx.textBaseline = 'middle';
  let curX = padX;

  if (showSymbol) {
    ctx.font = symbolFont;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(symbol, curX, h / 2);
    curX += symW + spacing;
  }

  if (showIndex) {
    ctx.font = indexFont;
    ctx.textAlign = 'left';
    ctx.fillStyle = isSelected ? '#bae6fd' : '#38bdf8';
    ctx.fillText(indexStr, curX, h / 2);
    curX += idxW;
  }

  if (chargeText) {
    curX += 4;
    ctx.font = chargeFont;
    ctx.fillStyle = chargeText.startsWith('+')
      ? '#4ade80'
      : chargeText.startsWith('-')
        ? '#f87171'
        : '#cbd5e1';
    ctx.fillText(chargeText, curX, h / 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;

  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.renderOrder = 40;
  const worldH = 0.22;
  sprite.scale.set(worldH * (w / h), worldH, 1);
  sprite.userData = { atomIndex: index, isAtomLabel: true };
  return sprite;
}

/**
 * Renders a floating badge sprite used for measurement labels, critical points, and dipole readouts.
 */
export function makeTextBadgeSprite(text: string, bgHex: string, fgHex?: string): THREE.Sprite {
  const autoFg = (() => {
    if (fgHex) return fgHex;
    const hex = bgHex.replace('#', '');
    if (hex.length === 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
        const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        return lum > 0.58 ? '#0b1220' : '#ffffff';
      }
    }
    return '#ffffff';
  })();
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const font = 'bold 28px Arial, Helvetica, sans-serif';
    ctx.font = font;
    const tw = ctx.measureText(text).width;
    canvas.width = Math.max(120, Math.ceil(tw + 32));
    canvas.height = 48;
    ctx.font = font;
    ctx.fillStyle = bgHex;
    ctx.beginPath();
    ctx.roundRect(2, 2, canvas.width - 4, canvas.height - 4, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = autoFg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true });
  const sp = new THREE.Sprite(mat);
  sp.renderOrder = 10;
  sp.scale.set((Math.max(canvas.width, 1) / 48) * 0.55, 0.55, 1);
  return sp;
}
