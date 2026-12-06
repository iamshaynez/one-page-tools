/**
 * 《始皇帝的摇摇车》Qwen4-35B-A3B-3bit MacOS 本地版 —— 对外契约。
 *
 * 页面外壳只依赖这一个接口：静音开关、投币、相机归位、彻底销毁。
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

/** 设备档位：高配开重后期，触屏/低核数降档 */
export type Tier = 'high' | 'low';

/** 贴图家族：一个模块产出一整套 CanvasTexture，供各建模模块取用 */
export interface Disposer {
  dispose(): void;
}