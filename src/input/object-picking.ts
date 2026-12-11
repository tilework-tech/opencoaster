import { stallFloorLevel } from '../sim/rides/stall-front';
import { rideFootprintContains } from '../sim/rides/ride-footprint';
import { RIDE_CATALOG, RideType } from '../sim/rides/ride-types';
import {
  hasPathAddition,
  PathFlag,
  PATH_ADDITION_BROKEN,
  PATH_DONATION_BOX,
  PATH_INFO_SIGN,
  PATH_QUEUE_TV,
} from '../sim/map/tile-map';
import { type SceneryItem, SCENERY_BY_ID, isWallScenery } from '../sim/map/scenery';
import { TILE_UNITS, Z_STEP } from '../sim/core/constants';
import {
  RideFlag,
  RideInfo,
  RIDE_INFO_STRIDE,
  SNAPSHOT_STRIDE,
  guestRowHeading,
  guestRowState,
  isRidingGuestRow,
  type Snapshot,
} from '../worker/snapshot';
import { animalSpecies, animalSprite } from '../render/animal-art';
import { anchorKey } from '../render/depth-key';
import { guestRenderOffset, staffRowSpriteKey, walkingFrame } from '../render/people-art';
import { CoasterScene } from '../render/coaster-scene';
import type { CoasterPart } from '../render/coaster-scene';
import { RideCellScene, isSlicedRide } from '../render/ride-scene';
import { sceneryBox, pathAdditionBox, pathAdditionPlacements } from '../render/ground-anchor';
import {
  facilitySpriteKey,
  parkEntranceSpriteKey,
  pathAdditionSpriteName,
  rideHutPlacement,
  rideHutSpriteKey,
  rideStationTiles,
  rideSpriteFrame,
  rideSpriteKey,
  placedSceneryKey,
  sceneryDepthTile,
  sceneryDrawZ,
  scenerySpriteSlope,
  scenerySpriteFrame,
} from '../render/world-art';
import { project, rotateDirection, rotateTile } from '../render/projection';
import type { Camera, MapData } from '../render/renderer';
import type { SpritePages } from '../render/sprite-pages';
import {
  cutAwayLimit,
  isBaseAboveCutAway,
  isLevelAboveCutAway,
  isScenerySeeThrough,
} from '../render/view-visibility';

export interface SpritePickTarget {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  alphaWidth: number;
  alphaHeight: number;
  /** Row-major alpha values for the unscaled source sprite. */
  alpha: Uint8Array;
  /** Atlas sprite key the target was drawn from. */
  sprite?: string;
  /** Screen-space offset of the sprite's world anchor (its ground point) from x, y. */
  anchorX?: number;
  anchorY?: number;
  /** Atlas rectangle of the unscaled source sprite, for redrawing the object elsewhere. */
  source?: { image: CanvasImageSource; x: number; y: number; width: number; height: number };
}

export interface ObjectPickTarget extends SpritePickTarget {
  kind: 'ride' | 'guest' | 'staff' | 'animal' | 'park' | 'scenery' | 'path-addition';
  name: string;
  tileX: number;
  tileY: number;
  rideId?: number;
  /** Which part of a coaster the sprite shows, and the track piece of a rail or support sprite. */
  coasterPart?: CoasterPart;
  pieceId?: number;
  personId?: number;
  animalId?: number;
  sceneryIndex?: number;
  pathIndex?: number;
  state?: string;
  /** True when rendered translucent via a See-Through toggle (click-through in normal selection). */
  seeThrough?: boolean;
  sortDepth: number;
}

const MAX_ALPHA_CACHE_ENTRIES = 1024;
const alphaCache = new WeakMap<
  SpritePages,
  Map<string, { width: number; height: number; alpha: Uint8Array }>
>();
let alphaScratchCanvas: HTMLCanvasElement | null = null;
let alphaScratchCtx: CanvasRenderingContext2D | null = null;

function readSpriteAlpha(
  image: ImageBitmap,
  x: number,
  y: number,
  width: number,
  height: number,
): Uint8Array | null {
  if (!alphaScratchCanvas) {
    alphaScratchCanvas = document.createElement('canvas');
    alphaScratchCtx = alphaScratchCanvas.getContext('2d', { willReadFrequently: true });
  }
  const canvas = alphaScratchCanvas;
  const context = alphaScratchCtx;
  if (!context) return null;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  context.clearRect(0, 0, width, height);
  context.drawImage(image, x, y, width, height, 0, 0, width, height);
  const rgba = context.getImageData(0, 0, width, height).data;
  const alpha = new Uint8Array(width * height);
  for (let pixel = 0; pixel < alpha.length; pixel++) alpha[pixel] = rgba[pixel * 4 + 3]!;
  return alpha;
}

function guestSpriteIndex(tint: number, heading: number, frame: number, rotation: number): number {
  const direction =
    Number.isInteger(heading) && heading >= 0 && heading < 4
      ? rotateDirection(heading, rotation as 0 | 1 | 2 | 3)
      : 0;
  return 40 + (((tint % 8) + 8) % 8) * 16 + direction * 4 + (frame % 4);
}

/** Builds the shared alpha-mask pick list from the same world positions used by both renderers. */
export function buildObjectPickTargets(
  snapshot: Snapshot | null,
  map: MapData,
  camera: Camera,
  viewport: { width: number; height: number },
  atlas: SpritePages,
): ObjectPickTarget[] {
  const cache = alphaCache.get(atlas) ?? new Map();
  alphaCache.set(atlas, cache);
  const targets: ObjectPickTarget[] = [];
  const projected = new Float64Array(2);
  const visibility = camera.viewVisibility;
  const cutHeight = cutAwayLimit(visibility);
  const add = (
    key: string,
    worldX: number,
    worldY: number,
    worldZ: number,
    kind: ObjectPickTarget['kind'],
    name: string,
    tileX: number,
    tileY: number,
    sortDepth: number,
    meta: Partial<
      Pick<
        ObjectPickTarget,
        | 'id'
        | 'rideId'
        | 'coasterPart'
        | 'pieceId'
        | 'personId'
        | 'animalId'
        | 'sceneryIndex'
        | 'pathIndex'
        | 'state'
        | 'seeThrough'
      >
    > = {},
    boxed?: { width: number; height: number },
  ) => {
    const spriteName = key.split('#')[0]!;
    const entry = atlas.resolve(spriteName);
    if (!entry) return;
    const frameIndex = key.includes('#') ? Number(key.slice(key.lastIndexOf('#') + 1)) : 0;
    const frame = entry.frames[frameIndex] ?? entry.frames[0];
    const image = frame && atlas.pageImage(frame.page);
    if (!frame || !image) return;
    const cacheKey = `${frame.page}:${frame.x}:${frame.y}:${frame.width}:${frame.height}`;
    let mask = cache.get(cacheKey);
    if (!mask) {
      const alpha = readSpriteAlpha(image, frame.x, frame.y, frame.width, frame.height);
      if (!alpha) return;
      mask = { width: frame.width, height: frame.height, alpha };
      if (cache.size >= MAX_ALPHA_CACHE_ENTRIES) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      cache.set(cacheKey, mask);
    }
    project(worldX, worldY, worldZ, map.width, map.height, camera.rotation, projected);
    const anchorX = viewport.width / 2 + (projected[0]! - camera.x) * camera.zoom;
    const anchorY = viewport.height / 2 + (projected[1]! - camera.y) * camera.zoom;
    const pixelScale = entry.pixelScale ?? 1;
    const width = (boxed?.width ?? frame.width / pixelScale) * camera.zoom;
    const height = (boxed?.height ?? frame.height / pixelScale) * camera.zoom;
    const targetX = boxed
      ? anchorX - width / 2 + width * (0.5 - entry.anchor.x / frame.width)
      : anchorX - (entry.anchor.x / pixelScale) * camera.zoom;
    const targetY = boxed
      ? anchorY - (entry.anchor.y / frame.height) * height
      : anchorY - (entry.anchor.y / pixelScale) * camera.zoom;
    targets.push({
      id: `${kind}:${meta.rideId ?? meta.personId ?? meta.animalId ?? meta.sceneryIndex ?? meta.pathIndex ?? tileY * map.width + tileX}`,
      x: targetX,
      y: targetY,
      width,
      height,
      alphaWidth: mask.width,
      alphaHeight: mask.height,
      alpha: mask.alpha,
      sprite: key,
      anchorX: anchorX - targetX,
      anchorY: anchorY - targetY,
      source: { image, x: frame.x, y: frame.y, width: frame.width, height: frame.height },
      kind,
      name,
      tileX,
      tileY,
      sortDepth,
      ...meta,
    });
  };
  const depth = (tileX: number, tileY: number, z: number, offset = 0) => {
    const [rx, ry] = rotateTile(tileX, tileY, map.width, map.height, camera.rotation);
    return 2 * (rx + ry) - z + offset;
  };
  const groundZ = (x: number, y: number) => (map.heights[y * map.width + x] ?? 0) * Z_STEP;

  if (snapshot) {
    const rideTypes = new Map<number, RideType>();
    for (let i = 0; i < snapshot.rides.count; i++) {
      const offset = i * RIDE_INFO_STRIDE;
      const id = snapshot.rideInfo[offset + RideInfo.Id]!;
      const type = snapshot.rideInfo[offset + RideInfo.Type]! as RideType;
      const definition = RIDE_CATALOG[type];
      rideTypes.set(id, type);
      const x = snapshot.rideInfo[offset + RideInfo.RideX]!;
      const y = snapshot.rideInfo[offset + RideInfo.RideY]!;
      if (!definition || x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
      if (!definition.usesTrack && !isSlicedRide(type)) {
        const facility = ['shop', 'stall', 'facility'].includes(definition.category);
        const key = facility
          ? facilitySpriteKey(type, snapshot.rideInfo[offset + RideInfo.Dir]!, camera.rotation)
          : rideSpriteKey(type, camera.rotation);
        const tile = y * map.width + x;
        const level = Math.max(
          snapshot.rideInfo[offset + RideInfo.BaseLevel]!,
          facility ? stallFloorLevel(map.heights[tile]!, map.slope[tile]!) : map.heights[tile]!,
        );
        if (!isBaseAboveCutAway(level, cutHeight)) {
          add(
            `${key}#${rideSpriteFrame(snapshot.rideInfo[offset + RideInfo.Phase]!, snapshot.tick, atlas.resolve(key)?.frames.length ?? 1, snapshot.rideInfo[offset + RideInfo.PhaseProgress]!)}`,
            x * TILE_UNITS + 128,
            y * TILE_UNITS + 128,
            level * Z_STEP,
            'ride',
            definition.name,
            x,
            y,
            depth(x, y, level, 1),
            { rideId: id, ...(visibility?.seeThroughRides ? { seeThrough: true } : {}) },
          );
        }
      }
      const flags = snapshot.rideInfo[offset + RideInfo.Flags]!;
      for (const part of ['entrance', 'exit'] as const) {
        const placed = part === 'entrance' ? RideFlag.EntrancePlaced : RideFlag.ExitPlaced;
        if (!(flags & placed)) continue;
        const xField = part === 'entrance' ? RideInfo.EntranceX : RideInfo.ExitX;
        const yField = part === 'entrance' ? RideInfo.EntranceY : RideInfo.ExitY;
        const levelField =
          part === 'entrance' ? RideInfo.EntranceBaseLevel : RideInfo.ExitBaseLevel;
        const px = snapshot.rideInfo[offset + xField]!;
        const py = snapshot.rideInfo[offset + yField]!;
        if (px < 0 || py < 0 || px >= map.width || py >= map.height) continue;
        const hut = rideHutPlacement(
          map,
          type,
          x,
          y,
          snapshot.rideInfo[offset + RideInfo.Dir],
          px,
          py,
          part,
          snapshot.rideInfo[offset + RideInfo.MazeSize],
          type === RideType.Maze
            ? snapshot.mazeLayouts?.find((m) => m.rideId === id)?.tiles
            : undefined,
          undefined,
          definition.usesTrack ? rideStationTiles(snapshot.tracks, id) : undefined,
        );
        const key = rideHutSpriteKey(
          type,
          part,
          hut.facing,
          camera.rotation,
          snapshot.rideInfo[offset + RideInfo.StationStyle],
        );
        const hutLevel = Math.max(
          hut.level,
          snapshot.rideInfo[offset + levelField]!,
          map.heights[py * map.width + px]!,
        );
        if (isBaseAboveCutAway(hutLevel, cutHeight)) continue;
        add(
          key,
          px * TILE_UNITS + 128,
          py * TILE_UNITS + 128,
          hutLevel * Z_STEP,
          'ride',
          definition.name,
          px,
          py,
          depth(px, py, hutLevel, 2),
          { rideId: id, ...(visibility?.seeThroughRides ? { seeThrough: true } : {}) },
        );
      }
    }
    const rideCellScene = new RideCellScene();
    rideCellScene.build(snapshot, map, camera.rotation);
    for (let i = 0; i < rideCellScene.length; i++) {
      const item = rideCellScene.items[i]!;
      if (isLevelAboveCutAway(item.z / Z_STEP, cutHeight)) continue;
      const definition = RIDE_CATALOG[rideTypes.get(item.rideId)!];
      if (!definition) continue;
      const key = `${item.key}#${rideSpriteFrame(item.phase, snapshot.tick, atlas.resolve(item.key)?.frames.length ?? 1, item.phaseProgress)}`;
      const x = Math.floor(item.x / TILE_UNITS);
      const y = Math.floor(item.y / TILE_UNITS);
      add(key, item.x, item.y, item.z, 'ride', definition.name, x, y, item.depth, {
        id: `ride:${item.rideId}:${item.key}`,
        rideId: item.rideId,
        ...(visibility?.seeThroughRides ? { seeThrough: true } : {}),
      });
    }

    const coasterScene = new CoasterScene();
    coasterScene.build(snapshot, map, camera.rotation);
    const rideDefinitions = new Map<number, string>();
    for (let i = 0; i < snapshot.rides.count; i++) {
      const offset = i * RIDE_INFO_STRIDE;
      const definition = RIDE_CATALOG[snapshot.rideInfo[offset + RideInfo.Type]! as RideType];
      if (definition)
        rideDefinitions.set(snapshot.rideInfo[offset + RideInfo.Id]!, definition.name);
    }
    for (let i = 0; i < coasterScene.length; i++) {
      const item = coasterScene.items[i]!;
      if (isLevelAboveCutAway(item.z / Z_STEP, cutHeight)) continue;
      const name = rideDefinitions.get(item.rideId);
      const x = Math.floor(item.x / TILE_UNITS);
      const y = Math.floor(item.y / TILE_UNITS);
      if (!name || x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
      const seeThrough =
        Boolean(visibility?.seeThroughRides) ||
        (item.part === 'support' && Boolean(visibility?.seeThroughPathsAndSupports));
      add(item.key, item.x, item.y, item.z, 'ride', name, x, y, item.depth, {
        rideId: item.rideId,
        coasterPart: item.part,
        ...(item.pieceId >= 0 ? { pieceId: item.pieceId } : {}),
        ...(seeThrough ? { seeThrough: true } : {}),
      });
    }
    const gateX = snapshot.park.entranceX;
    const gateY = snapshot.park.entranceY;
    if (
      gateX >= 0 &&
      gateY >= 0 &&
      gateX < map.width &&
      gateY < map.height &&
      !isBaseAboveCutAway(map.heights[gateY * map.width + gateX]!, cutHeight)
    )
      add(
        parkEntranceSpriteKey(map, gateX, gateY, camera.rotation),
        gateX * TILE_UNITS + 128,
        gateY * TILE_UNITS + 128,
        groundZ(gateX, gateY),
        'park',
        'Park entrance',
        gateX,
        gateY,
        depth(gateX, gateY, map.heights[gateY * map.width + gateX]!, 2),
      );

    if (!visibility?.hideGuestsAndStaff) {
      const guestOffset = new Float64Array(2);
      for (let i = 0; i < snapshot.guests.count; i++) {
        const o = i * SNAPSHOT_STRIDE;
        const metadata = snapshot.guests.data[o + 3]!;
        if (isRidingGuestRow(metadata)) continue;
        const id = snapshot.guestIds[i]!;
        guestRenderOffset(id, metadata, guestOffset);
        const x = snapshot.guests.data[o]! + guestOffset[0]!;
        const y = snapshot.guests.data[o + 1]! + guestOffset[1]!;
        const z = snapshot.guests.data[o + 2]!;
        if (isLevelAboveCutAway(z / Z_STEP, cutHeight)) continue;
        const tileX = Math.floor(x / TILE_UNITS);
        const tileY = Math.floor(y / TILE_UNITS);
        add(
          `people/guest-walk#${guestSpriteIndex(metadata & 0xff, guestRowHeading(metadata), snapshot.tick >>> 2, camera.rotation) - 40}`,
          x,
          y,
          z,
          'guest',
          `Guest ${id}`,
          tileX,
          tileY,
          depth(tileX, tileY, z / Z_STEP),
          { personId: id, state: String(guestRowState(metadata)) },
        );
      }
      for (let i = 0; i < snapshot.staff.count; i++) {
        const o = i * SNAPSHOT_STRIDE;
        const metadata = snapshot.staff.data[o + 3]!;
        const x = snapshot.staff.data[o]!;
        const y = snapshot.staff.data[o + 1]!;
        const z = snapshot.staff.data[o + 2]!;
        if (isLevelAboveCutAway(z / Z_STEP, cutHeight)) continue;
        const tileX = Math.floor(x / TILE_UNITS);
        const tileY = Math.floor(y / TILE_UNITS);
        const id = snapshot.staffIds[i]!;
        const kind = metadata & 0xff;
        const key = staffRowSpriteKey(metadata, camera.rotation);
        add(
          `${key}#${walkingFrame(snapshot.tick)}`,
          x,
          y,
          z,
          'staff',
          snapshot.staffNames.get(id) ?? `Staff ${id + 1}`,
          tileX,
          tileY,
          depth(tileX, tileY, z / Z_STEP),
          { personId: id },
        );
        if (!atlas.resolve(key))
          add(
            `people/staff-costumes#${kind * 4}`,
            x,
            y,
            z,
            'staff',
            snapshot.staffNames.get(id) ?? `Staff ${id + 1}`,
            tileX,
            tileY,
            depth(tileX, tileY, z / Z_STEP),
            { personId: id },
            { width: 11, height: 13 },
          );
      }
    }
    for (let i = 0; i < snapshot.animals.count; i++) {
      const offset = i * SNAPSHOT_STRIDE;
      const packed = snapshot.animals.data[offset + 3]!;
      const species = animalSpecies(packed);
      const key = animalSprite(packed, snapshot.tick, camera.rotation, snapshot.animalIds[i]);
      if (!species || !key) continue;
      const x = snapshot.animals.data[offset]!;
      const y = snapshot.animals.data[offset + 1]!;
      const z = snapshot.animals.data[offset + 2]!;
      if (isLevelAboveCutAway(z / Z_STEP, cutHeight)) continue;
      add(
        key,
        x,
        y,
        z,
        'animal',
        species.name,
        Math.floor(x / TILE_UNITS),
        Math.floor(y / TILE_UNITS),
        anchorKey(map, camera.rotation, x, y, z),
        { animalId: snapshot.animalIds[i]! },
      );
    }
  }

  const scenery = map.sceneryElements ?? [];
  for (let i = 0; i < Math.min(map.sceneryCount ?? 0, scenery.length / 5); i++) {
    const o = i * 5;
    const x = scenery[o]!;
    const y = scenery[o + 1]!;
    const item = scenery[o + 4]! as SceneryItem;
    const definition = SCENERY_BY_ID[item];
    // Ride-only pieces (maze hedges) belong to their ride: a click on one falls through to it.
    if (!definition || definition.rideOnly) continue;
    const tile = y * map.width + x;
    const flags = scenery[o + 3]!;
    const wall = isWallScenery(item);
    const base = scenery[o + 2]!;
    if (isBaseAboveCutAway(base, cutHeight)) continue;
    const ground = map.heights[tile]!;
    const slope = map.slope[tile]!;
    const z = sceneryDrawZ(definition, ground, slope, base, camera.rotation);
    const key = placedSceneryKey(
      definition,
      x,
      y,
      flags,
      scenerySpriteSlope(definition, ground, slope, base),
      camera.rotation,
    );
    const frame = scenerySpriteFrame(snapshot?.tick ?? 0, atlas.resolve(key)?.frames.length ?? 0);
    const [depthX, depthY] = sceneryDepthTile(definition, x, y, flags, camera.rotation, map);
    const seeThrough = isScenerySeeThrough(definition, visibility);
    add(
      frame === 0 ? key : `${key}#${frame}`,
      x * TILE_UNITS + 128,
      y * TILE_UNITS + 128,
      z,
      'scenery',
      definition.name,
      x,
      y,
      depth(depthX, depthY, z / Z_STEP),
      {
        sceneryIndex: i,
        state: map.scenerySignText?.[i] ?? 'Placed',
        ...(seeThrough ? { seeThrough: true } : {}),
      },
      wall || definition.native ? undefined : sceneryBox(definition),
    );
  }
  const paths = map.pathElements ?? [];
  for (let i = 0; i < Math.min(map.pathCount ?? 0, paths.length / 6); i++) {
    const o = i * 6;
    const x = paths[o]!;
    const y = paths[o + 1]!;
    const base = paths[o + 2]!;
    if (isBaseAboveCutAway(base, cutHeight)) continue;
    const flags = paths[o + 3]!;
    const data = paths[o + 4]!;
    if (!hasPathAddition(flags, data)) continue;
    const name =
      data & PATH_QUEUE_TV
        ? 'Queue-Line TV'
        : data & PATH_DONATION_BOX
          ? 'Donation Box'
          : data & PATH_INFO_SIGN
            ? 'Info Sign'
            : flags & PathFlag.Bin
              ? 'Bin'
              : flags & PathFlag.Bench
                ? 'Bench'
                : flags & PathFlag.Shelter
                  ? 'Shelter'
                  : 'Lamp';
    const broken = (data & PATH_ADDITION_BROKEN) !== 0;
    const placements = pathAdditionPlacements(flags, base, data);
    const elevated = base > (map.heights[y * map.width + x] ?? 0);
    const seeThrough = elevated && Boolean(visibility?.seeThroughPathsAndSupports);
    for (const placement of placements) {
      const view = (placement.edge + camera.rotation) & 3;
      const key = pathAdditionSpriteName(flags, view, data);
      const box = pathAdditionBox(flags, view, data);
      add(
        key,
        x * TILE_UNITS + 128 + placement.x,
        y * TILE_UNITS + 128 + placement.y,
        placement.groundZ,
        'path-addition',
        `${name}${broken ? ' (vandalised)' : ''}`,
        x,
        y,
        depth(x, y, placement.groundZ / Z_STEP, 3),
        {
          pathIndex: i,
          state: broken ? 'vandalised' : 'intact',
          ...(seeThrough ? { seeThrough: true } : {}),
        },
        flags & PathFlag.Shelter ? box : undefined,
      );
    }
  }
  targets.sort((a, b) => a.sortDepth - b.sortDepth);
  return targets;
}

/** Returns the topmost target with a visible source pixel at this screen position. */
export function pickTopmostSprite(
  targets: readonly SpritePickTarget[],
  screenX: number,
  screenY: number,
): string | null {
  for (let index = targets.length - 1; index >= 0; index--) {
    const target = targets[index]!;
    const localX = screenX - target.x;
    const localY = screenY - target.y;
    if (localX < 0 || localY < 0 || localX >= target.width || localY >= target.height) continue;
    const sourceX = Math.floor((localX / target.width) * target.alphaWidth);
    const sourceY = Math.floor((localY / target.height) * target.alphaHeight);
    if (target.alpha[sourceY * target.alphaWidth + sourceX]! > 0) return target.id;
  }
  return null;
}

export function pickTopmostObject(
  targets: readonly ObjectPickTarget[],
  screenX: number,
  screenY: number,
  includeSeeThrough = false,
): ObjectPickTarget | null {
  for (let index = targets.length - 1; index >= 0; index--) {
    const target = targets[index]!;
    if (!includeSeeThrough && target.seeThrough) continue;
    const localX = screenX - target.x;
    const localY = screenY - target.y;
    if (localX < 0 || localY < 0 || localX >= target.width || localY >= target.height) continue;
    const sourceX = Math.floor((localX / target.width) * target.alphaWidth);
    const sourceY = Math.floor((localY / target.height) * target.alphaHeight);
    if (target.alpha[sourceY * target.alphaWidth + sourceX]! > 0) return target;
  }
  return null;
}

/** What a construction click on a coaster hit: a rail piece, or another part of the ride. */
export type TrackPick =
  { rideId: number; pieceId: number } | { rideId: number; part: Exclude<CoasterPart, 'track'> };

/**
 * The coaster sprite on top at this screen position, looking only at coaster sprites so scenery and
 * guests in front of the track do not get in the way. Rails name their piece; trains, riders and
 * supports report the part instead of standing in for a piece.
 */
export function pickTrackPiece(
  targets: readonly ObjectPickTarget[],
  screenX: number,
  screenY: number,
): TrackPick | null {
  const hit = pickTopmostObject(
    targets.filter((target) => target.coasterPart !== undefined),
    screenX,
    screenY,
    true,
  );
  if (!hit || hit.rideId === undefined || !hit.coasterPart) return null;
  if (hit.coasterPart === 'track' && hit.pieceId !== undefined)
    return { rideId: hit.rideId, pieceId: hit.pieceId };
  return { rideId: hit.rideId, part: hit.coasterPart === 'track' ? 'support' : hit.coasterPart };
}

export function findRideIdAtTile(snapshot: Snapshot, tileX: number, tileY: number): number | null {
  for (let i = 0; i < snapshot.rides.count; i++) {
    const offset = i * RIDE_INFO_STRIDE;
    const x = snapshot.rideInfo[offset + RideInfo.RideX];
    const y = snapshot.rideInfo[offset + RideInfo.RideY];
    const type = snapshot.rideInfo[offset + RideInfo.Type] as RideType;
    const id = snapshot.rideInfo[offset + RideInfo.Id];
    if (type === RideType.Maze) {
      const maze = snapshot.mazeLayouts?.find((m) => m.rideId === id);
      if (maze && maze.tiles.length >= 3) {
        for (let k = 0; k + 2 < maze.tiles.length; k += 3) {
          if (maze.tiles[k] === tileX && maze.tiles[k + 1] === tileY) return id;
        }
        continue;
      }
    }
    const definition = RIDE_CATALOG[type];
    const dir = snapshot.rideInfo[offset + RideInfo.Dir];
    if (
      definition &&
      rideFootprintContains(
        definition,
        x,
        y,
        dir,
        tileX,
        tileY,
        snapshot.rideInfo[offset + RideInfo.MazeSize],
      )
    ) {
      return snapshot.rideInfo[offset + RideInfo.Id];
    }
  }

  for (let i = 0; i < snapshot.tracks.count; i++) {
    const offset = i * SNAPSHOT_STRIDE;
    if (Math.floor(snapshot.tracks.data[offset] / TILE_UNITS) !== tileX) continue;
    if (Math.floor(snapshot.tracks.data[offset + 1] / TILE_UNITS) !== tileY) continue;
    return snapshot.tracks.data[offset + 3] >>> 16;
  }

  return null;
}
