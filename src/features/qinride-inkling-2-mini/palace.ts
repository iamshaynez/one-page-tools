/**
 * 秦宫大殿：玄黑地砖、金线大理石台、八柱金身、斗拱藻井、
 * 受命于天的旌旗、编钟、青铜连枝灯、吊灯与飘尘。全程序化建模。
 */
import * as THREE from 'three';
import { tileTexture, bannerTexture, carpetTexture, woodTexture, bronzeTexture, goldTexture, velvetTexture, dustSprite, sealTexture, jadeTexture } from './textures';

export interface PalaceHandles {
  lanterns: THREE.Group[];
  bells: THREE.Group[];
  dust: THREE.Points;
  banners: THREE.Group[];
  branchLamps: THREE.PointLight[];
  candleLights: THREE.PointLight[];
}

export function buildPalace(scene: THREE.Scene): PalaceHandles {
  const handles: PalaceHandles = { lanterns: [], bells: [], dust: null as unknown as THREE.Points, banners: [], branchLamps: [], candleLights: [] };

  const tileTex = tileTexture();
  const goldTex = goldTexture();
  const woodTex = woodTexture();
  const bronzeTex = bronzeTexture();
  const velvetTex = velvetTexture();

  const goldMat = new THREE.MeshStandardMaterial({ map: goldTex, metalness: 0.9, roughness: 0.32, envMapIntensity: 1.4 });
  const marbleMat = new THREE.MeshStandardMaterial({ color: 0x22242e, metalness: 0.25, roughness: 0.42, envMapIntensity: 0.7 });
  const lacquerRed = new THREE.MeshStandardMaterial({ color: 0x5c1a16, metalness: 0.18, roughness: 0.5, envMapIntensity: 0.8 });
  const darkWood = new THREE.MeshStandardMaterial({ map: woodTex, metalness: 0.1, roughness: 0.55, envMapIntensity: 0.55 });
  const bronze = new THREE.MeshStandardMaterial({ map: bronzeTex, metalness: 0.85, roughness: 0.45, envMapIntensity: 1.1 });
  const velvet = new THREE.MeshStandardMaterial({ map: velvetTex, roughness: 0.92, metalness: 0, envMapIntensity: 0.35 });
  const bannerMat = new THREE.MeshStandardMaterial({ map: bannerTexture('受命于天'), roughness: 0.85, side: THREE.DoubleSide, envMapIntensity: 0.35 });
  const bannerMat2 = new THREE.MeshStandardMaterial({ map: bannerTexture('既寿永昌'), roughness: 0.85, side: THREE.DoubleSide, envMapIntensity: 0.35 });

  // —— 地面：玄黑金线地砖 ——
  const floor = new THREE.Mesh(new THREE.CircleGeometry(17, 48), new THREE.MeshStandardMaterial({ map: tileTex, metalness: 0.35, roughness: 0.32, envMapIntensity: 0.9 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const ring = new THREE.Mesh(new THREE.TorusGeometry(3.15, 0.055, 12, 72), goldMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.025;
  scene.add(ring);

  // —— 地毯：从台前铺到殿下 ——
  const carpet = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 4.6), new THREE.MeshStandardMaterial({ map: carpetTexture(), roughness: 0.9, envMapIntensity: 0.3 }));
  carpet.rotation.x = -Math.PI / 2;
  carpet.position.set(0, 0.012, 3.35);
  carpet.receiveShadow = true;
  scene.add(carpet);

  // —— 双层金砖台基 ——
  const dais1 = new THREE.Mesh(new THREE.CylinderGeometry(2.45, 2.62, 0.26, 8), marbleMat);
  dais1.position.y = 0.13;
  dais1.receiveShadow = true;
  dais1.castShadow = true;
  scene.add(dais1);
  const dais1Trim = new THREE.Mesh(new THREE.TorusGeometry(2.52, 0.05, 10, 8), goldMat);
  dais1Trim.rotation.x = Math.PI / 2;
  dais1Trim.position.y = 0.26;
  scene.add(dais1Trim);

  const dais2 = new THREE.Mesh(new THREE.CylinderGeometry(1.95, 2.1, 0.22, 8), new THREE.MeshStandardMaterial({ color: 0x2a2c38, metalness: 0.3, roughness: 0.38, envMapIntensity: 0.85 }));
  dais2.position.y = 0.37;
  dais2.receiveShadow = true;
  dais2.castShadow = true;
  scene.add(dais2);
  const dais2Trim = new THREE.Mesh(new THREE.TorusGeometry(2.0, 0.045, 10, 8), goldMat);
  dais2Trim.rotation.x = Math.PI / 2;
  dais2Trim.position.y = 0.48;
  scene.add(dais2Trim);

  // 台面刻的皇位凹位：一圈浅凹 + 宝玺 —— 皇位的痕迹被摇摇车占据
  const seatMark = new THREE.Mesh(new THREE.CircleGeometry(1.05, 32), new THREE.MeshStandardMaterial({ color: 0x191b24, roughness: 0.5, metalness: 0.3 }));
  seatMark.rotation.x = -Math.PI / 2;
  seatMark.position.y = 0.482;
  scene.add(seatMark);

  // —— 皇位（空的）：背板 + 宝顶 ——
  const throne = new THREE.Group();
  throne.position.set(0, 0.48, -1.55);
  const postGeo = new THREE.BoxGeometry(0.16, 2.35, 0.2);
  const postL = new THREE.Mesh(postGeo, darkWood);
  postL.position.set(-0.72, 1.17, 0);
  const postR = postL.clone();
  postR.position.x = 0.72;
  const postCapGeo = new THREE.SphereGeometry(0.14, 16, 12);
  const postCapL = new THREE.Mesh(postCapGeo, goldMat);
  postCapL.position.set(-0.72, 2.38, 0);
  const postCapR = postCapL.clone();
  postCapR.position.x = 0.72;
  const crest = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.3, 0.34), lacquerRed);
  crest.position.set(0, 2.28, 0);
  const crestTrim = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.06, 0.38), goldMat);
  crestTrim.position.set(0, 2.14, 0);
  const crestTrim2 = crestTrim.clone();
  crestTrim2.position.y = 2.42;
  const crestCrest = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), goldMat);
  crestCrest.position.set(0, 2.52, 0);
  const backPanel = new THREE.Mesh(new THREE.BoxGeometry(1.36, 1.78, 0.14), new THREE.MeshStandardMaterial({ map: velvetTexture(), roughness: 0.9, envMapIntensity: 0.4 }));
  backPanel.position.set(0, 1.32, 0);
  const panelTrim = new THREE.Mesh(new THREE.BoxGeometry(1.46, 1.9, 0.06), goldMat);
  panelTrim.position.set(0, 1.32, -0.05);
  // 椅面没有了：一块破了的折旧椅垫斜放在台边
  const brokenCushion = new THREE.Mesh(new THREE.SphereGeometry(0.3, 24, 16), velvet);
  brokenCushion.scale.set(1.25, 0.4, 0.95);
  brokenCushion.position.set(1.62, 0.6, -1.02);
  brokenCushion.rotation.set(0.1, 0.5, 0.28);
  brokenCushion.castShadow = true;
  throne.add(postL, postR, postCapL, postCapR, crest, crestTrim, crestTrim2, crestCrest, backPanel, panelTrim);
  for (const m of throne.children) m.castShadow = true;
  scene.add(throne);
  scene.add(brokenCushion);

  // —— 八柱金身 ——
  const pillarGeo = new THREE.CylinderGeometry(0.34, 0.4, 3.7, 8);
  const plinthGeo = new THREE.BoxGeometry(0.95, 0.36, 0.95);
  const capitalGeo = new THREE.BoxGeometry(0.82, 0.3, 0.82);
  const bandGeo = new THREE.TorusGeometry(0.4, 0.06, 10, 8);
  const pillars = new THREE.Group();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const r = 6.6;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const plinth = new THREE.Mesh(plinthGeo, marbleMat);
    plinth.position.set(x, 0.18, z);
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    const shaft = new THREE.Mesh(pillarGeo, new THREE.MeshStandardMaterial({ color: 0x3a1c18, metalness: 0.3, roughness: 0.42, envMapIntensity: 0.7 }));
    shaft.position.set(x, 2.2, z);
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    const band = new THREE.Mesh(bandGeo, goldMat);
    band.rotation.x = Math.PI / 2;
    band.position.set(x, 0.62, z);
    const band2 = band.clone();
    band2.position.y = 3.75;
    const cap = new THREE.Mesh(capitalGeo, marbleMat);
    cap.position.set(x, 4.28, z);
    cap.castShadow = true;
    pillars.add(plinth, shaft, band, band2, cap);
  }
  scene.add(pillars);

  // —— 天花：斗拱藻井 + 横梁 ——
  const ceiling = new THREE.Group();
  const slab = new THREE.Mesh(new THREE.CylinderGeometry(8.4, 8.4, 0.3, 8), new THREE.MeshStandardMaterial({ color: 0x14141d, roughness: 0.85, metalness: 0.2 }));
  slab.position.y = 6.6;
  ceiling.add(slab);
  // 藻井：中心凹形 + 金饰格
  const coffer = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.3, 0.42, 8), darkWood);
  coffer.position.y = 6.36;
  ceiling.add(coffer);
  const cofferRing = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.09, 12, 8), goldMat);
  cofferRing.rotation.x = Math.PI / 2;
  cofferRing.position.y = 6.18;
  ceiling.add(cofferRing);
  const cofferRing2 = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.06, 10, 8), goldMat);
  cofferRing2.rotation.x = Math.PI / 2;
  cofferRing2.position.y = 6.2;
  ceiling.add(cofferRing2);
  const cofferJewel = new THREE.Mesh(new THREE.OctahedronGeometry(0.3, 0), goldMat);
  cofferJewel.position.y = 6.2;
  ceiling.add(cofferJewel);
  // 横梁
  const beamMat = darkWood;
  for (const [w, d, x, z] of [[17.4, 0.42, 0, -4.2], [17.4, 0.42, 0, 4.2], [0.42, 8.4, -5.6, 0], [0.42, 8.4, 5.6, 0]] as const) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(w, 0.44, d), beamMat);
    beam.position.set(x, 6.0, z);
    ceiling.add(beam);
  }
  scene.add(ceiling);

  // —— 旌旗 ——
  const mkBanner = (mat: THREE.MeshStandardMaterial, x: number, y: number, z: number, ry: number) => {
    const g = new THREE.Group();
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.1, 10), goldMat);
    rod.rotation.z = Math.PI / 2;
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 2.5, 1, 8), mat);
    flag.position.set(0, -1.35, 0);
    flag.castShadow = true;
    g.add(rod, flag);
    g.position.set(x, y, z);
    g.rotation.y = ry;
    g.userData.flag = flag;
    handles.banners.push(g);
    scene.add(g);
    return g;
  };
  mkBanner(bannerMat, -2.35, 5.5, -3.55, 0.14);
  mkBanner(bannerMat2, 2.35, 5.5, -3.55, -0.14);
  mkBanner(bannerMat, -5.9, 5.0, 1.4, Math.PI / 2 - 0.12);
  mkBanner(bannerMat2, 5.9, 5.0, 1.4, -Math.PI / 2 + 0.12);

  // —— 编钟 ——
  const bellRack = new THREE.Group();
  bellRack.position.set(-4.55, 0, -2.3);
  const rackUprightGeo = new THREE.BoxGeometry(0.14, 2.5, 0.14);
  const ru1 = new THREE.Mesh(rackUprightGeo, darkWood);
  ru1.position.set(-0.9, 1.25, 0);
  const ru2 = ru1.clone();
  ru2.position.x = 0.9;
  const crossBar = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.05, 10), goldMat);
  crossBar.rotation.z = Math.PI / 2;
  crossBar.position.y = 2.42;
  bellRack.add(ru1, ru2, crossBar);
  for (let i = 0; i < 5; i++) {
    const bell = new THREE.Group();
    const size = 0.34 - i * 0.045;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(size * 0.42, size, size * 1.7, 18, 1, false), bronze);
    body.position.y = -0.62;
    body.castShadow = true;
    const lip = new THREE.Mesh(new THREE.TorusGeometry(size * 0.97, size * 0.1, 10, 24), bronze);
    lip.rotation.x = Math.PI / 2;
    lip.position.y = -0.62 - size * 0.85;
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(size * 0.14, size * 0.14, size * 0.55, 8), goldMat);
    handle.position.y = -0.18;
    bell.add(body, lip, handle);
    bell.position.set(-0.72 + i * 0.36, 2.42, 0);
    bell.userData.phase = Math.random() * Math.PI * 2;
    handles.bells.push(bell);
    bellRack.add(bell);
  }
  for (const m of bellRack.children) if (m instanceof THREE.Mesh) m.castShadow = true;
  scene.add(bellRack);

  // —— 青铜连枝灯（柱上两盏） ——
  const mkBranchLamp = (x: number, z: number, flip: number) => {
    const g = new THREE.Group();
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0.5, 0.06),
      new THREE.Vector3(0, 1.05, 0.24),
      new THREE.Vector3(0.05, 1.5, 0.4),
    ]);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.055, 8), bronze);
    g.add(tube);
    for (const t of [0.55, 1.0] as const) {
      const p = curve.getPoint(t);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.3, 8), bronze);
      arm.position.set(p.x + 0.16 * flip, p.y + 0.12, p.z);
      arm.rotation.z = -0.6 * flip;
      const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.065, 0.2, 10), new THREE.MeshStandardMaterial({ color: 0xf5e6c8, emissive: 0xff9a3c, emissiveIntensity: 2.4, roughness: 0.6 }));
      candle.position.set(p.x + 0.3 * flip, p.y + 0.26, p.z);
      const holder = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.06, 12), bronze);
      holder.position.set(p.x + 0.3 * flip, p.y + 0.14, p.z);
      g.add(arm, candle, holder);
      const light = new THREE.PointLight(0xffa050, 5.5, 4.5, 2);
      light.position.set(p.x + 0.3 * flip, p.y + 0.34, p.z);
      handles.candleLights.push(light);
      g.add(light);
    }
    g.position.set(x, 2.6, z);
    g.rotation.y = flip > 0 ? -Math.PI / 2 + 0.5 : Math.PI / 2 - 0.5;
    scene.add(g);
  };
  mkBranchLamp(3.4, -3.4, 1);
  mkBranchLamp(-3.4, -3.4, -1);

  // —— 吊灯 ——
  const mkLantern = (x: number, z: number) => {
    const g = new THREE.Group();
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.5, 6), new THREE.MeshStandardMaterial({ color: 0x241a12, roughness: 0.8 }));
    cord.position.y = 0.75;
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.34, 24, 18), new THREE.MeshStandardMaterial({ color: 0xc22a20, emissive: 0xff6a30, emissiveIntensity: 1.9, roughness: 0.5 }));
    body.scale.set(1, 1.22, 1);
    const capTop = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.12, 12), goldMat);
    capTop.position.y = 0.46;
    const capBot = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.14, 0.1, 12), goldMat);
    capBot.position.y = -0.47;
    const fringe = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.22, 6), goldMat);
    fringe.position.y = -0.62;
    const light = new THREE.PointLight(0xff8f3a, 9, 9, 2);
    light.position.y = 0.05;
    g.add(cord, body, capTop, capBot, fringe, light);
    g.position.set(x, 5.0, z);
    handles.lanterns.push(g);
    scene.add(g);
    return g;
  };
  mkLantern(-1.7, -1.5);
  mkLantern(1.7, -1.5);

  // —— 尘埃 ——
  const dustCount = 240;
  const dustPos = new Float32Array(dustCount * 3);
  const dustSeed = new Float32Array(dustCount);
  for (let i = 0; i < dustCount; i++) {
    dustPos[i * 3] = (Math.random() - 0.5) * 13;
    dustPos[i * 3 + 1] = 0.4 + Math.random() * 4.6;
    dustPos[i * 3 + 2] = (Math.random() - 0.5) * 13;
    dustSeed[i] = Math.random() * 100;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({
    map: dustSprite(),
    size: 0.075,
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    color: 0xffd9a0,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.userData.seed = dustSeed;
  handles.dust = dust;
  scene.add(dust);

  // —— 宝玺铭牌（台前）——
  const seal = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.4), new THREE.MeshStandardMaterial({ map: sealTexture(), roughness: 0.6, metalness: 0.2 }));
  seal.position.set(0, 0.06, 1.85);
  seal.rotation.x = -Math.PI / 2 + 0.4;
  scene.add(seal);

  // —— 青玉坠饰点缀 ——
  const jade = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), new THREE.MeshStandardMaterial({ map: jadeTexture(), roughness: 0.3, metalness: 0.1, emissive: 0x1d6a4e, emissiveIntensity: 0.35, envMapIntensity: 1.2 }));
  jade.position.set(1.95, 0.56, -1.02);
  jade.castShadow = true;
  scene.add(jade);

  return handles;
}

export function updatePalace(handles: PalaceHandles, elapsed: number, dt: number): void {
  for (const l of handles.lanterns) {
    l.rotation.z = Math.sin(elapsed * 0.55 + l.position.x) * 0.045;
    l.rotation.x = Math.sin(elapsed * 0.42 + l.position.z) * 0.03;
  }
  for (const b of handles.bells) {
    b.rotation.z = Math.sin(elapsed * 0.9 + b.userData.phase) * 0.05;
  }
  for (const g of handles.banners) {
    const flag = g.userData.flag as THREE.Mesh;
    if (!g.userData.baseX) {
      const pos = flag.geometry.attributes.position as THREE.BufferAttribute;
      g.userData.baseX = new Float32Array(pos.count);
      for (let i = 0; i < pos.count; i++) g.userData.baseX[i] = pos.getX(i);
    }
    const pos = flag.geometry.attributes.position as THREE.BufferAttribute;
    const base = g.userData.baseX as Float32Array;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const sway = Math.sin(elapsed * 1.1 + y * 2.1 + g.position.x) * 0.075 * (0.55 - y * 0.32);
      pos.setX(i, base[i] + sway);
    }
    pos.needsUpdate = true;
  }
  // 尘埃漂移
  const pos = handles.dust.geometry.attributes.position as THREE.BufferAttribute;
  const seed = handles.dust.userData.seed as Float32Array;
  for (let i = 0; i < pos.count; i++) {
    const s = seed[i];
    pos.setY(i, pos.getY(i) + Math.sin(elapsed * 0.35 + s) * dt * 0.09 + dt * 0.012);
    pos.setX(i, pos.getX(i) + Math.sin(elapsed * 0.22 + s * 1.7) * dt * 0.06);
    if (pos.getY(i) > 5.2) pos.setY(i, 0.4);
  }
  pos.needsUpdate = true;
}
