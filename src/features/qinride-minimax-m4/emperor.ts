/**
 * 《始皇帝的摇摇车》MiniMax M4 版 — 秦始皇
 *
 * 头：face.ts 里那张高细分曲面（额、眉弓、眼窝、眼球、鼻梁、鼻翼、颧、唇、颏），
 *     贴上按同一组参数画出来的五官；耳朵是带耳轮与耳甲腔的曲面；眼睑能眨。
 * 冕：冠武 + 玄表朱里的綖板 + 玉笄 + 充耳 + 朱纮，前后各十二旒、五彩玉珠。
 * 冕服：玄衣纁裳，交领右衽，革带玉钩，蔽膝、绶与玉玺、玉组佩、大袖。
 * 双臂用两段骨骼的解析 IK 握住扶手：身体前仰后合时，手始终不离开把手。
 */
import * as THREE from 'three';
import { EMPEROR, LIU_BEAD_COLORS, PAL, RIDE } from './config';
import { FACE, headSurface } from './face';
import { gridSurface, loftPath, loftY, merge, place, ribbonOnLoft, roundedBox, sphere, torus, tubePath } from './geometry';
import type { FollowFrame } from './kinematics';
import { LIU_COUNT } from './kinematics';
import { mulberry32 } from './math';
import type { Textures } from './textures';

export interface Emperor {
  /** 原点在髋部 */
  root: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  /** 扶手在 root 坐标系里的位置 */
  gripL: THREE.Vector3;
  gripR: THREE.Vector3;
  /** 每帧调用：f 是跟随仿真的结果，gripL / gripR 是扶手在 root 坐标系里的位置，rideTheta 是车身的俯仰角 */
  apply(f: FollowFrame, time: number, gripL: THREE.Vector3, gripR: THREE.Vector3, rideTheta?: number): void;
  dispose(): void;
}

const UP = new THREE.Vector3(0, 1, 0);

/** 把几何体的 v 坐标重映射到 [v0, v1]（让上臂 / 前臂共用一张袖子贴图） */
function remapV(geo: THREE.BufferGeometry, v0: number, v1: number): THREE.BufferGeometry {
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setY(i, v0 + (v1 - v0) * uv.getY(i));
  uv.needsUpdate = true;
  return geo;
}

/** 沿折线铺一条双面的布带：side 是宽度方向 */
function clothStrip(
  pts: readonly THREE.Vector3[],
  side: THREE.Vector3,
  widths: readonly number[],
  nu = 10,
): THREE.BufferGeometry {
  const n = pts.length;
  const c = new THREE.Vector3();
  const t = new THREE.Vector3();
  return gridSurface(
    nu,
    (n - 1) * 5,
    (u, v, out) => {
      const f = v * (n - 1);
      const i = Math.min(Math.floor(f), n - 2);
      const k = f - i;
      c.copy(pts[i]).lerp(pts[i + 1], k);
      const w = widths[i] + (widths[i + 1] - widths[i]) * k;
      t.copy(side).normalize();
      // 沿长度方向加一点自然的褶
      const fold = 1 + 0.035 * Math.sin(u * Math.PI * 5 + v * 9);
      return out.copy(c).addScaledVector(t, (u - 0.5) * w * fold);
    },
    { closedU: false },
  );
}

export function buildEmperor(tex: Textures): Emperor {
  const trash: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(o: T): T => {
    trash.push(o);
    return o;
  };
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, shadow = true): THREE.Mesh => {
    const m = new THREE.Mesh(keep(geo), mat);
    m.castShadow = shadow;
    m.receiveShadow = shadow;
    return m;
  };

  // —— 材质 ——
  const cloth = (set: Textures['robeTorso'], double = false): THREE.MeshPhysicalMaterial =>
    keep(new THREE.MeshPhysicalMaterial({
      map: set.map,
      roughnessMap: set.orm,
      metalnessMap: set.orm,
      normalMap: set.normal,
      roughness: 1,
      metalness: 1,
      sheen: 0.28,
      sheenRoughness: 0.5,
      sheenColor: new THREE.Color('#5a2626'),
      envMapIntensity: 0.5,
      side: double ? THREE.DoubleSide : THREE.FrontSide,
    }));
  const mFace = keep(new THREE.MeshStandardMaterial({ map: tex.face, roughness: 0.56, metalness: 0 }));
  const mSkin = keep(new THREE.MeshStandardMaterial({ map: tex.skin, roughness: 0.6, metalness: 0 }));
  const mTorso = cloth(tex.robeTorso);
  const mSleeve = cloth(tex.robeSleeve, true);
  const mSkirt = cloth(tex.skirt, true);
  const mBixi = cloth(tex.bixi, true);
  const mShou = cloth(tex.shou, true);
  const mTrim = keep(new THREE.MeshStandardMaterial({
    map: tex.trim.map, roughnessMap: tex.trim.orm, metalnessMap: tex.trim.orm, normalMap: tex.trim.normal,
    roughness: 1, metalness: 1,
  }));
  const mCap = keep(new THREE.MeshStandardMaterial({
    map: tex.cap.map, roughnessMap: tex.cap.orm, metalnessMap: tex.cap.orm, normalMap: tex.cap.normal,
    roughness: 1, metalness: 1,
  }));
  const boardMat = (set: Textures['boardTop']): THREE.MeshStandardMaterial =>
    keep(new THREE.MeshStandardMaterial({
      map: set.map, roughnessMap: set.orm, metalnessMap: set.orm, normalMap: set.normal, roughness: 1, metalness: 1,
    }));
  const mBoardTop = boardMat(tex.boardTop);
  const mBoardUnder = boardMat(tex.boardUnder);
  const mGold = keep(new THREE.MeshStandardMaterial({ color: PAL.gold, roughness: 0.34, metalness: 1 }));
  const mJade = keep(new THREE.MeshPhysicalMaterial({
    map: tex.jade.map, roughness: 0.28, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.2,
  }));
  const mSilk = keep(new THREE.MeshStandardMaterial({ map: tex.silk, roughness: 0.75, metalness: 0 }));
  const mYellow = keep(new THREE.MeshStandardMaterial({ color: '#d6ae48', roughness: 0.9, metalness: 0 }));
  const mBead = keep(new THREE.MeshStandardMaterial({ roughness: 0.26, metalness: 0 }));
  const mThread = keep(new THREE.MeshStandardMaterial({ color: '#7a1d16', roughness: 0.8 }));
  const mBoot = keep(new THREE.MeshStandardMaterial({ color: '#17120f', roughness: 0.62 }));
  const mSole = keep(new THREE.MeshStandardMaterial({ color: PAL.xun, roughness: 0.7 }));
  const mLid = keep(new THREE.MeshStandardMaterial({ color: '#b4815d', roughness: 0.6 }));
  const mLash = keep(new THREE.MeshStandardMaterial({ color: '#1a100c', roughness: 0.8 }));

  const root = new THREE.Group();
  root.name = 'emperor';
  const torso = new THREE.Group();
  root.add(torso);
  const head = new THREE.Group();
  head.position.set(0, EMPEROR.neckY, 0);
  head.scale.setScalar(1.06);
  torso.add(head);

  // -------------------------------------------------------------------------
  // 头
  // -------------------------------------------------------------------------
  const hc = new THREE.Vector3(EMPEROR.headC[0], EMPEROR.headC[1], EMPEROR.headC[2]);
  const headGeo = gridSurface(144, 112, (u, v, out) => {
    headSurface((u - 0.5) * Math.PI * 2, (v - 0.5) * Math.PI, out);
    out.add(hc);
  });
  head.add(mesh(headGeo, mFace));

  // 耳：耳轮隆起、耳甲腔凹陷
  const earGeo = (): THREE.BufferGeometry =>
    gridSurface(
      22,
      10,
      (u, v, out) => {
        const ang = u * Math.PI * 2;
        const ex = Math.cos(ang) * 0.0165 * v;
        const ey = Math.sin(ang) * 0.031 * v;
        const rim = Math.pow(v, 3) * 0.0065;
        const bowl = -0.0045 * (1 - v * v);
        // 耳垂
        const lobe = Math.max(0, -Math.sin(ang)) * 0.004 * v;
        out.set(ex, ey - lobe, rim + bowl);
      },
      { closedU: true, capStart: true },
    );
  for (const s of [-1, 1]) {
    const e = mesh(earGeo(), mSkin);
    e.position.set(0.0755 * s, hc.y - 0.004, hc.z + 0.004);
    e.rotation.set(0, s * 1.2, s * -0.12);
    head.add(e);
  }

  // 眼睑：一小片比眼球略大的球冠，平时藏在眉弓下，眨眼时转下来
  const lids: THREE.Mesh[] = [];
  const eyeDir = new THREE.Vector3();
  const eyeCenter = new THREE.Vector3();
  for (const s of [-1, 1]) {
    headSurface(FACE.eyeA * s, FACE.eyeE, eyeCenter);
    eyeDir.set(Math.sin(FACE.eyeA * s) * Math.cos(FACE.eyeE), Math.sin(FACE.eyeE), Math.cos(FACE.eyeA * s) * Math.cos(FACE.eyeE));
    const holder = new THREE.Group();
    holder.position.copy(eyeCenter).add(hc).addScaledVector(eyeDir, -0.0172);
    holder.lookAt(holder.position.clone().add(eyeDir));
    const lid = mesh(new THREE.SphereGeometry(0.0184, 22, 10, 0, Math.PI * 2, 0, 0.92), mLid, false);
    lid.geometry.rotateX(Math.PI / 2);
    lid.rotation.x = -1.15;
    const lash = mesh(torus(0.0184 * Math.sin(0.92), 0.0012, 6, 26), mLash, false);
    lash.position.z = 0.0184 * Math.cos(0.92);
    lid.add(lash);
    holder.add(lid);
    head.add(holder);
    lids.push(lid);
  }

  // -------------------------------------------------------------------------
  // 冕
  // -------------------------------------------------------------------------
  const crown = new THREE.Group();
  crown.position.copy(hc);
  head.add(crown);

  const cap = mesh(
    loftY(
      [
        { y: 0.064, rx: 0.0715, rz: 0.0855 },
        { y: 0.088, rx: 0.0705, rz: 0.0845 },
        { y: 0.124, rx: 0.067, rz: 0.081 },
        { y: 0.138, rx: 0.061, rz: 0.075 },
      ],
      { radial: 48, rings: 10, capEnd: true },
    ).geometry,
    mCap,
  );
  crown.add(cap);

  const board = new THREE.Group();
  board.position.set(0, 0.14, 0.004);
  board.rotation.x = EMPEROR.boardTilt;
  crown.add(board);
  const bTop = mesh(roundedBox(EMPEROR.boardWid, 0.007, EMPEROR.boardLen, 0.003, 2), mBoardTop);
  bTop.position.y = 0.0035;
  const bUnder = mesh(roundedBox(EMPEROR.boardWid - 0.004, 0.006, EMPEROR.boardLen - 0.004, 0.003, 2), mBoardUnder);
  bUnder.position.y = -0.003;
  board.add(bTop, bUnder);

  // 玉笄
  const pin = mesh(place(new THREE.CylinderGeometry(0.0042, 0.0042, 0.214, 10), 0, 0.108, 0, 0, 0, Math.PI / 2), mJade);
  crown.add(pin);
  for (const s of [-1, 1]) {
    const knob = mesh(sphere(0.0085, 14, 10), mJade);
    knob.position.set(0.109 * s, 0.108, 0);
    crown.add(knob);
  }

  // 充耳（黈纩）：笄端垂下的黄色丝球
  const tassels: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const g = new THREE.Group();
    g.position.set(0.1 * s, 0.106, 0.002);
    const thread = mesh(place(new THREE.CylinderGeometry(0.0011, 0.0011, 0.075, 5), 0, -0.0375, 0), mThread, false);
    const ball = mesh(sphere(0.0115, 14, 10), mYellow, false);
    ball.position.y = -0.082;
    g.add(thread, ball);
    crown.add(g);
    tassels.push(g);
  }

  // 朱纮：自笄端沿颊下系于颏下
  for (const s of [-1, 1]) {
    crown.add(mesh(
      tubePath(
        [
          new THREE.Vector3(0.09 * s, 0.106, 0.002),
          new THREE.Vector3(0.086 * s, 0.04, 0.03),
          new THREE.Vector3(0.072 * s, -0.045, 0.058),
          new THREE.Vector3(0.04 * s, -0.098, 0.072),
          new THREE.Vector3(0, -0.114, 0.076),
        ],
        0.002,
        6,
      ),
      mSilk,
      false,
    ));
  }

  // 旒：前后各十二串，五彩玉珠
  const perSide = EMPEROR.liuPerSide;
  const frontN = 6;
  const backN = 11;
  const beadCount = perSide * (frontN + backN);
  const beads = new THREE.InstancedMesh(keep(sphere(1, 10, 8)), mBead, beadCount);
  beads.castShadow = true;
  beads.frustumCulled = false;
  const col = new THREE.Color();
  const pivot = new THREE.Vector3();
  const ct = Math.cos(EMPEROR.boardTilt);
  const st = Math.sin(EMPEROR.boardTilt);
  const liuLen = new Float32Array(LIU_COUNT);
  const liuTop = new Float32Array(LIU_COUNT * 3);
  const liuCount = new Uint8Array(LIU_COUNT);
  let bi = 0;
  for (let side = 0; side < 2; side++) {
    const zl = (side === 0 ? 1 : -1) * (EMPEROR.boardLen / 2 - 0.007);
    const n = side === 0 ? frontN : backN;
    for (let i = 0; i < perSide; i++) {
      const si = side * perSide + i;
      const x = -0.086 + (i / (perSide - 1)) * 0.172;
      // 板上的点 → 冠坐标系
      const yb = -0.005;
      liuTop[si * 3] = x;
      liuTop[si * 3 + 1] = 0.14 + yb * ct - zl * st;
      liuTop[si * 3 + 2] = 0.004 + yb * st + zl * ct;
      liuLen[si] = side === 0 ? EMPEROR.liuFront : EMPEROR.liuBack;
      liuCount[si] = n;
      for (let k = 0; k < n; k++) {
        col.set(LIU_BEAD_COLORS[(k + i) % LIU_BEAD_COLORS.length]);
        beads.setColorAt(bi++, col);
      }
    }
  }
  if (beads.instanceColor) beads.instanceColor.needsUpdate = true;
  crown.add(beads);
  // 穿珠的丝线：每串两节
  const threads = new THREE.InstancedMesh(
    keep(place(new THREE.CylinderGeometry(0.0009, 0.0009, 1, 5), 0, -0.5, 0)),
    mThread,
    LIU_COUNT * 2,
  );
  threads.frustumCulled = false;
  crown.add(threads);

  // -------------------------------------------------------------------------
  // 躯干：玄衣
  // -------------------------------------------------------------------------
  const torsoLoft = loftY(
    [
      { y: -0.07, rx: 0.215, rz: 0.165, cz: -0.012 },
      { y: 0.03, rx: 0.208, rz: 0.158, cz: -0.008 },
      { y: 0.13, rx: 0.186, rz: 0.136 },
      { y: 0.24, rx: 0.206, rz: 0.146 },
      { y: 0.35, rx: 0.236, rz: 0.15 },
      { y: 0.43, rx: 0.246, rz: 0.138 },
      { y: 0.487, rx: 0.2, rz: 0.112 },
      { y: 0.527, rx: 0.104, rz: 0.084 },
      { y: 0.562, rx: 0.06, rz: 0.06 },
    ],
    { radial: 64, rings: 44 },
  );
  torso.add(mesh(torsoLoft.geometry, mTorso));
  // 颈
  torso.add(mesh(
    loftY(
      [
        { y: 0.5, rx: 0.056, rz: 0.056 },
        { y: 0.56, rx: 0.05, rz: 0.052, cz: 0.004 },
        { y: 0.64, rx: 0.047, rz: 0.05, cz: 0.01 },
      ],
      { radial: 24, rings: 8 },
    ).geometry,
    mSkin,
  ));

  // 交领右衽：左衽压右衽，在胸前交叠
  const leftLapel: [number, number][] = [
    [0.995, 0.985], [0.63, 0.978], [0.56, 0.94], [0.522, 0.82], [0.5, 0.7], [0.445, 0.46], [0.37, 0.22], [0.335, 0.14],
  ];
  const rightLapel: [number, number][] = [
    [0.005, 0.985], [0.37, 0.978], [0.44, 0.94], [0.478, 0.82], [0.5, 0.71], [0.53, 0.6],
  ];
  torso.add(mesh(ribbonOnLoft(torsoLoft, rightLapel, 0.05, 0.001, 0.007), mTrim));
  torso.add(mesh(ribbonOnLoft(torsoLoft, leftLapel, 0.054, 0.006, 0.008), mTrim));

  // 革带：沿腰一圈，带銙与玉带钩
  const beltPath: [number, number][] = [];
  for (let i = 0; i <= 48; i++) beltPath.push([i / 48, 0.205]);
  torso.add(mesh(ribbonOnLoft(torsoLoft, beltPath, 0.064, 0.002, 0.012, { rings: 150 }), mTrim));
  const p = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const plaques: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 12; i++) {
    const u = 0.3 + (i / 12) * 0.4;
    torsoLoft.at(u, 0.205, p);
    torsoLoft.normalAt(u, 0.205, nrm);
    const g = roundedBox(0.036, 0.04, 0.01, 0.004, 2);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), nrm);
    g.applyQuaternion(q);
    g.translate(p.x + nrm.x * 0.016, p.y + nrm.y * 0.016, p.z + nrm.z * 0.016);
    plaques.push(g);
  }
  torso.add(mesh(merge(plaques), mGold));
  torsoLoft.at(0.5, 0.205, p);
  const hook = mesh(merge([
    place(roundedBox(0.062, 0.026, 0.018, 0.008, 3), 0, 0, 0),
    place(sphere(0.014, 14, 10), 0.034, 0.004, 0.006, 0, 0, 0, 1, 1, 1),
    place(sphere(0.009, 12, 8), -0.034, -0.002, 0.004),
  ]), mJade);
  hook.position.set(p.x, p.y, p.z + 0.024);
  torso.add(hook);

  // -------------------------------------------------------------------------
  // 手臂：两段 IK，握扶手
  // -------------------------------------------------------------------------
  const armRef = new THREE.Vector3(0, 1, 0);
  const upperGeo = remapV(
    loftPath(
      [
        { c: new THREE.Vector3(0, 0, -0.07), rx: 0.03, rz: 0.03 },
        { c: new THREE.Vector3(0, 0, -0.03), rx: 0.074, rz: 0.078 },
        { c: new THREE.Vector3(0, 0, 0.04), rx: 0.084, rz: 0.088 },
        { c: new THREE.Vector3(0, 0, 0.16), rx: 0.08, rz: 0.084 },
        { c: new THREE.Vector3(0, 0, EMPEROR.upperArm + 0.01), rx: 0.086, rz: 0.09 },
      ],
      { radial: 28, rings: 16, ref: armRef },
    ).geometry,
    0,
    0.45,
  );
  const foreGeo = remapV(
    loftPath(
      [
        { c: new THREE.Vector3(0, 0, -0.01), rx: 0.086, rz: 0.09 },
        { c: new THREE.Vector3(0, -0.012, 0.09), rx: 0.08, rz: 0.105 },
        { c: new THREE.Vector3(0, -0.045, 0.19), rx: 0.07, rz: 0.13 },
        { c: new THREE.Vector3(0, -0.075, EMPEROR.foreArm + 0.02), rx: 0.058, rz: 0.15 },
      ],
      { radial: 28, rings: 16, ref: armRef },
    ).geometry,
    0.45,
    1,
  );
  const elbowGeo = sphere(0.088, 20, 14);
  interface Arm {
    side: number;
    upper: THREE.Mesh;
    fore: THREE.Mesh;
    elbow: THREE.Mesh;
  }
  const arms: Arm[] = [];
  for (const s of [-1, 1]) {
    const upper = mesh(upperGeo, mSleeve);
    const fore = mesh(foreGeo, mSleeve);
    const elbow = mesh(elbowGeo, mSleeve);
    torso.add(upper, fore, elbow);
    arms.push({ side: s, upper, fore, elbow });
  }
  // 手：握住扶手的拳
  for (const s of [-1, 1]) {
    const parts: THREE.BufferGeometry[] = [place(sphere(0.036, 18, 12), 0, -0.012, -0.022, 0, 0, 0, 1.2, 0.86, 1.0)];
    for (let k = 0; k < 4; k++) parts.push(place(sphere(0.0135, 10, 8), (-0.03 + k * 0.02) * s, 0.014, 0.018));
    parts.push(place(sphere(0.015, 10, 8), -0.044 * s, -0.004, 0.006));
    const hand = mesh(merge(parts), mSkin);
    hand.name = s < 0 ? 'handL' : 'handR';
    root.add(hand);
  }

  // -------------------------------------------------------------------------
  // 下身：纁裳覆膝、蔽膝、胫与翘头履
  // -------------------------------------------------------------------------
  const side = new THREE.Vector3(1, 0, 0);
  const lapTop = (v: number): number => 0.022 + 0.045 * Math.min(v / 0.72, 1);
  const lapZ = (v: number): number => (v < 0.72 ? 0.13 + 0.33 * (v / 0.72) : 0.46 + 0.05 * ((v - 0.72) / 0.28));
  const skirt = mesh(
    gridSurface(
      52,
      40,
      (u, v, out) => {
        const s = (u - 0.5) * 2;
        const as = Math.abs(s);
        const top = Math.min(as / 0.56, 1);
        const hang = Math.max(0, (as - 0.56) / 0.44);
        const wTop = 0.2 + 0.075 * Math.min(v / 0.72, 1);
        const x = Math.sign(s) * (wTop * top + 0.055 * hang);
        let y = lapTop(v) - 0.03 * top * top;
        let z = lapZ(v);
        if (v > 0.72) {
          // 膝前垂下
          const d = (v - 0.72) / 0.28;
          y -= 0.31 * d * (1 - 0.75 * hang);
          z += 0.012 * Math.sin(u * Math.PI * 7) * d;
        }
        y -= 0.3 * hang * (0.92 + 0.08 * Math.sin(v * 14 + s * 3));
        return out.set(x, y, z);
      },
      { closedU: false },
    ),
    mSkirt,
  );
  root.add(skirt);

  const bixiPivot = new THREE.Group();
  bixiPivot.position.set(0, 0.118, 0.15);
  root.add(bixiPivot);
  bixiPivot.add(mesh(
    clothStrip(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, -0.045, 0.15),
        new THREE.Vector3(0, -0.03, 0.3),
        new THREE.Vector3(0, -0.2, 0.36),
        new THREE.Vector3(0, -0.39, 0.37),
      ],
      side,
      [0.15, 0.17, 0.19, 0.2, 0.21],
      12,
    ),
    mBixi,
  ));

  for (const s of [-1, 1]) {
    const knee = new THREE.Vector3(0.19 * s, 0.05, 0.4);
    const ankle = new THREE.Vector3(0.44 * s, -0.36, 0.58);
    root.add(mesh(
      loftPath(
        [
          { c: knee, rx: 0.08, rz: 0.085 },
          { c: knee.clone().lerp(ankle, 0.5), rx: 0.072, rz: 0.078 },
          { c: ankle, rx: 0.06, rz: 0.062 },
        ],
        { radial: 20, rings: 10, ref: new THREE.Vector3(0, 0, 1) },
      ).geometry,
      mSkirt,
    ));
    // 翘头履
    const foot = new THREE.Group();
    foot.position.set(ankle.x, ankle.y - 0.035, ankle.z + 0.01);
    foot.rotation.y = 0.22 * s;
    const shoe = mesh(
      loftPath(
        [
          { c: new THREE.Vector3(0, 0.01, -0.075), rx: 0.04, rz: 0.034 },
          { c: new THREE.Vector3(0, 0.012, -0.02), rx: 0.05, rz: 0.042 },
          { c: new THREE.Vector3(0, 0.008, 0.06), rx: 0.052, rz: 0.036 },
          { c: new THREE.Vector3(0, 0.012, 0.115), rx: 0.04, rz: 0.028 },
          { c: new THREE.Vector3(0, 0.045, 0.14), rx: 0.022, rz: 0.02 },
        ],
        { radial: 20, rings: 14, ref: UP, capStart: true, capEnd: true },
      ).geometry,
      mBoot,
    );
    const sole = mesh(
      loftPath(
        [
          { c: new THREE.Vector3(0, -0.026, -0.078), rx: 0.042, rz: 0.008 },
          { c: new THREE.Vector3(0, -0.026, 0.06), rx: 0.054, rz: 0.008 },
          { c: new THREE.Vector3(0, -0.012, 0.12), rx: 0.04, rz: 0.008 },
        ],
        { radial: 14, rings: 8, ref: UP, sq: 4, capStart: true, capEnd: true },
      ).geometry,
      mSole,
    );
    foot.add(shoe, sole);
    root.add(foot);
  }

  // -------------------------------------------------------------------------
  // 绶与玉玺（左）、玉组佩（右）
  // -------------------------------------------------------------------------
  const shouPivot = new THREE.Group();
  shouPivot.position.set(0.2, 0.115, 0.08);
  root.add(shouPivot);
  shouPivot.add(mesh(
    clothStrip(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.075, -0.075, 0.15),
        new THREE.Vector3(0.125, -0.18, 0.27),
        new THREE.Vector3(0.14, -0.31, 0.31),
      ],
      new THREE.Vector3(0.3, 0, 1),
      [0.07, 0.075, 0.08, 0.085],
      6,
    ),
    mShou,
  ));
  const seal = mesh(
    merge([
      place(roundedBox(0.06, 0.05, 0.06, 0.006, 2), 0, -0.03, 0),
      place(sphere(0.02, 14, 10), 0, 0.008, 0, 0, 0, 0, 1.3, 0.9, 1),
      place(torus(0.012, 0.004, 6, 14), 0, 0.03, 0),
    ]),
    mJade,
  );
  seal.position.set(0.145, -0.36, 0.32);
  seal.rotation.y = 0.4;
  shouPivot.add(seal);

  const pendant = new THREE.Group();
  pendant.position.set(-0.3, 0.1, 0.1);
  root.add(pendant);
  const jadeParts: THREE.BufferGeometry[] = [];
  const cordParts: THREE.BufferGeometry[] = [];
  const arc = (R: number, tube: number, y: number, rot: number): void => {
    jadeParts.push(place(torus(R, tube, 8, 22, Math.PI), 0, y, 0, 0, 0, rot, 1, 1, 0.42));
  };
  arc(0.034, 0.0085, -0.07, 0); // 珩
  arc(0.03, 0.007, -0.15, Math.PI); // 璜
  arc(0.026, 0.0065, -0.215, 0);
  jadeParts.push(place(new THREE.ConeGeometry(0.012, 0.05, 10), 0, -0.275, 0, Math.PI, 0, 0, 1, 1, 0.4)); // 冲牙
  for (const [x, y] of [[-0.022, -0.035], [0.022, -0.035], [-0.018, -0.115], [0.018, -0.115], [0, -0.185], [0, -0.245]] as const) {
    jadeParts.push(place(sphere(0.0075, 10, 8), x, y, 0));
  }
  cordParts.push(place(new THREE.CylinderGeometry(0.0014, 0.0014, 0.3, 5), 0, -0.15, 0));
  pendant.add(mesh(merge(jadeParts), mJade), mesh(merge(cordParts), mThread, false));
  const tuft = mesh(place(new THREE.ConeGeometry(0.013, 0.075, 12), 0, -0.335, 0), mSilk, false);
  pendant.add(tuft);

  // -------------------------------------------------------------------------
  // 每帧：姿态、IK、冕旒、眨眼
  // -------------------------------------------------------------------------
  const S = new THREE.Vector3();
  const T = new THREE.Vector3();
  const E = new THREE.Vector3();
  const n = new THREE.Vector3();
  const pole = new THREE.Vector3();
  const bx = new THREE.Vector3();
  const by = new THREE.Vector3();
  const bz = new THREE.Vector3();
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const d1 = new THREE.Vector3();
  const d2 = new THREE.Vector3();
  const mid = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const down = new THREE.Vector3(0, -1, 0);
  const rnd = mulberry32(97);
  let nextBlink = 2.4;
  let blinkT = -1;

  const orient = (o: THREE.Object3D, dir: THREE.Vector3): void => {
    bz.copy(dir).normalize();
    by.copy(UP).addScaledVector(bz, -UP.dot(bz));
    if (by.lengthSq() < 1e-6) by.set(0, 0, -1);
    by.normalize();
    bx.crossVectors(by, bz);
    m4.makeBasis(bx, by, bz);
    o.quaternion.setFromRotationMatrix(m4);
  };

  const solveArm = (arm: Arm, grip: THREE.Vector3, lean: number): void => {
    // 扶手在 root 坐标系 → 躯干坐标系（躯干绕 x 轴前倾 lean）
    const c = Math.cos(-lean);
    const s = Math.sin(-lean);
    T.set(grip.x, grip.y * c - grip.z * s, grip.y * s + grip.z * c);
    S.set(EMPEROR.shoulderX * arm.side, EMPEROR.shoulderY, EMPEROR.shoulderZ);
    const L1 = EMPEROR.upperArm;
    const L2 = EMPEROR.foreArm;
    n.subVectors(T, S);
    const dist = Math.min(Math.max(n.length(), Math.abs(L1 - L2) + 0.01), L1 + L2 - 0.004);
    n.normalize();
    const a = (L1 * L1 - L2 * L2 + dist * dist) / (2 * dist);
    const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
    // 肘朝外下方
    pole.set(arm.side * 0.42, -1, -0.15);
    pole.addScaledVector(n, -pole.dot(n)).normalize();
    E.copy(S).addScaledVector(n, a).addScaledVector(pole, h);
    arm.upper.position.copy(S);
    orient(arm.upper, bx.subVectors(E, S));
    arm.fore.position.copy(E);
    orient(arm.fore, bx.subVectors(T, E));
    arm.elbow.position.copy(E);
  };

  const apply = (f: FollowFrame, time: number, gripL: THREE.Vector3, gripR: THREE.Vector3, rideTheta = 0): void => {
    const lean = 0.02 + f.torso;
    torso.rotation.x = lean;
    // 人会下意识把头摆正：头相对躯干反向补偿一部分，冕旒照甩不误，脸始终朝着前头
    head.rotation.x = f.head - 0.62 * (rideTheta + lean);
    head.rotation.z = f.roll;
    solveArm(arms[0], gripL, lean);
    solveArm(arms[1], gripR, lean);
    root.children[1].position.copy(gripL);
    root.children[2].position.copy(gripR);

    // 冕旒
    const sway = f.roll * 0.6;
    let k = 0;
    for (let i = 0; i < LIU_COUNT; i++) {
      const a1 = f.beads[i * 2] + sway;
      const a2 = f.beads[i * 2 + 1] + sway;
      const half = liuLen[i] * 0.5;
      pivot.set(liuTop[i * 3], liuTop[i * 3 + 1], liuTop[i * 3 + 2]);
      d1.set(Math.sin(a1) * 0.25, -Math.cos(a1), Math.sin(a1));
      d1.normalize();
      d2.set(Math.sin(a2) * 0.25, -Math.cos(a2), Math.sin(a2));
      d2.normalize();
      mid.copy(pivot).addScaledVector(d1, half);
      const cnt = liuCount[i];
      const per = cnt / 2;
      const r = i < perSide ? 0.0028 : 0.0036;
      for (let b = 0; b < cnt; b++) {
        if (b < per) pos.copy(pivot).addScaledVector(d1, half * ((b + 0.6) / per));
        else pos.copy(mid).addScaledVector(d2, half * ((b - per + 0.6) / per));
        m4.makeScale(r, r, r);
        m4.setPosition(pos);
        beads.setMatrixAt(k++, m4);
      }
      q.setFromUnitVectors(down, d1);
      m4.compose(pivot, q, sc.set(1, half, 1));
      threads.setMatrixAt(i * 2, m4);
      q.setFromUnitVectors(down, d2);
      m4.compose(mid, q, sc.set(1, half, 1));
      threads.setMatrixAt(i * 2 + 1, m4);
    }
    beads.instanceMatrix.needsUpdate = true;
    threads.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < 2; i++) tassels[i].rotation.x = f.tassel * (i === 0 ? 1 : 0.9);
    pendant.rotation.x = f.pendant * 0.8;
    shouPivot.rotation.x = f.shou * 0.6;
    bixiPivot.rotation.x = f.bixi * 0.35;

    // 眨眼
    if (time > nextBlink && blinkT < 0) {
      blinkT = 0;
      nextBlink = time + 2.6 + rnd() * 3.6;
    }
    let lidAngle = -1.15;
    if (blinkT >= 0) {
      blinkT += 1 / 60;
      const t = blinkT / 0.16;
      if (t >= 1) blinkT = -1;
      else lidAngle = -1.15 + 1.27 * Math.sin(Math.PI * Math.min(t * 1.15, 1));
    }
    lids[0].rotation.x = lidAngle;
    lids[1].rotation.x = lidAngle;
  };

  // 扶手在 root 坐标系里的位置（由 RIDE 尺寸推出）
  const gx = RIDE.barHalf;
  const gy = RIDE.barY - EMPEROR.hip[1];
  const gz = RIDE.barZ - EMPEROR.hip[2];
  const gripL = new THREE.Vector3(-gx, gy, gz);
  const gripR = new THREE.Vector3(gx, gy, gz);

  return {
    root,
    torso,
    head,
    gripL,
    gripR,
    apply,
    dispose() {
      for (const o of trash) o.dispose();
    },
  };
}
