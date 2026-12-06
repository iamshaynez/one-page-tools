/**
 * 《始皇帝的摇摇车》MiniMax M4 版 — 皇帝的头颅
 *
 * 脸不是拿几何体拼的：整颗头是一张高细分曲面，
 * 在球面坐标 (a = 方位角, e = 仰角) 上用一组各向异性高斯
 * 「雕」出额、眉弓、眼窝、眼球隆起、鼻梁、鼻头、鼻翼、颧、人中、口裂、
 * 下唇、颏唇沟、下巴与太阳穴——同一组参数既驱动几何位移，
 * 也驱动贴图上五官的位置，所以画出来的眉毛眼睛和鼓起来的鼻子严丝合缝。
 *
 * a = 0、e = 0 是脸的正中（朝 +z）。a > 0 朝 +x（观者右手边）。
 */
import type { Vector3 } from 'three';
import { EMPEROR } from './config';
import { smoothstep } from './math';

export const FACE = {
  /** 眼心 */
  eyeA: 0.395,
  eyeE: 0.035,
  /** 眼裂半宽 / 半高（画眼用） */
  eyeHalfA: 0.165,
  eyeHalfE: 0.072,
  /** 眉：内端 / 外端 */
  browInA: 0.17,
  browInE: 0.165,
  browOutA: 0.66,
  browOutE: 0.265,
  noseTopE: 0.12,
  noseTipE: -0.285,
  noseHalfA: 0.1,
  mouthE: -0.5,
  mouthHalfA: 0.2,
  chinE: -0.84,
  earA: 1.5,
  earE: -0.02,
} as const;

/** 各向异性高斯 */
function g(a: number, e: number, a0: number, e0: number, sa: number, se: number): number {
  const da = (a - a0) / sa;
  const de = (e - e0) / se;
  return Math.exp(-(da * da + de * de));
}

/** 脸部径向位移（米） */
export function faceBump(a: number, e: number): number {
  const aa = Math.abs(a);
  let d = 0;
  // 额丘
  d += 0.004 * g(aa, e, 0, 0.52, 0.9, 0.32);
  // 眉弓
  d += 0.0068 * g(aa, e, 0.37, 0.2, 0.25, 0.075);
  // 眼窝
  d -= 0.0115 * g(aa, e, FACE.eyeA, FACE.eyeE, 0.21, 0.1);
  // 被眼睑包着的眼球
  d += 0.0048 * g(aa, e, FACE.eyeA, FACE.eyeE, 0.115, 0.052);
  // 鼻梁：沿仰角方向的轮廓 × 沿方位角方向的高斯，越往下越挺
  const prof = smoothstep(0.16, -0.26, e) * (1 - smoothstep(-0.27, -0.37, e));
  d += 0.0215 * prof * Math.exp(-((a / 0.078) ** 2)) * (0.5 + 0.5 * smoothstep(0.12, -0.24, e));
  // 鼻头
  d += 0.0072 * g(aa, e, 0, -0.288, 0.088, 0.062);
  // 鼻翼
  d += 0.0058 * g(aa, e, 0.108, -0.305, 0.052, 0.043);
  // 颧骨
  d += 0.0062 * g(aa, e, 0.63, -0.13, 0.25, 0.17);
  // 人中 / 上唇
  d += 0.005 * g(aa, e, 0, -0.435, 0.24, 0.07);
  // 口裂
  d -= 0.0046 * g(aa, e, 0, FACE.mouthE, 0.27, 0.022);
  // 下唇
  d += 0.0056 * g(aa, e, 0, -0.558, 0.18, 0.045);
  // 颏唇沟
  d -= 0.0042 * g(aa, e, 0, -0.665, 0.2, 0.05);
  // 下巴
  d += 0.0092 * g(aa, e, 0, FACE.chinE, 0.25, 0.14);
  // 太阳穴
  d -= 0.0036 * g(aa, e, 0.98, 0.22, 0.26, 0.2);
  // 咬肌
  d += 0.003 * g(aa, e, 1.05, -0.55, 0.3, 0.25);
  return d;
}

/** 头部曲面：给定 (a, e)，写出头部表面上的点（米，头心为原点） */
export function headSurface(a: number, e: number, out: Vector3): void {
  const ce = Math.cos(e);
  const dx = ce * Math.sin(a);
  const dy = Math.sin(e);
  const dz = ce * Math.cos(a);
  const rx = EMPEROR.headR[0];
  const ry = EMPEROR.headR[1];
  const rz = EMPEROR.headR[2];
  const r = 1 / Math.sqrt((dx / rx) ** 2 + (dy / ry) ** 2 + (dz / rz) ** 2);
  let x = dx * r;
  let y = dy * r;
  let z = dz * r;
  // 下颌收窄
  const jaw = smoothstep(-0.05, -1.3, e);
  x *= 1 - 0.34 * jaw;
  // 颏部略前伸
  if (z > 0) z += 0.03 * jaw * (1 - jaw);
  // 后脑勺略鼓、枕下内收
  if (z < 0) z *= 1 + 0.07 * smoothstep(0.05, 0.9, e) - 0.12 * smoothstep(-0.25, -1.2, e);
  // 颅顶略收（戴冕）
  y *= 1 - 0.05 * smoothstep(0.9, 1.5, e);
  const b = faceBump(a, e);
  out.set(x + dx * b, y + dy * b * 0.55, z + dz * b);
}

/** 头部网格的 UV：(a, e) → (u, v) */
export function headUV(a: number, e: number): [number, number] {
  return [a / (2 * Math.PI) + 0.5, 0.5 + e / Math.PI];
}
