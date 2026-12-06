/**
 * 始皇帝的摇摇车 · DeepSeek-4.1-Flash-1017
 * 场景对外的稳定接口。页面只依赖这里，不关心内部模块。
 */

export interface SceneStats {
  fps: number;
  frameTimeMs: number;
  drawCalls: number;
  triangles: number;
  programs: number;
  textures: number;
  quality: 'high' | 'medium' | 'low';
}

export interface RideDebugSnapshot {
  time: number;
  speed: number;
  pitch: number;
  roll: number;
  bounce: number;
  yaw: number;
  coins: number;
  coinGlow: number;
  reducedMotion: boolean;
}

export interface SceneHandle {
  setMuted(muted: boolean): void;
  insertCoin(): void;
  resetView(): void;
  dispose(): void;
  /** 调试与无头验收用，不影响主流程。 */
  stats(): SceneStats;
  snapshot(): RideDebugSnapshot;
}