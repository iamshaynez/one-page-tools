// 秦始皇：雕出来的脸、玄色冕服、十二旒冕冠、玉组佩、太阿剑。
// 全部运行时几何 + 程序化贴图，每个关节都是动画钩子。
import * as THREE from 'three';
import { makeRobeBrocade, makeSkin } from './textures';
import { Spring1, clamp, noise1, smoothstep, TAU } from './util';

// ---------------------------------------------------------------- 头部雕作
interface Bump { dir: THREE.Vector3; sigma: number; amp: number; }

/** 在球面上按「方向 × 高斯衰减」堆出/凿出形体 */
function sculptSphere(geo: THREE.BufferGeometry, bumps: Bump[], radialScale?: THREE.Vector3): THREE.BufferGeometry {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const dir = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    dir.copy(v).normalize();
    let disp = 0;
    for (const b of bumps) {
      const cosAng = clamp(dir.dot(b.dir), -1, 1);
      const ang = Math.acos(cosAng);
      disp += b.amp * Math.exp(-(ang * ang) / (b.sigma * b.sigma));
    }
    v.addScaledVector(dir, disp);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  if (radialScale) geo.scale(radialScale.x, radialScale.y, radialScale.z);
  geo.computeVertexNormals();
  return geo;
}

const dirOf = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).normalize();

export interface EmperorOptions {
  /** 手把相对鞍座的 (y, z)，用来对准双臂 */
  handleY: number;
  handleZ: number;
}

export interface Emperor {
  root: THREE.Group;
  /** 每帧更新：rideSwing 是车身当前前后摇角（弧度） */
  update(dt: number, t: number, rideSwing: number, amplitude: number): void;
  dispose(): void;
}

export function createEmperor(opts: EmperorOptions): Emperor {
  const disposables: Array<{ dispose(): void }> = [];
  const track = <T extends { dispose(): void }>(x: T): T => { disposables.push(x); return x; };

  // ---------- 材质 ----------
  const skinMap = track(makeSkin(7));
  const skinMat = track(new THREE.MeshPhysicalMaterial({
    map: skinMap, color: 0xf2d3bd, roughness: 0.52, sheen: 0.35, sheenColor: 0xffd9c2,
    clearcoat: 0.08, clearcoatRoughness: 0.5,
  }));
  const robeMaps = makeRobeBrocade(21);
  const robeMat = track(new THREE.MeshPhysicalMaterial({
    map: track(robeMaps.body), color: 0xcfc0b4, roughness: 0.48, sheen: 0.7, sheenColor: 0x8a6a48,
    sheenRoughness: 0.55, clearcoat: 0.04, clearcoatRoughness: 0.6,
  }));
  const trimMat = track(new THREE.MeshPhysicalMaterial({
    map: track(robeMaps.trim), roughness: 0.38, sheen: 0.8, sheenColor: 0x8a5a3a,
  }));
  const lacquerMat = track(new THREE.MeshPhysicalMaterial({
    color: 0x16100e, roughness: 0.22, clearcoat: 0.9, clearcoatRoughness: 0.18,
  }));
  const goldMat = track(new THREE.MeshStandardMaterial({ color: 0xc9a35a, metalness: 1, roughness: 0.3 }));
  const bronzeMat = track(new THREE.MeshStandardMaterial({ color: 0x8a7a52, metalness: 1, roughness: 0.45 }));
  const jadeMat = track(new THREE.MeshPhysicalMaterial({
    color: 0x5f8f6e, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.12, sheen: 0.5, sheenColor: 0xbfe8cc,
  }));
  const hairMat = track(new THREE.MeshStandardMaterial({ color: 0x120d0a, roughness: 0.55 }));
  const eyeWhiteMat = track(new THREE.MeshPhysicalMaterial({ color: 0xe9e2d4, roughness: 0.25, clearcoat: 0.6 }));
  const irisMat = track(new THREE.MeshStandardMaterial({ color: 0x4a2c1a, roughness: 0.2 }));
  const pupilMat = track(new THREE.MeshStandardMaterial({ color: 0x0a0806, roughness: 0.3 }));
  const lipMat = track(new THREE.MeshPhysicalMaterial({ color: 0x9c5a4e, roughness: 0.35, clearcoat: 0.3 }));
  const darkMat = track(new THREE.MeshStandardMaterial({ color: 0x241210, roughness: 0.7 }));

  const root = new THREE.Group();

  // ---------------------------------------------------------------- 头
  const headGroup = new THREE.Group();
  headGroup.position.y = 1.27; // 颈上
  root.add(headGroup);

  // 脸：球雕。眼窝、眉弓、颧、颌、枕——有骨相才有王气。
  const faceGeo = track(new THREE.SphereGeometry(0.115, 64, 56));
  sculptSphere(faceGeo, [
    { dir: dirOf(0.55, 0.28, 0.79), sigma: 0.24, amp: 0.006 },  // 左眉弓
    { dir: dirOf(-0.55, 0.28, 0.79), sigma: 0.24, amp: 0.006 }, // 右眉弓
    { dir: dirOf(0.42, 0.1, 0.9), sigma: 0.2, amp: -0.009 },    // 左眼窝
    { dir: dirOf(-0.42, 0.1, 0.9), sigma: 0.2, amp: -0.009 },   // 右眼窝
    { dir: dirOf(0, 0.16, 1), sigma: 0.16, amp: 0.004 },        // 鼻梁根
    { dir: dirOf(0.72, -0.05, 0.7), sigma: 0.3, amp: 0.007 },   // 左颧
    { dir: dirOf(-0.72, -0.05, 0.7), sigma: 0.3, amp: 0.007 },  // 右颧
    { dir: dirOf(0, -0.78, 0.62), sigma: 0.3, amp: 0.011 },     // 下巴前伸
    { dir: dirOf(0.66, -0.62, 0.42), sigma: 0.26, amp: 0.006 }, // 左下颌
    { dir: dirOf(-0.66, -0.62, 0.42), sigma: 0.26, amp: 0.006 },
    { dir: dirOf(0.95, 0.1, 0.1), sigma: 0.4, amp: -0.006 },    // 鬓角收窄
    { dir: dirOf(-0.95, 0.1, 0.1), sigma: 0.4, amp: -0.006 },
    { dir: dirOf(0, 0.3, -0.95), sigma: 0.55, amp: 0.012 },     // 枕骨饱满
    { dir: dirOf(0, -0.2, 0.97), sigma: 0.34, amp: 0.004 },     // 人中区微鼓
  ], new THREE.Vector3(0.94, 1.08, 1.02));
  const face = new THREE.Mesh(faceGeo, skinMat);
  face.castShadow = true;
  headGroup.add(face);

  // 发：后倾的颅顶黑壳（不盖脸），上缘藏进冠圈
  const hairGeo = track(new THREE.SphereGeometry(0.119, 32, 24, 0, TAU, 0, Math.PI * 0.5));
  hairGeo.scale(1.0, 1.14, 1.06);
  const hair = new THREE.Mesh(hairGeo, hairMat);
  hair.position.set(0, 0.006, -0.012);
  hair.rotation.x = -0.5; // 前缘抬到额上，露出五官
  headGroup.add(hair);

  // 鼻：椭球雕出鼻头、鼻翼，钉在脸上
  const noseGeo = track(new THREE.SphereGeometry(1, 28, 22));
  sculptSphere(noseGeo, [
    { dir: dirOf(0, -0.25, 1), sigma: 0.5, amp: 0.16 },   // 鼻头
    { dir: dirOf(0.85, -0.45, 0.4), sigma: 0.5, amp: 0.12 }, // 左翼
    { dir: dirOf(-0.85, -0.45, 0.4), sigma: 0.5, amp: 0.12 },
    { dir: dirOf(0, 0.9, 0.35), sigma: 0.7, amp: -0.07 },  // 梁窄
  ]);
  noseGeo.scale(0.03, 0.052, 0.04);
  const nose = new THREE.Mesh(noseGeo, skinMat);
  nose.position.set(0, -0.006, 0.103);
  nose.rotation.x = -0.12;
  headGroup.add(nose);
  // 鼻孔：两粒暗点
  const nostrilGeo = track(new THREE.SphereGeometry(0.006, 8, 8));
  for (const sx of [-1, 1]) {
    const n = new THREE.Mesh(nostrilGeo, darkMat);
    n.position.set(sx * 0.013, -0.028, 0.124);
    n.scale.set(1, 0.6, 0.7);
    headGroup.add(n);
  }

  // 眼：眼白 + 虹膜 + 瞳 + 上睑下睑 + 眉
  const eyeBallGeo = track(new THREE.SphereGeometry(0.0175, 24, 18));
  const irisGeo = track(new THREE.SphereGeometry(0.0096, 16, 12));
  const pupilGeo = track(new THREE.SphereGeometry(0.005, 12, 10));
  const upperLidGeo = track(new THREE.SphereGeometry(0.0195, 20, 14, 0, TAU, 0, Math.PI * 0.52));
  const lowerLidGeo = track(new THREE.SphereGeometry(0.0178, 16, 10, 0, TAU, Math.PI * 0.55, Math.PI * 0.4));
  const browCurve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-0.02, 0, 0),
    new THREE.Vector3(0, 0.006, -0.002),
    new THREE.Vector3(0.021, 0.001, -0.001),
  );
  const browGeo = track(new THREE.TubeGeometry(browCurve, 12, 0.0052, 8));
  for (const sx of [-1, 1]) {
    const ball = new THREE.Mesh(eyeBallGeo, eyeWhiteMat);
    ball.position.set(sx * 0.041, 0.028, 0.087);
    headGroup.add(ball);
    const iris = new THREE.Mesh(irisGeo, irisMat);
    iris.position.set(0, 0, 0.0125);
    ball.add(iris);
    const pupil = new THREE.Mesh(pupilGeo, pupilMat);
    pupil.position.set(0, 0, 0.0148);
    ball.add(pupil);
    // 上睑：半壳，压低显威仪（半眯）
    const lid = new THREE.Mesh(upperLidGeo, skinMat);
    lid.position.set(sx * 0.041, 0.031, 0.086);
    lid.rotation.x = 0.5;
    lid.scale.set(1.05, 0.85, 1);
    headGroup.add(lid);
    const lowLid = new THREE.Mesh(lowerLidGeo, skinMat);
    lowLid.position.set(sx * 0.041, 0.025, 0.086);
    lowLid.rotation.x = -0.15;
    headGroup.add(lowLid);
    const brow = new THREE.Mesh(browGeo, hairMat);
    brow.position.set(sx * 0.042, 0.058, 0.094);
    brow.scale.x = sx;
    brow.rotation.z = sx * -0.16;
    headGroup.add(brow);
  }

  // 唇：上下两段弧 + 唇缝
  const upperLipGeo = track(new THREE.TorusGeometry(0.03, 0.0105, 10, 24, Math.PI * 1.05));
  const lowerLipGeo = track(new THREE.TorusGeometry(0.03, 0.0125, 10, 24, Math.PI * 1.05));
  const seamGeo = track(new THREE.TorusGeometry(0.03, 0.0035, 8, 24, Math.PI * 1.0));
  const upperLip = new THREE.Mesh(upperLipGeo, skinMat);
  upperLip.position.set(0, -0.0405, 0.0965);
  upperLip.rotation.set(Math.PI / 2 + 0.28, 0, Math.PI * 0.975);
  upperLip.scale.set(1, 0.62, 0.85);
  headGroup.add(upperLip);
  const lowerLip = new THREE.Mesh(lowerLipGeo, lipMat);
  lowerLip.position.set(0, -0.056, 0.0985);
  lowerLip.rotation.set(Math.PI / 2 + 0.24, 0, Math.PI * 0.975);
  lowerLip.scale.set(0.96, 0.7, 0.9);
  headGroup.add(lowerLip);
  const seam = new THREE.Mesh(seamGeo, darkMat);
  seam.position.set(0, -0.047, 0.0975);
  seam.rotation.set(Math.PI / 2 + 0.26, 0, Math.PI * 0.975);
  seam.scale.set(1, 0.4, 0.75);
  headGroup.add(seam);

  // 八字胡：两撇下弯再挑头的管，尾端接小锥
  for (const sx of [-1, 1]) {
    const mustacheCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.008, -0.034, 0.106),
      new THREE.Vector3(sx * 0.03, -0.045, 0.099),
      new THREE.Vector3(sx * 0.052, -0.058, 0.082),
      new THREE.Vector3(sx * 0.058, -0.07, 0.064),
    ]);
    const stache = new THREE.Mesh(track(new THREE.TubeGeometry(mustacheCurve, 16, 0.0085, 8)), hairMat);
    headGroup.add(stache);
    const tip = new THREE.Mesh(track(new THREE.ConeGeometry(0.009, 0.028, 10)), hairMat);
    tip.position.set(sx * 0.059, -0.078, 0.058);
    tip.rotation.set(-0.9, 0, sx * 0.5);
    headGroup.add(tip);
  }
  // 颏下长髯：小纺锤垂须 + 颌线络腮
  const beardGeo = track(new THREE.LatheGeometry(
    [new THREE.Vector2(0.0001, 0), new THREE.Vector2(0.017, -0.03), new THREE.Vector2(0.012, -0.07), new THREE.Vector2(0.004, -0.105), new THREE.Vector2(0.0008, -0.12)],
    18,
  ));
  const beard = new THREE.Mesh(beardGeo, hairMat);
  beard.position.set(0, -0.062, 0.075);
  beard.rotation.x = 0.5;
  headGroup.add(beard);
  const jawArcGeo = track(new THREE.TorusGeometry(0.083, 0.007, 8, 28, Math.PI * 0.62));
  const jawArc = new THREE.Mesh(jawArcGeo, hairMat);
  jawArc.position.set(0, -0.02, 0.03);
  jawArc.rotation.set(Math.PI / 2 - 0.42, 0, Math.PI * 0.68);
  headGroup.add(jawArc);

  // 耳：壳 + 耳孔暗点
  const earGeo = track(new THREE.SphereGeometry(0.02, 16, 14));
  earGeo.scale(0.55, 1.15, 0.5);
  const earHoleGeo = track(new THREE.SphereGeometry(0.008, 8, 8));
  earHoleGeo.scale(0.5, 1, 0.5);
  for (const sx of [-1, 1]) {
    const ear = new THREE.Mesh(earGeo, skinMat);
    ear.position.set(sx * 0.109, 0.008, 0.008);
    ear.rotation.z = sx * -0.1;
    headGroup.add(ear);
    const hole = new THREE.Mesh(earHoleGeo, darkMat);
    hole.position.set(sx * 0.112, 0.006, 0.012);
    headGroup.add(hole);
  }

  // ---------------------------------------------------------------- 冕冠
  const crown = new THREE.Group();
  crown.position.y = 0.115;
  headGroup.add(crown);
  // 冠圈
  const railGeo = track(new THREE.CylinderGeometry(0.117, 0.121, 0.05, 32, 1, true));
  const rail = new THREE.Mesh(railGeo, lacquerMat);
  crown.add(rail);
  const railRimGeo = track(new THREE.TorusGeometry(0.119, 0.006, 8, 32));
  const railRim = new THREE.Mesh(railRimGeo, lacquerMat);
  railRim.rotation.x = Math.PI / 2;
  railRim.position.y = -0.024;
  crown.add(railRim);
  // 延板：微曲的黑漆板，前低后高，金缘
  const boardGeo = track(new THREE.CylinderGeometry(0.168, 0.168, 0.016, 40, 1, true, Math.PI * 0.62, Math.PI * 0.76));
  const board = new THREE.Mesh(boardGeo, lacquerMat);
  board.rotation.z = Math.PI / 2;
  board.rotation.y = Math.PI; // 开口朝后包住头
  board.position.y = 0.052;
  board.scale.y = 0.55;
  crown.add(board);
  const boardEdgeGeo = track(new THREE.TorusGeometry(0.168, 0.008, 6, 40, Math.PI * 0.76));
  for (const sy of [-0.007, 0.007]) {
    const edge = new THREE.Mesh(boardEdgeGeo, goldMat);
    edge.rotation.z = Math.PI / 2;
    edge.rotation.y = Math.PI;
    edge.position.y = 0.052 + sy;
    edge.scale.y = 0.55;
    crown.add(edge);
  }
  // 玉笄横穿
  const pinGeo = track(new THREE.CylinderGeometry(0.006, 0.006, 0.3, 12));
  const pin = new THREE.Mesh(pinGeo, bronzeMat);
  pin.rotation.z = Math.PI / 2;
  pin.position.y = 0.038;
  crown.add(pin);
  const pinKnobGeo = track(new THREE.SphereGeometry(0.013, 12, 10));
  const pinKnob = new THREE.Mesh(pinKnobGeo, jadeMat);
  pinKnob.position.set(-0.152, 0.038, 0);
  crown.add(pinKnob);

  // 旒：前后各一排五彩珠串，每串独立摆动
  const beadGeo = track(new THREE.SphereGeometry(0.0072, 10, 8));
  const beadColors = [0xc73a3a, 0xd6a856, 0x4a7d5e, 0xd8cdb4, 0x2a3140];
  const beadMats = beadColors.map((c) => track(new THREE.MeshStandardMaterial({ color: c, roughness: 0.3 })));
  const tasselStrings: Array<{ g: THREE.Group; phase: number; base: number }> = [];
  const N_STRINGS = 9;
  for (const front of [true, false]) {
    for (let i = 0; i < N_STRINGS; i++) {
      const frac = (i / (N_STRINGS - 1) - 0.5) * 2; // -1..1
      const ang = frac * Math.PI * 0.36; // 沿延板前缘展开
      const g = new THREE.Group();
      const x = Math.sin(ang) * 0.148;
      const zEdge = front ? Math.cos(ang) * 0.148 : -Math.cos(ang) * 0.148;
      g.position.set(x, 0.046, zEdge);
      crown.add(g);
      const nBeads = front ? 6 : 6;
      for (let b = 0; b < nBeads; b++) {
        const bead = new THREE.Mesh(beadGeo, beadMats[(i + b) % beadMats.length]);
        bead.position.y = -0.012 - b * 0.0165;
        bead.scale.y = 0.78;
        g.add(bead);
      }
      tasselStrings.push({ g, phase: Math.abs(ang) * 3 + (front ? 0 : Math.PI / 2), base: front ? 0.12 : -0.12 });
    }
  }
  // 充耳：黄玉丸垂在耳旁（「不闻妄语」）
  for (const sx of [-1, 1]) {
    const wadString = new THREE.Group();
    wadString.position.set(sx * 0.118, 0.02, 0);
    crown.add(wadString);
    const wad = new THREE.Mesh(track(new THREE.CylinderGeometry(0.008, 0.008, 0.026, 10)), jadeMat);
    wad.position.y = -0.085;
    wadString.add(wad);
    tasselStrings.push({ g: wadString, phase: sx * 2, base: 0.05 });
  }

  // ---------------------------------------------------------------- 躯干与冕服
  const torso = new THREE.Group(); // 髋部枢轴：前仰后合从这里转
  torso.position.y = 0.52;
  root.add(torso);

  // 上衣：肩到髋的玄衣，微微含胸
  const robeGeo = track(new THREE.LatheGeometry([
    new THREE.Vector2(0.062, 0.62),
    new THREE.Vector2(0.13, 0.58),
    new THREE.Vector2(0.155, 0.44),
    new THREE.Vector2(0.16, 0.3),
    new THREE.Vector2(0.15, 0.16),
    new THREE.Vector2(0.148, 0.02),
  ], 28));
  const robe = new THREE.Mesh(robeGeo, robeMat);
  robe.castShadow = true;
  torso.add(robe);
  // 下裳：纁色（浅绛红）裙裾罩住大腿，外摆盖过羊背
  const skirtGeo = track(new THREE.LatheGeometry([
    new THREE.Vector2(0.148, 0.02),
    new THREE.Vector2(0.21, -0.1),
    new THREE.Vector2(0.27, -0.22),
    new THREE.Vector2(0.3, -0.3),
  ], 28));
  const skirt = new THREE.Mesh(skirtGeo, trimMat);
  skirt.castShadow = true;
  torso.add(skirt);
  const skirtHem = new THREE.Mesh(track(new THREE.TorusGeometry(0.298, 0.014, 8, 28)), trimMat);
  skirtHem.rotation.x = Math.PI / 2;
  skirtHem.position.y = -0.3;
  torso.add(skirtHem);

  // 交领：两片交叠的曲裾 + 朱红领缘
  const collarGeo = track(new THREE.BoxGeometry(0.16, 0.24, 0.02));
  for (const [sx, rot] of [[1, 0.62], [-1, -0.62]] as const) {
    const collar = new THREE.Mesh(collarGeo, trimMat);
    collar.position.set(sx * 0.045, 0.5, 0.128);
    collar.rotation.set(0.16, 0, -sx * rot);
    collar.scale.set(1, 1, 0.4);
    torso.add(collar);
  }

  // 大带 + 玉带钩
  const beltGeo = track(new THREE.TorusGeometry(0.152, 0.014, 10, 32));
  const belt = new THREE.Mesh(beltGeo, trimMat);
  belt.rotation.x = Math.PI / 2;
  belt.position.y = 0.185;
  belt.scale.set(1, 1, 1.3);
  torso.add(belt);
  const hookGeo = track(new THREE.BoxGeometry(0.03, 0.02, 0.022));
  const hook = new THREE.Mesh(hookGeo, jadeMat);
  hook.position.set(0.09, 0.185, 0.155);
  torso.add(hook);

  // 玉组佩：两侧腰际垂下串玉，行走摇晃全靠它
  const jadePendants: THREE.Group[] = [];
  const pendantPlateGeo = track(new THREE.BoxGeometry(0.024, 0.036, 0.004));
  const pendantBeadGeo = track(new THREE.SphereGeometry(0.007, 8, 8));
  for (const sx of [-1, 1]) {
    const pend = new THREE.Group();
    pend.position.set(sx * 0.13, 0.16, 0.115);
    torso.add(pend);
    for (let k = 0; k < 3; k++) {
      const bead = new THREE.Mesh(pendantBeadGeo, jadeMat);
      bead.position.y = -0.02 - k * 0.05;
      pend.add(bead);
      if (k < 2) {
        const plate = new THREE.Mesh(pendantPlateGeo, jadeMat);
        plate.position.y = -0.055 - k * 0.05;
        plate.rotation.y = k * 0.4;
        pend.add(plate);
      }
    }
    jadePendants.push(pend);
  }

  // 蔽膝：腰前垂下的纹裳
  const bixi = new THREE.Mesh(track(new THREE.BoxGeometry(0.11, 0.24, 0.012)), trimMat);
  bixi.position.set(0, 0.02, 0.158);
  bixi.rotation.x = 0.14;
  bixi.scale.set(1, 1, 0.6);
  torso.add(bixi);

  // 太阿剑：贴腰左挂，鞘黑漆金饰，半入裙影
  const sword = new THREE.Group();
  sword.position.set(-0.16, 0.17, 0.1);
  sword.rotation.set(0.1, -0.35, -0.55);
  torso.add(sword);
  const scabbardGeo = track(new THREE.CylinderGeometry(0.02, 0.016, 0.5, 12));
  const scabbard = new THREE.Mesh(scabbardGeo, lacquerMat);
  sword.add(scabbard);
  for (const sy of [-0.12, 0.06, 0.18]) {
    const ring = new THREE.Mesh(track(new THREE.TorusGeometry(0.021, 0.005, 6, 14)), goldMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = sy;
    sword.add(ring);
  }
  const gripGeo = track(new THREE.CylinderGeometry(0.013, 0.015, 0.14, 10));
  const grip = new THREE.Mesh(gripGeo, bronzeMat);
  grip.position.y = 0.32;
  sword.add(grip);
  const pommelGeo = track(new THREE.SphereGeometry(0.02, 12, 10));
  const pommel = new THREE.Mesh(pommelGeo, goldMat);
  pommel.position.y = 0.4;
  sword.add(pommel);

  // ---------------------------------------------------------------- 臂与手
  // 广袖：肩头垂阔袖，袖口朱缘；臂前伸握把
  interface ArmRig { shoulder: THREE.Group; elbow: THREE.Group; hand: THREE.Group; }
  const arms: ArmRig[] = [];
  const upperSleeveGeo = track(new THREE.LatheGeometry([
    new THREE.Vector2(0.05, 0),
    new THREE.Vector2(0.085, -0.1),
    new THREE.Vector2(0.1, -0.2),
    new THREE.Vector2(0.095, -0.26),
  ], 16));
  const foreSleeveGeo = track(new THREE.CylinderGeometry(0.06, 0.072, 0.22, 14));
  const cuffGeo = track(new THREE.TorusGeometry(0.068, 0.014, 8, 16));
  const palmGeo = track(new THREE.SphereGeometry(0.026, 14, 12));
  palmGeo.scale(1, 0.7, 1.15);
  const fingerGeo = track(new THREE.CapsuleGeometry(0.0075, 0.024, 4, 8));
  const thumbGeo = track(new THREE.CapsuleGeometry(0.009, 0.02, 4, 8));

  for (const sx of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(sx * 0.128, 0.545, 0.04);
    torso.add(shoulder);
    // 上臂朝前下 35°
    shoulder.rotation.x = -1.05;
    shoulder.rotation.z = sx * -0.18;
    const sleeve = new THREE.Mesh(upperSleeveGeo, robeMat);
    sleeve.castShadow = true;
    shoulder.add(sleeve);
    const elbow = new THREE.Group();
    elbow.position.y = -0.27;
    elbow.rotation.x = 0.55; // 小臂回勾一点，肘微屈
    shoulder.add(elbow);
    const fore = new THREE.Mesh(foreSleeveGeo, robeMat);
    fore.position.y = -0.11;
    fore.castShadow = true;
    elbow.add(fore);
    const cuff = new THREE.Mesh(cuffGeo, trimMat);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.y = -0.215;
    elbow.add(cuff);
    // 手
    const hand = new THREE.Group();
    hand.position.y = -0.235;
    elbow.add(hand);
    const palm = new THREE.Mesh(palmGeo, skinMat);
    hand.add(palm);
    for (let f = 0; f < 4; f++) {
      const finger = new THREE.Mesh(fingerGeo, skinMat);
      finger.position.set((f - 1.5) * 0.013, 0.004, -0.03);
      finger.rotation.x = Math.PI / 2 + 0.35 - f * 0.04;
      hand.add(finger);
    }
    const thumb = new THREE.Mesh(thumbGeo, skinMat);
    thumb.position.set(sx * 0.026, 0.002, -0.012);
    thumb.rotation.set(Math.PI / 2, 0, sx * 0.7);
    hand.add(thumb);
    arms.push({ shoulder, elbow, hand });
  }

  // ---------------------------------------------------------------- 腿足
  // 玄色裤胫 + 朱缘黑舄，踩在脚踏上
  const shinGeo = track(new THREE.CylinderGeometry(0.038, 0.032, 0.3, 12));
  const bootGeo = track(new THREE.BoxGeometry(0.075, 0.05, 0.15));
  const bootTrimGeo = track(new THREE.BoxGeometry(0.08, 0.018, 0.155));
  const legs: THREE.Group[] = [];
  for (const sx of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(sx * 0.075, 0.42, 0.06);
    root.add(leg);
    leg.rotation.x = 0.28;
    const shin = new THREE.Mesh(shinGeo, lacquerMat);
    shin.position.y = -0.14;
    shin.castShadow = true;
    leg.add(shin);
    const boot = new THREE.Mesh(bootGeo, darkMat);
    boot.position.set(0, -0.31, 0.02);
    leg.add(boot);
    const bootTrim = new THREE.Mesh(bootTrimGeo, trimMat);
    bootTrim.position.set(0, -0.288, 0.02);
    leg.add(bootTrim);
    legs.push(leg);
  }

  // 颈
  const neckGeo = track(new THREE.CylinderGeometry(0.034, 0.042, 0.12, 14));
  const neck = new THREE.Mesh(neckGeo, skinMat);
  neck.position.y = 1.1;
  root.add(neck);

  // ---------------------------------------------------------------- 动画状态
  const torsoSpring = new Spring1(0, 46, 8.5);
  const headSpring = new Spring1(0, 34, 7);
  let gestureUntil = -1;
  let gestureStart = -1;
  let nextGesture = 6 + Math.random() * 5;

  const update = (dt: number, t: number, rideSwing: number, amplitude: number): void => {
    // 躯干比车身慢半拍、幅度更大 —— 前仰后合
    const torsoTarget = rideSwing * 1.45;
    const torsoPitch = torsoSpring.step(torsoTarget, dt);
    torso.rotation.x = torsoPitch * 0.85;
    torso.rotation.z = torsoSpring.value * 0.1 + noise1(t * 0.7) * 0.012 * amplitude;
    // 头更迟，甩发的鞭梢感
    const headPitch = headSpring.step(rideSwing * 1.15, dt);
    headGroup.rotation.x = -0.08 + headPitch * 0.55;
    headGroup.rotation.z = headSpring.value * 0.16;
    headGroup.rotation.y = noise1(t * 0.5) * 0.06 * amplitude;

    // 冕旒：随摇荡甩动，每串相位不同
    for (const s of tasselStrings) {
      s.g.rotation.x = s.base + Math.sin(t * 5.4 + s.phase) * 0.07 * amplitude + headPitch * -1.3;
      s.g.rotation.z = Math.sin(t * 3.1 + s.phase * 1.7) * 0.05 * amplitude;
    }
    // 玉佩：叮当乱响的劲儿
    for (let i = 0; i < jadePendants.length; i++) {
      const p = jadePendants[i];
      p.rotation.x = Math.sin(t * 6.3 + i * 2.2) * 0.16 * amplitude - headPitch * 0.8;
      p.rotation.z = noise1(t * 2.3 + i) * 0.1 * amplitude;
    }
    // 呼吸
    const breathe = Math.sin(t * 1.9) * 0.006;
    robe.scale.set(1, 1 + breathe * 0.5, 1);

    // 「指点江山」：每隔十几秒抬起右臂一指
    if (t > nextGesture) {
      gestureStart = t;
      gestureUntil = t + 2.6;
      nextGesture = t + 12 + Math.random() * 8;
    }
    if (gestureStart > 0 && t < gestureUntil) {
      const u = (t - gestureStart) / 2.6;
      const raise = Math.sin(clamp(u * 2.4, 0, 1) * Math.PI / 2) * (u > 0.72 ? smoothstep(1, 0.72, u) : 1);
      const armR = arms[1];
      armR.shoulder.rotation.x = -1.05 - raise * 1.35;
      armR.shoulder.rotation.z = -0.18 - raise * 0.3;
      armR.elbow.rotation.x = 0.55 - raise * 0.35;
      armR.hand.rotation.x = raise * -0.5;
    } else {
      const armR = arms[1];
      armR.shoulder.rotation.x += (-1.05 - armR.shoulder.rotation.x) * Math.min(1, dt * 6);
      armR.shoulder.rotation.z += (-0.18 - armR.shoulder.rotation.z) * Math.min(1, dt * 6);
      armR.elbow.rotation.x += (0.55 - armR.elbow.rotation.x) * Math.min(1, dt * 6);
    }
  };

  const dispose = () => { for (const d of disposables) d.dispose(); };

  return { root, update, dispose };
}
