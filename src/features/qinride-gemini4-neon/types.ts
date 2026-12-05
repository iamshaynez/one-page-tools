import type * as THREE from 'three';

export type CameraPreset = 'hero' | 'emperor' | 'ride' | 'dreamcore' | 'wide';
export type SpeedMode = 'chill' | 'classic' | 'turbo' | 'paused';
export type QualityMode = 'high' | 'balanced';
export type SongId = 'tigers' | 'doll' | 'star';

export interface SceneCallbacks {
  onSampleProgress?: (spp: number, maxSpp: number) => void;
  onRideState?: (running: boolean, coinCount: number) => void;
  onFps?: (fps: number) => void;
}

export interface SceneStats {
  drawCalls: number;
  triangles: number;
  spp: number;
  pathTrace: boolean;
  speed: SpeedMode;
  preset: CameraPreset;
  quality: QualityMode;
}

export interface SceneHandle {
  insertCoin(): void;
  setSpeed(mode: SpeedMode): void;
  setCameraPreset(preset: CameraPreset, instant?: boolean): void;
  setQuality(q: QualityMode): void;
  setPathTraceMode(on: boolean): void;
  toggleAudio(): boolean;
  isAudioOn(): boolean;
  setSong(id: SongId): void;
  snapshot(): string;
  setView(px: number, py: number, pz: number, tx?: number, ty?: number, tz?: number): void;
  getStats(): SceneStats;
  dispose(): void;
}

export interface RideKinematics {
  /** Forward (+) / backward (-) pitch angle in radians */
  pitch: number;
  /** Lateral roll sway in radians */
  roll: number;
  /** Vertical heave displacement in meters */
  heave: number;
  /** Angular pitch velocity (rad/s) */
  pitchVel: number;
  /** Angular pitch acceleration (rad/s^2) */
  pitchAcc: number;
  /** Vertical heave acceleration (m/s^2) */
  heaveAcc: number;
  /** Underlying eccentric crank angle in radians */
  crankAngle: number;
  /** Instantaneous rhythmic pulse (0..1) for LED/music sync */
  pulse: number;
}

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  metalnessMap?: THREE.CanvasTexture;
  clearcoatRoughnessMap?: THREE.CanvasTexture;
}

export interface TextureBundle {
  skin: PbrTextureSet;
  iris: THREE.CanvasTexture;
  imperialRobe: PbrTextureSet;
  crimsonTrim: PbrTextureSet;
  weatheredPlastic: PbrTextureSet;
  plasticWearMasks: {
    normalMap: THREE.CanvasTexture;
    roughnessMap: THREE.CanvasTexture;
    clearcoatRoughnessMap: THREE.CanvasTexture;
  };
  sideDecal: THREE.CanvasTexture;
  coinLabel: THREE.CanvasTexture;
  dashboardLcd: THREE.CanvasTexture;
  floorStone: PbrTextureSet;
  qinLimestone: PbrTextureSet;
  dragonRamp: PbrTextureSet;
  lacquerTimber: PbrTextureSet;
  qinBronze: PbrTextureSet;
  dragonScreen: PbrTextureSet;
  plaqueMap: THREE.CanvasTexture;
  plaqueNormal: THREE.CanvasTexture;
  bannerDaQin: THREE.CanvasTexture;
  bannerShuiDe: THREE.CanvasTexture;
  dispose(): void;
}
