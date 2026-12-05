/**
 * 秦风大殿 —— 梦核的舞台。
 *
 * 秦尚黑：黑漆柱、赭红、青铜、夯土。大殿中央是三级石台，台上本该
 * 设皇位的地方立着一扇伪小篆屏风 —— 位子空了，坐上去的是一台
 * 喜羊羊摇摇车。左侧高窗漏进冷月光柱，右侧编钟沉默，两只青铜鼎
 * 烧着将熄的炭，香炉一线烟。浮尘在光里游。
 *
 * 重复元素（柱、斗拱、钟、珠）走 InstancedMesh；光柱与烟标了
 * noAO，免得环境光遮蔽把它们当成实体压出脏影子。
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  makeFloorTextures, makeRammedEarthTexture, makeBronzeTextures,
  makeSealPanelTexture, makeBannerTexture, makeCaissonTexture,
  makeDustSprite, makeSmokeSprite, makeCarpetTexture,
} from './textures';

export interface PalaceRig {
  group: THREE.Group;
  /** 浮尘、烟、炭火闪烁、光柱呼吸、旌旗轻摆 */
  update(dt: number, t: number): void;
}

export function buildPalace(): PalaceRig {
  const group = new THREE.Group();

  // =========================================================================
  // 材质
  // =========================================================================
  const floorTex = makeFloorTextures();
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex.map,
    normalMap: floorTex.normalMap,
    roughnessMap: floorTex.roughnessMap,
    roughness: 1.0,
    metalness: 0.06,
    envMapIntensity: 1.15, // 包浆磨亮的地砖要接得住环境反射
  });
  const earthMat = new THREE.MeshStandardMaterial({ map: makeRammedEarthTexture(), roughness: 0.95 });
  const lacquerMat = new THREE.MeshPhysicalMaterial({ color: 0x16100a, roughness: 0.34, clearcoat: 0.55, clearcoatRoughness: 0.3 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x241a12, roughness: 0.8 });
  const bronzeTex = makeBronzeTextures();
  const bronzeMat = new THREE.MeshStandardMaterial({
    map: bronzeTex.map, roughnessMap: bronzeTex.roughnessMap,
    roughness: 1.0, metalness: 0.82, envMapIntensity: 1.3,
  });
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x4a4640, roughness: 0.85 });

  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = group): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  // =========================================================================
  // 地面与红毯
  // =========================================================================
  const floor = add(new THREE.PlaneGeometry(16.4, 19.4), floorMat, 0, 0, 0);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;

  const carpet = add(new THREE.PlaneGeometry(1.7, 6.6), new THREE.MeshStandardMaterial({ map: makeCarpetTexture(), roughness: 0.9 }), 0, 0.012, 6.05);
  carpet.rotation.x = -Math.PI / 2;
  carpet.receiveShadow = true;

  // =========================================================================
  // 中央石台：三级叠涩 + 前端踏跺（皇位意象的空台）
  // =========================================================================
  const tiers: [number, number, number, number][] = [
    [7.2, 5.6, 0.25, 0.125],
    [6.2, 4.6, 0.25, 0.375],
    [5.2, 3.8, 0.25, 0.625],
  ];
  for (const [w, d, h, y] of tiers) {
    const tier = add(new THREE.BoxGeometry(w, h, d), stoneMat, 0, y, -0.5);
    tier.castShadow = true;
    tier.receiveShadow = true;
  }
  // 踏跺：三级，各自从地面长到本级高度
  const steps: [number, number, number][] = [
    [0.25, 2.525, 0.45],
    [0.5, 2.025, 0.45],
    [0.75, 1.625, 0.45],
  ];
  for (const [h, z, d] of steps) {
    const s = add(new THREE.BoxGeometry(2.0, h, d), stoneMat, 0, h / 2, z);
    s.castShadow = true;
    s.receiveShadow = true;
  }

  // =========================================================================
  // 屏风：三扇黑漆屏风立在台后，屏心是伪小篆 —— 皇位的余烬
  // =========================================================================
  const sealTexC = makeSealPanelTexture(66);
  const sealTexL = makeSealPanelTexture(133);
  const sealTexR = makeSealPanelTexture(200);
  const panelGeo = new THREE.BoxGeometry(0.86, 2.3, 0.05);
  const frameMat = lacquerMat;
  const mkPanel = (tex: THREE.Texture, x: number, z: number, ry: number) => {
    const g = new THREE.Group();
    g.position.set(x, 0.75 + 1.15, z);
    g.rotation.y = ry;
    group.add(g);
    add(panelGeo, frameMat, 0, 0, 0, g);
    const face = add(new THREE.PlaneGeometry(0.72, 2.1), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }), 0, 0, 0.028, g);
    face.castShadow = false;
    // 底座抱鼓
    add(new THREE.BoxGeometry(0.2, 0.14, 0.34), frameMat, -0.36, -1.22, 0, g);
    add(new THREE.BoxGeometry(0.2, 0.14, 0.34), frameMat, 0.36, -1.22, 0, g);
  };
  mkPanel(sealTexC, 0, -2.0, 0);
  mkPanel(sealTexL, -0.86, -1.78, 0.55);
  mkPanel(sealTexR, 0.86, -1.78, -0.55);

  // =========================================================================
  // 墙体：夯土 + 黑漆下碱；前墙开一道门洞
  // =========================================================================
  const wallH = 6.4;
  const backWall = add(new THREE.PlaneGeometry(16.4, wallH), earthMat, 0, wallH / 2, -9.5);
  backWall.receiveShadow = true;
  const leftWall = add(new THREE.PlaneGeometry(19.4, wallH), earthMat, -8, wallH / 2, 0);
  leftWall.rotation.y = Math.PI / 2;
  leftWall.receiveShadow = true;
  const rightWall = add(new THREE.PlaneGeometry(19.4, wallH), earthMat, 8, wallH / 2, 0);
  rightWall.rotation.y = -Math.PI / 2;
  rightWall.receiveShadow = true;
  // 前墙三段围出门洞
  const frontL = add(new THREE.PlaneGeometry(6.8, wallH), earthMat, -4.8, wallH / 2, 9.5);
  frontL.rotation.y = Math.PI;
  const frontR = add(new THREE.PlaneGeometry(6.8, wallH), earthMat, 4.8, wallH / 2, 9.5);
  frontR.rotation.y = Math.PI;
  const frontT = add(new THREE.PlaneGeometry(16.4, wallH - 3.4), earthMat, 0, 3.4 + (wallH - 3.4) / 2, 9.5);
  frontT.rotation.y = Math.PI;
  // 黑漆下碱
  add(new THREE.BoxGeometry(16.4, 1.25, 0.12), lacquerMat, 0, 0.62, -9.42);
  add(new THREE.BoxGeometry(0.12, 1.25, 19.4), lacquerMat, -7.92, 0.62, 0);
  add(new THREE.BoxGeometry(0.12, 1.25, 19.4), lacquerMat, 7.92, 0.62, 0);

  // =========================================================================
  // 高窗（左壁三扇）：冷光 + 光柱
  // =========================================================================
  const shafts: THREE.Mesh[] = [];
  const windowGlowMat = new THREE.MeshStandardMaterial({ color: 0x0a0c14, emissive: 0xb9c8f0, emissiveIntensity: 2.4 });
  const shaftMat = new THREE.MeshBasicMaterial({
    color: 0x9db4e8, transparent: true, opacity: 0.05,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  for (const wz of [-5, -1, 3]) {
    // 窗洞：暗框 + 发光面
    add(new THREE.BoxGeometry(0.1, 2.4, 1.1), lacquerMat, -7.96, 4.3, wz);
    const glow = add(new THREE.PlaneGeometry(0.88, 2.15), windowGlowMat, -7.9, 4.3, wz);
    glow.rotation.y = Math.PI / 2;
    glow.castShadow = false;
    // 窗棂
    add(new THREE.BoxGeometry(0.04, 2.15, 0.05), lacquerMat, -7.88, 4.3, wz);
    for (const yy of [3.7, 4.3, 4.9]) {
      add(new THREE.BoxGeometry(0.04, 0.05, 0.88), lacquerMat, -7.88, yy, wz);
    }
    // 光柱：从窗口斜落到台边
    const start = new THREE.Vector3(-7.85, 4.5, wz);
    const end = new THREE.Vector3(-2.2, 0.05, wz * 0.55);
    const dir = end.clone().sub(start);
    const len = dir.length();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 1.25, len, 14, 1, true), shaftMat.clone());
    shaft.position.copy(start).addScaledVector(dir, 0.5);
    shaft.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize().negate());
    shaft.userData.noAO = true;
    shaft.renderOrder = 5;
    group.add(shaft);
    shafts.push(shaft);
  }

  // =========================================================================
  // 柱列：黑漆圆柱 + 铜环 + 柱础（InstancedMesh）
  // =========================================================================
  const colPos: [number, number][] = [];
  for (const x of [-5.2, 5.2]) {
    for (const z of [-8, -4, 0, 4, 8]) colPos.push([x, z]);
  }
  const colGeo = new THREE.CylinderGeometry(0.3, 0.32, 6.2, 20);
  const columns = new THREE.InstancedMesh(colGeo, lacquerMat, colPos.length);
  columns.castShadow = true;
  columns.receiveShadow = true;
  const dummy = new THREE.Object3D();
  colPos.forEach(([x, z], i) => {
    dummy.position.set(x, 3.1, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    columns.setMatrixAt(i, dummy.matrix);
  });
  group.add(columns);
  // 铜环
  const ringGeo = new THREE.TorusGeometry(0.315, 0.028, 8, 24);
  const rings = new THREE.InstancedMesh(ringGeo, bronzeMat, colPos.length * 2);
  colPos.forEach(([x, z], i) => {
    for (let k = 0; k < 2; k++) {
      dummy.position.set(x, k === 0 ? 0.5 : 5.7, z);
      dummy.rotation.x = Math.PI / 2;
      dummy.updateMatrix();
      rings.setMatrixAt(i * 2 + k, dummy.matrix);
    }
  });
  group.add(rings);
  // 柱础
  const baseGeo = new THREE.CylinderGeometry(0.42, 0.46, 0.2, 16);
  const bases = new THREE.InstancedMesh(baseGeo, stoneMat, colPos.length);
  colPos.forEach(([x, z], i) => {
    dummy.position.set(x, 0.1, z);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    bases.setMatrixAt(i, dummy.matrix);
  });
  bases.receiveShadow = true;
  group.add(bases);

  // =========================================================================
  // 斗拱：一套合并几何，实例化到柱头与檐下
  // =========================================================================
  const bracketGeo = (() => {
    const parts: THREE.BufferGeometry[] = [];
    const box = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const g = new THREE.BoxGeometry(w, h, d);
      g.translate(x, y, z);
      parts.push(g);
    };
    box(0.2, 0.12, 0.2, 0, 0.06, 0);          // 坐斗
    box(0.46, 0.08, 0.14, 0, 0.16, 0);        // 华拱
    box(0.09, 0.07, 0.17, -0.19, 0.23, 0);    // 散斗
    box(0.09, 0.07, 0.17, 0.19, 0.23, 0);
    box(0.14, 0.08, 0.5, 0, 0.26, 0);         // 泥道拱（纵）
    box(0.64, 0.08, 0.16, 0, 0.34, 0);        // 令拱
    box(0.1, 0.08, 0.19, -0.28, 0.42, 0);
    box(0.1, 0.08, 0.19, 0.28, 0.42, 0);
    box(0.8, 0.07, 0.18, 0, 0.47, 0);         // 上层拱
    return mergeGeometries(parts, false)!;
  })();
  const bracketSpots: [number, number, number, number][] = []; // x, y, z, rotY
  for (const [x, z] of colPos) bracketSpots.push([x, 6.2, z, x > 0 ? -Math.PI / 2 : Math.PI / 2]);
  for (const zz of [-6, -2, 2, 6]) {
    bracketSpots.push([-7.7, 5.85, zz, Math.PI / 2]);
    bracketSpots.push([7.7, 5.85, zz, -Math.PI / 2]);
  }
  const brackets = new THREE.InstancedMesh(bracketGeo, woodMat, bracketSpots.length);
  bracketSpots.forEach(([x, y, z, ry], i) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, ry, 0);
    dummy.updateMatrix();
    brackets.setMatrixAt(i, dummy.matrix);
  });
  brackets.castShadow = true;
  group.add(brackets);

  // =========================================================================
  // 梁与天花；中央藻井（三层叠涩 + 星图的天窗）
  // =========================================================================
  for (const z of [-8, -4, 0, 4, 8]) {
    add(new THREE.BoxGeometry(16.2, 0.4, 0.45), woodMat, 0, 6.12, z);
  }
  for (const x of [-5.2, 5.2]) {
    add(new THREE.BoxGeometry(0.4, 0.34, 19.2), woodMat, x, 6.0, 0);
  }
  // 天花四块，绕开藻井洞口
  const ceilMat = new THREE.MeshStandardMaterial({ color: 0x120d09, roughness: 0.9 });
  const ceilY = 6.42;
  const c1 = add(new THREE.PlaneGeometry(6.2, 19.4), ceilMat, -5.1, ceilY, 0);
  c1.rotation.x = Math.PI / 2;
  const c2 = add(new THREE.PlaneGeometry(6.2, 19.4), ceilMat, 5.1, ceilY, 0);
  c2.rotation.x = Math.PI / 2;
  const c3 = add(new THREE.PlaneGeometry(4.0, 7.0), ceilMat, 0, ceilY, -6.0);
  c3.rotation.x = Math.PI / 2;
  const c4 = add(new THREE.PlaneGeometry(4.0, 8.0), ceilMat, 0, ceilY, 5.5);
  c4.rotation.x = Math.PI / 2;
  // 藻井：三层方环越往上越小
  const ringFrame = (outer: number, bar: number, y: number) => {
    const t = 0.16;
    add(new THREE.BoxGeometry(outer, t, bar), woodMat, 0, y, -0.5 - (outer - bar) / 2);
    add(new THREE.BoxGeometry(outer, t, bar), woodMat, 0, y, -0.5 + (outer - bar) / 2);
    add(new THREE.BoxGeometry(bar, t, outer - bar * 2), woodMat, -(outer - bar) / 2, y, -0.5);
    add(new THREE.BoxGeometry(bar, t, outer - bar * 2), woodMat, (outer - bar) / 2, y, -0.5);
  };
  ringFrame(4.0, 0.42, 6.34);
  ringFrame(3.2, 0.36, 6.58);
  ringFrame(2.4, 0.3, 6.82);
  // 星图天窗：梦核的天花板，微微发亮
  const caisson = add(new THREE.PlaneGeometry(2.3, 2.3), new THREE.MeshStandardMaterial({
    map: makeCaissonTexture(),
    emissive: 0x8898d8,
    emissiveMap: makeCaissonTexture(2719),
    emissiveIntensity: 0.55,
    roughness: 0.9,
  }), 0, 6.98, -0.5);
  caisson.rotation.x = Math.PI / 2;

  // =========================================================================
  // 编钟（右壁）：架 + 两排钟
  // =========================================================================
  const bellProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.012, 0.2), new THREE.Vector2(0.055, 0.185),
    new THREE.Vector2(0.08, 0.13), new THREE.Vector2(0.095, 0.03),
    new THREE.Vector2(0.11, -0.05), new THREE.Vector2(0.125, -0.1),
    new THREE.Vector2(0.128, -0.12),
  ];
  const bellGeo = new THREE.LatheGeometry(bellProfile, 18);
  const bells = new THREE.InstancedMesh(bellGeo, bronzeMat, 16);
  bells.castShadow = true;
  {
    let bi = 0;
    for (const [rowY, count, scale0] of [[2.05, 8, 1.0], [1.35, 8, 0.82]] as const) {
      for (let i = 0; i < count; i++) {
        dummy.position.set(7.42, rowY, -6.2 + i * 0.5);
        dummy.rotation.set(0, Math.PI / 2, 0);
        dummy.scale.setScalar(scale0 - i * 0.035);
        dummy.updateMatrix();
        bells.setMatrixAt(bi++, dummy.matrix);
      }
    }
    dummy.scale.setScalar(1);
  }
  group.add(bells);
  // 钟架
  add(new THREE.CylinderGeometry(0.09, 0.1, 2.9, 12), woodMat, 7.45, 1.45, -6.6);
  add(new THREE.CylinderGeometry(0.09, 0.1, 2.9, 12), woodMat, 7.45, 1.45, -2.3);
  add(new THREE.BoxGeometry(0.16, 0.14, 4.6), woodMat, 7.45, 2.38, -4.45);
  add(new THREE.BoxGeometry(0.16, 0.12, 4.6), woodMat, 7.45, 1.62, -4.45);

  // =========================================================================
  // 青铜鼎两只：鼎腹炭火将熄，是全殿唯一暖光
  // =========================================================================
  const dingProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.02, 0.0), new THREE.Vector2(0.16, 0.02),
    new THREE.Vector2(0.22, 0.12), new THREE.Vector2(0.235, 0.24),
    new THREE.Vector2(0.2, 0.34), new THREE.Vector2(0.21, 0.38),
    new THREE.Vector2(0.245, 0.4), new THREE.Vector2(0.245, 0.45),
  ];
  const dingGeo = new THREE.LatheGeometry(dingProfile, 22);
  const emberMat = new THREE.MeshStandardMaterial({ color: 0x1a0c06, emissive: 0xff4a12, emissiveIntensity: 2.2 });
  const emberLights: THREE.PointLight[] = [];
  for (const dx of [-2.2, 2.2]) {
    const ding = new THREE.Group();
    ding.position.set(dx, 0.75, 0.9);
    group.add(ding);
    const body = add(dingGeo, bronzeMat, 0, 0.22, 0, ding);
    body.castShadow = true;
    // 三足
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      const leg = add(new THREE.CylinderGeometry(0.03, 0.045, 0.26, 8), bronzeMat, Math.cos(a) * 0.14, 0.12, Math.sin(a) * 0.14, ding);
      leg.castShadow = true;
    }
    // 双耳
    for (const s of [-1, 1]) {
      const ear = add(new THREE.TorusGeometry(0.06, 0.014, 8, 14, Math.PI), bronzeMat, s * 0.19, 0.68, 0, ding);
      ear.rotation.y = Math.PI / 2;
      ear.rotation.z = s * 0.2;
    }
    // 炭火
    const ember = add(new THREE.CircleGeometry(0.17, 16), emberMat, 0, 0.63, 0, ding);
    ember.rotation.x = -Math.PI / 2;
    ember.castShadow = false;
    const el = new THREE.PointLight(0xff6a2a, 1.6, 3.2, 2);
    el.position.set(dx, 1.5, 0.9);
    group.add(el);
    emberLights.push(el);
  }

  // =========================================================================
  // 香炉（右前）： bronze 小三足 + 一线烟
  // =========================================================================
  const censer = new THREE.Group();
  censer.position.set(3.6, 0, 3.4);
  group.add(censer);
  const bowl = add(new THREE.LatheGeometry([
    new THREE.Vector2(0.02, 0), new THREE.Vector2(0.12, 0.02),
    new THREE.Vector2(0.15, 0.1), new THREE.Vector2(0.13, 0.18),
    new THREE.Vector2(0.14, 0.2),
  ], 18), bronzeMat, 0, 0.3, 0, censer);
  bowl.castShadow = true;
  add(new THREE.CylinderGeometry(0.145, 0.145, 0.03, 18), bronzeMat, 0, 0.52, 0, censer);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    add(new THREE.CylinderGeometry(0.016, 0.024, 0.3, 6), bronzeMat, Math.cos(a) * 0.09, 0.15, Math.sin(a) * 0.09, censer);
  }
  // 烟：十二片循环上升的精灵
  const smokeTex = makeSmokeSprite();
  const smokes: { sprite: THREE.Sprite; phase: number }[] = [];
  for (let i = 0; i < 12; i++) {
    const mat = new THREE.SpriteMaterial({ map: smokeTex, transparent: true, opacity: 0.14, depthWrite: false, color: 0x9a938a });
    const sp = new THREE.Sprite(mat);
    sp.userData.noAO = true;
    sp.position.set(3.6, 0.6, 3.4);
    group.add(sp);
    smokes.push({ sprite: sp, phase: i / 12 });
  }

  // =========================================================================
  // 旌旗两道：后梁垂幡，伪小篆一列
  // =========================================================================
  const banners: THREE.Mesh[] = [];
  for (const bx of [-3.2, 3.2]) {
    const geo = new THREE.PlaneGeometry(0.72, 3.6, 6, 20);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      v.z = 0.05 * Math.sin(v.y * 2.6 + v.x * 3.0) + 0.03 * Math.sin(v.y * 5.2);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    const ban = add(geo, new THREE.MeshStandardMaterial({ map: makeBannerTexture(bx > 0 ? 88 : 91), roughness: 0.85, side: THREE.DoubleSide }), bx, 4.15, -8.55);
    ban.castShadow = false;
    banners.push(ban);
  }

  // =========================================================================
  // 浮尘：三百八十粒，在光柱里游
  // =========================================================================
  const DUST = 380;
  const dustGeo = new THREE.BufferGeometry();
  const dustPos = new Float32Array(DUST * 3);
  const dustBase: number[] = [];
  const dustPhase: number[] = [];
  for (let i = 0; i < DUST; i++) {
    const x = (Math.random() - 0.5) * 15;
    const y = 0.2 + Math.random() * 5.6;
    const z = (Math.random() - 0.5) * 18;
    dustPos[i * 3] = x; dustPos[i * 3 + 1] = y; dustPos[i * 3 + 2] = z;
    dustBase.push(x, y, z);
    dustPhase.push(Math.random() * Math.PI * 2);
  }
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({
    map: makeDustSprite(), size: 0.035, transparent: true, opacity: 0.4,
    depthWrite: false, color: 0xd8cfae, sizeAttenuation: true,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  group.add(dust);

  // =========================================================================
  // 每帧：尘、烟、炭火、光柱、旌旗
  // =========================================================================
  const update = (_dt: number, t: number): void => {
    // 浮尘：慢速游移 + 极缓下沉（到头换到下沿）
    const arr = dustGeo.attributes.position.array as Float32Array;
    for (let i = 0; i < DUST; i++) {
      const ph = dustPhase[i];
      const bx = dustBase[i * 3], by = dustBase[i * 3 + 1], bz = dustBase[i * 3 + 2];
      arr[i * 3] = bx + 0.22 * Math.sin(t * 0.13 + ph * 2.1);
      arr[i * 3 + 1] = 0.2 + (((by - 0.2 - t * 0.014) % 5.6) + 5.6) % 5.6 + 0.3 * Math.sin(t * 0.17 + ph);
      arr[i * 3 + 2] = bz + 0.22 * Math.cos(t * 0.11 + ph * 1.7);
    }
    dustGeo.attributes.position.needsUpdate = true;

    // 香烟：循环上升、扩大、变淡、蛇形
    for (const { sprite, phase } of smokes) {
      const cycle = (t * 0.055 + phase) % 1;
      sprite.position.set(
        3.6 + 0.12 * Math.sin(cycle * 5.5 + phase * 9),
        0.58 + cycle * 1.7,
        3.4 + 0.1 * Math.cos(cycle * 4.2 + phase * 7),
      );
      const s = 0.1 + cycle * 0.55;
      sprite.scale.set(s, s, 1);
      (sprite.material as THREE.SpriteMaterial).opacity = 0.16 * Math.min(1, cycle * 7) * (1 - cycle);
    }

    // 炭火将熄的呼吸
    for (let i = 0; i < emberLights.length; i++) {
      const f = 0.75 + 0.25 * Math.sin(t * 11.3 + i * 2.4) * Math.sin(t * 4.7 + i) + 0.12 * Math.sin(t * 23.1 + i * 5);
      emberLights[i].intensity = 1.6 * Math.max(0.3, f);
      emberMat.emissiveIntensity = 2.2 * Math.max(0.35, f);
    }

    // 光柱缓慢明灭（云过月明的错觉）
    for (let i = 0; i < shafts.length; i++) {
      (shafts[i].material as THREE.MeshBasicMaterial).opacity = 0.045 + 0.014 * Math.sin(t * 0.21 + i * 2.1);
    }

    // 旌旗轻摆
    banners[0].rotation.z = 0.012 * Math.sin(t * 0.4);
    banners[1].rotation.z = 0.012 * Math.sin(t * 0.4 + 1.7);
  };

  return { group, update };
}