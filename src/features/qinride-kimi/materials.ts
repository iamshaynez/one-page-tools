import * as THREE from 'three';
import { canvasTexture, randomSource } from './geometry';

export interface MaterialLibrary {
  robe: THREE.MeshPhysicalMaterial;
  robeRed: THREE.MeshPhysicalMaterial;
  embroidery: THREE.MeshPhysicalMaterial;
  skin: THREE.MeshPhysicalMaterial;
  skinDetail: THREE.MeshStandardMaterial;
  hair: THREE.MeshStandardMaterial;
  lip: THREE.MeshPhysicalMaterial;
  eyeWhite: THREE.MeshPhysicalMaterial;
  iris: THREE.MeshPhysicalMaterial;
  pupil: THREE.MeshBasicMaterial;
  jade: THREE.MeshPhysicalMaterial;
  gold: THREE.MeshStandardMaterial;
  bronze: THREE.MeshStandardMaterial;
  lacquer: THREE.MeshPhysicalMaterial;
  darkWood: THREE.MeshStandardMaterial;
  stone: THREE.MeshStandardMaterial;
  plaster: THREE.MeshStandardMaterial;
  carpet: THREE.MeshStandardMaterial;
  sheepPlastic: THREE.MeshPhysicalMaterial;
  sheepFace: THREE.MeshPhysicalMaterial;
  redPlastic: THREE.MeshPhysicalMaterial;
  bluePlastic: THREE.MeshPhysicalMaterial;
  rubber: THREE.MeshStandardMaterial;
  chrome: THREE.MeshStandardMaterial;
  black: THREE.MeshStandardMaterial;
  lantern: THREE.MeshPhysicalMaterial;
}

function noiseLayer(ctx: CanvasRenderingContext2D, size: number, seed: number, strength: number): void {
  const rng = randomSource(seed);
  const image = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < image.data.length; i += 4) {
    const n = (rng() - 0.5) * strength;
    image.data[i] = Math.max(0, Math.min(255, image.data[i] + n));
    image.data[i + 1] = Math.max(0, Math.min(255, image.data[i + 1] + n));
    image.data[i + 2] = Math.max(0, Math.min(255, image.data[i + 2] + n));
  }
  ctx.putImageData(image, 0, 0);
}

function scratches(ctx: CanvasRenderingContext2D, size: number, seed: number, count: number): void {
  const rng = randomSource(seed);
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const length = 3 + rng() * size * 0.09;
    ctx.strokeStyle = rng() > 0.42 ? `rgba(255,255,245,${0.05 + rng() * 0.19})` : `rgba(45,35,24,${0.04 + rng() * 0.13})`;
    ctx.lineWidth = 0.35 + rng() * 1.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + length * 0.35, y + (rng() - 0.5) * 7, x + length, y + (rng() - 0.5) * 13);
    ctx.stroke();
  }
}

function texturePair(
  base: string,
  seed: number,
  kind: 'plastic' | 'stone' | 'wood' | 'cloth' | 'bronze' | 'skin',
): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture; rough: THREE.CanvasTexture } {
  const map = canvasTexture(512, (ctx, size) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);
    const rng = randomSource(seed);
    if (kind === 'wood') {
      for (let x = 0; x < size; x += 2) {
        const wave = Math.sin(x * 0.043) * 8 + Math.sin(x * 0.011) * 16;
        ctx.strokeStyle = `rgba(25,7,3,${0.025 + rng() * 0.07})`;
        ctx.lineWidth = 0.5 + rng() * 1.3;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.bezierCurveTo(x + wave, size * 0.3, x - wave * 0.4, size * 0.7, x + wave * 0.2, size);
        ctx.stroke();
      }
    } else if (kind === 'stone') {
      for (let i = 0; i < 34; i += 1) {
        const y = rng() * size;
        ctx.strokeStyle = `rgba(${rng() > 0.5 ? '150,165,161' : '0,8,10'},${0.025 + rng() * 0.09})`;
        ctx.lineWidth = 0.5 + rng() * 2;
        ctx.beginPath();
        ctx.moveTo(-20, y);
        for (let x = 0; x <= size + 20; x += 32) ctx.lineTo(x, y + Math.sin(x * 0.022 + i) * 12 + (rng() - 0.5) * 9);
        ctx.stroke();
      }
    } else if (kind === 'cloth') {
      for (let i = 0; i < size; i += 3) {
        ctx.strokeStyle = i % 6 ? 'rgba(255,245,225,.025)' : 'rgba(0,0,0,.12)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, size); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(size, i); ctx.stroke();
      }
    } else if (kind === 'bronze') {
      for (let i = 0; i < 900; i += 1) {
        const r = 1 + rng() * 12;
        ctx.fillStyle = `rgba(${rng() > 0.5 ? '29,91,72' : '13,49,43'},${0.03 + rng() * 0.19})`;
        ctx.beginPath(); ctx.arc(rng() * size, rng() * size, r, 0, Math.PI * 2); ctx.fill();
      }
    } else if (kind === 'plastic') {
      const dirt = ctx.createLinearGradient(0, 0, 0, size);
      dirt.addColorStop(0, 'rgba(255,255,255,.06)');
      dirt.addColorStop(0.68, 'rgba(88,59,25,.015)');
      dirt.addColorStop(1, 'rgba(54,38,22,.18)');
      ctx.fillStyle = dirt; ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 90; i += 1) {
        ctx.fillStyle = `rgba(64,45,25,${rng() * 0.06})`;
        ctx.beginPath(); ctx.arc(rng() * size, rng() * size, 1 + rng() * 8, 0, Math.PI * 2); ctx.fill();
      }
      scratches(ctx, size, seed + 7, 170);
    } else if (kind === 'skin') {
      for (let i = 0; i < 700; i += 1) {
        ctx.fillStyle = `rgba(105,55,37,${rng() * 0.035})`;
        ctx.beginPath(); ctx.arc(rng() * size, rng() * size, 0.4 + rng() * 1.2, 0, Math.PI * 2); ctx.fill();
      }
    }
    noiseLayer(ctx, size, seed + 31, kind === 'cloth' ? 12 : 18);
  });
  const bump = canvasTexture(256, (ctx, size) => {
    ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, size, size);
    const rng = randomSource(seed + 101);
    if (kind === 'cloth') {
      for (let i = 0; i < size; i += 2) {
        ctx.strokeStyle = i % 4 ? '#898989' : '#747474';
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, size); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(size, i); ctx.stroke();
      }
    } else {
      for (let i = 0; i < 4200; i += 1) {
        const shade = Math.floor(100 + rng() * 58);
        ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
        ctx.fillRect(rng() * size, rng() * size, 0.5 + rng() * 1.5, 0.5 + rng() * 1.5);
      }
      if (kind === 'plastic') scratches(ctx, size, seed + 5, 90);
    }
  }, false);
  const rough = canvasTexture(256, (ctx, size) => {
    const baseRough = kind === 'plastic' ? 112 : kind === 'bronze' ? 155 : kind === 'cloth' ? 205 : 175;
    ctx.fillStyle = `rgb(${baseRough},${baseRough},${baseRough})`;
    ctx.fillRect(0, 0, size, size);
    noiseLayer(ctx, size, seed + 77, 72);
  }, false);
  return { map, bump, rough };
}

function drawCloud(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, color: string): void {
  ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
  ctx.strokeStyle = color; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-34, 5);
  ctx.bezierCurveTo(-45, -9, -25, -20, -13, -11);
  ctx.bezierCurveTo(-11, -31, 19, -30, 20, -10);
  ctx.bezierCurveTo(45, -16, 49, 12, 25, 13);
  ctx.lineTo(-20, 13);
  ctx.bezierCurveTo(-40, 25, -50, 6, -34, 5);
  ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-13, 20); ctx.quadraticCurveTo(2, 30, 25, 21); ctx.stroke();
  ctx.restore();
}

function drawDragon(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number): void {
  ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
  ctx.strokeStyle = '#b9954e'; ctx.fillStyle = '#b9954e'; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-58, 32);
  ctx.bezierCurveTo(-85, -15, -35, -55, 4, -24);
  ctx.bezierCurveTo(47, 9, 69, -23, 43, -44);
  ctx.bezierCurveTo(20, -65, -3, -37, 15, -15);
  ctx.bezierCurveTo(31, 5, 27, 44, -3, 48);
  ctx.bezierCurveTo(-28, 52, -39, 28, -22, 12);
  ctx.stroke();
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 13; i += 1) {
    const a = i * 0.52;
    ctx.beginPath(); ctx.arc(-38 + i * 6, 21 + Math.sin(a) * 19, 4, 0, Math.PI); ctx.stroke();
  }
  ctx.beginPath(); ctx.arc(44, -44, 10, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#251d17'; ctx.beginPath(); ctx.arc(48, -47, 2.2, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#d3b875'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(41, -54); ctx.lineTo(35, -70); ctx.lineTo(42, -62); ctx.moveTo(49, -54); ctx.lineTo(58, -68); ctx.lineTo(56, -56); ctx.stroke();
  for (const [cx, cy, dir] of [[-25, -20, -1], [19, 27, 1], [-20, 44, 1]] as const) {
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + 16 * dir, cy + 13);
    for (let j = 0; j < 3; j += 1) {
      ctx.moveTo(cx + 16 * dir, cy + 13); ctx.lineTo(cx + (23 + j * 2) * dir, cy + 7 + j * 6);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function imperialCloth(red = false): THREE.CanvasTexture {
  return canvasTexture(1024, (ctx, size) => {
    ctx.fillStyle = red ? '#361218' : '#101518'; ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < size; i += 3) {
      ctx.strokeStyle = i % 6 ? 'rgba(209,189,151,.022)' : 'rgba(0,0,0,.09)';
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, size); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(size, i); ctx.stroke();
    }
    drawDragon(ctx, 260, 250, 1.65);
    drawDragon(ctx, 760, 735, 1.65);
    drawCloud(ctx, 730, 220, 1.5, 'rgba(162,126,67,.58)');
    drawCloud(ctx, 240, 760, 1.4, 'rgba(162,126,67,.58)');
    for (const [x, y, symbol] of [[510, 110, '日'], [860, 390, '月'], [520, 570, '山'], [110, 510, '黼']] as const) {
      ctx.strokeStyle = 'rgba(183,146,75,.7)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, 35, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = 'rgba(201,169,105,.76)'; ctx.font = '30px "Songti SC", serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(symbol, x, y + 1);
    }
    noiseLayer(ctx, size, red ? 488 : 487, 8);
  });
}

export function inscriptionTexture(text: string, vertical = true, aged = false): THREE.CanvasTexture {
  return canvasTexture(512, (ctx, size) => {
    ctx.fillStyle = aged ? '#6e1c20' : '#171b1b'; ctx.fillRect(0, 0, size, size);
    const gradient = ctx.createLinearGradient(0, 0, size, 0);
    gradient.addColorStop(0, 'rgba(0,0,0,.28)'); gradient.addColorStop(0.5, 'rgba(255,220,150,.05)'); gradient.addColorStop(1, 'rgba(0,0,0,.32)');
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = '#9f7b3d'; ctx.lineWidth = 8; ctx.strokeRect(25, 25, size - 50, size - 50);
    ctx.strokeStyle = 'rgba(215,180,104,.45)'; ctx.lineWidth = 2; ctx.strokeRect(40, 40, size - 80, size - 80);
    ctx.fillStyle = '#d1af69'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (vertical) {
      const chars = [...text];
      ctx.font = `600 ${Math.min(104, 350 / chars.length)}px "Songti SC", "Noto Serif CJK SC", serif`;
      chars.forEach((char, i) => ctx.fillText(char, size / 2, 80 + i * (350 / Math.max(1, chars.length - 1))));
    } else {
      ctx.font = '600 100px "Songti SC", "Noto Serif CJK SC", serif';
      ctx.fillText(text, size / 2, size / 2);
    }
    scratches(ctx, size, 917, 80);
  });
}

export function rideDecalTexture(): THREE.CanvasTexture {
  const texture = canvasTexture(512, (ctx, size) => {
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = 'rgba(239,209,92,.94)';
    ctx.beginPath(); ctx.roundRect(14, 100, size - 28, 310, 65); ctx.fill();
    ctx.strokeStyle = '#ba4437'; ctx.lineWidth = 15; ctx.stroke();
    ctx.fillStyle = '#b73332'; ctx.font = '900 112px "PingFang SC", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('喜羊羊', size / 2, 232);
    ctx.fillStyle = '#467e9c'; ctx.font = '700 35px sans-serif'; ctx.fillText('快 乐 每 一 天', size / 2, 327);
    for (const [x, y, c] of [[76, 74, '#ed6c71'], [425, 72, '#6cbaa7'], [77, 442, '#71a6d2'], [434, 435, '#ed6c71']] as const) {
      ctx.fillStyle = c;
      for (let j = 0; j < 5; j += 1) {
        const a = j * Math.PI * 0.4;
        ctx.beginPath(); ctx.arc(x + Math.cos(a) * 19, y + Math.sin(a) * 19, 14, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#f5d766'; ctx.beginPath(); ctx.arc(x, y, 12, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalCompositeOperation = 'destination-out';
    scratches(ctx, size, 313, 110);
    ctx.globalCompositeOperation = 'source-over';
  });
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}

export function createMaterials(): MaterialLibrary {
  const cloth = texturePair('#111517', 80, 'cloth');
  const skin = texturePair('#b8795d', 98, 'skin');
  const plastic = texturePair('#d7d1b8', 12, 'plastic');
  const redPlastic = texturePair('#963630', 18, 'plastic');
  const bluePlastic = texturePair('#3d7181', 20, 'plastic');
  const bronze = texturePair('#635139', 51, 'bronze');
  const lacquer = texturePair('#54191b', 33, 'wood');
  const wood = texturePair('#211819', 34, 'wood');
  const stone = texturePair('#30393a', 27, 'stone');
  stone.map.repeat.set(9, 9); stone.bump.repeat.set(9, 9); stone.rough.repeat.set(9, 9);
  const carpetMap = canvasTexture(512, (ctx, size) => {
    ctx.fillStyle = '#47151b'; ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = '#8b683b'; ctx.lineWidth = 5; ctx.strokeRect(18, 18, size - 36, size - 36);
    ctx.strokeStyle = 'rgba(178,133,66,.45)'; ctx.lineWidth = 2; ctx.strokeRect(31, 31, size - 62, size - 62);
    for (let y = 85; y < size; y += 170) for (let x = 85; x < size; x += 170) drawCloud(ctx, x, y, 0.72, 'rgba(164,119,60,.35)');
    noiseLayer(ctx, size, 716, 20); scratches(ctx, size, 719, 150);
  });
  carpetMap.repeat.set(1, 5);

  return {
    robe: new THREE.MeshPhysicalMaterial({ map: imperialCloth(false), bumpMap: cloth.bump, bumpScale: 0.012, roughness: 0.66, sheen: 0.75, sheenColor: new THREE.Color('#5c5045'), sheenRoughness: 0.72 }),
    robeRed: new THREE.MeshPhysicalMaterial({ map: imperialCloth(true), bumpMap: cloth.bump, bumpScale: 0.012, roughness: 0.7, sheen: 0.6, sheenColor: new THREE.Color('#743735') }),
    embroidery: new THREE.MeshPhysicalMaterial({ color: '#b18a48', metalness: 0.5, roughness: 0.43, sheen: 0.5 }),
    skin: new THREE.MeshPhysicalMaterial({ map: skin.map, bumpMap: skin.bump, bumpScale: 0.006, roughness: 0.57, clearcoat: 0.07, clearcoatRoughness: 0.65 }),
    skinDetail: new THREE.MeshStandardMaterial({ color: '#9b5d4a', roughness: 0.72 }),
    hair: new THREE.MeshStandardMaterial({ color: '#11100f', roughness: 0.76 }),
    lip: new THREE.MeshPhysicalMaterial({ color: '#7d4038', roughness: 0.52, clearcoat: 0.12 }),
    eyeWhite: new THREE.MeshPhysicalMaterial({ color: '#d9c7af', roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.1 }),
    iris: new THREE.MeshPhysicalMaterial({ color: '#332317', roughness: 0.26, clearcoat: 1 }),
    pupil: new THREE.MeshBasicMaterial({ color: '#060504' }),
    jade: new THREE.MeshPhysicalMaterial({ color: '#7daca0', roughness: 0.25, metalness: 0.05, transmission: 0.12, thickness: 0.18, clearcoat: 0.7, clearcoatRoughness: 0.2 }),
    gold: new THREE.MeshStandardMaterial({ color: '#a98545', metalness: 0.82, roughness: 0.3 }),
    bronze: new THREE.MeshStandardMaterial({ map: bronze.map, bumpMap: bronze.bump, bumpScale: 0.025, roughnessMap: bronze.rough, color: '#9b8660', metalness: 0.77, roughness: 0.46 }),
    lacquer: new THREE.MeshPhysicalMaterial({ map: lacquer.map, bumpMap: lacquer.bump, bumpScale: 0.018, roughness: 0.34, clearcoat: 0.65, clearcoatRoughness: 0.3 }),
    darkWood: new THREE.MeshStandardMaterial({ map: wood.map, bumpMap: wood.bump, bumpScale: 0.018, roughness: 0.53 }),
    stone: new THREE.MeshStandardMaterial({ map: stone.map, bumpMap: stone.bump, bumpScale: 0.035, roughnessMap: stone.rough, roughness: 0.48, metalness: 0.08 }),
    plaster: new THREE.MeshStandardMaterial({ color: '#2b2927', roughness: 0.93 }),
    carpet: new THREE.MeshStandardMaterial({ map: carpetMap, roughness: 0.94 }),
    sheepPlastic: new THREE.MeshPhysicalMaterial({ map: plastic.map, bumpMap: plastic.bump, bumpScale: 0.018, roughnessMap: plastic.rough, roughness: 0.38, clearcoat: 0.38, clearcoatRoughness: 0.4 }),
    sheepFace: new THREE.MeshPhysicalMaterial({ color: '#d7b89b', map: plastic.map, bumpMap: plastic.bump, bumpScale: 0.012, roughness: 0.4, clearcoat: 0.42, clearcoatRoughness: 0.36 }),
    redPlastic: new THREE.MeshPhysicalMaterial({ map: redPlastic.map, bumpMap: redPlastic.bump, bumpScale: 0.02, roughness: 0.4, clearcoat: 0.32, clearcoatRoughness: 0.46 }),
    bluePlastic: new THREE.MeshPhysicalMaterial({ map: bluePlastic.map, bumpMap: bluePlastic.bump, bumpScale: 0.016, roughness: 0.4, clearcoat: 0.35 }),
    rubber: new THREE.MeshStandardMaterial({ color: '#17191a', roughness: 0.88 }),
    chrome: new THREE.MeshStandardMaterial({ color: '#a9a59a', metalness: 0.94, roughness: 0.24 }),
    black: new THREE.MeshStandardMaterial({ color: '#0c0e0f', roughness: 0.56 }),
    lantern: new THREE.MeshPhysicalMaterial({ color: '#8d2522', emissive: '#b44223', emissiveIntensity: 1.35, roughness: 0.66, transmission: 0.05, thickness: 0.2 }),
  };
}
