/**
 * 一些只属于这一件展品的几何构造工具。
 * 目的不是抽象，而是把衣袖、羊角、冕板这类不规则形体从盒子里救出来。
 */

import * as THREE from 'three';

export interface LoftRing {
  y: number;
  radiusX: number;
  radiusZ: number;
  offsetX?: number;
  offsetZ?: number;
  twist?: number;
}

/** 椭圆截面放样：躯干、裙摆、灯柱与摇摇车底座都用它。 */
export function makeLoftGeometry(rings: readonly LoftRing[], radialSegments = 40, caps = true): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const ringCount = rings.length;
  const columns = radialSegments + 1;

  for (let ringIndex = 0; ringIndex < ringCount; ringIndex += 1) {
    const ring = rings[ringIndex];
    for (let segment = 0; segment <= radialSegments; segment += 1) {
      const angle = (segment / radialSegments) * Math.PI * 2 + (ring.twist ?? 0);
      const x = (ring.offsetX ?? 0) + Math.cos(angle) * ring.radiusX;
      const z = (ring.offsetZ ?? 0) + Math.sin(angle) * ring.radiusZ;
      positions.push(x, ring.y, z);
      uvs.push(segment / radialSegments, ringIndex / (ringCount - 1));
    }
  }

  for (let ringIndex = 0; ringIndex < ringCount - 1; ringIndex += 1) {
    for (let segment = 0; segment < radialSegments; segment += 1) {
      const a = ringIndex * columns + segment;
      const b = a + columns;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, b, d, b, c, d);
    }
  }

  if (caps) {
    const bottom = positions.length / 3;
    positions.push(rings[0].offsetX ?? 0, rings[0].y, rings[0].offsetZ ?? 0);
    uvs.push(0.5, 0);
    const top = positions.length / 3;
    positions.push(rings[ringCount - 1].offsetX ?? 0, rings[ringCount - 1].y, rings[ringCount - 1].offsetZ ?? 0);
    uvs.push(0.5, 1);
    for (let segment = 0; segment < radialSegments; segment += 1) {
      indices.push(bottom, segment + 1, segment);
      const topStart = (ringCount - 1) * columns;
      indices.push(top, topStart + segment, topStart + segment + 1);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * 半径沿曲线变化的管道，用在宽袖、羊角与冕冠垂绳。
 * 对两端保持开放，由材质双面和内衬遮住。
 */
export function makeTaperedTube(
  curve: THREE.Curve<THREE.Vector3>,
  radiusAt: (t: number) => number,
  tubularSegments = 40,
  radialSegments = 14,
  closed = false,
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(tubularSegments, closed);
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
    const n = frames.normals[i];
    const b = frames.binormals[i];
    for (let j = 0; j <= radialSegments; j += 1) {
      const angle = (j / radialSegments) * Math.PI * 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const offsetX = cos * n.x + sin * b.x;
      const offsetY = cos * n.y + sin * b.y;
      const offsetZ = cos * n.z + sin * b.z;
      positions.push(point.x + offsetX * radius, point.y + offsetY * radius, point.z + offsetZ * radius);
      normal.set(offsetX, offsetY, offsetZ).normalize();
      normals.push(normal.x, normal.y, normal.z);
      uvs.push(j / radialSegments, t);
    }
  }
  const columns = radialSegments + 1;
  for (let i = 0; i < tubularSegments; i += 1) {
    for (let j = 0; j < radialSegments; j += 1) {
      const a = i * columns + j;
      const b = a + columns;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, b, d, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

/** 把若干小几何合并成一个 draw call；失败时退回原数组第一个，避免整件展品崩掉。 */
export function mergeGeometryList(geometries: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (geometries.length === 0) return new THREE.BufferGeometry();
  const merged = new THREE.BufferGeometry();
  const attributeNames = new Set<string>();
  for (const geometry of geometries) {
    for (const name of Object.keys(geometry.attributes)) attributeNames.add(name);
  }
  const lists: Record<string, number[]> = {};
  for (const name of attributeNames) lists[name] = [];
  let indexOffset = 0;
  const indices: number[] = [];
  for (const geometry of geometries) {
    for (const name of attributeNames) {
      const attribute = geometry.getAttribute(name);
      if (!attribute) continue;
      const itemSize = attribute.itemSize;
      const array = attribute.array as ArrayLike<number>;
      for (let i = 0; i < array.length; i += 1) lists[name].push(array[i]);
    }
    if (geometry.index) {
      for (let i = 0; i < geometry.index.count; i += 1) indices.push(geometry.index.getX(i) + indexOffset);
      indexOffset += geometry.attributes.position.count;
    } else {
      const count = geometry.attributes.position?.count ?? 0;
      for (let i = 0; i < count; i += 1) indices.push(indexOffset + i);
      indexOffset += count;
    }
  }
  for (const [name, values] of Object.entries(lists)) {
    const original = geometries.find((geometry) => geometry.getAttribute(name))?.getAttribute(name);
    if (!original) continue;
    merged.setAttribute(name, new THREE.Float32BufferAttribute(values, original.itemSize));
  }
  merged.setIndex(indices);
  merged.computeVertexNormals();
  return merged;
}

/** 一根有粗细变化的卷角。 */
export function makeRidgedHorn(
  points: readonly THREE.Vector3[],
  baseRadius: number,
  segments = 56,
  radialSegments = 12,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([...points], false, 'centripetal');
  return makeTaperedTube(
    curve,
    (t) => {
      const taper = 1 - t * 0.82;
      const ridge = 1 + Math.sin(t * Math.PI * 14) * 0.11 * (1 - t * 0.5);
      return baseRadius * taper * ridge;
    },
    segments,
    radialSegments,
  );
}

/** 柔软布带：之后可以逐帧改写顶点做飘动。 */
export function makeRibbonGeometry(length: number, width: number, segments = 26): THREE.BufferGeometry {
  const positions = new Float32Array((segments + 1) * 2 * 3);
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segments; i += 1) {
    const t = i / segments;
    for (let side = 0; side < 2; side += 1) {
      const index = (i * 2 + side) * 3;
      positions[index] = (side - 0.5) * width;
      positions[index + 1] = -t * length;
      positions[index + 2] = 0;
      uvs.push(side, t);
    }
    if (i < segments) {
      const a = i * 2;
      const b = a + 2;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}