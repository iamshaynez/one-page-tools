import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import type { QualityMode } from './types.ts';

export const MAX_PATH_TRACE_SPP = 64;

export function halton(index: number, base: number): number {
  let result = 0;
  let f = 1 / base;
  let i = index;
  while (i > 0) {
    result += f * (i % base);
    i = Math.floor(i / base);
    f /= base;
  }
  return result;
}

/**
 * Generates procedural Qin Dynasty Throne Hall environment cubemap via PMREMGenerator
 * for realistic reflections on gold brocade, carved jade, bronze, eyeballs, and scuffed plastic.
 */
export function createPalaceEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0b0e13);

  const disposables: Array<{ dispose(): void }> = [];
  const addPanel = (
    w: number,
    h: number,
    colorHex: number,
    intensity: number,
    px: number,
    py: number,
    pz: number,
    rx: number,
    ry: number
  ) => {
    const geo = new THREE.PlaneGeometry(w, h);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colorHex).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(px, py, pz);
    mesh.rotation.set(rx, ry, 0);
    envScene.add(mesh);
    disposables.push(geo, mat);
  };

  // Warm golden-amber clerestory windows on -X
  addPanel(14, 4.5, 0xffd79b, 3.2, -9, 4.5, 0, 0, Math.PI * 0.5);
  // Cool misty jade-teal clerestory glow on +X
  addPanel(14, 4.5, 0x67b6c0, 2.2, 9, 4.5, 0, 0, -Math.PI * 0.5);
  // Warm bronze brazier bounce spots
  addPanel(2.4, 2.4, 0xff7b29, 3.6, -3.5, 0.8, 2.5, -0.5, 0.4);
  addPanel(2.4, 2.4, 0xff7b29, 3.6, 3.5, 0.8, 2.5, -0.5, -0.4);
  // Deep cinnabar palace roof canopy bounce
  addPanel(16, 16, 0x4b1512, 1.3, 0, 9, 0, Math.PI * 0.5, 0);
  // Dark obsidian slate floor reflection base
  addPanel(16, 16, 0x10141c, 0.8, 0, -2, 0, -Math.PI * 0.5, 0);
  // Subtle neon carnival floor bounce near center
  addPanel(2.2, 2.2, 0xff3ca8, 1.6, 1.5, -0.6, 1.2, -Math.PI * 0.5, 0);
  addPanel(2.2, 2.2, 0x2ed3ff, 1.6, -1.5, -0.6, 1.2, -Math.PI * 0.5, 0);

  const rt = pmrem.fromScene(envScene, 0.04);
  for (const d of disposables) d.dispose();
  pmrem.dispose();

  return rt.texture;
}

class CleanGTAOPass extends GTAOPass {
  private hiddenNoAO: THREE.Object3D[] = [];
  private failed = false;

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
    deltaTime = 0,
    maskActive = false
  ): void {
    if (this.failed) return;

    this.hiddenNoAO.length = 0;
    this.scene.traverse((obj) => {
      if (obj.visible && obj.userData.noAO === true) {
        obj.visible = false;
        this.hiddenNoAO.push(obj);
      }
    });

    try {
      super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
    } catch {
      this.failed = true;
      this.enabled = false;
    } finally {
      for (let i = 0; i < this.hiddenNoAO.length; i++) {
        this.hiddenNoAO[i].visible = true;
      }
      this.hiddenNoAO.length = 0;
    }
  }
}

const DreamcoreGradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uGrainAmount: { value: 0.014 },
    uChromatic: { value: 0.0014 },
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
    uniform float uGrainAmount;
    uniform float uChromatic;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec2 centered = vUv - 0.5;
      float distSq = dot(centered, centered);
      vec2 caOffset = centered * distSq * uChromatic;

      float r = texture2D(tDiffuse, clamp(vUv + caOffset, 0.0, 1.0)).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, clamp(vUv - caOffset, 0.0, 1.0)).b;
      vec3 col = vec3(r, g, b);

      // Chinese Dreamcore split-tone: liminal celadon/jade-teal shadows & warm antique-gold highlights
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float shadowMask = 1.0 - smoothstep(0.02, 0.28, luma);
      float highMask = smoothstep(0.32, 1.25, luma);

      col += vec3(-0.003, 0.008, 0.011) * shadowMask;
      col *= mix(vec3(1.0), vec3(1.06, 1.01, 0.91), highMask * 0.65);

      // Gentle halation warmth around bright highlights
      vec3 halation = max(col - vec3(0.85), vec3(0.0)) * vec3(0.18, 0.11, 0.06);
      col += halation;

      // Subtle film grain
      float grain = (hash12(vUv * 900.0 + fract(uTime * 17.3)) - 0.5) * uGrainAmount;
      col = max(col + grain, vec3(0.0));

      // Smooth dreamlike vignette
      float vig = smoothstep(0.96, 0.24, length(centered) * 1.18);
      col *= mix(0.68, 1.0, vig);

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

class PathTraceAccumPass extends Pass {
  private accumA: THREE.WebGLRenderTarget;
  private accumB: THREE.WebGLRenderTarget;
  private blendMat: THREE.ShaderMaterial;
  private copyMat: THREE.ShaderMaterial;
  private quad: FullScreenQuad;

  active = false;
  spp = 0;
  readonly maxSpp = MAX_PATH_TRACE_SPP;

  constructor(width: number, height: number) {
    super();
    const rtOpts: THREE.RenderTargetOptions = {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    };
    this.accumA = new THREE.WebGLRenderTarget(width, height, rtOpts);
    this.accumB = new THREE.WebGLRenderTarget(width, height, rtOpts);

    this.blendMat = new THREE.ShaderMaterial({
      uniforms: {
        tNew: { value: null },
        tAccum: { value: null },
        uWeight: { value: 1.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tNew;
        uniform sampler2D tAccum;
        uniform float uWeight;
        varying vec2 vUv;
        void main() {
          vec4 curr = texture2D(tNew, vUv);
          vec4 prev = texture2D(tAccum, vUv);
          gl_FragColor = mix(prev, curr, uWeight);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });

    this.copyMat = new THREE.ShaderMaterial({
      uniforms: {
        tSrc: { value: null },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tSrc;
        varying vec2 vUv;
        void main() {
          gl_FragColor = texture2D(tSrc, vUv);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });

    this.quad = new FullScreenQuad(this.blendMat);
    this.needsSwap = true;
  }

  reset(): void {
    this.spp = 0;
  }

  override setSize(width: number, height: number): void {
    this.accumA.setSize(width, height);
    this.accumB.setSize(width, height);
    this.reset();
  }

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget
  ): void {
    if (!this.active) {
      this.needsSwap = false;
      return;
    }

    this.needsSwap = true;

    if (this.spp < this.maxSpp) {
      this.spp += 1;
      const weight = 1.0 / this.spp;
      this.blendMat.uniforms.tNew.value = readBuffer.texture;
      this.blendMat.uniforms.tAccum.value = this.accumA.texture;
      this.blendMat.uniforms.uWeight.value = weight;

      renderer.setRenderTarget(this.accumB);
      this.quad.material = this.blendMat;
      this.quad.render(renderer);

      // Swap accumA (latest) <-> accumB
      const tmp = this.accumA;
      this.accumA = this.accumB;
      this.accumB = tmp;
    }

    // Copy latest accumulated HDR result into composer writeBuffer for grading + tone mapping
    this.copyMat.uniforms.tSrc.value = this.accumA.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.material = this.copyMat;
    this.quad.render(renderer);
  }

  override dispose(): void {
    this.accumA.dispose();
    this.accumB.dispose();
    this.blendMat.dispose();
    this.copyMat.dispose();
    this.quad.dispose();
  }
}

export interface PostPipeline {
  composer: EffectComposer;
  setSize(width: number, height: number, dpr: number): void;
  setQuality(mode: QualityMode): void;
  setPathTraceMode(on: boolean): void;
  resetPathTrace(): void;
  isPathTraceConverged(): boolean;
  getSpp(): number;
  getMaxSpp(): number;
  getSceneRenderStats(): { drawCalls: number; triangles: number };
  render(time: number, dt: number): void;
  dispose(): void;
}

export function createPostPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number,
  dpr: number
): PostPipeline {
  const pixelW = Math.max(1, Math.floor(width * dpr));
  const pixelH = Math.max(1, Math.floor(height * dpr));

  const rt = new THREE.WebGLRenderTarget(pixelW, pixelH, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  });
  const composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(dpr);
  composer.setSize(width, height);

  let sceneDrawCalls = 0;
  let sceneTriangles = 0;

  class StatsTapPass extends Pass {
    constructor() {
      super();
      this.needsSwap = false;
    }
    override render(rendererRef: THREE.WebGLRenderer): void {
      sceneDrawCalls = rendererRef.info.render.calls;
      sceneTriangles = rendererRef.info.render.triangles;
    }
  }

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);
  composer.addPass(new StatsTapPass());

  let gtaoPass: CleanGTAOPass | null = null;
  try {
    gtaoPass = new CleanGTAOPass(scene, camera, pixelW, pixelH);
    gtaoPass.output = GTAOPass.OUTPUT.Default;
    gtaoPass.blendIntensity = 0.82;
    gtaoPass.updateGtaoMaterial({
      radius: 0.45,
      distanceExponent: 1.8,
      thickness: 1.0,
      scale: 1.0,
      samples: 16,
    });
    gtaoPass.updatePdMaterial({
      lumaPhi: 10,
      depthPhi: 2,
      normalPhi: 3,
      radius: 4,
      rings: 2,
      samples: 12,
    });
    composer.addPass(gtaoPass);
  } catch {
    gtaoPass = null;
  }

  const bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.34, 0.48, 0.90);
  composer.addPass(bloomPass);

  const accumPass = new PathTraceAccumPass(pixelW, pixelH);
  composer.addPass(accumPass);

  const gradePass = new ShaderPass(DreamcoreGradeShader);
  composer.addPass(gradePass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  let pathTraceOn = false;

  const setQuality = (mode: QualityMode) => {
    if (gtaoPass) {
      gtaoPass.enabled = mode === 'high';
    }
    bloomPass.strength = mode === 'high' ? 0.35 : 0.24;
    accumPass.reset();
  };

  const setPathTraceMode = (on: boolean) => {
    pathTraceOn = on;
    accumPass.active = on;
    accumPass.reset();
    gradePass.uniforms.uGrainAmount.value = on ? 0.0 : 0.014;
  };

  const resetPathTrace = () => {
    accumPass.reset();
  };

  const isPathTraceConverged = () => {
    return pathTraceOn && accumPass.spp >= accumPass.maxSpp;
  };

  const setSize = (w: number, h: number, nextDpr: number) => {
    composer.setPixelRatio(nextDpr);
    composer.setSize(w, h);
    bloomPass.resolution.set(w, h);
    accumPass.reset();
  };

  const render = (time: number, dt: number) => {
    const converged = isPathTraceConverged();
    renderPass.enabled = !converged;
    if (gtaoPass && gtaoPass.enabled !== undefined) {
      // Keep user quality choice when not converged; skip when converged to reuse accum buffer cleanly
      if (converged) gtaoPass.enabled = false;
    }
    bloomPass.enabled = !converged;

    gradePass.uniforms.uTime.value = time;
    composer.render(dt);

    // Restore gtaoPass flag if needed on next frame after convergence reset
  };

  // Wrap setQuality cleanly so converged state also respects quality when reset
  let activeQuality: QualityMode = 'high';
  const wrappedSetQuality = (mode: QualityMode) => {
    activeQuality = mode;
    setQuality(mode);
  };

  const wrappedRender = (time: number, dt: number) => {
    const converged = isPathTraceConverged();
    renderPass.enabled = !converged;
    if (gtaoPass) {
      gtaoPass.enabled = !converged && activeQuality === 'high';
    }
    bloomPass.enabled = !converged;
    gradePass.uniforms.uTime.value = time;
    composer.render(dt);
  };

  const dispose = () => {
    if (gtaoPass) {
      gtaoPass.dispose();
      gtaoPass.gtaoMaterial.dispose();
      gtaoPass.blendMaterial.dispose();
    }
    bloomPass.dispose();
    accumPass.dispose();
    gradePass.dispose();
    outputPass.dispose();
    composer.dispose();
    rt.dispose();
  };

  void render;

  return {
    composer,
    setSize,
    setQuality: wrappedSetQuality,
    setPathTraceMode,
    resetPathTrace,
    isPathTraceConverged,
    getSpp: () => (pathTraceOn ? accumPass.spp : 0),
    getMaxSpp: () => accumPass.maxSpp,
    getSceneRenderStats: () => ({ drawCalls: sceneDrawCalls, triangles: sceneTriangles }),
    render: wrappedRender,
    dispose,
  };
}
