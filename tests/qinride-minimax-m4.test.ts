import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  BULB_MODES, FollowSim, LIU_COUNT, RideSim, TUNE, bulbLevel, bulbModeAt,
} from '../src/features/qinride-minimax-m4/kinematics';
import {
  BARS, BASE_HZ, CHORDS, EIGHTH, LEAD, LEAD_EIGHTHS, LOOP_EIGHTHS, LOOP_SECONDS, buildTimeline, hz,
} from '../src/features/qinride-minimax-m4/melody';
import { EMPEROR, HALL, LIU_BEAD_COLORS, RIDE, RUN_SECONDS, VIEWS } from '../src/features/qinride-minimax-m4/config';
import { Pendulum, Spring, clamp, fbm1, hash1, mulberry32, smoothstep } from '../src/features/qinride-minimax-m4/math';
import { MODEL_CARDS } from '../src/scripts/qinride-core';
import { TOOLS, byKey } from '../src/data/tools';

const DT = 1 / 60;

/** 跑一段仿真，返回逐帧采样 */
function sample(sim: RideSim, seconds: number, each?: (i: number) => void) {
  const n = Math.round(seconds / DT);
  const th = new Float64Array(n);
  const al = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const f = sim.step(DT);
    th[i] = f.theta;
    al[i] = f.alpha;
    each?.(i);
  }
  return { th, al };
}

/** 谐波幅度：k 次谐波相对基波的比 */
function harmonicRatio(th: Float64Array, period: number, k: number): number {
  const w = (2 * Math.PI) / period;
  const amp = (h: number) => {
    let a = 0;
    let b = 0;
    for (let i = 0; i < th.length; i++) {
      const t = i * DT;
      a += th[i] * Math.cos(h * w * t);
      b += th[i] * Math.sin(h * w * t);
    }
    return Math.hypot(a, b);
  };
  return amp(k) / amp(1);
}

describe('MiniMax M4 — 摇摇车运动学', () => {
  it('结构尺寸自洽：摇弧最低点落在底座顶面之上，冕板比头宽', () => {
    expect(RIDE.pivotY - RIDE.arcR - RIDE.arcTube).toBeGreaterThan(RIDE.baseH);
    expect(EMPEROR.boardLen).toBeGreaterThan(EMPEROR.headR[0] * 2);
    expect(EMPEROR.boardWid).toBeGreaterThan(EMPEROR.headR[0] * 2);
    expect(EMPEROR.liuPerSide).toBe(12); // 十二旒
    expect(LIU_COUNT).toBe(24);
    expect(HALL.daisTop).toBeCloseTo(0.48, 6);
  });

  it('待机是小幅慢摇，运行是大幅快摇', () => {
    const idle = new RideSim();
    const run = new RideSim();
    run.setRunning(true);
    for (let i = 0; i < 60 * 14; i++) {
      idle.step(DT);
      run.step(DT);
    }
    let idleMax = 0;
    let runMax = 0;
    sample(idle, 12, () => { idleMax = Math.max(idleMax, Math.abs(idle.theta)); });
    sample(run, 12, () => { runMax = Math.max(runMax, Math.abs(run.theta)); });
    expect(idleMax).toBeGreaterThan(0.02);
    expect(idleMax).toBeLessThan(0.09);
    expect(runMax).toBeGreaterThan(0.25);
    expect(runMax).toBeLessThan(0.42);
  });

  it('波形不是正弦：三次泛音显著、两头有「挂住」的停顿、过中点时加速度陡增', () => {
    const sim = new RideSim();
    sim.setRunning(true);
    for (let i = 0; i < 60 * 14; i++) sim.step(DT);
    const { th, al } = sample(sim, 24);
    let peak = 0;
    let hang = 0;
    let amax = 0;
    for (let i = 0; i < th.length; i++) {
      peak = Math.max(peak, Math.abs(th[i]));
      if (Math.abs(th[i]) > 0.85 * peak) hang++;
      amax = Math.max(amax, Math.abs(al[i]));
    }
    // 正弦的三次泛音为 0；这里应当有 10% 上下
    expect(harmonicRatio(th, 2 * Math.PI / TUNE.rateRun, 3)).toBeGreaterThan(0.06);
    // 正弦只有约 35% 的时间停在 0.85 峰值以上
    expect(hang / th.length).toBeGreaterThan(0.42);
    // 正弦的加速度峰值 = A·Ω²；甩过中点时远高于此
    expect(amax / (peak * TUNE.rateRun * TUNE.rateRun)).toBeGreaterThan(1.4);
  });

  it('投币：摆幅先过冲、撞上橡胶限位，随后回落（限位是硬顶）', () => {
    const sim = new RideSim();
    sim.setRunning(true);
    for (let i = 0; i < 60 * 14; i++) sim.step(DT);
    let steady = 0;
    sample(sim, 8, () => { steady = Math.max(steady, Math.abs(sim.theta)); });
    sim.insertCoin();
    let burst = 0;
    sample(sim, 2, () => { burst = Math.max(burst, Math.abs(sim.theta)); });
    expect(sim.energy).toBeGreaterThan(0.2);
    expect(burst).toBeGreaterThan(steady * 1.08);
    expect(burst).toBeLessThan(TUNE.stop + 0.08); // 限位压扁后的上限
    sample(sim, 10);
    expect(sim.energy).toBeLessThan(0.02); // 能量会衰减
  });

  it('长时间乱投币也稳定：有界、无 NaN、不会越摆越大', () => {
    const sim = new RideSim();
    sim.setRunning(true);
    let worst = 0;
    for (let i = 0; i < 60 * 240; i++) {
      if (i % 430 === 0) sim.insertCoin();
      const f = sim.step(DT);
      expect(Number.isFinite(f.theta)).toBe(true);
      expect(Number.isFinite(f.alpha)).toBe(true);
      worst = Math.max(worst, Math.abs(f.theta));
    }
    expect(worst).toBeLessThan(TUNE.stop + 0.08);
    expect(Math.abs(sim.bounce)).toBeLessThan(0.03);
    expect(Math.abs(sim.yaw)).toBeLessThan(0.05);
  });

  it('停币后摆幅回落到待机', () => {
    const sim = new RideSim();
    sim.setRunning(true);
    for (let i = 0; i < 60 * 10; i++) sim.step(DT);
    sim.setRunning(false);
    for (let i = 0; i < 60 * 20; i++) sim.step(DT);
    let m = 0;
    sample(sim, 6, () => { m = Math.max(m, Math.abs(sim.theta)); });
    expect(m).toBeLessThan(0.1);
  });
});

describe('MiniMax M4 — 皇帝的跟随（前仰后合）', () => {
  it('躯干滞后于车身并把它放大：互相关系数在正滞后处最大', () => {
    const ride = new RideSim();
    const follow = new FollowSim();
    ride.setRunning(true);
    for (let i = 0; i < 60 * 12; i++) follow.step(DT, ride.step(DT));
    const n = 60 * 16;
    const th = new Float64Array(n);
    const to = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const f = ride.step(DT);
      const g = follow.step(DT, f);
      th[i] = f.theta;
      to[i] = g.torso;
    }
    let best = -Infinity;
    let bestLag = -1;
    for (let lag = -20; lag <= 40; lag++) {
      let s = 0;
      for (let i = 30; i < n - 40; i++) s += th[i] * to[i + lag];
      if (s > best) {
        best = s;
        bestLag = lag;
      }
    }
    expect(bestLag).toBeGreaterThan(2); // 明显滞后
    let peakRide = 0;
    let peakTorso = 0;
    for (let i = 0; i < n; i++) {
      peakRide = Math.max(peakRide, Math.abs(th[i]));
      peakTorso = Math.max(peakTorso, Math.abs(to[i]));
    }
    expect(peakTorso).toBeGreaterThan(0.08);
    expect(peakTorso).toBeLessThan(0.4);
    // 前仰时身体前倾、后合时后仰：躯干与车身同号相关
    expect(best).toBeGreaterThan(0);
  });

  it('旒珠前后两节都会甩动，且十二串此起彼伏（不完全同步）', () => {
    const ride = new RideSim();
    const follow = new FollowSim();
    ride.setRunning(true);
    for (let i = 0; i < 60 * 10; i++) follow.step(DT, ride.step(DT));
    let min = 0;
    let max = 0;
    let spread = 0;
    for (let i = 0; i < 60 * 8; i++) {
      const g = follow.step(DT, ride.step(DT));
      min = Math.min(min, g.beads[0]);
      max = Math.max(max, g.beads[0]);
      spread = Math.max(spread, Math.abs(g.beads[0] - g.beads[4]));
      expect(Math.abs(g.beads[1])).toBeLessThan(1.36);
    }
    expect(max).toBeGreaterThan(0.1);
    expect(min).toBeLessThan(-0.1);
    expect(spread).toBeGreaterThan(0.01);
    expect(follow.frame.beads.length).toBe(LIU_COUNT * 2);
  });

  it('挂件摆角都有界；停止摇动后冕旒会自己停下来（不许永动）', () => {
    const ride = new RideSim();
    const follow = new FollowSim();
    ride.setRunning(true);
    for (let i = 0; i < 60 * 12; i++) follow.step(DT, ride.step(DT));
    ride.setRunning(false);
    for (let i = 0; i < 60 * 40; i++) follow.step(DT, ride.step(DT));
    const f = follow.frame;
    for (const v of [f.torso, f.head, f.roll, f.sleeveL, f.sleeveR, f.pendant, f.shou, f.bixi, f.earL, f.earR, f.bell, f.tassel]) {
      expect(Number.isFinite(v)).toBe(true);
      expect(Math.abs(v)).toBeLessThan(1.4);
    }
    for (let i = 0; i < f.beads.length; i++) expect(Math.abs(f.beads[i])).toBeLessThan(1.36);
    expect(Math.abs(f.sleeveL)).toBeLessThan(0.06);
    expect(Math.abs(f.beads[0])).toBeLessThan(0.12);
  });
});

describe('MiniMax M4 — 彩灯花样', () => {
  it('四种花样的亮度都落在 0..1，花样按时间轮换', () => {
    for (const mode of BULB_MODES) {
      for (let b = 0; b <= 1; b += 0.07) {
        for (let i = 0; i < 20; i += 3) {
          const v = bulbLevel(mode, i, 20, b, 3.7 + i);
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
      }
    }
    const seen = new Set<string>();
    for (let t = 0; t < 60; t += 1.1) seen.add(bulbModeAt(t));
    expect(seen.size).toBe(BULB_MODES.length);
  });

  it('旒珠五玉配色齐全', () => {
    expect(LIU_BEAD_COLORS.length).toBe(5);
    expect(new Set(LIU_BEAD_COLORS).size).toBe(5);
  });
});

describe('MiniMax M4 — 儿歌', () => {
  it('旋律恰好八小节、全在五声音阶里、音域合理', () => {
    expect(LEAD_EIGHTHS).toBe(LOOP_EIGHTHS);
    expect(BARS).toBe(8);
    expect(CHORDS.length).toBe(BARS);
    const penta = new Set([0, 2, 4, 7, 9]);
    for (const n of LEAD) {
      if (n.p !== null) {
        expect(((n.p % 12) + 12) % 12).toSatisfy((pc: number) => penta.has(pc));
        expect(n.p).toBeGreaterThanOrEqual(-5);
        expect(n.p).toBeLessThanOrEqual(14);
      }
      expect(n.d).toBeGreaterThanOrEqual(1);
      expect(n.d).toBeLessThanOrEqual(4);
    }
  });

  it('时间线按时间排序、事件都在一个循环之内，四种声部齐全', () => {
    const ev = buildTimeline();
    expect(ev.length).toBeGreaterThan(80);
    const voices = new Set(ev.map((e) => e.voice));
    expect([...voices].sort()).toEqual(['bass', 'lead', 'stab', 'tick']);
    for (let i = 1; i < ev.length; i++) expect(ev[i].t).toBeGreaterThanOrEqual(ev[i - 1].t);
    for (const e of ev) {
      expect(e.t).toBeGreaterThanOrEqual(0);
      expect(e.t + e.dur).toBeLessThanOrEqual(LOOP_SECONDS + 1e-6);
      expect(e.vel).toBeGreaterThan(0);
      expect(e.vel).toBeLessThanOrEqual(1);
    }
    expect(LOOP_SECONDS).toBeCloseTo(LOOP_EIGHTHS * EIGHTH, 9);
    expect(hz(0)).toBeCloseTo(BASE_HZ, 6);
    expect(hz(12)).toBeCloseTo(BASE_HZ * 2, 6);
    expect(hz(-36)).toBeCloseTo(65.406, 2);
  });
});

describe('MiniMax M4 — 数学工具', () => {
  it('弹簧收敛且过冲，单摆受驱后有界', () => {
    const s = new Spring(40, 4);
    let peak = 0;
    for (let i = 0; i < 300; i++) peak = Math.max(peak, s.update(1, DT));
    expect(peak).toBeGreaterThan(1.02); // 欠阻尼：过冲
    expect(Math.abs(s.x - 1)).toBeLessThan(0.01);
    const p = new Pendulum(0.1, 2);
    for (let i = 0; i < 600; i++) p.update(3 * Math.sin(i * 0.1), DT);
    expect(Math.abs(p.angle)).toBeLessThanOrEqual(1.35);
  });

  it('随机数可复现，噪声有界', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    for (let i = 0; i < 20; i++) expect(a()).toBe(b());
    for (let i = 0; i < 200; i++) {
      expect(fbm1(i * 0.37, 3)).toBeGreaterThanOrEqual(-1);
      expect(fbm1(i * 0.37, 3)).toBeLessThanOrEqual(1);
      expect(hash1(i)).toBeGreaterThanOrEqual(0);
      expect(hash1(i)).toBeLessThan(1);
    }
    expect(smoothstep(0, 1, 0.5)).toBeCloseTo(0.5, 6);
    expect(clamp(5, 0, 1)).toBe(1);
  });
});

describe('MiniMax M4 — 页面与登记', () => {
  const page = readFileSync(new URL('../src/pages/tools/qinride-minimax-m4.astro', import.meta.url), 'utf8');

  it('模型卡片已登记：MiniMax M4', () => {
    const card = MODEL_CARDS.find((m) => m.id === 'minimax-m4');
    expect(card).toBeTruthy();
    expect(card!.name).toBe('MiniMax M4');
    expect(card!.vendorMark).toBe('minimax');
    expect(card!.date).toBe('2026-12-06');
    expect(card!.href).toBe('/tools/qinride-minimax-m4/');
    expect(new Set(MODEL_CARDS.map((m) => m.id)).size).toBe(MODEL_CARDS.length);
  });

  it('选卡首页画得出 MiniMax 的厂商标', () => {
    const index = readFileSync(new URL('../src/pages/tools/qinride.astro', import.meta.url), 'utf8');
    expect(index).toContain("mark === 'minimax'");
  });

  it('展品关键词收录 MiniMax', () => {
    const tool = byKey('qinride');
    expect(tool).toBeTruthy();
    expect(tool!.keywords).toContain('MiniMax');
    expect(new Set(TOOLS.map((t) => t.key)).size).toBe(TOOLS.length);
  });

  it('页面自报家门，并备好投币 / 静音 / 画质 / 视角控件', () => {
    expect(page).toContain('MiniMax M4');
    for (const id of ['stage', 'btn-coin', 'btn-mute', 'btn-quality', 'view-hall', 'view-close', 'view-up']) {
      expect(page).toContain(id);
    }
    expect(page).toContain('ImmersiveSeo');
    expect(RUN_SECONDS).toBeGreaterThan(30);
    expect(Object.keys(VIEWS).sort()).toEqual(['close', 'hall', 'up']);
  });
});
