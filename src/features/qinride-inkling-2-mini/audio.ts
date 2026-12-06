/**
 * 全程序化儿童音乐：八音盒质感的旋律 + 马达轰鸣 + 投币声。
 * WebAudio 合成，不依赖任何外部音频文件。
 */

interface MelodyNote { midi: number; eighths: number }

/** 我原创的 pentatonic 儿歌（midi），共 32 个八分音符 */
const MELODY: MelodyNote[] = [
  { midi: 72, eighths: 1 }, { midi: 76, eighths: 1 }, { midi: 79, eighths: 1 }, { midi: 76, eighths: 1 },
  { midi: 81, eighths: 1 }, { midi: 79, eighths: 1 }, { midi: 76, eighths: 1 }, { midi: 74, eighths: 1 },
  { midi: 72, eighths: 1 }, { midi: 76, eighths: 1 }, { midi: 79, eighths: 2 },
  { midi: 81, eighths: 1 }, { midi: 79, eighths: 1 }, { midi: 76, eighths: 1 }, { midi: 72, eighths: 1 },
  { midi: 79, eighths: 1 }, { midi: 81, eighths: 1 }, { midi: 79, eighths: 1 }, { midi: 76, eighths: 1 },
  { midi: 74, eighths: 1 }, { midi: 76, eighths: 1 }, { midi: 72, eighths: 1 }, { midi: 74, eighths: 1 },
  { midi: 72, eighths: 1 }, { midi: 76, eighths: 1 }, { midi: 79, eighths: 1 }, { midi: 76, eighths: 1 },
  { midi: 72, eighths: 2 }, { midi: 0, eighths: 2 },
];

/** 八小节的低音（每小节一个音） */
const BASS = [48, 45, 48, 41, 48, 43, 48, 48];
const EIGHTH = 0.185;

/** 展开为八分音符序列：每格 { midi, bar }，midi=0 表示休止 */
const STEPS: Array<{ midi: number; bar: number }> = [];
{
  let bar = 0;
  let eighthsInBar = 0;
  for (const n of MELODY) {
    for (let i = 0; i < n.eighths; i++) {
      STEPS.push({ midi: n.midi, bar });
      eighthsInBar++;
      if (eighthsInBar >= 4) {
        bar++;
        eighthsInBar = 0;
      }
    }
  }
}
const TOTAL_STEPS = STEPS.length;

function midiHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export class RideAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private motorBus: GainNode | null = null;
  private timer: number | null = null;
  private nextStep = 0;
  private nextTime = 0;
  private enabled = true;
  private running = false;

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const AC = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
      ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    this.ctx = new AC();
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 22;
    comp.ratio.value = 5;
    comp.connect(this.ctx.destination);
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(comp);
    // 音乐总线：带低通的八音盒质感
    this.musicBus = this.ctx.createGain();
    this.musicBus.gain.value = 0.0;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2300;
    lp.Q.value = 0.4;
    this.musicBus.connect(lp);
    lp.connect(this.master);
    // 马达总线
    this.motorBus = this.ctx.createGain();
    this.motorBus.gain.value = 0.0;
    const mLp = this.ctx.createBiquadFilter();
    mLp.type = 'lowpass';
    mLp.frequency.value = 240;
    this.motorBus.connect(mLp);
    mLp.connect(this.master);
    // 马达振荡器（预先启动，靠总线增益开关）
    for (const [freq, detune] of [[68, 0], [136, 6]] as const) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      osc.detune.value = detune;
      const g = this.ctx.createGain();
      g.gain.value = 0.5;
      osc.connect(g);
      g.connect(this.motorBus);
      osc.start();
    }
    return this.ctx;
  }

  private pluck(freq: number, when: number, dur: number, vol: number, detune: number, type: OscillatorType, dest: GainNode): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    osc.detune.value = detune;
    const osc2 = ctx.createOscillator();
    osc2.type = 'square';
    osc2.frequency.value = freq;
    osc2.detune.value = detune + 4;
    const g = ctx.createGain();
    const g2 = ctx.createGain();
    g2.gain.value = 0.32;
    osc2.connect(g2);
    osc2.start(when);
    osc2.stop(when + dur + 0.05);
    osc.connect(g);
    g2.connect(g);
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(vol, when + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    g.connect(dest);
    osc.start(when);
    osc.stop(when + dur + 0.05);
  }

  private schedule(): void {
    if (!this.ctx || !this.musicBus || !this.running) return;
    const ahead = this.ctx.currentTime + 0.18;
    let guard = 0;
    while (this.nextTime < ahead && guard++ < 64) {
      const step = this.nextStep % TOTAL_STEPS;
      const bar = Math.floor(step / 4) % BASS.length;
      const when = this.nextTime;
      const note = STEPS[step];
      if (note && note.midi > 0) {
        const f = midiHz(note.midi);
        const detune = Math.sin(this.nextStep * 13.7) * 5.5;
        this.pluck(f, when, 0.34, 0.16, detune, 'triangle', this.musicBus);
        this.pluck(f * 2, when, 0.12, 0.035, detune + 2, 'triangle', this.musicBus);
      }
      if (step % 4 === 0) {
        const bf = midiHz(BASS[bar]);
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = bf;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0, when);
        g.gain.linearRampToValueAtTime(0.11, when + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, when + 0.42);
        osc.connect(g);
        g.connect(this.musicBus);
        osc.start(when);
        osc.stop(when + 0.5);
      }
      if (step % 2 === 0) {
        // 轻打节拍
        const tick = this.ctx.createOscillator();
        tick.type = 'square';
        tick.frequency.value = step % 4 === 0 ? 1560 : 1180;
        const tg = this.ctx.createGain();
        tg.gain.setValueAtTime(0.05, when);
        tg.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
        tick.connect(tg);
        tg.connect(this.musicBus);
        tick.start(when);
        tick.stop(when + 0.06);
      }
      this.nextStep++;
      this.nextTime += EIGHTH;
    }
  }

  start(env: number): void {
    const ctx = this.ensure();
    if (!ctx || !this.musicBus || !this.motorBus) return;
    void ctx.resume();
    this.running = true;
    this.nextTime = Math.max(this.nextTime, ctx.currentTime + 0.06);
    this.musicBus.gain.cancelScheduledValues(ctx.currentTime);
    this.musicBus.gain.setValueAtTime(this.musicBus.gain.value, ctx.currentTime);
    this.musicBus.gain.linearRampToValueAtTime(0.85, ctx.currentTime + 0.5);
    this.motorBus.gain.cancelScheduledValues(ctx.currentTime);
    this.motorBus.gain.setValueAtTime(this.motorBus.gain.value, ctx.currentTime);
    this.motorBus.gain.linearRampToValueAtTime(0.055 * Math.max(0.2, env), ctx.currentTime + 0.9);
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = window.setInterval(() => this.schedule(), 40);
  }

  stop(): void {
    this.running = false;
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    if (!this.ctx || !this.musicBus || !this.motorBus) return;
    const t = this.ctx.currentTime;
    this.musicBus.gain.cancelScheduledValues(t);
    this.musicBus.gain.setValueAtTime(this.musicBus.gain.value, t);
    this.musicBus.gain.linearRampToValueAtTime(0, t + 0.5);
    this.motorBus.gain.cancelScheduledValues(t);
    this.motorBus.gain.setValueAtTime(this.motorBus.gain.value, t);
    this.motorBus.gain.linearRampToValueAtTime(0, t + 0.7);
  }

  setMotor(env: number): void {
    if (!this.ctx || !this.motorBus) return;
    const t = this.ctx.currentTime;
    this.motorBus.gain.cancelScheduledValues(t);
    this.motorBus.gain.setTargetAtTime(0.055 * Math.max(0.12, env), t, 0.15);
  }

  coin(): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    void ctx.resume();
    const t = ctx.currentTime;
    this.pluck(midiHz(84), t, 0.18, 0.2, 0, 'triangle', this.master);
    this.pluck(midiHz(88), t + 0.09, 0.22, 0.16, 0, 'triangle', this.master);
    // 金属咔哒
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.value = 1900;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.07, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t + 0.02);
    osc.stop(t + 0.1);
  }

  click(): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    this.pluck(midiHz(76), t, 0.07, 0.08, 0, 'triangle', this.master);
  }

  toggle(on: boolean): void {
    this.enabled = on;
    if (!this.master || !this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(on ? 0.9 : 0, t, 0.08);
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  dispose(): void {
    this.stop();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
      this.master = null;
      this.musicBus = null;
      this.motorBus = null;
    }
  }
}
