import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  DampedSpring,
  TasselPendulumBank,
  computeLimbBasis,
  solveTwoBoneIK,
} from './kinematics.ts';
import type { RideKinematics, TextureBundle } from './types.ts';

export interface EmperorRig {
  root: THREE.Group;
  update(
    dt: number,
    time: number,
    rideKin: RideKinematics,
    leftGripWorld: THREE.Vector3,
    rightGripWorld: THREE.Vector3,
    handlebarAxisWorld: THREE.Vector3
  ): void;
}

function gaussian2(du: number, dv: number, su: number, sv: number): number {
  const eu = du / su;
  const ev = dv / sv;
  return Math.exp(-(eu * eu + ev * ev));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Generates a single continuous C2 sculpted cranial/facial mesh (128x96)
 * with anatomically sculpted zygomatic arches, brow ridge, recessed orbits,
 * glabellar frown, aquiline nasal bridge, nostril wings & hollows, nasolabial folds,
 * philtrum, Cupid's bow lips, and strong mandible/chin.
 */
function createSculptedHeadGeometry(): THREE.BufferGeometry {
  const segU = 128;
  const segV = 96;
  const cols = segU + 1;
  const rows = segV + 1;

  const positions = new Float32Array(cols * rows * 3);
  const uvs = new Float32Array(cols * rows * 2);
  const indices: number[] = [];

  for (let j = 0; j < rows; j++) {
    const v = j / segV; // 0 = neck base, 1 = crown top

    // Height profile calibrated to skin texture landmarks:
    // chin v=0.255 (-0.073m), lips v=0.35 (-0.042m), nose tip v=0.435 (-0.017m),
    // eyes v=0.535 (+0.011m), brow v=0.585 (+0.025m), crown v=1.0 (+0.130m)
    const neckBlend = smoothstep(0.24, 0.0, v);
    const y = -0.155 + 0.285 * v + 0.013 * Math.sin(v * Math.PI) - 0.014 * neckBlend;

    // Crown top smooth elliptical closure
    const topT = Math.min(1, (1 - v) / 0.34);
    const topCap = Math.pow(Math.sin(topT * Math.PI * 0.5), 0.72);

    // Base lateral & sagittal widths from neck into cranium
    const skullFade = smoothstep(0.14, 0.34, v);
    const rxBase = (0.052 + 0.030 * skullFade + 0.005 * Math.sin(smoothstep(0.3, 0.75, v) * Math.PI)) * topCap;
    const rzFrontBase = (0.054 + 0.035 * skullFade) * topCap;
    const rzBackBase = (0.056 + 0.048 * smoothstep(0.20, 0.58, v)) * topCap;

    for (let i = 0; i < cols; i++) {
      // Exact seam wrap: i=0 and i=segU evaluate identical azimuth
      const u = i === segU ? 1.0 : i / segU;
      const phi = (u - 0.5) * Math.PI * 2; // u=0.5 -> phi=0 -> +Z face center
      const sinP = Math.sin(phi);
      const cosP = Math.cos(phi);

      const rzBase = cosP >= 0 ? rzFrontBase : rzBackBase;
      let x = sinP * rxBase;
      let z = cosP * rzBase;
      let yOut = y;

      // Subtle cranial oval tapering toward jaw (v in [0.22..0.46])
      const jawTaper = smoothstep(0.46, 0.24, v) * smoothstep(0.12, 0.26, v);
      x *= 1 - 0.14 * jawTaper * Math.max(0, cosP);

      // Facial anatomical sculpting around u = 0.5
      const du = u - 0.5;
      const absU = Math.abs(du);

      // 1. Submental neck/jaw undercut (defines crisp jawline silhouette)
      z -= 0.017 * gaussian2(du, v - 0.195, 0.13, 0.052);
      yOut -= 0.004 * gaussian2(du, v - 0.245, 0.055, 0.035);

      // 2. Strong square-rounded imperial chin & mandible corners
      z += 0.017 * gaussian2(du, v - 0.258, 0.046, 0.038);
      x += Math.sign(du) * 0.008 * gaussian2(absU - 0.145, v - 0.33, 0.055, 0.055);
      z += 0.005 * gaussian2(absU - 0.125, v - 0.32, 0.055, 0.048);

      // 3. Zygomatic cheekbones (proud East Asian midface) & subtle buccal hollow
      z += 0.010 * gaussian2(absU - 0.098, v - 0.445, 0.048, 0.045);
      x += Math.sign(du) * 0.006 * gaussian2(absU - 0.115, v - 0.455, 0.045, 0.042);
      z -= 0.0055 * gaussian2(absU - 0.095, v - 0.365, 0.038, 0.040);

      // 4. Recessed Eye Orbits (clean open sockets cradling expressive eyeballs)
      const eyeOrbit = gaussian2(absU - 0.068, v - 0.535, 0.035, 0.025);
      z -= 0.0145 * eyeOrbit;

      // Upper brow ridge & sculpted East Asian upper/lower orbital rims
      z += 0.0092 * gaussian2(absU - 0.068, v - 0.580, 0.042, 0.020);
      z += 0.0042 * gaussian2(absU - 0.068, v - 0.556, 0.028, 0.009);
      z += 0.0036 * gaussian2(absU - 0.068, v - 0.506, 0.026, 0.009);

      // 5. Stern furrowed glabella (川字纹) & temple hollow
      z -= 0.0032 * gaussian2(du, v - 0.582, 0.008, 0.024);
      z += 0.0045 * gaussian2(absU - 0.016, v - 0.582, 0.010, 0.022);
      x -= Math.sign(du) * 0.0045 * gaussian2(absU - 0.155, v - 0.585, 0.035, 0.048);

      // 6. Continuous Sculpted Nose (bridge, tip, nostril wings & concave nostril recesses)
      // Nasal root transition (山根)
      z += 0.006 * gaussian2(du, v - 0.535, 0.018, 0.024);
      // Aquiline nasal bridge
      const bridgeEnv = smoothstep(0.545, 0.495, v) * smoothstep(0.418, 0.448, v);
      z += 0.0225 * bridgeEnv * gaussian2(du, 0, 0.021, 1.0);
      // Rounded dignified nasal tip
      z += 0.026 * gaussian2(du, v - 0.436, 0.022, 0.022);
      yOut -= 0.0035 * gaussian2(du, v - 0.432, 0.020, 0.018);
      // Nostril wings (鼻翼)
      const wing = gaussian2(absU - 0.031, v - 0.425, 0.013, 0.013);
      z += 0.0105 * wing;
      x += Math.sign(du) * 0.0045 * wing;
      // Genuine concave nostril recesses underneath nose
      const nostrilHole = gaussian2(absU - 0.017, v - 0.415, 0.009, 0.0075);
      z -= 0.0065 * nostrilHole;
      yOut += 0.0055 * nostrilHole;

      // 7. Nasolabial folds (鼻唇沟)
      const foldV = Math.max(0.335, Math.min(0.435, v));
      const foldU = 0.041 + ((0.435 - foldV) / 0.10) * 0.032;
      const foldMask = smoothstep(0.325, 0.355, v) * smoothstep(0.445, 0.415, v);
      z -= 0.0036 * foldMask * gaussian2(absU - foldU, 0, 0.0085, 1.0);
      z += 0.0032 * foldMask * gaussian2(absU - (foldU + 0.016), 0, 0.013, 1.0);

      // 8. Philtrum, Cupid's Bow Upper Lip, Lip Parting Crease, Lower Lip & Mentolabial Sulcus
      // Philtrum groove + twin ridges
      z -= 0.0032 * gaussian2(du, v - 0.392, 0.008, 0.018);
      z += 0.0024 * gaussian2(absU - 0.012, v - 0.390, 0.007, 0.017);
      // Cupid's bow upper lip
      const lipWidthEnv = gaussian2(du, 0, 0.044, 1.0);
      const cupidDip = 1.0 - 0.25 * gaussian2(du, 0, 0.009, 1.0) + 0.22 * gaussian2(absU - 0.016, 0, 0.010, 1.0);
      z += 0.0095 * lipWidthEnv * cupidDip * gaussian2(0, v - 0.363, 1.0, 0.011);
      // Crisp lip parting crease
      z -= 0.0058 * gaussian2(du, v - 0.350, 0.046, 0.0055);
      // Full lower lip
      z += 0.010 * gaussian2(du, v - 0.335, 0.038, 0.012);
      // Mentolabial sulcus under lower lip
      z -= 0.0048 * gaussian2(du, v - 0.304, 0.034, 0.012);

      // Forehead slight imperial dome
      z += 0.006 * gaussian2(du, v - 0.655, 0.11, 0.065);

      const idx = (j * cols + i) * 3;
      positions[idx] = x;
      positions[idx + 1] = yOut;
      positions[idx + 2] = z;

      const uvIdx = (j * cols + i) * 2;
      uvs[uvIdx] = u;
      uvs[uvIdx + 1] = v;
    }
  }

  for (let j = 0; j < segV; j++) {
    for (let i = 0; i < segU; i++) {
      const a = j * cols + i;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, b, d);
      indices.push(a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Weld normal seam along u=0 and u=1 at back of skull
  const norms = geo.getAttribute('normal') as THREE.BufferAttribute;
  for (let j = 0; j < rows; j++) {
    const i0 = j * cols;
    const i1 = j * cols + segU;
    const nx = (norms.getX(i0) + norms.getX(i1)) * 0.5;
    const ny = (norms.getY(i0) + norms.getY(i1)) * 0.5;
    const nz = (norms.getZ(i0) + norms.getZ(i1)) * 0.5;
    const inv = 1 / Math.max(1e-6, Math.hypot(nx, ny, nz));
    norms.setXYZ(i0, nx * inv, ny * inv, nz * inv);
    norms.setXYZ(i1, nx * inv, ny * inv, nz * inv);
  }
  norms.needsUpdate = true;

  return geo;
}

/**
 * Sculpted organic ear geometry (concha + helix rim + full earlobe)
 */
function createOrganicEarGeometry(side: 1 | -1): THREE.BufferGeometry {
  const segU = 24;
  const segV = 24;
  const geo = new THREE.SphereGeometry(0.022, segU, segV);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i) * 1.58;
    let z = pos.getZ(i) * 0.92;

    // Flatten laterally, flare backward outer helix, hollow inner concha
    x *= 0.42;
    const r = Math.hypot(y / 1.55, z);
    const isOuterSide = x * side > 0;
    if (isOuterSide) {
      // Concha depression inside, raised helix rim near edge
      const bowl = Math.exp(-Math.pow((r - 0.004) / 0.011, 2));
      const rim = Math.exp(-Math.pow((r - 0.018) / 0.0055, 2));
      x += side * (-0.0055 * bowl + 0.0042 * rim);
    }
    // Full imperial earlobe at bottom
    if (y < -0.014) {
      z += 0.003 * (-y - 0.014) * 35;
      x += side * 0.0015;
    }
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function createStrandsGeometry(
  curves: Array<{ pts: THREE.Vector3[]; rStart: number; rEnd: number; segs: number }>
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const spec of curves) {
    const curve = new THREE.CatmullRomCurve3(spec.pts);
    const tube = new THREE.TubeGeometry(curve, spec.segs, spec.rStart, 6, false);
    const pos = tube.getAttribute('position') as THREE.BufferAttribute;
    const radialSegs = 6;
    const ringVerts = radialSegs + 1;

    // Taper radius cleanly along curve parameter t
    for (let s = 0; s <= spec.segs; s++) {
      const t = s / spec.segs;
      const center = curve.getPointAt(t);
      const scale = (spec.rStart * (1 - t) + spec.rEnd * t) / spec.rStart;
      for (let r = 0; r < ringVerts; r++) {
        const idx = s * ringVerts + r;
        const dx = pos.getX(idx) - center.x;
        const dy = pos.getY(idx) - center.y;
        const dz = pos.getZ(idx) - center.z;
        pos.setXYZ(idx, center.x + dx * scale, center.y + dy * scale, center.z + dz * scale);
      }
    }
    tube.computeVertexNormals();
    parts.push(tube);
  }
  const merged = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  return merged;
}

function createLoftedTorsoGeometry(): THREE.BufferGeometry {
  // Smooth organic imperial torso & robe shoulder mantle
  const segU = 48;
  const segV = 32;
  const cols = segU + 1;
  const rows = segV + 1;
  const pos = new Float32Array(cols * rows * 3);
  const uvs = new Float32Array(cols * rows * 2);
  const indices: number[] = [];

  for (let j = 0; j < rows; j++) {
    const v = j / segV; // 0 = waist/hip skirt top, 1 = collar base
    const y = v * 0.48;

    // Broad commanding shoulders, stout imperial chest, tapered waist flare
    const rx =
      0.165 +
      0.048 * Math.sin(smoothstep(0.15, 0.92, v) * Math.PI * 0.85) -
      0.065 * smoothstep(0.86, 1.0, v) +
      0.025 * smoothstep(0.25, 0.0, v);
    const rz =
      0.118 +
      0.022 * Math.sin(v * Math.PI) -
      0.036 * smoothstep(0.86, 1.0, v) +
      0.02 * smoothstep(0.25, 0.0, v);

    for (let i = 0; i < cols; i++) {
      const u = i === segU ? 1.0 : i / segU;
      const phi = (u - 0.5) * Math.PI * 2;
      let x = Math.sin(phi) * rx;
      let z = Math.cos(phi) * rz;

      // Slight forward chest curvature & robe drape pleats
      z += 0.016 * Math.max(0, Math.cos(phi)) * Math.sin(v * Math.PI);
      const pleat = 0.005 * Math.sin(phi * 10) * smoothstep(0.55, 0.05, v);
      x += Math.sin(phi) * pleat;
      z += Math.cos(phi) * pleat;

      const idx = (j * cols + i) * 3;
      pos[idx] = x;
      pos[idx + 1] = y;
      pos[idx + 2] = z;

      const uvIdx = (j * cols + i) * 2;
      uvs[uvIdx] = u;
      uvs[uvIdx + 1] = 0.22 + v * 0.72;
    }
  }

  for (let j = 0; j < segV; j++) {
    for (let i = 0; i < segU; i++) {
      const a = j * cols + i;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createPleatedSkirtGeometry(): THREE.BufferGeometry {
  const segU = 56;
  const segV = 20;
  const cols = segU + 1;
  const rows = segV + 1;
  const pos = new Float32Array(cols * rows * 3);
  const uvs = new Float32Array(cols * rows * 2);
  const indices: number[] = [];

  for (let j = 0; j < rows; j++) {
    const v = j / segV; // 0 = hem, 1 = waist
    const t = 1 - v; // 0 at waist -> 1 at knee hem
    const y = 0.09 - t * 0.30;

    // Flare naturally over seated bent thighs/knees (+Z & +-X)
    const rx = 0.175 + 0.165 * Math.pow(t, 0.78);
    const rzFront = 0.145 + 0.245 * Math.pow(t, 0.75);
    const rzBack = 0.145 + 0.085 * Math.pow(t, 0.85);

    for (let i = 0; i < cols; i++) {
      const u = i === segU ? 1.0 : i / segU;
      const phi = (u - 0.5) * Math.PI * 2;
      const sinP = Math.sin(phi);
      const cosP = Math.cos(phi);

      const pleat = 0.012 * Math.sin(phi * 18) * smoothstep(0.08, 0.85, t);
      const rz = cosP >= 0 ? rzFront : rzBack;

      let x = sinP * (rx + pleat);
      let z = cosP * (rz + pleat);
      // Slight saddle arch in front/back center so skirt drapes cleanly on thighs
      const saddleArch = 0.045 * Math.exp(-Math.pow(sinP / 0.35, 2)) * t;
      const yFinal = y + saddleArch;
      if (cosP > 0.3 && Math.abs(sinP) < 0.32) {
        z *= 0.92;
      }

      const idx = (j * cols + i) * 3;
      pos[idx] = x;
      pos[idx + 1] = yFinal;
      pos[idx + 2] = z;

      const uvIdx = (j * cols + i) * 2;
      uvs[uvIdx] = u;
      uvs[uvIdx + 1] = v * 0.42;
    }
  }

  for (let j = 0; j < segV; j++) {
    for (let i = 0; i < segU; i++) {
      const a = j * cols + i;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createFlaredTrouserGeometry(length: number): THREE.BufferGeometry {
  const segU = 22;
  const segV = 16;
  const cols = segU + 1;
  const rows = segV + 1;
  const pos = new Float32Array(cols * rows * 3);
  const uvs = new Float32Array(cols * rows * 2);
  const indices: number[] = [];

  for (let j = 0; j < rows; j++) {
    const v = j / segV; // 0 = ankle cuff, 1 = knee top
    const t = 1 - v; // 0 at knee -> 1 at ankle
    const y = -t * length;
    // Draped cloth profile: full at knee, soft calf gather, slight ceremonial flare near ankle
    const radius = 0.088 - 0.022 * Math.sin(t * Math.PI * 0.78) + 0.012 * Math.pow(t, 2.5);

    for (let i = 0; i < cols; i++) {
      const u = i === segU ? 1.0 : i / segU;
      const a = u * Math.PI * 2;
      const fold = 0.005 * Math.sin(a * 8 + t * 2.5);
      const r = radius + fold;

      const idx = (j * cols + i) * 3;
      pos[idx] = Math.sin(a) * r * 1.08;
      pos[idx + 1] = y;
      pos[idx + 2] = Math.cos(a) * r;

      const uvIdx = (j * cols + i) * 2;
      uvs[uvIdx] = u;
      uvs[uvIdx + 1] = 0.1 + v * 0.75;
    }
  }

  for (let j = 0; j < segV; j++) {
    for (let i = 0; i < segU; i++) {
      const a = j * cols + i;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, d, b, a, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createWideSleeveDrapeGeometry(): THREE.BufferGeometry {
  const segU = 28;
  const segV = 18;
  const cols = segU + 1;
  const rows = segV + 1;
  const pos = new Float32Array(cols * rows * 3);
  const uvs = new Float32Array(cols * rows * 2);
  const indices: number[] = [];

  for (let j = 0; j < rows; j++) {
    const v = j / segV; // 0 = bottom hem, 1 = top forearm attach
    const t = 1 - v; // 0 top -> 1 bottom
    const y = -t * 0.30;
    const rx = 0.048 + 0.042 * Math.sin(Math.pow(t, 0.7) * Math.PI * 0.65);
    const rz = 0.078 + 0.088 * Math.pow(t, 0.72);

    for (let i = 0; i < cols; i++) {
      const u = i === segU ? 1.0 : i / segU;
      const a = u * Math.PI * 2;
      const fold = 0.008 * Math.sin(a * 7 + t * 2.0) * smoothstep(0.15, 0.9, t);

      const idx = (j * cols + i) * 3;
      pos[idx] = Math.sin(a) * (rx + fold * 0.6);
      pos[idx + 1] = y - 0.025 * Math.cos(a) * t; // sweeping diagonal Chinese sleeve hem
      pos[idx + 2] = Math.cos(a) * (rz + fold);

      const uvIdx = (j * cols + i) * 2;
      uvs[uvIdx] = u;
      uvs[uvIdx + 1] = 0.06 + v * 0.62;
    }
  }

  for (let j = 0; j < segV; j++) {
    for (let i = 0; i < segU; i++) {
      const a = j * cols + i;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, d, b, a, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createMianguanCrown(
  textures: TextureBundle,
  goldMat: THREE.Material,
  jadeMat: THREE.Material,
  crimsonMat: THREE.Material,
  lacquerBlackMat: THREE.Material
): {
  crownGroup: THREE.Group;
  updateTassels: (bank: TasselPendulumBank) => void;
} {
  const crownGroup = new THREE.Group();

  // Black silk crown cap (冠武) & top bun (发髻)
  const capGeo = new THREE.CylinderGeometry(0.088, 0.095, 0.075, 32);
  const cap = new THREE.Mesh(capGeo, lacquerBlackMat);
  cap.position.set(0, 0.072, -0.008);
  cap.castShadow = true;
  crownGroup.add(cap);

  const bunGeo = new THREE.CylinderGeometry(0.038, 0.044, 0.068, 24);
  const bun = new THREE.Mesh(bunGeo, lacquerBlackMat);
  bun.position.set(0, 0.128, -0.012);
  bun.castShadow = true;
  crownGroup.add(bun);

  // Horizontal White Jade Hairpin (玉笄) piercing bun laterally
  const pinShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.24, 16), jadeMat);
  pinShaft.rotation.z = Math.PI * 0.5;
  pinShaft.position.set(0, 0.128, -0.012);
  crownGroup.add(pinShaft);
  for (const s of [-1, 1]) {
    const capKnob = new THREE.Mesh(new THREE.SphereGeometry(0.011, 14, 12), goldMat);
    capKnob.position.set(s * 0.122, 0.128, -0.012);
    crownGroup.add(capKnob);
  }

  // Crimson silk ear-cords (紞) & smaller translucent Celadon-Jade Ear-Plugs (充耳)
  for (const s of [-1, 1]) {
    const cordCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.090, 0.088, -0.010),
      new THREE.Vector3(s * 0.094, 0.034, -0.010),
      new THREE.Vector3(s * 0.092, -0.006, -0.009),
    ]);
    const cord = new THREE.Mesh(new THREE.TubeGeometry(cordCurve, 12, 0.0018, 8, false), crimsonMat);
    crownGroup.add(cord);

    const chongEr = new THREE.Mesh(new THREE.CylinderGeometry(0.0044, 0.0056, 0.014, 14), jadeMat);
    chongEr.position.set(s * 0.092, -0.013, -0.009);
    crownGroup.add(chongEr);
  }

  // Crown stem supporting YanBan board
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.038, 0.055, 20), lacquerBlackMat);
  stem.position.set(0, 0.165, -0.010);
  crownGroup.add(stem);

  // 延板 (YanBan Mortarboard): rounded front (+Z), square back (-Z), pitched slightly forward
  const boardPivot = new THREE.Group();
  boardPivot.position.set(0, 0.200, -0.004);
  boardPivot.rotation.x = 0.065; // classical slight forward cant
  crownGroup.add(boardPivot);

  const w = 0.225;
  const hw = w * 0.5;
  const backZ = -0.205;
  const frontFlatZ = 0.135;
  const frontTipZ = 0.215;

  const boardShape = new THREE.Shape();
  // Shape XY maps into XZ after rotateX(-PI/2) -> +Y becomes -Z, so use -z for Y!
  boardShape.moveTo(-hw, -backZ);
  boardShape.lineTo(hw, -backZ);
  boardShape.lineTo(hw, -frontFlatZ);
  boardShape.quadraticCurveTo(hw, -frontTipZ, 0, -frontTipZ);
  boardShape.quadraticCurveTo(-hw, -frontTipZ, -hw, -frontFlatZ);
  boardShape.closePath();

  const boardGeo = new THREE.ExtrudeGeometry(boardShape, {
    depth: 0.012,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.003,
    bevelSegments: 2,
    curveSegments: 24,
  });
  boardGeo.rotateX(-Math.PI * 0.5);

  const boardTop = new THREE.Mesh(boardGeo, lacquerBlackMat);
  boardTop.castShadow = true;
  boardTop.receiveShadow = true;
  boardPivot.add(boardTop);

  // Crimson lacquer underside inlay plate
  const underShape = boardShape.clone();
  const underGeo = new THREE.ExtrudeGeometry(underShape, {
    depth: 0.002,
    bevelEnabled: false,
    curveSegments: 20,
  });
  underGeo.rotateX(-Math.PI * 0.5);
  const underPlate = new THREE.Mesh(underGeo, crimsonMat);
  underPlate.scale.set(0.92, 1, 0.92);
  underPlate.position.y = -0.0032;
  boardPivot.add(underPlate);

  // Gold perimeter trim ridge
  const rimPts: THREE.Vector3[] = [];
  const shapePts = boardShape.getPoints(36);
  for (const p of shapePts) {
    rimPts.push(new THREE.Vector3(p.x, 0.006, -p.y));
  }
  const rimCurve = new THREE.CatmullRomCurve3(rimPts, true);
  const rimMesh = new THREE.Mesh(new THREE.TubeGeometry(rimCurve, 72, 0.0045, 8, true), goldMat);
  boardPivot.add(rimMesh);

  // 24 Articulated Tassel Strings (12 Front, 12 Back), each with 12 colorful ritual jade beads (288 beads total)
  const perSide = 12;
  const beadsPerStrand = 12;
  const totalBeads = perSide * 2 * beadsPerStrand;
  const beadGeo = new THREE.SphereGeometry(0.0047, 10, 8);
  const beadMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.14,
    metalness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.35,
  });
  const beadInstanced = new THREE.InstancedMesh(beadGeo, beadMat, totalBeads);
  beadInstanced.castShadow = true;
  crownGroup.add(beadInstanced);

  // Classic ritual Five-Element jade bead colors (五彩玉珠): Vermilion, Obsidian-Teal, Amber-Gold, Mutton-Fat White, Emerald-Jade
  const ritualPalette = [
    new THREE.Color('#c92d25'),
    new THREE.Color('#276a63'),
    new THREE.Color('#e8b848'),
    new THREE.Color('#ede8dc'),
    new THREE.Color('#35916b'),
  ];

  // Silk cord threads (1 instanced thin cylinder per strand = 24 instances)
  const cordGeo = new THREE.CylinderGeometry(0.001, 0.001, 0.118, 6);
  cordGeo.translate(0, -0.059, 0);
  const cordMat = new THREE.MeshStandardMaterial({ color: 0xb92b24, roughness: 0.65 });
  const cordInstanced = new THREE.InstancedMesh(cordGeo, cordMat, perSide * 2);
  boardPivot.add(cordInstanced);

  const strandAnchors: THREE.Vector3[] = [];
  for (let s = 0; s < 2; s++) {
    const isFront = s === 0;
    for (let k = 0; k < perSide; k++) {
      const t = k / (perSide - 1) - 0.5; // -0.5..+0.5
      const x = t * 0.195;
      const z = isFront
        ? frontFlatZ + (1 - Math.pow(Math.abs(t) * 2, 2)) * (frontTipZ - frontFlatZ) - 0.010
        : backZ + 0.010;
      strandAnchors.push(new THREE.Vector3(x, -0.002, z));
    }
  }

  // Assign per-bead ritual colors once
  for (let i = 0; i < totalBeads; i++) {
    const beadIdx = i % beadsPerStrand;
    beadInstanced.setColorAt(i, ritualPalette[beadIdx % ritualPalette.length]);
  }
  if (beadInstanced.instanceColor) beadInstanced.instanceColor.needsUpdate = true;

  const dummy = new THREE.Object3D();
  const strandDummy = new THREE.Object3D();
  const beadLocal = new THREE.Vector3();
  const beadWorld = new THREE.Vector3();
  const invCrownMat = new THREE.Matrix4();
  const strandQuat = new THREE.Quaternion();
  const strandEuler = new THREE.Euler(0, 0, 0, 'XYZ');

  const updateTassels = (bank: TasselPendulumBank) => {
    crownGroup.updateWorldMatrix(true, false);
    boardPivot.updateWorldMatrix(true, false);
    invCrownMat.copy(crownGroup.matrixWorld).invert();

    let beadCounter = 0;
    for (let s = 0; s < bank.strands.length; s++) {
      const state = bank.strands[s];
      const anchor = strandAnchors[s];

      strandEuler.set(state.pitch, 0, state.roll, 'XYZ');
      strandQuat.setFromEuler(strandEuler);

      // Update cord in boardPivot space
      strandDummy.position.copy(anchor);
      strandDummy.quaternion.copy(strandQuat);
      strandDummy.scale.set(1, 1, 1);
      strandDummy.updateMatrix();
      cordInstanced.setMatrixAt(s, strandDummy.matrix);

      // Place 12 jade beads along the swung string in crownGroup space (hanging right to brow level)
      for (let b = 0; b < beadsPerStrand; b++) {
        const drop = 0.012 + b * 0.0088;
        beadLocal.set(0, -drop, 0).applyQuaternion(strandQuat).add(anchor);
        // Convert boardPivot local -> world -> crownGroup local
        beadWorld.copy(beadLocal).applyMatrix4(boardPivot.matrixWorld).applyMatrix4(invCrownMat);

        dummy.position.copy(beadWorld);
        dummy.rotation.set(0, 0, 0);
        const beadScale = b === beadsPerStrand - 1 ? 1.24 : 1.0;
        dummy.scale.setScalar(beadScale);
        dummy.updateMatrix();
        beadInstanced.setMatrixAt(beadCounter++, dummy.matrix);
      }
    }
    cordInstanced.instanceMatrix.needsUpdate = true;
    beadInstanced.instanceMatrix.needsUpdate = true;
  };

  // Unused texture parameter kept in signature for future crown relief
  void textures;

  return { crownGroup, updateTassels };
}

function createSculptedHand(
  side: 1 | -1,
  skinMat: THREE.Material,
  jadeMat: THREE.Material
): THREE.Group {
  const hand = new THREE.Group();

  // Palm sculpted rounded pad resting cleanly at wrist/bar contact
  const palmGeo = new THREE.SphereGeometry(0.025, 16, 14);
  palmGeo.scale(0.95, 1.12, 0.56);
  const palm = new THREE.Mesh(palmGeo, skinMat);
  palm.position.set(0, 0.014, -0.012);
  palm.castShadow = true;
  hand.add(palm);

  // 4 Articulated Fingers curling tightly around the handlebar grip centered at (0, -0.002, 0.002)
  const fingerOffsets = [-0.019, -0.006, 0.007, 0.019];
  const fingerLengths = [0.036, 0.041, 0.039, 0.032];
  for (let f = 0; f < 4; f++) {
    const fGroup = new THREE.Group();
    fGroup.position.set(fingerOffsets[f] * side, -0.006, -0.008);

    const prox = new THREE.Mesh(new THREE.CapsuleGeometry(0.0058, fingerLengths[f] * 0.45, 6, 10), skinMat);
    prox.position.set(0, -fingerLengths[f] * 0.22, 0.012);
    prox.rotation.x = 0.85;
    prox.castShadow = true;
    fGroup.add(prox);

    const dist = new THREE.Mesh(new THREE.CapsuleGeometry(0.005, fingerLengths[f] * 0.42, 6, 10), skinMat);
    dist.position.set(0, -fingerLengths[f] * 0.34, 0.028);
    dist.rotation.x = 1.95;
    dist.castShadow = true;
    fGroup.add(dist);

    hand.add(fGroup);
  }

  // Opposing Thumb + Carved White-Jade Archer's Thumb Ring (玉扳指)
  const thumbGroup = new THREE.Group();
  thumbGroup.position.set(-side * 0.020, 0.012, -0.002);
  thumbGroup.rotation.set(0.55, 0, -side * 0.65);

  const thumbSeg = new THREE.Mesh(new THREE.CapsuleGeometry(0.0068, 0.024, 6, 10), skinMat);
  thumbSeg.position.set(0, -0.014, 0.008);
  thumbSeg.rotation.x = 0.75;
  thumbSeg.castShadow = true;
  thumbGroup.add(thumbSeg);

  const jadeThumbRing = new THREE.Mesh(new THREE.CylinderGeometry(0.0086, 0.0086, 0.011, 14), jadeMat);
  jadeThumbRing.position.set(0, -0.011, 0.006);
  jadeThumbRing.rotation.x = 0.75;
  thumbGroup.add(jadeThumbRing);

  hand.add(thumbGroup);
  return hand;
}

function createQinJadeSword(
  lacquerBlackMat: THREE.Material,
  goldMat: THREE.Material,
  jadeMat: THREE.Material,
  crimsonMat: THREE.Material
): THREE.Group {
  const sword = new THREE.Group();

  // Sculpted Jade-Fitted Bronze Sword (玉具太阿剑) - shorter scabbard for clean saddle clearance
  const scabbard = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.011, 0.50, 8), lacquerBlackMat);
  scabbard.scale.set(0.65, 1, 1.35);
  scabbard.position.set(0, -0.25, 0);
  scabbard.castShadow = true;
  sword.add(scabbard);

  // Jade Scabbard Slide (玉璏) & Jade Chape (玉珌)
  const slide = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.058, 0.034), jadeMat);
  slide.position.set(0, -0.14, 0.008);
  sword.add(slide);

  const chape = new THREE.Mesh(new THREE.BoxGeometry(0.023, 0.034, 0.030), jadeMat);
  chape.position.set(0, -0.505, 0);
  sword.add(chape);

  // Gilded bronze sword guard (格) & Jade throat collar
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.024, 0.072), goldMat);
  guard.position.set(0, 0.012, 0);
  sword.add(guard);

  // Crimson silk-wrapped hilt + Jade Pommel (玉首)
  const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.16, 14), crimsonMat);
  hilt.position.set(0, 0.10, 0);
  sword.add(hilt);

  const pommel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.018, 0.016, 18), jadeMat);
  pommel.position.set(0, 0.186, 0);
  sword.add(pommel);

  // Hanging crimson sword tassel
  const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.085, 10), crimsonMat);
  tassel.position.set(0, 0.145, -0.022);
  tassel.rotation.x = 0.25;
  sword.add(tassel);

  return sword;
}

function createCeremonialShoe(
  side: 1 | -1,
  lacquerBlackMat: THREE.Material,
  crimsonMat: THREE.Material,
  goldMat: THREE.Material
): THREE.Group {
  const shoe = new THREE.Group();

  // Double-layered white/gold ceremonial sole (玄舄)
  const soleGeo = new THREE.BoxGeometry(0.088, 0.024, 0.205);
  const sole = new THREE.Mesh(soleGeo, new THREE.MeshStandardMaterial({ color: 0xded9cb, roughness: 0.72 }));
  sole.position.set(0, -0.058, 0.048);
  sole.castShadow = true;
  shoe.add(sole);

  // Main black silk shoe upper
  const upperGeo = new THREE.BoxGeometry(0.082, 0.056, 0.175);
  const upper = new THREE.Mesh(upperGeo, lacquerBlackMat);
  upper.position.set(0, -0.022, 0.036);
  upper.castShadow = true;
  shoe.add(upper);

  // Classic Qin upturned double-peaked cloud toe (翘头履)
  const toeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.042, 0.105),
    new THREE.Vector3(0, -0.028, 0.162),
    new THREE.Vector3(0, 0.015, 0.172),
  ]);
  const toe = new THREE.Mesh(new THREE.TubeGeometry(toeCurve, 12, 0.028, 10, false), crimsonMat);
  toe.scale.set(1.15, 0.75, 1.0);
  shoe.add(toe);

  // Gold cloud collar trim around ankle
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.008, 8, 18), goldMat);
  collar.rotation.x = Math.PI * 0.5;
  collar.position.set(0, 0.012, 0.005);
  shoe.add(collar);

  shoe.rotation.y = side * 0.08;
  return shoe;
}

export function createEmperorRig(textures: TextureBundle): EmperorRig {
  const root = new THREE.Group();
  root.name = 'EmperorRoot';

  // Materials
  const skinMat = new THREE.MeshPhysicalMaterial({
    map: textures.skin.map,
    normalMap: textures.skin.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: textures.skin.roughnessMap,
    roughness: 0.78,
    metalness: 0.0,
    sheen: 0.16,
    sheenRoughness: 0.65,
    sheenColor: new THREE.Color('#f0ccaa'),
    clearcoat: 0.06,
    clearcoatRoughness: 0.58,
  });

  const robeMat = new THREE.MeshPhysicalMaterial({
    map: textures.imperialRobe.map,
    normalMap: textures.imperialRobe.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: textures.imperialRobe.roughnessMap,
    metalnessMap: textures.imperialRobe.metalnessMap,
    roughness: 0.88,
    metalness: 0.85,
    sheen: 0.42,
    sheenRoughness: 0.52,
    sheenColor: new THREE.Color('#2f354b'),
    side: THREE.DoubleSide,
  });

  const crimsonMat = new THREE.MeshPhysicalMaterial({
    map: textures.crimsonTrim.map,
    normalMap: textures.crimsonTrim.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: textures.crimsonTrim.roughnessMap,
    roughness: 0.78,
    sheen: 0.50,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color('#e24d3b'),
    side: THREE.DoubleSide,
  });

  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xe3ba54,
    roughness: 0.24,
    metalness: 0.92,
    envMapIntensity: 1.45,
  });

  const jadeMat = new THREE.MeshPhysicalMaterial({
    color: 0xe4ead8,
    roughness: 0.16,
    metalness: 0.02,
    transmission: 0.18,
    thickness: 0.04,
    clearcoat: 0.9,
    clearcoatRoughness: 0.12,
  });

  const celadonJadeMat = new THREE.MeshPhysicalMaterial({
    color: 0xc7d4c4,
    roughness: 0.14,
    metalness: 0.01,
    transmission: 0.34,
    thickness: 0.025,
    clearcoat: 0.92,
    clearcoatRoughness: 0.1,
  });

  const emeraldJadeMat = new THREE.MeshPhysicalMaterial({
    color: 0x3b8f72,
    roughness: 0.15,
    metalness: 0.02,
    clearcoat: 0.95,
    clearcoatRoughness: 0.1,
  });

  const lacquerBlackMat = new THREE.MeshPhysicalMaterial({
    color: 0x111218,
    roughness: 0.24,
    metalness: 0.08,
    clearcoat: 0.82,
    clearcoatRoughness: 0.18,
  });

  const hairMat = new THREE.MeshPhysicalMaterial({
    color: 0x241d1b,
    roughness: 0.44,
    metalness: 0.04,
    sheen: 0.42,
    sheenRoughness: 0.42,
    sheenColor: new THREE.Color('#5a4b43'),
  });

  // --- HIPS, PLEATED CEREMONIAL SKIRT (裳), BENT THIGHS & FOOTREST SHOES ---
  const hipGroup = new THREE.Group();
  root.add(hipGroup);

  const pleatedSkirt = new THREE.Mesh(createPleatedSkirtGeometry(), crimsonMat);
  pleatedSkirt.castShadow = true;
  pleatedSkirt.receiveShadow = true;
  hipGroup.add(pleatedSkirt);

  // Legs (Hip -> Bent Thigh straddling saddle -> Draped Flared Trouser -> Shoe cleanly on footrest)
  // Widened footrest top plates sit at (+-0.315, -0.50, +0.24) relative to seatAnchor
  for (const s of [-1, 1] as const) {
    const hipPos = new THREE.Vector3(s * 0.15, 0.05, -0.04);
    const kneePos = new THREE.Vector3(s * 0.285, -0.02, 0.30);
    const anklePos = new THREE.Vector3(s * 0.315, -0.43, 0.22);

    const thighLen = hipPos.distanceTo(kneePos);
    const thighDrape = new THREE.Mesh(createFlaredTrouserGeometry(thighLen), robeMat);
    thighDrape.position.copy(hipPos);
    computeLimbBasis(hipPos, kneePos, new THREE.Vector3(0, 1, 0), thighDrape.quaternion);
    thighDrape.castShadow = true;
    hipGroup.add(thighDrape);

    const kneeFold = new THREE.Mesh(new THREE.SphereGeometry(0.088, 16, 12), robeMat);
    kneeFold.scale.set(1.05, 0.88, 1.12);
    kneeFold.position.copy(kneePos);
    hipGroup.add(kneeFold);

    const shinLen = kneePos.distanceTo(anklePos);
    const shinDrape = new THREE.Mesh(createFlaredTrouserGeometry(shinLen), robeMat);
    shinDrape.position.copy(kneePos);
    computeLimbBasis(kneePos, anklePos, new THREE.Vector3(0, 0, 1), shinDrape.quaternion);
    shinDrape.castShadow = true;
    hipGroup.add(shinDrape);

    const shoe = createCeremonialShoe(s, lacquerBlackMat, crimsonMat, goldMat);
    shoe.position.copy(anklePos);
    hipGroup.add(shoe);
  }

  // --- TORSO PIVOT (前仰后合 inertial lag) ---
  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, 0.05, 0);
  root.add(torsoPivot);

  // Draped Crimson Knee Apron (蔽膝) hanging down from waist over saddle front
  const apronPivot = new THREE.Group();
  apronPivot.position.set(0, 0.05, 0.125);
  torsoPivot.add(apronPivot);
  const apronGeo = new THREE.BoxGeometry(0.18, 0.34, 0.018);
  apronGeo.translate(0, -0.17, 0);
  const apronMesh = new THREE.Mesh(apronGeo, crimsonMat);
  apronMesh.castShadow = true;
  apronPivot.add(apronMesh);

  // Sculpted Imperial Torso Robe
  const torsoMesh = new THREE.Mesh(createLoftedTorsoGeometry(), robeMat);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  torsoPivot.add(torsoMesh);

  // Cross-Collar Right-Wrapping Lapels (交领右衽) + Crisp White Inner Collar (中单)
  const collarGroup = new THREE.Group();
  collarGroup.position.set(0, 0.44, 0.02);
  torsoPivot.add(collarGroup);

  const leftLapelCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.085, 0.05, -0.025),
    new THREE.Vector3(-0.072, -0.02, 0.078),
    new THREE.Vector3(0.055, -0.16, 0.118),
  ]);
  const rightLapelCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.085, 0.05, -0.025),
    new THREE.Vector3(0.072, -0.02, 0.078),
    new THREE.Vector3(-0.025, -0.11, 0.116),
  ]);
  for (const lc of [leftLapelCurve, rightLapelCurve]) {
    const lapel = new THREE.Mesh(new THREE.TubeGeometry(lc, 16, 0.022, 8, false), crimsonMat);
    lapel.scale.set(1.0, 1.0, 0.52);
    lapel.castShadow = true;
    collarGroup.add(lapel);
  }
  const innerCollar = new THREE.Mesh(
    new THREE.TorusGeometry(0.068, 0.011, 8, 20, Math.PI * 1.45),
    new THREE.MeshStandardMaterial({ color: 0xece6d8, roughness: 0.72 })
  );
  innerCollar.rotation.set(Math.PI * 0.48, 0, Math.PI * 0.78);
  innerCollar.position.set(0, 0.015, 0.005);
  collarGroup.add(innerCollar);

  // Ceremonial Shoulder Mantle (披肩/云肩)
  const mantleGeo = new THREE.CylinderGeometry(0.11, 0.235, 0.095, 28, 1, true);
  const mantle = new THREE.Mesh(mantleGeo, crimsonMat);
  mantle.scale.set(1.06, 1, 0.78);
  mantle.position.set(0, 0.425, 0.0);
  mantle.castShadow = true;
  torsoPivot.add(mantle);

  // Gold-mounted Imperial Jade Plaque Belt (玉革带)
  const beltGroup = new THREE.Group();
  beltGroup.position.set(0, 0.095, 0.0);
  torsoPivot.add(beltGroup);

  const beltBand = new THREE.Mesh(
    new THREE.CylinderGeometry(0.175, 0.178, 0.048, 32),
    crimsonMat
  );
  beltBand.scale.set(1.02, 1, 0.78);
  beltGroup.add(beltBand);

  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.056, 0.022), goldMat);
  buckle.position.set(0, 0, 0.138);
  beltGroup.add(buckle);

  for (let p = 0; p < 8; p++) {
    const a = ((p + 0.5) / 8) * Math.PI * 2;
    if (Math.abs(Math.sin(a)) < 0.25 && Math.cos(a) > 0) continue; // skip buckle front
    const plaque = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.034, 0.012), jadeMat);
    plaque.position.set(Math.sin(a) * 0.178, 0, Math.cos(a) * 0.14);
    plaque.rotation.y = a;
    beltGroup.add(plaque);
  }

  // Swinging Multi-Strand Imperial Jade Pendant (玉组佩)
  const pendantPivot = new THREE.Group();
  pendantPivot.position.set(-0.085, 0.078, 0.135);
  torsoPivot.add(pendantPivot);
  const hengBar = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.018, 0.009), emeraldJadeMat);
  hengBar.position.set(0, -0.02, 0);
  pendantPivot.add(hengBar);
  const biRing = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.0065, 10, 22), jadeMat);
  biRing.position.set(0, -0.068, 0);
  pendantPivot.add(biRing);
  const huangArc = new THREE.Mesh(
    new THREE.TorusGeometry(0.028, 0.006, 8, 18, Math.PI * 0.9),
    emeraldJadeMat
  );
  huangArc.rotation.z = Math.PI * 1.05;
  huangArc.position.set(0, -0.115, 0);
  pendantPivot.add(huangArc);
  const pendantTassel = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.068, 10), crimsonMat);
  pendantTassel.position.set(0, -0.17, 0);
  pendantPivot.add(pendantTassel);

  // Lacquered Qin Jade-Fitted Bronze Sword (玉具太阿剑) swept cleanly backward along left hip (+X)
  const swordMount = new THREE.Group();
  swordMount.position.set(0.20, 0.085, -0.02);
  swordMount.rotation.set(0.55, -0.14, -0.20);
  swordMount.add(createQinJadeSword(lacquerBlackMat, goldMat, jadeMat, crimsonMat));
  torsoPivot.add(swordMount);

  // --- NECK & SCULPTED HEAD + CROWN ---
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.608, 0.018);
  headPivot.scale.setScalar(1.06);
  torsoPivot.add(headPivot);

  const headGeo = createSculptedHeadGeometry();
  const headMesh = new THREE.Mesh(headGeo, skinMat);
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  headPivot.add(headMesh);

  // Sculpted Hair Cranium Cap, Nape & Temples/Sideburns (鬓角)
  const scalpCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.095, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairMat
  );
  scalpCap.scale.set(0.98, 0.98, 1.14);
  scalpCap.position.set(0, 0.040, -0.010);
  scalpCap.rotation.x = -0.10;
  headPivot.add(scalpCap);

  const napeHair = new THREE.Mesh(new THREE.CylinderGeometry(0.074, 0.062, 0.11, 20), hairMat);
  napeHair.position.set(0, -0.032, -0.040);
  napeHair.rotation.x = 0.12;
  headPivot.add(napeHair);

  for (const s of [-1, 1]) {
    const sideburn = new THREE.Mesh(new THREE.CapsuleGeometry(0.010, 0.055, 4, 8), hairMat);
    sideburn.position.set(s * 0.076, 0.014, -0.002);
    sideburn.rotation.y = s * 0.12;
    headPivot.add(sideburn);
  }

  // Organic Ears tucked seamlessly into head sides
  for (const s of [-1, 1] as const) {
    const ear = new THREE.Mesh(createOrganicEarGeometry(s), skinMat);
    ear.position.set(s * 0.081, 0.005, -0.012);
    ear.rotation.y = s * -0.22;
    ear.castShadow = true;
    headPivot.add(ear);
  }

  // Glossy Eyeballs + Crystal-Clear Corneas + Blinking Upper Eyelids inside recessed orbits
  const eyeMat = new THREE.MeshStandardMaterial({
    map: textures.iris,
    roughness: 0.14,
    metalness: 0.02,
    emissive: 0x161210,
    emissiveIntensity: 0.14,
  });
  const corneaMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.05,
    roughness: 0.02,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    reflectivity: 1.0,
    depthWrite: false,
  });

  const eyelids: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const eyeGroup = new THREE.Group();
    eyeGroup.position.set(s * 0.0315, 0.011, 0.079);
    eyeGroup.rotation.y = -s * 0.04;

    const eyeball = new THREE.Mesh(new THREE.SphereGeometry(0.0138, 22, 18), eyeMat);
    eyeball.rotation.y = -Math.PI * 0.5; // iris faces +Z
    eyeGroup.add(eyeball);

    const cornea = new THREE.Mesh(new THREE.SphereGeometry(0.0141, 20, 16), corneaMat);
    eyeGroup.add(cornea);

    // Subtle dark upper lash-line contour hugging upper iris rim
    const lashRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.0137, 0.0012, 6, 16, Math.PI * 0.78),
      hairMat
    );
    lashRim.rotation.z = Math.PI * 0.11;
    lashRim.position.set(0, 0.0038, 0.0072);
    eyeGroup.add(lashRim);

    // Animated upper eyelid shell: +0.06 rests cleanly above pupil, +0.88 closes downward cleanly
    const lidGeo = new THREE.SphereGeometry(0.0145, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.36);
    const lid = new THREE.Mesh(lidGeo, skinMat);
    lid.rotation.x = 0.06;
    eyeGroup.add(lid);
    eyelids.push(lid);

    headPivot.add(eyeGroup);
  }

  // Stern Sword-Eyebrows (剑眉) & Delicate Tapered Multi-Layer Mustache / Beard Wisps
  const browCurves: Array<{ pts: THREE.Vector3[]; rStart: number; rEnd: number; segs: number }> = [];
  for (const s of [-1, 1]) {
    for (let k = 0; k < 14; k++) {
      const f = k / 13;
      const x0 = s * (0.014 + f * 0.030);
      const y0 = 0.028 + f * 0.0082 - Math.abs(f - 0.5) * 0.0018;
      const z0 = 0.085 - f * 0.016;
      browCurves.push({
        pts: [
          new THREE.Vector3(x0, y0, z0),
          new THREE.Vector3(x0 + s * 0.008, y0 + 0.0024, z0 - 0.004),
          new THREE.Vector3(x0 + s * 0.016, y0 + 0.0028, z0 - 0.011),
        ],
        rStart: 0.0016,
        rEnd: 0.0004,
        segs: 6,
      });
    }
  }
  const browMesh = new THREE.Mesh(createStrandsGeometry(browCurves), hairMat);
  headPivot.add(browMesh);

  // Delicate multi-layer Qin Imperial Mustache wisps hugging upper lip smoothly
  const mustacheCurves: Array<{ pts: THREE.Vector3[]; rStart: number; rEnd: number; segs: number }> = [];
  for (const s of [-1, 1]) {
    for (let k = 0; k < 26; k++) {
      const f = k / 25;
      const layer = (k % 3) - 1;
      const sx = s * (0.004 + f * 0.025);
      const sy = -0.032 - f * 0.004 + layer * 0.0016;
      const sz = 0.089 - f * 0.012 + layer * 0.001;
      mustacheCurves.push({
        pts: [
          new THREE.Vector3(sx, sy, sz),
          new THREE.Vector3(sx + s * 0.018, sy - 0.006, sz - 0.004),
          new THREE.Vector3(sx + s * 0.036, sy - 0.018, sz - 0.014),
          new THREE.Vector3(sx + s * 0.048, sy - 0.036 + f * 0.006, sz - 0.024),
        ],
        rStart: 0.0014,
        rEnd: 0.0003,
        segs: 10,
      });
    }
  }
  const mustacheMesh = new THREE.Mesh(createStrandsGeometry(mustacheCurves), hairMat);
  mustacheMesh.castShadow = true;
  headPivot.add(mustacheMesh);

  // Dignified Fine Tapered Chin Beard Wisps with secondary spring lag
  const beardPivot = new THREE.Group();
  beardPivot.position.set(0, -0.068, 0.074);
  headPivot.add(beardPivot);

  const beardCurves: Array<{ pts: THREE.Vector3[]; rStart: number; rEnd: number; segs: number }> = [];
  for (let k = 0; k < 44; k++) {
    const f = k / 43 - 0.5;
    const layer = (k % 3) - 1;
    const x0 = f * 0.044;
    const z0 = (1 - Math.abs(f) * 1.4) * 0.010 + layer * 0.0025;
    const len = 0.132 + (1 - Math.abs(f) * 1.8) * 0.048 + layer * 0.012;
    beardCurves.push({
      pts: [
        new THREE.Vector3(x0, 0.006, z0),
        new THREE.Vector3(x0 * 0.88, -len * 0.36, z0 + 0.010),
        new THREE.Vector3(x0 * 0.66, -len * 0.72, z0 + 0.014),
        new THREE.Vector3(x0 * 0.35 + layer * 0.004, -len, z0 + 0.008),
      ],
      rStart: 0.0016,
      rEnd: 0.0003,
      segs: 12,
    });
  }
  const beardMesh = new THREE.Mesh(createStrandsGeometry(beardCurves), hairMat);
  beardMesh.castShadow = true;
  beardPivot.add(beardMesh);

  // 十二旒平天冕冠 (12-Tassel Imperial Mianguan Crown with subtle Celadon-Jade 充耳)
  const { crownGroup, updateTassels } = createMianguanCrown(
    textures,
    goldMat,
    celadonJadeMat,
    crimsonMat,
    lacquerBlackMat
  );
  headPivot.add(crownGroup);

  // --- ARMS + BROAD HANGING IMPERIAL WIDE SLEEVES (广袖) + 2-BONE IK HANDS ---
  const UPPER_ARM_LEN = 0.285;
  const LOWER_ARM_LEN = 0.275;

  interface ArmNodes {
    side: 1 | -1;
    shoulderAnchor: THREE.Object3D;
    upperArmGroup: THREE.Group;
    forearmGroup: THREE.Group;
    sleeveBellPivot: THREE.Group;
    handGroup: THREE.Group;
  }

  const wideSleeveGeo = createWideSleeveDrapeGeometry();
  const arms: ArmNodes[] = [];
  for (const side of [1, -1] as const) {
    const shoulderAnchor = new THREE.Object3D();
    shoulderAnchor.position.set(side * 0.205, 0.435, 0.01);
    torsoPivot.add(shoulderAnchor);

    const upperArmGroup = new THREE.Group();
    torsoPivot.add(upperArmGroup);

    // Draped upper arm robe cloth
    const upperArmMesh = new THREE.Mesh(
      createFlaredTrouserGeometry(UPPER_ARM_LEN),
      robeMat
    );
    upperArmMesh.scale.set(0.95, 1.0, 1.08);
    upperArmMesh.castShadow = true;
    upperArmGroup.add(upperArmMesh);

    const forearmGroup = new THREE.Group();
    torsoPivot.add(forearmGroup);

    // Slender embroidered inner wrist sleeve (小袖) emerging toward handlebar grip
    const forearmMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.052, 0.036, LOWER_ARM_LEN, 18),
      crimsonMat
    );
    forearmMesh.geometry.translate(0, -LOWER_ARM_LEN * 0.5, 0);
    forearmMesh.castShadow = true;
    forearmGroup.add(forearmMesh);

    const wristCuff = new THREE.Mesh(new THREE.TorusGeometry(0.038, 0.008, 8, 18), goldMat);
    wristCuff.rotation.x = Math.PI * 0.5;
    wristCuff.position.y = -LOWER_ARM_LEN + 0.015;
    forearmGroup.add(wristCuff);

    // Broad billowing Wide Imperial Sleeve (广袖) draped gracefully under elbow/forearm
    const sleeveBellPivot = new THREE.Group();
    sleeveBellPivot.position.set(0, -LOWER_ARM_LEN * 0.36, 0);
    forearmGroup.add(sleeveBellPivot);

    const sleeveBell = new THREE.Mesh(wideSleeveGeo, robeMat);
    sleeveBell.castShadow = true;
    sleeveBellPivot.add(sleeveBell);

    const bellHemBand = new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.012, 8, 22), crimsonMat);
    bellHemBand.rotation.x = Math.PI * 0.5;
    bellHemBand.scale.set(0.68, 1.32, 1.0);
    bellHemBand.position.set(0, -0.285, 0);
    sleeveBellPivot.add(bellHemBand);

    // Wrist cuff & sculpted 5-fingered hand
    const handGroup = createSculptedHand(side, skinMat, jadeMat);
    torsoPivot.add(handGroup);

    arms.push({
      side,
      shoulderAnchor,
      upperArmGroup,
      forearmGroup,
      sleeveBellPivot,
      handGroup,
    });
  }

  // --- SECONDARY MOTION SPRINGS ---
  const torsoPitchSpring = new DampedSpring(0, 0);
  const torsoRollSpring = new DampedSpring(0, 0);
  const headPitchSpring = new DampedSpring(0, 0);
  const beardPitchSpring = new DampedSpring(0, 0);
  const pendantRollSpring = new DampedSpring(0, 0);
  const tasselBank = new TasselPendulumBank(12);

  // Reusable scratch math objects
  const _shoulderW = new THREE.Vector3();
  const _poleW = new THREE.Vector3();
  const _torsoQuatW = new THREE.Quaternion();
  const _torsoEulerW = new THREE.Euler(0, 0, 0, 'XYZ');
  const _invTorsoMat = new THREE.Matrix4();
  const _shoulderL = new THREE.Vector3();
  const _elbowL = new THREE.Vector3();
  const _wristL = new THREE.Vector3();
  const _hintL = new THREE.Vector3();
  const _hbAxisL = new THREE.Vector3();
  const _handBasis = new THREE.Matrix4();
  const _handX = new THREE.Vector3();
  const _handY = new THREE.Vector3();
  const _handZ = new THREE.Vector3();

  let blinkTimer = 1.4;

  const update = (
    dt: number,
    time: number,
    rideKin: RideKinematics,
    leftGripWorld: THREE.Vector3,
    rightGripWorld: THREE.Vector3,
    handlebarAxisWorld: THREE.Vector3
  ) => {
    // 1. Inertial torso lag ("前仰后合"):
    // When ride pitches rapidly forward (+pitchAcc) or slams into forward tilt,
    // Emperor leans slightly forward/back with spring momentum and counterbalance.
    const targetTorsoPitch =
      rideKin.pitch * 0.42 - rideKin.pitchAcc * 0.048 + 0.035; // slight natural forward lean toward bars
    const torsoPitch = torsoPitchSpring.step(targetTorsoPitch, dt, 44, 6.4);
    const targetTorsoRoll = -rideKin.roll * 0.55;
    const torsoRoll = torsoRollSpring.step(targetTorsoRoll, dt, 38, 6.2);

    torsoPivot.rotation.set(
      Math.max(-0.32, Math.min(0.32, torsoPitch)),
      0,
      Math.max(-0.22, Math.min(0.22, torsoRoll))
    );

    // Subtle royal head counterbalance + stern gaze stabilization
    const targetHeadPitch = -torsoPitch * 0.25 - rideKin.pitchAcc * 0.018;
    const headPitch = headPitchSpring.step(targetHeadPitch, dt, 62, 8.2);
    headPivot.rotation.set(
      Math.max(-0.24, Math.min(0.24, headPitch)),
      Math.sin(time * 0.45) * 0.035,
      -torsoRoll * 0.35
    );

    // Beard & Apron & Pendant secondary sway
    const beardPitch = beardPitchSpring.step(-rideKin.pitch * 0.35 - torsoPitch * 0.5, dt, 42, 5.2);
    beardPivot.rotation.x = Math.max(-0.2, Math.min(0.35, beardPitch));

    const pendantSwing = pendantRollSpring.step(-rideKin.roll * 1.4 + Math.sin(time * 1.9) * 0.04, dt, 28, 3.8);
    pendantPivot.rotation.set(Math.max(-0.15, torsoPitch * 0.5), 0, pendantSwing);
    apronPivot.rotation.x = -0.34 + torsoPitch * 0.3;

    // 2. Natural Eyelid Blinking
    blinkTimer -= dt;
    if (blinkTimer <= 0) {
      blinkTimer = 3.2 + ((Math.sin(time * 13.7) * 0.5 + 0.5) * 2.6);
    }
    const blinkProgress = blinkTimer < 0.16 ? Math.sin((blinkTimer / 0.16) * Math.PI) : 0;
    const lidAngle = 0.06 + blinkProgress * 0.82;
    for (const lid of eyelids) {
      lid.rotation.x = lidAngle;
    }

    // 3. Crown 24-Tassel Pendulum Bank driven by world head pitch/roll + linear accel
    torsoPivot.updateWorldMatrix(true, true);
    headPivot.getWorldQuaternion(_torsoQuatW);
    _torsoEulerW.setFromQuaternion(_torsoQuatW, 'XYZ');
    tasselBank.step(
      dt,
      time,
      _torsoEulerW.x,
      rideKin.pitchAcc * 0.75,
      _torsoEulerW.z,
      0,
      rideKin.pitchAcc * 0.45
    );
    updateTassels(tasselBank);

    // 4. Analytical 2-Bone Arm IK locking Emperor's hands cleanly to handlebar world grips
    torsoPivot.getWorldQuaternion(_torsoQuatW);
    _invTorsoMat.copy(torsoPivot.matrixWorld).invert();

    // Transform handlebar lateral axis into torsoPivot local space once
    _hbAxisL.copy(handlebarAxisWorld).transformDirection(_invTorsoMat).normalize();

    for (const arm of arms) {
      const targetWorld = arm.side === 1 ? leftGripWorld : rightGripWorld;
      arm.shoulderAnchor.getWorldPosition(_shoulderW);

      // Elbow pole hint flares outward, downward, and slightly back
      _poleW.set(arm.side * 0.48, -0.34, -0.82).applyQuaternion(_torsoQuatW);

      const ik = solveTwoBoneIK(_shoulderW, targetWorld, UPPER_ARM_LEN, LOWER_ARM_LEN, _poleW);

      _shoulderL.copy(_shoulderW).applyMatrix4(_invTorsoMat);
      _elbowL.copy(ik.elbow).applyMatrix4(_invTorsoMat);
      _wristL.copy(ik.reachedTarget).applyMatrix4(_invTorsoMat);

      // Upper arm (-Y along shoulder -> elbow)
      arm.upperArmGroup.position.copy(_shoulderL);
      _hintL.set(0, 0, 1);
      computeLimbBasis(_shoulderL, _elbowL, _hintL, arm.upperArmGroup.quaternion);

      // Forearm (-Y along elbow -> wrist)
      arm.forearmGroup.position.copy(_elbowL);
      _hintL.set(arm.side * 0.2, 0.9, 0.3).normalize();
      computeLimbBasis(_elbowL, _wristL, _hintL, arm.forearmGroup.quaternion);

      // Wide sleeve hangs straight down under gravity regardless of forearm tilt
      arm.sleeveBellPivot.quaternion
        .copy(arm.forearmGroup.quaternion)
        .invert()
        .multiply(
          new THREE.Quaternion().setFromEuler(
            new THREE.Euler(-torsoPitch * 0.55 + Math.sin(time * 2.2) * 0.03, 0, -torsoRoll * 0.6)
          )
        );

      // Orient hand cleanly so palm/fingers wrap around the handlebar bar axis
      arm.handGroup.position.copy(_wristL);
      _handY.subVectors(_elbowL, _wristL).normalize(); // +Y points back up forearm
      _handX.copy(_hbAxisL).multiplyScalar(arm.side); // +X along handlebar
      _handZ.crossVectors(_handX, _handY).normalize(); // +Z fingers curl direction
      _handX.crossVectors(_handY, _handZ).normalize();
      _handBasis.makeBasis(_handX, _handY, _handZ);
      arm.handGroup.quaternion.setFromRotationMatrix(_handBasis);
    }
  };

  return { root, update };
}
