import { DEFAULT_MAP_SIZE } from '../sim/core/constants';
import { Simulation } from '../sim/core/simulation';
import { addSpawnAtCorner } from '../sim/integration/fixtures';
import { OWNED } from '../sim/map/tile-map';
import { createCoaster, GROUND } from '../sim/rides/coaster-fixtures';
import type { TrackDesign } from './format';
import { planDesign } from './planner';

/** A level park with the usable width of the starting Sandbox parcel. */
export function flatLargeDesignPark(): Simulation {
  const size = DEFAULT_MAP_SIZE / 2;
  const sim = new Simulation({ seed: 1, width: size, height: size, maxGuests: 100 });
  const { world } = sim;
  world.map.waterLevel.fill(0);
  world.map.fillFlat(GROUND);
  world.map.ownership.fill(OWNED);
  world.economy.cash = 5_000_000;
  addSpawnAtCorner(world);
  return sim;
}

/** Fit the rotated footprint inside a flat test park before issuing normal build commands. */
export function placeBuiltInDesign(sim: Simulation, design: TrackDesign, dir = 0): number {
  const { tiles } = planDesign(design, 0, { x: 0, y: 0, level: GROUND, dir });
  const xs = tiles.map(([x]) => x);
  const ys = tiles.map(([, y]) => y);
  const x = Math.ceil((sim.world.map.width - Math.min(...xs) - Math.max(...xs)) / 2);
  const y = Math.ceil((sim.world.map.height - Math.min(...ys) - Math.max(...ys)) / 2);
  const rideId = createCoaster(sim, design.rideType, x, y);
  for (const command of planDesign(design, rideId, { x, y, level: GROUND, dir }).commands) {
    sim.enqueue(command);
    sim.step();
  }
  return rideId;
}
