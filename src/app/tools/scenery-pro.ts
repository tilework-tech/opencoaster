import type { ObjectPickTarget } from '../../input/object-picking';
import { Z_PIXELS } from '../../render/projection';
import type { Camera, MapData } from '../../render/renderer';
import {
  cutAwayLimit,
  isScenerySeeThrough,
  type ViewVisibility,
} from '../../render/view-visibility';
import { Z_STEP } from '../../sim/core/constants';
import {
  isRideOnlyScenery,
  SCENERY_BY_ID,
  sceneryFootprint,
  type SceneryItem,
} from '../../sim/map/scenery';
import { unpackSceneryPrimary, unpackScenerySecondary } from '../../sim/map/scenery-colours';
import { MAX_ELEMENT_BASE } from '../../sim/map/tile-map';
import { inspectTileElements } from '../../sim/map/tile-inspector';
import { SNAPSHOT_STRIDE, TRACK_LINK_STRIDE, type Snapshot } from '../../worker/snapshot';
import { pickPathElement } from './path/pick';
import { scenerySupportBase } from './scenery-placement';

export interface SceneryHeightLock {
  z: number;
  sourceLabel: string;
  /** True when held via Ctrl/Cmd hover; false when pinned from Tile Inspector. */
  transient: boolean;
}

export interface SampledScenery {
  item: SceneryItem;
  rotation: number;
  primaryColor: number;
  secondaryColor: number;
  base: number;
  name: string;
}

export interface ShiftStackSession {
  tile: [number, number];
  edge: number | null;
  anchorClientY: number;
  anchorZ: number;
  currentZ: number;
  supportZ: number;
}

export interface HeightSample {
  z: number;
  sourceLabel: string;
  /** False when sampled only from bare terrain. */
  fromElement: boolean;
}

/**
 * Samples the elevation of any placed scenery, wall, roof, footpath, bridge, or track element
 * under the pointer or on `(tx, ty)` for Ctrl-to-Copy-Height.
 */
export function sampleElementHeightAt(
  map: MapData,
  snapshot: Snapshot | null,
  camera: Camera,
  viewport: { width: number; height: number },
  localX: number,
  localY: number,
  tile: readonly [number, number] | null,
  pickedObject: ObjectPickTarget | null,
): HeightSample | null {
  // 1. Alpha-picked sprite directly under the cursor (elevated roofs, walls, scenery, coaster track)
  if (pickedObject) {
    if (pickedObject.kind === 'scenery' && pickedObject.sceneryIndex !== undefined) {
      const scenery = map.sceneryElements;
      const offset = pickedObject.sceneryIndex * 5;
      if (scenery && offset + 4 < scenery.length) {
        const base = scenery[offset + 2]!;
        const id = scenery[offset + 4]!;
        const name = id >= 0 ? (SCENERY_BY_ID[id]?.name ?? 'Scenery') : 'Barrier';
        return { z: base, sourceLabel: name, fromElement: true };
      }
    }
    if (
      pickedObject.kind === 'ride' &&
      pickedObject.coasterPart === 'track' &&
      pickedObject.pieceId !== undefined &&
      snapshot
    ) {
      for (let i = 0; i < snapshot.tracks.count; i++) {
        if (snapshot.trackLinks[i * TRACK_LINK_STRIDE] === pickedObject.pieceId) {
          const worldZ = snapshot.tracks.data[i * SNAPSHOT_STRIDE + 2]!;
          const z = Math.max(0, Math.min(MAX_ELEMENT_BASE, Math.round(worldZ / Z_STEP)));
          return { z, sourceLabel: `${pickedObject.name} track`, fromElement: true };
        }
      }
    }
  }

  // 2. Footpath / elevated bridge directly under the cursor
  const pickedPath = pickPathElement(localX, localY, map, camera, viewport);
  if (pickedPath) {
    return {
      z: pickedPath.base,
      sourceLabel: pickedPath.elevated ? 'Bridge' : 'Footpath',
      fromElement: true,
    };
  }

  // 3. Tile stack fallback (topmost visible non-surface element on the hovered tile, Cut-Away aware)
  if (!tile) return null;
  const [tx, ty] = tile;
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return null;
  const cutHeight = cutAwayLimit(camera.viewVisibility);
  const stack = inspectTileElements(map, snapshot, tx, ty);
  for (let i = stack.length - 1; i >= 0; i--) {
    const entry = stack[i]!;
    if (entry.category !== 'surface') {
      if (cutHeight !== null && entry.base > cutHeight) continue;
      return { z: entry.copyHeight, sourceLabel: entry.typeLabel, fromElement: true };
    }
  }
  const surface = stack[0];
  return surface ? { z: surface.copyHeight, sourceLabel: 'Ground', fromElement: false } : null;
}

/**
 * Samples a placed scenery item, wall/fence, roof, or biome prop under the pointer or on `(tx, ty)`
 * for the Scenery Eyedropper. Copies item ID, rotation, and primary/secondary colours while
 * respecting active Cut-Away View height slices and See-Through filters.
 */
export function sampleSceneryAt(
  map: MapData,
  tile: readonly [number, number] | null,
  pickedObject: ObjectPickTarget | null,
  visibility?: ViewVisibility,
): SampledScenery | null {
  const scenery = map.sceneryElements;
  const count = Math.min(map.sceneryCount ?? 0, scenery ? scenery.length / 5 : 0);
  if (!scenery || count === 0) return null;
  const cutHeight = cutAwayLimit(visibility);

  const readIndex = (index: number): SampledScenery | null => {
    if (index < 0 || index >= count) return null;
    const o = index * 5;
    const rawId = scenery[o + 4]!;
    if (rawId < 0) return null;
    const item = rawId as SceneryItem;
    const def = SCENERY_BY_ID[item];
    if (!def || isRideOnlyScenery(item)) return null;
    const base = scenery[o + 2]!;
    if (cutHeight !== null && base > cutHeight) return null;
    const colourByte = map.sceneryColours?.[index] ?? 0;
    return {
      item,
      rotation: scenery[o + 3]! & 3,
      primaryColor: unpackSceneryPrimary(colourByte),
      secondaryColor: unpackScenerySecondary(colourByte),
      base,
      name: def.name,
    };
  };

  if (pickedObject?.kind === 'scenery' && pickedObject.sceneryIndex !== undefined) {
    const direct = readIndex(pickedObject.sceneryIndex);
    if (direct) return direct;
  }

  if (!tile) return null;
  const [tx, ty] = tile;
  let best: SampledScenery | null = null;
  let bestSeeThrough = true;
  for (let i = 0; i < count; i++) {
    const o = i * 5;
    const sx = scenery[o]!;
    const sy = scenery[o + 1]!;
    const rawId = scenery[o + 4]!;
    if (rawId < 0) continue;
    const def = SCENERY_BY_ID[rawId as SceneryItem];
    if (!def || isRideOnlyScenery(rawId as SceneryItem)) continue;
    const rot = scenery[o + 3]! & 3;
    let covers = sx === tx && sy === ty;
    if (!covers && def.footprint) {
      for (const [dx, dy] of sceneryFootprint(def, rot)) {
        if (sx + dx === tx && sy + dy === ty) {
          covers = true;
          break;
        }
      }
    }
    if (!covers) continue;
    const candidate = readIndex(i);
    if (!candidate) continue;
    const seeThrough = isScenerySeeThrough(def, visibility);
    if (
      !best ||
      (!seeThrough && bestSeeThrough) ||
      (seeThrough === bestSeeThrough && candidate.base >= best.base)
    ) {
      best = candidate;
      bestSeeThrough = seeThrough;
    }
  }
  return best;
}

/**
 * Pure controller coordinating Shift-to-Stack vertical drag elevation, Ctrl-to-Copy-Height hover
 * lock, pinned Tile Inspector height lock, and Scenery Eyedropper mode.
 */
export class SceneryProState {
  shift: ShiftStackSession | null = null;
  private ctrlLock: SceneryHeightLock | null = null;
  private ctrlLockedFromElement = false;
  private pinnedLock: SceneryHeightLock | null = null;
  eyedropper = false;

  get heightLock(): SceneryHeightLock | null {
    return this.ctrlLock ?? this.pinnedLock;
  }

  setPinnedHeightLock(z: number, sourceLabel: string): void {
    const clamped = Math.max(0, Math.min(MAX_ELEMENT_BASE, Math.round(z)));
    this.pinnedLock = { z: clamped, sourceLabel, transient: false };
  }

  clearPinnedHeightLock(): void {
    this.pinnedLock = null;
  }

  clearTransientModifiers(): void {
    this.shift = null;
    this.ctrlLock = null;
    this.ctrlLockedFromElement = false;
  }

  resetAll(): void {
    this.clearTransientModifiers();
    this.pinnedLock = null;
    this.eyedropper = false;
  }

  /**
   * Updates Shift-to-Stack session for the current pointer state.
   * Holding Shift locks `(tx, ty)` and maps vertical cursor motion smoothly to elevation levels.
   */
  updateShift(params: {
    active: boolean;
    shiftKey: boolean;
    tile: readonly [number, number] | null;
    edge: number | null;
    clientY: number;
    zoom: number;
    map: MapData | null;
    item: SceneryItem;
    rotation: number;
    pickerHeight: number;
  }): ShiftStackSession | null {
    if (!params.active || !params.shiftKey || !params.map || params.item < 0) {
      this.shift = null;
      return null;
    }
    if (!this.shift) {
      if (!params.tile) return null;
      const [tx, ty] = params.tile;
      const rot = params.edge ?? params.rotation;
      const supportZ = scenerySupportBase(params.map, tx, ty, params.item, rot);
      const locked = this.heightLock;
      const startZ = locked
        ? Math.max(supportZ, Math.min(MAX_ELEMENT_BASE, locked.z))
        : Math.min(MAX_ELEMENT_BASE, supportZ + Math.max(0, params.pickerHeight));
      this.shift = {
        tile: [tx, ty],
        edge: params.edge,
        anchorClientY: params.clientY,
        anchorZ: startZ,
        currentZ: startZ,
        supportZ,
      };
      return this.shift;
    }

    const [tx, ty] = this.shift.tile;
    const rot = this.shift.edge ?? params.rotation;
    const supportZ = scenerySupportBase(params.map, tx, ty, params.item, rot);
    const pixelsPerLevel = Math.max(8, Z_PIXELS * Math.max(0.5, params.zoom));
    const deltaLevels = Math.round((this.shift.anchorClientY - params.clientY) / pixelsPerLevel);
    this.shift.supportZ = supportZ;
    this.shift.currentZ = Math.max(
      supportZ,
      Math.min(MAX_ELEMENT_BASE, this.shift.anchorZ + deltaLevels),
    );
    return this.shift;
  }

  /**
   * Updates Ctrl-to-Copy-Height hover lock.
   * Holding Ctrl/Cmd locks placement elevation to the hovered element's height and retains that
   * height while Ctrl remains held so builders can place across adjacent tiles at the same level.
   */
  updateCtrl(params: {
    active: boolean;
    ctrlKey: boolean;
    sample: () => HeightSample | null;
  }): SceneryHeightLock | null {
    if (!params.active || !params.ctrlKey) {
      this.ctrlLock = null;
      this.ctrlLockedFromElement = false;
      return this.pinnedLock;
    }
    // Once locked onto a placed element while Ctrl stays held, keep that copied height as the
    // cursor moves to neighbouring empty tiles to build a whole floor/story.
    if (this.ctrlLock && this.ctrlLockedFromElement) {
      return this.ctrlLock;
    }
    const sampled = params.sample();
    if (!sampled) return this.heightLock;
    this.ctrlLock = {
      z: sampled.z,
      sourceLabel: sampled.sourceLabel,
      transient: true,
    };
    this.ctrlLockedFromElement = sampled.fromElement;
    return this.ctrlLock;
  }
}
