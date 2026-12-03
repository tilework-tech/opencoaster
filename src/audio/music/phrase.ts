import { makeRng } from './rng';
import type { Note, Voice } from './types';

/** Semitone offsets from the tonic. */
export const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  majorPentatonic: [0, 2, 4, 7, 9],
  minorPentatonic: [0, 3, 5, 7, 10],
  harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  wholeTone: [0, 2, 4, 6, 8, 10],
} as const;

export interface PhraseOptions {
  seed: number;
  /** MIDI note of the tonic in the melody's register. */
  root: number;
  scale: readonly number[];
  bars: number;
  beatsPerBar: number;
  /** Note lengths in beats for each bar, cycled; a negative length is a rest. Each bar sums to `beatsPerBar`. */
  rhythm: readonly (readonly number[])[];
  /** Chord tones per bar as semitones above the tonic, cycled. Each bar's first note lands on one. */
  chords: readonly (readonly number[])[];
  /** Bars generated before the phrase repeats them, moved along the scale to follow the chords. */
  motifBars?: number;
  voice: Voice;
  level: number;
  /** Fraction of each note's length that sounds. */
  legato?: number;
}

const STEPS = [-2, -1, -1, 0, 1, 1, 2, -3, 3] as const;

function pitchClass(semitones: number): number {
  return ((semitones % 12) + 12) % 12;
}

/**
 * A seeded melody: a random walk along the scale with mostly stepwise motion, bar downbeats on chord
 * tones, a repeated motif, and a final note on the tonic. The same options always give the same notes.
 */
export function phrase(options: PhraseOptions): Note[] {
  const rng = makeRng(options.seed);
  const ladder: number[] = [];
  for (let octave = -1; octave <= 1; octave++) {
    for (const step of options.scale) ladder.push(options.root + octave * 12 + step);
  }
  ladder.push(options.root + 24);
  const home = ladder.indexOf(options.root);
  const low = Math.max(0, home - 3);
  const high = Math.min(ladder.length - 1, home + options.scale.length + 2);
  const clamp = (index: number) => Math.max(low, Math.min(high, index));
  const nearest = (index: number, tones: readonly number[]): number => {
    const classes = new Set(tones.map(pitchClass));
    for (let distance = 0; distance < ladder.length; distance++) {
      for (const candidate of [index - distance, index + distance]) {
        if (candidate < low || candidate > high) continue;
        if (classes.has(pitchClass(ladder[candidate]! - options.root))) return candidate;
      }
    }
    return index;
  };
  const motifBars = Math.min(options.motifBars ?? options.bars, options.bars);
  const legato = options.legato ?? 0.9;
  const motif: number[][] = [];
  const notes: Note[] = [];
  let index = home;
  for (let bar = 0; bar < options.bars; bar++) {
    const rhythm = options.rhythm[bar % options.rhythm.length]!;
    const chord = options.chords[bar % options.chords.length]!;
    const last = bar === options.bars - 1;
    const source = motif[bar % motifBars];
    const pitches: number[] = [];
    if (bar >= motifBars && source && !last) {
      const shift = nearest(source[0]!, chord) - source[0]!;
      for (const pitch of source) pitches.push(clamp(pitch + shift));
    } else {
      for (let n = 0; n < rhythm.length; n++) {
        index = clamp(index + STEPS[Math.floor(rng() * STEPS.length)]!);
        if (n === 0) index = nearest(index, chord);
        pitches.push(index);
      }
      if (last) pitches[pitches.length - 1] = nearest(pitches[pitches.length - 1]!, [0]);
      if (bar < motifBars) motif.push(pitches);
    }
    let beat = bar * options.beatsPerBar;
    rhythm.forEach((length, n) => {
      if (length > 0) {
        notes.push({
          beat,
          beats: length * legato,
          midi: ladder[pitches[n % pitches.length]!]!,
          voice: options.voice,
          level: options.level,
        });
      }
      beat += Math.abs(length);
    });
  }
  return notes;
}

/** Hits from a step pattern such as `x..x` (`X` accents), at `steps` per beat, repeated every bar. */
export function pattern(
  notes: Note[],
  options: {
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
  for (let bar = 0; bar < options.bars; bar++) {
    const hits =
      typeof options.hits === 'string' ? options.hits : options.hits[bar % options.hits.length]!;
    for (let step = 0; step < hits.length; step++) {
      const mark = hits[step];
      if (mark !== 'x' && mark !== 'X') continue;
      notes.push({
        beat: bar * options.beatsPerBar + step / options.steps,
        beats: options.beats ?? 0.25,
        midi: options.midi,
        voice: options.voice,
        level: mark === 'X' ? options.level : options.level * 0.6,
      });
    }
  }
}

export function chord(
  notes: Note[],
  beat: number,
  beats: number,
  midis: readonly number[],
  voice: Voice,
  level: number,
): void {
  for (const midi of midis) notes.push({ beat, beats, midi, voice, level });
}
