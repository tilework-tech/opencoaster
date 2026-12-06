import { DIR_DX, DIR_DY } from '../sim/map/tile-map';
import { barrierDefinition, isWatertightBarrierData } from '../sim/zoo/barriers';
import type { Snapshot } from '../worker/snapshot';
import type { MapData } from './renderer';
import { WATER_BANK } from './world-art';

export interface AquariumGlassWall {
  readonly x: number;
  readonly y: number;
  readonly tile: number;
  readonly edge: number;
  readonly base: number;
  readonly clear: number;
  /** Flooded tank tile behind this glass wall (either `tile` or its neighbor across `edge`). */
  readonly waterTile: number;
  /** Water level of the tank held by this glass wall (0 if currently dry). */
  readonly waterLevel: number;
}

export interface AquariumMapGeometry {
  readonly hasTanks: boolean;
  readonly glassWalls: readonly AquariumGlassWall[];
  /** Encoded as `tile * 4 + edge` on both sides of every intact Aquarium Glass wall. */
  readonly glassEdges: ReadonlySet<number>;
  /** 1 for every flooded tile inside a water body bounded by at least one Aquarium Glass wall. */
  readonly tankTiles: Uint8Array;
}

const geometryCache = new WeakMap<MapData, AquariumMapGeometry>();
const clarityBySnapshot = new WeakMap<Snapshot, Map<number, number>>();

const EMPTY_GEOMETRY: AquariumMapGeometry = {
  hasTanks: false,
  glassWalls: [],
  glassEdges: new Set(),
  tankTiles: new Uint8Array(0),
};

function neighborOf(map: MapData, x: number, y: number, dir: number): number {
  const nx = x + DIR_DX[dir]!;
  const ny = y + DIR_DY[dir]!;
  return nx >= 0 && nx < map.width && ny >= 0 && ny < map.height ? ny * map.width + nx : -1;
}

/** Extracts cached Aquarium Glass wall faces and flooded Aquarium Tank tiles from `MapData`. */
export function aquariumMapGeometry(map: MapData): AquariumMapGeometry {
  const cached = geometryCache.get(map);
  if (cached) return cached;
  const items = map.sceneryElements;
  const count = Math.min(map.sceneryCount ?? 0, items ? Math.floor(items.length / 5) : 0);
  if (!items || count === 0) {
    geometryCache.set(map, EMPTY_GEOMETRY);
    return EMPTY_GEOMETRY;
  }

  const glassEdges = new Set<number>();
  const rawWalls: Array<{
    x: number;
    y: number;
    tile: number;
    edge: number;
    base: number;
    clear: number;
  }> = [];

  for (let i = 0; i < count; i++) {
    const o = i * 5;
    const rawId = items[o + 4]!;
    if (rawId >= 0) continue;
    const data = -rawId - 1;
    if (!isWatertightBarrierData(data)) continue;
    const def = barrierDefinition(data);
    if (!def) continue;
    const x = items[o]!;
    const y = items[o + 1]!;
    if (x < 0 || x >= map.width || y < 0 || y >= map.height) continue;
    const tile = y * map.width + x;
    const edge = items[o + 3]! & 3;
    const base = items[o + 2]!;
    const clear = base + def.height;
    rawWalls.push({ x, y, tile, edge, base, clear });
    glassEdges.add(tile * 4 + edge);
    const opp = neighborOf(map, x, y, edge);
    if (opp >= 0) glassEdges.add(opp * 4 + (edge ^ 2));
  }

  if (rawWalls.length === 0) {
    geometryCache.set(map, EMPTY_GEOMETRY);
    return EMPTY_GEOMETRY;
  }

  const total = map.width * map.height;
  const tankTiles = new Uint8Array(total);
  const water = map.waterLevel;
  const queue: number[] = [];

  const glassWalls: AquariumGlassWall[] = [];
  for (const w of rawWalls) {
    const opp = neighborOf(map, w.x, w.y, w.edge);
    const wlSelf = water?.[w.tile] ?? 0;
    const selfWet = wlSelf > map.heights[w.tile]!;
    const wlOpp = opp >= 0 ? (water?.[opp] ?? 0) : 0;
    const oppWet = opp >= 0 && wlOpp > map.heights[opp]!;

    let waterTile = w.tile;
    let waterLevel = 0;
    if (selfWet && (!oppWet || wlSelf >= wlOpp)) {
      waterTile = w.tile;
      waterLevel = wlSelf;
    } else if (oppWet) {
      waterTile = opp;
      waterLevel = wlOpp;
    }
    glassWalls.push({ ...w, waterTile, waterLevel });

    if (selfWet && !tankTiles[w.tile]) {
      tankTiles[w.tile] = 1;
      queue.push(w.tile);
    }
    if (oppWet && opp >= 0 && !tankTiles[opp]) {
      tankTiles[opp] = 1;
      queue.push(opp);
    }
  }

  // Flood-fill connected water tiles inside tanks bounded by Aquarium Glass walls (without crossing glass).
  if (water) {
    for (let head = 0; head < queue.length; head++) {
      const t = queue[head]!;
      const tx = t % map.width;
      const ty = (t / map.width) | 0;
      const level = water[t]!;
      for (let dir = 0; dir < 4; dir++) {
        if (glassEdges.has(t * 4 + dir)) continue;
        const n = neighborOf(map, tx, ty, dir);
        if (n < 0 || tankTiles[n]) continue;
        if (water[n] === level && water[n]! > map.heights[n]!) {
          tankTiles[n] = 1;
          queue.push(n);
        }
      }
    }
  }

  const result: AquariumMapGeometry = {
    hasTanks: true,
    glassWalls,
    glassEdges,
    tankTiles,
  };
  geometryCache.set(map, result);
  return result;
}

/** Per-exhibit clarity lookup cached per snapshot (0..100, defaults to 100). */
export function tileAquariumClarity(snapshot: Snapshot | null | undefined, tile: number): number {
  const zoo = snapshot?.zoo;
  if (!zoo) return 100;
  const exhibitId = zoo.exhibitOf[tile] ?? 0;
  if (!exhibitId) return 100;
  let table = clarityBySnapshot.get(snapshot);
  if (!table) {
    table = new Map();
    for (const ex of zoo.exhibits) {
      if (ex.aquarium) table.set(ex.id, ex.aquarium.clarity);
    }
    clarityBySnapshot.set(snapshot, table);
  }
  return table.get(exhibitId) ?? 100;
}

export interface AquariumWaterPalette {
  /** Top water surface RGB (0..255). */
  readonly topRgb: number;
  readonly topAlpha: number;
  /** Submerged tank seabed underwater turquoise absorption tint RGB (0..255). */
  readonly seabedRgb: number;
  readonly seabedAlpha: number;
  /** Subtle underwater caustic light highlight RGB (0..255). */
  readonly causticRgb: number;
  readonly causticAlpha: number;
  /** Vertical underwater glass column RGB (0..255). */
  readonly columnRgb: number;
  readonly columnAlpha: number;
  /** Upper dry acrylic pane RGB (0..255). */
  readonly dryGlassRgb: number;
  readonly dryGlassAlpha: number;
  /** Bright waterline meniscus highlight RGB (0..255). */
  readonly meniscusRgb: number;
  readonly meniscusAlpha: number;
}

function mixByte(a: number, b: number, t: number): number {
  return Math.max(0, Math.min(255, Math.round(a + (b - a) * t)));
}

function packRgb(r: number, g: number, b: number): number {
  return ((r & 255) << 16) | ((g & 255) << 8) | (b & 255);
}

/**
 * Shared luminous tropical turquoise-blue -> murky algae-teal visual ramp for Aquarium tank
 * seabeds, top water surfaces, and vertical glass viewing panels across WebGL2 and Canvas2D.
 */
export function aquariumWaterPalette(clarityPct: number): AquariumWaterPalette {
  const c = Math.max(0, Math.min(1, clarityPct / 100));
  // Clarity 1.0: clear deep tropical teal (rendered sat ~0.39, lum ~96 over sand, exact parity with WebGL2);
  // Clarity 0.0: murky algae-teal
  const topR = mixByte(46, 39, c);
  const topG = mixByte(96, 91, c);
  const topB = mixByte(64, 110, c);

  const bedR = mixByte(40, 32, c);
  const bedG = mixByte(86, 82, c);
  const bedB = mixByte(56, 102, c);

  const causR = mixByte(108, 134, c);
  const causG = mixByte(148, 188, c);
  const causB = mixByte(118, 204, c);

  const colR = mixByte(38, 38, c);
  const colG = mixByte(88, 88, c);
  const colB = mixByte(58, 108, c);

  const menR = mixByte(134, 178, c);
  const menG = mixByte(178, 220, c);
  const menB = mixByte(148, 232, c);

  return {
    topRgb: packRgb(topR, topG, topB),
    topAlpha: 0.76 - c * 0.34, // 0.42 at 100% clarity -> 0.76 at 0% clarity
    seabedRgb: packRgb(bedR, bedG, bedB),
    seabedAlpha: 0.74 - c * 0.02, // rich clear deep tropical teal underwater light absorption on seabed
    causticRgb: packRgb(causR, causG, causB),
    causticAlpha: 0.2 * c,
    columnRgb: packRgb(colR, colG, colB),
    columnAlpha: 0.72 - c * 0.34, // 0.38 at 100% clarity -> 0.72 at 0% clarity
    dryGlassRgb: packRgb(194, 228, 242),
    dryGlassAlpha: 0.16,
    meniscusRgb: packRgb(menR, menG, menB),
    meniscusAlpha: 0.64,
  };
}

/** Water surface height in levels for a tank water level, matching `WATER_BANK.surfaceInset`. */
export function aquariumWaterSurfaceHeight(waterLevel: number): number {
  return waterLevel - WATER_BANK.surfaceInset / 64;
}
