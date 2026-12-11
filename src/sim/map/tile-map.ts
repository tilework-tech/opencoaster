import { Z_STEP } from '../core/constants';
import { wallBlocksCrossing, wallBlocksPedestrian } from '../zoo/barriers';
import { isPassThroughScenery, isWallScenery } from './scenery/catalog';
import { PathStyle, TERRAIN_MATERIALS, terrainMaterial } from './styles';

/** Draw class of a tile's top face. Terrain types are the first four plus Dirt and Rock. */
export const enum Surface {
  Grass = 0,
  Sand = 1,
  Water = 2,
  Path = 3,
  Dirt = 4,
  Rock = 5,
  Queue = 6,
}

export { PathStyle, PathRailing } from './styles';

/** Land type stored per tile; water and paths are derived. */
export const TERRAIN_TYPES: readonly number[] = TERRAIN_MATERIALS.map(({ id }) => id);

export const enum ElementType {
  Path = 1,
  Track = 2,
  SmallScenery = 3,
  LargeScenery = 4,
  Entrance = 5,
  Wall = 6,
  Banner = 7,
}

/** Terrain vertices live in 0..MAX_HEIGHT; one level is Z_STEP fixed-point units. */
export const MAX_HEIGHT = 31;
/** Highest base level an element may be placed at. */
export const MAX_ELEMENT_BASE = 63;
/** Width in tiles of the never-buildable, never-owned outer ring. */
export const MAP_BORDER = 1;

/** Per-tile `ownership` bits. */
export const OWNED = 1;
export const RIGHTS_OWNED = 2;
export const SALE_LAND = 4;
export const SALE_RIGHTS = 8;

export interface OwnedTileBounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Returns ownership flags with a land-sale ring and rights-only expansion beyond it. */
export function expansionOwnership(x: number, y: number, owned: OwnedTileBounds): number {
  if (x >= owned.x0 && x <= owned.x1 && y >= owned.y0 && y <= owned.y1) return OWNED;
  const dx = x < owned.x0 ? owned.x0 - x : x > owned.x1 ? x - owned.x1 : 0;
  const dy = y < owned.y0 ? owned.y0 - y : y > owned.y1 ? y - owned.y1 : 0;
  return Math.max(dx, dy) === 1 ? SALE_LAND : SALE_RIGHTS;
}

/** Tunable prices in cents. */
export const LAND_PRICE_CENTS = 10_000;
export const RIGHTS_PRICE_CENTS = 4_000;
/** Water terrain changes cost $2.50 per affected tile and height action. */
export const WATER_TILE_ACTION_COST_CENTS = 250;
/** Surface painting has no supported source price in the clean-room spec; keep it free. */
export const LAND_SURFACE_COST_CENTS = 0;
export const PATH_COST_CENTS = 1_000;
/** Credited when a footpath piece is removed. */
export const PATH_REFUND_CENTS = PATH_COST_CENTS;

/** Edge directions: 0 = +x, 1 = +y, 2 = -x, 3 = -y. An edge mask has bit `1 << dir`. */
export const DIR_DX: Readonly<Int8Array> = Int8Array.of(1, 0, -1, 0);
export const DIR_DY: Readonly<Int8Array> = Int8Array.of(0, 1, 0, -1);
/** Tile corner numbers at each edge, in direction order. */
export const EDGE_CORNERS = [
  [1, 2],
  [2, 3],
  [3, 0],
  [0, 1],
] as const;

/** Layout of `elFlags` for `ElementType.Path` elements. */
export const enum PathFlag {
  /** Edges joined to an adjacent path piece (derived; maintained by the map). */
  Edges = 0x0f,
  /** Edges joined to a non-path neighbour (ride entrances); bit `4 + dir`. */
  Forced = 0xf0,
  Queue = 0x100,
  /** Ramp rising one level toward `SlopeDir`. */
  Sloped = 0x200,
  SlopeDir = 0xc00,
  Bin = 0x1000,
  Bench = 0x2000,
  /** Covers guests standing on or beside it from rain. */
  Shelter = 0x4000,
  Lamp = 0x8000,
}
export const PATH_ADDITION_FLAGS = PathFlag.Bin | PathFlag.Bench | PathFlag.Shelter | PathFlag.Lamp;
/** A Queue-Line TV is stored in the path payload because every flag bit is already occupied. */
export const PATH_QUEUE_TV = 0x8000;
/**
 * Zoo amenities on an ordinary footpath, stored in the path payload like the Queue-Line TV:
 * bit 16 a Donation Box, bit 17 an Exhibit Info Sign. A path carries at most one addition, so at
 * most one of the payload and flag additions is set.
 */
export const PATH_DONATION_BOX = 0x10000;
export const PATH_INFO_SIGN = 0x20000;
/** Path additions held in the payload rather than in `PathFlag` bits. */
export const PATH_PAYLOAD_ADDITIONS = PATH_QUEUE_TV | PATH_DONATION_BOX | PATH_INFO_SIGN;

export function hasPathAddition(flags: number, data: number): boolean {
  return (flags & PATH_ADDITION_FLAGS) !== 0 || (data & PATH_PAYLOAD_ADDITIONS) !== 0;
}

/** High payload bit marks a broken path addition without destroying its contents. */
export const PATH_ADDITION_BROKEN = 0x40000000;
/** `elData` marks on the path tile that is a ride's entrance; set and cleared by the ride queue sync. */
export const PATH_ENTRANCE_MARK = 0x20000000;
/** `elData` mark on the path tile that is a ride's exit; queues never join it. */
export const PATH_EXIT_MARK = 0x10000000;
export const PATH_BOARDING_MARKS = PATH_ENTRANCE_MARK | PATH_EXIT_MARK;
/**
 * `elData` bits of a boarding tile's front edge: the one edge that joins it to the path, set with
 * `PATH_FRONT_KNOWN` and the direction in `PATH_FRONT_DIR`. Written with the boarding marks.
 */
export const PATH_FRONT_SHIFT = 12;
export const PATH_FRONT_DIR = 0x3 << PATH_FRONT_SHIFT;
export const PATH_FRONT_KNOWN = 0x4000;
export const PATH_BOARDING_BITS = PATH_BOARDING_MARKS | PATH_FRONT_DIR | PATH_FRONT_KNOWN;
/** `elData` bits of a queue piece: bit `8 + dir` set when it is linked to its queue neighbour in `dir`. */
export const PATH_QUEUE_LINK_SHIFT = 8;
export const PATH_QUEUE_LINKS = 0xf << PATH_QUEUE_LINK_SHIFT;
/** Bits of a path element's `elData` that survive addition changes and repairs. */
export const PATH_KEPT_BITS = PATH_BOARDING_BITS | PATH_QUEUE_LINKS;

/**
 * Height level at which a path piece with base `base` and PathFlag bits `flags` meets its edge
 * toward `dir`: the base for a flat piece, the high or low end of a ramp along its slope, or -1 for
 * a ramp's sides, which join nothing.
 */
export function pathEdgeLevel(base: number, flags: number, dir: number): number {
  if (!(flags & PathFlag.Sloped)) return base;
  const rise = (flags & PathFlag.SlopeDir) >> SLOPE_DIR_SHIFT;
  if (dir === rise) return base + 1;
  if (dir === ((rise + 2) & 3)) return base;
  return -1;
}

/** True for a ride exit, or a ride entrance (always a queue piece): tiles only their front edge joins. */
export function isBoardingGate(map: TileMap, e: number): boolean {
  const data = map.elData[e];
  return (
    (data & PATH_EXIT_MARK) !== 0 ||
    ((data & PATH_ENTRANCE_MARK) !== 0 && (map.elFlags[e] & PathFlag.Queue) !== 0)
  );
}

/** Front edge direction of a ride entrance or exit tile `e`, or -1 for any other path piece. */
export function boardingFront(map: TileMap, e: number): number {
  const data = map.elData[e];
  if (!isBoardingGate(map, e) || !(data & PATH_FRONT_KNOWN)) return -1;
  return (data & PATH_FRONT_DIR) >> PATH_FRONT_SHIFT;
}

/** False when `e` is a ride entrance or exit whose front edge is not `dir`: it joins nothing on its sides or back. */
export function boardingAllows(map: TileMap, e: number, dir: number): boolean {
  const front = boardingFront(map, e);
  return front < 0 || front === dir;
}

export function isPathElementBroken(map: TileMap, element: number): boolean {
  return element >= 0 && (map.elData[element] & PATH_ADDITION_BROKEN) !== 0;
}

export function markPathElementBroken(map: TileMap, element: number): void {
  if (element < 0) return;
  map.elData[element] |= PATH_ADDITION_BROKEN;
  map.revision++;
}

export function repairPathElement(map: TileMap, element: number): void {
  if (element < 0 || !isPathElementBroken(map, element)) return;
  map.elData[element] &= PATH_KEPT_BITS | PATH_PAYLOAD_ADDITIONS;
  map.revision++;
}
export const SLOPE_DIR_SHIFT = 10;

const META_FREE = 0;
const META_HIGH = 1;
const META_COUNT = 2;

/**
 * Tile-element-stack map.
 *
 * Terrain is a (width+1) x (height+1) grid of corner heights, so neighbouring tiles share
 * corners by construction. `heights` (lowest corner) and `slope` (bit `c` set when corner `c`
 * is one level above that, corners ordered (x,y), (x+1,y), (x+1,y+1), (x,y+1)) are derived per
 * tile by `refreshTile`. Everything above the ground (paths, track, scenery, ...) is an element
 * in a pooled, per-tile linked list sorted by base height. Pool capacity is fixed.
 */
/** Path elements stacked in one tile that the pathfinder tells apart: ground path, bridge, bridge over a bridge. */
export const WALK_LAYERS = 3;

export class TileMap {
  readonly vertexHeights: Uint8Array;
  readonly heights: Uint8Array;
  readonly slope: Uint8Array;
  /** Land type chosen by the player or generator. */
  readonly terrain: Uint8Array;
  /** Derived draw class of the top face (`Surface`). */
  readonly surface: Uint8Array;
  /** Water surface level; water covers the tile where it exceeds `heights`. 0 = none. */
  readonly waterLevel: Uint8Array;
  /** `OWNED | RIGHTS_OWNED | SALE_LAND | SALE_RIGHTS`. */
  readonly ownership: Uint8Array;
  /** Per-tile bitfield; bit meanings are owned by the module that sets them (see map/docs.md). */
  readonly flags: Uint8Array;

  readonly tileHead: Int32Array;
  readonly elType: Uint8Array;
  readonly elBase: Uint8Array;
  /** Exclusive top level of the element's occupied volume. */
  readonly elClear: Uint8Array;
  readonly elFlags: Uint16Array;
  /** Type-specific payload (e.g. owning ride id). */
  readonly elData: Int32Array;
  readonly elNext: Int32Array;
  /** Selected paving style per element; non-path elements keep zero. */
  readonly pathStyle: Uint8Array;
  private readonly meta: Int32Array;
  /** Nonempty sign text, keyed by the owning scenery element's pool slot. */
  readonly scenerySignText = new Map<number, string>();

  /** Bumped by every change a renderer could see; not part of saved state. */
  revision = 0;
  /** Bumped whenever a path element or its edges change; lets the pathfinder drop caches. */
  pathVersion = 0;
  /** Bumped when physical edge walls or their passability change. */
  wallVersion = 0;
  private exhibitDirtyTiles?: Set<number>;
  private exhibitTerrain?: Uint32Array;
  /** Per-tile walkable exits: path edges minus anything touching a queue tile; rebuilt lazily. */
  private readonly walkEdges: Uint8Array;
  /** Per walk node and direction, the node a step leads to (-1 where the node has no such exit). */
  private readonly walkSteps: Int32Array;
  private walkEdgesVersion = -1;

  readonly elementCapacity: number;

  constructor(
    readonly width: number,
    readonly height: number,
    elementCapacity = Math.max(64, width * height * 2),
  ) {
    const tiles = width * height;
    this.vertexHeights = new Uint8Array((width + 1) * (height + 1));
    this.heights = new Uint8Array(tiles);
    this.slope = new Uint8Array(tiles);
    this.terrain = new Uint8Array(tiles);
    this.surface = new Uint8Array(tiles);
    this.waterLevel = new Uint8Array(tiles);
    this.ownership = new Uint8Array(tiles);
    this.flags = new Uint8Array(tiles);
    this.tileHead = new Int32Array(tiles).fill(-1);
    this.elementCapacity = elementCapacity;
    this.elType = new Uint8Array(elementCapacity);
    this.elBase = new Uint8Array(elementCapacity);
    this.elClear = new Uint8Array(elementCapacity);
    this.elFlags = new Uint16Array(elementCapacity);
    this.elData = new Int32Array(elementCapacity);
    this.elNext = new Int32Array(elementCapacity);
    this.pathStyle = new Uint8Array(elementCapacity);
    this.walkEdges = new Uint8Array(tiles * WALK_LAYERS);
    this.walkSteps = new Int32Array(tiles * WALK_LAYERS * 4).fill(-1);
    this.meta = Int32Array.of(-1, 0, 0);
  }

  /** Every array that makes up saved/hashed state. */
  arrays(): ArrayBufferView[] {
    return [
      this.vertexHeights,
      this.heights,
      this.slope,
      this.terrain,
      this.surface,
      this.waterLevel,
      this.ownership,
      this.flags,
      this.tileHead,
      this.elType,
      this.elBase,
      this.elClear,
      this.elFlags,
      this.elData,
      this.elNext,
      this.meta,
      this.pathStyle,
    ];
  }

  index(x: number, y: number): number {
    return y * this.width + x;
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  /** Tile index of the neighbour in `dir`, or -1 off the map. */
  neighbor(i: number, dir: number): number {
    const x = (i % this.width) + DIR_DX[dir];
    const y = ((i / this.width) | 0) + DIR_DY[dir];
    return x < 0 || y < 0 || x >= this.width || y >= this.height ? -1 : y * this.width + x;
  }

  vertexIndex(vx: number, vy: number): number {
    return vy * (this.width + 1) + vx;
  }

  /** Height level of one of a tile's four corners (authoritative from per-tile heights and slope). */
  cornerHeight(x: number, y: number, corner: number): number {
    const i = y * this.width + x;
    return this.heights[i] + ((this.slope[i] >> corner) & 1);
  }

  private tileCornerKey(tile: number): number {
    const base = this.heights[tile];
    const mask = this.slope[tile];
    return (
      ((base + (mask & 1)) |
        ((base + ((mask >> 1) & 1)) << 8) |
        ((base + ((mask >> 2) & 1)) << 16) |
        ((base + ((mask >> 3) & 1)) << 24)) >>>
      0
    );
  }

  /** Sets every vertex to `level` and resets derived data; for fresh maps and tests. */
  fillFlat(level: number): void {
    this.vertexHeights.fill(level);
    this.heights.fill(level);
    this.slope.fill(0);
    for (let i = 0; i < this.heights.length; i++) this.refreshTileSurface(i);
  }

  /** Collect topology changes after the exhibit index has been initialized. */
  trackExhibitChanges(): Set<number> {
    this.exhibitDirtyTiles = new Set<number>();
    this.exhibitTerrain = new Uint32Array(this.heights.length);
    for (let tile = 0; tile < this.heights.length; tile++) {
      this.exhibitTerrain[tile] = this.tileCornerKey(tile);
    }
    return this.exhibitDirtyTiles;
  }

  /** Updates derived surface and exhibit topology without overwriting per-tile heights or slope. */
  refreshTileSurface(i: number): void {
    if (this.exhibitTerrain) {
      const corners = this.tileCornerKey(i);
      if (this.exhibitTerrain[i] !== corners) {
        this.exhibitTerrain[i] = corners;
        this.exhibitDirtyTiles?.add(i);
      }
    }
    this.surface[i] = this.deriveSurface(i);
    this.revision++;
  }

  /** Directly sets a tile's per-tile base height and corner slope mask (supporting sheer cliffs). */
  setTileElevation(i: number, base: number, slopeMask: number): void {
    this.heights[i] = base;
    this.slope[i] = slopeMask & 0b1111;
    this.refreshTileSurface(i);
  }

  /** Recomputes `heights`, `slope` and `surface` of a tile from its shared vertices and elements. */
  refreshTile(i: number): void {
    const w1 = this.width + 1;
    const v = this.vertexHeights;
    const o = ((i / this.width) | 0) * w1 + (i % this.width);
    const c0 = v[o];
    const c1 = v[o + 1];
    const c2 = v[o + 1 + w1];
    const c3 = v[o + w1];
    let base = c0;
    if (c1 < base) base = c1;
    if (c2 < base) base = c2;
    if (c3 < base) base = c3;
    this.heights[i] = base;
    this.slope[i] =
      (c0 > base ? 1 : 0) | (c1 > base ? 2 : 0) | (c2 > base ? 4 : 0) | (c3 > base ? 8 : 0);
    this.refreshTileSurface(i);
  }

  private deriveSurface(i: number): number {
    const base = this.heights[i];
    for (let e = this.tileHead[i]; e >= 0; e = this.elNext[e]) {
      if (this.elType[e] === ElementType.Path && this.elBase[e] === base) {
        return this.elFlags[e] & PathFlag.Queue ? Surface.Queue : Surface.Path;
      }
    }
    return this.waterLevel[i] > base ? Surface.Water : terrainMaterial(this.terrain[i]!).id;
  }

  // ---- element stacks ----

  get elementCount(): number {
    return this.meta[META_COUNT];
  }

  firstElement(i: number): number {
    return this.tileHead[i];
  }

  nextElement(e: number): number {
    return this.elNext[e];
  }

  /** Inserts an element into a tile's stack (after equal bases). Returns -1 if the pool is full. */
  addElement(
    i: number,
    type: ElementType,
    base: number,
    clear: number,
    flags: number,
    data: number,
  ): number {
    const meta = this.meta;
    let e: number;
    if (meta[META_FREE] >= 0) {
      e = meta[META_FREE];
      meta[META_FREE] = this.elNext[e];
    } else if (meta[META_HIGH] < this.elementCapacity) {
      e = meta[META_HIGH]++;
    } else {
      return -1;
    }
    this.elType[e] = type;
    this.elBase[e] = base;
    this.elClear[e] = clear;
    this.elFlags[e] = flags;
    this.elData[e] = data;
    this.pathStyle[e] = PathStyle.Tarmac;
    let prev = -1;
    let cur = this.tileHead[i];
    while (cur >= 0 && this.elBase[cur] <= base) {
      prev = cur;
      cur = this.elNext[cur];
    }
    this.elNext[e] = cur;
    if (prev < 0) this.tileHead[i] = e;
    else this.elNext[prev] = e;
    meta[META_COUNT]++;
    this.elementTopologyChanged(i, type, data);
    this.refreshTileSurface(i);
    return e;
  }

  removeElement(i: number, e: number): void {
    let prev = -1;
    let cur = this.tileHead[i];
    while (cur >= 0 && cur !== e) {
      prev = cur;
      cur = this.elNext[cur];
    }
    if (cur < 0) return;
    if (prev < 0) this.tileHead[i] = this.elNext[e];
    else this.elNext[prev] = this.elNext[e];
    this.elementTopologyChanged(i, this.elType[e], this.elData[e]);
    this.scenerySignText.delete(e);
    this.elType[e] = 0;
    this.elNext[e] = this.meta[META_FREE];
    this.meta[META_FREE] = e;
    this.meta[META_COUNT]--;
    this.refreshTileSurface(i);
  }

  private elementTopologyChanged(tile: number, type: number, data: number): void {
    const wall = isWallElement(type, data);
    if (wall) this.wallVersion++;
    if (wall || type === ElementType.Path) this.pathVersion++;
    if (
      wall ||
      type === ElementType.Path ||
      type === ElementType.Track ||
      type === ElementType.Entrance
    )
      this.exhibitDirtyTiles?.add(tile);
  }

  /** Change a wall payload and invalidate crossings when its blocking state changes. */
  setBarrierData(tile: number, element: number, data: number): void {
    if (this.elType[element] !== ElementType.Wall || this.elData[element] === data) return;
    if (wallBlocksCrossing(this.elData[element]) !== wallBlocksCrossing(data))
      this.elementTopologyChanged(tile, ElementType.Wall, data);
    this.elData[element] = data;
    this.revision++;
  }

  // ---- path queries (allocation-free) ----

  /** Path element with base level `z` in the tile (any path, lowest first, when `z < 0`), else -1. */
  pathElement(i: number, z: number): number {
    for (let e = this.tileHead[i]; e >= 0; e = this.elNext[e]) {
      if (this.elType[e] === ElementType.Path && (z < 0 || this.elBase[e] === z)) return e;
    }
    return -1;
  }

  /** True when the tile has at least one path element. */
  isWalkable(i: number): boolean {
    return this.pathElement(i, -1) >= 0;
  }

  isQueue(i: number): boolean {
    const e = this.pathElement(i, -1);
    return e >= 0 && (this.elFlags[e] & PathFlag.Queue) !== 0;
  }

  /** Edge mask (bit `1 << dir`) of one path element: joined paths plus forced connections. */
  pathEdgesOf(e: number): number {
    const f = this.elFlags[e];
    return (f & PathFlag.Edges) | ((f & PathFlag.Forced) >> 4);
  }

  /** Edge mask of the tile's lowest path element; 0 when there is no path. */
  pathEdges(i: number): number {
    const e = this.pathElement(i, -1);
    return e < 0 ? 0 : this.pathEdgesOf(e);
  }

  /** Walk nodes the pathfinder sees: every tile on each of its `WALK_LAYERS` layers. */
  get nodeCount(): number {
    return this.width * this.height * WALK_LAYERS;
  }

  /**
   * `PathGraph` view for the pathfinder: the node's walkable exits. A node is a path element,
   * numbered `layer * tiles + tile` where `layer` is the element's rank among the tile's paths from
   * the lowest, so a bridge is a separate node from the path under it. Queue tiles are not part of
   * the general walking network, so they expose no exits and no ordinary tile exposes one toward them.
   */
  edgeMask(node: number): number {
    if (this.walkEdgesVersion !== this.pathVersion) this.rebuildWalkEdges();
    return this.walkEdges[node];
  }

  /** The node one step from `node` in direction `dir`; only meaningful where `edgeMask` has that exit. */
  step(node: number, dir: number): number {
    if (this.walkEdgesVersion !== this.pathVersion) this.rebuildWalkEdges();
    return this.walkSteps[node * 4 + dir];
  }

  /** The walk node of the path element in `tile` whose surface is nearest `z` (Z units); the tile itself when it has none. */
  walkNode(tile: number, z: number): number {
    let best = tile;
    let bestGap = Infinity;
    let rank = 0;
    const xu = ((tile % this.width) << 8) + 128;
    const yu = (((tile / this.width) | 0) << 8) + 128;
    for (let e = this.tileHead[tile]; e >= 0 && rank < WALK_LAYERS; e = this.elNext[e]) {
      if (this.elType[e] !== ElementType.Path) continue;
      const gap = Math.abs(this.pathHeightAt(e, xu, yu) - z);
      if (gap < bestGap) {
        bestGap = gap;
        best = rank * this.width * this.height + tile;
      }
      rank++;
    }
    return best;
  }

  /** Walking-surface height at a position for a walker whose last height was `z`: the nearest path surface in the tile. */
  heightNear(xu: number, yu: number, z: number): number {
    const maxX = (this.width << 8) - 1;
    const maxY = (this.height << 8) - 1;
    const px = xu < 0 ? 0 : xu > maxX ? maxX : xu;
    const py = yu < 0 ? 0 : yu > maxY ? maxY : yu;
    const tile = (py >> 8) * this.width + (px >> 8);
    let best = -1;
    let bestGap = Infinity;
    for (let e = this.tileHead[tile]; e >= 0; e = this.elNext[e]) {
      if (this.elType[e] !== ElementType.Path) continue;
      const h = this.pathHeightAt(e, px, py);
      const gap = Math.abs(h - z);
      if (gap < bestGap) {
        bestGap = gap;
        best = h;
      }
    }
    return best < 0 ? this.terrainHeightAt(px, py) : best;
  }

  /** Height level of path element `e` along edge `dir`, or -1 when that side cannot connect. */
  pathEdgeHeight(e: number, dir: number): number {
    return pathEdgeLevel(this.elBase[e], this.elFlags[e], dir);
  }

  /** Path element of the neighbour of tile `i` toward `dir` whose height meets element `e`'s edge there, or -1. */
  adjoiningPath(i: number, e: number, dir: number): number {
    const h = this.pathEdgeHeight(e, dir);
    const n = h < 0 ? -1 : this.neighbor(i, dir);
    if (n < 0) return -1;
    const back = (dir + 2) & 3;
    for (let f = this.tileHead[n]; f >= 0; f = this.elNext[f]) {
      if (this.elType[f] === ElementType.Path && this.pathEdgeHeight(f, back) === h) return f;
    }
    return -1;
  }

  private rankOf(tile: number, element: number): number {
    let rank = 0;
    for (let e = this.tileHead[tile]; e >= 0 && e !== element; e = this.elNext[e])
      if (this.elType[e] === ElementType.Path) rank++;
    return rank;
  }

  private rebuildWalkEdges(): void {
    const tiles = this.width * this.height;
    const walk = this.walkEdges;
    const steps = this.walkSteps;
    walk.fill(0);
    steps.fill(-1);
    for (let i = 0; i < tiles; i++) {
      let rank = 0;
      for (let e = this.tileHead[i]; e >= 0 && rank < WALK_LAYERS; e = this.elNext[e]) {
        if (this.elType[e] !== ElementType.Path) continue;
        const node = rank * tiles + i;
        rank++;
        if (this.elFlags[e] & PathFlag.Queue) continue;
        let mask = this.pathEdgesOf(e);
        for (let d = 0; d < 4; d++) {
          if (!(mask & (1 << d))) continue;
          const n = this.neighbor(i, d);
          const joined = n < 0 ? -1 : this.adjoiningPath(i, e, d);
          const toQueue =
            joined >= 0 ? (this.elFlags[joined] & PathFlag.Queue) !== 0 : n >= 0 && this.isQueue(n);
          const toBoarding = joined >= 0 && isBoardingGate(this, joined);
          if (
            n < 0 ||
            toQueue ||
            toBoarding ||
            this.wallAcrossEdge(i, d, this.pathEdgeHeight(e, d), true)
          ) {
            mask &= ~(1 << d);
            continue;
          }
          const layer = joined >= 0 ? this.rankOf(n, joined) : 0;
          steps[node * 4 + d] = layer < WALK_LAYERS ? layer * tiles + n : n;
        }
        walk[node] = mask;
      }
    }
    this.walkEdgesVersion = this.pathVersion;
  }

  /** Whether either tile has a wall across this crossing at the path's edge level. */
  wallAcrossEdge(
    tile: number,
    direction: number,
    level: number,
    allowWalkThrough = false,
  ): boolean {
    const neighbor = this.neighbor(tile, direction);
    return (
      this.wallOnEdge(tile, direction, level, level + 1, true, allowWalkThrough) ||
      (neighbor >= 0 &&
        this.wallOnEdge(neighbor, direction ^ 2, level, level + 1, true, allowWalkThrough))
    );
  }

  /** Whether a wall intersects [base, clear) on the given edge of this tile. */
  wallOnEdge(
    tile: number,
    edge: number,
    base: number,
    clear = base + 1,
    blockingOnly = false,
    allowWalkThrough = false,
  ): boolean {
    for (let e = this.tileHead[tile]; e >= 0; e = this.elNext[e]) {
      if (
        isWallElement(this.elType[e], this.elData[e]) &&
        (!blockingOnly ||
          this.elType[e] !== ElementType.Wall ||
          (allowWalkThrough
            ? wallBlocksPedestrian(this.elData[e])
            : wallBlocksCrossing(this.elData[e]))) &&
        (this.elFlags[e] & 3) === edge &&
        this.elBase[e] < clear &&
        base < this.elClear[e]
      )
        return true;
    }
    return false;
  }

  /** Marks edges of a path element as connected to something that is not a path. */
  setForcedEdges(e: number, mask: number): void {
    this.elFlags[e] = (this.elFlags[e] & ~PathFlag.Forced) | ((mask & 0xf) << 4);
    this.pathVersion++;
    this.revision++;
  }

  /** Slope direction of a sloped path element, or -1 when flat. */
  pathSlopeDir(e: number): number {
    const f = this.elFlags[e];
    return f & PathFlag.Sloped ? (f & PathFlag.SlopeDir) >> SLOPE_DIR_SHIFT : -1;
  }

  // ---- height queries ----

  /** Ground height in Z units at a fixed-point position (clamped to the map). */
  terrainHeightAt(xu: number, yu: number): number {
    const maxX = (this.width << 8) - 1;
    const maxY = (this.height << 8) - 1;
    const px = xu < 0 ? 0 : xu > maxX ? maxX : xu;
    const py = yu < 0 ? 0 : yu > maxY ? maxY : yu;
    const fx = px & 255;
    const fy = py & 255;
    const tile = (py >> 8) * this.width + (px >> 8);
    const base = this.heights[tile];
    const mask = this.slope[tile];
    const c0 = base + (mask & 1);
    const c1 = base + ((mask >> 1) & 1);
    const c2 = base + ((mask >> 2) & 1);
    const c3 = base + ((mask >> 3) & 1);
    const top = c0 * (256 - fx) + c1 * fx;
    const bottom = c3 * (256 - fx) + c2 * fx;
    return ((top * (256 - fy) + bottom * fy) * Z_STEP) >> 16;
  }

  /** Z units of path element `e` at a fixed-point position inside its tile. */
  pathHeightAt(e: number, xu: number, yu: number): number {
    const base = this.elBase[e] * Z_STEP;
    switch (this.pathSlopeDir(e)) {
      case 0:
        return base + (((xu & 255) * Z_STEP) >> 8);
      case 1:
        return base + (((yu & 255) * Z_STEP) >> 8);
      case 2:
        return base + (((256 - (xu & 255)) * Z_STEP) >> 8);
      case 3:
        return base + (((256 - (yu & 255)) * Z_STEP) >> 8);
      default:
        return base;
    }
  }

  /** Walking-surface height in Z units: the tile's lowest path if any, else the ground. */
  heightAt(xu: number, yu: number): number {
    const maxX = (this.width << 8) - 1;
    const maxY = (this.height << 8) - 1;
    const px = xu < 0 ? 0 : xu > maxX ? maxX : xu;
    const py = yu < 0 ? 0 : yu > maxY ? maxY : yu;
    const e = this.pathElement((py >> 8) * this.width + (px >> 8), -1);
    return e < 0 ? this.terrainHeightAt(px, py) : this.pathHeightAt(e, px, py);
  }

  /** True when the tile's owner may build on it (land or construction rights). */
  /** An independent copy of the whole map, for previewing edits without changing this one. */
  clone(): TileMap {
    const copy = new TileMap(this.width, this.height, this.elementCapacity);
    type Copyable = { set(source: ArrayLike<number>): void };
    const arrays: Array<readonly [Copyable, ArrayLike<number>]> = [
      [copy.vertexHeights, this.vertexHeights],
      [copy.heights, this.heights],
      [copy.slope, this.slope],
      [copy.terrain, this.terrain],
      [copy.surface, this.surface],
      [copy.waterLevel, this.waterLevel],
      [copy.ownership, this.ownership],
      [copy.flags, this.flags],
      [copy.tileHead, this.tileHead],
      [copy.elType, this.elType],
      [copy.elBase, this.elBase],
      [copy.elClear, this.elClear],
      [copy.elFlags, this.elFlags],
      [copy.elData, this.elData],
      [copy.elNext, this.elNext],
      [copy.pathStyle, this.pathStyle],
      [copy.meta, this.meta],
    ];
    for (const [target, source] of arrays) target.set(source);
    for (const [element, text] of this.scenerySignText) copy.scenerySignText.set(element, text);
    copy.revision = this.revision;
    copy.pathVersion = this.pathVersion;
    copy.wallVersion = this.wallVersion;
    return copy;
  }

  canBuild(i: number): boolean {
    return (this.ownership[i] & (OWNED | RIGHTS_OWNED)) !== 0;
  }
}

export function isWallElement(type: number, data: number): boolean {
  return type === ElementType.Wall || (type === ElementType.SmallScenery && isWallScenery(data));
}

export function isPassThroughSceneryElement(type: number, data: number): boolean {
  return (
    (type === ElementType.SmallScenery || type === ElementType.LargeScenery) &&
    isPassThroughScenery(data)
  );
}
