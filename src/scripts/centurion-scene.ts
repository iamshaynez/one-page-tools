/**
 * 《百夫长》场景 — 一张钛金属黑卡悬浮在暗色影棚里，可 360° 端详。
 *
 * 几何：自定义倒角扫掠（圆角矩形轮廓 × 四分之一椭圆倒角剖面），解析法线，边缘高光不断续；
 *       芯片是量自实拍贴图的真几何——圆角底板，顶面上刻线围出的金属块与三个凸点各自挤出、倒角
 * 材质：albedo / 法线 / 粗糙度 / 金属度 / 介质反射五图，MeshPhysical「黑漆面」（介质底材 + 清漆层）+ 各向异性
 * 灯光：PMREM 程序影棚（条灯 / 地面反光板 / 轮廓灯）+ 光扫面光 + 轮廓聚光 + 地板光池与镜面倒影；
 *       芯片另有一张带补光的环境贴图（CHIP_LIGHT），卡身不受影响
 * 后期：MSAA → Bloom → ACES → 调色（S 曲线、冷暖分离）/ 颗粒 / 暗角 / 轻微色散
 * 交互：拖拽 360°（惯性）、滚轮 / 双指推拉、闲置自转、光扫、翻面、留影
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  AUTO_SPEED, CARD, CHIP, CHIP_LIGHT, STUDIOS, TEXTURE_BASE_W, cardCssWidth, chipFootprint, clampPitch, damp, dampAngle, fitDistance,
  pickTextureTier, mulberry32, sweepPath, wrapAngle, YAW_RATE, type Panel, type Studio,
} from './centurion-core';
import { loadCardFonts, paintBack, paintFront, paintFrontFromPhoto, type TextureSet } from './centurion-art';
import { CHIP_DOTS, CHIP_PADS } from './centurion-chip-pads';
import frontPhoto4x from '../assets/centurion-front-4x.webp';
import frontPhoto2x from '../assets/centurion-front-2x.webp';
import frontPhoto1x from '../assets/centurion-front-1x.webp';

export interface SceneTick {
  yaw: number; pitch: number; zoom: number;
  front: boolean;       // 正面朝向观者
  dragging: boolean;
  auto: boolean;
  fps: number;
}
export interface SceneOptions {
  onReady?(): void;
  onTick?(info: SceneTick): void;
  /** 右侧被面板占去的宽度（CSS px）：取景把卡摆到余下画面的正中，并不与面板重叠 */
  rightInset?(): number;
}
export interface SceneHandle {
  setStudio(key: string): void;
  flip(): void;
  sweep(): void;
  /** 仅诊断：把光扫定格在进度 t（0–1） */
  sweepAt(t: number): void;
  setAuto(on: boolean): void;
  reset(): void;
  /** 调试用：立刻摆到给定方位与俯仰；给了 zoom 就连缩放一起定下（省去等阻尼） */
  setView(yaw: number, pitch: number, zoom?: number): void;
  /** 相对转动（键盘用） */
  nudge(dYaw: number, dPitch: number): void;
  snapshot(): Promise<Blob | null>;
  /** 仅诊断：读回当前帧 */
  dataUrl(): string;
  /** 仅诊断：导出程序化贴图 */
  debugTexture(face: 'front' | 'back', layer?: keyof TextureSet): string;
  /** 仅诊断：实时调卡面材质（mirror=true 时变成纯镜子，直接看它照见的环境） */
  tune(p: { mirror?: boolean; ior?: number; clearcoat?: number; clearcoatRoughness?: number; anisotropy?: number; roughness?: number; envMapIntensity?: number;
    /** 芯片：换一套补光重烘环境贴图 / 改触点与倒角的粗糙度 / 改倒角映环境的倍率 */
    chipLight?: Panel[]; chipPadRough?: number; chipRimRough?: number; chipRimGain?: number }): void;
  stats(): Record<string, unknown>;
  dispose(): void;
}

const FLOOR_Y = -3.0;          // 地板（厘米）：离卡底 3mm——再低，倒影就落到画框之外了
const FADE = 9;                // 反射随深度淡出（越大越清晰）
const FOV = 26;
const INTRO_YAW = -0.34, INTRO_PITCH = 0.14;
const PRINT_GLOW = 0.75;         // 印刷图案的自发光：画面亮度主要靠它，灯只负责反光，黑才黑得下去

/** 倒角剖面：w 水平宽度（盖面的内缩量），v 竖直高度——四分之一椭圆 */
interface Bevel { w: number; v: number; segs: number }
const round = (size: number, segs: number): Bevel => ({ w: size, v: size, segs });

// ---------------------------------------------------------------------------
// 几何：圆角倒角板（卡体 / 芯片底板共用）。分组 0 正面 · 1 背面 · 2 侧壁与倒角
// ---------------------------------------------------------------------------
function roundedPlate(w: number, h: number, t: number, r: number, front: Bevel, back: Bevel, cornerSegs = 16): THREE.BufferGeometry {
  const outline: THREE.Vector2[] = [], normal: THREE.Vector2[] = [];
  const corners: Array<[number, number, number]> = [[w / 2 - r, -h / 2 + r, -Math.PI / 2], [w / 2 - r, h / 2 - r, 0], [-w / 2 + r, h / 2 - r, Math.PI / 2], [-w / 2 + r, -h / 2 + r, Math.PI]];
  for (const [cx, cy, a0] of corners) {
    for (let i = 0; i <= cornerSegs; i++) {
      const a = a0 + (i / cornerSegs) * (Math.PI / 2);
      outline.push(new THREE.Vector2(cx + Math.cos(a) * r, cy + Math.sin(a) * r));
      normal.push(new THREE.Vector2(Math.cos(a), Math.sin(a)));
    }
  }
  // 剖面：正面倒角（盖沿 → 直壁）→ 背面倒角（直壁 → 盖沿）。法线取椭圆的外法线：正弦、余弦按两轴长度加权
  const D = t - front.v - back.v;
  const prof: Array<{ inset: number; z: number; out: number; up: number }> = [];
  const step = (b: Bevel, i: number, z0: number, up: number) => {
    const sn = Math.sin((i / b.segs) * (Math.PI / 2)), cs = Math.cos((i / b.segs) * (Math.PI / 2)), n = Math.hypot(b.v * sn, b.w * cs);
    prof.push({ inset: b.w * (1 - sn), z: z0 + up * b.v * cs, out: (b.v * sn) / n, up: (up * b.w * cs) / n });
  };
  for (let i = 0; i <= front.segs; i++) step(front, i, D / 2, 1);
  for (let i = back.segs; i >= 0; i--) step(back, i, -D / 2, -1);

  const pos: number[] = [], nor: number[] = [], uv: number[] = [];
  const tri = (a: number[], b: number[], c: number[], n: number[], uva: number[], uvb: number[], uvc: number[]) => {
    // 绕向统一：几何法线须与期望法线同向
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const cr = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
    const flip = cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] < 0;
    for (const [p, u] of flip ? [[a, uva], [c, uvc], [b, uvb]] : [[a, uva], [b, uvb], [c, uvc]]) { pos.push(p[0], p[1], p[2]); nor.push(n[0], n[1], n[2]); uv.push(u[0], u[1]); }
  };

  // 正面盖：内缩轮廓三角化
  const inner = outline.map((p, i) => p.clone().addScaledVector(normal[i], -front.w));
  const faces = THREE.ShapeUtils.triangulateShape(inner, []);
  const nFront = faces.length;
  const capUv = (x: number, y: number, front: boolean): [number, number] => front ? [x / w + 0.5, y / h + 0.5] : [0.5 - x / w, y / h + 0.5];
  for (const f of faces) tri([inner[f[0]].x, inner[f[0]].y, t / 2], [inner[f[1]].x, inner[f[1]].y, t / 2], [inner[f[2]].x, inner[f[2]].y, t / 2], [0, 0, 1], capUv(inner[f[0]].x, inner[f[0]].y, true), capUv(inner[f[1]].x, inner[f[1]].y, true), capUv(inner[f[2]].x, inner[f[2]].y, true));
  for (const f of faces) tri([inner[f[0]].x, inner[f[0]].y, -t / 2], [inner[f[1]].x, inner[f[1]].y, -t / 2], [inner[f[2]].x, inner[f[2]].y, -t / 2], [0, 0, -1], capUv(inner[f[0]].x, inner[f[0]].y, false), capUv(inner[f[1]].x, inner[f[1]].y, false), capUv(inner[f[2]].x, inner[f[2]].y, false));

  // 侧壁：沿轮廓扫掠剖面
  const N = outline.length, M = prof.length;
  const sidePoint = (j: number, k: number) => { const jj = (j + N) % N, p = prof[k]; return [outline[jj].x - normal[jj].x * p.inset, outline[jj].y - normal[jj].y * p.inset, p.z] as number[]; };
  const sideNormal = (j: number, k: number) => { const jj = (j + N) % N, p = prof[k]; return [normal[jj].x * p.out, normal[jj].y * p.out, p.up]; };
  const sideUv = (j: number, k: number): [number, number] => [j / N, k / (M - 1)];
  for (let j = 0; j < N; j++) for (let k = 0; k < M - 1; k++) {
    const a = sidePoint(j, k), b = sidePoint(j + 1, k), c = sidePoint(j + 1, k + 1), d = sidePoint(j, k + 1);
    const n = sideNormal(j, k);
    tri(a, b, c, n, sideUv(j, k), sideUv(j + 1, k), sideUv(j + 1, k + 1));
    tri(a, c, d, n, sideUv(j, k), sideUv(j + 1, k + 1), sideUv(j, k + 1));
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const nSide = (pos.length / 3) - nFront * 6;
  g.addGroup(0, nFront * 3, 0);
  g.addGroup(nFront * 3, nFront * 3, 1);
  g.addGroup(nFront * 6, nSide, 2);
  return g;
}

// ---------------------------------------------------------------------------
// 材质
// ---------------------------------------------------------------------------
function toTexture(canvas: HTMLCanvasElement, srgb: boolean, aniso: number): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  return t;
}

/** 反射克隆体：随入地深度淡出 */
function reflectionFade(mat: THREE.Material): void {
  mat.transparent = true;
  mat.depthWrite = true;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFloorY = { value: FLOOR_Y };
    shader.uniforms.uFade = { value: FADE };
    shader.vertexShader = `varying float vReflY;\n${shader.vertexShader}`.replace(
      '#include <worldpos_vertex>',
      '#include <worldpos_vertex>\n vReflY = ( modelMatrix * vec4( transformed, 1.0 ) ).y;',
    );
    shader.fragmentShader = `varying float vReflY;\nuniform float uFloorY;\nuniform float uFade;\n${shader.fragmentShader}`.replace(
      '#include <clipping_planes_fragment>',
      '#include <clipping_planes_fragment>\n { float d = clamp( ( uFloorY - vReflY ) / uFade, 0.0, 1.0 ); diffuseColor.a *= ( 1.0 - d ) * ( 1.0 - d ); }',
    );
  };
  mat.customProgramCacheKey = () => 'centurion-reflect';
}

function physical(params: THREE.MeshPhysicalMaterialParameters, reflect: boolean, opacity = 1): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({ ...params, dithering: true });
  if (reflect) { m.opacity = opacity; reflectionFade(m); }
  return m;
}

interface Textures {
  front: Record<keyof TextureSet, THREE.Texture>; back: Record<keyof TextureSet, THREE.Texture>;
  frontNormal: number;   // 法线强度：原图派生的浮雕更细，用得比程序化卡面低
  fromPhoto: boolean;    // 正面是否来自实拍原图
}
function textureSet(set: TextureSet, aniso: number): Record<keyof TextureSet, THREE.Texture> {
  return {
    albedo: toTexture(set.albedo, true, aniso), normal: toTexture(set.normal, false, aniso),
    rough: toTexture(set.rough, false, aniso), metal: toTexture(set.metal, false, aniso), specular: toTexture(set.specular, true, aniso),
  };
}

/** Vite 下静态资源导入运行时是 URL 字符串；astro/client 的类型却标成 ImageMetadata，两者都兼容 */
function assetUrl(mod: string | { src: string }): string { return typeof mod === 'string' ? mod : mod.src; }

/** 载入正面校正图；失败返回 null（随后回退到程序化卡面） */
function loadPhoto(mod: string | { src: string }): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const url = assetUrl(mod);
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

// ---------------------------------------------------------------------------
// 芯片：圆角底板，顶面上是刻线围出的金属块和三个凸点。轮廓与分区量自实拍贴图
// （centurion-chip-pads.ts：毫米，原点在底板中心，x 向右、y 向上）
// ---------------------------------------------------------------------------
const GOLD = new THREE.Color().setRGB(1, 0.78, 0.4);           // 金的反射率（线性，按实测值略调）：金的颜色来自它反射的光，不是颜料
// 槽底：刻线里那层金又糙又暗。槽只有 0.12 mm 宽，阴影贴图分不出这么细的自阴影，暗下去得靠材料
const GROOVE = new THREE.Color().setRGB(0.5, 0.33, 0.14);

/** 一块凸起的剖面：直壁高 wall；壁脚与顶沿各接一道斜面（宽 edge、高 rise，四分之一椭圆）。base 指明多边形给的是哪一圈的轮廓 */
interface Raised { wall: number; rise: number; edge: number; base: 'cap' | 'wall' }
// 凸起的金属块：多边形是顶面。顶沿的小斜面伸进刻线里，刻线就是冲压出来的浅槽——受光一侧的坡面亮，背光一侧暗
const PAD: Raised = { wall: 0.02, rise: 0.014, edge: 0.03, base: 'cap' };
// 凸点：多边形是直壁（量出来的鼓包外沿），顶面缩成一小块，四周全是矮而缓的斜面——整个就是个扁鼓包
const DOT: Raised = { wall: 0.004, rise: 0.013, edge: 0.14, base: 'wall' };
// 各块顶面的法线各歪一点（弧度）：冲压出来的金属面没有哪两块是严格共面的，映出的光才会一块一个色
const PAD_TILT = 0.03;
const RIM_GAIN = 2;                                                     // 倒角映环境的倍率

function shapeOf(flat: ReadonlyArray<number>): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(flat[0], flat[1]);
  for (let i = 2; i < flat.length; i += 2) s.lineTo(flat[i], flat[i + 1]);
  s.closePath();
  return s;
}

/** 按多边形挤出一块凸起：底面落在 z = 0，总高 wall + 2·rise。斜面上相邻面夹角不超过 30° 的法线抹匀，更陡的棱保持锐利。
 * top 给出顶面的法线方向（null 表示不抹平）——抹匀会把斜面的斜法线带到顶面外沿，顶面被三角化成一扇扇三角形，
 * 斜法线插值出来就是一道道折痕，金属一反光就看得见，所以顶面的法线一律写成给定方向 */
function raised(flat: ReadonlyArray<number>, spec: Raised, segs: number, top: readonly [number, number] | null): THREE.BufferGeometry {
  const raw = new THREE.ExtrudeGeometry(shapeOf(flat), {
    depth: spec.wall, bevelEnabled: true, bevelThickness: spec.rise, bevelSize: spec.edge,
    bevelOffset: spec.base === 'wall' ? -spec.edge : 0,      // 以直壁为轮廓时，斜面向内收；以顶面为轮廓时，斜面向外伸
    bevelSegments: segs, curveSegments: 1,
  });
  raw.translate(0, 0, spec.rise);
  const g = toCreasedNormals(raw, Math.PI / 6);
  raw.dispose();
  if (top) {
    const len = Math.hypot(top[0], top[1], 1);
    const pos = g.attributes.position, nor = g.attributes.normal, z = spec.wall + 2 * spec.rise - 1e-5;
    for (let i = 0; i < pos.count; i++) if (pos.getZ(i) > z) nor.setXYZ(i, top[0] / len, top[1] / len, 1 / len);
  }
  return g;
}

/** 同一种材料的几块合成一个网格 */
function fused(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!g) throw new Error('芯片几何合并失败');
  return g;
}

/** 芯片各面的材料（记录下来，换影棚时给它们换上芯片专用的环境贴图） */
interface ChipMaterials { pad: THREE.MeshPhysicalMaterial; rim: THREE.MeshPhysicalMaterial; groove: THREE.MeshPhysicalMaterial }
function buildChip(reflect: boolean): { group: THREE.Group; mats: ChipMaterials } {
  const fp = chipFootprint();
  // 触点：缎面的金。倒角、斜面与侧壁：抛光的金（留一点糙，亮边才不闪成虚线）。槽底：又糙又暗的金——槽只有 0.12 mm 宽，阴影贴图分不出这么细的自阴影，暗下去得靠材料
  const pad = physical({ color: GOLD, metalness: 1, roughness: 0.3, envMapIntensity: 1 }, reflect, 0.75);
  // 倒角映环境时按倍率加亮：照片里那圈亮边几乎过曝，触点却只是沉金——实拍时亮边照见的是低处的大光源，影棚里没有，按倍数补。
  // 倒角比触点糙一些：再抛光，条灯映在不到一像素宽的倒角上就闪成虚线
  const rim = physical({ color: GOLD, metalness: 1, roughness: 0.36, envMapIntensity: RIM_GAIN }, reflect, 0.75);
  const groove = physical({ color: GROOVE, metalness: 1, roughness: 0.5, envMapIntensity: 1 }, reflect, 0.75);
  // 底板：顶面是槽底；侧壁连那圈宽倒角（照片里的亮边）是抛光的金。背面那点倒角埋在卡里，看不见
  const plate = new THREE.Mesh(
    roundedPlate(fp.w, fp.h, CHIP.t, fp.r, { w: CHIP.bevel, v: CHIP.bevelRise, segs: 5 }, round(0.02, 1), 10),
    [groove, groove, rim],
  );
  plate.castShadow = true;
  const top = CHIP.t / 2 - 0.002;                 // 略微沉进顶面，免得共面闪烁
  const tilt = mulberry32(11);                    // 固定种子：每次打开，各块的歪法都一样
  const padTop = (): [number, number] => [(tilt() * 2 - 1) * PAD_TILT, (tilt() * 2 - 1) * PAD_TILT];
  const pads = new THREE.Mesh(fused(CHIP_PADS.map((p) => raised(p, PAD, 4, padTop()))), pad);
  pads.position.z = top;
  // 凸点不指定顶面法线：它们几乎全是斜面，法线抹匀了略呈拱形，才像个鼓包
  const dots = new THREE.Mesh(fused(CHIP_DOTS.map((d) => raised(d, DOT, 4, null))), rim);
  dots.position.z = top + PAD.wall + 2 * PAD.rise - 0.002;
  const g = new THREE.Group();
  g.add(plate, pads, dots);
  g.name = 'chip';
  return { group: g, mats: { pad, rim, groove } };
}

function buildCard(tex: Textures, reflect: boolean, chipMats: ChipMaterials[]): THREE.Group {
  const face = (t: Record<keyof TextureSet, THREE.Texture>, clearcoat: number, normalScale: number) => physical({
    map: t.albedo, normalMap: t.normal, normalScale: new THREE.Vector2(normalScale, normalScale),
    roughnessMap: t.rough, roughness: 1, metalnessMap: t.metal, metalness: 1,
    // 卡面按「黑漆面」处理：介质底层用高折射率把法向反射率提到约 11%（specularColorMap 再按颜料 / 油墨压低），
    // 上面覆一层薄而清的清漆（4%，粗糙度 0.08）。两层相加，卡面才映得出影棚里的灯——
    // 之前底材是「金属度 1 × 近黑的贴图」，反射率不到 3%，怎么打光都是一张哑光纸
    specularColorMap: t.specular, ior: 2.0,
    // 印刷图案自带一点亮度：影棚要黑得下去（反射才好看），画却不能跟着暗
    emissive: 0xffffff, emissiveMap: t.albedo, emissiveIntensity: PRINT_GLOW,
    clearcoat, clearcoatRoughness: 0.08, envMapIntensity: 1, anisotropy: 0.2,
  }, reflect, 0.6);
  // 侧壁与倒角：拉丝的钛本色，靠轮廓光亮出一条细线，卡才有厚度
  const edge = physical({ color: 0x9a9691, metalness: 1, roughness: 0.32, clearcoat: 0.3, clearcoatRoughness: 0.15, anisotropy: 0.6, envMapIntensity: 1 }, reflect, 0.75);
  const body = new THREE.Mesh(
    roundedPlate(CARD.w, CARD.h, CARD.t, CARD.r, round(CARD.bevel, 6), round(CARD.bevel, 6)),
    [face(tex.front, 1, tex.frontNormal), face(tex.back, 1, 0.6), edge],
  );
  body.castShadow = true;
  body.scale.setScalar(0.1);
  body.name = 'body';

  const chip = buildChip(reflect);
  chipMats.push(chip.mats);
  chip.group.scale.setScalar(0.1);
  chip.group.position.set(chipFootprint().cx * 0.1, chipFootprint().cy * 0.1, (CARD.t / 2 + CHIP.t / 2 - 0.06) * 0.1);

  const g = new THREE.Group();
  g.add(body, chip.group);
  return g;
}

// ---------------------------------------------------------------------------
// 影棚环境：穹顶渐变 + 柔边发光面板 → PMREM
// ---------------------------------------------------------------------------
const PANEL_VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
// 发光面板：柔边的亮芯，边上收到 0。不留"底亮"——卡面有反射率，面板留多少底亮都会被映成一层灰罩。
// soft 在条灯（亮芯 + 柔边）与圆顶（中心最亮、向四周渐隐）之间过渡
const PANEL_FRAG = `uniform vec3 uColor; uniform float uPower; uniform float uSoft; varying vec2 vUv;
  void main(){
    vec2 p = vUv * 2.0 - 1.0;
    float strip = smoothstep(1.0, 0.35, max(abs(p.x), abs(p.y)));
    float d = max(0.0, 1.0 - dot(p, p));
    gl_FragColor = vec4(uColor * uPower * mix(strip, d * d, uSoft), 1.0);
  }`;
const SKY_VERT = 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const SKY_FRAG = `uniform vec3 uBottom; uniform vec3 uHorizon; uniform vec3 uTop; varying vec3 vDir;
  void main(){ float h = normalize(vDir).y; vec3 c = mix(uBottom, uHorizon, smoothstep(-0.25, 0.04, h)); c = mix(c, uTop, smoothstep(0.04, 0.7, h)); gl_FragColor = vec4(c, 1.0); }`;
// 可见的天幕：地平线以下取恒定的地平色。地板远端被雾吞没后正是这个颜色，两边才能无缝相接、不出台阶
// （环境贴图仍用 SKY_FRAG 的完整渐变，倒影不受影响）
const BACKDROP_FRAG = `uniform vec3 uBottom; uniform vec3 uHorizon; uniform vec3 uTop; varying vec3 vDir;
  void main(){ float h = normalize(vDir).y; gl_FragColor = vec4(mix(uHorizon, uTop, smoothstep(0.04, 0.7, h)), 1.0); }`;

/** 补光面板的画法：叠画（相加、不测深度）。影棚自己的面板照旧是不透明的 */
const ADDITIVE = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false } as const;

/** extra：只给某些材料用的补光面板（见 CHIP_LIGHT）——同一间影棚，另外烘一张带补光的环境贴图。返回渲染目标，用完整个释放。
 * 补光面板叠画：几块柔光箱可以互相重叠，光相加而不会谁挡住谁 */
function buildEnvironment(renderer: THREE.WebGLRenderer, studio: Studio, extra: readonly Panel[] = []): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const scene = new THREE.Scene();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(40, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
    uniforms: { uBottom: { value: new THREE.Color(...studio.sky[0]) }, uHorizon: { value: new THREE.Color(...studio.sky[1]) }, uTop: { value: new THREE.Color(...studio.sky[2]) } },
  }));
  scene.add(sky);
  const sphereGeo = sky.geometry;
  const planeGeo = new THREE.PlaneGeometry(1, 1);
  const count = studio.panels.length;
  [...studio.panels, ...extra].forEach((p, i) => {
    const mesh = new THREE.Mesh(planeGeo, new THREE.ShaderMaterial({
      vertexShader: PANEL_VERT, fragmentShader: PANEL_FRAG,
      uniforms: { uColor: { value: new THREE.Color(...p.color) }, uPower: { value: p.power }, uSoft: { value: p.soft ?? 0 } },
      ...(i < count ? {} : ADDITIVE),
    }));
    mesh.position.set(...p.pos);
    mesh.scale.set(p.size[0], p.size[1], 1);
    mesh.lookAt(0, 0, 0);
    mesh.rotateZ(p.roll ?? 0);
    scene.add(mesh);
  });
  const rt = pmrem.fromScene(scene, 0, 0.1, 100);
  sphereGeo.dispose(); planeGeo.dispose();
  scene.traverse(o => { if (o instanceof THREE.Mesh) o.material.dispose(); });
  pmrem.dispose();
  return rt;
}

// ---------------------------------------------------------------------------
// 后期：颗粒 / 暗角 / 轻微色散（接在 OutputPass 之后，输入已是 sRGB LDR）
// ---------------------------------------------------------------------------
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 },
    uGrain: { value: 0.016 }, uVignette: { value: 0.45 }, uAberration: { value: 0.0032 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 uRes; uniform float uTime; uniform float uGrain; uniform float uVignette; uniform float uAberration; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 c = vUv - 0.5; float r2 = dot(c, c);
      vec2 off = c * uAberration * r2 * 4.0;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + off).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - off).b;
      // 调色（已是 sRGB）：S 曲线压一压中间调，黑更沉；暗部偏冷、亮部偏暖
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.22);
      col += (dot(col, vec3(0.299, 0.587, 0.114)) - 0.5) * vec3(0.05, 0.012, -0.045);
      col = clamp(col, 0.0, 1.0);
      col *= 1.0 - uVignette * smoothstep(0.12, 0.85, r2 * 2.0);
      col += (hash(vUv * uRes + fract(uTime) * 91.7) - 0.5) * uGrain;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

const HALO_VERT = 'varying vec2 vUv; varying float vWorldY; void main(){ vUv = uv; vWorldY = ( modelMatrix * vec4( position, 1.0 ) ).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
// 光晕只属于背景墙：向地平线渐隐，免得被半透明地板压出一道台阶
const HALO_FRAG = `uniform vec3 uColor; uniform float uAlpha; uniform float uFloorY; varying vec2 vUv; varying float vWorldY;
  void main(){ float r = length(vUv * 2.0 - 1.0); float a = pow(max(0.0, 1.0 - r), 3.0) * uAlpha * smoothstep(uFloorY, uFloorY + 2.5, vWorldY); gl_FragColor = vec4(uColor * a, a); }`;

// 光池：顶灯落在地板上的一摊柔光，中心最亮、向四周渐隐
const POOL_FRAG = `uniform vec3 uColor; uniform float uAlpha; varying vec2 vUv;
  void main(){ vec2 p = vUv * 2.0 - 1.0; float a = pow(max(0.0, 1.0 - dot(p, p)), 2.2) * uAlpha; gl_FragColor = vec4(uColor * a, a); }`;

/** 投影贴片：一枚边缘极软的椭圆（径向渐变纵向压扁），不依赖 canvas filter */
function shadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 256; c.height = 96;
  const g = c.getContext('2d')!;
  g.scale(1, 96 / 256);
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, 'rgba(0,0,0,0.9)'); grad.addColorStop(0.5, 'rgba(0,0,0,0.55)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

/** 微尘：光池上方一层缓慢漂浮的细颗粒，亮度参差，给空气一点厚度 */
function buildDust(count: number): THREE.Points {
  const pos = new Float32Array(count * 3), col = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    // 避开卡与相机之间的那块空间：飘在卡正前方的颗粒落在卡面上像白点
    let r = 0, a = 0, x = 0, y = 0, z = 0;
    do {
      r = 15 * Math.sqrt(Math.random()); a = Math.random() * Math.PI * 2;
      x = Math.cos(a) * r; y = FLOOR_Y + Math.random() * 10; z = Math.sin(a) * r * 0.7 - 1;
    } while (Math.abs(x) < 6.5 && y > FLOOR_Y + 0.6 && z > -3.5);
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    const b = 0.2 + 0.8 * Math.random() * Math.random();
    col[i * 3] = b; col[i * 3 + 1] = b; col[i * 3 + 2] = b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.4, 'rgba(255,255,255,0.35)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 32, 32);
  const mat = new THREE.PointsMaterial({
    map: new THREE.CanvasTexture(c), size: 0.05, sizeAttenuation: true, vertexColors: true, color: 0xffe6c4,
    transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geo, mat);
  points.renderOrder = 5;
  return points;
}

// ---------------------------------------------------------------------------
// 场景
// ---------------------------------------------------------------------------
export async function createCenturionScene(canvas: HTMLCanvasElement, opts: SceneOptions = {}): Promise<SceneHandle> {
  const coarse = matchMedia('(pointer: coarse)').matches;
  // 视口尚未布局（后台标签页、内嵌浏览器）时 innerWidth 可能是 0：退而用屏幕宽度定档，别把桌面误判成手机
  const vw = innerWidth || document.documentElement.clientWidth || screen.width;
  const high = !coarse && vw >= 760;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
  renderer.info.autoReset = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.VSMShadowMap;
  RectAreaLightUniformsLib.init();

  // 正面贴图按需要选档：卡在画布上占多少设备像素，就取略大于它的那一档（大屏 / Retina 自动用 4x）
  const tier = pickTextureTier(cardCssWidth(vw, innerHeight || screen.height, Math.max(0, opts.rightInset?.() ?? 0)), Math.min(devicePixelRatio || 1, high ? 2 : 1.5));
  const photo = await loadPhoto(tier === 4 ? frontPhoto4x : tier === 2 ? frontPhoto2x : frontPhoto1x);
  await loadCardFonts();
  const pxPerMm = high ? 24 : 12;
  const aniso = renderer.capabilities.getMaxAnisotropy();
  // 正面优先用实拍校正图（逐像素）；载入失败才回退到程序化卡面
  const sets = photo
    ? { front: paintFrontFromPhoto(photo, { normalWidth: TEXTURE_BASE_W * 2 }), back: paintBack(pxPerMm) }
    : { front: paintFront(pxPerMm), back: paintBack(pxPerMm) };
  const tex: Textures = {
    front: textureSet(sets.front, aniso), back: textureSet(sets.back, aniso),
    frontNormal: photo ? 0.55 : 0.6, fromPhoto: !!photo,
  };

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 200);
  scene.fog = new THREE.Fog(0x050506, 16, 42);

  // 背景穹顶
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, vertexShader: SKY_VERT, fragmentShader: BACKDROP_FRAG,
    uniforms: { uBottom: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uTop: { value: new THREE.Color() } },
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(90, 32, 16), skyMat);
  scene.add(sky);

  // 光晕：让黑卡在黑底上仍有轮廓
  const haloMat = new THREE.ShaderMaterial({
    vertexShader: HALO_VERT, fragmentShader: HALO_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: new THREE.Color() }, uAlpha: { value: 0.5 }, uFloorY: { value: FLOOR_Y } },
  });
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(21, 21), haloMat);
  halo.position.set(0, 0.9, -6.5);
  halo.renderOrder = -1;
  scene.add(halo);

  // 地板：近黑的哑光面。它不写深度——光池、投影、卡的倒影都叠在它上面画（按 renderOrder 排），
  // 倒影的浓淡由克隆体自己的透明度决定，不再被地板的不透明度吃掉
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), new THREE.MeshStandardMaterial({
    color: 0x070708, roughness: 0.72, metalness: 0.15, transparent: true, opacity: 1, envMapIntensity: 0.25, depthWrite: false,
  }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = FLOOR_Y;
  floor.renderOrder = 1;
  scene.add(floor);

  // 光池：顶灯落在地板上的一摊柔光，黑卡才有了落点
  const poolMat = new THREE.ShaderMaterial({
    vertexShader: PANEL_VERT, fragmentShader: POOL_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: new THREE.Color() }, uAlpha: { value: 0.2 } },
  });
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), poolMat);
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(0, FLOOR_Y + 0.02, 0);
  pool.renderOrder = 2;
  scene.add(pool);

  // 投影：卡悬在地板上方几毫米，顶灯把它压成一条又软又扁的影子（贴片，随卡的朝向伸缩）
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(CARD.w * 0.1 * 1.12, 2.9), new THREE.MeshBasicMaterial({
    map: shadowTexture(), transparent: true, depthWrite: false, color: 0x000000, opacity: 0.8,
  }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(-0.5, FLOOR_Y + 0.04, -1.2);
  ground.renderOrder = 3;
  scene.add(ground);

  // 微尘：只在高画质、且用户没有要求减少动效时绘制
  const dust = high && !reduced ? buildDust(420) : null;
  if (dust) scene.add(dust);

  // 卡体 + 反射克隆
  const pivot = new THREE.Group();
  // 本体与倒影里芯片的材料：它们不用影棚的环境贴图，换影棚时要单独换（见 setStudio）
  const chipMats: ChipMaterials[] = [], mirrorChipMats: ChipMaterials[] = [];
  const card = buildCard(tex, false, chipMats);
  pivot.add(card);
  scene.add(pivot);
  // 卡面材质（正面、背面各一）：调试调参用
  const faceMats: THREE.MeshPhysicalMaterial[] = [];
  card.traverse(o => { if (o instanceof THREE.Mesh && Array.isArray(o.material)) for (const m of o.material) if ((m as THREE.MeshPhysicalMaterial).specularColorMap) faceMats.push(m as THREE.MeshPhysicalMaterial); });
  let mirrored = false;
  let chipLight: readonly Panel[] = CHIP_LIGHT;
  function tune(p: Parameters<SceneHandle['tune']>[0]) {
    if (p.mirror !== undefined && p.mirror !== mirrored) {
      mirrored = p.mirror;
      for (let i = 0; i < faceMats.length; i++) {
        const m = faceMats[i], t = i === 0 ? tex.front : tex.back;
        m.map = mirrored ? null : t.albedo; m.normalMap = mirrored ? null : t.normal;
        m.roughnessMap = mirrored ? null : t.rough; m.metalnessMap = mirrored ? null : t.metal; m.specularColorMap = mirrored ? null : t.specular;
        m.emissiveIntensity = mirrored ? 0 : PRINT_GLOW;
        m.needsUpdate = true;
      }
    }
    for (const m of faceMats) {
      if (mirrored) { m.metalness = 1; m.roughness = 0.02; m.clearcoat = 0; m.envMapIntensity = 1; m.anisotropy = 0; continue; }
      m.metalness = 1;
      if (p.ior !== undefined) m.ior = p.ior;
      if (p.clearcoat !== undefined) m.clearcoat = p.clearcoat;
      if (p.clearcoatRoughness !== undefined) m.clearcoatRoughness = p.clearcoatRoughness;
      if (p.anisotropy !== undefined) m.anisotropy = p.anisotropy;
      if (p.roughness !== undefined) { m.roughnessMap = null; m.roughness = p.roughness; }
      if (p.envMapIntensity !== undefined) m.envMapIntensity = p.envMapIntensity;
    }
    // 芯片：换一套补光重烘，或只改粗糙度
    const allChip = [...chipMats, ...mirrorChipMats];
    if (p.chipLight) { chipLight = p.chipLight; for (const rt of chipEnvs.values()) rt.dispose(); chipEnvs.clear(); bindChipEnv(); }
    for (const set of allChip) {
      if (p.chipPadRough !== undefined) set.pad.roughness = p.chipPadRough;
      if (p.chipRimRough !== undefined) set.rim.roughness = p.chipRimRough;
      if (p.chipRimGain !== undefined) set.rim.envMapIntensity = p.chipRimGain;
    }
  }
  const mirror = buildCard(tex, true, mirrorChipMats);
  mirror.matrixAutoUpdate = false;
  mirror.traverse(o => { o.castShadow = false; o.receiveShadow = false; o.renderOrder = 4; });   // 倒影画在地板、光池、投影之后
  scene.add(mirror);
  const REFL = new THREE.Matrix4().set(1, 0, 0, 0, 0, -1, 0, 2 * FLOOR_Y, 0, 0, 1, 0, 0, 0, 0, 1);

  // 灯光
  // 光扫：一盏不大的面光，平时不亮。触发时贴着地面从左经正前方绕到右（见 sweepPath）——
  // 默认机位卡面照见的正是左前下方的地板，走这条线，亮斑才会从卡面上扫过去
  const key = new THREE.RectAreaLight(0xffffff, 0, 3, 1.7);   // 颜色 / 尺寸 / 位置由 setStudio 按影棚设定
  key.position.set(-5, 11, 9);
  key.lookAt(0, 0, 0);
  scene.add(key);
  // 辅光：右侧一大块很暗的面光。转向右侧时卡面浮起一层淡淡的灰，不至于死黑
  const fill = new THREE.RectAreaLight(0xffffff, 0.35, 8, 8);
  fill.position.set(12, 0.5, 8);
  fill.lookAt(0, 0, 0);
  scene.add(fill);
  const rim = new THREE.SpotLight(0xffffff, 95, 0, 0.5, 0.8, 2);
  rim.position.set(6, 4, -9);
  scene.add(rim, rim.target);
  const shadowLight = new THREE.SpotLight(0xffffff, 55, 0, 0.62, 0.9, 2);
  shadowLight.position.set(2, 14, 5);
  shadowLight.castShadow = true;
  shadowLight.shadow.mapSize.set(high ? 2048 : 1024, high ? 2048 : 1024);
  shadowLight.shadow.camera.near = 6; shadowLight.shadow.camera.far = 34;
  shadowLight.shadow.bias = -0.0004;
  shadowLight.shadow.radius = 9;
  shadowLight.shadow.blurSamples = high ? 16 : 8;
  scene.add(shadowLight, shadowLight.target);

  // 影棚切换
  const envs = new Map<string, THREE.WebGLRenderTarget>();
  const chipEnvs = new Map<string, THREE.WebGLRenderTarget>();
  const skyU = skyMat.uniforms;
  let studio: Studio = STUDIOS.noir;
  let sweepT = 1, sweepK = 0, sweepStart = 0;
  // 芯片用自己的环境贴图：同一间影棚，再加上补光（CHIP_LIGHT）。金属只认反射——影棚四壁是黑的，
  // 正对镜头的金面照见的就是镜头身后的那片黑；补光只烘进这张贴图，卡身不受影响
  function bindChipEnv() {
    if (!chipEnvs.has(studio.key)) chipEnvs.set(studio.key, buildEnvironment(renderer, studio, chipLight));
    const env = chipEnvs.get(studio.key)!.texture;
    for (const set of [...chipMats, ...mirrorChipMats]) {
      for (const m of Object.values(set)) { m.envMap = env; m.needsUpdate = true; }
    }
  }
  function setStudio(id: string) {
    const next = STUDIOS[id] ?? STUDIOS.noir;
    studio = next;
    if (!envs.has(next.key)) envs.set(next.key, buildEnvironment(renderer, next));
    scene.environment = envs.get(next.key)!.texture;
    scene.environmentIntensity = 1;
    bindChipEnv();
    for (const [u, v] of [['uBottom', next.sky[0]], ['uHorizon', next.sky[1]], ['uTop', next.sky[2]]] as const) (skyU[u].value as THREE.Color).setRGB(...v);
    (scene.fog as THREE.Fog).color.setRGB(...next.sky[1]);
    (haloMat.uniforms.uColor.value as THREE.Color).setRGB(...next.halo);
    haloMat.uniforms.uAlpha.value = next.haloAlpha;
    key.color.setRGB(...next.keyLight.color); key.intensity = 0; key.width = next.keyLight.size[0]; key.height = next.keyLight.size[1]; key.position.set(...next.keyLight.pos); key.lookAt(0, 0, 0);
    fill.color.setRGB(...next.fill.color); fill.intensity = next.fill.power; fill.width = next.fill.size[0]; fill.height = next.fill.size[1]; fill.position.set(...next.fill.pos); fill.lookAt(0, 0, 0);
    (poolMat.uniforms.uColor.value as THREE.Color).setRGB(...next.halo);   // 光池跟随影棚的色调
    rim.color.setRGB(...next.rim.color); rim.intensity = next.rim.power; rim.position.set(...next.rim.pos);
    renderer.toneMappingExposure = next.exposure;
    sweepK = 0; sweepT = 1;
  }

  // 后期
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: high ? 4 : 0 }));
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(2, 2), 0.22, 0.55, 1.0);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);

  // ---------------------------------------------------------------------------
  // 状态与交互
  // ---------------------------------------------------------------------------
  let yaw = reduced ? INTRO_YAW : INTRO_YAW - 2.2, pitch = reduced ? INTRO_PITCH : -0.38;
  let yawT = INTRO_YAW, pitchT = INTRO_PITCH, yawVel = 0;
  let zoom = 1, zoomT = 1;
  let dragging = false, auto = !reduced, lastInteract = performance.now();
  let introUntil = performance.now() + (reduced ? 0 : 2400);
  let introSwept = reduced;     // 入场到位后补一次光扫
  const par = new THREE.Vector2(), parT = new THREE.Vector2();
  const pointers = new Map<number, { x: number; y: number }>();
  let pinchDist = 0, lastMove = 0;
  let baseDist = 20;

  let sizedW = 0, sizedH = 0, sizedDpr = 0, sizedInset = 0;   // 已应用到渲染器的 CSS 尺寸、像素比与右侧让位
  const wantDpr = () => Math.min(devicePixelRatio || 1, high ? 2 : 1.5);
  const insetPx = () => Math.max(0, opts.rightInset?.() ?? 0);
  function resize() {
    const root = document.documentElement;
    const w = canvas.clientWidth || root.clientWidth || innerWidth || 1;
    const h = canvas.clientHeight || root.clientHeight || innerHeight || 1;
    const dpr = wantDpr();
    const inset = insetPx();
    if (w === sizedW && h === sizedH && dpr === sizedDpr && inset === sizedInset) return;
    sizedW = w; sizedH = h; sizedDpr = dpr; sizedInset = inset;
    const aspect = w / h;
    camera.aspect = aspect; camera.updateProjectionMatrix();
    baseDist = fitDistance(Math.max(w - inset, 1) / h, FOV);
    // EffectComposer 只改中间渲染目标，画布本身要靠 renderer.setSize
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    bloom.setSize(w, h);
    grade.uniforms.uRes.value.set(w * dpr, h * dpr);
  }
  /** 出图前核对一次：浏览器暂停渲染时 ResizeObserver 不会派发，布局却可能已经变了 */
  function syncSize() {
    if (canvas.clientWidth !== sizedW || canvas.clientHeight !== sizedH || wantDpr() !== sizedDpr || insetPx() !== sizedInset) resize();
  }
  resize();
  camera.position.set(0, 1.5, baseDist);
  camera.lookAt(0, -0.2, 0);
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);

  function interact() { lastInteract = performance.now(); }

  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) { dragging = true; yawVel = 0; lastMove = e.clientX; }
    else if (pointers.size === 2) { dragging = false; const [a, b] = [...pointers.values()]; pinchDist = Math.hypot(a.x - b.x, a.y - b.y); }
    introUntil = 0; interact();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) {
      const r = canvas.getBoundingClientRect();
      parT.set(((e.clientX - r.left) / r.width - 0.5) * 2, ((e.clientY - r.top) / r.height - 0.5) * 2);
      return;
    }
    const prev = pointers.get(e.pointerId)!;
    const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDist > 0 && d > 0) zoomT = Math.min(1.9, Math.max(0.55, zoomT * (pinchDist / d)));
      pinchDist = d;
    } else if (dragging) {
      yawT += dx * YAW_RATE;
      pitchT = clampPitch(pitchT + dy * YAW_RATE);
      const now = performance.now(), ms = Math.max(8, now - lastMove);
      yawVel = yawVel * 0.5 + (dx * YAW_RATE / (ms / 1000)) * 0.5;
      lastMove = now;
    }
    interact();
  });
  const release = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    if (pointers.size === 0) { dragging = false; if (performance.now() - lastMove > 90) yawVel = 0; }
    else { dragging = true; yawVel = 0; pinchDist = 0; lastMove = performance.now(); }
    interact();
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('pointerleave', () => { parT.set(0, 0); });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoomT = Math.min(1.9, Math.max(0.55, zoomT * (1 + e.deltaY * 0.0012))); interact(); }, { passive: false });
  canvas.addEventListener('dblclick', () => reset());

  function reset() { yawT = INTRO_YAW; pitchT = INTRO_PITCH; zoomT = 1; yawVel = 0; interact(); }
  function flip() { yawVel = 0; yawT += Math.PI; interact(); }
  function sweep() { sweepT = 0; sweepStart = performance.now(); interact(); }
  /** 光扫的某一刻落到灯上：循环按时间推进，定格出图按当前进度 */
  function applySweep(t: number) {
    const p = sweepPath(t);
    key.position.set(p.x, p.y, p.z); key.lookAt(0, 0, 0);
    key.intensity = studio.keyLight.power * Math.pow(p.k, 0.6);   // 渐亮渐灭：起止两端灯是关着的
    sweepK = p.k;
  }
  function setView(y: number, p: number, z?: number) { yaw = yawT = y; pitch = pitchT = clampPitch(p); yawVel = 0; introUntil = 0; if (z !== undefined) zoom = zoomT = z; interact(); }
  function nudge(dy: number, dp: number) { yawVel = 0; yawT += dy; pitchT = clampPitch(pitchT + dp); interact(); }

  // ---------------------------------------------------------------------------
  // 循环
  // ---------------------------------------------------------------------------
  let last = performance.now(), fps = 60, disposed = false, hidden = false;
  const camPos = new THREE.Vector3();

  function tick() {
    if (disposed) return;
    syncSize();
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    fps = fps * 0.9 + (dt > 0 ? 1 / dt : 60) * 0.1;
    renderer.info.reset();

    // 入场：从侧后方缓缓转到正面
    if (now < introUntil) {
      yaw = dampAngle(yaw, yawT, 2.4, dt); pitch = damp(pitch, pitchT, 2.4, dt);
    } else {
      if (!introSwept) { introSwept = true; if (!dragging) sweep(); }
      if (auto && !dragging && now - lastInteract > 3500) {
        yawT += AUTO_SPEED * dt;
        pitchT = damp(pitchT, INTRO_PITCH + Math.sin(now / 1700) * 0.06, 1.2, dt);
      }
      if (!dragging && Math.abs(yawVel) > 0.002) { yawT += yawVel * dt; yawVel *= Math.exp(-2.4 * dt); }
      yaw = dampAngle(yaw, yawT, dragging ? 18 : 9, dt);
      pitch = damp(pitch, pitchT, dragging ? 18 : 9, dt);
    }
    zoom = damp(zoom, zoomT, 8, dt);
    par.x = damp(par.x, parT.x, 3, dt); par.y = damp(par.y, parT.y, 3, dt);

    // 悬浮呼吸
    applyPose(reduced ? 0 : Math.sin(now / 2600) * 0.09);

    // 光扫
    if (sweepT < 1) {
      sweepT = Math.min(1, (now - sweepStart) / 1900);
      applySweep(sweepT);
    }

    // 相机：随指针轻微视差
    placeCamera(1 - Math.exp(-10 * dt));

    grade.uniforms.uTime.value = reduced ? 0 : now / 1000;
    bloom.strength = 0.22 + sweepK * 0.3;
    composer.render();
    opts.onTick?.({ yaw: wrapAngle(yaw), pitch, zoom, front: Math.cos(yaw) > 0, dragging, auto, fps: Math.round(fps) });
  }

  /** 把当前姿态写到卡体与反射克隆上 */
  function applyPose(bob: number) {
    pivot.position.y = bob;
    pivot.rotation.set(pitch, yaw, 0);
    pivot.updateMatrixWorld(true);
    mirror.matrix.copy(REFL).multiply(pivot.matrixWorld);
    mirror.matrixWorldNeedsUpdate = true;
    // 投影贴片跟着卡的姿态伸缩：侧过去只剩一条，仰起来才摊得开
    ground.scale.x = Math.max(0.1, Math.abs(Math.cos(yaw)));
    ground.scale.y = (1.2 + 4.6 * Math.abs(Math.sin(pitch))) / 2.9;
    drift(performance.now());
  }
  /** 微尘缓慢漂浮 */
  function drift(now: number) {
    if (!dust) return;
    dust.rotation.y = now / 9000;
    dust.position.y = Math.sin(now / 2600) * 0.25;
  }
  /** 相机：随指针轻微视差；k=1 直接就位。雾随相机距离浮动：竖屏退得远，卡不能被雾掉 */
  function placeCamera(k: number) {
    const dist = baseDist * zoom;
    camPos.set(par.x * 1.3, 1.5 - par.y * 0.6, dist);
    camera.position.lerp(camPos, k);
    // 右侧有面板：注视点右移半个面板宽，卡就落在余下画面的正中
    const shift = (sizedInset * dist * Math.tan((FOV * Math.PI) / 360)) / Math.max(sizedH, 1);
    camera.lookAt(shift + par.x * 0.35, -0.2 - par.y * 0.15, 0);
    const fog = scene.fog as THREE.Fog;
    fog.near = dist + 5; fog.far = dist + 28;
  }

  /** 立即渲染一帧（诊断 / 留影用；浏览器暂停动画帧时也能得到正确画面）。snap=true 时先跳到目标姿态 */
  function renderNow(snap: boolean) {
    syncSize();
    if (snap) { yaw = yawT; pitch = pitchT; zoom = zoomT; }
    applyPose(pivot.position.y);
    placeCamera(1);
    if (sweepT < 1) applySweep(sweepT);
    composer.render();
    opts.onTick?.({ yaw: wrapAngle(yaw), pitch, zoom, front: Math.cos(yaw) > 0, dragging, auto, fps: Math.round(fps) });
  }

  const onVisibility = () => {
    hidden = document.hidden;
    renderer.setAnimationLoop(hidden ? null : tick);
    if (!hidden) last = performance.now();
  };
  document.addEventListener('visibilitychange', onVisibility);

  setStudio('noir');
  // 先画出首帧再揭幕：不依赖 rAF，后台标签页也不会让幕布一直挂着（不吸附目标姿态，保留入场动画）
  renderNow(false);
  renderer.setAnimationLoop(tick);
  opts.onReady?.();

  async function snapshot(): Promise<Blob | null> {
    return new Promise((resolve) => {
      renderNow(false);
      canvas.toBlob(b => resolve(b), 'image/png');
    });
  }

  return {
    setStudio, flip, sweep, reset, setView, nudge, snapshot,
    sweepAt(t) { sweepT = Math.min(1, Math.max(0, t)); sweepStart = performance.now() - sweepT * 1900; applySweep(sweepT); },
    setAuto(on) { auto = on; interact(); },
    stats() {
      const gl = renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        fps: Math.round(fps), calls: renderer.info.render.calls, tris: renderer.info.render.triangles,
        yaw: +wrapAngle(yaw).toFixed(3), pitch: +pitch.toFixed(3), zoom: +zoom.toFixed(3), studio: studio.key, high, tier,
        cam: camera.position.toArray().map(v => +v.toFixed(2)), dist: +baseDist.toFixed(2), inset: sizedInset,
        gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        size: [canvas.width, canvas.height], css: [sizedW, sizedH], dpr: sizedDpr, fromPhoto: tex.fromPhoto,
      };
    },
    /** 仅诊断：读回当前帧（绕过截图工具抓不到 GPU 画布的情况） */
    dataUrl() { renderNow(true); return canvas.toDataURL('image/png'); },
    tune,
    /** 仅诊断：导出某一面某一张程序化贴图（缩小到至多 1200px 宽） */
    debugTexture(face: 'front' | 'back', layer: keyof TextureSet = 'albedo') {
      const src = sets[face][layer];
      const k = Math.min(1, 1200 / src.width);
      const c = document.createElement('canvas');
      c.width = Math.round(src.width * k); c.height = Math.round(src.height * k);
      const g = c.getContext('2d')!;
      if (layer === 'metal' || layer === 'rough') { g.fillStyle = '#808080'; g.fillRect(0, 0, c.width, c.height); }
      g.drawImage(src, 0, 0, c.width, c.height);
      return c.toDataURL('image/png');
    },
    dispose() {
      disposed = true;
      renderer.setAnimationLoop(null);
      document.removeEventListener('visibilitychange', onVisibility);
      ro.disconnect();
      composer.dispose();
      for (const t of [...Object.values(tex.front), ...Object.values(tex.back)]) t.dispose();
      for (const rt of [...envs.values(), ...chipEnvs.values()]) rt.dispose();
      scene.traverse(o => { if (o instanceof THREE.Mesh || o instanceof THREE.Points) { o.geometry.dispose(); (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose()); } });
      renderer.dispose();
    },
  };
}
