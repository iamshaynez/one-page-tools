/**
 * 全程序化贴图库。
 *
 * 没有一张外部图片：皮肤、漆面、秦砖、塑料、锈斑、贴纸、眼睛虹膜、
 * 烟火与尘埃全部在 Canvas 上现画。所有贴图由 TextureBank 统一登记，
 * dispose 时一并销毁。随机数固定种子，刷新页面不会换一张脸。
 */

import * as THREE from 'three';
import { clamp, mulberry32 } from './kinematics';

type Rng = () => number;

interface CanvasLike {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}

interface TextureOptions {
  srgb?: boolean;
  repeat?: readonly [number, number];
  wrap?: 'repeat' | 'clamp';
  anisotropy?: number;
}

export interface TextureSet {
  skinMap: THREE.Texture;
  skinNormal: THREE.Texture;
  skinRough: THREE.Texture;
  robeMap: THREE.Texture;
  robeNormal: THREE.Texture;
  robeRough: THREE.Texture;
  robeEmblem: THREE.Texture;
  trimMap: THREE.Texture;
  trimRough: THREE.Texture;
  lacquerMap: THREE.Texture;
  lacquerNormal: THREE.Texture;
  lacquerRough: THREE.Texture;
  columnMap: THREE.Texture;
  columnNormal: THREE.Texture;
  columnRough: THREE.Texture;
  floorMap: THREE.Texture;
  floorNormal: THREE.Texture;
  floorRough: THREE.Texture;
  curtainMap: THREE.Texture;
  curtainNormal: THREE.Texture;
  curtainRough: THREE.Texture;
  wallMap: THREE.Texture;
  wallNormal: THREE.Texture;
  wallRough: THREE.Texture;
  plasticMap: THREE.Texture;
  plasticNormal: THREE.Texture;
  plasticRough: THREE.Texture;
  vinylMap: THREE.Texture;
  vinylNormal: THREE.Texture;
  vinylRough: THREE.Texture;
  bronzeMap: THREE.Texture;
  bronzeNormal: THREE.Texture;
  bronzeRough: THREE.Texture;
  rustMap: THREE.Texture;
  rustNormal: THREE.Texture;
  rustRough: THREE.Texture;
  goldMap: THREE.Texture;
  goldRough: THREE.Texture;
  sheepSticker: THREE.Texture;
  warningSticker: THREE.Texture;
  starSticker: THREE.Texture;
  banner: THREE.Texture;
  screenMap: THREE.Texture;
  screenRough: THREE.Texture;
  iris: THREE.Texture;
  glow: THREE.Texture;
  dust: THREE.Texture;
  smoke: THREE.Texture;
  coin: THREE.Texture;
}

export class TextureBank {
  private readonly textures = new Set<THREE.Texture>();

  track<T extends THREE.Texture>(texture: T): T {
    this.textures.add(texture);
    return texture;
  }

  get size(): number {
    return this.textures.size;
  }

  dispose(): void {
    for (const texture of this.textures) texture.dispose();
    this.textures.clear();
  }
}

function makeCanvas(width: number, height: number): CanvasLike {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('无法创建 2D 画布，程序化贴图初始化失败。');
  return { canvas, ctx };
}

function css(r: number, g: number, b: number, a = 1): string {
  return `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a})`;
}

function textureFromCanvas(
  bank: TextureBank,
  source: HTMLCanvasElement,
  options: TextureOptions = {},
): THREE.Texture {
  const texture = new THREE.CanvasTexture(source);
  texture.colorSpace = options.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  texture.wrapS = options.wrap === 'clamp' ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  texture.wrapT = options.wrap === 'clamp' ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  if (options.repeat) texture.repeat.set(options.repeat[0], options.repeat[1]);
  texture.anisotropy = options.anisotropy ?? 8;
  texture.needsUpdate = true;
  return bank.track(texture);
}

function normalTexture(
  bank: TextureBank,
  heightCanvas: HTMLCanvasElement,
  strength: number,
  repeat?: readonly [number, number],
): THREE.Texture {
  const { canvas: target, ctx } = makeCanvas(heightCanvas.width, heightCanvas.height);
  const sourceCtx = heightCanvas.getContext('2d', { willReadFrequently: true });
  if (!sourceCtx) throw new Error('无法读取高度图，法线贴图生成失败。');
  const source = sourceCtx.getImageData(0, 0, heightCanvas.width, heightCanvas.height);
  const output = ctx.createImageData(target.width, target.height);
  const width = target.width;
  const height = target.height;
  const sample = (x: number, y: number): number => {
    const sx = (x + width) % width;
    const sy = clamp(y, 0, height - 1);
    return source.data[(sy * width + sx) * 4] / 255;
  };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dx = (sample(x + 1, y) - sample(x - 1, y)) * strength;
      const dy = (sample(x, y + 1) - sample(x, y - 1)) * strength;
      let nx = -dx;
      let ny = -dy;
      let nz = 1;
      const length = Math.hypot(nx, ny, nz) || 1;
      nx /= length;
      ny /= length;
      nz /= length;
      const offset = (y * width + x) * 4;
      output.data[offset] = (nx * 0.5 + 0.5) * 255;
      output.data[offset + 1] = (ny * 0.5 + 0.5) * 255;
      output.data[offset + 2] = (nz * 0.5 + 0.5) * 255;
      output.data[offset + 3] = 255;
    }
  }
  ctx.putImageData(output, 0, 0);
  return textureFromCanvas(bank, target, { srgb: false, repeat });
}

function paintMottle(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  base: readonly [number, number, number],
  amount: number,
  rng: Rng,
  warmShift = 0,
): void {
  const image = ctx.createImageData(width, height);
  for (let y = 0; y < height; y += 1) {
    const fy = y / height;
    for (let x = 0; x < width; x += 1) {
      const fx = x / width;
      const field = (
        Math.sin(fx * 17.3 + Math.sin(fy * 12.7) * 2.1) * 0.34
        + Math.sin(fy * 24.1 + Math.cos(fx * 9.1) * 3.4) * 0.26
        + Math.sin((fx + fy) * 41.7) * 0.12
        + (rng() - 0.5) * 0.6
      ) * amount;
      const offset = (y * width + x) * 4;
      image.data[offset] = clamp(base[0] + field + warmShift * 0.3, 0, 255);
      image.data[offset + 1] = clamp(base[1] + field, 0, 255);
      image.data[offset + 2] = clamp(base[2] + field - warmShift * 0.4, 0, 255);
      image.data[offset + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
}

function speckles(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  count: number,
  rng: Rng,
  color: string,
  minAlpha: number,
  maxAlpha: number,
  maxRadius = 1.8,
): void {
  for (let i = 0; i < count; i += 1) {
    const x = rng() * width;
    const y = rng() * height;
    const radius = 0.25 + rng() * maxRadius;
    ctx.globalAlpha = minAlpha + rng() * (maxAlpha - minAlpha);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function scratches(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  count: number,
  rng: Rng,
  light: string,
  dark: string,
): void {
  for (let i = 0; i < count; i += 1) {
    const x = rng() * width;
    const y = rng() * height;
    const length = 6 + rng() * (width * 0.16);
    const angle = (rng() - 0.5) * 0.7 + (rng() > 0.72 ? Math.PI * 0.5 : 0);
    const curve = (rng() - 0.5) * 8;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(length * 0.5, curve, length, curve * 0.2);
    ctx.strokeStyle = rng() > 0.5 ? light : dark;
    ctx.globalAlpha = 0.12 + rng() * 0.22;
    ctx.lineWidth = 0.35 + rng() * 1.1;
    ctx.stroke();
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

function drawCloud(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
  alpha = 1,
  lineWidth = 1.3,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = lineWidth / size;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(-0.32, 0.02, 0.22, Math.PI * 0.2, Math.PI * 1.58);
  ctx.arc(0.02, -0.1, 0.27, Math.PI * 0.75, Math.PI * 2.25);
  ctx.arc(0.33, 0.06, 0.19, Math.PI * 1.12, Math.PI * 0.48);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(-0.21, 0.02, 0.1, Math.PI * 0.1, Math.PI * 1.45);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-0.52, 0.18);
  ctx.quadraticCurveTo(0, 0.32, 0.5, 0.14);
  ctx.stroke();
  ctx.restore();
}

function wearAlpha(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  rng: Rng,
  amount: number,
): void {
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < amount; i += 1) {
    const x = rng() * width;
    const y = rng() * height;
    ctx.globalAlpha = 0.1 + rng() * 0.45;
    ctx.beginPath();
    ctx.arc(x, y, 0.4 + rng() * 5, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < amount / 4; i += 1) {
    ctx.globalAlpha = 0.3 + rng() * 0.5;
    ctx.fillRect(rng() * width, rng() * height, 1 + rng() * 18, 0.5 + rng());
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/* ------------------------------------------------------------------ */
/* 皮肤                                                                */
/* ------------------------------------------------------------------ */

function buildSkin(bank: TextureBank, rng: Rng): Pick<TextureSet, 'skinMap' | 'skinNormal' | 'skinRough'> {
  const size = 1024;
  const albedo = makeCanvas(size, size);
  // 只保留很轻的肤色起伏；大块斑驳会在紧张度高的脸上读成脏。
  paintMottle(albedo.ctx, size, size, [198, 160, 135], 9, rng, 5);

  const ctx = albedo.ctx;
  // 被冕冠压住的额头、颧骨与鼻翼有自然的血色差。
  const blush = ctx.createRadialGradient(size * 0.25, size * 0.56, 8, size * 0.25, size * 0.56, size * 0.28);
  blush.addColorStop(0, 'rgba(160, 81, 60, 0.10)');
  blush.addColorStop(0.45, 'rgba(169, 91, 67, 0.04)');
  blush.addColorStop(1, 'rgba(169, 91, 67, 0)');
  ctx.fillStyle = blush;
  ctx.fillRect(0, 0, size, size);

  // 老年斑：不规则、边缘渐隐，集中在外眼角与额侧。
  for (let i = 0; i < 48; i += 1) {
    const cluster = i < 25 ? 0.25 : rng();
    const x = (cluster * 0.5 + 0.1 + (rng() - 0.5) * 0.33) * size;
    const y = (0.2 + rng() * 0.62) * size;
    const radius = 2 + rng() * 12;
    const spot = ctx.createRadialGradient(x, y, 0, x, y, radius);
    spot.addColorStop(0, `rgba(104, 70, 50, ${0.035 + rng() * 0.08})`);
    spot.addColorStop(0.55, `rgba(118, 82, 58, ${0.02 + rng() * 0.05})`);
    spot.addColorStop(1, 'rgba(118, 82, 58, 0)');
    ctx.fillStyle = spot;
    ctx.beginPath();
    ctx.ellipse(x, y, radius * (0.7 + rng() * 0.8), radius, rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // 细密毛孔。
  speckles(ctx, size, size, 9000, rng, 'rgb(94, 66, 54)', 0.05, 0.22, 1.25);
  speckles(ctx, size, size, 2600, rng, 'rgb(239, 208, 183)', 0.04, 0.14, 0.9);

  // 画布上方为头顶，正面中心落在 u≈0.25。皱纹只画在面部对应区域。
  const wrinkle = (points: number[][], alpha: number, width = 1.1): void => {
    ctx.beginPath();
    points.forEach(([x, y], index) => {
      if (index === 0) ctx.moveTo(x * size, y * size);
      else {
        const previous = points[index - 1];
        const cx = ((previous[0] + x) / 2) * size;
        const cy = ((previous[1] + y) / 2) * size;
        ctx.quadraticCurveTo(cx, cy, x * size, y * size);
      }
    });
    ctx.strokeStyle = `rgba(75, 46, 37, ${alpha})`;
    ctx.lineWidth = width;
    ctx.stroke();
  };

  for (let i = 0; i < 8; i += 1) {
    const y = 0.345 + i * 0.011;
    wrinkle([[0.155, y], [0.2, y - 0.006], [0.25, y + 0.002], [0.3, y - 0.005], [0.35, y + 0.002]], 0.13 + rng() * 0.07, 0.8 + rng());
  }
  for (let side = -1; side <= 1; side += 2) {
    const eyeX = 0.25 + side * 0.058;
    for (let i = 0; i < 5; i += 1) {
      const y = 0.48 + i * 0.017;
      wrinkle([
        [eyeX + side * 0.037, y],
        [eyeX + side * (0.052 + i * 0.009), y - 0.006],
        [eyeX + side * (0.07 + i * 0.004), y + 0.003],
      ], 0.1 + rng() * 0.08, 0.7);
    }
    // 法令纹。
    wrinkle([
      [0.25 + side * 0.035, 0.565],
      [0.25 + side * 0.052, 0.63],
      [0.25 + side * 0.064, 0.7],
    ], 0.2, 1.35);
    // 眉间纹。
    wrinkle([
      [0.25 + side * 0.012, 0.4],
      [0.25 + side * 0.018, 0.425],
      [0.25 + side * 0.008, 0.448],
    ], 0.14, 1.1);
  }
  // 唇纹与下巴纹理。
  for (let i = 0; i < 7; i += 1) {
    wrinkle([[0.225 + i * 0.008, 0.715], [0.227 + i * 0.008, 0.75]], 0.11, 0.7);
  }

  scratches(ctx, size, size, 22, rng, 'rgba(242, 216, 198, 0.35)', 'rgba(91, 54, 40, 0.25)');
  speckles(ctx, size, size, 360, rng, 'rgb(214, 181, 154)', 0.03, 0.12, 3.2);

  // 粗糙度：油光处更光滑，褶皱与老年斑更粗糙。
  const rough = makeCanvas(512, 512);
  paintMottle(rough.ctx, 512, 512, [167, 167, 167], 24, rng);
  rough.ctx.globalAlpha = 0.28;
  rough.ctx.fillStyle = 'rgba(255,255,255,0.2)';
  for (let i = 0; i < 60; i += 1) {
    rough.ctx.beginPath();
    rough.ctx.ellipse(rng() * 512, rng() * 512, 3 + rng() * 18, 2 + rng() * 7, rng(), 0, Math.PI * 2);
    rough.ctx.fill();
  }
  rough.ctx.globalAlpha = 1;

  // 高度图：皱纹凹下去，毛孔是细小黑点。
  const bump = makeCanvas(512, 512);
  bump.ctx.fillStyle = '#8b8b8b';
  bump.ctx.fillRect(0, 0, 512, 512);
  speckles(bump.ctx, 512, 512, 3200, rng, '#4b4b4b', 0.2, 0.8, 1.1);
  bump.ctx.strokeStyle = 'rgba(48,48,48,0.55)';
  for (let i = 0; i < 130; i += 1) {
    const x = rng() * 512;
    const y = 120 + rng() * 360;
    const length = 4 + rng() * 36;
    bump.ctx.beginPath();
    bump.ctx.moveTo(x, y);
    bump.ctx.quadraticCurveTo(x + length * 0.5, y - 3 - rng() * 4, x + length, y + rng() * 2);
    bump.ctx.lineWidth = 0.5 + rng() * 1.3;
    bump.ctx.stroke();
  }

  return {
    skinMap: textureFromCanvas(bank, albedo.canvas),
    skinNormal: normalTexture(bank, bump.canvas, 2.2),
    skinRough: textureFromCanvas(bank, rough.canvas, { srgb: false }),
  };
}

/* ------------------------------------------------------------------ */
/* 织物与刺绣                                                          */
/* ------------------------------------------------------------------ */

function buildRobe(bank: TextureBank, rng: Rng): Pick<TextureSet, 'robeMap' | 'robeNormal' | 'robeRough' | 'robeEmblem' | 'trimMap' | 'trimRough'> {
  const size = 1024;
  const albedo = makeCanvas(size, size);
  paintMottle(albedo.ctx, size, size, [13, 14, 15], 8, rng);
  const ctx = albedo.ctx;

  // 暗花云雷纹：近看有提花，远看只是会呼吸的黑。
  ctx.lineCap = 'round';
  for (let row = 0; row < 10; row += 1) {
    for (let col = 0; col < 10; col += 1) {
      const x = (col + 0.5) * (size / 10) + (row % 2 ? size / 20 : 0);
      const y = (row + 0.5) * (size / 10);
      ctx.strokeStyle = row % 3 === 0 ? 'rgba(113, 89, 49, 0.26)' : 'rgba(73, 71, 58, 0.22)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x - 18, y + 9);
      ctx.lineTo(x - 4, y + 9);
      ctx.lineTo(x - 4, y - 4);
      ctx.lineTo(x + 10, y - 4);
      ctx.lineTo(x + 10, y - 15);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x + 18, y + 5, 7, 0, Math.PI * 1.4);
      ctx.stroke();
    }
  }
  // 织物的细横纹。
  for (let i = 0; i < 320; i += 1) {
    ctx.strokeStyle = i % 4 === 0 ? 'rgba(201, 174, 112, 0.035)' : 'rgba(255,255,255,0.018)';
    ctx.beginPath();
    ctx.moveTo(0, i * 3.2);
    ctx.lineTo(size, i * 3.2 + (rng() - 0.5) * 3);
    ctx.stroke();
  }
  speckles(ctx, size, size, 2200, rng, 'rgb(180, 149, 86)', 0.015, 0.06, 1.1);
  scratches(ctx, size, size, 20, rng, 'rgba(221, 192, 128, 0.12)', 'rgba(0,0,0,0.3)');

  // 十二章纹金线徽章：日、月、星辰、山、龙、华虫等，抽象成礼制纹样。
  const emblemCanvas = makeCanvas(1024, 1024);
  const e = emblemCanvas.ctx;
  e.clearRect(0, 0, 1024, 1024);
  e.translate(512, 512);
  e.strokeStyle = '#c7a15b';
  e.fillStyle = '#b28a45';
  e.lineWidth = 3.5;
  e.shadowColor = 'rgba(255, 201, 111, 0.55)';
  e.shadowBlur = 8;
  e.beginPath();
  e.arc(0, 0, 395, 0, Math.PI * 2);
  e.stroke();
  e.lineWidth = 1.4;
  e.beginPath();
  e.arc(0, 0, 363, 0, Math.PI * 2);
  e.stroke();

  const symbols: Array<[number, number, string, (x: number, y: number) => void]> = [
    [0, -235, '日', (x, y) => {
      e.beginPath(); e.arc(x, y, 55, 0, Math.PI * 2); e.stroke();
      e.beginPath(); e.arc(x, y, 16, 0, Math.PI * 2); e.fill();
      for (let i = 0; i < 8; i += 1) {
        e.beginPath();
        e.moveTo(x + Math.cos(i * Math.PI / 4) * 62, y + Math.sin(i * Math.PI / 4) * 62);
        e.lineTo(x + Math.cos(i * Math.PI / 4) * 80, y + Math.sin(i * Math.PI / 4) * 80);
        e.stroke();
      }
    }],
    [238, -218, '月', (x, y) => {
      e.beginPath(); e.arc(x, y, 50, Math.PI * 0.35, Math.PI * 1.8); e.stroke();
      e.beginPath(); e.arc(x + 18, y - 5, 38, Math.PI * 0.35, Math.PI * 1.8); e.stroke();
      e.beginPath(); e.arc(x + 8, y + 6, 9, 0, Math.PI * 2); e.stroke();
    }],
    [-238, -218, '星辰', (x, y) => {
      for (let i = 0; i < 3; i += 1) {
        e.beginPath(); e.arc(x - 26 + i * 26, y - 22 + (i % 2) * 34, 6, 0, Math.PI * 2); e.fill();
      }
      e.beginPath(); e.moveTo(x - 30, y - 18); e.lineTo(x + 27, y + 18); e.stroke();
    }],
    [0, -95, '山', (x, y) => {
      e.beginPath();
      e.moveTo(x - 70, y + 42); e.lineTo(x - 28, y - 32); e.lineTo(x - 5, y + 8);
      e.lineTo(x + 22, y - 50); e.lineTo(x + 72, y + 42); e.closePath(); e.stroke();
      e.beginPath(); e.moveTo(x - 44, y + 22); e.lineTo(x + 43, y + 22); e.stroke();
    }],
    [0, 65, '龙', (x, y) => {
      e.beginPath();
      e.moveTo(x - 105, y + 20);
      e.bezierCurveTo(x - 50, y - 55, x - 20, y + 65, x + 18, y - 20);
      e.bezierCurveTo(x + 42, y - 60, x + 72, y + 15, x + 104, y - 12);
      e.stroke();
      e.beginPath(); e.arc(x + 90, y - 30, 7, 0, Math.PI * 2); e.stroke();
      for (let i = 0; i < 5; i += 1) {
        e.beginPath(); e.moveTo(x - 78 + i * 33, y + 6); e.lineTo(x - 50 + i * 33, y + 22); e.stroke();
      }
    }],
    [0, 225, '华虫', (x, y) => {
      e.beginPath(); e.ellipse(x - 45, y + 5, 30, 15, -0.4, 0, Math.PI * 2); e.stroke();
      e.beginPath(); e.arc(x + 5, y - 8, 14, 0, Math.PI * 2); e.stroke();
      e.beginPath(); e.moveTo(x + 18, y - 8); e.lineTo(x + 48, y - 20); e.lineTo(x + 34, y + 2); e.stroke();
      for (let i = 0; i < 4; i += 1) {
        e.beginPath(); e.moveTo(x + 38 + i * 9, y - 2); e.lineTo(x + 51 + i * 9, y + 26); e.stroke();
      }
    }],
  ];
  for (const [x, y, , draw] of symbols) {
    e.save();
    e.lineWidth = 2.2;
    draw(x, y);
    e.restore();
  }
  e.shadowBlur = 0;
  e.lineWidth = 1.2;
  for (let i = 0; i < 12; i += 1) {
    const angle = (i / 12) * Math.PI * 2;
    drawCloud(e, Math.cos(angle) * 335, Math.sin(angle) * 335, 24, 'rgba(190, 150, 78, 0.8)', 0.9, 1);
  }
  e.fillStyle = 'rgba(131, 28, 31, 0.45)';
  e.beginPath(); e.arc(0, -235, 33, 0, Math.PI * 2); e.fill();

  const robeNormal = makeCanvas(512, 512);
  paintMottle(robeNormal.ctx, 512, 512, [128, 128, 128], 12, rng);
  robeNormal.ctx.strokeStyle = 'rgba(70,70,70,0.4)';
  for (let row = 0; row < 10; row += 1) {
    for (let col = 0; col < 10; col += 1) {
      const x = (col + 0.5) * 51.2;
      const y = (row + 0.5) * 51.2;
      robeNormal.ctx.strokeRect(x - 10, y - 8, 18, 16);
    }
  }

  const rough = makeCanvas(512, 512);
  paintMottle(rough.ctx, 512, 512, [144, 144, 144], 18, rng);
  rough.ctx.fillStyle = 'rgba(255,255,255,0.22)';
  for (let i = 0; i < 70; i += 1) {
    rough.ctx.fillRect(rng() * 512, rng() * 512, 10 + rng() * 80, 0.5 + rng() * 2);
  }

  // 金红滚边。
  const trimCanvas = makeCanvas(1024, 192);
  const t = trimCanvas.ctx;
  const grad = t.createLinearGradient(0, 0, 0, 192);
  grad.addColorStop(0, '#2a0b0c');
  grad.addColorStop(0.16, '#7c1d20');
  grad.addColorStop(0.42, '#2d0c0b');
  grad.addColorStop(0.54, '#c19a50');
  grad.addColorStop(0.62, '#e1c37d');
  grad.addColorStop(0.7, '#74522a');
  grad.addColorStop(1, '#160a09');
  t.fillStyle = grad;
  t.fillRect(0, 0, 1024, 192);
  for (let i = 0; i < 12; i += 1) {
    drawCloud(t, i * 92 + 45, 104, 26, 'rgba(232, 195, 119, 0.72)', 0.9, 1.1);
  }
  t.strokeStyle = 'rgba(231, 198, 126, 0.48)';
  t.lineWidth = 1.2;
  for (let i = 0; i < 1024; i += 16) {
    t.beginPath(); t.moveTo(i, 22); t.lineTo(i + 8, 14); t.lineTo(i + 16, 22); t.stroke();
  }
  scratches(t, 1024, 192, 24, rng, 'rgba(255,255,255,0.2)', 'rgba(0,0,0,0.35)');

  return {
    robeMap: textureFromCanvas(bank, albedo.canvas, { repeat: [2, 2] }),
    robeNormal: textureFromCanvas(bank, robeNormal.canvas, { srgb: false, repeat: [2, 2] }),
    robeRough: textureFromCanvas(bank, rough.canvas, { srgb: false, repeat: [2, 2] }),
    robeEmblem: textureFromCanvas(bank, emblemCanvas.canvas, { wrap: 'clamp' }),
    trimMap: textureFromCanvas(bank, trimCanvas.canvas, { repeat: [2, 1] }),
    trimRough: textureFromCanvas(bank, trimCanvas.canvas, { srgb: false, repeat: [2, 1] }),
  };
}

function buildCurtain(bank: TextureBank, rng: Rng): Pick<TextureSet, 'curtainMap' | 'curtainNormal' | 'curtainRough'> {
  const width = 512;
  const height = 1024;
  const map = makeCanvas(width, height);
  paintMottle(map.ctx, width, height, [85, 10, 13], 20, rng, 5);
  const ctx = map.ctx;
  // 织锦暗纹。
  for (let y = 80; y < height; y += 150) {
    for (let x = 30; x < width; x += 120) {
      drawCloud(ctx, x + (y % 2 ? 40 : 0), y, 48, 'rgba(168, 116, 54, 0.28)', 0.8, 1.4);
    }
  }
  ctx.strokeStyle = 'rgba(200, 155, 78, 0.32)';
  ctx.lineWidth = 2;
  ctx.strokeRect(18, 18, width - 36, height - 36);
  ctx.strokeStyle = 'rgba(200, 155, 78, 0.16)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 14; i += 1) {
    ctx.beginPath();
    ctx.moveTo(0, height * 0.25 + i * 6);
    ctx.bezierCurveTo(width * 0.3, height * 0.2 + i * 8, width * 0.7, height * 0.32 + i * 4, width, height * 0.24 + i * 7);
    ctx.stroke();
  }
  // 大块褪色与湿痕。
  for (let i = 0; i < 14; i += 1) {
    const x = rng() * width;
    const y = rng() * height;
    const r = 30 + rng() * 140;
    const stain = ctx.createRadialGradient(x, y, 0, x, y, r);
    stain.addColorStop(0, `rgba(28, 9, 8, ${0.04 + rng() * 0.12})`);
    stain.addColorStop(1, 'rgba(28, 9, 8, 0)');
    ctx.fillStyle = stain;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  speckles(ctx, width, height, 2000, rng, 'rgb(220, 170, 100)', 0.02, 0.1, 1.4);
  scratches(ctx, width, height, 26, rng, 'rgba(255, 215, 160, 0.12)', 'rgba(0,0,0,0.3)');

  const normal = makeCanvas(256, 512);
  normal.ctx.fillStyle = '#808080';
  normal.ctx.fillRect(0, 0, 256, 512);
  for (let x = 0; x < 256; x += 8) {
    normal.ctx.fillStyle = x % 16 === 0 ? 'rgba(48,48,48,0.25)' : 'rgba(210,210,210,0.18)';
    normal.ctx.fillRect(x, 0, 4, 512);
  }

  const rough = makeCanvas(256, 512);
  paintMottle(rough.ctx, 256, 512, [190, 190, 190], 16, rng);

  return {
    curtainMap: textureFromCanvas(bank, map.canvas, { repeat: [1, 1] }),
    curtainNormal: textureFromCanvas(bank, normal.canvas, { srgb: false }),
    curtainRough: textureFromCanvas(bank, rough.canvas, { srgb: false }),
  };
}

/* ------------------------------------------------------------------ */
/* 漆、石、金属                                                        */
/* ------------------------------------------------------------------ */

function buildLacquer(bank: TextureBank, rng: Rng): Pick<TextureSet, 'lacquerMap' | 'lacquerNormal' | 'lacquerRough' | 'columnMap' | 'columnNormal' | 'columnRough' | 'goldMap' | 'goldRough'> {
  const size = 512;
  const map = makeCanvas(size, size);
  paintMottle(map.ctx, size, size, [8, 9, 10], 7, rng);
  const ctx = map.ctx;
  ctx.strokeStyle = 'rgba(73, 28, 22, 0.16)';
  for (let i = 0; i < 25; i += 1) {
    ctx.lineWidth = 0.5 + rng();
    ctx.beginPath();
    const x = rng() * size;
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(x + 20, size * 0.3, x - 20, size * 0.7, x + rng() * 12, size);
    ctx.stroke();
  }
  speckles(ctx, size, size, 1400, rng, 'rgb(193, 190, 175)', 0.015, 0.1, 1.2);
  scratches(ctx, size, size, 30, rng, 'rgba(220, 215, 196, 0.16)', 'rgba(0,0,0,0.4)');

  const height = makeCanvas(512, 512);
  height.ctx.fillStyle = '#777777';
  height.ctx.fillRect(0, 0, 512, 512);
  scratches(height.ctx, 512, 512, 45, rng, 'rgba(230,230,230,0.35)', 'rgba(20,20,20,0.4)');

  const rough = makeCanvas(512, 512);
  paintMottle(rough.ctx, 512, 512, [70, 70, 70], 20, rng);
  rough.ctx.fillStyle = 'rgba(200,200,200,0.1)';
  for (let i = 0; i < 45; i += 1) {
    rough.ctx.beginPath();
    rough.ctx.ellipse(rng() * 512, rng() * 512, 10 + rng() * 65, 3 + rng() * 22, rng(), 0, Math.PI * 2);
    rough.ctx.fill();
  }

  // 立柱：黑漆为底，红金云纹箍带。长宽比适合圆柱纵向展开。
  const column = makeCanvas(512, 2048);
  paintMottle(column.ctx, 512, 2048, [7, 8, 8], 6, rng);
  const c = column.ctx;
  c.fillStyle = 'rgba(108, 20, 20, 0.52)';
  c.fillRect(0, 0, 512, 118);
  c.fillRect(0, 1930, 512, 118);
  const bandY = [118, 250, 520, 1450, 1800, 1930];
  for (const y of bandY) {
    c.fillStyle = 'rgba(137, 27, 25, 0.42)';
    c.fillRect(0, y, 512, 34);
    c.strokeStyle = 'rgba(206, 168, 92, 0.7)';
    c.lineWidth = 2.2;
    c.beginPath(); c.moveTo(0, y + 3); c.lineTo(512, y + 3); c.stroke();
    c.beginPath(); c.moveTo(0, y + 31); c.lineTo(512, y + 31); c.stroke();
    for (let x = 18; x < 512; x += 44) {
      c.beginPath();
      c.moveTo(x, y + 17);
      c.lineTo(x + 10, y + 7);
      c.lineTo(x + 20, y + 17);
      c.lineTo(x + 10, y + 27);
      c.closePath();
      c.strokeStyle = 'rgba(209, 172, 96, 0.55)';
      c.stroke();
    }
  }
  // 纵向金线。
  for (const x of [36, 476]) {
    c.strokeStyle = 'rgba(185, 144, 73, 0.35)';
    c.lineWidth = 2;
    c.beginPath(); c.moveTo(x, 140); c.lineTo(x, 1910); c.stroke();
  }
  // 中部盘龙云纹。
  for (let i = 0; i < 8; i += 1) {
    const y = 680 + i * 95;
    drawCloud(c, i % 2 ? 350 : 140, y, 58, 'rgba(167, 133, 68, 0.42)', 0.9, 1.2);
  }
  c.strokeStyle = 'rgba(177, 139, 71, 0.42)';
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(80, 700);
  c.bezierCurveTo(390, 810, 110, 1180, 430, 1340);
  c.stroke();
  for (let i = 0; i < 12; i += 1) {
    drawCloud(c, 256 + Math.sin(i * 1.8) * 155, 760 + i * 52, 20, 'rgba(195, 158, 87, 0.38)', 0.9, 1);
  }
  scratches(c, 512, 2048, 55, rng, 'rgba(221, 210, 185, 0.13)', 'rgba(0,0,0,0.42)');
  speckles(c, 512, 2048, 2100, rng, 'rgb(188, 173, 143)', 0.01, 0.07, 1.2);

  const columnHeight = makeCanvas(256, 1024);
  paintMottle(columnHeight.ctx, 256, 1024, [128, 128, 128], 9, rng);
  scratches(columnHeight.ctx, 256, 1024, 50, rng, 'rgba(230,230,230,0.2)', 'rgba(20,20,20,0.45)');
  columnHeight.ctx.fillStyle = 'rgba(220,220,220,0.22)';
  for (let i = 0; i < 20; i += 1) columnHeight.ctx.fillRect(0, 280 + i * 80, 256, 6);

  const columnRough = makeCanvas(256, 1024);
  paintMottle(columnRough.ctx, 256, 1024, [85, 85, 85], 18, rng);
  columnRough.ctx.fillStyle = 'rgba(220,220,220,0.15)';
  for (let i = 0; i < 25; i += 1) {
    columnRough.ctx.fillRect(rng() * 256, rng() * 1024, 2 + rng() * 16, 10 + rng() * 90);
  }

  const gold = makeCanvas(512, 512);
  paintMottle(gold.ctx, 512, 512, [154, 117, 52], 24, rng, 8);
  for (let i = 0; i < 70; i += 1) {
    const x = rng() * 512;
    const y = rng() * 512;
    const r = 2 + rng() * 18;
    const patina = gold.ctx.createRadialGradient(x, y, 0, x, y, r);
    patina.addColorStop(0, `rgba(37, 60, 46, ${0.08 + rng() * 0.25})`);
    patina.addColorStop(1, 'rgba(37, 60, 46, 0)');
    gold.ctx.fillStyle = patina;
    gold.ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  speckles(gold.ctx, 512, 512, 1800, rng, 'rgb(50, 44, 30)', 0.02, 0.12, 1.5);
  const goldRough = makeCanvas(256, 256);
  paintMottle(goldRough.ctx, 256, 256, [96, 96, 96], 30, rng);

  return {
    lacquerMap: textureFromCanvas(bank, map.canvas, { repeat: [2, 2] }),
    lacquerNormal: normalTexture(bank, height.canvas, 1.4, [2, 2]),
    lacquerRough: textureFromCanvas(bank, rough.canvas, { srgb: false, repeat: [2, 2] }),
    columnMap: textureFromCanvas(bank, column.canvas),
    columnNormal: normalTexture(bank, columnHeight.canvas, 1.8),
    columnRough: textureFromCanvas(bank, columnRough.canvas, { srgb: false }),
    goldMap: textureFromCanvas(bank, gold.canvas),
    goldRough: textureFromCanvas(bank, goldRough.canvas, { srgb: false }),
  };
}

function buildFloor(bank: TextureBank, rng: Rng): Pick<TextureSet, 'floorMap' | 'floorNormal' | 'floorRough' | 'wallMap' | 'wallNormal' | 'wallRough'> {
  const size = 1024;
  const map = makeCanvas(size, size);
  const ctx = map.ctx;
  ctx.fillStyle = '#101011';
  ctx.fillRect(0, 0, size, size);
  // 4 × 4 秦砖。每块砖颜色略有差异，边缘有缺口和磨圆的倒角。
  const cols = 4;
  const rows = 4;
  const gap = 10;
  const brickW = (size - gap * (cols + 1)) / cols;
  const brickH = (size - gap * (rows + 1)) / rows;
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const x = gap + col * (brickW + gap);
      const y = gap + row * (brickH + gap);
      const shade = 20 + rng() * 10;
      const grad = ctx.createLinearGradient(x, y, x + brickW, y + brickH);
      grad.addColorStop(0, `rgb(${shade + 8},${shade + 8},${shade + 9})`);
      grad.addColorStop(0.52, `rgb(${shade + 2},${shade + 1},${shade + 1})`);
      grad.addColorStop(1, `rgb(${shade - 4},${shade - 5},${shade - 4})`);
      ctx.fillStyle = grad;
      roundRect(ctx, x + 2, y + 2, brickW - 4, brickH - 4, 4 + rng() * 4);
      ctx.fill();
      // 砖面水渍。
      for (let i = 0; i < 5; i += 1) {
        const sx = x + rng() * brickW;
        const sy = y + rng() * brickH;
        const stain = ctx.createRadialGradient(sx, sy, 0, sx, sy, 20 + rng() * 80);
        stain.addColorStop(0, `rgba(25, 35, 28, ${0.02 + rng() * 0.14})`);
        stain.addColorStop(1, 'rgba(25, 35, 28, 0)');
        ctx.fillStyle = stain;
        ctx.fillRect(sx - 100, sy - 100, 200, 200);
      }
      // 裂纹。
      if (rng() > 0.35) {
        ctx.strokeStyle = 'rgba(0,0,0,0.45)';
        ctx.lineWidth = 0.7 + rng() * 1.3;
        let px = x + rng() * brickW;
        let py = y + rng() * brickH;
        ctx.beginPath();
        ctx.moveTo(px, py);
        for (let step = 0; step < 5; step += 1) {
          px += (rng() - 0.5) * 50;
          py += (rng() - 0.5) * 55;
          ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
      // 砖侧高光。
      ctx.strokeStyle = 'rgba(185, 173, 141, 0.045)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 4, y + 4, brickW - 8, brickH - 8);
    }
  }
  speckles(ctx, size, size, 3600, rng, 'rgb(192, 174, 132)', 0.015, 0.1, 1.8);
  scratches(ctx, size, size, 55, rng, 'rgba(206, 198, 176, 0.09)', 'rgba(0,0,0,0.25)');

  const rough = makeCanvas(512, 512);
  paintMottle(rough.ctx, 512, 512, [75, 75, 75], 40, rng);
  // 潮湿的暗斑更光滑，灯会拉出长反光。
  for (let i = 0; i < 35; i += 1) {
    const x = rng() * 512;
    const y = rng() * 512;
    const r = 15 + rng() * 80;
    const patch = rough.ctx.createRadialGradient(x, y, 0, x, y, r);
    patch.addColorStop(0, 'rgba(24,24,24,0.5)');
    patch.addColorStop(1, 'rgba(24,24,24,0)');
    rough.ctx.fillStyle = patch;
    rough.ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  const height = makeCanvas(512, 512);
  height.ctx.fillStyle = '#b0b0b0';
  height.ctx.fillRect(0, 0, 512, 512);
  height.ctx.fillStyle = '#303030';
  for (let i = 0; i < 4; i += 1) {
    height.ctx.fillRect(i * 128 + 2, 0, 7, 512);
    height.ctx.fillRect(0, i * 128 + 2, 512, 7);
  }
  scratches(height.ctx, 512, 512, 60, rng, 'rgba(235,235,235,0.3)', 'rgba(20,20,20,0.4)');

  // 壁板：黑漆、红框、金云，湿冷反光。
  const wall = makeCanvas(512, 1024);
  paintMottle(wall.ctx, 512, 1024, [9, 9, 9], 6, rng);
  const w = wall.ctx;
  w.fillStyle = 'rgba(95, 15, 17, 0.36)';
  w.fillRect(36, 80, 440, 864);
  w.strokeStyle = 'rgba(167, 126, 62, 0.55)';
  w.lineWidth = 3;
  w.strokeRect(48, 92, 416, 840);
  w.strokeStyle = 'rgba(167, 126, 62, 0.28)';
  w.lineWidth = 1;
  w.strokeRect(64, 108, 384, 808);
  for (let i = 0; i < 4; i += 1) {
    drawCloud(w, 256, 220 + i * 190, 80, 'rgba(173, 136, 69, 0.2)', 0.85, 1);
  }
  for (let i = 0; i < 4; i += 1) {
    w.fillStyle = 'rgba(178, 137, 69, 0.4)';
    w.beginPath();
    w.arc(256, 240 + i * 190, 5, 0, Math.PI * 2);
    w.fill();
  }
  scratches(w, 512, 1024, 35, rng, 'rgba(210,200,170,0.1)', 'rgba(0,0,0,0.35)');
  const wallNormal = makeCanvas(256, 512);
  paintMottle(wallNormal.ctx, 256, 512, [128, 128, 128], 12, rng);
  const wallRough = makeCanvas(256, 512);
  paintMottle(wallRough.ctx, 256, 512, [120, 120, 120], 20, rng);

  return {
    floorMap: textureFromCanvas(bank, map.canvas, { repeat: [5, 7] }),
    floorNormal: normalTexture(bank, height.canvas, 2.4, [5, 7]),
    floorRough: textureFromCanvas(bank, rough.canvas, { srgb: false, repeat: [5, 7] }),
    wallMap: textureFromCanvas(bank, wall.canvas),
    wallNormal: normalTexture(bank, wallNormal.canvas, 1.2),
    wallRough: textureFromCanvas(bank, wallRough.canvas, { srgb: false }),
  };
}

function buildMetal(bank: TextureBank, rng: Rng): Pick<TextureSet, 'bronzeMap' | 'bronzeNormal' | 'bronzeRough' | 'rustMap' | 'rustNormal' | 'rustRough'> {
  const bronze = makeCanvas(512, 512);
  paintMottle(bronze.ctx, 512, 512, [77, 61, 37], 30, rng, 4);
  const ctx = bronze.ctx;
  for (let i = 0; i < 150; i += 1) {
    const x = rng() * 512;
    const y = rng() * 512;
    const radius = 2 + rng() * 30;
    const patina = ctx.createRadialGradient(x, y, 0, x, y, radius);
    const green = rng() > 0.35;
    patina.addColorStop(0, green ? `rgba(49, 91, 72, ${0.08 + rng() * 0.4})` : `rgba(88, 48, 25, ${0.08 + rng() * 0.3})`);
    patina.addColorStop(1, green ? 'rgba(49, 91, 72, 0)' : 'rgba(88, 48, 25, 0)');
    ctx.fillStyle = patina;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  speckles(ctx, 512, 512, 4000, rng, 'rgb(24, 31, 23)', 0.04, 0.2, 1.5);
  speckles(ctx, 512, 512, 1600, rng, 'rgb(190, 167, 107)', 0.02, 0.12, 1);

  const bn = makeCanvas(256, 256);
  paintMottle(bn.ctx, 256, 256, [128, 128, 128], 34, rng);
  speckles(bn.ctx, 256, 256, 1200, rng, '#202020', 0.2, 0.7, 2);
  const br = makeCanvas(256, 256);
  paintMottle(br.ctx, 256, 256, [166, 166, 166], 26, rng);

  const rust = makeCanvas(512, 512);
  paintMottle(rust.ctx, 512, 512, [66, 58, 49], 24, rng, 6);
  for (let i = 0; i < 140; i += 1) {
    const x = rng() * 512;
    const y = rng() * 512;
    const radius = 2 + rng() * 36;
    const spot = rust.ctx.createRadialGradient(x, y, 0, x, y, radius);
    spot.addColorStop(0, `rgba(102, 44, 22, ${0.15 + rng() * 0.5})`);
    spot.addColorStop(0.55, `rgba(80, 35, 20, ${0.1 + rng() * 0.25})`);
    spot.addColorStop(1, 'rgba(80, 35, 20, 0)');
    rust.ctx.fillStyle = spot;
    rust.ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  speckles(rust.ctx, 512, 512, 2600, rng, 'rgb(29, 25, 20)', 0.04, 0.2, 1.8);
  scratches(rust.ctx, 512, 512, 40, rng, 'rgba(201, 194, 178, 0.17)', 'rgba(0,0,0,0.3)');

  const rn = makeCanvas(256, 256);
  paintMottle(rn.ctx, 256, 256, [128, 128, 128], 46, rng);
  const rr = makeCanvas(256, 256);
  paintMottle(rr.ctx, 256, 256, [190, 190, 190], 30, rng);

  return {
    bronzeMap: textureFromCanvas(bank, bronze.canvas),
    bronzeNormal: normalTexture(bank, bn.canvas, 2.4),
    bronzeRough: textureFromCanvas(bank, br.canvas, { srgb: false }),
    rustMap: textureFromCanvas(bank, rust.canvas),
    rustNormal: normalTexture(bank, rn.canvas, 2.6),
    rustRough: textureFromCanvas(bank, rr.canvas, { srgb: false }),
  };
}

/* ------------------------------------------------------------------ */
/* 摇摇车塑料                                                          */
/* ------------------------------------------------------------------ */

function buildPlastic(bank: TextureBank, rng: Rng): Pick<TextureSet, 'plasticMap' | 'plasticNormal' | 'plasticRough' | 'vinylMap' | 'vinylNormal' | 'vinylRough'> {
  const size = 1024;
  const plastic = makeCanvas(size, size);
  paintMottle(plastic.ctx, size, size, [205, 196, 165], 16, rng, 10);
  const ctx = plastic.ctx;
  // 日晒发黄：从奶白过渡到旧象牙黄。
  const yellow = ctx.createLinearGradient(0, 0, size, size);
  yellow.addColorStop(0, 'rgba(230, 215, 174, 0.15)');
  yellow.addColorStop(0.5, 'rgba(194, 171, 123, 0.12)');
  yellow.addColorStop(1, 'rgba(238, 224, 188, 0.06)');
  ctx.fillStyle = yellow;
  ctx.fillRect(0, 0, size, size);

  // 塑料流痕。
  for (let i = 0; i < 90; i += 1) {
    ctx.strokeStyle = `rgba(${140 + rng() * 40},${122 + rng() * 35},${82 + rng() * 30},${0.02 + rng() * 0.06})`;
    ctx.lineWidth = 1 + rng() * 8;
    const x = rng() * size;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(x + 30, size * 0.3, x - 30, size * 0.7, x + rng() * 20, size);
    ctx.stroke();
  }
  scratches(ctx, size, size, 115, rng, 'rgba(255, 250, 224, 0.33)', 'rgba(105, 87, 63, 0.36)');
  speckles(ctx, size, size, 2100, rng, 'rgb(99, 78, 54)', 0.02, 0.11, 2.2);
  speckles(ctx, size, size, 220, rng, 'rgb(72, 58, 39)', 0.04, 0.22, 4.8);
  // 黑霉 / 手印污渍。
  for (let i = 0; i < 22; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const radius = 4 + rng() * 28;
    const stain = ctx.createRadialGradient(x, y, 0, x, y, radius);
    stain.addColorStop(0, `rgba(50, 43, 31, ${0.03 + rng() * 0.11})`);
    stain.addColorStop(1, 'rgba(50, 43, 31, 0)');
    ctx.fillStyle = stain;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  // 合模线附近更容易积灰，画一条纵向的脏边。
  const seam = ctx.createLinearGradient(size * 0.48, 0, size * 0.56, 0);
  seam.addColorStop(0, 'rgba(73, 63, 47, 0)');
  seam.addColorStop(0.5, 'rgba(73, 63, 47, 0.12)');
  seam.addColorStop(1, 'rgba(73, 63, 47, 0)');
  ctx.fillStyle = seam;
  ctx.fillRect(size * 0.48, 0, size * 0.08, size);

  const height = makeCanvas(512, 512);
  paintMottle(height.ctx, 512, 512, [128, 128, 128], 18, rng);
  scratches(height.ctx, 512, 512, 100, rng, 'rgba(30,30,30,0.5)', 'rgba(235,235,235,0.2)');
  speckles(height.ctx, 512, 512, 800, rng, '#303030', 0.2, 0.7, 2);

  const rough = makeCanvas(512, 512);
  paintMottle(rough.ctx, 512, 512, [153, 153, 153], 26, rng);
  rough.ctx.fillStyle = 'rgba(245,245,245,0.22)';
  for (let i = 0; i < 60; i += 1) {
    rough.ctx.fillRect(rng() * 512, rng() * 512, 4 + rng() * 80, 0.4 + rng() * 2);
  }
  for (let i = 0; i < 22; i += 1) {
    const x = rng() * 512;
    const y = rng() * 512;
    const r = 5 + rng() * 30;
    const stain = rough.ctx.createRadialGradient(x, y, 0, x, y, r);
    stain.addColorStop(0, 'rgba(255,255,255,0.18)');
    stain.addColorStop(1, 'rgba(255,255,255,0)');
    rough.ctx.fillStyle = stain;
    rough.ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  const vinyl = makeCanvas(512, 512);
  paintMottle(vinyl.ctx, 512, 512, [92, 19, 22], 12, rng, 4);
  const v = vinyl.ctx;
  // 裂开的红色人造革。
  for (let i = 0; i < 65; i += 1) {
    v.strokeStyle = `rgba(34, 11, 11, ${0.18 + rng() * 0.4})`;
    v.lineWidth = 0.5 + rng() * 1.5;
    let x = rng() * 512;
    let y = rng() * 512;
    v.beginPath();
    v.moveTo(x, y);
    for (let step = 0; step < 4; step += 1) {
      x += (rng() - 0.5) * 60;
      y += (rng() - 0.5) * 36;
      v.lineTo(x, y);
    }
    v.stroke();
  }
  speckles(v, 512, 512, 950, rng, 'rgb(174, 118, 94)', 0.02, 0.12, 2);
  speckles(v, 512, 512, 500, rng, 'rgb(36, 16, 13)', 0.03, 0.15, 2.2);
  scratches(v, 512, 512, 30, rng, 'rgba(243, 180, 140, 0.2)', 'rgba(30,5,5,0.3)');

  const vinylHeight = makeCanvas(256, 256);
  paintMottle(vinylHeight.ctx, 256, 256, [128, 128, 128], 28, rng);
  scratches(vinylHeight.ctx, 256, 256, 55, rng, 'rgba(20,20,20,0.5)', 'rgba(240,240,240,0.2)');
  const vinylRough = makeCanvas(256, 256);
  paintMottle(vinylRough.ctx, 256, 256, [180, 180, 180], 36, rng);

  return {
    plasticMap: textureFromCanvas(bank, plastic.canvas, { repeat: [1, 1] }),
    plasticNormal: normalTexture(bank, height.canvas, 2.1),
    plasticRough: textureFromCanvas(bank, rough.canvas, { srgb: false }),
    vinylMap: textureFromCanvas(bank, vinyl.canvas, { repeat: [2, 2] }),
    vinylNormal: normalTexture(bank, vinylHeight.canvas, 2.2, [2, 2]),
    vinylRough: textureFromCanvas(bank, vinylRough.canvas, { srgb: false, repeat: [2, 2] }),
  };
}

/* ------------------------------------------------------------------ */
/* 贴纸、幡、眼睛与粒子                                                */
/* ------------------------------------------------------------------ */

/**
 * 御座后的黑漆金屏。不是一张壁纸：外框、云纹、十二枚圆徽与中央的「秦」
 * 都按礼制位置排布，让镜头无论从哪个角度都能看到一张完整的背景。
 */
function buildScreen(bank: TextureBank, rng: Rng): Pick<TextureSet, 'screenMap' | 'screenRough'> {
  const width = 1536;
  const height = 1024;
  const canvas = makeCanvas(width, height);
  const ctx = canvas.ctx;
  paintMottle(ctx, width, height, [8, 9, 10], 5, rng);
  const gold = 'rgba(205, 166, 92, 0.92)';
  const dimGold = 'rgba(168, 126, 64, 0.68)';

  // 竖向木纹与漆面细伤。
  for (let i = 0; i < 180; i += 1) {
    ctx.strokeStyle = `rgba(190, 160, 105, ${0.015 + rng() * 0.025})`;
    ctx.lineWidth = 0.6 + rng() * 1.4;
    const x = rng() * width;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(x + (rng() - 0.5) * 8, height * 0.33, x + (rng() - 0.5) * 10, height * 0.66, x + (rng() - 0.5) * 5, height);
    ctx.stroke();
  }

  ctx.strokeStyle = gold;
  ctx.lineWidth = 7;
  ctx.strokeRect(40, 40, width - 80, height - 80);
  ctx.lineWidth = 2;
  ctx.strokeRect(62, 62, width - 124, height - 124);
  ctx.strokeStyle = dimGold;
  ctx.lineWidth = 1.2;
  ctx.strokeRect(78, 78, width - 156, height - 156);

  // 四角与边框中段的云纹。
  for (const [x, y, s] of [
    [96, 96, 34], [width - 96, 96, 34], [96, height - 96, 34], [width - 96, height - 96, 34],
    [width / 2, 92, 26], [width / 2, height - 92, 26],
  ] as const) {
    drawCloud(ctx, x, y, s, gold, 0.9, 1.4);
  }

  // 两侧的立式云雷带。
  for (const x of [168, width - 168]) {
    ctx.strokeStyle = dimGold;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, 150);
    ctx.lineTo(x, height - 150);
    ctx.stroke();
    for (let i = 0; i < 7; i += 1) {
      drawCloud(ctx, x, 184 + i * 112, 21, gold, 0.7, 1.2);
    }
  }

  // 中央的礼制圆徽。
  ctx.save();
  ctx.translate(width / 2, height / 2 + 12);
  ctx.shadowColor = 'rgba(255, 202, 116, 0.35)';
  ctx.shadowBlur = 8;
  ctx.strokeStyle = gold;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(0, 0, 302, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 274, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 246, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 12; i += 1) {
    const angle = (i / 12) * Math.PI * 2;
    drawCloud(ctx, Math.cos(angle) * 288, Math.sin(angle) * 288, 20, gold, 0.78, 1.3);
    ctx.strokeStyle = dimGold;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(Math.cos(angle) * 258, Math.sin(angle) * 258);
    ctx.lineTo(Math.cos(angle) * 270, Math.sin(angle) * 270);
    ctx.stroke();
  }
  ctx.shadowBlur = 0;
  ctx.fillStyle = gold;
  ctx.font = '700 232px "Songti SC", "STSong", "Noto Serif SC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('秦', 0, 18);
  // 「秦」下面的小印。
  ctx.strokeStyle = gold;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(-40, 158, 80, 78);
  ctx.font = '600 30px "Songti SC", "STSong", serif';
  ctx.fillText('受命', 0, 180);
  ctx.fillText('于天', 0, 212);
  ctx.restore();

  // 顶部与底部的横带。
  for (const y of [118, height - 118]) {
    ctx.strokeStyle = dimGold;
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 12; i += 1) {
      const x = 230 + i * 96;
      ctx.strokeRect(x - 18, y - 16, 36, 32);
    }
  }

  // 旧漆的磨损与积灰。
  speckles(ctx, width, height, 1400, rng, 'rgb(190, 158, 102)', 0.015, 0.06, 1.5);
  scratches(ctx, width, height, 26, rng, 'rgba(218, 186, 128, 0.2)', 'rgba(0,0,0,0.4)');

  const rough = makeCanvas(512, 512);
  paintMottle(rough.ctx, 512, 512, [150, 150, 150], 16, rng);
  rough.ctx.fillStyle = 'rgba(255,255,255,0.16)';
  for (let i = 0; i < 70; i += 1) {
    rough.ctx.fillRect(rng() * 512, rng() * 512, 8 + rng() * 80, 0.5 + rng() * 2);
  }

  return {
    screenMap: textureFromCanvas(bank, canvas.canvas, { wrap: 'clamp' }),
    screenRough: textureFromCanvas(bank, rough.canvas, { srgb: false }),
  };
}

function buildDecals(bank: TextureBank, rng: Rng): Pick<TextureSet, 'sheepSticker' | 'warningSticker' | 'starSticker' | 'banner' | 'iris' | 'glow' | 'dust' | 'smoke' | 'coin'> {
  // 喜羊羊贴纸：用旧印刷品的褪色红黄蓝，边缘被手抠掉。
  const sheep = makeCanvas(512, 512);
  const s = sheep.ctx;
  s.clearRect(0, 0, 512, 512);
  s.save();
  s.translate(256, 230);
  s.fillStyle = 'rgba(246, 232, 193, 0.88)';
  const fluff = [[0, -86, 82], [-83, -34, 61], [83, -34, 61], [-70, 56, 58], [72, 56, 58], [0, 66, 70]];
  for (const [x, y, r] of fluff) {
    s.beginPath(); s.arc(x, y, r, 0, Math.PI * 2); s.fill();
  }
  s.fillStyle = '#eee4c7';
  s.beginPath(); s.ellipse(0, 10, 118, 92, 0, 0, Math.PI * 2); s.fill();
  s.fillStyle = '#181612';
  s.beginPath(); s.arc(-41, 2, 13, 0, Math.PI * 2); s.fill();
  s.beginPath(); s.arc(41, 2, 13, 0, Math.PI * 2); s.fill();
  s.strokeStyle = '#8b271e';
  s.lineWidth = 7;
  s.beginPath(); s.arc(0, 16, 52, 0.18, Math.PI - 0.18); s.stroke();
  s.fillStyle = '#c83329';
  s.beginPath(); s.moveTo(0, 68); s.lineTo(-15, 48); s.lineTo(15, 48); s.closePath(); s.fill();
  s.fillStyle = 'rgba(224, 80, 52, 0.9)';
  s.font = '700 92px "Songti SC", "Noto Serif SC", serif';
  s.textAlign = 'center';
  s.fillText('喜羊羊', 0, 198);
  s.font = '600 22px "PingFang SC", sans-serif';
  s.fillStyle = 'rgba(49, 62, 76, 0.8)';
  s.fillText('PLEASE HOLD TIGHT', 0, 235);
  s.restore();
  // 彩虹。
  const rainbowColors = ['#b23b33', '#c78436', '#b5a346', '#507b63', '#405c80', '#6e4b77'];
  rainbowColors.forEach((color, index) => {
    s.strokeStyle = color;
    s.globalAlpha = 0.55;
    s.lineWidth = 9;
    s.beginPath();
    s.arc(256, 410, 150 + index * 9, Math.PI * 1.08, Math.PI * 1.92);
    s.stroke();
  });
  s.globalAlpha = 1;
  s.fillStyle = 'rgba(214, 165, 56, 0.8)';
  for (let i = 0; i < 5; i += 1) {
    const x = 58 + i * 86;
    const y = 84 + (i % 2) * 26;
    s.save();
    s.translate(x, y);
    s.beginPath();
    for (let p = 0; p < 10; p += 1) {
      const radius = p % 2 === 0 ? 15 : 6;
      const angle = (p / 10) * Math.PI * 2 - Math.PI / 2;
      if (p === 0) s.moveTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
      else s.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
    }
    s.closePath(); s.fill();
    s.restore();
  }
  wearAlpha(s, 512, 512, rng, 160);
  scratches(s, 512, 512, 44, rng, 'rgba(255,250,230,0.4)', 'rgba(20,20,15,0.3)');

  // 安全须知贴纸。
  const warning = makeCanvas(512, 320);
  const w = warning.ctx;
  w.clearRect(0, 0, 512, 320);
  roundRect(w, 8, 8, 496, 304, 18);
  w.fillStyle = 'rgba(219, 205, 164, 0.82)';
  w.fill();
  w.strokeStyle = 'rgba(104, 77, 39, 0.5)';
  w.lineWidth = 4;
  w.stroke();
  w.fillStyle = 'rgba(111, 23, 20, 0.78)';
  w.fillRect(20, 22, 472, 78);
  w.fillStyle = 'rgba(232, 215, 171, 0.88)';
  w.font = '700 38px "Songti SC", serif';
  w.textAlign = 'center';
  w.fillText('安 全 须 知', 256, 75);
  w.fillStyle = 'rgba(42, 35, 26, 0.76)';
  w.font = '500 29px "Songti SC", serif';
  w.textAlign = 'left';
  w.fillText('限乘一人 · 投币一元', 55, 150);
  w.fillText('请坐稳扶好，勿将头手伸出', 55, 196);
  w.fillText('本机为怀旧陈列，不设找零', 55, 242);
  w.font = '600 20px "PingFang SC", sans-serif';
  w.fillStyle = 'rgba(128, 44, 34, 0.7)';
  w.fillText('咸丰玩具厂 · 1998', 326, 283);
  for (let i = 0; i < 20; i += 1) {
    w.strokeStyle = 'rgba(97, 74, 43, 0.25)';
    w.lineWidth = 0.5 + rng();
    w.beginPath();
    w.moveTo(20 + rng() * 470, 110 + rng() * 180);
    w.lineTo(20 + rng() * 470, 110 + rng() * 180);
    w.stroke();
  }
  wearAlpha(w, 512, 320, rng, 170);

  const stars = makeCanvas(512, 512);
  const st = stars.ctx;
  st.clearRect(0, 0, 512, 512);
  for (let i = 0; i < 8; i += 1) {
    const x = 60 + rng() * 390;
    const y = 60 + rng() * 390;
    const r = 12 + rng() * 28;
    st.save();
    st.translate(x, y);
    st.rotate(rng() * Math.PI);
    st.fillStyle = i % 3 === 0 ? 'rgba(71, 103, 118, 0.7)' : i % 3 === 1 ? 'rgba(190, 163, 64, 0.8)' : 'rgba(169, 64, 52, 0.7)';
    st.beginPath();
    for (let p = 0; p < 10; p += 1) {
      const radius = p % 2 === 0 ? r : r * 0.38;
      const angle = (p / 10) * Math.PI * 2;
      if (p === 0) st.moveTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
      else st.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
    }
    st.closePath();
    st.fill();
    st.restore();
  }
  wearAlpha(st, 512, 512, rng, 160);

  // 宫殿幡：竖排「受命於天」。
  const banner = makeCanvas(512, 1024);
  const b = banner.ctx;
  b.fillStyle = '#2e0b0b';
  b.fillRect(0, 0, 512, 1024);
  const fabric = b.createLinearGradient(0, 0, 512, 1024);
  fabric.addColorStop(0, 'rgba(91, 21, 21, 0.45)');
  fabric.addColorStop(0.5, 'rgba(26, 7, 7, 0.4)');
  fabric.addColorStop(1, 'rgba(96, 23, 20, 0.35)');
  b.fillStyle = fabric;
  b.fillRect(0, 0, 512, 1024);
  b.strokeStyle = 'rgba(185, 147, 68, 0.5)';
  b.lineWidth = 5;
  b.strokeRect(26, 26, 460, 972);
  b.lineWidth = 1.5;
  b.strokeRect(42, 42, 428, 940);
  b.fillStyle = 'rgba(217, 191, 126, 0.82)';
  b.textAlign = 'center';
  b.font = '600 92px "Songti SC", "Noto Serif SC", serif';
  const characters = ['受', '命', '於', '天', '既', '壽', '永', '昌'];
  characters.forEach((character, index) => {
    b.fillText(character, 256, 160 + index * 104);
  });
  b.globalAlpha = 0.4;
  for (let i = 0; i < 6; i += 1) drawCloud(b, 256, 120 + i * 155, 48, '#c5a45f', 0.3, 1);
  b.globalAlpha = 1;
  scratches(b, 512, 1024, 35, rng, 'rgba(255,230,180,0.15)', 'rgba(0,0,0,0.4)');

  // 眼睛虹膜。
  const iris = makeCanvas(256, 256);
  const ir = iris.ctx;
  ir.fillStyle = '#1c100a';
  ir.fillRect(0, 0, 256, 256);
  const irisGrad = ir.createRadialGradient(128, 128, 8, 128, 128, 128);
  irisGrad.addColorStop(0, '#090604');
  irisGrad.addColorStop(0.25, '#24150b');
  irisGrad.addColorStop(0.55, '#6e4928');
  irisGrad.addColorStop(0.74, '#9b7440');
  irisGrad.addColorStop(0.86, '#3f2a16');
  irisGrad.addColorStop(1, '#100b07');
  ir.fillStyle = irisGrad;
  ir.beginPath();
  ir.arc(128, 128, 128, 0, Math.PI * 2);
  ir.fill();
  for (let i = 0; i < 240; i += 1) {
    const angle = rng() * Math.PI * 2;
    const inner = 38 + rng() * 60;
    const outer = 98 + rng() * 25;
    ir.strokeStyle = rng() > 0.55 ? `rgba(205, 158, 87, ${0.05 + rng() * 0.3})` : `rgba(9, 6, 4, ${0.09 + rng() * 0.38})`;
    ir.lineWidth = 0.5 + rng() * 1.8;
    ir.beginPath();
    ir.moveTo(128 + Math.cos(angle) * inner, 128 + Math.sin(angle) * inner);
    ir.lineTo(128 + Math.cos(angle) * outer, 128 + Math.sin(angle) * outer);
    ir.stroke();
  }
  ir.fillStyle = '#020202';
  ir.beginPath();
  ir.arc(128, 128, 39, 0, Math.PI * 2);
  ir.fill();
  ir.strokeStyle = 'rgba(214, 190, 144, 0.5)';
  ir.lineWidth = 2;
  ir.beginPath();
  ir.arc(128, 128, 42, 0, Math.PI * 2);
  ir.stroke();
  ir.fillStyle = 'rgba(255,255,255,0.6)';
  ir.beginPath();
  ir.arc(112, 110, 8, 0, Math.PI * 2);
  ir.fill();

  // 粒子。
  const glow = makeCanvas(128, 128);
  const glowGrad = glow.ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  glowGrad.addColorStop(0, 'rgba(255,255,255,1)');
  glowGrad.addColorStop(0.12, 'rgba(255,255,255,0.8)');
  glowGrad.addColorStop(0.4, 'rgba(255,255,255,0.16)');
  glowGrad.addColorStop(1, 'rgba(255,255,255,0)');
  glow.ctx.fillStyle = glowGrad;
  glow.ctx.fillRect(0, 0, 128, 128);

  const dust = makeCanvas(64, 64);
  speckles(dust.ctx, 64, 64, 50, rng, '#ffffff', 0.1, 0.8, 1.4);

  const smoke = makeCanvas(256, 256);
  const smokeCtx = smoke.ctx;
  smokeCtx.fillStyle = 'rgba(0,0,0,0)';
  smokeCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 36; i += 1) {
    const x = 128 + (rng() - 0.5) * 90;
    const y = 128 + (rng() - 0.5) * 90;
    const radius = 20 + rng() * 40;
    const puff = smokeCtx.createRadialGradient(x, y, 0, x, y, radius);
    puff.addColorStop(0, `rgba(218, 216, 200, ${0.015 + rng() * 0.05})`);
    puff.addColorStop(1, 'rgba(218, 216, 200, 0)');
    smokeCtx.fillStyle = puff;
    smokeCtx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }

  // 秦半两：外圆内方。
  const coin = makeCanvas(256, 256);
  const co = coin.ctx;
  co.clearRect(0, 0, 256, 256);
  co.fillStyle = '#9d7738';
  co.beginPath();
  co.arc(128, 128, 112, 0, Math.PI * 2);
  co.fill();
  co.strokeStyle = '#4d3516';
  co.lineWidth = 7;
  co.stroke();
  co.strokeStyle = '#d2b26c';
  co.lineWidth = 3;
  co.beginPath(); co.arc(128, 128, 92, 0, Math.PI * 2); co.stroke();
  co.fillStyle = '#0d0b08';
  co.fillRect(100, 100, 56, 56);
  co.strokeStyle = '#caaa67';
  co.lineWidth = 4;
  co.strokeRect(94, 94, 68, 68);
  co.fillStyle = '#f0d28a';
  co.font = '500 30px "Songti SC", serif';
  co.textAlign = 'center';
  co.fillText('半兩', 128, 63);
  co.fillText('半兩', 128, 220);
  co.save();
  co.translate(128, 128);
  co.rotate(Math.PI / 2);
  co.fillText('半兩', 0, -66);
  co.fillText('半兩', 0, 72);
  co.restore();

  return {
    sheepSticker: textureFromCanvas(bank, sheep.canvas, { wrap: 'clamp' }),
    warningSticker: textureFromCanvas(bank, warning.canvas, { wrap: 'clamp' }),
    starSticker: textureFromCanvas(bank, stars.canvas, { wrap: 'clamp' }),
    banner: textureFromCanvas(bank, banner.canvas, { wrap: 'clamp' }),
    iris: textureFromCanvas(bank, iris.canvas, { wrap: 'clamp' }),
    glow: textureFromCanvas(bank, glow.canvas, { wrap: 'clamp' }),
    dust: textureFromCanvas(bank, dust.canvas, { wrap: 'clamp' }),
    smoke: textureFromCanvas(bank, smoke.canvas, { wrap: 'clamp' }),
    coin: textureFromCanvas(bank, coin.canvas, { wrap: 'clamp' }),
  };
}

/** 一次性生成全部贴图。大尺寸 Canvas 初始化约一两百毫秒，之后不再分配。 */
export function createTextureSet(bank: TextureBank): TextureSet {
  const seed = 0x5e4d3c;
  const skin = buildSkin(bank, mulberry32(seed));
  const robe = buildRobe(bank, mulberry32(seed + 1));
  const curtain = buildCurtain(bank, mulberry32(seed + 2));
  const surfaces = buildLacquer(bank, mulberry32(seed + 3));
  const floor = buildFloor(bank, mulberry32(seed + 4));
  const metal = buildMetal(bank, mulberry32(seed + 5));
  const plastic = buildPlastic(bank, mulberry32(seed + 6));
  const decals = buildDecals(bank, mulberry32(seed + 7));
  const screen = buildScreen(bank, mulberry32(seed + 8));
  return { ...skin, ...robe, ...curtain, ...surfaces, ...floor, ...metal, ...plastic, ...decals, ...screen };
}