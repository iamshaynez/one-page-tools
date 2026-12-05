/**
 * 《始皇帝的摇摇车》Qwen4-35B-A3B 盲测版 —— 对外契约。
 *
 * 页面外壳只依赖这一个接口：静音开关、投币、相机归位、彻底销毁。
 * 场景内部怎么摇、怎么唱、怎么闪，外界一概不知，也不必知。
 */
export interface SceneHandle {
  /** 总声音开关；true 为静音 */
  setMuted(muted: boolean): void;
  /** 投一枚硬币：解锁马达，摇摇车进入充分摇动状态 */
  insertCoin(): void;
  /** 相机平滑归位到初始视角 */
  resetView(): void;
  /** 释放一切：渲染器、几何、贴图、音频、监听器 */
  dispose(): void;
}