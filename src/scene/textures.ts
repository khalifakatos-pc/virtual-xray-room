import * as THREE from 'three';
import type { MachineParams } from '../types/lab';

function configureTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  isColor = true
): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = repeatX > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  texture.wrapT = repeatY > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.anisotropy = 4;
  if (isColor) {
    texture.colorSpace = THREE.SRGBColorSpace;
  }
  texture.needsUpdate = true;
  return texture;
}

/**
 * Ceramic hospital floor tiles with subtle grout lines and micro-speckle.
 */
export function createFloorTileTexture(): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d')!;

  ctx.fillStyle = '#c9d2db';
  ctx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#8e8e8e';
  rctx.fillRect(0, 0, size, size);

  const tiles = 4;
  const step = size / tiles;

  // Deterministic pseudo-random helper for stable textures across renders
  let seed = 4219;
  const rand = (): number => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let gx = 0; gx < tiles; gx++) {
    for (let gy = 0; gy < tiles; gy++) {
      const shade = Math.round(208 + (rand() - 0.5) * 14);
      const blueTint = shade + 6;
      const greenTint = shade + 3;
      ctx.fillStyle = `rgb(${shade}, ${greenTint}, ${blueTint})`;
      ctx.fillRect(gx * step + 2, gy * step + 2, step - 4, step - 4);

      const rough = Math.round(92 + (rand() - 0.5) * 26);
      rctx.fillStyle = `rgb(${rough}, ${rough}, ${rough})`;
      rctx.fillRect(gx * step + 2, gy * step + 2, step - 4, step - 4);
    }
  }

  // Subtle terrazzo-style clinical mineral flecks
  for (let i = 0; i < 650; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.7 + rand() * 1.4;
    const dark = rand() > 0.5;
    ctx.fillStyle = dark ? 'rgba(130, 145, 160, 0.16)' : 'rgba(248, 251, 255, 0.25)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Grout lines
  ctx.strokeStyle = '#9aa8b6';
  ctx.lineWidth = 3;
  rctx.strokeStyle = '#d4d4d4';
  rctx.lineWidth = 4;
  for (let i = 0; i <= tiles; i++) {
    const p = i * step;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();

    rctx.beginPath();
    rctx.moveTo(p, 0);
    rctx.lineTo(p, size);
    rctx.stroke();
    rctx.beginPath();
    rctx.moveTo(0, p);
    rctx.lineTo(size, p);
    rctx.stroke();
  }

  return {
    map: configureTexture(colorCanvas, 5, 4.5, true),
    roughnessMap: configureTexture(roughCanvas, 5, 4.5, false),
  };
}

/**
 * Matte architectural wall panel texture with faint vertical panel seams.
 */
export function createWallPanelTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#eef2f7');
  grad.addColorStop(0.62, '#e4eaf2');
  grad.addColorStop(0.625, '#cfd9e6');
  grad.addColorStop(1, '#d7e0ea');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Clean horizontal clinical accent stripe
  ctx.fillStyle = '#0ea5e9';
  ctx.fillRect(0, Math.round(h * 0.618), w, 6);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(0, Math.round(h * 0.618) + 8, w, 2);

  // Subtle vertical panel joints
  ctx.strokeStyle = 'rgba(100, 116, 139, 0.16)';
  ctx.lineWidth = 2;
  for (let x = 128; x < w; x += 128) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }

  return configureTexture(canvas, 3, 1, true);
}

/**
 * Metric centimeter ruler strip used along ceiling rails and vertical column.
 */
export function createRulerTexture(labelPrefix = 'cm'): THREE.CanvasTexture {
  const w = 1024;
  const h = 96;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#334155';
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 20px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  const totalUnits = 100;
  for (let i = 0; i <= totalUnits; i++) {
    const x = (i / totalUnits) * w;
    const isMajor = i % 10 === 0;
    const isMid = i % 5 === 0 && !isMajor;
    const tickH = isMajor ? 46 : isMid ? 30 : 18;
    ctx.lineWidth = isMajor ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(x, h);
    ctx.lineTo(x, h - tickH);
    ctx.stroke();
    if (isMajor && i > 0 && i < totalUnits) {
      ctx.fillText(`${i}`, x, 10);
    }
  }

  ctx.fillStyle = '#0284c7';
  ctx.font = 'bold 16px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(labelPrefix.toUpperCase(), 12, 12);

  return configureTexture(canvas, 2, 1, true);
}

/**
 * Radiation trefoil caution sign decal for the lead-lined room door.
 */
export function createRadiationSignTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 320;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Sign background
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  // Header strip
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(16, 16, w - 32, 46);
  ctx.fillStyle = '#facc15';
  ctx.font = 'bold 26px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CAUTION', w / 2, 40);

  // Trefoil icon
  const cx = w / 2;
  const cy = 152;
  ctx.fillStyle = '#0f172a';
  const innerR = 24;
  const outerR = 72;
  for (let k = 0; k < 3; k++) {
    const startAngle = (-Math.PI / 2) + k * ((Math.PI * 2) / 3) - Math.PI / 6;
    const endAngle = startAngle + Math.PI / 3;
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, startAngle, endAngle);
    ctx.arc(cx, cy, innerR, endAngle, startAngle, true);
    ctx.closePath();
    ctx.fill();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, 14, 0, Math.PI * 2);
  ctx.fill();

  // Footer text
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText('X-RAY', w / 2, 250);
  ctx.font = 'bold 19px sans-serif';
  ctx.fillText('RADIATION AREA', w / 2, 280);

  return configureTexture(canvas, 1, 1, true);
}

/**
 * Detector surface texture with crisp carbon-fiber weave, AEC sensors, and crosshair.
 */
export function createDetectorPlateTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, size, size);

  // Subtle diagonal carbon weave
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 2;
  for (let i = -size; i < size * 2; i += 12) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size, size);
    ctx.stroke();
  }

  // Outer active border
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
  ctx.lineWidth = 4;
  ctx.strokeRect(24, 24, size - 48, size - 48);

  // Concentric field framing ticks
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(86, 86, size - 172, size - 172);
  ctx.strokeRect(148, 148, size - 296, size - 296);

  // 3 AEC ion-chamber silhouettes
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.32)';
  ctx.lineWidth = 2;
  ctx.strokeRect(size * 0.24, size * 0.24, 62, 74);
  ctx.strokeRect(size * 0.76 - 62, size * 0.24, 62, 74);
  ctx.strokeRect(size / 2 - 31, size * 0.62, 62, 68);

  // Center crosshair
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.8)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(size / 2, 34);
  ctx.lineTo(size / 2, size - 34);
  ctx.moveTo(34, size / 2);
  ctx.lineTo(size - 34, size / 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(size / 2, size / 2, 16, 0, Math.PI * 2);
  ctx.stroke();

  return configureTexture(canvas, 1, 1, true);
}

/**
 * Dual glowing console monitor UI artwork for the operator booth.
 */
export function createConsoleMonitorTexture(variant: 'control' | 'image'): THREE.CanvasTexture {
  const w = 512;
  const h = 320;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#07111f';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#0f1f36';
  ctx.fillRect(0, 0, w, 34);
  ctx.fillStyle = '#22d3ee';
  ctx.fillRect(0, 32, w, 2);

  if (variant === 'control') {
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 16px monospace';
    ctx.fillText('DR ACQUISITION CONSOLE', 16, 22);

    const cards = [
      { x: 18, y: 54, label: 'kVp', val: '115', color: '#38bdf8' },
      { x: 178, y: 54, label: 'mAs', val: '3.2', color: '#22d3ee' },
      { x: 338, y: 54, label: 'SID', val: '180 cm', color: '#34d399' },
    ];
    for (const c of cards) {
      ctx.fillStyle = '#0d1b2d';
      ctx.fillRect(c.x, c.y, 152, 92);
      ctx.strokeStyle = c.color;
      ctx.lineWidth = 2;
      ctx.strokeRect(c.x, c.y, 152, 92);
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 15px monospace';
      ctx.fillText(c.label, c.x + 12, c.y + 24);
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 30px monospace';
      ctx.fillText(c.val, c.x + 12, c.y + 68);
    }

    // Simulated status bars
    ctx.fillStyle = '#0d1b2d';
    ctx.fillRect(18, 168, 472, 126);
    ctx.strokeStyle = '#1e3a5f';
    ctx.strokeRect(18, 168, 472, 126);
    const barColors = ['#0ea5e9', '#14b8a6', '#22c55e', '#38bdf8', '#f59e0b'];
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(36, 188 + i * 20, 420, 10);
      ctx.fillStyle = barColors[i];
      ctx.fillRect(36, 188 + i * 20, 140 + ((i * 67) % 240), 10);
    }
  } else {
    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 16px monospace';
    ctx.fillText('CHEST PA  |  EI 285', 16, 22);

    // Stylized silhouette radiograph thumbnail on the second monitor
    ctx.fillStyle = '#020617';
    ctx.fillRect(96, 48, 320, 256);
    const grad = ctx.createRadialGradient(256, 176, 10, 256, 176, 145);
    grad.addColorStop(0, 'rgba(203, 213, 225, 0.32)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(96, 48, 320, 256);

    // Spine
    ctx.fillStyle = 'rgba(226, 232, 240, 0.65)';
    ctx.fillRect(246, 62, 20, 220);

    // Lungs
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.beginPath();
    ctx.ellipse(202, 168, 42, 76, -0.1, 0, Math.PI * 2);
    ctx.ellipse(310, 168, 42, 76, 0.1, 0, Math.PI * 2);
    ctx.fill();

    // Rib lines
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.25)';
    ctx.lineWidth = 4;
    for (let r = 0; r < 7; r++) {
      const y = 108 + r * 20;
      ctx.beginPath();
      ctx.arc(256, y + 18, 92 - Math.abs(r - 3) * 4, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    }

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.strokeRect(96, 48, 320, 256);
  }

  return configureTexture(canvas, 1, 1, true);
}

/**
 * Dynamic canvas-rendered LCD digital readout badge mounted on the X-ray tube head.
 */
export interface TubeReadoutHandle {
  texture: THREE.CanvasTexture;
  update: (params: MachineParams) => void;
  dispose: () => void;
}

export function createTubeReadoutBadge(): TubeReadoutHandle {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const texture = configureTexture(canvas, 1, 1, true);

  let lastKey = '';

  const update = (params: MachineParams): void => {
    const key = [
      Math.round(params.sidCm),
      Math.round(params.angleCCDeg),
      Math.round(params.angleMLDeg),
      Math.round(params.kvp),
      params.mas.toFixed(1),
      Math.round(params.collimationWCm),
      Math.round(params.collimationHCm),
      params.station,
    ].join('|');

    if (key === lastKey) return;
    lastKey = key;

    // Dark bezel frame
    ctx.fillStyle = '#071322';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = '#0ea5e9';
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, w - 12, h - 12);

    // Top status bar
    ctx.fillStyle = '#0c2340';
    ctx.fillRect(10, 10, w - 20, 44);
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 22px monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(params.station === 'bucky' ? 'WALL BUCKY' : 'TABLE BUCKY', 24, 33);

    ctx.fillStyle = '#22d3ee';
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(params.kvp)} kVp  ${params.mas.toFixed(1)} mAs`, w - 24, 33);

    // Hero SID readout
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 22px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('SID', 28, 86);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 64px monospace';
    ctx.fillText(`${Math.round(params.sidCm)}`, 28, 138);
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 26px monospace';
    ctx.fillText('cm', 162, 150);

    // Angle readout
    const ccSign = params.angleCCDeg > 0 ? '+' : '';
    const mlSign = params.angleMLDeg > 0 ? '+' : '';
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 20px monospace';
    ctx.fillText('CC ANGLE', 278, 86);
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 34px monospace';
    ctx.fillText(`${ccSign}${Math.round(params.angleCCDeg)}°`, 278, 122);

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 20px monospace';
    ctx.fillText('ML ANGLE', 278, 162);
    ctx.fillStyle = '#34d399';
    ctx.font = 'bold 34px monospace';
    ctx.fillText(`${mlSign}${Math.round(params.angleMLDeg)}°`, 278, 198);

    // Collimation bar
    ctx.fillStyle = '#0c2340';
    ctx.fillRect(24, 186, 226, 46);
    ctx.strokeStyle = '#1e3a5f';
    ctx.lineWidth = 2;
    ctx.strokeRect(24, 186, 226, 46);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 24px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      `${Math.round(params.collimationWCm)} × ${Math.round(params.collimationHCm)} cm`,
      137,
      210
    );

    texture.needsUpdate = true;
  };

  return {
    texture,
    update,
    dispose: () => texture.dispose(),
  };
}
