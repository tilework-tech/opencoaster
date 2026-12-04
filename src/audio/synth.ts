import type { AnimalCallVoice } from '../sim/zoo/animal-presentation';
import type { RideCategory } from '../sim/rides/ride-types';
import { rideMusic } from '../sim/rides/ride-music';
import type { RideMusicKey } from '../sim/rides/ride-music';
import { makeRng } from './music/rng';
import { STYLE_LOOPS } from './music/styles';
import type { LoopSpec, Note, Voice } from './music/types';

/** Original, procedurally generated audio. Pure functions: no Web Audio, no randomness outside the seed. */

export type RideMusicStyle = RideMusicKey;
export type MusicStyle = RideMusicStyle | 'park';

const ATTACK_SECONDS: Record<Voice, number> = {
  reed: 0.01,
  pad: 0.05,
  lead: 0.01,
  bass: 0.005,
  pluck: 0.002,
  kick: 0.001,
  hat: 0.001,
  bell: 0.002,
  steel: 0.003,
  snare: 0.001,
  tom: 0.001,
  square: 0.004,
  pulse: 0.004,
  calliope: 0.02,
  drive: 0.004,
};

const RELEASE_SECONDS: Record<Voice, number> = {
  reed: 0.05,
  pad: 0.25,
  lead: 0.12,
  bass: 0.08,
  pluck: 0.25,
  kick: 0.25,
  hat: 0.04,
  bell: 0.8,
  steel: 0.3,
  snare: 0.1,
  tom: 0.2,
  square: 0.06,
  pulse: 0.06,
  calliope: 0.06,
  drive: 0.06,
};

/** Peak level of every rendered loop, so the engine's gains alone set the mix. */
const LOOP_PEAK = 0.5;

function midiFrequency(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

/** RBJ cookbook biquad. Frequencies are clamped below Nyquist so tiny test rates stay finite. */
function biquad(type: 'lowpass' | 'highpass', frequency: number, sampleRate: number): Biquad {
  const f = Math.min(frequency, sampleRate * 0.45);
  const w = (2 * Math.PI * f) / sampleRate;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * Math.SQRT1_2);
  const a0 = 1 + alpha;
  const b0 = type === 'lowpass' ? (1 - cos) / 2 : (1 + cos) / 2;
  const b1 = type === 'lowpass' ? 1 - cos : -(1 + cos);
  return { b0: b0 / a0, b1: b1 / a0, b2: b0 / a0, a1: (-2 * cos) / a0, a2: (1 - alpha) / a0 };
}

function filter(signal: Float64Array, c: Biquad): void {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < signal.length; i++) {
    const x = signal[i]!;
    const y = c.b0 * x + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    signal[i] = y;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
  }
}

function normalize(signal: Float32Array, peak: number): Float32Array {
  let max = 0;
  for (let i = 0; i < signal.length; i++) max = Math.max(max, Math.abs(signal[i]!));
  const scale = max > 0 ? peak / max : 0;
  for (let i = 0; i < signal.length; i++) signal[i] = signal[i]! * scale;
  return signal;
}

/**
 * Turns `loop + crossfade` samples into a buffer whose last sample flows into its first.
 * The first `crossfade` samples blend toward the continuation past the end of the loop.
 */
function seamlessLoop(signal: Float64Array, length: number): Float32Array {
  const crossfade = signal.length - length;
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    if (i >= crossfade) {
      out[i] = signal[i]!;
      continue;
    }
    const w = i / crossfade;
    out[i] = w * signal[i]! + (1 - w) * signal[i + length]!;
  }
  return out;
}

/** Band-limited noise with optional modulation and a crossfade across the loop seam. */
function bandNoise(
  sampleRate: number,
  seconds: number,
  seed: number,
  band: { low: number; high: number },
  shape?: (signal: Float64Array, sampleRate: number, length: number) => void,
): Float32Array {
  const length = Math.round(sampleRate * seconds);
  const crossfade = Math.round(sampleRate * 0.5);
  const rng = makeRng(seed);
  const signal = new Float64Array(length + crossfade);
  for (let i = 0; i < signal.length; i++) signal[i] = rng() * 2 - 1;
  filter(signal, biquad('lowpass', band.high, sampleRate));
  filter(signal, biquad('lowpass', band.high, sampleRate));
  filter(signal, biquad('highpass', band.low, sampleRate));
  shape?.(signal, sampleRate, length);
  return normalize(seamlessLoop(signal, length), LOOP_PEAK);
}

/** Soft, low-passed crowd murmur that swells slowly. Quiet by design; the engine scales it by crowd size. */
export function renderCrowdMurmur(sampleRate: number): Float32Array {
  return bandNoise(sampleRate, 8, 7, { low: 180, high: 1200 }, (signal, rate, length) => {
    const turn = 2 * Math.PI;
    for (let i = 0; i < signal.length; i++) {
      const phase = (turn * i) / length;
      const syllables = Math.max(0, Math.sin(23 * phase + Math.sin(7 * phase)));
      signal[i] *= 0.65 + 0.2 * Math.sin(3 * phase) + 0.35 * syllables;
      signal[i] +=
        0.017 * syllables * (Math.sin((turn * 230 * i) / rate) + Math.sin((turn * 397 * i) / rate));
    }
  });
}

/** A soft bed with short, irregular droplets on top. */
export function renderRain(sampleRate: number): Float32Array {
  return bandNoise(sampleRate, 5, 11, { low: 1500, high: 6000 }, (signal, rate) => {
    const rng = makeRng(19);
    const decay = Math.exp(-180 / rate);
    let drop = 0;
    for (let i = 0; i < signal.length; i++) {
      if (rng() < 48 / rate) drop = 0.03 + rng() * 0.1;
      signal[i] = signal[i] * 0.45 + drop * Math.sin((2 * Math.PI * 2300 * i) / rate);
      drop *= decay;
    }
  });
}

/** Dry metallic teeth with a short resonance and a second, quieter strike. */
export function renderChainLift(sampleRate: number): Float32Array {
  const length = Math.round(sampleRate * 1.28);
  const signal = new Float32Array(length);
  const rng = makeRng(37);
  for (let i = 0; i < length; i++) {
    const step = (i * 8) / length;
    const t = (step % 1) * 0.16;
    const ring = Math.sin(2 * Math.PI * 735 * t) + 0.45 * Math.sin(2 * Math.PI * 1114 * t);
    const strike = Math.exp(-150 * t) * (1 - Math.exp(-2200 * t));
    const rebound = t > 0.026 ? 0.35 * Math.exp(-225 * (t - 0.026)) : 0;
    signal[i] = (ring + 0.45 * (rng() * 2 - 1)) * (strike + rebound);
  }
  return normalize(signal, LOOP_PEAK);
}

export function renderTrackRoar(sampleRate: number): Float32Array {
  return bandNoise(sampleRate, 3, 41, { low: 65, high: 980 }, (signal, rate) => {
    for (let i = 0; i < signal.length; i++) {
      const t = i / rate;
      signal[i] *= 0.85 + 0.15 * Math.sin(2 * Math.PI * 43 * t);
      signal[i] += 0.045 * Math.sin(2 * Math.PI * 87 * t);
    }
  });
}

export type ParkEffect = 'thunder' | 'scream' | 'cheer' | 'build' | 'place' | 'demolish';

export function renderParkEffect(effect: ParkEffect, rate: number): Float32Array {
  if (effect === 'thunder') {
    const rumble = bandNoise(rate, 3.8, 71, { low: 26, high: 165 });
    for (let i = 0; i < rumble.length; i++) {
      const t = i / rate;
      const rolls = 0.6 + 0.35 * Math.sin(t * 8) + 0.25 * Math.sin(t * 17);
      rumble[i] *= rolls * (1 - Math.exp(-9 * t)) * (1 - i / rumble.length) ** 2;
    }
    return rumble;
  }

  if (effect === 'scream' || effect === 'cheer') {
    const cheer = effect === 'cheer';
    const signal = new Float32Array(Math.round(rate * (cheer ? 0.84 : 0.68)));
    for (let voice = 0; voice < 4; voice++) {
      const delay = Math.round(voice * rate * 0.052);
      let phase = 0;
      for (let i = delay; i < signal.length; i++) {
        const t = (i - delay) / rate;
        const release = (signal.length - i) / (signal.length - delay);
        const pitch =
          355 + 67 * voice + (cheer ? 230 * t : -165 * t) + 22 * Math.sin(42 * t + voice);
        phase += (2 * Math.PI * pitch) / rate;
        const vowel = Math.sin(phase) + 0.45 * Math.sin(2 * phase) + 0.18 * Math.sin(4 * phase);
        signal[i] += vowel * (1 - Math.exp(-35 * t)) * release ** 1.5;
      }
    }
    return normalize(signal, LOOP_PEAK);
  }

  const rng = makeRng(53);
  const duration = effect === 'demolish' ? 0.22 : 0.14;
  const pitch = effect === 'place' ? 1030 : effect === 'build' ? 580 : 175;
  const grit = effect === 'demolish' ? 0.8 : 0.2;
  const signal = new Float32Array(Math.round(rate * duration));
  for (let i = 0; i < signal.length; i++) {
    const t = i / rate;
    const phase = 2 * Math.PI * pitch * t * (1 - t * 1.6);
    const attack = (1 - Math.exp(-1500 * t)) * (1 - t / duration) ** 3;
    signal[i] = (Math.sin(phase) + grit * (rng() * 2 - 1)) * attack;
  }
  return normalize(signal, LOOP_PEAK);
}

interface CallProfile {
  seconds: number;
  fromHz: number;
  toHz: number;
  vibrato: number;
  rasp: number;
  syllables: number;
}

const ANIMAL_CALLS: Record<AnimalCallVoice, CallProfile> = {
  roar: { seconds: 1.05, fromHz: 102, toHz: 44, vibrato: 14, rasp: 0.82, syllables: 1 },
  bray: { seconds: 0.9, fromHz: 340, toHz: 140, vibrato: 22, rasp: 0.55, syllables: 2 },
  trumpet: { seconds: 0.95, fromHz: 175, toHz: 445, vibrato: 28, rasp: 0.48, syllables: 1 },
  grunt: { seconds: 0.55, fromHz: 111, toHz: 58, vibrato: 9, rasp: 0.66, syllables: 2 },
  growl: { seconds: 0.75, fromHz: 75, toHz: 40, vibrato: 12, rasp: 0.73, syllables: 1 },
  howl: { seconds: 1.4, fromHz: 345, toHz: 290, vibrato: 66, rasp: 0.13, syllables: 1 },
  bark: { seconds: 0.52, fromHz: 507, toHz: 228, vibrato: 38, rasp: 0.58, syllables: 2 },
  chirp: { seconds: 0.6, fromHz: 1090, toHz: 710, vibrato: 220, rasp: 0.15, syllables: 3 },
};

/** Seeded, band-limited calls with a pitch contour and one or more tapered syllables. */
export function renderAnimalCall(voice: AnimalCallVoice, sampleRate: number): Float32Array {
  const { seconds, fromHz, toHz, vibrato, rasp, syllables } = ANIMAL_CALLS[voice];
  const signal = new Float32Array(Math.max(2, Math.round(seconds * sampleRate)));
  const random = makeRng(fromHz);
  let phase = 0;
  let breath = 0;
  for (let i = 0; i < signal.length; i++) {
    const progress = i / (signal.length - 1);
    const time = i / sampleRate;
    const frequency = fromHz + (toHz - fromHz) * progress + vibrato * Math.sin(time * 32);
    phase += (2 * Math.PI * Math.min(frequency, sampleRate / 8)) / sampleRate;
    breath += (random() * 2 - 1 - breath) * 0.22;
    const envelope =
      Math.sin(Math.PI * progress) *
      Math.abs(Math.sin(Math.PI * progress * syllables)) ** (syllables === 1 ? 0.3 : 1.5);
    const harmonics = Math.sin(2 * phase + 0.9) * 0.52 + Math.sin(3 * phase) * 0.26;
    signal[i] = envelope * (Math.sin(phase) + rasp * (harmonics + breath * 1.5));
  }
  return normalize(signal, 0.5);
}

/** PolyBLEP correction that removes most aliasing from a step in a naive oscillator. */
function polyBlep(t: number, dt: number): number {
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

/** Band-limited pulse wave with the given duty cycle, centred on zero. */
function pulseWave(phase: number, dt: number, duty: number): number {
  let falling = phase - duty;
  if (falling < 0) falling += 1;
  const naive = phase < duty ? 1 : -1;
  return naive + polyBlep(phase, dt) - polyBlep(falling, dt) - (2 * duty - 1);
}

const DRIVE_GAIN = 2.5;
const DRIVE_NORM = Math.tanh(DRIVE_GAIN);

function mixNote(
  out: Float64Array,
  sampleRate: number,
  beatSeconds: number,
  note: Note,
  rng: () => number,
): void {
  const start = Math.round(note.beat * beatSeconds * sampleRate);
  const length = Math.round(note.beats * beatSeconds * sampleRate);
  const tail = Math.round(RELEASE_SECONDS[note.voice] * sampleRate);
  const attack = Math.max(1, Math.round(ATTACK_SECONDS[note.voice] * sampleRate));
  const frequency = midiFrequency(note.midi);
  const w = (2 * Math.PI * frequency) / sampleRate;
  const dt = frequency / sampleRate;
  const vibratoDepth = (0.006 * frequency) / 5.5;
  let hatState = 0;
  for (let i = 0; i < length + tail; i++) {
    const t = i / sampleRate;
    let env = Math.min(1, i / attack);
    if (i >= length) env *= Math.max(0, 1 - (i - length) / tail);
    const ph = w * i;
    let sample: number;
    switch (note.voice) {
      case 'reed':
        sample =
          (Math.sin(ph) + Math.sin(3 * ph) / 3 + Math.sin(5 * ph) / 5 + Math.sin(7 * ph) / 7) * 0.5;
        break;
      case 'pad':
        sample = (Math.sin(ph) + 0.5 * Math.sin(2 * ph) + 0.25 * Math.sin(3 * ph)) / 1.75;
        break;
      case 'lead':
        sample = (2 / Math.PI) * Math.asin(Math.sin(ph));
        break;
      case 'bass':
        sample =
          (Math.sin(ph) + Math.sin(2 * ph) / 2 + Math.sin(3 * ph) / 3 + Math.sin(4 * ph) / 4) * 0.5;
        break;
      case 'pluck':
        sample = (Math.sin(ph) + Math.sin(3 * ph) / 3) * Math.exp(-9 * t);
        break;
      case 'kick': {
        const phase = 2 * Math.PI * (45 * t + (75 * (1 - Math.exp(-25 * t))) / 25);
        sample = Math.sin(phase) * Math.exp(-18 * t);
        break;
      }
      case 'hat': {
        const noise = rng() * 2 - 1;
        sample = (noise - hatState) * Math.exp(-70 * t);
        hatState = noise;
        break;
      }
      case 'bell': {
        const index = 2.4 * Math.exp(-3 * t);
        sample = Math.sin(ph + index * Math.sin(1.4 * ph)) * Math.exp(-2.5 * t);
        break;
      }
      case 'steel': {
        const index = 1.8 * Math.exp(-5 * t);
        sample = Math.sin(ph + index * Math.sin(2 * ph)) * Math.exp(-2 * t);
        break;
      }
      case 'snare': {
        const noise = rng() * 2 - 1;
        const rattle = (noise - hatState) * 0.7 * Math.exp(-22 * t);
        hatState = noise;
        sample = rattle + 0.5 * Math.sin(2 * Math.PI * 185 * t) * Math.exp(-30 * t);
        break;
      }
      case 'tom': {
        const phase =
          2 * Math.PI * (frequency * t + (frequency * 0.5 * (1 - Math.exp(-12 * t))) / 12);
        sample = Math.sin(phase) * Math.exp(-7 * t);
        break;
      }
      case 'square':
        sample = 0.5 * pulseWave((i * dt) % 1, dt, 0.5);
        break;
      case 'pulse':
        sample = 0.5 * pulseWave((i * dt) % 1, dt, 0.25);
        break;
      case 'calliope': {
        const pv = ph + vibratoDepth * Math.sin(2 * Math.PI * 5.5 * t);
        sample =
          (Math.sin(pv) +
            0.5 * Math.sin(2 * pv) +
            0.25 * Math.sin(3 * pv) +
            0.15 * Math.sin(4 * pv)) /
          1.9;
        break;
      }
      case 'drive': {
        let saw = 0;
        for (let h = 1; h <= 6; h++) saw += Math.sin(h * ph) / h;
        sample = Math.tanh(DRIVE_GAIN * saw * 0.6) / DRIVE_NORM;
        break;
      }
    }
    out[(start + i) % out.length]! += sample * env * note.level;
  }
}

// Park theme: C major, I–vi–IV–V over eight bars.
const PARK_CHORDS: readonly (readonly number[])[] = [
  [48, 52, 55],
  [45, 48, 52],
  [41, 45, 48],
  [43, 47, 50],
];
const PARK_PROGRESSION = [0, 1, 2, 3, 0, 1, 2, 3];
const PARK_MELODY: readonly (readonly [beat: number, beats: number, midi: number])[][] = [
  [
    [0, 1, 76],
    [1, 1, 79],
    [2, 2, 84],
  ],
  [
    [0, 1, 74],
    [1, 1, 72],
    [2, 2, 69],
  ],
  [
    [0, 1, 77],
    [1, 1, 81],
    [2, 2, 79],
  ],
  [
    [0, 1, 71],
    [1, 1, 74],
    [2, 2, 67],
  ],
  [
    [0, 1, 76],
    [1, 1, 79],
    [2, 1, 84],
    [3, 1, 83],
  ],
  [
    [0, 2, 81],
    [2, 2, 76],
  ],
  [
    [0, 1, 69],
    [1, 1, 72],
    [2, 2, 77],
  ],
  [
    [0, 1, 76],
    [1, 1, 74],
    [2, 1, 71],
    [3, 1, 67],
  ],
];

function parkNotes(): Note[] {
  const notes: Note[] = [];
  PARK_PROGRESSION.forEach((chord, bar) => {
    const at = bar * 4;
    for (const midi of PARK_CHORDS[chord]!) {
      notes.push({ beat: at, beats: 4, midi, voice: 'pad', level: 0.18 });
    }
    notes.push({
      beat: at,
      beats: 1.5,
      midi: PARK_CHORDS[chord]![0]! - 12,
      voice: 'bass',
      level: 0.35,
    });
    notes.push({
      beat: at + 2,
      beats: 1.5,
      midi: PARK_CHORDS[chord]![0]! - 12,
      voice: 'bass',
      level: 0.3,
    });
    for (const [beat, beats, midi] of PARK_MELODY[bar]!) {
      notes.push({ beat: at + beat, beats, midi, voice: 'lead', level: 0.45 });
    }
  });
  return notes;
}

// Fairground organ: G major, 3/4 oom-pah-pah with reed melody.
const ORGAN_CHORDS: readonly (readonly number[])[] = [
  [55, 59, 62],
  [48, 52, 55],
  [50, 54, 57],
  [55, 59, 62],
];
const ORGAN_MELODY: readonly (readonly [beat: number, beats: number, midi: number])[][] = [
  [
    [0, 1, 74],
    [1, 1, 71],
    [2, 1, 67],
  ],
  [
    [0, 1, 76],
    [1, 1, 72],
    [2, 1, 67],
  ],
  [
    [0, 1, 78],
    [1, 1, 74],
    [2, 1, 69],
  ],
  [
    [0, 1, 67],
    [1, 1, 71],
    [2, 1, 74],
  ],
];

function organNotes(): Note[] {
  const notes: Note[] = [];
  ORGAN_CHORDS.forEach((chord, bar) => {
    const at = bar * 3;
    notes.push({ beat: at, beats: 1, midi: chord[0]! - 12, voice: 'bass', level: 0.4 });
    for (const beat of [1, 2]) {
      for (const midi of chord) {
        notes.push({ beat: at + beat, beats: 0.9, midi, voice: 'pad', level: 0.16 });
      }
    }
    for (const [beat, beats, midi] of ORGAN_MELODY[bar]!) {
      notes.push({ beat: at + beat, beats, midi, voice: 'reed', level: 0.22 });
    }
  });
  return notes;
}

// Thrill ride: E minor, four-on-the-floor with an arpeggio and an eighth-note bass.
const UPBEAT_CHORDS: readonly (readonly number[])[] = [
  [52, 55, 59],
  [48, 52, 55],
  [55, 59, 62],
  [50, 54, 57],
];

function upbeatNotes(): Note[] {
  const notes: Note[] = [];
  UPBEAT_CHORDS.forEach((chord, bar) => {
    const at = bar * 4;
    for (let beat = 0; beat < 4; beat++) {
      notes.push({ beat: at + beat, beats: 0.4, midi: 36, voice: 'kick', level: 0.8 });
      notes.push({ beat: at + beat + 0.5, beats: 0.25, midi: 60, voice: 'hat', level: 0.16 });
      notes.push({ beat: at + beat, beats: 0.45, midi: chord[0]! - 12, voice: 'bass', level: 0.3 });
      notes.push({
        beat: at + beat + 0.5,
        beats: 0.45,
        midi: chord[0]!,
        voice: 'bass',
        level: 0.18,
      });
    }
    const arpeggio = [chord[0]!, chord[1]!, chord[2]!, chord[1]!];
    for (let step = 0; step < 8; step++) {
      notes.push({
        beat: at + step * 0.5,
        beats: 0.4,
        midi: arpeggio[step % 4]! + 12,
        voice: 'pluck',
        level: 0.2,
      });
    }
  });
  return notes;
}

const LOOPS: Record<MusicStyle, LoopSpec> = {
  park: { tempo: 100, beatsPerBar: 4, bars: 8, notes: parkNotes },
  organ: { tempo: 120, beatsPerBar: 3, bars: 4, notes: organNotes },
  upbeat: { tempo: 150, beatsPerBar: 4, bars: 4, notes: upbeatNotes },
  ...STYLE_LOOPS,
};

/** Length in samples of a music loop at the given rate. */
export function musicLoopLength(style: MusicStyle, sampleRate: number): number {
  const spec = LOOPS[style];
  return Math.round(spec.bars * spec.beatsPerBar * (60 / spec.tempo) * sampleRate);
}

/** Renders one seamless, peak-normalized loop of the given style. */
export function renderMusicLoop(style: MusicStyle, sampleRate: number): Float32Array {
  const spec = LOOPS[style];
  const beatSeconds = 60 / spec.tempo;
  const length = musicLoopLength(style, sampleRate);
  const out = new Float64Array(length);
  const rng = makeRng(1);
  for (const note of spec.notes()) mixNote(out, sampleRate, beatSeconds, note, rng);
  const loop = new Float32Array(length);
  for (let i = 0; i < length; i++) loop[i] = out[i]!;
  return normalize(loop, LOOP_PEAK);
}

/**
 * The loop a ride plays: the style chosen for it (a `RIDE_MUSIC_STYLES` ID), or for Automatic and
 * unknown IDs its category default, the fairground organ for gentle and transport rides and the
 * upbeat loop for everything else.
 */
export function rideMusicStyle(category: RideCategory | undefined, selected = 0): RideMusicStyle {
  const chosen = rideMusic(selected)?.key;
  if (chosen) return chosen;
  return category === 'gentle' || category === 'transport' ? 'organ' : 'upbeat';
}
