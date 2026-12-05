import { addChord, addMelody, addPattern, addRoll, N } from './compose';
import type { MelodyEvent } from './compose';
import type { LoopSpec, Note } from './types';

/**
 * Core flagship themes:
 * - `park`: Title & optional Park Background Theme (16 bars, 4/4, F major, nostalgic fairground bandstand)
 * - `organ`: Carousel Fairground Organ (32 bars, 3/4, G major waltz with C major Trio, warm calliope)
 * - `upbeat`: Midway / Boardwalk Groove (16 bars, 4/4, C major, relaxed melodic marimba & brass)
 */

// -----------------------------------------------------------------------------
// 1. Park / Title Theme — "Sunlit Midway Overture" (F major, 4/4, 16 bars, 104 BPM)
// -----------------------------------------------------------------------------
function parkNotes(): Note[] {
  const notes: Note[] = [];
  const chords: readonly (readonly number[])[] = [
    // A (bars 0-3): F -> Dm7 -> Bbmaj7 -> C7
    [N.F3, N.A3, N.C4],
    [N.D3, N.F3, N.A3, N.C4],
    [N.Bb2, N.D3, N.F3, N.A3],
    [N.C3, N.E3, N.G3, N.Bb3],
    // A' (bars 4-7): F -> Am7 -> Gm7 -> C7
    [N.F3, N.A3, N.C4],
    [N.A3, N.C4, N.E4],
    [N.G3, N.Bb3, N.D4],
    [N.C3, N.E3, N.G3, N.Bb3],
    // B (bars 8-11): Bbmaj7 -> C/Bb -> Am7 -> Dm7
    [N.Bb3, N.D4, N.F4],
    [N.Bb3, N.C4, N.E4, N.G4],
    [N.A3, N.C4, N.E4],
    [N.D3, N.F3, N.A3, N.C4],
    // A'' (bars 12-15): Gm7 -> C7 -> F -> C7 turnaround
    [N.G3, N.Bb3, N.D4],
    [N.C3, N.E3, N.G3, N.Bb3],
    [N.F3, N.A3, N.C4],
    [N.C3, N.E3, N.G3, N.Bb3],
  ];
  const bassRoots = [
    N.F2,
    N.D2,
    N.Bb2,
    N.C2,
    N.F2,
    N.A2,
    N.G2,
    N.C2,
    N.Bb2,
    N.Bb2,
    N.A2,
    N.D2,
    N.G2,
    N.C2,
    N.F2,
    N.C2,
  ];
  const bassFifths = [
    N.C3,
    N.A2,
    N.F2,
    N.G2,
    N.C3,
    N.E2,
    N.D3,
    N.G2,
    N.F2,
    N.G2,
    N.E2,
    N.A2,
    N.D3,
    N.G2,
    N.C3,
    N.G2,
  ];

  for (let bar = 0; bar < 16; bar++) {
    const at = bar * 4;
    const isBridge = bar >= 8 && bar < 12;
    const isFinale = bar >= 12;

    // Warm pizzicato walking/bouncing bass (classic park stroll pulse)
    notes.push({ beat: at, beats: 1.4, midi: bassRoots[bar]!, voice: 'pizzicato', level: 0.34 });
    notes.push({
      beat: at + 2,
      beats: 1.2,
      midi: bassFifths[bar]!,
      voice: 'pizzicato',
      level: 0.28,
    });
    if (bar === 3 || bar === 7 || bar === 11 || bar === 15) {
      // Gentle walking lead-in note on beat 3.5
      const pickup = bar === 11 ? N.A2 : bar === 15 ? N.E2 : N.E2;
      notes.push({ beat: at + 3.5, beats: 0.45, midi: pickup, voice: 'pizzicato', level: 0.22 });
    }

    // Soft pizzicato off-beat chord plucks in A sections, warm lush strings in B & A''
    if (!isBridge) {
      addChord(notes, at + 1, 0.55, chords[bar]!, 'pizzicato', 0.1);
      addChord(notes, at + 3, 0.55, chords[bar]!, 'pizzicato', 0.09);
    }
    if (isBridge || isFinale) {
      addChord(notes, at, 3.85, chords[bar]!, 'strings', isBridge ? 0.13 : 0.1);
    } else {
      addChord(notes, at, 3.7, chords[bar]!, 'strings', 0.075);
    }
  }

  // Light brushed stroll rhythm
  addPattern(notes, {
    bars: 16,
    beatsPerBar: 4,
    steps: 2,
    hits: 'X...x...',
    voice: 'kick',
    midi: 36,
    level: 0.24,
  });
  addPattern(notes, {
    bars: 16,
    beatsPerBar: 4,
    steps: 2,
    hits: '..x...x.',
    voice: 'hat',
    midi: 60,
    level: 0.06,
  });

  // Main Melody — Section A (bars 0-3, 16 beats): warm inviting woodwind lead
  const melA: MelodyEvent[] = [
    // Bar 0 (F): warm rising motif
    [N.C5, 1.0, 0.95],
    [N.F5, 1.5, 1.08],
    [N.G5, 0.5, 1.0],
    [N.A5, 1.0, 1.05],
    // Bar 1 (Dm7): lyrical descent + breath
    [N.G5, 1.0, 0.98],
    [N.F5, 1.0, 0.95],
    [N.D5, 1.25, 0.92],
    [null, 0.75],
    // Bar 2 (Bbmaj7): gentle nostalgic arch
    [N.D5, 0.75, 0.94],
    [N.F5, 0.75, 1.0],
    [N.A5, 1.5, 1.05],
    [N.G5, 1.0, 0.96],
    // Bar 3 (C7): poised half-cadence with breathing rest
    [N.E5, 2.0, 0.95],
    [N.C5, 1.0, 0.88],
    [null, 1.0],
  ];
  addMelody(notes, 0, melA, 'woodwind', 0.34, 0.9);

  // Soft celesta answer during A's rests
  addMelody(
    notes,
    7,
    [
      [N.G5, 0.5, 0.75],
      [N.A5, 0.5, 0.85],
    ],
    'celesta',
    0.16,
    0.9,
  );
  addMelody(
    notes,
    15,
    [
      [N.G5, 0.5, 0.78],
      [N.E5, 0.5, 0.72],
    ],
    'celesta',
    0.16,
    0.9,
  );

  // Section A' (bars 4-7, 16 beats): warm brass takes the answering phrase!
  const melA2: MelodyEvent[] = [
    // Bar 4 (F)
    [N.C5, 1.0, 0.96],
    [N.F5, 1.5, 1.08],
    [N.A5, 0.5, 1.04],
    [N.C6, 1.0, 1.1],
    // Bar 5 (Am7)
    [N.A5, 1.5, 1.02],
    [N.G5, 0.5, 0.95],
    [N.E5, 1.25, 0.92],
    [null, 0.75],
    // Bar 6 (Gm7)
    [N.G5, 1.0, 1.0],
    [N.F5, 1.0, 0.96],
    [N.D5, 1.0, 0.92],
    [N.F5, 1.0, 0.96],
    // Bar 7 (C7 -> resolves to B)
    [N.G5, 2.25, 1.0],
    [N.E5, 0.75, 0.9],
    [null, 1.0],
  ];
  addMelody(notes, 16, melA2, 'brass', 0.3, 0.9);

  // Gentle woodwind counter-harmony in A'
  const counterA2: MelodyEvent[] = [
    [null, 2.0],
    [N.A4, 1.0, 0.75],
    [N.C5, 1.0, 0.78],
    [N.C5, 2.0, 0.76],
    [N.G4, 1.25, 0.7],
    [null, 0.75],
    [N.Bb4, 2.0, 0.74],
    [N.A4, 1.0, 0.72],
    [N.Bb4, 1.0, 0.74],
    [N.C5, 2.25, 0.78],
    [null, 1.75],
  ];
  addMelody(notes, 16, counterA2, 'woodwind', 0.18, 0.92);

  // Section B (bars 8-11, 16 beats): soaring nostalgic bridge, woodwind + brass duet
  const melB: MelodyEvent[] = [
    // Bar 8 (Bbmaj7)
    [N.Bb5, 1.5, 1.06],
    [N.A5, 0.5, 0.98],
    [N.F5, 1.5, 0.96],
    [N.D5, 0.5, 0.9],
    // Bar 9 (C/Bb)
    [N.G5, 2.0, 1.04],
    [N.E5, 1.25, 0.95],
    [null, 0.75],
    // Bar 10 (Am7)
    [N.A5, 1.5, 1.05],
    [N.G5, 0.5, 0.98],
    [N.E5, 1.5, 0.95],
    [N.C5, 0.5, 0.9],
    // Bar 11 (Dm7)
    [N.F5, 2.0, 1.0],
    [N.D5, 1.0, 0.9],
    [null, 1.0],
  ];
  addMelody(notes, 32, melB, 'woodwind', 0.34, 0.92);

  // Warm French-horn brass counter-melody in B
  const counterB: MelodyEvent[] = [
    [N.D5, 2.0, 0.85],
    [N.C5, 1.0, 0.82],
    [N.Bb4, 1.0, 0.8],
    [N.E5, 2.0, 0.88],
    [N.C5, 1.25, 0.82],
    [null, 0.75],
    [N.C5, 2.0, 0.85],
    [N.B4, 1.0, 0.8],
    [N.A4, 1.0, 0.82],
    [N.A4, 2.0, 0.84],
    [N.F4, 1.0, 0.78],
    [null, 1.0],
  ];
  addMelody(notes, 32, counterB, 'brass', 0.22, 0.92);

  // Celesta shimmer on B downbeats
  addRoll(notes, 32, 1.8, [N.F5, N.A5, N.D6], 'celesta', 0.11, 0.06);
  addRoll(notes, 40, 1.8, [N.E5, N.A5, N.C6], 'celesta', 0.11, 0.06);

  // Section A'' (bars 12-15, 16 beats): warm cadence & graceful turnaround back to bar 0
  const melA3: MelodyEvent[] = [
    // Bar 12 (Gm7)
    [N.G5, 1.0, 1.02],
    [N.A5, 0.5, 1.04],
    [N.Bb5, 1.5, 1.08],
    [N.A5, 1.0, 1.0],
    // Bar 13 (C7)
    [N.G5, 1.5, 1.02],
    [N.E5, 0.5, 0.94],
    [N.C5, 1.25, 0.9],
    [N.D5, 0.75, 0.94],
    // Bar 14 (F — home resolution!)
    [N.F5, 2.5, 1.06],
    [N.A5, 1.0, 0.98],
    [N.G5, 0.5, 0.92],
    // Bar 15 (C7 — gentle turnaround with space)
    [N.E5, 1.5, 0.92],
    [N.D5, 0.5, 0.88],
    [N.C5, 1.0, 0.85],
    [null, 1.0],
  ];
  addMelody(notes, 48, melA3, 'woodwind', 0.34, 0.92);
  // Warm brass harmonic third below in bars 12-14
  const harmA3: MelodyEvent[] = [
    [N.D5, 1.0, 0.82],
    [N.F5, 0.5, 0.84],
    [N.G5, 1.5, 0.86],
    [N.F5, 1.0, 0.82],
    [N.E5, 1.5, 0.84],
    [N.C5, 0.5, 0.78],
    [N.Bb4, 2.0, 0.78],
    [N.A4, 2.5, 0.86],
    [N.C5, 1.5, 0.82],
    [N.Bb4, 2.0, 0.78],
    [N.G4, 1.0, 0.74],
    [null, 1.0],
  ];
  addMelody(notes, 48, harmA3, 'brass', 0.22, 0.9);
  addRoll(notes, 56, 2.0, [N.F5, N.A5, N.C6], 'celesta', 0.13, 0.05);

  return notes;
}

// -----------------------------------------------------------------------------
// 2. Carousel Organ — "Painted Ponies Waltz" (G major / C major Trio, 3/4, 32 bars, 144 BPM)
// -----------------------------------------------------------------------------
function organNotes(): Note[] {
  const notes: Note[] = [];
  const chords: readonly (readonly number[])[] = [
    // A (bars 0-7): G | G | D7 | D7 | C | Am | D7 | G
    [N.G3, N.B3, N.D4],
    [N.G3, N.B3, N.D4],
    [N.Fs3, N.A3, N.C4, N.D4],
    [N.Fs3, N.A3, N.C4, N.D4],
    [N.G3, N.C4, N.E4],
    [N.A3, N.C4, N.E4],
    [N.Fs3, N.A3, N.C4],
    [N.G3, N.B3, N.D4],
    // A' (bars 8-15): G | Em | Am | D7 | G | C | D7 | G
    [N.G3, N.B3, N.D4],
    [N.G3, N.B3, N.E4],
    [N.A3, N.C4, N.E4],
    [N.Fs3, N.A3, N.C4],
    [N.G3, N.B3, N.D4],
    [N.G3, N.C4, N.E4],
    [N.Fs3, N.A3, N.C4],
    [N.G3, N.B3, N.D4],
    // B Trio in C major (bars 16-23): C | C | G7 | G7 | F | Dm | G7 | D7(pivot)
    [N.G3, N.C4, N.E4],
    [N.G3, N.C4, N.E4],
    [N.F3, N.G3, N.B3, N.D4],
    [N.F3, N.G3, N.B3, N.D4],
    [N.A3, N.C4, N.F4],
    [N.A3, N.D4, N.F4],
    [N.G3, N.B3, N.D4, N.F4],
    [N.Fs3, N.A3, N.C4, N.D4],
    // A'' Return (bars 24-31): G | G | C | Am | G/D | D7 | G | D7 turnaround
    [N.G3, N.B3, N.D4],
    [N.G3, N.B3, N.D4],
    [N.G3, N.C4, N.E4],
    [N.A3, N.C4, N.E4],
    [N.G3, N.B3, N.D4],
    [N.Fs3, N.A3, N.C4],
    [N.G3, N.B3, N.D4],
    [N.Fs3, N.A3, N.C4],
  ];
  const roots = [
    N.G2,
    N.D2,
    N.D2,
    N.A2,
    N.C2,
    N.A2,
    N.D2,
    N.G2,
    N.G2,
    N.E2,
    N.A2,
    N.D2,
    N.G2,
    N.C2,
    N.D2,
    N.G2,
    N.C2,
    N.G2,
    N.G2,
    N.D2,
    N.F2,
    N.D2,
    N.G2,
    N.D2,
    N.G2,
    N.D2,
    N.C2,
    N.A2,
    N.D2,
    N.D2,
    N.G2,
    N.D2,
  ];

  // Classic gentle 3/4 carousel oom-pah-pah accompaniment (beat 3 softer for natural lilt!)
  for (let bar = 0; bar < 32; bar++) {
    const at = bar * 3;
    notes.push({ beat: at, beats: 1.05, midi: roots[bar]!, voice: 'bass', level: 0.34 });
    addChord(notes, at + 1, 0.72, chords[bar]!, 'organ', 0.11);
    addChord(notes, at + 2, 0.65, chords[bar]!, 'organ', 0.085);
    // Delicate celesta bell on 8-bar section downbeats
    if (bar % 8 === 0) {
      notes.push({
        beat: at,
        beats: 2.2,
        midi: bar === 16 ? N.C6 : N.G5,
        voice: 'celesta',
        level: 0.11,
      });
    }
  }

  // Section A (bars 0-7, 24 beats): lilting warm calliope waltz melody
  const melA: MelodyEvent[] = [
    [N.D5, 1.5, 0.96],
    [N.B4, 0.5, 0.9],
    [N.G4, 1.0, 0.92], // bar 0 (G)
    [N.B4, 1.0, 0.95],
    [N.D5, 1.0, 1.0],
    [N.G5, 1.0, 1.06], // bar 1 (G)
    [N.Fs5, 2.0, 1.02],
    [N.E5, 1.0, 0.95], // bar 2 (D7)
    [N.D5, 2.0, 0.94],
    [null, 1.0], // bar 3 (D7 — breath!)
    [N.E5, 1.5, 1.0],
    [N.G5, 0.5, 1.04],
    [N.E5, 1.0, 0.98], // bar 4 (C)
    [N.C5, 1.5, 0.96],
    [N.E5, 0.5, 0.94],
    [N.C5, 1.0, 0.92], // bar 5 (Am)
    [N.A4, 1.0, 0.92],
    [N.D5, 1.0, 0.98],
    [N.C5, 1.0, 0.94], // bar 6 (D7)
    [N.B4, 2.0, 0.96],
    [null, 1.0], // bar 7 (G — breath!)
  ];
  addMelody(notes, 0, melA, 'calliope', 0.3, 0.9);

  // Section A' (bars 8-15, 24 beats): playful soaring answer
  const melA2: MelodyEvent[] = [
    [N.D5, 1.0, 0.98],
    [N.G5, 1.0, 1.04],
    [N.A5, 1.0, 1.08], // bar 8 (G)
    [N.G5, 1.5, 1.02],
    [N.E5, 0.5, 0.96],
    [N.B4, 1.0, 0.92], // bar 9 (Em)
    [N.C5, 1.0, 0.96],
    [N.E5, 1.0, 1.0],
    [N.G5, 1.0, 1.04], // bar 10 (Am)
    [N.Fs5, 2.0, 1.0],
    [null, 1.0], // bar 11 (D7 — breath!)
    [N.G5, 1.0, 1.04],
    [N.D5, 1.0, 0.98],
    [N.B4, 1.0, 0.94], // bar 12 (G)
    [N.C5, 1.5, 0.98],
    [N.D5, 0.5, 0.96],
    [N.E5, 1.0, 1.0], // bar 13 (C)
    [N.D5, 1.5, 0.98],
    [N.C5, 0.5, 0.94],
    [N.A4, 1.0, 0.9], // bar 14 (D7)
    [N.G4, 2.0, 0.96],
    [null, 1.0], // bar 15 (G — breath!)
  ];
  addMelody(notes, 24, melA2, 'calliope', 0.3, 0.9);

  // Section B — Warm Trio in C major (bars 16-23, 24 beats): gentle lyrical singing phrase
  const melB: MelodyEvent[] = [
    [N.E5, 2.0, 1.0],
    [N.G5, 1.0, 1.04], // bar 16 (C)
    [N.E5, 1.5, 0.98],
    [N.D5, 0.5, 0.94],
    [N.C5, 1.0, 0.92], // bar 17 (C)
    [N.D5, 2.0, 0.98],
    [N.F5, 1.0, 1.02], // bar 18 (G7)
    [N.D5, 2.0, 0.94],
    [null, 1.0], // bar 19 (G7 — breath!)
    [N.C5, 1.0, 0.96],
    [N.F5, 1.0, 1.04],
    [N.A5, 1.0, 1.06], // bar 20 (F)
    [N.G5, 1.5, 1.02],
    [N.F5, 0.5, 0.98],
    [N.D5, 1.0, 0.94], // bar 21 (Dm)
    [N.B4, 1.0, 0.94],
    [N.D5, 1.0, 0.98],
    [N.G5, 1.0, 1.02], // bar 22 (G7)
    [N.Fs5, 2.0, 0.98],
    [null, 1.0], // bar 23 (D7 pivot back to G!)
  ];
  addMelody(notes, 48, melB, 'calliope', 0.28, 0.92);

  // Warm woodwind duet counter-line in B Trio
  const counterB: MelodyEvent[] = [
    [N.C5, 2.0, 0.8],
    [N.E5, 1.0, 0.84],
    [N.C5, 2.0, 0.8],
    [N.G4, 1.0, 0.76],
    [N.B4, 2.0, 0.8],
    [N.D5, 1.0, 0.84],
    [N.B4, 2.0, 0.78],
    [null, 1.0],
    [N.A4, 2.0, 0.82],
    [N.C5, 1.0, 0.86],
    [N.D5, 2.0, 0.84],
    [N.A4, 1.0, 0.78],
    [N.G4, 1.0, 0.78],
    [N.B4, 1.0, 0.82],
    [N.D5, 1.0, 0.84],
    [N.C5, 2.0, 0.82],
    [null, 1.0],
  ];
  addMelody(notes, 48, counterB, 'woodwind', 0.19, 0.92);

  // Section A'' (bars 24-31, 24 beats): joyful return & seamless turnaround to bar 0
  const melA3: MelodyEvent[] = [
    [N.D5, 1.5, 0.98],
    [N.B4, 0.5, 0.92],
    [N.G4, 1.0, 0.94], // bar 24 (G)
    [N.B4, 1.0, 0.96],
    [N.D5, 1.0, 1.02],
    [N.G5, 1.0, 1.08], // bar 25 (G)
    [N.E5, 1.5, 1.04],
    [N.G5, 0.5, 1.06],
    [N.E5, 1.0, 1.0], // bar 26 (C)
    [N.C5, 2.0, 0.96],
    [null, 1.0], // bar 27 (Am — breath!)
    [N.B4, 1.0, 0.96],
    [N.D5, 1.0, 1.0],
    [N.G5, 1.0, 1.05], // bar 28 (G/D)
    [N.Fs5, 1.5, 1.02],
    [N.E5, 0.5, 0.96],
    [N.D5, 1.0, 0.94], // bar 29 (D7)
    [N.G5, 2.25, 1.04],
    [null, 0.75], // bar 30 (G — warm home resolution!)
    [N.D5, 1.0, 0.88],
    [N.C5, 1.0, 0.86],
    [N.A4, 0.75, 0.84],
    [null, 0.25], // bar 31 (D7 — gentle turnaround)
  ];
  addMelody(notes, 72, melA3, 'calliope', 0.3, 0.9);
  // Subtle woodwind sparkle doubling the reprise cadence
  addMelody(
    notes,
    84,
    [
      [N.G4, 1.0, 0.75],
      [N.B4, 1.0, 0.78],
      [N.D5, 1.0, 0.82],
      [N.C5, 2.0, 0.8],
      [N.A4, 1.0, 0.76],
      [N.B4, 2.25, 0.82],
      [null, 3.75],
    ],
    'woodwind',
    0.16,
    0.9,
  );

  return notes;
}

// -----------------------------------------------------------------------------
// 3. Upbeat / Midway — "Boardwalk Breeze" (C major, 4/4, 16 bars, 114 BPM)
// -----------------------------------------------------------------------------
function upbeatNotes(): Note[] {
  const notes: Note[] = [];
  const chords: readonly (readonly number[])[] = [
    // A (bars 0-3): C | G/B | Am7 | Fmaj7
    [N.C4, N.E4, N.G4],
    [N.B3, N.D4, N.G4],
    [N.A3, N.C4, N.E4, N.G4],
    [N.A3, N.C4, N.F4],
    // A' (bars 4-7): C | Em7 | Fmaj7 | G7
    [N.C4, N.E4, N.G4],
    [N.B3, N.E4, N.G4],
    [N.A3, N.C4, N.F4],
    [N.B3, N.D4, N.F4, N.G4],
    // B (bars 8-11): Fmaj7 | G6 | Em7 | Am7
    [N.A3, N.C4, N.F4],
    [N.B3, N.D4, N.E4, N.G4],
    [N.B3, N.E4, N.G4],
    [N.A3, N.C4, N.E4, N.G4],
    // A'' (bars 12-15): Dm7 | G7 | C | Dm7 -> G7
    [N.A3, N.C4, N.D4, N.F4],
    [N.B3, N.D4, N.F4, N.G4],
    [N.C4, N.E4, N.G4],
    [N.B3, N.D4, N.F4, N.G4],
  ];
  const roots = [
    N.C2,
    N.B2,
    N.A2,
    N.F2,
    N.C2,
    N.E2,
    N.F2,
    N.G2,
    N.F2,
    N.G2,
    N.E2,
    N.A2,
    N.D2,
    N.G2,
    N.C2,
    N.G2,
  ];

  for (let bar = 0; bar < 16; bar++) {
    const at = bar * 4;
    const root = roots[bar]!;
    const fifth = root + 7 > N.B2 ? root - 5 : root + 7;
    // Relaxed, bouncy boardwalk bassline
    notes.push({ beat: at, beats: 0.85, midi: root, voice: 'bass', level: 0.34 });
    notes.push({ beat: at + 1.5, beats: 0.5, midi: fifth, voice: 'bass', level: 0.24 });
    notes.push({ beat: at + 2.0, beats: 0.85, midi: root + 12, voice: 'bass', level: 0.26 });
    notes.push({ beat: at + 3.0, beats: 0.6, midi: fifth, voice: 'bass', level: 0.25 });

    // Acoustic guitar/ukulele upbeat chord strums
    addChord(notes, at + 0.5, 0.35, chords[bar]!, 'pluck', 0.11);
    addChord(notes, at + 1.5, 0.4, chords[bar]!, 'pluck', 0.12);
    addChord(notes, at + 2.5, 0.35, chords[bar]!, 'pluck', 0.11);
    addChord(notes, at + 3.5, 0.35, chords[bar]!, 'pluck', 0.1);

    // Warm brass/pad cushion in B section
    if (bar >= 8 && bar < 14) {
      addChord(notes, at, 3.6, chords[bar]!, 'pad', 0.085);
    }
  }

  // Relaxed sunny pop-groove drums (never harsh hammering!)
  addPattern(notes, {
    bars: 16,
    beatsPerBar: 4,
    steps: 4,
    hits: ['X.....x.X.......', 'X.....x.X..x....'],
    voice: 'kick',
    midi: 36,
    level: 0.42,
  });
  addPattern(notes, {
    bars: 16,
    beatsPerBar: 4,
    steps: 4,
    hits: '....X.......X...',
    voice: 'snare',
    midi: 60,
    level: 0.22,
  });
  addPattern(notes, {
    bars: 16,
    beatsPerBar: 4,
    steps: 4,
    hits: 'x.x.X.x.x.x.X.x.',
    voice: 'hat',
    midi: 60,
    level: 0.075,
  });

  // Main Melody — A (bars 0-3): warm marimba + mellow lead hook with space
  const melA: MelodyEvent[] = [
    // Bar 0 (C)
    [N.E5, 0.5, 0.96],
    [N.G5, 0.5, 1.0],
    [N.C6, 1.0, 1.06],
    [N.A5, 0.5, 0.98],
    [N.G5, 1.0, 0.96],
    [null, 0.5],
    // Bar 1 (G/B)
    [N.D5, 0.5, 0.94],
    [N.G5, 1.0, 1.0],
    [N.A5, 0.5, 1.02],
    [N.G5, 1.5, 0.96],
    [null, 0.5],
    // Bar 2 (Am7)
    [N.E5, 0.5, 0.96],
    [N.G5, 0.5, 1.0],
    [N.A5, 1.0, 1.04],
    [N.G5, 0.5, 0.96],
    [N.E5, 0.5, 0.94],
    [N.D5, 1.0, 0.92],
    // Bar 3 (Fmaj7)
    [N.C5, 1.5, 0.98],
    [N.A4, 1.0, 0.9],
    [null, 1.5],
  ];
  addMelody(notes, 0, melA, 'marimba', 0.34, 0.85);
  addMelody(notes, 0, melA, 'lead', 0.14, 0.85);

  // Section A' (bars 4-7)
  const melA2: MelodyEvent[] = [
    // Bar 4 (C)
    [N.E5, 0.5, 0.98],
    [N.G5, 0.5, 1.02],
    [N.C6, 1.0, 1.08],
    [N.D6, 0.5, 1.06],
    [N.C6, 1.0, 1.02],
    [null, 0.5],
    // Bar 5 (Em7)
    [N.B5, 1.0, 1.02],
    [N.G5, 1.0, 0.96],
    [N.E5, 1.25, 0.92],
    [null, 0.75],
    // Bar 6 (Fmaj7)
    [N.A5, 0.5, 1.0],
    [N.G5, 0.5, 0.98],
    [N.F5, 1.0, 0.96],
    [N.E5, 0.5, 0.94],
    [N.F5, 0.5, 0.96],
    [N.A5, 1.0, 1.02],
    // Bar 7 (G7)
    [N.G5, 2.0, 1.02],
    [null, 2.0],
  ];
  addMelody(notes, 16, melA2, 'marimba', 0.34, 0.85);
  addMelody(notes, 16, melA2, 'lead', 0.15, 0.85);

  // Playful celesta fill during bar 7 rest
  addMelody(
    notes,
    30,
    [
      [N.G5, 0.5, 0.8],
      [N.A5, 0.5, 0.88],
      [N.B5, 0.5, 0.92],
      [N.C6, 0.5, 0.95],
    ],
    'celesta',
    0.16,
    0.85,
  );

  // Section B (bars 8-11): cheerful brass + lead boardwalk chorus
  const melB: MelodyEvent[] = [
    // Bar 8 (Fmaj7)
    [N.A5, 1.0, 1.04],
    [N.A5, 0.5, 0.98],
    [N.C6, 1.5, 1.08],
    [N.A5, 1.0, 0.98],
    // Bar 9 (G6)
    [N.B5, 1.0, 1.04],
    [N.G5, 1.5, 0.98],
    [N.E5, 0.75, 0.92],
    [null, 0.75],
    // Bar 10 (Em7)
    [N.G5, 1.0, 1.0],
    [N.G5, 0.5, 0.96],
    [N.B5, 1.5, 1.04],
    [N.G5, 1.0, 0.96],
    // Bar 11 (Am7)
    [N.A5, 1.5, 1.04],
    [N.E5, 1.0, 0.94],
    [null, 1.5],
  ];
  addMelody(notes, 32, melB, 'lead', 0.3, 0.88);
  // Warm brass harmonic accents in B
  addMelody(
    notes,
    32,
    [
      [N.F5, 1.0, 0.86],
      [null, 0.5],
      [N.A5, 1.5, 0.9],
      [null, 1.0],
      [N.G5, 1.0, 0.86],
      [N.D5, 1.5, 0.82],
      [null, 1.5],
      [N.E5, 1.0, 0.84],
      [null, 0.5],
      [N.G5, 1.5, 0.88],
      [null, 1.0],
      [N.E5, 1.5, 0.86],
      [N.C5, 1.0, 0.8],
      [null, 1.5],
    ],
    'brass',
    0.22,
    0.85,
  );

  // Section A'' (bars 12-15): joyful resolution & clean ii-V turnaround
  const melA3: MelodyEvent[] = [
    // Bar 12 (Dm7)
    [N.F5, 0.5, 0.98],
    [N.A5, 0.5, 1.02],
    [N.C6, 1.0, 1.06],
    [N.A5, 0.5, 1.0],
    [N.F5, 1.0, 0.96],
    [null, 0.5],
    // Bar 13 (G7)
    [N.G5, 0.5, 1.0],
    [N.A5, 0.5, 1.04],
    [N.B5, 1.0, 1.06],
    [N.A5, 0.5, 1.0],
    [N.G5, 1.0, 0.96],
    [null, 0.5],
    // Bar 14 (C — home!)
    [N.E5, 0.5, 0.98],
    [N.G5, 0.5, 1.02],
    [N.C6, 2.0, 1.08],
    [N.G5, 1.0, 0.94],
    // Bar 15 (G7 — breathing turnaround)
    [N.E5, 1.0, 0.92],
    [N.D5, 1.5, 0.9],
    [null, 1.5],
  ];
  addMelody(notes, 48, melA3, 'marimba', 0.34, 0.86);
  addMelody(notes, 48, melA3, 'lead', 0.14, 0.86);

  return notes;
}

export const CORE_LOOPS: Record<'park' | 'organ' | 'upbeat', LoopSpec> = {
  park: {
    tempo: 104,
    beatsPerBar: 4,
    bars: 16,
    warmthHz: 4400,
    reverbMix: 0.2,
    reverbDecay: 0.5,
    notes: parkNotes,
  },
  organ: {
    tempo: 144,
    beatsPerBar: 3,
    bars: 32,
    warmthHz: 4100,
    reverbMix: 0.19,
    reverbDecay: 0.48,
    notes: organNotes,
  },
  upbeat: {
    tempo: 114,
    beatsPerBar: 4,
    bars: 16,
    warmthHz: 4700,
    reverbMix: 0.15,
    reverbDecay: 0.44,
    notes: upbeatNotes,
  },
};
