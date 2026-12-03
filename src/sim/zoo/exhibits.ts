import type { World } from '../core/world';
import { rideAndEntranceOccupancies } from '../map/occupancy';
import { isRideOnlyScenery, isWallScenery } from '../map/scenery/catalog';
import { EDGE_CORNERS, ElementType } from '../map/tile-map';
import type { TileMap } from '../map/tile-map';
import { barrierDefinition, wallBlocksCrossing } from './barriers';
import { collectHabitatComposition } from './habitat';
import { createViewingIndex } from './viewing';
import type { HabitatComposition } from './habitat';

/** Derived from the map. IDs are positive; zero denotes an unenclosed tile. */
export interface ExhibitIndex {
  exhibitOf(tile: number): number;
  composition(id: number): HabitatComposition | undefined;
  viewingTiles(id: number): readonly number[];
  /** Region tile indices in row-major order. */
  tiles?(id: number): readonly number[];
  /** Whether a known exhibit has lost containment. */
  isOpen?(id: number): boolean;
}

/** Persistent player settings keyed by stable exhibit id. Geometry belongs to ExhibitIndex. */
export interface ExhibitMetadata {
  name?: string;
  donationTotal?: number;
  quarantined?: boolean;
  /** A tile inside the last known region, used to recover its stable id on load. */
  anchorTile?: number;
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
}

interface Region {
  tiles: readonly number[];
  composition?: HabitatComposition;
  compositionRevision?: number;
}

function edgeHeightSum(map: TileMap, tile: number, edge: number): number {
  const x = tile % map.width;
  const y = Math.floor(tile / map.width);
  const [a, b] = EDGE_CORNERS[edge];
  return map.cornerHeight(x, y, a) + map.cornerHeight(x, y, b);
}

function crossesCliff(map: TileMap, tile: number, neighbor: number, edge: number): boolean {
  // The shared corners have equal heights. Measure the grade across both tiles.
  return (
    Math.abs(edgeHeightSum(map, tile, edge ^ 2) - edgeHeightSum(map, neighbor, edge)) >=
    CLIFF_CONTAIN_LEVELS * 2
  );
}

function containsOnEdge(map: TileMap, tile: number, edge: number): boolean {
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
      return true;
    if (
      type === ElementType.SmallScenery &&
      map.elBase[e] <= high &&
      isWallScenery(data) &&
      !isRideOnlyScenery(data)
    )
      return true;
  }
  return false;
}

class MapExhibits implements ExhibitIndex {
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
    );
    this.refresh(true);
  }

  exhibitOf(tile: number): number {
    return this.membership[tile] ?? 0;
  }

  tiles(id: number): readonly number[] {
    return this.regions.get(id)?.tiles ?? NO_TILES;
  }

  isOpen(id: number): boolean {
    return this.world.exhibitMetadata.get(id)?.anchorTile !== undefined && !this.regions.has(id);
  }

  composition(id: number): HabitatComposition | undefined {
    const region = this.regions.get(id);
    if (!region) return undefined;
    const { map } = this.world;
    if (region.compositionRevision !== map.revision) {
      region.composition = collectHabitatComposition(map, region.tiles);
      region.compositionRevision = map.revision;
    }
    return region.composition;
  }

  viewingTiles(id: number): readonly number[] {
    return this.regions.has(id) ? this.viewer.viewingTiles(id) : NO_TILES;
  }

  private updateOccupancy(geometryChanged: boolean): void {
    const { map, rides, track, park } = this.world;
    if (
      !geometryChanged &&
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
      if (map.inBounds(volume.tileX, volume.tileY)) next.add(map.index(volume.tileX, volume.tileY));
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
    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i];
      if (this.occupied.has(tile) || map.isWalkable(tile)) enclosed = false;
      if (enclosed) {
        for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
          if (map.elType[e] === ElementType.Track || map.elType[e] === ElementType.Entrance) {
            enclosed = false;
            break;
          }
        }
      }
      for (let edge = 0; edge < 4; edge++) {
        const neighbor = map.neighbor(tile, edge);
        if (neighbor < 0) {
          enclosed = false;
          continue;
        }
        if (
          this.componentAt[neighbor] !== 0 ||
          crossesCliff(map, tile, neighbor, edge) ||
          containsOnEdge(map, tile, edge) ||
          containsOnEdge(map, neighbor, edge ^ 2)
        )
          continue;
        this.componentAt[neighbor] = id;
        tiles.push(neighbor);
      }
    }
    const candidate = { tiles, enclosed: enclosed && tiles.length >= MIN_EXHIBIT_TILES };
    this.components.set(id, candidate);
    return candidate;
  }

  /** Revisit the old components touching a changed tile or either side of its edges. */
  refresh(initial: boolean, geometryChanged = false): void {
    this.updateOccupancy(geometryChanged);
    if (!initial && this.dirty.size === 0) return;
    const { map } = this.world;
    const oldRegions = new Map<number, Region>();
    const candidates: number[][] = [];
    const rebuilt: Component[] = [];
    const visit = (tile: number) => {
      if (this.componentAt[tile] !== 0) return;
      const component = this.flood(tile);
      rebuilt.push(component);
      if (component.enclosed) candidates.push(component.tiles.sort((a, b) => a - b));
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
    this.viewer.invalidate();
    this.dirty.clear();
  }

  private assignRegions(
    candidates: number[][],
    rebuilt: Component[],
    oldRegions: Map<number, Region>,
  ): void {
    const metadata = this.world.exhibitMetadata;
    candidates.sort((a, b) => a[0] - b[0]);
    const byAnchor = new Map<number, number[]>();
    for (const [id, info] of metadata) {
      const tile = info.anchorTile;
      if (tile === undefined) continue;
      const ids = byAnchor.get(tile);
      if (ids) ids.push(id);
      else byAnchor.set(tile, [id]);
    }
    const matches: { index: number; id: number; overlap: number }[] = [];
    for (const [index, tiles] of candidates.entries()) {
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
    for (const [index, tiles] of candidates.entries()) {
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
          tiles.length === old.tiles.length &&
          tiles.every((tile, offset) => tile === old.tiles[offset])
          ? old
          : { tiles },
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
