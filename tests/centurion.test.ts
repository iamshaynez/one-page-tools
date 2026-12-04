import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  CARD, CHIP, LAYOUT, STUDIOS, STUDIO_ORDER, PITCH_LIMIT, SPEC_PANEL, TEXTURE_BASE_W, TEXTURE_TIERS,
  cardCssWidth, pickTextureTier, chipFootprint,
  mulberry32, generateBotany, leafTip, frontZones, backZones,
  wrapAngle, dampAngle, damp, clampPitch, fitDistance, flipTarget, sweepPath,
} from '../src/scripts/centurion-core';
import { TOOLS, byKey } from '../src/data/tools';

const inside = (x: number, y: number, z: { x0: number; y0: number; x1: number; y1: number }) => x >= z.x0 && x <= z.x1 && y >= z.y0 && y <= z.y1;

describe('《百夫长》核心 — 卡体规格与版面', () => {
  it('ISO/IEC 7810 ID-1：85.60 × 53.98 mm，倒角小于厚度的一半', () => {
    expect(CARD.w).toBe(85.6);
    expect(CARD.h).toBe(53.98);
    expect(CARD.bevel * 2).toBeLessThan(CARD.t);
    expect(CARD.r).toBeGreaterThan(CARD.bevel);
  });

  it('芯片与各版面元素都落在卡内，且互不压叠', () => {
    expect(CHIP.x).toBeGreaterThan(0);
    expect(CHIP.x + CHIP.w).toBeLessThan(CARD.w);
    expect(CHIP.y + CHIP.h).toBeLessThan(CARD.h);
    for (const key of ['portrait', 'ribbon', 'wordmark'] as const) {
      const el = LAYOUT[key];
      expect(el.cx).toBeGreaterThan(0);
      expect(el.cx).toBeLessThan(CARD.w);
      expect(el.cy).toBeGreaterThan(0);
      expect(el.cy).toBeLessThan(CARD.h);
    }
    const p = LAYOUT.portrait, chipRight = CHIP.x + CHIP.w;
    expect(p.cx - p.rx).toBeGreaterThan(chipRight);
    expect(LAYOUT.ribbon.cx - LAYOUT.ribbon.w / 2).toBeGreaterThan(p.cx + p.rx);
  });

  it('3D 芯片盖得住照片里的芯片：四周各外扩 pad（不小于斜视视差），且不越出卡面', () => {
    const fp = chipFootprint();
    expect(CHIP.pad).toBeGreaterThanOrEqual(0.18);
    expect(fp.w - CHIP.w).toBeCloseTo(2 * CHIP.pad, 10);
    expect(fp.h - CHIP.h).toBeCloseTo(2 * CHIP.pad, 10);
    const cx = fp.cx + CARD.w / 2, cy = CARD.h / 2 - fp.cy;   // 换回左上角原点
    expect(cx).toBeCloseTo(CHIP.x + CHIP.w / 2, 10);
    expect(cy).toBeCloseTo(CHIP.y + CHIP.h / 2, 10);
    expect(cx - fp.w / 2).toBeGreaterThan(0);
    expect(cx + fp.w / 2).toBeLessThan(CARD.w);
    expect(cy - fp.h / 2).toBeGreaterThan(0);
    expect(cy + fp.h / 2).toBeLessThan(CARD.h);
  });

  it('注册表里有这件展品，且带 FAQ', () => {
    const tool = byKey('centurion');
    expect(tool?.name).toBe('百夫长');
    expect(tool?.category).toBe('create');
    expect(tool?.seo?.faq?.length).toBeGreaterThanOrEqual(3);
    expect(new Set(TOOLS.map(t => t.key)).size).toBe(TOOLS.length);
  });
});

describe('《百夫长》核心 — 种子随机与藤蔓布局', () => {
  it('mulberry32：同种子同序列，值域 [0,1)，异种子异序列', () => {
    const a = mulberry32(42), b = mulberry32(42), c = mulberry32(43);
    const sa = Array.from({ length: 8 }, () => a());
    const sb = Array.from({ length: 8 }, () => b());
    const sc = Array.from({ length: 8 }, () => c());
    expect(sa).toEqual(sb);
    expect(sa).not.toEqual(sc);
    for (const v of sa) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1); }
  });

  it('正面藤蔓：确定性、数量充足、分层有序', () => {
    const a = generateBotany(20240607, 'front'), b = generateBotany(20240607, 'front');
    expect(a.leaves).toHaveLength(b.leaves.length);
    expect(a.leaves[0]).toEqual(b.leaves[0]);
    expect(a.leaves.length).toBeGreaterThan(250);
    for (let i = 1; i < a.leaves.length; i++) expect(a.leaves[i].layer).toBeGreaterThanOrEqual(a.leaves[i - 1].layer);
    expect(a.flowers.map(f => f.kind).sort()).toEqual(['blue', 'blue', 'rose', 'yellow']);
  });

  it('叶子避开芯片、肖像、字标与绶带：叶基与叶尖都不入禁区', () => {
    const zones = frontZones();
    const { leaves } = generateBotany(20240607, 'front');
    for (const leaf of leaves) {
      const tip = leafTip(leaf);
      for (const z of zones) {
        expect(inside(leaf.x, leaf.y, z)).toBe(false);
        expect(inside(tip.x, tip.y, z)).toBe(false);
      }
      expect(leaf.length).toBeGreaterThan(2);
      expect(leaf.width).toBeGreaterThan(0);
    }
  });

  it('换个种子也不压禁区；叶尖不出卡面', () => {
    for (const seed of [1, 7, 99, 123456]) {
      const zones = frontZones();
      for (const leaf of generateBotany(seed, 'front').leaves) {
        const tip = leafTip(leaf);
        for (const z of zones) expect(inside(leaf.x, leaf.y, z) || inside(tip.x, tip.y, z)).toBe(false);
        expect(tip.x).toBeGreaterThanOrEqual(-1.5);
        expect(tip.x).toBeLessThanOrEqual(CARD.w + 1.5);
        expect(tip.y).toBeGreaterThanOrEqual(-1.5);
        expect(tip.y).toBeLessThanOrEqual(CARD.h + 1.5);
      }
    }
  });

  it('茎总是从叶簇连到某片叶子的叶基', () => {
    const { leaves, vines } = generateBotany(20240607, 'front');
    const bases = new Set(leaves.map(l => `${l.x.toFixed(6)},${l.y.toFixed(6)}`));
    expect(vines.length).toBeGreaterThan(0);
    for (const v of vines) {
      expect(bases.has(`${v.bx.toFixed(6)},${v.by.toFixed(6)}`)).toBe(true);
      expect(v.width).toBeGreaterThan(0);
    }
  });

  it('背面藤蔓更疏，避开磁条、条款区、签名条与 CVV', () => {
    const zones = backZones();
    for (const seed of [19840229, 5, 77]) {
      const { leaves } = generateBotany(seed, 'back');
      expect(leaves.length).toBeGreaterThan(40);
      expect(leaves.length).toBeLessThan(220);
      for (const leaf of leaves) {
        const tip = leafTip(leaf);
        for (const z of zones) expect(inside(leaf.x, leaf.y, z) || inside(tip.x, tip.y, z)).toBe(false);
      }
    }
  });
});

describe('《百夫长》核心 — 相机与运动', () => {
  it('wrapAngle 把角度折回 (−π, π]', () => {
    expect(wrapAngle(0)).toBeCloseTo(0, 10);
    expect(wrapAngle(Math.PI + 0.2)).toBeCloseTo(-Math.PI + 0.2, 10);
    expect(wrapAngle(-Math.PI - 0.2)).toBeCloseTo(Math.PI - 0.2, 10);
    expect(wrapAngle(7 * Math.PI)).toBeCloseTo(Math.PI, 10);
  });

  it('dampAngle 沿最短弧收敛且帧率无关', () => {
    let a = 3.0;
    const target = -3.0; // 只差 0.28 弧度，不该绕远路
    let maxStep = 0, prev = a;
    for (let i = 0; i < 120; i++) { a = dampAngle(a, target, 10, 1 / 120); maxStep = Math.max(maxStep, Math.abs(a - prev)); prev = a; }
    expect(Math.abs(wrapAngle(a - target))).toBeLessThan(0.01);   // 朝向一致（存量角度不回绕，走的是短弧）
    expect(maxStep).toBeLessThan(0.05);                            // 首步最大，也远小于整圈
    const one = dampAngle(0, 1, 5, 0.1);
    const steps = (() => { let v = 0; for (let i = 0; i < 10; i++) v = dampAngle(v, 1, 5, 0.01); return v; })();
    expect(one).toBeCloseTo(steps, 6);
    expect(damp(0, 10, 5, 0)).toBe(0);
  });

  it('俯仰被夹在 ±PITCH_LIMIT 内；翻面加半圈', () => {
    expect(clampPitch(99)).toBe(PITCH_LIMIT);
    expect(clampPitch(-99)).toBe(-PITCH_LIMIT);
    expect(clampPitch(0.3)).toBe(0.3);
    expect(flipTarget(0.4) - 0.4).toBeCloseTo(Math.PI, 10);
  });

  it('取景距离：竖屏退得更远，横屏更近，且有限为正', () => {
    const wide = fitDistance(16 / 9), tall = fitDistance(9 / 16), square = fitDistance(1);
    expect(tall).toBeGreaterThan(square);
    expect(square).toBeGreaterThanOrEqual(wide);
    for (const d of [wide, tall, square]) { expect(d).toBeGreaterThan(0); expect(Number.isFinite(d)).toBe(true); }
  });

  it('窄屏取景：横向也要放得下整张卡（扣掉面板后按比例缩放，结论不变）', () => {
    const t = Math.tan((26 * Math.PI) / 360);
    // 竖屏由横向决定距离：画面在卡平面上的宽度 = 2·d·t·aspect ≥ 卡宽
    const d = fitDistance(9 / 19.5);
    expect(2 * d * t * (9 / 19.5)).toBeGreaterThanOrEqual(CARD.w / 10);
    // 让开面板：1024 宽扣掉面板后横向成了瓶颈，要比不让位退得更远
    expect(fitDistance((1024 - SPEC_PANEL.inset) / 768)).toBeGreaterThan(fitDistance(1024 / 768));
    // 面板尺寸：比样式里的 212px 宽 + 26px 右边距还多出留白；断点为正
    expect(SPEC_PANEL.inset).toBeGreaterThan(212 + 26);
    expect(SPEC_PANEL.breakpoint).toBeGreaterThan(0);
    // 页面样式是纯 CSS、不插值：隐藏面板的媒体查询必须与常量逐字一致
    const page = readFileSync(new URL('../src/pages/tools/centurion.astro', import.meta.url), 'utf8');
    expect(page).toContain(`@media (max-width: ${SPEC_PANEL.breakpoint}px) { .ct-spec { display: none; } }`);
    expect(page).toContain('SPEC_PANEL.breakpoint + 1');
  });

  it('正面贴图选档：按卡在画布上的设备像素数取略大一档——手机 1x、1080p/带鱼屏 2x、Retina 4x', () => {
    // 3440×1440 普通像素密度：竖直方向定大小，卡约 1350 CSS px 宽 → 2x
    const wide = cardCssWidth(3440, 1300);
    expect(wide).toBeGreaterThan(1300);
    expect(wide).toBeLessThan(1400);
    expect(pickTextureTier(wide, 1)).toBe(2);
    // 1440×900 Retina（右侧有面板）：卡约 933 CSS px × 2 → 4x
    expect(pickTextureTier(cardCssWidth(1440, 900, SPEC_PANEL.inset), 2)).toBe(4);
    // 手机 390×844，渲染器像素比上限 1.5：横向是瓶颈，卡占满宽度 → 1x
    const phone = cardCssWidth(390, 844);
    expect(phone).toBeLessThanOrEqual(390.5);
    expect(pickTextureTier(phone, 1.5)).toBe(1);
    // 让开面板：横向成为瓶颈时卡才会缩小
    expect(cardCssWidth(1024, 768, SPEC_PANEL.inset)).toBeLessThan(cardCssWidth(1024, 768));
    // 档位单调，且不超过 4x；刚好够用时取恰好的一档
    expect(pickTextureTier(100, 1)).toBe(1);
    expect(pickTextureTier(1e6, 8)).toBe(4);
    for (const tier of TEXTURE_TIERS) expect(pickTextureTier((TEXTURE_BASE_W * tier) / 1.25, 1)).toBe(tier);
    expect(TEXTURE_TIERS).toEqual([1, 2, 4]);
  });

  it('光扫路径：贴着地面从左经正前方绕到右，全程在卡的前半圈，中段最亮', () => {
    expect(sweepPath(0).x).toBeCloseTo(-10, 1);
    expect(sweepPath(1).x).toBeCloseTo(10, 1);
    expect(sweepPath(0.5).x).toBeCloseTo(0, 6);
    expect(sweepPath(0.5).z).toBeCloseTo(10, 6);
    for (const t of [0, 0.3, 0.7, 1]) expect(sweepPath(t).z).toBeGreaterThan(0);
    expect(sweepPath(0).k).toBe(0);
    expect(sweepPath(1).k).toBeCloseTo(0, 10);
    expect(sweepPath(0.5).k).toBeCloseTo(1, 10);
    expect(sweepPath(0.25).x).toBeLessThan(sweepPath(0.75).x);
  });
});

describe('《百夫长》核心 — 影棚预设', () => {
  it('三套影棚：键名、顺序与面板参数都健全', () => {
    expect(STUDIO_ORDER.map(k => STUDIOS[k].key)).toEqual([...STUDIO_ORDER]);
    for (const key of STUDIO_ORDER) {
      const s = STUDIOS[key];
      expect(s.panels.length).toBeGreaterThanOrEqual(4);
      for (const p of s.panels) {
        expect(p.pos).toHaveLength(3);
        expect(p.size[0]).toBeGreaterThan(0);
        expect(p.size[1]).toBeGreaterThan(0);
        expect(p.power).toBeGreaterThan(0);
      }
      for (const p of s.panels) {
        expect(p.soft ?? 0).toBeGreaterThanOrEqual(0);
        expect(p.soft ?? 0).toBeLessThanOrEqual(1);
      }
      // 每个影棚都有一块地面反光板：默认机位，金芯片照见的就是它
      expect(s.panels.some((p) => p.pos[1] < 0)).toBe(true);
      expect(s.keyLight.power).toBeGreaterThan(0);
      expect(s.rim.power).toBeGreaterThan(0);
      expect(s.exposure).toBeGreaterThan(0);
      expect(s.sky).toHaveLength(3);
    }
    expect(new Set(STUDIO_ORDER.map(k => STUDIOS[k].label)).size).toBe(3);
  });
});
