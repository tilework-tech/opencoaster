import { TILE_SHIFT, TILE_UNITS, Z_STEP } from '../core/constants';
import type { World } from '../core/world';
import { AnimalFlag } from './animal-store';
import type { AnimalSex } from './animal-store';
import { AnimalPoseState } from './animal-presentation';
import { aviaryAltitudeOffset } from './aviary';
import { SPECIES_BY_ID } from './species';
import type { SpeciesDef } from './species';

export function animalTile(world: World, slot: number): number {
  const { x, y } = world.animals.cols;
  const col = x[slot] >> TILE_SHIFT;
  const row = y[slot] >> TILE_SHIFT;
  return col >= 0 && col < world.map.width && row >= 0 && row < world.map.height
    ? row * world.map.width + col
    : -1;
}

export function animalEscapePower(world: World, slot: number): number {
  const { cols } = world.animals;
  const power = SPECIES_BY_ID[cols.species[slot]]?.power ?? 0;
  return cols.flags[slot] & AnimalFlag.Juvenile ? power >> 1 : power;
}

export function updateAnimalHeight(world: World, slot: number): void {
  const { x, y, z, species } = world.animals.cols;
  const tile = animalTile(world, slot);
  const land = world.map.terrainHeightAt(x[slot], y[slot]);
  const def = SPECIES_BY_ID[species[slot]];
  if (def?.marine) {
    const waterLevel = tile >= 0 ? world.map.waterLevel[tile]! : 0;
    const surface = waterLevel * Z_STEP - 32;
    if (waterLevel > world.map.heights[tile]! && surface > land) {
      const depth = surface - land;
      // Default mid-upper swim elevation when first placed; AnimalMovement modulates 3D bob & breach.
      const fraction = def.id === 23 ? 0.38 : def.id === 22 ? 0.48 : 0.62;
      z[slot] = Math.max(land + 10, Math.min(surface - 12, Math.round(land + depth * fraction)));
      return;
    }
  }
  const surface = def?.swims
    ? Math.max(land, (tile >= 0 ? world.map.waterLevel[tile]! : 0) * Z_STEP)
    : land;
  const air = def?.avian ? aviaryAltitudeOffset(world, slot, tile, def) : 0;
  z[slot] = surface + air;
}

export function placeAnimal(world: World, slot: number, exhibit: number, tile: number): void {
  const { cols } = world.animals;
  cols.exhibit[slot] = exhibit;
  if (exhibit) cols.escapeExhibit[slot] = 0;
  cols.x[slot] = (tile % world.map.width) * TILE_UNITS + TILE_UNITS / 2;
  cols.y[slot] = Math.floor(tile / world.map.width) * TILE_UNITS + TILE_UNITS / 2;
  cols.targetTile[slot] = -1;
  cols.state[slot] = AnimalPoseState.Idle;
  updateAnimalHeight(world, slot);
}

/** The maximum number of additional animals this group and habitat can support. */
export function availableAnimalSpace(world: World, species: SpeciesDef, exhibit: number): number {
  if (!exhibit || world.exhibitMetadata.get(exhibit)?.quarantined) return 0;
  const area =
    world.exhibits.tiles?.(exhibit).length ?? world.exhibits.composition(exhibit)?.area ?? 0;
  const { cols, count } = world.animals;
  let groupSize = 0;
  let areaUsed = 0;
  for (let slot = 0; slot < count; slot++) {
    if (cols.exhibit[slot] !== exhibit) continue;
    if (cols.species[slot] === species.id) groupSize++;
    areaUsed += SPECIES_BY_ID[cols.species[slot]]?.habitat.tilesPerAnimal ?? 0;
  }
  return Math.max(
    0,
    Math.min(
      species.groupSize[1] - groupSize,
      Math.floor((area - areaUsed) / species.habitat.tilesPerAnimal),
    ),
  );
}

export function arrivalTile(world: World, exhibit: number, marine = false): number {
  const { map, exhibits } = world;
  const canPlace = (tile: number) =>
    tile >= 0 &&
    tile < map.heights.length &&
    (marine
      ? map.waterLevel[tile]! > map.heights[tile]!
      : map.waterLevel[tile]! <= map.heights[tile]!) &&
    exhibits.exhibitOf(tile) === exhibit;
  const preferred = (tile: number) => canPlace(tile) && !map.isWalkable(tile);
  const anchor = world.exhibitMetadata.get(exhibit)?.anchorTile;
  if (anchor !== undefined && preferred(anchor)) return anchor;
  const tiles = exhibits.tiles?.(exhibit);
  if (tiles) {
    const clear = tiles.find(preferred);
    if (clear !== undefined) return clear;
    if (anchor !== undefined && canPlace(anchor)) return anchor;
    return tiles.find(canPlace) ?? -1;
  }
  if (anchor !== undefined && canPlace(anchor)) return anchor;
  let fallback = -1;
  for (let tile = 0; tile < map.heights.length; tile++) {
    if (preferred(tile)) return tile;
    if (fallback < 0 && canPlace(tile)) fallback = tile;
  }
  return fallback;
}

export function spawnAnimal(
  world: World,
  species: SpeciesDef,
  exhibit: number,
  tile: number,
  sex: AnimalSex,
  flags: number,
): number {
  const { animals } = world;
  const slot = animals.spawn();
  if (slot < 0) return -1;
  const { cols } = animals;
  cols.species[slot] = species.id;
  cols.sex[slot] = sex;
  cols.ageDays[slot] = flags & AnimalFlag.Juvenile ? 0 : species.maturityAgeDays;
  cols.flags[slot] = flags;
  cols.health[slot] = 255;
  cols.hunger[slot] = 225;
  cols.thirst[slot] = 225;
  cols.rest[slot] = 220;
  cols.social[slot] = 210;
  cols.space[slot] = 210;
  cols.privacy[slot] = 210;
  cols.enrichment[slot] = 210;
  cols.happiness[slot] = 210;
  cols.happinessTarget[slot] = 210;
  placeAnimal(world, slot, exhibit, tile);
  return slot;
}
