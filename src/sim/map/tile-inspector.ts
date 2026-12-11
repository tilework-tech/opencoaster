import type { MapData } from '../../render/renderer';
import type { Snapshot } from '../../worker/snapshot';
import { RideInfo, RIDE_INFO_STRIDE, SNAPSHOT_STRIDE } from '../../worker/snapshot';
import { trackDirection, trackPieceType } from '../../worker/track-metadata';
import { TILE_UNITS, Z_STEP } from '../core/constants';
import { FeedbackDomain, reportFeedback } from '../core/feedback';
import type { World } from '../core/world';
import { LedgerCategory, post } from '../economy/ledger';
import { RIDE_CATALOG, type RideType } from '../rides/ride-types';
import { exceedsHeightCap, heightCapDetail, treesProtected } from '../scenario/restrictions';
import { PIECES_BY_ID } from '../track/catalog';
import { readoptEnclosedAnimals } from '../zoo/animal-system';
import { drainUncontainedTankWater } from '../zoo/aquarium';
import {
  barrierCondition,
  barrierDefinition,
  barrierIsGate,
  gateIsOpen,
  isWatertightBarrierData,
} from '../zoo/barriers';
import { refreshExhibits } from '../zoo/exhibits';
import { syncKeeperTalkPodiums } from '../zoo/keeper-talks';
import { syncMarineShowPodiums } from '../zoo/marine-shows';
import { LandResult } from './land-tool';
import { firstOccupancyBlocker, worldOccupancies } from './occupancy';
import type { OccupancyVolume } from './occupancy';
import { recomputePathEdges, removePath } from './paths';
import {
  isRideOnlyScenery,
  isSceneryAnchor,
  isTreeScenery,
  placeScenery,
  planSceneryPlacement,
  SCENERY_BY_ID,
  sceneryFootprint,
  SceneryItem,
  sceneryObjectCells,
  SceneryResult,
  sceneryTileSupportLevel,
} from './scenery';
import { SCENERY_COLOURS, unpackSceneryPrimary, unpackScenerySecondary } from './scenery-colours';
import { pathSurfaceAppearance, terrainMaterial } from './styles';
import {
  EDGE_CORNERS,
  ElementType,
  MAX_ELEMENT_BASE,
  OWNED,
  PATH_BOARDING_MARKS,
  PATH_DONATION_BOX,
  PATH_INFO_SIGN,
  PATH_QUEUE_TV,
  PATH_REFUND_CENTS,
  PathFlag,
  RIGHTS_OWNED,
  SLOPE_DIR_SHIFT,
  type TileMap,
} from './tile-map';

export type TileInspectorEditAction = 'nudgeUp' | 'nudgeDown' | 'rotate' | 'delete';

export interface TileElementTarget {
  kind: 'scenery' | 'barrier' | 'path';
  /** Anchor tile coordinates of the element. */
  x: number;
  y: number;
  /** Current base elevation level of the element. */
  base: number;
  /** Scenery item ID for `kind === 'scenery'`. */
  item?: number;
  /** Quarter-turn facing / edge (0–3) to disambiguate elements sharing a tile and base. */
  facing?: number;
}

export interface TileInspectorEditCommand {
  type: 'editTileElement';
  action: TileInspectorEditAction;
  target: TileElementTarget;
}

export interface InspectedTileElement {
  /** Stable UI selection key for this row. */
  key: string;
  category:
    'surface' | 'path' | 'track' | 'small-scenery' | 'large-scenery' | 'wall' | 'roof' | 'barrier';
  typeLabel: string;
  name: string;
  /** Base height level (may be fractional `.5` for track half-steps). */
  base: number;
  /** Exclusive top height level. */
  top: number;
  /** Integer level copied to Scenery Tool when Copy Height is pressed. */
  copyHeight: number;
  facingLabel: string;
  detail?: string;
  target?: TileElementTarget;
  canNudgeUp: boolean;
  canNudgeDown: boolean;
  canRotate: boolean;
  canDelete: boolean;
  editDisabledReason?: string;
}

const CARDINAL_FACING = ['East (0°)', 'South (90°)', 'West (180°)', 'North (270°)'] as const;
const EDGE_LABEL = ['East edge', 'South edge', 'West edge', 'North edge'] as const;
const TRACK_HEADINGS = ['E', 'S', 'W', 'N', 'SE', 'SW', 'NW', 'NE'] as const;

function rotateOffset(x: number, y: number, dir: number): [number, number] {
  switch (dir & 3) {
    case 0:
      return [x, y];
    case 1:
      return [-y, x];
    case 2:
      return [-x, -y];
    default:
      return [y, -x];
  }
}

function pathEdgesLabel(flags: number): string {
  const mask = (flags & PathFlag.Edges) | ((flags & PathFlag.Forced) >> 4);
  const dirs: string[] = [];
  if (mask & 8) dirs.push('N');
  if (mask & 1) dirs.push('E');
  if (mask & 2) dirs.push('S');
  if (mask & 4) dirs.push('W');
  return dirs.length > 0 ? dirs.join('/') : 'Isolated';
}

function pathAdditionLabel(flags: number, data: number): string | null {
  if (flags & PathFlag.Bin) return 'Bin';
  if (flags & PathFlag.Bench) return 'Bench';
  if (flags & PathFlag.Shelter) return 'Shelter';
  if (flags & PathFlag.Lamp) return 'Lamp';
  if (data & PATH_QUEUE_TV) return 'Queue TV';
  if (data & PATH_DONATION_BOX) return 'Donation Box';
  if (data & PATH_INFO_SIGN) return 'Info Sign';
  return null;
}

/**
 * Enumerates every element stacked on tile `(tx, ty)` in bottom-to-top elevation order:
 * Surface/Water, Footpaths/Bridges/Queues, Track segments, Small/Large Scenery, Walls/Barriers/Gates,
 * and Roofs. Pure read-only helper safe for UI rendering.
 */
export function inspectTileElements(
  map: MapData,
  snapshot: Snapshot | null,
  tx: number,
  ty: number,
): InspectedTileElement[] {
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return [];
  const index = ty * map.width + tx;
  const ground = map.heights[index] ?? 0;
  const slope = map.slope[index] ?? 0;
  const water = map.waterLevel?.[index] ?? 0;
  const ownership = map.ownership?.[index];
  const buildable = ownership === undefined || (ownership & (OWNED | RIGHTS_OWNED)) !== 0;

  const elements: InspectedTileElement[] = [];

  // 1. Surface / Water base row
  const terrainId = map.terrain?.[index] ?? 0;
  const material = terrainMaterial(terrainId);
  const topGround = ground + (slope ? 1 : 0);
  const hasWater = water > ground;
  elements.push({
    key: `surface:${tx}:${ty}`,
    category: 'surface',
    typeLabel: hasWater ? 'Surface / Water' : 'Surface',
    name: hasWater ? `${material.label} · Water Z ${water}` : material.label,
    base: ground,
    top: hasWater ? Math.max(topGround, water) : topGround,
    copyHeight: hasWater ? water : topGround,
    facingLabel: slope ? `Sloped (${slope.toString(2).padStart(4, '0')})` : 'Flat',
    detail: buildable ? 'Owned' : 'Unowned',
    canNudgeUp: false,
    canNudgeDown: false,
    canRotate: false,
    canDelete: false,
    editDisabledReason: 'Use the Land or Water tool to edit terrain.',
  });

  // 2. Footpaths, queues, ramps, and elevated bridges
  const paths = map.pathElements;
  const pathCount = Math.min(map.pathCount ?? 0, paths ? paths.length / 6 : 0);
  if (paths) {
    for (let i = 0; i < pathCount; i++) {
      const o = i * 6;
      if (paths[o] !== tx || paths[o + 1] !== ty) continue;
      const base = paths[o + 2]!;
      const flags = paths[o + 3]!;
      const data = paths[o + 4]!;
      const styleByte = paths[o + 5]!;
      const isQueue = (flags & PathFlag.Queue) !== 0;
      const isSloped = (flags & PathFlag.Sloped) !== 0;
      const slopeDir = isSloped ? (flags & PathFlag.SlopeDir) >> SLOPE_DIR_SHIFT : -1;
      const isBoarding = (data & PATH_BOARDING_MARKS) !== 0;
      const isBridge = base > ground;
      const style = pathSurfaceAppearance(styleByte, isQueue);
      const addition = pathAdditionLabel(flags, data);
      const kindLabel = isBoarding
        ? 'Boarding Path'
        : isQueue
          ? 'Queue Path'
          : isBridge
            ? 'Elevated Path'
            : 'Footpath';
      const detailParts: string[] = [style.label];
      if (addition) detailParts.push(addition);
      if (isBoarding) detailParts.push('Ride gate');
      const canEdit = buildable && !isBoarding;
      elements.push({
        key: `path:${tx}:${ty}:${base}:${i}`,
        category: 'path',
        typeLabel: kindLabel,
        name: detailParts.join(' · '),
        base,
        top: base + (isSloped ? 4 : 3),
        copyHeight: base,
        facingLabel: isSloped ? `Ramp ↑ ${EDGE_LABEL[slopeDir] ?? ''}` : pathEdgesLabel(flags),
        target: { kind: 'path', x: tx, y: ty, base },
        canNudgeUp: canEdit && base < MAX_ELEMENT_BASE,
        canNudgeDown: canEdit && base > ground,
        canRotate: canEdit && isSloped,
        canDelete: canEdit,
        editDisabledReason: !buildable
          ? 'Tile is outside owned land.'
          : isBoarding
            ? 'Ride entrance/exit paths are managed from the Ride window.'
            : undefined,
      });
    }
  }

  // 3. Track segments covering (tx, ty)
  if (snapshot && snapshot.tracks.count > 0) {
    const rideNames = new Map<number, string>();
    for (let i = 0; i < snapshot.rides.count; i++) {
      const o = i * RIDE_INFO_STRIDE;
      const id = snapshot.rideInfo[o + RideInfo.Id]!;
      const type = snapshot.rideInfo[o + RideInfo.Type]! as RideType;
      const def = RIDE_CATALOG[type];
      if (def) rideNames.set(id, `${def.name} ${id + 1}`);
    }
    const data = snapshot.tracks.data;
    for (let i = 0; i < snapshot.tracks.count; i++) {
      const o = i * SNAPSHOT_STRIDE;
      const ax = Math.floor(data[o]! / TILE_UNITS);
      const ay = Math.floor(data[o + 1]! / TILE_UNITS);
      const worldZ = data[o + 2]!;
      const meta = data[o + 3]!;
      const pieceType = trackPieceType(meta);
      const dir = trackDirection(meta);
      const rideId = meta >>> 16;
      const def = PIECES_BY_ID[pieceType];
      if (!def) continue;
      for (const cell of def.footprint) {
        const [dx, dy] = rotateOffset(cell.i, cell.j, dir);
        if (ax + dx !== tx || ay + dy !== ty) continue;
        const baseLevels = (worldZ + cell.zMin) / Z_STEP;
        const clearLevels = (worldZ + cell.zMax) / Z_STEP + 3;
        const rideName = rideNames.get(rideId) ?? `Ride ${rideId + 1}`;
        elements.push({
          key: `track:${rideId}:${i}:${cell.i}:${cell.j}`,
          category: 'track',
          typeLabel: def.shape === 'station' ? 'Station Track' : 'Track',
          name: `${rideName} · ${def.name}`,
          base: baseLevels,
          top: clearLevels,
          copyHeight: Math.max(0, Math.min(MAX_ELEMENT_BASE, Math.round(baseLevels))),
          facingLabel: TRACK_HEADINGS[dir & 7] ?? 'E',
          canNudgeUp: false,
          canNudgeDown: false,
          canRotate: false,
          canDelete: false,
          editDisabledReason: 'Edit track pieces from Coaster Construction to preserve continuity.',
        });
        break;
      }
    }
  }

  // 4. Scenery, walls/fences, roofs, and Zoo barriers/gates
  const scenery = map.sceneryElements;
  const sceneryCount = Math.min(map.sceneryCount ?? 0, scenery ? scenery.length / 5 : 0);
  if (scenery) {
    for (let i = 0; i < sceneryCount; i++) {
      const o = i * 5;
      const sx = scenery[o]!;
      const sy = scenery[o + 1]!;
      const base = scenery[o + 2]!;
      const flags = scenery[o + 3]!;
      const rawId = scenery[o + 4]!;
      const facing = flags & 3;

      if (rawId < 0) {
        // Zoo barrier / keeper gate
        if (sx !== tx || sy !== ty) continue;
        const data = -rawId - 1;
        const def = barrierDefinition(data);
        if (!def) continue;
        const isGate = barrierIsGate(data);
        const open = isGate && gateIsOpen(data);
        const cond = barrierCondition(data);
        const detail = `${cond}% intact${isGate ? (open ? ' · Open' : ' · Closed') : ''}`;
        elements.push({
          key: `barrier:${sx}:${sy}:${base}:${facing}:${i}`,
          category: 'barrier',
          typeLabel: isGate ? 'Keeper Gate' : 'Zoo Barrier',
          name: def.name,
          base,
          top: base + def.height,
          copyHeight: base,
          facingLabel: EDGE_LABEL[facing] ?? 'East edge',
          detail,
          target: { kind: 'barrier', x: sx, y: sy, base, facing },
          canNudgeUp: buildable && base < MAX_ELEMENT_BASE,
          canNudgeDown: buildable && base > ground,
          canRotate: buildable,
          canDelete: buildable,
          editDisabledReason: buildable ? undefined : 'Tile is outside owned land.',
        });
        continue;
      }

      const item = rawId as SceneryItem;
      const def = SCENERY_BY_ID[item];
      if (!def) continue;

      let coversTile = sx === tx && sy === ty;
      if (!coversTile && def.footprint) {
        for (const [dx, dy] of sceneryFootprint(def, facing)) {
          if (sx + dx === tx && sy + dy === ty) {
            coversTile = true;
            break;
          }
        }
      }
      if (!coversTile) continue;

      const isLarge = def.footprint !== undefined;
      const category = def.roof
        ? 'roof'
        : def.edgeWall
          ? 'wall'
          : isLarge
            ? 'large-scenery'
            : 'small-scenery';
      const typeLabel = def.roof
        ? 'Roof'
        : def.edgeWall
          ? 'Wall / Fence'
          : isLarge
            ? 'Large Scenery'
            : 'Small Scenery';
      const colourByte = map.sceneryColours?.[i] ?? 0;
      const primary = unpackSceneryPrimary(colourByte);
      const secondary = unpackScenerySecondary(colourByte);
      const detailParts: string[] = [];
      if (def.passThrough) detailParts.push('Pass-through');
      if (primary > 0) detailParts.push(SCENERY_COLOURS[primary]!.name);
      if (secondary > 0) detailParts.push(`2nd ${SCENERY_COLOURS[secondary]!.name}`);
      const signText = map.scenerySignText?.[i];
      if (signText) detailParts.push(`"${signText}"`);
      if (isLarge && (sx !== tx || sy !== ty)) detailParts.push(`Anchor (${sx}, ${sy})`);

      const rideOnly = isRideOnlyScenery(item);
      const canEdit = buildable && !rideOnly;
      const anchorIndex = sy * map.width + sx;
      const minSupport = sceneryTileSupportLevel(
        def,
        map.heights[anchorIndex] ?? ground,
        map.slope[anchorIndex] ?? 0,
        facing,
      );

      elements.push({
        key: `scenery:${sx}:${sy}:${base}:${item}:${facing}:${i}`,
        category,
        typeLabel,
        name: def.name,
        base,
        top: base + Math.max(1, def.height),
        copyHeight: base,
        facingLabel: def.edgeWall
          ? (EDGE_LABEL[facing] ?? 'East edge')
          : (CARDINAL_FACING[facing] ?? 'East (0°)'),
        detail: detailParts.length > 0 ? detailParts.join(' · ') : undefined,
        target: { kind: 'scenery', x: sx, y: sy, base, item, facing },
        canNudgeUp: canEdit && base < MAX_ELEMENT_BASE,
        canNudgeDown: canEdit && base > minSupport,
        canRotate: canEdit,
        canDelete: canEdit,
        editDisabledReason: !buildable
          ? 'Tile is outside owned land.'
          : rideOnly
            ? 'Ride-owned maze pieces are edited from the Maze tool.'
            : undefined,
      });
    }
  }

  // Sort stack: surface always first, then ascending base height, then category order
  const order: Record<InspectedTileElement['category'], number> = {
    surface: 0,
    path: 1,
    track: 2,
    barrier: 3,
    wall: 4,
    'small-scenery': 5,
    'large-scenery': 6,
    roof: 7,
  };
  elements.sort((a, b) => {
    if (a.category === 'surface') return -1;
    if (b.category === 'surface') return 1;
    if (a.base !== b.base) return a.base - b.base;
    return order[a.category] - order[b.category];
  });

  return elements;
}

function findMatchingScenery(map: TileMap, target: TileElementTarget): number {
  const tile = map.index(target.x, target.y);
  for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
    const type = map.elType[e];
    if (type !== ElementType.SmallScenery && type !== ElementType.LargeScenery) continue;
    if (!isSceneryAnchor(type, map.elFlags[e])) continue;
    if (map.elBase[e] !== target.base) continue;
    if (target.item !== undefined && map.elData[e] !== target.item) continue;
    if (target.facing !== undefined && (map.elFlags[e] & 3) !== (target.facing & 3)) continue;
    return e;
  }
  return -1;
}

function findMatchingBarrier(map: TileMap, target: TileElementTarget): number {
  const tile = map.index(target.x, target.y);
  for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
    if (map.elType[e] !== ElementType.Wall) continue;
    if (map.elBase[e] !== target.base) continue;
    if (!barrierDefinition(map.elData[e])) continue;
    if (target.facing !== undefined && (map.elFlags[e] & 3) !== (target.facing & 3)) continue;
    return e;
  }
  return -1;
}

function findMatchingPath(map: TileMap, target: TileElementTarget): number {
  const tile = map.index(target.x, target.y);
  return map.pathElement(tile, target.base);
}

function syncZooAfterSceneryEdit(w: World, item: SceneryItem, edgeWall?: boolean): void {
  if (!w.scenario.zoo?.enabled) return;
  if (
    edgeWall ||
    item === SceneryItem.AviaryMeshCanopy ||
    item === SceneryItem.WaterFilter ||
    item === SceneryItem.AquariumBleachers
  ) {
    refreshExhibits(w, true);
    if (edgeWall) readoptEnclosedAnimals(w);
  }
  if (item === SceneryItem.KeeperTalkPodium) syncKeeperTalkPodiums(w, true);
  if (item === SceneryItem.MarineShowPodium || item === SceneryItem.AquariumBleachers) {
    syncMarineShowPodiums(w, true);
  }
}

/**
 * Applies a safe Tile Inspector action (nudge height up/down, rotate, or delete) to a single
 * element on the map. Rolls back atomically if placement constraints, height caps, or occupancy
 * collisions reject the edit, and re-validates Zoo exhibits when a barrier/wall changes.
 */
export function applyTileElementEdit(w: World, cmd: TileInspectorEditCommand): boolean {
  const m = w.map;
  const zeroClearance = w.cheats.zeroClearance;
  const { action, target } = cmd;
  if (!Number.isInteger(target.x) || !Number.isInteger(target.y) || !m.inBounds(target.x, target.y))
    return false;
  const tile = m.index(target.x, target.y);
  if (!m.canBuild(tile)) return false;

  if (target.kind === 'scenery') {
    const element = findMatchingScenery(m, target);
    if (element < 0) return false;
    const item = m.elData[element] as SceneryItem;
    const def = SCENERY_BY_ID[item];
    if (!def || isRideOnlyScenery(item)) return false;
    const cells = sceneryObjectCells(m, tile, element);
    if (cells.length === 0 || cells.some(([memberTile]) => !m.canBuild(memberTile))) return false;

    const oldBase = m.elBase[element]!;
    const oldRotation = m.elFlags[element]! & 3;
    const oldColour = m.pathStyle[element] ?? 0;
    const oldPrimary = unpackSceneryPrimary(oldColour);
    const oldSecondary = unpackScenerySecondary(oldColour);
    const oldSign = m.scenerySignText.get(element);

    if (action === 'delete') {
      if (treesProtected(w) && isTreeScenery(item)) {
        reportFeedback(w.feedback, FeedbackDomain.Clear, LandResult.TreesProtected, tile);
        return false;
      }
      for (const [memberTile, member] of cells) m.removeElement(memberTile, member);
      if (def.removalPriceCents > 0 && w.economy.cash >= def.removalPriceCents) {
        post(w.economy, LedgerCategory.Landscaping, -def.removalPriceCents);
      }
      syncZooAfterSceneryEdit(w, item, def.edgeWall);
      return true;
    }

    const nextBase =
      action === 'nudgeUp' ? oldBase + 1 : action === 'nudgeDown' ? oldBase - 1 : oldBase;
    const nextRotation = action === 'rotate' ? (oldRotation + 1) & 3 : oldRotation;

    // Save cell records so we can restore atomically on refusal.
    const saved = cells.map(([memberTile, member]) => ({
      tile: memberTile,
      type: m.elType[member] as ElementType,
      base: m.elBase[member]!,
      clear: m.elClear[member]!,
      flags: m.elFlags[member]!,
      data: m.elData[member]!,
      pathStyle: m.pathStyle[member]!,
      sign: m.scenerySignText.get(member),
    }));
    const restore = (): void => {
      for (const rec of saved) {
        const el = m.addElement(rec.tile, rec.type, rec.base, rec.clear, rec.flags, rec.data);
        if (el >= 0) {
          m.pathStyle[el] = rec.pathStyle;
          if (rec.sign !== undefined) m.scenerySignText.set(el, rec.sign);
        }
      }
    };

    for (const [memberTile, member] of cells) m.removeElement(memberTile, member);

    const plan = planSceneryPlacement(
      m,
      target.x,
      target.y,
      item,
      nextRotation,
      nextBase,
      w.editorMode,
      zeroClearance,
    );
    if (typeof plan === 'number') {
      restore();
      return false;
    }
    const topWorld = plan.clear * Z_STEP;
    if (!isTreeScenery(item) && plan.tiles.some((t) => exceedsHeightCap(w, t, topWorld))) {
      restore();
      reportFeedback(
        w.feedback,
        FeedbackDomain.Clear,
        SceneryResult.HeightLimit,
        tile,
        heightCapDetail(w),
      );
      return false;
    }
    const candidates: OccupancyVolume[] = plan.tiles.map((t) => ({
      tileX: t % m.width,
      tileY: Math.floor(t / m.width),
      base: (plan.foundation ? m.heights[t]! : plan.base) * Z_STEP,
      clearance: topWorld,
      kind: def.edgeWall ? 'wall' : 'scenery',
      name: def.name,
      edgeMask: def.edgeWall ? 1 << nextRotation : undefined,
      ...(def.passThrough && !def.edgeWall
        ? {
            passThrough: true as const,
            ...(plan.foundation && m.heights[t]! < plan.base
              ? { passThroughBase: plan.base * Z_STEP }
              : {}),
          }
        : {}),
    }));
    if (!zeroClearance && firstOccupancyBlocker(candidates, worldOccupancies(w))) {
      restore();
      return false;
    }
    if (
      !placeScenery(
        m,
        target.x,
        target.y,
        item,
        nextRotation,
        nextBase,
        oldSign,
        w.editorMode,
        oldPrimary,
        oldSecondary,
        zeroClearance,
      )
    ) {
      restore();
      return false;
    }
    syncZooAfterSceneryEdit(w, item, def.edgeWall);
    return true;
  }

  if (target.kind === 'barrier') {
    const element = findMatchingBarrier(m, target);
    if (element < 0) return false;
    const data = m.elData[element]!;
    const def = barrierDefinition(data);
    if (!def) return false;
    const wasWatertight = isWatertightBarrierData(data);
    const oldBase = m.elBase[element]!;
    const oldClear = m.elClear[element]!;
    const span = Math.max(1, oldClear - oldBase);
    const oldFlags = m.elFlags[element]!;
    const oldEdge = oldFlags & 3;
    const slopeBits = oldFlags & ~3;

    const oldNeighbor = m.neighbor(tile, oldEdge);
    const waterSeeds = oldNeighbor >= 0 ? [tile, oldNeighbor] : [tile];

    if (action === 'delete') {
      m.removeElement(tile, element);
      if (wasWatertight) drainUncontainedTankWater(w, waterSeeds);
      refreshExhibits(w);
      return true;
    }

    const nextBase =
      action === 'nudgeUp' ? oldBase + 1 : action === 'nudgeDown' ? oldBase - 1 : oldBase;
    const nextEdge = action === 'rotate' ? (oldEdge + 1) & 3 : oldEdge;
    const [c0, c1] = EDGE_CORNERS[nextEdge]!;
    const edgeGround = Math.min(
      m.cornerHeight(target.x, target.y, c0),
      m.cornerHeight(target.x, target.y, c1),
    );
    const nextClear = nextBase + span;
    if (nextBase < edgeGround || nextBase > MAX_ELEMENT_BASE) return false;
    if (exceedsHeightCap(w, tile, nextClear * Z_STEP)) return false;

    m.removeElement(tile, element);
    const restore = (): void => {
      m.addElement(tile, ElementType.Wall, oldBase, oldClear, oldFlags, data);
    };

    const neighbor = m.neighbor(tile, nextEdge);
    if (
      m.wallOnEdge(tile, nextEdge, nextBase, nextClear) ||
      (neighbor >= 0 && m.wallOnEdge(neighbor, nextEdge ^ 2, nextBase, nextClear))
    ) {
      restore();
      return false;
    }
    const candidate: OccupancyVolume = {
      tileX: target.x,
      tileY: target.y,
      base: nextBase * Z_STEP,
      clearance: nextClear * Z_STEP,
      kind: 'wall',
      name: def.name,
      edgeMask: 1 << nextEdge,
    };
    if (!zeroClearance && firstOccupancyBlocker([candidate], worldOccupancies(w))) {
      restore();
      return false;
    }
    const added = m.addElement(
      tile,
      ElementType.Wall,
      nextBase,
      nextClear,
      slopeBits | nextEdge,
      data,
    );
    if (added < 0) {
      restore();
      return false;
    }
    if (wasWatertight) drainUncontainedTankWater(w, waterSeeds);
    refreshExhibits(w);
    readoptEnclosedAnimals(w);
    return true;
  }

  if (target.kind === 'path') {
    const element = findMatchingPath(m, target);
    if (element < 0) return false;
    const data = m.elData[element]!;
    if ((data & PATH_BOARDING_MARKS) !== 0) return false;

    if (action === 'delete') {
      if (!removePath(m, { x: target.x, y: target.y, z: target.base })) return false;
      post(w.economy, LedgerCategory.Landscaping, PATH_REFUND_CENTS);
      refreshExhibits(w);
      return true;
    }

    const oldBase = m.elBase[element]!;
    const oldClear = m.elClear[element]!;
    const span = Math.max(1, oldClear - oldBase);
    const oldFlags = m.elFlags[element]!;
    const oldStyle = m.pathStyle[element]!;
    const isSloped = (oldFlags & PathFlag.Sloped) !== 0;

    if (action === 'rotate') {
      if (!isSloped) return false;
      const nextDir = (((oldFlags & PathFlag.SlopeDir) >> SLOPE_DIR_SHIFT) + 1) & 3;
      m.elFlags[element] = (oldFlags & ~PathFlag.SlopeDir) | (nextDir << SLOPE_DIR_SHIFT);
      recomputePathEdges(m, tile);
      m.pathVersion++;
      m.revision++;
      return true;
    }

    const nextBase = action === 'nudgeUp' ? oldBase + 1 : oldBase - 1;
    const nextClear = nextBase + span;
    const minGround = m.heights[tile]!;
    if (nextBase < minGround || nextBase > MAX_ELEMENT_BASE) return false;
    const topCap = (nextBase + (isSloped ? 1 : 0)) * Z_STEP;
    if (exceedsHeightCap(w, tile, topCap)) return false;

    m.removeElement(tile, element);
    const restore = (): void => {
      const el = m.addElement(tile, ElementType.Path, oldBase, oldClear, oldFlags, data);
      if (el >= 0) m.pathStyle[el] = oldStyle;
      recomputePathEdges(m, tile);
    };

    const candidate: OccupancyVolume = {
      tileX: target.x,
      tileY: target.y,
      base: nextBase * Z_STEP,
      clearance: nextClear * Z_STEP,
      kind: (oldFlags & PathFlag.Queue) !== 0 ? 'queue' : 'path',
      name: (oldFlags & PathFlag.Queue) !== 0 ? 'Queue path' : 'Path',
      levelCrossing: (oldFlags & (PathFlag.Queue | PathFlag.Sloped)) === 0,
    };
    if (!zeroClearance && firstOccupancyBlocker([candidate], worldOccupancies(w))) {
      restore();
      return false;
    }
    const added = m.addElement(
      tile,
      ElementType.Path,
      nextBase,
      nextClear,
      oldFlags & ~PathFlag.Edges,
      data,
    );
    if (added < 0) {
      restore();
      return false;
    }
    m.pathStyle[added] = oldStyle;
    recomputePathEdges(m, tile);
    m.pathVersion++;
    m.revision++;
    refreshExhibits(w);
    return true;
  }

  return false;
}
