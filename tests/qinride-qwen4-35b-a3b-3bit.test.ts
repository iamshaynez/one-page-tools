/**
 * 《始皇帝的摇摇车》Qwen4-35B-A3B-3bit MacOS 本地版的纯逻辑单测。
 * 只盯 kinematics（摇动引擎 / 弹簧 / 单摆 / 彩灯 / 旋律），不碰 DOM 与 WebGL。
 */
import { describe, it, expect } from 'vitest';
import {
  makeRng, gaussian, clamp, lerp, smoothstep, approach,
  RockEngine, Spring, Pendulum, rockWave,
  ledBrightness, ledModeAt, LED_MODE_COUNT,
  MELODY, MELODY_EIGHTHS, noteFreq, MUSIC_BASE_HZ,
  ROCK_SPEC, HARMONIC_PEAK,
} from '../src/features/qinride-qwen4-35b-a3b-3bit/kinematics';

describe('小工具', () => {
  it('clamp / lerp / smoothstep / approach 行为正确', () => {
    expect(clamp(5, 0, 1)).toBe(1);
    expect(clamp(-5, 0, 1)).toBe(0);
    expect(lerp(0, 10, 0.5)).toBe(5);
    expect(smoothstep(0)).toBe(0);
    expect(smoothstep(1)).toBe(1);
    expect(smoothstep(-1)).toBe(0);
    expect(smoothstep(2)).toBe(1);
    // approach 单调趋近且不越过目标
    let x = 0;
    for (let i = 0; i < 300; i++) x = approach(x, 1, 0.5, 1 / 60);
    expect(x).toBeGreaterThan(0.99);
    expect(x).toBeLessThanOrEqual(1);
  });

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

describe('rockWave', () => {
  it('解析导数与数值导数一致', () => {
    const h = 1e-5;
    for (const p of [0, 0.7, 2.1, 4.4, 6.0]) {
      const w = rockWave(p);
      const num = (rockWave(p + h).s - rockWave(p - h).s) / (2 * h);
      expect(Math.abs(num - w.ds)).toBeLessThan(1e-3);
      const num2 = (rockWave(p + h).ds - rockWave(p - h).ds) / (2 * h);
      expect(Math.abs(num2 - w.dds)).toBeLessThan(2e-3);
    }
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
      expect(s1.envelope).toBe(s2.envelope);
    }
  });

  it('60 秒仿真：所有输出有限，摇角不越界', () => {
    const e = new RockEngine(99);
    e.insertCoin();
    // 界 = 运行振幅 × 呼吸调制峰(1.15) × 谐波峰
    const bound = ROCK_SPEC.runAmp * 1.15 * HARMONIC_PEAK;
    for (let i = 0; i < 3600; i++) {
      const s = e.step(1 / 60);
      expect(Number.isFinite(s.theta)).toBe(true);
      expect(Number.isFinite(s.omega)).toBe(true);
      expect(Number.isFinite(s.alpha)).toBe(true);
      expect(Number.isFinite(s.bounce)).toBe(true);
      expect(Number.isFinite(s.yaw)).toBe(true);
      expect(Math.abs(s.theta)).toBeLessThan(bound);
      expect(Math.abs(s.theta)).toBeLessThanOrEqual(ROCK_SPEC.thetaBound);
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
    // 投币：2 秒内冲到 0.9 以上（tau=1.6s，2s ≈ 1-e^-1.25 ≈ 0.71…再加运行档自身）
    e.insertCoin();
    expect(e.running).toBe(true);
    for (let i = 0; i < 240; i++) e.step(1 / 60);
    expect(e.step(1 / 60).envelope).toBeGreaterThan(0.8);
    // 跑完 runSeconds 再等：应回落
    for (let i = 0; i < 60 * (ROCK_SPEC.runSeconds + 12); i++) e.step(1 / 60);
    expect(e.running).toBe(false);
    for (let i = 0; i < 600; i++) e.step(1 / 60);
    expect(e.step(1 / 60).envelope).toBeLessThan(ROCK_SPEC.idleEnvelope + 0.1);
  });

  it('打嗝会发生且有限', () => {
    const e = new RockEngine(21);
    let sawStutter = false;
    for (let i = 0; i < 60 * 30; i++) {
      const s = e.step(1 / 60);
      if (s.stutter > 0.3) sawStutter = true;
      expect(Number.isFinite(s.theta)).toBe(true);
    }
    expect(sawStutter).toBe(true);
  });

  it('超大 dt（页面卡顿）不会把状态炸开', () => {
    const e = new RockEngine(11);
    e.insertCoin();
    for (let i = 0; i < 200; i++) {
      const s = e.step(5); // 5 秒一帧的极端情况（内部钳到 0.5s 子步）
      expect(Number.isFinite(s.theta)).toBe(true);
      expect(Math.abs(s.theta)).toBeLessThanOrEqual(ROCK_SPEC.thetaBound);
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
    // 最后保持正目标 1.5 秒（ζ≈0.39 欠阻尼）：应收敛到 1 附近
    for (let i = 0; i < 90; i++) sp.step(1, 1 / 60);
    expect(sp.value).toBeGreaterThan(0.95);
    expect(sp.value).toBeLessThan(1.05);
  });

  it('drive 注入能推动弹簧偏离目标', () => {
    const sp = new Spring(30, 4);
    for (let i = 0; i < 120; i++) sp.step(0, 1 / 60, 6); // 持续正向加速度
    expect(sp.value).toBeGreaterThan(0.05);
  });

  it('snap 清零速度', () => {
    const sp = new Spring(40, 5);
    sp.step(1, 1 / 60);
    sp.snap(0.3);
    expect(sp.value).toBe(0.3);
    expect(sp.v).toBe(0);
  });
});

describe('Pendulum', () => {
  it('无驱动时摆角有界且趋于竖直', () => {
    const p = new Pendulum(0.15, 2.6, 0.4); // 初始偏 0.4 rad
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
  it('亮度恒在 (0,1]，四种花样都采样', () => {
    for (let mode = 0; mode < LED_MODE_COUNT; mode++) {
      for (let i = 0; i < 18; i++) {
        for (let t = 0; t < 12; t += 0.37) {
          const b = ledBrightness(mode, t, i, 18);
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
    expect(ledModeAt(20, -1)).toBe(3);
  });

  it('跑马花样下总有一颗灯是亮的', () => {
    for (let t = 0; t < 5; t += 0.02) {
      let max = 0;
      for (let i = 0; i < 18; i++) max = Math.max(max, ledBrightness(0, t, i, 18));
      expect(max).toBeGreaterThan(0.7);
    }
  });
});

describe('八音盒旋律', () => {
  it('noteFreq 以 C5 为基准按十二等程律换算', () => {
    expect(noteFreq(0)).toBeCloseTo(MUSIC_BASE_HZ, 6);
    expect(noteFreq(12)).toBeCloseTo(MUSIC_BASE_HZ * 2, 6);
    expect(noteFreq(-12)).toBeCloseTo(MUSIC_BASE_HZ / 2, 6);
  });

  it('《两只老虎》旋律完整：音数、时值与音域合理', () => {
    expect(MELODY.length).toBe(32);
    expect(MELODY_EIGHTHS).toBe(40); // A 段两遍 + B 段两遍 + 收尾，共 40 个八分音符
    for (const n of MELODY) {
      expect(n.s).toBeGreaterThanOrEqual(-5);
      expect(n.s).toBeLessThanOrEqual(9);
      expect(n.d).toBeGreaterThanOrEqual(1);
      expect(n.d).toBeLessThanOrEqual(2);
    }
    // 首句必须是 工尺上工（C D E C）
    expect(MELODY.slice(0, 4).map((n) => n.s)).toEqual([0, 2, 4, 0]);
  });
});