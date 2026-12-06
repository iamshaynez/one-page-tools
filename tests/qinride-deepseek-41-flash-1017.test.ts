import { describe, expect, it } from 'vitest';
import {
  RIDE_IDLE_SPEED,
  TAU,
  advanceRideMotion,
  asymmetricCam,
  clamp,
  coinRideEnvelope,
  createRideMotion,
  createSpring,
  getRidePose,
  insertCoinMotion,
  limitSecondary,
  mulberry32,
  smoothstep,
  stepSpring,
} from '../src/features/qinride-deepseek-41-flash-1017/kinematics';
import type { RideMotionState } from '../src/features/qinride-deepseek-41-flash-1017/kinematics';
import { MODEL_CARDS } from '../src/scripts/qinride-core';

function simulate(state: RideMotionState, seconds: number, dt = 1 / 60): RideMotionState {
  const frames = Math.round(seconds / dt);
  for (let i = 0; i < frames; i += 1) advanceRideMotion(state, dt);
  return state;
}

describe('nonlinear ride kinematics', () => {
  it('uses an asymmetric, periodic cam instead of a plain sine', () => {
    const lift = asymmetricCam(TAU * 0.17);
    const recoil = asymmetricCam(TAU * 0.64);
    expect(lift).toBeGreaterThan(0.8);
    expect(recoil).toBeLessThan(-0.4);
    expect(lift).toBeGreaterThan(Math.abs(recoil) * 1.25);
    expect(asymmetricCam(0)).toBeCloseTo(asymmetricCam(TAU), 12);
    expect(asymmetricCam(1.3)).toBeCloseTo(asymmetricCam(1.3 + TAU * 5), 10);
    expect(Number.isFinite(asymmetricCam(Number.MAX_SAFE_INTEGER))).toBe(true);
  });

  it('ramps a coin ride up, holds it, then lets it decay', () => {
    const state = createRideMotion();
    simulate(state, 2);
    const idleSpeed = state.speed;
    insertCoinMotion(state);

    simulate(state, 1.2);
    const early = state.speed;
    simulate(state, 3.5);
    const climbing = state.speed;
    simulate(state, 4);
    const peak = state.speed;
    simulate(state, 12);
    const faded = state.speed;

    expect(state.coins).toBe(1);
    expect(idleSpeed).toBeCloseTo(RIDE_IDLE_SPEED, 2);
    expect(early).toBeGreaterThan(idleSpeed);
    expect(climbing).toBeGreaterThan(early);
    expect(peak).toBeGreaterThan(climbing);
    expect(faded).toBeLessThan(peak * 0.72);
    expect(faded).toBeGreaterThanOrEqual(RIDE_IDLE_SPEED * 0.95);
    expect(coinRideEnvelope(14)).toBeGreaterThan(0);
    expect(coinRideEnvelope(18)).toBe(0);
  });

  it('produces lagging pitch, roll and bounce with bounded amplitudes', () => {
    const state = createRideMotion();
    insertCoinMotion(state);
    simulate(state, 7);
    const pose = getRidePose(state);

    expect(pose.pitch).toBeGreaterThan(0);
    expect(Math.abs(pose.roll)).toBeLessThan(0.2);
    expect(Math.abs(pose.bounce)).toBeLessThan(0.18);
    expect(Math.abs(pose.yaw)).toBeLessThan(0.15);
    expect(Number.isFinite(pose.pitch + pose.roll + pose.bounce + pose.yaw)).toBe(true);
  });

  it('is deterministic for a fixed seed and input timeline', () => {
    const a = createRideMotion(1234);
    const b = createRideMotion(1234);
    insertCoinMotion(a);
    insertCoinMotion(b);
    simulate(a, 9);
    simulate(b, 9);
    expect(getRidePose(a)).toEqual(getRidePose(b));
  });

  it('calms the motion for reduced-motion preferences', () => {
    const normal = createRideMotion(9, false);
    const calm = createRideMotion(9, true);
    insertCoinMotion(normal);
    insertCoinMotion(calm);
    simulate(normal, 7);
    simulate(calm, 7);
    expect(Math.abs(getRidePose(calm).pitch)).toBeLessThan(Math.abs(getRidePose(normal).pitch));
    expect(calm.speed).toBeLessThan(normal.speed);
  });
});

describe('spring and utility stability', () => {
  it('settles an underdamped spring and is stable at huge dt', () => {
    const spring = createSpring(0, 4);
    for (let i = 0; i < 600; i += 1) stepSpring(spring, 1, 9, 0.24, 1 / 120);
    expect(spring.value).toBeCloseTo(1, 4);
    expect(Math.abs(spring.velocity)).toBeLessThan(0.02);

    const wild = createSpring(5, -30);
    stepSpring(wild, 2, 15, 0.3, 1e9);
    expect(Number.isFinite(wild.value)).toBe(true);
    expect(wild.value).toBeCloseTo(2, 4);
    expect(Number.isFinite(wild.velocity)).toBe(true);
  });

  it('does not advance or poison state on invalid time', () => {
    const spring = createSpring(0.25, 1);
    stepSpring(spring, 1, 8, 0.3, 0);
    expect(spring).toEqual({ value: 0.25, velocity: 1 });
    stepSpring(spring, 1, Number.NaN, 0.3, 1 / 60);
    expect(Number.isFinite(spring.value)).toBe(true);
    expect(Number.isFinite(spring.velocity)).toBe(true);
  });

  it('limits secondary cloth and bead motion without wrapping', () => {
    expect(limitSecondary(4, 0.3)).toBe(0.3);
    expect(limitSecondary(-4, 0.3)).toBe(-0.3);
    expect(limitSecondary(Number.NaN, 0.3)).toBe(0);
    expect(limitSecondary(0.12, 0.3)).toBe(0.12);
  });

  it('ships a deterministic PRNG in [0, 1)', () => {
    const a = mulberry32(0x51a7);
    const b = mulberry32(0x51a7);
    const c = mulberry32(0x51a8);
    const left = Array.from({ length: 32 }, () => a());
    const right = Array.from({ length: 32 }, () => b());
    expect(left).toEqual(right);
    expect(left).not.toEqual(Array.from({ length: 32 }, () => c()));
    for (const value of left) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('keeps basic helpers finite and clamped', () => {
    expect(clamp(4, -2, 2)).toBe(2);
    expect(smoothstep(0, 1, 0.5)).toBeCloseTo(0.5, 12);
    expect(smoothstep(1, 1, 2)).toBe(1);
  });
});

describe('模型能力测试注册表 — DeepSeek-4.1-Flash-1017', () => {
  it('已登记 deepseek-41-flash-1017 并指向独立路由', () => {
    const card = MODEL_CARDS.find((model) => model.id === 'deepseek-41-flash-1017');
    expect(card).toBeDefined();
    expect(card?.name).toBe('DeepSeek-4.1-Flash-1017');
    expect(card?.vendorMark).toBe('deepseek');
    expect(card?.date).toBe('2026-12-05');
    expect(card?.href).toBe('/tools/qinride-deepseek-41-flash-1017/');
  });
});