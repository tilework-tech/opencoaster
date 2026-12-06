import type { World } from '../core/world';
import { Z_STEP } from '../core/constants';
import { FeedbackDomain, reportFeedback } from '../core/feedback';
import { LedgerCategory, post } from '../economy/ledger';
import { sceneryResearchAvailable } from '../research/scenery-research';
import { exceedsHeightCap } from '../scenario/restrictions';
import { refreshExhibits } from '../zoo/exhibits';
import { syncKeeperTalkPodiums } from '../zoo/keeper-talks';
import { syncMarineShowPodiums } from '../zoo/marine-shows';
import { firstOccupancyBlocker, worldOccupancies, type OccupancyVolume } from './occupancy';
import {
  linkQueuePieces,
  PathAddition,
  pathAlreadyPlaced,
  PathResult,
  placePathOutcome,
  planPathPlacement,
  queueLinks,
  recomputePathEdges,
  type PathPlacement,
} from './paths';
import {
  cleanScenerySignText,
  isSceneryAnchor,
  isTreeScenery,
  placeScenery,
  planSceneryPlacement,
  SCENERY_BY_ID,
  sceneryFootprint,
  SceneryItem,
  SceneryResult,
} from './scenery';
import {
  clampSceneryColour,
  unpackSceneryPrimary,
  unpackScenerySecondary,
} from './scenery-colours';
import { pathAppearance, pathRailingAppearance, type PathRailing, type PathStyle } from './styles';
import {
  ElementType,
  MAX_ELEMENT_BASE,
  PATH_ADDITION_FLAGS,
  PATH_BOARDING_MARKS,
  PATH_COST_CENTS,
  PATH_KEPT_BITS,
  PATH_QUEUE_LINK_SHIFT,
  PATH_QUEUE_LINKS,
  PATH_QUEUE_TV,
  PathFlag,
  SLOPE_DIR_SHIFT,
  TileMap,
} from './tile-map';

export const AREA_BLUEPRINT_FORMAT = 'opencoaster-area-blueprint' as const;
export const AREA_BLUEPRINT_VERSION = 1 as const;
export const MAX_BLUEPRINT_DIMENSION = 48;
export const MAX_BLUEPRINT_ITEMS = 2048;

export interface BlueprintPath {
  readonly dx: number;
  readonly dy: number;
  /** Elevation relative to the blueprint's base ground height (in map height levels). */
  readonly dz: number;
  readonly queue: boolean;
  /** Ramp rise direction (0..3), or -1 for a flat path. */
  readonly slopeDir: number;
  readonly style: PathStyle;
  readonly railing: PathRailing;
  readonly addition: PathAddition;
  /** 4-bit direction mask of queue connections inside the captured region. */
  readonly queueLinks?: number;
}

export interface BlueprintScenery {
  readonly dx: number;
  readonly dy: number;
  /** Elevation relative to the blueprint's base ground height (in map height levels). */
  readonly dz: number;
  readonly item: SceneryItem;
  /** Quarter-turn facing / wall edge (0..3). */
  readonly rotation: number;
  readonly signText?: string;
  readonly primaryColour?: number;
  readonly secondaryColour?: number;
}

export interface AreaBlueprint {
  readonly format: typeof AREA_BLUEPRINT_FORMAT;
  readonly version: typeof AREA_BLUEPRINT_VERSION;
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly paths: readonly BlueprintPath[];
  readonly scenery: readonly BlueprintScenery[];
}

export interface BlueprintPathPreview {
  readonly dx: number;
  readonly dy: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly dir: number;
  readonly queue: boolean;
  readonly style: number;
  readonly edges: number;
  readonly link: number;
  readonly addition: PathAddition;
  readonly ok: boolean;
  readonly costCents: number;
}

export interface BlueprintSceneryPreview {
  readonly dx: number;
  readonly dy: number;
  readonly x: number;
  readonly y: number;
  readonly baseLevel: number;
  readonly item: SceneryItem;
  readonly rotation: number;
  readonly primaryColour?: number;
  readonly secondaryColour?: number;
  readonly ok: boolean;
  readonly costCents: number;
}

export interface BlueprintPreview {
  readonly originX: number;
  readonly originY: number;
  readonly verticalOffset: number;
  readonly width: number;
  readonly height: number;
  readonly paths: readonly BlueprintPathPreview[];
  readonly scenery: readonly BlueprintSceneryPreview[];
  readonly totalCostCents: number;
  readonly placeableCount: number;
  readonly blockedCount: number;
  readonly canAfford: boolean;
}

export interface BlueprintMapLike {
  readonly width: number;
  readonly height: number;
  readonly heights: Uint8Array;
  readonly pathElements?: Int32Array;
  readonly pathCount?: number;
  readonly sceneryElements?: Int32Array;
  readonly sceneryCount?: number;
  readonly sceneryColours?: Uint8Array;
  readonly scenerySignText?: Readonly<Record<number, string>>;
}

function additionFromPathElement(flags: number, data: number): PathAddition {
  if ((data & PATH_QUEUE_TV) !== 0) return PathAddition.QueueTv;
  if ((flags & PathFlag.Bin) !== 0) return PathAddition.Bin;
  if ((flags & PathFlag.Bench) !== 0) return PathAddition.Bench;
  if ((flags & PathFlag.Shelter) !== 0) return PathAddition.Shelter;
  if ((flags & PathFlag.Lamp) !== 0) return PathAddition.Lamp;
  return PathAddition.None;
}

function setPathAdditionAtLevel(
  map: TileMap,
  x: number,
  y: number,
  z: number,
  addition: PathAddition,
): boolean {
  if (addition === PathAddition.None || !map.inBounds(x, y)) return false;
  const tile = map.index(x, y);
  const element = map.pathElement(tile, z);
  if (element < 0) return false;
  const flag =
    addition === PathAddition.Bin
      ? PathFlag.Bin
      : addition === PathAddition.Bench
        ? PathFlag.Bench
        : addition === PathAddition.Shelter
          ? PathFlag.Shelter
          : addition === PathAddition.Lamp
            ? PathFlag.Lamp
            : 0;
  map.elFlags[element] = (map.elFlags[element] & ~PATH_ADDITION_FLAGS) | flag;
  const payload =
    addition === PathAddition.QueueTv ? PATH_QUEUE_TV : addition === PathAddition.Bin ? 0xff : 0;
  map.elData[element] = (map.elData[element] & PATH_KEPT_BITS) | payload;
  map.revision++;
  return true;
}

function rotateDirMaskCW(mask: number): number {
  return (((mask & 0xf) << 1) | ((mask & 0x8) >>> 3)) & 0xf;
}

/**
 * Captures all footpaths, queues, path additions, small/large scenery, walls/fences, modular
 * roofs, and pass-through arches inside the inclusive tile rectangle `[x0..x1, y0..y1]`.
 * Works with both worker `TileMap` instances and main-thread `MapData` payloads.
 */
export function captureAreaBlueprint(
  map: TileMap | BlueprintMapLike,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  name = 'Area Blueprint',
): AreaBlueprint | null {
  const minSelX = Math.max(0, Math.min(x0, x1) | 0);
  const maxSelX = Math.min(map.width - 1, Math.max(x0, x1) | 0);
  const minSelY = Math.max(0, Math.min(y0, y1) | 0);
  const maxSelY = Math.min(map.height - 1, Math.max(y0, y1) | 0);
  if (minSelX > maxSelX || minSelY > maxSelY) return null;

  interface RawPath {
    x: number;
    y: number;
    base: number;
    queue: boolean;
    slopeDir: number;
    style: PathStyle;
    railing: PathRailing;
    addition: PathAddition;
    queueLinks: number;
  }
  interface RawScenery {
    x: number;
    y: number;
    base: number;
    item: SceneryItem;
    rotation: number;
    signText?: string;
    primaryColour?: number;
    secondaryColour?: number;
  }

  const rawPaths: RawPath[] = [];
  const rawScenery: RawScenery[] = [];

  if (map instanceof TileMap) {
    for (let y = minSelY; y <= maxSelY; y++) {
      for (let x = minSelX; x <= maxSelX; x++) {
        const tile = map.index(x, y);
        for (let el = map.firstElement(tile); el >= 0; el = map.nextElement(el)) {
          const type = map.elType[el]!;
          const flags = map.elFlags[el]!;
          const data = map.elData[el]!;
          const base = map.elBase[el]!;
          if (type === ElementType.Path) {
            if ((data & PATH_BOARDING_MARKS) !== 0) continue;
            const appearance = map.pathStyle[el]!;
            rawPaths.push({
              x,
              y,
              base,
              queue: (flags & PathFlag.Queue) !== 0,
              slopeDir:
                (flags & PathFlag.Sloped) !== 0
                  ? (flags & PathFlag.SlopeDir) >> SLOPE_DIR_SHIFT
                  : -1,
              style: (appearance & 15) as PathStyle,
              railing: pathRailingAppearance(appearance),
              addition: additionFromPathElement(flags, data),
              queueLinks: (data & PATH_QUEUE_LINKS) >> PATH_QUEUE_LINK_SHIFT,
            });
          } else if (isSceneryAnchor(type, flags)) {
            const def = SCENERY_BY_ID[data as SceneryItem];
            if (!def || def.rideOnly) continue;
            const signText = map.scenerySignText.get(el);
            const packedColour = map.pathStyle[el] ?? 0;
            const primaryColour = unpackSceneryPrimary(packedColour);
            const secondaryColour = unpackScenerySecondary(packedColour);
            rawScenery.push({
              x,
              y,
              base,
              item: data as SceneryItem,
              rotation: flags & 3,
              ...(signText ? { signText } : {}),
              ...(primaryColour > 0 ? { primaryColour } : {}),
              ...(secondaryColour > 0 ? { secondaryColour } : {}),
            });
          }
        }
      }
    }
  } else {
    const pElems = map.pathElements;
    const pCount = map.pathCount ?? 0;
    if (pElems) {
      for (let i = 0; i < pCount; i++) {
        const o = i * 6;
        const x = pElems[o]!;
        const y = pElems[o + 1]!;
        if (x < minSelX || x > maxSelX || y < minSelY || y > maxSelY) continue;
        const base = pElems[o + 2]!;
        const flags = pElems[o + 3]!;
        const data = pElems[o + 4]!;
        const appearance = pElems[o + 5]!;
        if ((data & PATH_BOARDING_MARKS) !== 0) continue;
        rawPaths.push({
          x,
          y,
          base,
          queue: (flags & PathFlag.Queue) !== 0,
          slopeDir:
            (flags & PathFlag.Sloped) !== 0 ? (flags & PathFlag.SlopeDir) >> SLOPE_DIR_SHIFT : -1,
          style: (appearance & 15) as PathStyle,
          railing: pathRailingAppearance(appearance),
          addition: additionFromPathElement(flags, data),
          queueLinks: (data & PATH_QUEUE_LINKS) >> PATH_QUEUE_LINK_SHIFT,
        });
      }
    }
    const sElems = map.sceneryElements;
    const sCount = map.sceneryCount ?? 0;
    if (sElems) {
      for (let i = 0; i < sCount; i++) {
        const o = i * 5;
        const x = sElems[o]!;
        const y = sElems[o + 1]!;
        if (x < minSelX || x > maxSelX || y < minSelY || y > maxSelY) continue;
        const base = sElems[o + 2]!;
        const flags = sElems[o + 3]!;
        const itemId = sElems[o + 4]!;
        if (itemId < 0) continue; // Zoo barrier, not general scenery
        const def = SCENERY_BY_ID[itemId as SceneryItem];
        if (!def || def.rideOnly) continue;
        const signText = map.scenerySignText?.[i];
        const packedColour = map.sceneryColours?.[i] ?? 0;
        const primaryColour = unpackSceneryPrimary(packedColour);
        const secondaryColour = unpackScenerySecondary(packedColour);
        rawScenery.push({
          x,
          y,
          base,
          item: itemId as SceneryItem,
          rotation: flags & 3,
          ...(signText ? { signText } : {}),
          ...(primaryColour > 0 ? { primaryColour } : {}),
          ...(secondaryColour > 0 ? { secondaryColour } : {}),
        });
      }
    }
  }

  if (rawPaths.length === 0 && rawScenery.length === 0) return null;

  // Compute tight bounding box including all footprint cells of captured large scenery so every
  // 90-degree clockwise rotation keeps all tiles cleanly inside [0..width-1, 0..height-1].
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const includeTile = (x: number, y: number): void => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };
  for (const p of rawPaths) includeTile(p.x, p.y);
  for (const s of rawScenery) {
    const def = SCENERY_BY_ID[s.item]!;
    for (const [fx, fy] of sceneryFootprint(def, s.rotation)) {
      includeTile(s.x + fx, s.y + fy);
    }
  }

  const width = maxX - minX + 1;
  const height = maxY - minY + 1;
  if (width > MAX_BLUEPRINT_DIMENSION || height > MAX_BLUEPRINT_DIMENSION) return null;

  // Reference ground height across the captured bounding box.
  let refGround = Infinity;
  for (let y = Math.max(0, minY); y <= Math.min(map.height - 1, maxY); y++) {
    for (let x = Math.max(0, minX); x <= Math.min(map.width - 1, maxX); x++) {
      const h = map.heights[y * map.width + x]!;
      if (h < refGround) refGround = h;
    }
  }
  if (!Number.isFinite(refGround)) refGround = 0;

  const paths: BlueprintPath[] = rawPaths.map((p) => ({
    dx: p.x - minX,
    dy: p.y - minY,
    dz: p.base - refGround,
    queue: p.queue,
    slopeDir: p.slopeDir,
    style: p.style,
    railing: p.railing,
    addition: p.addition,
    ...(p.queue && p.queueLinks ? { queueLinks: p.queueLinks } : {}),
  }));

  const scenery: BlueprintScenery[] = rawScenery.map((s) => ({
    dx: s.x - minX,
    dy: s.y - minY,
    dz: s.base - refGround,
    item: s.item,
    rotation: s.rotation,
    ...(s.signText ? { signText: s.signText } : {}),
    ...(s.primaryColour ? { primaryColour: s.primaryColour } : {}),
    ...(s.secondaryColour ? { secondaryColour: s.secondaryColour } : {}),
  }));

  return {
    format: AREA_BLUEPRINT_FORMAT,
    version: AREA_BLUEPRINT_VERSION,
    name: name.trim() || 'Area Blueprint',
    width,
    height,
    paths,
    scenery,
  };
}

/**
 * Rotates an Area Blueprint by `clockwiseTurns` 90-degree clockwise quarter turns, accurately
 * transforming tile coordinates, large scenery footprints, wall edges, pass-through arch facings,
 * ramp slopes, and queue links.
 */
export function rotateAreaBlueprint(bp: AreaBlueprint, clockwiseTurns = 1): AreaBlueprint {
  const turns = ((clockwiseTurns % 4) + 4) % 4;
  if (turns === 0) return bp;

  let current = bp;
  for (let t = 0; t < turns; t++) {
    const h = current.height;
    const paths: BlueprintPath[] = current.paths.map((p) => ({
      ...p,
      dx: h - 1 - p.dy,
      dy: p.dx,
      slopeDir: p.slopeDir >= 0 ? (p.slopeDir + 1) & 3 : -1,
      ...(p.queueLinks !== undefined ? { queueLinks: rotateDirMaskCW(p.queueLinks) } : {}),
    }));
    const scenery: BlueprintScenery[] = current.scenery.map((s) => ({
      ...s,
      dx: h - 1 - s.dy,
      dy: s.dx,
      rotation: (s.rotation + 1) & 3,
    }));
    current = {
      ...current,
      width: current.height,
      height: current.width,
      paths,
      scenery,
    };
  }
  return current;
}

export function estimateBlueprintCost(bp: AreaBlueprint): number {
  let total = bp.paths.length * PATH_COST_CENTS;
  for (const s of bp.scenery) {
    total += SCENERY_BY_ID[s.item]?.priceCents ?? 0;
  }
  return total;
}

export function serializeAreaBlueprint(bp: AreaBlueprint): string {
  return JSON.stringify(bp, null, 2);
}

/** Parses and strictly validates an `.ocblueprint` JSON string. Throws on invalid data. */
export function parseAreaBlueprint(raw: string): AreaBlueprint {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error('Invalid blueprint JSON file.');
  }
  if (typeof data !== 'object' || data === null) {
    throw new Error('Blueprint file must contain a JSON object.');
  }
  const obj = data as Record<string, unknown>;
  if (obj.format !== AREA_BLUEPRINT_FORMAT) {
    throw new Error('Not an OpenCoaster Area Blueprint (.ocblueprint) file.');
  }
  if (obj.version !== AREA_BLUEPRINT_VERSION) {
    throw new Error(`Unsupported blueprint version: ${String(obj.version)}.`);
  }
  const width = obj.width;
  const height = obj.height;
  if (
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > MAX_BLUEPRINT_DIMENSION ||
    height > MAX_BLUEPRINT_DIMENSION
  ) {
    throw new Error('Blueprint dimensions are out of range.');
  }
  if (!Array.isArray(obj.paths) || !Array.isArray(obj.scenery)) {
    throw new Error('Blueprint must contain paths and scenery arrays.');
  }
  if (obj.paths.length + obj.scenery.length === 0) {
    throw new Error('Blueprint is empty.');
  }
  if (obj.paths.length + obj.scenery.length > MAX_BLUEPRINT_ITEMS) {
    throw new Error('Blueprint exceeds maximum piece limit.');
  }

  const paths: BlueprintPath[] = obj.paths.map((entry, idx) => {
    if (typeof entry !== 'object' || entry === null) {
      throw new Error(`Invalid path entry at index ${idx}.`);
    }
    const e = entry as Record<string, unknown>;
    const dx = e.dx;
    const dy = e.dy;
    const dz = e.dz;
    const slopeDir = e.slopeDir ?? -1;
    const style = e.style ?? 0;
    const railing = e.railing ?? 0;
    const addition = e.addition ?? PathAddition.None;
    const queueLinksVal = e.queueLinks;
    if (
      typeof dx !== 'number' ||
      typeof dy !== 'number' ||
      typeof dz !== 'number' ||
      !Number.isInteger(dx) ||
      !Number.isInteger(dy) ||
      !Number.isInteger(dz) ||
      dx < 0 ||
      dx >= width ||
      dy < 0 ||
      dy >= height ||
      dz < -MAX_ELEMENT_BASE ||
      dz > MAX_ELEMENT_BASE ||
      typeof slopeDir !== 'number' ||
      !Number.isInteger(slopeDir) ||
      slopeDir < -1 ||
      slopeDir > 3 ||
      typeof style !== 'number' ||
      !Number.isInteger(style) ||
      typeof railing !== 'number' ||
      !Number.isInteger(railing) ||
      typeof addition !== 'number' ||
      !Number.isInteger(addition) ||
      addition < PathAddition.None ||
      addition > PathAddition.QueueTv
    ) {
      throw new Error(`Invalid path coordinates or properties at index ${idx}.`);
    }
    return {
      dx,
      dy,
      dz,
      queue: Boolean(e.queue),
      slopeDir,
      style: style as PathStyle,
      railing: railing as PathRailing,
      addition: addition as PathAddition,
      ...(typeof queueLinksVal === 'number' && Number.isInteger(queueLinksVal)
        ? { queueLinks: queueLinksVal & 0xf }
        : {}),
    };
  });

  const scenery: BlueprintScenery[] = obj.scenery.map((entry, idx) => {
    if (typeof entry !== 'object' || entry === null) {
      throw new Error(`Invalid scenery entry at index ${idx}.`);
    }
    const e = entry as Record<string, unknown>;
    const dx = e.dx;
    const dy = e.dy;
    const dz = e.dz;
    const item = e.item;
    const rotation = e.rotation ?? 0;
    if (
      typeof dx !== 'number' ||
      typeof dy !== 'number' ||
      typeof dz !== 'number' ||
      !Number.isInteger(dx) ||
      !Number.isInteger(dy) ||
      !Number.isInteger(dz) ||
      dx < 0 ||
      dx >= width ||
      dy < 0 ||
      dy >= height ||
      dz < -MAX_ELEMENT_BASE ||
      dz > MAX_ELEMENT_BASE ||
      typeof item !== 'number' ||
      !Number.isInteger(item) ||
      !SCENERY_BY_ID[item as SceneryItem] ||
      SCENERY_BY_ID[item as SceneryItem].rideOnly ||
      typeof rotation !== 'number' ||
      !Number.isInteger(rotation) ||
      rotation < 0 ||
      rotation > 3
    ) {
      throw new Error(`Invalid scenery item at index ${idx}.`);
    }
    const signText =
      typeof e.signText === 'string' ? cleanScenerySignText(e.signText) || undefined : undefined;
    const rawPrimary = e.primaryColour ?? e.primaryColor;
    const rawSecondary = e.secondaryColour ?? e.secondaryColor;
    const primaryColour =
      typeof rawPrimary === 'number' && Number.isInteger(rawPrimary)
        ? clampSceneryColour(rawPrimary) || undefined
        : undefined;
    const secondaryColour =
      typeof rawSecondary === 'number' && Number.isInteger(rawSecondary)
        ? clampSceneryColour(rawSecondary) || undefined
        : undefined;
    return {
      dx,
      dy,
      dz,
      item: item as SceneryItem,
      rotation,
      ...(signText ? { signText } : {}),
      ...(primaryColour !== undefined ? { primaryColour } : {}),
      ...(secondaryColour !== undefined ? { secondaryColour } : {}),
    };
  });

  const name =
    typeof obj.name === 'string' && obj.name.trim().length > 0
      ? obj.name.trim().slice(0, 48)
      : 'Imported Blueprint';

  return {
    format: AREA_BLUEPRINT_FORMAT,
    version: AREA_BLUEPRINT_VERSION,
    name,
    width,
    height,
    paths,
    scenery,
  };
}

function blueprintRefGround(
  map: TileMap,
  originX: number,
  originY: number,
  width: number,
  height: number,
): number {
  if (map.inBounds(originX, originY)) {
    return map.heights[map.index(originX, originY)]!;
  }
  let minH = Infinity;
  for (let dy = 0; dy < height; dy++) {
    for (let dx = 0; dx < width; dx++) {
      const tx = originX + dx;
      const ty = originY + dy;
      if (!map.inBounds(tx, ty)) continue;
      const h = map.heights[map.index(tx, ty)]!;
      if (h < minH) minH = h;
    }
  }
  return Number.isFinite(minH) ? minH : 0;
}

function sceneryOrderPriority(item: SceneryItem): number {
  const def = SCENERY_BY_ID[item];
  if (!def) return 3;
  if (def.edgeWall) return 0;
  if (!def.roof) return 1;
  return 2;
}

/**
 * Evaluates stamping `blueprint` at `(originX, originY)` with `verticalOffset` onto `targetMap`
 * (either a clone for preview or the real map for stamping).
 */
function executeBlueprintOnMap(
  world: World,
  targetMap: TileMap,
  originX: number,
  originY: number,
  verticalOffset: number,
  blueprint: AreaBlueprint,
): BlueprintPreview {
  const zeroClearance = world.cheats.zeroClearance;
  const freeBuild = world.editorMode || world.cheats.noMoney;
  const refGround = blueprintRefGround(
    targetMap,
    originX,
    originY,
    blueprint.width,
    blueprint.height,
  );
  // Precompute non-map world occupancies (rides, track) once for fast checking.
  const baseOccupancies = zeroClearance
    ? []
    : worldOccupancies({ ...world, map: targetMap } as World).filter(
        (v) => v.kind !== 'path' && v.kind !== 'queue' && v.kind !== 'scenery' && v.kind !== 'wall',
      );

  const pathResults: BlueprintPathPreview[] = new Array(blueprint.paths.length);
  const sceneryResults: BlueprintSceneryPreview[] = new Array(blueprint.scenery.length);

  let totalCostCents = 0;
  let placeableCount = 0;
  let blockedCount = 0;

  // 1. Place paths sorted by dz ascending so lower levels establish before elevated paths.
  const pathIndices = blueprint.paths
    .map((_, i) => i)
    .sort((a, b) => blueprint.paths[a]!.dz - blueprint.paths[b]!.dz);
  const placedQueues: Array<{ idx: number; x: number; y: number; z: number; links: number }> = [];

  for (const idx of pathIndices) {
    const bpPath = blueprint.paths[idx]!;
    const x = originX + bpPath.dx;
    const y = originY + bpPath.dy;
    const targetZ = refGround + bpPath.dz + verticalOffset;
    const placement: PathPlacement = {
      x,
      y,
      z: targetZ,
      slope: bpPath.slopeDir,
      queue: bpPath.queue,
      style: bpPath.style,
      railing: bpPath.railing,
    };

    const plan = planPathPlacement(targetMap, placement, zeroClearance);
    let ok = plan.result === PathResult.Ok;
    if (ok) {
      const top = (plan.z + (plan.dir >= 0 ? 1 : 0)) * Z_STEP;
      if (exceedsHeightCap(world, targetMap.index(x, y), top)) ok = false;
    }
    if (ok && !zeroClearance && baseOccupancies.length > 0) {
      const candidate: OccupancyVolume = {
        tileX: x,
        tileY: y,
        base: plan.z * Z_STEP,
        clearance: plan.clear * Z_STEP,
        kind: bpPath.queue ? 'queue' : 'path',
        name: bpPath.queue ? 'Queue path' : 'Path',
        levelCrossing: !bpPath.queue && plan.dir < 0,
      };
      if (firstOccupancyBlocker([candidate], baseOccupancies)) ok = false;
    }

    if (ok) {
      const cost = freeBuild || pathAlreadyPlaced(targetMap, plan) ? 0 : PATH_COST_CENTS;
      const outcome = placePathOutcome(targetMap, placement, zeroClearance);
      if (outcome === PathResult.Ok) {
        if (bpPath.addition !== PathAddition.None) {
          setPathAdditionAtLevel(targetMap, x, y, plan.z, bpPath.addition);
        }
        if (bpPath.queue && bpPath.queueLinks) {
          placedQueues.push({ idx, x, y, z: plan.z, links: bpPath.queueLinks });
        }
        totalCostCents += cost;
        placeableCount++;
        pathResults[idx] = {
          dx: bpPath.dx,
          dy: bpPath.dy,
          x,
          y,
          z: plan.z,
          dir: plan.dir,
          queue: bpPath.queue,
          style: plan.style,
          edges: 0,
          link: 0,
          addition: bpPath.addition,
          ok: true,
          costCents: cost,
        };
        continue;
      }
    }

    blockedCount++;
    pathResults[idx] = {
      dx: bpPath.dx,
      dy: bpPath.dy,
      x,
      y,
      z: Math.max(0, targetZ),
      dir: bpPath.slopeDir,
      queue: bpPath.queue,
      style: pathAppearance(bpPath.style, bpPath.railing),
      edges: 0,
      link: 0,
      addition: bpPath.addition,
      ok: false,
      costCents: 0,
    };
  }

  // Restore intra-blueprint queue links between stamped queue tiles and recompute edges.
  for (const q of placedQueues) {
    const tile = targetMap.index(q.x, q.y);
    const el = targetMap.pathElement(tile, q.z);
    if (el < 0) continue;
    for (let dir = 0; dir < 4; dir++) {
      if ((q.links & (1 << dir)) !== 0) {
        linkQueuePieces(targetMap, tile, el, dir);
      }
    }
  }
  if (placedQueues.length > 0) {
    for (const q of placedQueues) {
      recomputePathEdges(targetMap, targetMap.index(q.x, q.y));
    }
  }

  // Read final computed path edges & queue links for accurate multi-tile ghost rendering.
  for (let i = 0; i < pathResults.length; i++) {
    const pr = pathResults[i]!;
    if (!pr.ok || !targetMap.inBounds(pr.x, pr.y)) continue;
    const tile = targetMap.index(pr.x, pr.y);
    const el = targetMap.pathElement(tile, pr.z);
    pathResults[i] = {
      ...pr,
      edges: el >= 0 ? targetMap.pathEdgesOf(el) : 0,
      link: queueLinks(targetMap, tile),
    };
  }

  // 2. Place scenery: walls first, then ground scenery/arches, then roofs (ordered by dz).
  const sceneryIndices = blueprint.scenery
    .map((_, i) => i)
    .sort((a, b) => {
      const sa = blueprint.scenery[a]!;
      const sb = blueprint.scenery[b]!;
      const pa = sceneryOrderPriority(sa.item);
      const pb = sceneryOrderPriority(sb.item);
      if (pa !== pb) return pa - pb;
      return sa.dz - sb.dz;
    });

  for (const idx of sceneryIndices) {
    const s = blueprint.scenery[idx]!;
    const x = originX + s.dx;
    const y = originY + s.dy;
    const def = SCENERY_BY_ID[s.item];
    const targetZ = refGround + s.dz + verticalOffset;
    const explicitZ =
      def && (def.roof || def.edgeWall || s.dz > 0 || verticalOffset !== 0) ? targetZ : undefined;

    if (!def || def.rideOnly || !targetMap.inBounds(x, y)) {
      blockedCount++;
      sceneryResults[idx] = {
        dx: s.dx,
        dy: s.dy,
        x,
        y,
        baseLevel: Math.max(0, targetZ),
        item: s.item,
        rotation: s.rotation,
        ...(s.primaryColour ? { primaryColour: s.primaryColour } : {}),
        ...(s.secondaryColour ? { secondaryColour: s.secondaryColour } : {}),
        ok: false,
        costCents: 0,
      };
      continue;
    }

    const unlocked = world.editorMode || sceneryResearchAvailable(world.research, s.item);
    const plan = unlocked
      ? planSceneryPlacement(
          targetMap,
          x,
          y,
          s.item,
          s.rotation,
          explicitZ,
          world.editorMode,
          zeroClearance,
        )
      : SceneryResult.ResearchRequired;

    let ok = typeof plan !== 'number';
    if (ok && typeof plan !== 'number') {
      const top = plan.clear * Z_STEP;
      if (!isTreeScenery(s.item) && plan.tiles.some((tile) => exceedsHeightCap(world, tile, top))) {
        ok = false;
      }
      if (ok && !zeroClearance && baseOccupancies.length > 0) {
        const candidates: OccupancyVolume[] = plan.tiles.map((tile) => ({
          tileX: tile % targetMap.width,
          tileY: Math.floor(tile / targetMap.width),
          base: (plan.foundation ? targetMap.heights[tile]! : plan.base) * Z_STEP,
          clearance: top,
          kind: def.edgeWall ? 'wall' : 'scenery',
          name: def.name,
          edgeMask: def.edgeWall ? 1 << s.rotation : undefined,
          ...(def.passThrough && !def.edgeWall
            ? {
                passThrough: true as const,
                ...(plan.foundation && targetMap.heights[tile]! < plan.base
                  ? { passThroughBase: plan.base * Z_STEP }
                  : {}),
              }
            : {}),
        }));
        if (firstOccupancyBlocker(candidates, baseOccupancies)) ok = false;
      }
    }

    if (
      ok &&
      typeof plan !== 'number' &&
      placeScenery(
        targetMap,
        x,
        y,
        s.item,
        s.rotation,
        explicitZ,
        s.signText,
        world.editorMode,
        s.primaryColour ?? 0,
        s.secondaryColour ?? 0,
        zeroClearance,
      )
    ) {
      const cost = freeBuild ? 0 : def.priceCents;
      totalCostCents += cost;
      placeableCount++;
      sceneryResults[idx] = {
        dx: s.dx,
        dy: s.dy,
        x,
        y,
        baseLevel: plan.base,
        item: s.item,
        rotation: s.rotation,
        ...(s.primaryColour ? { primaryColour: s.primaryColour } : {}),
        ...(s.secondaryColour ? { secondaryColour: s.secondaryColour } : {}),
        ok: true,
        costCents: cost,
      };
    } else {
      blockedCount++;
      const fallbackBase =
        explicitZ ??
        (targetMap.inBounds(x, y)
          ? targetMap.heights[targetMap.index(x, y)]!
          : Math.max(0, targetZ));
      sceneryResults[idx] = {
        dx: s.dx,
        dy: s.dy,
        x,
        y,
        baseLevel: Math.max(0, fallbackBase),
        item: s.item,
        rotation: s.rotation,
        ...(s.primaryColour ? { primaryColour: s.primaryColour } : {}),
        ...(s.secondaryColour ? { secondaryColour: s.secondaryColour } : {}),
        ok: false,
        costCents: 0,
      };
    }
  }

  const canAfford = freeBuild || world.economy.cash >= totalCostCents;
  return {
    originX,
    originY,
    verticalOffset,
    width: blueprint.width,
    height: blueprint.height,
    paths: pathResults,
    scenery: sceneryResults,
    totalCostCents,
    placeableCount,
    blockedCount,
    canAfford,
  };
}

/** Previews stamping `blueprint` at `(originX, originY)` without modifying `world`. */
export function previewAreaBlueprint(
  world: World,
  originX: number,
  originY: number,
  verticalOffset: number,
  blueprint: AreaBlueprint,
): BlueprintPreview {
  const clone = world.map.clone();
  return executeBlueprintOnMap(
    world,
    clone,
    originX | 0,
    originY | 0,
    verticalOffset | 0,
    blueprint,
  );
}

/**
 * Atomically stamps `blueprint` onto `world.map` and charges the total cost once.
 * Dry-runs first on a cloned map so insufficient funds or zero placeable items leave the park
 * completely untouched and report crisp UI feedback.
 */
export function applyAreaBlueprint(
  world: World,
  originX: number,
  originY: number,
  verticalOffset: number,
  blueprint: AreaBlueprint,
): boolean {
  const ox = originX | 0;
  const oy = originY | 0;
  const vo = verticalOffset | 0;
  const dryRun = previewAreaBlueprint(world, ox, oy, vo, blueprint);
  if (dryRun.placeableCount === 0) {
    reportFeedback(
      world.feedback,
      FeedbackDomain.Path,
      PathResult.Blocked,
      world.map.inBounds(ox, oy) ? world.map.index(ox, oy) : -1,
    );
    return false;
  }
  if (!dryRun.canAfford) {
    reportFeedback(
      world.feedback,
      FeedbackDomain.Path,
      PathResult.InsufficientFunds,
      world.map.inBounds(ox, oy) ? world.map.index(ox, oy) : -1,
    );
    return false;
  }
  const applied = executeBlueprintOnMap(world, world.map, ox, oy, vo, blueprint);
  if (!world.editorMode && !world.cheats.noMoney && applied.totalCostCents > 0) {
    post(world.economy, LedgerCategory.Landscaping, -applied.totalCostCents);
  }
  if (applied.placeableCount > 0 && world.scenario.zoo?.enabled) {
    const hasZooTrigger = applied.scenery.some(
      (s) =>
        s.ok &&
        (SCENERY_BY_ID[s.item]?.edgeWall ||
          s.item === SceneryItem.AviaryMeshCanopy ||
          s.item === SceneryItem.WaterFilter ||
          s.item === SceneryItem.AquariumBleachers ||
          s.item === SceneryItem.KeeperTalkPodium ||
          s.item === SceneryItem.MarineShowPodium),
    );
    if (hasZooTrigger || applied.paths.some((p) => p.ok)) {
      refreshExhibits(world, true);
      syncKeeperTalkPodiums(world, true);
      syncMarineShowPodiums(world, true);
    }
  }
  return applied.placeableCount > 0;
}
