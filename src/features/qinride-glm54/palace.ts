// 秦式大殿：玄漆列柱、三层陛台、藻井星图、漆画壁画、青铜鼎与连枝灯、旌旗与香烟。
// 皇位的位置，留给了那台摇摇车。
import * as THREE from 'three';
import { makeBanner, makeBronze, makeCaisson, makeCarpet, makeDaisStone, makeLacquerWood, makeMural, makeSoftDot, makeStoneFloor, rng } from './textures';
import { noise1, TAU } from './util';

export interface Palace {
  root: THREE.Group;
  /** 陛台台面高度与中心 */
  daisTop: number;
  rideCenter: { x: number; y: number; z: number };
  update(dt: number, t: number): void;
  dispose(): void;
}

export function createPalace(): Palace {
  const disposables: Array<{ dispose(): void }> = [];
  const track = <T extends { dispose(): void }>(x: T): T => { disposables.push(x); return x; };
  const root = new THREE.Group();

  const HALL_X = 15, HALL_Z = 20, WALL_H = 11.5;

  // ---------- 材质 ----------
  const floorMaps = makeStoneFloor(201);
  const floorMat = track(new THREE.MeshPhysicalMaterial({
    map: track(floorMaps.map), roughnessMap: track(floorMaps.rough), roughness: 0.55,
    clearcoat: 0.35, clearcoatRoughness: 0.5, color: 0xbfc4cc,
  }));
  const pillarTex = makeLacquerWood(202, '#33131a');
  const pillarMat = track(new THREE.MeshPhysicalMaterial({
    map: track(pillarTex), roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.3,
  }));
  const wallTex = makeLacquerWood(203, '#201112');
  wallTex.repeat.set(6, 2);
  const wallMat = track(new THREE.MeshStandardMaterial({ map: track(wallTex), roughness: 0.65, color: 0x9a9aa2 }));
  const beamTex = makeLacquerWood(204, '#2c1016');
  const beamMat = track(new THREE.MeshPhysicalMaterial({ map: track(beamTex), roughness: 0.35, clearcoat: 0.5 }));
  const daisTex = makeDaisStone(205);
  const daisMat = track(new THREE.MeshStandardMaterial({ map: track(daisTex), roughness: 0.7, color: 0xa8adb6 }));
  const goldMat = track(new THREE.MeshStandardMaterial({ color: 0xb9954e, metalness: 1, roughness: 0.34 }));
  const bronze = makeBronze(206);
  const bronzeMat = track(new THREE.MeshPhysicalMaterial({
    map: track(bronze.map), roughnessMap: track(bronze.rough), metalness: 0.85, roughness: 0.42, color: 0xd8e2da,
  }));
  const carpetMat = track(new THREE.MeshStandardMaterial({ map: track(makeCarpet(207)), roughness: 0.85 }));
  const darkMat = track(new THREE.MeshStandardMaterial({ color: 0x14100e, roughness: 0.6 }));

  // ---------- 地面 ----------
  const floor = new THREE.Mesh(track(new THREE.PlaneGeometry(HALL_X * 2, HALL_Z * 2)), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  root.add(floor);

  // ---------- 四壁与天花 ----------
  const wallGeo = track(new THREE.PlaneGeometry(HALL_Z * 2, WALL_H));
  for (const sx of [-1, 1]) {
    const w = new THREE.Mesh(wallGeo, wallMat);
    w.position.set(sx * HALL_X, WALL_H / 2, 0);
    w.rotation.y = -sx * Math.PI / 2;
    w.receiveShadow = true;
    root.add(w);
  }
  const backGeo = track(new THREE.PlaneGeometry(HALL_X * 2, WALL_H));
  const back = new THREE.Mesh(backGeo, wallMat);
  back.position.set(0, WALL_H / 2, -HALL_Z);
  back.receiveShadow = true;
  root.add(back);
  const front = new THREE.Mesh(backGeo, wallMat);
  front.position.set(0, WALL_H / 2, HALL_Z);
  front.rotation.y = Math.PI;
  root.add(front);
  // 天花：深色格井
  const ceilTex = makeLacquerWood(208, '#17121c');
  ceilTex.repeat.set(10, 12);
  const ceilMat = track(new THREE.MeshStandardMaterial({ map: track(ceilTex), roughness: 0.8, color: 0x888890 }));
  const ceil = new THREE.Mesh(backGeo, ceilMat);
  ceil.position.set(0, WALL_H, 0);
  ceil.rotation.x = Math.PI / 2;
  root.add(ceil);
  // 天花格井梁：十字划分
  const cofferGeo = track(new THREE.BoxGeometry(HALL_X * 2, 0.3, 0.5));
  for (let i = -4; i <= 4; i++) {
    const b = new THREE.Mesh(cofferGeo, beamMat);
    b.position.set(0, WALL_H - 0.15, i * 4);
    root.add(b);
  }

  // ---------- 藻井：陛台上空的星井 ----------
  const caissonTex = makeCaisson(209);
  const caissonMat = track(new THREE.MeshStandardMaterial({
    map: caissonTex, emissiveMap: caissonTex, emissive: 0x8aa2d8, emissiveIntensity: 0.5, roughness: 0.7,
  }));
  const caisson = new THREE.Mesh(track(new THREE.PlaneGeometry(5.6, 5.6)), caissonMat);
  caisson.position.set(0, WALL_H - 0.36, -10.5);
  caisson.rotation.x = Math.PI / 2;
  root.add(caisson);
  const caissonRingMat = track(new THREE.MeshStandardMaterial({ color: 0xb9954e, metalness: 1, roughness: 0.35 }));
  const caissonRing = new THREE.Mesh(track(new THREE.BoxGeometry(6.2, 0.5, 6.2)), caissonRingMat);
  caissonRing.position.set(0, WALL_H - 0.3, -10.5);
  root.add(caissonRing);

  // ---------- 三层陛台 ----------
  const steps: Array<[number, number, number, number]> = [
    [7.0, 3.6, 0, 0.5], [5.2, 3.0, 0.5, 0.5], [3.4, 2.5, 1.0, 0.5],
  ];
  for (const [hx, hz, y0, h] of steps) {
    const step = new THREE.Mesh(track(new THREE.BoxGeometry(hx * 2, h, hz * 2)), daisMat);
    step.position.set(0, y0 + h / 2, -10.5);
    step.castShadow = true;
    step.receiveShadow = true;
    root.add(step);
    // 阶沿金条
    const edge = new THREE.Mesh(track(new THREE.BoxGeometry(hx * 2 + 0.06, 0.05, hz * 2 + 0.06)), goldMat);
    edge.position.set(0, y0 + h - 0.02, -10.5);
    root.add(edge);
  }
  // 御路石：陛前刻纹斜坡
  const ramp = new THREE.Mesh(track(new THREE.BoxGeometry(2.4, 0.16, 3.2)), daisMat);
  ramp.position.set(0, 0.82, -7.2);
  ramp.rotation.x = 0.24;
  root.add(ramp);

  // ---------- 红毯 ----------
  const carpet = new THREE.Mesh(track(new THREE.PlaneGeometry(2.6, 13)), carpetMat);
  carpet.rotation.x = -Math.PI / 2;
  carpet.position.set(0, 0.012, -2.5);
  carpet.receiveShadow = true;
  root.add(carpet);
  const carpetDais = new THREE.Mesh(track(new THREE.PlaneGeometry(4.4, 4)), carpetMat);
  carpetDais.rotation.x = -Math.PI / 2;
  carpetDais.position.set(0, 1.515, -10.5);
  carpetDais.receiveShadow = true;
  root.add(carpetDais);

  // ---------- 列柱 ----------
  const colGeo = track(new THREE.CylinderGeometry(0.52, 0.58, 9.4, 24));
  const capGeo = track(new THREE.CylinderGeometry(0.66, 0.62, 0.34, 24));
  const baseGeoC = track(new THREE.CylinderGeometry(0.72, 0.78, 0.5, 24));
  for (const cx of [-6.5, 6.5]) {
    for (const cz of [-13, -4, 5, 14]) {
      const col = new THREE.Mesh(colGeo, pillarMat);
      col.position.set(cx, 4.95, cz);
      col.castShadow = true;
      col.receiveShadow = true;
      root.add(col);
      const cap = new THREE.Mesh(capGeo, pillarMat);
      cap.position.set(cx, 9.75, cz);
      root.add(cap);
      const cbase = new THREE.Mesh(baseGeoC, darkMat);
      cbase.position.set(cx, 0.25, cz);
      root.add(cbase);
      // 铜箍三道
      for (const [hy, hh] of [[1.1, 0.16], [5.2, 0.14], [9.3, 0.16]] as const) {
        const band = new THREE.Mesh(track(new THREE.TorusGeometry(0.6, 0.05, 8, 28)), goldMat);
        band.rotation.x = Math.PI / 2;
        band.position.set(cx, hy, cz);
        root.add(band);
      }
    }
  }
  // 纵梁与横梁
  const longBeamGeo = track(new THREE.BoxGeometry(HALL_X * 2, 0.7, 0.66));
  for (const cz of [-13, -4, 5, 14]) {
    const beam = new THREE.Mesh(track(new THREE.BoxGeometry(14.2, 0.7, 0.66)), beamMat);
    beam.position.set(0, 10.1, cz);
    beam.castShadow = true;
    root.add(beam);
    // 梁上青铜饰：中线一排铆钉式圆片
    for (let i = -4; i <= 4; i++) {
      const boss = new THREE.Mesh(track(new THREE.CylinderGeometry(0.12, 0.12, 0.06, 12)), bronzeMat);
      boss.rotation.x = Math.PI / 2;
      boss.position.set(i * 1.6, 10.1, cz + 0.36);
      root.add(boss);
    }
  }
  for (const sx of [-1, 1]) {
    const lb = new THREE.Mesh(longBeamGeo, beamMat);
    lb.position.set(sx * 14.4, 10.1, 0);
    root.add(lb);
  }
  // 柱头枋：连接柱顶与墙
  for (const sx of [-1, 1]) {
    const w1 = new THREE.Mesh(track(new THREE.BoxGeometry(0.5, 0.55, HALL_Z * 2)), beamMat);
    w1.position.set(sx * (HALL_X - 0.5), 10.4, 0);
    root.add(w1);
  }

  // ---------- 壁画 ----------
  const muralFrames: Array<[number, number, number, number]> = [
    [-8, 1, 0, 4.6], [0, 1, 0, 4.6], [8, 1, 0, 4.6],
  ];
  let muralIdx = 0;
  for (const sx of [-1, 1]) {
    for (const [mz] of muralFrames) {
      const muralMat = track(new THREE.MeshStandardMaterial({
        map: track(makeMural(210 + muralIdx, muralIdx % 2)), roughness: 0.8,
      }));
      const m = new THREE.Mesh(track(new THREE.PlaneGeometry(6.4, 1.6)), muralMat);
      m.position.set(sx * (HALL_X - 0.06), 4.4, mz);
      m.rotation.y = -sx * Math.PI / 2;
      root.add(m);
      const frame = new THREE.Mesh(track(new THREE.BoxGeometry(0.1, 1.8, 6.6)), goldMat);
      frame.position.set(sx * (HALL_X - 0.12), 4.4, mz);
      root.add(frame);
      muralIdx++;
    }
  }

  // ---------- 后墙大门：中缝微开，漏进冷光 ----------
  const doorMat = track(new THREE.MeshPhysicalMaterial({
    map: track(bronze.map), roughnessMap: track(bronze.rough), color: 0x4a4438,
    metalness: 0.55, roughness: 0.5, clearcoat: 0.3,
  }));
  const doorFrameMat = track(new THREE.MeshStandardMaterial({ color: 0x2a2018, roughness: 0.5, metalness: 0.3 }));
  for (const sx of [-1, 1]) {
    // 门框
    const jamb = new THREE.Mesh(track(new THREE.BoxGeometry(0.3, 7.8, 0.3)), doorFrameMat);
    jamb.position.set(sx * 3.1, 3.9, -HALL_Z + 0.3);
    root.add(jamb);
    const lintel = new THREE.Mesh(track(new THREE.BoxGeometry(6.5, 0.4, 0.3)), doorFrameMat);
    lintel.position.set(0, 7.7, -HALL_Z + 0.3);
    root.add(lintel);
    // 门扇：从中缝向内微开
    const door = new THREE.Mesh(track(new THREE.BoxGeometry(2.9, 7.4, 0.14)), doorMat);
    door.position.set(sx * 1.5 + sx * 1.35, 3.7, -HALL_Z + 0.45);
    door.rotation.y = sx * 0.45;
    door.castShadow = true;
    root.add(door);
    // 门上兽面铺首： bronze 圆片 + 环
    const boss = new THREE.Mesh(track(new THREE.CylinderGeometry(0.16, 0.16, 0.05, 14)), bronzeMat);
    boss.rotation.x = Math.PI / 2;
    boss.position.set(sx * 2.55, 4.6, -HALL_Z + 0.75);
    root.add(boss);
    const ring = new THREE.Mesh(track(new THREE.TorusGeometry(0.14, 0.025, 8, 20)), bronzeMat);
    ring.position.set(sx * 2.55, 4.3, -HALL_Z + 0.8);
    root.add(ring);
  }
  // 门缝冷光：细一条
  const doorGlowMat = track(new THREE.MeshBasicMaterial({ color: 0x9fb8d8, transparent: true, opacity: 0.14, toneMapped: false }));
  const doorGlow = new THREE.Mesh(track(new THREE.PlaneGeometry(0.7, 5.8)), doorGlowMat);
  doorGlow.position.set(0, 3.2, -HALL_Z + 0.2);
  root.add(doorGlow);

  // ---------- 高窗与光柱 ----------
  const softDot = makeSoftDot();
  const winMat = track(new THREE.MeshStandardMaterial({ color: 0x1a2233, roughness: 0.4, emissive: 0x31405c, emissiveIntensity: 0.5 }));
  const shaftMat = track(new THREE.MeshBasicMaterial({
    map: softDot, transparent: true, opacity: 0.09, blending: THREE.AdditiveBlending,
    depthWrite: false, side: THREE.DoubleSide, color: 0xbfd2ec, toneMapped: false,
  }));
  const shafts: THREE.Mesh[] = [];
  for (const sx of [-1, 1]) {
    for (const wz of [-6, 2, 10]) {
      const win = new THREE.Mesh(track(new THREE.PlaneGeometry(1.5, 2.2)), winMat);
      win.position.set(sx * (HALL_X - 0.08), 7.6, wz);
      win.rotation.y = -sx * Math.PI / 2;
      root.add(win);
      // 窗棂
      for (let k = -1; k <= 1; k++) {
        const bar = new THREE.Mesh(track(new THREE.BoxGeometry(0.06, 2.2, 1.5)), darkMat);
        bar.position.set(sx * (HALL_X - 0.16), 7.6, wz + k * 0.5);
        root.add(bar);
      }
      // 斜落的光柱
      const shaft = new THREE.Mesh(track(new THREE.PlaneGeometry(1.6, 12)), shaftMat);
      shaft.position.set(sx * (HALL_X - 3.4), 4.4, wz);
      shaft.rotation.y = -sx * Math.PI / 2 + sx * 0.1;
      shaft.rotation.z = sx * 0.42;
      root.add(shaft);
      shafts.push(shaft);
    }
  }

  // ---------- 旌旗 ----------
  const bannerWords = ['秦', '德', '天'];
  const banners: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const bx = (i - 1) * 2.6;
    const mat = track(new THREE.MeshStandardMaterial({
      map: track(makeBanner(bannerWords[i], 220 + i)), roughness: 0.85,
      side: THREE.DoubleSide, transparent: true, opacity: 0.96,
    }));
    const b = new THREE.Mesh(track(new THREE.PlaneGeometry(0.95, 2.9, 6, 12)), mat);
    b.position.set(bx, 9.2, -6.5);
    root.add(b);
    const pole = new THREE.Mesh(track(new THREE.CylinderGeometry(0.02, 0.02, 0.5, 8)), goldMat);
    pole.position.set(bx, 10.8, -6.5);
    root.add(pole);
    banners.push(b);
  }

  // ---------- 青铜鼎 ----------
  const dingBody = track(new THREE.LatheGeometry([
    new THREE.Vector2(0.02, 0), new THREE.Vector2(0.42, 0.06), new THREE.Vector2(0.5, 0.3),
    new THREE.Vector2(0.52, 0.52), new THREE.Vector2(0.5, 0.56), new THREE.Vector2(0.46, 0.56),
    new THREE.Vector2(0.48, 0.34), new THREE.Vector2(0.4, 0.1), new THREE.Vector2(0.02, 0.05),
  ], 28));
  for (const sx of [-1, 1]) {
    const ding = new THREE.Group();
    ding.position.set(sx * 4.4, 1.5, -8.2);
    root.add(ding);
    const body = new THREE.Mesh(dingBody, bronzeMat);
    body.castShadow = true;
    ding.add(body);
    const legGeo = track(new THREE.CylinderGeometry(0.07, 0.05, 0.42, 10));
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * TAU + Math.PI / 6;
      const leg = new THREE.Mesh(legGeo, bronzeMat);
      leg.position.set(Math.cos(a) * 0.3, -0.18, Math.sin(a) * 0.3);
      ding.add(leg);
    }
    const earGeo = track(new THREE.TorusGeometry(0.1, 0.035, 8, 14, Math.PI));
    for (const ex of [-1, 1]) {
      const ear = new THREE.Mesh(earGeo, bronzeMat);
      ear.position.set(ex * 0.3, 0.6, 0);
      ding.add(ear);
    }
  }

  // ---------- 连枝灯 ----------
  const flames: THREE.Sprite[] = [];
  const flameLights: THREE.PointLight[] = [];
  for (const sx of [-1, 1]) {
    const lamp = new THREE.Group();
    lamp.position.set(sx * 3.9, 0, -4.5);
    root.add(lamp);
    const stand = new THREE.Mesh(track(new THREE.CylinderGeometry(0.16, 0.24, 0.24, 14)), bronzeMat);
    stand.position.y = 0.12;
    lamp.add(stand);
    const pole = new THREE.Mesh(track(new THREE.CylinderGeometry(0.035, 0.05, 2.2, 10)), bronzeMat);
    pole.position.y = 1.3;
    lamp.add(pole);
    for (let b = 0; b < 3; b++) {
      const a = (b / 3) * TAU + sx;
      const branch = new THREE.Mesh(track(new THREE.CylinderGeometry(0.02, 0.028, 0.7, 8)), bronzeMat);
      branch.position.set(Math.cos(a) * 0.28, 1.6 + b * 0.42, Math.sin(a) * 0.28);
      branch.rotation.z = Math.cos(a) * 0.9;
      branch.rotation.x = -Math.sin(a) * 0.9;
      lamp.add(branch);
      const flameMat = track(new THREE.SpriteMaterial({
        map: softDot, color: 0xffa040, transparent: true, opacity: 0.9, toneMapped: false,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      const flame = new THREE.Sprite(flameMat);
      flame.position.set(Math.cos(a) * 0.52, 1.95 + b * 0.42, Math.sin(a) * 0.52);
      flame.scale.setScalar(0.22);
      lamp.add(flame);
      flames.push(flame);
    }
    const light = new THREE.PointLight(0xff9a4a, 0.9, 7, 2);
    light.position.set(0, 2, 0);
    lamp.add(light);
    flameLights.push(light);
  }

  // ---------- 香炉与烟 ----------
  const censer = new THREE.Group();
  censer.position.set(2.5, 1.5, -9.4);
  root.add(censer);
  const censerBowl = new THREE.Mesh(track(new THREE.SphereGeometry(0.22, 18, 14, 0, TAU, Math.PI * 0.45, Math.PI * 0.55)), bronzeMat);
  censerBowl.position.y = 0.32;
  censer.add(censerBowl);
  const lid = new THREE.Mesh(track(new THREE.SphereGeometry(0.16, 14, 10, 0, TAU, 0, Math.PI * 0.5)), bronzeMat);
  lid.position.y = 0.44;
  censer.add(lid);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * TAU + 0.5;
    const leg = new THREE.Mesh(track(new THREE.CylinderGeometry(0.022, 0.018, 0.22, 8)), bronzeMat);
    leg.position.set(Math.cos(a) * 0.14, 0.11, Math.sin(a) * 0.14);
    censer.add(leg);
  }
  // 烟粒子
  const SMOKE_N = 46;
  const smokePos = new Float32Array(SMOKE_N * 3);
  const smokeSeed: number[] = [];
  for (let i = 0; i < SMOKE_N; i++) {
    smokeSeed.push(Math.random());
    smokePos[i * 3] = 2.5;
    smokePos[i * 3 + 1] = 1.6 + Math.random() * 3;
    smokePos[i * 3 + 2] = -9.4;
  }
  const smokeGeo = track(new THREE.BufferGeometry());
  smokeGeo.setAttribute('position', new THREE.BufferAttribute(smokePos, 3));
  const smokeMat = track(new THREE.PointsMaterial({
    map: softDot, size: 0.5, transparent: true, opacity: 0.13, color: 0xd8d4cc, depthWrite: false,
  }));
  const smoke = new THREE.Points(smokeGeo, smokeMat);
  root.add(smoke);

  // ---------- 浮尘 ----------
  const DUST_N = 130;
  const dustPos = new Float32Array(DUST_N * 3);
  const dustDrift: number[] = [];
  const dr = rng(230);
  for (let i = 0; i < DUST_N; i++) {
    dustPos[i * 3] = (dr() - 0.5) * HALL_X * 1.8;
    dustPos[i * 3 + 1] = 0.3 + dr() * 10;
    dustPos[i * 3 + 2] = (dr() - 0.5) * HALL_Z * 1.8;
    dustDrift.push(dr() * TAU);
  }
  const dustGeo = track(new THREE.BufferGeometry());
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = track(new THREE.PointsMaterial({
    map: softDot, size: 0.075, transparent: true, opacity: 0.4, color: 0xcfd8e8,
    blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
  }));
  const dust = new THREE.Points(dustGeo, dustMat);
  root.add(dust);

  // ---------- 接触阴影贴片 ----------
  const aoCanvas = document.createElement('canvas');
  aoCanvas.width = aoCanvas.height = 128;
  {
    const c = aoCanvas.getContext('2d');
    if (!c) throw new Error('canvas 2d 不可用');
    const g = c.createRadialGradient(64, 64, 8, 64, 64, 64);
    g.addColorStop(0, 'rgba(0,0,0,0.55)');
    g.addColorStop(0.6, 'rgba(0,0,0,0.22)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  }
  const aoTex = track(new THREE.CanvasTexture(aoCanvas));
  const addAO = (x: number, y: number, z: number, w: number, h: number, opacity: number) => {
    const mat = track(new THREE.MeshBasicMaterial({
      map: aoTex, transparent: true, opacity, depthWrite: false,
    }));
    const m = new THREE.Mesh(track(new THREE.PlaneGeometry(w, h)), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, z);
    root.add(m);
  };
  for (const cx of [-6.5, 6.5]) for (const cz of [-13, -4, 5, 14]) addAO(cx, 0.012, cz, 2.6, 2.6, 0.7);
  for (const sx of [-1, 1]) {
    addAO(sx * 4.4, 1.53, -8.2, 1.8, 1.8, 0.55);
    addAO(sx * 3.9, 0.012, -4.5, 1.4, 1.4, 0.55);
  }
  addAO(2.5, 1.53, -9.4, 1.0, 1.0, 0.5);

  // ---------- 更新 ----------
  const update = (dt: number, t: number): void => {
    // 旌旗轻风
    for (let i = 0; i < banners.length; i++) {
      banners[i].rotation.z = noise1(t * 0.9 + i * 2.4) * 0.06;
      banners[i].rotation.x = noise1(t * 0.7 + i) * 0.04;
    }
    // 灯焰
    for (let i = 0; i < flames.length; i++) {
      const f = 0.75 + noise1(t * 9 + i * 3.7) * 0.3;
      flames[i].scale.setScalar(0.18 + f * 0.1);
      flames[i].material.opacity = 0.62 + f * 0.3;
    }
    for (let i = 0; i < flameLights.length; i++) {
      flameLights[i].intensity = 0.72 + noise1(t * 7.3 + i * 5) * 0.28;
    }
    // 藻井星井明灭
    caissonMat.emissiveIntensity = 0.42 + Math.sin(t * 0.6) * 0.1;
    // 光柱微晃
    shaftMat.opacity = 0.07 + noise1(t * 0.5) * 0.025;
    // 烟升
    const posAttr = smokeGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < SMOKE_N; i++) {
      const s = smokeSeed[i];
      let y = posAttr.getY(i) + dt * (0.32 + s * 0.22);
      if (y > 6.2) y = 1.55;
      const life = (y - 1.55) / 4.7;
      posAttr.setY(i, y);
      posAttr.setX(i, 2.5 + noise1(t * 0.8 + s * 40) * 0.3 * life + s * 0.2 * life);
      posAttr.setZ(i, -9.4 + noise1(t * 0.6 + s * 77) * 0.3 * life);
    }
    posAttr.needsUpdate = true;
    // 浮尘缓漂
    const dAttr = dustGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < DUST_N; i++) {
      const ph = dustDrift[i];
      let y = dAttr.getY(i) - dt * 0.05;
      if (y < 0.1) y = 10.5;
      dAttr.setY(i, y);
      dAttr.setX(i, dAttr.getX(i) + Math.sin(t * 0.3 + ph) * dt * 0.05);
    }
    dAttr.needsUpdate = true;
    // 门缝光呼吸
    doorGlowMat.opacity = 0.17 + Math.sin(t * 0.8) * 0.04;
  };

  const dispose = () => { for (const d of disposables) d.dispose(); };

  return { root, daisTop: 1.5, rideCenter: { x: 0, y: 1.5, z: -10.5 }, update, dispose };
}
