import { TILE_UNITS } from '../core/constants';
import type { World } from '../core/world';
import { animalTile, updateAnimalHeight } from './animal-placement';
import { HUNT_CAUGHT, hunt } from './animal-predation';
import { AnimalPoseState } from './animal-presentation';
import { animalRoll } from './animal-welfare';
import { ExhibitGrid } from './exhibit-grid';
import type { HabitatRole } from './habitat';

type ResourceNeed = 'hunger' | 'thirst' | 'rest' | 'enrichment';
const NEED_RESOURCES: Readonly<Record<ResourceNeed, HabitatRole>> = {
  hunger: 'feeder',
  thirst: 'water',
  rest: 'shelter',
  enrichment: 'enrichment',
};
const THIRST_FIRST: readonly ResourceNeed[] = ['thirst', 'hunger', 'rest', 'enrichment'];
const HUNGER_FIRST: readonly ResourceNeed[] = ['hunger', 'thirst', 'rest', 'enrichment'];
import type { SpeciesDef } from './species';

const CARE_THRESHOLD = 172;
const WALK_SPEED = 48;
const CHASE_SPEED = 96;

export class AnimalMovement {
  private readonly grid: ExhibitGrid;

  constructor(private readonly world: World) {
    this.grid = new ExhibitGrid(world.map);
  }

  /** True when a catch removed an entity and the caller should resolve the hunter's slot again. */
  update(slot: number, id: number, species: SpeciesDef): boolean {
    const { world, grid } = this;
    const { cols } = world.animals;
    const tile = animalTile(world, slot);
    const exhibit = cols.exhibit[slot];
    if (tile < 0 || world.exhibits.exhibitOf(tile) !== exhibit) return false;
    grid.configure(world.exhibits, exhibit, species.swims);
    const quarryTile =
      species.predation === 'hunter' ? hunt(world, grid, slot, id, species, tile) : -1;
    if (quarryTile === HUNT_CAUGHT) return true;

    let next = cols.targetTile[slot];
    if (next >= 0 && next !== tile && !(grid.edgeMask(tile) & (1 << cols.heading[slot]))) next = -1;
    let chasing = quarryTile >= 0;
    if (next < 0) {
      next = chasing ? grid.nextStep(tile, quarryTile) : -1;
      if (next < 0) {
        chasing = false;
        if (exhibit && this.satisfyResource(slot, tile)) return false;
        next = this.chooseStep(slot, id, tile);
      }
      if (next < 0) {
        cols.state[slot] = AnimalPoseState.Idle;
        cols.targetTile[slot] = -1;
        return false;
      }
      for (let dir = 0; dir < 4; dir++) {
        if (grid.step(tile, dir) === next) {
          cols.heading[slot] = dir;
          break;
        }
      }
    }
    cols.targetTile[slot] = next;
    cols.state[slot] = chasing ? AnimalPoseState.Stalking : AnimalPoseState.Walking;
    const x = (next % world.map.width) * TILE_UNITS + TILE_UNITS / 2;
    const y = Math.floor(next / world.map.width) * TILE_UNITS + TILE_UNITS / 2;
    const speed = chasing ? CHASE_SPEED : exhibit ? WALK_SPEED : WALK_SPEED + 16;
    cols.x[slot] += Math.max(-speed, Math.min(speed, x - cols.x[slot]));
    cols.y[slot] += Math.max(-speed, Math.min(speed, y - cols.y[slot]));
    updateAnimalHeight(world, slot);
    if (cols.x[slot] === x && cols.y[slot] === y) cols.targetTile[slot] = -1;
    return false;
  }

  private satisfyResource(slot: number, tile: number): boolean {
    const { world, grid } = this;
    const { cols } = world.animals;
    if (cols.thirst[slot] < CARE_THRESHOLD && grid.hasResource(tile, 'water')) {
      cols.thirst[slot] = 245;
      cols.state[slot] = AnimalPoseState.Eating;
    } else if (
      cols.hunger[slot] < CARE_THRESHOLD &&
      grid.hasResource(tile, 'feeder') &&
      (world.exhibits.takeFood?.(tile) ?? true)
    ) {
      cols.hunger[slot] = 245;
      cols.state[slot] = AnimalPoseState.Eating;
    } else if (cols.rest[slot] < CARE_THRESHOLD && grid.hasResource(tile, 'shelter')) {
      cols.rest[slot] = 245;
      cols.state[slot] = AnimalPoseState.Sleeping;
    } else if (cols.enrichment[slot] < CARE_THRESHOLD && grid.hasResource(tile, 'enrichment')) {
      cols.enrichment[slot] = 245;
      cols.state[slot] = AnimalPoseState.Playing;
    } else return false;
    cols.targetTile[slot] = -1;
    return true;
  }

  private chooseStep(slot: number, id: number, tile: number): number {
    const { world, grid } = this;
    const { cols } = world.animals;
    const exhibit = cols.exhibit[slot];
    if (exhibit) {
      const priorities = cols.thirst[slot] <= cols.hunger[slot] ? THIRST_FIRST : HUNGER_FIRST;
      for (const need of priorities) {
        if (cols[need][slot] >= CARE_THRESHOLD) continue;
        if (need === 'rest' || need === 'enrichment') {
          const composition = world.exhibits.composition(exhibit);
          if (
            composition &&
            (need === 'rest' ? composition.shelterCapacity : composition.enrichment) === 0
          )
            continue;
        }
        const next = grid.nextStep(tile, NEED_RESOURCES[need]);
        if (next >= 0 && next !== tile) return next;
      }
    }
    const mask = grid.edgeMask(tile);
    const start = animalRoll(world.seed, world.tick, id, 0x318e271) & 3;
    for (let offset = 0; offset < 4; offset++) {
      const direction = (start + offset) & 3;
      if (mask & (1 << direction)) return grid.step(tile, direction);
    }
    return -1;
  }
}
