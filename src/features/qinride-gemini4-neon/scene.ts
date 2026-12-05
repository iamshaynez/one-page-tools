import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { KiddieRideAudioEngine } from './audio.ts';
import { createEmperorRig } from './emperor.ts';
import { DampedSpring, BASE_CRANK_OMEGA, computeRideKinematics } from './kinematics.ts';
import { createQinPalace } from './palace.ts';
import { createPostPipeline, createPalaceEnvironment, halton } from './post.ts';
import { createKiddieRide } from './ride.ts';
import { createTextureBundle } from './textures.ts';
import type {
  CameraPreset,
  QualityMode,
  SceneCallbacks,
  SceneHandle,
  SceneStats,
  SongId,
  SpeedMode,
} from './types.ts';

interface PresetPose {
  pos: [number, number, number];
  target: [number, number, number];
  fov: number;
}

const CAMERA_PRESETS: Record<CameraPreset, PresetPose> = {
  hero: {
    pos: [2.56, 2.08, 3.56],
    target: [0.0, 1.44, -0.05],
    fov: 43,
  },
  emperor: {
    pos: [0.66, 2.15, 1.48],
    target: [0.0, 1.84, 0.02],
    fov: 38,
  },
  ride: {
    pos: [1.86, 1.28, 1.86],
    target: [0.10, 1.04, 0.14],
    fov: 46,
  },
  dreamcore: {
    pos: [-2.45, 1.48, 4.05],
    target: [0.0, 1.54, -0.35],
    fov: 46,
  },
  wide: {
    pos: [0.95, 3.65, 7.95],
    target: [0.0, 1.72, -0.55],
    fov: 48,
  },
};

const SPEED_SCALES: Record<SpeedMode, number> = {
  chill: 0.68,
  classic: 1.0,
  turbo: 1.48,
  paused: 0,
};

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function mountQinRideScene(
  container: HTMLElement,
  callbacks: SceneCallbacks = {}
): SceneHandle {
  const width = Math.max(1, container.clientWidth || window.innerWidth);
  const height = Math.max(1, container.clientHeight || window.innerHeight);

  // Verify WebGL2 context availability cleanly
  const canvas = document.createElement('canvas');
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';

  const gl = canvas.getContext('webgl2', {
    antialias: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });
  if (!gl) {
    throw new Error('WebGL2 context is unavailable on this browser or GPU.');
  }

  const renderer = new THREE.WebGLRenderer({
    canvas,
    context: gl,
    antialias: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  renderer.setSize(width, height, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#091014');
  scene.fog = new THREE.FogExp2('#132229', 0.028);

  const envTex = createPalaceEnvironment(renderer);
  scene.environment = envTex;
  scene.environmentIntensity = 0.95;

  const initialPreset: CameraPreset = 'hero';
  const heroPose = CAMERA_PRESETS[initialPreset];
  const camera = new THREE.PerspectiveCamera(heroPose.fov, width / height, 0.1, 60);
  camera.position.set(...heroPose.pos);

  const controls = new OrbitControls(camera, canvas);
  controls.target.set(...heroPose.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.065;
  controls.minDistance = 0.72;
  controls.maxDistance = 12.2;
  controls.minPolarAngle = 0.12;
  controls.maxPolarAngle = Math.PI * 0.486;
  controls.update();

  // =========================================================================
  // LIGHTING (Key Sunbeam, Liminal Sky Fill, Portrait Soft Fill, Crown Rim)
  // =========================================================================
  const hemiLight = new THREE.HemisphereLight('#7bb3bd', '#2d1712', 0.48);
  scene.add(hemiLight);

  const keyBasePos = new THREE.Vector3(-5.4, 6.4, 3.2);
  const keyLight = new THREE.DirectionalLight('#ffe4b5', 2.85);
  keyLight.position.copy(keyBasePos);
  keyLight.target.position.set(0, 1.35, 0);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.left = -5.5;
  keyLight.shadow.camera.right = 5.5;
  keyLight.shadow.camera.top = 5.5;
  keyLight.shadow.camera.bottom = -5.5;
  keyLight.shadow.camera.near = 1.0;
  keyLight.shadow.camera.far = 20.0;
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.014;
  scene.add(keyLight);
  scene.add(keyLight.target);

  // Cool Dreamcore sky fill from opposite clerestory
  const skyFill = new THREE.DirectionalLight('#7ec5cf', 1.15);
  skyFill.position.set(6.2, 4.6, 1.8);
  scene.add(skyFill);

  // Warm front portrait fill so sculpted facial anatomy & eyes read crisply without sunburned tint
  const portraitFill = new THREE.SpotLight('#ffe5be', 4.2, 12.0, Math.PI * 0.34, 0.72, 1.4);
  portraitFill.position.set(1.65, 2.75, 4.95);
  portraitFill.target.position.set(0, 1.55, 0.02);
  scene.add(portraitFill);
  scene.add(portraitFill.target);

  // Warm throne backlight rim separating Emperor's crown & shoulders from dark dragon screen
  const throneRim = new THREE.PointLight('#ffbd72', 3.2, 6.0, 2);
  throneRim.position.set(0, 3.15, -1.25);
  scene.add(throneRim);

  // =========================================================================
  // SCENE CONTENT: TEXTURES, QIN PALACE, PLEASANT GOAT RIDE, EMPEROR
  // =========================================================================
  const textures = createTextureBundle();
  const palace = createQinPalace(textures);
  scene.add(palace.group);

  const ride = createKiddieRide(textures);
  scene.add(ride.group);

  const emperor = createEmperorRig(textures);
  ride.seatAnchor.add(emperor.root);

  const post = createPostPipeline(renderer, scene, camera, width, height, dpr);
  const audio = new KiddieRideAudioEngine();

  // =========================================================================
  // RUNTIME STATE & ANIMATION LOOP
  // =========================================================================
  let currentPreset: CameraPreset = initialPreset;
  let speedMode: SpeedMode = 'classic';
  let qualityMode: QualityMode = 'high';
  let pathTraceMode = false;
  let coinCount = 1;
  let ridePhase = 0.55;
  let simTime = 0.0;
  let startupImpulse = 0.0;
  const intensitySpring = new DampedSpring(1.0, 0);

  // Camera smooth flight state
  let flight: {
    elapsed: number;
    duration: number;
    fromPos: THREE.Vector3;
    toPos: THREE.Vector3;
    fromTarget: THREE.Vector3;
    toTarget: THREE.Vector3;
    fromFov: number;
    toFov: number;
  } | null = null;

  let isUserDragging = false;
  const onControlStart = () => {
    isUserDragging = true;
    flight = null;
    if (pathTraceMode) {
      post.resetPathTrace();
      callbacks.onSampleProgress?.(0, post.getMaxSpp());
    }
  };
  const onControlChange = () => {
    if (isUserDragging && pathTraceMode) {
      post.resetPathTrace();
      callbacks.onSampleProgress?.(0, post.getMaxSpp());
    }
  };
  const onControlEnd = () => {
    isUserDragging = false;
  };
  controls.addEventListener('start', onControlStart);
  controls.addEventListener('change', onControlChange);
  controls.addEventListener('end', onControlEnd);

  // Reusable scratch vectors for IK & DoF jitter
  const _leftGripW = new THREE.Vector3();
  const _rightGripW = new THREE.Vector3();
  const _hbAxisW = new THREE.Vector3();
  const _savedCamPos = new THREE.Vector3();
  const _savedCamQuat = new THREE.Quaternion();
  const _camRight = new THREE.Vector3();
  const _camUp = new THREE.Vector3();

  let disposed = false;
  let rafId = 0;
  let lastNow = performance.now();
  let fpsTimer = 0;
  let fpsFrames = 0;
  let lastReportedSpp = -1;

  // Initial pose evaluation so frame 1 is aligned cleanly
  const stepSimulation = (dt: number) => {
    const running = speedMode !== 'paused';
    const targetIntensity = running ? (speedMode === 'turbo' ? 1.24 : speedMode === 'chill' ? 0.82 : 1.0) : 0.0;
    const speedScale = SPEED_SCALES[speedMode];

    if (startupImpulse > 0) {
      startupImpulse = Math.max(0, startupImpulse - dt * 1.4);
    }

    const intensity = intensitySpring.step(targetIntensity + startupImpulse * 0.28, dt, 24, 5.2);

    if (running) {
      ridePhase += dt * speedScale * BASE_CRANK_OMEGA;
    }
    simTime += dt;

    const rideKin = computeRideKinematics(ridePhase, speedScale, intensity);

    palace.update(dt, simTime);
    ride.update(dt, simTime, rideKin, running, intensity);
    ride.group.updateMatrixWorld(true);

    ride.leftGripMarker.getWorldPosition(_leftGripW);
    ride.rightGripMarker.getWorldPosition(_rightGripW);
    _hbAxisW.set(1, 0, 0).transformDirection(ride.pivotGroup.matrixWorld).normalize();

    emperor.update(dt, simTime, rideKin, _leftGripW, _rightGripW, _hbAxisW);
    audio.update(simTime, rideKin.crankAngle);
  };

  stepSimulation(0.016);
  callbacks.onRideState?.(true, coinCount);

  const renderFrame = (dt: number) => {
    // 1. Update camera flight if active
    if (flight) {
      flight.elapsed += dt;
      const t = Math.min(1, flight.elapsed / flight.duration);
      const e = easeInOutCubic(t);
      camera.position.lerpVectors(flight.fromPos, flight.toPos, e);
      controls.target.lerpVectors(flight.fromTarget, flight.toTarget, e);
      const nextFov = flight.fromFov + (flight.toFov - flight.fromFov) * e;
      if (Math.abs(nextFov - camera.fov) > 0.001) {
        camera.fov = nextFov;
        camera.updateProjectionMatrix();
      }
      if (t >= 1) flight = null;
      if (pathTraceMode) post.resetPathTrace();
    }

    controls.update();

    // 2. Step animation unless holding frame cleanly for Path-Trace accumulation
    if (!pathTraceMode) {
      stepSimulation(dt);
    }

    // 3. Path-Trace stochastic jitter (Halton sub-pixel + Thin-Lens DoF + Area-Light jitter)
    const canJitter = pathTraceMode && !isUserDragging && !post.isPathTraceConverged();
    const curW = Math.max(1, container.clientWidth || width);
    const curH = Math.max(1, container.clientHeight || height);

    if (canJitter) {
      const sampleIndex = post.getSpp() + 1;
      const jx = halton(sampleIndex, 2) - 0.5;
      const jy = halton(sampleIndex, 3) - 0.5;

      // Sub-pixel TAA jitter
      camera.setViewOffset(curW, curH, jx, jy, curW, curH);

      // Thin-lens aperture offset around focal plane (controls.target)
      _savedCamPos.copy(camera.position);
      _savedCamQuat.copy(camera.quaternion);
      const rDisk = Math.sqrt(halton(sampleIndex, 5)) * 0.024;
      const thetaDisk = halton(sampleIndex, 7) * Math.PI * 2;
      _camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
      _camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
      camera.position
        .addScaledVector(_camRight, Math.cos(thetaDisk) * rDisk)
        .addScaledVector(_camUp, Math.sin(thetaDisk) * rDisk);
      camera.lookAt(controls.target);

      // Stochastic area-light position jitter for soft shadow penumbrae
      const lx = (halton(sampleIndex, 11) - 0.5) * 0.42;
      const ly = (halton(sampleIndex, 13) - 0.5) * 0.28;
      const lz = (halton(sampleIndex, 17) - 0.5) * 0.42;
      keyLight.position.set(keyBasePos.x + lx, keyBasePos.y + ly, keyBasePos.z + lz);
    }

    post.render(simTime, dt);

    if (canJitter) {
      camera.clearViewOffset();
      camera.position.copy(_savedCamPos);
      camera.quaternion.copy(_savedCamQuat);
      keyLight.position.copy(keyBasePos);

      const spp = post.getSpp();
      if (spp !== lastReportedSpp) {
        lastReportedSpp = spp;
        callbacks.onSampleProgress?.(spp, post.getMaxSpp());
      }
    }
  };

  const loop = (now: number) => {
    if (disposed) return;
    rafId = requestAnimationFrame(loop);

    const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
    lastNow = now;

    fpsFrames++;
    fpsTimer += dt;
    if (fpsTimer >= 0.5) {
      const fps = Math.round(fpsFrames / fpsTimer);
      callbacks.onFps?.(fps);
      fpsFrames = 0;
      fpsTimer = 0;
    }

    renderFrame(dt);
  };

  rafId = requestAnimationFrame(loop);

  // ResizeObserver
  const handleResize = () => {
    if (disposed) return;
    const w = Math.max(1, container.clientWidth || window.innerWidth);
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2);

    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(nextDpr);
    renderer.setSize(w, h, false);
    post.setSize(w, h, nextDpr);
    if (pathTraceMode) {
      lastReportedSpp = -1;
      callbacks.onSampleProgress?.(0, post.getMaxSpp());
    }
  };

  const resizeObserver = new ResizeObserver(handleResize);
  resizeObserver.observe(container);
  window.addEventListener('resize', handleResize);

  // =========================================================================
  // PUBLIC SCENE HANDLE API
  // =========================================================================
  const handle: SceneHandle = {
    insertCoin() {
      coinCount += 1;
      ride.triggerCoinDrop();
      startupImpulse = 1.0;
      intensitySpring.impulse(3.2);
      if (speedMode === 'paused') {
        speedMode = 'classic';
        audio.setSpeed('classic');
      }
      audio.enableFromGesture();
      audio.playCoinInsert();
      if (pathTraceMode) {
        post.resetPathTrace();
        lastReportedSpp = -1;
        callbacks.onSampleProgress?.(0, post.getMaxSpp());
      }
      callbacks.onRideState?.(true, coinCount);
    },

    setSpeed(mode: SpeedMode) {
      speedMode = mode;
      audio.setSpeed(mode);
      if (pathTraceMode) {
        post.resetPathTrace();
        lastReportedSpp = -1;
        callbacks.onSampleProgress?.(0, post.getMaxSpp());
      }
      callbacks.onRideState?.(mode !== 'paused', coinCount);
    },

    setCameraPreset(preset: CameraPreset, instant = false) {
      currentPreset = preset;
      const pose = CAMERA_PRESETS[preset];
      if (instant) {
        flight = null;
        camera.position.set(...pose.pos);
        controls.target.set(...pose.target);
        camera.fov = pose.fov;
        camera.updateProjectionMatrix();
        controls.update();
      } else {
        flight = {
          elapsed: 0,
          duration: 0.85,
          fromPos: camera.position.clone(),
          toPos: new THREE.Vector3(...pose.pos),
          fromTarget: controls.target.clone(),
          toTarget: new THREE.Vector3(...pose.target),
          fromFov: camera.fov,
          toFov: pose.fov,
        };
      }
      if (pathTraceMode) {
        post.resetPathTrace();
        lastReportedSpp = -1;
        callbacks.onSampleProgress?.(0, post.getMaxSpp());
      }
    },

    setQuality(q: QualityMode) {
      qualityMode = q;
      const targetDpr = q === 'high' ? Math.min(window.devicePixelRatio || 1, 2) : Math.min(window.devicePixelRatio || 1, 1.25);
      const w = Math.max(1, container.clientWidth || width);
      const h = Math.max(1, container.clientHeight || height);
      keyLight.shadow.mapSize.set(q === 'high' ? 2048 : 1024, q === 'high' ? 2048 : 1024);
      if (keyLight.shadow.map) {
        keyLight.shadow.map.dispose();
        keyLight.shadow.map = null;
      }
      keyLight.shadow.needsUpdate = true;
      renderer.setPixelRatio(targetDpr);
      post.setSize(w, h, targetDpr);
      post.setQuality(q);
      if (pathTraceMode) {
        lastReportedSpp = -1;
        callbacks.onSampleProgress?.(0, post.getMaxSpp());
      }
    },

    setPathTraceMode(on: boolean) {
      if (on && flight) {
        camera.position.copy(flight.toPos);
        controls.target.copy(flight.toTarget);
        camera.fov = flight.toFov;
        camera.updateProjectionMatrix();
        controls.update();
        flight = null;
      }
      pathTraceMode = on;
      lastReportedSpp = -1;
      post.setPathTraceMode(on);
      callbacks.onSampleProgress?.(0, post.getMaxSpp());
    },

    toggleAudio(): boolean {
      const on = audio.toggle();
      return on;
    },

    isAudioOn(): boolean {
      return audio.isOn();
    },

    setSong(id: SongId) {
      audio.setSong(id);
    },

    snapshot(): string {
      renderFrame(0.0);
      return canvas.toDataURL('image/png');
    },

    setView(px: number, py: number, pz: number, tx?: number, ty?: number, tz?: number) {
      flight = null;
      camera.position.set(px, py, pz);
      if (tx !== undefined && ty !== undefined && tz !== undefined) {
        controls.target.set(tx, ty, tz);
      }
      controls.update();
      if (pathTraceMode) {
        post.resetPathTrace();
        lastReportedSpp = -1;
        callbacks.onSampleProgress?.(0, post.getMaxSpp());
      }
    },

    getStats(): SceneStats {
      const renderStats = post.getSceneRenderStats();
      return {
        drawCalls: renderStats.drawCalls || renderer.info.render.calls,
        triangles: renderStats.triangles || renderer.info.render.triangles,
        spp: post.getSpp(),
        pathTrace: pathTraceMode,
        speed: speedMode,
        preset: currentPreset,
        quality: qualityMode,
      };
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      window.removeEventListener('resize', handleResize);
      controls.removeEventListener('start', onControlStart);
      controls.removeEventListener('change', onControlChange);
      controls.removeEventListener('end', onControlEnd);
      controls.dispose();
      audio.dispose();
      post.dispose();
      textures.dispose();
      envTex.dispose();

      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
          obj.geometry.dispose();
          const mat = obj.material;
          if (Array.isArray(mat)) {
            for (const m of mat) m.dispose();
          } else if (mat) {
            mat.dispose();
          }
        }
      });

      renderer.dispose();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }

      const win = window as unknown as { __QINRIDE_GEMINI4__?: SceneHandle };
      if (win.__QINRIDE_GEMINI4__ === handle) {
        delete win.__QINRIDE_GEMINI4__;
      }
    },
  };

  (window as unknown as { __QINRIDE_GEMINI4__?: SceneHandle }).__QINRIDE_GEMINI4__ = handle;

  return handle;
}
