/**
 * 《始皇帝的摇摇车》MiniMax M4 版 — 摇摇车与秦宫的贴图
 *
 * 摇摇车：劣质塑料——发黄、褪色、划痕、污渍、缝线、螺丝锈迹、熊孩子蜡笔涂鸦。
 * 秦宫：黑漆朱柱、金线云气、赭石壁画、青铜锈蚀、藻井莲瓣。
 * 全部现画，没有一张外部图片。
 */
import * as THREE from 'three';
import { PAL } from './config';
import { mulberry32 } from './math';
import {
  type Ctx, type Mode, type TexSet, FONT, HGT, ORM, blotches, cloud, cracks, dragon, flame, grain, meander, mk,
  moonDisc, mountain, rgba, scatter, scratches, stars, sunDisc, toTexture, triSet,
} from './texkit';
import {
  paintBixi, paintBoard, paintCap, paintFace, paintJade, paintRobeSleeve, paintRobeTorso, paintShou, paintSilk,
  paintSkin, paintSkirt, paintTrim,
} from './textures-emperor';

const WHITE = '#f2efe6';

/** 塑料的「旧」：发黄、污渍、划痕、橘皮纹。三张图共用同一套逻辑 */
function wear(x: Ctx, w: number, h: number, mode: Mode, seed: number, amount = 1): void {
  if (mode === 0) {
    blotches(x, w, h, seed + 1, 26, 60, 220, '#d2c6a6', 0.16 * amount); // 发黄
    blotches(x, w, h, seed + 2, 30, 30, 150, '#6d6457', 0.2 * amount); // 污渍
    blotches(x, w, h, seed + 3, 12, 80, 260, '#ffffff', 0.22 * amount); // 晒褪
    scratches(x, w, h, seed + 4, 260, '#ffffff', 0.5 * amount, 12, 110, 1.1);
    scratches(x, w, h, seed + 5, 90, '#5b5348', 0.35 * amount, 20, 160, 1.4);
  } else if (mode === 1) {
    blotches(x, w, h, seed + 2, 34, 30, 160, ORM.scuff, 0.75 * amount);
    blotches(x, w, h, seed + 3, 14, 80, 240, ORM.wet, 0.5 * amount);
    scratches(x, w, h, seed + 4, 260, ORM.scuff, 0.8 * amount, 12, 110, 1.3);
  } else {
    scratches(x, w, h, seed + 4, 260, HGT.lo, 0.7 * amount, 12, 110, 1.3);
    scratches(x, w, h, seed + 5, 90, HGT.lo, 0.5 * amount, 20, 160, 1.6);
    blotches(x, w, h, seed + 6, 40, 10, 50, HGT.hi, 0.12 * amount); // 橘皮
  }
}

/** 通用旧塑料（乘到材质颜色上） */
function paintPlasticWear(q: number, aniso: number): TexSet {
  const W = 1024;
  const H = 1024;
  return triSet(W, H, q, aniso, (x, mode) => {
    x.fillStyle = mode === 0 ? WHITE : mode === 1 ? ORM.plastic : HGT.mid;
    x.fillRect(0, 0, W, H);
    wear(x, W, H, mode, 101);
    if (mode === 0) grain(x, 0.05, 103);
  }, { normal: 1.6, repeat: [1, 1] });
}

/** 羊身：缝线、螺丝、锈水、贴纸 */
function paintSheepBody(q: number, aniso: number): TexSet {
  const W = 1024;
  const H = 1024;
  return triSet(W, H, q, aniso, (x, mode) => {
    x.fillStyle = mode === 0 ? PAL.plasticWhite : mode === 1 ? ORM.plastic : HGT.mid;
    x.fillRect(0, 0, W, H);
    wear(x, W, H, mode, 111, 1.1);
    // 合模线：脊背（u=0.5）与肚皮（u=0/1）
    const seam = (u: number): void => {
      const px = u * W;
      x.fillStyle = mode === 0 ? 'rgba(70,60,48,0.75)' : mode === 1 ? ORM.matte : HGT.lo;
      x.fillRect(px - 2.5, 0, 5, H);
      if (mode === 0) {
        x.fillStyle = 'rgba(255,255,255,0.35)';
        x.fillRect(px + 3, 0, 2, H);
      }
    };
    seam(0.5);
    seam(0);
    seam(1);
    // 螺丝 + 锈水
    const screw = (u: number, v: number): void => {
      const px = u * W;
      const py = (1 - v) * H;
      if (mode === 0) {
        const g = x.createLinearGradient(px, py, px, py + 90);
        g.addColorStop(0, 'rgba(150,84,38,0.5)');
        g.addColorStop(1, 'rgba(150,84,38,0)');
        x.fillStyle = g;
        x.fillRect(px - 5, py, 10, 90);
        x.fillStyle = '#8d8a84';
        x.beginPath();
        x.arc(px, py, 9, 0, Math.PI * 2);
        x.fill();
        x.strokeStyle = '#3d3a36';
        x.lineWidth = 2;
        x.stroke();
        x.beginPath();
        x.moveTo(px - 6, py);
        x.lineTo(px + 6, py);
        x.moveTo(px, py - 6);
        x.lineTo(px, py + 6);
        x.stroke();
      } else if (mode === 1) {
        x.fillStyle = ORM.gold;
        x.beginPath();
        x.arc(px, py, 9, 0, Math.PI * 2);
        x.fill();
      } else {
        x.fillStyle = HGT.hi;
        x.beginPath();
        x.arc(px, py, 9, 0, Math.PI * 2);
        x.fill();
        x.fillStyle = HGT.lo;
        x.fillRect(px - 6, py - 1, 12, 2);
      }
    };
    for (const u of [0.2, 0.3, 0.7, 0.8]) {
      screw(u, 0.3);
      screw(u, 0.62);
      screw(u, 0.86);
    }
    // 熊孩子的蜡笔：一顶歪歪扭扭的王冠
    if (mode === 0) {
      const cx = W * 0.3;
      const cy = H * 0.8;
      const rnd = mulberry32(117);
      x.lineCap = 'round';
      x.lineJoin = 'round';
      const scribble = (pts: [number, number][], color: string, lw: number): void => {
        x.strokeStyle = color;
        x.lineWidth = lw;
        for (let k = 0; k < 3; k++) {
          x.beginPath();
          pts.forEach(([px, py], i) => {
            const jx = (rnd() - 0.5) * 7;
            const jy = (rnd() - 0.5) * 7;
            if (i === 0) x.moveTo(px + jx, py + jy);
            else x.lineTo(px + jx, py + jy);
          });
          x.stroke();
        }
      };
      x.save();
      x.translate(cx, cy);
      scribble([[-70, 30], [-76, -30], [-40, 0], [-10, -44], [18, 0], [52, -32], [70, 30], [-70, 30]], 'rgba(226,178,40,0.85)', 7);
      scribble([[-22, 44], [-14, 52], [-6, 44], [2, 52], [10, 44], [18, 52], [26, 44]], 'rgba(200,50,40,0.8)', 5);
      x.restore();
      // 一颗掉了一半的星星贴纸
      x.fillStyle = 'rgba(232,90,60,0.9)';
      x.beginPath();
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2 - Math.PI / 2;
        const r = k % 2 === 0 ? 26 : 11;
        x.lineTo(W * 0.7 + Math.cos(a) * r, H * 0.76 + Math.sin(a) * r);
      }
      x.closePath();
      x.fill();
      x.fillStyle = WHITE;
      x.beginPath();
      x.moveTo(W * 0.7 + 4, H * 0.76 - 30);
      x.lineTo(W * 0.7 + 34, H * 0.76 - 12);
      x.lineTo(W * 0.7 + 30, H * 0.76 + 34);
      x.lineTo(W * 0.7 - 2, H * 0.76 + 30);
      x.closePath();
      x.fill();
      grain(x, 0.05, 119);
    }
  }, { normal: 1.8, wrapU: true });
}

/** 羊脸：豆豆眼、腮红、小嘴，外加一顶蜡笔王冠 */
function paintSheepFace(q: number, aniso: number): THREE.Texture {
  const W = 1024;
  const H = 1024;
  const { c, x } = mk(W, H, q);
  const S = W / (2 * Math.PI);
  x.fillStyle = PAL.plasticWhite;
  x.fillRect(0, 0, W, H);
  wear(x, W, H, 0, 121, 0.9);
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
  // 口鼻处略粉
  glow(0, -0.3, 0.42, 0.3, '#f0c9b4', 0.75);
  for (const s of [-1, 1]) {
    // 腮红
    glow(0.74 * s, -0.2, 0.17, 0.13, '#e8607a', 0.75);
    // 眼睛：黑豆 + 高光
    x.fillStyle = '#16110f';
    x.beginPath();
    x.ellipse(0.37 * s, 0.13, 0.15, 0.215, 0.06 * s, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = '#ffffff';
    x.beginPath();
    x.ellipse(0.37 * s - 0.045, 0.22, 0.055, 0.07, 0, 0, Math.PI * 2);
    x.fill();
    x.beginPath();
    x.arc(0.37 * s + 0.05, 0.04, 0.028, 0, Math.PI * 2);
    x.fill();
    // 眉
    x.strokeStyle = '#16110f';
    x.lineWidth = 0.026;
    x.lineCap = 'round';
    x.beginPath();
    x.moveTo(0.2 * s, 0.44);
    x.quadraticCurveTo(0.38 * s, 0.53, 0.56 * s, 0.43);
    x.stroke();
  }
  // 鼻
  x.fillStyle = '#c9785f';
  x.beginPath();
  x.moveTo(-0.075, -0.14);
  x.quadraticCurveTo(0, -0.2, 0.075, -0.14);
  x.quadraticCurveTo(0, -0.27, -0.075, -0.14);
  x.fill();
  // 嘴
  x.strokeStyle = '#5a2a22';
  x.lineWidth = 0.022;
  x.lineCap = 'round';
  x.beginPath();
  x.moveTo(0, -0.25);
  x.lineTo(0, -0.31);
  x.moveTo(-0.17, -0.3);
  x.quadraticCurveTo(-0.09, -0.43, 0, -0.31);
  x.quadraticCurveTo(0.09, -0.43, 0.17, -0.3);
  x.stroke();
  // 蜡笔王冠（画在右脸颊上方）
  x.lineJoin = 'round';
  x.lineCap = 'round';
  const rnd = mulberry32(127);
  const doodle = (pts: [number, number][], color: string, lw: number): void => {
    x.strokeStyle = color;
    x.lineWidth = lw;
    for (let k = 0; k < 3; k++) {
      x.beginPath();
      pts.forEach(([px, py], i) => {
        const jx = (rnd() - 0.5) * 0.03;
        const jy = (rnd() - 0.5) * 0.03;
        if (i === 0) x.moveTo(px + jx, py + jy);
        else x.lineTo(px + jx, py + jy);
      });
      x.stroke();
    }
  };
  doodle([[0.72, 0.62], [0.7, 0.86], [0.86, 0.72], [1.0, 0.94], [1.12, 0.72], [1.28, 0.84], [1.24, 0.6], [0.72, 0.62]], 'rgba(226,170,30,0.9)', 0.034);
  doodle([[0.86, 0.54], [0.92, 0.5], [0.98, 0.54], [1.04, 0.5], [1.1, 0.54]], 'rgba(205,50,40,0.85)', 0.024);
  x.restore();
  grain(x, 0.05, 129);
  return toTexture(c, { srgb: true, wrapU: true, aniso });
}

/** 底座：红塑料 + 黄条 + 星星 + 铭牌 + 喇叭网 */
function paintRideBase(q: number, aniso: number): TexSet {
  const W = 1024;
  const H = 1024;
  return triSet(W, H, q, aniso, (x, mode) => {
    x.fillStyle = mode === 0 ? PAL.plasticRed : mode === 1 ? ORM.plastic : HGT.mid;
    x.fillRect(0, 0, W, H);
    // 侧面：u∈[0.17,0.33] 与 [0.67,0.83]
    for (const [u0, u1] of [[0.16, 0.34], [0.66, 0.84]] as const) {
      const px = u0 * W;
      const pw = (u1 - u0) * W;
      // 黄色腰线
      x.fillStyle = mode === 0 ? PAL.plasticYellow : mode === 1 ? ORM.plastic : HGT.hi;
      x.fillRect(px, H * 0.2, pw, 34);
      x.fillRect(px, H * 0.72, pw, 34);
      x.fillStyle = mode === 0 ? '#2a6fc0' : mode === 1 ? ORM.plastic : HGT.mid;
      x.fillRect(px, H * 0.24, pw, 14);
      // 喇叭网
      if (mode === 0) {
        x.fillStyle = '#2a1512';
        for (let k = 0; k < 7; k++) x.fillRect(px + pw * 0.14, H * 0.36 + k * 16, pw * 0.3, 7);
      } else if (mode === 2) {
        x.fillStyle = HGT.lo;
        for (let k = 0; k < 7; k++) x.fillRect(px + pw * 0.14, H * 0.36 + k * 16, pw * 0.3, 7);
      }
      // 铭牌
      const nx = px + pw * 0.72;
      const ny = H * 0.5;
      if (mode === 0) {
        x.fillStyle = '#f3e7b8';
        x.beginPath();
        x.roundRect(nx - 56, ny - 40, 112, 80, 12);
        x.fill();
        x.strokeStyle = '#c2372b';
        x.lineWidth = 5;
        x.stroke();
        x.fillStyle = '#c2372b';
        x.font = `700 40px ${FONT}`;
        x.textAlign = 'center';
        x.textBaseline = 'middle';
        x.fillText('喜羊羊', nx, ny + 2);
      }
    }
    // 星星
    if (mode === 0) {
      x.fillStyle = '#f6d24a';
      for (let k = 0; k < 10; k++) {
        const px = (k % 2 ? 0.25 : 0.75) * W + ((k * 53) % 90) - 45;
        const py = H * (0.3 + 0.4 * ((k * 37) % 10) / 10);
        x.beginPath();
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
          const r = i % 2 === 0 ? 20 : 9;
          x.lineTo(px + Math.cos(a) * r, py + Math.sin(a) * r);
        }
        x.closePath();
        x.fill();
      }
    }
    wear(x, W, H, mode, 131, 0.75);
    if (mode === 0) {
      // 底部的泥
      const g = x.createLinearGradient(0, 0, W, 0);
      g.addColorStop(0, 'rgba(40,30,22,0.6)');
      g.addColorStop(0.12, 'rgba(40,30,22,0.1)');
      g.addColorStop(0.5, 'rgba(40,30,22,0)');
      g.addColorStop(0.88, 'rgba(40,30,22,0.1)');
      g.addColorStop(1, 'rgba(40,30,22,0.6)');
      x.fillStyle = g;
      x.fillRect(0, 0, W, H);
      grain(x, 0.06, 133);
    }
  }, { normal: 1.8, wrapU: true });
}

/** 投币箱正面：投币口、价目、警示贴 */
function paintCoinBox(q: number, aniso: number): TexSet {
  const W = 512;
  const H = 512;
  return triSet(W, H, q, aniso, (x, mode) => {
    x.fillStyle = mode === 0 ? '#d8b53a' : mode === 1 ? ORM.plastic : HGT.mid;
    x.fillRect(0, 0, W, H);
    if (mode === 0) {
      x.fillStyle = '#c2372b';
      x.beginPath();
      x.roundRect(28, 40, W * 0.6, 150, 18);
      x.fill();
      x.fillStyle = '#fff6dc';
      x.font = `700 84px ${FONT}`;
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.fillText('投币', 28 + W * 0.3, 118);
      // 投币口：金属面板 + 竖缝
      x.fillStyle = '#9a968c';
      x.beginPath();
      x.roundRect(W * 0.7, 44, W * 0.24, 150, 10);
      x.fill();
      x.strokeStyle = '#4c4942';
      x.lineWidth = 4;
      x.stroke();
      x.fillStyle = '#0d0b0a';
      x.fillRect(W * 0.805, 72, 12, 96);
      x.fillStyle = '#2a6fc0';
      x.font = `700 52px ${FONT}`;
      x.fillText('1 元 / 次', W / 2, 270);
      x.fillStyle = '#3a2a20';
      x.font = `600 30px ${FONT}`;
      x.fillText('请家长看护', W / 2, 350);
      x.strokeStyle = '#3a2a20';
      x.lineWidth = 4;
      x.strokeRect(120, 318, W - 240, 64);
    } else if (mode === 1) {
      x.fillStyle = ORM.gold;
      x.fillRect(W * 0.7, 44, W * 0.24, 150);
    }
    wear(x, W, H, mode, 141, 1.2);
    if (mode === 0) grain(x, 0.06, 143);
  }, { normal: 1.6 });
}

// ---------------------------------------------------------------------------
// 秦宫
// ---------------------------------------------------------------------------

/** 柱：黑漆大柱，朱红箍带描金云气，裂纹与积尘 */
function paintColumn(q: number, aniso: number): TexSet {
  const W = 1024;
  const H = 1024;
  return triSet(W, H, q, aniso, (x, mode) => {
    const gold = mode === 0 ? PAL.gold : mode === 1 ? ORM.gold : HGT.hi;
    x.fillStyle = mode === 0 ? PAL.lacquerBlack : mode === 1 ? ORM.lacquer : HGT.mid;
    x.fillRect(0, 0, W, H);
    if (mode === 0) {
      // 漆面的深浅
      const g = x.createLinearGradient(0, 0, W, 0);
      g.addColorStop(0, 'rgba(60,20,14,0.35)');
      g.addColorStop(0.5, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(60,20,14,0.35)');
      x.fillStyle = g;
      x.fillRect(0, 0, W, H);
    }
    // 朱红箍带
    const y0 = H * 0.12;
    const y1 = H * 0.26;
    x.fillStyle = mode === 0 ? PAL.lacquerRed : mode === 1 ? ORM.lacquer : HGT.hi;
    x.fillRect(0, y0, W, y1 - y0);
    x.fillStyle = gold;
    x.fillRect(0, y0 - 8, W, 8);
    x.fillRect(0, y1, W, 8);
    meander(x, 0, y0 + 14, W, 34, 46, gold, 3.5);
    scatter(x, 0, y0 + 62, W, y1 - y0 - 80, 7, 1, 151, (cx, cy, i) => {
      cloud(x, cx, cy, 1.25, i % 2 ? 0.3 : 2.9, gold, 3);
    });
    // 柱身下段的金云
    scatter(x, 0, H * 0.62, W, H * 0.2, 6, 2, 153, (cx, cy, i, j) => {
      cloud(x, cx, cy, 1.2, (i + j) * 0.9, mode === 0 ? '#6e4a1c' : gold, 2.6);
    });
    if (mode === 0) {
      cracks(x, W, H, 155, 70, '#3a2a22', 0.55, 0.85);
      // 柱脚的积尘与磨损
      const g = x.createLinearGradient(0, H * 0.8, 0, H);
      g.addColorStop(0, 'rgba(120,100,84,0)');
      g.addColorStop(1, 'rgba(120,100,84,0.5)');
      x.fillStyle = g;
      x.fillRect(0, H * 0.8, W, H * 0.2);
      blotches(x, W, H, 157, 24, 30, 120, '#6a584a', 0.2);
      grain(x, 0.04, 159);
    } else if (mode === 1) {
      blotches(x, W, H, 157, 30, 30, 140, ORM.matte, 0.6);
      cracks(x, W, H, 155, 70, ORM.matte, 0.8, 0.85);
    } else {
      cracks(x, W, H, 155, 70, HGT.lo, 0.9, 0.85);
    }
  }, { normal: 1.6, repeat: [2, 1], wrapU: true });
}

/** 地面：大块方砖，缝里嵌铜条 */
function paintFloor(q: number, aniso: number): TexSet {
  const W = 1024;
  const H = 1024;
  return triSet(W, H, q, aniso, (x, mode) => {
    x.fillStyle = mode === 0 ? PAL.stone : mode === 1 ? 'rgb(0,120,0)' : HGT.mid;
    x.fillRect(0, 0, W, H);
    const rnd = mulberry32(161);
    const n = 2;
    const s = W / n;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const t = rnd();
        if (mode === 0) {
          x.fillStyle = rgba(t < 0.5 ? '#4a4540' : '#2e2a27', 0.55);
          x.fillRect(i * s, j * s, s, s);
        } else if (mode === 1) {
          x.fillStyle = `rgb(0,${Math.round(90 + 70 * t)},0)`;
          x.fillRect(i * s, j * s, s, s);
        }
      }
    }
    if (mode === 0) {
      blotches(x, W, H, 163, 50, 30, 200, '#15120f', 0.3);
      blotches(x, W, H, 165, 30, 30, 160, '#6a6258', 0.16);
      cracks(x, W, H, 167, 26, '#0e0c0a', 0.5, 0.2);
      grain(x, 0.07, 169);
    }
    // 砖缝：铜条
    for (let k = 0; k <= n; k++) {
      const p = k * s;
      x.fillStyle = mode === 0 ? '#3d3020' : mode === 1 ? ORM.bronze : HGT.lo;
      x.fillRect(p - 5, 0, 10, H);
      x.fillRect(0, p - 5, W, 10);
      if (mode === 0) {
        x.fillStyle = 'rgba(190,150,80,0.35)';
        x.fillRect(p - 1.5, 0, 3, H);
        x.fillRect(0, p - 1.5, W, 3);
      }
    }
  }, { normal: 2.2 });
}

/** 台基束腰：石雕回纹与云气 */
function paintDais(q: number, aniso: number): TexSet {
  const W = 1024;
  const H = 256;
  return triSet(W, H, q, aniso, (x, mode) => {
    const line = mode === 0 ? '#1c1917' : mode === 1 ? ORM.matte : HGT.lo;
    x.fillStyle = mode === 0 ? '#4a443d' : mode === 1 ? 'rgb(0,190,0)' : HGT.mid;
    x.fillRect(0, 0, W, H);
    if (mode === 0) {
      blotches(x, W, H, 171, 40, 20, 120, '#1f1c19', 0.35);
      blotches(x, W, H, 173, 24, 20, 100, '#7a7266', 0.2);
      grain(x, 0.08, 175);
    }
    x.fillStyle = line;
    x.fillRect(0, 0, W, 14);
    x.fillRect(0, H - 14, W, 14);
    x.fillRect(0, 50, W, 6);
    x.fillRect(0, H - 56, W, 6);
    meander(x, 0, 20, W, 26, 40, line, 4);
    meander(x, 0, H - 46, W, 26, 40, line, 4);
    scatter(x, 0, 70, W, H - 140, 8, 1, 177, (cx, cy, i) => {
      cloud(x, cx, cy, 1.5, i % 2 ? 0.2 : 3.0, line, 4.5);
    });
  }, { normal: 3 });
}

/** 墙：朱红灰泥，下有黑墙裙，上有描金云气带 */
function paintWall(q: number, aniso: number): TexSet {
  const W = 1024;
  const H = 1024;
  return triSet(W, H, q, aniso, (x, mode) => {
    const gold = mode === 0 ? PAL.gold : mode === 1 ? ORM.gold : HGT.hi;
    x.fillStyle = mode === 0 ? PAL.plaster : mode === 1 ? 'rgb(0,205,0)' : HGT.mid;
    x.fillRect(0, 0, W, H);
    if (mode === 0) {
      blotches(x, W, H, 181, 60, 40, 240, '#3c1611', 0.35);
      blotches(x, W, H, 183, 40, 30, 200, '#9a4636', 0.2);
      // 水渍
      const rnd = mulberry32(185);
      for (let i = 0; i < 26; i++) {
        const px = rnd() * W;
        const len = 200 + rnd() * 500;
        const g = x.createLinearGradient(0, 0, 0, len);
        g.addColorStop(0, 'rgba(30,12,9,0.4)');
        g.addColorStop(1, 'rgba(30,12,9,0)');
        x.fillStyle = g;
        x.fillRect(px, 0, 6 + rnd() * 18, len);
      }
      cracks(x, W, H, 187, 30, '#220c09', 0.5, 0.5);
      grain(x, 0.06, 189);
    }
    // 墙裙
    x.fillStyle = mode === 0 ? PAL.lacquerBlack : mode === 1 ? ORM.lacquer : HGT.hi;
    x.fillRect(0, H * 0.82, W, H * 0.18);
    x.fillStyle = gold;
    x.fillRect(0, H * 0.82 - 6, W, 6);
    meander(x, 0, H * 0.84, W, 40, 50, gold, 3.5);
    // 云气带
    const y0 = H * 0.08;
    x.fillStyle = mode === 0 ? '#3a1512' : mode === 1 ? ORM.lacquer : HGT.lo;
    x.fillRect(0, y0, W, 150);
    x.fillStyle = gold;
    x.fillRect(0, y0 - 6, W, 6);
    x.fillRect(0, y0 + 150, W, 6);
    scatter(x, 0, y0 + 20, W, 110, 7, 1, 191, (cx, cy, i) => {
      cloud(x, cx, cy, 1.7, i % 2 ? 0.25 : 2.95, gold, 3.5);
    });
  }, { normal: 1.4, repeat: [1, 1] });
}

/** 后墙大壁画：日月、龙、车马出行（秦俑式的黑红剪影） */
function paintMural(q: number, aniso: number): THREE.Texture {
  const W = 2048;
  const H = 1024;
  const { c, x } = mk(W, H, q);
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#5c2b20');
  g.addColorStop(0.5, '#7d3d2c');
  g.addColorStop(1, '#4d241b');
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  blotches(x, W, H, 3, 70, 40, 200, '#2a120d', 0.25);
  blotches(x, W, H, 4, 40, 30, 150, '#a8643f', 0.14);
  const ink = '#17110f';
  const red = '#c8402c';
  const bone = '#e6dcc6';
  const gold = PAL.gold;
  // 边饰
  x.fillStyle = ink;
  x.fillRect(0, 0, W, 72);
  x.fillRect(0, H - 72, W, 72);
  meander(x, 0, 16, W, 40, 56, gold, 4);
  meander(x, 0, H - 56, W, 40, 56, gold, 4);
  // 日月
  sunDisc(x, 300, 250, 112, red, ink, 9);
  moonDisc(x, W - 300, 250, 112, bone, ink, 9);
  // 云气
  for (let i = 0; i < 17; i++) {
    const col = i % 3 === 0 ? bone : i % 3 === 1 ? gold : ink;
    cloud(x, 90 + i * 118 + (i % 2) * 40, 190 + Math.sin(i * 0.9) * 70, 2.7, (i % 3) * 0.5 - 0.3, col, 7);
  }
  for (let i = 0; i < 15; i++) {
    cloud(x, 120 + i * 130, 560 + Math.cos(i * 1.3) * 30, 2.0, (i % 2) * 2.6, i % 2 ? red : ink, 5);
  }
  // 龙
  dragon(x, W * 0.5, 400, 4.4, 0.02, ink, 7, red);
  dragon(x, W * 0.5 - 560, 360, 2.7, 3.3, ink, 6, red);
  dragon(x, W * 0.5 + 560, 360, 2.7, -0.2, ink, 6, red);
  // 山
  mountain(x, 220, 700, 2.6, ink, 4);
  mountain(x, W - 220, 700, 2.6, ink, 4);
  stars(x, W * 0.5, 170, 2.2, gold, 4);

  // —— 车马出行 ——
  const baseY = H - 96;
  const figure = (cx: number, s: number): void => {
    x.fillStyle = ink;
    x.strokeStyle = ink;
    x.lineWidth = 6 * s;
    x.lineCap = 'round';
    x.beginPath();
    x.moveTo(cx - 7 * s, baseY);
    x.lineTo(cx - 3 * s, baseY - 40 * s);
    x.moveTo(cx + 7 * s, baseY);
    x.lineTo(cx + 3 * s, baseY - 40 * s);
    x.stroke();
    x.beginPath();
    x.moveTo(cx - 15 * s, baseY - 34 * s);
    x.lineTo(cx - 10 * s, baseY - 82 * s);
    x.lineTo(cx + 10 * s, baseY - 82 * s);
    x.lineTo(cx + 15 * s, baseY - 34 * s);
    x.closePath();
    x.fill();
    x.beginPath();
    x.arc(cx, baseY - 94 * s, 10 * s, 0, Math.PI * 2);
    x.fill();
    x.fillRect(cx - 5 * s, baseY - 112 * s, 10 * s, 10 * s);
    x.lineWidth = 3.5 * s;
    x.beginPath();
    x.moveTo(cx + 17 * s, baseY);
    x.lineTo(cx + 17 * s, baseY - 150 * s);
    x.stroke();
    x.beginPath();
    x.moveTo(cx + 17 * s, baseY - 140 * s);
    x.lineTo(cx + 36 * s, baseY - 132 * s);
    x.stroke();
  };
  const horse = (hx: number, s: number): void => {
    x.fillStyle = red;
    x.beginPath();
    x.ellipse(hx, baseY - 54 * s, 24 * s, 12 * s, 0, 0, Math.PI * 2);
    x.fill();
    x.beginPath();
    x.moveTo(hx + 14 * s, baseY - 60 * s);
    x.lineTo(hx + 30 * s, baseY - 92 * s);
    x.lineTo(hx + 40 * s, baseY - 84 * s);
    x.lineTo(hx + 26 * s, baseY - 50 * s);
    x.closePath();
    x.fill();
    x.beginPath();
    x.ellipse(hx + 38 * s, baseY - 88 * s, 10 * s, 5.5 * s, 0.5, 0, Math.PI * 2);
    x.fill();
    x.strokeStyle = red;
    x.lineWidth = 5 * s;
    x.lineCap = 'round';
    for (const lx of [-15, -6, 9, 17]) {
      x.beginPath();
      x.moveTo(hx + lx * s, baseY - 46 * s);
      x.lineTo(hx + (lx + 2) * s, baseY);
      x.stroke();
    }
    x.lineWidth = 3.5 * s;
    x.beginPath();
    x.moveTo(hx - 22 * s, baseY - 58 * s);
    x.quadraticCurveTo(hx - 38 * s, baseY - 52 * s, hx - 34 * s, baseY - 28 * s);
    x.stroke();
  };
  const chariot = (cx: number, s: number): void => {
    x.fillStyle = ink;
    x.fillRect(cx - 36 * s, baseY - 62 * s, 66 * s, 36 * s);
    x.strokeStyle = ink;
    x.lineWidth = 4.5 * s;
    for (const wx of [cx - 18 * s, cx + 20 * s]) {
      x.beginPath();
      x.arc(wx, baseY - 26 * s, 26 * s, 0, Math.PI * 2);
      x.stroke();
      x.lineWidth = 2 * s;
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        x.beginPath();
        x.moveTo(wx, baseY - 26 * s);
        x.lineTo(wx + Math.cos(a) * 26 * s, baseY - 26 * s + Math.sin(a) * 26 * s);
        x.stroke();
      }
      x.lineWidth = 4.5 * s;
    }
    x.fillStyle = red;
    x.beginPath();
    x.moveTo(cx - 50 * s, baseY - 124 * s);
    x.quadraticCurveTo(cx, baseY - 170 * s, cx + 50 * s, baseY - 124 * s);
    x.closePath();
    x.fill();
    x.strokeStyle = ink;
    x.lineWidth = 3.5 * s;
    x.beginPath();
    x.moveTo(cx, baseY - 124 * s);
    x.lineTo(cx, baseY - 62 * s);
    x.stroke();
    for (const hx of [cx + 70 * s, cx + 98 * s, cx + 126 * s]) horse(hx, s);
    x.fillStyle = ink;
    x.fillRect(cx - 30 * s, baseY - 90 * s, 22 * s, 30 * s);
    x.beginPath();
    x.arc(cx - 19 * s, baseY - 100 * s, 9 * s, 0, Math.PI * 2);
    x.fill();
  };
  chariot(420, 1.25);
  chariot(W - 640, 1.25);
  for (let i = 0; i < 12; i++) figure(790 + i * 40, 1.0);
  // 剥落
  blotches(x, W, H, 9, 70, 16, 80, '#6b3326', 0.6);
  blotches(x, W, H, 10, 30, 30, 120, '#7d3d2c', 0.5);
  cracks(x, W, H, 11, 40, '#1e0d09', 0.45, 0.4);
  grain(x, 0.07, 13);
  return toTexture(c, { srgb: true, aniso });
}

/** 藻井：方井套叠，莲瓣重重，中心明镜里盘着一条龙 */
function paintCaisson(q: number, aniso: number): THREE.Texture {
  const W = 1024;
  const H = 1024;
  const { c, x } = mk(W, H, q);
  x.fillStyle = '#14302d';
  x.fillRect(0, 0, W, H);
  const gold = PAL.gold;
  const rnd = mulberry32(193);
  x.save();
  x.translate(W / 2, H / 2);
  for (let k = 0; k < 4; k++) {
    const r = 470 - k * 100;
    x.save();
    x.rotate((k * Math.PI) / 4);
    x.fillStyle = k % 2 ? '#6e1b15' : '#1b3a37';
    x.fillRect(-r, -r, r * 2, r * 2);
    x.strokeStyle = gold;
    x.lineWidth = 9;
    x.strokeRect(-r, -r, r * 2, r * 2);
    x.lineWidth = 3;
    x.strokeRect(-r + 16, -r + 16, r * 2 - 32, r * 2 - 32);
    // 莲瓣
    const n = 9 - k;
    const step = (r * 2 - 70) / n;
    for (let i = 0; i < n; i++) {
      for (const [sx, sy, rot] of [[-r + 35 + step * (i + 0.5), -r + 44, 0], [r - 44, -r + 35 + step * (i + 0.5), Math.PI / 2], [r - 35 - step * (i + 0.5), r - 44, Math.PI], [-r + 44, r - 35 - step * (i + 0.5), -Math.PI / 2]] as const) {
        x.save();
        x.translate(sx, sy);
        x.rotate(rot);
        x.fillStyle = i % 2 ? '#d8cdb4' : '#b3271b';
        x.strokeStyle = gold;
        x.lineWidth = 2.5;
        x.beginPath();
        x.moveTo(-step * 0.42, 14);
        x.quadraticCurveTo(-step * 0.46, -18, 0, -40);
        x.quadraticCurveTo(step * 0.46, -18, step * 0.42, 14);
        x.closePath();
        x.fill();
        x.stroke();
        x.restore();
      }
    }
    x.restore();
  }
  x.fillStyle = '#0d1c1d';
  x.beginPath();
  x.arc(0, 0, 168, 0, Math.PI * 2);
  x.fill();
  x.strokeStyle = gold;
  x.lineWidth = 12;
  x.stroke();
  x.lineWidth = 4;
  x.beginPath();
  x.arc(0, 0, 150, 0, Math.PI * 2);
  x.stroke();
  dragon(x, 0, 4, 1.55, 0.25, gold, 6, '#0d1c1d');
  x.restore();
  // 边饰
  x.strokeStyle = gold;
  x.lineWidth = 12;
  x.strokeRect(10, 10, W - 20, H - 20);
  meander(x, 30, 26, W - 60, 30, 48, gold, 3);
  meander(x, 30, H - 56, W - 60, 30, 48, gold, 3);
  // 旧：蒙尘、剥落
  for (let i = 0; i < 40; i++) {
    const px = rnd() * W;
    const py = rnd() * H;
    const r = 20 + rnd() * 70;
    const g = x.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, 'rgba(20,16,14,0.45)');
    g.addColorStop(1, 'rgba(20,16,14,0)');
    x.fillStyle = g;
    x.fillRect(px - r, py - r, r * 2, r * 2);
  }
  grain(x, 0.05, 195);
  return toTexture(c, { srgb: true, aniso });
}

/** 平棊（天花格子）：青绿地，金线莲花团窠 */
function paintCoffer(q: number, aniso: number): THREE.Texture {
  const W = 256;
  const H = 256;
  const { c, x } = mk(W, H, q);
  x.fillStyle = '#173330';
  x.fillRect(0, 0, W, H);
  x.strokeStyle = PAL.gold;
  x.lineWidth = 6;
  x.strokeRect(8, 8, W - 16, H - 16);
  x.lineWidth = 2;
  x.strokeRect(22, 22, W - 44, H - 44);
  x.save();
  x.translate(W / 2, H / 2);
  for (let i = 0; i < 12; i++) {
    x.save();
    x.rotate((i / 12) * Math.PI * 2);
    x.fillStyle = i % 2 ? '#7c1f17' : '#d8cdb4';
    x.strokeStyle = PAL.gold;
    x.lineWidth = 1.5;
    x.beginPath();
    x.moveTo(-13, -22);
    x.quadraticCurveTo(-17, -58, 0, -78);
    x.quadraticCurveTo(17, -58, 13, -22);
    x.closePath();
    x.fill();
    x.stroke();
    x.restore();
  }
  x.fillStyle = PAL.gold;
  x.beginPath();
  x.arc(0, 0, 20, 0, Math.PI * 2);
  x.fill();
  x.fillStyle = '#173330';
  x.beginPath();
  x.arc(0, 0, 11, 0, Math.PI * 2);
  x.fill();
  x.restore();
  for (const [cx, cy, rot] of [[50, 50, 0.8], [W - 50, 50, 2.4], [50, H - 50, -0.8], [W - 50, H - 50, -2.4]] as const) {
    cloud(x, cx, cy, 0.6, rot, 'rgba(201,154,63,0.8)', 2);
  }
  grain(x, 0.05, 265);
  return toTexture(c, { srgb: true, aniso });
}

/** 青铜：铜绿与褐色，饰雷纹带 */
function paintBronze(q: number, aniso: number): TexSet {
  const W = 512;
  const H = 512;
  return triSet(W, H, q, aniso, (x, mode) => {
    x.fillStyle = mode === 0 ? '#4d4a34' : mode === 1 ? ORM.bronze : HGT.mid;
    x.fillRect(0, 0, W, H);
    if (mode === 0) {
      blotches(x, W, H, 201, 60, 20, 110, '#5f8f7c', 0.42);
      blotches(x, W, H, 203, 40, 20, 90, '#2a2318', 0.4);
      blotches(x, W, H, 205, 20, 20, 70, '#8a6a34', 0.3);
      grain(x, 0.08, 207);
    } else if (mode === 1) {
      blotches(x, W, H, 201, 60, 20, 110, ORM.matte, 0.7);
    } else {
      blotches(x, W, H, 201, 60, 10, 50, HGT.hi, 0.3);
    }
    const line = mode === 0 ? '#2a2a1e' : mode === 1 ? ORM.matte : HGT.hi;
    meander(x, 0, 60, W, 60, 48, line, 5);
    meander(x, 0, H - 120, W, 60, 48, line, 5);
    scatter(x, 0, 170, W, 170, 5, 2, 209, (cx, cy, i, j) => {
      cloud(x, cx, cy, 1.5, (i + j) * 1.1, line, 5);
    });
  }, { normal: 2.4, repeat: [1, 1], wrapU: true });
}

/** 旌旗：玄地金字 */
function paintBanner(q: number, aniso: number, text: string): THREE.Texture {
  const W = 512;
  const H = 1536;
  const { c, x } = mk(W, H, q);
  x.fillStyle = '#141013';
  x.fillRect(0, 0, W, H);
  x.fillStyle = PAL.xunDeep;
  x.fillRect(0, 0, 40, H);
  x.fillRect(W - 40, 0, 40, H);
  x.fillStyle = PAL.gold;
  x.fillRect(40, 0, 5, H);
  x.fillRect(W - 45, 0, 5, H);
  x.fillRect(0, 0, W, 8);
  scatter(x, 60, 60, W - 120, H - 120, 3, 8, 211 + text.length, (cx, cy, i, j) => {
    if ((i + j) % 2 === 0) cloud(x, cx, cy, 1.3, (i * 2 + j) * 0.8, 'rgba(201,154,63,0.55)', 3);
  });
  x.fillStyle = PAL.gold;
  x.font = `700 230px ${FONT}`;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  const n = text.length;
  const step = Math.min(300, (H - 520) / n);
  for (let i = 0; i < n; i++) x.fillText(text[i], W / 2, 240 + i * step);
  // 旗尾的金龙
  dragon(x, W / 2, H - 190, 1.5, 0, PAL.gold, 5, '#141013');
  blotches(x, W, H, 213, 30, 30, 160, '#2e2420', 0.35);
  cracks(x, W, H, 215, 20, '#000', 0.3, 0.5);
  grain(x, 0.05, 217);
  return toTexture(c, { srgb: true, aniso });
}

/** 屏风：五扇，黑漆描金龙 */
function paintScreen(q: number, aniso: number): THREE.Texture {
  const W = 2048;
  const H = 1024;
  const { c, x } = mk(W, H, q);
  x.fillStyle = PAL.xunDeep;
  x.fillRect(0, 0, W, H);
  const n = 5;
  const pw = W / n;
  for (let k = 0; k < n; k++) {
    const px = k * pw;
    x.fillStyle = '#120e0f';
    x.fillRect(px + 16, 16, pw - 32, H - 32);
    x.strokeStyle = PAL.gold;
    x.lineWidth = 5;
    x.strokeRect(px + 26, 26, pw - 52, H - 52);
    x.save();
    x.beginPath();
    x.rect(px + 30, 30, pw - 60, H - 60);
    x.clip();
    const mid = k === 2;
    dragon(x, px + pw / 2, H * (mid ? 0.42 : 0.5), mid ? 2.4 : 1.7, -Math.PI / 2 + (k - 2) * 0.12, PAL.gold, mid ? 6 : 5, '#120e0f');
    scatter(x, px + 40, 60, pw - 80, H - 120, 2, 6, 221 + k, (cx, cy, i, j) => {
      cloud(x, cx, cy, 1.3, (i + j * 2 + k) * 0.9, (i + j + k) % 3 === 0 ? PAL.xun : 'rgba(201,154,63,0.8)', 3.4);
    });
    // 屏心下方的山与海
    mountain(x, px + pw / 2, H - 70, 2.2, 'rgba(201,154,63,0.75)', 3);
    x.restore();
  }
  blotches(x, W, H, 223, 40, 40, 200, '#2a201c', 0.3);
  cracks(x, W, H, 225, 30, '#000', 0.3, 0.5);
  grain(x, 0.05, 227);
  return toTexture(c, { srgb: true, aniso });
}

/** 额枋：朱地金云，两端玄色箍头 */
function paintBeam(q: number, aniso: number): TexSet {
  const W = 1024;
  const H = 256;
  return triSet(W, H, q, aniso, (x, mode) => {
    const gold = mode === 0 ? PAL.gold : mode === 1 ? ORM.gold : HGT.hi;
    x.fillStyle = mode === 0 ? PAL.lacquerRed : mode === 1 ? ORM.lacquer : HGT.mid;
    x.fillRect(0, 0, W, H);
    x.fillStyle = mode === 0 ? PAL.lacquerBlack : mode === 1 ? ORM.lacquer : HGT.lo;
    x.fillRect(0, 0, 120, H);
    x.fillRect(W - 120, 0, 120, H);
    x.fillStyle = gold;
    x.fillRect(120, 0, 6, H);
    x.fillRect(W - 126, 0, 6, H);
    x.fillRect(0, 0, W, 8);
    x.fillRect(0, H - 8, W, 8);
    meander(x, 10, 40, 100, H - 80, 40, gold, 3);
    meander(x, W - 110, 40, 100, H - 80, 40, gold, 3);
    scatter(x, 160, 40, W - 320, H - 80, 6, 1, 231, (cx, cy, i) => {
      cloud(x, cx, cy, 1.8, i % 2 ? 0.25 : 2.95, gold, 4);
    });
    if (mode === 0) {
      cracks(x, W, H, 233, 30, '#2a0c08', 0.5, 0.2);
      grain(x, 0.05, 235);
    }
  }, { normal: 1.4, repeat: [1, 1] });
}

/** 木作（斗拱、枋）：暗红漆木纹 */
function paintWood(q: number, aniso: number): TexSet {
  const W = 512;
  const H = 512;
  return triSet(W, H, q, aniso, (x, mode) => {
    x.fillStyle = mode === 0 ? '#4a1711' : mode === 1 ? 'rgb(0,140,0)' : HGT.mid;
    x.fillRect(0, 0, W, H);
    const rnd = mulberry32(241);
    for (let i = 0; i < 160; i++) {
      const px = rnd() * W;
      x.strokeStyle = mode === 0 ? `rgba(${rnd() < 0.5 ? '20,6,4' : '120,50,34'},${0.15 + 0.25 * rnd()})` : mode === 1 ? 'rgba(0,200,0,0.3)' : `rgba(${rnd() < 0.5 ? '0,0,0' : '255,255,255'},0.25)`;
      x.lineWidth = 1 + rnd() * 2;
      x.beginPath();
      x.moveTo(px, 0);
      x.bezierCurveTo(px + (rnd() - 0.5) * 30, H * 0.3, px + (rnd() - 0.5) * 30, H * 0.6, px + (rnd() - 0.5) * 20, H);
      x.stroke();
    }
    if (mode === 0) {
      blotches(x, W, H, 243, 20, 30, 120, '#1c0806', 0.35);
      grain(x, 0.06, 245);
    }
  }, { normal: 1.6, repeat: [1, 1] });
}

/** 御道红毯：金边回纹，被踩得发暗 */
function paintCarpet(q: number, aniso: number): TexSet {
  const W = 512;
  const H = 1024;
  return triSet(W, H, q, aniso, (x, mode) => {
    const gold = mode === 0 ? PAL.gold : mode === 1 ? ORM.gold : HGT.hi;
    x.fillStyle = mode === 0 ? '#6a1614' : mode === 1 ? ORM.cloth : HGT.mid;
    x.fillRect(0, 0, W, H);
    x.fillStyle = gold;
    x.fillRect(0, 0, 20, H);
    x.fillRect(W - 20, 0, 20, H);
    x.save();
    x.translate(34, 0);
    meander(x, 0, 0, 36, H, 36, gold, 3);
    x.restore();
    x.save();
    x.translate(W - 70, 0);
    meander(x, 0, 0, 36, H, 36, gold, 3);
    x.restore();
    scatter(x, 110, 0, W - 220, H, 2, 7, 251, (cx, cy, i, j) => {
      cloud(x, cx, cy, 1.2, (i + j) * 1.3, gold, 2.6);
    });
    if (mode === 0) {
      const g = x.createLinearGradient(0, 0, W, 0);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.5, 'rgba(0,0,0,0.35)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = g;
      x.fillRect(0, 0, W, H);
      blotches(x, W, H, 253, 30, 30, 140, '#1a0a08', 0.35);
      grain(x, 0.09, 255);
    }
  }, { normal: 1.2, repeat: [1, 1] });
}

/** 环境贴图（等距柱状）：暖顶光、两侧冷窗、几点灯火 */
function paintEnv(q: number): THREE.Texture {
  const W = 512;
  const H = 256;
  const { c, x } = mk(W, H, q);
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#3a2620');
  g.addColorStop(0.42, '#3a1c17');
  g.addColorStop(0.56, '#1d100e');
  g.addColorStop(1, '#090606');
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  const blob = (px: number, py: number, r: number, color: string, a: number): void => {
    const gr = x.createRadialGradient(px, py, 0, px, py, r);
    gr.addColorStop(0, rgba(color, a));
    gr.addColorStop(1, rgba(color, 0));
    x.fillStyle = gr;
    x.fillRect(px - r, py - r, r * 2, r * 2);
  };
  blob(256, 26, 130, '#ffd9ae', 0.75); // 天窗
  blob(384, 96, 80, '#ffb070', 0.55); // 正面暖光
  blob(60, 104, 70, '#9fb8e6', 0.45); // 侧窗冷光
  blob(452, 104, 70, '#9fb8e6', 0.45);
  blob(140, 116, 34, '#ff8a3c', 0.6); // 灯
  blob(320, 118, 30, '#ff8a3c', 0.6);
  blob(220, 120, 26, '#ff5a3c', 0.4);
  const t = toTexture(c, { srgb: true, aniso: 1 });
  t.mapping = THREE.EquirectangularReflectionMapping;
  return t;
}

/** 尘埃 / 光晕用的柔边圆点 */
function paintDot(size: number, inner: number): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const x = c.getContext('2d');
  if (!x) throw new Error('2D canvas 不可用');
  const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(inner, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, size, size);
  return toTexture(c, { srgb: true, aniso: 1 });
}

/** 梦核光柱的条纹：沿 v 方向渐隐（v=1 最亮），u 方向有疏密 */
function paintShaft(): THREE.Texture {
  const W = 128;
  const H = 256;
  const { c, x } = mk(W, H, 1);
  const rnd = mulberry32(261);
  for (let i = 0; i < 44; i++) {
    const px = rnd() * W;
    const w = 2 + rnd() * 12;
    const g = x.createLinearGradient(px - w, 0, px + w, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.5, `rgba(255,255,255,${0.12 + 0.34 * rnd()})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(px - w, 0, w * 2, H);
  }
  // 两侧收边
  const edge = x.createLinearGradient(0, 0, W, 0);
  edge.addColorStop(0, 'rgba(0,0,0,1)');
  edge.addColorStop(0.18, 'rgba(0,0,0,0)');
  edge.addColorStop(0.82, 'rgba(0,0,0,0)');
  edge.addColorStop(1, 'rgba(0,0,0,1)');
  x.globalCompositeOperation = 'destination-out';
  x.fillStyle = edge;
  x.fillRect(0, 0, W, H);
  // 上亮下淡
  const fade = x.createLinearGradient(0, 0, 0, H);
  fade.addColorStop(0, 'rgba(0,0,0,0)');
  fade.addColorStop(0.06, 'rgba(0,0,0,0)');
  fade.addColorStop(0.2, 'rgba(0,0,0,0.75)');
  fade.addColorStop(1, 'rgba(0,0,0,1)');
  x.fillStyle = fade;
  x.fillRect(0, 0, W, H);
  x.globalCompositeOperation = 'source-over';
  const t = toTexture(c, { srgb: true, aniso: 1 });
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

// ---------------------------------------------------------------------------
// 汇总
// ---------------------------------------------------------------------------
export interface Textures {
  face: THREE.Texture;
  skin: THREE.Texture;
  robeTorso: TexSet;
  robeSleeve: TexSet;
  skirt: TexSet;
  bixi: TexSet;
  trim: TexSet;
  shou: TexSet;
  boardTop: TexSet;
  boardUnder: TexSet;
  cap: TexSet;
  jade: TexSet;
  silk: THREE.Texture;
  plasticWear: TexSet;
  sheepBody: TexSet;
  sheepFace: THREE.Texture;
  rideBase: TexSet;
  coinBox: TexSet;
  column: TexSet;
  floor: TexSet;
  dais: TexSet;
  wall: TexSet;
  mural: THREE.Texture;
  caisson: THREE.Texture;
  coffer: THREE.Texture;
  bronze: TexSet;
  banners: THREE.Texture[];
  screen: THREE.Texture;
  beam: TexSet;
  wood: TexSet;
  carpet: TexSet;
  env: THREE.Texture;
  dust: THREE.Texture;
  glow: THREE.Texture;
  shaft: THREE.Texture;
  dispose(): void;
}

/** q：贴图分辨率系数（移动端 0.5） */
export function makeTextures(q: number, aniso: number): Textures {
  const board = paintBoard(q, aniso);
  const t: Textures = {
    face: paintFace(q, aniso),
    skin: paintSkin(q, aniso),
    robeTorso: paintRobeTorso(q, aniso),
    robeSleeve: paintRobeSleeve(q, aniso),
    skirt: paintSkirt(q, aniso),
    bixi: paintBixi(q, aniso),
    trim: paintTrim(q, aniso),
    shou: paintShou(q, aniso),
    boardTop: board.top,
    boardUnder: board.under,
    cap: paintCap(q, aniso),
    jade: paintJade(q, aniso),
    silk: paintSilk(q, aniso, '#b3271b', 71),
    plasticWear: paintPlasticWear(q, aniso),
    sheepBody: paintSheepBody(q, aniso),
    sheepFace: paintSheepFace(q, aniso),
    rideBase: paintRideBase(q, aniso),
    coinBox: paintCoinBox(q, aniso),
    column: paintColumn(q, aniso),
    floor: paintFloor(q, aniso),
    dais: paintDais(q, aniso),
    wall: paintWall(q, aniso),
    mural: paintMural(q, aniso),
    caisson: paintCaisson(q, aniso),
    coffer: paintCoffer(q, aniso),
    bronze: paintBronze(q, aniso),
    banners: [paintBanner(q, aniso, '受命于天'), paintBanner(q, aniso, '既寿永昌')],
    screen: paintScreen(q, aniso),
    beam: paintBeam(q, aniso),
    wood: paintWood(q, aniso),
    carpet: paintCarpet(q, aniso),
    env: paintEnv(q),
    dust: paintDot(64, 0.35),
    glow: paintDot(128, 0.2),
    shaft: paintShaft(),
    dispose() {
      const all = new Set<THREE.Texture>();
      const add = (v: TexSet | THREE.Texture | THREE.Texture[]): void => {
        if (Array.isArray(v)) v.forEach((e) => all.add(e));
        else if (v instanceof THREE.Texture) all.add(v);
        else {
          all.add(v.map);
          if (v.orm) all.add(v.orm);
          if (v.normal) all.add(v.normal);
        }
      };
      for (const v of Object.values(t)) {
        if (v && typeof v === 'object' && !(v instanceof Function)) add(v as TexSet | THREE.Texture | THREE.Texture[]);
      }
      for (const tex of all) tex.dispose();
    },
  };
  return t;
}
