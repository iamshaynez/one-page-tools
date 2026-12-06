/**
 * 《始皇帝的摇摇车》MiniMax M4 版 — 运动学（纯逻辑，不碰 three / DOM）
 *
 * 摇摇车不是「正弦摆」。它由一台凸轮机构推着走：
 *   · 相位被畸变——车在两头「挂」住、过中点时「甩」过去（dφ/dt = Ω·(1 + q·cos 2φ)）；
 *   · 波形里叠了三次泛音，前后两端并不对称；
 *   · 摆幅是一根欠阻尼弹簧，起步与投币都会过冲，过冲到头会撞上橡胶限位再弹回来；
 *   · 皮带隔一阵打一次滑，幅度先塌再涨；
 *   · 车身与摇架之间还有一层橡胶弹簧，撞击后要晃几下才停。
 *
 * 皇帝的身体、冕旒、袖子、玉佩全部是挂在车上的二阶系统：
 * 躯干 / 头是欠阻尼弹簧（迟滞 + 过冲），珠串 / 衣袖 / 佩是受悬挂点加速度
 * 驱动的单摆——前仰后合就是这么来的。
 */
import { EMPEROR, RIDE } from './config';
import { clamp, clamp01, hash1, lerp, Pendulum, smoothstep, Spring } from './math';

/** 摇摇车动力学参数 */
export const TUNE = {
  /** 基础摆速（rad/s）：待机慢摇、运行快摇 */
  rateIdle: 3.1,
  rateRun: 4.6,
  /** 相位畸变：车在两头「挂」一会儿、过中点时「甩」过去（0 = 正弦） */
  warp: 0.55,
  warpPhase: 0.35,
  /** 三次泛音：让前后两端不对称 */
  skew: 0.085,
  skewPhase: 0.9,
  /** 摆幅（rad） */
  ampIdle: 0.05,
  ampRun: 0.335,
  /** 摆幅包络是一根欠阻尼弹簧：起步与投币都会过冲 */
  ampK: 15,
  ampC: 3.1,
  /** 投币带来的额外摆幅与冲量 */
  energyAmp: 0.34,
  energyGain: 0.6,
  energyDecay: 0.5,
  energyMax: 1.3,
  kick: 0.8,
  /** 橡胶限位：超过 stop 角被压扁并回弹 */
  stop: 0.41,
  stopSquash: 0.12,
  /** 车身与摇架之间的橡胶弹簧（撞击后的余震） */
  joltK: 210,
  joltC: 11,
  /** 启停斜率（1/秒） */
  runRate: 0.9,
  /** 皮带打滑：每隔一阵子慢半拍、幅度先塌再涨回来 */
  stutterPeriod: 10.5,
  stutterLen: 0.34,
  /** 悬挂点加速度折算到挂件上的增益（真实车没这么猛，珠串会甩飞） */
  followGain: 0.26,
  torsoGain: 0.024,
  headGain: 0.012,
  substep: 1 / 240,
} as const;

export interface RideFrame {
  /** 车身俯仰角（rad，正 = 前仰） */
  theta: number;
  omega: number;
  alpha: number;
  /** 车身颠簸（m） */
  bounce: number;
  /** 轻微偏航（rad） */
  yaw: number;
  /** 0..1 运行度（待机 ↔ 满速） */
  run: number;
  /** 投币带来的额外能量 */
  energy: number;
  time: number;
}

export class RideSim {
  theta = 0;
  omega = 0;
  alpha = 0;
  bounce = 0;
  yaw = 0;
  run = 0;
  energy = 0;
  time = 0;

  private target = 0;
  private phase = 0.4;
  private amp = TUNE.ampIdle;
  private ampV = 0;
  private jolt = 0;
  private joltV = 0;
  private readonly bounceS = new Spring(240, 15);
  private readonly yawS = new Spring(44, 5.2);
  private stutterT = 0;
  private nextStutter = 8;
  private acc = 0;
  private readonly out: RideFrame = {
    theta: 0, omega: 0, alpha: 0, bounce: 0, yaw: 0, run: 0, energy: 0, time: 0,
  };

  get running(): boolean {
    return this.target > 0.5;
  }

  setRunning(on: boolean): void {
    this.target = on ? 1 : 0;
  }

  /** 投币：给摆幅包络一个冲量（过冲后回落），再加一段会衰减的能量 */
  insertCoin(): void {
    this.ampV += TUNE.kick;
    this.energy = Math.min(TUNE.energyMax, this.energy + TUNE.energyGain);
  }

  step(dt: number): RideFrame {
    const h = TUNE.substep;
    this.acc += Math.min(dt, 0.1);
    let theta = this.theta;
    let omega = this.omega;
    let alpha = this.alpha;
    while (this.acc >= h - 1e-9) {
      this.acc -= h;
      this.time += h;
      const rate0 = TUNE.runRate * h;
      if (this.run < this.target) this.run = Math.min(this.target, this.run + rate0);
      else if (this.run > this.target) this.run = Math.max(this.target, this.run - rate0 * 0.5);

      if (this.time >= this.nextStutter) {
        this.stutterT = TUNE.stutterLen;
        this.nextStutter = this.time + TUNE.stutterPeriod * (0.7 + 0.6 * hash1(Math.floor(this.time * 7.3)));
      }
      let slip = 1;
      if (this.stutterT > 0) {
        this.stutterT -= h;
        slip = 0.55;
      }

      const sRun = smoothstep(0, 1, this.run);
      const base = lerp(TUNE.rateIdle, TUNE.rateRun, sRun) * slip;
      const ampTarget = lerp(TUNE.ampIdle, TUNE.ampRun, sRun) * (1 + TUNE.energyAmp * this.energy) * (0.72 + 0.28 * slip);

      // 摆幅包络弹簧
      const aAmp = TUNE.ampK * (ampTarget - this.amp) - TUNE.ampC * this.ampV;
      this.ampV += aAmp * h;
      this.amp += this.ampV * h;

      // 相位：两头慢、中间快
      const ph = this.phase;
      const rate = base * (1 + TUNE.warp * Math.cos(2 * ph + TUNE.warpPhase));
      const rateP = -2 * TUNE.warp * Math.sin(2 * ph + TUNE.warpPhase) * base;
      this.phase = ph + rate * h;

      // 波形 W(φ) 及其导数
      const s1 = Math.sin(ph);
      const c1 = Math.cos(ph);
      const s3 = Math.sin(3 * ph + TUNE.skewPhase);
      const c3 = Math.cos(3 * ph + TUNE.skewPhase);
      const W = s1 + TUNE.skew * s3;
      const Wp = c1 + 3 * TUNE.skew * c3;
      const Wpp = -s1 - 9 * TUNE.skew * s3;

      theta = this.amp * W;
      omega = this.ampV * W + this.amp * Wp * rate;
      alpha = aAmp * W + 2 * this.ampV * Wp * rate + this.amp * (Wpp * rate * rate + Wp * rateP);

      // 橡胶限位：压扁 + 回弹 + 余震
      const over = Math.abs(theta) - TUNE.stop;
      if (over > 0) {
        const sgn = theta >= 0 ? 1 : -1;
        theta = sgn * (TUNE.stop + over * TUNE.stopSquash);
        omega *= 0.45;
        alpha = alpha * 0.25 - sgn * Math.min(over, 0.25) * 160;
        this.joltV -= sgn * Math.min(over, 0.2) * 3.2;
      }
      this.joltV += (-TUNE.joltK * this.jolt - TUNE.joltC * this.joltV) * h;
      this.jolt += this.joltV * h;

      this.energy *= Math.exp(-TUNE.energyDecay * h);
    }
    this.theta = theta + this.jolt;
    this.omega = omega;
    this.alpha = alpha;
    // 颠簸：甩得越快顶得越高；偏航：角加速度不对称时车身会拧一下
    const sp = omega / 1.7;
    this.bounce = this.bounceS.update(0.017 * sp * sp - 0.004 * Math.abs(theta), Math.min(dt, 1 / 30));
    this.yaw = this.yawS.update(
      0.02 * Math.tanh(alpha * 0.11 + omega * 0.05) * (0.65 + 0.35 * Math.sin(this.time * 0.83)),
      Math.min(dt, 1 / 30),
    );
    const o = this.out;
    o.theta = this.theta;
    o.omega = this.omega;
    o.alpha = this.alpha;
    o.bounce = this.bounce;
    o.yaw = this.yaw;
    o.run = this.run;
    o.energy = this.energy;
    o.time = this.time;
    return o;
  }
}

// ---------------------------------------------------------------------------
// 皇帝与车上挂件的二阶跟随
// ---------------------------------------------------------------------------
export const LIU_COUNT = EMPEROR.liuPerSide * 2;

export interface FollowFrame {
  /** 躯干相对鞍座的俯仰（rad） */
  torso: number;
  /** 头部相对躯干的点头（rad） */
  head: number;
  /** 头部侧倾（rad） */
  roll: number;
  /** 每串旒两节摆角：[上节, 下节] × LIU_COUNT */
  beads: Float32Array;
  sleeveL: number;
  sleeveR: number;
  pendant: number;
  shou: number;
  bixi: number;
  earL: number;
  earR: number;
  bell: number;
  tassel: number;
}

export class FollowSim {
  readonly frame: FollowFrame = {
    torso: 0, head: 0, roll: 0,
    beads: new Float32Array(LIU_COUNT * 2),
    sleeveL: 0, sleeveR: 0, pendant: 0, shou: 0, bixi: 0, earL: 0, earR: 0, bell: 0, tassel: 0,
  };

  private readonly torso = new Spring(30, 4.2);
  private readonly head = new Spring(66, 6.4);
  private readonly roll = new Spring(42, 5);
  private readonly beads: Pendulum[] = [];
  /** 每串旒的驱动低通时间常数（让十二串珠此起彼伏） */
  private readonly lag: Float32Array = new Float32Array(LIU_COUNT);
  private readonly drive: Float32Array = new Float32Array(LIU_COUNT);
  private readonly sleeveL = new Pendulum(0.3, 2.1);
  private readonly sleeveR = new Pendulum(0.31, 2.3);
  private readonly pendant = new Pendulum(0.17, 2.6);
  private readonly shou = new Pendulum(0.3, 1.9);
  private readonly bixi = new Pendulum(0.24, 4.2);
  private readonly earL = new Spring(170, 6.5);
  private readonly earR = new Spring(190, 7.2);
  private readonly bell = new Pendulum(0.055, 1.4);
  private readonly tassel = new Pendulum(0.11, 2.4);

  constructor() {
    for (let i = 0; i < LIU_COUNT; i++) {
      const side = i < EMPEROR.liuPerSide ? 0 : 1;
      const len = side === 0 ? EMPEROR.liuFront : EMPEROR.liuBack;
      const jitter = 0.9 + 0.2 * hash1(i * 3.1 + 1.7);
      this.beads.push(new Pendulum(len * 0.5 * jitter, 2.6 + 1.2 * hash1(i * 5.3)));
      this.beads.push(new Pendulum(len * 0.5 * jitter, 1.9 + 1.0 * hash1(i * 9.7)));
      this.lag[i] = 0.018 + 0.05 * hash1(i * 11.9 + 0.4);
    }
  }

  reset(): void {
    this.torso.reset();
    this.head.reset();
    this.roll.reset();
    for (const b of this.beads) b.reset();
    this.sleeveL.reset();
    this.sleeveR.reset();
    this.pendant.reset();
    this.shou.reset();
    this.bixi.reset();
    this.earL.reset();
    this.earR.reset();
    this.bell.reset();
    this.tassel.reset();
    this.drive.fill(0);
  }

  step(dt: number, ride: RideFrame): FollowFrame {
    const h = Math.min(dt, 1 / 30);
    const f = this.frame;
    // 躯干：惯性力矩让它滞后于车身的角加速度，过冲后回正
    const target = clamp(-ride.alpha * TUNE.torsoGain, -0.6, 0.6);
    const tv0 = this.torso.v;
    f.torso = this.torso.update(target, h);
    const torsoAcc = (this.torso.v - tv0) / Math.max(h, 1e-4);
    // 头：再滞后一截
    f.head = this.head.update(clamp(-(ride.alpha + torsoAcc) * TUNE.headGain, -0.5, 0.5), h);
    f.roll = this.roll.update(clamp(-ride.yaw * 2.4 + ride.omega * 0.012, -0.2, 0.2), h);

    // 悬挂点（冕板前后沿）在 +z 方向的加速度 ≈ 角加速度 × 悬挂点高度
    const hLiu = EMPEROR.hip[1] + EMPEROR.neckY + EMPEROR.headC[1] + 0.12 - RIDE.pivotY;
    const aLiu = (ride.alpha + torsoAcc) * hLiu * TUNE.followGain;
    for (let i = 0; i < LIU_COUNT; i++) {
      const k = 1 - Math.exp(-h / this.lag[i]);
      this.drive[i] += (aLiu - this.drive[i]) * k;
      const a = this.drive[i] * (1 + 0.25 * (hash1(i * 2.7) - 0.5));
      f.beads[i * 2] = this.beads[i * 2].update(a, h);
      f.beads[i * 2 + 1] = this.beads[i * 2 + 1].update(a + this.beads[i * 2].vel * 0.22, h);
    }

    const aArm = (ride.alpha + torsoAcc * 0.7) * 1.4 * TUNE.followGain;
    f.sleeveL = this.sleeveL.update(aArm, h);
    f.sleeveR = this.sleeveR.update(aArm * 0.94 + 0.15 * Math.sin(ride.time * 2.1), h);
    const aHip = ride.alpha * 0.1 * TUNE.followGain;
    f.pendant = this.pendant.update(aHip * 1.4 + torsoAcc * 0.1, h);
    f.shou = this.shou.update(aHip * 1.2, h);
    f.bixi = this.bixi.update(aHip * 1.6, h);
    const aHead = (ride.alpha + torsoAcc) * 0.9 * TUNE.followGain;
    f.earL = this.earL.update(clamp(-aHead * 0.035, -0.6, 0.6), h);
    f.earR = this.earR.update(clamp(-aHead * 0.03, -0.6, 0.6), h);
    f.bell = this.bell.update(ride.alpha * 0.7, h);
    f.tassel = this.tassel.update(aHead, h);
    return f;
  }
}

// ---------------------------------------------------------------------------
// 彩灯花样
// ---------------------------------------------------------------------------
export type BulbMode = 'chase' | 'blink' | 'sparkle' | 'wave';
export const BULB_MODES: readonly BulbMode[] = ['chase', 'blink', 'sparkle', 'wave'];

/** 每 6.5 秒换一种花样 */
export function bulbModeAt(elapsed: number): BulbMode {
  return BULB_MODES[Math.floor(elapsed / 6.5) % BULB_MODES.length];
}

/**
 * 第 index 颗灯的亮度（0..1）。
 * beat 是八分音符相位（0..1 循环），time 是秒。
 */
export function bulbLevel(
  mode: BulbMode, index: number, count: number, beat: number, time: number,
): number {
  const fr = (x: number) => x - Math.floor(x);
  switch (mode) {
    case 'chase': {
      const pos = fr(beat * 0.5) * count;
      let d = ((index - pos) % count + count) % count;
      d = Math.min(d, count - d);
      return clamp01(1 - d * 0.85) * 0.95 + 0.05;
    }
    case 'blink': {
      const on = (Math.floor(beat * 0.5) + index) % 2 === 0;
      const env = fr(beat * 0.5);
      return on ? 0.25 + 0.75 * Math.pow(1 - env, 2.2) : 0.04;
    }
    case 'sparkle': {
      const step = Math.floor(time * 7.3 + index * 0.37);
      const r = hash1(index * 7.13 + step * 3.77);
      const env = fr(time * 7.3 + index * 0.37);
      return r > 0.55 ? 0.2 + 0.8 * Math.pow(1 - env, 1.6) : 0.03;
    }
    case 'wave': {
      const s = Math.sin(fr(beat * 0.25) * Math.PI * 4 + index * 1.05);
      return 0.1 + 0.9 * Math.pow(Math.max(0, s), 1.5);
    }
  }
}
