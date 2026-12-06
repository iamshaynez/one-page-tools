/**
 * 秦始皇。
 *
 * 不是几何拼贴的“卡通皇帝”：头骨由高分辨率球面位移雕出眉骨、眼窝、
 * 鼻梁、鼻翼、人中、唇与下颌；皮肤、皱纹、老年斑来自 Canvas PBR 贴图。
 * 冕冠、十二章纹、宽袖、玉组佩、绶带、舄履都是独立可动的部件。
 */

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { RidePose } from './kinematics';
import {
  TAU,
  clamp,
  createSpring,
  limitSecondary,
  mulberry32,
  stepSpring,
} from './kinematics';
import type { SpringState } from './kinematics';
import type { TextureSet } from './textures';
import {
  makeLoftGeometry,
  makeRibbonGeometry,
  makeTaperedTube,
  mergeGeometryList,
} from './geometry';

export interface EmperorOptions {
  textures: TextureSet;
  reducedMotion: boolean;
}

const HEAD_RADIUS_X = 0.107;
const HEAD_RADIUS_Y = 0.138;
const HEAD_RADIUS_Z = 0.123;

function gaussian(value: number, width: number): number {
  return Math.exp(-((value / width) ** 2));
}

function smoothRange(edge0: number, edge1: number, value: number): number {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function orientBetween(mesh: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3): void {
  const direction = new THREE.Vector3().subVectors(to, from);
  const length = direction.length();
  mesh.position.copy(from).addScaledVector(direction, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  mesh.scale.set(1, length, 1);
}

function addCylinderBetween(
  parent: THREE.Object3D,
  from: THREE.Vector3,
  to: THREE.Vector3,
  radiusTop: number,
  radiusBottom: number,
  material: THREE.Material,
  radialSegments = 16,
): THREE.Mesh<THREE.CylinderGeometry, THREE.Material> {
  const direction = new THREE.Vector3().subVectors(to, from);
  const length = direction.length();
  const geometry = new THREE.CylinderGeometry(radiusTop, radiusBottom, length, radialSegments, 1, false);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.copy(from).addScaledVector(direction, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  parent.add(mesh);
  return mesh;
}

function makeStrip(
  points: readonly THREE.Vector3[],
  width: number,
  material: THREE.Material,
  uvRepeat = 1,
): THREE.Mesh<THREE.BufferGeometry, THREE.Material> {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const front = new THREE.Vector3(0, 0, 1);
  const tangent = new THREE.Vector3();
  const side = new THREE.Vector3();
  let length = 0;
  for (let i = 0; i < points.length; i += 1) {
    const previous = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    tangent.subVectors(next, previous).normalize();
    side.copy(front).cross(tangent).normalize().multiplyScalar(width * 0.5);
    const point = points[i];
    if (i > 0) length += points[i].distanceTo(points[i - 1]);
    positions.push(point.x - side.x, point.y - side.y, point.z - side.z);
    positions.push(point.x + side.x, point.y + side.y, point.z + side.z);
    uvs.push(0, (length / Math.max(0.001, width * 8)) * uvRepeat);
    uvs.push(1, (length / Math.max(0.001, width * 8)) * uvRepeat);
    if (i < points.length - 1) {
      const a = i * 2;
      indices.push(a, a + 2, a + 1, a + 2, a + 3, a + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  return mesh;
}

/**
 * 球面雕刻。坐标保持单位球，仅在正面施加位移，避免后脑勺出现鼻子的鬼影。
 */
function createHeadGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.SphereGeometry(1, 192, 128);
  const position = geometry.attributes.position as THREE.BufferAttribute;
  const vertex = new THREE.Vector3();
  for (let i = 0; i < position.count; i += 1) {
    vertex.fromBufferAttribute(position, i);
    const nx = vertex.x;
    const ny = vertex.y;
    const nz = vertex.z;
    const front = smoothRange(-0.05, 0.78, nz);
    const lower = smoothRange(0.12, -0.86, ny);
    const jawLine = smoothRange(-0.2, -0.9, ny);

    // 先塑头骨：后脑圆，颧骨略宽，下颌收窄，额头稍向后斜。
    let x = nx * HEAD_RADIUS_X;
    let y = ny * HEAD_RADIUS_Y;
    let z = nz * HEAD_RADIUS_Z;
    x *= 1 - lower * 0.2 * (0.42 + front * 0.58);
    x *= 1 + (1 - Math.abs(ny)) * 0.025;
    z *= 0.94 + 0.06 * front;
    y += smoothRange(0.45, 0.9, ny) * 0.002;

    // 额头向后、下巴向前，形成侧面轮廓。
    z -= smoothRange(0.2, 0.9, ny) * 0.007 * front;
    z += jawLine * 0.006 * front;

    // 五官位移（单位：米）。所有高斯项都只作用于面部。
    const socketL = gaussian(Math.abs(nx) - 0.33, 0.13) * gaussian(ny - 0.085, 0.105);
    const brow = gaussian(Math.abs(nx) - 0.32, 0.19) * gaussian(ny - 0.205, 0.065);
    const bridge = gaussian(nx, 0.085) * gaussian(ny + 0.025, 0.22);
    const noseTip = gaussian(nx, 0.095) * gaussian(ny + 0.17, 0.062);
    const noseWing = gaussian(Math.abs(nx) - 0.105, 0.055) * gaussian(ny + 0.185, 0.055);
    const underNose = gaussian(nx, 0.05) * gaussian(ny + 0.255, 0.045);
    const cheekbone = gaussian(Math.abs(nx) - 0.48, 0.21) * gaussian(ny + 0.18, 0.16);
    const temple = gaussian(Math.abs(nx) - 0.71, 0.17) * gaussian(ny - 0.08, 0.2);
    const philtrum = gaussian(nx, 0.026) * gaussian(ny + 0.315, 0.07);
    const upperLip = gaussian(nx, 0.15) * gaussian(ny + 0.415, 0.032);
    const lowerLip = gaussian(nx, 0.14) * gaussian(ny + 0.49, 0.042);
    const mouthSeam = gaussian(nx, 0.21) * gaussian(ny + 0.448, 0.014);
    const chin = gaussian(nx, 0.18) * gaussian(ny + 0.66, 0.1);
    const nasolabial = gaussian(Math.abs(nx) - 0.19, 0.06) * gaussian(ny + 0.34, 0.08);

    z += front * (
      -0.011 * socketL
      + 0.007 * brow
      + 0.027 * bridge
      + 0.032 * noseTip
      + 0.009 * noseWing
      - 0.009 * underNose
      + 0.008 * cheekbone
      - 0.007 * temple
      - 0.0035 * philtrum
      + 0.0035 * upperLip
      + 0.0075 * lowerLip
      - 0.002 * mouthSeam
      + 0.007 * chin
      - 0.0025 * nasolabial
    );
    // 眼窝内侧再深一点，让眼睛陷进去而不是贴在脸上。
    z -= front * socketL * 0.007;
    // 鼻梁两侧有清晰的转折。
    z -= front * gaussian(Math.abs(nx) - 0.125, 0.035) * gaussian(ny + 0.02, 0.21) * 0.006;
    // 嘴角微微向下。
    z -= front * gaussian(Math.abs(nx) - 0.19, 0.04) * gaussian(ny + 0.44, 0.04) * 0.002;

    position.setXYZ(i, x, y, z);
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function createHand(material: THREE.Material, nailMaterial: THREE.Material, mirrored: boolean): THREE.Group {
  const group = new THREE.Group();
  const sign = mirrored ? -1 : 1;
  const palmGeometry = new RoundedBoxGeometry(0.052, 0.022, 0.062, 3, 0.012);
  const palm = new THREE.Mesh(palmGeometry, material);
  palm.position.set(0, 0.018, 0.005);
  palm.scale.set(1, 1, 1);
  group.add(palm);

  const palmPadGeometry = new THREE.SphereGeometry(0.028, 24, 16);
  const pad = new THREE.Mesh(palmPadGeometry, material);
  pad.scale.set(1, 0.48, 1.05);
  pad.position.set(0, 0.004, 0.012);
  group.add(pad);

  const fingerGeometries: THREE.BufferGeometry[] = [];
  const nailMat = nailMaterial;
  for (let i = 0; i < 4; i += 1) {
    const x = (-0.018 + i * 0.012) * sign;
    const length = 0.054 - Math.abs(i - 1.5) * 0.006;
    const points = [
      new THREE.Vector3(x, 0.018, 0.035),
      new THREE.Vector3(x + 0.002 * sign, 0.014, 0.055 + length * 0.4),
      new THREE.Vector3(x + 0.002 * sign, -0.008, 0.06 + length * 0.6),
      new THREE.Vector3(x + 0.001 * sign, -0.026, 0.04 + length * 0.25),
    ];
    const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
    const finger = makeTaperedTube(curve, (t) => 0.0064 * (1 - t * 0.25), 18, 8);
    fingerGeometries.push(finger);
    const nailGeometry = new THREE.SphereGeometry(0.0032, 12, 8);
    const nail = new THREE.Mesh(nailGeometry, nailMat);
    nail.scale.set(1.3, 0.38, 1.6);
    nail.position.set(x + 0.002 * sign, -0.026, 0.053 + length * 0.25);
    nail.rotation.x = -0.45;
    group.add(nail);
  }
  const thumbPoints = [
    new THREE.Vector3(-0.028 * sign, 0.011, -0.004),
    new THREE.Vector3(-0.036 * sign, 0.005, 0.025),
    new THREE.Vector3(-0.029 * sign, -0.008, 0.045),
    new THREE.Vector3(-0.015 * sign, -0.012, 0.053),
  ];
  fingerGeometries.push(makeTaperedTube(
    new THREE.CatmullRomCurve3(thumbPoints, false, 'centripetal'),
    (t) => 0.0075 * (1 - t * 0.18),
    16,
    8,
  ));
  const fingers = new THREE.Mesh(mergeGeometryList(fingerGeometries), material);
  group.add(fingers);
  for (const geometry of fingerGeometries) geometry.dispose();

  const thumbNail = new THREE.Mesh(new THREE.SphereGeometry(0.0035, 12, 8), nailMat);
  thumbNail.scale.set(1.5, 0.35, 1.1);
  thumbNail.position.set(-0.018 * sign, -0.012, 0.056);
  thumbNail.rotation.x = -0.5;
  group.add(thumbNail);
  return group;
}

export class Emperor {
  readonly root = new THREE.Group();

  private readonly textures: TextureSet;
  private readonly reducedMotion: boolean;
  private materials: ReturnType<Emperor['buildMaterials']> | null = null;
  private readonly body = new THREE.Group();
  private readonly headPivot = new THREE.Group();
  private readonly beardPivot = new THREE.Group();
  private readonly crown = new THREE.Group();
  private readonly beadMesh: THREE.InstancedMesh;
  private readonly beadThreads: THREE.LineSegments;
  private readonly beadThreadPositions: Float32Array;
  private readonly beadStrings: Array<{ x: number; z: number; side: number; phase: number }> = [];
  private readonly beadDummy = new THREE.Object3D();
  private readonly lids: THREE.Group[] = [];
  private readonly armGroups: THREE.Group[] = [];
  private readonly armRest: THREE.Euler[] = [];
  private readonly ribbonMeshes: Array<{
    mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>;
    base: Float32Array;
    length: number;
    phase: number;
  }> = [];
  private readonly pendantGroup = new THREE.Group();
  private readonly skirt: THREE.Mesh;
  private readonly chest: THREE.Mesh;
  private readonly eyeGroups: THREE.Group[] = [];
  private readonly torsoSpring: SpringState = createSpring();
  private readonly torsoRollSpring: SpringState = createSpring();
  private readonly headPitchSpring: SpringState = createSpring();
  private readonly headRollSpring: SpringState = createSpring();
  private readonly bounceSpring: SpringState = createSpring();
  private readonly beardPitchSpring: SpringState = createSpring();
  private readonly beardRollSpring: SpringState = createSpring();
  private readonly pendantSpring: SpringState = createSpring();
  private readonly rng = mulberry32(0xace1);
  private elapsed = 0;
  private blinkAt = 2.4;
  private blinkProgress = -1;

  constructor(options: EmperorOptions) {
    this.textures = options.textures;
    this.reducedMotion = options.reducedMotion;
    this.root.name = 'emperor';
    this.root.add(this.body);
    this.body.position.set(0, 0.045, 0);
    this.skirt = this.buildSkirt();
    this.chest = this.buildTorso();
    this.buildNeckAndHead();
    this.buildArms();
    this.buildLegs();
    this.buildPelvisAndBelt();
    this.buildPendants();
    this.beardPivot.position.set(0, 0.104, 0.105);
    this.headPivot.add(this.beardPivot);
    this.buildFacialHair();
    // 冕冠的玉珠与丝线一次性分配。
    const beadCount = 24 * 6;
    this.beadMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.0057, 12, 8),
      new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        roughness: 0.3,
        metalness: 0.04,
        clearcoat: 0.5,
        clearcoatRoughness: 0.28,
        sheen: 0.25,
        sheenColor: new THREE.Color(0x4d6655),
      }),
      beadCount,
    );
    this.beadMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const colors = new Float32Array(beadCount * 3);
    const jade = new THREE.Color(0x68856f);
    const ivory = new THREE.Color(0xc9bb9c);
    const cinnabar = new THREE.Color(0x873b2f);
    for (let i = 0; i < beadCount; i += 1) {
      const color = i % 7 === 0 ? cinnabar : i % 3 === 0 ? ivory : jade;
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }
    this.beadMesh.instanceColor = new THREE.InstancedBufferAttribute(colors, 3);
    this.crown.add(this.beadMesh);
    const threadVertices = new Float32Array(24 * 5 * 2 * 3);
    this.beadThreadPositions = threadVertices;
    const threadGeometry = new THREE.BufferGeometry();
    threadGeometry.setAttribute('position', new THREE.BufferAttribute(threadVertices, 3));
    (threadGeometry.attributes.position as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
    this.beadThreads = new THREE.LineSegments(
      threadGeometry,
      new THREE.LineBasicMaterial({ color: 0x4c3c29, transparent: true, opacity: 0.78 }),
    );
    this.beadThreads.frustumCulled = false;
    this.crown.add(this.beadThreads);
    this.buildCrownBoard();
    this.buildRibbons();
    this.updateCrownStrings();
    this.root.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
  }

  update(dt: number, pose: RidePose): void {
    const step = Math.min(Math.max(dt, 0), 0.08);
    this.elapsed += step;
    const calm = this.reducedMotion ? 0.38 : 1;

    // 躯干不是刚性跟着车：它先愣一下，再被惯性拖着走。
    const torsoTarget = clamp(
      -pose.pitch * (0.32 + (calm - 0.4) * 0.1)
        + 0.025
        + Math.sin(this.elapsed * 0.83) * 0.008,
      -0.1,
      0.15,
    ) * calm;
    const torsoRollTarget = clamp(-pose.roll * 0.36 + Math.sin(this.elapsed * 0.57) * 0.006, -0.08, 0.08) * calm;
    stepSpring(this.torsoSpring, torsoTarget, 6.2, 0.36, step);
    stepSpring(this.torsoRollSpring, torsoRollTarget, 4.6, 0.4, step);
    stepSpring(this.bounceSpring, -pose.bounce * 0.55 + Math.sin(this.elapsed * 1.15) * 0.0018, 13, 0.45, step);

    this.body.rotation.x = limitSecondary(this.torsoSpring.value, 0.16);
    this.body.rotation.z = limitSecondary(this.torsoRollSpring.value, 0.11);
    this.body.position.y = 0.045 + limitSecondary(this.bounceSpring.value, 0.035);

    // 头比身体慢半拍，同时保留一点“端坐”的控制感。
    const headTarget = clamp(
      -pose.pitch * 0.2 - this.torsoSpring.value * 0.55
        + Math.sin(this.elapsed * 0.91) * 0.012,
      -0.1,
      0.1,
    ) * calm;
    const headRollTarget = clamp(
      -pose.roll * 0.23 + Math.sin(this.elapsed * 0.43 + 1.7) * 0.007,
      -0.07,
      0.07,
    ) * calm;
    stepSpring(this.headPitchSpring, headTarget, 3.9, 0.5, step);
    stepSpring(this.headRollSpring, headRollTarget, 3.1, 0.52, step);
    this.headPivot.rotation.x = limitSecondary(this.headPitchSpring.value, 0.13);
    this.headPivot.rotation.z = limitSecondary(this.headRollSpring.value, 0.09);
    this.headPivot.rotation.y = limitSecondary(
      -pose.yaw * 0.45 + Math.sin(this.elapsed * 0.29 + 0.8) * 0.018,
      0.1,
    );
    const gaze = limitSecondary(-pose.yaw * 0.16 + Math.sin(this.elapsed * 0.21 + 2.4) * 0.018, 0.03);
    this.eyeGroups.forEach((eye) => {
      eye.rotation.y = (eye.userData.baseYaw as number) + gaze;
    });

    // 宽袖随惯性反向甩动，冕旒、胡须、组佩再延迟一层。
    this.armGroups.forEach((arm, index) => {
      const rest = this.armRest[index];
      const side = index === 0 ? 1 : -1;
      arm.rotation.x = rest.x
        + limitSecondary(-pose.pitch * 0.32 + this.torsoSpring.value * 0.7, 0.12) * calm;
      arm.rotation.z = rest.z
        + side * limitSecondary(pose.roll * 0.22 + Math.sin(this.elapsed * 0.8 + index) * 0.007, 0.06) * calm;
      arm.rotation.y = rest.y + side * limitSecondary(pose.yaw * 0.1, 0.04);
    });

    const beardTarget = limitSecondary(
      -pose.pitch * 0.7 - pose.bounce * 1.2 + Math.sin(this.elapsed * 1.7) * 0.018,
      0.18,
    ) * calm;
    const beardRollTarget = limitSecondary(
      -pose.roll * 0.7 + Math.sin(this.elapsed * 1.3) * 0.012,
      0.12,
    ) * calm;
    stepSpring(this.beardPitchSpring, beardTarget, 4.5, 0.35, step);
    stepSpring(this.beardRollSpring, beardRollTarget, 3.7, 0.42, step);
    this.beardPivot.rotation.x = this.beardPitchSpring.value;
    this.beardPivot.rotation.z = this.beardRollSpring.value;

    stepSpring(
      this.pendantSpring,
      limitSecondary(-pose.pitch * 0.8 - pose.roll * 0.5, 0.2) * calm,
      4.2,
      0.3,
      step,
    );
    this.pendantGroup.rotation.x = this.pendantSpring.value;
    this.pendantGroup.rotation.z = -this.pendantSpring.value * 0.55;

    this.updateRibbons(pose);
    this.updateCrownStrings(pose);
    this.updateBlink(step);
    this.chest.scale.set(1 + Math.sin(this.elapsed * 1.13) * 0.0025, 1, 1 + Math.sin(this.elapsed * 1.13) * 0.003);
    this.skirt.rotation.x = limitSecondary(pose.pitch * 0.12 - this.torsoSpring.value * 0.28, 0.05);
  }

  private buildMaterials(): {
    skin: THREE.MeshPhysicalMaterial;
    robe: THREE.MeshPhysicalMaterial;
    robeInner: THREE.MeshPhysicalMaterial;
    trim: THREE.MeshPhysicalMaterial;
    redSilk: THREE.MeshPhysicalMaterial;
    lacquer: THREE.MeshPhysicalMaterial;
    gold: THREE.MeshStandardMaterial;
    hair: THREE.MeshStandardMaterial;
    hairGray: THREE.MeshStandardMaterial;
    jade: THREE.MeshPhysicalMaterial;
    eyeWhite: THREE.MeshPhysicalMaterial;
    iris: THREE.MeshStandardMaterial;
    lips: THREE.MeshPhysicalMaterial;
    nail: THREE.MeshPhysicalMaterial;
    sole: THREE.MeshStandardMaterial;
  } {
    const t = this.textures;
    const skin = new THREE.MeshPhysicalMaterial({
      color: 0xd2a07c,
      map: t.skinMap,
      normalMap: t.skinNormal,
      normalScale: new THREE.Vector2(0.38, 0.38),
      roughnessMap: t.skinRough,
      roughness: 0.64,
      metalness: 0,
      clearcoat: 0.03,
      clearcoatRoughness: 0.66,
      sheen: 0.16,
      sheenColor: new THREE.Color(0x9c5f49),
      sheenRoughness: 0.65,
      envMapIntensity: 0.48,
    });
    // 玄色衮服：织物的信息交给剪裁、滚边与刺绣，底布保持干净的黑。
    // 之前把大尺度凹凸贴图铺在宽袖上，会在侧光下读成迷彩；这里刻意不用。
    const robe = new THREE.MeshPhysicalMaterial({
      color: 0x0c0d0f,
      roughness: 0.8,
      metalness: 0,
      sheen: 0.62,
      sheenColor: new THREE.Color(0x2e1c17),
      sheenRoughness: 0.46,
      clearcoat: 0.05,
      clearcoatRoughness: 0.6,
      side: THREE.DoubleSide,
      envMapIntensity: 0.5,
    });
    const robeInner = robe.clone();
    robeInner.color = new THREE.Color(0x2a0a0c);
    robeInner.map = t.curtainMap;
    robeInner.sheenColor = new THREE.Color(0x7e1e1a);
    robeInner.side = THREE.DoubleSide;
    const trim = new THREE.MeshPhysicalMaterial({
      color: 0xc6a25d,
      map: t.trimMap,
      roughness: 0.36,
      metalness: 0.24,
      sheen: 0.5,
      sheenColor: new THREE.Color(0x85422d),
      clearcoat: 0.18,
      side: THREE.DoubleSide,
      envMapIntensity: 1.1,
    });
    const redSilk = new THREE.MeshPhysicalMaterial({
      color: 0x8b2425,
      map: t.curtainMap,
      normalMap: t.curtainNormal,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughnessMap: t.curtainRough,
      roughness: 0.85,
      metalness: 0,
      sheen: 1,
      sheenColor: new THREE.Color(0xd55a3d),
      sheenRoughness: 0.45,
      side: THREE.DoubleSide,
      envMapIntensity: 0.8,
    });
    const lacquer = new THREE.MeshPhysicalMaterial({
      color: 0x17191a,
      map: t.lacquerMap,
      normalMap: t.lacquerNormal,
      normalScale: new THREE.Vector2(0.4, 0.4),
      roughnessMap: t.lacquerRough,
      roughness: 0.55,
      metalness: 0.08,
      clearcoat: 0.85,
      clearcoatRoughness: 0.26,
      envMapIntensity: 0.85,
    });
    const gold = new THREE.MeshStandardMaterial({
      color: 0xc7a25b,
      map: t.goldMap,
      roughnessMap: t.goldRough,
      metalness: 0.9,
      roughness: 0.34,
      envMapIntensity: 1.25,
    });
    const hair = new THREE.MeshStandardMaterial({
      color: 0x181411,
      roughness: 0.36,
      metalness: 0.04,
    });
    const hairGray = new THREE.MeshStandardMaterial({
      color: 0x5c5349,
      roughness: 0.48,
      metalness: 0.02,
    });
    const jade = new THREE.MeshPhysicalMaterial({
      color: 0x78927c,
      roughness: 0.22,
      metalness: 0,
      transmission: 0.08,
      thickness: 0.02,
      ior: 1.5,
      clearcoat: 1,
      clearcoatRoughness: 0.12,
      emissive: new THREE.Color(0x0b1b12),
      emissiveIntensity: 0.25,
      envMapIntensity: 1.3,
    });
    const eyeWhite = new THREE.MeshPhysicalMaterial({
      color: 0x2a201a,
      roughness: 0.28,
      clearcoat: 0.62,
      clearcoatRoughness: 0.2,
    });
    const iris = new THREE.MeshStandardMaterial({
      map: t.iris,
      color: 0xffffff,
      roughness: 0.18,
      metalness: 0.05,
      envMapIntensity: 0.7,
    });
    const lips = new THREE.MeshPhysicalMaterial({
      color: 0x66382f,
      roughness: 0.42,
      clearcoat: 0.28,
      clearcoatRoughness: 0.45,
      sheen: 0.3,
    });
    const nail = new THREE.MeshPhysicalMaterial({
      color: 0xc9a68d,
      roughness: 0.38,
      clearcoat: 0.3,
    });
    const sole = new THREE.MeshStandardMaterial({
      color: 0x29090a,
      roughness: 0.58,
      metalness: 0.02,
    });
    return { skin, robe, robeInner, trim, redSilk, lacquer, gold, hair, hairGray, jade, eyeWhite, iris, lips, nail, sole };
  }

  private getMaterials(): ReturnType<Emperor['buildMaterials']> {
    if (!this.materials) this.materials = this.buildMaterials();
    return this.materials;
  }

  private buildTorso(): THREE.Mesh {
    const materials = this.getMaterials();
    const torsoGeometry = makeLoftGeometry([
      { y: -0.02, radiusX: 0.17, radiusZ: 0.125 },
      { y: 0.06, radiusX: 0.205, radiusZ: 0.146 },
      { y: 0.14, radiusX: 0.185, radiusZ: 0.132 },
      { y: 0.25, radiusX: 0.2, radiusZ: 0.143 },
      { y: 0.37, radiusX: 0.238, radiusZ: 0.16 },
      { y: 0.46, radiusX: 0.275, radiusZ: 0.175 },
      { y: 0.51, radiusX: 0.245, radiusZ: 0.16 },
      { y: 0.54, radiusX: 0.15, radiusZ: 0.115 },
    ], 48, true);
    const torso = new THREE.Mesh(torsoGeometry, materials.robe);
    torso.name = '玄色衮服';
    this.body.add(torso);

    // 右衽：左襟压过右襟，沿人的右侧斜下。
    const collarGold = makeStrip([
      new THREE.Vector3(0.19, 0.525, 0.08),
      new THREE.Vector3(0.09, 0.548, 0.135),
      new THREE.Vector3(0.0, 0.53, 0.16),
      new THREE.Vector3(-0.055, 0.43, 0.168),
      new THREE.Vector3(-0.11, 0.28, 0.16),
      new THREE.Vector3(-0.16, 0.13, 0.142),
    ], 0.062, materials.trim, 1.5);
    collarGold.position.z = 0.001;
    this.body.add(collarGold);
    const collarBlack = makeStrip([
      new THREE.Vector3(0.188, 0.526, 0.084),
      new THREE.Vector3(0.09, 0.548, 0.138),
      new THREE.Vector3(0.002, 0.53, 0.163),
      new THREE.Vector3(-0.053, 0.432, 0.171),
      new THREE.Vector3(-0.108, 0.282, 0.163),
      new THREE.Vector3(-0.156, 0.135, 0.145),
    ], 0.038, materials.robe, 1);
    this.body.add(collarBlack);
    const innerCollar = makeStrip([
      new THREE.Vector3(0.13, 0.548, 0.085),
      new THREE.Vector3(0.055, 0.553, 0.122),
      new THREE.Vector3(0.0, 0.545, 0.135),
      new THREE.Vector3(-0.055, 0.52, 0.142),
    ], 0.022, materials.redSilk);
    this.body.add(innerCollar);

    // 领口、袖口与下摆的金红滚边。
    const neckBand = new THREE.Mesh(
      new THREE.TorusGeometry(0.071, 0.011, 10, 48, Math.PI * 1.55),
      materials.trim,
    );
    neckBand.position.set(0, 0.534, 0.048);
    neckBand.rotation.set(Math.PI / 2, 0, Math.PI * 0.225);
    this.body.add(neckBand);

    // 背部襕边。
    const backBand = makeStrip([
      new THREE.Vector3(-0.22, 0.44, -0.11),
      new THREE.Vector3(0, 0.47, -0.158),
      new THREE.Vector3(0.22, 0.44, -0.11),
    ], 0.032, materials.trim);
    this.body.add(backBand);

    // 胸前十二章纹金线圆徽。
    const decalGeometry = new THREE.PlaneGeometry(0.235, 0.235, 16, 16);
    const decalPosition = decalGeometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < decalPosition.count; i += 1) {
      const x = decalPosition.getX(i);
      decalPosition.setZ(i, -x * x * 1.6);
    }
    decalGeometry.computeVertexNormals();
    const decalMaterial = new THREE.MeshStandardMaterial({
      map: this.textures.robeEmblem,
      transparent: true,
      alphaTest: 0.02,
      depthWrite: false,
      roughness: 0.35,
      metalness: 0.52,
      color: 0xd6b06a,
      emissive: new THREE.Color(0x4a2d10),
      emissiveIntensity: 0.22,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      side: THREE.DoubleSide,
    });
    const emblem = new THREE.Mesh(decalGeometry, decalMaterial);
    emblem.position.set(0, 0.33, 0.171);
    emblem.rotation.x = -0.07;
    emblem.renderOrder = 3;
    this.body.add(emblem);

    // 肩头的云雷暗金补子。
    for (const side of [-1, 1]) {
      const shoulderDecalGeometry = new THREE.PlaneGeometry(0.13, 0.18, 8, 8);
      const shoulderDecal = new THREE.Mesh(shoulderDecalGeometry, decalMaterial.clone());
      (shoulderDecal.material as THREE.MeshStandardMaterial).map = this.textures.robeEmblem;
      (shoulderDecal.material as THREE.MeshStandardMaterial).opacity = 0.5;
      shoulderDecal.position.set(side * 0.24, 0.44, 0.055);
      shoulderDecal.rotation.set(-0.6, side * 0.5, side * 0.2);
      shoulderDecal.scale.set(0.7, 0.55, 0.7);
      this.body.add(shoulderDecal);
    }

    const chestGroup = new THREE.Group();
    chestGroup.name = '胸前织锦';
    this.body.add(chestGroup);
    return torso;
  }

  private buildSkirt(): THREE.Mesh {
    // 下裳是整件衣服的重量：从腰一直落到脚踏，把坐姿收成一个稳的钟形。
    const cloth = new THREE.MeshPhysicalMaterial({
      color: 0x0b0c0e,
      roughness: 0.84,
      metalness: 0,
      sheen: 0.55,
      sheenColor: new THREE.Color(0x2a1a17),
      sheenRoughness: 0.5,
      side: THREE.DoubleSide,
      envMapIntensity: 0.45,
    });
    const geometry = makeLoftGeometry([
      { y: 0.09, radiusX: 0.19, radiusZ: 0.14 },
      { y: -0.02, radiusX: 0.225, radiusZ: 0.175, offsetZ: 0.015 },
      { y: -0.18, radiusX: 0.295, radiusZ: 0.235, offsetZ: 0.04 },
      { y: -0.36, radiusX: 0.355, radiusZ: 0.285, offsetZ: 0.075 },
      { y: -0.49, radiusX: 0.395, radiusZ: 0.315, offsetZ: 0.085 },
      { y: -0.515, radiusX: 0.404, radiusZ: 0.322, offsetZ: 0.088 },
    ], 56, false);
    const skirt = new THREE.Mesh(geometry, cloth);
    skirt.name = '下裳';
    skirt.position.y = -0.02;
    this.body.add(skirt);

    const hem = new THREE.Mesh(makeLoftGeometry([
      { y: -0.495, radiusX: 0.397, radiusZ: 0.317, offsetZ: 0.086 },
      { y: -0.53, radiusX: 0.408, radiusZ: 0.326, offsetZ: 0.09 },
      { y: -0.545, radiusX: 0.395, radiusZ: 0.315, offsetZ: 0.087 },
    ], 56, false), new THREE.MeshPhysicalMaterial({
      color: 0xc5a45d,
      map: this.textures.trimMap,
      roughness: 0.48,
      metalness: 0.12,
      side: THREE.DoubleSide,
      envMapIntensity: 1,
    }));
    hem.position.y = -0.02;
    this.body.add(hem);

    // 两片垂在膝前的蔽膝，让坐姿不呈一个圆锥。
    for (const side of [-1, 1]) {
      const panelGeometry = new THREE.PlaneGeometry(0.2, 0.46, 8, 14);
      const positions = panelGeometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < positions.count; i += 1) {
        const x = positions.getX(i);
        const y = positions.getY(i);
        positions.setZ(i, -Math.abs(x) * 0.22 - (y + 0.23) ** 2 * 0.22);
      }
      panelGeometry.computeVertexNormals();
      const panel = new THREE.Mesh(panelGeometry, cloth);
      panel.position.set(side * 0.11, -0.06, 0.27);
      panel.rotation.set(-0.16, side * 0.05, side * 0.02);
      this.body.add(panel);
    }

    // 裙摆上的一圈金云纹，用很薄的贴片压住黑布，远看是一条礼制金线。
    const bandGeometry = new THREE.CylinderGeometry(1, 1, 0.07, 72, 1, true);
    const bandMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xb8934e,
      map: this.textures.trimMap,
      roughness: 0.42,
      metalness: 0.24,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      envMapIntensity: 1,
    });
    const band = new THREE.Mesh(bandGeometry, bandMaterial);
    band.scale.set(0.376, 1, 0.306);
    band.position.set(0, -0.405, 0.092);
    this.body.add(band);
    return skirt;
  }

  private buildNeckAndHead(): void {
    const materials = this.getMaterials();
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.058, 0.11, 24, 4), materials.skin);
    neck.position.set(0, 0.565, 0.01);
    this.body.add(neck);

    // 高领把颈部收进衣服里，也把冕冠的黑色从下巴托住。
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07, 0.082, 0.085, 32, 2, true),
      materials.robe,
    );
    collar.position.set(0, 0.558, 0.012);
    this.body.add(collar);
    const collarEdge = new THREE.Mesh(new THREE.TorusGeometry(0.069, 0.0038, 8, 36), materials.trim);
    collarEdge.rotation.x = Math.PI / 2;
    collarEdge.position.set(0, 0.6, 0.012);
    this.body.add(collarEdge);
    const collarInner = new THREE.Mesh(
      new THREE.CylinderGeometry(0.062, 0.066, 0.04, 28, 1, true),
      materials.redSilk,
    );
    collarInner.position.set(0, 0.579, 0.012);
    this.body.add(collarInner);

    this.headPivot.position.set(0, 0.6, 0.012);
    this.body.add(this.headPivot);
    const head = new THREE.Mesh(createHeadGeometry(), materials.skin);
    head.position.set(0, 0.188, 0.018);
    head.name = '始皇帝面容';
    this.headPivot.add(head);

    // 鼻梁与鼻头再压一层实体，保证侧光下有真正的起伏，而不是一张平面的脸。
    const noseBridge = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), materials.skin);
    noseBridge.scale.set(0.016, 0.055, 0.022);
    noseBridge.position.set(0, 0.182, 0.158);
    noseBridge.rotation.x = 0.08;
    this.headPivot.add(noseBridge);
    const noseTip = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), materials.skin);
    noseTip.scale.set(0.019, 0.016, 0.018);
    noseTip.position.set(0, 0.154, 0.173);
    this.headPivot.add(noseTip);

    // 耳廓：外耳、耳甲与一点暗部。
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), materials.skin);
      ear.scale.set(0.012, 0.042, 0.028);
      ear.position.set(side * 0.104, 0.185, 0.002);
      ear.rotation.set(0.06, side * 0.24, side * 0.06);
      this.headPivot.add(ear);
      const innerEar = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshPhysicalMaterial({
        color: 0x8e5b49,
        roughness: 0.55,
        clearcoat: 0.1,
      }));
      innerEar.scale.set(0.004, 0.026, 0.017);
      innerEar.position.set(side * 0.112, 0.186, 0.008);
      innerEar.rotation.set(0.06, side * 0.24, side * 0.06);
      this.headPivot.add(innerEar);
      const rim = new THREE.Mesh(
        new THREE.TorusGeometry(0.028, 0.003, 8, 28),
        materials.skin,
      );
      rim.scale.set(0.38, 1, 1);
      rim.position.set(side * 0.109, 0.185, 0.006);
      rim.rotation.set(0.06, side * 0.24, side * 0.06);
      this.headPivot.add(rim);
    }

    // 眼睛：窄而深，眼白只从上下睑之间露出一线。
    for (const side of [-1, 1]) {
      const eye = new THREE.Group();
      eye.position.set(side * 0.043, 0.2, 0.112);
      eye.rotation.y = -side * 0.035;
      eye.userData.baseYaw = -side * 0.035;
      eye.userData.side = side;
      this.headPivot.add(eye);
      this.eyeGroups.push(eye);
      const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.0146, 32, 24), materials.eyeWhite);
      sclera.scale.set(1, 0.86, 0.7);
      eye.add(sclera);
      const iris = new THREE.Mesh(new THREE.CircleGeometry(0.0108, 32), materials.iris);
      iris.position.set(0, 0, 0.014);
      eye.add(iris);
      const pupil = new THREE.Mesh(
        new THREE.CircleGeometry(0.0048, 20),
        new THREE.MeshBasicMaterial({ color: 0x080605 }),
      );
      pupil.position.set(0, 0, 0.0146);
      eye.add(pupil);
      const highlight = new THREE.Mesh(
        new THREE.CircleGeometry(0.0014, 12),
        new THREE.MeshBasicMaterial({ color: 0xf3e6cf, transparent: true, opacity: 0.7 }),
      );
      highlight.position.set(-0.0025, 0.0026, 0.0149);
      eye.add(highlight);

      const upperLid = new THREE.Group();
      const lidGeometry = new THREE.SphereGeometry(0.0153, 32, 20, 0, TAU, 0, 1.24);
      const lid = new THREE.Mesh(lidGeometry, materials.skin);
      lid.castShadow = false;
      upperLid.add(lid);
      upperLid.rotation.x = 0.09;
      eye.add(upperLid);
      this.lids.push(upperLid);

      const crease = new THREE.Mesh(
        new THREE.TorusGeometry(0.0118, 0.0006, 5, 22, Math.PI * 0.78),
        new THREE.MeshBasicMaterial({ color: 0x4e2e23, transparent: true, opacity: 0.62 }),
      );
      crease.position.set(0, 0.0052, 0.0123);
      crease.rotation.z = Math.PI * 0.11;
      eye.add(crease);

      const lowerLid = new THREE.Mesh(
        new THREE.SphereGeometry(0.0151, 32, 10, 0, TAU, Math.PI * 0.68, Math.PI * 0.26),
        materials.skin,
      );
      lowerLid.position.set(0, -0.0008, 0.0004);
      lowerLid.castShadow = false;
      eye.add(lowerLid);
    }

    // 眉骨上的真实毛发：先压一条浓眉底，再散一层毛。
    const browGeometries: THREE.BufferGeometry[] = [];
    const browGrayGeometries: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      const browCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.008, 0.216, 0.134),
        new THREE.Vector3(side * 0.032, 0.223, 0.14),
        new THREE.Vector3(side * 0.058, 0.219, 0.132),
        new THREE.Vector3(side * 0.078, 0.21, 0.12),
      ], false, 'centripetal');
      browGeometries.push(makeTaperedTube(
        browCurve,
        (t) => 0.0034 * (1 - t * 0.42),
        18,
        7,
      ));
      for (let i = 0; i < 42; i += 1) {
        const t = i / 41;
        const x = side * (0.012 + t * 0.064);
        const y = 0.22 + Math.sin(t * Math.PI) * 0.004 - t * 0.011 + (this.rng() - 0.5) * 0.0026;
        const z = 0.136 - t * 0.008 + (this.rng() - 0.5) * 0.0018;
        const direction = new THREE.Vector3(side * (0.42 + this.rng() * 0.28), 0.14 + this.rng() * 0.16, 0.05).normalize();
        const length = 0.014 + this.rng() * 0.009;
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(x, y, z),
          new THREE.Vector3(x + direction.x * length * 0.45, y + direction.y * length * 0.55, z + direction.z * 0.4),
          new THREE.Vector3(x + direction.x * length, y + direction.y * length - 0.003, z + direction.z * 0.6),
        ]);
        const hair = makeTaperedTube(curve, (u) => 0.00125 * (1 - u * 0.7), 6, 4);
        if (this.rng() > 0.86) browGrayGeometries.push(hair);
        else browGeometries.push(hair);
      }
    }
    const brows = new THREE.Mesh(mergeGeometryList(browGeometries), materials.hair);
    this.headPivot.add(brows);
    const grayBrows = new THREE.Mesh(mergeGeometryList(browGrayGeometries), materials.hairGray);
    this.headPivot.add(grayBrows);
    for (const geometry of [...browGeometries, ...browGrayGeometries]) geometry.dispose();

    // 鼻翼与鼻孔。
    for (const side of [-1, 1]) {
      const nostril = new THREE.Mesh(
        new THREE.SphereGeometry(0.0068, 16, 12),
        new THREE.MeshStandardMaterial({ color: 0x1e110c, roughness: 0.78 }),
      );
      nostril.scale.set(1.05, 0.42, 0.66);
      nostril.position.set(side * 0.0105, 0.153, 0.176);
      nostril.rotation.x = 0.35;
      this.headPivot.add(nostril);
    }

    // 唇部：上唇双峰、下唇和唇缝，让嘴不完全依赖贴图。
    for (const side of [-1, 1]) {
      const upper = new THREE.Mesh(new THREE.SphereGeometry(0.014, 24, 16), materials.lips);
      upper.scale.set(1.0, 0.22, 0.34);
      upper.position.set(side * 0.0125, 0.135, 0.137);
      upper.rotation.set(-0.2, 0, side * 0.16);
      this.headPivot.add(upper);
    }
    const lower = new THREE.Mesh(new THREE.SphereGeometry(0.0205, 24, 16), materials.lips);
    lower.scale.set(1.0, 0.25, 0.38);
    lower.position.set(0, 0.127, 0.137);
    this.headPivot.add(lower);
    const mouthSeam = new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.026, 0.133, 0.143),
          new THREE.Vector3(0, 0.13, 0.148),
          new THREE.Vector3(0.026, 0.133, 0.143),
        ]),
        20,
        0.0011,
        5,
        false,
      ),
      new THREE.MeshBasicMaterial({ color: 0x351712 }),
    );
    this.headPivot.add(mouthSeam);

    // 头发：贴头皮的薄壳 + 髻根。冕板会遮住上半部分。
    const hairCap = new THREE.Mesh(
      new THREE.SphereGeometry(1, 64, 32, 0, TAU, 0, 0.7),
      materials.hair,
    );
    hairCap.scale.set(HEAD_RADIUS_X * 1.025, HEAD_RADIUS_Y * 1.015, HEAD_RADIUS_Z * 1.015);
    hairCap.position.set(0, 0.188, 0.018);
    this.headPivot.add(hairCap);
    const bun = new THREE.Mesh(new THREE.SphereGeometry(0.035, 32, 24), materials.hair);
    bun.scale.set(1.0, 0.72, 0.8);
    bun.position.set(0, 0.323, -0.068);
    this.headPivot.add(bun);

    // 两缕鬓发，垂到耳后。
    const sideburnGeometries: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      for (let i = 0; i < 12; i += 1) {
        const x = side * (0.104 + this.rng() * 0.008);
        const y = 0.22 - this.rng() * 0.09;
        const z = 0.02 + this.rng() * 0.045;
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(x, y, z),
          new THREE.Vector3(x + side * 0.012, y - 0.035, z + 0.006),
          new THREE.Vector3(x + side * 0.006, y - 0.075 - this.rng() * 0.02, z + 0.012),
        ]);
        sideburnGeometries.push(makeTaperedTube(curve, (u) => 0.0014 * (1 - u * 0.75), 7, 4));
      }
    }
    const sideburns = new THREE.Mesh(mergeGeometryList(sideburnGeometries), materials.hair);
    this.headPivot.add(sideburns);
    for (const geometry of sideburnGeometries) geometry.dispose();

    this.crown.position.set(0, 0.319, 0.006);
    this.crown.scale.set(0.9, 0.96, 0.9);
    this.crown.rotation.x = -0.055;
    this.headPivot.add(this.crown);
  }

  private buildCrownBoard(): void {
    const materials = {
      gold: new THREE.MeshStandardMaterial({
        color: 0xc8a25a,
        map: this.textures.goldMap,
        roughnessMap: this.textures.goldRough,
        metalness: 0.92,
        roughness: 0.32,
      }),
      lacquer: new THREE.MeshPhysicalMaterial({
        color: 0x101112,
        map: this.textures.lacquerMap,
        normalMap: this.textures.lacquerNormal,
        roughnessMap: this.textures.lacquerRough,
        roughness: 0.42,
        clearcoat: 1,
        clearcoatRoughness: 0.18,
      }),
      jade: new THREE.MeshPhysicalMaterial({
        color: 0x89a28b,
        roughness: 0.2,
        clearcoat: 1,
        transmission: 0.08,
        thickness: 0.02,
      }),
    };
    const board = new THREE.Mesh(new RoundedBoxGeometry(0.445, 0.024, 0.29, 3, 0.006), materials.lacquer);
    board.name = '冕板';
    this.crown.add(board);
    // 板面金边与前后装饰。
    const edgeX = new THREE.BoxGeometry(0.452, 0.026, 0.012);
    for (const z of [-0.143, 0.143]) {
      const edge = new THREE.Mesh(edgeX, materials.gold);
      edge.position.set(0, 0.002, z);
      this.crown.add(edge);
    }
    const edgeZ = new THREE.BoxGeometry(0.012, 0.026, 0.29);
    for (const x of [-0.222, 0.222]) {
      const edge = new THREE.Mesh(edgeZ, materials.gold);
      edge.position.set(x, 0.002, 0);
      this.crown.add(edge);
    }
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.008, 0.014), materials.gold);
    rib.position.set(0, 0.016, 0.118);
    this.crown.add(rib);
    const medallion = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.012, 32), materials.gold);
    medallion.rotation.x = Math.PI / 2;
    medallion.position.set(0, 0.004, 0.154);
    this.crown.add(medallion);
    const jadeDisc = new THREE.Mesh(new THREE.TorusGeometry(0.023, 0.007, 10, 32), materials.jade);
    jadeDisc.position.set(0, 0.004, 0.161);
    this.crown.add(jadeDisc);
    for (let i = 0; i < 5; i += 1) {
      const x = -0.16 + i * 0.08;
      for (const z of [-0.13, 0.13]) {
        const pin = new THREE.Mesh(new THREE.SphereGeometry(0.008, 12, 8), materials.jade);
        pin.scale.set(1, 1, 0.55);
        pin.position.set(x, 0.018, z);
        this.crown.add(pin);
      }
    }
    // 冠座：贴着发顶的黑漆小冠。
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.096, 0.114, 0.065, 40, 2, true), materials.lacquer);
    base.position.set(0, -0.045, -0.005);
    this.crown.add(base);
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.102, 0.008, 8, 40), materials.gold);
    band.rotation.x = Math.PI / 2;
    band.position.set(0, -0.018, -0.005);
    this.crown.add(band);

    // 十二串，前后各十二。
    for (let row = 0; row < 2; row += 1) {
      const z = row === 0 ? 0.143 : -0.143;
      const side = row === 0 ? 1 : -1;
      for (let i = 0; i < 12; i += 1) {
        const x = -0.198 + i * 0.036;
        this.beadStrings.push({ x, z, side, phase: i * 0.52 + row * 1.7 });
      }
    }
  }

  private updateCrownStrings(pose?: RidePose): void {
    const pitch = pose?.pitch ?? 0;
    const roll = pose?.roll ?? 0;
    const speed = pose?.speed ?? 0;
    const time = this.elapsed;
    this.beadStrings.forEach((string, stringIndex) => {
      const sway = Math.sin(time * 2.15 + string.phase) * (0.0024 + speed * 0.0035);
      const swing = Math.sin(time * 1.63 + string.phase * 1.4) * (0.0018 + speed * 0.0026)
        + limitSecondary(-pitch * 0.045, 0.015)
        + limitSecondary(roll * 0.035, 0.012) * string.side;
      for (let bead = 0; bead < 6; bead += 1) {
        const level = bead + 1;
        const index = stringIndex * 6 + bead;
        this.beadDummy.position.set(
          string.x + sway * level * 0.54 + Math.sin(time * 1.1 + string.phase) * 0.0008 * level,
          -0.012 - level * 0.0148,
          string.z + swing * level * 0.6,
        );
        const scale = 1 - level * 0.018 + (stringIndex % 3) * 0.008;
        this.beadDummy.scale.setScalar(scale);
        this.beadDummy.rotation.set(time * 0.13 + stringIndex, time * 0.09, 0);
        this.beadDummy.updateMatrix();
        this.beadMesh.setMatrixAt(index, this.beadDummy.matrix);
      }
      const threadOffset = stringIndex * 10 * 3;
      let cursor = threadOffset;
      for (let segment = 0; segment < 5; segment += 1) {
        const levelA = segment + 1;
        const levelB = segment + 2;
        this.beadThreadPositions[cursor] = string.x + sway * levelA * 0.54;
        this.beadThreadPositions[cursor + 1] = -0.012 - levelA * 0.0148 + 0.006;
        this.beadThreadPositions[cursor + 2] = string.z + swing * levelA * 0.6;
        this.beadThreadPositions[cursor + 3] = string.x + sway * levelB * 0.54;
        this.beadThreadPositions[cursor + 4] = -0.012 - levelB * 0.0148 + 0.006;
        this.beadThreadPositions[cursor + 5] = string.z + swing * levelB * 0.6;
        cursor += 6;
      }
    });
    this.beadMesh.instanceMatrix.needsUpdate = true;
    this.beadThreads.geometry.attributes.position.needsUpdate = true;
  }

  private buildFacialHair(): void {
    const materials = this.getMaterials();
    const dark: THREE.BufferGeometry[] = [];
    const gray: THREE.BufferGeometry[] = [];
    const rng = this.rng;

    // 先垫一层胡须的“体”，否则远看只有几根线，像挂着的面。
    const beardMass = new THREE.Mesh(makeLoftGeometry([
      { y: 0.022, radiusX: 0.044, radiusZ: 0.011, offsetZ: 0.008 },
      { y: -0.02, radiusX: 0.062, radiusZ: 0.02, offsetZ: 0.012 },
      { y: -0.09, radiusX: 0.058, radiusZ: 0.021, offsetZ: 0.014 },
      { y: -0.15, radiusX: 0.038, radiusZ: 0.017, offsetZ: 0.013 },
      { y: -0.2, radiusX: 0.014, radiusZ: 0.009, offsetZ: 0.011 },
    ], 28, true), materials.hair);
    this.beardPivot.add(beardMass);

    // 两撇浓须先定住嘴形，再让细毛散开。
    for (const side of [-1, 1]) {
      const mustacheCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.008, 0.032, 0.037),
        new THREE.Vector3(side * 0.026, 0.016, 0.036),
        new THREE.Vector3(side * 0.043, -0.012, 0.028),
        new THREE.Vector3(side * 0.04, -0.04, 0.016),
      ], false, 'centripetal');
      dark.push(makeTaperedTube(mustacheCurve, (t) => 0.0042 * (1 - t * 0.55), 18, 7));
    }

    // 胡须以颏为轴：从下巴与两颊生出，垂到胸前。
    for (let i = 0; i < 138; i += 1) {
      const spread = (rng() - 0.5) * 0.118;
      const rootX = spread * (0.55 + Math.abs(spread) * 1.1);
      const rootY = 0.018 - Math.abs(spread) * 0.12 - rng() * 0.012;
      const rootZ = 0.012 + rng() * 0.026 - Math.abs(spread) * 0.08;
      const length = 0.15 + rng() * 0.15 + (1 - Math.abs(spread) * 8) * 0.035;
      const wave = (rng() - 0.5) * 0.03;
      const tipZ = 0.026 + rng() * 0.042;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(rootX, rootY, rootZ),
        new THREE.Vector3(rootX * 1.18 + wave, rootY - length * 0.28, rootZ + 0.024 + rng() * 0.014),
        new THREE.Vector3(rootX * 1.24 - wave, rootY - length * 0.66, tipZ + 0.012),
        new THREE.Vector3(rootX * 1.35 + wave * 0.4, rootY - length, tipZ + rng() * 0.012),
      ], false, 'centripetal');
      const geometry = makeTaperedTube(curve, (t) => (0.0018 + rng() * 0.0007) * (1 - t * 0.72), 14, 5);
      if (rng() > 0.84) gray.push(geometry);
      else dark.push(geometry);
    }
    // 两撇胡须从人中两侧向外下垂。
    for (const side of [-1, 1]) {
      for (let i = 0; i < 18; i += 1) {
        const y = 0.029 - i * 0.0014;
        const x = side * (0.006 + i * 0.0022);
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(x, y, 0.03),
          new THREE.Vector3(x + side * 0.024, y - 0.028, 0.03),
          new THREE.Vector3(x + side * 0.034, y - 0.062 - i * 0.0012, 0.02),
          new THREE.Vector3(x + side * 0.028, y - 0.093, 0.005),
        ], false, 'centripetal');
        const geometry = makeTaperedTube(curve, (t) => 0.0017 * (1 - t * 0.75), 12, 4);
        if (rng() > 0.9) gray.push(geometry);
        else dark.push(geometry);
      }
    }
    const beard = new THREE.Mesh(mergeGeometryList(dark), materials.hair);
    const beardGray = new THREE.Mesh(mergeGeometryList(gray), materials.hairGray);
    this.beardPivot.add(beard);
    this.beardPivot.add(beardGray);
    for (const geometry of [...dark, ...gray]) geometry.dispose();
  }

  private buildArms(): void {
    const materials = this.getMaterials();
    const skin = materials.skin;
    for (let index = 0; index < 2; index += 1) {
      const side = index === 0 ? 1 : -1;
      const arm = new THREE.Group();
      arm.position.set(side * 0.235, 0.47, 0.018);
      this.body.add(arm);
      this.armGroups.push(arm);
      const rest = new THREE.Euler(-0.16, side * 0.06, 0);
      this.armRest.push(rest);
      arm.rotation.copy(rest);

      // 袖子不是一根圆管，而是从肩口张开、向腕口收拢的垂布。
      const path = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(side * 0.1, -0.08, 0.08),
        new THREE.Vector3(side * 0.13, -0.17, 0.19),
        new THREE.Vector3(side * 0.08, -0.21, 0.29),
        new THREE.Vector3(side * 0.01, -0.2, 0.36),
      ], false, 'centripetal');
      const sleeveGeometry = makeTaperedTube(
        path,
        (t) => 0.062 + Math.sin(t * Math.PI) * 0.032 - t * 0.006,
        44,
        20,
      );
      const sleeve = new THREE.Mesh(sleeveGeometry, materials.robe);
      sleeve.name = '宽袖';
      arm.add(sleeve);

      // 腕口只是一道金线，不再是一个正对镜头的救生圈。
      const cuffPath = new THREE.CatmullRomCurve3([
        path.getPointAt(0.9),
        path.getPointAt(0.985),
      ]);
      const cuff = new THREE.Mesh(
        makeTaperedTube(cuffPath, (t) => 0.058 - t * 0.003, 18, 10),
        materials.trim,
      );
      arm.add(cuff);

      // 前臂内侧的一点皮肤，从袖口里露出来。
      const tangent = path.getTangentAt(0.99).normalize();
      const cuffPoint = path.getPointAt(0.98);
      const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.09, 16), skin);
      wrist.position.copy(cuffPoint).addScaledVector(tangent, 0.035);
      wrist.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent);
      arm.add(wrist);

      const hand = createHand(skin, materials.nail, side < 0);
      hand.scale.setScalar(1.16);
      const handPoint = path.getPointAt(1).clone().add(new THREE.Vector3(0, -0.026, 0.048));
      hand.position.copy(handPoint);
      hand.rotation.set(-0.9, side * 0.12, side * 0.04);
      arm.add(hand);
    }
  }

  private buildLegs(): void {
    const materials = this.getMaterials();
    const pants = new THREE.MeshPhysicalMaterial({
      color: 0x0d0e10,
      roughness: 0.88,
      metalness: 0,
      sheen: 0.35,
      sheenColor: new THREE.Color(0x2a1a17),
      side: THREE.DoubleSide,
    });
    for (const side of [-1, 1]) {
      const hip = new THREE.Vector3(side * 0.115, 0.035, 0.01);
      const knee = new THREE.Vector3(side * 0.16, -0.045, 0.31);
      const ankle = new THREE.Vector3(side * 0.175, -0.49, 0.36);
      const thigh = addCylinderBetween(this.body, hip, knee, 0.078, 0.07, pants, 24);
      thigh.name = '股';
      const shinCurve = new THREE.CatmullRomCurve3([knee, new THREE.Vector3(side * 0.17, -0.28, 0.35), ankle]);
      const shinGeometry = makeTaperedTube(shinCurve, (t) => 0.064 - t * 0.016, 20, 16);
      const shin = new THREE.Mesh(shinGeometry, pants);
      shin.name = '胫';
      this.body.add(shin);

      // 舄履：厚底、上翘的鞋头、金线滚边。
      const shoe = new THREE.Group();
      shoe.position.set(side * 0.175, -0.535, 0.395);
      shoe.rotation.y = side * 0.06;
      this.root.add(shoe);
      const upper = new THREE.Mesh(new RoundedBoxGeometry(0.105, 0.072, 0.215, 3, 0.022), materials.lacquer);
      upper.position.set(0, 0.028, 0.02);
      shoe.add(upper);
      const sole = new THREE.Mesh(new RoundedBoxGeometry(0.116, 0.035, 0.235, 3, 0.014), materials.sole);
      sole.position.set(0, -0.017, 0.022);
      shoe.add(sole);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.007, 0.18), materials.trim);
      trim.position.set(0, 0.059, 0.0);
      shoe.add(trim);
      const toeCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.015, 0.105),
        new THREE.Vector3(0, 0.035, 0.145),
        new THREE.Vector3(0, 0.062, 0.168),
        new THREE.Vector3(0, 0.085, 0.16),
      ]);
      const toe = new THREE.Mesh(makeTaperedTube(toeCurve, (t) => 0.025 * (1 - t * 0.55), 20, 10), materials.lacquer);
      shoe.add(toe);
      const toeBand = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.0045, 8, 20), materials.trim);
      toeBand.rotation.x = Math.PI / 2;
      toeBand.position.set(0, 0.058, 0.151);
      shoe.add(toeBand);

      // 御座的脚踏位置在摇摇车一侧，鞋底会落在那里。
    }
  }

  private buildPelvisAndBelt(): void {
    const materials = this.getMaterials();
    const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.18, 40, 24), materials.robe);
    pelvis.scale.set(1.15, 0.72, 0.78);
    pelvis.position.set(0, 0.055, 0.005);
    this.body.add(pelvis);

    const belt = new THREE.Mesh(makeLoftGeometry([
      { y: 0.092, radiusX: 0.207, radiusZ: 0.151 },
      { y: 0.145, radiusX: 0.199, radiusZ: 0.142 },
      { y: 0.165, radiusX: 0.192, radiusZ: 0.137 },
    ], 40, false), materials.redSilk);
    this.body.add(belt);
    for (const y of [0.093, 0.163]) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(1, 0.006, 6, 48), materials.gold);
      band.rotation.x = Math.PI / 2;
      band.scale.set(0.203, 1, 0.148);
      band.position.y = y;
      this.body.add(band);
    }
    // 带钩：金钩衔玉。
    const hookCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.06, 0.128, 0.159),
      new THREE.Vector3(0.13, 0.118, 0.172),
      new THREE.Vector3(0.17, 0.128, 0.16),
      new THREE.Vector3(0.18, 0.151, 0.145),
    ]);
    const hook = new THREE.Mesh(makeTaperedTube(hookCurve, (t) => 0.011 * (1 - t * 0.25), 24, 8), materials.gold);
    this.body.add(hook);
    const jadeHook = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.065, 8, 16), materials.jade);
    jadeHook.rotation.z = Math.PI / 2;
    jadeHook.position.set(0.11, 0.132, 0.162);
    this.body.add(jadeHook);
  }

  private buildPendants(): void {
    const materials = this.getMaterials();
    this.pendantGroup.position.set(0.175, 0.115, 0.155);
    this.pendantGroup.rotation.y = -0.2;
    this.body.add(this.pendantGroup);
    const cord = new THREE.MeshStandardMaterial({ color: 0x5e3b24, roughness: 0.8 });
    for (let i = 0; i < 3; i += 1) {
      const x = -0.026 + i * 0.026;
      const length = 0.2 + i * 0.035;
      const strand = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0018, 0.0018, length, 5),
        cord,
      );
      strand.position.set(x, -length / 2 - 0.01, i * 0.008);
      this.pendantGroup.add(strand);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.026 + i * 0.006, 0.004, 8, 28), materials.jade);
      ring.position.set(x, -length - 0.01, i * 0.008);
      ring.rotation.y = i * 0.7;
      this.pendantGroup.add(ring);
      const bead = new THREE.Mesh(new THREE.SphereGeometry(0.008, 16, 12), materials.jade);
      bead.position.set(x, -length + 0.04, i * 0.006);
      this.pendantGroup.add(bead);
      const goldClasp = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.0035, 6, 20), materials.gold);
      goldClasp.position.set(x, -length + 0.075, i * 0.006);
      goldClasp.rotation.x = Math.PI / 2;
      this.pendantGroup.add(goldClasp);
    }
  }

  private buildRibbons(): void {
    const materials = this.getMaterials();
    for (let i = 0; i < 2; i += 1) {
      const length = 0.5 + i * 0.16;
      const geometry = makeRibbonGeometry(length, 0.055, 24);
      const base = new Float32Array(geometry.attributes.position.array);
      const mesh = new THREE.Mesh(geometry, materials.redSilk);
      mesh.position.set((i === 0 ? -0.14 : 0.12), 0.1 - i * 0.03, -0.11 - i * 0.018);
      mesh.rotation.set(0.05, i === 0 ? 0.35 : -0.18, i === 0 ? 0.08 : -0.12);
      mesh.frustumCulled = false;
      this.body.add(mesh);
      this.ribbonMeshes.push({ mesh, base, length, phase: i * 2.3 });
    }
  }

  private updateRibbons(pose: RidePose): void {
    const time = this.elapsed;
    for (const ribbon of this.ribbonMeshes) {
      const positions = ribbon.mesh.geometry.attributes.position as THREE.BufferAttribute;
      const base = ribbon.base;
      for (let i = 0; i < positions.count; i += 1) {
        const sourceIndex = i * 3;
        const t = -base[sourceIndex + 1] / ribbon.length;
        const side = base[sourceIndex] / 0.055;
        const ripple = Math.sin(time * 2.1 + ribbon.phase + t * 5.6) * 0.021 * t;
        const secondary = limitSecondary(-pose.pitch * 0.09, 0.05) * t;
        const x = base[sourceIndex] + ripple + secondary * 0.6 + side * t * 0.007;
        const z = base[sourceIndex + 2] + Math.sin(time * 1.37 + ribbon.phase + t * 3.4) * 0.026 * t
          + limitSecondary(-pose.roll * 0.12, 0.06) * t;
        positions.setXYZ(i, x, base[sourceIndex + 1], z);
      }
      positions.needsUpdate = true;
      ribbon.mesh.geometry.computeVertexNormals();
    }
  }

  private updateBlink(dt: number): void {
    if (this.reducedMotion) {
      this.lids.forEach((lid) => { lid.rotation.x = 0.035; });
      return;
    }
    if (this.blinkProgress < 0) {
      this.blinkAt -= dt;
      if (this.blinkAt <= 0) {
        this.blinkProgress = 0;
        this.blinkAt = 3.2 + this.rng() * 3.4;
      }
    }
    if (this.blinkProgress >= 0) {
      this.blinkProgress += dt;
      const progress = clamp(this.blinkProgress / 0.2, 0, 1);
      const curve = progress < 0.45
        ? smoothRange(0, 0.45, progress)
        : 1 - smoothRange(0.45, 1, progress);
      this.lids.forEach((lid) => {
        lid.rotation.x = 0.035 + curve * 1.03;
      });
      if (progress >= 1) this.blinkProgress = -1;
    }
  }
}