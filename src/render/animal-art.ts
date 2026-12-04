import {
  ANIMAL_PRESENTATIONS,
  ANIMAL_UPDATE_STRIDE,
  AnimalPoseState,
} from '../sim/zoo/animal-presentation';
import type { AnimalSpriteKey } from '../sim/zoo/animal-presentation';
import { rotateDirection } from './projection';
import type { Rotation } from './projection';

export const ANIMAL_POSES = {
  idle: { frames: 6, ticksPerFrame: 11 },
  walk: { frames: 8, ticksPerFrame: 3 },
  eat: { frames: 6 },
  sleep: { frames: 4 },
  stalk: { frames: 8, ticksPerFrame: 2 },
  play: { frames: 8, ticksPerFrame: 5 },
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

const POSE_FOR_STATE: Readonly<Partial<Record<number, AnimalPose>>> = {
  [AnimalPoseState.Idle]: 'idle',
  [AnimalPoseState.Walking]: 'walk',
  [AnimalPoseState.Eating]: 'eat',
  [AnimalPoseState.Sleeping]: 'sleep',
  [AnimalPoseState.Stalking]: 'stalk',
  [AnimalPoseState.Playing]: 'play',
};

/** Selects the same native atlas frame for both backends and alpha-mask picking. */
export function animalSprite(
  packed: number,
  tick: number,
  rotation: Rotation,
  animalId: number,
): string | undefined {
  const species = animalSpecies(packed);
  if (!species) return undefined;
  const pose = POSE_FOR_STATE[animalState(packed)] ?? 'idle';
  const animation = ANIMAL_POSES[pose];
  // Each short action lasts one behavior update. The published tick follows the update tick.
  const age = (tick + animalId + ANIMAL_UPDATE_STRIDE - 1) % ANIMAL_UPDATE_STRIDE;
  // Stable phases keep looping motion independent of the animal's row in the snapshot.
  const frame =
    'ticksPerFrame' in animation
      ? Math.floor((tick + animalId * 13) / animation.ticksPerFrame) % animation.frames
      : Math.floor((age * animation.frames) / ANIMAL_UPDATE_STRIDE);
  const direction = rotateDirection((packed >>> 2) & 3, rotation);
  return `${animalSpriteKey(species.spriteKey, pose, (packed & 3) === 1, direction)}#${frame}`;
}
