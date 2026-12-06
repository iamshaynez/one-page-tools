/**
 * 纯逻辑：摇动引擎、弹簧、单摆、彩灯、八音盒旋律。不碰 DOM / WebGL。
 *
 * 摇摇车不是理想摆：一台劣质马达推着它在弹簧与配重间走出带谐波的
 * 非线性弧线。rockWave() 用三层不同频率的正弦叠出这条曲线并给出解析
 * 导数；RockEngine 在其上叠加幅呼吸调制、随机打嗝（劣质马达的典型
 * 症状）与投币前后的连续包络过渡。冕旒、玉组佩、躯干的迟滞摆动全部
 * 交给 Spring / Pendulum。
 */

// ---------------------------------------------------------------------------
// 通用小工具
// ---------------------------------------------------------------------------
export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
/** 一阶惯性趋近：tau 为时间常数（秒），dt 已钳制 */
export function approach(current: number, target: number, tau: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-dt / tau));
}
export function smoothstep(x: number): number {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
}

/** mulberry32：确定性伪随机数发生器 */
export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 标准正态（Box–Muller） */
export function gaussian(rng: () => number): number {
  const u = Math.max(rng(), 1e-9);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

// ---------------------------------------------------------------------------
// 欠阻尼弹簧：冕旒、玉佩、胡须、躯干的迟滞全靠它。
// step(target, dt, drive?) —— drive 是外力注入（如角加速度耦合），
// 让弹簧被摇车的加速度「抽」起来，永远比车慢半拍。
// ---------------------------------------------------------------------------
export class Spring {
  value: number;
  v = 0;
  constructor(readonly k: number, readonly damp: number, x0 = 0) {
    this.value = x0;
  }
  step(target: number, dt: number, drive = 0): number {
    let remain = Math.min(dt, 0.25);
    const h = 1 / 240;
    while (remain > 1e-6) {
      const s = Math.min(h, remain);
      remain -= s;
      this.v += (this.k * (target - this.value) - this.damp * this.v + drive) * s;
      this.value += this.v * s;
    }
    if (!Number.isFinite(this.value)) { this.value = 0; this.v = 0; }
    return this.value;
  }
  snap(v: number): void { this.value = v; this.v = 0; }
}

// ---------------------------------------------------------------------------
// 单摆：冕冠十二旒的每串旒珠。drive 注入角加速度耦合。
// ---------------------------------------------------------------------------
export class Pendulum {
  angle: number;
  v = 0;
  constructor(readonly length: number, readonly damp: number, angle0 = 0) {
    this.angle = angle0;
  }
  /** 半隐式欧拉；g=9.8 由摆长换算固有频率 */
  step(dt: number, drive = 0): number {
    let remain = Math.min(dt, 0.25);
    const h = 1 / 240;
    while (remain > 1e-6) {
      const s = Math.min(h, remain);
      remain -= s;
      const a = -(9.8 / this.length) * Math.sin(this.angle) - this.damp * this.v + drive;
      this.v += a * s;
      this.angle += this.v * s;
    }
    if (!Number.isFinite(this.angle)) { this.angle = 0; this.v = 0; }
    return this.angle;
  }
}

// ---------------------------------------------------------------------------
// 摇动引擎（非线性动力学核心）
// ---------------------------------------------------------------------------
export const ROCK_SPEC = {
  /** 待机档：振幅(rad) 与驱动频率(rad/s) */
  idleAmp: 0.055, idleOmega: 1.35,
  /** 运行档 */
  runAmp: 0.34, runOmega: 2.7,
  /** 投币后跑多久（秒） */
  runSeconds: 45,
  /** 待机包络（马达半醒） */
  idleEnvelope: 0.22,
  rampUpTau: 1.6, rampDownTau: 2.8,
  /** 谐波成分：基频 + 两个非整数泛音，让弧线有马达推背的钝感 */
  harmonics: [
    { k: 1.0, a: 1.0, ph: 0 },
    { k: 2.7, a: 0.28, ph: 0.9 },
    { k: 5.3, a: 0.11, ph: 2.1 },
  ] as const,
  /** 打嗝：劣质马达每隔几秒失速一下 */
  stutterPeriod: [3.5, 7.5] as const,
  stutterDip: 0.55,
  /** 摇角绝对上限（测试用它做界） */
  thetaBound: 0.62,
} as const;

export interface RockState {
  /** 摇弧角（rad，前正后负） */
  theta: number;
  /** 角速度（rad/s） */
  omega: number;
  /** 角加速度（rad/s²）——冕旒与玉佩的甩动由它驱动 */
  alpha: number;
  /** 车身小幅颠簸（m） */
  bounce: number;
  /** 轻微偏航（rad） */
  yaw: number;
  /** 运行包络 0–1：待机 0.22，投币后爬向 1 */
  envelope: number;
  /** 打嗝强度 0–1 */
  stutter: number;
  /** 驱动相位（rad） */
  phase: number;
  running: boolean;
}

/** 谐波叠出摇动曲线与解析导数 */
export function rockWave(phase: number): { s: number; ds: number; dds: number } {
  let s = 0, ds = 0, dds = 0;
  for (const h of ROCK_SPEC.harmonics) {
    const p = h.k * phase + h.ph;
    s += h.a * Math.sin(p);
    ds += h.a * h.k * Math.cos(p);
    dds -= h.a * h.k * h.k * Math.sin(p);
  }
  return { s, ds, dds };
}

/** 谐波峰 ≈ Σ|a|（保守上界，配合呼吸调制得到测试用的摇角绝对界） */
export const HARMONIC_PEAK = ROCK_SPEC.harmonics.reduce((sum, h) => sum + Math.abs(h.a), 0);

export class RockEngine {
  t = 0;
  phase = 0;
  envelope: number = ROCK_SPEC.idleEnvelope;
  running = false;
  runTimer = 0;
  /** 打嗝调度 */
  private rng: () => number;
  private nextStutter = 0;
  private stutterEnd = -1;
  private stutterT = 0;

  constructor(seed = 20261206) {
    this.rng = makeRng(seed);
    this.nextStutter = lerp(...ROCK_SPEC.stutterPeriod, this.rng());
  }

  insertCoin(): void {
    this.running = true;
    this.runTimer = 0;
  }

  step(dt: number): RockState {
    // 大帧钳制成子步，相位积分不失稳
    let remain = clamp(dt, 0, 0.5);
    let theta = 0, omega = 0, alpha = 0, bounce = 0, yaw = 0, stutter = 0;
    while (remain > 1e-6) {
      const h = Math.min(1 / 120, remain);
      remain -= h;
      this.t += h;

      // 包络：待机 ↔ 运行连续过渡；跑完自动回落
      const target = this.running ? 1 : ROCK_SPEC.idleEnvelope;
      const tau = this.running ? ROCK_SPEC.rampUpTau : ROCK_SPEC.rampDownTau;
      this.envelope = approach(this.envelope, target, tau, h);
      if (this.running) {
        this.runTimer += h;
        if (this.runTimer >= ROCK_SPEC.runSeconds) { this.running = false; this.runTimer = 0; }
      }

      // 打嗝调度：到点失速 stutterDip 秒量级，随后恢复
      this.stutterT += h;
      if (this.stutterEnd < 0 && this.stutterT >= this.nextStutter) {
        this.stutterEnd = this.stutterT;
        this.stutterT = 0;
        this.nextStutter = lerp(ROCK_SPEC.stutterPeriod[0], ROCK_SPEC.stutterPeriod[1], this.rng());
      }
      if (this.stutterEnd >= 0) {
        const since = this.t - this.stutterEnd;
        if (since > 0.45) this.stutterEnd = -1;
        else stutter = Math.sin(Math.PI * clamp(since / 0.45, 0, 1)); // 0→1→0
      }

      // 频率调制：慢正弦呼吸 + 打嗝失速，相位累加积分（变频不断相）
      const omegaNow =
        lerp(ROCK_SPEC.idleOmega, ROCK_SPEC.runOmega, this.envelope) *
        (1 + 0.08 * Math.sin(0.37 * this.t + 1.1)) *
        (1 - 0.5 * stutter);
      this.phase += omegaNow * h;
      if (this.phase > Math.PI * 2) this.phase -= Math.PI * 2;

      // 幅呼吸调制
      const breath = 1 + 0.1 * Math.sin(0.53 * this.t + 2.3) + 0.05 * Math.sin(1.9 * this.t + 0.4);
      const amp = lerp(ROCK_SPEC.idleAmp, ROCK_SPEC.runAmp, this.envelope);
      const w = rockWave(this.phase);
      const dip = 1 - ROCK_SPEC.stutterDip * stutter;

      theta = amp * this.envelope * breath * w.s * dip;
      omega = amp * this.envelope * breath * omegaNow * w.ds * dip;
      alpha = amp * this.envelope * breath * omegaNow * omegaNow * w.dds * dip;
      bounce = this.envelope * breath * (0.014 * Math.sin(2 * this.phase + 0.7) + 0.006 * Math.sin(5.3 * this.phase)) * (1 + 0.3 * stutter);
      yaw = this.envelope * 0.02 * Math.sin(0.41 * this.t + 0.8) + 0.004 * Math.sin(1.3 * this.t);
    }
    return { theta, omega, alpha, bounce, yaw, envelope: this.envelope, stutter, phase: this.phase, running: this.running };
  }
}

// ---------------------------------------------------------------------------
// 彩灯：四种走灯花样，投币头 2 秒强制跑马自检，之后每 6.5 秒轮换
// ---------------------------------------------------------------------------
export const LED_MODE_COUNT = 4;

const fract = (x: number) => x - Math.floor(x);
const hash = (n: number) => fract(Math.sin(n * 127.1 + 311.7) * 43758.5453);

/** 第 index 颗灯在花样 mode 下的亮度（0–1] */
export function ledBrightness(mode: number, t: number, index: number, count: number): number {
  switch (mode % LED_MODE_COUNT) {
    case 0: { // chase 跑马：一颗亮灯沿灯环奔跑
      const pos = fract(t * 0.55) * count;
      let d = ((index - pos) % count + count) % count;
      d = Math.min(d, count - d);
      return 0.12 + 0.88 * Math.max(0, 1 - d * 0.6);
    }
    case 1: { // beat 节拍闪：锁在八音盒拍点上
      const beat = fract(t / 0.42);
      const pulse = beat < 0.18 ? Math.pow(1 - beat / 0.18, 1.6) : 0;
      return 0.15 + 0.85 * pulse;
    }
    case 2: { // twinkle 乱闪：廉价电子灯的随机通断
      const step = Math.floor(t * 3.4);
      const on = hash(index * 7.13 + step * 3.77) > 0.5;
      return on ? 0.55 + 0.45 * hash(step * 1.7 + index) : 0.08;
    }
    default: { // wave 波浪：亮度沿灯环行波
      const s = Math.sin(fract(t * 0.4) * Math.PI * 4 + index * 1.05);
      return 0.18 + 0.82 * Math.pow(Math.max(0, s), 1.5);
    }
  }
}

/** 花样调度：投币自检 2 秒跑马，此后 6.5 秒一轮换 */
export function ledModeAt(elapsed: number, sinceCoin: number): number {
  if (sinceCoin >= 0 && sinceCoin < 2) return 0;
  return Math.floor(Math.max(0, elapsed) / 6.5) % LED_MODE_COUNT;
}

// ---------------------------------------------------------------------------
// 八音盒旋律 —《两只老虎》，s 为半音（-100 休止），d 为八分音符数
// ---------------------------------------------------------------------------
export interface Note { s: number; d: number }

export const MELODY: Note[] = [
  { s: 0, d: 1 }, { s: 2, d: 1 }, { s: 4, d: 1 }, { s: 0, d: 1 },
  { s: 0, d: 1 }, { s: 2, d: 1 }, { s: 4, d: 1 }, { s: 0, d: 1 },
  { s: 4, d: 1 }, { s: 5, d: 1 }, { s: 7, d: 2 },
  { s: 4, d: 1 }, { s: 5, d: 1 }, { s: 7, d: 2 },
  { s: 7, d: 1 }, { s: 9, d: 1 }, { s: 7, d: 1 }, { s: 5, d: 1 }, { s: 4, d: 2 }, { s: 0, d: 2 },
  { s: 7, d: 1 }, { s: 9, d: 1 }, { s: 7, d: 1 }, { s: 5, d: 1 }, { s: 4, d: 2 }, { s: 0, d: 2 },
  { s: 2, d: 1 }, { s: -5, d: 1 }, { s: 0, d: 2 },
  { s: 2, d: 1 }, { s: -5, d: 1 }, { s: 0, d: 2 },
];

export const MELODY_EIGHTHS = MELODY.reduce((sum, n) => sum + n.d, 0);
/** 八音盒基准：C5 —— 儿童机特有的偏高音铃 */
export const MUSIC_BASE_HZ = 523.25;
/** 一个八分音符的时长（秒）：投机取巧的儿童机速度 */
export const MUSIC_EIGHTH = 0.21;

export function noteFreq(s: number): number {
  return MUSIC_BASE_HZ * Math.pow(2, s / 12);
}