/**
 * 全程序化 Canvas 贴图：塑料做旧、秦砖地面、壁画、十二章衮服、
 * 皮肤、玉、青铜、旌旗、藻井、粒子精灵，以及给头颅雕刻用的
 * 面部高度场。零外部资源，全部确定性（同种子同像素）。
 */
import * as THREE from 'three';
import { makeRng } from './kinematics';

type Ctx = CanvasRenderingContext2D;

function makeCanvas(w: number, h: number): { cv: HTMLCanvasElement; ctx: Ctx } {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d')!;
  return { cv, ctx };
}

function tex(cv: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(cv);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** 细颗粒噪声覆层 */
function grain(ctx: Ctx, w: number, h: number, rng: () => number, alpha: number, dark = true): void {
  for (let i = 0; i < w * h * 0.08; i++) {
    const x = rng() * w, y = rng() * h;
    const v = rng();
    ctx.fillStyle = dark
      ? `rgba(30,24,18,${(alpha * v).toFixed(3)})`
      : `rgba(255,250,240,${(alpha * v).toFixed(3)})`;
    ctx.fillRect(x, y, 1 + v * 2, 1 + v * 2);
  }
}

/** 划痕：细长亮/暗线 */
function scratches(ctx: Ctx, w: number, h: number, rng: () => number, n: number, alpha: number): void {
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const x = rng() * w, y = rng() * h;
    const len = 6 + rng() * 40, ang = (rng() - 0.5) * 0.9 + (rng() > 0.5 ? 0 : Math.PI / 2);
    ctx.strokeStyle = rng() > 0.45
      ? `rgba(250,246,238,${alpha * (0.4 + rng() * 0.6)})`
      : `rgba(52,46,40,${alpha * (0.3 + rng() * 0.5)})`;
    ctx.lineWidth = 0.6 + rng() * 1.1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + Math.cos(ang) * len * 0.5 + (rng() - 0.5) * 6, y + Math.sin(ang) * len * 0.5, x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }
}

export class TextureKit {
  readonly disposables: THREE.Texture[] = [];
  private keep: (HTMLCanvasElement | ImageData)[] = [];

  private reg<T extends THREE.Texture>(t: T): T { this.disposables.push(t); return t; }

  /** 摇摇车劣质塑料：发黄的白塑 + 接缝 + 划痕 + 掉漆露底 + 残贴 + 脏污 */
  plastic(): { map: THREE.Texture; roughnessMap: THREE.Texture } {
    const w = 512, h = 512;
    const { cv, ctx } = makeCanvas(w, h);
    const rng = makeRng(8801);
    // 发黄底塑
    ctx.fillStyle = '#efe7d2';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) { // 泛黄斑
      const x = rng() * w, y = rng() * h, r = 30 + rng() * 90;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(196,178,134,${0.10 + rng() * 0.12})`);
      g.addColorStop(1, 'rgba(196,178,134,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // 模具接缝竖线
    for (let i = 0; i < 5; i++) {
      const x = (i + 0.5) * (w / 5) + (rng() - 0.5) * 20;
      ctx.strokeStyle = 'rgba(120,108,88,0.35)';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + (rng() - 0.5) * 8, h); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,252,244,0.3)';
      ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(x + 2, 0); ctx.lineTo(x + 2 + (rng() - 0.5) * 8, h); ctx.stroke();
    }
    // 掉漆露底（彩色底漆斑）
    const chips = ['#c04a3a', '#3a78b8', '#d8a03c', '#5aa06a'];
    for (let i = 0; i < 34; i++) {
      ctx.fillStyle = chips[Math.floor(rng() * chips.length)];
      ctx.globalAlpha = 0.25 + rng() * 0.4;
      const x = rng() * w, y = rng() * h;
      ctx.beginPath();
      ctx.ellipse(x, y, 2 + rng() * 6, 1.5 + rng() * 4, rng() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // 残贴：褪色的卡通圆贴
    for (let i = 0; i < 4; i++) {
      const x = 60 + rng() * (w - 120), y = 60 + rng() * (h - 120), r = 18 + rng() * 26;
      ctx.globalAlpha = 0.3 + rng() * 0.3;
      ctx.fillStyle = chips[Math.floor(rng() * chips.length)];
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(240,236,226,0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, r * 0.62, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    scratches(ctx, w, h, rng, 60, 0.5);
    grain(ctx, w, h, rng, 0.14);
    const map = this.reg(tex(cv));

    // 粗糙度：脏污处更糙、磨亮处更光
    const r2 = makeCanvas(w, h);
    r2.ctx.fillStyle = '#8a8a8a';
    r2.ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 22; i++) { // 磨亮斑（手摸过的地方光）
      const x = rng() * w, y = rng() * h, r = 24 + rng() * 60;
      const g = r2.ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(52,52,52,${0.5 + rng() * 0.4})`);
      g.addColorStop(1, 'rgba(138,138,138,0)');
      r2.ctx.fillStyle = g; r2.ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (let i = 0; i < 18; i++) { // 脏污糙斑
      const x = rng() * w, y = rng() * h, r = 16 + rng() * 44;
      const g = r2.ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(205,205,205,${0.4 + rng() * 0.4})`);
      g.addColorStop(1, 'rgba(138,138,138,0)');
      r2.ctx.fillStyle = g; r2.ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    grain(r2.ctx, w, h, rng, 0.2);
    const roughnessMap = this.reg(tex(r2.cv, false));
    return { map, roughnessMap };
  }

  /** 秦砖地面：磨亮的深色大方砖 + 金缝微光 */
  floor(): { map: THREE.Texture; roughnessMap: THREE.Texture } {
    const w = 512, h = 512;
    const { cv, ctx } = makeCanvas(w, h);
    const rng = makeRng(3301);
    ctx.fillStyle = '#26221f';
    ctx.fillRect(0, 0, w, h);
    const n = 4, cell = w / n;
    for (let gy = 0; gy < n; gy++) {
      for (let gx = 0; gx < n; gx++) {
        const v = 0.85 + rng() * 0.3;
        ctx.fillStyle = `rgb(${Math.round(40 * v)},${Math.round(36 * v)},${Math.round(33 * v)})`;
        ctx.fillRect(gx * cell + 2, gy * cell + 2, cell - 4, cell - 4);
        // 砖面斜磨痕
        for (let i = 0; i < 10; i++) {
          ctx.strokeStyle = `rgba(${rng() > 0.5 ? '90,84,76' : '16,14,12'},${0.12 + rng() * 0.15})`;
          ctx.lineWidth = 0.7 + rng();
          const x = gx * cell + rng() * cell, y = gy * cell + rng() * cell;
          ctx.beginPath(); ctx.moveTo(x, y);
          ctx.lineTo(x + (rng() - 0.5) * cell, y + (rng() - 0.5) * cell); ctx.stroke();
        }
      }
    }
    ctx.strokeStyle = 'rgba(150,120,70,0.22)'; // 缝
    ctx.lineWidth = 2;
    for (let i = 0; i <= n; i++) {
      ctx.beginPath(); ctx.moveTo(i * cell, 0); ctx.lineTo(i * cell, h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * cell); ctx.lineTo(w, i * cell); ctx.stroke();
    }
    grain(ctx, w, h, rng, 0.2);
    const map = this.reg(tex(cv));
    const r2 = makeCanvas(w, h);
    r2.ctx.fillStyle = '#6e6e6e';
    r2.ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 12; i++) { // 中央走光磨亮
      const x = rng() * w, y = rng() * h, r = 40 + rng() * 80;
      const g = r2.ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(30,30,30,${0.5 + rng() * 0.4})`);
      g.addColorStop(1, 'rgba(110,110,110,0)');
      r2.ctx.fillStyle = g; r2.ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    const roughnessMap = this.reg(tex(r2.cv, false));
    return { map, roughnessMap };
  }

  /** 漆柱：深红漆 + 竖向木纹 + 金箍带 */
  column(): THREE.Texture {
    const w = 128, h = 512;
    const { cv, ctx } = makeCanvas(w, h);
    const rng = makeRng(5101);
    ctx.fillStyle = '#5c1f18';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 46; i++) { // 木纹
      const x = rng() * w;
      ctx.strokeStyle = `rgba(${rng() > 0.5 ? '30,10,8' : '128,52,38'},${0.16 + rng() * 0.22})`;
      ctx.lineWidth = 0.8 + rng() * 1.6;
      ctx.beginPath(); ctx.moveTo(x, 0);
      ctx.quadraticCurveTo(x + (rng() - 0.5) * 10, h / 2, x + (rng() - 0.5) * 14, h); ctx.stroke();
    }
    // 两道金箍
    for (const y of [h * 0.12, h * 0.88]) {
      const g = ctx.createLinearGradient(0, y - 14, 0, y + 14);
      g.addColorStop(0, '#8a6a2e'); g.addColorStop(0.5, '#d8b25c'); g.addColorStop(1, '#7a5c28');
      ctx.fillStyle = g;
      ctx.fillRect(0, y - 14, w, 28);
      ctx.strokeStyle = 'rgba(40,28,10,0.6)'; ctx.lineWidth = 2;
      ctx.strokeRect(-2, y - 14, w + 4, 28);
    }
    grain(ctx, w, h, rng, 0.16);
    return this.reg(tex(cv));
  }

  /** 殿壁壁画：玄地云气纹 + 山纹（秦风几何图案） */
  mural(): THREE.Texture {
    const w = 1024, h = 512;
    const { cv, ctx } = makeCanvas(w, h);
    const rng = makeRng(7701);
    ctx.fillStyle = '#1d1720';
    ctx.fillRect(0, 0, w, h);
    // 上下 bands
    for (const [y0, y1, c] of [[0, 70, '#6e2a20'], [h - 90, h, '#6e2a20']] as const) {
      ctx.fillStyle = c; ctx.fillRect(0, y0, w, y1 - y0);
      ctx.strokeStyle = 'rgba(216,178,92,0.55)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(0, y0 + 4); ctx.lineTo(w, y0 + 4); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, y1 - 4); ctx.lineTo(w, y1 - 4); ctx.stroke();
    }
    // 云气纹：连环勾云
    ctx.strokeStyle = 'rgba(190,150,86,0.4)';
    ctx.lineWidth = 3; ctx.lineCap = 'round';
    for (let i = 0; i < 26; i++) {
      const x = 30 + rng() * (w - 60), y = 120 + rng() * (h - 260), s = 14 + rng() * 30;
      ctx.beginPath();
      ctx.arc(x, y, s, Math.PI * 0.2, Math.PI * 1.5);
      ctx.arc(x + s * 0.9, y + s * 0.35, s * 0.6, Math.PI * 0.3, Math.PI * 1.7);
      ctx.stroke();
    }
    // 山纹（远山）
    ctx.strokeStyle = 'rgba(120,140,150,0.3)';
    for (let i = 0; i < 8; i++) {
      const x = rng() * w, base = h - 120 - rng() * 60, pw = 50 + rng() * 90, ph = 30 + rng() * 50;
      ctx.beginPath();
      ctx.moveTo(x - pw, base);
      ctx.lineTo(x - pw * 0.3, base - ph);
      ctx.lineTo(x, base - ph * 0.55);
      ctx.lineTo(x + pw * 0.35, base - ph * 0.9);
      ctx.lineTo(x + pw, base);
      ctx.stroke();
    }
    grain(ctx, w, h, rng, 0.22);
    return this.reg(tex(cv));
  }

  /** 衮服：玄色底 + 十二章纹（日/月/星/山/龙/华虫等简化纹章）+ 衣缘锦带 */
  robe(): THREE.Texture {
    const w = 1024, h = 1024;
    const { cv, ctx } = makeCanvas(w, h);
    const rng = makeRng(9901);
    // 玄黑底带织物斜纹
    ctx.fillStyle = '#191621';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(58,52,74,0.25)';
    ctx.lineWidth = 1;
    for (let i = -h; i < w; i += 7) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + h, h); ctx.stroke();
    }
    const gold = '#d8b25c', silver = '#cfd4de', verm = '#b0463a';
    // 十二章简化纹章：每个是一枚小圆章
    const emblem = (x: number, y: number, r: number, kind: number): void => {
      ctx.save();
      ctx.translate(x, y);
      ctx.strokeStyle = 'rgba(216,178,92,0.5)';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(0, 0, r * 1.35, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = kind % 3 === 0 ? gold : kind % 3 === 1 ? silver : verm;
      switch (kind % 6) {
        case 0: // 日：圆中三足乌意笔
          ctx.beginPath(); ctx.arc(0, 0, r * 0.8, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#191621';
          ctx.beginPath(); ctx.moveTo(0, -r * 0.4); ctx.lineTo(r * 0.35, r * 0.3); ctx.lineTo(-r * 0.35, r * 0.3); ctx.closePath(); ctx.fill();
          break;
        case 1: // 月：月牙
          ctx.beginPath(); ctx.arc(0, 0, r * 0.8, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#191621';
          ctx.beginPath(); ctx.arc(r * 0.35, 0, r * 0.68, 0, Math.PI * 2); ctx.fill();
          break;
        case 2: // 星辰：五点
          for (let i = 0; i < 5; i++) {
            const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
            ctx.beginPath(); ctx.arc(Math.cos(a) * r * 0.6, Math.sin(a) * r * 0.6, r * 0.16, 0, Math.PI * 2); ctx.fill();
          }
          break;
        case 3: // 宗山：三峰
          ctx.beginPath();
          ctx.moveTo(-r, r * 0.6); ctx.lineTo(-r * 0.4, -r * 0.7); ctx.lineTo(0, r * 0.1);
          ctx.lineTo(r * 0.45, -r * 0.85); ctx.lineTo(r, r * 0.6); ctx.closePath(); ctx.fill();
          break;
        case 4: // 龙：S 形勾龙
          ctx.lineWidth = r * 0.3; ctx.strokeStyle = ctx.fillStyle as string; ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(-r * 0.8, r * 0.5);
          ctx.quadraticCurveTo(-r * 0.1, -r * 0.9, r * 0.2, r * 0.1);
          ctx.quadraticCurveTo(r * 0.5, r * 0.8, r * 0.85, -r * 0.35);
          ctx.stroke();
          break;
        default: // 华虫：羽纹
          for (let i = -2; i <= 2; i++) {
            ctx.beginPath();
            ctx.moveTo(i * r * 0.35, r * 0.7);
            ctx.quadraticCurveTo(i * r * 0.5, -r * 0.2, i * r * 0.3, -r * 0.8);
            ctx.lineWidth = r * 0.16; ctx.strokeStyle = ctx.fillStyle as string; ctx.stroke();
          }
          break;
      }
      ctx.restore();
    };
    // 上排章纹（肩胸），下排章纹（下摆），间以云纹
    const cols = 6;
    for (let i = 0; i < cols; i++) {
      const x = (i + 0.5) * (w / cols);
      emblem(x, h * 0.2, 30, i);
      emblem(x + w / cols / 2, h * 0.52, 26, i + 2);
      emblem(x, h * 0.82, 30, i + 4);
    }
    // 下摆锦带水纹
    ctx.strokeStyle = 'rgba(216,178,92,0.4)';
    ctx.lineWidth = 2.4;
    for (let x = 0; x < w; x += 46) {
      ctx.beginPath();
      ctx.moveTo(x, h * 0.95);
      ctx.quadraticCurveTo(x + 11, h * 0.915, x + 23, h * 0.95);
      ctx.quadraticCurveTo(x + 34, h * 0.985, x + 46, h * 0.95);
      ctx.stroke();
    }
    grain(ctx, w, h, rng, 0.16);
    return this.reg(tex(cv));
  }

  /** 皮肤：老年帝王肤色 + 斑 + 细纹（配合高度场做 bump） */
  skin(): THREE.Texture {
    const w = 512, h = 512;
    const { cv, ctx } = makeCanvas(w, h);
    const rng = makeRng(6601);
    ctx.fillStyle = '#c99b74';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 20; i++) { // 血色不均
      const x = rng() * w, y = rng() * h, r = 30 + rng() * 70;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${rng() > 0.5 ? '178,120,88' : '214,168,128'},${0.2 + rng() * 0.2})`);
      g.addColorStop(1, 'rgba(201,155,116,0)');
      ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (let i = 0; i < 90; i++) { // 老年斑
      ctx.fillStyle = `rgba(140,96,64,${0.16 + rng() * 0.24})`;
      const x = rng() * w, y = rng() * h;
      ctx.beginPath(); ctx.ellipse(x, y, 1.5 + rng() * 4, 1 + rng() * 3, rng() * Math.PI, 0, Math.PI * 2); ctx.fill();
    }
    // 面部集中在 u≈0.25 附近：皱纹画在那一竖带
    ctx.strokeStyle = 'rgba(120,80,56,0.35)';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 14; i++) { // 额纹
      const y = h * 0.18 + i * 7 + rng() * 3;
      ctx.beginPath();
      ctx.moveTo(w * 0.12, y);
      ctx.quadraticCurveTo(w * 0.25, y - 3 + rng() * 6, w * 0.38, y);
      ctx.stroke();
    }
    grain(ctx, w, h, rng, 0.18);
    return this.reg(tex(cv));
  }

  /** 玉：青白沁色 */
  jade(): THREE.Texture {
    const w = 256, h = 256;
    const { cv, ctx } = makeCanvas(w, h);
    const rng = makeRng(4401);
    ctx.fillStyle = '#9fb8a4';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 24; i++) { // 沁色棉絮
      const x = rng() * w, y = rng() * h, r = 8 + rng() * 30;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, rng() > 0.5 ? `rgba(228,236,228,${0.3 + rng() * 0.3})` : `rgba(96,120,102,${0.25 + rng() * 0.25})`);
      g.addColorStop(1, 'rgba(159,184,164,0)');
      ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    grain(ctx, w, h, rng, 0.12, false);
    return this.reg(tex(cv));
  }

  /** 青铜：暗铜 + 绿锈斑 */
  bronze(): THREE.Texture {
    const w = 256, h = 256;
    const { cv, ctx } = makeCanvas(w, h);
    const rng = makeRng(2201);
    ctx.fillStyle = '#6a5a38';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 30; i++) {
      const x = rng() * w, y = rng() * h, r = 6 + rng() * 26;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, rng() > 0.4 ? `rgba(88,130,104,${0.3 + rng() * 0.35})` : `rgba(40,32,20,${0.3 + rng() * 0.3})`);
      g.addColorStop(1, 'rgba(106,90,56,0)');
      ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    grain(ctx, w, h, rng, 0.22);
    return this.reg(tex(cv));
  }

  /** 旌旗：玄绸金边 + 篆意大字 */
  banner(text: string): THREE.Texture {
    const w = 256, h = 512;
    const { cv, ctx } = makeCanvas(w, h);
    const rng = makeRng(text.length * 777 + 13);
    ctx.fillStyle = '#241a26';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#d8b25c'; ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.strokeStyle = 'rgba(216,178,92,0.5)'; ctx.lineWidth = 2;
    ctx.strokeRect(18, 18, w - 36, h - 36);
    // 字：竖排，用衬线画出（浏览器字体现取）
    ctx.fillStyle = '#e8d5a0';
    ctx.font = `600 ${Math.floor(w * 0.52)}px "Noto Serif SC", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const chars = [...text];
    chars.forEach((ch, i) => {
      ctx.fillText(ch, w / 2, h * (0.22 + i * 0.28));
    });
    grain(ctx, w, h, rng, 0.18);
    return this.reg(tex(cv));
  }

  /** 藻井顶心：同心方井 + 发光团龙意笔 medallion */
  ceiling(): THREE.Texture {
    const w = 512, h = 512;
    const { cv, ctx } = makeCanvas(w, h);
    const rng = makeRng(8891);
    ctx.fillStyle = '#221c26';
    ctx.fillRect(0, 0, w, h);
    // 同心方井
    for (let i = 0; i < 6; i++) {
      const inset = i * 38 + 14;
      ctx.strokeStyle = i % 2 ? 'rgba(150,60,44,0.7)' : 'rgba(190,150,86,0.65)';
      ctx.lineWidth = 10;
      ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2);
    }
    // 心部 medallion：旋龙意笔
    ctx.save();
    ctx.translate(w / 2, h / 2);
    for (let arm = 0; arm < 5; arm++) {
      ctx.rotate((Math.PI * 2) / 5);
      const g = ctx.createLinearGradient(0, 0, 90, 0);
      g.addColorStop(0, 'rgba(232,196,110,0.9)');
      g.addColorStop(1, 'rgba(150,60,44,0.2)');
      ctx.strokeStyle = g; ctx.lineWidth = 13; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(8, 6);
      ctx.quadraticCurveTo(60, -46, 96, 22);
      ctx.stroke();
    }
    const cg = ctx.createRadialGradient(0, 0, 2, 0, 0, 34);
    cg.addColorStop(0, '#f4e2ae'); cg.addColorStop(1, 'rgba(212,160,80,0)');
    ctx.fillStyle = cg;
    ctx.beginPath(); ctx.arc(0, 0, 34, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    grain(ctx, w, h, rng, 0.2);
    return this.reg(tex(cv));
  }

  /** 斗拱/梁枋彩画：青绿叠晕 + 卷草 */
  beamPaint(): THREE.Texture {
    const w = 512, h = 128;
    const { cv, ctx } = makeCanvas(w, h);
    const rng = makeRng(3371);
    ctx.fillStyle = '#274038';
    ctx.fillRect(0, 0, w, h);
    // 叠晕条
    const bands = ['#3c5c4c', '#54745e', '#7c9678'];
    bands.forEach((c, i) => {
      ctx.fillStyle = c;
      ctx.fillRect(0, i * 14 + 8, w, 10);
    });
    // 卷草连续纹
    ctx.strokeStyle = 'rgba(224,196,120,0.6)';
    ctx.lineWidth = 3; ctx.lineCap = 'round';
    for (let x = 0; x < w; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, h * 0.72);
      ctx.quadraticCurveTo(x + 16, h * 0.4, x + 32, h * 0.68);
      ctx.quadraticCurveTo(x + 48, h * 0.95, x + 64, h * 0.66);
      ctx.stroke();
    }
    grain(ctx, w, h, rng, 0.2);
    return this.reg(tex(cv));
  }

  /** 软圆粒子精灵（尘埃 / 火焰光晕） */
  softSprite(): THREE.Texture {
    const w = 128, h = 128;
    const { cv, ctx } = makeCanvas(w, h);
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.35)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    return this.reg(tex(cv));
  }

  /**
   * 面部雕刻高度场：眉骨、眼窝、鼻梁、鼻头、唇形、法令纹、颧骨、下颌。
   * 返回 ImageData（供顶点位移采样）与同幅 Canvas（兼作 bumpMap）。
   * UV 球面上脸朝 +z：u=0.25 处为正面（three SphereGeometry 的 phi 起点）。
   */
  faceHeight(): { data: ImageData; canvas: HTMLCanvasElement } {
    const w = 512, h = 384;
    const { cv, ctx } = makeCanvas(w, h);
    const rng = makeRng(1234);
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);

    const blob = (cx: number, cy: number, rx: number, ry: number, amp: number, rot = 0): void => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, Math.max(rx, ry));
      g.addColorStop(0, amp > 0 ? `rgba(255,255,255,${Math.min(amp, 1)})` : `rgba(0,0,0,${Math.min(-amp, 1)})`);
      g.addColorStop(1, amp > 0 ? 'rgba(255,255,255,0)' : 'rgba(0,0,0,0)');
      ctx.scale(rx / Math.max(rx, ry), ry / Math.max(rx, ry));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, Math.max(rx, ry), 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    };

    const fx = w * 0.25; // 脸正面
    // 额部饱满
    blob(fx, h * 0.24, w * 0.13, h * 0.13, 0.35);
    // 眉骨：两道横脊
    blob(fx - w * 0.055, h * 0.36, w * 0.05, h * 0.022, 0.5, -0.12);
    blob(fx + w * 0.055, h * 0.36, w * 0.05, h * 0.022, 0.5, 0.12);
    // 眼窝：凹陷
    blob(fx - w * 0.055, h * 0.435, w * 0.045, h * 0.035, -0.55);
    blob(fx + w * 0.055, h * 0.435, w * 0.045, h * 0.035, -0.55);
    // 眼球微凸（让眼窝里有体积）
    blob(fx - w * 0.055, h * 0.437, w * 0.03, h * 0.024, 0.3);
    blob(fx + w * 0.055, h * 0.437, w * 0.03, h * 0.024, 0.3);
    // 鼻梁：竖脊，鼻头圆凸
    blob(fx, h * 0.47, w * 0.02, h * 0.07, 0.45);
    blob(fx, h * 0.545, w * 0.028, h * 0.03, 0.6);
    // 鼻翼沟
    blob(fx - w * 0.035, h * 0.55, w * 0.014, h * 0.018, -0.35);
    blob(fx + w * 0.035, h * 0.55, w * 0.014, h * 0.018, -0.35);
    // 颧骨
    blob(fx - w * 0.085, h * 0.5, w * 0.035, h * 0.04, 0.4);
    blob(fx + w * 0.085, h * 0.5, w * 0.035, h * 0.04, 0.4);
    // 唇：上唇薄脊 + 下唇厚凸 + 口缝
    blob(fx, h * 0.635, w * 0.05, h * 0.018, 0.4);
    blob(fx, h * 0.675, w * 0.045, h * 0.024, 0.5);
    blob(fx, h * 0.655, w * 0.055, h * 0.008, -0.5);
    // 法令纹
    blob(fx - w * 0.06, h * 0.6, w * 0.014, h * 0.05, -0.4, 0.5);
    blob(fx + w * 0.06, h * 0.6, w * 0.014, h * 0.05, -0.4, -0.5);
    // 下颌与颏
    blob(fx, h * 0.76, w * 0.06, h * 0.045, 0.45);
    blob(fx, h * 0.85, w * 0.05, h * 0.05, 0.3);
    // 耳（两侧 u=0 / 0.5 附近）
    blob(w * 0.0, h * 0.47, w * 0.03, h * 0.06, 0.4);
    blob(w * 0.5, h * 0.47, w * 0.03, h * 0.06, 0.4);
    // 后脑
    blob(w * 0.75, h * 0.45, w * 0.12, h * 0.14, 0.25);
    // 细纹噪声（额纹与鱼尾）
    ctx.strokeStyle = 'rgba(0,0,0,0.28)';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 6; i++) {
      const y = h * 0.2 + i * 8;
      ctx.beginPath();
      ctx.moveTo(fx - w * 0.1, y);
      ctx.quadraticCurveTo(fx, y - 4 + rng() * 8, fx + w * 0.1, y);
      ctx.stroke();
    }
    // 确定性不对称：左眉略高
    blob(fx - w * 0.055, h * 0.352, w * 0.04, h * 0.015, 0.25, -0.15);

    const data = ctx.getImageData(0, 0, w, h);
    this.keep.push(cv, data);
    return { data, canvas: cv };
  }

  dispose(): void {
    for (const t of this.disposables) t.dispose();
    this.disposables.length = 0;
    for (const k of this.keep) {
      if (k instanceof HTMLCanvasElement) { k.width = 0; k.height = 0; }
    }
    this.keep.length = 0;
  }
}