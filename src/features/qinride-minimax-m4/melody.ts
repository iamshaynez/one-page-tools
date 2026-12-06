/**
 * 《始皇帝的摇摇车》MiniMax M4 版 — 儿歌旋律（纯数据，不碰 WebAudio）
 *
 * 一段八小节、C 大调五声音阶的原创小调子：两只老虎式的「同音反复 + 级进」，
 * 但不是任何一首现成儿歌。旋律走八音盒音色，低音是「嘭—嚓」的伴奏。
 * 时间单位：八分音符。
 */

/** p = 相对 C5 的半音数；null 为休止；d = 时值（八分音符数） */
export interface Note {
  p: number | null;
  d: number;
}

export const BPM = 132;
export const EIGHTH = 60 / BPM / 2;
export const BEATS_PER_BAR = 4;
export const BARS = 8;

/** 主旋律：每小节 8 个八分音符 */
export const LEAD: readonly Note[] = [
  // 1
  { p: 4, d: 1 }, { p: 4, d: 1 }, { p: 7, d: 1 }, { p: 7, d: 1 }, { p: 9, d: 1 }, { p: 9, d: 1 }, { p: 7, d: 2 },
  // 2
  { p: 4, d: 1 }, { p: 4, d: 1 }, { p: 7, d: 1 }, { p: 7, d: 1 }, { p: 9, d: 1 }, { p: 9, d: 1 }, { p: 7, d: 2 },
  // 3
  { p: 2, d: 1 }, { p: 2, d: 1 }, { p: 4, d: 1 }, { p: 4, d: 1 }, { p: 7, d: 1 }, { p: 7, d: 1 }, { p: 4, d: 2 },
  // 4
  { p: 2, d: 1 }, { p: 2, d: 1 }, { p: 4, d: 1 }, { p: 4, d: 1 }, { p: 2, d: 1 }, { p: 0, d: 1 }, { p: 0, d: 2 },
  // 5
  { p: 4, d: 1 }, { p: 4, d: 1 }, { p: 7, d: 1 }, { p: 7, d: 1 }, { p: 12, d: 1 }, { p: 12, d: 1 }, { p: 9, d: 1 }, { p: 7, d: 1 },
  // 6
  { p: 9, d: 1 }, { p: 9, d: 1 }, { p: 7, d: 1 }, { p: 4, d: 1 }, { p: 7, d: 2 }, { p: null, d: 2 },
  // 7
  { p: 2, d: 1 }, { p: 4, d: 1 }, { p: 7, d: 1 }, { p: 4, d: 1 }, { p: 2, d: 1 }, { p: 0, d: 1 }, { p: 2, d: 1 }, { p: 4, d: 1 },
  // 8
  { p: 0, d: 2 }, { p: 7, d: 2 }, { p: 0, d: 4 },
];

/** 每小节的和声：C C G G C Am G C */
export const CHORDS = ['C', 'C', 'G', 'G', 'C', 'Am', 'G', 'C'] as const;
export type Chord = (typeof CHORDS)[number];

/** 低音：第 1、3 拍；和弦：第 2、4 拍（都相对 C5 的半音数） */
export const CHORD_VOICING: Record<Chord, { bass: number; fifth: number; stab: readonly number[] }> = {
  C: { bass: -36, fifth: -29, stab: [-12, -8, -5] },
  G: { bass: -29, fifth: -33, stab: [-17, -12, -10] },
  Am: { bass: -27, fifth: -31, stab: [-15, -12, -8] },
};

export const BASE_HZ = 523.25; // C5

/** 相对 C5 的半音数 → 频率 */
export function hz(semis: number): number {
  return BASE_HZ * Math.pow(2, semis / 12);
}

export const LEAD_EIGHTHS = LEAD.reduce((sum, n) => sum + n.d, 0);
export const LOOP_EIGHTHS = BARS * BEATS_PER_BAR * 2;
export const LOOP_SECONDS = LOOP_EIGHTHS * EIGHTH;

export type Voice = 'lead' | 'bass' | 'stab' | 'tick';
export interface MusicEvent {
  /** 距循环起点的秒数 */
  t: number;
  voice: Voice;
  /** 该事件的音高（相对 C5 的半音数；tick 为空） */
  semis: readonly number[];
  /** 时值（秒） */
  dur: number;
  /** 力度 0..1 */
  vel: number;
}

/** 展开一个循环的全部事件，按时间排序 */
export function buildTimeline(): MusicEvent[] {
  const ev: MusicEvent[] = [];
  let step = 0;
  for (const n of LEAD) {
    if (n.p !== null) {
      ev.push({ t: step * EIGHTH, voice: 'lead', semis: [n.p], dur: n.d * EIGHTH * 0.92, vel: n.d >= 2 ? 1 : 0.82 });
    }
    step += n.d;
  }
  for (let bar = 0; bar < BARS; bar++) {
    const ch = CHORD_VOICING[CHORDS[bar]];
    const t0 = bar * BEATS_PER_BAR * 2 * EIGHTH;
    const beat = 2 * EIGHTH;
    ev.push({ t: t0, voice: 'bass', semis: [ch.bass], dur: beat * 0.9, vel: 1 });
    ev.push({ t: t0 + 2 * beat, voice: 'bass', semis: [ch.fifth], dur: beat * 0.9, vel: 0.85 });
    ev.push({ t: t0 + beat, voice: 'stab', semis: ch.stab, dur: beat * 0.55, vel: 0.6 });
    ev.push({ t: t0 + 3 * beat, voice: 'stab', semis: ch.stab, dur: beat * 0.55, vel: 0.6 });
    for (let k = 0; k < BEATS_PER_BAR * 2; k++) {
      ev.push({ t: t0 + k * EIGHTH, voice: 'tick', semis: [], dur: 0.05, vel: k % 2 === 0 ? 0.35 : 0.8 });
    }
  }
  ev.sort((a, b) => a.t - b.t);
  return ev;
}
