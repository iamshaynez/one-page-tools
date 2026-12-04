/**
 * 《始皇帝的摇摇车》音频 — 纯 Web Audio 合成，用户手势后解锁。
 *
 * 八音盒：正弦主音 + 2.756 倍泛音，音色带随机失谐，过反馈延迟做出
 *        殿堂里空旷的回声；长音下垫一个低八度三角波当「琴箱」。
 * 马达：锯齿波过低通，摇频的 LFO 做出「推背」的吞吐感。
 * 投币：两声金属叮 + 低频闷响。
 */
import { MELODY, MELODY_EIGHTHS, MUSIC_EIGHTH, noteFreq } from './qinride-core';

export interface QinrideAudio {
  /** 必须在用户手势里调用一次 */
  unlock(): void;
  setRunning(on: boolean): void;
  setMuted(m: boolean): void;
  coin(): void;
  blip(): void;
  /** 每帧调用：推进调度器 */
  tick(): void;
  /** kind='loop' 走灯相位（整段旋律 0–1），kind='eighth' 每个八分音符 0–1；未播放返回 -1 */
  phase(kind: 'loop' | 'eighth'): number;
  playing(): boolean;
  dispose(): void;
}

export function createQinrideAudio(): QinrideAudio {
  let ac: AudioContext | null = null;
  let master: GainNode | null = null;
  let musicBus: GainNode | null = null;
  let motorGain: GainNode | null = null;
  let motorLfoGain: GainNode | null = null;
  let motorLfo: OscillatorNode | null = null;
  let echoWet: GainNode | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  const live: AudioScheduledSourceNode[] = [];

  let started = false;
  let running = false;
  let muted = false;
  let disposed = false;
  let loopStart = 0;
  let nextNoteIdx = 0;
  let nextNoteTime = 0;
  let panFlip = 1;

  function ensure(): AudioContext | null {
    if (ac) return ac;
    if (typeof window === 'undefined') return null;
    const Context = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Context) return null;
    ac = new Context();

    master = ac.createGain();
    master.gain.value = muted ? 0 : 1;
    master.connect(ac.destination);

    musicBus = ac.createGain();
    musicBus.gain.value = 0;

    // 殿堂回声：单反馈延迟
    const delay = ac.createDelay(1);
    delay.delayTime.value = 0.163;
    const fb = ac.createGain();
    fb.gain.value = 0.3;
    const fbFilter = ac.createBiquadFilter();
    fbFilter.type = 'lowpass';
    fbFilter.frequency.value = 2400;
    echoWet = ac.createGain();
    echoWet.gain.value = 0.2;
    musicBus.connect(master);
    musicBus.connect(delay);
    delay.connect(fbFilter);
    fbFilter.connect(fb);
    fb.connect(delay);
    delay.connect(echoWet);
    echoWet.connect(master);

    // 马达：锯齿 + 低通 + 摇频 LFO
    const motor = ac.createOscillator();
    motor.type = 'sawtooth';
    motor.frequency.value = 44;
    const motorFilter = ac.createBiquadFilter();
    motorFilter.type = 'lowpass';
    motorFilter.frequency.value = 240;
    motorFilter.Q.value = 0.8;
    motorGain = ac.createGain();
    motorGain.gain.value = 0;
    motorLfo = ac.createOscillator();
    motorLfo.type = 'sine';
    motorLfo.frequency.value = 0.52;
    motorLfoGain = ac.createGain();
    motorLfoGain.gain.value = 0.05;
    motorLfo.connect(motorLfoGain);
    motorLfoGain.connect(motorGain.gain);
    motor.connect(motorFilter);
    motorFilter.connect(motorGain);
    motorGain.connect(master);
    motor.start();
    motorLfo.start();
    live.push(motor, motorLfo);

    // 噪声缓冲（投币闷响）
    noiseBuffer = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.3), ac.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    return ac;
  }

  /** 八音盒铃音：主音 + 金属泛音，快速起音、指数衰减 */
  function bell(freq: number, when: number, dur: number, velocity: number): void {
    if (!ac || !musicBus) return;
    const detune = (Math.random() - 0.5) * 12;
    const g = ac.createGain();
    const pan = ac.createStereoPanner();
    panFlip = -panFlip;
    pan.pan.value = 0.32 * panFlip;
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(velocity, when + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0004, when + dur);
    g.connect(pan);
    pan.connect(musicBus);

    const o1 = ac.createOscillator();
    o1.type = 'sine';
    o1.frequency.value = freq;
    o1.detune.value = detune;
    const o2 = ac.createOscillator();
    o2.type = 'sine';
    o2.frequency.value = freq * 2.756;
    const g2 = ac.createGain();
    g2.gain.value = 0.15;
    o1.connect(g);
    o2.connect(g2);
    g2.connect(g);
    o1.start(when);
    o2.start(when);
    o1.stop(when + dur + 0.05);
    o2.stop(when + dur + 0.05);
    live.push(o1, o2);
  }

  /** 长音下面的「琴箱」低音 */
  function bass(freq: number, when: number, dur: number): void {
    if (!ac || !musicBus) return;
    const o = ac.createOscillator();
    o.type = 'triangle';
    o.frequency.value = freq / 2;
    const g = ac.createGain();
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(0.09, when + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0004, when + dur * 1.6);
    o.connect(g);
    g.connect(musicBus);
    o.start(when);
    o.stop(when + dur * 1.6 + 0.05);
    live.push(o);
  }

  function schedule(): void {
    if (!ac || !running) return;
    const horizon = ac.currentTime + 0.3;
    const loopDur = MELODY_EIGHTHS * MUSIC_EIGHTH;
    while (nextNoteTime < horizon) {
      const note = MELODY[nextNoteIdx % MELODY.length];
      const dur = note.d * MUSIC_EIGHTH;
      if (note.s !== -100) {
        const f = noteFreq(note.s);
        bell(f, nextNoteTime, Math.min(0.9, 0.32 + note.d * 0.14), note.d > 1 ? 0.3 : 0.24);
        if (note.d > 1) bass(f, nextNoteTime, dur);
      }
      nextNoteTime += dur;
      nextNoteIdx++;
      if (nextNoteIdx % MELODY.length === 0) nextNoteTime += loopDur * 0.08; // 乐句之间换一口气
    }
  }

  function ramp(param: GainNode, value: number, seconds: number): void {
    if (!ac) return;
    const g = param.gain;
    g.cancelScheduledValues(ac.currentTime);
    g.setValueAtTime(Math.max(0.0001, g.value), ac.currentTime);
    g.linearRampToValueAtTime(value, ac.currentTime + seconds);
  }

  return {
    unlock() {
      if (started || disposed) return;
      const ctx = ensure();
      if (!ctx) return;
      started = true;
      if (ctx.state === 'suspended') void ctx.resume();
    },
    setRunning(on: boolean) {
      if (disposed || !ac || !musicBus || !motorGain || !ac) return;
      if (on === running) return;
      running = on;
      if (on) {
        // 马达先窜上来，再稳住；音乐随后进
        ramp(motorGain, 0.24, 0.3);
        motorGain.gain.setValueAtTime(0.24, ac.currentTime + 0.3);
        motorGain.gain.linearRampToValueAtTime(0.13, ac.currentTime + 1.4);
        ramp(musicBus, 0.85, 0.8);
        nextNoteIdx = 0;
        nextNoteTime = ac.currentTime + 0.45;
        loopStart = nextNoteTime;
        if (motorLfo) motorLfo.frequency.setTargetAtTime(0.52, ac.currentTime, 0.3);
      } else {
        ramp(motorGain, 0, 1.2);
        ramp(musicBus, 0, 1.6);
      }
    },
    setMuted(m: boolean) {
      muted = m;
      if (master && ac) ramp(master, m ? 0 : 1, 0.25);
    },
    coin() {
      if (!ac || !master || disposed) return;
      const now = ac.currentTime;
      for (const [f, at, vel] of [[2093, 0, 0.12], [2637, 0.055, 0.09]] as const) {
        const o = ac.createOscillator();
        o.type = 'square';
        o.frequency.value = f;
        const g = ac.createGain();
        g.gain.setValueAtTime(vel, now + at);
        g.gain.exponentialRampToValueAtTime(0.0004, now + at + 0.09);
        o.connect(g);
        g.connect(master);
        o.start(now + at);
        o.stop(now + at + 0.12);
        live.push(o);
      }
      if (noiseBuffer) {
        const src = ac.createBufferSource();
        src.buffer = noiseBuffer;
        const filter = ac.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 160;
        const g = ac.createGain();
        g.gain.setValueAtTime(0.5, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
        src.connect(filter);
        filter.connect(g);
        g.connect(master);
        src.start(now);
        live.push(src);
      }
    },
    blip() {
      if (!ac || !master || disposed) return;
      const now = ac.currentTime;
      const o = ac.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(660, now);
      o.frequency.exponentialRampToValueAtTime(880, now + 0.06);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.08, now);
      g.gain.exponentialRampToValueAtTime(0.0004, now + 0.09);
      o.connect(g);
      g.connect(master);
      o.start(now);
      o.stop(now + 0.1);
      live.push(o);
    },
    tick() {
      if (!started || disposed || !ac) return;
      schedule();
    },
    phase(kind: 'loop' | 'eighth') {
      if (!ac || !running || !started) return -1;
      const elapsed = Math.max(0, ac.currentTime - loopStart);
      const eighths = elapsed / MUSIC_EIGHTH;
      if (kind === 'eighth') return eighths - Math.floor(eighths);
      const loopLen = MELODY_EIGHTHS + MELODY.length * 0.08;
      return (eighths % loopLen) / loopLen;
    },
    playing() {
      return started && running && !!ac && ac.state === 'running' && !muted;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      running = false;
      for (const s of live) { try { s.stop(); } catch { /* 已停 */ } }
      live.length = 0;
      if (ac) void ac.close().catch(() => {});
      ac = null;
    },
  };
}
