export interface AudioState {
  enabled: boolean;
  context: AudioContextState | 'uninitialized';
}

type StateListener = (state: AudioState) => void;

/** A tiny original pentatonic music-box loop, synthesized only after a click. */
export class NurseryMusic {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private nextNoteTime = 0;
  private step = 0;
  private active = false;
  private disposed = false;
  private readonly listenerController = new AbortController();
  private readonly listeners = new Set<StateListener>();

  // An original, deliberately simple eight-bar nursery-style pentatonic tune.
  private readonly melody: Array<[number | null, number]> = [
    [72, 1], [76, 1], [79, 1], [76, 1], [74, 1], [72, 1], [69, 2],
    [72, 1], [74, 1], [76, 1], [79, 1], [81, 1], [79, 1], [76, 2],
    [74, 1], [76, 1], [79, 1], [81, 1], [79, 1], [76, 1], [74, 2],
    [72, 1], [69, 1], [67, 1], [69, 1], [72, 2], [null, 1], [67, 1],
    [69, 1], [72, 1], [76, 1], [74, 1], [72, 1], [69, 1], [67, 2],
    [69, 1], [72, 1], [74, 1], [76, 1], [79, 1], [76, 1], [74, 2],
    [72, 1], [74, 1], [76, 1], [79, 1], [81, 1], [79, 1], [76, 2],
    [74, 1], [72, 1], [69, 1], [67, 1], [72, 3], [null, 1],
  ];
  private readonly eighth = 0.185;

  constructor() {
    document.addEventListener('visibilitychange', () => {
      if (!this.active || !this.context) return;
      if (document.hidden) {
        this.stopScheduler();
        void this.context.suspend().then(() => this.emit()).catch(() => {});
      } else {
        void this.context.resume().then(() => {
          if (!this.active || this.disposed) return;
          this.nextNoteTime = this.context?.currentTime ?? 0;
          this.startScheduler();
          this.emit();
        }).catch(() => {
          this.active = false;
          this.emit();
        });
      }
    }, { signal: this.listenerController.signal });
  }

  onChange(listener: StateListener): () => void {
    this.listeners.add(listener);
    listener(this.state());
    return () => this.listeners.delete(listener);
  }

  state(): AudioState {
    return { enabled: this.active, context: this.context?.state ?? 'uninitialized' };
  }

  async toggle(): Promise<boolean> {
    if (this.active) {
      this.active = false;
      this.stopScheduler();
      if (this.context) await this.context.suspend();
      this.emit();
      return false;
    }
    if (!this.context) this.createGraph();
    if (!this.context || !this.master) throw new Error('此浏览器无法启动 Web Audio');
    await this.context.resume();
    this.active = true;
    this.nextNoteTime = this.context.currentTime + 0.04;
    this.step = 0;
    this.master.gain.cancelScheduledValues(this.context.currentTime);
    this.master.gain.setTargetAtTime(0.34, this.context.currentTime, 0.035);
    this.startScheduler();
    this.emit();
    return true;
  }

  private createGraph(): void {
    this.context = new AudioContext({ latencyHint: 'interactive' });
    this.master = this.context.createGain();
    this.master.gain.value = 0;
    const compressor = this.context.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 14;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.18;
    this.master.connect(compressor);
    compressor.connect(this.context.destination);
  }

  private startScheduler(): void {
    this.stopScheduler();
    this.schedule();
    this.timer = setInterval(() => this.schedule(), 45);
  }

  private stopScheduler(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  private schedule(): void {
    if (!this.active || !this.context || this.context.state !== 'running') return;
    while (this.nextNoteTime < this.context.currentTime + 0.18) {
      const [midi, duration] = this.melody[this.step % this.melody.length];
      if (midi !== null) {
        this.pluck(midi, this.nextNoteTime, duration * this.eighth, this.step % 4 === 0 ? 0.18 : 0.125);
        if (this.step % 8 === 0) this.pluck(midi - 24, this.nextNoteTime, this.eighth * 3.5, 0.065, true);
      }
      if (this.step % 2 === 0) this.tick(this.nextNoteTime, this.step % 8 === 0 ? 0.024 : 0.013);
      this.nextNoteTime += duration * this.eighth;
      this.step += 1;
    }
  }

  private pluck(midi: number, at: number, duration: number, level: number, bass = false): void {
    if (!this.context || !this.master) return;
    const frequency = 440 * 2 ** ((midi - 69) / 12);
    const envelope = this.context.createGain();
    const filter = this.context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(bass ? 620 : 3100, at);
    filter.Q.value = 0.45;
    envelope.gain.setValueAtTime(0.0001, at);
    envelope.gain.exponentialRampToValueAtTime(level, at + 0.006);
    envelope.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(0.18, duration * 1.75));
    envelope.connect(filter);
    filter.connect(this.master);
    const fundamental = this.context.createOscillator();
    fundamental.type = bass ? 'sine' : 'triangle';
    fundamental.frequency.setValueAtTime(frequency * 1.003, at);
    fundamental.frequency.exponentialRampToValueAtTime(frequency, at + 0.055);
    fundamental.connect(envelope);
    fundamental.start(at);
    fundamental.stop(at + duration * 1.8 + 0.05);
    if (!bass) {
      const bell = this.context.createOscillator();
      const bellGain = this.context.createGain();
      bell.type = 'sine';
      bell.frequency.value = frequency * 3.01;
      bellGain.gain.setValueAtTime(level * 0.24, at);
      bellGain.gain.exponentialRampToValueAtTime(0.0001, at + 0.19);
      bell.connect(bellGain);
      bellGain.connect(filter);
      bell.start(at);
      bell.stop(at + 0.22);
    }
    fundamental.onended = () => {
      fundamental.disconnect();
      envelope.disconnect();
      filter.disconnect();
    };
  }

  private tick(at: number, level: number): void {
    if (!this.context || !this.master) return;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.type = 'square';
    oscillator.frequency.value = 1850;
    gain.gain.setValueAtTime(level, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.018);
    oscillator.connect(gain);
    gain.connect(this.master);
    oscillator.start(at);
    oscillator.stop(at + 0.02);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  }

  private emit(): void {
    const state = this.state();
    this.listeners.forEach((listener) => listener(state));
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.active = false;
    this.stopScheduler();
    this.listenerController.abort();
    this.listeners.clear();
    if (this.context && this.context.state !== 'closed') await this.context.close();
    this.context = null;
    this.master = null;
  }
}
