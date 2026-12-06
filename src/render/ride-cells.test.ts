import { describe, expect, it } from 'vitest';
import { RIDE_CATALOG, RideType } from '../sim/rides/ride-types';
import { rideFootprintTiles } from '../sim/rides/ride-footprint';
import { PieceId } from '../sim/track/catalog';
import { TILE_UNITS } from '../sim/core/constants';
import { packTrackMetadata } from '../worker/track-metadata';
import {
  designStationTiles,
  rideCellSpriteKey,
  rideCellView,
  rideHutFacing,
  rideHutFacingForFootprint,
  rideHutSpriteKey,
  rideSpriteName,
  rideStationTiles,
} from './world-art';

const FLAT_RIDES = Object.values(RIDE_CATALOG).filter(
  (def) => !def.usesTrack && (def.category === 'gentle' || def.category === 'thrill'),
);

describe('flat ride footprint cells', () => {
  it('names a slice by the ride slug, the combined view and the unrotated footprint index', () => {
    expect(rideCellSpriteKey(RideType.MerryGoRound, 4, 0, 0)).toBe(
      'rides/flat/merry-go-round/view-0/cell-4',
    );
    expect(rideCellSpriteKey(RideType.MerryGoRound, 4, 1, 2)).toBe(
      'rides/flat/merry-go-round/view-3/cell-4',
    );
    expect(rideCellSpriteKey(RideType.Enterprise, 15, 3, 3)).toBe(
      'rides/flat/enterprise/view-2/cell-15',
    );
  });

  it('combines ride orientation and camera rotation modulo four', () => {
    for (let dir = -4; dir < 8; dir++)
      for (let rotation = 0; rotation < 4; rotation++)
        expect(rideCellView(rotation, dir)).toBe((((rotation + dir) % 4) + 4) % 4);
  });

  it('stays under the ride sprite group so the lazy flat-ride atlas category serves it', () => {
    for (const def of FLAT_RIDES)
      expect(rideCellSpriteKey(def.id, 0, 0, 0).startsWith(`${rideSpriteName(def.id)}/`)).toBe(
        true,
      );
  });
});

describe('entrance and exit hut facing', () => {
  it('faces a hut toward the footprint tile it touches, whatever the orientation', () => {
    for (const def of FLAT_RIDES)
      for (let dir = 0; dir < 4; dir++) {
        const tiles = rideFootprintTiles(def, 10, 10, dir);
        const covered = new Set(tiles.map(([x, y]) => `${x},${y}`));
        for (const [tx, ty] of tiles)
          for (const [dx, dy, facing] of [
            [1, 0, 0],
            [0, 1, 1],
            [-1, 0, 2],
            [0, -1, 3],
          ] as const) {
            const px = tx + dx;
            const py = ty + dy;
            if (covered.has(`${px},${py}`)) continue;
            expect(rideHutFacingForFootprint(def.id, 10, 10, dir, px, py), def.name).toBe(facing);
          }
      }
  });

  it('keeps the single-tile facing for stalls and track rides without stationTiles', () => {
    for (const type of [RideType.FoodStall, RideType.SteelLoopingCoaster, RideType.GoKarts])
      for (const [px, py] of [
        [6, 5],
        [5, 6],
        [4, 5],
        [5, 4],
      ])
        expect(rideHutFacingForFootprint(type, 5, 5, 0, px, py)).toBe(rideHutFacing(5, 5, px, py));
  });

  it('faces tracked-ride huts away from ANY tile of a multi-tile station, even far from (rideX, rideY)', () => {
    // 3-tile Log Flume station along +y at (24,24), (24,25), (24,26), ride anchor far away at (10,10)
    const verticalStation: Array<[number, number]> = [
      [24, 24],
      [24, 25],
      [24, 26],
    ];
    // East side of tile 2 -> faces +x (0), NOT fallback +y (1)
    expect(
      rideHutFacingForFootprint(
        RideType.LogFlume,
        10,
        10,
        1,
        25,
        26,
        0,
        undefined,
        verticalStation,
      ),
    ).toBe(0);
    // West side of tile 1 -> faces -x (2)
    expect(
      rideHutFacingForFootprint(
        RideType.LogFlume,
        10,
        10,
        1,
        23,
        25,
        0,
        undefined,
        verticalStation,
      ),
    ).toBe(2);
    // North end of tile 0 -> faces -y (3)
    expect(
      rideHutFacingForFootprint(
        RideType.LogFlume,
        10,
        10,
        1,
        24,
        23,
        0,
        undefined,
        verticalStation,
      ),
    ).toBe(3);
    // South end of tile 2 -> faces +y (1)
    expect(
      rideHutFacingForFootprint(
        RideType.LogFlume,
        10,
        10,
        1,
        24,
        27,
        0,
        undefined,
        verticalStation,
      ),
    ).toBe(1);

    // 3-tile Steel Looping Coaster station along +x at (18,20), (19,20), (20,20)
    const horizontalStation: Array<[number, number]> = [
      [18, 20],
      [19, 20],
      [20, 20],
    ];
    expect(
      rideHutFacingForFootprint(
        RideType.SteelLoopingCoaster,
        18,
        20,
        0,
        20,
        19,
        0,
        undefined,
        horizontalStation,
      ),
    ).toBe(3);
    expect(
      rideHutFacingForFootprint(
        RideType.SteelLoopingCoaster,
        18,
        20,
        0,
        19,
        21,
        0,
        undefined,
        horizontalStation,
      ),
    ).toBe(1);

    // Sprite keys vary cleanly across all 4 camera rotations for the computed facing
    for (let rot = 0; rot < 4; rot++) {
      const facing = rideHutFacingForFootprint(
        RideType.LogFlume,
        24,
        24,
        1,
        25,
        26,
        0,
        undefined,
        verticalStation,
      );
      expect(rideHutSpriteKey(RideType.LogFlume, 'entrance', facing, rot)).toContain(
        `facing-0/view-${rot}`,
      );
    }
  });

  it('extracts station tiles from published track snapshots and design commands', () => {
    const rideId = 7;
    const otherRideId = 8;
    const data = new Int32Array([
      24 * TILE_UNITS,
      24 * TILE_UNITS,
      0,
      packTrackMetadata(PieceId.Station, 1, 0, rideId),
      24 * TILE_UNITS,
      25 * TILE_UNITS,
      0,
      packTrackMetadata(PieceId.Station, 1, 0, rideId),
      24 * TILE_UNITS,
      26 * TILE_UNITS,
      0,
      packTrackMetadata(PieceId.Flat, 1, 0, rideId),
      10 * TILE_UNITS,
      10 * TILE_UNITS,
      0,
      packTrackMetadata(PieceId.Station, 0, 0, otherRideId),
    ]);
    expect(rideStationTiles({ count: 4, data }, rideId)).toEqual([
      [24, 24],
      [24, 25],
    ]);
    expect(
      designStationTiles(
        [
          { type: 'placeTrack', pieceType: PieceId.Station, x: 5, y: 6, dir: 0 },
          { type: 'placeTrack', pieceType: PieceId.Station, x: 6, y: 6, dir: 0 },
          { type: 'placeTrack', pieceType: PieceId.Flat, x: 7, y: 6, dir: 0 },
        ],
        2,
        -1,
      ),
    ).toEqual([
      [7, 5],
      [8, 5],
    ]);
  });
});
