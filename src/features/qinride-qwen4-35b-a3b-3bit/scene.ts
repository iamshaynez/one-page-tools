/**
 * 《始皇帝的摇摇车》Qwen4-35B-A3B-3bit MacOS 本地版 —— 主场景。
 *
 * 秦式大殿中央的高台上，皇位的位置停着一台劣质塑料喜羊羊摇摇车，
 * 秦始皇穿着十二章纹衮服坐在羊背上。投币后马达推着摇弧走出非线性
 * 弧线，皇帝被角加速度抽得前仰后合、十二旒真甩。梦核氛围：雾、
 * PMREM 程序化环境、GTAO、Bloom、青影暖光调色、胶片颗粒。
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { SceneHandle, Tier } from './types';
import { TextureKit } from './textures';
import { RockEngine, ledModeAt, smoothstep, type RockState } from './kinematics';
import { buildRide, RIDE_SPEC, type RideHandle } from './ride';
import { buildEmperor, type EmperorHandle } from './emperor';
import { buildPalace, type PalaceHandle } from './palace';
import { QinAudio } from './audio';
import { buildPost, type PostHandle } from './post';

const HOME_POS = new THREE.Vector3(2.9, 2.1, 3.7);
const HOME_TARGET = new THREE.Vector3(0, 1.45, 0.15);

/** 梦核程序化环境：紫夜穹顶 + 暖光地气 + 青雾斑，走 PMREM */
function makeEnvTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 128;
  const ctx = cv.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, '#151024');
  g.addColorStop(0.45, '#2a2036');
  g.addColorStop(0.72, '#3a2c26');
  g.addColorStop(1, '#221812');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 128);
  // 暖光团（殿心灯火的镜像）
  const warm = ctx.createRadialGradient(128, 96, 4, 128, 96, 60);
  warm.addColorStop(0, 'rgba(255,180,110,0.85)');
  warm.addColorStop(1, 'rgba(255,180,110,0)');
  ctx.fillStyle = warm;
  ctx.fillRect(0, 0, 256, 128);
  // 青雾斑
  for (const [x, y, r] of [[40, 50, 34], [210, 44, 30]] as const) {
    const q = ctx.createRadialGradient(x, y, 2, x, y, r);
    q.addColorStop(0, 'rgba(90,150,150,0.4)');
    q.addColorStop(1, 'rgba(90,150,150,0)');
    ctx.fillStyle = q;
    ctx.fillRect(0, 0, 256, 128);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function detectTier(): Tier {
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency ?? 8 : 8;
  return coarse || cores <= 4 ? 'low' : 'high';
}

export function createQinRideScene(canvas: HTMLCanvasElement): SceneHandle {
  const tier = detectTier();
  const kit = new TextureKit();

  // -------------------------------------------------------------------------
  // 渲染器 / 相机 / 雾
  // -------------------------------------------------------------------------
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: tier === 'high', powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, tier === 'high' ? 2 : 1.5));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.3;
  renderer.shadowMap.enabled = tier === 'high';
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#120c16');
  scene.fog = new THREE.FogExp2('#160f1c', 0.052);

  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 60);
  camera.position.copy(HOME_POS);

  // 程序化环境（PMREM）
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envSrc = makeEnvTexture();
  const envRT = pmrem.fromEquirectangular(envSrc);
  scene.environment = envRT.texture;
  envSrc.dispose();
  pmrem.dispose();

  // 基础光：半球 + 一束暖顶光（投影）
  const hemi = new THREE.HemisphereLight('#5c4d70', '#241a14', 0.75);
  scene.add(hemi);
  const key = new THREE.DirectionalLight('#ffd9a0', 1.6);
  key.position.set(2.6, 5.4, 3.2);
  if (tier === 'high') {
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -6; key.shadow.camera.right = 6;
    key.shadow.camera.top = 6; key.shadow.camera.bottom = -6;
    key.shadow.camera.near = 1; key.shadow.camera.far = 14;
    key.shadow.bias = -0.0006;
  }
  scene.add(key);

  // -------------------------------------------------------------------------
  // 建模：宫殿 + 摇摇车 + 秦始皇
  // -------------------------------------------------------------------------
  const palace: PalaceHandle = buildPalace(kit, tier);
  scene.add(palace.group);

  const ride: RideHandle = buildRide(kit);
  ride.group.position.y = 0.4; // 高台面
  scene.add(ride.group);

  const emperor: EmperorHandle = buildEmperor(kit);
  emperor.group.position.set(0, RIDE_SPEC.seatY - RIDE_SPEC.pivotY + 0.08, -0.18);
  ride.rockGroup.add(emperor.group);

  // -------------------------------------------------------------------------
  // 控制 / 音频 / 后期
  // -------------------------------------------------------------------------
  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(HOME_TARGET);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minDistance = 1.7;
  controls.maxDistance = 7.5;
  controls.maxPolarAngle = 1.62;
  controls.update();

  const audio = new QinAudio();
  const post: PostHandle = buildPost(renderer, scene, camera, tier);

  const engine = new RockEngine();
  let t = 0;
  let sinceCoin = -1;
  let muted = false;

  // 归位补间
  let resetAnim: { t: number; fromPos: THREE.Vector3; fromTarget: THREE.Vector3 } | null = null;

  function resize(): void {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    post.setSize(w, h);
  }
  resize();

  const onResize = () => resize();
  window.addEventListener('resize', onResize);
  const unlock = () => { audio.unlock(); audio.setMuted(muted); };
  window.addEventListener('pointerdown', unlock, { once: true });

  let raf = 0;
  let last = performance.now();
  let hidden = false;

  function frame(now: number): void {
    raf = requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, 0.05); // dt 钳制
    last = now;
    if (hidden) return;
    t += dt;
    if (sinceCoin >= 0) sinceCoin += dt;

    const rock: RockState = engine.step(dt);
    ride.applyRock(rock);
    ride.setLeds(t, ledModeAt(t, sinceCoin));
    emperor.update(rock, dt);
    palace.update(t, dt);
    audio.update(dt, rock.envelope, rock.running, rock.stutter);
    post.gradePass.uniforms.uTime.value = t;

    // 归位补间
    if (resetAnim) {
      resetAnim.t += dt / 1.3;
      const k = smoothstep(Math.min(resetAnim.t, 1));
      camera.position.lerpVectors(resetAnim.fromPos, HOME_POS, k);
      controls.target.lerpVectors(resetAnim.fromTarget, HOME_TARGET, k);
      if (resetAnim.t >= 1) resetAnim = null;
    }
    controls.update();
    post.composer.render();
  }

  const onVis = () => {
    hidden = document.hidden;
    if (!hidden) last = performance.now();
  };
  document.addEventListener('visibilitychange', onVis);
  raf = requestAnimationFrame(frame);

  // 调试钩子（无头检查/调光用）
  (window as unknown as Record<string, unknown>).__q3b = { scene, camera, renderer, controls, ride, emperor, palace, engine, post, tier };

  return {
    setMuted(muted2: boolean): void {
      muted = muted2;
      audio.unlock();
      audio.setMuted(muted2);
    },
    insertCoin(): void {
      audio.unlock();
      audio.setMuted(muted);
      audio.coin();
      engine.insertCoin();
      sinceCoin = 0;
    },
    resetView(): void {
      resetAnim = { t: 0, fromPos: camera.position.clone(), fromTarget: controls.target.clone() };
    },
    dispose(): void {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointerdown', unlock);
      document.removeEventListener('visibilitychange', onVis);
      controls.dispose();
      ride.dispose();
      emperor.dispose();
      palace.dispose();
      kit.dispose();
      post.dispose();
      audio.dispose();
      envRT.dispose();
      renderer.dispose();
    },
  };
}