import type { SongId, SpeedMode } from './types.ts';

interface NoteStep {
  lead: number; // MIDI note, 0 = rest
  bass: number; // MIDI note, 0 = rest
  dur: number;  // duration in eighth-note ticks
  perc: boolean;
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// Public-domain melodies arranged in nostalgic 2000s Chinese kiddie-ride style (C major)
const SONGS: Record<SongId, { bpm: number; steps: NoteStep[] }> = {
  // 《两只老虎》 (Frère Jacques)
  tigers: {
    bpm: 118,
    steps: [
      { lead: 72, bass: 48, dur: 2, perc: true },
      { lead: 74, bass: 0, dur: 2, perc: false },
      { lead: 76, bass: 55, dur: 2, perc: true },
      { lead: 72, bass: 0, dur: 2, perc: false },

      { lead: 72, bass: 48, dur: 2, perc: true },
      { lead: 74, bass: 0, dur: 2, perc: false },
      { lead: 76, bass: 55, dur: 2, perc: true },
      { lead: 72, bass: 0, dur: 2, perc: false },

      { lead: 76, bass: 53, dur: 2, perc: true },
      { lead: 77, bass: 0, dur: 2, perc: false },
      { lead: 79, bass: 48, dur: 4, perc: true },

      { lead: 76, bass: 53, dur: 2, perc: true },
      { lead: 77, bass: 0, dur: 2, perc: false },
      { lead: 79, bass: 48, dur: 4, perc: true },

      { lead: 79, bass: 55, dur: 1, perc: true },
      { lead: 81, bass: 0, dur: 1, perc: false },
      { lead: 79, bass: 52, dur: 1, perc: false },
      { lead: 77, bass: 0, dur: 1, perc: false },
      { lead: 76, bass: 48, dur: 2, perc: true },
      { lead: 72, bass: 0, dur: 2, perc: false },

      { lead: 79, bass: 55, dur: 1, perc: true },
      { lead: 81, bass: 0, dur: 1, perc: false },
      { lead: 79, bass: 52, dur: 1, perc: false },
      { lead: 77, bass: 0, dur: 1, perc: false },
      { lead: 76, bass: 48, dur: 2, perc: true },
      { lead: 72, bass: 0, dur: 2, perc: false },

      { lead: 72, bass: 48, dur: 2, perc: true },
      { lead: 67, bass: 55, dur: 2, perc: false },
      { lead: 72, bass: 48, dur: 4, perc: true },

      { lead: 72, bass: 48, dur: 2, perc: true },
      { lead: 67, bass: 55, dur: 2, perc: false },
      { lead: 72, bass: 48, dur: 4, perc: true },
    ],
  },

  // 《洋娃娃和小熊跳舞》
  doll: {
    bpm: 124,
    steps: [
      { lead: 72, bass: 48, dur: 1, perc: true },
      { lead: 74, bass: 0, dur: 1, perc: false },
      { lead: 76, bass: 55, dur: 1, perc: true },
      { lead: 77, bass: 0, dur: 1, perc: false },
      { lead: 79, bass: 48, dur: 2, perc: true },
      { lead: 79, bass: 55, dur: 2, perc: false },

      { lead: 79, bass: 53, dur: 1, perc: true },
      { lead: 77, bass: 0, dur: 1, perc: false },
      { lead: 76, bass: 48, dur: 1, perc: true },
      { lead: 74, bass: 0, dur: 1, perc: false },
      { lead: 76, bass: 55, dur: 2, perc: true },
      { lead: 72, bass: 48, dur: 2, perc: false },

      { lead: 74, bass: 55, dur: 1, perc: true },
      { lead: 74, bass: 0, dur: 1, perc: false },
      { lead: 74, bass: 50, dur: 1, perc: true },
      { lead: 76, bass: 0, dur: 1, perc: false },
      { lead: 77, bass: 53, dur: 2, perc: true },
      { lead: 76, bass: 48, dur: 2, perc: false },

      { lead: 74, bass: 55, dur: 1, perc: true },
      { lead: 74, bass: 0, dur: 1, perc: false },
      { lead: 76, bass: 55, dur: 1, perc: true },
      { lead: 74, bass: 0, dur: 1, perc: false },
      { lead: 72, bass: 48, dur: 4, perc: true },
    ],
  },

  // 《小星星》 (Twinkle Twinkle Little Star)
  star: {
    bpm: 106,
    steps: [
      { lead: 72, bass: 48, dur: 2, perc: true },
      { lead: 72, bass: 0, dur: 2, perc: false },
      { lead: 79, bass: 55, dur: 2, perc: true },
      { lead: 79, bass: 0, dur: 2, perc: false },
      { lead: 81, bass: 53, dur: 2, perc: true },
      { lead: 81, bass: 0, dur: 2, perc: false },
      { lead: 79, bass: 48, dur: 4, perc: true },

      { lead: 77, bass: 53, dur: 2, perc: true },
      { lead: 77, bass: 0, dur: 2, perc: false },
      { lead: 76, bass: 48, dur: 2, perc: true },
      { lead: 76, bass: 0, dur: 2, perc: false },
      { lead: 74, bass: 55, dur: 2, perc: true },
      { lead: 74, bass: 0, dur: 2, perc: false },
      { lead: 72, bass: 48, dur: 4, perc: true },

      { lead: 79, bass: 55, dur: 2, perc: true },
      { lead: 79, bass: 0, dur: 2, perc: false },
      { lead: 77, bass: 53, dur: 2, perc: true },
      { lead: 77, bass: 0, dur: 2, perc: false },
      { lead: 76, bass: 48, dur: 2, perc: true },
      { lead: 76, bass: 0, dur: 2, perc: false },
      { lead: 74, bass: 55, dur: 4, perc: true },

      { lead: 79, bass: 55, dur: 2, perc: true },
      { lead: 79, bass: 0, dur: 2, perc: false },
      { lead: 77, bass: 53, dur: 2, perc: true },
      { lead: 77, bass: 0, dur: 2, perc: false },
      { lead: 76, bass: 48, dur: 2, perc: true },
      { lead: 76, bass: 0, dur: 2, perc: false },
      { lead: 74, bass: 55, dur: 4, perc: true },
    ],
  },
};

function makeSoftClipCurve(): Float32Array<ArrayBuffer> {
  const n = 256;
  const buf = new ArrayBuffer(n * 4);
  const curve = new Float32Array(buf);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = Math.tanh(x * 1.65);
  }
  return curve;
}

function buildPalaceImpulseResponse(ctx: AudioContext, duration = 3.2): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * duration);
  const buffer = ctx.createBuffer(2, length, sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const t = i / sampleRate;
      const env = Math.exp(-t * 1.45) * (t < 0.04 ? t / 0.04 : 1);
      const white = Math.random() * 2 - 1;
      // Warm palace stone absorption lowpass
      lp = lp * 0.72 + white * 0.28;
      // Early reflection taps
      const early =
        i === Math.floor(sampleRate * 0.032) ||
        i === Math.floor(sampleRate * 0.078) ||
        i === Math.floor(sampleRate * 0.145)
          ? 0.45
          : 0;
      data[i] = (lp * env + early) * 0.65;
    }
  }
  return buffer;
}

export class KiddieRideAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private speakerBus: GainNode | null = null;
  private motorOsc: OscillatorNode | null = null;
  private motorGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private enabled = false;
  private songId: SongId = 'tigers';
  private speedMode: SpeedMode = 'classic';

  private stepIdx = 0;
  private nextStepTime = 0;
  private lastCreakCycle = -1;

  isOn(): boolean {
    return this.enabled;
  }

  getSong(): SongId {
    return this.songId;
  }

  setSong(id: SongId): void {
    if (this.songId !== id) {
      this.songId = id;
      this.stepIdx = 0;
      if (this.ctx) {
        this.nextStepTime = this.ctx.currentTime + 0.05;
      }
    }
  }

  setSpeed(mode: SpeedMode): void {
    this.speedMode = mode;
  }

  toggle(): boolean {
    this.enabled = !this.enabled;
    if (this.enabled) {
      this.ensureInitialized();
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(0.72, this.ctx.currentTime, 0.05);
        this.nextStepTime = Math.max(this.nextStepTime, this.ctx.currentTime + 0.04);
      }
    } else if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(0.0, this.ctx.currentTime, 0.04);
      if (this.motorGain) {
        this.motorGain.gain.setTargetAtTime(0.0, this.ctx.currentTime, 0.04);
      }
    }
    return this.enabled;
  }

  enableFromGesture(): void {
    if (!this.enabled) {
      this.toggle();
    } else {
      this.ensureInitialized();
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
    }
  }

  private ensureInitialized(): void {
    if (this.ctx || typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = this.enabled ? 0.72 : 0.0;
    master.connect(ctx.destination);
    this.masterGain = master;

    // Hollow-plastic speaker bus (bandpass + resonant peak + soft clip)
    const speakerIn = ctx.createGain();
    speakerIn.gain.value = 0.85;
    this.speakerBus = speakerIn;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 210;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 4600;

    const peak = ctx.createBiquadFilter();
    peak.type = 'peaking';
    peak.frequency.value = 1350;
    peak.Q.value = 2.6;
    peak.gain.value = 5.5;

    const shaper = ctx.createWaveShaper();
    shaper.curve = makeSoftClipCurve();

    const dryGain = ctx.createGain();
    dryGain.gain.value = 0.52;

    // Parallel Dreamcore Qin Palace Convolver Reverb
    const convolver = ctx.createConvolver();
    convolver.buffer = buildPalaceImpulseResponse(ctx, 3.2);
    const wetGain = ctx.createGain();
    wetGain.gain.value = 0.46;

    speakerIn.connect(hp);
    hp.connect(lp);
    lp.connect(peak);
    peak.connect(shaper);

    shaper.connect(dryGain);
    dryGain.connect(master);

    shaper.connect(convolver);
    convolver.connect(wetGain);
    wetGain.connect(master);

    // Precompute short noise buffer for lo-fi toy percussion
    const nBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.12), ctx.sampleRate);
    const nData = nBuf.getChannelData(0);
    for (let i = 0; i < nData.length; i++) {
      nData[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = nBuf;

    // Continuous mechanical motor hum
    const mOsc = ctx.createOscillator();
    mOsc.type = 'sawtooth';
    mOsc.frequency.value = 56;
    const mFilter = ctx.createBiquadFilter();
    mFilter.type = 'lowpass';
    mFilter.frequency.value = 125;
    const mGain = ctx.createGain();
    mGain.gain.value = 0.0;
    mOsc.connect(mFilter);
    mFilter.connect(mGain);
    mGain.connect(master);
    mOsc.start();

    this.motorOsc = mOsc;
    this.motorGain = mGain;
    this.nextStepTime = ctx.currentTime + 0.06;
  }

  playCoinInsert(): void {
    this.ensureInitialized();
    const ctx = this.ctx;
    const master = this.masterGain;
    if (!ctx || !master) return;
    if (ctx.state === 'suspended') void ctx.resume();

    const now = ctx.currentTime;
    // Crisp 1-Yuan coin metallic clinks
    const clinks = [
      { t: 0.0, f: 2450, dur: 0.11, g: 0.28 },
      { t: 0.065, f: 4120, dur: 0.14, g: 0.24 },
      { t: 0.14, f: 1840, dur: 0.12, g: 0.20 },
    ];
    for (const c of clinks) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(c.f, now + c.t);
      osc.frequency.exponentialRampToValueAtTime(c.f * 0.92, now + c.t + c.dur);
      gain.gain.setValueAtTime(c.g, now + c.t);
      gain.gain.exponentialRampToValueAtTime(0.001, now + c.t + c.dur);
      osc.connect(gain);
      gain.connect(master);
      osc.start(now + c.t);
      osc.stop(now + c.t + c.dur + 0.01);
    }

    // Startup cheerful 4-note toy chime arpeggio
    const arp = [72, 76, 79, 84];
    arp.forEach((midi, idx) => {
      this.triggerBellVoice(midiToFreq(midi), now + 0.22 + idx * 0.075, 0.24, 0.22);
    });
  }

  private triggerLeadVoice(freq: number, startTime: number, dur: number, warbleCents: number): void {
    const ctx = this.ctx;
    const bus = this.speakerBus;
    if (!ctx || !bus) return;

    const detuneFactor = Math.pow(2, warbleCents / 1200);
    const f = freq * detuneFactor;

    const sq = ctx.createOscillator();
    sq.type = 'square';
    sq.frequency.setValueAtTime(f, startTime);

    const tri = ctx.createOscillator();
    tri.type = 'triangle';
    tri.frequency.setValueAtTime(f * 2.0, startTime);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, startTime);
    env.gain.linearRampToValueAtTime(0.14, startTime + 0.012);
    env.gain.exponentialRampToValueAtTime(0.075, startTime + dur * 0.55);
    env.gain.exponentialRampToValueAtTime(0.001, startTime + dur * 0.92);

    sq.connect(env);
    tri.connect(env);
    env.connect(bus);

    sq.start(startTime);
    tri.start(startTime);
    sq.stop(startTime + dur);
    tri.stop(startTime + dur);
  }

  private triggerBellVoice(freq: number, startTime: number, dur: number, gainAmp = 0.11): void {
    const ctx = this.ctx;
    const bus = this.speakerBus;
    if (!ctx || !bus) return;

    const carrier = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modGain = ctx.createGain();
    const env = ctx.createGain();

    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(freq, startTime);
    mod.type = 'sine';
    mod.frequency.setValueAtTime(freq * 3.5, startTime);
    modGain.gain.setValueAtTime(freq * 0.9, startTime);
    modGain.gain.exponentialRampToValueAtTime(1.0, startTime + dur * 0.4);

    env.gain.setValueAtTime(0.001, startTime);
    env.gain.linearRampToValueAtTime(gainAmp, startTime + 0.006);
    env.gain.exponentialRampToValueAtTime(0.001, startTime + dur);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(env);
    env.connect(bus);

    mod.start(startTime);
    carrier.start(startTime);
    mod.stop(startTime + dur + 0.01);
    carrier.stop(startTime + dur + 0.01);
  }

  private triggerBassVoice(freq: number, startTime: number, dur: number): void {
    const ctx = this.ctx;
    const bus = this.speakerBus;
    if (!ctx || !bus) return;

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, startTime);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, startTime);
    env.gain.linearRampToValueAtTime(0.18, startTime + 0.015);
    env.gain.exponentialRampToValueAtTime(0.001, startTime + dur * 0.85);

    osc.connect(env);
    env.connect(bus);
    osc.start(startTime);
    osc.stop(startTime + dur);
  }

  private triggerPerc(startTime: number): void {
    const ctx = this.ctx;
    const bus = this.speakerBus;
    if (!ctx || !bus || !this.noiseBuffer) return;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 3200;
    bp.Q.value = 1.8;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.09, startTime);
    env.gain.exponentialRampToValueAtTime(0.001, startTime + 0.065);

    src.connect(bp);
    bp.connect(env);
    env.connect(bus);
    src.start(startTime);
    src.stop(startTime + 0.07);
  }

  private triggerSpringCreak(): void {
    const ctx = this.ctx;
    const master = this.masterGain;
    if (!ctx || !master) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const bp = ctx.createBiquadFilter();
    const env = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.linearRampToValueAtTime(165, now + 0.14);

    bp.type = 'bandpass';
    bp.frequency.value = 680;
    bp.Q.value = 5.0;

    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.025, now + 0.03);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    osc.connect(bp);
    bp.connect(env);
    env.connect(master);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  update(time: number, crankAngle: number): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;

    const isPaused = this.speedMode === 'paused';
    const speedTempo =
      this.speedMode === 'chill' ? 0.85 : this.speedMode === 'turbo' ? 1.32 : 1.0;

    // Motor hum & rhythmic spring creak
    if (this.motorGain && this.motorOsc) {
      const targetMotor = isPaused ? 0.0 : 0.036 * speedTempo;
      this.motorGain.gain.setTargetAtTime(targetMotor, this.ctx.currentTime, 0.08);
      this.motorOsc.frequency.setTargetAtTime(52 * speedTempo, this.ctx.currentTime, 0.08);
    }

    if (!isPaused) {
      const creakCycle = Math.floor(crankAngle / Math.PI);
      if (creakCycle !== this.lastCreakCycle) {
        this.lastCreakCycle = creakCycle;
        if (Math.abs(creakCycle) % 2 === 0) {
          this.triggerSpringCreak();
        }
      }
    }

    // Lookahead music scheduler
    const song = SONGS[this.songId];
    const eighthSec = (60 / (song.bpm * speedTempo)) * 0.5;
    const now = this.ctx.currentTime;

    if (this.nextStepTime < now - 0.35) {
      this.nextStepTime = now + 0.02;
    }

    while (this.nextStepTime < now + 0.16) {
      const step = song.steps[this.stepIdx % song.steps.length];
      const durSec = step.dur * eighthSec;
      const warble = Math.sin(time * 3.4) * 5.5;

      if (step.lead > 0) {
        const f = midiToFreq(step.lead);
        this.triggerLeadVoice(f, this.nextStepTime, durSec, warble);
        this.triggerBellVoice(f * 2, this.nextStepTime, Math.min(0.28, durSec * 1.1));
      }
      if (step.bass > 0) {
        this.triggerBassVoice(midiToFreq(step.bass), this.nextStepTime, durSec);
      }
      if (step.perc) {
        this.triggerPerc(this.nextStepTime);
      }

      this.nextStepTime += durSec;
      this.stepIdx = (this.stepIdx + 1) % song.steps.length;
    }
  }

  dispose(): void {
    if (this.motorOsc) {
      try {
        this.motorOsc.stop();
      } catch {
        // ignore
      }
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
