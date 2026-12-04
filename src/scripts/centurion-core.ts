/**
 * 《百夫长》核心 — 规格常量与纯函数（不依赖 three / DOM，可单测）
 *
 * 卡体：ISO/IEC 7810 ID-1（85.60 × 53.98 mm），钛金属拉丝哑光
 * 版面：以卡片左上角为原点的毫米坐标；绘制层（centurion-art）照此落笔
 * 藤蔓：种子随机生成叶 / 花 / 茎，自动避开芯片、肖像椭圆、字标与绶带
 * 影棚：三套灯光预设（面板 + 主光 + 轮廓光），由场景层实例化
 * 芯片：位置与轮廓量自实拍贴图（centurion-chip-pads.ts，由 scripts/centurion-chip.py 生成）
 */
import { CHIP_BASE, CHIP_BEVEL } from './centurion-chip-pads';

export const CARD = { w: 85.6, h: 53.98, t: 0.81, r: 3.18, bevel: 0.12 } as const;

/**
 * EMV 芯片（左上角原点，毫米）：位置、大小、圆角和倒角宽度都量自实拍校正图，
 * 由 scripts/centurion-chip.py 写进 centurion-chip-pads.ts。底板就是照片里模块的剪影——
 * 它的底面轮廓和照片里那张芯片重合，斜视时照片不会从几何体旁边露出来。
 * t 是凸出卡面的总厚度；bevel 是顶面边缘倒角的水平宽度，也就是照片里那圈亮边；bevelRise 是这段倒角的竖直高度。
 */
export const CHIP = { ...CHIP_BASE, t: 0.3, bevel: CHIP_BEVEL, bevelRise: 0.11 } as const;

/** 3D 芯片的落位：中心与尺寸（毫米，卡片坐标系 y 朝上） */
export function chipFootprint(): { cx: number; cy: number; w: number; h: number; r: number } {
  return { cx: CHIP.x + CHIP.w / 2 - CARD.w / 2, cy: CARD.h / 2 - CHIP.y - CHIP.h / 2, w: CHIP.w, h: CHIP.h, r: CHIP.r };
}

/** 正面版面（毫米）——仅在原图贴图加载失败、回退到程序化卡面时使用 */
export const LAYOUT = {
  wordmark: { cx: 42.6, cy: 12.6, cap: 3.8, width: 33.5 },       // AMERICAN EXPRESS
  portrait: { cx: 43.4, cy: 27.3, rx: 9.4, ry: 10.7 },          // 百夫长椭圆
  ribbon: { cx: 64.8, cy: 31.3, w: 14.2, h: 2.9 },              // MEMBER SINCE 绶带
  since: { cx: 64.8, cy: 36.3, cap: 4.4 },                      // 入会年份
} as const;

/**
 * 正面贴图的分辨率档：1x 宽 889 像素（照片里卡面的原始像素数），2x / 4x 由超分放大得到。
 * 按卡在画布上实际占多少设备像素选档——够用就好，不为用不上的像素多下载、多占显存。
 */
export const TEXTURE_BASE_W = 889;
export const TEXTURE_TIERS = [1, 2, 4] as const;
export type TextureTier = (typeof TEXTURE_TIERS)[number];

/** 卡在画面里的宽度（CSS 像素）：由取景距离反推；inset 是右侧让给面板的宽度 */
export function cardCssWidth(viewW: number, viewH: number, inset = 0, fovDeg = 26): number {
  const t = Math.tan((fovDeg * Math.PI) / 360);
  const dist = fitDistance(Math.max(viewW - inset, 1) / Math.max(viewH, 1), fovDeg);
  return (CARD.w / 10 / (2 * dist * t)) * viewH;
}

/**
 * 该用哪一档正面贴图。cardCssW 是卡在画面里的 CSS 宽度，dpr 是渲染器实际用的像素比；
 * 留 25% 余量给推近，取略大于所需的最小一档。
 */
export function pickTextureTier(cardCssW: number, dpr: number): TextureTier {
  const need = cardCssW * dpr * 1.25;
  for (const tier of TEXTURE_TIERS) if (TEXTURE_BASE_W * tier >= need) return tier;
  return 4;
}

/** 右侧规格面板：视口宽于 breakpoint（CSS px）时可见，连留白占去 inset px——取景要让开它 */
export const SPEC_PANEL = { breakpoint: 960, inset: 262 } as const;

/** 背面版面（毫米） */
export const BACK = {
  stripe: { x: 0, y: 6.2, w: 85.6, h: 12.7 },   // 磁条
  print: { x: 5.2, y: 22.6, cap: 1.15, lead: 2.1 }, // 小字条款首行
  signature: { x: 53.5, y: 33.2, w: 22.0, h: 7.0 },
  cvv: { x: 76.6, y: 33.2, w: 5.0, h: 7.0 },
  since: { x: 80.6, y: 49.6, cap: 1.5 },
} as const;

// ---------------------------------------------------------------------------
// 随机
// ---------------------------------------------------------------------------
/** mulberry32：32 位种子的确定性 PRNG，返回 [0,1) */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// 藤蔓布局
// ---------------------------------------------------------------------------
export type FlowerKind = 'blue' | 'yellow' | 'rose';
export interface Leaf {
  x: number; y: number;     // 叶基（毫米）
  angle: number;            // 伸展方向（弧度）
  length: number; width: number;
  tone: number;             // 0 暗 … 1 亮
  hue: number;              // −1 偏蓝 … +1 偏黄
  curl: number;             // 叶尖弯曲
  layer: 0 | 1 | 2;         // 0 后景 … 2 前景
}
export interface Flower { x: number; y: number; r: number; kind: FlowerKind; rot: number }
export interface Vine { ax: number; ay: number; bx: number; by: number; cx: number; cy: number; width: number }
export interface Botany { leaves: Leaf[]; flowers: Flower[]; vines: Vine[] }

interface Blob { x: number; y: number; r: number; n: number }

/** 正面叶簇：右侧自下而上爬满，底部横贯，略向肖像右侧探出 */
const FRONT_BLOBS: Blob[] = [
  { x: 77, y: 10, r: 7.5, n: 52 }, { x: 80, y: 20, r: 7.5, n: 56 }, { x: 79, y: 30, r: 7.5, n: 56 },
  { x: 77, y: 41, r: 7.5, n: 56 }, { x: 72, y: 49, r: 8, n: 60 }, { x: 61, y: 50, r: 7.5, n: 50 },
  { x: 49, y: 51, r: 6.5, n: 34 }, { x: 36, y: 51, r: 6, n: 28 }, { x: 23, y: 49, r: 5, n: 18 },
  { x: 62, y: 22, r: 5, n: 16 }, { x: 68, y: 12, r: 5, n: 20 }, { x: 56, y: 42, r: 4.5, n: 20 }, { x: 66, y: 43, r: 5, n: 22 },
];
/** 背面叶簇：只沿左下角一段 */
const BACK_BLOBS: Blob[] = [
  { x: 7, y: 44, r: 5.5, n: 26 }, { x: 15, y: 48, r: 5.5, n: 26 }, { x: 24, y: 50, r: 5.5, n: 24 },
  { x: 33, y: 50, r: 5, n: 18 }, { x: 42, y: 50, r: 4.5, n: 14 }, { x: 52, y: 50, r: 4.5, n: 12 },
];

const FRONT_FLOWERS: Omit<Flower, 'rot'>[] = [
  { x: 80.2, y: 12.4, r: 1.5, kind: 'blue' }, { x: 74.6, y: 15.2, r: 1.3, kind: 'blue' },
  { x: 69.4, y: 26.6, r: 1.4, kind: 'yellow' }, { x: 73.6, y: 30.4, r: 2.0, kind: 'rose' },
];
const BACK_FLOWERS: Omit<Flower, 'rot'>[] = [{ x: 10.5, y: 46.6, r: 1.4, kind: 'blue' }];

export interface Zone { x0: number; y0: number; x1: number; y1: number }
const rect = (x: number, y: number, w: number, h: number, m = 0): Zone => ({ x0: x - m, y0: y - m, x1: x + w + m, y1: y + h + m });

/** 正面禁区：芯片、椭圆（外接矩形）、字标、绶带与年份 */
export function frontZones(): Zone[] {
  const p = LAYOUT.portrait;
  return [
    rect(CHIP.x, CHIP.y, CHIP.w, CHIP.h, 1.6),
    rect(p.cx - p.rx, p.cy - p.ry, p.rx * 2, p.ry * 2, 0.5),
    rect(LAYOUT.wordmark.cx - LAYOUT.wordmark.width / 2, LAYOUT.wordmark.cy - LAYOUT.wordmark.cap / 2, LAYOUT.wordmark.width, LAYOUT.wordmark.cap, 1.2),
    rect(LAYOUT.ribbon.cx - LAYOUT.ribbon.w / 2 - 1.6, LAYOUT.ribbon.cy - LAYOUT.ribbon.h / 2, LAYOUT.ribbon.w + 3.2, LAYOUT.ribbon.h + LAYOUT.since.cap + 1.4, 2.6),
  ];
}
/** 背面禁区：磁条以下到签名条以上的条款区、签名条、CVV */
export function backZones(): Zone[] {
  return [
    rect(BACK.stripe.x, BACK.stripe.y, BACK.stripe.w, BACK.stripe.h, 2.2),
    rect(BACK.signature.x, BACK.signature.y, BACK.signature.w, BACK.signature.h, 1.4),
    rect(BACK.cvv.x, BACK.cvv.y, BACK.cvv.w, BACK.cvv.h, 1.4),
    { x0: 0, y0: 0, x1: CARD.w, y1: BACK.print.y + BACK.print.lead * 3 + 1.5 },
  ];
}

function inZone(x: number, y: number, z: Zone): boolean { return x >= z.x0 && x <= z.x1 && y >= z.y0 && y <= z.y1; }

/** 叶尖 */
export function leafTip(leaf: Leaf): { x: number; y: number } {
  return { x: leaf.x + Math.cos(leaf.angle) * leaf.length, y: leaf.y + Math.sin(leaf.angle) * leaf.length };
}

function sampleBlob(rng: () => number, b: Blob, zones: Zone[]): { x: number; y: number } | null {
  for (let attempt = 0; attempt < 6; attempt++) {
    const a = rng() * Math.PI * 2, d = b.r * Math.pow(rng(), 0.75);
    const x = b.x + Math.cos(a) * d, y = b.y + Math.sin(a) * d * 0.85;
    if (x < 0.8 || x > CARD.w - 0.8 || y < 0.8 || y > CARD.h - 0.8) continue;
    if (zones.some(z => inZone(x, y, z))) continue;
    return { x, y };
  }
  return null;
}

/**
 * 生成一组藤蔓。确定性：同一种子必得同一布局。
 * 叶基与叶尖都不得落入禁区，叶尖不出卡面。
 */
export function generateBotany(seed: number, face: 'front' | 'back' = 'front'): Botany {
  const rng = mulberry32(seed);
  const blobs = face === 'front' ? FRONT_BLOBS : BACK_BLOBS;
  const zones = face === 'front' ? frontZones() : backZones();
  const flowers = (face === 'front' ? FRONT_FLOWERS : BACK_FLOWERS).map(f => ({
    ...f, x: f.x + (rng() - 0.5) * 0.8, y: f.y + (rng() - 0.5) * 0.8, rot: rng() * Math.PI * 2,
  }));
  const flowerZones: Zone[] = flowers.map(f => rect(f.x - f.r, f.y - f.r, f.r * 2, f.r * 2, 0.6));
  const all = [...zones, ...flowerZones];
  const leaves: Leaf[] = [];
  const vines: Vine[] = [];

  for (const b of blobs) {
    for (let i = 0; i < b.n; i++) {
      const p = sampleBlob(rng, b, all);
      if (!p) continue;
      const outward = Math.atan2(p.y - b.y, p.x - b.x);
      const length = 2.6 + rng() * 3.2;
      const leaf: Leaf = {
        x: p.x, y: p.y,
        angle: outward + (rng() - 0.5) * 2.4,
        length, width: length * (0.48 + rng() * 0.3),
        curl: (rng() - 0.5) * length * 0.3,
        hue: (rng() - 0.5) * 2,
        layer: rng() < 0.3 ? 0 : rng() < 0.58 ? 1 : 2,
        tone: 0,
      };
      leaf.tone = Math.min(1, Math.max(0, [0.1, 0.32, 0.58][leaf.layer] + rng() * 0.3));
      const tip = leafTip(leaf);
      if (tip.x < -1.5 || tip.x > CARD.w + 1.5 || tip.y < -1.5 || tip.y > CARD.h + 1.5) continue;
      if (all.some(z => inZone(tip.x, tip.y, z))) continue;
      leaves.push(leaf);
      if (rng() < 0.42) {
        const k = (rng() - 0.5) * 4;
        vines.push({
          ax: b.x + (rng() - 0.5) * b.r, ay: b.y + (rng() - 0.5) * b.r * 0.6, bx: leaf.x, by: leaf.y,
          cx: (b.x + leaf.x) / 2 - Math.sin(outward) * k, cy: (b.y + leaf.y) / 2 + Math.cos(outward) * k,
          width: 0.22 + rng() * 0.22,
        });
      }
    }
  }
  // 后景先画、前景后画，同层内保持随机顺序
  leaves.sort((a, b) => a.layer - b.layer);
  return { leaves, flowers, vines };
}

// ---------------------------------------------------------------------------
// 相机与运动
// ---------------------------------------------------------------------------
export const PITCH_LIMIT = 1.15;   // ±66°
export const YAW_RATE = 0.011;     // 每像素拖拽转过的弧度
export const AUTO_SPEED = 0.16;    // 自转 弧度/秒
const FIT_RADIUS = 4.3;            // 构图半径（厘米）：卡半宽 4.28 再留一点
const FILL = 0.96;                 // 上下有富余，竖直方向让卡再撑大一点

/** 把角度折回 (−π, π] */
export function wrapAngle(a: number): number { return Math.atan2(Math.sin(a), Math.cos(a)); }

/** 沿最短弧的指数阻尼（帧率无关） */
export function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  return current + wrapAngle(target - current) * (1 - Math.exp(-lambda * dt));
}
export function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}
export function clampPitch(p: number): number { return Math.min(PITCH_LIMIT, Math.max(-PITCH_LIMIT, p)); }

/**
 * 取景距离（厘米）。竖直方向按构图半径定大小；横向放不下整张卡（窄屏）时再退远。
 * aspect 是留给卡的那块画面的宽高比——右侧有面板时要先扣掉面板。
 */
export function fitDistance(aspect: number, fovDeg = 26): number {
  const t = Math.tan((fovDeg * Math.PI) / 360);
  return Math.max((FIT_RADIUS * FILL) / t, FIT_RADIUS / (t * Math.max(aspect, 0.3)));
}

/** 翻面：在当前朝向上加半圈 */
export function flipTarget(yaw: number): number { return yaw + Math.PI; }

/**
 * 光扫：一盏灯贴着地面绕卡走半圈——从左侧（-85°）经正前方到右侧（+85°），缓入缓出（t ∈ [0,1]）。
 * 默认机位卡面照见的是左前下方（方位约 -40°、仰角约 -20°），灯走这条弧线，亮斑才会从卡面上扫过去——
 * 略高于那个仰角，亮斑落在上半部的黑底上，不至于把叶子冲成剪影。k 是亮度包络：两端为 0，中段最亮。
 */
export function sweepPath(t: number): { x: number; y: number; z: number; k: number } {
  const e = t * t * (3 - 2 * t);
  const a = ((-85 + 170 * e) * Math.PI) / 180;
  return { x: 10 * Math.sin(a), y: -2.1, z: 10 * Math.cos(a), k: Math.sin(Math.PI * t) };
}

// ---------------------------------------------------------------------------
// 影棚预设
// ---------------------------------------------------------------------------
export type RGB = [number, number, number];
/** soft：0 条灯（亮芯 + 柔边）/ 1 圆顶（中心最亮、向四周渐隐）；roll：在自身平面内旋转（弧度） */
export interface Panel { pos: RGB; size: [number, number]; color: RGB; power: number; soft?: number; roll?: number }
export interface Studio {
  key: string; label: string; sub: string;
  sky: [RGB, RGB, RGB];            // 底 / 地平 / 顶
  panels: Panel[];
  keyLight: { pos: RGB; color: RGB; power: number; size: [number, number] };   // 光扫用的面光：平时不亮
  rim: { pos: RGB; color: RGB; power: number };
  fill: { pos: RGB; color: RGB; power: number; size: [number, number] };
  halo: RGB; haloAlpha: number;
  exposure: number;
}

const NOIR: Studio = {
  key: 'noir', label: '玄墨', sub: 'NOIR · NEUTRAL STUDIO',
  sky: [[0.008, 0.008, 0.009], [0.034, 0.034, 0.038], [0.012, 0.012, 0.014]],
  // 布光（只画影棚里"看得见"的灯，环境其余部分是黑的）：卡面反射率约两成，映出来的就是这些灯的形状。
  // 默认机位照到的是黑；向后仰，顶部横灯的亮线从上往下扫过卡面；左右转，竖灯的亮线扫进来
  panels: [
    // 布光（只画影棚里"看得见"的灯，环境其余部分是黑的）：卡面反射率约一成半，映出来的就是这些灯的形状。
    // 灯都做成细长的条——大面积的柔光箱映在卡上是一张灰纸，细灯映出来的才是亮线
    { pos: [0, 12.5, 5], size: [26, 1], color: [1, 1, 1], power: 3.5, roll: -0.42 },   // 顶部条灯，斜着挂：向后仰到深处，它的亮线才从上沿探进来
    { pos: [-11.5, 2.5, 9.6], size: [1.1, 13], color: [1, 0.93, 0.85], power: 9 },     // 左竖灯（暖）：转动时扫进来；默认机位左上角那抹柔光是它的下端
    { pos: [11.5, 2.5, 9.6], size: [1.1, 13], color: [0.82, 0.9, 1], power: 8 },       // 右竖灯（冷）
    { pos: [-14, 2, -2.5], size: [1.2, 12], color: [1, 0.95, 0.88], power: 6 },        // 侧竖灯：转得更多时出现
    { pos: [14, 2, -2.5], size: [1.2, 12], color: [0.85, 0.92, 1], power: 6 },
    { pos: [0, 7, -13], size: [12, 3.5], color: [1, 0.95, 0.9], power: 7 },            // 背后上方小软箱：给上沿与倒角一层柔光
    // 地面反光板：默认机位卡面照见的正是左前下方的地板。黑漆面映它只是一层淡淡的灰，金芯片映它却是一块实打实的金色
    { pos: [-12.2, -5.1, 7], size: [9, 7], color: [1, 0.97, 0.92], power: 0.3, soft: 1 },
  ],
  keyLight: { pos: [9.96, -2.1, 0.87], color: [1, 0.97, 0.92], power: 3, size: [3, 1.7] },
  rim: { pos: [6, 4, -9], color: [1, 0.9, 0.74], power: 70 },
  fill: { pos: [12, 0.5, 8], color: [0.75, 0.85, 1], power: 0.35, size: [8, 8] },
  halo: [0.30, 0.30, 0.33], haloAlpha: 0.34,
  exposure: 1.05,
};
const GILT: Studio = {
  key: 'gilt', label: '鎏金', sub: 'GILT · AMBER STUDIO',
  sky: [[0.016, 0.011, 0.006], [0.05, 0.035, 0.02], [0.016, 0.011, 0.007]],
  panels: [
    { pos: [0, 12.5, 5], size: [26, 1], color: [1, 0.86, 0.62], power: 3.5, roll: -0.42 },
    { pos: [-11.5, 2.5, 9.6], size: [1.1, 13], color: [1, 0.72, 0.4], power: 10 },
    { pos: [11.5, 2.5, 9.6], size: [1.1, 13], color: [1, 0.84, 0.58], power: 8 },
    { pos: [-14, 2, -2.5], size: [1.2, 12], color: [1, 0.66, 0.3], power: 6 },
    { pos: [14, 2, -2.5], size: [1.2, 12], color: [1, 0.76, 0.46], power: 6 },
    { pos: [0, 7, -13], size: [12, 3.5], color: [1, 0.66, 0.3], power: 9 },
    { pos: [-12.2, -5.1, 7], size: [9, 7], color: [1, 0.82, 0.5], power: 0.3, soft: 1 },
  ],
  keyLight: { pos: [9.96, -2.1, 0.87], color: [1, 0.9, 0.76], power: 3, size: [3, 1.7] },
  rim: { pos: [6, 4, -9], color: [1, 0.8, 0.52], power: 85 },
  fill: { pos: [12, 0.5, 8], color: [1, 0.86, 0.66], power: 0.35, size: [8, 8] },
  halo: [0.42, 0.30, 0.16], haloAlpha: 0.38,
  exposure: 1.05,
};
const MOON: Studio = {
  key: 'moon', label: '月白', sub: 'MOON · GLACIER STUDIO',
  sky: [[0.008, 0.012, 0.02], [0.045, 0.06, 0.09], [0.016, 0.022, 0.032]],
  panels: [
    { pos: [0, 12.5, 5], size: [26, 1], color: [0.86, 0.93, 1], power: 3.5, roll: -0.42 },
    { pos: [-11.5, 2.5, 9.6], size: [1.1, 13], color: [0.7, 0.8, 1], power: 9 },
    { pos: [11.5, 2.5, 9.6], size: [1.1, 13], color: [1, 1, 1], power: 9 },
    { pos: [-14, 2, -2.5], size: [1.2, 12], color: [0.62, 0.74, 1], power: 6 },
    { pos: [14, 2, -2.5], size: [1.2, 12], color: [0.8, 0.88, 1], power: 6 },
    { pos: [0, 7, -13], size: [12, 3.5], color: [0.8, 0.9, 1], power: 7 },
    { pos: [-12.2, -5.1, 7], size: [9, 7], color: [0.86, 0.93, 1], power: 0.3, soft: 1 },
  ],
  keyLight: { pos: [9.96, -2.1, 0.87], color: [0.9, 0.95, 1], power: 3, size: [3, 1.7] },
  rim: { pos: [6, 4, -9], color: [0.76, 0.86, 1], power: 75 },
  fill: { pos: [12, 0.5, 8], color: [0.8, 0.88, 1], power: 0.4, size: [8, 8] },
  halo: [0.26, 0.32, 0.42], haloAlpha: 0.34,
  exposure: 1.08,
};

export const STUDIOS: Record<string, Studio> = { noir: NOIR, gilt: GILT, moon: MOON };
export const STUDIO_ORDER = ['noir', 'gilt', 'moon'] as const;

/**
 * 芯片专用补光：只画进金芯片自己的环境贴图（见场景层），卡身照旧只映影棚那几盏细灯。
 * 金属没有漫反射，亮度全靠映出来的环境——影棚为了压黑卡面，镜头身后是黑的，卡摆正时金面照见的就是那片黑，只剩深褐。
 * 影棚原有的地面反光板与几盏条灯已经照得亮斜着看的触点，这里只补两个照不见的机位（摆正、上仰），
 * 再按照片的布光在四周放几块柔光箱：底板那圈倒角映出它们，才是照片里那道亮边
 */
export const CHIP_LIGHT: Panel[] = [
  { pos: [0, -0.87, 9.96], size: [20, 16.8], color: [1, 0.97, 0.93], power: 0.18, soft: 1 },  // 镜头正后方偏下：卡摆正时触点照见的方向
  { pos: [-5.57, -7.07, 4.35], size: [11.5, 10.6], color: [1, 0.97, 0.93], power: 0.15, soft: 1 }, // 左前下方：上仰时触点照见的方向
  { pos: [-10, 3, 8], size: [16, 12], color: [1, 0.95, 0.88], power: 0.9, soft: 1 },    // 左前柔光箱（最亮）：照片里左侧那圈过曝的亮边
  { pos: [10, 2, 9], size: [10, 10], color: [1, 0.97, 0.93], power: 0.8, soft: 1 },     // 右前
  { pos: [0, 9, 9], size: [14, 6], color: [1, 0.97, 0.93], power: 0.8, soft: 1 },       // 顶
  { pos: [0, -8, 9], size: [14, 5], color: [1, 0.97, 0.93], power: 0.5, soft: 1 },      // 底，最弱
];
