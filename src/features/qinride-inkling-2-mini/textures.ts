/**
 * 全程序化 Canvas 贴图：不加载任何外部图片。
 * 皮肤、衮服织纹、羊毛、劣质塑料做旧、地砖、旌旗、地毯、木材、玉、青铜、金属。
 */
import * as THREE from 'three';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function toTexture(c: HTMLCanvasElement, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 轻微颗粒：给任何纯色铺上一层细腻噪点 */
function speckle(ctx: CanvasRenderingContext2D, w: number, h: number, n: number, alpha: number, dark: boolean): void {
  for (let i = 0; i < n; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    ctx.fillStyle = dark ? `rgba(0,0,0,${alpha * Math.random()})` : `rgba(255,255,255,${alpha * Math.random()})`;
    ctx.fillRect(x, y, 1.4, 1.4);
  }
}

/** 皮肤：柔和暖色渐变 + 斑驳 + 轻微颗粒 */
export function skinTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#e6b795');
  g.addColorStop(0.45, '#e2ae88');
  g.addColorStop(1, '#d69a74');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 26; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = 20 + Math.random() * 60;
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    const warm = Math.random() > 0.5;
    rg.addColorStop(0, warm ? 'rgba(220,120,80,0.10)' : 'rgba(255,230,210,0.10)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  speckle(ctx, 512, 512, 2600, 0.05, true);
  speckle(ctx, 512, 512, 1600, 0.05, false);
  return toTexture(c, 1, 1);
}

/** 玄青衮服：深玄底 + 金色云纹与蛇形龙纹 */
export function robeTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#1a1e30');
  g.addColorStop(1, '#11141f');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
  // 细密横纹（织纹）
  ctx.strokeStyle = 'rgba(255,255,255,0.025)';
  ctx.lineWidth = 1;
  for (let y = 0; y < 512; y += 3) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }
  // 云纹：金色 spiral curls
  const drawCloud = (cx: number, cy: number, s: number, alpha: number) => {
    ctx.strokeStyle = `rgba(217,175,88,${alpha})`;
    ctx.lineWidth = 3.2 * s;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, 12 * s, Math.PI * 0.2, Math.PI * 1.55);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + 15 * s, cy + 4 * s, 7 * s, Math.PI * 1.05, Math.PI * 2.45);
    ctx.stroke();
  };
  for (let i = 0; i < 9; i++) {
    for (let j = 0; j < 9; j++) {
      const x = (j + 0.5) * 56 + (i % 2) * 28;
      const y = (i + 0.5) * 56;
      drawCloud(x % 512, y, 0.9, 0.55);
    }
  }
  // 蛇形龙纹：一条蜿蜒带
  ctx.strokeStyle = 'rgba(226,190,105,0.9)';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let x = 0; x <= 512; x += 8) {
    const y = 400 + Math.sin(x * 0.045) * 34 + Math.sin(x * 0.011 + 1.2) * 20;
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,230,150,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = 0; x <= 512; x += 8) {
    const y = 400 + Math.sin(x * 0.045) * 34 + Math.sin(x * 0.011 + 1.2) * 20;
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  // 龙头
  const tx = 512 - 62;
  const ty = 400 + Math.sin(tx * 0.045) * 34 + Math.sin(tx * 0.011 + 1.2) * 20;
  ctx.fillStyle = 'rgba(226,190,105,0.95)';
  ctx.beginPath();
  ctx.ellipse(tx, ty, 22, 14, Math.atan2(Math.sin(tx * 0.045) * 0.045 * 8, 8), 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#11141f';
  ctx.beginPath();
  ctx.arc(tx + 9, ty - 4, 2.6, 0, Math.PI * 2);
  ctx.fill();
  return toTexture(c, 2, 2);
}

/** 羊毛：奶白底 + 柔软晕影 + 细颗粒 */
export function woolTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#f1ece1';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 260; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = 8 + Math.random() * 26;
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    const warm = Math.random() > 0.45;
    rg.addColorStop(0, warm ? 'rgba(226,214,192,0.5)' : 'rgba(255,252,244,0.5)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  speckle(ctx, 512, 512, 1800, 0.04, true);
  return toTexture(c, 2, 2);
}

/** 劣质塑料做旧贴图：划痕 + 脱漆斑 + 底部磨损 */
export function plasticWearTexture(base: string, seed = 1): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 512);
  // 底部磨损渐变
  const g = ctx.createLinearGradient(0, 300, 0, 512);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(40,36,30,0.34)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 300, 512, 212);
  // 横向刷纹
  ctx.strokeStyle = 'rgba(255,255,255,0.045)';
  ctx.lineWidth = 1;
  for (let y = 0; y < 512; y += 5) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y + Math.sin(y * 0.05) * 3);
    ctx.stroke();
  }
  // 划痕
  for (let i = 0; i < 46; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const len = 30 + Math.random() * 90;
    const ang = Math.random() * Math.PI;
    ctx.strokeStyle = `rgba(255,246,228,${0.1 + Math.random() * 0.16})`;
    ctx.lineWidth = 0.8 + Math.random() * 1.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }
  // 脱漆斑
  for (let i = 0; i < 40; i++) {
    const x = Math.random() * 512;
    const y = 180 + Math.random() * 330;
    const r = 3 + Math.random() * 10;
    ctx.fillStyle = `rgba(70,64,56,${0.35 + Math.random() * 0.35})`;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.5 + Math.random() * 0.7), Math.random() * 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(228,220,205,${0.3 + Math.random() * 0.3})`;
    ctx.beginPath();
    ctx.ellipse(x - r * 0.3, y - r * 0.3, r * 0.45, r * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  speckle(ctx, 512, 512, 1200, 0.05, true);
  void seed;
  return toTexture(c, 1, 1);
}

/** 地砖：玄黑石砖 + 金线 + 纹理 */
export function tileTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(1024, 1024);
  const tile = 256;
  for (let ty = 0; ty < 4; ty++) {
    for (let tx = 0; tx < 4; tx++) {
      const v = (Math.random() - 0.5) * 12;
      ctx.fillStyle = `rgb(${26 + v},${28 + v},${38 + v})`;
      ctx.fillRect(tx * tile, ty * tile, tile, tile);
      // 裂纹
      ctx.strokeStyle = 'rgba(255,255,255,0.05)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      let x = tx * tile + 40 + Math.random() * (tile - 80);
      let y = ty * tile + 20;
      ctx.moveTo(x, y);
      while (y < ty * tile + tile - 20) {
        y += 18 + Math.random() * 24;
        x += (Math.random() - 0.5) * 34;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }
  // 金线
  ctx.strokeStyle = 'rgba(198,158,88,0.85)';
  ctx.lineWidth = 5;
  for (let i = 0; i <= 4; i++) {
    ctx.beginPath();
    ctx.moveTo(i * tile, 0);
    ctx.lineTo(i * tile, 1024);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i * tile);
    ctx.lineTo(1024, i * tile);
    ctx.stroke();
  }
  speckle(ctx, 1024, 1024, 2600, 0.05, true);
  return toTexture(c, 5, 5);
}

/** 旌旗：玄红底 + 金色边饰 + 竖排文字 */
export function bannerTexture(text: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(384, 1024);
  ctx.fillStyle = '#6e1f1a';
  ctx.fillRect(0, 0, 384, 1024);
  // 织纹
  ctx.strokeStyle = 'rgba(0,0,0,0.16)';
  for (let y = 0; y < 1024; y += 4) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(384, y);
    ctx.stroke();
  }
  // 金边
  ctx.strokeStyle = '#d9ae5a';
  ctx.lineWidth = 8;
  ctx.strokeRect(16, 16, 384 - 32, 1024 - 32);
  ctx.strokeStyle = 'rgba(217,174,90,0.4)';
  ctx.lineWidth = 2;
  ctx.strokeRect(28, 28, 384 - 56, 1024 - 56);
  // 角饰
  ctx.fillStyle = '#d9ae5a';
  for (const [x, y] of [[36, 36], [384 - 36, 36], [36, 1024 - 36], [384 - 36, 1024 - 36]] as const) {
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, Math.PI * 2);
    ctx.fill();
  }
  // 竖排文字
  ctx.fillStyle = '#e8c877';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 118px "Noto Serif SC", "Songti SC", serif';
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 4;
  const n = text.length;
  for (let i = 0; i < n; i++) {
    const y = 128 + (i * (1024 - 256)) / Math.max(1, n - 1);
    ctx.fillText(text[i], 192, y);
  }
  ctx.shadowColor = 'transparent';
  return toTexture(c, 1, 1);
}

/** 地毯：玄红底 + 金色边饰 + 中央星纹 */
export function carpetTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 1024);
  ctx.fillStyle = '#7c211c';
  ctx.fillRect(0, 0, 512, 1024);
  ctx.strokeStyle = 'rgba(0,0,0,0.18)';
  for (let y = 0; y < 1024; y += 5) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }
  ctx.strokeStyle = '#d9ae5a';
  ctx.lineWidth = 6;
  ctx.strokeRect(24, 24, 512 - 48, 1024 - 48);
  ctx.lineWidth = 2;
  ctx.strokeRect(40, 40, 512 - 80, 1024 - 80);
  // 中央星纹
  ctx.save();
  ctx.translate(256, 512);
  ctx.strokeStyle = 'rgba(224,184,100,0.85)';
  ctx.lineWidth = 4;
  for (let i = 0; i < 8; i++) {
    ctx.rotate(Math.PI / 4);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -150);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(0, 0, 58, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  // 边饰菱形
  for (let y = 96; y < 1024 - 96; y += 88) {
    ctx.save();
    ctx.translate(64, y);
    ctx.rotate(Math.PI / 4);
    ctx.strokeRect(-11, -11, 22, 22);
    ctx.restore();
    ctx.save();
    ctx.translate(512 - 64, y);
    ctx.rotate(Math.PI / 4);
    ctx.strokeRect(-11, -11, 22, 22);
    ctx.restore();
  }
  return toTexture(c, 1, 1);
}

/** 深木： lacquer 木纹 */
export function woodTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const g = ctx.createLinearGradient(0, 0, 512, 0);
  g.addColorStop(0, '#3b2517');
  g.addColorStop(0.5, '#452c1b');
  g.addColorStop(1, '#33200f');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 34; i++) {
    const y = Math.random() * 512;
    ctx.strokeStyle = `rgba(20,12,6,${0.14 + Math.random() * 0.2})`;
    ctx.lineWidth = 1 + Math.random() * 2.4;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= 512; x += 24) {
      ctx.lineTo(x, y + Math.sin(x * 0.02 + i) * 8);
    }
    ctx.stroke();
  }
  // 漆面高光
  const gloss = ctx.createLinearGradient(0, 0, 0, 512);
  gloss.addColorStop(0, 'rgba(255,220,170,0.10)');
  gloss.addColorStop(0.4, 'rgba(0,0,0,0)');
  gloss.addColorStop(1, 'rgba(0,0,0,0.25)');
  ctx.fillStyle = gloss;
  ctx.fillRect(0, 0, 512, 512);
  return toTexture(c, 1, 1);
}

/** 玉：青绿底 + 墨绿纹理 */
export function jadeTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#4f9d7c';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 24; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    ctx.strokeStyle = `rgba(24,84,64,${0.18 + Math.random() * 0.22})`;
    ctx.lineWidth = 2 + Math.random() * 4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + (Math.random() - 0.5) * 90, y + (Math.random() - 0.5) * 90, x + (Math.random() - 0.5) * 130, y + (Math.random() - 0.5) * 130);
    ctx.stroke();
  }
  for (let i = 0; i < 40; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = 4 + Math.random() * 22;
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, 'rgba(240,255,244,0.16)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  return toTexture(c, 1, 1);
}

/** 青铜：褐铜底 + 绿锈斑 */
export function bronzeTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#6b4a2c';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 42; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = 8 + Math.random() * 26;
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, `rgba(74,110,82,${0.14 + Math.random() * 0.2})`);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(30,20,12,0.28)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 22; i++) {
    const y = Math.random() * 256;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= 256; x += 16) ctx.lineTo(x, y + Math.sin(x * 0.05 + i) * 6);
    ctx.stroke();
  }
  speckle(ctx, 256, 256, 900, 0.06, true);
  return toTexture(c, 1, 1);
}

/** 金：抛光金属底 + 纵向刷纹 */
export function goldTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#e8c26a');
  g.addColorStop(0.5, '#d3a94e');
  g.addColorStop(1, '#c08a3a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(255,240,190,0.18)';
  ctx.lineWidth = 1;
  for (let x = 0; x < 256; x += 3) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + (Math.random() - 0.5) * 6, 256);
    ctx.stroke();
  }
  speckle(ctx, 256, 256, 700, 0.06, true);
  return toTexture(c, 1, 1);
}

/** 布料（深红）：织纹 + 暗角 */
export function velvetTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#5c1b18';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(0,0,0,0.2)';
  ctx.lineWidth = 1;
  for (let y = 0; y < 256; y += 3) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  for (let i = 0; i < 30; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = 10 + Math.random() * 30;
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, 'rgba(255,150,120,0.08)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  return toTexture(c, 2, 2);
}

/** 软粒 sprite（尘埃） */
export function dustSprite(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,230,190,1)');
  g.addColorStop(0.35, 'rgba(255,220,180,0.55)');
  g.addColorStop(1, 'rgba(255,220,180,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return toTexture(c, 1, 1);
}

/** 睫毛/铃铛纹饰（小金徽章） */
export function sealTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#b8202e';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#e8c26a';
  ctx.lineWidth = 10;
  ctx.strokeRect(22, 22, 212, 212);
  ctx.lineWidth = 4;
  ctx.strokeRect(40, 40, 176, 176);
  ctx.fillStyle = '#e8c26a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 88px "Noto Serif SC", serif';
  ctx.fillText('玺', 128, 132);
  speckle(ctx, 256, 256, 500, 0.06, true);
  return toTexture(c, 1, 1);
}
