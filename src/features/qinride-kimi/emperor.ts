import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  loftGeometry,
  mesh,
  roundedBox,
  smoothstep,
  SpringValue,
  taperedTubeGeometry,
  tube,
} from './geometry';
import type { MaterialLibrary } from './materials';

export interface EmperorMotion {
  pitch: number;
  velocity: number;
  acceleration: number;
  roll: number;
}

export interface EmperorRig {
  group: THREE.Group;
  update: (motion: EmperorMotion, dt: number, time: number) => void;
}

const gaussian = (x: number, y: number, cx: number, cy: number, sx: number, sy: number) => (
  Math.exp(-(((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2))
);

/**
 * The face is one continuous, densely sampled sculpted surface. Brow, sockets,
 * nose, cheeks, mouth and chin are displacement fields, not assembled blocks.
 */
function sculptedFace(material: THREE.Material): THREE.Mesh {
  const geometry = new THREE.SphereGeometry(1, 112, 80);
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i += 1) {
    const nx = positions.getX(i);
    const ny = positions.getY(i);
    const nz = positions.getZ(i);
    const jaw = ny < -0.12 ? 1 - smoothstep(0.12, 0.88, -ny) * 0.19 : 1;
    let x = nx * 0.355 * jaw;
    const y = ny * 0.47;
    let z = nz * 0.335;
    const front = smoothstep(0.05, 0.72, nz);
    const eyeL = gaussian(x, y, -0.135, 0.085, 0.095, 0.07);
    const eyeR = gaussian(x, y, 0.135, 0.085, 0.095, 0.07);
    const brow = gaussian(x, y, -0.14, 0.19, 0.13, 0.065) + gaussian(x, y, 0.14, 0.19, 0.13, 0.065);
    const noseBridge = gaussian(x, y, 0, 0.075, 0.055, 0.19);
    const noseTip = gaussian(x, y, 0, -0.105, 0.075, 0.068);
    const noseWings = gaussian(x, y, -0.057, -0.135, 0.04, 0.05) + gaussian(x, y, 0.057, -0.135, 0.04, 0.05);
    const cheeks = gaussian(x, y, -0.19, -0.065, 0.12, 0.13) + gaussian(x, y, 0.19, -0.065, 0.12, 0.13);
    const mouthPad = gaussian(x, y, 0, -0.255, 0.16, 0.09);
    const chin = gaussian(x, y, 0, -0.37, 0.13, 0.085);
    const philtrum = gaussian(x, y, 0, -0.19, 0.025, 0.055);
    z += front * (
      -0.031 * (eyeL + eyeR)
      + 0.025 * brow
      + 0.074 * noseBridge
      + 0.125 * noseTip
      + 0.036 * noseWings
      + 0.036 * cheeks
      + 0.024 * mouthPad
      + 0.032 * chin
      - 0.009 * philtrum
    );
    // A very small asymmetry prevents the synthetic mannequin look.
    x += front * 0.0018 * Math.sin(y * 19 + x * 11);
    positions.setXYZ(i, x, y, z);
  }
  geometry.computeVertexNormals();
  const face = mesh(geometry, material);
  face.name = 'continuous-sculpted-face';
  return face;
}

function curveTube(
  points: Array<[number, number, number]>,
  radius: number,
  material: THREE.Material,
  segments = 32,
): THREE.Mesh {
  return tube(points.map((p) => new THREE.Vector3(...p)), radius, material, segments, 10);
}

function buildEye(side: -1 | 1, materials: MaterialLibrary): { group: THREE.Group; blinkTarget: THREE.Group } {
  const group = new THREE.Group();
  group.position.set(side * 0.132, 0.075, 0.294);
  const blinkTarget = new THREE.Group();
  group.add(blinkTarget);
  const white = mesh(new THREE.SphereGeometry(1, 40, 28), materials.eyeWhite);
  white.scale.set(0.073, 0.034, 0.035);
  blinkTarget.add(white);
  const iris = mesh(new THREE.CircleGeometry(0.022, 40), materials.iris, [side * -0.003, -0.001, 0.0348]);
  blinkTarget.add(iris);
  const pupil = mesh(new THREE.CircleGeometry(0.0095, 32), materials.pupil, [side * -0.003, -0.001, 0.0354]);
  blinkTarget.add(pupil);
  const glint = mesh(new THREE.SphereGeometry(0.0045, 12, 8), new THREE.MeshBasicMaterial({ color: '#fff7df' }), [-0.009, 0.009, 0.037]);
  blinkTarget.add(glint);
  return { group, blinkTarget };
}

function buildCrown(materials: MaterialLibrary): {
  group: THREE.Group;
  strands: Array<{ group: THREE.Group; x: SpringValue; z: SpringValue; phase: number }>;
} {
  const group = new THREE.Group();
  const cap = mesh(new THREE.CylinderGeometry(0.265, 0.31, 0.22, 64, 4), materials.black, [0, 0.48, -0.015]);
  group.add(cap);
  const capBand = mesh(new THREE.TorusGeometry(0.292, 0.018, 10, 64), materials.gold, [0, 0.405, -0.015]);
  capBand.rotation.x = Math.PI / 2;
  group.add(capBand);

  const board = new THREE.Group();
  board.position.set(0, 0.615, 0.025);
  board.rotation.x = 0.035;
  group.add(board);
  board.add(mesh(roundedBox(0.77, 0.065, 0.96, 0.025, 4), materials.black));
  const underside = mesh(roundedBox(0.72, 0.018, 0.9, 0.018, 3), materials.robeRed, [0, -0.041, 0]);
  board.add(underside);
  const borderPoints = [
    new THREE.Vector3(-0.375, 0.038, -0.46), new THREE.Vector3(0.375, 0.038, -0.46),
    new THREE.Vector3(0.375, 0.038, 0.46), new THREE.Vector3(-0.375, 0.038, 0.46),
    new THREE.Vector3(-0.375, 0.038, -0.46),
  ];
  board.add(tube(borderPoints, 0.009, materials.gold, 80, 8));
  const topInset = mesh(roundedBox(0.59, 0.012, 0.74, 0.02, 3), materials.lacquer, [0, 0.039, 0]);
  board.add(topInset);
  // Gold hairpin and jade finials.
  const pin = mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.91, 16), materials.gold, [0, 0.5, -0.04]);
  pin.rotation.z = Math.PI / 2;
  group.add(pin);
  for (const side of [-1, 1]) {
    const finial = mesh(new THREE.SphereGeometry(0.047, 24, 16), materials.jade, [side * 0.46, 0.5, -0.04]);
    finial.scale.set(1.35, 0.72, 0.72);
    group.add(finial);
  }

  const strands: Array<{ group: THREE.Group; x: SpringValue; z: SpringValue; phase: number }> = [];
  for (const back of [false, true]) {
    for (let i = 0; i < 12; i += 1) {
      const strand = new THREE.Group();
      strand.position.set(-0.335 + i * (0.67 / 11), 0.575, back ? -0.425 : 0.48);
      group.add(strand);
      const length = back ? 0.45 : 0.53 + (i % 3) * 0.008;
      const cord = mesh(new THREE.CylinderGeometry(0.0032, 0.0032, length, 6), materials.gold, [0, -length / 2, 0]);
      strand.add(cord);
      const beads: THREE.BufferGeometry[] = [];
      for (let j = 0; j < 6; j += 1) {
        const bead = new THREE.SphereGeometry(j === 5 ? 0.025 : 0.018, 16, 12);
        bead.scale(1, 1.2, 1);
        bead.translate(0, -0.045 - j * (length - 0.07) / 5, 0);
        beads.push(bead);
      }
      const merged = mergeGeometries(beads, false);
      beads.forEach((g) => g.dispose());
      if (merged) strand.add(mesh(merged, materials.jade));
      strands.push({ group: strand, x: new SpringValue(0, 20 + i * 0.35, 5.1), z: new SpringValue(0, 17 + i * 0.3, 4.7), phase: i * 0.47 + (back ? 1.9 : 0) });
    }
  }
  return { group, strands };
}

function buildHead(materials: MaterialLibrary): {
  group: THREE.Group;
  eyes: THREE.Group[];
  crown: ReturnType<typeof buildCrown>;
} {
  const group = new THREE.Group();
  group.add(sculptedFace(materials.skin));

  const hairGeometry = new THREE.SphereGeometry(1, 72, 40, 0, Math.PI * 2, 0, 1.18);
  hairGeometry.scale(0.365, 0.485, 0.35);
  const hair = mesh(hairGeometry, materials.hair, [0, 0.008, -0.014]);
  group.add(hair);
  // A curved natural hairline, sideburns, and individual fine temple hairs.
  group.add(curveTube([
    [-0.29, 0.19, 0.18], [-0.19, 0.225, 0.275], [0, 0.245, 0.316], [0.19, 0.225, 0.275], [0.29, 0.19, 0.18],
  ], 0.012, materials.hair, 56));
  for (const side of [-1, 1]) {
    group.add(curveTube([
      [side * 0.315, 0.20, 0.09], [side * 0.33, 0.06, 0.10], [side * 0.315, -0.09, 0.12],
    ], 0.022, materials.hair, 28));
    const ear = mesh(new THREE.SphereGeometry(1, 36, 24), materials.skin, [side * 0.355, -0.015, -0.015]);
    ear.scale.set(0.065, 0.115, 0.047);
    group.add(ear);
    const inner = mesh(new THREE.TorusGeometry(0.043, 0.008, 10, 32, Math.PI * 1.65), materials.skinDetail, [side * 0.382, -0.012, 0.002]);
    inner.rotation.y = side * Math.PI / 2;
    inner.rotation.z = side > 0 ? 0.4 : -2.7;
    inner.scale.y = 1.45;
    group.add(inner);
  }

  const eyes: THREE.Group[] = [];
  for (const side of [-1, 1] as const) {
    const { group: eye, blinkTarget } = buildEye(side, materials);
    group.add(eye);
    eyes.push(blinkTarget);
    const x = side * 0.132;
    group.add(curveTube([
      [x - 0.073, 0.075, 0.294], [x - 0.04, 0.106, 0.316], [x, 0.115, 0.327], [x + 0.04, 0.104, 0.316], [x + 0.073, 0.075, 0.294],
    ], 0.008, materials.skinDetail, 40));
    group.add(curveTube([
      [x - 0.071, 0.073, 0.294], [x, 0.047, 0.315], [x + 0.071, 0.073, 0.294],
    ], 0.006, materials.skinDetail, 32));
    group.add(curveTube([
      [x - 0.068, 0.135, 0.288], [x, 0.151, 0.308], [x + 0.067, 0.132, 0.286],
    ], 0.0035, materials.skinDetail, 32));
    group.add(curveTube([
      [x - 0.078, 0.174, 0.277], [x - 0.025, 0.195, 0.302], [x + 0.038, 0.187, 0.295], [x + 0.075, 0.163, 0.27],
    ], 0.011, materials.hair, 36));
  }

  for (const side of [-1, 1]) {
    const nostril = mesh(new THREE.SphereGeometry(1, 24, 16), materials.lip, [side * 0.041, -0.134, 0.424]);
    nostril.scale.set(0.016, 0.007, 0.006);
    group.add(nostril);
  }
  group.add(curveTube([
    [-0.105, -0.245, 0.309], [-0.05, -0.231, 0.327], [0, -0.242, 0.334], [0.05, -0.231, 0.327], [0.105, -0.245, 0.309],
  ], 0.009, materials.lip, 44));
  group.add(curveTube([
    [-0.096, -0.248, 0.309], [0, -0.273, 0.329], [0.096, -0.248, 0.309],
  ], 0.011, materials.lip, 40));
  group.add(curveTube([
    [-0.09, -0.244, 0.318], [0, -0.253, 0.34], [0.09, -0.244, 0.318],
  ], 0.003, materials.hair, 32));

  // Moustache and beard use varied tapered curves rather than a solid wedge.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i += 1) {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * (0.008 + i * 0.008), -0.176 - i * 0.004, 0.37 - i * 0.006),
        new THREE.Vector3(side * (0.075 + i * 0.01), -0.187 - i * 0.006, 0.354 - i * 0.004),
        new THREE.Vector3(side * (0.145 + i * 0.006), -0.23 - i * 0.013, 0.30),
        new THREE.Vector3(side * (0.15 + i * 0.009), -0.31 - i * 0.018, 0.255),
      ]);
      group.add(mesh(taperedTubeGeometry(curve, (t) => 0.009 * (1 - t * 0.8), 28, 7), materials.hair));
    }
  }
  for (let i = 0; i < 13; i += 1) {
    const x = (i - 6) * 0.014;
    const length = 0.30 + (1 - Math.abs(i - 6) / 7) * 0.18 + (i % 3) * 0.015;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x * 0.75, -0.34, 0.285 - Math.abs(x) * 0.3),
      new THREE.Vector3(x, -0.43, 0.30),
      new THREE.Vector3(x * 1.12 + Math.sin(i) * 0.008, -0.34 - length * 0.72, 0.26),
      new THREE.Vector3(x * 0.7, -0.34 - length, 0.19),
    ]);
    group.add(mesh(taperedTubeGeometry(curve, (t) => (0.014 + (1 - Math.abs(i - 6) / 8) * 0.007) * (1 - t * 0.92), 36, 8), materials.hair));
  }

  const crown = buildCrown(materials);
  group.add(crown.group);
  return { group, eyes, crown };
}

function buildHand(side: -1 | 1, materials: MaterialLibrary): THREE.Group {
  const hand = new THREE.Group();
  const palm = mesh(new THREE.SphereGeometry(1, 32, 24), materials.skin);
  palm.scale.set(0.068, 0.08, 0.047);
  palm.rotation.x = -0.35;
  hand.add(palm);
  for (let i = 0; i < 4; i += 1) {
    const x = side * (-0.041 + i * 0.025);
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x, 0.038, 0.015),
      new THREE.Vector3(x, 0.014, 0.065),
      new THREE.Vector3(x, -0.035, 0.072),
      new THREE.Vector3(x, -0.056, 0.035),
    ]);
    hand.add(mesh(taperedTubeGeometry(curve, (t) => 0.0125 - t * 0.003, 20, 8), materials.skin));
  }
  const thumbCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(side * -0.058, 0.015, 0),
    new THREE.Vector3(side * -0.083, -0.01, 0.038),
    new THREE.Vector3(side * -0.055, -0.043, 0.06),
  ]);
  hand.add(mesh(taperedTubeGeometry(thumbCurve, (t) => 0.016 - t * 0.004, 20, 9), materials.skin));
  return hand;
}

function buildSleeve(side: -1 | 1, materials: MaterialLibrary): THREE.Group {
  const group = new THREE.Group();
  group.position.set(side * 0.34, 0.85, -0.005);
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(side * 0.16, -0.34, 0.14),
    new THREE.Vector3(side * 0.09, -0.52, 0.39),
    new THREE.Vector3(0, -0.57, 0.64),
  ]);
  group.add(mesh(taperedTubeGeometry(curve, (t) => 0.205 - t * 0.085 + Math.sin(t * Math.PI) * 0.025, 56, 24, 0.88), materials.robe));
  const cuff = mesh(new THREE.TorusGeometry(0.12, 0.026, 12, 40), materials.robeRed, [0, -0.57, 0.64]);
  cuff.rotation.x = 0.42;
  group.add(cuff);
  const cuffGold = mesh(new THREE.TorusGeometry(0.123, 0.008, 8, 40), materials.gold, [0, -0.558, 0.655]);
  cuffGold.rotation.x = 0.42;
  group.add(cuffGold);
  const hand = buildHand(side, materials);
  hand.position.set(0, -0.59, 0.70);
  hand.rotation.z = side * -0.11;
  group.add(hand);
  return group;
}

export function createEmperor(materials: MaterialLibrary): EmperorRig {
  const group = new THREE.Group();
  group.name = 'Qin-Shi-Huang';

  const skirt = new THREE.Group();
  const skirtMesh = mesh(loftGeometry([
    { y: -0.66, z: 0.30, rx: 0.53, rz: 0.54, fold: 0.095 },
    { y: -0.43, z: 0.22, rx: 0.52, rz: 0.48, fold: 0.075 },
    { y: -0.1, z: 0.06, rx: 0.43, rz: 0.34, fold: 0.055 },
    { y: 0.13, rx: 0.37, rz: 0.25, fold: 0.035 },
  ], 80, 7), materials.robeRed);
  skirt.add(skirtMesh);
  group.add(skirt);
  for (const side of [-1, 1]) {
    const boot = mesh(roundedBox(0.25, 0.19, 0.49, 0.075, 5), materials.black, [side * 0.255, -0.62, 0.59]);
    boot.rotation.x = -0.09;
    group.add(boot);
    const toe = mesh(new THREE.SphereGeometry(1, 32, 20), materials.black, [side * 0.255, -0.565, 0.82]);
    toe.scale.set(0.126, 0.105, 0.16);
    group.add(toe);
    group.add(curveTube([
      [side * 0.36, -0.54, 0.43], [side * 0.37, -0.54, 0.66], [side * 0.31, -0.48, 0.88],
    ], 0.009, materials.gold, 32));
  }

  const torso = new THREE.Group();
  group.add(torso);
  torso.add(mesh(loftGeometry([
    { y: -0.02, rx: 0.36, rz: 0.245, fold: 0.035 },
    { y: 0.28, rx: 0.37, rz: 0.25, fold: 0.035 },
    { y: 0.65, rx: 0.405, rz: 0.245, fold: 0.028 },
    { y: 0.88, rx: 0.43, rz: 0.225, fold: 0.022 },
    { y: 1.01, rx: 0.29, rz: 0.18, fold: 0.01 },
  ], 88, 8), materials.robe));
  const neck = mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.28, 48, 4), materials.skin, [0, 1.12, 0]);
  torso.add(neck);
  for (const side of [-1, 1]) {
    torso.add(curveTube([
      [side * 0.23, 0.99, 0.135], [side * 0.15, 0.82, 0.22], [0, 0.56, 0.265],
    ], 0.037, materials.robeRed, 40));
    torso.add(curveTube([
      [side * 0.245, 0.99, 0.15], [side * 0.164, 0.81, 0.237], [0, 0.545, 0.286],
    ], 0.008, materials.gold, 40));
  }
  // Shoulder rank badges and fine metallic piping.
  for (const side of [-1, 1]) {
    const shoulder = mesh(new THREE.SphereGeometry(1, 36, 20), materials.robe, [side * 0.365, 0.83, 0]);
    shoulder.scale.set(0.16, 0.11, 0.23);
    torso.add(shoulder);
    torso.add(curveTube([
      [side * 0.18, 0.93, 0.15], [side * 0.36, 0.89, 0.15], [side * 0.46, 0.81, 0.08],
    ], 0.009, materials.gold, 32));
  }

  const belt = mesh(new THREE.TorusGeometry(0.36, 0.033, 12, 72), materials.gold, [0, 0.22, 0]);
  belt.rotation.x = Math.PI / 2;
  belt.scale.z = 0.69;
  torso.add(belt);
  for (let i = -3; i <= 3; i += 1) {
    const plaque = mesh(roundedBox(0.075, 0.09, 0.026, 0.012, 3), i === 0 ? materials.jade : materials.bronze, [i * 0.087, 0.22, 0.253 - Math.abs(i) * 0.012]);
    torso.add(plaque);
  }

  const leftSleeve = buildSleeve(-1, materials);
  const rightSleeve = buildSleeve(1, materials);
  torso.add(leftSleeve, rightSleeve);

  const head = buildHead(materials);
  head.group.position.set(0, 1.43, 0.005);
  torso.add(head.group);

  const pendant = new THREE.Group();
  pendant.position.set(0, 0.19, 0.29);
  const pendantCord = curveTube([[0, 0, 0], [-0.045, -0.15, 0.025], [0, -0.28, 0.035], [0.045, -0.15, 0.025], [0, 0, 0]], 0.006, materials.gold, 40);
  pendant.add(pendantCord);
  const jadeRing = mesh(new THREE.TorusGeometry(0.072, 0.019, 16, 48), materials.jade, [0, -0.3, 0.04]);
  pendant.add(jadeRing);
  const tassel = mesh(new THREE.ConeGeometry(0.047, 0.23, 20, 5, true), materials.robeRed, [0, -0.48, 0.04]);
  pendant.add(tassel);
  torso.add(pendant);

  const torsoSpring = new SpringValue(0, 19, 5.4);
  const torsoRoll = new SpringValue(0, 16, 5.2);
  const headSpring = new SpringValue(0, 24, 6.8);
  const skirtSpring = new SpringValue(0, 13, 4.4);
  const sleeveSpring = new SpringValue(0, 15, 4.8);
  const pendantSpring = new SpringValue(0, 12, 3.5);
  let nextBlink = 2.1;
  let blinkStart = -10;

  return {
    group,
    update(motion, dt, time) {
      const breathe = Math.sin(time * 1.35) * 0.006 + Math.sin(time * 0.43) * 0.004;
      const torsoTarget = -motion.pitch * 0.32 - motion.acceleration * 0.013 + breathe;
      torso.rotation.x = torsoSpring.step(torsoTarget, dt);
      torso.rotation.z = torsoRoll.step(-motion.roll * 0.55 - motion.velocity * 0.007, dt);
      head.group.rotation.x = headSpring.step(-torso.rotation.x * 0.38 - motion.velocity * 0.012, dt);
      head.group.rotation.y = Math.sin(time * 0.31) * 0.025 + Math.sin(time * 0.09) * 0.018;
      skirt.rotation.x = skirtSpring.step(-motion.pitch * 0.1 + motion.acceleration * 0.004, dt);
      const sleeve = sleeveSpring.step(-motion.acceleration * 0.007, dt);
      leftSleeve.rotation.x = sleeve + Math.sin(time * 1.1) * 0.005;
      rightSleeve.rotation.x = sleeve + Math.sin(time * 1.1 + 0.7) * 0.005;
      pendant.rotation.x = pendantSpring.step(-motion.velocity * 0.08 - motion.acceleration * 0.018, dt);
      pendant.rotation.z = Math.sin(time * 1.7) * 0.035 + torso.rotation.z * -0.8;

      for (const strand of head.crown.strands) {
        strand.group.rotation.x = strand.x.step(-motion.pitch * 0.42 - motion.acceleration * 0.011 + Math.sin(time * 1.9 + strand.phase) * 0.008, dt);
        strand.group.rotation.z = strand.z.step(-motion.roll * 0.6 - motion.velocity * 0.008 + Math.sin(time * 1.37 + strand.phase) * 0.007, dt);
      }

      if (time > nextBlink) {
        blinkStart = time;
        nextBlink = time + 2.4 + (Math.sin(time * 12.9898) * 0.5 + 0.5) * 3.1;
      }
      const blinkAge = time - blinkStart;
      const blink = blinkAge < 0.16 ? Math.sin((blinkAge / 0.16) * Math.PI) : 0;
      for (const eye of head.eyes) eye.scale.y = Math.max(0.07, 1 - blink * 0.96);
    },
  };
}
