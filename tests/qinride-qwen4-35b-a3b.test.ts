/**
 * 《始皇帝的摇摇车》Qwen4-35B-A3B 版的纯逻辑单测。
 * 只盯 kinematics（摇动引擎 / 弹簧 / 单摆 / 彩灯函数），不碰 DOM 与 WebGL。
 */
import { describe, it, expect } from 'vitest';
import {
  makeRng, gaussian, RockEngine, Spring, Pendulum,
  ledBrightness, ledModeAt, LED_MODE_COUNT, ROCK_SPEC,
} from '../src/features/qinride-qwen4-35b-a3b/kinematics';

describe('makeRng / gaussian', () => {
  it('同一种子产生同一序列，且落在 [0,1)', () => {
    const a = makeRng(42), b = makeRng(42);
    for (let i = 0; i < 200; i++) {
      const va = a(), vb = b();
      expect(va).toBe(vb);
      expect(va).toBeGreaterThanOrEqual(0);
      expect(va).toBeLessThan(1);
    }
  });

  it('gaussian 均值约 0、标准差约 1', () => {
    const rng = makeRng(7);
    let sum = 0, sumSq = 0;
    const N = 20000;
    for (let i = 0; i < N; i++) {
      const g = gaussian(rng);
      sum += g;
      sumSq += g * g;
    }
    expect(Math.abs(sum / N)).toBeLessThan(0.05);
    expect(Math.sqrt(sumSq / N)).toBeGreaterThan(0.9);
    expect(Math.sqrt(sumSq / N)).toBeLessThan(1.1);
  });
});

describe('RockEngine', () => {
  it('同一种子轨迹完全一致（确定性）', () => {
    const e1 = new RockEngine(1234), e2 = new RockEngine(1234);
    for (let i = 0; i < 600; i++) {
      const s1 = e1.step(1 / 60), s2 = e2.step(1 / 60);
      expect(s1.theta).toBe(s2.theta);
      expect(s1.omega).toBe(s2.omega);
      expect(s1.alpha).toBe(s2.alpha);
    }
  });

  it('60 秒仿真：所有输出有限，摇角不越界', () => {
    const e = new RockEngine(99);
    e.insertCoin();
    const bound = ROCK_SPEC.runAmp * 1.55 * 1.14 * 1.35; // 振幅上限 × 慢调制 × 谐波峰
    for (let i = 0; i < 3600; i++) {
      const s = e.step(1 / 60);
      expect(Number.isFinite(s.theta)).toBe(true);
      expect(Number.isFinite(s.omega)).toBe(true);
      expect(Number.isFinite(s.alpha)).toBe(true);
      expect(Number.isFinite(s.bounce)).toBe(true);
      expect(Math.abs(s.theta)).toBeLessThan(bound);
      expect(s.envelope).toBeGreaterThanOrEqual(0);
      expect(s.envelope).toBeLessThanOrEqual(1.0001);
      expect(s.stutter).toBeGreaterThanOrEqual(0);
      expect(s.stutter).toBeLessThanOrEqual(1.0001);
    }
  });

  it('投币后包络爬升到运行档，停机后缓慢回落', () => {
    const e = new RockEngine(5);
    // 待机包络
    for (let i = 0; i < 300; i++) e.step(1 / 60);
    expect(e.step(1 / 60).envelope).toBeLessThan(ROCK_SPEC.idleEnvelope + 0.05);
    // 投币：2 秒内冲到 0.9 以上
    e.insertCoin();
    expect(e.running).toBe(true);
    for (let i = 0; i < 120; i++) e.step(1 / 60);
    expect(e.step(1 / 60).envelope).toBeGreaterThan(0.9);
    // 跑完 50 秒再等 10 秒：应回落到待机附近
    for (let i = 0; i < 60 * 60; i++) e.step(1 / 60);
    expect(e.running).toBe(false);
    for (let i = 0; i < 600; i++) e.step(1 / 60);
    expect(e.step(1 / 60).envelope).toBeLessThan(0.3);
  });

  it('超大 dt（页面卡顿）不会把状态炸开', () => {
    const e = new RockEngine(11);
    e.insertCoin();
    for (let i = 0; i < 200; i++) {
      const s = e.step(5); // 5 秒一帧的极端情况
      expect(Number.isFinite(s.theta)).toBe(true);
      expect(Math.abs(s.theta)).toBeLessThan(1);
    }
  });
});

describe('Spring', () => {
  it('方波目标下稳定收敛、不过冲发散', () => {
    const sp = new Spring(60, 6);
    for (let i = 0; i < 600; i++) {
      const target = i < 300 ? 1 : -1;
      const v = sp.step(target, 1 / 60);
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThan(-1.6);
      expect(v).toBeLessThan(1.6);
    }
    // 最后保持正目标 1.5 秒（ζ≈0.39 欠阻尼，包络 e^-3t）：应收敛到 1 附近
    for (let i = 0; i < 90; i++) sp.step(1, 1 / 60);
    expect(sp.value).toBeGreaterThan(0.95);
    expect(sp.value).toBeLessThan(1.05);
  });

  it('drive 注入能推动弹簧偏离目标', () => {
    const sp = new Spring(30, 4);
    for (let i = 0; i < 120; i++) sp.step(0, 1 / 60, 6); // 持续正向加速度
    expect(sp.value).toBeGreaterThan(0.05);
  });
});

describe('Pendulum', () => {
  it('无驱动时摆角有界且趋于竖直', () => {
    const p = new Pendulum(0.15, 2.6, 0.4);
    for (let i = 0; i < 1200; i++) p.step(1 / 60, 0);
    expect(Math.abs(p.angle)).toBeLessThan(0.05);
  });

  it('强驱动下保持有限、不翻圈发散', () => {
    const p = new Pendulum(0.15, 2.6);
    for (let i = 0; i < 1800; i++) {
      const a = p.step(1 / 60, Math.sin(i * 0.21) * 4);
      expect(Number.isFinite(a)).toBe(true);
      expect(Math.abs(a)).toBeLessThan(Math.PI * 2);
    }
  });
});

describe('彩灯函数', () => {
  it('亮度恒在 (0,1]，三种花样都采样', () => {
    for (let mode = 0; mode < LED_MODE_COUNT; mode++) {
      for (let i = 0; i < 24; i++) {
        for (let t = 0; t < 12; t += 0.37) {
          const b = ledBrightness(mode, t, i, 24);
          expect(Number.isFinite(b)).toBe(true);
          expect(b).toBeGreaterThan(0);
          expect(b).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('花样按 6.5 秒轮换；投币头 2 秒强制跑马', () => {
    expect(ledModeAt(0, -1)).toBe(0);
    expect(ledModeAt(0, 1)).toBe(0); // 刚投币：自检跑马
    expect(ledModeAt(0, 3)).toBe(0);
    expect(ledModeAt(7, -1)).toBe(1);
    expect(ledModeAt(13, -1)).toBe(2);
    expect(ledModeAt(20, -1)).toBe(0);
  });

  it('跑马花样下总有一颗灯是亮的', () => {
    for (let t = 0; t < 5; t += 0.13) {
      let max = 0;
      for (let i = 0; i < 24; i++) max = Math.max(max, ledBrightness(0, t, i, 24));
      expect(max).toBeGreaterThan(0.8);
    }
  });
});