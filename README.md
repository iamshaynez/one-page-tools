# 玩具展馆 · one-page-tools

> 一个网页的玩具大集合。冷灰为纸，玄黑为墨，冷漆红点睛。

**31 个单页玩具，喜欢一件做一件，日积月累攒成这座展馆。**

静态站点（Astro 构建）· 零框架交互（原生 TypeScript）· 本地优先（数据不出浏览器）· PWA 可离线 · 无广告 · 无第三方追踪（仅自托管第一方访问统计）。

## 快速开始

```bash
npm ci
npm run dev       # 本地预览 http://localhost:4321
npm run build     # 构建到 dist/，可直接部署 Cloudflare Pages
npm test          # 235 个单元测试（游戏核心/工具核心纯函数）
```

部署：Cloudflare Pages 连接本仓库，构建命令 `npm run build`，输出目录 `dist`。旧版 URL（`/snake.html` 等）由 `public/_redirects` 301 到新路径。

## 馆藏清单

| 分类 | 玩具 |
|---|---|
| 经典玩具 | 浅草观音寺抽签 · 角色随机分配器 · MBTI 测试 · 九型人格快测 · 贪食蛇 · 扫雷 · Mermaid 图表 · 牌局计分板 · 字幕图片生成 · 周易铜钱卦 |
| 创作工坊 | 每日诗签 · 汉字时钟 · 竖排文字器 · 印章生成器 · 时间的尽头 · 聚会抽奖分组 · 玄墨番茄钟 · 百夫长 |
| 开发者工具 | JSON 工具台 · 正则测试器 · Cron 解释器 · 时间戳工具 · 密码与 UUID |
| 趣味游戏 | 2048 · 猜数字 1A2B · 今晚吃什么轮盘 · 白噪音小屋 · 五子棋 · 24 点扑克 · 宇宙漫游 · 森林之神 |

## 如何造一个新玩具（两件套）

1. `src/pages/tools/你的key.astro` — 用 `ToolShell` 包一层，写界面与交互
2. `src/data/tools.ts` — 注册表加一条记录（大厅/分类/Feel Lucky 自动生效）

如果玩具有核心逻辑（棋盘、计分、解析），抽成 `src/scripts/*-core.ts` 纯函数，并在 `tests/` 配单元测试。

## 设计宪章

| 角色 | 值 | 用途 |
|---|---|---|
| 冷灰 paper | `#f1f1ef` | 纸底 |
| 玄黑 ink | `#141210` | 主文字/收边 |
| 冷漆红 red | `#ce1432` | 点睛：主按钮、印章、当前项 |

标题 Noto Serif SC 衬线，正文 system-ui，代码 JetBrains Mono。深色模式自动跟随系统，可手动切换。

## 工程

- **测试**：`tests/` 覆盖贪食蛇（食物不落蛇身、撞尾判定）、扫雷（首击安全、chord、3BV）、计分（撤销重做、CSV）、Cron（解析/求值/人话）、2048（合并规则）、1A2B、五子棋 AI（必赢必堵）、JSON/YAML 互转、汉字时钟（亮灯连读即报时）、周易（卦序全表、变卦、爻题）、MBTI 快测（六十题结构、情境+词对混合、同分裁决 I/N/F/P、偏好四档、十六型全覆盖）、九型快测（每型四条、三中心分组、箭头双射、翼型环绕、并列裁决）、24 点（分数精确求解、算式解析校验）、时间的尽头（螺旋坠落重生、开普勒差速、时间膨胀、潮汐拉伸、熵死时刻表）、宇宙漫游（J2000 轨道根数求解、开普勒方程收敛、径向压缩律、真实半径比例、逆行自转）、百夫长（ID-1 规格、芯片版图与补光、藤蔓布局确定性与禁区规避、最短弧阻尼、取景距离、光扫路径、影棚预设）
- **CI**：GitHub Actions 跑测试 + 构建 + 广告代码扫描
- **素材管线**：`scripts/centurion-rectify.py` 把实拍照片透视校正成百夫长的正面贴图（1x / 2x / 4x），只在重新生成时用。加 `--superres` 会先用 Real-ESRGAN 放大 4 倍补细（官方模型，BSD-3；首次运行自动下载并校验），需要一套带 torch 的环境：

  ```sh
  uv venv /tmp/centurion-sr --python 3.13
  uv pip install --python /tmp/centurion-sr/bin/python torch spandrel opencv-python-headless pillow
  /tmp/centurion-sr/bin/python -I scripts/centurion-rectify.py <源图> src/assets --superres
  ```

  芯片不走贴图：`scripts/centurion-chip.py` 在校正图上量出模块轮廓和每条刻线，把 9 块触点与 3 个凸点的多边形写进 `src/scripts/centurion-chip-pads.ts`，场景据此建真几何（凹槽、凸起的触点、抛光倒角）。只需要 opencv-python 与 numpy：

  ```sh
  python3 -I scripts/centurion-chip.py src/assets/centurion-front-4x.webp src/scripts/centurion-chip-pads.ts   # 重新生成
  python3 -I scripts/centurion-chip.py src/assets/centurion-front-4x.webp --check                       # 只核对，不写文件
  ```

  `--check` 把每条刻线对照照片里的暗线打分，`--debug <目录>` 另存叠加图。
- **PWA**：`public/sw.js` 预缓存核心资源，页面 network-first，资产 cache-first

## License

MIT。签文与诗词为公有领域古籍内容；人格与九型快测的题库、图鉴皆为本仓库原创（四维类型学与九型结构均为公域理论）。
