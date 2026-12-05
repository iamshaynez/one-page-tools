/**
 * 几何小工具 —— 放样与锥形管。
 *
 * 皇帝的躯干、衣袖、膝上的袍摆都是「沿一条脊线放样一串椭圆环」；
 * 胡须头发是「沿曲线扫出一根粗细渐变的管」。这两件工具撑起了
 * 全场景一半的有机形体，比拿圆柱糊积木要像话得多。
 */
import * as THREE from 'three';

/** 放样环：中心 + 两半轴 + 可选的褶皱调制 */
export interface LoftRing {
  center: THREE.Vector3;
  rx: number;
  rz: number;
  /** 褶皱幅度（乘性，0 为光板） */
  fold?: number;
  /** 褶皱频率（绕一圈的波数） */
  foldFreq?: number;
}

/**
 * 沿脊线放样：每环是一个椭圆，环平面垂直于脊线切向。
 * UV：u 绕一周，v 沿脊线 0→1 —— 衮服贴图就按这个约定画纹样带。
 */
export function loftAlong(rings: LoftRing[], radialSegments = 28): THREE.BufferGeometry {
  const n = rings.length;
  const seg = radialSegments;
  const positions = new Float32Array(n * (seg + 1) * 3);
  const uvs = new Float32Array(n * (seg + 1) * 2);
  const indices: number[] = [];

  const tangent = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const binormal = new THREE.Vector3();
  const ref = new THREE.Vector3();
  const v = new THREE.Vector3();

  for (let i = 0; i < n; i++) {
    const ring = rings[i];
    // 切向：中心差分
    const prev = rings[Math.max(i - 1, 0)].center;
    const next = rings[Math.min(i + 1, n - 1)].center;
    tangent.subVectors(next, prev);
    if (tangent.lengthSq() < 1e-12) tangent.set(0, 1, 0);
    tangent.normalize();
    ref.set(0, 0, 1);
    if (Math.abs(tangent.dot(ref)) > 0.9) ref.set(1, 0, 0);
    normal.crossVectors(ref, tangent).normalize();
    binormal.crossVectors(tangent, normal).normalize();

    const vv = i / (n - 1);
    for (let j = 0; j <= seg; j++) {
      const th = (j / seg) * Math.PI * 2;
      let rx = ring.rx, rz = ring.rz;
      if (ring.fold) {
        const k = 1 + ring.fold * Math.sin((ring.foldFreq ?? 6) * th + vv * 9.0);
        rx *= k; rz *= k;
      }
      v.copy(ring.center)
        .addScaledVector(normal, Math.cos(th) * rx)
        .addScaledVector(binormal, Math.sin(th) * rz);
      const idx = (i * (seg + 1) + j) * 3;
      positions[idx] = v.x; positions[idx + 1] = v.y; positions[idx + 2] = v.z;
      const ui = (i * (seg + 1) + j) * 2;
      uvs[ui] = j / seg; uvs[ui + 1] = vv;
    }
  }
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < seg; j++) {
      const a = i * (seg + 1) + j;
      const b = a + seg + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 锥形管：沿 CatmullRom 曲线扫掠，半径随 t 渐变。
 * 胡须、角、眉毛、摇弧导轨都是它扫出来的。
 */
export function taperedTube(
  points: THREE.Vector3[],
  radiusAt: (t: number) => number,
  tubularSegments = 20,
  radialSegments = 7,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.5);
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const positions = new Float32Array((tubularSegments + 1) * (radialSegments + 1) * 3);
  const uvs = new Float32Array((tubularSegments + 1) * (radialSegments + 1) * 2);
  const indices: number[] = [];
  const p = new THREE.Vector3();
  const v = new THREE.Vector3();

  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    curve.getPointAt(t, p);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    const r = Math.max(radiusAt(t), 0.0004);
    for (let j = 0; j <= radialSegments; j++) {
      const th = (j / radialSegments) * Math.PI * 2;
      v.copy(p)
        .addScaledVector(N, Math.cos(th) * r)
        .addScaledVector(B, Math.sin(th) * r);
      const idx = (i * (radialSegments + 1) + j) * 3;
      positions[idx] = v.x; positions[idx + 1] = v.y; positions[idx + 2] = v.z;
      const ui = (i * (radialSegments + 1) + j) * 2;
      uvs[ui] = j / radialSegments; uvs[ui + 1] = t;
    }
  }
  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * (radialSegments + 1) + j;
      const b = a + radialSegments + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** 确定性伪随机（与 kinematics 的 mulberry32 同族，这里只用于静态造型扰动） */
export function makeStaticRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}