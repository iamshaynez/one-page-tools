/**
 * 《始皇帝的摇摇车》MiniMax M4 版 — 喜羊羊儿童摇摇车
 *
 * 劣质塑料：发黄的奶白羊身、合模线、螺丝锈水、掉漆的红色底座、喇叭网、
 * 「喜羊羊」铭牌、「投币」箱和一枚会掉进投币口的硬币；
 * 二十来颗彩色小灯泡跟着儿歌的节拍闪；两条摇弧架在底座的滚轮上。
 */
import * as THREE from 'three';
import { BULB_COLORS, PAL, RIDE, RIDE_SCALE } from './config';
import { type LoftRing, gridSurface, loftPath, merge, place, roundedBox, sphere, torus, tubePath } from './geometry';
import { type FollowFrame, type RideFrame, bulbLevel, bulbModeAt } from './kinematics';

import type { TexSet } from './texkit';
import type { Textures } from './textures';

export interface Ride {
  /** 原点在台基顶面、车体正中 */
  root: THREE.Group;
  /** 绕摇弧圆心俯仰的车身 */
  rocker: THREE.Group;
  /** 投币：硬币掉进投币口 */
  insertCoin(): void;
  apply(ride: RideFrame, follow: FollowFrame, time: number, beat: number, lit: boolean): void;
  dispose(): void;
}

interface Bulb {
  mat: THREE.MeshStandardMaterial;
  color: THREE.Color;
  /** 0 底座 · 1 羊头 · 2 胸口 */
  zone: number;
  big: boolean;
}

const PALETTE = BULB_COLORS.map((c) => new THREE.Color(c));

const ZONE_LIGHT_POS: readonly (readonly [number, number, number])[] = [
  [0, 0.6, 2.6],
  [0, 1.35, 2.7],
  [0, 0.3, 2.3],
];

export function buildRide(tex: Textures): Ride {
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
  const plastic = (color: string, set: TexSet = tex.plasticWear): THREE.MeshStandardMaterial =>
    keep(new THREE.MeshStandardMaterial({
      color, map: set.map, roughnessMap: set.orm, normalMap: set.normal, roughness: 1, metalness: 0,
    }));
  const pbr = (set: TexSet): THREE.MeshPhysicalMaterial =>
    keep(new THREE.MeshPhysicalMaterial({
      map: set.map, roughnessMap: set.orm, normalMap: set.normal, roughness: 1, metalness: 0,
      clearcoat: 0.32, clearcoatRoughness: 0.55,
    }));

  const mBody = pbr(tex.sheepBody);
  const mBase = pbr(tex.rideBase);
  const mCoinBox = pbr(tex.coinBox);
  const mWhite = plastic(PAL.plasticWhite);
  const mRed = plastic(PAL.plasticRed);
  const mYellow = plastic(PAL.plasticYellow);
  const mBlue = plastic(PAL.plasticBlue);
  const mPink = plastic(PAL.plasticPink);
  const mHorn = plastic('#c9a56a');
  const mFace = keep(new THREE.MeshPhysicalMaterial({
    map: tex.sheepFace, roughnessMap: tex.plasticWear.orm, normalMap: tex.plasticWear.normal,
    roughness: 1, metalness: 0, clearcoat: 0.3, clearcoatRoughness: 0.5,
  }));
  const mSteel = keep(new THREE.MeshStandardMaterial({
    color: '#8f8c85', map: tex.plasticWear.map, roughnessMap: tex.plasticWear.orm, roughness: 1, metalness: 0.82,
  }));
  const mRubber = keep(new THREE.MeshStandardMaterial({ color: '#151312', roughness: 0.92 }));
  const mGold = keep(new THREE.MeshStandardMaterial({ color: '#d8aa3a', roughness: 0.3, metalness: 1 }));
  const mChrome = keep(new THREE.MeshStandardMaterial({ color: '#c9c6bd', roughness: 0.22, metalness: 1 }));
  const mDark = keep(new THREE.MeshStandardMaterial({ color: '#0c0a09', roughness: 0.9 }));

  const root = new THREE.Group();
  root.name = 'ride';
  const rocker = new THREE.Group();
  rocker.position.set(0, RIDE.pivotY, 0);
  root.add(rocker);

  const bulbs: Bulb[] = [];
  const bulbGeo = keep(sphere(0.031, 12, 9));
  const addBulb = (parent: THREE.Object3D, x: number, y: number, z: number, colorIdx: number, zone: number, big = false): void => {
    const color = new THREE.Color(BULB_COLORS[colorIdx % BULB_COLORS.length]);
    const mat = keep(new THREE.MeshStandardMaterial({
      color: color.clone().multiplyScalar(0.35), emissive: color, emissiveIntensity: 0.1, roughness: 0.28,
    }));
    const m = new THREE.Mesh(big ? keep(sphere(0.058, 18, 12)) : bulbGeo, mat);
    m.position.set(x, y, z);
    if (big) m.scale.z = 0.45;
    parent.add(m);
    bulbs.push({ mat, color, zone, big });
  };

  // -------------------------------------------------------------------------
  // 底座（不动）
  // -------------------------------------------------------------------------
  const baseLoft = loftPath(
    [
      { c: new THREE.Vector3(0, RIDE.baseH / 2, RIDE.baseZ0), rx: RIDE.baseW / 2 - 0.03, rz: RIDE.baseH / 2 - 0.02 },
      { c: new THREE.Vector3(0, RIDE.baseH / 2, RIDE.baseZ0 + 0.06), rx: RIDE.baseW / 2, rz: RIDE.baseH / 2 },
      { c: new THREE.Vector3(0, RIDE.baseH / 2, RIDE.baseZ1 - 0.06), rx: RIDE.baseW / 2, rz: RIDE.baseH / 2 },
      { c: new THREE.Vector3(0, RIDE.baseH / 2, RIDE.baseZ1), rx: RIDE.baseW / 2 - 0.03, rz: RIDE.baseH / 2 - 0.02 },
    ],
    { radial: 48, rings: 20, ref: new THREE.Vector3(0, 1, 0), sq: 6, capStart: true, capEnd: true },
  );
  root.add(mesh(baseLoft.geometry, mBase));

  // 滚轮
  const rollers: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) rollers.push(place(new THREE.CylinderGeometry(0.045, 0.045, 0.09, 16), sx * RIDE.arcX, 0.35, sz * 0.3, 0, 0, Math.PI / 2));
  }
  root.add(mesh(merge(rollers), mSteel));

  // 投币箱
  const coinBox = mesh(roundedBox(0.3, 0.36, 0.1, 0.022, 3), mCoinBox);
  coinBox.position.set(0.36, 0.25, 1.06);
  root.add(coinBox);
  const slot = RIDE.coinSlot;
  // 投币口里的暗缝（立体一点）
  root.add(mesh(place(roundedBox(0.008, 0.066, 0.004, 0.002, 1), slot[0], slot[1], slot[2] + 0.001), mDark, false));
  // 箱顶的两颗按钮
  const buttonMats: THREE.MeshStandardMaterial[] = [];
  for (const [bx, col] of [[0.3, '#ff3b30'], [0.42, '#35e06a']] as const) {
    const mat = keep(new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.1, roughness: 0.3 }));
    const b = mesh(sphere(0.022, 14, 9), mat, false);
    b.scale.y = 0.55;
    b.position.set(bx, 0.432, 1.06);
    root.add(b);
    buttonMats.push(mat);
  }
  // 硬币
  const coin = mesh(place(new THREE.CylinderGeometry(0.021, 0.021, 0.0032, 20), 0, 0, 0, 0, 0, Math.PI / 2), mGold, false);
  coin.visible = false;
  root.add(coin);

  // 车头灯
  const lamps: THREE.BufferGeometry[] = [];
  for (const lx of [-0.36, -0.1]) {
    lamps.push(place(torus(0.064, 0.012, 8, 24), lx, 0.15, RIDE.baseZ1 + 0.006));
    root.add(mesh(place(new THREE.CylinderGeometry(0.058, 0.058, 0.02, 20), lx, 0.15, RIDE.baseZ1 + 0.002, Math.PI / 2, 0, 0), mDark, false));
  }
  root.add(mesh(merge(lamps), mChrome));
  addBulb(root, -0.36, 0.15, RIDE.baseZ1 + 0.012, 7, 0, true);
  addBulb(root, -0.1, 0.15, RIDE.baseZ1 + 0.012, 7, 0, true);

  // 底座上的彩灯：前沿一排、前脸一排
  for (let i = 0; i < 6; i++) addBulb(root, -0.4 + i * 0.16, RIDE.baseH + 0.012, 0.96, i, 0);
  for (let i = 0; i < 3; i++) addBulb(root, -0.42 + i * 0.18, 0.255, RIDE.baseZ1 + 0.012, i + 3, 0);
  // 底座两肩
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 3; i++) addBulb(root, sx * (RIDE.baseW / 2 - 0.03), RIDE.baseH + 0.008, 0.25 + i * 0.27, i + (sx > 0 ? 4 : 1), 0);
  }

  // 电源线：从车尾拖下台基，蛇一样爬过殿砖（按世界尺寸写，再折回车的缩放坐标）
  const inv = 1 / RIDE_SCALE;
  const cablePts = [
    [0.3, 0.08, RIDE.baseZ0 + 0.02],
    [0.36, 0.03, -1.3],
    [0.3, 0.022, -2.4],
    [0.42, 0.022, -3.5],
    [0.44, -0.1, -3.72],
    [0.5, -0.26, -4.12],
    [0.56, -0.455, -4.55],
    [0.9, -0.462, -6.2],
    [1.9, -0.462, -8.6],
    [3.2, -0.462, -10.8],
    [4.6, -0.462, -12.2],
  ].map(([x, y, z], i) => (i === 0 ? new THREE.Vector3(x, y, z) : new THREE.Vector3(x, y, z).multiplyScalar(inv)));
  root.add(mesh(tubePath(cablePts, 0.013 * inv, 7, 140), mRubber));

  // -------------------------------------------------------------------------
  // 车身（随摇弧俯仰）
  // -------------------------------------------------------------------------
  const py = RIDE.pivotY;
  // 摇弧
  const arcs: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 14; i++) {
      const a = -RIDE.arcHalfAngle + (i / 14) * RIDE.arcHalfAngle * 2;
      pts.push(new THREE.Vector3(sx * RIDE.arcX, -RIDE.arcR * Math.cos(a), RIDE.arcR * Math.sin(a)));
    }
    arcs.push(tubePath(pts, RIDE.arcTube, 10, 60));
    // 弧与车身之间的支腿
    for (const a of [-0.42, 0.42]) {
      arcs.push(place(
        roundedBox(0.05, 0.3, 0.07, 0.012, 1),
        sx * 0.37, -RIDE.arcR * Math.cos(a) + 0.14, RIDE.arcR * Math.sin(a) * 0.92,
        a * 0.9, 0, sx * 0.25,
      ));
    }
  }
  rocker.add(mesh(merge(arcs), mSteel));

  // 羊身
  const bodyRings: LoftRing[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = -0.985 + (i / 10) * 1.97;
    const k = Math.sqrt(1 - t * t);
    bodyRings.push({
      c: new THREE.Vector3(RIDE.bodyC[0], RIDE.bodyC[1] - py, RIDE.bodyC[2] + t * RIDE.bodyR[2]),
      rx: RIDE.bodyR[0] * k,
      rz: RIDE.bodyR[1] * k,
    });
  }
  const body = loftPath(bodyRings, { radial: 56, rings: 40, ref: new THREE.Vector3(0, 1, 0) });
  rocker.add(mesh(body.geometry, mBody));
  // 尾巴
  const tail = mesh(sphere(0.085, 16, 12), mWhite);
  tail.position.set(0, RIDE.bodyC[1] - py + 0.06, RIDE.bodyC[2] - RIDE.bodyR[2] + 0.01);
  rocker.add(tail);

  // 鞍座与靠背
  const seat = mesh(roundedBox(0.38, 0.06, 0.46, 0.026, 3), mBlue);
  seat.position.set(0, RIDE.seatY - py - 0.03, RIDE.seatZ);
  rocker.add(seat);
  const back = mesh(roundedBox(0.36, 0.27, 0.06, 0.028, 3), mRed);
  back.position.set(0, RIDE.seatY - py + 0.11, RIDE.seatZ - 0.25);
  back.rotation.x = -0.2;
  rocker.add(back);

  // 脚踏
  for (const sx of [-1, 1]) {
    const rest = mesh(roundedBox(0.17, 0.03, 0.26, 0.012, 2), mYellow);
    rest.position.set(sx * RIDE.footX, RIDE.footY - py - 0.015, RIDE.footZ + 0.02);
    const arm = mesh(roundedBox(0.14, 0.028, 0.07, 0.01, 1), mYellow);
    arm.position.set(sx * (RIDE.footX - 0.11), RIDE.footY - py - 0.02, RIDE.footZ - 0.02);
    rocker.add(rest, arm);
    addBulb(rocker, sx * RIDE.footX, RIDE.footY - py - 0.012, RIDE.footZ + 0.155, sx > 0 ? 5 : 6, 2);
  }

  // 项圈与铃铛
  const neckDir = new THREE.Vector3(0, 0.5, 0.87).normalize();
  const collar = mesh(torus(0.2, 0.034, 10, 36), mBlue);
  collar.position.set(0, -0.29, 0.45);
  collar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), neckDir);
  rocker.add(collar);
  const bellPivot = new THREE.Group();
  bellPivot.position.set(0, -0.5, 0.585);
  rocker.add(bellPivot);
  const bell = mesh(
    merge([
      sphere(0.058, 20, 14),
      place(new THREE.CylinderGeometry(0.014, 0.02, 0.03, 12), 0, 0.062, 0),
      place(roundedBox(0.07, 0.008, 0.03, 0.003, 1), 0, -0.03, 0.045),
    ]),
    mGold,
  );
  bell.position.y = -0.07;
  bellPivot.add(bell);

  // 羊头：整组微微抬头，看着镜头
  const hc = new THREE.Vector3(RIDE.headC[0], RIDE.headC[1] - py, RIDE.headC[2]);
  const hs = 0.94; // 头略小一点
  const headG = new THREE.Group();
  headG.position.copy(hc);
  headG.rotation.x = -0.2;
  rocker.add(headG);
  const headGeo = gridSurface(72, 48, (u, v, out) => {
    const a = (u - 0.5) * Math.PI * 2;
    const e = (v - 0.5) * Math.PI;
    const ce = Math.cos(e);
    const dx = ce * Math.sin(a);
    const dy = Math.sin(e);
    const dz = ce * Math.cos(a);
    const r = hs / Math.sqrt((dx / 0.3) ** 2 + (dy / 0.27) ** 2 + (dz / 0.285) ** 2);
    // 口鼻部鼓出来
    const muzzle = 0.05 * Math.exp(-((a / 0.55) ** 2 + ((e + 0.3) / 0.3) ** 2));
    const rr = r + muzzle;
    out.set(dx * rr, dy * rr * 0.9, dz * rr);
  });
  headG.add(mesh(headGeo, mFace));

  // 头顶的卷毛
  const lumps: [number, number, number, number][] = [
    [0, 0.25, 0.06, 0.115], [-0.13, 0.22, 0.03, 0.1], [0.13, 0.22, 0.03, 0.1], [0, 0.2, -0.1, 0.105],
    [-0.1, 0.17, -0.12, 0.09], [0.1, 0.17, -0.12, 0.09], [-0.2, 0.14, -0.02, 0.085], [0.2, 0.14, -0.02, 0.085],
    [0, 0.17, 0.17, 0.085], [-0.1, 0.2, 0.13, 0.075], [0.1, 0.2, 0.13, 0.075],
  ];
  const mWool = plastic('#bdb6a2');
  headG.add(mesh(merge(lumps.map(([x, y, z, r]) => place(sphere(r * hs, 18, 12), x * hs, y * hs, z * hs))), mWool));
  for (const [x, y, z, ci] of [[-0.06, 0.34, 0.1, 0], [0.06, 0.34, 0.1, 3], [-0.18, 0.27, 0.06, 2], [0.18, 0.27, 0.06, 1]] as const) {
    addBulb(headG, x * hs, y * hs, z * hs, ci, 1);
  }

  // 弯角
  for (const sx of [-1, 1]) {
    const rings: LoftRing[] = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      const ang = t * 4.4;
      const rad = 0.078 * (1 - 0.4 * t);
      rings.push({
        c: new THREE.Vector3(
          sx * (0.255 + 0.035 * t) * hs,
          (0.1 + Math.cos(ang) * rad - 0.03 * t) * hs,
          -(0.03 + Math.sin(ang) * rad) * hs,
        ),
        rx: 0.04 * hs * (1 - 0.78 * t),
        rz: 0.034 * hs * (1 - 0.78 * t),
      });
    }
    headG.add(mesh(loftPath(rings, { radial: 12, rings: 26, ref: new THREE.Vector3(sx, 0, 0), capEnd: true }).geometry, mHorn));
  }

  // 耳朵：会跟着晃
  const ears: THREE.Group[] = [];
  for (const sx of [-1, 1]) {
    const g = new THREE.Group();
    g.position.set(sx * 0.265 * hs, 0.03 * hs, -0.03 * hs);
    const outer = mesh(sphere(1, 18, 12), mWhite);
    outer.scale.set(0.115, 0.032, 0.066);
    outer.position.set(sx * 0.105, 0, 0);
    const inner = mesh(sphere(1, 16, 10), mPink, false);
    inner.scale.set(0.09, 0.014, 0.046);
    inner.position.set(sx * 0.11, -0.02, 0.014);
    g.add(outer, inner);
    g.rotation.z = -0.42 * sx;
    headG.add(g);
    ears.push(g);
  }

  // 扶手
  rocker.add(mesh(
    tubePath(
      [
        new THREE.Vector3(-0.29, -0.25, RIDE.barZ),
        new THREE.Vector3(-0.29, RIDE.barY - py - 0.1, RIDE.barZ),
        new THREE.Vector3(-0.285, RIDE.barY - py - 0.015, RIDE.barZ),
        new THREE.Vector3(-0.25, RIDE.barY - py, RIDE.barZ),
        new THREE.Vector3(0.25, RIDE.barY - py, RIDE.barZ),
        new THREE.Vector3(0.285, RIDE.barY - py - 0.015, RIDE.barZ),
        new THREE.Vector3(0.29, RIDE.barY - py - 0.1, RIDE.barZ),
        new THREE.Vector3(0.29, -0.25, RIDE.barZ),
      ],
      0.017,
      10,
      90,
    ),
    mYellow,
  ));
  const grips: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    grips.push(place(new THREE.CylinderGeometry(0.024, 0.024, 0.12, 14), sx * 0.2, RIDE.barY - py, RIDE.barZ, 0, 0, Math.PI / 2));
  }
  rocker.add(mesh(merge(grips), mRed));

  // 胸口的彩灯
  {
    const p = new THREE.Vector3();
    const n = new THREE.Vector3();
    const spots: [number, number, number][] = [[0.3, 0.9, 4], [0.7, 0.9, 5], [0.2, 0.76, 1], [0.8, 0.76, 6]];
    for (const [u, v, ci] of spots) {
      body.at(u, v, p);
      body.normalAt(u, v, n);
      addBulb(rocker, p.x + n.x * 0.014, p.y + n.y * 0.014, p.z + n.z * 0.014, ci, 2);
    }
  }

  // 三盏点光源：把彩灯的颜色洒到殿里
  const zoneLights: THREE.PointLight[] = [];
  for (const [x, y, z] of ZONE_LIGHT_POS) {
    const l = new THREE.PointLight('#ffffff', 0, 8, 2);
    l.position.set(x, y, z);
    root.add(l);
    zoneLights.push(l);
  }

  // -------------------------------------------------------------------------
  // 每帧
  // -------------------------------------------------------------------------
  let coinT = -1;
  const bulbCount = bulbs.length;

  const apply = (ride: RideFrame, follow: FollowFrame, time: number, beat: number, lit: boolean): void => {
    rocker.rotation.x = ride.theta;
    rocker.rotation.y = ride.yaw;
    rocker.position.y = RIDE.pivotY + ride.bounce;

    const mode = lit ? bulbModeAt(time) : 'wave';
    const gain = lit ? 1 : 0.26;
    for (let i = 0; i < bulbCount; i++) {
      const b = bulbs[i];
      let level = bulbLevel(mode, i, bulbCount, beat, time) * gain;
      if (b.big) {
        // 车头灯：两盏对闪
        const on = lit ? (Math.floor(beat) + (i % 2)) % 2 === 0 : true;
        level = on ? (lit ? 0.3 : 0.14) : 0.03;
      }
      b.mat.emissiveIntensity = 0.08 + level * 3.8;
    }
    // 三盏点光源各自跟着节拍换色，把彩灯的颜色泼到殿里
    const nCol = BULB_COLORS.length;
    const step = ((Math.floor(beat * 0.25) % nCol) + nCol) % nCol;
    for (let z = 0; z < 3; z++) {
      const l = zoneLights[z];
      const lv = bulbLevel(mode, z * 5 + 1, bulbCount, beat, time) * gain;
      l.color.copy(PALETTE[(step + z * 3) % nCol]);
      l.intensity = (lit ? (z === 0 ? 6 : 4) : 1) * (0.35 + 0.65 * lv);
    }

    // 箱顶按钮对闪
    const flash = lit ? (Math.floor(beat * 2) % 2 === 0 ? 2.4 : 0.15) : 0.2;
    buttonMats[0].emissiveIntensity = flash;
    buttonMats[1].emissiveIntensity = lit ? 2.55 - flash : 0.2;

    ears[0].rotation.z = 0.42 + follow.earL;
    ears[1].rotation.z = -0.42 + follow.earR;
    bellPivot.rotation.x = follow.bell * 0.7;

    // 硬币：升起 → 落下 → 挤进投币口 → 吞没
    if (coinT >= 0) {
      coinT += 1 / 60;
      const t = coinT;
      const sx = slot[0];
      const sy = slot[1];
      const sz = slot[2];
      if (t < 0.32) {
        const k = t / 0.32;
        coin.position.set(sx, sy + 0.2 * (1 - k * k), sz + 0.016);
        coin.rotation.y = (1 - k) * 5.2;
        coin.scale.set(1, 1, 1);
      } else if (t < 0.5) {
        const k = (t - 0.32) / 0.18;
        coin.position.set(sx, sy, sz + 0.016 - 0.014 * k);
        coin.rotation.y = 0;
        // 挤进去时压扁一下
        coin.scale.set(1, 1 - 0.12 * Math.sin(k * Math.PI), 1 + 0.25 * Math.sin(k * Math.PI));
      } else if (t < 0.78) {
        const k = (t - 0.5) / 0.28;
        coin.position.set(sx, sy - 0.09 * k * k, sz + 0.002);
        coin.scale.set(1, 1, 1);
      } else {
        coinT = -1;
        coin.visible = false;
      }
      // 投币箱被撞得抖一下
      const bump = t > 0.32 && t < 0.7 ? Math.sin(((t - 0.32) / 0.38) * Math.PI) : 0;
      coinBox.scale.set(1 + 0.03 * bump, 1 - 0.04 * bump, 1 + 0.03 * bump);
    }
  };


  return {
    root,
    rocker,
    insertCoin() {
      coinT = 0;
      coin.visible = true;
    },
    apply,
    dispose() {
      for (const o of trash) o.dispose();
    },
  };
}
