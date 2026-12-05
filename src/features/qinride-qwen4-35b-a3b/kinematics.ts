/**
 * 摇摇车的「心脏」—— 纯运动学，不碰 DOM，不碰 three。
 *
 * 儿童投币摇摇车不是单摆：一台便宜的马达推着它在弹簧底座上走出
 * 带谐波的弧线，电压不稳时还会猛地一顿。RockEngine 用一条
 * 「随机游走的振幅 × 随机游走的频率 × 三泛音谐波」的相位振荡器
 * 复现这种廉价机械的钝感，并给出解析的角速度 / 角加速度 ——
 * 秦始皇的前仰后合、冕旒甩动、玉组佩摇晃，全都从这两个导数出发。
 *
 * 所有随机性来自种子化的 mulberry32，同一种子两次运行轨迹完全一致，
 * 单测因此可以盯着它不放。
 */

// ---------------------------------------------------------------------------
// 种子随机：mulberry32，20 行以内的小算术，够用且完全可复现
// ---------------------------------------------------------------------------
export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 标准正态（Box–Muller），给 OU 随机游走加噪声用 */
export function gaussian(rng: () => number): number {
  const u = Math.max(rng(), 1e-9);
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// ---------------------------------------------------------------------------
// 摇动规格：待机是一台没通电的机器被风推着的余韵，运行是马达全速
// ---------------------------------------------------------------------------
export const ROCK_SPEC = {
  /** 待机包络与振幅/频率 */
  idleEnvelope: 0.16,
  idleAmp: 0.075, // rad
  idleOmega: 1.35, // rad/s
  /** 运行包络与振幅/频率 */
  runEnvelope: 1.0,
  runAmp: 0.30, // rad，约 ±17°，再叠谐波峰值到 ±22°
  runOmega: 3.05,
  /** 包络逼近速度（1/s）：投币瞬间「咔」地起来，停机时缓缓落下去 */
  envAttack: 2.2,
  envRelease: 0.5,
  /** 振幅/频率随机游走：向均值回归的速率与噪声强度 */
  walkRate: 1.6,
  ampNoise: 0.16,
  omegaNoise: 0.34,
  /** 投币一次摇多久（秒） */
  runSeconds: 50,
  /** 马达卡顿：运行期间每隔 stutterGapMin..stutterGapMax 秒打一次嗝 */
  stutterGapMin: 2.2,
  stutterGapMax: 6.5,
  stutterDecay: 5.5, // 卡顿强度的指数衰减
  stutterOmegaDip: 0.55, // 卡顿时频率骤降的比例
} as const;

/** 一帧的摇动状态。alpha 是甩动一切悬挂物的主驱动 */
export interface RockSample {
  /** 摇弧角（rad），正为前倾 */
  theta: number;
  /** 角速度（rad/s） */
  omega: number;
  /** 角加速度（rad/s²） */
  alpha: number;
  /** 轻微偏航（rad），底座不平带来的左右拧 */
  yaw: number;
  /** 车身垂直颠簸（m） */
  bounce: number;
  /** 运行包络 0..1 */
  envelope: number;
  /** 当前卡顿强度 0..1 */
  stutter: number;
  /** 振荡相位（rad），彩灯走马与音乐对拍用 */
  phase: number;
}

/**
 * 摇动引擎。
 *
 * theta(φ) = env · amp · [sin φ + 0.22 sin(2φ+0.7) + 0.08 sin(3φ+1.9)] · (1 + 0.14 sin(0.37φ+1.1))
 *
 * 最后那个慢调制项让每一摆的深度都不一样 —— 廉价马达的电压永远不稳。
 * amp / omegaOmega  themselves 也是 OU 过程：向目标均值回归 + 高斯噪声。
 */
export class RockEngine {
  private rng: () => number;
  private phase = 0;
  private envelope = ROCK_SPEC.idleEnvelope;
  private amp: number = ROCK_SPEC.idleAmp;
  private omegaBase: number = ROCK_SPEC.idleOmega;
  private runTimer = 0;
  private stutter = 0;
  private stutterIn: number;
  private time = 0;

  constructor(seed = 20261205) {
    this.rng = makeRng(seed);
    this.stutterIn = ROCK_SPEC.stutterGapMin + this.rng() * (ROCK_SPEC.stutterGapMax - ROCK_SPEC.stutterGapMin);
  }

  /** 投币：包络目标切到运行档，计时开始 */
  insertCoin(): void {
    this.runTimer = ROCK_SPEC.runSeconds;
  }

  /** 是否处于投币运行状态（音频、马达嗡嗡声据此调整） */
  get running(): boolean {
    return this.runTimer > 0;
  }

  /** 已运行秒数（投币后），供灯光花样轮换 */
  get runElapsed(): number {
    return ROCK_SPEC.runSeconds - this.runTimer;
  }

  /**
   * 推进一步。dt 在这里再钳一次（1/20 s），页面卡顿时宁可慢放不要炸开。
   */
  step(dtRaw: number): RockSample {
    const dt = Math.min(Math.max(dtRaw, 0), 1 / 20);
    this.time += dt;

    // —— 运行计时与包络 ——
    if (this.runTimer > 0) this.runTimer = Math.max(0, this.runTimer - dt);
    const envTarget = this.running ? ROCK_SPEC.runEnvelope : ROCK_SPEC.idleEnvelope;
    const rate = envTarget > this.envelope ? ROCK_SPEC.envAttack : ROCK_SPEC.envRelease;
    this.envelope += (envTarget - this.envelope) * Math.min(1, rate * dt);

    // —— 振幅 / 频率的 OU 随机游走 ——
    const env = this.envelope;
    const ampMean = ROCK_SPEC.idleAmp + (ROCK_SPEC.runAmp - ROCK_SPEC.idleAmp) * env;
    const omegaMean = ROCK_SPEC.idleOmega + (ROCK_SPEC.runOmega - ROCK_SPEC.idleOmega) * env;
    const sqrtDt = Math.sqrt(dt);
    this.amp += (ampMean - this.amp) * ROCK_SPEC.walkRate * dt + gaussian(this.rng) * ROCK_SPEC.ampNoise * ampMean * sqrtDt;
    this.omegaBase += (omegaMean - this.omegaBase) * ROCK_SPEC.walkRate * dt + gaussian(this.rng) * ROCK_SPEC.omegaNoise * sqrtDt;
    // 游走结果夹在均值的 0.45..1.55 倍之间，马达再旧也有出厂参数兜底
    this.amp = clamp(this.amp, ampMean * 0.45, ampMean * 1.55);
    this.omegaBase = clamp(this.omegaBase, omegaMean * 0.5, omegaMean * 1.5);

    // —— 马达卡顿：运行中随机打嗝，频率骤降 + 一记加速度冲击 ——
    if (this.running) {
      this.stutterIn -= dt;
      if (this.stutterIn <= 0) {
        this.stutter = 1;
        this.stutterIn = ROCK_SPEC.stutterGapMin + this.rng() * (ROCK_SPEC.stutterGapMax - ROCK_SPEC.stutterGapMin);
      }
    }
    this.stutter = Math.max(0, this.stutter - ROCK_SPEC.stutterDecay * this.stutter * dt - 0.05 * dt);

    // —— 相位推进 ——
    const omegaNow = this.omegaBase * (1 - ROCK_SPEC.stutterOmegaDip * this.stutter) * (1 + 0.05 * Math.sin(this.phase * 0.5 + 0.9));
    this.phase += omegaNow * dt;
    if (this.phase > Math.PI * 2e4) this.phase -= Math.PI * 2e4; // 防止浮点精度随时间流失

    // —— 三泛音 + 慢调制的弧线，导数解析求得 ——
    const φ = this.phase;
    const mod = 1 + 0.14 * Math.sin(0.37 * φ + 1.1);
    const dmod = 0.14 * 0.37 * Math.cos(0.37 * φ + 1.1);
    const s = Math.sin(φ) + 0.22 * Math.sin(2 * φ + 0.7) + 0.08 * Math.sin(3 * φ + 1.9);
    const ds = Math.cos(φ) + 0.44 * Math.cos(2 * φ + 0.7) + 0.24 * Math.cos(3 * φ + 1.9);
    const dds = -Math.sin(φ) - 0.88 * Math.sin(2 * φ + 0.7) - 0.72 * Math.sin(3 * φ + 1.9);
    const k = env * this.amp * mod;
    const theta = k * s;
    const omega = k * omegaNow * ds + env * this.amp * dmod * omegaNow * s;
    // 角加速度：对 ω 再求一次导（把 amp/omega 视作局部常量），外加卡顿冲击
    const alpha = env * this.amp * mod * omegaNow * omegaNow * dds
      - ROCK_SPEC.stutterOmegaDip * this.omegaBase * this.stutter * omegaNow * k * ds * 0.5;

    const bounce = env * (0.011 * Math.sin(2 * φ + 0.6) + 0.005 * Math.sin(5 * φ + 1.3))
      + 0.02 * this.stutter * Math.max(0, Math.sin(φ * 7));
    const yaw = env * 0.02 * Math.sin(0.53 * φ + 0.8) + 0.01 * this.stutter * Math.sin(φ * 3.3);

    return { theta, omega, alpha, yaw, bounce, envelope: env, stutter: this.stutter, phase: φ };
  }
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

// ---------------------------------------------------------------------------
// 阻尼弹簧：冕旒、玉组佩、胡须、躯干的二级迟滞运动全靠它
// ---------------------------------------------------------------------------
export class Spring {
  value: number;
  velocity = 0;
  constructor(
    /** 刚度 k：越大回位越猛 */
    readonly stiffness: number,
    /** 阻尼 d：小于 2√k 即欠阻尼，会过冲 —— 布料的甩感来自这里 */
    readonly damping: number,
    initial = 0,
  ) {
    this.value = initial;
  }

  /**
   * 半隐式欧拉一步；dt 钳到 1/30，速度设硬上限，帧尖峰甩不断珠串。
   * drive 是额外的加速度注入（比如摇动角加速度对躯干的惯性拖累）。
   */
  step(target: number, dt: number, drive = 0): number {
    const h = Math.min(Math.max(dt, 0), 1 / 30);
    this.velocity += (this.stiffness * (target - this.value) - this.damping * this.velocity + drive) * h;
    if (this.velocity > 40) this.velocity = 40;
    else if (this.velocity < -40) this.velocity = -40;
    this.value += this.velocity * h;
    return this.value;
  }

  snap(v: number): void {
    this.value = v;
    this.velocity = 0;
  }
}

/**
 * 单摆：冕旒珠串的摆动方程 θ'' = -(g/L)·sinθ - c·θ' + drive。
 * drive 来自冠的角加速度（惯性力），珠串因此总落后于头顶一拍的甩动。
 */
export class Pendulum {
  angle: number;
  velocity = 0;
  constructor(
    /** 摆长（m）：越长越沉 */
    readonly length: number,
    /** 阻尼系数（1/s） */
    readonly damping: number,
    initial = 0,
  ) {
    this.angle = initial;
  }

  /**
   * @param dt 步长（内部钳制）
   * @param drive 横向加速度驱动（m/s²，已折算到角度域）
   */
  step(dt: number, drive: number): number {
    const h = Math.min(Math.max(dt, 0), 1 / 30);
    const gOverL = 9.8 / Math.max(this.length, 0.02);
    this.velocity += (-gOverL * Math.sin(this.angle) - this.damping * this.velocity + drive / Math.max(this.length, 0.02)) * h;
    if (this.velocity > 30) this.velocity = 30;
    else if (this.velocity < -30) this.velocity = -30;
    this.angle += this.velocity * h;
    return this.angle;
  }

  snap(a: number): void {
    this.angle = a;
    this.velocity = 0;
  }
}

// ---------------------------------------------------------------------------
// 彩灯：三种花样轮流值班，纯函数 —— 给定时间与灯序号输出 0..1 亮度
// ---------------------------------------------------------------------------
export const LED_MODE_COUNT = 3;

const fract = (x: number) => x - Math.floor(x);
const hash01 = (n: number) => fract(Math.sin(n * 127.1 + 311.7) * 43758.5453);

/**
 * 第 index 颗灯（共 count 颗）在时刻 t 的亮度。
 * mode 0 跑马：一颗亮核拖着渐隐的尾巴绕圈；
 * mode 1 随机跳闪：老化的灯珠按哈希决策明灭，接触不良的味道；
 * mode 2 波浪：正弦沿灯序行进，像电流串过整条线。
 */
export function ledBrightness(mode: number, t: number, index: number, count: number): number {
  const m = ((mode % LED_MODE_COUNT) + LED_MODE_COUNT) % LED_MODE_COUNT;
  if (m === 0) {
    const head = fract(t * 0.45) * count;
    let d = ((index - head) % count + count) % count;
    d = Math.min(d, count - d); // 环形距离
    return clamp(1.15 - d * 0.55, 0.04, 1);
  }
  if (m === 1) {
    const tick = Math.floor(t * 3.4);
    const on = hash01(index * 7.31 + tick * 3.77) > 0.46;
    return on ? 0.55 + 0.45 * hash01(tick * 1.71 + index * 0.37) : 0.05;
  }
  const s = Math.sin(t * 2.6 + index * (Math.PI * 2 / Math.max(count, 1)) * 1.5);
  return 0.12 + 0.88 * Math.pow(Math.max(0, s), 1.5);
}

/** 花样每 6.5 秒换一次；投币后头 2 秒强制跑马，像开机自检 */
export function ledModeAt(t: number, runElapsed: number): number {
  if (runElapsed >= 0 && runElapsed < 2) return 0;
  return Math.floor(t / 6.5) % LED_MODE_COUNT;
}