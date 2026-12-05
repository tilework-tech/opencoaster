import {
  LandMaterial,
  TERRAIN_MATERIAL_BY_KEY,
  terrainAppearance,
  terrainMaterial,
} from '../map/styles';
import { Prng } from '../core/prng';
import { relaxTerrain } from '../map/land';
import {
  ElementType,
  expansionOwnership,
  MAP_BORDER,
  MAX_ELEMENT_BASE,
  MAX_HEIGHT,
  OWNED,
  SALE_LAND,
  SALE_RIGHTS,
} from '../map/tile-map';
import type { TileMap } from '../map/tile-map';
import { SCENERY_BY_ID, SceneryItem } from '../map/scenery';
import type {
  EntranceSide,
  ParcelKind,
  ScenarioDef,
  ScenarioLand,
  ScenarioShape,
  ScenarioTerrain,
  ScenarioTrees,
  TreeSpecies,
  TreeStand,
} from './scenario';
import { shapeBounds, shapeContains, shapeDistance } from './scenario-shapes';

export const DEFAULT_LAND: ScenarioLand = { ownedMarginPercent: 25, saleMarginPercent: 0 };

/** Inclusive tile rectangle. */
export interface TileRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const PARCEL_FLAGS: Record<ParcelKind, number> = {
  owned: OWNED,
  land: SALE_LAND,
  rights: SALE_RIGHTS,
  none: 0,
};

/**
 * Starting ownership flags for every tile. Margin land owns an inset rectangle with a land-sale
 * ring and rights beyond it; parcel land paints each parcel's kind in order. The map border is
 * never owned or for sale.
 */
export function landOwnership(
  width: number,
  height: number,
  land: ScenarioLand = DEFAULT_LAND,
): Uint8Array {
  const out = new Uint8Array(width * height);
  const parcels = land.parcels;
  const owned = parcels ? null : marginBounds(width, height, land);
  const saleX = Math.floor((width * land.saleMarginPercent) / 100);
  const saleY = Math.floor((height * land.saleMarginPercent) / 100);
  for (let y = MAP_BORDER; y < height - MAP_BORDER; y++) {
    for (let x = MAP_BORDER; x < width - MAP_BORDER; x++) {
      let flags = 0;
      if (parcels) {
        for (const parcel of parcels)
          if (shapeContains(parcel, x, y)) flags = PARCEL_FLAGS[parcel.kind];
      } else if (!(x < saleX || y < saleY || x >= width - saleX || y >= height - saleY)) {
        flags = expansionOwnership(x, y, owned!);
      }
      out[y * width + x] = flags;
    }
  }
  return out;
}

function marginBounds(width: number, height: number, land: ScenarioLand): TileRect {
  const mx = Math.floor((width * land.ownedMarginPercent) / 100);
  const my = Math.floor((height * land.ownedMarginPercent) / 100);
  return { x0: mx, y0: my, x1: width - mx - 1, y1: height - my - 1 };
}

/**
 * The rectangle around the land the player owns at the start: an inset of the map for margin
 * land, or the bounds of the owned parcels.
 */
export function ownedBounds(
  width: number,
  height: number,
  land: ScenarioLand = DEFAULT_LAND,
): TileRect {
  if (!land.parcels) return marginBounds(width, height, land);
  const flags = landOwnership(width, height, land);
  const out = { x0: width, y0: height, x1: -1, y1: -1 };
  for (let i = 0; i < flags.length; i++) {
    if (!(flags[i] & OWNED)) continue;
    const x = i % width;
    const y = (i / width) | 0;
    out.x0 = Math.min(out.x0, x);
    out.y0 = Math.min(out.y0, y);
    out.x1 = Math.max(out.x1, x);
    out.y1 = Math.max(out.y1, y);
  }
  return out;
}

/**
 * The flat apron in front of the gate: `buildLength` tiles inward and `buildWidth` across, flush
 * with the owned edge and centred `apronOffset` tiles from its midpoint.
 */
export function buildApron(
  width: number,
  height: number,
  side: EntranceSide,
  terrain: Pick<ScenarioTerrain, 'buildLength' | 'buildWidth' | 'apronOffset'>,
  land: ScenarioLand = DEFAULT_LAND,
): TileRect {
  const o = ownedBounds(width, height, land);
  const half = terrain.buildWidth >> 1;
  const shift = terrain.apronOffset ?? 0;
  const midX = ((o.x0 + o.x1) >> 1) + shift;
  const midY = ((o.y0 + o.y1) >> 1) + shift;
  switch (side) {
    case 'south':
      return {
        x0: midX - half,
        x1: midX - half + terrain.buildWidth - 1,
        y1: o.y1,
        y0: o.y1 - terrain.buildLength + 1,
      };
    case 'north':
      return {
        x0: midX - half,
        x1: midX - half + terrain.buildWidth - 1,
        y0: o.y0,
        y1: o.y0 + terrain.buildLength - 1,
      };
    case 'east':
      return {
        y0: midY - half,
        y1: midY - half + terrain.buildWidth - 1,
        x1: o.x1,
        x0: o.x1 - terrain.buildLength + 1,
      };
    case 'west':
      return {
        y0: midY - half,
        y1: midY - half + terrain.buildWidth - 1,
        x0: o.x0,
        x1: o.x0 + terrain.buildLength - 1,
      };
  }
}

/**
 * Replaces the default terrain with the scenario's recipe: coarse noise, hills and lakes, a flat
 * dry apron in front of the gate, land ownership and sale rules, then trees. The result depends
 * only on `seed` and the recipe.
 */
export function generateScenarioMap(map: TileMap, def: ScenarioDef, seed: number): void {
  const terrain = def.terrain;
  if (!terrain && !def.trees) return;
  const land = def.land ?? DEFAULT_LAND;
  const side = def.entrance?.side ?? 'south';
  const apron = buildApron(
    map.width,
    map.height,
    side,
    terrain ?? { buildLength: 10, buildWidth: 18 },
    land,
  );
  const rng = new Prng(seed ^ 0x7e44a1);

  if (terrain) {
    shapeHeights(map, terrain, apron, rng);
    relaxTerrain(map);
    paintTiles(map, terrain, land);
  }
  if (def.trees) scatterTrees(map, def.trees, apron, rng, side, land, terrain?.apronOffset ?? 0);
}

function shapeHeights(map: TileMap, t: ScenarioTerrain, apron: TileRect, rng: Prng): void {
  const gw = Math.ceil(map.width / t.cell) + 2;
  const gh = Math.ceil(map.height / t.cell) + 2;
  const grid = new Uint8Array(gw * gh);
  for (let i = 0; i < grid.length; i++) grid[i] = rng.int(t.relief + 1);
  const floor = t.baseLevel - (t.relief >> 1);

  for (let vy = 0; vy <= map.height; vy++) {
    for (let vx = 0; vx <= map.width; vx++) {
      const gx = Math.floor(vx / t.cell);
      const gy = Math.floor(vy / t.cell);
      const fx = vx % t.cell;
      const fy = vy % t.cell;
      const top = grid[gy * gw + gx] * (t.cell - fx) + grid[gy * gw + gx + 1] * fx;
      const bottom = grid[(gy + 1) * gw + gx] * (t.cell - fx) + grid[(gy + 1) * gw + gx + 1] * fx;
      let h = floor + Math.floor((top * (t.cell - fy) + bottom * fy) / (t.cell * t.cell));

      for (const hill of t.hills) {
        const dx = vx - Math.floor((hill.x * map.width) / 100);
        const dy = vy - Math.floor((hill.y * map.height) / 100);
        const r2 = hill.radius * hill.radius;
        const d2 = dx * dx + dy * dy;
        if (d2 < r2) h += 1 + Math.floor((hill.height * (r2 - d2)) / r2);
      }
      for (const lake of t.lakes) {
        const dx = vx - Math.floor((lake.x * map.width) / 100);
        const dy = vy - Math.floor((lake.y * map.height) / 100);
        const rx2 = lake.rx * lake.rx;
        const ry2 = lake.ry * lake.ry;
        const d2 = dx * dx * ry2 + dy * dy * rx2;
        if (d2 < rx2 * ry2) {
          const dip = 1 + Math.floor((lake.depth * (rx2 * ry2 - d2)) / (rx2 * ry2));
          h = Math.min(h, t.seaLevel - dip);
        }
      }

      for (const shape of t.shapes ?? []) {
        const fall = Math.floor(shapeDistance(shape, vx, vy) / shape.run);
        h =
          shape.mode === 'raise'
            ? Math.max(h, shape.level - fall)
            : Math.min(h, shape.level + fall);
      }

      const gap = Math.max(
        apron.x0 - vx,
        vx - (apron.x1 + 1),
        apron.y0 - vy,
        vy - (apron.y1 + 1),
        0,
      );
      if (gap === 0) h = t.buildLevel;
      else h = Math.min(Math.max(h, t.buildLevel - gap), t.buildLevel + gap);
      map.vertexHeights[map.vertexIndex(vx, vy)] = Math.max(0, Math.min(MAX_HEIGHT, h));
    }
  }
}

function paintTiles(map: TileMap, t: ScenarioTerrain, land: ScenarioLand): void {
  const ownership = landOwnership(map.width, map.height, land);
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const i = map.index(x, y);
      const h = map.heights[i];
      map.terrain[i] = terrainAppearance(groundSurface(map, t, x, y), 0);
      map.waterLevel[i] = h < t.seaLevel ? t.seaLevel : 0;
      map.ownership[i] = ownership[i];
      map.refreshTile(i);
    }
  }
}

/**
 * A tile is a steep face when a tile within `STEEP_REACH` rises or falls by `STEEP_RISE` levels:
 * the heights step at most one level per tile, so this is ground climbing at the steepest grade.
 */
const STEEP_REACH = 3;
const STEEP_RISE = 3;

/** The scenario's theme surface, with uplands and steep faces changed to rock or the highland surface. */
function groundSurface(map: TileMap, t: ScenarioTerrain, x: number, y: number): number {
  const h = map.heights[map.index(x, y)];
  if (t.highland && h >= t.highland.level) return TERRAIN_MATERIAL_BY_KEY[t.highland.surface];
  if (isSteep(map, x, y)) return LandMaterial.Rock;
  return TERRAIN_MATERIAL_BY_KEY[t.surface];
}

function isSteep(map: TileMap, x: number, y: number): boolean {
  const h = map.heights[map.index(x, y)];
  for (let dy = -STEEP_REACH; dy <= STEEP_REACH; dy++) {
    for (let dx = -STEEP_REACH; dx <= STEEP_REACH; dx++) {
      if (!map.inBounds(x + dx, y + dy)) continue;
      if (Math.abs(map.heights[map.index(x + dx, y + dy)] - h) >= STEEP_RISE) return true;
    }
  }
  return false;
}

const TREE_RADIUS = 4;
const TREE_CLEARANCE = 3;
/** Clear ground kept free of scenery around the build apron, so the gate and first rides have room. */
const GATE_MARGIN = 2;
/** One tree in this many stands alone instead of joining a grove. */
const SOLITARY_EVERY = 6;

const SPECIES_ITEM: Record<TreeSpecies, SceneryItem> = {
  oak: SceneryItem.OakTree,
  conifer: SceneryItem.Conifer,
  birch: SceneryItem.BirchTree,
  blossom: SceneryItem.BlossomTree,
  autumn: SceneryItem.AutumnTree,
  topiary: SceneryItem.TopiaryTree,
  palm: SceneryItem.PalmTree,
  cactus: SceneryItem.CactusTree,
};

/** Species that grow on each ground surface, when the scenario does not list its own. */
const GROUND_SPECIES: Partial<Record<number, readonly TreeSpecies[]>> = {
  [LandMaterial.Grass]: ['oak', 'birch', 'blossom', 'autumn', 'conifer', 'topiary'],
  [LandMaterial.Dirt]: ['conifer', 'oak'],
  [LandMaterial.Sand]: ['palm', 'cactus'],
  [LandMaterial.RoseSand]: ['palm', 'cactus'],
  [LandMaterial.DesertSand]: ['palm', 'cactus'],
  [LandMaterial.Meadow]: ['oak', 'birch', 'blossom', 'autumn', 'conifer', 'topiary'],
  [LandMaterial.SavannaGrass]: ['oak', 'autumn', 'palm'],
  [LandMaterial.RainforestFloor]: ['oak', 'palm', 'conifer'],
  [LandMaterial.Frost]: ['conifer', 'birch'],
  [LandMaterial.TundraSnow]: ['conifer'],
  [LandMaterial.Basalt]: ['conifer'],
  [LandMaterial.WetlandMud]: ['oak', 'birch', 'conifer'],
};

const GROUND_SCENERY_SURFACES = new Set<number>([
  LandMaterial.Grass,
  LandMaterial.Meadow,
  LandMaterial.SavannaGrass,
  LandMaterial.RainforestFloor,
]);

/**
 * Trees in groves of one species on dry, flat, owned or purchasable ground that suits them. Some
 * trees stand alone. Nothing goes on the build apron, the gate margin, water or rock.
 */
function scatterTrees(
  map: TileMap,
  trees: ScenarioTrees,
  apron: TileRect,
  rng: Prng,
  side: EntranceSide,
  land: ScenarioLand,
  offset: number,
): void {
  const pool = trees.species ?? [];
  const clearings = trees.clearings ?? [];
  const corridor = clearCorridor(map, side, land, trees, offset);
  const keepClear = (x: number, y: number): boolean =>
    nearApron(x, y, apron) ||
    insideClearCorridor(x, y, corridor) ||
    clearings.some((c) => shapeContains(c, x, y));
  for (const stand of trees.stands ?? []) fillStand(map, stand, pool, rng, keepClear);

  const centres: Array<[number, number]> = [];
  for (let g = 0; g < trees.groves; g++) {
    centres.push([
      MAP_BORDER + rng.int(map.width - 2 * MAP_BORDER),
      MAP_BORDER + rng.int(map.height - 2 * MAP_BORDER),
    ]);
  }
  const grove = centres.map(() => null as TreeSpecies | null);
  let placed = 0;
  for (let attempt = 0; attempt < trees.count * 24 && placed < trees.count; attempt++) {
    const solitary = attempt >= trees.count * 12 || attempt % SOLITARY_EVERY === SOLITARY_EVERY - 1;
    const g = attempt % centres.length;
    const [cx, cy] = solitary
      ? [
          MAP_BORDER + rng.int(map.width - 2 * MAP_BORDER),
          MAP_BORDER + rng.int(map.height - 2 * MAP_BORDER),
        ]
      : centres[g];
    const x = solitary ? cx : cx + rng.int(2 * TREE_RADIUS + 1) - TREE_RADIUS;
    const y = solitary ? cy : cy + rng.int(2 * TREE_RADIUS + 1) - TREE_RADIUS;
    if (!map.inBounds(x, y)) continue;
    const i = map.index(x, y);
    if (keepClear(x, y) || !isFreeGround(map, i)) continue;
    const allowed = (GROUND_SPECIES[terrainMaterial(map.terrain[i]!).id] ?? []).filter(
      (s) => pool.length === 0 || pool.includes(s),
    );
    if (allowed.length === 0) continue;
    if (!solitary && grove[g] === null) grove[g] = allowed[rng.int(allowed.length)];
    const species =
      !solitary && grove[g] !== null && allowed.includes(grove[g]!)
        ? grove[g]!
        : allowed[rng.int(allowed.length)];
    const base = map.heights[i];
    if (
      map.addElement(
        i,
        ElementType.SmallScenery,
        base,
        base + TREE_CLEARANCE,
        0,
        SPECIES_ITEM[species],
      ) >= 0
    )
      placed++;
  }

  scatterGroundScenery(map, trees.shrubs ?? 0, SceneryItem.Shrub, rng, keepClear);
  scatterGroundScenery(map, trees.flowerBeds ?? 0, SceneryItem.FlowerBed, rng, keepClear);
}

/**
 * Fills a stand: every dry, empty tile in the shape, sloped or flat, gets a tree that suits its
 * ground (or a rock) with the stand's percent chance.
 */
function fillStand(
  map: TileMap,
  stand: TreeStand,
  pool: readonly TreeSpecies[],
  rng: Prng,
  keepClear: (x: number, y: number) => boolean,
): void {
  const b = shapeBounds(stand);
  for (let y = Math.max(MAP_BORDER, b.y0); y <= Math.min(map.height - MAP_BORDER - 1, b.y1); y++) {
    for (let x = Math.max(MAP_BORDER, b.x0); x <= Math.min(map.width - MAP_BORDER - 1, b.x1); x++) {
      if (!shapeContains(stand, x, y) || rng.int(100) >= stand.density) continue;
      const i = map.index(x, y);
      if (keepClear(x, y) || !isOpenGround(map, i)) continue;
      let item: SceneryItem;
      if (rng.int(100) < stand.rocks) {
        item = rng.int(2) === 0 ? SceneryItem.Boulder : SceneryItem.RockCluster;
      } else {
        const allowed = (GROUND_SPECIES[terrainMaterial(map.terrain[i]!).id] ?? []).filter(
          (s) => pool.length === 0 || pool.includes(s),
        );
        if (allowed.length === 0) continue;
        item = SPECIES_ITEM[allowed[rng.int(allowed.length)]];
      }
      const base = map.heights[i] + (map.slope[i] !== 0 ? 1 : 0);
      const top = Math.min(MAX_ELEMENT_BASE, base + Math.max(1, SCENERY_BY_ID[item].height));
      map.addElement(i, ElementType.SmallScenery, base, top, 0, item);
    }
  }
}

/** Tiles kept free of generated scenery: the apron and gate margin plus the recipe's clearings. */
export function treeClearAreas(def: ScenarioDef, width: number, height: number): TileRect[] {
  const apron = buildApron(
    width,
    height,
    def.entrance?.side ?? 'south',
    def.terrain ?? { buildLength: 10, buildWidth: 18 },
    def.land,
  );
  return [apron, ...(def.trees?.clearings ?? []).map((c: ScenarioShape) => shapeBounds(c))];
}

/** The straight strip kept clear inward from the gate: owned edge, gate midpoint and size. */
interface ClearCorridor {
  owned: TileRect;
  midX: number;
  midY: number;
  side: EntranceSide;
  width: number;
  length: number;
}

function clearCorridor(
  map: TileMap,
  side: EntranceSide,
  land: ScenarioLand,
  trees: ScenarioTrees,
  offset: number,
): ClearCorridor {
  const owned = ownedBounds(map.width, map.height, land);
  return {
    owned,
    midX: ((owned.x0 + owned.x1) >> 1) + offset,
    midY: ((owned.y0 + owned.y1) >> 1) + offset,
    side,
    width: trees.clearWidth ?? 0,
    length: trees.clearLength ?? 0,
  };
}

function insideClearCorridor(x: number, y: number, c: ClearCorridor): boolean {
  if (c.width === 0 || c.length === 0) return false;
  const { owned, midX, midY } = c;
  const [row, across] =
    c.side === 'south'
      ? [owned.y1 - y, Math.abs(x - midX)]
      : c.side === 'north'
        ? [y - owned.y0, Math.abs(x - midX)]
        : c.side === 'east'
          ? [owned.x1 - x, Math.abs(y - midY)]
          : [x - owned.x0, Math.abs(y - midY)];
  return row >= 0 && row < c.length && across <= c.width;
}

function scatterGroundScenery(
  map: TileMap,
  count: number,
  item: SceneryItem,
  rng: Prng,
  keepClear: (x: number, y: number) => boolean,
): void {
  let placed = 0;
  for (let attempt = 0; attempt < count * 24 && placed < count; attempt++) {
    const x = MAP_BORDER + rng.int(map.width - 2 * MAP_BORDER);
    const y = MAP_BORDER + rng.int(map.height - 2 * MAP_BORDER);
    if (keepClear(x, y)) continue;
    const index = map.index(x, y);
    if (
      !isFreeGround(map, index) ||
      !GROUND_SCENERY_SURFACES.has(terrainMaterial(map.terrain[index]!).id)
    )
      continue;
    const base = map.heights[index];
    if (map.addElement(index, ElementType.SmallScenery, base, base + 1, 0, item) >= 0) placed++;
  }
}

function nearApron(x: number, y: number, apron: TileRect): boolean {
  return (
    x >= apron.x0 - GATE_MARGIN &&
    x <= apron.x1 + GATE_MARGIN &&
    y >= apron.y0 - GATE_MARGIN &&
    y <= apron.y1 + GATE_MARGIN
  );
}

function isFreeGround(map: TileMap, i: number): boolean {
  return map.slope[i] === 0 && isOpenGround(map, i);
}

/** Dry, empty tile that is owned or for sale, flat or sloped. */
function isOpenGround(map: TileMap, i: number): boolean {
  return map.ownership[i] !== 0 && map.waterLevel[i] === 0 && map.firstElement(i) < 0;
}
