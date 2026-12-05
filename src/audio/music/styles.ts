import type { RideMusicKey } from '../../sim/rides/ride-music';
import { addChord, addMelody, addPattern, addRoll, N } from './compose';
import type { MelodyEvent } from './compose';
import type { LoopSpec, Note } from './types';

/**
 * All twelve selectable themed ride compositions (16–24 bars each).
 * Every piece is an original structured A / A' / B / A'' composition with breathing rests,
 * counter-melodies, expressive phrasing, and clean harmonic turnarounds.
 */

// -----------------------------------------------------------------------------
// 1. Midway Waltz — "Evening Pavilion Waltz" (F major, 3/4, 24 bars, 136 BPM)
// -----------------------------------------------------------------------------
function waltzNotes(): Note[] {
  const notes: Note[] = [];
  const chords: readonly (readonly number[])[] = [
    // A (0-7): F | F | Bb | Bb | C7 | C7 | F | C7
    [N.F3, N.A3, N.C4],
    [N.F3, N.A3, N.C4],
    [N.F3, N.Bb3, N.D4],
    [N.F3, N.Bb3, N.D4],
    [N.E3, N.G3, N.Bb3, N.C4],
    [N.E3, N.G3, N.Bb3, N.C4],
    [N.F3, N.A3, N.C4],
    [N.E3, N.G3, N.C4],
    // B (8-15): Dm | Dm | Am | Am | Bb | Gm7 | C7 | C7
    [N.F3, N.A3, N.D4],
    [N.F3, N.A3, N.D4],
    [N.E3, N.A3, N.C4],
    [N.E3, N.A3, N.C4],
    [N.F3, N.Bb3, N.D4],
    [N.G3, N.Bb3, N.D4],
    [N.E3, N.G3, N.Bb3, N.C4],
    [N.E3, N.G3, N.Bb3, N.C4],
    // A' (16-23): F | Dm | Gm7 | C7 | F | Bb | C7 | F -> C7
    [N.F3, N.A3, N.C4],
    [N.F3, N.A3, N.D4],
    [N.G3, N.Bb3, N.D4],
    [N.E3, N.G3, N.Bb3],
    [N.F3, N.A3, N.C4],
    [N.F3, N.Bb3, N.D4],
    [N.E3, N.G3, N.Bb3, N.C4],
    [N.F3, N.A3, N.C4],
  ];
  const roots = [
    N.F2,
    N.C2,
    N.Bb2,
    N.F2,
    N.C2,
    N.G2,
    N.F2,
    N.C2,
    N.D2,
    N.A2,
    N.A2,
    N.E2,
    N.Bb2,
    N.G2,
    N.C2,
    N.G2,
    N.F2,
    N.D2,
    N.G2,
    N.C2,
    N.F2,
    N.Bb2,
    N.C2,
    N.F2,
  ];
  for (let bar = 0; bar < 24; bar++) {
    const at = bar * 3;
    notes.push({ beat: at, beats: 1.2, midi: roots[bar]!, voice: 'pizzicato', level: 0.32 });
    addChord(notes, at + 1, 0.8, chords[bar]!, 'pizzicato', 0.1);
    addChord(notes, at + 2, 0.7, chords[bar]!, 'pizzicato', 0.08);
    addChord(notes, at, 2.85, chords[bar]!, 'strings', bar >= 8 && bar < 16 ? 0.12 : 0.08);
    if (bar % 8 === 0)
      addRoll(
        notes,
        at,
        2.0,
        chords[bar]!.map((m) => m + 24),
        'celesta',
        0.085,
        0.06,
      );
  }

  // A (bars 0-7, 24 beats): warm lyrical woodwind waltz
  addMelody(
    notes,
    0,
    [
      [N.A4, 1.0, 0.94],
      [N.C5, 1.0, 0.98],
      [N.F5, 1.0, 1.04],
      [N.E5, 2.0, 1.0],
      [N.C5, 1.0, 0.92],
      [N.D5, 1.5, 0.98],
      [N.F5, 0.5, 1.02],
      [N.Bb5, 1.0, 1.08],
      [N.A5, 2.0, 1.0],
      [null, 1.0],
      [N.G5, 1.5, 1.02],
      [N.E5, 0.5, 0.96],
      [N.C5, 1.0, 0.92],
      [N.Bb4, 1.0, 0.94],
      [N.D5, 1.0, 0.98],
      [N.G5, 1.0, 1.02],
      [N.F5, 2.0, 1.0],
      [null, 1.0],
      [N.E5, 1.5, 0.94],
      [N.D5, 0.5, 0.9],
      [N.C5, 1.0, 0.88],
    ],
    'woodwind',
    0.32,
    0.92,
  );

  // B (bars 8-15, 24 beats): romantic nostalgic relative-minor bridge on strings + calliope answer
  addMelody(
    notes,
    24,
    [
      [N.F5, 2.0, 1.02],
      [N.A5, 1.0, 1.06],
      [N.G5, 1.5, 1.0],
      [N.F5, 0.5, 0.96],
      [N.D5, 1.0, 0.92],
      [N.E5, 2.0, 0.98],
      [N.C5, 1.0, 0.92],
      [N.A4, 2.0, 0.9],
      [null, 1.0],
      [N.D5, 1.0, 0.96],
      [N.F5, 1.0, 1.02],
      [N.Bb5, 1.0, 1.06],
      [N.A5, 1.5, 1.02],
      [N.G5, 0.5, 0.96],
      [N.F5, 1.0, 0.94],
      [N.E5, 2.0, 0.98],
      [N.G5, 1.0, 1.02],
      [N.E5, 1.5, 0.94],
      [N.C5, 0.5, 0.88],
      [null, 1.0],
    ],
    'calliope',
    0.26,
    0.92,
  );
  // Warm woodwind counter-harmony in B
  addMelody(
    notes,
    24,
    [
      [N.D5, 2.0, 0.78],
      [N.F5, 1.0, 0.82],
      [N.E5, 2.0, 0.78],
      [N.A4, 1.0, 0.74],
      [N.C5, 2.0, 0.78],
      [N.A4, 1.0, 0.74],
      [N.E4, 2.0, 0.72],
      [null, 1.0],
      [N.Bb4, 2.0, 0.8],
      [N.D5, 1.0, 0.84],
      [N.D5, 2.0, 0.82],
      [N.Bb4, 1.0, 0.78],
      [N.C5, 3.0, 0.82],
      [N.Bb4, 2.0, 0.76],
      [null, 1.0],
    ],
    'woodwind',
    0.18,
    0.92,
  );

  // A' (bars 16-23, 24 beats): grand return & smooth cadence
  addMelody(
    notes,
    48,
    [
      [N.A4, 1.0, 0.96],
      [N.C5, 1.0, 1.0],
      [N.F5, 1.0, 1.06],
      [N.A5, 2.0, 1.08],
      [N.F5, 1.0, 0.98],
      [N.G5, 1.5, 1.04],
      [N.F5, 0.5, 0.98],
      [N.D5, 1.0, 0.94],
      [N.E5, 2.0, 0.98],
      [null, 1.0],
      [N.C5, 1.0, 0.96],
      [N.F5, 1.0, 1.02],
      [N.A5, 1.0, 1.06],
      [N.Bb5, 1.5, 1.08],
      [N.A5, 0.5, 1.02],
      [N.F5, 1.0, 0.96],
      [N.G5, 1.5, 1.02],
      [N.E5, 0.5, 0.96],
      [N.C5, 1.0, 0.92],
      [N.F5, 2.25, 1.02],
      [null, 0.75],
    ],
    'woodwind',
    0.32,
    0.92,
  );
  return notes;
}

// -----------------------------------------------------------------------------
// 2. Lagoon Steel — "Calypso Cove" (C major, 4/4, 16 bars, 108 BPM)
// -----------------------------------------------------------------------------
function steelNotes(): Note[] {
  const notes: Note[] = [];
  const chords: readonly (readonly number[])[] = [
    // A (0-3): C | F | G7 | C
    [N.C4, N.E4, N.G4],
    [N.C4, N.F4, N.A4],
    [N.B3, N.D4, N.G4],
    [N.C4, N.E4, N.G4],
    // A' (4-7): C | Am | F | G7
    [N.C4, N.E4, N.G4],
    [N.C4, N.E4, N.A4],
    [N.C4, N.F4, N.A4],
    [N.B3, N.D4, N.F4, N.G4],
    // B (8-11): F | C | Dm7 | G7
    [N.C4, N.F4, N.A4],
    [N.C4, N.E4, N.G4],
    [N.C4, N.D4, N.F4, N.A4],
    [N.B3, N.D4, N.F4, N.G4],
    // A'' (12-15): C | F | G7 | C -> G7
    [N.C4, N.E4, N.G4],
    [N.C4, N.F4, N.A4],
    [N.B3, N.D4, N.G4],
    [N.C4, N.E4, N.G4],
  ];
  const roots = [
    N.C2,
    N.F2,
    N.G2,
    N.C2,
    N.C2,
    N.A2,
    N.F2,
    N.G2,
    N.F2,
    N.C2,
    N.D2,
    N.G2,
    N.C2,
    N.F2,
    N.G2,
    N.C2,
  ];
  for (let bar = 0; bar < 16; bar++) {
    const at = bar * 4;
    const r = roots[bar]!;
    const fifth = r + 7 > N.B2 ? r - 5 : r + 7;
    // Syncopated warm calypso bass
    notes.push({ beat: at, beats: 1.1, midi: r, voice: 'bass', level: 0.36 });
    notes.push({ beat: at + 1.5, beats: 0.45, midi: fifth, voice: 'bass', level: 0.28 });
    notes.push({ beat: at + 2.0, beats: 0.9, midi: r + 12, voice: 'bass', level: 0.28 });
    notes.push({ beat: at + 3.0, beats: 0.55, midi: fifth, voice: 'bass', level: 0.26 });
    // Gentle off-beat marimba/steel chord comping
    for (const beat of [0.5, 1.5, 2.5, 3.5]) {
      addChord(notes, at + beat, 0.32, chords[bar]!, 'marimba', 0.085);
    }
  }
  addPattern(notes, {
    bars: 16,
    beatsPerBar: 4,
    steps: 4,
    hits: 'X.......X..x....',
    voice: 'kick',
    midi: 36,
    level: 0.36,
  });
  addPattern(notes, {
    bars: 16,
    beatsPerBar: 4,
    steps: 4,
    hits: 'X.x.x.x.X.x.x.x.',
    voice: 'hat',
    midi: 60,
    level: 0.065,
  });
  addPattern(notes, {
    bars: 16,
    beatsPerBar: 4,
    steps: 4,
    hits: ['......x.....x.x.', '......x...x.....'],
    voice: 'tom',
    midi: 62,
    level: 0.16,
  });

  // A (bars 0-3): sunny syncopated steel-pan melody
  addMelody(
    notes,
    0,
    [
      [N.G5, 0.5, 0.96],
      [N.E5, 0.5, 0.94],
      [N.C5, 0.5, 0.96],
      [N.E5, 1.0, 1.02],
      [N.G5, 1.0, 1.04],
      [null, 0.5],
      [N.A5, 0.5, 1.04],
      [N.G5, 0.5, 1.0],
      [N.F5, 1.0, 0.98],
      [N.A5, 1.0, 1.04],
      [N.F5, 0.5, 0.94],
      [null, 0.5],
      [N.G5, 0.5, 1.02],
      [N.F5, 0.5, 0.98],
      [N.D5, 1.0, 0.96],
      [N.B4, 1.0, 0.92],
      [N.D5, 1.0, 0.96],
      [N.C5, 2.0, 1.0],
      [null, 2.0],
    ],
    'steel',
    0.34,
    0.85,
  );
  // A' (bars 4-7)
  addMelody(
    notes,
    16,
    [
      [N.G5, 0.5, 0.98],
      [N.E5, 0.5, 0.96],
      [N.C5, 0.5, 0.96],
      [N.G5, 1.0, 1.06],
      [N.C6, 1.0, 1.1],
      [null, 0.5],
      [N.A5, 1.0, 1.04],
      [N.G5, 0.5, 0.98],
      [N.E5, 1.5, 0.96],
      [null, 1.0],
      [N.F5, 0.5, 0.98],
      [N.A5, 0.5, 1.02],
      [N.C6, 1.0, 1.06],
      [N.A5, 1.0, 1.0],
      [N.F5, 1.0, 0.94],
      [N.G5, 2.0, 1.02],
      [N.D5, 1.0, 0.92],
      [null, 1.0],
    ],
    'steel',
    0.34,
    0.85,
  );
  // B (bars 8-11): warm island chorus with marimba harmony in thirds
  const steelB: MelodyEvent[] = [
    [N.A5, 1.5, 1.06],
    [N.C6, 0.5, 1.08],
    [N.A5, 1.0, 1.0],
    [N.F5, 1.0, 0.96],
    [N.G5, 1.5, 1.02],
    [N.E5, 0.5, 0.96],
    [N.C5, 1.5, 0.94],
    [null, 0.5],
    [N.F5, 1.0, 0.98],
    [N.A5, 1.0, 1.04],
    [N.G5, 1.0, 1.0],
    [N.F5, 1.0, 0.96],
    [N.G5, 2.0, 1.04],
    [N.B5, 1.0, 1.06],
    [null, 1.0],
  ];
  addMelody(notes, 32, steelB, 'steel', 0.34, 0.86);
  addMelody(
    notes,
    32,
    [
      [N.F5, 1.5, 0.8],
      [N.A5, 0.5, 0.84],
      [N.F5, 1.0, 0.78],
      [N.C5, 1.0, 0.74],
      [N.E5, 1.5, 0.8],
      [N.C5, 0.5, 0.76],
      [N.G4, 1.5, 0.72],
      [null, 0.5],
      [N.D5, 1.0, 0.78],
      [N.F5, 1.0, 0.82],
      [N.E5, 1.0, 0.8],
      [N.D5, 1.0, 0.76],
      [N.D5, 2.0, 0.8],
      [N.G5, 1.0, 0.82],
      [null, 1.0],
    ],
    'marimba',
    0.2,
    0.85,
  );
  // A'' (bars 12-15): joyful turnaround
  addMelody(
    notes,
    48,
    [
      [N.C6, 0.5, 1.06],
      [N.A5, 0.5, 1.02],
      [N.G5, 1.0, 1.0],
      [N.E5, 1.0, 0.96],
      [N.G5, 1.0, 1.0],
      [N.A5, 1.5, 1.04],
      [N.F5, 0.5, 0.96],
      [N.C5, 1.25, 0.92],
      [null, 0.75],
      [N.D5, 0.5, 0.96],
      [N.F5, 0.5, 1.0],
      [N.G5, 1.0, 1.04],
      [N.B5, 1.0, 1.06],
      [N.G5, 1.0, 0.98],
      [N.C6, 2.25, 1.08],
      [null, 1.75],
    ],
    'steel',
    0.34,
    0.86,
  );
  return notes;
}

// -----------------------------------------------------------------------------
// 3. Moonlit Manor — "Velvet Parlor" (A harmonic minor, 3/4 gothic waltz, 24 bars, 112 BPM)
// -----------------------------------------------------------------------------
function manorNotes(): Note[] {
  const notes: Note[] = [];
  const chords: readonly (readonly number[])[] = [
    // A (0-7): Am | Am | Dm | Dm | E7 | E7 | Am | E7
    [N.A3, N.C4, N.E4],
    [N.A3, N.C4, N.E4],
    [N.A3, N.D4, N.F4],
    [N.A3, N.D4, N.F4],
    [N.Gs3, N.B3, N.D4, N.E4],
    [N.Gs3, N.B3, N.D4, N.E4],
    [N.A3, N.C4, N.E4],
    [N.Gs3, N.B3, N.E4],
    // B (8-15): F | F | C | E7 | Dm | Bdim | E7 | E7
    [N.A3, N.C4, N.F4],
    [N.A3, N.C4, N.F4],
    [N.G3, N.C4, N.E4],
    [N.Gs3, N.B3, N.E4],
    [N.A3, N.D4, N.F4],
    [N.A3, N.B3, N.D4, N.F4],
    [N.Gs3, N.B3, N.D4, N.E4],
    [N.Gs3, N.B3, N.E4],
    // A' (16-23): Am | Dm | E7 | Am | F | Dm | E7 | Am
    [N.A3, N.C4, N.E4],
    [N.A3, N.D4, N.F4],
    [N.Gs3, N.B3, N.D4, N.E4],
    [N.A3, N.C4, N.E4],
    [N.A3, N.C4, N.F4],
    [N.A3, N.D4, N.F4],
    [N.Gs3, N.B3, N.D4, N.E4],
    [N.A3, N.C4, N.E4],
  ];
  const roots = [
    N.A2,
    N.E2,
    N.D2,
    N.A2,
    N.E2,
    N.B2,
    N.A2,
    N.E2,
    N.F2,
    N.C2,
    N.C2,
    N.E2,
    N.D2,
    N.B2,
    N.E2,
    N.E2,
    N.A2,
    N.D2,
    N.E2,
    N.A2,
    N.F2,
    N.D2,
    N.E2,
    N.A2,
  ];
  for (let bar = 0; bar < 24; bar++) {
    const at = bar * 3;
    notes.push({ beat: at, beats: 2.4, midi: roots[bar]!, voice: 'organ', level: 0.24 });
    notes.push({ beat: at, beats: 0.9, midi: roots[bar]!, voice: 'pizzicato', level: 0.22 });
    addChord(notes, at + 1, 0.7, chords[bar]!, 'pizzicato', 0.085);
    addChord(notes, at + 2, 0.6, chords[bar]!, 'pizzicato', 0.07);
    addChord(notes, at, 2.85, chords[bar]!, 'strings', bar >= 8 && bar < 16 ? 0.12 : 0.085);
  }
  // Soft mysterious heartbeat drum on every 2nd bar
  addPattern(notes, {
    bars: 24,
    beatsPerBar: 3,
    steps: 2,
    hits: ['X.x...', '......'],
    voice: 'tom',
    midi: 38,
    level: 0.24,
  });

  // A (bars 0-7): haunting playful celesta music-box waltz
  addMelody(
    notes,
    0,
    [
      [N.E5, 1.5, 0.98],
      [N.A5, 0.5, 1.04],
      [N.C6, 1.0, 1.08],
      [N.B5, 1.5, 1.02],
      [N.A5, 0.5, 0.98],
      [N.E5, 1.0, 0.92],
      [N.F5, 1.5, 1.0],
      [N.A5, 0.5, 1.04],
      [N.F5, 1.0, 0.98],
      [N.D5, 2.0, 0.94],
      [null, 1.0],
      [N.E5, 1.0, 0.96],
      [N.Gs5, 1.0, 1.04],
      [N.B5, 1.0, 1.08],
      [N.A5, 1.0, 1.02],
      [N.Gs5, 1.0, 0.98],
      [N.E5, 1.0, 0.92],
      [N.A5, 2.0, 1.02],
      [null, 1.0],
      [N.Gs5, 2.0, 0.96],
      [null, 1.0],
    ],
    'celesta',
    0.32,
    0.92,
  );
  // B (bars 8-15): warm ghostly woodwind + organ counter-theme
  addMelody(
    notes,
    24,
    [
      [N.A5, 2.0, 1.02],
      [N.F5, 1.0, 0.96],
      [N.C5, 1.5, 0.94],
      [N.F5, 0.5, 0.98],
      [N.A5, 1.0, 1.02],
      [N.G5, 2.0, 1.0],
      [N.E5, 1.0, 0.94],
      [N.Gs5, 2.0, 1.02],
      [null, 1.0],
      [N.F5, 1.5, 1.0],
      [N.E5, 0.5, 0.96],
      [N.D5, 1.0, 0.94],
      [N.F5, 1.0, 0.98],
      [N.D5, 1.0, 0.94],
      [N.B4, 1.0, 0.9],
      [N.E5, 2.0, 1.0],
      [N.Gs5, 1.0, 1.04],
      [N.B5, 2.0, 1.06],
      [null, 1.0],
    ],
    'woodwind',
    0.26,
    0.92,
  );
  // Delicate bell echoes in B
  addMelody(
    notes,
    30,
    [
      [N.C6, 1.5, 0.72],
      [null, 4.5],
      [N.B5, 1.5, 0.76],
      [null, 4.5],
      [N.E6, 2.0, 0.74],
      [null, 4.0],
    ],
    'bell',
    0.14,
    0.9,
  );
  // A' (bars 16-23): celesta return + resolving cadence
  addMelody(
    notes,
    48,
    [
      [N.E5, 1.5, 0.98],
      [N.A5, 0.5, 1.04],
      [N.C6, 1.0, 1.08],
      [N.D6, 1.5, 1.1],
      [N.C6, 0.5, 1.04],
      [N.A5, 1.0, 0.98],
      [N.B5, 1.5, 1.04],
      [N.Gs5, 0.5, 0.98],
      [N.E5, 1.0, 0.92],
      [N.A5, 2.0, 1.0],
      [null, 1.0],
      [N.C6, 1.5, 1.06],
      [N.A5, 0.5, 1.0],
      [N.F5, 1.0, 0.96],
      [N.F5, 1.0, 0.98],
      [N.E5, 1.0, 0.94],
      [N.D5, 1.0, 0.92],
      [N.E5, 1.5, 0.98],
      [N.Gs5, 0.5, 1.02],
      [N.B5, 1.0, 1.04],
      [N.A5, 2.25, 1.02],
      [null, 0.75],
    ],
    'celesta',
    0.32,
    0.92,
  );
  return notes;
}

// -----------------------------------------------------------------------------
// 4. Starfield Drift — "Orbital Horizon" (D lydian, 4/4, 16 bars, 96 BPM)
// -----------------------------------------------------------------------------
function starfieldNotes(): Note[] {
  const notes: Note[] = [];
  const chords: readonly (readonly number[])[] = [
    // A (0-3): Dmaj7 | Emaj7/D | Bm7 | Asus2
    [N.D3, N.Fs3, N.A3, N.Cs4],
    [N.D3, N.Gs3, N.B3, N.E4],
    [N.B2, N.D3, N.Fs3, N.A3],
    [N.A2, N.B2, N.E3, N.A3],
    // A' (4-7): Dmaj7 | Emaj7/D | F#m7 | Asus2
    [N.D3, N.Fs3, N.A3, N.Cs4],
    [N.D3, N.Gs3, N.B3, N.E4],
    [N.Fs3, N.A3, N.Cs4, N.E4],
    [N.A2, N.B2, N.E3, N.A3],
    // B (8-11): Gmaj7 | A6 | Bm7 | Emaj7/B
    [N.G3, N.B3, N.D4, N.Fs4],
    [N.A3, N.Cs4, N.E4, N.Fs4],
    [N.B3, N.D4, N.Fs4, N.A4],
    [N.B3, N.E4, N.Gs4, N.B4],
    // A'' (12-15): Gmaj7 | Em7 | Asus2 | Dmaj7
    [N.G3, N.B3, N.D4, N.Fs4],
    [N.E3, N.G3, N.B3, N.D4],
    [N.A2, N.B2, N.E3, N.A3],
    [N.D3, N.Fs3, N.A3, N.Cs4],
  ];
  for (let bar = 0; bar < 16; bar++) {
    const at = bar * 4;
    const ch = chords[bar]!;
    addChord(notes, at, 3.9, ch, 'strings', 0.11);
    notes.push({ beat: at, beats: 3.9, midi: ch[0]! - 12, voice: 'pad', level: 0.18 });
    // Gentle twinkling celesta pulse (spaced, never busy)
    addRoll(notes, at + 0.5, 1.4, [ch[1]! + 24, ch[2]! + 24, ch[3]! + 24], 'celesta', 0.08, 0.25);
    addRoll(notes, at + 2.5, 1.2, [ch[3]! + 24, ch[2]! + 24], 'celesta', 0.065, 0.25);
  }
  // Floating retro-future lead melody with generous breathing space
  addMelody(
    notes,
    0,
    [
      // A (0-3)
      [N.A5, 2.0, 0.96],
      [N.Fs5, 1.0, 0.92],
      [N.E5, 1.0, 0.9],
      [N.Gs5, 2.5, 1.02],
      [null, 1.5],
      [N.Fs5, 1.5, 0.96],
      [N.D5, 1.5, 0.92],
      [N.Cs5, 1.0, 0.88],
      [N.E5, 2.5, 0.94],
      [null, 1.5],
      // A' (4-7)
      [N.A5, 2.0, 1.0],
      [N.Cs6, 1.0, 1.06],
      [N.B5, 1.0, 1.02],
      [N.Gs5, 2.5, 1.04],
      [null, 1.5],
      [N.A5, 1.5, 1.0],
      [N.Fs5, 1.5, 0.96],
      [N.E5, 1.0, 0.92],
      [N.E5, 2.0, 0.92],
      [null, 2.0],
    ],
    'lead',
    0.26,
    0.94,
  );
  // B (8-11): ethereal bell + woodwind wonder
  addMelody(
    notes,
    32,
    [
      [N.B5, 2.0, 1.02],
      [N.A5, 1.0, 0.98],
      [N.Fs5, 1.0, 0.94],
      [N.Cs6, 2.5, 1.06],
      [null, 1.5],
      [N.D6, 2.0, 1.08],
      [N.B5, 1.0, 1.02],
      [N.A5, 1.0, 0.98],
      [N.Gs5, 2.5, 1.02],
      [null, 1.5],
    ],
    'woodwind',
    0.26,
    0.94,
  );
  // A'' (12-15): serene return home
  addMelody(
    notes,
    48,
    [
      [N.B5, 1.5, 1.0],
      [N.A5, 1.5, 0.96],
      [N.Fs5, 1.0, 0.92],
      [N.G5, 2.0, 0.96],
      [N.E5, 1.0, 0.9],
      [null, 1.0],
      [N.E5, 1.5, 0.92],
      [N.Fs5, 1.0, 0.96],
      [N.A5, 1.5, 1.0],
      [N.Fs5, 2.5, 0.98],
      [null, 1.5],
    ],
    'lead',
    0.26,
    0.94,
  );
  // Soft resonant bell accents at section milestones
  notes.push(
    { beat: 0, beats: 2.5, midi: N.D6, voice: 'bell', level: 0.1 },
    { beat: 32, beats: 2.5, midi: N.Cs6, voice: 'bell', level: 0.1 },
    { beat: 60, beats: 2.5, midi: N.A5, voice: 'bell', level: 0.1 },
  );
  return notes;
}

// -----------------------------------------------------------------------------
// 5. Dusty Trail — "Canyon Rag & Gallop" (G major pentatonic, 4/4, 16 bars, 120 BPM)
// -----------------------------------------------------------------------------
function trailNotes(): Note[] {
  const notes: Note[] = [];
  const triads: readonly (readonly number[])[] = [
    // A (0-3): G | G | C | D7
    [N.G3, N.B3, N.D4],
    [N.G3, N.B3, N.D4],
    [N.G3, N.C4, N.E4],
    [N.Fs3, N.A3, N.D4],
    // A' (4-7): G | Em | C | D7
    [N.G3, N.B3, N.D4],
    [N.G3, N.B3, N.E4],
    [N.G3, N.C4, N.E4],
    [N.Fs3, N.A3, N.C4, N.D4],
    // B (8-11): C | C | G | Em
    [N.G3, N.C4, N.E4],
    [N.G3, N.C4, N.E4],
    [N.G3, N.B3, N.D4],
    [N.G3, N.B3, N.E4],
    // A'' (12-15): Am | D7 | G | D7
    [N.A3, N.C4, N.E4],
    [N.Fs3, N.A3, N.C4, N.D4],
    [N.G3, N.B3, N.D4],
    [N.Fs3, N.A3, N.D4],
  ];
  const roots = [
    N.G2,
    N.G2,
    N.C2,
    N.D2,
    N.G2,
    N.E2,
    N.C2,
    N.D2,
    N.C2,
    N.C2,
    N.G2,
    N.E2,
    N.A2,
    N.D2,
    N.G2,
    N.D2,
  ];
  for (let bar = 0; bar < 16; bar++) {
    const at = bar * 4;
    const r = roots[bar]!;
    const fifth = r + 7 > N.B2 ? r - 5 : r + 7;
    // Two-step acoustic upright bass
    notes.push(
      { beat: at, beats: 0.7, midi: r, voice: 'pizzicato', level: 0.34 },
      { beat: at + 1, beats: 0.45, midi: fifth, voice: 'pizzicato', level: 0.24 },
      { beat: at + 2, beats: 0.7, midi: r, voice: 'pizzicato', level: 0.32 },
      { beat: at + 3, beats: 0.45, midi: fifth, voice: 'pizzicato', level: 0.24 },
    );
    // Acoustic banjo/guitar picking (relaxed, musical pattern)
    const ch = triads[bar]!;
    const pick = [0, 2, 1, 2, 0, 1, 2, 1];
    for (let s = 0; s < 8; s++) {
      notes.push({
        beat: at + s * 0.5,
        beats: 0.38,
        midi: ch[pick[s]!]! + 12,
        voice: 'pluck',
        level: s % 2 === 0 ? 0.11 : 0.08,
      });
    }
  }
  addPattern(notes, {
    bars: 16,
    beatsPerBar: 4,
    steps: 4,
    hits: 'X..x..x.X..x..x.',
    voice: 'tom',
    midi: 46,
    level: 0.2,
  });
  addPattern(notes, {
    bars: 16,
    beatsPerBar: 4,
    steps: 2,
    hits: '..x...x.',
    voice: 'snare',
    midi: 60,
    level: 0.14,
  });

  // A (0-3) + A' (4-7): jaunty frontier harmonica/reed melody with breathing rests
  addMelody(
    notes,
    0,
    [
      // A
      [N.B4, 0.5, 0.94],
      [N.D5, 0.5, 0.98],
      [N.G5, 1.0, 1.06],
      [N.E5, 0.5, 0.98],
      [N.D5, 1.0, 0.96],
      [null, 0.5],
      [N.B4, 0.5, 0.94],
      [N.A4, 0.5, 0.92],
      [N.G4, 1.5, 0.96],
      [N.B4, 1.0, 0.94],
      [null, 0.5],
      [N.C5, 0.5, 0.98],
      [N.E5, 0.5, 1.02],
      [N.G5, 1.0, 1.06],
      [N.E5, 1.0, 0.98],
      [N.C5, 1.0, 0.94],
      [N.D5, 2.0, 1.0],
      [null, 2.0],
      // A'
      [N.B4, 0.5, 0.96],
      [N.D5, 0.5, 1.0],
      [N.G5, 1.0, 1.08],
      [N.A5, 0.5, 1.06],
      [N.G5, 1.0, 1.0],
      [null, 0.5],
      [N.E5, 1.0, 1.0],
      [N.D5, 0.5, 0.96],
      [N.B4, 1.5, 0.94],
      [null, 1.0],
      [N.C5, 0.5, 0.98],
      [N.D5, 0.5, 1.0],
      [N.E5, 1.0, 1.04],
      [N.G5, 1.0, 1.06],
      [N.E5, 1.0, 0.98],
      [N.D5, 2.0, 1.0],
      [N.A4, 1.0, 0.9],
      [null, 1.0],
    ],
    'reed',
    0.29,
    0.86,
  );
  // B (8-11): warm brass + reed camp-fire singalong
  addMelody(
    notes,
    32,
    [
      [N.E5, 1.0, 1.02],
      [N.G5, 1.0, 1.06],
      [N.A5, 1.0, 1.08],
      [N.G5, 1.0, 1.0],
      [N.E5, 1.5, 0.98],
      [N.C5, 1.5, 0.94],
      [null, 1.0],
      [N.D5, 1.0, 0.98],
      [N.G5, 1.0, 1.04],
      [N.B5, 1.0, 1.08],
      [N.A5, 1.0, 1.02],
      [N.G5, 2.0, 1.02],
      [N.E5, 1.0, 0.94],
      [null, 1.0],
    ],
    'brass',
    0.26,
    0.88,
  );
  // A'' (12-15): crisp frontier turnaround
  addMelody(
    notes,
    48,
    [
      [N.E5, 0.5, 0.98],
      [N.D5, 0.5, 0.96],
      [N.C5, 1.0, 0.98],
      [N.A4, 1.0, 0.94],
      [N.C5, 1.0, 0.98],
      [N.D5, 0.5, 1.0],
      [N.E5, 0.5, 1.02],
      [N.Fs5, 1.0, 1.04],
      [N.E5, 1.0, 0.98],
      [N.D5, 1.0, 0.94],
      [N.G5, 2.25, 1.06],
      [N.D5, 0.75, 0.94],
      [N.B4, 1.0, 0.92],
      [N.A4, 1.5, 0.9],
      [null, 2.5],
    ],
    'reed',
    0.29,
    0.86,
  );
  return notes;
}

// -----------------------------------------------------------------------------
// 6. Lantern Garden — "Willow Bridge" (D major pentatonic, 4/4, 16 bars, 96 BPM)
// -----------------------------------------------------------------------------
function lanternNotes(): Note[] {
  const notes: Note[] = [];
  const drones: readonly (readonly number[])[] = [
    [N.D3, N.A3],
    [N.D3, N.A3],
    [N.B2, N.Fs3],
    [N.A2, N.E3],
    [N.D3, N.A3],
    [N.G2, N.D3],
    [N.A2, N.E3],
    [N.D3, N.A3],
    [N.G2, N.D3],
    [N.A2, N.E3],
    [N.B2, N.Fs3],
    [N.A2, N.E3],
    [N.G2, N.D3],
    [N.E2, N.B2],
    [N.A2, N.E3],
    [N.D3, N.A3],
  ];
  for (let bar = 0; bar < 16; bar++) {
    const at = bar * 4;
    addChord(notes, at, 3.85, drones[bar]!, 'strings', 0.11);
    if (bar % 4 === 0) {
      notes.push({
        beat: at,
        beats: 2.2,
        midi: bar === 8 ? N.B5 : N.A5,
        voice: 'bell',
        level: 0.11,
      });
    }
  }
  // Soft wooden temple percussion
  addPattern(notes, {
    bars: 16,
    beatsPerBar: 4,
    steps: 2,
    hits: ['X..x..x.', 'X....x..'],
    voice: 'tom',
    midi: 72,
    level: 0.08,
  });

  // A (0-3) & A' (4-7): serene plucked koto/guzheng line with breathing space
  addMelody(
    notes,
    0,
    [
      // A
      [N.A5, 1.0, 0.98],
      [N.B5, 0.5, 1.02],
      [N.D6, 1.5, 1.06],
      [N.B5, 1.0, 0.96],
      [N.A5, 1.5, 0.98],
      [N.Fs5, 1.0, 0.92],
      [null, 1.5],
      [N.Fs5, 0.5, 0.94],
      [N.A5, 0.5, 0.98],
      [N.B5, 1.5, 1.04],
      [N.A5, 0.5, 0.96],
      [N.Fs5, 1.0, 0.92],
      [N.E5, 2.5, 0.96],
      [null, 1.5],
      // A'
      [N.D5, 0.5, 0.92],
      [N.E5, 0.5, 0.96],
      [N.Fs5, 1.0, 1.0],
      [N.A5, 1.5, 1.06],
      [N.Fs5, 0.5, 0.96],
      [N.E5, 1.0, 0.94],
      [N.D5, 1.0, 0.92],
      [N.B4, 1.25, 0.9],
      [null, 0.75],
      [N.E5, 1.0, 0.96],
      [N.Fs5, 1.0, 1.0],
      [N.A5, 1.0, 1.04],
      [N.E5, 1.0, 0.96],
      [N.D5, 2.5, 0.98],
      [null, 1.5],
    ],
    'pluck',
    0.36,
    0.92,
  );
  // B (8-11): flowing bamboo woodwind flute solo over gentle koto ripples
  addMelody(
    notes,
    32,
    [
      [N.B5, 2.0, 1.02],
      [N.D6, 1.0, 1.06],
      [N.B5, 1.0, 0.98],
      [N.A5, 2.0, 1.0],
      [N.E5, 1.0, 0.92],
      [null, 1.0],
      [N.Fs5, 1.5, 0.98],
      [N.A5, 0.5, 1.02],
      [N.B5, 1.5, 1.06],
      [N.A5, 0.5, 0.98],
      [N.E5, 2.5, 0.96],
      [null, 1.5],
    ],
    'woodwind',
    0.28,
    0.94,
  );
  addMelody(
    notes,
    32,
    [
      [N.D5, 1.0, 0.75],
      [N.G5, 1.0, 0.78],
      [N.B5, 2.0, 0.8],
      [N.E5, 1.0, 0.75],
      [N.A5, 1.0, 0.78],
      [N.E5, 2.0, 0.74],
      [N.D5, 1.0, 0.75],
      [N.Fs5, 1.0, 0.78],
      [N.B5, 2.0, 0.8],
      [N.A5, 2.0, 0.76],
      [null, 2.0],
    ],
    'pluck',
    0.2,
    0.9,
  );
  // A'' (12-15): peaceful garden cadence
  addMelody(
    notes,
    48,
    [
      [N.B5, 1.0, 1.02],
      [N.A5, 1.0, 0.98],
      [N.Fs5, 1.0, 0.96],
      [N.D5, 1.0, 0.92],
      [N.E5, 1.5, 0.96],
      [N.Fs5, 0.5, 0.98],
      [N.A5, 1.5, 1.04],
      [null, 0.5],
      [N.Fs5, 1.0, 0.98],
      [N.E5, 1.0, 0.94],
      [N.D5, 1.0, 0.92],
      [N.E5, 1.0, 0.94],
      [N.D5, 2.75, 1.0],
      [null, 1.25],
    ],
    'pluck',
    0.36,
    0.92,
  );
  return notes;
}

// -----------------------------------------------------------------------------
// 7. Canopy Drums — "Emerald River" (E dorian, 4/4, 16 bars, 110 BPM)
// -----------------------------------------------------------------------------
function canopyNotes(): Note[] {
  const notes: Note[] = [];
  const bassProgression = [
    N.E2,
    N.E2,
    N.D2,
    N.E2,
    N.E2,
    N.G2,
    N.A2,
    N.B2,
    N.C2,
    N.D2,
    N.E2,
    N.E2,
    N.A2,
    N.G2,
    N.B2,
    N.E2,
  ];
  for (let bar = 0; bar < 16; bar++) {
    const at = bar * 4;
    const r = bassProgression[bar]!;
    notes.push(
      { beat: at, beats: 0.7, midi: r, voice: 'bass', level: 0.34 },
      { beat: at + 1.5, beats: 0.6, midi: r + 7, voice: 'bass', level: 0.25 },
      { beat: at + 3.0, beats: 0.6, midi: r, voice: 'bass', level: 0.28 },
    );
    // Interlocking warm marimba groove (changes register & chord in B)
    const motif =
      bar >= 8 && bar < 12
        ? [N.E4, N.G4, N.B4, N.G4, N.A4, N.B4, N.G4, N.E4]
        : [N.E4, N.B4, N.G4, N.A4, N.E4, N.G4, N.D4, N.E4];
    for (let s = 0; s < 8; s++) {
      if (s === 6 && bar % 2 === 1) continue; // breathing pocket!
      notes.push({
        beat: at + s * 0.5,
        beats: 0.35,
        midi: motif[s]!,
        voice: 'marimba',
        level: s % 2 === 0 ? 0.16 : 0.11,
      });
    }
  }
  // Layered warm hand-drum percussion
  addPattern(notes, {
    bars: 16,
    beatsPerBar: 4,
    steps: 4,
    hits: 'X.......X.......',
    voice: 'kick',
    midi: 36,
    level: 0.38,
  });
  addPattern(notes, {
    bars: 16,
    beatsPerBar: 4,
    steps: 4,
    hits: ['X...x.x.X...x..x', 'X...x.x.X..x..x.'],
    voice: 'tom',
    midi: 43,
    level: 0.26,
  });
  addPattern(notes, {
    bars: 16,
    beatsPerBar: 4,
    steps: 4,
    hits: '..X....x..X....x',
    voice: 'tom',
    midi: 50,
    level: 0.2,
  });
  addPattern(notes, {
    bars: 16,
    beatsPerBar: 4,
    steps: 4,
    hits: 'x.x.x.x.x.x.x.x.',
    voice: 'hat',
    midi: 60,
    level: 0.055,
  });

  // Expressive wooden flute (woodwind) calls across A, A', B, A''
  addMelody(
    notes,
    0,
    [
      // A (0-3)
      [N.B5, 1.5, 1.02],
      [N.A5, 0.5, 0.96],
      [N.G5, 1.0, 0.94],
      [null, 1.0],
      [N.E5, 0.5, 0.92],
      [N.G5, 0.5, 0.96],
      [N.A5, 1.5, 1.02],
      [null, 1.5],
      [N.A5, 1.0, 1.0],
      [N.G5, 0.5, 0.96],
      [N.Fs5, 1.0, 0.94],
      [N.D5, 1.5, 0.92],
      [N.E5, 2.0, 0.96],
      [null, 2.0],
      // A' (4-7)
      [N.B5, 1.5, 1.04],
      [N.D6, 0.5, 1.08],
      [N.B5, 1.0, 1.0],
      [null, 1.0],
      [N.G5, 1.0, 0.98],
      [N.A5, 1.0, 1.02],
      [N.B5, 1.5, 1.04],
      [null, 0.5],
      [N.A5, 1.5, 1.02],
      [N.G5, 0.5, 0.96],
      [N.E5, 1.0, 0.94],
      [N.G5, 1.0, 0.96],
      [N.Fs5, 2.0, 0.96],
      [null, 2.0],
    ],
    'woodwind',
    0.29,
    0.9,
  );
  // B (8-11): soaring adventure chorus with warm brass echo
  addMelody(
    notes,
    32,
    [
      [N.C6, 1.5, 1.06],
      [N.B5, 0.5, 1.02],
      [N.G5, 1.5, 0.98],
      [null, 0.5],
      [N.A5, 1.5, 1.04],
      [N.Fs5, 0.5, 0.96],
      [N.D5, 1.5, 0.94],
      [null, 0.5],
      [N.E5, 1.0, 0.98],
      [N.G5, 1.0, 1.02],
      [N.B5, 1.5, 1.06],
      [N.A5, 0.5, 1.0],
      [N.G5, 2.0, 1.0],
      [null, 2.0],
    ],
    'woodwind',
    0.3,
    0.92,
  );
  // A'' (12-15)
  addMelody(
    notes,
    48,
    [
      [N.A5, 1.0, 1.02],
      [N.B5, 0.5, 1.04],
      [N.C6, 1.5, 1.06],
      [N.A5, 1.0, 0.98],
      [N.G5, 1.5, 1.0],
      [N.E5, 0.5, 0.94],
      [N.D5, 1.5, 0.92],
      [null, 0.5],
      [N.Fs5, 1.0, 0.98],
      [N.A5, 1.0, 1.02],
      [N.B5, 1.5, 1.04],
      [N.Fs5, 0.5, 0.94],
      [N.E5, 2.25, 1.0],
      [null, 1.75],
    ],
    'woodwind',
    0.29,
    0.9,
  );
  return notes;
}

// -----------------------------------------------------------------------------
// 8. Neon Circuit — "Synthwave Midway" (A minor / C major, 4/4, 16 bars, 118 BPM)
// -----------------------------------------------------------------------------
function neonNotes(): Note[] {
  const notes: Note[] = [];
  const pads: readonly (readonly number[])[] = [
    // A (0-3): Am | F | C | G
    [N.A3, N.C4, N.E4],
    [N.A3, N.C4, N.F4],
    [N.G3, N.C4, N.E4],
    [N.G3, N.B3, N.D4],
    // A' (4-7): Am | F | Dm7 | E7
    [N.A3, N.C4, N.E4],
    [N.A3, N.C4, N.F4],
    [N.A3, N.D4, N.F4],
    [N.Gs3, N.B3, N.E4],
    // B (8-11): Fmaj7 | G | Em7 | Am
    [N.A3, N.C4, N.E4, N.F4],
    [N.G3, N.B3, N.D4],
    [N.G3, N.B3, N.E4],
    [N.A3, N.C4, N.E4],
    // A'' (12-15): F | G | Am | G turnaround
    [N.A3, N.C4, N.F4],
    [N.G3, N.B3, N.D4],
    [N.A3, N.C4, N.E4],
    [N.G3, N.B3, N.D4],
  ];
  const roots = [
    N.A2,
    N.F2,
    N.C2,
    N.G2,
    N.A2,
    N.F2,
    N.D2,
    N.E2,
    N.F2,
    N.G2,
    N.E2,
    N.A2,
    N.F2,
    N.G2,
    N.A2,
    N.G2,
  ];
  for (let bar = 0; bar < 16; bar++) {
    const at = bar * 4;
    const ch = pads[bar]!;
    addChord(notes, at, 3.8, ch, 'pad', 0.11);
    // Smooth synthwave eighth-note bass pulse
    for (let s = 0; s < 8; s++) {
      notes.push({
        beat: at + s * 0.5,
        beats: 0.36,
        midi: roots[bar]! + (s % 4 === 2 ? 12 : 0),
        voice: 'bass',
        level: s % 2 === 0 ? 0.28 : 0.18,
      });
    }
    // Gentle warm pulse arpeggio (eighth notes, never piercing 16th spam)
    const arp = [0, 1, 2, 1, 0, 2, 1, 2];
    for (let s = 0; s < 8; s++) {
      notes.push({
        beat: at + s * 0.5,
        beats: 0.32,
        midi: ch[arp[s]! % ch.length]! + 12,
        voice: 'pulse',
        level: 0.065,
      });
    }
  }
  addPattern(notes, {
    bars: 16,
    beatsPerBar: 4,
    steps: 4,
    hits: 'X...X...X...X...',
    voice: 'kick',
    midi: 36,
    level: 0.44,
  });
  addPattern(notes, {
    bars: 16,
    beatsPerBar: 4,
    steps: 4,
    hits: '....X.......X...',
    voice: 'snare',
    midi: 60,
    level: 0.24,
  });
  addPattern(notes, {
    bars: 16,
    beatsPerBar: 4,
    steps: 4,
    hits: '..x...x...x...x.',
    voice: 'hat',
    midi: 60,
    level: 0.075,
  });

  // Catchy nostalgic synthwave melody (warm lead + subtle square)
  const neonA: MelodyEvent[] = [
    // A (0-3)
    [N.E5, 1.0, 0.98],
    [N.A5, 1.5, 1.06],
    [N.G5, 0.5, 1.0],
    [N.E5, 1.0, 0.96],
    [N.F5, 1.5, 1.02],
    [N.E5, 0.5, 0.96],
    [N.C5, 1.5, 0.94],
    [null, 0.5],
    [N.E5, 1.0, 0.98],
    [N.G5, 1.5, 1.04],
    [N.E5, 0.5, 0.98],
    [N.C5, 1.0, 0.94],
    [N.D5, 2.0, 0.98],
    [null, 2.0],
    // A' (4-7)
    [N.E5, 1.0, 1.0],
    [N.A5, 1.5, 1.08],
    [N.C6, 0.5, 1.1],
    [N.B5, 1.0, 1.04],
    [N.A5, 1.5, 1.04],
    [N.G5, 0.5, 0.98],
    [N.F5, 1.5, 0.96],
    [null, 0.5],
    [N.F5, 1.0, 1.0],
    [N.A5, 1.0, 1.04],
    [N.G5, 1.0, 1.0],
    [N.F5, 1.0, 0.96],
    [N.E5, 2.25, 1.0],
    [null, 1.75],
  ];
  addMelody(notes, 0, neonA, 'lead', 0.27, 0.88);
  addMelody(notes, 0, neonA, 'square', 0.08, 0.85);

  // B (8-11) & A'' (12-15): uplifting synthwave chorus
  const neonB: MelodyEvent[] = [
    // B
    [N.A5, 1.5, 1.06],
    [N.C6, 1.0, 1.1],
    [N.A5, 1.5, 1.02],
    [N.B5, 1.5, 1.06],
    [N.G5, 1.5, 0.98],
    [null, 1.0],
    [N.G5, 1.0, 1.0],
    [N.B5, 1.5, 1.06],
    [N.A5, 0.5, 1.02],
    [N.G5, 1.0, 0.98],
    [N.A5, 2.5, 1.06],
    [null, 1.5],
    // A''
    [N.C6, 1.5, 1.08],
    [N.A5, 0.5, 1.02],
    [N.F5, 1.5, 0.98],
    [N.A5, 0.5, 1.0],
    [N.B5, 1.5, 1.06],
    [N.G5, 0.5, 0.98],
    [N.D5, 1.5, 0.94],
    [null, 0.5],
    [N.E5, 1.0, 1.0],
    [N.A5, 2.0, 1.06],
    [N.G5, 1.0, 0.98],
    [N.G5, 1.5, 0.94],
    [N.E5, 1.0, 0.9],
    [null, 1.5],
  ];
  addMelody(notes, 32, neonB, 'lead', 0.28, 0.88);
  addMelody(notes, 32, neonB, 'square', 0.09, 0.85);
  return notes;
}

// -----------------------------------------------------------------------------
// 9. Gravel Rock — "Boardwalk Cruiser" (E mixolydian, 4/4, 16 bars, 124 BPM)
// -----------------------------------------------------------------------------
function gravelNotes(): Note[] {
  const notes: Note[] = [];
  const chords: readonly (readonly number[])[] = [
    // A (0-3): E | D | A | E
    [N.E3, N.B3, N.E4],
    [N.D3, N.A3, N.D4],
    [N.A2, N.E3, N.A3],
    [N.E3, N.B3, N.E4],
    // A' (4-7): E | D | A | B7
    [N.E3, N.B3, N.E4],
    [N.D3, N.A3, N.D4],
    [N.A2, N.E3, N.A3],
    [N.B2, N.Fs3, N.A3],
    // B (8-11): A | A | E | E
    [N.A3, N.Cs4, N.E4],
    [N.A3, N.Cs4, N.E4],
    [N.Gs3, N.B3, N.E4],
    [N.Gs3, N.B3, N.E4],
    // A'' (12-15): D | A | E | B7 -> E
    [N.Fs3, N.A3, N.D4],
    [N.A3, N.Cs4, N.E4],
    [N.Gs3, N.B3, N.E4],
    [N.Fs3, N.A3, N.B3],
  ];
  const roots = [
    N.E2,
    N.D2,
    N.A2,
    N.E2,
    N.E2,
    N.D2,
    N.A2,
    N.B2,
    N.A2,
    N.A2,
    N.E2,
    N.E2,
    N.D2,
    N.A2,
    N.E2,
    N.B2,
  ];
  for (let bar = 0; bar < 16; bar++) {
    const at = bar * 4;
    const r = roots[bar]!;
    // Classic warm cruiser walking rock bass
    notes.push(
      { beat: at, beats: 0.8, midi: r, voice: 'bass', level: 0.34 },
      { beat: at + 1, beats: 0.7, midi: r + 4, voice: 'bass', level: 0.26 },
      { beat: at + 2, beats: 0.8, midi: r + 7, voice: 'bass', level: 0.3 },
      { beat: at + 3, beats: 0.7, midi: r + 5, voice: 'bass', level: 0.26 },
    );
    // Warm crunchy rhythm guitar in A, classic rock organ in B
    if (bar >= 8 && bar < 12) {
      addChord(notes, at, 3.6, chords[bar]!, 'organ', 0.13);
    } else {
      for (const beat of [0, 1.5, 2.5]) {
        addChord(notes, at + beat, 0.5, chords[bar]!, 'drive', 0.085);
      }
    }
  }
  addPattern(notes, {
    bars: 16,
    beatsPerBar: 4,
    steps: 4,
    hits: 'X.....x.X.......',
    voice: 'kick',
    midi: 36,
    level: 0.45,
  });
  addPattern(notes, {
    bars: 16,
    beatsPerBar: 4,
    steps: 4,
    hits: '....X.......X...',
    voice: 'snare',
    midi: 60,
    level: 0.28,
  });
  addPattern(notes, {
    bars: 16,
    beatsPerBar: 4,
    steps: 2,
    hits: 'XxXxXxXx',
    voice: 'hat',
    midi: 60,
    level: 0.075,
  });

  // Melodic classic surf/blues-rock guitar riff with breathing rests
  addMelody(
    notes,
    0,
    [
      // A (0-3)
      [N.E5, 0.5, 0.98],
      [N.Gs5, 0.5, 1.02],
      [N.B5, 1.0, 1.08],
      [N.A5, 0.5, 1.0],
      [N.Gs5, 1.0, 0.96],
      [null, 0.5],
      [N.Fs5, 1.0, 1.0],
      [N.D5, 1.0, 0.96],
      [N.A4, 1.0, 0.92],
      [null, 1.0],
      [N.A4, 0.5, 0.94],
      [N.Cs5, 0.5, 0.98],
      [N.E5, 1.0, 1.02],
      [N.Fs5, 1.0, 1.04],
      [N.E5, 1.0, 0.98],
      [N.E5, 2.0, 1.0],
      [null, 2.0],
      // A' (4-7)
      [N.E5, 0.5, 0.98],
      [N.Gs5, 0.5, 1.02],
      [N.B5, 1.0, 1.08],
      [N.D6, 0.5, 1.1],
      [N.B5, 1.0, 1.04],
      [null, 0.5],
      [N.A5, 1.0, 1.02],
      [N.Fs5, 1.0, 0.98],
      [N.D5, 1.5, 0.94],
      [null, 0.5],
      [N.E5, 1.0, 1.0],
      [N.Fs5, 1.0, 1.04],
      [N.A5, 1.5, 1.06],
      [N.E5, 0.5, 0.96],
      [N.Fs5, 2.0, 1.02],
      [null, 2.0],
      // B (8-11)
      [N.A5, 1.5, 1.06],
      [N.Gs5, 0.5, 1.0],
      [N.E5, 1.0, 0.96],
      [N.Cs5, 1.0, 0.94],
      [N.E5, 1.5, 1.0],
      [N.A5, 1.5, 1.06],
      [null, 1.0],
      [N.Gs5, 1.5, 1.04],
      [N.Fs5, 0.5, 0.98],
      [N.E5, 1.5, 0.96],
      [null, 0.5],
      [N.B4, 1.0, 0.94],
      [N.E5, 1.5, 1.0],
      [null, 1.5],
      // A'' (12-15)
      [N.Fs5, 1.0, 1.02],
      [N.A5, 1.0, 1.06],
      [N.D6, 1.0, 1.08],
      [N.A5, 1.0, 1.0],
      [N.A5, 1.5, 1.04],
      [N.E5, 1.5, 0.98],
      [null, 1.0],
      [N.Gs5, 1.0, 1.04],
      [N.Fs5, 0.5, 0.98],
      [N.E5, 2.0, 1.02],
      [null, 0.5],
      [N.Fs5, 1.0, 0.96],
      [N.D5, 1.0, 0.92],
      [null, 2.0],
    ],
    'drive',
    0.2,
    0.85,
  );
  return notes;
}

// -----------------------------------------------------------------------------
// 10. Castle Courtyard — "Tournament Faire" (D dorian, 6/8 jig, 16 bars, 168 eighth-BPM)
// -----------------------------------------------------------------------------
function castleNotes(): Note[] {
  const notes: Note[] = [];
  const lute: readonly (readonly number[])[] = [
    [N.D3, N.A3, N.D4],
    [N.C3, N.G3, N.C4],
    [N.G3, N.B3, N.D4],
    [N.D3, N.A3, N.D4],
    [N.D3, N.A3, N.D4],
    [N.F3, N.A3, N.C4],
    [N.C3, N.G3, N.C4],
    [N.D3, N.A3, N.D4],
    [N.F3, N.A3, N.C4],
    [N.C3, N.G3, N.C4],
    [N.G3, N.B3, N.D4],
    [N.A3, N.C4, N.E4],
    [N.F3, N.A3, N.C4],
    [N.G3, N.B3, N.D4],
    [N.C3, N.G3, N.C4],
    [N.D3, N.A3, N.D4],
  ];
  for (let bar = 0; bar < 16; bar++) {
    const at = bar * 6;
    // Soft medieval open-fifth drone
    addChord(notes, at, 5.8, [N.D2, N.A2], 'strings', 0.11);
    // Rolling 6/8 acoustic lute
    const ch = lute[bar]!;
    notes.push(
      { beat: at, beats: 1.5, midi: ch[0]!, voice: 'pluck', level: 0.17 },
      { beat: at + 2, beats: 0.9, midi: ch[1]!, voice: 'pluck', level: 0.13 },
      { beat: at + 3, beats: 1.5, midi: ch[2]!, voice: 'pluck', level: 0.16 },
      { beat: at + 5, beats: 0.9, midi: ch[1]!, voice: 'pluck', level: 0.13 },
    );
  }
  addPattern(notes, {
    bars: 16,
    beatsPerBar: 6,
    steps: 1,
    hits: 'X..x.x',
    voice: 'tom',
    midi: 45,
    level: 0.24,
  });
  addPattern(notes, {
    bars: 16,
    beatsPerBar: 6,
    steps: 1,
    hits: '..x..x',
    voice: 'tom',
    midi: 57,
    level: 0.11,
  });

  // A (0-3) & A' (4-7): joyful woodwind recorder jig
  addMelody(
    notes,
    0,
    [
      // A (24 eighth-beats)
      [N.D5, 2, 0.98],
      [N.F5, 1, 1.0],
      [N.A5, 2, 1.06],
      [N.G5, 1, 1.0],
      [N.E5, 2, 0.98],
      [N.C5, 1, 0.94],
      [N.G5, 2, 1.02],
      [N.E5, 1, 0.96],
      [N.D5, 1, 0.96],
      [N.E5, 1, 0.98],
      [N.G5, 1, 1.02],
      [N.B5, 2, 1.06],
      [N.G5, 1, 0.98],
      [N.A5, 4, 1.02],
      [null, 2],
      // A' (24 eighth-beats)
      [N.D5, 2, 0.98],
      [N.F5, 1, 1.02],
      [N.A5, 2, 1.08],
      [N.B5, 1, 1.06],
      [N.C6, 2, 1.08],
      [N.A5, 1, 1.02],
      [N.F5, 2, 0.98],
      [N.A5, 1, 1.0],
      [N.G5, 2, 1.02],
      [N.E5, 1, 0.96],
      [N.C5, 2, 0.94],
      [N.E5, 1, 0.96],
      [N.D5, 4, 1.0],
      [null, 2],
    ],
    'woodwind',
    0.31,
    0.88,
  );
  // B (8-11): warm reed (concertina/crumhorn-soft) royal dance answer
  addMelody(
    notes,
    48,
    [
      [N.A5, 2, 1.04],
      [N.C6, 1, 1.08],
      [N.A5, 2, 1.02],
      [N.F5, 1, 0.96],
      [N.G5, 2, 1.02],
      [N.E5, 1, 0.96],
      [N.C5, 2, 0.94],
      [N.G5, 1, 0.98],
      [N.G5, 2, 1.02],
      [N.B5, 1, 1.06],
      [N.D6, 2, 1.08],
      [N.B5, 1, 1.02],
      [N.A5, 4, 1.04],
      [null, 2],
    ],
    'reed',
    0.26,
    0.88,
  );
  // A'' (12-15): woodwind + warm reed cadence
  const castleEnd: MelodyEvent[] = [
    [N.F5, 2, 1.0],
    [N.A5, 1, 1.04],
    [N.C6, 2, 1.08],
    [N.A5, 1, 1.02],
    [N.B5, 2, 1.06],
    [N.G5, 1, 1.0],
    [N.D5, 2, 0.96],
    [N.G5, 1, 0.98],
    [N.E5, 2, 0.98],
    [N.G5, 1, 1.0],
    [N.C5, 2, 0.94],
    [N.E5, 1, 0.96],
    [N.D5, 4.5, 1.02],
    [null, 1.5],
  ];
  addMelody(notes, 72, castleEnd, 'woodwind', 0.3, 0.88);
  return notes;
}

// -----------------------------------------------------------------------------
// 11. Sugar Rush — "Candy Carousel Rag" (C major, 4/4, 16 bars, 118 BPM)
// -----------------------------------------------------------------------------
function sugarNotes(): Note[] {
  const notes: Note[] = [];
  const chords: readonly (readonly number[])[] = [
    // A (0-3): C | C | G7 | C
    [N.C4, N.E4, N.G4],
    [N.C4, N.E4, N.G4],
    [N.B3, N.D4, N.F4, N.G4],
    [N.C4, N.E4, N.G4],
    // A' (4-7): C | A7 | D7 | G7
    [N.C4, N.E4, N.G4],
    [N.Cs4, N.E4, N.G4],
    [N.C4, N.D4, N.Fs4, N.A4],
    [N.B3, N.D4, N.F4, N.G4],
    // B (8-11): F | F | C | A7
    [N.C4, N.F4, N.A4],
    [N.C4, N.F4, N.A4],
    [N.C4, N.E4, N.G4],
    [N.Cs4, N.E4, N.G4],
    // A'' (12-15): Dm7 | G7 | C | G7 turnaround
    [N.C4, N.D4, N.F4, N.A4],
    [N.B3, N.D4, N.F4, N.G4],
    [N.C4, N.E4, N.G4],
    [N.B3, N.D4, N.F4, N.G4],
  ];
  const roots = [
    N.C2,
    N.G2,
    N.G2,
    N.C2,
    N.C2,
    N.A2,
    N.D2,
    N.G2,
    N.F2,
    N.C2,
    N.C2,
    N.A2,
    N.D2,
    N.G2,
    N.C2,
    N.G2,
  ];
  // Classic playful stride ragtime accompaniment (oom-pah on pizzicato + marimba)
  for (let bar = 0; bar < 16; bar++) {
    const at = bar * 4;
    const r = roots[bar]!;
    const fifth = r + 7 > N.B2 ? r - 5 : r + 7;
    notes.push(
      { beat: at, beats: 0.65, midi: r, voice: 'pizzicato', level: 0.34 },
      { beat: at + 2, beats: 0.65, midi: fifth, voice: 'pizzicato', level: 0.3 },
    );
    addChord(notes, at + 1, 0.45, chords[bar]!, 'marimba', 0.1);
    addChord(notes, at + 3, 0.45, chords[bar]!, 'marimba', 0.095);
  }
  addPattern(notes, {
    bars: 16,
    beatsPerBar: 4,
    steps: 2,
    hits: 'X...X...',
    voice: 'kick',
    midi: 36,
    level: 0.3,
  });
  addPattern(notes, {
    bars: 16,
    beatsPerBar: 4,
    steps: 2,
    hits: '..x...x.',
    voice: 'snare',
    midi: 60,
    level: 0.16,
  });
  addPattern(notes, {
    bars: 16,
    beatsPerBar: 4,
    steps: 4,
    hits: 'x.x.x.x.x.x.x.x.',
    voice: 'hat',
    midi: 60,
    level: 0.055,
  });

  // Sweet, bouncy ragtime-toybox melody (marimba + celesta sparkle + soft warm square)
  const ragA: MelodyEvent[] = [
    // A (0-3)
    [N.E5, 0.5, 0.96],
    [N.G5, 0.5, 1.0],
    [N.A5, 0.5, 1.04],
    [N.G5, 1.0, 1.0],
    [N.E5, 0.5, 0.96],
    [N.C5, 1.0, 0.94],
    [N.D5, 0.5, 0.96],
    [N.E5, 0.5, 1.0],
    [N.G5, 1.5, 1.04],
    [N.E5, 0.5, 0.96],
    [null, 1.0],
    [N.F5, 0.5, 0.98],
    [N.A5, 0.5, 1.04],
    [N.G5, 0.5, 1.0],
    [N.F5, 1.0, 0.98],
    [N.D5, 0.5, 0.94],
    [N.B4, 1.0, 0.92],
    [N.C5, 2.0, 1.0],
    [null, 2.0],
    // A' (4-7)
    [N.E5, 0.5, 0.98],
    [N.G5, 0.5, 1.02],
    [N.A5, 0.5, 1.06],
    [N.C6, 1.0, 1.08],
    [N.A5, 0.5, 1.02],
    [N.G5, 1.0, 0.98],
    [N.A5, 0.5, 1.04],
    [N.G5, 0.5, 1.0],
    [N.E5, 1.5, 0.98],
    [N.Cs5, 0.5, 0.94],
    [null, 1.0],
    [N.D5, 0.5, 0.98],
    [N.Fs5, 0.5, 1.02],
    [N.A5, 1.0, 1.06],
    [N.C6, 1.0, 1.08],
    [N.A5, 1.0, 1.0],
    [N.G5, 2.0, 1.02],
    [null, 2.0],
  ];
  addMelody(notes, 0, ragA, 'marimba', 0.34, 0.84);
  addMelody(notes, 0, ragA, 'celesta', 0.16, 0.86);

  // B (8-11) & A'' (12-15)
  const ragB: MelodyEvent[] = [
    // B
    [N.A5, 0.5, 1.04],
    [N.C6, 0.5, 1.08],
    [N.A5, 0.5, 1.02],
    [N.F5, 1.0, 0.98],
    [N.A5, 0.5, 1.02],
    [N.C6, 1.0, 1.08],
    [N.D6, 0.5, 1.1],
    [N.C6, 0.5, 1.06],
    [N.A5, 1.5, 1.02],
    [N.F5, 0.5, 0.96],
    [null, 1.0],
    [N.G5, 0.5, 1.02],
    [N.A5, 0.5, 1.04],
    [N.G5, 0.5, 1.0],
    [N.E5, 1.0, 0.96],
    [N.G5, 0.5, 1.0],
    [N.C6, 1.0, 1.06],
    [N.A5, 1.5, 1.04],
    [N.G5, 0.5, 0.98],
    [N.E5, 1.0, 0.94],
    [null, 1.0],
    // A''
    [N.F5, 0.5, 1.0],
    [N.A5, 0.5, 1.04],
    [N.D6, 1.0, 1.08],
    [N.C6, 0.5, 1.04],
    [N.A5, 1.0, 1.0],
    [null, 0.5],
    [N.G5, 0.5, 1.02],
    [N.B5, 0.5, 1.06],
    [N.D6, 1.0, 1.08],
    [N.B5, 0.5, 1.02],
    [N.G5, 1.0, 0.98],
    [null, 0.5],
    [N.C6, 1.5, 1.08],
    [N.G5, 0.5, 1.0],
    [N.E5, 1.0, 0.96],
    [N.C5, 1.0, 0.94],
    [N.D5, 1.0, 0.94],
    [N.G5, 1.0, 0.98],
    [null, 2.0],
  ];
  addMelody(notes, 32, ragB, 'celesta', 0.28, 0.86);
  addMelody(notes, 32, ragB, 'square', 0.09, 0.8);
  return notes;
}

// -----------------------------------------------------------------------------
// 12. Frost Chimes — "Winter Pavilion" (F lydian, 4/4, 16 bars, 96 BPM)
// -----------------------------------------------------------------------------
function frostNotes(): Note[] {
  const notes: Note[] = [];
  const pads: readonly (readonly number[])[] = [
    // A (0-3): Fmaj7 | G/F | Fmaj7 | C/E
    [N.F3, N.A3, N.C4, N.E4],
    [N.F3, N.G3, N.B3, N.D4],
    [N.F3, N.A3, N.C4, N.E4],
    [N.E3, N.G3, N.C4, N.E4],
    // A' (4-7): Dm7 | G7 | Cmaj7 | C7
    [N.D3, N.F3, N.A3, N.C4],
    [N.G3, N.B3, N.D4, N.F4],
    [N.E3, N.G3, N.B3, N.C4],
    [N.E3, N.G3, N.Bb3, N.C4],
    // B (8-11): Bbmaj7 | C | Am7 | Dm7
    [N.F3, N.A3, N.Bb3, N.D4],
    [N.E3, N.G3, N.C4],
    [N.E3, N.A3, N.C4],
    [N.F3, N.A3, N.D4],
    // A'' (12-15): Gm7 | C7 | Fmaj7 | C/E
    [N.G3, N.Bb3, N.D4],
    [N.E3, N.G3, N.Bb3, N.C4],
    [N.F3, N.A3, N.C4, N.E4],
    [N.E3, N.G3, N.C4],
  ];
  const roots = [
    N.F2,
    N.F2,
    N.F2,
    N.E2,
    N.D2,
    N.G2,
    N.C2,
    N.C2,
    N.Bb2,
    N.C2,
    N.A2,
    N.D2,
    N.G2,
    N.C2,
    N.F2,
    N.C2,
  ];
  for (let bar = 0; bar < 16; bar++) {
    const at = bar * 4;
    addChord(notes, at, 3.85, pads[bar]!, 'strings', 0.11);
    notes.push({ beat: at, beats: 1.8, midi: roots[bar]!, voice: 'pizzicato', level: 0.24 });
    notes.push({
      beat: at + 2,
      beats: 1.5,
      midi: roots[bar]! + 7,
      voice: 'pizzicato',
      level: 0.18,
    });
    // Gentle crystalline snowfall roll
    addRoll(
      notes,
      at + 1,
      1.4,
      pads[bar]!.slice(1).map((m) => m + 24),
      'celesta',
      0.07,
      0.2,
    );
  }
  addPattern(notes, {
    bars: 16,
    beatsPerBar: 4,
    steps: 4,
    hits: '..x...x...x..x..',
    voice: 'hat',
    midi: 60,
    level: 0.04,
  });

  // A (0-3) & A' (4-7): sparkling celesta + warm bell winter lullaby
  const frostA: MelodyEvent[] = [
    // A
    [N.C6, 1.5, 1.02],
    [N.B5, 0.5, 0.98],
    [N.A5, 1.0, 0.96],
    [N.F5, 1.0, 0.92],
    [N.G5, 2.0, 1.0],
    [N.B5, 1.0, 1.04],
    [null, 1.0],
    [N.A5, 1.5, 1.02],
    [N.G5, 0.5, 0.96],
    [N.F5, 1.0, 0.94],
    [N.A5, 1.0, 0.98],
    [N.G5, 2.5, 1.0],
    [null, 1.5],
    // A'
    [N.F5, 1.0, 0.96],
    [N.A5, 1.0, 1.02],
    [N.C6, 1.5, 1.06],
    [N.A5, 0.5, 0.98],
    [N.B5, 1.5, 1.04],
    [N.G5, 0.5, 0.96],
    [N.D5, 1.5, 0.92],
    [null, 0.5],
    [N.E5, 1.0, 0.96],
    [N.G5, 1.0, 1.0],
    [N.C6, 1.5, 1.06],
    [N.B5, 0.5, 1.0],
    [N.G5, 2.0, 0.98],
    [null, 2.0],
  ];
  addMelody(notes, 0, frostA, 'celesta', 0.3, 0.92);
  addMelody(notes, 0, frostA, 'bell', 0.12, 0.92);

  // B (8-11): warm cozy woodwind melody over frost shimmer
  addMelody(
    notes,
    32,
    [
      [N.D6, 1.5, 1.06],
      [N.C6, 0.5, 1.02],
      [N.Bb5, 1.0, 0.98],
      [N.F5, 1.0, 0.94],
      [N.G5, 1.5, 1.0],
      [N.A5, 0.5, 1.02],
      [N.G5, 1.5, 0.98],
      [null, 0.5],
      [N.C6, 1.5, 1.06],
      [N.B5, 0.5, 1.0],
      [N.A5, 1.0, 0.98],
      [N.E5, 1.0, 0.94],
      [N.F5, 2.5, 1.0],
      [null, 1.5],
    ],
    'woodwind',
    0.26,
    0.94,
  );
  // A'' (12-15): crystalline resolution
  const frostEnd: MelodyEvent[] = [
    [N.Bb5, 1.0, 1.02],
    [N.A5, 1.0, 0.98],
    [N.G5, 1.0, 0.96],
    [N.D5, 1.0, 0.92],
    [N.E5, 1.5, 0.98],
    [N.G5, 0.5, 1.0],
    [N.Bb5, 1.5, 1.04],
    [null, 0.5],
    [N.A5, 1.5, 1.04],
    [N.G5, 0.5, 0.98],
    [N.F5, 2.0, 1.02],
    [N.G5, 1.5, 0.96],
    [N.E5, 1.0, 0.92],
    [null, 1.5],
  ];
  addMelody(notes, 48, frostEnd, 'celesta', 0.3, 0.92);
  addMelody(notes, 48, frostEnd, 'bell', 0.12, 0.92);
  return notes;
}

export const STYLE_LOOPS: Record<Exclude<RideMusicKey, 'organ' | 'upbeat'>, LoopSpec> = {
  waltz: {
    tempo: 136,
    beatsPerBar: 3,
    bars: 24,
    warmthHz: 4300,
    reverbMix: 0.21,
    reverbDecay: 0.52,
    notes: waltzNotes,
  },
  steel: {
    tempo: 108,
    beatsPerBar: 4,
    bars: 16,
    warmthHz: 5000,
    reverbMix: 0.16,
    reverbDecay: 0.45,
    notes: steelNotes,
  },
  manor: {
    tempo: 112,
    beatsPerBar: 3,
    bars: 24,
    warmthHz: 4000,
    reverbMix: 0.24,
    reverbDecay: 0.56,
    notes: manorNotes,
  },
  starfield: {
    tempo: 96,
    beatsPerBar: 4,
    bars: 16,
    warmthHz: 4800,
    reverbMix: 0.26,
    reverbDecay: 0.58,
    notes: starfieldNotes,
  },
  trail: {
    tempo: 120,
    beatsPerBar: 4,
    bars: 16,
    warmthHz: 4500,
    reverbMix: 0.15,
    reverbDecay: 0.42,
    notes: trailNotes,
  },
  lantern: {
    tempo: 96,
    beatsPerBar: 4,
    bars: 16,
    warmthHz: 4600,
    reverbMix: 0.22,
    reverbDecay: 0.54,
    notes: lanternNotes,
  },
  canopy: {
    tempo: 110,
    beatsPerBar: 4,
    bars: 16,
    warmthHz: 4500,
    reverbMix: 0.17,
    reverbDecay: 0.46,
    notes: canopyNotes,
  },
  neon: {
    tempo: 118,
    beatsPerBar: 4,
    bars: 16,
    warmthHz: 4600,
    reverbMix: 0.19,
    reverbDecay: 0.48,
    notes: neonNotes,
  },
  gravel: {
    tempo: 124,
    beatsPerBar: 4,
    bars: 16,
    warmthHz: 4200,
    reverbMix: 0.14,
    reverbDecay: 0.42,
    notes: gravelNotes,
  },
  castle: {
    tempo: 168,
    beatsPerBar: 6,
    bars: 16,
    warmthHz: 4400,
    reverbMix: 0.2,
    reverbDecay: 0.5,
    notes: castleNotes,
  },
  sugar: {
    tempo: 118,
    beatsPerBar: 4,
    bars: 16,
    warmthHz: 4800,
    reverbMix: 0.16,
    reverbDecay: 0.44,
    notes: sugarNotes,
  },
  frost: {
    tempo: 96,
    beatsPerBar: 4,
    bars: 16,
    warmthHz: 5100,
    reverbMix: 0.24,
    reverbDecay: 0.55,
    notes: frostNotes,
  },
};
