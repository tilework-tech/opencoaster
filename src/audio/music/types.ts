/** Instrument models the loop renderer in [synth.ts](../synth.ts) can play. */
export type Voice =
  | 'reed'
  | 'pad'
  | 'lead'
  | 'bass'
  | 'pluck'
  | 'kick'
  | 'hat'
  | 'bell'
  | 'steel'
  | 'snare'
  | 'tom'
  | 'square'
  | 'pulse'
  | 'calliope'
  | 'drive'
  | 'brass'
  | 'woodwind'
  | 'marimba'
  | 'celesta'
  | 'pizzicato'
  | 'organ'
  | 'strings';

export interface Note {
  beat: number;
  beats: number;
  midi: number;
  voice: Voice;
  level: number;
}

export interface LoopSpec {
  tempo: number;
  beatsPerBar: number;
  bars: number;
  /** Gentle master low-pass cutoff (Hz) that keeps loops warm and free of digital harshness. */
  warmthHz?: number;
  /** Subtle algorithmic room-reverb wet blend (0..0.35), wrapped seamlessly across the loop seam. */
  reverbMix?: number;
  /** Reverb feedback decay factor (0.2..0.7). */
  reverbDecay?: number;
  /** Notes for the whole loop, with `beat` counted from the loop start. */
  notes: () => Note[];
}
