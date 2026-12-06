/**
 * 《始皇帝的摇摇车》核心 — 纯逻辑与规格，不碰 DOM。
 *
 * 摇摇车不是钟摆：马达推着它在弹簧与配重间走出带谐波的弧线，
 * rockState() 用三层正弦谐波叠出这条非线性曲线，并给出解析的
 * 角速度 / 角加速度——秦始皇的身体、冕旒、玉佩全靠它们做迟滞摆动。
 * 彩灯有四种走灯花样，八音盒旋律是《两只老虎》，全部在这里定义。
 */

/** 规格面板：桌面端右侧档案栏（断点须与 qinride.astro 的 CSS 一致，有测试盯着） */
export const SPEC_PANEL = { breakpoint: 960, inset: 232 };

// ---------------------------------------------------------------------------
// 摇摇车规格（米）。pivot 是摇弧圆心：弧最低点必须落在台面之上
// ---------------------------------------------------------------------------
export const RIDE = {
  pivotY: 0.72,        // 摇弧圆心距台面（弧最低点 = pivotY − R − tube ≈ 0.028，恰好擦到台面）
  rockerR: 0.64,       // 摇弧半径
  rockerTube: 0.052,   // 摇弧管径
  railGap: 0.30,       // 两条摇弧的间距（±x）
  arc: 2.05,           // 摇弧张角
  bodyY: 0.94,         // 羊身椭球中心高度
  bodyR: [0.54, 0.46, 0.68] as const, // 羊身椭球半径 x/y/z
  headY: 1.46,         // 羊头中心高度
  headR: 0.31,
  seatY: 1.4,          // 鞍座面高度
  consoleZ: 0.52,      // 仪表台前伸
} as const;

/** 待机 / 投币运行两档的摇动参数；场景里在两档之间连续插值 */
export const ROCK = {
  idleAmp: 0.085, idleOmega: 1.55,
  runAmp: 0.36, runOmega: 3.25,
  /** 谐波成分：基频 + 两次泛音，让弧线有「马达推背」的钝感 */
  harmonics: [
    { k: 1.0, a: 1.0, ph: 0 },
    { k: 2.03, a: 0.24, ph: 1.2 },
    { k: 3.17, a: 0.1, ph: 0.4 },
  ] as const,
} as const;

export interface RockState {
  /** 摇弧角（rad） */
  theta: number;
  /** 角速度（rad/s） */
  omega: number;
  /** 角加速度（rad/s²）——冕旒与玉佩的甩动由它驱动 */
  alpha: number;
  /** 车身小幅颠簸（m） */
  bounce: number;
  /** 轻微偏航（rad） */
  yaw: number;
}

/** 三层谐波叠出的摇动曲线：给定振幅/频率/包络，返回角度与解析导数 */
export function rockState(t: number, amp: number, omega: number, env: number): RockState {
  let s = 0, ds = 0, dds = 0;
  const w = omega * t;
  for (const h of ROCK.harmonics) {
    const ph = h.k * w + h.ph;
    s += h.a * Math.sin(ph);
    ds += h.a * h.k * Math.cos(ph);
    dds -= h.a * h.k * h.k * Math.sin(ph);
  }
  return {
    theta: amp * env * s,
    omega: amp * env * omega * ds,
    alpha: amp * env * omega * omega * dds,
    bounce: env * (0.011 * Math.sin(2 * w + 0.6) + 0.005 * Math.sin(5 * w)),
    yaw: env * 0.018 * Math.sin(0.53 * w + 0.8),
  };
}

// ---------------------------------------------------------------------------
// 临界阻尼以下的弹簧：冕旒、玉佩、袖子、躯干的迟滞全靠它
// ---------------------------------------------------------------------------
export class DampedSpring {
  v = 0;
  constructor(readonly k: number, readonly d: number, public x: number = 0) {}
  /** 半隐式欧拉一步；v 加了硬上限，帧尖峰也不会把旒珠甩飞 */
  update(target: number, dt: number): number {
    const step = Math.min(dt, 1 / 30);
    this.v += (this.k * (target - this.x) - this.d * this.v) * step;
    if (this.v > 60) this.v = 60;
    else if (this.v < -60) this.v = -60;
    this.x += this.v * step;
    return this.x;
  }
  snap(v: number): void { this.x = v; this.v = 0; }
}

// ---------------------------------------------------------------------------
// 彩灯
// ---------------------------------------------------------------------------
export const LED_PALETTE = [
  '#ff4a3d', '#ffc93c', '#43d97b', '#25c8c0', '#3f7dff', '#ff8a2a', '#ff4fa3', '#f6f2e7',
] as const;

export const LED_MODES = ['chase', 'beat', 'twinkle', 'wave'] as const;
export type LedMode = (typeof LED_MODES)[number];

const fract = (x: number) => x - Math.floor(x);
const hash = (n: number) => fract(Math.sin(n * 127.1 + 311.7) * 43758.5453);

/**
 * 第 index 颗灯在 mode 下的亮度（0–1）。
 * phase 是走灯相位（0–1 循环，八音盒播放时锁到节拍上）。
 */
export function ledIntensity(mode: LedMode, phase: number, index: number, count: number, time: number): number {
  switch (mode) {
    case 'chase': {
      const pos = fract(phase) * count;
      let d = ((index - pos) % count + count) % count;
      d = Math.min(d, count - d);
      return Math.max(0, 1 - d * 1.15);
    }
    case 'beat': {
      const pulse = phase < 0.16 ? Math.pow(1 - phase / 0.16, 1.7) : 0;
      return 0.1 + 0.9 * pulse;
    }
    case 'twinkle': {
      const step = Math.floor(time * 3.1);
      const on = hash(index * 7.13 + step * 3.77) > 0.52;
      return on ? 0.6 + 0.4 * hash(step * 1.7 + index) : 0.05;
    }
    case 'wave': {
      const s = Math.sin(fract(phase) * Math.PI * 4 + index * 1.05);
      return 0.15 + 0.85 * Math.pow(Math.max(0, s), 1.6);
    }
  }
}

/** 彩灯花样每 7 秒轮换一次 */
export function ledModeAt(elapsed: number): LedMode {
  return LED_MODES[Math.floor(elapsed / 7) % LED_MODES.length];
}

// ---------------------------------------------------------------------------
// 八音盒旋律 —《两只老虎》，s 为半音（-100 表示休止），d 为八分音符数
// ---------------------------------------------------------------------------
export interface Note { s: number; d: number }

export const MELODY: Note[] = [
  { s: 0, d: 1 }, { s: 2, d: 1 }, { s: 4, d: 1 }, { s: 0, d: 1 },
  { s: 0, d: 1 }, { s: 2, d: 1 }, { s: 4, d: 1 }, { s: 0, d: 1 },
  { s: 4, d: 1 }, { s: 5, d: 1 }, { s: 7, d: 2 },
  { s: 4, d: 1 }, { s: 5, d: 1 }, { s: 7, d: 2 },
  { s: 7, d: 1 }, { s: 9, d: 1 }, { s: 7, d: 1 }, { s: 5, d: 1 }, { s: 4, d: 2 }, { s: 0, d: 2 },
  { s: 7, d: 1 }, { s: 9, d: 1 }, { s: 7, d: 1 }, { s: 5, d: 1 }, { s: 4, d: 2 }, { s: 0, d: 2 },
  { s: 2, d: 1 }, { s: -5, d: 1 }, { s: 0, d: 2 },
  { s: 2, d: 1 }, { s: -5, d: 1 }, { s: 0, d: 2 },
];

export const MELODY_EIGHTHS = MELODY.reduce((sum, n) => sum + n.d, 0);
/** 八音盒基准：C5，一拍走两个八分音符（投机取巧的儿童机速度） */
export const MUSIC_BASE_HZ = 523.25;
export const MUSIC_EIGHTH = 0.21;

export function noteFreq(s: number): number {
  return MUSIC_BASE_HZ * Math.pow(2, s / 12);
}

// ---------------------------------------------------------------------------
// 旌旗与大殿
// ---------------------------------------------------------------------------
export const BANNERS = ['受命于天', '既寿永昌'] as const;

/** 投币一次摇多久（秒） */
export const RUN_SECONDS = 48;

/** 精修留影时的像素比上限（相当于一次离线超分） */
export const PHOTO_PIXEL_RATIO = 2.5;

// ---------------------------------------------------------------------------
// 模型能力测试：每个版本由一个模型独立生成，这里登记已上线的模型卡片
// ---------------------------------------------------------------------------
export interface ModelCard {
  /** URL hash 标识（#m=id）；独立页面版本可用作稳定标识 */
  id: string;
  /** 模型名 */
  name: string;
  /** 厂商显示名 */
  vendor: string;
  /** 厂商标记，页面据此绘制 Logo */
  vendorMark: string;
  /** 测试上线日期 YYYY-MM-DD */
  date: string;
  /** 独立版本的可选页面地址；留空则沿用原页内 hash 场景 */
  href?: string;
}

export const MODEL_CARDS: ModelCard[] = [
  { id: 'glm53f', name: 'GLM-5.3-Flash', vendor: 'Z.ai · 智谱', vendorMark: 'zai', date: '2026-12-04' },
  { id: 'kimi-k31-pro', name: 'Kimi K3.1 Pro', vendor: 'Moonshot AI · 月之暗面', vendorMark: 'moonshot', date: '2026-12-04', href: '/tools/qinride-kimi-k31-pro/' },
  { id: 'glm-54', name: 'GLM-5.4', vendor: 'Z.ai · 智谱', vendorMark: 'zai', date: '2026-12-04', href: '/tools/qinride-glm-54/' },
  { id: 'gemini-4-neon', name: 'Gemini 4 Neon', vendor: 'Google · DeepMind', vendorMark: 'google', date: '2026-12-05', href: '/tools/qinride-gemini-4-neon/' },
  { id: 'qwen4-35b-a3b', name: 'Qwen4-35B-A3B', vendor: 'Alibaba · 阿里', vendorMark: 'qwen', date: '2026-12-05', href: '/tools/qinride-qwen4-35b-a3b/' },
  { id: 'deepseek-41-flash-1017', name: 'DeepSeek-4.1-Flash-1017', vendor: 'DeepSeek · 深度求索', vendorMark: 'deepseek', date: '2026-12-05', href: '/tools/qinride-deepseek-41-flash-1017/' },
  { id: 'minimax-m4', name: 'MiniMax M4', vendor: 'MiniMax · 稀宇科技', vendorMark: 'minimax', date: '2026-12-06', href: '/tools/qinride-minimax-m4/' },
  { id: 'inkling-2-mini', name: 'Inkling-2-mini', vendor: 'Thinking Machines', vendorMark: 'inkling', date: '2026-12-06', href: '/tools/qinride-inkling-2-mini/' },
  { id: 'qwen4-35b-a3b-3bit', name: 'Qwen4-35b-a3b-3bit MacOS 本地', vendor: 'Alibaba · 阿里', vendorMark: 'qwen', date: '2026-12-06', href: '/tools/qinride-qwen4-35b-a3b-3bit/' },
];
