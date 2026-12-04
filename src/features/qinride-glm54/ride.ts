// 喜羊羊摇摇车：劣质玻璃钢小羊 + 做旧塑料 + 追逐彩灯 + 双弹簧底座。
// 投币之后整头羊都是活的。
import * as THREE from 'three';
import { makePlasticSkin, makeSticker } from './textures';
import { Spring1, damp, noise1, TAU } from './util';

export interface Ride {
  root: THREE.Group;
  /** 摇摆枢轴：车身（含皇帝）都挂它下面 */
  pivot: THREE.Group;
  /** 皇帝根节点应放的枢轴内坐标 */
  seatPos: { y: number; z: number };
  /** 车把握位（枢轴内坐标），供建模对齐 */
  gripPos: { x: number; y: number; z: number };
  footrestPos: { x: number; y: number; z: number };
  /** 彩灯点光（投币后变色的那盏） */
  bulbLight: THREE.PointLight;
  update(dt: number, t: number, swing: number, amplitude: number): void;
  insertCoin(t: number): void;
  dispose(): void;
}

const BULB_PALETTE: ReadonlyArray<readonly [number, number, number]> = [
  [1.0, 0.18, 0.14], [1.0, 0.62, 0.1], [0.3, 1.0, 0.28], [0.15, 0.8, 1.0], [1.0, 0.2, 0.75], [0.85, 1.0, 0.2],
];

export function createRide(): Ride {
  const disposables: Array<{ dispose(): void }> = [];
  const track = <T extends { dispose(): void }>(x: T): T => { disposables.push(x); return x; };
  const root = new THREE.Group();

  // ---------- 材质 ----------
  const whiteSkin = makePlasticSkin(42, 0.05, 0.8, 101);
  const whiteMat = track(new THREE.MeshPhysicalMaterial({
    map: track(whiteSkin.map), roughnessMap: track(whiteSkin.rough), roughness: 0.5,
    clearcoat: 0.55, clearcoatRoughness: 0.4, color: 0xf2ecdc,
  }));
  const blueSkin = makePlasticSkin(218, 0.55, 0.4, 102);
  const blueMat = track(new THREE.MeshPhysicalMaterial({
    map: track(blueSkin.map), roughnessMap: track(blueSkin.rough), roughness: 0.48,
    clearcoat: 0.5, clearcoatRoughness: 0.42, color: 0xeaf2ff,
  }));
  const redSkin = makePlasticSkin(8, 0.68, 0.42, 103);
  const redMat = track(new THREE.MeshPhysicalMaterial({
    map: track(redSkin.map), roughnessMap: track(redSkin.rough), roughness: 0.5,
    clearcoat: 0.45, clearcoatRoughness: 0.45, color: 0xffe9e2,
  }));
  const yellowSkin = makePlasticSkin(44, 0.7, 0.52, 104);
  const yellowMat = track(new THREE.MeshPhysicalMaterial({
    map: track(yellowSkin.map), roughnessMap: track(yellowSkin.rough), roughness: 0.46,
    clearcoat: 0.5, clearcoatRoughness: 0.4, color: 0xfff4dc,
  }));
  const blackMat = track(new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.35, metalness: 0.1 }));
  const chromeMat = track(new THREE.MeshStandardMaterial({ color: 0x9aa2ac, metalness: 0.95, roughness: 0.22 }));
  const pupilMat = track(new THREE.MeshStandardMaterial({ color: 0x140d08, roughness: 0.25 }));
  const darkMat = track(new THREE.MeshStandardMaterial({ color: 0x2a2018, roughness: 0.6 }));

  // ---------- 底座 ----------
  const base = new THREE.Group();
  root.add(base);
  const baseGeo = track(new THREE.BoxGeometry(0.98, 0.5, 0.74));
  const baseMesh = new THREE.Mesh(baseGeo, redMat);
  baseMesh.position.y = 0.25;
  baseMesh.castShadow = true;
  baseMesh.receiveShadow = true;
  base.add(baseMesh);
  const baseTrimGeo = track(new THREE.BoxGeometry(1.0, 0.05, 0.76));
  const baseTrim = new THREE.Mesh(baseTrimGeo, yellowMat);
  baseTrim.position.y = 0.485;
  base.add(baseTrim);
  const baseFootGeo = track(new THREE.BoxGeometry(1.04, 0.03, 0.8));
  const baseFoot = new THREE.Mesh(baseFootGeo, blackMat);
  baseFoot.position.y = 0.015;
  base.add(baseFoot);

  // 正面：投币口 + 大红按钮 + 退币口
  const coinPlate = new THREE.Mesh(track(new THREE.BoxGeometry(0.4, 0.26, 0.02)), yellowMat);
  coinPlate.position.set(0, 0.3, 0.375);
  base.add(coinPlate);
  const slot = new THREE.Mesh(track(new THREE.BoxGeometry(0.016, 0.09, 0.05)), blackMat);
  slot.position.set(-0.1, 0.33, 0.38);
  base.add(slot);
  const slotFrame = new THREE.Mesh(track(new THREE.BoxGeometry(0.05, 0.13, 0.055)), chromeMat);
  slotFrame.position.set(-0.1, 0.33, 0.375);
  base.add(slotFrame);
  const buttonBase = new THREE.Mesh(track(new THREE.CylinderGeometry(0.055, 0.06, 0.03, 20)), blackMat);
  buttonBase.rotation.x = Math.PI / 2;
  buttonBase.position.set(0.1, 0.33, 0.382);
  base.add(buttonBase);
  const startBtnMat = track(new THREE.MeshPhysicalMaterial({
    color: 0xff2233, emissive: 0xff3344, emissiveIntensity: 0.55, roughness: 0.3, clearcoat: 1,
  }));
  const startBtn = new THREE.Mesh(track(new THREE.SphereGeometry(0.048, 20, 14, 0, TAU, 0, Math.PI / 2)), startBtnMat);
  startBtn.rotation.x = Math.PI / 2;
  startBtn.position.set(0.1, 0.33, 0.395);
  base.add(startBtn);
  const coinRet = new THREE.Mesh(track(new THREE.CylinderGeometry(0.028, 0.028, 0.02, 16)), chromeMat);
  coinRet.rotation.x = Math.PI / 2;
  coinRet.position.set(0, 0.22, 0.385);
  base.add(coinRet);
  // 侧面贴纸
  const stickerMaps = [
    makeSticker('喜羊羊', '壹圆·摇一摇', '#2e6fd8', '#fff8e0', 111),
    makeSticker('摇摇车', '排队勿挤', '#c8323a', '#fff3d6', 112),
  ];
  for (const [i, m] of stickerMaps.entries()) {
    const mat = track(new THREE.MeshStandardMaterial({ map: track(m), roughness: 0.55 }));
    const st = new THREE.Mesh(track(new THREE.PlaneGeometry(0.52, 0.42)), mat);
    st.position.set(i === 0 ? 0.495 : -0.495, 0.28, 0.05);
    st.rotation.y = i === 0 ? Math.PI / 2 : -Math.PI / 2;
    base.add(st);
  }

  // ---------- 弹簧与摇板 ----------
  const pivot = new THREE.Group();
  pivot.position.y = 0.58;
  root.add(pivot);

  const springPts: THREE.Vector3[] = [];
  const SPRING_TURNS = 7;
  for (let i = 0; i <= 80; i++) {
    const u = i / 80;
    springPts.push(new THREE.Vector3(Math.cos(u * TAU * SPRING_TURNS) * 0.062, u * 0.3, Math.sin(u * TAU * SPRING_TURNS) * 0.062));
  }
  const springCurve = new THREE.CatmullRomCurve3(springPts);
  const springGeo = track(new THREE.TubeGeometry(springCurve, 120, 0.016, 8));
  const springMat = track(new THREE.MeshStandardMaterial({ color: 0x55575e, metalness: 0.85, roughness: 0.5 }));
  for (const sz of [-0.2, 0.2]) {
    const sp = new THREE.Mesh(springGeo, springMat);
    sp.position.set(0, -0.1, sz);
    sp.castShadow = true;
    pivot.add(sp);
  }
  const chassisGeo = track(new THREE.BoxGeometry(0.78, 0.06, 0.64));
  const chassis = new THREE.Mesh(chassisGeo, blueMat);
  chassis.position.y = 0.235;
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  pivot.add(chassis);

  // ---------- 羊身 ----------
  const goat = new THREE.Group();
  goat.position.set(0, 0.275, -0.14);
  goat.rotation.x = -0.16; // 经典后仰
  pivot.add(goat);

  const bodyGeo = track(new THREE.SphereGeometry(1, 32, 24));
  bodyGeo.scale(0.3, 0.26, 0.4);
  const body = new THREE.Mesh(bodyGeo, whiteMat);
  body.position.set(0, 0.36, 0);
  body.castShadow = true;
  goat.add(body);
  // 肚皮
  const bellyGeo = track(new THREE.SphereGeometry(1, 24, 18));
  bellyGeo.scale(0.24, 0.19, 0.33);
  const belly = new THREE.Mesh(bellyGeo, blueMat);
  belly.position.set(0, 0.32, 0.02);
  goat.add(belly);
  // 鞍座：蓝色的凹面垫
  const saddleGeo = track(new THREE.SphereGeometry(1, 24, 16, 0, TAU, 0, Math.PI / 2));
  saddleGeo.scale(0.24, 0.1, 0.3);
  const saddle = new THREE.Mesh(saddleGeo, blueMat);
  saddle.position.set(0, 0.56, -0.06);
  saddle.castShadow = true;
  goat.add(saddle);
  // 鞍上毯边
  const saddleTrim = new THREE.Mesh(track(new THREE.TorusGeometry(0.26, 0.014, 8, 24)), redMat);
  saddleTrim.rotation.x = Math.PI / 2;
  saddleTrim.position.set(0, 0.585, -0.06);
  saddleTrim.scale.set(1, 1, 1.2);
  goat.add(saddleTrim);

  // 四条小短腿：蹲坐姿势
  const legGeo = track(new THREE.CapsuleGeometry(0.055, 0.16, 4, 10));
  const legPose: Array<[number, number, number]> = [
    [0.17, 0.16, 0.24], [-0.17, 0.16, 0.24], [0.19, 0.16, -0.26], [-0.19, 0.16, -0.26],
  ];
  for (const [lx, ly, lz] of legPose) {
    const leg = new THREE.Mesh(legGeo, whiteMat);
    leg.position.set(lx, ly, lz);
    leg.rotation.x = lz > 0 ? 0.5 : -0.5;
    leg.castShadow = true;
    goat.add(leg);
    const hoof = new THREE.Mesh(track(new THREE.SphereGeometry(0.05, 10, 8)), yellowMat);
    hoof.position.set(lx, 0.02, lz + (lz > 0 ? 0.1 : -0.1));
    goat.add(hoof);
  }

  // 尾巴绒球
  const tail = new THREE.Mesh(track(new THREE.SphereGeometry(0.075, 14, 12)), whiteMat);
  tail.position.set(0, 0.48, -0.4);
  goat.add(tail);

  // 头：独立组，带滞后弹簧
  const headSpring = new Spring1(0, 60, 9);
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.68, 0.3);
  headGroup.rotation.x = 0.22;
  goat.add(headGroup);
  const headGeo = track(new THREE.SphereGeometry(0.23, 36, 28));
  headGeo.scale(1, 0.92, 0.96);
  const head = new THREE.Mesh(headGeo, whiteMat);
  head.castShadow = true;
  headGroup.add(head);
  // 脸口鼻：奶黄色椭圆吻部，让脸从白头上读出来
  const muzzleMat = track(new THREE.MeshPhysicalMaterial({
    map: track(makePlasticSkin(45, 0.25, 0.72, 105).map), roughness: 0.5,
    clearcoat: 0.4, color: 0xfff2dd,
  }));
  const muzzleGeo = track(new THREE.SphereGeometry(1, 20, 16));
  muzzleGeo.scale(0.145, 0.1, 0.12);
  const muzzle = new THREE.Mesh(muzzleGeo, muzzleMat);
  muzzle.position.set(0, -0.062, 0.18);
  headGroup.add(muzzle);
  const noseGeo = track(new THREE.SphereGeometry(0.032, 12, 10));
  const nose = new THREE.Mesh(noseGeo, darkMat);
  nose.position.set(0, -0.028, 0.3);
  headGroup.add(nose);
  // 微笑
  const smileCurve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-0.09, -0.11, 0.235),
    new THREE.Vector3(0, -0.17, 0.26),
    new THREE.Vector3(0.09, -0.11, 0.235),
  );
  const smile = new THREE.Mesh(track(new THREE.TubeGeometry(smileCurve, 14, 0.012, 8)), darkMat);
  headGroup.add(smile);
  // 大眼睛：白球 + 深色描边 + 棕虹膜 + 高光（要凸出头表面）
  for (const sx of [-1, 1]) {
    const outline = new THREE.Mesh(track(new THREE.SphereGeometry(0.058, 18, 14)), pupilMat);
    outline.position.set(sx * 0.082, 0.058, 0.175);
    outline.scale.z = 0.6;
    headGroup.add(outline);
    const eye = new THREE.Mesh(track(new THREE.SphereGeometry(0.05, 20, 16)), track(new THREE.MeshStandardMaterial({ color: 0xf6f1e4, roughness: 0.3 })));
    eye.position.set(sx * 0.082, 0.058, 0.183);
    eye.scale.z = 0.75;
    headGroup.add(eye);
    const iris = new THREE.Mesh(track(new THREE.SphereGeometry(0.026, 14, 12)), track(new THREE.MeshStandardMaterial({ color: 0x5a3a1e, roughness: 0.25 })));
    iris.position.set(sx * 0.01, 0.004, 0.034);
    eye.add(iris);
    const pupil = new THREE.Mesh(track(new THREE.SphereGeometry(0.014, 10, 8)), pupilMat);
    pupil.position.set(sx * 0.01, 0.004, 0.045);
    eye.add(pupil);
    const glint = new THREE.Mesh(track(new THREE.SphereGeometry(0.007, 8, 6)), track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.1 })));
    glint.position.set(sx * 0.018, 0.02, 0.043);
    eye.add(glint);
    // 小粗眉
    const brow = new THREE.Mesh(track(new THREE.TorusGeometry(0.044, 0.01, 8, 14, Math.PI * 0.7)), darkMat);
    brow.position.set(sx * 0.085, 0.125, 0.19);
    brow.rotation.set(-0.3, 0, sx * -0.5 + Math.PI * 0.15);
    headGroup.add(brow);
  }
  // 耳朵：小椭圆片，贴在头侧
  const earGeo = track(new THREE.SphereGeometry(0.09, 14, 12));
  earGeo.scale(0.45, 1.0, 0.28);
  const earInnerMat = track(new THREE.MeshStandardMaterial({ color: 0xdba0a0, roughness: 0.5 }));
  for (const sx of [-1, 1]) {
    const ear = new THREE.Mesh(earGeo, whiteMat);
    ear.position.set(sx * 0.2, 0.12, 0.03);
    ear.rotation.z = sx * -0.55;
    ear.rotation.y = sx * 0.3;
    headGroup.add(ear);
    const earIn = new THREE.Mesh(earGeo, earInnerMat);
    earIn.position.set(sx * 0.212, 0.125, 0.045);
    earIn.scale.setScalar(0.68);
    earIn.rotation.copy(ear.rotation);
    headGroup.add(earIn);
  }
  // 羊角：黄褐螺旋，盘在脸颊两侧
  const hornMat = yellowMat;
  for (const sx of [-1, 1]) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 30; i++) {
      const u = i / 30;
      const ang = u * Math.PI * 1.35;
      const rad = 0.13 * (1 - u * 0.55);
      pts.push(new THREE.Vector3(
        sx * (0.16 + Math.sin(ang) * rad),
        0.16 + u * 0.1 - (1 - Math.cos(ang)) * rad * 0.55,
        0.08 - u * 0.16,
      ));
    }
    const hornCurve = new THREE.CatmullRomCurve3(pts);
    const horn = new THREE.Mesh(track(new THREE.TubeGeometry(hornCurve, 32, 0.03 * 1, 10)), hornMat);
    horn.castShadow = true;
    headGroup.add(horn);
    const hornTip = new THREE.Mesh(track(new THREE.SphereGeometry(0.024, 10, 8)), hornMat);
    hornTip.position.copy(pts[pts.length - 1]);
    headGroup.add(hornTip);
  }
  // 顶上绒毛团 + 额前卷
  const tuftMat = track(new THREE.MeshStandardMaterial({ color: 0xf5efe0, roughness: 0.65 }));
  for (const [tx, ty, tz, tr] of [[0, 0.24, 0.02, 0.075], [0.05, 0.2, -0.04, 0.06], [-0.05, 0.2, -0.04, 0.06], [0, 0.15, 0.14, 0.05]] as const) {
    const puff = new THREE.Mesh(track(new THREE.SphereGeometry(tr, 12, 10)), tuftMat);
    puff.position.set(tx, ty, tz);
    headGroup.add(puff);
  }

  // 围巾：脖子上一圈 + 两条飘带
  const scarfMat = track(new THREE.MeshPhysicalMaterial({ color: 0xd23a3a, roughness: 0.6, sheen: 0.6, sheenColor: 0xff8888 }));
  const scarfRing = new THREE.Mesh(track(new THREE.TorusGeometry(0.185, 0.045, 10, 24)), scarfMat);
  scarfRing.position.set(0, 0.52, 0.22);
  scarfRing.rotation.x = Math.PI / 2 - 0.25;
  goat.add(scarfRing);
  const scarfEnds: THREE.Group[] = [];
  for (const sx of [-1, 1]) {
    const end = new THREE.Group();
    end.position.set(sx * 0.07, 0.48, 0.3);
    goat.add(end);
    const cloth = new THREE.Mesh(track(new THREE.BoxGeometry(0.075, 0.2, 0.02)), scarfMat);
    cloth.position.y = -0.1;
    end.add(cloth);
    const clothTip = new THREE.Mesh(track(new THREE.BoxGeometry(0.06, 0.12, 0.02)), scarfMat);
    clothTip.position.y = -0.25;
    end.add(clothTip);
    scarfEnds.push(end);
  }

  // 车把：立柱从羊身两侧升起，弯到骑手胸前，黑握把
  const gripGoat = { x: 0.16, y: 1.18, z: 0.42 };
  for (const sx of [-1, 1]) {
    const barCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.26, 0.42, 0.26),
      new THREE.Vector3(sx * 0.22, 0.85, 0.44),
      new THREE.Vector3(sx * gripGoat.x, gripGoat.y, gripGoat.z),
    ]);
    const bar = new THREE.Mesh(track(new THREE.TubeGeometry(barCurve, 20, 0.02, 10)), chromeMat);
    bar.castShadow = true;
    goat.add(bar);
    const grip = new THREE.Mesh(track(new THREE.CylinderGeometry(0.024, 0.022, 0.11, 12)), blackMat);
    grip.position.set(sx * gripGoat.x, gripGoat.y, gripGoat.z);
    grip.rotation.z = Math.PI / 2;
    goat.add(grip);
    const cap = new THREE.Mesh(track(new THREE.SphereGeometry(0.024, 10, 8)), redMat);
    cap.position.set(sx * (gripGoat.x + 0.055), gripGoat.y, gripGoat.z);
    goat.add(cap);
  }
  // 脚踏
  const footrestPos = { x: 0.16, y: 0.55, z: 0.5 };
  for (const sx of [-1, 1]) {
    const rest = new THREE.Mesh(track(new THREE.BoxGeometry(0.09, 0.024, 0.14)), blackMat);
    rest.position.set(sx * footrestPos.x, footrestPos.y, footrestPos.z);
    goat.add(rest);
  }

  // ---------- 彩灯拱架 ----------
  const archGeo = track(new THREE.TorusGeometry(0.46, 0.02, 10, 48, Math.PI));
  const arch = new THREE.Mesh(archGeo, yellowMat);
  arch.position.set(0, 0.52, -0.08);
  goat.add(arch);
  for (const sx of [-1, 1]) {
    const post = new THREE.Mesh(track(new THREE.CylinderGeometry(0.022, 0.022, 0.42, 10)), yellowMat);
    post.position.set(sx * 0.46, 0.31, -0.08);
    goat.add(post);
  }

  const BULB_COUNT = 14;
  const bulbGeo = track(new THREE.SphereGeometry(0.028, 12, 10));
  const bulbMat = track(new THREE.MeshBasicMaterial({ toneMapped: false }));
  const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, BULB_COUNT);
  const bulbBase = new THREE.Object3D();
  const bulbColors: Float32Array = new Float32Array(BULB_COUNT * 3);
  for (let i = 0; i < BULB_COUNT; i++) {
    const a = Math.PI * ((i + 0.5) / BULB_COUNT);
    bulbBase.position.set(Math.cos(a) * 0.46, 0.52 + Math.sin(a) * 0.46, -0.08 + 0.03);
    bulbBase.updateMatrix();
    bulbs.setMatrixAt(i, bulbBase.matrix);
    bulbs.setColorAt(i, new THREE.Color(0.1, 0.1, 0.1));
  }
  bulbs.instanceMatrix.needsUpdate = true;
  goat.add(bulbs);

  const bulbLight = new THREE.PointLight(0xffcc66, 0.6, 4.5, 2);
  bulbLight.position.set(0, 1.35, 0.1);
  goat.add(bulbLight);

  // 投币状态
  let flashUntil = -1;
  const insertCoin = (t: number) => { flashUntil = t + 5.5; };

  // ---------- 更新 ----------
  const tmpColor = new THREE.Color();
  const update = (dt: number, t: number, swing: number, amplitude: number): void => {
    // 羊头滞后弹簧：整头羊的二次生动
    const hp = headSpring.step(-swing * 0.8, dt);
    headGroup.rotation.x = 0.22 + hp * 0.5;
    headGroup.rotation.z = noise1(t * 1.7) * 0.05 * amplitude;
    // 围巾飘带
    for (let i = 0; i < scarfEnds.length; i++) {
      scarfEnds[i].rotation.x = Math.sin(t * 7.3 + i * 1.6) * 0.28 * amplitude - swing * 0.6;
      scarfEnds[i].rotation.z = noise1(t * 3.1 + i * 2) * 0.2 * amplitude;
    }
    // 尾巴
    tail.position.y = 0.48 + Math.sin(t * 9.1) * 0.012 * amplitude;
    // 彩灯追逐：平时慢巡游，投币后狂闪
    const crazy = t < flashUntil ? 1 : 0;
    const chase = (t * (2.2 + crazy * 6.5)) % 1;
    let lr = 0, lg = 0, lb = 0;
    for (let i = 0; i < BULB_COUNT; i++) {
      const fi = (i / BULB_COUNT + chase) % 1;
      const pal = BULB_PALETTE[(i + Math.floor(t * (0.7 + crazy * 2))) % BULB_PALETTE.length];
      const pulse = Math.pow(Math.max(0, Math.sin(fi * TAU)), 2 + crazy * 2);
      const bright = 0.12 + pulse * (0.85 + crazy * 0.9);
      const flicker = crazy > 0 ? 0.85 + Math.random() * 0.3 : 1;
      bulbColors[i * 3] = pal[0] * bright * flicker;
      bulbColors[i * 3 + 1] = pal[1] * bright * flicker;
      bulbColors[i * 3 + 2] = pal[2] * bright * flicker;
      lr += pal[0] * pulse; lg += pal[1] * pulse; lb += pal[2] * pulse;
    }
    bulbs.instanceColor = new THREE.InstancedBufferAttribute(bulbColors, 3);
    bulbs.instanceColor.needsUpdate = true;
    const sum = lr + lg + lb + 0.001;
    tmpColor.setRGB(lr / sum, lg / sum, lb / sum);
    bulbLight.color.lerp(tmpColor, Math.min(1, dt * 4));
    bulbLight.intensity = damp(bulbLight.intensity, 0.55 + amplitude * 1.15 + crazy * 0.9, 6, dt);
    // 按钮呼吸
    startBtnMat.emissiveIntensity = 0.45 + Math.sin(t * 3.2) * 0.2 + crazy * 0.8;
  };

  const dispose = () => {
    for (const m of stickerMaps) m.dispose();
    for (const d of disposables) d.dispose();
  };

  return {
    root, pivot,
    // 鞍座顶与握把的枢轴内坐标（pivot-local，皇帝根节点与手臂按这里对齐）
    seatPos: { y: 0.835, z: -0.292 },
    gripPos: { x: 0.16, y: 1.507, z: 0.087 },
    footrestPos: { x: 0.16, y: 0.897, z: 0.266 },
    bulbLight, update, insertCoin, dispose,
  };
}
