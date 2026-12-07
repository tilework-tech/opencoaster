import { SceneryItem } from '../sim/map/scenery';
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

export interface AquariumBubbleEmitter {
  /** World tile coordinates (fractional) of the underwater diffuser nozzle inside the tank. */
  readonly x: number;
  readonly y: number;
  /** Tank floor height in levels. */
  readonly floorLevel: number;
  /** Tank water surface height in levels. */
  readonly surfaceLevel: number;
  /** Flooded tank tile index holding this bubble plume. */
  readonly tankTile: number;
  /** Tile index where the attached WaterFilter pump sits. */
  readonly filterTile: number;
  /** Deterministic phase seed so multiple filters never pulse in lockstep. */
  readonly seed: number;
}

export interface AquariumMapGeometry {
  readonly hasTanks: boolean;
  readonly glassWalls: readonly AquariumGlassWall[];
  /** Encoded as `tile * 4 + edge` on both sides of every intact Aquarium Glass wall. */
  readonly glassEdges: ReadonlySet<number>;
  /** 1 for every flooded tile inside a water body bounded by at least one Aquarium Glass wall. */
  readonly tankTiles: Uint8Array;
  /** Underwater bubble diffuser positions inside flooded tanks served by WaterFilter pumps. */
  readonly bubbleEmitters: readonly AquariumBubbleEmitter[];
}

const geometryCache = new WeakMap<MapData, AquariumMapGeometry>();
const shoreDistanceCache = new WeakMap<MapData, Uint8Array>();
const vertexShoreDistanceCache = new WeakMap<MapData, Uint8Array>();
const clarityBySnapshot = new WeakMap<Snapshot, Map<number, number>>();
const filterStrengthBySnapshot = new WeakMap<Snapshot, Map<number, number>>();

const EMPTY_GEOMETRY: AquariumMapGeometry = {
  hasTanks: false,
  glassWalls: [],
  glassEdges: new Set(),
  tankTiles: new Uint8Array(0),
  bubbleEmitters: [],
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
  const waterFilterTiles: number[] = [];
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
    if (rawId >= 0) {
      if (rawId === SceneryItem.WaterFilter) {
        const fx = items[o]!;
        const fy = items[o + 1]!;
        if (fx >= 0 && fx < map.width && fy >= 0 && fy < map.height) {
          waterFilterTiles.push(fy * map.width + fx);
        }
      }
      continue;
    }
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

  // Pair each WaterFilter pump with its closest flooded tank tile so rising bubble streams
  // originate cleanly from underwater diffuser nozzles inside the tank beside the filter.
  const bubbleEmitters: AquariumBubbleEmitter[] = [];
  if (water && waterFilterTiles.length > 0) {
    const seenFilters = new Set<number>();
    const offsets: readonly (readonly [number, number])[] = [
      [0, 0],
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
    ];
    for (const filterTile of waterFilterTiles) {
      if (seenFilters.has(filterTile)) continue;
      seenFilters.add(filterTile);
      const fx = filterTile % map.width;
      const fy = (filterTile - fx) / map.width;
      for (const [dx, dy] of offsets) {
        const tx = fx + dx;
        const ty = fy + dy;
        if (tx < 0 || tx >= map.width || ty < 0 || ty >= map.height) continue;
        const tankTile = ty * map.width + tx;
        if (tankTiles[tankTile] !== 1) continue;
        const floorLevel = map.heights[tankTile]!;
        const wl = water[tankTile]!;
        if (wl <= floorLevel) continue;
        // Anchor just inside the tank wall facing the filter pump for natural diffuser flow.
        const insetX = dx === 0 ? 0.5 : dx > 0 ? 0.24 : 0.76;
        const insetY = dy === 0 ? 0.5 : dy > 0 ? 0.24 : 0.76;
        const surfaceLevel = aquariumWaterSurfaceHeight(wl);
        if (surfaceLevel <= floorLevel + 0.25) continue;
        const seed = ((tx * 73 + ty * 137 + filterTile * 19) >>> 0) % 97;
        bubbleEmitters.push({
          x: tx + insetX,
          y: ty + insetY,
          floorLevel,
          surfaceLevel,
          tankTile,
          filterTile,
          seed,
        });
        break;
      }
    }
  }

  const result: AquariumMapGeometry = {
    hasTanks: true,
    glassWalls,
    glassEdges,
    tankTiles,
    bubbleEmitters,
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

/**
 * Active bubble-stream vigor (`0..1`) for a WaterFilter serving `tile`.
 * Optimal serviced filters emit steady translucent plumes (`1.0`); neglected filters sputter
 * downward proportionally to `filterMaintenance`, and unfiltered exhibits emit `0`.
 */
export function tileAquariumFilterStrength(
  snapshot: Snapshot | null | undefined,
  tile: number,
): number {
  const zoo = snapshot?.zoo;
  if (!zoo) return 1;
  const exhibitId = zoo.exhibitOf[tile] ?? 0;
  if (!exhibitId) return 1;
  let table = filterStrengthBySnapshot.get(snapshot);
  if (!table) {
    table = new Map();
    for (const ex of zoo.exhibits) {
      if (!ex.aquarium) continue;
      const { filtrationStatus, filterMaintenance, filterCount } = ex.aquarium;
      if (filtrationStatus === 'unfiltered' || filterCount <= 0) {
        table.set(ex.id, 0);
      } else {
        const maint = Math.max(0, Math.min(1, filterMaintenance / 100));
        table.set(ex.id, maint <= 0.1 ? 0 : 0.35 + maint * 0.65);
      }
    }
    filterStrengthBySnapshot.set(snapshot, table);
  }
  return table.get(exhibitId) ?? 1;
}

/**
 * Nonlinear underwater caustic brightness multiplier (`0..1`) from water clarity % (`0..100`).
 * Sparkling clear tanks show crisp ribbons while dirty/murky tanks visibly lose their caustics.
 */
export function aquariumCausticStrength(clarityPct: number): number {
  const c = Math.max(0, Math.min(1, clarityPct / 100));
  return c * c * (0.35 + 0.65 * c);
}

/**
 * Cached distance in tiles (`0..3`) from each flooded tile to the nearest dry land or sloped
 * shoreline bank, used by WebGL2 and Canvas2D for subtle shallow-to-deep lake tone shading.
 */
export function waterShoreDistance(map: MapData): Uint8Array {
  const cached = shoreDistanceCache.get(map);
  if (cached) return cached;
  const total = map.width * map.height;
  const dist = new Uint8Array(total);
  const water = map.waterLevel;
  if (!water) {
    shoreDistanceCache.set(map, dist);
    return dist;
  }
  const { width, height, heights, slope } = map;
  const isFlatSubmerged = (idx: number, level: number): boolean =>
    water[idx] === level && level > heights[idx]! && slope[idx] === 0;

  // Pass 1: 0 = dry/sloped shore or touching dry/sloped bank, 1 = 1 tile inside flat lake
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const level = water[idx] ?? 0;
      if (level <= heights[idx]! || slope[idx] !== 0) {
        dist[idx] = 0;
        continue;
      }
      let touchesShore = x === 0 || y === 0 || x === width - 1 || y === height - 1;
      if (!touchesShore) {
        for (let dir = 0; dir < 4; dir++) {
          const n = neighborOf(map, x, y, dir);
          if (n < 0 || !isFlatSubmerged(n, level)) {
            touchesShore = true;
            break;
          }
        }
      }
      dist[idx] = touchesShore ? 1 : 3;
    }
  }
  // Pass 2: propagate 1 -> 2 -> 3 inward from shoreline
  for (let step = 1; step <= 2; step++) {
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const idx = y * width + x;
        if (dist[idx] <= step) continue;
        const level = water[idx]!;
        let minN = 3;
        for (let dir = 0; dir < 4; dir++) {
          const n = neighborOf(map, x, y, dir);
          if (n >= 0 && water[n] === level && dist[n]! < minN) minN = dist[n]!;
        }
        if (minN + 1 < dist[idx]!) dist[idx] = minN + 1;
      }
    }
  }
  shoreDistanceCache.set(map, dist);
  return dist;
}

/**
 * Vertex-averaged shore distance (`0..7` representing `0.0..3.0` tiles inward from shore) at each
 * `(width + 1) x (height + 1)` tile corner so WebGL2 bilinearly interpolates lake depth shading
 * with zero per-tile step seams.
 */
export function waterVertexShoreDistance(map: MapData): Uint8Array {
  const cached = vertexShoreDistanceCache.get(map);
  if (cached) return cached;
  const tileDist = waterShoreDistance(map);
  const { width, height } = map;
  const stride = width + 1;
  const out = new Uint8Array(stride * (height + 1));
  for (let vy = 0; vy <= height; vy++) {
    for (let vx = 0; vx <= width; vx++) {
      let sum = 0;
      let count = 0;
      for (let dy = -1; dy <= 0; dy++) {
        const ty = vy + dy;
        if (ty < 0 || ty >= height) continue;
        for (let dx = -1; dx <= 0; dx++) {
          const tx = vx + dx;
          if (tx < 0 || tx >= width) continue;
          sum += tileDist[ty * width + tx]!;
          count++;
        }
      }
      // Map [0..3] average smoothly onto integer [0..7]
      const avg = count > 0 ? sum / count : 0;
      out[vy * stride + vx] = Math.max(0, Math.min(7, Math.round((avg / 3) * 7)));
    }
  }
  vertexShoreDistanceCache.set(map, out);
  return out;
}

/**
 * Packs a tile's 4-bit `shoreEdges` mask together with its 4 view-order corner shore distances
 * (3 bits each: `c0` top, `c1` right, `c2` bottom, `c3` left) into a single exact 16-bit integer.
 */
export function packWaterShoreCode(
  map: MapData,
  x: number,
  y: number,
  shoreEdges: number,
  rotation: number,
): number {
  const verts = waterVertexShoreDistance(map);
  const stride = map.width + 1;
  // World corners 0:(x,y), 1:(x+1,y), 2:(x+1,y+1), 3:(x,y+1)
  const w0 = verts[y * stride + x]!;
  const w1 = verts[y * stride + x + 1]!;
  const w2 = verts[(y + 1) * stride + x + 1]!;
  const w3 = verts[(y + 1) * stride + x]!;
  const world = [w0, w1, w2, w3];
  const top = (((4 - rotation) % 4) + 4) % 4;
  const c0 = world[top]!;
  const c1 = world[(top + 1) & 3]!;
  const c2 = world[(top + 2) & 3]!;
  const c3 = world[(top + 3) & 3]!;
  return (shoreEdges & 15) | (c0 << 4) | (c1 << 7) | (c2 << 10) | (c3 << 13);
}

/**
 * Softens extreme sunlit/shadow slope lighting on partially submerged shoreline bank tiles so
 * sandy & grassy banks meet water with a cohesive damp transition instead of stark bright-yellow
 * vs dark-muddy bands.
 */
export function shorelineSlopeShade(shade: number, isSubmergedSlope: boolean): number {
  if (!isSubmergedSlope) return shade;
  // Compress contrast toward gentle damp neutral while keeping subtle directional cues
  const damped = 1 + (shade - 1) * 0.34;
  return Math.max(0.84, Math.min(1.06, damped * 0.96));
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
  /** Vertical underwater glass column mid-depth RGB (0..255). */
  readonly columnRgb: number;
  /** Vertical underwater glass column upper sunlit depth RGB (0..255). */
  readonly columnTopRgb: number;
  /** Vertical underwater glass column deep lower RGB (0..255). */
  readonly columnBottomRgb: number;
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
  const causticFactor = aquariumCausticStrength(clarityPct);
  // Clarity 1.0: clear deep tropical teal (rendered sat ~0.39, lum ~96 over sand, exact parity with WebGL2);
  // Clarity 0.0: murky algae-teal
  const topR = mixByte(46, 39, c);
  const topG = mixByte(96, 91, c);
  const topB = mixByte(64, 110, c);

  const bedR = mixByte(40, 32, c);
  const bedG = mixByte(86, 82, c);
  const bedB = mixByte(56, 102, c);

  const causR = mixByte(108, 146, c);
  const causG = mixByte(148, 202, c);
  const causB = mixByte(118, 212, c);

  const colR = mixByte(38, 38, c);
  const colG = mixByte(88, 88, c);
  const colB = mixByte(58, 108, c);

  const colTopR = mixByte(46, 48, c);
  const colTopG = mixByte(100, 104, c);
  const colTopB = mixByte(68, 122, c);

  const colBotR = mixByte(28, 26, c);
  const colBotG = mixByte(70, 72, c);
  const colBotB = mixByte(46, 92, c);

  const menR = mixByte(134, 178, c);
  const menG = mixByte(178, 220, c);
  const menB = mixByte(148, 232, c);

  return {
    topRgb: packRgb(topR, topG, topB),
    topAlpha: 0.76 - c * 0.34, // 0.42 at 100% clarity -> 0.76 at 0% clarity
    seabedRgb: packRgb(bedR, bedG, bedB),
    seabedAlpha: 0.74 - c * 0.02, // rich clear deep tropical teal underwater light absorption on seabed
    causticRgb: packRgb(causR, causG, causB),
    causticAlpha: 0.24 * causticFactor,
    columnRgb: packRgb(colR, colG, colB),
    columnTopRgb: packRgb(colTopR, colTopG, colTopB),
    columnBottomRgb: packRgb(colBotR, colBotG, colBotB),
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
