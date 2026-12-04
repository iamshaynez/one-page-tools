// 儿童音乐：Web Audio 现场合成的「劣质电子琴」旋律。
// 曲子是自编的（大调五声、叮叮当当的玩具琴味），不是任何现成歌曲。
// 浏览器自动播放策略：AudioContext 必须等用户手势后才创建/恢复。

/** 简谱式旋律：数字 1-7（低八度加 -，高八度加 +），0 = 休止。自编小段循环。 */
const MELODY: string = (
  '5 5 6 1+ 6 5 3 0 ' +
  '3 3 5 6 5 3 2 0 ' +
  '5 5 6 1+ 6 5 3 0 ' +
  '2 3 5 3 2 1 1 0 ' +
  '6 6 5 6 1+ 6 5 3 ' +
  '5 6 5 3 2 3 5 0 ' +
  '3+ 3+ 2+ 1+ 6 1+ 2+ 0 ' +
  '1+ 6 5 6 5 3 1 0'
).trim();
const BPM = 118;
const BEAT = 60 / BPM; // 一拍秒数（每格半拍 → 实际 16 分格）

const NOTE_SEMITONE: Record<string, number> = { '1': 0, '2': 2, '3': 4, '4': 5, '5': 7, '6': 9, '7': 11 };

function noteHz(token: string): number | null {
  if (token === '0') return null;
  let oct = 0;
  let key = token;
  if (key.startsWith('+')) { oct = 1; key = key.slice(1); }
  else if (key.startsWith('-')) { oct = -1; key = key.slice(1); }
  const semi = NOTE_SEMITONE[key] ?? 0;
  // C4 = 261.63，旋律落在 C5 附近，玩具琴的亮
  return 261.63 * Math.pow(2, (semi + oct * 12) / 12) * 2;
}

export class RideAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private timer: number | null = null;
  private nextNoteTime = 0;
  private stepIdx = 0;
  private steps: Array<{ hz: number | null; beats: number }> = [];
  private muted = false;
  private playing = false;
  private started = false;

  constructor() {
    // 预解析旋律为 (频率, 时值)
    const tokens = MELODY.split(/\s+/);
    for (let i = 0; i < tokens.length; i++) {
      const hz = noteHz(tokens[i]);
      let beats = 1; // 以半拍为格
      // 连续相同合并为长音
      while (i + 1 < tokens.length && tokens[i + 1] === '~') { beats++; i++; }
      this.steps.push({ hz, beats });
    }
  }

  /** 必须在用户手势里调用。幂等。 */
  start(): void {
    if (this.started) {
      void this.ctx?.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.started = true;
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.6;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 6;
    master.connect(comp);
    comp.connect(ctx.destination);
    this.master = master;
    const musicGain = ctx.createGain();
    musicGain.gain.value = 0.0;
    musicGain.connect(master);
    this.musicGain = musicGain;
  }

  get ready(): boolean { return this.started && this.ctx !== null; }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.6, this.ctx.currentTime, 0.05);
    }
  }

  isMuted(): boolean { return this.muted; }

  /** 投币音：叮——叮！两声金属脆响 */
  coin(): void {
    this.start();
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return;
    const t0 = ctx.currentTime + 0.01;
    for (const [i, f] of [2350, 3150].entries()) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t0 + i * 0.13);
      osc.frequency.exponentialRampToValueAtTime(f * 0.82, t0 + i * 0.13 + 0.3);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0 + i * 0.13);
      g.gain.exponentialRampToValueAtTime(0.35, t0 + i * 0.13 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.13 + 0.34);
      osc.connect(g);
      g.connect(master);
      osc.start(t0 + i * 0.13);
      osc.stop(t0 + i * 0.13 + 0.36);
    }
    // 机械咔哒
    const click = ctx.createOscillator();
    click.type = 'square';
    click.frequency.value = 190;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.18, t0);
    cg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.05);
    click.connect(cg);
    cg.connect(master);
    click.start(t0);
    click.stop(t0 + 0.06);
  }

  /** 起音乐（循环）。再次投币可以让音量顶一下。 */
  playMusic(): void {
    this.start();
    const ctx = this.ctx;
    if (!ctx || !this.musicGain) return;
    this.musicGain.gain.setTargetAtTime(0.5, ctx.currentTime, 0.4);
    if (this.playing) return;
    this.playing = true;
    this.nextNoteTime = ctx.currentTime + 0.1;
    this.stepIdx = 0;
    this.timer = window.setInterval(() => this.scheduler(), 40);
  }

  stopMusic(): void {
    this.playing = false;
    if (this.timer !== null) { clearInterval(this.timer); this.timer = null; }
    if (this.ctx && this.musicGain) this.musicGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2);
  }

  dispose(): void {
    this.stopMusic();
    void this.ctx?.close();
    this.ctx = null;
    this.started = false;
  }

  /** 前瞻式调度：每 40ms 排出未来 0.2s 的音 */
  private scheduler(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    while (this.nextNoteTime < ctx.currentTime + 0.22) {
      const step = this.steps[this.stepIdx % this.steps.length];
      this.scheduleStep(step.hz, step.beats, this.nextNoteTime);
      this.nextNoteTime += step.beats * (BEAT / 2);
      this.stepIdx++;
    }
  }

  /** 一格旋律：玩具琴方波 + 快衰减 + 微失谐，配上低音与沙锤 */
  private scheduleStep(hz: number | null, beats: number, t: number): void {
    const ctx = this.ctx;
    const bus = this.musicGain;
    if (!ctx || !bus) return;
    const dur = beats * (BEAT / 2);
    // 磁带抖晃：全局缓慢漂移
    const wow = 1 + Math.sin(t * 1.3) * 0.004;

    if (hz !== null) {
      // 主旋律：方波，玩具琴的薄
      const osc = ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(hz * wow, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.16, t + 0.012);
      g.gain.setValueAtTime(0.13, t + dur * 0.6);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.98);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 3200;
      osc.connect(lp);
      lp.connect(g);
      g.connect(bus);
      osc.start(t);
      osc.stop(t + dur + 0.02);
      // 高八度薄薄叠一层，像劣质琴的泛音漏音
      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(hz * 2 * wow, t);
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.0001, t);
      g2.gain.exponentialRampToValueAtTime(0.05, t + 0.01);
      g2.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.7);
      osc2.connect(g2);
      g2.connect(bus);
      osc2.start(t);
      osc2.stop(t + dur);
    }

    const beatIdx = Math.round(t / (BEAT / 2));
    // 低音：每两格一根
    if (beatIdx % 2 === 0) {
      const bassTab = [130.81, 130.81, 174.61, 98, 146.83, 98, 164.81, 130.81];
      const bf = bassTab[(beatIdx / 2) % 8] * wow;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(bf, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.2, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + BEAT * 0.85);
      osc.connect(g);
      g.connect(bus);
      osc.start(t);
      osc.stop(t + BEAT);
    }
    // 沙锤：每两格一次，弱起
    if (beatIdx % 4 === 2) {
      const len = Math.floor(ctx.sampleRate * 0.05);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 6000;
      const g = ctx.createGain();
      g.gain.value = 0.1;
      src.connect(hp);
      hp.connect(g);
      g.connect(bus);
      src.start(t);
    }
  }
}
