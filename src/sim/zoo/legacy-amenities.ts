import type { World } from '../core/world';
import { LedgerCategory, post } from '../economy/ledger';
import {
  INFO_SIGN_PRICE_CENTS,
  DONATION_BOX_PRICE_CENTS,
  PathAddition,
  pathAcceptsAddition,
  writePathAddition,
} from '../map/paths';
import { SceneryItem } from '../map/scenery/definitions';
import { ElementType, hasPathAddition } from '../map/tile-map';
import { refreshExhibits } from './exhibits';

/** The path addition that replaces a standalone zoo amenity scenery item, or None. */
export function legacyAmenityAddition(item: number): PathAddition {
  return item === SceneryItem.DonationBox
    ? PathAddition.DonationBox
    : item === SceneryItem.ExhibitInfoSign
      ? PathAddition.InfoSign
      : PathAddition.None;
}

/** Exhibit a standalone box on `tile` used to credit: the nearest within one tile, edges first. */
function formerExhibit(world: World, tile: number): number {
  const { map, exhibits } = world;
  const x = tile % map.width;
  const y = Math.floor(tile / map.width);
  let best = 0;
  let distance = 3;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (!map.inBounds(x + dx, y + dy)) continue;
      const id = exhibits.exhibitOf(map.index(x + dx, y + dy));
      const gap = Math.abs(dx) + Math.abs(dy);
      if (id && (gap < distance || (gap === distance && id < best))) {
        best = id;
        distance = gap;
      }
    }
  }
  return best;
}

/** Whether `tile` is a viewing tile of any exhibit on or beside it, or of `exhibit` when given. */
function isViewingTile(world: World, tile: number, exhibit = 0): boolean {
  const { map, exhibits } = world;
  const check = (id: number) => id > 0 && exhibits.viewingTiles(id).includes(tile);
  if (exhibit > 0) return check(exhibit);
  if (check(exhibits.exhibitOf(tile))) return true;
  for (let dir = 0; dir < 4; dir++) {
    const n = map.neighbor(tile, dir);
    if (n >= 0 && check(exhibits.exhibitOf(n))) return true;
  }
  return false;
}

/**
 * Picks the path element beside `tile` that should carry a zoo amenity that used to stand on
 * `tile` at level `level`. Candidates are ordinary footpaths in the four neighbouring tiles with
 * no addition yet, preferring the path meeting `level` on the shared edge. The best candidate is a
 * viewing tile of the exhibit the old box served, then any viewing tile, then any footpath; ties
 * go to the lower direction. Returns `[tile, element]` or null when no neighbour qualifies.
 */
export function legacyAmenityTarget(
  world: World,
  tile: number,
  level: number,
  addition: PathAddition,
  requireOwnership: boolean,
): [number, number] | null {
  const { map } = world;
  const former = formerExhibit(world, tile);
  let best: [number, number] | null = null;
  let bestScore = 0;
  for (let dir = 0; dir < 4; dir++) {
    const n = map.neighbor(tile, dir);
    if (n < 0 || (requireOwnership && !map.canBuild(n))) continue;
    let chosen = -1;
    for (let e = map.firstElement(n); e >= 0; e = map.nextElement(e)) {
      if (map.elType[e] !== ElementType.Path) continue;
      if (!pathAcceptsAddition(map, e, addition)) continue;
      if (hasPathAddition(map.elFlags[e]!, map.elData[e]!)) continue;
      if (chosen < 0 || map.pathEdgeHeight(e, dir ^ 2) === level) chosen = e;
      if (map.pathEdgeHeight(e, dir ^ 2) === level) break;
    }
    if (chosen < 0) continue;
    const score =
      former > 0 && isViewingTile(world, n, former) ? 3 : isViewingTile(world, n) ? 2 : 1;
    if (score > bestScore) {
      best = [n, chosen];
      bestScore = score;
    }
  }
  return best;
}

/** Price of the standalone scenery item a zoo amenity replaced, refunded when it is dropped. */
export function legacyAmenityPrice(addition: PathAddition): number {
  return addition === PathAddition.DonationBox ? DONATION_BOX_PRICE_CENTS : INFO_SIGN_PRICE_CENTS;
}

/** Result of converting the standalone zoo amenities in a world. */
export interface LegacyAmenityReport {
  converted: number;
  dropped: number;
  refundCents: number;
}

/**
 * Save v63: replaces every standalone Donation Box and Exhibit Info Sign scenery item with the
 * matching path addition on the best neighbouring footpath (see `legacyAmenityTarget`). An item
 * with no free neighbouring footpath is removed and its purchase price refunded.
 */
export function migrateLegacyZooAmenities(world: World): LegacyAmenityReport {
  const report: LegacyAmenityReport = { converted: 0, dropped: 0, refundCents: 0 };
  const { map } = world;
  const found: Array<[number, number, PathAddition]> = [];
  for (let tile = 0; tile < map.width * map.height; tile++) {
    for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
      if (map.elType[e] !== ElementType.SmallScenery) continue;
      const addition = legacyAmenityAddition(map.elData[e]!);
      if (addition !== PathAddition.None) found.push([tile, e, addition]);
    }
  }
  if (found.length === 0) return report;
  refreshExhibits(world);
  for (const [tile, e, addition] of found) {
    const target = legacyAmenityTarget(world, tile, map.elBase[e]!, addition, false);
    map.removeElement(tile, e);
    if (target) {
      writePathAddition(map, target[1], addition);
      report.converted++;
    } else {
      const refund = legacyAmenityPrice(addition);
      post(world.economy, LedgerCategory.Landscaping, refund);
      report.dropped++;
      report.refundCents += refund;
    }
  }
  return report;
}
