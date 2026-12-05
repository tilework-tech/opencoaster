import type { AnimalCallVoice } from '../sim/zoo/animal-presentation';
import type { RideCategory } from '../sim/rides/ride-types';
import { rideMusic } from '../sim/rides/ride-music';
import type { RideMusicKey } from '../sim/rides/ride-music';
import { CORE_LOOPS } from './music/core-themes';
import { makeRng } from './music/rng';
import { STYLE_LOOPS } from './music/styles';
import type { LoopSpec, Note, Voice } from './music/types';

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
  type: 'lowpass' | 'highpass',
  frequency: number,
  sampleRate: number,
  q = Math.SQRT1_2,
): Biquad {
  const f = Math.max(1, Math.min(frequency, sampleRate * 0.45));
  const w = (2 * Math.PI * f) / sampleRate;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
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
