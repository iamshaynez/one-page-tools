/**
 * 《始皇帝的摇摇车》Qwen4-35B-A3B 盲测版 —— 场景入口。
 *
 * 装配顺序：渲染器（ACES + PCF 软阴影）→ PMREM 程序化环境 →
 * 大殿 → 摇摇车 → 皇帝挂上车的座 → 后处理链 → 相机与交互。
 * 主循环里 dt 钳到 50ms，页面藏起来就停帧挂起音频；
 * dispose 把几何、材质、贴图、音频上下文一层层收回。
 *
 * 「路径追踪」的取舍写在 post.ts 开头：高质量 PBR + GTAO + Bloom
 * + 颗粒暗角逼近那种质感，而不是真的逐帧追光线。
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { SceneHandle } from './types';
import { RockEngine } from './kinematics';
import { AudioEngine } from './audio';
import { buildRide } from './ride';
import { buildEmperor } from './emperor';
import { buildPalace } from './palace';
import { createPost, buildEnvironment } from './post';

/** 石台顶面高度（palace 的三级叠涩） */
const PLATFORM_TOP = 0.75;

export function createQinRideScene(canvas: HTMLCanvasElement): SceneHandle {
  // ---------------------------------------------------------------------------
  // 设备档位：触屏/低核数机器关掉 GTAO、降阴影与像素比
  // ---------------------------------------------------------------------------
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const lowPower = coarse || (navigator.hardwareConcurrency ?? 8) <= 4;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  const pixelRatio = Math.min(window.devicePixelRatio || 1, lowPower ? 1.5 : 1.75);
  renderer.setPixelRatio(pixelRatio);
  const width = canvas.clientWidth || window.innerWidth;
  const height = canvas.clientHeight || window.innerHeight;
  renderer.setSize(width, height, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0a0810);
  scene.fog = new THREE.FogExp2(0x0a0810, 0.052);

  const envTexture = buildEnvironment(renderer);
  scene.environment = envTexture;
  scene.environmentIntensity = 0.55;

  // ---------------------------------------------------------------------------
  // 相机与轨道控制：阻尼、限位、极缓自动漂移
  // ---------------------------------------------------------------------------
  const INIT_POS = new THREE.Vector3(2.8, 2.2, 4.4);
  const INIT_TARGET = new THREE.Vector3(0, 1.5, -0.4);
  const camera = new THREE.PerspectiveCamera(46, width / height, 0.05, 60);
  camera.position.copy(INIT_POS);

  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(INIT_TARGET);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.minDistance = 1.6;
  controls.maxDistance = 9.5;
  controls.maxPolarAngle = 1.53; // 不许钻到地板下面
  controls.minPolarAngle = 0.22;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 0.35;
  controls.enablePan = false;
  controls.update();

  let lastInteract = performance.now();
  controls.addEventListener('start', () => {
    lastInteract = performance.now();
    controls.autoRotate = false;
  });

  // ---------------------------------------------------------------------------
  // 灯光：藻井冷光为主，高窗补一盏，炭火与彩灯归各自模块
  // ---------------------------------------------------------------------------
  const hemi = new THREE.HemisphereLight(0x2a3450, 0x140f0a, 0.55);
  scene.add(hemi);

  const keySpot = new THREE.SpotLight(0xcdd8ff, 150, 18, 0.62, 0.75, 1.8);
  keySpot.position.set(0.6, 6.0, 1.8);
  keySpot.target.position.set(0, 1.2, -0.5);
  keySpot.castShadow = true;
  keySpot.shadow.mapSize.setScalar(lowPower ? 1024 : 2048);
  keySpot.shadow.bias = -0.0004;
  keySpot.shadow.normalBias = 0.02;
  keySpot.shadow.camera.near = 1.5;
  keySpot.shadow.camera.far = 14;
  scene.add(keySpot, keySpot.target);

  const caissonGlow = new THREE.PointLight(0x8494d0, 8, 10, 2);
  caissonGlow.position.set(0, 5.6, -0.5);
  scene.add(caissonGlow);

  const windowFill = new THREE.DirectionalLight(0x93a7d8, 0.35);
  windowFill.position.set(-7, 5, 0);
  windowFill.target.position.set(0, 1, -0.5);
  scene.add(windowFill, windowFill.target);

  // ---------------------------------------------------------------------------
  // 装配：大殿 → 摇摇车 → 皇帝
  // ---------------------------------------------------------------------------
  const palace = buildPalace();
  scene.add(palace.group);

  const ride = buildRide();
  ride.group.position.set(0, PLATFORM_TOP, -0.5);
  scene.add(ride.group);

  const emperor = buildEmperor();
  ride.mount.add(emperor.group);

  // ---------------------------------------------------------------------------
  // 运动学与声音
  // ---------------------------------------------------------------------------
  const engine = new RockEngine(20261205);
  const audio = new AudioEngine();

  const post = createPost(renderer, scene, camera, { ao: !lowPower, width, height });

  // ---------------------------------------------------------------------------
  // 交互：首次手势解锁音频
  // ---------------------------------------------------------------------------
  const unlockAudio = (): void => {
    audio.unlock();
    window.removeEventListener('pointerdown', unlockAudio);
    window.removeEventListener('keydown', unlockAudio);
  };
  window.addEventListener('pointerdown', unlockAudio);
  window.addEventListener('keydown', unlockAudio);

  // ---------------------------------------------------------------------------
  // 归位补间
  // ---------------------------------------------------------------------------
  let resetTween: { start: number; fromPos: THREE.Vector3; fromTarget: THREE.Vector3 } | null = null;

  const resetView = (): void => {
    resetTween = {
      start: performance.now(),
      fromPos: camera.position.clone(),
      fromTarget: controls.target.clone(),
    };
  };

  // ---------------------------------------------------------------------------
  // 主循环
  // ---------------------------------------------------------------------------
  let raf = 0;
  let last = performance.now();
  let elapsed = 0;
  let alive = true;

  const loop = (now: number): void => {
    if (!alive) return;
    raf = requestAnimationFrame(loop);
    const dt = Math.min((now - last) / 1000, 0.05); // 帧尖峰钳制
    last = now;
    elapsed += dt;

    const rock = engine.step(dt);
    ride.update(dt, rock, elapsed, engine.running ? engine.runElapsed : -1);
    emperor.update(dt, rock, elapsed);
    palace.update(dt, elapsed);
    audio.update(dt, rock);

    // 归位补间：0.9s ease-in-out
    if (resetTween) {
      const p = Math.min((now - resetTween.start) / 900, 1);
      const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      camera.position.lerpVectors(resetTween.fromPos, INIT_POS, e);
      controls.target.lerpVectors(resetTween.fromTarget, INIT_TARGET, e);
      if (p >= 1) {
        resetTween = null;
        lastInteract = performance.now();
      }
    } else if (now - lastInteract > 7000) {
      controls.autoRotate = true; // 久无操作，相机自己慢慢巡游
    }
    controls.update();

    post.setTime(elapsed);
    post.composer.render();
  };
  raf = requestAnimationFrame(loop);

  // ---------------------------------------------------------------------------
  // 尺寸与可见性
  // ---------------------------------------------------------------------------
  const onResize = (): void => {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    post.setSize(w, h);
  };
  window.addEventListener('resize', onResize);

  const onVisibility = (): void => {
    if (document.visibilityState === 'hidden') {
      audio.suspend();
    } else {
      last = performance.now();
      audio.resume();
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  // ---------------------------------------------------------------------------
  // 句柄
  // ---------------------------------------------------------------------------
  const insertCoin = (): void => {
    engine.insertCoin();
    audio.insertCoin(); // 未解锁时静默无错
    lastInteract = performance.now();
  };

  const setMuted = (muted: boolean): void => {
    audio.setMuted(muted);
  };

  const dispose = (): void => {
    alive = false;
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('pointerdown', unlockAudio);
    window.removeEventListener('keydown', unlockAudio);
    document.removeEventListener('visibilitychange', onVisibility);
    controls.dispose();

    // 几何 / 材质 / 贴图一层层收回
    scene.traverse((obj) => {
      const holder = obj as THREE.Mesh & { geometry?: THREE.BufferGeometry };
      if (holder.geometry) holder.geometry.dispose();
      const mat = (obj as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!mat) return;
      const list = Array.isArray(mat) ? mat : [mat];
      for (const m of list) {
        const rec = m as unknown as Record<string, unknown>;
        for (const key of ['map', 'normalMap', 'roughnessMap', 'clearcoatRoughnessMap', 'emissiveMap', 'alphaMap', 'metalnessMap']) {
          const t = rec[key];
          if (t instanceof THREE.Texture) t.dispose();
        }
        m.dispose();
      }
    });
    envTexture.dispose();
    post.dispose();
    audio.dispose();
    renderer.dispose();
  };

  return { setMuted, insertCoin, resetView, dispose };
}