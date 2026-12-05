import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { DampedSpring } from './kinematics.ts';
import type { RideKinematics, TextureBundle } from './types.ts';

export const DAIS_TOP_Y = 0.554;

export interface KiddieRideRig {
  group: THREE.Group;
  pivotGroup: THREE.Group;
  seatAnchor: THREE.Object3D;
  leftGripMarker: THREE.Object3D;
  rightGripMarker: THREE.Object3D;
  handlebarAxisMarker: THREE.Object3D;
  triggerCoinDrop(): void;
  update(
    dt: number,
    time: number,
    rideKin: RideKinematics,
    isRunning: boolean,
    intensity: number
  ): void;
}

function createPlasticMaterial(
  colorHex: number,
  textures: TextureBundle,
  roughness = 0.34,
  clearcoat = 0.82
): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: colorHex,
    normalMap: textures.plasticWearMasks.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: textures.plasticWearMasks.roughnessMap,
    roughness,
    metalness: 0.02,
    clearcoat,
    clearcoatRoughness: 0.36,
    clearcoatRoughnessMap: textures.plasticWearMasks.clearcoatRoughnessMap,
    envMapIntensity: 1.15,
  });
}

function createRibbedHornGeometry(side: 1 | -1): THREE.BufferGeometry {
  // Compact curved Pleasant Goat C-horn hugging upper side of head without intruding behind z=+0.34
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(side * 0.11, 0.16, 0.04),
    new THREE.Vector3(side * 0.19, 0.21, 0.00),
    new THREE.Vector3(side * 0.23, 0.17, -0.07),
    new THREE.Vector3(side * 0.21, 0.09, -0.09),
    new THREE.Vector3(side * 0.17, 0.06, -0.05),
  ]);
  const radialSegs = 12;
  const tubSegs = 36;
  const geo = new THREE.TubeGeometry(curve, tubSegs, 0.036, radialSegs, false);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const ringVerts = radialSegs + 1;

  for (let s = 0; s <= tubSegs; s++) {
    const t = s / tubSegs;
    const center = curve.getPointAt(t);
    // Taper to tip + classic spiral sheep-horn annular ribs
    const taper = (1 - t * 0.72) * (1 + 0.16 * Math.sin(t * Math.PI * 14));
    for (let r = 0; r < ringVerts; r++) {
      const idx = s * ringVerts + r;
      const dx = pos.getX(idx) - center.x;
      const dy = pos.getY(idx) - center.y;
      const dz = pos.getZ(idx) - center.z;
      pos.setXYZ(idx, center.x + dx * taper, center.y + dy * taper, center.z + dz * taper);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

function createHelicalSpringGeometry(
  radius: number,
  height: number,
  turns: number,
  wireRadius: number
): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  const steps = turns * 18;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = t * turns * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, t * height, Math.sin(a) * radius));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, steps, wireRadius, 8, false);
}

function createSeamlessGoatChassisGeometry(): THREE.BufferGeometry {
  // Single continuous C2 fiberglass sheep torso -> plump chest -> smooth neck shell
  // Eliminates any neck seam or front-chest pinhole.
  const spine = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.15, -0.46),
    new THREE.Vector3(0, 0.12, -0.14),
    new THREE.Vector3(0, 0.13, 0.18),
    new THREE.Vector3(0, 0.22, 0.36),
    new THREE.Vector3(0, 0.42, 0.44),
    new THREE.Vector3(0, 0.65, 0.50),
  ]);

  const segU = 36;
  const segV = 44;
  const cols = segU + 1;
  const rows = segV + 1;
  const pos = new Float32Array(cols * rows * 3);
  const uvs = new Float32Array(cols * rows * 2);
  const indices: number[] = [];

  const right = new THREE.Vector3(1, 0, 0);
  const up = new THREE.Vector3();
  const tan = new THREE.Vector3();

  for (let j = 0; j < rows; j++) {
    const v = j / segV; // 0 = rear rump (-0.46), 1 = neck top inside head (+0.65)
    const center = spine.getPointAt(v);
    spine.getTangentAt(v, tan).normalize();
    up.crossVectors(tan, right).normalize();

    // Smooth closure at rear rump (first 8% of v)
    const rumpCap = v < 0.08 ? Math.sin((v / 0.08) * Math.PI * 0.5) : 1.0;
    // Neck taper across chest -> neck (v > 0.56)
    const neckT = Math.max(0, Math.min(1, (v - 0.56) / 0.44));
    const neckSmooth = neckT * neckT * (3 - 2 * neckT);
    // Gentle saddle waist dip around v ~ 0.26..0.46
    const saddleDip = Math.exp(-Math.pow((v - 0.33) / 0.14, 2));

    const rx = (0.195 * (1 - 0.27 * neckSmooth) * (1 - 0.07 * saddleDip)) * rumpCap;
    const ry = (0.215 * (1 - 0.30 * neckSmooth)) * rumpCap;

    for (let i = 0; i < cols; i++) {
      const u = i === segU ? 1.0 : i / segU;
      const a = u * Math.PI * 2;
      const sinA = Math.sin(a);
      const cosA = Math.cos(a);

      // Gentle saddle dip on upper torso spine
      let localY = cosA * ry;
      if (cosA > 0) {
        localY -= 0.025 * saddleDip * cosA * (1 - neckSmooth);
      }
      // Slight belly flatten on underside before neck bend
      if (localY < -0.17 && neckSmooth < 0.3) {
        localY = -0.17 + (localY + 0.17) * 0.35;
      }

      const px = center.x + sinA * rx;
      const py = center.y + up.y * localY;
      const pz = center.z + up.z * localY;

      const idx = (j * cols + i) * 3;
      pos[idx] = px;
      pos[idx + 1] = py;
      pos[idx + 2] = pz;

      const uvIdx = (j * cols + i) * 2;
      uvs[uvIdx] = u;
      uvs[uvIdx + 1] = v;
    }
  }

  for (let j = 0; j < segV; j++) {
    for (let i = 0; i < segU; i++) {
      const a = j * cols + i;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function createKiddieRide(textures: TextureBundle): KiddieRideRig {
  const group = new THREE.Group();
  group.name = 'PleasantGoatRide';
  group.position.set(0, DAIS_TOP_Y, 0);

  // Materials
  const whitePlasticMat = new THREE.MeshPhysicalMaterial({
    map: textures.weatheredPlastic.map,
    normalMap: textures.weatheredPlastic.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: textures.weatheredPlastic.roughnessMap,
    roughness: 0.38,
    metalness: 0.02,
    clearcoat: 0.85,
    clearcoatRoughness: 0.35,
    clearcoatRoughnessMap: textures.weatheredPlastic.clearcoatRoughnessMap,
    envMapIntensity: 1.2,
  });

  const yellowBaseMat = createPlasticMaterial(0xe3a82b, textures, 0.44, 0.65);
  const blueTrimMat = createPlasticMaterial(0x2884d8, textures, 0.36, 0.82);
  const pinkPlasticMat = createPlasticMaterial(0xef8cb0, textures, 0.34, 0.82);
  const hornPlasticMat = createPlasticMaterial(0xeddcb5, textures, 0.42, 0.72);
  const redGripMat = createPlasticMaterial(0xd42c2c, textures, 0.48, 0.55);

  const peelingChromeMat = new THREE.MeshPhysicalMaterial({
    color: 0xc9cfd4,
    roughnessMap: textures.plasticWearMasks.roughnessMap,
    roughness: 0.28,
    metalness: 0.86,
    clearcoat: 0.6,
    clearcoatRoughness: 0.3,
    envMapIntensity: 1.4,
  });

  const rustySteelMat = new THREE.MeshStandardMaterial({
    color: 0x57483d,
    roughness: 0.78,
    metalness: 0.65,
  });

  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x1a1b1f,
    roughness: 0.88,
    metalness: 0.04,
  });

  // =========================================================================
  // 1. MECHANICAL BASE HOUSING + COIN BOX + SPRING/CRANK + POWER STRIP
  // =========================================================================
  const baseGroup = new THREE.Group();
  group.add(baseGroup);

  const baseBox = new THREE.Mesh(
    new RoundedBoxGeometry(0.86, 0.22, 1.28, 4, 0.05),
    yellowBaseMat
  );
  baseBox.position.set(0, 0.115, 0.0);
  baseBox.castShadow = true;
  baseBox.receiveShadow = true;
  baseGroup.add(baseBox);

  const bumperRim = new THREE.Mesh(
    new RoundedBoxGeometry(0.90, 0.055, 1.32, 3, 0.025),
    blueTrimMat
  );
  bumperRim.position.set(0, 0.032, 0.0);
  bumperRim.castShadow = true;
  bumperRim.receiveShadow = true;
  baseGroup.add(bumperRim);

  // Recessed central mechanical bay plate
  const mechWell = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.26, 0.04, 24),
    rustySteelMat
  );
  mechWell.position.set(0, 0.23, 0);
  baseGroup.add(mechWell);

  // Visible Eccentric Crank Linkage & Motor Housing
  const crankGroup = new THREE.Group();
  crankGroup.position.set(-0.15, 0.26, -0.06);
  baseGroup.add(crankGroup);

  const motorBody = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.14, 16), rustySteelMat);
  motorBody.rotation.z = Math.PI * 0.5;
  motorBody.position.set(0.06, -0.01, 0);
  crankGroup.add(motorBody);

  const crankWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.024, 20), rustySteelMat);
  crankWheel.rotation.z = Math.PI * 0.5;
  crankGroup.add(crankWheel);

  const crankPin = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.04, 10), peelingChromeMat);
  crankPin.rotation.z = Math.PI * 0.5;
  crankPin.position.set(-0.02, 0.048, 0);
  crankWheel.add(crankPin);

  const conRod = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.24, 0.024), peelingChromeMat);
  conRod.geometry.translate(0, 0.12, 0);
  crankGroup.add(conRod);

  // Coin Acceptor Box mounted prominently on +X side
  const coinBoxGroup = new THREE.Group();
  coinBoxGroup.position.set(0.42, 0.24, 0.16);
  coinBoxGroup.rotation.y = 0.06;
  baseGroup.add(coinBoxGroup);

  const coinHousing = new THREE.Mesh(
    new RoundedBoxGeometry(0.14, 0.28, 0.20, 3, 0.018),
    redGripMat
  );
  coinHousing.castShadow = true;
  coinBoxGroup.add(coinHousing);

  // Front-right weathered coin label plate
  const labelPlate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.17, 0.24),
    new THREE.MeshStandardMaterial({
      map: textures.coinLabel,
      roughness: 0.42,
      metalness: 0.35,
    })
  );
  labelPlate.position.set(0.072, 0, 0);
  labelPlate.rotation.y = Math.PI * 0.5;
  coinBoxGroup.add(labelPlate);

  // Glowing coin slot bezel on top-front of coin box
  const slotBezel = new THREE.Mesh(
    new THREE.BoxGeometry(0.048, 0.056, 0.024),
    new THREE.MeshStandardMaterial({
      color: 0xff3b2f,
      emissive: 0xff2a1e,
      emissiveIntensity: 1.6,
      roughness: 0.3,
    })
  );
  slotBezel.position.set(0.04, 0.12, 0.045);
  slotBezel.rotation.x = -0.35;
  coinBoxGroup.add(slotBezel);

  const slotSlit = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.032, 0.028), rubberMat);
  slotSlit.position.set(0.04, 0.122, 0.048);
  slotSlit.rotation.x = -0.35;
  coinBoxGroup.add(slotSlit);

  // Animated Drop-In 1-Yuan Coin Mesh
  const coinMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.022, 0.004, 20),
    new THREE.MeshStandardMaterial({ color: 0xe2e5ea, metalness: 0.94, roughness: 0.18 })
  );
  coinMesh.rotation.z = Math.PI * 0.5;
  coinMesh.visible = false;
  coinBoxGroup.add(coinMesh);

  // Ribbed Black Rubber Dust Bellows (connecting base to pivotGroup)
  const bellowsGroup = new THREE.Group();
  bellowsGroup.position.set(0, 0.24, 0);
  baseGroup.add(bellowsGroup);
  const bellowsRings: THREE.Mesh[] = [];
  for (let r = 0; r < 5; r++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.028, 10, 22), rubberMat);
    ring.rotation.x = Math.PI * 0.5;
    ring.position.y = r * 0.048;
    bellowsGroup.add(ring);
    bellowsRings.push(ring);
  }

  // Visible Helical Steel Coil Spring beside bellows
  const springGroup = new THREE.Group();
  springGroup.position.set(0.13, 0.23, 0.12);
  baseGroup.add(springGroup);
  const springMesh = new THREE.Mesh(
    createHelicalSpringGeometry(0.056, 0.24, 6, 0.011),
    rustySteelMat
  );
  springMesh.castShadow = true;
  springGroup.add(springMesh);

  // Dusty Black Power Cord snaking down the carved Qin steps to a cheap power strip on floor
  const cordCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.32, 0.04, -0.56),
    new THREE.Vector3(0.86, 0.016, -0.15),
    new THREE.Vector3(1.22, 0.016, 0.62),
    new THREE.Vector3(1.48, 0.010, 1.24),
    new THREE.Vector3(1.56, -0.182, 1.44),
    new THREE.Vector3(1.62, -0.182, 1.72),
    new THREE.Vector3(1.68, -0.362, 1.88),
    new THREE.Vector3(1.74, -0.362, 2.16),
    new THREE.Vector3(1.79, -0.542, 2.34),
    new THREE.Vector3(1.82, -0.542, 2.58),
  ]);
  const powerCord = new THREE.Mesh(
    new THREE.TubeGeometry(cordCurve, 64, 0.011, 8, false),
    rubberMat
  );
  powerCord.castShadow = true;
  baseGroup.add(powerCord);

  // Cheap Yellowing White Power Strip (插线板) on obsidian stone floor
  const stripGroup = new THREE.Group();
  stripGroup.position.set(1.84, -0.535, 2.72);
  stripGroup.rotation.y = -0.38;
  baseGroup.add(stripGroup);

  const stripBody = new THREE.Mesh(
    new RoundedBoxGeometry(0.12, 0.036, 0.30, 3, 0.008),
    hornPlasticMat
  );
  stripBody.castShadow = true;
  stripGroup.add(stripBody);

  for (let s = 0; s < 3; s++) {
    const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.008, 16), rubberMat);
    socket.position.set(0, 0.017, -0.075 + s * 0.07);
    stripGroup.add(socket);
  }
  const insertedPlug = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.020, 0.032, 14), rubberMat);
  insertedPlug.position.set(0, 0.032, -0.075);
  stripGroup.add(insertedPlug);

  const stripSwitch = new THREE.Mesh(
    new THREE.BoxGeometry(0.022, 0.012, 0.030),
    new THREE.MeshStandardMaterial({
      color: 0xff2b1e,
      emissive: 0xff2218,
      emissiveIntensity: 3.4,
      roughness: 0.25,
    })
  );
  stripSwitch.position.set(0, 0.019, 0.115);
  stripGroup.add(stripSwitch);

  const stripLight = new THREE.PointLight(0xff2c1a, 0.22, 0.85, 2);
  stripLight.position.set(0, 0.06, 0.115);
  stripGroup.add(stripLight);

  // =========================================================================
  // 2. ROCKING PLEASANT GOAT CHASSIS (pivotGroup)
  // =========================================================================
  const pivotGroup = new THREE.Group();
  pivotGroup.position.set(0, 0.48, 0);
  group.add(pivotGroup);

  // Seat Anchor & Handlebar Markers
  const seatAnchor = new THREE.Object3D();
  seatAnchor.position.set(0, 0.35, -0.08);
  pivotGroup.add(seatAnchor);

  const leftGripMarker = new THREE.Object3D();
  leftGripMarker.position.set(0.22, 0.67, 0.30);
  pivotGroup.add(leftGripMarker);

  const rightGripMarker = new THREE.Object3D();
  rightGripMarker.position.set(-0.22, 0.67, 0.30);
  pivotGroup.add(rightGripMarker);

  const handlebarAxisMarker = new THREE.Object3D();
  handlebarAxisMarker.position.set(1, 0, 0);
  pivotGroup.add(handlebarAxisMarker);

  // Main Seamless Sculpted Plastic Goat Torso -> Chest -> Neck Shell
  const chassisBody = new THREE.Mesh(createSeamlessGoatChassisGeometry(), whitePlasticMat);
  chassisBody.castShadow = true;
  chassisBody.receiveShadow = true;
  pivotGroup.add(chassisBody);

  // Dark underside mechanical mounting plate sealing spring/bellows attachment
  const underMount = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.14, 0.04, 20), rustySteelMat);
  underMount.position.set(0, -0.095, 0);
  pivotGroup.add(underMount);

  // Recessed Contoured Saddle Pad
  const saddlePad = new THREE.Mesh(
    new RoundedBoxGeometry(0.32, 0.065, 0.38, 4, 0.03),
    blueTrimMat
  );
  saddlePad.position.set(0, 0.315, -0.08);
  saddlePad.castShadow = true;
  saddlePad.receiveShadow = true;
  pivotGroup.add(saddlePad);

  const saddleCushion = new THREE.Mesh(
    new RoundedBoxGeometry(0.26, 0.04, 0.30, 3, 0.018),
    pinkPlasticMat
  );
  saddleCushion.position.set(0, 0.334, -0.08);
  pivotGroup.add(saddleCushion);

  // Fluffy Scalloped Tail Backrest
  const tailOffsets: Array<[number, number, number, number]> = [
    [0, 0.40, -0.45, 0.11],
    [-0.075, 0.37, -0.43, 0.085],
    [0.075, 0.37, -0.43, 0.085],
    [0, 0.48, -0.42, 0.088],
    [0, 0.31, -0.46, 0.08],
  ];
  for (const [tx, ty, tz, tr] of tailOffsets) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(tr, 16, 14), whitePlasticMat);
    puff.position.set(tx, ty, tz);
    puff.castShadow = true;
    pivotGroup.add(puff);
  }

  // Widened Scuffed Footrest Ledges at (+-0.315, -0.15, +0.16) cleanly outside wheel brackets
  const scuffTreadMat = new THREE.MeshStandardMaterial({
    color: 0x1c1d22,
    roughnessMap: textures.plasticWearMasks.roughnessMap,
    roughness: 0.88,
    metalness: 0.04,
  });
  for (const s of [-1, 1]) {
    const bracket = new THREE.Mesh(
      new RoundedBoxGeometry(0.22, 0.058, 0.24, 3, 0.016),
      blueTrimMat
    );
    bracket.position.set(s * 0.28, -0.18, 0.16);
    bracket.castShadow = true;
    bracket.receiveShadow = true;
    pivotGroup.add(bracket);

    const rubberPad = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.014, 0.22), scuffTreadMat);
    rubberPad.position.set(s * 0.315, -0.15, 0.16);
    rubberPad.receiveShadow = true;
    pivotGroup.add(rubberPad);
  }

  // Molded Fake Side Wheel Blisters tucked cleanly under lower chassis (clear of boots)
  for (const sx of [-1, 1]) {
    for (const sz of [-0.25, 0.21]) {
      const wheelBlister = new THREE.Mesh(
        new THREE.CylinderGeometry(0.086, 0.094, 0.044, 22),
        blueTrimMat
      );
      wheelBlister.rotation.z = Math.PI * 0.5;
      wheelBlister.position.set(sx * 0.172, -0.095, sz);
      wheelBlister.castShadow = true;
      pivotGroup.add(wheelBlister);

      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.050, 16), yellowBaseMat);
      hub.rotation.z = Math.PI * 0.5;
      hub.position.set(sx * 0.176, -0.095, sz);
      pivotGroup.add(hub);
    }
  }

  // Peeling 2000s Side Decal Panels (快乐童年 · 喜羊羊) positioned clearly on visible flank
  const decalMat = new THREE.MeshPhysicalMaterial({
    map: textures.sideDecal,
    roughness: 0.42,
    clearcoat: 0.45,
    clearcoatRoughness: 0.42,
  });
  for (const sx of [-1, 1]) {
    const decalGeo = new THREE.PlaneGeometry(0.46, 0.20, 10, 4);
    const dPos = decalGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < dPos.count; i++) {
      const lx = dPos.getX(i);
      const ly = dPos.getY(i);
      let lz = -0.018 * (lx * lx * 4 + ly * ly * 6);
      if (lx > 0.16 && ly > 0.04) {
        lz += 0.015 * ((lx - 0.16) / 0.07) * ((ly - 0.04) / 0.06);
      }
      dPos.setZ(i, lz);
    }
    decalGeo.computeVertexNormals();
    const decal = new THREE.Mesh(decalGeo, decalMat);
    decal.position.set(sx * 0.196, 0.11, -0.17);
    decal.rotation.y = sx * Math.PI * 0.5;
    pivotGroup.add(decal);
  }

  // Blue-White Striped Neck Collar Ribbon + Dangling Golden Bell (aligned orthogonally to seamless neck tangent)
  const collarQuat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(0, 0.43, 0.14).normalize()
  );
  const collarRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.148, 0.021, 12, 28),
    blueTrimMat
  );
  collarRing.position.set(0, 0.43, 0.44);
  collarRing.quaternion.copy(collarQuat);
  pivotGroup.add(collarRing);

  const whiteStripe = new THREE.Mesh(
    new THREE.TorusGeometry(0.151, 0.008, 8, 28),
    whitePlasticMat
  );
  whiteStripe.position.set(0, 0.434, 0.441);
  whiteStripe.quaternion.copy(collarQuat);
  pivotGroup.add(whiteStripe);

  // Dangling Golden Bell (小铃铛) resting snugly at collar front
  const bellPivot = new THREE.Group();
  bellPivot.position.set(0, 0.39, 0.56);
  pivotGroup.add(bellPivot);

  const bellGoldMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4c842,
    roughness: 0.22,
    metalness: 0.78,
    clearcoat: 0.85,
  });
  const bellBody = new THREE.Mesh(new THREE.SphereGeometry(0.052, 20, 16), bellGoldMat);
  bellBody.position.set(0, -0.055, 0.01);
  bellBody.castShadow = true;
  bellPivot.add(bellBody);

  const bellSlot = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.011, 0.025), rubberMat);
  bellSlot.position.set(0, -0.088, 0.036);
  bellPivot.add(bellSlot);

  // =========================================================================
  // 3. DASHBOARD CONSOLE & PEELING-CHROME HANDLEBARS
  // =========================================================================
  const dashGroup = new THREE.Group();
  dashGroup.position.set(0, 0.53, 0.29);
  dashGroup.rotation.x = -0.52;
  pivotGroup.add(dashGroup);

  const dashBody = new THREE.Mesh(
    new RoundedBoxGeometry(0.32, 0.14, 0.10, 3, 0.022),
    blueTrimMat
  );
  dashBody.castShadow = true;
  dashGroup.add(dashBody);

  const lcdScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.26, 0.115),
    new THREE.MeshStandardMaterial({
      map: textures.dashboardLcd,
      emissiveMap: textures.dashboardLcd,
      emissive: 0xffffff,
      emissiveIntensity: 0.95,
      roughness: 0.24,
    })
  );
  lcdScreen.position.set(0, 0, -0.051);
  lcdScreen.rotation.y = Math.PI; // faces backward (-Z) toward Emperor & camera
  dashGroup.add(lcdScreen);

  // 3 Glowing Arcade Buttons on dashboard top edge
  const arcadeColors = [0xff3b30, 0xffcc00, 0x34c759];
  const arcadeButtons: THREE.Mesh[] = [];
  for (let b = 0; b < 3; b++) {
    const btnMat = new THREE.MeshStandardMaterial({
      color: arcadeColors[b],
      emissive: arcadeColors[b],
      emissiveIntensity: 1.6,
      roughness: 0.22,
    });
    const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.024, 16), btnMat);
    btn.position.set((b - 1) * 0.085, 0.072, 0);
    dashGroup.add(btn);
    arcadeButtons.push(btn);
  }

  // Handlebar Stem & Crossbar with Red Grip Sleeves at (+-0.22, 0.67, 0.30)
  const hbStem = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.021, 0.16, 14), peelingChromeMat);
  hbStem.position.set(0, 0.59, 0.30);
  hbStem.castShadow = true;
  pivotGroup.add(hbStem);

  const hbCrossCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.27, 0.67, 0.30),
    new THREE.Vector3(-0.15, 0.675, 0.33),
    new THREE.Vector3(0, 0.665, 0.31),
    new THREE.Vector3(0.15, 0.675, 0.33),
    new THREE.Vector3(0.27, 0.67, 0.30),
  ]);
  const hbBar = new THREE.Mesh(new THREE.TubeGeometry(hbCrossCurve, 28, 0.015, 12, false), peelingChromeMat);
  hbBar.castShadow = true;
  pivotGroup.add(hbBar);

  for (const s of [-1, 1]) {
    const gripSleeve = new THREE.Mesh(
      new THREE.CylinderGeometry(0.021, 0.021, 0.12, 16),
      redGripMat
    );
    gripSleeve.rotation.z = Math.PI * 0.5;
    gripSleeve.position.set(s * 0.22, 0.67, 0.30);
    gripSleeve.castShadow = true;
    pivotGroup.add(gripSleeve);
  }

  // =========================================================================
  // 4. ICONIC PLEASANT GOAT (喜羊羊) HEAD
  // =========================================================================
  const goatHeadGroup = new THREE.Group();
  goatHeadGroup.position.set(0, 0.70, 0.52);
  pivotGroup.add(goatHeadGroup);

  const headSphere = new THREE.Mesh(new THREE.SphereGeometry(0.22, 32, 24), whitePlasticMat);
  headSphere.scale.set(1.06, 0.96, 1.0);
  headSphere.castShadow = true;
  headSphere.receiveShadow = true;
  goatHeadGroup.add(headSphere);

  // Fluffy Scalloped Wool Tuft (卷卷头毛)
  const tuftSpecs: Array<[number, number, number, number]> = [
    [0, 0.21, 0.06, 0.095],
    [-0.085, 0.19, 0.03, 0.075],
    [0.085, 0.19, 0.03, 0.075],
    [-0.045, 0.23, -0.02, 0.078],
    [0.045, 0.23, -0.02, 0.078],
  ];
  for (const [fx, fy, fz, fr] of tuftSpecs) {
    const tuft = new THREE.Mesh(new THREE.SphereGeometry(fr, 18, 14), whitePlasticMat);
    tuft.position.set(fx, fy, fz);
    tuft.castShadow = true;
    goatHeadGroup.add(tuft);
  }

  // Ribbed Curved Sheep Horns & Cute Drooping Pink-Lined Ears
  for (const s of [-1, 1] as const) {
    const horn = new THREE.Mesh(createRibbedHornGeometry(s), hornPlasticMat);
    horn.castShadow = true;
    goatHeadGroup.add(horn);

    const earGroup = new THREE.Group();
    earGroup.position.set(s * 0.225, 0.015, -0.01);
    earGroup.rotation.set(0.18, s * 0.25, -s * 0.75);
    goatHeadGroup.add(earGroup);

    const earOuter = new THREE.Mesh(new THREE.SphereGeometry(0.068, 18, 14), whitePlasticMat);
    earOuter.scale.set(0.55, 1.35, 0.35);
    earOuter.position.y = -0.055;
    earOuter.castShadow = true;
    earGroup.add(earOuter);

    const earInner = new THREE.Mesh(new THREE.SphereGeometry(0.050, 14, 12), pinkPlasticMat);
    earInner.scale.set(0.42, 1.15, 0.22);
    earInner.position.set(0, -0.055, 0.014);
    earGroup.add(earInner);
  }

  // Big Expressive Cartoon Eyes + Rosy Cheeks + Pink Nose + Cheerful Smile
  const scleraMat = new THREE.MeshPhysicalMaterial({ color: 0xfbf9f4, roughness: 0.15, clearcoat: 0.9 });
  const pupilMat = new THREE.MeshPhysicalMaterial({ color: 0x161210, roughness: 0.08, clearcoat: 1.0 });
  const catchlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  for (const s of [-1, 1]) {
    const eyeGroup = new THREE.Group();
    eyeGroup.position.set(s * 0.086, 0.036, 0.188);
    eyeGroup.rotation.y = s * 0.28;
    eyeGroup.rotation.x = -0.10;
    goatHeadGroup.add(eyeGroup);

    const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.048, 18, 14), scleraMat);
    sclera.scale.set(0.84, 1.16, 0.42);
    eyeGroup.add(sclera);

    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.031, 16, 12), pupilMat);
    pupil.scale.set(0.82, 1.12, 0.38);
    pupil.position.set(-s * 0.004, 0, 0.012);
    eyeGroup.add(pupil);

    const glintBig = new THREE.Mesh(new THREE.SphereGeometry(0.009, 10, 8), catchlightMat);
    glintBig.position.set(s * 0.006, 0.013, 0.022);
    eyeGroup.add(glintBig);

    const glintSmall = new THREE.Mesh(new THREE.SphereGeometry(0.0045, 8, 6), catchlightMat);
    glintSmall.position.set(-s * 0.008, -0.01, 0.022);
    eyeGroup.add(glintSmall);

    // Cheerful arched brow
    const browCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.026, 0.068, 0.006),
      new THREE.Vector3(0, 0.082, 0.012),
      new THREE.Vector3(0.026, 0.068, 0.006),
    ]);
    const brow = new THREE.Mesh(new THREE.TubeGeometry(browCurve, 10, 0.0045, 6, false), rubberMat);
    eyeGroup.add(brow);

    // Soft rosy cheek blush
    const blush = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 10), pinkPlasticMat);
    blush.scale.set(1.2, 0.72, 0.32);
    blush.position.set(s * 0.135, -0.038, 0.172);
    blush.rotation.y = s * 0.48;
    goatHeadGroup.add(blush);
  }

  // Pink button nose & wide smiling mouth
  const goatNose = new THREE.Mesh(new THREE.SphereGeometry(0.024, 14, 12), pinkPlasticMat);
  goatNose.scale.set(1.15, 0.85, 0.72);
  goatNose.position.set(0, -0.016, 0.220);
  goatHeadGroup.add(goatNose);

  const smileCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.056, -0.048, 0.195),
    new THREE.Vector3(-0.024, -0.068, 0.214),
    new THREE.Vector3(0, -0.052, 0.218),
    new THREE.Vector3(0.024, -0.068, 0.214),
    new THREE.Vector3(0.056, -0.048, 0.195),
  ]);
  const smileMesh = new THREE.Mesh(new THREE.TubeGeometry(smileCurve, 20, 0.0045, 6, false), rubberMat);
  goatHeadGroup.add(smileMesh);

  // =========================================================================
  // 5. 52 FLASHING CARNIVAL LEDs + GLOW HALOS + 5 DYNAMIC COLORED POINT LIGHTS
  // =========================================================================
  interface LedEntry {
    mesh: THREE.Mesh;
    mat: THREE.MeshPhysicalMaterial;
    haloMat: THREE.MeshBasicMaterial;
    phaseOffset: number;
    clusterIndex: number;
    looseContact: boolean;
  }

  const leds: LedEntry[] = [];
  const ledGeo = new THREE.SphereGeometry(0.023, 12, 10);
  const haloGeo = new THREE.SphereGeometry(0.044, 10, 8);
  const bezelGeo = new THREE.CylinderGeometry(0.026, 0.028, 0.012, 12);

  const addLed = (parent: THREE.Object3D, x: number, y: number, z: number, cluster: number, idx: number) => {
    const bezel = new THREE.Mesh(bezelGeo, peelingChromeMat);
    bezel.position.set(x, y, z);
    bezel.rotation.x = Math.PI * 0.5;
    parent.add(bezel);

    const mat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      emissive: 0xff2299,
      emissiveIntensity: 3.4,
      roughness: 0.12,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.96,
    });
    const mesh = new THREE.Mesh(ledGeo, mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);

    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xff2299,
      transparent: true,
      opacity: 0.35,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const halo = new THREE.Mesh(haloGeo, haloMat);
    halo.position.set(x, y, z);
    halo.userData.noAO = true;
    parent.add(halo);

    leds.push({
      mesh,
      mat,
      haloMat,
      phaseOffset: idx * 0.38,
      clusterIndex: cluster,
      looseContact: idx === 17, // 1 nostalgic loose-contact flickering LED
    });
  };

  let ledCounter = 0;
  // Left (+X) & Right (-X) goat flank carnival LED rails (10 each = 20)
  for (const s of [1, -1]) {
    const cluster = s === 1 ? 0 : 1;
    for (let i = 0; i < 10; i++) {
      const t = i / 9;
      const z = -0.36 + t * 0.68;
      const y = 0.04 + Math.sin(t * Math.PI) * 0.16;
      const x = s * (0.205 + Math.sin(t * Math.PI) * 0.026);
      addLed(pivotGroup, x, y, z, cluster, ledCounter++);
    }
  }

  // Front chest/neck carnival LED arc below golden bell (8)
  for (let i = 0; i < 8; i++) {
    const a = ((i / 7) - 0.5) * 1.95;
    addLed(pivotGroup, Math.sin(a) * 0.185, 0.20 + Math.cos(a) * 0.05, 0.34 + Math.cos(a) * 0.08, 2, ledCounter++);
  }

  // Prominent Base Marquee Perimeter LEDs around yellow/blue rim (18)
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    addLed(baseGroup, Math.sin(a) * 0.445, 0.092, Math.cos(a) * 0.655, 3, ledCounter++);
  }

  // Front Saddle / Dash Trim Accent LEDs (6)
  for (let i = 0; i < 6; i++) {
    const s = i < 3 ? 1 : -1;
    const k = i % 3;
    addLed(pivotGroup, s * (0.16 + k * 0.015), 0.32 - k * 0.03, 0.12 + k * 0.09, 2, ledCounter++);
  }

  // 5 Dynamic Colored PointLights synchronized with LED clusters
  const dynamicLights: THREE.PointLight[] = [];
  const lightSpecs: Array<[THREE.Object3D, number, number, number, number]> = [
    [pivotGroup, 0.44, 0.18, 0.02, 4.2],  // Left flank neon wash
    [pivotGroup, -0.44, 0.18, 0.02, 4.2], // Right flank neon wash
    [pivotGroup, 0.0, 0.25, 0.58, 4.2],   // Front nose neon splash
    [baseGroup, 0.0, 0.20, 0.45, 4.8],    // Floor underglow onto dais & obsidian stone
    [pivotGroup, 0.0, 1.05, 0.72, 3.6],   // Soft forward carnival wash (clear of chin hotspot)
  ];
  for (const [parent, lx, ly, lz, dist] of lightSpecs) {
    const pl = new THREE.PointLight(0xff2299, 1.8, dist, 2);
    pl.position.set(lx, ly, lz);
    parent.add(pl);
    dynamicLights.push(pl);
  }

  // =========================================================================
  // 6. SECONDARY SPRINGS & COIN DROP ANIMATION
  // =========================================================================
  const bellSpring = new DampedSpring(0, 0);
  let coinDropAnim = 0;
  let strobeTimer = 0;

  const triggerCoinDrop = () => {
    coinDropAnim = 1.0;
    strobeTimer = 1.8;
    bellSpring.impulse(4.8);
  };

  const carnivalPalette = [
    new THREE.Color('#ff1e8a'), // hot pink
    new THREE.Color('#00e5ff'), // electric cyan
    new THREE.Color('#38ff4f'), // neon lime
    new THREE.Color('#ffbe00'), // warm amber
    new THREE.Color('#b83dff'), // violet
    new THREE.Color('#ff4526'), // tangerine red
  ];
  const clusterColors = [
    new THREE.Color(),
    new THREE.Color(),
    new THREE.Color(),
    new THREE.Color(),
    new THREE.Color(),
  ];

  const update = (
    dt: number,
    time: number,
    rideKin: RideKinematics,
    isRunning: boolean,
    intensity: number
  ) => {
    // 1. Apply nonlinear rocking pose to pivotGroup
    pivotGroup.position.set(0, 0.48 + rideKin.heave, 0);
    pivotGroup.rotation.set(rideKin.pitch, 0, rideKin.roll);

    // 2. Flex rubber bellows, coil spring & rotate mechanical eccentric crank
    const stretch = 1 + rideKin.heave * 3.4;
    for (let r = 0; r < bellowsRings.length; r++) {
      const f = r / (bellowsRings.length - 1);
      bellowsRings[r].position.y = f * (0.22 + rideKin.heave);
      bellowsRings[r].rotation.x = Math.PI * 0.5 + rideKin.pitch * f * 0.8;
      bellowsRings[r].rotation.y = rideKin.roll * f * 0.8;
    }
    springMesh.scale.set(1, Math.max(0.72, stretch), 1);

    crankWheel.rotation.x = rideKin.crankAngle;
    const pinY = Math.sin(rideKin.crankAngle) * 0.048;
    const pinZ = Math.cos(rideKin.crankAngle) * 0.048;
    conRod.position.set(-0.02, pinY, pinZ);
    conRod.rotation.x = -pinZ * 1.4;

    // 3. Bell dangle spring
    const bellTarget = -rideKin.pitch * 0.85 - rideKin.pitchAcc * 0.05;
    bellPivot.rotation.x = Math.max(-0.45, Math.min(0.45, bellSpring.step(bellTarget, dt, 48, 4.2)));
    bellPivot.rotation.z = -rideKin.roll * 1.1;

    // 4. Animated 1-Yuan Coin Insertion
    if (coinDropAnim > 0) {
      coinDropAnim = Math.max(0, coinDropAnim - dt * 1.65);
      coinMesh.visible = true;
      const p = 1 - coinDropAnim;
      // Slide cleanly down into slot slit
      coinMesh.position.set(
        0.04 + (1 - p) * 0.06,
        0.18 - p * 0.085,
        0.052 - p * 0.015
      );
      coinMesh.rotation.y = p * 0.4;
    } else {
      coinMesh.visible = false;
    }

    // 5. Flashing Carnival LEDs & 5 Dynamic PointLights
    if (strobeTimer > 0) strobeTimer = Math.max(0, strobeTimer - dt);
    const strobeBoost = strobeTimer > 0 ? 0.8 + 0.7 * Math.sin(time * 28.0) : 0;

    // Select active chase mode every 6 seconds
    const patternMode = Math.floor(time / 6) % 3;
    const rate = isRunning ? 3.2 + intensity * 1.6 : 0.75;

    for (let c = 0; c < clusterColors.length; c++) {
      clusterColors[c].setRGB(0, 0, 0);
    }

    const clusterCounts = [0, 0, 0, 0, 0];

    for (let i = 0; i < leds.length; i++) {
      const led = leds[i];
      const palIdx = (i + Math.floor(time * (isRunning ? 1.8 : 0.4))) % carnivalPalette.length;
      const baseCol = carnivalPalette[palIdx];

      let wave = 0;
      if (patternMode === 0) {
        // Marquee running chase
        wave = Math.pow(0.5 + 0.5 * Math.sin(time * rate * 2.2 - led.phaseOffset), 2.4);
      } else if (patternMode === 1) {
        // Alternating bank twinkle
        const even = i % 2 === 0 ? 1 : -1;
        wave = 0.25 + 0.75 * Math.max(0, Math.sin(time * rate * 2.8) * even);
      } else {
        // Dreamcore slow breathing rainbow pulse
        wave = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(time * rate * 1.4 + i * 0.65));
      }

      if (led.looseContact) {
        // Nostalgic 2000s defective flickering diode
        const glitch = Math.sin(time * 37.0) * Math.sin(time * 13.0);
        wave *= glitch > -0.15 ? 0.9 : 0.08;
      }

      const boost = isRunning ? 1.0 + strobeBoost * 0.75 : 0.55;
      const intensityVal = (0.45 + 3.4 * wave) * boost;

      led.mat.color.copy(baseCol);
      led.mat.emissive.copy(baseCol);
      led.mat.emissiveIntensity = intensityVal;
      led.haloMat.color.copy(baseCol);
      led.haloMat.opacity = (0.10 + 0.42 * wave) * (isRunning ? 1.0 : 0.45);

      const cIdx = led.clusterIndex;
      clusterColors[cIdx].r += baseCol.r * wave;
      clusterColors[cIdx].g += baseCol.g * wave;
      clusterColors[cIdx].b += baseCol.b * wave;
      clusterCounts[cIdx]++;
    }

    // Update arcade buttons pulse
    for (let b = 0; b < arcadeButtons.length; b++) {
      const mat = arcadeButtons[b].material as THREE.MeshStandardMaterial;
      const pulse = 0.8 + 1.8 * Math.max(0, Math.sin(time * 4.5 + b * 2.1));
      mat.emissiveIntensity = isRunning ? pulse + strobeBoost * 0.7 : 0.7;
    }

    // Sync 5 dynamic colored PointLights to LED clusters for vivid rainbow carnival bounce
    for (let c = 0; c < 4; c++) {
      const cnt = Math.max(1, clusterCounts[c]);
      const avg = clusterColors[c].multiplyScalar(1 / cnt);
      dynamicLights[c].color.copy(avg);
      dynamicLights[c].intensity = (isRunning ? 1.75 : 0.65) + strobeBoost * 0.75;
    }
    // Dashboard forward carnival sheen onto goat face & Emperor robe without blowing out chin
    dynamicLights[4].color
      .copy(clusterColors[2])
      .lerp(clusterColors[0], 0.45)
      .lerp(new THREE.Color('#ffe0b8'), 0.45);
    dynamicLights[4].intensity = isRunning ? 0.58 + strobeBoost * 0.25 : 0.25;
  };

  return {
    group,
    pivotGroup,
    seatAnchor,
    leftGripMarker,
    rightGripMarker,
    handlebarAxisMarker,
    triggerCoinDrop,
    update,
  };
}
