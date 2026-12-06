import { ANIMAL_PRESENTATIONS } from '../../../src/sim/zoo/animal-presentation';
import type { AnimalSpriteKey } from '../../../src/sim/zoo/animal-presentation';
import {
  ANIMAL_POSES,
  animalSpriteKey,
  SPECIES_WITH_FEMALE_ART,
} from '../../../src/render/animal-art';
import type { AnimalPose, AnimalSpriteVariant } from '../../../src/render/animal-art';
import type { Mesh } from '../mesh';
import type { SpriteDef } from '../output';
import { rasterSculptedAnimal, sculptToPaletteMesh } from './animal-sculpt';
import type { SculptMesh } from './animal-sculpt';
import { buildUpgradedAnimal, UPGRADED_SPECIES } from './animal-species-part1';
import type { UpgradedSpeciesKey } from './animal-species-part1';
import { buildPart2Animal, PART2_UPGRADED_SPECIES } from './animal-species-part2';
import type { Part2SpeciesKey } from './animal-species-part2';
import { buildPart3Animal, PART3_UPGRADED_SPECIES } from './animal-species-part3';
import type { Part3SpeciesKey } from './animal-species-part3';
import { buildMarineAnimal, MARINE_SPECIES } from './animal-species-marine';
import type { MarineSpeciesKey } from './animal-species-marine';
import { buildMarinePhase1BAnimal, MARINE_PHASE1B_SPECIES } from './animal-species-marine-b';
import type { MarinePhase1BKey } from './animal-species-marine-b';
import { BIRD_SPECIES, buildBirdAnimal } from './animal-species-birds';
import type { BirdSpeciesKey } from './animal-species-birds';

const POSES = Object.entries(ANIMAL_POSES) as [AnimalPose, (typeof ANIMAL_POSES)[AnimalPose]][];

function buildSculptedAnimal(
  species: AnimalSpriteKey,
  pose: AnimalPose,
  frame: number,
  variant: AnimalSpriteVariant,
): SculptMesh {
  if (UPGRADED_SPECIES.has(species)) {
    return buildUpgradedAnimal(species as UpgradedSpeciesKey, pose, frame, variant);
  }
  if (PART2_UPGRADED_SPECIES.has(species)) {
    return buildPart2Animal(species as Part2SpeciesKey, pose, frame, variant);
  }
  if (PART3_UPGRADED_SPECIES.has(species)) {
    return buildPart3Animal(species as Part3SpeciesKey, pose, frame, variant);
  }
  if (MARINE_SPECIES.has(species)) {
    return buildMarineAnimal(species as MarineSpeciesKey, pose, frame, variant);
  }
  if (MARINE_PHASE1B_SPECIES.has(species)) {
    return buildMarinePhase1BAnimal(species as MarinePhase1BKey, pose, frame, variant);
  }
  if (BIRD_SPECIES.has(species)) {
    return buildBirdAnimal(species as BirdSpeciesKey, pose, frame, variant);
  }
  throw new Error(`No sculpted animal model registered for species "${species}"`);
}

/** Pure 3D mesh for a zoo animal species in physical tile units (facing +x, ground at z = 0). */
export function animalMesh(
  species: AnimalSpriteKey,
  pose: AnimalPose,
  frame: number,
  variant: AnimalSpriteVariant = 'adult',
): Mesh {
  return sculptToPaletteMesh(buildSculptedAnimal(species, pose, frame, variant));
}

export function animalSprites(): SpriteDef[] {
  const sprites: SpriteDef[] = [];
  for (const { spriteKey } of ANIMAL_PRESENTATIONS) {
    const variants: readonly AnimalSpriteVariant[] = SPECIES_WITH_FEMALE_ART.has(spriteKey)
      ? ['adult', 'juvenile', 'female']
      : ['adult', 'juvenile'];
    for (const [pose, { frames }] of POSES) {
      for (const variant of variants) {
        const scale = variant === 'juvenile' ? 0.67 : 1;
        const sculpted = Array.from({ length: frames }, (_, frame) =>
          buildSculptedAnimal(spriteKey, pose, frame, variant),
        );
        for (let direction = 0; direction < 4; direction++)
          sprites.push({
            key: animalSpriteKey(spriteKey, pose, variant, direction),
            frames: sculpted.map((mesh) => rasterSculptedAnimal(mesh, direction, scale)),
            footprint: { width: 1, height: 1 },
          });
      }
    }
  }
  return sprites;
}
