import { renderAnimalCall } from './synth';
import { describe, expect, it } from 'vitest';
import {
  musicLoopLength,
  renderCrowdMurmur,
  renderMusicLoop,
  renderRain,
  rideMusicStyle,
} from './synth';
import type { MusicStyle } from './synth';
import { RIDE_MUSIC_STYLES } from '../sim/rides/ride-music';

const RATE = 16_000;

/** Power of one frequency component, via the Goertzel algorithm. */
function tonePower(samples: Float32Array, frequency: number, sampleRate: number): number {
  const coefficient = 2 * Math.cos((2 * Math.PI * frequency) / sampleRate);
  let s1 = 0;
  let s2 = 0;
  for (const x of samples) {
    const s = x + coefficient * s1 - s2;
    s2 = s1;
    s1 = s;
  }
  return s1 * s1 + s2 * s2 - coefficient * s1 * s2;
}

function meanPower(samples: Float32Array, frequencies: number[]): number {
  return frequencies.reduce((sum, f) => sum + tonePower(samples, f, RATE), 0) / frequencies.length;
}

/** A loop repeats seamlessly when the step from its last sample to its first is no bigger than any step inside it. */
function seamStep(loop: Float32Array): { seam: number; largestInside: number } {
  let largestInside = 0;
  for (let i = 1; i < loop.length; i++) {
    largestInside = Math.max(largestInside, Math.abs(loop[i]! - loop[i - 1]!));
  }
  return { seam: Math.abs(loop[0]! - loop[loop.length - 1]!), largestInside };
}

describe('crowd murmur and rain beds', () => {
  it('loops without a click at the seam', () => {
    const { seam, largestInside } = seamStep(renderCrowdMurmur(RATE));
    expect(seam).toBeLessThanOrEqual(largestInside);
    const rain = seamStep(renderRain(RATE));
    expect(rain.seam).toBeLessThanOrEqual(rain.largestInside);
  });

  it('keeps the crowd murmur in the voice band, far below the treble', () => {
    const murmur = renderCrowdMurmur(RATE);
    const voice = meanPower(murmur, [300, 500, 800]);
    const treble = meanPower(murmur, [4000, 6000, 7000]);
    expect(10 * Math.log10(voice / treble)).toBeGreaterThan(20);
  });

  it('keeps rain in the upper mids rather than the low end', () => {
    const rain = renderRain(RATE);
    const hiss = meanPower(rain, [2000, 3000, 4000]);
    const rumble = meanPower(rain, [100, 200, 300]);
    expect(10 * Math.log10(hiss / rumble)).toBeGreaterThan(20);
  });

  it('is deterministic and peak-limited', () => {
    const first = renderCrowdMurmur(RATE);
    const second = renderCrowdMurmur(RATE);
    expect(second).toEqual(first);
    expect(first.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0)).toBeCloseTo(0.5, 5);
  });
});

describe('ride and park music loops', () => {
  it('renders each loop for a whole number of bars', () => {
    expect(renderMusicLoop('upbeat', RATE)).toHaveLength(musicLoopLength('upbeat', RATE));
    expect(renderMusicLoop('organ', RATE)).toHaveLength(musicLoopLength('organ', RATE));
    expect(renderMusicLoop('park', RATE)).toHaveLength(musicLoopLength('park', RATE));
    expect(musicLoopLength('upbeat', 44_100)).toBe(Math.round(4 * 4 * (60 / 150) * 44_100));
  });

  it('loops every style without a click at the seam', () => {
    for (const style of ['organ', 'upbeat', 'park'] as const) {
      const { seam, largestInside } = seamStep(renderMusicLoop(style, RATE));
      expect(seam, style).toBeLessThanOrEqual(largestInside);
    }
  });

  it('plays audible music rather than silence', () => {
    for (const style of ['organ', 'upbeat', 'park'] as const) {
      const loop = renderMusicLoop(style, RATE);
      const rms = Math.sqrt(loop.reduce((sum, x) => sum + x * x, 0) / loop.length);
      expect(rms, style).toBeGreaterThan(0.05);
    }
  });

  it('gives gentle rides the organ and thrill rides the upbeat loop', () => {
    expect(rideMusicStyle('gentle')).toBe('organ');
    expect(rideMusicStyle('transport')).toBe('organ');
    expect(rideMusicStyle('thrill')).toBe('upbeat');
    expect(rideMusicStyle('coaster')).toBe('upbeat');
    expect(rideMusicStyle(undefined)).toBe('upbeat');
  });

  it('maps an explicitly chosen ride style past the category default', () => {
    expect(rideMusicStyle('gentle', 0)).toBe('organ');
    expect(rideMusicStyle('gentle', 2)).toBe('upbeat');
    expect(rideMusicStyle('coaster', 1)).toBe('organ');
    expect(rideMusicStyle('coaster', 11)).toBe(RIDE_MUSIC_STYLES[11]!.key);
    expect(rideMusicStyle('gentle', 200)).toBe('organ');
  });
});

describe('selectable ride music styles', () => {
  const styles = RIDE_MUSIC_STYLES.filter((style) => style.id > 0).map(
    (style) => style.key as MusicStyle,
  );
  const loops = new Map(styles.map((style) => [style, renderMusicLoop(style, RATE)]));

  it('renders every style as a peak-limited whole number of bars no longer than twelve seconds, deterministically', () => {
    for (const style of styles) {
      const loop = loops.get(style)!;
      expect(loop, style).toHaveLength(musicLoopLength(style, RATE));
      expect(loop.length / RATE, style).toBeLessThanOrEqual(12);
      expect(loop.every(Number.isFinite), style).toBe(true);
      expect(
        loop.reduce((peak, x) => Math.max(peak, Math.abs(x)), 0),
        style,
      ).toBeCloseTo(0.5, 5);
    }
    for (const style of [styles[2]!, styles[7]!, styles[13]!])
      expect(renderMusicLoop(style, RATE), style).toEqual(loops.get(style));
  });

  it('loops every style without a click at the seam', () => {
    for (const style of styles) {
      const { seam, largestInside } = seamStep(loops.get(style)!);
      expect(seam, style).toBeLessThanOrEqual(largestInside);
    }
  });

  it('plays audible music in every style', () => {
    for (const style of styles) {
      const loop = loops.get(style)!;
      const rms = Math.sqrt(loop.reduce((sum, x) => sum + x * x, 0) / loop.length);
      expect(rms, style).toBeGreaterThan(0.05);
    }
  });

  it('sounds different in every style', () => {
    for (let a = 0; a < styles.length; a++) {
      for (let b = a + 1; b < styles.length; b++) {
        const first = loops.get(styles[a]!)!;
        const second = loops.get(styles[b]!)!;
        const n = Math.min(first.length, second.length);
        let difference = 0;
        for (let i = 0; i < n; i++) difference += Math.abs(first[i]! - second[i]!);
        expect(difference / n, `${styles[a]} vs ${styles[b]}`).toBeGreaterThan(0.02);
      }
    }
  });
});

it('synthesizes repeatable, distinct animal calls with quiet endpoints', () => {
  const roar = renderAnimalCall('roar', 8000);
  expect(roar).toEqual(renderAnimalCall('roar', 8000));
  expect(roar).not.toEqual(renderAnimalCall('chirp', 8000));
  expect(Math.max(...roar.map(Math.abs))).toBeCloseTo(0.5, 4);
  expect(Math.abs(roar[0]!)).toBeLessThan(0.01);
  expect(Math.abs(roar.at(-1)!)).toBeLessThan(0.01);
});
