import { TILE_UNITS, TRACK_Z_STEP, Z_STEP } from '../core/constants';
import type { World } from '../core/world';
import { ElementType } from '../map/tile-map';
import type { TileMap } from '../map/tile-map';
import { DIR_DX, DIR_DY } from '../pathfinding/directions';
import { PIECES_BY_ID } from '../track/catalog';
import { pieceExit, rotateTile } from '../track/construction';
import { PieceFlag } from '../track/track-types';
import type { TrackPieceDef } from '../track/track-types';
import { VehicleState } from '../vehicles/vehicle-store';
import type { VehicleTrack } from '../vehicles/vehicle-track';
import { RideMode } from './ride-modes';

const MAX_LAKE_DEPTH = 24;
const MAX_LAKE_TILES = 1024;
const MAX_HIRE_LAKE_BOATS = 8;
const HIRE_SPEEDS_Q8 = [760, 710, 820, 875, 670, 970] as const;

const FULL_TURN = 65536;
const HALF_TURN = 32768;
const Q8 = 256;

export const enum HireBoatPhase {
  OnTrack = 0,
  Roaming = 1,
  Homing = 2,
  ReturningTrack = 3,
}

export type HireTerrain = Pick<TileMap, 'width' | 'height' | 'waterLevel' | 'heights' | 'slope'>;

export interface HireLakeNav {
  waterLevel: number;
  waterZ: number;
  exitTileX: number;
  exitTileY: number;
  exitDir: number;
  returnTileX: number;
  returnTileY: number;
  returnWorldX: number;
  returnWorldY: number;
  rearEntryNavigable: boolean;
  /** Compact bounding box of the connected lake in tile coordinates. */
  minX: number;
  minY: number;
  boxW: number;
  boxH: number;
  /** 1 for tiles belonging to the connected navigable lake inside the bounding box. */
  mask: Uint8Array;
  /** Exact BFS distance (tiles) from each bounding-box cell to the return tile, -1 if blocked. */
  distToReturn: Int16Array;
  /** Distance (tiles) from each bounding-box cell to the nearest shore/non-lake tile. */
  shoreDist: Uint8Array;
  /** Connected lake tiles as map indices (`y * map.width + x`), deterministic BFS order. */
  lakeTiles: Int32Array;
  /** Maximum simultaneous boats supported on this lake. */
  maxBoats: number;
  /** Deterministic FNV-1a signature of the lake geometry for map-edit invalidation. */
  signature: number;
}

interface CachedLakeNav {
  trackVersion: number;
  mapRevision: number;
  nav: HireLakeNav | null;
}

const lakeCache = new WeakMap<World, Map<number, CachedLakeNav>>();

/** Pure 32-bit deterministic hash; never touches `world.rng`. */
function hash32(a: number, b: number, c: number, d: number): number {
  let h = 0x811c9dc5;
  h = Math.imul(h ^ (a | 0), 0x01000193);
  h = Math.imul(h ^ (b | 0), 0x01000193);
  h = Math.imul(h ^ (c | 0), 0x01000193);
  h = Math.imul(h ^ (d | 0), 0x01000193);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

export function hireBoatVariant(mode: number): number {
  return Math.max(0, Math.min(HIRE_SPEEDS_Q8.length - 1, mode - RideMode.HireRowboat));
}

export function hireBoatSpeed(mode: number): number {
  return HIRE_SPEEDS_Q8[hireBoatVariant(mode)];
}

/** Whether a single tile holds navigable water matching the given track deck height. */
function tileWaterMatchesDeck(map: HireTerrain, x: number, y: number, deckZ: number): boolean {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return false;
  const tile = y * map.width + x;
  const water = map.waterLevel[tile];
  return water > map.heights[tile] && Math.abs(water * Z_STEP - deckZ) <= Z_STEP;
}

/**
 * Auto-snaps a Harbor Boat Hire dock or water-channel start placement to the lake surface height
 * when hovering over water or on a shoreline tile adjacent to water (including real dug lakes
 * whose water sits 1 level below the surrounding bank).
 */
export function hireWaterSnapLevel(
  map: Pick<TileMap, 'width' | 'height' | 'heights'> & {
    slope?: Uint8Array;
    waterLevel?: Uint8Array;
  },
  x: number,
  y: number,
  dir: number,
): number {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return 0;
  const tile = y * map.width + x;
  const ground = map.heights[tile];
  const groundTop = ground + ((map.slope?.[tile] ?? 0) !== 0 ? 1 : 0);
  const waterLevels = map.waterLevel;
  if (!waterLevels) return groundTop;

  // Directly over water: snap to the water surface instead of the seabed.
  if (waterLevels[tile] > ground) return Math.max(waterLevels[tile], groundTop);

  // On a shoreline tile: prefer the water surface directly in front of the dock exit,
  // otherwise snap to any adjacent water tile within 1 level below groundTop or above it.
  const aheadX = x + DIR_DX[dir & 3];
  const aheadY = y + DIR_DY[dir & 3];
  if (aheadX >= 0 && aheadY >= 0 && aheadX < map.width && aheadY < map.height) {
    const ahead = aheadY * map.width + aheadX;
    if (waterLevels[ahead] > map.heights[ahead] && waterLevels[ahead] >= groundTop - 1) {
      return Math.max(groundTop, waterLevels[ahead]);
    }
  }
  for (let d = 0; d < 4; d++) {
    const nx = x + DIR_DX[d];
    const ny = y + DIR_DY[d];
    if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
    const neighbor = ny * map.width + nx;
    if (waterLevels[neighbor] > map.heights[neighbor] && waterLevels[neighbor] >= groundTop - 1) {
      return Math.max(groundTop, waterLevels[neighbor]);
    }
  }
  return groundTop;
}

/**
 * Picks a launch direction (0..3) for a Harbor Boat Hire dock at `(x, y)` so its exit faces
 * open matching-level water. Preserves `preferredDir` when it already faces open water; otherwise
 * turns automatically toward the widest adjacent lake direction.
 */
export function hireDockAutoDir(
  map: Pick<TileMap, 'width' | 'height' | 'heights'> & {
    slope?: Uint8Array;
    waterLevel?: Uint8Array;
  },
  x: number,
  y: number,
  preferredDir: number,
  startRaise = 0,
): number {
  const dir0 = preferredDir & 3;
  if (x < 0 || y < 0 || x >= map.width || y >= map.height || !map.waterLevel) return dir0;
  const openAhead = (d: number): boolean => {
    const level = hireWaterSnapLevel(map, x, y, d) + startRaise;
    const ax = x + DIR_DX[d];
    const ay = y + DIR_DY[d];
    if (ax < 0 || ay < 0 || ax >= map.width || ay >= map.height) return false;
    const ahead = ay * map.width + ax;
    const water = map.waterLevel![ahead];
    return water > map.heights[ahead] && Math.abs(water - level) <= 1;
  };
  if (openAhead(dir0)) return dir0;

  let bestDir = dir0;
  let bestScore = -1;
  for (let step = 1; step <= 3; step++) {
    const d = (dir0 + step) & 3;
    if (!openAhead(d)) continue;
    const ax = x + DIR_DX[d];
    const ay = y + DIR_DY[d];
    const aheadWater = map.waterLevel[ay * map.width + ax];
    let score = 1;
    const ax2 = ax + DIR_DX[d];
    const ay2 = ay + DIR_DY[d];
    if (ax2 >= 0 && ay2 >= 0 && ax2 < map.width && ay2 < map.height) {
      const ahead2 = ay2 * map.width + ax2;
      if (map.waterLevel[ahead2] === aheadWater && aheadWater > map.heights[ahead2]) score += 4;
    }
    for (let n = 0; n < 4; n++) {
      const nx = ax + DIR_DX[n];
      const ny = ay + DIR_DY[n];
      if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
      const ni = ny * map.width + nx;
      if (map.waterLevel[ni] === aheadWater && aheadWater > map.heights[ni]) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestDir = d;
    }
  }
  return bestDir;
}

/**
 * Whether a Harbor Dock at `(x, y, z, dir)` faces navigable matching-level water right in front
 * (shoreline dock or floating lake pier launching into open water).
 */
export function hireDockHasOpenWater(
  map: HireTerrain,
  x: number,
  y: number,
  z: number,
  dir: number,
): boolean {
  const deckZ = z * TRACK_Z_STEP;
  const aheadX = x + DIR_DX[dir & 3];
  const aheadY = y + DIR_DY[dir & 3];
  return tileWaterMatchesDeck(map, aheadX, aheadY, deckZ);
}

/** Whether a non-station Harbor Boat Hire water guideway piece lies on matching-level water. */
export function hireGuidewayIsWet(
  map: HireTerrain,
  piece: TrackPieceDef,
  x: number,
  y: number,
  z: number,
  dir: number,
): boolean {
  const deckZ = z * TRACK_Z_STEP;
  return piece.footprint.every((cell) => {
    const [dx, dy] = rotateTile(cell.i, cell.j, dir);
    return tileWaterMatchesDeck(map, x + dx, y + dy, deckZ);
  });
}

/** Whether every non-station track piece of a Harbor Boat Hire ride sits in valid water. */
export function hireCourseIsWet(world: World, rideId: number): boolean {
  const { track, map } = world;
  const p = track.pieces;
  if (track.head[rideId] < 0) return false;
  for (let id = track.head[rideId]; id >= 0;) {
    const slot = p.idToSlot[id];
    const v = p.cols;
    const piece = PIECES_BY_ID[v.pieceType[slot]];
    if (
      piece.shape !== 'station' &&
      !hireGuidewayIsWet(map, piece, v.x[slot], v.y[slot], v.z[slot], v.dir[slot])
    ) {
      return false;
    }
    id = v.next[slot];
    if (id === track.head[rideId]) break;
  }
  return true;
}

/** Whether the ride has one connected section containing all its pieces and at least one station. */
function activeSectionSummary(
  world: World,
  rideId: number,
): { valid: boolean; stations: number; closed: boolean } {
  const { track } = world;
  const p = track.pieces;
  const head = track.head[rideId];
  if (head < 0 || track.count[rideId] <= 0) return { valid: false, stations: 0, closed: false };
  let count = 0;
  let stations = 0;
  let at = head;
  while (at >= 0 && count <= track.count[rideId]) {
    const slot = p.idToSlot[at];
    if (PIECES_BY_ID[p.cols.pieceType[slot]].flags & PieceFlag.Station) stations++;
    count++;
    if (at === track.tail[rideId]) break;
    at = p.cols.next[slot];
  }
  return {
    valid: count === track.count[rideId] && stations >= 1,
    stations,
    closed: track.closed[rideId] === 1,
  };
}

/** True when Harbor Boat Hire is configured as a complete closed guided water-channel circuit. */
export function isHireGuidedCircuit(world: World, rideId: number): boolean {
  const summary = activeSectionSummary(world, rideId);
  return summary.valid && summary.closed && hireCourseIsWet(world, rideId);
}

/** Builds connected-lake navigation data for a dock-only or open-ended Harbor Boat Hire ride. */
function buildHireLakeNav(world: World, rideId: number): HireLakeNav | null {
  const summary = activeSectionSummary(world, rideId);
  if (!summary.valid || summary.closed || !hireCourseIsWet(world, rideId)) return null;

  const { map, track } = world;
  const p = track.pieces;
  const c = p.cols;

  // Exclude tiles occupied by this ride's own placed pieces so boats don't clip through piers/walls.
  const pieceTiles = new Set<number>();
  for (let id = track.head[rideId]; id >= 0;) {
    const slot = p.idToSlot[id];
    const def = PIECES_BY_ID[c.pieceType[slot]];
    const dir = c.dir[slot];
    for (const cell of def.footprint) {
      const [rx, ry] = rotateTile(cell.i, cell.j, dir);
      const tx = c.x[slot] + rx;
      const ty = c.y[slot] + ry;
      if (map.inBounds(tx, ty)) pieceTiles.add(map.index(tx, ty));
    }
    if (id === track.tail[rideId]) break;
    id = c.next[slot];
  }

  const tailSlot = p.idToSlot[track.tail[rideId]];
  const exit = pieceExit(
    c.pieceType[tailSlot],
    c.x[tailSlot],
    c.y[tailSlot],
    c.z[tailSlot],
    c.dir[tailSlot],
  );
  const exitZ = exit.z * TRACK_Z_STEP;
  if (!map.inBounds(exit.x, exit.y)) return null;
  const startCell = map.index(exit.x, exit.y);
  if (pieceTiles.has(startCell)) return null;

  const water = map.waterLevel[startCell];
  if (Math.abs(water * Z_STEP - exitZ) > Z_STEP) return null;

  const hasLowPier = (cell: number): boolean => {
    for (let e = map.firstElement(cell); e >= 0; e = map.nextElement(e)) {
      if (map.elType[e] === ElementType.Path && map.elBase[e] <= water + 1) return true;
    }
    return false;
  };

  const navigable = (cell: number): boolean =>
    !pieceTiles.has(cell) &&
    !hasLowPier(cell) &&
    map.waterLevel[cell] === water &&
    water > map.heights[cell] &&
    map.canBuild(cell);

  if (!navigable(startCell)) return null;

  // Deterministic BFS over connected lake water.
  const visited = new Set<number>([startCell]);
  const queue = [startCell];
  const depth = [0];
  let minX = exit.x;
  let maxX = exit.x;
  let minY = exit.y;
  let maxY = exit.y;

  for (let cursor = 0; cursor < queue.length && queue.length < MAX_LAKE_TILES; cursor++) {
    if (depth[cursor] >= MAX_LAKE_DEPTH) continue;
    const cell = queue[cursor];
    const x = cell % map.width;
    const y = (cell / map.width) | 0;
    for (let d = 0; d < 4; d++) {
      const nx = x + DIR_DX[d];
      const ny = y + DIR_DY[d];
      if (!map.inBounds(nx, ny)) continue;
      const next = map.index(nx, ny);
      if (visited.has(next) || !navigable(next)) continue;
      visited.add(next);
      queue.push(next);
      depth.push(depth[cursor] + 1);
      if (nx < minX) minX = nx;
      if (nx > maxX) maxX = nx;
      if (ny < minY) minY = ny;
      if (ny > maxY) maxY = ny;
      if (queue.length >= MAX_LAKE_TILES) break;
    }
  }

  // Check if the dock's rear entry tile is also in the same connected lake (floating pier!).
  const headSlot = p.idToSlot[track.head[rideId]];
  const headDir = c.dir[headSlot];
  const rearX = c.x[headSlot] - DIR_DX[headDir];
  const rearY = c.y[headSlot] - DIR_DY[headDir];
  const rearCell = map.inBounds(rearX, rearY) ? map.index(rearX, rearY) : -1;
  const rearEntryNavigable = rearCell >= 0 && visited.has(rearCell);

  const returnTileX = rearEntryNavigable ? rearX : exit.x;
  const returnTileY = rearEntryNavigable ? rearY : exit.y;
  const returnCell = rearEntryNavigable ? rearCell : startCell;

  const boxW = maxX - minX + 1;
  const boxH = maxY - minY + 1;
  const boxSize = boxW * boxH;
  const mask = new Uint8Array(boxSize);
  const distToReturn = new Int16Array(boxSize).fill(-1);
  const shoreDist = new Uint8Array(boxSize).fill(255);

  for (let i = 0; i < queue.length; i++) {
    const cell = queue[i];
    const x = cell % map.width;
    const y = (cell / map.width) | 0;
    mask[(y - minY) * boxW + (x - minX)] = 1;
  }

  // Exact BFS distances back to returnCell (guarantees homing never gets stuck behind islands).
  const retLocal = (returnTileY - minY) * boxW + (returnTileX - minX);
  distToReturn[retLocal] = 0;
  const retQueue = [retLocal];
  for (let cursor = 0; cursor < retQueue.length; cursor++) {
    const loc = retQueue[cursor];
    const lx = loc % boxW;
    const ly = (loc / boxW) | 0;
    const nextDist = distToReturn[loc] + 1;
    for (let d = 0; d < 4; d++) {
      const nlx = lx + DIR_DX[d];
      const nly = ly + DIR_DY[d];
      if (nlx < 0 || nly < 0 || nlx >= boxW || nly >= boxH) continue;
      const nloc = nly * boxW + nlx;
      if (!mask[nloc] || distToReturn[nloc] >= 0) continue;
      distToReturn[nloc] = nextDist;
      retQueue.push(nloc);
    }
  }

  // Multi-source BFS for distance from shoreline/boundary tiles.
  const shoreQueue: number[] = [];
  for (let ly = 0; ly < boxH; ly++) {
    for (let lx = 0; lx < boxW; lx++) {
      const loc = ly * boxW + lx;
      if (!mask[loc]) continue;
      let edge = false;
      for (let d = 0; d < 4; d++) {
        const nlx = lx + DIR_DX[d];
        const nly = ly + DIR_DY[d];
        if (nlx < 0 || nly < 0 || nlx >= boxW || nly >= boxH || !mask[nly * boxW + nlx]) {
          edge = true;
          break;
        }
      }
      if (edge) {
        shoreDist[loc] = 0;
        shoreQueue.push(loc);
      }
    }
  }
  for (let cursor = 0; cursor < shoreQueue.length; cursor++) {
    const loc = shoreQueue[cursor];
    const lx = loc % boxW;
    const ly = (loc / boxW) | 0;
    const nextDist = Math.min(254, shoreDist[loc] + 1);
    for (let d = 0; d < 4; d++) {
      const nlx = lx + DIR_DX[d];
      const nly = ly + DIR_DY[d];
      if (nlx < 0 || nly < 0 || nlx >= boxW || nly >= boxH) continue;
      const nloc = nly * boxW + nlx;
      if (!mask[nloc] || shoreDist[nloc] <= nextDist) continue;
      shoreDist[nloc] = nextDist;
      shoreQueue.push(nloc);
    }
  }

  // Compute deterministic signature for map-edit invalidation.
  let sig = 0x811c9dc5;
  const mix = (v: number) => {
    sig = Math.imul(sig ^ (v | 0), 0x01000193) >>> 0;
  };
  mix(water);
  mix(startCell);
  mix(returnCell);
  mix(queue.length);
  for (let i = 0; i < queue.length; i++) mix(queue[i]);

  const tileCount = queue.length;
  const maxBoats =
    tileCount <= 2
      ? 1
      : tileCount <= 5
        ? 2
        : Math.min(MAX_HIRE_LAKE_BOATS, Math.max(2, Math.floor(Math.sqrt(tileCount) * 0.9)));

  const returnWorldX = returnTileX * TILE_UNITS + TILE_UNITS / 2;
  const returnWorldY = returnTileY * TILE_UNITS + TILE_UNITS / 2;

  return {
    waterLevel: water,
    waterZ: water * Z_STEP,
    exitTileX: exit.x,
    exitTileY: exit.y,
    exitDir: exit.dir,
    returnTileX,
    returnTileY,
    returnWorldX,
    returnWorldY,
    rearEntryNavigable,
    minX,
    minY,
    boxW,
    boxH,
    mask,
    distToReturn,
    shoreDist,
    lakeTiles: Int32Array.from(queue),
    maxBoats,
    signature: sig,
  };
}

/** Cold-cached connected lake navigation for an open Harbor Boat Hire ride. */
export function getHireLakeNav(world: World, rideId: number): HireLakeNav | null {
  const { track, map } = world;
  if (track.head[rideId] < 0 || track.closed[rideId] === 1) return null;
  let byRide = lakeCache.get(world);
  if (!byRide) lakeCache.set(world, (byRide = new Map()));
  const version = track.version[rideId];
  const current = byRide.get(rideId);
  if (current && current.trackVersion === version && current.mapRevision === map.revision) {
    return current.nav;
  }
  const nav = buildHireLakeNav(world, rideId);
  byRide.set(rideId, { trackVersion: version, mapRevision: map.revision, nav });
  return nav;
}

/** Whether a Harbor Boat Hire layout is ready to test and operate (closed guided loop OR open lake). */
export function isHireCourseComplete(world: World, rideId: number): boolean {
  if (isHireGuidedCircuit(world, rideId)) return true;
  return getHireLakeNav(world, rideId) !== null;
}

/** Stable signature of a Harbor Boat Hire course for map-edit invalidation (`0` when invalid). */
export function getHireCourseSignature(world: World, rideId: number): number {
  if (isHireGuidedCircuit(world, rideId)) return 1;
  const nav = getHireLakeNav(world, rideId);
  return nav ? (nav.signature === 0 || nav.signature === 1 ? 2 : nav.signature) : 0;
}

/** Maximum simultaneous boats for a free-roaming Harbor Boat Hire lake. */
export function hireLakeBoatLimit(world: World, rideId: number): number {
  return getHireLakeNav(world, rideId)?.maxBoats ?? 1;
}

export function hireBoatFreeRoamPhase(
  cols: World['vehicles']['cols'],
  slot: number,
): HireBoatPhase {
  return (cols.carMotion2[slot] & 3) as HireBoatPhase;
}

export function isHireBoatFreeRoaming(cols: World['vehicles']['cols'], slot: number): boolean {
  return (cols.carMotion2[slot] & 3) !== HireBoatPhase.OnTrack;
}

export function resetHireBoatMotion(cols: World['vehicles']['cols'], slot: number): void {
  cols.carMotion2[slot] = 0;
  cols.carMotion3[slot] = 0;
  cols.carMotion4[slot] = 0;
  cols.carMotion5[slot] = 0;
  cols.spin[slot] = 0;
  cols.spinRate[slot] = 0;
}

function packMotion2(phase: HireBoatPhase, roamTicks: number, waypointStep: number): number {
  return (
    (phase & 3) | ((Math.min(0x3fff, roamTicks) & 0x3fff) << 2) | ((waypointStep & 0x3fff) << 16)
  );
}

function unpackRoamTicks(word: number): number {
  return (word >>> 2) & 0x3fff;
}

function unpackWaypointStep(word: number): number {
  return (word >>> 16) & 0x3fff;
}

function packTarget(tx: number, ty: number): number {
  return (tx & 0xfff) | ((ty & 0xfff) << 12);
}

function unpackTargetX(word: number): number {
  return word & 0xfff;
}

function unpackTargetY(word: number): number {
  return (word >>> 12) & 0xfff;
}

function packMotion5(fracX: number, fracY: number, waypointTimer: number): number {
  return (
    (fracX & 0xff) | ((fracY & 0xff) << 8) | ((Math.min(0x7fff, waypointTimer) & 0x7fff) << 16)
  );
}

function angleFromDir(dir: number): number {
  return ((dir & 3) * 16384) & 0xffff;
}

function angleFromVec(dx: number, dy: number): number {
  const rad = Math.atan2(dy, dx);
  return ((Math.round((rad / (Math.PI * 2)) * FULL_TURN) % FULL_TURN) + FULL_TURN) & 0xffff;
}

function shortestAngleDiff(target: number, current: number): number {
  let diff = (target - current) & 0xffff;
  if (diff >= HALF_TURN) diff -= FULL_TURN;
  return diff;
}

function navCell(nav: HireLakeNav, tx: number, ty: number): number {
  const lx = tx - nav.minX;
  const ly = ty - nav.minY;
  if (lx < 0 || ly < 0 || lx >= nav.boxW || ly >= nav.boxH) return -1;
  const loc = ly * nav.boxW + lx;
  return nav.mask[loc] ? loc : -1;
}

function isWorldPointNavigable(nav: HireLakeNav, wx: number, wy: number): boolean {
  return navCell(nav, wx >> 8, wy >> 8) >= 0;
}

/** Chooses a scenic lake tile spread across distinct sectors per boat, using only pure hashes. */
function pickScenicWaypoint(
  nav: HireLakeNav,
  mapWidth: number,
  seed: number,
  step: number,
  curX: number,
  curY: number,
  fanSlot = 0,
): [number, number] {
  const count = nav.lakeTiles.length;
  if (count <= 1) return [nav.exitTileX, nav.exitTileY];

  // Spread departing boats across an open fan around the exit direction; subsequent legs explore widely.
  const exitRad = ((nav.exitDir & 3) * Math.PI) / 2;
  const fanOffsets = [-1.15, 1.15, -0.55, 0.55, 0, -0.85, 0.85, 0.25] as const;
  const sectorAngle =
    step === 0
      ? exitRad + fanOffsets[fanSlot & 7]!
      : (((seed & 7) + step * 3) % 8) * ((Math.PI * 2) / 8);
  const sectorDx = Math.cos(sectorAngle);
  const sectorDy = Math.sin(sectorAngle);

  let bestX = nav.exitTileX;
  let bestY = nav.exitTileY;
  let bestScore = -1e9;
  const candidates = Math.min(count, 24);
  const stride = Math.max(1, Math.floor(count / candidates));
  const offset = hash32(seed, step, count, 0x2c1b3c6d) % count;

  for (let i = 0; i < candidates; i++) {
    const idx = (offset + i * stride) % count;
    const cell = nav.lakeTiles[idx];
    const tx = cell % mapWidth;
    const ty = (cell / mapWidth) | 0;
    const loc = (ty - nav.minY) * nav.boxW + (tx - nav.minX);
    const wx = tx * TILE_UNITS + TILE_UNITS / 2;
    const wy = ty * TILE_UNITS + TILE_UNITS / 2;
    const distFromCur = Math.hypot(wx - curX, wy - curY) / TILE_UNITS;
    const distFromDock = Math.hypot(tx - nav.exitTileX, ty - nav.exitTileY);
    const dirDot =
      distFromDock > 0.1
        ? ((tx - nav.exitTileX) * sectorDx + (ty - nav.exitTileY) * sectorDy) / distFromDock
        : 0;
    const jitter = (hash32(seed, step, idx, 0x9e3779b9) & 255) / 255;
    // Treat all non-shoreline interior tiles equally so boats explore bays/corners, not just the center.
    const openBonus = nav.shoreDist[loc] >= 1 ? 1.4 : 0;
    const score =
      openBonus +
      Math.min(distFromCur, 8) * 0.75 +
      dirDot * (step === 0 ? 4.8 : 1.8) +
      jitter * 1.4;
    if (score > bestScore) {
      bestScore = score;
      bestX = tx;
      bestY = ty;
    }
  }
  return [bestX, bestY];
}

function rentalDurationTicks(nav: HireLakeNav, testing: boolean): number {
  const n = nav.lakeTiles.length;
  if (n <= 4) return testing ? 140 : 210;
  return Math.min(
    testing ? 320 : 920,
    (testing ? 120 : 220) + Math.floor(Math.sqrt(n) * (testing ? 22 : 72)),
  );
}

/** Transitions a boat from the end of an open dock/channel onto the connected lake. */
export function enterHireLakeRoam(
  world: World,
  track: VehicleTrack,
  slot: number,
  nav: HireLakeNav,
): void {
  const cols = world.vehicles.cols;
  const rideId = track.rideId;
  const rideSlot = world.rides.idToSlot[rideId];
  const mode = rideSlot >= 0 ? world.rides.cols.mode[rideSlot] : RideMode.HireRowboat;
  const cycles = rideSlot >= 0 ? world.rides.cols.cyclesCompleted[rideSlot] : 0;
  const entityId = world.vehicles.slotToId[slot];

  const seed = hash32(
    rideId * 31 + hireBoatVariant(mode),
    entityId * 17 + slot,
    cols.completedCircuits[slot] * 13 + cycles,
    0x4b0a7123,
  );

  // Place boat cleanly at the entry of the first lake tile just past the track tail.
  const entryX =
    nav.exitTileX * TILE_UNITS + TILE_UNITS / 2 - DIR_DX[nav.exitDir] * (TILE_UNITS / 4);
  const entryY =
    nav.exitTileY * TILE_UNITS + TILE_UNITS / 2 - DIR_DY[nav.exitDir] * (TILE_UNITS / 4);
  const startX = isWorldPointNavigable(nav, entryX, entryY)
    ? entryX
    : nav.exitTileX * TILE_UNITS + TILE_UNITS / 2;
  const startY = isWorldPointNavigable(nav, entryX, entryY)
    ? entryY
    : nav.exitTileY * TILE_UNITS + TILE_UNITS / 2;

  cols.x[slot] = startX;
  cols.y[slot] = startY;
  cols.z[slot] = nav.waterZ;
  cols.spin[slot] = angleFromDir(nav.exitDir);
  cols.spinRate[slot] = 0;

  const fanSlot = (entityId + cols.completedCircuits[slot] + cycles) & 7;
  const [tx, ty] = pickScenicWaypoint(nav, world.map.width, seed, 0, startX, startY, fanSlot);
  cols.carMotion2[slot] = packMotion2(HireBoatPhase.Roaming, 0, 0);
  cols.carMotion3[slot] = seed | 0;
  cols.carMotion4[slot] = packTarget(tx, ty);
  cols.carMotion5[slot] = packMotion5(0, 0, 0);
  cols.trackPos[slot] = track.totalLengthQ8;
  cols.speed[slot] = track.driveSpeedQ8 || hireBoatSpeed(mode);
}

/** Rescues a legacy v55 mid-water save into smooth homing toward the dock. */
export function maybeRescueLegacyHireBoat(
  world: World,
  track: VehicleTrack,
  slot: number,
): boolean {
  const cols = world.vehicles.cols;
  if (hireBoatFreeRoamPhase(cols, slot) !== HireBoatPhase.OnTrack) return false;
  const state = cols.state[slot];
  if (state !== VehicleState.Running && state !== VehicleState.Arriving) return false;
  const nav = getHireLakeNav(world, track.rideId);
  if (!nav) return false;
  if (!isWorldPointNavigable(nav, cols.x[slot], cols.y[slot])) return false;

  // Saved mid-trip out on the water without free-roam metadata: home smoothly back to dock.
  const dx = nav.returnWorldX - cols.x[slot];
  const dy = nav.returnWorldY - cols.y[slot];
  cols.z[slot] = nav.waterZ;
  cols.spin[slot] = angleFromVec(dx, dy);
  cols.spinRate[slot] = 0;
  cols.state[slot] = VehicleState.Running;
  cols.carMotion2[slot] = packMotion2(HireBoatPhase.Homing, 0, 0);
  cols.carMotion3[slot] = hash32(track.rideId, slot, cols.completedCircuits[slot], 0x1e6ac7) | 0;
  cols.carMotion4[slot] = packTarget(nav.returnTileX, nav.returnTileY);
  cols.carMotion5[slot] = packMotion5(0, 0, 0);
  return true;
}

/** True when another boat of the same ride is actively occupying the dock slip. */
function dockSlipBusy(world: World, rideId: number, selfSlot: number): boolean {
  const cols = world.vehicles.cols;
  for (let other = 0; other < world.vehicles.count; other++) {
    if (other === selfSlot || cols.rideId[other] !== rideId) continue;
    const st = cols.state[other];
    const phase = hireBoatFreeRoamPhase(cols, other);
    if (st === VehicleState.Unloading || phase === HireBoatPhase.ReturningTrack) return true;
    if (st === VehicleState.Waiting && cols.passengers[other] > 0) return true;
  }
  return false;
}

/** Advances a single Harbor Boat Hire vessel that is roaming, homing, or gliding back into dock. */
export function stepHireLakeBoat(
  world: World,
  track: VehicleTrack,
  slot: number,
  completeTest: () => void,
): void {
  const cols = world.vehicles.cols;
  const nav = getHireLakeNav(world, track.rideId);
  if (!nav) {
    resetHireBoatMotion(cols, slot);
    return;
  }

  const testing = cols.state[slot] === VehicleState.Testing;
  const rideSlot = world.rides.idToSlot[track.rideId];
  const mode = rideSlot >= 0 ? world.rides.cols.mode[rideSlot] : RideMode.HireRowboat;
  const baseSpeed = track.driveSpeedQ8 || hireBoatSpeed(mode);
  const phase = hireBoatFreeRoamPhase(cols, slot);

  // Phase 3: Returning smoothly inward along the open track polyline back into the dock.
  if (phase === HireBoatPhase.ReturningTrack) {
    const dockStopQ8 =
      track.stationEndSegment >= track.segmentLengths.length
        ? 0
        : Math.max(0, track.stationEndQ8 - 1);
    const prevPos = cols.trackPos[slot];
    const nextPos = Math.max(dockStopQ8, prevPos - baseSpeed);
    cols.trackPos[slot] = nextPos;
    cols.speed[slot] = baseSpeed;

    // Sample position and inward heading along the track polyline.
    const cum = track.cumulativeLengthsQ8;
    let seg = 0;
    let hi = cum.length - 2;
    while (seg < hi) {
      const mid = (seg + hi + 1) >> 1;
      if (nextPos >= cum[mid]) seg = mid;
      else hi = mid - 1;
    }
    const p = seg * 3;
    const segLenQ8 = track.segmentLengths[seg] << 8;
    const localQ8 = Math.max(0, Math.min(segLenQ8, nextPos - cum[seg]));
    const dx = track.points[p + 3] - track.points[p];
    const dy = track.points[p + 4] - track.points[p + 1];
    cols.x[slot] = track.points[p] + Math.trunc((dx * localQ8) / segLenQ8);
    cols.y[slot] = track.points[p + 1] + Math.trunc((dy * localQ8) / segLenQ8);
    cols.z[slot] =
      track.points[p + 2] +
      Math.trunc(((track.points[p + 5] - track.points[p + 2]) * localQ8) / segLenQ8);
    if (dx !== 0 || dy !== 0) cols.spin[slot] = angleFromVec(-dx, -dy);

    if (testing) {
      cols.elapsedTicks[slot]++;
      cols.speedTotal[slot] += baseSpeed;
      cols.maxSpeed[slot] = Math.min(0xffff, Math.max(cols.maxSpeed[slot], baseSpeed));
      cols.distanceTravelled[slot] += Math.max(0, prevPos - nextPos);
    }

    if (nextPos <= dockStopQ8) {
      resetHireBoatMotion(cols, slot);
      cols.completedCircuits[slot]++;
      if (testing) {
        completeTest();
        return;
      }
      cols.trackPos[slot] =
        track.stationEndSegment >= track.segmentLengths.length ? 0 : track.stationEndQ8;
      cols.speed[slot] = 0;
      cols.state[slot] = VehicleState.Unloading;
      cols.dispatchTicks[slot] = 0;
      cols.lastSegment[slot] =
        track.stationEndSegment >= track.segmentLengths.length
          ? 0xffff
          : track.stationEndSegment - 1;
    }
    return;
  }

  // Phases 1 (Roaming) & 2 (Homing) on the open connected lake.
  let curPhase = phase;
  const roamTicks = unpackRoamTicks(cols.carMotion2[slot]) + 1;
  let waypointStep = unpackWaypointStep(cols.carMotion2[slot]);
  const seed = cols.carMotion3[slot] >>> 0;
  let targetX = unpackTargetX(cols.carMotion4[slot]);
  let targetY = unpackTargetY(cols.carMotion4[slot]);
  const m5 = cols.carMotion5[slot];
  let fracX = m5 & 0xff;
  let fracY = (m5 >>> 8) & 0xff;
  let waypointTimer = (m5 >>> 16) & 0x7fff;

  const curX = cols.x[slot];
  const curY = cols.y[slot];
  const curTileX = curX >> 8;
  const curTileY = curY >> 8;
  const curLoc = navCell(nav, curTileX, curTileY);

  const rentalLimit = rentalDurationTicks(nav, testing);
  if (curPhase === HireBoatPhase.Roaming && roamTicks >= rentalLimit) {
    curPhase = HireBoatPhase.Homing;
    waypointTimer = 0;
  }

  let goalWx = targetX * TILE_UNITS + TILE_UNITS / 2;
  let goalWy = targetY * TILE_UNITS + TILE_UNITS / 2;
  let stepSpeed = baseSpeed;

  if (curPhase === HireBoatPhase.Roaming) {
    waypointTimer++;
    const distToGoal = Math.hypot(goalWx - curX, goalWy - curY);
    if (distToGoal < 210 || waypointTimer >= 170 || navCell(nav, targetX, targetY) < 0) {
      waypointStep++;
      waypointTimer = 0;
      const [nx, ny] = pickScenicWaypoint(nav, world.map.width, seed, waypointStep, curX, curY);
      targetX = nx;
      targetY = ny;
      goalWx = targetX * TILE_UNITS + TILE_UNITS / 2;
      goalWy = targetY * TILE_UNITS + TILE_UNITS / 2;
    }
  } else {
    // Homing along exact BFS distance gradient (with 2-step lookahead for smooth diagonal arcs).
    const distToMouth = Math.hypot(nav.returnWorldX - curX, nav.returnWorldY - curY);
    if (distToMouth < 110) {
      const busy = !testing && dockSlipBusy(world, track.rideId, slot);
      if (!busy || roamTicks > rentalLimit + 450) {
        if (nav.rearEntryNavigable) {
          resetHireBoatMotion(cols, slot);
          cols.completedCircuits[slot]++;
          if (testing) {
            completeTest();
            return;
          }
          cols.trackPos[slot] = 0;
          cols.x[slot] = track.points[0];
          cols.y[slot] = track.points[1];
          cols.z[slot] = track.points[2];
          cols.lastSegment[slot] = 0xffff;
          cols.state[slot] = VehicleState.Arriving;
          return;
        }
        // Enter open track tail returning inward to dock.
        cols.trackPos[slot] = track.totalLengthQ8;
        cols.carMotion2[slot] = packMotion2(HireBoatPhase.ReturningTrack, roamTicks, waypointStep);
        cols.carMotion5[slot] = packMotion5(0, 0, 0);
        return;
      }
      // Slip briefly occupied: hold gently just off the pier.
      stepSpeed = Math.trunc(baseSpeed / 3);
    }

    if (curLoc >= 0 && nav.distToReturn[curLoc] > 0) {
      let bestLx = curTileX - nav.minX;
      let bestLy = curTileY - nav.minY;
      let bestDist = nav.distToReturn[curLoc];
      // Look 1-2 tiles ahead in connected lake for smooth diagonal homing without grid zigzags.
      for (let d = 0; d < 4; d++) {
        const lx1 = curTileX - nav.minX + DIR_DX[d];
        const ly1 = curTileY - nav.minY + DIR_DY[d];
        if (lx1 < 0 || ly1 < 0 || lx1 >= nav.boxW || ly1 >= nav.boxH) continue;
        const loc1 = ly1 * nav.boxW + lx1;
        if (!nav.mask[loc1] || nav.distToReturn[loc1] < 0) continue;
        if (nav.distToReturn[loc1] < bestDist) {
          bestDist = nav.distToReturn[loc1];
          bestLx = lx1;
          bestLy = ly1;
        }
        for (let d2 = 0; d2 < 4; d2++) {
          const lx2 = lx1 + DIR_DX[d2];
          const ly2 = ly1 + DIR_DY[d2];
          if (lx2 < 0 || ly2 < 0 || lx2 >= nav.boxW || ly2 >= nav.boxH) continue;
          const loc2 = ly2 * nav.boxW + lx2;
          if (!nav.mask[loc2] || nav.distToReturn[loc2] < 0) continue;
          if (nav.distToReturn[loc2] < bestDist) {
            bestDist = nav.distToReturn[loc2];
            bestLx = lx2;
            bestLy = ly2;
          }
        }
      }
      goalWx = (nav.minX + bestLx) * TILE_UNITS + TILE_UNITS / 2;
      goalWy = (nav.minY + bestLy) * TILE_UNITS + TILE_UNITS / 2;
    } else {
      goalWx = nav.returnWorldX;
      goalWy = nav.returnWorldY;
    }
  }

  // Compute steering vector: goal attraction + organic meander + shoreline feelers + boat separation.
  const toGoalX = goalWx - curX;
  const toGoalY = goalWy - curY;
  const goalDist = Math.hypot(toGoalX, toGoalY) || 1;
  let steerX = toGoalX / goalDist;
  let steerY = toGoalY / goalDist;

  // Gentle sinusoidal meandering wave while roaming on open water (suppressed in 1-tile channels).
  const openWater = curLoc >= 0 && nav.shoreDist[curLoc] >= 1;
  if (curPhase === HireBoatPhase.Roaming && openWater) {
    const waveFreq = 0.025 + (seed & 7) * 0.004;
    const wavePhase = ((seed >>> 8) & 255) * 0.0245;
    const meander = Math.sin(roamTicks * waveFreq + wavePhase) * 0.42;
    steerX += -steerY * meander;
    steerY += steerX * meander;
  }

  // Three-feeler shoreline avoidance.
  const curRad = (cols.spin[slot] * Math.PI * 2) / FULL_TURN;
  const feelerDist = 148;
  const aheadOk = isWorldPointNavigable(
    nav,
    Math.round(curX + Math.cos(curRad) * feelerDist),
    Math.round(curY + Math.sin(curRad) * feelerDist),
  );
  const leftRad = curRad - 0.65;
  const rightRad = curRad + 0.65;
  const leftOk = isWorldPointNavigable(
    nav,
    Math.round(curX + Math.cos(leftRad) * 132),
    Math.round(curY + Math.sin(leftRad) * 132),
  );
  const rightOk = isWorldPointNavigable(
    nav,
    Math.round(curX + Math.cos(rightRad) * 132),
    Math.round(curY + Math.sin(rightRad) * 132),
  );
  let urgentTurn = false;
  if (!aheadOk) {
    urgentTurn = true;
    if (leftOk && !rightOk) {
      steerX += Math.cos(leftRad) * 2.2;
      steerY += Math.sin(leftRad) * 2.2;
    } else if (rightOk && !leftOk) {
      steerX += Math.cos(rightRad) * 2.2;
      steerY += Math.sin(rightRad) * 2.2;
    } else {
      // Turn back toward tile center or open side.
      const turnDir = (seed & 1) === 0 ? -1 : 1;
      const escapeRad = curRad + turnDir * 1.4;
      steerX += Math.cos(escapeRad) * 2.0;
      steerY += Math.sin(escapeRad) * 2.0;
    }
  } else if (!leftOk && rightOk) {
    steerX += Math.cos(rightRad) * 0.9;
    steerY += Math.sin(rightRad) * 0.9;
  } else if (!rightOk && leftOk) {
    steerX += Math.cos(leftRad) * 0.9;
    steerY += Math.sin(leftRad) * 0.9;
  }

  // Boat-to-boat separation steering so multiple hired boats gracefully curve past each other.
  const separationRadius = 350;
  for (let other = 0; other < world.vehicles.count; other++) {
    if (other === slot || cols.rideId[other] !== track.rideId) continue;
    const otherPhase = hireBoatFreeRoamPhase(cols, other);
    if (otherPhase !== HireBoatPhase.Roaming && otherPhase !== HireBoatPhase.Homing) continue;
    const ox = curX - cols.x[other];
    const oy = curY - cols.y[other];
    const d = Math.hypot(ox, oy);
    if (d > 1 && d < separationRadius) {
      const weight = ((separationRadius - d) / separationRadius) * 1.65;
      steerX += (ox / d) * weight;
      steerY += (oy / d) * weight;
    }
  }

  // Smooth nautical heading update with bounded angular velocity.
  const desiredAngle = angleFromVec(steerX, steerY);
  const diff = shortestAngleDiff(desiredAngle, cols.spin[slot]);
  const maxTurnRate = urgentTurn ? 1450 : 640;
  const desiredRate = Math.max(-maxTurnRate, Math.min(maxTurnRate, Math.trunc(diff / 3)));
  const maxAccel = urgentTurn ? 420 : 140;
  const deltaRate = Math.max(-maxAccel, Math.min(maxAccel, desiredRate - cols.spinRate[slot]));
  const nextRate = cols.spinRate[slot] + deltaRate;
  const nextAngle = (cols.spin[slot] + nextRate) & 0xffff;
  cols.spinRate[slot] = nextRate;
  cols.spin[slot] = nextAngle;

  // Integrate world position with Q8 fractional remainder.
  const moveRad = (nextAngle * Math.PI * 2) / FULL_TURN;
  const rawDxQ8 = Math.round(Math.cos(moveRad) * stepSpeed) + (fracX >= 128 ? fracX - 256 : fracX);
  const rawDyQ8 = Math.round(Math.sin(moveRad) * stepSpeed) + (fracY >= 128 ? fracY - 256 : fracY);
  const stepX = Math.round(rawDxQ8 / Q8);
  const stepY = Math.round(rawDyQ8 / Q8);
  fracX = (rawDxQ8 - stepX * Q8) & 0xff;
  fracY = (rawDyQ8 - stepY * Q8) & 0xff;

  let nextX = curX + stepX;
  let nextY = curY + stepY;

  // Hard navigable-water containment safety (guarantees boats never enter dry land or disconnected ponds).
  if (!isWorldPointNavigable(nav, nextX, nextY)) {
    if (isWorldPointNavigable(nav, nextX, curY)) {
      nextY = curY;
      fracY = 0;
    } else if (isWorldPointNavigable(nav, curX, nextY)) {
      nextX = curX;
      fracX = 0;
    } else {
      nextX = curX;
      nextY = curY;
      fracX = 0;
      fracY = 0;
      // Nudge heading toward an open cardinal neighbor or tile center.
      if (curLoc >= 0) {
        const cx = curTileX * TILE_UNITS + TILE_UNITS / 2;
        const cy = curTileY * TILE_UNITS + TILE_UNITS / 2;
        cols.spin[slot] = angleFromVec(cx - curX || 1, cy - curY);
        cols.spinRate[slot] = 0;
      }
    }
  }

  // Keep slight water margin inside narrow 1-tile corridors so boats stay cleanly centered in water.
  const finalTx = nextX >> 8;
  const finalTy = nextY >> 8;
  const localX = nextX - finalTx * TILE_UNITS;
  const localY = nextY - finalTy * TILE_UNITS;
  const margin = 36;
  if (localX < margin && navCell(nav, finalTx - 1, finalTy) < 0)
    nextX = finalTx * TILE_UNITS + margin;
  if (localX > TILE_UNITS - margin && navCell(nav, finalTx + 1, finalTy) < 0)
    nextX = finalTx * TILE_UNITS + TILE_UNITS - margin;
  if (localY < margin && navCell(nav, finalTx, finalTy - 1) < 0)
    nextY = finalTy * TILE_UNITS + margin;
  if (localY > TILE_UNITS - margin && navCell(nav, finalTx, finalTy + 1) < 0)
    nextY = finalTy * TILE_UNITS + TILE_UNITS - margin;

  const moved = Math.round(Math.hypot(nextX - curX, nextY - curY)) << 8;
  cols.x[slot] = nextX;
  cols.y[slot] = nextY;
  cols.z[slot] = nav.waterZ;
  cols.speed[slot] = stepSpeed;
  cols.carMotion2[slot] = packMotion2(curPhase, roamTicks, waypointStep);
  cols.carMotion4[slot] = packTarget(targetX, targetY);
  cols.carMotion5[slot] = packMotion5(fracX, fracY, waypointTimer);

  if (testing) {
    cols.elapsedTicks[slot]++;
    cols.speedTotal[slot] += stepSpeed;
    cols.maxSpeed[slot] = Math.min(0xffff, Math.max(cols.maxSpeed[slot], stepSpeed));
    cols.distanceTravelled[slot] += Math.max(stepSpeed, moved);
    cols.maxVerticalGQ8[slot] = Math.max(cols.maxVerticalGQ8[slot], 256);
    cols.minVerticalGQ8[slot] = Math.min(cols.minVerticalGQ8[slot], 256);
  }
}
