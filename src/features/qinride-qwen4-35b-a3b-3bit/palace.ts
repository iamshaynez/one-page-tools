/**
 * 秦朝大殿：皇位的位置停着摇摇车。
 *
 * 高台、漆柱列、斗拱梁架、彩画枋木、藻井顶心、壁画墙、青铜连枝灯
 * （真点光源 + 火苗精灵）、两幅「受命于天 / 既寿永昌」旌旗、漂浮
 * 尘埃。昏暗庄重 + 梦核雾感。全部程序化，细节尽量足。
 */
import * as THREE from 'three';
import { TextureKit } from './textures';
import { makeRng } from './kinematics';

export interface PalaceHandle {
  group: THREE.Group;
  /** 灯焰闪铄 / 旌旗微摆 / 尘埃漂浮 */
  update(t: number, dt: number): void;
  /** 连枝灯点光源（梦核主光之一） */
  lights: THREE.PointLight[];
  dispose(): void;
}

export function buildPalace(kit: TextureKit, tier: 'high' | 'low'): PalaceHandle {
  const group = new THREE.Group();
  const disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[] = [];
  const track = <T extends THREE.BufferGeometry | THREE.Material | THREE.Texture>(x: T): T => {
    disposables.push(x);
    return x;
  };
  const rng = makeRng(5150);

  const floorTex = kit.floor();
  const columnTex = kit.column();
  const muralTex = kit.mural();
  const ceilingTex = kit.ceiling();
  const beamTex = kit.beamPaint();
  const bronzeTex = kit.bronze();
  const soft = kit.softSprite();

  const HALL = 11; // 殿内半宽

  // -------------------------------------------------------------------------
  // 地面：磨亮秦砖
  // -------------------------------------------------------------------------
  const floorMat = track(new THREE.MeshStandardMaterial({
    map: floorTex.map, roughnessMap: floorTex.roughnessMap, roughness: 0.6, metalness: 0.08,
  }));
  floorTex.map.wrapS = floorTex.map.wrapT = THREE.RepeatWrapping;
  floorTex.map.repeat.set(5, 5);
  floorTex.roughnessMap.wrapS = floorTex.roughnessMap.wrapT = THREE.RepeatWrapping;
  floorTex.roughnessMap.repeat.set(5, 5);
  const floor = new THREE.Mesh(track(new THREE.PlaneGeometry(HALL * 2, HALL * 2)), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);

  // -------------------------------------------------------------------------
  // 中央高台（皇位所在 → 摇摇车所在）：三层须弥座式
  // -------------------------------------------------------------------------
  const daisMat = track(new THREE.MeshStandardMaterial({ color: '#3a3230', roughness: 0.75, metalness: 0.05 }));
  const daisTrim = track(new THREE.MeshStandardMaterial({ color: '#6e5a34', roughness: 0.55, metalness: 0.3 }));
  const tiers: [number, number, number][] = [[4.6, 0.14, 3.9], [3.9, 0.14, 3.3], [3.2, 0.12, 2.7]];
  let yAcc = 0;
  for (const [w, h, d] of tiers) {
    const tier = new THREE.Mesh(track(new THREE.BoxGeometry(w, h, d)), daisMat);
    tier.position.y = yAcc + h / 2;
    tier.receiveShadow = true;
    tier.castShadow = true;
    group.add(tier);
    // 金线收边
    const trim = new THREE.Mesh(track(new THREE.BoxGeometry(w + 0.04, 0.02, d + 0.04)), daisTrim);
    trim.position.y = yAcc + h - 0.01;
    group.add(trim);
    yAcc += h;
  }
  // 前阶（三层踏跺）
  for (let i = 0; i < 3; i++) {
    const step = new THREE.Mesh(track(new THREE.BoxGeometry(1.6, 0.12, 0.3)), daisMat);
    step.position.set(0, 0.06 + i * 0.13, 2.2 - i * 0.28);
    step.receiveShadow = true;
    group.add(step);
  }
  const DAIS_TOP = yAcc; // ≈ 0.4

  // -------------------------------------------------------------------------
  // 漆柱列 + 斗拱 + 梁枋
  // -------------------------------------------------------------------------
  const colMat = track(new THREE.MeshStandardMaterial({ map: columnTex, roughness: 0.55, metalness: 0.05 }));
  const stoneMat = track(new THREE.MeshStandardMaterial({ color: '#4a4440', roughness: 0.9 }));
  const dougongMat = track(new THREE.MeshStandardMaterial({ map: beamTex, roughness: 0.7 }));
  const COL_H = 3.5, COL_R = 0.21;
  const columnPositions: [number, number][] = [
    [-3.4, -4.2], [3.4, -4.2], [-3.4, -1.4], [3.4, -1.4],
    [-3.4, 1.4], [3.4, 1.4], [-3.4, 4.2], [3.4, 4.2],
  ];
  for (const [x, z] of columnPositions) {
    // 柱础
    const base = new THREE.Mesh(track(new THREE.CylinderGeometry(COL_R * 1.5, COL_R * 1.7, 0.16, 18)), stoneMat);
    base.position.set(x, 0.08, z);
    base.receiveShadow = true;
    group.add(base);
    // 柱身（收分）
    const col = new THREE.Mesh(track(new THREE.CylinderGeometry(COL_R * 0.92, COL_R, COL_H, 20)), colMat);
    col.position.set(x, COL_H / 2 + 0.16, z);
    col.castShadow = true;
    group.add(col);
    // 斗拱：坐斗 + 拱臂 + 散斗，三层叠出
    const dg = new THREE.Group();
    dg.position.set(x, COL_H + 0.16, z);
    const zd = new THREE.Mesh(track(new THREE.BoxGeometry(0.3, 0.12, 0.3)), dougongMat);
    dg.add(zd);
    for (let arm = 0; arm < 2; arm++) {
      const gong = new THREE.Mesh(track(new THREE.BoxGeometry(arm === 0 ? 0.72 : 0.5, 0.09, 0.14)), dougongMat);
      gong.position.y = 0.1 + arm * 0.14;
      if (arm === 1) gong.rotation.y = Math.PI / 2;
      dg.add(gong);
      for (const s of [-1, 1]) {
        const sd = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 0.07, 0.14)), dougongMat);
        const off = (arm === 0 ? 0.36 : 0.25) * s;
        sd.position.set(arm === 0 ? off : 0, 0.18 + arm * 0.14, arm === 0 ? 0 : off);
        dg.add(sd);
      }
    }
    group.add(dg);
  }
  // 梁枋：顺柱连线（x 向两列之间 + z 向两排之间），彩画枋木
  const beamMat = track(new THREE.MeshStandardMaterial({ map: beamTex, roughness: 0.7 }));
  beamTex.wrapS = THREE.RepeatWrapping;
  for (const x of [-3.4, 3.4]) {
    const beam = new THREE.Mesh(track(new THREE.BoxGeometry(0.24, 0.3, 9.2)), beamMat);
    beam.position.set(x, COL_H + 0.55, 0);
    beam.castShadow = true;
    group.add(beam);
  }
  for (const z of [-4.2, -1.4, 1.4, 4.2]) {
    const beam = new THREE.Mesh(track(new THREE.BoxGeometry(7.2, 0.26, 0.2)), beamMat);
    beam.position.set(0, COL_H + 0.5, z);
    group.add(beam);
  }

  // -------------------------------------------------------------------------
  // 藻井顶：井板 + 顶心 medallion（微发光）
  // -------------------------------------------------------------------------
  const ceilMat = track(new THREE.MeshStandardMaterial({ color: '#241e28', roughness: 0.85 }));
  const ceiling = new THREE.Mesh(track(new THREE.PlaneGeometry(HALL * 2, HALL * 2)), ceilMat);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = COL_H + 0.78;
  group.add(ceiling);
  // 顶心：下沉方井 + 发光团龙
  const wellMat = track(new THREE.MeshStandardMaterial({ map: ceilingTex, roughness: 0.7, emissive: '#8a6a30', emissiveMap: ceilingTex, emissiveIntensity: 0.55 }));
  const well = new THREE.Mesh(track(new THREE.BoxGeometry(2.6, 0.5, 2.6)), wellMat);
  well.position.y = COL_H + 0.55;
  group.add(well);
  const wellFace = new THREE.Mesh(track(new THREE.PlaneGeometry(2.5, 2.5)), wellMat);
  wellFace.rotation.x = Math.PI / 2;
  wellFace.position.y = COL_H + 0.31;
  group.add(wellFace);
  const wellLight = new THREE.PointLight('#e8c47a', 2.2, 7, 1.6);
  wellLight.position.set(0, COL_H + 0.2, 0);
  group.add(wellLight);

  // -------------------------------------------------------------------------
  // 壁画墙：后墙 + 两侧墙
  // -------------------------------------------------------------------------
  const muralMat = track(new THREE.MeshStandardMaterial({ map: muralTex, roughness: 0.9 }));
  muralTex.wrapS = muralTex.wrapT = THREE.RepeatWrapping;
  muralTex.repeat.set(2, 1);
  const backWall = new THREE.Mesh(track(new THREE.PlaneGeometry(HALL * 2, COL_H + 0.8)), muralMat);
  backWall.position.set(0, (COL_H + 0.8) / 2, -HALL + 0.4);
  group.add(backWall);
  for (const s of [-1, 1]) {
    const sideWall = new THREE.Mesh(track(new THREE.PlaneGeometry(HALL * 1.6, COL_H + 0.8)), muralMat);
    sideWall.position.set(s * (HALL - 0.6), (COL_H + 0.8) / 2, -1.5);
    sideWall.rotation.y = s * -Math.PI / 2;
    group.add(sideWall);
  }

  // -------------------------------------------------------------------------
  // 青铜连枝灯 ×2（高台两侧）：灯盘 + 火苗精灵 + 点光源
  // -------------------------------------------------------------------------
  const bronzeMat = track(new THREE.MeshStandardMaterial({ map: bronzeTex, roughness: 0.5, metalness: 0.65 }));
  const flameMat = track(new THREE.SpriteMaterial({ map: soft, color: '#ffb45e', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  const lamps: { sprite: THREE.Sprite; light: THREE.PointLight; seed: number }[] = [];
  for (const s of [-1, 1]) {
    const lampGroup = new THREE.Group();
    lampGroup.position.set(s * 1.9, DAIS_TOP, -1.1);
    // 座 + 枝杆
    const foot = new THREE.Mesh(track(new THREE.CylinderGeometry(0.22, 0.3, 0.1, 16)), bronzeMat);
    lampGroup.add(foot);
    const stem = new THREE.Mesh(track(new THREE.CylinderGeometry(0.035, 0.05, 1.5, 10)), bronzeMat);
    stem.position.y = 0.8;
    lampGroup.add(stem);
    // 连枝：三臂托盘
    for (const arm of [-1, 0, 1]) {
      const armCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 1.2, 0),
        new THREE.Vector3(arm * 0.18, 1.42, arm * 0.05),
        new THREE.Vector3(arm * 0.34, 1.5, arm * 0.1),
      ]);
      const armMesh = new THREE.Mesh(track(new THREE.TubeGeometry(armCurve, 12, 0.02, 8)), bronzeMat);
      lampGroup.add(armMesh);
      const dish = new THREE.Mesh(track(new THREE.CylinderGeometry(0.09, 0.06, 0.03, 12)), bronzeMat);
      dish.position.set(arm * 0.34, 1.53, arm * 0.1);
      lampGroup.add(dish);
      const flame = new THREE.Sprite(flameMat.clone());
      track(flame.material as THREE.Material);
      flame.position.set(arm * 0.34, 1.62, arm * 0.1);
      flame.scale.setScalar(0.22);
      lampGroup.add(flame);
      lamps.push({ sprite: flame, light: null as unknown as THREE.PointLight, seed: rng() * 10 });
    }
    const glow = new THREE.PointLight('#ff9a4a', 1.6, 5.5, 1.7);
    glow.position.set(0, 1.7, 0);
    lampGroup.add(glow);
    lamps[lamps.length - 3].light = glow; // 主盏光
    group.add(lampGroup);
  }

  // -------------------------------------------------------------------------
  // 旌旗两幅：受命于天 / 既寿永昌（后墙前悬挂，微摆）
  // -------------------------------------------------------------------------
  const banners: THREE.Mesh[] = [];
  for (const [i, text] of ['受命于天', '既寿永昌'].entries()) {
    const mat = track(new THREE.MeshStandardMaterial({ map: kit.banner(text), roughness: 0.85, side: THREE.DoubleSide }));
    const banner = new THREE.Mesh(track(new THREE.PlaneGeometry(0.62, 1.5, 6, 12)), mat);
    banner.position.set(i === 0 ? -1.1 : 1.1, COL_H - 0.9, -HALL + 0.75);
    group.add(banner);
    banners.push(banner);
    // 旗杆
    const rod = new THREE.Mesh(track(new THREE.CylinderGeometry(0.015, 0.015, 0.7, 8)), bronzeMat);
    rod.rotation.z = Math.PI / 2;
    rod.position.set(banner.position.x, banner.position.y + 0.78, banner.position.z);
    group.add(rod);
  }

  // -------------------------------------------------------------------------
  // 漂浮尘埃（梦核的空气感）
  // -------------------------------------------------------------------------
  const dustCount = tier === 'high' ? 260 : 120;
  const dustPos = new Float32Array(dustCount * 3);
  const dustSeed = new Float32Array(dustCount);
  for (let i = 0; i < dustCount; i++) {
    dustPos[i * 3] = (rng() - 0.5) * 8;
    dustPos[i * 3 + 1] = 0.3 + rng() * 3.4;
    dustPos[i * 3 + 2] = (rng() - 0.5) * 8;
    dustSeed[i] = rng() * Math.PI * 2;
  }
  const dustGeo = track(new THREE.BufferGeometry());
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = track(new THREE.PointsMaterial({
    map: soft, color: '#cbb890', size: 0.045, transparent: true, opacity: 0.5,
    blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
  }));
  const dust = new THREE.Points(dustGeo, dustMat);
  group.add(dust);

  const lights: THREE.PointLight[] = [wellLight];
  for (const l of lamps) if (l.light) lights.push(l.light);

  return {
    group,
    lights,
    update(t: number, dt: number): void {
      // 灯焰闪铄：多频噪声
      for (const l of lamps) {
        const f = 0.72 + 0.28 * Math.sin(t * 7.3 + l.seed) * Math.sin(t * 3.1 + l.seed * 2.7) + 0.1 * Math.sin(t * 17 + l.seed);
        l.sprite.scale.setScalar(0.2 * (0.85 + 0.3 * f));
        l.sprite.material.opacity = 0.55 + 0.4 * f;
      }
      if (lights[1]) lights[1].intensity = 1.4 + 0.5 * Math.sin(t * 6.1) * Math.sin(t * 2.3 + 1.4);
      // 旌旗微摆
      banners.forEach((b, i) => {
        b.rotation.z = Math.sin(t * 0.6 + i * 2.1) * 0.03;
        b.rotation.x = Math.sin(t * 0.43 + i) * 0.02;
      });
      // 尘埃漂浮：慢速上升 + 水平游移（就地更新 buffer）
      const arr = dustGeo.attributes.position.array as Float32Array;
      for (let i = 0; i < dustCount; i++) {
        arr[i * 3 + 1] += dt * (0.02 + 0.03 * ((i % 7) / 7));
        arr[i * 3] += Math.sin(t * 0.4 + dustSeed[i]) * dt * 0.03;
        if (arr[i * 3 + 1] > 3.8) arr[i * 3 + 1] = 0.25;
      }
      dustGeo.attributes.position.needsUpdate = true;
    },
    dispose(): void {
      for (const d of disposables) d.dispose();
    },
  };
}