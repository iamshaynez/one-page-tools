/**
 * 喜羊羊儿童摇摇车：劣质塑料质感 + 五颜六色彩灯 + 摇弧机构。
 *
 * 造型语言全部是「小卖部门口那台」：发黄的白塑、模具接缝、掉漆露底、
 * 磨亮的扶手；羊是椭球身体 + 圆头 + 弯角 + 脖子铃铛；摇弧是两条钢管
 * 弯成的弧轨，机身骑在轴上。彩灯环跑马闪烁，配两三盏真点光源把光
 * 拖在磨亮的秦砖地上。
 */
import * as THREE from 'three';
import { TextureKit } from './textures';
import { ledBrightness, type RockState } from './kinematics';

/** 彩灯色板：五颜六色 */
const LED_COLORS = ['#ff4a3d', '#ffc93c', '#43d97b', '#25c8c0', '#3f7dff', '#ff8a2a', '#ff4fa3', '#f6f2e7'] as const;

/** 摇摇车规格（米） */
export const RIDE_SPEC = {
  pivotY: 0.67,      // 摇轴高度（弧最低点 = pivotY − rockerR ≈ 0.05，恰好擦地）
  rockerR: 0.62,     // 摇弧半径
  rockerTube: 0.05,  // 摇弧管径
  railGap: 0.34,     // 两条摇弧间距（±x）
  arc: 2.0,          // 摇弧张角（rad）
  bodyY: 1.16,       // 羊身中心（rockGroup 局部）
  bodyRx: 0.5, bodyRy: 0.42, bodyRz: 0.62,
  headY: 1.72,       // 羊头中心
  headR: 0.3,
  seatY: 1.62,       // 鞍座面
  ledCount: 18,
} as const;

export interface RideHandle {
  /** 整机（挂在宫殿场景里） */
  group: THREE.Group;
  /** 摇动体：羊身/头/座/扶手/彩灯都随它转 */
  rockGroup: THREE.Group;
  /** 羊头组（scene 里再挂冕旒耦合用的滞后可选） */
  headGroup: THREE.Group;
  /** 每帧写入摇动状态 */
  applyRock(state: RockState): void;
  /** 彩灯走灯（t 秒，mode 花样） */
  setLeds(t: number, mode: number): void;
  dispose(): void;
}

export function buildRide(kit: TextureKit): RideHandle {
  const group = new THREE.Group();
  const rockGroup = new THREE.Group();
  const disposables: (THREE.BufferGeometry | THREE.Material)[] = [];
  const track = <T extends THREE.BufferGeometry | THREE.Material>(x: T): T => {
    disposables.push(x);
    return x;
  };

  const plastic = kit.plastic();
  const plasticMat = track(new THREE.MeshStandardMaterial({
    map: plastic.map, roughnessMap: plastic.roughnessMap,
    color: '#f4efdd', roughness: 0.8, metalness: 0.02,
  }));
  const tint = (hex: string): THREE.MeshStandardMaterial => track(new THREE.MeshStandardMaterial({
    map: plastic.map, roughnessMap: plastic.roughnessMap,
    color: hex, roughness: 0.72, metalness: 0.02,
  }));
  const chrome = track(new THREE.MeshStandardMaterial({ color: '#8f949c', roughness: 0.45, metalness: 0.75 }));
  const goldBell = track(new THREE.MeshStandardMaterial({ color: '#c9a23f', roughness: 0.35, metalness: 0.85 }));
  const darkPlastic = tint('#3d4a66');

  // -------------------------------------------------------------------------
  // 摇弧底架：两条弧轨 + 横撑 + 底板（不随摇动转）
  // -------------------------------------------------------------------------
  const arcGeo = track(new THREE.TorusGeometry(RIDE_SPEC.rockerR, RIDE_SPEC.rockerTube, 10, 40, RIDE_SPEC.arc));
  for (const side of [-1, 1]) {
    // 显式两级：内层把弧对称挂到最低点，外层立到 YZ 平面
    const holder = new THREE.Group();
    holder.position.set(side * RIDE_SPEC.railGap, RIDE_SPEC.pivotY, 0);
    holder.rotation.y = Math.PI / 2;
    const arc = new THREE.Mesh(arcGeo, chrome);
    arc.rotation.z = -Math.PI / 2 - RIDE_SPEC.arc / 2; // 弧口朝上、最低点在正下方
    arc.castShadow = true;
    holder.add(arc);
    group.add(holder);
  }
  // 横撑
  const crossGeo = track(new THREE.CylinderGeometry(0.032, 0.032, RIDE_SPEC.railGap * 2 + 0.1, 10));
  for (const z of [-0.42, 0.42]) {
    const bar = new THREE.Mesh(crossGeo, chrome);
    bar.position.set(0, 0.22, z);
    bar.rotation.z = Math.PI / 2;
    group.add(bar);
  }
  // 底座板（劣质塑料彩印底）
  const basePlate = new THREE.Mesh(track(new THREE.BoxGeometry(0.86, 0.05, 1.1)), tint('#a8542e'));
  basePlate.position.y = 0.025;
  basePlate.receiveShadow = true;
  group.add(basePlate);

  // -------------------------------------------------------------------------
  // 摇动体：羊 + 座 + 扶手 + 彩灯 +  coin 机
  // -------------------------------------------------------------------------
  rockGroup.position.y = RIDE_SPEC.pivotY; // 枢轴在摇轴高度
  // 羊身坐标都相对枢轴：bodyY - pivotY 等
  const bodyCy = RIDE_SPEC.bodyY - RIDE_SPEC.pivotY;

  // 羊身：椭球
  const bodyGeo = track(new THREE.SphereGeometry(1, 40, 30));
  const body = new THREE.Mesh(bodyGeo, plasticMat);
  body.scale.set(RIDE_SPEC.bodyRx, RIDE_SPEC.bodyRy, RIDE_SPEC.bodyRz);
  body.position.y = bodyCy;
  body.castShadow = true;
  rockGroup.add(body);

  // 羊头组（随摇动微甩由 scene 驱动 —— 这里给引用）
  const headGroup = new THREE.Group();
  headGroup.position.set(0, RIDE_SPEC.headY - RIDE_SPEC.pivotY, 0.42);
  rockGroup.add(headGroup);

  const headGeo = track(new THREE.SphereGeometry(RIDE_SPEC.headR, 32, 26));
  const head = new THREE.Mesh(headGeo, plasticMat);
  head.castShadow = true;
  headGroup.add(head);
  // 口鼻：前突的吻部
  const muzzle = new THREE.Mesh(track(new THREE.SphereGeometry(0.16, 24, 18)), plasticMat);
  muzzle.scale.set(1.15, 0.8, 1.25);
  muzzle.position.set(0, -0.06, 0.24);
  headGroup.add(muzzle);
  // 鼻孔
  const nostrilGeo = track(new THREE.SphereGeometry(0.022, 10, 8));
  const nostrilMat = tint('#4a4252');
  for (const s of [-1, 1]) {
    const n = new THREE.Mesh(nostrilGeo, nostrilMat);
    n.position.set(s * 0.05, -0.05, 0.43);
    headGroup.add(n);
  }
  // 大眼睛（喜羊羊标志性大眼）：白眼球 + 蓝虹膜 + 黑瞳
  const eyeWhite = track(new THREE.MeshStandardMaterial({ color: '#f7f4ea', roughness: 0.35 }));
  const irisMat = track(new THREE.MeshStandardMaterial({ color: '#3f6fb8', roughness: 0.3 }));
  const pupilMat = track(new THREE.MeshStandardMaterial({ color: '#141218', roughness: 0.3 }));
  for (const s of [-1, 1]) {
    const ew = new THREE.Mesh(track(new THREE.SphereGeometry(0.085, 20, 16)), eyeWhite);
    ew.scale.set(1, 1.25, 0.55);
    ew.position.set(s * 0.115, 0.075, 0.24);
    headGroup.add(ew);
    const ir = new THREE.Mesh(track(new THREE.SphereGeometry(0.045, 16, 12)), irisMat);
    ir.scale.set(1, 1.2, 0.5);
    ir.position.set(s * 0.115, 0.07, 0.285);
    headGroup.add(ir);
    const pu = new THREE.Mesh(track(new THREE.SphereGeometry(0.022, 12, 10)), pupilMat);
    pu.position.set(s * 0.115, 0.068, 0.31);
    headGroup.add(pu);
  }
  // 耳朵：扁椭球外撇
  const earGeo = track(new THREE.SphereGeometry(0.1, 18, 14));
  const earMat = plasticMat;
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(earGeo, earMat);
    ear.scale.set(1.5, 0.5, 0.6);
    ear.position.set(s * 0.3, 0.12, -0.05);
    ear.rotation.z = s * 0.5;
    ear.rotation.y = s * -0.4;
    headGroup.add(ear);
  }
  // 弯角：两段渐细管弯出的螺旋感角（TubeGeometry 沿曲线）
  for (const s of [-1, 1]) {
    const pts = [
      new THREE.Vector3(s * 0.14, 0.26, -0.02),
      new THREE.Vector3(s * 0.26, 0.36, -0.1),
      new THREE.Vector3(s * 0.3, 0.3, -0.24),
      new THREE.Vector3(s * 0.22, 0.2, -0.3),
    ];
    const curve = new THREE.CatmullRomCurve3(pts);
    const horn = new THREE.Mesh(track(new THREE.TubeGeometry(curve, 20, 0.045, 10)), tint('#c8b08a'));
    headGroup.add(horn);
  }
  // 头顶卷毛（喜羊羊的标志性小卷）：小 torus 弧
  const curl = new THREE.Mesh(track(new THREE.TorusGeometry(0.07, 0.035, 10, 20, Math.PI * 1.4)), plasticMat);
  curl.position.set(0, 0.32, 0.06);
  curl.rotation.set(0.6, 0, 0.8);
  headGroup.add(curl);
  // 脖子铃铛
  const bellNeck = new THREE.Mesh(track(new THREE.TorusGeometry(0.19, 0.028, 10, 24)), tint('#b0463a'));
  bellNeck.position.set(0, -0.24, 0.28);
  bellNeck.rotation.x = 1.2;
  headGroup.add(bellNeck);
  const bell = new THREE.Mesh(track(new THREE.SphereGeometry(0.06, 16, 12)), goldBell);
  bell.position.set(0, -0.36, 0.34);
  headGroup.add(bell);

  // 鞍座：羊背上的深色座 + 靠背小鞍
  const seat = new THREE.Mesh(track(new THREE.BoxGeometry(0.42, 0.08, 0.5)), darkPlastic);
  seat.position.set(0, RIDE_SPEC.seatY - RIDE_SPEC.pivotY + 0.04, -0.16);
  seat.castShadow = true;
  rockGroup.add(seat);
  const seatBack = new THREE.Mesh(track(new THREE.BoxGeometry(0.42, 0.3, 0.07)), darkPlastic);
  seatBack.position.set(0, RIDE_SPEC.seatY - RIDE_SPEC.pivotY + 0.19, -0.4);
  seatBack.rotation.x = -0.18;
  rockGroup.add(seatBack);

  // 扶手：U 形管（红塑），立在羊头两侧前方
  const gripCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.26, RIDE_SPEC.seatY - RIDE_SPEC.pivotY + 0.1, 0.4),
    new THREE.Vector3(-0.2, RIDE_SPEC.seatY - RIDE_SPEC.pivotY + 0.42, 0.52),
    new THREE.Vector3(0, RIDE_SPEC.seatY - RIDE_SPEC.pivotY + 0.5, 0.56),
    new THREE.Vector3(0.2, RIDE_SPEC.seatY - RIDE_SPEC.pivotY + 0.42, 0.52),
    new THREE.Vector3(0.26, RIDE_SPEC.seatY - RIDE_SPEC.pivotY + 0.1, 0.4),
  ]);
  const grip = new THREE.Mesh(track(new THREE.TubeGeometry(gripCurve, 32, 0.035, 10)), tint('#b0463a'));
  grip.castShadow = true;
  rockGroup.add(grip);

  // 仪表台 + 投币口 + 喇叭格栅（廉价塑料小件）
  const consoleBox = new THREE.Mesh(track(new THREE.BoxGeometry(0.3, 0.18, 0.12)), tint('#d8a03c'));
  consoleBox.position.set(0, RIDE_SPEC.seatY - RIDE_SPEC.pivotY + 0.34, 0.34);
  consoleBox.rotation.x = -0.3;
  rockGroup.add(consoleBox);
  const coinSlot = new THREE.Mesh(track(new THREE.BoxGeometry(0.06, 0.02, 0.012)), tint('#2a2620'));
  coinSlot.position.set(0.08, RIDE_SPEC.seatY - RIDE_SPEC.pivotY + 0.4, 0.4);
  coinSlot.rotation.x = -0.3;
  rockGroup.add(coinSlot);
  const grille = new THREE.Mesh(track(new THREE.CylinderGeometry(0.05, 0.05, 0.014, 16)), tint('#2a2620'));
  grille.position.set(-0.08, RIDE_SPEC.seatY - RIDE_SPEC.pivotY + 0.4, 0.4);
  grille.rotation.x = Math.PI / 2 - 0.3;
  rockGroup.add(grille);

  // 彩灯环：18 颗灯泡绕羊身赤道，每颗独立发光材质
  const bulbs: THREE.Mesh[] = [];
  const bulbGeo = track(new THREE.SphereGeometry(0.032, 12, 10));
  for (let i = 0; i < RIDE_SPEC.ledCount; i++) {
    const a = (i / RIDE_SPEC.ledCount) * Math.PI * 2;
    const mat = track(new THREE.MeshStandardMaterial({
      color: '#555044', roughness: 0.4, emissive: new THREE.Color(LED_COLORS[i % LED_COLORS.length]), emissiveIntensity: 0.2,
    }));
    const bulb = new THREE.Mesh(bulbGeo, mat);
    bulb.position.set(
      Math.cos(a) * (RIDE_SPEC.bodyRx + 0.02),
      bodyCy + Math.sin(a * 2) * 0.02,
      Math.sin(a) * (RIDE_SPEC.bodyRz + 0.02),
    );
    // 灯座圈
    rockGroup.add(bulb);
    bulbs.push(bulb);
  }
  const ledRing = new THREE.Mesh(track(new THREE.TorusGeometry(1, 0.018, 8, 48)), tint('#38322c'));
  ledRing.scale.set(RIDE_SPEC.bodyRx + 0.01, 1, RIDE_SPEC.bodyRz + 0.01);
  ledRing.rotation.x = Math.PI / 2;
  ledRing.position.y = bodyCy;
  rockGroup.add(ledRing);

  // 真点光源：三盏，颜色取所在组彩灯的平均亮色
  const ledLights: THREE.PointLight[] = [];
  for (let j = 0; j < 3; j++) {
    const pl = new THREE.PointLight(LED_COLORS[j * 6 % LED_COLORS.length], 0.6, 3.4, 1.8);
    const a = (j / 3) * Math.PI * 2;
    pl.position.set(Math.cos(a) * 0.6, bodyCy, Math.sin(a) * 0.75);
    rockGroup.add(pl);
    ledLights.push(pl);
  }

  group.add(rockGroup);

  const tmpColor = new THREE.Color();

  return {
    group,
    rockGroup,
    headGroup,
    applyRock(state: RockState): void {
      rockGroup.rotation.x = state.theta;
      rockGroup.rotation.y = state.yaw;
      rockGroup.position.y = RIDE_SPEC.pivotY + state.bounce;
      // 羊头滞后甩动：角速度耦合
      headGroup.rotation.x = -state.omega * 0.055;
      headGroup.rotation.z = state.yaw * 1.6;
    },
    setLeds(t: number, mode: number): void {
      const n = RIDE_SPEC.ledCount;
      for (let j = 0; j < 3; j++) {
        let r = 0, g = 0, b = 0, wsum = 0;
        for (let i = j * 6; i < (j + 1) * 6; i++) {
          const k = i % n;
          const br = ledBrightness(mode, t, k, n);
          tmpColor.set(LED_COLORS[k % LED_COLORS.length]);
          r += tmpColor.r * br; g += tmpColor.g * br; b += tmpColor.b * br; wsum += br;
          const mat = bulbs[k].material as THREE.MeshStandardMaterial;
          mat.emissiveIntensity = 0.15 + br * 2.6;
          mat.color.setScalar(0.22 + br * 0.2);
        }
        const inv = wsum > 0.001 ? 1 / wsum : 0;
        ledLights[j].color.setRGB(Math.min(1, r * inv * 1.6), Math.min(1, g * inv * 1.6), Math.min(1, b * inv * 1.6));
        ledLights[j].intensity = 0.25 + wsum / 6 * 1.6;
      }
    },
    dispose(): void {
      for (const d of disposables) d.dispose();
    },
  };
}