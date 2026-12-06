/**
 * 《始皇帝的摇摇车》MiniMax M4 版 — 全场尺寸与配色（单位：米 / 秒 / 弧度）
 *
 * 坐标约定：+y 向上，+z 朝向镜头（殿门方向），+x 向右。
 * 摇摇车与皇帝都挂在「摇弧圆心」pivot 上，绕 x 轴前仰后合。
 */

// ---------------------------------------------------------------------------
// 大殿
// ---------------------------------------------------------------------------
export const HALL = {
  halfX: 11.6, // 殿宽的一半
  backZ: -12.6,
  frontZ: 16,
  height: 8.3, // 平棊（天花）高度
  colX: 6.5, // 内柱列的 x
  colZ: [-8.6, -2.6, 3.4, 9.4] as readonly number[], // 四柱一列：柱间正中恰在御座之上
  colR: 0.5,
  colH: 6.6,
  daisTop: 0.48, // 台基顶面
} as const;

/** 三层台基（自下而上），hx/hz 为半宽 / 半深 */
export const DAIS_TIERS = [
  { y0: 0.0, y1: 0.16, hx: 5.0, hz: 3.4 },
  { y0: 0.16, y1: 0.32, hx: 4.6, hz: 3.0 },
  { y0: 0.32, y1: 0.48, hx: 4.2, hz: 2.6 },
] as const;

// ---------------------------------------------------------------------------
// 摇摇车（局部坐标：原点在台基顶面、车体正中）
// ---------------------------------------------------------------------------
export const RIDE = {
  /** 摇弧圆心高度：弧管最低点 = pivotY − arcR */
  pivotY: 1.3,
  arcR: 0.9,
  arcTube: 0.05,
  arcHalfAngle: 0.62, // 弧管张角的一半（rad）
  arcX: 0.4, // 两条摇弧的 x
  baseH: 0.3,
  baseW: 1.04,
  baseZ0: -0.98,
  baseZ1: 1.04,
  /** 羊身椭球 */
  bodyC: [0, 0.86, -0.06] as const,
  bodyR: [0.47, 0.37, 0.63] as const,
  /** 羊头（比身子低一截：始皇帝的胸口要露出来） */
  headC: [0, 1.19, 0.66] as const,
  headR: 0.29,
  /** 鞍座面 */
  seatY: 1.235,
  seatZ: -0.14,
  /** 扶手（皇帝握把的位置） */
  barY: 1.62,
  barZ: 0.28,
  barHalf: 0.23,
  /** 脚踏 */
  footY: 0.84,
  footZ: 0.44,
  footX: 0.44,
  /** 投币口（投币箱正面右侧） */
  coinSlot: [0.452, 0.335, 1.112] as const,
} as const;

/**
 * 整台车按这个比例缩小后摆进大殿——它本来就是给三岁孩子坐的，
 * 始皇帝坐在上面应当显得又高又大。皇帝自己不受这个比例影响。
 */
export const RIDE_SCALE = 0.7;

/** 摇摇车在台基上的落点 */
export const RIDE_ORIGIN: readonly [number, number, number] = [0, HALL.daisTop, 0.2];

// ---------------------------------------------------------------------------
// 皇帝（局部坐标：原点在髋部 / 鞍座面）
// ---------------------------------------------------------------------------
export const EMPEROR = {
  /** 髋部在摇摇车局部坐标里的位置 */
  hip: [0, 1.25, -0.14] as const,
  torsoLen: 0.56, // 髋 → 颈根
  shoulderY: 0.455,
  shoulderX: 0.235,
  shoulderZ: -0.01,
  neckY: 0.56,
  headC: [0, 0.135, 0.018] as const, // 头部中心（相对颈根）
  headR: [0.079, 0.116, 0.096] as const,
  upperArm: 0.3,
  foreArm: 0.27,
  /** 冕板 */
  boardLen: 0.34,
  boardWid: 0.2,
  boardTilt: 0.13, // 前低后高（rad）
  /** 旒：前后各十二串 */
  liuPerSide: 12,
  liuFront: 0.08, // 前旒长（垂到眉上，不遮眼）
  liuBack: 0.19,
  liuBeads: 7,
} as const;

// ---------------------------------------------------------------------------
// 配色
// ---------------------------------------------------------------------------
export const PAL = {
  // 秦宫：尚黑，朱漆点金
  lacquerBlack: '#17110f',
  lacquerRed: '#7c1f17',
  cinnabar: '#b3271b',
  gold: '#c99a3f',
  goldDeep: '#8a6524',
  bronze: '#5c6a52',
  bronzeWarm: '#7a6236',
  stone: '#4b4741',
  stoneDark: '#252220',
  plaster: '#6e2a22',
  // 冕服：玄衣纁裳
  xuan: '#141316', // 玄
  xun: '#8f1d1a', // 纁（浅绛）
  xunDeep: '#5e1110',
  jade: '#cfd8c0',
  jadeGreen: '#8fb79a',
  // 肤色
  skin: '#c89876',
  skinDeep: '#9c6846',
  hair: '#16110f',
  // 摇摇车塑料（发黄、发灰）
  plasticWhite: '#cfc8b4',
  plasticRed: '#c2372b',
  plasticYellow: '#e3b23c',
  plasticBlue: '#3f7fc4',
  plasticPink: '#e58a9a',
  // 雾与光
  fog: '#1d1519',
  hazeCool: '#6f86a8',
  warm: '#ffcf9a',
  cool: '#9fb8e6',
} as const;

/** 彩灯八色（劣质 LED，偏荧光） */
export const BULB_COLORS = [
  '#ff3b30',
  '#ffc21a',
  '#35e06a',
  '#19d3d3',
  '#3d7bff',
  '#ff7a1f',
  '#ff4fb0',
  '#fff3d6',
] as const;

/** 旒珠五玉：赤、白、苍、黄、玄 */
export const LIU_BEAD_COLORS = ['#c8402f', '#efe9dc', '#6fae9c', '#d9b24a', '#2a2a30'] as const;

// ---------------------------------------------------------------------------
// 镜头预设
// ---------------------------------------------------------------------------
export type ViewName = 'hall' | 'close' | 'up';
export interface ViewPreset {
  pos: readonly [number, number, number];
  target: readonly [number, number, number];
  fov: number;
}
export const VIEWS: Record<ViewName, ViewPreset> = {
  // 殿门中轴：孩子视点仰望
  hall: { pos: [0.5, 1.85, 6.9], target: [0, 1.45, 0.1], fov: 46 },
  // 近观：脸、冕旒与衣纹
  close: { pos: [0.8, 1.6, 2.65], target: [0.02, 1.78, 0.1], fov: 36 },
  // 仰望藻井
  up: { pos: [1.4, 0.75, 4.4], target: [0, 3.3, -0.4], fov: 58 },
};

/** 一枚币摇多久（秒）；之后慢慢停下，可以再投 */
export const RUN_SECONDS = 96;

/** 画质档位 */
export type Quality = 0 | 1 | 2;
export const QUALITY_LABELS = ['省电', '均衡', '精修'] as const;
