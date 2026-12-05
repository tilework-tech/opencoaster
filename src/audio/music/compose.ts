import type { Note, Voice } from './types';

/**
 * A single melodic event: `[midi, beats, velocity?]`.
 * Use `null` for `midi` to insert a breathing rest.
 */
export type MelodyEvent = readonly [midi: number | null, beats: number, vel?: number];

/**
 * Emits a phrased melody with gentle arch dynamics and natural articulation.
 * Each phrase gently swells toward its middle and relaxes into its cadence so notes never sound flat.
 */
export function addMelody(
  notes: Note[],
  startBeat: number,
  events: readonly MelodyEvent[],
  voice: Voice,
  level: number,
  legato = 0.88,
): number {
  let beat = startBeat;
  const totalBeats = events.reduce((sum, [, len]) => sum + len, 0);
  let elapsed = 0;
  for (const [midi, len, vel = 1] of events) {
    if (midi !== null && len > 0) {
      const progress = totalBeats > 0 ? (elapsed + len * 0.5) / totalBeats : 0.5;
      // Subtle human phrase arc: +8% in mid-phrase, gentle taper at phrase ends.
      const arc = 0.92 + 0.14 * Math.sin(Math.PI * progress);
      // Slight metric lift on whole-beat downbeats.
      const metric = Math.abs(beat - Math.round(beat)) < 0.01 ? 1.04 : 0.96;
      notes.push({
        beat,
        beats: Math.max(0.08, len * legato),
        midi,
        voice,
        level: level * vel * arc * metric,
      });
    }
    beat += len;
    elapsed += len;
  }
  return beat;
}

/** Emits a chord with slight voice-leading weighting (outer voices slightly clearer, inner warm). */
export function addChord(
  notes: Note[],
  beat: number,
  beats: number,
  midis: readonly number[],
  voice: Voice,
  level: number,
): void {
  for (let i = 0; i < midis.length; i++) {
    const balance = i === 0 || i === midis.length - 1 ? 1 : 0.88;
    notes.push({ beat, beats, midi: midis[i]!, voice, level: level * balance });
  }
}

/** Emits an arpeggiated chord across `steps` beats (softly rolled, musical feel). */
export function addRoll(
  notes: Note[],
  beat: number,
  beats: number,
  midis: readonly number[],
  voice: Voice,
  level: number,
  spread = 0.04,
): void {
  for (let i = 0; i < midis.length; i++) {
    const offset = i * spread;
    const len = Math.max(0.1, beats - offset);
    notes.push({ beat: beat + offset, beats: len, midi: midis[i]!, voice, level });
  }
}

/** Emits a rhythmic percussion pattern across `bars` bars. `X` = accent, `x` = ghost/light hit. */
export function addPattern(
  notes: Note[],
  options: {
    startBar?: number;
    bars: number;
    beatsPerBar: number;
    steps: number;
    hits: string | readonly string[];
    voice: Voice;
    midi: number;
    level: number;
    beats?: number;
  },
): void {
  const startBar = options.startBar ?? 0;
  for (let bar = 0; bar < options.bars; bar++) {
    const hits =
      typeof options.hits === 'string' ? options.hits : options.hits[bar % options.hits.length]!;
    for (let step = 0; step < hits.length; step++) {
      const mark = hits[step];
      if (mark !== 'x' && mark !== 'X') continue;
      notes.push({
        beat: (startBar + bar) * options.beatsPerBar + step / options.steps,
        beats: options.beats ?? 0.25,
        midi: options.midi,
        voice: options.voice,
        level: mark === 'X' ? options.level : options.level * 0.52,
      });
    }
  }
}

/** MIDI note constants (C4 = 60) for readable musical notation. */
export const N = {
  C2: 36,
  Db2: 37,
  D2: 38,
  Eb2: 39,
  E2: 40,
  F2: 41,
  Fs2: 42,
  G2: 43,
  Ab2: 44,
  A2: 45,
  Bb2: 46,
  B2: 47,
  C3: 48,
  Cs3: 49,
  D3: 50,
  Eb3: 51,
  E3: 52,
  F3: 53,
  Fs3: 54,
  G3: 55,
  Gs3: 56,
  Ab3: 56,
  A3: 57,
  Bb3: 58,
  B3: 59,
  C4: 60,
  Cs4: 61,
  D4: 62,
  Eb4: 63,
  E4: 64,
  F4: 65,
  Fs4: 66,
  G4: 67,
  Gs4: 68,
  Ab4: 68,
  A4: 69,
  Bb4: 70,
  B4: 71,
  C5: 72,
  Cs5: 73,
  D5: 74,
  Eb5: 75,
  E5: 76,
  F5: 77,
  Fs5: 78,
  G5: 79,
  Gs5: 80,
  Ab5: 80,
  A5: 81,
  Bb5: 82,
  B5: 83,
  C6: 84,
  Cs6: 85,
  D6: 86,
  Eb6: 87,
  E6: 88,
  F6: 89,
} as const;
