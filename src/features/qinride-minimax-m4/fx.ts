/**
 * 《始皇帝的摇摇车》MiniMax M4 版 — 梦核氛围层
 *
 * 浮尘、直棂窗斜进来的冷光、藻井垂下的天光、层层叠叠的雾。
 * 全部放在独立于主场景的 fxScene 里：主场景先算环境光闭塞，再把这些
 * 半透明的东西叠上去——否则它们会被 AO 当成实体，糊上一层脏黑。
 */
import * as THREE from 'three';
import { HALL } from './config';
import type { RideFrame } from './kinematics';
import { mulberry32 } from './math';
import type { Textures } from './textures';

export interface Fx {
  scene: THREE.Scene;
  update(time: number, pixelRatio: number): void;
  dispose(): void;
}

const DUST_VERT = /* glsl */ `
  attribute vec3 seed;
  uniform float uTime;
  uniform float uSize;
  uniform float uRatio;
  varying float vAlpha;
  void main() {
    vec3 p = position;
    p.x += sin(uTime * 0.11 * (0.5 + seed.x) + seed.y * 6.283) * 0.45;
    p.z += cos(uTime * 0.09 * (0.5 + seed.y) + seed.x * 6.283) * 0.45;
    p.y += sin(uTime * 0.07 * (0.6 + seed.z) + seed.x * 12.0) * 0.5;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float dist = -mv.z;
    gl_PointSize = uSize * uRatio * (0.45 + seed.z) / max(dist, 0.4);
    // 近处淡入、远处淡出；随呼吸忽明忽暗
    float breathe = 0.6 + 0.4 * sin(uTime * 0.5 + seed.y * 40.0);
    vAlpha = smoothstep(0.5, 2.2, dist) * (1.0 - smoothstep(11.0, 17.0, dist)) * (0.25 + 0.75 * seed.x) * breathe;
  }
`;

const DUST_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uColor;
  varying float vAlpha;
  void main() {
    float a = texture2D(uMap, gl_PointCoord).a * vAlpha;
    gl_FragColor = vec4(uColor * a, a);
  }
`;

export function buildFx(tex: Textures): Fx {
  const trash: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(o: T): T => {
    trash.push(o);
    return o;
  };
  const scene = new THREE.Scene();

  // —— 浮尘 ——
  const rnd = mulberry32(77);
  const N = 900;
  const pos = new Float32Array(N * 3);
  const seed = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = (rnd() * 2 - 1) * 7.5;
    pos[i * 3 + 1] = 0.3 + rnd() * 6.6;
    pos[i * 3 + 2] = -6.5 + rnd() * 15;
    seed[i * 3] = rnd();
    seed[i * 3 + 1] = rnd();
    seed[i * 3 + 2] = rnd();
  }
  const dustGeo = keep(new THREE.BufferGeometry());
  dustGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  dustGeo.setAttribute('seed', new THREE.BufferAttribute(seed, 3));
  const dustMat = keep(new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSize: { value: 26 },
      uRatio: { value: 1 },
      uMap: { value: tex.dust },
      uColor: { value: new THREE.Color('#ffd9b0').multiplyScalar(0.55) },
    },
    vertexShader: DUST_VERT,
    fragmentShader: DUST_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  }));
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  scene.add(dust);

  // —— 直棂窗的冷光：一道道斜切进来 ——
  const rayMat = keep(new THREE.MeshBasicMaterial({
    map: tex.shaft,
    color: new THREE.Color('#8fb0e6').multiplyScalar(0.5),
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  }));
  const rayGeos: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    for (const wz of [-5.6, 0.4, 6.4]) {
      const from = new THREE.Vector3(sx * (HALL.halfX - 0.2), 4.3, wz);
      const to = new THREE.Vector3(sx * 4.4, 0.02, wz + 1.6);
      const axis = to.clone().sub(from);
      const sideA = new THREE.Vector3(0, 0, 1).cross(axis).normalize(); // 垂直于光、且在 x-y 面内
      const sideB = new THREE.Vector3().crossVectors(axis, sideA).normalize();
      for (const side of [sideA, sideB]) {
        const g = new THREE.BufferGeometry();
        const w0 = 1.2;
        const w1 = 1.9;
        const a = from.clone().addScaledVector(side, -w0);
        const b = from.clone().addScaledVector(side, w0);
        const c = to.clone().addScaledVector(side, -w1);
        const d = to.clone().addScaledVector(side, w1);
        g.setAttribute('position', new THREE.Float32BufferAttribute([a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z], 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 0, 0, 1, 0], 2));
        g.setIndex([0, 2, 1, 1, 2, 3]);
        rayGeos.push(g);
      }
    }
  }
  const rays = new THREE.Mesh(keep(mergeSimple(rayGeos)), rayMat);
  rays.frustumCulled = false;
  scene.add(rays);

  // —— 藻井垂下的天光：一顶倒扣的光锥，罩住摇摇车 ——
  const shaftGeo = keep(new THREE.CylinderGeometry(0.9, 2.7, 9.2, 40, 1, true));
  {
    const uv = shaftGeo.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 3);
  }
  const shaftMat = keep(new THREE.MeshBasicMaterial({
    map: tex.shaft,
    color: new THREE.Color('#ffcf9a').multiplyScalar(0.36),
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  }));
  const shaft = new THREE.Mesh(shaftGeo, shaftMat);
  shaft.position.set(0, 5.1, 0.25);
  scene.add(shaft);

  // —— 雾层：远冷近暖的几片大雾 ——
  const hazeMats: THREE.MeshBasicMaterial[] = [];
  const haze = (z: number, y: number, w: number, h: number, color: string, k: number): void => {
    const m = keep(new THREE.MeshBasicMaterial({
      map: tex.glow,
      color: new THREE.Color(color).multiplyScalar(k),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }));
    hazeMats.push(m);
    const mesh = new THREE.Mesh(keep(new THREE.PlaneGeometry(w, h)), m);
    mesh.position.set(0, y, z);
    scene.add(mesh);
  };
  haze(-11.2, 3.2, 30, 9, '#6f86a8', 0.15);
  haze(-7.5, 2.2, 26, 7, '#7f8fb0', 0.1);
  haze(-3.4, 1.6, 20, 5, '#a08878', 0.07);
  haze(3.2, 1.2, 18, 4, '#b08a6a', 0.045);
  haze(6.5, 2.4, 22, 6, '#8a7a8a', 0.04);

  return {
    scene,
    update(time: number, pixelRatio: number) {
      dustMat.uniforms.uTime.value = time;
      dustMat.uniforms.uRatio.value = pixelRatio;
      // 光柱缓慢地明暗呼吸
      shaftMat.opacity = 0.5 + 0.1 * Math.sin(time * 0.37);
      rayMat.opacity = 0.46 + 0.08 * Math.sin(time * 0.23 + 1.3);
    },
    dispose() {
      for (const o of trash) o.dispose();
    },
  };
}

function mergeSimple(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (const g of geos) {
    const base = pos.length / 3;
    const p = g.getAttribute('position');
    const u = g.getAttribute('uv');
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      uv.push(u.getX(i), u.getY(i));
    }
    const ix = g.getIndex();
    if (ix) for (let i = 0; i < ix.count; i++) idx.push(base + ix.getX(i));
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(idx);
  return out;
}
