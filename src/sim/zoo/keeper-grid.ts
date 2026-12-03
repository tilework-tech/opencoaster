import type { World } from '../core/world';

/** Searches dry terrain bounded by an exhibit, allowing only walkable slopes and open edges. */
export class ExhibitGrid {
  private readonly seen: Uint32Array;
  private readonly first: Int32Array;
  private readonly queue: Int32Array;
  private stamp = 0;

  constructor(private readonly world: World) {
    const { map } = world;
    const size = map.width * map.height;
    this.seen = new Uint32Array(size);
    this.first = new Int32Array(size);
    this.queue = new Int32Array(Math.min(4096, size));
  }

  canStand(exhibit: number, tile: number): boolean {
    const { map } = this.world;
    return (
      tile >= 0 &&
      tile < this.seen.length &&
      this.world.exhibits.exhibitOf(tile) === exhibit &&
      map.waterLevel[tile] <= map.heights[tile]
    );
  }

  canStep(exhibit: number, from: number, to: number, direction: number): boolean {
    const { map } = this.world;
    return (
      this.canStand(exhibit, to) &&
      Math.abs(map.heights[from] - map.heights[to]) <= 1 &&
      (this.world.exhibits.edgeOpen?.(from, direction) ??
        !map.wallAcrossEdge(from, direction, Math.max(map.heights[from], map.heights[to])))
    );
  }

  canContinue(exhibit: number, from: number, to: number): boolean {
    if (from === to) return this.canStand(exhibit, to);
    const { map } = this.world;
    for (let d = 0; d < 4; d++) {
      if (map.neighbor(from, d) === to) return this.canStep(exhibit, from, to, d);
    }
    return false;
  }

  search(exhibit: number, from: number): void {
    this.stamp = (this.stamp + 1) >>> 0;
    if (this.stamp === 0) {
      this.seen.fill(0);
      this.stamp = 1;
    }
    if (!this.canStand(exhibit, from)) return;
    const { map } = this.world;
    this.queue[0] = from;
    this.seen[from] = this.stamp;
    this.first[from] = from;
    let count = 1;
    for (let index = 0; index < count && count < this.queue.length; index++) {
      const tile = this.queue[index];
      for (let d = 0; d < 4 && count < this.queue.length; d++) {
        const next = map.neighbor(tile, d);
        if (this.seen[next] === this.stamp || !this.canStep(exhibit, tile, next, d)) continue;
        this.seen[next] = this.stamp;
        this.first[next] = tile === from ? next : this.first[tile];
        this.queue[count++] = next;
      }
    }
  }

  firstStep(tile: number): number {
    return this.seen[tile] === this.stamp ? this.first[tile] : -1;
  }
}

const grids = new WeakMap<World, ExhibitGrid>();

export function keeperGrid(world: World): ExhibitGrid {
  let grid = grids.get(world);
  if (!grid) {
    grid = new ExhibitGrid(world);
    grids.set(world, grid);
  }
  return grid;
}
