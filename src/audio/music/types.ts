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
  | 'drive';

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
  /** Notes for the whole loop, with `beat` counted from the loop start. */
  notes: () => Note[];
}
