/**
 * 秦始皇：玄色衮服 + 金云龙纹、十二旒冕冠、玉组佩、非几何化的面孔。
 * 头部由球面高斯雕出鼻梁、眼窝、眉骨、唇区与下颌；眼眉口唇为有机曲线。
 */
import * as THREE from 'three';
import { skinTexture, robeTexture, jadeTexture, goldTexture } from './textures';

export interface EmperorHandles {
  group: THREE.Group;
  head: THREE.Group;
  tassels: THREE.Group[];
  pendant: THREE.Group;
  ears: THREE.Mesh[];
  eyes: { left: THREE.Group; right: THREE.Group; lidL: THREE.Mesh; lidR: THREE.Mesh };
}

const SKIN_C = 0xd9a077;
const BROWN = 0x3d2c20;
const GOLD = 0xd8ab54;
const GOLD_DEEP = 0xa97f36;

function organicSphere(radius: number, wobble = 0.08, detail = 3): THREE.SphereGeometry {
  const geo = new THREE.SphereGeometry(radius, 48, 36);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const d = v.clone().normalize();
    const n = Math.sin(d.x * 7.3 + 1.2) * Math.sin(d.y * 5.1 + 0.4) * Math.sin(d.z * 6.7 + 2.1);
    const s = 1 + n * wobble;
    pos.setXYZ(i, d.x * radius * s, d.y * radius * s, d.z * radius * s);
  }
  geo.computeVertexNormals();
  return geo;
}

/** 头颅高斯雕刻：鼻梁、眼窝、颧骨、眉骨、下颌 */
function sculptHead(): THREE.SphereGeometry {
  const geo = new THREE.SphereGeometry(0.185, 96, 72);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const gauss = (x: number, y: number, z: number, cx: number, cy: number, cz: number, w: number) => {
    const dx = x - cx;
    const dy = y - cy;
    const dz = z - cz;
    return Math.exp(-(dx * dx + dy * dy + dz * dz) / (2 * w * w));
  };
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = v.clone().normalize();
    let disp = 0;
    // 鼻梁：沿 +z 方向一条竖直高斯脊
    disp += 0.034 * gauss(n.x, n.y, n.z, 0, 0.03, 1.0, 0.075);
    // 鼻尖（更高的一点）
    disp += 0.02 * gauss(n.x, n.y, n.z, 0, -0.02, 1.0, 0.05);
    // 眉骨：两道横脊
    disp += 0.016 * gauss(n.x, n.y, n.z, -0.11, 0.11, 0.82, 0.085);
    disp += 0.016 * gauss(n.x, n.y, n.z, 0.11, 0.11, 0.82, 0.085);
    // 眼窝：凹陷
    disp -= 0.016 * gauss(n.x, n.y, n.z, -0.115, 0.035, 0.72, 0.09);
    disp -= 0.016 * gauss(n.x, n.y, n.z, 0.115, 0.035, 0.72, 0.09);
    // 颧骨：两侧隆起
    disp += 0.02 * gauss(n.x, n.y, n.z, -0.19, -0.06, 0.6, 0.11);
    disp += 0.02 * gauss(n.x, n.y, n.z, 0.19, -0.06, 0.6, 0.11);
    // 下唇区与下颌：略突出
    disp += 0.014 * gauss(n.x, n.y, n.z, 0, -0.13, 0.9, 0.085);
    // 下颌宽度：y 负方向横向拉宽
    const chin = Math.max(0, -n.y - 0.15) * 0.9;
    v.x *= 1 + chin * 0.09;
    v.z *= 1 + chin * 0.02;
    v.multiplyScalar(1 + disp);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** 有机曲线管（眉毛、胡须） */
function tubeAlong(points: THREE.Vector3[], radius: number, segs = 40): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points);
  const geo = new THREE.TubeGeometry(curve, segs, radius, 8, false);
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: BROWN, roughness: 0.85 }));
  return mesh;
}

function makeEye(mirror: boolean): { group: THREE.Group; lid: THREE.Mesh } {
  const g = new THREE.Group();
  // 白眼球：微变形扁球（非几何化）
  const scleraGeo = new THREE.SphereGeometry(0.052, 24, 18);
  const spos = scleraGeo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < spos.count; i++) {
    v.fromBufferAttribute(spos, i);
    const w = 1 + Math.sin(v.x * 40 + v.y * 30) * 0.05;
    spos.setXYZ(i, v.x * w, v.y * w, v.z * w * 0.62);
  }
  scleraGeo.computeVertexNormals();
  const sclera = new THREE.Mesh(scleraGeo, new THREE.MeshStandardMaterial({ color: 0xf3efe8, roughness: 0.32, metalness: 0, envMapIntensity: 0.6 }));
  const iris = new THREE.Mesh(new THREE.CircleGeometry(0.024, 20), new THREE.MeshStandardMaterial({ color: 0x2c1e12, roughness: 0.35, emissive: 0x0a0603, emissiveIntensity: 0.4 }));
  iris.position.z = 0.0305;
  const irisRing = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.0035, 8, 24), new THREE.MeshStandardMaterial({ color: 0xc9a35a, metalness: 0.85, roughness: 0.35 }));
  irisRing.position.z = 0.0305;
  const glint = new THREE.Mesh(new THREE.SphereGeometry(0.0075, 10, 8), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 1.4, roughness: 0.2 }));
  glint.position.set(0.008, 0.01, 0.032);
  // 眼睑（上眼睑）：一条有机弧
  const lidCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.05, 0.012, 0.014),
    new THREE.Vector3(0, 0.045, 0.024),
    new THREE.Vector3(0.05, 0.012, 0.014),
  ]);
  const lidGeo = new THREE.TubeGeometry(lidCurve, 24, 0.013, 8, false);
  const lid = new THREE.Mesh(lidGeo, new THREE.MeshStandardMaterial({ color: 0xc58a5f, roughness: 0.55 }));
  lid.rotation.x = 0.28;
  g.add(sclera, iris, irisRing, glint, lid);
  g.scale.set(1, 0.82, 1);
  if (mirror) g.scale.x *= -1;
  return { group: g, lid };
}

export function buildEmperor(): EmperorHandles {
  const group = new THREE.Group();
  const skinTex = skinTexture();
  const robeTex = robeTexture();
  const goldTex = goldTexture();
  const jadeTex = jadeTexture();

  const skinMat = new THREE.MeshStandardMaterial({ map: skinTex, color: SKIN_C, roughness: 0.52, metalness: 0, envMapIntensity: 0.55, bumpMap: skinTex, bumpScale: 0.6 });
  const robeMat = new THREE.MeshStandardMaterial({ map: robeTex, color: 0x2b3350, roughness: 0.78, metalness: 0.08, envMapIntensity: 0.5 });
  const goldMat = new THREE.MeshStandardMaterial({ map: goldTex, metalness: 0.92, roughness: 0.3, envMapIntensity: 1.5, color: 0xe3bd6a });
  const darkGold = new THREE.MeshStandardMaterial({ color: 0x8a6a30, metalness: 0.9, roughness: 0.42, envMapIntensity: 1.2 });
  const jadeMat = new THREE.MeshStandardMaterial({ map: jadeTex, color: 0x6fae8f, roughness: 0.28, metalness: 0.08, emissive: 0x14583f, emissiveIntensity: 0.32, envMapIntensity: 1.15 });
  const clothMat = new THREE.MeshStandardMaterial({ color: 0x1a1e30, roughness: 0.85, metalness: 0.05, envMapIntensity: 0.4 });

  // —— 身体：玄色衮服 ——
  const body = new THREE.Group();
  const skirt = new THREE.Mesh(new THREE.LatheGeometry([
    new THREE.Vector2(0.36, -0.34),
    new THREE.Vector2(0.27, -0.1),
    new THREE.Vector2(0.21, 0.04),
  ], 36), robeMat);
  skirt.position.y = 0.14;
  const torso = new THREE.Mesh(new THREE.LatheGeometry([
    new THREE.Vector2(0.215, 0.02),
    new THREE.Vector2(0.225, 0.16),
    new THREE.Vector2(0.26, 0.36),
    new THREE.Vector2(0.235, 0.46),
    new THREE.Vector2(0.14, 0.54),
  ], 36), robeMat);
  const shoulders = new THREE.Mesh(organicSphere(0.26, 0.06), robeMat);
  shoulders.scale.set(1.3, 0.62, 0.95);
  shoulders.position.y = 0.44;
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.04, 12, 32), goldMat);
  collar.rotation.x = Math.PI / 2 - 0.32;
  collar.position.y = 0.52;
  const chestMed = new THREE.Mesh(new THREE.CircleGeometry(0.075, 24), new THREE.MeshStandardMaterial({ map: goldTex, metalness: 0.92, roughness: 0.3, envMapIntensity: 1.5, color: 0xe3bd6a }));
  chestMed.position.set(0, 0.34, 0.222);
  chestMed.rotation.x = 0.06;
  // 玉带 + 龙头扣
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.225, 0.035, 10, 32), goldMat);
  belt.rotation.x = Math.PI / 2;
  belt.position.y = 0.06;
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.09, 0.045), darkGold);
  buckle.position.set(0, 0.06, 0.225);
  const buckleGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.028, 0), jadeMat);
  buckleGem.position.set(0, 0.06, 0.25);
  body.add(skirt, torso, shoulders, collar, chestMed, belt, buckle, buckleGem);
  for (const m of body.children) m.castShadow = true;

  // —— 宽袖 + 前臂 + 双手 ——
  const mkSleeve = (side: number) => {
    const sleeve = new THREE.Group();
    // 袖筒：锥形（上宽下窄... 实际是宽松下垂）
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.075, 0.34, 16), robeMat);
    cone.position.set(0, -0.17, 0);
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.02, 10, 20), goldMat);
    cuff.position.set(0, -0.33, 0);
    cuff.rotation.x = Math.PI / 2;
    const cuff2 = cuff.clone();
    cuff2.position.set(0, -0.31, 0);
    sleeve.add(cone, cuff, cuff2);
    // 前臂（在袖下伸出）
    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.22, 8, 14), clothMat);
    forearm.position.set(0, -0.42, 0.1);
    forearm.rotation.x = 1.1;
    sleeve.add(forearm);
    // 手：微变形扁球 + 四指
    const hand = new THREE.Mesh(organicSphere(0.052, 0.1), skinMat);
    hand.scale.set(1, 0.62, 1.35);
    hand.position.set(0, -0.5, 0.24);
    hand.rotation.x = -0.4;
    sleeve.add(hand);
    for (let f = 0; f < 3; f++) {
      const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.05, 6, 8), skinMat);
      finger.position.set((f - 1) * 0.02, -0.5, 0.3);
      finger.rotation.x = Math.PI / 2 - 0.35;
      sleeve.add(finger);
    }
    sleeve.position.set(side * 0.3, 0.42, 0.02);
    sleeve.rotation.set(-0.5, 0, side * -0.42);
    sleeve.userData.side = side;
    return sleeve;
  };
  const sleeveL = mkSleeve(-1);
  const sleeveR = mkSleeve(1);
  body.add(sleeveL, sleeveR);

  // —— 头 ——
  const head = new THREE.Group();
  head.position.set(0, 0.56, 0);
  const skull = new THREE.Mesh(sculptHead(), skinMat);
  skull.castShadow = true;
  head.add(skull);

  // 耳朵：微变形扁形，略外凸
  const earGeo = new THREE.SphereGeometry(0.05, 18, 14);
  const esh = earGeo.attributes.position as THREE.BufferAttribute;
  const ev = new THREE.Vector3();
  for (let i = 0; i < esh.count; i++) {
    ev.fromBufferAttribute(esh, i);
    const s = 1 + Math.sin(ev.y * 30) * 0.08;
    esh.setXYZ(i, ev.x * s, ev.y * 1.25 * s, ev.z * 0.5);
  }
  earGeo.computeVertexNormals();
  const earL = new THREE.Mesh(earGeo, skinMat);
  earL.position.set(-0.176, 0.01, 0.0);
  earL.rotation.z = 0.25;
  const earR = earL.clone();
  earR.position.x = 0.176;
  earR.rotation.z = -0.25;
  head.add(earL, earR);

  // 眼睛
  const eyeL = makeEye(false);
  eyeL.group.position.set(-0.062, 0.025, 0.153);
  const eyeR = makeEye(true);
  eyeR.group.position.set(0.062, 0.025, 0.153);
  head.add(eyeL.group, eyeR.group);

  // 眉毛：有机曲线
  const browL = tubeAlong([
    new THREE.Vector3(-0.115, 0.095, 0.155),
    new THREE.Vector3(-0.065, 0.115, 0.168),
    new THREE.Vector3(-0.02, 0.105, 0.162),
  ], 0.012);
  const browR = tubeAlong([
    new THREE.Vector3(0.115, 0.095, 0.155),
    new THREE.Vector3(0.065, 0.115, 0.168),
    new THREE.Vector3(0.02, 0.105, 0.162),
  ], 0.012);
  head.add(browL, browR);

  // 唇：上下两片扁球，轻微形变
  const lipMat = new THREE.MeshStandardMaterial({ color: 0x9c4a44, roughness: 0.42, metalness: 0, envMapIntensity: 0.55 });
  const upperLip = new THREE.Mesh(organicSphere(0.042, 0.14), lipMat);
  upperLip.scale.set(1.45, 0.4, 0.62);
  upperLip.position.set(0, -0.058, 0.168);
  const lowerLip = new THREE.Mesh(organicSphere(0.036, 0.14), lipMat);
  lowerLip.scale.set(1.15, 0.46, 0.58);
  lowerLip.position.set(0, -0.082, 0.164);
  head.add(upperLip, lowerLip);

  // 胡须：一缕细长曲线 + 须下轻薄
  const mustache = tubeAlong([
    new THREE.Vector3(-0.062, -0.045, 0.165),
    new THREE.Vector3(0, -0.038, 0.172),
    new THREE.Vector3(0.062, -0.045, 0.165),
  ], 0.006);
  const beard = new THREE.Mesh(new THREE.SphereGeometry(0.088, 24, 18), new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 0.95, envMapIntensity: 0.25 }));
  beard.scale.set(0.9, 0.62, 0.42);
  beard.position.set(0, -0.118, 0.152);
  head.add(mustache, beard);

  // —— 冕冠 ——
  const crown = new THREE.Group();
  crown.position.set(0, 0.155, -0.01);
  // 冠体：微变形高台
  const crownBase = new THREE.Mesh(new THREE.LatheGeometry([
    new THREE.Vector2(0.155, 0),
    new THREE.Vector2(0.165, 0.03),
    new THREE.Vector2(0.15, 0.075),
    new THREE.Vector2(0.135, 0.11),
  ], 28), goldMat);
  crownBase.castShadow = true;
  const crownBrim = new THREE.Mesh(new THREE.TorusGeometry(0.172, 0.022, 10, 28), goldMat);
  crownBrim.rotation.x = Math.PI / 2;
  crownBrim.position.y = 0.008;
  const crownBand = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.026, 10, 28), jadeMat);
  crownBand.rotation.x = Math.PI / 2;
  crownBand.position.y = 0.045;
  const crownTop = new THREE.Mesh(new THREE.LatheGeometry([
    new THREE.Vector2(0.135, 0.11),
    new THREE.Vector2(0.1, 0.155),
    new THREE.Vector2(0.055, 0.185),
    new THREE.Vector2(0.02, 0.2),
  ], 28), goldMat);
  crownTop.castShadow = true;
  const crownJewel = new THREE.Mesh(new THREE.OctahedronGeometry(0.035, 0), jadeMat);
  crownJewel.position.y = 0.215;
  crown.add(crownBase, crownBrim, crownBand, crownTop, crownJewel);
  head.add(crown);

  // 旒：左右各 6 条，每条 4 珠 + 羽
  const tassels: THREE.Group[] = [];
  for (let i = 0; i < 6; i++) {
    for (const side of [-1, 1] as const) {
      const tassel = new THREE.Group();
      const z = -0.095 + i * 0.038;
      tassel.position.set(side * 0.152, 0.02, z);
      let y = 0;
      for (let b = 0; b < 4; b++) {
        const bead = new THREE.Mesh(new THREE.SphereGeometry(0.021 - b * 0.0028, 12, 10), b % 2 === 0 ? jadeMat : goldMat);
        bead.position.y = y - 0.03;
        tassel.add(bead);
        y -= 0.048;
      }
      const feather = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.12, 8), new THREE.MeshStandardMaterial({ color: 0xc98a3a, metalness: 0.5, roughness: 0.4, envMapIntensity: 1.1 }));
      feather.position.y = y - 0.09;
      feather.rotation.x = Math.PI;
      tassel.add(feather);
      crown.add(tassel);
      tassels.push(tassel);
    }
  }

  // —— 玉组佩 ——
  const pendant = new THREE.Group();
  pendant.position.set(0, 0.47, 0.235);
  const string = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.17, 6), new THREE.MeshStandardMaterial({ color: 0x7a6430, roughness: 0.7 }));
  string.position.y = -0.085;
  const jadePendant = new THREE.Mesh(new THREE.LatheGeometry([
    new THREE.Vector2(0.012, 0),
    new THREE.Vector2(0.052, 0.05),
    new THREE.Vector2(0.036, 0.11),
    new THREE.Vector2(0.01, 0.15),
  ], 20), jadeMat);
  jadePendant.position.y = -0.2;
  jadePendant.castShadow = true;
  pendant.add(string, jadePendant);
  body.add(pendant);

  body.add(head);
  group.add(body);

  // 阴影
  group.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = true;
      o.receiveShadow = false;
    }
  });

  return {
    group,
    head,
    tassels,
    pendant,
    ears: [earL, earR],
    eyes: { left: eyeL.group, right: eyeR.group, lidL: eyeL.lid, lidR: eyeR.lid },
  };
}
