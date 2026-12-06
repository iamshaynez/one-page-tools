/**
 * Inkling-2-mini 版本 — 秦宫大殿 × 喜羊羊摇摇车，three.js 全程序化沉浸场景。
 * 秦始皇端坐劣质塑料摇摇车，前仰后合；大殿点灯；全 PBR + PMREM + GTAO + Bloom。
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildPalace, updatePalace, type PalaceHandles } from './palace';
import { buildEmperor, type EmperorHandles } from './emperor';
import { buildRide, type RideHandles } from './ride';
import { RideAudio } from './audio';
import { rockState, DampedSpring, ledIntensity, ledModeAt, ROCK } from './motion';

export interface TickInfo {
  state: 'standby' | 'running';
  env: number;
  time: number;
  amp: number;
  theta: number;
  leds: number;
}

export interface SceneOptions {
  onTick?: (info: TickInfo) => void;
  reducedMotion?: boolean;
}

export interface SceneHandle {
  coin: () => void;
  pose: (t: number | null) => void;
  quality: (q: 'high' | 'low') => void;
  snapshot: () => void;
  reset: () => void;
  setSound: (on: boolean) => void;
  view: (px: number, py: number, pz: number, tx?: number, ty?: number, tz?: number) => void;
  stats: () => TickInfo;
  dataUrl: () => string;
  dispose: () => void;
}

const DICE_DAIS_TOP = 0.48;
const RIDE_PIVOT_Y = 0.6;
const RIDE_BASE_Y = DICE_DAIS_TOP + 0.6 + 0.03;

function makeEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const envScene = new THREE.Scene();
  // 渐变穹顶
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#1a1430');
  g.addColorStop(0.42, '#3d2b22');
  g.addColorStop(0.58, '#57402a');
  g.addColorStop(1, '#0a0806');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(40, 32, 24),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide }),
  );
  envScene.add(sky);
  // 暖灯窗
  const warm = new THREE.Mesh(new THREE.PlaneGeometry(7, 9), new THREE.MeshBasicMaterial({ color: 0xffc06a }));
  warm.position.set(-14, 10, -8);
  warm.lookAt(0, 0, 0);
  envScene.add(warm);
  // 冷月窗
  const cool = new THREE.Mesh(new THREE.PlaneGeometry(5, 8), new THREE.MeshBasicMaterial({ color: 0x4a5f9e }));
  cool.position.set(12, 12, 6);
  cool.lookAt(0, 0, 0);
  envScene.add(cool);
  // 低地暖光
  const floorGlow = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.MeshBasicMaterial({ color: 0x2a1c10 }));
  floorGlow.rotation.x = -Math.PI / 2;
  floorGlow.position.y = -2;
  envScene.add(floorGlow);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const out = pmrem.fromScene(envScene, 0.04).texture;
  pmrem.dispose();
  tex.dispose();
  return out;
}

export function createScene(canvas: HTMLCanvasElement, opts: SceneOptions = {}): SceneHandle {
  const reducedMotion = opts.reducedMotion ?? false;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.32;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x080610);
  scene.fog = new THREE.FogExp2(0x0d0912, 0.055);

  const camera = new THREE.PerspectiveCamera(42, (canvas.clientWidth || 1) / (canvas.clientHeight || 1), 0.1, 80);
  camera.position.set(3.7, 2.7, 4.9);

  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 1.45, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.minDistance = 2.1;
  controls.maxDistance = 9.5;
  controls.maxPolarAngle = 1.52;
  controls.minPolarAngle = 0.32;
  controls.enablePan = false;
  controls.autoRotateSpeed = 0.55;

  // 环境反射
  scene.environment = makeEnvironment(renderer);
  scene.environmentIntensity = 0.75;

  // —— 灯光 ——
  const hemi = new THREE.HemisphereLight(0xffe0b8, 0x1c130b, 0.68);
  scene.add(hemi);
  const key = new THREE.SpotLight(0xffc98a, 150, 26, 0.56, 0.62, 1.55);
  key.position.set(3.6, 8.6, 3.4);
  key.target.position.set(0, 1.2, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  key.shadow.camera.near = 2;
  key.shadow.camera.far = 22;
  scene.add(key);
  scene.add(key.target);
  const rim = new THREE.DirectionalLight(0x6f8cff, 1.35);
  rim.position.set(-5.5, 6.5, -6.5);
  scene.add(rim);

  // —— 场景物件 ——
  const palace = buildPalace(scene);
  const ride = buildRide();
  ride.group.position.set(0, RIDE_BASE_Y, 0);
  scene.add(ride.group);

  const emperor = buildEmperor();
  emperor.group.position.set(0, 0.40, -0.03);
  ride.group.add(emperor.group);

  // —— 后期处理 ——
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const gtao = new GTAOPass(scene, camera, canvas.clientWidth || 1024, canvas.clientHeight || 768);
  gtao.output = GTAOPass.OUTPUT.Default;
  gtao.blendIntensity = 0.68;
  gtao.setGBuffer();
  gtao.updateGtaoMaterial({ radius: 0.45, thickness: 0.55, distanceExponent: 1.1 });
  composer.addPass(gtao);
  const bloom = new UnrealBloomPass(new THREE.Vector2(canvas.clientWidth || 1024, canvas.clientHeight || 768), 0.62, 0.6, 0.78);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  // —— 音乐 ——
  const audio = new RideAudio();
  let audioWasRunning = false;

  // —— 动画状态 ——
  const state = {
    t: 0,
    env: 0,
    target: 0,
    runStart: -1,
    overrideTime: null as number | null,
    blinkTimer: 2.4,
    blinkPhase: 0,
    autoRotateIdle: 0,
  };
  let lastTickTime = 0;
  const headSpring = new DampedSpring(46, 7.2);
  const pendantSpring = new DampedSpring(32, 4.8);
  const earSpringL = new DampedSpring(42, 5.6);
  const earSpringR = new DampedSpring(42, 5.6);
  const tasselSprings = emperor.tassels.map(() => new DampedSpring(58, 6.2));
  const reducedFactor = reducedMotion ? 0.45 : 1;

  function updateEnvironment(dt: number): void {
    const rate = state.target > state.env ? 1.9 : 1.35;
    state.env += (state.target - state.env) * (1 - Math.exp(-dt * rate));
    if (state.target === 1 && state.runStart >= 0 && state.t - state.runStart > 55) {
      state.target = 0;
      audio.stop();
    }
    if (state.target === 0 && state.env < 0.02 && audioWasRunning) {
      audio.stop();
      audioWasRunning = false;
    }
  }

  function currentAmp(): number {
    const e = state.env;
    return (ROCK.idleAmp + (ROCK.runAmp - ROCK.idleAmp) * e) * reducedFactor;
  }

  function currentOmega(): number {
    const e = state.env;
    return ROCK.idleOmega + (ROCK.runOmega - ROCK.idleOmega) * e;
  }

  function tick(dt: number): void {
    const t = state.overrideTime ?? state.t;
    const amp = currentAmp();
    const omega = currentOmega();
    const s = rockState(t, amp, omega, 1);

    // 摇摇车本体
    ride.group.rotation.x = s.theta;
    ride.group.rotation.y = s.yaw;
    ride.group.position.y = RIDE_BASE_Y + s.bounce;

    // 皇帝迟滞
    headSpring.update(-s.theta * 0.48, dt);
    emperor.head.rotation.x = headSpring.x;
    emperor.head.rotation.z = Math.sin(t * 0.7) * 0.05 * state.env;
    for (let i = 0; i < emperor.tassels.length; i++) {
      const sp = tasselSprings[i];
      sp.update(-s.theta * 1.5 + Math.sin(t * 2.1 + i * 0.83) * 0.06, dt);
      emperor.tassels[i].rotation.x = sp.x;
    }
    pendantSpring.update(-s.theta * 1.15, dt);
    emperor.pendant.rotation.x = pendantSpring.x;
    earSpringL.update(-s.theta * 0.8 + Math.sin(t * 1.7) * 0.05, dt);
    earSpringR.update(-s.theta * 0.8 + Math.sin(t * 1.7 + 0.9) * 0.05, dt);
    emperor.ears[0].rotation.x = earSpringL.x;
    emperor.ears[1].rotation.x = earSpringR.x;

    // 眨眼
    state.blinkTimer -= dt;
    if (state.blinkTimer <= 0) {
      state.blinkTimer = 2.2 + Math.random() * 2.8;
      state.blinkPhase = 0.16;
    }
    if (state.blinkPhase > 0) {
      state.blinkPhase = Math.max(0, state.blinkPhase - dt);
      const k = state.blinkPhase / 0.16;
      const open = Math.min(1, Math.abs(k - 0.5) * 2.2);
      const sy = 0.25 + 0.75 * open;
      emperor.eyes.lidL.scale.y = sy;
      emperor.eyes.lidR.scale.y = sy;
    } else {
      emperor.eyes.lidL.scale.y = 1;
      emperor.eyes.lidR.scale.y = 1;
    }

    // 伞 + 指针
    ride.umbrella.rotation.x = s.theta * 0.42;
    ride.umbrella.rotation.z = Math.sin(t * 0.9) * 0.02 * state.env;
    ride.needle.rotation.z = 0.95 - state.env * 1.75 + Math.sin(t * 7.3) * 0.06 * state.env;

    // 彩灯
    const phase = t * (0.5 + state.env * 1.9);
    const mode = ledModeAt(t);
    const glow = 0.16 + state.env * 0.84;
    for (let i = 0; i < ride.beads.length; i++) {
      const mat = ride.beads[i].material as THREE.MeshStandardMaterial;
      const v = ledIntensity(mode, phase, i, ride.beads.length, t);
      mat.emissiveIntensity = v * glow * 3.1;
    }

    // 大殿动态
    updatePalace(palace, t, dt);

    // 马达声
    if (state.env > 0.04 && state.target === 1 && state.t - state.runStart < 58) {
      audio.setMotor(state.env);
    }

    // 自动环游：空闲后慢慢转起来
    state.autoRotateIdle += dt;
    controls.autoRotate = !reducedMotion && state.autoRotateIdle > 4 && state.overrideTime === null;

    if (opts.onTick && t - lastTickTime > 0.14) {
      lastTickTime = t;
      opts.onTick({
        state: state.target === 1 ? 'running' : 'standby',
        env: state.env,
        time: t,
        amp,
        theta: s.theta,
        leds: ride.beads.length,
      });
    }
  }

  // —— 交互 ——
  function coin(): void {
    audio.coin();
    if (state.target === 1) {
      state.target = 0;
      audio.stop();
      audioWasRunning = false;
    } else {
      state.target = 1;
      state.runStart = state.t;
      audio.start(state.env);
      audioWasRunning = true;
    }
  }

  function setQuality(q: 'high' | 'low'): void {
    const high = q === 'high';
    gtao.enabled = high;
    bloom.enabled = high;
    renderer.setPixelRatio(high ? Math.min(window.devicePixelRatio, 2) : 1.25);
    composer.setPixelRatio(high ? Math.min(window.devicePixelRatio, 2) : 1.25);
    composer.setSize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight);
  }

  function snapshot(): void {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    const prevPR = renderer.getPixelRatio();
    const newPR = Math.min(window.devicePixelRatio, 2.5);
    renderer.setPixelRatio(newPR);
    composer.setPixelRatio(newPR);
    composer.setSize(w, h);
    composer.render();
    const url = canvas.toDataURL('image/png');
    renderer.setPixelRatio(prevPR);
    composer.setPixelRatio(prevPR);
    composer.setSize(w, h);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'qinride-inkling-2-mini.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function reset(): void {
    camera.position.set(3.7, 2.7, 4.9);
    controls.target.set(0, 1.45, 0);
    controls.update();
    state.autoRotateIdle = 0;
  }

  function view(px: number, py: number, pz: number, tx = 0, ty = 1.45, tz = 0): void {
    camera.position.set(px, py, pz);
    controls.target.set(tx, ty, tz);
    controls.update();
    state.autoRotateIdle = 0;
  }

  function pose(t: number | null): void {
    state.overrideTime = t;
  }

  function stats(): TickInfo {
    const amp = currentAmp();
    const s = rockState(state.t, amp, currentOmega(), 1);
    return {
      state: state.target === 1 ? 'running' : 'standby',
      env: state.env,
      time: state.t,
      amp,
      theta: s.theta,
      leds: ride.beads.length,
    };
  }

  function dataUrl(): string {
    composer.render();
    return canvas.toDataURL('image/png');
  }

  function setSound(on: boolean): void {
    audio.toggle(on);
  }

  function onPointerStart(): void {
    state.autoRotateIdle = 0;
  }
  canvas.addEventListener('pointerdown', onPointerStart);
  canvas.addEventListener('wheel', onPointerStart, { passive: true });

  function onResize(): void {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
  }
  window.addEventListener('resize', onResize);

  // —— 主循环 ——
  let raf = 0;
  const clock = new THREE.Clock();
  function frame(): void {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), 0.05);
    state.t += dt;
    updateEnvironment(dt);
    tick(dt);
    controls.update();
    composer.render();
  }
  frame();

  function dispose(): void {
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', onResize);
    canvas.removeEventListener('pointerdown', onPointerStart);
    canvas.removeEventListener('wheel', onPointerStart);
    controls.dispose();
    audio.dispose();
    composer.dispose();
    renderer.dispose();
    scene.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Points) {
        const geo = o.geometry as THREE.BufferGeometry;
        geo.dispose();
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          const mat = m as THREE.MeshStandardMaterial;
          for (const key of ['map', 'bumpMap', 'roughnessMap', 'emissiveMap', 'normalMap'] as const) {
            const t = mat[key] as THREE.Texture | null;
            if (t) t.dispose();
          }
          m.dispose();
        }
      }
    });
    scene.environment?.dispose();
  }

  return {
    coin,
    pose,
    quality: setQuality,
    snapshot,
    reset,
    setSound,
    view,
    stats,
    dataUrl,
    dispose,
  };
}
