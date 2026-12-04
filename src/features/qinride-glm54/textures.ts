// 程序化贴图工厂：全部 canvas 手绘，零外部资源。
// 做旧塑料、玄色丝袍、磨光石地、漆画壁画、藻井星图……都在这里出生。
import * as THREE from 'three';
import { hsl, rgbCss } from './util';

/** mulberry32 —— 同一粒种子永远长出同一张脸 */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Ctx2 { ctx: CanvasRenderingContext2D; size: number; }

function canvas2d(size: number, w?: number, h?: number): Ctx2 {
  const cv = document.createElement('canvas');
  cv.width = w ?? size;
  cv.height = h ?? size;
  const ctx = cv.getContext('2d');
  if (!ctx) throw new Error('canvas 2d 不可用');
  return { ctx, size };
}

function toTexture(cv: HTMLCanvasElement, opts: { srgb?: boolean; repeat?: [number, number]; aniso?: number } = {}): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  if (opts.repeat) t.repeat.set(opts.repeat[0], opts.repeat[1]);
  t.anisotropy = opts.aniso ?? 8;
  if (opts.srgb !== false) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/** 一把「脏点刷」：撒出大小不一的斑渍 */
function grime(c: Ctx2, seed: number, count: number, hue: number, alpha: number, minR: number, maxR: number): void {
  const r = rng(seed);
  const W = c.ctx.canvas.width, H = c.ctx.canvas.height;
  for (let i = 0; i < count; i++) {
    const x = r() * W, y = r() * H;
    const rad = minR + r() * (maxR - minR);
    const g = c.ctx.createRadialGradient(x, y, 0, x, y, rad);
    const col = hsl(hue, 0.18 + r() * 0.3, 0.08 + r() * 0.16);
    g.addColorStop(0, `rgba(${Math.round(col[0] * 255)},${Math.round(col[1] * 255)},${Math.round(col[2] * 255)},${alpha * (0.4 + r() * 0.6)})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.ctx.fillStyle = g;
    c.ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
}

/** 细划痕：劣质塑料的一生 */
function scratches(c: Ctx2, seed: number, count: number, alpha: number): void {
  const r = rng(seed);
  const W = c.ctx.canvas.width, H = c.ctx.canvas.height;
  c.ctx.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const x = r() * W, y = r() * H;
    const len = 8 + r() * 60;
    const ang = r() * Math.PI * 2;
    c.ctx.strokeStyle = r() > 0.4
      ? `rgba(255,255,255,${alpha * (0.2 + r() * 0.8)})`
      : `rgba(40,30,20,${alpha * (0.2 + r() * 0.8)})`;
    c.ctx.lineWidth = 0.6 + r() * 1.4;
    c.ctx.beginPath();
    c.ctx.moveTo(x, y);
    c.ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    c.ctx.stroke();
  }
}

// ---------------------------------------------------------------- 塑料
/** 劣质塑料：底色 + 发黄 + 划痕 + 磨白 + 边角磕碰，一贴全有 */
export function makePlasticSkin(baseHue: number, baseSat: number, baseLit: number, seed: number): { map: THREE.CanvasTexture; rough: THREE.CanvasTexture } {
  const c = canvas2d(512);
  const [r0, g0, b0] = hsl(baseHue, baseSat, baseLit);
  c.ctx.fillStyle = rgbCss([r0, g0, b0]);
  c.ctx.fillRect(0, 0, c.size, c.size);
  // 塑料里常有的流痕（注塑纹）
  const rr = rng(seed + 99);
  c.ctx.globalAlpha = 0.05;
  for (let i = 0; i < 26; i++) {
    c.ctx.fillStyle = rr() > 0.5 ? '#ffffff' : '#000000';
    const y = rr() * c.size;
    c.ctx.fillRect(0, y, c.size, 2 + rr() * 10);
  }
  c.ctx.globalAlpha = 1;
  // 阳光晒出来的发黄云斑
  grime(c, seed + 1, 26, 50, 0.10, 30, 120);
  // 灰尘与手印
  grime(c, seed + 2, 34, 210, 0.10, 20, 90);
  scratches(c, seed + 3, 90, 0.16);
  // 掉漆磕点（露出底色）
  const r2 = rng(seed + 4);
  for (let i = 0; i < 22; i++) {
    const x = r2() * c.size, y = r2() * c.size;
    const rad = 2 + r2() * 6;
    c.ctx.fillStyle = `rgba(${Math.round(hsl(baseHue, baseSat * 0.4, baseLit * 0.35)[0] * 255)},${Math.round(hsl(baseHue, baseSat * 0.4, baseLit * 0.35)[1] * 255)},${Math.round(hsl(baseHue, baseSat * 0.4, baseLit * 0.35)[2] * 255)},0.85)`;
    c.ctx.beginPath();
    c.ctx.ellipse(x, y, rad, rad * (0.5 + r2() * 0.5), r2() * Math.PI, 0, Math.PI * 2);
    c.ctx.fill();
  }
  // 粗糙度图：磨亮的地方光滑、脏的地方糙
  const cr = canvas2d(256);
  const rgh = rng(seed + 5);
  cr.ctx.fillStyle = 'rgb(150,150,150)';
  cr.ctx.fillRect(0, 0, cr.size, cr.size);
  for (let i = 0; i < 50; i++) {
    const x = rgh() * cr.size, y = rgh() * cr.size, rad = 10 + rgh() * 60;
    const g = cr.ctx.createRadialGradient(x, y, 0, x, y, rad);
    const v = Math.round(90 + rgh() * 130);
    g.addColorStop(0, `rgba(${v},${v},${v},0.7)`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    cr.ctx.fillStyle = g;
    cr.ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  scratches(cr, seed + 6, 120, 0.5);
  return { map: toTexture(c.ctx.canvas), rough: toTexture(cr.ctx.canvas, { srgb: false }) };
}

/** 边缘磨损：供 roughness/bump 用的 AO 风格渐变 */
export function makeEdgeWear(seed: number): THREE.CanvasTexture {
  const c = canvas2d(256);
  c.ctx.fillStyle = 'rgb(128,128,128)';
  c.ctx.fillRect(0, 0, c.size, c.size);
  const r = rng(seed);
  for (let i = 0; i < 60; i++) {
    const y = r() * c.size;
    c.ctx.fillStyle = `rgba(${Math.round(60 + r() * 100)},0,0,${0.2 + r() * 0.3})`;
    c.ctx.fillRect(0, y, c.size, 1 + r() * 4);
  }
  return toTexture(c.ctx.canvas, { srgb: false });
}

// ---------------------------------------------------------------- 丝绸
/** 画一条雷纹（回纹）装饰带，秦式青铜器上那种方云雷 */
function meanderBand(c: Ctx2, y: number, h: number, color: string, alpha = 1): void {
  const s = c.size;
  const unit = h * 1.35;
  c.ctx.save();
  c.ctx.globalAlpha = alpha;
  c.ctx.strokeStyle = color;
  c.ctx.lineWidth = h * 0.16;
  c.ctx.lineCap = 'square';
  for (let x = -unit; x < s + unit; x += unit) {
    c.ctx.beginPath();
    // 回纹：一笔方螺旋
    const p = (px: number, py: number) => c.ctx.lineTo(x + px * unit, y + py * h);
    c.ctx.moveTo(x, y + h);
    p(0.1, 0); p(0.9, 0); p(0.9, 0.85); p(0.25, 0.85); p(0.25, 0.35); p(0.6, 0.35);
    c.ctx.stroke();
  }
  c.ctx.restore();
}

/** 小篆感的「云气纹」：随机游走的柔曲线条 */
function cloudDrift(c: Ctx2, seed: number, count: number, color: string, alpha: number): void {
  const r = rng(seed);
  c.ctx.strokeStyle = color;
  c.ctx.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    c.ctx.globalAlpha = alpha * (0.4 + r() * 0.6);
    c.ctx.lineWidth = 2 + r() * 5;
    let x = r() * c.size, y = r() * c.size;
    let ang = r() * Math.PI * 2;
    c.ctx.beginPath();
    c.ctx.moveTo(x, y);
    for (let k = 0; k < 14; k++) {
      ang += (r() - 0.5) * 1.4;
      const len = 14 + r() * 34;
      x += Math.cos(ang) * len;
      y += Math.sin(ang) * len * 0.5;
      c.ctx.lineTo(x, y);
    }
    c.ctx.stroke();
  }
  c.ctx.globalAlpha = 1;
}

/** 玄色冕服：玄缎(深而不死黑) + 朱红镶缘 + 金红雷纹 + 十二章纹意 + 云气 */
export function makeRobeBrocade(seed: number): { body: THREE.CanvasTexture; trim: THREE.CanvasTexture } {
  const c = canvas2d(1024);
  c.ctx.fillStyle = '#554a58';
  c.ctx.fillRect(0, 0, c.size, c.size);
  // 缎面经纬微光
  const r = rng(seed);
  for (let i = 0; i < 1400; i++) {
    c.ctx.fillStyle = r() > 0.5 ? 'rgba(255,240,230,0.07)' : 'rgba(10,6,10,0.10)';
    c.ctx.fillRect(r() * c.size, r() * c.size, 1 + r() * 2, 1 + r() * 2);
  }
  cloudDrift(c, seed + 11, 9, 'rgba(196,64,70,0.5)', 0.7);
  cloudDrift(c, seed + 12, 7, 'rgba(226,180,96,0.42)', 0.5);
  // 十二章纹的「意」：日、月、星、山、龙、华虫……各一枚，散在衣身
  const emblems: Array<(x: number, y: number, rad: number) => void> = [
    (x, y, rad) => { // 日：金乌
      c.ctx.strokeStyle = '#c49642'; c.ctx.lineWidth = rad * 0.12;
      c.ctx.beginPath(); c.ctx.arc(x, y, rad, 0, Math.PI * 2); c.ctx.stroke();
      c.ctx.fillStyle = '#c49642';
      c.ctx.beginPath(); c.ctx.arc(x, y, rad * 0.28, 0, Math.PI * 2); c.ctx.fill();
    },
    (x, y, rad) => { // 月：玉兔弯月
      c.ctx.strokeStyle = '#d8cdb4'; c.ctx.lineWidth = rad * 0.16;
      c.ctx.beginPath(); c.ctx.arc(x, y, rad * 0.7, Math.PI * 0.25, Math.PI * 1.75); c.ctx.stroke();
    },
    (x, y, rad) => { // 星：北斗七颗
      c.ctx.fillStyle = '#d8cdb4';
      const pts = [[0, -0.5], [0.25, -0.25], [0.05, 0], [0.3, 0.25], [0.1, 0.5], [0.42, 0.72], [0.2, 0.95]];
      pts.forEach(([dx, dy]) => {
        c.ctx.beginPath(); c.ctx.arc(x + dx * rad, y + dy * rad - rad * 0.3, rad * 0.1, 0, Math.PI * 2); c.ctx.fill();
      });
    },
    (x, y, rad) => { // 山：三峰
      c.ctx.strokeStyle = '#c49642'; c.ctx.lineWidth = rad * 0.14;
      c.ctx.beginPath();
      c.ctx.moveTo(x - rad, y + rad * 0.6);
      c.ctx.lineTo(x - rad * 0.5, y - rad * 0.4);
      c.ctx.lineTo(x, y + rad * 0.2);
      c.ctx.lineTo(x + rad * 0.5, y - rad * 0.5);
      c.ctx.lineTo(x + rad, y + rad * 0.6);
      c.ctx.stroke();
    },
    (x, y, rad) => { // 龙的意：S 形游龙
      c.ctx.strokeStyle = '#9c2f33'; c.ctx.lineWidth = rad * 0.2; c.ctx.lineCap = 'round';
      c.ctx.beginPath();
      c.ctx.moveTo(x - rad, y);
      c.ctx.bezierCurveTo(x - rad * 0.3, y - rad * 0.9, x + rad * 0.3, y + rad * 0.9, x + rad, y - rad * 0.2);
      c.ctx.stroke();
      c.ctx.fillStyle = '#9c2f33';
      c.ctx.beginPath(); c.ctx.arc(x + rad, y - rad * 0.2, rad * 0.16, 0, Math.PI * 2); c.ctx.fill();
    },
    (x, y, rad) => { // 华虫：雉羽
      c.ctx.strokeStyle = '#7d9c4a'; c.ctx.lineWidth = rad * 0.12;
      for (let k = -2; k <= 2; k++) {
        c.ctx.beginPath();
        c.ctx.moveTo(x, y + rad * 0.7);
        c.ctx.quadraticCurveTo(x + k * rad * 0.42, y, x + k * rad * 0.5, y - rad * 0.75);
        c.ctx.stroke();
      }
    },
  ];
  const re = rng(seed + 13);
  const spots: Array<[number, number]> = [[0.28, 0.22], [0.68, 0.3], [0.5, 0.55], [0.22, 0.62], [0.78, 0.62], [0.5, 0.82]];
  spots.forEach(([fx, fy], i) => {
    emblems[i % emblems.length](fx * c.size + (re() - 0.5) * 30, fy * c.size, 34 + re() * 18);
  });
  // 上下缘：雷纹带
  meanderBand(c, c.size * 0.055, 26, 'rgba(156,47,51,0.95)');
  meanderBand(c, c.size * 0.93, 26, 'rgba(156,47,51,0.95)');
  meanderBand(c, c.size * 0.12, 18, 'rgba(196,150,66,0.8)');
  const body = toTexture(c.ctx.canvas, { repeat: [1, 1] });

  // 镶缘贴图：朱红底 + 金雷纹（领缘、袖口用）
  const ct = canvas2d(512);
  ct.ctx.fillStyle = '#8e2429';
  ct.ctx.fillRect(0, 0, ct.size, ct.size);
  const rt = rng(seed + 14);
  for (let i = 0; i < 300; i++) {
    ct.ctx.fillStyle = `rgba(${180 + rt() * 40},${40 + rt() * 30},${40 + rt() * 20},0.25)`;
    ct.ctx.fillRect(rt() * ct.size, rt() * ct.size, 2 + rt() * 4, 2 + rt() * 4);
  }
  meanderBand(ct, ct.size * 0.42, 40, 'rgba(212,168,84,0.9)');
  meanderBand(ct, ct.size * 0.58, 40, 'rgba(212,168,84,0.9)');
  const trim = toTexture(ct.ctx.canvas, { repeat: [3, 1] });
  return { body, trim };
}

/** 皮肤：暖底 + 红润 + 微斑，近看才不假 */
export function makeSkin(seed: number): THREE.CanvasTexture {
  const c = canvas2d(256);
  c.ctx.fillStyle = '#d9a887';
  c.ctx.fillRect(0, 0, c.size, c.size);
  const r = rng(seed);
  for (let i = 0; i < 260; i++) {
    const x = r() * c.size, y = r() * c.size, rad = 2 + r() * 10;
    const warm = r() > 0.45;
    c.ctx.fillStyle = warm ? `rgba(196,96,80,${0.05 + r() * 0.09})` : `rgba(240,214,190,${0.06 + r() * 0.1})`;
    c.ctx.beginPath(); c.ctx.arc(x, y, rad, 0, Math.PI * 2); c.ctx.fill();
  }
  // 毛孔
  for (let i = 0; i < 900; i++) {
    c.ctx.fillStyle = `rgba(120,70,55,${0.04 + r() * 0.05})`;
    c.ctx.fillRect(r() * c.size, r() * c.size, 1, 1);
  }
  return toTexture(c.ctx.canvas);
}

// ---------------------------------------------------------------- 石与殿
/** 磨光青石地面：大板缝 + 天然纹 + 人踩出的亮 */
export function makeStoneFloor(seed: number): { map: THREE.CanvasTexture; rough: THREE.CanvasTexture } {
  const c = canvas2d(1024);
  c.ctx.fillStyle = '#3b4046';
  c.ctx.fillRect(0, 0, c.size, c.size);
  const r = rng(seed);
  // 石板：4x4 大板，缝里深色
  const n = 4, cell = c.size / n;
  for (let iy = 0; iy < n; iy++) {
    for (let ix = 0; ix < n; ix++) {
      const v = 52 + r() * 30;
      c.ctx.fillStyle = `rgb(${v},${v + 5},${v + 10})`;
      c.ctx.fillRect(ix * cell + 3, iy * cell + 3, cell - 6, cell - 6);
      // 云石纹
      c.ctx.strokeStyle = `rgba(${140 + r() * 60},${140 + r() * 60},${150 + r() * 50},0.09)`;
      c.ctx.lineWidth = 1 + r() * 2;
      c.ctx.beginPath();
      let x = ix * cell + r() * cell, y = iy * cell + r() * cell;
      c.ctx.moveTo(x, y);
      for (let k = 0; k < 6; k++) {
        x += (r() - 0.5) * cell * 0.8; y += (r() - 0.5) * cell * 0.8;
        c.ctx.quadraticCurveTo(ix * cell + r() * cell, iy * cell + r() * cell, x, y);
      }
      c.ctx.stroke();
    }
  }
  grime(c, seed + 21, 30, 220, 0.12, 40, 160);
  // 粗糙度：板心被踩亮，缝边毛糙
  const cr = canvas2d(512);
  cr.ctx.fillStyle = 'rgb(120,120,120)';
  cr.ctx.fillRect(0, 0, cr.size, cr.size);
  const rr = rng(seed + 22);
  const nn = 4, cc = cr.size / nn;
  for (let iy = 0; iy < nn; iy++) {
    for (let ix = 0; ix < nn; ix++) {
      const g = cr.ctx.createRadialGradient(ix * cc + cc / 2, iy * cc + cc / 2, cc * 0.1, ix * cc + cc / 2, iy * cc + cc / 2, cc * 0.62);
      g.addColorStop(0, 'rgba(52,52,52,0.85)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      cr.ctx.fillStyle = g;
      cr.ctx.fillRect(ix * cc, iy * cc, cc, cc);
    }
  }
  return { map: toTexture(c.ctx.canvas, { repeat: [5, 5] }), rough: toTexture(cr.ctx.canvas, { srgb: false, repeat: [5, 5] }) };
}

/** 台基阶石：横条石 + 边角磕缺 */
export function makeDaisStone(seed: number): THREE.CanvasTexture {
  const c = canvas2d(512);
  c.ctx.fillStyle = '#3a3d42';
  c.ctx.fillRect(0, 0, c.size, c.size);
  const r = rng(seed);
  const rows = 5;
  for (let iy = 0; iy < rows; iy++) {
    const y = (iy * c.size) / rows;
    for (let ix = 0; ix < 3; ix++) {
      const x = ix * (c.size / 3) + (iy % 2) * c.size / 6;
      const v = 52 + r() * 20;
      c.ctx.fillStyle = `rgb(${v},${v + 3},${v + 7})`;
      c.ctx.fillRect(x + 2, y + 2, c.size / 3 - 4, c.size / rows - 4);
    }
  }
  grime(c, seed + 31, 24, 220, 0.14, 20, 90);
  scratches(c, seed + 32, 60, 0.2);
  return toTexture(c.ctx.canvas, { repeat: [3, 1] });
}

/** 漆木（柱/梁）：黑红漆 + 铜箍位置的金带由几何单独做 */
export function makeLacquerWood(seed: number, base = '#3d1418'): THREE.CanvasTexture {
  const c = canvas2d(512);
  c.ctx.fillStyle = base;
  c.ctx.fillRect(0, 0, c.size, c.size);
  const r = rng(seed);
  // 漆面龟裂
  for (let i = 0; i < 70; i++) {
    c.ctx.strokeStyle = `rgba(0,0,0,${0.10 + r() * 0.14})`;
    c.ctx.lineWidth = 0.8 + r();
    c.ctx.beginPath();
    let x = r() * c.size, y = 0;
    c.ctx.moveTo(x, y);
    while (y < c.size) {
      y += 8 + r() * 30;
      x += (r() - 0.5) * 16;
      c.ctx.lineTo(x, y);
    }
    c.ctx.stroke();
  }
  // 磨亮的竖向高光条
  for (let i = 0; i < 8; i++) {
    const x = r() * c.size;
    const g = c.ctx.createLinearGradient(x, 0, x + 14, 0);
    g.addColorStop(0, 'rgba(255,220,190,0)');
    g.addColorStop(0.5, `rgba(255,220,190,${0.05 + r() * 0.08})`);
    g.addColorStop(1, 'rgba(255,220,190,0)');
    c.ctx.fillStyle = g;
    c.ctx.fillRect(x, 0, 14, c.size);
  }
  grime(c, seed + 41, 18, 220, 0.10, 20, 80);
  return toTexture(c.ctx.canvas, { repeat: [2, 2] });
}

/** 漆画壁画：赭底 + 车马出行仪仗（剪影笔意，自绘） */
export function makeMural(seed: number, variant = 0): THREE.CanvasTexture {
  const c = canvas2d(1024, 2048, 512);
  c.ctx.fillStyle = '#4a2f1e';
  c.ctx.fillRect(0, 0, c.ctx.canvas.width, c.ctx.canvas.height);
  const r = rng(seed);
  const W = c.ctx.canvas.width, H = c.ctx.canvas.height;
  // 底色云斑
  for (let i = 0; i < 40; i++) {
    const x = r() * W, y = r() * H, rad = 30 + r() * 120;
    const g = c.ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(${90 + r() * 40},${60 + r() * 30},${30 + r() * 20},0.16)`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.ctx.fillStyle = g;
    c.ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // 上下朱红边饰
  c.ctx.fillStyle = '#6d1f22';
  c.ctx.fillRect(0, 0, W, H * 0.06);
  c.ctx.fillRect(0, H * 0.94, W, H * 0.06);
  meanderBand({ ctx: c.ctx, size: W } as Ctx2, H * 0.062, H * 0.03, 'rgba(200,160,90,0.6)');
  meanderBand({ ctx: c.ctx, size: W } as Ctx2, H * 0.905, H * 0.03, 'rgba(200,160,90,0.6)');

  const ink = 'rgba(30,18,12,0.92)';
  const ink2 = 'rgba(58,30,18,0.85)';
  // 仪仗：马 + 车 + 人，一列向左行进
  const drawHorse = (x: number, y: number, s: number) => {
    c.ctx.strokeStyle = ink; c.ctx.lineWidth = s * 0.13; c.ctx.lineCap = 'round';
    c.ctx.beginPath();
    c.ctx.moveTo(x - s, y);                     // 臀
    c.ctx.bezierCurveTo(x - s * 0.7, y - s * 0.75, x + s * 0.2, y - s * 0.8, x + s * 0.62, y - s * 0.42); // 背到颈
    c.ctx.lineTo(x + s * 0.95, y - s * 1.02);   // 头
    c.ctx.moveTo(x - s, y);
    c.ctx.lineTo(x - s * 0.35, y);
    c.ctx.moveTo(x - s * 0.55, y);
    c.ctx.lineTo(x - s * 0.6, y + s * 0.72);    // 后腿
    c.ctx.moveTo(x - s * 0.28, y);
    c.ctx.lineTo(x - s * 0.2, y + s * 0.7);
    c.ctx.moveTo(x + s * 0.28, y - s * 0.1);
    c.ctx.lineTo(x + s * 0.22, y + s * 0.72);   // 前腿
    c.ctx.stroke();
    // 尾
    c.ctx.strokeStyle = ink2; c.ctx.lineWidth = s * 0.1;
    c.ctx.beginPath(); c.ctx.moveTo(x - s, y - s * 0.1);
    c.ctx.quadraticCurveTo(x - s * 1.35, y + s * 0.15, x - s * 1.2, y + s * 0.5);
    c.ctx.stroke();
  };
  const drawChariot = (x: number, y: number, s: number) => {
    c.ctx.strokeStyle = ink; c.ctx.lineWidth = s * 0.12;
    c.ctx.beginPath();
    c.ctx.arc(x, y + s * 0.4, s * 0.42, 0, Math.PI * 2);       // 轮
    c.ctx.arc(x + s * 1.15, y + s * 0.4, s * 0.42, 0, Math.PI * 2);
    c.ctx.moveTo(x - s * 0.6, y - s * 0.5);                    // 车厢
    c.ctx.lineTo(x + s * 0.9, y - s * 0.5);
    c.ctx.lineTo(x + s * 0.9, y + s * 0.1);
    c.ctx.lineTo(x - s * 0.6, y + s * 0.1);
    c.ctx.closePath();
    c.ctx.stroke();
    // 华盖
    c.ctx.beginPath();
    c.ctx.moveTo(x - s * 0.8, y - s * 0.62);
    c.ctx.quadraticCurveTo(x + s * 0.1, y - s * 1.15, x + s * 1.0, y - s * 0.62);
    c.ctx.stroke();
    // 御者
    c.ctx.fillStyle = ink;
    c.ctx.beginPath(); c.ctx.arc(x + s * 0.45, y - s * 0.85, s * 0.14, 0, Math.PI * 2); c.ctx.fill();
    c.ctx.fillRect(x + s * 0.36, y - s * 0.72, s * 0.2, s * 0.24);
  };
  const drawWalker = (x: number, y: number, s: number) => {
    c.ctx.strokeStyle = ink; c.ctx.lineWidth = s * 0.16; c.ctx.lineCap = 'round';
    c.ctx.beginPath();
    c.ctx.arc(x, y - s * 0.9, s * 0.17, 0, Math.PI * 2);
    c.ctx.moveTo(x, y - s * 0.72); c.ctx.lineTo(x, y - s * 0.2);
    c.ctx.moveTo(x, y - s * 0.2); c.ctx.lineTo(x - s * 0.22, y + s * 0.3);
    c.ctx.moveTo(x, y - s * 0.2); c.ctx.lineTo(x + s * 0.22, y + s * 0.3);
    c.ctx.moveTo(x, y - s * 0.6); c.ctx.lineTo(x - s * 0.3, y - s * 0.34);
    c.ctx.moveTo(x, y - s * 0.6); c.ctx.lineTo(x + s * 0.3, y - s * 0.75); // 执戈
    c.ctx.stroke();
  };
  const groundY = H * 0.8;
  let x = W * 0.12;
  const seq = variant === 0 ? ['w', 'h', 'c', 'w', 'h', 'w'] : ['h', 'w', 'w', 'c', 'h', 'w'];
  for (const kind of seq) {
    if (kind === 'h') { drawHorse(x, groundY - H * 0.18, H * 0.14); x += H * 0.2; }
    else if (kind === 'c') { drawChariot(x, groundY - H * 0.22, H * 0.14); x += H * 0.3; }
    else { drawWalker(x, groundY - H * 0.06, H * 0.1); x += H * 0.13; }
  }
  grime(c as unknown as Ctx2, seed + 51, 26, 30, 0.2, 30, 110);
  return toTexture(c.ctx.canvas);
}

/** 地衣红毯：朱红底 + 金雷纹边 + 磨白脚印 */
export function makeCarpet(seed: number): THREE.CanvasTexture {
  const c = canvas2d(512, 512, 2048);
  const W = 512, H = 2048;
  c.ctx.fillStyle = '#701a1e';
  c.ctx.fillRect(0, 0, W, H);
  const r = rng(seed);
  for (let i = 0; i < 2400; i++) {
    c.ctx.fillStyle = `rgba(${120 + r() * 60},${20 + r() * 25},${20 + r() * 18},0.2)`;
    c.ctx.fillRect(r() * W, r() * H, 2, 2 + r() * 3);
  }
  // 边饰
  meanderBand({ ctx: c.ctx, size: W } as Ctx2, 14, 26, 'rgba(214,168,86,0.85)');
  meanderBand({ ctx: c.ctx, size: W } as Ctx2, H - 44, 26, 'rgba(214,168,86,0.85)');
  // 中央团纹
  for (let i = 0; i < 6; i++) {
    const y = (i + 0.5) * (H / 6);
    c.ctx.strokeStyle = 'rgba(214,168,86,0.4)';
    c.ctx.lineWidth = 3;
    c.ctx.beginPath(); c.ctx.arc(W / 2, y, 40, 0, Math.PI * 2); c.ctx.stroke();
    c.ctx.beginPath(); c.ctx.arc(W / 2, y, 26, 0, Math.PI * 2); c.ctx.stroke();
  }
  // 踩旧
  for (let i = 0; i < 26; i++) {
    const y = r() * H;
    const g = c.ctx.createLinearGradient(W * 0.2, y, W * 0.8, y);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.5, `rgba(30,10,8,${0.10 + r() * 0.14})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.ctx.fillStyle = g;
    c.ctx.fillRect(W * 0.2, y, W * 0.6, 20 + r() * 60);
  }
  return toTexture(c.ctx.canvas, { repeat: [1, 1] });
}

/** 藻井星图：中心玄武意象 + 环形二十八宿刻度，梦里那口「井」 */
export function makeCaisson(seed: number): THREE.CanvasTexture {
  const c = canvas2d(1024);
  const s = c.size, cx = s / 2;
  c.ctx.fillStyle = '#10131c';
  c.ctx.fillRect(0, 0, s, s);
  const r = rng(seed);
  // 星野
  for (let i = 0; i < 420; i++) {
    const a = r() * Math.PI * 2, d = r() * cx * 0.94;
    const mag = r();
    c.ctx.fillStyle = `rgba(214,224,255,${0.25 + mag * 0.75})`;
    c.ctx.beginPath();
    c.ctx.arc(cx + Math.cos(a) * d, cx + Math.sin(a) * d, 0.6 + mag * 2.4, 0, Math.PI * 2);
    c.ctx.fill();
  }
  // 同心方井
  c.ctx.strokeStyle = 'rgba(196,150,66,0.85)';
  for (let k = 0; k < 5; k++) {
    const half = s * 0.5 - k * s * 0.085;
    c.ctx.lineWidth = 3 + (4 - k);
    c.ctx.strokeRect(cx - half, cx - half, half * 2, half * 2);
  }
  // 斗四藻井角上的放射
  c.ctx.strokeStyle = 'rgba(120,90,50,0.5)'; c.ctx.lineWidth = 2;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    c.ctx.beginPath();
    c.ctx.moveTo(cx + Math.cos(a) * s * 0.12, cx + Math.sin(a) * s * 0.12);
    c.ctx.lineTo(cx + Math.cos(a) * s * 0.44, cx + Math.sin(a) * s * 0.44);
    c.ctx.stroke();
  }
  // 中央：一日轮 + 玄色鸟影（金乌意象，自绘）
  const g = c.ctx.createRadialGradient(cx, cx, 4, cx, cx, s * 0.16);
  g.addColorStop(0, 'rgba(255,206,120,0.95)');
  g.addColorStop(0.55, 'rgba(200,120,40,0.45)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  c.ctx.fillStyle = g;
  c.ctx.fillRect(cx - s * 0.2, cx - s * 0.2, s * 0.4, s * 0.4);
  c.ctx.fillStyle = 'rgba(30,16,10,0.9)';
  c.ctx.beginPath();
  c.ctx.moveTo(cx - s * 0.05, cx);
  c.ctx.quadraticCurveTo(cx + s * 0.02, cx - s * 0.055, cx + s * 0.07, cx);
  c.ctx.quadraticCurveTo(cx + s * 0.02, cx - s * 0.01, cx - s * 0.05, cx);
  c.ctx.fill();
  return toTexture(c.ctx.canvas, { repeat: [1, 1] });
}

/** 旌旗：玄底 + 朱书一字（秦人尚黑） */
export function makeBanner(text: string, seed: number): THREE.CanvasTexture {
  const c = canvas2d(256, 256, 512);
  const W = 256, H = 512;
  c.ctx.fillStyle = '#17141a';
  c.ctx.fillRect(0, 0, W, H);
  const r = rng(seed);
  for (let i = 0; i < 500; i++) {
    c.ctx.fillStyle = `rgba(255,240,220,${r() * 0.05})`;
    c.ctx.fillRect(r() * W, r() * H, 1 + r() * 2, 1 + r() * 2);
  }
  // 朱色镶边
  c.ctx.strokeStyle = 'rgba(150,40,40,0.9)';
  c.ctx.lineWidth = 8;
  c.ctx.strokeRect(10, 10, W - 20, H - 20);
  // 字（用衬线体竖排，管它像不像小篆，气到了就行）
  c.ctx.fillStyle = '#c73a3a';
  c.ctx.font = '110px "Songti SC", "SimSun", serif';
  c.ctx.textAlign = 'center';
  c.ctx.textBaseline = 'middle';
  const chars = [...text];
  chars.forEach((ch, i) => {
    c.ctx.fillText(ch, W / 2, H * 0.3 + i * (H * 0.42 / Math.max(1, chars.length - 1 || 1)));
  });
  grime(c as unknown as Ctx2, seed + 61, 14, 220, 0.12, 20, 70);
  return toTexture(c.ctx.canvas);
}

/** 磨砂灰尘 sprite：径向白雾 */
export function makeSoftDot(): THREE.CanvasTexture {
  const c = canvas2d(64);
  const g = c.ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,250,235,1)');
  g.addColorStop(0.4, 'rgba(255,250,235,0.4)');
  g.addColorStop(1, 'rgba(255,250,235,0)');
  c.ctx.fillStyle = g;
  c.ctx.fillRect(0, 0, 64, 64);
  return toTexture(c.ctx.canvas);
}

/** 贴纸面板：亮底色 + 印字 + 翘边做旧，摇摇车侧板那种 */
export function makeSticker(title: string, sub: string, bg: string, fg: string, seed: number): THREE.CanvasTexture {
  const c = canvas2d(512);
  c.ctx.fillStyle = bg;
  c.ctx.fillRect(0, 0, c.size, c.size);
  const r = rng(seed);
  // 印刷网点
  for (let i = 0; i < 500; i++) {
    c.ctx.fillStyle = `rgba(255,255,255,${r() * 0.08})`;
    c.ctx.fillRect(r() * c.size, r() * c.size, 2, 2);
  }
  c.ctx.fillStyle = fg;
  c.ctx.textAlign = 'center';
  c.ctx.textBaseline = 'middle';
  c.ctx.font = 'bold 96px "PingFang SC", sans-serif';
  c.ctx.fillText(title, c.size / 2, c.size * 0.42);
  c.ctx.font = 'bold 44px "PingFang SC", sans-serif';
  c.ctx.fillText(sub, c.size / 2, c.size * 0.66);
  // 做旧：晒白 + 划痕 + 边角翘起阴影
  grime(c as unknown as Ctx2, seed + 71, 20, 48, 0.13, 16, 70);
  scratches(c as unknown as Ctx2, seed + 72, 40, 0.14);
  c.ctx.strokeStyle = 'rgba(60,40,30,0.35)';
  c.ctx.lineWidth = 6;
  c.ctx.strokeRect(8, 8, c.size - 16, c.size - 16);
  return toTexture(c.ctx.canvas);
}

/** 青铜面纹：兽目饕餮的意，用于鼎与门钉 */
export function makeBronze(seed: number): { map: THREE.CanvasTexture; rough: THREE.CanvasTexture } {
  const c = canvas2d(512);
  c.ctx.fillStyle = '#3d4a41';
  c.ctx.fillRect(0, 0, c.size, c.size);
  const r = rng(seed);
  // 铜绿斑
  for (let i = 0; i < 70; i++) {
    const x = r() * c.size, y = r() * c.size, rad = 6 + r() * 40;
    const g = c.ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(${90 + r() * 40},${140 + r() * 40},${110 + r() * 30},${0.14 + r() * 0.2})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.ctx.fillStyle = g;
    c.ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // 兽目纹
  for (let k = 0; k < 4; k++) {
    const x = (k % 2) * c.size * 0.5 + c.size * 0.25;
    const y = Math.floor(k / 2) * c.size * 0.5 + c.size * 0.25;
    c.ctx.strokeStyle = 'rgba(28,30,26,0.8)';
    c.ctx.lineWidth = 6;
    c.ctx.beginPath();
    c.ctx.arc(x - 40, y, 26, Math.PI * 0.15, Math.PI * 1.5);
    c.ctx.arc(x + 40, y, 26, Math.PI * 1.5, Math.PI * 0.85);
    c.ctx.stroke();
    c.ctx.fillStyle = 'rgba(190,160,80,0.5)';
    c.ctx.beginPath(); c.ctx.arc(x, y, 10, 0, Math.PI * 2); c.ctx.fill();
  }
  grime(c as unknown as Ctx2, seed + 81, 24, 30, 0.16, 20, 80);
  const cr = canvas2d(256);
  cr.ctx.fillStyle = 'rgb(150,150,150)';
  cr.ctx.fillRect(0, 0, 256, 256);
  const rr = rng(seed + 82);
  for (let i = 0; i < 46; i++) {
    const v = Math.round(90 + rr() * 120);
    cr.ctx.fillStyle = `rgba(${v},${v},${v},0.5)`;
    cr.ctx.fillRect(rr() * 256, rr() * 256, 4 + rr() * 30, 3 + rr() * 16);
  }
  return { map: toTexture(c.ctx.canvas), rough: toTexture(cr.ctx.canvas, { srgb: false }) };
}
