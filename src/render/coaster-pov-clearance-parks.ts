import { MAX_GUESTS, MAX_LITTER, MAX_STAFF, MAX_VEHICLES, TILE_UNITS } from '../sim/core/constants';
import { Simulation } from '../sim/core/simulation';
import { World } from '../sim/core/world';
import { SCENERY_CATALOG } from '../sim/map/scenery';
import { OWNED } from '../sim/map/tile-map';
import { RideType } from '../sim/rides/ride-types';
import { findScenario } from '../sim/scenario/catalog';
import { BUILTIN_DESIGNS } from '../designs/builtin';
import { planDesign } from '../designs/planner';
import { prepareScenarioPark } from '../sim/scenario/scenario-layout';
import { MAX_ANIMALS } from '../sim/zoo/animal-store';
import { deserialize } from '../save/save';
import { extractMapData } from '../worker/map-data';
import {
  createSnapshot,
  SNAPSHOT_RIDE_CAPACITY,
  SNAPSHOT_STRIDE,
  writeSnapshot,
  type Snapshot,
} from '../worker/snapshot';
import type { MapData } from './renderer';

/**
 * Parks the Coaster Cam clearance audit runs on, built the same way in tests (Node) and in the
 * `pov-clearance-fixture.html` dev page (browser).
 */

/** Trailer parks (tilework-tech/sales `videos/opencoaster-launch/parks`, Save v62). */
export const POV_CLEARANCE_TRAILER_PARKS = [
  'autumn-fairground',
  'desert',
  'forest-golden',
  'medieval',
  'tropical',
  'tundra',
  'zoo',
] as const;

/** Built-in scenarios that ship prebuilt coasters among dense scenery. */
export const POV_CLEARANCE_SCENARIOS = [
  'emerald-lakefront',
  'everbloom-manor',
  'sunspire-dunes',
] as const;

export interface PovClearancePark {
  snapshot: Snapshot;
  map: MapData;
  world: World;
}

export function capturePovClearancePark(world: World): PovClearancePark {
  const snapshot = createSnapshot({
    guests: MAX_GUESTS,
    staff: MAX_STAFF,
    animals: MAX_ANIMALS,
    vehicles: MAX_VEHICLES,
    litter: MAX_LITTER,
    rides: SNAPSHOT_RIDE_CAPACITY,
    mapTiles: world.map.width * world.map.height,
  });
  writeSnapshot(world, snapshot);
  return { snapshot, map: extractMapData(world.map), world };
}

/** Loads a save and runs a few ticks so trains are dispatched and car rows exist. */
export function povClearanceParkFromSave(bytes: Uint8Array): PovClearancePark {
  const world = deserialize(bytes);
  const sim = new Simulation(world);
  for (let i = 0; i < 4; i++) sim.step();
  return capturePovClearancePark(world);
}

/**
 * Canyon Bore driven through an independently raised block: sheer cliffs on both sides, so the
 * track meets each cliff face at rail height and runs underground between them.
 */
export function povClearanceCanyonBorePark(): PovClearancePark {
  const sim = new Simulation({ seed: 73, width: 64, height: 64 });
  const { world } = sim;
  const m = world.map;
  m.fillFlat(4);
  m.waterLevel.fill(0);
  m.ownership.fill(OWNED);
  world.economy.cash = 10_000_000;
  for (let y = 30; y <= 33; y++)
    for (let x = 30; x <= 34; x++) m.setTileElevation(y * m.width + x, 7, 0);
  const design = BUILTIN_DESIGNS.find((d) => d.name === 'Canyon Bore')!;
  world.research.unlocked.add(design.rideType);
  sim.enqueue({ type: 'createRide', rideType: design.rideType, x: 34, y: 26, dir: 0 });
  sim.applyPendingCommands();
  const id = world.rides.slotToId[0]!;
  for (const cmd of planDesign(design, id, { x: 34, y: 26, level: 4, dir: 0 }).commands) {
    sim.enqueue(cmd);
    sim.applyPendingCommands();
  }
  if (world.track.pieces.count !== design.pieces.length)
    throw new Error('Canyon Bore did not build completely');
  return capturePovClearancePark(world);
}

export function povClearanceScenarioPark(id: string): PovClearancePark {
  const def = findScenario(id);
  if (!def) throw new Error(`unknown scenario ${id}`);
  const world = new World({ seed: def.seed, width: def.mapWidth, height: def.mapHeight });
  prepareScenarioPark(world, def);
  const sim = new Simulation(world);
  for (let i = 0; i < 4; i++) sim.step();
  return capturePovClearancePark(world);
}

/**
 * Stress park: places every catalog scenery item (and a food stall on every ninth tile) through
 * the sim's own placement rules on the free tiles beside and under the save's coasters.
 */
export function povClearanceStressPark(bytes: Uint8Array): PovClearancePark {
  const world = deserialize(bytes);
  const sim = new Simulation(world);
  world.economy.cash = 1_000_000_000;
  world.map.ownership.fill(OWNED);
  const snap = capturePovClearancePark(world).snapshot;
  const tiles = new Set<number>();
  const W = world.map.width;
  for (let i = 0; i < snap.tracks.count; i++) {
    const tx = Math.floor(snap.tracks.data[i * SNAPSHOT_STRIDE]! / TILE_UNITS);
    const ty = Math.floor(snap.tracks.data[i * SNAPSHOT_STRIDE + 1]! / TILE_UNITS);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const x = tx + dx;
        const y = ty + dy;
        if (x > 1 && y > 1 && x < W - 2 && y < world.map.height - 2) tiles.add(y * W + x);
      }
  }
  const items = SCENERY_CATALOG.filter((d) => !d.rideOnly).map((d) => d.id);
  let k = 0;
  for (const t of [...tiles].sort((a, b) => a - b)) {
    const x = t % W;
    const y = Math.floor(t / W);
    if (k % 9 === 4) {
      sim.enqueue({ type: 'createRide', rideType: RideType.BurgerStall, x, y, dir: 0 });
    } else {
      for (let tries = 0; tries < 6; tries++) {
        sim.enqueue({ type: 'placeScenery', x, y, item: items[(k + tries * 37) % items.length]! });
      }
    }
    sim.applyPendingCommands();
    k++;
  }
  for (let i = 0; i < 4; i++) sim.step();
  return capturePovClearancePark(world);
}
