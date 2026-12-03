import { TILE_UNITS } from '../sim/core/constants';
import type { World } from '../sim/core/world';
import type { SnapshotLayer } from './snapshot';

/** A display-only litter-layer variant. It is never stored as guest litter. */
const EXHIBIT_WASTE_VARIANT = 4;
const STRIDE = 4;

export function appendWasteDecals(world: World, layer: SnapshotLayer): void {
  const exhibits = Array.from(world.keepers.waste).sort(([a], [b]) => a - b);
  for (const [exhibit, piles] of exhibits) {
    for (const { tile } of piles) {
      if (world.exhibits.exhibitOf(tile) !== exhibit) continue;
      const index = layer.count * STRIDE;
      if (index >= layer.data.length) return;
      const x = (tile % world.map.width) * TILE_UNITS + TILE_UNITS / 2;
      const y = Math.floor(tile / world.map.width) * TILE_UNITS + TILE_UNITS / 2;
      layer.data[index] = x;
      layer.data[index + 1] = y;
      layer.data[index + 2] = world.map.heightAt(x, y);
      layer.data[index + 3] = EXHIBIT_WASTE_VARIANT;
      layer.count++;
    }
  }
}

/** Decals are appended after the path litter rows. */
export function visiblePathLitterCount(layer: SnapshotLayer): number {
  let count = layer.count;
  while (count > 0 && layer.data[count * STRIDE - 1] === EXHIBIT_WASTE_VARIANT) count--;
  return count;
}
