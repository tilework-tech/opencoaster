import { describe, expect, it } from 'vitest';
import { Simulation } from '../core/simulation';
import { FeedbackDomain } from '../core/feedback';
import { rideFootprintTiles } from '../rides/ride-footprint';
import { RIDE_CATALOG, RideType } from '../rides/ride-types';
import {
  buildCircuit,
  createCoaster,
  flatOwnedSim,
  GROUND,
  STATION_X,
  STATION_Y,
} from '../rides/coaster-fixtures';
import { LandAction, LandResult, applyLand, planLand } from './land-tool';
import { LAND_HEIGHT_STEP_COST_CENTS } from './land';
import { ElementType, OWNED } from './tile-map';
import { isTreeScenery, placeScenery, SCENERY_CATALOG, SceneryItem } from './scenery';
import { placePath } from './paths';
import { guestAt } from '../integration/fixtures';
import { RideState } from '../rides/ride-store';
import { deserialize, SAVE_VERSION, serialize } from '../../save/save';
import { allWorldViews, withoutColumns } from '../../save/legacy-save-fixtures';

function sim(): Simulation {
  const s = new Simulation({ seed: 3, width: 32, height: 32, maxGuests: 10 });
  s.world.map.waterLevel.fill(0);
  s.world.map.fillFlat(4);
  s.world.map.ownership.fill(OWNED);
  return s;
}

const edit = (s: Simulation, e: Parameters<typeof planLand>[1]) => planLand(s.world, e);

describe('land tool planning', () => {
  it('previews exactly the corners and tiles an edge selection changes, without touching the map', () => {
    const s = sim();
    const revision = s.world.map.revision;
    const plan = edit(s, {
      action: LandAction.Raise,
      x: 8,
      y: 8,
      width: 1,
      height: 1,
      corners: 0b0011,
    });
    expect(plan.result).toBe(LandResult.Ok);
    expect(plan.vertices.length).toBe(2);
    expect(plan.costCents).toBe(2 * LAND_HEIGHT_STEP_COST_CENTS);
    expect(s.world.map.revision).toBe(revision);
    expect(s.world.map.slope[s.world.map.index(8, 8)]).toBe(0);
  });

  it('applies a corner raise through the command queue and charges for it', () => {
    const s = sim();
    const cash = s.world.economy.cash;
    s.enqueue({ type: 'raiseLand', x: 8, y: 8, width: 1, height: 1, corners: 0b0100 });
    s.step();
    expect(s.world.map.slope[s.world.map.index(8, 8)]).toBe(0b0100);
    expect(cash - s.world.economy.cash).toBe(LAND_HEIGHT_STEP_COST_CENTS);
  });

  it('flattens a hilly area to the height of the anchor tile', () => {
    const s = sim();
    for (let k = 0; k < 3; k++) s.enqueue({ type: 'raiseLand', x: 10, y: 10, width: 1, height: 1 });
    s.step();
    s.enqueue({ type: 'flattenLand', x: 8, y: 8, width: 5, height: 5, anchorX: 8, anchorY: 8 });
    s.step();
    const m = s.world.map;
    for (let y = 8; y < 13; y++)
      for (let x = 8; x < 13; x++) {
        expect(m.heights[m.index(x, y)]).toBe(m.heights[m.index(8, 8)]);
        expect(m.slope[m.index(x, y)]).toBe(0);
      }
  });

  it('flatten can raise a hollow up to the anchor height', () => {
    const s = sim();
    s.enqueue({ type: 'lowerLand', x: 10, y: 10, width: 1, height: 1 });
    s.step();
    s.enqueue({ type: 'flattenLand', x: 9, y: 9, width: 3, height: 3, anchorX: 5, anchorY: 5 });
    s.step();
    const m = s.world.map;
    expect(m.heights[m.index(10, 10)]).toBe(4);
    expect(m.slope[m.index(10, 10)]).toBe(0);
  });

  it('smoothing shaves a spike without leaving a cliff', () => {
    const s = sim();
    s.enqueue({ type: 'raiseLand', x: 10, y: 10, width: 1, height: 1 });
    s.step();
    s.enqueue({ type: 'smoothLand', x: 9, y: 9, width: 3, height: 3 });
    s.step();
    const m = s.world.map;
    expect(m.heights[m.index(10, 10)]).toBe(4);
  });

  it('acts on owned tiles of the selection and refuses a selection with none', () => {
    const s = sim();
    s.world.map.ownership[s.world.map.index(9, 8)] = 0;
    const part = edit(s, { action: LandAction.Raise, x: 8, y: 8, width: 2, height: 1 });
    expect(part.result).toBe(LandResult.Ok);
    expect(part.tiles).toContain(s.world.map.index(8, 8));
    s.world.map.ownership[s.world.map.index(8, 8)] = 0;
    expect(edit(s, { action: LandAction.Raise, x: 8, y: 8, width: 2, height: 1 }).result).toBe(
      LandResult.NotOwned,
    );
  });

  it('refuses to raise or lower beyond the height limits', () => {
    const s = sim();
    s.world.map.fillFlat(0);
    expect(edit(s, { action: LandAction.Lower, x: 8, y: 8, width: 1, height: 1 }).result).toBe(
      LandResult.TooLow,
    );
    s.world.map.fillFlat(31);
    expect(edit(s, { action: LandAction.Raise, x: 8, y: 8, width: 1, height: 1 }).result).toBe(
      LandResult.TooHigh,
    );
  });

  it('refuses when the player cannot pay and reports the reason', () => {
    const s = sim();
    s.world.economy.cash = 100;
    s.enqueue({ type: 'raiseLand', x: 8, y: 8, width: 1, height: 1 });
    s.step();
    expect(s.world.map.heights[s.world.map.index(8, 8)]).toBe(4);
    expect(s.world.feedback.domain).toBe(FeedbackDomain.Land);
    expect(s.world.feedback.code).toBe(LandResult.InsufficientFunds);
  });

  it('refuses to raise terrain into scenery', () => {
    const s = sim();
    s.enqueue({ type: 'placeScenery', x: 8, y: 8, item: SceneryItem.OakTree });
    s.step();
    const cash = s.world.economy.cash;
    s.enqueue({ type: 'raiseLand', x: 8, y: 8, width: 1, height: 1 });
    s.step();
    expect(s.world.map.heights[s.world.map.index(8, 8)]).toBe(4);
    expect(s.world.economy.cash).toBe(cash);
    let scenery = 0;
    const m = s.world.map;
    for (let e = m.firstElement(m.index(8, 8)); e >= 0; e = m.nextElement(e)) scenery++;
    expect(scenery).toBe(1);
  });
});

describe('land tool and structures', () => {
  it('refuses to change land under every tile of a flat ride and under tiles it would tilt', () => {
    for (const dir of [0, 1, 2, 3]) {
      const s = flatOwnedSim();
      s.world.research.unlocked.add(RideType.SwingingShip);
      s.enqueue({ type: 'createRide', rideType: RideType.SwingingShip, x: 20, y: 20, dir });
      s.step();
      expect(s.world.rides.count).toBe(1);
      const tiles = rideFootprintTiles(RIDE_CATALOG[RideType.SwingingShip], 20, 20, dir);
      expect(tiles).toHaveLength(5);
      for (const [x, y] of tiles) {
        const under = edit(s, { action: LandAction.Raise, x, y, width: 1, height: 1 });
        expect(under.result).toBe(LandResult.RideInTheWay);
        expect(tiles.map(([tx, ty]) => s.world.map.index(tx, ty))).toContain(under.subject);
      }
      const [lx, ly] = tiles[tiles.length - 1];
      const beyond = edit(s, {
        action: LandAction.Raise,
        x: lx + 3,
        y: ly + 3,
        width: 1,
        height: 1,
      });
      expect(beyond.result).toBe(LandResult.Ok);
    }
  });

  it('allows lowering land under ground-level track and stations while refusing raises into them', () => {
    const s = flatOwnedSim();
    const rideId = createCoaster(s, RideType.SteelLoopingCoaster);
    buildCircuit(s, rideId);
    const station = edit(s, {
      action: LandAction.Lower,
      x: STATION_X,
      y: STATION_Y,
      width: 1,
      height: 1,
    });
    expect(station.result).toBe(LandResult.Ok);
    const heightBefore = s.world.map.heights.slice();
    s.enqueue({ type: 'raiseLand', x: STATION_X, y: STATION_Y, width: 1, height: 1 });
    s.step();
    expect(s.world.map.heights).toEqual(heightBefore);
    expect(GROUND).toBeGreaterThan(0);

    // Lowering the station tile succeeds and keeps the track elevated above the lowered ground.
    s.enqueue({ type: 'lowerLand', x: STATION_X, y: STATION_Y, width: 1, height: 1 });
    s.step();
    expect(s.world.map.heights[s.world.map.index(STATION_X, STATION_Y)]).toBe(GROUND - 1);
  });

  it('refuses to change land at the park entrance (both raise and lower)', () => {
    const s = sim();
    s.world.park.entranceX = 8;
    s.world.park.entranceY = 8;
    expect(edit(s, { action: LandAction.Raise, x: 8, y: 8, width: 1, height: 1 }).result).toBe(
      LandResult.EntranceInTheWay,
    );
    expect(edit(s, { action: LandAction.Lower, x: 8, y: 8, width: 1, height: 1 }).result).toBe(
      LandResult.EntranceInTheWay,
    );
  });

  it('refuses to raise terrain into a footpath', () => {
    const s = sim();
    expect(placePath(s.world.map, { x: 8, y: 8 })).toBe(true);
    expect(edit(s, { action: LandAction.Raise, x: 8, y: 8, width: 1, height: 1 }).result).toBe(
      LandResult.PathInTheWay,
    );
    const m = s.world.map;
    const i = m.index(8, 8);
    expect(m.heights[i]).toBe(4);
    expect(m.pathElement(i, 4)).toBeGreaterThanOrEqual(0);
  });

  it('blocks raising corners into a footpath', () => {
    const s = sim();
    placePath(s.world.map, { x: 8, y: 8 });
    const ramp = edit(s, {
      action: LandAction.Raise,
      x: 8,
      y: 8,
      width: 1,
      height: 1,
      corners: 0b0011,
    });
    expect(ramp.result).toBe(LandResult.PathInTheWay);
    expect(s.world.map.heights[s.world.map.index(8, 8)]).toBe(4);
  });
});

describe('lowering land underneath structures with automatic scaffolding', () => {
  it('allows lowering land under a flat ride and its entrance/exit while keeping guests riding', () => {
    const s = flatOwnedSim();
    s.world.map.fillFlat(6);
    s.world.research.unlocked.add(RideType.MerryGoRound);
    s.enqueue({ type: 'createRide', rideType: RideType.MerryGoRound, x: 16, y: 16, dir: 0 });
    s.step();
    const rideId = s.world.rides.slotToId[0]!;
    const slot = s.world.rides.idToSlot[rideId]!;
    const originalBase = s.world.rides.cols.baseLevel[slot]!;
    expect(originalBase).toBe(6);

    // Build path, entrance, exit, and open the Carousel
    const tiles = rideFootprintTiles(RIDE_CATALOG[RideType.MerryGoRound], 16, 16, 0);
    const minX = Math.min(...tiles.map(([tx]) => tx));
    const maxX = Math.max(...tiles.map(([tx]) => tx));
    const entX = minX - 1;
    const entY = 16;
    const extX = maxX + 1;
    const extY = 16;
    for (let x = entX - 3; x <= entX - 1; x++) placePath(s.world.map, { x, y: entY });
    for (let x = extX + 1; x <= extX + 3; x++) placePath(s.world.map, { x, y: extY });
    s.enqueue({ type: 'placeRideEntrance', rideId, x: entX, y: entY });
    s.enqueue({ type: 'placeRideExit', rideId, x: extX, y: extY });
    s.enqueue({ type: 'setRideStatus', rideId, status: 'open' });
    s.step();
    expect(s.world.rides.cols.state[slot]).toBe(RideState.Open);
    expect(s.world.rides.cols.entranceBaseLevel[slot]).toBe(6);
    expect(s.world.rides.cols.exitBaseLevel[slot]).toBe(6);

    // Lower terrain under the entire flat ride and both boarding huts by 2 levels
    for (let step = 0; step < 2; step++) {
      const lowered = applyLand(s.world, {
        action: LandAction.Lower,
        x: entX,
        y: 16 - 1,
        width: extX - entX + 1,
        height: 3,
      });
      expect(lowered.result).toBe(LandResult.Ok);
    }

    // Terrain moved down, while ride & huts stay at their original elevation
    expect(s.world.map.heights[s.world.map.index(16, 16)]).toBe(4);
    expect(s.world.map.heights[s.world.map.index(entX, entY)]).toBe(4);
    expect(s.world.map.heights[s.world.map.index(extX, extY)]).toBe(4);
    expect(s.world.rides.cols.baseLevel[slot]).toBe(6);
    expect(s.world.rides.cols.entranceBaseLevel[slot]).toBe(6);
    expect(s.world.rides.cols.exitBaseLevel[slot]).toBe(6);
    // Entrance and exit path elements stayed elevated at 6
    expect(s.world.map.pathElement(s.world.map.index(entX, entY), 6)).toBeGreaterThanOrEqual(0);
    expect(s.world.map.pathElement(s.world.map.index(extX, extY), 6)).toBeGreaterThanOrEqual(0);

    // Raising terrain back above baseLevel is still refused
    const s2 = flatOwnedSim();
    s2.world.research.unlocked.add(RideType.MerryGoRound);
    s2.enqueue({ type: 'createRide', rideType: RideType.MerryGoRound, x: 16, y: 16, dir: 0 });
    s2.step();
    const r2 = s2.world.rides.slotToId[0]!;
    s2.enqueue({ type: 'placeRideEntrance', rideId: r2, x: entX, y: entY });
    s2.step();
    expect(edit(s2, { action: LandAction.Raise, x: 16, y: 16, width: 1, height: 1 }).result).toBe(
      LandResult.RideInTheWay,
    );
    expect(
      edit(s2, {
        action: LandAction.Raise,
        x: entX,
        y: entY,
        width: 1,
        height: 1,
        corners: 0b1001,
      }).result,
    ).toBe(LandResult.EntranceInTheWay);

    // A guest on the adjacent footpath can still walk onto the elevated entrance and ride!
    const guest = guestAt(s.world, entX - 2, entY);
    s.world.guests.cols.cash[guest] = 5000;
    s.world.rides.cols.price[slot] = 0;
    for (let tick = 0; tick < 2500 && s.world.rides.cols.guestsServed[slot] === 0; tick++) {
      s.step();
    }
    expect(s.world.rides.cols.guestsServed[slot]).toBeGreaterThan(0);
  });

  it('allows lowering land under a stall while keeping its floor level and front service intact', () => {
    const s = flatOwnedSim();
    s.world.research.unlocked.add(RideType.FoodStall);
    placePath(s.world.map, { x: 11, y: 10 });
    placePath(s.world.map, { x: 12, y: 10 });
    s.enqueue({ type: 'createRide', rideType: RideType.FoodStall, x: 10, y: 10, dir: 0 });
    s.step();
    const slot = 0;
    expect(s.world.rides.cols.baseLevel[slot]).toBe(GROUND);
    expect(s.world.rides.cols.entrancePlaced[slot]).toBe(1);

    // Raising land into the stall is refused
    expect(edit(s, { action: LandAction.Raise, x: 10, y: 10, width: 1, height: 1 }).result).toBe(
      LandResult.RideInTheWay,
    );

    // Lowering land beneath the stall and its front footpath succeeds and preserves floor level
    const plan = applyLand(s.world, {
      action: LandAction.Lower,
      x: 10,
      y: 10,
      width: 2,
      height: 1,
    });
    expect(plan.result).toBe(LandResult.Ok);
    expect(s.world.map.heights[s.world.map.index(10, 10)]).toBe(GROUND - 1);
    expect(s.world.rides.cols.baseLevel[slot]).toBe(GROUND);
    expect(s.world.map.pathElement(s.world.map.index(11, 10), GROUND)).toBeGreaterThanOrEqual(0);
    // Hungry guest on the bridged path still buys from the stall
    const guest = guestAt(s.world, 12, 10);
    s.world.guests.cols.hunger[guest] = 5;
    s.world.guests.cols.cash[guest] = 5000;
    for (let tick = 0; tick < 2000 && s.world.rides.cols.guestsServed[slot] === 0; tick++) {
      s.step();
    }
    expect(s.world.rides.cols.guestsServed[slot]).toBeGreaterThan(0);
  });

  it('keeps footpaths elevated as bridged walkways when lowering full tiles or single corners', () => {
    const s = sim();
    placePath(s.world.map, { x: 7, y: 8 });
    placePath(s.world.map, { x: 8, y: 8 });
    placePath(s.world.map, { x: 9, y: 8 });

    // Lower a single corner under (8, 8)
    const cornerLower = applyLand(s.world, {
      action: LandAction.Lower,
      x: 8,
      y: 8,
      width: 1,
      height: 1,
      corners: 0b0001,
    });
    expect(cornerLower.result).toBe(LandResult.Ok);
    expect(s.world.map.heights[s.world.map.index(8, 8)]).toBe(3);
    expect(s.world.map.pathElement(s.world.map.index(8, 8), 4)).toBeGreaterThanOrEqual(0);

    // Lower full tile under (8, 8) twice more -> bridged 2+ levels above ground, still connected!
    expect(
      applyLand(s.world, { action: LandAction.Lower, x: 8, y: 8, width: 1, height: 1 }).result,
    ).toBe(LandResult.Ok);
    expect(
      applyLand(s.world, { action: LandAction.Lower, x: 8, y: 8, width: 1, height: 1 }).result,
    ).toBe(LandResult.Ok);
    const tile8 = s.world.map.index(8, 8);
    expect(s.world.map.heights[tile8]).toBe(1);
    expect(s.world.map.pathElement(tile8, 4)).toBeGreaterThanOrEqual(0);
    // Neighboring path connections (+x and -x) remain intact
    expect(s.world.map.pathEdges(tile8) & 0b0101).toBe(0b0101);
  });

  it('allows raising lowered land back up beneath both flat and sloped footpaths without false PathInTheWay', () => {
    const s = sim();
    const m = s.world.map;
    // Build a 1-level ramp at (10, 10) rising toward +x (dir 0: corners 1 & 2 raised)
    expect(
      applyLand(s.world, {
        action: LandAction.Raise,
        x: 11,
        y: 10,
        width: 1,
        height: 1,
      }).result,
    ).toBe(LandResult.Ok);
    expect(placePath(m, { x: 9, y: 10 })).toBe(true);
    expect(placePath(m, { x: 10, y: 10 })).toBe(true);
    expect(placePath(m, { x: 11, y: 10 })).toBe(true);
    const rampTile = m.index(10, 10);
    const rampEl = m.pathElement(rampTile, 4);
    expect(rampEl).toBeGreaterThanOrEqual(0);

    // Sheer-lower under the sloped footpath: first step flattens 4..5 -> 4, second lowers 4 -> 3, third 3 -> 2
    for (let step = 0; step < 3; step++) {
      expect(
        applyLand(s.world, {
          action: LandAction.Lower,
          x: 10,
          y: 10,
          width: 1,
          height: 1,
          sheer: true,
        }).result,
      ).toBe(LandResult.Ok);
    }
    expect(m.heights[rampTile]).toBe(2);
    expect(m.pathElement(rampTile, 4)).toBe(rampEl);
    // Neighboring flat paths stay connected and untouched
    expect(m.heights[m.index(9, 10)]).toBe(4);
    expect(m.heights[m.index(11, 10)]).toBe(5);

    // Raise sheer terrain back up to 4 (base of the sloped footpath) — allowed!
    expect(
      applyLand(s.world, {
        action: LandAction.Raise,
        x: 10,
        y: 10,
        width: 1,
        height: 1,
        sheer: true,
      }).result,
    ).toBe(LandResult.Ok);
    expect(
      applyLand(s.world, {
        action: LandAction.Raise,
        x: 10,
        y: 10,
        width: 1,
        height: 1,
        sheer: true,
      }).result,
    ).toBe(LandResult.Ok);
    expect(m.heights[rampTile]).toBe(4);

    // Now raise the high edge (corners 1 & 2 = 0b0110) up to match the underside of the sloped path — allowed!
    expect(
      applyLand(s.world, {
        action: LandAction.Raise,
        x: 10,
        y: 10,
        width: 1,
        height: 1,
        corners: 0b0110,
      }).result,
    ).toBe(LandResult.Ok);
    expect(m.heights[rampTile]).toBe(4);
    expect(m.slope[rampTile]).toBe(0b0110);

    // Trying to raise the low edge (0b1001) into the sloped path is still properly refused!
    expect(
      edit(s, {
        action: LandAction.Raise,
        x: 10,
        y: 10,
        width: 1,
        height: 1,
        corners: 0b1001,
      }).result,
    ).toBe(LandResult.PathInTheWay);
  });

  it('never collapses a 4-level sheer cliff pit when smoothing or flattening neighbouring terrain', () => {
    const s = sim();
    const m = s.world.map;
    for (let k = 0; k < 4; k++) {
      expect(
        applyLand(s.world, {
          action: LandAction.Lower,
          x: 10,
          y: 10,
          width: 3,
          height: 3,
          sheer: true,
        }).result,
      ).toBe(LandResult.Ok);
    }
    // Raise a 2-level mound beside the pit, then Smooth it, then Flatten the rim to a different height
    expect(
      applyLand(s.world, { action: LandAction.Raise, x: 8, y: 10, width: 1, height: 1 }).result,
    ).toBe(LandResult.Ok);
    expect(
      applyLand(s.world, { action: LandAction.Raise, x: 8, y: 10, width: 1, height: 1 }).result,
    ).toBe(LandResult.Ok);
    expect(
      applyLand(s.world, { action: LandAction.Smooth, x: 8, y: 9, width: 2, height: 3 }).result,
    ).toBe(LandResult.Ok);
    expect(
      applyLand(s.world, { action: LandAction.Lower, x: 6, y: 6, width: 1, height: 1 }).result,
    ).toBe(LandResult.Ok);
    expect(
      applyLand(s.world, {
        action: LandAction.Flatten,
        x: 8,
        y: 9,
        width: 2,
        height: 3,
        anchorX: 6,
        anchorY: 6,
      }).result,
    ).toBe(LandResult.Ok);
    for (let y = 10; y <= 12; y++) {
      for (let x = 10; x <= 12; x++) {
        expect(m.heights[m.index(x, y)]).toBe(0);
        expect(m.slope[m.index(x, y)]).toBe(0);
      }
    }
  });

  it('allows lowering land underneath LargeScenery while refusing raises into it', () => {
    const s = sim();
    const largeItem = SCENERY_CATALOG.find(
      (entry) => entry.footprint !== undefined && !isTreeScenery(entry.id),
    )!;
    expect(placeScenery(s.world.map, 10, 10, largeItem.id)).toBe(true);
    const tile = s.world.map.index(10, 10);
    let el = -1;
    for (let e = s.world.map.firstElement(tile); e >= 0; e = s.world.map.nextElement(e)) {
      if (s.world.map.elType[e] === ElementType.LargeScenery) el = e;
    }
    expect(el).toBeGreaterThanOrEqual(0);
    expect(s.world.map.elBase[el]).toBe(4);

    // Raising terrain into LargeScenery is still refused
    expect(edit(s, { action: LandAction.Raise, x: 10, y: 10, width: 1, height: 1 }).result).toBe(
      LandResult.ObjectInTheWay,
    );

    // Lowering terrain beneath LargeScenery succeeds and keeps elBase at 4
    expect(
      applyLand(s.world, { action: LandAction.Lower, x: 10, y: 10, width: 2, height: 2 }).result,
    ).toBe(LandResult.Ok);
    expect(s.world.map.heights[tile]).toBe(3);
    expect(s.world.map.elBase[el]).toBe(4);
  });

  it('enforces maxConstructionHeight when lowering land under an elevated flat ride', () => {
    const s = flatOwnedSim();
    s.world.research.unlocked.add(RideType.MerryGoRound);
    s.world.scenario.restrictions.maxConstructionHeight = 3;
    s.enqueue({ type: 'createRide', rideType: RideType.MerryGoRound, x: 16, y: 16, dir: 0 });
    s.step();
    // MerryGoRound clearance is 3 levels above ground: lowering land by 1 would make top 4 > cap 3
    const lowered = edit(s, { action: LandAction.Lower, x: 16, y: 16, width: 1, height: 1 });
    expect(lowered.result).toBe(LandResult.HeightLimit);
  });

  it('round-trips stored ride elevations in current saves and migrates legacy v58 saves cleanly', () => {
    const s = flatOwnedSim();
    s.world.research.unlocked.add(RideType.MerryGoRound);
    s.world.research.unlocked.add(RideType.FoodStall);
    s.enqueue({ type: 'createRide', rideType: RideType.MerryGoRound, x: 16, y: 16, dir: 0 });
    s.enqueue({ type: 'createRide', rideType: RideType.FoodStall, x: 10, y: 10, dir: 0 });
    s.step();
    const rideId = s.world.rides.slotToId[0]!;
    const tiles = rideFootprintTiles(RIDE_CATALOG[RideType.MerryGoRound], 16, 16, 0);
    const entX = Math.min(...tiles.map(([tx]) => tx)) - 1;
    const extX = Math.max(...tiles.map(([tx]) => tx)) + 1;
    s.enqueue({ type: 'placeRideEntrance', rideId, x: entX, y: 16 });
    s.enqueue({ type: 'placeRideExit', rideId, x: extX, y: 16 });
    s.step();

    // Lower land under Carousel, entrance, exit, and Food Stall
    expect(
      applyLand(s.world, {
        action: LandAction.Lower,
        x: entX,
        y: 15,
        width: extX - entX + 1,
        height: 3,
      }).result,
    ).toBe(LandResult.Ok);
    expect(
      applyLand(s.world, { action: LandAction.Lower, x: 10, y: 10, width: 1, height: 1 }).result,
    ).toBe(LandResult.Ok);

    // Current save (v59) preserves elevated baseLevel / entranceBaseLevel / exitBaseLevel
    const bytes = serialize(s.world);
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(59);
    const loaded = deserialize(bytes);
    const rSlot = loaded.rides.idToSlot[rideId]!;
    expect(loaded.rides.cols.baseLevel[rSlot]).toBe(GROUND);
    expect(loaded.rides.cols.entranceBaseLevel[rSlot]).toBe(GROUND);
    expect(loaded.rides.cols.exitBaseLevel[rSlot]).toBe(GROUND);
    expect(loaded.rides.cols.baseLevel[1]).toBe(GROUND);
    expect(loaded.map.heights[loaded.map.index(16, 16)]).toBe(GROUND - 1);
    expect(loaded.map.heights[loaded.map.index(10, 10)]).toBe(GROUND - 1);

    // Legacy v58 save (without the 3 elevation columns) migrates cleanly from map heights
    const legacyWorld = flatOwnedSim();
    legacyWorld.world.research.unlocked.add(RideType.MerryGoRound);
    legacyWorld.enqueue({
      type: 'createRide',
      rideType: RideType.MerryGoRound,
      x: 16,
      y: 16,
      dir: 0,
    });
    legacyWorld.step();
    const legacyRideId = legacyWorld.world.rides.slotToId[0]!;
    legacyWorld.enqueue({ type: 'placeRideEntrance', rideId: legacyRideId, x: entX, y: 16 });
    legacyWorld.enqueue({ type: 'placeRideExit', rideId: legacyRideId, x: extX, y: 16 });
    legacyWorld.step();
    const v58Bytes = withoutColumns(
      serialize(legacyWorld.world),
      58,
      allWorldViews(legacyWorld.world),
      [],
    );
    const migrated = deserialize(v58Bytes);
    const mSlot = migrated.rides.idToSlot[legacyRideId]!;
    expect(migrated.rides.cols.baseLevel[mSlot]).toBe(GROUND);
    expect(migrated.rides.cols.entranceBaseLevel[mSlot]).toBe(GROUND);
    expect(migrated.rides.cols.exitBaseLevel[mSlot]).toBe(GROUND);
  });
});
