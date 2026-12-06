/**
 * 《始皇帝的摇摇车》MiniMax M4 版 — 后期
 *
 * 渲染管线（全部来自 three 自带的 examples/jsm，没有额外依赖）：
 *   主场景（MSAA + HDR）→ 氛围层 → GTAO 环境光闭塞 → Bloom → 梦核调色 → ACES + sRGB → 镜头收尾
 * 「省电」档不经过合成器，直接出图。
 *
 * 这里没有路径追踪：three 核心不带路径追踪器，而持续动画的实时场景
 * 也不适合逐帧重启积分。质感靠 PBR + PMREM 环境反射 + GTAO + 软阴影 + Bloom 逼近。
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { Quality } from './config';

/** 梦核调色：柔焦 + 暗部偏冷紫、亮部偏暖 */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
    uSoft: { value: 0.2 },
    uSat: { value: 0.92 },
    uShadowTint: { value: new THREE.Vector3(0.012, 0.008, 0.02) },
    uHighTint: { value: new THREE.Vector3(1.06, 1.0, 0.92) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uTexel;
    uniform float uSoft;
    uniform float uSat;
    uniform vec3 uShadowTint;
    uniform vec3 uHighTint;
    varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      vec3 b = vec3(0.0);
      b += texture2D(tDiffuse, vUv + uTexel * vec2( 2.2,  0.6)).rgb;
      b += texture2D(tDiffuse, vUv + uTexel * vec2(-0.6,  2.2)).rgb;
      b += texture2D(tDiffuse, vUv + uTexel * vec2(-2.2, -0.6)).rgb;
      b += texture2D(tDiffuse, vUv + uTexel * vec2( 0.6, -2.2)).rgb;
      b += texture2D(tDiffuse, vUv + uTexel * vec2( 4.6,  4.6)).rgb;
      b += texture2D(tDiffuse, vUv + uTexel * vec2(-4.6,  4.6)).rgb;
      b += texture2D(tDiffuse, vUv + uTexel * vec2( 4.6, -4.6)).rgb;
      b += texture2D(tDiffuse, vUv + uTexel * vec2(-4.6, -4.6)).rgb;
      b *= 0.125;
      c = mix(c, b, uSoft);
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, uSat);
      c += uShadowTint * (1.0 - smoothstep(0.0, 0.45, l));
      c *= mix(vec3(1.0), uHighTint, smoothstep(0.25, 1.5, l));
      gl_FragColor = vec4(c, 1.0);
    }
  `,
};

/** 镜头收尾（显示空间）：色散、暗角、胶片颗粒 */
const FinishShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uAberration: { value: 0.012 },
    uGrain: { value: 0.035 },
    uVignette: { value: 0.42 },
  },
  vertexShader: GradeShader.vertexShader,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uAberration;
    uniform float uGrain;
    uniform float uVignette;
    varying vec2 vUv;
    float hash(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }
    void main() {
      vec2 d = vUv - 0.5;
      float r2 = dot(d, d);
      vec2 off = d * r2 * uAberration;
      vec3 c;
      c.r = texture2D(tDiffuse, vUv + off).r;
      c.g = texture2D(tDiffuse, vUv).g;
      c.b = texture2D(tDiffuse, vUv - off).b;
      float v = smoothstep(0.95, 0.25, sqrt(r2) * 1.35);
      c *= mix(1.0 - uVignette, 1.0, v);
      float g = hash(gl_FragCoord.xy + fract(uTime) * 311.7) - 0.5;
      c += g * uGrain;
      gl_FragColor = vec4(c, 1.0);
    }
  `,
};

export class Post {
  quality: Quality = 2;
  private readonly composer: EffectComposer;
  private readonly gtao: GTAOPass;
  private readonly bloom: UnrealBloomPass;
  private readonly grade: ShaderPass;
  private readonly finish: ShaderPass;
  private readonly target: THREE.WebGLRenderTarget;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly fxScene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    w: number,
    h: number,
    samples: number,
  ) {
    this.target = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples });
    this.composer = new EffectComposer(renderer, this.target);
    this.composer.addPass(new RenderPass(scene, camera));
    // 氛围层：不清屏、不清深度，接着主场景往上叠
    const fxPass = new RenderPass(fxScene, camera);
    fxPass.clear = false;
    fxPass.clearDepth = false;
    this.composer.addPass(fxPass);

    this.gtao = new GTAOPass(scene, camera, w, h);
    this.gtao.blendIntensity = 0.85;
    this.gtao.updateGtaoMaterial({
      radius: 0.42,
      distanceExponent: 1.5,
      thickness: 1.2,
      distanceFallOff: 1,
      scale: 1.15,
      samples: 12,
      screenSpaceRadius: false,
    });
    this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, radiusExponent: 1, rings: 2, samples: 12 });
    this.composer.addPass(this.gtao);

    this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.55, 0.8, 0.9);
    this.composer.addPass(this.bloom);

    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());
    this.finish = new ShaderPass(FinishShader);
    this.composer.addPass(this.finish);
  }

  setSize(w: number, h: number, pixelRatio: number): void {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(w, h);
    this.grade.uniforms.uTexel.value.set(1 / (w * pixelRatio), 1 / (h * pixelRatio));
  }

  setQuality(q: Quality): void {
    this.quality = q;
    this.gtao.enabled = q >= 2;
  }

  render(dt: number, time: number): void {
    if (this.quality === 0) {
      const r = this.renderer;
      r.setRenderTarget(null);
      r.autoClear = true;
      r.render(this.scene, this.camera);
      r.autoClear = false;
      r.render(this.fxScene, this.camera);
      r.autoClear = true;
      return;
    }
    this.finish.uniforms.uTime.value = time;
    this.composer.render(dt);
  }

  dispose(): void {
    this.gtao.dispose();
    this.bloom.dispose();
    this.grade.dispose();
    this.finish.dispose();
    this.composer.dispose();
    this.target.dispose();
  }
}
