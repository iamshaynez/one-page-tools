/**
 * 渲染管线：GTAO → Bloom → 电影级调色 → ACES 输出。
 * AO 在独立降采样缓冲里计算，高分辨率场景仍有清楚的接触阴影。
 */

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export type PostQuality = 'high' | 'medium' | 'low';

export interface PostOptions {
  scene: THREE.Scene;
  camera: THREE.Camera;
  renderer: THREE.WebGLRenderer;
  quality: PostQuality;
  reducedMotion: boolean;
  width: number;
  height: number;
}

const CinematicShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uResolution: { value: new THREE.Vector2(1440, 900) },
    uVignette: { value: 0.9 },
    uGrain: { value: 0.055 },
    uAberration: { value: 1.25 },
    uScanline: { value: 0.035 },
    uSaturation: { value: 0.9 },
    uWarmth: { value: 0.55 },
    uFade: { value: 1 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */`
    precision highp float;
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec2 uResolution;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uAberration;
    uniform float uScanline;
    uniform float uSaturation;
    uniform float uWarmth;
    uniform float uFade;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec2 uv = vUv;
      vec2 centered = uv - 0.5;
      float radius2 = dot(centered, centered);
      // 极轻的桶形畸变，让画面像从一枚旧镜头里看出去。
      uv = mix(uv, 0.5 + centered * (1.0 + radius2 * 0.012), 0.65);
      float edge = smoothstep(0.0, 0.55, length(centered));
      vec2 shift = centered * (0.0011 + radius2 * 0.0016) * uAberration;
      vec3 color;
      color.r = texture2D(tDiffuse, uv + shift).r;
      color.g = texture2D(tDiffuse, uv).g;
      color.b = texture2D(tDiffuse, uv - shift).b;

      float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
      // 阴影偏冷绿，高光偏祭祀红，形成中式梦核的怪异色温冲突。
      float shadow = 1.0 - smoothstep(0.02, 0.45, luma);
      float high = smoothstep(0.45, 1.1, luma);
      color += vec3(-0.006, 0.011, 0.004) * shadow * uWarmth;
      color += vec3(0.016, 0.002, -0.004) * high * uWarmth;
      color = mix(vec3(luma), color, uSaturation);
      color = pow(max(color, vec3(0.0)), vec3(0.975, 1.0, 1.018));

      float vignette = smoothstep(0.98, 0.28, length(centered * vec2(0.92, 1.13)));
      color *= mix(1.0, vignette, uVignette);

      float scan = sin((uv.y * uResolution.y) * 1.37 + uTime * 0.9) * 0.5 + 0.5;
      color *= 1.0 - uScanline * (scan - 0.5) * 0.32;
      float grain = hash12(uv * uResolution + fract(uTime) * 173.0) - 0.5;
      color += grain * uGrain * (0.35 + luma * 0.55);
      // 边角轻微的红色渗透，像旧放映机的跑光。
      color.r += edge * 0.012 * uWarmth;
      color *= uFade;
      gl_FragColor = vec4(max(color, vec3(0.0)), 1.0);
    }
  `,
};

export class CinematicPost {
  readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly gtao: GTAOPass | null;
  private readonly bloom: UnrealBloomPass;
  private readonly cinema: ShaderPass;
  private readonly output: OutputPass;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.Camera;
  private readonly quality: PostQuality;
  private disposed = false;
  private width: number;
  private height: number;
  private pixelRatio: number;

  constructor(options: PostOptions) {
    this.scene = options.scene;
    this.camera = options.camera;
    this.renderer = options.renderer;
    this.quality = options.quality;
    this.width = options.width;
    this.height = options.height;
    this.pixelRatio = this.renderer.getPixelRatio();

    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);

    if (options.quality !== 'low') {
      this.gtao = new GTAOPass(this.scene, this.camera, 16, 16);
      this.gtao.output = GTAOPass.OUTPUT.Default;
      this.gtao.blendIntensity = options.quality === 'high' ? 0.92 : 0.72;
      this.gtao.updateGtaoMaterial({
        radius: options.quality === 'high' ? 0.28 : 0.22,
        distanceExponent: 1.7,
        thickness: 0.7,
        distanceFallOff: 1.0,
        scale: 1.18,
        samples: options.quality === 'high' ? 16 : 10,
        screenSpaceRadius: false,
      });
      this.gtao.updatePdMaterial({
        lumaPhi: 10,
        depthPhi: 2,
        normalPhi: 3,
        radius: options.quality === 'high' ? 6 : 5,
        rings: options.quality === 'high' ? 2 : 1,
        samples: options.quality === 'high' ? 16 : 10,
      });
      this.composer.addPass(this.gtao);
    } else {
      this.gtao = null;
    }

    // 线性 HDR 里先做泛光，再由 OutputPass 一次 ACES 压缩到屏幕；
    // 最后才做胶片颗粒与暗角，避免高光在 sRGB 里糊成一团白。
    this.bloom = new UnrealBloomPass(
      new THREE.Vector2(options.width, options.height),
      options.quality === 'high' ? 0.22 : 0.16,
      0.46,
      0.92,
    );
    this.bloom.threshold = 0.92;
    this.bloom.strength = options.quality === 'high' ? 0.22 : 0.17;
    this.bloom.radius = 0.45;
    this.composer.addPass(this.bloom);

    this.output = new OutputPass();
    this.composer.addPass(this.output);

    this.cinema = new ShaderPass(CinematicShader);
    this.cinema.uniforms.uGrain.value = options.reducedMotion ? 0.018 : 0.032;
    this.cinema.uniforms.uVignette.value = 0.62;
    this.cinema.uniforms.uSaturation.value = 1.0;
    this.cinema.uniforms.uWarmth.value = 0.4;
    this.cinema.uniforms.uAberration.value = 0.8;
    this.composer.addPass(this.cinema);

    this.resize(options.width, options.height, this.pixelRatio);
  }

  resize(width: number, height: number, pixelRatio: number): void {
    if (this.disposed) return;
    const safeWidth = Math.max(320, Math.floor(width));
    const safeHeight = Math.max(240, Math.floor(height));
    this.width = safeWidth;
    this.height = safeHeight;
    this.pixelRatio = Math.max(0.75, Math.min(2, pixelRatio));
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(safeWidth, safeHeight, false);
    this.composer.setPixelRatio(this.pixelRatio);
    this.composer.setSize(safeWidth, safeHeight);
    this.cinema.uniforms.uResolution.value.set(
      safeWidth * this.pixelRatio,
      safeHeight * this.pixelRatio,
    );
    this.bloom.setSize(safeWidth * this.pixelRatio, safeHeight * this.pixelRatio);
    if (this.gtao) {
      const aoScale = this.quality === 'high' ? 0.62 : 0.5;
      this.gtao.setSize(
        Math.max(1, Math.round(safeWidth * this.pixelRatio * aoScale)),
        Math.max(1, Math.round(safeHeight * this.pixelRatio * aoScale)),
      );
    }
  }

  render(time: number, delta: number): void {
    if (this.disposed) return;
    this.cinema.uniforms.uTime.value = time;
    this.cinema.uniforms.uFade.value = Math.min(1, this.cinema.uniforms.uFade.value + delta * 0.6);
    this.composer.render(delta);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.gtao?.dispose();
    this.bloom.dispose();
    this.cinema.dispose();
    this.output.dispose();
    this.composer.dispose();
    // RenderPass 没有 GPU 资源，但显式清空引用。
    void this.renderPass;
  }
}
