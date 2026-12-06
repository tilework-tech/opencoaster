import { TILE_UNITS, Z_STEP } from '../core/constants';
import type { World } from '../core/world';
import { isSceneryAnchor, SceneryItem } from '../map/scenery';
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
import { tileHasAviaryPerch } from './aviary';
import { ExhibitGrid } from './exhibit-grid';
import type { HabitatRole } from './habitat';
import { activeTalkForExhibit, podiumFeedingTile, TalkPhase } from './keeper-talks';
import {
  activeShowForExhibit,
  SHOW_ACT_TICKS,
  SHOW_ACTIVE_TICKS,
  ShowPhase,
  showStageWaterTiles,
} from './marine-shows';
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
const FLIGHT_SPEED = 72;
const CHASE_SPEED = 152;
const URGENT_NEED = 72;
const PLAY_CYCLE = 512;
const PLAY_WINDOW = 160;
const MARINE_BREACH_CYCLE = 256;
const MARINE_BREACH_WINDOW = 48;
const MARINE_STALK_CYCLE = 320;
const MARINE_STALK_WINDOW = 88;
const WATER_SURFACE_INSET = 32;
const AVIAN_PLAY_CYCLE = 256;
const AVIAN_PLAY_WINDOW = 96;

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
    if (species.marine) {
      this.updateMarine(slot, id, species, tile, exhibit);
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
          const inPlayWindow = species.avian
            ? (world.tick + id * 29) % AVIAN_PLAY_CYCLE < AVIAN_PLAY_WINDOW
            : (world.tick + id * 29) % PLAY_CYCLE < PLAY_WINDOW;
          if (
            next < 0 &&
            inPlayWindow &&
            Math.min(cols.hunger[slot], cols.thirst[slot], cols.rest[slot]) >= URGENT_NEED &&
            (world.exhibits.composition(exhibit)?.enrichment !== 0 ||
              species.avian === 'ground-bird')
          ) {
            const enrichmentStep =
              world.exhibits.composition(exhibit)?.enrichment !== 0
                ? grid.nextStep(tile, 'enrichment')
                : -1;
            if (enrichmentStep >= 0) {
              next = enrichmentStep;
            } else if (species.avian === 'ground-bird') {
              // Peafowl & Crowned Cranes perform courtship fan/dance displays even on open ground.
              next = tile;
            }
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
              updateAnimalHeight(world, slot);
              return false;
            }
          }
          // Flying birds occasionally pause to perch and preen when passing an Aviary Perch Tree.
          if (
            next < 0 &&
            species.avian === 'flier' &&
            tileHasAviaryPerch(world.map, tile) &&
            (world.tick + id * 17) % 128 < 48
          ) {
            cols.state[slot] = AnimalPoseState.Idle;
            cols.targetTile[slot] = -1;
            updateAnimalHeight(world, slot);
            return false;
          }
        }
        if (next < 0) next = this.wander(id, tile);
        if (next < 0) {
          cols.state[slot] = AnimalPoseState.Idle;
          cols.targetTile[slot] = -1;
          updateAnimalHeight(world, slot);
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
    const baseMove = species.avian === 'flier' ? FLIGHT_SPEED : WALK_SPEED;
    const speed = chasing ? CHASE_SPEED : exhibit ? baseMove : baseMove + 16;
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

  /**
   * 3D underwater swimming, smooth gliding turns, sinusoidal depth bobbing, predatory shark
   * cruising, and playful breaching leaps with surface splash rings & audio cues.
   */
  private updateMarine(
    slot: number,
    id: number,
    species: SpeciesDef,
    tile: number,
    exhibit: number,
  ): void {
    const { world, grid } = this;
    const { cols } = world.animals;
    const { map } = world;
    if (map.waterLevel[tile]! <= map.heights[tile]!) {
      cols.state[slot] = AnimalPoseState.Idle;
      cols.targetTile[slot] = -1;
      cols.z[slot] = map.terrainHeightAt(cols.x[slot]!, cols.y[slot]!);
      return;
    }
    // Marine animals stay hydrated continuously while immersed.
    if (cols.thirst[slot]! < 245) cols.thirst[slot] = 250;
    grid.configure(world.exhibits, exhibit, true, true);

    const activeShow = activeShowForExhibit(world, exhibit);
    const isDolphin = species.id === 20;
    const isOrca = species.id === 21;
    const isShark = species.id === 22;
    const isManta = species.id === 23;
    const isBeluga = species.id === 26;
    const isAcrobaticStar = isDolphin || isOrca || isBeluga;

    let next = cols.targetTile[slot]!;
    if (next >= 0 && next !== tile && !(grid.edgeMask(tile) & (1 << cols.heading[slot]!))) {
      next = -1;
    }
    if (next < 0) {
      if (activeShow) {
        // Swim into synchronized formation near the Marine Show Podium & Splash Zone bleachers!
        const stageTiles = showStageWaterTiles(world, activeShow.tile, exhibit);
        if (stageTiles.length > 0) {
          const slotIdx = (id + activeShow.choreographyStep) % stageTiles.length;
          const stageTarget = stageTiles[slotIdx]!;
          if (stageTarget !== tile) {
            const stepTowardStage = grid.nextStep(tile, stageTarget);
            if (stepTowardStage >= 0) next = stepTowardStage;
          }
        }
      }
      if (next < 0) next = this.pickMarineStep(id, tile, cols.heading[slot]!);
      if (next < 0) {
        cols.state[slot] = AnimalPoseState.Idle;
        cols.targetTile[slot] = -1;
        updateAnimalHeight(world, slot);
        return;
      }
      for (let dir = 0; dir < 4; dir++) {
        if (grid.step(tile, dir) === next) {
          cols.heading[slot] = dir;
          break;
        }
      }
    }
    cols.targetTile[slot] = next;

    const tick = world.tick;
    const breachClock = (tick + id * 41) % MARINE_BREACH_CYCLE;
    const isTurtle = species.id === 24;
    const isOctopus = species.id === 25;
    const isReefFish = species.id === 27;
    const sharkProwl = isShark && (tick + id * 53) % MARINE_STALK_CYCLE < MARINE_STALK_WINDOW;
    const octopusJet = isOctopus && (tick + id * 59) % MARINE_STALK_CYCLE < 64;

    // Outside of choreographed shows, Dolphins, Orcas, and Belugas love seeking out a floating Dolphin Jump Ring!
    if (!activeShow && isAcrobaticStar && breachClock < MARINE_BREACH_WINDOW + 32) {
      const ringStep = this.stepTowardJumpRing(tile, exhibit);
      if (ringStep >= 0 && ringStep !== tile && cols.targetTile[slot] !== ringStep) {
        for (let dir = 0; dir < 4; dir++) {
          if (grid.step(tile, dir) === ringStep) {
            cols.heading[slot] = dir;
            cols.targetTile[slot] = ringStep;
            next = ringStep;
            break;
          }
        }
      }
    }

    const targetX = (next % map.width) * TILE_UNITS + TILE_UNITS / 2;
    const targetY = Math.floor(next / map.width) * TILE_UNITS + TILE_UNITS / 2;
    const baseSpeed = isDolphin
      ? 64
      : isShark
        ? 60
        : isOrca
          ? 56
          : isReefFish
            ? 56
            : isBeluga
              ? 54
              : isManta
                ? 44
                : isTurtle
                  ? 36
                  : 34;
    const speed = activeShow
      ? Math.round(baseSpeed * 1.32)
      : sharkProwl
        ? Math.round(baseSpeed * 1.45)
        : octopusJet
          ? Math.round(baseSpeed * 1.42)
          : baseSpeed;
    cols.x[slot] += Math.max(-speed, Math.min(speed, targetX - cols.x[slot]!));
    cols.y[slot] += Math.max(-speed, Math.min(speed, targetY - cols.y[slot]!));
    if (cols.x[slot] === targetX && cols.y[slot] === targetY) cols.targetTile[slot] = -1;

    const curTile = animalTile(world, slot);
    const floorZ = map.terrainHeightAt(cols.x[slot]!, cols.y[slot]!);
    const waterLevel = curTile >= 0 ? map.waterLevel[curTile]! : map.waterLevel[tile]!;
    const surfaceZ = waterLevel * Z_STEP - WATER_SURFACE_INSET;
    const depth = Math.max(0, surfaceZ - floorZ);

    // Choreographed Marine Splash Show: synchronized high-arc leaps, flips, and tail-slaps!
    if (activeShow && activeShow.phase === ShowPhase.Active && depth >= Z_STEP) {
      const elapsed = Math.max(0, SHOW_ACTIVE_TICKS - activeShow.phaseTicks);
      const actTick = elapsed % SHOW_ACT_TICKS;
      const leapWindow = 40;
      cols.enrichment[slot] = Math.min(255, Math.max(cols.enrichment[slot]!, 248));
      if ((tick & 7) === 0) {
        cols.hunger[slot] = Math.min(255, cols.hunger[slot]! + 6);
        cols.happiness[slot] = Math.min(255, cols.happiness[slot]! + 3);
      }
      if (actTick < leapWindow && (isAcrobaticStar || isShark)) {
        const progress = actTick / leapWindow;
        // High dramatic synchronized parabolic breach arc soaring well above the glass tank wall!
        const arc = Math.sin(progress * Math.PI);
        const showPeak = isOrca
          ? Z_STEP * 2.15
          : isDolphin
            ? Z_STEP * 1.85
            : isBeluga
              ? Z_STEP * 1.65
              : Z_STEP * 1.25;
        cols.z[slot] = Math.round(surfaceZ - 10 + arc * showPeak);
        cols.state[slot] = AnimalPoseState.Playing;
        // Mid-air acrobatic flip spin at the apex!
        if (actTick === 18 && isAcrobaticStar) {
          cols.heading[slot] = (cols.heading[slot]! + 2) & 3;
        }
        // Launch & splashdown giant wave plumes!
        if (actTick === 2 || actTick === leapWindow - 3) {
          world.visualEvents.emit(
            tick,
            'splash',
            cols.x[slot]!,
            cols.y[slot]!,
            surfaceZ,
            isOrca ? 3 : 2,
          );
          world.audioEvents.push({
            id: ++world.audioEventSequence,
            type: 'splash',
            x: cols.x[slot]!,
            y: cols.y[slot]!,
            z: surfaceZ,
            intensity: isOrca ? 100 : 88,
          });
        }
        return;
      }
      if (actTick >= leapWindow && actTick < SHOW_ACT_TICKS && isAcrobaticStar) {
        // Dramatic surface tail-slap bob right before the next synchronized jump!
        const tailProgress = (actTick - leapWindow) / (SHOW_ACT_TICKS - leapWindow);
        const bob = Math.sin(tailProgress * Math.PI * 2) * Z_STEP * 0.36;
        cols.z[slot] = Math.round(surfaceZ - 10 + Math.max(0, bob));
        cols.state[slot] = AnimalPoseState.Playing;
        if (actTick === leapWindow + 10) {
          world.visualEvents.emit(tick, 'splash', cols.x[slot]!, cols.y[slot]!, surfaceZ, 2);
        }
        return;
      }
      // Other marine species (Manta Ray, Sea Turtle, Octopus, Reef Fish) glide near the upper glass!
      cols.z[slot] = Math.max(
        floorZ + 12,
        Math.min(surfaceZ - 12, Math.round(floorZ + depth * (0.62 + 0.16 * Math.sin(tick * 0.08)))),
      );
      cols.state[slot] = AnimalPoseState.Playing;
      return;
    }

    const canBreach = depth >= Z_STEP && cols.happiness[slot]! >= 70;
    const breaching =
      canBreach &&
      breachClock < MARINE_BREACH_WINDOW &&
      (isDolphin ||
        isOrca ||
        isBeluga ||
        (isShark && (Math.floor((tick + id * 41) / MARINE_BREACH_CYCLE) & 1) === 0));

    if (breaching) {
      const progress = breachClock / MARINE_BREACH_WINDOW;
      const arc = Math.sin(progress * Math.PI);
      const peak = isOrca
        ? Z_STEP * 1.32
        : isDolphin
          ? Z_STEP * 1.18
          : isBeluga
            ? Z_STEP * 1.15
            : Z_STEP * 0.92;
      cols.z[slot] = Math.round(surfaceZ - 12 + arc * peak);
      cols.state[slot] = AnimalPoseState.Playing;
      cols.enrichment[slot] = Math.min(255, Math.max(cols.enrichment[slot]!, 235));
      if (breachClock < 8 || breachClock >= MARINE_BREACH_WINDOW - 8) {
        world.visualEvents.emit(
          tick,
          'splash',
          cols.x[slot]!,
          cols.y[slot]!,
          surfaceZ,
          isOrca ? 2 : 1,
        );
        world.audioEvents.push({
          id: ++world.audioEventSequence,
          type: 'splash',
          x: cols.x[slot]!,
          y: cols.y[slot]!,
          z: surfaceZ,
          intensity: isOrca ? 1 : isBeluga ? 0.85 : 0.78,
        });
      }
      return;
    }

    if (isManta && breachClock < MARINE_BREACH_WINDOW + 16 && depth >= Z_STEP) {
      // Manta rays perform a hypnotic soaring wing-spread play glide through the upper column.
      const progress = breachClock / (MARINE_BREACH_WINDOW + 16);
      const glideFrac = 0.44 + 0.28 * Math.sin(progress * Math.PI);
      cols.z[slot] = Math.max(
        floorZ + 12,
        Math.min(surfaceZ - 14, Math.round(floorZ + depth * glideFrac)),
      );
      cols.state[slot] = AnimalPoseState.Playing;
      cols.enrichment[slot] = Math.min(255, Math.max(cols.enrichment[slot]!, 235));
      return;
    }

    if (isTurtle && breachClock < MARINE_BREACH_WINDOW + 8 && depth >= Z_STEP) {
      // Green sea turtles glide smoothly up to the surface to take a calm breath before diving.
      const progress = breachClock / (MARINE_BREACH_WINDOW + 8);
      const riseFrac = 0.56 + 0.4 * Math.sin(progress * Math.PI);
      cols.z[slot] = Math.max(
        floorZ + 12,
        Math.min(surfaceZ - 4, Math.round(floorZ + depth * riseFrac)),
      );
      cols.state[slot] = AnimalPoseState.Playing;
      cols.enrichment[slot] = Math.min(255, Math.max(cols.enrichment[slot]!, 235));
      return;
    }

    if (isOctopus && breachClock < MARINE_BREACH_WINDOW + 16 && depth >= Z_STEP) {
      // Giant Pacific octopuses billow into mid-water with dramatic color-shift & tentacle flair.
      const progress = breachClock / (MARINE_BREACH_WINDOW + 16);
      const billowFrac = 0.34 + 0.34 * Math.sin(progress * Math.PI);
      cols.z[slot] = Math.max(
        floorZ + 12,
        Math.min(surfaceZ - 14, Math.round(floorZ + depth * billowFrac)),
      );
      cols.state[slot] = AnimalPoseState.Playing;
      cols.enrichment[slot] = Math.min(255, Math.max(cols.enrichment[slot]!, 238));
      return;
    }

    if (isReefFish && breachClock < MARINE_BREACH_WINDOW + 12 && depth >= Z_STEP) {
      // Tropical reef fish schools swirl upward in a shimmering synchronized bait-ball dance.
      const progress = breachClock / (MARINE_BREACH_WINDOW + 12);
      const swirlFrac = 0.42 + 0.3 * Math.sin(progress * Math.PI);
      cols.z[slot] = Math.max(
        floorZ + 12,
        Math.min(surfaceZ - 12, Math.round(floorZ + depth * swirlFrac)),
      );
      cols.state[slot] = AnimalPoseState.Playing;
      cols.enrichment[slot] = Math.min(255, Math.max(cols.enrichment[slot]!, 235));
      return;
    }

    // Smooth 3D vertical cruising depth wave across the tank water column.
    const freq = isDolphin
      ? 0.044
      : isReefFish
        ? 0.052
        : isShark
          ? 0.036
          : isBeluga
            ? 0.032
            : isOrca
              ? 0.031
              : isTurtle
                ? 0.022
                : isOctopus
                  ? 0.028
                  : 0.026;
    const centerFrac = isDolphin
      ? 0.64
      : isBeluga
        ? 0.58
        : isOrca
          ? 0.56
          : isShark
            ? sharkProwl
              ? 0.54
              : 0.46
            : isTurtle
              ? 0.5
              : isReefFish
                ? 0.46
                : isOctopus
                  ? 0.3
                  : 0.38;
    const amp = isTurtle ? 0.22 : isManta || isReefFish ? 0.2 : 0.17;
    const bobFrac = centerFrac + amp * Math.sin(tick * freq + id * 1.73);
    cols.z[slot] = Math.max(
      floorZ + 12,
      Math.min(surfaceZ - 14, Math.round(floorZ + depth * bobFrac)),
    );
    cols.state[slot] =
      sharkProwl || octopusJet ? AnimalPoseState.Stalking : AnimalPoseState.Walking;
  }

  /** Finds a first step toward any floating Dolphin Jump Ring inside the tank, or -1 if none. */
  private stepTowardJumpRing(tile: number, exhibit: number): number {
    const tiles = this.world.exhibits.tiles?.(exhibit);
    if (!tiles || tiles.length === 0) return -1;
    const { map } = this.world;
    let ringTile = -1;
    for (const candidate of tiles) {
      for (let e = map.firstElement(candidate); e >= 0; e = map.nextElement(e)) {
        if (
          isSceneryAnchor(map.elType[e]!, map.elFlags[e]!) &&
          map.elData[e] === SceneryItem.DolphinJumpRing
        ) {
          ringTile = candidate;
          break;
        }
      }
      if (ringTile >= 0) break;
    }
    if (ringTile < 0 || ringTile === tile) return ringTile;
    return this.grid.nextStep(tile, ringTile);
  }

  /** Forward-biased fluid cruising choice so marine animals glide gracefully around tanks. */
  private pickMarineStep(id: number, tile: number, heading: number): number {
    const { world, grid } = this;
    const mask = grid.edgeMask(tile);
    if (mask === 0) return -1;
    const forward = heading & 3;
    const roll = animalRoll(world.seed, world.tick, id, 0x517cc1b7);
    const left = (forward + 3) & 3;
    const right = (forward + 1) & 3;
    const back = (forward + 2) & 3;
    // Prefer straight cruising ~68% of the time when open, otherwise smoothly bank left/right.
    const turnFirst = (roll & 7) >= 5;
    const firstTurn = (roll & 8) === 0 ? left : right;
    const secondTurn = (roll & 8) === 0 ? right : left;
    const order = turnFirst
      ? [firstTurn, forward, secondTurn, back]
      : [forward, firstTurn, secondTurn, back];
    for (const dir of order) {
      if (mask & (1 << dir)) return grid.step(tile, dir);
    }
    return -1;
  }
}
