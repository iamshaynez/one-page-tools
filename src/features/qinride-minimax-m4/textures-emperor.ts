/**
 * 《始皇帝的摇摇车》MiniMax M4 版 — 皇帝的贴图
 *
 * 脸：在球面坐标 (a, e) 里作画，和 face.ts 的几何位移共用同一组五官参数——
 * 画上去的眉眼口鼻正好落在鼓起来 / 凹下去的曲面位置上。
 * 冕服：玄衣（黑）配纁（绛红）镶边，金线绣出十二章里的日、月、星辰、山、龙、
 * 藻、粉米、黼、黻；金线在 ORM 里是金属、粗糙度低，法线里略凸。
 */
import type * as THREE from 'three';
import { FACE } from './face';
import { PAL } from './config';
import { mulberry32, smoothstep } from './math';
import {
  type Ctx, type Mode, type TexSet, HGT, ORM, axe, cloud, dragon, flame, fu, grain, meander, mk,
  moonDisc, mountain, rgba, rice, scatter, stars, sunDisc, toTexture, triSet,
} from './texkit';

/** 画一颗眼睛（sgn = +1 在 +x 侧，-1 在 -x 侧） */
function paintEye(x: Ctx, sgn: number): void {
  const A = FACE.eyeA * sgn;
  const E = FACE.eyeE;
  const hw = FACE.eyeHalfA;
  const hh = FACE.eyeHalfE;
  const upper = (): void => {
    x.moveTo(A - hw * sgn, E - hh * 0.2);
    x.bezierCurveTo(A - hw * 0.5 * sgn, E + hh * 1.25, A + hw * 0.5 * sgn, E + hh * 1.45, A + hw * sgn, E + hh * 0.42);
  };
  const lower = (): void => {
    x.bezierCurveTo(A + hw * 0.5 * sgn, E - hh * 0.95, A - hw * 0.5 * sgn, E - hh * 1.0, A - hw * sgn, E - hh * 0.2);
  };
  // 眼白
  x.save();
  x.beginPath();
  upper();
  lower();
  x.closePath();
  const g = x.createLinearGradient(0, E + hh, 0, E - hh);
  g.addColorStop(0, '#e2d8cc');
  g.addColorStop(0.4, '#f7f1e9');
  g.addColorStop(1, '#e0d5c9');
  x.fillStyle = g;
  x.fill();
  x.clip();
  const ix = A + 0.014 * sgn;
  const iy = E + hh * 0.1;
  x.fillStyle = '#4a2c1c';
  x.beginPath();
  x.arc(ix, iy, 0.07, 0, Math.PI * 2);
  x.fill();
  x.strokeStyle = '#1d100a';
  x.lineWidth = 0.012;
  x.stroke();
  x.fillStyle = '#120906';
  x.beginPath();
  x.arc(ix, iy, 0.032, 0, Math.PI * 2);
  x.fill();
  x.fillStyle = 'rgba(255,250,240,0.9)';
  x.beginPath();
  x.arc(ix - 0.022, iy + 0.022, 0.012, 0, Math.PI * 2);
  x.fill();
  x.fillStyle = 'rgba(255,250,240,0.45)';
  x.beginPath();
  x.arc(ix + 0.018, iy - 0.02, 0.006, 0, Math.PI * 2);
  x.fill();
  // 上睑投在眼白上的影子
  const sh = x.createLinearGradient(0, E + hh * 1.3, 0, E + hh * 0.3);
  sh.addColorStop(0, 'rgba(40,20,12,0.45)');
  sh.addColorStop(1, 'rgba(40,20,12,0)');
  x.fillStyle = sh;
  x.fillRect(A - hw * 1.2, E + hh * 0.2, hw * 2.4, hh * 1.4);
  x.restore();
  // 上睑线（睫毛根）
  x.lineCap = 'round';
  x.strokeStyle = '#160d0a';
  x.lineWidth = 0.019;
  x.beginPath();
  upper();
  x.stroke();
  // 外眼角上挑
  x.lineWidth = 0.014;
  x.beginPath();
  x.moveTo(A + hw * sgn, E + hh * 0.42);
  x.lineTo(A + (hw + 0.045) * sgn, E + hh * 0.95);
  x.stroke();
  // 下睑
  x.strokeStyle = 'rgba(86,48,34,0.6)';
  x.lineWidth = 0.008;
  x.beginPath();
  x.moveTo(A + hw * sgn, E + hh * 0.42);
  lower();
  x.stroke();
  // 双眼皮褶
  x.strokeStyle = 'rgba(70,38,26,0.55)';
  x.lineWidth = 0.009;
  x.beginPath();
  x.moveTo(A - hw * 0.95 * sgn, E + hh * 0.55);
  x.bezierCurveTo(A - hw * 0.45 * sgn, E + hh * 2.0, A + hw * 0.5 * sgn, E + hh * 2.2, A + hw * 1.1 * sgn, E + hh * 1.1);
  x.stroke();
  // 眼袋
  x.strokeStyle = 'rgba(96,56,40,0.3)';
  x.lineWidth = 0.012;
  x.beginPath();
  x.moveTo(A - hw * 0.8 * sgn, E - hh * 1.3);
  x.quadraticCurveTo(A, E - hh * 2.1, A + hw * 0.9 * sgn, E - hh * 1.2);
  x.stroke();
}

/** 剑眉：内低外高 */
function paintBrow(x: Ctx, sgn: number, rnd: () => number): void {
  const ia = FACE.browInA * sgn;
  const ie = FACE.browInE;
  const oa = FACE.browOutA * sgn;
  const oe = FACE.browOutE;
  const ma = (ia + oa) * 0.5;
  x.fillStyle = '#15100e';
  x.beginPath();
  x.moveTo(ia, ie - 0.036);
  x.quadraticCurveTo(ma, (ie + oe) * 0.5 + 0.085, oa, oe);
  x.quadraticCurveTo(ma, (ie + oe) * 0.5 + 0.012, ia, ie + 0.036);
  x.closePath();
  x.fill();
  // 眉毛丝
  x.lineCap = 'round';
  for (let i = 0; i < 70; i++) {
    const t = rnd();
    const px = ia + (oa - ia) * t;
    const py = ie + (oe - ie) * t + 0.03 * (1 - t) * (rnd() - 0.5);
    x.strokeStyle = `rgba(20,15,13,${0.35 + 0.5 * rnd()})`;
    x.lineWidth = 0.006;
    x.beginPath();
    x.moveTo(px, py);
    x.lineTo(px + 0.03 * sgn, py + 0.035 + 0.02 * rnd());
    x.stroke();
  }
}

export function paintFace(q: number, aniso: number): THREE.Texture {
  const W = 2048;
  const H = 1024;
  const { c, x } = mk(W, H, q);
  const S = W / (2 * Math.PI);
  const rnd = mulberry32(7);
  x.fillStyle = PAL.skin;
  x.fillRect(0, 0, W, H);

  x.save();
  x.translate(W / 2, H / 2);
  x.scale(S, -S);

  const glow = (a: number, e: number, ra: number, re: number, color: string, alpha: number): void => {
    x.save();
    x.translate(a, e);
    x.scale(1, re / ra);
    const g = x.createRadialGradient(0, 0, 0, 0, 0, ra);
    g.addColorStop(0, rgba(color, alpha));
    g.addColorStop(1, rgba(color, 0));
    x.fillStyle = g;
    x.beginPath();
    x.arc(0, 0, ra, 0, Math.PI * 2);
    x.fill();
    x.restore();
  };

  // —— 大色块：血色与阴影 ——
  glow(0, 0.42, 0.6, 0.26, '#e9c09b', 0.5);
  glow(0, -0.05, 0.05, 0.24, '#f2d3b3', 0.42);
  glow(0, -0.275, 0.065, 0.05, '#f8e0c6', 0.5);
  glow(0, -0.8, 0.22, 0.11, '#e6bb96', 0.32);
  for (const s of [-1, 1]) {
    glow(0.56 * s, -0.2, 0.27, 0.2, '#b2604c', 0.34);
    glow(0.4 * s, 0.04, 0.27, 0.16, '#6a3e2a', 0.32);
    glow(0.4 * s, 0.15, 0.3, 0.07, '#56301f', 0.26);
    glow(0.15 * s, -0.1, 0.075, 0.22, '#7a4933', 0.3);
    glow(1.0 * s, 0.2, 0.32, 0.3, '#86563d', 0.28);
    glow(1.25 * s, -0.6, 0.4, 0.35, '#6f4530', 0.3);
  }
  glow(0, -0.29, 0.13, 0.09, '#b2604c', 0.26);
  glow(0, -0.665, 0.2, 0.06, '#6a3e2a', 0.36);
  glow(0, -1.08, 0.95, 0.36, '#55301f', 0.5);

  // —— 头发：发际线以上全黑，鬓角下探到耳前 ——
  const hairline = (aa: number): number => {
    if (aa < 1.05) return 0.8 - 0.3 * smoothstep(0.35, 1.05, aa);
    if (aa < 1.45) return 0.5 - 0.78 * smoothstep(1.05, 1.45, aa);
    return -0.28 - 0.28 * smoothstep(1.45, 2.3, aa);
  };
  x.fillStyle = PAL.hair;
  x.beginPath();
  x.moveTo(-Math.PI, 1.62);
  for (let a = -Math.PI; a <= Math.PI + 1e-6; a += 0.02) x.lineTo(a, hairline(Math.abs(a)));
  x.lineTo(Math.PI, 1.62);
  x.closePath();
  x.fill();
  // 发丝
  x.lineCap = 'round';
  for (let i = 0; i < 900; i++) {
    const a = (rnd() * 2 - 1) * Math.PI;
    const hl = hairline(Math.abs(a));
    const e = hl + rnd() * (1.5 - hl);
    x.strokeStyle = rnd() < 0.5 ? 'rgba(52,42,36,0.5)' : 'rgba(8,6,5,0.6)';
    x.lineWidth = 0.005 + rnd() * 0.006;
    x.beginPath();
    x.moveTo(a, e);
    x.lineTo(a + (rnd() - 0.5) * 0.08, e - 0.1 - rnd() * 0.12);
    x.stroke();
  }
  // 发际线上的碎发
  for (let i = 0; i < 500; i++) {
    const a = (rnd() * 2 - 1) * Math.PI;
    const hl = hairline(Math.abs(a));
    x.strokeStyle = `rgba(22,17,15,${0.3 + 0.5 * rnd()})`;
    x.lineWidth = 0.005;
    x.beginPath();
    x.moveTo(a, hl + 0.02);
    x.lineTo(a + (rnd() - 0.5) * 0.03, hl - 0.03 - rnd() * 0.05);
    x.stroke();
  }

  // —— 眉眼 ——
  paintBrow(x, 1, rnd);
  paintBrow(x, -1, rnd);
  paintEye(x, 1);
  paintEye(x, -1);

  // —— 鼻：鼻孔、鼻翼沟、鼻梁高光 ——
  for (const s of [-1, 1]) {
    x.save();
    x.translate(0.062 * s, -0.338);
    x.rotate(-0.5 * s);
    x.fillStyle = 'rgba(38,18,12,0.85)';
    x.beginPath();
    x.ellipse(0, 0, 0.036, 0.015, 0, 0, Math.PI * 2);
    x.fill();
    x.restore();
    x.strokeStyle = 'rgba(84,44,30,0.55)';
    x.lineWidth = 0.009;
    x.lineCap = 'round';
    x.beginPath();
    x.moveTo(0.15 * s, -0.25);
    x.quadraticCurveTo(0.185 * s, -0.31, 0.14 * s, -0.35);
    x.stroke();
    // 法令纹
    x.strokeStyle = 'rgba(96,54,38,0.28)';
    x.lineWidth = 0.014;
    x.beginPath();
    x.moveTo(0.19 * s, -0.33);
    x.quadraticCurveTo(0.3 * s, -0.45, 0.27 * s, -0.58);
    x.stroke();
  }

  // —— 口 ——
  const M = FACE.mouthE;
  const mw = FACE.mouthHalfA;
  x.fillStyle = '#86463b';
  x.beginPath();
  x.moveTo(-mw, M - 0.016);
  x.quadraticCurveTo(-mw * 0.5, M + 0.056, -0.03, M + 0.042);
  x.lineTo(0, M + 0.03);
  x.lineTo(0.03, M + 0.042);
  x.quadraticCurveTo(mw * 0.5, M + 0.056, mw, M - 0.016);
  x.quadraticCurveTo(0, M + 0.004, -mw, M - 0.016);
  x.fill();
  x.fillStyle = '#9a5647';
  x.beginPath();
  x.moveTo(-mw * 0.94, M - 0.016);
  x.quadraticCurveTo(0, M + 0.004, mw * 0.94, M - 0.016);
  x.quadraticCurveTo(mw * 0.5, M - 0.088, 0, M - 0.092);
  x.quadraticCurveTo(-mw * 0.5, M - 0.088, -mw * 0.94, M - 0.016);
  x.fill();
  glow(0, M - 0.055, 0.1, 0.02, '#d79a88', 0.4);
  x.strokeStyle = '#34140f';
  x.lineWidth = 0.012;
  x.lineCap = 'round';
  x.beginPath();
  x.moveTo(-mw - 0.012, M - 0.02);
  x.quadraticCurveTo(0, M + 0.006, mw + 0.012, M - 0.02);
  x.stroke();
  // 人中
  x.strokeStyle = 'rgba(110,62,44,0.3)';
  x.lineWidth = 0.01;
  x.beginPath();
  x.moveTo(-0.02, -0.36);
  x.lineTo(-0.025, -0.45);
  x.moveTo(0.02, -0.36);
  x.lineTo(0.025, -0.45);
  x.stroke();

  // —— 髭须：八字胡 + 颏下长须 + 鬓下短须 ——
  const hair = (count: number, fn: (t: number) => [number, number, number, number]): void => {
    for (let i = 0; i < count; i++) {
      const [ax, ay, bx, by] = fn(rnd());
      x.strokeStyle = `rgba(20,15,13,${0.45 + 0.5 * rnd()})`;
      x.lineWidth = 0.005 + rnd() * 0.004;
      x.beginPath();
      x.moveTo(ax, ay);
      x.quadraticCurveTo((ax + bx) * 0.5 + (rnd() - 0.5) * 0.02, (ay + by) * 0.5, bx, by);
      x.stroke();
    }
  };
  for (const s of [-1, 1]) {
    // 八字胡
    hair(110, (t) => {
      const ax = (0.025 + t * 0.25) * s;
      const ay = -0.4 - t * t * 0.17 + (rnd() - 0.5) * 0.025;
      const len = 0.05 + rnd() * 0.05;
      return [ax, ay, ax + (0.02 + t * 0.05) * s, ay - len];
    });
    // 腮下短须
    hair(160, (t) => {
      const ax = (0.3 + t * 0.95) * s;
      const ay = -0.62 - 0.42 * Math.sin(t * Math.PI * 0.9) + (rnd() - 0.5) * 0.05;
      return [ax, ay, ax + 0.02 * s, ay - 0.05 - rnd() * 0.06];
    });
  }
  // 颏下长须
  hair(260, (t) => {
    const ax = (t - 0.5) * 0.3 + (rnd() - 0.5) * 0.03;
    const ay = -0.74 - Math.abs(t - 0.5) * 0.12 + (rnd() - 0.5) * 0.04;
    return [ax, ay, ax * 0.7 + (rnd() - 0.5) * 0.03, ay - 0.1 - rnd() * 0.14];
  });
  x.restore();

  grain(x, 0.045, 11);
  return toTexture(c, { srgb: true, wrapU: true, aniso });
}

/** 细密的织物纹理（颜色 / ORM / 高度三用） */
function weave(x: Ctx, w: number, h: number, mode: Mode, pitch: number, strength: number): void {
  x.save();
  x.lineWidth = 1;
  const col = mode === 0 ? `rgba(255,255,255,${0.03 * strength})` : mode === 1 ? 'rgba(0,0,0,0.06)' : `rgba(255,255,255,${0.1 * strength})`;
  x.strokeStyle = col;
  for (let i = -h; i < w + h; i += pitch) {
    x.beginPath();
    x.moveTo(i, 0);
    x.lineTo(i + h, h);
    x.stroke();
  }
  x.strokeStyle = mode === 0 ? `rgba(0,0,0,${0.1 * strength})` : mode === 1 ? 'rgba(255,255,255,0.03)' : `rgba(0,0,0,${0.1 * strength})`;
  for (let i = -h; i < w + h; i += pitch * 1.7) {
    x.beginPath();
    x.moveTo(i + h, 0);
    x.lineTo(i, h);
    x.stroke();
  }
  x.restore();
}

/** 一组纹样的三色画笔：颜色 / ORM / 高度 */
function pens(mode: Mode) {
  return {
    gold: mode === 0 ? PAL.gold : mode === 1 ? ORM.gold : HGT.hi,
    goldDeep: mode === 0 ? PAL.goldDeep : mode === 1 ? ORM.gold : HGT.mid,
    red: mode === 0 ? PAL.xun : mode === 1 ? ORM.silk : HGT.mid,
    redDeep: mode === 0 ? PAL.xunDeep : mode === 1 ? ORM.silk : HGT.lo,
    green: mode === 0 ? '#2f6b5c' : mode === 1 ? ORM.silk : HGT.mid,
    white: mode === 0 ? '#e9e2d0' : mode === 1 ? ORM.silk : HGT.hi,
    ink: mode === 0 ? '#0b0a0c' : mode === 1 ? ORM.silk : HGT.lo,
  };
}

/** 玄衣：胸背的十二章 */
export function paintRobeTorso(q: number, aniso: number): TexSet {
  const W = 1024;
  const H = 1024;
  return triSet(W, H, q, aniso, (x, mode) => {
    const p = pens(mode);
    const base = mode === 0 ? PAL.xuan : mode === 1 ? ORM.silk : HGT.lo;
    x.fillStyle = base;
    x.fillRect(0, 0, W, H);
    weave(x, W, H, mode, 5, 1);
    const X = (u: number): number => u * W;
    const Y = (v: number): number => (1 - v) * H;
    // 云气纹铺底：近肩与近腰处更密
    scatter(x, 0, 0, W, H, 9, 9, 21, (cx, cy, i, j) => {
      if ((i + j) % 2 === 0) return;
      cloud(x, cx, cy, 0.9 + 0.5 * ((i * 7 + j * 3) % 5) / 5, ((i * 13 + j * 5) % 7) * 0.9, p.goldDeep, 2.2);
    });
    // 胸：蟠龙
    dragon(x, X(0.5), Y(0.5), 1.75, -0.12, p.gold, 3.4, mode === 0 ? PAL.xuan : p.gold);
    cloud(x, X(0.5) - 150, Y(0.5) + 70, 1.5, 0.3, p.gold, 3);
    cloud(x, X(0.5) + 140, Y(0.5) - 80, 1.5, 3.3, p.gold, 3);
    cloud(x, X(0.5) + 20, Y(0.5) + 130, 1.3, 1.2, p.red, 3);
    // 左肩日、右肩月
    sunDisc(x, X(0.5 + 0.2), Y(0.83), 54, p.gold, p.red, 4);
    moonDisc(x, X(0.5 - 0.2), Y(0.83), 54, p.gold, p.white, 4);
    // 背：山与星辰（跨接缝，画两遍）
    for (const u of [0.0, 1.0]) {
      mountain(x, X(u), Y(0.62), 2.3, p.gold, 3);
      stars(x, X(u), Y(0.84), 1.7, p.gold, 3);
      cloud(x, X(u) - 120, Y(0.74), 1.4, 0.5, p.red, 3);
      cloud(x, X(u) + 120, Y(0.74), 1.4, 2.6, p.red, 3);
    }
    // 下摆镶边
    x.fillStyle = p.red;
    x.fillRect(0, Y(0.1), W, H - Y(0.1));
    meander(x, 0, Y(0.085), W, 60, 44, p.gold, 3.5);
    x.fillStyle = p.gold;
    x.fillRect(0, Y(0.1) - 5, W, 5);
    if (mode === 0) {
      // 布料上细微的深浅变化
      for (let i = 0; i < 40; i++) {
        x.fillStyle = `rgba(255,255,255,${0.012 + 0.02 * ((i * 37) % 10) / 10})`;
        x.fillRect((i * 97) % W, (i * 53) % H, 180, 3);
      }
      grain(x, 0.03, 31);
    }
  }, { normal: 2.4, wrapU: true });
}

/** 大袖：玄色，袖口纁色镶边（v→1 的一端），臂上蟠龙 */
export function paintRobeSleeve(q: number, aniso: number): TexSet {
  const W = 512;
  const H = 1024;
  return triSet(W, H, q, aniso, (x, mode) => {
    const p = pens(mode);
    x.fillStyle = mode === 0 ? PAL.xuan : mode === 1 ? ORM.silk : HGT.lo;
    x.fillRect(0, 0, W, H);
    weave(x, W, H, mode, 5, 1);
    scatter(x, 0, 0, W, H, 4, 8, 5, (cx, cy, i, j) => {
      if ((i + j) % 2) cloud(x, cx, cy, 1.0, (i * 3 + j) * 0.8, p.goldDeep, 2.2);
    });
    dragon(x, W * 0.5, H * 0.58, 1.5, -Math.PI / 2 + 0.1, p.gold, 3.2, mode === 0 ? PAL.xuan : p.gold);
    cloud(x, W * 0.5 + 110, H * 0.38, 1.3, 2.4, p.red, 3);
    cloud(x, W * 0.5 - 100, H * 0.76, 1.3, 0.6, p.red, 3);
    // 袖口（画布顶端 = v 1）
    const y0 = H * 0.13;
    x.fillStyle = p.red;
    x.fillRect(0, 0, W, y0);
    meander(x, 0, y0 - 78, W, 56, 42, p.gold, 3.2);
    x.fillStyle = p.gold;
    x.fillRect(0, y0, W, 5);
    x.fillRect(0, 8, W, 6);
    if (mode === 0) grain(x, 0.03, 37);
  }, { normal: 2.4, wrapU: true });
}

/** 纁裳：粉米、藻、黼、黻，下摆玄色回纹 */
export function paintSkirt(q: number, aniso: number): TexSet {
  const W = 1024;
  const H = 1024;
  return triSet(W, H, q, aniso, (x, mode) => {
    const p = pens(mode);
    x.fillStyle = mode === 0 ? PAL.xun : mode === 1 ? ORM.silk : HGT.lo;
    x.fillRect(0, 0, W, H);
    weave(x, W, H, mode, 5, 0.8);
    scatter(x, 0, 60, W, H - 240, 8, 6, 9, (cx, cy, i, j) => {
      const k = (i + j * 2) % 4;
      if (k === 0) rice(x, cx, cy, 2.2, p.gold);
      else if (k === 1) flame(x, cx, cy + 16, 1.5, 0, p.gold, 2.6);
      else if (k === 2) axe(x, cx, cy, 1.3, p.gold, 2.6);
      else fu(x, cx, cy, 1.2, p.gold, 2.8);
    });
    // 腰带下的一圈玄边
    x.fillStyle = mode === 0 ? PAL.xuan : mode === 1 ? ORM.silk : HGT.mid;
    x.fillRect(0, 0, W, 54);
    meander(x, 0, 10, W, 34, 34, p.gold, 2.6);
    // 下摆
    const y0 = H * 0.9;
    x.fillStyle = mode === 0 ? PAL.xuan : mode === 1 ? ORM.silk : HGT.mid;
    x.fillRect(0, y0, W, H - y0);
    meander(x, 0, y0 + 20, W, 56, 46, p.gold, 3.4);
    x.fillStyle = p.gold;
    x.fillRect(0, y0 - 5, W, 5);
    if (mode === 0) {
      grain(x, 0.035, 41);
      // 褶皱的明暗
      for (let i = 0; i < 26; i++) {
        const px = (i / 26) * W + ((i * 37) % 17);
        const g = x.createLinearGradient(px, 0, px + 26, 0);
        g.addColorStop(0, 'rgba(0,0,0,0.22)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        x.fillStyle = g;
        x.fillRect(px, 54, 26, H - 54);
      }
    }
  }, { normal: 2.2, wrapU: true });
}

/** 蔽膝：纁地金龙，下缘火焰 */
export function paintBixi(q: number, aniso: number): TexSet {
  const W = 512;
  const H = 1024;
  return triSet(W, H, q, aniso, (x, mode) => {
    const p = pens(mode);
    x.fillStyle = mode === 0 ? PAL.xun : mode === 1 ? ORM.silk : HGT.lo;
    x.fillRect(0, 0, W, H);
    weave(x, W, H, mode, 5, 0.8);
    dragon(x, W * 0.5, H * 0.36, 1.7, -Math.PI / 2 + 0.2, p.gold, 3.4, mode === 0 ? PAL.xun : p.gold);
    for (let i = 0; i < 5; i++) flame(x, 60 + i * 98, H * 0.78, 2.2, 0, p.gold, 3);
    cloud(x, W * 0.5, H * 0.58, 1.6, 0.4, p.gold, 3);
    // 金边
    x.strokeStyle = p.gold;
    x.lineWidth = 12;
    x.strokeRect(6, 6, W - 12, H - 12);
    meander(x, 22, 26, W - 44, 30, 34, p.gold, 2.4);
    meander(x, 22, H - 56, W - 44, 30, 34, p.gold, 2.4);
    if (mode === 0) grain(x, 0.035, 43);
  }, { normal: 2.4 });
}

/** 镶边 / 腰带：纁地回纹，沿长度方向平铺 */
export function paintTrim(q: number, aniso: number): TexSet {
  const W = 256;
  const H = 256;
  return triSet(W, H, q, aniso, (x, mode) => {
    const p = pens(mode);
    x.fillStyle = mode === 0 ? PAL.xunDeep : mode === 1 ? ORM.silk : HGT.lo;
    x.fillRect(0, 0, W, H);
    // u∈[0.25,0.75] 是带子的正面
    x.fillStyle = p.gold;
    x.fillRect(W * 0.27, 0, 6, H);
    x.fillRect(W * 0.73 - 6, 0, 6, H);
    // 正面中线上的回纹（竖着走）
    x.save();
    x.translate(W * 0.5, H * 0.5);
    x.rotate(Math.PI / 2);
    meander(x, -H / 2, -22, H, 44, 44, p.gold, 4);
    x.restore();
    if (mode === 0) grain(x, 0.04, 47);
  }, { normal: 2.6, repeat: [1, 10], wrapU: true });
}

/** 冕板：正面玄、表朱里 */
export function paintBoard(q: number, aniso: number): { top: TexSet; under: TexSet } {
  const W = 512;
  const H = 256;
  const make = (ground: string, seed: number): TexSet =>
    triSet(W, H, q, aniso, (x, mode) => {
      const p = pens(mode);
      x.fillStyle = mode === 0 ? ground : mode === 1 ? ORM.lacquer : HGT.lo;
      x.fillRect(0, 0, W, H);
      scatter(x, 30, 30, W - 60, H - 60, 5, 2, seed, (cx, cy, i) => {
        cloud(x, cx, cy, 1.0, i * 1.3, p.gold, 2.4);
      });
      x.strokeStyle = p.gold;
      x.lineWidth = 9;
      x.strokeRect(8, 8, W - 16, H - 16);
      x.lineWidth = 2.5;
      x.strokeRect(22, 22, W - 44, H - 44);
      if (mode === 0) grain(x, 0.03, seed);
    }, { normal: 1.8 });
  return { top: make(PAL.lacquerBlack, 51), under: make(PAL.xunDeep, 53) };
}

/** 绶：彩条丝带 */
export function paintShou(q: number, aniso: number): TexSet {
  const W = 256;
  const H = 512;
  return triSet(W, H, q, aniso, (x, mode) => {
    const p = pens(mode);
    const cols = [p.red, p.gold, p.green, p.white, p.gold, p.red];
    for (let i = 0; i < 6; i++) {
      x.fillStyle = cols[i];
      x.fillRect((i * W) / 6, 0, W / 6 + 1, H);
    }
    // 横向的金线
    x.fillStyle = p.gold;
    for (let j = 0; j < 16; j++) x.fillRect(0, j * 32 + 12, W, 3);
    if (mode === 0) grain(x, 0.05, 57);
  }, { normal: 1.6 });
}

/** 玉：温润的青白，带一点沁色 */
export function paintJade(q: number, aniso: number): TexSet {
  const W = 256;
  const H = 256;
  return triSet(W, H, q, aniso, (x, mode) => {
    x.fillStyle = mode === 0 ? PAL.jade : mode === 1 ? ORM.wet : HGT.mid;
    x.fillRect(0, 0, W, H);
    if (mode === 0) {
      const rnd = mulberry32(61);
      for (let i = 0; i < 26; i++) {
        const cx = rnd() * W;
        const cy = rnd() * H;
        const r = 20 + rnd() * 60;
        const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
        const col = rnd() < 0.5 ? '#8fb79a' : '#b98a52';
        g.addColorStop(0, rgba(col, 0.22));
        g.addColorStop(1, rgba(col, 0));
        x.fillStyle = g;
        x.fillRect(cx - r, cy - r, r * 2, r * 2);
      }
      grain(x, 0.03, 63);
    }
  }, { wrapU: true });
}

/** 皮肤（颈、耳、手）：和脸同色 */
export function paintSkin(q: number, aniso: number): THREE.Texture {
  const W = 256;
  const H = 256;
  const { c, x } = mk(W, H, q);
  x.fillStyle = PAL.skin;
  x.fillRect(0, 0, W, H);
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, rgba(PAL.skinDeep, 0.35));
  g.addColorStop(0.4, rgba(PAL.skinDeep, 0));
  g.addColorStop(1, rgba(PAL.skinDeep, 0.25));
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  grain(x, 0.05, 67);
  return toTexture(c, { srgb: true, wrapU: true, aniso });
}

/** 冕冠的冠武：玄色，金线云纹，朱红箍 */
export function paintCap(q: number, aniso: number): TexSet {
  const W = 512;
  const H = 256;
  return triSet(W, H, q, aniso, (x, mode) => {
    const p = pens(mode);
    x.fillStyle = mode === 0 ? PAL.lacquerBlack : mode === 1 ? ORM.lacquer : HGT.lo;
    x.fillRect(0, 0, W, H);
    scatter(x, 0, 30, W, H - 100, 8, 2, 71, (cx, cy, i) => {
      cloud(x, cx, cy, 0.8, i * 0.9, p.gold, 2);
    });
    x.fillStyle = p.red;
    x.fillRect(0, H - 62, W, 62);
    meander(x, 0, H - 52, W, 40, 32, p.gold, 2.6);
    x.fillStyle = p.gold;
    x.fillRect(0, H - 68, W, 6);
    x.fillRect(0, 0, W, 8);
    if (mode === 0) grain(x, 0.03, 73);
  }, { normal: 1.8, wrapU: true });
}

/** 头发 / 冕旒丝线：纯色即可，这里只给一点丝光 */
export function paintSilk(q: number, aniso: number, color: string, seed: number): THREE.Texture {
  const W = 128;
  const H = 128;
  const { c, x } = mk(W, H, q);
  x.fillStyle = color;
  x.fillRect(0, 0, W, H);
  const rnd = mulberry32(seed);
  for (let i = 0; i < 90; i++) {
    x.strokeStyle = `rgba(255,255,255,${0.03 + 0.07 * rnd()})`;
    x.lineWidth = 1;
    const px = rnd() * W;
    x.beginPath();
    x.moveTo(px, 0);
    x.lineTo(px + (rnd() - 0.5) * 6, H);
    x.stroke();
  }
  return toTexture(c, { srgb: true, wrapU: true, aniso });
}
