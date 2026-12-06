import {
  ANIMAL_PRESENTATION_BY_ID,
  ANIMAL_UPDATE_STRIDE,
  AnimalPoseState,
} from '../sim/zoo/animal-presentation';
import type { AnimalPresentation, AnimalSpriteKey } from '../sim/zoo/animal-presentation';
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
export type AnimalSpriteVariant = 'adult' | 'juvenile' | 'female';

/** Species that bake a dedicated sculpted adult female sprite sheet alongside adult (male) and juvenile. */
export const SPECIES_WITH_FEMALE_ART: ReadonlySet<AnimalSpriteKey> = new Set([
  'lion',
  'moose',
  'ostrich',
  'western-gorilla',
  'orca',
  'indian-peafowl',
]);

export function animalSpecies(packed: number): AnimalPresentation | undefined {
  return ANIMAL_PRESENTATION_BY_ID[packed >>> 16];
}

export function animalState(packed: number): number {
  return (packed >>> 8) & 0xff;
}

export function animalVariant(packed: number, spriteKey: AnimalSpriteKey): AnimalSpriteVariant {
  const bits = packed & 3;
  if (bits === 1) return 'juvenile';
  if (bits === 2 && SPECIES_WITH_FEMALE_ART.has(spriteKey)) return 'female';
  return 'adult';
}

export function animalSpriteKey(
  species: AnimalSpriteKey,
  pose: AnimalPose,
  variant: boolean | AnimalSpriteVariant,
  direction: number,
): string {
  const folder = typeof variant === 'boolean' ? (variant ? 'juvenile' : 'adult') : variant;
  return `animals/${species}/${folder}/${pose}/direction-${direction}`;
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
  const variant = animalVariant(packed, species.spriteKey);
  return `${animalSpriteKey(species.spriteKey, pose, variant, direction)}#${frame}`;
}
