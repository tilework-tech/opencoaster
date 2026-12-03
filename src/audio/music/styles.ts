import type { RideMusicKey } from '../../sim/rides/ride-music';
import { makeRng } from './rng';
import { chord, pattern, phrase, SCALES } from './phrase';
import type { LoopSpec, Note } from './types';

/**
 * The selectable ride styles beyond the organ and upbeat loops. Every melody comes from a seeded
 * `phrase` walk over the style's scale; the harmony, rhythm and instruments are written per style.
 */

/** Repeats each note `delay` beats later at `gain` of its level, a simple echo that wraps with the loop. */
function echo(notes: Note[], delay: number, gain: number): Note[] {
  return notes.map((note) => ({ ...note, beat: note.beat + delay, level: note.level * gain }));
}

// Midway Waltz: F major calliope waltz in 3/4, oom-pah-pah under a vibrato pipe melody.
function waltzNotes(): Note[] {
  const bars = 8;
  const pads = [
    [53, 57, 60],
    [53, 58, 62],
    [52, 55, 58],
    [53, 57, 60],
    [53, 57, 60],
    [50, 53, 57],
    [50, 55, 58],
    [52, 55, 60],
  ];
  const roots = [41, 46, 48, 41, 41, 38, 43, 48];
  const notes: Note[] = [];
  for (let bar = 0; bar < bars; bar++) {
    const at = bar * 3;
    notes.push({ beat: at, beats: 0.9, midi: roots[bar]!, voice: 'bass', level: 0.4 });
    chord(notes, at + 1, 0.6, pads[bar]!, 'calliope', 0.09);
    chord(notes, at + 2, 0.6, pads[bar]!, 'calliope', 0.08);
  }
  notes.push(
    ...phrase({
      seed: 31,
      root: 77,
      scale: SCALES.major,
      bars,
      beatsPerBar: 3,
      rhythm: [[1, 1, 1], [2, 1], [1, 0.5, 0.5, 1], [3]],
      chords: [
        [0, 4, 7],
        [5, 9, 0],
        [7, 11, 2],
        [0, 4, 7],
        [0, 4, 7],
        [9, 0, 4],
        [2, 5, 9],
        [7, 11, 2],
      ],
      motifBars: 4,
      voice: 'calliope',
      level: 0.24,
    }),
  );
  notes.push({ beat: 0, beats: 1, midi: 89, voice: 'bell', level: 0.08 });
  notes.push({ beat: 12, beats: 1, midi: 89, voice: 'bell', level: 0.08 });
  return notes;
}

// Lagoon Steel: C major calypso with steel-pan melody, strummed pan chords and hand percussion.
function steelNotes(): Note[] {
  const bars = 4;
  const pads = [
    [60, 64, 67],
    [60, 65, 69],
    [59, 62, 65],
    [60, 64, 67],
  ];
  const roots = [36, 41, 43, 36];
  const notes: Note[] = [];
  for (let bar = 0; bar < bars; bar++) {
    const at = bar * 4;
    const root = roots[bar]!;
    for (const [beat, beats, offset, level] of [
      [0, 1, 0, 0.4],
      [1.5, 0.4, 7, 0.3],
      [2, 0.9, 12, 0.32],
      [3, 0.4, 7, 0.3],
      [3.5, 0.4, 0, 0.28],
    ] as const)
      notes.push({ beat: at + beat, beats, midi: root + offset, voice: 'bass', level });
    for (const beat of [0.5, 1.5, 2.5, 3.5])
      chord(notes, at + beat, 0.4, pads[bar]!, 'steel', 0.07);
  }
  pattern(notes, {
    bars,
    beatsPerBar: 4,
    steps: 4,
    hits: 'X.x.x.xxX.x.x.xx',
    voice: 'hat',
    midi: 60,
    level: 0.1,
  });
  pattern(notes, {
    bars,
    beatsPerBar: 4,
    steps: 4,
    hits: 'X.......X.......',
    voice: 'kick',
    midi: 36,
    level: 0.45,
  });
  pattern(notes, {
    bars,
    beatsPerBar: 4,
    steps: 4,
    hits: ['......X.....x.x.', '......X...X.....'],
    voice: 'tom',
    midi: 64,
    level: 0.2,
  });
  notes.push(
    ...phrase({
      seed: 47,
      root: 72,
      scale: SCALES.major,
      bars,
      beatsPerBar: 4,
      rhythm: [
        [0.5, 0.5, 1, 0.5, 1, 0.5],
        [1.5, 1.5, 1],
        [0.5, 1, 0.5, 0.5, 0.5, 1],
        [1, 0.5, 2.5],
      ],
      chords: [
        [0, 4, 7],
        [5, 9, 0],
        [7, 11, 2, 5],
        [0, 4, 7],
      ],
      motifBars: 2,
      voice: 'steel',
      level: 0.3,
    }),
  );
  return notes;
}

// Moonlit Manor: A harmonic minor, slow organ chords, a heartbeat drum and a music-box bell line.
function manorNotes(): Note[] {
  const bars = 4;
  const pads = [
    [57, 60, 64],
    [57, 62, 65],
    [56, 59, 64],
    [57, 60, 64],
  ];
  const roots = [45, 50, 52, 45];
  const notes: Note[] = [];
  for (let bar = 0; bar < bars; bar++) {
    const at = bar * 4;
    chord(notes, at, 4, pads[bar]!, 'pad', 0.14);
    notes.push({ beat: at, beats: 4, midi: roots[bar]! - 12, voice: 'reed', level: 0.12 });
    notes.push({ beat: at, beats: 4, midi: roots[bar]!, voice: 'calliope', level: 0.06 });
  }
  pattern(notes, {
    bars,
    beatsPerBar: 4,
    steps: 4,
    hits: 'X.x.....X.x.....',
    voice: 'tom',
    midi: 38,
    level: 0.4,
  });
  const melody = phrase({
    seed: 13,
    root: 69,
    scale: SCALES.harmonicMinor,
    bars,
    beatsPerBar: 4,
    rhythm: [
      [1.5, 0.5, 2],
      [1, 1, 1, 1],
      [3, 1],
      [-1, 1, 2],
    ],
    chords: [
      [0, 3, 7],
      [5, 8, 0],
      [7, 11, 2],
      [0, 3, 7],
    ],
    motifBars: 2,
    voice: 'bell',
    level: 0.26,
  });
  notes.push(...melody, ...echo(melody, 0.75, 0.3));
  return notes;
}

// Starfield Drift: whole-tone pads drifting between augmented chords, a low drone and echoing bells.
function starfieldNotes(): Note[] {
  const bars = 3;
  const pads = [
    [60, 64, 68],
    [62, 66, 70],
    [58, 62, 66],
  ];
  const notes: Note[] = [];
  for (let bar = 0; bar < bars; bar++) {
    const at = bar * 4;
    chord(notes, at, 4.2, pads[bar]!, 'pad', 0.15);
    notes.push({ beat: at, beats: 4.2, midi: 36, voice: 'pad', level: 0.22 });
  }
  const bells = phrase({
    seed: 61,
    root: 72,
    scale: SCALES.wholeTone,
    bars,
    beatsPerBar: 4,
    rhythm: [
      [0.5, 0.5, 1, -0.5, 0.5, 1],
      [1, 0.5, 0.5, 2],
      [0.5, 0.5, 0.5, 0.5, -1, 1],
    ],
    chords: [
      [0, 4, 8],
      [2, 6, 10],
      [10, 2, 6],
    ],
    voice: 'bell',
    level: 0.2,
  });
  notes.push(...bells, ...echo(bells, 0.75, 0.4), ...echo(bells, 1.5, 0.16));
  return notes;
}

// Dusty Trail: G major pentatonic gallop with harmonica lead, banjo-style picking and a two-step bass.
function trailNotes(): Note[] {
  const bars = 4;
  const triads = [
    [55, 59, 62],
    [60, 64, 67],
    [62, 66, 69],
    [55, 59, 62],
  ];
  const roots = [43, 48, 50, 43];
  const notes: Note[] = [];
  for (let bar = 0; bar < bars; bar++) {
    const at = bar * 4;
    for (let beat = 0; beat < 4; beat++) {
      const fifth = beat % 2 === 1;
      notes.push({
        beat: at + beat,
        beats: 0.5,
        midi: roots[bar]! + (fifth ? 7 : 0) - 12,
        voice: 'bass',
        level: 0.32,
      });
    }
    const picking = [0, 1, 2, 1, 0, 2, 1, 2];
    for (let step = 0; step < 8; step++) {
      notes.push({
        beat: at + step * 0.5,
        beats: 0.45,
        midi: triads[bar]![picking[step]!]! + 12,
        voice: 'pluck',
        level: 0.13,
      });
    }
  }
  pattern(notes, {
    bars,
    beatsPerBar: 4,
    steps: 4,
    hits: 'X.xxX.xxX.xxX.xx',
    voice: 'tom',
    midi: 45,
    level: 0.3,
  });
  pattern(notes, {
    bars,
    beatsPerBar: 4,
    steps: 2,
    hits: '..x...x.',
    voice: 'snare',
    midi: 60,
    level: 0.15,
  });
  notes.push(
    ...phrase({
      seed: 77,
      root: 67,
      scale: SCALES.majorPentatonic,
      bars,
      beatsPerBar: 4,
      rhythm: [
        [1, 0.5, 0.5, 1, 1],
        [1.5, 0.5, 2],
        [0.5, 0.5, 0.5, 0.5, 1, 1],
        [2, 2],
      ],
      chords: [
        [0, 4, 7],
        [9, 0, 4],
        [7, 2],
        [0, 4, 7],
      ],
      motifBars: 2,
      voice: 'reed',
      level: 0.26,
    }),
  );
  return notes;
}

// Lantern Garden: D major pentatonic plucked melody over a fifth drone, with temple bells.
function lanternNotes(): Note[] {
  const bars = 4;
  const notes: Note[] = [];
  const bellTones = [86, 81, 83, 78];
  for (let bar = 0; bar < bars; bar++) {
    const at = bar * 4;
    chord(notes, at, 4.2, [50, 57], 'pad', 0.14);
    chord(notes, at, 4.2, [62, 69], 'pad', 0.06);
    notes.push({ beat: at, beats: 1, midi: bellTones[bar]!, voice: 'bell', level: 0.1 });
  }
  pattern(notes, {
    bars,
    beatsPerBar: 4,
    steps: 2,
    hits: 'X..x..x.',
    voice: 'tom',
    midi: 76,
    level: 0.1,
  });
  const melody = phrase({
    seed: 89,
    root: 74,
    scale: SCALES.majorPentatonic,
    bars,
    beatsPerBar: 4,
    rhythm: [
      [1, 0.5, 0.5, 2],
      [0.5, 0.5, 1, 1, 1],
      [1.5, 0.5, 1, 1],
      [3, -1],
    ],
    chords: [
      [0, 4, 7],
      [9, 0, 4],
      [2, 7, 9],
      [7, 2, 4],
    ],
    motifBars: 2,
    voice: 'pluck',
    level: 0.4,
  });
  notes.push(...melody, ...echo(melody, 0.5, 0.25));
  return notes;
}

// Canopy Drums: E minor pentatonic over layered toms, a marimba ostinato and a wooden flute call.
function canopyNotes(): Note[] {
  const bars = 4;
  const notes: Note[] = [];
  const rng = makeRng(97);
  const fills = Array.from({ length: bars }, () =>
    Array.from({ length: 16 }, (_, step) => (step % 4 === 3 && rng() < 0.6 ? 'x' : '.')).join(''),
  );
  pattern(notes, {
    bars,
    beatsPerBar: 4,
    steps: 4,
    hits: 'X.......X.......',
    voice: 'kick',
    midi: 36,
    level: 0.5,
  });
  pattern(notes, {
    bars,
    beatsPerBar: 4,
    steps: 4,
    hits: 'X...x.x.X...x..x',
    voice: 'tom',
    midi: 41,
    level: 0.36,
  });
  pattern(notes, {
    bars,
    beatsPerBar: 4,
    steps: 4,
    hits: '..X....x..X....x',
    voice: 'tom',
    midi: 48,
    level: 0.28,
  });
  pattern(notes, {
    bars,
    beatsPerBar: 4,
    steps: 4,
    hits: fills,
    voice: 'tom',
    midi: 55,
    level: 0.24,
  });
  pattern(notes, {
    bars,
    beatsPerBar: 4,
    steps: 4,
    hits: 'Xxxxxxxxxxxxxxxx',
    voice: 'hat',
    midi: 60,
    level: 0.08,
  });
  for (let bar = 0; bar < bars; bar++) {
    for (const beat of [0, 1.5, 3])
      notes.push({ beat: bar * 4 + beat, beats: 0.6, midi: 40, voice: 'bass', level: 0.3 });
  }
  notes.push(
    ...phrase({
      seed: 101,
      root: 64,
      scale: SCALES.minorPentatonic,
      bars,
      beatsPerBar: 4,
      rhythm: [[0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 1]],
      chords: [
        [0, 7],
        [10, 5],
        [0, 7],
        [7, 3],
      ],
      motifBars: 2,
      voice: 'pluck',
      level: 0.22,
    }),
    ...phrase({
      seed: 103,
      root: 76,
      scale: SCALES.minorPentatonic,
      bars,
      beatsPerBar: 4,
      rhythm: [[2, 1, 1], [-2, 1, 1], [1.5, 1.5, 1], [4]],
      chords: [
        [0, 7],
        [10, 5],
        [0, 7],
        [7, 3],
      ],
      voice: 'lead',
      level: 0.2,
    }),
  );
  return notes;
}

// Neon Circuit: A minor techno at 128 BPM, four-on-the-floor with rolling bass and a pulse arpeggio.
function neonNotes(): Note[] {
  const bars = 4;
  const pads = [
    [57, 60, 64],
    [53, 57, 60],
    [55, 60, 64],
    [55, 59, 62],
  ];
  const notes: Note[] = [];
  const rng = makeRng(127);
  pattern(notes, {
    bars,
    beatsPerBar: 4,
    steps: 4,
    hits: 'X...X...X...X...',
    voice: 'kick',
    midi: 36,
    level: 0.8,
  });
  pattern(notes, {
    bars,
    beatsPerBar: 4,
    steps: 4,
    hits: '....X.......X...',
    voice: 'snare',
    midi: 60,
    level: 0.35,
  });
  pattern(notes, {
    bars,
    beatsPerBar: 4,
    steps: 4,
    hits: 'x.X.x.X.x.X.x.Xx',
    voice: 'hat',
    midi: 60,
    level: 0.14,
  });
  for (let bar = 0; bar < bars; bar++) {
    const at = bar * 4;
    const tones = pads[bar]!;
    chord(notes, at, 4, tones, 'pad', 0.08);
    for (let step = 0; step < 16; step++) {
      if (step % 4 !== 0)
        notes.push({
          beat: at + step / 4,
          beats: 0.2,
          midi: tones[0]! - 24,
          voice: 'bass',
          level: 0.24,
        });
      const octave = rng() < 0.25 ? 24 : 12;
      notes.push({
        beat: at + step / 4,
        beats: 0.18,
        midi: tones[[0, 1, 2, 1][step % 4]!]! + octave,
        voice: 'pulse',
        level: 0.07,
      });
    }
  }
  notes.push(
    ...phrase({
      seed: 131,
      root: 69,
      scale: SCALES.harmonicMinor.map((step) => (step === 11 ? 10 : step)),
      bars,
      beatsPerBar: 4,
      rhythm: [
        [0.75, 0.75, 0.5, 1, 1],
        [-1, 0.5, 0.5, 1, 1],
      ],
      chords: [
        [0, 3, 7],
        [8, 0, 3],
        [3, 7, 10],
        [10, 2, 5],
      ],
      motifBars: 2,
      voice: 'square',
      level: 0.13,
    }),
  );
  return notes;
}

// Gravel Rock: E mixolydian power-fifth riff with overdrive, a backbeat kit and a gritty lead.
function gravelNotes(): Note[] {
  const bars = 4;
  const fifths = [
    [40, 47, 52],
    [38, 45, 50],
    [45, 52, 57],
    [40, 47, 52],
  ];
  const notes: Note[] = [];
  const chug = [0, 0.5, 1, 1.5, 2.5, 3, 3.5];
  for (let bar = 0; bar < bars; bar++) {
    const at = bar * 4;
    for (const beat of chug) {
      const held = beat === 2.5;
      chord(notes, at + beat, held ? 0.45 : 0.3, fifths[bar]!, 'drive', held ? 0.16 : 0.12);
    }
    notes.push({ beat: at, beats: 3.8, midi: fifths[bar]![0]! - 12, voice: 'bass', level: 0.3 });
  }
  pattern(notes, {
    bars,
    beatsPerBar: 4,
    steps: 4,
    hits: 'X.....X.X.......',
    voice: 'kick',
    midi: 36,
    level: 0.7,
  });
  pattern(notes, {
    bars,
    beatsPerBar: 4,
    steps: 4,
    hits: '....X.......X...',
    voice: 'snare',
    midi: 60,
    level: 0.4,
  });
  pattern(notes, {
    bars,
    beatsPerBar: 4,
    steps: 2,
    hits: 'XxXxXxXx',
    voice: 'hat',
    midi: 60,
    level: 0.12,
  });
  notes.push(
    ...phrase({
      seed: 151,
      root: 64,
      scale: SCALES.mixolydian,
      bars,
      beatsPerBar: 4,
      rhythm: [
        [1, 0.5, 0.5, 1, 1],
        [1.5, 0.5, 1, 1],
        [0.5, 0.5, 0.5, 0.5, 2],
        [2, 1, 1],
      ],
      chords: [
        [0, 7],
        [10, 5],
        [5, 0],
        [0, 7],
      ],
      motifBars: 2,
      voice: 'drive',
      level: 0.16,
    }),
  );
  return notes;
}

// Castle Courtyard: D dorian jig in 6/8 (six eighth-note beats per bar) over a bagpipe-style drone.
function castleNotes(): Note[] {
  const bars = 4;
  const lute = [
    [50, 57, 62],
    [48, 55, 60],
    [55, 59, 62],
    [50, 57, 62],
  ];
  const notes: Note[] = [];
  for (let bar = 0; bar < bars; bar++) {
    const at = bar * 6;
    chord(notes, at, 6, [38, 45], 'reed', 0.09);
    for (const [beat, tone] of [
      [0, 0],
      [2, 1],
      [3, 2],
      [5, 1],
    ] as const)
      notes.push({
        beat: at + beat,
        beats: 0.9,
        midi: lute[bar]![tone]!,
        voice: 'pluck',
        level: 0.16,
      });
  }
  pattern(notes, {
    bars,
    beatsPerBar: 6,
    steps: 1,
    hits: 'X..x.x',
    voice: 'tom',
    midi: 45,
    level: 0.34,
  });
  pattern(notes, {
    bars,
    beatsPerBar: 6,
    steps: 1,
    hits: '.x..x.',
    voice: 'tom',
    midi: 57,
    level: 0.14,
  });
  notes.push(
    ...phrase({
      seed: 173,
      root: 74,
      scale: SCALES.dorian,
      bars,
      beatsPerBar: 6,
      rhythm: [
        [1, 1, 1, 1, 1, 1],
        [2, 1, 2, 1],
        [1, 1, 1, 3],
        [3, 1, 1, 1],
      ],
      chords: [
        [0, 3, 7],
        [10, 2, 5],
        [5, 9, 0],
        [0, 3, 7],
      ],
      motifBars: 2,
      voice: 'reed',
      level: 0.26,
    }),
  );
  return notes;
}

// Sugar Rush: C major chiptune pop, square lead over a pulse arpeggio, triangle bass and noise drums.
function sugarNotes(): Note[] {
  const bars = 4;
  const triads = [
    [60, 64, 67],
    [59, 62, 67],
    [57, 60, 64],
    [57, 60, 65],
  ];
  const roots = [48, 43, 45, 41];
  const notes: Note[] = [];
  for (let bar = 0; bar < bars; bar++) {
    const at = bar * 4;
    for (let step = 0; step < 8; step++)
      notes.push({
        beat: at + step * 0.5,
        beats: 0.4,
        midi: roots[bar]! - 12 + (step % 2) * 12,
        voice: 'lead',
        level: 0.32,
      });
    for (let step = 0; step < 16; step++)
      notes.push({
        beat: at + step / 4,
        beats: 0.2,
        midi: triads[bar]![step % 3]! + 12,
        voice: 'pulse',
        level: 0.06,
      });
  }
  pattern(notes, {
    bars,
    beatsPerBar: 4,
    steps: 2,
    hits: 'X...X.x.',
    voice: 'kick',
    midi: 36,
    level: 0.55,
  });
  pattern(notes, {
    bars,
    beatsPerBar: 4,
    steps: 2,
    hits: '..X...X.',
    voice: 'snare',
    midi: 60,
    level: 0.3,
  });
  pattern(notes, {
    bars,
    beatsPerBar: 4,
    steps: 2,
    hits: 'xxxxxxxx',
    voice: 'hat',
    midi: 60,
    level: 0.12,
  });
  notes.push(
    ...phrase({
      seed: 191,
      root: 72,
      scale: SCALES.major,
      bars,
      beatsPerBar: 4,
      rhythm: [
        [0.5, 0.5, 0.5, 0.5, 1, 1],
        [1, 0.5, 0.5, 2],
        [0.5, 0.5, 1, 0.5, 0.5, 1],
        [1, 1, 2],
      ],
      chords: [
        [0, 4, 7],
        [7, 11, 2],
        [9, 0, 4],
        [5, 9, 0],
      ],
      motifBars: 2,
      voice: 'square',
      level: 0.17,
    }),
  );
  return notes;
}

// Frost Chimes: F lydian, tonic and raised-fourth chords under bell arpeggios and a chime melody.
function frostNotes(): Note[] {
  const bars = 4;
  const pads = [
    [53, 57, 60],
    [55, 59, 62],
    [53, 57, 60, 64],
    [55, 59, 62],
  ];
  const notes: Note[] = [];
  const rng = makeRng(211);
  for (let bar = 0; bar < bars; bar++) {
    const at = bar * 4;
    chord(notes, at, 4.2, pads[bar]!, 'pad', 0.12);
    notes.push({ beat: at, beats: 4.2, midi: 41, voice: 'pad', level: 0.2 });
    const tones = pads[bar]!;
    for (let step = 0; step < 8; step++) {
      if (rng() < 0.2) continue;
      notes.push({
        beat: at + step * 0.5,
        beats: 0.4,
        midi: tones[step % tones.length]! + 24,
        voice: 'bell',
        level: 0.1,
      });
    }
  }
  pattern(notes, {
    bars,
    beatsPerBar: 4,
    steps: 4,
    hits: '..x...x...x..x.x',
    voice: 'hat',
    midi: 60,
    level: 0.05,
  });
  notes.push(
    ...phrase({
      seed: 223,
      root: 77,
      scale: SCALES.lydian,
      bars,
      beatsPerBar: 4,
      rhythm: [[1.5, 0.5, 2], [1, 1, 2], [0.5, 0.5, 1, 2], [4]],
      chords: [
        [0, 4, 7],
        [2, 6, 9],
        [0, 4, 7, 11],
        [2, 6, 9],
      ],
      motifBars: 2,
      voice: 'bell',
      level: 0.26,
    }),
  );
  return notes;
}

export const STYLE_LOOPS: Record<Exclude<RideMusicKey, 'organ' | 'upbeat'>, LoopSpec> = {
  waltz: { tempo: 168, beatsPerBar: 3, bars: 8, notes: waltzNotes },
  steel: { tempo: 112, beatsPerBar: 4, bars: 4, notes: steelNotes },
  manor: { tempo: 84, beatsPerBar: 4, bars: 4, notes: manorNotes },
  starfield: { tempo: 64, beatsPerBar: 4, bars: 3, notes: starfieldNotes },
  trail: { tempo: 132, beatsPerBar: 4, bars: 4, notes: trailNotes },
  lantern: { tempo: 90, beatsPerBar: 4, bars: 4, notes: lanternNotes },
  canopy: { tempo: 116, beatsPerBar: 4, bars: 4, notes: canopyNotes },
  neon: { tempo: 128, beatsPerBar: 4, bars: 4, notes: neonNotes },
  gravel: { tempo: 140, beatsPerBar: 4, bars: 4, notes: gravelNotes },
  castle: { tempo: 192, beatsPerBar: 6, bars: 4, notes: castleNotes },
  sugar: { tempo: 150, beatsPerBar: 4, bars: 4, notes: sugarNotes },
  frost: { tempo: 96, beatsPerBar: 4, bars: 4, notes: frostNotes },
};
