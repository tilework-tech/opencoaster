import { RideMode } from '../rides/ride-modes';
import type { RideTypeDef } from '../rides/ride-types';
import { pieceExit, rotateTile } from './construction';
import type { TrackPoint } from './construction';
import { acceptsHeading, turnHeading } from './track-headings';
import type { Bank, Slope, TrackPieceDef } from './track-types';

export const MAX_CIRCUIT_PIECES = 6;
const MAX_CIRCUIT_CHECKS = 2_500;

export interface CircuitPiece extends TrackPoint {
  pieceType: number;
}

export interface CircuitPlan {
  pieces: CircuitPiece[];
  cost: number;
}

export interface Connector extends TrackPoint {
  slope: Slope;
  bank: Bank;
}

export function acceptsCircuit(ride: RideTypeDef, mode: RideMode): boolean {
  const course = ride.trackRules?.course;
  return (
    !!ride.usesTrack &&
    course !== 'hire' &&
    course !== 'lift' &&
    mode !== RideMode.Shuttle &&
    mode !== RideMode.StationToStation
  );
}

export function nearCircuitStart(end: TrackPoint, start: TrackPoint): boolean {
  return (
    Math.abs(end.x - start.x) + Math.abs(end.y - start.y) <= 12 && Math.abs(end.z - start.z) <= 12
  );
}

function key(connector: Connector): string {
  const { x, y, z, dir, slope, bank } = connector;
  return `${x}:${y}:${z}:${dir}:${slope}:${bank}`;
}

export function sameConnector(a: Connector, b: Connector): boolean {
  return (
    a.x === b.x &&
    a.y === b.y &&
    a.z === b.z &&
    a.dir === b.dir &&
    a.slope === b.slope &&
    a.bank === b.bank
  );
}

export function exitConnector(piece: CircuitPiece, def: TrackPieceDef): Connector {
  return {
    ...pieceExit(piece.pieceType, piece.x, piece.y, piece.z, piece.dir),
    slope: def.exitSlope,
    bank: def.exitBank,
  };
}

/** Geometry-only reachability near the station, independent of placement constraints. */
function nearGoal(target: Connector, catalog: readonly TrackPieceDef[]): Set<string>[] {
  const layers = [new Map([[key(target), target]])];
  for (let depth = 1; depth <= 3; depth++) {
    const previous = layers[depth - 1];
    const next = new Map(previous);
    for (const end of previous.values()) {
      for (const piece of catalog) {
        if (piece.exitSlope !== end.slope || piece.exitBank !== end.bank) continue;
        const dir = turnHeading(end.dir, -2 * piece.headingDelta - piece.eighthTurn);
        if (!acceptsHeading(piece, dir)) continue;
        const [dx, dy] = rotateTile(piece.dx, piece.dy, dir);
        const start = {
          x: end.x - dx,
          y: end.y - dy,
          z: end.z - piece.dz,
          dir,
          slope: piece.entrySlope,
          bank: piece.entryBank,
        };
        next.set(key(start), start);
      }
    }
    layers.push(next);
  }
  return layers.map((layer) => new Set(layer.keys()));
}

/** Try shorter routes first. Keep branches separate because their clearance and cost can differ. */
export function findCircuit<T>(
  start: Connector,
  target: Connector,
  catalog: readonly TrackPieceDef[],
  maxPieces: number,
  extend: (piece: CircuitPiece, path: readonly T[], closes: boolean) => T | null,
): T[] | null {
  const reachable = nearGoal(target, catalog);
  const targetKey = key(target);
  let checks = 0;
  function search(end: Connector, path: readonly T[], remaining: number): T[] | null {
    if (remaining < reachable.length && !reachable[remaining].has(key(end))) return null;
    for (const def of catalog) {
      if (
        !acceptsHeading(def, end.dir) ||
        def.entrySlope !== end.slope ||
        def.entryBank !== end.bank
      )
        continue;
      const piece = { x: end.x, y: end.y, z: end.z, dir: end.dir, pieceType: def.id };
      const next = exitConnector(piece, def);
      const nextKey = key(next);
      if (remaining <= reachable.length && !reachable[remaining - 1].has(nextKey)) continue;
      if (checks >= MAX_CIRCUIT_CHECKS) return null;
      checks++;
      const closes = nextKey === targetKey;
      const step = extend(piece, path, closes);
      if (!step) continue;
      const route = [...path, step];
      if (closes) return route;
      const match = search(next, route, remaining - 1);
      if (match) return match;
    }
    return null;
  }

  for (let depth = 1; depth <= maxPieces && checks < MAX_CIRCUIT_CHECKS; depth++) {
    const route = search(start, [], depth);
    if (route) return route;
  }
  return null;
}
