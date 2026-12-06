/**
 * 喜羊羊儿童摇摇车：奶白羊身、劣质塑料做旧、彩灯与帝后伞。
 * 摇弧两条、羊身为座体、扶手与仪表台前伸、玄红金纹遮阳伞。
 */
import * as THREE from 'three';
import { woolTexture, plasticWearTexture, velvetTexture, bronzeTexture } from './textures';
import { LED_PALETTE } from './motion';

export interface RideHandles {
  group: THREE.Group;
  beads: THREE.Mesh[];
  needle: THREE.Mesh;
  handlebar: THREE.Group;
  umbrella: THREE.Group;
}

/** 摇弧曲线（pivot 为原点，向下张开） */
function rockerCurve(radius: number, arcHalf: number): THREE.CatmullRomCurve3 {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 28; i++) {
    const t = -arcHalf + (i / 28) * arcHalf * 2;
    pts.push(new THREE.Vector3(0, -Math.cos(t) * radius, Math.sin(t) * radius));
  }
  return new THREE.CatmullRomCurve3(pts);
}

/** 伞面纹理：玄红金色放射条 */
function umbrellaTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const sectors = 16;
  for (let i = 0; i < sectors; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#8c1f18' : '#d9a44c';
    ctx.fillRect((i * 512) / sectors, 0, 512 / sectors + 1, 128);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.14)';
  for (let i = 0; i < sectors; i++) {
    ctx.fillRect((i * 512) / sectors, 0, 2, 128);
  }
  ctx.fillStyle = 'rgba(255,235,180,0.16)';
  ctx.fillRect(0, 0, 512, 18);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

export function buildRide(): RideHandles {
  const group = new THREE.Group();
  const wool = woolTexture();
  const plasticLight = plasticWearTexture('#ded5c2');
  const plasticDark = plasticWearTexture('#3d3a40');
  const velvetTex = velvetTexture();
  const bronzeTex = bronzeTexture();

  const woolMat = new THREE.MeshStandardMaterial({ map: wool, color: 0xf5efe3, roughness: 0.92, metalness: 0, envMapIntensity: 0.45, bumpMap: wool, bumpScale: 0.9 });
  const plasticMat = new THREE.MeshStandardMaterial({ map: plasticLight, color: 0xf0e9da, roughness: 0.52, metalness: 0.08, envMapIntensity: 0.7 });
  const plasticDarkMat = new THREE.MeshStandardMaterial({ map: plasticDark, color: 0x6a6670, roughness: 0.55, metalness: 0.12, envMapIntensity: 0.7 });
  const velvetMat = new THREE.MeshStandardMaterial({ map: velvetTex, color: 0x8c2620, roughness: 0.9, metalness: 0, envMapIntensity: 0.3 });
  const bronzeMat = new THREE.MeshStandardMaterial({ map: bronzeTex, metalness: 0.85, roughness: 0.42, envMapIntensity: 1.1 });

  // —— 摇弧（两条）——
  const rockerR = 0.55;
  for (const side of [-1, 1] as const) {
    const curve = rockerCurve(rockerR, 1.02);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 42, 0.05, 12, false), plasticDarkMat);
    tube.position.set(side * 0.27, 0, 0);
    tube.castShadow = true;
    tube.receiveShadow = true;
    group.add(tube);
    for (const t of [-1.02, 1.02] as const) {
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), plasticMat);
      cap.position.set(side * 0.27, -Math.cos(t) * rockerR, Math.sin(t) * rockerR);
      group.add(cap);
    }
  }

  // —— 下板 ——
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.05, 0.78), plasticMat);
  plate.position.set(0, -0.4, 0);
  plate.castShadow = true;
  plate.receiveShadow = true;
  group.add(plate);

  // —— 羊身 ——
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 36), woolMat);
  body.scale.set(0.4, 0.37, 0.5);
  body.position.set(0, 0.02, -0.1);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // 羊毛下的灰塑料壳边
  const bellyShell = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), plasticMat);
  bellyShell.scale.set(0.37, 0.3, 0.46);
  bellyShell.position.set(0, -0.09, -0.1);
  group.add(bellyShell);

  // —— 羊头 ——
  const head = new THREE.Group();
  head.position.set(0, 0.32, 0.42);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.2, 40, 30), woolMat);
  skull.castShadow = true;
  head.add(skull);
  for (const [x, y, z, s] of [[0, 0.19, -0.02, 0.075], [-0.075, 0.15, -0.03, 0.06], [0.075, 0.15, -0.03, 0.06]] as const) {
    const tuft = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), woolMat);
    tuft.scale.setScalar(s);
    tuft.position.set(x, y, z);
    head.add(tuft);
  }
  const earGeo = new THREE.SphereGeometry(0.085, 18, 14);
  for (const side of [-1, 1] as const) {
    const ear = new THREE.Mesh(earGeo, woolMat);
    ear.scale.set(1, 0.42, 1.35);
    ear.position.set(side * 0.2, 0.1, 0.02);
    ear.rotation.z = side * -0.55;
    ear.castShadow = true;
    head.add(ear);
  }
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x2a2118, roughness: 0.28, envMapIntensity: 0.6 });
  for (const side of [-1, 1] as const) {
    const white = new THREE.Mesh(new THREE.SphereGeometry(0.062, 20, 16), new THREE.MeshStandardMaterial({ color: 0xfdfaf2, roughness: 0.35, envMapIntensity: 0.5 }));
    white.scale.set(1, 1.05, 0.55);
    white.position.set(side * 0.088, 0.045, 0.165);
    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.032, 16, 12), eyeMat);
    iris.scale.set(1, 1, 0.4);
    iris.position.set(side * 0.088, 0.05, 0.2);
    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.009, 8, 8), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 1.6 }));
    glint.position.set(side * 0.082, 0.07, 0.215);
    head.add(white, iris, glint);
  }
  const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.085, 24, 18), new THREE.MeshStandardMaterial({ color: 0xcde0a8, roughness: 0.62, envMapIntensity: 0.45 }));
  muzzle.scale.set(1.25, 0.72, 0.78);
  muzzle.position.set(0, -0.06, 0.165);
  head.add(muzzle);
  for (const side of [-1, 1] as const) {
    const nostril = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 8), new THREE.MeshStandardMaterial({ color: 0x4a3826, roughness: 0.7 }));
    nostril.position.set(side * 0.026, -0.045, 0.225);
    head.add(nostril);
  }
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.011, 8, 20, Math.PI), new THREE.MeshStandardMaterial({ color: 0xd86a68, roughness: 0.5 }));
  mouth.position.set(0, -0.105, 0.205);
  mouth.rotation.x = 0.5;
  head.add(mouth);
  for (const side of [-1, 1] as const) {
    const blush = new THREE.Mesh(new THREE.CircleGeometry(0.028, 16), new THREE.MeshBasicMaterial({ color: 0xe89a8a, transparent: true, opacity: 0.55 }));
    blush.position.set(side * 0.13, -0.02, 0.155);
    blush.rotation.y = side * 0.55;
    head.add(blush);
  }
  group.add(head);

  // —— 羊腿 ——
  const legGeo = new THREE.CapsuleGeometry(0.07, 0.14, 6, 14);
  for (const [x, z] of [[-0.2, -0.3], [0.2, -0.3], [-0.2, 0.16], [0.2, 0.16]] as const) {
    const leg = new THREE.Mesh(legGeo, woolMat);
    leg.position.set(x, -0.26, z);
    leg.castShadow = true;
    const hoof = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 10), plasticMat);
    hoof.scale.set(1, 0.6, 1.1);
    hoof.position.set(x, -0.35, z);
    group.add(leg, hoof);
  }

  // —— 鞍座垫 ——
  const cushion = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 20), velvetMat);
  cushion.scale.set(0.3, 0.085, 0.34);
  cushion.position.set(0, 0.36, -0.06);
  cushion.castShadow = true;
  cushion.receiveShadow = true;
  group.add(cushion);

  // —— 扶手 ——
  const handlebar = new THREE.Group();
  const barCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.26, 0.5, 0.16),
    new THREE.Vector3(-0.1, 0.56, 0.24),
    new THREE.Vector3(0, 0.58, 0.26),
    new THREE.Vector3(0.1, 0.56, 0.24),
    new THREE.Vector3(0.26, 0.5, 0.16),
  ]);
  const bar = new THREE.Mesh(new THREE.TubeGeometry(barCurve, 40, 0.028, 12), bronzeMat);
  bar.castShadow = true;
  handlebar.add(bar);
  for (const side of [-1, 1] as const) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.026, 0.32, 10), bronzeMat);
    pole.position.set(side * 0.26, 0.32, 0.14);
    pole.rotation.x = 0.32;
    handlebar.add(pole);
    const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.09, 8, 12), plasticMat);
    grip.position.set(side * 0.26, 0.5, 0.16);
    grip.rotation.z = side * 1.35;
    handlebar.add(grip);
  }
  group.add(handlebar);

  // —— 仪表台：圆形速度计 + 指针 ——
  const gauge = new THREE.Group();
  gauge.position.set(0, 0.6, 0.255);
  gauge.rotation.x = -0.5;
  const gaugeRim = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.014, 10, 24), bronzeMat);
  const gaugeFace = new THREE.Mesh(new THREE.CircleGeometry(0.05, 24), new THREE.MeshStandardMaterial({ color: 0xf2e9d4, roughness: 0.4, emissive: 0x322a1a, emissiveIntensity: 0.35 }));
  gaugeFace.position.z = -0.004;
  const needle = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.042, 0.004), new THREE.MeshStandardMaterial({ color: 0xb02a20, roughness: 0.4 }));
  needle.position.set(0, 0.02, 0.002);
  gauge.add(gaugeRim, gaugeFace, needle);
  group.add(gauge);

  // —— 帝后伞：玄红金纹遮阳伞 ——
  const umbrella = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.03, 0.92, 10), bronzeMat);
  pole.position.set(0, 0.78, -0.4);
  pole.castShadow = true;
  umbrella.add(pole);
  const canopyTex = umbrellaTexture();
  const canopyGeo = new THREE.SphereGeometry(0.46, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.34);
  const canopy = new THREE.Mesh(canopyGeo, new THREE.MeshStandardMaterial({ map: canopyTex, roughness: 0.55, side: THREE.DoubleSide, envMapIntensity: 0.55 }));
  canopy.scale.set(1, 0.55, 1);
  canopy.position.set(0, 1.2, -0.4);
  canopy.castShadow = true;
  umbrella.add(canopy);
  const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.045, 0), new THREE.MeshStandardMaterial({ map: bronzeTex, metalness: 0.9, roughness: 0.3, envMapIntensity: 1.4, color: 0xe3bd6a }));
  finial.position.set(0, 1.44, -0.4);
  umbrella.add(finial);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.016, 10, 40), new THREE.MeshStandardMaterial({ map: bronzeTex, metalness: 0.9, roughness: 0.3, envMapIntensity: 1.4, color: 0xe3bd6a }));
  rim.rotation.x = Math.PI / 2;
  rim.position.set(0, 1.2, -0.4);
  umbrella.add(rim);
  group.add(umbrella);

  // —— 彩灯（18 珠）——
  const beads: THREE.Mesh[] = [];
  const addBead = (x: number, y: number, z: number, scale = 0.026) => {
    const color = LED_PALETTE[beads.length % LED_PALETTE.length];
    const mat = new THREE.MeshStandardMaterial({ color: 0x1a1512, emissive: new THREE.Color(color), emissiveIntensity: 0.15, roughness: 0.35, metalness: 0 });
    const bead = new THREE.Mesh(new THREE.SphereGeometry(scale * 1.28, 14, 12), mat);
    bead.position.set(x, y, z);
    bead.userData.baseColor = color;
    beads.push(bead);
    group.add(bead);
    return bead;
  };
  // 身体腰圈 8 珠
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    addBead(Math.cos(a) * 0.375, -0.02, -0.1 + Math.sin(a) * 0.47);
  }
  // 伞沿 5 珠
  for (let i = 0; i < 5; i++) {
    const a = -0.9 + (i / 4) * 1.8;
    addBead(Math.cos(a) * 0.46, 1.2, -0.4 + Math.sin(a) * 0.46, 0.023);
  }
  // 扶手把手 2 珠
  addBead(-0.26, 0.57, 0.18, 0.02);
  addBead(0.26, 0.57, 0.18, 0.02);
  // 摇弧前端 3 珠
  for (let i = 0; i < 3; i++) {
    addBead(-0.27 + i * 0.27, -0.46, 0.48, 0.022);
  }

  // —— 后备马达 ——
  const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.16, 16), bronzeMat);
  motor.rotation.x = Math.PI / 2;
  motor.position.set(0, 0.06, -0.58);
  const motorCap = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 10), plasticDarkMat);
  motorCap.position.set(0, 0.06, -0.68);
  group.add(motor, motorCap);

  group.traverse((o) => {
    if (o instanceof THREE.Mesh) o.receiveShadow = true;
  });

  return { group, beads, needle, handlebar, umbrella };
}
