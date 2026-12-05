import { TRACK_STEPS_PER_LEVEL } from '../sim/core/constants';
import type { Command } from '../sim/core/commands';
import { OWNED, PATH_COST_CENTS, RIGHTS_OWNED } from '../sim/map/tile-map';
import { RIDE_CATALOG } from '../sim/rides/ride-types';
import type { RideType } from '../sim/rides/ride-types';
import { pieceByName } from '../sim/track/catalog';
import { pieceExit, rotateTile } from '../sim/track/construction';
import { rulesAllowPiece, trackRulesRefusal } from '../sim/track/piece-rules';
import { PieceFlag, TrackResult } from '../sim/track/track-types';
import type { TrackPieceDef } from '../sim/track/track-types';
import type { TrackDesign } from './format';

/** Where a design's first station piece goes: its tile, ground level and heading (0 = +x). */
export interface DesignAnchor {
  x: number;
  y: number;
  /** Land height level the station sits on. */
  level: number;
  dir: number;
}

type DesignCommand = Extract<
  Command,
  {
    type: 'setRideMode' | 'placeTrack' | 'placeRideEntrance' | 'placeRideExit' | 'setRideStatus';
  }
>;

export interface DesignPlan {
  anchor: DesignAnchor;
  /** Every piece, then the entrance and exit beside the station, then a test run. */
  commands: DesignCommand[];
  /** Tiles under the track, for site checks. */
  tiles: [number, number][];
}

const pieceOf = (name: string): TrackPieceDef => pieceByName(name)!;

/** Readable piece name for messages, e.g. `verticalLoopRight` → "vertical loop right". */
function pieceLabel(name: string): string {
  return name
    .replace(/([A-Z])/g, ' $1')
    .replace(/(\d+)/g, ' $1')
    .toLowerCase()
    .trim();
}

/** Why `rideType` cannot build this design, or null when it can build every piece. */
export function designRefusal(
  design: TrackDesign,
  rideType: RideType = design.rideType,
): string | null {
  const ride = RIDE_CATALOG[rideType];
  if (!ride?.usesTrack) return `${ride?.name ?? 'This ride'} does not run on track.`;
  if (
    design.rideMode !== undefined &&
    !ride.modes.some((entry) => entry.mode === design.rideMode)
  ) {
    return `${ride.name} does not support this design's operating mode.`;
  }
  for (const { piece, mode } of design.pieces) {
    const def = pieceOf(piece);
    const refused = ride.trackRules
      ? trackRulesRefusal(ride.trackRules, def, mode, ride.trackRules.waterCurrent ?? false) !==
        TrackResult.Ok
      : !rulesAllowPiece(undefined, def);
    if (refused) return `${ride.name} cannot build the ${pieceLabel(piece)} piece.`;
  }
  return null;
}

/**
 * Price in cents of the ride, all of its track and the path tiles laid under its entrance and exit
 * (less when those tiles are already path).
 */
export function designCost(design: TrackDesign): number {
  return design.pieces.reduce(
    (total, { piece }) => total + pieceOf(piece).cost,
    RIDE_CATALOG[design.rideType].cost + 2 * PATH_COST_CENTS,
  );
}

/**
 * The commands that build `design` for an already created ride. Piece positions are chained from
 * the anchor exactly as the construction cursor would, so the plan needs no round trip to the
 * simulation. The entrance and exit go either side of the first station tile with both sides clear.
 */
export function planDesign(design: TrackDesign, rideId: number, anchor: DesignAnchor): DesignPlan {
  const commands: DesignCommand[] = [];
  if (design.rideMode !== undefined) {
    commands.push({ type: 'setRideMode', rideId, mode: design.rideMode });
  }
  const tiles: [number, number][] = [];
  const occupied = new Set<string>();
  const stations: { x: number; y: number; dir: number }[] = [];

  // When a shuttle design includes a rear spike before its station, offset the starting piece so
  // the first station tile still lands directly on `anchor` at `anchor.level`.
  let offsetX = 0;
  let offsetY = 0;
  let offsetZ = 0;
  let walk = { x: 0, y: 0, z: 0, dir: 0 };
  for (const { piece } of design.pieces) {
    const def = pieceOf(piece);
    if (def.flags & PieceFlag.Station) {
      offsetX = walk.x;
      offsetY = walk.y;
      offsetZ = walk.z;
      break;
    }
    const next = pieceExit(def.id, walk.x, walk.y, walk.z, walk.dir);
    walk = { x: next.x, y: next.y, z: next.z, dir: next.dir };
  }
  const [rotX, rotY] = rotateTile(offsetX, offsetY, anchor.dir);

  let at = {
    x: anchor.x - rotX,
    y: anchor.y - rotY,
    z: anchor.level * TRACK_STEPS_PER_LEVEL - offsetZ,
    dir: anchor.dir,
  };
  let seenStation = false;
  let inFirstStationRun = true;
  for (const { piece, mode } of design.pieces) {
    const def = pieceOf(piece);
    commands.push({ type: 'placeTrack', rideId, pieceType: def.id, ...at, mode });
    for (const cell of def.footprint) {
      const [dx, dy] = rotateTile(cell.i, cell.j, at.dir);
      const tile: [number, number] = [at.x + dx, at.y + dy];
      if (!occupied.has(`${tile[0]},${tile[1]}`)) tiles.push(tile);
      occupied.add(`${tile[0]},${tile[1]}`);
    }
    const isStation = (def.flags & PieceFlag.Station) !== 0;
    if (isStation && inFirstStationRun) {
      seenStation = true;
      stations.push({ x: at.x, y: at.y, dir: at.dir });
    } else if (seenStation) {
      inFirstStationRun = false;
    }
    const next = pieceExit(def.id, at.x, at.y, at.z, at.dir);
    at = { x: next.x, y: next.y, z: next.z, dir: next.dir };
  }
  const free = ([x, y]: [number, number]) => !occupied.has(`${x},${y}`);
  for (const station of stations) {
    const side = (j: number): [number, number] => {
      const [dx, dy] = rotateTile(0, j, station.dir);
      return [station.x + dx, station.y + dy];
    };
    const [entrance, exit] = [side(-1), side(1)];
    if (!free(entrance) || !free(exit)) continue;
    commands.push(
      { type: 'placeRideEntrance', rideId, x: entrance[0], y: entrance[1] },
      { type: 'placeRideExit', rideId, x: exit[0], y: exit[1] },
      { type: 'setRideStatus', rideId, status: 'test' },
    );
    break;
  }
  return { anchor, commands, tiles };
}

/** The map fields a site check reads; both the simulation's map and snapshot map data have them. */
interface SiteMap {
  width: number;
  height: number;
  ownership?: Uint8Array;
}

/**
 * Why the planned track cannot go on this map, or null when every tile is on the map and owned
 * (land or construction rights). Terrain, occupancy and height are left to the simulation.
 */
export function designSiteProblem(plan: DesignPlan, map: SiteMap): string | null {
  for (const [x, y] of plan.tiles) {
    if (x < 1 || y < 1 || x >= map.width - 1 || y >= map.height - 1)
      return 'The design runs off the edge of the map here.';
    const owned = map.ownership ? map.ownership[y * map.width + x]! : OWNED;
    if ((owned & (OWNED | RIGHTS_OWNED)) === 0)
      return 'The design crosses land the park does not own.';
  }
  return null;
}
