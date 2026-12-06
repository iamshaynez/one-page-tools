/**
 * 《始皇帝的摇摇车》MiniMax M4 版 — 程序化建模工具箱
 *
 * 全部几何都由代码生成：参数曲面（gridSurface）、放样管（loftPath）、
 * 车削、圆角盒、沿路径的带子，以及把它们合并 / 上色 / 摆放的小工具。
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface GridOptions {
  /** u 方向首尾相接（管状） */
  closedU?: boolean;
  /** 翻转法线与绕序 */
  flip?: boolean;
  /** 在 v=0 / v=1 端封口 */
  capStart?: boolean;
  capEnd?: boolean;
  uRepeat?: number;
  vRepeat?: number;
}

const _p = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _n = new THREE.Vector3();

/**
 * 参数曲面：fn(u, v, out) 写出曲面点，u∈[0,1]、v∈[0,1]。
 * 法线由中心差分求得（接缝处自动回绕，不会出现接缝线）。
 * 约定：u 逆时针绕 v 轴时，法线朝外。
 */
export function gridSurface(
  nu: number,
  nv: number,
  fn: (u: number, v: number, out: THREE.Vector3) => void,
  opt: GridOptions = {},
): THREE.BufferGeometry {
  const closedU = opt.closedU ?? true;
  const flip = opt.flip ?? false;
  const cols = nu + 1;
  const rows = nv + 1;
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const uRep = opt.uRepeat ?? 1;
  const vRep = opt.vRepeat ?? 1;

  for (let j = 0; j < rows; j++) {
    const v = j / nv;
    for (let i = 0; i < cols; i++) {
      const uu = closedU && i === nu ? 0 : i / nu;
      fn(uu, v, _p);
      pos.push(_p.x, _p.y, _p.z);
      uv.push((i / nu) * uRep, v * vRep);
    }
  }
  const read = (i: number, j: number, out: THREE.Vector3): void => {
    const k = (j * cols + i) * 3;
    out.set(pos[k], pos[k + 1], pos[k + 2]);
  };
  const degenerate: number[] = [];
  for (let j = 0; j < rows; j++) {
    const j0 = Math.max(j - 1, 0);
    const j1 = Math.min(j + 1, nv);
    for (let i = 0; i < cols; i++) {
      let i0 = i - 1;
      let i1 = i + 1;
      if (closedU) {
        if (i0 < 0) i0 = nu - 1;
        if (i1 > nu) i1 = 1;
      } else {
        i0 = Math.max(i0, 0);
        i1 = Math.min(i1, nu);
      }
      read(i1, j, _a);
      read(i0, j, _b);
      _a.sub(_b);
      read(i, j1, _n);
      read(i, j0, _b);
      _n.sub(_b);
      _a.cross(_n);
      const len = _a.length();
      if (len < 1e-10) degenerate.push(j * cols + i);
      else _a.multiplyScalar((flip ? -1 : 1) / len);
      nrm.push(_a.x, _a.y, _a.z);
    }
  }
  // 极点（环缩成一点）处没有切向：借用相邻一行的法线
  for (const k of degenerate) {
    const j = Math.floor(k / cols);
    const src = (j < nv / 2 ? Math.min(j + 1, nv) : Math.max(j - 1, 0)) * cols + (k % cols);
    const i = src * 3;
    const o = k * 3;
    let x = nrm[i];
    let y = nrm[i + 1];
    let z = nrm[i + 2];
    const l = Math.hypot(x, y, z);
    if (l < 1e-6) {
      // 整圈都缩在一点上：沿 v 方向取法线
      const j2 = j < nv / 2 ? Math.min(j + 2, nv) : Math.max(j - 2, 0);
      read(0, j2, _a);
      read(0, j, _b);
      _a.sub(_b).normalize();
      if (flip) _a.negate();
      x = _a.x;
      y = _a.y;
      z = _a.z;
    } else {
      x /= l;
      y /= l;
      z /= l;
    }
    nrm[o] = x;
    nrm[o + 1] = y;
    nrm[o + 2] = z;
  }

  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * cols + i;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      if (flip) idx.push(a, c, b, b, c, d);
      else idx.push(a, b, c, b, d, c);
    }
  }

  // 封口：复制一圈顶点，用平面法线；UV 取贴图上一小块平面投影
  // （整圈共用 v=0/1 会让 UV 三角形退化，采样掉到最小 mip，糊成整张贴图的平均色）
  const addCap = (j: number, end: boolean): void => {
    const base = pos.length / 3;
    read(0, j, _a);
    read(Math.floor(nu / 3), j, _b);
    read(Math.floor((2 * nu) / 3), j, _n);
    _b.sub(_a);
    _n.sub(_a);
    _b.cross(_n).normalize(); // 沿 +v 方向
    if (!end) _b.negate();
    if (flip) _b.negate();
    const useXZ = Math.abs(_b.y) >= Math.abs(_b.x) && Math.abs(_b.y) >= Math.abs(_b.z);
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let i = 0; i < nu; i++) {
      read(i, j, _p);
      cx += _p.x / nu;
      cy += _p.y / nu;
      cz += _p.z / nu;
    }
    let ext = 1e-6;
    for (let i = 0; i < nu; i++) {
      read(i, j, _p);
      ext = Math.max(ext, Math.hypot(_p.x - cx, (useXZ ? _p.z : _p.y) - (useXZ ? cz : cy)));
    }
    const uc = 0.5;
    const vc = end ? 0.9 : 0.1;
    const us = 0.12;
    for (let i = 0; i < cols; i++) {
      read(i, j, _p);
      pos.push(_p.x, _p.y, _p.z);
      nrm.push(_b.x, _b.y, _b.z);
      uv.push(uc + ((_p.x - cx) / ext) * us, vc + (((useXZ ? _p.z - cz : _p.y - cy) / ext)) * us);
    }
    const center = pos.length / 3;
    pos.push(cx, cy, cz);
    nrm.push(_b.x, _b.y, _b.z);
    uv.push(uc, vc);
    for (let i = 0; i < nu; i++) {
      const a = base + i;
      const b = base + i + 1;
      if (end !== flip) idx.push(center, a, b);
      else idx.push(center, b, a);
    }
  };
  if (closedU && opt.capStart) addCap(0, false);
  if (closedU && opt.capEnd) addCap(nv, true);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

// ---------------------------------------------------------------------------
// 放样管：沿一条中心线摆一串椭圆截面
// ---------------------------------------------------------------------------
export interface LoftRing {
  /** 截面中心 */
  c: THREE.Vector3;
  /** 沿 axisU / axisV 的半径 */
  rx: number;
  rz: number;
  /** 可选：这一圈的「正面」方向（缺省用全局 ref） */
  n?: THREE.Vector3;
}

export interface LoftOptions extends GridOptions {
  radial?: number;
  rings?: number;
  ref?: THREE.Vector3;
  /** 超椭圆指数：2 = 椭圆，越大越方 */
  sq?: number;
}

export interface Loft {
  geometry: THREE.BufferGeometry;
  at(u: number, v: number, out: THREE.Vector3): THREE.Vector3;
  normalAt(u: number, v: number, out: THREE.Vector3): THREE.Vector3;
}

/** 三次 Hermite 基函数 */
function hermite(p0: number, p1: number, m0: number, m1: number, f: number): number {
  const f2 = f * f;
  const f3 = f2 * f;
  return (2 * f3 - 3 * f2 + 1) * p0 + (f3 - 2 * f2 + f) * m0 + (-2 * f3 + 3 * f2) * p1 + (f3 - f2) * m1;
}

export function loftPath(rings: readonly LoftRing[], opt: LoftOptions = {}): Loft {
  const n = rings.length;
  const ref = (opt.ref ?? new THREE.Vector3(0, 0, 1)).clone().normalize();
  const sq = opt.sq ?? 2;
  const ex = 2 / sq;
  const radial = opt.radial ?? 40;
  const segs = opt.rings ?? Math.max(8, (n - 1) * 6);

  // 弦长参数化：环距忽宽忽窄时，均匀 Catmull-Rom 会冲出去一大截
  // （底座的前脸就曾经鼓出十厘米，把侧面的黄条贴到了正脸上）
  const ts: number[] = [0];
  for (let i = 1; i < n; i++) ts.push(ts[i - 1] + Math.max(rings[i].c.distanceTo(rings[i - 1].c), 1e-4));
  const tangent = (get: (r: LoftRing) => number, i: number): number => {
    const a = Math.max(i - 1, 0);
    const b = Math.min(i + 1, n - 1);
    return (get(rings[b]) - get(rings[a])) / Math.max(ts[b] - ts[a], 1e-6);
  };
  const seg = (v: number): [number, number, number] => {
    const t = Math.min(Math.max(v, 0), 1) * (n - 1);
    const i = Math.min(Math.floor(t), n - 2);
    return [i, t - i, ts[i + 1] - ts[i]];
  };
  const center = (v: number, out: THREE.Vector3): THREE.Vector3 => {
    const [i, f, h] = seg(v);
    const r0 = rings[i];
    const r1 = rings[i + 1];
    return out.set(
      hermite(r0.c.x, r1.c.x, tangent((r) => r.c.x, i) * h, tangent((r) => r.c.x, i + 1) * h, f),
      hermite(r0.c.y, r1.c.y, tangent((r) => r.c.y, i) * h, tangent((r) => r.c.y, i + 1) * h, f),
      hermite(r0.c.z, r1.c.z, tangent((r) => r.c.z, i) * h, tangent((r) => r.c.z, i + 1) * h, f),
    );
  };
  const radii = (v: number): [number, number] => {
    const [i, f, h] = seg(v);
    const r0 = rings[i];
    const r1 = rings[i + 1];
    return [
      Math.max(0, hermite(r0.rx, r1.rx, tangent((r) => r.rx, i) * h, tangent((r) => r.rx, i + 1) * h, f)),
      Math.max(0, hermite(r0.rz, r1.rz, tangent((r) => r.rz, i) * h, tangent((r) => r.rz, i + 1) * h, f)),
    ];
  };
  const T = new THREE.Vector3();
  const U = new THREE.Vector3();
  const V = new THREE.Vector3();
  const C = new THREE.Vector3();
  const frame = (v: number): void => {
    center(v, C);
    center(Math.min(v + 0.002, 1), _a);
    center(Math.max(v - 0.002, 0), _b);
    T.subVectors(_a, _b);
    if (T.lengthSq() < 1e-12) T.set(0, 1, 0);
    T.normalize();
    // 正面方向：优先用这一圈自带的 n，否则用全局 ref
    const t = Math.min(Math.max(v, 0), 1) * (n - 1);
    const i = Math.min(Math.floor(t), n - 2);
    const f = t - i;
    const n1 = rings[i].n;
    const n2 = rings[i + 1].n;
    if (n1 && n2) V.copy(n1).lerp(n2, f);
    else if (n1) V.copy(n1);
    else if (n2) V.copy(n2);
    else V.copy(ref);
    V.addScaledVector(T, -V.dot(T));
    if (V.lengthSq() < 1e-8) {
      V.set(0, 1, 0).addScaledVector(T, -T.y);
      if (V.lengthSq() < 1e-8) V.set(1, 0, 0).addScaledVector(T, -T.x);
    }
    V.normalize();
    U.crossVectors(T, V).normalize();
  };
  const at = (u: number, v: number, out: THREE.Vector3): THREE.Vector3 => {
    frame(v);
    const [rx, rz] = radii(v);
    const ang = (u - 0.5) * Math.PI * 2;
    const s = Math.sin(ang);
    const c = Math.cos(ang);
    const su = Math.sign(s) * Math.pow(Math.abs(s), ex);
    const cv = Math.sign(c) * Math.pow(Math.abs(c), ex);
    return out.copy(C).addScaledVector(U, rx * su).addScaledVector(V, rz * cv);
  };
  const normalAt = (u: number, v: number, out: THREE.Vector3): THREE.Vector3 => {
    const e = 0.004;
    at(Math.min(u + e, 1), v, _a);
    at(Math.max(u - e, 0), v, _b);
    _a.sub(_b);
    at(u, Math.min(v + e, 1), _n);
    at(u, Math.max(v - e, 0), _b);
    _n.sub(_b);
    out.crossVectors(_a, _n).normalize();
    if (opt.flip) out.negate();
    return out;
  };
  const geometry = gridSurface(radial, segs, at, opt);
  return { geometry, at, normalAt };
}

/** 竖直放样：环自下而上，cx / cz 为截面中心偏移 */
export interface YRing {
  y: number;
  rx: number;
  rz: number;
  cx?: number;
  cz?: number;
}
export function loftY(rings: readonly YRing[], opt: LoftOptions = {}): Loft {
  return loftPath(
    rings.map((r) => ({ c: new THREE.Vector3(r.cx ?? 0, r.y, r.cz ?? 0), rx: r.rx, rz: r.rz })),
    { ref: new THREE.Vector3(0, 0, 1), ...opt },
  );
}

/**
 * 贴在放样面上的带子（腰带、镶边、缝线）：沿 (u, v) 折线铺一条带子，
 * 截面是圆角矩形，略微浮出表面。
 */
export function ribbonOnLoft(
  loft: Loft,
  path: readonly (readonly [number, number])[],
  width: number,
  lift: number,
  thickness: number,
  opt: LoftOptions = {},
): THREE.BufferGeometry {
  const rings: LoftRing[] = [];
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (const [u, v] of path) {
    loft.at(u, v, p);
    loft.normalAt(u, v, n);
    rings.push({
      c: p.clone().addScaledVector(n, lift + thickness * 0.5),
      rx: width * 0.5,
      rz: thickness * 0.5,
      n: n.clone(),
    });
  }
  return loftPath(rings, { radial: 12, rings: Math.max(8, path.length * 3), sq: 5, ...opt }).geometry;
}

/**
 * 放样面上的一圈环带（腰箍、袖口、项圈）：v0..v1 之间浮起一圈。
 */
export function bandOnLoft(
  loft: Loft,
  v0: number,
  v1: number,
  lift: number,
  radial = 48,
  rings = 8,
): THREE.BufferGeometry {
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  return gridSurface(
    radial,
    rings,
    (u, v, out) => {
      const vv = v0 + (v1 - v0) * v;
      loft.at(u, vv, p);
      loft.normalAt(u, vv, n);
      // 两侧收边，中间鼓起来
      const edge = Math.sin(Math.PI * v);
      const l = lift * Math.pow(edge, 0.45);
      out.copy(p).addScaledVector(n, l);
    },
    { closedU: true },
  );
}

// ---------------------------------------------------------------------------
// 基础体
// ---------------------------------------------------------------------------
export function lathe(profile: readonly (readonly [number, number])[], seg = 48): THREE.BufferGeometry {
  return new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(Math.max(r, 1e-4), y)),
    seg,
  );
}

export function roundedBox(w: number, h: number, d: number, r: number, seg = 3): THREE.BufferGeometry {
  return new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2, h / 2, d / 2));
}

export function tubePath(
  points: readonly THREE.Vector3[],
  radius: number,
  radial = 10,
  seg?: number,
  closed = false,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => p.clone()), closed, 'catmullrom', 0.5);
  return new THREE.TubeGeometry(curve, seg ?? Math.max(8, points.length * 6), radius, radial, closed);
}

export function torus(R: number, r: number, radial = 10, tubular = 40, arc = Math.PI * 2): THREE.BufferGeometry {
  return new THREE.TorusGeometry(R, r, radial, tubular, arc);
}

export function sphere(r: number, w = 24, h = 16): THREE.BufferGeometry {
  return new THREE.SphereGeometry(r, w, h);
}

// ---------------------------------------------------------------------------
// 变换 / 上色 / 合并
// ---------------------------------------------------------------------------
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _t = new THREE.Vector3();

/** 就地变换几何体并返回它 */
export function place(
  geo: THREE.BufferGeometry,
  x = 0, y = 0, z = 0,
  rx = 0, ry = 0, rz = 0,
  sx = 1, sy = sx, sz = sx,
): THREE.BufferGeometry {
  _e.set(rx, ry, rz, 'XYZ');
  _q.setFromEuler(_e);
  _m.compose(_t.set(x, y, z), _q, _s.set(sx, sy, sz));
  geo.applyMatrix4(_m);
  return geo;
}

const _c = new THREE.Color();

/** 给几何体整体刷一个顶点色（合并后用同一材质、靠顶点色区分） */
export function paint(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation): THREE.BufferGeometry {
  _c.set(color);
  const n = geo.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = _c.r;
    arr[i * 3 + 1] = _c.g;
    arr[i * 3 + 2] = _c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

/** 合并一组几何体（统一成非索引、补齐 uv / normal / color） */
export function merge(geos: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  const anyColor = geos.some((g) => g.getAttribute('color'));
  const list = geos.map((g) => {
    const out = g.index ? g.toNonIndexed() : g;
    if (!out.getAttribute('normal')) out.computeVertexNormals();
    if (!out.getAttribute('uv')) {
      out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(out.getAttribute('position').count * 2), 2));
    }
    if (anyColor && !out.getAttribute('color')) paint(out, '#ffffff');
    // 丢掉多余属性，免得合并失败
    for (const name of Object.keys(out.attributes)) {
      if (!['position', 'normal', 'uv', 'color'].includes(name)) out.deleteAttribute(name);
    }
    return out;
  });
  const merged = mergeGeometries(list, false);
  if (!merged) throw new Error('merge failed');
  for (const g of list) g.dispose();
  return merged;
}

/** 生成实例矩阵：位置 / 欧拉角 / 缩放 */
export function mat4(
  x = 0, y = 0, z = 0,
  rx = 0, ry = 0, rz = 0,
  sx = 1, sy = sx, sz = sx,
): THREE.Matrix4 {
  _e.set(rx, ry, rz, 'XYZ');
  _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(_t.set(x, y, z), _q, _s.set(sx, sy, sz));
}

/** 一组实例 */
export function instanced(
  geo: THREE.BufferGeometry,
  material: THREE.Material,
  mats: readonly THREE.Matrix4[],
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, material, mats.length);
  for (let i = 0; i < mats.length; i++) mesh.setMatrixAt(i, mats[i]);
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}
