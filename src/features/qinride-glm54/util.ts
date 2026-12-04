// 小工具：缓动、弹簧、噪声、调色。摇摇车的非线性动画全靠这一撮函数。

/** 帧率无关的阻尼追踪：当前值向目标值收敛，返回下一帧取值 */
export function damp(current: number, target: number, lambda: number, dt: number): number {
  return target + (current - target) * Math.exp(-lambda * dt);
}

/** 二阶弹簧（临界阻尼附近），用来做「秦始皇比车身慢半拍」的拖尾 */
export class Spring1 {
  value: number;
  velocity = 0;
  constructor(value = 0, public stiffness = 120, public damping = 12) {
    this.value = value;
  }
  step(target: number, dt: number): number {
    // 用半隐式欧拉，dt 夹紧防卡顿爆炸
    const h = Math.min(dt, 1 / 20);
    const a = (target - this.value) * this.stiffness - this.velocity * this.damping;
    this.velocity += a * h;
    this.value += this.velocity * h;
    return this.value;
  }
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
export const TAU = Math.PI * 2;

// ---------- 缓动 ----------
export const easeOutBack = (t: number) => {
  const c = 1.70158;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
};
export const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
export const easeOutElastic = (t: number) => {
  const c = (2 * Math.PI) / 3;
  return t === 0 ? 0 : t === 1 ? 1 : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c) + 1;
};

// ---------- 确定性噪声 ----------
export function hash1(n: number): number {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
}
/** 平滑一维值噪声，用于火焰抖动、风吹旗子 */
export function noise1(x: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return lerp(hash1(i), hash1(i + 1), u) * 2 - 1;
}
/** 多倍频噪声，喂给摇摇车的「电机凸轮」不规则劲儿 */
export function fbm1(x: number): number {
  return noise1(x) * 0.62 + noise1(x * 2.13 + 7.7) * 0.26 + noise1(x * 4.31 + 3.1) * 0.12;
}

// ---------- 颜色 ----------
export type RGB = readonly [number, number, number];
/** h(0-360) s l(0-1) -> [r,g,b] 0-1 */
export function hsl(h: number, s: number, l: number, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) { r = c; g = x; }
  else if (h < 120) { r = x; g = c; }
  else if (h < 180) { g = c; b = x; }
  else if (h < 240) { g = x; b = c; }
  else if (h < 300) { r = x; b = c; }
  else { r = c; b = x; }
  out[0] = clamp(r + m, 0, 1);
  out[1] = clamp(g + m, 0, 1);
  out[2] = clamp(b + m, 0, 1);
  return out;
}

export const rgbCss = ([r, g, b]: RGB): string =>
  `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;
