import { makeRng } from './music/rng';

const PEAK = 0.5;

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function makeBiquad(
  type: 'lowpass' | 'highpass' | 'bandpass',
  frequency: number,
  sampleRate: number,
  q = Math.SQRT1_2,
): BiquadCoeffs {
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
  const sign = type === 'highpass' ? -1 : 1;
  const half = (1 - sign * cos) / 2;
  return {
    b0: half / a0,
    b1: (sign * (1 - sign * cos)) / a0,
    b2: half / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha) / a0,
  };
}

function applyBiquad(samples: Float64Array, c: BiquadCoeffs): void {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i]!;
    const y = c.b0 * x + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    samples[i] = y;
  }
}

function normalize(samples: Float32Array, peak = PEAK): Float32Array {
  let max = 0;
  for (let i = 0; i < samples.length; i++) max = Math.max(max, Math.abs(samples[i]!));
  if (max > 0) {
    const scale = peak / max;
    for (let i = 0; i < samples.length; i++) samples[i] = samples[i]! * scale;
  }
  return samples;
}

/**
 * Water plunge splash + panicked vocal gasp + rising underwater bubbles for drowning guests.
 */
export function renderDrownSfx(rate: number): Float32Array {
  const duration = 0.92;
  const length = Math.max(4, Math.round(rate * duration));
  const rng = makeRng(241);
  const plunge = new Float64Array(length);
  const gasp = new Float64Array(length);
  const bubbles = new Float64Array(length);
  const twoPi = 2 * Math.PI;

  const bubbleEvents: ReadonlyArray<readonly [start: number, dur: number, f0: number, f1: number]> =
    [
      [0.24, 0.085, 290, 720],
      [0.34, 0.075, 360, 860],
      [0.44, 0.09, 260, 640],
      [0.56, 0.08, 410, 940],
      [0.68, 0.095, 320, 790],
    ];

  let gaspPhase = 0;
  for (let i = 0; i < length; i++) {
    const t = i / rate;
    const p = t / duration;
    const noise = rng() * 2 - 1;

    // Plunging water splash + hollow cavity bloop
    const bloopHz = 210 * Math.exp(-11 * t) + 85;
    const bloop = Math.sin(twoPi * bloopHz * t) * Math.exp(-12 * t) * 0.72;
    const splashEnv = (1 - Math.exp(-90 * t)) * Math.exp(-4.8 * t);
    plunge[i] = bloop + noise * splashEnv * 0.95;

    // Short panicked vocal gasp / yelp right after hitting water (0.04..0.28s)
    if (t >= 0.03 && t <= 0.3) {
      const gt = (t - 0.03) / 0.27;
      const voiceHz = Math.min(rate * 0.35, 420 + 260 * Math.sin(gt * Math.PI));
      gaspPhase += (twoPi * voiceHz) / rate;
      const vocal =
        Math.sin(gaspPhase) + 0.55 * Math.sin(2 * gaspPhase) + 0.3 * Math.sin(3 * gaspPhase);
      gasp[i] = (vocal * 0.65 + noise * 0.25) * Math.sin(gt * Math.PI) ** 1.3;
    }

    // Rising chirping bubbles
    let bSum = 0;
    for (let b = 0; b < bubbleEvents.length; b++) {
      const [start, dur, f0, f1] = bubbleEvents[b]!;
      if (t >= start && t <= start + dur) {
        const bt = (t - start) / dur;
        const hz = Math.min(rate * 0.4, f0 + (f1 - f0) * bt * bt);
        bSum += Math.sin(twoPi * hz * (t - start)) * Math.sin(bt * Math.PI) * (1 - p * 0.25);
      }
    }
    bubbles[i] = bSum * 0.55;
  }

  if (rate >= 4000) {
    applyBiquad(plunge, makeBiquad('highpass', 95, rate));
    applyBiquad(plunge, makeBiquad('lowpass', 3600, rate));
    applyBiquad(gasp, makeBiquad('bandpass', 920, rate, 2.2));
  }

  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    out[i] = plunge[i]! * 0.9 + gasp[i]! * 0.85 + bubbles[i]! * 0.85;
  }
  return normalize(out, PEAK);
}

/**
 * Punchy booming coaster crash explosion + sharp shockwave crack + metallic crunch & debris.
 */
export function renderExplosionSfx(rate: number): Float32Array {
  const duration = 1.65;
  const length = Math.max(4, Math.round(rate * duration));
  const rng = makeRng(251);
  const boom = new Float64Array(length);
  const crack = new Float64Array(length);
  const metal = new Float64Array(length);
  const twoPi = 2 * Math.PI;

  let subPhase = 0;
  for (let i = 0; i < length; i++) {
    const t = i / rate;
    const p = t / duration;
    const noise = rng() * 2 - 1;

    // Massive sub-bass concussion drop (135 Hz -> 26 Hz) + roaring blast rumble
    const subHz = 26 + 109 * Math.exp(-8.5 * t);
    subPhase += (twoPi * subHz) / rate;
    const sub = Math.tanh(Math.sin(subPhase) * 2.2) * Math.exp(-2.8 * t) * (1 - Math.exp(-260 * t));
    const rumbleEnv = (1 - Math.exp(-42 * t)) * Math.pow(Math.max(0, 1 - p), 1.65);
    boom[i] = sub * 1.15 + noise * rumbleEnv * 1.1;

    // Sharp blinding detonation transient crack
    const crackEnv = (1 - Math.exp(-1200 * t)) * Math.exp(-26 * t);
    crack[i] = noise * crackEnv;

    // Metallic crunch & tearing steel debris clangs (0.02..0.85s)
    if (t >= 0.015 && t <= 0.9) {
      const mt = t - 0.015;
      const clang =
        Math.sin(twoPi * 412 * mt) * 0.45 +
        Math.sin(twoPi * 739 * mt) * 0.35 +
        Math.sin(twoPi * 1187 * mt) * 0.25 +
        Math.sin(twoPi * 1843 * mt) * 0.18;
      const crunchEnv = Math.exp(-5.4 * mt) * (0.65 + 0.35 * Math.sin(twoPi * 23 * mt));
      metal[i] = (clang * 0.55 + noise * 0.65) * crunchEnv;
    }
  }

  if (rate >= 4000) {
    applyBiquad(boom, makeBiquad('lowpass', 320, rate));
    applyBiquad(boom, makeBiquad('highpass', 24, rate));
    applyBiquad(crack, makeBiquad('highpass', 900, rate));
    applyBiquad(crack, makeBiquad('lowpass', 5400, rate));
    applyBiquad(metal, makeBiquad('bandpass', 1650, rate, 1.3));
  }

  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    out[i] = Math.tanh((boom[i]! * 1.35 + crack[i]! * 0.85 + metal[i]! * 0.72) * 1.2);
  }
  return normalize(out, PEAK);
}
