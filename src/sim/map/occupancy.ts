import { liftLandingLevel, liftRiseLevels } from '../rides/special-courses';
import { rideFootprintOffsets } from '../rides/maze-size';
import type { World } from '../core/world';
import { TRACK_Z_STEP, Z_STEP } from '../core/constants';
import { barrierDefinition } from '../zoo/barriers';
import { RIDE_CATALOG, RideType } from '../rides/ride-types';
import { defaultRideHeight, isModularTowerRide } from '../rides/observation-tower';
import { PIECES_BY_ID } from '../track/catalog';
import { trackCornerVolumes } from '../track/clearance';
import { ElementType, isWallElement, PathFlag } from './tile-map';
import type { TileMap } from './tile-map';
import { PATH_ENTRANCE_MARK, PATH_EXIT_MARK } from './tile-map';
import {
  SCENERY_BY_ID,
  SceneryItem,
  type SceneryDefinition,
  type SceneryPlacementPlan,
  sceneryFollowsTerrain,
  sceneryFootprint,
  sceneryTileSupportLevel,
} from './scenery';
import {
  BOARDING_CLEARANCE_WORLD,
  PARK_ENTRANCE_CLEARANCE_WORLD,
  RIDE_CLEARANCE_WORLD,
  TRACK_CLEARANCE_WORLD,
} from './occupancy-constants';

/** Kinds used for obstruction messages and the small set of construction exceptions. */
export type OccupancyKind =
  | 'track'
  | 'station'
  | 'flatRide'
  | 'facility'
  | 'rideEntrance'
  | 'rideExit'
  | 'path'
  | 'queue'
  | 'scenery'
  | 'wall'
  | 'parkEntrance'
  | 'terrain';

/** One tile or edge of an element's occupied volume. Heights are world units, top exclusive. */
export interface OccupancyVolume {
  tileX: number;
  tileY: number;
  base: number;
  clearance: number;
  kind: OccupancyKind;
  name: string;
  /** Bit 0..3 are the occupied tile edges. Omit for a full-tile footprint. */
  edgeMask?: number;
  /** True only for a supported flat, ordinary track/path crossing. */
  levelCrossing?: boolean;
  /** Stable id of the track piece that fills this volume. */
  trackPiece?: number;
  /** A grid vertex reserved by a diagonal track connector, compared only with other connectors. */
  trackCorner?: true;
  /** Open gate or arch scenery that paths, queues, and tracks can pass underneath. */
  passThrough?: true;
  /** World-unit floor of the arch opening when a plinth sits below it on sloped terrain. */
  passThroughBase?: number;
  /** A shade roof can span a zoo barrier on the edge of a tile. */
  zooPart?: 'canopy' | 'barrier';
}

export function sceneryOccupancies(
  map: TileMap,
  item: SceneryDefinition,
  plan: SceneryPlacementPlan,
  rotation: number,
): OccupancyVolume[] {
  const top = plan.clear * Z_STEP;
  return plan.tiles.map((tile) => ({
    tileX: tile % map.width,
    tileY: Math.floor(tile / map.width),
    base: (plan.foundation ? map.heights[tile] : plan.base) * Z_STEP,
    clearance: top,
    kind: item.edgeWall ? 'wall' : 'scenery',
    name: item.name,
    ...(item.id === SceneryItem.ShadeCanopy && { zooPart: 'canopy' as const }),
    edgeMask: item.edgeWall ? 1 << rotation : undefined,
    ...(item.passThrough && !item.edgeWall
      ? {
          passThrough: true as const,
          ...(plan.foundation && map.heights[tile] < plan.base
            ? { passThroughBase: plan.base * Z_STEP }
            : {}),
        }
      : {}),
  }));
}

function passThroughAllowed(arch: OccupancyVolume, other: OccupancyVolume): boolean {
  if (!arch.passThrough || arch.kind !== 'scenery') return false;
  if (other.kind !== 'path' && other.kind !== 'queue' && other.kind !== 'track') return false;
  const floor = arch.passThroughBase ?? arch.base;
  return other.base >= floor && other.base < arch.clearance - Z_STEP;
}

/** RCT-style half-open vertical interval and tile-edge overlap test. */
export function occupancyConflict(a: OccupancyVolume, b: OccupancyVolume): boolean {
  if (a.tileX !== b.tileX || a.tileY !== b.tileY || a.trackCorner !== b.trackCorner) return false;
  if (a.edgeMask !== undefined && b.edgeMask !== undefined && !(a.edgeMask & b.edgeMask))
    return false;
  if (!(a.base < b.clearance && a.clearance > b.base)) return false;
  if (
    (a.zooPart === 'canopy' && b.zooPart === 'barrier') ||
    (a.zooPart === 'barrier' && b.zooPart === 'canopy')
  )
    return false;
  if (passThroughAllowed(a, b) || passThroughAllowed(b, a)) return false;
  const trackPath =
    (a.kind === 'track' && b.kind === 'path') || (a.kind === 'path' && b.kind === 'track');
  if (
    trackPath &&
    a.levelCrossing &&
    b.levelCrossing &&
    a.base === b.base &&
    a.kind !== 'queue' &&
    b.kind !== 'queue'
  )
    return false;
  const aPath = a.kind === 'path' || a.kind === 'queue';
  const bPath = b.kind === 'path' || b.kind === 'queue';
  const pathBoarding =
    (aPath && (b.kind === 'rideEntrance' || b.kind === 'rideExit' || b.kind === 'parkEntrance')) ||
    (bPath && (a.kind === 'rideEntrance' || a.kind === 'rideExit' || a.kind === 'parkEntrance')) ||
    (a.kind === 'wall' && bPath) ||
    (b.kind === 'wall' && aPath);
  const gateBoarding =
    (a.kind === 'parkEntrance' && (b.kind === 'rideEntrance' || b.kind === 'rideExit')) ||
    (b.kind === 'parkEntrance' && (a.kind === 'rideEntrance' || a.kind === 'rideExit'));
  if ((pathBoarding || gateBoarding) && a.base === b.base) return false;
  return true;
}

function rotate(x: number, y: number, dir: number): [number, number] {
  switch (dir & 3) {
    case 0:
      return [x, y];
    case 1:
      return [-y, x];
    case 2:
      return [-x, -y];
    default:
      return [y, -x];
  }
}

function rideName(world: World, id: number): string {
  const slot = world.rides.idToSlot[id];
  const type = slot >= 0 ? world.rides.cols.typeId[slot] : -1;
  return `${RIDE_CATALOG[type as RideType]?.name ?? 'Ride'} ${id + 1}`;
}

/** Returns the placed ride's track clearance, falling back for non-RCT2 ride definitions. */
export function trackClearanceForRide(world: World, id: number): number {
  const slot = world.rides.idToSlot[id];
  const type = slot >= 0 ? (world.rides.cols.typeId[slot] as RideType) : (-1 as RideType);
  if (type === RideType.TerraceLift) return (liftRiseLevels(world, id) + 1) * Z_STEP;
  return RIDE_CATALOG[type]?.trackClearanceWorld ?? TRACK_CLEARANCE_WORLD;
}

/** Builds the live placed-element index from authoritative sim state. */
export function worldOccupancies(world: World, includeTrackCorners = false): OccupancyVolume[] {
  const out: OccupancyVolume[] = [];
  const map = world.map;
  for (let tile = 0; tile < map.width * map.height; tile++) {
    const tileX = tile % map.width;
    const tileY = (tile / map.width) | 0;
    for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
      const type = map.elType[e];
      const isPath = type === ElementType.Path;
      const isScenery = type === ElementType.SmallScenery || type === ElementType.LargeScenery;
      const item = isScenery ? SCENERY_BY_ID[map.elData[e]] : undefined;
      const wall = isWallElement(type, map.elData[e]);
      const barrier = type === ElementType.Wall ? barrierDefinition(map.elData[e]) : undefined;
      const base = map.elBase[e];
      const ground = map.heights[tile];
      let support = sceneryTileSupportLevel(item ?? ({} as never), ground, map.slope[tile], 0);
      if (item && item.footprint) {
        const rot = map.elFlags[e] & 3;
        const cells = sceneryFootprint(item, rot);
        const pointed = cells[map.elFlags[e] >>> 2];
        if (pointed) {
          const ax = tileX - pointed[0];
          const ay = tileY - pointed[1];
          let maxSupport = 0;
          for (const [dx, dy] of cells) {
            const cx = ax + dx;
            const cy = ay + dy;
            if (!map.inBounds(cx, cy)) continue;
            const ci = map.index(cx, cy);
            maxSupport = Math.max(
              maxSupport,
              sceneryTileSupportLevel(item, map.heights[ci], map.slope[ci], rot),
            );
          }
          support = maxSupport;
        }
      }
      const hasPlinth =
        item && !wall && !sceneryFollowsTerrain(item) && !item.roof && base <= support;
      const markedEntrance = isPath && (map.elData[e] & PATH_ENTRANCE_MARK) !== 0;
      const markedExit = isPath && (map.elData[e] & PATH_EXIT_MARK) !== 0;
      out.push({
        tileX,
        tileY,
        base: (hasPlinth ? Math.min(ground, base) : base) * Z_STEP,
        clearance: map.elClear[e] * Z_STEP,
        kind: markedEntrance
          ? 'rideEntrance'
          : markedExit
            ? 'rideExit'
            : isPath && (map.elFlags[e] & PathFlag.Queue) !== 0
              ? 'queue'
              : type === ElementType.Path
                ? 'path'
                : wall
                  ? 'wall'
                  : type === ElementType.Entrance
                    ? 'parkEntrance'
                    : 'scenery',
        name:
          markedEntrance || markedExit
            ? `Ride ${map.elData[e] & PATH_ENTRANCE_MARK ? 'entrance' : 'exit'}`
            : isPath
              ? 'Path'
              : (item?.name ?? barrier?.name ?? (wall ? 'Wall' : 'Scenery')),
        ...(barrier && { zooPart: 'barrier' as const }),
        ...(item?.id === SceneryItem.ShadeCanopy && { zooPart: 'canopy' as const }),
        edgeMask: wall ? 1 << (map.elFlags[e] & 3) : undefined,
        levelCrossing: isPath && (map.elFlags[e] & (PathFlag.Queue | PathFlag.Sloped)) === 0,
        ...(item?.passThrough && !wall
          ? {
              passThrough: true as const,
              ...(hasPlinth && ground < base ? { passThroughBase: base * Z_STEP } : {}),
            }
          : {}),
      });
    }
  }

  return out.concat(rideAndEntranceOccupancies(world, includeTrackCorners));
}

/** Footprints stored outside the tile-element arrays. */
export function rideAndEntranceOccupancies(
  world: World,
  includeTrackCorners = false,
): OccupancyVolume[] {
  const out: OccupancyVolume[] = [];
  const map = world.map;
  const track = world.track.pieces;
  const tc = track.cols;
  for (let slot = 0; slot < track.count; slot++) {
    const def = PIECES_BY_ID[tc.pieceType[slot]];
    const trackClearance = trackClearanceForRide(world, tc.rideId[slot]);
    for (const cell of def.footprint) {
      const [dx, dy] = rotate(cell.i, cell.j, tc.dir[slot]);
      out.push({
        tileX: tc.x[slot] + dx,
        tileY: tc.y[slot] + dy,
        base: tc.z[slot] * TRACK_Z_STEP + cell.zMin,
        clearance: tc.z[slot] * TRACK_Z_STEP + cell.zMax + trackClearance,
        kind: def.shape === 'station' ? 'station' : 'track',
        name: rideName(world, tc.rideId[slot]),
        levelCrossing:
          def.shape === 'straight' && !def.diagonalEntry && cell.zMin === 0 && cell.zMax === 0,
        trackPiece: track.slotToId[slot],
      });
    }
    if (includeTrackCorners) {
      for (const corner of trackCornerVolumes(
        def,
        tc.x[slot],
        tc.y[slot],
        tc.z[slot],
        tc.dir[slot],
        trackClearance,
      ))
        out.push({
          ...corner,
          name: rideName(world, tc.rideId[slot]),
          trackPiece: track.slotToId[slot],
        });
    }
  }

  const rides = world.rides;
  const rc = rides.cols;
  for (let slot = 0; slot < rides.count; slot++) {
    const id = rides.slotToId[slot];
    const type = rc.typeId[slot] as RideType;
    const def = RIDE_CATALOG[type];
    if (!def) continue;
    if (!def.usesTrack) {
      const facility = def.category === 'stall' || def.category === 'facility';
      const floor = rc.baseLevel[slot]!;
      const height = isModularTowerRide(type)
        ? (rc.towerHeight[slot] || defaultRideHeight(type)) * Z_STEP
        : (def.clearanceWorld ?? RIDE_CLEARANCE_WORLD);
      const mazeLayout = type === RideType.Maze ? world.mazes.get(id) : undefined;
      if (mazeLayout && mazeLayout.tiles.size > 0) {
        for (const mazeTile of mazeLayout.tiles.keys()) {
          const tx = mazeTile % map.width;
          const ty = (mazeTile / map.width) | 0;
          out.push({
            tileX: tx,
            tileY: ty,
            base: floor * Z_STEP,
            clearance: floor * Z_STEP + height,
            kind: 'flatRide',
            name: rideName(world, id),
          });
        }
      } else {
        for (const [dx, dy] of rideFootprintOffsets(def, rc.mazeSize[slot])) {
          const [rx, ry] = rotate(dx, dy, rc.dir[slot]);
          out.push({
            tileX: rc.rideX[slot] + rx,
            tileY: rc.rideY[slot] + ry,
            base: floor * Z_STEP,
            clearance: floor * Z_STEP + height,
            kind: facility ? 'facility' : 'flatRide',
            name: rideName(world, id),
          });
        }
      }
    }
    // A stall's service tile is the ordinary footpath in front of it; nothing is built there.
    if (def.category === 'stall' || def.category === 'facility') continue;
    for (const [placed, x, y, level, kind] of [
      [
        rc.entrancePlaced[slot],
        rc.entranceX[slot],
        rc.entranceY[slot],
        rc.entranceBaseLevel[slot],
        'rideEntrance',
      ],
      [rc.exitPlaced[slot], rc.exitX[slot], rc.exitY[slot], rc.exitBaseLevel[slot], 'rideExit'],
    ] as const) {
      if (!placed || !map.inBounds(x, y)) continue;
      const tile = map.index(x, y);
      const liftLevel = liftLandingLevel(world, id, kind === 'rideExit');
      const pathEl =
        liftLevel !== undefined ? map.pathElement(tile, liftLevel) : map.pathElement(tile, -1);
      const base = (liftLevel ?? Math.max(level, pathEl >= 0 ? map.elBase[pathEl]! : 0)) * Z_STEP;
      out.push({
        tileX: x,
        tileY: y,
        base,
        clearance: base + BOARDING_CLEARANCE_WORLD,
        kind,
        name: rideName(world, id),
      });
    }
  }

  if (world.park.entranceX >= 0 && map.inBounds(world.park.entranceX, world.park.entranceY)) {
    const tile = map.index(world.park.entranceX, world.park.entranceY);
    const base = map.heights[tile] * Z_STEP;
    out.push({
      tileX: world.park.entranceX,
      tileY: world.park.entranceY,
      base,
      clearance: base + PARK_ENTRANCE_CLEARANCE_WORLD,
      kind: 'parkEntrance',
      name: 'Park entrance',
    });
  }
  return out;
}

export function firstOccupancyBlocker(
  candidates: readonly OccupancyVolume[],
  existing: readonly OccupancyVolume[],
  ignoreName?: string,
): OccupancyVolume | undefined {
  for (const candidate of candidates) {
    for (const blocker of existing) {
      if (blocker.name !== ignoreName && occupancyConflict(candidate, blocker)) return blocker;
    }
  }
  return undefined;
}

/** Occupancy produced by a not-yet-placed ride, using its full rotated footprint. */
export function ridePlacementOccupancies(
  type: number,
  x: number,
  y: number,
  dir: number,
  base: number,
  towerHeight?: number,
  mazeSize = 0,
): OccupancyVolume[] {
  const def = RIDE_CATALOG[type as RideType];
  if (!def) return [];
  const kind = def.category === 'stall' || def.category === 'facility' ? 'facility' : 'flatRide';
  const clearance =
    base +
    (isModularTowerRide(type as RideType)
      ? (towerHeight ?? defaultRideHeight(type as RideType)) * Z_STEP
      : (def.clearanceWorld ?? RIDE_CLEARANCE_WORLD));
  return rideFootprintOffsets(def, mazeSize).map(([dx, dy]) => {
    const [rx, ry] = rotate(dx, dy, dir);
    return {
      tileX: x + rx,
      tileY: y + ry,
      base,
      clearance,
      kind,
      name: `${def.name}`,
    };
  });
}

/** Ride names involved in legacy overlaps; this scan reports without changing the world. */
export function overlappingRideNames(world: World): string[] {
  const byTile = new Map<number, OccupancyVolume[]>();
  const rides = new Set<string>();
  for (const item of worldOccupancies(world)) {
    const key = item.tileY * world.map.width + item.tileX;
    const sameTile = byTile.get(key) ?? [];
    for (const other of sameTile) {
      if (item.name === other.name || !occupancyConflict(item, other)) continue;
      for (const volume of [item, other]) {
        if (
          volume.kind === 'track' ||
          volume.kind === 'station' ||
          volume.kind === 'flatRide' ||
          volume.kind === 'facility'
        )
          rides.add(volume.name);
      }
    }
    sameTile.push(item);
    byTile.set(key, sameTile);
  }
  return [...rides].sort();
}
