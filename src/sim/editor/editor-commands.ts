import type { World } from '../core/world';
import { Z_STEP } from '../core/constants';
import { Prng } from '../core/prng';
import { purgeExteriorMess } from '../guests/park-interior';
import { addPeepSpawn, setParkEntrance } from '../guests/park';
import { firstOccupancyBlocker, worldOccupancies } from '../map/occupancy';
import { placePathOutcome, PathResult, recomputePathEdges } from '../map/paths';
import { SCENERY_CATALOG } from '../map/scenery';
import { WORLD_THEMES } from '../map/scenery/themes/world';
import {
  LandMaterial,
  TERRAIN_MATERIAL_BY_KEY,
  terrainAppearance,
  TerrainEdgeStyle,
} from '../map/styles';
import {
  DIR_DX,
  DIR_DY,
  ElementType,
  expansionOwnership,
  MAP_BORDER,
  MAX_HEIGHT,
  OWNED,
  PathFlag,
  SALE_LAND,
  SALE_RIGHTS,
} from '../map/tile-map';
import type { TileMap } from '../map/tile-map';
import { relaxTerrain } from '../map/land';
import { sceneryThemeResearchId } from '../research/scenery-research';
import { barrierResearchId, habitatResearchId, speciesResearchId } from '../research/zoo-research';
import { refreshRideQueueConnections, refreshStallFronts } from '../rides/ride-commands';
import { RIDE_CATALOG } from '../rides/ride-types';
import { INWARD, layOutApproach, levelTiles } from '../scenario/park-approach';
import { applyScenario } from '../scenario/scenario';
import type { EntranceSide, ScenarioDef, TerrainSurface } from '../scenario/scenario';
import { BARRIER_CATALOG } from '../zoo/barriers';
import { refreshExhibits } from '../zoo/exhibits';
import { SPECIES_CATALOG } from '../zoo/species';

export type EditorTerrainPresetKind = 'flat' | 'hills' | 'lakefront' | 'island' | 'canyon';

export interface EditorTerrainPreset {
  kind: EditorTerrainPresetKind;
  width: number;
  height: number;
  surface: TerrainSurface;
  seed: number;
}

export type EditorCommand =
  | { type: 'setEditorMode'; enabled: boolean }
  | {
      type: 'setLandOwnership';
      x: number;
      y: number;
      width: number;
      height: number;
      flags: number;
      /** Explicit [x, y, flags] triples (used for lossless undo of ownership strokes). */
      tiles?: ReadonlyArray<readonly [number, number, number]>;
    }
  | { type: 'placeEditorEntrance'; x: number; y: number; side: EntranceSide }
  | { type: 'finalizeEditorScenario'; scenario: ScenarioDef };

const VALID_OWNERSHIP_FLAGS = new Set([0, OWNED, SALE_LAND, SALE_RIGHTS]);

const SIDE_TO_OUTWARD_DIR: Record<EntranceSide, number> = {
  east: 0,
  south: 1,
  west: 2,
  north: 3,
};

const OUTWARD_DIR_TO_SIDE: readonly EntranceSide[] = ['east', 'south', 'west', 'north'];

/** Unlocks all rides, scenery themes, and Zoo items while authoring in the Scenario Editor. */
export function enterEditorMode(world: World): void {
  world.editorMode = true;
  world.scenario.zoo = { enabled: true };
  world.research.inventions = [];
  world.research.priority = [];
  world.research.currentIndex = -1;
  world.research.progress = 0;
  for (const ride of Object.values(RIDE_CATALOG)) world.research.unlocked.add(ride.id);
  for (const theme of WORLD_THEMES) world.research.unlocked.add(sceneryThemeResearchId(theme));
  for (const species of SPECIES_CATALOG) world.research.unlocked.add(speciesResearchId(species.id));
  for (const barrier of Object.values(BARRIER_CATALOG))
    world.research.unlocked.add(barrierResearchId(barrier.id));
  for (const scenery of SCENERY_CATALOG) {
    if (scenery.habitat) world.research.unlocked.add(habitatResearchId(scenery.id));
  }
}

/** Paints owned/sale/unowned flags onto tiles inside the map border. */
export function applySetLandOwnership(
  world: World,
  command: Extract<EditorCommand, { type: 'setLandOwnership' }>,
): boolean {
  const m = world.map;
  let changed = false;
  const writeTile = (tx: number, ty: number, flags: number): void => {
    if (!VALID_OWNERSHIP_FLAGS.has(flags)) return;
    if (
      !Number.isInteger(tx) ||
      !Number.isInteger(ty) ||
      tx < MAP_BORDER ||
      ty < MAP_BORDER ||
      tx >= m.width - MAP_BORDER ||
      ty >= m.height - MAP_BORDER
    )
      return;
    const idx = m.index(tx, ty);
    if (m.ownership[idx] === flags) return;
    m.ownership[idx] = flags;
    changed = true;
  };

  if (command.tiles && command.tiles.length > 0) {
    for (const [tx, ty, flags] of command.tiles) writeTile(tx, ty, flags);
  } else {
    if (!VALID_OWNERSHIP_FLAGS.has(command.flags)) return false;
    const x0 = Math.max(MAP_BORDER, command.x | 0);
    const y0 = Math.max(MAP_BORDER, command.y | 0);
    const x1 = Math.min(
      m.width - MAP_BORDER - 1,
      (command.x | 0) + Math.max(0, command.width | 0) - 1,
    );
    const y1 = Math.min(
      m.height - MAP_BORDER - 1,
      (command.y | 0) + Math.max(0, command.height | 0) - 1,
    );
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        writeTile(tx, ty, command.flags);
      }
    }
  }

  if (changed) {
    m.revision++;
    purgeExteriorMess(world);
  }
  return changed;
}

export interface EntranceValidation {
  ok: boolean;
  reason?: string;
}

export interface EntranceMapLike {
  width: number;
  height: number;
  heights: ArrayLike<number>;
  waterLevel?: ArrayLike<number>;
  ownership?: ArrayLike<number>;
}

/** Pure tile/border validation shared by the simulation and live isometric hover preview. */
export function validateEntranceTile(
  map: EntranceMapLike,
  x: number,
  y: number,
  side: EntranceSide,
): EntranceValidation {
  if (!Number.isInteger(x) || !Number.isInteger(y)) {
    return { ok: false, reason: 'Pick a tile inside the map.' };
  }
  if (
    x < MAP_BORDER ||
    y < MAP_BORDER ||
    x >= map.width - MAP_BORDER ||
    y >= map.height - MAP_BORDER
  ) {
    return { ok: false, reason: 'Keep the gate at least 1 tile inside the map edge.' };
  }
  const idx = y * map.width + x;
  if ((map.waterLevel?.[idx] ?? 0) > (map.heights[idx] ?? 0)) {
    return { ok: false, reason: 'Park entrance cannot be placed underwater.' };
  }
  const ownership = map.ownership;
  const isOwned = (tx: number, ty: number): boolean =>
    tx >= 0 &&
    ty >= 0 &&
    tx < map.width &&
    ty < map.height &&
    ((ownership?.[ty * map.width + tx] ?? 0) & OWNED) !== 0;

  const [dx, dy] = INWARD[side];
  const tileOwned = isOwned(x, y);
  const inwardOwned = isOwned(x + dx, y + dy);
  const outwardOwned = isOwned(x - dx, y - dy);

  if (!tileOwned && !inwardOwned) {
    return { ok: false, reason: 'Place the gate on or touching your owned Park Land.' };
  }
  if (outwardOwned) {
    return { ok: false, reason: 'Rotate the gate (R) so it faces outward toward unowned land.' };
  }
  return { ok: true };
}

/** Full simulation validation including ride/track occupancy along the gate and approach strip. */
export function validateEditorEntrance(
  world: World,
  x: number,
  y: number,
  side: EntranceSide,
): EntranceValidation {
  const basic = validateEntranceTile(world.map, x, y, side);
  if (!basic.ok) return basic;
  const m = world.map;
  const [dx, dy] = INWARD[side];
  const occupants = worldOccupancies(world).filter(
    (item) => item.kind !== 'parkEntrance' && item.kind !== 'path' && item.kind !== 'queue',
  );
  const base = m.heights[m.index(x, y)]! * Z_STEP;
  const gateBlocker = firstOccupancyBlocker(
    [
      {
        tileX: x,
        tileY: y,
        base,
        clearance: base + 2 * Z_STEP,
        kind: 'parkEntrance',
        name: 'Park entrance',
      },
    ],
    occupants,
    'Park entrance',
  );
  if (gateBlocker) {
    return { ok: false, reason: `Blocked by ${gateBlocker.name}.` };
  }
  for (let ax = x - dx, ay = y - dy; m.inBounds(ax, ay); ax -= dx, ay -= dy) {
    const aIdx = m.index(ax, ay);
    if ((m.ownership[aIdx]! & OWNED) !== 0) {
      return {
        ok: false,
        reason: 'Outward approach crosses owned Park Land. Rotate or move gate.',
      };
    }
    const stripBlocker = firstOccupancyBlocker(
      [
        {
          tileX: ax,
          tileY: ay,
          base,
          clearance: base + 2 * Z_STEP,
          kind: 'path',
          name: 'Entrance approach',
        },
      ],
      occupants,
      'Entrance approach',
    );
    if (stripBlocker) {
      return { ok: false, reason: `Approach path blocked by ${stripBlocker.name}.` };
    }
  }
  return { ok: true };
}

function clearUnownedPathsFromOldEntrance(world: World): void {
  const m = world.map;
  const { entranceX, entranceY } = world.park;
  if (entranceX >= 0 && entranceY >= 0 && m.inBounds(entranceX, entranceY)) {
    for (let dir = 0; dir < 4; dir++) {
      let tx = entranceX + DIR_DX[dir]!;
      let ty = entranceY + DIR_DY[dir]!;
      while (m.inBounds(tx, ty)) {
        const idx = m.index(tx, ty);
        if ((m.ownership[idx]! & OWNED) !== 0) break;
        const pathEl = m.pathElement(idx, -1);
        if (pathEl < 0) break;
        m.removeElement(idx, pathEl);
        m.refreshTileSurface(idx);
        recomputePathEdges(m, idx);
        tx += DIR_DX[dir]!;
        ty += DIR_DY[dir]!;
      }
    }
  }
  world.park.spawns.length = 0;
}

/** Flattens only the listed tiles to `level` without relaxing sheer cliffs elsewhere on the map. */
function flattenEntranceStrip(
  m: TileMap,
  tiles: ReadonlyArray<readonly [number, number]>,
  level: number,
): void {
  const w1 = m.width + 1;
  for (const [x, y] of tiles) {
    const i = m.index(x, y);
    m.heights[i] = level;
    m.slope[i] = 0;
    m.waterLevel[i] = 0;
    const o = y * w1 + x;
    m.vertexHeights[o] = level;
    m.vertexHeights[o + 1] = level;
    m.vertexHeights[o + w1] = level;
    m.vertexHeights[o + w1 + 1] = level;
    for (let e = m.firstElement(i); e >= 0;) {
      const next = m.nextElement(e);
      if (m.elType[e] === ElementType.SmallScenery) m.removeElement(i, e);
      e = next;
    }
    m.refreshTileSurface(i);
  }
}

function ensurePathAt(m: TileMap, x: number, y: number, allowUnowned: boolean): boolean {
  const i = m.index(x, y);
  const level = m.heights[i]!;
  // Remove any mismatched-height path elements on this tile so the level gate/approach path fits.
  for (let e = m.firstElement(i); e >= 0;) {
    const next = m.nextElement(e);
    if (m.elType[e] === ElementType.Path && m.elBase[e] !== level) {
      m.removeElement(i, e);
    } else if (m.elType[e] === ElementType.SmallScenery) {
      m.removeElement(i, e);
    }
    e = next;
  }
  if (m.pathElement(i, level) >= 0) {
    recomputePathEdges(m, i);
    return true;
  }
  const prevOwner = m.ownership[i]!;
  if (allowUnowned) m.ownership[i] = prevOwner | OWNED;
  const result = placePathOutcome(m, { x, y, z: level });
  if (allowUnowned) m.ownership[i] = prevOwner;
  return result === PathResult.Ok;
}

/**
 * Places or moves the Park Entrance gate, levels the gate & approach strip, lays an approach
 * footpath directly to the map edge, and registers the edge peep spawn point.
 */
export function placeEditorEntrance(
  world: World,
  x: number,
  y: number,
  side: EntranceSide,
): boolean {
  const check = validateEditorEntrance(world, x, y, side);
  if (!check.ok) return false;

  const m = world.map;
  clearUnownedPathsFromOldEntrance(world);

  const gateIdx = m.index(x, y);
  if ((m.ownership[gateIdx]! & OWNED) === 0) {
    m.ownership[gateIdx] = OWNED;
  }

  const [dx, dy] = INWARD[side];
  const approachTiles: Array<[number, number]> = [];
  for (let ax = x - dx, ay = y - dy; m.inBounds(ax, ay); ax -= dx, ay -= dy) {
    approachTiles.push([ax, ay]);
  }
  const gateLevel = m.heights[gateIdx]!;
  flattenEntranceStrip(m, [[x, y], ...approachTiles], gateLevel);

  if (!ensurePathAt(m, x, y, false)) return false;
  for (const [ax, ay] of approachTiles) {
    if (!ensurePathAt(m, ax, ay, true)) return false;
  }

  // Temporarily clear old entrance before validating new occupancy.
  world.park.entranceX = -1;
  world.park.entranceY = -1;
  if (!setParkEntrance(world, x, y)) {
    world.park.entranceX = x;
    world.park.entranceY = y;
  }
  if (approachTiles.length > 0) {
    const [ex, ey] = approachTiles[approachTiles.length - 1]!;
    addPeepSpawn(world, ex, ey);
  }
  m.revision++;
  refreshRideQueueConnections(world);
  refreshStallFronts(world);
  purgeExteriorMess(world);
  return true;
}

/** Infers the outward entrance side from the map's ownership & path edges around the gate. */
export function inferEntranceSide(world: World): EntranceSide {
  const m = world.map;
  const gx = world.park.entranceX;
  const gy = world.park.entranceY;
  if (gx < 0 || gy < 0 || !m.inBounds(gx, gy)) return 'south';
  const isOwned = (x: number, y: number): boolean =>
    m.inBounds(x, y) && (m.ownership[m.index(x, y)]! & OWNED) !== 0;

  let pathEdges = 0;
  const pathEl = m.pathElement(m.index(gx, gy), -1);
  if (pathEl >= 0) pathEdges = m.elFlags[pathEl]! & PathFlag.Edges;

  for (let d = 0; d < 4; d++) {
    if ((pathEdges & (1 << d)) !== 0 && !isOwned(gx + DIR_DX[d]!, gy + DIR_DY[d]!)) {
      return OUTWARD_DIR_TO_SIDE[d]!;
    }
  }
  for (let d = 0; d < 4; d++) {
    if (!isOwned(gx + DIR_DX[d]!, gy + DIR_DY[d]!) && isOwned(gx - DIR_DX[d]!, gy - DIR_DY[d]!)) {
      return OUTWARD_DIR_TO_SIDE[d]!;
    }
  }
  return 'south';
}

export function entranceSideToDir(side: EntranceSide): number {
  return SIDE_TO_OUTWARD_DIR[side];
}

export function rotateEntranceSide(side: EntranceSide, step = 1): EntranceSide {
  const idx = OUTWARD_DIR_TO_SIDE.indexOf(side);
  return OUTWARD_DIR_TO_SIDE[(((idx + step) % 4) + 4) % 4]!;
}

/** Transitions an edited world cleanly into a fresh Day-1 playable scenario. */
export function finalizeEditorScenario(world: World, scenario: ScenarioDef): void {
  world.editorMode = false;
  world.tick = 0;

  for (let slot = world.guests.count - 1; slot >= 0; slot--) world.guests.despawnSlot(slot);
  for (let slot = world.litter.count - 1; slot >= 0; slot--) world.litter.despawnSlot(slot);
  world.seatOwners.clear();
  world.umbrellas.fill(0);

  applyScenario(world, scenario);

  world.economy.monthlyTotals.fill(0);
  world.economy.history.fill(0);
  world.economy.parkHistory.fill(null);
  world.economy.historyHead = 0;
  world.economy.monthsCompleted = 0;
  world.economy.activeCampaigns.length = 0;
  world.economy.activeAwards.length = 0;
  world.economy.parkNews.length = 0;
  world.economy.inputs.casualties = 0;
  world.economy.inputs.drowningCasualties = 0;
  world.economy.inputs.fatalRideCrashes = 0;
  world.economy.inputs.drowningCasualtyPenalty = 0;
  world.economy.inputs.fatalRideCrashPenalty = 0;

  if (world.park.entranceX >= 0 && world.park.spawns.length === 0) {
    const side = inferEntranceSide(world);
    layOutApproach(world, side, world.park.entranceX, world.park.entranceY);
  }

  refreshRideQueueConnections(world);
  refreshStallFronts(world);
  refreshExhibits(world, true);
  world.map.revision++;
}

function setAllVertices(m: TileMap, heightFn: (vx: number, vy: number) => number): void {
  const w1 = m.width + 1;
  const h1 = m.height + 1;
  for (let vy = 0; vy < h1; vy++) {
    for (let vx = 0; vx < w1; vx++) {
      m.vertexHeights[vy * w1 + vx] = Math.max(
        0,
        Math.min(MAX_HEIGHT, Math.round(heightFn(vx, vy))),
      );
    }
  }
  relaxTerrain(m);
  for (let i = 0; i < m.width * m.height; i++) m.refreshTile(i);
}

function valueNoise2D(seed: number, x: number, y: number): number {
  const hash = (ix: number, iy: number): number => {
    let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff;
  };
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash(x0, y0);
  const b = hash(x0 + 1, y0);
  const c = hash(x0, y0 + 1);
  const d = hash(x0 + 1, y0 + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Generates a playable starting landscape for Step 1 presets (flat / hills / lakefront / island / canyon). */
export function generateEditorPreset(world: World, preset: EditorTerrainPreset): void {
  const m = world.map;
  const w = m.width;
  const h = m.height;
  const rng = new Prng(preset.seed ^ 0x45d9f3b);
  const baseMat = TERRAIN_MATERIAL_BY_KEY[preset.surface] ?? LandMaterial.Grass;
  const edgeStyle =
    preset.surface === 'tundra-snow' || preset.surface === 'frost'
      ? TerrainEdgeStyle.Ice
      : preset.surface === 'rock' || preset.surface === 'basalt'
        ? TerrainEdgeStyle.Masonry
        : TerrainEdgeStyle.Natural;

  m.waterLevel.fill(0);
  m.terrain.fill(terrainAppearance(baseMat, 0, edgeStyle));

  const margin = Math.max(4, Math.floor(Math.min(w, h) * 0.2));
  const owned = { x0: margin, y0: margin, x1: w - margin - 1, y1: h - margin - 1 };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x < MAP_BORDER || y < MAP_BORDER || x >= w - MAP_BORDER || y >= h - MAP_BORDER) {
        m.ownership[m.index(x, y)] = 0;
      } else {
        m.ownership[m.index(x, y)] = expansionOwnership(x, y, owned);
      }
    }
  }

  let seaLevel = 0;
  const baseLevel = 6;
  const ox = rng.int(1000);
  const oy = rng.int(1000);

  if (preset.kind === 'flat') {
    setAllVertices(m, () => baseLevel);
  } else if (preset.kind === 'hills') {
    setAllVertices(m, (vx, vy) => {
      const n1 = valueNoise2D(preset.seed, (vx + ox) / 10, (vy + oy) / 10);
      const n2 = valueNoise2D(preset.seed ^ 0x9e37, (vx + ox) / 5, (vy + oy) / 5);
      return baseLevel + (n1 * 5.5 + n2 * 2.2 - 2.5);
    });
  } else if (preset.kind === 'lakefront') {
    seaLevel = 5;
    const shoreY = h * 0.42;
    setAllVertices(m, (vx, vy) => {
      const wave = (valueNoise2D(preset.seed, (vx + ox) / 8, 1) - 0.5) * 6;
      const distNorth = shoreY + wave - vy;
      const n = valueNoise2D(preset.seed ^ 0x55aa, (vx + ox) / 9, (vy + oy) / 9);
      if (distNorth > 0) {
        return Math.max(2, seaLevel - 0.5 - Math.min(3, distNorth * 0.35));
      }
      return baseLevel + Math.min(4, Math.max(0, (vy - (shoreY + wave)) * 0.12)) + n * 2.5;
    });
  } else if (preset.kind === 'island') {
    seaLevel = 5;
    const cx = w / 2;
    const cy = h / 2;
    const rx = (owned.x1 - owned.x0) * 0.58;
    const ry = (owned.y1 - owned.y0) * 0.58;
    setAllVertices(m, (vx, vy) => {
      const dx = (vx - cx) / rx;
      const dy = (vy - cy) / ry;
      const angleNoise = (valueNoise2D(preset.seed, (vx + ox) / 7, (vy + oy) / 7) - 0.5) * 0.32;
      const r = Math.hypot(dx, dy) + angleNoise;
      if (r < 0.85) return baseLevel + (1 - r) * 3.5;
      if (r < 1.15) return baseLevel - (r - 0.85) * 14;
      return 2;
    });
    // Mark dry island interior as owned so the park fits the island cleanly.
    for (let y = MAP_BORDER; y < h - MAP_BORDER; y++) {
      for (let x = MAP_BORDER; x < w - MAP_BORDER; x++) {
        const idx = m.index(x, y);
        if (m.heights[idx]! <= seaLevel) {
          m.ownership[idx] = SALE_RIGHTS;
        }
      }
    }
  } else if (preset.kind === 'canyon') {
    seaLevel = 3;
    const riverMid = w / 2;
    const highLevel = 11;
    setAllVertices(m, (vx, vy) => {
      const bend = (valueNoise2D(preset.seed, 1, (vy + oy) / 10) - 0.5) * 10;
      const dist = Math.abs(vx - (riverMid + bend));
      const rimNoise =
        (valueNoise2D(preset.seed ^ 0x1234, (vx + ox) / 6, (vy + oy) / 6) - 0.5) * 2.5;
      if (dist < 3.2) return 2;
      if (dist < 6.5) return 5;
      return highLevel + rimNoise;
    });
    // Cut sheer vertical canyon walls along the inner plateau rim for dramatic vertical relief!
    for (let y = MAP_BORDER; y < h - MAP_BORDER; y++) {
      const bend = (valueNoise2D(preset.seed, 1, (y + oy) / 10) - 0.5) * 10;
      for (let x = MAP_BORDER; x < w - MAP_BORDER; x++) {
        const dist = Math.abs(x - (riverMid + bend));
        if (dist >= 6.5 && dist < 8.5) {
          const i = m.index(x, y);
          m.heights[i] = highLevel;
          m.slope[i] = 0;
          m.terrain[i] = terrainAppearance(
            LandMaterial.Rock,
            m.terrain[i]!,
            TerrainEdgeStyle.Masonry,
          );
        }
      }
    }
  }

  // Fill water below seaLevel.
  if (seaLevel > 0) {
    for (let i = 0; i < w * h; i++) {
      if (m.heights[i]! < seaLevel) {
        m.waterLevel[i] = seaLevel;
      }
      m.refreshTileSurface(i);
    }
  }

  // Pick a clean south entrance tile on owned land and build a level apron + approach.
  const gx = Math.floor((owned.x0 + owned.x1) / 2);
  let gy = owned.y1;
  // For island preset, walk inward from owned.y1 until we find an owned dry tile.
  if (preset.kind === 'island') {
    for (let y = owned.y1; y >= owned.y0; y--) {
      const idx = m.index(gx, y);
      if ((m.ownership[idx]! & OWNED) !== 0 && m.heights[idx]! > seaLevel) {
        gy = y;
        break;
      }
    }
  }
  // Ensure the gate tile & small entry plaza are flat, dry, and owned.
  const plazaLevel = Math.max(seaLevel + 1, m.heights[m.index(gx, gy)]!, baseLevel);
  const plaza: Array<[number, number]> = [];
  for (let py = Math.max(MAP_BORDER, gy - 4); py <= gy; py++) {
    for (let px = Math.max(MAP_BORDER, gx - 2); px <= Math.min(w - MAP_BORDER - 1, gx + 2); px++) {
      plaza.push([px, py]);
      m.ownership[m.index(px, py)] = OWNED;
    }
  }
  levelTiles(m, plaza, plazaLevel);

  // Lay 4 tiles of starter entry footpath inward, then place gate & approach to map edge.
  for (let k = 0; k < 4; k++) {
    const py = gy - k;
    if (py >= MAP_BORDER) ensurePathAt(m, gx, py, false);
  }
  placeEditorEntrance(world, gx, gy, 'south');
  enterEditorMode(world);
}
