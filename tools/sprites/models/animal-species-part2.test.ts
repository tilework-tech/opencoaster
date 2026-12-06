import { describe, expect, it } from 'vitest';
import { ANIMAL_POSES, SPECIES_WITH_FEMALE_ART } from '../../../src/render/animal-art';
import { TRANSPARENT } from '../raster';
import { alignFrames, toRgba } from '../output';
import { rasterSculptedAnimal } from './animal-sculpt';
import { buildPart2Animal, PART2_UPGRADED_SPECIES } from './animal-species-part2';
import type { Part2SpeciesKey } from './animal-species-part2';

describe('sculpted animal models (Part 2: Brown Bear, Gray Wolf, Red Fox, Snow Leopard, Ostrich, Penguin)', () => {
  const speciesList = [...PART2_UPGRADED_SPECIES] as Part2SpeciesKey[];

  it('produces smooth 24-bit RGBA buffers, matching coverage, and distinct juvenile silhouettes', () => {
    for (const species of speciesList) {
      const adult = rasterSculptedAnimal(buildPart2Animal(species, 'idle', 0, 'adult'), 0, 1);
      const juvenile = rasterSculptedAnimal(
        buildPart2Animal(species, 'idle', 0, 'juvenile'),
        0,
        0.67,
      );
      expect(adult.rgba?.length, species).toBe(adult.width * adult.height * 4);
      expect(adult.heights?.length, species).toBe(adult.pixels.length);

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
      expect(uniqueRgb.size, `${species} tonal richness`).toBeGreaterThan(60);

      const maxH = (heights: Float32Array) =>
        heights.reduce((m, v) => (Number.isFinite(v) ? Math.max(m, v) : m), 0);
      expect(maxH(juvenile.heights!), `${species} juvenile height`).toBeLessThan(
        maxH(adult.heights!),
      );

      const aligned = alignFrames([adult, juvenile]);
      expect(aligned[0]!.rgba).toBeDefined();
      expect(toRgba(aligned[0]!).length).toBe(aligned[0]!.width * aligned[0]!.height * 4);
    }
  });

  it('produces visually distinct dimorphic Male vs Female Ostrich plumage', () => {
    expect(SPECIES_WITH_FEMALE_ART.has('ostrich')).toBe(true);
    const male = rasterSculptedAnimal(buildPart2Animal('ostrich', 'idle', 0, 'adult'), 0, 1);
    const female = rasterSculptedAnimal(buildPart2Animal('ostrich', 'idle', 0, 'female'), 0, 1);
    expect(Buffer.from(male.rgba!).equals(Buffer.from(female.rgba!))).toBe(false);

    // Male Ostrich has high-contrast jet-black body plumage + bright pure-white plumes,
    // while Female Ostrich has warm mid-tone greyish-brown plumage (higher average luminance on dark body pixels).
    const stats = (rgba: Uint8Array) => {
      let darkCount = 0;
      let brightCount = 0;
      let opaque = 0;
      for (let i = 0; i < rgba.length; i += 4) {
        if (rgba[i + 3] === 0) continue;
        opaque++;
        const lum = 0.299 * rgba[i]! + 0.587 * rgba[i + 1]! + 0.114 * rgba[i + 2]!;
        if (lum < 55) darkCount++;
        if (lum > 205) brightCount++;
      }
      return { darkFrac: darkCount / opaque, brightFrac: brightCount / opaque };
    };
    const mStats = stats(male.rgba!);
    const fStats = stats(female.rgba!);
    expect(mStats.darkFrac).toBeGreaterThan(fStats.darkFrac * 1.4);
    expect(mStats.brightFrac).toBeGreaterThan(fStats.brightFrac * 1.5);
  });

  it('produces distinct fluffy grey-down Penguin Chick variant vs tuxedo Adult Penguin', () => {
    const adult = rasterSculptedAnimal(buildPart2Animal('penguin', 'idle', 0, 'adult'), 0, 1);
    const chick = rasterSculptedAnimal(buildPart2Animal('penguin', 'idle', 0, 'juvenile'), 0, 0.67);
    expect(Buffer.from(adult.rgba!).equals(Buffer.from(chick.rgba!))).toBe(false);
    // Adult Penguin has vibrant golden-orange collar/beak/feet pixels; Chick has soft grey down without orange collar
    const orangeCount = (rgba: Uint8Array) => {
      let n = 0;
      for (let i = 0; i < rgba.length; i += 4) {
        if (rgba[i + 3] === 0) continue;
        if (rgba[i]! > 170 && rgba[i + 1]! > 85 && rgba[i + 2]! < 85) n++;
      }
      return n;
    };
    expect(orangeCount(adult.rgba!)).toBeGreaterThan(25);
    expect(orangeCount(chick.rgba!)).toBeLessThan(orangeCount(adult.rgba!) * 0.25);
  });

  it('animates all 6 Zoo poses (idle, walk, eat, sleep, stalk, play) across all 6 Part 2 species', () => {
    for (const species of speciesList) {
      for (const pose of Object.keys(ANIMAL_POSES) as (keyof typeof ANIMAL_POSES)[]) {
        const f0 = rasterSculptedAnimal(buildPart2Animal(species, pose, 0, 'adult'), 0, 1);
        const fMid = rasterSculptedAnimal(
          buildPart2Animal(species, pose, Math.floor(ANIMAL_POSES[pose].frames / 2), 'adult'),
          0,
          1,
        );
        expect(Buffer.from(f0.rgba!).equals(Buffer.from(fMid.rgba!)), `${species} ${pose}`).toBe(
          false,
        );
      }
    }
  });
});
