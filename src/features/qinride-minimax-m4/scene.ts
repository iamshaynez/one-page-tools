/**
 * 《始皇帝的摇摇车》MiniMax M4 版 — 场景入口
 *
 * 渲染器、灯光、镜头、仿真与绘制的总装。页面只管按钮，别的都在这里。
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ToyAudio } from './audio';
import { EMPEROR, PAL, QUALITY_LABELS, type Quality, RIDE, RIDE_ORIGIN, RIDE_SCALE, RUN_SECONDS, VIEWS, type ViewName } from './config';
import { buildEmperor } from './emperor';
import { buildFx } from './fx';
import { FollowSim, RideSim } from './kinematics';
import { EIGHTH } from './melody';
import { buildPalace } from './palace';
import { Post } from './post';
import { buildRide } from './ride';
import { makeTextures } from './textures';

export interface QinrideM4Options {
  onReady?: () => void;
  onError?: (message: string) => void;
  /** 运行状态变化（投币 / 停下 / 剩余秒数整数变化） */
  onState?: (running: boolean, secondsLeft: number) => void;
  onQuality?: (label: string) => void;
}

export interface QinrideM4Handle {
  /** 投币：第一次开始摇并放儿歌，之后每投一枚加一把劲 */
  insertCoin(): void;
  setMuted(muted: boolean): void;
  cycleQuality(): void;
  setView(view: ViewName): void;
  dispose(): void;
}

const NOOP: QinrideM4Handle = {
  insertCoin() {},
  setMuted() {},
  cycleQuality() {},
  setView() {},
  dispose() {},
};

export function mountQinrideM4(canvas: HTMLCanvasElement, opts: QinrideM4Options = {}): QinrideM4Handle {
  try {
    return mount(canvas, opts);
  } catch (err) {
    opts.onError?.(err instanceof Error ? err.message : String(err));
    return NOOP;
  }
}

function mount(canvas: HTMLCanvasElement, opts: QinrideM4Options): QinrideM4Handle {
  // —— 渲染器（three r180 只支持 WebGL2，建不起来会抛错，外层兜住）——
  const coarse = matchMedia('(pointer: coarse)').matches || Math.min(window.innerWidth, window.innerHeight) < 620;
  const maxAniso = 8;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const tex = makeTextures(coarse ? 0.5 : 1, Math.min(maxAniso, renderer.capabilities.getMaxAnisotropy()));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PAL.fog);
  scene.fog = new THREE.FogExp2(PAL.fog, 0.033);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromEquirectangular(tex.env);
  pmrem.dispose();
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.55;

  // —— 灯光：暖主光（投影）+ 冷补光 + 天光 ——
  const hemi = new THREE.HemisphereLight('#6a443c', '#1a0e0b', 1.3);
  scene.add(hemi);
  const key = new THREE.DirectionalLight('#ffd2a4', 2.05);
  key.position.set(-5.2, 10.5, 8.6);
  key.target.position.set(0, 1.3, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(coarse ? 1024 : 2048, coarse ? 1024 : 2048);
  const sc = key.shadow.camera;
  sc.left = -6;
  sc.right = 6;
  sc.top = 5.5;
  sc.bottom = -4.5;
  sc.near = 3;
  sc.far = 28;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.025;
  key.shadow.radius = 3.5;
  scene.add(key, key.target);
  const fill = new THREE.DirectionalLight('#8fb0e6', 0.75);
  fill.position.set(7, 5, -6);
  scene.add(fill);
  const sky = new THREE.PointLight('#ffcf9a', 34, 18, 2);
  sky.position.set(0, 7.6, 0.3);
  scene.add(sky);

  // —— 物件 ——
  const palace = buildPalace(tex);
  scene.add(palace.root);
  const ride = buildRide(tex);
  ride.root.position.set(RIDE_ORIGIN[0], RIDE_ORIGIN[1], RIDE_ORIGIN[2]);
  ride.root.scale.setScalar(RIDE_SCALE);
  scene.add(ride.root);
  const emperor = buildEmperor(tex);
  emperor.root.position.set(EMPEROR.hip[0], EMPEROR.hip[1] - RIDE.pivotY, EMPEROR.hip[2]);
  emperor.root.scale.setScalar(1 / RIDE_SCALE);
  ride.rocker.add(emperor.root);
  const fx = buildFx(tex);

  // —— 镜头 ——
  const camera = new THREE.PerspectiveCamera(VIEWS.hall.fov, 1, 0.1, 90);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.enablePan = false;
  controls.rotateSpeed = 0.45;
  controls.zoomSpeed = 0.6;
  controls.minDistance = 2.1;
  controls.maxDistance = 13;
  controls.minPolarAngle = 0.3;
  controls.maxPolarAngle = 2.2;
  controls.minAzimuthAngle = -1.25;
  controls.maxAzimuthAngle = 1.25;

  const viewFor = (name: ViewName): { pos: THREE.Vector3; target: THREE.Vector3; fov: number } => {
    const v = VIEWS[name];
    const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
    const portrait = aspect < 1;
    const pos = new THREE.Vector3(v.pos[0], v.pos[1], v.pos[2]);
    const target = new THREE.Vector3(v.target[0], v.target[1], v.target[2]);
    if (portrait && name === 'hall') {
      // 竖屏：横向视野窄，退到能看见整台车和台基边沿的距离
      pos.set(0.25, 1.9, 7.0);
    }
    return { pos, target, fov: v.fov + (portrait ? 8 : 0) };
  };

  let viewAnim: {
    t: number;
    fromPos: THREE.Vector3;
    toPos: THREE.Vector3;
    fromTarget: THREE.Vector3;
    toTarget: THREE.Vector3;
    fromFov: number;
    toFov: number;
  } | null = null;
  let currentView: ViewName = 'hall';
  let userMoved = false;
  controls.addEventListener('start', () => {
    userMoved = true;
  });

  const snapView = (name: ViewName): void => {
    const v = viewFor(name);
    camera.position.copy(v.pos);
    controls.target.copy(v.target);
    camera.fov = v.fov;
    camera.updateProjectionMatrix();
    controls.update();
  };
  snapView('hall');

  // —— 后期 ——
  let quality: Quality = coarse ? 1 : 2;
  const post = new Post(renderer, scene, fx.scene, camera, 4, 4, coarse ? 0 : 4);
  post.setQuality(quality);

  const maxPr = Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2);
  let pr = Math.min(maxPr, coarse ? 1.25 : 1.5);
  const minPr = 0.6;
  const applySize = (): void => {
    const w = Math.max(1, canvas.clientWidth);
    const h = Math.max(1, canvas.clientHeight);
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    post.setSize(w, h, pr);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  applySize();
  const onResize = (): void => {
    applySize();
    if (!viewAnim && !userMoved) snapView(currentView);
  };
  window.addEventListener('resize', onResize);

  const onLost = (e: Event): void => {
    e.preventDefault();
    cancelAnimationFrame(raf);
    opts.onError?.('显卡上下文丢失，请刷新页面');
  };
  canvas.addEventListener('webglcontextlost', onLost);

  // —— 仿真与声音 ——
  const sim = new RideSim();
  const follow = new FollowSim();
  const audio = new ToyAudio();
  let running = false;
  let runLeft = 0;
  let lastSec = -1;
  let muted = false;
  let disposed = false;

  const notify = (): void => {
    const sec = Math.max(0, Math.ceil(runLeft));
    opts.onState?.(running, sec);
    lastSec = sec;
  };

  const insertCoin = (): void => {
    audio.unlock();
    audio.setMuted(muted);
    audio.coin();
    ride.insertCoin();
    if (!running) {
      running = true;
      runLeft = RUN_SECONDS;
      sim.setRunning(true);
      sim.insertCoin();
      audio.startMusic();
    } else {
      sim.insertCoin();
    }
    notify();
  };

  const setMuted = (m: boolean): void => {
    muted = m;
    audio.setMuted(m);
  };

  const cycleQuality = (): void => {
    quality = ((quality + 2) % 3) as Quality;
    post.setQuality(quality);
    opts.onQuality?.(QUALITY_LABELS[quality]);
  };

  const setView = (name: ViewName): void => {
    currentView = name;
    userMoved = false;
    const v = viewFor(name);
    viewAnim = {
      t: 0,
      fromPos: camera.position.clone(),
      toPos: v.pos,
      fromTarget: controls.target.clone(),
      toTarget: v.target,
      fromFov: camera.fov,
      toFov: v.fov,
    };
  };

  // —— 主循环 ——
  let raf = 0;
  let last = performance.now();
  let time = 0;
  let ema = 1 / 60;
  let frames = 0;
  let ready = false;

  const frame = (now: number): void => {
    if (disposed) return;
    raf = requestAnimationFrame(frame);
    const raw = (now - last) / 1000;
    last = now;
    const dt = Math.min(Math.max(raw, 0), 0.05);
    time += dt;

    if (running) {
      runLeft -= dt;
      if (runLeft <= 0) {
        running = false;
        runLeft = 0;
        sim.setRunning(false);
        audio.stopMusic();
        notify();
      } else if (Math.ceil(runLeft) !== lastSec) {
        notify();
      }
    }

    const rf = sim.step(dt);
    const ff = follow.step(dt, rf);
    const beat = audio.beat() ?? time / EIGHTH;
    ride.apply(rf, ff, time, beat, running);
    emperor.apply(ff, time, emperor.gripL, emperor.gripR, rf.theta);
    palace.update(time, rf);
    fx.update(time, pr);
    audio.setMotor(running ? rf.run * (0.35 + 0.65 * Math.min(Math.abs(rf.omega) / 1.6, 1)) : 0);

    if (viewAnim) {
      viewAnim.t = Math.min(1, viewAnim.t + dt / 1.5);
      const k = viewAnim.t;
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      camera.position.lerpVectors(viewAnim.fromPos, viewAnim.toPos, e);
      controls.target.lerpVectors(viewAnim.fromTarget, viewAnim.toTarget, e);
      camera.fov = viewAnim.fromFov + (viewAnim.toFov - viewAnim.fromFov) * e;
      camera.updateProjectionMatrix();
      if (viewAnim.t >= 1) viewAnim = null;
    }
    controls.update();
    if (camera.position.y < 0.3) camera.position.y = 0.3;
    // 梦核：镜头像呼吸一样微微浮动
    camera.rotateX(0.0032 * Math.sin(time * 0.31));
    camera.rotateY(0.0045 * Math.sin(time * 0.23 + 1.1));

    post.render(dt, time);

    if (!ready) {
      ready = true;
      opts.onReady?.();
    }

    // 自适应：持续掉帧就降像素比，降到底还不行就降画质档
    if (raw > 0 && raw < 0.5) ema = ema * 0.94 + raw * 0.06;
    if (++frames % 90 === 0 && ema > 1 / 30) {
      if (pr > minPr + 1e-3) {
        pr = Math.max(minPr, pr - 0.15);
        applySize();
        ema = 1 / 60;
      } else if (quality > 0) {
        quality = (quality - 1) as Quality;
        post.setQuality(quality);
        opts.onQuality?.(QUALITY_LABELS[quality]);
        ema = 1 / 60;
      }
    }
  };
  raf = requestAnimationFrame(frame);

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', onResize);
    canvas.removeEventListener('webglcontextlost', onLost);
    controls.dispose();
    audio.dispose();
    post.dispose();
    fx.dispose();
    emperor.dispose();
    ride.dispose();
    palace.dispose();
    tex.dispose();
    envRT.dispose();
    renderer.dispose();
  };

  return { insertCoin, setMuted, cycleQuality, setView, dispose };
}
