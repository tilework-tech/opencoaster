import { describe, expect, it } from 'vitest';
import { TILE_UNITS, TRACK_Z_STEP, Z_STEP } from '../sim/core/constants';
import { PathFlag } from '../sim/map/tile-map';
import { SceneryItem } from '../sim/map/scenery';
import { RideType } from '../sim/rides/ride-types';
import { PieceId } from '../sim/track/catalog';
import { BarrierId, newBarrierData } from '../sim/zoo/barriers';
import { createSnapshot, RideInfo, RIDE_INFO_STRIDE, SNAPSHOT_STRIDE } from '../worker/snapshot';
import { packTrackMetadata } from '../worker/track-metadata';
import { CoasterScene } from './coaster-scene';
import { WeatherKind } from '../sim/weather/weather';
import { paintGroundShadow } from './ground-shadows-canvas';
import {
  AQUARIUM_SEABED_RECEIVER,
  GroundShadows,
  groundShadowAppearance,
  SHADOW_X,
  SHADOW_Y,
  shadowReceiverVisible,
  WATER_SURFACE_RECEIVER,
} from './ground-shadows';
import type { GroundShadowTile } from './ground-shadows';
import { atmosphereAt, TICKS_PER_NIGHT_CYCLE } from './night-lighting';
import { defaultViewVisibility } from './view-visibility';

describe('ground shadows', () => {
  it('fades and widens directional shadows from sun to cloud, rain and storm', () => {
    const states = [WeatherKind.Sunny, WeatherKind.Cloudy, WeatherKind.Rain, WeatherKind.Storm].map(
      (weather) => groundShadowAppearance(0, weather),
    );
    expect(states.map(({ cast }) => cast)).toEqual(
      [...states.map(({ cast }) => cast)].sort((a, b) => b - a),
    );
    expect(states[2]!.softness).toBeGreaterThan(states[0]!.softness);
    expect(states[2]!.contact).toBeGreaterThan(0);
  });

  it('uses the visual day cycle and keeps faint contact occlusion at night', () => {
    const atHour = (hour: number) =>
      atmosphereAt((TICKS_PER_NIGHT_CYCLE * (hour - 8)) / 24, WeatherKind.Sunny, true, false);
    const day = groundShadowAppearance(atHour(12).light, WeatherKind.Sunny);
    const dusk = groundShadowAppearance(atHour(18.5).light, WeatherKind.Sunny);
    const night = groundShadowAppearance(atHour(22).light, WeatherKind.Sunny);
    expect(day.cast).toBeGreaterThan(dusk.cast);
    expect(dusk.cast).toBeGreaterThan(night.cast);
    expect(night.cast).toBe(0);
    expect(night.contact).toBeGreaterThan(0);
  });

  it('combines level receivers and keeps water, steps, and trenches out of the combined quad', () => {
    const map = {
      width: 8,
      height: 8,
      heights: new Uint8Array(64).fill(4),
      slope: new Uint8Array(64),
      surface: new Uint8Array(64),
      waterLevel: new Uint8Array(64),
      sceneryElements: Int32Array.of(3, 3, 4, 0, SceneryItem.OakTree),
      sceneryCount: 1,
    };
    const snapshot = createSnapshot({ guests: 0, staff: 0, litter: 0, vehicles: 0, cars: 0 });
    const shadows = new GroundShadows();
    const receivers = (trenches = new Set<number>()) => {
      const tiles: GroundShadowTile[] = [];
      shadows.draw(
        snapshot,
        map,
        { x: 0, y: 0, zoom: 1, rotation: 0 },
        800,
        600,
        0,
        new CoasterScene(),
        (tile) => tiles.push({ ...tile }),
        undefined,
        trenches,
      );
      return tiles;
    };
    const flat = receivers().find((tile) => tile.spanU > 1 || tile.spanV > 1)!;
    expect(flat).toBeDefined();
    const index = flat.y * map.width + flat.x;
    const contains = (tile: GroundShadowTile) =>
      tile.x <= flat.x &&
      tile.y <= flat.y &&
      tile.x + tile.spanU > flat.x &&
      tile.y + tile.spanV > flat.y &&
      (tile.spanU > 1 || tile.spanV > 1);
    expect(receivers(new Set([index])).some(contains)).toBe(false);
    map.waterLevel[index] = 6;
    expect(receivers().some(contains)).toBe(false);
    map.waterLevel[index] = 0;
    map.heights[index] = 3;
    expect(receivers().some(contains)).toBe(false);
  });

  it('accepts land and flush path tops while rejecting water and elevated occluders', () => {
    expect(shadowReceiverVisible(3, 3, 0)).toBe(true);
    expect(shadowReceiverVisible(3, 3.0625, 0)).toBe(true);
    expect(shadowReceiverVisible(3, 3.5, 0)).toBe(false);
    expect(shadowReceiverVisible(3, 3, 3.5)).toBe(false);
    expect(shadowReceiverVisible(3, -Infinity, 0)).toBe(false);
  });

  it('casts grounded shadows under elevated bridges and sloped stairs', () => {
    const map = {
      width: 8,
      height: 8,
      heights: new Uint8Array(64).fill(4),
      slope: new Uint8Array(64),
      surface: new Uint8Array(64),
      waterLevel: new Uint8Array(64),
      // Elevated flat bridge at (3,3) z=6, and sloped stair at (4,3) z=4
      pathElements: Int32Array.of(3, 3, 6, 0x05, 0, 0, 4, 3, 4, PathFlag.Sloped, 0, 0),
      pathCount: 2,
    };
    const snapshot = createSnapshot({ guests: 0, staff: 0, litter: 0, vehicles: 0, cars: 0 });
    const shadows = new GroundShadows();
    const tiles: GroundShadowTile[] = [];
    shadows.draw(
      snapshot,
      map,
      { x: 0, y: 0, zoom: 1, rotation: 0 },
      800,
      600,
      0,
      new CoasterScene(),
      (tile) => tiles.push({ ...tile }),
      undefined,
      new Set(),
    );
    expect(tiles.length).toBeGreaterThanOrEqual(3);
  });

  it('casts grounded contact AO under benches, lamps, shrubs, and stalls at 1x zoom', () => {
    const map = {
      width: 8,
      height: 8,
      heights: new Uint8Array(64).fill(4),
      slope: new Uint8Array(64),
      surface: new Uint8Array(64),
      waterLevel: new Uint8Array(64),
      pathElements: Int32Array.of(
        2,
        2,
        4,
        PathFlag.Bench | 0x05,
        0,
        0,
        3,
        2,
        4,
        PathFlag.Lamp | 0x05,
        0,
        0,
      ),
      pathCount: 2,
      sceneryElements: Int32Array.of(4, 3, 4, 0, SceneryItem.Shrub),
      sceneryCount: 1,
    };
    const snapshot = createSnapshot({ guests: 0, staff: 0, litter: 0, vehicles: 0, cars: 0 });
    const shadows = new GroundShadows();
    const tiles: GroundShadowTile[] = [];
    shadows.draw(
      snapshot,
      map,
      { x: 0, y: 0, zoom: 1, rotation: 0 },
      800,
      600,
      0,
      new CoasterScene(),
      (tile) => tiles.push({ ...tile }),
      undefined,
      new Set(),
    );
    // Bench (2 sides), lamp (2 sides), and shrub each emit grounded contact AO + cast shadows.
    expect(tiles.length).toBeGreaterThanOrEqual(6);

    // Removing the shrub removes its contact AO cleanly (mirrors Ctrl+Z undo).
    const afterUndo: GroundShadowTile[] = [];
    shadows.draw(
      snapshot,
      { ...map, sceneryCount: 0 },
      { x: 0, y: 0, zoom: 1, rotation: 0 },
      800,
      600,
      0,
      new CoasterScene(),
      (tile) => afterUndo.push({ ...tile }),
      undefined,
      new Set(),
    );
    expect(afterUndo.length).toBeLessThan(tiles.length);
  });

  it('projects continuous ribbon shadows for elevated coaster tracks with elevation-scaled offset and softening', () => {
    const map = {
      width: 16,
      height: 16,
      heights: new Uint8Array(256).fill(2),
      slope: new Uint8Array(256),
      surface: new Uint8Array(256),
      waterLevel: new Uint8Array(256),
    };
    const snapshot = createSnapshot({
      guests: 0,
      staff: 0,
      litter: 0,
      vehicles: 0,
      cars: 0,
      tracks: 2,
      rides: 1,
    });
    snapshot.rides.count = 1;
    snapshot.rideInfo[RideInfo.Id] = 1;
    snapshot.rideInfo[RideInfo.Type] = RideType.WoodenCoaster;
    snapshot.rideInfo[RideInfo.EntranceX] = -1;
    snapshot.rideInfo[RideInfo.EntranceY] = -1;
    snapshot.rideInfo[RideInfo.ExitX] = -1;
    snapshot.rideInfo[RideInfo.ExitY] = -1;

    // Track piece 0: low elevated flat at z=4 levels; piece 1: high elevated curve at z=9 levels
    snapshot.tracks.count = 2;
    const placeTrack = (slot: number, tx: number, ty: number, zLevels: number, piece: number) => {
      const o = slot * SNAPSHOT_STRIDE;
      snapshot.tracks.data[o] = tx * TILE_UNITS;
      snapshot.tracks.data[o + 1] = ty * TILE_UNITS;
      snapshot.tracks.data[o + 2] = zLevels * Z_STEP;
      snapshot.tracks.data[o + 3] = packTrackMetadata(piece, 0, 0, 1);
    };
    placeTrack(0, 4, 8, 4, PieceId.Flat);
    placeTrack(1, 7, 8, 9, PieceId.SmallRight);

    const shadows = new GroundShadows();
    const tiles: GroundShadowTile[] = [];
    shadows.draw(
      snapshot,
      map,
      { x: 0, y: 120, zoom: 1, rotation: 0 },
      1280,
      800,
      0,
      new CoasterScene(),
      (tile) => tiles.push({ ...tile }),
      undefined,
      new Set(),
    );

    const ribbons = tiles.filter((t) => t.ribbonHalf > 0 && t.feather > 0);
    expect(ribbons.length).toBeGreaterThanOrEqual(4);
    // Higher track casts a wider, slightly softer shadow than lower track
    const minMinor = Math.min(...ribbons.map((r) => r.minor));
    const maxMinor = Math.max(...ribbons.map((r) => r.minor));
    const minAlpha = Math.min(...ribbons.map((r) => r.alpha));
    const maxAlpha = Math.max(...ribbons.map((r) => r.alpha));
    expect(maxMinor).toBeGreaterThan(minMinor);
    expect(maxAlpha).toBeGreaterThan(minAlpha);

    // Cut-Away at H=5 slices the z=9 track while preserving the z=4 track shadow
    const cutTiles: GroundShadowTile[] = [];
    shadows.draw(
      snapshot,
      map,
      {
        x: 0,
        y: 120,
        zoom: 1,
        rotation: 0,
        viewVisibility: { ...defaultViewVisibility(), cutAwayEnabled: true, cutAwayHeight: 5 },
      },
      1280,
      800,
      0,
      new CoasterScene(),
      (tile) => cutTiles.push({ ...tile }),
      undefined,
      new Set(),
    );
    expect(cutTiles.length).toBeGreaterThan(0);
    expect(cutTiles.length).toBeLessThan(tiles.length);

    // See-Through Rides dims coaster shadow alpha smoothly
    const seeThroughTiles: GroundShadowTile[] = [];
    shadows.draw(
      snapshot,
      map,
      {
        x: 0,
        y: 120,
        zoom: 1,
        rotation: 0,
        viewVisibility: { ...defaultViewVisibility(), seeThroughRides: true },
      },
      1280,
      800,
      0,
      new CoasterScene(),
      (tile) => seeThroughTiles.push({ ...tile }),
      undefined,
      new Set(),
    );
    const normalMax = Math.max(...ribbons.map((r) => r.alpha));
    const dimmedMax = Math.max(
      ...seeThroughTiles.filter((t) => t.ribbonHalf > 0).map((r) => r.alpha),
    );
    expect(dimmedMax).toBeLessThan(normalMax * 0.5);
  });

  it('casts cohesive bridge shadows onto lake water and aquarium tank surfaces/seabeds without leaking outside', () => {
    const width = 12;
    const height = 12;
    const heights = new Uint8Array(width * height).fill(2);
    const waterLevel = new Uint8Array(width * height);
    // Lake at x=2..4, y=4..6 (heights=0, waterLevel=2 -> surface=1.5)
    for (let y = 4; y <= 6; y++) {
      for (let x = 2; x <= 4; x++) {
        const idx = y * width + x;
        heights[idx] = 0;
        waterLevel[idx] = 2;
      }
    }
    // Aquarium tank at x=6..8, y=4..6 (heights=2, waterLevel=6 -> surface=5.5) bounded by AquariumGlass
    const barrierId = -(newBarrierData(BarrierId.AquariumGlass, false, false) + 1);
    const walls: number[] = [];
    for (let y = 4; y <= 6; y++) {
      for (let x = 6; x <= 8; x++) {
        waterLevel[y * width + x] = 6;
      }
    }
    for (let x = 6; x <= 8; x++) {
      walls.push(x, 4, 2, 3, barrierId, x, 6, 2, 1, barrierId);
    }
    for (let y = 4; y <= 6; y++) {
      walls.push(6, y, 2, 2, barrierId, 8, y, 2, 0, barrierId);
    }
    // Elevated bridge at z=6 crossing lake (x=3, y=5) and aquarium (x=7, y=5)
    const connectX = 0b00000101;
    const map = {
      width,
      height,
      heights,
      slope: new Uint8Array(width * height),
      surface: new Uint8Array(width * height),
      waterLevel,
      sceneryElements: Int32Array.from(walls),
      sceneryCount: walls.length / 5,
      pathElements: Int32Array.of(3, 5, 6, connectX, 0, 0, 7, 5, 6, connectX, 0, 0),
      pathCount: 2,
    };
    const snapshot = createSnapshot({ guests: 0, staff: 0, litter: 0, vehicles: 0, cars: 0 });
    const shadows = new GroundShadows();
    const tiles: GroundShadowTile[] = [];
    shadows.draw(
      snapshot,
      map,
      { x: 0, y: 120, zoom: 1, rotation: 0 },
      1280,
      800,
      0,
      new CoasterScene(),
      (tile) => tiles.push({ ...tile }),
      undefined,
      new Set(),
    );

    const waterSurfaceTiles = tiles.filter((t) => t.water === WATER_SURFACE_RECEIVER);
    const aquariumSeabedTiles = tiles.filter((t) => t.water === AQUARIUM_SEABED_RECEIVER);
    expect(waterSurfaceTiles.length).toBeGreaterThan(0);
    expect(aquariumSeabedTiles.length).toBeGreaterThan(0);
    // Every aquarium seabed shadow stays strictly inside the aquarium tank tiles (x=6..8, y=4..6)
    for (const tile of aquariumSeabedTiles) {
      expect(tile.x).toBeGreaterThanOrEqual(6);
      expect(tile.x).toBeLessThanOrEqual(8);
      expect(tile.y).toBeGreaterThanOrEqual(4);
      expect(tile.y).toBeLessThanOrEqual(6);
    }

    // See-Through Paths & Supports dims elevated bridge shadows
    const dimmedTiles: GroundShadowTile[] = [];
    shadows.draw(
      snapshot,
      map,
      {
        x: 0,
        y: 120,
        zoom: 1,
        rotation: 0,
        viewVisibility: { ...defaultViewVisibility(), seeThroughPathsAndSupports: true },
      },
      1280,
      800,
      0,
      new CoasterScene(),
      (tile) => dimmedTiles.push({ ...tile }),
      undefined,
      new Set(),
    );
    const maxNormal = Math.max(...waterSurfaceTiles.map((t) => t.alpha));
    const maxDimmed = Math.max(
      ...dimmedTiles.filter((t) => t.water === WATER_SURFACE_RECEIVER).map((t) => t.alpha),
    );
    expect(maxDimmed).toBeLessThan(maxNormal * 0.5);

    // Cut-Away at H=5 removes z=6 bridge shadows completely
    const cutTiles: GroundShadowTile[] = [];
    shadows.draw(
      snapshot,
      map,
      {
        x: 0,
        y: 120,
        zoom: 1,
        rotation: 0,
        viewVisibility: { ...defaultViewVisibility(), cutAwayEnabled: true, cutAwayHeight: 5 },
      },
      1280,
      800,
      0,
      new CoasterScene(),
      (tile) => cutTiles.push({ ...tile }),
      undefined,
      new Set(),
    );
    expect(cutTiles.length).toBe(0);
  });

  it('accepts water surface and aquarium seabed receivers while rejecting elevated occluders', () => {
    expect(shadowReceiverVisible(5.5, 5.5, WATER_SURFACE_RECEIVER)).toBe(true);
    expect(shadowReceiverVisible(5.5, 2.0, WATER_SURFACE_RECEIVER)).toBe(true);
    expect(shadowReceiverVisible(5.5, 6.0, WATER_SURFACE_RECEIVER)).toBe(false);
    expect(shadowReceiverVisible(5.5, -Infinity, WATER_SURFACE_RECEIVER)).toBe(false);
    expect(shadowReceiverVisible(2.0, 2.0, AQUARIUM_SEABED_RECEIVER)).toBe(true);
    expect(shadowReceiverVisible(2.0, 4.2, AQUARIUM_SEABED_RECEIVER)).toBe(false);
  });

  it('casts elongated directional shadows for tall flat rides like Ferris Wheel and Carousel', () => {
    const map = {
      width: 16,
      height: 16,
      heights: new Uint8Array(256).fill(2),
      slope: new Uint8Array(256),
      surface: new Uint8Array(256),
      waterLevel: new Uint8Array(256),
    };
    const snapshot = createSnapshot({
      guests: 0,
      staff: 0,
      litter: 0,
      vehicles: 0,
      cars: 0,
      rides: 2,
    });
    snapshot.rides.count = 2;
    const setRide = (slot: number, id: number, type: RideType, rx: number, ry: number) => {
      const o = slot * RIDE_INFO_STRIDE;
      snapshot.rideInfo[o + RideInfo.Id] = id;
      snapshot.rideInfo[o + RideInfo.Type] = type;
      snapshot.rideInfo[o + RideInfo.RideX] = rx;
      snapshot.rideInfo[o + RideInfo.RideY] = ry;
      snapshot.rideInfo[o + RideInfo.Dir] = 0;
      snapshot.rideInfo[o + RideInfo.BaseLevel] = 2;
    };
    setRide(0, 1, RideType.MerryGoRound, 4, 6);
    setRide(1, 2, RideType.FerrisWheel, 9, 6);

    const shadows = new GroundShadows();
    const tiles: GroundShadowTile[] = [];
    shadows.draw(
      snapshot,
      map,
      { x: 0, y: 120, zoom: 1, rotation: 0 },
      1280,
      800,
      0,
      new CoasterScene(),
      (tile) => tiles.push({ ...tile }),
      undefined,
      new Set(),
    );
    // Ferris wheel uses elongated capsule shadows (ribbonHalf > 0, feather === 0)
    expect(tiles.some((t) => t.ribbonHalf > 0 && t.feather === 0)).toBe(true);
    expect(tiles.length).toBeGreaterThanOrEqual(4);
    expect(TRACK_Z_STEP).toBeGreaterThan(0);
  });
});

describe('Canvas2D shadow mask', () => {
  it('darkens the receiving tile and leaves the original depth and covered pixels intact', () => {
    const width = 66;
    const height = 34;
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    const heights = new Float32Array(width * height).fill(3);
    const centre = 17 * width + 33;
    heights[centre + 1] = 4;
    const tile = {
      x: 0,
      y: 0,
      u: 0.5,
      v: 0.5,
      spanU: 1,
      spanV: 1,
      major: 0.4,
      minor: 0.3,
      reachU: 0.4,
      reachV: 0.4,
      alpha: 0.35,
      base: 3,
      slope: 0,
      water: 0,
      axisX: SHADOW_X,
      axisY: SHADOW_Y,
      ribbonHalf: 0,
      feather: 0,
    };
    const image = {
      width,
      height,
      data,
      colorSpace: 'srgb',
      pixelFormat: 'rgba-unorm8',
    } as ImageData;
    const transform = { scale: 1, x: 33, y: 49 };
    paintGroundShadow(tile, image, heights, transform);
    expect(data[centre * 4]).toBeLessThan(200);
    expect(data[(centre + 1) * 4]).toBe(255);
    expect(data[0]).toBe(255);
    expect(heights[centre]).toBe(3);
    expect(heights[centre + 1]).toBe(4);
    data.fill(255);
    paintGroundShadow({ ...tile, water: 3.5 }, image, heights, transform);
    expect(data.every((byte) => byte === 255)).toBe(true);

    // Continuous ribbon mode paints smoothly along its oriented axis and respects water surface receiver
    data.fill(255);
    paintGroundShadow(
      {
        ...tile,
        base: 5.5,
        water: WATER_SURFACE_RECEIVER,
        axisX: 1,
        axisY: 0,
        ribbonHalf: 0.35,
        feather: 0.12,
        major: 0.3,
        minor: 0.3,
        reachU: 0.47,
        reachV: 0.3,
      },
      image,
      new Float32Array(width * height).fill(2),
      { scale: 1, x: 33, y: 89 },
    );
    expect(data[centre * 4]).toBeLessThan(255);
  });
});
