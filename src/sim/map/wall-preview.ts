import type { World } from '../core/world';
import { previewZooWall } from '../zoo/barrier-actions';
import type { BarrierAction } from '../zoo/barrier-actions';
import { previewScenery } from './map-commands';
import type { ScenerySpot } from './map-commands';
import { worldOccupancies } from './occupancy';
import type { OccupancyVolume } from './occupancy';
import { SCENERY_BY_ID, SceneryResult, sceneryTileSupportLevel } from './scenery';

export type WallPlacement =
  | ({ type: 'placeScenery' } & ScenerySpot)
  | Extract<BarrierAction, { type: 'placeBarrier' | 'setGate' }>;

export interface WallPreview {
  x: number;
  y: number;
  edge: number;
  base: number;
  /** Same item encoding as the renderer's scenery rows. */
  item: number;
  valid: boolean;
}

/** Preview the distinct, same-facing edges in a drag in release order, without editing the park. */
export function previewWallRun(world: World, placements: readonly WallPlacement[]): WallPreview[] {
  const { map } = world;
  let cash = world.economy.cash;
  let freeElements = map.elementCapacity - map.elementCount;
  let existing: OccupancyVolume[] | undefined;
  const occupancy = () => (existing ??= worldOccupancies(world));
  const previews: WallPreview[] = [];
  for (const placement of placements) {
    const { x, y } = placement;
    if (!map.inBounds(x, y)) continue;
    if (placement.type === 'placeScenery') {
      const { item, rotation: edge, z } = placement;
      const definition = SCENERY_BY_ID[item];
      if (!definition?.edgeWall) continue;
      const tile = map.index(x, y);
      const base =
        z ?? sceneryTileSupportLevel(definition, map.heights[tile], map.slope[tile], edge);
      const valid =
        freeElements > 0 && previewScenery(world, placement, cash, occupancy) === SceneryResult.Ok;
      if (valid) {
        cash -= definition.priceCents;
        freeElements--;
      }
      previews.push({ x, y, edge, base, item, valid });
    } else {
      const preview = previewZooWall(world, placement, cash, occupancy);
      if (!preview) continue;
      const { cost, addsElement, valid: accepted, ...geometry } = preview;
      const valid = accepted && (!addsElement || freeElements > 0);
      if (valid) {
        cash -= cost;
        if (addsElement) freeElements--;
      }
      previews.push({ ...geometry, valid });
    }
  }
  return previews;
}
