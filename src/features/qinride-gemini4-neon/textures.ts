import * as THREE from 'three';
import type { PbrTextureSet, TextureBundle } from './types.ts';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not create 2D canvas context');
  }
  return [canvas, ctx];
}

function makeNoiseTile(size: number, seed: number, contrast = 1.0): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const rng = mulberry32(seed);

  // Build coarse tileable octaves directly so tiling is seamless
  const grid1 = new Float32Array(16 * 16);
  const grid2 = new Float32Array(32 * 32);
  const grid3 = new Float32Array(64 * 64);
  for (let i = 0; i < grid1.length; i++) grid1[i] = rng();
  for (let i = 0; i < grid2.length; i++) grid2[i] = rng();
  for (let i = 0; i < grid3.length; i++) grid3[i] = rng();

  const sampleBilinear = (grid: Float32Array, gSize: number, u: number, v: number): number => {
    const x = u * gSize;
    const y = v * gSize;
    const x0 = Math.floor(x) % gSize;
    const y0 = Math.floor(y) % gSize;
    const x1 = (x0 + 1) % gSize;
    const y1 = (y0 + 1) % gSize;
    const fx = x - Math.floor(x);
    const fy = y - Math.floor(y);
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const v00 = grid[y0 * gSize + x0];
    const v10 = grid[y0 * gSize + x1];
    const v01 = grid[y1 * gSize + x0];
    const v11 = grid[y1 * gSize + x1];
    const top = v00 + (v10 - v00) * sx;
    const bot = v01 + (v11 - v01) * sx;
    return top + (bot - top) * sy;
  };

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n =
        sampleBilinear(grid1, 16, u, v) * 0.52 +
        sampleBilinear(grid2, 32, u, v) * 0.30 +
        sampleBilinear(grid3, 64, u, v) * 0.14 +
        rng() * 0.04;
      const val = Math.max(0, Math.min(255, Math.round(((n - 0.5) * contrast + 0.5) * 255)));
      const idx = (y * size + x) * 4;
      data[idx] = val;
      data[idx + 1] = val;
      data[idx + 2] = val;
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

export function heightToNormalTexture(
  heightCanvas: HTMLCanvasElement,
  strength = 2.5,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const srcCtx = heightCanvas.getContext('2d')!;
  const src = srcCtx.getImageData(0, 0, w, h).data;

  const [outCanvas, outCtx] = makeCanvas(w, h);
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;

  const luma = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    luma[i] = (src[o] * 0.3 + src[o + 1] * 0.59 + src[o + 2] * 0.11) / 255;
  }

  for (let y = 0; y < h; y++) {
    const ym = (y - 1 + h) % h;
    const yp = (y + 1) % h;
    for (let x = 0; x < w; x++) {
      const xm = (x - 1 + w) % w;
      const xp = (x + 1) % w;

      const tl = luma[ym * w + xm];
      const t = luma[ym * w + x];
      const tr = luma[ym * w + xp];
      const l = luma[y * w + xm];
      const r = luma[y * w + xp];
      const bl = luma[yp * w + xm];
      const b = luma[yp * w + x];
      const br = luma[yp * w + xp];

      const dx = tr + 2 * r + br - (tl + 2 * l + bl);
      const dy = bl + 2 * b + br - (tl + 2 * t + tr);

      let nx = -dx * strength;
      let ny = dy * strength; // flipped Y for OpenGL/Three tangent-space normal
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return configureTexture(outCanvas, { color: false, repeatX, repeatY });
}

function configureTexture(
  canvas: HTMLCanvasElement,
  opts: {
    color?: boolean;
    repeatX?: number;
    repeatY?: number;
    wrap?: THREE.Wrapping;
    anisotropy?: number;
  } = {}
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = opts.color !== false ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  const wrap = opts.wrap ?? THREE.RepeatWrapping;
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  if (opts.repeatX !== undefined || opts.repeatY !== undefined) {
    tex.repeat.set(opts.repeatX ?? 1, opts.repeatY ?? 1);
  }
  tex.anisotropy = opts.anisotropy ?? 8;
  tex.needsUpdate = true;
  return tex;
}

function uvToCanvas(u: number, v: number, w: number, h: number): [number, number] {
  return [u * w, (1 - v) * h];
}

function drawCloudScroll(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  color: string,
  lineWidth = 2.5
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-26, 4);
  ctx.bezierCurveTo(-18, -12, -2, -14, 6, -2);
  ctx.bezierCurveTo(14, 10, 26, 4, 24, -6);
  ctx.bezierCurveTo(22, -14, 12, -12, 14, -4);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-14, 5);
  ctx.bezierCurveTo(-24, 12, -32, 4, -26, -4);
  ctx.stroke();
  ctx.restore();
}

function drawThunderFretBorder(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  step: number,
  color: string,
  lineWidth: number
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'square';

  const drawSegmentStrip = (sx: number, sy: number, count: number, horizontal: boolean) => {
    for (let i = 0; i < count; i++) {
      ctx.save();
      if (horizontal) {
        ctx.translate(sx + i * step, sy);
      } else {
        ctx.translate(sx, sy + i * step);
        ctx.rotate(Math.PI * 0.5);
      }
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(step * 0.85, 0);
      ctx.lineTo(step * 0.85, step * 0.55);
      ctx.lineTo(step * 0.25, step * 0.55);
      ctx.lineTo(step * 0.25, step * 0.24);
      ctx.lineTo(step * 0.58, step * 0.24);
      ctx.stroke();
      ctx.restore();
    }
  };

  const countX = Math.max(1, Math.floor(w / step));
  const countY = Math.max(1, Math.floor(h / step));
  drawSegmentStrip(x, y, countX, true);
  drawSegmentStrip(x, y + h - step * 0.55, countX, true);
  drawSegmentStrip(x + step * 0.55, y, countY, false);
  drawSegmentStrip(x + w, y, countY, false);
  ctx.restore();
}

function drawQinDragonMotif(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  goldColor: string,
  accentColor: string
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Sinuous S-curved winged Qin Imperial Dragon (蟠螭龙)
  ctx.strokeStyle = goldColor;
  ctx.lineWidth = radius * 0.13;
  ctx.beginPath();
  ctx.moveTo(-radius * 0.68, -radius * 0.28);
  ctx.bezierCurveTo(-radius * 0.42, -radius * 0.72, -radius * 0.05, -radius * 0.15, radius * 0.14, -radius * 0.42);
  ctx.bezierCurveTo(radius * 0.48, -radius * 0.76, radius * 0.78, -radius * 0.12, radius * 0.42, radius * 0.26);
  ctx.bezierCurveTo(radius * 0.12, radius * 0.56, -radius * 0.35, radius * 0.28, -radius * 0.58, radius * 0.62);
  ctx.bezierCurveTo(-radius * 0.72, radius * 0.78, -radius * 0.48, radius * 0.92, -radius * 0.28, radius * 0.76);
  ctx.stroke();

  // Inner dragon dorsal scale ridge
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = radius * 0.04;
  ctx.setLineDash([radius * 0.08, radius * 0.07]);
  ctx.stroke();
  ctx.setLineDash([]);

  // Crested snout, horns, whiskers & four-clawed limbs
  ctx.strokeStyle = goldColor;
  ctx.lineWidth = radius * 0.065;
  ctx.beginPath();
  // Head jaw & brow crest
  ctx.moveTo(-radius * 0.68, -radius * 0.28);
  ctx.lineTo(-radius * 0.88, -radius * 0.36);
  ctx.moveTo(-radius * 0.68, -radius * 0.22);
  ctx.lineTo(-radius * 0.84, -radius * 0.16);
  // Sweeping horn & whisker
  ctx.moveTo(-radius * 0.62, -radius * 0.34);
  ctx.quadraticCurveTo(-radius * 0.72, -radius * 0.62, -radius * 0.46, -radius * 0.72);
  // Front & rear legs with 3 claws
  ctx.moveTo(-radius * 0.06, -radius * 0.28);
  ctx.lineTo(-radius * 0.24, radius * 0.02);
  ctx.lineTo(-radius * 0.38, -0.02 * radius);
  ctx.moveTo(radius * 0.34, 0.28 * radius);
  ctx.lineTo(radius * 0.58, 0.48 * radius);
  ctx.lineTo(radius * 0.48, 0.62 * radius);
  ctx.stroke();

  // Eye dot
  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.arc(-radius * 0.72, -radius * 0.29, radius * 0.048, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawTwelveSymbolMedallion(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  symbolIndex: number,
  gold: string,
  crimson: string,
  jade: string
): void {
  ctx.save();
  ctx.translate(cx, cy);

  // Outer fret ring
  ctx.strokeStyle = gold;
  ctx.lineWidth = r * 0.08;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = crimson;
  ctx.lineWidth = r * 0.035;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = gold;
  ctx.strokeStyle = gold;
  ctx.lineWidth = r * 0.06;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (symbolIndex % 12) {
    case 0: // Sun (Three-legged crow disk)
      ctx.fillStyle = crimson;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.48, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = gold;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.26, r * 0.14, -0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-r * 0.35, -r * 0.18);
      ctx.lineTo(r * 0.35, r * 0.12);
      ctx.stroke();
      break;
    case 1: // Moon (Jade disk & crescent)
      ctx.fillStyle = jade;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.48, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = gold;
      ctx.beginPath();
      ctx.arc(-r * 0.1, -r * 0.05, r * 0.22, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 2: // Three Stars Constellation
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.arc(i * r * 0.36, -Math.abs(i) * r * 0.14, r * 0.12, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.beginPath();
      ctx.moveTo(-r * 0.36, -r * 0.14);
      ctx.lineTo(0, 0);
      ctx.lineTo(r * 0.36, -r * 0.14);
      ctx.stroke();
      break;
    case 3: // Mountain peaks (Five peaks)
      ctx.beginPath();
      ctx.moveTo(-r * 0.56, r * 0.32);
      ctx.lineTo(-r * 0.35, -r * 0.08);
      ctx.lineTo(-r * 0.18, r * 0.12);
      ctx.lineTo(0, -r * 0.42);
      ctx.lineTo(r * 0.18, r * 0.12);
      ctx.lineTo(r * 0.35, -r * 0.08);
      ctx.lineTo(r * 0.56, r * 0.32);
      ctx.closePath();
      ctx.fill();
      break;
    case 4: // Coiled Qin Dragon
      drawQinDragonMotif(ctx, 0, 0, r * 0.62, gold, crimson);
      break;
    case 5: // Imperial Pheasant (HuaChong)
      ctx.beginPath();
      ctx.moveTo(-r * 0.42, r * 0.22);
      ctx.quadraticCurveTo(0, -r * 0.45, r * 0.45, -r * 0.12);
      ctx.quadraticCurveTo(0, r * 0.15, -r * 0.42, r * 0.22);
      ctx.fill();
      ctx.strokeStyle = crimson;
      ctx.beginPath();
      ctx.moveTo(-r * 0.2, 0);
      ctx.lineTo(-r * 0.52, r * 0.42);
      ctx.stroke();
      break;
    case 6: // Ritual Goblets (ZongYi)
      for (const sx of [-r * 0.25, r * 0.25]) {
        ctx.fillRect(sx - r * 0.13, -r * 0.22, r * 0.26, r * 0.36);
        ctx.fillRect(sx - r * 0.05, r * 0.14, r * 0.10, r * 0.16);
        ctx.fillRect(sx - r * 0.15, r * 0.28, r * 0.30, r * 0.07);
      }
      break;
    case 7: // Water Weeds (Zao)
      ctx.strokeStyle = jade;
      for (const sx of [-r * 0.24, 0, r * 0.24]) {
        ctx.beginPath();
        ctx.moveTo(sx, r * 0.42);
        ctx.bezierCurveTo(sx - r * 0.14, r * 0.1, sx + r * 0.14, -r * 0.15, sx, -r * 0.42);
        ctx.stroke();
      }
      break;
    case 8: // Sacred Flame (Huo)
      ctx.fillStyle = crimson;
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.52);
      ctx.bezierCurveTo(r * 0.45, -r * 0.1, r * 0.35, r * 0.42, 0, r * 0.45);
      ctx.bezierCurveTo(-r * 0.35, r * 0.42, -r * 0.45, -r * 0.1, 0, -r * 0.52);
      ctx.fill();
      ctx.fillStyle = gold;
      ctx.beginPath();
      ctx.arc(0, r * 0.14, r * 0.16, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 9: // Rice Grains (FenMi)
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const dist = i === 0 ? 0 : r * 0.3;
        ctx.beginPath();
        ctx.ellipse(Math.cos(a) * dist, Math.sin(a) * dist, r * 0.11, r * 0.06, a, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    case 10: // Battle Axe (Fu)
      ctx.beginPath();
      ctx.moveTo(-r * 0.12, -r * 0.45);
      ctx.lineTo(r * 0.38, -r * 0.32);
      ctx.quadraticCurveTo(r * 0.46, 0, r * 0.38, r * 0.32);
      ctx.lineTo(-r * 0.12, r * 0.18);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(-r * 0.22, -r * 0.48, r * 0.10, r * 0.96);
      break;
    default: // Symmetry Bow (Fu)
      ctx.lineWidth = r * 0.08;
      ctx.beginPath();
      ctx.moveTo(-r * 0.15, -r * 0.35);
      ctx.lineTo(-r * 0.42, -r * 0.35);
      ctx.lineTo(-r * 0.42, r * 0.35);
      ctx.lineTo(-r * 0.15, r * 0.35);
      ctx.moveTo(r * 0.15, -r * 0.35);
      ctx.lineTo(r * 0.42, -r * 0.35);
      ctx.lineTo(r * 0.42, r * 0.35);
      ctx.lineTo(r * 0.15, r * 0.35);
      ctx.stroke();
      break;
  }

  ctx.restore();
}

function buildSkinPBR(noiseTile: HTMLCanvasElement): PbrTextureSet {
  const size = 1024;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [heightC, hCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  // Dignified authoritative East Asian ivory-ochre complexion (no over-flushed pink)
  aCtx.fillStyle = '#dbb089';
  aCtx.fillRect(0, 0, size, size);

  // Subtle organic skin mottling
  aCtx.globalAlpha = 0.07;
  aCtx.drawImage(noiseTile, 0, 0, size, size);
  aCtx.globalAlpha = 1;

  // Height & roughness base
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);
  hCtx.globalAlpha = 0.15;
  hCtx.drawImage(noiseTile, 0, 0, size, size);
  hCtx.globalAlpha = 1;

  rCtx.fillStyle = '#8a8a8a'; // ~0.54 roughness
  rCtx.fillRect(0, 0, size, size);

  // Gentle restrained blood-flow warmth on cheeks, nose bridge & ears
  const addBlush = (u: number, v: number, rx: number, ry: number, color: string, alpha: number) => {
    const [cx, cy] = uvToCanvas(u, v, size, size);
    const grad = aCtx.createRadialGradient(cx, cy, 4, cx, cy, Math.max(rx, ry));
    grad.addColorStop(0, color);
    grad.addColorStop(1, 'rgba(219,176,137,0)');
    aCtx.save();
    aCtx.globalAlpha = alpha;
    aCtx.translate(cx, cy);
    aCtx.scale(1, ry / rx);
    aCtx.fillStyle = grad;
    aCtx.beginPath();
    aCtx.arc(0, 0, rx, 0, Math.PI * 2);
    aCtx.fill();
    aCtx.restore();
  };

  addBlush(0.39, 0.44, 62, 46, '#c48368', 0.14);
  addBlush(0.61, 0.44, 62, 46, '#c48368', 0.14);
  addBlush(0.50, 0.46, 32, 54, '#c7886b', 0.13);
  addBlush(0.24, 0.48, 40, 48, '#be7f65', 0.12);
  addBlush(0.76, 0.48, 40, 48, '#be7f65', 0.12);

  // Soft natural orbital shading (not overly dark/sunken)
  addBlush(0.432, 0.535, 34, 20, '#9e725a', 0.18);
  addBlush(0.568, 0.535, 34, 20, '#9e725a', 0.18);

  // Full dark Qin hair coverage on crown, occiput & temples behind ears (v > 0.46 on sides/back)
  const hairGrad = aCtx.createLinearGradient(0, 0, 0, size * 0.36);
  hairGrad.addColorStop(0, '#1e1918');
  hairGrad.addColorStop(0.72, 'rgba(30,25,24,0.92)');
  hairGrad.addColorStop(1, 'rgba(219,176,137,0)');
  aCtx.fillStyle = hairGrad;
  aCtx.fillRect(0, 0, size, size * 0.36);

  // Side & rear hair sweep above/behind ears (u < 0.33 and u > 0.67, v > 0.44)
  const sideHairGrad = aCtx.createLinearGradient(0, size * 0.28, 0, size * 0.58);
  sideHairGrad.addColorStop(0, 'rgba(30,25,24,0.96)');
  sideHairGrad.addColorStop(0.75, 'rgba(30,25,24,0.88)');
  sideHairGrad.addColorStop(1, 'rgba(219,176,137,0)');
  aCtx.fillStyle = sideHairGrad;
  aCtx.fillRect(0, size * 0.28, size * 0.31, size * 0.30);
  aCtx.fillRect(size * 0.69, size * 0.28, size * 0.31, size * 0.30);
  addBlush(0.32, 0.56, 44, 62, '#241e1c', 0.85);
  addBlush(0.68, 0.56, 44, 62, '#241e1c', 0.85);

  // T-zone smoother specular roughness (forehead & nose bridge)
  const drawRoughPatch = (u: number, v: number, r: number, val: string, alpha: number) => {
    const [cx, cy] = uvToCanvas(u, v, size, size);
    const g = rCtx.createRadialGradient(cx, cy, 4, cx, cy, r);
    g.addColorStop(0, val);
    g.addColorStop(1, 'rgba(138,138,138,0)');
    rCtx.save();
    rCtx.globalAlpha = alpha;
    rCtx.fillStyle = g;
    rCtx.beginPath();
    rCtx.arc(cx, cy, r, 0, Math.PI * 2);
    rCtx.fill();
    rCtx.restore();
  };
  drawRoughPatch(0.50, 0.62, 110, '#626262', 0.7);
  drawRoughPatch(0.50, 0.46, 55, '#585858', 0.75);
  drawRoughPatch(0.50, 0.345, 42, '#444444', 0.85); // glossy lips

  // Glabellar stern frown lines (川字纹) & crow's feet
  const [gX, gY] = uvToCanvas(0.5, 0.58, size, size);
  for (const offset of [-10, 0, 10]) {
    aCtx.strokeStyle = 'rgba(116, 76, 56, 0.38)';
    aCtx.lineWidth = 2.8;
    aCtx.beginPath();
    aCtx.moveTo(gX + offset, gY - 15);
    aCtx.lineTo(gX + offset * 0.9, gY + 13);
    aCtx.stroke();

    hCtx.strokeStyle = '#525252';
    hCtx.lineWidth = 2.8;
    hCtx.beginPath();
    hCtx.moveTo(gX + offset, gY - 15);
    hCtx.lineTo(gX + offset * 0.9, gY + 13);
    hCtx.stroke();
  }

  // Crow's feet
  for (const side of [-1, 1]) {
    const [ex, ey] = uvToCanvas(0.5 + side * 0.112, 0.53, size, size);
    aCtx.strokeStyle = 'rgba(116, 76, 56, 0.30)';
    hCtx.strokeStyle = '#606060';
    aCtx.lineWidth = 1.8;
    hCtx.lineWidth = 1.8;
    for (let k = -1; k <= 1; k++) {
      aCtx.beginPath();
      aCtx.moveTo(ex, ey + k * 4);
      aCtx.lineTo(ex + side * 16, ey + k * 9);
      aCtx.stroke();
      hCtx.beginPath();
      hCtx.moveTo(ex, ey + k * 4);
      hCtx.lineTo(ex + side * 16, ey + k * 9);
      hCtx.stroke();
    }
  }

  // Restrained natural warm lip tint aligned to u in [0.45..0.55], v in [0.33..0.37]
  const [lx, ly] = uvToCanvas(0.5, 0.35, size, size);
  aCtx.save();
  aCtx.fillStyle = '#a86558';
  aCtx.globalAlpha = 0.52;
  aCtx.beginPath();
  aCtx.moveTo(lx - 44, ly + 2);
  aCtx.bezierCurveTo(lx - 21, ly - 14, lx - 6, ly - 11, lx, ly - 7);
  aCtx.bezierCurveTo(lx + 6, ly - 11, lx + 21, ly - 14, lx + 44, ly + 2);
  aCtx.bezierCurveTo(lx + 22, ly + 17, lx - 22, ly + 17, lx - 44, ly + 2);
  aCtx.fill();
  // Lip parting crease
  aCtx.strokeStyle = 'rgba(68, 34, 28, 0.65)';
  aCtx.lineWidth = 2.6;
  aCtx.beginPath();
  aCtx.moveTo(lx - 42, ly + 1);
  aCtx.quadraticCurveTo(lx, ly + 4, lx + 42, ly + 1);
  aCtx.stroke();
  aCtx.restore();

  // Nostril underside darkening
  for (const s of [-1, 1]) {
    addBlush(0.5 + s * 0.022, 0.422, 12, 8, '#663c2e', 0.56);
  }

  // Subtle charcoal-brown beard-root & sideburn shadow
  addBlush(0.5, 0.255, 80, 44, '#5e4c42', 0.16);
  addBlush(0.5, 0.378, 52, 14, '#5c4b41', 0.14);

  // Fine skin pores across face
  const rng = mulberry32(4109);
  hCtx.fillStyle = 'rgba(92,92,92,0.42)';
  aCtx.fillStyle = 'rgba(130,86,62,0.09)';
  for (let i = 0; i < 3600; i++) {
    const px = (0.25 + rng() * 0.5) * size;
    const py = (0.30 + rng() * 0.44) * size;
    const pr = 0.7 + rng() * 1.0;
    hCtx.fillRect(px, py, pr, pr);
    if (i % 3 === 0) aCtx.fillRect(px, py, pr, pr);
  }

  return {
    map: configureTexture(albedoC, { color: true, wrap: THREE.ClampToEdgeWrapping }),
    normalMap: heightToNormalTexture(heightC, 1.4, 1, 1),
    roughnessMap: configureTexture(roughC, { color: false, wrap: THREE.ClampToEdgeWrapping }),
  };
}

function buildIrisTexture(): THREE.CanvasTexture {
  const size = 512;
  const [c, ctx] = makeCanvas(size, size);
  const cx = size * 0.5;
  const cy = size * 0.5;

  // Crisp off-white sclera
  const scleraGrad = ctx.createRadialGradient(cx, cy, size * 0.18, cx, cy, size * 0.5);
  scleraGrad.addColorStop(0, '#fcfaf6');
  scleraGrad.addColorStop(0.75, '#f2ebe3');
  scleraGrad.addColorStop(1, '#d8c9bd');
  ctx.fillStyle = scleraGrad;
  ctx.fillRect(0, 0, size, size);

  // Faint scleral micro-veins around outer periphery
  const rng = mulberry32(8831);
  ctx.strokeStyle = 'rgba(175, 76, 72, 0.16)';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 24; i++) {
    const a = rng() * Math.PI * 2;
    const r0 = size * (0.26 + rng() * 0.08);
    const r1 = size * 0.48;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.quadraticCurveTo(
      cx + Math.cos(a + 0.15) * ((r0 + r1) * 0.5),
      cy + Math.sin(a + 0.15) * ((r0 + r1) * 0.5),
      cx + Math.cos(a - 0.05) * r1,
      cy + Math.sin(a - 0.05) * r1
    );
    ctx.stroke();
  }

  // Iris body (slightly larger rich espresso-amber iris so gaze reads strongly)
  const irisR = size * 0.255;
  const irisBase = ctx.createRadialGradient(cx, cy, irisR * 0.35, cx, cy, irisR);
  irisBase.addColorStop(0, '#7c451b');
  irisBase.addColorStop(0.55, '#47250e');
  irisBase.addColorStop(0.88, '#291306');
  irisBase.addColorStop(1, '#150a04');
  ctx.fillStyle = irisBase;
  ctx.beginPath();
  ctx.arc(cx, cy, irisR, 0, Math.PI * 2);
  ctx.fill();

  // Radial espresso-amber fibers
  for (let i = 0; i < 140; i++) {
    const a = (i / 140) * Math.PI * 2 + (rng() - 0.5) * 0.03;
    const rIn = irisR * (0.36 + rng() * 0.08);
    const rOut = irisR * (0.86 + rng() * 0.08);
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(176, 114, 52, 0.38)' : 'rgba(42, 18, 6, 0.45)';
    ctx.lineWidth = 1.2 + rng() * 1.1;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * rIn, cy + Math.sin(a) * rIn);
    ctx.lineTo(cx + Math.cos(a + (rng() - 0.5) * 0.04) * rOut, cy + Math.sin(a + (rng() - 0.5) * 0.04) * rOut);
    ctx.stroke();
  }

  // Dark limbal ring
  ctx.strokeStyle = '#120b08';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(cx, cy, irisR * 0.96, 0, Math.PI * 2);
  ctx.stroke();

  // Jet-black pupil + crisp realistic specular catchlight glint
  ctx.fillStyle = '#060506';
  ctx.beginPath();
  ctx.arc(cx, cy, irisR * 0.40, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(255, 252, 245, 0.92)';
  ctx.beginPath();
  ctx.arc(cx - irisR * 0.22, cy - irisR * 0.24, irisR * 0.13, 0, Math.PI * 2);
  ctx.fill();

  return configureTexture(c, { color: true, wrap: THREE.ClampToEdgeWrapping });
}

function buildImperialRobePBR(): PbrTextureSet {
  const size = 2048;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [heightC, hCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const [metalC, mCtx] = makeCanvas(size, size);

  // Obsidian silk ground (尚黑)
  const bg = aCtx.createLinearGradient(0, 0, 0, size);
  bg.addColorStop(0, '#0c0d13');
  bg.addColorStop(0.55, '#12131c');
  bg.addColorStop(1, '#09090e');
  aCtx.fillStyle = bg;
  aCtx.fillRect(0, 0, size, size);

  hCtx.fillStyle = '#707070';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#a0a0a0'; // matte-sheen silk (~0.63)
  rCtx.fillRect(0, 0, size, size);
  mCtx.fillStyle = '#0f0f0f';
  mCtx.fillRect(0, 0, size, size);

  // Diagonal silk twill grain tile
  const [twillC, tCtx] = makeCanvas(16, 16);
  tCtx.fillStyle = '#727272';
  tCtx.fillRect(0, 0, 16, 16);
  tCtx.strokeStyle = '#929292';
  tCtx.lineWidth = 2;
  for (let i = -16; i < 32; i += 4) {
    tCtx.beginPath();
    tCtx.moveTo(i, 0);
    tCtx.lineTo(i + 16, 16);
    tCtx.stroke();
  }
  const twillPat = hCtx.createPattern(twillC, 'repeat');
  if (twillPat) {
    hCtx.globalAlpha = 0.45;
    hCtx.fillStyle = twillPat;
    hCtx.fillRect(0, 0, size, size);
    hCtx.globalAlpha = 1;
  }

  // Subtle woven dark-indigo PanChi brocade watermark on silk
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const cx = (col + (row % 2) * 0.5) * (size / 8);
      const cy = row * (size / 9) + 120;
      drawQinDragonMotif(aCtx, cx, cy, 88, 'rgba(34, 38, 56, 0.55)', 'rgba(65, 55, 40, 0.45)');
      drawQinDragonMotif(hCtx, cx, cy, 88, '#969696', '#b0b0b0');
    }
  }

  // Gold Cloud-Thunder fret bands across chest & shoulders
  drawThunderFretBorder(aCtx, 36, 40, size - 72, size - 430, 56, '#d9ab47', 6);
  drawThunderFretBorder(hCtx, 36, 40, size - 72, size - 430, 56, '#e2e2e2', 6);
  drawThunderFretBorder(rCtx, 36, 40, size - 72, size - 430, 56, '#484848', 6);
  drawThunderFretBorder(mCtx, 36, 40, size - 72, size - 430, 56, '#dedede', 6);

  // Twelve Symbols (十二章纹) arranged in ceremonial rows
  const positions: Array<[number, number]> = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      positions.push([280 + c * 490, 260 + r * 360]);
    }
  }
  positions.forEach(([px, py], idx) => {
    drawTwelveSymbolMedallion(aCtx, px, py, 108, idx, '#ecc361', '#b42b23', '#38917d');
    drawTwelveSymbolMedallion(hCtx, px, py, 108, idx, '#ececec', '#c8c8c8', '#d2d2d2');
    drawTwelveSymbolMedallion(rCtx, px, py, 108, idx, '#3a3a3a', '#646464', '#505050');
    drawTwelveSymbolMedallion(mCtx, px, py, 108, idx, '#ebebeb', '#222222', '#282828');
  });

  // Swirling gold PanChi Qin dragon centerpiece banners
  drawQinDragonMotif(aCtx, size * 0.25, size * 0.54, 155, '#ecc361', '#c43124');
  drawQinDragonMotif(aCtx, size * 0.75, size * 0.54, 155, '#ecc361', '#c43124');
  drawQinDragonMotif(hCtx, size * 0.25, size * 0.54, 155, '#f0f0f0', '#dcdcdc');
  drawQinDragonMotif(hCtx, size * 0.75, size * 0.54, 155, '#f0f0f0', '#dcdcdc');
  drawQinDragonMotif(mCtx, size * 0.25, size * 0.54, 155, '#e8e8e8', '#444444');
  drawQinDragonMotif(mCtx, size * 0.75, size * 0.54, 155, '#e8e8e8', '#444444');

  // Sea-Wave & Cliff Hem (海水江崖纹) along bottom 20%
  const hemY = size * 0.80;
  const waveColors = ['#184a4c', '#2c6c68', '#a82a24', '#d9ad4a'];
  for (let layer = 0; layer < 4; layer++) {
    const yBase = hemY + layer * 90;
    aCtx.fillStyle = waveColors[layer];
    hCtx.fillStyle = `#${(170 + layer * 18).toString(16).repeat(3)}`;
    rCtx.fillStyle = layer === 3 ? '#464646' : '#787878';
    mCtx.fillStyle = layer === 3 ? '#dcdcdc' : '#242424';

    for (const targetCtx of [aCtx, hCtx, rCtx, mCtx]) {
      targetCtx.beginPath();
      targetCtx.moveTo(0, size);
      for (let x = 0; x <= size; x += 64) {
        const crest = Math.sin((x / size) * Math.PI * 12 + layer * 0.8) * 34;
        targetCtx.lineTo(x, yBase + crest);
      }
      targetCtx.lineTo(size, size);
      targetCtx.closePath();
      targetCtx.fill();
    }
  }
  // Diagonal cliff stripe pillars in hem
  for (let cx = 128; cx < size; cx += 256) {
    aCtx.fillStyle = '#d9ad4a';
    aCtx.beginPath();
    aCtx.moveTo(cx - 56, size);
    aCtx.lineTo(cx, hemY - 20);
    aCtx.lineTo(cx + 56, size);
    aCtx.closePath();
    aCtx.fill();

    mCtx.fillStyle = '#e5e5e5';
    mCtx.beginPath();
    mCtx.moveTo(cx - 56, size);
    mCtx.lineTo(cx, hemY - 20);
    mCtx.lineTo(cx + 56, size);
    mCtx.closePath();
    mCtx.fill();
  }

  return {
    map: configureTexture(albedoC, { color: true }),
    normalMap: heightToNormalTexture(heightC, 2.2),
    roughnessMap: configureTexture(roughC, { color: false }),
    metalnessMap: configureTexture(mCtx.canvas, { color: false }),
  };
}

function buildCrimsonTrimPBR(): PbrTextureSet {
  const size = 1024;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [heightC, hCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  const grad = aCtx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#781713');
  grad.addColorStop(0.5, '#961f19');
  grad.addColorStop(1, '#6b1411');
  aCtx.fillStyle = grad;
  aCtx.fillRect(0, 0, size, size);

  hCtx.fillStyle = '#7e7e7e';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#909090';
  rCtx.fillRect(0, 0, size, size);

  // Subtle horizontal slub threads
  const rng = mulberry32(3197);
  for (let i = 0; i < 650; i++) {
    const y = rng() * size;
    aCtx.fillStyle = i % 2 === 0 ? 'rgba(255,190,170,0.05)' : 'rgba(30,5,5,0.08)';
    aCtx.fillRect(0, y, size, 1.5);
    hCtx.fillStyle = i % 2 === 0 ? '#8c8c8c' : '#707070';
    hCtx.fillRect(0, y, size, 1.5);
  }

  drawThunderFretBorder(aCtx, 20, 20, size - 40, size - 40, 48, '#e3ba5b', 5);
  drawThunderFretBorder(hCtx, 20, 20, size - 40, size - 40, 48, '#dcdcdc', 5);
  drawThunderFretBorder(rCtx, 20, 20, size - 40, size - 40, 48, '#464646', 5);

  for (let i = 0; i < 4; i++) {
    drawCloudScroll(aCtx, 180 + i * 220, size * 0.5, 2.3, '#e3ba5b', 3.5);
    drawCloudScroll(hCtx, 180 + i * 220, size * 0.5, 2.3, '#dadada', 3.5);
  }

  return {
    map: configureTexture(albedoC, { color: true }),
    normalMap: heightToNormalTexture(heightC, 1.8),
    roughnessMap: configureTexture(roughC, { color: false }),
  };
}

function buildWeatheredPlastic(noiseTile: HTMLCanvasElement): {
  pbr: PbrTextureSet;
  masks: {
    normalMap: THREE.CanvasTexture;
    roughnessMap: THREE.CanvasTexture;
    clearcoatRoughnessMap: THREE.CanvasTexture;
  };
} {
  const size = 1024;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [heightC, hCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const [coatC, cCtx] = makeCanvas(size, size);

  // Cheap creamy ABS plastic slightly sun-yellowed
  aCtx.fillStyle = '#f0eadb';
  aCtx.fillRect(0, 0, size, size);

  hCtx.fillStyle = '#848484';
  hCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = '#525252'; // ~0.32 base glossy plastic
  rCtx.fillRect(0, 0, size, size);

  cCtx.fillStyle = '#404040'; // ~0.25 clearcoat roughness
  cCtx.fillRect(0, 0, size, size);

  // UV sun-yellowing blotches (authentic aged cheap fiberglass/ABS)
  const rng = mulberry32(9912);
  for (let i = 0; i < 24; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 95 + rng() * 210;
    const g = aCtx.createRadialGradient(x, y, 10, x, y, r);
    g.addColorStop(0, 'rgba(214, 184, 108, 0.46)');
    g.addColorStop(1, 'rgba(214, 184, 108, 0)');
    aCtx.fillStyle = g;
    aCtx.beginPath();
    aCtx.arc(x, y, r, 0, Math.PI * 2);
    aCtx.fill();

    const cg = cCtx.createRadialGradient(x, y, 8, x, y, r);
    cg.addColorStop(0, 'rgba(185, 185, 185, 0.56)');
    cg.addColorStop(1, 'rgba(185, 185, 185, 0)');
    cCtx.fillStyle = cg;
    cCtx.beginPath();
    cCtx.arc(x, y, r, 0, Math.PI * 2);
    cCtx.fill();
  }

  // Subtle plastic orange-peel mold grain
  hCtx.globalAlpha = 0.14;
  hCtx.drawImage(noiseTile, 0, 0, size, size);
  hCtx.globalAlpha = 1;

  // Mold parting-line grime seam
  const seamX = size * 0.5;
  const seamGrad = aCtx.createLinearGradient(seamX - 10, 0, seamX + 10, 0);
  seamGrad.addColorStop(0, 'rgba(72,62,48,0)');
  seamGrad.addColorStop(0.45, 'rgba(72,62,48,0.28)');
  seamGrad.addColorStop(0.5, 'rgba(42,36,28,0.52)');
  seamGrad.addColorStop(0.55, 'rgba(72,62,48,0.28)');
  seamGrad.addColorStop(1, 'rgba(72,62,48,0)');
  aCtx.fillStyle = seamGrad;
  aCtx.fillRect(seamX - 10, 0, 20, size);

  hCtx.fillStyle = '#a8a8a8';
  hCtx.fillRect(seamX - 2, 0, 4, size);

  // Dark rubber shoe scuff marks & abrasion streaks
  for (let i = 0; i < 42; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = 25 + rng() * 90;
    const ang = (rng() - 0.5) * 0.9;
    aCtx.save();
    aCtx.translate(x, y);
    aCtx.rotate(ang);
    aCtx.strokeStyle = i % 3 === 0 ? 'rgba(48, 44, 42, 0.36)' : 'rgba(130, 120, 102, 0.25)';
    aCtx.lineWidth = 2 + rng() * 5;
    aCtx.lineCap = 'round';
    aCtx.beginPath();
    aCtx.moveTo(-len * 0.5, 0);
    aCtx.quadraticCurveTo(0, (rng() - 0.5) * 14, len * 0.5, 0);
    aCtx.stroke();
    aCtx.restore();

    rCtx.save();
    rCtx.translate(x, y);
    rCtx.rotate(ang);
    rCtx.strokeStyle = 'rgba(200, 200, 200, 0.55)';
    rCtx.lineWidth = 3 + rng() * 4;
    rCtx.beginPath();
    rCtx.moveTo(-len * 0.5, 0);
    rCtx.lineTo(len * 0.5, 0);
    rCtx.stroke();
    rCtx.restore();
  }

  // Fine hairline micro-scratches
  for (let i = 0; i < 380; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = 10 + rng() * 45;
    const ang = rng() * Math.PI;
    const x2 = x + Math.cos(ang) * len;
    const y2 = y + Math.sin(ang) * len;
    hCtx.strokeStyle = 'rgba(45,45,45,0.45)';
    hCtx.lineWidth = 1;
    hCtx.beginPath();
    hCtx.moveTo(x, y);
    hCtx.lineTo(x2, y2);
    hCtx.stroke();

    cCtx.strokeStyle = 'rgba(215,215,215,0.5)';
    cCtx.lineWidth = 1.3;
    cCtx.beginPath();
    cCtx.moveTo(x, y);
    cCtx.lineTo(x2, y2);
    cCtx.stroke();
  }

  // Chipped primer/fiberglass spots
  for (let i = 0; i < 10; i++) {
    const x = 80 + rng() * (size - 160);
    const y = 80 + rng() * (size - 160);
    const r = 4 + rng() * 11;
    aCtx.fillStyle = '#9c9586';
    aCtx.beginPath();
    aCtx.ellipse(x, y, r, r * 0.65, rng() * Math.PI, 0, Math.PI * 2);
    aCtx.fill();

    hCtx.fillStyle = '#424242';
    hCtx.beginPath();
    hCtx.ellipse(x, y, r, r * 0.65, 0, 0, Math.PI * 2);
    hCtx.fill();
  }

  const normalMap = heightToNormalTexture(heightC, 1.4);
  const roughnessMap = configureTexture(roughC, { color: false });
  const clearcoatRoughnessMap = configureTexture(coatC, { color: false });

  return {
    pbr: {
      map: configureTexture(albedoC, { color: true }),
      normalMap,
      roughnessMap,
      clearcoatRoughnessMap,
    },
    masks: {
      normalMap,
      roughnessMap,
      clearcoatRoughnessMap,
    },
  };
}

function buildSideDecal(): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const [c, ctx] = makeCanvas(w, h);

  // Sun-faded pastel 2000s candy gradient
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#f8b9cb');
  grad.addColorStop(0.5, '#f6e18b');
  grad.addColorStop(1, '#9cd9f0');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // White cheerful rainbow arc
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 1.05, h * 0.88, Math.PI * 1.15, Math.PI * 1.85);
  ctx.stroke();

  // Candy stars & clouds
  const drawStar = (sx: number, sy: number, r: number, col: string) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 - Math.PI * 0.5;
      const rad = i % 2 === 0 ? r : r * 0.45;
      if (i === 0) ctx.moveTo(sx + Math.cos(a) * rad, sy + Math.sin(a) * rad);
      else ctx.lineTo(sx + Math.cos(a) * rad, sy + Math.sin(a) * rad);
    }
    ctx.closePath();
    ctx.fill();
  };
  drawStar(135, 120, 42, '#ff6e91');
  drawStar(885, 130, 38, '#53b7ff');
  drawStar(220, 390, 26, '#ffd23f');
  drawStar(815, 395, 30, '#ff8f53');

  // Comic banner text
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 88px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.lineWidth = 14;
  ctx.strokeStyle = '#ffffff';
  ctx.strokeText('快乐童年 · 喜羊羊', w * 0.5, h * 0.46);
  ctx.fillStyle = '#e5426b';
  ctx.fillText('快乐童年 · 喜羊羊', w * 0.5, h * 0.46);

  ctx.font = 'bold 34px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillStyle = '#24689c';
  ctx.fillText('HAPPY SHEEP · 投币摇摇车', w * 0.5, h * 0.72);
  ctx.restore();

  // Peeling curled corner & sun-faded scratches
  ctx.fillStyle = 'rgba(42, 34, 24, 0.34)';
  ctx.beginPath();
  ctx.moveTo(w - 110, 0);
  ctx.lineTo(w, 0);
  ctx.lineTo(w, 110);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#dfd3b7';
  ctx.beginPath();
  ctx.moveTo(w - 102, 0);
  ctx.quadraticCurveTo(w - 42, 34, w, 102);
  ctx.lineTo(w - 18, 12);
  ctx.closePath();
  ctx.fill();

  const rng = mulberry32(5501);
  ctx.strokeStyle = 'rgba(255, 250, 236, 0.45)';
  for (let i = 0; i < 65; i++) {
    ctx.lineWidth = 1 + rng() * 2.5;
    const x = rng() * w;
    const y = rng() * h;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rng() - 0.5) * 70, y + (rng() - 0.5) * 35);
    ctx.stroke();
  }

  return configureTexture(c, { color: true, wrap: THREE.ClampToEdgeWrapping });
}

function buildCoinLabel(): THREE.CanvasTexture {
  const size = 512;
  const [c, ctx] = makeCanvas(size, size);

  // Scratched brushed steel plate
  const g = ctx.createLinearGradient(0, 0, size, size);
  g.addColorStop(0, '#c6cbd0');
  g.addColorStop(0.5, '#dde2e7');
  g.addColorStop(1, '#a9b0b8');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  // Red top header
  ctx.fillStyle = '#b92622';
  ctx.fillRect(24, 24, size - 48, 130);
  ctx.fillStyle = '#ffe58c';
  ctx.textAlign = 'center';
  ctx.font = 'bold 52px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('投币 1 元', size * 0.5, 108);

  // Yellow warning plate at bottom
  ctx.fillStyle = '#f2c12e';
  ctx.fillRect(24, size - 150, size - 48, 126);
  ctx.strokeStyle = '#1d1b18';
  ctx.lineWidth = 8;
  ctx.strokeRect(30, size - 144, size - 60, 114);
  ctx.fillStyle = '#1d1b18';
  ctx.font = 'bold 42px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('请勿站立 · 扶稳坐好', size * 0.5, size - 72);

  // Scuff grime
  const rng = mulberry32(713);
  ctx.strokeStyle = 'rgba(40,40,40,0.22)';
  for (let i = 0; i < 45; i++) {
    ctx.lineWidth = 1 + rng() * 2;
    ctx.beginPath();
    const x = rng() * size;
    const y = rng() * size;
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rng() - 0.5) * 60, y + (rng() - 0.5) * 30);
    ctx.stroke();
  }

  return configureTexture(c, { color: true, wrap: THREE.ClampToEdgeWrapping });
}

function buildDashboardLcd(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const [c, ctx] = makeCanvas(w, h);

  // Retro blue-black plastic panel
  ctx.fillStyle = '#152030';
  ctx.fillRect(0, 0, w, h);

  // Dark recessed LCD screen window
  ctx.fillStyle = '#090e12';
  ctx.fillRect(42, 34, 280, 138);
  ctx.strokeStyle = '#4d708e';
  ctx.lineWidth = 6;
  ctx.strokeRect(42, 34, 280, 138);

  // Red 7-segment countdown readout
  ctx.fillStyle = '#ff3b2f';
  ctx.shadowColor = '#ff3b2f';
  ctx.shadowBlur = 16;
  ctx.font = 'bold 92px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('03:00', 182, 132);
  ctx.shadowBlur = 0;

  // Coin badge & Chinese arcade labels
  ctx.fillStyle = '#48d1ff';
  ctx.font = 'bold 26px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('已投币: 01', 350, 78);
  ctx.fillStyle = '#ffd159';
  ctx.fillText('儿歌 · 欢唱', 350, 128);

  ctx.fillStyle = '#d4e6f5';
  ctx.font = 'bold 24px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('音乐       启动       喇叭', w * 0.5, 218);

  return configureTexture(c, { color: true, wrap: THREE.ClampToEdgeWrapping });
}

function buildFloorStonePBR(noiseTile: HTMLCanvasElement): PbrTextureSet {
  const size = 1024;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [heightC, hCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  aCtx.fillStyle = '#13161c';
  aCtx.fillRect(0, 0, size, size);
  aCtx.globalAlpha = 0.24;
  aCtx.drawImage(noiseTile, 0, 0, size, size);
  aCtx.globalAlpha = 1;

  hCtx.fillStyle = '#8e8e8e';
  hCtx.fillRect(0, 0, size, size);
  hCtx.globalAlpha = 0.16;
  hCtx.drawImage(noiseTile, 0, 0, size, size);
  hCtx.globalAlpha = 1;

  // Polished stone surface with slight wear variation
  rCtx.fillStyle = '#383838'; // ~0.22 polished obsidian slate
  rCtx.fillRect(0, 0, size, size);
  rCtx.globalAlpha = 0.25;
  rCtx.drawImage(noiseTile, 0, 0, size, size);
  rCtx.globalAlpha = 1;

  // 2x2 large palace slab grid
  const half = size / 2;
  const rng = mulberry32(1904);

  // Quartz veins
  for (let i = 0; i < 24; i++) {
    aCtx.strokeStyle = i % 2 === 0 ? 'rgba(92, 108, 120, 0.24)' : 'rgba(130, 114, 78, 0.16)';
    aCtx.lineWidth = 1.2 + rng() * 2;
    aCtx.beginPath();
    let vx = rng() * size;
    let vy = rng() * size;
    aCtx.moveTo(vx, vy);
    for (let s = 0; s < 5; s++) {
      vx += (rng() - 0.5) * 180;
      vy += (rng() - 0.5) * 180;
      aCtx.lineTo(vx, vy);
    }
    aCtx.stroke();
  }

  // Mortar seams
  for (const linePos of [0, half]) {
    aCtx.fillStyle = '#07080a';
    aCtx.fillRect(linePos, 0, 6, size);
    aCtx.fillRect(0, linePos, size, 6);

    hCtx.fillStyle = '#252525';
    hCtx.fillRect(linePos, 0, 6, size);
    hCtx.fillRect(0, linePos, size, 6);

    rCtx.fillStyle = '#d0d0d0';
    rCtx.fillRect(linePos, 0, 6, size);
    rCtx.fillRect(0, linePos, size, 6);
  }

  // Bronze/gold recessed Qin border inlays inside each slab
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 2; c++) {
      const sx = c * half + 26;
      const sy = r * half + 26;
      const sw = half - 52;
      aCtx.strokeStyle = 'rgba(168, 130, 62, 0.45)';
      aCtx.lineWidth = 3;
      aCtx.strokeRect(sx, sy, sw, sw);
      hCtx.strokeStyle = '#606060';
      hCtx.lineWidth = 3;
      hCtx.strokeRect(sx, sy, sw, sw);
    }
  }

  return {
    map: configureTexture(albedoC, { color: true, repeatX: 7, repeatY: 7 }),
    normalMap: heightToNormalTexture(heightC, 2.0, 7, 7),
    roughnessMap: configureTexture(roughC, { color: false, repeatX: 7, repeatY: 7 }),
  };
}

function buildQinLimestonePBR(noiseTile: HTMLCanvasElement, repeat = 2): PbrTextureSet {
  const size = 1024;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [heightC, hCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  aCtx.fillStyle = '#30373b';
  aCtx.fillRect(0, 0, size, size);
  aCtx.globalAlpha = 0.28;
  aCtx.drawImage(noiseTile, 0, 0, size, size);
  aCtx.globalAlpha = 1;

  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);
  hCtx.globalAlpha = 0.42;
  hCtx.drawImage(noiseTile, 0, 0, size, size);
  hCtx.globalAlpha = 1;

  rCtx.fillStyle = '#c8c8c8'; // ~0.78 matte carved stone
  rCtx.fillRect(0, 0, size, size);

  // Carved Qin cloud-scroll relief band along borders
  drawThunderFretBorder(aCtx, 28, 28, size - 56, size - 56, 64, '#465054', 6);
  drawThunderFretBorder(hCtx, 28, 28, size - 56, size - 56, 64, '#b8b8b8', 6);

  for (let i = 0; i < 4; i++) {
    drawCloudScroll(aCtx, 180 + i * 220, size * 0.5, 2.2, '#495357', 4);
    drawCloudScroll(hCtx, 180 + i * 220, size * 0.5, 2.2, '#c8c8c8', 4);
  }

  return {
    map: configureTexture(albedoC, { color: true, repeatX: repeat, repeatY: repeat }),
    normalMap: heightToNormalTexture(heightC, 2.6, repeat, repeat),
    roughnessMap: configureTexture(roughC, { color: false, repeatX: repeat, repeatY: repeat }),
  };
}

function buildDragonRampPBR(noiseTile: HTMLCanvasElement): PbrTextureSet {
  const size = 1024;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [heightC, hCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  aCtx.fillStyle = '#444c4f';
  aCtx.fillRect(0, 0, size, size);
  aCtx.globalAlpha = 0.3;
  aCtx.drawImage(noiseTile, 0, 0, size, size);
  aCtx.globalAlpha = 1;

  hCtx.fillStyle = '#757575';
  hCtx.fillRect(0, 0, size, size);
  hCtx.globalAlpha = 0.3;
  hCtx.drawImage(noiseTile, 0, 0, size, size);
  hCtx.globalAlpha = 1;

  rCtx.fillStyle = '#bcbcbc';
  rCtx.fillRect(0, 0, size, size);

  drawThunderFretBorder(aCtx, 24, 24, size - 48, size - 48, 54, '#626c70', 7);
  drawThunderFretBorder(hCtx, 24, 24, size - 48, size - 48, 54, '#d6d6d6', 7);

  // Carved twin climbing Qin dragons along ramp center
  drawQinDragonMotif(aCtx, size * 0.5, size * 0.34, 220, '#6a7478', '#525b5e');
  drawQinDragonMotif(hCtx, size * 0.5, size * 0.34, 220, '#ededed', '#c6c6c6');

  drawQinDragonMotif(aCtx, size * 0.5, size * 0.72, 200, '#687276', '#50595c');
  drawQinDragonMotif(hCtx, size * 0.5, size * 0.72, 200, '#e5e5e5', '#c2c2c2');

  for (let y = 160; y < size - 120; y += 220) {
    drawCloudScroll(aCtx, 180, y, 2.0, '#646f73', 4);
    drawCloudScroll(aCtx, size - 180, y, 2.0, '#646f73', 4);
    drawCloudScroll(hCtx, 180, y, 2.0, '#d8d8d8', 4);
    drawCloudScroll(hCtx, size - 180, y, 2.0, '#d8d8d8', 4);
  }

  return {
    map: configureTexture(albedoC, { color: true, wrap: THREE.ClampToEdgeWrapping }),
    normalMap: heightToNormalTexture(heightC, 3.2),
    roughnessMap: configureTexture(roughC, { color: false, wrap: THREE.ClampToEdgeWrapping }),
  };
}

function buildLacquerTimberPBR(noiseTile: HTMLCanvasElement): PbrTextureSet {
  const size = 1024;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [heightC, hCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  // Deep cinnabar-vermilion & black lacquer wood grain
  aCtx.fillStyle = '#581310';
  aCtx.fillRect(0, 0, size, size);

  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#5c5c5c'; // lacquered semi-gloss (~0.36)
  rCtx.fillRect(0, 0, size, size);

  const rng = mulberry32(4821);
  for (let i = 0; i < 420; i++) {
    const x = rng() * size;
    aCtx.fillStyle = i % 2 === 0 ? 'rgba(22, 8, 8, 0.25)' : 'rgba(138, 34, 24, 0.20)';
    aCtx.fillRect(x, 0, 2 + rng() * 6, size);
    hCtx.fillStyle = i % 2 === 0 ? '#727272' : '#8e8e8e';
    hCtx.fillRect(x, 0, 2 + rng() * 5, size);
  }

  // Painted black & gold Qin frieze bands (top & bottom bands)
  for (const bandY of [40, size - 180]) {
    aCtx.fillStyle = '#141114';
    aCtx.fillRect(0, bandY, size, 140);
    aCtx.strokeStyle = '#c89b42';
    aCtx.lineWidth = 4;
    aCtx.strokeRect(0, bandY + 8, size, 124);

    // Diamond lozenge & cloud-scroll Qin pattern
    for (let x = 64; x < size; x += 128) {
      aCtx.beginPath();
      aCtx.moveTo(x, bandY + 26);
      aCtx.lineTo(x + 48, bandY + 70);
      aCtx.lineTo(x, bandY + 114);
      aCtx.lineTo(x - 48, bandY + 70);
      aCtx.closePath();
      aCtx.stroke();

      hCtx.strokeStyle = '#c0c0c0';
      hCtx.lineWidth = 4;
      hCtx.strokeRect(x - 16, bandY + 54, 32, 32);
    }
  }

  aCtx.globalAlpha = 0.08;
  aCtx.drawImage(noiseTile, 0, 0, size, size);
  aCtx.globalAlpha = 1;

  return {
    map: configureTexture(albedoC, { color: true }),
    normalMap: heightToNormalTexture(heightC, 1.5),
    roughnessMap: configureTexture(roughC, { color: false }),
  };
}

function buildQinBronzePBR(noiseTile: HTMLCanvasElement): PbrTextureSet {
  const size = 1024;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [heightC, hCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const [metalC, mCtx] = makeCanvas(size, size);

  aCtx.fillStyle = '#4c3b27';
  aCtx.fillRect(0, 0, size, size);

  hCtx.fillStyle = '#888888';
  hCtx.fillRect(0, 0, size, size);
  hCtx.globalAlpha = 0.25;
  hCtx.drawImage(noiseTile, 0, 0, size, size);
  hCtx.globalAlpha = 1;

  rCtx.fillStyle = '#7c7c7c';
  rCtx.fillRect(0, 0, size, size);
  mCtx.fillStyle = '#d4d4d4';
  mCtx.fillRect(0, 0, size, size);

  // Verdigris teal patina blotches & crevices
  const rng = mulberry32(6173);
  for (let i = 0; i < 24; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 60 + rng() * 140;
    const g = aCtx.createRadialGradient(x, y, 4, x, y, r);
    g.addColorStop(0, 'rgba(69, 128, 114, 0.56)');
    g.addColorStop(1, 'rgba(69, 128, 114, 0)');
    aCtx.fillStyle = g;
    aCtx.beginPath();
    aCtx.arc(x, y, r, 0, Math.PI * 2);
    aCtx.fill();

    const mg = mCtx.createRadialGradient(x, y, 4, x, y, r);
    mg.addColorStop(0, 'rgba(40, 40, 40, 0.72)');
    mg.addColorStop(1, 'rgba(40, 40, 40, 0)');
    mCtx.fillStyle = mg;
    mCtx.beginPath();
    mCtx.arc(x, y, r, 0, Math.PI * 2);
    mCtx.fill();

    const rg = rCtx.createRadialGradient(x, y, 4, x, y, r);
    rg.addColorStop(0, 'rgba(218, 218, 218, 0.7)');
    rg.addColorStop(1, 'rgba(218, 218, 218, 0)');
    rCtx.fillStyle = rg;
    rCtx.beginPath();
    rCtx.arc(x, y, r, 0, Math.PI * 2);
    rCtx.fill();
  }

  // Engraved Taotie & PanHui relief frieze bands
  drawThunderFretBorder(aCtx, 36, 36, size - 72, size - 72, 54, '#3d6e62', 6);
  drawThunderFretBorder(hCtx, 36, 36, size - 72, size - 72, 54, '#dcdcdc', 6);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const cx = 180 + col * 330;
      const cy = 190 + row * 320;
      drawQinDragonMotif(aCtx, cx, cy, 115, '#9d7c46', '#467d70');
      drawQinDragonMotif(hCtx, cx, cy, 115, '#eaeaea', '#5a5a5a');
    }
  }

  return {
    map: configureTexture(albedoC, { color: true }),
    normalMap: heightToNormalTexture(heightC, 2.5),
    roughnessMap: configureTexture(roughC, { color: false }),
    metalnessMap: configureTexture(mCtx.canvas, { color: false }),
  };
}

function buildDragonScreenPBR(): PbrTextureSet {
  const w = 2048;
  const h = 1024;
  const [albedoC, aCtx] = makeCanvas(w, h);
  const [heightC, hCtx] = makeCanvas(w, h);
  const [roughC, rCtx] = makeCanvas(w, h);
  const [metalC, mCtx] = makeCanvas(w, h);

  // Mirror obsidian lacquer panel background
  aCtx.fillStyle = '#0c0d11';
  aCtx.fillRect(0, 0, w, h);
  hCtx.fillStyle = '#747474';
  hCtx.fillRect(0, 0, w, h);
  rCtx.fillStyle = '#3c3c3c'; // high-gloss obsidian lacquer
  rCtx.fillRect(0, 0, w, h);
  mCtx.fillStyle = '#121212';
  mCtx.fillRect(0, 0, w, h);

  // 5 screen panel frames
  const panelW = w / 5;
  for (let p = 0; p < 5; p++) {
    const px = p * panelW;
    aCtx.strokeStyle = '#7d1c17';
    aCtx.lineWidth = 22;
    aCtx.strokeRect(px + 18, 18, panelW - 36, h - 36);
    drawThunderFretBorder(aCtx, px + 34, 34, panelW - 68, h - 68, 42, '#d5a849', 4);
    drawThunderFretBorder(hCtx, px + 34, 34, panelW - 68, h - 68, 42, '#d6d6d6', 4);
    drawThunderFretBorder(mCtx, px + 34, 34, panelW - 68, h - 68, 42, '#e0e0e0', 4);
  }

  // Sweeping chased gold-leaf Qin Dragons & sacred peaks across the 5-panel composition
  const drawGoldLeaf = (target: CanvasRenderingContext2D, color: string, accent: string) => {
    const cx = w * 0.5;
    const cy = h * 0.38;

    // Intricate Center Panel Imperial Sun-Dragon & Twelve-Ray Seal Crest (no blank oval!)
    target.strokeStyle = color;
    target.lineWidth = 5;
    target.beginPath();
    target.arc(cx, cy, 134, 0, Math.PI * 2);
    target.stroke();
    target.beginPath();
    target.arc(cx, cy, 102, 0, Math.PI * 2);
    target.stroke();
    for (let r = 0; r < 12; r++) {
      const a = (r / 12) * Math.PI * 2;
      target.beginPath();
      target.moveTo(cx + Math.cos(a) * 102, cy + Math.sin(a) * 102);
      target.lineTo(cx + Math.cos(a) * 134, cy + Math.sin(a) * 134);
      target.stroke();
    }
    // Paired coiled dragon centerpiece + Sacred Mountain & Constellation inside medallion
    drawTwelveSymbolMedallion(target, cx, cy, 94, 4, color, accent, '#388e7c');
    drawTwelveSymbolMedallion(target, cx, cy - 196, 52, 2, color, accent, '#388e7c');

    // Swirling Qin PanChi dragons across flanking & outer panels
    drawQinDragonMotif(target, w * 0.30, h * 0.42, 185, color, accent);
    drawQinDragonMotif(target, w * 0.70, h * 0.42, 185, color, accent);
    drawQinDragonMotif(target, w * 0.10, h * 0.48, 155, color, accent);
    drawQinDragonMotif(target, w * 0.90, h * 0.48, 155, color, accent);

    // Dense Qin cloud-scroll filigree across upper & mid panels
    for (let i = 0; i < 10; i++) {
      drawCloudScroll(target, 110 + i * 202, 145 + (i % 2) * 70, 2.0, color, 3.8);
      drawCloudScroll(target, 140 + i * 200, 625 - (i % 2) * 55, 1.8, color, 3.2);
    }

    target.save();
    target.strokeStyle = color;
    target.lineWidth = 4.5;
    target.globalAlpha = 0.45;
    for (let layer = 0; layer < 3; layer++) {
      const yBase = h * (0.76 + layer * 0.055);
      target.beginPath();
      target.moveTo(40, h - 68);
      for (let x = 40; x <= w - 40; x += 28) {
        const u = x / w;
        const peak =
          Math.sin(u * Math.PI * 5 + layer * 1.1) * 58 +
          Math.cos(u * Math.PI * 9 - layer * 0.7) * 28;
        target.lineTo(x, yBase - Math.abs(peak));
      }
      target.lineTo(w - 40, h - 68);
      target.closePath();
      target.fillStyle = layer === 1 ? accent : color;
      target.globalAlpha = 0.16;
      target.fill();
      target.globalAlpha = 0.55;
      target.stroke();
    }
    target.restore();
  };

  drawGoldLeaf(aCtx, '#e8bf5c', '#c83426');
  drawGoldLeaf(hCtx, '#eaeaea', '#c4c4c4');
  drawGoldLeaf(rCtx, '#424242', '#525252');
  drawGoldLeaf(mCtx, '#ededed', '#909090');

  return {
    map: configureTexture(albedoC, { color: true, wrap: THREE.ClampToEdgeWrapping }),
    normalMap: heightToNormalTexture(heightC, 2.0),
    roughnessMap: configureTexture(roughC, { color: false, wrap: THREE.ClampToEdgeWrapping }),
    metalnessMap: configureTexture(mCtx.canvas, { color: false, wrap: THREE.ClampToEdgeWrapping }),
  };
}

function drawSmallSealChar(
  ctx: CanvasRenderingContext2D,
  char: '受' | '命' | '于' | '天' | '大' | '秦' | '水' | '德',
  cx: number,
  cy: number,
  size: number,
  color: string
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(size / 100, size / 100);
  ctx.strokeStyle = color;
  ctx.lineWidth = 8.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const p = (fn: () => void) => {
    ctx.beginPath();
    fn();
    ctx.stroke();
  };

  if (char === '受') {
    p(() => {
      ctx.moveTo(-26, -34);
      ctx.quadraticCurveTo(0, -48, 26, -34);
      ctx.moveTo(0, -42);
      ctx.lineTo(0, -14);
      ctx.moveTo(-18, -32);
      ctx.lineTo(-14, -14);
      ctx.moveTo(18, -32);
      ctx.lineTo(14, -14);
      // canopy
      ctx.moveTo(-34, -4);
      ctx.lineTo(-34, -14);
      ctx.lineTo(34, -14);
      ctx.lineTo(34, -4);
      // lower hand
      ctx.moveTo(-22, 6);
      ctx.lineTo(22, 6);
      ctx.quadraticCurveTo(0, 28, -28, 42);
      ctx.moveTo(-16, 14);
      ctx.quadraticCurveTo(4, 30, 30, 42);
    });
  } else if (char === '命') {
    p(() => {
      ctx.moveTo(0, -44);
      ctx.lineTo(-36, -12);
      ctx.moveTo(0, -44);
      ctx.lineTo(36, -12);
      ctx.moveTo(-18, -16);
      ctx.lineTo(18, -16);
      // mouth box
      ctx.rect(-28, -4, 22, 22);
      // seal knee
      ctx.moveTo(8, -4);
      ctx.lineTo(30, -4);
      ctx.lineTo(30, 26);
      ctx.quadraticCurveTo(22, 34, 14, 26);
      ctx.moveTo(8, -4);
      ctx.lineTo(8, 44);
    });
  } else if (char === '于') {
    p(() => {
      ctx.moveTo(-26, -34);
      ctx.lineTo(26, -34);
      ctx.moveTo(-36, -4);
      ctx.lineTo(36, -4);
      ctx.moveTo(0, -34);
      ctx.lineTo(0, 30);
      ctx.quadraticCurveTo(0, 44, -18, 40);
    });
  } else if (char === '天') {
    p(() => {
      ctx.moveTo(-24, -36);
      ctx.lineTo(24, -36);
      ctx.moveTo(-36, -10);
      ctx.lineTo(36, -10);
      ctx.moveTo(0, -36);
      ctx.quadraticCurveTo(-2, 16, -32, 42);
      ctx.moveTo(0, -4);
      ctx.quadraticCurveTo(10, 22, 34, 42);
    });
  } else if (char === '大') {
    p(() => {
      ctx.moveTo(0, -42);
      ctx.lineTo(0, 12);
      ctx.moveTo(-34, -14);
      ctx.quadraticCurveTo(0, -24, 34, -14);
      ctx.moveTo(0, -6);
      ctx.quadraticCurveTo(-18, 22, -32, 44);
      ctx.moveTo(0, -6);
      ctx.quadraticCurveTo(18, 22, 32, 44);
    });
  } else if (char === '秦') {
    p(() => {
      ctx.moveTo(-26, -36);
      ctx.lineTo(26, -36);
      ctx.moveTo(-22, -20);
      ctx.lineTo(22, -20);
      ctx.moveTo(-34, -4);
      ctx.lineTo(34, -4);
      ctx.moveTo(0, -44);
      ctx.lineTo(0, 42);
      ctx.moveTo(-14, -4);
      ctx.quadraticCurveTo(-24, 14, -36, 24);
      ctx.moveTo(14, -4);
      ctx.quadraticCurveTo(24, 14, 36, 24);
      ctx.moveTo(-22, 22);
      ctx.lineTo(22, 22);
      ctx.moveTo(-14, 34);
      ctx.lineTo(-28, 44);
      ctx.moveTo(14, 34);
      ctx.lineTo(28, 44);
    });
  } else if (char === '水') {
    p(() => {
      ctx.moveTo(0, -44);
      ctx.lineTo(0, 44);
      ctx.moveTo(-26, -28);
      ctx.quadraticCurveTo(-16, 0, -28, 34);
      ctx.moveTo(26, -28);
      ctx.quadraticCurveTo(16, 0, 28, 34);
      ctx.moveTo(-12, -10);
      ctx.lineTo(-16, 12);
      ctx.moveTo(12, -10);
      ctx.lineTo(16, 12);
    });
  } else {
    // 德
    p(() => {
      ctx.moveTo(-34, -32);
      ctx.lineTo(-22, -42);
      ctx.moveTo(-36, -6);
      ctx.lineTo(-20, -20);
      ctx.moveTo(-26, -12);
      ctx.lineTo(-26, 42);
      // right side
      ctx.moveTo(4, -34);
      ctx.lineTo(34, -34);
      ctx.moveTo(18, -44);
      ctx.lineTo(18, -18);
      ctx.rect(0, -18, 36, 18);
      ctx.moveTo(0, 12);
      ctx.lineTo(36, 12);
      ctx.moveTo(2, 26);
      ctx.quadraticCurveTo(18, 44, 34, 28);
    });
  }

  ctx.restore();
}

function buildPlaqueMaps(): { map: THREE.CanvasTexture; normal: THREE.CanvasTexture } {
  const w = 1024;
  const h = 384;
  const [aC, aCtx] = makeCanvas(w, h);
  const [hC, hCtx] = makeCanvas(w, h);

  // Obsidian lacquer tablet
  aCtx.fillStyle = '#0e0e13';
  aCtx.fillRect(0, 0, w, h);
  hCtx.fillStyle = '#707070';
  hCtx.fillRect(0, 0, w, h);

  // Ornate gold & cinnabar border
  aCtx.strokeStyle = '#7a1914';
  aCtx.lineWidth = 24;
  aCtx.strokeRect(18, 18, w - 36, h - 36);
  drawThunderFretBorder(aCtx, 36, 36, w - 72, h - 72, 40, '#e3ba5b', 5);
  drawThunderFretBorder(hCtx, 36, 36, w - 72, h - 72, 40, '#dcdcdc', 5);

  const chars: Array<'受' | '命' | '于' | '天'> = ['受', '命', '于', '天'];
  chars.forEach((ch, idx) => {
    const cx = 240 + idx * 180;
    drawSmallSealChar(aCtx, ch, cx, 178, 125, '#f0c969');
    drawSmallSealChar(hCtx, ch, cx, 178, 125, '#f2f2f2');
  });

  // Subtitle + Cinnabar Imperial Seal stamp
  aCtx.fillStyle = '#c89b44';
  aCtx.font = 'bold 28px "Noto Serif SC", serif';
  aCtx.textAlign = 'center';
  aCtx.fillText('咸 阳 正 殿', w * 0.5, 314);

  aCtx.fillStyle = '#a4231c';
  aCtx.fillRect(88, 134, 52, 92);
  aCtx.strokeStyle = '#eab85a';
  aCtx.lineWidth = 2;
  aCtx.strokeRect(92, 138, 44, 84);

  return {
    map: configureTexture(aC, { color: true, wrap: THREE.ClampToEdgeWrapping }),
    normal: heightToNormalTexture(hC, 2.2),
  };
}

function buildBannerTexture(chars: ['大', '秦'] | ['水', '德']): THREE.CanvasTexture {
  const w = 512;
  const h = 1024;
  const [c, ctx] = makeCanvas(w, h);

  // Obsidian silk vertical banner
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#0f1016');
  g.addColorStop(0.7, '#151720');
  g.addColorStop(1, '#0c0d11');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Cinnabar vertical piping & gold thunder-fret border
  ctx.strokeStyle = '#791a16';
  ctx.lineWidth = 24;
  ctx.strokeRect(24, 24, w - 48, h - 48);
  drawThunderFretBorder(ctx, 42, 42, w - 84, h - 84, 48, '#deb354', 4);

  // Top coiled dragon crest
  drawQinDragonMotif(ctx, w * 0.5, 165, 92, '#e8bf5c', '#b42b23');

  // Vertical Small Seal script
  drawSmallSealChar(ctx, chars[0], w * 0.5, 425, 175, '#f0cb6c');
  drawSmallSealChar(ctx, chars[1], w * 0.5, 675, 175, '#f0cb6c');

  // Bottom cloud scroll
  drawCloudScroll(ctx, w * 0.5, 865, 2.6, '#deb354', 4);

  return configureTexture(c, { color: true, wrap: THREE.ClampToEdgeWrapping });
}

export function createTextureBundle(): TextureBundle {
  const noiseSoft = makeNoiseTile(256, 1029, 0.85);
  const noiseSharp = makeNoiseTile(256, 7711, 1.35);

  const skin = buildSkinPBR(noiseSoft);
  const iris = buildIrisTexture();
  const imperialRobe = buildImperialRobePBR();
  const crimsonTrim = buildCrimsonTrimPBR();
  const plastic = buildWeatheredPlastic(noiseSoft);
  const sideDecal = buildSideDecal();
  const coinLabel = buildCoinLabel();
  const dashboardLcd = buildDashboardLcd();
  const floorStone = buildFloorStonePBR(noiseSharp);
  const qinLimestone = buildQinLimestonePBR(noiseSharp, 2);
  const dragonRamp = buildDragonRampPBR(noiseSharp);
  const lacquerTimber = buildLacquerTimberPBR(noiseSoft);
  const qinBronze = buildQinBronzePBR(noiseSharp);
  const dragonScreen = buildDragonScreenPBR();
  const plaque = buildPlaqueMaps();
  const bannerDaQin = buildBannerTexture(['大', '秦']);
  const bannerShuiDe = buildBannerTexture(['水', '德']);

  const allTextures: THREE.Texture[] = [
    skin.map,
    skin.normalMap,
    skin.roughnessMap,
    iris,
    imperialRobe.map,
    imperialRobe.normalMap,
    imperialRobe.roughnessMap,
    imperialRobe.metalnessMap!,
    crimsonTrim.map,
    crimsonTrim.normalMap,
    crimsonTrim.roughnessMap,
    plastic.pbr.map,
    plastic.pbr.normalMap,
    plastic.pbr.roughnessMap,
    plastic.pbr.clearcoatRoughnessMap!,
    sideDecal,
    coinLabel,
    dashboardLcd,
    floorStone.map,
    floorStone.normalMap,
    floorStone.roughnessMap,
    qinLimestone.map,
    qinLimestone.normalMap,
    qinLimestone.roughnessMap,
    dragonRamp.map,
    dragonRamp.normalMap,
    dragonRamp.roughnessMap,
    lacquerTimber.map,
    lacquerTimber.normalMap,
    lacquerTimber.roughnessMap,
    qinBronze.map,
    qinBronze.normalMap,
    qinBronze.roughnessMap,
    qinBronze.metalnessMap!,
    dragonScreen.map,
    dragonScreen.normalMap,
    dragonScreen.roughnessMap,
    dragonScreen.metalnessMap!,
    plaque.map,
    plaque.normal,
    bannerDaQin,
    bannerShuiDe,
  ];

  return {
    skin,
    iris,
    imperialRobe,
    crimsonTrim,
    weatheredPlastic: plastic.pbr,
    plasticWearMasks: plastic.masks,
    sideDecal,
    coinLabel,
    dashboardLcd,
    floorStone,
    qinLimestone,
    dragonRamp,
    lacquerTimber,
    qinBronze,
    dragonScreen,
    plaqueMap: plaque.map,
    plaqueNormal: plaque.normal,
    bannerDaQin,
    bannerShuiDe,
    dispose() {
      for (const tex of allTextures) {
        tex.dispose();
      }
    },
  };
}
