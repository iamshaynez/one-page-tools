import * as THREE from 'three';
import {
  canvasTexture,
  contactShadow,
  lathe,
  mesh,
  randomSource,
  roundedBox,
  tube,
} from './geometry';
import type { MaterialLibrary } from './materials';
import { inscriptionTexture } from './materials';

export interface PalaceRig {
  group: THREE.Group;
  daisHeight: number;
  update: (time: number) => void;
}

function bracketGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.68, -0.06);
  shape.lineTo(-0.68, 0.02);
  shape.quadraticCurveTo(-0.58, 0.16, -0.42, 0.11);
  shape.lineTo(-0.25, 0.07);
  shape.quadraticCurveTo(-0.17, 0.23, 0, 0.23);
  shape.quadraticCurveTo(0.17, 0.23, 0.25, 0.07);
  shape.lineTo(0.42, 0.11);
  shape.quadraticCurveTo(0.58, 0.16, 0.68, 0.02);
  shape.lineTo(0.68, -0.06);
  shape.quadraticCurveTo(0, 0.04, -0.68, -0.06);
  return new THREE.ExtrudeGeometry(shape, { depth: 0.18, bevelEnabled: true, bevelSize: 0.018, bevelThickness: 0.018, bevelSegments: 2, steps: 1 });
}

function createColumn(materials: MaterialLibrary, bracket: THREE.BufferGeometry): THREE.Group {
  const group = new THREE.Group();
  const base = lathe([
    [0, 0], [0.43, 0], [0.45, 0.08], [0.39, 0.16], [0.35, 0.21], [0.34, 0.34], [0.29, 0.4], [0, 0.4],
  ], materials.stone, 64);
  group.add(base);
  const shaft = mesh(new THREE.CylinderGeometry(0.27, 0.31, 4.65, 64, 8), materials.lacquer, [0, 2.69, 0]);
  group.add(shaft);
  for (const y of [0.47, 0.62, 4.75, 4.94]) {
    const band = mesh(new THREE.CylinderGeometry(0.305, 0.305, 0.065, 64), materials.bronze, [0, y, 0]);
    group.add(band);
  }
  // Fine gilt studs and an inlaid band break up the lacquer reflection.
  for (let i = 0; i < 12; i += 1) {
    const a = i * Math.PI / 6;
    const stud = mesh(new THREE.SphereGeometry(0.022, 12, 8), materials.gold, [Math.cos(a) * 0.307, 0.64, Math.sin(a) * 0.307]);
    group.add(stud);
  }
  const capital = new THREE.Group();
  capital.position.y = 4.88;
  for (let level = 0; level < 3; level += 1) {
    const scale = 0.64 + level * 0.24;
    const first = mesh(bracket, level === 1 ? materials.lacquer : materials.darkWood, [0, level * 0.22, -0.09]);
    first.scale.set(scale, 0.85, 1);
    capital.add(first);
    const cross = mesh(bracket, level === 1 ? materials.lacquer : materials.darkWood, [0, level * 0.22 + 0.07, 0]);
    cross.rotation.y = Math.PI / 2;
    cross.scale.set(scale, 0.85, 1);
    capital.add(cross);
    for (const side of [-1, 1]) {
      const block = mesh(roundedBox(0.22, 0.15, 0.26, 0.025, 3), materials.lacquer, [side * scale * 0.42, level * 0.22 + 0.13, 0]);
      capital.add(block);
    }
  }
  group.add(capital);
  return group;
}

function createBanner(text: string, materials: MaterialLibrary, uniforms: { uTime: { value: number } }): THREE.Group {
  const group = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({
    map: inscriptionTexture(text, true, true),
    roughness: 0.89,
    side: THREE.DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = `uniform float uTime;\n${shader.vertexShader}`;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      float hang = 1.0 - uv.y;
      transformed.z += sin(uv.y * 9.0 + uTime * 1.1 + position.x * 3.0) * 0.055 * hang;
      transformed.x += sin(uv.y * 5.0 + uTime * 0.7) * 0.018 * hang;
    `);
  };
  material.customProgramCacheKey = () => 'kimi-qin-banner-v1';
  const cloth = mesh(new THREE.PlaneGeometry(0.72, 2.15, 16, 40), material, [0, -1.12, 0]);
  group.add(cloth);
  const rod = mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.94, 20), materials.bronze);
  rod.rotation.z = Math.PI / 2;
  group.add(rod);
  for (const side of [-1, 1]) {
    const cap = mesh(new THREE.SphereGeometry(0.05, 20, 12), materials.gold, [side * 0.49, 0, 0]);
    group.add(cap);
    const tassel = mesh(new THREE.ConeGeometry(0.045, 0.38, 16, 4, true), materials.robeRed, [side * 0.34, -2.38, 0]);
    group.add(tassel);
  }
  return group;
}

function createLantern(materials: MaterialLibrary): THREE.Group {
  const group = new THREE.Group();
  const shade = lathe([
    [0, -0.37], [0.19, -0.35], [0.30, -0.20], [0.33, 0], [0.30, 0.20], [0.19, 0.35], [0, 0.37],
  ], materials.lantern, 64);
  group.add(shade);
  for (let i = 0; i < 12; i += 1) {
    const a = i * Math.PI / 6;
    const points: THREE.Vector3[] = [];
    for (let j = 0; j <= 16; j += 1) {
      const t = j / 16;
      const y = -0.34 + t * 0.68;
      const r = 0.16 + Math.sin(t * Math.PI) * 0.17;
      points.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
    }
    group.add(tube(points, 0.008, materials.gold, 24, 6));
  }
  for (const y of [-0.36, 0.36]) {
    const cap = mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.055, 48), materials.bronze, [0, y, 0]);
    group.add(cap);
  }
  const cord = mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.8, 10), materials.gold, [0, 0.77, 0]);
  group.add(cord);
  const tassel = mesh(new THREE.ConeGeometry(0.065, 0.55, 20, 6, true), materials.robeRed, [0, -0.68, 0]);
  group.add(tassel);
  return group;
}

function createDing(materials: MaterialLibrary): THREE.Group {
  const group = new THREE.Group();
  const vessel = lathe([
    [0.23, 0], [0.35, 0.06], [0.46, 0.26], [0.48, 0.47], [0.43, 0.62], [0.46, 0.67], [0.46, 0.72], [0.40, 0.72], [0.39, 0.64], [0.40, 0.46], [0.36, 0.22], [0.23, 0.10],
  ], materials.bronze, 72);
  vessel.position.y = 0.4;
  group.add(vessel);
  for (let i = 0; i < 3; i += 1) {
    const a = i * Math.PI * 2 / 3;
    const legCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(a) * 0.29, 0.49, Math.sin(a) * 0.29),
      new THREE.Vector3(Math.cos(a) * 0.35, 0.25, Math.sin(a) * 0.35),
      new THREE.Vector3(Math.cos(a) * 0.40, 0.02, Math.sin(a) * 0.40),
    ]);
    group.add(tube(legCurve, 0.055, materials.bronze, 32, 12));
  }
  for (const side of [-1, 1]) {
    const handle = mesh(new THREE.TorusGeometry(0.18, 0.035, 12, 40, Math.PI * 1.6), materials.bronze, [side * 0.43, 1.03, 0]);
    handle.rotation.y = Math.PI / 2;
    handle.rotation.z = side * 0.6;
    group.add(handle);
  }
  for (const y of [0.68, 0.93]) {
    const band = mesh(new THREE.TorusGeometry(y > 0.8 ? 0.465 : 0.41, 0.025, 10, 64), materials.gold, [0, y, 0]);
    band.rotation.x = Math.PI / 2;
    group.add(band);
  }
  for (let i = 0; i < 16; i += 1) {
    const a = i * Math.PI / 8;
    const boss = mesh(new THREE.SphereGeometry(0.035, 16, 12), materials.bronze, [Math.cos(a) * 0.46, 0.82, Math.sin(a) * 0.46]);
    group.add(boss);
  }
  const shadow = contactShadow(1.4, 1.4, 0.5);
  shadow.position.y = 0.01;
  group.add(shadow);
  return group;
}

function dustField(): THREE.Points {
  const rng = randomSource(9921);
  const positions = new Float32Array(650 * 3);
  for (let i = 0; i < 650; i += 1) {
    positions[i * 3] = (rng() - 0.5) * 13;
    positions[i * 3 + 1] = rng() * 5.6;
    positions[i * 3 + 2] = 4 - rng() * 15;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const sprite = canvasTexture(64, (ctx, size) => {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,239,190,.95)'); g.addColorStop(0.2, 'rgba(255,225,168,.4)'); g.addColorStop(1, 'rgba(255,220,160,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  }, false);
  return new THREE.Points(geometry, new THREE.PointsMaterial({
    color: '#d6c299', map: sprite, size: 0.055, transparent: true, opacity: 0.45,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
  }));
}

function lightShaft(): THREE.Mesh {
  const texture = canvasTexture(256, (ctx, size) => {
    const horizontal = ctx.createLinearGradient(0, 0, size, 0);
    horizontal.addColorStop(0, 'rgba(157,205,207,0)'); horizontal.addColorStop(0.5, 'rgba(157,205,207,.5)'); horizontal.addColorStop(1, 'rgba(157,205,207,0)');
    ctx.fillStyle = horizontal; ctx.fillRect(0, 0, size, size);
    ctx.globalCompositeOperation = 'destination-in';
    const vertical = ctx.createLinearGradient(0, 0, 0, size);
    vertical.addColorStop(0, 'rgba(255,255,255,.75)'); vertical.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = vertical; ctx.fillRect(0, 0, size, size);
  }, false);
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  return new THREE.Mesh(new THREE.PlaneGeometry(1.7, 7), material);
}

export function createPalace(materials: MaterialLibrary): PalaceRig {
  const group = new THREE.Group();
  group.name = 'Xianyang-palace';
  const floor = mesh(new THREE.PlaneGeometry(30, 34), materials.stone, [0, -0.025, -3]);
  floor.rotation.x = -Math.PI / 2;
  floor.castShadow = false;
  group.add(floor);
  const carpet = mesh(new THREE.PlaneGeometry(2.15, 18), materials.carpet, [0, 0.002, -1.5]);
  carpet.rotation.x = -Math.PI / 2;
  carpet.castShadow = false;
  group.add(carpet);

  const daisHeight = 0.34;
  const levels = [
    { w: 5.5, d: 4.5, h: 0.12, y: 0.06 },
    { w: 4.9, d: 3.95, h: 0.12, y: 0.16 },
    { w: 4.3, d: 3.45, h: 0.14, y: 0.27 },
  ];
  for (const level of levels) {
    group.add(mesh(roundedBox(level.w, level.h, level.d, 0.035, 3), materials.stone, [0, level.y, 0]));
    const trim = mesh(roundedBox(level.w + 0.025, 0.025, level.d + 0.025, 0.01, 2), materials.bronze, [0, level.y + level.h * 0.42, 0]);
    group.add(trim);
  }
  for (let i = 0; i < 4; i += 1) {
    const step = mesh(roundedBox(2.65 + i * 0.18, 0.075, 0.44, 0.025, 3), materials.stone, [0, 0.037 + i * 0.07, 2.45 - i * 0.31]);
    group.add(step);
  }
  const frontPlaque = mesh(new THREE.PlaneGeometry(0.58, 0.24), new THREE.MeshStandardMaterial({ map: inscriptionTexture('咸阳', false), roughness: 0.55 }), [0, 0.23, 1.733]);
  group.add(frontPlaque);

  const wall = mesh(roundedBox(13.2, 5.8, 0.35, 0.04, 3), materials.plaster, [0, 2.85, -9.2]);
  group.add(wall);
  for (const side of [-1, 1]) {
    const sideWall = mesh(roundedBox(0.3, 5.8, 18, 0.04, 3), materials.plaster, [side * 6.55, 2.85, -0.2]);
    group.add(sideWall);
  }
  const centralScreen = mesh(roundedBox(4.75, 4.55, 0.20, 0.04, 3), materials.lacquer, [0, 2.62, -8.96]);
  group.add(centralScreen);
  const halo = mesh(new THREE.TorusGeometry(1.52, 0.09, 18, 96), materials.bronze, [0, 2.74, -8.77]);
  group.add(halo);
  const haloInner = mesh(new THREE.TorusGeometry(1.31, 0.022, 10, 96), materials.gold, [0, 2.74, -8.66]);
  group.add(haloInner);
  for (let i = 0; i < 16; i += 1) {
    const a = i * Math.PI / 8;
    const ornament = mesh(new THREE.SphereGeometry(0.065, 20, 14), materials.gold, [Math.cos(a) * 1.52, 2.74 + Math.sin(a) * 1.52, -8.66]);
    ornament.scale.z = 0.45;
    group.add(ornament);
  }
  const heavenlyPlaque = mesh(new THREE.PlaneGeometry(2.35, 0.62), new THREE.MeshStandardMaterial({ map: inscriptionTexture('受命于天', false), roughness: 0.5 }), [0, 4.72, -8.74]);
  group.add(heavenlyPlaque);

  const bracket = bracketGeometry();
  const columns: THREE.Group[] = [];
  for (const z of [1.0, -3.25, -7.5]) {
    for (const x of [-3.65, 3.65]) {
      const column = createColumn(materials, bracket);
      column.position.set(x, 0, z);
      group.add(column);
      columns.push(column);
      const shadow = contactShadow(1.35, 1.35, 0.4);
      shadow.position.set(x, 0.004, z);
      group.add(shadow);
    }
    const beam = mesh(roundedBox(8.25, 0.32, 0.38, 0.035, 3), materials.darkWood, [0, 5.52, z]);
    group.add(beam);
    const beamInset = mesh(roundedBox(7.85, 0.075, 0.405, 0.02, 3), materials.lacquer, [0, 5.49, z + 0.01]);
    group.add(beamInset);
  }
  for (const x of [-3.65, 3.65]) {
    group.add(mesh(roundedBox(0.38, 0.36, 11, 0.035, 3), materials.darkWood, [x, 5.68, -3.2]));
  }
  const ceiling = mesh(new THREE.PlaneGeometry(13, 18), materials.darkWood, [0, 5.92, -1]);
  ceiling.rotation.x = Math.PI / 2;
  group.add(ceiling);
  for (let x = -5.5; x <= 5.5; x += 1.1) group.add(mesh(roundedBox(0.09, 0.16, 17, 0.018, 2), materials.lacquer, [x, 5.81, -1]));
  for (let z = -8.5; z <= 6; z += 1.1) group.add(mesh(roundedBox(12, 0.16, 0.09, 0.018, 2), materials.lacquer, [0, 5.80, z]));

  // Eaves with circular Qin-style tile ends and simple cloud-scroll stamps.
  for (let i = 0; i < 30; i += 1) {
    const x = -5.8 + i * 0.4;
    const tile = mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.12, 24), materials.bronze, [x, 5.68, 1.28]);
    tile.rotation.x = Math.PI / 2;
    group.add(tile);
    if (i % 2 === 0) {
      const stamp = mesh(new THREE.TorusGeometry(0.075, 0.009, 6, 24, Math.PI * 1.6), materials.gold, [x, 5.68, 1.35]);
      stamp.rotation.z = i * 0.4;
      group.add(stamp);
    }
  }

  const bannerUniforms = { uTime: { value: 0 } };
  for (const [x, text] of [[-2.35, '受命于天'], [2.35, '既寿永昌']] as const) {
    const banner = createBanner(text, materials, bannerUniforms);
    banner.position.set(x, 4.72, -6.9);
    group.add(banner);
  }

  const lanterns: THREE.Group[] = [];
  for (const [x, y, z] of [[-2.65, 3.75, 0.25], [2.65, 3.75, 0.25], [-2.7, 3.9, -4.1], [2.7, 3.9, -4.1]] as const) {
    const lantern = createLantern(materials);
    lantern.position.set(x, y, z);
    group.add(lantern);
    lanterns.push(lantern);
    if (z > -1) {
      const light = new THREE.PointLight('#e79a57', 10, 6.5, 2);
      light.position.set(x, y, z + 0.15);
      group.add(light);
    }
  }
  for (const x of [-2.55, 2.55]) {
    const ding = createDing(materials);
    ding.position.set(x, 0, -2.0);
    group.add(ding);
  }

  const shaftA = lightShaft();
  shaftA.position.set(-2.4, 3.1, -2.7);
  shaftA.rotation.set(-0.18, -0.25, -0.34);
  group.add(shaftA);
  const shaftB = lightShaft();
  shaftB.position.set(2.9, 3.35, -5.5);
  shaftB.rotation.set(-0.1, 0.4, 0.27);
  shaftB.scale.set(0.65, 1.1, 1);
  group.add(shaftB);

  const dust = dustField();
  group.add(dust);
  return {
    group,
    daisHeight,
    update(time) {
      bannerUniforms.uTime.value = time;
      lanterns.forEach((lantern, i) => {
        lantern.rotation.z = Math.sin(time * 0.55 + i * 1.4) * 0.012;
        lantern.rotation.x = Math.sin(time * 0.43 + i) * 0.008;
      });
      dust.rotation.y = Math.sin(time * 0.035) * 0.025;
      dust.position.y = Math.sin(time * 0.18) * 0.045;
      materials.lantern.emissiveIntensity = 1.3 + Math.sin(time * 2.7) * 0.055 + Math.sin(time * 7.1) * 0.025;
    },
  };
}
