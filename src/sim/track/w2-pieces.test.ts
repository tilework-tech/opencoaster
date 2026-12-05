import { describe, expect, it } from 'vitest';
import { World } from '../core/world';
import { OWNED } from '../map/tile-map';
import { createRide } from '../rides/ride-operations';
import { RIDE_CATALOG, RideType } from '../rides/ride-types';
import { TILE_UNITS, TRACK_Z_STEP } from '../core/constants';
import { PIECES, SAMPLES, TANGENT_ONE, pieceByName } from './catalog';
import { getConstructionCursor } from './construction';
import { applyTrackCommand, trackRulesRefusal } from './track-commands';
import { Bank, PieceFlag, PieceMode, Slope, TrackResult } from './track-types';

const BASE_Z = 40;

function ownedWorld(): World {
  const world = new World({ seed: 7, width: 48, height: 48 });
  world.map.heights.fill(2);
  world.map.ownership.fill(OWNED);
  world.economy.cash = 100_000_000;
  return world;
}

/** Places each named piece at the cursor (the first at 24, 24) and returns the results. */
function build(
  world: World,
  rideId: number,
  names: readonly string[],
  mode: PieceMode = PieceMode.Normal,
  start: readonly [number, number] = [24, 24],
): TrackResult[] {
  return names.map((name) => {
    const piece = pieceByName(name);
    if (!piece) throw new Error(`no piece ${name}`);
    const cursor = getConstructionCursor(world, rideId);
    return applyTrackCommand(world, {
      type: 'placeTrack',
      rideId,
      pieceType: piece.id,
      x: cursor.hasTrack ? cursor.x : start[0],
      y: cursor.hasTrack ? cursor.y : start[1],
      z: cursor.hasTrack ? cursor.z : BASE_Z,
      dir: cursor.hasTrack ? cursor.dir : 0,
      mode,
    });
  });
}

const W2_ELEMENTS: ReadonlyArray<readonly [string, readonly string[]]> = [
  [
    'vertical climb and drop',
    [
      'flat',
      'flatToUp25',
      'up25ToUp60',
      'up60ToUp90',
      'up90',
      'up90',
      'up90ToUp60',
      'up60ToUp25',
      'up25ToFlat',
      'flatToDown25',
      'down25ToDown60',
      'down60ToDown90',
      'down90',
      'down90ToDown60',
      'down60ToDown25',
      'down25ToFlat',
    ],
  ],
  [
    'half loop into a twist',
    ['flat', 'flatToUp25', 'halfLoopUp', 'invertedFlat', 'twistLeftFromInverted', 'flat'],
  ],
  [
    'barrel roll into a dive loop',
    ['flat', 'barrelRollRightToInverted', 'invertedFlat', 'halfLoopDown', 'down25ToFlat', 'flat'],
  ],
  [
    'quarter loops over the top',
    [
      'flat',
      'flatToUp25',
      'up25ToUp60',
      'up60ToUp90',
      'quarterLoopUp',
      'invertedFlat',
      'invertedFlat',
      'invertedFlat',
      'invertedFlat',
      'invertedFlat',
      'quarterLoopDown',
      'down90ToDown60',
      'down60ToDown25',
      'down25ToFlat',
    ],
  ],
  ['heartline rolls', ['flat', 'heartlineRollLeft', 'heartlineRollRight', 'flat']],
  [
    'twists both ways',
    [
      'flat',
      'twistRightToInverted',
      'twistRightFromInverted',
      'barrelRollLeftToInverted',
      'barrelRollLeftFromInverted',
      'twistLeftToInverted',
      'twistLeftFromInverted',
    ],
  ],
  ['photo section', ['flat', 'onRidePhoto', 'flat']],
];

describe('W2 coaster track vocabulary', () => {
  it.each(W2_ELEMENTS)('builds a %s on the Steel Looping Coaster', (_, names) => {
    const world = ownedWorld();
    const ride = createRide(world, RideType.SteelLoopingCoaster, 2, 2);
    expect(build(world, ride, names)).toEqual(names.map(() => TrackResult.Ok));
  });

  it('turns the train around and lifts it over a half loop', () => {
    const world = ownedWorld();
    const ride = createRide(world, RideType.SteelLoopingCoaster, 2, 2);
    build(world, ride, ['flat', 'flatToUp25']);
    const before = getConstructionCursor(world, ride);
    build(world, ride, ['halfLoopUp']);
    const after = getConstructionCursor(world, ride);
    expect(after.dir).toBe((before.dir + 2) & 3);
    expect(after.z).toBeGreaterThan(before.z + 8);
    expect(after.bank).toBe(Bank.UpsideDown);
    expect(after.slope).toBe(Slope.Flat);
  });

  it('stacks vertical track on one tile', () => {
    const world = ownedWorld();
    const ride = createRide(world, RideType.SteelLoopingCoaster, 2, 2);
    build(world, ride, ['flat', 'flatToUp25', 'up25ToUp60', 'up60ToUp90']);
    const bottom = getConstructionCursor(world, ride);
    build(world, ride, ['up90', 'up90']);
    const top = getConstructionCursor(world, ride);
    expect([top.x, top.y, top.dir]).toEqual([bottom.x, bottom.y, bottom.dir]);
    expect(top.z).toBeGreaterThan(bottom.z);
    expect(top.slope).toBe(Slope.Up90);
  });

  it('keeps vertical and inverted pieces off the Wooden Coaster but offers it the reverser', () => {
    const world = ownedWorld();
    const ride = createRide(world, RideType.WoodenCoaster, 2, 2);
    expect(build(world, ride, ['flat', 'flatToUp25', 'halfLoopUp'])[2]).toBe(
      TrackResult.PieceNotAllowed,
    );
    expect(build(world, ride, ['twistLeftToInverted'])[0]).toBe(TrackResult.PieceNotAllowed);
    const other = createRide(world, RideType.WoodenCoaster, 2, 40);
    expect(build(world, other, ['flat', 'reverser', 'flat'], PieceMode.Normal, [10, 40])).toEqual([
      TrackResult.Ok,
      TrackResult.Ok,
      TrackResult.Ok,
    ]);
  });

  it('launches up a 25-degree climb and holds trains on a flat holding brake', () => {
    const world = ownedWorld();
    const ride = createRide(world, RideType.SteelLoopingCoaster, 2, 2);
    expect(build(world, ride, ['flat'], PieceMode.HoldingBrake)).toEqual([TrackResult.Ok]);
    expect(build(world, ride, ['flatToUp25', 'up25'], PieceMode.Launch)).toEqual([
      TrackResult.Ok,
      TrackResult.Ok,
    ]);
  });

  it('refuses a cable lift on a ride type without one', () => {
    const world = ownedWorld();
    const ride = createRide(world, RideType.SteelLoopingCoaster, 2, 2);
    build(world, ride, ['flat', 'flatToUp25']);
    expect(build(world, ride, ['up25'], PieceMode.CableLift)).toEqual([TrackResult.BadMode]);
  });

  it('keeps holding brakes off water rides', () => {
    const rules = RIDE_CATALOG[RideType.LogFlume].trackRules!;
    expect(trackRulesRefusal(rules, pieceByName('flat')!, PieceMode.HoldingBrake, true)).toBe(
      TrackResult.BadMode,
    );
  });

  it('allows a cable lift on climbs for ride rules that have one', () => {
    const rules = { ...RIDE_CATALOG[RideType.SteelLoopingCoaster].trackRules!, cableLift: true };
    expect(trackRulesRefusal(rules, pieceByName('up25')!, PieceMode.CableLift, false)).toBe(
      TrackResult.Ok,
    );
    expect(trackRulesRefusal(rules, pieceByName('flat')!, PieceMode.CableLift, false)).toBe(
      TrackResult.BadMode,
    );
  });
});

describe('W2 piece geometry', () => {
  const names = [...new Set(W2_ELEMENTS.flatMap(([, pieces]) => pieces)), 'reverser'];
  const w2 = PIECES.filter((piece) => names.includes(piece.name) && piece.id >= 100);
  const tangent = (at: number) => [
    SAMPLES.tx[at] / TANGENT_ONE,
    SAMPLES.ty[at] / TANGENT_ONE,
    SAMPLES.tz[at] / TANGENT_ONE,
  ];
  /** Local tangent of `t` turned by `quarters` quarter turns. */
  const turned = ([x, y, z]: number[], quarters: number) => {
    const c = [1, 0, -1, 0][quarters & 3];
    const s = [0, 1, 0, -1][quarters & 3];
    return [x * c - y * s, x * s + y * c, z];
  };

  it.each(w2.map((piece) => [piece.name, piece] as const))(
    '%s joins any piece that may follow it, in position, direction and roll',
    (_, piece) => {
      const first = piece.sampleStart;
      const last = first + piece.sampleCount - 1;
      expect([SAMPLES.x[first], SAMPLES.y[first], SAMPLES.z[first]]).toEqual([
        0,
        TILE_UNITS / 2,
        0,
      ]);
      const heading = piece.headingDelta & 3;
      const edge: Record<number, [number, number]> = {
        0: [piece.dx * TILE_UNITS, piece.dy * TILE_UNITS + TILE_UNITS / 2],
        1: [piece.dx * TILE_UNITS + TILE_UNITS / 2, piece.dy * TILE_UNITS],
        2: [(piece.dx + 1) * TILE_UNITS, piece.dy * TILE_UNITS + TILE_UNITS / 2],
        3: [piece.dx * TILE_UNITS + TILE_UNITS / 2, (piece.dy + 1) * TILE_UNITS],
      };
      expect([SAMPLES.x[last], SAMPLES.y[last]]).toEqual(edge[heading]);
      expect(SAMPLES.z[last]).toBe(piece.dz * TRACK_Z_STEP);
      const followers = PIECES.filter(
        (next) =>
          !next.diagonalEntry &&
          next.entrySlope === piece.exitSlope &&
          next.entryBank === piece.exitBank,
      );
      expect(followers.length).toBeGreaterThan(0);
      for (const next of followers) {
        const entry = turned(tangent(next.sampleStart), heading);
        const exit = tangent(last);
        for (let axis = 0; axis < 3; axis++) expect(exit[axis]).toBeCloseTo(entry[axis], 1);
        if (heading === 0 && !(piece.flags & PieceFlag.Inverted)) {
          const roll = SAMPLES.bank[last] - SAMPLES.bank[next.sampleStart];
          expect(((roll % 360) + 360) % 360).toBe(0);
        }
      }
    },
  );
});
