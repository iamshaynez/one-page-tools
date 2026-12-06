/**
 * 展品装配与生命周期。
 *
 * 相机、灯光、程序化环境、运动积分、音频解锁、暂停、
 * 自适应降级与彻底释放都在这里收口。页面只拿 SceneHandle。
 */

import * as THREE from 'three';
import { RideAudio } from './audio';
import { Emperor } from './emperor';
import {
  advanceRideMotion,
  createRideMotion,
  getRidePose,
  insertCoinMotion,
  smoothstep,
} from './kinematics';
import type { RidePose } from './kinematics';
import { Palace } from './palace';
import type { Quality } from './palace';
import { CinematicPost } from './post';
import { Ride } from './ride';
import { TextureBank, createTextureSet } from './textures';
import type { TextureSet } from './textures';
import type { SceneHandle, SceneStats } from './types';

const HOME_TARGET = new THREE.Vector3(0, 1.86, -0.5);
const INTRO_DURATION = 5.2;

function chooseQuality(): Quality {
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const cores = navigator.hardwareConcurrency ?? 8;
  if (coarse || window.innerWidth < 700 || cores <= 4) return 'low';
  if (window.innerWidth < 1180 || cores <= 6) return 'medium';
  return 'high';
}

function pixelRatioCap(quality: Quality): number {
  if (quality === 'high') return 1.6;
  if (quality === 'medium') return 1.35;
  return 1.1;
}

function createEnvironment(renderer: THREE.WebGLRenderer): {
  target: THREE.WebGLRenderTarget;
  dispose: () => void;
} {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const addPanel = (
    width: number,
    height: number,
    position: [number, number, number],
    rotation: [number, number, number],
    rgb: [number, number, number],
  ): void => {
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    material.color.setRGB(rgb[0], rgb[1], rgb[2]);
    const geometry = new THREE.PlaneGeometry(width, height);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...position);
    mesh.rotation.set(...rotation);
    envScene.add(mesh);
    geometries.push(geometry);
    materials.push(material);
  };
  const shellGeometry = new THREE.BoxGeometry(26, 14, 26);
  const shellMaterial = new THREE.MeshBasicMaterial({ color: 0x070908, side: THREE.BackSide });
  const shell = new THREE.Mesh(shellGeometry, shellMaterial);
  envScene.add(shell);
  geometries.push(shellGeometry);
  materials.push(shellMaterial);
  // 环境贴图只提供湿冷青铜与朱漆的彩色反射，不承担主光。
  addPanel(4.2, 2.4, [0, 5.2, -8], [0, 0, 0], [0.15, 0.48, 0.23]);
  addPanel(6.0, 3.0, [-7, 3.4, -2], [0, Math.PI / 2, 0], [0.5, 0.16, 0.07]);
  addPanel(3.0, 2.0, [7.4, 2.0, 1], [0, -Math.PI / 2, 0], [0.38, 0.25, 0.09]);
  addPanel(4.5, 1.4, [1.5, 5.0, 7], [0, Math.PI, 0], [0.22, 0.37, 0.28]);
  addPanel(2.4, 2.4, [0, 2.2, -10], [0, 0, 0], [0.55, 0.06, 0.04]);
  addPanel(2.0, 1.0, [-3, 1.1, -3], [0, 0.7, 0], [0.42, 0.2, 0.08]);
  const target = pmrem.fromScene(envScene, 0.055, 0.1, 100);
  pmrem.dispose();
  return {
    target,
    dispose: () => {
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
      envScene.clear();
      target.dispose();
    },
  };
}

function disposeSceneGraph(scene: THREE.Scene): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  scene.traverse((object) => {
    if (
      object instanceof THREE.Mesh
      || object instanceof THREE.Line
      || object instanceof THREE.LineSegments
      || object instanceof THREE.Points
    ) {
      if (object.geometry) geometries.add(object.geometry);
      const material = object.material;
      if (Array.isArray(material)) {
        for (const item of material) materials.add(item);
      } else if (material) {
        materials.add(material);
      }
    }
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
  scene.clear();
}

export async function createQinRideScene(canvas: HTMLCanvasElement): Promise<SceneHandle> {
  if (!window.WebGL2RenderingContext) {
    throw new Error('这个浏览器不支持 WebGL2，展品需要硬件加速的 WebGL2 才能点亮。');
  }
  if (!canvas || !canvas.parentElement) {
    throw new Error('画布尚未挂载到页面，场景初始化失败。');
  }

  // 让加载遮罩先绘制一帧，再进行贴图与网格的手工搭建。
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve());
  });

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`WebGL2 上下文创建失败：${detail}`);
  }
  renderer.setClearColor(0x060807, 1);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.info.autoReset = false;

  const quality = chooseQuality();
  const cap = pixelRatioCap(quality);
  const initialWidth = Math.max(320, canvas.clientWidth || window.innerWidth);
  const initialHeight = Math.max(240, canvas.clientHeight || window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));

  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const reducedMotion = reducedMotionQuery.matches;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x070a08);
  scene.fog = new THREE.FogExp2(0x0b100c, quality === 'low' ? 0.024 : 0.028);

  let env: ReturnType<typeof createEnvironment> | null = null;
  const textureBank = new TextureBank();
  let textures: TextureSet | null = null;
  let palace: Palace | null = null;
  let ride: Ride | null = null;
  let emperor: Emperor | null = null;
  let post: CinematicPost | null = null;
  let audio: RideAudio | null = null;
  let disposed = false;
  let running = false;
  let rafId = 0;
  let resizeObserver: ResizeObserver | null = null;
  let introTime = INTRO_DURATION + 1;
  let elapsed = 0;
  let lastFrame = performance.now();
  let fps = 60;
  let frameMs = 16.67;
  let pointerX = 0;
  let pointerY = 0;
  let muted = false;
  let sparkPulse = 0;
  const motion = createRideMotion(0x51a7, reducedMotion);
  let latestPose: RidePose = getRidePose(motion);
  const camera = new THREE.PerspectiveCamera(38, initialWidth / initialHeight, 0.1, 60);
  const homePosition = new THREE.Vector3(2.1, 2.05, 3.25);
  const lookTarget = HOME_TARGET.clone();
  const introPosition = new THREE.Vector3(4.6, 3.25, 7.4);
  const introTarget = new THREE.Vector3(0, 1.9, -1.0);
  const tempPosition = new THREE.Vector3();
  const tempTarget = new THREE.Vector3();
  const pointerTarget = new THREE.Vector2();
  const motionSeed = { value: motion.seed };
  void motionSeed;

  const unlockAudio = (): void => {
    if (!audio || muted || disposed) return;
    void audio.unlock();
    window.removeEventListener('pointerdown', unlockAudio);
    window.removeEventListener('keydown', unlockAudio);
  };
  const onPointerMove = (event: PointerEvent): void => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    pointerTarget.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -(((event.clientY - rect.top) / rect.height) * 2 - 1),
    );
  };
  const onPointerLeave = (): void => {
    pointerTarget.set(0, 0);
  };
  const onContextLost = (event: Event): void => {
    event.preventDefault();
    canvas.dispatchEvent(new CustomEvent('qinride:contextlost'));
    running = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  };

  const resize = (): void => {
    if (disposed) return;
    const width = Math.max(320, canvas.clientWidth || window.innerWidth);
    const height = Math.max(240, canvas.clientHeight || window.innerHeight);
    const aspect = width / height;
    camera.aspect = aspect;
    camera.fov = aspect < 0.82 ? 46 : 38;
    camera.updateProjectionMatrix();
    const ratio = Math.min(window.devicePixelRatio || 1, cap);
    post?.resize(width, height, ratio);
  };

  const build = (): void => {
    env = createEnvironment(renderer);
    scene.environment = env.target.texture;
    scene.environmentIntensity = quality === 'low' ? 0.42 : 0.58;
    textures = createTextureSet(textureBank);

    palace = new Palace({ textures, quality, reducedMotion });
    scene.add(palace.root);
    ride = new Ride({ textures, reducedMotion });
    ride.root.position.copy(palace.riderPosition);
    scene.add(ride.root);
    emperor = new Emperor({ textures, reducedMotion });
    ride.riderAnchor.add(emperor.root);

    // 主光：左前上方的暖色硬光，负责冕冠、面部与塑料高光。
    const key = new THREE.SpotLight(0xffe3c2, 520, 22, 0.6, 0.86, 1.7);
    key.position.set(-3.5, 5.4, 4.5);
    key.target.position.set(0, 1.7, -0.45);
    key.castShadow = true;
    key.shadow.mapSize.set(
      quality === 'high' ? 2048 : quality === 'medium' ? 1024 : 512,
      quality === 'high' ? 2048 : quality === 'medium' ? 1024 : 512,
    );
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 22;
    key.shadow.bias = -0.0008;
    key.shadow.normalBias = 0.022;
    key.shadow.radius = 3;
    scene.add(key);
    scene.add(key.target);

    // 右侧的冷补光只雕轮廓，不把脸照平。
    const coolFill = new THREE.SpotLight(0xa8c2b2, 135, 18, 0.72, 0.95, 1.8);
    coolFill.position.set(3.6, 4.6, 3.4);
    coolFill.target.position.set(0, 1.6, -0.4);
    coolFill.castShadow = false;
    scene.add(coolFill);
    scene.add(coolFill.target);

    // 冷绿轮廓光从宫殿深处切回来，勾出冕冠与羊角的边。
    const rim = new THREE.SpotLight(0x7ba891, 160, 18, 0.68, 0.88, 1.6);
    rim.position.set(1.5, 4.2, -4.6);
    rim.target.position.set(0, 1.5, -0.4);
    rim.castShadow = false;
    scene.add(rim);
    scene.add(rim.target);

    // 从皇帝背后洗亮帷幔与空 throne，让剪影先站起来。
    const altarWash = new THREE.SpotLight(0xff8a4a, 62, 16, 0.62, 0.98, 1.6);
    altarWash.position.set(0, 3.9, -1.15);
    altarWash.target.position.set(0, 2.0, -5.4);
    altarWash.castShadow = false;
    scene.add(altarWash);
    scene.add(altarWash.target);

    const faceFill = new THREE.PointLight(0xffbd93, 9, 5.0, 2);
    faceFill.position.set(0.9, 2.55, 2.35);
    faceFill.castShadow = false;
    scene.add(faceFill);

    // 冕板会挡住高处的主光，单独给面部一支柔和的近灯。
    const faceKey = new THREE.SpotLight(0xffd0a4, 52, 4.6, 0.34, 0.72, 2);
    faceKey.position.set(-1.1, 2.72, 2.35);
    faceKey.target.position.set(0, 2.38, 0.06);
    faceKey.castShadow = false;
    scene.add(faceKey);
    scene.add(faceKey.target);

    const warmFill = new THREE.PointLight(0xff6035, 11, 5.2, 2);
    warmFill.position.set(-1.9, 1.25, -1.2);
    warmFill.castShadow = false;
    scene.add(warmFill);

    const ambient = new THREE.HemisphereLight(0x8b9b8e, 0x1a0b08, 0.7);
    scene.add(ambient);

    // 摇摇车的接触阴影：聚光灯影再叠一层很薄的暗色，避免边缘发飘。
    const contact = new THREE.Mesh(
      new THREE.PlaneGeometry(2.2, 1.8),
      new THREE.MeshBasicMaterial({
        map: textures.glow,
        color: 0x000000,
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    );
    contact.rotation.x = -Math.PI / 2;
    contact.position.set(0, palace.daisTop + 0.012, -0.5);
    contact.renderOrder = 1;
    scene.add(contact);

    post = new CinematicPost({
      scene,
      camera,
      renderer,
      quality,
      reducedMotion,
      width: initialWidth,
      height: initialHeight,
    });

    audio = new RideAudio();
    audio.setMuted(muted);

    if (new URLSearchParams(window.location.search).has('test')) {
      (window as Window & { __qrDebug?: unknown }).__qrDebug = {
        scene, camera, renderer, ride, emperor, palace, post,
        frozenCamera: false,
        state: () => ({ introTime, elapsed, fps, frameMs, pose: latestPose }),
        setCamera: (x: number, y: number, z: number, tx: number, ty: number, tz: number) => {
          camera.position.set(x, y, z);
          camera.lookAt(tx, ty, tz);
          camera.updateProjectionMatrix();
        },
      };
    }

    window.addEventListener('pointerdown', unlockAudio, { passive: true });
    window.addEventListener('keydown', unlockAudio);
    canvas.addEventListener('pointermove', onPointerMove, { passive: true });
    canvas.addEventListener('pointerleave', onPointerLeave, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('resize', resize, { passive: true });
    canvas.addEventListener('webglcontextlost', onContextLost);
    if ('ResizeObserver' in window) {
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(canvas.parentElement ?? canvas);
    }
    reducedMotionQuery.addEventListener('change', onReducedMotionChange);
  };

  const onVisibilityChange = (): void => {
    if (document.hidden) {
      running = false;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      audio?.setPaused(true);
    } else if (!disposed) {
      audio?.setPaused(false);
      lastFrame = performance.now();
      startLoop();
    }
  };

  const onReducedMotionChange = (): void => {
    motion.reducedMotion = reducedMotionQuery.matches;
  };

  const startLoop = (): void => {
    if (running || disposed || document.hidden) return;
    running = true;
    lastFrame = performance.now();
    rafId = requestAnimationFrame(frame);
  };

  const frame = (now: number): void => {
    if (!running || disposed) return;
    rafId = requestAnimationFrame(frame);
    const delta = Math.min(0.08, Math.max(0.0001, (now - lastFrame) / 1000));
    lastFrame = now;
    fps += ((1 / delta) - fps) * 0.05;
    frameMs += (delta * 1000 - frameMs) * 0.05;
    elapsed += delta;

    advanceRideMotion(motion, delta);
    latestPose = getRidePose(motion);
    ride?.update(delta, latestPose);
    emperor?.update(delta, latestPose);
    palace?.update(delta, latestPose.speed);
    audio?.update(latestPose.speed, Math.max(latestPose.coinGlow, sparkPulse));
    sparkPulse = Math.max(0, sparkPulse - delta * 0.8);

    updateCamera(delta);

    renderer.info.reset();
    post?.render(elapsed, delta);
  };

  const updateCamera = (delta: number): void => {
    const dbg = (window as Window & { __qrDebug?: { frozenCamera?: boolean } }).__qrDebug;
    if (dbg?.frozenCamera) return;
    introTime = Math.min(INTRO_DURATION + 2, introTime + delta);
    trackPointer(delta);
    const aspect = camera.aspect;
    const portraitFactor = THREE.MathUtils.clamp((0.9 - aspect) / 0.5, 0, 1);
    const homeX = 2.1 - portraitFactor * 0.3;
    const homeY = 2.05 + portraitFactor * 0.14;
    const homeZ = 3.25 + portraitFactor * 0.78;
    const fovHome = aspect < 0.82 ? 46 : 38;
    homePosition.set(homeX, homeY, homeZ);

    const intro = THREE.MathUtils.clamp(introTime / INTRO_DURATION, 0, 1);
    const eased = smoothstep(0, 1, intro);
    const introFactor = 1 - eased;
    const driftFade = smoothstep(0.1, 0.9, intro);
    const drift = (reducedMotion ? 0.15 : 1) * driftFade;
    tempPosition.copy(homePosition);
    tempPosition.x += Math.sin(elapsed * 0.087) * 0.085 * drift + pointerX * 0.13 * drift;
    tempPosition.y += Math.sin(elapsed * 0.13 + 0.8) * 0.028 * drift + pointerY * 0.04 * drift;
    tempPosition.z += Math.cos(elapsed * 0.071) * 0.06 * drift;
    tempPosition.lerpVectors(introPosition, tempPosition, eased);
    tempTarget.copy(HOME_TARGET);
    tempTarget.x += Math.sin(elapsed * 0.061 + 1.2) * 0.04 * drift + pointerX * 0.16 * drift;
    tempTarget.y += Math.sin(elapsed * 0.091 + 2.0) * 0.018 * drift + pointerY * 0.045 * drift;
    tempTarget.lerpVectors(introTarget, tempTarget, eased);
    camera.position.copy(tempPosition);
    camera.lookAt(tempTarget);
    camera.fov = THREE.MathUtils.lerp(42, fovHome, eased);
    camera.updateProjectionMatrix();
    void introFactor;
  };

  const trackPointer = (delta: number): void => {
    const damping = 1 - Math.exp(-delta * 2.2);
    pointerX += (pointerTarget.x - pointerX) * damping;
    pointerY += (pointerTarget.y - pointerY) * damping;
  };

  try {
    build();
    resize();
    introTime = 0;
    updateCamera(0);
    (post as CinematicPost | null)?.render(0, 1 / 60);
    latestPose = getRidePose(motion);
    startLoop();
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    // 初始化中途失败时先把已分配的 GPU 资源还回去。
    (post as CinematicPost | null)?.dispose();
    (audio as RideAudio | null)?.dispose();
    disposeSceneGraph(scene);
    textureBank.dispose();
    (env as ReturnType<typeof createEnvironment> | null)?.dispose();
    renderer.dispose();
    throw new Error(`秦宫的点灯仪式失败：${detail}`);
  }

  const stats = (): SceneStats => ({
    fps: Math.round(fps * 10) / 10,
    frameTimeMs: Math.round(frameMs * 100) / 100,
    drawCalls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
    programs: renderer.info.programs?.length ?? 0,
    textures: renderer.info.memory.textures,
    quality,
  });

  const snapshot = (): ReturnType<SceneHandle['snapshot']> => ({
    time: latestPose.time,
    speed: latestPose.speed,
    pitch: latestPose.pitch,
    roll: latestPose.roll,
    bounce: latestPose.bounce,
    yaw: latestPose.yaw,
    coins: motion.coins,
    coinGlow: latestPose.coinGlow,
    reducedMotion,
  });

  const handle: SceneHandle = {
    setMuted(nextMuted: boolean): void {
      muted = nextMuted;
      audio?.setMuted(nextMuted);
      if (!nextMuted) {
        void audio?.unlock();
        window.removeEventListener('pointerdown', unlockAudio);
        window.removeEventListener('keydown', unlockAudio);
      }
    },
    insertCoin(): void {
      if (disposed) return;
      insertCoinMotion(motion);
      ride?.insertCoin();
      audio?.insertCoin();
      sparkPulse = 1;
      // 投币后镜头向车身靠近一点，像座位突然通了电。
      introTime = Math.max(introTime, INTRO_DURATION + 2);
    },
    resetView(): void {
      introTime = 0;
      pointerTarget.set(0, 0);
      pointerX = 0;
      pointerY = 0;
    },
    stats,
    snapshot,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      running = false;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('resize', resize);
      reducedMotionQuery.removeEventListener('change', onReducedMotionChange);
      resizeObserver?.disconnect();
      resizeObserver = null;
      audio?.dispose();
      audio = null;
      post?.dispose();
      post = null;
      ride = null;
      emperor = null;
      palace = null;
      disposeSceneGraph(scene);
      scene.environment = null;
      env?.dispose();
      env = null;
      textureBank.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };

  return handle;
}

export type { SceneHandle, SceneStats } from './types';
