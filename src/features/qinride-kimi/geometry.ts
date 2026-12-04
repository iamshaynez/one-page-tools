import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export type Rng = () => number;

/** Deterministic, local-only detail generation. */
export function randomSource(seed = 0x51a3c9): Rng {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let n = state;
    n = Math.imul(n ^ (n >>> 15), n | 1);
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

export function canvasTexture(
  size: number,
  painter: (ctx: CanvasRenderingContext2D, size: number) => void,
  srgb = true,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建程序纹理画布');
  painter(ctx, size);
  const texture = new THREE.CanvasTexture(canvas);
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

export function roundedBox(
  width: number,
  height: number,
  depth: number,
  radius = 0.04,
  segments = 3,
): RoundedBoxGeometry {
  return new RoundedBoxGeometry(width, height, depth, segments, Math.min(radius, width / 2, height / 2, depth / 2));
}

export function mesh(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  position?: [number, number, number],
): THREE.Mesh {
  const result = new THREE.Mesh(geometry, material);
  if (position) result.position.set(...position);
  result.castShadow = true;
  result.receiveShadow = true;
  return result;
}

export function tube(
  points: THREE.Vector3[] | THREE.Curve<THREE.Vector3>,
  radius: number,
  material: THREE.Material,
  segments = 48,
  radialSegments = 10,
): THREE.Mesh {
  const curve = Array.isArray(points) ? new THREE.CatmullRomCurve3(points) : points;
  return mesh(new THREE.TubeGeometry(curve, segments, radius, radialSegments, false), material);
}

export function lathe(profile: Array<[number, number]>, material: THREE.Material, segments = 64): THREE.Mesh {
  return mesh(
    new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), segments),
    material,
  );
}

/**
 * A closed, smoothly shaded elliptical loft. Unlike a pile of primitives, the
 * silhouette and the folds are continuous from section to section.
 */
export function loftGeometry(
  sections: Array<{
    y: number;
    x?: number;
    z?: number;
    rx: number;
    rz: number;
    fold?: number;
    phase?: number;
  }>,
  radialSegments = 64,
  subdivisions = 5,
): THREE.BufferGeometry {
  const sampled: typeof sections = [];
  for (let s = 0; s < sections.length - 1; s += 1) {
    const a = sections[s];
    const b = sections[s + 1];
    for (let j = 0; j < subdivisions; j += 1) {
      const t = j / subdivisions;
      const ease = t * t * (3 - 2 * t);
      sampled.push({
        y: THREE.MathUtils.lerp(a.y, b.y, t),
        x: THREE.MathUtils.lerp(a.x ?? 0, b.x ?? 0, ease),
        z: THREE.MathUtils.lerp(a.z ?? 0, b.z ?? 0, ease),
        rx: THREE.MathUtils.lerp(a.rx, b.rx, ease),
        rz: THREE.MathUtils.lerp(a.rz, b.rz, ease),
        fold: THREE.MathUtils.lerp(a.fold ?? 0, b.fold ?? 0, t),
        phase: THREE.MathUtils.lerp(a.phase ?? 0, b.phase ?? 0, t),
      });
    }
  }
  sampled.push(sections[sections.length - 1]);

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const rows = sampled.length;
  for (let j = 0; j < rows; j += 1) {
    const section = sampled[j];
    for (let i = 0; i <= radialSegments; i += 1) {
      const u = i / radialSegments;
      const angle = u * Math.PI * 2;
      const fold = 1 + (section.fold ?? 0) * (
        Math.sin(angle * 12 + (section.phase ?? 0)) * 0.62
        + Math.sin(angle * 19 - (section.phase ?? 0) * 1.7) * 0.25
        + Math.sin(angle * 7 + j * 0.08) * 0.13
      );
      positions.push(
        (section.x ?? 0) + Math.cos(angle) * section.rx * fold,
        section.y,
        (section.z ?? 0) + Math.sin(angle) * section.rz * fold,
      );
      uvs.push(u, j / (rows - 1));
    }
  }
  for (let j = 0; j < rows - 1; j += 1) {
    for (let i = 0; i < radialSegments; i += 1) {
      const a = j * (radialSegments + 1) + i;
      const b = a + radialSegments + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const bottomCenter = positions.length / 3;
  positions.push(sections[0].x ?? 0, sections[0].y, sections[0].z ?? 0);
  uvs.push(0.5, 0.5);
  const top = sections[sections.length - 1];
  const topCenter = positions.length / 3;
  positions.push(top.x ?? 0, top.y, top.z ?? 0);
  uvs.push(0.5, 0.5);
  for (let i = 0; i < radialSegments; i += 1) {
    indices.push(bottomCenter, i + 1, i);
    const a = (rows - 1) * (radialSegments + 1) + i;
    indices.push(topCenter, a, a + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** A smoothly varying swept form for sleeves, horns and curved woodwork. */
export function taperedTubeGeometry(
  curve: THREE.Curve<THREE.Vector3>,
  radiusAt: (t: number) => number,
  tubularSegments = 48,
  radialSegments = 16,
  oval = 1,
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const point = new THREE.Vector3();
  const normal = new THREE.Vector3();
  for (let i = 0; i <= tubularSegments; i += 1) {
    const t = i / tubularSegments;
    curve.getPointAt(t, point);
    const radius = radiusAt(t);
    for (let j = 0; j <= radialSegments; j += 1) {
      const v = (j / radialSegments) * Math.PI * 2;
      normal.copy(frames.normals[i]).multiplyScalar(Math.cos(v));
      normal.addScaledVector(frames.binormals[i], Math.sin(v) * oval).normalize();
      positions.push(
        point.x + radius * normal.x,
        point.y + radius * normal.y,
        point.z + radius * normal.z,
      );
      normals.push(normal.x, normal.y, normal.z);
      uvs.push(t, j / radialSegments);
    }
  }
  for (let i = 0; i < tubularSegments; i += 1) {
    for (let j = 0; j < radialSegments; j += 1) {
      const a = i * (radialSegments + 1) + j;
      const b = a + radialSegments + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function radialShadowTexture(): THREE.CanvasTexture {
  return canvasTexture(256, (ctx, size) => {
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, 'rgba(0,0,0,.82)');
    gradient.addColorStop(0.34, 'rgba(0,0,0,.52)');
    gradient.addColorStop(0.72, 'rgba(0,0,0,.16)');
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
  }, false);
}

export function contactShadow(width: number, depth: number, opacity = 0.55): THREE.Mesh {
  const material = new THREE.MeshBasicMaterial({
    map: radialShadowTexture(),
    transparent: true,
    opacity,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), material);
  plane.rotation.x = -Math.PI / 2;
  plane.renderOrder = 1;
  return plane;
}

export function smoothstep(a: number, b: number, value: number): number {
  const x = THREE.MathUtils.clamp((value - a) / (b - a), 0, 1);
  return x * x * (3 - 2 * x);
}

export class SpringValue {
  value: number;
  velocity = 0;
  constructor(initial = 0, private stiffness = 28, private damping = 8) {
    this.value = initial;
  }
  step(target: number, dt: number): number {
    const h = Math.min(dt, 1 / 30);
    this.velocity += ((target - this.value) * this.stiffness - this.velocity * this.damping) * h;
    this.value += this.velocity * h;
    return this.value;
  }
}
