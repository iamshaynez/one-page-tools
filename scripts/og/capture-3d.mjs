/**
 * OG 素材采集：用 Playwright 打开预览服务器上的沉浸/视觉展品页，
 * 等待 3D 场景渲染后截取真实画面，存到 scripts/og/captures/ 供海报合成。
 * 用法：node scripts/og/capture-3d.mjs [key ...]（不传参数 = 全部）
 */
import { mkdirSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// playwright 装在全局：ESM 不认 NODE_PATH，直接解析全局路径引入
const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  const globalRoot = execSync('npm root -g').toString().trim();
  ({ chromium } = require(join(globalRoot, 'playwright')));
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(ROOT, 'scripts', 'og', 'captures');
const BASE = 'http://localhost:4321';
mkdirSync(OUT, { recursive: true });

/** 每个展品的采集剧本：等待秒数 + 可选动作/元素选择器；shots = 额外多拍几个时刻便于挑选 */
const PLAYS = {
  endtime: { wait: 5, shots: [5, 12, 20] },       // 巨钟坍缩：早/中/后三帧挑一张
  cosmos: { wait: 6, shots: [6, 14] },            // 地球出发的驾驶视角
  centurion: { wait: 7, shots: [7] },             // 黑金卡影棚
  'forest-god': {                                 // 像素神域：收起档案浮层，只截世界画布
    wait: 8, shots: [8], el: '#world',
    before: async (page) => {
      const x = page.locator('#close-inspector').first();
      if (await x.isVisible().catch(() => false)) await x.click().catch(() => {});
    },
  },
  qinride: { wait: 3, shots: [3] },               // 模型选卡入口（本来的落地态）
  'qinride-glm-54': {                             // 大殿昏暗：投币让皇帝摇起来再拍
    wait: 6, shots: [14],
    before: async (page) => {
      const coin = page.getByText('投币', { exact: false }).first();
      if (await coin.isVisible().catch(() => false)) await coin.click().catch(() => {});
    },
  },
  'qinride-kimi-k31-pro': { wait: 8, shots: [8, 16] },
  'qinride-gemini-4-neon': { wait: 7, shots: [7, 14] },
  wordclock: { wait: 2, shots: [2], el: '#clock' }, // 汉字方阵卡片（真时间）
};

const keys = process.argv.slice(2);
const todo = keys.length ? Object.fromEntries(Object.entries(PLAYS).filter(([k]) => keys.includes(k))) : PLAYS;

const browser = await chromium.launch({
  args: ['--enable-unsafe-swiftshader', '--hide-scrollbars', '--mute-audio'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });

for (const [key, play] of Object.entries(todo)) {
  try {
    await page.goto(`${BASE}/tools/${key}/`, { waitUntil: 'load', timeout: 30000 });
    if (play.before) await play.before(page);
    await page.waitForTimeout(play.shots[0] * 1000);
    if (play.el) {
      // 只截场景本体元素，躲开 DOM 覆盖层
      const el = page.locator(play.el).first();
      await el.screenshot({ path: join(OUT, `${key}.png`), animations: 'disabled' }).catch(async () => {
        await page.screenshot({ path: join(OUT, `${key}.png`) });
      });
    } else {
      await page.screenshot({ path: join(OUT, `${key}.png`) });
    }
    for (const t of play.shots.slice(1)) {
      const dt = (t - play.shots[play.shots.indexOf(t) - 1] ?? t) * 1000;
      await page.waitForTimeout(Math.max(dt, 500));
      await page.screenshot({ path: join(OUT, `${key}-${t}s.png`) });
    }
    console.log(`ok  ${key}`);
  } catch (err) {
    console.error(`FAIL ${key}: ${err.message.split('\n')[0]}`);
  }
}
await browser.close();
