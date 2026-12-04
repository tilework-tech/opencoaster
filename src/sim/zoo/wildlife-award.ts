import type { World } from '../core/world';
import { TICKS_PER_MONTH } from '../economy/calendar';
import { scoreHabitatValue, type HabitatComposition } from './habitat';
import { SPECIES_BY_ID, type SpeciesDef } from './species';

const MIN_HAPPINESS = 160;
const MIN_SUITABILITY = 800;

interface AwardHabitat {
  composition: HabitatComposition;
  residents: SpeciesDef[];
  spaceRequired: number;
}

/** Reassessed at the park's monthly award review. Every animal must qualify. */
export function qualifiesForWildlifeAward(world: World, tick: number): boolean {
  const { animals, economy, exhibits } = world;
  if (!world.scenario.zoo?.enabled || animals.count === 0) return false;
  if (
    economy.lastAnimalEscapeTick !== undefined &&
    tick - economy.lastAnimalEscapeTick < TICKS_PER_MONTH
  )
    return false;

  const habitats = new Map<number, AwardHabitat>();
  const { cols } = animals;
  for (let slot = 0; slot < animals.count; slot++) {
    const exhibit = cols.exhibit[slot];
    const species = SPECIES_BY_ID[cols.species[slot]];
    if (!exhibit || !species || cols.happiness[slot] < MIN_HAPPINESS) return false;
    let habitat = habitats.get(exhibit);
    if (!habitat) {
      if (exhibits.isOpen?.(exhibit)) return false;
      const composition = exhibits.composition(exhibit);
      if (!composition) return false;
      habitat = { composition, residents: [], spaceRequired: 0 };
      habitats.set(exhibit, habitat);
    }
    habitat.residents.push(species);
    habitat.spaceRequired += species.habitat.tilesPerAnimal;
  }

  for (const { composition, residents, spaceRequired } of habitats.values()) {
    for (const species of residents) {
      if (
        scoreHabitatValue(composition, species.habitat, residents.length, spaceRequired) <
        MIN_SUITABILITY
      )
        return false;
    }
  }
  return true;
}
