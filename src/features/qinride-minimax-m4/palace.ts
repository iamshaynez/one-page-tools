/**
 * 《始皇帝的摇摇车》MiniMax M4 版 — 秦宫大殿
 *
 * 尚黑：黑漆大柱、朱红箍带描金；八根内柱夹出中轴，柱间正中悬着斗八藻井。
 * 三层台基、御道红毯、五扇屏风、两面「受命于天 / 既寿永昌」旌旗、
 * 青铜鼎与连枝灯、编钟与建鼓、直棂窗外的冷光——皇位的位置空着，摇摇车停在那里。
 */
import * as THREE from 'three';
import { DAIS_TIERS, HALL, PAL } from './config';
import { type LoftRing, lathe, loftPath, merge, paint, place, roundedBox, sphere, torus, tubePath } from './geometry';
import type { RideFrame } from './kinematics';
import type { Textures } from './textures';

export interface Palace {
  root: THREE.Group;
  /** 旌旗、编钟的微动；灯焰的闪烁 */
  update(time: number, ride: RideFrame): void;
  dispose(): void;
}

/** 各面 UV 按实际尺寸平铺的盒子 */
function tiledBox(w: number, h: number, d: number, tile: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.getAttribute('uv');
  for (let face = 0; face < 6; face++) {
    const su = (face < 2 ? d : w) / tile;
    const sv = (face === 2 || face === 3 ? d : h) / tile;
    for (let k = 0; k < 4; k++) {
      const i = face * 4 + k;
      uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
    }
  }
  return g;
}

/** 沿折线铺一条地毯（拐角处法线分明） */
function carpetGeometry(pts: readonly (readonly [number, number])[], width: number, tile: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let dist = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [z0, y0] = pts[i];
    const [z1, y1] = pts[i + 1];
    const len = Math.hypot(z1 - z0, y1 - y0);
    // 法线：朝上或朝前（+z）
    const ny = (z1 - z0) / len;
    const nz = -(y1 - y0) / len;
    const base = pos.length / 3;
    const v0 = dist / tile;
    const v1 = (dist + len) / tile;
    pos.push(-width / 2, y0, z0, width / 2, y0, z0, -width / 2, y1, z1, width / 2, y1, z1);
    for (let k = 0; k < 4; k++) nrm.push(0, Math.abs(ny), Math.abs(nz));
    uv.push(0, v0, 1, v0, 0, v1, 1, v1);
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    dist += len;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** 斗八藻井的四面坡：下口 (ax, az)、上口 (bx, bz)、高 h，贴图每面铺满 */
function frustum(ax: number, az: number, bx: number, bz: number, h: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let i = 0; i < 4; i++) {
    const [x0, z0] = corners[i];
    const [x1, z1] = corners[(i + 1) % 4];
    const base = pos.length / 3;
    pos.push(x0 * ax, 0, z0 * az, x1 * ax, 0, z1 * az, x1 * bx, h, z1 * bz, x0 * bx, h, z0 * bz);
    uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** 一朵斗拱：栌斗、泥道栱、华栱、令栱层层出跳 */
function bracketSet(): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  const block = (w: number, h: number, d: number, x: number, y: number, z: number, tone: string): void => {
    parts.push(paint(place(roundedBox(w, h, d, 0.022, 1), x, y, z), tone));
  };
  block(0.58, 0.3, 0.58, 0, 0.15, 0, '#3a120d');
  block(1.3, 0.2, 0.2, 0, 0.4, 0, '#7a2a1c');
  block(0.2, 0.2, 1.3, 0, 0.4, 0, '#8a3222');
  for (const [x, z] of [[-0.55, 0], [0.55, 0], [0, -0.55], [0, 0.55]]) block(0.26, 0.16, 0.26, x, 0.58, z, '#2a0e0a');
  block(1.9, 0.2, 0.2, 0, 0.76, 0, '#7a2a1c');
  block(0.2, 0.2, 1.9, 0, 0.76, 0, '#8a3222');
  for (const [x, z] of [[-0.85, 0], [0.85, 0], [0, -0.85], [0, 0.85]]) block(0.26, 0.16, 0.26, x, 0.94, z, '#2a0e0a');
  block(2.5, 0.2, 0.22, 0, 1.12, 0, '#6a2418');
  block(0.22, 0.2, 2.5, 0, 1.12, 0, '#6a2418');
  return parts;
}

export function buildPalace(tex: Textures): Palace {
  const trash: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(o: T): T => {
    trash.push(o);
    return o;
  };
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], shadow = false, receive = true): THREE.Mesh => {
    const m = new THREE.Mesh(keep(geo), mat);
    m.castShadow = shadow;
    m.receiveShadow = receive;
    return m;
  };
  const std = (set: { map: THREE.Texture; orm?: THREE.Texture; normal?: THREE.Texture }, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial =>
    keep(new THREE.MeshStandardMaterial({
      map: set.map, roughnessMap: set.orm, metalnessMap: set.orm, normalMap: set.normal, roughness: 1, metalness: set.orm ? 1 : 0, ...extra,
    }));

  const root = new THREE.Group();
  root.name = 'palace';
  const top = HALL.daisTop;
  const depth = HALL.frontZ - HALL.backZ;
  const midZ = (HALL.frontZ + HALL.backZ) / 2;

  const mFloor = std(tex.floor, { envMapIntensity: 0.7 });
  const mStone = std(tex.dais);
  const mColumn = std(tex.column);
  const mWood = std(tex.wood, { vertexColors: true });
  const mBeam = std(tex.beam);
  const mWall = std(tex.wall);
  const mPanel = keep(new THREE.MeshStandardMaterial({ map: tex.coffer, roughness: 0.75 }));
  const mMural = keep(new THREE.MeshStandardMaterial({ map: tex.mural, roughness: 0.92 }));
  const mScreen = keep(new THREE.MeshStandardMaterial({ map: tex.screen, roughness: 0.34 }));
  const mCaisson = keep(new THREE.MeshStandardMaterial({ map: tex.caisson, roughness: 0.6, side: THREE.DoubleSide }));
  const mBronze = std(tex.bronze);
  const mCarpet = std(tex.carpet);
  const mGold = keep(new THREE.MeshStandardMaterial({ color: PAL.gold, roughness: 0.36, metalness: 1 }));
  const mLacquer = keep(new THREE.MeshStandardMaterial({ color: PAL.lacquerBlack, roughness: 0.3 }));
  const mRed = keep(new THREE.MeshStandardMaterial({ color: PAL.lacquerRed, roughness: 0.4 }));
  const mDark = keep(new THREE.MeshStandardMaterial({ color: '#1a0d0a', roughness: 0.7 }));
  const mWindow = keep(new THREE.MeshBasicMaterial({ color: new THREE.Color('#8fa8d8').multiplyScalar(1.5) }));
  const mLantern = keep(new THREE.MeshStandardMaterial({ color: '#a8241a', emissive: '#ff5a22', emissiveIntensity: 1.25, roughness: 0.8 }));
  const mFlame = keep(new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffb45a').multiplyScalar(2.6) }));
  const mDrumSkin = keep(new THREE.MeshStandardMaterial({ color: '#cdb48a', roughness: 0.8 }));
  const mDoor = keep(new THREE.MeshBasicMaterial({ color: new THREE.Color('#6f86a8').multiplyScalar(0.55) }));

  // -------------------------------------------------------------------------
  // 地面
  // -------------------------------------------------------------------------
  const floorGeo = new THREE.PlaneGeometry(HALL.halfX * 2, depth);
  floorGeo.rotateX(-Math.PI / 2);
  floorGeo.translate(0, 0, midZ);
  {
    const uv = floorGeo.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (HALL.halfX * 2 / 2.8), uv.getY(i) * (depth / 2.8));
  }
  root.add(mesh(floorGeo, mFloor));

  // -------------------------------------------------------------------------
  // 三层台基 + 御道红毯
  // -------------------------------------------------------------------------
  for (const t of DAIS_TIERS) {
    const w = t.hx * 2;
    const d = t.hz * 2;
    const h = t.y1 - t.y0;
    const side = tiledBox(w, h, d, 0.64);
    const cap = new THREE.PlaneGeometry(w, d);
    cap.rotateX(-Math.PI / 2);
    cap.translate(0, t.y1 + 0.001, 0);
    const uv = cap.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w / 2.2), uv.getY(i) * (d / 2.2));
    root.add(mesh(side, mStone), mesh(cap, mFloor));
  }
  const t3 = DAIS_TIERS[2];
  const t2 = DAIS_TIERS[1];
  const t1 = DAIS_TIERS[0];
  const carpet = mesh(
    carpetGeometry(
      [
        [t1.hz + 1.5, 0.006], [t1.hz + 0.01, 0.006], [t1.hz + 0.01, t1.y1 + 0.006], [t2.hz + 0.01, t2.y1 + 0.006],
        [t2.hz + 0.01, t2.y1 + 0.006], [t3.hz + 0.01, t3.y1 + 0.006], [t3.hz + 0.01, t3.y1 + 0.006], [1.42, top + 0.006],
      ],
      2.3,
      2.3,
    ),
    mCarpet,
  );
  root.add(carpet);

  // -------------------------------------------------------------------------
  // 柱、枋、斗拱、平棊、藻井
  // -------------------------------------------------------------------------
  const colProfile: [number, number][] = [];
  for (let i = 0; i <= 12; i++) {
    const k = i / 12;
    colProfile.push([HALL.colR * (1 - 0.09 * k * k), 0.55 + (HALL.colH - 0.55) * k]);
  }
  const shafts: THREE.BufferGeometry[] = [];
  const bases: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    for (const z of HALL.colZ) {
      const x = sx * HALL.colX;
      shafts.push(place(lathe(colProfile, 40), x, 0, z));
      bases.push(place(tiledBox(1.5, 0.26, 1.5, 1.2), x, 0.13, z));
      bases.push(place(lathe([[0.74, 0.26], [0.76, 0.36], [0.68, 0.5], [0.56, 0.56]], 40), x, 0, z));
    }
  }
  root.add(mesh(merge(shafts), mColumn, true), mesh(merge(bases), mStone));

  const beams: THREE.BufferGeometry[] = [];
  const yBeam = HALL.colH + 0.225;
  for (const sx of [-1, 1]) {
    beams.push(place(tiledBox(0.46, 0.45, HALL.frontZ - HALL.backZ - 1.2, 2), sx * HALL.colX, yBeam, midZ));
  }
  for (const z of HALL.colZ) beams.push(place(tiledBox(HALL.colX * 2, 0.45, 0.46, 2), 0, yBeam, z));
  root.add(mesh(merge(beams), mBeam));

  const brackets: THREE.BufferGeometry[] = [];
  const yBr = HALL.colH + 0.45;
  const addBracket = (x: number, z: number): void => {
    for (const g of bracketSet()) brackets.push(place(g, x, yBr, z));
  };
  for (const sx of [-1, 1]) {
    for (const z of HALL.colZ) addBracket(sx * HALL.colX, z);
    for (let i = 0; i < HALL.colZ.length - 1; i++) addBracket(sx * HALL.colX, (HALL.colZ[i] + HALL.colZ[i + 1]) / 2);
    for (const z of HALL.colZ) {
      // 藻井所在的柱间不排补间铺作
      if (z === HALL.colZ[1] || z === HALL.colZ[2]) addBracket(sx * 3.9, z);
      else {
        addBracket(sx * 3.9, z);
        addBracket(0, z);
      }
    }
  }
  root.add(mesh(merge(brackets), mWood));

  // 平棊：格栅 + 面板
  const yRib = yBr + 1.24;
  const ribs: THREE.BufferGeometry[] = [];
  const panels: THREE.BufferGeometry[] = [];
  const well = 2.2; // 藻井半宽（x）
  const wellZ = (HALL.colZ[1] + HALL.colZ[2]) / 2; // 藻井中心：御座正上方
  const wellDz = (HALL.colZ[2] - HALL.colZ[1]) / 2; // 藻井半深（z）
  const ribX = [-HALL.colX, -well, well, HALL.colX];
  const ribZ = [HALL.backZ + 0.6, -5.6, HALL.colZ[1], HALL.colZ[2], 6.4, HALL.frontZ - 0.6];
  for (const x of ribX) ribs.push(place(roundedBox(0.2, 0.2, depth - 1.2, 0.02, 1), x, yRib, midZ));
  for (const z of ribZ) ribs.push(place(roundedBox(HALL.colX * 2, 0.2, 0.2, 0.02, 1), 0, yRib, z));
  for (let i = 0; i < ribX.length - 1; i++) {
    for (let j = 0; j < ribZ.length - 1; j++) {
      const x0 = ribX[i];
      const x1 = ribX[i + 1];
      const z0 = ribZ[j];
      const z1 = ribZ[j + 1];
      const inWell = x0 >= -well && x1 <= well && z0 >= HALL.colZ[1] - 0.01 && z1 <= HALL.colZ[2] + 0.01;
      if (inWell) continue;
      // 一格再分四小格
      for (let a = 0; a < 2; a++) {
        for (let b = 0; b < 2; b++) {
          const pw = (x1 - x0) / 2;
          const pd = (z1 - z0) / 2;
          const px = x0 + pw * (a + 0.5);
          const pz = z0 + pd * (b + 0.5);
          const g = new THREE.PlaneGeometry(pw - 0.16, pd - 0.16);
          g.rotateX(Math.PI / 2);
          g.translate(px, yRib + 0.1, pz);
          panels.push(g);
          ribs.push(place(roundedBox(0.08, 0.12, pd, 0.01, 1), x0 + pw * (a + 1), yRib + 0.02, pz));
          ribs.push(place(roundedBox(pw, 0.12, 0.08, 0.01, 1), px, yRib + 0.02, z0 + pd * (b + 1)));
        }
      }
    }
  }
  root.add(mesh(merge(ribs), mDark), mesh(merge(panels), mPanel, false, false));

  // 斗八藻井：四面坡 + 明镜
  const wellGeo = frustum(well, wellDz, 0.95, 1.5, 1.9);
  wellGeo.translate(0, yRib + 0.12, wellZ);
  root.add(mesh(wellGeo, mCaisson, false, false));
  const mirror = new THREE.PlaneGeometry(1.9, 3.0);
  mirror.rotateX(Math.PI / 2);
  {
    const uv = mirror.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.34 + uv.getX(i) * 0.32, 0.34 + uv.getY(i) * 0.32);
  }
  mirror.translate(0, yRib + 2.02, wellZ);
  root.add(mesh(mirror, mCaisson, false, false));

  // -------------------------------------------------------------------------
  // 墙、壁画、直棂窗
  // -------------------------------------------------------------------------
  const wallH = yRib + 0.3;
  const backWall = new THREE.PlaneGeometry(HALL.halfX * 2, wallH);
  {
    const uv = backWall.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i));
  }
  backWall.translate(0, wallH / 2, HALL.backZ);
  root.add(mesh(backWall, mWall));
  const mural = new THREE.PlaneGeometry(16.8, 7.4);
  mural.translate(0, 3.9, HALL.backZ + 0.06);
  root.add(mesh(mural, mMural, false, false));

  const sideWalls: THREE.BufferGeometry[] = [];
  const windows: THREE.BufferGeometry[] = [];
  const bars: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    const g = new THREE.PlaneGeometry(depth, wallH);
    g.rotateY(-sx * Math.PI / 2);
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 3, uv.getY(i));
    g.translate(sx * HALL.halfX, wallH / 2, midZ);
    sideWalls.push(g);
    for (const wz of [-5.6, 0.4, 6.4]) {
      const w = new THREE.PlaneGeometry(2.6, 3.4);
      w.rotateY(-sx * Math.PI / 2);
      w.translate(sx * (HALL.halfX - 0.03), 3.5, wz);
      windows.push(w);
      for (let k = 0; k < 15; k++) {
        bars.push(place(roundedBox(0.1, 3.5, 0.055, 0.012, 1), sx * (HALL.halfX - 0.1), 3.5, wz - 1.26 + k * 0.18));
      }
      for (const by of [1.75, 3.5, 5.25]) bars.push(place(roundedBox(0.12, 0.1, 2.7, 0.012, 1), sx * (HALL.halfX - 0.11), by, wz));
    }
  }
  const frontWall = new THREE.PlaneGeometry(HALL.halfX * 2, wallH);
  frontWall.rotateY(Math.PI);
  {
    const uv = frontWall.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i));
  }
  frontWall.translate(0, wallH / 2, HALL.frontZ);
  sideWalls.push(frontWall);
  const door = new THREE.PlaneGeometry(4.2, 6.2);
  door.rotateY(Math.PI);
  door.translate(0, 3.1, HALL.frontZ - 0.05);
  root.add(mesh(merge(sideWalls), mWall), mesh(merge(windows), mWindow, false, false), mesh(merge(bars), mDark), mesh(door, mDoor, false, false));

  // -------------------------------------------------------------------------
  // 屏风（御座之后）
  // -------------------------------------------------------------------------
  const screen = new THREE.Group();
  screen.position.set(0, top, -2.2);
  const panelW = 1.1;
  const panelH = 3.3;
  const screenParts: THREE.BufferGeometry[] = [];
  const frameParts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 5; k++) {
    const ang = (k % 2 === 0 ? 1 : -1) * 0.17;
    const px = (k - 2) * panelW * Math.cos(0.17);
    const pz = (k % 2 === 0 ? 1 : -1) * panelW * Math.sin(0.17) * 0.5 - 0.1;
    const g = new THREE.PlaneGeometry(panelW, panelH);
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setX(i, (k + uv.getX(i)) / 5);
    g.rotateY(ang);
    g.translate(px, panelH / 2 + 0.14, pz + 0.035);
    screenParts.push(g);
    frameParts.push(place(roundedBox(panelW + 0.02, panelH + 0.04, 0.06, 0.012, 1), px, panelH / 2 + 0.14, pz, 0, ang, 0));
    frameParts.push(place(roundedBox(0.16, 0.14, 0.5, 0.02, 1), px, 0.07, pz, 0, ang, 0));
  }
  screen.add(mesh(merge(screenParts), mScreen, true), mesh(merge(frameParts), mRed, true));
  root.add(screen);

  // -------------------------------------------------------------------------
  // 旌旗
  // -------------------------------------------------------------------------
  const banners: THREE.Mesh[] = [];
  const poleParts: THREE.BufferGeometry[] = [];
  const goldParts: THREE.BufferGeometry[] = [];
  const tasselParts: THREE.BufferGeometry[] = [];
  for (const [sx, idx] of [[-1, 0], [1, 1]] as const) {
    const px = sx * 3.55;
    const pz = -1.85;
    poleParts.push(place(new THREE.CylinderGeometry(0.032, 0.04, 4.3, 12), px, top + 2.15, pz));
    poleParts.push(place(new THREE.CylinderGeometry(0.016, 0.016, 0.95, 8), px - sx * 0.4, top + 3.96, pz, 0, 0, Math.PI / 2));
    goldParts.push(place(sphere(0.07, 16, 12), px, top + 4.34, pz));
    goldParts.push(place(new THREE.ConeGeometry(0.035, 0.2, 10), px, top + 4.5, pz));
    tasselParts.push(place(new THREE.ConeGeometry(0.06, 0.42, 12), px, top + 3.98, pz));
    const b = mesh(
      new THREE.PlaneGeometry(0.8, 2.55, 6, 18),
      keep(new THREE.MeshStandardMaterial({ map: tex.banners[idx], roughness: 0.86, side: THREE.DoubleSide })),
      true,
    );
    // 旗面微微鼓起
    const pos = b.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) pos.setZ(i, 0.05 * Math.sin(pos.getX(i) * 5.5) + 0.03 * Math.sin(pos.getY(i) * 2.2));
    b.geometry.computeVertexNormals();
    b.geometry.translate(0, -1.275, 0);
    b.position.set(px - sx * 0.42, top + 3.94, pz);
    root.add(b);
    banners.push(b);
  }
  root.add(mesh(merge(poleParts), mRed, true), mesh(merge(goldParts), mGold), mesh(merge(tasselParts), mLantern));

  // -------------------------------------------------------------------------
  // 青铜器：鼎、连枝灯、编钟、建鼓
  // -------------------------------------------------------------------------
  const ding = (): THREE.BufferGeometry => {
    const parts: THREE.BufferGeometry[] = [
      lathe([[0.02, 0.36], [0.3, 0.37], [0.4, 0.45], [0.44, 0.6], [0.45, 0.74], [0.475, 0.76], [0.44, 0.785], [0.41, 0.76], [0.4, 0.62], [0.36, 0.48], [0.26, 0.42], [0.02, 0.41]], 40),
    ];
    for (let i = 0; i < 3; i++) {
      const a = i * 2.094 + 0.5;
      parts.push(place(lathe([[0.05, 0], [0.066, 0.1], [0.086, 0.3], [0.1, 0.42]], 14), Math.sin(a) * 0.3, 0, Math.cos(a) * 0.3));
    }
    for (const s of [-1, 1]) parts.push(place(torus(0.09, 0.022, 8, 16, Math.PI), s * 0.445, 0.775, 0, 0, Math.PI / 2, 0));
    return merge(parts);
  };
  const dingGeo = keep(ding());
  for (const sx of [-1, 1]) {
    const d = new THREE.Mesh(dingGeo, mBronze);
    d.position.set(sx * 3.05, top, 2.3);
    d.rotation.y = sx * 0.5;
    d.castShadow = true;
    d.receiveShadow = true;
    root.add(d);
  }

  const flames: THREE.BufferGeometry[] = [];
  const lampLights: THREE.PointLight[] = [];
  for (const sx of [-1, 1]) {
    const base = new THREE.Vector3(sx * 3.45, top, -0.5);
    const parts: THREE.BufferGeometry[] = [
      lathe([[0.21, 0], [0.23, 0.03], [0.13, 0.08], [0.05, 0.14], [0.036, 0.3], [0.03, 1.72], [0.05, 1.78], [0.012, 1.84]], 20),
    ];
    for (let tier = 0; tier < 3; tier++) {
      const y = 0.78 + tier * 0.38;
      const reach = 0.36 - tier * 0.07;
      for (let k = 0; k < 3; k++) {
        const a = k * 2.094 + tier * 1.05;
        const dx = Math.sin(a);
        const dz = Math.cos(a);
        parts.push(tubePath(
          [new THREE.Vector3(0, y - 0.05, 0), new THREE.Vector3(dx * reach * 0.5, y + 0.03, dz * reach * 0.5), new THREE.Vector3(dx * reach, y + 0.09, dz * reach)],
          0.012, 6, 12,
        ));
        parts.push(place(lathe([[0.01, 0], [0.055, 0.012], [0.062, 0.032], [0.046, 0.032]], 14), dx * reach, y + 0.09, dz * reach));
        flames.push(place(new THREE.ConeGeometry(0.022, 0.07, 8), base.x + dx * reach, base.y + y + 0.15, base.z + dz * reach));
      }
    }
    const t = mesh(merge(parts), mBronze, true);
    t.position.copy(base);
    root.add(t);
    const l = new THREE.PointLight('#ff9a4a', 5, 9, 2);
    l.position.set(base.x, base.y + 1.5, base.z);
    root.add(l);
    lampLights.push(l);
  }
  root.add(mesh(merge(flames), mFlame, false, false));

  // 编钟（殿左）与建鼓（殿右）
  const rack: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    rack.push(place(roundedBox(0.14, 2.1, 0.14, 0.02, 1), s * 1.55, 1.05, 0));
    rack.push(place(roundedBox(0.5, 0.1, 0.7, 0.02, 1), s * 1.55, 0.05, 0));
  }
  rack.push(place(roundedBox(3.4, 0.12, 0.16, 0.02, 1), 0, 2.02, 0));
  rack.push(place(roundedBox(3.4, 0.12, 0.16, 0.02, 1), 0, 1.18, 0));
  const rackGroup = new THREE.Group();
  rackGroup.position.set(-8.3, 0, -6.6);
  rackGroup.rotation.y = 0.62;
  rackGroup.add(mesh(merge(rack), mRed, true));
  const bellGeo = keep(lathe([[0.02, -0.42], [0.1, -0.4], [0.125, -0.3], [0.13, -0.15], [0.11, -0.03], [0.06, 0], [0.012, 0.012]], 20));
  bellGeo.scale(1, 1, 0.72);
  const bellCount = 13;
  const bells = keep(new THREE.InstancedMesh(bellGeo, mBronze, bellCount));
  bells.castShadow = true;
  rackGroup.add(bells);
  const bellPos: THREE.Vector3[] = [];
  for (let i = 0; i < bellCount; i++) {
    const upper = i < 8;
    const k = upper ? i : i - 8;
    const n = upper ? 8 : 5;
    bellPos.push(new THREE.Vector3(-1.3 + (k / (n - 1)) * 2.6, upper ? 1.93 : 1.09, 0));
  }
  root.add(rackGroup);

  const drum = new THREE.Group();
  drum.position.set(8.3, 0, -6.6);
  drum.rotation.y = -0.62;
  const drumBody = mesh(
    place(lathe([[0.01, -0.34], [0.44, -0.34], [0.52, -0.17], [0.54, 0], [0.52, 0.17], [0.44, 0.34], [0.01, 0.34]], 36), 0, 1.55, 0, 0, 0, Math.PI / 2),
    mRed,
    true,
  );
  const drumSkins = mesh(
    merge([place(new THREE.CircleGeometry(0.44, 32), 0.345, 1.55, 0, 0, Math.PI / 2, 0), place(new THREE.CircleGeometry(0.44, 32), -0.345, 1.55, 0, 0, -Math.PI / 2, 0)]),
    mDrumSkin,
  );
  const stand = mesh(
    merge([
      place(roundedBox(0.12, 2.3, 0.12, 0.02, 1), 0, 1.15, -0.62),
      place(roundedBox(0.12, 2.3, 0.12, 0.02, 1), 0, 1.15, 0.62),
      place(roundedBox(0.16, 0.14, 1.7, 0.02, 1), 0, 2.25, 0),
      place(roundedBox(1.3, 0.12, 1.7, 0.02, 1), 0, 0.06, 0),
    ]),
    mRed,
    true,
  );
  drum.add(drumBody, drumSkins, stand);
  root.add(drum);

  // -------------------------------------------------------------------------
  // 宫灯
  // -------------------------------------------------------------------------
  const lanterns: THREE.BufferGeometry[] = [];
  const lanternTrim: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    for (const z of HALL.colZ) {
      const x = sx * 4.5;
      const y = 4.55;
      lanterns.push(place(lathe([[0.04, -0.27], [0.14, -0.25], [0.21, -0.13], [0.23, 0], [0.21, 0.13], [0.14, 0.25], [0.04, 0.27]], 20), x, y, z));
      lanternTrim.push(place(new THREE.CylinderGeometry(0.008, 0.008, yBeam - y - 0.3, 6), x, (yBeam + y + 0.3) / 2, z));
      lanternTrim.push(place(new THREE.CylinderGeometry(0.07, 0.09, 0.07, 12), x, y + 0.3, z));
      lanternTrim.push(place(new THREE.CylinderGeometry(0.09, 0.07, 0.07, 12), x, y - 0.3, z));
      lanternTrim.push(place(new THREE.ConeGeometry(0.04, 0.36, 10), x, y - 0.52, z));
    }
  }
  root.add(mesh(merge(lanterns), mLantern, false, false), mesh(merge(lanternTrim), mGold, false, false));

  // -------------------------------------------------------------------------
  // 每帧
  // -------------------------------------------------------------------------
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const one = new THREE.Vector3(1, 1, 1);
  const p = new THREE.Vector3();

  const update = (time: number, ride: RideFrame): void => {
    // 旌旗：殿里的穿堂风 + 摇摇车传上来的震动
    for (let i = 0; i < banners.length; i++) {
      banners[i].rotation.x = 0.035 * Math.sin(time * 0.7 + i * 2.1) + 0.02 * Math.sin(time * 1.9 + i) + ride.omega * 0.012;
      banners[i].rotation.z = 0.02 * Math.sin(time * 0.53 + i * 1.3);
    }
    // 编钟：微微一颤
    for (let i = 0; i < bellCount; i++) {
      const upper = i < 8;
      const k = upper ? i : i - 8;
      const s = 1.25 - 0.5 * (k / (upper ? 7 : 4));
      const sw = 0.05 * Math.sin(time * 1.7 + i * 0.9) * (0.3 + ride.run) + ride.omega * 0.02;
      e.set(sw, 0, 0.02 * Math.sin(time * 1.1 + i));
      q.setFromEuler(e);
      m4.compose(p.copy(bellPos[i]), q, one);
      bells.setMatrixAt(i, m4);
    }
    bells.instanceMatrix.needsUpdate = true;
    // 灯焰
    for (let i = 0; i < lampLights.length; i++) {
      lampLights[i].intensity = 4.6 + 0.7 * Math.sin(time * 9.1 + i * 3) + 0.5 * Math.sin(time * 23.7 + i);
    }
  };

  return {
    root,
    update,
    dispose() {
      for (const o of trash) o.dispose();
    },
  };
}
