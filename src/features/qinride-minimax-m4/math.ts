/**
 * 《始皇帝的摇摇车》MiniMax M4 版 — 纯数学工具（不依赖 three / DOM，可在 vitest 里直接跑）
 */

/** 一维平滑噪声用的整数哈希 → [0,1) */
export function hash1(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/** 可复现的伪随机数发生器（mulberry32） */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const TAU = Math.PI * 2;

export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

export function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

/** 帧率无关的指数趋近 */
export function damp(cur: number, target: number, lambda: number, dt: number): number {
  return cur + (target - cur) * (1 - Math.exp(-lambda * dt));
}

/** 弹性缓出（带过冲），用于 UI / 镜头等一次性动作；t∈[0,1] */
export function easeOutBack(t: number, s = 1.70158): number {
  const u = t - 1;
  return 1 + u * u * ((s + 1) * u + s);
}

/** 挤压回弹：0→1→0 的单次脉冲，峰值在 t=peak */
export function pulse(t: number, peak = 0.3): number {
  if (t <= 0 || t >= 1) return 0;
  return t < peak ? smoothstep(0, peak, t) : 1 - smoothstep(peak, 1, t);
}

/** 一维值噪声（平滑插值），返回 [-1,1] */
export function noise1(x: number, seed = 0): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return lerp(hash1(i + seed * 57.31), hash1(i + 1 + seed * 57.31), u) * 2 - 1;
}

/** 一维分形噪声 */
export function fbm1(x: number, seed = 0, octaves = 3): number {
  let amp = 0.5;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise1(x, seed + o * 13.7);
    norm += amp;
    x *= 2.03;
    amp *= 0.5;
  }
  return sum / norm;
}

/**
 * 欠阻尼弹簧（半隐式欧拉 + 固定子步），x 向 target 收敛时会过冲。
 * 冕旒、袖子、躯干这些「跟着晃」的东西全靠它。
 */
export class Spring {
  x: number;
  v = 0;
  constructor(
    readonly k: number,
    readonly c: number,
    x = 0,
  ) {
    this.x = x;
  }
  update(target: number, dt: number): number {
    const h = Math.min(dt, 1 / 30);
    this.v += (this.k * (target - this.x) - this.c * this.v) * h;
    // 硬上限：帧尖峰不会把东西甩飞
    if (this.v > 40) this.v = 40;
    else if (this.v < -40) this.v = -40;
    this.x += this.v * h;
    return this.x;
  }
  reset(x = 0): void {
    this.x = x;
    this.v = 0;
  }
}

/**
 * 单摆：angle 为相对竖直向下的摆角（绕 x 轴，正值朝 +z 甩）。
 * pivotAccel 是悬挂点在 +z 方向的加速度（m/s²），由摇摇车的角加速度换算而来。
 * 方程：φ'' = −(g/l)·sin φ − c·φ' − (a/l)·cos φ
 */
export class Pendulum {
  angle: number;
  vel = 0;
  constructor(
    readonly length: number,
    readonly damping: number,
    angle = 0,
    readonly gravity = 9.81,
  ) {
    this.angle = angle;
  }
  update(pivotAccel: number, dt: number): number {
    const h = Math.min(dt, 1 / 30);
    const acc =
      -(this.gravity / this.length) * Math.sin(this.angle) -
      this.damping * this.vel -
      (pivotAccel / this.length) * Math.cos(this.angle);
    this.vel += acc * h;
    if (this.vel > 30) this.vel = 30;
    else if (this.vel < -30) this.vel = -30;
    this.angle += this.vel * h;
    // 布料与珠串不会真的翻过悬挂点
    const lim = 1.35;
    if (this.angle > lim) {
      this.angle = lim;
      if (this.vel > 0) this.vel *= -0.3;
    } else if (this.angle < -lim) {
      this.angle = -lim;
      if (this.vel < 0) this.vel *= -0.3;
    }
    return this.angle;
  }
  reset(): void {
    this.angle = 0;
    this.vel = 0;
  }
}
