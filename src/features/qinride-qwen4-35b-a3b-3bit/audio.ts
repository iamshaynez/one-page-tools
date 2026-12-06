/**
 * WebAudio 现场合成：八音盒《两只老虎》+ 马达嗡嗡 + 齿轮咔哒 + 投币叮。
 * 零音频文件。lookahead 调度器在 update() 里被驱动，节拍锁在
 * MUSIC_EIGHTH 上——彩灯的 beat 花样与它同拍。
 */
import { MELODY, MUSIC_EIGHTH, noteFreq } from './kinematics';

export class QinAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private motorGain: GainNode | null = null;
  private motorOsc: OscillatorNode | null = null;
  private motorLfo: OscillatorNode | null = null;
  private muted = false;
  /** 旋律调度状态 */
  private melodyOn = false;
  private nextNoteIndex = 0;
  private nextNoteTime = 0;
  /** 节拍相位（给彩灯用，锁在拍点上） */
  beatTime = 0;

  /** 首次用户手势时调用；返回是否成功建声 */
  unlock(): boolean {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return true;
    }
    try {
      const ctx = new AudioContext();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      this.master.connect(ctx.destination);
      // 马达嗡嗡：低频锯齿 + LFO 抖频，走低通
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 54;
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 6.3;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 5;
      lfo.connect(lfoGain).connect(osc.frequency);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 240;
      const mg = ctx.createGain();
      mg.gain.value = 0;
      osc.connect(lp).connect(mg).connect(this.master);
      osc.start(); lfo.start();
      this.motorOsc = osc; this.motorLfo = lfo; this.motorGain = mg;
      return true;
    } catch {
      return false;
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.setTargetAtTime(muted ? 0 : 0.8, this.ctx.currentTime, 0.08);
    }
  }

  /** 投币：金属叮 + 开旋律 */
  coin(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t0 = ctx.currentTime;
    for (const [f, g] of [[1244, 0.22], [1867, 0.12], [2489, 0.06]] as const) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      const gn = ctx.createGain();
      gn.gain.setValueAtTime(g, t0);
      gn.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.9);
      o.connect(gn).connect(this.master);
      o.start(t0); o.stop(t0 + 1);
    }
    this.melodyOn = true;
    this.nextNoteIndex = 0;
    this.nextNoteTime = t0 + 0.6;
  }

  /** 八音盒铃音：基频 + 两个非整数泛音，指数衰变 + 走调微颤 */
  private bell(freq: number, at: number, vel: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const detune = 1 + (Math.random() - 0.5) * 0.012; // 廉价机件的走调
    for (const [mul, gv, dur] of [[1, 1, 1.1], [2.06, 0.4, 0.5], [4.7, 0.18, 0.22]] as const) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq * mul * detune;
      const gn = ctx.createGain();
      gn.gain.setValueAtTime(vel * gv * 0.16, at);
      gn.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      o.connect(gn).connect(this.master);
      o.start(at); o.stop(at + dur + 0.05);
    }
  }

  /** 齿轮咔哒：短噪声脉冲 */
  private click(at: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = 2100 + Math.random() * 600;
    const gn = ctx.createGain();
    gn.gain.setValueAtTime(0.05, at);
    gn.gain.exponentialRampToValueAtTime(0.0001, at + 0.03);
    o.connect(gn).connect(this.master);
    o.start(at); o.stop(at + 0.05);
  }

  /** 每帧驱动：lookahead 0.35s 调度旋律 + 马达音量跟随包络 */
  update(dt: number, envelope: number, running: boolean, stutter: number): void {
    this.beatTime += dt;
    const ctx = this.ctx;
    if (!ctx) return;
    if (this.motorGain) {
      const target = this.melodyOn || running ? 0.05 + envelope * 0.12 * (1 - 0.6 * stutter) : 0.015 * envelope;
      this.motorGain.gain.setTargetAtTime(this.muted ? 0 : target, ctx.currentTime, 0.1);
    }
    if (!this.melodyOn || !ctx) return;
    const horizon = ctx.currentTime + 0.35;
    let guard = 0;
    while (this.nextNoteTime < horizon && guard++ < 64) {
      const note = MELODY[this.nextNoteIndex % MELODY.length];
      const at = this.nextNoteTime;
      if (note.s > -100) {
        this.bell(noteFreq(note.s), at, 0.9);
        if (this.nextNoteIndex % 8 === 0) this.bell(noteFreq(note.s - 12), at, 0.35); // 低音陪衬
      }
      if (this.nextNoteIndex % 4 === 2) this.click(at); // 齿轮咔哒垫在弱拍
      this.nextNoteTime += note.d * MUSIC_EIGHTH;
      this.nextNoteIndex++;
      if (this.nextNoteIndex >= MELODY.length) { // 循环，间隔两拍换气
        this.nextNoteIndex = 0;
        this.nextNoteTime += MUSIC_EIGHTH * 2;
      }
    }
  }

  get ready(): boolean { return this.ctx !== null; }

  dispose(): void {
    try {
      this.motorOsc?.stop();
      this.motorLfo?.stop();
      void this.ctx?.close();
    } catch { /* 已关 */ }
    this.ctx = null;
  }
}