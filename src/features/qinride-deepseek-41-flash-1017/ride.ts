/**
 * 喜羊羊儿童摇摇车。
 *
 * 一具发黄的注塑羊身、露出钢丝的坐垫、麻点锈蚀的底盘，
 * 以及一圈土味情调却很认真在闪的彩色 LED。所有旧化都在贴图与几何里，
 * 不依赖外部资源。
 */

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { RidePose } from './kinematics';
import { clamp, mulberry32 } from './kinematics';
import type { TextureSet } from './textures';
import { makeRidgedHorn, makeTaperedTube, mergeGeometryList } from './geometry';

export interface RideOptions {
  textures: TextureSet;
  reducedMotion: boolean;
}

interface Bulb {
  position: THREE.Vector3;
  phase: number;
  group: number;
}

const LED_COLORS = [
  new THREE.Color(0xff3428),
  new THREE.Color(0xffb126),
  new THREE.Color(0x47ff7d),
  new THREE.Color(0x22d8ff),
  new THREE.Color(0x3f62ff),
  new THREE.Color(0xff46d8),
];

export class Ride {
  readonly root = new THREE.Group();
  readonly riderAnchor = new THREE.Group();

  private readonly textures: TextureSet;
  private readonly reducedMotion: boolean;
  private readonly carriage = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly ears: THREE.Object3D[] = [];
  private readonly bell = new THREE.Group();
  private readonly springGroup = new THREE.Group();
  private readonly springMeshes: THREE.Mesh[] = [];
  private readonly bulbs: Bulb[] = [];
  private readonly ledMesh: THREE.InstancedMesh;
  private readonly ledGlow: THREE.Points;
  private readonly ledColors: Float32Array;
  private readonly ledLights: THREE.PointLight[] = [];
  private readonly dummy = new THREE.Object3D();
  private coin!: THREE.Mesh;
  private readonly coinStart = new THREE.Vector3(0.51, 1.06, 0.16);
  private coinTime = -1;
  private ledTime = 0;
  private ledMode = 0;
  private modeAt = 0;
  private spinAt = 0;
  private readonly rng = mulberry32(0x7a11);
  private readonly wheelSpin: THREE.Object3D[] = [];

  constructor(options: RideOptions) {
    this.textures = options.textures;
    this.reducedMotion = options.reducedMotion;
    this.root.name = 'Xiyangyang ride';
    this.root.add(this.carriage);
    this.carriage.position.y = 0.3;
    this.buildStaticBase();
    this.buildCarriage();
    this.buildSheepHead();
    this.buildHandlebar();
    this.buildFootrests();
    this.buildCoinSlot();
    this.buildBulbArray();
    this.buildPointLights();
    this.buildCoin();

    // 车身：奶白偏黄，只有很薄的一层清漆，旧化全部来自贴图。
    this.ledMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.019, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
      this.bulbs.length,
    );
    this.ledMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.ledColors = new Float32Array(this.bulbs.length * 3);
    this.ledMesh.instanceColor = new THREE.InstancedBufferAttribute(this.ledColors, 3);
    this.bulbs.forEach((bulb, index) => {
      this.dummy.position.copy(bulb.position);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      this.ledMesh.setMatrixAt(index, this.dummy.matrix);
    });
    this.ledMesh.instanceMatrix.needsUpdate = true;
    this.carriage.add(this.ledMesh);

    const haloGeometry = new THREE.BufferGeometry();
    const haloPositions = new Float32Array(this.bulbs.length * 3);
    for (let i = 0; i < this.bulbs.length; i += 1) {
      const bulb = this.bulbs[i];
      haloPositions[i * 3] = bulb.position.x;
      haloPositions[i * 3 + 1] = bulb.position.y;
      haloPositions[i * 3 + 2] = bulb.position.z;
    }
    haloGeometry.setAttribute('position', new THREE.BufferAttribute(haloPositions, 3));
    haloGeometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.bulbs.length * 3), 3));
    this.ledGlow = new THREE.Points(
      haloGeometry,
      new THREE.PointsMaterial({
        map: this.textures.glow,
        size: 0.12,
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexColors: true,
        toneMapped: false,
        sizeAttenuation: true,
        alphaTest: 0.02,
      }),
    );
    this.ledGlow.frustumCulled = false;
    this.carriage.add(this.ledGlow);

    this.root.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Points) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    this.ledGlow.castShadow = false;
    this.ledGlow.receiveShadow = false;
    this.ledMesh.castShadow = false;
  }

  insertCoin(): void {
    const now = this.spinAt;
    this.coinTime = now + 0.001;
    this.ledMode = 0;
    this.modeAt = this.ledTime - 0.5;
  }

  update(dt: number, pose: RidePose): void {
    const step = Math.min(Math.max(dt, 0), 0.08);
    this.ledTime += step;
    this.spinAt += step;

    // 车身绕弹簧上端摆动；侧倾与偏航来自不同频率。
    this.carriage.position.y = 0.3 + pose.bounce;
    this.carriage.position.z = pose.surge;
    this.carriage.rotation.x = pose.pitch;
    this.carriage.rotation.z = pose.roll;
    this.carriage.rotation.y = pose.yaw;

    // 羊头与耳朵晚半拍，形成廉价塑料件的松动感。
    const calm = this.reducedMotion ? 0.4 : 1;
    this.head.rotation.x = -pose.pitch * 0.55 * calm + Math.sin(this.ledTime * 1.3) * 0.008;
    this.head.rotation.z = -pose.roll * 0.6 * calm + Math.sin(this.ledTime * 1.7 + 0.6) * 0.01;
    this.ears.forEach((ear, index) => {
      const side = index === 0 ? 1 : -1;
      ear.rotation.z += (side * (0.16 + Math.sin(this.ledTime * 2.2 + index) * 0.025 + pose.bounce * 0.9 * calm) - ear.rotation.z) * Math.min(1, step * 8);
      ear.rotation.x = Math.sin(this.ledTime * 1.7 + index * 1.4) * 0.05;
    });
    this.bell.rotation.z = Math.sin(this.ledTime * 2.8) * 0.17 + pose.roll * 0.5;
    this.bell.rotation.x = -pose.pitch * 0.3;

    this.springMeshes.forEach((spring, index) => {
      spring.scale.y = 1 + pose.bounce * 2.4;
      spring.rotation.z = -pose.roll * 0.35;
      spring.rotation.x = -pose.pitch * 0.25 + (index === 0 ? 0.01 : -0.01);
    });
    this.wheelSpin.forEach((wheel, index) => {
      wheel.rotation.x += step * (0.06 + pose.speed * 0.15) * (index % 2 === 0 ? 1 : -1);
    });

    if (this.coinTime >= 0) {
      this.coinTime += step;
      const t = clamp(this.coinTime / 0.72, 0, 1);
      const drop = t * t;
      this.coin.position.set(
        this.coinStart.x,
        this.coinStart.y - drop * 0.45,
        this.coinStart.z,
      );
      this.coin.rotation.x += step * 11;
      this.coin.rotation.y += step * 7;
      this.coin.scale.setScalar(t < 0.85 ? 1 : Math.max(0, 1 - (t - 0.85) / 0.15));
      this.coin.visible = t < 1;
      if (t >= 1) this.coinTime = -1;
    }

    this.updateLeds(pose);
  }

  private buildStaticBase(): void {
    const rust = new THREE.MeshStandardMaterial({
      color: 0x8d826e,
      map: this.textures.rustMap,
      normalMap: this.textures.rustNormal,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughnessMap: this.textures.rustRough,
      roughness: 0.9,
      metalness: 0.65,
      envMapIntensity: 0.8,
    });
    const darkPlastic = new THREE.MeshPhysicalMaterial({
      color: 0x171516,
      map: this.textures.plasticMap,
      normalMap: this.textures.plasticNormal,
      roughnessMap: this.textures.plasticRough,
      roughness: 0.9,
      clearcoat: 0.1,
      clearcoatRoughness: 0.6,
    });
    const redPlastic = new THREE.MeshPhysicalMaterial({
      color: 0x8b2525,
      map: this.textures.vinylMap,
      normalMap: this.textures.vinylNormal,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap: this.textures.vinylRough,
      roughness: 0.75,
      clearcoat: 0.24,
      clearcoatRoughness: 0.48,
      sheen: 0.25,
    });
    // 廉价摇摇车标志性的彩色塑料底盘：发黄、掉漆，但颜色还倔强地亮着。
    const yellowPlastic = new THREE.MeshPhysicalMaterial({
      color: 0xb08a2f,
      map: this.textures.plasticMap,
      normalMap: this.textures.plasticNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: this.textures.plasticRough,
      roughness: 0.86,
      clearcoat: 0.16,
      clearcoatRoughness: 0.55,
    });
    const bluePlastic = new THREE.MeshPhysicalMaterial({
      color: 0x2f5368,
      map: this.textures.plasticMap,
      normalMap: this.textures.plasticNormal,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughnessMap: this.textures.plasticRough,
      roughness: 0.82,
      clearcoat: 0.18,
      clearcoatRoughness: 0.5,
    });
    const basePlate = new THREE.Mesh(new RoundedBoxGeometry(1.09, 0.07, 1.36, 4, 0.035), yellowPlastic);
    basePlate.position.set(0, 0.075, -0.02);
    basePlate.name = '黄色塑料底盘';
    this.root.add(basePlate);
    for (const side of [-1, 1]) {
      const skirt = new THREE.Mesh(new RoundedBoxGeometry(0.035, 0.085, 1.3, 3, 0.016), bluePlastic);
      skirt.position.set(side * 0.545, 0.105, -0.02);
      this.root.add(skirt);
    }
    const frontLip = new THREE.Mesh(new RoundedBoxGeometry(1.08, 0.06, 0.035, 3, 0.014), bluePlastic);
    frontLip.position.set(0, 0.105, 0.665);
    this.root.add(frontLip);

    // 底盘正面的褪色贴纸与投币口，让它更像一台真在营业的机器。
    const baseDecal = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3), new THREE.MeshStandardMaterial({
      map: this.textures.sheepSticker,
      transparent: true,
      alphaTest: 0.03,
      roughness: 0.8,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      depthWrite: false,
      side: THREE.DoubleSide,
    }));
    baseDecal.position.set(-0.23, 0.16, 0.688);
    baseDecal.rotation.z = -0.04;
    this.root.add(baseDecal);
    const coinPlate = new THREE.Mesh(new RoundedBoxGeometry(0.15, 0.19, 0.03, 3, 0.012), new THREE.MeshStandardMaterial({
      color: 0x6d6457,
      map: this.textures.rustMap,
      normalMap: this.textures.rustNormal,
      roughnessMap: this.textures.rustRough,
      roughness: 0.6,
      metalness: 0.8,
    }));
    coinPlate.position.set(0.28, 0.15, 0.685);
    this.root.add(coinPlate);
    const coinSlot = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.065, 0.008), new THREE.MeshBasicMaterial({ color: 0x090706 }));
    coinSlot.position.set(0.28, 0.17, 0.703);
    this.root.add(coinSlot);
    const coinLed = new THREE.Mesh(new THREE.CircleGeometry(0.014, 16), new THREE.MeshBasicMaterial({ color: 0x33ff66, toneMapped: false }));
    coinLed.position.set(0.28, 0.09, 0.704);
    this.root.add(coinLed);

    // 底盘：一圈锈蚀的冲压钢管和四只发涩的脚轮。
    const chassis = new THREE.Mesh(new RoundedBoxGeometry(1.04, 0.12, 1.3, 4, 0.04), yellowPlastic);
    chassis.position.set(0, 0.15, -0.03);
    this.root.add(chassis);
    // 四角包上锈铁，像从旧仓库里拖出来时磕掉的那几块。
    for (const x of [-0.48, 0.48]) {
      for (const z of [-0.61, 0.55]) {
        const corner = new THREE.Mesh(new RoundedBoxGeometry(0.075, 0.09, 0.075, 3, 0.012), rust);
        corner.position.set(x, 0.155, z);
        this.root.add(corner);
      }
    }
    const bumper = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.025, 8, 48, Math.PI), rusty(this.textures));
    bumper.rotation.set(0, Math.PI / 2, 0);
    bumper.scale.set(1, 1.35, 1);
    bumper.position.set(0, 0.19, 0.42);
    this.root.add(bumper);

    const wheelGeometry = new THREE.CylinderGeometry(0.13, 0.13, 0.075, 24, 2);
    const hubGeometry = new THREE.CylinderGeometry(0.055, 0.055, 0.082, 16, 1);
    for (const x of [-0.47, 0.47]) {
      for (const z of [-0.42, 0.4]) {
        const wheel = new THREE.Group();
        wheel.position.set(x, 0.14, z);
        const tyre = new THREE.Mesh(wheelGeometry, darkPlastic);
        tyre.rotation.z = Math.PI / 2;
        wheel.add(tyre);
        const hub = new THREE.Mesh(hubGeometry, rust);
        hub.rotation.z = Math.PI / 2;
        wheel.add(hub);
        for (let spoke = 0; spoke < 3; spoke += 1) {
          const spokeMesh = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.016, 0.085), rust);
          spokeMesh.rotation.x = (spoke / 3) * Math.PI;
          spokeMesh.position.x = 0.043;
          spokeMesh.rotation.z = Math.PI / 2;
          wheel.add(spokeMesh);
        }
        this.root.add(wheel);
        this.wheelSpin.push(wheel);
      }
    }

    // 压簧：一根真的弹簧几何，两根交叉藏在坐垫下。
    const helixPoints: THREE.Vector3[] = [];
    for (let i = 0; i <= 110; i += 1) {
      const t = i / 110;
      const angle = t * Math.PI * 2 * 6.5;
      helixPoints.push(new THREE.Vector3(Math.cos(angle) * 0.075, t * 0.23, Math.sin(angle) * 0.075));
    }
    const helixCurve = new THREE.CatmullRomCurve3(helixPoints);
    const helixGeometry = new THREE.TubeGeometry(helixCurve, 120, 0.011, 5, false);
    const springMetal = new THREE.MeshStandardMaterial({
      color: 0xb2a68e,
      map: this.textures.rustMap,
      normalMap: this.textures.rustNormal,
      roughnessMap: this.textures.rustRough,
      roughness: 0.4,
      metalness: 0.92,
      envMapIntensity: 1,
    });
    for (const x of [-0.22, 0.22]) {
      const spring = new THREE.Mesh(helixGeometry, springMetal);
      spring.position.set(x, 0.12, -0.02);
      spring.rotation.z = x > 0 ? 0.06 : -0.06;
      this.springGroup.add(spring);
      this.springMeshes.push(spring);
    }
    const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.21, 0.1, 20, 3, true), darkPlastic);
    boot.position.set(0, 0.32, -0.02);
    this.springGroup.add(boot);
    this.root.add(this.springGroup);

    // 脚踏支撑杆。
    for (const side of [-1, 1]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.25, 8), springMetal);
      rod.position.set(side * 0.35, 0.46, 0.32);
      rod.rotation.z = side * 0.15;
      this.root.add(rod);
    }

    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.1, 0.22), redPlastic);
    plate.position.set(0, 0.3, -0.43);
    plate.rotation.x = -0.1;
    this.root.add(plate);
  }

  private buildCarriage(): void {
    const plastic = new THREE.MeshPhysicalMaterial({
      color: 0xdcc9a5,
      map: this.textures.plasticMap,
      normalMap: this.textures.plasticNormal,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughnessMap: this.textures.plasticRough,
      roughness: 0.64,
      clearcoat: 0.34,
      clearcoatRoughness: 0.3,
      sheen: 0.08,
      sheenColor: new THREE.Color(0xd7b98d),
      sheenRoughness: 0.72,
      envMapIntensity: 0.78,
    });
    const vinyl = new THREE.MeshPhysicalMaterial({
      color: 0x8e2c27,
      map: this.textures.vinylMap,
      normalMap: this.textures.vinylNormal,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughnessMap: this.textures.vinylRough,
      roughness: 0.82,
      clearcoat: 0.2,
      clearcoatRoughness: 0.55,
      sheen: 0.3,
      envMapIntensity: 0.55,
    });
    // 座垫用一块褪色的蓝塑料，和发黄的车身拉开颜色。
    const seatVinyl = new THREE.MeshPhysicalMaterial({
      color: 0x3d6174,
      map: this.textures.vinylMap,
      normalMap: this.textures.vinylNormal,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap: this.textures.vinylRough,
      roughness: 0.8,
      clearcoat: 0.22,
      clearcoatRoughness: 0.52,
      sheen: 0.24,
      sheenColor: new THREE.Color(0x8fb0ba),
      envMapIntensity: 0.55,
    });
    const gold = new THREE.MeshStandardMaterial({
      color: 0xb79b60,
      map: this.textures.goldMap,
      roughnessMap: this.textures.goldRough,
      roughness: 0.46,
      metalness: 0.55,
    });
    const bodyGeometry = new THREE.SphereGeometry(1, 96, 64);
    // 主躯干与几团“塑料羊毛”合成一个几何，减少 draw call。
    const puffs: THREE.BufferGeometry[] = [];
    const main = bodyGeometry.clone();
    main.applyMatrix4(new THREE.Matrix4().compose(
      new THREE.Vector3(0, 0.52, -0.08),
      new THREE.Quaternion(),
      new THREE.Vector3(0.47, 0.31, 0.66),
    ));
    puffs.push(main);
    const fluff = [
      [-0.31, 0.65, -0.28, 0.23, 0.2, 0.3],
      [0.31, 0.64, -0.28, 0.23, 0.18, 0.3],
      [-0.23, 0.7, -0.48, 0.2, 0.16, 0.2],
      [0.23, 0.7, -0.48, 0.2, 0.16, 0.2],
      [0, 0.72, -0.55, 0.22, 0.17, 0.18],
      [-0.38, 0.52, 0.12, 0.16, 0.15, 0.22],
      [0.38, 0.53, 0.12, 0.16, 0.13, 0.22],
      [0, 0.43, -0.63, 0.17, 0.14, 0.12],
    ];
    for (const [x, y, z, sx, sy, sz] of fluff) {
      const puff = bodyGeometry.clone();
      puff.applyMatrix4(new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion(),
        new THREE.Vector3(sx, sy, sz),
      ));
      puffs.push(puff);
    }
    const body = new THREE.Mesh(mergeGeometryList(puffs), plastic);
    body.name = '发黄的塑料羊身';
    body.scale.set(0.86, 0.86, 0.86);
    body.position.y = 0.02;
    this.carriage.add(body);
    for (const geometry of puffs) geometry.dispose();

    // 合模线：一条不体面的凸起，沿车身侧面绕一圈。
    const seam = new THREE.Mesh(new THREE.TorusGeometry(1, 0.0045, 5, 100), new THREE.MeshPhysicalMaterial({
      color: 0xc9b78c,
      roughness: 0.7,
      clearcoat: 0.1,
    }));
    seam.rotation.x = Math.PI / 2;
    seam.scale.set(0.469, 0.659, 1);
    seam.position.set(0, 0.52, -0.08);
    this.carriage.add(seam);

    // 坐垫、靠背与磨损的包围。
    const cushion = new THREE.Mesh(new RoundedBoxGeometry(0.51, 0.1, 0.54, 5, 0.05), seatVinyl);
    cushion.position.set(0, 0.785, -0.19);
    this.carriage.add(cushion);
    const cushionRoll = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.54, 20, 3), seatVinyl);
    cushionRoll.rotation.z = Math.PI / 2;
    cushionRoll.position.set(0, 0.825, 0.06);
    this.carriage.add(cushionRoll);
    const back = new THREE.Mesh(new RoundedBoxGeometry(0.53, 0.32, 0.095, 5, 0.045), seatVinyl);
    back.position.set(0, 0.94, -0.46);
    back.rotation.x = -0.14;
    this.carriage.add(back);
    const backTrim = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.008, 6, 48, Math.PI), gold);
    backTrim.rotation.set(Math.PI / 2, 0, 0);
    backTrim.position.set(0, 1.08, -0.49);
    backTrim.scale.set(1, 1.8, 1);
    this.carriage.add(backTrim);

    // 座面上那块褪色的蓝塑料毯，边缘压一圈金线，让「座位」在读秒里可见。
    const saddle = new THREE.Mesh(new RoundedBoxGeometry(0.64, 0.026, 0.66, 4, 0.02), new THREE.MeshPhysicalMaterial({
      color: 0x315b72,
      map: this.textures.plasticMap,
      normalMap: this.textures.plasticNormal,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughness: 0.7,
      clearcoat: 0.3,
      clearcoatRoughness: 0.38,
      envMapIntensity: 0.65,
    }));
    saddle.position.set(0, 0.802, -0.14);
    saddle.rotation.x = -0.02;
    this.carriage.add(saddle);
    for (const z of [-0.465, 0.185]) {
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.008, 0.024), gold);
      edge.position.set(0, 0.818, z);
      this.carriage.add(edge);
    }
    for (const x of [-0.322, 0.322]) {
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.008, 0.66), gold);
      edge.position.set(x, 0.818, -0.14);
      this.carriage.add(edge);
    }

    // 座椅周围的安全栏与铆钉。
    const barMaterial = new THREE.MeshStandardMaterial({
      color: 0x8b8170,
      map: this.textures.rustMap,
      roughnessMap: this.textures.rustRough,
      roughness: 0.38,
      metalness: 0.92,
    });
    for (const side of [-1, 1]) {
      const railCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.28, 0.8, -0.46),
        new THREE.Vector3(side * 0.36, 0.82, -0.1),
        new THREE.Vector3(side * 0.3, 0.78, 0.22),
      ]);
      const rail = new THREE.Mesh(makeTaperedTube(railCurve, () => 0.012, 24, 8), barMaterial);
      this.carriage.add(rail);
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.15, 16), vinyl);
      grip.rotation.x = Math.PI / 2;
      grip.position.set(side * 0.3, 0.78, 0.16);
      this.carriage.add(grip);
    }

    // 踏板。
    for (const side of [-1, 1]) {
      const pad = new THREE.Mesh(new RoundedBoxGeometry(0.17, 0.035, 0.19, 3, 0.025), vinyl);
      pad.position.set(side * 0.19, 0.33, 0.34);
      pad.rotation.x = -0.08;
      this.carriage.add(pad);
      const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.18, 0.025), barMaterial);
      bracket.position.set(side * 0.28, 0.41, 0.3);
      bracket.rotation.z = side * 0.15;
      this.carriage.add(bracket);
    }

    // 侧面褪色的贴纸与“安全须知”。
    const stickerMaterial = new THREE.MeshStandardMaterial({
      map: this.textures.sheepSticker,
      transparent: true,
      alphaTest: 0.035,
      roughness: 0.72,
      metalness: 0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    for (const side of [-1, 1]) {
      const sticker = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.4), stickerMaterial);
      sticker.position.set(side * 0.468, 0.63, -0.16);
      sticker.rotation.y = side * Math.PI / 2;
      sticker.rotation.z = side * 0.04;
      sticker.renderOrder = 2;
      this.carriage.add(sticker);
    }
    const warningMaterial = new THREE.MeshStandardMaterial({
      map: this.textures.warningSticker,
      transparent: true,
      alphaTest: 0.03,
      roughness: 0.82,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const warning = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.17), warningMaterial);
    warning.position.set(0.467, 0.42, 0.18);
    warning.rotation.y = Math.PI / 2;
    warning.rotation.z = -0.06;
    this.carriage.add(warning);
    const stars = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.17), stickerMaterial.clone());
    (stars.material as THREE.MeshStandardMaterial).map = this.textures.starSticker;
    (stars.material as THREE.MeshStandardMaterial).opacity = 0.7;
    stars.position.set(-0.47, 0.45, 0.23);
    stars.rotation.y = -Math.PI / 2;
    stars.rotation.z = 0.12;
    this.carriage.add(stars);

    // 塑料件上的飞边、顶针印和背面的粗糙小凸点。
    const nubGeometry = new THREE.SphereGeometry(0.012, 8, 6);
    const nubMaterial = new THREE.MeshPhysicalMaterial({ color: 0xb8aa8b, roughness: 0.8 });
    for (let i = 0; i < 10; i += 1) {
      const nub = new THREE.Mesh(nubGeometry, nubMaterial);
      const side = i % 2 === 0 ? 1 : -1;
      nub.position.set(side * (0.39 + this.rng() * 0.07), 0.38 + this.rng() * 0.38, -0.42 + this.rng() * 0.55);
      nub.scale.set(1, 0.6, 1);
      this.carriage.add(nub);
    }

    // 座位下的马达盒与散热孔。
    const motorBox = new THREE.Mesh(new RoundedBoxGeometry(0.45, 0.18, 0.3, 3, 0.025), new THREE.MeshPhysicalMaterial({
      color: 0x1a1b19,
      roughness: 0.65,
      metalness: 0.3,
      map: this.textures.rustMap,
      normalMap: this.textures.rustNormal,
    }));
    motorBox.position.set(0, 0.28, -0.25);
    this.carriage.add(motorBox);
    const vents = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.035, 0.005, 0.008),
      new THREE.MeshBasicMaterial({ color: 0x050504 }),
      8,
    );
    for (let i = 0; i < 8; i += 1) {
      this.dummy.position.set(-0.15 + i * 0.043, 0.28, -0.407);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      vents.setMatrixAt(i, this.dummy.matrix);
    }
    this.carriage.add(vents);

    this.riderAnchor.position.set(0, 0.865, -0.06);
    this.carriage.add(this.riderAnchor);

    // 座椅左侧可见的扬声器格栅。
    const speakerMaterial = new THREE.MeshBasicMaterial({ color: 0x0a0908 });
    const holes = new THREE.InstancedMesh(new THREE.CircleGeometry(0.012, 12), speakerMaterial, 12);
    for (let i = 0; i < 12; i += 1) {
      const row = Math.floor(i / 4);
      const col = i % 4;
      this.dummy.position.set(-0.48, 0.55 - row * 0.035, 0.16 + col * 0.033);
      this.dummy.rotation.set(0, -Math.PI / 2, 0);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      holes.setMatrixAt(i, this.dummy.matrix);
    }
    this.carriage.add(holes);
    void gold;
  }

  private buildSheepHead(): void {
    const plastic = new THREE.MeshPhysicalMaterial({
      color: 0xe1d1ae,
      map: this.textures.plasticMap,
      normalMap: this.textures.plasticNormal,
      normalScale: new THREE.Vector2(0.48, 0.48),
      roughnessMap: this.textures.plasticRough,
      roughness: 0.68,
      clearcoat: 0.3,
      clearcoatRoughness: 0.32,
      sheen: 0.08,
      sheenColor: new THREE.Color(0xd8bd92),
      envMapIntensity: 0.66,
    });
    const facePlastic = new THREE.MeshPhysicalMaterial({
      color: 0xdcc9a7,
      map: this.textures.plasticMap,
      normalMap: this.textures.plasticNormal,
      normalScale: new THREE.Vector2(0.4, 0.4),
      roughnessMap: this.textures.plasticRough,
      roughness: 0.7,
      clearcoat: 0.26,
      clearcoatRoughness: 0.34,
      envMapIntensity: 0.58,
    });
    const eyeWhite = new THREE.MeshPhysicalMaterial({
      color: 0xf5f0dd,
      roughness: 0.2,
      clearcoat: 1,
      clearcoatRoughness: 0.12,
    });
    const pupil = new THREE.MeshPhysicalMaterial({
      color: 0x080706,
      roughness: 0.12,
      clearcoat: 1,
      clearcoatRoughness: 0.06,
    });
    const pink = new THREE.MeshPhysicalMaterial({
      color: 0xbb6559,
      map: this.textures.vinylMap,
      roughness: 0.55,
      clearcoat: 0.3,
      clearcoatRoughness: 0.4,
    });
    const red = new THREE.MeshStandardMaterial({
      color: 0xa72f27,
      roughness: 0.4,
      metalness: 0.4,
      map: this.textures.rustMap,
      normalMap: this.textures.rustNormal,
    });
    const gold = new THREE.MeshStandardMaterial({
      color: 0xc09748,
      map: this.textures.goldMap,
      roughnessMap: this.textures.goldRough,
      roughness: 0.42,
      metalness: 0.8,
    });

    this.head.position.set(0, 0.72, 0.48);
    this.head.scale.setScalar(0.82);
    this.carriage.add(this.head);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(1, 80, 56), plastic);
    skull.scale.set(0.29, 0.29, 0.26);
    skull.position.set(0, 0.16, 0.02);
    this.head.add(skull);

    // 羊毛：由几团注塑球拼起，接缝在贴图与光照里自然显露。
    const fluff = [
      [-0.2, 0.28, -0.05, 0.13],
      [0.2, 0.28, -0.05, 0.13],
      [0, 0.36, -0.02, 0.14],
      [-0.12, 0.14, 0.08, 0.12],
      [0.12, 0.14, 0.08, 0.12],
    ];
    for (const [x, y, z, radius] of fluff) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 24), plastic);
      puff.position.set(x, y, z);
      puff.scale.set(1, 0.85, 0.95);
      this.head.add(puff);
    }

    const muzzle = new THREE.Mesh(new THREE.SphereGeometry(1, 56, 40), facePlastic);
    muzzle.scale.set(0.16, 0.12, 0.13);
    muzzle.position.set(0, 0.045, 0.22);
    this.head.add(muzzle);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.045, 28, 18), pink);
    nose.scale.set(1.1, 0.62, 0.72);
    nose.position.set(0, 0.06, 0.338);
    this.head.add(nose);
    for (const side of [-1, 1]) {
      const nostril = new THREE.Mesh(new THREE.SphereGeometry(0.009, 12, 8), pupil);
      nostril.scale.set(1, 0.65, 0.5);
      nostril.position.set(side * 0.014, 0.058, 0.355);
      this.head.add(nostril);
    }
    // 笑口。
    const smile = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.06, 0.015, 0.322),
        new THREE.Vector3(0, -0.005, 0.345),
        new THREE.Vector3(0.06, 0.015, 0.322),
      ]), 20, 0.004, 6, false),
      new THREE.MeshStandardMaterial({ color: 0x4e2721, roughness: 0.7 }),
    );
    this.head.add(smile);
    for (const side of [-1, 1]) {
      const cheek = new THREE.Mesh(new THREE.CircleGeometry(0.035, 24), new THREE.MeshBasicMaterial({
        color: 0xc97863,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      }));
      cheek.position.set(side * 0.105, 0.04, 0.333);
      cheek.rotation.y = -side * 0.45;
      this.head.add(cheek);
    }

    // 夸张但仍是塑料件的眼睛。
    for (const side of [-1, 1]) {
      const eyeSocket = new THREE.Group();
      eyeSocket.position.set(side * 0.115, 0.21, 0.205);
      eyeSocket.rotation.y = -side * 0.12;
      this.head.add(eyeSocket);
      const white = new THREE.Mesh(new THREE.SphereGeometry(0.078, 32, 24), eyeWhite);
      white.scale.set(0.86, 1.02, 0.55);
      eyeSocket.add(white);
      const iris = new THREE.Mesh(new THREE.SphereGeometry(0.045, 24, 18), pupil);
      iris.scale.set(0.82, 1.0, 0.4);
      iris.position.set(side * 0.007, 0.002, 0.069);
      eyeSocket.add(iris);
      const glint = new THREE.Mesh(new THREE.SphereGeometry(0.011, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      glint.position.set(side * 0.018, 0.018, 0.097);
      eyeSocket.add(glint);
      const outline = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.0038, 6, 32), new THREE.MeshStandardMaterial({
        color: 0x3a241d,
        roughness: 0.55,
      }));
      outline.scale.set(0.86, 1.02, 1);
      outline.position.z = 0.04;
      eyeSocket.add(outline);
    }

    // 羊角：奶油色，带脊，向后卷。
    const hornMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xe8d3a0,
      map: this.textures.plasticMap,
      normalMap: this.textures.plasticNormal,
      roughnessMap: this.textures.plasticRough,
      roughness: 0.7,
      clearcoat: 0.25,
      clearcoatRoughness: 0.4,
    });
    for (const side of [-1, 1]) {
      const horn = new THREE.Mesh(makeRidgedHorn([
        new THREE.Vector3(side * 0.23, 0.38, 0.02),
        new THREE.Vector3(side * 0.39, 0.44, -0.05),
        new THREE.Vector3(side * 0.44, 0.34, -0.18),
        new THREE.Vector3(side * 0.36, 0.24, -0.22),
        new THREE.Vector3(side * 0.26, 0.23, -0.12),
      ], 0.066, 70, 12), hornMaterial);
      this.head.add(horn);
    }

    // 耳朵，软趴趴地垂在两边。
    for (const side of [-1, 1]) {
      const earGroup = new THREE.Group();
      earGroup.position.set(side * 0.25, 0.24, 0.04);
      earGroup.rotation.z = side * 0.16;
      this.head.add(earGroup);
      const ear = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), plastic);
      ear.scale.set(0.13, 0.055, 0.23);
      ear.position.set(side * 0.08, -0.06, 0.02);
      earGroup.add(ear);
      const inner = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), pink);
      inner.scale.set(0.09, 0.02, 0.17);
      inner.position.set(side * 0.085, -0.055, 0.035);
      earGroup.add(inner);
      this.ears.push(earGroup);
    }

    // 脖子上的红项圈和铜铃。
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.03, 10, 40, Math.PI * 1.5), red);
    collar.position.set(0, 0.005, 0.09);
    collar.rotation.set(Math.PI / 2, 0, Math.PI * 0.25);
    this.head.add(collar);
    this.bell.position.set(0, -0.08, 0.22);
    this.head.add(this.bell);
    const bellBody = new THREE.Mesh(new THREE.SphereGeometry(0.055, 24, 16), gold);
    bellBody.scale.set(1, 0.9, 0.78);
    this.bell.add(bellBody);
    const bellSlit = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.007, 0.012), new THREE.MeshBasicMaterial({ color: 0x24120b }));
    bellSlit.position.set(0, -0.025, 0.041);
    this.bell.add(bellSlit);
    const bellLoop = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.006, 6, 16), red);
    bellLoop.position.y = 0.05;
    this.bell.add(bellLoop);

    // 耳朵下方的旧划痕与一颗生锈的固定螺丝。
    for (const side of [-1, 1]) {
      const screw = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.01, 12), new THREE.MeshStandardMaterial({
        color: 0x6d5b45,
        roughness: 0.7,
        metalness: 0.8,
        map: this.textures.rustMap,
      }));
      screw.rotation.z = Math.PI / 2;
      screw.position.set(side * 0.18, 0.06, 0.19);
      this.head.add(screw);
    }
    void gold;
  }

  private buildHandlebar(): void {
    const chrome = new THREE.MeshStandardMaterial({
      color: 0xd6d2c3,
      normalMap: this.textures.rustNormal,
      normalScale: new THREE.Vector2(0.2, 0.2),
      roughness: 0.22,
      metalness: 0.96,
      envMapIntensity: 1.5,
    });
    const rubber = new THREE.MeshPhysicalMaterial({
      color: 0x8f2b25,
      map: this.textures.vinylMap,
      normalMap: this.textures.vinylNormal,
      roughness: 0.62,
      clearcoat: 0.24,
      clearcoatRoughness: 0.45,
    });
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.255, 1.185, 0.28),
      new THREE.Vector3(-0.45, 1.09, 0.22),
      new THREE.Vector3(-0.5, 0.88, 0.12),
      new THREE.Vector3(-0.39, 0.76, 0.2),
      new THREE.Vector3(-0.16, 0.74, 0.37),
      new THREE.Vector3(0.16, 0.74, 0.37),
      new THREE.Vector3(0.39, 0.76, 0.2),
      new THREE.Vector3(0.5, 0.88, 0.12),
      new THREE.Vector3(0.45, 1.09, 0.22),
      new THREE.Vector3(0.255, 1.185, 0.28),
    ], false, 'centripetal');
    const bar = new THREE.Mesh(makeTaperedTube(curve, () => 0.027, 120, 12), chrome);
    bar.name = '镀铬扶手';
    this.carriage.add(bar);

    // 顶端横杆：两只手真正握住的地方。中间包一层红色发泡橡胶，别让镀铬在灯下变成灯管。
    const topBar = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.58, 16), chrome);
    topBar.rotation.z = Math.PI / 2;
    topBar.position.set(0, 1.188, 0.281);
    this.carriage.add(topBar);
    const paddedGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.54, 18), rubber);
    paddedGrip.rotation.z = Math.PI / 2;
    paddedGrip.position.set(0, 1.188, 0.281);
    this.carriage.add(paddedGrip);
    for (const side of [-1, 1]) {
      const handGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.047, 0.047, 0.11, 18), rubber);
      handGrip.rotation.z = Math.PI / 2;
      handGrip.position.set(side * 0.245, 1.188, 0.281);
      this.carriage.add(handGrip);
    }
    // 红色橡胶握把，位置对准始皇帝两只手。
    for (const side of [-1, 1]) {
      const gripCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.205, 1.15, 0.278),
        new THREE.Vector3(side * 0.255, 1.185, 0.28),
        new THREE.Vector3(side * 0.305, 1.21, 0.283),
      ]);
      const grip = new THREE.Mesh(makeTaperedTube(gripCurve, (t) => 0.048 * (0.7 + Math.sin(t * Math.PI) * 0.3), 24, 12), rubber);
      this.carriage.add(grip);
      const endCap = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 12), chrome);
      endCap.position.set(side * 0.315, 1.212, 0.283);
      this.carriage.add(endCap);
    }
  }

  private buildFootrests(): void {
    const rustyMaterial = new THREE.MeshStandardMaterial({
      color: 0x83745e,
      map: this.textures.rustMap,
      normalMap: this.textures.rustNormal,
      roughnessMap: this.textures.rustRough,
      roughness: 0.8,
      metalness: 0.7,
    });
    const vinyl = new THREE.MeshPhysicalMaterial({
      color: 0x742622,
      map: this.textures.vinylMap,
      normalMap: this.textures.vinylNormal,
      roughnessMap: this.textures.vinylRough,
      roughness: 0.83,
      clearcoat: 0.15,
    });
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.19, 0.3, 0.34);
      this.carriage.add(pivot);
      const pad = new THREE.Mesh(new RoundedBoxGeometry(0.17, 0.032, 0.2, 3, 0.02), vinyl);
      pad.position.y = 0.035;
      pivot.add(pad);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.18, 8), rustyMaterial);
      stem.position.set(side * 0.085, -0.06, 0);
      stem.rotation.z = side * 0.22;
      pivot.add(stem);
    }
  }

  private buildCoinSlot(): void {
    const box = new THREE.Group();
    box.position.set(0.46, 0.55, 0.15);
    box.rotation.y = Math.PI / 2;
    this.carriage.add(box);
    const plate = new THREE.Mesh(new RoundedBoxGeometry(0.2, 0.27, 0.035, 3, 0.015), new THREE.MeshStandardMaterial({
      color: 0x777065,
      map: this.textures.rustMap,
      normalMap: this.textures.rustNormal,
      roughnessMap: this.textures.rustRough,
      metalness: 0.85,
      roughness: 0.6,
    }));
    box.add(plate);
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.075, 0.007), new THREE.MeshBasicMaterial({ color: 0x090706 }));
    slot.position.set(0, 0.02, 0.022);
    box.add(slot);
    const key = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.02, 20), new THREE.MeshBasicMaterial({ color: 0x0b0908 }));
    key.rotation.x = Math.PI / 2;
    key.position.set(0, -0.075, 0.024);
    box.add(key);
    const ledRing = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.006, 6, 24), new THREE.MeshBasicMaterial({ color: 0x33ff66, toneMapped: false }));
    ledRing.position.set(0, 0.072, 0.026);
    box.add(ledRing);
    const print = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.06), new THREE.MeshStandardMaterial({
      map: this.textures.warningSticker,
      transparent: true,
      alphaTest: 0.03,
      roughness: 0.7,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }));
    print.position.set(0, -0.15, 0.019);
    print.scale.set(0.75, 0.6, 0.75);
    box.add(print);
  }

  private buildBulbArray(): void {
    const push = (x: number, y: number, z: number, group: number): void => {
      this.bulbs.push({
        position: new THREE.Vector3(x, y, z),
        phase: this.rng() * Math.PI * 2,
        group,
      });
    };
    // 沿车身底部一圈。
    for (let i = 0; i < 10; i += 1) {
      const angle = (i / 10) * Math.PI * 2;
      push(Math.cos(angle) * 0.445, 0.34 + (i % 2) * 0.03, -0.08 + Math.sin(angle) * 0.61, 0);
    }
    // 头颈项圈一圈。
    for (let i = 0; i < 6; i += 1) {
      const angle = -0.9 + (i / 5) * 1.8;
      push(Math.sin(angle) * 0.27, 0.76, 0.52 + Math.cos(angle) * 0.19, 1);
    }
    // 靠背和出手。
    push(-0.19, 1.02, -0.48, 2);
    push(0.19, 1.02, -0.48, 2);
    push(-0.35, 0.98, 0.27, 2);
    push(0.35, 0.98, 0.27, 2);
    push(0, 1.1, -0.51, 2);
  }

  private buildPointLights(): void {
    const colors = [0xff2b21, 0x42ff72, 0x3565ff];
    for (let i = 0; i < 3; i += 1) {
      const light = new THREE.PointLight(colors[i], 1.2, 2.7, 2);
      light.position.set(Math.cos(i * 2.1) * 0.42, 0.55 + i * 0.12, Math.sin(i * 2.1) * 0.5);
      light.castShadow = false;
      this.carriage.add(light);
      this.ledLights.push(light);
    }
  }

  private buildCoin(): void {
    const coin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.035, 0.006, 28),
      new THREE.MeshStandardMaterial({
        color: 0xb58d42,
        map: this.textures.coin,
        roughness: 0.35,
        metalness: 0.82,
      }),
    );
    coin.position.copy(this.coinStart);
    coin.visible = false;
    this.coin = coin;
    this.carriage.add(coin);
  }

  private updateLeds(pose: RidePose): void {
    if (this.ledTime - this.modeAt > 8.5) {
      this.modeAt = this.ledTime;
      this.ledMode = (this.ledMode + 1) % 4;
    }
    const mode = this.ledMode;
    const chase = this.ledTime * (4.2 + pose.speed * 5.2);
    const glowBuffer = this.ledGlow.geometry.attributes.color as THREE.BufferAttribute;
    const burst = Math.max(pose.coinGlow, this.coinTime >= 0 ? 1 : 0);
    for (let i = 0; i < this.bulbs.length; i += 1) {
      const bulb = this.bulbs[i];
      const color = LED_COLORS[(i + Math.floor(this.ledMode / 2)) % LED_COLORS.length];
      let intensity = 1.4;
      let slot = 0;
      switch (mode) {
        case 0:
          slot = Math.max(0, Math.cos(chase - i * 0.95));
          intensity = 0.35 + Math.pow(slot, 4) * 4.2;
          break;
        case 1:
          intensity = 0.7 + (Math.sin(this.ledTime * 2.1 + bulb.phase) * 0.5 + 0.5) * 2.2;
          break;
        case 2:
          slot = Math.sin(this.ledTime * 5.1 + (i % 3) * 2.1) > 0.1 ? 1 : 0;
          intensity = 0.25 + slot * 3.4;
          break;
        default:
          slot = Math.sin(this.ledTime * 3.3 + bulb.phase * 4.1) * 0.5 + 0.5;
          intensity = 0.2 + Math.pow(slot, 7) * 4.8;
          break;
      }
      if (burst > 0) {
        const on = Math.sin(this.ledTime * 28 + bulb.phase * 2) > -0.2;
        intensity = on ? 4.8 : 0.8;
        color.copy(LED_COLORS[i % LED_COLORS.length]);
      }
      const dim = pose.reducedMotion ? 1.45 : 1;
      const r = color.r * intensity * dim;
      const g = color.g * intensity * dim;
      const b = color.b * intensity * dim;
      this.ledColors[i * 3] = r;
      this.ledColors[i * 3 + 1] = g;
      this.ledColors[i * 3 + 2] = b;
      glowBuffer.setXYZ(i, r * 0.35, g * 0.35, b * 0.35);
    }
    if (this.ledMesh.instanceColor) this.ledMesh.instanceColor.needsUpdate = true;
    glowBuffer.needsUpdate = true;
    this.ledLights.forEach((light, index) => {
      const active = 0.45 + 0.6 * (0.5 + 0.5 * Math.sin(this.ledTime * (2.4 + index * 0.7) + index * 2.3));
      light.intensity = active * (0.7 + pose.speed * 0.8) * (burst ? 1.8 : 1);
      light.color.copy(LED_COLORS[(Math.floor(this.ledTime * 1.2) + index * 2) % LED_COLORS.length]);
    });
  }
}

function rusty(textures: TextureSet): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0x92826b,
    map: textures.rustMap,
    normalMap: textures.rustNormal,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughnessMap: textures.rustRough,
    roughness: 0.86,
    metalness: 0.72,
  });
}
