// 共享类型。场景与页面之间只传这个句柄。
export interface RideStats {
  fps: number;
  swing: number;
  coins: number;
}

export interface SceneHandle {
  /** 每帧回调（节流后），供 HUD 显示 */
  onTick(cb: (s: RideStats) => void): void;
  /** 投币：点亮彩灯、起音乐、摇幅拉满 */
  insertCoin(): void;
  /** 声音开关（首次用户手势之后才真正生效） */
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  /** 相机归位 */
  resetView(): void;
  /** 供无头验证：截图前的稳定画面 + 数据 */
  stats(): RideStats;
  dispose(): void;
}

export interface SceneOptions {
  /** 起始相机是否做开场推镜（默认 true） */
  intro?: boolean;
}
