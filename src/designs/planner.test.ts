import { describe, expect, it } from 'vitest';
import { createCoaster, flatOwnedSim, GROUND } from '../sim/rides/coaster-fixtures';
import { RIDE_CATALOG, RideType } from '../sim/rides/ride-types';
import { RideState } from '../sim/rides/ride-store';
import { PieceMode } from '../sim/track/track-types';
import type { Simulation } from '../sim/core/simulation';
import { BUILTIN_DESIGNS } from './builtin';
import { designCost, designRefusal, planDesign } from './planner';
import type { DesignAnchor } from './planner';
import type { TrackDesign } from './format';

const CENTRE = 24;

function place(sim: Simulation, design: TrackDesign, anchor: DesignAnchor): number {
  const rideId = createCoaster(sim, design.rideType, anchor.x, anchor.y);
  for (const command of planDesign(design, rideId, anchor).commands) {
    sim.enqueue(command);
    sim.step();
  }
  return rideId;
}

function rideState(sim: Simulation, rideId: number) {
  const slot = sim.world.rides.idToSlot[rideId]!;
  return {
    closed: sim.world.track.closed[rideId],
    entrance: sim.world.rides.cols.entrancePlaced[slot],
    exit: sim.world.rides.cols.exitPlaced[slot],
    state: sim.world.rides.cols.state[slot],
  };
}

describe('built-in coaster designs', () => {
  it('ships a starter pack covering every coaster family the base game opens with', () => {
    expect(BUILTIN_DESIGNS.length).toBeGreaterThanOrEqual(8);
    const families = new Set(BUILTIN_DESIGNS.map((d) => d.rideType));
    for (const type of [
      RideType.WoodenCoaster,
      RideType.SteelLoopingCoaster,
      RideType.JuniorRollerCoaster,
      RideType.WildMouseCoaster,
    ]) {
      expect(families.has(type), RIDE_CATALOG[type].name).toBe(true);
    }
    expect(new Set(BUILTIN_DESIGNS.map((d) => d.name)).size).toBe(BUILTIN_DESIGNS.length);
  });

  it.each(BUILTIN_DESIGNS.map((d) => [d.name, d] as const))(
    '%s builds as a complete circuit with an entrance and exit, then runs its test',
    (_name, design) => {
      expect(designRefusal(design)).toBeNull();
      const sim = flatOwnedSim();
      const rideId = place(sim, design, { x: CENTRE, y: CENTRE, level: GROUND, dir: 0 });
      expect(rideState(sim, rideId)).toEqual({
        closed: 1,
        entrance: 1,
        exit: 1,
        state: RideState.Testing,
      });
    },
  );

  it.each(BUILTIN_DESIGNS.map((d) => [d.name, d] as const))(
    '%s builds the same way facing each of the four directions',
    (_name, design) => {
      for (const dir of [1, 2, 3]) {
        const sim = flatOwnedSim();
        const rideId = place(sim, design, { x: CENTRE, y: CENTRE, level: GROUND, dir });
        expect(rideState(sim, rideId), `dir ${dir}`).toEqual({
          closed: 1,
          entrance: 1,
          exit: 1,
          state: RideState.Testing,
        });
      }
    },
  );

  it('quotes the price of the ride and its track', () => {
    for (const design of BUILTIN_DESIGNS) {
      const sim = flatOwnedSim();
      const before = sim.world.economy.cash;
      place(sim, design, { x: CENTRE, y: CENTRE, level: GROUND, dir: 0 });
      expect(before - sim.world.economy.cash, design.name).toBe(designCost(design));
    }
  });
});

describe('design compatibility', () => {
  const looping = (rideType: RideType): TrackDesign => ({
    name: 'Loop Test',
    rideType,
    pieces: [
      { piece: 'station', mode: PieceMode.Normal },
      { piece: 'verticalLoopRight', mode: PieceMode.Normal },
    ],
  });

  it('accepts a design on a ride type that can build every piece', () => {
    expect(designRefusal(looping(RideType.SteelLoopingCoaster))).toBeNull();
  });

  it('refuses a ride type that has no track', () => {
    expect(
      designRefusal(looping(RideType.SteelLoopingCoaster), RideType.MerryGoRound),
    ).not.toBeNull();
  });

  it('names the first piece a ride type cannot build', () => {
    expect(designRefusal(looping(RideType.JuniorRollerCoaster))).toMatch(/loop/i);
    expect(designRefusal(looping(RideType.SteelLoopingCoaster), RideType.WoodenCoaster)).toMatch(
      /loop/i,
    );
  });
});
