import { AnimalFlag, AnimalSex } from '../sim/zoo/animal-store';
import type { AnimalStore } from '../sim/zoo/animal-store';
import { ANIMAL_PRESENTATION_BY_ID } from '../sim/zoo/animal-presentation';
import { SPECIES_WITH_FEMALE_ART } from '../render/animal-art';
import type { Snapshot } from './snapshot';
import { SNAPSHOT_STRIDE } from './snapshot';

/** Columns in the row-aligned detail table. */
export const enum AnimalInfo {
  Exhibit,
  Happiness,
  Stress,
  Hunger,
  Thirst,
  Rest,
  Social,
  Space,
  Privacy,
  Enrichment,
  Health,
  AgeDays,
  Sex,
  Flags,
  Count,
}

export const ANIMAL_INFO_STRIDE = AnimalInfo.Count;

export function writeAnimals(animals: AnimalStore, out: Snapshot): void {
  const { cols } = animals;
  const count = Math.min(animals.count, out.animalIds.length);
  const rows = out.animals.data;
  const info = out.animalInfo;
  out.animals.count = count;
  for (let slot = 0; slot < count; slot++) {
    const row = slot * SNAPSHOT_STRIDE;
    const detail = slot * ANIMAL_INFO_STRIDE;
    const speciesId = cols.species[slot]!;
    const presentation = ANIMAL_PRESENTATION_BY_ID[speciesId];
    const isJuvenile = (cols.flags[slot]! & AnimalFlag.Juvenile) !== 0;
    const isFemale =
      !isJuvenile &&
      cols.sex[slot] === AnimalSex.Female &&
      presentation !== undefined &&
      SPECIES_WITH_FEMALE_ART.has(presentation.spriteKey);
    const ageVariant = isJuvenile ? 1 : isFemale ? 2 : 0;
    rows[row] = cols.x[slot];
    rows[row + 1] = cols.y[slot];
    rows[row + 2] = cols.z[slot];
    rows[row + 3] =
      (cols.species[slot] << 16) |
      (cols.state[slot] << 8) |
      ((cols.heading[slot] & 3) << 2) |
      ageVariant;
    out.animalIds[slot] = animals.slotToId[slot];
    info[detail + AnimalInfo.Exhibit] = cols.exhibit[slot];
    info[detail + AnimalInfo.Happiness] = cols.happiness[slot];
    info[detail + AnimalInfo.Stress] = cols.stress[slot];
    info[detail + AnimalInfo.Hunger] = cols.hunger[slot];
    info[detail + AnimalInfo.Thirst] = cols.thirst[slot];
    info[detail + AnimalInfo.Rest] = cols.rest[slot];
    info[detail + AnimalInfo.Social] = cols.social[slot];
    info[detail + AnimalInfo.Space] = cols.space[slot];
    info[detail + AnimalInfo.Privacy] = cols.privacy[slot];
    info[detail + AnimalInfo.Enrichment] = cols.enrichment[slot];
    info[detail + AnimalInfo.Health] = cols.health[slot];
    info[detail + AnimalInfo.AgeDays] = cols.ageDays[slot];
    info[detail + AnimalInfo.Sex] = cols.sex[slot];
    info[detail + AnimalInfo.Flags] = cols.flags[slot];
  }
}
