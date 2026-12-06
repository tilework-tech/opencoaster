import { designSiteProblem } from '../../designs/planner';
import type { DesignPlan } from '../../designs/planner';
import { designHutLevel } from '../../render/design-ghost';
import type { MapData } from '../../render/renderer';
import { TRACK_STEPS_PER_LEVEL, TRACK_Z_STEP, Z_STEP } from '../../sim/core/constants';
import { FeedbackDomain } from '../../sim/core/feedback';
import { occupancyConflict } from '../../sim/map/occupancy';
import type { OccupancyVolume } from '../../sim/map/occupancy';
import { rampMask } from '../../sim/map/land';
import { popcount4 } from '../../sim/pathfinding/directions';
import { RideResult } from '../../sim/rides/ride-results';
import { PathFlag, Surface } from '../../sim/map/tile-map';
import { RIDE_CATALOG } from '../../sim/rides/ride-types';
import type { RideType } from '../../sim/rides/ride-types';
import { PIECES_BY_ID } from '../../sim/track/catalog';
import { undergroundTiles } from '../../sim/track/clearance';
import { rotateTile } from '../../sim/track/construction';
import { MAX_TRACK_LEVEL } from '../../sim/track/track-store';
import { PieceFlag, TrackResult } from '../../sim/track/track-types';
import { feedbackMessage, previewStatus } from '../../ui/track-tool';

function lowestPathEdges(map: MapData, x: number, y: number): number {
  const paths = map.pathElements;
  if (!paths) return 0;
  let height = Infinity;
  let edges = 0;
  for (let i = 0; i < paths.length; i += 6) {
    if (paths[i] !== x || paths[i + 1] !== y || paths[i + 2] >= height) continue;
    height = paths[i + 2];
    const flags = paths[i + 3];
    edges = (flags & PathFlag.Edges) | ((flags & PathFlag.Forced) >> 4);
  }
  return edges;
}

const occupancyIndexCache = new WeakMap<
  readonly OccupancyVolume[],
  { width: number; byTile: Map<number, OccupancyVolume[]> }
>();

function occupancyByTile(
  occupancies: readonly OccupancyVolume[],
  width: number,
): Map<number, OccupancyVolume[]> {
  const cached = occupancyIndexCache.get(occupancies);
  if (cached && cached.width === width) return cached.byTile;
  const byTile = new Map<number, OccupancyVolume[]>();
  for (const item of occupancies) {
    const key = item.tileY * width + item.tileX;
    const items = byTile.get(key);
    if (items) items.push(item);
    else byTile.set(key, [item]);
  }
  occupancyIndexCache.set(occupancies, { width, byTile });
  return byTile;
}

/** Checks the planned site against the latest map and snapshot, before submitting worker commands. */
export function designTrackSiteProblem(
  rideType: RideType,
  plan: DesignPlan,
  map: MapData,
  buildable: Uint8Array,
  occupancies: readonly OccupancyVolume[],
  heightCap?: number,
): string | null {
  const problem = designSiteProblem(plan, map);
  if (problem) return problem;
  const ride = RIDE_CATALOG[rideType];
  const maxLevel = Math.min(ride.trackRules?.maxLevel ?? MAX_TRACK_LEVEL, MAX_TRACK_LEVEL);
  const byTile = occupancyByTile(occupancies, map.width);
  for (const command of plan.commands) {
    if (command.type === 'placeTrack') {
      const piece = PIECES_BY_ID[command.pieceType];
      const base = command.z * TRACK_Z_STEP;
      const nearby: OccupancyVolume[] = [];
      for (const cell of piece.footprint) {
        const [dx, dy] = rotateTile(cell.i, cell.j, command.dir);
        const tile = (command.y + dy) * map.width + command.x + dx;
        const ground = map.heights[tile];
        if (
          base + cell.zMin < 0 ||
          (base + cell.zMin < ground * Z_STEP && !(piece.flags & PieceFlag.TunnelOk))
        )
          return feedbackMessage(FeedbackDomain.Track, TrackResult.BelowGround).text;
        if (base + cell.zMax > maxLevel * Z_STEP)
          return feedbackMessage(FeedbackDomain.Track, TrackResult.TooHigh).text;
        if (
          !ride.allowsWater &&
          map.surface[tile] === Surface.Water &&
          (map.waterLevel?.[tile] ?? 0) > ground
        )
          return feedbackMessage(FeedbackDomain.Track, TrackResult.OverWater).text;
        const items = byTile.get(tile);
        if (items) nearby.push(...items);
      }
      const result = previewStatus(
        map,
        buildable,
        piece,
        command,
        Infinity,
        command.z / TRACK_STEPS_PER_LEVEL,
        nearby,
        rideType,
        heightCap,
      );
      if (result !== TrackResult.Ok) return feedbackMessage(FeedbackDomain.Track, result).text;
      for (const tile of undergroundTiles(
        map,
        piece.id,
        command.x,
        command.y,
        command.z,
        command.dir,
      )) {
        if (
          (map.waterLevel?.[tile] ?? 0) > map.heights[tile] ||
          byTile
            .get(tile)
            ?.some(
              ({ kind }) =>
                kind === 'path' || kind === 'queue' || kind === 'flatRide' || kind === 'facility',
            )
        )
          return feedbackMessage(FeedbackDomain.Track, TrackResult.TunnelBlocked).text;
      }
    } else if (command.type === 'placeRideEntrance' || command.type === 'placeRideExit') {
      const { x, y } = command;
      if (x < 0 || y < 0 || x >= map.width || y >= map.height)
        return 'The design runs off the edge of the map here.';
      const tile = y * map.width + x;
      if (!buildable[tile]) return 'The design crosses land the park does not own.';
      const exit = command.type === 'placeRideExit';
      const surface = map.surface[tile];
      if (!exit && surface === Surface.Path && popcount4(lowestPathEdges(map, x, y)) >= 2)
        return feedbackMessage(FeedbackDomain.Ride, RideResult.CutsPath).text;
      const level = designHutLevel(rideType, plan.anchor.level, map.heights[tile], exit);
      const base = level * Z_STEP;
      const kind = exit ? 'rideExit' : 'rideEntrance';
      const blockers = byTile.get(tile);
      const slope = map.slope[tile];
      const needsPath = surface !== Surface.Queue && (!exit || surface !== Surface.Path);
      if (
        (needsPath && level < map.heights[tile]) ||
        (needsPath &&
          level === map.heights[tile] &&
          slope !== 0 &&
          [0, 1, 2, 3].every((dir) => rampMask(dir) !== slope)) ||
        (map.waterLevel?.[tile] ?? 0) > level ||
        blockers?.some((item) =>
          occupancyConflict(
            { tileX: x, tileY: y, base, clearance: base + Z_STEP, kind, name: '' },
            item,
          ),
        )
      )
        return `Something blocks the design's ${exit ? 'exit' : 'entrance'}.`;
    }
  }
  return null;
}
