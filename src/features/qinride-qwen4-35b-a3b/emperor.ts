/**
 * 秦始皇 —— 这位座上的主角不允许有一张几何化的脸。
 *
 * 头颅是一颗 144×108 的高分辨率球，先做整体颅骨塑形（收窄两侧、
 * 收下颌、枕骨微凸），再用几十枚各向异性高斯「sculpt 原语」沿法向
 * 位移：眉骨、眼窝、鼻梁与鼻头、唇形、颧骨、下颌角、法令纹、额纹、
 * 老年性凹陷……每一枚都带一点确定性的不对称，人才不是印出来的。
 * 皮肤的颜色、毛孔、老年斑交给程序化贴图；胡须头发是独立的锥形管。
 *
 * 冕冠十二旒是真在甩的：每串一个阻尼单摆，被摇动的角加速度驱动；
 * 玉组佩、胡须、衣袖、躯干各挂着欠阻尼弹簧，于是皇帝永远比摇摇车
 * 慢半拍 —— 前仰后合里的「后合」，就是这半拍。
 */
import * as THREE from 'three';
import type { RockSample } from './kinematics';
import { Spring, Pendulum } from './kinematics';
import { makeStaticRng } from './geom';
import { makeSkinTextures, makeEyeTexture, makeRobeTexture, makeLiningTexture } from './textures';
import { loftAlong, taperedTube, type LoftRing } from './geom';
import { RIDE_LAYOUT } from './ride';

const HEAD_R = 0.105;

/** 一枚 sculpt 原语：中心方向、各向异性 sigma、振幅（米） */
interface SculptOp {
  c: [number, number, number];
  s: [number, number, number];
  a: number;
}

/** 全脸 sculpt 清单。方向按单位球约定：+z 脸前方，+y 头顶 */
function buildSculptOps(): SculptOp[] {
  const ops: SculptOp[] = [];
  const push = (c: [number, number, number], s: [number, number, number], a: number) => ops.push({ c, s, a });

  // —— 眉弓与额 ——
  push([0.30, 0.26, 0.92], [0.30, 0.12, 0.26], 0.0045);
  push([-0.30, 0.26, 0.92], [0.30, 0.12, 0.26], 0.0042); // 左右微不对称
  push([0, 0.24, 0.97], [0.14, 0.10, 0.20], 0.0025);      // 眉间
  // 额纹三道（浅脊）
  push([0, 0.40, 0.86], [0.40, 0.022, 0.14], 0.0016);
  push([0, 0.47, 0.82], [0.38, 0.022, 0.14], 0.0014);
  push([0, 0.54, 0.76], [0.34, 0.020, 0.14], 0.0012);

  // —— 眼 ——
  push([0.33, 0.10, 0.94], [0.15, 0.10, 0.16], -0.0085);  // 眼窝
  push([-0.33, 0.10, 0.94], [0.15, 0.10, 0.16], -0.0080);
  push([0.33, 0.17, 0.95], [0.12, 0.06, 0.14], 0.0022);   // 上睑
  push([-0.33, 0.17, 0.95], [0.12, 0.06, 0.14], 0.0020);
  push([0.33, 0.02, 0.95], [0.12, 0.05, 0.12], 0.0018);   // 眼袋
  push([-0.33, 0.02, 0.95], [0.12, 0.05, 0.12], 0.0016);
  push([0.33, -0.05, 0.94], [0.12, 0.05, 0.12], -0.0020); // 卧蚕下凹
  push([-0.33, -0.05, 0.94], [0.12, 0.05, 0.12], -0.0018);

  // —— 鼻：鼻梁一串渐强的原语 + 鼻头 + 鼻翼 + 鼻孔 ——
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    push([0, 0.30 - t * 0.32, 0.94 + t * 0.06], [0.055, 0.06, 0.07], 0.003 + t * 0.009);
  }
  push([0, -0.03, 1.0], [0.085, 0.07, 0.10], 0.011);       // 鼻头
  push([0.095, -0.065, 0.96], [0.06, 0.05, 0.08], 0.006);  // 鼻翼
  push([-0.095, -0.065, 0.96], [0.06, 0.05, 0.08], 0.0056);
  push([0.06, -0.10, 0.98], [0.035, 0.03, 0.05], -0.0035); // 鼻孔
  push([-0.06, -0.10, 0.98], [0.035, 0.03, 0.05], -0.0032);
  push([0, -0.10, 0.99], [0.05, 0.03, 0.05], 0.002);       // 鼻底

  // —— 口唇 ——
  push([0, -0.145, 0.98], [0.045, 0.05, 0.06], -0.0018);   // 人中
  push([0, -0.185, 0.965], [0.13, 0.045, 0.10], 0.0042);   // 上唇
  push([0, -0.215, 0.97], [0.15, 0.018, 0.08], -0.0028);   // 唇缝
  push([0, -0.25, 0.955], [0.10, 0.045, 0.10], 0.0045);    // 下唇
  push([0, -0.30, 0.93], [0.09, 0.035, 0.08], -0.0025);    // 颏唇沟

  // —— 颧、颊、颌 ——
  push([0.60, 0.04, 0.72], [0.20, 0.13, 0.18], 0.0055);    // 颧骨
  push([-0.60, 0.04, 0.72], [0.20, 0.13, 0.18], 0.0050);
  push([0.50, -0.26, 0.68], [0.15, 0.13, 0.15], -0.0042);  // 颊窝（老了）
  push([-0.50, -0.26, 0.68], [0.15, 0.13, 0.15], -0.0040);
  push([0.62, -0.22, 0.45], [0.16, 0.14, 0.20], 0.004);    // 下颌角
  push([-0.62, -0.22, 0.45], [0.16, 0.14, 0.20], 0.0038);
  push([0, -0.44, 0.86], [0.16, 0.12, 0.16], 0.0085);      // 颏
  // 法令纹：每侧四个原语沿颊线排下去
  for (const s of [1, -1]) {
    for (let i = 0; i < 4; i++) {
      const t = i / 3;
      push([s * (0.11 + t * 0.17), -0.07 - t * 0.29, 0.96 - t * 0.16], [0.045, 0.05, 0.06], -0.0026);
    }
  }

  // —— 颅侧与枕 ——
  push([0.78, 0.18, 0.55], [0.14, 0.16, 0.16], -0.0035);   // 颞窝
  push([-0.78, 0.18, 0.55], [0.14, 0.16, 0.16], -0.0033);
  push([0, 0.05, -1.0], [0.5, 0.4, 0.4], 0.003);           // 枕骨
  push([0.92, 0.02, -0.05], [0.08, 0.14, 0.09], 0.006);    // 耳
  push([-0.92, 0.02, -0.05], [0.08, 0.14, 0.09], 0.0056);
  push([0.99, 0.0, -0.05], [0.04, 0.08, 0.05], -0.003);    // 耳窝
  push([-0.99, 0.0, -0.05], [0.04, 0.08, 0.05], -0.0028);

  return ops;
}

/** 颅骨整体塑形：球 → 一颗头骨胚 */
function shapeSkull(v: THREE.Vector3): void {
  let x = v.x * 0.88; // 收窄两侧
  const y = v.y;
  let z = v.z;
  if (z < 0) z *= 0.97; // 枕侧略平
  const t = Math.min(Math.max(-y / HEAD_R, 0), 1);
  x *= 1 - 0.24 * Math.pow(t, 1.5); // 下颌收窄
  if (y < 0 && z > 0) z += 0.010 * t; // 颏部前送
  v.set(x, y, z);
}

/**  sculpt 位移总量：方向 n 处所有高斯原语之和（含确定性不对称） */
function sculptAmount(n: THREE.Vector3, ops: SculptOp[]): number {
  let d = 0;
  for (let k = 0; k < ops.length; k++) {
    const op = ops[k];
    const dx = n.x - op.c[0], dy = n.y - op.c[1], dz = n.z - op.c[2];
    const g = Math.exp(
      -(dx * dx) / (2 * op.s[0] * op.s[0])
      - (dy * dy) / (2 * op.s[1] * op.s[1])
      - (dz * dz) / (2 * op.s[2] * op.s[2]),
    );
    d += op.a * g * (1 + 0.07 * Math.sin(k * 12.9898) * Math.cos(op.c[0] * 78.233));
  }
  return d;
}

/** 在给定方向上求 sculpt 后的表面点（眼、眉、须的锚点都钉在这上面） */
function surfacePoint(dir: THREE.Vector3, ops: SculptOp[]): THREE.Vector3 {
  const p = dir.clone().multiplyScalar(HEAD_R);
  shapeSkull(p);
  const n = p.clone().normalize();
  return p.addScaledVector(n, sculptAmount(n, ops));
}

/** 雕出头颅几何：逐顶点塑形 + 位移 + 重算法线 */
function sculptHeadGeometry(ops: SculptOp[]): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(HEAD_R, 144, 108);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    shapeSkull(v);
    n.copy(v).normalize();
    const d = sculptAmount(n, ops);
    pos.setXYZ(i, v.x + n.x * d, v.y + n.y * d, v.z + n.z * d);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

export interface EmperorRig {
  /** 整体（挂到摇摇车 mount 上，随车同摇） */
  group: THREE.Group;
  update(dt: number, rock: RockSample, t: number): void;
}

export function buildEmperor(): EmperorRig {
  const root = new THREE.Group();
  const rng = makeStaticRng(61891);

  // =========================================================================
  // 材质库
  // =========================================================================
  const skinTex = makeSkinTextures();
  const skinMat = new THREE.MeshStandardMaterial({
    map: skinTex.map,
    normalMap: skinTex.normalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: skinTex.roughnessMap,
    roughness: 1.0,
    metalness: 0.0,
  });
  // 衮服：黑底十二章纹 + 绸缎一丝丝光
  const robeMat = new THREE.MeshPhysicalMaterial({
    map: makeRobeTexture(),
    roughness: 0.78,
    metalness: 0.04,
    sheen: 0.5,
    sheenColor: new THREE.Color(0x8a6a3a),
    sheenRoughness: 0.6,
  });
  const liningMat = new THREE.MeshStandardMaterial({ color: 0x5c1f19, roughness: 0.88, side: THREE.DoubleSide, map: makeLiningTexture() });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x262019, roughness: 0.52 });
  const grayHairMat = new THREE.MeshStandardMaterial({ color: 0x5c5348, roughness: 0.55 });
  const lacquerMat = new THREE.MeshPhysicalMaterial({ color: 0x141009, roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.25 });
  const jadeMat = new THREE.MeshPhysicalMaterial({ color: 0xb9d4c2, roughness: 0.2, clearcoat: 0.9, clearcoatRoughness: 0.15 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xb98d3f, roughness: 0.34, metalness: 0.9 });
  const leatherMat = new THREE.MeshStandardMaterial({ color: 0x2a1d12, roughness: 0.58 });
  const beadMat = new THREE.MeshStandardMaterial({ roughness: 0.24, metalness: 0.08 });
  const silkMat = new THREE.MeshStandardMaterial({ color: 0x6e1f1a, roughness: 0.8 });

  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  };

  // =========================================================================
  // 躯干与袍服（torsoGroup 随弹簧前仰后合）
  // =========================================================================
  const torsoGroup = new THREE.Group();
  root.add(torsoGroup);

  // 躯干放样：颈→肩→胸→腰（v=0 在颈，纹样带 accordingly）
  const torsoRings: LoftRing[] = [
    { center: new THREE.Vector3(0, 0.455, 0.005), rx: 0.09, rz: 0.085 },
    { center: new THREE.Vector3(0, 0.40, 0.0), rx: 0.235, rz: 0.14, fold: 0.02, foldFreq: 6 },
    { center: new THREE.Vector3(0, 0.32, 0.015), rx: 0.222, rz: 0.152, fold: 0.025, foldFreq: 7 },
    { center: new THREE.Vector3(0, 0.22, 0.03), rx: 0.212, rz: 0.162, fold: 0.03, foldFreq: 7 },
    { center: new THREE.Vector3(0, 0.10, 0.025), rx: 0.192, rz: 0.155, fold: 0.035, foldFreq: 8 },
    { center: new THREE.Vector3(0, 0.02, 0.02), rx: 0.185, rz: 0.15, fold: 0.04, foldFreq: 8 },
  ];
  mesh(loftAlong(torsoRings, 30), robeMat, torsoGroup);

  // 膝上袍摆：腰→大腿→膝→小腿，一条弯下去的脊线
  const skirtRings: LoftRing[] = [
    { center: new THREE.Vector3(0, 0.03, 0.05), rx: 0.20, rz: 0.17, fold: 0.03, foldFreq: 7 },
    { center: new THREE.Vector3(0, -0.02, 0.19), rx: 0.235, rz: 0.16, fold: 0.045, foldFreq: 8 },
    { center: new THREE.Vector3(0, -0.06, 0.33), rx: 0.238, rz: 0.14, fold: 0.05, foldFreq: 8 },
    { center: new THREE.Vector3(0, -0.22, 0.40), rx: 0.165, rz: 0.12, fold: 0.05, foldFreq: 7 },
    { center: new THREE.Vector3(0, -0.40, 0.44), rx: 0.112, rz: 0.095, fold: 0.045, foldFreq: 6 },
  ];
  mesh(loftAlong(skirtRings, 28), robeMat, root);

  // 衬里红缘：下摆露出一线内衬
  const hemLining = mesh(new THREE.TorusGeometry(0.112, 0.012, 8, 24), liningMat, root, 0, -0.40, 0.44);
  hemLining.rotation.x = Math.PI / 2;
  hemLining.scale.z = 0.85;

  // 交领：红内缘 + 黑外襟两道
  const neckRing = mesh(new THREE.TorusGeometry(0.062, 0.012, 8, 22), liningMat, torsoGroup, 0, 0.445, 0.012);
  neckRing.rotation.x = Math.PI / 2 - 0.12;
  for (const s of [1, -1]) {
    const lapel = mesh(new THREE.BoxGeometry(0.052, 0.007, 0.20), robeMat, torsoGroup, s * 0.048, 0.365, 0.115);
    lapel.rotation.set(-1.02, s * 0.44, s * -0.12);
  }

  // 颈
  mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.09, 14), skinMat, torsoGroup, 0, 0.475, 0.012);

  // =========================================================================
  // 双臂：大袖垂坠，双手握在扶手上
  // =========================================================================
  const L = RIDE_LAYOUT;
  const gripLocal = new THREE.Vector3(L.gripX, L.gripY - (L.seatY + 0.035), L.gripZ - L.seatZ);
  const sleeveGroups: THREE.Group[] = [];

  for (const s of [1, -1]) {
    const sg = new THREE.Group();
    torsoGroup.add(sg);
    sleeveGroups.push(sg);
    const armRings: LoftRing[] = [
      { center: new THREE.Vector3(s * 0.185, 0.415, 0.0), rx: 0.075, rz: 0.072 },
      { center: new THREE.Vector3(s * 0.235, 0.30, 0.05), rx: 0.072, rz: 0.068, fold: 0.04, foldFreq: 5 },
      { center: new THREE.Vector3(s * 0.262, 0.185, 0.12), rx: 0.068, rz: 0.064, fold: 0.045, foldFreq: 6 },
      { center: new THREE.Vector3(s * 0.245, 0.09, 0.20), rx: 0.078, rz: 0.072, fold: 0.05, foldFreq: 6 },
      { center: new THREE.Vector3(s * gripLocal.x * 0.96, gripLocal.y + 0.045, gripLocal.z - 0.05), rx: 0.096, rz: 0.09, fold: 0.05, foldFreq: 5 },
    ];
    mesh(loftAlong(armRings, 22), robeMat, sg);
    // 袖口红缘
    const cuff = mesh(new THREE.TorusGeometry(0.09, 0.009, 8, 20), liningMat, sg, s * gripLocal.x * 0.96, gripLocal.y + 0.035, gripLocal.z - 0.055);
    cuff.rotation.x = 1.15;
    cuff.rotation.y = s * 0.3;

    // 手：掌心 + 指环 + 拇指，握住横杆
    const hand = new THREE.Group();
    hand.position.set(s * gripLocal.x, gripLocal.y, gripLocal.z);
    root.add(hand);
    const palm = mesh(new THREE.SphereGeometry(1, 16, 12), skinMat, hand, 0, 0.008, -0.012);
    palm.scale.set(0.030, 0.024, 0.038);
    const fingers = mesh(new THREE.TorusGeometry(0.024, 0.0085, 8, 16, 4.6), skinMat, hand);
    fingers.rotation.y = Math.PI / 2;
    fingers.rotation.x = 0.5;
    const thumb = mesh(new THREE.CapsuleGeometry(0.0075, 0.026, 4, 8), skinMat, hand, s * -0.018, 0.02, 0.012);
    thumb.rotation.z = s * 0.9;
    thumb.rotation.x = -0.5;
  }

  // =========================================================================
  // 革带玉具 + 玉组佩
  // =========================================================================
  const belt = mesh(new THREE.TorusGeometry(0.192, 0.02, 8, 30), leatherMat, torsoGroup, 0, 0.035, 0.02);
  belt.rotation.x = Math.PI / 2;
  belt.scale.z = 0.82;
  const plaqueGeo = new THREE.BoxGeometry(0.04, 0.028, 0.011);
  for (let i = 0; i < 9; i++) {
    const th = -Math.PI * 0.78 + (i / 8) * Math.PI * 1.56;
    const pl = mesh(plaqueGeo, jadeMat, torsoGroup, Math.cos(th) * 0.205, 0.035, Math.sin(th) * 0.168 + 0.02);
    pl.rotation.y = Math.PI / 2 - th;
  }
  // 组佩：横琚 + 双滴 + 三玉片，垂在腿前，摇起来荡
  const peiGroup = new THREE.Group();
  peiGroup.position.set(0, 0.02, 0.19);
  root.add(peiGroup);
  mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.05, 6), silkMat, peiGroup, 0, -0.025, 0);
  const heng = mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.105, 6), jadeMat, peiGroup, 0, -0.052, 0);
  heng.rotation.z = Math.PI / 2;
  for (const s of [1, -1]) {
    mesh(new THREE.CylinderGeometry(0.002, 0.002, 0.062, 5), silkMat, peiGroup, s * 0.045, -0.085, 0);
    mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.004, 12), jadeMat, peiGroup, s * 0.045, -0.118, 0);
  }
  mesh(new THREE.CylinderGeometry(0.002, 0.002, 0.05, 5), silkMat, peiGroup, 0, -0.10, 0);
  mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.0045, 14), jadeMat, peiGroup, 0, -0.128, 0);
  mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.004, 12), jadeMat, peiGroup, 0, -0.16, 0);
  mesh(new THREE.CylinderGeometry(0.0155, 0.0155, 0.0045, 14), jadeMat, peiGroup, 0, -0.192, 0);

  // =========================================================================
  // 舄履：双底履，履头微翘
  // =========================================================================
  for (const s of [1, -1]) {
    const shoe = new THREE.Group();
    shoe.position.set(s * 0.075, -0.445, 0.47);
    root.add(shoe);
    const bodyShoe = mesh(new THREE.SphereGeometry(1, 16, 12), lacquerMat, shoe);
    bodyShoe.scale.set(0.045, 0.032, 0.085);
    const toe = mesh(new THREE.SphereGeometry(1, 12, 10), lacquerMat, shoe, 0, 0.014, 0.072);
    toe.scale.set(0.038, 0.024, 0.03);
    const sole = mesh(new THREE.BoxGeometry(0.088, 0.013, 0.165), liningMat, shoe, 0, -0.026, 0.008);
    sole.castShadow = false;
  }

  // =========================================================================
  // 头部组
  // =========================================================================
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.552, 0.015);
  torsoGroup.add(headGroup);

  const ops = buildSculptOps();
  mesh(sculptHeadGeometry(ops), skinMat, headGroup);

  // —— 眼：眼球 + 上下睑，可眨 ——
  const eyeMat = new THREE.MeshPhysicalMaterial({
    map: makeEyeTexture('#3a2a18', 12),
    roughness: 0.15,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
  });
  const eyeGroups: THREE.Group[] = [];
  const lidUpper: THREE.Mesh[] = [];
  for (const s of [1, -1]) {
    const dir = new THREE.Vector3(s * 0.33, 0.10, 0.94).normalize();
    const anchor = surfacePoint(dir, ops);
    const eg = new THREE.Group();
    eg.position.copy(anchor).multiplyScalar(0.84);
    headGroup.add(eg);
    eyeGroups.push(eg);
    const ball = mesh(new THREE.SphereGeometry(0.0155, 20, 16), eyeMat, eg);
    ball.castShadow = false;
    // 上睑：球冠绕 x 轴扫下即闭眼
    const upper = mesh(new THREE.SphereGeometry(0.0172, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), skinMat, eg);
    upper.rotation.x = 0.45; // 睁：冠向后仰
    upper.castShadow = false;
    lidUpper.push(upper);
    const lower = mesh(new THREE.SphereGeometry(0.0175, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.3), skinMat, eg);
    lower.rotation.x = Math.PI - 0.42;
    lower.castShadow = false;
  }

  // —— 胡须：颏须一串锥形管 + 髭两缕 + 眉两双 ——
  const beardGroup = new THREE.Group();
  headGroup.add(beardGroup);
  const beardStrands: { geo: THREE.BufferGeometry; gray: boolean }[] = [];
  const NB = 20;
  for (let i = 0; i < NB; i++) {
    const az = (i / (NB - 1) - 0.5) * 2.0 + (rng() - 0.5) * 0.12;
    const el = -0.78 - rng() * 0.5;
    const dir = new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
    const p0 = surfacePoint(dir, ops);
    const len = 0.19 + 0.15 * (1 - Math.abs(az)) + rng() * 0.07;
    const pts = [
      p0,
      p0.clone().add(new THREE.Vector3(dir.x * 0.10, -len * 0.38, 0.055 * len + dir.z * 0.02)),
      p0.clone().add(new THREE.Vector3(dir.x * 0.22, -len * 0.72, 0.085 * len)),
      p0.clone().add(new THREE.Vector3(dir.x * 0.30, -len, 0.05 * len)),
    ];
    beardStrands.push({ geo: taperedTube(pts, (t) => 0.0042 * (1 - 0.78 * t) + 0.0007, 12, 6), gray: rng() < 0.34 });
  }
  // 髭：上唇两缕
  for (const s of [1, -1]) {
    const dir = new THREE.Vector3(s * 0.16, -0.34, 0.93).normalize();
    const p0 = surfacePoint(dir, ops);
    const pts = [
      p0,
      p0.clone().add(new THREE.Vector3(s * 0.012, -0.045, 0.02)),
      p0.clone().add(new THREE.Vector3(s * 0.02, -0.095, 0.012)),
      p0.clone().add(new THREE.Vector3(s * 0.024, -0.13, -0.004)),
    ];
    beardStrands.push({ geo: taperedTube(pts, (t) => 0.0048 * (1 - 0.7 * t) + 0.0008, 10, 6), gray: false });
  }
  for (const st of beardStrands) {
    mesh(st.geo, st.gray ? grayHairMat : hairMat, beardGroup);
  }
  // 眉：两双粗短管
  for (const s of [1, -1]) {
    const dir = new THREE.Vector3(s * 0.30, 0.27, 0.91).normalize();
    const p0 = surfacePoint(dir, ops);
    const pts = [
      p0.clone().add(new THREE.Vector3(-s * 0.022, 0.004, 0.004)),
      p0.clone().add(new THREE.Vector3(0, 0.008, 0.008)),
      p0.clone().add(new THREE.Vector3(s * 0.026, 0.002, 0.0)),
      p0.clone().add(new THREE.Vector3(s * 0.045, -0.008, -0.008)),
    ];
    mesh(taperedTube(pts, (t) => 0.0052 * (1 - 0.7 * t) + 0.001, 10, 6), hairMat, beardGroup);
  }

  // —— 头发：后脑发壳 + 发髻玉簪 + 鬓角 ——
  const hairGeo = new THREE.SphereGeometry(0.1095, 36, 24, 0, Math.PI * 2, 0, 1.12);
  {
    const pos = hairGeo.attributes.position as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      v.x *= 0.9;
      // 前额发际线往上收，别盖住雕好的额头
      if (v.z > 0.0 && v.y < 0.06) {
        const k = Math.min(1, (v.z + 0.02) / 0.07);
        v.y += Math.max(0, 0.062 - v.y) * 0.85 * k;
      }
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    pos.needsUpdate = true;
    hairGeo.computeVertexNormals();
  }
  const hairCap = mesh(hairGeo, hairMat, headGroup);
  hairCap.castShadow = false;
  const bun = mesh(new THREE.SphereGeometry(0.03, 16, 12), hairMat, headGroup, 0, 0.095, -0.055);
  bun.scale.set(1, 1.15, 0.9);
  const pin = mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.115, 8), jadeMat, headGroup, 0, 0.1, -0.055);
  pin.rotation.z = Math.PI / 2;
  for (const s of [1, -1]) {
    const dir = new THREE.Vector3(s * 0.85, -0.1, 0.42).normalize();
    const p0 = surfacePoint(dir, ops);
    const pts = [p0, p0.clone().add(new THREE.Vector3(s * 0.004, -0.04, 0.006)), p0.clone().add(new THREE.Vector3(s * 0.002, -0.075, 0.002))];
    mesh(taperedTube(pts, (t) => 0.006 * (1 - 0.6 * t) + 0.001, 8, 6), grayHairMat, headGroup);
  }

  // =========================================================================
  // 冕冠：冠体 + 冕板（玄表朱里）+ 前后十二旒
  // =========================================================================
  const crownGroup = new THREE.Group();
  headGroup.add(crownGroup);
  mesh(new THREE.CylinderGeometry(0.083, 0.096, 0.075, 24), lacquerMat, crownGroup, 0, 0.105, -0.005);
  const crownDome = mesh(new THREE.SphereGeometry(0.083, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), lacquerMat, crownGroup, 0, 0.142, -0.005);
  crownDome.scale.y = 0.55;
  mesh(new THREE.CylinderGeometry(0.011, 0.013, 0.05, 10), lacquerMat, crownGroup, 0, 0.16, -0.005);
  // 冕板：前低后高
  const boardGroup = new THREE.Group();
  boardGroup.position.set(0, 0.185, -0.005);
  boardGroup.rotation.x = 0.1;
  crownGroup.add(boardGroup);
  mesh(new THREE.BoxGeometry(0.152, 0.014, 0.34), lacquerMat, boardGroup);
  const boardUnder = mesh(new THREE.BoxGeometry(0.14, 0.005, 0.32), liningMat, boardGroup, 0, -0.010, 0);
  boardUnder.castShadow = false;
  for (const zz of [0.168, -0.168]) {
    const trim = mesh(new THREE.BoxGeometry(0.15, 0.004, 0.006), goldMat, boardGroup, 0, 0.006, zz);
    trim.castShadow = false;
  }

  // 旒珠：24 串 × 9 颗，实例化；每串一个单摆
  const LIU_PER_EDGE = 12;
  const LIU_BEADS = 9;
  const LIU_SPACING = 0.0165;
  const strandCount = LIU_PER_EDGE * 2;
  const beadGeo = new THREE.SphereGeometry(0.0052, 8, 6);
  const beadMesh = new THREE.InstancedMesh(beadGeo, beadMat, strandCount * LIU_BEADS);
  beadMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  beadMesh.castShadow = false;
  beadMesh.frustumCulled = false;
  headGroup.add(beadMesh);
  const cordGeo = new THREE.CylinderGeometry(0.0012, 0.0012, 1, 5);
  const cordMesh = new THREE.InstancedMesh(cordGeo, silkMat, strandCount);
  cordMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  cordMesh.frustumCulled = false;
  headGroup.add(cordMesh);

  // 珠色：五材流转（朱/白/苍/绿/黑），按串错开
  {
    const BEAD_COLORS = [0xa83a2e, 0xe4e0d2, 0x39543f, 0x7fa88a, 0x221a16];
    const c = new THREE.Color();
    for (let s = 0; s < strandCount; s++) {
      for (let j = 0; j < LIU_BEADS; j++) {
        c.setHex(BEAD_COLORS[(s + j) % BEAD_COLORS.length]);
        beadMesh.setColorAt(s * LIU_BEADS + j, c);
      }
    }
    if (beadMesh.instanceColor) beadMesh.instanceColor.needsUpdate = true;
  }

  // 每串的锚点（板缘，含板的俯仰）与单摆
  const anchors: THREE.Vector3[] = [];
  const pendulums: Pendulum[] = [];
  const jitter: number[] = [];
  {
    const cosB = Math.cos(0.1), sinB = Math.sin(0.1);
    for (let s = 0; s < strandCount; s++) {
      const edge = s < LIU_PER_EDGE ? 1 : -1; // 前 / 后
      const idx = s % LIU_PER_EDGE;
      const x = (idx / (LIU_PER_EDGE - 1) - 0.5) * 0.128;
      const lz = edge * 0.166, ly = -0.008;
      const y = 0.185 + ly * cosB - lz * sinB;
      const z = -0.005 + ly * sinB + lz * cosB;
      anchors.push(new THREE.Vector3(x, y, z));
      pendulums.push(new Pendulum(0.15, 2.6, (rng() - 0.5) * 0.05));
      jitter.push((rng() - 0.5) * 0.004);
    }
  }

  // =========================================================================
  // 每帧更新：二级运动全家桶
  // =========================================================================
  const leanSpring = new Spring(30, 4.0); // 躯干：欠阻尼，被角加速度甩得晃
  const headSpring = new Spring(52, 6.5); // 头：稳住 gaze，慢半拍
  const headYawSpring = new Spring(40, 5.5);
  const beardSpring = new Spring(34, 3.0); // 胡须甩动
  const sleeveSpring = new Spring(38, 3.6);
  const peiSpring = new Spring(24, 2.2);   // 组佩：最松，荡得最欢
  const peiZSpring = new Spring(24, 2.4);

  let blinkTimer = 2.5 + rng() * 3;
  let blinkPhase = -1; // -1 未眨；0..1 眨眼进程

  const dummy = new THREE.Object3D();
  const beadDir = new THREE.Vector3();
  const cordDir = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const quat = new THREE.Quaternion();

  const update = (dt: number, rock: RockSample, t: number): void => {
    // —— 躯干：角加速度直接注入弹簧 ——
    const lean = leanSpring.step(0, dt, -rock.alpha * 0.05 - rock.omega * 0.015);
    torsoGroup.rotation.x = lean * 0.9;
    torsoGroup.rotation.z = rock.yaw * 0.4;

    // —— 头：反向补偿一半摇动角（地动而神不动摇），再叠滞后 ——
    const headTarget = 0.09 - rock.theta * 0.55;
    headGroup.rotation.x = headSpring.step(headTarget, dt, -rock.alpha * 0.012);
    headGroup.rotation.y = headYawSpring.step(Math.sin(t * 0.21) * 0.05, dt, rock.yaw * 0.3);

    // —— 胡须与衣袖 ——
    beardGroup.rotation.x = beardSpring.step(0, dt, -rock.alpha * 0.035 - leanSpring.velocity * 0.01);
    beardGroup.rotation.z = beardSpring.step(0, dt, rock.yaw * 0.4) * 0.6;
    sleeveGroups[0].rotation.x = sleeveSpring.step(0, dt, -rock.alpha * 0.02);
    sleeveGroups[1].rotation.x = sleeveSpring.step(0, dt, -rock.alpha * 0.02 + 0.3);

    // —— 组佩 ——
    peiGroup.rotation.x = peiSpring.step(0, dt, rock.alpha * 0.02 + leanSpring.velocity * 0.02);
    peiGroup.rotation.z = peiZSpring.step(0, dt, -rock.yaw * 1.2);

    // —— 眨眼：随机双眨 ——
    if (blinkPhase < 0) {
      blinkTimer -= dt;
      if (blinkTimer <= 0) {
        blinkPhase = 0;
        blinkTimer = rng() < 0.25 ? 0.34 : 2.4 + rng() * 3.6;
      }
    } else {
      blinkPhase += dt / 0.24;
      if (blinkPhase >= 1) blinkPhase = -1;
    }
    let lid = 0.45;
    if (blinkPhase >= 0) {
      const p = blinkPhase;
      const close = p < 0.35 ? p / 0.35 : p < 0.65 ? 1 : 1 - (p - 0.65) / 0.35;
      lid = 0.45 + close * (1.52 - 0.45);
    }
    lidUpper[0].rotation.x = lid;
    lidUpper[1].rotation.x = lid;
    // 目光：极缓的游移
    const gazeY = Math.sin(t * 0.31 + 1.2) * 0.05;
    const gazeX = -0.06 + Math.sin(t * 0.17) * 0.03;
    eyeGroups[0].rotation.y = gazeY;
    eyeGroups[1].rotation.y = gazeY;
    eyeGroups[0].rotation.x = gazeX;
    eyeGroups[1].rotation.x = gazeX;

    // —— 十二旒：每串单摆被角加速度抽打 ——
    const drive = rock.alpha * 0.4 + leanSpring.velocity * 0.15 + rock.envelope * Math.sin(t * 9.7) * 0.06;
    for (let s = 0; s < strandCount; s++) {
      const th = pendulums[s].step(dt, drive * (s % 2 === 0 ? 1 : 0.86));
      const anchor = anchors[s];
      beadDir.set(0, -Math.cos(th), Math.sin(th));
      const cordLen = LIU_BEADS * LIU_SPACING;
      // 串绳：圆柱对齐摆向
      dummy.position.copy(anchor).addScaledVector(beadDir, cordLen / 2);
      cordDir.copy(beadDir).negate();
      quat.setFromUnitVectors(up, cordDir);
      dummy.quaternion.copy(quat);
      dummy.scale.set(1, cordLen, 1);
      dummy.updateMatrix();
      cordMesh.setMatrixAt(s, dummy.matrix);
      // 珠
      for (let j = 0; j < LIU_BEADS; j++) {
        dummy.position.copy(anchor).addScaledVector(beadDir, (j + 1) * LIU_SPACING);
        dummy.position.x += jitter[s];
        dummy.quaternion.identity();
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        beadMesh.setMatrixAt(s * LIU_BEADS + j, dummy.matrix);
      }
    }
    beadMesh.instanceMatrix.needsUpdate = true;
    cordMesh.instanceMatrix.needsUpdate = true;
  };

  return { group: root, update };
}