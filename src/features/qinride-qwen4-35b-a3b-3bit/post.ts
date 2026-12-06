/**
 * 后期链：GTAO 环境光闭塞（高配）+ Bloom + 梦核调色
 * （暗角 / 胶片颗粒 / 青影暖光）+ OutputPass（ACES 色调映射）。
 * 「路径追踪级质感」的实时逼近——逐帧路径追踪不在这台机器的预算里。
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { Tier } from './types';

/** 梦核调色：暗角 + 颗粒 + 青影暖光分离 */
const DreamGradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uGrain: { value: 0.055 },
    uVignette: { value: 0.9 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uGrain;
    uniform float uVignette;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      // 暗角
      vec2 d = vUv - 0.5;
      float vig = 1.0 - uVignette * dot(d, d) * 1.9;
      c.rgb *= clamp(vig, 0.0, 1.0);
      // 青影暖光：暗部提青、亮部推暖
      float lum = dot(c.rgb, vec3(0.299, 0.587, 0.114));
      c.rgb += vec3(-0.012, 0.006, 0.03) * (1.0 - lum);
      c.rgb += vec3(0.03, 0.014, -0.008) * lum * lum;
      // 胶片颗粒
      float g = hash(vUv * vec2(1920.0, 1080.0) + fract(uTime) * 43.7) - 0.5;
      c.rgb += g * uGrain * (0.4 + 0.6 * (1.0 - lum));
      // 注意：GLSL 向量 swizzle 只有 xyzw / rgba 单字母——没有 .alpha
      gl_FragColor = vec4(c.rgb, c.w);
    }`,
};

export interface PostHandle {
  composer: EffectComposer;
  gradePass: ShaderPass;
  setSize(w: number, h: number): void;
  dispose(): void;
}

export function buildPost(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, tier: Tier): PostHandle {
  const size = new THREE.Vector2();
  renderer.getSize(size);
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));

  if (tier === 'high') {
    const gtao = new GTAOPass(scene, camera, size.x, size.y);
    gtao.output = GTAOPass.OUTPUT.Default;
    try {
      gtao.updateGtaoMaterial({ radius: 0.32, distanceExponent: 1.2, thickness: 0.6, scale: 1.1, samples: 16, distanceFallOff: 1 });
    } catch { /* 参数名跨版本漂移时退回默认 */ }
    composer.addPass(gtao);
  }

  const bloom = new UnrealBloomPass(size.clone(), tier === 'high' ? 0.5 : 0.38, 0.7, 0.82);
  composer.addPass(bloom);

  const grade = new ShaderPass(DreamGradeShader);
  composer.addPass(grade);
  composer.addPass(new OutputPass());

  return {
    composer,
    gradePass: grade,
    setSize(w: number, h: number): void {
      composer.setSize(w, h);
    },
    dispose(): void {
      composer.dispose();
    },
  };
}