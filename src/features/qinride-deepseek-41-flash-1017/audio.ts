/**
 * 全部声音都在 WebAudio 里现场合成：
 * 一只走音的八音盒、旧马达、继电器、投币与混响。
 * 不加载任何音频文件，也不使用可识别的儿歌旋律。
 */

import { mulberry32 } from './kinematics';

/** 原创五声音阶小曲。零是休止，单位是八分音符。 */
const MELODY: readonly number[] = [
  0, 4, 7, 9, 7, 4, 0, 4,
  2, 4, 7, 4, 2, 0, -1, 0,
  4, 7, 9, 12, 9, 7, 4, 2,
  0, 2, 4, 2, 0, -1, 0, -1,
  7, 9, 12, 14, 12, 9, 7, 4,
  2, 4, 7, 9, 7, 4, 2, 0,
  0, -1, 2, 4, 2, 0, -4, 0,
  -1, 0, -1, -1, 0, -1, 0, -1,
];

const MELODY_MIDI = 72; // C5，儿童八音盒的甜区，偏旧、偏薄。

function midiToFrequency(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

type Ctx = AudioContext;

function gainNode(ctx: Ctx, value: number): GainNode {
  const node = ctx.createGain();
  node.gain.value = value;
  return node;
}

export class RideAudio {
  private ctx: Ctx | null = null;
  private master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private motorBus: GainNode | null = null;
  private effectBus: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private reverb: ConvolverNode | null = null;
  private reverbReturn: GainNode | null = null;
  private motorOscillators: OscillatorNode[] = [];
  private motorFilter: BiquadFilterNode | null = null;
  private wow: OscillatorNode | null = null;
  private wowDepth: GainNode | null = null;
  private flutter: OscillatorNode | null = null;
  private flutterDepth: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private activeSources = new Set<AudioScheduledSourceNode>();
  private scheduler = 0;
  private nextNoteAt = 0;
  private melodyIndex = 0;
  private nextRelayAt = 0;
  private lastSpeed = 0;
  private muted = false;
  private disposed = false;
  private paused = false;
  private unlocked = false;

  get isReady(): boolean {
    return this.ctx !== null && this.unlocked;
  }

  get isMuted(): boolean {
    return this.muted;
  }

  async unlock(): Promise<boolean> {
    if (this.disposed) return false;
    if (this.ctx && this.unlocked) {
      if (this.ctx.state === 'suspended' && !this.paused) {
        try {
          await this.ctx.resume();
        } catch {
          return false;
        }
      }
      return this.ctx.state === 'running';
    }
    const AudioCtor = window.AudioContext;
    if (!AudioCtor) return false;
    try {
      const ctx = new AudioCtor({ latencyHint: 'interactive' });
      this.ctx = ctx;
      this.buildGraph(ctx);
      if (ctx.state === 'suspended') await ctx.resume();
      this.unlocked = ctx.state === 'running';
      if (this.unlocked) this.startScheduler();
      return this.unlocked;
    } catch {
      this.ctx = null;
      this.unlocked = false;
      return false;
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    const target = muted || this.paused ? 0.0001 : 0.62;
    this.master.gain.setTargetAtTime(target, now, 0.04);
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    if (!this.ctx) return;
    if (paused) {
      if (this.master) {
        this.master.gain.cancelScheduledValues(this.ctx.currentTime);
        this.master.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.05);
      }
      void this.ctx.suspend().catch(() => {});
    } else {
      void this.ctx.resume().then(() => {
        if (!this.ctx) return;
        this.nextNoteAt = Math.max(this.nextNoteAt, this.ctx.currentTime + 0.2);
        if (this.master) {
          const target = this.muted ? 0.0001 : 0.62;
          this.master.gain.cancelScheduledValues(this.ctx.currentTime);
          this.master.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
        }
      }).catch(() => {});
    }
  }

  insertCoin(): void {
    if (this.disposed) return;
    void this.unlock().then((ready) => {
      if (ready && this.ctx) this.playCoin();
    });
  }

  update(speed: number, coinGlow: number): void {
    if (!this.ctx || !this.motorBus || !this.motorFilter || !this.motorOscillators.length) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const speedTarget = Math.max(0, Math.min(1.15, speed));
    const targetGain = 0.032 + speedTarget * 0.13 + coinGlow * 0.04;
    this.motorBus.gain.setTargetAtTime(targetGain, now, 0.18);
    const base = 42 + speedTarget * 26;
    this.motorOscillators.forEach((oscillator, index) => {
      oscillator.frequency.setTargetAtTime(base * (index === 0 ? 1 : 2.01), now, 0.25);
    });
    this.motorFilter.frequency.setTargetAtTime(160 + speedTarget * 260, now, 0.3);
    if (now >= this.nextRelayAt && (speedTarget > this.lastSpeed + 0.015 || coinGlow > 0.7)) {
      this.nextRelayAt = now + 0.35 + Math.random() * 0.55;
      this.playRelay(0.018 + speedTarget * 0.03);
    }
    this.lastSpeed = speedTarget;
  }

  playRelay(volume = 0.025): void {
    if (!this.ctx || !this.effectBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const length = 0.028;
    const source = ctx.createBufferSource();
    source.buffer = this.getNoiseBuffer(ctx);
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1900;
    band.Q.value = 1.6;
    const env = gainNode(ctx, 0.0001);
    env.gain.exponentialRampToValueAtTime(volume, now + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, now + length);
    source.connect(band).connect(env).connect(this.effectBus);
    source.start(now);
    source.stop(now + length + 0.01);
    this.trackSource(source);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unlocked = false;
    if (this.scheduler) {
      window.clearInterval(this.scheduler);
      this.scheduler = 0;
    }
    for (const source of this.activeSources) {
      try {
        source.stop();
      } catch {
        // 已经结束的源节点无需处理。
      }
      source.disconnect();
    }
    this.activeSources.clear();
    this.motorOscillators.forEach((oscillator) => {
      try {
        oscillator.stop();
      } catch {
        // 忽略重复停止。
      }
      oscillator.disconnect();
    });
    this.motorOscillators = [];
    this.wow?.disconnect();
    this.wowDepth?.disconnect();
    this.flutter?.disconnect();
    this.flutterDepth?.disconnect();
    this.wow = null;
    this.wowDepth = null;
    this.flutter = null;
    this.flutterDepth = null;
    if (this.ctx) {
      this.master?.disconnect();
      this.musicBus?.disconnect();
      this.motorBus?.disconnect();
      this.effectBus?.disconnect();
      this.compressor?.disconnect();
      this.reverb?.disconnect();
      this.reverbReturn?.disconnect();
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.master = null;
    this.musicBus = null;
    this.motorBus = null;
    this.effectBus = null;
    this.compressor = null;
    this.reverb = null;
    this.reverbReturn = null;
    this.motorFilter = null;
    this.noiseBuffer = null;
  }

  private buildGraph(ctx: Ctx): void {
    const master = gainNode(ctx, this.muted ? 0.0001 : 0.62);
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 22;
    compressor.ratio.value = 3;
    compressor.attack.value = 0.006;
    compressor.release.value = 0.22;

    const musicBus = gainNode(ctx, 0.2);
    const motorBus = gainNode(ctx, 0.04);
    const effectBus = gainNode(ctx, 0.22);

    const reverb = ctx.createConvolver();
    const reverbReturn = gainNode(ctx, 0.3);
    reverb.buffer = this.createImpulse(ctx);
    reverbReturn.connect(reverb).connect(master);

    musicBus.connect(master);
    musicBus.connect(reverbReturn);
    effectBus.connect(master);
    effectBus.connect(reverbReturn);
    motorBus.connect(master);
    master.connect(compressor).connect(ctx.destination);

    this.master = master;
    this.compressor = compressor;
    this.musicBus = musicBus;
    this.motorBus = motorBus;
    this.effectBus = effectBus;
    this.reverb = reverb;
    this.reverbReturn = reverbReturn;

    // 低频 LFO 让八音盒轻轻走音。
    const wow = ctx.createOscillator();
    const wowDepth = gainNode(ctx, 4.8);
    wow.type = 'sine';
    wow.frequency.value = 0.37;
    wow.connect(wowDepth);
    wow.start();
    const flutter = ctx.createOscillator();
    const flutterDepth = gainNode(ctx, 1.1);
    flutter.type = 'sine';
    flutter.frequency.value = 5.1;
    flutter.connect(flutterDepth);
    flutter.start();
    this.wow = wow;
    this.wowDepth = wowDepth;
    this.flutter = flutter;
    this.flutterDepth = flutterDepth;
    this.trackSource(wow);
    this.trackSource(flutter);

    this.buildMotor(ctx, motorBus);
  }

  private buildMotor(ctx: Ctx, bus: GainNode): void {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 180;
    filter.Q.value = 1.4;
    const oscA = ctx.createOscillator();
    const oscB = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscB.type = 'square';
    oscA.frequency.value = 46;
    oscB.frequency.value = 92.5;
    const mixB = gainNode(ctx, 0.17);
    const tremolo = ctx.createOscillator();
    const tremoloDepth = gainNode(ctx, 0.012);
    tremolo.frequency.value = 6.3;
    const tremoloTarget = gainNode(ctx, 0.032);
    tremolo.connect(tremoloDepth).connect(bus.gain);
    tremoloTarget.connect(bus.gain);
    oscA.connect(filter);
    oscB.connect(mixB).connect(filter);
    filter.connect(bus);
    oscA.start();
    oscB.start();
    tremolo.start();
    this.trackSource(oscA);
    this.trackSource(oscB);
    this.trackSource(tremolo);
    this.motorOscillators = [oscA, oscB];
    this.motorFilter = filter;
    this.motorBus = bus;
  }

  private startScheduler(): void {
    if (!this.ctx || this.scheduler) return;
    this.nextNoteAt = this.ctx.currentTime + 0.25;
    this.scheduler = window.setInterval(() => this.scheduleAhead(), 90);
    this.scheduleAhead();
  }

  private scheduleAhead(): void {
    if (!this.ctx || !this.unlocked || this.paused) return;
    const ctx = this.ctx;
    const eight = 60 / 92 / 2;
    while (this.nextNoteAt < ctx.currentTime + 0.45) {
      const degree = MELODY[this.melodyIndex % MELODY.length];
      if (degree >= 0) {
        // 数组里存的就是五声音阶的半音偏移：0 2 4 7 9 12 14。
        const midi = MELODY_MIDI + degree;
        this.playMusicBox(this.nextNoteAt, midiToFrequency(midi), 0.7 + (this.melodyIndex % 3) * 0.04);
        // 小曲的低音只在每四拍落一次，像发条盒的第二个音梳。
        if (this.melodyIndex % 8 === 0) {
          this.playMusicBox(this.nextNoteAt, midiToFrequency(midi - 24), 0.28, true);
        }
      }
      this.melodyIndex += 1;
      this.nextNoteAt += eight;
    }
  }

  private playMusicBox(when: number, frequency: number, volume: number, bass = false): void {
    if (!this.ctx || !this.musicBus) return;
    const ctx = this.ctx;
    const fundamental = ctx.createOscillator();
    const overtone = ctx.createOscillator();
    const shimmer = ctx.createOscillator();
    const env = gainNode(ctx, 0.0001);
    const pan = ctx.createStereoPanner();
    pan.pan.value = bass ? -0.35 : (Math.random() - 0.5) * 0.34;
    fundamental.type = 'sine';
    overtone.type = 'sine';
    shimmer.type = 'triangle';
    fundamental.frequency.value = frequency;
    overtone.frequency.value = frequency * 2.003;
    shimmer.frequency.value = frequency * 3.006;
    const overtoneGain = gainNode(ctx, bass ? 0.1 : 0.26);
    const shimmerGain = gainNode(ctx, bass ? 0.018 : 0.062);
    fundamental.connect(env);
    overtone.connect(overtoneGain).connect(env);
    shimmer.connect(shimmerGain).connect(env);
    if (this.wowDepth) {
      this.wowDepth.connect(fundamental.detune);
      const wowDepth = this.wowDepth;
      fundamental.addEventListener('ended', () => {
        try {
          wowDepth.disconnect(fundamental.detune);
        } catch {
          // 节点可能已随音频上下文销毁。
        }
      }, { once: true });
    }
    if (this.flutterDepth) {
      this.flutterDepth.connect(overtone.detune);
      const flutterDepth = this.flutterDepth;
      overtone.addEventListener('ended', () => {
        try {
          flutterDepth.disconnect(overtone.detune);
        } catch {
          // 节点可能已随音频上下文销毁。
        }
      }, { once: true });
    }
    env.connect(pan).connect(this.musicBus);
    const decay = bass ? 2.7 : 1.8 + Math.random() * 0.25;
    const peak = (bass ? 0.09 : 0.11) * volume;
    env.gain.setValueAtTime(0.0001, when);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), when + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, when + decay);
    for (const oscillator of [fundamental, overtone, shimmer]) {
      oscillator.start(when);
      oscillator.stop(when + decay + 0.05);
      this.trackSource(oscillator);
    }
  }

  private playCoin(): void {
    if (!this.ctx || !this.effectBus) return;
    const ctx = this.ctx;
    const start = ctx.currentTime + 0.025;
    // 金属币落入铁盒：两个不协和的共鸣峰，加一段短促噪声。
    [1480, 2210, 2960].forEach((frequency, index) => {
      const osc = ctx.createOscillator();
      const env = gainNode(ctx, 0.0001);
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(frequency, start);
      osc.frequency.exponentialRampToValueAtTime(frequency * 0.94, start + 0.24);
      env.gain.setValueAtTime(0.0001, start + index * 0.045);
      env.gain.exponentialRampToValueAtTime(0.045 / (index + 1), start + 0.006 + index * 0.045);
      env.gain.exponentialRampToValueAtTime(0.0001, start + 0.46 + index * 0.08);
      osc.connect(env).connect(this.effectBus!);
      osc.start(start + index * 0.045);
      osc.stop(start + 0.55 + index * 0.08);
      this.trackSource(osc);
    });
    const clunk = ctx.createOscillator();
    const clunkEnv = gainNode(ctx, 0.0001);
    clunk.type = 'sine';
    clunk.frequency.setValueAtTime(115, start);
    clunk.frequency.exponentialRampToValueAtTime(54, start + 0.18);
    clunkEnv.gain.setValueAtTime(0.0001, start);
    clunkEnv.gain.exponentialRampToValueAtTime(0.11, start + 0.004);
    clunkEnv.gain.exponentialRampToValueAtTime(0.0001, start + 0.24);
    clunk.connect(clunkEnv).connect(this.effectBus!);
    clunk.start(start);
    clunk.stop(start + 0.28);
    this.trackSource(clunk);

    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 900;
    const noiseEnv = gainNode(ctx, 0.0001);
    noiseEnv.gain.setValueAtTime(0.0001, start);
    noiseEnv.gain.exponentialRampToValueAtTime(0.035, start + 0.004);
    noiseEnv.gain.exponentialRampToValueAtTime(0.0001, start + 0.09);
    noise.connect(filter).connect(noiseEnv).connect(this.effectBus);
    noise.start(start);
    noise.stop(start + 0.12);
    this.trackSource(noise);
    // 随后继电器“咔哒”一下，车才开始动。
    const relayAt = start + 0.3;
    window.setTimeout(() => {
      if (!this.disposed) this.playRelay(0.045);
    }, Math.max(0, (relayAt - ctx.currentTime) * 1000));
  }

  private createImpulse(ctx: Ctx): AudioBuffer {
    const duration = 2.8;
    const frames = Math.floor(ctx.sampleRate * duration);
    const impulse = ctx.createBuffer(2, frames, ctx.sampleRate);
    const rng = mulberry32(0x0b1e);
    for (let channel = 0; channel < 2; channel += 1) {
      const data = impulse.getChannelData(channel);
      for (let i = 0; i < frames; i += 1) {
        const t = i / frames;
        const early = i < ctx.sampleRate * 0.055 ? 0 : 1;
        data[i] = (rng() * 2 - 1) * (1 - t) ** 3.2 * early * (channel === 0 ? 0.7 : 0.86);
        data[i] += Math.sin((i / ctx.sampleRate) * (190 + channel * 11)) * (1 - t) ** 6 * 0.006;
      }
    }
    return impulse;
  }

  private getNoiseBuffer(ctx: Ctx): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) return this.noiseBuffer;
    const frames = Math.floor(ctx.sampleRate * 0.8);
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    const rng = mulberry32(0x9a11);
    for (let i = 0; i < frames; i += 1) data[i] = rng() * 2 - 1;
    this.noiseBuffer = buffer;
    return buffer;
  }

  private trackSource(source: AudioScheduledSourceNode): void {
    this.activeSources.add(source);
    source.addEventListener('ended', () => {
      source.disconnect();
      this.activeSources.delete(source);
    }, { once: true });
  }
}