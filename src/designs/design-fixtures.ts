import type { Simulation } from '../sim/core/simulation';
import { createCoaster, GROUND } from '../sim/rides/coaster-fixtures';
import type { TrackDesign } from './format';
import { planDesign } from './planner';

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
