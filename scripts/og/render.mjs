/**
 * OG 海报渲染：把 src/data/tools.ts 注入 poster.html，逐张截成 public/og/{key}.png。
 * 用法：node scripts/og/render.mjs [key ...]（不传 = 全部）
 * 前置：先跑 capture-3d.mjs 生成真截图（scripts/og/captures/）。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  const globalRoot = execSync('npm root -g').toString().trim();
  ({ chromium } = require(join(globalRoot, 'playwright')));
}

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const { TOOLS, CATEGORIES } = await import(join(ROOT, 'src', 'data', 'tools.ts'));

// 不在注册表里的三张：馆藏总览 + 两个摇摇车盲测版本页
const EXTRA = [
  {
    key: 'qinride-glm-54', name: '摇摇车 · GLM-5.4', icon: '辇', category: 'create', since: '2026-12',
    desc: '同一段生成提示词，交给 GLM-5.4 独立完成：秦始皇坐上喜羊羊摇摇车，在秦式大殿里前仰后合，几何贴图全程序化。',
  },
  {
    key: 'qinride-kimi-k31-pro', name: '摇摇车 · Kimi K3.1 Pro', icon: '辇', category: 'create', since: '2026-12',
    desc: 'Kimi K3.1 Pro 独立生成：秦始皇身着冕服，在秦宫高台乘做旧喜羊羊摇摇车，全程序 Three.js 建模。',
  },
  {
    key: 'qinride-gemini-4-neon', name: '摇摇车 · Gemini 4 Neon', icon: '辇', category: 'create', since: '2026-12',
    desc: 'Gemini 4 Neon 独立生成：高精度雕塑秦始皇身着十二旒玄金冕服，乘做旧劣质塑料喜羊羊摇摇车在秦宫大殿前仰后合，中式梦核光影。',
  },
  { key: 'site', name: '玩具展馆', icon: '玩' },
];

const keys = process.argv.slice(2);
const all = [...TOOLS, ...EXTRA].filter((t) => !keys.length || keys.includes(t.key));

const data = all.map((t) => ({
  key: t.key,
  name: t.name,
  icon: t.icon,
  category: t.category,
  since: t.since,
  desc: t.desc,
  ...(t.key === 'site'
    ? { count: TOOLS.length, icons: TOOLS.map((x) => x.icon) }
    : {}),
}));

// 注入数据另存 .gen.html（poster.html 本身不带数据，保持母版干净）
const tplHtml = readFileSync(join(HERE, 'poster.html'), 'utf8');
const genHtml = tplHtml.replace(
  '<script type="module">',
  `<script>window.__DATA__=${JSON.stringify(data)};</script>\n<script type="module">`,
);
const genPath = join(HERE, '.gen.html');
writeFileSync(genPath, genHtml);

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--hide-scrollbars'] });
const page = await browser.newPage({ viewport: { width: 1240, height: 1400 } });
await page.goto(`file://${genPath}`, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
await page.waitForFunction(() => window.__POSTERS_READY__ === true);
await page.waitForFunction(() => [...document.images].every((i) => i.complete));

const outDir = join(ROOT, 'public', 'og');
for (const t of data) {
  const poster = page.locator(`[data-poster="${t.key}"]`);
  const missing = await poster.evaluate((el) => !el.querySelector('.motif > *:not(.motif--shot)') && !el.querySelector('img'));
  if (missing) console.warn(`WARN ${t.key}: 无展品画面（缺 template 或截图）`);
  await poster.screenshot({ path: join(outDir, `${t.key}.png`) });
  console.log(`ok  ${t.key}.png`);
}
await browser.close();
console.log(`\n${data.length} 张 → public/og/`);
