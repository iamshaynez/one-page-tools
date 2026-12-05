import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  DampedSpring,
  TasselPendulumBank,
  computeRideKinematics,
  solveTwoBoneIK,
} from '../src/features/qinride-gemini4-neon/kinematics';
import { MODEL_CARDS } from '../src/scripts/qinride-core';

describe('Gemini 4 Neon — 非线性摇动运动学', () => {
  it('intensity 为 0 时俯仰、横滚与垂向起伏归零', () => {
    const k = computeRideKinematics(1.25, 1.0, 0);
    expect(k.pitch).toBe(0);
    expect(k.roll).toBe(0);
    expect(k.heave).toBe(0);
    expect(k.pitchVel).toBe(0);
  });

  it('四杆曲柄摇摆具有非线性非对称性（前俯急坠与后仰回升速率不同）', () => {
    const samples = 240;
    let maxPosVel = 0;
    let maxNegVel = 0;
    for (let i = 0; i < samples; i++) {
      const phase = (i / samples) * Math.PI * 2;
      const k = computeRideKinematics(phase, 1.0, 1.0);
      if (k.pitchVel > maxPosVel) maxPosVel = k.pitchVel;
      if (k.pitchVel < maxNegVel) maxNegVel = k.pitchVel;
    }
    expect(maxPosVel).toBeGreaterThan(0.5);
    expect(Math.abs(maxNegVel)).toBeGreaterThan(0.3);
    expect(Math.abs(maxPosVel - Math.abs(maxNegVel))).toBeGreaterThan(0.02);
  });

  it('阻尼弹簧在大步长下保持数值稳定并收敛到目标值', () => {
    const spring = new DampedSpring(0, 0);
    for (let i = 0; i < 120; i++) {
      spring.step(1.0, 0.05, 48, 9);
    }
    expect(Number.isFinite(spring.value)).toBe(true);
    expect(spring.value).toBeCloseTo(1.0, 2);
  });

  it('两段式手臂 IK 在可达范围内精准锁定扶手位置并向肘极方向弯曲', () => {
    const shoulder = new THREE.Vector3(0.22, 1.25, 0);
    const target = new THREE.Vector3(0.2, 0.96, 0.42);
    const upperLen = 0.28;
    const lowerLen = 0.27;
    const poleDir = new THREE.Vector3(0.25, -0.2, -1).normalize();

    const ik = solveTwoBoneIK(shoulder, target, upperLen, lowerLen, poleDir);
    expect(ik.reachedTarget.distanceTo(target)).toBeLessThan(1e-4);
    expect(ik.elbow.distanceTo(shoulder)).toBeCloseTo(upperLen, 4);
    expect(ik.elbow.distanceTo(ik.reachedTarget)).toBeCloseTo(lowerLen, 4);
    // 肘部应落在弦中点后外侧（poleDir 投影方向）
    const mid = shoulder.clone().lerp(target, 0.5);
    expect(ik.elbow.clone().sub(mid).dot(poleDir)).toBeGreaterThan(0);
  });

  it('十二旒玉珠共 24 组摆锤在俯仰加速度下响应并受软碰撞限幅', () => {
    const bank = new TasselPendulumBank(12);
    expect(bank.strands).toHaveLength(24);
    for (let i = 0; i < 60; i++) {
      bank.step(1 / 60, i / 60, 0.22, 2.5, 0.05, 0.4, 1.2);
    }
    for (const s of bank.strands) {
      expect(Number.isFinite(s.pitch)).toBe(true);
      expect(Number.isFinite(s.roll)).toBe(true);
      expect(Math.abs(s.roll)).toBeLessThanOrEqual(0.45 + 1e-6);
      if (s.isFront) {
        expect(s.pitch).toBeLessThanOrEqual(0.04 + 1e-6);
        expect(s.pitch).toBeGreaterThanOrEqual(-0.74 - 1e-6);
      } else {
        expect(s.pitch).toBeGreaterThanOrEqual(-0.06 - 1e-6);
        expect(s.pitch).toBeLessThanOrEqual(0.74 + 1e-6);
      }
    }
  });
});

describe('模型能力测试注册表 — Gemini 4 Neon', () => {
  it('已登记 gemini-4-neon 且指向独立路由', () => {
    const card = MODEL_CARDS.find((m) => m.id === 'gemini-4-neon');
    expect(card).toBeDefined();
    expect(card?.name).toBe('Gemini 4 Neon');
    expect(card?.vendorMark).toBe('google');
    expect(card?.href).toBe('/tools/qinride-gemini-4-neon/');
  });
});
