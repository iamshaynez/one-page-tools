/**
 * 《始皇帝的摇摇车》场景 — 全程序化，零外部模型与贴图。
 *
 * 大殿：秦风——玄漆巨柱、斗拱额枋、藻井三层、编钟与青铜连枝灯分列，
 *       「受命于天 · 既寿永昌」旌旗垂落；原本皇位的位置停着摇摇车。
 * 摇摇车：劣质塑料的清漆与划痕、褪色贴纸、发黄的羊毛壳、十八颗彩灯；
 *         摇动曲线是三层谐波叠出的非线性弧线，投币后由马达推背。
 * 皇帝：球面上用解析高斯雕出眉骨、眼窝、鼻梁、唇形与下颌（五官不做几何块），
 *       玄色衮服织金云纹、十二旒冕冠、玉组佩、佩剑；冕旒与玉佩用弹簧
 *       跟随摇动的角加速度，眼睛会眨，身体迟滞地前仰后合。
 * 渲染：PMREM 程序环境反射 + SSAO 环境光闭塞 + PCF 软阴影 + Bloom
 *       + ACES + 梦核调色（暗部暖雾、暗角、扫描线、颗粒、轻微色散）；
 *       「留影」以更高像素比重重渲一帧，相当于一次离线超分。
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  BANNERS, DampedSpring, LED_MODES, LED_PALETTE, MELODY_EIGHTHS, MUSIC_EIGHTH, PHOTO_PIXEL_RATIO,
  ROCK, RIDE, RUN_SECONDS, ledIntensity, ledModeAt, rockState, type LedMode, type RockState,
} from './qinride-core';
import { createQinrideAudio } from './qinride-audio';

export interface QinrideTick {
  running: boolean;
  thetaDeg: number;
  ledMode: LedMode;
  fps: number;
}

export interface QinrideOptions {
  onTick?(info: QinrideTick): void;
  reducedMotion?: boolean;
}

export interface QinrideHandle {
  insertCoin(): void;
  setMuted(m: boolean): void;
  setQuality(level: 'high' | 'low'): void;
  reset(): void;
  /** 仅诊断：直接摆相机（位置 + 可选目标点） */
  view(px: number, py: number, pz: number, tx?: number, ty?: number, tz?: number): void;
  /** 留影：以更高像素比重重渲一帧并返回 PNG */
  snapshot(): Promise<Blob | null>;
  /** 仅诊断：把摇动定格在给定角度（弧度），传 null 恢复 */
  pose(theta: number | null): void;
  /** 仅诊断：读回当前帧 */
  dataUrl(): string;
  stats(): Record<string, unknown>;
  dispose(): void;
}

const PLATFORM_H = 0.9;      // 台基顶面高度
const PIVOT_Y = PLATFORM_H + RIDE.pivotY;

// ---------------------------------------------------------------------------
// 程序化贴图：全部 Canvas 手绘
// ---------------------------------------------------------------------------
function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d')!;
  return [cv, ctx];
}

function canvasTex(cv: HTMLCanvasElement, srgb: boolean, repeat?: [number, number]): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(cv);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat[0], repeat[1]);
  }
  tex.anisotropy = 4;
  return tex;
}

/** 伪随机（可复现的花纹） */
function mulberry(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 青金石板地面：大板缝、细碎晶斑、暖色磨损 */
function paintFloor(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#191512';
  ctx.fillRect(0, 0, w, h);
  const rnd = mulberry(7);
  for (let i = 0; i < 2600; i++) {
    const x = rnd() * w, y = rnd() * h;
    const warm = rnd() < 0.3;
    ctx.fillStyle = warm ? `rgba(96,74,52,${0.02 + rnd() * 0.05})` : `rgba(150,158,168,${0.015 + rnd() * 0.05})`;
    ctx.fillRect(x, y, 1 + rnd() * 2.4, 1 + rnd() * 2.4);
  }
  ctx.strokeStyle = 'rgba(8,6,5,0.9)';
  ctx.lineWidth = 5;
  const cell = w / 4;
  for (let gx = 0; gx <= 4; gx++) {
    ctx.beginPath(); ctx.moveTo(gx * cell + 0.5, 0); ctx.lineTo(gx * cell + 0.5, h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, gx * cell + 0.5); ctx.lineTo(w, gx * cell + 0.5); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(120,105,86,0.14)';
  ctx.lineWidth = 1.4;
  for (let gx = 0; gx <= 4; gx++) {
    ctx.beginPath(); ctx.moveTo(gx * cell + 4, 0); ctx.lineTo(gx * cell + 4, h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, gx * cell + 4); ctx.lineTo(w, gx * cell + 4); ctx.stroke();
  }
}

/** 台基石：横条砌缝 */
function paintPlatform(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#221d18';
  ctx.fillRect(0, 0, w, h);
  const rnd = mulberry(11);
  const rows = 6;
  for (let r = 0; r < rows; r++) {
    const y = (r / rows) * h;
    ctx.fillStyle = `rgba(0,0,0,${0.25 + 0.12 * rnd()})`;
    ctx.fillRect(0, y, w, 3);
    ctx.strokeStyle = 'rgba(140,126,104,0.10)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, y + 4); ctx.lineTo(w, y + 4); ctx.stroke();
    for (let i = 0; i < 5; i++) {
      const x = ((r * 0.37 + i * 0.21) % 1) * w;
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(x, y, 2.5, h / rows);
    }
  }
  for (let i = 0; i < 1400; i++) {
    ctx.fillStyle = `rgba(${150 + rnd() * 40 | 0},${135 + rnd() * 30 | 0},${110 + rnd() * 30 | 0},0.045)`;
    ctx.fillRect(rnd() * w, rnd() * h, 1.6, 1.6);
  }
}

/** 玄漆木柱：竖向丝漆流光 + 金箍 */
function paintColumn(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const g = ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, '#171017');
  g.addColorStop(0.28, '#221722');
  g.addColorStop(0.5, '#2b1e2c');
  g.addColorStop(0.72, '#1e1420');
  g.addColorStop(1, '#120c13');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const rnd = mulberry(23);
  for (let i = 0; i < 160; i++) {
    const x = rnd() * w;
    ctx.fillStyle = `rgba(210,180,220,${0.012 + rnd() * 0.03})`;
    ctx.fillRect(x, 0, 1 + rnd() * 2, h);
  }
  // 上下两道金箍（贴图 v 向重复会拉伸，这里画在中带）
  for (const y of [h * 0.5 - 26, h * 0.5 + 26]) {
    const gg = ctx.createLinearGradient(0, y - 10, 0, y + 10);
    gg.addColorStop(0, '#8a6a2e');
    gg.addColorStop(0.5, '#d8b464');
    gg.addColorStop(1, '#71571f');
    ctx.fillStyle = gg;
    ctx.fillRect(0, y - 9, w, 18);
  }
}

/** 额枋彩绘：青绿底、金线箍头、旋子云纹 */
function paintBeam(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#14343c';
  ctx.fillRect(0, 0, w, h);
  const rnd = mulberry(31);
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = `rgba(10,26,30,${rnd() * 0.25})`;
    ctx.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 5, 1.4);
  }
  // 箍头：两端金线与朱带
  for (const x of [0, w - 46]) {
    ctx.fillStyle = '#7d2a22';
    ctx.fillRect(x, 0, 46, h);
    ctx.fillStyle = '#c9a35a';
    ctx.fillRect(x + 6, 0, 5, h);
    ctx.fillRect(x + 35, 0, 5, h);
  }
  // 旋子团窠
  const cx = w / 2, cy = h / 2;
  for (let k = -1; k <= 1; k++) {
    const ox = cx + k * 170;
    ctx.strokeStyle = '#c9a35a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(ox, cy, 34, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(ox, cy, 22, 0, Math.PI * 2);
    ctx.strokeStyle = '#3d8c86';
    ctx.stroke();
    // 一珠居中
    ctx.fillStyle = '#c9a35a';
    ctx.beginPath(); ctx.arc(ox, cy, 6, 0, Math.PI * 2); ctx.fill();
    // 两侧如意云头
    ctx.strokeStyle = '#c9a35a';
    ctx.lineWidth = 2.4;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(ox + s * 62, cy, 16, -1.1, 1.1);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ox + s * 88, cy, 10, -1.2, 1.2);
      ctx.stroke();
    }
  }
}

/** 帷幔：玄底金绣团纹 + 竖褶 */
function paintDrape(ctx: CanvasRenderingContext2D, w: number, h: number, bump: boolean): void {
  if (bump) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    const rnd = mulberry(41);
    for (let i = 0; i < 26; i++) {
      const x = (i / 26) * w + rnd() * 14;
      const g = ctx.createLinearGradient(x - 14, 0, x + 14, 0);
      g.addColorStop(0, '#6a6a6a');
      g.addColorStop(0.5, '#9c9c9c');
      g.addColorStop(1, '#6a6a6a');
      ctx.fillStyle = g;
      ctx.fillRect(x - 14, 0, 28, h);
    }
    return;
  }
  ctx.fillStyle = '#150e14';
  ctx.fillRect(0, 0, w, h);
  const rnd = mulberry(43);
  for (let i = 0; i < 26; i++) {
    const x = (i / 26) * w + rnd() * 14;
    const g = ctx.createLinearGradient(x - 14, 0, x + 14, 0);
    g.addColorStop(0, 'rgba(0,0,0,0.4)');
    g.addColorStop(0.5, 'rgba(190,160,120,0.13)');
    g.addColorStop(1, 'rgba(0,0,0,0.4)');
    ctx.fillStyle = g;
    ctx.fillRect(x - 14, 0, 28, h);
  }
  // 金绣团窠
  for (let gy = 0; gy < 4; gy++) {
    for (let gx = 0; gx < 3; gx++) {
      const cx = (gx + 0.5) * (w / 3), cy = (gy + 0.5) * (h / 4);
      ctx.strokeStyle = 'rgba(190,150,84,0.55)';
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(cx, cy, 26, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, 14, 0.4, Math.PI * 1.7); ctx.stroke();
      ctx.fillStyle = 'rgba(190,150,84,0.4)';
      ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2); ctx.fill();
    }
  }
  // 底缘垂穗
  ctx.fillStyle = 'rgba(160,120,60,0.5)';
  for (let i = 0; i < 40; i++) ctx.fillRect((i / 40) * w, h - 10, 3, 10);
}

/** 屏风：黑漆描金云龙纹（曲线团成螭龙意象）+ 凹凸 */
function paintScreen(ctx: CanvasRenderingContext2D, w: number, h: number, bump: boolean): void {
  if (bump) {
    ctx.fillStyle = '#3c3c3c';
    ctx.fillRect(0, 0, w, h);
  } else {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#1b1210');
    g.addColorStop(1, '#0e0a09');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
  const rnd = mulberry(53);
  const ink = bump ? '#d8d8d8' : 'rgba(212,169,92,0.85)';
  ctx.strokeStyle = ink;
  ctx.lineWidth = bump ? 7 : 3;
  // 主龙：脊柱曲线 + 云足
  ctx.beginPath();
  ctx.moveTo(w * 0.18, h * 0.82);
  ctx.bezierCurveTo(w * 0.3, h * 0.52, w * 0.16, h * 0.4, w * 0.4, h * 0.3);
  ctx.bezierCurveTo(w * 0.62, h * 0.2, w * 0.56, h * 0.5, w * 0.82, h * 0.42);
  ctx.stroke();
  // 龙首
  ctx.beginPath();
  ctx.arc(w * 0.84, h * 0.4, bump ? 30 : 16, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(w * 0.84, h * 0.4);
  ctx.quadraticCurveTo(w * 0.9, h * 0.34, w * 0.93, h * 0.3);
  ctx.stroke();
  // 四足与尾
  for (const [fx, fy, ex, ey] of [[0.3, 0.72, 0.36, 0.86], [0.52, 0.6, 0.56, 0.76], [0.66, 0.5, 0.7, 0.68], [0.24, 0.78, 0.18, 0.9]] as const) {
    ctx.beginPath();
    ctx.moveTo(w * fx, h * fy);
    ctx.quadraticCurveTo(w * ((fx + ex) / 2) + 20, h * ((fy + ey) / 2), w * ex, h * ey);
    ctx.stroke();
  }
  // 云纹
  ctx.lineWidth = bump ? 5 : 2;
  for (let i = 0; i < 12; i++) {
    const cx = rnd() * w, cy = rnd() * h;
    ctx.beginPath();
    ctx.arc(cx, cy, 12 + rnd() * 16, 0, Math.PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + 16, cy + 6, 7 + rnd() * 8, Math.PI, Math.PI * 2);
    ctx.stroke();
  }
  // 边框回纹带
  const band = 26;
  if (bump) { ctx.fillStyle = '#6e6e6e'; ctx.fillRect(0, 0, w, band); ctx.fillRect(0, h - band, w, band); }
  else { ctx.fillStyle = '#241a14'; ctx.fillRect(0, 0, w, band); ctx.fillRect(0, h - band, w, band); }
  ctx.strokeStyle = bump ? '#cccccc' : 'rgba(212,169,92,0.7)';
  ctx.lineWidth = bump ? 4 : 1.6;
  for (let x = 6; x < w - 8; x += 16) {
    for (const y of [band / 2, h - band / 2]) {
      ctx.strokeRect(x, y - 6, 10, 12);
    }
  }
}

/** 藻井圈带：青绿金彩几何 */
function paintCoffer(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#173a40';
  ctx.fillRect(0, 0, w, h);
  const rnd = mulberry(59);
  for (let i = 0; i < 700; i++) {
    ctx.fillStyle = `rgba(8,24,28,${rnd() * 0.3})`;
    ctx.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 4, 1.2);
  }
  ctx.strokeStyle = '#c9a35a';
  ctx.lineWidth = 4;
  ctx.strokeRect(6, 6, w - 12, h - 12);
  ctx.strokeStyle = '#7d2a22';
  ctx.lineWidth = 3;
  ctx.strokeRect(16, 16, w - 32, h - 32);
  // 斜方格锦
  ctx.strokeStyle = 'rgba(190,150,84,0.4)';
  ctx.lineWidth = 1.6;
  const step = 34;
  for (let x = -h; x < w + h; x += step) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + h, h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + h, 0); ctx.lineTo(x, h); ctx.stroke();
  }
  // 中心团花
  ctx.fillStyle = '#c9a35a';
  ctx.beginPath(); ctx.arc(w / 2, h / 2, 12, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#c9a35a';
  ctx.beginPath(); ctx.arc(w / 2, h / 2, 24, 0, Math.PI * 2); ctx.stroke();
}

/** 井心蟠龙团窠 */
function paintMedallion(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const g = ctx.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w / 2);
  g.addColorStop(0, '#2a5452');
  g.addColorStop(0.7, '#15333a');
  g.addColorStop(1, '#0d2126');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#c9a35a';
  for (const r of [w * 0.46, w * 0.36, w * 0.22]) {
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2); ctx.stroke();
  }
  // 蟠龙：一条盘起来的 S
  ctx.lineWidth = 5;
  ctx.beginPath();
  for (let a = 0; a < Math.PI * 5.5; a += 0.15) {
    const r = w * 0.09 + a * w * 0.024;
    const x = w / 2 + Math.cos(a) * r, y = h / 2 + Math.sin(a) * r;
    if (a === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
  // 龙首点睛
  ctx.fillStyle = '#c9a35a';
  const ha = Math.PI * 5.5, hr = w * 0.09 + ha * w * 0.024;
  ctx.beginPath(); ctx.arc(w / 2 + Math.cos(ha) * hr + 6, h / 2 + Math.sin(ha) * hr, 9, 0, Math.PI * 2); ctx.fill();
}

/** 旌旗：玄底金字 + 镶边 */
function paintBanner(ctx: CanvasRenderingContext2D, w: number, h: number, text: string): void {
  ctx.fillStyle = '#171017';
  ctx.fillRect(0, 0, w, h);
  const rnd = mulberry(67);
  for (let i = 0; i < 500; i++) {
    ctx.fillStyle = `rgba(200,170,120,${rnd() * 0.05})`;
    ctx.fillRect(rnd() * w, rnd() * h, 1.5, 1.5);
  }
  ctx.strokeStyle = '#c9a35a';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, w - 20, h - 20);
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, w - 48, h - 48);
  ctx.fillStyle = '#d8b464';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const chars = [...text];
  const size = Math.min(120, (h - 90) / chars.length * 0.86);
  ctx.font = `600 ${size}px "STKaiti","KaiTi","Noto Serif SC",serif`;
  chars.forEach((ch, i) => {
    ctx.fillText(ch, w / 2, 46 + (i + 0.5) * ((h - 92) / chars.length));
  });
  // 岁月：边缘磨白
  const g = ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, 'rgba(60,50,40,0.5)');
  g.addColorStop(0.2, 'rgba(60,50,40,0)');
  g.addColorStop(0.8, 'rgba(60,50,40,0)');
  g.addColorStop(1, 'rgba(60,50,40,0.5)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/** 地毯：朱红褪色 + 回纹边 */
function paintCarpet(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#6d2420');
  g.addColorStop(1, '#4e1a18');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const rnd = mulberry(71);
  for (let i = 0; i < 3600; i++) {
    ctx.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.06)' : 'rgba(220,180,120,0.05)';
    ctx.fillRect(rnd() * w, rnd() * h, 2, 2);
  }
  ctx.strokeStyle = 'rgba(216,180,100,0.65)';
  ctx.lineWidth = 5;
  ctx.strokeRect(14, 14, w - 28, h - 28);
  ctx.lineWidth = 2;
  ctx.strokeRect(30, 30, w - 60, h - 60);
  ctx.strokeStyle = 'rgba(216,180,100,0.4)';
  for (let x = 50; x < w - 46; x += 22) {
    ctx.strokeRect(x, 44, 10, 10);
    ctx.strokeRect(x, h - 54, 10, 10);
  }
}

/** 羊毛壳：团簇疙瘩凹凸 */
function paintWool(ctx: CanvasRenderingContext2D, w: number, h: number, bump: boolean): void {
  ctx.fillStyle = bump ? '#808080' : '#f2eee2';
  ctx.fillRect(0, 0, w, h);
  const rnd = mulberry(83);
  const n = 900;
  for (let i = 0; i < n; i++) {
    const x = rnd() * w, y = rnd() * h, r = 6 + rnd() * 16;
    const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.2, x, y, r);
    if (bump) {
      g.addColorStop(0, '#b8b8b8');
      g.addColorStop(0.75, '#8c8c8c');
      g.addColorStop(1, '#5f5f5f');
    } else {
      const v = 226 + rnd() * 26 | 0;
      g.addColorStop(0, `rgb(${v + 14},${v + 12},${v})`);
      g.addColorStop(0.8, `rgb(${v - 10},${v - 10},${v - 14})`);
      g.addColorStop(1, `rgba(190,182,160,0.35)`);
    }
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  if (bump) return;
  // 发黄与污渍
  for (let i = 0; i < 26; i++) {
    const x = rnd() * w, y = h * (0.6 + rnd() * 0.4);
    ctx.fillStyle = `rgba(150,124,70,${0.04 + rnd() * 0.09})`;
    ctx.beginPath(); ctx.ellipse(x, y, 20 + rnd() * 60, 12 + rnd() * 30, rnd() * 3, 0, Math.PI * 2); ctx.fill();
  }
}

/** 劣质塑料：底色 + 划痕 + 磨白，以及配套粗糙度图 */
function paintPlastic(ctx: CanvasRenderingContext2D, w: number, h: number, rough: boolean): void {
  if (rough) {
    ctx.fillStyle = '#a89f92';
    ctx.fillRect(0, 0, w, h);
  } else {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#efe9d8');
    g.addColorStop(1, '#e2dbc6');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
  const rnd = mulberry(97);
  for (let i = 0; i < 240; i++) {
    const x = rnd() * w, y = rnd() * h, len = 8 + rnd() * 60, a = rnd() * Math.PI * 2;
    ctx.strokeStyle = rough
      ? `rgba(40,32,24,${0.08 + rnd() * 0.2})`
      : `rgba(120,105,84,${0.05 + rnd() * 0.13})`;
    ctx.lineWidth = 0.8 + rnd() * 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }
  if (rough) {
    // 高粗区：磨旧的亮斑
    for (let i = 0; i < 30; i++) {
      ctx.fillStyle = `rgba(235,230,220,${0.08 + rnd() * 0.18})`;
      ctx.beginPath(); ctx.ellipse(rnd() * w, rnd() * h, 10 + rnd() * 40, 6 + rnd() * 24, rnd() * 3, 0, Math.PI * 2); ctx.fill();
    }
  }
}

/** 座面乙烯：裂纹与磨亮 */
function paintVinyl(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#a32622';
  ctx.fillRect(0, 0, w, h);
  const rnd = mulberry(101);
  for (let i = 0; i < 1300; i++) {
    ctx.fillStyle = rnd() < 0.5 ? 'rgba(60,10,8,0.10)' : 'rgba(255,190,150,0.06)';
    ctx.fillRect(rnd() * w, rnd() * h, 2, 2);
  }
  // 裂纹网
  ctx.strokeStyle = 'rgba(46,8,6,0.55)';
  for (let i = 0; i < 26; i++) {
    let x = rnd() * w, y = rnd() * h;
    ctx.lineWidth = 0.7 + rnd();
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let k = 0; k < 5; k++) {
      x += (rnd() - 0.5) * 60;
      y += (rnd() - 0.5) * 60;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // 磨亮
  for (let i = 0; i < 12; i++) {
    ctx.fillStyle = 'rgba(255,210,170,0.10)';
    ctx.beginPath(); ctx.ellipse(rnd() * w, rnd() * h, 16 + rnd() * 34, 10 + rnd() * 22, rnd() * 3, 0, Math.PI * 2); ctx.fill();
  }
}

/** 山羊脸徽记贴纸：褪色 + 磨损 + 一角翘边 */
function paintBadge(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#3f74c9';
  ctx.fillRect(0, 0, w, h);
  const cx = w / 2, cy = h * 0.52;
  // 脸盘（奶油色）
  ctx.fillStyle = '#f3e3b2';
  ctx.beginPath(); ctx.ellipse(cx, cy, w * 0.3, h * 0.34, 0, 0, Math.PI * 2); ctx.fill();
  // 羊毛帽
  ctx.fillStyle = '#f6f2e6';
  ctx.beginPath(); ctx.arc(cx, cy - h * 0.22, w * 0.31, Math.PI, 0); ctx.fill();
  for (const k of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(cx + k * w * 0.26, cy - h * 0.1, w * 0.14, Math.PI * 1.2, Math.PI * 2.2);
    ctx.fill();
  }
  // 角
  ctx.strokeStyle = '#d9a437';
  ctx.lineWidth = w * 0.07;
  ctx.lineCap = 'round';
  for (const k of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + k * w * 0.16, cy - h * 0.4);
    ctx.quadraticCurveTo(cx + k * w * 0.4, cy - h * 0.62, cx + k * w * 0.3, cy - h * 0.82);
    ctx.stroke();
  }
  // 眼睛
  ctx.fillStyle = '#181410';
  for (const k of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(cx + k * w * 0.12, cy - h * 0.04, w * 0.045, h * 0.075, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx + k * w * 0.12 + w * 0.014, cy - h * 0.08, w * 0.014, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#181410';
  }
  // 腮红 + 笑
  ctx.fillStyle = 'rgba(235,120,130,0.55)';
  for (const k of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(cx + k * w * 0.2, cy + h * 0.1, w * 0.05, h * 0.035, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = '#181410';
  ctx.lineWidth = w * 0.03;
  ctx.beginPath();
  ctx.arc(cx, cy + h * 0.08, w * 0.11, 0.35, Math.PI - 0.35);
  ctx.stroke();
  // 型号小字
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = `600 ${Math.round(h * 0.09)}px "SF Mono",Menlo,monospace`;
  ctx.textAlign = 'center';
  ctx.fillText('XY·2211', cx, h * 0.93);
  // 褪色与划痕
  const rnd = mulberry(109);
  for (let i = 0; i < 500; i++) {
    ctx.fillStyle = `rgba(230,220,200,${rnd() * 0.14})`;
    ctx.fillRect(rnd() * w, rnd() * h, 1.6, 1.6);
  }
  // 右下角翘边：亮三角
  ctx.fillStyle = 'rgba(20,16,12,0.8)';
  ctx.beginPath();
  ctx.moveTo(w - 26, h); ctx.lineTo(w, h - 30); ctx.lineTo(w, h); ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(240,236,224,0.9)';
  ctx.beginPath();
  ctx.moveTo(w - 26, h); ctx.lineTo(w - 8, h - 24); ctx.lineTo(w - 8, h); ctx.closePath();
  ctx.fill();
}

/** 光锥渐变（体积光假体用） */
function paintShaft(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(255,226,180,0.9)');
  g.addColorStop(0.5, 'rgba(255,214,160,0.38)');
  g.addColorStop(1, 'rgba(255,206,150,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/** 顶棚暗纹 */
function paintCeiling(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#120e0d';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(150,120,70,0.16)';
  ctx.lineWidth = 2;
  const cell = w / 6;
  for (let x = 0; x <= 6; x++) { ctx.beginPath(); ctx.moveTo(x * cell, 0); ctx.lineTo(x * cell, h); ctx.stroke(); }
  for (let y = 0; y <= 3; y++) { ctx.beginPath(); ctx.moveTo(0, y * (h / 3)); ctx.lineTo(w, y * (h / 3)); ctx.stroke(); }
  for (let gx = 0; gx < 6; gx++) {
    for (let gy = 0; gy < 3; gy++) {
      ctx.strokeRect(gx * cell + 14, gy * (h / 3) + 10, cell - 28, h / 3 - 20);
    }
  }
}

// ---------------------------------------------------------------------------
// 五官雕刻：解析高斯在单位球方向上叠加，得到眉骨/眼窝/鼻/唇/颏的连续起伏
// ---------------------------------------------------------------------------
interface FaceBump { x: number; y: number; z: number; s: number; p: number; amp: number }

const SKIN_BUMPS: FaceBump[] = [
  // 颅后饱满
  { x: 0, y: 0.25, z: -1, s: 0.6, p: 0.6, amp: 0.02 },
  // 额丘
  { x: -0.2, y: 0.55, z: 0.81, s: 0.2, p: 0.2, amp: 0.008 },
  { x: 0.2, y: 0.55, z: 0.81, s: 0.2, p: 0.2, amp: 0.008 },
  // 眉弓
  { x: -0.34, y: 0.2, z: 0.92, s: 0.17, p: 0.07, amp: 0.012 },
  { x: 0.34, y: 0.2, z: 0.92, s: 0.17, p: 0.07, amp: 0.012 },
  // 眼窝
  { x: -0.32, y: 0.13, z: 0.94, s: 0.13, p: 0.1, amp: -0.016 },
  { x: 0.32, y: 0.13, z: 0.94, s: 0.13, p: 0.1, amp: -0.016 },
  // 颧骨
  { x: -0.56, y: -0.03, z: 0.83, s: 0.19, p: 0.14, amp: 0.008 },
  { x: 0.56, y: -0.03, z: 0.83, s: 0.19, p: 0.14, amp: 0.008 },
  // 颊微陷
  { x: -0.42, y: -0.3, z: 0.86, s: 0.15, p: 0.12, amp: -0.006 },
  { x: 0.42, y: -0.3, z: 0.86, s: 0.15, p: 0.12, amp: -0.006 },
  // 鼻梁三段 + 鼻头 + 翼
  { x: 0, y: 0.14, z: 0.99, s: 0.045, p: 0.05, amp: 0.014 },
  { x: 0, y: 0, z: 1, s: 0.05, p: 0.055, amp: 0.02 },
  { x: 0, y: -0.13, z: 0.99, s: 0.06, p: 0.06, amp: 0.03 },
  { x: -0.1, y: -0.17, z: 0.98, s: 0.045, p: 0.05, amp: 0.008 },
  { x: 0.1, y: -0.17, z: 0.98, s: 0.045, p: 0.05, amp: 0.008 },
  // 人中
  { x: 0, y: -0.25, z: 0.97, s: 0.028, p: 0.04, amp: -0.005 },
  // 上下唇 + 唇缝
  { x: 0, y: -0.31, z: 0.95, s: 0.13, p: 0.035, amp: 0.01 },
  { x: 0, y: -0.4, z: 0.92, s: 0.1, p: 0.04, amp: 0.011 },
  { x: 0, y: -0.355, z: 0.93, s: 0.1, p: 0.024, amp: -0.006 },
  // 嘴角
  { x: -0.2, y: -0.35, z: 0.91, s: 0.04, p: 0.035, amp: -0.004 },
  { x: 0.2, y: -0.35, z: 0.91, s: 0.04, p: 0.035, amp: -0.004 },
  // 颏与颏沟
  { x: 0, y: -0.72, z: 0.69, s: 0.15, p: 0.13, amp: 0.012 },
  { x: 0, y: -0.5, z: 0.86, s: 0.06, p: 0.05, amp: -0.004 },
  // 下颌缘
  { x: -0.56, y: -0.56, z: 0.62, s: 0.24, p: 0.1, amp: 0.009 },
  { x: 0.56, y: -0.56, z: 0.62, s: 0.24, p: 0.1, amp: 0.009 },
];

const SKIN_TINTS: { x: number; y: number; z: number; s: number; color: [number, number, number]; k: number }[] = [
  // 眼窝阴影
  { x: -0.32, y: 0.13, z: 0.94, s: 0.15, color: [0.62, 0.5, 0.42], k: 0.5 },
  { x: 0.32, y: 0.13, z: 0.94, s: 0.15, color: [0.62, 0.5, 0.42], k: 0.5 },
  // 腮红
  { x: -0.46, y: -0.18, z: 0.87, s: 0.16, color: [0.86, 0.5, 0.42], k: 0.16 },
  { x: 0.46, y: -0.18, z: 0.87, s: 0.16, color: [0.86, 0.5, 0.42], k: 0.16 },
  // 唇色
  { x: 0, y: -0.31, z: 0.95, s: 0.1, color: [0.72, 0.36, 0.32], k: 0.85 },
  { x: 0, y: -0.4, z: 0.92, s: 0.085, color: [0.68, 0.35, 0.32], k: 0.8 },
  // 胡须区（颌周暗色）
  { x: -0.2, y: -0.36, z: 0.9, s: 0.12, color: [0.4, 0.33, 0.28], k: 0.4 },
  { x: 0.2, y: -0.36, z: 0.9, s: 0.12, color: [0.4, 0.33, 0.28], k: 0.4 },
  { x: 0, y: -0.62, z: 0.77, s: 0.13, color: [0.42, 0.35, 0.3], k: 0.5 },
  // 眉毛暗影
  { x: -0.34, y: 0.2, z: 0.92, s: 0.09, color: [0.3, 0.24, 0.2], k: 0.5 },
  { x: 0.34, y: 0.2, z: 0.92, s: 0.09, color: [0.3, 0.24, 0.2], k: 0.5 },
  // 额头暗纹（两条淡横纹）
  { x: 0, y: 0.52, z: 0.85, s: 0.03, color: [0.55, 0.45, 0.38], k: 0.35 },
  { x: 0, y: 0.42, z: 0.89, s: 0.03, color: [0.55, 0.45, 0.38], k: 0.28 },
];

/** 各向异性高斯：以中心方向为轴，s 为切向 σ，p 为轴向 σ */
function gaussAt(d: THREE.Vector3, c: THREE.Vector3, s: number, p: number): number {
  const par = d.dot(c);
  // 切向差向量 = d - par*c，其长度即角距（小角度近似）
  const qx = d.x - par * c.x, qy = d.y - par * c.y, qz = d.z - par * c.z;
  const t2 = (qx * qx + qy * qy + qz * qz) / (s * s);
  const p2 = (par - 1) * (par - 1) / (p * p);
  return Math.exp(-0.5 * (t2 + p2));
}

const _gc = new THREE.Vector3();
function faceHeight(d: THREE.Vector3): number {
  let h = 0;
  for (const b of SKIN_BUMPS) {
    _gc.set(b.x, b.y, b.z).normalize();
    h += b.amp * gaussAt(d, _gc, b.s, b.p);
  }
  return h;
}

/** 在球面 UV 上逐像素生成皮肤三图（颜色 / 凹凸 / 粗糙度） */
function buildSkinMaps(): { color: THREE.CanvasTexture; bump: THREE.CanvasTexture; rough: THREE.CanvasTexture } {
  const W = 1024, H = 512;
  const [cvC, cc] = makeCanvas(W, H);
  const [cvB, cb] = makeCanvas(W, H);
  const [cvR, cr] = makeCanvas(W, H);
  const imgC = cc.createImageData(W, H);
  const imgB = cb.createImageData(W, H);
  const imgR = cr.createImageData(W, H);
  const base: [number, number, number] = [0.85, 0.68, 0.55];
  const d = new THREE.Vector3();
  const rnd = mulberry(211);
  const pore = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) pore[i] = rnd();

  for (let py = 0; py < H; py++) {
    const v = py / H;
    const theta = v * Math.PI;
    const sinT = Math.sin(theta), cosT = Math.cos(theta);
    for (let px = 0; px < W; px++) {
      const u = px / W;
      const phi = u * Math.PI * 2;
      // 与 SphereGeometry 的 UV 约定一致（脸位于 u=0.25 的 +Z 方向）
      d.set(-Math.cos(phi) * sinT, cosT, Math.sin(phi) * sinT).normalize();
      const hgt = faceHeight(d);
      let r = base[0], g = base[1], b = base[2];
      for (const t of SKIN_TINTS) {
        _gc.set(t.x, t.y, t.z).normalize();
        const w = gaussAt(d, _gc, t.s, t.s * 0.7) * t.k;
        r += (t.color[0] - r) * w;
        g += (t.color[1] - g) * w;
        b += (t.color[2] - b) * w;
      }
      // 微噪声：毛孔 / 肤色不均
      const i = py * W + px;
      const n = (pore[i] - 0.5) * 0.05;
      const o = i * 4;
      imgC.data[o] = Math.max(0, Math.min(255, (r + n) * 255));
      imgC.data[o + 1] = Math.max(0, Math.min(255, (g + n) * 255));
      imgC.data[o + 2] = Math.max(0, Math.min(255, (b + n) * 255));
      imgC.data[o + 3] = 255;
      const bv = Math.max(0, Math.min(255, 128 + (hgt / 0.03) * 110 + (pore[i] - 0.5) * 26));
      imgB.data[o] = bv; imgB.data[o + 1] = bv; imgB.data[o + 2] = bv; imgB.data[o + 3] = 255;
      // 唇更亮，T 区略油，其余哑
      const lipW = gaussAt(d, _gc.set(0, -0.355, 0.93).normalize(), 0.09, 0.05);
      const rv = 165 - lipW * 70 + (pore[i] - 0.5) * 30;
      imgR.data[o] = rv; imgR.data[o + 1] = rv; imgR.data[o + 2] = rv; imgR.data[o + 3] = 255;
    }
  }
  cc.putImageData(imgC, 0, 0);
  cb.putImageData(imgB, 0, 0);
  cr.putImageData(imgR, 0, 0);
  return { color: canvasTex(cvC, true), bump: canvasTex(cvB, false), rough: canvasTex(cvR, false) };
}

/** 用位移后的球雕出头骨 */
function buildSkull(radius: number): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(radius, 96, 80);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const d = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    d.set(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize();
    const h = faceHeight(d);
    const r = radius + h;
    pos.setXYZ(i, d.x * r * 0.94, d.y * r * 1.05, d.z * r);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** 旋子云纹织金衮服 */
function paintRobe(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#160f16';
  ctx.fillRect(0, 0, w, h);
  const rnd = mulberry(131);
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = `rgba(${200 + rnd() * 40 | 0},${165 + rnd() * 30 | 0},${90 + rnd() * 30 | 0},${rnd() * 0.08})`;
    ctx.fillRect(rnd() * w, rnd() * h, 1.4, 1.4);
  }
  // 暗纹团窠
  ctx.strokeStyle = 'rgba(190,150,80,0.28)';
  ctx.lineWidth = 2;
  for (let gy = 0; gy < 4; gy++) {
    for (let gx = 0; gx < 5; gx++) {
      const cx = (gx + 0.5) * (w / 5), cy = (gy + 0.5) * (h / 4);
      ctx.beginPath(); ctx.arc(cx, cy, 20, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, 11, 0.5, Math.PI * 1.8); ctx.stroke();
    }
  }
  // 金线衣缘
  ctx.strokeStyle = '#c9a35a';
  ctx.lineWidth = 10;
  ctx.beginPath(); ctx.moveTo(0, h * 0.06); ctx.lineTo(w, h * 0.02); ctx.stroke();
  ctx.strokeStyle = '#7d2a22';
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(0, h * 0.1); ctx.lineTo(w, h * 0.06); ctx.stroke();
}
// ---------------------------------------------------------------------------
// 材质集
// ---------------------------------------------------------------------------
interface Mats {
  floor: THREE.MeshStandardMaterial;
  platform: THREE.MeshStandardMaterial;
  stone: THREE.MeshStandardMaterial;
  column: THREE.MeshPhysicalMaterial;
  beam: THREE.MeshStandardMaterial;
  gold: THREE.MeshStandardMaterial;
  bronze: THREE.MeshStandardMaterial;
  darkWood: THREE.MeshStandardMaterial;
  screen: THREE.MeshPhysicalMaterial;
  drape: THREE.MeshStandardMaterial;
  banner: THREE.MeshStandardMaterial;
  carpet: THREE.MeshStandardMaterial;
  coffer: THREE.MeshStandardMaterial;
  medallion: THREE.MeshStandardMaterial;
  ceiling: THREE.MeshStandardMaterial;
  slit: THREE.MeshBasicMaterial;
  wool: THREE.MeshPhysicalMaterial;
  plastic: THREE.MeshPhysicalMaterial;
  plasticYellow: THREE.MeshPhysicalMaterial;
  vinyl: THREE.MeshPhysicalMaterial;
  sticker: THREE.MeshStandardMaterial;
  grip: THREE.MeshPhysicalMaterial;
  coinMetal: THREE.MeshStandardMaterial;
  bulb: THREE.MeshBasicMaterial;
  skin: THREE.MeshStandardMaterial;
  robe: THREE.MeshPhysicalMaterial;
  lacquer: THREE.MeshPhysicalMaterial;
  jade: THREE.MeshPhysicalMaterial;
  hair: THREE.MeshStandardMaterial;
  beard: THREE.MeshStandardMaterial;
  eyeWhite: THREE.MeshPhysicalMaterial;
  pupil: THREE.MeshStandardMaterial;
  iris: THREE.MeshStandardMaterial;
  blush: THREE.MeshStandardMaterial;
  smile: THREE.MeshStandardMaterial;
  flame: THREE.MeshBasicMaterial;
  shaft: THREE.MeshBasicMaterial;
}

function buildMaterials(): Mats {
  // —— 大殿 ——
  const [cvFloor, cFloor] = makeCanvas(1024, 1024);
  paintFloor(cFloor, 1024, 1024);
  const [cvPlat, cPlat] = makeCanvas(512, 512);
  paintPlatform(cPlat, 512, 512);
  const [cvCol, cCol] = makeCanvas(256, 512);
  paintColumn(cCol, 256, 512);
  const [cvBeam, cBeam] = makeCanvas(1024, 256);
  paintBeam(cBeam, 1024, 256);
  const [cvScreen, cScreen] = makeCanvas(1024, 768);
  paintScreen(cScreen, 1024, 768, false);
  const [cvScreenB, cScreenB] = makeCanvas(512, 384);
  paintScreen(cScreenB, 512, 384, true);
  const [cvDrape, cDrape] = makeCanvas(512, 512);
  paintDrape(cDrape, 512, 512, false);
  const [cvDrapeB, cDrapeB] = makeCanvas(256, 256);
  paintDrape(cDrapeB, 256, 256, true);
  const [cvCarp, cCarp] = makeCanvas(512, 512);
  paintCarpet(cCarp, 512, 512);
  const [cvCoff, cCoff] = makeCanvas(512, 512);
  paintCoffer(cCoff, 512, 512);
  const [cvMed, cMed] = makeCanvas(512, 512);
  paintMedallion(cMed, 512, 512);
  const [cvCeil, cCeil] = makeCanvas(512, 256);
  paintCeiling(cCeil, 512, 256);
  const bannerTexs = BANNERS.map((text) => {
    const [cv, c] = makeCanvas(256, 768);
    paintBanner(c, 256, 768, text);
    return canvasTex(cv, true);
  });

  // —— 摇摇车 ——
  const [cvWool, cWool] = makeCanvas(512, 512);
  paintWool(cWool, 512, 512, false);
  const [cvWoolB, cWoolB] = makeCanvas(256, 256);
  paintWool(cWoolB, 256, 256, true);
  const [cvPla, cPla] = makeCanvas(512, 512);
  paintPlastic(cPla, 512, 512, false);
  const [cvPlaR, cPlaR] = makeCanvas(256, 256);
  paintPlastic(cPlaR, 256, 256, true);
  const [cvVin, cVin] = makeCanvas(512, 512);
  paintVinyl(cVin, 512, 512);
  const [cvBadge, cBadge] = makeCanvas(512, 512);
  paintBadge(cBadge, 512, 512);

  // —— 皇帝 ——
  const skinMaps = buildSkinMaps();
  const [cvRobe, cRobe] = makeCanvas(512, 512);
  paintRobe(cRobe, 512, 512);

  return {
    floor: new THREE.MeshStandardMaterial({ map: canvasTex(cvFloor, true, [5, 5]), roughness: 0.42, metalness: 0.06, envMapIntensity: 0.7 }),
    platform: new THREE.MeshStandardMaterial({ map: canvasTex(cvPlat, true, [3, 1]), roughness: 0.6 }),
    stone: new THREE.MeshStandardMaterial({ color: '#2b251e', roughness: 0.55 }),
    column: new THREE.MeshPhysicalMaterial({ map: canvasTex(cvCol, true, [1, 2]), roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.3, envMapIntensity: 0.6 }),
    beam: new THREE.MeshStandardMaterial({ map: canvasTex(cvBeam, true), roughness: 0.5 }),
    gold: new THREE.MeshStandardMaterial({ color: '#c9a35a', metalness: 1, roughness: 0.28, envMapIntensity: 1.2 }),
    bronze: new THREE.MeshStandardMaterial({ color: '#5d6e58', metalness: 0.85, roughness: 0.48, envMapIntensity: 0.9 }),
    darkWood: new THREE.MeshStandardMaterial({ color: '#241a12', roughness: 0.62 }),
    screen: new THREE.MeshPhysicalMaterial({ map: canvasTex(cvScreen, true), bumpMap: canvasTex(cvScreenB, false), bumpScale: 2.2, clearcoat: 0.6, clearcoatRoughness: 0.32, roughness: 0.4 }),
    drape: new THREE.MeshStandardMaterial({ map: canvasTex(cvDrape, true, [2, 1]), bumpMap: canvasTex(cvDrapeB, false, [2, 1]), bumpScale: 1.6, roughness: 0.7, side: THREE.DoubleSide }),
    banner: new THREE.MeshStandardMaterial({ map: bannerTexs[0], roughness: 0.8, side: THREE.DoubleSide }),
    carpet: new THREE.MeshStandardMaterial({ map: canvasTex(cvCarp, true), roughness: 0.92 }),
    coffer: new THREE.MeshStandardMaterial({ map: canvasTex(cvCoff, true), roughness: 0.55 }),
    medallion: new THREE.MeshStandardMaterial({ map: canvasTex(cvMed, true), roughness: 0.5 }),
    ceiling: new THREE.MeshStandardMaterial({ map: canvasTex(cvCeil, true, [4, 3]), roughness: 0.85 }),
    slit: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.0, 1.5, 0.85), toneMapped: false }),
    wool: new THREE.MeshPhysicalMaterial({
      map: canvasTex(cvWool, true, [2, 2]), bumpMap: canvasTex(cvWoolB, false, [3, 3]), bumpScale: 1.4,
      color: '#e6e0cf', roughness: 0.62, clearcoat: 0.12, clearcoatRoughness: 0.5, sheen: 0.5, sheenColor: new THREE.Color('#f4efe2'), sheenRoughness: 0.6, envMapIntensity: 0.5,
    }),
    plastic: new THREE.MeshPhysicalMaterial({
      map: canvasTex(cvPla, true, [2, 2]), roughnessMap: canvasTex(cvPlaR, false, [2, 2]),
      roughness: 0.55, clearcoat: 0.32, clearcoatRoughness: 0.42, envMapIntensity: 0.45,
    }),
    plasticYellow: new THREE.MeshPhysicalMaterial({ color: '#e0a93c', roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.3, envMapIntensity: 0.9 }),
    vinyl: new THREE.MeshPhysicalMaterial({ map: canvasTex(cvVin, true), roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.28, envMapIntensity: 0.8 }),
    sticker: new THREE.MeshStandardMaterial({ map: canvasTex(cvBadge, true), roughness: 0.55 }),
    grip: new THREE.MeshPhysicalMaterial({ color: '#16110e', roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.25 }),
    coinMetal: new THREE.MeshStandardMaterial({ color: '#9aa0a6', metalness: 0.9, roughness: 0.35, envMapIntensity: 1 }),
    bulb: new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
    skin: new THREE.MeshStandardMaterial({ map: skinMaps.color, bumpMap: skinMaps.bump, bumpScale: 12, roughnessMap: skinMaps.rough, roughness: 1, envMapIntensity: 0.5 }),
    robe: new THREE.MeshPhysicalMaterial({
      map: canvasTex(cvRobe, true, [2, 2]), roughness: 0.58,
      sheen: 0.9, sheenColor: new THREE.Color('#6a4a3a'), sheenRoughness: 0.5, envMapIntensity: 0.4,
    }),
    lacquer: new THREE.MeshPhysicalMaterial({ color: '#120d0c', roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.22, envMapIntensity: 0.8 }),
    jade: new THREE.MeshPhysicalMaterial({ color: '#4f9d72', roughness: 0.24, clearcoat: 0.8, clearcoatRoughness: 0.2, envMapIntensity: 1 }),
    hair: new THREE.MeshStandardMaterial({ color: '#181009', roughness: 0.42, envMapIntensity: 0.6 }),
    beard: new THREE.MeshStandardMaterial({ color: '#241c15', roughness: 0.75 }),
    eyeWhite: new THREE.MeshPhysicalMaterial({ color: '#efe9df', roughness: 0.22, clearcoat: 0.5, clearcoatRoughness: 0.2 }),
    pupil: new THREE.MeshStandardMaterial({ color: '#0d0906', roughness: 0.25 }),
    iris: new THREE.MeshStandardMaterial({ color: '#4a2d16', roughness: 0.3 }),
    blush: new THREE.MeshStandardMaterial({ color: '#e07a86', roughness: 0.5 }),
    smile: new THREE.MeshStandardMaterial({ color: '#201812', roughness: 0.4 }),
    flame: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.5, 0.5), toneMapped: false }),
    shaft: new THREE.MeshBasicMaterial({ map: canvasTex((() => { const [cv, c] = makeCanvas(64, 256); paintShaft(c, 64, 256); return cv; })(), true), transparent: true, opacity: 0.06, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
  };
}

/** 在两点之间连一根圆柱 */
function tubeBetween(a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material, seg = 10): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(r, r, len, seg);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(a).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

// ---------------------------------------------------------------------------
// 宫殿
// ---------------------------------------------------------------------------
interface PalaceParts {
  flames: { light: THREE.PointLight; mesh: THREE.Mesh }[];
  banners: THREE.Group[];
  keyLight: THREE.DirectionalLight;
  spot: THREE.SpotLight;
}

const COLUMN_POS: [number, number][] = [];
for (const x of [-6.4, 6.4]) for (const z of [-5, 0, 5]) COLUMN_POS.push([x, z]);

function buildPalace(scene: THREE.Scene, mats: Mats): PalaceParts {
  const palace = new THREE.Group();
  scene.add(palace);
  const shadowed = (m: THREE.Mesh) => { m.castShadow = true; m.receiveShadow = true; return m; };

  // 地面 / 台基
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(46, 46), mats.floor);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  palace.add(floor);

  const platform = new THREE.Mesh(new THREE.BoxGeometry(13.4, PLATFORM_H, 7.6), mats.platform);
  platform.position.y = PLATFORM_H / 2;
  platform.castShadow = true;
  platform.receiveShadow = true;
  palace.add(platform);

  // 台基金线
  for (const [w, d, x, z] of [[13.5, 0.06, 0, 3.82], [13.5, 0.06, 0, -3.82], [0.06, 7.7, 6.72, 0], [0.06, 7.7, -6.72, 0]] as const) {
    const trim = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, d), mats.gold);
    trim.position.set(x, PLATFORM_H - 0.04, z);
    palace.add(trim);
  }

  // 前踏跺三级
  for (let i = 0; i < 3; i++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(4.6 + i * 0.5, 0.3, 0.62), mats.stone);
    step.position.set(0, PLATFORM_H - 0.15 - i * 0.3, 3.8 + 0.31 + i * 0.62);
    step.castShadow = true;
    step.receiveShadow = true;
    palace.add(step);
  }

  // 御座圈台：原本皇位的位置
  const dais = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.85, 0.14, 40), mats.stone);
  dais.position.y = PLATFORM_H + 0.07;
  dais.receiveShadow = true;
  dais.castShadow = true;
  palace.add(dais);
  const daisRing = new THREE.Mesh(new THREE.TorusGeometry(1.8, 0.035, 10, 60), mats.gold);
  daisRing.rotation.x = Math.PI / 2;
  daisRing.position.y = PLATFORM_H + 0.14;
  palace.add(daisRing);

  // 栏杆望柱（前排 + 两侧）
  const postGeo = new THREE.CylinderGeometry(0.05, 0.06, 0.6, 10);
  const ballGeo = new THREE.SphereGeometry(0.075, 12, 10);
  const postCount = 20;
  const posts = new THREE.InstancedMesh(postGeo, mats.stone, postCount);
  const balls = new THREE.InstancedMesh(ballGeo, mats.stone, postCount);
  const m4 = new THREE.Matrix4();
  let pi = 0;
  for (let i = 0; i < 10; i++) {
    const x = -6.3 + i * 1.4;
    m4.makeTranslation(x, PLATFORM_H + 0.3, 3.72); posts.setMatrixAt(pi, m4);
    m4.makeTranslation(x, PLATFORM_H + 0.62, 3.72); balls.setMatrixAt(pi++, m4);
  }
  for (const sx of [-6.3, 6.3]) for (const z of [1.6, -0.5, -2.6]) {
    m4.makeTranslation(sx, PLATFORM_H + 0.3, z); posts.setMatrixAt(pi, m4);
    m4.makeTranslation(sx, PLATFORM_H + 0.62, z); balls.setMatrixAt(pi++, m4);
  }
  posts.castShadow = true;
  palace.add(posts, balls);
  const rail = new THREE.Mesh(new THREE.BoxGeometry(12.9, 0.06, 0.06), mats.stone);
  rail.position.set(0, PLATFORM_H + 0.52, 3.72);
  rail.castShadow = true;
  palace.add(rail);
  const rail2 = rail.clone();
  rail2.position.y = PLATFORM_H + 0.22;
  palace.add(rail2);

  // 巨柱 + 柱础 + 柱头
  for (const [x, z] of COLUMN_POS) {
    const col = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.45, 5.6, 22), mats.column));
    col.position.set(x, PLATFORM_H + 2.8, z);
    palace.add(col);
    const base = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.7, 0.36, 22), mats.stone));
    base.position.set(x, PLATFORM_H + 0.18, z);
    palace.add(base);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.03, 8, 26), mats.gold);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(x, PLATFORM_H + 0.37, z);
    palace.add(ring);
    const cap = shadowed(new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.22, 1.1), mats.darkWood));
    cap.position.set(x, PLATFORM_H + 5.72, z);
    palace.add(cap);
  }

  // 额枋（环形 + 内跨）
  const beamYZ = new THREE.BoxGeometry(0.55, 0.6, 11.2);
  const beamX = new THREE.BoxGeometry(13.9, 0.55, 0.6);
  for (const x of [-6.4, 6.4]) {
    const b = shadowed(new THREE.Mesh(beamYZ, mats.beam));
    b.position.set(x, PLATFORM_H + 6.08, 0);
    palace.add(b);
  }
  for (const z of [-5, 5]) {
    const b = shadowed(new THREE.Mesh(beamX, mats.beam));
    b.position.set(0, PLATFORM_H + 6.08, z);
    palace.add(b);
  }
  for (const x of [-2.9, 2.9]) {
    const b = shadowed(new THREE.Mesh(beamYZ, mats.beam));
    b.scale.set(0.8, 0.9, 1);
    b.position.set(x, PLATFORM_H + 6.32, 0);
    palace.add(b);
  }

  // 斗拱：柱头之上，一朵五件，合并成一朵再复制
  const dgGeos: THREE.BufferGeometry[] = [];
  const dgBox = (w: number, hh: number, d: number, x: number, y: number, z: number) => {
    const g = new THREE.BoxGeometry(w, hh, d);
    g.translate(x, y, z);
    dgGeos.push(g);
  };
  dgBox(0.5, 0.12, 0.5, 0, 0.06, 0);           // 斗
  dgBox(0.14, 0.09, 1.3, 0, 0.17, 0);          // 正心拱
  dgBox(1.3, 0.09, 0.14, 0, 0.17, 0);
  dgBox(0.36, 0.1, 0.36, 0, 0.27, 0);          // 上层斗
  dgBox(0.12, 0.08, 0.9, 0, 0.36, 0);
  dgBox(0.9, 0.08, 0.12, 0, 0.36, 0);
  const dougong = mergeGeometries(dgGeos, false)!;
  for (const [x, z] of COLUMN_POS) {
    const d = new THREE.Mesh(dougong, mats.darkWood);
    d.position.set(x, PLATFORM_H + 5.83, z);
    d.castShadow = true;
    palace.add(d);
  }

  // 顶棚
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(15.6, 12.4), mats.ceiling);
  ceil.rotation.x = Math.PI / 2;
  ceil.position.y = PLATFORM_H + 5.9;
  palace.add(ceil);

  // 藻井：三层方井 + 井心
  const ringSpec: [number, number, number][] = [[4.7, 0.55, PLATFORM_H + 5.62], [3.5, 0.5, PLATFORM_H + 5.32], [2.3, 0.45, PLATFORM_H + 5.06]];
  for (const [side, h, y] of ringSpec) {
    const t = 0.14;
    for (const [w, d, x, z] of [[side, t, 0, side / 2 - t / 2], [side, t, 0, -side / 2 + t / 2], [t, side - 2 * t, side / 2 - t / 2, 0], [t, side - 2 * t, -side / 2 + t / 2, 0]] as const) {
      const seg = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats.coffer);
      seg.position.set(x, y, z);
      palace.add(seg);
    }
  }
  const cap = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.08, 2.3), mats.coffer);
  cap.position.y = PLATFORM_H + 4.84;
  palace.add(cap);
  const medallion = new THREE.Mesh(new THREE.CircleGeometry(0.95, 40), mats.medallion);
  medallion.rotation.x = Math.PI / 2;
  medallion.position.y = PLATFORM_H + 4.79;
  palace.add(medallion);

  // 后墙 + 北屏风 + 玉璧
  const backWall = new THREE.Mesh(new THREE.PlaneGeometry(16, 7), mats.darkWood);
  backWall.position.set(0, 3.5, -7.7);
  backWall.receiveShadow = true;
  palace.add(backWall);
  const screen = new THREE.Group();
  const panel = shadowed(new THREE.Mesh(new THREE.BoxGeometry(2.7, 3.3, 0.12), mats.screen));
  screen.add(panel);
  for (const s of [-1, 1]) {
    const wing = shadowed(new THREE.Mesh(new THREE.BoxGeometry(1.7, 3.1, 0.1), mats.screen));
    wing.position.set(s * 1.9, -0.06, s * 0.75);
    wing.rotation.y = s * -0.55;
    screen.add(wing);
  }
  for (const s of [-1, 1]) {
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.3, 0.5), mats.gold);
    foot.position.set(s * 2.6, -1.72, s * 0.6);
    screen.add(foot);
  }
  screen.position.set(0, PLATFORM_H + 1.72, -2.75);
  palace.add(screen);

  const bi = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.055, 14, 50), new THREE.MeshPhysicalMaterial({ color: '#2e5a48', roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.25, envMapIntensity: 0.35 }));
  bi.position.set(0, 5.0, -7.55);
  palace.add(bi);
  const biGlow = new THREE.Mesh(new THREE.CircleGeometry(0.38, 30), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 0.5, 0.4), toneMapped: false, transparent: true, opacity: 0.03, blending: THREE.AdditiveBlending, depthWrite: false }));
  biGlow.position.set(0, 5.0, -7.58);
  palace.add(biGlow);

  // 编钟两架
  const buildBells = (sx: number) => {
    const rack = new THREE.Group();
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.7, 0.12), mats.darkWood);
      post.position.set(s * 1.15, 0.85, 0);
      post.castShadow = true;
      rack.add(post);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.34), mats.gold);
      foot.position.set(s * 1.15, 0.05, 0);
      rack.add(foot);
    }
    const beamB = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.14, 0.14), mats.darkWood);
    beamB.position.y = 1.68;
    beamB.castShadow = true;
    rack.add(beamB);
    for (let i = 0; i < 5; i++) {
      const s = 0.17 - i * 0.018;
      const bell = new THREE.Mesh(new THREE.CylinderGeometry(s * 0.55, s, s * 1.5, 18, 1, false), mats.bronze);
      bell.position.set(-1.0 + i * 0.5, 1.45 - s * 0.75, 0);
      bell.castShadow = true;
      rack.add(bell);
      const shank = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, s * 0.5, 8), mats.bronze);
      shank.position.set(bell.position.x, 1.62, 0);
      rack.add(shank);
      const rope = tubeBetween(new THREE.Vector3(bell.position.x, 1.68, 0), new THREE.Vector3(bell.position.x, 1.45 + s * 0.75, 0), 0.008, mats.darkWood);
      rack.add(rope);
    }
    rack.position.set(sx, PLATFORM_H, -4.2);
    palace.add(rack);
  };
  buildBells(-5.2);
  buildBells(5.2);

  // 青铜连枝灯（火焰 + 灯光由调用方接管）
  const flames: PalaceParts['flames'] = [];
  const buildLamp = (sx: number) => {
    const lamp = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 1.0, 12), mats.bronze);
    trunk.position.y = 0.5;
    trunk.castShadow = true;
    lamp.add(trunk);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      const leg = tubeBetween(new THREE.Vector3(Math.cos(a) * 0.3, 0, Math.sin(a) * 0.3), new THREE.Vector3(Math.cos(a) * 0.08, 0.35, Math.sin(a) * 0.08), 0.03, mats.bronze);
      lamp.add(leg);
    }
    const flameMeshes: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const tip = new THREE.Vector3(Math.cos(a) * 0.55, 1.45 + (i === 1 ? 0.45 : 0), Math.sin(a) * 0.55);
      const branch = tubeBetween(new THREE.Vector3(0, 0.9, 0), tip, 0.024, mats.bronze);
      lamp.add(branch);
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.03, 0.07, 12), mats.bronze);
      cup.position.copy(tip);
      lamp.add(cup);
      const fl = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.1, 8), mats.flame);
      fl.position.set(tip.x, tip.y + 0.08, tip.z);
      lamp.add(fl);
      flameMeshes.push(fl);
    }
    lamp.position.set(sx, 0, 2.4);
    palace.add(lamp);
    const light = new THREE.PointLight('#ff9440', 16, 8, 2);
    light.position.set(sx, 1.9, 2.4);
    palace.add(light);
    flames.push({ light, mesh: flameMeshes[1] });
  };
  buildLamp(-5.6);
  buildLamp(5.6);

  // 旌旗
  const banners: THREE.Group[] = [];
  BANNERS.forEach((text, i) => {
    const g = new THREE.Group();
    const [cv, c] = makeCanvas(256, 768);
    paintBanner(c, 256, 768, text);
    const tex = new THREE.MeshStandardMaterial({ map: canvasTex(cv, true), roughness: 0.8, side: THREE.DoubleSide });
    const cloth = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 2.7, 3.0, 24, 1, true, -0.2, 0.4), tex);
    cloth.position.y = -1.5;
    g.add(cloth);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.5, 8), mats.gold);
    rod.rotation.z = Math.PI / 2;
    g.add(rod);
    g.position.set(i === 0 ? -3.4 : 3.4, PLATFORM_H + 5.4, -3.7);
    palace.add(g);
    banners.push(g);
  });

  // 地衣纹地毯
  const carpet = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 6.4), mats.carpet);
  carpet.rotation.x = -Math.PI / 2;
  carpet.position.set(0, PLATFORM_H + 0.155, 1.2);
  carpet.receiveShadow = true;
  palace.add(carpet);
  const runner = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 4.6), mats.carpet);
  runner.rotation.x = -Math.PI / 2;
  runner.position.set(0, 0.012, 6.4);
  runner.receiveShadow = true;
  palace.add(runner);

  // 侧壁直棂窗（发光）+ 帷幔
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const slit = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 1.7), mats.slit);
      slit.rotation.y = -sx * Math.PI / 2;
      slit.position.set(sx * 7.68, 4.2, -4.4 + i * 0.62);
      palace.add(slit);
    }
    const drape = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 3.4), mats.drape);
    drape.rotation.y = -sx * Math.PI / 2;
    drape.position.set(sx * 7.55, 3.6, -3.1);
    palace.add(drape);
    const drape2 = drape.clone();
    drape2.position.z = 4.6;
    palace.add(drape2);
  }

  // 灯光
  const keyLight = new THREE.DirectionalLight('#ffd6a4', 2.3);
  keyLight.position.set(7, 10, 8);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.left = -9;
  keyLight.shadow.camera.right = 9;
  keyLight.shadow.camera.top = 9;
  keyLight.shadow.camera.bottom = -9;
  keyLight.shadow.camera.near = 2;
  keyLight.shadow.camera.far = 30;
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.03;
  palace.add(keyLight);

  const spot = new THREE.SpotLight('#ffe8c6', 68, 22, 0.42, 0.7, 1.8);
  spot.position.set(0, PLATFORM_H + 4.35, 0.3);
  spot.castShadow = true;
  spot.shadow.mapSize.set(1024, 1024);
  spot.shadow.bias = -0.0005;
  spot.shadow.normalBias = 0.02;
  const spotTarget = new THREE.Object3D();
  spotTarget.position.set(0, PLATFORM_H + 0.7, 0);
  palace.add(spotTarget);
  spot.target = spotTarget;
  palace.add(spot);

  return { flames, banners, keyLight, spot };
}

// ---------------------------------------------------------------------------
// 摇摇车
// ---------------------------------------------------------------------------
interface RideParts {
  rocker: THREE.Group;
  bulbs: THREE.InstancedMesh;
  bulbCount: number;
  ledLights: THREE.PointLight[];
  goatHead: THREE.Group;
}

function buildRide(mats: Mats): RideParts {
  const rocker = new THREE.Group();
  rocker.position.y = PIVOT_Y;

  // 摇弧 ×2
  for (const sx of [-1, 1]) {
    const railGeo = new THREE.TorusGeometry(RIDE.rockerR, RIDE.rockerTube, 14, 64, RIDE.arc);
    railGeo.rotateZ(-Math.PI / 2 - RIDE.arc / 2);
    railGeo.rotateY(Math.PI / 2);
    const rail = new THREE.Mesh(railGeo, mats.plastic);
    rail.position.x = sx * RIDE.railGap;
    rail.castShadow = true;
    rocker.add(rail);
    // 立柱连接羊身
    for (const zOff of [-0.24, 0.24]) {
      const strut = tubeBetween(new THREE.Vector3(sx * RIDE.railGap, RIDE.rockerR * Math.sin(-Math.PI / 2 + zOff * 1.4) - 0.02, -RIDE.rockerR * Math.cos(-Math.PI / 2 + zOff * 1.4)), new THREE.Vector3(sx * 0.2, 0.0, zOff), 0.03, mats.plastic);
      strut.castShadow = true;
      rocker.add(strut);
    }
    // 前端踏板
    const pedalC = -Math.PI / 2 - 0.85;
    const pedal = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.03, 0.13), mats.vinyl);
    pedal.position.set(sx * (RIDE.railGap + 0.04), RIDE.rockerR * Math.sin(pedalC), -RIDE.rockerR * Math.cos(pedalC));
    rocker.add(pedal);
  }

  // 羊身
  const goat = new THREE.Group();
  rocker.add(goat);
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 36), mats.wool);
  body.scale.set(...RIDE.bodyR);
  body.position.set(0, RIDE.bodyY - RIDE.pivotY, -0.02);
  body.castShadow = true;
  body.receiveShadow = true;
  goat.add(body);

  const chest = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), mats.plastic);
  chest.scale.set(0.27, 0.25, 0.3);
  chest.position.set(0, 0.22, 0.42);
  goat.add(chest);

  // 两侧徽记贴纸
  for (const s of [-1, 1]) {
    const badge = new THREE.Mesh(new THREE.CircleGeometry(0.17, 36), mats.sticker);
    badge.rotation.y = s * Math.PI / 2;
    badge.rotation.z = s * -0.06;
    badge.position.set(s * (RIDE.bodyR[0] * 1.005), 0.26, 0.06);
    goat.add(badge);
  }

  // 羊头
  const goatHead = new THREE.Group();
  goatHead.position.set(0, RIDE.headY - RIDE.pivotY, 0.3);
  goat.add(goatHead);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(RIDE.headR, 40, 30), mats.wool);
  skull.scale.set(1, 1.06, 0.95);
  skull.castShadow = true;
  goatHead.add(skull);
  // 脸盘
  const faceGeo = new THREE.SphereGeometry(1, 36, 28);
  const [cvFace, cFace] = makeCanvas(256, 256);
  // 脸盘贴图：腮红 + 鼻点画在奶油底上（眼睛与嘴是立体件）
  cFace.fillStyle = '#f3e3b2';
  cFace.fillRect(0, 0, 256, 256);
  cFace.fillStyle = 'rgba(235,120,130,0.5)';
  for (const k of [-1, 1]) {
    cFace.beginPath();
    cFace.ellipse(64 + k * 15, 148, 11, 8, 0, 0, Math.PI * 2);
    cFace.fill();
  }
  const faceMat = mats.plastic.clone();
  faceMat.map = canvasTex(cvFace, true);
  faceMat.needsUpdate = true;
  const facePlate = new THREE.Mesh(faceGeo, faceMat);
  facePlate.scale.set(0.25, 0.27, 0.23);
  facePlate.position.set(0, -0.02, 0.14);
  goatHead.add(facePlate);
  // 立体眼睛
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 16), mats.smile);
    eye.scale.set(0.052, 0.078, 0.03);
    eye.position.set(s * 0.1, 0.01, 0.33);
    goatHead.add(eye);
    const hl = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 8), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }));
    hl.position.set(s * 0.1 + 0.016, 0.035, 0.355);
    goatHead.add(hl);
  }
  // 立体笑容
  const smileGeo = new THREE.TorusGeometry(0.09, 0.014, 10, 30, 1.7);
  smileGeo.rotateZ(Math.PI + 0.85);
  const smile = new THREE.Mesh(smileGeo, mats.smile);
  smile.position.set(0, -0.1, 0.35);
  goatHead.add(smile);
  // 角 + 耳
  for (const s of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.13, 0.24, 0.06),
      new THREE.Vector3(s * 0.25, 0.37, 0.1),
      new THREE.Vector3(s * 0.3, 0.48, 0.2),
      new THREE.Vector3(s * 0.25, 0.54, 0.3),
    ]);
    const horn = new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.034, 10), mats.plasticYellow);
    horn.castShadow = true;
    goatHead.add(horn);
    const base = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 10), mats.plasticYellow);
    base.position.set(s * 0.13, 0.24, 0.06);
    goatHead.add(base);
    const ear = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 12), mats.plastic);
    ear.scale.set(0.05, 0.075, 0.028);
    ear.position.set(s * 0.26, 0.05, 0.08);
    ear.rotation.z = s * -0.5;
    goatHead.add(ear);
  }

  // 鞍座
  const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.1, 24), mats.vinyl);
  seat.position.set(0, RIDE.seatY - RIDE.pivotY, -0.12);
  seat.castShadow = true;
  goat.add(seat);
  const backrest = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.24, 8, 14), mats.vinyl);
  backrest.rotation.z = Math.PI / 2;
  backrest.scale.set(1, 0.62, 0.55);
  backrest.position.set(0, 0.9, -0.32);
  backrest.rotation.x = -0.18;
  backrest.castShadow = true;
  goat.add(backrest);

  // 仪表台（车身前胸位置，别挡住羊脸）
  const dash = new THREE.Group();
  dash.position.set(0, 0.42, 0.62);
  dash.rotation.x = -0.42;
  goat.add(dash);
  const panel = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.21, 0.05), mats.plastic);
  panel.castShadow = true;
  dash.add(panel);
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.018, 10, 26), mats.plasticYellow);
  wheel.position.set(0.02, 0.01, 0.055);
  dash.add(wheel);
  for (let i = 0; i < 3; i++) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.09, 0.015), mats.plasticYellow);
    spoke.position.copy(wheel.position);
    spoke.rotation.z = (i / 3) * Math.PI * 2;
    dash.add(spoke);
  }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.03, 12), mats.plasticYellow);
  hub.rotation.x = Math.PI / 2;
  hub.position.copy(wheel.position);
  hub.position.z += 0.01;
  dash.add(hub);
  const btnColors = ['#e23b30', '#ffc93c', '#43d97b', '#3f7dff'];
  btnColors.forEach((c, i) => {
    const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.03, 0.024, 14), new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.35, clearcoat: 0.6 }));
    const bx = i < 2 ? -0.16 : 0.17;
    const by = i % 2 === 0 ? 0.065 : -0.03;
    btn.position.set(bx, by, 0.02);
    dash.add(btn);
  });
  const coinPlate = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.13, 0.024), mats.coinMetal);
  coinPlate.position.set(-0.16, -0.065, 0.028);
  dash.add(coinPlate);
  const slot = new THREE.Mesh(new THREE.BoxGeometry(0.013, 0.05, 0.03), mats.grip);
  slot.position.set(-0.16, -0.05, 0.03);
  dash.add(slot);
  // 扶手：弯管从仪表台两肩升起，握把落点正好是皇帝双手的位置
  for (const s of [-1, 1]) {
    const post = tubeBetween(new THREE.Vector3(s * 0.24, 0.52, 0.52), new THREE.Vector3(s * 0.185, 1.06, 0.4), 0.02, mats.coinMetal, 14);
    post.castShadow = true;
    goat.add(post);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.032, 0.12, 12), mats.grip);
    grip.position.set(s * 0.185, 1.1, 0.375);
    grip.rotation.x = -0.45;
    grip.castShadow = true;
    goat.add(grip);
  }
  // 脚蹬（车身前面）
  for (const s of [-1, 1]) {
    const peg = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.09, 10), mats.grip);
    peg.rotation.z = Math.PI / 2;
    peg.position.set(s * 0.3, 0.42, 0.5);
    goat.add(peg);
  }

  // 彩灯：摇弧前段 6 + 台沿 8 + 角尖 2 + 靠背 2
  const bulbPos: THREE.Vector3[] = [];
  for (const sx of [-1, 1]) {
    for (const c of [-Math.PI / 2 - 0.5, -Math.PI / 2 - 0.85, -Math.PI / 2 - 1.2]) {
      bulbPos.push(new THREE.Vector3(sx * (RIDE.railGap + 0.06), RIDE.rockerR * Math.sin(c), -RIDE.rockerR * Math.cos(c) + 0.02));
    }
  }
  for (let i = 0; i < 8; i++) {
    bulbPos.push(new THREE.Vector3(-0.21 + i * 0.06, 0.115, 0.03));
  }
  bulbPos.push(new THREE.Vector3(-0.25, 1.39, 0.61));
  bulbPos.push(new THREE.Vector3(0.25, 1.39, 0.61));
  for (const s of [-1, 1]) bulbPos.push(new THREE.Vector3(s * 0.18, 0.94, -0.34));
  const bulbGeo = new THREE.SphereGeometry(0.034, 12, 10);
  const bulbs = new THREE.InstancedMesh(bulbGeo, mats.bulb, bulbPos.length);
  const m4 = new THREE.Matrix4();
  bulbPos.forEach((p, i) => {
    m4.makeTranslation(p.x, p.y, p.z);
    bulbs.setMatrixAt(i, m4);
    bulbs.setColorAt(i, new THREE.Color('#221c18'));
  });
  bulbs.instanceMatrix.needsUpdate = true;
  goat.add(bulbs);

  const ledLights: THREE.PointLight[] = [];
  for (const s of [-1, 1]) {
    const l = new THREE.PointLight('#ffffff', 0, 4.5, 2);
    l.position.set(s * 0.5, 0.9, 0.5);
    goat.add(l);
    ledLights.push(l);
  }

  return { rocker, bulbs, bulbCount: bulbPos.length, ledLights, goatHead };
}

// ---------------------------------------------------------------------------
// 皇帝
// ---------------------------------------------------------------------------
interface EmperorParts {
  root: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  shoulders: THREE.Group[];
  elbows: THREE.Group[];
  sleeves: THREE.Group[];
  thighs: THREE.Group[];
  shins: THREE.Group[];
  upperLids: THREE.Mesh[];
  brows: THREE.Mesh[];
  strings: THREE.Group[];
  pendants: THREE.Group[];
  chuer: THREE.Group[];
  skullMesh: THREE.Mesh;
}

function buildEmperor(mats: Mats): EmperorParts {
  const root = new THREE.Group();

  // 盆骨 / 裙裾
  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 20), mats.robe);
  pelvis.scale.set(0.16, 0.11, 0.14);
  pelvis.position.set(0, 0.05, 0.01);
  pelvis.castShadow = true;
  root.add(pelvis);
  const drape = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24, 0, Math.PI * 2, 0, Math.PI / 2), mats.robe);
  drape.scale.set(0.22, 0.17, 0.3);
  drape.position.set(0, 0.02, 0.1);
  drape.castShadow = true;
  root.add(drape);
  for (const s of [-1, 1]) {
    const flap = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), mats.robe);
    flap.scale.set(0.06, 0.14, 0.19);
    flap.position.set(s * 0.18, 0.0, 0.03);
    root.add(flap);
  }

  // 躯干
  const torso = new THREE.Group();
  torso.position.y = 0.1;
  root.add(torso);
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(0.125, 0.004),
    new THREE.Vector2(0.148, 0.09),
    new THREE.Vector2(0.166, 0.22),
    new THREE.Vector2(0.172, 0.32),
    new THREE.Vector2(0.152, 0.4),
    new THREE.Vector2(0.112, 0.45),
    new THREE.Vector2(0.058, 0.475),
  ];
  const chest = new THREE.Mesh(new THREE.LatheGeometry(profile, 30), mats.robe);
  chest.castShadow = true;
  chest.receiveShadow = true;
  torso.add(chest);
  // 交领
  for (const s of [-1, 1]) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.038, 0.024), mats.robe);
    band.position.set(s * 0.055, 0.395, 0.13);
    band.rotation.z = s * 0.95;
    band.rotation.x = 0.18;
    torso.add(band);
  }
  // 颈
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.05, 0.08, 14), mats.skin);
  neck.position.set(0, 0.47, 0.012);
  torso.add(neck);
  // 腰带 + 革带金扣
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.158, 0.02, 10, 30), mats.lacquer);
  belt.rotation.x = Math.PI / 2;
  belt.scale.set(1, 1, 1.18);
  belt.position.y = 0.045;
  torso.add(belt);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.03, 0.02), mats.gold);
  buckle.position.set(0, 0.045, 0.185);
  torso.add(buckle);
  // 玉组佩 ×2（弹簧组）
  const pendants: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const g = new THREE.Group();
    g.position.set(s * 0.1, 0.035, 0.15);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 0.05, 6), mats.lacquer);
    cord.position.y = -0.025;
    g.add(cord);
    const disc1 = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.006, 18), mats.jade);
    disc1.rotation.x = Math.PI / 2;
    disc1.position.y = -0.058;
    g.add(disc1);
    const bead = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 8), mats.gold);
    bead.position.y = -0.078;
    g.add(bead);
    const disc2 = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.005, 14), mats.jade);
    disc2.rotation.x = Math.PI / 2;
    disc2.position.y = -0.098;
    g.add(disc2);
    torso.add(g);
    pendants.push(g);
  }
  // 佩剑
  const sword = new THREE.Group();
  sword.position.set(-0.21, 0.05, -0.03);
  sword.rotation.z = 0.12;
  sword.rotation.x = -0.4;
  const scabbard = tubeBetween(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -0.4, -0.16), 0.03, mats.lacquer, 12);
  sword.add(scabbard);
  for (const t of [0.25, 0.55]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.006, 8, 16), mats.gold);
    ring.position.set(0, -0.4 * t, -0.16 * t);
    ring.rotation.x = Math.PI / 2 - 0.4;
    sword.add(ring);
  }
  const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.024, 12, 10), mats.gold);
  pommel.position.set(0, 0.045, 0.02);
  sword.add(pommel);
  torso.add(sword);

  // 手臂（肩 → 肘 → 手 + 大袖）
  const shoulders: THREE.Group[] = [];
  const elbows: THREE.Group[] = [];
  const sleeves: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(s * 0.185, 0.385, 0.02);
    torso.add(shoulder);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.15, 6, 12), mats.robe);
    upper.position.y = -0.1;
    upper.castShadow = true;
    shoulder.add(upper);
    // 大袖囊（随臂）+ 披袖（弹簧摆）
    const sleeveBag = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 14), mats.robe);
    sleeveBag.scale.set(0.1, 0.17, 0.115);
    sleeveBag.position.set(0, -0.09, 0.015);
    shoulder.add(sleeveBag);
    const sleeve = new THREE.Group();
    const cuffDrape = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), mats.robe);
    cuffDrape.scale.set(0.125, 0.18, 0.085);
    cuffDrape.position.set(0, -0.16, 0.01);
    sleeve.add(cuffDrape);
    shoulder.add(sleeve);
    sleeves.push(sleeve);
    const elbow = new THREE.Group();
    elbow.position.y = -0.21;
    shoulder.add(elbow);
    const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.13, 6, 12), mats.robe);
    fore.position.y = -0.085;
    elbow.add(fore);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.095, 0.09, 16, 1, true), mats.robe);
    cuff.position.y = -0.155;
    cuff.castShadow = true;
    elbow.add(cuff);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), mats.skin);
    hand.scale.set(0.048, 0.058, 0.055);
    hand.position.y = -0.2;
    hand.castShadow = true;
    elbow.add(hand);
    const thumb = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 8), mats.skin);
    thumb.position.set(-s * 0.035, -0.185, 0.03);
    elbow.add(thumb);
    shoulders.push(shoulder);
    elbows.push(elbow);
  }

  // 头
  const head = new THREE.Group();
  head.position.set(0, 0.5, 0.03);
  torso.add(head);
  const skullMesh = new THREE.Mesh(buildSkull(0.115), mats.skin);
  skullMesh.position.set(0, 0.115, 0.01);
  skullMesh.castShadow = true;
  head.add(skullMesh);
  // 颅后头发（避开面部楔形）
  const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.122, 32, 24, 2.4, 4.58, 0, 1.7), mats.hair);
  hairBack.position.copy(skullMesh.position);
  head.add(hairBack);
  const topknot = new THREE.Mesh(new THREE.SphereGeometry(0.045, 14, 12), mats.hair);
  topknot.position.set(0, 0.225, -0.05);
  head.add(topknot);
  // 耳
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 12), mats.skin);
    ear.scale.set(0.011, 0.022, 0.013);
    ear.position.set(s * 0.108, 0.115, -0.004);
    ear.rotation.y = s * 0.18;
    head.add(ear);
    const inner = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), mats.beard);
    inner.scale.set(0.005, 0.011, 0.006);
    inner.position.set(s * 0.11, 0.117, 0.0);
    head.add(inner);
  }
  // 眼（球 + 虹膜 + 瞳 + 高光）与上睑
  const upperLids: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const eyeC = new THREE.Vector3(s * 0.037, 0.131, 0.104);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.0245, 20, 16), mats.eyeWhite);
    ball.position.copy(eyeC);
    head.add(ball);
    const iris = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), mats.iris);
    iris.scale.set(0.011, 0.011, 0.004);
    iris.position.copy(eyeC).add(new THREE.Vector3(0, 0, 0.019));
    head.add(iris);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 10), mats.pupil);
    pupil.scale.set(0.005, 0.005, 0.003);
    pupil.position.copy(eyeC).add(new THREE.Vector3(0, 0, 0.0225));
    head.add(pupil);
    const hl = new THREE.Mesh(new THREE.SphereGeometry(0.0026, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 1.35, 1.2), toneMapped: false }));
    hl.position.copy(eyeC).add(new THREE.Vector3(s * 0.006, 0.006, 0.026));
    head.add(hl);
    const lidGeo = new THREE.SphereGeometry(0.0265, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    lidGeo.rotateX(Math.PI / 2);
    const lid = new THREE.Mesh(lidGeo, mats.skin);
    lid.position.copy(eyeC);
    lid.position.y += 0.004;
    lid.rotation.x = -0.7;
    head.add(lid);
    upperLids.push(lid);
  }
  // 眉
  const brows: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(s * 0.014, 0.163, 0.112),
      new THREE.Vector3(s * 0.044, 0.175, 0.107),
      new THREE.Vector3(s * 0.068, 0.164, 0.093),
    );
    const brow = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.0058, 8), mats.beard);
    brow.scale.set(1, 0.55, 1);
    brow.userData.baseY = brow.position.y;
    head.add(brow);
    brows.push(brow);
  }
  // 髭与颏须
  for (const s of [-1, 1]) {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(s * 0.006, 0.087, 0.118),
      new THREE.Vector3(s * 0.03, 0.077, 0.112),
      new THREE.Vector3(s * 0.052, 0.055, 0.098),
    );
    const mo = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.0042, 8), mats.beard);
    mo.scale.set(1, 0.5, 1);
    head.add(mo);
  }
  const beard = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 12), mats.beard);
  beard.scale.set(0.03, 0.052, 0.024);
  beard.position.set(0, 0.03, 0.086);
  head.add(beard);
  const beardTip = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.04, 10), mats.beard);
  beardTip.rotation.x = Math.PI - 0.3;
  beardTip.position.set(0, -0.008, 0.083);
  head.add(beardTip);

  // 冕冠：冠圈（上收的筒）+ 玄板 + 玉簪 + 十二旒 ×前后 + 充耳
  const crown = new THREE.Group();
  crown.position.set(0, 0.2, 0.004);
  head.add(crown);
  const capBand = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.105, 0.1, 26, 1, true), mats.lacquer);
  capBand.position.y = 0.02;
  crown.add(capBand);
  const capRim = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.008, 8, 26), mats.lacquer);
  capRim.rotation.x = Math.PI / 2;
  capRim.position.y = -0.03;
  crown.add(capRim);
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.04, 0.3), mats.lacquer);
  board.position.y = 0.085;
  board.rotation.x = 0.07;
  board.castShadow = true;
  crown.add(board);
  const boardLiner = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.012, 0.29), new THREE.MeshStandardMaterial({ color: '#7d2a22', roughness: 0.5 }));
  boardLiner.position.set(0, 0.098, 0);
  boardLiner.rotation.x = 0.07;
  crown.add(boardLiner);
  const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.3, 10), mats.gold);
  pin.rotation.z = Math.PI / 2;
  pin.position.set(0, 0.03, 0.012);
  crown.add(pin);
  for (const s of [-1, 1]) {
    const pinEnd = new THREE.Mesh(new THREE.SphereGeometry(0.011, 10, 8), mats.gold);
    pinEnd.position.set(s * 0.15, 0.03, 0.012);
    crown.add(pinEnd);
  }
  // 十二旒
  const beadPalette = ['#4f9d72', '#a03430', '#d0913c', '#ded6c2', '#4a6d9c'];
  const strings: THREE.Group[] = [];
  const beadGeo = new THREE.SphereGeometry(0.008, 10, 8);
  const cordGeo = new THREE.CylinderGeometry(0.0021, 0.0021, 0.085, 6);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 12; i++) {
      const g = new THREE.Group();
      g.position.set(-0.148 + i * (0.296 / 11), 0.058, side * 0.152);
      const cord = new THREE.Mesh(cordGeo, mats.lacquer);
      cord.position.y = -0.0425;
      g.add(cord);
      for (let k = 0; k < 5; k++) {
        const bead = new THREE.Mesh(beadGeo, new THREE.MeshStandardMaterial({ color: beadPalette[(i + k) % beadPalette.length], roughness: 0.28, envMapIntensity: 1.5 }));
        bead.position.y = -0.02 - k * 0.014;
        bead.scale.y = 0.85;
        g.add(bead);
      }
      crown.add(g);
      strings.push(g);
    }
  }
  // 充耳（黄玉珠，垂于耳旁）
  const chuer: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const g = new THREE.Group();
    g.position.set(s * 0.122, -0.02, 0.03);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 0.05, 6), mats.lacquer);
    cord.position.y = -0.025;
    g.add(cord);
    const jadeBead = new THREE.Mesh(new THREE.SphereGeometry(0.01, 12, 10), mats.jade);
    jadeBead.position.y = -0.058;
    g.add(jadeBead);
    crown.add(g);
    chuer.push(g);
  }

  // 腿（股 → 小腿 → 翘头履）
  const thighs: THREE.Group[] = [];
  const shins: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const thigh = new THREE.Group();
    thigh.position.set(s * 0.095, 0.04, 0.05);
    root.add(thigh);
    const thighMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.066, 0.15, 6, 12), mats.robe);
    thighMesh.position.y = -0.1;
    thighMesh.castShadow = true;
    thigh.add(thighMesh);
    const shin = new THREE.Group();
    shin.position.y = -0.21;
    thigh.add(shin);
    const shinMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.13, 6, 12), mats.robe);
    shinMesh.position.y = -0.09;
    shin.add(shinMesh);
    const boot = new THREE.Group();
    boot.position.y = -0.185;
    shin.add(boot);
    const foot = new THREE.Mesh(new THREE.CapsuleGeometry(0.034, 0.07, 6, 10), mats.lacquer);
    foot.rotation.x = Math.PI / 2;
    foot.scale.set(1.2, 1, 0.8);
    foot.position.set(0, -0.015, 0.05);
    foot.castShadow = true;
    boot.add(foot);
    const toe = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 10), mats.lacquer);
    toe.scale.set(0.034, 0.028, 0.032);
    toe.position.set(0, 0.008, 0.105);
    boot.add(toe);
    const cuffB = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.035, 14), mats.gold);
    cuffB.position.set(0, 0.02, 0);
    boot.add(cuffB);
    thighs.push(thigh);
    shins.push(shin);
  }

  return { root, torso, head, shoulders, elbows, sleeves, thighs, shins, upperLids, brows, strings, pendants, chuer, skullMesh };
}

// ---------------------------------------------------------------------------
// 程序环境（IBL）与尘埃
// ---------------------------------------------------------------------------
function buildEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const envScene = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.BoxGeometry(30, 16, 30), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.03, 0.025, 0.022), side: THREE.BackSide }));
  envScene.add(room);
  const panel = (w: number, h: number, x: number, y: number, z: number, ry: number, color: [number, number, number]) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color[0], color[1], color[2]), side: THREE.DoubleSide }));
    p.position.set(x, y, z);
    p.rotation.y = ry;
    envScene.add(p);
  };
  panel(7, 6, 0, 7.5, 0, 0, [2.0, 1.55, 1.0]);            // 顶部暖光
  panel(2.4, 1.4, -4.5, 3.6, 6, 0.4, [0.5, 0.85, 1.5]);   // 前左冷窗
  panel(1.6, 2.6, 5.5, 3.4, 4, -0.7, [1.3, 0.35, 0.25]);  // 右赤幕墙
  panel(1.6, 2.6, -5.5, 3.4, -4, 0.7, [1.1, 0.3, 0.22]);  // 左赤幕墙
  panel(8, 3, 0, 0.2, 8, 0, [0.35, 0.24, 0.18]);          // 地面反弹
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(envScene, 0.04).texture;
  pmrem.dispose();
  return tex;
}

function buildDust(count: number): { points: THREE.Points; positions: Float32Array; velocities: Float32Array } {
  const positions = new Float32Array(count * 3);
  const velocities = new Float32Array(count * 3);
  const rnd = mulberry(311);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (rnd() - 0.5) * 9;
    positions[i * 3 + 1] = 0.6 + rnd() * 4.6;
    positions[i * 3 + 2] = -3 + rnd() * 8;
    velocities[i * 3] = (rnd() - 0.5) * 0.05;
    velocities[i * 3 + 1] = 0.015 + rnd() * 0.05;
    velocities[i * 3 + 2] = (rnd() - 0.5) * 0.05;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const points = new THREE.Points(geo, new THREE.PointsMaterial({
    color: '#ffdcae', size: 0.02, sizeAttenuation: true, transparent: true, opacity: 0.4,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  return { points, positions, velocities };
}

// ---------------------------------------------------------------------------
// 梦核调色（暗部暖雾 / 暗角 / 扫描线 / 颗粒 / 轻微色散）
// ---------------------------------------------------------------------------
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uGrain: { value: 0.05 },
    uVignette: { value: 0.36 },
    uScan: { value: 0.016 },
    uChroma: { value: 0.0016 },
    uHaze: { value: 0.17 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime, uGrain, uVignette, uScan, uChroma, uHaze;
    varying vec2 vUv;
    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      vec2 off = c * (uChroma * (0.6 + 1.6 * r2));
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + off).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - off).b;
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      float haze = smoothstep(0.5, 0.0, lum) * uHaze;
      col = mix(col, vec3(0.30, 0.22, 0.17), haze * 0.55);
      float vig = 1.0 - uVignette * smoothstep(0.12, 0.72, r2);
      col *= vig;
      col *= 1.0 - uScan * (0.5 + 0.5 * sin(vUv.y * 720.0));
      float g = fract(sin(dot(vUv * vec2(1613.0, 971.0) + uTime * 7.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      col += g * uGrain;
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

// ---------------------------------------------------------------------------
// 主工厂
// ---------------------------------------------------------------------------
export async function createQinrideScene(canvas: HTMLCanvasElement, opts: QinrideOptions = {}): Promise<QinrideHandle> {
  const reduceMotion = opts.reducedMotion ?? matchMedia('(prefers-reduced-motion: reduce)').matches;
  const coarse = matchMedia('(pointer: coarse)').matches;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
  const DPR_CAP = { high: Math.min(window.devicePixelRatio || 1, 1.75), low: Math.min(window.devicePixelRatio || 1, 1.25) };
  let quality: 'high' | 'low' = coarse ? 'low' : 'high';
  renderer.setPixelRatio(DPR_CAP[quality]);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0d0a08');
  scene.fog = new THREE.Fog('#110c09', 15, 44);
  scene.environment = buildEnvironment(renderer);
  scene.environmentIntensity = 0.62;

  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 80);
  camera.position.set(4.3, 3.3, 7.8);

  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, PLATFORM_H + 1.7, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.minDistance = 2.2;
  controls.maxDistance = 13;
  controls.minPolarAngle = 0.18;
  controls.maxPolarAngle = 1.52;
  controls.enablePan = false;
  controls.autoRotate = !reduceMotion;
  controls.autoRotateSpeed = 0.55;

  const hemi = new THREE.HemisphereLight('#46372b', '#14100f', 0.75);
  scene.add(hemi);
  const backfill = new THREE.DirectionalLight('#3e4c66', 0.45);
  backfill.position.set(-6, 6, -8);
  scene.add(backfill);
  // 面光：一盏低强度的暖前光，专门伺候皇帝的脸
  const portrait = new THREE.PointLight('#ffdcb0', 7, 7, 2);
  portrait.position.set(0.7, 2.6, 3.4);
  scene.add(portrait);

  const mats = buildMaterials();
  const palace = buildPalace(scene, mats);
  const ride = buildRide(mats);
  scene.add(ride.rocker);
  const emperor = buildEmperor(mats);
  emperor.root.position.set(0, RIDE.seatY - RIDE.pivotY + 0.02, -0.05);
  ride.rocker.add(emperor.root);

  // 体积光假体 + 尘埃
  const shafts: THREE.Mesh[] = [];
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 2; i++) {
      const shaft = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 8.5), mats.shaft);
      shaft.position.set(sx * 5.6, 3.4, -2.6 + i * 1.6);
      shaft.rotation.z = sx * 0.24;
      shaft.rotation.y = sx * -0.5;
      shafts.push(shaft);
      scene.add(shaft);
      const shaft2 = shaft.clone();
      shaft2.rotation.y += 0.9;
      shafts.push(shaft2);
      scene.add(shaft2);
    }
  }
  const dust = buildDust(360);
  scene.add(dust.points);

  // 后期：MSAA → SSAO → Bloom → ACES/输出 → 梦核调色
  const size = () => {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    return { w: Math.max(2, Math.round(w)), h: Math.max(2, Math.round(h)) };
  };
  const { w: w0, h: h0 } = size();
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(w0, h0, { type: THREE.HalfFloatType, samples: 4 }));
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(w0, h0);
  const renderPass = new RenderPass(scene, camera);
  const ssaoPass = new SSAOPass(scene, camera, w0, h0);
  ssaoPass.kernelRadius = 0.45;
  ssaoPass.minDistance = 0.0008;
  ssaoPass.maxDistance = 0.09;
  ssaoPass.enabled = quality === 'high';
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(w0, h0), quality === 'high' ? 0.4 : 0.28, 0.5, 0.9);
  const outputPass = new OutputPass();
  const gradePass = new ShaderPass(GradeShader);
  composer.addPass(renderPass);
  composer.addPass(ssaoPass);
  composer.addPass(bloomPass);
  composer.addPass(outputPass);
  composer.addPass(gradePass);

  // —— 状态 ——
  const audio = createQinrideAudio();
  let running = false;
  let runUntil = -1;
  let simT = 0;
  let runFactor = 0;
  let poseOverride: number | null = null;
  let disposed = false;

  // 弹簧组
  const torsoX = new DampedSpring(60, 8.5, 0.1);
  const torsoZ = new DampedSpring(50, 8);
  const headX = new DampedSpring(90, 7, -0.08);
  const headZ = new DampedSpring(80, 7);
  const armSpr = [new DampedSpring(70, 9), new DampedSpring(70, 9)];
  const legSpr = [new DampedSpring(55, 8), new DampedSpring(55, 8)];
  const sleeveSpr = [new DampedSpring(45, 6), new DampedSpring(45, 6)];
  const pendantSpr = [new DampedSpring(110, 5), new DampedSpring(110, 5)];
  const chuerSpr = [new DampedSpring(110, 5), new DampedSpring(110, 5)];
  const stringSpr = emperor.strings.map(() => new DampedSpring(130, 4.5));

  // 眨眼
  let nextBlink = 2;
  let blinkT = -1;
  const LID_OPEN = -0.7;
  const LID_CLOSED = 0.5;

  // 灯光闪烁（梦核电路）
  const KEY_I = palace.keyLight.intensity;
  const SPOT_I = palace.spot.intensity;
  let nextFlicker = 18 + Math.random() * 20;
  let flickerEnd = -1;

  // 彩灯
  const bulbColor = new THREE.Color();

  let last = performance.now();
  let fps = 60;
  let lastTickReport = 0;

  function onResize(): void {
    const { w, h } = size();
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
  }
  onResize();
  const onWinResize = () => onResize();
  window.addEventListener('resize', onWinResize);

  let userTouched = false;
  let lastInteract = 0;
  const onCtrlStart = () => { userTouched = true; lastInteract = simT; };
  controls.addEventListener('start', onCtrlStart);

  // 后期链里 renderer.info 每个内部 pass 都会重置：手动累计一整帧
  renderer.info.autoReset = false;
  function renderFrame(): void {
    renderer.info.reset();
    composer.render();
  }

  // 首帧先渲一帧再 resolve，页面据此揭幕
  renderFrame();

  renderer.setAnimationLoop((now: number) => {
    if (disposed) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    fps += (1 / Math.max(dt, 0.001) - fps) * 0.04;
    simT += dt;
    audio.tick();

    // —— 运行状态 ——
    if (running && simT > runUntil) {
      running = false;
      audio.setRunning(false);
    }
    const target = running ? 1 : 0;
    runFactor += (target - runFactor) * (1 - Math.exp(-dt * (target > runFactor ? 1.6 : 0.5)));

    // —— 摇动运动学 ——
    const amp = ROCK.idleAmp + (ROCK.runAmp - ROCK.idleAmp) * runFactor;
    const omega = ROCK.idleOmega + (ROCK.runOmega - ROCK.idleOmega) * runFactor;
    let rock: RockState;
    if (poseOverride !== null) {
      rock = { theta: poseOverride, omega: 0, alpha: 0, bounce: 0, yaw: 0 };
    } else {
      const motionScale = reduceMotion ? 0.35 : 1;
      rock = rockState(simT, amp * motionScale, omega, 1);
    }
    ride.rocker.rotation.x = rock.theta;
    ride.rocker.rotation.z = rock.yaw * 0.35;
    ride.rocker.position.y = PIVOT_Y + rock.bounce;

    // —— 皇帝：迟滞的追随 ——
    const lean = 0.12;
    torsoX.x += (lean - torsoX.x) * (1 - Math.exp(-dt * 2)); // 姿态慢慢坐直/前倾
    emperor.torso.rotation.x = torsoX.update(lean + rock.theta * 0.82, dt);
    emperor.torso.rotation.z = torsoZ.update(-rock.yaw * 2.0, dt);
    const nod = 0.05 * Math.sin(2 * omega * simT + 1.0) * runFactor;
    emperor.head.rotation.x = headX.update(-0.08 + rock.theta * 0.45 + nod, dt);
    emperor.head.rotation.z = headZ.update(-rock.yaw * 1.4, dt);
    const headPitch = ride.rocker.rotation.x + emperor.torso.rotation.x + emperor.head.rotation.x;
    const headRoll = ride.rocker.rotation.z + emperor.torso.rotation.z + emperor.head.rotation.z;

    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? -1 : 1;
      emperor.shoulders[i].rotation.x = -1.15 + armSpr[i].update(rock.theta * 0.55, dt) + 0.04 * Math.sin(simT * 2.1 + i * 2.4) * (0.3 + runFactor);
      emperor.shoulders[i].rotation.z = s * 0.16 + torsoZ.x * 0.4;
      emperor.elbows[i].rotation.x = -0.42 + armSpr[i].x * 0.6;
      emperor.sleeves[i].rotation.x = sleeveSpr[i].update(-rock.alpha * 0.05 - rock.theta * 0.3, dt);
      emperor.sleeves[i].rotation.z = sleeveSpr[i].x * 0.3 * s;
      emperor.thighs[i].rotation.x = -1.32 + legSpr[i].update(-rock.theta * 0.75, dt);
      emperor.shins[i].rotation.x = 0.85 + legSpr[i].x * 0.4;
      emperor.pendants[i].rotation.x = -ride.rocker.rotation.x - emperor.torso.rotation.x + pendantSpr[i].update(rock.alpha * 0.055, dt);
      emperor.pendants[i].rotation.z = -ride.rocker.rotation.z - emperor.torso.rotation.z + pendantSpr[i].x * 0.2 * (i === 0 ? -1 : 1);
      emperor.chuer[i].rotation.x = -headPitch + chuerSpr[i].update(rock.alpha * 0.05, dt);
      emperor.chuer[i].rotation.z = -headRoll + chuerSpr[i].x * 0.2 * (i === 0 ? -1 : 1);
    }
    // 冕旒：挂世界垂直 + 角加速度甩动
    for (let i = 0; i < emperor.strings.length; i++) {
      const swing = stringSpr[i].update(rock.alpha * 0.06, dt);
      emperor.strings[i].rotation.x = -headPitch + swing;
      emperor.strings[i].rotation.z = -headRoll + swing * 0.25 * ((i % 2) * 2 - 1);
    }

    // —— 眨眼 ——
    if (blinkT < 0 && simT > nextBlink) blinkT = 0;
    if (blinkT >= 0) {
      blinkT += dt / 0.18;
      const k = blinkT < 0.45 ? blinkT / 0.45 : blinkT < 0.6 ? 1 : Math.max(0, 1 - (blinkT - 0.6) / 0.4);
      const lidRot = LID_OPEN + (LID_CLOSED - LID_OPEN) * k;
      for (const lid of emperor.upperLids) lid.rotation.x = lidRot;
      if (blinkT >= 1) {
        blinkT = -1;
        nextBlink = simT + 1.8 + Math.random() * 3.4;
        for (const lid of emperor.upperLids) lid.rotation.x = LID_OPEN;
      }
    }
    // 眉随节拍微挑
    const eighthPhase = audio.phase('eighth');
    const pulse = eighthPhase >= 0 ? Math.max(0, 1 - eighthPhase * 3.2) : 0;
    for (const brow of emperor.brows) brow.position.y = (brow.userData.baseY as number) + 0.004 * pulse;

    // —— 彩灯 ——
    const mode = ledModeAt(simT);
    const loopPhase = audio.phase('loop');
    const freePhase = (simT * (0.35 + runFactor * 0.55)) % 1;
    const phase = loopPhase >= 0 ? loopPhase : freePhase;
    let meanI = 0;
    let hotColor = new THREE.Color('#ffffff');
    for (let i = 0; i < ride.bulbCount; i++) {
      const inten = ledIntensity(mode, phase, i, ride.bulbCount, simT);
      const bright = 0.06 + inten * (0.5 + runFactor * 1.9);
      bulbColor.set(LED_PALETTE[i % LED_PALETTE.length]).multiplyScalar(bright);
      ride.bulbs.setColorAt(i, bulbColor);
      meanI += inten;
      if (inten > 0.8 && i % 4 === 0) hotColor.copy(bulbColor);
    }
    if (ride.bulbs.instanceColor) ride.bulbs.instanceColor.needsUpdate = true;
    meanI /= ride.bulbCount;
    for (let i = 0; i < 2; i++) {
      ride.ledLights[i].color.copy(hotColor);
      ride.ledLights[i].intensity = meanI * (2 + runFactor * 13);
    }

    // —— 火焰 / 尘埃 / 旌旗 / 假体积光 ——
    for (const f of palace.flames) {
      const n = 0.72 + 0.28 * (Math.sin(simT * 11 + f.light.position.x) * 0.5 + Math.sin(simT * 23 + 1.7) * 0.5);
      f.light.intensity = 16 * n;
      f.mesh.scale.setScalar(0.85 + 0.3 * n);
    }
    const pos = dust.positions;
    const vel = dust.velocities;
    for (let i = 0; i < pos.length; i += 3) {
      pos[i] += vel[i] * dt;
      pos[i + 1] += vel[i + 1] * dt * (reduceMotion ? 0.4 : 1);
      pos[i + 2] += vel[i + 2] * dt;
      if (pos[i + 1] > 5.4) pos[i + 1] = 0.6;
      if (pos[i] > 4.6) pos[i] = -4.6;
      if (pos[i] < -4.6) pos[i] = 4.6;
      if (pos[i + 2] > 5.2) pos[i + 2] = -3;
      if (pos[i + 2] < -3) pos[i + 2] = 5.2;
    }
    (dust.points.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (dust.points.material as THREE.PointsMaterial).opacity = 0.3 + runFactor * 0.15;
    palace.banners.forEach((b, i) => {
      b.rotation.z = 0.025 * Math.sin(simT * 0.7 + i * 1.9);
      b.rotation.x = 0.02 * Math.sin(simT * 0.5 + i);
    });
    const shaftGlow = 0.05 + 0.025 * Math.sin(simT * 0.35) + runFactor * 0.012;
    mats.shaft.opacity = shaftGlow;

    // —— 电路闪烁 ——
    if (!reduceMotion && flickerEnd < 0 && simT > nextFlicker) {
      flickerEnd = simT + 0.55;
      nextFlicker = simT + 24 + Math.random() * 20;
    }
    if (flickerEnd > 0) {
      if (simT < flickerEnd) {
        const g = 0.45 + 0.55 * Math.abs(Math.sin(simT * 47));
        palace.keyLight.intensity = KEY_I * g;
        palace.spot.intensity = SPOT_I * g;
        scene.environmentIntensity = 0.62 * g;
      } else {
        palace.keyLight.intensity = KEY_I;
        palace.spot.intensity = SPOT_I;
        scene.environmentIntensity = 0.62;
        flickerEnd = -1;
      }
    }

    // —— 相机 ——
    if (userTouched && simT - lastInteract > 22) userTouched = false;
    controls.autoRotate = !reduceMotion && !userTouched;
    controls.update();
    gradePass.uniforms.uTime.value = simT % 100;
    renderFrame();

    if (opts.onTick && simT - lastTickReport > 0.15) {
      lastTickReport = simT;
      opts.onTick({
        running,
        thetaDeg: (rock.theta * 180) / Math.PI,
        ledMode: mode,
        fps,
      });
    }
  });

  return {
    insertCoin() {
      audio.unlock();
      audio.coin();
      if (!running) {
        running = true;
        audio.setRunning(true);
      }
      runUntil = simT + RUN_SECONDS;
    },
    setMuted(m: boolean) {
      audio.setMuted(m);
    },
    setQuality(level: 'high' | 'low') {
      quality = level;
      ssaoPass.enabled = level === 'high';
      bloomPass.strength = level === 'high' ? 0.55 : 0.35;
      renderer.setPixelRatio(DPR_CAP[level]);
      onResize();
    },
    reset() {
      controls.target.set(0, PLATFORM_H + 1.7, 0);
      camera.position.set(4.3, 3.3, 7.8);
      controls.update();
    },
    view(px: number, py: number, pz: number, tx = 0, ty = PLATFORM_H + 1.7, tz = 0) {
      camera.position.set(px, py, pz);
      controls.target.set(tx, ty, tz);
      controls.update();
    },
    async snapshot() {
      const prevPr = renderer.getPixelRatio();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, PHOTO_PIXEL_RATIO));
      onResize();
      renderFrame();
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      renderer.setPixelRatio(prevPr);
      onResize();
      renderFrame();
      return blob;
    },
    pose(theta: number | null) {
      poseOverride = theta;
    },
    dataUrl() {
      return canvas.toDataURL('image/png');
    },
    stats() {
      const info = renderer.info;
      return {
        fps: Math.round(fps),
        triangles: info.render.triangles,
        calls: info.render.calls,
        quality,
        running,
        melodyEighths: MELODY_EIGHTHS,
        eighth: MUSIC_EIGHTH,
        reducedMotion: reduceMotion,
      };
    },
    dispose() {
      disposed = true;
      renderer.setAnimationLoop(null);
      window.removeEventListener('resize', onWinResize);
      controls.removeEventListener('start', onCtrlStart);
      controls.dispose();
      audio.dispose();
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const m = (mesh as unknown as { material?: THREE.Material | THREE.Material[] }).material;
        if (m) {
          const list = Array.isArray(m) ? m : [m];
          for (const mm of list) {
            for (const key of Object.keys(mm) as (keyof THREE.Material)[]) {
              const v = mm[key];
              if (v && (v as THREE.Texture).isTexture) (v as THREE.Texture).dispose();
            }
            mm.dispose();
          }
        }
      });
      composer.dispose();
      renderer.dispose();
    },
  };
}
