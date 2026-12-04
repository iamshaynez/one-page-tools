import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  DampedSpring, LED_MODES, LED_PALETTE, MELODY, MELODY_EIGHTHS, MODEL_CARDS, MUSIC_BASE_HZ, ROCK, RIDE, SPEC_PANEL,
  ledIntensity, ledModeAt, noteFreq, rockState,
} from '../src/scripts/qinride-core';
import { TOOLS, byKey } from '../src/data/tools';

describe('《始皇帝的摇摇车》核心 — 摇动运动学', () => {
  it('摇弧最低点擦在台面之上（pivotY − R − tube > 0）', () => {
    expect(RIDE.pivotY - RIDE.rockerR - RIDE.rockerTube).toBeGreaterThan(0);
  });

  it('三层谐波的角度有界、足够连续（不会瞬移）', () => {
    let prev = 0;
    for (let t = 0; t < 40; t += 1 / 240) {
      const s = rockState(t, ROCK.runAmp, ROCK.runOmega, 1);
      expect(Math.abs(s.theta)).toBeLessThanOrEqual(ROCK.runAmp * 1.5);
      expect(Math.abs(s.theta - prev)).toBeLessThan(0.2);
      prev = s.theta;
      expect(Math.abs(s.bounce)).toBeLessThan(0.03);
      expect(Math.abs(s.yaw)).toBeLessThan(0.05);
    }
  });

  it('弹簧收敛到目标且稳态速度归零（冕旒不许永动）', () => {
    const sp = new DampedSpring(60, 8.5, 0);
    for (let i = 0; i < 400; i++) sp.update(1, 1 / 60);
    expect(Math.abs(sp.x - 1)).toBeLessThan(0.01);
    expect(Math.abs(sp.v)).toBeLessThan(0.1);
  });

  it('弹簧速度硬顶存在，帧尖峰不会把旒珠甩飞', () => {
    const sp = new DampedSpring(400, 2, 0);
    sp.update(-50, 1 / 30);
    expect(Math.abs(sp.v)).toBeLessThanOrEqual(60.0001);
  });
});

describe('彩灯与八音盒', () => {
  it('四种花样的亮度都落在 0..1', () => {
    for (const mode of LED_MODES) {
      for (let p = 0; p <= 1; p += 0.05) {
        for (let i = 0; i < 18; i += 5) {
          const v = ledIntensity(mode, p, i, 18, 12.3);
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1.0000001);
        }
      }
    }
  });

  it('花样按 7 秒轮换且始终落回花样表', () => {
    for (let t = 0; t < 60; t += 1.3) expect(LED_MODES).toContain(ledModeAt(t));
  });

  it('彩灯八色调色板没有重复', () => {
    expect(new Set(LED_PALETTE).size).toBe(LED_PALETTE.length);
  });

  it('《两只老虎》音符都在音域内、时值合法，C5 基准正确', () => {
    expect(MELODY.length).toBeGreaterThan(20);
    for (const n of MELODY) {
      if (n.s !== -100) {
        expect(n.s).toBeGreaterThanOrEqual(-5);
        expect(n.s).toBeLessThanOrEqual(14);
      }
      expect(n.d).toBeGreaterThanOrEqual(1);
      expect(n.d).toBeLessThanOrEqual(2);
    }
    expect(MELODY_EIGHTHS).toBe(MELODY.reduce((sum, n) => sum + n.d, 0));
    expect(noteFreq(0)).toBeCloseTo(MUSIC_BASE_HZ, 6);
    expect(noteFreq(12)).toBeCloseTo(MUSIC_BASE_HZ * 2, 6);
  });
});

describe('模型能力测试 — 模型卡片', () => {
  it('至少登记了一张模型卡片，且 id 唯一、日期格式合法', () => {
    expect(MODEL_CARDS.length).toBeGreaterThanOrEqual(1);
    expect(new Set(MODEL_CARDS.map((m) => m.id)).size).toBe(MODEL_CARDS.length);
    for (const m of MODEL_CARDS) {
      expect(m.id).toMatch(/^[\w-]+$/);
      expect(m.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(m.vendor.length).toBeGreaterThan(0);
    }
  });
});

describe('展品注册与页面', () => {
  it('注册表收录 qinride，页面名即「模型能力测试」', () => {
    const tool = byKey('qinride');
    expect(tool).toBeTruthy();
    expect(tool!.icon).toBe('辇');
    expect(tool!.seo?.faq?.length).toBeGreaterThanOrEqual(3);
    expect(tool!.seo?.title).toContain('模型能力测试');
  });

  it('页面文件存在：断点与 SPEC_PANEL 一致，选卡入口与投币按钮就位', () => {
    const page = readFileSync(new URL('../src/pages/tools/qinride.astro', import.meta.url), 'utf8');
    expect(page).toContain(`max-width: ${SPEC_PANEL.breakpoint}px`);
    expect(page).toContain('btn-coin');
    expect(page).toContain('model-select');
    expect(page).toContain('qr-card');
    expect(page).toContain('spec-model');
  });

  it('全表 key 唯一', () => {
    expect(new Set(TOOLS.map((t) => t.key)).size).toBe(TOOLS.length);
  });
});
