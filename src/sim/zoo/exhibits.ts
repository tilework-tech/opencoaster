import { Z_STEP } from '../core/constants';
import type { World } from '../core/world';
import { rideAndEntranceOccupancies } from '../map/occupancy';
import { isRideOnlyScenery, isWallScenery } from '../map/scenery/catalog';
import { EDGE_CORNERS, ElementType, isBoardingGate, PathFlag } from '../map/tile-map';
import type { TileMap } from '../map/tile-map';
import { refreshRideQueueConnections } from '../rides/ride-commands';
import {
  barrierCondition,
  barrierContainmentStats,
  barrierDefinition,
  barrierIsGate,
  barrierIssue,
  FULL_BARRIER_CONDITION,
  isWalkThroughGateData,
  wallBlocksCrossing,
  withBarrierCondition,
} from './barriers';
import { collectHabitatComposition } from './habitat';
import { createViewingIndex } from './viewing';
import type { HabitatComposition } from './habitat';
import type { SpeciesDef } from './species';
import type { KeeperAccess } from './keeper-access';
import {
  consumeFeederFood,
  feederStock,
  reconcileExhibitWaste,
  recordExhibitWaste,
} from './keeper-state';
import { keeperAccessFor } from './map-keeper-access';

export interface BarrierLocation {
  readonly tile: number;
  readonly direction: number;
  readonly level: number;
}

export interface ExhibitBoundary {
  readonly strength: number;
  readonly height: number;
  readonly climbProof: boolean;
  /** Current condition from 0 (broken) to 255 (intact). */
  readonly condition: number;
  readonly barrierName?: string;
  readonly isGate?: boolean;
  readonly outsideTile: number;
  /** Map element location, which can be on either side of the crossing. */
  readonly edge: BarrierLocation;
  /** Damages or opens the edge and updates the derived index before returning. */
  breach(): void;
}

/** Derived from the map. IDs are positive; zero denotes an unenclosed tile. */
export interface ExhibitIndex {
  readonly keeperAccess?: KeeperAccess;
  /** Advances when derived membership changes independently of the tile map. */
  readonly revision?: number;
  exhibitOf(tile: number): number;
  /** Current habitat composition; the preview cache can refresh on a separate cadence. */
  composition(id: number): HabitatComposition | undefined;
  viewingTiles(id: number): readonly number[];
  /** Stable region tiles in map order. Commands can fall back to exhibitOf. */
  tiles?(id: number): readonly number[];
  /** Whether this directed edge is traversable, including applicable gates and walls. */
  edgeOpen?(tile: number, direction: number): boolean;
  /** Weakest effective edge for these barrier requirements, or no breachable edge. */
  weakestBarrier?(id: number, requirements: SpeciesDef['barrier']): ExhibitBoundary | undefined;
  /** When provided, both operations use the keeper's current feeder stock. */
  foodAvailable?(tile: number): boolean;
  takeFood?(tile: number): boolean;
  /** Whether a known exhibit has lost containment. */
  isOpen?(id: number): boolean;
  /** Whether the closed exhibit has an intact Walk-Through Gate on its perimeter. */
  isWalkThrough?(id: number): boolean;
}

/** Persistent player settings keyed by stable exhibit id. Geometry belongs to ExhibitIndex. */
export interface ExhibitMetadata {
  name?: string;
  donationTotal?: number;
  quarantined?: boolean;
  /** A tile inside the last known region, used to recover its stable id on load. */
  anchorTile?: number;
  /** Aquarium tank water clarity (0..100). */
  waterClarity?: number;
  /** Aquarium filtration unit maintenance condition (0..100). */
  filterMaintenance?: number;
}

export class ExhibitMetadataStore extends Map<number, ExhibitMetadata> {
  /** Monotonically increasing ID to allocate to a newly discovered region. */
  nextId = 1;
}

const NO_TILES: readonly number[] = Object.freeze([]);

export const EMPTY_EXHIBIT_INDEX: ExhibitIndex = {
  exhibitOf: () => 0,
  composition: () => undefined,
  viewingTiles: () => NO_TILES,
};

export const MIN_EXHIBIT_TILES = 4;
export const CLIFF_CONTAIN_LEVELS = 2;

interface Component {
  tiles: number[];
  enclosed: boolean;
  walkThrough: boolean;
}

interface Region {
  tiles: readonly number[];
  walkThrough: boolean;
  composition?: HabitatComposition;
  compositionRevision?: number;
  compositionIndexRevision?: number;
}

function edgeHeightSum(map: TileMap, tile: number, edge: number): number {
  const x = tile % map.width;
  const y = Math.floor(tile / map.width);
  const [a, b] = EDGE_CORNERS[edge];
  return map.cornerHeight(x, y, a) + map.cornerHeight(x, y, b);
}

/** True when a sheer vertical step or steep bank of >= CLIFF_CONTAIN_LEVELS separates the two tiles. */
export function crossesCliff(map: TileMap, tile: number, neighbor: number, edge: number): boolean {
  // (a) Vertical sheer discontinuity on the shared edge (tile's edge vs neighbor's matching edge).
  if (
    Math.abs(edgeHeightSum(map, tile, edge) - edgeHeightSum(map, neighbor, edge ^ 2)) >=
    CLIFF_CONTAIN_LEVELS * 2
  )
    return true;
  // (b) Steep continuous slope spanning both tiles.
  return (
    Math.abs(edgeHeightSum(map, tile, edge ^ 2) - edgeHeightSum(map, neighbor, edge)) >=
    CLIFF_CONTAIN_LEVELS * 2
  );
}

/** True when `fromTile` sits at least `CLIFF_CONTAIN_LEVELS` above `toTile` across their shared edge. */
export function sheerCliffDrop(
  map: TileMap,
  fromTile: number,
  toTile: number,
  edge: number,
): boolean {
  return (
    edgeHeightSum(map, fromTile, edge) - edgeHeightSum(map, toTile, edge ^ 2) >=
    CLIFF_CONTAIN_LEVELS * 2
  );
}

function opaqueRimWall(map: TileMap, tile: number, edge: number, level: number): boolean {
  for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
    if ((map.elFlags[e] & 3) !== edge || map.elBase[e] > level || map.elClear[e] <= level) continue;
    const type = map.elType[e];
    const data = map.elData[e];
    if (type === ElementType.Wall) {
      const def = barrierDefinition(data);
      if (!def) return true;
      if (!def.seeThrough && wallBlocksCrossing(data)) return true;
    } else if (type === ElementType.SmallScenery && isWallScenery(data)) {
      return true;
    }
  }
  return false;
}

function containingEdgeElement(map: TileMap, tile: number, edge: number): number {
  const x = tile % map.width;
  const y = Math.floor(tile / map.width);
  const corners = EDGE_CORNERS[edge];
  const a = map.cornerHeight(x, y, corners[0]);
  const b = map.cornerHeight(x, y, corners[1]);
  const low = Math.min(a, b);
  const high = Math.max(a, b);
  for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
    if ((map.elFlags[e] & 3) !== edge || map.elClear[e] <= high) continue;
    const type = map.elType[e];
    const data = map.elData[e];
    if (
      type === ElementType.Wall &&
      map.elBase[e] <= low &&
      barrierDefinition(data)?.guestOnly === false &&
      wallBlocksCrossing(data)
    )
      return e;
    if (
      type === ElementType.SmallScenery &&
      map.elBase[e] <= high &&
      isWallScenery(data) &&
      !isRideOnlyScenery(data)
    )
      return e;
  }
  return -1;
}

function tileGroundTop(map: TileMap, tile: number): number {
  return map.heights[tile]! + (map.slope[tile]! !== 0 ? 1 : 0);
}

/** Classifies low obstacles on a tile: hard obstacles disqualify any exhibit; regular footpaths are allowed in Walk-Through Exhibits. */
function tileLowPathKind(map: TileMap, tile: number): 'none' | 'regular-path' | 'hard-obstacle' {
  const overheadClearance = tileGroundTop(map, tile) + CLIFF_CONTAIN_LEVELS;
  let hasRegularPath = false;
  for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
    const type = map.elType[e]!;
    if (type === ElementType.Entrance) return 'hard-obstacle';
    if (type === ElementType.Track && map.elBase[e]! < overheadClearance) return 'hard-obstacle';
    if (type === ElementType.Path && map.elBase[e]! < overheadClearance) {
      if ((map.elFlags[e]! & PathFlag.Queue) !== 0 || isBoardingGate(map, e))
        return 'hard-obstacle';
      hasRegularPath = true;
    }
  }
  return hasRegularPath ? 'regular-path' : 'none';
}

class MapExhibits implements ExhibitIndex {
  revision = 0;
  private readonly componentAt: Int32Array;
  private readonly membership: Uint16Array;
  private readonly components = new Map<number, Component>();
  private readonly regions = new Map<number, Region>();
  private readonly dirty: Set<number>;
  private readonly viewer: ReturnType<typeof createViewingIndex>;
  private occupied = new Set<number>();
  private rideCount = -1;
  private trackCount = -1;
  private entranceX = -1;
  private entranceY = -1;

  constructor(private readonly world: World) {
    const { map } = world;
    this.componentAt = new Int32Array(map.heights.length);
    this.membership = new Uint16Array(map.heights.length);
    this.dirty = map.trackExhibitChanges();
    this.viewer = createViewingIndex(
      map,
      (tile) => this.exhibitOf(tile),
      (wall) => {
        const data = map.elData[wall];
        const def = barrierDefinition(data);
        return def?.seeThrough === true && !def.guestOnly && wallBlocksCrossing(data);
      },
      () => map.wallVersion,
      (outsideTile, insideTile, dir, level) =>
        sheerCliffDrop(map, outsideTile, insideTile, dir) &&
        !opaqueRimWall(map, outsideTile, dir, level),
      CLIFF_CONTAIN_LEVELS,
    );
    this.refresh(true);
  }

  exhibitOf(tile: number): number {
    return this.membership[tile] ?? 0;
  }

  foodAvailable(tile: number): boolean {
    return (
      feederStock(this.world, tile) > 0 &&
      keeperAccessFor(this.world)?.feederTiles(this.exhibitOf(tile)).includes(tile) === true
    );
  }

  takeFood(tile: number): boolean {
    if (consumeFeederFood(this.world, tile, 1) === 0) return false;
    recordExhibitWaste(this.world, tile, 1);
    return true;
  }

  tiles(id: number): readonly number[] {
    return this.regions.get(id)?.tiles ?? NO_TILES;
  }

  isOpen(id: number): boolean {
    return this.world.exhibitMetadata.get(id)?.anchorTile !== undefined && !this.regions.has(id);
  }

  isWalkThrough(id: number): boolean {
    return this.regions.get(id)?.walkThrough === true;
  }

  composition(id: number): HabitatComposition | undefined {
    const region = this.regions.get(id);
    if (!region) return undefined;
    const { map } = this.world;
    // A neighboring exhibit can gain or lose its claim on a shared shelter without a tile edit.
    if (
      region.compositionRevision !== map.revision ||
      region.compositionIndexRevision !== this.revision
    ) {
      region.composition = collectHabitatComposition(map, region.tiles, this.membership);
      region.compositionRevision = map.revision;
      region.compositionIndexRevision = this.revision;
    }
    return region.composition;
  }

  viewingTiles(id: number): readonly number[] {
    return this.regions.has(id) ? this.viewer.viewingTiles(id) : NO_TILES;
  }

  edgeOpen(tile: number, edge: number): boolean {
    const { map } = this.world;
    const neighbor = map.neighbor(tile, edge);
    if (neighbor < 0 || crossesCliff(map, tile, neighbor, edge)) return false;
    const x = tile % map.width;
    const y = Math.floor(tile / map.width);
    const [a, b] = EDGE_CORNERS[edge];
    const first = map.cornerHeight(x, y, a);
    const second = map.cornerHeight(x, y, b);
    const base = Math.min(first, second);
    const clear = Math.max(first, second) + 1;
    return (
      !map.wallOnEdge(tile, edge, base, clear, true) &&
      !map.wallOnEdge(neighbor, edge ^ 2, base, clear, true)
    );
  }

  weakestBarrier(id: number, requirements: SpeciesDef['barrier']): ExhibitBoundary | undefined {
    const { map } = this.world;
    let bestResistance = Infinity;
    let bestElement = -1;
    let bestTile = -1;
    let outsideTile = -1;
    for (const tile of this.tiles(id)) {
      for (let edge = 0; edge < 4; edge++) {
        const outside = map.neighbor(tile, edge);
        if (outside < 0 || this.exhibitOf(outside) === id || crossesCliff(map, tile, outside, edge))
          continue;
        const insideElement = containingEdgeElement(map, tile, edge);
        const outsideElement = containingEdgeElement(map, outside, edge ^ 2);
        // Choose an edge a single break can open. Legacy walls may still enclose the region.
        if (insideElement < 0 === outsideElement < 0) continue;
        const element = insideElement >= 0 ? insideElement : outsideElement;
        if (element < 0 || map.elType[element] !== ElementType.Wall) continue;
        const data = map.elData[element];
        const barrier = barrierContainmentStats(data, barrierDefinition(data)!);
        const condition = barrierCondition(data);
        if (!barrierIssue({ ...barrier, condition }, requirements)) continue;
        const tooShort = barrier.height < requirements.height;
        const climbable = requirements.climbProof && !barrier.climbProof;
        const resistance =
          tooShort || climbable
            ? -1
            : Math.floor((barrier.strength * condition) / FULL_BARRIER_CONDITION);
        if (resistance >= bestResistance) continue;
        bestResistance = resistance;
        bestElement = element;
        bestTile = insideElement >= 0 ? tile : outside;
        outsideTile = outside;
      }
    }
    if (bestElement < 0) return undefined;
    const data = map.elData[bestElement];
    const {
      name: barrierName,
      strength,
      height,
      climbProof,
    } = barrierContainmentStats(data, barrierDefinition(data)!);
    return {
      strength,
      height,
      climbProof,
      barrierName,
      isGate: barrierIsGate(data),
      outsideTile,
      condition: barrierCondition(data),
      edge: {
        tile: bestTile,
        direction: map.elFlags[bestElement] & 3,
        level: map.elBase[bestElement],
      },
      breach: () => {
        map.setBarrierData(bestTile, bestElement, withBarrierCondition(data, 0));
        this.refresh(false);
        refreshRideQueueConnections(this.world);
      },
    };
  }

  private updateOccupancy(geometryChanged: boolean): void {
    const { map, rides, track, park } = this.world;
    if (
      !geometryChanged &&
      this.dirty.size === 0 &&
      this.rideCount === rides.count &&
      this.trackCount === track.pieces.count &&
      this.entranceX === park.entranceX &&
      this.entranceY === park.entranceY
    )
      return;
    this.rideCount = rides.count;
    this.trackCount = track.pieces.count;
    this.entranceX = park.entranceX;
    this.entranceY = park.entranceY;
    const next = new Set<number>();
    for (const volume of rideAndEntranceOccupancies(this.world)) {
      if (!map.inBounds(volume.tileX, volume.tileY)) continue;
      const tile = map.index(volume.tileX, volume.tileY);
      if (
        (volume.kind === 'track' || volume.kind === 'station') &&
        volume.base >= (tileGroundTop(map, tile) + CLIFF_CONTAIN_LEVELS) * Z_STEP
      )
        continue;
      next.add(tile);
    }
    for (const tile of next) if (!this.occupied.has(tile)) this.dirty.add(tile);
    for (const tile of this.occupied) if (!next.has(tile)) this.dirty.add(tile);
    this.occupied = next;
  }

  private flood(seed: number): Component {
    const { map } = this.world;
    const id = seed + 1;
    const tiles = [seed];
    this.componentAt[seed] = id;
    let enclosed = true;
    let hasLowRegularPath = false;
    let nonPathTiles = 0;
    let hasWalkThroughGate = false;
    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i];
      const pathKind = tileLowPathKind(map, tile);
      if (this.occupied.has(tile) || pathKind === 'hard-obstacle') enclosed = false;
      if (pathKind === 'regular-path') hasLowRegularPath = true;
      else nonPathTiles++;
      for (let edge = 0; edge < 4; edge++) {
        const neighbor = map.neighbor(tile, edge);
        if (neighbor < 0) {
          enclosed = false;
          continue;
        }
        const insideEl = containingEdgeElement(map, tile, edge);
        const outsideEl = containingEdgeElement(map, neighbor, edge ^ 2);
        if (
          (insideEl >= 0 &&
            map.elType[insideEl] === ElementType.Wall &&
            isWalkThroughGateData(map.elData[insideEl]!)) ||
          (outsideEl >= 0 &&
            map.elType[outsideEl] === ElementType.Wall &&
            isWalkThroughGateData(map.elData[outsideEl]!))
        ) {
          hasWalkThroughGate = true;
        }
        if (
          this.componentAt[neighbor] !== 0 ||
          crossesCliff(map, tile, neighbor, edge) ||
          insideEl >= 0 ||
          outsideEl >= 0
        )
          continue;
        this.componentAt[neighbor] = id;
        tiles.push(neighbor);
      }
    }
    const pathValid = !hasLowRegularPath || (hasWalkThroughGate && nonPathTiles >= 1);
    const candidate: Component = {
      tiles,
      enclosed: enclosed && pathValid && tiles.length >= MIN_EXHIBIT_TILES,
      walkThrough: hasWalkThroughGate,
    };
    this.components.set(id, candidate);
    return candidate;
  }

  /** Revisit the old components touching a changed tile or either side of its edges. */
  refresh(initial: boolean, geometryChanged = false): void {
    this.updateOccupancy(geometryChanged);
    if (!initial && this.dirty.size === 0) return;
    const { map } = this.world;
    const oldRegions = new Map<number, Region>();
    const candidates: Array<{ tiles: number[]; walkThrough: boolean }> = [];
    const rebuilt: Component[] = [];
    const visit = (tile: number) => {
      if (this.componentAt[tile] !== 0) return;
      const component = this.flood(tile);
      rebuilt.push(component);
      if (component.enclosed)
        candidates.push({
          tiles: component.tiles.sort((a, b) => a - b),
          walkThrough: component.walkThrough,
        });
    };
    if (initial) {
      for (let tile = 0; tile < this.componentAt.length; tile++) visit(tile);
    } else {
      const affected = new Set<number>();
      for (const tile of this.dirty) {
        affected.add(this.componentAt[tile]);
        for (let edge = 0; edge < 4; edge++) {
          const neighbor = map.neighbor(tile, edge);
          if (neighbor >= 0) affected.add(this.componentAt[neighbor]);
        }
      }
      const cleared: number[][] = [];
      for (const componentId of affected) {
        const component = this.components.get(componentId)!;
        this.components.delete(componentId);
        cleared.push(component.tiles);
        for (const tile of component.tiles) {
          this.componentAt[tile] = 0;
          const previousId = this.membership[tile];
          const region = this.regions.get(previousId);
          if (region) {
            oldRegions.set(previousId, region);
            this.regions.delete(previousId);
          }
        }
      }
      for (const tiles of cleared) for (const tile of tiles) visit(tile);
    }
    this.assignRegions(candidates, rebuilt, oldRegions);
    reconcileExhibitWaste(this.world, this);
    this.revision++;
    this.viewer.invalidate();
    this.dirty.clear();
  }

  private assignRegions(
    candidates: Array<{ tiles: number[]; walkThrough: boolean }>,
    rebuilt: Component[],
    oldRegions: Map<number, Region>,
  ): void {
    const metadata = this.world.exhibitMetadata;
    candidates.sort((a, b) => a.tiles[0]! - b.tiles[0]!);
    const byAnchor = new Map<number, number[]>();
    for (const [id, info] of metadata) {
      const tile = info.anchorTile;
      if (tile === undefined) continue;
      const ids = byAnchor.get(tile);
      if (ids) ids.push(id);
      else byAnchor.set(tile, [id]);
    }
    const matches: { index: number; id: number; overlap: number }[] = [];
    for (const [index, { tiles }] of candidates.entries()) {
      const overlap = new Map<number, number>();
      for (const tile of tiles) {
        const id = this.membership[tile];
        if (id > 0) overlap.set(id, (overlap.get(id) ?? 0) + 1);
        for (const anchored of byAnchor.get(tile) ?? NO_TILES) {
          if (!oldRegions.has(anchored)) matches.push({ index, id: anchored, overlap: 0 });
        }
      }
      for (const [id, count] of overlap) matches.push({ index, id, overlap: count });
    }
    matches.sort((a, b) => b.overlap - a.overlap || a.id - b.id || a.index - b.index);
    const assigned = new Uint16Array(candidates.length);
    const claimed = new Set(this.regions.keys());
    for (const { index, id } of matches) {
      if (assigned[index] || claimed.has(id)) continue;
      assigned[index] = id;
      claimed.add(id);
    }

    for (const component of rebuilt) for (const tile of component.tiles) this.membership[tile] = 0;
    for (const [index, { tiles, walkThrough }] of candidates.entries()) {
      let id = assigned[index];
      if (id === 0) {
        if (metadata.nextId > 0xffff) continue;
        id = metadata.nextId++;
      }
      for (const tile of tiles) this.membership[tile] = id;
      const old = oldRegions.get(id);
      this.regions.set(
        id,
        old &&
          old.walkThrough === walkThrough &&
          tiles.length === old.tiles.length &&
          tiles.every((tile, offset) => tile === old.tiles[offset])
          ? old
          : { tiles, walkThrough },
      );
      const info = metadata.get(id) ?? {};
      if (info.anchorTile === undefined || !tiles.includes(info.anchorTile))
        info.anchorTile = tiles[0];
      metadata.set(id, info);
    }
    // A reclosed enclosure can reclaim its anchor. A merged-away ID cannot claim the winner on load.
    for (const [id, info] of metadata) {
      if (info.anchorTile === undefined || this.regions.has(id)) continue;
      if (this.membership[info.anchorTile] !== 0) delete info.anchorTile;
    }
  }
}

/** Reconcile persistent IDs at authoritative simulation boundaries, before any consumer runs. */
export function refreshExhibits(world: World, geometryChanged = false): void {
  if (!world.scenario.zoo?.enabled) return;
  if (world.exhibits instanceof MapExhibits) world.exhibits.refresh(false, geometryChanged);
  else if (world.exhibits === EMPTY_EXHIBIT_INDEX) world.exhibits = new MapExhibits(world);
}
