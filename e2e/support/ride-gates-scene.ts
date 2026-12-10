import { TRACK_STEPS_PER_LEVEL } from '../../src/sim/core/constants';
import { Simulation } from '../../src/sim/core/simulation';
import type { World } from '../../src/sim/core/world';
import { setParkEntrance } from '../../src/sim/guests/park';
import { flatWorld, layPath, row } from '../../src/sim/integration/fixtures';
import { boardingFront } from '../../src/sim/map/tile-map';
import { rideBoardingTiles } from '../../src/sim/rides/ride-boarding';
import { RideType } from '../../src/sim/rides/ride-types';
import { rideHutPlacement, rideHutSpriteKey } from '../../src/render/world-art';
import { extractMapData } from '../../src/worker/map-data';
import { PieceId } from '../../src/sim/track/catalog';
import { PieceMode } from '../../src/sim/track/track-types';

type Tile = readonly [number, number];

/** One ride entrance or exit in the scene and the world direction (0 = +x .. 3 = -y) it must face. */
export interface GateCase {
  rideId: number;
  part: 'entrance' | 'exit';
  kind: 'coaster' | 'flat';
  x: number;
  y: number;
  front: number;
  /** Path or queue tile in front of the gate. */
  joins: Tile;
}

export interface RideGatesScene {
  world: World;
  sim: Simulation;
  gates: GateCase[];
  coasters: number[];
  flats: number[];
  /** Centre tile of each ride's cell, for camera framing. */
  centres: Tile[];
}

const DX = [1, 0, -1, 0] as const;
const DY = [0, 1, 0, -1] as const;
const CELL = 8;
const ORIGIN = 4;
const COLS = 4;
const ROWS = 3;

/**
 * Streets every 8 tiles with one ride in each 7x7 cell between them, one row per case:
 * 0. a two-tile Wooden Coaster station heading +x, +y, -x and -y, entrance on its left side and
 *    exit on its right;
 * 1. a Merry-Go-Round with its entrance on each of the four sides and its exit a quarter turn on;
 * 2. the coaster stations again with entrance and exit side by side on the left.
 * Rides and gates go down first and the queues/paths out to the streets after, the order a
 * player builds in; each ride's gates go down after the previous ride's are joined up.
 */
export function buildRideGatesScene(onSim?: (sim: Simulation) => void): RideGatesScene {
  const world = flatWorld(48, 777);
  const sim = new Simulation(world);
  onSim?.(sim);
  world.economy.cash = 20_000_000;
  world.research.unlocked.add(RideType.WoodenCoaster);
  world.research.unlocked.add(RideType.MerryGoRound);
  const run = (cmd: Parameters<Simulation['enqueue']>[0]) => {
    sim.enqueue(cmd);
    sim.applyPendingCommands();
  };
  const level = world.map.heights[world.map.index(20, 20)]!;
  const right = ORIGIN + CELL * COLS;
  const bottom = ORIGIN + CELL * ROWS;
  const streets: Tile[] = [];
  for (let k = 0; k <= ROWS; k++) streets.push(...row(ORIGIN + k * CELL, ORIGIN, right));
  for (let i = 0; i <= COLS; i++)
    for (let y = ORIGIN; y <= bottom; y++)
      if ((y - ORIGIN) % CELL !== 0) streets.push([ORIGIN + i * CELL, y]);
  layPath(world, streets);
  layPath(world, [
    [20, bottom + 1],
    [20, bottom + 2],
  ]);
  setParkEntrance(world, 20, bottom + 2);

  const gates: GateCase[] = [];
  const coasters: number[] = [];
  const flats: number[] = [];
  const centres: Tile[] = [];
  const newRide = (type: RideType, x: number, y: number): number => {
    run({ type: 'createRide', rideType: type, x, y, dir: 0 });
    return world.rides.slotToId[world.rides.count - 1]!;
  };
  /** Places an entrance or exit at (x, y) that must face `front`. */
  const gate = (
    rideId: number,
    kind: GateCase['kind'],
    part: GateCase['part'],
    x: number,
    y: number,
    front: number,
  ): void => {
    run({ type: part === 'entrance' ? 'placeRideEntrance' : 'placeRideExit', rideId, x, y });
    gates.push({ rideId, part, kind, x, y, front, joins: [x + DX[front]!, y + DY[front]!] });
  };
  /** Queue or footpath from the tile in front of (x, y) straight out to the street. */
  const pathOut = (x: number, y: number, front: number, queue: boolean): void => {
    let tx = x + DX[front]!;
    let ty = y + DY[front]!;
    while (((front & 1 ? ty : tx) - ORIGIN) % CELL !== 0) {
      run({ type: 'placePath', x: tx, y: ty, queue });
      tx += DX[front]!;
      ty += DY[front]!;
    }
  };
  const station = (cx: number, cy: number, dir: number): number => {
    const id = newRide(RideType.WoodenCoaster, cx, cy);
    coasters.push(id);
    for (let k = 0; k < 2; k++)
      run({
        type: 'placeTrack',
        rideId: id,
        pieceType: PieceId.Station,
        x: cx + k * DX[dir]!,
        y: cy + k * DY[dir]!,
        z: level * TRACK_STEPS_PER_LEVEL,
        dir,
        mode: PieceMode.Normal,
      });
    return id;
  };

  for (let dir = 0; dir < 4; dir++) {
    const cx = ORIGIN + dir * CELL + 4;
    const cy = ORIGIN + 4;
    centres.push([cx, cy]);
    const id = station(cx, cy, dir);
    const left = (dir + 3) & 3;
    const rightSide = (dir + 1) & 3;
    const [nx, ny] = [cx + DX[left]!, cy + DY[left]!];
    const [xx, xy] = [cx + DX[dir]! + DX[rightSide]!, cy + DY[dir]! + DY[rightSide]!];
    gate(id, 'coaster', 'entrance', nx, ny, left);
    gate(id, 'coaster', 'exit', xx, xy, rightSide);
    pathOut(nx, ny, left, true);
    pathOut(xx, xy, rightSide, false);
  }

  for (let side = 0; side < 4; side++) {
    const cx = ORIGIN + side * CELL + 4;
    const cy = ORIGIN + CELL + 4;
    centres.push([cx, cy]);
    const id = newRide(RideType.MerryGoRound, cx, cy);
    flats.push(id);
    const exitSide = (side + 1) & 3;
    const [nx, ny] = [cx + 2 * DX[side]!, cy + 2 * DY[side]!];
    const [xx, xy] = [cx + 2 * DX[exitSide]!, cy + 2 * DY[exitSide]!];
    gate(id, 'flat', 'entrance', nx, ny, side);
    gate(id, 'flat', 'exit', xx, xy, exitSide);
    pathOut(nx, ny, side, true);
    pathOut(xx, xy, exitSide, false);
  }

  for (let dir = 0; dir < 4; dir++) {
    const cx = ORIGIN + dir * CELL + 4;
    const cy = ORIGIN + 2 * CELL + 4;
    centres.push([cx, cy]);
    const id = station(cx, cy, dir);
    const left = (dir + 3) & 3;
    const [nx, ny] = [cx + DX[left]!, cy + DY[left]!];
    const [xx, xy] = [cx + DX[dir]! + DX[left]!, cy + DY[dir]! + DY[left]!];
    gate(id, 'coaster', 'entrance', nx, ny, left);
    gate(id, 'coaster', 'exit', xx, xy, left);
    pathOut(nx, ny, left, true);
    pathOut(xx, xy, left, false);
  }
  return { world, sim, gates, coasters, flats, centres };
}

/**
 * What is wrong with each gate in `world`: its stored front edge, the edges its path piece joins,
 * the path in front joining back, and the hut facing the renderers derive from the map. Empty
 * when every gate faces out and links up.
 */
export function gateProblems(world: World, gates: readonly GateCase[]): string[] {
  const map = world.map;
  const render = extractMapData(map);
  const ride = world.rides.cols;
  const problems: string[] = [];
  for (const g of gates) {
    const tag = `${g.kind} ride ${g.rideId} ${g.part} at ${g.x},${g.y} (want front ${g.front})`;
    const slot = world.rides.idToSlot[g.rideId]!;
    const tile = map.index(g.x, g.y);
    const e = map.pathElement(tile, -1);
    if (e < 0) {
      problems.push(`${tag}: no path piece`);
      continue;
    }
    const front = boardingFront(map, e);
    if (front !== g.front) problems.push(`${tag}: front ${front}`);
    const edges = map.pathEdges(tile);
    if (edges !== 1 << g.front) problems.push(`${tag}: joins edges 0b${edges.toString(2)}`);
    const [jx, jy] = g.joins;
    if (!(map.pathEdges(map.index(jx, jy)) & (1 << ((g.front + 2) & 3))))
      problems.push(`${tag}: path in front does not join it`);
    const type = ride.typeId[slot] as RideType;
    const hut = rideHutPlacement(
      render,
      type,
      ride.rideX[slot]!,
      ride.rideY[slot]!,
      ride.dir[slot]!,
      g.x,
      g.y,
      g.part,
      0,
      undefined,
      undefined,
      g.kind === 'coaster' ? rideBoardingTiles(world, slot) : undefined,
    );
    if (hut.facing !== g.front) problems.push(`${tag}: hut drawn facing ${hut.facing}`);
    for (let view = 0; view < 4; view++)
      if (
        !rideHutSpriteKey(type, g.part, hut.facing, view).endsWith(`facing-${g.front}/view-${view}`)
      )
        problems.push(`${tag}: sprite ${rideHutSpriteKey(type, g.part, hut.facing, view)}`);
  }
  return problems;
}
