import type { AnimalCallVoice } from '../sim/zoo/animal-presentation';
import type { RideCategory } from '../sim/rides/ride-types';
import { rideMusic } from '../sim/rides/ride-music';
import type { RideMusicKey } from '../sim/rides/ride-music';
import { CORE_LOOPS } from './music/core-themes';
import { makeRng } from './music/rng';
import { STYLE_LOOPS } from './music/styles';
import type { LoopSpec, Note, Voice } from './music/types';
import { renderDrownSfx, renderExplosionSfx } from './chaos-synth';

/** Original, procedurally generated audio. Pure functions: no Web Audio, no randomness outside the seed. */

export type RideMusicStyle = RideMusicKey;
export type MusicStyle = RideMusicStyle | 'park';
export type UiCue = 'click' | 'open' | 'close' | 'news' | 'register' | 'bell';

const ATTACK_SECONDS: Record<Voice, number> = {
  reed: 0.018,
  pad: 0.075,
  lead: 0.022,
  bass: 0.009,
  pluck: 0.004,
  kick: 0.002,
  hat: 0.002,
  bell: 0.005,
  steel: 0.006,
  snare: 0.002,
  tom: 0.003,
  square: 0.01,
  pulse: 0.01,
  calliope: 0.024,
  drive: 0.008,
  brass: 0.032,
  woodwind: 0.028,
  marimba: 0.004,
  celesta: 0.006,
  pizzicato: 0.005,
  organ: 0.02,
  strings: 0.085,
};

const RELEASE_SECONDS: Record<Voice, number> = {
  reed: 0.09,
  pad: 0.36,
  lead: 0.16,
  bass: 0.11,
  pluck: 0.3,
  kick: 0.24,
  hat: 0.045,
  bell: 0.85,
  steel: 0.34,
  snare: 0.12,
  tom: 0.22,
  square: 0.09,
  pulse: 0.08,
  calliope: 0.12,
  drive: 0.1,
  brass: 0.14,
  woodwind: 0.13,
  marimba: 0.28,
  celesta: 0.55,
  pizzicato: 0.24,
  organ: 0.14,
  strings: 0.42,
};

/** Peak level of every rendered loop, so the engine's gains alone set the mix. */
const LOOP_PEAK = 0.5;
const DEFAULT_WARMTH_HZ = 4500;
const DEFAULT_REVERB_MIX = 0.17;
const DEFAULT_REVERB_DECAY = 0.48;

// 4096-entry sine lookup table with linear interpolation (~-120 dB error, ~8x faster than Math.sin).
const LUT_SIZE = 4096;
const LUT_MASK = LUT_SIZE - 1;
const SIN_LUT = new Float64Array(LUT_SIZE + 1);
for (let i = 0; i <= LUT_SIZE; i++) {
  SIN_LUT[i] = Math.sin((2 * Math.PI * i) / LUT_SIZE);
}

/** Fast interpolated sine where `turns` is phase in full cycles (0..1 = 0..2π). */
function fastSin(turns: number): number {
  const scaled = turns * LUT_SIZE;
  const idx = Math.floor(scaled);
  const frac = scaled - idx;
  const i0 = idx & LUT_MASK;
  const s0 = SIN_LUT[i0]!;
  return s0 + (SIN_LUT[i0 + 1]! - s0) * frac;
}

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
function biquad(
  type: 'lowpass' | 'highpass' | 'bandpass',
  frequency: number,
  sampleRate: number,
  q = Math.SQRT1_2,
): Biquad {
  const f = Math.max(1, Math.min(frequency, sampleRate * 0.45));
  const w = (2 * Math.PI * f) / sampleRate;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * Math.max(0.1, q));
  const a0 = 1 + alpha;
  if (type === 'bandpass') {
    return {
      b0: alpha / a0,
      b1: 0,
      b2: -alpha / a0,
      a1: (-2 * cos) / a0,
      a2: (1 - alpha) / a0,
    };
  }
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

/**
 * Applies a biquad filter circularly over a looping buffer by pre-warming its delay state
 * from the tail of the buffer, preserving seamless loop boundaries without clicks.
 */
function filterCircular(signal: Float64Array, c: Biquad, preRollSamples: number): void {
  const n = signal.length;
  if (n === 0) return;
  const { b0, b1, b2, a1, a2 } = c;
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  const warm = Math.min(n, Math.max(0, preRollSamples));
  for (let i = n - warm; i < n; i++) {
    const x = signal[i]!;
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
  }
  for (let i = 0; i < n; i++) {
    const x = signal[i]!;
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    signal[i] = y;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
  }
}

/**
 * Deterministic, seamless algorithmic room reverb (4 damped Schroeder combs + 2 allpass diffusers).
 * Pre-warms the delay lines using the loop tail so the reverb air wraps invisibly across sample N -> 0.
 */
function applyCircularRoomReverb(
  signal: Float64Array,
  sampleRate: number,
  mix: number,
  decay: number,
): void {
  const n = signal.length;
  if (n < 64 || mix <= 0 || sampleRate < 4000) return;

  const c0Len = Math.max(3, Math.min(n - 1, Math.round(0.0293 * sampleRate)));
  const c1Len = Math.max(3, Math.min(n - 1, Math.round(0.0369 * sampleRate)));
  const c2Len = Math.max(3, Math.min(n - 1, Math.round(0.0437 * sampleRate)));
  const c3Len = Math.max(3, Math.min(n - 1, Math.round(0.0531 * sampleRate)));
  const c0 = new Float64Array(c0Len);
  const c1 = new Float64Array(c1Len);
  const c2 = new Float64Array(c2Len);
  const c3 = new Float64Array(c3Len);
  let i0 = 0;
  let i1 = 0;
  let i2 = 0;
  let i3 = 0;
  let lp0 = 0;
  let lp1 = 0;
  let lp2 = 0;
  let lp3 = 0;
  const g0 = decay;
  const g1 = decay * 0.97;
  const g2 = decay * 0.94;
  const g3 = decay * 0.91;
  const damp = Math.exp((-2 * Math.PI * 2400) / sampleRate);
  const oneMinusDamp = 1 - damp;

  const a0Len = Math.max(2, Math.min(n - 1, Math.round(0.0051 * sampleRate)));
  const a1Len = Math.max(2, Math.min(n - 1, Math.round(0.0117 * sampleRate)));
  const a0 = new Float64Array(a0Len);
  const a1 = new Float64Array(a1Len);
  let j0 = 0;
  let j1 = 0;
  const apGain = 0.45;

  const preWarm = Math.min(n, Math.round(sampleRate * 1.4));
  const dry = 1 - mix * 0.35;

  for (let pass = 0; pass < 2; pass++) {
    const start = pass === 0 ? n - preWarm : 0;
    for (let i = start; i < n; i++) {
      const x = signal[i]!;
      const d0 = c0[i0]!;
      lp0 = d0 * oneMinusDamp + lp0 * damp;
      c0[i0] = x + lp0 * g0;
      if (++i0 >= c0Len) i0 = 0;

      const d1 = c1[i1]!;
      lp1 = d1 * oneMinusDamp + lp1 * damp;
      c1[i1] = x + lp1 * g1;
      if (++i1 >= c1Len) i1 = 0;

      const d2 = c2[i2]!;
      lp2 = d2 * oneMinusDamp + lp2 * damp;
      c2[i2] = x + lp2 * g2;
      if (++i2 >= c2Len) i2 = 0;

      const d3 = c3[i3]!;
      lp3 = d3 * oneMinusDamp + lp3 * damp;
      c3[i3] = x + lp3 * g3;
      if (++i3 >= c3Len) i3 = 0;

      let y = (d0 + d1 + d2 + d3) * 0.25;

      const da0 = a0[j0]!;
      const va0 = y + da0 * apGain;
      a0[j0] = va0;
      y = da0 - va0 * apGain;
      if (++j0 >= a0Len) j0 = 0;

      const da1 = a1[j1]!;
      const va1 = y + da1 * apGain;
      a1[j1] = va1;
      y = da1 - va1 * apGain;
      if (++j1 >= a1Len) j1 = 0;

      if (pass === 1) signal[i] = x * dry + y * mix;
    }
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

/** Crisp mechanical anti-rollback chain lift ratchet clack-clack-clack. */
export function renderChainLift(sampleRate: number): Float32Array {
  const length = Math.max(8, Math.round(sampleRate * 1.2));
  const signal = new Float64Array(length);
  const rng = makeRng(37);
  const strikes = 8;
  const stepLen = length / strikes;
  for (let i = 0; i < length; i++) {
    const pos = i % stepLen;
    const t = pos / sampleRate;
    const noise = rng() * 2 - 1;
    // Sharp metallic dog-ratchet tooth impact + heavy chain-link thunk
    const metalRing =
      Math.sin(2 * Math.PI * 840 * t) +
      0.62 * Math.sin(2 * Math.PI * 1420 * t) +
      0.34 * Math.sin(2 * Math.PI * 2380 * t);
    const thunk = Math.sin(2 * Math.PI * 185 * t) * 0.65 + Math.sin(2 * Math.PI * 310 * t) * 0.35;
    const strikeEnv = Math.exp(-165 * t) * (1 - Math.exp(-2600 * t));
    const thunkEnv = Math.exp(-75 * t) * (1 - Math.exp(-1600 * t));
    const clickBurst = noise * Math.exp(-280 * t) * (1 - Math.exp(-3200 * t)) * 0.68;
    // Secondary spring rebound tick ~22 ms after main clack
    const rt = t - 0.022;
    const rebound =
      rt > 0
        ? (0.55 * Math.sin(2 * Math.PI * 1180 * rt) + 0.4 * noise) *
          0.34 *
          Math.exp(-230 * rt) *
          (1 - Math.exp(-2400 * rt))
        : 0;
    signal[i] = metalRing * strikeEnv * 0.72 + thunk * thunkEnv * 0.55 + clickBurst + rebound;
  }
  if (sampleRate >= 4000) {
    filterCircular(signal, biquad('highpass', 120, sampleRate), Math.round(sampleRate * 0.1));
    filterCircular(signal, biquad('lowpass', 5400, sampleRate), Math.round(sampleRate * 0.1));
  }
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = signal[i]!;
  return normalize(out, LOOP_PEAK);
}

/** Warm, chunky rhythmic wooden coaster clatter + deep timber trestle rumble. */
export function renderWoodTrackRoar(sampleRate: number): Float32Array {
  const seconds = 3.2;
  const length = Math.max(8, Math.round(sampleRate * seconds));
  const crossfade = Math.max(2, Math.round(sampleRate * 0.45));
  const total = length + crossfade;
  const rng = makeRng(43);

  const rumble = new Float64Array(total);
  const clatter = new Float64Array(total);
  for (let i = 0; i < total; i++) {
    rumble[i] = rng() * 2 - 1;
    clatter[i] = rng() * 2 - 1;
  }
  filter(rumble, biquad('lowpass', 240, sampleRate));
  filter(rumble, biquad('highpass', 52, sampleRate));
  filter(clatter, biquad('lowpass', 1050, sampleRate));
  filter(clatter, biquad('highpass', 240, sampleRate));

  const out = new Float64Array(total);
  const twoPi = 2 * Math.PI;
  for (let i = 0; i < total; i++) {
    const t = i / sampleRate;
    // Rhythmic timber rail-joint clack-clack (pairs of wooden track ties)
    const tiePhase = (t * 7.5) % 1;
    const hitA = Math.exp(-52 * tiePhase);
    const hitB = tiePhase > 0.36 ? 0.72 * Math.exp(-58 * (tiePhase - 0.36)) : 0;
    const woodPulse = 0.55 + 0.65 * (hitA + hitB);
    const timberKnock =
      (Math.sin(twoPi * 138 * t) * 0.55 + Math.sin(twoPi * 295 * t) * 0.3) * (hitA + hitB) * 0.14;
    const trestleSwell = 0.88 + 0.12 * Math.sin(twoPi * 2.5 * t);
    out[i] = rumble[i]! * 1.35 * trestleSwell + clatter[i]! * 0.82 * woodPulse + timberKnock;
  }
  return normalize(seamlessLoop(out, length), LOOP_PEAK);
}

/** Smooth high-speed tubular steel coaster whoosh + hollow metallic rail resonance. */
export function renderSteelTrackRoar(sampleRate: number): Float32Array {
  const seconds = 3.0;
  const length = Math.max(8, Math.round(sampleRate * seconds));
  const crossfade = Math.max(2, Math.round(sampleRate * 0.45));
  const total = length + crossfade;
  const rng = makeRng(41);

  const air = new Float64Array(total);
  const rail = new Float64Array(total);
  for (let i = 0; i < total; i++) {
    air[i] = rng() * 2 - 1;
    rail[i] = rng() * 2 - 1;
  }
  filter(air, biquad('lowpass', 2350, sampleRate));
  filter(air, biquad('highpass', 260, sampleRate));
  filter(rail, biquad('bandpass', 580, sampleRate, 2.2));

  const out = new Float64Array(total);
  const twoPi = 2 * Math.PI;
  for (let i = 0; i < total; i++) {
    const t = i / sampleRate;
    const whooshSwell = 0.84 + 0.16 * Math.sin(twoPi * 3.0 * t + 0.7 * Math.sin(twoPi * 1.0 * t));
    const tubularHum =
      0.045 * Math.sin(twoPi * 148 * t) +
      0.032 * Math.sin(twoPi * 296 * t) +
      0.018 * Math.sin(twoPi * 592 * t);
    out[i] = air[i]! * 0.92 * whooshSwell + rail[i]! * 0.65 + tubularHum;
  }
  return normalize(seamlessLoop(out, length), LOOP_PEAK);
}

export function renderTrackRoar(sampleRate: number): Float32Array {
  return renderSteelTrackRoar(sampleRate);
}

export const SCREAM_VARIATIONS = 4;
export const CHEER_VARIATIONS = 3;

export type ParkEffect =
  | 'thunder'
  | 'scream'
  | 'cheer'
  | 'build'
  | 'place'
  | 'demolish'
  | 'pop'
  | 'brake'
  | 'launch'
  | 'splash'
  | 'drown'
  | 'explosion'
  | 'predation'
  | 'whistle'
  | 'marineChorus'
  | 'applause';

interface FormantTriple {
  f1: number;
  f2: number;
  f3: number;
  q1: number;
  q2: number;
  q3: number;
}

const SCREAM_FORMANTS: readonly FormantTriple[] = [
  // "Aaaah!" — wide open vocal tract
  { f1: 790, f2: 1320, f3: 2740, q1: 4.5, q2: 5.5, q3: 7.0 },
  // "Woooaaah!" — rounded open drop thrill
  { f1: 560, f2: 1080, f3: 2560, q1: 4.2, q2: 5.2, q3: 6.5 },
  // Bright high-excitement "Eee-aaah!"
  { f1: 680, f2: 1620, f3: 2880, q1: 4.8, q2: 6.0, q3: 7.2 },
  // Full mixed-car chorus "Oooo-aaah!"
  { f1: 640, f2: 1210, f3: 2640, q1: 4.0, q2: 5.0, q3: 6.5 },
];

const CHEER_FORMANTS: readonly FormantTriple[] = [
  // "Yeeeaaah!" — uplifting open vowel
  { f1: 620, f2: 1840, f3: 2780, q1: 4.4, q2: 5.8, q3: 7.0 },
  // "Wooooo!" — rounded joyful whoop
  { f1: 460, f2: 960, f3: 2520, q1: 4.2, q2: 5.4, q3: 6.8 },
  // "Hoo-ray!" — bright crowd excitement
  { f1: 720, f2: 1480, f3: 2820, q1: 4.5, q2: 5.6, q3: 7.0 },
];

/**
 * Formant-filtered glottal/sawtooth + breathy vocal-tract crowd synthesis.
 * Mixes 7 staggered voices spanning male, female, and child pitch ranges (280–950 Hz).
 */
function renderVocalCrowd(kind: 'scream' | 'cheer', variant: number, rate: number): Float32Array {
  const cheer = kind === 'cheer';
  const count = cheer ? CHEER_VARIATIONS : SCREAM_VARIATIONS;
  const idx = ((variant % count) + count) % count;
  const duration = cheer ? 0.92 + idx * 0.07 : 0.96 + idx * 0.08;
  const length = Math.max(4, Math.round(rate * duration));
  const mix = new Float64Array(length);
  const seed = (cheer ? 311 : 197) + idx * 53;
  const rng = makeRng(seed);

  if (rate < 1000) {
    // Tiny test-rate fallback: finite, bounded, non-silent waveform
    for (let i = 0; i < length; i++) {
      const p = i / Math.max(1, length - 1);
      mix[i] = Math.sin(Math.PI * p) * (rng() * 2 - 1);
    }
    const out = new Float32Array(length);
    for (let i = 0; i < length; i++) out[i] = mix[i]!;
    return normalize(out, LOOP_PEAK);
  }

  // 7 staggered voices across tenor/baritone, alto, soprano, and child ranges
  const pitchCenters = cheer
    ? [285, 345, 435, 515, 620, 745, 860]
    : [295, 370, 465, 560, 685, 805, 925];
  const baseFormant = (cheer ? CHEER_FORMANTS : SCREAM_FORMANTS)[idx]!;
  const invRate = 1 / rate;
  const voiceBuf = new Float64Array(length);
  const f1Buf = new Float64Array(length);
  const f2Buf = new Float64Array(length);
  const f3Buf = new Float64Array(length);

  for (let v = 0; v < pitchCenters.length; v++) {
    voiceBuf.fill(0);
    const delaySec = v * 0.024 + rng() * 0.036;
    const start = Math.min(length - 2, Math.round(delaySec * rate));
    const voiceDur = Math.max(0.32, duration - delaySec - rng() * 0.14);
    const end = Math.min(length, start + Math.round(voiceDur * rate));
    const span = Math.max(1, end - start);

    const baseHz = pitchCenters[v]! * (0.93 + rng() * 0.14);
    const vibHz = 5.4 + rng() * 2.4;
    const vibDepth = 0.018 + rng() * 0.015;
    const breathMix = 0.22 + rng() * 0.12;
    const voiceGain = 0.72 + rng() * 0.36;
    const surgeAmt = cheer ? 0.22 + rng() * 0.14 : 0.13 + rng() * 0.11;
    const fallAmt = cheer ? 0.08 + rng() * 0.07 : 0.24 + rng() * 0.12;

    let phase = rng();
    let shimmerLp = 0;
    for (let i = start; i < end; i++) {
      const local = (i - start) / span;
      const t = (i - start) * invRate;
      // Pitch rise-then-fall contour (expressive drop rush or joyful cheer scoop)
      const rise = Math.sin(Math.min(1, local * 2.6) * Math.PI * 0.5);
      const drop = Math.max(0, (local - 0.28) / 0.72);
      const contour = 1 + surgeAmt * rise - fallAmt * drop * drop;
      const vibrato = 1 + vibDepth * fastSin(vibHz * t + v * 0.17);
      const freq = Math.min(rate * 0.36, Math.max(120, baseHz * contour * vibrato));
      phase += freq * invRate;
      if (phase >= 1) phase -= Math.floor(phase);

      // Band-limited rich glottal/sawtooth excitation (not pure sine)
      const glottal =
        fastSin(phase) +
        0.58 * fastSin(2 * phase + 0.07) +
        0.38 * fastSin(3 * phase + 0.13) +
        0.25 * fastSin(4 * phase + 0.19) +
        0.16 * fastSin(5 * phase + 0.23) +
        0.1 * fastSin(6 * phase + 0.29);
      const white = rng() * 2 - 1;
      shimmerLp += (white - shimmerLp) * 0.35;
      const env =
        (1 - Math.exp(-38 * t)) *
        Math.pow(Math.max(0, 1 - local), cheer ? 1.15 : 1.35) *
        (0.88 + 0.12 * fastSin(3.2 * t + v));
      voiceBuf[i] = (glottal * 0.56 + white * breathMix + shimmerLp * 0.14) * env;
    }

    // Scale vocal tract formants slightly higher for soprano/child voices
    const tractScale = 0.94 + (v / (pitchCenters.length - 1)) * 0.22 + (rng() - 0.5) * 0.06;
    f1Buf.set(voiceBuf);
    f2Buf.set(voiceBuf);
    f3Buf.set(voiceBuf);
    filter(f1Buf, biquad('bandpass', baseFormant.f1 * tractScale, rate, baseFormant.q1));
    filter(f2Buf, biquad('bandpass', baseFormant.f2 * tractScale, rate, baseFormant.q2));
    filter(f3Buf, biquad('bandpass', baseFormant.f3 * tractScale, rate, baseFormant.q3));

    for (let i = start; i < end; i++) {
      // Parallel vocal tract resonance + subtle direct air presence
      mix[i]! +=
        (f1Buf[i]! * 1.15 + f2Buf[i]! * 0.85 + f3Buf[i]! * 0.42 + voiceBuf[i]! * 0.08) * voiceGain;
    }
  }

  // Subtle open-air crowd depth (two short early reflections) + warmth filter
  const tap1 = Math.round(0.011 * rate);
  const tap2 = Math.round(0.023 * rate);
  for (let i = length - 1; i >= 0; i--) {
    if (i >= tap1) mix[i]! += mix[i - tap1]! * 0.2;
    if (i >= tap2) mix[i]! += mix[i - tap2]! * 0.11;
  }
  filter(mix, biquad('highpass', 170, rate));
  filter(mix, biquad('lowpass', 4900, rate));

  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = mix[i]!;
  return normalize(out, LOOP_PEAK);
}

export function renderScreamVariation(variant: number, sampleRate: number): Float32Array {
  return renderVocalCrowd('scream', variant, sampleRate);
}

export function renderCheerVariation(variant: number, sampleRate: number): Float32Array {
  return renderVocalCrowd('cheer', variant, sampleRate);
}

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

  if (effect === 'scream') return renderScreamVariation(0, rate);
  if (effect === 'cheer') return renderCheerVariation(0, rate);
  if (effect === 'drown') return renderDrownSfx(rate);
  if (effect === 'explosion') return renderExplosionSfx(rate);

  if (effect === 'predation') {
    const duration = 1.05;
    const length = Math.max(4, Math.round(rate * duration));
    const mix = new Float64Array(length);
    const rng = makeRng(733);
    if (rate < 1000) {
      for (let i = 0; i < length; i++) {
        const p = i / Math.max(1, length - 1);
        mix[i] = Math.sin(Math.PI * p) * (rng() * 2 - 1);
      }
      const out = new Float32Array(length);
      for (let i = 0; i < length; i++) out[i] = mix[i]!;
      return normalize(out, LOOP_PEAK);
    }
    const roarBuf = new Float64Array(length);
    const screamBuf = new Float64Array(length);
    const invRate = 1 / rate;
    let roarPhase = 0;
    let screamPhase = 0;
    let raspLp = 0;
    for (let i = 0; i < length; i++) {
      const t = i * invRate;
      // 1. Deep resonant predator roar + throaty growl rasp (0.00s - 0.72s)
      if (t < 0.72) {
        const rp = t / 0.72;
        const roarHz = 178 - 88 * rp + 14 * Math.sin(2 * Math.PI * 26 * t);
        roarPhase += roarHz * invRate;
        if (roarPhase >= 1) roarPhase -= Math.floor(roarPhase);
        const rawNoise = rng() * 2 - 1;
        raspLp += (rawNoise - raspLp) * 0.24;
        const growl =
          fastSin(roarPhase) +
          0.62 * fastSin(2 * roarPhase + 0.1) +
          0.38 * fastSin(3 * roarPhase) +
          0.22 * fastSin(4 * roarPhase);
        const mod = 0.74 + 0.26 * Math.sin(2 * Math.PI * 34 * t);
        const env = (1 - Math.exp(-32 * t)) * Math.pow(Math.max(0, 1 - rp), 1.35);
        roarBuf[i] = (growl * 0.65 + raspLp * 0.95) * mod * env;
      }
      // 2. Startled guest shriek overlapping shortly after pounce (0.07s - 0.98s)
      if (t >= 0.07 && t < 0.98) {
        const st = t - 0.07;
        const sp = st / 0.91;
        const rise = Math.sin(Math.min(1, sp * 3.4) * Math.PI * 0.5);
        const fall = Math.max(0, (sp - 0.26) / 0.74);
        const vibrato = 1 + 0.032 * fastSin(9.5 * st);
        const screamHz = Math.min(rate * 0.36, (620 + 270 * rise - 240 * fall * fall) * vibrato);
        screamPhase += screamHz * invRate;
        if (screamPhase >= 1) screamPhase -= Math.floor(screamPhase);
        const glottal =
          fastSin(screamPhase) +
          0.55 * fastSin(2 * screamPhase + 0.06) +
          0.34 * fastSin(3 * screamPhase + 0.14) +
          0.2 * fastSin(4 * screamPhase + 0.2);
        const air = (rng() * 2 - 1) * 0.28;
        const env = (1 - Math.exp(-48 * st)) * Math.pow(Math.max(0, 1 - sp), 1.45);
        screamBuf[i] = (glottal * 0.72 + air) * env;
      }
    }
    filter(roarBuf, biquad('bandpass', 420, rate, 1.1));
    const f1 = Float64Array.from(screamBuf);
    const f2 = Float64Array.from(screamBuf);
    filter(f1, biquad('bandpass', 820, rate, 4.2));
    filter(f2, biquad('bandpass', 1580, rate, 5.2));
    for (let i = 0; i < length; i++) {
      mix[i] = roarBuf[i]! * 1.35 + (f1[i]! * 1.05 + f2[i]! * 0.8 + screamBuf[i]! * 0.12) * 0.9;
    }
    filter(mix, biquad('highpass', 95, rate));
    filter(mix, biquad('lowpass', 5200, rate));
    const out = new Float32Array(length);
    for (let i = 0; i < length; i++) out[i] = mix[i]!;
    return normalize(out, LOOP_PEAK);
  }

  if (effect === 'pop') {
    const length = Math.max(4, Math.round(rate * 0.105));
    const rng = makeRng(211);
    const snap = new Float64Array(length);
    const air = new Float64Array(length);
    const twoPi = 2 * Math.PI;
    for (let i = 0; i < length; i++) {
      const t = i / rate;
      // Sharp rubber membrane snap + hollow cavity thump
      const crackPitch = 980 * Math.exp(-190 * t) + 190;
      const crack = Math.sin(twoPi * crackPitch * t) * Math.exp(-260 * t);
      const thump = Math.sin(twoPi * 195 * t) * Math.exp(-95 * t) * 0.42;
      snap[i] = (crack + thump) * (1 - Math.exp(-4200 * t));
      air[i] = (rng() * 2 - 1) * Math.exp(-95 * t) * (1 - Math.exp(-3600 * t));
    }
    if (rate >= 4000) {
      filter(air, biquad('highpass', 1200, rate));
      filter(air, biquad('lowpass', 6400, rate));
    }
    const out = new Float32Array(length);
    for (let i = 0; i < length; i++) out[i] = snap[i]! * 0.85 + air[i]! * 1.1;
    return normalize(out, LOOP_PEAK);
  }

  if (effect === 'brake') {
    const duration = 0.48;
    const length = Math.max(4, Math.round(rate * duration));
    const rng = makeRng(223);
    const hiss = new Float64Array(length);
    const clamp = new Float64Array(length);
    const twoPi = 2 * Math.PI;
    for (let i = 0; i < length; i++) {
      const t = i / rate;
      // Short metallic brake-fin clamp clack at onset
      clamp[i] =
        (Math.sin(twoPi * 640 * t) * 0.6 + Math.sin(twoPi * 1480 * t) * 0.4) *
        Math.exp(-160 * t) *
        (1 - Math.exp(-2600 * t));
      // Compressed pneumatic air-release hiss
      const hissEnv = (1 - Math.exp(-120 * t)) * Math.exp(-5.8 * t) * (1 - t / duration);
      hiss[i] = (rng() * 2 - 1) * hissEnv;
    }
    if (rate >= 4000) {
      const nozzle = new Float64Array(hiss);
      filter(hiss, biquad('highpass', 1800, rate));
      filter(hiss, biquad('lowpass', 6200, rate));
      filter(nozzle, biquad('bandpass', 3400, rate, 2.4));
      for (let i = 0; i < length; i++) hiss[i] = hiss[i]! * 0.72 + nozzle[i]! * 0.58;
    }
    const out = new Float32Array(length);
    for (let i = 0; i < length; i++) out[i] = hiss[i]! * 0.95 + clamp[i]! * 0.35;
    return normalize(out, LOOP_PEAK);
  }

  if (effect === 'launch') {
    const duration = 0.72;
    const length = Math.max(4, Math.round(rate * duration));
    const rng = makeRng(227);
    const whoosh = new Float64Array(length);
    const drive = new Float64Array(length);
    const twoPi = 2 * Math.PI;
    let phase = 0;
    for (let i = 0; i < length; i++) {
      const t = i / rate;
      const p = t / duration;
      // Surging LIM/flywheel pitch sweep + ignition punch
      const hz = Math.min(rate * 0.35, 185 + 740 * p * p);
      phase += (twoPi * hz) / rate;
      const punch = Math.sin(twoPi * (92 - 42 * p) * t) * Math.exp(-16 * t) * 0.75;
      const whine =
        Math.tanh(
          (Math.sin(phase) + 0.45 * Math.sin(2 * phase) + 0.22 * Math.sin(3 * phase)) * 1.4,
        ) *
        (1 - Math.exp(-28 * t)) *
        Math.pow(1 - p, 0.85) *
        0.5;
      drive[i] = punch + whine;
      const airEnv = (1 - Math.exp(-18 * t)) * Math.sin(Math.PI * Math.min(1, p * 1.12)) ** 0.75;
      whoosh[i] = (rng() * 2 - 1) * airEnv;
    }
    if (rate >= 4000) {
      filter(whoosh, biquad('highpass', 320, rate));
      filter(whoosh, biquad('lowpass', 2900, rate));
    }
    const out = new Float32Array(length);
    for (let i = 0; i < length; i++) out[i] = whoosh[i]! * 0.95 + drive[i]! * 0.65;
    return normalize(out, LOOP_PEAK);
  }

  if (effect === 'splash') {
    const duration = 1.05;
    const length = Math.max(4, Math.round(rate * duration));
    const rng = makeRng(233);
    const impact = new Float64Array(length);
    const spray = new Float64Array(length);
    const drops = new Float64Array(length);
    const twoPi = 2 * Math.PI;
    const dropDecay = Math.exp(-110 / Math.max(16, rate));
    let dropAmp = 0;
    let dropHz = 2600;
    for (let i = 0; i < length; i++) {
      const t = i / rate;
      const p = t / duration;
      const n = rng() * 2 - 1;
      // Heavy hull-hitting-water splashdown thump + dense mid surge
      const hullThump = Math.sin(twoPi * (145 * Math.exp(-9 * t) + 62) * t) * Math.exp(-14 * t);
      impact[i] = (n * Math.exp(-9.5 * t) * 1.15 + hullThump * 0.65) * (1 - Math.exp(-160 * t));
      // Cascading foamy curtain swelling right after impact
      const swell = (1 - Math.exp(-18 * t)) * Math.pow(Math.max(0, 1 - p), 1.45);
      spray[i] = n * swell;
      // Sparkling water droplets scattering in the tail
      if (t > 0.08 && rng() < 65 / Math.max(16, rate)) {
        dropAmp = (0.18 + rng() * 0.35) * (1 - p);
        dropHz = 1900 + rng() * 2400;
      }
      drops[i] = dropAmp * Math.sin(twoPi * dropHz * t);
      dropAmp *= dropDecay;
    }
    if (rate >= 4000) {
      filter(impact, biquad('lowpass', 1450, rate));
      filter(impact, biquad('highpass', 75, rate));
      filter(spray, biquad('highpass', 780, rate));
      filter(spray, biquad('lowpass', 4900, rate));
    }
    const out = new Float32Array(length);
    for (let i = 0; i < length; i++)
      out[i] = impact[i]! * 1.1 + spray[i]! * 0.92 + drops[i]! * 0.28;
    return normalize(out, LOOP_PEAK);
  }

  if (effect === 'whistle') {
    // Bright poolside trainer pea-whistle trill (dual-chirp modulated 3.0–3.4 kHz + airy breath).
    const duration = 0.56;
    const length = Math.max(4, Math.round(rate * duration));
    const rng = makeRng(389);
    const out = new Float32Array(length);
    const twoPi = 2 * Math.PI;
    let phase = 0;
    for (let i = 0; i < length; i++) {
      const t = i / rate;
      // Two brisk trainer whistle pulses (0..0.19s and 0.25..0.54s)
      const pulse1 = t < 0.19 ? Math.sin(Math.PI * (t / 0.19)) : 0;
      const pulse2 = t >= 0.25 ? Math.sin(Math.PI * Math.min(1, (t - 0.25) / 0.29)) : 0;
      const env = Math.max(pulse1, pulse2);
      const peaFlutter = 0.72 + 0.28 * Math.sin(twoPi * 29 * t);
      const freq = Math.min(
        rate * 0.4,
        3050 + 260 * Math.sin(twoPi * 6 * t) + (t >= 0.25 ? 220 : 0),
      );
      phase += (twoPi * freq) / rate;
      const tone = Math.sin(phase) * 0.85 + Math.sin(phase * 2) * 0.12;
      const breath = (rng() * 2 - 1) * 0.16;
      out[i] = (tone + breath) * env * peaFlutter;
    }
    return normalize(out, LOOP_PEAK);
  }

  if (effect === 'marineChorus') {
    // Harmonized Bottlenose Dolphin chirps + resonant Orca vocal call for live Splash Shows.
    const duration = 1.15;
    const length = Math.max(4, Math.round(rate * duration));
    const rng = makeRng(419);
    const mix = new Float64Array(length);
    const twoPi = 2 * Math.PI;
    let dPhase = 0;
    let oPhase = 0;
    for (let i = 0; i < length; i++) {
      const t = i / rate;
      const p = t / duration;
      // Dolphin sparkling upward FM whistle-chirps (3 playful bursts)
      const dCycle = (t * 3.1) % 1;
      const dEnv = Math.sin(Math.PI * dCycle) * (1 - p * 0.25);
      const dFreq = Math.min(rate * 0.4, 1850 + 1650 * dCycle + 320 * Math.sin(twoPi * 18 * t));
      dPhase += (twoPi * dFreq) / rate;
      const dolphin = Math.sin(dPhase) * dEnv * 0.58;
      // Deep resonant Orca harmonic glide underneath
      const oEnv = Math.sin(Math.PI * Math.min(1, t / 0.96));
      const oFreq = Math.min(
        rate * 0.35,
        390 + 260 * Math.sin(Math.PI * Math.min(1, t / 0.9)) - 80 * p,
      );
      oPhase += (twoPi * oFreq) / rate;
      const orca =
        (Math.sin(oPhase) * 0.65 + Math.sin(oPhase * 2) * 0.28 + Math.sin(oPhase * 3) * 0.12) *
        oEnv *
        0.62;
      // Subtle echolocation click shimmer
      const click = rng() < 26 / Math.max(16, rate) ? (rng() * 2 - 1) * 0.35 : 0;
      mix[i] = dolphin + orca + click;
    }
    if (rate >= 4000) {
      filter(mix, biquad('bandpass', 1400, rate, 0.7));
    }
    const out = new Float32Array(length);
    for (let i = 0; i < length; i++) out[i] = mix[i]!;
    return normalize(out, LOOP_PEAK);
  }

  if (effect === 'applause') {
    // Warm stadium bleacher applause burst + joyful crowd swell.
    const duration = 1.25;
    const length = Math.max(4, Math.round(rate * duration));
    const rng = makeRng(463);
    const claps = new Float64Array(length);
    const swell = new Float64Array(length);
    const clapDecay = Math.exp(-85 / Math.max(16, rate));
    let clapEnv = 0;
    for (let i = 0; i < length; i++) {
      const t = i / rate;
      const p = t / duration;
      const env = Math.min(1, t / 0.12) * Math.pow(Math.max(0, 1 - p), 0.75);
      if (rng() < 95 / Math.max(16, rate)) {
        clapEnv = Math.min(1.4, clapEnv + 0.45 + rng() * 0.55);
      }
      const n = rng() * 2 - 1;
      claps[i] = n * clapEnv * env;
      clapEnv *= clapDecay;
      swell[i] = n * env * 0.45;
    }
    if (rate >= 4000) {
      filter(claps, biquad('bandpass', 1750, rate, 0.9));
      filter(swell, biquad('bandpass', 920, rate, 0.8));
    }
    const out = new Float32Array(length);
    for (let i = 0; i < length; i++) out[i] = claps[i]! * 0.9 + swell[i]! * 0.55;
    return normalize(out, LOOP_PEAK);
  }

  const rng = makeRng(53);
  const duration = effect === 'demolish' ? 0.22 : 0.14;
  const pitch = effect === 'place' ? 1030 : effect === 'build' ? 580 : 175;
  const grit = effect === 'demolish' ? 0.8 : 0.2;
  const signal = new Float32Array(Math.max(4, Math.round(rate * duration)));
  for (let i = 0; i < signal.length; i++) {
    const t = i / rate;
    const phase = 2 * Math.PI * pitch * t * (1 - t * 1.6);
    const attack = (1 - Math.exp(-1500 * t)) * (1 - t / duration) ** 3;
    signal[i] = (Math.sin(phase) + grit * (rng() * 2 - 1)) * attack;
  }
  return normalize(signal, LOOP_PEAK);
}

/**
 * Tactile, warm UI cues replacing harsh raw sine beeps:
 * wooden/mechanical clicks for buttons and soft celesta/brass chimes for notifications and stations.
 */
export function renderUiCue(cue: UiCue, sampleRate: number): Float32Array {
  const rng = makeRng(
    cue === 'click'
      ? 101
      : cue === 'open'
        ? 103
        : cue === 'close'
          ? 107
          : cue === 'news'
            ? 109
            : cue === 'register'
              ? 113
              : 127,
  );
  const duration =
    cue === 'click'
      ? 0.042
      : cue === 'open'
        ? 0.125
        : cue === 'close'
          ? 0.105
          : cue === 'register'
            ? 0.22
            : cue === 'news'
              ? 0.28
              : 0.34;
  const length = Math.max(4, Math.round(sampleRate * duration));
  const buf = new Float64Array(length);
  const twoPi = 2 * Math.PI;
  const fadeLen = Math.max(2, Math.round(sampleRate * 0.008));
  let noiseLp = 0;

  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    const rawNoise = rng() * 2 - 1;
    noiseLp += (rawNoise - noiseLp) * 0.28;
    const fadeOut = i > length - fadeLen ? (length - 1 - i) / fadeLen : 1;

    let sample = 0;
    switch (cue) {
      case 'click': {
        const body = Math.sin(twoPi * (360 * t - 1100 * t * t)) * Math.exp(-110 * t);
        const knock = Math.sin(twoPi * 1120 * t) * Math.exp(-260 * t) * 0.45;
        const wood = noiseLp * Math.exp(-220 * t) * 0.35;
        sample = (body + knock + wood) * (1 - Math.exp(-900 * t));
        break;
      }
      case 'open': {
        const tap1 =
          (Math.sin(twoPi * 523.25 * t) +
            0.18 * Math.sin(twoPi * 1569.75 * t) * Math.exp(-55 * t)) *
          Math.exp(-34 * t) *
          (1 - Math.exp(-550 * t));
        const t2 = t - 0.038;
        const tap2 =
          t2 > 0
            ? (Math.sin(twoPi * 783.99 * t2) +
                0.16 * Math.sin(twoPi * 2351.97 * t2) * Math.exp(-65 * t2)) *
              Math.exp(-26 * t2) *
              (1 - Math.exp(-550 * t2)) *
              0.9
            : 0;
        sample = tap1 * 0.7 + tap2 + noiseLp * Math.exp(-240 * t) * 0.12;
        break;
      }
      case 'close': {
        const tap1 = Math.sin(twoPi * 392 * t) * Math.exp(-42 * t) * (1 - Math.exp(-550 * t));
        const t2 = t - 0.032;
        const tap2 =
          t2 > 0
            ? Math.sin(twoPi * 293.66 * t2) * Math.exp(-38 * t2) * (1 - Math.exp(-550 * t2)) * 0.85
            : 0;
        sample = tap1 * 0.65 + tap2 + noiseLp * Math.exp(-260 * t) * 0.14;
        break;
      }
      case 'news': {
        const n1 =
          (Math.sin(twoPi * 783.99 * t) +
            0.25 * Math.sin(twoPi * 1567.98 * t) * Math.exp(-16 * t)) *
          Math.exp(-11 * t) *
          (1 - Math.exp(-240 * t));
        const t2 = t - 0.068;
        const n2 =
          t2 > 0
            ? (Math.sin(twoPi * 1046.5 * t2) +
                0.22 * Math.sin(twoPi * 2093 * t2) * Math.exp(-18 * t2)) *
              Math.exp(-9.5 * t2) *
              (1 - Math.exp(-240 * t2))
            : 0;
        sample = n1 * 0.65 + n2 * 0.85;
        break;
      }
      case 'register': {
        const drawer =
          noiseLp * Math.exp(-180 * t) * 0.22 + Math.sin(twoPi * 280 * t) * Math.exp(-90 * t) * 0.2;
        const c1 =
          (Math.sin(twoPi * 1318.5 * t) + 0.2 * Math.sin(twoPi * 2637 * t) * Math.exp(-24 * t)) *
          Math.exp(-18 * t) *
          (1 - Math.exp(-400 * t));
        const t2 = t - 0.052;
        const c2 =
          t2 > 0
            ? (Math.sin(twoPi * 1975.5 * t2) +
                0.15 * Math.sin(twoPi * 3951 * t2) * Math.exp(-28 * t2)) *
              Math.exp(-13 * t2) *
              (1 - Math.exp(-400 * t2))
            : 0;
        sample = drawer + c1 * 0.55 + c2 * 0.7;
        break;
      }
      case 'bell': {
        const hammer = noiseLp * Math.exp(-220 * t) * 0.16;
        const f0 = 880;
        const ring =
          Math.sin(twoPi * f0 * t) * Math.exp(-8.5 * t) +
          0.32 * Math.sin(twoPi * f0 * 2.003 * t) * Math.exp(-14 * t) +
          0.12 * Math.sin(twoPi * f0 * 3.01 * t) * Math.exp(-22 * t);
        sample = (ring * (1 - Math.exp(-360 * t)) + hammer) * 0.75;
        break;
      }
    }
    buf[i] = sample * Math.max(0, Math.min(1, fadeOut));
  }

  if (sampleRate >= 4000) {
    filter(buf, biquad('lowpass', cue === 'register' ? 5200 : 4200, sampleRate));
  }
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = buf[i]!;
  return normalize(out, 0.38);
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
  chuff: { seconds: 0.95, fromHz: 124, toHz: 52, vibrato: 19, rasp: 0.88, syllables: 2 },
  'bear-growl': { seconds: 0.88, fromHz: 66, toHz: 36, vibrato: 10, rasp: 0.78, syllables: 1 },
  'wheeze-honk': { seconds: 1.1, fromHz: 94, toHz: 54, vibrato: 16, rasp: 0.72, syllables: 3 },
  snort: { seconds: 0.58, fromHz: 132, toHz: 64, vibrato: 11, rasp: 0.92, syllables: 2 },
  bleat: { seconds: 0.62, fromHz: 465, toHz: 340, vibrato: 42, rasp: 0.24, syllables: 2 },
  honk: { seconds: 0.68, fromHz: 620, toHz: 430, vibrato: 54, rasp: 0.34, syllables: 3 },
  hoot: { seconds: 0.92, fromHz: 148, toHz: 84, vibrato: 18, rasp: 0.52, syllables: 3 },
  bellow: { seconds: 1.15, fromHz: 58, toHz: 32, vibrato: 8, rasp: 0.85, syllables: 1 },
  whistle: { seconds: 0.85, fromHz: 1450, toHz: 2480, vibrato: 240, rasp: 0.08, syllables: 3 },
  orca: { seconds: 1.35, fromHz: 420, toHz: 760, vibrato: 48, rasp: 0.24, syllables: 2 },
  shark: { seconds: 0.78, fromHz: 94, toHz: 52, vibrato: 10, rasp: 0.72, syllables: 1 },
  manta: { seconds: 0.92, fromHz: 260, toHz: 390, vibrato: 18, rasp: 0.12, syllables: 1 },
  turtle: { seconds: 0.72, fromHz: 185, toHz: 120, vibrato: 10, rasp: 0.34, syllables: 1 },
  octopus: { seconds: 0.76, fromHz: 145, toHz: 82, vibrato: 14, rasp: 0.48, syllables: 2 },
  beluga: { seconds: 1.05, fromHz: 1680, toHz: 2850, vibrato: 310, rasp: 0.06, syllables: 4 },
  'reef-fish': { seconds: 0.64, fromHz: 920, toHz: 1480, vibrato: 95, rasp: 0.12, syllables: 4 },
  'macaw-squawk': { seconds: 0.62, fromHz: 1380, toHz: 760, vibrato: 92, rasp: 0.78, syllables: 2 },
  'toucan-croak': { seconds: 0.72, fromHz: 520, toHz: 310, vibrato: 44, rasp: 0.84, syllables: 3 },
  'owl-hoot': { seconds: 1.05, fromHz: 410, toHz: 340, vibrato: 14, rasp: 0.14, syllables: 2 },
  'eagle-cry': { seconds: 0.88, fromHz: 2150, toHz: 1420, vibrato: 110, rasp: 0.28, syllables: 2 },
  'peafowl-call': { seconds: 0.96, fromHz: 940, toHz: 1260, vibrato: 64, rasp: 0.46, syllables: 2 },
  'crane-trumpet': { seconds: 0.84, fromHz: 740, toHz: 560, vibrato: 48, rasp: 0.36, syllables: 3 },
};

/** Seeded, band-limited calls with a pitch contour and one or more tapered syllables. */
export function renderAnimalCall(voice: AnimalCallVoice, sampleRate: number): Float32Array {
  const { seconds, fromHz, toHz, vibrato, rasp, syllables } = ANIMAL_CALLS[voice];
  const signal = new Float32Array(Math.max(2, Math.round(seconds * sampleRate)));
  const random = makeRng(fromHz);
  let phase = 0;
  let breath = 0;
  const isDolphin = voice === 'whistle';
  const isOrca = voice === 'orca';
  const isBeluga = voice === 'beluga';
  const isReefFish = voice === 'reef-fish';
  for (let i = 0; i < signal.length; i++) {
    const progress = i / (signal.length - 1);
    const time = i / sampleRate;
    const sweep = isBeluga
      ? // Melodic "sea canary" bell-like whistle & joyful chirping trill contour
        fromHz +
        (toHz - fromHz) * (0.45 + 0.55 * Math.sin(Math.PI * progress * 2.5)) +
        vibrato * Math.sin(time * 58)
      : isReefFish
        ? // Effervescent bubble-pop harmonic shimmer
          fromHz + (toHz - fromHz) * ((progress * 4) % 1) ** 0.6 + vibrato * Math.sin(time * 68)
        : isDolphin
          ? fromHz + (toHz - fromHz) * Math.sin(Math.PI * progress) + vibrato * Math.sin(time * 42)
          : isOrca
            ? fromHz +
              (toHz - fromHz) * (0.5 - 0.5 * Math.cos(Math.PI * 2 * progress)) +
              vibrato * Math.sin(time * 18)
            : fromHz + (toHz - fromHz) * progress + vibrato * Math.sin(time * 32);
    phase += (2 * Math.PI * Math.min(sweep, sampleRate / 8)) / sampleRate;
    breath += (random() * 2 - 1 - breath) * 0.22;
    const envelope =
      Math.sin(Math.PI * progress) *
      Math.abs(Math.sin(Math.PI * progress * syllables)) ** (syllables === 1 ? 0.3 : 1.5);
    const harmonics = isOrca
      ? Math.sin(2 * phase + 0.5) * 0.68 + Math.sin(3 * phase) * 0.42 + Math.sin(4 * phase) * 0.22
      : isBeluga
        ? Math.sin(2 * phase + 0.3) * 0.44 + Math.sin(3 * phase) * 0.22
        : Math.sin(2 * phase + 0.9) * 0.52 + Math.sin(3 * phase) * 0.26;
    // Brief dolphin/beluga echolocation clicks or reef bubble pops
    const click =
      (isDolphin || isBeluga) &&
      progress > 0.58 &&
      Math.floor(time * (isBeluga ? 44 : 38)) !==
        Math.floor((time - 1 / sampleRate) * (isBeluga ? 44 : 38))
        ? isBeluga
          ? 0.34
          : 0.42
        : 0;
    signal[i] =
      envelope * (Math.sin(phase) + rasp * (harmonics + breath * 1.5)) +
      click * Math.sin(Math.PI * progress);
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

const DRIVE_GAIN = 1.65;
const DRIVE_NORM = Math.tanh(DRIVE_GAIN);
const DETUNE_PIPE_UP = 2 ** (3.5 / 1200);
const DETUNE_PIPE_DOWN = 2 ** (-3.5 / 1200);
const DETUNE_STR_UP = 2 ** (5.2 / 1200);
const DETUNE_STR_DOWN = 2 ** (-5.0 / 1200);

/** Smooth raised-cosine gate envelope using our fast sine table (cosine = sin(t + 0.25)). */
function gateEnv(i: number, attack: number, length: number, tail: number): number {
  if (i < attack) return 0.5 - 0.5 * fastSin(0.5 * (i / attack) + 0.25);
  if (i < length) return 1;
  const rel = (i - length) / tail;
  return rel >= 1 ? 0 : 0.5 + 0.5 * fastSin(0.5 * rel + 0.25);
}

function mixNote(
  out: Float64Array,
  sampleRate: number,
  beatSeconds: number,
  note: Note,
  rng: () => number,
): void {
  const outLen = out.length;
  const start = Math.round(note.beat * beatSeconds * sampleRate);
  const length = Math.max(1, Math.round(note.beats * beatSeconds * sampleRate));
  const tail = Math.max(1, Math.round(RELEASE_SECONDS[note.voice] * sampleRate));
  const total = length + tail;
  const attack = Math.max(1, Math.round(ATTACK_SECONDS[note.voice] * sampleRate));
  const frequency = midiFrequency(note.midi);
  const dt = frequency / sampleRate;
  const invRate = 1 / sampleRate;
  const level = note.level;
  const phaseJitter = (note.midi * 1.6180339) % 1;
  let pos = ((start % outLen) + outLen) % outLen;

  switch (note.voice) {
    case 'calliope': {
      const vibTurns = (0.0042 * frequency) / 4.8 / (2 * Math.PI);
      const dt1 = dt * DETUNE_PIPE_UP;
      const dt2 = dt * DETUNE_PIPE_DOWN;
      const chiffStep = Math.exp(-110 * invRate);
      const bodyStep = Math.exp(-3.5 * invRate);
      let p1 = phaseJitter;
      let p2 = phaseJitter;
      let chiffEnv = 0.08;
      let bodyEnv = 0.12;
      for (let i = 0; i < total; i++) {
        const t = i * invRate;
        const vibOnset = t <= 0.08 ? 0 : t >= 0.26 ? 1 : (t - 0.08) / 0.18;
        const vib = vibOnset > 0 ? vibTurns * vibOnset * fastSin(4.8 * t) : 0;
        const q1 = p1 + vib;
        const q2 = p2 + vib * 0.85;
        const pipe1 = fastSin(q1) + 0.36 * fastSin(2 * q1) + 0.14 * fastSin(3 * q1);
        const pipe2 = fastSin(q2) + 0.28 * fastSin(2 * q2) + 0.08 * fastSin(3 * q2);
        const chiff = chiffEnv > 0.0002 ? (rng() * 2 - 1) * chiffEnv : 0;
        const sample = ((pipe1 + pipe2) * 0.36 + chiff) * (0.88 + bodyEnv);
        out[pos]! += sample * gateEnv(i, attack, length, tail) * level;
        p1 += dt1;
        p2 += dt2;
        chiffEnv *= chiffStep;
        bodyEnv *= bodyStep;
        if (++pos >= outLen) pos = 0;
      }
      return;
    }
    case 'organ': {
      const dt1 = dt * DETUNE_PIPE_UP;
      const dt2 = dt * DETUNE_PIPE_DOWN;
      let p0 = phaseJitter;
      let p1 = phaseJitter;
      let p2 = phaseJitter;
      for (let i = 0; i < total; i++) {
        const body =
          0.52 * (fastSin(p1) + fastSin(p2)) +
          0.22 * fastSin(2 * p1) +
          0.1 * fastSin(3 * p2) +
          0.16 * fastSin(0.5 * p0);
        out[pos]! += body * 0.62 * gateEnv(i, attack, length, tail) * level;
        p0 += dt;
        p1 += dt1;
        p2 += dt2;
        if (++pos >= outLen) pos = 0;
      }
      return;
    }
    case 'brass': {
      const dt1 = dt * DETUNE_PIPE_UP;
      const dt2 = dt * DETUNE_PIPE_DOWN;
      const bloomStep = Math.exp(-11 * invRate);
      const bodyStep = Math.exp(-2.8 * invRate);
      let p0 = phaseJitter;
      let p1 = phaseJitter;
      let p2 = phaseJitter;
      let invBloom = 1;
      let bodyEnv = 0.18;
      for (let i = 0; i < total; i++) {
        const bloom = 1 - invBloom;
        const bloom2 = bloom * bloom;
        const sample =
          (0.55 * (fastSin(p1) + fastSin(p2)) +
            0.42 * bloom * fastSin(2 * p0) +
            0.2 * bloom2 * fastSin(3 * p0) +
            0.08 * bloom2 * fastSin(4 * p0)) *
          0.56 *
          (0.82 + bodyEnv);
        out[pos]! += sample * gateEnv(i, attack, length, tail) * level;
        p0 += dt;
        p1 += dt1;
        p2 += dt2;
        invBloom *= bloomStep;
        bodyEnv *= bodyStep;
        if (++pos >= outLen) pos = 0;
      }
      return;
    }
    case 'woodwind': {
      const vibTurns = (0.0038 * frequency) / 5.0 / (2 * Math.PI);
      const breathStep = Math.exp(-85 * invRate);
      const h3Step = Math.exp(-1.5 * invRate);
      const h5Step = Math.exp(-4 * invRate);
      const bodyStep = Math.exp(-2.5 * invRate);
      let p = phaseJitter;
      let breathEnv = 0.07;
      let h3Env = 0.18;
      let h5Env = 0.05;
      let bodyEnv = 0.14;
      for (let i = 0; i < total; i++) {
        const t = i * invRate;
        const vibOnset = t <= 0.1 ? 0 : t >= 0.3 ? 1 : (t - 0.1) / 0.2;
        const pv = vibOnset > 0 ? p + vibTurns * vibOnset * fastSin(5.0 * t) : p;
        const breath = breathEnv > 0.0002 ? (rng() * 2 - 1) * breathEnv : 0;
        const tone =
          fastSin(pv) + 0.22 * fastSin(2 * pv) + h3Env * fastSin(3 * pv) + h5Env * fastSin(5 * pv);
        out[pos]! +=
          (tone * 0.68 + breath) * (0.86 + bodyEnv) * gateEnv(i, attack, length, tail) * level;
        p += dt;
        breathEnv *= breathStep;
        h3Env *= h3Step;
        h5Env *= h5Step;
        bodyEnv *= bodyStep;
        if (++pos >= outLen) pos = 0;
      }
      return;
    }
    case 'marimba': {
      const d1 = Math.exp(-4.8 * invRate);
      const d2 = Math.exp(-16 * invRate);
      const d4 = Math.exp(-28 * invRate);
      let p = phaseJitter;
      let e1 = 1;
      let e2 = 0.1;
      let e4 = 0.26;
      for (let i = 0; i < total; i++) {
        const sample = (fastSin(p) * e1 + fastSin(2 * p) * e2 + fastSin(4 * p) * e4) * 0.85;
        out[pos]! += sample * gateEnv(i, attack, length, tail) * level;
        p += dt;
        e1 *= d1;
        e2 *= d2;
        e4 *= d4;
        if (++pos >= outLen) pos = 0;
      }
      return;
    }
    case 'celesta': {
      const d1 = Math.exp(-3.2 * invRate);
      const d2 = Math.exp(-6.5 * invRate);
      const d3 = Math.exp(-12 * invRate);
      const d4 = Math.exp(-22 * invRate);
      let p = phaseJitter;
      let e1 = 1;
      let e2 = 0.28;
      let e3 = 0.11;
      let e4 = 0.05;
      for (let i = 0; i < total; i++) {
        const sample =
          (fastSin(p) * e1 + fastSin(2 * p) * e2 + fastSin(3 * p) * e3 + fastSin(4 * p) * e4) *
          0.78;
        out[pos]! += sample * gateEnv(i, attack, length, tail) * level;
        p += dt;
        e1 *= d1;
        e2 *= d2;
        e3 *= d3;
        e4 *= d4;
        if (++pos >= outLen) pos = 0;
      }
      return;
    }
    case 'pizzicato': {
      const d1 = Math.exp(-5.2 * invRate);
      const d2 = Math.exp(-11 * invRate);
      const d3 = Math.exp(-20 * invRate);
      const d4 = Math.exp(-32 * invRate);
      let p = phaseJitter;
      let e1 = 1;
      let e2 = 0.42;
      let e3 = 0.18;
      let e4 = 0.07;
      for (let i = 0; i < total; i++) {
        const sample =
          (fastSin(p) * e1 + fastSin(2 * p) * e2 + fastSin(3 * p) * e3 + fastSin(4 * p) * e4) *
          0.72;
        out[pos]! += sample * gateEnv(i, attack, length, tail) * level;
        p += dt;
        e1 *= d1;
        e2 *= d2;
        e3 *= d3;
        e4 *= d4;
        if (++pos >= outLen) pos = 0;
      }
      return;
    }
    case 'strings': {
      const dt1 = dt * DETUNE_STR_UP;
      const dt2 = dt * DETUNE_STR_DOWN;
      let p0 = phaseJitter;
      let p1 = phaseJitter;
      let p2 = phaseJitter;
      for (let i = 0; i < total; i++) {
        const v0 = fastSin(p0) + 0.35 * fastSin(2 * p0) + 0.14 * fastSin(3 * p0);
        const v1 = fastSin(p1) + 0.32 * fastSin(2 * p1) + 0.12 * fastSin(3 * p1);
        const v2 = fastSin(p2) + 0.32 * fastSin(2 * p2) + 0.12 * fastSin(3 * p2);
        out[pos]! += (v0 + v1 + v2) * 0.24 * gateEnv(i, attack, length, tail) * level;
        p0 += dt;
        p1 += dt1;
        p2 += dt2;
        if (++pos >= outLen) pos = 0;
      }
      return;
    }
    case 'reed': {
      const vibTurns = (0.003 * frequency) / 5.2 / (2 * Math.PI);
      const dt1 = dt * DETUNE_PIPE_UP;
      const dt2 = dt * DETUNE_PIPE_DOWN;
      let p1 = phaseJitter;
      let p2 = phaseJitter;
      for (let i = 0; i < total; i++) {
        const t = i * invRate;
        const vibOnset = t <= 0.08 ? 0 : t >= 0.23 ? 1 : (t - 0.08) / 0.15;
        const vib = vibOnset > 0 ? vibTurns * vibOnset * fastSin(5.2 * t) : 0;
        const q1 = p1 + vib;
        const q2 = p2 + vib;
        const r1 =
          fastSin(q1) + 0.28 * fastSin(2 * q1) + 0.22 * fastSin(3 * q1) + 0.08 * fastSin(5 * q1);
        const r2 = fastSin(q2) + 0.24 * fastSin(2 * q2) + 0.18 * fastSin(3 * q2);
        out[pos]! += (r1 + r2) * 0.34 * gateEnv(i, attack, length, tail) * level;
        p1 += dt1;
        p2 += dt2;
        if (++pos >= outLen) pos = 0;
      }
      return;
    }
    case 'pad': {
      const dt1 = dt * DETUNE_STR_UP;
      const dt2 = dt * DETUNE_STR_DOWN;
      let p0 = phaseJitter;
      let p1 = phaseJitter;
      let p2 = phaseJitter;
      for (let i = 0; i < total; i++) {
        const sample =
          (fastSin(p1) +
            fastSin(p2) +
            0.4 * (fastSin(2 * p1) + fastSin(2 * p2)) +
            0.14 * fastSin(3 * p0)) *
          0.32;
        out[pos]! += sample * gateEnv(i, attack, length, tail) * level;
        p0 += dt;
        p1 += dt1;
        p2 += dt2;
        if (++pos >= outLen) pos = 0;
      }
      return;
    }
    case 'lead': {
      const vibTurns = (0.0032 * frequency) / 5.0 / (2 * Math.PI);
      const d2 = Math.exp(-1.2 * invRate);
      const d3 = Math.exp(-3 * invRate);
      const db = Math.exp(-3 * invRate);
      let p = phaseJitter;
      let e2 = 0.3;
      let e3 = 0.12;
      let eb = 0.16;
      for (let i = 0; i < total; i++) {
        const t = i * invRate;
        const vibOnset = t <= 0.12 ? 0 : t >= 0.32 ? 1 : (t - 0.12) / 0.2;
        const pv = vibOnset > 0 ? p + vibTurns * vibOnset * fastSin(5.0 * t) : p;
        const sample =
          (fastSin(pv) + e2 * fastSin(2 * pv) + e3 * fastSin(3 * pv)) * 0.68 * (0.84 + eb);
        out[pos]! += sample * gateEnv(i, attack, length, tail) * level;
        p += dt;
        e2 *= d2;
        e3 *= d3;
        eb *= db;
        if (++pos >= outLen) pos = 0;
      }
      return;
    }
    case 'bass': {
      const d2 = Math.exp(-3.5 * invRate);
      const d3 = Math.exp(-8 * invRate);
      const d4 = Math.exp(-14 * invRate);
      const db = Math.exp(-4.5 * invRate);
      let p = phaseJitter;
      let e2 = 0.42;
      let e3 = 0.16;
      let e4 = 0.06;
      let eb = 0.18;
      for (let i = 0; i < total; i++) {
        const sample =
          (fastSin(p) + e2 * fastSin(2 * p) + e3 * fastSin(3 * p) + e4 * fastSin(4 * p)) *
          0.64 *
          (0.82 + eb);
        out[pos]! += sample * gateEnv(i, attack, length, tail) * level;
        p += dt;
        e2 *= d2;
        e3 *= d3;
        e4 *= d4;
        eb *= db;
        if (++pos >= outLen) pos = 0;
      }
      return;
    }
    case 'pluck': {
      const d1 = Math.exp(-4.2 * invRate);
      const d2 = Math.exp(-9.5 * invRate);
      const d3 = Math.exp(-16 * invRate);
      const d4 = Math.exp(-26 * invRate);
      let p = phaseJitter;
      let e1 = 1;
      let e2 = 0.46;
      let e3 = 0.22;
      let e4 = 0.09;
      for (let i = 0; i < total; i++) {
        const sample =
          (fastSin(p) * e1 + fastSin(2 * p) * e2 + fastSin(3 * p) * e3 + fastSin(4 * p) * e4) * 0.7;
        out[pos]! += sample * gateEnv(i, attack, length, tail) * level;
        p += dt;
        e1 *= d1;
        e2 *= d2;
        e3 *= d3;
        e4 *= d4;
        if (++pos >= outLen) pos = 0;
      }
      return;
    }
    case 'kick': {
      const dAmp = Math.exp(-14 * invRate);
      const dPitch = Math.exp(-24 * invRate);
      let amp = 0.92;
      let pitchBoost = 62;
      let p = 0;
      for (let i = 0; i < total; i++) {
        p += (46 + pitchBoost) * invRate;
        out[pos]! += fastSin(p) * amp * gateEnv(i, attack, length, tail) * level;
        amp *= dAmp;
        pitchBoost *= dPitch;
        if (++pos >= outLen) pos = 0;
      }
      return;
    }
    case 'hat': {
      const dAmp = Math.exp(-55 * invRate);
      let amp = 0.72;
      let noiseState = 0;
      let warmLp = 0;
      for (let i = 0; i < total; i++) {
        const noise = rng() * 2 - 1;
        const hp = noise - noiseState;
        noiseState = noise * 0.85;
        warmLp += (hp - warmLp) * 0.42;
        out[pos]! += warmLp * amp * gateEnv(i, attack, length, tail) * level;
        amp *= dAmp;
        if (++pos >= outLen) pos = 0;
      }
      return;
    }
    case 'bell': {
      const dIdx = Math.exp(-3.8 * invRate);
      const d1 = Math.exp(-2.4 * invRate);
      const d3 = Math.exp(-7 * invRate);
      let p = phaseJitter;
      let idx = 0.85 / (2 * Math.PI);
      let e1 = 1;
      let e3 = 0.18;
      for (let i = 0; i < total; i++) {
        const sample = (fastSin(p + idx * fastSin(2 * p)) * e1 + e3 * fastSin(3 * p)) * 0.78;
        out[pos]! += sample * gateEnv(i, attack, length, tail) * level;
        p += dt;
        idx *= dIdx;
        e1 *= d1;
        e3 *= d3;
        if (++pos >= outLen) pos = 0;
      }
      return;
    }
    case 'steel': {
      const dIdx = Math.exp(-5.5 * invRate);
      const d1 = Math.exp(-2.8 * invRate);
      const d2 = Math.exp(-4.5 * invRate);
      let p = phaseJitter;
      let idx = 0.95 / (2 * Math.PI);
      let e1 = 1;
      let e2 = 0.24;
      for (let i = 0; i < total; i++) {
        const sample = (fastSin(p + idx * fastSin(2 * p)) * e1 + e2 * fastSin(2 * p)) * 0.74;
        out[pos]! += sample * gateEnv(i, attack, length, tail) * level;
        p += dt;
        idx *= dIdx;
        e1 *= d1;
        e2 *= d2;
        if (++pos >= outLen) pos = 0;
      }
      return;
    }
    case 'snare': {
      const dNoise = Math.exp(-22 * invRate);
      const dShell = Math.exp(-28 * invRate);
      const shellDt = 185 * invRate;
      let eNoise = 0.52;
      let eShell = 0.45;
      let pShell = 0;
      let noiseState = 0;
      let warmLp = 0;
      for (let i = 0; i < total; i++) {
        const noise = rng() * 2 - 1;
        const hp = noise - noiseState;
        noiseState = noise * 0.75;
        warmLp += (hp - warmLp) * 0.35;
        const sample = warmLp * eNoise + fastSin(pShell) * eShell;
        out[pos]! += sample * gateEnv(i, attack, length, tail) * level;
        pShell += shellDt;
        eNoise *= dNoise;
        eShell *= dShell;
        if (++pos >= outLen) pos = 0;
      }
      return;
    }
    case 'tom': {
      const dAmp = Math.exp(-7.5 * invRate);
      const dPitch = Math.exp(-13 * invRate);
      const dH2 = Math.exp(-18 * invRate);
      let amp = 0.88;
      let boost = frequency * 0.42;
      let h2 = 0.14;
      let p = 0;
      for (let i = 0; i < total; i++) {
        p += (frequency + boost) * invRate;
        const sample = (fastSin(p) + h2 * fastSin(2 * p)) * amp;
        out[pos]! += sample * gateEnv(i, attack, length, tail) * level;
        amp *= dAmp;
        boost *= dPitch;
        h2 *= dH2;
        if (++pos >= outLen) pos = 0;
      }
      return;
    }
    case 'square':
    case 'pulse': {
      const duty = note.voice === 'square' ? 0.5 : 0.28;
      const lpAlpha = note.voice === 'square' ? 0.32 : 0.28;
      const scale = note.voice === 'square' ? 0.88 : 0.85;
      let p = 0;
      let warmLp = 0;
      for (let i = 0; i < total; i++) {
        const raw = 0.5 * pulseWave(p, dt, duty);
        warmLp += (raw - warmLp) * lpAlpha;
        out[pos]! += warmLp * scale * gateEnv(i, attack, length, tail) * level;
        p += dt;
        if (p >= 1) p -= Math.floor(p);
        if (++pos >= outLen) pos = 0;
      }
      return;
    }
    case 'drive': {
      const dBody = Math.exp(-5 * invRate);
      let p = phaseJitter;
      let warmLp = 0;
      let bodyEnv = 0.2;
      for (let i = 0; i < total; i++) {
        const saw =
          fastSin(p) + 0.48 * fastSin(2 * p) + 0.26 * fastSin(3 * p) + 0.12 * fastSin(4 * p);
        const sat = Math.tanh(DRIVE_GAIN * saw * 0.55) / DRIVE_NORM;
        warmLp += (sat - warmLp) * 0.45;
        out[pos]! += warmLp * (0.8 + bodyEnv) * gateEnv(i, attack, length, tail) * level;
        p += dt;
        bodyEnv *= dBody;
        if (++pos >= outLen) pos = 0;
      }
      return;
    }
  }
}

const LOOPS: Record<MusicStyle, LoopSpec> = {
  ...CORE_LOOPS,
  ...STYLE_LOOPS,
};

/** Metadata for a music loop (bars, meter, tempo). */
export function musicLoopSpec(style: MusicStyle): Omit<LoopSpec, 'notes'> {
  const { tempo, beatsPerBar, bars, warmthHz, reverbMix, reverbDecay } = LOOPS[style];
  return { tempo, beatsPerBar, bars, warmthHz, reverbMix, reverbDecay };
}

/** Length in samples of a music loop at the given rate. */
export function musicLoopLength(style: MusicStyle, sampleRate: number): number {
  const spec = LOOPS[style];
  return Math.round(spec.bars * spec.beatsPerBar * (60 / spec.tempo) * sampleRate);
}

/** Renders one seamless, warm, room-reverbed, peak-normalized loop of the given style. */
export function renderMusicLoop(style: MusicStyle, sampleRate: number): Float32Array {
  const spec = LOOPS[style];
  const beatSeconds = 60 / spec.tempo;
  const length = musicLoopLength(style, sampleRate);
  const out = new Float64Array(length);
  const rng = makeRng(1);
  for (const note of spec.notes()) mixNote(out, sampleRate, beatSeconds, note, rng);

  // Seamless circular room reverb + warm acoustic mastering (skipped at tiny synthetic test rates)
  if (sampleRate >= 4000) {
    const preRoll = Math.round(sampleRate * 0.25);
    applyCircularRoomReverb(
      out,
      sampleRate,
      spec.reverbMix ?? DEFAULT_REVERB_MIX,
      spec.reverbDecay ?? DEFAULT_REVERB_DECAY,
    );
    filterCircular(out, biquad('highpass', 32, sampleRate), preRoll);
    filterCircular(out, biquad('lowpass', spec.warmthHz ?? DEFAULT_WARMTH_HZ, sampleRate), preRoll);
  }

  // Gentle soft-headroom ceiling so transient peaks stay musical and never clip
  let peak = 0;
  for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(out[i]!));
  const loop = new Float32Array(length);
  if (peak > 0) {
    const drive = 1.15 / peak;
    const norm = Math.tanh(1.15);
    for (let i = 0; i < length; i++) {
      loop[i] = (Math.tanh(out[i]! * drive) / norm) * LOOP_PEAK;
    }
  }
  return loop;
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
