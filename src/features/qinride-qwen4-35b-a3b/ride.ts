/**
 * 喜羊羊儿童摇摇车 —— 大殿中央的「主角」，也是全殿唯一跳脱的光源。
 *
 * 一台投币儿童机：白胖的小羊是机身，大眼黄角颈铃一样不少；
 * 塑料是发黄发旧的那种，划痕、掉漆、残贴、缝隙里的垢全在贴图上；
 * 二十来颗彩灯绕着身子跑马闪烁，三只真点光源把红绿蓝拖在漆地上。
 *
 * 结构层级：group（就位）→ rocker（绕底座轴摇）→ 机身各件。
 * 摇动角由 RockEngine 提供，铃与灯在 update 里跟着节奏呼吸。
 */
import * as THREE from 'three';
import type { RockSample } from './kinematics';
import { ledBrightness, ledModeAt, Spring } from './kinematics';
import { makePlasticTextures, makeEyeTexture } from './textures';
import { taperedTube } from './geom';

/** 摇摇车的布局常数（米）。皇帝把自己钉在这些锚点上 */
export const RIDE_LAYOUT = {
  /** 摇弧半径与管径 */
  railR: 0.55,
  railTube: 0.024,
  railX: 0.28,
  /** 摇弧半张角（rad） */
  railArc: 0.95,
  /** group 原点距台面高度：让弧最低点恰好落在台面上 */
  pivotHeight: 0.585,
  /** 座面（皇帝屁股的落点） */
  seatY: 0.645,
  seatZ: -0.02,
  /** 扶手握点 */
  gripX: 0.225,
  gripY: 0.665,
  gripZ: 0.3,
  /** 脚踏板面 */
  footY: 0.2,
  footZ: 0.5,
} as const;

/** 彩灯色板：廉价 LED 的那几种俗气颜色 */
const LED_COLORS = [0xff3b30, 0x35d461, 0x2f7bff, 0xffd23c, 0xff5fa2, 0x37e0d8];

export interface RideRig {
  /** 就位节点：scene 把它放到台面上 */
  group: THREE.Group;
  /** 摇动节点：rotation.x = theta */
  rocker: THREE.Group;
  /** 皇帝挂载点（rocker 的子节点，座面正中） */
  mount: THREE.Group;
  /** 每帧驱动：摇动、彩灯、铃铛、头颈颠动；runElapsed 为投币后秒数（未运行传 -1） */
  update(dt: number, rock: RockSample, t: number, runElapsed: number): void;
  /** 彩灯点光源（供场景统计/调光） */
  lights: THREE.PointLight[];
}

export function buildRide(): RideRig {
  const group = new THREE.Group();
  const rocker = new THREE.Group();
  group.add(rocker);

  const plastic = makePlasticTextures();
  const eyeTex = makeEyeTexture('#8a5a2e', 31);

  // —— 材质：发黄白塑（清漆已磨旧）、深色底架塑料、金属漆扶手 ——
  const bodyMat = new THREE.MeshPhysicalMaterial({
    map: plastic.map,
    normalMap: plastic.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: plastic.roughnessMap,
    roughness: 1.0,
    metalness: 0.0,
    clearcoat: 0.55,
    clearcoatRoughnessMap: plastic.clearcoatRoughnessMap,
  });
  const darkPlasticMat = new THREE.MeshStandardMaterial({ color: 0x2b2a2e, roughness: 0.62, metalness: 0.1 });
  const railMat = new THREE.MeshStandardMaterial({ color: 0x4a4642, roughness: 0.45, metalness: 0.55 });
  const seatMat = new THREE.MeshStandardMaterial({ color: 0x5c2320, roughness: 0.75 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xc9a03c, roughness: 0.3, metalness: 0.85 });
  const hornMat = new THREE.MeshStandardMaterial({ color: 0xe8b83a, roughness: 0.4, metalness: 0.05 });

  const addMesh = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  };

  // =========================================================================
  // 底座：两条摇弧 + 横梁 + 框架（摇动时沿弧滚动）
  // =========================================================================
  const L = RIDE_LAYOUT;
  for (const side of [-1, 1]) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 12; i++) {
      const a = -L.railArc + (i / 12) * L.railArc * 2;
      pts.push(new THREE.Vector3(side * L.railX, -L.railR * Math.cos(a), L.railR * Math.sin(a)));
    }
    addMesh(taperedTube(pts, () => L.railTube, 26, 9), railMat, rocker);
  }
  // 横梁与框架
  for (const a of [-0.72, 0.72]) {
    const y = -L.railR * Math.cos(a), z = L.railR * Math.sin(a);
    const bar = addMesh(new THREE.CylinderGeometry(0.016, 0.016, L.railX * 2 + 0.04, 8), railMat, rocker, 0, y, z);
    bar.rotation.z = Math.PI / 2;
  }
  // 框架纵梁：从弧顶托起机身
  addMesh(new THREE.BoxGeometry(0.44, 0.07, 0.66), darkPlasticMat, rocker, 0, 0.1, 0.02);
  for (const side of [-1, 1]) {
    for (const zz of [-0.22, 0.26]) {
      addMesh(new THREE.CylinderGeometry(0.02, 0.024, 0.34, 8), darkPlasticMat, rocker, side * 0.19, 0.26, zz);
    }
  }
  // 电机壳：座下那台「心脏病」
  const motor = addMesh(new THREE.CylinderGeometry(0.13, 0.14, 0.16, 18), darkPlasticMat, rocker, 0, 0.3, -0.12);
  motor.rotation.x = 0.24;
  addMesh(new THREE.TorusGeometry(0.132, 0.012, 8, 22), railMat, rocker, 0, 0.36, -0.1).rotation.x = Math.PI / 2 + 0.24;

  // =========================================================================
  // 羊身：白胖椭球 = 机身
  // =========================================================================
  const body = addMesh(new THREE.SphereGeometry(1, 40, 30), bodyMat, rocker, 0, 0.46, 0.02);
  body.scale.set(0.3, 0.27, 0.42);

  // 头部：圆脸 + 短吻
  const head = new THREE.Group();
  head.position.set(0, 0.9, 0.36);
  rocker.add(head);
  const skull = addMesh(new THREE.SphereGeometry(0.225, 36, 28), bodyMat, head);
  skull.scale.set(1, 1.02, 0.96);
  const muzzle = addMesh(new THREE.SphereGeometry(0.12, 24, 18), bodyMat, head, 0, -0.07, 0.17);
  muzzle.scale.set(1.05, 0.8, 0.9);
  // 鼻孔两点
  for (const s of [-1, 1]) {
    addMesh(new THREE.SphereGeometry(0.016, 10, 8), darkPlasticMat, head, s * 0.045, -0.05, 0.27).scale.set(1, 0.7, 0.5);
  }
  // 大眼：卡通比例，占了半张脸
  for (const s of [-1, 1]) {
    const eye = addMesh(new THREE.SphereGeometry(0.055, 24, 18), new THREE.MeshPhysicalMaterial({
      map: eyeTex, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.06,
    }), head, s * 0.095, 0.075, 0.17);
    eye.scale.set(0.9, 1.12, 0.6);
    eye.rotation.y = s * 0.24;
  }
  // 黄角：向后卷的小弯角
  for (const s of [-1, 1]) {
    const hornPts = [
      new THREE.Vector3(s * 0.13, 0.2, -0.02),
      new THREE.Vector3(s * 0.19, 0.3, -0.08),
      new THREE.Vector3(s * 0.16, 0.33, -0.18),
      new THREE.Vector3(s * 0.1, 0.27, -0.22),
    ];
    addMesh(taperedTube(hornPts, (t) => 0.026 * (1 - t * 0.72), 14, 8), hornMat, head);
  }
  // 耳朵：两片扁椭球
  for (const s of [-1, 1]) {
    const ear = addMesh(new THREE.SphereGeometry(0.05, 14, 10), bodyMat, head, s * 0.2, 0.06, -0.06);
    ear.scale.set(0.5, 1, 0.36);
    ear.rotation.z = s * -0.5;
    ear.rotation.x = -0.3;
  }
  // 头顶那撮卷毛：五个球叠出一朵云
  const woolGeo = new THREE.SphereGeometry(1, 14, 12);
  for (const [wx, wy, wz, wr] of [[0, 0.24, 0.06, 0.062], [0.055, 0.22, 0.02, 0.05], [-0.055, 0.22, 0.02, 0.05], [0.03, 0.27, -0.03, 0.045], [-0.03, 0.27, -0.03, 0.045]] as const) {
    const w = addMesh(woolGeo, bodyMat, head, wx, wy, wz);
    w.scale.setScalar(wr);
  }
  // 颈铃：红绸带 + 金铃
  const collar = addMesh(new THREE.TorusGeometry(0.155, 0.02, 8, 26), new THREE.MeshStandardMaterial({ color: 0x8e2a22, roughness: 0.8 }), rocker, 0, 0.74, 0.24);
  collar.rotation.x = 1.25;
  const bellPivot = new THREE.Group();
  bellPivot.position.set(0, 0.66, 0.3);
  rocker.add(bellPivot);
  const bell = addMesh(new THREE.SphereGeometry(0.034, 18, 14), goldMat, bellPivot, 0, -0.03, 0);
  bell.scale.y = 0.92;
  addMesh(new THREE.BoxGeometry(0.05, 0.006, 0.012), darkPlasticMat, bellPivot, 0, -0.045, 0.028);
  addMesh(new THREE.TorusGeometry(0.035, 0.005, 6, 18), goldMat, bellPivot, 0, -0.012, 0).rotation.x = Math.PI / 2;

  // =========================================================================
  // 座舱：鞍座 + 靠背 + 扶手 + 脚踏 + 投币孔
  // =========================================================================
  const seat = addMesh(new THREE.SphereGeometry(1, 20, 14), seatMat, rocker, 0, L.seatY, L.seatZ);
  seat.scale.set(0.19, 0.045, 0.17);
  const backrest = addMesh(new THREE.SphereGeometry(1, 18, 12), seatMat, rocker, 0, 0.78, -0.22);
  backrest.scale.set(0.17, 0.14, 0.05);
  backrest.rotation.x = -0.22;

  // 扶手：U 形管，从机身两侧探出，皇帝双手握在这里
  const gripL = new THREE.Vector3(-L.gripX, L.gripY, L.gripZ);
  const gripR = new THREE.Vector3(L.gripX, L.gripY, L.gripZ);
  for (const [g, s] of [[gripL, -1], [gripR, 1]] as const) {
    const armPts = [
      new THREE.Vector3(s * 0.26, 0.5, 0.14),
      new THREE.Vector3(s * 0.28, 0.6, 0.2),
      g.clone(),
    ];
    addMesh(taperedTube(armPts, () => 0.016, 12, 8), railMat, rocker);
  }
  const crossbarPts = [
    gripL.clone(),
    new THREE.Vector3(-0.1, L.gripY + 0.02, L.gripZ + 0.03),
    new THREE.Vector3(0.1, L.gripY + 0.02, L.gripZ + 0.03),
    gripR.clone(),
  ];
  addMesh(taperedTube(crossbarPts, () => 0.014, 16, 8), railMat, rocker);
  // 握把胶套
  for (const g of [gripL, gripR]) {
    const grip = addMesh(new THREE.CylinderGeometry(0.021, 0.021, 0.075, 10), new THREE.MeshStandardMaterial({ color: 0x1f1d22, roughness: 0.85 }), rocker, g.x, g.y, g.z);
    grip.rotation.z = Math.PI / 2;
  }
  // 脚踏板
  addMesh(new THREE.BoxGeometry(0.3, 0.026, 0.15), darkPlasticMat, rocker, 0, L.footY, L.footZ);
  addMesh(new THREE.CylinderGeometry(0.014, 0.014, 0.3, 8), railMat, rocker, 0, L.footY + 0.09, L.footZ + 0.05).rotation.z = Math.PI / 2;

  // 投币孔：右侧机身上一块小铁牌
  const coinPlate = addMesh(new THREE.BoxGeometry(0.016, 0.13, 0.09), new THREE.MeshStandardMaterial({ color: 0x6e6a60, roughness: 0.4, metalness: 0.7 }), rocker, 0.295, 0.52, 0.12);
  coinPlate.rotation.y = 0.1;
  addMesh(new THREE.BoxGeometry(0.02, 0.05, 0.008), new THREE.MeshStandardMaterial({ color: 0x0a0a0c, roughness: 0.9 }), rocker, 0.3, 0.55, 0.12);

  // =========================================================================
  // 彩灯：绕机身一圈 + 角尖 + 座沿 + 弧端，共 24 颗
  // =========================================================================
  interface Led { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; base: THREE.Color; phase: number }
  const leds: Led[] = [];
  const ledGeo = new THREE.SphereGeometry(0.0135, 10, 8);
  const addLed = (x: number, y: number, z: number, ci: number) => {
    const mat = new THREE.MeshBasicMaterial({ color: LED_COLORS[ci % LED_COLORS.length], toneMapped: false });
    const m = new THREE.Mesh(ledGeo, mat);
    m.position.set(x, y, z);
    rocker.add(m);
    leds.push({ mesh: m, mat, base: new THREE.Color(LED_COLORS[ci % LED_COLORS.length]), phase: ci * 0.618 });
  };
  // 机身赤道一圈 10 颗
  for (let i = 0; i < 10; i++) {
    const th = (i / 10) * Math.PI * 2;
    addLed(Math.cos(th) * 0.305, 0.46, Math.sin(th) * 0.425 + 0.02, i);
  }
  // 吻根一圈 4 颗
  for (let i = 0; i < 4; i++) {
    const th = (i / 4) * Math.PI * 2 + 0.4;
    addLed(Math.cos(th) * 0.1, 0.86, 0.36 + Math.sin(th) * 0.12, i + 2);
  }
  // 角尖 2 颗、座沿 4 颗、弧端 4 颗、颈铃侧 2 颗
  addLed(-0.1, 1.17, 0.14, 4); addLed(0.1, 1.17, 0.14, 5);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    addLed(sx * 0.16, L.seatY + 0.02, L.seatZ + sz * 0.14, sx > 0 ? sz > 0 ? 1 : 3 : sz > 0 ? 5 : 0);
  }
  for (const side of [-1, 1]) {
    const aEnd = side * L.railArc;
    addLed(side * L.railX, -L.railR * Math.cos(aEnd) + 0.03, L.railR * Math.sin(aEnd), side > 0 ? 2 : 6);
    addLed(side * (L.railX + 0.02), -L.railR * Math.cos(aEnd * 0.5), L.railR * Math.sin(aEnd * 0.5), side > 0 ? 3 : 7);
  }

  // 三只真点光源：红绿蓝各占一角，把彩灯光拖到地上
  const lights: THREE.PointLight[] = [];
  for (const [lx, ly, lz, ci] of [[0.26, 0.52, 0.3, 0], [-0.26, 0.52, -0.05, 1], [0, 0.95, 0.46, 2]] as const) {
    const pl = new THREE.PointLight(LED_COLORS[ci], 0, 3.6, 2);
    pl.position.set(lx, ly, lz);
    rocker.add(pl);
    lights.push(pl);
  }

  // =========================================================================
  // 每帧更新
  // =========================================================================
  const mount = new THREE.Group();
  mount.position.set(0, L.seatY + 0.035, L.seatZ);
  rocker.add(mount);

  const bellSpring = new Spring(46, 3.4);
  const headSpring = new Spring(70, 5.0);

  const update = (dt: number, rock: RockSample, t: number, runElapsed: number): void => {
    // 摇动：绕底座轴（原点）转
    rocker.rotation.x = rock.theta;
    rocker.rotation.z = rock.yaw;
    rocker.position.y = rock.bounce;

    // 铃铛与羊头：被角速度甩着的二级运动
    const bellA = bellSpring.step(-rock.omega * 0.06, dt, rock.alpha * 0.012);
    bellPivot.rotation.x = bellA;
    bellPivot.rotation.z = bellSpring.step(0, dt, rock.alpha * 0.006) * 0.5;
    const headA = headSpring.step(-rock.omega * 0.045, dt, rock.alpha * 0.008);
    head.rotation.x = headA;
    head.rotation.z = headSpring.step(0, dt, -rock.omega * 0.01) * 0.4;

    // 彩灯：花样轮换 + 每颗独立亮度；亮度>0.5 的灯把颜色推过 1 供 bloom 起爆
    const mode = ledModeAt(t, runElapsed);
    let sum0 = 0, sum1 = 0, sum2 = 0;
    for (let i = 0; i < leds.length; i++) {
      const led = leds[i];
      const b = ledBrightness(mode, t + led.phase * 2.4, i, leds.length);
      const boost = b > 0.55 ? 1.6 + b * 1.6 : 0.35 + b * 0.5;
      led.mat.color.copy(led.base).multiplyScalar(boost);
      const bucket = i % 3;
      if (bucket === 0) sum0 += b; else if (bucket === 1) sum1 += b; else sum2 += b;
    }
    // 点光源跟着各自片区平均亮度呼吸
    lights[0].intensity = 0.25 + sum0 * 1.5;
    lights[1].intensity = 0.25 + sum1 * 1.5;
    lights[2].intensity = 0.2 + sum2 * 1.3;
  };

  return { group, rocker, mount, update, lights };
}