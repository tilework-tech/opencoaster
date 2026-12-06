import { describe, expect, it } from 'vitest';
import { ANIMAL_POSES, SPECIES_WITH_FEMALE_ART } from '../../../src/render/animal-art';
import type { AnimalPose } from '../../../src/render/animal-art';
import { rasterSculptedAnimal } from './animal-sculpt';
import { BIRD_SPECIES, buildBirdAnimal } from './animal-species-birds';
import type { BirdSpeciesKey } from './animal-species-birds';

const ALL_BIRDS: readonly BirdSpeciesKey[] = [
  'scarlet-macaw',
  'toco-toucan',
  'snowy-owl',
  'bald-eagle',
  'indian-peafowl',
  'crowned-crane',
];

function opaqueCount(rgba: Uint8Array): number {
  let count = 0;
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i]! > 0) count++;
  return count;
}

describe('6 sculpted 2x Retina exotic bird species (IDs 28–33)', () => {
  it('registers all 6 birds and marks Indian Peafowl as dimorphic in SPECIES_WITH_FEMALE_ART', () => {
    expect(BIRD_SPECIES.size).toBe(6);
    for (const key of ALL_BIRDS) expect(BIRD_SPECIES.has(key)).toBe(true);
    expect(SPECIES_WITH_FEMALE_ART.has('indian-peafowl')).toBe(true);
  });

  it('rasterizes crisp 2x RGBA sprites across every pose for all 6 birds', () => {
    const poses = Object.keys(ANIMAL_POSES) as AnimalPose[];
    for (const species of ALL_BIRDS) {
      for (const pose of poses) {
        const sprite = rasterSculptedAnimal(buildBirdAnimal(species, pose, 0, 'adult'), 0, 1);
        expect(sprite.rgba, `${species}/${pose} missing rgba`).toBeDefined();
        expect(sprite.pixelScale).toBe(2);
        expect(opaqueCount(sprite.rgba!), `${species}/${pose} too sparse`).toBeGreaterThan(220);
      }
    }
  });

  it('distinguishes spread-wing flight from folded-wing perched poses for flying species', () => {
    for (const flier of ['scarlet-macaw', 'toco-toucan', 'snowy-owl', 'bald-eagle'] as const) {
      const flying = rasterSculptedAnimal(buildBirdAnimal(flier, 'walk', 2, 'adult'), 0, 1);
      const perched = rasterSculptedAnimal(buildBirdAnimal(flier, 'idle', 0, 'adult'), 0, 1);
      // Outstretched wings in flight produce a distinctly wider bounding box than folded perched posture!
      expect(flying.width, `${flier} flying width vs perched`).toBeGreaterThan(perched.width);
    }
  });

  it('renders clearly distinct dimorphic Indian Peafowl male fanned display vs. female peahen art', () => {
    const malePlay = rasterSculptedAnimal(
      buildBirdAnimal('indian-peafowl', 'play', 2, 'adult'),
      0,
      1,
    );
    const femalePlay = rasterSculptedAnimal(
      buildBirdAnimal('indian-peafowl', 'play', 2, 'female'),
      0,
      1,
    );
    expect(opaqueCount(malePlay.rgba!)).toBeGreaterThan(opaqueCount(femalePlay.rgba!) * 1.4);
  });

  it('produces distinct animated frames across every pose, age, and direction (matching generate.test.ts)', () => {
    const poses = Object.entries(ANIMAL_POSES) as [AnimalPose, { frames: number }][];
    for (const species of ALL_BIRDS) {
      for (const [pose, { frames }] of poses) {
        for (const variant of ['adult', 'juvenile'] as const) {
          const scale = variant === 'juvenile' ? 0.67 : 1;
          for (const direction of [0, 1, 2, 3]) {
            const images = new Set<string>();
            for (let f = 0; f < frames; f++) {
              const sp = rasterSculptedAnimal(
                buildBirdAnimal(species, pose, f, variant),
                direction,
                scale,
              );
              images.add(
                `${sp.width}:${sp.height}:${sp.anchor.y}:${Buffer.from(sp.pixels).toString('base64')}`,
              );
            }
            expect(
              images.size,
              `${species}/${variant}/${pose}/dir-${direction}`,
            ).toBeGreaterThanOrEqual(pose === 'sleep' ? 2 : 3);
          }
        }
      }
    }
  }, 30_000);
});
