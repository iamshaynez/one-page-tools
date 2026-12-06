/**
 * 《始皇帝的摇摇车》MiniMax M4 版 — 程序化贴图工具箱
 *
 * 所有贴图都是 Canvas 2D 现画的：底色、颗粒、污渍、划痕、纹样。
 * 同一组纹样会用三种「画法」各画一遍：颜色、ORM（粗糙度 G / 金属度 B）、高度（转法线）。
 */
import * as THREE from 'three';
import { mulberry32 } from './math';

export type Ctx = CanvasRenderingContext2D;
export type Mode = 0 | 1 | 2; // 0 颜色 · 1 ORM · 2 高度

export const FONT = '"Noto Serif SC", "Songti SC", "STSong", "SimSun", "PingFang SC", serif';

// ORM 画法：G = 粗糙度，B = 金属度
export const ORM = {
  lacquer: 'rgb(0,72,0)',
  plastic: 'rgb(0,118,0)',
  silk: 'rgb(0,150,0)',
  cloth: 'rgb(0,208,0)',
  matte: 'rgb(0,242,0)',
  scuff: 'rgb(0,218,0)',
  gold: 'rgb(0,88,255)',
  bronze: 'rgb(0,120,200)',
  wet: 'rgb(0,40,0)',
} as const;
// 高度画法
export const HGT = { hi: 'rgb(255,255,255)', mid: 'rgb(128,128,128)', lo: 'rgb(0,0,0)' } as const;

export function mk(w: number, h: number, q: number): { c: HTMLCanvasElement; x: Ctx } {
  const c = document.createElement('canvas');
  c.width = Math.max(2, Math.round(w * q));
  c.height = Math.max(2, Math.round(h * q));
  const x = c.getContext('2d');
  if (!x) throw new Error('2D canvas 不可用');
  x.scale(c.width / w, c.height / h);
  return { c, x };
}

/** '#rrggbb' → [r,g,b]（0..255，sRGB） */
export function hexRgb(hex: string): [number, number, number] {
  const s = hex.replace('#', '');
  const n = parseInt(s.length === 3 ? s.split('').map((ch) => ch + ch).join('') : s, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgba(hex: string, a: number): string {
  const [r, g, b] = hexRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

export function mixHex(a: string, b: string, t: number): string {
  const A = hexRgb(a);
  const B = hexRgb(b);
  const c = A.map((v, i) => Math.round(v + (B[i] - v) * t));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** 逐像素亮度颗粒（按设备像素） */
export function grain(x: Ctx, amount: number, seed: number): void {
  const c = x.canvas;
  const img = x.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  const rnd = mulberry32(seed);
  const k = amount * 255;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rnd() - 0.5) * k;
    d[i] += n;
    d[i + 1] += n;
    d[i + 2] += n;
  }
  x.putImageData(img, 0, 0);
}

/** 柔和的色斑（污渍 / 锈 / 褪色） */
export function blotches(
  x: Ctx, w: number, h: number, seed: number, count: number,
  rMin: number, rMax: number, color: string, alpha: number,
): void {
  const rnd = mulberry32(seed);
  for (let i = 0; i < count; i++) {
    const cx = rnd() * w;
    const cy = rnd() * h;
    const r = rMin + rnd() * (rMax - rMin);
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, rgba(color, alpha * (0.5 + 0.5 * rnd())));
    g.addColorStop(0.6, rgba(color, alpha * 0.35));
    g.addColorStop(1, rgba(color, 0));
    x.fillStyle = g;
    x.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
}

/** 划痕 */
export function scratches(
  x: Ctx, w: number, h: number, seed: number, count: number,
  color: string, alpha: number, lenMin: number, lenMax: number, lw = 1,
): void {
  const rnd = mulberry32(seed);
  x.save();
  x.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const x0 = rnd() * w;
    const y0 = rnd() * h;
    const ang = rnd() * Math.PI * 2;
    const len = lenMin + rnd() * (lenMax - lenMin);
    const bend = (rnd() - 0.5) * len * 0.3;
    x.strokeStyle = rgba(color, alpha * (0.35 + 0.65 * rnd()));
    x.lineWidth = lw * (0.5 + rnd());
    x.beginPath();
    x.moveTo(x0, y0);
    x.quadraticCurveTo(
      x0 + Math.cos(ang) * len * 0.5 - Math.sin(ang) * bend,
      y0 + Math.sin(ang) * len * 0.5 + Math.cos(ang) * bend,
      x0 + Math.cos(ang) * len,
      y0 + Math.sin(ang) * len,
    );
    x.stroke();
  }
  x.restore();
}

/** 细裂纹 */
export function cracks(
  x: Ctx, w: number, h: number, seed: number, count: number, color: string, alpha: number, vertical = 0.7,
): void {
  const rnd = mulberry32(seed);
  x.save();
  x.lineJoin = 'round';
  for (let i = 0; i < count; i++) {
    let px = rnd() * w;
    let py = rnd() * h;
    let ang = rnd() < vertical ? Math.PI / 2 + (rnd() - 0.5) * 0.7 : rnd() * Math.PI * 2;
    x.strokeStyle = rgba(color, alpha * (0.4 + 0.6 * rnd()));
    x.lineWidth = 0.6 + rnd() * 0.9;
    x.beginPath();
    x.moveTo(px, py);
    const steps = 6 + Math.floor(rnd() * 14);
    for (let s = 0; s < steps; s++) {
      ang += (rnd() - 0.5) * 0.8;
      px += Math.cos(ang) * (5 + rnd() * 12);
      py += Math.sin(ang) * (5 + rnd() * 12);
      x.lineTo(px, py);
    }
    x.stroke();
  }
  x.restore();
}

/** 高度图 → 切线空间法线图 */
export function normalFromHeight(src: HTMLCanvasElement, strength: number): HTMLCanvasElement {
  const w = src.width;
  const h = src.height;
  const sx = src.getContext('2d');
  if (!sx) throw new Error('2D canvas 不可用');
  const sd = sx.getImageData(0, 0, w, h).data;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ox = out.getContext('2d');
  if (!ox) throw new Error('2D canvas 不可用');
  const img = ox.createImageData(w, h);
  const d = img.data;
  for (let j = 0; j < h; j++) {
    const jm = ((j - 1 + h) % h) * w;
    const jp = ((j + 1) % h) * w;
    for (let i = 0; i < w; i++) {
      const im = (i - 1 + w) % w;
      const ip = (i + 1) % w;
      const dx = ((sd[(j * w + ip) * 4] - sd[(j * w + im) * 4]) / 255) * strength;
      const dy = ((sd[(jp + i) * 4] - sd[(jm + i) * 4]) / 255) * strength;
      const l = Math.sqrt(dx * dx + dy * dy + 1);
      const k = (j * w + i) * 4;
      d[k] = (-dx / l) * 127.5 + 127.5;
      d[k + 1] = (dy / l) * 127.5 + 127.5;
      d[k + 2] = (1 / l) * 127.5 + 127.5;
      d[k + 3] = 255;
    }
  }
  ox.putImageData(img, 0, 0);
  return out;
}

export interface TexOpts {
  srgb?: boolean;
  repeat?: readonly [number, number];
  wrapU?: boolean;
  aniso?: number;
}

export function toTexture(c: HTMLCanvasElement, o: TexOpts = {}): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = o.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  if (o.repeat) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(o.repeat[0], o.repeat[1]);
  } else if (o.wrapU) {
    t.wrapS = THREE.RepeatWrapping;
  }
  t.anisotropy = o.aniso ?? 8;
  return t;
}

/** 一套贴图：颜色 + ORM + 法线（后两者可选） */
export interface TexSet {
  map: THREE.Texture;
  orm?: THREE.Texture;
  normal?: THREE.Texture;
}

/** 用同一段绘制逻辑画三遍（颜色 / ORM / 高度），返回贴图组 */
export function triSet(
  w: number, h: number, q: number, aniso: number,
  draw: (x: Ctx, mode: Mode) => void,
  opts: { normal?: number; repeat?: readonly [number, number]; wrapU?: boolean; orm?: boolean } = {},
): TexSet {
  const set: TexSet = { map: null as unknown as THREE.Texture };
  const a = mk(w, h, q);
  draw(a.x, 0);
  set.map = toTexture(a.c, { srgb: true, repeat: opts.repeat, wrapU: opts.wrapU, aniso });
  if (opts.orm !== false) {
    const b = mk(w, h, q);
    draw(b.x, 1);
    set.orm = toTexture(b.c, { srgb: false, repeat: opts.repeat, wrapU: opts.wrapU, aniso });
  }
  if (opts.normal) {
    const c = mk(w, h, q);
    draw(c.x, 2);
    set.normal = toTexture(normalFromHeight(c.c, opts.normal), { srgb: false, repeat: opts.repeat, wrapU: opts.wrapU, aniso });
  }
  return set;
}

// ---------------------------------------------------------------------------
// 纹样（单位坐标，调用方用 translate / scale 摆放）
// ---------------------------------------------------------------------------

/** 云气纹：一朵卷云（螺旋 + 拖尾），约 50 单位宽 */
export function cloud(x: Ctx, cx: number, cy: number, s: number, rot: number, color: string, lw: number): void {
  x.save();
  x.translate(cx, cy);
  x.rotate(rot);
  x.scale(s, s);
  x.strokeStyle = color;
  x.lineWidth = lw / s;
  x.lineCap = 'round';
  x.lineJoin = 'round';
  x.beginPath();
  for (let t = 0; t <= 1.001; t += 0.04) {
    const a = t * Math.PI * 3.3;
    const r = 10 * (1 - t * 0.86);
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (t === 0) x.moveTo(px, py);
    else x.lineTo(px, py);
  }
  x.stroke();
  x.beginPath();
  x.moveTo(10, 0);
  x.bezierCurveTo(22, -7, 30, 6, 46, -2);
  x.stroke();
  x.beginPath();
  x.moveTo(20, -4);
  x.bezierCurveTo(28, -15, 38, -12, 46, -19);
  x.stroke();
  x.restore();
}

/** 回纹（雷纹）：一排方形回旋，宽 w 高 h，unit 为一个单元的宽度 */
export function meander(
  x: Ctx, x0: number, y0: number, w: number, h: number, unit: number, color: string, lw: number,
): void {
  x.save();
  x.strokeStyle = color;
  x.lineWidth = lw;
  x.lineJoin = 'miter';
  x.lineCap = 'square';
  const n = Math.max(1, Math.floor(w / unit));
  const u = w / n;
  for (let i = 0; i < n; i++) {
    const ux = x0 + i * u;
    x.beginPath();
    x.moveTo(ux + u * 0.06, y0 + h);
    x.lineTo(ux + u * 0.06, y0);
    x.lineTo(ux + u * 0.9, y0);
    x.lineTo(ux + u * 0.9, y0 + h * 0.76);
    x.lineTo(ux + u * 0.26, y0 + h * 0.76);
    x.lineTo(ux + u * 0.26, y0 + h * 0.28);
    x.lineTo(ux + u * 0.64, y0 + h * 0.28);
    x.lineTo(ux + u * 0.64, y0 + h * 0.52);
    x.lineTo(ux + u * 0.44, y0 + h * 0.52);
    x.stroke();
  }
  x.restore();
}

/** 蟠龙：S 形龙身 + 龙头 + 四爪 + 焰，约 170 单位宽 */
export function dragon(x: Ctx, cx: number, cy: number, s: number, rot: number, color: string, lw: number, eye = '#1a0d0a'): void {
  x.save();
  x.translate(cx, cy);
  x.rotate(rot);
  x.scale(s, s);
  x.strokeStyle = color;
  x.fillStyle = color;
  x.lineCap = 'round';
  x.lineJoin = 'round';
  x.lineWidth = (lw / s) * 1.7;
  x.beginPath();
  x.moveTo(-66, 12);
  x.bezierCurveTo(-44, -42, -2, -32, 10, 0);
  x.bezierCurveTo(22, 32, 56, 30, 70, -8);
  x.stroke();
  x.beginPath();
  x.moveTo(68, -10);
  x.lineTo(94, -22);
  x.lineTo(84, -6);
  x.lineTo(98, 2);
  x.lineTo(76, 6);
  x.closePath();
  x.fill();
  x.lineWidth = lw / s;
  x.beginPath();
  x.moveTo(72, -14);
  x.lineTo(64, -34);
  x.lineTo(80, -18);
  x.stroke();
  for (const [px, py, dx] of [[-32, -20, -12], [18, 18, 10], [44, 24, 12], [-54, 8, -14]] as const) {
    x.beginPath();
    x.moveTo(px, py);
    x.lineTo(px + dx, py + 17);
    x.stroke();
    x.beginPath();
    x.moveTo(px + dx - 7, py + 23);
    x.lineTo(px + dx, py + 17);
    x.lineTo(px + dx + 6, py + 25);
    x.stroke();
  }
  for (const [px, py] of [[-22, -36], [6, -24], [30, 36], [56, 24], [-48, 22]] as const) {
    x.beginPath();
    x.moveTo(px, py);
    x.quadraticCurveTo(px - 11, py - 14, px - 2, py - 23);
    x.stroke();
  }
  x.fillStyle = eye;
  x.beginPath();
  x.arc(80, -11, 2.4, 0, Math.PI * 2);
  x.fill();
  x.restore();
}

/** 火焰 / 藻：三条上窜的火舌 */
export function flame(x: Ctx, cx: number, cy: number, s: number, rot: number, color: string, lw: number): void {
  x.save();
  x.translate(cx, cy);
  x.rotate(rot);
  x.scale(s, s);
  x.strokeStyle = color;
  x.lineWidth = lw / s;
  x.lineCap = 'round';
  for (const [dx, hh, bend] of [[-14, 30, -8], [0, 44, 4], [14, 28, 10]] as const) {
    x.beginPath();
    x.moveTo(dx, 0);
    x.bezierCurveTo(dx + bend, -hh * 0.4, dx - bend, -hh * 0.7, dx + bend * 0.4, -hh);
    x.stroke();
  }
  x.restore();
}

/** 山：三峰 */
export function mountain(x: Ctx, cx: number, cy: number, s: number, color: string, lw: number): void {
  x.save();
  x.translate(cx, cy);
  x.scale(s, s);
  x.strokeStyle = color;
  x.fillStyle = color;
  x.lineWidth = lw / s;
  x.lineJoin = 'round';
  for (const [dx, hh, ww] of [[-26, 26, 20], [0, 40, 24], [26, 24, 20]] as const) {
    x.beginPath();
    x.moveTo(dx - ww, 0);
    x.lineTo(dx, -hh);
    x.lineTo(dx + ww, 0);
    x.closePath();
    x.fill();
    x.stroke();
  }
  x.restore();
}

/** 星辰：三星一线 */
export function stars(x: Ctx, cx: number, cy: number, s: number, color: string, lw: number): void {
  x.save();
  x.translate(cx, cy);
  x.scale(s, s);
  x.strokeStyle = color;
  x.fillStyle = color;
  x.lineWidth = lw / s;
  const pts = [[-30, 8], [0, -12], [30, 6]] as const;
  x.beginPath();
  x.moveTo(pts[0][0], pts[0][1]);
  x.lineTo(pts[1][0], pts[1][1]);
  x.lineTo(pts[2][0], pts[2][1]);
  x.stroke();
  for (const [px, py] of pts) {
    x.beginPath();
    x.arc(px, py, 5.5, 0, Math.PI * 2);
    x.fill();
  }
  x.restore();
}

/** 日：圆 + 三足乌 */
export function sunDisc(x: Ctx, cx: number, cy: number, r: number, color: string, bird: string, lw: number): void {
  x.save();
  x.translate(cx, cy);
  x.strokeStyle = color;
  x.fillStyle = color;
  x.lineWidth = lw;
  x.beginPath();
  x.arc(0, 0, r, 0, Math.PI * 2);
  x.stroke();
  x.lineWidth = lw * 0.7;
  x.beginPath();
  x.arc(0, 0, r * 0.8, 0, Math.PI * 2);
  x.stroke();
  // 乌
  x.fillStyle = bird;
  x.beginPath();
  x.ellipse(0, 0, r * 0.3, r * 0.2, -0.3, 0, Math.PI * 2);
  x.fill();
  x.beginPath();
  x.arc(r * 0.28, -r * 0.16, r * 0.12, 0, Math.PI * 2);
  x.fill();
  x.beginPath();
  x.moveTo(r * 0.38, -r * 0.18);
  x.lineTo(r * 0.56, -r * 0.14);
  x.lineTo(r * 0.38, -r * 0.1);
  x.fill();
  x.beginPath();
  x.moveTo(-r * 0.2, -r * 0.1);
  x.quadraticCurveTo(-r * 0.5, -r * 0.5, -r * 0.1, -r * 0.42);
  x.fill();
  x.lineWidth = lw * 0.8;
  for (const dx of [-0.12, 0, 0.12]) {
    x.beginPath();
    x.moveTo(r * dx, r * 0.16);
    x.lineTo(r * dx * 1.6, r * 0.46);
    x.stroke();
  }
  x.restore();
}

/** 月：圆 + 玉兔 */
export function moonDisc(x: Ctx, cx: number, cy: number, r: number, color: string, hare: string, lw: number): void {
  x.save();
  x.translate(cx, cy);
  x.strokeStyle = color;
  x.fillStyle = color;
  x.lineWidth = lw;
  x.beginPath();
  x.arc(0, 0, r, 0, Math.PI * 2);
  x.stroke();
  x.lineWidth = lw * 0.7;
  x.beginPath();
  x.arc(0, 0, r * 0.8, 0, Math.PI * 2);
  x.stroke();
  x.fillStyle = hare;
  x.beginPath();
  x.ellipse(-r * 0.05, r * 0.1, r * 0.3, r * 0.2, 0.1, 0, Math.PI * 2);
  x.fill();
  x.beginPath();
  x.arc(r * 0.24, -r * 0.06, r * 0.14, 0, Math.PI * 2);
  x.fill();
  x.beginPath();
  x.ellipse(r * 0.2, -r * 0.34, r * 0.06, r * 0.2, -0.25, 0, Math.PI * 2);
  x.fill();
  x.beginPath();
  x.ellipse(r * 0.32, -r * 0.32, r * 0.055, r * 0.18, 0.2, 0, Math.PI * 2);
  x.fill();
  x.beginPath();
  x.arc(-r * 0.36, r * 0.08, r * 0.08, 0, Math.PI * 2);
  x.fill();
  x.restore();
}

/** 黼：斧形 */
export function axe(x: Ctx, cx: number, cy: number, s: number, color: string, lw: number): void {
  x.save();
  x.translate(cx, cy);
  x.scale(s, s);
  x.strokeStyle = color;
  x.fillStyle = color;
  x.lineWidth = lw / s;
  x.lineJoin = 'round';
  x.beginPath();
  x.moveTo(-4, 30);
  x.lineTo(-4, -26);
  x.stroke();
  x.beginPath();
  x.moveTo(-4, -26);
  x.lineTo(22, -34);
  x.quadraticCurveTo(34, -8, 22, 16);
  x.lineTo(-4, 8);
  x.closePath();
  x.fill();
  x.beginPath();
  x.moveTo(-14, 30);
  x.lineTo(6, 30);
  x.stroke();
  x.restore();
}

/** 黻：两个「亚」字相背 */
export function fu(x: Ctx, cx: number, cy: number, s: number, color: string, lw: number): void {
  x.save();
  x.translate(cx, cy);
  x.scale(s, s);
  x.strokeStyle = color;
  x.lineWidth = lw / s;
  x.lineJoin = 'miter';
  x.lineCap = 'square';
  for (const sg of [-1, 1]) {
    x.beginPath();
    x.moveTo(sg * 4, -24);
    x.lineTo(sg * 22, -24);
    x.lineTo(sg * 22, -8);
    x.lineTo(sg * 12, -8);
    x.lineTo(sg * 12, 8);
    x.lineTo(sg * 22, 8);
    x.lineTo(sg * 22, 24);
    x.lineTo(sg * 4, 24);
    x.stroke();
  }
  x.restore();
}

/** 粉米：一簇米粒 */
export function rice(x: Ctx, cx: number, cy: number, s: number, color: string): void {
  x.save();
  x.translate(cx, cy);
  x.scale(s, s);
  x.fillStyle = color;
  for (const [dx, dy, r] of [[0, 0, 0], [9, -6, 0.5], [-8, 5, -0.4], [5, 9, 0.9], [-6, -9, -0.8]] as const) {
    x.beginPath();
    x.ellipse(dx, dy, 2.6, 4.6, r, 0, Math.PI * 2);
    x.fill();
  }
  x.restore();
}

/** 在矩形里撒纹样：fn(x, cx, cy) */
export function scatter(
  x: Ctx, x0: number, y0: number, w: number, h: number, nx: number, ny: number, seed: number,
  fn: (cx: number, cy: number, i: number, j: number) => void,
): void {
  const rnd = mulberry32(seed);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const cx = x0 + ((i + 0.5 + (rnd() - 0.5) * 0.5) / nx) * w;
      const cy = y0 + ((j + 0.5 + (rnd() - 0.5) * 0.5) / ny) * h;
      fn(cx, cy, i, j);
    }
  }
}
