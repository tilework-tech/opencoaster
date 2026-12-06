import type { System } from '../core/system';
import type { World } from '../core/world';
import { charge } from '../economy/api';
import { isBoundary, TICKS_PER_MONTH } from '../economy/calendar';
import { LedgerCategory } from '../economy/ledger';
import { AnimalMovement } from './animal-movement';
import { AnimalNews, reportAnimalNews } from './animal-news';
import {
  animalEscapePower,
  animalTile,
  availableAnimalSpace,
  placeAnimal,
  spawnAnimal,
} from './animal-placement';
import { ANIMAL_UPDATE_STRIDE, AnimalPoseState } from './animal-presentation';
import { ANIMAL_SIRE_MASK, AnimalFlag, AnimalSex, MAX_ANIMALS } from './animal-store';
import { AnimalWelfare, animalRoll } from './animal-welfare';
import { exhibitIsAviaryRoofed, findUnroofedEscapeTile } from './aviary';
import { barrierIssue, type BarrierIssue } from './barriers';
import { EMPTY_EXHIBIT_INDEX } from './exhibits';
import { SPECIES_BY_ID } from './species';
import type { SpeciesDef } from './species';

const DAYS_PER_MONTH = 30;
const BREEDING_HAPPINESS = 174;
function reconcileExhibit(world: World, slot: number): void {
  const { cols } = world.animals;
  const previous = cols.exhibit[slot];
  const actual = world.exhibits.exhibitOf(animalTile(world, slot));
  if (actual === previous) return;
  if (previous === 0) {
    // Re-closing or repairing a fence around an animal still inside immediately clears its Escaped status.
    if (actual > 0) {
      cols.exhibit[slot] = actual;
      cols.escapeExhibit[slot] = 0;
      cols.targetTile[slot] = -1;
    }
    return;
  }
  cols.exhibit[slot] = actual;
  cols.targetTile[slot] = -1;
  cols.state[slot] = AnimalPoseState.Idle;
  if (actual === 0) {
    const species = SPECIES_BY_ID[cols.species[slot]];
    if (species) reportEscape(world, slot, previous, species);
  }
}

/** Immediately re-adopts any escaped-flagged animal whose tile is now back inside a closed exhibit. */
export function readoptEnclosedAnimals(world: World): void {
  const { cols, count } = world.animals;
  for (let slot = 0; slot < count; slot++) {
    if (cols.exhibit[slot] !== 0) continue;
    const actual = world.exhibits.exhibitOf(animalTile(world, slot));
    if (actual > 0) {
      cols.exhibit[slot] = actual;
      cols.escapeExhibit[slot] = 0;
      cols.targetTile[slot] = -1;
    }
  }
}

function escapeCause(issue: BarrierIssue, barrierName?: string, isGate?: boolean): string {
  const subject = isGate
    ? 'A keeper gate'
    : barrierName
      ? `A ${barrierName.toLowerCase()}`
      : 'A barrier';
  switch (issue) {
    case 'short':
      return `${subject} was too low.`;
    case 'climbable':
      return `${subject} could be climbed.`;
    case 'weak':
      return `${subject} was too weak.`;
    case 'worn':
      return `${subject} wore down and broke.`;
    case 'unroofed':
      return 'The exhibit has no Aviary Mesh Canopy roof overhead — flying birds flew out over the barriers.';
  }
}

function reportEscape(
  world: World,
  slot: number,
  exhibit: number,
  species: SpeciesDef,
  issue?: BarrierIssue,
  barrierName?: string,
  isGate?: boolean,
): void {
  const id = world.animals.slotToId[slot];
  world.animals.cols.escapeExhibit[slot] = exhibit;
  reportAnimalNews(
    world,
    id,
    AnimalNews.Escape,
    `${species.name} #${id + 1} escaped. ${issue ? escapeCause(issue, barrierName, isGate) : 'The enclosure opened.'} Secure its exhibit, then use Recapture in the Animal window.`,
  );
}

/** Try one barrier per exhibit. The topology can change synchronously during a breach. */
function checkBarriers(world: World, checked: Set<number>): void {
  const { animals, exhibits } = world;
  if (!exhibits.weakestBarrier) return;
  checked.clear();
  for (let slot = 0; slot < animals.count; slot++) {
    const exhibit = animals.cols.exhibit[slot];
    if (!exhibit || checked.has(exhibit)) continue;
    checked.add(exhibit);
    let strongest = -1;
    let power = 0;
    let unroofedFlier = -1;
    const isRoofed = exhibitIsAviaryRoofed(world, exhibit);
    for (let other = slot; other < animals.count; other++) {
      if (
        animals.cols.exhibit[other] !== exhibit ||
        exhibits.exhibitOf(animalTile(world, other)) !== exhibit
      )
        continue;
      const otherSpecies = SPECIES_BY_ID[animals.cols.species[other]];
      if (!isRoofed && unroofedFlier < 0 && otherSpecies?.avian === 'flier') {
        unroofedFlier = other;
      }
      const otherPower = animalEscapePower(world, other);
      if (otherPower > power) {
        strongest = other;
        power = otherPower;
      }
    }
    if (unroofedFlier >= 0) {
      const outside = findUnroofedEscapeTile(world, exhibit);
      if (outside >= 0) {
        const flierSpecies = SPECIES_BY_ID[animals.cols.species[unroofedFlier]]!;
        placeAnimal(world, unroofedFlier, 0, outside);
        reportEscape(world, unroofedFlier, exhibit, flierSpecies, 'unroofed');
        continue;
      }
    }
    if (strongest < 0) continue;
    const species = SPECIES_BY_ID[animals.cols.species[strongest]]!;
    const requirements = { ...species.barrier, strength: power };
    const barrier = exhibits.weakestBarrier(exhibit, requirements);
    if (!barrier) continue;
    const issue = barrierIssue(barrier, requirements);
    if (!issue) continue;

    const outside = barrier.outsideTile;
    if (outside < 0 || outside >= world.map.heights.length) continue;
    // Marine species remain strictly inside flooded tanks and do not walk onto dry land.
    if (species.marine && world.map.waterLevel[outside]! <= world.map.heights[outside]!) continue;
    barrier.breach();
    if (
      exhibits.exhibitOf(outside) === 0 &&
      (species.swims || world.map.waterLevel[outside] <= world.map.heights[outside])
    ) {
      placeAnimal(world, strongest, 0, outside);
      reportEscape(world, strongest, exhibit, species, issue, barrier.barrierName, barrier.isGate);
    }
  }
}

function healthyAdult(world: World, slot: number, species: SpeciesDef): boolean {
  const { cols } = world.animals;
  return (
    cols.ageDays[slot] >= species.maturityAgeDays &&
    cols.happiness[slot] >= BREEDING_HAPPINESS &&
    !(cols.flags[slot] & AnimalFlag.Sick)
  );
}

function startPregnancy(world: World, mother: number, species: SpeciesDef): void {
  const { cols, count, slotToId } = world.animals;
  const exhibit = cols.exhibit[mother];
  if (
    cols.sex[mother] !== AnimalSex.Female ||
    cols.pregnancyTicks[mother] ||
    !healthyAdult(world, mother, species) ||
    world.animals.freeCount < species.litterSize[0] ||
    availableAnimalSpace(world, species, exhibit) < species.litterSize[0]
  )
    return;
  const motherId = slotToId[mother];
  for (let male = 0; male < count; male++) {
    if (
      cols.exhibit[male] !== exhibit ||
      cols.species[male] !== species.id ||
      cols.sex[male] !== AnimalSex.Male ||
      !healthyAdult(world, male, species)
    )
      continue;
    const maleId = slotToId[male];
    if (
      cols.parentA[mother] === maleId ||
      cols.parentB[mother] === maleId ||
      cols.parentA[male] === motherId ||
      cols.parentB[male] === motherId ||
      (cols.parentA[male] >= 0 && cols.parentA[male] === cols.parentA[mother]) ||
      (cols.parentB[male] >= 0 && cols.parentB[male] === cols.parentB[mother])
    )
      continue;
    cols.stateTimer[mother] = (cols.stateTimer[mother] & ~ANIMAL_SIRE_MASK) | (maleId + 1);
    cols.pregnancyTicks[mother] = Math.ceil(species.gestationTicks / ANIMAL_UPDATE_STRIDE);
    return;
  }
}

function newbornTile(
  world: World,
  exhibit: number,
  motherTile: number,
  direction: number,
  marine = false,
): number {
  const { map, exhibits, animals } = world;
  for (let offset = 0; offset < 4; offset++) {
    const edge = (direction + offset) & 3;
    const tile = map.neighbor(motherTile, edge);
    const wet = tile >= 0 && map.waterLevel[tile]! > map.heights[tile]!;
    if (
      tile < 0 ||
      exhibits.exhibitOf(tile) !== exhibit ||
      (marine ? !wet : wet) ||
      (!marine && Math.abs(map.heights[motherTile] - map.heights[tile]) > 1) ||
      !(
        exhibits.edgeOpen?.(motherTile, edge) ??
        !map.wallAcrossEdge(motherTile, edge, Math.max(map.heights[motherTile], map.heights[tile]))
      )
    ) {
      continue;
    }
    let occupied = false;
    for (let slot = 0; slot < animals.count; slot++) {
      if (animalTile(world, slot) === tile) {
        occupied = true;
        break;
      }
    }
    if (!occupied) return tile;
  }
  return motherTile;
}

function advancePregnancy(world: World, mother: number, species: SpeciesDef): void {
  const { cols, slotToId, freeCount } = world.animals;
  const exhibit = cols.exhibit[mother];
  const tile = animalTile(world, mother);
  if (!exhibit || world.exhibits.exhibitOf(tile) !== exhibit) return;
  const places = Math.min(freeCount, availableAnimalSpace(world, species, exhibit));
  const [min, max] = species.litterSize;
  if (places < min) return;
  const motherId = slotToId[mother];
  const roll = animalRoll(world.seed, world.tick, motherId, 0x2a3872d);
  const litter = Math.min(places, min + (roll % (max - min + 1)));
  for (let i = 0; i < litter; i++) {
    const sex = (animalRoll(world.seed, world.tick, motherId + i, 0x4f1bbcdd) & 1) as AnimalSex;
    const arrival = newbornTile(
      world,
      exhibit,
      tile,
      cols.heading[mother] + i,
      Boolean(species.marine),
    );
    const child = spawnAnimal(world, species, exhibit, arrival, sex, AnimalFlag.Juvenile);
    cols.parentA[child] = motherId;
    cols.parentB[child] = (cols.stateTimer[mother] & ANIMAL_SIRE_MASK) - 1;
  }
  cols.pregnancyTicks[mother] = 0;
  cols.stateTimer[mother] &= ~ANIMAL_SIRE_MASK;
  reportAnimalNews(
    world,
    motherId,
    AnimalNews.Birth,
    `${species.name} #${motherId + 1} had ${litter} young.`,
  );
}

function monthlyUpdate(world: World, checked: Set<number>): void {
  const { cols } = world.animals;
  for (let slot = 0; slot < world.animals.count; slot++) reconcileExhibit(world, slot);
  checkBarriers(world, checked);
  let foodCost = 0;
  for (let slot = 0; slot < world.animals.count;) {
    reconcileExhibit(world, slot);
    const species = SPECIES_BY_ID[cols.species[slot]];
    if (species) {
      cols.ageDays[slot] = Math.min(0xffff, cols.ageDays[slot] + DAYS_PER_MONTH);
      if (cols.ageDays[slot] >= species.lifespanDays) {
        removeAnimal(world, slot, species, true);
        continue;
      }
      if (cols.ageDays[slot] >= species.maturityAgeDays) cols.flags[slot] &= ~AnimalFlag.Juvenile;
      if (cols.exhibit[slot]) foodCost += species.monthlyFoodCost;
    }
    slot++;
  }
  for (let slot = 0; slot < world.animals.count; slot++) {
    const species = SPECIES_BY_ID[cols.species[slot]];
    if (species && cols.exhibit[slot]) startPregnancy(world, slot, species);
  }
  // Keeper-managed feeders book their stock on refill.
  if (foodCost && !world.exhibits.takeFood) charge(world, LedgerCategory.AnimalFood, foodCost);
}

function removeAnimal(world: World, slot: number, species: SpeciesDef, oldAge: boolean): void {
  const id = world.animals.slotToId[slot];
  reportAnimalNews(
    world,
    id,
    oldAge ? AnimalNews.OldAge : AnimalNews.Neglect,
    `${species.name} #${id + 1} died${oldAge ? ' of old age' : ''}.`,
  );
  world.animals.despawnSlot(slot);
}

class AnimalUpdates {
  private readonly movement: AnimalMovement;
  private readonly welfare: AnimalWelfare;
  private readonly checkedBarriers = new Set<number>();
  private readonly births = new Uint32Array(MAX_ANIMALS);
  private readonly ready = new Uint32Array(MAX_ANIMALS);
  private lastExhibitRevision: number | undefined;

  constructor(private readonly world: World) {
    this.movement = new AnimalMovement(world);
    this.welfare = new AnimalWelfare(world);
    this.lastExhibitRevision = world.exhibits.revision;
  }

  update(): void {
    const { world } = this;
    const { animals } = world;
    if (
      world.exhibits.revision !== undefined &&
      world.exhibits.revision !== this.lastExhibitRevision
    ) {
      this.lastExhibitRevision = world.exhibits.revision;
      for (let slot = 0; slot < animals.count; slot++) reconcileExhibit(world, slot);
    } else {
      readoptEnclosedAnimals(world);
    }
    if (isBoundary(world.tick, TICKS_PER_MONTH)) monthlyUpdate(world, this.checkedBarriers);
    let readyCount = 0;
    for (let slot = 0; slot < animals.count; slot++) {
      const id = animals.slotToId[slot];
      if ((world.tick + id) % ANIMAL_UPDATE_STRIDE === 0) this.ready[readyCount++] = id;
    }
    let birthCount = 0;
    for (let i = 0; i < readyCount; i++) {
      const id = this.ready[i];
      let slot = animals.idToSlot[id];
      if (slot < 0) continue;
      const species = SPECIES_BY_ID[animals.cols.species[slot]];
      if (!species) continue;
      if (this.movement.update(slot, id, species)) slot = animals.idToSlot[id];
      this.welfare.update(slot, id, species);
      if (animals.cols.health[slot] === 0) {
        removeAnimal(world, slot, species, false);
        continue;
      }
      const pregnancy = animals.cols.pregnancyTicks[slot];
      if (pregnancy > 1) animals.cols.pregnancyTicks[slot]--;
      else if (pregnancy === 1) this.births[birthCount++] = id;
    }
    // Finish iterating before births can append animals to the current tick's cohort.
    for (let i = 0; i < birthCount; i++) {
      const mother = animals.idToSlot[this.births[i]];
      if (mother >= 0 && animals.cols.pregnancyTicks[mother] === 1) {
        advancePregnancy(world, mother, SPECIES_BY_ID[animals.cols.species[mother]]!);
      }
    }
  }
}

const updates = new WeakMap<World, AnimalUpdates>();

export const animalSystem: System = {
  name: 'animals',
  update(world) {
    if (
      !world.scenario.zoo?.enabled ||
      !world.animals.count ||
      world.exhibits === EMPTY_EXHIBIT_INDEX
    )
      return;
    let runner = updates.get(world);
    if (!runner) {
      runner = new AnimalUpdates(world);
      updates.set(world, runner);
    }
    runner.update();
  },
};
