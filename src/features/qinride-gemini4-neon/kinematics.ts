import * as THREE from 'three';
import type { RideKinematics } from './types.ts';

export const BASE_CRANK_OMEGA = 2.55; // rad/s in 'classic' mode

export class DampedSpring {
  value: number;
  velocity: number;

  constructor(initial = 0, initialVel = 0) {
    this.value = initial;
    this.velocity = initialVel;
  }

  reset(value = 0, velocity = 0): void {
    this.value = value;
    this.velocity = velocity;
  }

  impulse(deltaVelocity: number): void {
    this.velocity += deltaVelocity;
  }

  step(target: number, dt: number, stiffness = 54, damping = 8.5): number {
    const clampedDt = Math.min(Math.max(dt, 0), 0.1);
    if (clampedDt <= 0) return this.value;

    const maxSubStep = 1 / 120;
    const steps = Math.max(1, Math.ceil(clampedDt / maxSubStep));
    const h = clampedDt / steps;

    for (let i = 0; i < steps; i++) {
      const accel = (target - this.value) * stiffness - this.velocity * damping;
      this.velocity += accel * h;
      this.value += this.velocity * h;
    }

    return this.value;
  }
}

interface RawPose {
  pitch: number;
  roll: number;
  heave: number;
  crankAngle: number;
  pulse: number;
}

function evalPose(phase: number, intensity: number): RawPose {
  // Nonlinear 4-bar crank-rocker distortion:
  // rapid gravity-assisted forward plunge, labored slow rise lingering near upper apex.
  const phi = phase + 0.31 * Math.sin(phase + 0.35) - 0.11 * Math.sin(2 * phase);
  const s = Math.sin(phi);
  const c = Math.cos(phi);

  // Forward bottom-dead-center spring-compression micro-bounce / shudder
  const bdcEnv = Math.exp(-Math.pow((s - 0.87) * 5.4, 2));
  const bdcBounce = 0.025 * bdcEnv * Math.sin(phase * 6.0);

  // High-frequency electric motor hum tremor
  const motorTremor = 0.0017 * Math.sin(phase * 17.0);

  const pitch = (0.215 * s + bdcBounce + motorTremor) * intensity;

  // Coupled nonlinear vertical heave (drops slightly during peak forward tilt + rebounds)
  const heave = (0.042 * c - 0.015 * Math.cos(2 * phi) + 0.005 * Math.sin(phase * 3.0)) * intensity;

  // Irrational frequency ratio lateral sway so trajectory never looks robotic
  const roll = (0.044 * Math.sin(phase * 0.531 + 0.45) + 0.012 * Math.cos(phase * 1.193)) * intensity;

  const pulse = 0.5 + 0.5 * Math.sin(phase * 2.0);

  return {
    pitch,
    roll,
    heave,
    crankAngle: phi,
    pulse,
  };
}

export function computeRideKinematics(
  phase: number,
  speedScale: number,
  intensity: number
): RideKinematics {
  const safeIntensity = Math.max(0, Math.min(intensity, 1.4));
  const omega = speedScale * BASE_CRANK_OMEGA;
  const eps = 0.003;

  const center = evalPose(phase, safeIntensity);
  const prev = evalPose(phase - eps, safeIntensity);
  const next = evalPose(phase + eps, safeIntensity);

  const dPitchDPhase = (next.pitch - prev.pitch) / (2 * eps);
  const d2PitchDPhase2 = (next.pitch - 2 * center.pitch + prev.pitch) / (eps * eps);
  const d2HeaveDPhase2 = (next.heave - 2 * center.heave + prev.heave) / (eps * eps);

  const pitchVel = dPitchDPhase * omega;
  const pitchAcc = d2PitchDPhase2 * omega * omega;
  const heaveAcc = d2HeaveDPhase2 * omega * omega;

  return {
    pitch: center.pitch,
    roll: center.roll,
    heave: center.heave,
    pitchVel,
    pitchAcc,
    heaveAcc,
    crankAngle: center.crankAngle,
    pulse: center.pulse,
  };
}

export interface TwoBoneIKResult {
  elbow: THREE.Vector3;
  reachedTarget: THREE.Vector3;
  upperDir: THREE.Vector3;
  lowerDir: THREE.Vector3;
}

const _delta = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _bendAxis = new THREE.Vector3();
const _poleOrtho = new THREE.Vector3();

export function solveTwoBoneIK(
  shoulder: THREE.Vector3,
  target: THREE.Vector3,
  upperLen: number,
  lowerLen: number,
  poleDir: THREE.Vector3
): TwoBoneIKResult {
  _delta.subVectors(target, shoulder);
  const rawDist = _delta.length();
  const minDist = Math.abs(upperLen - lowerLen) + 0.008;
  const maxDist = upperLen + lowerLen - 0.004;
  const dist = Math.max(minDist, Math.min(maxDist, rawDist));

  if (rawDist > 1e-6) {
    _dir.copy(_delta).divideScalar(rawDist);
  } else {
    _dir.set(0, -1, 0);
  }

  const reachedTarget = shoulder.clone().addScaledVector(_dir, dist);

  // Project poleDir orthogonal to bone chord
  _poleOrtho.copy(poleDir).addScaledVector(_dir, -poleDir.dot(_dir));
  if (_poleOrtho.lengthSq() < 1e-6) {
    _bendAxis.set(0, 0, -1);
    _poleOrtho.copy(_bendAxis).addScaledVector(_dir, -_bendAxis.dot(_dir));
    if (_poleOrtho.lengthSq() < 1e-6) {
      _poleOrtho.set(1, 0, 0);
    }
  }
  _poleOrtho.normalize();

  // Law of cosines for elbow triangle
  const cosAngle = Math.max(
    -1,
    Math.min(1, (upperLen * upperLen + dist * dist - lowerLen * lowerLen) / (2 * upperLen * dist))
  );
  const sinAngle = Math.sqrt(Math.max(0, 1 - cosAngle * cosAngle));

  const elbow = shoulder
    .clone()
    .addScaledVector(_dir, upperLen * cosAngle)
    .addScaledVector(_poleOrtho, upperLen * sinAngle);

  const upperDir = elbow.clone().sub(shoulder).normalize();
  const lowerDir = reachedTarget.clone().sub(elbow).normalize();

  return {
    elbow,
    reachedTarget,
    upperDir,
    lowerDir,
  };
}

const _basis = new THREE.Matrix4();
const _xAxis = new THREE.Vector3();
const _yAxis = new THREE.Vector3();
const _zAxis = new THREE.Vector3();

/**
 * Computes a twist-stable quaternion for a mesh whose bone extends along local -Y from start -> end.
 */
export function computeLimbBasis(
  start: THREE.Vector3,
  end: THREE.Vector3,
  hintForward: THREE.Vector3,
  outQuat: THREE.Quaternion
): THREE.Quaternion {
  _yAxis.subVectors(start, end);
  if (_yAxis.lengthSq() < 1e-8) {
    return outQuat.identity();
  }
  _yAxis.normalize();

  _xAxis.crossVectors(_yAxis, hintForward);
  if (_xAxis.lengthSq() < 1e-6) {
    _xAxis.set(1, 0, 0);
    if (Math.abs(_xAxis.dot(_yAxis)) > 0.95) _xAxis.set(0, 0, 1);
    _xAxis.crossVectors(_yAxis, _xAxis);
  }
  _xAxis.normalize();
  _zAxis.crossVectors(_xAxis, _yAxis).normalize();

  _basis.makeBasis(_xAxis, _yAxis, _zAxis);
  return outQuat.setFromRotationMatrix(_basis);
}

export interface TasselState {
  pitch: number;
  pitchVel: number;
  roll: number;
  rollVel: number;
  omegaSq: number;
  damping: number;
  isFront: boolean;
  phaseOffset: number;
}

export class TasselPendulumBank {
  readonly strands: TasselState[] = [];

  constructor(perSide = 12) {
    const total = perSide * 2;
    for (let i = 0; i < total; i++) {
      const isFront = i < perSide;
      const idx = isFront ? i : i - perSide;
      const edgeFactor = Math.abs(idx - (perSide - 1) * 0.5) / ((perSide - 1) * 0.5);
      const natFreq = 4.2 + 0.35 * Math.sin(i * 1.73) + 0.18 * edgeFactor;
      this.strands.push({
        pitch: isFront ? 0.04 : -0.04,
        pitchVel: 0,
        roll: 0,
        rollVel: 0,
        omegaSq: natFreq * natFreq,
        damping: 1.85 + 0.35 * ((i * 7) % 5) * 0.25,
        isFront,
        phaseOffset: i * 0.41,
      });
    }
  }

  step(
    dt: number,
    time: number,
    headPitchWorld: number,
    headPitchAcc: number,
    headRollWorld: number,
    headRollAcc: number,
    forwardLinearAcc: number
  ): void {
    const clampedDt = Math.min(Math.max(dt, 0), 0.1);
    if (clampedDt <= 0) return;

    const maxSubStep = 1 / 120;
    const steps = Math.max(1, Math.ceil(clampedDt / maxSubStep));
    const h = clampedDt / steps;

    for (let s = 0; s < steps; s++) {
      for (let i = 0; i < this.strands.length; i++) {
        const t = this.strands[i];
        // Gravity equilibrium angle in crown local coordinates:
        // Rotating -Y by +pitch around +X swings the bead tip toward -Z (backward),
        // so plumb equilibrium when head pitches forward (+headPitchWorld) is -headPitchWorld.
        const targetPitch = -headPitchWorld;
        const targetRoll = -headRollWorld;

        const microFlutter = 0.08 * Math.sin(time * 2.3 + t.phaseOffset);

        const drivePitch =
          (targetPitch - t.pitch) * t.omegaSq -
          t.pitchVel * t.damping -
          headPitchAcc * 0.16 -
          forwardLinearAcc * 0.22 +
          microFlutter * 0.15;

        const driveRoll =
          (targetRoll - t.roll) * t.omegaSq -
          t.rollVel * t.damping -
          headRollAcc * 0.16 +
          microFlutter * 0.18;

        t.pitchVel += drivePitch * h;
        t.pitch += t.pitchVel * h;

        t.rollVel += driveRoll * h;
        t.roll += t.rollVel * h;

        // Soft collision guard so front tassels (+pitch = toward face -Z) brush gently
        // without penetrating brow/nose, and back tassels (-pitch = toward occiput +Z) clear hair.
        if (t.isFront) {
          const maxPitch = 0.04;
          if (t.pitch > maxPitch) {
            t.pitch = maxPitch;
            if (t.pitchVel > 0) t.pitchVel *= -0.25;
          }
          if (t.pitch < -0.74) {
            t.pitch = -0.74;
            if (t.pitchVel < 0) t.pitchVel *= -0.25;
          }
        } else {
          const minPitch = -0.06;
          if (t.pitch < minPitch) {
            t.pitch = minPitch;
            if (t.pitchVel < 0) t.pitchVel *= -0.25;
          }
          if (t.pitch > 0.74) {
            t.pitch = 0.74;
            if (t.pitchVel > 0) t.pitchVel *= -0.25;
          }
        }

        if (t.roll > 0.45) {
          t.roll = 0.45;
          if (t.rollVel > 0) t.rollVel *= -0.25;
        } else if (t.roll < -0.45) {
          t.roll = -0.45;
          if (t.rollVel < 0) t.rollVel *= -0.25;
        }
      }
    }
  }
}
