/**
 * 程序化贴图工厂 —— 全部在离屏 Canvas 上现画，零外部资源。
 *
 * 这里的每张图都是一次「绘制表演」：噪声场负责岁月，笔触负责身份。
 * 皮肤要有毛孔与老年斑，衮服要绣得出十二章，塑料要黄得发旧、
 * 刮得出白痕，青砖地面要磨得出包浆。sRGB 颜色贴图与数据贴图
 * （法线/粗糙度）严格分色，法线由高度图 Sobel 现算。
 */
import * as THREE from 'three';

// ---------------------------------------------------------------------------
// 基础工具
// ---------------------------------------------------------------------------
type Ctx = CanvasRenderingContext2D;

function canvas2d(w: number, h: number): { cv: HTMLCanvasElement; ctx: Ctx } {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d')!;
  return { cv, ctx };
}

/** 可平铺的值噪声场：多层格点随机值 + 双线性插值，fbm 叠加 */
export class Noise {
  private layers: { g: Float32Array; n: number }[] = [];

  constructor(seed: number, layerCount = 4, baseSize = 48) {
    let a = seed >>> 0;
    const rnd = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    for (let i = 0; i < layerCount; i++) {
      const n = baseSize << i;
      const g = new Float32Array(n * n);
      for (let j = 0; j < g.length; j++) g[j] = rnd();
      this.layers.push({ g, n });
    }
  }

  private sample(layer: { g: Float32Array; n: number }, u: number, v: number): number {
    const { g, n } = layer;
    const x = u * n, y = v * n;
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const i0 = ((x0 % n) + n) % n, j0 = ((y0 % n) + n) % n;
    const i1 = (i0 + 1) % n, j1 = (j0 + 1) % n;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = g[j0 * n + i0], b = g[j0 * n + i1], c = g[j1 * n + i0], d = g[j1 * n + i1];
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  }

  /** fbm 标量，约 [0,1] */
  at(u: number, v: number): number {
    let sum = 0, amp = 0.55, norm = 0;
    for (const l of this.layers) {
      sum += this.sample(l, u, v) * amp;
      norm += amp;
      amp *= 0.52;
    }
    return sum / norm;
  }

  /** 带符号（-1..1） */
  signed(u: number, v: number): number {
    return this.at(u, v) * 2 - 1;
  }
}

/** 高度图（灰度）→ 切线空间法线图，Sobel 中心差分 */
function heightToNormal(src: HTMLCanvasElement, strength: number): HTMLCanvasElement {
  const w = src.width, h = src.height;
  const sctx = src.getContext('2d')!;
  const sd = sctx.getImageData(0, 0, w, h).data;
  const { cv, ctx } = canvas2d(w, h);
  const out = ctx.createImageData(w, h);
  const lum = (x: number, y: number) => {
    const xx = ((x % w) + w) % w, yy = ((y % h) + h) % h;
    return sd[(yy * w + xx) * 4] / 255;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (lum(x + 1, y) - lum(x - 1, y)) * strength;
      const dy = (lum(x, y + 1) - lum(x, y - 1)) * strength;
      const len = Math.sqrt(dx * dx + dy * dy + 1);
      const i = (y * w + x) * 4;
      out.data[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      out.data[i + 1] = ((dy / len) * 0.5 + 0.5) * 255; // Canvas y 向下，法线 y 取反
      out.data[i + 2] = (1 / len) * 0.5 * 255 + 127.5;
      out.data[i + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  return cv;
}

interface TexOpts {
  srgb?: boolean;
  repeat?: [number, number];
  aniso?: number;
}

function tex(cv: HTMLCanvasElement, opts: TexOpts = {}): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(cv);
  if (opts.srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (opts.repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(opts.repeat[0], opts.repeat[1]);
  }
  t.anisotropy = opts.aniso ?? 4;
  t.needsUpdate = true;
  return t;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

// ---------------------------------------------------------------------------
// 秦始皇的皮肤：颜色 / 法线 / 粗糙度
//
// 球面 UV 约定（与 SphereGeometry 对齐）：u=0.25 是脸正前方，
// v=0 头顶、v=0.5 眼口水平线、v=1 下巴底。贴图只负责「气色」——
// 斑驳、毛孔、老年斑、额纹、唇色；骨相交给几何位移去塑。
// ---------------------------------------------------------------------------
export interface SkinTextures {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export function makeSkinTextures(seed = 91357): SkinTextures {
  const S = 1024;
  const noise = new Noise(seed, 5, 32);
  const { cv, ctx } = canvas2d(S, S);

  // 底色： aged 黄铜色皮肤，带血色的斑驳
  ctx.fillStyle = '#d3a87e';
  ctx.fillRect(0, 0, S, S);
  const img = ctx.getImageData(0, 0, S, S);
  const rough = canvas2d(512, 512);
  const height = canvas2d(512, 512);
  const hImg = height.ctx.createImageData(512, 512);

  for (let y = 0; y < S; y += 1) {
    for (let x = 0; x < S; x += 1) {
      const u = x / S, v = y / S;
      const i = (y * S + x) * 4;
      const mott = noise.at(u * 3, v * 3); // 大块血色斑驳
      const pore = noise.at(u * 24, v * 24); // 毛孔级细颗粒
      let r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
      const warm = (mott - 0.5) * 44;
      r += warm; g += warm * 0.55 - (pore - 0.5) * 16; b += (mott - 0.5) * 22 - (pore - 0.5) * 12;
      // 头顶与下颌加深（Hairline / 胡青）
      if (v < 0.18) { const k = (0.18 - v) / 0.18; r *= 1 - 0.45 * k; g *= 1 - 0.48 * k; b *= 1 - 0.5 * k; }
      if (v > 0.62) { const k = (v - 0.62) / 0.38; r *= 1 - 0.2 * k; g *= 1 - 0.22 * k; b *= 1 - 0.2 * k; }
      img.data[i] = clamp01(r / 255) * 255;
      img.data[i + 1] = clamp01(g / 255) * 255;
      img.data[i + 2] = clamp01(b / 255) * 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // 老年斑：棕色小斑，随机散布在脸上与前额
  const spotRng = new Noise(seed + 7, 2, 16);
  for (let i = 0; i < 90; i++) {
    const u = spotRng.at(i * 0.618, 0.13), v = 0.2 + spotRng.at(0.71, i * 0.377) * 0.5;
    const r = 2 + spotRng.at(i * 0.13, 0.91) * 7;
    const grd = ctx.createRadialGradient(u * S, v * S, 0, u * S, v * S, r);
    grd.addColorStop(0, 'rgba(122, 78, 44, 0.5)');
    grd.addColorStop(1, 'rgba(122, 78, 44, 0)');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.arc(u * S, v * S, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // 额纹：三道横向浅沟（脸在 u=0.25 一带）
  ctx.strokeStyle = 'rgba(120, 82, 52, 0.34)';
  ctx.lineWidth = 2.4;
  for (const [vy, bend] of [[0.335, 6], [0.375, 8], [0.412, 7]] as const) {
    ctx.beginPath();
    for (let x = 0.13; x <= 0.37; x += 0.01) {
      const yy = (vy + bend / S * Math.sin((x - 0.25) * 26)) * S;
      if (x === 0.13) ctx.moveTo(x * S, yy);
      else ctx.lineTo(x * S, yy);
    }
    ctx.stroke();
  }
  // 法令纹与眼角纹
  ctx.strokeStyle = 'rgba(126, 84, 54, 0.4)';
  ctx.lineWidth = 3;
  for (const sgn of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo((0.25 + sgn * 0.028) * S, 0.52 * S);
    ctx.quadraticCurveTo((0.25 + sgn * 0.055) * S, 0.575 * S, (0.25 + sgn * 0.045) * S, 0.63 * S);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo((0.25 + sgn * 0.055) * S, 0.475 * S);
    ctx.lineTo((0.25 + sgn * 0.085) * S, 0.49 * S);
    ctx.stroke();
  }
  // 唇色
  const lip = ctx.createRadialGradient(0.25 * S, 0.575 * S, 2, 0.25 * S, 0.575 * S, 34);
  lip.addColorStop(0, 'rgba(150, 84, 74, 0.5)');
  lip.addColorStop(1, 'rgba(150, 84, 74, 0)');
  ctx.fillStyle = lip;
  ctx.beginPath();
  ctx.ellipse(0.25 * S, 0.575 * S, 40, 22, 0, 0, Math.PI * 2);
  ctx.fill();
  // 眉骨压深
  for (const sgn of [-1, 1]) {
    const brow = ctx.createRadialGradient((0.25 + sgn * 0.045) * S, 0.44 * S, 2, (0.25 + sgn * 0.045) * S, 0.44 * S, 30);
    brow.addColorStop(0, 'rgba(96, 66, 46, 0.32)');
    brow.addColorStop(1, 'rgba(96, 66, 46, 0)');
    ctx.fillStyle = brow;
    ctx.fillRect((0.25 + sgn * 0.045 - 0.06) * S, 0.38 * S, 0.12 * S, 0.12 * S);
  }

  // 高度图：毛孔 + 皱纹的灰度版（供法线）
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const u = x / 512, v = y / 512;
      const pore = noise.at(u * 40, v * 40);
      const wrinkle = noise.at(u * 6, v * 6);
      let hgt = 0.5 + (pore - 0.5) * 0.5 + (wrinkle - 0.5) * 0.22;
      // 额沟刻进高度
      for (const vy of [0.335, 0.375, 0.412]) {
        const d = Math.abs(v - vy);
        if (d < 0.006 && u > 0.13 && u < 0.37) hgt -= (1 - d / 0.006) * 0.3;
      }
      const i = (y * 512 + x) * 4;
      const c = clamp01(hgt) * 255;
      hImg.data[i] = hImg.data[i + 1] = hImg.data[i + 2] = c;
      hImg.data[i + 3] = 255;
    }
  }
  height.ctx.putImageData(hImg, 0, 0);

  // 粗糙度：毛孔与斑区更糙，T 区（鼻梁 u≈0.25 竖带）略亮
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const u = x / 512, v = y / 512;
      const pore = noise.at(u * 30, v * 30);
      let rgh = 0.52 + (pore - 0.5) * 0.3;
      const tzone = Math.max(0, 1 - Math.abs(u - 0.25) * 14) * Math.max(0, 1 - Math.abs(v - 0.5) * 3);
      rgh -= tzone * 0.18;
      const i = (y * 512 + x) * 4;
      const c = clamp01(rgh) * 255;
      rough.ctx.fillStyle = `rgb(${c},${c},${c})`;
      rough.ctx.fillRect(x, y, 1, 1);
    }
  }

  return {
    map: tex(cv, { srgb: true }),
    normalMap: tex(heightToNormal(height.cv, 2.2)),
    roughnessMap: tex(rough.cv),
  };
}

// ---------------------------------------------------------------------------
// 眼球：虹膜画在 u=0.25（脸前方），带血丝与高光
// ---------------------------------------------------------------------------
export function makeEyeTexture(iris: string, seed = 5): THREE.CanvasTexture {
  const S = 256;
  const { cv, ctx } = canvas2d(S, S);
  ctx.fillStyle = '#efe9df';
  ctx.fillRect(0, 0, S, S);
  const noise = new Noise(seed, 3, 16);
  // 血丝
  ctx.strokeStyle = 'rgba(178, 62, 52, 0.28)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 26; i++) {
    const v0 = noise.at(i * 0.31, 0.5), u0 = noise.at(0.5, i * 0.47);
    ctx.beginPath();
    ctx.moveTo(u0 * S, v0 * S);
    ctx.quadraticCurveTo((u0 + 0.06) * S, (v0 + 0.04) * S, (u0 + 0.12) * S, (v0 - 0.02) * S);
    ctx.stroke();
  }
  // 虹膜 + 瞳孔：画在脸正前方 u=0.25
  const cx = 0.25 * S, cy = 0.5 * S;
  const irisGrd = ctx.createRadialGradient(cx, cy, 4, cx, cy, 30);
  irisGrd.addColorStop(0, iris);
  irisGrd.addColorStop(0.75, iris);
  irisGrd.addColorStop(1, 'rgba(20, 12, 8, 0.9)');
  ctx.fillStyle = irisGrd;
  ctx.beginPath();
  ctx.arc(cx, cy, 30, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0a0705';
  ctx.beginPath();
  ctx.arc(cx, cy, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.beginPath();
  ctx.arc(cx - 9, cy - 10, 5, 0, Math.PI * 2);
  ctx.fill();
  return tex(cv, { srgb: true });
}

// ---------------------------------------------------------------------------
// 玄色衮服：黑底织纹 + 十二章纹样（日/月/星辰/山/龙…写意图案）
// loft UV：u 绕身一周，v 自上而下
// ---------------------------------------------------------------------------
export function makeRobeTexture(seed = 4231): THREE.CanvasTexture {
  const W = 1024, H = 1024;
  const { cv, ctx } = canvas2d(W, H);
  const noise = new Noise(seed, 4, 32);

  // 黑底带织纹
  ctx.fillStyle = '#15100d';
  ctx.fillRect(0, 0, W, H);
  const img = ctx.getImageData(0, 0, W, H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const weave = noise.at(x / W * 60, y / H * 60) * 0.5 + noise.at(x / W * 8, y / H * 8) * 0.5;
      const k = 1 + (weave - 0.5) * 0.5;
      img.data[i] *= k; img.data[i + 1] *= k; img.data[i + 2] *= k;
    }
  }
  ctx.putImageData(img, 0, 0);

  const gold = 'rgba(190, 148, 74, 0.92)';
  const goldDim = 'rgba(150, 112, 58, 0.7)';
  const cinnabar = 'rgba(158, 58, 44, 0.85)';

  /** 在 (cx, cy) 画一枚十二章纹样，kind 决定图形 */
  const motif = (cx: number, cy: number, r: number, kind: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.lineWidth = Math.max(2, r * 0.14);
    ctx.strokeStyle = gold;
    ctx.fillStyle = goldDim;
    if (kind === 0) {
      // 日：圆中三足乌写意
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, -r * 0.15, r * 0.3, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-r * 0.5, r * 0.4); ctx.lineTo(0, r * 0.05); ctx.lineTo(r * 0.5, r * 0.4); ctx.stroke();
    } else if (kind === 1) {
      // 月：弯弓与蟾影
      ctx.beginPath(); ctx.arc(0, 0, r, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
      ctx.beginPath(); ctx.arc(r * 0.15, -r * 0.1, r * 0.62, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
    } else if (kind === 2) {
      // 星辰：三组五点
      for (const [ox, oy] of [[-r * 0.5, -r * 0.3], [r * 0.4, -r * 0.5], [0, r * 0.45]] as const) {
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(ox + Math.cos(a) * r * 0.16, oy + Math.sin(a) * r * 0.16, r * 0.05, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (kind === 3) {
      // 山：三峰
      ctx.beginPath();
      ctx.moveTo(-r, r * 0.6);
      ctx.lineTo(-r * 0.45, -r * 0.5); ctx.lineTo(0, r * 0.15);
      ctx.lineTo(r * 0.4, -r * 0.7); ctx.lineTo(r, r * 0.6);
      ctx.closePath(); ctx.stroke();
    } else if (kind === 4) {
      // 龙：S 形身躯 + 爪意
      ctx.beginPath();
      ctx.moveTo(-r, r * 0.3);
      ctx.bezierCurveTo(-r * 0.3, -r * 0.8, r * 0.3, r * 0.8, r, -r * 0.3);
      ctx.stroke();
      ctx.beginPath(); ctx.arc(-r * 0.9, r * 0.45, r * 0.16, 0, Math.PI * 2); ctx.fill();
      for (const [px, py] of [[-r * 0.2, -r * 0.3], [r * 0.25, r * 0.35]] as const) {
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + r * 0.22, py - r * 0.18);
        ctx.moveTo(px, py);
        ctx.lineTo(px + r * 0.26, py + r * 0.1);
        ctx.stroke();
      }
    } else if (kind === 5) {
      // 华虫（雉鸡）写意：展翼三角
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.7); ctx.lineTo(r * 0.8, r * 0.5); ctx.lineTo(-r * 0.8, r * 0.5);
      ctx.closePath(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, -r * 0.7); ctx.lineTo(0, r * 0.5); ctx.stroke();
    } else {
      // 宗彝：双爵柱
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(s * r * 0.4, -r * 0.7); ctx.lineTo(s * r * 0.4, r * 0.6);
        ctx.moveTo(s * r * 0.4 - r * 0.2, -r * 0.7); ctx.lineTo(s * r * 0.4 + r * 0.2, -r * 0.7);
        ctx.stroke();
      }
    }
    ctx.restore();
  };

  // 三条纹样带：胸（v≈0.22）、膝（v≈0.55）、下摆（v≈0.88）
  const bands = [
    { v: 0.22, r: 46, n: 7 },
    { v: 0.55, r: 40, n: 7 },
    { v: 0.88, r: 52, n: 7 },
  ];
  for (const band of bands) {
    //  band 上下各一道金线
    ctx.strokeStyle = goldDim;
    ctx.lineWidth = 3;
    for (const dy of [-band.r * 1.5, band.r * 1.5]) {
      ctx.beginPath();
      ctx.moveTo(0, (band.v * H + dy));
      ctx.lineTo(W, (band.v * H + dy));
      ctx.stroke();
    }
    for (let i = 0; i < band.n; i++) {
      const cx = ((i + 0.5) / band.n) * W;
      motif(cx, band.v * H, band.r, i % 7);
    }
  }
  // 朱绦缘边：下摆一道暗红
  ctx.fillStyle = cinnabar;
  ctx.fillRect(0, H * 0.965, W, H * 0.035);

  return tex(cv, { srgb: true, repeat: [1, 1] });
}

/** 衬里与旌旗的暗红织物 */
export function makeLiningTexture(seed = 777): THREE.CanvasTexture {
  const S = 512;
  const { cv, ctx } = canvas2d(S, S);
  const noise = new Noise(seed, 4, 24);
  ctx.fillStyle = '#571d18';
  ctx.fillRect(0, 0, S, S);
  const img = ctx.getImageData(0, 0, S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      const k = 1 + (noise.at(x / S * 40, y / S * 40) - 0.5) * 0.4;
      img.data[i] *= k; img.data[i + 1] *= k * 0.96; img.data[i + 2] *= k * 0.96;
    }
  }
  ctx.putImageData(img, 0, 0);
  // 竖向褶影
  for (let x = 0; x < S; x += 32) {
    const g = ctx.createLinearGradient(x, 0, x + 32, 0);
    g.addColorStop(0, 'rgba(0,0,0,0.16)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.05)');
    g.addColorStop(1, 'rgba(0,0,0,0.16)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 32, S);
  }
  return tex(cv, { srgb: true });
}

// ---------------------------------------------------------------------------
// 喜羊羊摇摇车的「劣质塑料」：发黄白塑 + 划痕 + 掉漆 + 残贴 + 积垢
// 机身用缩放球，UV 同球面约定：u=0.25 是脸（羊吻）方向
// ---------------------------------------------------------------------------
export interface PlasticTextures {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  clearcoatRoughnessMap: THREE.CanvasTexture;
}

export function makePlasticTextures(seed = 8086): PlasticTextures {
  const S = 1024;
  const noise = new Noise(seed, 5, 32);
  const { cv, ctx } = canvas2d(S, S);
  const height = canvas2d(512, 512);
  const hImg = height.ctx.createImageData(512, 512);
  const rough = canvas2d(512, 512);
  const ccRough = canvas2d(512, 512);

  // 发黄白塑底色：上白下黄，岁月把白色晒成了米色
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S;
      const i = (y * S + x) * 4;
      const age = noise.at(u * 4, v * 4);
      const grime = noise.at(u * 14, v * 14);
      let r = 232 - v * 26 - age * 24;
      let g = 226 - v * 30 - age * 26;
      let b = 208 - v * 40 - age * 30 - grime * 14;
      // 缝隙积垢：v 大（朝下）的区域明显发脏
      if (v > 0.72) {
        const k = (v - 0.72) / 0.28;
        r *= 1 - 0.34 * k; g *= 1 - 0.36 * k; b *= 1 - 0.4 * k;
      }
      cv.getContext('2d')!.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
      ctx.fillRect(x, y, 1, 1);
    }
  }

  // 掉漆：露出灰色底材的小疤
  const chipRng = new Noise(seed + 3, 2, 16);
  for (let i = 0; i < 130; i++) {
    const u = chipRng.at(i * 0.71, 0.31), v = 0.25 + chipRng.at(0.13, i * 0.53) * 0.7;
    const r = 1.5 + chipRng.at(i * 0.29, 0.77) * 5;
    ctx.fillStyle = 'rgba(120, 116, 108, 0.85)';
    ctx.beginPath();
    ctx.ellipse(u * S, v * S, r, r * 0.7, chipRng.at(i, 0.5) * 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // 划痕：细白线与深痕
  const scratchRng = new Noise(seed + 9, 2, 16);
  for (let i = 0; i < 90; i++) {
    const u0 = scratchRng.at(i * 0.37, 0.11), v0 = scratchRng.at(0.91, i * 0.43);
    const len = 0.02 + scratchRng.at(i * 0.17, 0.71) * 0.1;
    const ang = scratchRng.at(i * 0.53, 0.29) * Math.PI;
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(90, 84, 74, 0.5)' : 'rgba(250, 248, 240, 0.4)';
    ctx.lineWidth = 0.8 + scratchRng.at(i, 0.37) * 1.6;
    ctx.beginPath();
    ctx.moveTo(u0 * S, v0 * S);
    ctx.lineTo((u0 + Math.cos(ang) * len) * S, (v0 + Math.sin(ang) * len) * S);
    ctx.stroke();
  }

  // 褪色残贴：机身侧面（u≈0.62）一张旧贴纸——简笔羊头 + 磨损色块
  {
    const sx = 0.62 * S, sy = 0.46 * S, sw = 150, sh = 110;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(-0.06);
    ctx.fillStyle = 'rgba(214, 196, 158, 0.9)'; // 贴纸底已经黄掉
    ctx.beginPath();
    ctx.roundRect(-sw / 2, -sh / 2, sw, sh, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(140, 90, 60, 0.5)';
    ctx.lineWidth = 3;
    ctx.stroke();
    // 简笔羊头：白脸黄角大眼
    ctx.fillStyle = 'rgba(240, 236, 226, 0.9)';
    ctx.beginPath(); ctx.ellipse(0, 6, 30, 34, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(226, 178, 66, 0.85)';
    ctx.beginPath(); ctx.ellipse(-26, -22, 10, 6, -0.6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(26, -22, 10, 6, 0.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(40, 34, 30, 0.8)';
    ctx.beginPath(); ctx.arc(-11, 0, 5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(11, 0, 5, 0, Math.PI * 2); ctx.fill();
    // 撕角与污渍盖住一半贴纸
    ctx.fillStyle = 'rgba(120, 100, 70, 0.4)';
    ctx.beginPath();
    ctx.moveTo(sw / 2 - 34, -sh / 2);
    ctx.lineTo(sw / 2, -sh / 2);
    ctx.lineTo(sw / 2, -sh / 2 + 40);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  // 另一侧的「壹圆」投币提示贴
  {
    const sx = 0.12 * S, sy = 0.52 * S;
    ctx.fillStyle = 'rgba(196, 60, 48, 0.75)';
    ctx.beginPath();
    ctx.roundRect(sx - 52, sy - 26, 104, 52, 8);
    ctx.fill();
    ctx.fillStyle = 'rgba(250, 240, 220, 0.9)';
    ctx.font = 'bold 34px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('壹圓', sx, sy + 2);
  }

  // 高度图：划痕与掉漆的凹陷
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const u = x / 512, v = y / 512;
      const i = (y * 512 + x) * 4;
      const n = noise.at(u * 20, v * 20);
      let hgt = 0.55 + (n - 0.5) * 0.12;
      if (v > 0.75) hgt -= (v - 0.75) * 0.5; // 底部积垢堆高
      hgt += (noise.at(u * 60, v * 60) - 0.5) * 0.08; // 橘皮纹
      const c = clamp01(hgt) * 255;
      hImg.data[i] = hImg.data[i + 1] = hImg.data[i + 2] = c;
      hImg.data[i + 3] = 255;
    }
  }
  height.ctx.putImageData(hImg, 0, 0);

  // 粗糙度 + 清漆粗糙度：整体哑光偏亮，磨损区（随机斑）清漆掉光变糙
  const wear = new Noise(seed + 21, 3, 24);
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const u = x / 512, v = y / 512;
      const w = wear.at(u * 5, v * 5);
      const worn = w > 0.62 ? (w - 0.62) / 0.38 : 0; // 磨损斑块
      const rgh = 0.34 + worn * 0.4 + (v > 0.72 ? (v - 0.72) * 0.8 : 0);
      const cc = 0.18 + worn * 0.6;
      const i = (y * 512 + x) * 4;
      const rc = clamp01(rgh) * 255, ccv = clamp01(cc) * 255;
      rough.ctx.fillStyle = `rgb(${rc | 0},${rc | 0},${rc | 0})`;
      rough.ctx.fillRect(x, y, 1, 1);
      ccRough.ctx.fillStyle = `rgb(${ccv | 0},${ccv | 0},${ccv | 0})`;
      ccRough.ctx.fillRect(x, y, 1, 1);
      void i;
    }
  }

  return {
    map: tex(cv, { srgb: true }),
    normalMap: tex(heightToNormal(height.cv, 1.6)),
    roughnessMap: tex(rough.cv),
    clearcoatRoughnessMap: tex(ccRough.cv),
  };
}

// ---------------------------------------------------------------------------
// 大殿石地：大块方砖、灰缝、中央磨出的包浆反光带
// ---------------------------------------------------------------------------
export interface FloorTextures {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export function makeFloorTextures(seed = 1128): FloorTextures {
  const S = 1024;
  const noise = new Noise(seed, 5, 32);
  const { cv, ctx } = canvas2d(S, S);
  const height = canvas2d(512, 512);
  const hImg = height.ctx.createImageData(512, 512);
  const rough = canvas2d(512, 512);
  const rImg = rough.ctx.createImageData(512, 512);

  const tiles = 4; // 每张贴图 4×4 块砖
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S;
      const tx = Math.floor(u * tiles), ty = Math.floor(v * tiles);
      const fu = u * tiles - tx, fv = v * tiles - ty;
      const grout = Math.min(fu, 1 - fu, fv, 1 - fv); // 距缝的距离
      const slabTone = noise.at(tx * 0.37 + 0.11, ty * 0.53 + 0.29); // 每块砖一个色调
      const mottle = noise.at(u * 6, v * 6);
      const fine = noise.at(u * 30, v * 30);
      // 青灰石砖，砖间灰缝更深
      let base = 84 + slabTone * 26 + mottle * 20 + fine * 10;
      let r = base * 0.94, g = base * 0.97, b = base * 1.04;
      // 中央御道（贴图 v 中部）被无数双脚磨得发亮
      const pathK = Math.max(0, 1 - Math.abs(u - 0.5) * 4.2);
      const polish = pathK * (0.5 + mottle * 0.5);
      r += polish * 46; g += polish * 46; b += polish * 50;
      if (grout < 0.018) {
        const k = grout / 0.018;
        r *= 0.4 + 0.6 * k; g *= 0.4 + 0.6 * k; b *= 0.42 + 0.58 * k;
      }
      // 砖角磕碰
      const corner = Math.min(Math.hypot(fu, fv), Math.hypot(1 - fu, fv), Math.hypot(fu, 1 - fv), Math.hypot(1 - fu, 1 - fv));
      if (corner < 0.06) {
        const k = 1 - corner / 0.06;
        r -= k * 22; g -= k * 22; b -= k * 20;
      }
      ctx.fillStyle = `rgb(${clamp01(r / 255) * 255 | 0},${clamp01(g / 255) * 255 | 0},${clamp01(b / 255) * 255 | 0})`;
      ctx.fillRect(x, y, 1, 1);
    }
  }

  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const u = x / 512, v = y / 512;
      const i = (y * 512 + x) * 4;
      const tx = Math.floor(u * tiles), ty = Math.floor(v * tiles);
      const fu = u * tiles - tx, fv = v * tiles - ty;
      const grout = Math.min(fu, 1 - fu, fv, 1 - fv);
      const n = noise.at(u * 18, v * 18);
      let hgt = 0.6 + (n - 0.5) * 0.25;
      if (grout < 0.02) hgt -= (1 - grout / 0.02) * 0.5;
      const pathK = Math.max(0, 1 - Math.abs(u - 0.5) * 4.2);
      hgt += pathK * 0.06; // 御道被踩得略高且平
      let rgh = 0.62 + (n - 0.5) * 0.2;
      if (grout < 0.02) rgh = 0.9;
      rgh -= pathK * 0.42; // 磨亮的包浆 = 低粗糙度
      const hc = clamp01(hgt) * 255, rc = clamp01(rgh) * 255;
      hImg.data[i] = hImg.data[i + 1] = hImg.data[i + 2] = hc;
      hImg.data[i + 3] = 255;
      rImg.data[i] = rImg.data[i + 1] = rImg.data[i + 2] = rc;
      rImg.data[i + 3] = 255;
    }
  }
  height.ctx.putImageData(hImg, 0, 0);
  rough.ctx.putImageData(rImg, 0, 0);

  return {
    map: tex(cv, { srgb: true, repeat: [4, 5], aniso: 8 }),
    normalMap: tex(heightToNormal(height.cv, 2.0), { repeat: [4, 5], aniso: 8 }),
    roughnessMap: tex(rough.cv, { repeat: [4, 5], aniso: 8 }),
  };
}

// ---------------------------------------------------------------------------
// 夯土墙：一层层版筑的痕
// ---------------------------------------------------------------------------
export function makeRammedEarthTexture(seed = 3312): THREE.CanvasTexture {
  const S = 512;
  const { cv, ctx } = canvas2d(S, S);
  const noise = new Noise(seed, 4, 24);
  ctx.fillStyle = '#6b5138';
  ctx.fillRect(0, 0, S, S);
  const img = ctx.getImageData(0, 0, S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      const strata = Math.sin(y / S * Math.PI * 14 + noise.at(x / S * 3, y / S * 3) * 2.4);
      const n = noise.at(x / S * 10, y / S * 10);
      const pit = noise.at(x / S * 40, y / S * 40);
      let k = 1 + strata * 0.07 + (n - 0.5) * 0.22;
      if (pit > 0.78) k *= 0.82; // 小的夯窝坑
      img.data[i] *= k; img.data[i + 1] *= k * 0.98; img.data[i + 2] *= k * 0.94;
    }
  }
  ctx.putImageData(img, 0, 0);
  return tex(cv, { srgb: true, repeat: [3, 2] });
}

// ---------------------------------------------------------------------------
// 青铜：铜绿斑驳
// ---------------------------------------------------------------------------
export interface BronzeTextures {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export function makeBronzeTextures(seed = 519): BronzeTextures {
  const S = 512;
  const { cv, ctx } = canvas2d(S, S);
  const noise = new Noise(seed, 4, 24);
  const rough = canvas2d(S, S);
  const img = ctx.createImageData(S, S);
  const rImg = rough.ctx.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      const u = x / S, v = y / S;
      const patch = noise.at(u * 5, v * 5);
      const fine = noise.at(u * 26, v * 26);
      // 铜胎：暗黄铜；锈斑：碱式碳酸铜的青绿
      const verdigris = clamp01((patch - 0.48) * 3.2);
      let r = 106 + fine * 24, g = 84 + fine * 20, b = 48 + fine * 14;
      r = r * (1 - verdigris) + 74 * verdigris;
      g = g * (1 - verdigris) + 116 * verdigris;
      b = b * (1 - verdigris) + 92 * verdigris;
      img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = 255;
      const rc = clamp01(0.34 + verdigris * 0.5 + (fine - 0.5) * 0.15) * 255;
      rImg.data[i] = rImg.data[i + 1] = rImg.data[i + 2] = rc;
      rImg.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  rough.ctx.putImageData(rImg, 0, 0);
  return { map: tex(cv, { srgb: true }), roughnessMap: tex(rough.cv) };
}

// ---------------------------------------------------------------------------
// 伪小篆：不用字体，用均一笔画现画「看起来像篆书」的字
// 每字一格：竖主干 + 横横 + 卷curly 弧线， deterministically 由种子生成
// ---------------------------------------------------------------------------
function drawSealGlyph(ctx: Ctx, cx: number, cy: number, size: number, seedNum: number): void {
  const rnd = new Noise(seedNum, 2, 8);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = 'rgba(196, 158, 84, 0.9)';
  ctx.lineWidth = size * 0.09;
  ctx.lineCap = 'round';
  const s = size / 2;
  const strokes = 3 + Math.floor(rnd.at(0.3, 0.7) * 3);
  // 中央竖
  ctx.beginPath();
  ctx.moveTo(0, -s * 0.9);
  ctx.quadraticCurveTo(s * 0.12 * (rnd.at(0.1, 0.2) - 0.5), 0, 0, s * 0.9);
  ctx.stroke();
  for (let i = 0; i < strokes; i++) {
    const y = -s * 0.7 + (i / Math.max(strokes - 1, 1)) * s * 1.5;
    const w = s * (0.4 + rnd.at(i * 0.37, 0.53) * 0.55);
    const kind = rnd.at(i * 0.71, 0.19);
    ctx.beginPath();
    if (kind < 0.5) {
      // 横向弧线（微垂）
      ctx.moveTo(-w, y);
      ctx.quadraticCurveTo(0, y + s * 0.12, w, y);
    } else if (kind < 0.8) {
      // 回环
      ctx.moveTo(-w * 0.6, y - s * 0.14);
      ctx.bezierCurveTo(w * 0.7, y - s * 0.3, w * 0.7, y + s * 0.3, -w * 0.6, y + s * 0.14);
    } else {
      // 双柱
      ctx.moveTo(-w, y - s * 0.16); ctx.lineTo(-w, y + s * 0.16);
      ctx.moveTo(w, y - s * 0.16); ctx.lineTo(w, y + s * 0.16);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** 屏风独扇：黑漆底 + 一列伪小篆 */
export function makeSealPanelTexture(seed = 66): THREE.CanvasTexture {
  const W = 256, H = 1024;
  const { cv, ctx } = canvas2d(W, H);
  const noise = new Noise(seed, 3, 16);
  ctx.fillStyle = '#141009';
  ctx.fillRect(0, 0, W, H);
  // 漆面暗纹
  const img = ctx.getImageData(0, 0, W, H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const k = 1 + (noise.at(x / W * 8, y / H * 8) - 0.5) * 0.3;
      img.data[i] *= k; img.data[i + 1] *= k; img.data[i + 2] *= k;
    }
  }
  ctx.putImageData(img, 0, 0);
  const chars = 5;
  for (let i = 0; i < chars; i++) {
    drawSealGlyph(ctx, W / 2, ((i + 0.5) / chars) * H, W * 0.52, seed * 131 + i * 17);
  }
  return tex(cv, { srgb: true });
}

/** 旌旗：暗红长幡 + 金边 + 一列伪小篆 */
export function makeBannerTexture(seed = 88): THREE.CanvasTexture {
  const W = 256, H = 1024;
  const { cv, ctx } = canvas2d(W, H);
  const noise = new Noise(seed, 3, 16);
  ctx.fillStyle = '#4d1a15';
  ctx.fillRect(0, 0, W, H);
  const img = ctx.getImageData(0, 0, W, H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const k = 1 + (noise.at(x / W * 6, y / H * 10) - 0.5) * 0.3;
      img.data[i] *= k; img.data[i + 1] *= k * 0.95; img.data[i + 2] *= k * 0.95;
    }
  }
  ctx.putImageData(img, 0, 0);
  // 金边
  ctx.strokeStyle = 'rgba(178, 140, 70, 0.85)';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, W - 20, H - 20);
  const chars = 6;
  for (let i = 0; i < chars; i++) {
    drawSealGlyph(ctx, W / 2, ((i + 0.5) / chars) * H, W * 0.5, seed * 97 + i * 31);
  }
  return tex(cv, { srgb: true });
}

// ---------------------------------------------------------------------------
// 藻井星图：梦核的天花板 —— 深蓝夜幕、金屑星子、一环环天轨
// ---------------------------------------------------------------------------
export function makeCaissonTexture(seed = 2718): THREE.CanvasTexture {
  const S = 512;
  const { cv, ctx } = canvas2d(S, S);
  const noise = new Noise(seed, 3, 16);
  const bg = ctx.createRadialGradient(S / 2, S / 2, 20, S / 2, S / 2, S * 0.7);
  bg.addColorStop(0, '#101a3a');
  bg.addColorStop(0.7, '#0a0f26');
  bg.addColorStop(1, '#05070f');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, S, S);
  // 星云抹几笔
  for (let i = 0; i < 5; i++) {
    const x = noise.at(i * 0.31, 0.7) * S, y = noise.at(0.3, i * 0.47) * S;
    const r = 60 + noise.at(i, 0.9) * 90;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const hue = i % 2 === 0 ? 'rgba(86, 108, 190,' : 'rgba(150, 96, 160,';
    g.addColorStop(0, `${hue} 0.10)`);
    g.addColorStop(1, `${hue} 0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // 天轨环
  ctx.strokeStyle = 'rgba(160, 170, 220, 0.16)';
  ctx.lineWidth = 1.5;
  for (const r of [70, 120, 175, 225]) {
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  // 金屑星子
  const starRng = new Noise(seed + 5, 2, 32);
  for (let i = 0; i < 160; i++) {
    const x = starRng.at(i * 0.618, 0.11) * S, y = starRng.at(0.37, i * 0.733) * S;
    const r = 0.5 + starRng.at(i * 0.17, 0.53) * 1.8;
    const a = 0.3 + starRng.at(i * 0.29, 0.91) * 0.7;
    ctx.fillStyle = `rgba(232, 214, 160, ${a})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  return tex(cv, { srgb: true });
}

// ---------------------------------------------------------------------------
// 小件：尘埃精灵、烟精灵、红毯
// ---------------------------------------------------------------------------
export function makeDustSprite(): THREE.CanvasTexture {
  const S = 64;
  const { cv, ctx } = canvas2d(S, S);
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255, 244, 220, 0.9)');
  g.addColorStop(0.4, 'rgba(255, 244, 220, 0.28)');
  g.addColorStop(1, 'rgba(255, 244, 220, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return tex(cv, { srgb: true });
}

export function makeSmokeSprite(seed = 12): THREE.CanvasTexture {
  const S = 64;
  const { cv, ctx } = canvas2d(S, S);
  const noise = new Noise(seed, 3, 8);
  const img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      const dx = (x - S / 2) / (S / 2), dy = (y - S / 2) / (S / 2);
      const d = Math.sqrt(dx * dx + dy * dy);
      const n = noise.at(x / S, y / S);
      const a = clamp01((1 - d) * (0.5 + n * 0.5)) * clamp01(1 - d * 0.8);
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 210;
      img.data[i + 3] = a * 160;
    }
  }
  ctx.putImageData(img, 0, 0);
  return tex(cv, { srgb: true });
}

export function makeCarpetTexture(seed = 4242): THREE.CanvasTexture {
  const W = 256, H = 1024;
  const { cv, ctx } = canvas2d(W, H);
  const noise = new Noise(seed, 4, 24);
  ctx.fillStyle = '#4a1512';
  ctx.fillRect(0, 0, W, H);
  const img = ctx.getImageData(0, 0, W, H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const n = noise.at(x / W * 20, y / H * 40);
      const k = 1 + (n - 0.5) * 0.3;
      img.data[i] *= k; img.data[i + 1] *= k * 0.9; img.data[i + 2] *= k * 0.9;
    }
  }
  ctx.putImageData(img, 0, 0);
  // 两条金线缘边
  ctx.strokeStyle = 'rgba(164, 128, 66, 0.55)';
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(16, H); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(W - 16, 0); ctx.lineTo(W - 16, H); ctx.stroke();
  return tex(cv, { srgb: true });
}