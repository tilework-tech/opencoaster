import { describe, expect, it } from 'vitest';
import {
  CHEER_VARIATIONS,
  musicLoopLength,
  musicLoopSpec,
  renderAnimalCall,
  renderChainLift,
  renderCheerVariation,
  renderCrowdMurmur,
  renderMusicLoop,
  renderParkEffect,
  renderRain,
  renderScreamVariation,
  renderSteelTrackRoar,
  renderUiCue,
  renderWoodTrackRoar,
  rideMusicStyle,
  SCREAM_VARIATIONS,
} from './synth';
import type { MusicStyle, ParkEffect, UiCue } from './synth';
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
  const allStyles: MusicStyle[] = [
    'park',
    ...RIDE_MUSIC_STYLES.filter((style) => style.id > 0).map((style) => style.key as MusicStyle),
  ];
  const loops = new Map(allStyles.map((style) => [style, renderMusicLoop(style, RATE)]));

  it('composes every style as a structured 16-32 bar loop rendered deterministically without clipping', () => {
    for (const style of allStyles) {
      const spec = musicLoopSpec(style);
      const loop = loops.get(style)!;
      expect(spec.bars, style).toBeGreaterThanOrEqual(16);
      expect(spec.bars, style).toBeLessThanOrEqual(32);
      expect(loop, style).toHaveLength(musicLoopLength(style, RATE));
      expect(loop.length / RATE, style).toBeGreaterThanOrEqual(20);
      expect(loop.length / RATE, style).toBeLessThanOrEqual(45);
      expect(loop.every(Number.isFinite), style).toBe(true);
      const peak = loop.reduce((max, x) => Math.max(max, Math.abs(x)), 0);
      expect(peak, style).toBeLessThanOrEqual(0.5001);
      expect(peak, style).toBeCloseTo(0.5, 4);
    }
    const upbeatSpec = musicLoopSpec('upbeat');
    expect(musicLoopLength('upbeat', 44_100)).toBe(
      Math.round(upbeatSpec.bars * upbeatSpec.beatsPerBar * (60 / upbeatSpec.tempo) * 44_100),
    );
    for (const style of ['park', 'organ', 'waltz', 'frost'] as const) {
      const first = loops.get(style)!;
      const second = renderMusicLoop(style, RATE);
      expect(second.length, style).toBe(first.length);
      let identical = true;
      for (let i = 0; i < first.length; i++) {
        if (second[i] !== first[i]) {
          identical = false;
          break;
        }
      }
      expect(identical, style).toBe(true);
    }
  });

  it('wraps every style seamlessly across the loop boundary without wrap clicks', () => {
    for (const style of allStyles) {
      const { seam, largestInside } = seamStep(loops.get(style)!);
      expect(seam, style).toBeLessThanOrEqual(largestInside * 0.25);
    }
  });

  it('plays warm, balanced music rather than silence or harsh treble buzz', () => {
    for (const style of allStyles) {
      const loop = loops.get(style)!;
      const rms = Math.sqrt(loop.reduce((sum, x) => sum + x * x, 0) / loop.length);
      expect(rms, style).toBeGreaterThan(0.06);
      expect(rms, style).toBeLessThan(0.3);
    }
    for (const style of ['park', 'organ', 'upbeat', 'waltz'] as const) {
      const loop = loops.get(style)!;
      const warmBand = meanPower(loop, [260, 440, 660]);
      const harshTreble = meanPower(loop, [6000, 7000, 7500]);
      expect(10 * Math.log10((warmBand + 1e-12) / (harshTreble + 1e-12)), style).toBeGreaterThan(
        30,
      );
    }
  });

  it('sounds different in every style', () => {
    for (let a = 0; a < allStyles.length; a++) {
      for (let b = a + 1; b < allStyles.length; b++) {
        const first = loops.get(allStyles[a]!)!;
        const second = loops.get(allStyles[b]!)!;
        const n = Math.min(first.length, second.length);
        let difference = 0;
        for (let i = 0; i < n; i++) difference += Math.abs(first[i]! - second[i]!);
        expect(difference / n, `${allStyles[a]} vs ${allStyles[b]}`).toBeGreaterThan(0.02);
      }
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

describe('tactile UI cues', () => {
  const cues: readonly UiCue[] = ['click', 'open', 'close', 'news', 'register', 'bell'];

  it('synthesizes repeatable, peak-limited, click-free UI sounds', () => {
    const rendered = cues.map((cue) => [cue, renderUiCue(cue, RATE)] as const);
    for (const [cue, samples] of rendered) {
      expect(samples.every(Number.isFinite), cue).toBe(true);
      expect(samples, cue).toEqual(renderUiCue(cue, RATE));
      const peak = samples.reduce((max, x) => Math.max(max, Math.abs(x)), 0);
      expect(peak, cue).toBeCloseTo(0.38, 4);
      expect(Math.abs(samples[0]!), cue).toBeLessThan(0.05);
      expect(Math.abs(samples.at(-1)!), cue).toBeLessThan(0.01);
    }
    expect(rendered[0]![1]).not.toEqual(rendered[1]![1]);
    expect(rendered[1]![1]).not.toEqual(rendered[2]![1]);
  });
});

it('synthesizes repeatable, distinct animal calls with quiet endpoints for every species voice', () => {
  const voices = [
    'roar',
    'bray',
    'trumpet',
    'grunt',
    'growl',
    'howl',
    'bark',
    'chirp',
    'chuff',
    'bear-growl',
    'wheeze-honk',
    'snort',
    'bleat',
    'honk',
    'hoot',
    'bellow',
    'macaw-squawk',
    'toucan-croak',
    'owl-hoot',
    'eagle-cry',
    'peafowl-call',
    'crane-trumpet',
  ] as const;
  const rendered = voices.map((voice) => [voice, renderAnimalCall(voice, 8000)] as const);
  for (const [voice, buf] of rendered) {
    expect(buf, voice).toEqual(renderAnimalCall(voice, 8000));
    expect(Math.max(...buf.map(Math.abs)), voice).toBeCloseTo(0.5, 4);
    expect(Math.abs(buf[0]!), voice).toBeLessThan(0.01);
    expect(Math.abs(buf.at(-1)!), voice).toBeLessThan(0.01);
  }
  for (let i = 0; i < rendered.length; i++) {
    for (let j = i + 1; j < rendered.length; j++) {
      expect(rendered[i]![1], `${rendered[i]![0]} vs ${rendered[j]![0]}`).not.toEqual(
        rendered[j]![1],
      );
    }
  }
});

describe('multi-variation rider screams, cheers, track audio and mechanical SFX', () => {
  it('renders 4 distinct scream variations and 3 distinct cheer variations without clipping', () => {
    const screams = Array.from({ length: SCREAM_VARIATIONS }, (_, i) =>
      renderScreamVariation(i, RATE),
    );
    const cheers = Array.from({ length: CHEER_VARIATIONS }, (_, i) =>
      renderCheerVariation(i, RATE),
    );
    expect(screams).toHaveLength(4);
    expect(cheers).toHaveLength(3);
    for (const [groupName, pool] of [
      ['scream', screams],
      ['cheer', cheers],
    ] as const) {
      for (let i = 0; i < pool.length; i++) {
        const buf = pool[i]!;
        expect(buf.every(Number.isFinite), `${groupName}#${i}`).toBe(true);
        const peak = buf.reduce((max, x) => Math.max(max, Math.abs(x)), 0);
        expect(peak, `${groupName}#${i}`).toBeCloseTo(0.5, 4);
        const rms = Math.sqrt(buf.reduce((sum, x) => sum + x * x, 0) / buf.length);
        expect(rms, `${groupName}#${i}`).toBeGreaterThan(0.03);
        const formantBand = meanPower(buf, [500, 900, 1400, 2600]);
        expect(formantBand, `${groupName}#${i}`).toBeGreaterThan(1);
      }
      for (let a = 0; a < pool.length; a++) {
        for (let b = a + 1; b < pool.length; b++) {
          const n = Math.min(pool[a]!.length, pool[b]!.length);
          let diff = 0;
          for (let k = 0; k < n; k++) diff += Math.abs(pool[a]![k]! - pool[b]![k]!);
          expect(diff / n, `${groupName} ${a} vs ${b}`).toBeGreaterThan(0.01);
        }
      }
    }
    expect(renderScreamVariation(0, RATE)).toEqual(renderParkEffect('scream', RATE));
    expect(renderCheerVariation(0, RATE)).toEqual(renderParkEffect('cheer', RATE));
  });

  it('distinguishes wooden track clatter from steel tubular whoosh and loops both seamlessly', () => {
    const wood = renderWoodTrackRoar(RATE);
    const steel = renderSteelTrackRoar(RATE);
    const chain = renderChainLift(RATE);

    for (const [label, buf] of [
      ['wood', wood],
      ['steel', steel],
      ['chain', chain],
    ] as const) {
      expect(buf.every(Number.isFinite), label).toBe(true);
      const peak = buf.reduce((max, x) => Math.max(max, Math.abs(x)), 0);
      expect(peak, label).toBeCloseTo(0.5, 4);
    }

    const woodSeam = seamStep(wood);
    expect(woodSeam.seam).toBeLessThanOrEqual(woodSeam.largestInside);
    const steelSeam = seamStep(steel);
    expect(steelSeam.seam).toBeLessThanOrEqual(steelSeam.largestInside);

    // Wood carries heavier low timber rumble; steel carries stronger high-speed air whoosh
    const woodLow = meanPower(wood, [80, 140, 210]);
    const woodHigh = meanPower(wood, [1300, 1800, 2200]);
    const steelLow = meanPower(steel, [80, 140, 210]);
    const steelHigh = meanPower(steel, [1300, 1800, 2200]);
    expect(woodLow / (woodHigh + 1e-9)).toBeGreaterThan(steelLow / (steelHigh + 1e-9));
  });

  it('synthesizes non-silent, bounded pop, brake, launch, splash, drown, explosion and predation effects', () => {
    const effects: readonly ParkEffect[] = [
      'pop',
      'brake',
      'launch',
      'splash',
      'drown',
      'explosion',
      'predation',
      'whistle',
      'marineChorus',
      'applause',
    ];
    const buffers = effects.map((effect) => [effect, renderParkEffect(effect, RATE)] as const);
    for (const [effect, buf] of buffers) {
      expect(buf.every(Number.isFinite), effect).toBe(true);
      expect(buf, effect).toEqual(renderParkEffect(effect, RATE));
      const peak = buf.reduce((max, x) => Math.max(max, Math.abs(x)), 0);
      expect(peak, effect).toBeLessThanOrEqual(0.5001);
      expect(peak, effect).toBeCloseTo(0.5, 4);
      const rms = Math.sqrt(buf.reduce((sum, x) => sum + x * x, 0) / buf.length);
      expect(rms, effect).toBeGreaterThan(0.02);
    }
    // Air-brake hiss should concentrate energy in the upper hiss band over sub-bass
    const brake = buffers.find(([name]) => name === 'brake')![1];
    expect(meanPower(brake, [2400, 3400, 4400])).toBeGreaterThan(meanPower(brake, [80, 140, 200]));
    // Explosion should pack substantial low-end concussion energy
    const explosion = buffers.find(([name]) => name === 'explosion')![1];
    expect(meanPower(explosion, [50, 90, 140])).toBeGreaterThan(1);
  });
});
