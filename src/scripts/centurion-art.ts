/**
 * 《百夫长》绘制层
 *
 * 正面：实拍校正图逐像素贴图（paintFrontFromPhoto / paintChipFromPhoto），其余三张图由像素分类派生；
 *       原图加载失败时回退到程序化卡面（paintFront / paintChip）。
 * 背面：Canvas 2D 程序化生成（零素材）。
 *
 * 每个面输出四张图（同一毫米坐标系，左上角原点）：
 *   albedo 颜色 · normal 法线 · rough 粗糙度 · metal 金属度
 * 版面坐标取自 centurion-core 的 CARD / LAYOUT / BACK；藤蔓布局由种子生成。
 */
import {
  BACK, CARD, CHIP, LAYOUT, TEXTURE_BASE_W, chipFootprint, generateBotany, leafTip, mulberry32,
  type Flower, type Leaf, type Vine,
} from './centurion-core';

type Ctx = CanvasRenderingContext2D;
type Style = string | CanvasGradient | CanvasPattern;
type StyleFn = Style | ((g: Ctx) => Style);
type LayerKey = 'albedo' | 'height' | 'rough' | 'metal';
type Cmd = [c: 'M' | 'L' | 'C', n: number[]];

export interface TextureSet {
  albedo: HTMLCanvasElement; normal: HTMLCanvasElement; rough: HTMLCanvasElement; metal: HTMLCanvasElement;
  /** 介质反射的强弱（sRGB 灰）：黑卡身全额，颜料与油墨压低，免得白高光把颜色洗灰 */
  specular: HTMLCanvasElement;
}

const SANS = '"Helvetica Neue", Helvetica, Arial, sans-serif';
const SERIF = '"Noto Serif SC", "Songti SC", Georgia, serif';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const gray = (v: number) => { const n = Math.round(clamp01(v) * 255); return `rgb(${n},${n},${n})`; };

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  return c;
}

// ---------------------------------------------------------------------------
// 四层画布：一次路径，多层着色
// ---------------------------------------------------------------------------
class Coat {
  readonly cs: Record<'albedo' | 'height' | 'rough' | 'metal', Ctx>;
  constructor(w: number, h: number, readonly s: number) {
    const make = () => { const g = makeCanvas(w * s, h * s).getContext('2d')!; g.setTransform(s, 0, 0, s, 0, 0); g.lineCap = 'round'; g.lineJoin = 'round'; return g; };
    this.cs = { albedo: make(), height: make(), rough: make(), metal: make() };
  }
  get w() { return this.cs.albedo.canvas.width / this.s; }
  get h() { return this.cs.albedo.canvas.height / this.s; }
  canvas(key: 'albedo' | 'height' | 'rough' | 'metal'): HTMLCanvasElement { return this.cs[key].canvas; }

  /** 在指定图层上画同一路径；width > 0 为描边，否则填充。样式先于路径求值：fillText 不走 fill()，靠的是当时的 fillStyle */
  paint(layers: Array<[LayerKey, StyleFn]>, build: (g: Ctx) => void, width = 0): void {
    for (const [key, style] of layers) {
      const g = this.cs[key];
      const s = typeof style === 'function' ? style(g) : style;
      if (width > 0) { g.lineWidth = width; g.strokeStyle = s; } else g.fillStyle = s;
      g.beginPath(); build(g);
      if (width > 0) g.stroke(); else g.fill();
    }
  }
  fillAll(key: LayerKey, style: Style) { const g = this.cs[key]; g.fillStyle = style; g.fillRect(0, 0, this.w, this.h); }
}

// 银色油墨（字标 / 肖像 / 圆环）：半金属漆，保留漫反射，角度偏了也读得清
const SILVER: Array<[LayerKey, StyleFn]> = [['height', gray(0.56)], ['rough', gray(0.38)], ['metal', gray(0.4)]];
// 卡身走「黑漆面」的路子：金属度 0，反射交给介质底层（见 specularFromMetal）与清漆层
const BODY: Record<LayerKey, string> = { albedo: '#101012', height: gray(0.5), rough: gray(0.24), metal: gray(0) };
const silver = (g: Ctx, x0: number, y0: number, x1: number, y1: number, light = '#e6e8eb', dark = '#b3b7bc'): CanvasGradient => {
  const gr = g.createLinearGradient(x0, y0, x1, y1); gr.addColorStop(0, light); gr.addColorStop(1, dark); return gr;
};
const silverLayers = (x0: number, y0: number, x1: number, y1: number, light?: string, dark?: string): Array<[LayerKey, StyleFn]> =>
  [['albedo', (g: Ctx) => silver(g, x0, y0, x1, y1, light, dark)], ...SILVER];
const etchInk = (alpha: number): Array<[LayerKey, StyleFn]> => [['albedo', `rgba(22,22,25,${alpha})`], ['rough', gray(0.4)]];

/** 路径 DSL：M/L/C，坐标乘 scale */
const path = (g: Ctx, cmds: Cmd[], scale = 1): void => {
  for (const [c, n] of cmds) {
    const v = n.map(k => k * scale);
    if (c === 'M') g.moveTo(v[0], v[1]); else if (c === 'L') g.lineTo(v[0], v[1]); else g.bezierCurveTo(v[0], v[1], v[2], v[3], v[4], v[5]);
  }
};

// ---------------------------------------------------------------------------
// 拉丝颗粒：横向盒式模糊后的白噪声，按设备像素平铺
// ---------------------------------------------------------------------------
let grainCanvas: HTMLCanvasElement | null = null;
function grainPattern(s: number): CanvasPattern | null {
  if (!grainCanvas) {
    const N = 768, W = 26;
    grainCanvas = makeCanvas(N, N);
    const g = grainCanvas.getContext('2d')!;
    const img = g.createImageData(N, N); const d = img.data;
    const rng = mulberry32(0x5eed); const row = new Float32Array(N);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) row[x] = rng();
      let sum = 0; for (let k = 0; k < W; k++) sum += row[k];
      for (let x = 0; x < N; x++) {
        const v = clamp01(0.66 * (sum / W) + 0.34 * row[x]);
        const o = (y * N + x) * 4; const n = Math.round(v * 255);
        d[o] = n; d[o + 1] = n; d[o + 2] = n; d[o + 3] = 255;
        sum += row[(x + W) % N] - row[x];
      }
    }
    g.putImageData(img, 0, 0);
  }
  const pattern = document.createElement('canvas').getContext('2d')!.createPattern(grainCanvas, 'repeat');
  if (pattern && 'setTransform' in pattern) pattern.setTransform(new DOMMatrix([1 / s, 0, 0, 1 / s, 0, 0]));
  return pattern;
}
function grain(coat: Coat): void {
  const p = grainPattern(coat.s);
  if (!p) return;
  for (const key of ['albedo', 'height', 'rough'] as const) {
    const g = coat.cs[key];
    g.save(); g.globalAlpha = key === 'albedo' ? 0.035 : key === 'height' ? 0.09 : 0.12; g.fillStyle = p;
    g.fillRect(0, 0, coat.w, coat.h); g.restore();
  }
}

// ---------------------------------------------------------------------------
// 文字：逐字排布实现字距；fit 给定时按总宽自适应字号，字距永不为负
// ---------------------------------------------------------------------------
interface TypeSpec { family: string; weight?: string; size?: number; cap?: number; fit?: number; track?: number; minTrack?: number }
function trackedText(g: Ctx, text: string, spec: TypeSpec, cx: number, cy: number): void {
  const chars = [...text];
  const weight = spec.weight ?? '400';
  let size = spec.size ?? (spec.cap ? spec.cap / 0.716 : 1);
  const measure = () => { g.font = `${weight} ${size.toFixed(3)}px ${spec.family}`; return chars.map(ch => g.measureText(ch).width); };
  let widths = measure();
  let track = spec.track ?? 0;
  if (spec.fit) {
    const natural = widths.reduce((a, b) => a + b, 0);
    const gaps = Math.max(1, chars.length - 1);
    const minTrack = spec.minTrack ?? 0.1;
    if ((spec.fit - natural) / gaps < minTrack) { size *= (spec.fit - minTrack * gaps) / natural; widths = measure(); }
    track = chars.length > 1 ? (spec.fit - widths.reduce((a, b) => a + b, 0)) / gaps : 0;
  }
  const total = widths.reduce((a, b) => a + b, 0) + track * Math.max(0, chars.length - 1);
  const cap = g.measureText('H').actualBoundingBoxAscent || size * 0.7;
  let x = cx - total / 2;
  g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  chars.forEach((ch, i) => { g.fillText(ch, x, cy + cap / 2); x += widths[i] + track; });
}

function roundedRect(g: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.arcTo(x + w, y, x + w, y + r, r);
  g.lineTo(x + w, y + h - r); g.arcTo(x + w, y + h, x + w - r, y + h, r);
  g.lineTo(x + r, y + h); g.arcTo(x, y + h, x, y + h - r, r);
  g.lineTo(x, y + r); g.arcTo(x, y, x + r, y, r); g.closePath();
}

// ---------------------------------------------------------------------------
// 百夫长肖像：椭圆中心为原点、y 朝上的归一化坐标（单位 = 椭圆半高）
// 侧面朝右：科林斯式头盔（帽檐 / 穹顶 / 颊甲 / 护颈）+ 马鬃羽冠 + 胸甲
// ---------------------------------------------------------------------------
const PORTRAIT_FACE: Cmd[] = [
  ['M', [0.40, 0.36]],                                                     // 发际（盔沿下）
  ['C', [0.45, 0.32, 0.47, 0.27, 0.47, 0.22]],                             // 额
  ['C', [0.47, 0.19, 0.45, 0.17, 0.44, 0.14]],                             // 鼻根
  ['C', [0.49, 0.08, 0.57, -0.01, 0.60, -0.06]],                           // 鼻梁
  ['C', [0.61, -0.09, 0.56, -0.10, 0.47, -0.10]],                          // 鼻底
  ['C', [0.48, -0.12, 0.51, -0.14, 0.51, -0.16]],                          // 上唇
  ['C', [0.50, -0.18, 0.47, -0.18, 0.46, -0.19]],                          // 口
  ['C', [0.48, -0.21, 0.51, -0.22, 0.51, -0.24]],                          // 下唇
  ['C', [0.50, -0.26, 0.47, -0.27, 0.46, -0.28]],                          // 颏唇沟
  ['C', [0.51, -0.31, 0.53, -0.35, 0.52, -0.38]],                          // 颏
  ['C', [0.50, -0.42, 0.44, -0.44, 0.40, -0.45]],                          // 颏下
  ['C', [0.32, -0.48, 0.24, -0.49, 0.16, -0.50]],                          // 颌
  ['C', [0.10, -0.51, 0.05, -0.53, 0.03, -0.58]],                          // 颌颈
  ['L', [0.05, -0.98]], ['L', [-0.31, -0.98]], ['L', [-0.26, -0.56]],      // 颈
  ['C', [-0.22, -0.55, -0.16, -0.53, -0.10, -0.53]], ['L', [0.16, -0.50]], // 颈上缘 → 颊甲下端
  ['C', [0.20, -0.38, 0.24, -0.16, 0.25, 0.04]],                           // 颊甲前缘
  ['C', [0.25, 0.16, 0.27, 0.28, 0.30, 0.34]],                             // 太阳穴
];
const PORTRAIT_HELMET: Cmd[] = [
  ['M', [0.40, 0.36]], ['L', [0.52, 0.40]],                                // 帽檐前探
  ['C', [0.50, 0.44, 0.46, 0.47, 0.40, 0.49]],                             // 檐上折回
  ['C', [0.30, 0.58, 0.16, 0.63, 0.02, 0.63]],                             // 穹顶
  ['C', [-0.18, 0.63, -0.36, 0.55, -0.45, 0.40]],                          // 后顶
  ['C', [-0.52, 0.26, -0.52, 0.06, -0.48, -0.10]],                         // 后
  ['C', [-0.46, -0.16, -0.46, -0.20, -0.46, -0.24]],
  ['C', [-0.56, -0.30, -0.60, -0.38, -0.56, -0.44]],                       // 护颈外张
  ['C', [-0.48, -0.48, -0.36, -0.48, -0.26, -0.56]],
  ['C', [-0.22, -0.55, -0.16, -0.53, -0.10, -0.53]], ['L', [0.16, -0.50]], // 与面共用下缘
  ['C', [0.20, -0.38, 0.24, -0.16, 0.25, 0.04]],
  ['C', [0.25, 0.16, 0.27, 0.28, 0.30, 0.34]],
];
const PORTRAIT_PLUME: Cmd[] = [
  ['M', [0.32, 0.50]],                                                     // 前根，藏于穹顶之下
  ['C', [0.36, 0.60, 0.34, 0.70, 0.28, 0.78]],                             // 前缘上扬
  ['C', [0.18, 0.88, 0.06, 0.92, -0.08, 0.90]],                            // 冠顶
  ['C', [-0.26, 0.88, -0.46, 0.78, -0.58, 0.64]],                          // 后缘下垂
  ['C', [-0.61, 0.60, -0.60, 0.56, -0.56, 0.56]],                          // 尾尖
  ['C', [-0.46, 0.58, -0.36, 0.62, -0.24, 0.65]],                          // 内缘回程
  ['C', [-0.08, 0.68, 0.10, 0.66, 0.22, 0.60]],
  ['C', [0.27, 0.57, 0.30, 0.54, 0.32, 0.50]],
];

/** 在 (cx, cy) 画一枚椭圆肖像，椭圆半宽 rx、半高 ry（毫米） */
function drawPortrait(coat: Coat, cx: number, cy: number, rx: number, ry: number): void {
  const withFrame = (fn: (g: Ctx) => void) => (g: Ctx) => { g.save(); g.translate(cx, cy); g.scale(ry * 0.97, -ry * 0.97); fn(g); g.restore(); };
  const fill = (layers: Array<[LayerKey, StyleFn]>, cmds: Cmd[]) => coat.paint(layers, withFrame((g) => path(g, cmds)));
  const etch = (cmds: Cmd[], alpha: number, w: number) => coat.paint(etchInk(alpha), withFrame((g) => path(g, cmds)), w);
  const dot = (x: number, y: number, r: number, alpha = 1) => coat.paint([['albedo', `rgba(22,22,25,${alpha})`]], withFrame((g) => { g.moveTo(x + r, y); g.arc(x, y, r, 0, Math.PI * 2); }));

  // 羽冠（先画，根部被穹顶压住）→ 头盔 → 面
  fill(silverLayers(cx, cy - ry, cx, cy + ry, '#e2e5e9', '#b7bcc2'), PORTRAIT_PLUME);
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const sx = 0.31 - 0.05 * t, sy = 0.54 + 0.02 * (1 - t);
    const ex = -0.57 + 0.14 * t, ey = 0.585 + 0.24 * t;
    etch([['M', [sx, sy]], ['C', [sx + 0.02, 0.68 + 0.16 * (1 - t), ex + 0.22 - 0.08 * t, ey + 0.14 - 0.04 * t, ex, ey]]], 0.5, 0.011);
  }
  fill(silverLayers(cx - rx, cy + ry, cx + rx, cy - ry, '#cfd3d8', '#9ea3a9'), PORTRAIT_HELMET);
  fill(silverLayers(cx - rx, cy - ry, cx + rx, cy + ry, '#eceef1', '#c2c6cb'), PORTRAIT_FACE);

  // 头盔：冠座、檐线、穹顶弧线、颊甲分界、护颈上缘、铆钉
  etch([['M', [0.36, 0.46]], ['C', [0.28, 0.53, 0.15, 0.58, 0.02, 0.58]], ['C', [-0.16, 0.58, -0.32, 0.51, -0.41, 0.38]]], 0.55, 0.02);
  etch([['M', [0.42, 0.46]], ['C', [0.36, 0.44, 0.31, 0.43, 0.28, 0.42]]], 0.5, 0.014);
  etch([['M', [0.26, 0.46]], ['C', [0.18, 0.52, 0.06, 0.55, -0.04, 0.55]], ['C', [-0.18, 0.54, -0.30, 0.47, -0.37, 0.36]], ['C', [-0.42, 0.24, -0.42, 0.08, -0.38, -0.06]]], 0.35, 0.011);
  etch([['M', [0.04, 0.40]], ['C', [0.00, 0.15, -0.04, -0.15, -0.08, -0.50]]], 0.55, 0.014);
  etch([['M', [-0.47, -0.18]], ['C', [-0.40, -0.26, -0.28, -0.36, -0.14, -0.50]]], 0.5, 0.013);
  etch([['M', [-0.48, -0.08]], ['C', [-0.40, -0.14, -0.30, -0.18, -0.20, -0.20]]], 0.28, 0.011);
  for (const [x, y] of [[0.33, 0.43], [0.19, 0.50], [0.03, 0.53], [-0.14, 0.51]]) dot(x, y, 0.012, 0.6);

  // 面部：眼、眉、鼻孔、口、颊与颌的阴影、颈与胸甲
  coat.paint([['albedo', '#1c1c1f']], withFrame((g) => path(g, [['M', [0.29, 0.12]], ['C', [0.33, 0.15, 0.40, 0.15, 0.44, 0.11]], ['C', [0.40, 0.09, 0.33, 0.09, 0.29, 0.12]]])));
  etch([['M', [0.27, 0.19]], ['C', [0.33, 0.21, 0.41, 0.20, 0.45, 0.17]]], 0.85, 0.016);
  etch([['M', [0.30, 0.06]], ['C', [0.34, 0.04, 0.38, 0.03, 0.41, 0.03]]], 0.22, 0.01);
  dot(0.50, -0.075, 0.012, 0.9);
  etch([['M', [0.46, -0.19]], ['C', [0.43, -0.18, 0.40, -0.18, 0.37, -0.17]]], 0.65, 0.013);
  etch([['M', [0.30, -0.10]], ['C', [0.33, -0.12, 0.36, -0.14, 0.39, -0.15]]], 0.22, 0.01);
  etch([['M', [0.40, -0.42]], ['C', [0.32, -0.45, 0.24, -0.46, 0.17, -0.47]]], 0.3, 0.011);
  etch([['M', [0.36, -0.38]], ['C', [0.30, -0.40, 0.24, -0.41, 0.19, -0.42]]], 0.22, 0.011);
  etch([['M', [0.03, -0.58]], ['C', [-0.06, -0.56, -0.16, -0.55, -0.24, -0.54]]], 0.6, 0.015);
  etch([['M', [0.04, -0.60]], ['C', [0.00, -0.72, -0.04, -0.84, -0.06, -0.97]]], 0.3, 0.011);
  etch([['M', [-0.30, -0.82]], ['C', [-0.16, -0.88, 0.00, -0.90, 0.05, -0.86]]], 0.7, 0.015);
  etch([['M', [-0.31, -0.90]], ['C', [-0.16, -0.95, 0.00, -0.97, 0.05, -0.93]]], 0.4, 0.011);

  // 圆环：外粗内细（渐变须在平移前求值，否则坐标被带偏）
  for (const [key, style] of silverLayers(cx, cy - ry, cx, cy + ry)) {
    const g = coat.cs[key];
    const s = typeof style === 'function' ? style(g) : style;
    g.save(); g.translate(cx, cy); g.strokeStyle = s;
    g.lineWidth = 0.5; g.beginPath(); g.ellipse(0, 0, rx - 0.3, ry - 0.3, 0, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 0.14; g.beginPath(); g.ellipse(0, 0, rx - 0.78, ry - 0.78, 0, 0, Math.PI * 2); g.stroke();
    g.restore();
  }
}

// ---------------------------------------------------------------------------
// 藤蔓：叶 / 茎 / 花
// ---------------------------------------------------------------------------
const LEAF_SEGMENTS = 22;
/** 叶片半宽剖面：f(s) 在 s≈0.45 处取最大值 0.462 */
const leafHalfWidth = (s: number, W: number) => (W / 2) * (Math.pow(s, 0.5) * Math.pow(1 - s, 0.62)) / 0.462 * (1 + 0.07 * Math.sin(s * Math.PI * 11));
const leafCenter = (s: number, leaf: Leaf) => leaf.curl * s * s;

function leafTransform(g: Ctx, leaf: Leaf): void { g.translate(leaf.x, leaf.y); g.rotate(leaf.angle); }
/** 锯齿叶形：两侧各采样 LEAF_SEGMENTS 点，叶尖略弯 */
function leafOutline(g: Ctx, leaf: Leaf): void {
  const L = leaf.length;
  g.save(); leafTransform(g, leaf);
  g.moveTo(0, 0);
  for (let i = 1; i <= LEAF_SEGMENTS; i++) { const s = i / LEAF_SEGMENTS; g.lineTo(L * s, leafCenter(s, leaf) - leafHalfWidth(s, leaf.width)); }
  for (let i = LEAF_SEGMENTS - 1; i >= 1; i--) { const s = i / LEAF_SEGMENTS; g.lineTo(L * s, leafCenter(s, leaf) + leafHalfWidth(s, leaf.width)); }
  g.closePath(); g.restore();
}
/** 叶片一侧（−y 侧受光，+y 侧背光） */
function leafHalf(g: Ctx, leaf: Leaf, side: -1 | 1): void {
  const L = leaf.length;
  g.save(); leafTransform(g, leaf);
  g.moveTo(0, 0);
  for (let i = 1; i <= LEAF_SEGMENTS; i++) { const s = i / LEAF_SEGMENTS; g.lineTo(L * s, leafCenter(s, leaf) + side * leafHalfWidth(s, leaf.width)); }
  for (let i = LEAF_SEGMENTS; i >= 0; i--) { const s = i / LEAF_SEGMENTS; g.lineTo(L * s, leafCenter(s, leaf)); }
  g.closePath(); g.restore();
}
function leafFill(leaf: Leaf): (g: Ctx) => CanvasGradient {
  const t = leaf.tone, h = leaf.hue;
  let r = 30 + 98 * t, gg = 58 + 118 * t, b = 32 + 40 * t;
  if (h > 0) { r += 30 * h * (1 - t * 0.5); gg += 14 * h; b -= 12 * h; }
  else { r -= 18 * -h; b += 36 * -h * (1 - t); }
  const c = (k: number) => `rgb(${Math.min(255, r * k) | 0},${Math.min(255, gg * k) | 0},${Math.min(255, b * k) | 0})`;
  const tip = leafTip(leaf);
  return (g: Ctx) => {
    const gr = g.createLinearGradient(leaf.x, leaf.y, tip.x, tip.y);
    gr.addColorStop(0, c(0.42)); gr.addColorStop(0.55, c(1)); gr.addColorStop(0.9, c(1.2)); gr.addColorStop(1, c(1.05));
    return gr;
  };
}
function drawLeaf(coat: Coat, leaf: Leaf): void {
  const L = leaf.length, W = leaf.width;
  const fill = leafFill(leaf);
  const inLeaf = (fn: (g: Ctx) => void) => (g: Ctx) => { g.save(); leafTransform(g, leaf); fn(g); g.restore(); };
  const midrib = (g: Ctx) => { g.moveTo(0, 0); for (let i = 1; i <= 8; i++) { const s = i / 8; g.lineTo(L * s, leafCenter(s, leaf)); } };
  coat.paint([['albedo', fill], ['height', gray(0.512)], ['rough', gray(0.52 + leaf.tone * 0.1)], ['metal', gray(0.25)]], (g) => leafOutline(g, leaf));
  coat.paint([['albedo', 'rgba(4,14,8,0.2)']], (g) => leafHalf(g, leaf, 1));                 // 背光半侧
  coat.paint([['albedo', 'rgba(6,18,10,0.42)']], (g) => leafOutline(g, leaf), 0.07);          // 叶缘
  coat.paint([['albedo', 'rgba(205,232,160,0.32)'], ['height', gray(0.535)]], inLeaf(midrib), 0.06);
  for (let i = 1; i <= 4; i++) {
    const s = 0.12 + i * 0.17, x = L * s, y = leafCenter(s, leaf), half = leafHalfWidth(s, leaf.width);
    for (const side of [-1, 1] as const) {
      coat.paint([['albedo', 'rgba(200,230,160,0.17)'], ['height', gray(0.522)]], inLeaf((g) => { g.moveTo(x, y); g.quadraticCurveTo(x + L * 0.07, y + side * half * 0.5, x + L * 0.13, y + side * half * 0.86); }), 0.03);
    }
  }
  coat.paint([['albedo', 'rgba(255,255,255,0.12)']], inLeaf((g) => { g.moveTo(L * 0.12, -W * 0.12); g.quadraticCurveTo(L * 0.45, -W * 0.34, L * 0.78, leaf.curl * 0.6 - W * 0.08); }), 0.1);
}
function drawVine(coat: Coat, vine: Vine): void {
  coat.paint([['albedo', 'rgba(58,78,40,0.95)'], ['height', gray(0.512)], ['rough', gray(0.6)], ['metal', gray(0.25)]],
    (g) => { g.moveTo(vine.ax, vine.ay); g.quadraticCurveTo(vine.cx, vine.cy, vine.bx, vine.by); }, vine.width);
}
function drawFlower(coat: Coat, f: Flower): void {
  const petal = (g: Ctx, a: number, dist: number, pr: number, py: number) => { g.save(); g.translate(f.x + Math.cos(a) * dist, f.y + Math.sin(a) * dist); g.rotate(a); g.beginPath(); g.ellipse(0, 0, pr, py, 0, 0, Math.PI * 2); g.restore(); };
  const paint = (style: StyleFn, fn: (g: Ctx) => void) => coat.paint([['albedo', style], ['height', gray(0.525)], ['rough', gray(0.48)], ['metal', gray(0.2)]], fn);
  const radial = (inner: string, outer: string) => (g: Ctx) => { const gr = g.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r * 1.7); gr.addColorStop(0, inner); gr.addColorStop(1, outer); return gr; };
  if (f.kind === 'blue' || f.kind === 'yellow') {
    const n = f.kind === 'blue' ? 5 : 4;
    for (let i = 0; i < n; i++) {
      const a = f.rot + (i / n) * Math.PI * 2;
      paint(f.kind === 'blue' ? radial('#a6c8f0', '#4f80bf') : radial('#f6e28a', '#c99a2e'), (g) => petal(g, a, f.r * 0.58, f.r * 0.64, f.r * 0.42));
    }
    paint(f.kind === 'blue' ? '#f0dc78' : '#a86c1f', (g) => { g.moveTo(f.x + f.r * 0.2, f.y); g.arc(f.x, f.y, f.r * 0.2, 0, Math.PI * 2); });
    return;
  }
  // 玫瑰：三层花瓣由外向内，逐层加深
  for (let i = 0; i < 6; i++) paint(radial('#fbf5f1', '#e6cdc6'), (g) => petal(g, f.rot + (i / 6) * Math.PI * 2, f.r * 0.56, f.r * 0.5, f.r * 0.38));
  for (let i = 0; i < 5; i++) paint(radial('#f6e6e2', '#dcb0ab'), (g) => petal(g, f.rot + 0.35 + (i / 5) * Math.PI * 2, f.r * 0.3, f.r * 0.34, f.r * 0.27));
  for (let i = 0; i < 3; i++) paint(radial('#f0d3cf', '#c9918c'), (g) => petal(g, f.rot + 0.9 + (i / 3) * Math.PI * 2, f.r * 0.14, f.r * 0.2, f.r * 0.17));
  paint('#b97f7a', (g) => { g.moveTo(f.x + f.r * 0.1, f.y); g.arc(f.x, f.y, f.r * 0.1, 0, Math.PI * 2); });
}
function drawBotany(coat: Coat, seed: number, face: 'front' | 'back'): void {
  const b = generateBotany(seed, face);
  for (const vine of b.vines) drawVine(coat, vine);
  for (const leaf of b.leaves) drawLeaf(coat, leaf);
  for (const flower of b.flowers) drawFlower(coat, flower);
}

// ---------------------------------------------------------------------------
// 正面
// ---------------------------------------------------------------------------
function baseCoat(w: number, h: number, s: number): Coat {
  const coat = new Coat(w, h, s);
  for (const key of ['albedo', 'height', 'rough', 'metal'] as const) coat.fillAll(key, BODY[key]);
  grain(coat);
  return coat;
}

export function paintFront(s: number): TextureSet {
  const coat = baseCoat(CARD.w, CARD.h, s);
  const { cx, cy, width } = LAYOUT.wordmark;

  // AMERICAN EXPRESS：银色字标，按版面宽度自适应字号
  coat.paint(silverLayers(cx, cy - 3, cx, cy + 3, '#eef0f2', '#b4b8be'),
    (g) => trackedText(g, 'AMERICAN EXPRESS', { family: SANS, weight: '700', cap: 3.8, fit: width, minTrack: 0.24 }, cx, cy));

  drawBotany(coat, 20240607, 'front');
  drawPortrait(coat, LAYOUT.portrait.cx, LAYOUT.portrait.cy, LAYOUT.portrait.rx, LAYOUT.portrait.ry);

  // MEMBER SINCE 绶带：主带 + 两侧燕尾 + 折角
  const r = LAYOUT.ribbon, x0 = r.cx - r.w / 2, x1 = r.cx + r.w / 2, y0 = r.cy - r.h / 2, y1 = r.cy + r.h / 2;
  const tail = 1.5, fold = 0.75;
  coat.paint(silverLayers(r.cx, y0, r.cx, y1, '#c9cdd2', '#9da2a8'), (g) => {
    g.moveTo(x0 - tail, y0 + fold); g.lineTo(x0 - tail * 0.55, r.cy); g.lineTo(x0 - tail, y1 - fold);
    g.lineTo(x0, y1 - fold); g.lineTo(x0, y0 + fold); g.closePath();
    g.moveTo(x1 + tail, y0 + fold); g.lineTo(x1 + tail * 0.55, r.cy); g.lineTo(x1 + tail, y1 - fold);
    g.lineTo(x1, y1 - fold); g.lineTo(x1, y0 + fold); g.closePath();
  });
  coat.paint(silverLayers(r.cx, y0, r.cx, y1, '#eceef1', '#b6bac0'), (g) => roundedRect(g, x0, y0, r.w, r.h, 0.2));
  coat.paint([['albedo', 'rgba(20,20,23,0.5)']], (g) => { g.moveTo(x0, y0); g.lineTo(x0 + 0.45, y0 + fold); g.lineTo(x0, y0 + fold); g.closePath(); g.moveTo(x1, y1); g.lineTo(x1 - 0.45, y1 - fold); g.lineTo(x1, y1 - fold); g.closePath(); });
  coat.paint([['albedo', '#17171a'], ['rough', gray(0.45)]], (g) => trackedText(g, 'MEMBER SINCE', { family: SERIF, weight: '600', cap: 1.5, track: 0.14, fit: r.w - 1.5, minTrack: 0.06 }, r.cx, r.cy - 0.05));

  // 入会年份
  const since = LAYOUT.since;
  coat.paint(silverLayers(since.cx, since.cy - since.cap, since.cx, since.cy + since.cap, '#f0f2f4', '#b9bdc3'),
    (g) => trackedText(g, '24', { family: SERIF, weight: '600', cap: since.cap, track: 0.3 }, since.cx, since.cy));

  // 芯片凹槽：略深略糙的一圈
  const m = 0.38;
  const recess = (g: Ctx) => roundedRect(g, CHIP.x - m, CHIP.y - m, CHIP.w + m * 2, CHIP.h + m * 2, CHIP.r + m);
  coat.paint([['height', (g) => { const gr = g.createLinearGradient(0, CHIP.y - m, 0, CHIP.y + CHIP.h + m); gr.addColorStop(0, gray(0.44)); gr.addColorStop(1, gray(0.47)); return gr; }], ['rough', gray(0.56)]], recess);
  coat.paint([['albedo', '#0c0c0d']], recess);

  return finish(coat, 2.2);
}

// ---------------------------------------------------------------------------
// 背面
// ---------------------------------------------------------------------------
export function paintBack(s: number): TextureSet {
  const coat = baseCoat(CARD.w, CARD.h, s);
  const st = BACK.stripe;

  // 磁条：略亮的深灰，横向磁粉纹
  coat.paint([['albedo', (g) => { const gr = g.createLinearGradient(0, st.y, 0, st.y + st.h); gr.addColorStop(0, '#343438'); gr.addColorStop(1, '#26262a'); return gr; }], ['height', gray(0.53)], ['rough', gray(0.34)], ['metal', gray(0.25)]],
    (g) => g.rect(st.x, st.y, st.w, st.h));
  const rng = mulberry32(99);
  for (let i = 0; i < 420; i++) {
    const y = st.y + 0.4 + rng() * (st.h - 0.8), x = rng() * st.w, len = 4 + rng() * 30;
    coat.paint([['albedo', rng() < 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.12)']], (g) => { g.moveTo(x, y); g.lineTo(x + len, y + (rng() - 0.5) * 0.1); }, 0.06);
  }

  // 条款小字
  const p = BACK.print;
  const ink: Array<[LayerKey, StyleFn]> = [['albedo', '#8f9297'], ['height', gray(0.52)], ['rough', gray(0.42)], ['metal', gray(0.6)]];
  const lines = [
    'THIS CARD IS THE PROPERTY OF THE ISSUER AND MUST BE RETURNED UPON REQUEST.',
    'USE OF THIS CARD CONSTITUTES ACCEPTANCE OF THE CARDMEMBER AGREEMENT.',
    'IF FOUND, PLEASE RETURN TO THE ISSUER.   © MMXXIV',
  ];
  lines.forEach((text, i) => coat.paint(ink, (g) => trackedText(g, text, { family: SANS, weight: '500', cap: p.cap, track: 0.07, minTrack: 0.07, fit: 74 }, p.x + 37, p.y + i * p.lead + p.cap / 2)));

  // 签名条：深灰斜纹 + 银色签名
  const sg = BACK.signature;
  coat.paint([['albedo', '#2b2b2e'], ['height', gray(0.515)], ['rough', gray(0.5)], ['metal', gray(0.2)]], (g) => roundedRect(g, sg.x, sg.y, sg.w, sg.h, 0.5));
  for (let x = sg.x - sg.h; x < sg.x + sg.w; x += 0.55) {
    coat.paint([['albedo', 'rgba(255,255,255,0.05)']], (g) => { g.moveTo(x, sg.y + sg.h); g.lineTo(x + sg.h, sg.y); }, 0.12);
  }
  const sr = mulberry32(7);
  let px = sg.x + 2.2, py = sg.y + 4.3;
  coat.paint(silverLayers(sg.x, sg.y, sg.x, sg.y + sg.h), (g) => {
    g.moveTo(px, py);
    for (let i = 0; i < 7; i++) {
      const nx = px + 1.6 + sr() * 1.4, ny = sg.y + 1.6 + sr() * 3.6;
      g.bezierCurveTo(px + (sr() - 0.3) * 2, py - 2.4 * sr(), nx - 1.2, ny + 2.6 * sr(), nx, ny);
      px = nx; py = ny;
    }
  }, 0.24);

  // CVV 面板：小椭圆肖像 + 三位数字
  const cv = BACK.cvv;
  coat.paint(silverLayers(cv.x, cv.y, cv.x, cv.y + cv.h, '#e3e5e8', '#bfc3c8'), (g) => roundedRect(g, cv.x, cv.y, cv.w, cv.h, 0.5));
  drawPortrait(coat, cv.x + cv.w / 2, cv.y + 2.55, 1.55, 1.85);
  coat.paint([['albedo', '#1a1a1d'], ['rough', gray(0.42)]], (g) => trackedText(g, '724', { family: '"SF Mono", Menlo, monospace', weight: '500', cap: 1.9, track: 0.3 }, cv.x + cv.w / 2, cv.y + 5.75));

  // 右下角：入会年份
  const bs = BACK.since;
  coat.paint(silverLayers(bs.x - 14, bs.y - bs.cap, bs.x, bs.y + bs.cap, '#dfe1e4', '#aeb2b7'),
    (g) => { g.font = `600 ${(bs.cap / 0.716).toFixed(3)}px ${SANS}`; g.textAlign = 'right'; g.textBaseline = 'middle'; g.fillText('MEMBER SINCE 24', bs.x, bs.y); });

  drawBotany(coat, 19840229, 'back');
  return finish(coat, 2.2);
}

// ---------------------------------------------------------------------------
// 芯片
// ---------------------------------------------------------------------------
export function paintChip(s: number): TextureSet {
  const coat = new Coat(CHIP.w, CHIP.h, s);
  const { w, h } = CHIP;
  coat.fillAll('albedo', (() => { const g = coat.cs.albedo; const gr = g.createRadialGradient(w * 0.45, h * 0.4, 0.5, w * 0.5, h * 0.5, h * 0.78); gr.addColorStop(0, '#e2c684'); gr.addColorStop(0.6, '#cfae68'); gr.addColorStop(1, '#b08e4c'); return gr; })());
  coat.fillAll('height', gray(0.6)); coat.fillAll('rough', gray(0.24)); coat.fillAll('metal', gray(1));
  // 触点微纹
  const rng = mulberry32(31);
  for (let i = 0; i < 160; i++) {
    const y = rng() * h;
    coat.paint([['albedo', rng() < 0.5 ? 'rgba(255,245,210,0.07)' : 'rgba(70,50,20,0.07)']], (g) => { g.moveTo(0, y); g.lineTo(w, y + (rng() - 0.5) * 0.1); }, 0.05);
  }
  // 分隔线：中央竖线，左右各两条横线错位，外框内缩
  const inset = 0.7, lines: Array<[number, number, number, number]> = [
    [w / 2, inset, w / 2, h - inset],
    [inset, h * 0.36, w / 2, h * 0.36], [inset, h * 0.70, w / 2, h * 0.70],
    [w / 2, h * 0.44, w - inset, h * 0.44], [w / 2, h * 0.76, w - inset, h * 0.76],
  ];
  const line = (g: Ctx) => { for (const [a, b, c, d] of lines) { g.moveTo(a, b); g.lineTo(c, d); } };
  const border = (g: Ctx) => roundedRect(g, inset, inset, w - inset * 2, h - inset * 2, 0.7);
  coat.paint([['height', gray(0.36)], ['rough', gray(0.55)]], line, 0.3);
  coat.paint([['height', gray(0.36)], ['rough', gray(0.55)]], border, 0.26);
  // 先铺一线浅金再压深线，触点边缘便有浮雕感
  coat.paint([['albedo', 'rgba(255,238,190,0.24)']], line, 0.46);
  coat.paint([['albedo', 'rgba(255,238,190,0.24)']], border, 0.42);
  coat.paint([['albedo', 'rgba(92,70,30,0.9)']], line, 0.2);
  coat.paint([['albedo', 'rgba(92,70,30,0.85)']], border, 0.18);
  return finish(coat, 2.6);
}

// ---------------------------------------------------------------------------
// 高度 → 法线（Sobel；画布 y 向下而贴图 v 向上，故绿通道取 +dy）
// ---------------------------------------------------------------------------
export function heightToNormal(height: HTMLCanvasElement, strength = 2): HTMLCanvasElement {
  const w = height.width, h = height.height;
  const src = height.getContext('2d')!.getImageData(0, 0, w, h).data;
  const out = makeCanvas(w, h);
  const g = out.getContext('2d')!;
  const img = g.createImageData(w, h); const d = img.data;
  const at = (x: number, y: number) => src[(Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))) * 4];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
      const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
      let nx = -dx * strength, ny = dy * strength, nz = 255;
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz); nx *= inv; ny *= inv; nz *= inv;
      const o = (y * w + x) * 4;
      d[o] = (nx * 0.5 + 0.5) * 255; d[o + 1] = (ny * 0.5 + 0.5) * 255; d[o + 2] = (nz * 0.5 + 0.5) * 255; d[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return out;
}

/** 介质反射强弱：从金属度图派生——卡身（金属度 0）全额，颜料与油墨（金属度 ≥ 0.2）压到三成 */
function specularFromMetal(metal: HTMLCanvasElement): HTMLCanvasElement {
  const w = metal.width, h = metal.height;
  const src = metal.getContext('2d')!.getImageData(0, 0, w, h).data;
  const out = makeCanvas(w, h);
  const img = grayImage(w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.round((1 - smoothstep(0.08, 0.22, src[i] / 255)) * 255);
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
  }
  out.getContext('2d')!.putImageData(img, 0, 0);
  return out;
}

function flatCanvas(w: number, h: number, value: number): HTMLCanvasElement {
  const out = makeCanvas(w, h);
  const g = out.getContext('2d')!;
  g.fillStyle = `rgb(${value},${value},${value})`;
  g.fillRect(0, 0, w, h);
  return out;
}

function finish(coat: Coat, strength: number): TextureSet {
  const metal = coat.canvas('metal');
  return {
    albedo: coat.canvas('albedo'), normal: heightToNormal(coat.canvas('height'), strength),
    rough: coat.canvas('rough'), metal, specular: specularFromMetal(metal),
  };
}

// ---------------------------------------------------------------------------
// 实拍原图 → 卡面：albedo 逐像素取自透视校正图，其余三张按像素分类派生
// ---------------------------------------------------------------------------
const smoothstep = (a: number, b: number, v: number) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const grayImage = (w: number, h: number) => makeCanvas(w, h).getContext('2d')!.createImageData(w, h);

/** 缩小再放大：一个廉价的大半径模糊 */
function softBlur(canvas: HTMLCanvasElement, factor: number): HTMLCanvasElement {
  const w = canvas.width, h = canvas.height;
  const small = makeCanvas(Math.max(1, Math.round(w / factor)), Math.max(1, Math.round(h / factor)));
  const sg = small.getContext('2d')!; sg.imageSmoothingEnabled = true; sg.imageSmoothingQuality = 'high';
  sg.drawImage(canvas, 0, 0, small.width, small.height);
  const out = makeCanvas(w, h);
  const og = out.getContext('2d')!; og.imageSmoothingEnabled = true; og.imageSmoothingQuality = 'high';
  og.drawImage(small, 0, 0, w, h);
  return out;
}

/** 高通：减去大半径模糊，只留下刻线、字缘、叶脉这类细节的起伏 */
function highPass(lum: HTMLCanvasElement, low: HTMLCanvasElement, gain: number): HTMLCanvasElement {
  const w = lum.width, h = lum.height;
  const a = lum.getContext('2d')!.getImageData(0, 0, w, h).data, b = low.getContext('2d')!.getImageData(0, 0, w, h).data;
  const out = makeCanvas(w, h); const g = out.getContext('2d')!; const img = grayImage(w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.max(0, Math.min(255, Math.round(128 + (a[i] - b[i]) * gain)));
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return out;
}

/** 把校正图缩到指定宽度（不超过原宽），读回像素：派生图不必跟着 albedo 的高分辨率跑 */
function scaledPixels(img: HTMLImageElement, width: number): { w: number; h: number; data: Uint8ClampedArray; canvas: HTMLCanvasElement } {
  const k = Math.min(1, width / img.naturalWidth);
  const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
  const canvas = makeCanvas(w, h);
  const g = canvas.getContext('2d')!;
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, w, h);
  return { w, h, data: g.getImageData(0, 0, w, h).data, canvas };
}

/**
 * 正面：albedo 每个像素都来自校正图。
 * 金属度 / 粗糙度按「彩色颜料（藤蔓与花）/ 银色油墨（字标与肖像）/ 钛黑卡身」分类，
 * 法线取亮度高通，让刻线与叶脉在光下有细微起伏。
 * 这几张派生图用不上 albedo 那么高的分辨率（也省得逐像素分类上百万个点）：
 * normalWidth 默认 2x 档的宽度，mrWidth 默认 1x 档的宽度。
 */
export function paintFrontFromPhoto(img: HTMLImageElement, opts: { normalWidth?: number; mrWidth?: number } = {}): TextureSet {
  const w = img.naturalWidth, h = img.naturalHeight;
  const albedo = makeCanvas(w, h);
  albedo.getContext('2d')!.drawImage(img, 0, 0);

  // 金属度 / 粗糙度：低分辨率上分类，GPU 线性过滤自然过渡，也不会把噪点分类成闪点
  const mr = scaledPixels(img, opts.mrWidth ?? TEXTURE_BASE_W);
  const mw = mr.w, mh = mr.h, data = mr.data;
  const metal = grayImage(mw, mh), rough = grayImage(mw, mh), spec = grayImage(mw, mh);
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const sat = mx > 0 ? (mx - mn) / mx : 0;
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    const paint = smoothstep(0.22, 0.45, sat) * smoothstep(14, 44, l);
    const ink = (1 - paint) * smoothstep(40, 110, l);
    // 金属度只留给油墨与颜料；黑卡身是介质，反射由 specular 那张图决定
    const m = Math.round((0.25 * paint + 0.4 * ink) * 255);
    const sp = Math.round((1 - 0.7 * paint - 0.6 * ink) * 255);
    const ro = Math.round((0.24 + 0.2 * paint) * 255);   // 卡身是漆面：反射收得拢，亮线以外落回黑
    metal.data[i] = metal.data[i + 1] = metal.data[i + 2] = m; metal.data[i + 3] = 255;
    spec.data[i] = spec.data[i + 1] = spec.data[i + 2] = sp; spec.data[i + 3] = 255;
    rough.data[i] = rough.data[i + 1] = rough.data[i + 2] = ro; rough.data[i + 3] = 255;
  }
  const metalCanvas = makeCanvas(mw, mh), roughCanvas = makeCanvas(mw, mh), specCanvas = makeCanvas(mw, mh);
  metalCanvas.getContext('2d')!.putImageData(metal, 0, 0);
  roughCanvas.getContext('2d')!.putImageData(rough, 0, 0);
  specCanvas.getContext('2d')!.putImageData(spec, 0, 0);

  // 法线：亮度高通。模糊半径按毫米定（约 0.5mm），换档位时起伏的粗细不变
  const nw = opts.normalWidth ?? TEXTURE_BASE_W * 2;
  const nm = scaledPixels(img, nw);
  const lumCanvas = makeCanvas(nm.w, nm.h);
  const lum = grayImage(nm.w, nm.h);
  for (let i = 0; i < nm.data.length; i += 4) {
    lum.data[i] = lum.data[i + 1] = lum.data[i + 2] = Math.round(0.299 * nm.data[i] + 0.587 * nm.data[i + 1] + 0.114 * nm.data[i + 2]); lum.data[i + 3] = 255;
  }
  lumCanvas.getContext('2d')!.putImageData(lum, 0, 0);
  const radius = Math.max(2, (0.48 * nm.w) / CARD.w);
  const low = softBlur(lumCanvas, radius), relief = highPass(lumCanvas, low, 1.5);
  // 浮雕只属于油墨与颜料：黑卡身是平的。照片里的颗粒若也变成起伏，大片反光映上去就是一层磨砂
  const rd = relief.getContext('2d')!.getImageData(0, 0, nm.w, nm.h), ld = low.getContext('2d')!.getImageData(0, 0, nm.w, nm.h).data;
  for (let i = 0; i < rd.data.length; i += 4) {
    const k = 0.12 + 0.88 * smoothstep(0.07, 0.24, ld[i] / 255);
    rd.data[i] = rd.data[i + 1] = rd.data[i + 2] = Math.round(128 + (rd.data[i] - 128) * k);
  }
  relief.getContext('2d')!.putImageData(rd, 0, 0);
  return { albedo, normal: heightToNormal(relief, 0.7), rough: roughCanvas, metal: metalCanvas, specular: specCanvas };
}

const toSrgb = (v: number) => { const c = clamp01(v); return Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)); };
const CHIP_GOLD = [1, 0.78, 0.38];   // 金的反射率（线性）：金的颜色来自它反射的光，不是颜料

/**
 * 芯片：触点的分区、刻线与亮边来自校正图，颜色换成金的反射率。
 * 照片里的金是当时的室内光照出来的，又暗又褐——暗影棚里原样贴上去就是一块黑。
 * 所以把照片的大尺度明暗（那是在记录光照）除掉，只留下比它细的起伏（刻线、分区边、磨损），乘到金色上；
 * 芯片亮不亮交给影棚：默认机位，它照见的正是那块地面反光板。
 */
export function paintChipFromPhoto(img: HTMLImageElement): TextureSet {
  const s = img.naturalWidth / CARD.w;
  const fp = chipFootprint();
  const w = Math.round(fp.w * s), h = Math.round(fp.h * s);
  const albedo = makeCanvas(w, h);
  const ag = albedo.getContext('2d')!;
  ag.imageSmoothingEnabled = true; ag.imageSmoothingQuality = 'high';
  // 照片里芯片的包围盒铺满整个 3D 芯片面（含 pad）：面外不留黑边，放大 3% 肉眼不可辨
  ag.drawImage(img, CHIP.x * s, CHIP.y * s, CHIP.w * s, CHIP.h * s, 0, 0, w, h);
  const data = ag.getImageData(0, 0, w, h).data;
  const low = softBlur(albedo, 1.5 * s);   // 大尺度明暗：约 1.5mm 一格
  const ld = low.getContext('2d')!.getImageData(0, 0, w, h).data;
  const out = grayImage(w, h), metal = grayImage(w, h), rough = grayImage(w, h), lum = grayImage(w, h);
  for (let i = 0; i < data.length; i += 4) {
    const l = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const b = 0.299 * ld[i] + 0.587 * ld[i + 1] + 0.114 * ld[i + 2];
    // 相对明暗：比四周亮的是凸起的棱与反光的触点面，暗的是刻线。夹在 0.35–1.3，照片里的脏点不至于变成深沟
    const rel = Math.pow(Math.min(1.3, Math.max(0.35, (l + 4) / (b + 4))), 0.8);
    out.data[i] = toSrgb(CHIP_GOLD[0] * rel); out.data[i + 1] = toSrgb(CHIP_GOLD[1] * rel); out.data[i + 2] = toSrgb(CHIP_GOLD[2] * rel); out.data[i + 3] = 255;
    // 触点面是抛光的（糙度低），刻线里更糙
    const ro = 0.2 + 0.14 * (1 - smoothstep(0.7, 1.0, rel));
    metal.data[i] = metal.data[i + 1] = metal.data[i + 2] = 255; metal.data[i + 3] = 255;
    rough.data[i] = rough.data[i + 1] = rough.data[i + 2] = Math.round(ro * 255); rough.data[i + 3] = 255;
    lum.data[i] = lum.data[i + 1] = lum.data[i + 2] = Math.round(l); lum.data[i + 3] = 255;
  }
  albedo.getContext('2d')!.putImageData(out, 0, 0);
  const metalCanvas = makeCanvas(w, h), roughCanvas = makeCanvas(w, h), lumCanvas = makeCanvas(w, h);
  metalCanvas.getContext('2d')!.putImageData(metal, 0, 0);
  roughCanvas.getContext('2d')!.putImageData(rough, 0, 0);
  lumCanvas.getContext('2d')!.putImageData(lum, 0, 0);
  return { albedo, normal: heightToNormal(softBlur(lumCanvas, 2), 0.7), rough: roughCanvas, metal: metalCanvas, specular: flatCanvas(w, h, 255) };
}

/** 预载卡片用字（Noto Serif SC 由页面加载；超时则回退系统衬线） */
export async function loadCardFonts(): Promise<void> {
  if (!('fonts' in document)) return;
  const wants = ['600 40px "Noto Serif SC"', '700 40px "Helvetica Neue"', '700 40px Helvetica', '700 40px Arial', '500 40px Menlo'];
  const timeout = new Promise<void>((resolve) => setTimeout(resolve, 1800));
  await Promise.race([Promise.all(wants.map(f => document.fonts.load(f).catch(() => []))), timeout]);
}
