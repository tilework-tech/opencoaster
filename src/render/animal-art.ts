import { ANIMAL_PRESENTATIONS, AnimalPoseState } from '../sim/zoo/animal-presentation';
import type { AnimalSpriteKey } from '../sim/zoo/animal-presentation';
import { rotateDirection } from './projection';
import type { Rotation } from './projection';

export const ANIMAL_POSES = {
  walk: { frames: 4, ticksPerFrame: 6 },
  eat: { frames: 3, ticksPerFrame: 9 },
  sleep: { frames: 2, ticksPerFrame: 22 },
  play: { frames: 4, ticksPerFrame: 7 },
} as const;
export type AnimalPose = keyof typeof ANIMAL_POSES;

export function animalSpecies(packed: number): (typeof ANIMAL_PRESENTATIONS)[number] | undefined {
  return ANIMAL_PRESENTATIONS[packed >>> 16];
}

export function animalState(packed: number): number {
  return (packed >>> 8) & 0xff;
}

export function animalSpriteKey(
  species: AnimalSpriteKey,
  pose: AnimalPose,
  juvenile: boolean,
  direction: number,
): string {
  return `animals/${species}/${juvenile ? 'juvenile' : 'adult'}/${pose}/direction-${direction}`;
}

/** Selects the same native atlas frame for both backends and alpha-mask picking. */
export function animalSprite(packed: number, tick: number, rotation: Rotation): string | undefined {
  const species = animalSpecies(packed);
  if (!species) return undefined;
  const state = animalState(packed);
  const pose =
    state === AnimalPoseState.Eating
      ? 'eat'
      : state === AnimalPoseState.Sleeping
        ? 'sleep'
        : state === AnimalPoseState.Playing
          ? 'play'
          : 'walk';
  const { frames, ticksPerFrame } = ANIMAL_POSES[pose];
  const frame =
    pose === 'walk' && state !== AnimalPoseState.Walking
      ? 1
      : Math.floor(tick / ticksPerFrame) % frames;
  const direction = rotateDirection((packed >>> 2) & 3, rotation);
  return `${animalSpriteKey(species.spriteKey, pose, (packed & 3) === 1, direction)}#${frame}`;
}
