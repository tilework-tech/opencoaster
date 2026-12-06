import { describe, expect, it } from 'vitest';
import { ANIMAL_POSES, SPECIES_WITH_FEMALE_ART } from '../../../src/render/animal-art';
import { TRANSPARENT } from '../raster';
import { alignFrames, toRgba } from '../output';
import { rasterSculptedAnimal } from './animal-sculpt';
import { buildPart3Animal, PART3_UPGRADED_SPECIES } from './animal-species-part3';
import type { Part3SpeciesKey } from './animal-species-part3';

describe('sculpted animal models (Part 3: Bengal Tiger, Polar Bear, Hippopotamus, Black Rhinoceros, Giant Panda, Greater Flamingo, Western Gorilla, Nile Crocodile)', () => {
  const speciesList = [...PART3_UPGRADED_SPECIES] as Part3SpeciesKey[];

  it('produces smooth 24-bit RGBA buffers, matching coverage, and distinct juvenile silhouettes', () => {
    for (const species of speciesList) {
      const adult = rasterSculptedAnimal(buildPart3Animal(species, 'idle', 0, 'adult'), 0, 1);
      const juvenile = rasterSculptedAnimal(
        buildPart3Animal(species, 'idle', 0, 'juvenile'),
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
      expect(opaque, species).toBeGreaterThan(180);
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

  it('produces sexually dimorphic Silverback Male vs dark-coated Female Western Gorilla', () => {
    expect(SPECIES_WITH_FEMALE_ART.has('western-gorilla')).toBe(true);
    const male = rasterSculptedAnimal(
      buildPart3Animal('western-gorilla', 'idle', 0, 'adult'),
      0,
      1,
    );
    const female = rasterSculptedAnimal(
      buildPart3Animal('western-gorilla', 'idle', 0, 'female'),
      0,
      1,
    );
    expect(Buffer.from(male.rgba!).equals(Buffer.from(female.rgba!))).toBe(false);

    // Silverback male has luminous sunlit silver-grey saddle pixels across back & shoulders,
    // while female has a smaller, uniformly dark charcoal coat.
    const silverStats = (rgba: Uint8Array) => {
      let silverCount = 0;
      let opaque = 0;
      for (let i = 0; i < rgba.length; i += 4) {
        if (rgba[i + 3] === 0) continue;
        opaque++;
        const r = rgba[i]!;
        const g = rgba[i + 1]!;
        const b = rgba[i + 2]!;
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lum > 115 && Math.abs(r - b) < 30) silverCount++;
      }
      return { silverCount, opaque };
    };
    const mStats = silverStats(male.rgba!);
    const fStats = silverStats(female.rgba!);
    expect(mStats.silverCount).toBeGreaterThan(80);
    expect(mStats.silverCount).toBeGreaterThan(fStats.silverCount * 3);
    expect(mStats.opaque).toBeGreaterThan(fStats.opaque);
  });

  it('produces vivid coral-pink Adult Greater Flamingo vs soft grey-down Chick', () => {
    const adult = rasterSculptedAnimal(
      buildPart3Animal('greater-flamingo', 'idle', 0, 'adult'),
      0,
      1,
    );
    const chick = rasterSculptedAnimal(
      buildPart3Animal('greater-flamingo', 'idle', 0, 'juvenile'),
      0,
      0.67,
    );
    expect(Buffer.from(adult.rgba!).equals(Buffer.from(chick.rgba!))).toBe(false);
    const coralPixels = (rgba: Uint8Array) => {
      let n = 0;
      for (let i = 0; i < rgba.length; i += 4) {
        if (rgba[i + 3] === 0) continue;
        if (rgba[i]! > 175 && rgba[i]! - rgba[i + 1]! > 35) n++;
      }
      return n;
    };
    expect(coralPixels(adult.rgba!)).toBeGreaterThan(100);
    expect(coralPixels(chick.rgba!)).toBeLessThan(coralPixels(adult.rgba!) * 0.2);
  });

  it('gives Polar Bear warm creamy-ivory sunlit fur shifting to cool glacier-blue shadows', () => {
    const bear = rasterSculptedAnimal(buildPart3Animal('polar-bear', 'idle', 0, 'adult'), 0, 1);
    let warmIvory = 0;
    let coolGlacier = 0;
    for (let i = 0; i < bear.rgba!.length; i += 4) {
      if (bear.rgba![i + 3] === 0) continue;
      const r = bear.rgba![i]!;
      const g = bear.rgba![i + 1]!;
      const b = bear.rgba![i + 2]!;
      if (r > 190 && g > 180 && r > b + 4) warmIvory++;
      if (b > r + 8 && b > 100) coolGlacier++;
    }
    expect(warmIvory).toBeGreaterThan(150);
    expect(coolGlacier).toBeGreaterThan(40);
  });

  it('animates all 6 Zoo poses (idle, walk, eat, sleep, stalk, play) across all 8 Part 3 species', () => {
    for (const species of speciesList) {
      for (const pose of Object.keys(ANIMAL_POSES) as (keyof typeof ANIMAL_POSES)[]) {
        const f0 = rasterSculptedAnimal(buildPart3Animal(species, pose, 0, 'adult'), 0, 1);
        const fMid = rasterSculptedAnimal(
          buildPart3Animal(species, pose, Math.floor(ANIMAL_POSES[pose].frames / 2), 'adult'),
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
