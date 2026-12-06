import { TILE_UNITS } from '../core/constants';
import type { World } from '../core/world';
import { animalTile, updateAnimalHeight } from './animal-placement';
import { greedyChaseStep, HUNT_CAUGHT, hunt } from './animal-predation';
import { AnimalPoseState } from './animal-presentation';
import {
  MEAL_COOLDOWN_MAX,
  MEAL_EATING_HOLD,
  animalMealCooldown,
  withAnimalMealCooldown,
} from './animal-store';
import { animalRoll } from './animal-welfare';
import { ExhibitGrid } from './exhibit-grid';
import type { HabitatRole } from './habitat';
import { activeTalkForExhibit, podiumFeedingTile, TalkPhase } from './keeper-talks';
import type { SpeciesDef } from './species';

type ResourceNeed = 'hunger' | 'thirst' | 'rest';
const NEED_RESOURCES: Readonly<Record<ResourceNeed, HabitatRole>> = {
  hunger: 'feeder',
  thirst: 'water',
  rest: 'shelter',
};
const THIRST_FIRST: readonly ResourceNeed[] = ['thirst', 'hunger', 'rest'];
const HUNGER_FIRST: readonly ResourceNeed[] = ['hunger', 'thirst', 'rest'];
const CARE_THRESHOLD = 172;
const WALK_SPEED = 48;
const CHASE_SPEED = 152;
const URGENT_NEED = 72;
const PLAY_CYCLE = 512;
const PLAY_WINDOW = 160;

export class AnimalMovement {
  private readonly grid: ExhibitGrid;
  private readonly quarryPos = new Int32Array(2);

  constructor(private readonly world: World) {
    this.grid = new ExhibitGrid(world.map);
  }

  /** True when a catch removed an entity and the caller should resolve the hunter's slot again. */
  update(slot: number, id: number, species: SpeciesDef): boolean {
    const { world, grid } = this;
    const { cols } = world.animals;
    const cooldown = animalMealCooldown(cols.stateTimer[slot]);
    if (cooldown > 0) {
      cols.stateTimer[slot] = withAnimalMealCooldown(cols.stateTimer[slot], cooldown - 1);
      if (cooldown > MEAL_COOLDOWN_MAX - MEAL_EATING_HOLD) {
        cols.state[slot] = AnimalPoseState.Eating;
        cols.targetTile[slot] = -1;
        return false;
      }
    }
    const tile = animalTile(world, slot);
    const exhibit = cols.exhibit[slot];
    if (tile < 0 || world.exhibits.exhibitOf(tile) !== exhibit) {
      if (cols.state[slot] === AnimalPoseState.Playing) cols.state[slot] = AnimalPoseState.Idle;
      return false;
    }
    grid.configure(world.exhibits, exhibit, species.swims);
    const quarryTile =
      species.predation === 'hunter'
        ? hunt(world, grid, slot, id, species, tile, this.quarryPos)
        : -1;
    if (quarryTile === HUNT_CAUGHT) return true;

    let chasing = quarryTile >= 0;
    let next = cols.targetTile[slot];
    if (chasing) {
      const chaseNext =
        quarryTile === tile
          ? tile
          : grid.nextStep(tile, quarryTile) >= 0
            ? grid.nextStep(tile, quarryTile)
            : greedyChaseStep(world, grid, tile, quarryTile);
      if (chaseNext >= 0) {
        next = chaseNext;
        for (let dir = 0; dir < 4; dir++) {
          if (grid.step(tile, dir) === next) {
            cols.heading[slot] = dir;
            break;
          }
        }
      } else {
        chasing = false;
      }
    }
    if (!chasing) {
      if (next >= 0 && next !== tile && !(grid.edgeMask(tile) & (1 << cols.heading[slot])))
        next = -1;
      if (next < 0) {
        if (exhibit) {
          if (this.satisfyResource(slot, tile)) return false;
          next = this.careStep(slot, tile);
          if (next < 0) {
            const talk = activeTalkForExhibit(world, exhibit);
            if (talk) {
              const feedTile = podiumFeedingTile(world, talk.tile, exhibit);
              if (feedTile >= 0) {
                if (feedTile === tile) {
                  if (talk.phase === TalkPhase.Active) {
                    cols.hunger[slot] = Math.min(255, cols.hunger[slot]! + 12);
                    cols.enrichment[slot] = Math.min(255, cols.enrichment[slot]! + 12);
                    cols.state[slot] =
                      (world.tick + id) % 32 < 16
                        ? AnimalPoseState.Eating
                        : AnimalPoseState.Playing;
                    cols.targetTile[slot] = -1;
                    return false;
                  }
                } else {
                  const stepTowardFeed = grid.nextStep(tile, feedTile);
                  if (stepTowardFeed >= 0) next = stepTowardFeed;
                }
              }
            }
          }
          if (
            next < 0 &&
            (world.tick + id * 29) % PLAY_CYCLE < PLAY_WINDOW &&
            Math.min(cols.hunger[slot], cols.thirst[slot], cols.rest[slot]) >= URGENT_NEED &&
            world.exhibits.composition(exhibit)?.enrichment !== 0
          ) {
            next = grid.nextStep(tile, 'enrichment');
            if (next === tile) {
              if (cols.state[slot] !== AnimalPoseState.Playing)
                world.visualEvents.emit(
                  world.tick,
                  'celebrate',
                  cols.x[slot],
                  cols.y[slot],
                  cols.z[slot],
                );
              cols.enrichment[slot] = 245;
              cols.state[slot] = AnimalPoseState.Playing;
              cols.targetTile[slot] = -1;
              return false;
            }
          }
        }
        if (next < 0) next = this.wander(id, tile);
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
    }
    cols.targetTile[slot] = next;
    cols.state[slot] = chasing ? AnimalPoseState.Stalking : AnimalPoseState.Walking;
    const x =
      chasing && next === tile
        ? this.quarryPos[0]!
        : (next % world.map.width) * TILE_UNITS + TILE_UNITS / 2;
    const y =
      chasing && next === tile
        ? this.quarryPos[1]!
        : Math.floor(next / world.map.width) * TILE_UNITS + TILE_UNITS / 2;
    if (chasing && next === tile) {
      const dx = x - cols.x[slot];
      const dy = y - cols.y[slot];
      if (dx !== 0 || dy !== 0) {
        cols.heading[slot] = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 0 : 2) : dy > 0 ? 1 : 3;
      }
    }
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
    } else return false;
    cols.targetTile[slot] = -1;
    return true;
  }

  private careStep(slot: number, tile: number): number {
    const { world, grid } = this;
    const { cols } = world.animals;
    const exhibit = cols.exhibit[slot];
    const priorities = cols.thirst[slot] <= cols.hunger[slot] ? THIRST_FIRST : HUNGER_FIRST;
    for (const need of priorities) {
      if (cols[need][slot] >= CARE_THRESHOLD) continue;
      if (need === 'rest' && world.exhibits.composition(exhibit)?.shelterCapacity === 0) continue;
      const next = grid.nextStep(tile, NEED_RESOURCES[need]);
      if (next >= 0 && next !== tile) return next;
    }
    return -1;
  }

  private wander(id: number, tile: number): number {
    const { world, grid } = this;
    const mask = grid.edgeMask(tile);
    const start = animalRoll(world.seed, world.tick, id, 0x318e271) & 3;
    for (let offset = 0; offset < 4; offset++) {
      const direction = (start + offset) & 3;
      if (mask & (1 << direction)) return grid.step(tile, direction);
    }
    return -1;
  }
}
