/**
 * 声音 —— 全部由 WebAudio 现场合成，零音频文件。
 *
 * 主角是一段八音盒音色的原创五声音阶小曲（E 宫系统，C5 起奏）：
 * 每个音是两只微失谐的正弦叠一个高次泛音，指数衰减 —— 音乐盒
 * 那种「叮」的甜与旧。底下垫着马达的嗡嗡（锯齿过低通，频率跟着
 * 摇动速度走）、换向的咔哒（角速度过零时一记噪声爆点）、羊颈铃的
 * 碎响，以及投币那一刻金属硬币落进钱箱的脆响。
 *
 * 浏览器自动播放策略：AudioContext 只在首次用户手势后创建；
 * 手势之前投币、调音量一律静默安全。
 */
import type { RockSample } from './kinematics';

/** 原创旋律：半音相对 C5，null 为休止，d 为八分音符数 */
interface Note { s: number | null; d: number }

const MELODY: Note[] = [
  // A 段
  { s: 4, d: 1 }, { s: 7, d: 1 }, { s: 9, d: 1 }, { s: 7, d: 1 },
  { s: 4, d: 1 }, { s: 2, d: 1 }, { s: 4, d: 1 }, { s: null, d: 1 },
  // B 段
  { s: 2, d: 1 }, { s: 4, d: 1 }, { s: 2, d: 1 }, { s: 0, d: 1 },
  { s: 2, d: 1 }, { s: 4, d: 1 }, { s: 7, d: 1 }, { s: null, d: 1 },
  // A' 段
  { s: 4, d: 1 }, { s: 7, d: 1 }, { s: 9, d: 1 }, { s: 7, d: 1 },
  { s: 4, d: 1 }, { s: 2, d: 1 }, { s: 4, d: 1 }, { s: null, d: 1 },
  // C 段（扬起）
  { s: 9, d: 1 }, { s: 12, d: 1 }, { s: 9, d: 1 }, { s: 7, d: 1 },
  { s: 4, d: 1 }, { s: 2, d: 1 }, { s: 0, d: 1 }, { s: null, d: 1 },
  // 落回主音
  { s: 0, d: 1 }, { s: 2, d: 1 }, { s: 4, d: 1 }, { s: 2, d: 1 },
  { s: 0, d: 2 }, { s: null, d: 2 },
];

const BASE_HZ = 523.25; // C5
const EIGHTH = 0.235;   // 投机取巧的儿童机速度

const semitoneToHz = (s: number): number => BASE_HZ * Math.pow(2, s / 12);

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private motorBus: GainNode | null = null;
  private motorOsc: OscillatorNode | null = null;
  private motorLfo: OscillatorNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private muted = false;
  private unlocked = false;

  // 音乐调度
  private nextNoteTime = 0;
  private noteIdx = 0;

  // 音效节流
  private lastClick = 0;
  private lastBell = 0;
  private prevOmega = 0;

  /** 首次用户手势时调用：创建 AudioContext 并铺好底噪与马达 */
  unlock(): void {
    if (this.unlocked) return;
    this.unlocked = true;
    try {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      const ctx = new Ctor();
      this.ctx = ctx;

      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.9;
      this.master.connect(ctx.destination);

      this.musicBus = ctx.createGain();
      this.musicBus.gain.value = 0.12;
      this.musicBus.connect(this.master);

      this.motorBus = ctx.createGain();
      this.motorBus.gain.value = 0.0;
      const motorFilter = ctx.createBiquadFilter();
      motorFilter.type = 'lowpass';
      motorFilter.frequency.value = 240;
      motorFilter.Q.value = 2.5;
      this.motorOsc = ctx.createOscillator();
      this.motorOsc.type = 'sawtooth';
      this.motorOsc.frequency.value = 54;
      this.motorOsc.connect(motorFilter);
      motorFilter.connect(this.motorBus);
      this.motorBus.connect(this.master);
      this.motorOsc.start();
      // 马达供电不稳的拍频：一条极慢的 LFO 轻轻拍着音量
      this.motorLfo = ctx.createOscillator();
      this.motorLfo.frequency.value = 6.3;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 4;
      this.motorLfo.connect(lfoGain);
      lfoGain.connect(this.motorOsc.frequency);
      this.motorLfo.start();

      // 大殿底噪：极轻的棕噪声，空间感
      this.noiseBuf = this.makeNoiseBuffer(ctx, 1.2);
      const room = ctx.createBufferSource();
      room.buffer = this.noiseBuf;
      room.loop = true;
      const roomFilter = ctx.createBiquadFilter();
      roomFilter.type = 'lowpass';
      roomFilter.frequency.value = 220;
      const roomGain = ctx.createGain();
      roomGain.gain.value = 0.016;
      room.connect(roomFilter);
      roomFilter.connect(roomGain);
      roomGain.connect(this.master);
      room.start();

      this.nextNoteTime = ctx.currentTime + 0.15;
      this.noteIdx = 0;
    } catch {
      // 音频设备不可用就安静地放弃，画面照常
      this.ctx = null;
    }
  }

  private makeNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02; // 棕噪声化
      data[i] = last * 3.2;
    }
    return buf;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.9, this.ctx.currentTime, 0.05);
    }
  }

  suspend(): void {
    this.ctx?.suspend().catch(() => { });
  }

  resume(): void {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => { });
  }

  /** 投币：硬币落箱的脆响；未解锁时静默无错 */
  insertCoin(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const now = ctx.currentTime;
    // 非谐分音列：金属碰撞没有 harmonics 的好脾气
    for (const [hz, gain, dur] of [[1244, 0.16, 0.34], [1873, 0.1, 0.26], [2489, 0.07, 0.2], [3311, 0.045, 0.14]] as const) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = hz * (1 + (Math.random() - 0.5) * 0.01);
      const g = ctx.createGain();
      g.gain.setValueAtTime(gain, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(g);
      g.connect(this.master);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    }
    // 硬币滑落的沙沙
    if (this.noiseBuf) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 3200;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.08, now + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.master);
      src.start(now + 0.05);
      src.stop(now + 0.35);
    }
  }

  /**
   * 每帧：调度音乐盒、喂马达参数、过零咔哒、铃铛碎响。
   * rock.envelope 决定音乐音量与马达强度。
   */
  update(dt: number, rock: RockSample): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus || !this.motorBus || !this.motorOsc) return;
    const now = ctx.currentTime;
    void dt;

    // —— 音乐盒：提前 0.2s 调度 ——
    const musicTarget = 0.1 + 0.5 * rock.envelope;
    this.musicBus.gain.setTargetAtTime(musicTarget, now, 0.25);
    while (this.nextNoteTime < now + 0.2) {
      const note = MELODY[this.noteIdx % MELODY.length];
      if (note.s !== null) this.playMusicBoxNote(note.s, this.nextNoteTime);
      this.nextNoteTime += note.d * EIGHTH;
      this.noteIdx++;
    }

    // —— 马达：频率与音量跟着摇动 ——
    const speed = Math.min(Math.abs(rock.omega) / 3, 1.4);
    const motorGain = rock.envelope * (0.04 + 0.16 * speed) * (1 - 0.5 * rock.stutter);
    this.motorBus.gain.setTargetAtTime(motorGain, now, 0.08);
    const motorHz = 54 * (1 - 0.3 * rock.stutter) * (0.9 + 0.25 * rock.envelope) + rock.omega * 1.6;
    this.motorOsc.frequency.setTargetAtTime(Math.max(30, motorHz), now, 0.06);

    // —— 咔哒：角速度过零 = 换向齿轮咬合一嘴 ——
    if (Math.sign(rock.omega) !== Math.sign(this.prevOmega) && this.prevOmega !== 0 && rock.envelope > 0.3) {
      if (now - this.lastClick > 0.07) {
        this.lastClick = now;
        this.playClick(now, 0.05 + 0.05 * rock.envelope);
        if (rock.stutter > 0.4) {
          this.playClick(now + 0.05, 0.07);
          this.playClick(now + 0.11, 0.05);
        }
      }
    }
    this.prevOmega = rock.omega;

    // —— 铃铛：摇得越猛，颈铃越碎 ——
    if (rock.envelope > 0.5 && Math.abs(rock.omega) > 1.6 && now - this.lastBell > 0.5 && Math.random() < 0.1) {
      this.lastBell = now;
      this.playBell(now + 0.02);
    }
  }

  /** 八音盒单音：双失谐正弦 + 高泛音，快起慢落 */
  private playMusicBoxNote(semi: number, when: number): void {
    const ctx = this.ctx!;
    const hz = semitoneToHz(semi);
    const detune = (Math.random() - 0.5) * 6; //  cents 级失谐，旧机器的味道
    const dur = 1.15;
    for (const [mult, gain] of [[1, 0.5], [1.003, 0.35], [3.01, 0.08]] as const) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = hz * mult;
      osc.detune.value = detune;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, when);
      g.gain.exponentialRampToValueAtTime(gain * 0.5, when + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, when + dur / mult);
      osc.connect(g);
      g.connect(this.musicBus!);
      osc.start(when);
      osc.stop(when + dur + 0.05);
    }
  }

  /** 齿轮咔哒：一记带通噪声 */
  private playClick(when: number, gain: number): void {
    const ctx = this.ctx!;
    if (!this.noiseBuf || !this.master) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1500 + Math.random() * 900;
    bp.Q.value = 1.6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, when);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.045);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.master);
    src.start(when, Math.random() * 0.5, 0.08);
  }

  /** 颈铃碎响：两只高频正弦错开衰减 */
  private playBell(when: number): void {
    const ctx = this.ctx!;
    if (!this.master) return;
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    const out = pan ?? this.master;
    if (pan) {
      pan.pan.value = (Math.random() - 0.5) * 0.8;
      pan.connect(this.master);
    }
    for (const [hz, gain] of [[2380, 0.05], [3590, 0.03]] as const) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = hz * (1 + (Math.random() - 0.5) * 0.02);
      const g = ctx.createGain();
      g.gain.setValueAtTime(gain, when);
      g.gain.exponentialRampToValueAtTime(0.0001, when + 0.5);
      osc.connect(g);
      g.connect(out);
      osc.start(when);
      osc.stop(when + 0.55);
    }
  }

  dispose(): void {
    this.ctx?.close().catch(() => { });
    this.ctx = null;
    this.master = null;
    this.musicBus = null;
    this.motorBus = null;
    this.motorOsc = null;
    this.motorLfo = null;
    this.unlocked = false;
  }
}