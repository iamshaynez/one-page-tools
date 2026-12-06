/**
 * 秦始皇：高精度程序化建模。
 *
 * 头颅不是拼凑的球柱——一颗 96×72 的高分辨率球，用面部高度场
 * （textures.faceHeight()）沿法向逐顶点位移雕出眉骨、眼窝、鼻梁、
 * 唇形、法令纹与下颌，再压成椭球、重算法线；皮肤贴图 + 同幅高度场
 * 做凹凸。冕冠十二旒是十二条单摆，被摇摇车的角加速度抽得真甩；
 * 躯干、头、胡须、玉组佩各挂欠阻尼弹簧，皇帝永远比车慢半拍。
 * 衮服十二章纹、玉带 plaque、组绶全部程序化。
 */
import * as THREE from 'three';
import { TextureKit } from './textures';
import { Spring, Pendulum, clamp, type RockState } from './kinematics';

export interface EmperorHandle {
  /** 挂在摇摇车 rockGroup 上（原点已对准鞍座面） */
  group: THREE.Group;
  /** 每帧：摇动状态 + dt 驱动所有迟滞动力学 */
  update(state: RockState, dt: number): void;
  dispose(): void;
}

/** 双线性采样高度场（返回中心化高度 -0.5..0.5）。
 * 球面 uv.y=1 在头顶，对应画布第 0 行，故行号取 (1-v)。 */
function sampleHeight(data: ImageData, u: number, v: number): number {
  const w = data.width, h = data.height;
  const fx = clamp(u, 0, 1) * (w - 1), fy = (1 - clamp(v, 0, 1)) * (h - 1);
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const x1 = Math.min(x0 + 1, w - 1), y1 = Math.min(y0 + 1, h - 1);
  const tx = fx - x0, ty = fy - y0;
  const at = (x: number, y: number) => (data.data[(y * w + x) * 4] + data.data[(y * w + x) * 4 + 1]) / 510 - 0.5;
  const a = at(x0, y0) * (1 - tx) + at(x1, y0) * tx;
  const b = at(x0, y1) * (1 - tx) + at(x1, y1) * tx;
  return a * (1 - ty) + b * ty;
}

export function buildEmperor(kit: TextureKit): EmperorHandle {
  const group = new THREE.Group();
  const disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[] = [];
  const track = <T extends THREE.BufferGeometry | THREE.Material | THREE.Texture>(x: T): T => {
    disposables.push(x);
    return x;
  };

  const skinTex = kit.skin();
  const robeTex = kit.robe();
  const jadeTex = kit.jade();
  const face = kit.faceHeight();
  const faceBump = track(new THREE.CanvasTexture(face.canvas));

  const robeMat = track(new THREE.MeshStandardMaterial({ map: robeTex, roughness: 0.85, metalness: 0.03 }));
  const skinMat = track(new THREE.MeshStandardMaterial({
    map: skinTex, bumpMap: faceBump, bumpScale: 0.6, roughness: 0.62, metalness: 0.0,
  }));
  const jadeMat = track(new THREE.MeshStandardMaterial({ map: jadeTex, roughness: 0.35, metalness: 0.05 }));
  const lacquer = track(new THREE.MeshStandardMaterial({ color: '#17141c', roughness: 0.4, metalness: 0.15 }));
  const hairMat = track(new THREE.MeshStandardMaterial({ color: '#241d22', roughness: 0.75 }));
  const goldMat = track(new THREE.MeshStandardMaterial({ color: '#c9a23f', roughness: 0.35, metalness: 0.8 }));

  // -------------------------------------------------------------------------
  // 躯干组（挂在腰上，前仰后合由弹簧驱动）
  // -------------------------------------------------------------------------
  const torso = new THREE.Group();
  torso.position.y = 0.12; // 腰
  group.add(torso);

  // 下摆/膝上裙（坐态覆盖大腿）
  const skirt = new THREE.Mesh(track(new THREE.SphereGeometry(1, 28, 20)), robeMat);
  skirt.scale.set(0.24, 0.13, 0.36);
  skirt.position.set(0, -0.06, 0.08);
  skirt.castShadow = true;
  torso.add(skirt);

  // 躯干：上窄下宽的袍身
  const robeBody = new THREE.Mesh(track(new THREE.CylinderGeometry(0.145, 0.195, 0.44, 26, 6)), robeMat);
  robeBody.position.y = 0.24;
  robeBody.castShadow = true;
  torso.add(robeBody);

  // 肩部
  const shoulders = new THREE.Mesh(track(new THREE.SphereGeometry(1, 24, 16)), robeMat);
  shoulders.scale.set(0.2, 0.085, 0.13);
  shoulders.position.y = 0.46;
  torso.add(shoulders);

  // 交领：两片斜搭的领缘
  const collarGeo = track(new THREE.BoxGeometry(0.09, 0.2, 0.018));
  for (const s of [-1, 1]) {
    const collar = new THREE.Mesh(collarGeo, track(new THREE.MeshStandardMaterial({ color: '#7d2f26', roughness: 0.8 })));
    collar.position.set(s * 0.045, 0.4, 0.135);
    collar.rotation.z = s * 0.55;
    collar.rotation.x = -0.25;
    torso.add(collar);
  }

  // 腰带 + 玉带 plaque
  const belt = new THREE.Mesh(track(new THREE.TorusGeometry(0.185, 0.022, 10, 28)), track(new THREE.MeshStandardMaterial({ color: '#3c3244', roughness: 0.7 })));
  belt.position.y = 0.06;
  belt.rotation.x = Math.PI / 2;
  belt.scale.y = 0.7;
  torso.add(belt);
  const plaqueGeo = track(new THREE.BoxGeometry(0.045, 0.06, 0.012));
  for (let i = 0; i < 5; i++) {
    const a = -0.5 + (i / 4) * Math.PI + Math.PI; // 正面一排
    const plaque = new THREE.Mesh(plaqueGeo, jadeMat);
    plaque.position.set(Math.sin(a) * 0.19, 0.03, Math.cos(a) * 0.19 * 0.9 + 0.02);
    plaque.lookAt(0, 0.03, 0);
    torso.add(plaque);
  }

  // 手臂：宽袖管到扶手，手掌握住
  const armCurve = (s: number): THREE.CatmullRomCurve3 => new THREE.CatmullRomCurve3([
    new THREE.Vector3(s * 0.16, 0.44, 0.06),
    new THREE.Vector3(s * 0.25, 0.33, 0.34),
    new THREE.Vector3(s * 0.2, 0.42, 0.6),
  ]);
  for (const s of [-1, 1]) {
    const sleeve = new THREE.Mesh(track(new THREE.TubeGeometry(armCurve(s), 24, 0.052, 12)), robeMat);
    sleeve.castShadow = true;
    torso.add(sleeve);
    const hand = new THREE.Mesh(track(new THREE.SphereGeometry(0.045, 16, 12)), skinMat);
    hand.position.set(s * 0.2, 0.42, 0.62);
    hand.scale.set(1, 0.8, 1.2);
    torso.add(hand);
  }

  // 腿：从裙下伸向脚踏（深色裤 + 黑靴）
  const legMat = track(new THREE.MeshStandardMaterial({ color: '#2c2833', roughness: 0.85 }));
  const bootMat = track(new THREE.MeshStandardMaterial({ color: '#15121a', roughness: 0.5 }));
  for (const s of [-1, 1]) {
    const legCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.1, -0.08, 0.2),
      new THREE.Vector3(s * 0.12, -0.28, 0.34),
      new THREE.Vector3(s * 0.11, -0.42, 0.4),
    ]);
    const leg = new THREE.Mesh(track(new THREE.TubeGeometry(legCurve, 16, 0.05, 10)), legMat);
    torso.add(leg);
    const boot = new THREE.Mesh(track(new THREE.BoxGeometry(0.09, 0.05, 0.16)), bootMat);
    boot.position.set(s * 0.11, -0.45, 0.46);
    torso.add(boot);
  }

  // -------------------------------------------------------------------------
  // 头组（颈部之上；比躯干更滞后）
  // -------------------------------------------------------------------------
  const neck = new THREE.Mesh(track(new THREE.CylinderGeometry(0.05, 0.06, 0.09, 14)), skinMat);
  neck.position.y = 0.52;
  torso.add(neck);

  const headGroup = new THREE.Group();
  headGroup.position.y = 0.66;
  torso.add(headGroup);

  // 雕刻头颅：高度场位移 + 椭球化
  const HEAD_R = 0.155;
  const headGeo = track(new THREE.SphereGeometry(HEAD_R, 96, 72));
  {
    const pos = headGeo.attributes.position as THREE.BufferAttribute;
    const uv = headGeo.attributes.uv as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const len = v.length();
      const hgt = sampleHeight(face.data, uv.getX(i), uv.getY(i));
      const k = 1 + hgt * 0.34; // 位移深度：±17% 半径
      v.multiplyScalar((len * k) / len);
      // 椭球化：略窄、略长
      v.x *= 0.93; v.y *= 1.05; v.z *= 0.97;
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    pos.needsUpdate = true;
    headGeo.computeVertexNormals();
  }
  const head = new THREE.Mesh(headGeo, skinMat);
  head.castShadow = true;
  headGroup.add(head);

  // 眼：白球 + 深蓝虹膜 + 瞳（嵌在眼窝位移里）
  const eyeWhite = track(new THREE.MeshStandardMaterial({ color: '#e8e2d4', roughness: 0.4 }));
  const irisMat = track(new THREE.MeshStandardMaterial({ color: '#33405a', roughness: 0.3 }));
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(track(new THREE.SphereGeometry(0.026, 18, 14)), eyeWhite);
    eye.position.set(s * 0.055, 0.028, 0.128);
    headGroup.add(eye);
    const iris = new THREE.Mesh(track(new THREE.SphereGeometry(0.013, 14, 10)), irisMat);
    iris.position.set(s * 0.057, 0.026, 0.15);
    headGroup.add(iris);
  }
  // 眉：两道弯管（灰白老眉）
  const browMat = track(new THREE.MeshStandardMaterial({ color: '#6d6560', roughness: 0.8 }));
  for (const s of [-1, 1]) {
    const browCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.02, 0.062, 0.14),
      new THREE.Vector3(s * 0.055, 0.072, 0.135),
      new THREE.Vector3(s * 0.09, 0.06, 0.115),
    ]);
    const brow = new THREE.Mesh(track(new THREE.TubeGeometry(browCurve, 12, 0.008, 8)), browMat);
    headGroup.add(brow);
  }
  // 胡须：颊胡 + 颏须多股管下垂（成组，随摇动甩）
  const beardGroup = new THREE.Group();
  headGroup.add(beardGroup);
  const beardStrand = (pts: THREE.Vector3[], r: number): THREE.Mesh => {
    const m = new THREE.Mesh(track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 14, r, 8)), hairMat);
    beardGroup.add(m);
    return m;
  };
  beardStrand([new THREE.Vector3(0, -0.09, 0.12), new THREE.Vector3(0, -0.16, 0.13), new THREE.Vector3(0, -0.24, 0.1)], 0.028); // 颏须主股
  for (const s of [-1, 1]) {
    beardStrand([new THREE.Vector3(s * 0.05, -0.075, 0.115), new THREE.Vector3(s * 0.07, -0.15, 0.12), new THREE.Vector3(s * 0.06, -0.22, 0.09)], 0.02);
    beardStrand([new THREE.Vector3(s * 0.09, -0.05, 0.08), new THREE.Vector3(s * 0.11, -0.13, 0.08), new THREE.Vector3(s * 0.1, -0.2, 0.05)], 0.016);
    // 髭须：嘴角垂下
    beardStrand([new THREE.Vector3(s * 0.03, -0.02, 0.14), new THREE.Vector3(s * 0.055, -0.08, 0.14), new THREE.Vector3(s * 0.06, -0.14, 0.12)], 0.011);
  }

  // -------------------------------------------------------------------------
  // 冕冠：冠帽 + 延 board + 十二旒（十二条单摆 × 八珠，InstancedMesh）
  // -------------------------------------------------------------------------
  const crown = new THREE.Group();
  crown.position.y = 0.12;
  headGroup.add(crown);
  const cap = new THREE.Mesh(track(new THREE.CylinderGeometry(0.15, 0.165, 0.12, 24)), lacquer);
  cap.position.y = 0.03;
  crown.add(cap);
  // 延：前低后高的黑色冠板（金簪贯之）
  const board = new THREE.Mesh(track(new THREE.BoxGeometry(0.38, 0.016, 0.22)), lacquer);
  board.position.y = 0.1;
  board.rotation.x = 0.09; // 前面微垂
  board.castShadow = true;
  crown.add(board);
  const zan = new THREE.Mesh(track(new THREE.CylinderGeometry(0.008, 0.008, 0.3, 8)), goldMat);
  zan.rotation.z = Math.PI / 2;
  zan.position.y = 0.07;
  crown.add(zan);

  // 十二旒：6 前 + 6 后，每旒八珠
  const STRANDS = 12, BEADS = 8;
  const beadGeo = track(new THREE.SphereGeometry(0.011, 10, 8));
  const beadMat = track(new THREE.MeshStandardMaterial({ map: jadeTex, color: '#dfe8dd', roughness: 0.3 }));
  const beads = new THREE.InstancedMesh(beadGeo, beadMat, STRANDS * BEADS);
  beads.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  crown.add(beads);
  const strandPendulums: Pendulum[] = [];
  for (let i = 0; i < STRANDS; i++) {
    strandPendulums.push(new Pendulum(0.17, 0.55));
  }
  const strandX = (i: number): number => {
    const col = i % 6; // 6 列
    return -0.15 + (col / 5) * 0.3;
  };
  const strandFront = (i: number): boolean => i < 6;
  const dummy = new THREE.Object3D();

  // -------------------------------------------------------------------------
  // 玉组佩：自左侧腰带垂下的绶带 + 玉滴 + 冲牙（单摆甩动）
  // -------------------------------------------------------------------------
  const pendant = new THREE.Group();
  pendant.position.set(-0.16, 0.03, 0.14);
  torso.add(pendant);
  const cord = new THREE.Mesh(track(new THREE.CylinderGeometry(0.006, 0.006, 0.26, 6)), track(new THREE.MeshStandardMaterial({ color: '#8a2f28', roughness: 0.8 })));
  cord.position.y = -0.13;
  pendant.add(cord);
  for (let i = 0; i < 3; i++) {
    const disc = new THREE.Mesh(track(new THREE.CylinderGeometry(0.035 - i * 0.008, 0.035 - i * 0.008, 0.008, 18)), jadeMat);
    disc.position.y = -0.1 - i * 0.07;
    disc.rotation.x = Math.PI / 2;
    pendant.add(disc);
  }
  const tooth = new THREE.Mesh(track(new THREE.ConeGeometry(0.014, 0.06, 10)), jadeMat);
  tooth.position.y = -0.3;
  tooth.rotation.x = Math.PI;
  pendant.add(tooth);

  // -------------------------------------------------------------------------
  // 动力学
  // -------------------------------------------------------------------------
  const torsoSpring = new Spring(46, 5.2);
  const headSpring = new Spring(38, 4.6);
  const beardSpring = new Spring(52, 4.2);
  const pendantSpring = new Spring(30, 3.0);
  const pendantSpringZ = new Spring(30, 3.0);

  return {
    group,
    update(state: RockState, dt: number): void {
      // 躯干前仰后合：角加速度抽它，欠阻尼 → 永远慢半拍
      const lean = torsoSpring.step(0, dt, -state.alpha * 0.16 - state.omega * 0.05);
      torso.rotation.x = clamp(lean, -0.4, 0.4);
      torso.position.z = clamp(-lean, -0.05, 0.05) * 0.4;
      // 头更滞后
      const headLean = headSpring.step(0, dt, -state.alpha * 0.1 - state.omega * 0.03);
      headGroup.rotation.x = clamp(headLean, -0.3, 0.3);
      // 胡须甩
      const beardSwing = beardSpring.step(0, dt, -state.alpha * 0.22);
      beardGroup.rotation.x = clamp(beardSwing, -0.35, 0.35);
      // 玉组佩甩（x/z 两轴独立弹簧）
      pendant.rotation.x = clamp(pendantSpring.step(0, dt, -state.alpha * 0.3), -0.5, 0.5);
      pendant.rotation.z = clamp(pendantSpringZ.step(0, dt, state.yaw * 2.2 + state.omega * 0.06), -0.5, 0.5);
      // 十二旒：角加速度驱动的单摆
      const drive = -state.alpha * 0.85;
      for (let i = 0; i < STRANDS; i++) {
        const p = strandPendulums[i];
        const ang = p.step(dt, drive + Math.sin(state.phase * 2 + i) * 0.12 * state.envelope);
        const front = strandFront(i);
        const z0 = front ? 0.1 : -0.1;
        for (let j = 0; j < BEADS; j++) {
          const f = (j + 1) / BEADS;
          // 逐珠递进滞后 + 微颤
          const a = ang * (0.55 + 0.45 * f) + Math.sin(state.phase * 3 + i * 1.7 + j) * 0.02 * state.envelope;
          const y = 0.1 - Math.cos(a) * 0.17 * f;
          const z = z0 + Math.sin(a) * 0.17 * f * (front ? 1 : -1);
          dummy.position.set(strandX(i), y, z);
          dummy.updateMatrix();
          beads.setMatrixAt(i * BEADS + j, dummy.matrix);
        }
      }
      beads.instanceMatrix.needsUpdate = true;
    },
    dispose(): void {
      for (const d of disposables) d.dispose();
      beads.dispose();
    },
  };
}