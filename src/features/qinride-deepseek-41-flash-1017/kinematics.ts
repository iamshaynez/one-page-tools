/**
 * 摇摇车的非线性运动学。
 *
 * 这里刻意不引用 three.js 或 DOM：所有函数都可以在 Node 里单独测试。
 * 车的驱动不是单一正弦波，而是一枚偏心的“凸轮”：快抬、长停、回弹，
 * 再由欠阻尼弹簧放大成前仰后合。速度、侧倾、起伏各走不同相位。
 */

export const TAU = Math.PI * 2;

export const RIDE_IDLE_SPEED = 0.16;
export const RIDE_MAX_SPEED = 1;
export const COIN_RIDE_SECONDS = 17.5;

export interface SpringState {
  value: number;
  velocity: number;
}

export interface RideMotionState {
  time: number;
  speed: number;
  phase: number;
  pitch: SpringState;
  roll: SpringState;
  bounce: SpringState;
  yaw: SpringState;
  surge: SpringState;
  coins: number;
  coinStartedAt: number;
  coinGlow: number;
  reducedMotion: boolean;
  seed: number;
}

export interface RidePose {
  time: number;
  speed: number;
  phase: number;
  pitch: number;
  roll: number;
  bounce: number;
  yaw: number;
  surge: number;
  cam: number;
  coinGlow: number;
  reducedMotion: boolean;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** 可复现的小型 PRNG。贴图尘埃、LED 随机闪法都靠它，刷新后不换气质。 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createSpring(value = 0, velocity = 0): SpringState {
  return { value, velocity };
}

function safeNumber(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

/**
 * 解析解步进的单自由度弹簧，任意帧率下都不会因步长过大而爆炸。
 * 采用欠阻尼解；临界阻尼及以上退化为稳定的指数插值。
 */
export function stepSpring(
  spring: SpringState,
  target: number,
  omega: number,
  zeta: number,
  dt: number,
): SpringState {
  const safeTarget = safeNumber(target);
  if (!Number.isFinite(dt) || dt <= 0) {
    spring.value = safeNumber(spring.value, safeTarget);
    spring.velocity = safeNumber(spring.velocity);
    return spring;
  }

  const safeOmega = clamp(safeNumber(omega, 8), 0.001, 80);
  const safeZeta = clamp(safeNumber(zeta, 0.35), 0.001, 2);
  const step = Math.min(dt, 4);
  const displacement = safeNumber(spring.value, safeTarget) - safeTarget;
  const velocity = safeNumber(spring.velocity);

  if (safeZeta < 0.999) {
    const damped = safeOmega * Math.sqrt(1 - safeZeta * safeZeta);
    const decay = Math.exp(-safeZeta * safeOmega * step);
    const cos = Math.cos(damped * step);
    const sin = Math.sin(damped * step);
    const b = (velocity + safeZeta * safeOmega * displacement) / damped;
    const nextDisplacement = decay * (displacement * cos + b * sin);
    const nextVelocity = decay * (
      velocity * cos
      - ((safeZeta * safeOmega * velocity + safeOmega * safeOmega * displacement) / damped) * sin
    );
    spring.value = safeTarget + nextDisplacement;
    spring.velocity = nextVelocity;
  } else {
    // 过阻尼时用两次一阶松弛替代，绝对不会产生负阻尼。
    const decay = Math.exp(-safeOmega * step);
    spring.value = safeTarget + displacement * decay + velocity * step * decay;
    spring.velocity = velocity * decay;
  }

  if (!Number.isFinite(spring.value) || !Number.isFinite(spring.velocity)) {
    spring.value = safeTarget;
    spring.velocity = 0;
  } else {
    spring.value = clamp(spring.value, -100, 100);
    spring.velocity = clamp(spring.velocity, -200, 200);
  }
  return spring;
}

function wrap01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const wrapped = value - Math.floor(value);
  return wrapped < 0 ? wrapped + 1 : wrapped;
}

function wrappedBump(p: number, center: number, width: number): number {
  const direct = Math.abs(p - center);
  const wrapped = Math.min(direct, 1 - direct);
  return Math.exp(-((wrapped / width) ** 2));
}

/**
 * 非对称凸轮轮廓。上抬快、停留长、回落带一次小反弹，而不是 sin。
 * 值域约 [-0.55, 1.22]，并以 1 为周期连续。
 */
export function asymmetricCam(phase: number): number {
  const p = wrap01(phase / TAU);
  const lift = wrappedBump(p, 0.17, 0.095);
  const dwell = wrappedBump(p, 0.315, 0.155) * 0.28;
  const recoil = wrappedBump(p, 0.64, 0.145) * 0.58;
  const mechanical = Math.sin(p * TAU * 2 + 0.4) * 0.025;
  return lift + dwell - recoil - 0.13 + mechanical;
}

/** 投币后的转速包络：慢慢爬升，顶部保持，再拖长尾衰减。 */
export function coinRideEnvelope(age: number): number {
  if (!Number.isFinite(age) || age <= 0) return 0;
  return smoothstep(0, 2.8, age) * (1 - smoothstep(12.2, COIN_RIDE_SECONDS, age));
}

export function createRideMotion(seed = 0x51a7, reducedMotion = false): RideMotionState {
  return {
    time: 0,
    speed: RIDE_IDLE_SPEED,
    phase: 0.4,
    pitch: createSpring(0.015),
    roll: createSpring(),
    bounce: createSpring(),
    yaw: createSpring(),
    surge: createSpring(),
    coins: 0,
    coinStartedAt: -100,
    coinGlow: 0,
    reducedMotion,
    seed,
  };
}

export function insertCoinMotion(state: RideMotionState): void {
  state.coins += 1;
  state.coinStartedAt = state.time;
  state.coinGlow = 1;
  // 投币时先给车一个很轻的“顶一下”，随后由速度包络接管。
  state.pitch.velocity += 0.28;
  state.bounce.velocity -= 0.16;
}

/** 主运动积分。dt 由调用方给出，内部会自己封顶，暂停后恢复不会瞬移。 */
export function advanceRideMotion(state: RideMotionState, dt: number): void {
  if (!Number.isFinite(dt) || dt <= 0) return;
  const step = Math.min(dt, 0.08);
  state.time += step;

  const age = state.time - state.coinStartedAt;
  const targetSpeed = state.reducedMotion
    ? RIDE_IDLE_SPEED * 1.35
    : RIDE_IDLE_SPEED + (RIDE_MAX_SPEED - RIDE_IDLE_SPEED) * coinRideEnvelope(age);
  const speedLerp = 1 - Math.exp(-step * (age > 0 && age < COIN_RIDE_SECONDS ? 0.62 : 0.34));
  state.speed += (targetSpeed - state.speed) * speedLerp;
  state.speed = clamp(state.speed, 0, 1.08);

  const intensity = state.reducedMotion ? 0.2 : 0.24 + state.speed * 0.76;
  state.phase += step * (1.15 + state.speed * 4.25);

  const cam = asymmetricCam(state.phase);
  const liftBump = wrappedBump(wrap01(state.phase / TAU), 0.19, 0.12);
  const targetPitch = intensity * (0.018 + 0.105 * cam) + liftBump * state.speed * 0.045;
  const targetRoll = intensity * (
    0.052 * Math.sin(state.phase * 0.53 + 1.35)
    + 0.018 * Math.sin(state.phase * 1.71 - 0.4)
  );
  const targetBounce = intensity * (
    0.011
    + 0.042 * asymmetricCam(state.phase + 0.34)
    + 0.009 * Math.sin(state.phase * 2.2 + 0.5)
  );
  const targetYaw = intensity * (
    0.034 * Math.sin(state.phase * 0.37 + 0.7)
    + 0.012 * Math.sin(state.phase * 0.91 - 1.1)
  );
  const targetSurge = intensity * 0.018 * Math.sin(state.phase * 0.44 + 2.1);

  stepSpring(state.pitch, targetPitch, 7.4, 0.27, step);
  stepSpring(state.roll, targetRoll, 5.8, 0.31, step);
  stepSpring(state.bounce, targetBounce, 9.6, 0.2, step);
  stepSpring(state.yaw, targetYaw, 4.4, 0.42, step);
  stepSpring(state.surge, targetSurge, 3.9, 0.5, step);

  state.coinGlow = Math.max(0, state.coinGlow - step / 1.8);
}

export function getRidePose(state: RideMotionState): RidePose {
  return {
    time: state.time,
    speed: state.speed,
    phase: state.phase,
    pitch: state.pitch.value,
    roll: state.roll.value,
    bounce: state.bounce.value,
    yaw: state.yaw.value,
    surge: state.surge.value,
    cam: asymmetricCam(state.phase),
    coinGlow: state.coinGlow,
    reducedMotion: state.reducedMotion,
  };
}

/** 次级运动限幅，防止极端帧或巨大冲击把衣袖、冕旒甩出合理范围。 */
export function limitSecondary(value: number, limit: number): number {
  const max = Math.abs(limit);
  return clamp(safeNumber(value), -max, max);
}

/** 一阶差分，供电线抖动、灯焰等低成本次级运动使用。 */
export function finiteDelta(previous: number, current: number): number {
  return safeNumber(current) - safeNumber(previous);
}