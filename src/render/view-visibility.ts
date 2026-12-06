import { SceneryCategory, type SceneryDefinition } from '../sim/map/scenery';
import { MAX_ELEMENT_BASE, MAX_HEIGHT } from '../sim/map/tile-map';
import type { MapData } from './renderer';

/** Opacity multiplier used for See-Through visibility filters in both WebGL2 and Canvas2D. */
export const SEE_THROUGH_ALPHA = 0.28;

/**
 * Small height grace (in levels) above `cutAwayHeight` so items resting directly on level `H`
 * (like guests/staff/litter lifted by `PATH_SURFACE_Z = 6/64 ≈ 0.094`) remain visible while
 * anything at `H + 0.5` or higher (upper tracks, elevated paths, roofs, upper stories) is sliced.
 */
export const CUT_AWAY_EPSILON = 0.25;

/** Default Cut-Away level used before a park map is inspected. */
export const DEFAULT_CUT_AWAY_HEIGHT = 4;

/** Client-side visibility & height-slice state. Never persisted in park saves (Save v59 untouched). */
export interface ViewVisibility {
  /** When true, terrain surfaces and objects strictly above `cutAwayHeight` are sliced away. */
  cutAwayEnabled: boolean;
  /** Cut height H in terrain height levels (0..MAX_ELEMENT_BASE). */
  cutAwayHeight: number;
  /** Render rides, coaster tracks, stalls, and ride vehicles translucent & click-through. */
  seeThroughRides: boolean;
  /** Render non-vegetation scenery (walls, roofs, buildings, props) translucent & click-through. */
  seeThroughScenery: boolean;
  /** Render trees, shrubs, flowers, and foliage translucent & click-through. */
  seeThroughTrees: boolean;
  /** Render elevated footpaths, path supports, coaster supports, and ride scaffolding translucent. */
  seeThroughPathsAndSupports: boolean;
  /** Hide walking guests, staff, and released balloons (and their shadows). */
  hideGuestsAndStaff: boolean;
}

export function defaultViewVisibility(): ViewVisibility {
  return {
    cutAwayEnabled: false,
    cutAwayHeight: DEFAULT_CUT_AWAY_HEIGHT,
    seeThroughRides: false,
    seeThroughScenery: false,
    seeThroughTrees: false,
    seeThroughPathsAndSupports: false,
    hideGuestsAndStaff: false,
  };
}

export function cloneViewVisibility(v: ViewVisibility): ViewVisibility {
  return { ...v };
}

export function clampCutAwayHeight(level: number): number {
  if (!Number.isFinite(level)) return DEFAULT_CUT_AWAY_HEIGHT;
  return Math.max(0, Math.min(MAX_ELEMENT_BASE, Math.round(level)));
}

/** Active cut height in levels, or null when Cut-Away View is off. */
export function cutAwayLimit(v?: ViewVisibility | null): number | null {
  return v?.cutAwayEnabled ? clampCutAwayHeight(v.cutAwayHeight) : null;
}

/** True when a discrete element base level lies strictly above the active Cut-Away plane. */
export function isBaseAboveCutAway(base: number, cutHeight: number | null): boolean {
  return cutHeight !== null && base > cutHeight;
}

/** True when a continuous world height (in levels, e.g. `z / Z_STEP`) lies strictly above Cut-Away. */
export function isLevelAboveCutAway(level: number, cutHeight: number | null): boolean {
  return cutHeight !== null && level > cutHeight + CUT_AWAY_EPSILON;
}

/** True when a scenery definition represents trees, bushes, flowers, or habitat foliage. */
export function isVegetationScenery(def: SceneryDefinition): boolean {
  return (
    def.tree === true ||
    def.habitat === 'foliage' ||
    def.category === SceneryCategory.Trees ||
    def.category === SceneryCategory.Shrubs ||
    def.category === SceneryCategory.Gardens
  );
}

/** True when `def` should render translucent under the current See-Through toggles. */
export function isScenerySeeThrough(def: SceneryDefinition, v?: ViewVisibility | null): boolean {
  if (!v) return false;
  return isVegetationScenery(def) ? v.seeThroughTrees : v.seeThroughScenery;
}

/** Compact cache key describing all view visibility flags for render & pick caches. */
export function viewVisibilitySignature(v?: ViewVisibility | null): string {
  if (!v) return '0';
  const flags =
    (v.cutAwayEnabled ? 1 : 0) |
    (v.seeThroughRides ? 2 : 0) |
    (v.seeThroughScenery ? 4 : 0) |
    (v.seeThroughTrees ? 8 : 0) |
    (v.seeThroughPathsAndSupports ? 16 : 0) |
    (v.hideGuestsAndStaff ? 32 : 0);
  return flags === 0
    ? '0'
    : `${flags}:${v.cutAwayEnabled ? clampCutAwayHeight(v.cutAwayHeight) : -1}`;
}

export function viewVisibilityEquals(
  a?: ViewVisibility | null,
  b?: ViewVisibility | null,
): boolean {
  return viewVisibilitySignature(a) === viewVisibilitySignature(b);
}

/** Human-readable active filter badges shown in the HUD and View Options tooltip. */
export function activeViewFilterSummaries(v: ViewVisibility, undergroundView: boolean): string[] {
  const active: string[] = [];
  if (v.cutAwayEnabled) active.push(`Cut-Away H=${clampCutAwayHeight(v.cutAwayHeight)}`);
  if (v.seeThroughRides) active.push('See-Through Rides');
  if (v.seeThroughScenery) active.push('See-Through Scenery');
  if (v.seeThroughTrees) active.push('See-Through Trees');
  if (v.seeThroughPathsAndSupports) active.push('See-Through Paths & Supports');
  if (v.hideGuestsAndStaff) active.push('Hide Guests & Staff');
  if (undergroundView) active.push('Underground View');
  return active;
}

export function hasActiveViewFilter(v: ViewVisibility, undergroundView: boolean): boolean {
  return (
    v.cutAwayEnabled ||
    v.seeThroughRides ||
    v.seeThroughScenery ||
    v.seeThroughTrees ||
    v.seeThroughPathsAndSupports ||
    v.hideGuestsAndStaff ||
    undergroundView
  );
}

/** Picks a practical starting Cut-Away height near the viewed terrain or map median. */
export function defaultCutAwayHeightForMap(
  map: Pick<MapData, 'width' | 'height' | 'heights'> | null,
  focusTile?: readonly [number, number] | null,
): number {
  if (!map || map.heights.length === 0) return DEFAULT_CUT_AWAY_HEIGHT;
  if (
    focusTile &&
    focusTile[0] >= 0 &&
    focusTile[1] >= 0 &&
    focusTile[0] < map.width &&
    focusTile[1] < map.height
  ) {
    const h = map.heights[focusTile[1] * map.width + focusTile[0]] ?? DEFAULT_CUT_AWAY_HEIGHT;
    return clampCutAwayHeight(Math.min(MAX_HEIGHT, h + 1));
  }
  const midX = Math.floor(map.width / 2);
  const midY = Math.floor(map.height / 2);
  const h = map.heights[midY * map.width + midX] ?? DEFAULT_CUT_AWAY_HEIGHT;
  return clampCutAwayHeight(Math.min(MAX_HEIGHT, h + 1));
}
