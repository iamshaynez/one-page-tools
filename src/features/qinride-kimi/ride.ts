import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createEmperor } from './emperor';
import type { EmperorRig } from './emperor';
import {
  canvasTexture,
  contactShadow,
  mesh,
  roundedBox,
  SpringValue,
  taperedTubeGeometry,
  tube,
} from './geometry';
import type { MaterialLibrary } from './materials';
import { rideDecalTexture } from './materials';

interface Led {
  material: THREE.MeshStandardMaterial;
  color: THREE.Color;
  index: number;
}

export interface RideRig {
  group: THREE.Group;
  emperor: EmperorRig;
  boost: () => void;
  update: (time: number, dt: number, lightsOn: boolean, motionOn: boolean) => void;
  state: () => { boosted: boolean; pitch: number; remaining: number };
}

function sheepBodyGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.SphereGeometry(1, 80, 56);
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i += 1) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const ripple = 1 + Math.sin(Math.atan2(z, x) * 9 + y * 4) * 0.018;
    const flattenedY = y < -0.55 ? -0.55 + (y + 0.55) * 0.58 : y;
    p.setXYZ(i, x * 0.62 * ripple, flattenedY * 0.49, z * 0.79 * ripple);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function woolCluster(material: THREE.Material, head = false): THREE.Mesh {
  const pieces: THREE.BufferGeometry[] = [];
  const count = head ? 13 : 11;
  for (let i = 0; i < count; i += 1) {
    const a = (i / count) * Math.PI * 2;
    const geometry = new THREE.SphereGeometry(1, 28, 20);
    if (head) {
      const ring = i < 8;
      const angle = (i / 8) * Math.PI * 2;
      geometry.scale(0.14 + (i % 3) * 0.012, 0.13, 0.14);
      geometry.translate(
        ring ? Math.cos(angle) * 0.26 : (i - 10) * 0.07,
        ring ? 0.29 + Math.sin(angle) * 0.085 : 0.39,
        ring ? -0.045 + Math.sin(angle * 2) * 0.05 : 0.015,
      );
    } else {
      geometry.scale(0.21, 0.16 + (i % 2) * 0.025, 0.22);
      geometry.translate(Math.cos(a) * 0.43, 1.31 + Math.sin(i * 2.3) * 0.035, Math.sin(a) * 0.56 - 0.09);
    }
    pieces.push(geometry);
  }
  const merged = mergeGeometries(pieces, false);
  pieces.forEach((g) => g.dispose());
  return mesh(merged ?? new THREE.BufferGeometry(), material);
}

function helix(x: number, material: THREE.Material): THREE.Mesh {
  const points: THREE.Vector3[] = [];
  const turns = 8;
  for (let i = 0; i <= 160; i += 1) {
    const t = i / 160;
    const a = t * Math.PI * 2 * turns;
    points.push(new THREE.Vector3(x + Math.cos(a) * 0.105, 0.19 + t * 0.48, Math.sin(a) * 0.105 - 0.04));
  }
  return tube(new THREE.CatmullRomCurve3(points), 0.018, material, 180, 8);
}

function coinLabel(): THREE.CanvasTexture {
  const texture = canvasTexture(256, (ctx, size) => {
    ctx.fillStyle = '#d4bd78'; ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = '#6b3a27'; ctx.lineWidth = 8; ctx.strokeRect(10, 10, size - 20, size - 20);
    ctx.fillStyle = '#6e2b25'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '700 61px "PingFang SC", sans-serif'; ctx.fillText('壹元一次', size / 2, 76);
    ctx.font = '700 38px "PingFang SC", sans-serif'; ctx.fillText('童梦无限', size / 2, 142);
    ctx.font = '24px monospace'; ctx.fillText('COIN · MUSIC · RIDE', size / 2, 201);
  });
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}

function makeHandle(side: -1 | 1, materials: MaterialLibrary): THREE.Group {
  const group = new THREE.Group();
  const metalCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(side * 0.30, 1.37, 0.59),
    new THREE.Vector3(side * 0.37, 1.52, 0.51),
    new THREE.Vector3(side * 0.36, 1.66, 0.46),
  ]);
  group.add(tube(metalCurve, 0.024, materials.chrome, 32, 12));
  const grip = mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.20, 24), materials.redPlastic, [side * 0.36, 1.66, 0.46]);
  grip.rotation.z = Math.PI / 2;
  group.add(grip);
  for (let i = -3; i <= 3; i += 1) {
    const rib = mesh(new THREE.TorusGeometry(0.036, 0.004, 6, 20), materials.rubber, [side * 0.36 + i * 0.024, 1.66, 0.46]);
    rib.rotation.y = Math.PI / 2;
    group.add(rib);
  }
  return group;
}

function buildSheepHead(materials: MaterialLibrary): {
  group: THREE.Group;
  leftEar: THREE.Group;
  rightEar: THREE.Group;
} {
  const group = new THREE.Group();
  group.position.set(0, 1.34, 0.65);
  const skull = mesh(new THREE.SphereGeometry(1, 72, 52), materials.sheepPlastic);
  skull.scale.set(0.42, 0.45, 0.36);
  group.add(skull);
  const face = mesh(new THREE.SphereGeometry(1, 72, 48), materials.sheepFace, [0, -0.035, 0.205]);
  face.scale.set(0.335, 0.35, 0.19);
  group.add(face);
  group.add(woolCluster(materials.sheepPlastic, true));

  for (const side of [-1, 1]) {
    const eye = mesh(new THREE.SphereGeometry(1, 40, 28), materials.eyeWhite, [side * 0.135, 0.055, 0.365]);
    eye.scale.set(0.092, 0.12, 0.047);
    group.add(eye);
    const pupil = mesh(new THREE.SphereGeometry(1, 32, 24), materials.black, [side * 0.13, 0.047, 0.408]);
    pupil.scale.set(0.036, 0.055, 0.018);
    group.add(pupil);
    const glint = mesh(new THREE.SphereGeometry(0.013, 16, 12), new THREE.MeshBasicMaterial({ color: '#fff9e9' }), [side * 0.13 - 0.013, 0.072, 0.425]);
    group.add(glint);
    group.add(tube([
      new THREE.Vector3(side * 0.07, 0.205, 0.355),
      new THREE.Vector3(side * 0.135, 0.232, 0.347),
      new THREE.Vector3(side * 0.21, 0.205, 0.325),
    ], 0.012, materials.hair, 28, 8));
    const blushMaterial = new THREE.MeshStandardMaterial({ color: '#b96764', roughness: 0.8, transparent: true, opacity: 0.44 });
    const blush = mesh(new THREE.CircleGeometry(0.055, 32), blushMaterial, [side * 0.23, -0.105, 0.363]);
    blush.scale.y = 0.55;
    group.add(blush);
  }
  const nose = mesh(new THREE.SphereGeometry(1, 28, 20), materials.skinDetail, [0, -0.085, 0.407]);
  nose.scale.set(0.04, 0.025, 0.018);
  group.add(nose);
  group.add(tube([
    new THREE.Vector3(-0.13, -0.16, 0.363),
    new THREE.Vector3(-0.06, -0.205, 0.398),
    new THREE.Vector3(0, -0.21, 0.405),
    new THREE.Vector3(0.06, -0.205, 0.398),
    new THREE.Vector3(0.13, -0.16, 0.363),
  ], 0.011, materials.skinDetail, 40, 9));

  const ears: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const ear = new THREE.Group();
    ear.position.set(side * 0.36, 0.08, 0.005);
    const outerCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(side * 0.14, 0.02, 0.01),
      new THREE.Vector3(side * 0.22, -0.055, 0.025),
    ]);
    ear.add(mesh(taperedTubeGeometry(outerCurve, (t) => 0.10 * (1 - t * 0.55), 32, 18, 0.48), materials.sheepFace));
    const inner = mesh(new THREE.SphereGeometry(1, 28, 20), materials.skinDetail, [side * 0.135, -0.01, 0.06]);
    inner.scale.set(0.1, 0.045, 0.018);
    inner.rotation.z = side * -0.35;
    ear.add(inner);
    group.add(ear);
    ears.push(ear);
  }

  for (const side of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.23, 0.29, -0.06),
      new THREE.Vector3(side * 0.31, 0.47, -0.08),
      new THREE.Vector3(side * 0.27, 0.58, -0.12),
      new THREE.Vector3(side * 0.19, 0.51, -0.13),
    ]);
    const hornMaterial = new THREE.MeshStandardMaterial({ color: '#88735b', roughness: 0.63 });
    group.add(mesh(taperedTubeGeometry(curve, (t) => 0.065 * (1 - t * 0.75), 40, 16), hornMaterial));
    for (let j = 0; j < 5; j += 1) {
      const ring = mesh(new THREE.TorusGeometry(0.054 - j * 0.005, 0.005, 6, 24), materials.gold, [side * (0.25 + j * 0.01), 0.35 + j * 0.034, -0.072]);
      ring.rotation.x = 0.45;
      ring.rotation.z = side * -0.3;
      group.add(ring);
    }
  }
  return { group, leftEar: ears[0], rightEar: ears[1] };
}

export function createRide(materials: MaterialLibrary): RideRig {
  const group = new THREE.Group();
  group.name = 'weathered-pleasant-goat-ride';
  const shadow = contactShadow(2.6, 2.9, 0.68);
  shadow.position.y = 0.012;
  group.add(shadow);

  const base = mesh(roundedBox(1.58, 0.18, 1.92, 0.16, 6), materials.redPlastic, [0, 0.12, 0]);
  group.add(base);
  const baseRim = mesh(roundedBox(1.64, 0.055, 1.98, 0.15, 5), materials.chrome, [0, 0.045, 0]);
  group.add(baseRim);
  const foot = mesh(roundedBox(1.42, 0.055, 1.73, 0.12, 4), materials.rubber, [0, 0.018, 0]);
  group.add(foot);
  group.add(helix(-0.31, materials.chrome), helix(0.31, materials.chrome));

  const pivot = new THREE.Group();
  pivot.position.y = 0.62;
  group.add(pivot);
  const vehicle = new THREE.Group();
  vehicle.position.y = -0.62;
  pivot.add(vehicle);

  vehicle.add(mesh(sheepBodyGeometry(), materials.sheepPlastic, [0, 0.95, 0]));
  vehicle.add(woolCluster(materials.sheepPlastic));
  const seat = mesh(roundedBox(0.72, 0.15, 0.65, 0.12, 6), materials.redPlastic, [0, 1.34, -0.27]);
  vehicle.add(seat);
  const seatBack = mesh(roundedBox(0.69, 0.48, 0.13, 0.1, 5), materials.redPlastic, [0, 1.53, -0.56]);
  seatBack.rotation.x = -0.15;
  vehicle.add(seatBack);
  for (const side of [-1, 1]) {
    const footrest = mesh(roundedBox(0.23, 0.065, 0.42, 0.045, 4), materials.bluePlastic, [side * 0.53, 0.62, 0.26]);
    vehicle.add(footrest);
    vehicle.add(makeHandle(side as -1 | 1, materials));
  }

  const head = buildSheepHead(materials);
  vehicle.add(head.group);
  const bell = mesh(new THREE.SphereGeometry(0.085, 32, 24), materials.gold, [0, 1.06, 0.74]);
  bell.scale.y = 0.85;
  vehicle.add(bell);
  const bellSlit = mesh(roundedBox(0.09, 0.012, 0.012, 0.004, 2), materials.black, [0, 1.035, 0.814]);
  vehicle.add(bellSlit);

  const decal = mesh(new THREE.PlaneGeometry(0.62, 0.48), new THREE.MeshStandardMaterial({
    map: rideDecalTexture(), transparent: true, roughness: 0.65, polygonOffset: true, polygonOffsetFactor: -2,
  }), [0, 0.77, 0.773]);
  decal.rotation.x = -0.11;
  vehicle.add(decal);

  // A visible molding seam and fasteners sell the mass-produced plastic shell.
  for (const side of [-1, 1]) {
    vehicle.add(tube([
      new THREE.Vector3(side * 0.58, 0.78, -0.55),
      new THREE.Vector3(side * 0.625, 0.91, 0),
      new THREE.Vector3(side * 0.54, 0.84, 0.59),
    ], 0.007, materials.skinDetail, 56, 6));
    for (const z of [-0.48, 0.42]) {
      const screw = mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.012, 20), materials.chrome, [side * 0.6, 0.91, z]);
      screw.rotation.z = Math.PI / 2;
      vehicle.add(screw);
    }
  }

  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 1.04, -0.71), new THREE.Vector3(0, 1.14, -0.92), new THREE.Vector3(0.04, 1.27, -0.97),
  ]);
  const tail = mesh(taperedTubeGeometry(tailCurve, (t) => 0.105 * (1 - t * 0.65), 32, 16), materials.sheepPlastic);
  vehicle.add(tail);

  const coinBox = mesh(roundedBox(0.46, 0.51, 0.20, 0.055, 5), materials.redPlastic, [0, 0.42, 0.91]);
  group.add(coinBox);
  const coinFace = mesh(new THREE.PlaneGeometry(0.36, 0.36), new THREE.MeshStandardMaterial({ map: coinLabel(), roughness: 0.6 }), [0, 0.43, 1.013]);
  group.add(coinFace);
  const slot = mesh(roundedBox(0.15, 0.025, 0.018, 0.007, 3), materials.black, [0, 0.62, 1.018]);
  group.add(slot);
  const coinReturn = mesh(roundedBox(0.15, 0.09, 0.022, 0.018, 3), materials.chrome, [0, 0.25, 1.018]);
  group.add(coinReturn);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i += 1) {
      const hole = mesh(new THREE.CircleGeometry(0.014, 16), materials.black, [side * 0.51, 0.16 + (i % 2) * 0.035, 0.73 + i * 0.06]);
      hole.rotation.y = side * Math.PI / 2;
      group.add(hole);
    }
  }

  const leds: Led[] = [];
  const palette = ['#ff4949', '#ffbd32', '#48d98a', '#36cdea', '#617dff', '#f06fbe'];
  const addLed = (position: THREE.Vector3, index: number, scale = 1) => {
    const color = new THREE.Color(palette[index % palette.length]);
    const material = new THREE.MeshStandardMaterial({ color: color.clone().multiplyScalar(0.6), emissive: color, emissiveIntensity: 1, roughness: 0.22 });
    const bulb = mesh(new THREE.SphereGeometry(0.034 * scale, 20, 14), material);
    bulb.position.copy(position);
    vehicle.add(bulb);
    leds.push({ material, color, index });
  };
  for (let i = 0; i < 20; i += 1) {
    const a = (i / 20) * Math.PI * 2;
    addLed(new THREE.Vector3(Math.cos(a) * 0.615, 0.96 + Math.sin(i * 2.1) * 0.035, Math.sin(a) * 0.775), i);
  }
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * Math.PI * 2;
    addLed(new THREE.Vector3(Math.cos(a) * 0.42, 1.34 + Math.sin(a) * 0.44, 0.65 + Math.cos(a) * 0.36), i + 20, 0.85);
  }
  const glowLeft = new THREE.PointLight('#ff507b', 0, 2.5, 2);
  glowLeft.position.set(-0.45, 1.05, 0.8);
  vehicle.add(glowLeft);
  const glowRight = new THREE.PointLight('#42d9e8', 0, 2.5, 2);
  glowRight.position.set(0.45, 1.05, 0.8);
  vehicle.add(glowRight);

  const emperor = createEmperor(materials);
  emperor.group.position.set(0, 1.38, -0.24);
  vehicle.add(emperor.group);

  const pitch = new SpringValue(0, 16, 4.7);
  const roll = new SpringValue(0, 13, 4.2);
  const bounce = new SpringValue(0, 24, 5.8);
  const power = new SpringValue(0.42, 4, 3.4);
  const headLag = new SpringValue(0, 19, 5.2);
  const earLag = new SpringValue(0, 14, 4.1);
  let boostRemaining = 0;
  let previousVelocity = 0;

  return {
    group,
    emperor,
    boost() { boostRemaining = 22; },
    state: () => ({ boosted: boostRemaining > 0, pitch: pitch.value, remaining: boostRemaining }),
    update(time, dt, lightsOn, motionOn) {
      if (motionOn) boostRemaining = Math.max(0, boostRemaining - dt);
      const strength = power.step(boostRemaining > 0 ? 1 : 0.43, dt);
      const phase = time * (2.05 + strength * 0.58);
      const motor = Math.sin(phase) + 0.27 * Math.sin(phase * 2.37 + 0.72) + 0.095 * Math.sin(phase * 4.19 + 1.7);
      const targetPitch = motionOn ? motor * (0.11 + strength * 0.105) : 0;
      pitch.step(targetPitch, dt);
      const velocity = pitch.velocity;
      const acceleration = dt > 0 ? THREE.MathUtils.clamp((velocity - previousVelocity) / dt, -35, 35) : 0;
      previousVelocity = velocity;
      const rollTarget = motionOn ? Math.sin(phase * 0.73 + 0.4) * 0.025 * strength + Math.sin(phase * 1.91) * 0.009 : 0;
      roll.step(rollTarget, dt);
      const bounceTarget = motionOn ? (Math.sin(phase * 2.1 + 0.5) * 0.018 + Math.sin(phase * 5.3) * 0.006) * strength : 0;
      bounce.step(bounceTarget, dt);
      pivot.rotation.x = pitch.value;
      pivot.rotation.z = roll.value;
      pivot.position.y = 0.62 + bounce.value;
      emperor.update({ pitch: pitch.value, velocity, acceleration, roll: roll.value }, dt, time);
      head.group.rotation.x = headLag.step(-pitch.value * 0.25 + acceleration * 0.0035, dt);
      head.group.rotation.z = Math.sin(time * 1.13) * 0.013 - roll.value * 0.4;
      const ear = earLag.step(velocity * 0.055, dt);
      head.leftEar.rotation.z = ear + Math.sin(time * 2.7) * 0.025 * strength;
      head.rightEar.rotation.z = -ear - Math.sin(time * 2.7 + 0.8) * 0.025 * strength;
      tail.rotation.x = Math.sin(time * 3.2 + pitch.value * 4) * 0.12 * strength;

      const chase = time * (5.2 + strength * 1.8);
      for (const led of leds) {
        const distance = ((led.index - chase) % leds.length + leds.length) % leds.length;
        const wrapped = Math.min(distance, leds.length - distance);
        const runner = Math.max(0, 1 - wrapped / 3.1);
        const sparkle = Math.max(0, Math.sin(time * (3.7 + (led.index % 5) * 0.31) + led.index * 2.17));
        const intensity = lightsOn ? 0.28 + runner * 3.1 + sparkle ** 9 * 1.7 : 0;
        led.material.emissiveIntensity = intensity;
        led.material.color.copy(led.color).multiplyScalar(lightsOn ? 0.52 + Math.min(1, intensity) * 0.3 : 0.12);
      }
      glowLeft.intensity = lightsOn ? 0.28 + Math.max(0, Math.sin(time * 4.3)) * 0.42 : 0;
      glowRight.intensity = lightsOn ? 0.25 + Math.max(0, Math.sin(time * 3.7 + 2)) * 0.38 : 0;
    },
  };
}
