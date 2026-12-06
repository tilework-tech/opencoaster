import { describe, expect, it } from 'vitest';
import { ANIMAL_POSES, SPECIES_WITH_FEMALE_ART } from '../../../src/render/animal-art';
import { TRANSPARENT } from '../raster';
import { alignFrames, toRgba } from '../output';
import { rasterSculptedAnimal } from './animal-sculpt';
import { buildUpgradedAnimal, UPGRADED_SPECIES } from './animal-species-part1';
import type { UpgradedSpeciesKey } from './animal-species-part1';

describe('sculpted animal models (Part 1: Lion, Zebra, Elephant, Giraffe, Bison, Moose)', () => {
  const speciesList = [...UPGRADED_SPECIES] as UpgradedSpeciesKey[];

  it('produces smooth 24-bit RGBA buffers, matching coverage, and distinct dimorphic silhouettes', () => {
    for (const species of speciesList) {
      const adult = rasterSculptedAnimal(buildUpgradedAnimal(species, 'idle', 0, 'adult'), 0, 1);
      const juvenile = rasterSculptedAnimal(
        buildUpgradedAnimal(species, 'idle', 0, 'juvenile'),
        0,
        0.67,
      );
      expect(adult.rgba?.length, species).toBe(adult.width * adult.height * 4);
      expect(adult.heights?.length, species).toBe(adult.pixels.length);

      // Every opaque pixel has valid RGBA alpha=255 and finite height; transparent has alpha=0 and NaN height.
      let opaque = 0;
      const uniqueRgb = new Set<number>();
      for (let i = 0; i < adult.pixels.length; i++) {
        const isOpaque = adult.pixels[i] !== TRANSPARENT;
        expect(Number.isFinite(adult.heights![i]), `${species} height[${i}]`).toBe(isOpaque);
        expect(adult.rgba![i * 4 + 3], `${species} alpha[${i}]`).toBe(isOpaque ? 255 : 0);
        if (isOpaque) {
          opaque++;
          uniqueRgb.add(
            (adult.rgba![i * 4]! << 16) | (adult.rgba![i * 4 + 1]! << 8) | adult.rgba![i * 4 + 2]!,
          );
        }
      }
      expect(opaque, species).toBeGreaterThan(200);
      // Smooth 24-bit warm-sun/cool-shadow shading produces rich tonal gradients (>60 unique colours per sprite)
      expect(uniqueRgb.size, `${species} tonal richness`).toBeGreaterThan(60);

      // Juvenile top height is strictly shorter than adult
      const maxH = (heights: Float32Array) =>
        heights.reduce((m, v) => (Number.isFinite(v) ? Math.max(m, v) : m), 0);
      expect(maxH(juvenile.heights!), `${species} juvenile height`).toBeLessThan(
        maxH(adult.heights!),
      );

      // alignFrames preserves full RGBA buffer cleanly
      const aligned = alignFrames([adult, juvenile]);
      expect(aligned[0]!.rgba).toBeDefined();
      expect(toRgba(aligned[0]!).length).toBe(aligned[0]!.width * aligned[0]!.height * 4);
    }
  });

  it('produces visually distinct male vs female silhouettes for Lion and Moose', () => {
    for (const species of SPECIES_WITH_FEMALE_ART) {
      if (!UPGRADED_SPECIES.has(species)) continue;
      const key = species as UpgradedSpeciesKey;
      const male = rasterSculptedAnimal(buildUpgradedAnimal(key, 'idle', 0, 'adult'), 0, 1);
      const female = rasterSculptedAnimal(buildUpgradedAnimal(key, 'idle', 0, 'female'), 0, 1);
      // Male Lion (mane) and Bull Moose (palmate antlers) cover substantially more pixels than Female
      const countOpaque = (p: Uint8Array) => p.reduce((n, v) => n + Number(v !== TRANSPARENT), 0);
      expect(countOpaque(male.pixels), `${key} male vs female`).toBeGreaterThan(
        countOpaque(female.pixels) * 1.05,
      );
      expect(Buffer.from(male.rgba!).equals(Buffer.from(female.rgba!))).toBe(false);
    }
  });

  it('animates all 6 Zoo poses (idle, walk, eat, sleep, stalk, play) cleanly', () => {
    for (const pose of Object.keys(ANIMAL_POSES) as (keyof typeof ANIMAL_POSES)[]) {
      const f0 = rasterSculptedAnimal(buildUpgradedAnimal('lion', pose, 0, 'adult'), 0, 1);
      const fMid = rasterSculptedAnimal(
        buildUpgradedAnimal('lion', pose, Math.floor(ANIMAL_POSES[pose].frames / 2), 'adult'),
        0,
        1,
      );
      expect(Buffer.from(f0.rgba!).equals(Buffer.from(fMid.rgba!)), `lion ${pose}`).toBe(false);
    }
  });
});
