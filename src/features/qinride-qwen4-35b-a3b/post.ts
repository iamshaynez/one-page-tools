/**
 * 渲染管线 —— 「路径追踪级质感」的诚实平替。
 *
 * 不做逐帧路径追踪：那是电影离线渲染的活。这里用一套逼近——
 * PMREM 程序化环境球给金属与玉提供可信的反射，GTAOPass 在墙根、
 * 袖褶、珠串缝里压出接触阴影，UnrealBloom 只让过曝的彩灯起爆，
 * 最后加一层胶片颗粒与暗角，把整幅画面往「梦核」的昏暗里再按一按。
 * ACES 色调映射在 OutputPass 里收口。
 *
 * 光柱、烟这类半透明特效会被 GTAO 的深度/法线预 pass 当成实体，
 * 所以在 AO 的 override 渲染期间把它们临时藏起来（见 noAOWrap）。
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// ---------------------------------------------------------------------------
// 颗粒 + 暗角 + 阴影微冷的梦核滤镜
// ---------------------------------------------------------------------------
const DreamGradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uGrain: { value: 0.055 },
    uVignette: { value: 0.62 },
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
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }

    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float luma = dot(c.rgb, vec3(0.299, 0.587, 0.114));

      // 暗角：四角沉下去，像回忆边缘的失焦
      float d = length(vUv - 0.5);
      float vig = smoothstep(0.95, 0.30, d);
      c.rgb *= mix(1.0, 0.35 + 0.65 * vig, uVignette);

      // 阴影里掺一点冷蓝：大殿的夜不是黑的，是蓝的
      c.rgb = mix(c.rgb, c.rgb * vec3(0.92, 0.96, 1.10), (1.0 - smoothstep(0.0, 0.45, luma)) * 0.5);

      // 胶片颗粒：暗部更明显，随时间跳动
      float n = hash(vUv * (1.0 + fract(uTime) * 0.0173) + uTime * 61.7);
      c.rgb += (n - 0.5) * uGrain * (0.35 + 0.65 * (1.0 - luma));

      gl_FragColor = vec4(c.rgb, c.a);
    }
  `,
};

export interface PostRig {
  composer: EffectComposer;
  setTime(t: number): void;
  setSize(w: number, h: number): void;
  dispose(): void;
}

export function createPost(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  opts: { ao: boolean; width: number; height: number },
): PostRig {
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));

  let gtao: GTAOPass | null = null;
  let restoreAO: (() => void) | null = null;

  if (opts.ao) {
    gtao = new GTAOPass(scene, camera, opts.width, opts.height);
    gtao.blendIntensity = 0.85;
    gtao.updateGtaoMaterial({ radius: 0.22, distanceExponent: 1.0, thickness: 0.08, samples: 16 });
    composer.addPass(gtao);
    restoreAO = wrapNoAOWrap(gtao, scene);
  }

  const bloom = new UnrealBloomPass(new THREE.Vector2(opts.width, opts.height), 0.62, 0.55, 0.82);
  composer.addPass(bloom);

  const grade = new ShaderPass(DreamGradeShader);
  composer.addPass(grade);

  composer.addPass(new OutputPass());

  const setSize = (w: number, h: number): void => {
    composer.setSize(w, h);
  };

  const dispose = (): void => {
    restoreAO?.();
    for (const pass of composer.passes) pass.dispose();
    composer.dispose();
  };

  return {
    composer,
    setTime: (t: number) => { grade.uniforms.uTime.value = t; },
    setSize,
    dispose,
  };
}

// ---------------------------------------------------------------------------
// GTAO 内部钩子：override（深度/法线）渲染期间把 noAO 特效藏起来
// ---------------------------------------------------------------------------
interface GtaoInternals {
  _renderOverride(
    renderer: THREE.WebGLRenderer,
    overrideMaterial: THREE.Material,
    renderTarget: THREE.WebGLRenderTarget,
    clearColor: THREE.Color | null,
    clearAlpha: number | null,
  ): void;
}

function wrapNoAOWrap(gtao: GTAOPass, scene: THREE.Scene): () => void {
  const internals = gtao as unknown as GtaoInternals;
  const original = internals._renderOverride;
  if (typeof original !== 'function') return () => { };

  const hidden: THREE.Object3D[] = [];
  const patched = function (
    this: unknown,
    renderer: THREE.WebGLRenderer,
    overrideMaterial: THREE.Material,
    renderTarget: THREE.WebGLRenderTarget,
    clearColor: THREE.Color | null,
    clearAlpha: number | null,
  ): void {
    scene.traverse((o) => {
      if (o.visible && o.userData.noAO) {
        o.visible = false;
        hidden.push(o);
      }
    });
    try {
      original.call(this, renderer, overrideMaterial, renderTarget, clearColor, clearAlpha);
    } finally {
      for (const o of hidden) o.visible = true;
      hidden.length = 0;
    }
  };
  internals._renderOverride = patched;
  return () => { internals._renderOverride = original; };
}

// ---------------------------------------------------------------------------
// PMREM 程序化环境：一间不存在的暗室，冷顶光 + 暖侧墙 + 一抹红
// 金属、玉、清漆塑料全靠它反光
// ---------------------------------------------------------------------------
export function buildEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const envScene = new THREE.Scene();
  const room = new THREE.Mesh(
    new THREE.BoxGeometry(12, 8, 12),
    new THREE.MeshBasicMaterial({ color: 0x0b0a10, side: THREE.BackSide }),
  );
  envScene.add(room);

  const glow = (w: number, h: number, color: number, intensity: number, pos: [number, number, number], rot: [number, number, number]) => {
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(...pos);
    m.rotation.set(...rot);
    envScene.add(m);
  };
  // 顶：藻井漏下来的冷天光
  glow(7, 7, 0x93a7d8, 1.5, [0, 3.9, 0], [Math.PI / 2, 0, 0]);
  // 左壁：高窗的月
  glow(4, 3, 0xa8bce8, 0.9, [-5.9, 1.2, 0], [0, Math.PI / 2, 0]);
  // 右壁：炭火的暖
  glow(3, 2, 0xff7a3a, 0.35, [5.9, -0.5, 1], [0, -Math.PI / 2, 0]);
  // 前：摇摇车方向的彩灯混色
  glow(4, 2.5, 0x7a5aff, 0.28, [0, 0, -5.9], [0, 0, 0]);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  envScene.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
  });
  return rt.texture;
}