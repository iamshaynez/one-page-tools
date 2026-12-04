import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createMaterials } from './materials';
import { createPalace } from './palace';
import { createRide } from './ride';

export interface KimiSceneOptions {
  reducedMotion: boolean;
  onProgress?: (progress: number, label: string) => void;
  onError?: (message: string) => void;
  onQuality?: (high: boolean) => void;
}

export interface KimiSceneHandle {
  setLights: (on: boolean) => void;
  setMotion: (on: boolean) => void;
  setQuality: (high: boolean) => void;
  boost: () => void;
  resetView: () => void;
  stats: () => Record<string, unknown>;
  dispose: () => void;
}

const finishingShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uAspect: { value: 1 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uAspect;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
    void main() {
      vec4 source = texture2D(tDiffuse, vUv);
      vec2 p = vUv - 0.5;
      p.x *= mix(1.0, uAspect, 0.24);
      float vignette = smoothstep(0.18, 0.76, dot(p, p));
      float grain = hash(vUv * 1733.0 + fract(uTime) * 31.0) - 0.5;
      source.rgb *= 1.0 - vignette * 0.27;
      source.rgb += grain * 0.007;
      gl_FragColor = source;
    }
  `,
};

// Yield to paint without depending on rAF: some embedded/background browsers
// suppress animation frames even while document.visibilityState is "visible".
const nextFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 16));

export async function createKimiQinScene(
  canvas: HTMLCanvasElement,
  options: KimiSceneOptions,
): Promise<KimiSceneHandle> {
  const progress = options.onProgress ?? (() => {});
  progress(0.06, '开启咸阳宫');
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor('#080c10');

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#080d12');
  scene.fog = new THREE.FogExp2('#101b20', 0.029);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.08, 65);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.055;
  controls.enablePan = false;
  controls.minDistance = 6.2;
  controls.maxDistance = 16;
  controls.minPolarAngle = 0.73;
  controls.maxPolarAngle = 1.48;
  controls.minAzimuthAngle = -1.05;
  controls.maxAzimuthAngle = 1.1;
  controls.target.set(0, 1.88, -0.12);

  const resetView = () => {
    const narrow = canvas.clientWidth < 700;
    camera.fov = narrow ? 46 : 38;
    camera.position.set(narrow ? 4.9 : 4.35, narrow ? 3.75 : 3.3, narrow ? 10.8 : 7.6);
    controls.target.set(0, narrow ? 1.92 : 1.86, -0.12);
    camera.updateProjectionMatrix();
    controls.update();
  };
  resetView();

  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const environmentTarget = pmrem.fromScene(room, 0.045);
  scene.environment = environmentTarget.texture;
  scene.environmentIntensity = 0.68;
  room.dispose();
  pmrem.dispose();

  scene.add(new THREE.HemisphereLight('#92b5bd', '#281717', 1.25));
  const key = new THREE.DirectionalLight('#ffdbad', 3.25);
  key.position.set(3.8, 7.4, 5.2);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -5.5;
  key.shadow.camera.right = 5.5;
  key.shadow.camera.top = 6;
  key.shadow.camera.bottom = -3;
  key.shadow.camera.near = 0.5;
  key.shadow.camera.far = 22;
  key.shadow.bias = -0.00018;
  key.shadow.normalBias = 0.028;
  key.target.position.set(0, 1.3, 0);
  scene.add(key, key.target);
  const fill = new THREE.DirectionalLight('#80aebe', 1.25);
  fill.position.set(-5, 3.6, 2.2);
  scene.add(fill);
  const imperialSpot = new THREE.SpotLight('#ffd29b', 72, 20, 0.48, 0.82, 1.7);
  imperialSpot.position.set(-0.8, 5.4, 4.5);
  imperialSpot.target.position.set(0, 1.65, 0);
  imperialSpot.castShadow = true;
  imperialSpot.shadow.mapSize.set(1024, 1024);
  imperialSpot.shadow.bias = -0.00015;
  scene.add(imperialSpot, imperialSpot.target);
  const cyan = new THREE.PointLight('#55a4b4', 12, 11, 2);
  cyan.position.set(-3.1, 2.2, -2.5);
  scene.add(cyan);
  const ember = new THREE.PointLight('#ba563b', 9, 10, 2);
  ember.position.set(3.2, 2.5, -3.8);
  scene.add(ember);

  progress(0.19, '织造冕服与旧塑料');
  await nextFrame();
  const materials = createMaterials();
  progress(0.40, '起丹墀、立柱与斗拱');
  await nextFrame();
  const palace = createPalace(materials);
  scene.add(palace.group);
  progress(0.66, '迎始皇帝御驾');
  await nextFrame();
  const ride = createRide(materials);
  ride.group.position.y = palace.daisHeight + 0.005;
  scene.add(ride.group);

  const coarse = matchMedia('(pointer: coarse)').matches;
  let highQuality = !coarse;
  const pixelRatio = () => Math.min(devicePixelRatio || 1, highQuality ? 1.65 : 1.1);
  renderer.setPixelRatio(pixelRatio());
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    samples: highQuality ? 4 : 0,
  });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const ssao = new SSAOPass(scene, camera, 1, 1);
  ssao.kernelRadius = 11;
  ssao.minDistance = 0.002;
  ssao.maxDistance = 0.16;
  ssao.enabled = highQuality;
  composer.addPass(ssao);
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.32, 0.58, 0.88);
  bloom.enabled = highQuality;
  composer.addPass(bloom);
  const finishing = new ShaderPass(finishingShader);
  composer.addPass(finishing);
  composer.addPass(new OutputPass());

  let lightsOn = true;
  let motionOn = !options.reducedMotion;
  let disposed = false;
  let frameId = 0;
  let lastNow = performance.now();
  let sceneTime = 0;
  let hiddenAt = 0;
  let fpsTime = 0;
  let fpsFrames = 0;
  let adaptiveDone = false;
  const listeners = new AbortController();

  const resize = () => {
    if (disposed) return;
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(pixelRatio());
    renderer.setSize(width, height, false);
    composer.setPixelRatio(pixelRatio());
    composer.setSize(width, height);
    finishing.uniforms.uAspect.value = width / height;
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  // The first script pass can precede canvas layout; compose from real dimensions.
  resetView();

  const setQuality = (high: boolean) => {
    highQuality = high;
    ssao.enabled = high;
    bloom.enabled = high;
    target.samples = high ? 4 : 0;
    resize();
    options.onQuality?.(high);
  };

  const render = (now: number) => {
    if (disposed) return;
    const rawDt = Math.max(0, (now - lastNow) / 1000);
    lastNow = now;
    const dt = Math.min(rawDt, 1 / 24);
    if (!document.hidden) {
      sceneTime += Math.min(rawDt, 0.1);
      palace.update(sceneTime);
      ride.update(sceneTime, dt, lightsOn, motionOn);
      controls.update();
      finishing.uniforms.uTime.value = sceneTime;
      composer.render();
      if (!adaptiveDone && highQuality && rawDt < 0.2) {
        fpsTime += rawDt;
        fpsFrames += 1;
        if (fpsTime > 7) {
          const fps = fpsFrames / fpsTime;
          if (fps < 28) setQuality(false);
          adaptiveDone = true;
        }
      }
    }
    frameId = requestAnimationFrame(render);
  };

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    options.onError?.('图形上下文已丢失，请重新进入本页。');
  }, { signal: listeners.signal });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = performance.now();
    else {
      if (hiddenAt) lastNow = performance.now();
      hiddenAt = 0;
    }
  }, { signal: listeners.signal });

  progress(0.88, '校准灯光与冕旒');
  await nextFrame();
  try {
    await renderer.compileAsync(scene, camera);
  } catch {
    renderer.compile(scene, camera);
  }
  palace.update(0);
  ride.update(0, 1 / 60, true, motionOn);
  composer.render();
  progress(1, '御驾已至');
  canvas.dataset.ready = 'true';
  lastNow = performance.now();
  frameId = requestAnimationFrame(render);

  return {
    setLights(on) { lightsOn = on; },
    setMotion(on) { motionOn = on; },
    setQuality,
    boost() { ride.boost(); if (!motionOn) motionOn = true; },
    resetView,
    stats: () => ({
      ready: canvas.dataset.ready === 'true',
      quality: highQuality ? 'high' : 'low',
      lightsOn,
      motionOn,
      ...ride.state(),
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      camera: camera.position.toArray(),
    }),
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(frameId);
      observer.disconnect();
      listeners.abort();
      controls.dispose();
      const geometries = new Set<THREE.BufferGeometry>();
      const materialSet = new Set<THREE.Material>();
      const textures = new Set<THREE.Texture>();
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Points || object instanceof THREE.Line) {
          geometries.add(object.geometry);
          const objectMaterials = Array.isArray(object.material) ? object.material : [object.material];
          for (const material of objectMaterials) materialSet.add(material);
        }
      });
      for (const material of materialSet) {
        for (const value of Object.values(material)) if (value instanceof THREE.Texture) textures.add(value);
      }
      textures.forEach((texture) => texture.dispose());
      geometries.forEach((geometry) => geometry.dispose());
      materialSet.forEach((material) => material.dispose());
      environmentTarget.dispose();
      composer.dispose();
      renderer.dispose();
      scene.clear();
      delete canvas.dataset.ready;
    },
  };
}
