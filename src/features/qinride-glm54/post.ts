// 后期链：SSAO 环境光闭塞 + 泛光 + 「中式梦核」调色（暗角/颗粒/微色散）。
// 真路径追踪在离线网页里跑不动，用 AO + 全局光照近似逼近。
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uGrain: { value: 0.03 },
    uVignette: { value: 0.55 },
    uAberration: { value: 0.0022 },
    uWarmth: { value: 0.04 },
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
    uniform float uTime;
    uniform float uGrain;
    uniform float uVignette;
    uniform float uAberration;
    uniform float uWarmth;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7)) + uTime * 43.7) * 43758.5453);
    }

    void main() {
      vec2 uv = vUv;
      vec2 fromCenter = uv - 0.5;
      float r2 = dot(fromCenter, fromCenter);
      // 微色散：边缘 RGB 微微错开
      vec2 caOff = fromCenter * uAberration * (0.5 + r2 * 3.0);
      float cr = texture2D(tDiffuse, uv - caOff).r;
      vec2 gb = vec2(texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv + caOff).b);
      vec3 col = vec3(cr, gb.x, gb.y);
      // 暗角
      float vig = smoothstep(0.95, 0.18, r2 * uVignette * 2.4);
      col *= mix(1.0, vig, 0.9);
      // 颗粒
      float g = hash(uv * vec2(1920.0, 1080.0)) - 0.5;
      col += g * uGrain;
      // 中式梦核：一点暖 lifted shadow，冷高光
      col += uWarmth * vec3(0.9, 0.55, 0.3) * (1.0 - smoothstep(0.0, 0.55, dot(col, vec3(0.333))));
      col.b = mix(col.b, col.b * 1.04 + 0.012, smoothstep(0.35, 1.0, dot(col, vec3(0.333))));
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export interface PostChain {
  composer: EffectComposer;
  setSize(w: number, h: number): void;
  setSSAO(enabled: boolean): void;
  update(time: number): void;
  dispose(): void;
}

export function createPost(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, width: number, height: number, pixelRatio: number): PostChain {
  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(width, height);

  // SSAO 直接渲染场景（自带 beauty 渲染），不可用时退回普通 RenderPass
  const ssao = new SSAOPass(scene, camera, width, height);
  ssao.kernelRadius = 0.55;
  ssao.minDistance = 0.004;
  ssao.maxDistance = 0.16;
  let ssaoEnabled = false;

  const renderPass = new RenderPass(scene, camera);

  const bloom = new UnrealBloomPass(new THREE.Vector2(width, height), 0.5, 0.55, 0.82);

  const grade = new ShaderPass(GradeShader);

  const output = new OutputPass();

  const applyChain = () => {
    for (const p of [...composer.passes]) composer.removePass(p);
    if (ssaoEnabled) composer.addPass(ssao);
    else composer.addPass(renderPass);
    composer.addPass(bloom);
    composer.addPass(grade);
    composer.addPass(output);
  };
  applyChain();

  return {
    composer,
    setSize(w: number, h: number) {
      composer.setSize(w, h);
      ssao.setSize(w, h);
      bloom.setSize(w, h);
    },
    setSSAO(enabled: boolean) {
      if (enabled !== ssaoEnabled) {
        ssaoEnabled = enabled;
        applyChain();
      }
    },
    update(time: number) {
      grade.uniforms.uTime.value = time;
    },
    dispose() {
      ssao.dispose();
      bloom.dispose();
      composer.dispose();
    },
  };
}
