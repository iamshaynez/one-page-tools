/**
 * 秦宫。黑漆、朱红、青铜与潮气。
 *
 * 正中的高台上留着原本属于皇位的围子与帷幔，座上却换成了摇摇车。
 * 所有建筑构件、纹样、灯焰、尘埃与瓦当都在此程序化搭建。
 */

import * as THREE from 'three';
import type { TextureSet } from './textures';
import { mulberry32 } from './kinematics';
import { makeLoftGeometry, makeTaperedTube, mergeGeometryList } from './geometry';

export type Quality = 'high' | 'medium' | 'low';

export interface PalaceOptions {
  textures: TextureSet;
  quality: Quality;
  reducedMotion: boolean;
}

interface Flame {
  group: THREE.Group;
  light?: THREE.PointLight;
  phase: number;
  baseScale: number;
  baseIntensity: number;
}

interface Curtain {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  base: Float32Array;
  phase: number;
  strength: number;
}

interface DustLayer {
  points: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  base: Float32Array;
  phase: number;
}

interface SmokeWisp {
  sprite: THREE.Sprite;
  phase: number;
  speed: number;
  origin: THREE.Vector3;
}

function box(
  width: number,
  height: number,
  depth: number,
  x: number,
  y: number,
  z: number,
  material: THREE.Material,
  rotations?: [number, number, number],
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
  mesh.position.set(x, y, z);
  if (rotations) mesh.rotation.set(rotations[0], rotations[1], rotations[2]);
  return mesh;
}

function transformedBox(
  width: number,
  height: number,
  depth: number,
  position: THREE.Vector3,
  rotation = new THREE.Euler(),
  scale = new THREE.Vector3(1, 1, 1),
): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(width, height, depth);
  geometry.applyMatrix4(new THREE.Matrix4().compose(position, new THREE.Quaternion().setFromEuler(rotation), scale));
  return geometry;
}

function makeBellGeometry(): THREE.BufferGeometry {
  const points: THREE.Vector2[] = [
    new THREE.Vector2(0.035, 0.18),
    new THREE.Vector2(0.062, 0.15),
    new THREE.Vector2(0.09, 0.0),
    new THREE.Vector2(0.12, -0.15),
    new THREE.Vector2(0.17, -0.26),
    new THREE.Vector2(0.175, -0.28),
  ];
  return new THREE.LatheGeometry(points, 28);
}

export class Palace {
  readonly root = new THREE.Group();
  readonly daisTop = 0.62;
  readonly riderPosition = new THREE.Vector3(0, 0.62, -0.48);
  readonly quality: Quality;
  readonly reducedMotion: boolean;

  private readonly textures: TextureSet;
  private readonly rng = mulberry32(0x4d21);
  private readonly flames: Flame[] = [];
  private readonly curtains: Curtain[] = [];
  private readonly dustLayers: DustLayer[] = [];
  private readonly smoke: SmokeWisp[] = [];
  private readonly redAltarLight: THREE.PointLight;
  private readonly greenLights: THREE.PointLight[] = [];
  private readonly floorMist: THREE.Mesh;
  private readonly atmosphereGroups: THREE.Group[] = [];
  private time = 0;

  constructor(options: PalaceOptions) {
    this.textures = options.textures;
    this.quality = options.quality;
    this.reducedMotion = options.reducedMotion;
    this.root.name = '秦宫';
    this.buildArchitecture();
    this.buildCeiling();
    this.buildThrone();
    this.buildThroneScreen();
    this.buildColumns();
    this.buildChimes();
    this.buildAtmosphere();
    this.buildFluorescents();
    const lampWarm = this.buildLampTrees();
    this.redAltarLight = lampWarm;
    this.floorMist = this.buildFloorMist();
    this.root.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Points) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    this.floorMist.castShadow = false;
    this.floorMist.receiveShadow = false;
    this.root.children.forEach((child) => {
      if (child instanceof THREE.Points) {
        child.castShadow = false;
        child.receiveShadow = false;
      }
    });
  }

  update(dt: number, speed: number): void {
    const step = Math.min(Math.max(dt, 0), 0.08);
    this.time += step;
    const t = this.time;
    const calm = this.reducedMotion ? 0.25 : 1;

    // 灯焰有各自的呼吸和抖动，不会一起闪成一件电子设备。
    this.flames.forEach((flame, index) => {
      const flicker = 0.8 + Math.sin(t * (8.2 + index * 0.63) + flame.phase) * 0.1
        + Math.sin(t * 17.7 + flame.phase * 2.1) * 0.06
        + (Math.sin(t * 3.3 + flame.phase) > 0.73 ? 0.16 : 0);
      flame.group.scale.set(
        flame.baseScale * (0.9 + flicker * 0.1),
        flame.baseScale * (0.82 + flicker * 0.2),
        flame.baseScale * (0.9 + flicker * 0.1),
      );
      flame.group.rotation.z = Math.sin(t * 2.7 + flame.phase) * 0.09 * calm;
      if (flame.light) flame.light.intensity = flame.baseIntensity * (0.72 + flicker * 0.24) * (calm ? 0.8 : 1);
    });

    // 帷幔：低幅的布料起伏，不让整个宫殿像静态布景。
    this.curtains.forEach((curtain) => {
      const positions = curtain.mesh.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < positions.count; i += 1) {
        const x = curtain.base[i * 3];
        const y = curtain.base[i * 3 + 1];
        const z = curtain.base[i * 3 + 2];
        const hang = clamp01((-y + 4.1) / 3.5);
        const ripple = Math.sin(t * 0.55 + x * 1.7 + curtain.phase) * 0.035
          + Math.sin(t * 0.29 + x * 3.9 + y * 0.45) * 0.024;
        positions.setXYZ(i, x, y + ripple * 0.35 * hang, z + ripple * hang * curtain.strength);
      }
      positions.needsUpdate = true;
      curtain.mesh.geometry.computeVertexNormals();
    });

    this.dustLayers.forEach((layer) => {
      const positions = layer.points.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < positions.count; i += 1) {
        const x = layer.base[i * 3];
        const y = layer.base[i * 3 + 1];
        const z = layer.base[i * 3 + 2];
        const phase = layer.phase + i * 0.73;
        positions.setXYZ(
          i,
          x + Math.sin(t * 0.17 + phase) * 0.15,
          y + Math.sin(t * 0.11 + phase * 1.7) * 0.13 + Math.sin(t * 0.31 + phase) * 0.04,
          z + Math.cos(t * 0.13 + phase * 0.8) * 0.15,
        );
      }
      positions.needsUpdate = true;
    });

    this.smoke.forEach((wisp) => {
      wisp.sprite.position.y += step * wisp.speed;
      if (wisp.sprite.position.y > wisp.origin.y + 2.1) {
        wisp.sprite.position.y = wisp.origin.y;
      }
      const rise = (wisp.sprite.position.y - wisp.origin.y) / 2.1;
      wisp.sprite.position.x = wisp.origin.x + Math.sin(t * 0.7 + wisp.phase) * (0.05 + rise * 0.25);
      wisp.sprite.position.z = wisp.origin.z + Math.cos(t * 0.51 + wisp.phase) * (0.04 + rise * 0.18);
      wisp.sprite.material.opacity = (1 - rise) * 0.12 * (0.6 + Math.sin(t * 1.2 + wisp.phase) * 0.2);
      wisp.sprite.scale.setScalar(0.35 + rise * 1.0);
    });

    this.redAltarLight.intensity = 15 + Math.sin(t * 1.3) * 1.6 + Math.sin(t * 7.9) * 0.4;
    this.greenLights.forEach((light, index) => {
      light.intensity = (7.2 + Math.sin(t * 0.7 + index * 1.3) * 0.5) * (speed > 0.6 ? 1.05 : 0.9);
    });
    if (this.floorMist.material instanceof THREE.MeshBasicMaterial) {
      this.floorMist.material.opacity = 0.045 + Math.sin(t * 0.12) * 0.01;
    }
    this.atmosphereGroups.forEach((group) => {
      group.rotation.y = Math.sin(t * 0.025) * 0.02;
    });
  }

  private buildMaterials(): {
    floor: THREE.MeshPhysicalMaterial;
    stone: THREE.MeshPhysicalMaterial;
    wall: THREE.MeshPhysicalMaterial;
    darkWood: THREE.MeshPhysicalMaterial;
    column: THREE.MeshPhysicalMaterial;
    gold: THREE.MeshStandardMaterial;
    bronze: THREE.MeshStandardMaterial;
    curtain: THREE.MeshPhysicalMaterial;
    red: THREE.MeshPhysicalMaterial;
    black: THREE.MeshPhysicalMaterial;
    banner: THREE.MeshStandardMaterial;
  } {
    const t = this.textures;
    const floor = new THREE.MeshPhysicalMaterial({
      color: 0x7c827d,
      map: t.floorMap,
      normalMap: t.floorNormal,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: t.floorRough,
      roughness: 0.85,
      metalness: 0.12,
      clearcoat: 0.34,
      clearcoatRoughness: 0.42,
      envMapIntensity: 0.95,
    });
    const stone = new THREE.MeshPhysicalMaterial({
      color: 0x2f3230,
      map: t.floorMap,
      normalMap: t.floorNormal,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughnessMap: t.floorRough,
      roughness: 0.8,
      clearcoat: 0.18,
      clearcoatRoughness: 0.55,
      envMapIntensity: 0.75,
    });
    const wall = new THREE.MeshPhysicalMaterial({
      color: 0x8d8272,
      map: t.wallMap,
      normalMap: t.wallNormal,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughnessMap: t.wallRough,
      roughness: 0.9,
      clearcoat: 0.12,
      clearcoatRoughness: 0.5,
      side: THREE.DoubleSide,
    });
    const darkWood = new THREE.MeshPhysicalMaterial({
      color: 0x1b1110,
      map: t.lacquerMap,
      normalMap: t.lacquerNormal,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: t.lacquerRough,
      roughness: 0.7,
      metalness: 0.08,
      clearcoat: 0.42,
      clearcoatRoughness: 0.3,
    });
    const column = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: t.columnMap,
      normalMap: t.columnNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: t.columnRough,
      roughness: 0.5,
      metalness: 0.06,
      clearcoat: 0.8,
      clearcoatRoughness: 0.26,
      envMapIntensity: 0.9,
    });
    const gold = new THREE.MeshStandardMaterial({
      color: 0xc6a05d,
      map: t.goldMap,
      roughnessMap: t.goldRough,
      roughness: 0.38,
      metalness: 0.9,
      envMapIntensity: 1.25,
    });
    const bronze = new THREE.MeshStandardMaterial({
      color: 0x8b7954,
      map: t.bronzeMap,
      normalMap: t.bronzeNormal,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: t.bronzeRough,
      roughness: 0.7,
      metalness: 0.82,
      envMapIntensity: 0.95,
    });
    const curtain = new THREE.MeshPhysicalMaterial({
      color: 0x5e1115,
      map: t.curtainMap,
      normalMap: t.curtainNormal,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughnessMap: t.curtainRough,
      roughness: 0.9,
      sheen: 1,
      sheenColor: new THREE.Color(0x9f3f33),
      sheenRoughness: 0.42,
      side: THREE.DoubleSide,
      envMapIntensity: 0.7,
    });
    const red = new THREE.MeshPhysicalMaterial({
      color: 0x5d1617,
      map: t.lacquerMap,
      normalMap: t.lacquerNormal,
      roughnessMap: t.lacquerRough,
      roughness: 0.52,
      clearcoat: 0.7,
      clearcoatRoughness: 0.24,
      metalness: 0.04,
    });
    const black = new THREE.MeshPhysicalMaterial({
      color: 0x090b0b,
      map: t.lacquerMap,
      normalMap: t.lacquerNormal,
      roughnessMap: t.lacquerRough,
      roughness: 0.42,
      clearcoat: 0.88,
      clearcoatRoughness: 0.2,
      metalness: 0.06,
    });
    const banner = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: t.banner,
      roughness: 0.92,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    return { floor, stone, wall, darkWood, column, gold, bronze, curtain, red, black, banner };
  }

  private buildArchitecture(): void {
    const m = this.buildMaterials();
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(21, 28, 1, 1), m.floor);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, -1);
    floor.name = '秦砖地面';
    this.root.add(floor);

    // 潮气在砖面留下的深色水光。
    const puddleMaterial = new THREE.MeshPhysicalMaterial({
      color: 0x0b1512,
      transparent: true,
      opacity: 0.24,
      roughness: 0.08,
      metalness: 0.1,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    for (let i = 0; i < 7; i += 1) {
      const puddle = new THREE.Mesh(new THREE.CircleGeometry(0.4 + this.rng() * 0.85, 32), puddleMaterial);
      puddle.scale.set(1, 0.35 + this.rng() * 0.6, 1);
      puddle.rotation.x = -Math.PI / 2;
      puddle.position.set((this.rng() - 0.5) * 12, 0.011, -7 + this.rng() * 12);
      puddle.receiveShadow = true;
      puddle.castShadow = false;
      this.root.add(puddle);
    }

    // 高台与三级踏步。
    const dais = box(9.6, 0.62, 7.6, 0, 0.31, -1.6, m.stone);
    dais.name = '高台';
    this.root.add(dais);
    const top = box(9.4, 0.07, 7.4, 0, 0.645, -1.6, m.darkWood);
    this.root.add(top);
    for (let i = 0; i < 3; i += 1) {
      const width = 7.2 - i * 0.65;
      const step = box(width, 0.16, 0.55, 0, 0.08 + i * 0.16, 2.8 - i * 0.52, m.stone);
      this.root.add(step);
      const nosing = box(width + 0.06, 0.018, 0.57, 0, 0.17 + i * 0.16, 2.8 - i * 0.52, m.gold);
      this.root.add(nosing);
    }
    // 踏步两侧垂带。
    for (const side of [-1, 1]) {
      const cheek = box(0.44, 0.55, 1.9, side * 3.45, 0.27, 2.45, m.stone);
      cheek.rotation.x = -0.1;
      this.root.add(cheek);
    }

    // 红毯。中轴线上有被脚步磨淡的痕迹。
    const carpet = new THREE.Mesh(
      new THREE.PlaneGeometry(2.2, 8.6, 1, 1),
      new THREE.MeshPhysicalMaterial({
        color: 0x431216,
        roughness: 0.94,
        metalness: 0,
        sheen: 0.6,
        sheenColor: new THREE.Color(0x7f2f25),
        sheenRoughness: 0.5,
        side: THREE.DoubleSide,
      }),
    );
    carpet.rotation.x = -Math.PI / 2;
    carpet.position.set(0, 0.688, 1.8);
    carpet.receiveShadow = true;
    this.root.add(carpet);

    // 四周墙板与高窗。窗外没有景，只有更深一层黑。
    const backWall = new THREE.Mesh(new THREE.PlaneGeometry(20, 7.2), m.wall);
    backWall.position.set(0, 3.6, -11);
    this.root.add(backWall);
    for (const side of [-1, 1]) {
      const sideWall = new THREE.Mesh(new THREE.PlaneGeometry(27, 7.2), m.wall);
      sideWall.position.set(side * 10, 3.6, -1);
      sideWall.rotation.y = side * Math.PI / 2;
      this.root.add(sideWall);
    }
    for (let i = 0; i < 7; i += 1) {
      const x = -7.8 + i * 2.6;
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 3.3), m.wall);
      panel.position.set(x, 2.5, -10.94);
      panel.rotation.y = 0;
      this.root.add(panel);
      const frameTop = box(1.42, 0.08, 0.12, x, 4.2, -10.9, m.gold);
      const frameSideL = box(0.08, 3.45, 0.12, x - 0.69, 2.5, -10.9, m.darkWood);
      const frameSideR = box(0.08, 3.45, 0.12, x + 0.69, 2.5, -10.9, m.darkWood);
      this.root.add(frameTop, frameSideL, frameSideR);
    }
    // 后面的黑暗门洞，像一段被截断的仪式。
    const voidPanel = box(4.4, 4.6, 0.08, 0, 2.45, -11.02, m.black);
    this.root.add(voidPanel);
    const lintel = box(5.2, 0.22, 0.3, 0, 4.8, -10.82, m.red);
    this.root.add(lintel);
    const lintelGold = box(5.32, 0.05, 0.33, 0, 4.7, -10.79, m.gold);
    this.root.add(lintelGold);

    // 两侧的幡。
    for (const side of [-1, 1]) {
      const banner = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 3.95), m.banner);
      banner.position.set(side * 3.6, 2.55, -10.6);
      banner.rotation.y = -side * 0.12;
      this.root.add(banner);
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.35, 10), m.gold);
      rod.rotation.z = Math.PI / 2;
      rod.position.set(side * 3.6, 4.55, -10.6);
      this.root.add(rod);
    }

    // 高台侧面：嵌入式漆板与青铜兽面。
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i += 1) {
        const panelZ = -3.7 + i * 2.15;
        const panel = box(0.06, 0.32, 1.28, side * 4.81, 0.34, panelZ, m.red);
        this.root.add(panel);
        const trim = box(0.075, 0.36, 1.36, side * 4.82, 0.34, panelZ, m.gold);
        trim.scale.set(0.7, 0.88, 1);
        this.root.add(trim);
        const mask = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.035, 8, 24), m.bronze);
        mask.position.set(side * 4.86, 0.34, panelZ);
        mask.rotation.y = Math.PI / 2;
        this.root.add(mask);
      }
    }
    // 正面高台的雕花裙板。
    for (const x of [-2.1, 2.1]) {
      const panel = box(1.75, 0.38, 0.08, x, 0.36, 2.45, m.red);
      this.root.add(panel);
      const edge = box(1.9, 0.45, 0.06, x, 0.36, 2.49, m.gold);
      edge.scale.set(0.93, 0.94, 1);
      this.root.add(edge);
    }

    // 台缘灯槽，用暗红让摇摇车从背景里浮起来。
    for (let i = 0; i < 8; i += 1) {
      const x = -4.05 + i * 1.16;
      const glow = new THREE.Mesh(new THREE.CircleGeometry(0.045, 16), new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0x7c2b12 : 0x295226,
        toneMapped: false,
      }));
      glow.rotation.x = -Math.PI / 2;
      glow.position.set(x, 0.692, 2.5);
      this.root.add(glow);
    }
  }

  private buildCeiling(): void {
    const m = this.buildMaterials();
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(21, 28), new THREE.MeshStandardMaterial({
      color: 0x17100e,
      roughness: 0.9,
      metalness: 0.05,
    }));
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(0, 7.3, -1);
    this.root.add(ceiling);

    // 井字梁与斗拱。
    const beams: THREE.BufferGeometry[] = [];
    const trims: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 5; i += 1) {
      const z = -9 + i * 3.6;
      beams.push(transformedBox(18, 0.27, 0.42, new THREE.Vector3(0, 6.62, z)));
      trims.push(transformedBox(18.05, 0.035, 0.45, new THREE.Vector3(0, 6.45, z)));
    }
    for (let i = 0; i < 6; i += 1) {
      const x = -8.5 + i * 3.4;
      beams.push(transformedBox(0.34, 0.19, 20, new THREE.Vector3(x, 6.83, -2)));
    }
    const beamMesh = new THREE.Mesh(mergeGeometryList(beams), m.darkWood);
    this.root.add(beamMesh);
    const trimMesh = new THREE.Mesh(mergeGeometryList(trims), m.gold);
    this.root.add(trimMesh);
    for (const geometry of [...beams, ...trims]) geometry.dispose();

    // 斗拱通用件：红绿垫木与金色小斗合成两组几何，复制到每根柱头。
    const bracketRed: THREE.BufferGeometry[] = [];
    const bracketGold: THREE.BufferGeometry[] = [];
    for (let level = 0; level < 3; level += 1) {
      const y = 5.4 + level * 0.25;
      const arm = 0.35 + level * 0.2;
      for (const direction of [0, Math.PI / 2]) {
        bracketRed.push(transformedBox(arm * 2, 0.14, 0.16, new THREE.Vector3(0, y, 0), new THREE.Euler(0, direction, 0)));
        bracketGold.push(transformedBox(arm * 2.1, 0.035, 0.17, new THREE.Vector3(0, y + 0.1, 0), new THREE.Euler(0, direction, 0)));
      }
      for (const x of [-1, 1]) {
        for (const z of [-1, 1]) {
          bracketRed.push(transformedBox(0.16, 0.12, 0.16, new THREE.Vector3(x * arm, y, z * arm)));
        }
      }
    }
    const redBracketGeometry = mergeGeometryList(bracketRed);
    const goldBracketGeometry = mergeGeometryList(bracketGold);
    for (const geometry of [...bracketRed, ...bracketGold]) geometry.dispose();
    const columnsPositions: Array<[number, number]> = [
      [-6.7, -7.2], [6.7, -7.2],
      [-6.9, -1.7], [6.9, -1.7],
      [-7.1, 3.9], [7.1, 3.9],
    ];
    for (const [x, z] of columnsPositions) {
      const red = new THREE.Mesh(redBracketGeometry, m.red);
      red.position.set(x, 0, z);
      this.root.add(red);
      const gold = new THREE.Mesh(goldBracketGeometry, m.gold);
      gold.position.set(x, 0, z);
      this.root.add(gold);
    }

    // 中央藻井：层层内收的方井，反转的暗红与金线。
    const cofferCenter = new THREE.Vector3(0, 6.8, -0.45);
    for (let ring = 0; ring < 4; ring += 1) {
      const size = 3.8 - ring * 0.7;
      const y = cofferCenter.y - ring * 0.22;
      const material = ring % 2 === 0 ? m.darkWood : m.red;
      const bars: THREE.BufferGeometry[] = [];
      bars.push(transformedBox(size, 0.09, 0.13, new THREE.Vector3(0, y, cofferCenter.z - size / 2)));
      bars.push(transformedBox(size, 0.09, 0.13, new THREE.Vector3(0, y, cofferCenter.z + size / 2)));
      bars.push(transformedBox(0.13, 0.09, size, new THREE.Vector3(-size / 2, y, cofferCenter.z)));
      bars.push(transformedBox(0.13, 0.09, size, new THREE.Vector3(size / 2, y, cofferCenter.z)));
      const frame = new THREE.Mesh(mergeGeometryList(bars), material);
      frame.rotation.y = ring === 1 || ring === 3 ? Math.PI / 4 : 0;
      this.root.add(frame);
      const goldBars: THREE.BufferGeometry[] = [];
      const inner = size - 0.16;
      goldBars.push(transformedBox(inner, 0.026, 0.04, new THREE.Vector3(0, y - 0.01, cofferCenter.z - inner / 2)));
      goldBars.push(transformedBox(inner, 0.026, 0.04, new THREE.Vector3(0, y - 0.01, cofferCenter.z + inner / 2)));
      goldBars.push(transformedBox(0.04, 0.026, inner, new THREE.Vector3(-inner / 2, y - 0.01, cofferCenter.z)));
      goldBars.push(transformedBox(0.04, 0.026, inner, new THREE.Vector3(inner / 2, y - 0.01, cofferCenter.z)));
      const goldFrame = new THREE.Mesh(mergeGeometryList(goldBars), m.gold);
      goldFrame.rotation.y = ring === 1 || ring === 3 ? Math.PI / 4 : 0;
      this.root.add(goldFrame);
      for (const geometry of [...bars, ...goldBars]) geometry.dispose();
    }
    const medallion = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.66, 0.08, 48), m.gold);
    medallion.position.set(0, 6.0, cofferCenter.z);
    this.root.add(medallion);
    const medallionInner = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.1, 40), m.red);
    medallionInner.position.set(0, 5.96, cofferCenter.z);
    this.root.add(medallionInner);
    const pendant = new THREE.Mesh(new THREE.SphereGeometry(0.11, 24, 16), m.gold);
    pendant.position.set(0, 5.7, cofferCenter.z);
    pendant.scale.set(0.8, 1.4, 0.8);
    this.root.add(pendant);
    const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.45, 16), m.red);
    tassel.position.set(0, 5.34, cofferCenter.z);
    tassel.rotation.x = Math.PI;
    this.root.add(tassel);

    // 梁上的瓦当形金饰，暗云纹从贴图里透出来。
    const capGeometry = new THREE.CylinderGeometry(0.11, 0.11, 0.055, 24);
    const caps = new THREE.InstancedMesh(capGeometry, m.gold, 24);
    const dummy = new THREE.Object3D();
    let index = 0;
    for (const z of [-6.2, -2.6, 1.0]) {
      for (let i = 0; i < 8; i += 1) {
        dummy.position.set(-7.35 + i * 2.1, 5.18, z);
        dummy.rotation.set(Math.PI / 2, 0, 0);
        dummy.updateMatrix();
        caps.setMatrixAt(index, dummy.matrix);
        index += 1;
      }
    }
    this.root.add(caps);
  }

  private buildThrone(): void {
    const m = this.buildMaterials();
    const baseZ = -4.65;
    // 缺席的皇位：不摆椅子，只留一个空得刺眼的金漆框。
    const plinth = box(4.8, 0.22, 2.9, 0, 0.73, baseZ, m.stone);
    this.root.add(plinth);
    const rim = box(4.96, 0.045, 3.02, 0, 0.85, baseZ, m.gold);
    this.root.add(rim);
    // 空座留下的台面印记。
    const absence = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.25), new THREE.MeshBasicMaterial({
      color: 0x060505,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    }));
    absence.rotation.x = -Math.PI / 2;
    absence.position.set(0, 0.858, baseZ + 0.1);
    this.root.add(absence);

    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(makeLoftGeometry([
        { y: 0.84, radiusX: 0.1, radiusZ: 0.1 },
        { y: 1.2, radiusX: 0.075, radiusZ: 0.075 },
        { y: 3.8, radiusX: 0.07, radiusZ: 0.07 },
        { y: 4.08, radiusX: 0.12, radiusZ: 0.12 },
      ], 24, true), m.red);
      post.position.set(side * 2.15, 0, baseZ - 0.55);
      this.root.add(post);
      for (const y of [1.1, 3.95]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.025, 8, 28), m.gold);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(side * 2.15, y, baseZ - 0.55);
        this.root.add(ring);
      }
    }
    const lintel = box(5.0, 0.3, 0.28, 0, 4.2, baseZ - 0.55, m.darkWood);
    this.root.add(lintel);
    const goldLintel = box(5.1, 0.055, 0.3, 0, 4.05, baseZ - 0.55, m.gold);
    this.root.add(goldLintel);
    const crest = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.06, 10, 48, Math.PI), m.gold);
    crest.position.set(0, 4.12, baseZ - 0.68);
    crest.rotation.z = Math.PI;
    this.root.add(crest);

    // 后帘与两侧帷幔。
    const backCurtainGeometry = new THREE.PlaneGeometry(6.2, 3.8, 24, 26);
    backCurtainGeometry.translate(0, 2.65, 0);
    const backCurtain = new THREE.Mesh(backCurtainGeometry, m.curtain);
    backCurtain.position.set(0, 0, baseZ - 0.92);
    this.root.add(backCurtain);
    this.curtains.push({
      mesh: backCurtain,
      base: new Float32Array(backCurtainGeometry.attributes.position.array),
      phase: 0.4,
      strength: 0.08,
    });
    for (const side of [-1, 1]) {
      const geometry = new THREE.PlaneGeometry(1.25, 3.9, 10, 24);
      geometry.translate(0, 2.7, 0);
      const curtain = new THREE.Mesh(geometry, m.curtain);
      curtain.position.set(side * 2.55, 0, baseZ - 0.4);
      curtain.rotation.y = side * 0.35;
      this.root.add(curtain);
      this.curtains.push({
        mesh: curtain,
        base: new Float32Array(geometry.attributes.position.array),
        phase: side > 0 ? 1.8 : 3.4,
        strength: 0.1,
      });
      const fringe = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.03, 0.32, 6), m.gold);
      fringe.position.set(side * 2.55, 0.65, baseZ - 0.28);
      this.root.add(fringe);
    }
    const fringeBar = box(6.3, 0.04, 0.05, 0, 4.6, baseZ - 0.92, m.gold);
    this.root.add(fringeBar);
    for (let i = 0; i < 20; i += 1) {
      const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.16 + (i % 3) * 0.05, 6), m.red);
      tassel.position.set(-2.9 + i * 0.305, 4.48, baseZ - 0.9);
      this.root.add(tassel);
    }

    // 皇位前的两只青铜灯，给汽车塑料加一层暖边。
    for (const side of [-1, 1]) {
      const censer = new THREE.Mesh(new THREE.LatheGeometry([
        new THREE.Vector2(0.24, 0),
        new THREE.Vector2(0.29, 0.06),
        new THREE.Vector2(0.32, 0.2),
        new THREE.Vector2(0.26, 0.3),
        new THREE.Vector2(0.1, 0.33),
        new THREE.Vector2(0.09, 0.4),
      ], 28), m.bronze);
      censer.position.set(side * 1.55, 0.86, baseZ + 0.45);
      this.root.add(censer);
      for (let ring = 0; ring < 2; ring += 1) {
        const handle = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.022, 6, 30, Math.PI), m.bronze);
        handle.rotation.set(Math.PI / 2, 0, 0);
        handle.position.set(side * 1.55, 1.08 + ring * 0.03, baseZ + 0.45);
        handle.rotation.z = Math.PI * 0.1;
        this.root.add(handle);
      }
    }
  }

  /** 御座后的黑漆金屏，把原本空着的皇位衬成一座真正的礼制舞台。 */
  private buildThroneScreen(): void {
    const t = this.textures;
    // 屏面用不受灯光影响的自发光画法：黑漆保持黑，金线自己亮，
    // 否则主光一扫就会把整面屏洗成一块米色墙。
    const screenMaterial = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: t.screenMap,
      toneMapped: true,
      side: THREE.DoubleSide,
    });
    const gold = new THREE.MeshStandardMaterial({
      color: 0xc6a05d,
      map: t.goldMap,
      roughnessMap: t.goldRough,
      roughness: 0.36,
      metalness: 0.9,
      envMapIntensity: 1.2,
    });
    const black = new THREE.MeshPhysicalMaterial({
      color: 0x0a0b0c,
      map: t.lacquerMap,
      normalMap: t.lacquerNormal,
      normalScale: new THREE.Vector2(0.6, 0.6),
      roughness: 0.42,
      metalness: 0.06,
      clearcoat: 0.78,
      clearcoatRoughness: 0.24,
      envMapIntensity: 0.65,
    });
    const red = new THREE.MeshPhysicalMaterial({
      color: 0x5c1518,
      map: t.lacquerMap,
      roughness: 0.55,
      metalness: 0.04,
      clearcoat: 0.55,
      clearcoatRoughness: 0.3,
      envMapIntensity: 0.6,
    });

    const screenZ = -3.55;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(6.35, 3.95), screenMaterial);
    screen.position.set(0, 2.55, screenZ);
    screen.name = '黑漆金屏';
    screen.receiveShadow = true;
    this.root.add(screen);

    // 屏风的黑漆框与四角金包。
    this.root.add(
      box(6.65, 0.1, 0.12, 0, 4.54, screenZ + 0.03, black),
      box(6.65, 0.1, 0.12, 0, 0.56, screenZ + 0.03, black),
      box(0.1, 4.06, 0.12, -3.24, 2.55, screenZ + 0.03, black),
      box(0.1, 4.06, 0.12, 3.24, 2.55, screenZ + 0.03, black),
      box(6.74, 0.035, 0.14, 0, 4.6, screenZ + 0.03, gold),
      box(6.74, 0.035, 0.14, 0, 0.5, screenZ + 0.03, gold),
    );

    // 屏前两根黑漆金柱，把镜头框进御座。
    for (const side of [-1, 1]) {
      const shaft = new THREE.Mesh(makeLoftGeometry([
        { y: 0.64, radiusX: 0.16, radiusZ: 0.16 },
        { y: 1.0, radiusX: 0.135, radiusZ: 0.135 },
        { y: 3.9, radiusX: 0.125, radiusZ: 0.125 },
        { y: 4.22, radiusX: 0.16, radiusZ: 0.16 },
      ], 28, true), black);
      shaft.position.set(side * 3.38, 0, screenZ + 0.55);
      this.root.add(shaft);
      for (const y of [0.7, 4.16]) {
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.02, 8, 32), gold);
        band.rotation.x = Math.PI / 2;
        band.position.set(side * 3.38, y, screenZ + 0.55);
        this.root.add(band);
      }
      const cap = box(0.46, 0.14, 0.46, side * 3.38, 4.32, screenZ + 0.55, gold);
      this.root.add(cap);
    }

    // 横梁与垂下的红绸、铜灯，给黑屏加一点人的温度。
    this.root.add(
      box(7.0, 0.32, 0.4, 0, 4.58, screenZ + 0.55, red),
      box(7.06, 0.045, 0.42, 0, 4.4, screenZ + 0.55, gold),
    );
    for (const side of [-1, 1]) {
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.55, 6), black);
      cord.position.set(side * 2.55, 3.94, screenZ + 0.62);
      this.root.add(cord);
      const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.3, 18), red);
      lantern.position.set(side * 2.55, 3.6, screenZ + 0.62);
      this.root.add(lantern);
      const lanternGlow = new THREE.Mesh(
        new THREE.SphereGeometry(0.075, 16, 12),
        new THREE.MeshBasicMaterial({ color: 0xffa24e, toneMapped: false }),
      );
      lanternGlow.position.set(side * 2.55, 3.6, screenZ + 0.74);
      this.root.add(lanternGlow);
      const lanternLight = new THREE.PointLight(0xff8a3f, 2.6, 3.4, 2);
      lanternLight.position.set(side * 2.55, 3.58, screenZ + 0.8);
      this.root.add(lanternLight);
      for (const y of [3.44, 3.76]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.112, 0.008, 6, 20), gold);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(side * 2.55, y, screenZ + 0.62);
        this.root.add(ring);
      }
    }

    // 屏两侧的「受命於天」幡，给黑场两翼一点礼制的颜色。
    for (const side of [-1, 1]) {
      const bannerMaterial = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: t.banner,
        roughness: 0.9,
        metalness: 0.02,
        side: THREE.DoubleSide,
      });
      const banner = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 3.5), bannerMaterial);
      banner.position.set(side * 4.15, 2.35, screenZ + 0.65);
      banner.rotation.y = -side * 0.2;
      this.root.add(banner);
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.3, 10), gold);
      rod.rotation.z = Math.PI / 2;
      rod.position.set(side * 4.15, 4.13, screenZ + 0.65);
      this.root.add(rod);
      for (const x of [-0.58, 0.58]) {
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 8), gold);
        cap.position.set(side * 4.15 + x, 4.13, screenZ + 0.65);
        this.root.add(cap);
      }
    }

    // 台面上的红毯，把摇摇车从冷石地面上托起来。
    const rug = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 4.0), new THREE.MeshPhysicalMaterial({
      color: 0x401216,
      roughness: 0.94,
      metalness: 0,
      sheen: 0.52,
      sheenColor: new THREE.Color(0x8b2f28),
      sheenRoughness: 0.52,
      side: THREE.DoubleSide,
    }));
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(0, 0.682, -1.0);
    rug.receiveShadow = true;
    this.root.add(rug);
    for (const z of [-2.98, 0.98]) {
      this.root.add(box(3.56, 0.012, 0.035, 0, 0.69, z, gold));
    }
    for (const x of [-1.76, 1.76]) {
      this.root.add(box(0.035, 0.012, 4.06, x, 0.69, -1.0, gold));
    }
  }

  private buildColumns(): void {
    const m = this.buildMaterials();
    const positions: Array<[number, number]> = [
      [-6.7, -7.2], [6.7, -7.2],
      [-6.9, -1.7], [6.9, -1.7],
      [-7.1, 3.9], [7.1, 3.9],
    ];
    const shaftGeometry = makeLoftGeometry([
      { y: 0.15, radiusX: 0.33, radiusZ: 0.33 },
      { y: 0.5, radiusX: 0.31, radiusZ: 0.31 },
      { y: 2.4, radiusX: 0.3, radiusZ: 0.3 },
      { y: 4.5, radiusX: 0.31, radiusZ: 0.31 },
      { y: 5.25, radiusX: 0.35, radiusZ: 0.35 },
      { y: 5.35, radiusX: 0.3, radiusZ: 0.3 },
    ], 32, true);
    const plinthGeometry = makeLoftGeometry([
      { y: 0, radiusX: 0.5, radiusZ: 0.5 },
      { y: 0.12, radiusX: 0.48, radiusZ: 0.48 },
      { y: 0.18, radiusX: 0.38, radiusZ: 0.38 },
    ], 32, true);
    const capGeometry = new THREE.CylinderGeometry(0.44, 0.34, 0.16, 32);
    positions.forEach(([x, z]) => {
      const plinth = new THREE.Mesh(plinthGeometry, m.stone);
      plinth.position.set(x, 0, z);
      this.root.add(plinth);
      const shaft = new THREE.Mesh(shaftGeometry, m.column);
      shaft.position.set(x, 0, z);
      shaft.rotation.y = x > 0 ? 0.15 : -0.12;
      this.root.add(shaft);
      for (const y of [0.18, 5.3]) {
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.025, 7, 40), m.gold);
        band.rotation.x = Math.PI / 2;
        band.position.set(x, y, z);
        this.root.add(band);
      }
      const cap = new THREE.Mesh(capGeometry, m.darkWood);
      cap.position.set(x, 5.55, z);
      this.root.add(cap);
      const capBand = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.025, 7, 40), m.gold);
      capBand.rotation.x = Math.PI / 2;
      capBand.position.set(x, 5.47, z);
      this.root.add(capBand);
    });

    // 柱间横枋：填满画面，也把镜头关进建筑里。
    for (const [x, z] of positions.filter(([, value]) => value < -5)) {
      const side = x > 0 ? 1 : -1;
      const beam = box(0.42, 0.55, 5.6, side * 6.7, 5.9, -2.25, m.darkWood);
      this.root.add(beam);
      const trim = box(0.46, 0.06, 5.65, side * 6.7, 5.68, -2.25, m.gold);
      this.root.add(trim);
    }
    // 左右墙的暗窗与檐下斗拱阴影。
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i += 1) {
        const window = box(0.06, 1.7, 0.95, side * 9.92, 4.2, -7.2 + i * 3.1, m.black);
        this.root.add(window);
        const border = box(0.08, 1.82, 1.08, side * 9.9, 4.2, -7.2 + i * 3.1, m.gold);
        border.scale.set(0.7, 1.06, 1.05);
        this.root.add(border);
      }
    }
    // 铜制门钉般的点，压住墙面。
    const studs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.065, 12, 8), m.gold, 36);
    const dummy = new THREE.Object3D();
    let i = 0;
    for (const side of [-1, 1]) {
      for (let row = 0; row < 3; row += 1) {
        for (let col = 0; col < 6; col += 1) {
          dummy.position.set(side * 9.86, 1.6 + row * 1.2, -8.7 + col * 2.25);
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          studs.setMatrixAt(i, dummy.matrix);
          i += 1;
        }
      }
    }
    this.root.add(studs);
  }

  private buildChimes(): void {
    const m = this.buildMaterials();
    const frameX = -5.25;
    const frameZ = -3.3;
    const woodDark = new THREE.MeshPhysicalMaterial({
      color: 0x2b1110,
      map: this.textures.lacquerMap,
      roughnessMap: this.textures.lacquerRough,
      roughness: 0.65,
      clearcoat: 0.35,
    });
    for (const x of [-1, 1]) {
      const post = box(0.16, 2.3, 0.18, frameX + x * 0.88, 1.78, frameZ, woodDark);
      this.root.add(post);
      const foot = box(0.36, 0.13, 0.4, frameX + x * 0.88, 0.7, frameZ, m.stone);
      this.root.add(foot);
    }
    const beam = box(2.16, 0.16, 0.22, frameX, 2.8, frameZ, woodDark);
    this.root.add(beam);
    const trim = box(2.24, 0.04, 0.24, frameX, 2.7, frameZ, m.gold);
    this.root.add(trim);
    const bellGeometry = makeBellGeometry();
    const bellMaterial = new THREE.MeshStandardMaterial({
      color: 0x9e8a56,
      map: this.textures.bronzeMap,
      normalMap: this.textures.bronzeNormal,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: this.textures.bronzeRough,
      roughness: 0.65,
      metalness: 0.85,
      side: THREE.DoubleSide,
    });
    for (let row = 0; row < 2; row += 1) {
      for (let i = 0; i < 5; i += 1) {
        const x = frameX - 0.7 + i * 0.35;
        const y = 2.56 - row * 0.42;
        const bell = new THREE.Mesh(bellGeometry, bellMaterial);
        bell.position.set(x, y, frameZ + 0.03);
        bell.scale.setScalar(0.75 + (i % 3) * 0.1 - row * 0.06);
        bell.rotation.z = Math.sin(i * 1.4) * 0.035;
        this.root.add(bell);
        const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.18, 5), m.gold);
        cord.position.set(x, y + 0.3, frameZ + 0.03);
        this.root.add(cord);
      }
    }
    // 右侧石磬，补齐“金石之声”的另一半。
    const stoneFrameX = 5.75;
    const stoneFrameZ = -3.8;
    for (const x of [-1, 1]) {
      const post = box(0.13, 1.9, 0.16, stoneFrameX + x * 0.62, 1.6, stoneFrameZ, woodDark);
      this.root.add(post);
    }
    const top = box(1.55, 0.13, 0.2, stoneFrameX, 2.5, stoneFrameZ, woodDark);
    this.root.add(top);
    for (let i = 0; i < 4; i += 1) {
      const chime = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.34 + i * 0.03, 0.32), new THREE.MeshStandardMaterial({
        color: 0x4f554e,
        roughness: 0.7,
        metalness: 0.05,
      }));
      chime.position.set(stoneFrameX - 0.45 + i * 0.32, 2.22, stoneFrameZ);
      chime.rotation.z = 0.06 + i * 0.01;
      this.root.add(chime);
    }
  }

  private buildLampTrees(): THREE.PointLight {
    const m = this.buildMaterials();
    let altarLight: THREE.PointLight | null = null;
    const lampPositions: Array<[number, number, number]> = [
      [-3.55, 0.7, -2.8], [3.55, 0.7, -2.8],
    ];
    lampPositions.forEach(([x, y, z], lampIndex) => {
      const group = new THREE.Group();
      group.position.set(x, y, z);
      this.root.add(group);
      const base = new THREE.Mesh(new THREE.LatheGeometry([
        new THREE.Vector2(0.25, 0),
        new THREE.Vector2(0.32, 0.04),
        new THREE.Vector2(0.12, 0.12),
        new THREE.Vector2(0.09, 0.2),
        new THREE.Vector2(0.035, 0.26),
        new THREE.Vector2(0.035, 1.75),
      ], 24), m.bronze);
      group.add(base);
      for (let i = 0; i < 3; i += 1) {
        const angle = -0.8 + i * 0.8;
        const branchCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 1.1, 0),
          new THREE.Vector3(Math.sin(angle) * 0.18, 1.18, Math.cos(angle) * 0.12),
          new THREE.Vector3(Math.sin(angle) * 0.33, 1.26, Math.cos(angle) * 0.24),
          new THREE.Vector3(Math.sin(angle) * 0.42, 1.35, Math.cos(angle) * 0.3),
        ]);
        const branch = new THREE.Mesh(makeTaperedTube(branchCurve, () => 0.018, 24, 6), m.bronze);
        group.add(branch);
        const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.055, 0.06, 16), m.bronze);
        cup.position.set(Math.sin(angle) * 0.42, 1.37, Math.cos(angle) * 0.3);
        group.add(cup);
        const flameGroup = new THREE.Group();
        flameGroup.position.set(Math.sin(angle) * 0.42, 1.43, Math.cos(angle) * 0.3);
        const flame = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 12), new THREE.MeshBasicMaterial({
          color: new THREE.Color().setRGB(3.1, 1.15, 0.28),
          toneMapped: false,
        }));
        flame.scale.set(1, 2.2, 1);
        flameGroup.add(flame);
        const halo = new THREE.Sprite(new THREE.SpriteMaterial({
          map: this.textures.glow,
          color: 0xff8236,
          transparent: true,
          opacity: 0.4,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          toneMapped: false,
        }));
        halo.scale.setScalar(0.55);
        flameGroup.add(halo);
        group.add(flameGroup);
        const light = new THREE.PointLight(0xff7738, 4.6, 3.8, 2);
        light.position.copy(flameGroup.position);
        group.add(light);
        this.flames.push({ group: flameGroup, light, phase: this.rng() * 10 + lampIndex * 2, baseScale: 1, baseIntensity: 4.6 });
      }
      // 中央主灯焰。
      const mainFlame = new THREE.Group();
      mainFlame.position.set(0, 1.48, 0);
      const flame = new THREE.Mesh(new THREE.SphereGeometry(0.06, 18, 12), new THREE.MeshBasicMaterial({
        color: new THREE.Color().setRGB(3.4, 1.25, 0.3),
        toneMapped: false,
      }));
      flame.scale.set(1, 2.4, 1);
      mainFlame.add(flame);
      group.add(mainFlame);
      this.flames.push({ group: mainFlame, phase: this.rng() * 10 + 1, baseScale: 1.15, baseIntensity: 0 });
    });
    // 皇位后方的祭祀红光。
    altarLight = new THREE.PointLight(0xff3524, 16, 9, 2);
    altarLight.position.set(0, 3.2, -4.8);
    altarLight.castShadow = false;
    this.root.add(altarLight);
    return altarLight;
  }

  private buildAtmosphere(): void {
    const m = this.buildMaterials();
    const dustCount = this.quality === 'high' ? 720 : this.quality === 'medium' ? 420 : 220;
    for (let layerIndex = 0; layerIndex < 2; layerIndex += 1) {
      const geometry = new THREE.BufferGeometry();
      const positions = new Float32Array(dustCount * 3);
      const colors = new Float32Array(dustCount * 3);
      for (let i = 0; i < dustCount; i += 1) {
        positions[i * 3] = (this.rng() - 0.5) * 16;
        positions[i * 3 + 1] = 0.5 + this.rng() * 5.8;
        positions[i * 3 + 2] = -9 + this.rng() * 16;
        const warm = this.rng();
        colors[i * 3] = 0.62 + warm * 0.35;
        colors[i * 3 + 1] = 0.62 + warm * 0.18;
        colors[i * 3 + 2] = 0.46 + warm * 0.12;
      }
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const material = new THREE.PointsMaterial({
        map: this.textures.glow,
        color: 0xd8cba9,
        size: layerIndex === 0 ? 0.035 : 0.018,
        transparent: true,
        opacity: layerIndex === 0 ? 0.38 : 0.22,
        depthWrite: false,
        vertexColors: true,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      });
      const points = new THREE.Points(geometry, material);
      this.root.add(points);
      this.dustLayers.push({ points, base: new Float32Array(positions), phase: layerIndex * 2.4 });
    }

    // 几缕香灰烟。
    for (let i = 0; i < 5; i += 1) {
      const material = new THREE.SpriteMaterial({
        map: this.textures.smoke,
        color: 0xc7c2ae,
        transparent: true,
        opacity: 0.08,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      });
      const sprite = new THREE.Sprite(material);
      const origin = new THREE.Vector3(3.55 + (this.rng() - 0.5) * 0.5, 1.9, -2.8 + (this.rng() - 0.5) * 0.5);
      sprite.position.copy(origin);
      sprite.scale.setScalar(0.4);
      this.root.add(sprite);
      this.smoke.push({ sprite, phase: this.rng() * 6, speed: 0.08 + this.rng() * 0.08, origin });
    }

    // 梁上垂下的旧麻绳和铜钩。
    for (let i = 0; i < 5; i += 1) {
      const x = -4.2 + i * 2.1;
      const z = i % 2 === 0 ? -5.6 : 1.2;
      const points = [];
      for (let segment = 0; segment < 6; segment += 1) {
        const t = segment / 5;
        points.push(new THREE.Vector3(x + Math.sin(t * 4 + i) * 0.08, 6.4 - t * 1.2, z + Math.cos(t * 3 + i) * 0.05));
      }
      const rope = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 12, 0.013, 5, false), m.darkWood);
      this.root.add(rope);
      const hook = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.015, 6, 24), m.bronze);
      hook.position.set(x, 5.15, z);
      this.root.add(hook);
    }

    // 局部光雾：用极淡的加色 sprite 让灯的周围有脏空气。
    for (const [x, y, z, color, scale] of [
      [-3.55, 2.3, -2.8, 0xff6a2e, 2.4],
      [3.55, 2.3, -2.8, 0xff6a2e, 2.2],
      [0, 3.1, -4.9, 0xdd241c, 3.2],
    ] as Array<[number, number, number, number, number]>) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.textures.smoke,
        color,
        transparent: true,
        opacity: 0.08,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }));
      sprite.position.set(x, y, z);
      sprite.scale.setScalar(scale);
      this.root.add(sprite);
    }
    // 地雾。
    const mist = new THREE.Mesh(new THREE.PlaneGeometry(17, 18), new THREE.MeshBasicMaterial({
      map: this.textures.smoke,
      transparent: true,
      opacity: 0.05,
      depthWrite: false,
      color: 0x9dbba6,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }));
    mist.rotation.x = -Math.PI / 2;
    mist.position.set(0, 0.04, -1.2);
    mist.receiveShadow = false;
    this.root.add(mist);
  }

  private buildFloorMist(): THREE.Mesh {
    const material = new THREE.MeshBasicMaterial({
      map: this.textures.smoke,
      transparent: true,
      opacity: 0.05,
      depthWrite: false,
      color: 0x9fc6ae,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const mist = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), material);
    mist.rotation.x = -Math.PI / 2;
    mist.position.set(-0.4, 0.025, -2.2);
    this.root.add(mist);
    return mist;
  }

  private buildFluorescents(): void {
    const m = this.buildMaterials();
    const tubeMaterial = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(1.4, 3.4, 1.9),
      toneMapped: false,
    });
    const capMaterial = new THREE.MeshStandardMaterial({ color: 0x1b211d, roughness: 0.7, metalness: 0.6 });
    const tubes: Array<[number, number, number, number, number]> = [
      [0.15, 5.22, -0.4, 0.0, 1.9],
      [-2.55, 5.55, 2.1, 0.28, 1.45],
    ];
    tubes.forEach(([x, y, z, yaw, length], index) => {
      const group = new THREE.Group();
      group.position.set(x, y, z);
      group.rotation.y = yaw;
      this.root.add(group);
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.023, length, 12), tubeMaterial);
      tube.rotation.z = Math.PI / 2;
      group.add(tube);
      for (const side of [-1, 1]) {
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.09, 12), capMaterial);
        cap.rotation.z = Math.PI / 2;
        cap.position.x = side * length / 2;
        group.add(cap);
      }
      const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.8, 5), capMaterial);
      cable.position.set(-length * 0.28, 0.42, 0);
      group.add(cable);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.textures.glow,
        color: 0x9cffb2,
        transparent: true,
        opacity: 0.18,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }));
      glow.scale.set(1.4, 0.8, 1);
      group.add(glow);
      const light = new THREE.PointLight(0x91ffad, 7, 6.5, 2);
      light.position.set(0, 0.02, 0);
      light.castShadow = false;
      group.add(light);
      this.greenLights.push(light);
      const cableCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-length * 0.28, 0.4, 0),
        new THREE.Vector3(-length * 0.38, 1.18, -0.16),
        new THREE.Vector3(-length * 0.46, 2.02, 0.14),
      ]);
      const cord = new THREE.Mesh(makeTaperedTube(cableCurve, () => 0.008, 16, 5), m.black);
      group.add(cord);
    });
  }
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

