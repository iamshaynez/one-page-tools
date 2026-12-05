import * as THREE from 'three';
import type { TextureBundle } from './types.ts';

export interface PalaceRig {
  group: THREE.Group;
  update(dt: number, time: number): void;
}

function tagNoAO(obj: THREE.Object3D): void {
  obj.userData.noAO = true;
}

function createVolumetricBeamMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color('#ffe1b2') },
      uOpacity: { value: 0.115 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        float edgeFade = pow(abs(dot(normalize(vNormalView), normalize(vViewDir))), 2.55);
        float lenFade = smoothstep(0.0, 0.34, vUv.y) * smoothstep(1.0, 0.36, vUv.y);
        // Subtle vertical window-mullion god-ray streak shimmer
        float slatStreak = 0.72 + 0.28 * sin(vUv.x * 16.0 + uTime * 0.22);
        float mistWave = 0.88 + 0.12 * cos(vUv.y * 6.0 - uTime * 0.32);
        float alpha = edgeFade * lenFade * slatStreak * mistWave * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

function createIncenseSmokeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color('#c9dcd8') },
    },
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        float sway = sin(uTime * 0.85 + p.y * 2.4) * 0.08 * uv.y;
        float swayZ = cos(uTime * 0.65 + p.y * 1.9) * 0.06 * uv.y;
        p.x += sway;
        p.z += swayZ;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        float horiz = 1.0 - abs(vUv.x - 0.5) * 2.0;
        horiz = pow(max(0.0, horiz), 1.6);
        float vert = smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.15, vUv.y);
        float wisp = 0.5 + 0.5 * sin(vUv.y * 12.0 - uTime * 1.1 + sin(vUv.x * 7.0) * 1.8);
        float alpha = horiz * vert * (0.08 + 0.12 * wisp);
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

function createDustMotes(count = 320): { points: THREE.Points; mat: THREE.ShaderMaterial } {
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 3);

  let s = 4123;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };

  for (let i = 0; i < count; i++) {
    positions[i * 3] = (rand() - 0.5) * 9.5;
    positions[i * 3 + 1] = 0.4 + rand() * 5.6;
    positions[i * 3 + 2] = -3.8 + rand() * 8.2;

    seeds[i * 3] = rand() * Math.PI * 2;
    seeds[i * 3 + 1] = 0.6 + rand() * 1.2;
    seeds[i * 3 + 2] = 0.4 + rand() * 0.9;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uPixelRatio;
      attribute vec3 aSeed;
      varying float vAlpha;
      void main() {
        vec3 p = position;
        p.x += sin(uTime * 0.22 * aSeed.z + aSeed.x) * 0.28;
        p.y += mod(uTime * 0.08 * aSeed.y, 2.2) - 1.1;
        p.z += cos(uTime * 0.19 * aSeed.z + aSeed.x) * 0.24;
        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = clamp((22.0 * aSeed.y * uPixelRatio) / max(1.0, -mvPos.z), 1.5, 9.0);
        vAlpha = 0.28 + 0.38 * (0.5 + 0.5 * sin(uTime * 1.4 + aSeed.x * 3.0));
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      void main() {
        vec2 d = gl_PointCoord - 0.5;
        float r = length(d);
        if (r > 0.5) discard;
        float glow = smoothstep(0.5, 0.05, r);
        gl_FragColor = vec4(1.0, 0.87, 0.62, glow * vAlpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geo, mat);
  tagNoAO(points);
  return { points, mat };
}

function createBronzeDing(
  bronzeMat: THREE.Material,
  emberMat: THREE.Material,
  smokeMat: THREE.ShaderMaterial
): { ding: THREE.Group; light: THREE.PointLight } {
  const ding = new THREE.Group();

  // Three sturdy cabriole tripod legs
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI * 0.16;
    const legCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(a) * 0.29, 0.0, Math.sin(a) * 0.29),
      new THREE.Vector3(Math.cos(a) * 0.24, 0.24, Math.sin(a) * 0.24),
      new THREE.Vector3(Math.cos(a) * 0.26, 0.52, Math.sin(a) * 0.26),
    ]);
    const leg = new THREE.Mesh(new THREE.TubeGeometry(legCurve, 14, 0.052, 10, false), bronzeMat);
    leg.castShadow = true;
    ding.add(leg);
  }

  // Sculpted Bronze Cauldron Belly (Lathe)
  const pts = [
    new THREE.Vector2(0.0, 0.36),
    new THREE.Vector2(0.24, 0.38),
    new THREE.Vector2(0.36, 0.52),
    new THREE.Vector2(0.38, 0.72),
    new THREE.Vector2(0.34, 0.88),
    new THREE.Vector2(0.42, 0.94),
    new THREE.Vector2(0.37, 0.95),
    new THREE.Vector2(0.32, 0.86),
    new THREE.Vector2(0.26, 0.60),
    new THREE.Vector2(0.0, 0.54),
  ];
  const belly = new THREE.Mesh(new THREE.LatheGeometry(pts, 28), bronzeMat);
  belly.castShadow = true;
  belly.receiveShadow = true;
  ding.add(belly);

  // Twin Upright Loop Handles (立耳)
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.024, 10, 20, Math.PI * 1.1), bronzeMat);
    ear.position.set(s * 0.38, 0.96, 0);
    ear.rotation.y = Math.PI * 0.5;
    ear.castShadow = true;
    ding.add(ear);
  }

  // Glowing Embers Bed
  const embers = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.20, 0.08, 18), emberMat);
  embers.position.set(0, 0.80, 0);
  ding.add(embers);

  const light = new THREE.PointLight(0xff7e38, 1.8, 5.2, 2);
  light.position.set(0, 1.06, 0);
  ding.add(light);

  // Crossed Incense Smoke Ribbons
  for (const rotY of [0.3, 1.85]) {
    const smokeGeo = new THREE.PlaneGeometry(0.42, 1.9, 6, 16);
    smokeGeo.translate(0, 0.95, 0);
    const smoke = new THREE.Mesh(smokeGeo, smokeMat);
    smoke.position.set(0, 0.88, 0);
    smoke.rotation.y = rotY;
    tagNoAO(smoke);
    ding.add(smoke);
  }

  return { ding, light };
}

function createBronzeBranchLamp(
  bronzeMat: THREE.Material,
  flameMat: THREE.Material
): { lamp: THREE.Group; light: THREE.PointLight; flames: THREE.Mesh[] } {
  const lamp = new THREE.Group();
  const flames: THREE.Mesh[] = [];

  // Stepped circular bronze pedestal & central stem
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.24, 0.14, 22), bronzeMat);
  base.position.y = 0.07;
  base.castShadow = true;
  lamp.add(base);

  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.048, 1.48, 16), bronzeMat);
  stem.position.y = 0.80;
  stem.castShadow = true;
  lamp.add(stem);

  // 7 branching curved bronze arms with oil cups & flickering flames
  const branchSpecs: Array<[number, number, number]> = [
    [0, 1.56, 0],
    [0.24, 1.34, 0.06],
    [-0.24, 1.34, -0.06],
    [0.14, 1.12, 0.20],
    [-0.14, 1.12, -0.20],
    [0.22, 0.92, -0.14],
    [-0.22, 0.92, 0.14],
  ];

  for (let i = 0; i < branchSpecs.length; i++) {
    const [bx, by, bz] = branchSpecs[i];
    if (i > 0) {
      const armCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, by - 0.18, 0),
        new THREE.Vector3(bx * 0.55, by - 0.08, bz * 0.55),
        new THREE.Vector3(bx, by, bz),
      ]);
      const arm = new THREE.Mesh(new THREE.TubeGeometry(armCurve, 10, 0.015, 8, false), bronzeMat);
      arm.castShadow = true;
      lamp.add(arm);
    }

    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.025, 0.032, 14), bronzeMat);
    cup.position.set(bx, by, bz);
    lamp.add(cup);

    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.068, 10), flameMat);
    flame.position.set(bx, by + 0.048, bz);
    lamp.add(flame);
    flames.push(flame);
  }

  const light = new THREE.PointLight(0xffb454, 1.9, 5.5, 2);
  light.position.set(0, 1.45, 0.05);
  lamp.add(light);

  return { lamp, light, flames };
}

function createBianzhongRack(bronzeMat: THREE.Material, lacquerMat: THREE.Material, goldMat: THREE.Material): THREE.Group {
  const rack = new THREE.Group();

  // Flanking bronze beast plinths & vertical posts
  for (const s of [-1, 1]) {
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.42), bronzeMat);
    plinth.position.set(s * 0.92, 0.09, 0);
    plinth.castShadow = true;
    rack.add(plinth);

    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 1.65, 14), lacquerMat);
    post.position.set(s * 0.92, 0.92, 0);
    post.castShadow = true;
    rack.add(post);
  }

  // Two horizontal crossbeams with gilded dragon finials
  for (const by of [0.95, 1.56]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.085, 0.09), lacquerMat);
    beam.position.set(0, by, 0);
    beam.castShadow = true;
    rack.add(beam);

    for (const s of [-1, 1]) {
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.14, 8), goldMat);
      cap.rotation.z = -s * Math.PI * 0.5;
      cap.position.set(s * 1.14, by, 0);
      rack.add(cap);
    }
  }

  // Lower tier: 5 large YongZhong bells; Upper tier: 6 smaller NiuZhong bells
  for (let i = 0; i < 5; i++) {
    const t = i / 4 - 0.5;
    const scale = 1.0 - Math.abs(t) * 0.24;
    const bell = new THREE.Mesh(
      new THREE.CylinderGeometry(0.068 * scale, 0.092 * scale, 0.34 * scale, 16),
      bronzeMat
    );
    bell.scale.set(1.15, 1, 0.72);
    bell.position.set(t * 1.38, 0.71, 0);
    bell.castShadow = true;
    rack.add(bell);
  }

  for (let i = 0; i < 6; i++) {
    const t = i / 5 - 0.5;
    const scale = 0.75 - Math.abs(t) * 0.18;
    const bell = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055 * scale, 0.075 * scale, 0.26 * scale, 14),
      bronzeMat
    );
    bell.scale.set(1.15, 1, 0.72);
    bell.position.set(t * 1.42, 1.36, 0);
    bell.castShadow = true;
    rack.add(bell);
  }

  return rack;
}

function createWarDrum(lacquerMat: THREE.Material, goldMat: THREE.Material, bronzeMat: THREE.Material): THREE.Group {
  const drum = new THREE.Group();

  // Crossed pedestal & central lacquered shaft (建鼓)
  for (const rotY of [0, Math.PI * 0.5]) {
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.12, 0.16), lacquerMat);
    foot.position.y = 0.06;
    foot.rotation.y = rotY;
    foot.castShadow = true;
    drum.add(foot);
  }
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.062, 1.85, 16), lacquerMat);
  mast.position.y = 0.94;
  mast.castShadow = true;
  drum.add(mast);

  // Barrel Drum Shell
  const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.62, 24), lacquerMat);
  shell.rotation.x = Math.PI * 0.5;
  shell.position.set(0, 1.18, 0);
  shell.castShadow = true;
  drum.add(shell);

  // Parchment Drumheads
  const headMat = new THREE.MeshStandardMaterial({ color: 0xd9c7a0, roughness: 0.72 });
  for (const sz of [-0.312, 0.312]) {
    const head = new THREE.Mesh(new THREE.CircleGeometry(0.35, 24), headMat);
    head.position.set(0, 1.18, sz);
    if (sz < 0) head.rotation.y = Math.PI;
    drum.add(head);

    const brassRim = new THREE.Mesh(new THREE.TorusGeometry(0.355, 0.018, 8, 24), goldMat);
    brassRim.position.set(0, 1.18, sz);
    drum.add(brassRim);
  }

  // Crown canopy plume on top of mast
  const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 1), bronzeMat);
  finial.position.y = 1.92;
  drum.add(finial);

  return drum;
}

function createDouGongBracket(lacquerMat: THREE.Material, goldMat: THREE.Material): THREE.Group {
  const dg = new THREE.Group();
  // Stepped interlocking DouGong timber arms
  const tiers: Array<[number, number, number, number]> = [
    [0.64, 0.16, 0.64, 0.0],
    [0.98, 0.14, 0.42, 0.16],
    [0.42, 0.14, 0.98, 0.16],
    [1.32, 0.15, 0.48, 0.31],
    [0.48, 0.15, 1.32, 0.31],
  ];
  for (const [w, h, d, y] of tiers) {
    const block = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lacquerMat);
    block.position.y = y;
    block.castShadow = true;
    dg.add(block);
  }
  const capAccent = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.06, 0.72), goldMat);
  capAccent.position.y = 0.42;
  dg.add(capAccent);
  return dg;
}

export function createQinPalace(textures: TextureBundle): PalaceRig {
  const group = new THREE.Group();
  group.name = 'QinPalaceHall';

  // Materials
  const floorMat = new THREE.MeshPhysicalMaterial({
    map: textures.floorStone.map,
    normalMap: textures.floorStone.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: textures.floorStone.roughnessMap,
    roughness: 0.36,
    metalness: 0.06,
    clearcoat: 0.58,
    clearcoatRoughness: 0.20,
    envMapIntensity: 1.35,
  });

  const stoneMat = new THREE.MeshStandardMaterial({
    map: textures.qinLimestone.map,
    normalMap: textures.qinLimestone.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: textures.qinLimestone.roughnessMap,
    roughness: 0.84,
    metalness: 0.04,
  });

  const rampMat = new THREE.MeshStandardMaterial({
    map: textures.dragonRamp.map,
    normalMap: textures.dragonRamp.normalMap,
    normalScale: new THREE.Vector2(1.4, 1.4),
    roughnessMap: textures.dragonRamp.roughnessMap,
    roughness: 0.78,
    metalness: 0.05,
  });

  const lacquerTimberMat = new THREE.MeshPhysicalMaterial({
    map: textures.lacquerTimber.map,
    normalMap: textures.lacquerTimber.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: textures.lacquerTimber.roughnessMap,
    roughness: 0.46,
    metalness: 0.04,
    clearcoat: 0.52,
    clearcoatRoughness: 0.32,
  });

  const obsidianWoodMat = new THREE.MeshStandardMaterial({
    color: 0x161418,
    roughness: 0.65,
    metalness: 0.05,
  });

  const bronzeMat = new THREE.MeshStandardMaterial({
    map: textures.qinBronze.map,
    normalMap: textures.qinBronze.normalMap,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: textures.qinBronze.roughnessMap,
    metalnessMap: textures.qinBronze.metalnessMap,
    roughness: 0.78,
    metalness: 0.88,
  });

  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xd9ad46,
    roughness: 0.28,
    metalness: 0.9,
  });

  // =========================================================================
  // 1. OBSIDIAN STONE FLOOR & THREE-TIER CARVED DAIS (三层丹陛)
  // =========================================================================
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), floorMat);
  floor.rotation.x = -Math.PI * 0.5;
  floor.receiveShadow = true;
  group.add(floor);

  const daisGroup = new THREE.Group();
  group.add(daisGroup);

  const tierSpecs: Array<[number, number, number, number, number]> = [
    [6.8, 0.18, 5.5, 0.09, -0.55], // Tier 1: front at z=+2.20
    [5.8, 0.18, 4.8, 0.27, -0.65], // Tier 2: front at z=+1.75
    [4.8, 0.18, 4.1, 0.45, -0.75], // Tier 3: front at z=+1.30, back at z=-2.80
  ];
  for (const [w, h, d, cy, cz] of tierSpecs) {
    const slab = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), stoneMat);
    slab.position.set(0, cy, cz);
    slab.castShadow = true;
    slab.receiveShadow = true;
    daisGroup.add(slab);
  }

  // Front Central Carved Dragon-Cloud Imperial Ramp (御路)
  // Slopes cleanly from (z = 1.30, y = 0.54) to (z = 2.65, y = 0.0)
  const rampLen = Math.hypot(1.35, 0.54);
  const rampMesh = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.12, rampLen), rampMat);
  rampMesh.position.set(0, 0.23, 1.97);
  rampMesh.rotation.x = Math.atan2(0.54, 1.35);
  rampMesh.castShadow = true;
  rampMesh.receiveShadow = true;
  daisGroup.add(rampMesh);

  // Flanking Front Stone Steps (leaving x=+1.54..+1.84 clean for power cord cascade)
  for (const sx of [-1.08, 1.08]) {
    const s1 = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.18, 0.45), stoneMat);
    s1.position.set(sx, 0.09, 2.42);
    s1.receiveShadow = true;
    daisGroup.add(s1);
    const s2 = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.18, 0.45), stoneMat);
    s2.position.set(sx, 0.27, 1.97);
    s2.receiveShadow = true;
    daisGroup.add(s2);
    const s3 = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.18, 0.45), stoneMat);
    s3.position.set(sx, 0.45, 1.52);
    s3.receiveShadow = true;
    daisGroup.add(s3);
  }

  // Carved Stone Balustrades & WangZhu Lotus Finials along Tier 3 sides
  for (const sx of [-2.32, 2.32]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.34, 3.85), stoneMat);
    rail.position.set(sx, 0.72, -0.75);
    rail.castShadow = true;
    daisGroup.add(rail);

    for (let k = 0; k < 5; k++) {
      const pz = -2.62 + k * 0.96;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.58, 0.14), stoneMat);
      post.position.set(sx, 0.83, pz);
      post.castShadow = true;
      daisGroup.add(post);

      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 10), stoneMat);
      finial.position.set(sx, 1.15, pz);
      daisGroup.add(finial);
    }
  }

  // Faded Crimson-Gold Imperial Rug (top surface at DAIS_TOP_Y = 0.554)
  const rugMat = new THREE.MeshPhysicalMaterial({
    map: textures.crimsonTrim.map,
    normalMap: textures.crimsonTrim.normalMap,
    roughnessMap: textures.crimsonTrim.roughnessMap,
    roughness: 0.86,
    sheen: 0.4,
    sheenRoughness: 0.65,
    sheenColor: new THREE.Color('#b04030'),
  });
  const rug = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.014, 2.9), rugMat);
  rug.position.set(0, 0.547, -0.30);
  rug.receiveShadow = true;
  daisGroup.add(rug);

  // =========================================================================
  // 2. 5-PANEL OBSIDIAN & GOLD DRAGON SCREEN + OVERHEAD PLAQUE
  // =========================================================================
  const screenGroup = new THREE.Group();
  screenGroup.position.set(0, 0.54, -2.42);
  group.add(screenGroup);

  const panelW = 0.82;
  const panelH = 2.46;
  const panelConfigs: Array<{ x: number; z: number; ry: number; u0: number; u1: number }> = [
    { x: -1.52, z: 0.40, ry: 0.44, u0: 0.0, u1: 0.2 },
    { x: -0.79, z: 0.10, ry: 0.22, u0: 0.2, u1: 0.4 },
    { x: 0.0, z: 0.0, ry: 0.0, u0: 0.4, u1: 0.6 },
    { x: 0.79, z: 0.10, ry: -0.22, u0: 0.6, u1: 0.8 },
    { x: 1.52, z: 0.40, ry: -0.44, u0: 0.8, u1: 1.0 },
  ];

  const screenFaceMat = new THREE.MeshStandardMaterial({
    map: textures.dragonScreen.map,
    normalMap: textures.dragonScreen.normalMap,
    roughnessMap: textures.dragonScreen.roughnessMap,
    metalnessMap: textures.dragonScreen.metalnessMap,
    roughness: 0.62,
    metalness: 0.82,
  });

  for (const cfg of panelConfigs) {
    const pGroup = new THREE.Group();
    pGroup.position.set(cfg.x, 0, cfg.z);
    pGroup.rotation.y = cfg.ry;
    screenGroup.add(pGroup);

    const frame = new THREE.Mesh(new THREE.BoxGeometry(panelW, panelH, 0.08), lacquerTimberMat);
    frame.position.y = panelH * 0.5;
    frame.castShadow = true;
    frame.receiveShadow = true;
    pGroup.add(frame);

    const faceGeo = new THREE.PlaneGeometry(panelW - 0.08, panelH - 0.10);
    const uvAttr = faceGeo.getAttribute('uv') as THREE.BufferAttribute;
    uvAttr.setXY(0, cfg.u0, 1);
    uvAttr.setXY(1, cfg.u1, 1);
    uvAttr.setXY(2, cfg.u0, 0);
    uvAttr.setXY(3, cfg.u1, 0);
    uvAttr.needsUpdate = true;

    const face = new THREE.Mesh(faceGeo, screenFaceMat);
    face.position.set(0, panelH * 0.5, 0.043);
    face.receiveShadow = true;
    pGroup.add(face);
  }

  // Monumental Overhead Plaque (受命于天 · 咸阳正殿) framed cleanly above screen
  const plaqueGroup = new THREE.Group();
  plaqueGroup.position.set(0, 4.22, -2.28);
  plaqueGroup.rotation.x = 0.22;
  group.add(plaqueGroup);

  const plaqueFrame = new THREE.Mesh(new THREE.BoxGeometry(2.96, 1.14, 0.14), lacquerTimberMat);
  plaqueFrame.castShadow = true;
  plaqueGroup.add(plaqueFrame);

  const plaqueFace = new THREE.Mesh(
    new THREE.PlaneGeometry(2.74, 0.98),
    new THREE.MeshStandardMaterial({
      map: textures.plaqueMap,
      normalMap: textures.plaqueNormal,
      roughness: 0.34,
      metalness: 0.35,
    })
  );
  plaqueFace.position.z = 0.072;
  plaqueGroup.add(plaqueFace);

  // Bronze plaque suspension chains
  for (const sx of [-1.1, 1.1]) {
    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 2.2, 8), bronzeMat);
    chain.position.set(sx, 1.55, 0);
    plaqueGroup.add(chain);
  }

  // =========================================================================
  // 3. TOWERING QIN ARCHITECTURE: COLONNADE, DOUGONG, CAISSON, CLERESTORY SKY
  // =========================================================================
  const pillarGeo = new THREE.CylinderGeometry(0.27, 0.31, 7.2, 22);
  const plinthGeo = new THREE.CylinderGeometry(0.39, 0.44, 0.24, 22);
  const ringGeo = new THREE.CylinderGeometry(0.32, 0.33, 0.12, 22);

  const zRows = [-4.8, -1.5, 1.8, 5.1, 8.4];
  const xCols = [-7.25, -4.15, 4.15, 7.25];

  for (const pz of zRows) {
    for (const px of xCols) {
      const pGroup = new THREE.Group();
      pGroup.position.set(px, 0, pz);
      group.add(pGroup);

      const plinth = new THREE.Mesh(plinthGeo, stoneMat);
      plinth.position.y = 0.12;
      plinth.receiveShadow = true;
      pGroup.add(plinth);

      const bronzeCollar = new THREE.Mesh(ringGeo, bronzeMat);
      bronzeCollar.position.y = 0.28;
      pGroup.add(bronzeCollar);

      const shaft = new THREE.Mesh(pillarGeo, lacquerTimberMat);
      shaft.position.y = 3.84;
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      pGroup.add(shaft);

      if (Math.abs(px) < 4.5 && pz < 6.0) {
        const dg = createDouGongBracket(lacquerTimberMat, goldMat);
        dg.position.y = 6.95;
        pGroup.add(dg);
      }
    }

    // Heavy Transverse Timber Crossbeams (大梁)
    const beam = new THREE.Mesh(new THREE.BoxGeometry(16.2, 0.44, 0.42), lacquerTimberMat);
    beam.position.set(0, 7.52, pz);
    beam.castShadow = true;
    group.add(beam);
  }

  // Longitudinal Architraves & Exposed Roof Rafters
  for (const px of xCols) {
    const purlin = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.36, 15.8), lacquerTimberMat);
    purlin.position.set(px, 7.22, 1.8);
    group.add(purlin);
  }
  for (let rx = -7.0; rx <= 7.0; rx += 1.25) {
    const rafter = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.18, 16.0), obsidianWoodMat);
    rafter.position.set(rx, 8.05, 1.8);
    group.add(rafter);
  }

  // Dark Ceiling Canopy & Recessed Coffered Caisson Ceiling (藻井) above Dais
  const ceilingShell = new THREE.Mesh(new THREE.PlaneGeometry(17.5, 17.5), obsidianWoodMat);
  ceilingShell.rotation.x = Math.PI * 0.5;
  ceilingShell.position.set(0, 8.18, 1.8);
  group.add(ceilingShell);

  const caissonGroup = new THREE.Group();
  caissonGroup.position.set(0, 7.95, -0.3);
  group.add(caissonGroup);
  for (let tier = 0; tier < 3; tier++) {
    const s = 3.2 - tier * 0.72;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(s, 0.18, s), lacquerTimberMat);
    frame.position.y = tier * 0.18;
    frame.rotation.y = tier * (Math.PI * 0.25);
    caissonGroup.add(frame);
  }
  const caissonDisk = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.64, 0.12, 24), goldMat);
  caissonDisk.position.y = 0.46;
  caissonGroup.add(caissonDisk);

  // Rear Palace Wall + Carved Stone Dado + Luminous Transom Clerestory & Wall Pilasters
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(17.8, 8.4, 0.45), lacquerTimberMat);
  backWall.position.set(0, 4.2, -6.5);
  backWall.receiveShadow = true;
  group.add(backWall);

  const backDado = new THREE.Mesh(new THREE.BoxGeometry(17.2, 3.25, 0.56), stoneMat);
  backDado.position.set(0, 1.62, -6.42);
  backDado.receiveShadow = true;
  group.add(backDado);

  // Luminous Dreamcore Mist-Jade-to-Amber Sky Glow Canvas outside Clerestories
  const skyMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vec3 teal = vec3(0.42, 0.70, 0.76);
        vec3 amber = vec3(0.96, 0.80, 0.54);
        float mist = 0.5 + 0.5 * sin(vUv.x * 4.5 + uTime * 0.15) * cos(vUv.y * 3.0);
        vec3 col = mix(teal, amber, smoothstep(0.15, 0.9, vUv.y + mist * 0.14));
        gl_FragColor = vec4(col * 1.18, 1.0);
      }
    `,
    side: THREE.DoubleSide,
  });

  // High rear transom window & lattice behind throne dais
  const backTransom = new THREE.Mesh(new THREE.PlaneGeometry(15.2, 1.55), skyMat);
  backTransom.position.set(0, 5.75, -6.24);
  group.add(backTransom);
  for (let bx = -7.2; bx <= 7.2; bx += 0.52) {
    const bm = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.62, 0.12), obsidianWoodMat);
    bm.position.set(bx, 5.75, -6.18);
    group.add(bm);
  }

  for (const sx of [-8.25, 8.25]) {
    // Deep carved stone lower dado + dark cinnabar lacquer wainscoting + pilasters + bronze reliefs
    const dado = new THREE.Mesh(new THREE.BoxGeometry(0.44, 3.25, 17.5), stoneMat);
    dado.position.set(sx, 1.62, 1.8);
    dado.receiveShadow = true;
    group.add(dado);

    const wainscot = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.65, 16.8), lacquerTimberMat);
    wainscot.position.set(sx - Math.sign(sx) * 0.22, 1.85, 1.8);
    wainscot.receiveShadow = true;
    group.add(wainscot);

    for (const pz of zRows) {
      const pilaster = new THREE.Mesh(new THREE.BoxGeometry(0.32, 3.32, 0.42), stoneMat);
      pilaster.position.set(sx - Math.sign(sx) * 0.25, 1.66, pz);
      pilaster.castShadow = true;
      group.add(pilaster);

      // Bronze Taotie shield medallion between pilasters
      if (pz < 6.0) {
        const relief = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.42, 0.08, 16), bronzeMat);
        relief.rotation.z = Math.PI * 0.5;
        relief.position.set(sx - Math.sign(sx) * 0.29, 2.05, pz + 1.65);
        group.add(relief);
      }
    }

    // Upper clerestory transom sky pane
    const skyPane = new THREE.Mesh(new THREE.PlaneGeometry(16.8, 3.65), skyMat);
    skyPane.position.set(sx + Math.sign(sx) * 0.25, 5.15, 1.8);
    skyPane.rotation.y = sx < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
    group.add(skyPane);

    // Qin Vertical-Bar Window Lattice (直棂窗) with horizontal crossbars
    for (let wz = -5.6; wz <= 9.0; wz += 0.46) {
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.10, 3.65, 0.08), obsidianWoodMat);
      mullion.position.set(sx, 5.10, wz);
      mullion.castShadow = sx < 0;
      group.add(mullion);
    }
    for (const hy of [4.25, 5.85]) {
      const transomBar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.11, 16.8), lacquerTimberMat);
      transomBar.position.set(sx, hy, 1.8);
      group.add(transomBar);
    }
    const sill = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.20, 17.2), lacquerTimberMat);
    sill.position.set(sx, 3.32, 1.8);
    group.add(sill);
  }

  // =========================================================================
  // 4. QIN RITUAL ARTIFACTS: DING CAULDRONS, BRANCH LAMPS, BIANZHONG, WAR DRUM, BANNERS
  // =========================================================================
  const emberMat = new THREE.MeshStandardMaterial({
    color: 0xff6224,
    emissive: 0xff4210,
    emissiveIntensity: 2.6,
    roughness: 0.6,
  });
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xffd27a });
  const smokeMat = createIncenseSmokeMaterial();

  const brazierLights: THREE.PointLight[] = [];
  const allFlames: THREE.Mesh[] = [];

  for (const sx of [-2.95, 2.95]) {
    const { ding, light } = createBronzeDing(bronzeMat, emberMat, smokeMat);
    ding.position.set(sx, 0, 1.72);
    group.add(ding);
    brazierLights.push(light);
  }

  for (const sx of [-2.55, 2.55]) {
    const { lamp, light, flames } = createBronzeBranchLamp(bronzeMat, flameMat);
    lamp.position.set(sx, 0.36, -0.75);
    group.add(lamp);
    brazierLights.push(light);
    allFlames.push(...flames);
  }

  // Imperial Bianzhong Chime-Bell Rack (Left Floor) & War Drum (Right Floor)
  const bianzhong = createBianzhongRack(bronzeMat, lacquerTimberMat, goldMat);
  bianzhong.position.set(-4.35, 0, -0.65);
  bianzhong.rotation.y = 0.32;
  group.add(bianzhong);

  const warDrum = createWarDrum(lacquerTimberMat, goldMat, bronzeMat);
  warDrum.position.set(4.35, 0, -0.65);
  warDrum.rotation.y = -0.32;
  group.add(warDrum);

  // Hanging Qin Silk Banners (大秦 / 水德) flanking the throne hall visibly
  const banners: THREE.Group[] = [];
  const bannerSpecs: Array<{ x: number; y: number; z: number; tex: THREE.Texture }> = [
    { x: -2.85, y: 4.85, z: -2.95, tex: textures.bannerDaQin },
    { x: 2.85, y: 4.85, z: -2.95, tex: textures.bannerShuiDe },
    { x: -4.95, y: 5.05, z: 0.75, tex: textures.bannerShuiDe },
    { x: 4.95, y: 5.05, z: 0.75, tex: textures.bannerDaQin },
  ];

  for (const spec of bannerSpecs) {
    const bGroup = new THREE.Group();
    bGroup.position.set(spec.x, spec.y, spec.z);

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.05, 10), goldMat);
    pole.rotation.z = Math.PI * 0.5;
    bGroup.add(pole);

    const clothMat = new THREE.MeshPhysicalMaterial({
      map: spec.tex,
      roughness: 0.78,
      sheen: 0.45,
      sheenColor: new THREE.Color('#8e733b'),
      side: THREE.DoubleSide,
    });
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 2.35, 4, 12), clothMat);
    cloth.position.y = -1.20;
    cloth.castShadow = true;
    bGroup.add(cloth);

    group.add(bGroup);
    banners.push(bGroup);
  }

  // =========================================================================
  // 5. VOLUMETRIC DREAMCORE LIGHT SHAFTS & GOLDEN DUST MOTES
  // =========================================================================
  const beamMat = createVolumetricBeamMaterial();
  const beamConfigs: Array<{ pos: [number, number, number]; rotZ: number; rotX: number; rTop: number; rBot: number; len: number }> = [
    { pos: [-2.4, 3.8, 0.15], rotZ: -0.64, rotX: 0.08, rTop: 0.36, rBot: 1.65, len: 9.2 },
    { pos: [-1.2, 3.7, -0.35], rotZ: -0.60, rotX: -0.04, rTop: 0.44, rBot: 1.85, len: 9.4 },
    { pos: [-3.3, 3.9, 1.85], rotZ: -0.66, rotX: 0.12, rTop: 0.34, rBot: 1.55, len: 9.0 },
    { pos: [-0.6, 3.9, 2.45], rotZ: -0.56, rotX: 0.05, rTop: 0.36, rBot: 1.50, len: 8.8 },
    { pos: [-2.7, 4.0, -2.55], rotZ: -0.62, rotX: -0.08, rTop: 0.38, rBot: 1.60, len: 9.0 },
    { pos: [-4.1, 4.2, -1.1], rotZ: -0.68, rotX: 0.02, rTop: 0.40, rBot: 1.65, len: 9.2 },
  ];

  for (const cfg of beamConfigs) {
    const coneGeo = new THREE.CylinderGeometry(cfg.rTop, cfg.rBot, cfg.len, 24, 1, true);
    const beam = new THREE.Mesh(coneGeo, beamMat);
    beam.position.set(...cfg.pos);
    beam.rotation.set(cfg.rotX, 0, cfg.rotZ);
    tagNoAO(beam);
    group.add(beam);
  }

  const dust = createDustMotes(480);
  group.add(dust.points);

  const update = (_dt: number, time: number) => {
    beamMat.uniforms.uTime.value = time;
    smokeMat.uniforms.uTime.value = time;
    skyMat.uniforms.uTime.value = time;
    dust.mat.uniforms.uTime.value = time;

    // Soft organic brazier & oil-lamp flicker
    for (let i = 0; i < brazierLights.length; i++) {
      const flk =
        1.0 +
        0.14 * Math.sin(time * 7.2 + i * 2.1) +
        0.08 * Math.sin(time * 15.8 + i * 0.9);
      brazierLights[i].intensity = (i < 2 ? 1.8 : 1.95) * flk;
    }
    for (let i = 0; i < allFlames.length; i++) {
      const s = 0.88 + 0.22 * Math.sin(time * 11.4 + i * 1.7);
      allFlames[i].scale.set(1.0, s, 1.0);
    }

    // Gentle liminal silk banner drift
    for (let i = 0; i < banners.length; i++) {
      banners[i].rotation.x = Math.sin(time * 0.72 + i * 1.3) * 0.032;
      banners[i].rotation.z = Math.cos(time * 0.58 + i * 0.9) * 0.018;
    }
  };

  return { group, update };
}
