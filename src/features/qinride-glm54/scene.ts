// 主编排：灯、相机、非线性摇动、投币、声音开关，全部从这里进出。
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RideAudio } from './audio';
import { createEmperor } from './emperor';
import { createPalace } from './palace';
import { createPost, type PostChain } from './post';
import { createRide } from './ride';
import type { RideStats, SceneHandle, SceneOptions } from './types';
import { clamp, damp, easeInOutCubic, easeOutBack, fbm1, noise1 } from './util';

const PAL = { hemi: 0x3a4358, hemiGround: 0x1a120c, key: 0xffd9a8, door: 0x9fc0ea };

/** 摇摇车「电机凸轮」：主频 + 倍频 + 噪声，非线性不循环 */
function motorAngle(t: number, amplitude: number): number {
  const base = Math.sin(t * 2.05) * 0.9;                       // 主摇
  const harmonic = Math.sin(t * 4.1 + 1.2) * 0.22;             // 二倍频颠簸
  const wobble = fbm1(t * 0.9) * 0.18;                          // 电机没劲儿的不匀
  const snap = Math.pow(Math.max(0, Math.sin(t * 1.025 - 0.8)), 6) * 0.1; // 回弹急促
  return (base + harmonic + wobble + snap) * amplitude * 0.30;
}

export function createQinRideScene(canvas: HTMLCanvasElement, options: SceneOptions = {}): SceneHandle {
  const intro = options.intro ?? true;

  // ---------- 渲染器 ----------
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  // ---------- 场景与相机 ----------
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x07060a);
  scene.fog = new THREE.FogExp2(0x0a0810, 0.028);

  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 120);
  const CAM_HOME = new THREE.Vector3(3.4, 3.6, -5.4);
  const CAM_TARGET = new THREE.Vector3(0, 3.45, -10.5);
  const CAM_START = new THREE.Vector3(1.2, 1.7, 12.5);
  // 验证用：?cam=x,y,z&t=tx,ty,tz 直接摆机位（跳过开场推镜）
  const camParam = new URLSearchParams(window.location.search).get('cam');
  const tgtParam = new URLSearchParams(window.location.search).get('t');
  let paramCam = false;
  if (camParam) {
    const p = camParam.split(',').map(Number);
    const q = (tgtParam ?? '').split(',').map(Number);
    if (p.length === 3 && p.every((n) => Number.isFinite(n))) {
      CAM_HOME.set(p[0], p[1], p[2]);
      if (q.length === 3 && q.every((n) => Number.isFinite(n))) CAM_TARGET.set(q[0], q[1], q[2]);
      paramCam = true;
    }
  }
  camera.position.copy(intro && !paramCam ? CAM_START : CAM_HOME);
  camera.lookAt(CAM_TARGET);

  // ---------- 环境反射（离线程序化） ----------
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.22;

  // ---------- 展品 ----------
  const palace = createPalace();
  scene.add(palace.root);
  const ride = createRide();
  ride.root.position.set(palace.rideCenter.x, palace.rideCenter.y, palace.rideCenter.z);
  scene.add(ride.root);
  const emperor = createEmperor({
    handleY: ride.gripPos.y - ride.seatPos.y,
    handleZ: ride.gripPos.z - ride.seatPos.z,
  });
  emperor.root.position.set(0, ride.seatPos.y, ride.seatPos.z);
  ride.pivot.add(emperor.root);

  // ---------- 灯光 ----------
  const hemi = new THREE.HemisphereLight(PAL.hemi, PAL.hemiGround, 0.65);
  scene.add(hemi);
  const key = new THREE.SpotLight(PAL.key, 330, 32, 0.62, 0.5, 1.6);
  key.position.set(1.6, 11.2, -8.2);
  key.target.position.set(0, 1.8, -10.5);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.bias = -0.0004;
  key.shadow.camera.near = 4;
  key.shadow.camera.far = 26;
  scene.add(key);
  scene.add(key.target);
  // 门口冷光：从门缝斜切进来
  const doorLight = new THREE.SpotLight(PAL.door, 80, 30, 0.34, 0.8, 1.4);
  doorLight.position.set(0, 5.2, -18.8);
  doorLight.target.position.set(0, 0.6, -5.5);
  scene.add(doorLight);
  scene.add(doorLight.target);
  // 正面补一块很弱的面光，别让正脸死黑
  const fill = new THREE.DirectionalLight(0x8fa4c8, 0.45);
  fill.position.set(-4, 5, 8);
  scene.add(fill);
  // 给陛下面门打一盏侧向暖光：冕板挡掉头顶主光，侧光才显出雕出来的骨相
  const faceLight = new THREE.SpotLight(0xffd9a8, 42, 16, 0.42, 0.8, 1.5);
  faceLight.position.set(-2.4, 5.3, -7.6);
  faceLight.target.position.set(0, 4.1, -10.5);
  scene.add(faceLight);
  scene.add(faceLight.target);

  // ---------- 控制 ----------
  let controls: OrbitControls | null = null;
  const enableControls = (): Promise<OrbitControls> => {
    if (controls) return Promise.resolve(controls);
    return import('three/addons/controls/OrbitControls.js').then(({ OrbitControls: OC }) => {
      const c = new OC(camera, canvas);
      c.target.copy(CAM_TARGET);
      c.enableDamping = true;
      c.dampingFactor = 0.06;
      c.minDistance = 1.6;
      c.maxDistance = 14;
      c.minPolarAngle = 0.5;
      c.maxPolarAngle = 1.52;
      c.autoRotate = true;
      c.autoRotateSpeed = 0.5;
      c.update();
      controls = c;
      return c;
    });
  };
  let controlsReady = false;
  if (!intro || paramCam) {
    void enableControls().then(() => { controlsReady = true; });
  }

  // ---------- 后期 ----------
  let pixelRatio = Math.min(window.devicePixelRatio || 1, 1.75);
  let post: PostChain = createPost(renderer, scene, camera, canvas.clientWidth || 1280, canvas.clientHeight || 720, pixelRatio);
  const ssaoOK = (() => {
    // SSAO 参数对场景尺度敏感：默认退掉，?ao=1 时才开，保证流畅与稳定
    return new URLSearchParams(window.location.search).has('ao');
  })();
  post.setSSAO(ssaoOK);

  const resize = (): void => {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    pixelRatio = Math.min(window.devicePixelRatio || 1, 1.75);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    post.setSize(w, h);
  };
  resize();
  window.addEventListener('resize', resize);

  // ---------- 声音 ----------
  const audio = new RideAudio();
  let coins = 0;
  let coinAt = -10;
  const insertCoin = (): void => {
    coins++;
    coinAt = clock.elapsedTime;
    audio.coin();
    audio.playMusic();
    ride.insertCoin(clock.elapsedTime);
  };

  // ---------- 主循环状态 ----------
  const clock = new THREE.Clock();
  let swing = 0;            // 当前摇角（弧度）
  let amplitude = 0.16;     // 当前摇幅系数（投币后 → 1）
  let ampTarget = 0.16;
  let bouncePhase = 0;
  let running = true;
  let fps = 60;
  const tickCbs: Array<(s: RideStats) => void> = [];
  let tickAcc = 0;

  const onTick = (cb: (s: RideStats) => void) => { tickCbs.push(cb); };

  const stats = (): RideStats => ({ fps, swing, coins });

  let rafId = 0;
  const animate = (): void => {
    if (!running) return;
    rafId = requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.1);
    const t = clock.elapsedTime;
    fps = damp(fps, 1 / Math.max(dt, 1e-4), 2, dt);

    // 投币后的渐强：快进慢出，还带一点过冲
    const sinceCoin = t - coinAt;
    if (sinceCoin < 6) {
      const ramp = easeOutBack(clamp(sinceCoin / 1.8, 0, 1));
      const settle = sinceCoin > 4.5 ? 1 - easeInOutCubic((sinceCoin - 4.5) / 1.5) * 0 : 1;
      ampTarget = 0.16 + (1 - 0.16) * ramp * settle;
    } else if (coins > 0) {
      ampTarget = 1;
    }

    // 非线性摇动
    swing = motorAngle(t, amplitude);
    amplitude = damp(amplitude, ampTarget, 1.6, dt);
    // 弹簧上下颤（与摇动反相，挤压感）
    bouncePhase = Math.sin(t * 4.1 + 0.9);
    const bounce = bouncePhase * amplitude * 0.016;
    ride.pivot.rotation.x = swing;
    ride.pivot.position.y = 0.58 + bounce;
    // 整组微仰头（电机装歪的劲儿）
    ride.pivot.rotation.z = noise1(t * 0.6) * 0.018 * amplitude;

    ride.update(dt, t, swing, amplitude);
    emperor.update(dt, t, swing, amplitude);
    palace.update(dt, t);

    // 陛下台前的兵马俑式肃穆灯光明灭（略）
    key.intensity = 260 * (0.94 + noise1(t * 3.3) * 0.06);

    // 开场推镜：门口 → 展品侧前，缓入
    if (intro && !paramCam && t < 7.5) {
      const u = easeInOutCubic(clamp(t / 7.0, 0, 1));
      camera.position.lerpVectors(CAM_START, CAM_HOME, u);
      camera.position.y += Math.sin(u * Math.PI) * 0.6;
      camera.lookAt(CAM_TARGET);
      if (u >= 1 && !controlsReady) {
        void enableControls().then(() => { controlsReady = true; });
      }
    } else if (controls) {
      controls.update();
    }

    post.update(t);
    post.composer.render();

    tickAcc += dt;
    if (tickAcc > 0.5) {
      tickAcc = 0;
      const s = stats();
      for (const cb of tickCbs) cb(s);
    }
  };

  // 首次手势：解锁声音 + 激活交互
  const gesture = (): void => {
    audio.start();
    window.removeEventListener('pointerdown', gesture);
    window.removeEventListener('keydown', gesture);
  };
  window.addEventListener('pointerdown', gesture, { passive: true });
  window.addEventListener('keydown', gesture, { passive: true });

  animate();

  return {
    onTick,
    insertCoin,
    setMuted: (m: boolean) => audio.setMuted(m),
    isMuted: () => audio.isMuted(),
    resetView: () => {
      camera.position.copy(CAM_HOME);
      if (controls) { controls.target.copy(CAM_TARGET); controls.update(); }
    },
    stats,
    dispose: () => {
      running = false;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointerdown', gesture);
      window.removeEventListener('keydown', gesture);
      audio.dispose();
      controls?.dispose();
      post.dispose();
      emperor.dispose();
      ride.dispose();
      palace.dispose();
      pmrem.dispose();
      envTex.dispose();
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.geometry?.dispose?.();
        }
      });
      renderer.dispose();
    },
  };
}
