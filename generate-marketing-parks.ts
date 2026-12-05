#!/usr/bin/env tsx
/**
 * generate-marketing-parks.ts
 * -----------------------------------------------------------------------------
 * Builds two flagship ultra-dense OpenCoaster showcase parks using real
 * simulation APIs, steps each park 800 ticks so EVERY coaster has multiple
 * moving trains mid-drop/mid-loop, flat rides animate, boats/logs/rapids/karts/
 * railway/chairlift run, and 850-1000+ guests with colorful balloons & food
 * pack the plazas & queues.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Simulation } from '../src/sim/core/simulation';
import { setPersonPosition } from '../src/sim/core/person-position';
import { TRACK_STEPS_PER_LEVEL, TILE_UNITS, Z_STEP } from '../src/sim/core/constants';
import { Prng } from '../src/sim/core/prng';
import {
  boardingFront,
  ElementType,
  MAX_ELEMENT_BASE,
  MAX_HEIGHT,
  OWNED,
  Surface,
} from '../src/sim/map/tile-map';
import { relaxTerrain } from '../src/sim/map/land';
import { PathAddition, placePath, setPathAddition } from '../src/sim/map/paths';
import { SceneryItem, SCENERY_BY_ID, placeScenery } from '../src/sim/map/scenery';
import { LandMaterial, PathRailing, PathStyle, TerrainEdgeStyle, terrainAppearance } from '../src/sim/map/styles';
import { DIR_DX, DIR_DY } from '../src/sim/pathfinding/directions';
import { RIDE_CATALOG, RideType } from '../src/sim/rides/ride-types';
import { RideMode } from '../src/sim/rides/ride-modes';
import { RideState } from '../src/sim/rides/ride-store';
import { applyRideCommand, refreshRideQueueConnections, refreshStallFronts } from '../src/sim/rides/ride-commands';
import { createRide, isRideTested, isShopCategory, setRideOpen } from '../src/sim/rides/ride-operations';
import { FLAT_RIDE_SIZES } from '../src/sim/rides/ride-types/flat';
import { BUILTIN_DESIGNS } from '../src/designs/builtin';
import { circuit } from '../src/designs/builtin-circuit';
import { pieceByName } from '../src/sim/track/catalog';
import { circuitStatus, pieceExit, removeRideTrack, rotateTile } from '../src/sim/track/construction';
import { applyTrackCommand } from '../src/sim/track/track-commands';
import { PieceFlag, PieceMode, TrackResult } from '../src/sim/track/track-types';
import { coasterSystem } from '../src/sim/rides/coaster-system';
import { rideQueueSystem } from '../src/sim/rides/queue-system';
import { rideSystem } from '../src/sim/rides/ride-system';
import { trackSystem } from '../src/sim/track/track-system';
import { vehicleSystem } from '../src/sim/vehicles/vehicle-system';
import { maxCarsForRide, maxTrainsForRide } from '../src/sim/vehicles/ride-trains';
import { GuestState, Souvenir, spawnGuest } from '../src/sim/guests/guest-store';
import { ShopItem } from '../src/sim/rides/shop-items';
import { StaffKind, spawnStaff, setStaffCostume } from '../src/sim/staff/staff-store';
import { layOutEntrance } from '../src/sim/scenario/scenario-layout';
import { Climate, WeatherKind } from '../src/sim/weather/weather';
import { serialize, deserialize, summarizeSave, SAVE_VERSION } from '../src/save/save';
import type { World } from '../src/sim/core/world';

const OUT_DIR = process.env.OUT_DIR || '/tmp/marketing-work/out';
mkdirSync(OUT_DIR, { recursive: true });

const TEST_SYSTEMS = [trackSystem, rideSystem, rideQueueSystem, vehicleSystem, coasterSystem];

interface PieceSpec {
  piece: string;
  mode: PieceMode;
}

interface BuiltRideRecord {
  rideId: number;
  name: string;
  rideType: RideType;
  kind: 'coaster' | 'water' | 'transport' | 'flat' | 'stall' | 'special';
}

function getBuiltin(name: string) {
  const found = BUILTIN_DESIGNS.find((d) => d.name === name);
  if (!found) throw new Error(`Unknown built-in design: ${name}`);
  return found;
}

function clearSceneryAt(world: World, x: number, y: number): void {
  const map = world.map;
  if (!map.inBounds(x, y)) return;
  const i = map.index(x, y);
  for (let e = map.firstElement(i); e >= 0;) {
    const next = map.nextElement(e);
    if (map.elType[e] === ElementType.SmallScenery || map.elType[e] === ElementType.LargeScenery) {
      map.removeElement(i, e);
    }
    e = next;
  }
}

function unlockAll(world: World): void {
  for (const id of Object.values(RideType)) {
    if (typeof id === 'number') world.research.unlocked.add(id);
  }
  world.economy.cash = 999_999_900;
  world.economy.loan = 0;
  world.economy.maxLoan = 100_000_000;
}

function setTileFlat(world: World, tx: number, ty: number, lvl: number): void {
  const map = world.map;
  if (!map.inBounds(tx, ty)) return;
  map.vertexHeights[map.vertexIndex(tx, ty)] = lvl;
  map.vertexHeights[map.vertexIndex(tx + 1, ty)] = lvl;
  map.vertexHeights[map.vertexIndex(tx, ty + 1)] = lvl;
  map.vertexHeights[map.vertexIndex(tx + 1, ty + 1)] = lvl;
}

function flattenRect(world: World, x0: number, y0: number, x1: number, y1: number, lvl: number): void {
  const map = world.map;
  for (let vy = Math.max(0, y0); vy <= Math.min(map.height, y1 + 1); vy++) {
    for (let vx = Math.max(0, x0); vx <= Math.min(map.width, x1 + 1); vx++) {
      map.vertexHeights[map.vertexIndex(vx, vy)] = lvl;
    }
  }
}

function layPathLine(
  world: World,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  opts: {
    style?: PathStyle;
    railing?: PathRailing;
    additions?: PathAddition[];
    every?: number;
    z?: number;
    queue?: boolean;
  } = {},
): void {
  const dx = Math.sign(x1 - x0);
  const dy = Math.sign(y1 - y0);
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  for (let k = 0; k <= steps; k++) {
    const x = x0 + dx * k;
    const y = y0 + dy * k;
    clearSceneryAt(world, x, y);
    placePath(world.map, {
      x,
      y,
      ...(opts.z !== undefined ? { z: opts.z } : {}),
      ...(opts.style !== undefined ? { style: opts.style } : {}),
      ...(opts.railing !== undefined ? { railing: opts.railing } : {}),
      ...(opts.queue ? { queue: true } : {}),
    });
    if (opts.additions && opts.additions.length > 0 && k % (opts.every ?? 3) === 0) {
      const add = opts.additions[Math.floor(k / (opts.every ?? 3)) % opts.additions.length]!;
      setPathAddition(world.map, x, y, add);
    }
  }
}

function layPathRect(
  world: World,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  style: PathStyle,
  railing: PathRailing = PathRailing.Default,
): void {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      clearSceneryAt(world, x, y);
      placePath(world.map, { x, y, style, railing });
    }
  }
}

function buildArchedBridge(
  world: World,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  shoreZ: number,
  style: PathStyle = PathStyle.Boardwalk,
  railing: PathRailing = PathRailing.Timber,
): void {
  const dx = Math.sign(x1 - x0);
  const dy = Math.sign(y1 - y0);
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  const forwardDir = dx > 0 ? 0 : dy > 0 ? 1 : dx < 0 ? 2 : 3;
  const reverseDir = (forwardDir + 2) & 3;
  for (let k = 0; k <= steps; k++) {
    const x = x0 + dx * k;
    const y = y0 + dy * k;
    clearSceneryAt(world, x, y);
    if (k === 0) {
      placePath(world.map, { x, y, z: shoreZ, slope: forwardDir, style, railing });
    } else if (k === steps) {
      placePath(world.map, { x, y, z: shoreZ, slope: reverseDir, style, railing });
    } else {
      placePath(world.map, { x, y, z: shoreZ + 1, slope: -1, style, railing });
      if (k % 3 === 1) setPathAddition(world.map, x, y, PathAddition.Lamp);
    }
  }
}

function buildRampPath(
  world: World,
  x0: number,
  y0: number,
  dx: number,
  dy: number,
  zStart: number,
  levelsUp: number,
  style: PathStyle = PathStyle.CrazyPaving,
  railing: PathRailing = PathRailing.Timber,
): void {
  const riseDir = dx > 0 ? 0 : dy > 0 ? 1 : dx < 0 ? 2 : 3;
  for (let k = 0; k < levelsUp; k++) {
    const x = x0 + dx * k;
    const y = y0 + dy * k;
    clearSceneryAt(world, x, y);
    placePath(world.map, { x, y, z: zStart + k, slope: riseDir, style, railing });
  }
}

/**
 * Connects a ride's entrance or exit booth cleanly through its outward `boardingFront` tile
 * to the nearest walkable park path! Guarantees `queueConnected = 1`!
 */
function connectBoardingTile(
  world: World,
  bx: number,
  by: number,
  style: PathStyle = PathStyle.CrazyPaving,
  railing: PathRailing = PathRailing.Default,
  isQueue: boolean = false,
  avoidTiles?: Set<string>,
): boolean {
  const map = world.map;
  if (!map.inBounds(bx, by)) return false;
  const bIdx = map.index(bx, by);
  const pe = map.pathElement(bIdx, -1);
  if (pe < 0) return false;

  // Step 1 tile outward in the booth's exact `boardingFront` direction!
  const front = boardingFront(map, pe);
  const startX = front >= 0 ? bx + DIR_DX[front]! : bx;
  const startY = front >= 0 ? by + DIR_DY[front]! : by;
  if (!map.inBounds(startX, startY)) return false;

  const sIdx = map.index(startX, startY);
  // If the front tile is ALREADY a walkable path, we're connected!
  if (map.surface[sIdx] === Surface.Path) return true;

  // Precompute blocked flat-ride footprints
  const rideBlocked = new Set<number>();
  for (let r = 0; r < world.rides.count; r++) {
    const def = RIDE_CATALOG[world.rides.cols.typeId[r] as RideType];
    if (!def || def.usesTrack) continue;
    const rx = world.rides.cols.rideX[r]!;
    const ry = world.rides.cols.rideY[r]!;
    const sz = FLAT_RIDE_SIZES[def.id] ?? { width: 1, length: 1 };
    const dir = world.rides.cols.dir[r]! & 3;
    const rw = dir % 2 === 1 ? sz.length : sz.width;
    const rl = dir % 2 === 1 ? sz.width : sz.length;
    for (let dy = 0; dy < rl; dy++) {
      for (let dx = 0; dx < rw; dx++) {
        if (map.inBounds(rx + dx, ry + dy)) rideBlocked.add(map.index(rx + dx, ry + dy));
      }
    }
  }

  // BFS from (startX, startY) to nearest ordinary walkable Path tile
  const DIRS = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ] as const;
  const key = (x: number, y: number) => `${x},${y}`;
  const visited = new Set<string>([key(bx, by), key(startX, startY)]);
  const parent = new Map<string, [number, number]>();
  const q: [number, number][] = [[startX, startY]];
  let found: [number, number] | null = null;

  while (q.length > 0 && visited.size < 1600) {
    const [cx, cy] = q.shift()!;
    const cH = map.heights[map.index(cx, cy)]!;
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!map.inBounds(nx, ny)) continue;
      const nk = key(nx, ny);
      if (visited.has(nk)) continue;
      const ni = map.index(nx, ny);
      if (map.waterLevel[ni] > map.heights[ni]!) continue;
      if (Math.abs(map.heights[ni]! - cH) > 1) continue;
      if (map.surface[ni] === Surface.Path) {
        parent.set(nk, [cx, cy]);
        found = [nx, ny];
        break;
      }
      if (avoidTiles?.has(nk)) continue;
      if (rideBlocked.has(ni)) continue;
      if (map.ownership[ni] === 0) continue;
      let blocked = false;
      for (let e = map.firstElement(ni); e >= 0; e = map.nextElement(e)) {
        const t = map.elType[e];
        if (t !== ElementType.SmallScenery && t !== ElementType.LargeScenery) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      visited.add(nk);
      parent.set(nk, [cx, cy]);
      q.push([nx, ny]);
    }
    if (found) break;
  }

  if (!found) {
    // At minimum place a normal path on the front tile if possible
    clearSceneryAt(world, startX, startY);
    placePath(map, { x: startX, y: startY, style: PathStyle.CrazyPaving, railing });
    return false;
  }

  // Reconstruct chain from (startX, startY) inclusive up to (found) exclusive
  const chain: [number, number][] = [];
  let cur: [number, number] | undefined = parent.get(key(found[0], found[1]));
  while (cur) {
    chain.push(cur);
    if (cur[0] === startX && cur[1] === startY) break;
    cur = parent.get(key(cur[0], cur[1]));
  }
  chain.reverse(); // chain[0] = (startX, startY), chain[last] adjacent to found

  // Lay ordinary walkable path from (startX, startY) to the nearest path so queueConnected is ALWAYS 1!
  for (let i = 0; i < chain.length; i++) {
    const [px, py] = chain[i]!;
    clearSceneryAt(world, px, py);
    placePath(map, { x: px, y: py, style: PathStyle.CrazyPaving, railing });
  }
  return true;
}

function placeTrackedRide(
  world: World,
  spec: {
    name: string;
    rideType: RideType;
    anchor: [number, number, number, number];
    pieces: readonly PieceSpec[];
    rideMode?: RideMode;
    trackColour?: number;
    vehicleColour?: number;
    stationStyle?: number;
    trains?: number;
    cars?: number;
    priceCents?: number;
    queueStyle?: PathStyle;
    entrance?: [number, number];
    exit?: [number, number];
    queue?: [number, number][];
    exitPath?: [number, number][];
    kind?: BuiltRideRecord['kind'];
  },
): BuiltRideRecord | null {
  const [ax, ay, level, dir] = spec.anchor;
  const rideId = createRide(world, spec.rideType, ax, ay, dir);
  if (rideId < 0) {
    console.error(`[FAIL] createRide ${spec.name} (${spec.rideType}) at (${ax},${ay})`);
    return null;
  }
  if (spec.rideMode !== undefined) {
    applyRideCommand(world, { type: 'setRideMode', rideId, mode: spec.rideMode });
  }

  let offsetX = 0;
  let offsetY = 0;
  let offsetZ = 0;
  let walk = { x: 0, y: 0, z: 0, dir: 0 };
  for (const { piece } of spec.pieces) {
    const def = pieceByName(piece);
    if (!def) throw new Error(`Unknown piece ${piece}`);
    if (def.flags & PieceFlag.Station) {
      offsetX = walk.x;
      offsetY = walk.y;
      offsetZ = walk.z;
      break;
    }
    const next = pieceExit(def.id, walk.x, walk.y, walk.z, walk.dir);
    walk = { x: next.x, y: next.y, z: next.z, dir: next.dir };
  }
  const [rotX, rotY] = rotateTile(offsetX, offsetY, dir);
  let at = {
    x: ax - rotX,
    y: ay - rotY,
    z: level * TRACK_STEPS_PER_LEVEL - offsetZ,
    dir,
  };

  const stations: { x: number; y: number; dir: number; z: number }[] = [];
  const occupied = new Set<string>();

  for (let idx = 0; idx < spec.pieces.length; idx++) {
    const { piece, mode } = spec.pieces[idx]!;
    const def = pieceByName(piece)!;
    for (const cell of def.footprint) {
      const [dx, dy] = rotateTile(cell.i, cell.j, at.dir);
      clearSceneryAt(world, at.x + dx, at.y + dy);
      occupied.add(`${at.x + dx},${at.y + dy}`);
    }
    const res = applyTrackCommand(world, {
      type: 'placeTrack',
      rideId,
      pieceType: def.id,
      x: at.x,
      y: at.y,
      z: at.z,
      dir: at.dir,
      mode,
    });
    if (res !== TrackResult.Ok) {
      console.error(
        `[FAIL] ${spec.name} piece #${idx} (${piece}) at (${at.x},${at.y},z=${at.z},dir=${at.dir}) => TrackResult ${res} (${world.feedback.detail})`,
      );
      removeRideTrack(world, rideId);
      applyRideCommand(world, { type: 'demolishRide', rideId });
      return null;
    }
    if (def.flags & PieceFlag.Station) {
      stations.push({ x: at.x, y: at.y, dir: at.dir, z: at.z });
    }
    const next = pieceExit(def.id, at.x, at.y, at.z, at.dir);
    at = { x: next.x, y: next.y, z: next.z, dir: next.dir };
  }

  const status = circuitStatus(world, rideId);
  if (!status.complete) {
    console.error(`[FAIL] ${spec.name} incomplete circuit:`, status);
    removeRideTrack(world, rideId);
    applyRideCommand(world, { type: 'demolishRide', rideId });
    return null;
  }

  let entTile: [number, number] | null = spec.entrance ?? null;
  let extTile: [number, number] | null = spec.exit ?? null;

  if (!entTile || !extTile) {
    const trySides = (st: { x: number; y: number; dir: number; z: number }, sideJ: number): [number, number] => {
      const [dx, dy] = rotateTile(0, sideJ, st.dir);
      return [st.x + dx, st.y + dy];
    };
    const isGoodBoard = ([bx, by]: [number, number], stZ: number, sideJ: number, stDir: number): boolean => {
      if (!world.map.inBounds(bx, by)) return false;
      if (occupied.has(`${bx},${by}`)) return false;
      const idx = world.map.index(bx, by);
      if (world.map.ownership[idx] === 0) return false;
      if (world.map.waterLevel[idx] > world.map.heights[idx]!) return false;
      if (world.map.slope[idx] !== 0) return false;
      if (Math.abs(world.map.heights[idx]! * TRACK_STEPS_PER_LEVEL - stZ) > TRACK_STEPS_PER_LEVEL * 2) return false;
      if (world.map.surface[idx] === Surface.Path || world.map.surface[idx] === Surface.Queue) return false;
      // Also check that the tile 1 step further outward (its front) is in-bounds & dry!
      const [fdx, fdy] = rotateTile(0, sideJ * 2, stDir);
      const fx = bx + Math.sign(fdx);
      const fy = by + Math.sign(fdy);
      if (!world.map.inBounds(fx, fy)) return false;
      const fi = world.map.index(fx, fy);
      if (world.map.waterLevel[fi] > world.map.heights[fi]!) return false;
      if (occupied.has(`${fx},${fy}`)) return false;
      return true;
    };

    if (stations.length >= 2) {
      outerSame: for (const sideJ of [-1, 1]) {
        for (let s = 0; s < stations.length - 1; s++) {
          const c1 = trySides(stations[s]!, sideJ);
          const c2 = trySides(stations[s + 1]!, sideJ);
          if (
            isGoodBoard(c1, stations[s]!.z, sideJ, stations[s]!.dir) &&
            isGoodBoard(c2, stations[s + 1]!.z, sideJ, stations[s + 1]!.dir)
          ) {
            entTile = c1;
            extTile = c2;
            break outerSame;
          }
        }
      }
    }
    if (!entTile || !extTile) {
      outerOpp: for (const st of stations) {
        for (const [j1, j2] of [
          [-1, 1],
          [1, -1],
        ] as const) {
          const c1 = trySides(st, j1);
          const c2 = trySides(st, j2);
          if (isGoodBoard(c1, st.z, j1, st.dir) && isGoodBoard(c2, st.z, j2, st.dir)) {
            entTile = c1;
            extTile = c2;
            break outerOpp;
          }
        }
      }
    }
  }

  if (!entTile || !extTile) {
    console.error(`[FAIL] ${spec.name} could not find entrance/exit tiles near station`);
    removeRideTrack(world, rideId);
    applyRideCommand(world, { type: 'demolishRide', rideId });
    return null;
  }

  if (spec.queue) {
    for (const [qx, qy] of spec.queue) {
      clearSceneryAt(world, qx, qy);
      placePath(world.map, { x: qx, y: qy, queue: true, style: spec.queueStyle ?? PathStyle.QueueBlue });
    }
  }
  if (spec.exitPath) {
    for (const [ex, ey] of spec.exitPath) {
      clearSceneryAt(world, ex, ey);
      placePath(world.map, { x: ex, y: ey, style: PathStyle.CrazyPaving });
    }
  }

  clearSceneryAt(world, entTile[0], entTile[1]);
  clearSceneryAt(world, extTile[0], extTile[1]);
  const entRes = applyRideCommand(world, { type: 'placeRideEntrance', rideId, x: entTile[0], y: entTile[1] });
  const extRes = applyRideCommand(world, { type: 'placeRideExit', rideId, x: extTile[0], y: extTile[1] });
  if (entRes !== 0 || extRes !== 0) {
    console.error(`[FAIL] ${spec.name} boarding placement ent=${entRes} ext=${extRes} at ${entTile}/${extTile}`);
    removeRideTrack(world, rideId);
    applyRideCommand(world, { type: 'demolishRide', rideId });
    return null;
  }

  refreshRideQueueConnections(world);
  if (!spec.queue) {
    connectBoardingTile(world, entTile[0], entTile[1], spec.queueStyle ?? PathStyle.QueueBlue, PathRailing.Default, true, occupied);
  }
  if (!spec.exitPath) {
    connectBoardingTile(world, extTile[0], extTile[1], PathStyle.CrazyPaving, PathRailing.Default, false, occupied);
  }
  refreshRideQueueConnections(world);

  // If queue still somehow disconnected, ensure front tile is an ordinary path directly touching entrance
  const slot = world.rides.idToSlot[rideId]!;
  if (world.rides.cols.queueConnected[slot] === 0) {
    const eIdx = world.map.index(entTile[0], entTile[1]);
    const pe = world.map.pathElement(eIdx, -1);
    if (pe >= 0) {
      const f = boardingFront(world.map, pe);
      if (f >= 0) {
        const fx = entTile[0] + DIR_DX[f]!;
        const fy = entTile[1] + DIR_DY[f]!;
        if (world.map.inBounds(fx, fy)) {
          clearSceneryAt(world, fx, fy);
          placePath(world.map, { x: fx, y: fy, style: PathStyle.CrazyPaving });
          refreshRideQueueConnections(world);
        }
      }
    }
  }

  if (spec.trackColour !== undefined || spec.vehicleColour !== undefined) {
    applyRideCommand(world, {
      type: 'setRideColours',
      rideId,
      ...(spec.trackColour !== undefined ? { track: spec.trackColour } : {}),
      ...(spec.vehicleColour !== undefined ? { vehicle: spec.vehicleColour } : {}),
    });
  }
  if (spec.stationStyle !== undefined) {
    applyRideCommand(world, { type: 'setStationStyle', rideId, style: spec.stationStyle });
  }
  // Make rides free for marketing showcase so guests pack every queue & launch every coaster train!
  applyRideCommand(world, { type: 'setRidePrice', rideId, priceCents: 0 });

  // Enable block-sectioned multi-train mode & use full maxCars (heavy train = zero stalls on loops!)
  const hasBlock = spec.pieces.some((p) => p.mode === PieceMode.BlockBrake);
  if (hasBlock && spec.rideMode === undefined) {
    applyRideCommand(world, { type: 'setRideMode', rideId, mode: RideMode.ContinuousCircuitBlockSectioned });
  }
  const mTrains = Math.max(1, maxTrainsForRide(world, rideId));
  const mCars = Math.max(1, maxCarsForRide(world, rideId));
  const targetTrains = hasBlock || spec.rideType === RideType.LogFlume || spec.rideType === RideType.RiverRapids || spec.rideType === RideType.HarborBoatHire || spec.rideType === RideType.GoKarts || spec.rideType === RideType.AlpineSled || spec.rideType === RideType.QuarryRunner || spec.rideType === RideType.HangingTramway
    ? Math.min(spec.trains ?? mTrains, mTrains)
    : 1;
  const targetCars = spec.cars !== undefined ? Math.min(spec.cars, mCars) : mCars;
  applyRideCommand(world, { type: 'setRideTrains', rideId, trains: targetTrains, cars: targetCars });

  // Physics test lap
  const savedTick = world.tick;
  applyRideCommand(world, { type: 'setRideStatus', rideId, status: 'test' });
  for (let t = 0; t < 16_000 && !isRideTested(world, slot); t++) {
    world.tick++;
    for (const sys of TEST_SYSTEMS) sys.update(world);
  }
  world.tick = savedTick;
  if (!isRideTested(world, slot)) {
    console.warn(`[WARN] ${spec.name} did not finish test (rideType=${spec.rideType})`);
  }

  // Fast dispatch so multiple trains stay out on drops, loops, and lifts!
  world.rides.cols.minWaitTicks[slot] = 10;
  world.rides.cols.maxWaitTicks[slot] = 45;
  world.rides.cols.loadThreshold[slot] = 0;

  refreshRideQueueConnections(world);
  const openRes = applyRideCommand(world, { type: 'setRideStatus', rideId, status: 'open' });
  const isOpen = world.rides.cols.state[slot] === RideState.Open;
  console.log(
    `[TRACK] ${spec.name.padEnd(24)} id=${String(rideId).padEnd(2)} open=${String(isOpen).padEnd(5)} (res=${openRes}) tested=${isRideTested(world, slot)} exc=${(world.rides.cols.excitement[slot]! / 100).toFixed(2)} int=${(world.rides.cols.intensity[slot]! / 100).toFixed(2)} trains=${world.rides.cols.trainCount[slot]}/${mTrains} cars=${world.rides.cols.carsPerTrain[slot]}/${mCars} qConn=${world.rides.cols.queueConnected[slot]}`,
  );
  return { rideId, name: spec.name, rideType: spec.rideType, kind: spec.kind ?? 'coaster' };
}

function placeFlatRide(
  world: World,
  spec: {
    name: string;
    rideType: RideType;
    x: number;
    y: number;
    dir?: number;
    towerHeight?: number;
    mazeSize?: number;
    vehicleColour?: number;
    queueStyle?: PathStyle;
    entrance?: [number, number];
    exit?: [number, number];
    priceCents?: number;
  },
): BuiltRideRecord | null {
  const dir = spec.dir ?? 0;
  const sz = FLAT_RIDE_SIZES[spec.rideType] ?? { width: 1, length: 1 };
  const w = dir % 2 === 1 ? sz.length : sz.width;
  const l = dir % 2 === 1 ? sz.width : sz.length;
  for (let dy = 0; dy < l; dy++) {
    for (let dx = 0; dx < w; dx++) {
      clearSceneryAt(world, spec.x + dx, spec.y + dy);
    }
  }
  const rideId = createRide(world, spec.rideType, spec.x, spec.y, dir, spec.towerHeight, spec.mazeSize);
  if (rideId < 0) {
    console.error(`[FAIL] createFlatRide ${spec.name} at (${spec.x},${spec.y})`);
    return null;
  }

  let ent = spec.entrance;
  let ext = spec.exit;
  if (!ent || !ext) {
    const perim: [number, number, number, number][] = []; // [x, y, outDx, outDy]
    for (let dx = 0; dx < w; dx++) {
      perim.push([spec.x + dx, spec.y - 1, 0, -1]);
      perim.push([spec.x + dx, spec.y + l, 0, 1]);
    }
    for (let dy = 0; dy < l; dy++) {
      perim.push([spec.x - 1, spec.y + dy, -1, 0]);
      perim.push([spec.x + w, spec.y + dy, 1, 0]);
    }
    const valid = perim.filter(([px, py, odx, ody]) => {
      if (!world.map.inBounds(px, py) || !world.map.inBounds(px + odx, py + ody)) return false;
      const i = world.map.index(px, py);
      if (world.map.ownership[i] === 0) return false;
      if (world.map.waterLevel[i] > world.map.heights[i]!) return false;
      if (world.map.slope[i] !== 0) return false;
      if (world.map.surface[i] === Surface.Path || world.map.surface[i] === Surface.Queue) return false;
      const fi = world.map.index(px + odx, py + ody);
      if (world.map.waterLevel[fi] > world.map.heights[fi]!) return false;
      return true;
    });
    // Prefer tiles whose outward front tile is ALREADY a walkable path!
    valid.sort((a, b) => {
      const sA = world.map.surface[world.map.index(a[0] + a[2], a[1] + a[3])] === Surface.Path ? 10 : 0;
      const sB = world.map.surface[world.map.index(b[0] + b[2], b[1] + b[3])] === Surface.Path ? 10 : 0;
      return sB - sA;
    });
    for (const [cx, cy] of valid) {
      if (!ent) {
        clearSceneryAt(world, cx, cy);
        if (applyRideCommand(world, { type: 'placeRideEntrance', rideId, x: cx, y: cy }) === 0) {
          ent = [cx, cy];
        }
      } else if (!ext && (cx !== ent[0] || cy !== ent[1])) {
        clearSceneryAt(world, cx, cy);
        if (applyRideCommand(world, { type: 'placeRideExit', rideId, x: cx, y: cy }) === 0) {
          ext = [cx, cy];
          break;
        }
      }
    }
  } else {
    clearSceneryAt(world, ent[0], ent[1]);
    clearSceneryAt(world, ext[0], ext[1]);
    applyRideCommand(world, { type: 'placeRideEntrance', rideId, x: ent[0], y: ent[1] });
    applyRideCommand(world, { type: 'placeRideExit', rideId, x: ext[0], y: ext[1] });
  }

  if (!ent || !ext) {
    console.error(`[FAIL] flatRide ${spec.name} no ent/ext at (${spec.x},${spec.y})`);
    applyRideCommand(world, { type: 'demolishRide', rideId });
    return null;
  }

  refreshRideQueueConnections(world);
  connectBoardingTile(world, ent[0], ent[1], spec.queueStyle ?? PathStyle.QueueGold, PathRailing.Default, true);
  connectBoardingTile(world, ext[0], ext[1], PathStyle.CrazyPaving, PathRailing.Default, false);

  if (spec.rideType === RideType.Maze) {
    applyRideCommand(world, { type: 'autoCarveMaze', rideId, seed: 4242 });
  }
  if (spec.vehicleColour !== undefined) {
    applyRideCommand(world, { type: 'setRideColours', rideId, vehicle: spec.vehicleColour });
  }
  applyRideCommand(world, { type: 'setRidePrice', rideId, priceCents: 0 });
  refreshRideQueueConnections(world);
  const slot = world.rides.idToSlot[rideId]!;
  if (world.rides.cols.queueConnected[slot] === 0) {
    const eIdx = world.map.index(ent[0], ent[1]);
    const pe = world.map.pathElement(eIdx, -1);
    if (pe >= 0) {
      const f = boardingFront(world.map, pe);
      if (f >= 0) {
        const fx = ent[0] + DIR_DX[f]!;
        const fy = ent[1] + DIR_DY[f]!;
        if (world.map.inBounds(fx, fy)) {
          clearSceneryAt(world, fx, fy);
          placePath(world.map, { x: fx, y: fy, style: PathStyle.CrazyPaving });
          refreshRideQueueConnections(world);
        }
      }
    }
  }
  applyRideCommand(world, { type: 'setRideStatus', rideId, status: 'open' });
  console.log(
    `[FLAT]  ${spec.name.padEnd(24)} id=${String(rideId).padEnd(2)} open=${String(world.rides.cols.state[slot] === RideState.Open).padEnd(5)} at (${spec.x},${spec.y}) qConn=${world.rides.cols.queueConnected[slot]}`,
  );
  return { rideId, name: spec.name, rideType: spec.rideType, kind: 'flat' };
}

function placeStall(
  world: World,
  rideType: RideType,
  x: number,
  y: number,
  faceX?: number,
  faceY?: number,
  priceCents?: number,
): number {
  if (!world.map.inBounds(x, y)) return -1;
  const idx = world.map.index(x, y);
  if (world.map.surface[idx] === Surface.Path || world.map.surface[idx] === Surface.Queue) return -1;
  if (world.map.waterLevel[idx] > world.map.heights[idx]!) return -1;
  clearSceneryAt(world, x, y);
  const rideId = createRide(world, rideType, x, y, 0);
  if (rideId < 0) return -1;
  if (faceX !== undefined && faceY !== undefined) {
    applyRideCommand(world, { type: 'placeRideEntrance', rideId, x: faceX, y: faceY });
  }
  if (priceCents !== undefined) {
    applyRideCommand(world, { type: 'setRidePrice', rideId, priceCents });
  }
  setRideOpen(world, rideId, true);
  return rideId;
}

function populateParkCrowd(
  world: World,
  guestCount: number,
  seed: number,
  balloonFraction: number = 0.36,
): void {
  const rng = new Prng(seed);
  const map = world.map;
  const pathTiles: [number, number, number][] = [];
  for (let y = 3; y < map.height - 3; y++) {
    for (let x = 3; x < map.width - 3; x++) {
      const i = map.index(x, y);
      if (map.ownership[i] === 0) continue;
      if (map.surface[i] !== Surface.Path) continue;
      const pe = map.pathElement(i, -1);
      if (pe < 0) continue;
      pathTiles.push([x, y, map.elBase[pe]!]);
    }
  }
  // Also collect joinTiles directly outside every open ride entrance so queues fill immediately!
  const rideJoinTiles: [number, number, number][] = [];
  for (let slot = 0; slot < world.rides.count; slot++) {
    if (world.rides.cols.state[slot] !== RideState.Open) continue;
    const jt = world.queues.joinTile[slot]!;
    if (jt >= 0) {
      const tx = jt % map.width;
      const ty = Math.floor(jt / map.width);
      const pe = map.pathElement(jt, -1);
      if (pe >= 0) rideJoinTiles.push([tx, ty, map.elBase[pe]!]);
    }
  }
  if (pathTiles.length === 0) throw new Error('No walkable path tiles for guests!');

  const g = world.guests.cols;
  const foodItems = [
    ShopItem.Burger,
    ShopItem.IceCream,
    ShopItem.Candyfloss,
    ShopItem.Popcorn,
    ShopItem.Pizza,
    ShopItem.Drink,
  ];
  // Pre-seed 16 enthusiastic riders right outside EVERY open ride's joinTile with targetRide set!
  let seeded = 0;
  for (let rSlot = 0; rSlot < world.rides.count; rSlot++) {
    if (world.rides.cols.state[rSlot] !== RideState.Open) continue;
    const def = RIDE_CATALOG[world.rides.cols.typeId[rSlot] as RideType];
    if (!def || isShopCategory(def.category)) continue;
    const jt = world.queues.joinTile[rSlot]!;
    if (jt < 0) continue;
    const jx = jt % map.width;
    const jy = Math.floor(jt / map.width);
    const rideId = world.rides.slotToId[rSlot]!;
    const ridersForRide = def.usesTrack ? 22 : 12;
    for (let i = 0; i < ridersForRide && seeded < guestCount; i++) {
      const ok = spawnGuest(world);
      if (!ok) break;
      const slot = world.guests.count - 1;
      const guestId = world.guests.slotToId[slot]!;
      setPersonPosition(world, 'guest', guestId, jx, jy);
      g.targetRide[slot] = rideId;
      g.targetX[slot] = world.rides.cols.entranceX[rSlot]!;
      g.targetY[slot] = world.rides.cols.entranceY[rSlot]!;
      g.lostCountdown[slot] = 200;
      g.tint[slot] = rng.int(8);
      g.happiness[slot] = 185 + rng.int(30);
      g.happinessTarget[slot] = 205;
      g.hunger[slot] = 210 + rng.int(45);
      g.thirst[slot] = 210 + rng.int(45);
      g.toilet[slot] = rng.int(25);
      g.energy[slot] = 210 + rng.int(45);
      g.nausea[slot] = 0;
      g.nauseaTolerance[slot] = 3;
      g.preferredIntensity[slot] = 160 + rng.int(95);
      g.cash[slot] = 12000 + rng.int(6000);
      g.hasMap[slot] = 1;
      let souv = 0;
      if (rng.int(100) < Math.round(balloonFraction * 100)) souv |= Souvenir.Balloon;
      if (rng.int(100) < 20) souv |= Souvenir.Hat;
      if (rng.int(100) < 16) souv |= Souvenir.TShirt;
      g.souvenirs[slot] = souv;
      seeded++;
    }
  }

  for (let k = seeded; k < guestCount; k++) {
    const ok = spawnGuest(world);
    if (!ok) break;
    const slot = world.guests.count - 1;
    const guestId = world.guests.slotToId[slot]!;
    const [tx, ty] = pathTiles[rng.int(pathTiles.length)]!;
    setPersonPosition(world, 'guest', guestId, tx, ty);
    g.tint[slot] = rng.int(8);
    g.happiness[slot] = 185 + rng.int(30);
    g.happinessTarget[slot] = 205;
    g.hunger[slot] = 195 + rng.int(60);
    g.thirst[slot] = 195 + rng.int(60);
    g.toilet[slot] = rng.int(35);
    g.energy[slot] = 200 + rng.int(55);
    g.nausea[slot] = 0;
    g.nauseaTolerance[slot] = 3;
    g.preferredIntensity[slot] = 110 + rng.int(140);
    g.cash[slot] = 9500 + rng.int(8000);
    g.hasMap[slot] = 1;
    let souv = 0;
    if (rng.int(100) < Math.round(balloonFraction * 100)) souv |= Souvenir.Balloon;
    if (rng.int(100) < 20) souv |= Souvenir.Hat;
    if (rng.int(100) < 16) souv |= Souvenir.TShirt;
    g.souvenirs[slot] = souv;
    if (rng.int(100) < 24) {
      g.consumableItem[slot] = foodItems[rng.int(foodItems.length)]!;
      g.consumableTicks[slot] = 900 + rng.int(600);
    }
  }

  const costumes = ['panda', 'tiger', 'elephant', 'astronaut', 'pirate', 'knight'] as const;
  const staffSpecs: [StaffKind, number][] = [
    [StaffKind.Handyman, 16],
    [StaffKind.Mechanic, 10],
    [StaffKind.Entertainer, 6],
  ];
  for (const [kind, count] of staffSpecs) {
    for (let i = 0; i < count; i++) {
      const ok = spawnStaff(world, kind);
      if (!ok) continue;
      const slot = world.staff.count - 1;
      const sid = world.staff.slotToId[slot]!;
      const [tx, ty] = pathTiles[rng.int(pathTiles.length)]!;
      setPersonPosition(world, 'staff', sid, tx, ty);
      if (kind === StaffKind.Entertainer) {
        setStaffCostume(world, sid, costumes[i % costumes.length]!);
      }
    }
  }
}

/** Gently guides a few nearby wandering guests toward any tracked/water ride that still has few active vehicles. */
function topUpTrackedRideDispatch(world: World, seed: number): void {
  const rng = new Prng(seed);
  const g = world.guests.cols;
  const map = world.map;
  const activeByRide = new Map<number, number>();
  for (let v = 0; v < world.vehicles.count; v++) {
    if (world.vehicles.cols.speed[v] !== 0) {
      const rid = world.vehicles.cols.rideId[v]!;
      activeByRide.set(rid, (activeByRide.get(rid) ?? 0) + 1);
    }
  }
  const wandering: number[] = [];
  for (let s = 0; s < world.guests.count; s++) {
    if (g.state[s] === GuestState.Wandering && g.targetRide[s] === -1) wandering.push(s);
  }
  let wi = 0;
  for (let rSlot = 0; rSlot < world.rides.count; rSlot++) {
    if (world.rides.cols.state[rSlot] !== RideState.Open) continue;
    const def = RIDE_CATALOG[world.rides.cols.typeId[rSlot] as RideType];
    if (!def || !def.usesTrack) continue;
    const rid = world.rides.slotToId[rSlot]!;
    const targetActive =
      def.id === RideType.HarborBoatHire || def.id === RideType.LogFlume || def.id === RideType.RiverRapids
        ? 5
        : Math.max(1, world.rides.cols.trainCount[rSlot]!);
    if ((activeByRide.get(rid) ?? 0) >= targetActive) continue;
    const jt = world.queues.joinTile[rSlot]!;
    if (jt < 0) continue;
    const jx = jt % map.width;
    const jy = Math.floor(jt / map.width);
    for (let k = 0; k < 8 && wi < wandering.length; k++, wi++) {
      const s = wandering[(wi * 17 + rng.int(13)) % wandering.length]!;
      const gid = world.guests.slotToId[s]!;
      setPersonPosition(world, 'guest', gid, jx, jy);
      g.targetRide[s] = rid;
      g.targetX[s] = world.rides.cols.entranceX[rSlot]!;
      g.targetY[s] = world.rides.cols.entranceY[rSlot]!;
      g.lostCountdown[s] = 200;
      g.nauseaTolerance[s] = 3;
      g.preferredIntensity[s] = 170 + rng.int(85);
    }
  }
}

/** Ensures ~35% of wandering/queuing guests hold colorful balloons for vibrant marketing stills. */
function refreshGuestBalloons(world: World, seed: number, balloonPct: number = 36): void {
  const rng = new Prng(seed);
  const g = world.guests.cols;
  for (let s = 0; s < world.guests.count; s++) {
    if (g.state[s] === GuestState.Wandering || g.state[s] === GuestState.Queuing || g.state[s] === GuestState.Waiting) {
      if (rng.int(100) < balloonPct) {
        g.souvenirs[s] |= Souvenir.Balloon;
      }
      if (g.happiness[s]! > 220) g.happiness[s] = 212;
    }
  }
}

function plantDenseForest(
  world: World,
  seed: number,
  opts: {
    trees: { item: SceneryItem; weight: number }[];
    undergrowth: { item: SceneryItem; weight: number }[];
    shoreReeds?: boolean;
    coreBounds: { x0: number; y0: number; x1: number; y1: number };
    coreFlowers?: SceneryItem[];
    outerDensityPct?: number;
    coreDensityPct?: number;
  },
): number {
  const map = world.map;
  const rng = new Prng(seed);
  const pickWeighted = (list: { item: SceneryItem; weight: number }[]) => {
    const total = list.reduce((s, e) => s + e.weight, 0);
    let r = rng.int(total);
    for (const e of list) {
      if (r < e.weight) return e.item;
      r -= e.weight;
    }
    return list[0]!.item;
  };

  const rideTiles = new Set<number>();
  for (let slot = 0; slot < world.rides.count; slot++) {
    const def = RIDE_CATALOG[world.rides.cols.typeId[slot] as RideType];
    if (!def || def.usesTrack) continue;
    const rx = world.rides.cols.rideX[slot]!;
    const ry = world.rides.cols.rideY[slot]!;
    const dir = world.rides.cols.dir[slot]! & 3;
    const sz = FLAT_RIDE_SIZES[def.id] ?? { width: 1, length: 1 };
    const rw = dir % 2 === 1 ? sz.length : sz.width;
    const rl = dir % 2 === 1 ? sz.width : sz.length;
    for (let dy = 0; dy < rl; dy++) {
      for (let dx = 0; dx < rw; dx++) {
        if (map.inBounds(rx + dx, ry + dy)) rideTiles.add(map.index(rx + dx, ry + dy));
      }
    }
  }

  const trackMinZ = new Map<number, number>();
  const tp = world.track.pieces;
  for (let slot = 0; slot < tp.count; slot++) {
    const tx = tp.cols.x[slot]!;
    const ty = tp.cols.y[slot]!;
    const tz = tp.cols.z[slot]!;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = tx + dx;
        const ny = ty + dy;
        if (!map.inBounds(nx, ny)) continue;
        const idx = map.index(nx, ny);
        const prev = trackMinZ.get(idx) ?? 999;
        trackMinZ.set(idx, Math.min(prev, tz));
      }
    }
  }

  let planted = 0;
  const outerPct = opts.outerDensityPct ?? 92;
  const corePct = opts.coreDensityPct ?? 86;

  for (let y = 1; y < map.height - 1; y++) {
    for (let x = 1; x < map.width - 1; x++) {
      const i = map.index(x, y);
      if (map.waterLevel[i] > map.heights[i]!) continue;
      if (map.surface[i] === Surface.Path || map.surface[i] === Surface.Queue) continue;
      if (rideTiles.has(i)) continue;
      if (map.firstElement(i) >= 0) continue;
      if (Math.abs(x - world.park.entranceX) <= 1 && y >= world.park.entranceY) continue;

      const inCore =
        x >= opts.coreBounds.x0 &&
        x <= opts.coreBounds.x1 &&
        y >= opts.coreBounds.y0 &&
        y <= opts.coreBounds.y1;

      let nearWater = false;
      let nearPath = false;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        if (map.inBounds(x + dx, y + dy)) {
          const ni = map.index(x + dx, y + dy);
          if (map.waterLevel[ni] > map.heights[ni]!) nearWater = true;
          if (map.surface[ni] === Surface.Path || map.surface[ni] === Surface.Queue) nearPath = true;
        }
      }

      const lowTrack = (trackMinZ.get(i) ?? 999) < (map.heights[i]! + 3) * TRACK_STEPS_PER_LEVEL;
      const roll = rng.int(100);
      let item: SceneryItem | null = null;

      if (nearWater && opts.shoreReeds && roll < 54) {
        item = rng.int(100) < 62 ? SceneryItem.ReedClump : SceneryItem.FlowerBed;
      } else if (inCore && nearPath) {
        if (roll < 86) {
          const flowers = opts.coreFlowers ?? [
            SceneryItem.FlowerBed,
            SceneryItem.LavenderRows,
            SceneryItem.SunflowerPatch,
            SceneryItem.Hedge,
            SceneryItem.Shrub,
            SceneryItem.PlanterBox,
          ];
          item = flowers[rng.int(flowers.length)]!;
        }
      } else if (inCore) {
        if (roll < corePct) {
          item = lowTrack || rng.int(100) < 40 ? pickWeighted(opts.undergrowth) : pickWeighted(opts.trees);
        }
      } else {
        if (roll < outerPct) {
          item = lowTrack || rng.int(100) < 16 ? pickWeighted(opts.undergrowth) : pickWeighted(opts.trees);
        }
      }

      if (item === null) continue;
      if (map.ownership[i] !== 0) {
        if (placeScenery(map, x, y, item, rng.int(4))) planted++;
      } else {
        const def = SCENERY_BY_ID[item];
        if (def && (!def.footprint || (def.footprint[0] === 1 && def.footprint[1] === 1))) {
          const base = map.heights[i]! + (map.slope[i] !== 0 ? 1 : 0);
          const clear = Math.min(MAX_ELEMENT_BASE, base + Math.max(1, def.height));
          if (map.addElement(i, ElementType.SmallScenery, base, clear, rng.int(4), item) >= 0) {
            planted++;
          }
        }
      }
    }
  }
  return planted;
}

function saveParkArtifacts(
  world: World,
  slug: string,
  title: string,
  description: string,
  heroCoasterId: number,
  rides: BuiltRideRecord[],
): void {
  const bytes = serialize(world);
  const summary = summarizeSave(bytes);
  const reloaded = deserialize(bytes);
  if (summary.version !== SAVE_VERSION) {
    throw new Error(`Expected Save v${SAVE_VERSION}, got v${summary.version}`);
  }

  let activeMovingVehicles = 0;
  const movingByRide = new Map<number, number>();
  for (let s = 0; s < reloaded.vehicles.count; s++) {
    if (reloaded.vehicles.cols.speed[s] !== 0) {
      activeMovingVehicles++;
      const rid = reloaded.vehicles.cols.rideId[s]!;
      movingByRide.set(rid, (movingByRide.get(rid) ?? 0) + 1);
    }
  }
  let balloonGuests = 0;
  let queuingOrRiding = 0;
  for (let s = 0; s < reloaded.guests.count; s++) {
    if (reloaded.guests.cols.souvenirs[s]! & Souvenir.Balloon) balloonGuests++;
    const st = reloaded.guests.cols.state[s]!;
    if (st === GuestState.Queuing || st === GuestState.Waiting || st === GuestState.Riding) queuingOrRiding++;
  }

  const ocsavePath = path.join(OUT_DIR, `${slug}.ocsave`);
  writeFileSync(ocsavePath, bytes);

  const jsonPayload = {
    format: 'opencoaster-marketing-save',
    saveVersion: summary.version,
    slug,
    title,
    description,
    map: { width: world.map.width, height: world.map.height },
    tick: world.tick,
    weather: world.weather.kind,
    heroCoasterId,
    stats: {
      guests: reloaded.guests.count,
      balloonGuests,
      queuingOrRiding,
      staff: reloaded.staff.count,
      rides: reloaded.rides.count,
      trackPieces: reloaded.track.pieces.count,
      vehicles: reloaded.vehicles.count,
      activeMovingVehicles,
      ridesWithMovingTrains: movingByRide.size,
      mapElements: reloaded.map.elementCount,
      parkRating: reloaded.economy.parkRating,
      cashCents: reloaded.economy.cash,
    },
    rides,
    ocsaveBase64: Buffer.from(bytes).toString('base64'),
  };

  const jsonPath = path.join(OUT_DIR, `${slug}.v58.json`);
  writeFileSync(jsonPath, JSON.stringify(jsonPayload, null, 2));

  console.log(`\n=== SAVED ${title} (${slug}) ===`);
  console.log(`  Save v${summary.version} | ${(bytes.length / 1024).toFixed(1)} KB (.ocsave)`);
  console.log(
    `  Guests: ${reloaded.guests.count} (${balloonGuests} balloons, ${queuingOrRiding} queuing/riding) | Rides: ${reloaded.rides.count} | Track: ${reloaded.track.pieces.count} | Vehicles: ${reloaded.vehicles.count} (${activeMovingVehicles} moving across ${movingByRide.size} tracked rides) | Elements: ${reloaded.map.elementCount}`,
  );
  console.log(`  Wrote: ${jsonPath}`);
  console.log(`  Wrote: ${ocsavePath}\n`);
}

// =============================================================================
// PARK 1: EMERALD LAKE FLAGSHIP
// =============================================================================
function buildEmeraldLakeFlagship() {
  console.log('\n=======================================================');
  console.log('BUILDING PARK 1: EMERALD LAKE FLAGSHIP');
  console.log('=======================================================');

  const W = 80;
  const H = 80;
  const sim = new Simulation({ seed: 7701, width: W, height: H, maxGuests: 2048 });
  const w = sim.world;
  const map = w.map;

  unlockAll(w);
  w.weather.climate = Climate.Warm;
  w.weather.kind = WeatherKind.Sunny;
  w.weather.ticksUntilChange = 20_000;
  w.scenario.id = 'emerald-lake-flagship';
  w.scenario.name = 'Emerald Lake Flagship';

  const BASE = 5;
  const WATER = 4;
  map.waterLevel.fill(0);
  map.fillFlat(BASE);
  map.ownership.fill(0);
  for (let y = 2; y <= H - 3; y++) {
    for (let x = 2; x <= W - 3; x++) {
      map.ownership[map.index(x, y)] = OWNED;
    }
  }
  map.terrain.fill(terrainAppearance(LandMaterial.Grass, TerrainEdgeStyle.Natural));

  const hills = [
    { cx: 2, cy: 3, r: 7, h: 4 },
    { cx: 78, cy: 3, r: 7, h: 4 },
    { cx: 2, cy: 38, r: 6, h: 3 },
    { cx: 78, cy: 38, r: 6, h: 3 },
    { cx: 3, cy: 77, r: 7, h: 3 },
    { cx: 77, cy: 77, r: 7, h: 3 },
  ];
  for (let vy = 0; vy <= H; vy++) {
    for (let vx = 0; vx <= W; vx++) {
      let h = BASE;
      for (const hill of hills) {
        const dx = vx - hill.cx;
        const dy = vy - hill.cy;
        const d2 = dx * dx + dy * dy;
        const r2 = hill.r * hill.r;
        if (d2 < r2) h = Math.max(h, BASE + Math.round((hill.h * (r2 - d2)) / r2));
      }
      // Large central Emerald Lake: x 20..60, y 22..41
      const ldx = (vx - 40) / 21;
      const ldy = (vy - 32) / 11;
      const ld2 = ldx * ldx + ldy * ldy;
      if (ld2 < 1.0) h = ld2 < 0.72 ? 2 : 3;
      if (vx >= 22 && vx <= 58 && vy >= 24 && vy <= 40) h = Math.min(h, 2);
      // Central Scenic Island: x 37..43, y 27..32
      if (vx >= 37 && vx <= 44 && vy >= 27 && vy <= 33) h = BASE;
      map.vertexHeights[map.vertexIndex(vx, vy)] = Math.max(1, Math.min(MAX_HEIGHT, h));
    }
  }

  flattenRect(w, 4, 5, 75, 21, BASE);   // North coasters shelf (Emerald Hyper, Shadowbraid, Anvil Braid)
  flattenRect(w, 4, 43, 75, 75, BASE);  // Midway & south coasters
  // Dry shore pads for Log Flume (west shore) and River Rapids (east stone pier!)
  flattenRect(w, 16, 29, 23, 34, BASE); // West shore dry pad for Log Flume station (19..21, 31)
  flattenRect(w, 51, 29, 57, 34, BASE); // East stone pier dry pad for River Rapids station (53..55, 31)

  // Carve crisp Boat Hire dock bays on South Shore (dockX = 32 & 48)
  for (const dockX of [32, 48]) {
    flattenRect(w, dockX - 2, 36, dockX + 2, 39, 2);
    flattenRect(w, dockX - 2, 40, dockX + 2, 42, WATER);
    setTileFlat(w, dockX, 40, 2);
    setTileFlat(w, dockX, 41, 2);
  }

  relaxTerrain(map);
  for (const dockX of [32, 48]) {
    setTileFlat(w, dockX - 1, 41, WATER);
    setTileFlat(w, dockX + 1, 41, WATER);
    setTileFlat(w, dockX - 1, 42, WATER);
    setTileFlat(w, dockX + 1, 42, WATER);
  }

  const isEmeraldLakeTile = (x: number, y: number): boolean => {
    const i = map.index(x, y);
    return x >= 19 && x <= 61 && y >= 21 && y <= 41 && map.heights[i]! < WATER;
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = map.index(x, y);
      map.waterLevel[i] = 0;
      if (isEmeraldLakeTile(x, y)) {
        map.terrain[i] = terrainAppearance(LandMaterial.Sand, TerrainEdgeStyle.Natural);
      } else if ((x >= 37 && x <= 43 && y >= 27 && y <= 32) || (x >= 51 && x <= 56 && y >= 30 && y <= 33)) {
        map.terrain[i] = terrainAppearance(LandMaterial.Meadow, TerrainEdgeStyle.Masonry);
      } else if ((x * 5 + y * 3) % 7 === 0) {
        map.terrain[i] = terrainAppearance(LandMaterial.Meadow, TerrainEdgeStyle.Natural);
      }
      map.refreshTile(i);
    }
  }
  const floodEmeraldLake = () => {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = map.index(x, y);
        map.waterLevel[i] = isEmeraldLakeTile(x, y) ? WATER : 0;
        map.refreshTile(i);
      }
    }
  };

  // 2. Park Entrance on south edge
  layOutEntrance(w, { side: 'south', length: 5 }, { x0: 2, y0: 2, x1: W - 3, y1: H - 3 });
  const gy = w.park.entranceY;

  // 3. Main Midway Path Spine, Plazas, Lakeside Boardwalks & Arched Bridges!
  layPathRect(w, 38, 44, 41, gy - 1, PathStyle.Brick, PathRailing.Iron);        // Grand Entry Boulevard
  layPathRect(w, 35, 51, 44, 56, PathStyle.Brick, PathRailing.Iron);            // Central Fountain Plaza
  layPathRect(w, 26, 43, 54, 44, PathStyle.Boardwalk, PathRailing.Timber);      // Central South Boardwalk
  layPathLine(w, 16, 43, 26, 43, { style: PathStyle.Boardwalk, railing: PathRailing.Timber, additions: [PathAddition.Lamp, PathAddition.Bench], every: 3 });
  layPathLine(w, 54, 43, 64, 43, { style: PathStyle.Boardwalk, railing: PathRailing.Timber, additions: [PathAddition.Lamp, PathAddition.Bench], every: 3 });
  // West & East inner avenues
  layPathLine(w, 28, 44, 28, 72, { style: PathStyle.CrazyPaving, additions: [PathAddition.Lamp, PathAddition.Bench, PathAddition.Bin], every: 3 });
  layPathLine(w, 52, 44, 52, 72, { style: PathStyle.CrazyPaving, additions: [PathAddition.Lamp, PathAddition.Bench, PathAddition.Bin], every: 3 });
  // Cross streets
  layPathLine(w, 28, 53, 52, 53, { style: PathStyle.Brick, additions: [PathAddition.Lamp, PathAddition.Bench], every: 3 });
  layPathRect(w, 28, 63, 52, 64, PathStyle.CrazyPaving, PathRailing.Iron);
  layPathLine(w, 17, 63, 28, 63, { style: PathStyle.CrazyPaving, additions: [PathAddition.Lamp, PathAddition.Bench], every: 3 });
  layPathLine(w, 52, 63, 64, 63, { style: PathStyle.CrazyPaving, additions: [PathAddition.Lamp, PathAddition.Bench], every: 3 });
  layPathLine(w, 18, 72, 52, 72, { style: PathStyle.CrazyPaving, additions: [PathAddition.Lamp, PathAddition.Bench, PathAddition.Bin], every: 3 });
  layPathLine(w, 18, 63, 18, 72, { style: PathStyle.CrazyPaving });
  // North Lakefront Boardwalk (y=22) + North Perimeter Loop (y=5) connecting ALL north coasters!
  layPathLine(w, 17, 22, 63, 22, { style: PathStyle.Boardwalk, railing: PathRailing.Timber, additions: [PathAddition.Lamp, PathAddition.Bench], every: 4 });
  layPathLine(w, 17, 22, 17, 30, { style: PathStyle.Boardwalk, railing: PathRailing.Timber });
  layPathLine(w, 63, 22, 63, 30, { style: PathStyle.Boardwalk, railing: PathRailing.Timber });
  // North shore connector around Emerald Hyper / Anvil Braid stations (y=5)
  layPathLine(w, 26, 5, 64, 5, { style: PathStyle.CrazyPaving, additions: [PathAddition.Lamp, PathAddition.Bench], every: 4 });
  layPathLine(w, 26, 5, 26, 22, { style: PathStyle.CrazyPaving, additions: [PathAddition.Lamp], every: 4 });
  // Connect West & East sides down to South Boardwalk cleanly outside Briar Cyclone & Cobalt Twin-Loop
  layPathLine(w, 16, 30, 16, 43, { style: PathStyle.Boardwalk, railing: PathRailing.Timber });
  layPathLine(w, 64, 30, 64, 43, { style: PathStyle.Boardwalk, railing: PathRailing.Timber });

  // Central Scenic Island Plaza (x 38..42, y 28..31) + 3 Arched Boardwalk Bridges over Emerald Lake!
  layPathRect(w, 38, 28, 42, 31, PathStyle.Boardwalk, PathRailing.Timber);
  buildArchedBridge(w, 40, 42, 40, 32, BASE, PathStyle.Boardwalk, PathRailing.Timber);
  buildArchedBridge(w, 18, 28, 37, 28, BASE, PathStyle.Boardwalk, PathRailing.Timber);
  buildArchedBridge(w, 43, 29, 62, 29, BASE, PathStyle.Boardwalk, PathRailing.Timber);
  // Dry shore boardwalk stub at y=30 connecting West Promenade (17,30) cleanly to Log Flume entrance (20,31)!
  layPathLine(w, 17, 30, 21, 30, { style: PathStyle.Boardwalk, railing: PathRailing.Timber });
  layPathLine(w, 17, 28, 17, 30, { style: PathStyle.Boardwalk, railing: PathRailing.Timber });
  // Short stone causeway from East Bridge (x=53, y=29) south to River Rapids pier (53, 30)
  layPathLine(w, 53, 30, 53, 30, { style: PathStyle.Boardwalk, railing: PathRailing.Timber });

  for (let x = 27; x <= 53; x += 2) {
    setPathAddition(map, x, 43, x % 4 === 0 ? PathAddition.Lamp : PathAddition.Bench);
    if (x % 6 === 2) setPathAddition(map, x, 44, PathAddition.Bin);
  }
  for (let y = 46; y <= 73; y += 2) {
    setPathAddition(map, 38, y, y % 4 === 0 ? PathAddition.Lamp : PathAddition.Bench);
    setPathAddition(map, 41, y, y % 4 === 2 ? PathAddition.Lamp : PathAddition.Bin);
  }

  // 4. Build 6 Intertwining Roller Coasters (ALL open, multi-train!)
  const rides: BuiltRideRecord[] = [];
  const pushRide = (r: BuiltRideRecord | null) => {
    if (r) rides.push(r);
  };

  // HERO COASTER #1: Emerald Hyper (Apex Crest) on North Lakefront — Crimson / Gold
  const heroCoaster = placeTrackedRide(w, {
    name: 'Emerald Hyper',
    rideType: RideType.HorizonGiant,
    anchor: [31, 7, BASE, 0], // spans x: 27..49, y: 7..21
    pieces: getBuiltin('Apex Crest').pieces,
    trackColour: 1,
    vehicleColour: 3,
    stationStyle: 2,
    trains: 3,
    cars: 4,
    priceCents: 150,
    queueStyle: PathStyle.QueueGold,
  });
  pushRide(heroCoaster);

  // COASTER #2: Shadowbraid (Inverted Coaster) on NW Lakefront — Orchid / Lagoon
  pushRide(
    placeTrackedRide(w, {
      name: 'Shadowbraid',
      rideType: RideType.NightTalon,
      anchor: [11, 20, BASE, 0], // spans x: 4..25, y: 10..20, station south faces y=22 North Boardwalk!
      pieces: getBuiltin('Shadowbraid').pieces,
      entrance: [12, 21],
      exit: [13, 21],
      trackColour: 5,
      vehicleColour: 2,
      stationStyle: 2,
      trains: 3,
      cars: 5,
      priceCents: 150,
      queueStyle: PathStyle.QueueViolet,
    }),
  );

  // COASTER #3: Anvil Braid (IronVortex Multi-Looper) on NE Lakefront — Lagoon / Crimson
  pushRide(
    placeTrackedRide(w, {
      name: 'Anvil Braid',
      rideType: RideType.IronVortex,
      anchor: [57, 7, BASE, 0], // spans x: 52..72, y: 7..19
      pieces: getBuiltin('Anvil Braid').pieces,
      trackColour: 2,
      vehicleColour: 1,
      stationStyle: 1,
      trains: 3,
      cars: 5,
      priceCents: 150,
      queueStyle: PathStyle.QueueBlue,
    }),
  );

  // COASTER #4: Briar Cyclone (Wooden Coaster) on West Midway — Classic Timber / Crimson
  pushRide(
    placeTrackedRide(w, {
      name: 'Briar Cyclone',
      rideType: RideType.WoodenCoaster,
      anchor: [8, 46, BASE, 0], // spans x: 5..26, y: 46..59, station north faces y=43 boardwalk!
      pieces: getBuiltin('Briar Cyclone').pieces,
      entrance: [8, 45],
      exit: [9, 45],
      trackColour: 0,
      vehicleColour: 1,
      stationStyle: 3,
      trains: 3,
      cars: 4,
      priceCents: 150,
      queueStyle: PathStyle.QueueGreen,
    }),
  );

  // COASTER #5: Cobalt Twin-Loop (Steel Looping Coaster) on East Midway — Cobalt / Gold
  pushRide(
    placeTrackedRide(w, {
      name: 'Cobalt Twin-Loop',
      rideType: RideType.SteelLoopingCoaster,
      anchor: [58, 46, BASE, 0], // spans x: 54..75, y: 46..59, station north faces y=43 boardwalk!
      pieces: getBuiltin('Cobalt Twin-Loop').pieces,
      entrance: [58, 45],
      exit: [59, 45],
      trackColour: 6,
      vehicleColour: 3,
      stationStyle: 1,
      trains: 3,
      cars: 4,
      priceCents: 150,
      queueStyle: PathStyle.QueueBlue,
    }),
  );

  // COASTER #6: Flashpoint Shuttle (Launched Shuttle Loop) on South-East — Gold / Crimson
  pushRide(
    placeTrackedRide(w, {
      name: 'Flashpoint Shuttle',
      rideType: RideType.SteelLoopingCoaster,
      rideMode: RideMode.Shuttle,
      anchor: [61, 66, BASE, 0], // spans x: 53..75, y: 66..67, station north faces y=63 path!
      pieces: getBuiltin('Flashpoint Shuttle').pieces,
      entrance: [61, 65],
      exit: [62, 65],
      trackColour: 3,
      vehicleColour: 1,
      stationStyle: 1,
      trains: 1,
      cars: 5,
      priceCents: 120,
      queueStyle: PathStyle.QueueGold,
    }),
  );

  // Flood Emerald Lake now!
  floodEmeraldLake();

  // WATER RIDE #1: Timber Chute Flume (Log Flume) — dry shore station at (19,32), chutes splashing over West Lake Bay (y 32..42)!
  pushRide(
    placeTrackedRide(w, {
      name: 'Emerald Log Flume',
      rideType: RideType.LogFlume,
      anchor: [19, 32, BASE, 0], // spans x: 17..27, y: 32..42
      pieces: getBuiltin('Timber Chute Flume').pieces,
      entrance: [20, 31],
      exit: [21, 31],
      trackColour: 2,
      vehicleColour: 7,
      stationStyle: 3,
      trains: 8,
      cars: 1,
      priceCents: 0,
      queueStyle: PathStyle.QueueBlue,
      kind: 'water',
    }),
  );

  // WATER RIDE #2: Whitewater Basin (River Rapids) — dry stone pier station at (53,31), splashing over East Lake Bay (y 31..41)!
  pushRide(
    placeTrackedRide(w, {
      name: 'Whitewater Rapids',
      rideType: RideType.RiverRapids,
      anchor: [53, 31, BASE, 0], // spans x: 50..62, y: 31..41
      pieces: getBuiltin('Whitewater Basin').pieces,
      trackColour: 6,
      vehicleColour: 3,
      stationStyle: 3,
      trains: 8,
      cars: 1,
      priceCents: 100,
      queueStyle: PathStyle.QueueGreen,
      kind: 'water',
    }),
  );

  // BOAT HIRE #1 (Sailboats) & #2 (Swan/Pedal Boats) cruising across Emerald Lake!
  for (const [bName, dockX, mode, vCol] of [
    ['Emerald Sailboats', 32, RideMode.HireSailboat, 1],
    ['Swan Pedal Boats', 48, RideMode.HirePedalBoat, 3],
  ] as const) {
    // Place sloped ramps connecting South Boardwalk (y=43, level 5) down to dock apron (y=41, level 4)
    placePath(map, { x: dockX - 1, y: 42, z: WATER, slope: 1, style: PathStyle.Boardwalk, railing: PathRailing.Timber });
    placePath(map, { x: dockX + 1, y: 42, z: WATER, slope: 1, style: PathStyle.Boardwalk, railing: PathRailing.Timber });
    // Also place dry level-4 tiles to the left/right of entrance/exit so outward boardingFront connects cleanly!
    setTileFlat(w, dockX - 2, 41, WATER);
    setTileFlat(w, dockX + 2, 41, WATER);
    setTileFlat(w, dockX - 2, 42, WATER);
    setTileFlat(w, dockX + 2, 42, WATER);
    placePath(map, { x: dockX - 2, y: 41, z: WATER, style: PathStyle.Boardwalk, railing: PathRailing.Timber });
    placePath(map, { x: dockX - 2, y: 42, z: WATER, slope: 1, style: PathStyle.Boardwalk, railing: PathRailing.Timber });
    placePath(map, { x: dockX + 2, y: 41, z: WATER, style: PathStyle.Boardwalk, railing: PathRailing.Timber });
    placePath(map, { x: dockX + 2, y: 42, z: WATER, slope: 1, style: PathStyle.Boardwalk, railing: PathRailing.Timber });
    pushRide(
      placeTrackedRide(w, {
        name: bName,
        rideType: RideType.HarborBoatHire,
        rideMode: mode,
        anchor: [dockX, 41, WATER, 3],
        pieces: circuit('harborDock'),
        entrance: [dockX - 1, 41],
        exit: [dockX + 1, 41],
        queue: [],
        exitPath: [],
        vehicleColour: vCol,
        trains: 6,
        cars: 1,
        priceCents: 80,
        queueStyle: PathStyle.QueueBlue,
        kind: 'water',
      }),
    );
  }

  // GO-KARTS (Clubhouse Oval) on South-West Midway
  pushRide(
    placeTrackedRide(w, {
      name: 'Emerald Grand Prix',
      rideType: RideType.GoKarts,
      anchor: [9, 66, BASE, 0], // spans x: 7..15, y: 66..70
      pieces: getBuiltin('Clubhouse Oval').pieces,
      entrance: [10, 65],
      exit: [11, 65],
      trackColour: 0,
      vehicleColour: 1,
      priceCents: 100,
      queueStyle: PathStyle.QueueGold,
      kind: 'special',
    }),
  );

  // 5-HOLE MINI GOLF (Cloverleaf 5-Hole) on South-East Plaza (cleanly between y=64 & y=72!)
  pushRide(
    placeTrackedRide(w, {
      name: 'Cloverleaf Mini Golf',
      rideType: RideType.PocketPutt,
      anchor: [45, 67, BASE, 0], // spans x: 43..50, y: 67..70!
      pieces: getBuiltin('Cloverleaf 5-Hole').pieces,
      priceCents: 80,
      queueStyle: PathStyle.QueueGreen,
      kind: 'special',
    }),
  );

  // 5. Dense Midway Flat Rides (ALL open & running!)
  pushRide(placeFlatRide(w, { name: 'Lakeside Ferris Wheel', rideType: RideType.FerrisWheel, x: 32, y: 46, dir: 1, vehicleColour: 1, queueStyle: PathStyle.QueueGold }));
  pushRide(placeFlatRide(w, { name: 'Royal Merry-Go-Round', rideType: RideType.MerryGoRound, x: 44, y: 46, dir: 0, vehicleColour: 3, queueStyle: PathStyle.QueueBlue }));
  pushRide(placeFlatRide(w, { name: 'Grand Circus Tent', rideType: RideType.Circus, x: 30, y: 49, dir: 0, vehicleColour: 1, queueStyle: PathStyle.QueueViolet }));
  pushRide(placeFlatRide(w, { name: 'Skybolt Freefall', rideType: RideType.LaunchedFreefall, x: 48, y: 49, dir: 0, towerHeight: 20, vehicleColour: 1, queueStyle: PathStyle.QueueGold }));
  pushRide(placeFlatRide(w, { name: 'Emerald Roto-Drop', rideType: RideType.RotoDrop, x: 30, y: 57, dir: 0, towerHeight: 18, vehicleColour: 2, queueStyle: PathStyle.QueueBlue }));
  pushRide(placeFlatRide(w, { name: 'Galleon Swing Ship', rideType: RideType.SwingingShip, x: 44, y: 58, dir: 1, vehicleColour: 7, queueStyle: PathStyle.QueueGreen }));
  pushRide(placeFlatRide(w, { name: 'Whirlwind Twist', rideType: RideType.Twist, x: 48, y: 60, dir: 0, vehicleColour: 5, queueStyle: PathStyle.QueueViolet }));
  pushRide(placeFlatRide(w, { name: 'Starlight Enterprise', rideType: RideType.Enterprise, x: 32, y: 66, dir: 0, vehicleColour: 6, queueStyle: PathStyle.QueueBlue }));
  pushRide(placeFlatRide(w, { name: 'Emerald Hedge Maze', rideType: RideType.Maze, x: 20, y: 66, dir: 0, mazeSize: 5, queueStyle: PathStyle.QueueGreen }));
  pushRide(placeFlatRide(w, { name: 'Spiral Tower Slide', rideType: RideType.SpiralSlide, x: 35, y: 48, dir: 0, vehicleColour: 3, queueStyle: PathStyle.QueueGold }));
  pushRide(placeFlatRide(w, { name: 'Classic Dodgems', rideType: RideType.Dodgems, x: 54, y: 70, dir: 0, vehicleColour: 4, queueStyle: PathStyle.QueueGold }));

  // 6. Bustling Food-Court Plazas & Colorful Stalls!
  const stalls: [RideType, number, number, number?, number?][] = [
    [RideType.BalloonStall, 37, 60, 38, 60],
    [RideType.IceCreamStall, 42, 60, 41, 60],
    [RideType.BurgerStall, 37, 61, 38, 61],
    [RideType.DrinkStall, 42, 61, 41, 61],
    [RideType.InformationKiosk, 37, 68, 38, 68],
    [RideType.Toilets, 42, 68, 41, 68],
    [RideType.PizzaStall, 37, 66, 38, 66],
    [RideType.SouvenirStall, 42, 66, 41, 66],
    [RideType.BalloonStall, 37, 48, 38, 48],
    [RideType.CandyflossStall, 42, 48, 41, 48],
    [RideType.PopcornStall, 37, 50, 38, 50],
    [RideType.LemonadeStall, 42, 50, 41, 50],
    [RideType.HotDogStall, 36, 45, 36, 44],
    [RideType.HatStall, 43, 45, 43, 44],
    [RideType.BalloonStall, 38, 30, 39, 30],
    [RideType.IceCreamStall, 42, 30, 41, 30],
    [RideType.BurgerStall, 29, 61, 28, 61],
    [RideType.DrinkStall, 29, 62, 28, 62],
    [RideType.Toilets, 51, 61, 52, 61],
    [RideType.InformationKiosk, 51, 62, 52, 62],
    [RideType.PizzaStall, 54, 62, 54, 63],
    [RideType.SouvenirStall, 44, 62, 44, 63],
    [RideType.Toilets, 26, 45, 26, 44],
  ];
  let stallCount = 0;
  for (const [rt, sx, sy, fx, fy] of stalls) {
    if (placeStall(w, rt, sx, sy, fx, fy) >= 0) stallCount++;
  }
  refreshStallFronts(w);
  refreshRideQueueConnections(w);
  console.log(`[STALLS] Placed ${stallCount} bustling stalls & facilities`);

  // 7. Signature Plazas, Fountains, Rose Arches, Statues & Flower Beds!
  const heroScenery: [number, number, SceneryItem, number?][] = [
    [40, 29, SceneryItem.TieredFountain],
    [39, 28, SceneryItem.BlossomTree],
    [41, 28, SceneryItem.BlossomTree],
    [37, 28, SceneryItem.FlowerBed],
    [43, 28, SceneryItem.FlowerBed],
    [37, 31, SceneryItem.LavenderRows],
    [43, 31, SceneryItem.LavenderRows],
    [40, 53, SceneryItem.TieredFountain],
    [37, 52, SceneryItem.JetFountain],
    [42, 52, SceneryItem.JetFountain],
    [37, 55, SceneryItem.JetFountain],
    [42, 55, SceneryItem.JetFountain],
    [36, 53, SceneryItem.GardenStatue],
    [43, 53, SceneryItem.GardenStatue],
    [37, 70, SceneryItem.RoseArch, 1],
    [42, 70, SceneryItem.RoseArch, 1],
    [37, 73, SceneryItem.Flagpole],
    [42, 73, SceneryItem.Flagpole],
    [37, 45, SceneryItem.FlowerUrn],
    [42, 45, SceneryItem.FlowerUrn],
    [40, 58, SceneryItem.WishingWell],
    [38, 75, SceneryItem.FlowerBed],
    [41, 75, SceneryItem.FlowerBed],
    [38, 76, SceneryItem.LavenderRows],
    [41, 76, SceneryItem.LavenderRows],
    [37, 76, SceneryItem.BlossomTree],
    [42, 76, SceneryItem.BlossomTree],
  ];
  for (const [x, y, item, rot] of heroScenery) {
    if ((x === 40 && y === 53) || (x === 40 && y === 29)) {
      const idx = map.index(x, y);
      for (let e = map.firstElement(idx); e >= 0;) {
        const nxt = map.nextElement(e);
        if (map.elType[e] === ElementType.Path) map.removeElement(idx, e);
        e = nxt;
      }
      map.refreshTile(idx);
    }
    placeScenery(map, x, y, item, rot ?? 0);
  }

  // 8. Lush Overlapping Multi-Species Forests (ZERO empty grass voids!)
  const planted = plantDenseForest(w, 770101, {
    trees: [
      { item: SceneryItem.OakTree, weight: 30 },
      { item: SceneryItem.Conifer, weight: 22 },
      { item: SceneryItem.BirchTree, weight: 18 },
      { item: SceneryItem.BlossomTree, weight: 14 },
      { item: SceneryItem.AutumnTree, weight: 10 },
      { item: SceneryItem.TopiaryTree, weight: 6 },
    ],
    undergrowth: [
      { item: SceneryItem.Shrub, weight: 32 },
      { item: SceneryItem.FlowerBed, weight: 28 },
      { item: SceneryItem.LavenderRows, weight: 18 },
      { item: SceneryItem.SunflowerPatch, weight: 12 },
      { item: SceneryItem.Hedge, weight: 10 },
    ],
    shoreReeds: true,
    coreBounds: { x0: 16, y0: 22, x1: 64, y1: 73 },
    outerDensityPct: 93,
    coreDensityPct: 87,
  });
  console.log(`[FOREST] Planted ${planted} dense multi-species trees, shrubs, flowers & reeds`);

  // 9. Spawn 1150 guests with colorful balloons & food + staff!
  populateParkCrowd(w, 1150, 770199, 0.36);

  // Crisp midday sunlight (~12:45pm) + 1200 live sim ticks so ALL trains/boats/logs/rides are in full swing!
  const keepPristine = (world: World): void => {
    const c = world.rides.cols;
    for (let s = 0; s < world.rides.count; s++) {
      c.reliability[s] = 100;
      c.reliabilityRaw[s] = 100 * 256;
      c.breakdownCounter[s] = 0;
      c.breakdownReason[s] = 0;
      c.lastInspectionTick[s] = world.tick;
      if (c.state[s] === RideState.BrokenDown) c.state[s] = RideState.Open;
    }
  };
  w.tick = 2700;
  keepPristine(w);
  for (let t = 0; t < 1200; t++) {
    w.weather.kind = WeatherKind.Sunny;
    w.weather.ticksUntilChange = 10_000;
    // Keep all rides freshly inspected at 100% reliability so zero random breakdowns spoil marketing shots
    if (t % 50 === 0) keepPristine(w);
    sim.step();
    if (t === 120 || t === 300 || t === 500 || t === 720 || t === 920) {
      topUpTrackedRideDispatch(w, 770400 + t);
    }
    if (t === 1140) refreshGuestBalloons(w, 770222, 34);
  }
  keepPristine(w);
  refreshGuestBalloons(w, 770333, 34);
  w.economy.parkRating = Math.max(w.economy.parkRating, 935);

  saveParkArtifacts(
    w,
    'emerald-lake-flagship',
    'Emerald Lake Flagship',
    'Lush temperate lakefront mega-park with central sparkling lake, arched boardwalk bridges, Harbor Sailboats & Swan Boats, Log Flume & River Rapids, 6 intertwining coasters, dense midway flat rides, food-court plazas, and overlapping multi-species forests.',
    heroCoaster?.rideId ?? 0,
    rides,
  );
}

// =============================================================================
// PARK 2: SNOWCAP ALPINE RESORT
// =============================================================================
function buildSnowcapAlpineResort() {
  console.log('\n=======================================================');
  console.log('BUILDING PARK 2: SNOWCAP ALPINE RESORT');
  console.log('=======================================================');

  const W = 80;
  const H = 80;
  const sim = new Simulation({ seed: 8802, width: W, height: H, maxGuests: 2048 });
  const w = sim.world;
  const map = w.map;

  unlockAll(w);
  w.weather.climate = Climate.Cold;
  w.weather.kind = WeatherKind.Sunny;
  w.weather.ticksUntilChange = 20_000;
  w.scenario.id = 'snowcap-alpine-resort';
  w.scenario.name = 'Snowcap Alpine Resort';

  const LOW = 5;
  const LOW_WATER = 4;
  const MID = 9;
  const MID_WATER = 8;
  const HIGH = 13;
  const HIGH_WATER = 12;

  map.waterLevel.fill(0);
  map.fillFlat(LOW);
  map.ownership.fill(0);
  for (let y = 2; y <= H - 3; y++) {
    for (let x = 2; x <= W - 3; x++) {
      map.ownership[map.index(x, y)] = OWNED;
    }
  }

  const peaks = [
    { cx: 3, cy: 3, r: 9, h: 9 },
    { cx: 40, cy: 1, r: 10, h: 8 },
    { cx: 77, cy: 3, r: 9, h: 9 },
    { cx: 2, cy: 36, r: 6, h: 6 },
    { cx: 78, cy: 36, r: 6, h: 6 },
    { cx: 3, cy: 77, r: 7, h: 4 },
    { cx: 77, cy: 77, r: 7, h: 4 },
  ];

  for (let vy = 0; vy <= H; vy++) {
    for (let vx = 0; vx <= W; vx++) {
      let h = LOW;
      if (vy <= 21) h = HIGH;
      else if (vy <= 25) h = HIGH - (vy - 21);
      else if (vy <= 42) h = MID;
      else if (vy <= 46) h = MID - (vy - 42);
      else h = LOW;

      for (const pk of peaks) {
        const dx = vx - pk.cx;
        const dy = vy - pk.cy;
        const d2 = dx * dx + dy * dy;
        const r2 = pk.r * pk.r;
        if (d2 < r2) {
          const onUpperPad = vy >= 5 && vy <= 21 && ((vx >= 6 && vx <= 34) || (vx >= 46 && vx <= 74));
          if (!onUpperPad) h += Math.round((pk.h * (r2 - d2)) / r2);
        }
      }

      if (vx >= 36 && vx <= 44 && vy >= 11 && vy <= 18) h = HIGH - 3;
      if (vx >= 34 && vx <= 46 && vy >= 30 && vy <= 38) h = MID - 3;
      if (vx >= 23 && vx <= 57 && vy >= 48 && vy <= 56) h = LOW - 3;

      map.vertexHeights[map.vertexIndex(vx, vy)] = Math.max(1, Math.min(MAX_HEIGHT, h));
    }
  }

  flattenRect(w, 7, 5, 33, 21, HIGH);   // NW Upper Snowcap Hyper pad
  flattenRect(w, 47, 5, 73, 21, HIGH);  // NE Upper Glacier Twin-Loop pad
  flattenRect(w, 5, 25, 29, 41, MID);   // W Mid-Mountain Glacier Bobsled pad
  flattenRect(w, 50, 25, 74, 41, MID);  // E Mid-Mountain Alpine Mine Train pad
  flattenRect(w, 5, 58, 75, 75, LOW);   // Lower Alpine Village + Pendulum + Matterhorn Twist pads
  // Dry lakeside railway station shore at x=42..50, y=55..59 (level LOW=5) & Chairlift lower pad at x=23..30, y=47..53!
  flattenRect(w, 42, 55, 50, 59, LOW);
  flattenRect(w, 23, 47, 30, 53, LOW);

  // Boat Hire dock bay on South Alpine Lake shore (dockX = 33, y = 56)
  flattenRect(w, 31, 52, 35, 54, 2);
  flattenRect(w, 31, 55, 35, 57, LOW_WATER);
  setTileFlat(w, 33, 55, 2);
  setTileFlat(w, 33, 56, 2);

  relaxTerrain(map);
  // Make sure lake shore around railway station stays flat LOW after relaxTerrain
  for (let x = 43; x <= 48; x++) {
    setTileFlat(w, x, 56, LOW);
    setTileFlat(w, x, 57, LOW);
  }
  for (const dx of [-2, -1, 1, 2]) {
    setTileFlat(w, 33 + dx, 56, LOW_WATER);
    setTileFlat(w, 33 + dx, 57, LOW_WATER);
  }

  const alpineWaterLevelAt = (x: number, y: number): number => {
    const i = map.index(x, y);
    const h = map.heights[i]!;
    if (x >= 35 && x <= 44 && y >= 10 && y <= 18 && h < HIGH_WATER) return HIGH_WATER;
    if (x >= 33 && x <= 46 && y >= 29 && y <= 38 && h < MID_WATER) return MID_WATER;
    if (x >= 22 && x <= 58 && y >= 47 && y <= 57 && h < LOW_WATER) return LOW_WATER;
    return 0;
  };

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = map.index(x, y);
      const h = map.heights[i]!;
      const sloped = map.slope[i] !== 0;
      const wl = alpineWaterLevelAt(x, y);
      map.waterLevel[i] = 0;
      if (wl === HIGH_WATER || wl === MID_WATER) {
        map.terrain[i] = terrainAppearance(LandMaterial.Rock, TerrainEdgeStyle.Masonry);
      } else if (wl === LOW_WATER) {
        map.terrain[i] = terrainAppearance(LandMaterial.Sand, TerrainEdgeStyle.Natural);
      } else if (h >= 15) {
        map.terrain[i] = terrainAppearance(LandMaterial.TundraSnow, TerrainEdgeStyle.Ice);
      } else if (h >= 13) {
        map.terrain[i] = terrainAppearance(
          sloped ? LandMaterial.Rock : (x + y) % 3 === 0 ? LandMaterial.Frost : LandMaterial.TundraSnow,
          TerrainEdgeStyle.Ice,
        );
      } else if (sloped && ((y >= 20 && y <= 25) || (y >= 41 && y <= 46))) {
        map.terrain[i] = terrainAppearance(LandMaterial.Rock, TerrainEdgeStyle.Masonry);
      } else if (h >= 9) {
        map.terrain[i] = terrainAppearance(
          (x * 7 + y * 3) % 5 === 0 ? LandMaterial.Frost : LandMaterial.Meadow,
          TerrainEdgeStyle.Masonry,
        );
      } else {
        map.terrain[i] = terrainAppearance(
          (x + y) % 4 === 0 ? LandMaterial.Meadow : LandMaterial.Grass,
          TerrainEdgeStyle.Natural,
        );
      }
      map.refreshTile(i);
    }
  }
  const floodAlpineWaters = () => {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = map.index(x, y);
        map.waterLevel[i] = alpineWaterLevelAt(x, y);
        map.refreshTile(i);
      }
    }
  };

  // 2. Park Entrance on south valley floor
  layOutEntrance(w, { side: 'south', length: 5 }, { x0: 2, y0: 2, x1: W - 3, y1: H - 3 });
  const gy = w.park.entranceY;

  // 3. Terraced Alpine Village Walkways, Bridges & Cliff Switchbacks!
  layPathRect(w, 38, 58, 41, gy - 1, PathStyle.Brick, PathRailing.Timber);
  layPathRect(w, 35, 62, 44, 66, PathStyle.CrazyPaving, PathRailing.Timber);
  layPathRect(w, 25, 58, 54, 59, PathStyle.Boardwalk, PathRailing.Timber);
  layPathLine(w, 25, 67, 54, 67, { style: PathStyle.CrazyPaving, railing: PathRailing.Timber, additions: [PathAddition.Lamp, PathAddition.Bench, PathAddition.Bin], every: 3 });
  layPathLine(w, 25, 59, 25, 72, { style: PathStyle.CrazyPaving, railing: PathRailing.Timber, additions: [PathAddition.Lamp, PathAddition.Bench], every: 3 });
  layPathLine(w, 54, 59, 54, 72, { style: PathStyle.CrazyPaving, railing: PathRailing.Timber, additions: [PathAddition.Lamp, PathAddition.Bench], every: 3 });
  layPathLine(w, 25, 72, 54, 72, { style: PathStyle.CrazyPaving, railing: PathRailing.Timber, additions: [PathAddition.Lamp, PathAddition.Bench], every: 3 });

  // Arched Timber Bridge over Lower Alpine Lake!
  buildArchedBridge(w, 40, 57, 40, 47, LOW, PathStyle.Boardwalk, PathRailing.Timber);
  layPathLine(w, 31, 46, 49, 46, { style: PathStyle.Boardwalk, railing: PathRailing.Timber, additions: [PathAddition.Lamp, PathAddition.Bench], every: 3 });

  // Twin Mountain Stair-Ramps climbing Lower Valley (5) -> Mid-Mountain Terrace (9) at x=31 & x=49!
  buildRampPath(w, 31, 45, 0, -1, LOW, MID - LOW, PathStyle.CrazyPaving, PathRailing.Timber);
  buildRampPath(w, 49, 45, 0, -1, LOW, MID - LOW, PathStyle.CrazyPaving, PathRailing.Timber);

  // Mid-Mountain Terrace Promenade (level 9)
  layPathLine(w, 31, 40, 49, 40, { style: PathStyle.Boardwalk, railing: PathRailing.Timber, additions: [PathAddition.Lamp, PathAddition.Bench], every: 3 });
  layPathLine(w, 31, 26, 49, 26, { style: PathStyle.CrazyPaving, railing: PathRailing.Stone, additions: [PathAddition.Lamp, PathAddition.Bench, PathAddition.Bin], every: 3 });
  layPathLine(w, 31, 26, 31, 40, { style: PathStyle.CrazyPaving, railing: PathRailing.Timber, additions: [PathAddition.Lamp, PathAddition.Bench], every: 3 });
  layPathLine(w, 49, 26, 49, 40, { style: PathStyle.CrazyPaving, railing: PathRailing.Timber, additions: [PathAddition.Lamp, PathAddition.Bench], every: 3 });
  buildArchedBridge(w, 33, 34, 47, 34, MID, PathStyle.Boardwalk, PathRailing.Timber);
  layPathLine(w, 31, 34, 33, 34, { style: PathStyle.Boardwalk, railing: PathRailing.Timber });
  layPathLine(w, 47, 34, 49, 34, { style: PathStyle.Boardwalk, railing: PathRailing.Timber });

  // Twin Upper Ramps climbing Mid-Mountain (9) -> Upper Snowcap Summit (13) at x=33 & x=47!
  buildRampPath(w, 33, 25, 0, -1, MID, HIGH - MID, PathStyle.CrazyPaving, PathRailing.Stone);
  buildRampPath(w, 47, 25, 0, -1, MID, HIGH - MID, PathStyle.CrazyPaving, PathRailing.Stone);
  layPathLine(w, 33, 20, 47, 20, { style: PathStyle.Boardwalk, railing: PathRailing.Timber, additions: [PathAddition.Lamp, PathAddition.Bench], every: 2 });
  layPathLine(w, 34, 20, 34, 5, { style: PathStyle.CrazyPaving, railing: PathRailing.Stone, additions: [PathAddition.Lamp], every: 3 });
  layPathLine(w, 46, 20, 46, 5, { style: PathStyle.CrazyPaving, railing: PathRailing.Stone, additions: [PathAddition.Lamp], every: 3 });
  // Connect Upper Snowcap Hyper & Twin-Loop stations cleanly along north summit path (y=4)
  layPathLine(w, 12, 4, 34, 4, { style: PathStyle.CrazyPaving, railing: PathRailing.Stone, additions: [PathAddition.Lamp], every: 4 });
  layPathLine(w, 46, 4, 60, 4, { style: PathStyle.CrazyPaving, railing: PathRailing.Stone, additions: [PathAddition.Lamp], every: 4 });
  layPathLine(w, 34, 4, 34, 5, { style: PathStyle.CrazyPaving, railing: PathRailing.Stone });
  layPathLine(w, 46, 4, 46, 5, { style: PathStyle.CrazyPaving, railing: PathRailing.Stone });

  for (let x = 26; x <= 53; x += 2) {
    setPathAddition(map, x, 58, x % 4 === 0 ? PathAddition.Lamp : PathAddition.Bench);
    if (x % 6 === 2) setPathAddition(map, x, 59, PathAddition.Bin);
  }
  for (let y = 60; y <= 73; y += 2) {
    setPathAddition(map, 38, y, y % 4 === 0 ? PathAddition.Lamp : PathAddition.Bench);
    setPathAddition(map, 41, y, y % 4 === 2 ? PathAddition.Lamp : PathAddition.Bin);
  }

  // 4. Build 6 Dramatic Alpine Coasters + Chairlift + Miniature Railway + Boat Hire!
  const rides: BuiltRideRecord[] = [];
  const pushRide = (r: BuiltRideRecord | null) => {
    if (r) rides.push(r);
  };

  // HERO COASTER #1: Snowcap Summit (Apex Crest on NW Upper Snowcap Ridge, level 13!) — Crimson / Gold
  const heroCoaster = placeTrackedRide(w, {
    name: 'Snowcap Summit',
    rideType: RideType.HorizonGiant,
    anchor: [13, 6, HIGH, 0], // spans x: 9..31, y: 6..20, station north faces y=4 path!
    pieces: getBuiltin('Apex Crest').pieces,
    entrance: [14, 5],
    exit: [15, 5],
    trackColour: 1,
    vehicleColour: 3,
    stationStyle: 3,
    trains: 3,
    cars: 4,
    priceCents: 150,
    queueStyle: PathStyle.QueueGold,
  });
  pushRide(heroCoaster);

  // COASTER #2: Glacier Twin-Loop (SteelLoopingCoaster on NE Upper Snowcap Ridge, level 13!) — Cobalt / Gold
  pushRide(
    placeTrackedRide(w, {
      name: 'Glacier Twin-Loop',
      rideType: RideType.SteelLoopingCoaster,
      anchor: [53, 6, HIGH, 0], // spans x: 49..70, y: 6..19
      pieces: getBuiltin('Cobalt Twin-Loop').pieces,
      entrance: [53, 5],
      exit: [54, 5],
      trackColour: 6,
      vehicleColour: 3,
      stationStyle: 3,
      trains: 3,
      cars: 4,
      priceCents: 150,
      queueStyle: PathStyle.QueueBlue,
    }),
  );

  // COASTER #3: Glacier Bobsled (AlpineSled on W Mid-Mountain Terrace, level 9!) — Lagoon / Crimson
  pushRide(
    placeTrackedRide(w, {
      name: 'Glacier Bobsled',
      rideType: RideType.AlpineSled,
      anchor: [11, 25, MID, 0], // spans x: 7..26, y: 25..40
      pieces: getBuiltin('Glacier Chute').pieces,
      trackColour: 2,
      vehicleColour: 1,
      stationStyle: 3,
      trains: 3,
      cars: 4,
      priceCents: 140,
      queueStyle: PathStyle.QueueBlue,
    }),
  );

  // COASTER #4: Alpine Mine Train (QuarryRunner on E Mid-Mountain Terrace, level 9!) — Timber / Gold
  pushRide(
    placeTrackedRide(w, {
      name: 'Alpine Mine Train',
      rideType: RideType.QuarryRunner,
      anchor: [53, 26, MID, 0], // spans x: 51..73, y: 26..40
      pieces: getBuiltin('Canyon Bore').pieces,
      trackColour: 0,
      vehicleColour: 3,
      stationStyle: 3,
      trains: 3,
      cars: 4,
      priceCents: 140,
      queueStyle: PathStyle.QueueGold,
    }),
  );

  // COASTER #5: Alpine Pendulum (CanopySwing Suspended Coaster on W Lower Valley, level 5!) — Gold / Crimson
  pushRide(
    placeTrackedRide(w, {
      name: 'Alpine Pendulum',
      rideType: RideType.CanopySwing,
      anchor: [9, 71, LOW, 0], // spans x: 6..23, y: 59..71
      pieces: getBuiltin('Pendulum Glade').pieces,
      entrance: [10, 72],
      exit: [11, 72],
      trackColour: 3,
      vehicleColour: 1,
      stationStyle: 3,
      trains: 2,
      cars: 4,
      priceCents: 140,
      queueStyle: PathStyle.QueueGreen,
    }),
  );

  // COASTER #6: Matterhorn Twist (CopperCoil Corkscrew on E Lower Valley, level 5!) — Copper / Lagoon
  pushRide(
    placeTrackedRide(w, {
      name: 'Matterhorn Twist',
      rideType: RideType.CopperCoil,
      anchor: [60, 60, LOW, 0], // spans x: 56..73, y: 60..71
      pieces: getBuiltin('Copper Twist').pieces,
      trackColour: 7,
      vehicleColour: 2,
      stationStyle: 1,
      trains: 3,
      cars: 4,
      priceCents: 140,
      queueStyle: PathStyle.QueueViolet,
    }),
  );

  // TRANSPORT #1: Summit Chairlift (HangingTramway aerial gondola climbing from Lower Valley 5 -> Mid-Mountain 9!)
  const chairliftPieces = circuit(`
    station station station
    flatToUp25 up25 up25 up25 up25ToFlat
    flat flat smallRight smallRight
    flatToDown25 down25 down25 down25 down25ToFlat
    flat flat flat flat flat smallRight smallRight
  `);
  pushRide(
    placeTrackedRide(w, {
      name: 'Summit Alpine Tramway',
      rideType: RideType.HangingTramway,
      anchor: [27, 50, LOW, 3], // flat valley station at (27,48..50), climbs straight up cliff to Mid-Mountain!
      pieces: chairliftPieces,
      trackColour: 1,
      vehicleColour: 3,
      stationStyle: 3,
      trains: 4,
      cars: 2,
      priceCents: 80,
      queueStyle: PathStyle.QueueBlue,
      kind: 'transport',
    }),
  );

  // TRANSPORT #2: Snowcap Express Miniature Railway circling East Alpine Lake at level LOW (5), station on dry shore (44..47, 56)!
  const railwayPieces = circuit(`
    station station station station
    flat:lift flat:lift flat:lift flat:lift flat:lift smallLeft
    flat:lift flat:lift flat:lift flat:lift smallLeft
    flat:lift flat:lift flat:lift flat:lift flat:lift flat:lift flat:lift flat:lift flat:lift smallLeft
    flat:lift flat:lift flat:lift flat:lift smallLeft
  `);
  pushRide(
    placeTrackedRide(w, {
      name: 'Snowcap Express Railway',
      rideType: RideType.MiniatureRailway,
      anchor: [44, 56, LOW, 0], // spans x: 42..55, y: 48..56, station south faces y=58 boardwalk!
      pieces: railwayPieces,
      entrance: [44, 57],
      exit: [45, 57],
      trackColour: 0,
      vehicleColour: 1,
      stationStyle: 3,
      trains: 1,
      cars: 4,
      priceCents: 80,
      queueStyle: PathStyle.QueueGold,
      kind: 'transport',
    }),
  );

  // Flood all 3 cascading alpine water basins now!
  floodAlpineWaters();

  // BOAT HIRE on Lower Alpine Lake
  for (const dx of [-2, -1, 1, 2]) {
    placePath(map, { x: 33 + dx, y: 57, z: LOW_WATER, slope: 1, style: PathStyle.Boardwalk, railing: PathRailing.Timber });
  }
  placePath(map, { x: 31, y: 56, z: LOW_WATER, style: PathStyle.Boardwalk, railing: PathRailing.Timber });
  placePath(map, { x: 35, y: 56, z: LOW_WATER, style: PathStyle.Boardwalk, railing: PathRailing.Timber });
  pushRide(
    placeTrackedRide(w, {
      name: 'Alpine Lake Boats',
      rideType: RideType.HarborBoatHire,
      rideMode: RideMode.HireSailboat,
      anchor: [33, 56, LOW_WATER, 3],
      pieces: circuit('harborDock'),
      entrance: [32, 56],
      exit: [34, 56],
      queue: [],
      exitPath: [],
      vehicleColour: 1,
      trains: 5,
      cars: 1,
      priceCents: 80,
      queueStyle: PathStyle.QueueBlue,
      kind: 'water',
    }),
  );

  // 5. Terraced Alpine Village Flat Rides & Towering Observation Tower!
  pushRide(placeFlatRide(w, { name: 'Alpine Peak Tower', rideType: RideType.ObservationTower, x: 29, y: 36, dir: 0, towerHeight: 22, vehicleColour: 1, queueStyle: PathStyle.QueueGold }));
  pushRide(placeFlatRide(w, { name: 'Glacier Roto-Drop', rideType: RideType.RotoDrop, x: 34, y: 69, dir: 0, towerHeight: 16, vehicleColour: 6, queueStyle: PathStyle.QueueBlue }));
  pushRide(placeFlatRide(w, { name: 'Chalet Ferris Wheel', rideType: RideType.FerrisWheel, x: 29, y: 61, dir: 1, vehicleColour: 1, queueStyle: PathStyle.QueueGold }));
  pushRide(placeFlatRide(w, { name: 'Alpine Carousel', rideType: RideType.MerryGoRound, x: 46, y: 61, dir: 0, vehicleColour: 3, queueStyle: PathStyle.QueueBlue }));
  pushRide(placeFlatRide(w, { name: 'Nordic Swing Ship', rideType: RideType.SwingingShip, x: 45, y: 69, dir: 1, vehicleColour: 7, queueStyle: PathStyle.QueueGreen }));
  pushRide(placeFlatRide(w, { name: 'Frost Spiral Slide', rideType: RideType.SpiralSlide, x: 35, y: 60, dir: 0, vehicleColour: 2, queueStyle: PathStyle.QueueBlue }));
  pushRide(placeFlatRide(w, { name: 'Snowcap Twist', rideType: RideType.Twist, x: 29, y: 69, dir: 0, vehicleColour: 5, queueStyle: PathStyle.QueueViolet }));
  pushRide(placeFlatRide(w, { name: 'Timber Haunted Lodge', rideType: RideType.HauntedHouse, x: 50, y: 62, dir: 0, vehicleColour: 7, queueStyle: PathStyle.QueueViolet }));

  // 6. Cozy Alpine Stalls
  const alpineStalls: [RideType, number, number, number?, number?][] = [
    [RideType.HotChocolateStall, 37, 61, 38, 61],
    [RideType.CoffeeStall, 42, 61, 41, 61],
    [RideType.BalloonStall, 37, 63, 38, 63],
    [RideType.PretzelStall, 42, 63, 41, 63],
    [RideType.RoastSausageStall, 37, 65, 38, 65],
    [RideType.HatStall, 42, 65, 41, 65],
    [RideType.InformationKiosk, 37, 69, 38, 69],
    [RideType.Toilets, 42, 69, 41, 69],
    [RideType.BurgerStall, 37, 71, 38, 71],
    [RideType.BalloonStall, 42, 71, 41, 71],
    [RideType.PizzaStall, 35, 68, 35, 67],
    [RideType.SouvenirStall, 44, 68, 44, 67],
    [RideType.HotChocolateStall, 30, 32, 31, 32],
    [RideType.BalloonStall, 50, 32, 49, 32],
    [RideType.CoffeeStall, 30, 29, 31, 29],
    [RideType.PretzelStall, 50, 29, 49, 29],
    [RideType.Toilets, 36, 27, 36, 26],
    [RideType.InformationKiosk, 44, 27, 44, 26],
    [RideType.HotChocolateStall, 35, 19, 35, 20],
    [RideType.BalloonStall, 45, 19, 45, 20],
  ];
  let stallCount = 0;
  for (const [rt, sx, sy, fx, fy] of alpineStalls) {
    if (placeStall(w, rt, sx, sy, fx, fy) >= 0) stallCount++;
  }
  refreshStallFronts(w);
  refreshRideQueueConnections(w);
  console.log(`[STALLS] Placed ${stallCount} cozy alpine stalls`);

  // 7. Cascading Waterfalls, Winter Spillgates, Fountains & Rocks!
  const alpineHeroScenery: [number, number, SceneryItem, number?][] = [
    [39, 19, 1901 as SceneryItem, 0],
    [40, 21, SceneryItem.JetFountain],
    [39, 22, SceneryItem.RockCluster],
    [41, 22, SceneryItem.Boulder],
    [40, 23, SceneryItem.JetFountain],
    [39, 25, SceneryItem.JetFountain],
    [41, 25, SceneryItem.JetFountain],
    [39, 39, 1901 as SceneryItem, 0],
    [39, 41, SceneryItem.JetFountain],
    [41, 41, SceneryItem.JetFountain],
    [40, 42, SceneryItem.JetFountain],
    [38, 42, SceneryItem.RockCluster],
    [42, 42, SceneryItem.RockCluster],
    [39, 43, SceneryItem.JetFountain],
    [41, 43, SceneryItem.JetFountain],
    [38, 44, SceneryItem.Boulder],
    [42, 44, SceneryItem.Boulder],
    [40, 64, SceneryItem.TieredFountain],
    [36, 63, SceneryItem.WishingWell],
    [43, 63, SceneryItem.GardenStatue],
    [37, 73, SceneryItem.Flagpole],
    [42, 73, SceneryItem.Flagpole],
    [35, 39, 1900 as SceneryItem],
    [45, 39, 1900 as SceneryItem],
  ];
  for (const [x, y, item, rot] of alpineHeroScenery) {
    if (x === 40 && y === 64) {
      const idx = map.index(x, y);
      for (let e = map.firstElement(idx); e >= 0;) {
        const nxt = map.nextElement(e);
        if (map.elType[e] === ElementType.Path) map.removeElement(idx, e);
        e = nxt;
      }
      map.refreshTile(idx);
    }
    placeScenery(map, x, y, item, rot ?? 0);
  }

  // 8. Dense Alpine Conifer, Spruce, Autumn-Birch & Rock Forests!
  const planted = plantDenseForest(w, 880202, {
    trees: [
      { item: SceneryItem.Conifer, weight: 54 },
      { item: SceneryItem.BirchTree, weight: 20 },
      { item: SceneryItem.AutumnTree, weight: 18 },
      { item: SceneryItem.TundraWillow, weight: 5 },
      { item: SceneryItem.OakTree, weight: 3 },
    ],
    undergrowth: [
      { item: SceneryItem.Boulder, weight: 26 },
      { item: SceneryItem.RockCluster, weight: 24 },
      { item: SceneryItem.Shrub, weight: 22 },
      { item: SceneryItem.FlowerBed, weight: 16 },
      { item: SceneryItem.LavenderRows, weight: 12 },
    ],
    shoreReeds: true,
    coreBounds: { x0: 17, y0: 20, x1: 63, y1: 72 },
    coreFlowers: [
      SceneryItem.FlowerBed,
      SceneryItem.LavenderRows,
      SceneryItem.PlanterBox,
      SceneryItem.Shrub,
      SceneryItem.Boulder,
      SceneryItem.Conifer,
    ],
    outerDensityPct: 93,
    coreDensityPct: 87,
  });
  console.log(`[FOREST] Planted ${planted} dense alpine conifers, birches, autumn trees & boulders`);

  // 9. Spawn 1050 alpine guests with colorful balloons & warm drinks + staff!
  populateParkCrowd(w, 1050, 880299, 0.34);

  // Warm golden-hour alpenglow (~17:15 -> warm sunlight + glowing pathway lamps!) + 1200 live sim ticks!
  const keepPristine = (world: World): void => {
    const c = world.rides.cols;
    for (let s = 0; s < world.rides.count; s++) {
      c.reliability[s] = 100;
      c.reliabilityRaw[s] = 100 * 256;
      c.breakdownCounter[s] = 0;
      c.breakdownReason[s] = 0;
      c.lastInspectionTick[s] = world.tick;
      if (c.state[s] === RideState.BrokenDown) c.state[s] = RideState.Open;
    }
  };
  w.tick = 6200;
  keepPristine(w);
  for (let t = 0; t < 1200; t++) {
    w.weather.kind = WeatherKind.Sunny;
    w.weather.ticksUntilChange = 10_000;
    if (t % 50 === 0) keepPristine(w);
    sim.step();
    if (t === 120 || t === 300 || t === 500 || t === 720 || t === 920) {
      topUpTrackedRideDispatch(w, 880400 + t);
    }
    if (t === 1140) refreshGuestBalloons(w, 880333, 34);
  }
  keepPristine(w);
  refreshGuestBalloons(w, 880444, 34);
  w.economy.parkRating = Math.max(w.economy.parkRating, 925);

  saveParkArtifacts(
    w,
    'snowcap-alpine-resort',
    'Snowcap Alpine Resort',
    'Dramatic multi-level sculpted alpine mountain resort with cascading water terraces & waterfalls, snowcap peaks, cliff-hugging Bobsled/Mine Train/Suspended/Looping/Hyper coasters, Chairlift & Miniature Railway, cozy terraced village walkways, and dense conifer & autumn-birch forests.',
    heroCoaster?.rideId ?? 0,
    rides,
  );
}

buildEmeraldLakeFlagship();
buildSnowcapAlpineResort();
