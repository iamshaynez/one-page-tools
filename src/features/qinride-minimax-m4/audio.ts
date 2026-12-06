/**
 * 《始皇帝的摇摇车》MiniMax M4 版 — 声音（全部 WebAudio 现场合成）
 *
 * 八音盒主旋律 + 「嘭—嚓」低音与和弦 + 沙沙的节拍器，再加一层空殿混响；
 * 走调的廉价喇叭靠一个低频 LFO 微调音高；投币有「叮当」；马达低鸣随摇动起伏。
 * 没有音频文件。
 */
import { EIGHTH, LOOP_EIGHTHS, type MusicEvent, buildTimeline, hz } from './melody';

type Ctor = typeof AudioContext;

export class ToyAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private music: GainNode | null = null;
  private motor: GainNode | null = null;
  private lfo: GainNode | null = null;
  private horn: AudioNode | null = null;
  private low: AudioNode | null = null;
  private noise: AudioBuffer | null = null;
  private readonly steps: MusicEvent[][] = [];
  private timer = 0;
  private nextTime = 0;
  private step = 0;
  private t0 = 0;
  private muted = false;
  private playing = false;

  constructor() {
    const timeline = buildTimeline();
    for (let s = 0; s < LOOP_EIGHTHS; s++) this.steps.push([]);
    for (const e of timeline) {
      const s = Math.min(LOOP_EIGHTHS - 1, Math.floor(e.t / EIGHTH + 1e-6));
      this.steps[s].push(e);
    }
  }

  /** 必须在用户手势里调用：创建 / 恢复 AudioContext */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const w = window as unknown as { AudioContext?: Ctor; webkitAudioContext?: Ctor };
    const AC = w.AudioContext ?? w.webkitAudioContext;
    if (!AC) return;
    let ctx: AudioContext;
    try {
      ctx = new AC();
    } catch {
      return;
    }
    this.ctx = ctx;
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    master.connect(comp);
    comp.connect(ctx.destination);
    this.master = master;

    // 空殿混响：指数衰减的噪声脉冲响应
    const conv = ctx.createConvolver();
    conv.buffer = this.impulse(2.9);
    const wet = ctx.createGain();
    wet.gain.value = 0.34;
    conv.connect(wet);
    wet.connect(master);

    const music = ctx.createGain();
    music.gain.value = 0;
    music.connect(master);
    music.connect(conv);
    this.music = music;

    // 廉价小喇叭：切掉低频、提亮中频、压掉高频
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 340;
    hp.Q.value = 0.7;
    const peak = ctx.createBiquadFilter();
    peak.type = 'peaking';
    peak.frequency.value = 1500;
    peak.gain.value = 5;
    peak.Q.value = 1.1;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3600;
    lp.Q.value = 0.8;
    hp.connect(peak);
    peak.connect(lp);
    lp.connect(music);
    this.horn = hp;

    const low = ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 420;
    low.connect(music);
    this.low = low;

    // 走调：0.9 Hz 的 LFO 拖拽所有音高
    const lfoOsc = ctx.createOscillator();
    lfoOsc.frequency.value = 0.9;
    const lfo = ctx.createGain();
    lfo.gain.value = 11;
    lfoOsc.connect(lfo);
    lfoOsc.start();
    this.lfo = lfo;

    // 马达低鸣
    const m1 = ctx.createOscillator();
    m1.type = 'sawtooth';
    m1.frequency.value = 49;
    const m2 = ctx.createOscillator();
    m2.type = 'square';
    m2.frequency.value = 98.5;
    const mlp = ctx.createBiquadFilter();
    mlp.type = 'lowpass';
    mlp.frequency.value = 170;
    const motor = ctx.createGain();
    motor.gain.value = 0;
    const m2g = ctx.createGain();
    m2g.gain.value = 0.3;
    m1.connect(mlp);
    m2.connect(m2g);
    m2g.connect(mlp);
    mlp.connect(motor);
    motor.connect(master);
    m1.start();
    m2.start();
    this.motor = motor;

    // 一秒白噪声，给节拍器用
    const len = Math.floor(ctx.sampleRate * 0.2);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
  }

  get running(): boolean {
    return this.playing;
  }

  startMusic(): void {
    const ctx = this.ctx;
    if (!ctx || !this.music) return;
    if (ctx.state === 'suspended') void ctx.resume();
    this.playing = true;
    this.step = 0;
    this.nextTime = ctx.currentTime + 0.1;
    this.t0 = this.nextTime;
    this.music.gain.cancelScheduledValues(ctx.currentTime);
    this.music.gain.setTargetAtTime(0.9, ctx.currentTime, 0.12);
    window.clearInterval(this.timer);
    this.timer = window.setInterval(this.tick, 40);
    this.tick();
  }

  stopMusic(): void {
    const ctx = this.ctx;
    this.playing = false;
    window.clearInterval(this.timer);
    this.timer = 0;
    if (ctx && this.music) {
      this.music.gain.cancelScheduledValues(ctx.currentTime);
      this.music.gain.setTargetAtTime(0, ctx.currentTime, 0.35);
    }
  }

  setMuted(m: boolean): void {
    this.muted = m;
    const ctx = this.ctx;
    if (ctx && this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.9, ctx.currentTime, 0.03);
  }

  /** 马达声大小 0..1 */
  setMotor(level: number): void {
    const ctx = this.ctx;
    if (ctx && this.motor) this.motor.gain.setTargetAtTime(0.012 + 0.05 * level, ctx.currentTime, 0.08);
  }

  /** 投币：叮当 + 落进箱子的闷响 */
  coin(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime + 0.03;
    for (const [f, g, d] of [[2093, 0.2, 0.5], [3136, 0.13, 0.36], [4186, 0.08, 0.24]] as const) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      const gn = ctx.createGain();
      gn.gain.setValueAtTime(g, t);
      gn.gain.exponentialRampToValueAtTime(0.0005, t + d);
      o.connect(gn);
      gn.connect(this.master);
      o.start(t);
      o.stop(t + d + 0.02);
    }
    const thump = ctx.createOscillator();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(190, t + 0.32);
    thump.frequency.exponentialRampToValueAtTime(70, t + 0.42);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.0001, t);
    tg.gain.setValueAtTime(0.32, t + 0.32);
    tg.gain.exponentialRampToValueAtTime(0.0005, t + 0.46);
    thump.connect(tg);
    tg.connect(this.master);
    thump.start(t + 0.3);
    thump.stop(t + 0.5);
  }

  /** 当前八分音符位置（连续值）；没在播时返回 null */
  beat(): number | null {
    if (!this.ctx || !this.playing) return null;
    return (this.ctx.currentTime - this.t0) / EIGHTH;
  }

  dispose(): void {
    window.clearInterval(this.timer);
    this.timer = 0;
    this.playing = false;
    if (this.ctx) void this.ctx.close();
    this.ctx = null;
  }

  // -------------------------------------------------------------------------
  private impulse(seconds: number): AudioBuffer {
    const ctx = this.ctx as AudioContext;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(1 - t, 2.6) * (i < 600 ? i / 600 : 1);
        lp += (Math.random() * 2 - 1 - lp) * 0.35;
        d[i] = lp * env * 0.9;
      }
    }
    return buf;
  }

  private readonly tick = (): void => {
    const ctx = this.ctx;
    if (!ctx || !this.playing) return;
    // 标签页被挂起后别一口气补一长串
    if (this.nextTime < ctx.currentTime - 0.25) this.nextTime = ctx.currentTime + 0.06;
    while (this.nextTime < ctx.currentTime + 1.4) {
      const s = this.step % LOOP_EIGHTHS;
      const base = this.nextTime;
      for (const e of this.steps[s]) this.play(e, base + e.t - s * EIGHTH);
      this.step++;
      this.nextTime += EIGHTH;
    }
  };

  private play(e: MusicEvent, t: number): void {
    switch (e.voice) {
      case 'lead':
        this.lead(t, e.semis[0], e.dur, e.vel);
        break;
      case 'bass':
        this.bass(t, e.semis[0], e.dur, e.vel);
        break;
      case 'stab':
        for (const s of e.semis) this.stab(t, s, e.dur, e.vel);
        break;
      case 'tick':
        this.tickNoise(t, e.vel);
        break;
    }
  }

  private lead(t: number, semis: number, dur: number, vel: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.horn || !this.lfo) return;
    const f = hz(semis);
    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.linearRampToValueAtTime(0.2 * vel, t + 0.006);
    out.gain.exponentialRampToValueAtTime(0.0008, t + dur + 0.3);
    out.connect(this.horn);
    const o1 = ctx.createOscillator();
    o1.type = 'triangle';
    o1.frequency.value = f;
    const o2 = ctx.createOscillator();
    o2.type = 'square';
    o2.frequency.value = f * 1.003;
    const g2 = ctx.createGain();
    g2.gain.value = 0.2;
    const o3 = ctx.createOscillator();
    o3.type = 'sine';
    o3.frequency.value = f * 3.01;
    const g3 = ctx.createGain();
    g3.gain.setValueAtTime(0.28, t);
    g3.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    o1.connect(out);
    o2.connect(g2);
    g2.connect(out);
    o3.connect(g3);
    g3.connect(out);
    for (const o of [o1, o2, o3]) {
      this.lfo.connect(o.detune);
      o.start(t);
      o.stop(t + dur + 0.34);
    }
  }

  private bass(t: number, semis: number, dur: number, vel: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.low) return;
    const f = hz(semis);
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = f;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.34 * vel, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g);
    g.connect(this.low);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  private stab(t: number, semis: number, dur: number, vel: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.horn || !this.lfo) return;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = hz(semis);
    this.lfo.connect(o.detune);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.085 * vel, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g);
    g.connect(this.horn);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  private tickNoise(t: number, vel: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.horn || !this.noise) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = vel > 0.5 ? 2600 : 1300;
    bp.Q.value = 2.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.11 * vel, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.045);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.horn);
    src.start(t, Math.random() * 0.1, 0.06);
  }
}
