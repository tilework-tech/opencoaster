/** Transient cues for presentation. They are emitted after successful actions or track crossings. */
export type AudioEvent = { id: number } & (
  | { type: 'build' | 'place' | 'demolish' | 'register' }
  | {
      type:
        | 'scream'
        | 'cheer'
        | 'brake'
        | 'launch'
        | 'splash'
        | 'pop'
        | 'drown'
        | 'explosion'
        | 'predation'
        | 'whistle'
        | 'marineChorus'
        | 'applause';
      x: number;
      y: number;
      z: number;
      intensity?: number;
    }
);
