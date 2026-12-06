import { TILE_SHIFT } from '../core/constants';
import type { World } from '../core/world';
import { AnimalNews, reportAnimalNews } from './animal-news';
import { AnimalPoseState } from './animal-presentation';
import { AnimalFlag } from './animal-store';
import { AQUARIUM_CLEAR_THRESHOLD, collectAquariumMetrics } from './aquarium';
import { scoreHabitatValue } from './habitat';
import { SPECIES_BY_ID, speciesCompatibleWith } from './species';
import type { SpeciesDef } from './species';

const MAX_NEED = 255;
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
    const playBonus = cols.state[slot] === AnimalPoseState.Playing ? 18 : 0;
    const target = Math.min(MAX_NEED, cols.happinessTarget[slot] + playBonus);
    cols.happiness[slot] = approach(cols.happiness[slot], target, 3);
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
        if (!speciesCompatibleWith(species, neighbor.id)) incompatible++;
      }
    }

    const [groupMin, groupMax] = species.groupSize;
    const area = composition?.area ?? world.exhibits.tiles?.(exhibit).length ?? 0;
    const shelter = fraction(composition?.shelterCapacity ?? 0, Math.max(1, residents));
    const enrichment = fraction(composition?.enrichment ?? 0, Math.max(1, residents));
    const crowd = exhibit ? this.viewingCrowd(exhibit) : 0;
    const aquarium = species.marine && exhibit ? collectAquariumMetrics(world, exhibit) : undefined;
    cols.hunger[slot] = Math.max(0, cols.hunger[slot] - decay.hunger);
    cols.thirst[slot] = species.marine
      ? aquarium && aquarium.waterTiles > 0
        ? MAX_NEED
        : Math.max(0, cols.thirst[slot] - decay.thirst * 4)
      : Math.max(0, cols.thirst[slot] - decay.thirst);
    cols.rest[slot] = approach(
      cols.rest[slot],
      species.marine ? (aquarium && aquarium.waterTiles > 0 ? 225 : 60) : shelter || 95,
      decay.rest,
    );
    cols.enrichment[slot] = approach(
      cols.enrichment[slot],
      species.marine
        ? Math.max(enrichment, aquarium && aquarium.maxDepthLevels >= 2 ? 205 : 120)
        : enrichment,
      decay.enrichment,
    );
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
      ? Math.max(
          0,
          Math.min(
            MAX_NEED,
            (species.marine ? 220 : 195) + (shelter >> 2) - crowd * (species.marine ? 4 : 10),
          ),
        )
      : 0;
    cols.privacy[slot] = approach(cols.privacy[slot], privacy, decay.privacy);

    let fit = composition
      ? Math.floor(
          (scoreHabitatValue(composition, species.habitat, residents, areaUsed) * MAX_NEED) / 1000,
        )
      : 0;
    if (species.marine) {
      const clarity = aquarium?.clarity ?? 0;
      const depth = aquarium?.maxDepthLevels ?? 0;
      const depthFit =
        species.minDepthLevels && species.minDepthLevels > 0
          ? Math.min(1, depth / species.minDepthLevels)
          : 1;
      const clarityFit = Math.min(1, clarity / AQUARIUM_CLEAR_THRESHOLD);
      fit = Math.floor(fit * (0.45 + 0.3 * depthFit + 0.25 * clarityFit));
    }
    const clarityPenalty =
      species.marine && aquarium && aquarium.clarity < 65
        ? Math.floor((65 - aquarium.clarity) * 1.4)
        : 0;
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
      MAX_NEED -
        Math.floor((cols.privacy[slot] + cols.space[slot]) / 2) +
        incompatible * 20 +
        clarityPenalty,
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
