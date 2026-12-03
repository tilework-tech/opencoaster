import { TILE_SHIFT } from '../core/constants';
import type { World } from '../core/world';
import { AnimalNews, reportAnimalNews } from './animal-news';
import { AnimalFlag } from './animal-store';
import type { HabitatBand, HabitatComposition } from './habitat';
import { SPECIES_BY_ID } from './species';
import type { SpeciesDef } from './species';

const MAX_NEED = 255;
export const ANIMAL_UPDATE_STRIDE = 8;
const CARE_INTERVAL = 256;

export function animalRoll(seed: number, tick: number, id: number, salt: number): number {
  let value = seed ^ Math.imul(tick, 0x9e3779b1) ^ Math.imul(id + 1, salt);
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  return (value ^ (value >>> 15)) >>> 0;
}

function approach(value: number, target: number, step: number): number {
  return value + Math.max(-step, Math.min(step, target - value));
}

function fraction(amount: number, required: number, scale = MAX_NEED): number {
  return required <= 0 ? scale : Math.min(scale, Math.floor((amount * scale) / required));
}

function bandScore(count: number, area: number, band: HabitatBand): number {
  const amount = area > 0 ? fraction(count, area, 1000) : 0;
  return 1000 - Math.max(0, band[0] - amount, amount - band[1]);
}

function suitability(
  composition: HabitatComposition,
  species: SpeciesDef,
  residents: number,
  areaUsed: number,
): number {
  const { habitat } = species;
  const area = composition.area;
  let total = fraction(area, areaUsed, 1000);
  let factors = 1;
  if (habitat.water) {
    total += bandScore(composition.water, area, habitat.water);
    factors++;
  }
  for (const key in habitat.terrain) {
    total += bandScore(composition.terrain[+key] ?? 0, area, habitat.terrain[+key]!);
    factors++;
  }
  for (const key in habitat.foliage) {
    total += bandScore(composition.foliage[+key] ?? 0, area, habitat.foliage[+key]!);
    factors++;
  }
  if (habitat.rocksMin) {
    total += fraction(composition.rocks, habitat.rocksMin, 1000);
    factors++;
  }
  if (habitat.shelterPerAnimal) {
    total += fraction(composition.shelterCapacity, residents * habitat.shelterPerAnimal, 1000);
    factors++;
  }
  return Math.floor((total * MAX_NEED) / (1000 * factors));
}

export class AnimalWelfare {
  private readonly guestCounts: Uint16Array;
  private crowdTick = -1;

  constructor(private readonly world: World) {
    this.guestCounts = new Uint16Array(world.map.heights.length);
  }

  update(slot: number, id: number, species: SpeciesDef): void {
    const { world } = this;
    const { cols } = world.animals;
    if ((world.tick + id) % CARE_INTERVAL === 0) this.refreshNeeds(slot, id, species);
    cols.happiness[slot] = approach(cols.happiness[slot], cols.happinessTarget[slot], 3);
  }

  private refreshNeeds(slot: number, id: number, species: SpeciesDef): void {
    const { world } = this;
    const { cols, count } = world.animals;
    const exhibit = cols.exhibit[slot];
    const composition = exhibit ? world.exhibits.composition(exhibit) : undefined;
    const decay = species.needsDecay;
    let areaUsed = 0;
    let residents = 0;
    let group = 0;
    let incompatible = 0;
    if (exhibit) {
      for (let other = 0; other < count; other++) {
        if (cols.exhibit[other] !== exhibit) continue;
        const neighbor = SPECIES_BY_ID[cols.species[other]];
        if (!neighbor) continue;
        residents++;
        areaUsed += neighbor.habitat.tilesPerAnimal;
        if (neighbor.id === species.id) group++;
        if (!(species.compatibilityMask & (1 << neighbor.id))) incompatible++;
      }
    }

    const [groupMin, groupMax] = species.groupSize;
    const area = composition?.area ?? world.exhibits.tiles?.(exhibit).length ?? 0;
    const shelter = fraction(composition?.shelterCapacity ?? 0, Math.max(1, residents));
    const enrichment = fraction(composition?.enrichment ?? 0, Math.max(1, residents));
    const crowd = exhibit ? this.viewingCrowd(exhibit) : 0;
    cols.hunger[slot] = Math.max(0, cols.hunger[slot] - decay.hunger);
    cols.thirst[slot] = Math.max(0, cols.thirst[slot] - decay.thirst);
    cols.rest[slot] = approach(cols.rest[slot], shelter || 95, decay.rest);
    cols.enrichment[slot] = approach(cols.enrichment[slot], enrichment, decay.enrichment);
    cols.space[slot] = approach(
      cols.space[slot],
      areaUsed ? fraction(area, areaUsed) : 0,
      decay.space,
    );
    const social = exhibit
      ? Math.floor(fraction(group, groupMin) * Math.min(1, groupMax / Math.max(1, group)))
      : 0;
    cols.social[slot] = approach(cols.social[slot], social, decay.social);
    const privacy = exhibit
      ? Math.max(0, Math.min(MAX_NEED, 195 + (shelter >> 2) - crowd * 10))
      : 0;
    cols.privacy[slot] = approach(cols.privacy[slot], privacy, decay.privacy);

    const fit = composition ? suitability(composition, species, residents, areaUsed) : 0;
    const total =
      cols.hunger[slot] +
      cols.thirst[slot] +
      cols.rest[slot] +
      cols.social[slot] +
      cols.space[slot] +
      cols.privacy[slot] +
      cols.enrichment[slot] +
      2 * fit;
    const stress = Math.min(
      MAX_NEED,
      MAX_NEED - Math.floor((cols.privacy[slot] + cols.space[slot]) / 2) + incompatible * 20,
    );
    cols.stress[slot] = stress;
    cols.happinessTarget[slot] = Math.max(0, Math.floor(total / 9) - (stress >> 2));

    const vital = Math.min(cols.hunger[slot], cols.thirst[slot]);
    const sick = (cols.flags[slot] & AnimalFlag.Sick) !== 0;
    if (vital < 48 || cols.happiness[slot] < 80) {
      cols.health[slot] = Math.max(
        0,
        cols.health[slot] - (vital < 48 ? decay.health : Math.ceil(decay.health / 2)),
      );
    } else if (vital > 100 && cols.happiness[slot] > 120) {
      cols.health[slot] = Math.min(MAX_NEED, cols.health[slot] + (sick ? 1 : 3));
    }
    if (
      !sick &&
      (cols.health[slot] <= 40 ||
        (cols.health[slot] < 120 && animalRoll(world.seed, world.tick, id, 0x13c62b5) % 16 === 0))
    ) {
      cols.flags[slot] |= AnimalFlag.Sick;
      reportAnimalNews(world, id, AnimalNews.Sickness, `${species.name} #${id + 1} is sick.`);
    } else if (sick && cols.health[slot] > 175) {
      cols.flags[slot] &= ~AnimalFlag.Sick;
    }
  }

  private viewingCrowd(exhibit: number): number {
    const { world } = this;
    const tiles = world.exhibits.viewingTiles(exhibit);
    if (!tiles.length) return 0;
    const tick = world.tick;
    if (this.crowdTick !== tick) {
      this.crowdTick = tick;
      this.guestCounts.fill(0);
      const { cols, count } = world.guests;
      for (let slot = 0; slot < count; slot++) {
        const x = cols.x[slot] >> TILE_SHIFT;
        const y = cols.y[slot] >> TILE_SHIFT;
        if (x >= 0 && x < world.map.width && y >= 0 && y < world.map.height) {
          this.guestCounts[y * world.map.width + x]++;
        }
      }
    }
    let viewers = 0;
    for (const tile of tiles) viewers += this.guestCounts[tile] ?? 0;
    return viewers;
  }
}
