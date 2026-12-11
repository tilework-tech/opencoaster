import { terrainLocalHeight, terrainTileCorners } from './terrain-geometry';
import {
  PATH_RAILINGS,
  PathRailing,
  pathRailingAppearance,
  pathSurfaceAppearance,
  terrainAppearance,
  terrainEdge,
  terrainMaterial,
} from '../sim/map/styles';
import type { PathSpriteStyle, TerrainMaterialKey } from '../sim/map/styles';
import { TILE_UNITS, Z_STEP } from '../sim/core/constants';
import { sceneryGroundZ } from './ground-anchor';
import { RIDE_CATALOG, RideType } from '../sim/rides/ride-types';
import { DEFAULT_MAZE_SIZE, isValidMazeSize } from '../sim/rides/maze-size';
import { frontAwayFrom } from '../sim/rides/ride-boarding';
import { rideFootprintTiles } from '../sim/rides/ride-footprint';
import { RidePhase } from '../sim/rides/ride-store';
import { stationStyle } from '../sim/rides/station-styles';
import { PIECES_BY_ID } from '../sim/track/catalog';
import { rotateTile } from '../sim/track/construction';
import { PieceFlag } from '../sim/track/track-types';
import { trackDirection, trackPieceType } from '../worker/track-metadata';
import {
  DIR_DX,
  DIR_DY,
  OWNED,
  PathFlag,
  PATH_ADDITION_BROKEN,
  PATH_ENTRANCE_MARK,
  PATH_EXIT_MARK,
  PATH_FRONT_DIR,
  PATH_FRONT_KNOWN,
  PATH_FRONT_SHIFT,
  PATH_DONATION_BOX,
  PATH_INFO_SIGN,
  PATH_QUEUE_TV,
  SLOPE_DIR_SHIFT,
} from '../sim/map/tile-map';
import { SceneryCategory, sceneryFollowsTerrain, sceneryFootprint } from '../sim/map/scenery';
import type { SceneryDefinition } from '../sim/map/scenery';
import type { MapData } from './renderer';
import { coasterFamily } from './coaster-art';
import { Z_PIXELS, rotateDirection, viewDepth } from './projection';
import type { Direction, Rotation } from './projection';

/** Native display size of litter marks over a projected path tile. */
export const LITTER_SPRITE_SIZE = { width: 6, height: 3 } as const;

/** Simulation ticks each flat-ride animation frame is shown for. */
export const TICKS_PER_ANIMATION_FRAME = 8;
/** Full scale of `RideInfo.PhaseProgress`. */
export const PHASE_PROGRESS_MAX = 1000;
/** Category and stable slug used by generated ride sprite pages. */
export function rideSpriteName(type: RideType): string {
  const definition = RIDE_CATALOG[type];
  if (!definition) return '';
  const slug = definition.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const group =
    definition.category === 'gentle' || definition.category === 'thrill'
      ? 'rides/flat'
      : definition.category === 'transport' || definition.category === 'water'
        ? 'transport'
        : 'stalls';
  return `${group}/${slug}`;
}

export function facilitySpriteKey(type: RideType, facing: number, rotation: number): string {
  const def = RIDE_CATALOG[type];
  const slug = def.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return `stalls/${slug}/facing-${((facing % 4) + 4) % 4}/view-${((rotation % 4) + 4) % 4}`;
}

export function rideHutFacing(rideX: number, rideY: number, partX: number, partY: number): number {
  const dx = partX - rideX;
  const dy = partY - rideY;
  if (dx === 1 && dy === 0) return 0;
  if (dx === 0 && dy === 1) return 1;
  if (dx === -1 && dy === 0) return 2;
  if (dx === 0 && dy === -1) return 3;
  return 1;
}

export type ObservationTowerPart = 'base' | 'shaft' | 'top' | 'cabin';

/** A guest walking through a Hedge Maze, facing world direction `heading` (0 = +x .. 3 = -y). */
export function mazeWalkerSpriteKey(heading: number, rotation: number): string {
  const view = ((rotation % 4) + 4) % 4;
  return `${rideSpriteName(RideType.Maze)}/parts/walker/dir-${(((heading - rotation) % 4) + 4) % 4}/view-${view}`;
}

export function observationTowerPartSpriteKey(
  part: ObservationTowerPart,
  rotation: number,
): string {
  const view = Number.isInteger(rotation) && rotation >= 0 && rotation <= 3 ? rotation : 0;
  return `${rideSpriteName(RideType.ObservationTower)}/parts/${part}/view-${view}`;
}

/** Modular shaft/top/cabin (or 1x1 base) sprite key for any variable-height tower ride. */
export function towerPartSpriteKey(
  type: RideType,
  part: ObservationTowerPart,
  rotation: number,
  rideDir = 0,
): string {
  if (type === RideType.ObservationTower) return observationTowerPartSpriteKey(part, rotation);
  return `${rideSpriteName(type)}/parts/${part}/view-${rideCellView(rotation, rideDir)}`;
}

/** One footprint cell of a multi-tile modular tower's base station plaza. */
export function towerBaseCellSpriteKey(
  type: RideType,
  cellIndex: number,
  rideDir: number,
  cameraRotation: number,
): string {
  return `${rideSpriteName(type)}/parts/base/view-${rideCellView(cameraRotation, rideDir)}/cell-${cellIndex}`;
}

/** Modular shaft or crown pavilion sprite key for the variable-height Terrace Lift. */
export function terraceLiftPartSpriteKey(
  part: 'shaft' | 'top',
  dir: number,
  cameraRotation: number,
): string {
  const view = rotateDirection(dir & 3, (cameraRotation & 3) as Rotation);
  return `track/terrace-lift/${part === 'shaft' ? 'liftShaft' : 'liftTop'}/view-${view}`;
}

/** Station tile coordinates occupied by `rideId` in a published track snapshot. */
export function rideStationTiles(
  tracks: { count: number; data: ArrayLike<number> },
  rideId: number,
): Array<[number, number]> {
  const tiles: Array<[number, number]> = [];
  for (let i = 0; i < tracks.count; i++) {
    const offset = i * 4;
    const packed = tracks.data[offset + 3]!;
    if (packed >>> 16 !== rideId) continue;
    const piece = PIECES_BY_ID[trackPieceType(packed)];
    if (!piece || !(piece.flags & PieceFlag.Station)) continue;
    const tx = Math.floor(tracks.data[offset]! / TILE_UNITS);
    const ty = Math.floor(tracks.data[offset + 1]! / TILE_UNITS);
    const dir = trackDirection(packed);
    for (const cell of piece.footprint) {
      const [rx, ry] = rotateTile(cell.i, cell.j, dir);
      tiles.push([tx + rx, ty + ry]);
    }
  }
  return tiles;
}

/** Station tile coordinates of a planned track design, shifted by `(shiftX, shiftY)`. */
export function designStationTiles(
  commands: ReadonlyArray<{
    type: string;
    pieceType?: number;
    x?: number;
    y?: number;
    dir?: number;
  }>,
  shiftX = 0,
  shiftY = 0,
): Array<[number, number]> {
  const tiles: Array<[number, number]> = [];
  for (const command of commands) {
    if (command.type !== 'placeTrack') continue;
    const piece = command.pieceType === undefined ? undefined : PIECES_BY_ID[command.pieceType];
    if (!piece || !(piece.flags & PieceFlag.Station)) continue;
    const x = (command.x ?? 0) + shiftX;
    const y = (command.y ?? 0) + shiftY;
    const dir = command.dir ?? 0;
    for (const cell of piece.footprint) {
      const [rx, ry] = rotateTile(cell.i, cell.j, dir);
      tiles.push([x + rx, y + ry]);
    }
  }
  return tiles;
}

/**
 * Facing (0 = +x, 1 = +y, 2 = -x, 3 = -y) of a hut on (`partX`, `partY`) away from the ride tile
 * it touches. Track rides with `stationTiles` measure against every station tile (matching the
 * simulation's `frontAwayFrom`); flat rides use their footprint; stalls use their anchor.
 */
export function rideHutFacingForFootprint(
  type: RideType,
  rideX: number,
  rideY: number,
  rideDir: number,
  partX: number,
  partY: number,
  mazeSize = 0,
  mazeTiles?: readonly number[],
  stationTiles?: ReadonlyArray<readonly [number, number]>,
): number {
  if (type === RideType.Maze && mazeTiles && mazeTiles.length >= 3) {
    for (let i = 0; i + 2 < mazeTiles.length; i += 3) {
      const tx = mazeTiles[i]!;
      const ty = mazeTiles[i + 1]!;
      if (Math.abs(partX - tx) + Math.abs(partY - ty) === 1)
        return rideHutFacing(tx, ty, partX, partY);
    }
  }
  const def = RIDE_CATALOG[type];
  if (def?.usesTrack && stationTiles && stationTiles.length > 0) {
    if (stationTiles.some(([tx, ty]) => Math.abs(partX - tx) + Math.abs(partY - ty) === 1)) {
      const facing = frontAwayFrom(stationTiles, partX, partY);
      if (facing >= 0) return facing;
    }
  }
  if (!def || def.usesTrack || def.footprint.length <= 1)
    return rideHutFacing(rideX, rideY, partX, partY);
  for (const [tx, ty] of rideFootprintTiles(def, rideX, rideY, rideDir, mazeSize))
    if (Math.abs(partX - tx) + Math.abs(partY - ty) === 1)
      return rideHutFacing(tx, ty, partX, partY);
  return rideHutFacing(rideX, rideY, partX, partY);
}

/**
 * Resolves the land-level base height and world facing (0..3) of a ride entrance/exit hut from
 * `map.pathElements`, so elevated pier huts over water or sloped shores sit at their exact path
 * `elBase` height and face cleanly away from the station/dock. Falls back to `map.heights` and
 * `rideHutFacingForFootprint` when path metadata is absent.
 */
export function rideHutPlacement(
  map: Pick<MapData, 'width' | 'height' | 'heights' | 'pathElements' | 'pathCount'>,
  type: RideType,
  rideX: number,
  rideY: number,
  rideDir: number,
  partX: number,
  partY: number,
  part: 'entrance' | 'exit',
  mazeSize = 0,
  mazeTiles?: readonly number[],
  preferredLevel?: number,
  stationTiles?: ReadonlyArray<readonly [number, number]>,
): { level: number; facing: number } {
  let level = preferredLevel ?? map.heights[partY * map.width + partX] ?? 0;
  let facing = rideHutFacingForFootprint(
    type,
    rideX,
    rideY,
    rideDir,
    partX,
    partY,
    mazeSize,
    mazeTiles,
    stationTiles,
  );
  const paths = map.pathElements;
  const count = paths
    ? Math.min(map.pathCount ?? Math.floor(paths.length / 6), Math.floor(paths.length / 6))
    : 0;
  if (paths && count > 0) {
    const mark = part === 'entrance' ? PATH_ENTRANCE_MARK : PATH_EXIT_MARK;
    let bestOffset = -1;
    let bestRank = -1;
    let bestBase = Infinity;
    for (let i = 0; i < count; i++) {
      const o = i * 6;
      if (paths[o] !== partX || paths[o + 1] !== partY) continue;
      const base = paths[o + 2]!;
      const data = paths[o + 4]!;
      const rank =
        preferredLevel !== undefined && base === preferredLevel ? 3 : (data & mark) !== 0 ? 2 : 1;
      if (rank > bestRank || (rank === bestRank && base < bestBase)) {
        bestRank = rank;
        bestBase = base;
        bestOffset = o;
      }
    }
    if (bestOffset >= 0) {
      if (preferredLevel === undefined) level = paths[bestOffset + 2]!;
      const data = paths[bestOffset + 4]!;
      if ((data & PATH_FRONT_KNOWN) !== 0) {
        facing = (data & PATH_FRONT_DIR) >> PATH_FRONT_SHIFT;
      }
    }
  }
  return { level, facing };
}

/** Native sprite extents from the tile anchor, including the roof and outline. */
export const RIDE_HUT_SPRITE_BOUNDS = { x: 32, y: 48 };

export function rideHutSpriteKey(
  type: RideType,
  part: 'entrance' | 'exit',
  facing: number,
  rotation: number,
  style = 0,
): string {
  const facingView = `facing-${facing & 3}/view-${rotation & 3}`;
  const themed = stationStyle(style)?.sprite;
  if (themed) return `rides/stations/${themed}/${part}/${facingView}`;
  const def = RIDE_CATALOG[type];
  const family = coasterFamily(type);
  const group = family
    ? `rides/coaster/${family}`
    : def.category === 'transport' || def.category === 'water'
      ? 'transport'
      : 'rides/flat';
  const categorySegment = family ? '' : `${def.category}/`;
  return `${group}/stations/${categorySegment}${part}/${facingView}`;
}

/** Atlas key for a non-track ride at the current camera rotation. */
export function rideSpriteKey(type: RideType, rotation: number): string {
  const view = Number.isInteger(rotation) && rotation >= 0 && rotation <= 3 ? rotation : 0;
  return `${rideSpriteName(type)}/view-${view}`;
}

/** Whole-ride view used in the ride window; world rendering uses the footprint cell slices. */
export function ridePreviewSpriteKey(
  type: RideType,
  rideDir: number,
  cameraRotation: number,
): string {
  const view = (rideDir + cameraRotation) & 3;
  return `${rideSpriteName(type)}/preview/view-${view}`;
}

/**
 * Sprite view of a flat-ride slice. Slices are cut from the model turned by this many quarter
 * turns: the ride's own orientation (`rotateTile`) followed by the camera rotation, which turn
 * tile offsets in the same sense.
 */
export function rideCellView(cameraRotation: number, rideDir: number): number {
  return rotateDirection(rideDir & 3, (cameraRotation & 3) as Rotation);
}

/**
 * Atlas key of the slice of a flat ride over footprint tile `cellIndex` (an index into the
 * unrotated `RIDE_CATALOG[type].footprint`). Draw it at that tile's centre; slices of tiles that
 * hold no geometry are not generated, so callers must tolerate a missing key.
 */
export function rideCellSpriteKey(
  type: RideType,
  cellIndex: number,
  rideDir: number,
  cameraRotation: number,
  mazeSize = 0,
): string {
  // Custom mazes repeat the two interior floor materials from the original checkerboard.
  const cell =
    type === RideType.Maze && isValidMazeSize(mazeSize) && mazeSize !== DEFAULT_MAZE_SIZE
      ? 12 + ((Math.floor(cellIndex / mazeSize) + (cellIndex % mazeSize)) & 1)
      : cellIndex;
  return `${rideSpriteName(type)}/view-${rideCellView(cameraRotation, rideDir)}/cell-${cell}`;
}

/**
 * Frame zero is the idle pose; active cycle frames show riders. Sprites with more than nine
 * frames (the Swinging Ship) spread their whole profile over the Running phase using
 * `phaseProgress`, a permille of the phase elapsed.
 */
export function rideSpriteFrame(
  phase: RidePhase | number,
  tick: number,
  frameCount: number,
  phaseProgress?: number,
): number {
  if (frameCount > 9) {
    if (phase !== RidePhase.Running) return 0;
    const progress = Math.min(Math.max(0, phaseProgress ?? 0), PHASE_PROGRESS_MAX);
    return (
      1 + Math.min(frameCount - 2, Math.floor((progress * (frameCount - 1)) / PHASE_PROGRESS_MAX))
    );
  }
  if (
    frameCount < 2 ||
    (phase !== RidePhase.Loading && phase !== RidePhase.Running && phase !== RidePhase.Unloading)
  )
    return 0;
  return 1 + (Math.floor(Math.max(0, tick) / TICKS_PER_ANIMATION_FRAME) % (frameCount - 1));
}

export const TERRAIN_SLOPE_NAMES = Array.from(
  { length: 16 },
  (_, index) => `shape-${index.toString(16).padStart(2, '0')}`,
);

export type TerrainSurface = TerrainMaterialKey;
export type PathSurface = PathSpriteStyle;

export function terrainTileAppearance(
  map: Pick<MapData, 'terrain' | 'surface'>,
  tile: number,
): number {
  return map.terrain?.[tile] ?? terrainAppearance(map.surface[tile], 0);
}

export function terrainTileCliffSprite(appearance: number, direction: number): string {
  const edge = terrainEdge(appearance);
  return edge.key === 'natural'
    ? terrainCliffSpriteName(terrainMaterial(appearance).key, direction)
    : `terrain/edge/${edge.key}`;
}

export function terrainSpriteName(surface: TerrainSurface, slopeMask: number): string {
  const shape = Number.isInteger(slopeMask) && slopeMask >= 0 && slopeMask <= 15 ? slopeMask : 0;
  return `terrain/${surface}/shape-${shape.toString(16).padStart(2, '0')}`;
}

export function terrainSurfaceSpriteName(surface: TerrainSurface): string {
  return `terrain/${surface}/surface`;
}

export function terrainCliffSpriteName(surface: TerrainSurface, direction: number): string {
  const edge = Number.isInteger(direction) && direction >= 0 && direction <= 3 ? direction : 0;
  return `terrain/${surface}/cliff-face-${edge}`;
}

/**
 * Path sprites are rendered for the unrotated camera; a connection on world side `d` is looked up
 * as side `d + rotation`, and a ramp rising toward world direction `d` as direction `d + rotation`.
 */
export function pathSpriteName(
  surface: PathSurface,
  edges: number,
  slopeDirection?: number,
  rotation = 0,
): string {
  const turns = ((rotation % 4) + 4) % 4;
  if (slopeDirection !== undefined && slopeDirection >= 0 && slopeDirection <= 3)
    return `paths/${surface}/ramp-${(slopeDirection + turns) & 3}`;
  const mask = edges & 0x0f;
  const viewMask = ((mask << turns) | (mask >> (4 - turns))) & 0x0f;
  return `paths/${surface}/connection-${viewMask.toString(16).padStart(2, '0')}`;
}

/** Surface style of a footpath element, from its PathFlag bits and surface index. */
export function pathElementSurface(flags: number, surface: number): PathSurface {
  return pathSurfaceAppearance(surface, (flags & PathFlag.Queue) !== 0).key;
}

/** Atlas sprite for a footpath element at the camera rotation, from its PathFlag bits and surface index. */
export function pathElementSprite(flags: number, surface: number, rotation: number): string {
  const sloped = (flags & PathFlag.Sloped) !== 0;
  const direction = (flags & PathFlag.SlopeDir) >> SLOPE_DIR_SHIFT;
  const edges = (flags & PathFlag.Edges) | ((flags & PathFlag.Forced) >> 4);
  const style = pathElementSurface(flags, surface);
  const key = pathSpriteName(style, edges, sloped ? direction : undefined, rotation);
  return style === 'queue' && pathRailingAppearance(surface) !== PathRailing.Default
    ? key.replace('paths/queue/', 'paths/queue-bare/')
    : key;
}

/**
 * Rail sprites of a flat queue piece to draw after the people on its tile: one for each edge
 * facing the camera that the piece does not join to a neighbour. Each carries the world
 * direction of its edge so the caller can sort it.
 */
export function queueRailSprites(
  flags: number,
  rotation: number,
  appearance = 0,
): Array<{ sprite: string; worldDir: number }> {
  const railing = pathRailingAppearance(appearance);
  const queue = (flags & PathFlag.Queue) !== 0;
  if (!queue && railing === PathRailing.Default) return [];
  const legacy =
    queue && pathElementSurface(flags, appearance) === 'queue' && railing === PathRailing.Default;
  const ramp = (flags & PathFlag.Sloped) !== 0;
  if (ramp && legacy) return [];
  const turns = ((rotation % 4) + 4) % 4;
  const edges = (flags & PathFlag.Edges) | ((flags & PathFlag.Forced) >> 4);
  const rampDir = (flags & PathFlag.SlopeDir) >> SLOPE_DIR_SHIFT;
  const rail = PATH_RAILINGS[railing]!.key;
  const out: Array<{ sprite: string; worldDir: number }> = [];
  for (let view = 0; view < (legacy ? 2 : 4); view++) {
    const worldDir = (view - turns + 4) & 3;
    if (ramp ? worldDir % 2 === rampDir % 2 : (edges & (1 << worldDir)) !== 0) continue;
    const sprite = legacy
      ? `paths/queue/rail-${view}`
      : `paths/rail/${rail}/edge-${view}${ramp ? `-ramp-${(rampDir + turns) & 3}` : ''}`;
    out.push({ sprite, worldDir });
  }
  return out;
}

/** Palette-cycle frames of the water texture. */
export const WATER_FRAMES = 8;

export function waterFrameIndex(tick: number): number {
  return Math.floor(Math.max(0, tick) / 8) % WATER_FRAMES;
}

export function waterSpriteName(frame: number): string {
  return `water/surface#${((frame % WATER_FRAMES) + WATER_FRAMES) % WATER_FRAMES}`;
}

/**
 * How water is drawn against the terrain, in height units (64 per level, 16px): the surface sits
 * `surfaceInset` below the recorded water level so the shore reads as a bank, and the colour
 * changes with depth below the surface (foam line, shallows, deep water).
 */
export const WATER_BANK = {
  surfaceInset: 32,
  foamDepth: 7,
  shallowDepth: 28,
  deepDepth: 96,
};

export function scenerySpriteName(name: string, rotation = 0): string {
  if (name === 'tree-palm' || name === 'tree-cactus')
    return `trees/${name}/view-${((rotation % 4) + 4) % 4}`;
  return name.startsWith('tree-') ? `trees/${name}` : `scenery/${name}`;
}

export function themedWallSpriteName(name: string, edgeProfile: number, view: number): string {
  const slope = edgeProfile ? `/edge-profile-${edgeProfile}` : '';
  return `scenery/${name}${slope}/view-${view}`;
}

/**
 * Atlas key of a placed scenery piece. `facing` is the stored placement rotation;
 * directional models turn with it, the rest only follow the camera.
 */
export function placedSceneryKey(
  definition: SceneryDefinition,
  x: number,
  y: number,
  facing: number,
  slopeMask: number,
  rotation: number,
): string {
  if (definition.sprite === 'flower-bed') return flowerBedSpriteName(x, y, rotation, slopeMask);
  if (definition.sprite === 'shrub') return shrubSpriteName(x, y, rotation);
  if (definition.edgeWall) {
    if (!definition.native) return wallSpriteName(definition.sprite, facing, slopeMask, rotation);
    // The authored wall runs from corner 1 to 2 on edge 0. Placement rotates that edge.
    const first = (slopeMask >> ((facing + 1) & 3)) & 1;
    const second = (slopeMask >> ((facing + 2) & 3)) & 1;
    return themedWallSpriteName(definition.sprite, first | (second << 1), (facing + rotation) & 3);
  }
  if (definition.native)
    return `scenery/${definition.sprite}/view-${(((definition.directional || definition.footprint ? facing + rotation : rotation) % 4) + 4) % 4}`;
  return scenerySpriteName(definition.sprite, rotation);
}

export function sceneryDrawZ(
  definition: SceneryDefinition,
  ground: number,
  slope: number,
  base: number,
  view: number,
  waterLevel = 0,
): number {
  if (definition.aquatic === 'surface' && waterLevel > ground) {
    return waterLevel * Z_STEP - WATER_BANK.surfaceInset;
  }
  if (base > ground + Number(slope !== 0)) return base * Z_STEP;
  if (!sceneryFollowsTerrain(definition)) return base * Z_STEP;
  if (definition.edgeWall) return ground * Z_STEP;
  if (
    slope !== 0 &&
    (definition.category === SceneryCategory.Rocks ||
      definition.habitat === 'rock' ||
      (definition.category === SceneryCategory.Gardens && definition.sprite !== 'flower-bed'))
  ) {
    // Broad rocks and planting patches seat slightly into the ground so their downhill edge is
    // supported. Individual trunks and the terrain-shaped flowerbed sprite use the centre.
    const corners = terrainTileCorners(0, 0, ground, slope);
    return (
      Math.min(
        terrainLocalHeight(corners, 0.32, 0.32, view),
        terrainLocalHeight(corners, 0.68, 0.32, view),
        terrainLocalHeight(corners, 0.32, 0.68, view),
        terrainLocalHeight(corners, 0.68, 0.68, view),
      ) * Z_STEP
    );
  }
  return sceneryGroundZ(ground, slope, view);
}

/** Structured walls use their flat art, while living hedges and zoo walls still follow the edge. */
export function scenerySpriteSlope(
  definition: SceneryDefinition,
  ground: number,
  slope: number,
  level: number,
): number {
  return sceneryFollowsTerrain(definition) && level <= ground + Number(slope !== 0) ? slope : 0;
}

/** Draw a multi-tile model at its anchor, sorted with its nearest occupied tile. */
export function sceneryDepthTile(
  definition: SceneryDefinition,
  x: number,
  y: number,
  facing: number,
  view: Rotation,
  map: { width: number; height: number },
): readonly [number, number] {
  let result: readonly [number, number] = [x, y];
  if (!definition.footprint) return result;
  let depth = viewDepth(x, y, view, map);
  for (const [dx, dy] of sceneryFootprint(definition, facing)) {
    const next = viewDepth(x + dx, y + dy, view, map);
    if (next <= depth) continue;
    depth = next;
    result = [x + dx, y + dy];
  }
  return result;
}

export function scenerySpriteFrame(tick: number, count: number): number {
  return count > 0 ? Math.floor(tick / 3) % count : 0;
}

export function wallSpriteName(
  name: string,
  edge: number,
  slopeMask: number,
  view: number,
): string {
  return `scenery/${name}/edge-${((edge % 4) + 4) % 4}/slope-${slopeMask & 15}/view-${((view % 4) + 4) % 4}`;
}

/** Stable tile-based shrub variant with a camera-specific generated sprite. */
export function shrubSpriteName(x: number, y: number, rotation: number): string {
  const variant = (((x * 3 + y * 5) % 4) + 4) % 4;
  const view = ((rotation % 4) + 4) % 4;
  return `scenery/shrub/variant-${variant}/view-${view}`;
}

/** Deterministic color and camera-view key for a flowerbed on a map tile. */
export function flowerBedSpriteName(x: number, y: number, rotation: number, slopeMask = 0): string {
  const variant = (((x + 2 * y) % 4) + 4) % 4;
  const view = ((rotation % 4) + 4) % 4;
  return slopeMask === 0
    ? `scenery/flower-bed/variant-${variant}/view-${view}`
    : `scenery/flower-bed/slope-${slopeMask & 0x0f}/variant-${variant}/view-${view}`;
}

export function pathAdditionSpriteName(flags: number, rotation: number, data: number): string {
  const view = Number.isInteger(rotation) && rotation >= 0 && rotation <= 3 ? rotation : 0;
  if (data & PATH_QUEUE_TV) return `scenery/queue-tv/view-${view}`;
  if (data & PATH_DONATION_BOX) return `scenery/path-donation-box/view-${view}`;
  if (data & PATH_INFO_SIGN) return `scenery/path-info-sign/view-${view}`;
  if (flags & PathFlag.Shelter) return `scenery/shelter/view-${view}`;
  if (flags & PathFlag.Bench)
    return data & PATH_ADDITION_BROKEN
      ? `scenery/bench-broken/view-${view}`
      : `scenery/bench/view-${view}`;
  if (flags & PathFlag.Bin)
    return data & PATH_ADDITION_BROKEN
      ? `scenery/bin-broken/view-${view}`
      : `scenery/bin/view-${view}`;
  if (flags & PathFlag.Lamp)
    return data & PATH_ADDITION_BROKEN
      ? `scenery/lamp-broken/view-${view}`
      : `scenery/lamp/view-${view}`;
  return '';
}

/** Stand and screen used until the world atlas is available. The anchor sits on the path. */
export function drawQueueTvFallback(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.fillStyle = '#414c56';
  ctx.fillRect(x - 4, y - 2, 8, 2);
  ctx.fillRect(x - 1, y - 15, 2, 14);
  ctx.fillRect(x - 7, y - 27, 14, 13);
  ctx.fillStyle = '#9acbda';
  ctx.fillRect(x - 5, y - 25, 10, 8);
  ctx.fillStyle = '#627fa0';
  ctx.fillRect(x - 4, y - 20, 5, 2);
}

export const LITTER_SPRITE_NAMES = [
  'trash',
  'vomit',
  'can',
  'burger-box',
  'exhibit-waste',
  'drink-cup',
  'fries-box',
  'ice-cream-cone',
  'stick',
  'pizza-box',
  'popcorn-box',
  'wrapper',
  'bowl',
  'carton',
] as const;

export function litterSpriteName(kind: number, rotation: number): string {
  const view = Number.isInteger(rotation) && rotation >= 0 && rotation <= 3 ? rotation : 0;
  return `litter/${LITTER_SPRITE_NAMES[kind] ?? 'trash'}/view-${view}`;
}

export function spriteAnchorWorldOffset(
  frameHeight: number,
  anchorY: number,
  renderedHeight: number,
): number {
  return ((anchorY / frameHeight - 0.5) * renderedHeight * Z_STEP) / Z_PIXELS;
}

export function spriteViewName(name: string, rotation: number): string {
  const view = Number.isInteger(rotation) && rotation >= 0 && rotation <= 3 ? rotation : 0;
  return `${name}/view-${view}`;
}

type ParkEntranceMap = Pick<
  MapData,
  'width' | 'height' | 'ownership' | 'pathElements' | 'pathCount'
>;

/**
 * World direction (0 = +x, 1 = +y, 2 = -x, 3 = -y) the park entrance faces outward toward
 * incoming guests. Inspects the park boundary and connected footpath at (`entranceX`, `entranceY`)
 * so the archway always straddles the walking path with ticket windows facing the outside approach.
 * Defaults to 1 (+y, south) on synthetic maps with neither ownership nor path edges at the gate.
 */
export function parkEntranceFacing(
  map: ParkEntranceMap,
  entranceX: number,
  entranceY: number,
): Direction {
  let pathEdges = 0;
  const paths = map.pathElements;
  if (paths) {
    const count = Math.min(map.pathCount ?? paths.length / 6, paths.length / 6);
    for (let e = 0; e < count; e++) {
      if (paths[e * 6] === entranceX && paths[e * 6 + 1] === entranceY) {
        pathEdges |= paths[e * 6 + 3]! & PathFlag.Edges;
      }
    }
  }

  const ownership = map.ownership;
  if (ownership) {
    const isOwned = (x: number, y: number): boolean =>
      x >= 0 &&
      y >= 0 &&
      x < map.width &&
      y < map.height &&
      (ownership[y * map.width + x]! & OWNED) !== 0;

    // Connected approach path crossing out of owned land.
    for (let d = 0; d < 4; d++) {
      if (
        (pathEdges & (1 << d)) !== 0 &&
        !isOwned(entranceX + DIR_DX[d]!, entranceY + DIR_DY[d]!)
      ) {
        return d as Direction;
      }
    }
    // Unowned exterior opposite a connected inward path.
    for (let d = 0; d < 4; d++) {
      if (
        !isOwned(entranceX + DIR_DX[d]!, entranceY + DIR_DY[d]!) &&
        (pathEdges & (1 << ((d + 2) & 3))) !== 0
      ) {
        return d as Direction;
      }
    }
    // Unowned exterior opposite owned interior.
    for (let d = 0; d < 4; d++) {
      if (
        !isOwned(entranceX + DIR_DX[d]!, entranceY + DIR_DY[d]!) &&
        isOwned(entranceX - DIR_DX[d]!, entranceY - DIR_DY[d]!)
      ) {
        return d as Direction;
      }
    }
    // Single unowned neighbour (e.g. map border).
    let unownedDir = -1;
    let unownedCount = 0;
    for (let d = 0; d < 4; d++) {
      if (!isOwned(entranceX + DIR_DX[d]!, entranceY + DIR_DY[d]!)) {
        unownedDir = d;
        unownedCount++;
      }
    }
    if (unownedCount === 1) return unownedDir as Direction;
  }

  // Fallback to connected path axis when surrounding land is owned or ownership is absent.
  const hasX = (pathEdges & 0b0101) !== 0;
  const hasY = (pathEdges & 0b1010) !== 0;
  if (hasX && !hasY) {
    if ((pathEdges & 0b0101) === 0b0101) return entranceX < map.width / 2 ? 2 : 0;
    return (pathEdges & 1) !== 0 ? 2 : 0;
  }
  if (hasY && !hasX) {
    if ((pathEdges & 0b1010) === 0b1010) return entranceY < map.height / 2 ? 3 : 1;
    return (pathEdges & 2) !== 0 ? 3 : 1;
  }

  return 1;
}

/**
 * Atlas key for the park entrance gate at (`entranceX`, `entranceY`) for `rotation`.
 * The base `park-entrance` mesh (`view-0`) opens along Y with ticket windows facing +y (dir 1),
 * so an entrance facing outward in `outward` renders as `view = (outward + rotation + 3) & 3`.
 */
export function parkEntranceSpriteKey(
  map: ParkEntranceMap,
  entranceX: number,
  entranceY: number,
  rotation: number,
): string {
  const outward = parkEntranceFacing(map, entranceX, entranceY);
  const turns = ((rotation % 4) + 4) % 4;
  return spriteViewName(scenerySpriteName('park-entrance'), (outward + turns + 3) & 3);
}

export function atlasFrameOrFallback<T>(
  sprites: Record<string, { frames: readonly T[] }> | undefined,
  requested: string,
  fallback: T,
): T {
  return sprites?.[requested]?.frames[0] ?? fallback;
}

/**
 * Vertical world offset (height units) that moves a quad centred on the projected point so that
 * the sprite's anchor pixel lands on that point.
 */
export function nativeSpriteWorldOffset(frameHeight: number, anchorY: number): number {
  return ((anchorY - frameHeight / 2) * Z_STEP) / Z_PIXELS;
}

/**
 * Horizontal screen shift (pixels) that moves a quad centred on the projected point so that the
 * sprite's anchor pixel lands on that point.
 */
export function nativeSpriteAnchorShift(frameWidth: number, anchorX: number): number {
  return frameWidth / 2 - anchorX;
}

const PATH_SUPPORT_FOOTING = 'paths/support/base';
const NO_PATH = 255;
const lowestBases = new WeakMap<Int32Array, Uint8Array>();

/** Per tile, the base level of its lowest footpath element (255 where the tile has none). */
export function lowestPathBases(map: MapData): Uint8Array {
  const paths = map.pathElements;
  const cached = paths ? lowestBases.get(paths) : undefined;
  if (cached) return cached;
  const lowest = new Uint8Array(map.width * map.height).fill(NO_PATH);
  const count = Math.min(map.pathCount ?? 0, paths ? paths.length / 6 : 0);
  for (let e = 0; e < count; e++) {
    const tile = paths![e * 6 + 1]! * map.width + paths![e * 6]!;
    if (paths![e * 6 + 2]! < lowest[tile]!) lowest[tile] = paths![e * 6 + 2]!;
  }
  if (paths) lowestBases.set(paths, lowest);
  return lowest;
}

/** One support sprite of a raised footpath and the height level it stands on. */
export interface PathSupport {
  sprite: string;
  level: number;
}

/**
 * Posts that hold a footpath piece at `base` up from the ground at `ground`: a footing, one column
 * per level and a framed cap under the slab, in the path's surface colours. A tile whose footpath
 * rests on the ground, or that has a lower footpath beneath it, gets none, so guests walk through
 * the space under a bridge.
 */
export function pathSupports(
  ground: number,
  base: number,
  lowest: number,
  surface: PathSurface = 'tarmac',
): PathSupport[] {
  if (base <= ground || lowest < base) return [];
  const supports: PathSupport[] = [{ sprite: PATH_SUPPORT_FOOTING, level: ground }];
  for (let level = ground; level < base; level++)
    supports.push({
      sprite: `paths/support/${surface}/${level === base - 1 ? 'cap' : 'column'}`,
      level,
    });
  return supports;
}
