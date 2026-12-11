import { PATH_DONATION_BOX, PATH_INFO_SIGN, PathFlag } from '../map/tile-map';
import type { TileMap } from '../map/tile-map';

/**
 * Zoo amenities (Donation Box, Exhibit Info Sign) are path additions. A guest watching an exhibit
 * from a viewing tile uses an amenity on that tile or on an ordinary path tile joined to it
 * across one edge: the viewing frontage. Walk-through exhibits also accept a Donation Box on any
 * path within `WALK_THROUGH_BOX_RADIUS` tiles of the viewing tile, such as one beside the gate.
 */
export const WALK_THROUGH_BOX_RADIUS = 2;

/** Payload bit of an amenity on path element `e`, or 0 for a queue or a path without one. */
function amenityBits(map: TileMap, e: number, bit: number): boolean {
  return e >= 0 && (map.elFlags[e]! & PathFlag.Queue) === 0 && (map.elData[e]! & bit) !== 0;
}

/**
 * Tile of the first path along the frontage of viewing tile `tile` (path element `path`) that
 * carries `bit`, or -1. The viewing tile comes first, then joined neighbours in direction order.
 * `sameExhibit(n)` rejects neighbours inside another exhibit.
 */
function frontageAmenity(
  map: TileMap,
  tile: number,
  path: number,
  bit: number,
  sameExhibit: (neighbor: number) => boolean,
): number {
  if (amenityBits(map, path, bit)) return tile;
  const edges = map.elFlags[path]! & PathFlag.Edges;
  for (let dir = 0; dir < 4; dir++) {
    if (!(edges & (1 << dir))) continue;
    const neighbor = map.neighbor(tile, dir);
    if (neighbor < 0 || !sameExhibit(neighbor)) continue;
    if (amenityBits(map, map.adjoiningPath(tile, path, dir), bit)) return neighbor;
  }
  return -1;
}

/** Whether a guest watching from viewing tile `tile` (path element `path`) sees an Info Sign. */
export function frontageHasInfoSign(
  map: TileMap,
  tile: number,
  path: number,
  sameExhibit: (neighbor: number) => boolean,
): boolean {
  return frontageAmenity(map, tile, path, PATH_INFO_SIGN, sameExhibit) >= 0;
}

/** Tile of the Donation Box serving viewing tile `tile` (path element `path`), or -1. */
export function frontageDonationBox(
  map: TileMap,
  tile: number,
  path: number,
  sameExhibit: (neighbor: number) => boolean,
  walkThrough: boolean,
): number {
  const box = frontageAmenity(map, tile, path, PATH_DONATION_BOX, sameExhibit);
  if (box >= 0 || !walkThrough) return box;
  const tx = tile % map.width;
  const ty = Math.floor(tile / map.width);
  const r = WALK_THROUGH_BOX_RADIUS;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (!map.inBounds(tx + dx, ty + dy)) continue;
      const candidate = map.index(tx + dx, ty + dy);
      if (!sameExhibit(candidate)) continue;
      for (let e = map.firstElement(candidate); e >= 0; e = map.nextElement(e)) {
        if (amenityBits(map, e, PATH_DONATION_BOX)) return candidate;
      }
    }
  }
  return -1;
}

/** Exhibit summary the placement preview needs; `ZooExhibitView` satisfies it. */
export interface AmenityExhibit {
  readonly id: number;
  readonly name: string;
  readonly walkThrough?: boolean;
  readonly viewingTiles?: readonly number[];
}

/**
 * Exhibits a Donation Box or Info Sign on tile `tile` would serve, by ascending ID. `joined(dir)`
 * reports whether the tile's path joins the neighbouring path across `dir`. This mirrors the
 * frontage rule above from the amenity's side, for the placement preview on the main thread.
 */
export function exhibitsServedFrom(
  width: number,
  height: number,
  tile: number,
  joined: (dir: number) => boolean,
  exhibits: readonly AmenityExhibit[],
  walkThroughBox: boolean,
): AmenityExhibit[] {
  const x = tile % width;
  const y = Math.floor(tile / width);
  const near = new Set<number>([tile]);
  const DX = [1, 0, -1, 0];
  const DY = [0, 1, 0, -1];
  for (let dir = 0; dir < 4; dir++) {
    const nx = x + DX[dir]!;
    const ny = y + DY[dir]!;
    if (nx >= 0 && ny >= 0 && nx < width && ny < height && joined(dir)) near.add(ny * width + nx);
  }
  const served: AmenityExhibit[] = [];
  for (const exhibit of exhibits) {
    const tiles = exhibit.viewingTiles ?? [];
    const hit = tiles.some(
      (v) =>
        near.has(v) ||
        (walkThroughBox &&
          exhibit.walkThrough === true &&
          Math.abs((v % width) - x) <= WALK_THROUGH_BOX_RADIUS &&
          Math.abs(Math.floor(v / width) - y) <= WALK_THROUGH_BOX_RADIUS),
    );
    if (hit) served.push(exhibit);
  }
  return served.sort((a, b) => a.id - b.id);
}
