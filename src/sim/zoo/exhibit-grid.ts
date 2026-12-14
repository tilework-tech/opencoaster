import { isSceneryAnchor, SCENERY_BY_ID } from '../map/scenery';
import { ElementType, type TileMap } from '../map/tile-map';
import type { PathGraph } from '../pathfinding/graph';
import { crossesCliff, EMPTY_EXHIBIT_INDEX } from './exhibits';
import type { ExhibitIndex } from './exhibits';
import type { HabitatRole } from './habitat';

const EXHIBIT_SEARCH_LIMIT = 96;
type SearchTarget = number | HabitatRole;

/** A bounded, allocation-free breadth-first search in one exhibit (zero means open terrain). */
export class ExhibitGrid implements PathGraph {
  private readonly frontier: Int32Array;
  private readonly firstSteps: Int32Array;
  private readonly visited: Uint8Array;
  private index: ExhibitIndex = EMPTY_EXHIBIT_INDEX;
  private exhibit = 0;
  private swims = false;
  private marineOnly = false;

  constructor(
    private readonly map: TileMap,
    visitLimit = EXHIBIT_SEARCH_LIMIT,
  ) {
    this.frontier = new Int32Array(visitLimit);
    this.firstSteps = new Int32Array(visitLimit);
    this.visited = new Uint8Array(map.width * map.height);
  }

  get width(): number {
    return this.map.width;
  }

  get height(): number {
    return this.map.height;
  }

  get pathVersion(): number {
    return this.map.pathVersion;
  }

  configure(index: ExhibitIndex, exhibit: number, swims: boolean, marineOnly = false): void {
    this.index = index;
    this.exhibit = exhibit;
    this.swims = swims;
    this.marineOnly = marineOnly;
  }

  step(tile: number, direction: number): number {
    return this.map.neighbor(tile, direction);
  }

  edgeMask(tile: number): number {
    let mask = 0;
    if (tile < 0 || tile >= this.visited.length || this.index.exhibitOf(tile) !== this.exhibit)
      return mask;
    for (let direction = 0; direction < 4; direction++) {
      const other = this.step(tile, direction);
      if (this.canCross(tile, direction, other)) mask |= 1 << direction;
    }
    return mask;
  }

  canStep(tile: number, direction: number, target: number): boolean {
    return this.step(tile, direction) === target && this.canCross(tile, direction, target);
  }

  wet(tile: number): boolean {
    return this.map.waterLevel[tile] > this.map.heights[tile];
  }

  hasResource(tile: number, role: HabitatRole): boolean {
    if (role === 'shelter' && (!this.exhibit || this.index.exhibitOf(tile) !== this.exhibit))
      return false;
    if (role === 'feeder' && this.index.foodAvailable) return this.index.foodAvailable(tile);
    if (role === 'enrichment' && !this.marineOnly && this.wet(tile)) return false;
    if (role === 'water') {
      if (this.wet(tile)) return true;
      for (let dir = 0; dir < 4; dir++) {
        const other = this.step(tile, dir);
        if (
          other >= 0 &&
          this.wet(other) &&
          this.index.exhibitOf(other) === this.exhibit &&
          this.edgeOpen(tile, dir, other)
        )
          return true;
      }
    }
    const { map } = this;
    for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
      if (
        (isSceneryAnchor(map.elType[e], map.elFlags[e]) ||
          (role === 'shelter' && map.elType[e] === ElementType.LargeScenery)) &&
        SCENERY_BY_ID[map.elData[e]]?.habitat === role
      )
        return true;
    }
    return false;
  }

  /** First step toward the target tile or nearest matching resource, -1 when out of reach. */
  nextStep(start: number, target: SearchTarget): number {
    if (
      start < 0 ||
      start >= this.visited.length ||
      this.index.exhibitOf(start) !== this.exhibit ||
      this.frontier.length === 0
    )
      return -1;
    let end = 1;
    let result = -1;
    this.frontier[0] = start;
    this.firstSteps[0] = start;
    this.visited[start] = 1;
    for (let head = 0; head < end; head++) {
      const tile = this.frontier[head];
      if (typeof target === 'number' ? tile === target : this.hasResource(tile, target)) {
        result = this.firstSteps[head];
        break;
      }
      for (let dir = 0; dir < 4 && end < this.frontier.length; dir++) {
        const next = this.step(tile, dir);
        if (next < 0 || this.visited[next] || !this.canCross(tile, dir, next)) continue;
        this.visited[next] = 1;
        this.frontier[end] = next;
        this.firstSteps[end++] = head === 0 ? next : this.firstSteps[head];
      }
    }
    for (let i = 0; i < end; i++) this.visited[this.frontier[i]] = 0;
    return result;
  }

  private canCross(tile: number, direction: number, other: number): boolean {
    if (other < 0 || this.index.exhibitOf(other) !== this.exhibit) return false;
    if (this.marineOnly) {
      if (!this.wet(other)) return false;
      if (this.map.waterLevel[tile] !== this.map.waterLevel[other]) return false;
      return !this.map.wallAcrossEdge(
        tile,
        direction,
        Math.max(this.map.heights[tile]!, this.map.heights[other]!),
      );
    }
    return (
      (this.swims || !this.wet(other)) &&
      Math.abs(this.map.heights[tile] - this.map.heights[other]) <= 1 &&
      this.edgeOpen(tile, direction, other)
    );
  }

  private edgeOpen(tile: number, dir: number, other: number): boolean {
    return (
      this.index.edgeOpen?.(tile, dir) ??
      (!crossesCliff(this.map, tile, other, dir) &&
        !this.map.wallAcrossEdge(
          tile,
          dir,
          Math.max(this.map.heights[tile], this.map.heights[other]),
        ))
    );
  }
}
