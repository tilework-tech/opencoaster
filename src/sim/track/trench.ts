import { TILE_UNITS, Z_STEP } from '../core/constants';
import { PIECES_BY_ID } from './catalog';
import {
  CLEARANCE_SLACK,
  ROOF_DEPTH,
  isStraight,
  pieceTunnelPortals,
  samplePoint,
} from './clearance';
import type { TerrainTiles } from './clearance';

/** One placed piece, as in a placement command: `z` in track steps. */
export interface TrackPiecePlacement {
  pieceType: number;
  x: number;
  y: number;
  z: number;
  dir: number;
}

/**
 * A tile whose ground is cut away along the track: track below the surface that is not yet
 * covered by enough earth to be a tunnel. Depths are in z units below the ground at the tile
 * edge the track crosses; "low" and "high" are the ends at the smaller and larger coordinate
 * along the axis.
 */
export interface TrenchTile {
  index: number;
  /** 0 when the track runs along x, 1 along y. */
  axis: 0 | 1;
  /** Track centre line height (z units) at the low and high ends. */
  lowZ: number;
  highZ: number;
  lowDepth: number;
  highDepth: number;
  /** A cliff portal on an unexcavated approach tile. */
  headOnly?: boolean;
  /** Whether the trench ends in a headwall with the tunnel mouth at that end. */
  lowHead: boolean;
  highHead: boolean;
}

/** Edge midpoint in z units, sampled on one specific side of a tile boundary. */
function edgeHeight(terrain: TerrainTiles, x: number, y: number, dir: number): number {
  if (x < 0 || y < 0 || x >= terrain.width || y >= terrain.height) return -Infinity;
  const index = y * terrain.width + x;
  const mask = terrain.slope[index]!;
  const a = (dir + 1) & 3,
    b = (dir + 2) & 3;
  return terrain.heights[index]! * Z_STEP + (((mask >> a) & 1) + ((mask >> b) & 1)) * (Z_STEP / 2);
}

/**
 * The trench tiles of a set of placed pieces. Only straight pieces cut a trench; a tile is open
 * while the centre line at either edge is below the ground by less than `ROOF_DEPTH`, and
 * ends in a headwall at an edge where it is that deep.
 */
export function trenchTiles(
  terrain: TerrainTiles,
  pieces: Iterable<TrackPiecePlacement>,
): Map<number, TrenchTile> {
  const out = new Map<number, TrenchTile>();
  for (const { pieceType, x, y, z, dir } of pieces) {
    if (x < 0 || y < 0 || x >= terrain.width || y >= terrain.height) continue;
    // A cliff can meet the end of a turn, too. The crossing belongs to whichever piece
    // contains the transition, but the visible arch belongs on the exposed side.
    for (const portal of pieceTunnelPortals(terrain, pieceType, x, y, z, dir)) {
      if (!portal.valid) continue;
      const axis = (portal.facing & 1) as 0 | 1;
      const low = portal.facing < 2;
      const dx = (1 - axis) * (low ? 1 : -1),
        dy = axis * (low ? 1 : -1);
      const tx = Math.floor((portal.x + dx) / TILE_UNITS),
        ty = Math.floor((portal.y + dy) / TILE_UNITS);
      const outside = edgeHeight(terrain, tx, ty, portal.facing ^ 2);
      const inside = edgeHeight(terrain, tx - dx, ty - dy, portal.facing);
      if (
        outside === -Infinity ||
        outside - portal.z > CLEARANCE_SLACK ||
        inside - portal.z < ROOF_DEPTH
      )
        continue;
      const index = ty * terrain.width + tx;
      const tile = out.get(index) ?? {
        index,
        axis,
        lowZ: portal.z,
        highZ: portal.z,
        lowDepth: 0,
        highDepth: 0,
        lowHead: false,
        highHead: false,
        headOnly: true,
      };
      if (low) tile.lowHead = true;
      else tile.highHead = true;
      out.set(index, tile);
    }
    if (!isStraight(pieceType)) continue;
    const piece = PIECES_BY_ID[pieceType]!;
    const first = samplePoint(piece.sampleStart, x, y, z, dir);
    const last = samplePoint(piece.sampleStart + piece.sampleCount - 1, x, y, z, dir);
    const axis = (dir & 1) as 0 | 1;
    const reversed = last[axis]! < first[axis]!;
    const [low, high] = reversed ? [last, first] : [first, last];
    // A boundary coordinate alone always selects the positive-axis tile. At a cliff the
    // approach owns the floor, but the opposite tile supplies the roof over the opening.
    const lowDepth = edgeHeight(terrain, x, y, axis + 2) - low[2];
    const highDepth = edgeHeight(terrain, x, y, axis) - high[2];
    if (
      Math.min(lowDepth, highDepth) >= ROOF_DEPTH ||
      Math.max(lowDepth, highDepth) <= CLEARANCE_SLACK
    )
      continue;
    const dx = 1 - axis,
      dy = axis;
    const lowHead =
      lowDepth >= ROOF_DEPTH || edgeHeight(terrain, x - dx, y - dy, axis) - low[2] >= ROOF_DEPTH;
    const highHead =
      highDepth >= ROOF_DEPTH ||
      edgeHeight(terrain, x + dx, y + dy, axis + 2) - high[2] >= ROOF_DEPTH;
    const index = Math.floor(y) * terrain.width + Math.floor(x);
    out.set(index, {
      index,
      axis,
      lowZ: low[2],
      highZ: high[2],
      lowDepth: Math.max(0, lowDepth),
      highDepth: Math.max(0, highDepth),
      lowHead,
      highHead,
    });
  }
  return out;
}
