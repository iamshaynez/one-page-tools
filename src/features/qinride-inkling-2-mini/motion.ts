/**
 * Inkling-2-mini 版本 — 摇动运动学与弹簧。
 * 独立实现：非线性谐波曲线 + 临界阻尼以下的弹簧，驱动冕旒、玉佩与头颈。
 */

export interface RockState {
  /** 摇弧角（rad） */
  theta: number;
  /** 角速度（rad/s） */
  omega: number;
  /** 角加速度（rad/s²） */
  alpha: number;
  /** 车身小幅颠簸（m） */
  bounce: number;
  /** 轻微偏航（rad） */
  yaw: number;
}

export const ROCK = {
  idleAmp: 0.055,
  idleOmega: 1.42,
  runAmp: 0.3,
  runOmega: 2.85,
  /** 谐波成分：基频 + 两个泛音，让摇弧有「马达推背」的钝感 */
  harmonics: [
    { k: 1.0, a: 1.0, ph: 0 },
    { k: 2.09, a: 0.21, ph: 1.15 },
    { k: 3.31, a: 0.085, ph: 0.42 },
  ] as const,
} as const;

/** 给定时间 / 振幅 / 频率 / 包络，返回角度与解析导数 */
export function rockState(t: number, amp: number, omega: number, env: number): RockState {
  let s = 0;
  let ds = 0;
  let dds = 0;
  const w = omega * t;
  for (const h of ROCK.harmonics) {
    const ph = h.k * w + h.ph;
    s += h.a * Math.sin(ph);
    ds += h.a * h.k * Math.cos(ph);
    dds -= h.a * h.k * h.k * Math.sin(ph);
  }
  return {
    theta: amp * env * s,
    omega: amp * env * omega * ds,
    alpha: amp * env * omega * omega * dds,
    bounce: env * (0.012 * Math.sin(2 * w + 0.7) + 0.005 * Math.sin(5.2 * w + 0.3)),
    yaw: env * 0.02 * Math.sin(0.51 * w + 0.9),
  };
}

/** 临界阻尼以下的弹簧：冕旒、玉佩、头颈、耳朵的迟滞全靠它 */
export class DampedSpring {
  v = 0;
  constructor(readonly k: number, readonly d: number, public x: number = 0) {}
  /** 半隐式欧拉一步；v 加了硬上限，帧尖峰也不会把旒珠甩飞 */
  update(target: number, dt: number): number {
    const step = Math.min(dt, 1 / 30);
    this.v += (this.k * (target - this.x) - this.d * this.v) * step;
    if (this.v > 60) this.v = 60;
    else if (this.v < -60) this.v = -60;
    this.x += this.v * step;
    return this.x;
  }
  snap(v: number): void {
    this.x = v;
    this.v = 0;
  }
}

/** 走灯花样： chase / beat / wave / twinkle 四种，相位锁在节拍上 */
export const LED_PALETTE = [
  '#ff5040', '#ffc93c', '#3ce882', '#2fd8c8', '#4f8bff', '#ff8a2a', '#ff4fa3', '#f4f0e2',
] as const;

export const LED_MODES = ['chase', 'twinkle', 'beat', 'wave'] as const;
export type LedMode = (typeof LED_MODES)[number];

const fract = (x: number) => x - Math.floor(x);
const hash = (n: number) => fract(Math.sin(n * 91.17 + 217.3) * 43758.5453);

export function ledIntensity(mode: LedMode, phase: number, index: number, count: number, time: number): number {
  switch (mode) {
    case 'chase': {
      const pos = fract(phase) * count;
      let d = ((index - pos) % count + count) % count;
      d = Math.min(d, count - d);
      return Math.max(0, 1 - d * 1.05);
    }
    case 'beat': {
      const pulse = phase < 0.18 ? Math.pow(1 - phase / 0.18, 1.9) : 0;
      return 0.12 + 0.88 * pulse;
    }
    case 'twinkle': {
      const step = Math.floor(time * 2.9);
      const on = hash(index * 5.31 + step * 2.63) > 0.46;
      return on ? 0.62 + 0.38 * hash(step * 1.9 + index * 0.7) : 0.06;
    }
    case 'wave': {
      const s = Math.sin(fract(phase) * Math.PI * 3.4 + index * 0.92);
      return 0.14 + 0.86 * Math.pow(Math.max(0, s), 1.7);
    }
  }
}

export function ledModeAt(elapsed: number): LedMode {
  return LED_MODES[Math.floor(elapsed / 6.5) % LED_MODES.length];
}
