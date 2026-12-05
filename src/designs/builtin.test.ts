import { describe, expect, it } from 'vitest';
import { Simulation } from '../sim/core/simulation';
import { RideMode } from '../sim/rides/ride-modes';
import { RIDE_CATALOG, RideType } from '../sim/rides/ride-types';
import { RideState } from '../sim/rides/ride-store';
import { getRideRatings } from '../sim/rides/ride-operations';
import { TEST_TIMEOUT_TICKS } from '../sim/rides/coaster-system';
import { findScenario, STARTER_ID } from '../sim/scenario/catalog';
import { prepareScenarioPark } from '../sim/scenario/scenario-layout';
import { buildApron, ownedBounds } from '../sim/scenario/scenario-map';
import { flatOwnedSim, GROUND } from '../sim/rides/coaster-fixtures';
import { BUILTIN_DESIGNS, BUILTIN_RATINGS } from './builtin';
import { designRefusal, designSiteProblem, planDesign } from './planner';
import { placeBuiltInDesign } from './design-fixtures';

const MAX_COMPACT_LONG_SIDE = 24;
const MAX_COMPACT_SHORT_SIDE = 17;
const MAX_SAFE_INTENSITY = 980;

function footprintDimensions(design: (typeof BUILTIN_DESIGNS)[number]): [number, number] {
  const plan = planDesign(design, 0, { x: 0, y: 0, level: GROUND, dir: 0 });
  const pts: [number, number][] = [...plan.tiles];
  for (const cmd of plan.commands) {
    if (cmd.type === 'placeRideEntrance' || cmd.type === 'placeRideExit') {
      pts.push([cmd.x, cmd.y]);
    }
  }
  const xs = pts.map(([x]) => x);
  const ys = pts.map(([, y]) => y);
  const w = Math.max(...xs) - Math.min(...xs) + 1;
  const h = Math.max(...ys) - Math.min(...ys) + 1;
  return [w, h];
}

describe('curated built-in coaster and water ride catalog', () => {
  it('ships 14-16 compact coasters plus 2 compact water rides covering core families', () => {
    const coasters = BUILTIN_DESIGNS.filter((d) => RIDE_CATALOG[d.rideType].category === 'coaster');
    const water = BUILTIN_DESIGNS.filter((d) => RIDE_CATALOG[d.rideType].category === 'water');
    expect(coasters.length).toBeGreaterThanOrEqual(14);
    expect(coasters.length).toBeLessThanOrEqual(16);
    expect(water).toHaveLength(2);
    expect(water.map((d) => d.rideType)).toEqual([RideType.LogFlume, RideType.RiverRapids]);
    expect(new Set(BUILTIN_DESIGNS.map((d) => d.name)).size).toBe(BUILTIN_DESIGNS.length);

    expect(
      BUILTIN_DESIGNS.filter((d) => d.rideType === RideType.WoodenCoaster).length,
    ).toBeGreaterThanOrEqual(2);
    expect(
      BUILTIN_DESIGNS.filter((d) => d.rideType === RideType.SteelLoopingCoaster).length,
    ).toBeGreaterThanOrEqual(2);
    expect(
      BUILTIN_DESIGNS.filter((d) => d.rideType === RideType.NightTalon).length,
    ).toBeGreaterThanOrEqual(2);
    expect(BUILTIN_DESIGNS.some((d) => d.rideMode === RideMode.Shuttle)).toBe(true);

    for (const type of [
      RideType.WildMouseCoaster,
      RideType.QuarryRunner,
      RideType.JuniorRollerCoaster,
      RideType.CopperCoil,
      RideType.IronVortex,
      RideType.HorizonGiant,
      RideType.CanopySwing,
      RideType.Highstep,
      RideType.AlpineSled,
    ]) {
      expect(
        BUILTIN_DESIGNS.some((d) => d.rideType === type),
        RIDE_CATALOG[type].name,
      ).toBe(true);
    }

    expect(
      BUILTIN_DESIGNS.filter((d) => d.rideType === RideType.PocketPutt).length,
    ).toBeGreaterThanOrEqual(2);
    expect(
      BUILTIN_DESIGNS.filter((d) => d.rideType === RideType.GoKarts).length,
    ).toBeGreaterThanOrEqual(3);
  });

  it('keeps every built-in design compact enough to fit inside Starter Park', () => {
    const starter = findScenario(STARTER_ID)!;
    const owned = ownedBounds(starter.mapWidth, starter.mapHeight, starter.land);
    const apron = buildApron(
      starter.mapWidth,
      starter.mapHeight,
      starter.entrance!.side,
      starter.terrain!,
      starter.land,
    );
    const ownedW = owned.x1 - owned.x0 + 1;
    const ownedH = owned.y1 - owned.y0 + 1;
    const apronW = apron.x1 - apron.x0 + 1;
    const apronH = apron.y1 - apron.y0 + 1;

    const starterSim = new Simulation({
      seed: starter.seed,
      width: starter.mapWidth,
      height: starter.mapHeight,
    });
    prepareScenarioPark(starterSim.world, starter);

    for (const design of BUILTIN_DESIGNS) {
      expect(designRefusal(design), design.name).toBeNull();
      const [w, h] = footprintDimensions(design);
      const longSide = Math.max(w, h);
      const shortSide = Math.min(w, h);
      expect(longSide, `${design.name} (${w}x${h})`).toBeLessThanOrEqual(MAX_COMPACT_LONG_SIDE);
      expect(shortSide, `${design.name} (${w}x${h})`).toBeLessThanOrEqual(MAX_COMPACT_SHORT_SIDE);
      expect(longSide, `${design.name} fits Starter Park apron`).toBeLessThanOrEqual(
        Math.max(apronW, apronH),
      );
      expect(shortSide, `${design.name} fits Starter Park apron`).toBeLessThanOrEqual(
        Math.min(apronW, apronH),
      );
      expect(w, `${design.name} fits Starter Park owned width`).toBeLessThanOrEqual(ownedW);
      expect(h, `${design.name} fits Starter Park owned height`).toBeLessThanOrEqual(ownedH);

      // Verify a valid placement site exists inside Starter Park's owned land.
      const basePlan = planDesign(design, 0, { x: 0, y: 0, level: 4, dir: 0 });
      const xs = basePlan.tiles.map(([x]) => x);
      const ys = basePlan.tiles.map(([, y]) => y);
      const ax = owned.x0 - Math.min(...xs) + 1;
      const ay = owned.y0 - Math.min(...ys) + 1;
      const placed = planDesign(design, 0, { x: ax, y: ay, level: 4, dir: 0 });
      expect(designSiteProblem(placed, starterSim.world.map), design.name).toBeNull();
    }
  });

  it('guarantees safe intensity (< 9.8) and strong excitement on every built-in design', () => {
    for (const design of BUILTIN_DESIGNS) {
      const ratings = BUILTIN_RATINGS[design.name];
      expect(ratings, `${design.name} has measured ratings`).toBeDefined();
      expect(ratings!.intensity, `${design.name} intensity`).toBeLessThan(MAX_SAFE_INTENSITY);
      if (design.rideType === RideType.JuniorRollerCoaster) {
        expect(ratings!.excitement, design.name).toBeGreaterThanOrEqual(480);
        expect(ratings!.intensity, design.name).toBeLessThan(450);
      } else {
        expect(ratings!.excitement, design.name).toBeGreaterThanOrEqual(520);
      }
    }
  });

  it('produces real trough splashes for the built-in water ride designs', () => {
    for (const design of BUILTIN_DESIGNS.filter(
      (d) => RIDE_CATALOG[d.rideType].category === 'water',
    )) {
      const sim = flatOwnedSim();
      const rideId = placeBuiltInDesign(sim, design, 0);
      const slot = sim.world.rides.idToSlot[rideId];
      const splashes = new Set<number>();
      for (
        let tick = 0;
        tick <= TEST_TIMEOUT_TICKS && sim.world.rides.cols.state[slot] === RideState.Testing;
        tick++
      ) {
        sim.step();
        for (const ev of sim.world.visualEvents.recent(sim.world.tick)) {
          if (ev.kind === 'splash') splashes.add(ev.id);
        }
      }
      expect(splashes.size, `${design.name} splash events`).toBeGreaterThanOrEqual(2);
      expect(getRideRatings(sim.world, rideId)).toEqual(BUILTIN_RATINGS[design.name]);
    }
  });
});
