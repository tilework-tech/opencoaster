import { stallFloorLevel } from '../sim/rides/stall-front';
import { SceneryItem } from '../sim/map/scenery/definitions';
import { hasPathSupportAt, placedRideScaffolding } from './ride-scaffolding';
import { placedSceneryFoundation, sceneryFoundation } from './scenery-foundation';
import type { FoundationFace, FoundationSource } from './scenery-foundation';
import { rideFootprintTiles } from '../sim/rides/ride-footprint';
import {
  HABITAT_HEATMAP_ALPHA,
  HABITAT_HEATMAP_HIGH,
  HABITAT_HEATMAP_LOW,
} from './habitat-heatmap';
import type { HabitatHeatmap } from './habitat-heatmap';
import { LIFT_RISE_LEVELS } from '../sim/track/pieces/water-transport';
import { TERRAIN_MATERIALS, terrainEdge, terrainMaterial } from '../sim/map/styles';
import { TILE_UNITS, TRACK_Z_STEP, Z_STEP } from '../sim/core/constants';
import {
  SNAPSHOT_STRIDE,
  GUEST_DETAIL_STRIDE,
  GUEST_INVENTORY_OFFSET,
  isDrowningGuestRow,
  isRidingGuestRow,
} from '../worker/snapshot';
import type { Snapshot, SnapshotLayer } from '../worker/snapshot';
import { RideFlag, RideInfo, RIDE_INFO_STRIDE, snapshotMazeLayout } from '../worker/snapshot';
import {
  DIR_DX,
  DIR_DY,
  hasPathAddition,
  PathFlag,
  SALE_LAND,
  SALE_RIGHTS,
} from '../sim/map/tile-map';
import { FLOWER_BED } from '../sim/staff/grounds';
import {
  aquariumMapGeometry,
  aquariumWaterSurfaceHeight,
  packWaterShoreCode,
  shorelineSlopeShade,
  tileAquariumClarity,
} from './aquarium-water';
import { renderedScenery } from './barrier-art';
import { RIDE_CATALOG, RideType } from '../sim/rides/ride-types';
import { rideColourRgb } from '../sim/rides/ride-colours';
import { packedSceneryColourRgb } from '../sim/map/scenery-colours';
import {
  cliffFaceShade,
  terrainEdgeFace,
  terrainEdgeFacesViewer,
  terrainNeighborEdgeHeights,
  terrainContourViewEdges,
  terrainLightFactor,
  terrainMowFactor,
  terrainTileCorners,
  viewTerrainCornerHeights,
  waterIntersectsTerrainTile,
  waterShoreViewEdges,
} from './terrain-geometry';
import type {
  Camera,
  MapData,
  PathPieceGhost,
  Renderer,
  RenderViewport,
  SpriteGhost,
} from './renderer';
import {
  cloneViewVisibility,
  cutAwayLimit,
  defaultViewVisibility,
  isBaseAboveCutAway,
  isLevelAboveCutAway,
  isScenerySeeThrough,
  SEE_THROUGH_ALPHA,
  viewVisibilitySignature,
  type ViewVisibility,
} from './view-visibility';
import { FLOWER_BED_BOX, GUEST_BOX, PARK_GATE_BOX } from './sprite-layout';
import {
  PATH_SURFACE_Z,
  pathAdditionBox,
  pathAdditionPlacements,
  pathAdditionGroundZ,
  pathAdditionView,
  flowerBedGroundZ,
  sceneryBox,
} from './ground-anchor';
import { spriteAnchorScreenShift } from './ground-anchor';
import {
  TILE_H,
  TILE_W,
  Z_PIXELS,
  project,
  rotateDirection,
  rotateTile,
  unrotateTile,
  worldToScreen,
} from './projection';
import type { Direction, MapExtent } from './projection';
import {
  FIRST_INSTANCE_OBJECT_ID,
  GROUND_OBJECT_ID,
  LAND_OVERLAY_OBJECT_ID,
  WATER_OBJECT_ID,
  objectKind,
} from './object-kinds';
import type { OracleSprite } from './occlusion-oracle';
import { HEIGHT_OFFSET, HEIGHT_RESOLUTION } from './height-encoding';
import { spritePages } from './sprite-pages';
import { SPRITE_TINT_SHADER } from './sprite-tint';
import { PARK_FENCE, landOverlayTiles, parkBoundaryEdges } from './park-boundary';
import { animalSprite } from './animal-art';
import {
  DROWNING_GUEST_LIFT_PX,
  DROWNING_GUEST_SIZE,
  RELEASED_BALLOON_SPRITE,
  drowningGuestOffset,
  guestOverlaySprites,
  guestRenderOffset,
  guestSpriteName,
  forEachReleasedBalloon,
  releasedBalloonSprite,
  staffRowSpriteKey,
  walkingFrame,
} from './people-art';
import type { PageFrame, SpriteEntry } from './sprite-pages';
import { CoasterScene } from './coaster-scene';
import type { TrackHeatmap } from './track-heatmap';
import { WebGLTrackHeatmapPass } from './track-heatmap-pass-webgl';
import { TrenchIndex } from './trench-index';
import {
  TRENCH_ARCH_LEVELS,
  TRENCH_EDGE_OVERLAP,
  TRENCH_HALF_WIDTH,
  TRENCH_HEAD_DARK,
  TRENCH_HEAD_LIT,
  TRENCH_WALL_DARK,
  TRENCH_WALL_LIT,
  TRENCH_WALL_TEXTURE_HEIGHT,
  trenchFaceFacing,
  trenchFaces,
  wallStrips,
} from './trench-geometry';
import type { TrenchTile } from '../sim/track/trench';
import type { TrenchFace } from './trench-geometry';
import { buildTextureRuns } from './texture-runs';
import { chunkRange, LruCache, tileChunkRange } from './ground-chunks';
import {
  terrainBlendMaterial,
  terrainCornerBlendMaterial,
  terrainCornerFeatherSprite,
  terrainEdgeGrounding,
  terrainFeatherSprite,
  terrainGroundingSprite,
} from './terrain-blend';
import type { ChunkRange } from './ground-chunks';
import { sortByDepth } from './painter-order';
import { RideCellScene, isSlicedRide } from './ride-scene';
import { anchorKey, rotatedPositionSum } from './depth-key';
import { buildObjectPickTargets, pickTopmostObject } from '../input/object-picking';
import type { ObjectPickTarget } from '../input/object-picking';
import type { Rotation } from './projection';
import {
  GroundShadows,
  PATH_DEPTH_BIAS,
  SHADOW_RGB,
  WATER_SURFACE_RECEIVER,
} from './ground-shadows';
import type { GroundShadowTile } from './ground-shadows';
import { ParkLightBuffer, atmosphereAt, collectParkLights } from './night-lighting';
import type { Rgb } from './night-lighting';
import { WebGLNightPass } from './night-pass-webgl';
import {
  WATER_BED_TINT_GLSL,
  WATER_DEEP_GLSL,
  WATER_FOAM_GLSL,
  WATER_LOOK_GLSL,
  WATER_MID_GLSL,
  WATER_SHALLOW_GLSL,
  waterSkyLight,
} from './water-look';
import { ParkEffects } from './park-effects';
import { EffectArt, paintEffectCell } from './park-effect-art';
import {
  pathElementSprite,
  lowestPathBases,
  pathElementSurface,
  pathSupports,
  queueRailSprites,
  flowerBedSpriteName,
  pathSpriteName,
  pathAdditionSpriteName,
  parkEntranceSpriteKey,
  drawQueueTvFallback,
  litterSpriteName,
  rideSpriteFrame,
  rideSpriteKey,
  facilitySpriteKey,
  LITTER_SPRITE_SIZE,
  RIDE_HUT_SPRITE_BOUNDS,
  rideHutPlacement,
  rideHutSpriteKey,
  rideStationTiles,
  terrainTileAppearance,
  terrainTileCliffSprite,
  sceneryDepthTile,
  sceneryDrawZ,
  scenerySpriteSlope,
  scenerySpriteFrame,
  placedSceneryKey,
  wallSpriteName,
  spriteAnchorWorldOffset,
  terrainSurfaceSpriteName,
  WATER_BANK,
  nativeSpriteWorldOffset,
  waterFrameIndex,
  waterSpriteName,
} from './world-art';

const CELL = 64;
/** Present in the atlas only once the generated coaster art has been packed. */
const ATLAS_COLUMNS = 8;
const QUEUE_TV_FALLBACK = 38;
const FIRST_TERRAIN_TEXTURE = 52;
const FIRST_EFFECT_CELL = FIRST_TERRAIN_TEXTURE + TERRAIN_MATERIALS.length;
const ATLAS_ROWS = Math.ceil((FIRST_EFFECT_CELL + EffectArt.Count) / ATLAS_COLUMNS);
const UPRIGHT_EFFECT_MODE = -1;
const FLAT_EFFECT_MODE = -2;
const fallbackTerrainTextures = new Map(
  TERRAIN_MATERIALS.map(({ key }, i) => [terrainSurfaceSpriteName(key), FIRST_TERRAIN_TEXTURE + i]),
);
const FALLBACK_WIDTH = CELL * ATLAS_COLUMNS;
const FALLBACK_HEIGHT = CELL * ATLAS_ROWS;
const INSTANCE_FLOATS = 24;
/** Instance float holding the atlas page slot, then the ghost mode (0 none, 1 accepted, 2 refused). */
const SLOT_FLOAT = 17;
/** Instance float holding the horizontal anchor shift of a sprite quad, in sprite pixels. */
const ANCHOR_SHIFT_FLOAT = 16;
const GHOST_FLOAT = 18;
/** Instance float holding the object id written in ID mode (see object-kinds.ts). */
const OBJECT_ID_FLOAT = 19;
/** Instance float holding the world height of the sprite's ground anchor, before quad offsets. */
const ANCHOR_Z_FLOAT = 20;
/** Instance float scaling a sprite's baked heights: drawn height over atlas frame height. */
const HEIGHT_SCALE_FLOAT = 21;
/** Instance float selecting which strip of a terrain tile mesh is cut away or kept (see `holeDiscard`). */
const HOLE_FLOAT = 22;
/** Packed RGB sprite palette. Zero keeps the atlas colours. */
const TINT_FLOAT = 23;
/**
 * Window depth per level of world height. Every point on one pixel's view ray has a distinct
 * height, so higher is nearer: depth = 0.5 - height * DEPTH_PER_LEVEL (see docs.md, "Occlusion
 * model").
 */
export const DEPTH_PER_LEVEL = 1 / 1024;
const TERRAIN_FEATHER_MODE = 1.25;
/**
 * Mesh mode of a land-overlay tile. The overlay is drawn as part of the ground, before every
 * sprite and without writing depth, so anything standing on the surface wins its depth ties.
 */
const LAND_OVERLAY_MODE = 2.3;
const HABITAT_HEATMAP_MODE = 2.4;
const AQUARIUM_GLASS_MODE = 6.2;
const PASS_OPAQUE = 0;
const PASS_TRANSLUCENT = 1;
const PASS_GROUND_OVERLAY = 2;
const PASS_GROUND_SHADOW = 3;
const PASS_WATER_SHADOW = 4;
/** Screen length, in world pixels, of a tile edge: the period base of sale-border dashes. */
const TILE_EDGE_PIXELS = Math.hypot(TILE_W / 2, TILE_H / 2);
/** Opacity of footpath placement previews drawn in the world. */
const GHOST_ALPHA = 0.55;
/** Ghost mode flag for depth-tested See-Through visibility filters. */
const SEE_THROUGH_GHOST_MODE = 5;
/** Ghost mode flag for naturally translucent architectural canopies (e.g. Aviary Mesh Canopy). */
const TRANSLUCENT_CANOPY_GHOST_MODE = 6;
/** Natural translucent opacity for Aviary Mesh Canopy in standard view. */
const AVIARY_CANOPY_ALPHA = 0.72;
/** Atlas pages sampled by one draw call; a frame needing more splits into several draws. */
const TEXTURE_SLOTS = 8;
/** Resident WebGL2 atlas page pairs before LRU eviction deletes unused GPU textures. */
const MAX_GPU_PAGE_TEXTURES = 32;
/** Maximum atlas page uploads per live frame to prevent multi-page GPU stalls. */
const MAX_PAGE_UPLOADS_PER_FRAME = 2;
/** Per-frame CPU upload budget (ms) for lazy atlas page GPU uploads. */
const PAGE_UPLOAD_BUDGET_MS = 2.5;
const INITIAL_INSTANCE_CAPACITY = 16_384;
/**
 * Each instance is drawn as its own quad: four vertices carrying a copy of the instance's
 * attributes, joined by two indexed triangles in the vertex order of the old instanced strip. Small
 * instanced draws cost a per-instance setup on some WebGL implementations (SwiftShader spends
 * roughly 15 microseconds on each), and indexed quads let each run draw from an offset without
 * re-pointing every attribute.
 */
const QUAD_VERTICES = 4;
const QUAD_INDICES = 6;
const QUAD_FLOATS = QUAD_VERTICES * INSTANCE_FLOATS;

interface ViewportTarget {
  framebuffer: WebGLFramebuffer;
  texture: WebGLTexture;
  depth: WebGLRenderbuffer;
  width: number;
  height: number;
  ready: boolean;
}
/** World pixels per side of a cached ground texture; one texel per world pixel. */
const GROUND_CHUNK_SIZE = 512;
/** Backing texture density for cached ground chunks (2x Retina matches baked world sprites). */
const GROUND_CHUNK_SCALE = 2;
const GROUND_CHUNK_PIXELS = GROUND_CHUNK_SIZE * GROUND_CHUNK_SCALE;
const GROUND_CHUNK_CAPACITY = 24;
const BACKGROUND = [0.06, 0.08, 0.1, 1] as const;

function glslFloat(value: number): string {
  return Number.isInteger(value) ? `${value}.0` : String(value);
}

type SpriteBlendContext = Pick<
  WebGL2RenderingContext,
  'BLEND' | 'SRC_ALPHA' | 'ONE_MINUS_SRC_ALPHA' | 'enable' | 'blendFunc'
>;

export function enableSpriteAlphaBlending(gl: SpriteBlendContext): void {
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
}

export function terrainSpriteIndex(surface: number, slopeMask: number): number {
  let flatSprite: number;
  switch (surface) {
    case 0:
      flatSprite = 0;
      break;
    case 1:
      flatSprite = 2;
      break;
    case 2:
      return 8;
    case 3:
      return 9;
    case 4:
      flatSprite = 4;
      break;
    case 5:
      flatSprite = 6;
      break;
    case 6:
      return 10;
    default:
      return 0;
  }
  return flatSprite + (slopeMask ? 1 : 0);
}

export function staffSpriteName(kind: number): string {
  return `people/staff-costumes#${(kind >= 0 && kind <= 3 ? kind : 0) * 4}`;
}

export { guestFrame, guestSpriteIndex, guestSpriteName } from './people-art';

/** Object-ID image of one frame, drawn with the same instances and order as `draw`. */
export interface ObjectIdCapture {
  /** Backing-buffer pixels. */
  width: number;
  height: number;
  /** Object id per pixel, row-major with the top row first; 0 where nothing is drawn. */
  ids: Int32Array;
  /** Every atlas sprite instance drawn this frame, in painter order, in backing-buffer pixels. */
  sprites: OracleSprite[];
  /** Object kind of every id in the frame, ground and water included. */
  kinds: Map<number, string>;
  /** Atlas pages referenced by `sprites`. */
  pages: number[];
}

/** A sprite quad as the instance buffer holds it: world anchor after the quad-centre offset. */
interface SpriteQuad {
  x: number;
  y: number;
  /** Height of the quad centre (fixed point, Z_STEP per level). */
  z: number;
  width: number;
  height: number;
  /** Horizontal screen shift in sprite pixels. */
  anchorShift: number;
}

/**
 * Screen rectangle of a sprite quad exactly as the WebGL2 vertex shader places it, in backing
 * pixels (CSS pixels times `devicePixelRatio`).
 */
function spriteScreenRect(
  quad: SpriteQuad,
  map: MapExtent,
  camera: Pick<Camera, 'x' | 'y' | 'zoom' | 'rotation'>,
  viewportWidth: number,
  viewportHeight: number,
  devicePixelRatio: number,
): { left: number; top: number; width: number; height: number } {
  const [sx, sy] = worldToScreen(
    quad.x / TILE_UNITS,
    quad.y / TILE_UNITS,
    quad.z / Z_STEP,
    camera.rotation,
    map,
  );
  const centreX = (sx - camera.x) * camera.zoom + viewportWidth / 2;
  const centreY = (sy - camera.y) * camera.zoom + viewportHeight / 2;
  return {
    left: (centreX + (quad.anchorShift - quad.width / 2) * camera.zoom) * devicePixelRatio,
    top: (centreY - (quad.height / 2) * camera.zoom) * devicePixelRatio,
    width: quad.width * camera.zoom * devicePixelRatio,
    height: quad.height * camera.zoom * devicePixelRatio,
  };
}

/**
 * The oracle sprite of instance `index` of a WebGL2 instance buffer drawn with atlas `frame`:
 * its on-screen rectangle in backing pixels and the world height of its ground anchor.
 */
export function instanceOracleSprite(
  instanceData: Float32Array,
  index: number,
  id: number,
  frame: PageFrame,
  map: MapExtent,
  camera: Pick<Camera, 'x' | 'y' | 'zoom' | 'rotation'>,
  viewportWidth: number,
  viewportHeight: number,
  devicePixelRatio: number,
): OracleSprite {
  const at = index * INSTANCE_FLOATS;
  const quad: SpriteQuad = {
    x: instanceData[at],
    y: instanceData[at + 1],
    z: instanceData[at + 2],
    width: instanceData[at + 3],
    height: instanceData[at + 4],
    anchorShift: instanceData[at + ANCHOR_SHIFT_FLOAT],
  };
  return {
    id,
    page: frame.page,
    frame: { x: frame.x, y: frame.y, width: frame.width, height: frame.height },
    ...spriteScreenRect(quad, map, camera, viewportWidth, viewportHeight, devicePixelRatio),
    anchorHeight: instanceData[at + ANCHOR_Z_FLOAT] / Z_STEP,
    heightScale: instanceData[at + HEIGHT_SCALE_FLOAT],
  };
}

/** Extra per-instance mesh parameters: the tile strip a trench cuts, or the part of a texture shown. */
interface MeshExtras {
  /** Packed RGB for a solid foundation face. */
  colour?: number;
  /** See `holeDiscard`. */
  hole?: number;
  /** Fractions of the sprite frame shown: left, right, top, bottom. */
  crop?: readonly [number, number, number, number];
}
const NO_MESH_EXTRAS: MeshExtras = {};

/** Tint-slot code telling ground shading where a water surface lies (surface height + 1). */
function waterSurfaceCode(level: number): number {
  return level * Z_STEP - WATER_BANK.surfaceInset + 1;
}

/** Cliff faces take the water of the tile they face, which is what floods them. */
function cliffWaterMesh(map: MapData, x: number, y: number, direction: number): MeshExtras {
  const nx = x + DIR_DX[direction]!;
  const ny = y + DIR_DY[direction]!;
  if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) return NO_MESH_EXTRAS;
  const level = map.waterLevel?.[ny * map.width + nx] ?? 0;
  return level > 0 ? { colour: waterSurfaceCode(level) } : NO_MESH_EXTRAS;
}

/** What `captureObjectIds` needs to know about an instance beyond the instance buffer. */
interface CaptureRecord {
  id: number;
  kind: string;
  /** Atlas frame of a sprite instance; absent for meshes and fallback-atlas instances. */
  frame?: PageFrame;
}

/** GLSL helper writing an object id as RGB bytes (low byte in red) with alpha 1. */
const encodeObjectIdSource = `highp vec4 encodeObjectId(highp float id) {
  highp float value = floor(id + 0.5);
  highp float low = mod(value, 256.0);
  highp float mid = mod(floor(value / 256.0), 256.0);
  highp float high = floor(value / 65536.0);
  return vec4(low, mid, high, 255.0) / 255.0;
}`;

/** GLSL decoder for the RGBA8 height encoding of height-encoding.ts. */
const heightCodecSource = `highp float decodeHeight(highp vec4 texel) {
  highp float value = floor(texel.r * 255.0 + 0.5) * 256.0 + floor(texel.g * 255.0 + 0.5);
  return (value - ${glslFloat(HEIGHT_OFFSET)}) / ${glslFloat(HEIGHT_RESOLUTION)};
}
`;

/**
 * GLSL for the cut a trench makes in a terrain tile mesh. Tile-space `uv` runs across the tile in
 * view space; `hole` 1/2 discards the strip along u/v (the ground above the cut), 3/4 keeps only
 * that strip, slightly wider (the floor, which hides under the walls and the ground).
 */
const holeSource = `bool holeDiscard(float hole, vec2 uv) {
  if (hole < 0.5) return false;
  bool alongU = hole < 1.5 || (hole > 2.5 && hole < 3.5);
  float across = abs((alongU ? uv.y : uv.x) - 0.5);
  if (hole < 2.5) return across < ${glslFloat(TRENCH_HALF_WIDTH)};
  return across >= ${glslFloat(TRENCH_HALF_WIDTH + 2 * TRENCH_EDGE_OVERLAP)};
}`;

const vertexSource = `#version 300 es
precision highp float;
layout(location=0) in vec2 aCorner;
layout(location=1) in vec3 aWorld;
layout(location=2) in vec2 aSize;
layout(location=3) in vec4 aUvRect;
layout(location=4) in float aMeshMode;
layout(location=5) in vec4 aCornerHeights;
layout(location=6) in float aGridlines;
layout(location=7) in float aTerrainShade;
layout(location=8) in float aSlot;
layout(location=9) in float aAnchorShift;
layout(location=10) in float aGhost;
layout(location=11) in float aObjectId;
layout(location=12) in float aAnchorZ;
layout(location=13) in float aHeightScale;
layout(location=14) in float aHole;
layout(location=15) in float aSpriteTint;
uniform vec2 uViewport;
uniform vec2 uMapSize;
uniform vec2 uCamera;
uniform float uZoom;
uniform float uRotation;
out vec2 vUv;
out vec2 vTileUv;
out vec2 vWorldTile;
flat out float vMeshMode;
out float vGridlines;
out float vTerrainShade;
out float vWaterDepth;
flat out float vSlot;
flat out float vGhost;
flat out float vObjectId;
flat out float vAnchorZ;
flat out float vHeightScale;
flat out float vHole;
flat out highp float vSpriteTint;
out float vHeight;
void main() {
  bool tileMesh = aMeshMode > 0.5 && aMeshMode < 3.5;
  bool faceMesh = aMeshMode > 3.5 && aMeshMode < 6.5;
  bool foundationCap = aMeshMode > 6.5;
  float cornerHeight = aWorld.z;
  if ((aMeshMode > 0.5 && aMeshMode < 2.5) || aMeshMode > 2.5) {
    if (aCorner.x < 0.5 && aCorner.y < 0.5) cornerHeight = aCornerHeights.x;
    else if (aCorner.x >= 0.5 && aCorner.y < 0.5) cornerHeight = aCornerHeights.y;
    else if (aCorner.x >= 0.5 && aCorner.y >= 0.5) cornerHeight = aCornerHeights.z;
    else cornerHeight = aCornerHeights.w;
  }
  vec2 world = aWorld.xy;
  if (faceMesh) {
    world += aSize * aCorner.x;
    float topHeight = mix(aCornerHeights.x, aCornerHeights.y, aCorner.x);
    float bottomHeight = aMeshMode < 4.5 || aMeshMode > 5.5
      ? mix(aCornerHeights.w, aCornerHeights.z, aCorner.x)
      : aWorld.z;
    cornerHeight = mix(topHeight, bottomHeight, aCorner.y);
  } else if (foundationCap) {
    world += aSize * aCorner;
  }
  float z = tileMesh ? aWorld.z : cornerHeight;
  float rx = world.x / ${TILE_UNITS.toFixed(1)};
  float ry = world.y / ${TILE_UNITS.toFixed(1)};
  if (!tileMesh && uRotation > 0.5 && uRotation < 1.5) {
    float next = uMapSize.y - ry;
    ry = rx;
    rx = next;
  } else if (!tileMesh && uRotation > 1.5 && uRotation < 2.5) {
    rx = uMapSize.x - rx;
    ry = uMapSize.y - ry;
  } else if (!tileMesh && uRotation > 2.5) {
    float next = ry;
    ry = uMapSize.x - rx;
    rx = next;
  }
  vec2 screen = vec2((rx - ry) * ${glslFloat(TILE_W / 2)},
                     (rx + ry) * ${glslFloat(TILE_H / 2)} - z * ${glslFloat(Z_PIXELS / Z_STEP)});
  screen = (screen - uCamera) * uZoom + uViewport * 0.5;
  if (tileMesh) {
    vec2 tileOffset = vec2((aCorner.x - aCorner.y) * ${glslFloat(TILE_W / 2)},
                           (aCorner.x + aCorner.y) * ${glslFloat(TILE_H / 2)});
    tileOffset = (tileOffset - vec2(0.0, ${glslFloat(TILE_H / 2)})) * 1.0 +
                 vec2(0.0, ${glslFloat(TILE_H / 2)});
    float baseZ = aWorld.z;
    screen += tileOffset * uZoom;
    if (aMeshMode < 2.5)
      screen.y -= (cornerHeight - baseZ) * ${glslFloat(Z_PIXELS / Z_STEP)} * uZoom;
  } else if (!faceMesh && !foundationCap) {
    screen += (aCorner - 0.5) * aSize * uZoom;
    screen.x += aAnchorShift * uZoom;
  }
  vec2 spriteUv = vec2(aCorner.x, 1.0 - aCorner.y);
  vUv = mix(aUvRect.xy, aUvRect.zw, spriteUv);
  vTileUv = aCorner;
  vWorldTile = tileMesh ? vec2(rx, ry) + aCorner : world / ${TILE_UNITS.toFixed(1)};
  vMeshMode = aMeshMode;
  vGridlines = aGridlines;
  vTerrainShade = aTerrainShade;
  vWaterDepth = aWorld.z - cornerHeight;
  vSlot = aSlot;
  vGhost = aGhost;
  vObjectId = aObjectId;
  vAnchorZ = aAnchorZ / ${glslFloat(Z_STEP)};
  vHeightScale = aHeightScale;
  vHole = aHole;
  vSpriteTint = aSpriteTint;
  // Meshes carry their true height per vertex; a sprite without a baked height map stands as an
  // upright card whose height rises with its rows.
  if (aMeshMode > 2.5 && aMeshMode < 3.5) vHeight = aWorld.z / ${glslFloat(Z_STEP)};
  else if (aMeshMode > 0.5) vHeight = cornerHeight / ${glslFloat(Z_STEP)};
  else if (aMeshMode < -1.5) vHeight = vAnchorZ;
  else if (aMeshMode < -0.5) vHeight = vAnchorZ + (0.5 - aCorner.y) * aSize.y / ${glslFloat(Z_PIXELS)};
  else vHeight = vAnchorZ + (1.0 - aCorner.y) * aSize.y / ${glslFloat(Z_PIXELS)};
  // Meshes are planar per triangle, so their depth interpolates exactly from the vertices; sprite
  // fragments replace it with their baked per-pixel height.
  float depth = clamp(0.5 - vHeight * ${glslFloat(DEPTH_PER_LEVEL)}, 0.0, 1.0);
  gl_Position = vec4(screen.x / uViewport.x * 2.0 - 1.0,
                     1.0 - screen.y / uViewport.y * 2.0, depth * 2.0 - 1.0, 1.0);
}`;

const fragmentSource = `#version 300 es
precision highp float;
in vec2 vUv;
in vec2 vTileUv;
in vec2 vWorldTile;
flat in float vMeshMode;
in float vGridlines;
in float vTerrainShade;
in float vWaterDepth;
flat in float vSlot;
flat in float vGhost;
flat in highp float vObjectId;
flat in highp float vAnchorZ;
flat in float vHeightScale;
flat in float vHole;
flat in highp float vSpriteTint;
in float vHeight;
uniform float uIdMode;
uniform float uWaterTime;
uniform vec3 uWaterSky;
uniform vec3 uWaterSun;
${Array.from({ length: TEXTURE_SLOTS }, (_, slot) => `uniform sampler2D uAtlas${slot};`).join('\n')}
${Array.from({ length: TEXTURE_SLOTS }, (_, slot) => `uniform sampler2D uHeights${slot};`).join('\n')}
out vec4 outColor;
${encodeObjectIdSource}
${heightCodecSource}
${holeSource}
vec4 sampleHeights(vec2 uv) {
  int slot = int(vSlot + 0.5);
${Array.from({ length: TEXTURE_SLOTS - 1 }, (_, slot) => `  if (slot == ${slot}) return texture(uHeights${slot}, uv);`).join('\n')}
  return texture(uHeights${TEXTURE_SLOTS - 1}, uv);
}
vec4 sampleAtlas(vec2 uv) {
  int slot = int(vSlot + 0.5);
${Array.from({ length: TEXTURE_SLOTS - 1 }, (_, slot) => `  if (slot == ${slot}) return texture(uAtlas${slot}, uv);`).join('\n')}
  return texture(uAtlas${TEXTURE_SLOTS - 1}, uv);
}
/**
 * The land overlay on one tile: a dark wash over land the park does not own, with dashed sale
 * borders. vGridlines holds the bordered view edges (bit 0 v = 0, 1 u = 1, 2 v = 1, 3 u = 0) plus
 * 16 * the offer (1 land, 2 construction rights, 3 both).
 */
vec4 landOverlay() {
  int code = int(vGridlines + 0.5);
  int sale = code / 16;
  vec4 colour = vec4(0.04, 0.055, 0.04, 0.58);
  float width = max(fwidth(vTileUv.x), fwidth(vTileUv.y)) * 2.5;
  vec2 dash = sale == 1 ? vec2(8.0, 5.0) : sale == 2 ? vec2(4.0, 2.0) : vec2(5.0, 1.0);
  vec3 ink = sale == 2 ? vec3(0.39, 0.76, 0.91) : vec3(0.95, 0.81, 0.34);
  float edges[4] = float[4](vTileUv.y, 1.0 - vTileUv.x, 1.0 - vTileUv.y, vTileUv.x);
  float along[4] = float[4](vTileUv.x, vTileUv.y, vTileUv.x, vTileUv.y);
  for (int edge = 0; edge < 4; edge++) {
    if ((code & (1 << edge)) == 0 || edges[edge] > width) continue;
    if (mod(along[edge] * ${glslFloat(TILE_EDGE_PIXELS)}, dash.x) < dash.y) colour = vec4(ink, 1.0);
  }
  return colour;
}
${SPRITE_TINT_SHADER}
float causticWeb(vec2 p, float t) {
  vec2 q = p * 2.35;
  vec2 warp = vec2(
    sin(q.y * 1.35 + t * 0.72 + cos(q.x * 0.9 - t * 0.41) * 0.7),
    cos(q.x * 1.28 - t * 0.64 + sin(q.y * 1.05 + t * 0.48) * 0.7)
  );
  vec2 r = q + warp * 0.72;
  float w1 = 1.0 - abs(sin(r.x * 1.55 + r.y * 0.85 - t * 0.55));
  float w2 = 1.0 - abs(sin(r.x * 0.78 - r.y * 1.62 + t * 0.47));
  float web = max(pow(w1, 4.2), pow(w2, 4.2)) * 0.72 + pow(w1 * w2, 2.4) * 0.55;
  return clamp(web, 0.0, 1.0);
}
${WATER_LOOK_GLSL}
void main() {
  if (holeDiscard(vHole, vTileUv)) discard;
  if (vMeshMode > 2.5 && vMeshMode < 3.5 && vWaterDepth < 0.0) discard;
  // Water is fully procedural, so it skips the atlas fetch.
  outColor = vMeshMode > 2.5 && vMeshMode < 3.5 ? vec4(0.0, 0.0, 0.0, 1.0) : sampleAtlas(vUv);
  if (vSpriteTint > 0.0 && vMeshMode < 0.5) outColor.rgb = tintSprite(outColor.rgb, uint(vSpriteTint));
  float height = vHeight;
  if (vMeshMode < -0.5) {
    outColor.a *= vTerrainShade;
    if (outColor.a <= 0.0) discard;
  } else if (vMeshMode < 0.5) {
    if (outColor.a < 0.5) discard;
    vec4 baked = sampleHeights(vUv);
    if (baked.r > 0.0 || baked.g > 0.0) height = vAnchorZ + decodeHeight(baked) * vHeightScale;
  }
  gl_FragDepth = clamp(0.5 - height * ${glslFloat(DEPTH_PER_LEVEL)}, 0.0, 1.0);
  if (vGhost > 2.5 && vGhost < 4.5) gl_FragDepth = 0.0;
  if (vMeshMode > 1.4 && vMeshMode < 2.0) outColor = vec4(0.26, 0.53, 1.0, 0.32);
  if (vMeshMode > 1.9 && vMeshMode < 2.2) outColor = vec4(0.96, 0.2, 0.16, 0.38);
  if (vMeshMode > 2.2 && vMeshMode < 2.35) outColor = landOverlay();
  if (vMeshMode > 2.35 && vMeshMode < 2.5) {
    vec3 low = vec3(${HABITAT_HEATMAP_LOW.join(', ')});
    vec3 high = vec3(${HABITAT_HEATMAP_HIGH.join(', ')});
    outColor = vec4(mix(low, high, vGridlines / 1000.0), ${HABITAT_HEATMAP_ALPHA});
  }
  if (vMeshMode > 1.4 && vMeshMode < 2.2) {
    vec2 edge = min(vTileUv, 1.0 - vTileUv);
    float width = max(fwidth(vTileUv.x), fwidth(vTileUv.y)) * (vMeshMode < 1.6 ? 0.55 : 1.3);
    float line = 1.0 - smoothstep(width, width * 1.8, min(edge.x, edge.y));
    vec3 border = vMeshMode > 1.9
      ? vec3(1.0, 0.28, 0.22)
      : vMeshMode < 1.6
        ? vec3(0.65, 0.82, 1.0)
        : vec3(1.0);
    outColor.rgb = mix(outColor.rgb, border, line);
    outColor.a = max(outColor.a, line * 0.95);
  }
  if (vMeshMode > 4.5 && vMeshMode < 5.5) outColor = vec4(0.37, 0.29, 0.18, 1.0);
  if (vMeshMode > 5.5 && vMeshMode < 6.0) {
    uint rgb = uint(vSpriteTint);
    outColor = vec4(vec3((rgb >> 16u) & 255u, (rgb >> 8u) & 255u, rgb & 255u) / 255.0, 1.0);
  }
  if (vMeshMode > 6.0 && vMeshMode < 6.5) {
    float clarity = clamp(vTerrainShade, 0.0, 1.0);
    float causticScale = clarity * clarity * (0.35 + 0.65 * clarity);
    float waterRatio = clamp(vGridlines, 0.0, 1.0);
    float waterTopUv = 1.0 - waterRatio;
    float panelPos = vWorldTile.x + vWorldTile.y;
    float sheen1 = exp(-pow((vTileUv.x * 0.85 - vTileUv.y * 0.55 - 0.12) * 9.0, 2.0));
    float sheen2 = exp(-pow((vTileUv.x * 0.85 - vTileUv.y * 0.55 - 0.34) * 14.0, 2.0)) * 0.55;
    float sheen = clamp(sheen1 + sheen2, 0.0, 1.0);
    if (waterRatio <= 0.01 || vTileUv.y < waterTopUv - 0.024) {
      outColor = vec4(mix(vec3(0.76, 0.94, 1.0), vec3(0.96, 0.99, 1.0), sheen * 0.6), 0.16 + sheen * 0.15);
    } else if (abs(vTileUv.y - waterTopUv) <= 0.032) {
      float menShimmer = 0.5 + 0.5 * sin(panelPos * 9.5 + uWaterTime * 1.35);
      vec3 menColor = mix(vec3(0.54, 0.74, 0.60), vec3(0.80, 0.95, 0.98), clarity);
      menColor = mix(menColor, vec3(0.94, 0.99, 1.0), menShimmer * 0.28 * clarity);
      outColor = vec4(menColor, 0.62 + menShimmer * 0.08);
    } else {
      float depthFrac = clamp((vTileUv.y - waterTopUv) / max(0.05, 1.0 - waterTopUv), 0.0, 1.0);
      // Soft vertical water-depth gradient across the acrylic panel so marine life pops cleanly
      vec3 clearCol = mix(vec3(0.18, 0.42, 0.49), vec3(0.08, 0.26, 0.34), pow(depthFrac, 0.85));
      vec3 murkyCol = mix(vec3(0.17, 0.36, 0.25), vec3(0.09, 0.22, 0.15), pow(depthFrac, 0.85));
      vec3 col = mix(murkyCol, clearCol, clarity);
      // World-continuous underwater caustic refraction ribbons dancing in the water volume
      float web = causticWeb(vec2(panelPos * 0.85, depthFrac * 1.45), uWaterTime * 0.85);
      float ray = 0.5 + 0.5 * sin((panelPos * 2.4 - depthFrac * 1.8) * 3.14159 + uWaterTime * 0.65);
      float caustic = (web * 0.72 + pow(ray, 3.0) * 0.28) * (1.0 - depthFrac * 0.52) * causticScale;
      col = mix(col, vec3(0.58, 0.82, 0.86), caustic * 0.22 + sheen * 0.14);
      float alpha = mix(0.72, 0.35, clarity) + depthFrac * 0.10 + sheen * 0.07;
      outColor = vec4(col, clamp(alpha, 0.24, 0.85));
    }
  }
  if (vMeshMode > 6.5) {
    uint rgb = uint(vSpriteTint);
    outColor = vec4(vec3((rgb >> 16u) & 255u, (rgb >> 8u) & 255u, rgb & 255u) / 255.0, 1.0);
  }
  if (vMeshMode > 2.5 && vMeshMode < 3.5) {
    if (vTerrainShade >= 3.5) {
      // Submerged Aquarium tank seabed clear deep tropical teal + seamless world-space caustic light ribbons
      float clarity = clamp(vTerrainShade - 4.0, 0.0, 1.0);
      float causticScale = clarity * clarity * (0.35 + 0.65 * clarity);
      float webA = causticWeb(vWorldTile * 1.08, uWaterTime);
      float webB = causticWeb(vWorldTile * 1.82 + vec2(3.7, -2.1), -uWaterTime * 0.78);
      float caustic = clamp(webA * 0.74 + webB * 0.42, 0.0, 1.0) * causticScale;
      vec3 clearBed = vec3(0.11, 0.34, 0.41);
      vec3 murkyBed = vec3(0.16, 0.34, 0.23);
      vec3 bedCol = mix(murkyBed, clearBed, clarity);
      bedCol = mix(bedCol, vec3(0.58, 0.81, 0.85), caustic * 0.30);
      outColor = vec4(bedCol, mix(0.74, 0.72, clarity));
    } else {
      float depth = vWaterDepth;
      int shoreCode = int(vGridlines + 0.5);
      int shoreEdges = shoreCode & 15;
      float sc0 = float((shoreCode >> 4) & 7);
      float sc1 = float((shoreCode >> 7) & 7);
      float sc2 = float((shoreCode >> 10) & 7);
      float sc3 = float((shoreCode >> 13) & 7);
      float shoreDist = mix(mix(sc0, sc1, vTileUv.x), mix(sc3, sc2, vTileUv.x), vTileUv.y) * (3.0 / 7.0);
      vec2 p = vWorldTile;
      float t = uWaterTime;
      // Waterline lapping: the foam line creeps up and back down the bank.
      float foam = 0.0;
      if (depth < ${glslFloat(WATER_BANK.foamDepth * 1.6 + 2.5)} || shoreEdges > 0) {
      float lap = sin(t * 0.55 + (p.x + p.y) * 0.9 + sin((p.x - p.y) * 1.3) * 1.2);
      float bankBand = 1.0 - smoothstep(0.0, ${glslFloat(WATER_BANK.foamDepth * 1.6)}, depth + lap * 2.2);
      float edgeBand = 0.0;
      if (shoreEdges > 0) {
        float reach = 0.1 + 0.025 * lap;
        if ((shoreEdges & 1) != 0) edgeBand = max(edgeBand, 1.0 - smoothstep(0.0, reach, vTileUv.y));
        if ((shoreEdges & 2) != 0) edgeBand = max(edgeBand, 1.0 - smoothstep(0.0, reach, 1.0 - vTileUv.x));
        if ((shoreEdges & 4) != 0) edgeBand = max(edgeBand, 1.0 - smoothstep(0.0, reach, 1.0 - vTileUv.y));
        if ((shoreEdges & 8) != 0) edgeBand = max(edgeBand, 1.0 - smoothstep(0.0, reach, vTileUv.x));
      }
      foam = waterFoam(p, t, max(bankBand, edgeBand * 0.85));
      }
      // Aquarium tank tops (shade 2 + clarity) and open water share one lit surface.
      bool tank = vTerrainShade >= 1.5;
      float clarity = clamp(vTerrainShade - 2.0, 0.0, 1.0);
      float depthMix = tank
        ? mix(0.55, 0.12, clarity)
        : clamp(max(
            smoothstep(2.0, ${glslFloat(WATER_BANK.deepDepth)}, depth),
            smoothstep(0.15, 2.6, shoreDist) * 0.85
          ), 0.0, 1.0);
      vec3 body = depthMix < 0.5
        ? mix(${WATER_SHALLOW_GLSL}, ${WATER_MID_GLSL}, depthMix * 2.0)
        : mix(${WATER_MID_GLSL}, ${WATER_DEEP_GLSL}, depthMix * 2.0 - 1.0);
      if (tank) {
        float deep = smoothstep(${glslFloat(WATER_BANK.shallowDepth)}, ${glslFloat(WATER_BANK.deepDepth)}, depth);
        vec3 clearSurf = mix(vec3(0.14, 0.39, 0.46), vec3(0.10, 0.31, 0.38), deep * 0.42);
        vec3 murkySurf = mix(vec3(0.19, 0.38, 0.26), vec3(0.13, 0.27, 0.19), deep * 0.5);
        body = mix(${WATER_MID_GLSL}, mix(murkySurf, clearSurf, clarity), 0.8);
      }
      WaterLight lit = waterLight(p, t, body, depthMix, tank ? 0.7 : 1.0);
      vec3 col = lit.colour;
      if (!tank && depthMix < 0.85) {
        // Soft sun caustics on the visible bed in the shallows.
        col += vec3(0.08, 0.08, 0.05) * waterBedCaustic(p, t) * (1.0 - depthMix / 0.85) * (1.0 - foam);
      }
      outColor.rgb = mix(col, ${WATER_FOAM_GLSL}, foam * (tank ? 0.35 : 0.6));
      outColor.a = tank
        ? max(mix(mix(0.76, 0.41, clarity), 0.9, lit.alpha - 0.4), foam * 0.4)
        : max(lit.alpha, foam * 0.7);
    }
  }
  if ((vMeshMode > 0.5 && vMeshMode < 1.5) || (vMeshMode > 3.5 && vMeshMode < 4.5)) {
    if (vTerrainShade > 1.0) {
      float lift = vTerrainShade - 1.0;
      outColor.rgb = outColor.rgb * vec3(1.0 + lift * 1.11, 1.0 + lift * 1.09, 1.0 + lift * 0.88)
        + vec3(0.022, 0.022, 0.010) * lift;
    } else if (vTerrainShade < 1.0) {
      float dim = 1.0 - vTerrainShade;
      outColor.rgb *= vec3(1.0 - dim * 1.10, 1.0 - dim * 1.04, 1.0 - dim * 0.94);
    }
  }
  if (vSpriteTint > 0.5 && ((vMeshMode > 0.5 && vMeshMode < 1.5) || (vMeshMode > 3.5 && vMeshMode < 4.5))) {
    // Ground under or beside water carries the water surface height (+1) in its tint slot.
    float below = (vSpriteTint - 1.0) - vHeight * ${glslFloat(Z_STEP)};
    float submerged = smoothstep(0.0, 5.0, below);
    float lum = dot(outColor.rgb, vec3(0.3, 0.59, 0.11));
    vec3 bed = mix(vec3(lum), outColor.rgb, 0.5) * ${WATER_BED_TINT_GLSL} + vec3(0.03, 0.035, 0.02);
    bed = mix(bed, bed * vec3(0.72, 0.82, 0.84), smoothstep(8.0, 80.0, below));
    outColor.rgb = mix(outColor.rgb, bed, submerged);
    float wet = (1.0 - smoothstep(0.0, 12.0, -below)) * (1.0 - submerged);
    outColor.rgb *= 1.0 - wet * 0.3;
  }
  if (vGhost > 5.5) {
    outColor.a *= ${glslFloat(AVIARY_CANOPY_ALPHA)};
  } else if (vGhost > 4.5) {
    outColor.a *= ${glslFloat(SEE_THROUGH_ALPHA)};
  } else if (vGhost > 0.5) {
    outColor.a *= ${glslFloat(GHOST_ALPHA)};
    if (vGhost == 2.0 || vGhost == 4.0) outColor.rgb = mix(outColor.rgb, vec3(0.9, 0.16, 0.14), 0.6);
  }
  if (vGridlines > 0.5 && vMeshMode > 0.5 && vMeshMode < 1.5) {
    vec2 edge = min(vTileUv, 1.0 - vTileUv);
    float width = max(fwidth(vTileUv.x), fwidth(vTileUv.y)) * 1.2;
    float line = 1.0 - smoothstep(width, width * 1.8, min(edge.x, edge.y));
    outColor.rgb = mix(outColor.rgb, outColor.rgb * 0.9, line * 0.1);
    int contourEdges = int(vGridlines + 0.5) - 1;
    float contour = 0.0;
    float contourWidth = max(fwidth(vTileUv.x), fwidth(vTileUv.y)) * 1.1;
    if ((contourEdges & 1) != 0)
      contour = max(contour, 1.0 - smoothstep(contourWidth, contourWidth * 1.8, vTileUv.y));
    if ((contourEdges & 2) != 0)
      contour = max(contour, 1.0 - smoothstep(contourWidth, contourWidth * 1.8, 1.0 - vTileUv.x));
    if ((contourEdges & 4) != 0)
      contour = max(contour, 1.0 - smoothstep(contourWidth, contourWidth * 1.8, 1.0 - vTileUv.y));
    if ((contourEdges & 8) != 0)
      contour = max(contour, 1.0 - smoothstep(contourWidth, contourWidth * 1.8, vTileUv.x));
    outColor.rgb = mix(outColor.rgb, vec3(0.07, 0.1, 0.05), contour * 0.45);
  }
  if (uIdMode > 0.5) {
    if (
      (vGhost > 0.5 && vGhost < 5.5) ||
      (vMeshMode > 1.4 && vMeshMode < 2.2) ||
      (vMeshMode > 6.0 && vMeshMode < 6.5)
    )
      discard;
    outColor = encodeObjectId(vObjectId);
  }
}`;

/** Depth-only pass over terrain meshes: depth comes from the vertex shader. */
const depthFragmentSource = `#version 300 es
precision highp float;
in vec2 vTileUv;
flat in float vHole;
out vec4 outColor;
${holeSource}
void main() {
  if (holeDiscard(vHole, vTileUv)) discard;
  outColor = vec4(0.0);
}`;

// Shadows carry the receiver's elevation in gl_Position, so opaque ground and sprites can
// reject covered fragments before the penumbra is shaded. This pass has no atlas reads.
const shadowVertexSource = `#version 300 es
precision highp float;
layout(location=0) in vec2 aCorner;
layout(location=1) in vec3 aWorld;
layout(location=2) in vec2 aInverseRadius;
layout(location=3) in vec4 aCentreAndMax;
layout(location=5) in vec4 aHeights;
layout(location=6) in float aMinU;
layout(location=7) in float aOpacity;
layout(location=9) in float aMinV;
layout(location=10) in float aAxisX;
layout(location=11) in float aAxisY;
layout(location=12) in float aRibbonHalf;
layout(location=13) in float aFeather;
layout(location=14) in float aHole;
layout(location=15) in float aWater;
uniform vec2 uViewport;
uniform vec2 uCamera;
uniform float uZoom;
out vec2 vLocal;
out vec2 vTileUv;
out float vHeight;
flat out vec2 vInvRadius;
flat out vec2 vRibbon;
flat out float vWater;
flat out float vOpacity;
flat out float vHole;
void main() {
  vec2 uv = aCorner;
  float z;
  if (aHeights.x + aHeights.z == aHeights.y + aHeights.w) {
    uv = mix(vec2(aMinU, aMinV), aCentreAndMax.zw, aCorner);
    z = aHeights.x + dot(uv, aHeights.yw - aHeights.xx);
  } else {
    z = mix(mix(aHeights.x, aHeights.y, uv.x), mix(aHeights.w, aHeights.z, uv.x), uv.y);
  }
  vec2 view = aWorld.xy / ${glslFloat(TILE_UNITS)} + uv;
  vec2 screen = vec2((view.x - view.y) * ${glslFloat(TILE_W / 2)},
                     (view.x + view.y) * ${glslFloat(TILE_H / 2)} - z * ${glslFloat(Z_PIXELS / Z_STEP)});
  screen = (screen - uCamera) * uZoom + uViewport * 0.5;
  vec2 delta = uv - aCentreAndMax.xy;
  vLocal = vec2(dot(delta, vec2(aAxisX, aAxisY)),
                dot(delta, vec2(-aAxisY, aAxisX)));
  vTileUv = uv;
  vHeight = z / ${glslFloat(Z_STEP)};
  vInvRadius = aInverseRadius;
  vRibbon = vec2(aRibbonHalf, aFeather);
  vWater = aWater;
  vOpacity = aOpacity;
  vHole = aHole;
  float bias = aWater == ${glslFloat(WATER_SURFACE_RECEIVER)} ? 0.002 : ${glslFloat(PATH_DEPTH_BIAS)};
  float depth = clamp(0.5 - (vHeight + bias) * ${glslFloat(DEPTH_PER_LEVEL)}, 0.0, 1.0);
  gl_Position = vec4(screen.x / uViewport.x * 2.0 - 1.0,
                     1.0 - screen.y / uViewport.y * 2.0, depth * 2.0 - 1.0, 1.0);
}`;

const shadowFragmentSource = `#version 300 es
precision highp float;
in vec2 vLocal;
in vec2 vTileUv;
in float vHeight;
flat in vec2 vInvRadius;
flat in vec2 vRibbon;
flat in float vWater;
flat in float vOpacity;
flat in float vHole;
out vec4 outColor;
${holeSource}
void main() {
  if (vHeight < vWater || holeDiscard(vHole, vTileUv)) discard;
  float weight;
  if (vRibbon.x > 0.0 && vRibbon.y > 0.0) {
    float sy = vLocal.y * vInvRadius.y;
    float side = 1.0 - sy * sy;
    float endW = clamp((vRibbon.x + vRibbon.y - abs(vLocal.x)) / (2.0 * vRibbon.y), 0.0, 1.0);
    if (side <= 0.0 || endW <= 0.0) discard;
    weight = side * side * endW;
  } else {
    float ax = max(0.0, abs(vLocal.x) - vRibbon.x) * vInvRadius.x;
    float sy = vLocal.y * vInvRadius.y;
    float falloff = 1.0 - (ax * ax + sy * sy);
    if (falloff <= 0.0) discard;
    weight = falloff * falloff;
  }
  outColor = vec4(${SHADOW_RGB.map((channel) => channel / 255).join(', ')}, vOpacity * weight);
}`;

const groundVertexSource = `#version 300 es
precision highp float;
layout(location=0) in vec2 aCorner;
uniform vec4 uRect;
uniform vec2 uViewport;
uniform vec2 uCamera;
uniform float uZoom;
out vec2 vUv;
void main() {
  vec2 world = mix(uRect.xy, uRect.zw, aCorner);
  vec2 screen = (world - uCamera) * uZoom + uViewport * 0.5;
  gl_Position = vec4(screen.x / uViewport.x * 2.0 - 1.0,
                     1.0 - screen.y / uViewport.y * 2.0, 0.0, 1.0);
  vUv = vec2(aCorner.x, 1.0 - aCorner.y);
}`;

const groundFragmentSource = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uGround;
uniform float uIdMode;
uniform vec3 uSky;
out vec4 outColor;
${encodeObjectIdSource}
void main() {
  outColor = texture(uGround, vUv);
  vec3 background = vec3(${BACKGROUND.slice(0, 3).map(glslFloat).join(', ')});
  bool isBackground = all(lessThan(abs(outColor.rgb - background), vec3(0.5 / 255.0)));
  if (uIdMode > 0.5) {
    if (isBackground) discard;
    outColor = encodeObjectId(${glslFloat(GROUND_OBJECT_ID)});
  } else if (isBackground) {
    outColor.rgb = uSky;
  }
}`;

interface TileLists {
  map: MapData;
  rotation: Rotation;
  /** Tile indices whose water plane intersects their terrain. */
  water: Int32Array;
  waterX: Float32Array;
  waterY: Float32Array;
}

interface GroundIndex {
  map: MapData;
  rotation: Rotation;
  minCx: number;
  minCy: number;
  columns: number;
  rows: number;
  /** CSR offsets into `tiles` per chunk cell, row-major from (minCx, minCy). */
  starts: Int32Array;
  tiles: Int32Array;
}

/** WebGL2 renderer drawing atlas pages through an instanced quad batch in painter order. */
export class WebGL2Renderer implements Renderer {
  private readonly reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  readonly backend = 'WebGL2';
  private canvas: HTMLCanvasElement | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private map: MapData | null = null;
  private pickCacheKey = '';
  private pickCacheSnapshot: Snapshot | null = null;
  private pickTargets: ObjectPickTarget[] = [];
  private program: WebGLProgram | null = null;
  private depthProgram: WebGLProgram | null = null;
  private depthUniforms: {
    viewport: WebGLUniformLocation | null;
    mapSize: WebGLUniformLocation | null;
    camera: WebGLUniformLocation | null;
    zoom: WebGLUniformLocation | null;
    rotation: WebGLUniformLocation | null;
  } | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private quadBuffer: WebGLBuffer | null = null;
  private quadIndexBuffer: WebGLBuffer | null = null;
  /** Quads covered by the corner and index buffers. */
  private quadCapacity = 0;
  private instanceBuffer: WebGLBuffer | null = null;
  private groundDepthVao: WebGLVertexArrayObject | null = null;
  private groundDepthBuffer: WebGLBuffer | null = null;
  private groundDepthKey = '';
  private groundDepthCount = 0;
  private fallbackTexture: WebGLTexture | null = null;
  private readonly pageTextures = new Map<number, WebGLTexture>();
  private readonly pageHeightTextures = new Map<number, WebGLTexture>();
  private readonly pendingColorUploads = new Set<number>();
  private readonly pendingHeightUploads = new Set<number>();
  private readonly pageLastUsedFrame = new Map<number, number>();
  private frameCounter = 0;
  private uploadsThisFrame = 0;
  /** While the park is hidden behind its loading veil, page uploads are not spread over frames. */
  private warmingUp = false;
  private frameUploadLimit = MAX_PAGE_UPLOADS_PER_FRAME;
  private uploadStartMs = 0;
  /** Bound for pages without heights: (0, 0) in RG8, so sprites fall back to an upright card. */
  private fallbackHeightTexture: WebGLTexture | null = null;
  private readonly coasterScene = new CoasterScene();
  private readonly trenches = new TrenchIndex();
  private readonly rideCells = new RideCellScene();
  private uniforms: {
    atlas: (WebGLUniformLocation | null)[];
    heights: (WebGLUniformLocation | null)[];
    viewport: WebGLUniformLocation | null;
    mapSize: WebGLUniformLocation | null;
    camera: WebGLUniformLocation | null;
    zoom: WebGLUniformLocation | null;
    rotation: WebGLUniformLocation | null;
    idMode: WebGLUniformLocation | null;
    waterTime: WebGLUniformLocation | null;
    waterSky: WebGLUniformLocation | null;
    waterSun: WebGLUniformLocation | null;
  } | null = null;
  private idMode = false;
  private waterTime = 0;
  private waterSky: readonly [number, number, number] = [0, 0, 0];
  private waterSun: readonly [number, number, number] = [0, 0, 0];
  private nextObjectId = FIRST_INSTANCE_OBJECT_ID;
  /** Per-instance capture data, indexed like `instanceData`, while `captureObjectIds` runs. */
  private captureRecords: (CaptureRecord | undefined)[] | null = null;
  private instanceData = new Float32Array(INITIAL_INSTANCE_CAPACITY * INSTANCE_FLOATS);
  private depths = new Int32Array(INITIAL_INSTANCE_CAPACITY);
  private pageIds = new Int16Array(INITIAL_INSTANCE_CAPACITY);
  /**
   * Draw pass per instance: `PASS_OPAQUE`, `PASS_GROUND_OVERLAY` for the land overlay, or
   * `PASS_TRANSLUCENT` for water, patrol overlays and previews.
   */
  private translucent = new Uint8Array(INITIAL_INSTANCE_CAPACITY);
  /** Index in `runs` of the first opaque run, after the ground-overlay runs. */
  private opaqueRun = 0;
  private shadowRun = 0;
  private shadowProgram: WebGLProgram | null = null;
  private shadowUniforms: {
    viewport: WebGLUniformLocation | null;
    camera: WebGLUniformLocation | null;
    zoom: WebGLUniformLocation | null;
  } | null = null;
  /** Index in `runs` of the first translucent run. */
  private translucentRun = 0;
  /** Index in `runs` of the first water-surface/aquarium shadow run (after translucent water). */
  private waterShadowRun = 0;
  private readonly runs: { start: number; count: number; pages: number[] }[] = [];
  /** Painter-ordered instances, four vertex copies each (see QUAD_VERTICES). */
  private quadData = new Float32Array(INITIAL_INSTANCE_CAPACITY * QUAD_FLOATS);
  private readonly projected = new Float64Array(2);
  private readonly tileCoordinates = new Int32Array(2);
  private order = new Int32Array(INITIAL_INSTANCE_CAPACITY);
  private partition = new Int32Array(INITIAL_INSTANCE_CAPACITY);
  private orderedPages = new Int16Array(INITIAL_INSTANCE_CAPACITY);
  private bufferCapacity = 0;
  private groundProgram: WebGLProgram | null = null;
  private groundUniforms: {
    ground: WebGLUniformLocation | null;
    rect: WebGLUniformLocation | null;
    viewport: WebGLUniformLocation | null;
    camera: WebGLUniformLocation | null;
    zoom: WebGLUniformLocation | null;
    idMode: WebGLUniformLocation | null;
    sky: WebGLUniformLocation | null;
  } | null = null;
  private groundFramebuffer: WebGLFramebuffer | null = null;
  private readonly viewportTargets = new Map<string, ViewportTarget>();
  private tileCaptureTarget: ViewportTarget | null = null;
  private tileCapturePixels: Uint8Array | null = null;
  private readonly groundChunks = new LruCache<WebGLTexture>(GROUND_CHUNK_CAPACITY, (texture) =>
    this.gl?.deleteTexture(texture),
  );
  /** Frame stamp per tile, so the terrain depth pass draws each visible tile once. */
  private groundStamps = new Uint32Array(0);
  private groundStamp = 0;
  private groundIndex: GroundIndex | null = null;
  private groundRotation: Rotation = 0;
  private groundCutHeight: number | null = null;
  private groundArtReady = false;
  private buildingGroundChunk = false;
  private groundChunkMissingWorldPage = false;
  private tileLists: TileLists | null = null;
  private count = 0;
  private ghosts: readonly PathPieceGhost[] = [];
  private spriteGhosts: readonly SpriteGhost[] = [];
  private patrolStaffId: number | null = null;
  private patrolPreview: readonly [number, number] | null = null;
  private patrolPreviewRemove = false;
  private ghostMode = 0;
  private spriteTint = 0;
  private landOverlay = false;
  private habitatHeatmap: HabitatHeatmap | null = null;
  private trackHeatmap: TrackHeatmap | null = null;
  private trackHeatmapPass: WebGLTrackHeatmapPass | null = null;
  private undergroundView = false;
  private viewVisibility: ViewVisibility = defaultViewVisibility();
  private activeVisibility: ViewVisibility = defaultViewVisibility();
  private activeCutHeight: number | null = null;
  private visibleCount = 0;
  private gridlinesActive = false;
  private dpr = 1;
  private nightPass: WebGLNightPass | null = null;
  private readonly parkEffects = new ParkEffects();
  private readonly poppedBalloons = new Set<number>();
  private lastBalloonEpoch = 0;
  private lastBalloonTick = -1;
  private readonly lampLights = new ParkLightBuffer();
  private readonly groundShadows = new GroundShadows();
  private readonly shadowCorners = new Float32Array(4);
  private lost = false;
  private readonly onLost = (event: Event): void => {
    event.preventDefault();
    this.lost = true;
  };
  private readonly onRestored = (): void => {
    this.lost = false;
    this.nightPass?.reset();
    this.trackHeatmapPass = null;
    this.viewportTargets.clear();
    this.initializeResources();
  };

  get visibleSpriteCount(): number {
    return this.visibleCount;
  }

  popBalloon(id: number, color: number, x: number, y: number, z: number): void {
    this.poppedBalloons.add(id);
    this.parkEffects.addBalloonPop(x, y, z, color, performance.now());
  }

  isBalloonPopped(id: number): boolean {
    return this.poppedBalloons.has(id);
  }

  objectTargets(
    snapshot: Snapshot | null,
    camera: Camera,
    viewport: { width: number; height: number },
  ): readonly ObjectPickTarget[] {
    if (!this.map) return [];
    const vis = camera.viewVisibility ?? this.viewVisibility;
    const effectiveCamera = camera.viewVisibility ? camera : { ...camera, viewVisibility: vis };
    const key = `${snapshot?.revision ?? -1}:${camera.x}:${camera.y}:${camera.zoom}:${camera.rotation}:${viewport.width}:${viewport.height}:${spritePages.version}:${viewVisibilitySignature(vis)}`;
    if (key !== this.pickCacheKey || snapshot !== this.pickCacheSnapshot) {
      this.pickTargets = buildObjectPickTargets(
        snapshot,
        this.map,
        effectiveCamera,
        viewport,
        spritePages,
      );
      this.pickCacheKey = key;
      this.pickCacheSnapshot = snapshot;
    }
    return this.pickTargets;
  }

  pickObject(
    snapshot: Snapshot | null,
    camera: Camera,
    screenX: number,
    screenY: number,
    viewport: { width: number; height: number },
  ): ObjectPickTarget | null {
    return pickTopmostObject(this.objectTargets(snapshot, camera, viewport), screenX, screenY);
  }

  attach(canvas: HTMLCanvasElement): void {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: true });
    if (!gl) throw new Error('WebGL2 unavailable');
    this.canvas = canvas;
    this.gl = gl;
    canvas.addEventListener('webglcontextlost', this.onLost);
    canvas.addEventListener('webglcontextrestored', this.onRestored);
    this.initializeResources();
  }

  resize(width: number, height: number, devicePixelRatio: number): void {
    if (!this.canvas) return;
    this.dpr = devicePixelRatio;
    this.canvas.width = Math.max(1, Math.round(width * devicePixelRatio));
    this.canvas.height = Math.max(1, Math.round(height * devicePixelRatio));
    this.gl?.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  setMap(map: MapData): void {
    this.invalidateGroundFor(this.map, map);
    this.groundDepthKey = '';
    this.map = map;
    this.pickCacheKey = '';
    this.pickCacheSnapshot = null;
  }

  setUndergroundView(visible: boolean): void {
    this.undergroundView = visible;
  }

  setViewVisibility(visibility: ViewVisibility): void {
    this.viewVisibility = cloneViewVisibility(visibility);
  }

  setHabitatHeatmap(heatmap: HabitatHeatmap | null): void {
    this.habitatHeatmap = heatmap;
  }

  setTrackHeatmap(heatmap: TrackHeatmap | null): void {
    this.trackHeatmap = heatmap;
  }

  setLandOverlay(visible: boolean): void {
    this.landOverlay = visible;
  }

  setGhosts(ghosts: readonly PathPieceGhost[]): void {
    this.ghosts = ghosts;
  }

  setSpriteGhosts(ghosts: readonly SpriteGhost[]): void {
    this.spriteGhosts = ghosts;
  }

  private heldPerson: { person: 'guest' | 'staff'; id: number } | null = null;
  private heldGuestSlot = -1;
  private heldStaffSlot = -1;

  setHeldPerson(person: 'guest' | 'staff' | null, id = -1): void {
    this.heldPerson = person ? { person, id } : null;
  }

  private resolveHeldSlots(snapshot: Snapshot | null): void {
    const held = this.heldPerson;
    this.heldGuestSlot =
      held?.person === 'guest' && snapshot ? snapshot.guestIds.indexOf(held.id) : -1;
    this.heldStaffSlot =
      held?.person === 'staff' && snapshot ? snapshot.staffIds.indexOf(held.id) : -1;
  }

  setPatrolStaff(staffId: number | null): void {
    this.patrolStaffId = staffId;
  }

  setPatrolPreview(tile: readonly [number, number] | null, remove: boolean): void {
    this.patrolPreview = tile;
    this.patrolPreviewRemove = remove;
  }

  draw(snapshot: Snapshot | null, camera: Camera): void {
    if (!this.renderFrame(snapshot, camera, null)) return;
    this.visibleCount = this.count;
  }

  drawViewports(
    snapshot: Snapshot | null,
    viewports: readonly RenderViewport[],
    refreshIds: readonly string[],
  ): void {
    const gl = this.gl;
    const canvas = this.canvas;
    if (!gl || !canvas) return;
    const active = new Set(viewports.map((viewport) => viewport.id));
    for (const [id, target] of this.viewportTargets) {
      if (active.has(id)) continue;
      gl.deleteFramebuffer(target.framebuffer);
      gl.deleteTexture(target.texture);
      gl.deleteRenderbuffer(target.depth);
      this.viewportTargets.delete(id);
    }
    gl.disable(gl.SCISSOR_TEST);
    for (const viewport of viewports) {
      const width = Math.max(1, Math.round(viewport.rect.width * this.dpr));
      const height = Math.max(1, Math.round(viewport.rect.height * this.dpr));
      let target = this.viewportTargets.get(viewport.id);
      if (!target || target.width !== width || target.height !== height) {
        if (target) {
          gl.deleteFramebuffer(target.framebuffer);
          gl.deleteTexture(target.texture);
          gl.deleteRenderbuffer(target.depth);
        }
        target = this.createViewportTarget(width, height);
        this.viewportTargets.set(viewport.id, target);
      }
      const output = viewport.output;
      const resized = output.width !== width || output.height !== height;
      if (resized) {
        output.width = width;
        output.height = height;
      }
      const refreshed = refreshIds.includes(viewport.id) || !target.ready;
      if (refreshed) {
        target.ready = this.renderFrame(
          snapshot,
          viewport.camera,
          target.framebuffer,
          {
            width,
            height,
            cssWidth: viewport.rect.width,
            cssHeight: viewport.rect.height,
          },
          false,
        );
      }
      if (!target.ready || !(refreshed || resized)) continue;
      // The cached view is staged in the top-left corner of the main canvas, then copied into the
      // window's own canvas so overlapping windows never share pixels. Callers draw viewports
      // before the main frame, which clears the staging area.
      const blitWidth = Math.min(width, canvas.width);
      const blitHeight = Math.min(height, canvas.height);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.framebuffer);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
      gl.blitFramebuffer(
        0,
        0,
        blitWidth,
        blitHeight,
        0,
        canvas.height - blitHeight,
        blitWidth,
        canvas.height,
        gl.COLOR_BUFFER_BIT,
        gl.NEAREST,
      );
      output
        .getContext('2d')
        ?.drawImage(canvas, 0, 0, blitWidth, blitHeight, 0, 0, blitWidth, blitHeight);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  renderTile(
    snapshot: Snapshot | null,
    camera: Camera,
    width: number,
    height: number,
    target: CanvasRenderingContext2D,
    destX: number,
    destY: number,
  ): boolean {
    const gl = this.gl;
    const canvas = this.canvas;
    if (!gl || !canvas || !this.map || this.lost) return false;
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    if (
      !this.tileCaptureTarget ||
      this.tileCaptureTarget.width !== w ||
      this.tileCaptureTarget.height !== h
    ) {
      if (this.tileCaptureTarget) {
        gl.deleteFramebuffer(this.tileCaptureTarget.framebuffer);
        gl.deleteTexture(this.tileCaptureTarget.texture);
        gl.deleteRenderbuffer(this.tileCaptureTarget.depth);
      }
      this.tileCaptureTarget = this.createViewportTarget(w, h);
    }
    gl.disable(gl.SCISSOR_TEST);
    const ok = this.renderFrame(
      snapshot,
      camera,
      this.tileCaptureTarget.framebuffer,
      { width: w, height: h, cssWidth: w, cssHeight: h },
      false,
      true,
    );
    if (!ok) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      return false;
    }
    const byteLength = w * h * 4;
    if (!this.tileCapturePixels || this.tileCapturePixels.length !== byteLength) {
      this.tileCapturePixels = new Uint8Array(byteLength);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.tileCaptureTarget.framebuffer);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, this.tileCapturePixels);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    const image = target.createImageData(w, h);
    const rowBytes = w * 4;
    for (let y = 0; y < h; y++) {
      const srcStart = (h - 1 - y) * rowBytes;
      image.data.set(this.tileCapturePixels.subarray(srcStart, srcStart + rowBytes), y * rowBytes);
    }
    target.putImageData(image, destX, destY);
    return true;
  }

  private createViewportTarget(width: number, height: number): ViewportTarget {
    const gl = this.gl;
    if (!gl) throw new Error('WebGL2 renderer has no context');
    const framebuffer = gl.createFramebuffer();
    const texture = gl.createTexture();
    const depth = gl.createRenderbuffer();
    if (!framebuffer || !texture || !depth) throw new Error('Could not allocate viewport target');
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
      throw new Error('Viewport framebuffer is incomplete');
    return { framebuffer, texture, depth, width, height, ready: false };
  }

  /**
   * Draws one frame exactly like `draw` in ID mode: every pixel holds the id of the object drawn
   * last over it (see object-kinds.ts), read back top row first.
   */
  captureObjectIds(snapshot: Snapshot | null, camera: Camera): ObjectIdCapture {
    const gl = this.gl;
    const canvas = this.canvas;
    const map = this.map;
    if (!gl || !canvas || !map) throw new Error('WebGL2 renderer has no canvas or map');
    const { width, height } = canvas;
    const framebuffer = gl.createFramebuffer();
    const renderbuffer = gl.createRenderbuffer();
    if (!framebuffer || !renderbuffer) throw new Error('Could not allocate object-ID target');
    gl.bindRenderbuffer(gl.RENDERBUFFER, renderbuffer);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, renderbuffer);
    const depthbuffer = gl.createRenderbuffer();
    if (!depthbuffer) throw new Error('Could not allocate object-ID depth target');
    gl.bindRenderbuffer(gl.RENDERBUFFER, depthbuffer);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthbuffer);
    const records: (CaptureRecord | undefined)[] = [];
    this.captureRecords = records;
    const pixels = new Uint8Array(width * height * 4);
    let drawn: boolean;
    try {
      drawn = this.renderFrame(snapshot, camera, framebuffer);
      if (drawn) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      }
    } finally {
      this.captureRecords = null;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
      gl.deleteFramebuffer(framebuffer);
      gl.deleteRenderbuffer(renderbuffer);
      gl.deleteRenderbuffer(depthbuffer);
    }
    if (!drawn) throw new Error('WebGL2 renderer could not draw the object-ID frame');

    const ids = new Int32Array(width * height);
    for (let row = 0; row < height; row++) {
      const source = (height - 1 - row) * width * 4;
      const target = row * width;
      for (let column = 0; column < width; column++) {
        const at = source + column * 4;
        ids[target + column] = pixels[at] | (pixels[at + 1] << 8) | (pixels[at + 2] << 16);
      }
    }
    const kinds = new Map<number, string>([
      [GROUND_OBJECT_ID, 'ground'],
      [WATER_OBJECT_ID, 'water'],
      [LAND_OVERLAY_OBJECT_ID, 'land-overlay'],
    ]);
    const sprites: OracleSprite[] = [];
    const pages = new Set<number>();
    const viewportWidth = width / this.dpr;
    const viewportHeight = height / this.dpr;
    for (let i = 0; i < this.count; i++) {
      const source = this.order[i];
      const record = records[source];
      if (!record) continue;
      kinds.set(record.id, record.kind);
      const frame = record.frame;
      if (!frame) continue;
      sprites.push(
        instanceOracleSprite(
          this.instanceData,
          source,
          record.id,
          frame,
          map,
          camera,
          viewportWidth,
          viewportHeight,
          this.dpr,
        ),
      );
      pages.add(frame.page);
    }
    return { width, height, ids, sprites, kinds, pages: [...pages].sort((a, b) => a - b) };
  }

  /**
   * Draws one frame into `target` (the canvas when null). A non-null target draws in ID mode.
   * Returns false when the renderer is not ready to draw.
   */
  private renderFrame(
    snapshot: Snapshot | null,
    camera: Camera,
    target: WebGLFramebuffer | null,
    output?: { width: number; height: number; cssWidth: number; cssHeight: number },
    forcedIdMode?: boolean,
    unlimitedUploads = false,
  ): boolean {
    return spritePages.worldDraw(() =>
      this.renderWorldFrame(snapshot, camera, target, output, forcedIdMode, unlimitedUploads),
    );
  }

  setWarmingUp(warmingUp: boolean): void {
    this.warmingUp = warmingUp;
  }

  /** True while atlas pages this renderer has drawn wait for a texture upload. */
  hasPendingArt(): boolean {
    return this.pendingColorUploads.size > 0 || this.pendingHeightUploads.size > 0;
  }

  private renderWorldFrame(
    snapshot: Snapshot | null,
    camera: Camera,
    target: WebGLFramebuffer | null,
    output?: { width: number; height: number; cssWidth: number; cssHeight: number },
    forcedIdMode?: boolean,
    unlimitedUploads = false,
  ): boolean {
    this.resolveHeldSlots(snapshot);
    const gl = this.gl;
    const canvas = this.canvas;
    const map = this.map;
    if (!gl || !canvas || !map || this.lost || !this.program || !this.vao || !this.fallbackTexture)
      return false;
    const idMode = forcedIdMode ?? target !== null;
    this.activeVisibility = camera.viewVisibility ?? this.viewVisibility;
    this.activeCutHeight = cutAwayLimit(this.activeVisibility);
    if (target === null || idMode) {
      this.frameCounter++;
    }
    this.uploadsThisFrame = 0;
    this.frameUploadLimit =
      idMode || unlimitedUploads ? Number.POSITIVE_INFINITY : MAX_PAGE_UPLOADS_PER_FRAME;
    this.uploadStartMs = performance.now();

    this.syncPageTextures();
    const viewportWidth = output?.cssWidth ?? canvas.width / this.dpr;
    const viewportHeight = output?.cssHeight ?? canvas.height / this.dpr;
    if (snapshot) this.trenches.update(snapshot, map);
    else this.trenches.clear();
    this.prepareGroundCache(map, camera);
    this.ensureGroundChunks(map, camera, viewportWidth, viewportHeight);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    const width = output?.width ?? canvas.width;
    const height = output?.height ?? canvas.height;
    gl.viewport(0, 0, width, height);
    const atmosphere = atmosphereAt(
      snapshot?.tick ?? 0,
      snapshot?.weather.kind ?? 0,
      Boolean(camera.dayNight),
      this.reducedMotion?.matches ?? false,
      camera.frozenHour,
    );
    gl.clearDepth(1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    this.drawGroundChunks(
      camera,
      viewportWidth,
      viewportHeight,
      atmosphere.sky,
      idMode,
      Boolean(output),
    );
    this.drawGroundDepth(map, camera, viewportWidth, viewportHeight);

    this.count = 0;
    this.nextObjectId = FIRST_INSTANCE_OBJECT_ID;
    if (this.captureRecords) this.captureRecords.length = 0;
    if (snapshot) this.rideCells.build(snapshot, map, camera.rotation);
    else this.rideCells.reset();
    if (snapshot) this.appendPatrolAreas(snapshot, map, camera, viewportWidth, viewportHeight);
    const waterTick = this.reducedMotion?.matches ? 0 : (snapshot?.tick ?? 0);
    // Water moves on the wall clock so a paused or fast-forwarded park keeps a calm, steady swell.
    this.waterTime = this.reducedMotion?.matches ? 0 : ((performance.now() / 1000) % 3600) * 2;
    const skyLight = waterSkyLight(atmosphere);
    this.waterSky = skyLight.sky;
    this.waterSun = skyLight.sun;
    this.appendWater(map, snapshot, camera, viewportWidth, viewportHeight, waterTick);
    if (!idMode)
      this.appendAquariumGlassPanels(map, snapshot, camera, viewportWidth, viewportHeight);
    if (!idMode) this.appendHabitatHeatmap(map, camera, viewportWidth, viewportHeight);
    if (snapshot) {
      this.appendGrounds(snapshot, map, camera, viewportWidth, viewportHeight);
      this.appendPathElements(map, camera, viewportWidth, viewportHeight);
      this.appendPathGhosts(map, camera, viewportWidth, viewportHeight);
      this.appendSceneryElements(map, camera, viewportWidth, viewportHeight, snapshot.tick);
      this.appendParkFence(map, camera, viewportWidth, viewportHeight);
      this.appendTrenches(map, camera, viewportWidth, viewportHeight);
      this.appendLandOverlay(map, camera, viewportWidth, viewportHeight);
      this.appendSpriteGhosts(map, camera, viewportWidth, viewportHeight);
      this.appendParkGate(snapshot, map, camera, viewportWidth, viewportHeight);
      this.appendRideMarkers(snapshot, map, camera, viewportWidth, viewportHeight);
      const coasterSprites = this.appendCoasters(
        snapshot,
        map,
        camera,
        viewportWidth,
        viewportHeight,
      );
      if (snapshot.tracks && !coasterSprites)
        this.appendLayer(
          snapshot.tracks,
          27,
          map,
          camera,
          viewportWidth,
          viewportHeight,
          40,
          28,
          1,
        );
      this.appendRides(snapshot, map, camera, viewportWidth, viewportHeight);
      this.appendVariantLayer(
        snapshot.litter,
        (kind) => litterSpriteName(kind, camera.rotation),
        map,
        camera,
        viewportWidth,
        viewportHeight,
        LITTER_SPRITE_SIZE.width,
        LITTER_SPRITE_SIZE.height,
      );
      this.appendLayer(
        snapshot.vehicles,
        23,
        map,
        camera,
        viewportWidth,
        viewportHeight,
        12,
        12,
        0,
        coasterSprites ? (word) => this.coasterScene.drawsRide(word >>> 16) : undefined,
      );
      this.appendStaff(snapshot.staff, snapshot.tick, map, camera, viewportWidth, viewportHeight);
      this.appendAnimals(snapshot, map, camera, viewportWidth, viewportHeight);
      this.appendGuests(snapshot, map, camera, viewportWidth, viewportHeight);
      if (!idMode) {
        const epoch = snapshot.visualEpoch ?? 0;
        if (epoch !== this.lastBalloonEpoch || snapshot.tick < this.lastBalloonTick) {
          this.poppedBalloons.clear();
        }
        this.lastBalloonEpoch = epoch;
        this.lastBalloonTick = snapshot.tick;
        if (snapshot.releasedBalloons?.count) {
          this.appendReleasedBalloons(snapshot, map, camera, viewportWidth, viewportHeight);
        }
      }
    }
    if (!idMode)
      this.parkEffects.draw(
        snapshot,
        map,
        camera,
        viewportWidth,
        viewportHeight,
        this.reducedMotion?.matches ?? false,
        performance.now(),
        (art, x, y, z, _sx, _sy, w, h, alpha, flat, shift) => {
          this.append(
            x,
            y,
            z,
            w,
            h,
            FIRST_EFFECT_CELL + art,
            anchorKey(map, camera.rotation, x, y, z),
            flat ? FLAT_EFFECT_MODE : UPRIGHT_EFFECT_MODE,
            undefined,
            alpha,
            0,
            NO_MESH_EXTRAS,
            shift,
          );
        },
        atmosphere.light,
        this.activeCutHeight,
        this.activeVisibility.seeThroughScenery,
      );
    if (snapshot && !idMode && !this.habitatHeatmap)
      this.groundShadows.draw(
        snapshot,
        map,
        camera.viewVisibility ? camera : { ...camera, viewVisibility: this.activeVisibility },
        viewportWidth,
        viewportHeight,
        atmosphere.light,
        this.coasterScene,
        (tile) => this.appendGroundShadow(tile, map, camera.rotation),
        this.heldGuestSlot,
        this.trenches.tiles,
      );
    this.uploadInPainterOrder();

    if (idMode) gl.disable(gl.BLEND);
    else enableSpriteAlphaBlending(gl);
    this.idMode = idMode;
    this.drawRuns(
      viewportWidth,
      viewportHeight,
      map,
      camera.x,
      camera.y,
      camera.zoom,
      camera.rotation,
    );
    this.idMode = false;
    gl.disable(gl.DEPTH_TEST);
    if (!idMode && target === null) this.evictUnusedPageTextures();
    if (!idMode && this.trackHeatmap && this.trackHeatmap.segments.length > 0) {
      this.trackHeatmapPass ??= new WebGLTrackHeatmapPass(gl);
      this.trackHeatmapPass.draw(this.trackHeatmap, map, camera, viewportWidth, viewportHeight);
    }
    if (!idMode && snapshot) {
      const lightCount =
        camera.lampLights && atmosphere.light > 0
          ? collectParkLights(snapshot, map, camera, viewportWidth, viewportHeight, this.lampLights)
          : 0;
      const effectiveDpr = output ? output.width / output.cssWidth : this.dpr;
      this.nightPass ??= new WebGLNightPass(gl);
      this.nightPass.draw(
        atmosphere,
        this.lampLights,
        lightCount,
        camera.zoom,
        effectiveDpr,
        width,
        height,
      );
    }
    return true;
  }

  /** Draws the uploaded instance runs, binding each run's atlas pages to the texture slots. */
  private drawRuns(
    viewportWidth: number,
    viewportHeight: number,
    map: MapData,
    cameraX: number,
    cameraY: number,
    zoom: number,
    rotation: number,
  ): void {
    const gl = this.gl;
    const uniforms = this.uniforms;
    if (!gl || !uniforms || !this.program || !this.vao || !this.fallbackTexture) return;
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    for (let slot = 0; slot < TEXTURE_SLOTS; slot++) {
      gl.uniform1i(uniforms.atlas[slot], slot);
      gl.uniform1i(uniforms.heights[slot], TEXTURE_SLOTS + slot);
    }
    gl.uniform2f(uniforms.viewport, viewportWidth, viewportHeight);
    gl.uniform2f(uniforms.mapSize, map.width, map.height);
    gl.uniform2f(uniforms.camera, cameraX, cameraY);
    gl.uniform1f(uniforms.zoom, zoom);
    gl.uniform1f(uniforms.rotation, rotation);
    gl.uniform1f(uniforms.idMode, this.idMode ? 1 : 0);
    gl.uniform1f(uniforms.waterTime, this.waterTime);
    gl.uniform3f(uniforms.waterSky, this.waterSky[0], this.waterSky[1], this.waterSky[2]);
    gl.uniform3f(uniforms.waterSun, this.waterSun[0], this.waterSun[1], this.waterSun[2]);
    for (let index = 0; index < this.runs.length; index++) {
      const run = this.runs[index];
      // The ground overlay and translucent surfaces are depth tested but never hide what is drawn
      // after them. In ID mode the translucent surfaces are scored as surfaces, so they keep
      // writing depth; the ground overlay never does, as it stands for the ground it lies on.
      if (index === 0 && this.opaqueRun > 0) gl.depthMask(false);
      if (index === this.opaqueRun) gl.depthMask(true);
      if (index === this.translucentRun && !this.idMode) gl.depthMask(false);
      if (
        ((index >= this.shadowRun && index < this.translucentRun) ||
          index >= this.waterShadowRun) &&
        this.shadowProgram &&
        this.shadowUniforms
      ) {
        gl.depthMask(false);
        gl.useProgram(this.shadowProgram);
        gl.uniform2f(this.shadowUniforms.viewport, viewportWidth, viewportHeight);
        gl.uniform2f(this.shadowUniforms.camera, cameraX, cameraY);
        gl.uniform1f(this.shadowUniforms.zoom, zoom);
        this.drawQuads(run.start, run.count);
        gl.useProgram(this.program);
        continue;
      }
      for (let slot = 0; slot < TEXTURE_SLOTS; slot++) {
        const page = run.pages[slot];
        gl.activeTexture(gl.TEXTURE0 + slot);
        gl.bindTexture(
          gl.TEXTURE_2D,
          (page === undefined ? null : this.pageTextures.get(page)) ?? this.fallbackTexture,
        );
        gl.activeTexture(gl.TEXTURE0 + TEXTURE_SLOTS + slot);
        gl.bindTexture(
          gl.TEXTURE_2D,
          (page === undefined ? null : this.pageHeightTextures.get(page)) ??
            this.fallbackHeightTexture,
        );
      }
      this.drawQuads(run.start, run.count);
    }
    gl.depthMask(true);
  }

  /** Draws `count` quads from quad `start` of the bound vertex array. */
  private drawQuads(start: number, count: number): void {
    const gl = this.gl;
    if (!gl) return;
    gl.drawElements(
      gl.TRIANGLES,
      count * QUAD_INDICES,
      gl.UNSIGNED_INT,
      start * QUAD_INDICES * Uint32Array.BYTES_PER_ELEMENT,
    );
  }

  dispose(): void {
    this.canvas?.removeEventListener('webglcontextlost', this.onLost);
    this.canvas?.removeEventListener('webglcontextrestored', this.onRestored);
    const gl = this.gl;
    this.groundChunks.clear();
    if (gl) {
      for (const target of this.viewportTargets.values()) {
        gl.deleteFramebuffer(target.framebuffer);
        gl.deleteTexture(target.texture);
        gl.deleteRenderbuffer(target.depth);
      }
      this.viewportTargets.clear();
      if (this.tileCaptureTarget) {
        gl.deleteFramebuffer(this.tileCaptureTarget.framebuffer);
        gl.deleteTexture(this.tileCaptureTarget.texture);
        gl.deleteRenderbuffer(this.tileCaptureTarget.depth);
        this.tileCaptureTarget = null;
      }
      this.tileCapturePixels = null;
      if (this.groundProgram) gl.deleteProgram(this.groundProgram);
      if (this.groundFramebuffer) gl.deleteFramebuffer(this.groundFramebuffer);
      this.deleteTextures();
      if (this.instanceBuffer) gl.deleteBuffer(this.instanceBuffer);
      if (this.groundDepthBuffer) gl.deleteBuffer(this.groundDepthBuffer);
      if (this.quadBuffer) gl.deleteBuffer(this.quadBuffer);
      if (this.quadIndexBuffer) gl.deleteBuffer(this.quadIndexBuffer);
      if (this.vao) gl.deleteVertexArray(this.vao);
      if (this.groundDepthVao) gl.deleteVertexArray(this.groundDepthVao);
      if (this.program) gl.deleteProgram(this.program);
      if (this.depthProgram) gl.deleteProgram(this.depthProgram);
      if (this.shadowProgram) gl.deleteProgram(this.shadowProgram);
    }
    this.canvas = null;
    this.gl = null;
    this.map = null;
  }

  private initializeResources(): void {
    const gl = this.gl;
    if (!gl) return;
    enableSpriteAlphaBlending(gl);
    const shaderProgram = gl.createProgram();
    if (!shaderProgram) throw new Error('Could not create WebGL program');
    const vertex = this.compileShader(gl.VERTEX_SHADER, vertexSource);
    const fragment = this.compileShader(gl.FRAGMENT_SHADER, fragmentSource);
    gl.attachShader(shaderProgram, vertex);
    gl.attachShader(shaderProgram, fragment);
    gl.linkProgram(shaderProgram);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(shaderProgram, gl.LINK_STATUS)) {
      const reason = gl.getProgramInfoLog(shaderProgram) ?? 'unknown program link error';
      gl.deleteProgram(shaderProgram);
      throw new Error(reason);
    }
    this.program = shaderProgram;
    const shadowProgram = this.linkProgram(shadowVertexSource, shadowFragmentSource);
    this.shadowProgram = shadowProgram;
    this.shadowUniforms = {
      viewport: gl.getUniformLocation(shadowProgram, 'uViewport'),
      camera: gl.getUniformLocation(shadowProgram, 'uCamera'),
      zoom: gl.getUniformLocation(shadowProgram, 'uZoom'),
    };
    const depthProgram = this.linkProgram(vertexSource, depthFragmentSource);
    this.depthProgram = depthProgram;
    this.depthUniforms = {
      viewport: gl.getUniformLocation(depthProgram, 'uViewport'),
      mapSize: gl.getUniformLocation(depthProgram, 'uMapSize'),
      camera: gl.getUniformLocation(depthProgram, 'uCamera'),
      zoom: gl.getUniformLocation(depthProgram, 'uZoom'),
      rotation: gl.getUniformLocation(depthProgram, 'uRotation'),
    };
    this.uniforms = {
      atlas: Array.from({ length: TEXTURE_SLOTS }, (_, slot) =>
        gl.getUniformLocation(shaderProgram, `uAtlas${slot}`),
      ),
      heights: Array.from({ length: TEXTURE_SLOTS }, (_, slot) =>
        gl.getUniformLocation(shaderProgram, `uHeights${slot}`),
      ),
      viewport: gl.getUniformLocation(shaderProgram, 'uViewport'),
      mapSize: gl.getUniformLocation(shaderProgram, 'uMapSize'),
      camera: gl.getUniformLocation(shaderProgram, 'uCamera'),
      zoom: gl.getUniformLocation(shaderProgram, 'uZoom'),
      rotation: gl.getUniformLocation(shaderProgram, 'uRotation'),
      idMode: gl.getUniformLocation(shaderProgram, 'uIdMode'),
      waterTime: gl.getUniformLocation(shaderProgram, 'uWaterTime'),
      waterSky: gl.getUniformLocation(shaderProgram, 'uWaterSky'),
      waterSun: gl.getUniformLocation(shaderProgram, 'uWaterSun'),
    };

    this.groundChunks.clear();
    this.groundArtReady = false;
    this.bufferCapacity = 0;
    this.initializeGroundProgram();

    this.vao = gl.createVertexArray();
    this.instanceBuffer = gl.createBuffer();
    this.groundDepthVao = gl.createVertexArray();
    this.groundDepthBuffer = gl.createBuffer();
    this.quadBuffer = gl.createBuffer();
    this.quadIndexBuffer = gl.createBuffer();
    if (
      !this.vao ||
      !this.instanceBuffer ||
      !this.groundDepthVao ||
      !this.groundDepthBuffer ||
      !this.quadBuffer ||
      !this.quadIndexBuffer
    )
      throw new Error('Could not allocate sprite and ground depth buffers');
    for (const [vao, buffer] of [
      [this.vao, this.instanceBuffer],
      [this.groundDepthVao, this.groundDepthBuffer],
    ] as const) {
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.quadIndexBuffer);
      this.pointInstanceAttributes(buffer);
    }
    gl.bindVertexArray(null);
    this.quadCapacity = 0;
    this.ensureQuadCapacity(this.depths.length);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.quadData.byteLength, gl.DYNAMIC_DRAW);
    this.bufferCapacity = this.depths.length;
    this.groundDepthKey = '';
    this.groundDepthCount = 0;
    const fallbackAtlas = document.createElement('canvas');
    fallbackAtlas.width = FALLBACK_WIDTH;
    fallbackAtlas.height = FALLBACK_HEIGHT;
    const fallbackContext = fallbackAtlas.getContext('2d');
    if (!fallbackContext) throw new Error('Could not generate fallback sprite atlas');
    drawAtlas(fallbackContext);
    for (let art = 0; art < EffectArt.Count; art++) {
      const cell = FIRST_EFFECT_CELL + art;
      paintEffectCell(
        fallbackContext,
        art,
        (cell % ATLAS_COLUMNS) * CELL,
        Math.floor(cell / ATLAS_COLUMNS) * CELL,
      );
    }
    this.deleteTextures();
    this.fallbackTexture = this.createAtlasTexture(fallbackAtlas, true);
    this.fallbackHeightTexture = this.createHeightTexture(null);
    spritePages.start();
    gl.bindVertexArray(null);
  }

  /** Points the per-instance attributes at the instance `base` entries into the buffer. */
  /** Points the instance attributes of the bound vertex array at `buffer`'s expanded quads. */
  private pointInstanceAttributes(buffer: WebGLBuffer): void {
    const gl = this.gl;
    if (!gl) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    const layout = [
      [1, 3, 0],
      [2, 2, 3],
      [3, 4, 5],
      [4, 1, 9],
      [5, 4, 10],
      [6, 1, 14],
      [7, 1, 15],
      [8, 1, 17],
      [9, 1, ANCHOR_SHIFT_FLOAT],
      [10, 1, GHOST_FLOAT],
      [11, 1, OBJECT_ID_FLOAT],
      [12, 1, ANCHOR_Z_FLOAT],
      [13, 1, HEIGHT_SCALE_FLOAT],
      [14, 1, HOLE_FLOAT],
      [15, 1, TINT_FLOAT],
    ] as const;
    for (const [location, size, floatOffset] of layout) {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, INSTANCE_FLOATS * 4, floatOffset * 4);
      gl.vertexAttribDivisor(location, 0);
    }
  }

  /**
   * Grows the shared corner and index buffers to cover `quads`. Every quad repeats the corners
   * (0,0), (1,0), (0,1), (1,1) and the triangles (0,1,2), (2,1,3) of a four-vertex strip.
   */
  private ensureQuadCapacity(quads: number): void {
    const gl = this.gl;
    if (!gl || !this.vao || !this.quadBuffer || !this.quadIndexBuffer || quads <= this.quadCapacity)
      return;
    let capacity = Math.max(this.quadCapacity, INITIAL_INSTANCE_CAPACITY);
    while (capacity < quads) capacity *= 2;
    const corners = new Float32Array(capacity * QUAD_VERTICES * 2);
    const indices = new Uint32Array(capacity * QUAD_INDICES);
    for (let quad = 0; quad < capacity; quad++) {
      corners.set(QUAD_CORNERS, quad * QUAD_VERTICES * 2);
      const base = quad * QUAD_VERTICES;
      const at = quad * QUAD_INDICES;
      indices[at] = base;
      indices[at + 1] = base + 1;
      indices[at + 2] = base + 2;
      indices[at + 3] = base + 2;
      indices[at + 4] = base + 1;
      indices[at + 5] = base + 3;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
    // The element binding belongs to the vertex array; both arrays share this buffer.
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.quadIndexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.quadCapacity = capacity;
  }

  private deleteTextures(): void {
    const gl = this.gl;
    if (gl) {
      if (this.fallbackTexture) gl.deleteTexture(this.fallbackTexture);
      for (const texture of this.pageTextures.values()) gl.deleteTexture(texture);
      for (const texture of this.pageHeightTextures.values()) gl.deleteTexture(texture);
      if (this.fallbackHeightTexture) gl.deleteTexture(this.fallbackHeightTexture);
    }
    this.fallbackTexture = null;
    this.fallbackHeightTexture = null;
    this.pageTextures.clear();
    this.pageHeightTextures.clear();
    this.pendingColorUploads.clear();
    this.pendingHeightUploads.clear();
    this.pageLastUsedFrame.clear();
  }

  private hasUploadBudget(): boolean {
    if (this.warmingUp) return true;
    if (this.uploadsThisFrame >= this.frameUploadLimit) return false;
    if (this.uploadsThisFrame === 0) return true;
    return performance.now() - this.uploadStartMs < PAGE_UPLOAD_BUDGET_MS;
  }

  private uploadColorPage(page: number, image: ImageBitmap): boolean {
    if (!this.gl) return false;
    if (this.pageTextures.has(page)) return true;
    this.pageTextures.set(page, this.createAtlasTexture(image, false));
    this.pendingColorUploads.delete(page);
    this.uploadsThisFrame++;
    if (this.groundChunkMissingWorldPage && spritePages.pageInfos[page]?.category === 'world') {
      this.groundChunkMissingWorldPage = false;
      this.groundChunks.clear();
    }
    return true;
  }

  private uploadHeightPage(page: number, heights: ImageBitmap): boolean {
    if (!this.gl) return false;
    if (this.pageHeightTextures.has(page)) return true;
    this.pageHeightTextures.set(page, this.createHeightTexture(heights));
    this.pendingHeightUploads.delete(page);
    this.uploadsThisFrame++;
    return true;
  }

  /**
   * Ensures an atlas page actually drawn in the viewport is uploaded (within the per-frame budget)
   * and triggers on-demand height page loading. Pages only loaded for 2D menus are never uploaded.
   */
  private ensurePageTexture(page: number, needHeights: boolean): boolean {
    spritePages.markWorldPage(page);
    this.pageLastUsedFrame.set(page, this.frameCounter);
    if (!this.pageTextures.has(page)) {
      if (this.gl && this.hasUploadBudget()) {
        const image = spritePages.pageImage(page);
        if (image) this.uploadColorPage(page, image);
      }
      if (!this.pageTextures.has(page)) {
        this.pendingColorUploads.add(page);
        if (this.buildingGroundChunk && spritePages.pageInfos[page]?.category === 'world') {
          this.groundChunkMissingWorldPage = true;
        }
        return false;
      }
    }
    if (needHeights && this.gl && !this.pageHeightTextures.has(page)) {
      const heights = spritePages.pageHeights(page);
      if (!heights) {
        spritePages.requestPageHeights(page);
      } else if (this.hasUploadBudget()) {
        this.uploadHeightPage(page, heights);
      } else {
        this.pendingHeightUploads.add(page);
      }
    }
    return true;
  }

  /** Uploads queued viewport-referenced atlas pages within the per-frame upload budget. */
  private syncPageTextures(): void {
    spritePages.start();
    const ready = spritePages.isLoaded('world');
    if (ready !== this.groundArtReady) {
      this.groundArtReady = ready;
      this.groundChunks.clear();
    }
    if (!this.gl) return;
    if (this.pendingColorUploads.size > 0) {
      for (const page of [...this.pendingColorUploads]) {
        if (!this.hasUploadBudget()) break;
        if (this.pageTextures.has(page)) {
          this.pendingColorUploads.delete(page);
          continue;
        }
        const image = spritePages.pageImage(page);
        if (!image) {
          this.pendingColorUploads.delete(page);
          continue;
        }
        this.uploadColorPage(page, image);
      }
    }
    if (this.pendingHeightUploads.size > 0) {
      for (const page of [...this.pendingHeightUploads]) {
        if (!this.hasUploadBudget()) break;
        if (!this.pageTextures.has(page) || this.pageHeightTextures.has(page)) {
          this.pendingHeightUploads.delete(page);
          continue;
        }
        const heights = spritePages.pageHeights(page);
        if (!heights) continue;
        this.uploadHeightPage(page, heights);
      }
    }
  }

  /** Evicts least-recently-used WebGL2 atlas page textures when resident VRAM exceeds the LRU cap. */
  private evictUnusedPageTextures(): void {
    const gl = this.gl;
    if (!gl || this.pageTextures.size <= MAX_GPU_PAGE_TEXTURES) return;
    const candidates: Array<{ page: number; lastUsed: number }> = [];
    for (const page of this.pageTextures.keys()) {
      const lastUsed = this.pageLastUsedFrame.get(page) ?? -1;
      // Never evict a page drawn during the current frame.
      if (lastUsed >= this.frameCounter) continue;
      candidates.push({ page, lastUsed });
    }
    candidates.sort((a, b) => a.lastUsed - b.lastUsed);
    let excess = this.pageTextures.size - MAX_GPU_PAGE_TEXTURES;
    for (const { page } of candidates) {
      if (excess <= 0) break;
      const colorTex = this.pageTextures.get(page);
      if (colorTex) {
        gl.deleteTexture(colorTex);
        this.pageTextures.delete(page);
      }
      const heightTex = this.pageHeightTextures.get(page);
      if (heightTex) {
        gl.deleteTexture(heightTex);
        this.pageHeightTextures.delete(page);
      }
      this.pageLastUsedFrame.delete(page);
      this.pendingColorUploads.delete(page);
      this.pendingHeightUploads.delete(page);
      excess--;
    }
  }

  private linkProgram(vertex: string, fragment: string): WebGLProgram {
    const gl = this.gl;
    if (!gl) throw new Error('WebGL2 unavailable');
    const program = gl.createProgram();
    if (!program) throw new Error('Could not create WebGL program');
    const vertexShader = this.compileShader(gl.VERTEX_SHADER, vertex);
    const fragmentShader = this.compileShader(gl.FRAGMENT_SHADER, fragment);
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const reason = gl.getProgramInfoLog(program) ?? 'unknown program link error';
      gl.deleteProgram(program);
      throw new Error(reason);
    }
    return program;
  }

  private compileShader(kind: number, source: string): WebGLShader {
    const gl = this.gl;
    if (!gl) throw new Error('WebGL2 unavailable');
    const shader = gl.createShader(kind);
    if (!shader) throw new Error('Could not create WebGL shader');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const reason = gl.getShaderInfoLog(shader) ?? 'unknown shader compile error';
      gl.deleteShader(shader);
      throw new Error(reason);
    }
    return shader;
  }

  /** Uploads a height page directly as RG8 (50% VRAM vs RGBA8), byte-exact without canvas copy. */
  private createHeightTexture(image: TexImageSource | null, width = 1, height = 1): WebGLTexture {
    const gl = this.gl;
    if (!gl) throw new Error('WebGL2 unavailable');
    const texture = gl.createTexture();
    if (!texture) throw new Error('Could not allocate sprite height texture');
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    if (image) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, gl.RG, gl.UNSIGNED_BYTE, image);
    else
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RG8,
        width,
        height,
        0,
        gl.RG,
        gl.UNSIGNED_BYTE,
        new Uint8Array(width * height * 2),
      );
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  private createAtlasTexture(atlas: TexImageSource, flipY: boolean): WebGLTexture {
    const gl = this.gl;
    if (!gl) throw new Error('WebGL2 unavailable');
    const maxSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    const width = 'width' in atlas ? atlas.width : 0;
    const height = 'height' in atlas ? atlas.height : 0;
    if (width > maxSize || height > maxSize) throw new Error('Sprite atlas exceeds GPU limit');
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flipY);
    const texture = gl.createTexture();
    if (!texture) throw new Error('Could not allocate sprite atlas texture');
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  private initializeGroundProgram(): void {
    const gl = this.gl;
    if (!gl) return;
    const program = gl.createProgram();
    if (!program) throw new Error('Could not allocate ground cache resources');
    const vertex = this.compileShader(gl.VERTEX_SHADER, groundVertexSource);
    const fragment = this.compileShader(gl.FRAGMENT_SHADER, groundFragmentSource);
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const reason = gl.getProgramInfoLog(program) ?? 'unknown program link error';
      gl.deleteProgram(program);
      throw new Error(reason);
    }
    const framebuffer = gl.createFramebuffer();
    if (!framebuffer) throw new Error('Could not allocate ground cache resources');
    this.groundProgram = program;
    this.groundFramebuffer = framebuffer;
    this.groundUniforms = {
      ground: gl.getUniformLocation(program, 'uGround'),
      rect: gl.getUniformLocation(program, 'uRect'),
      viewport: gl.getUniformLocation(program, 'uViewport'),
      camera: gl.getUniformLocation(program, 'uCamera'),
      zoom: gl.getUniformLocation(program, 'uZoom'),
      idMode: gl.getUniformLocation(program, 'uIdMode'),
      sky: gl.getUniformLocation(program, 'uSky'),
    };
  }

  /** Drops cached ground whose orientation or appearance no longer matches the view. */
  private prepareGroundCache(map: MapData, camera: Camera): void {
    const gridlines = camera.showGridlines ?? false;
    if (gridlines !== this.gridlinesActive) {
      this.gridlinesActive = gridlines;
      this.groundChunks.clear();
    }
    if (camera.rotation !== this.groundRotation) {
      this.groundRotation = camera.rotation;
      this.groundChunks.clear();
    }
    if (this.activeCutHeight !== this.groundCutHeight) {
      this.groundCutHeight = this.activeCutHeight;
      this.groundChunks.clear();
    }
    if (
      this.groundIndex &&
      (this.groundIndex.map !== map || this.groundIndex.rotation !== camera.rotation)
    )
      this.groundIndex = null;
    if (
      this.tileLists &&
      (this.tileLists.map !== map || this.tileLists.rotation !== camera.rotation)
    )
      this.tileLists = null;
  }

  /** Invalidates only the chunks holding tiles whose terrain differs between two maps. */
  private invalidateGroundFor(previous: MapData | null, next: MapData): void {
    if (
      !previous ||
      previous.width !== next.width ||
      previous.height !== next.height ||
      previous.heights.length !== next.heights.length
    ) {
      this.groundChunks.clear();
      return;
    }
    const { width, height } = next;
    for (let index = 0; index < next.heights.length; index++) {
      if (
        previous.heights[index] === next.heights[index] &&
        previous.surface[index] === next.surface[index] &&
        previous.terrain?.[index] === next.terrain?.[index] &&
        previous.slope[index] === next.slope[index] &&
        (previous.waterLevel?.[index] ?? 0) === (next.waterLevel?.[index] ?? 0)
      )
        continue;
      const x = index % width;
      const y = (index - x) / width;
      this.dropChunksAround(x, y, previous.heights[index], width, height, true);
      this.dropChunksAround(x, y, next.heights[index], width, height, true);
      for (const [dx, dy] of [
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, -1],
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const neighbor = ny * width + nx;
        this.dropChunksAround(nx, ny, previous.heights[neighbor]!, width, height, true);
        this.dropChunksAround(nx, ny, next.heights[neighbor]!, width, height, true);
      }
    }
  }

  private dropChunksAround(
    x: number,
    y: number,
    tileHeight: number,
    width: number,
    height: number,
    extendsToGround = false,
  ): void {
    const range = this.tileChunkRange(
      x,
      y,
      tileHeight,
      width,
      height,
      this.groundRotation,
      extendsToGround,
    );
    for (let cy = range.y0; cy <= range.y1; cy++)
      for (let cx = range.x0; cx <= range.x1; cx++) this.groundChunks.delete(chunkKey(cx, cy));
  }

  private tileChunkRange(
    x: number,
    y: number,
    tileHeight: number,
    width: number,
    height: number,
    rotation: Rotation,
    extendsToGround = false,
  ): ChunkRange {
    return tileChunkRange(
      x,
      y,
      tileHeight,
      width,
      height,
      rotation,
      GROUND_CHUNK_SIZE,
      this.projected,
      extendsToGround,
    );
  }

  private buildGroundIndex(map: MapData, rotation: Rotation): GroundIndex {
    const tileCount = map.width * map.height;
    const ranges = new Int16Array(tileCount * 4);
    let minCx = Infinity;
    let minCy = Infinity;
    let maxCx = -Infinity;
    let maxCy = -Infinity;
    for (let index = 0; index < tileCount; index++) {
      const x = index % map.width;
      const y = (index - x) / map.width;
      const r = this.tileChunkRange(
        x,
        y,
        map.heights[index]!,
        map.width,
        map.height,
        rotation,
        true,
      );
      ranges[index * 4] = r.x0;
      ranges[index * 4 + 1] = r.y0;
      ranges[index * 4 + 2] = r.x1;
      ranges[index * 4 + 3] = r.y1;
      if (r.x0 < minCx) minCx = r.x0;
      if (r.y0 < minCy) minCy = r.y0;
      if (r.x1 > maxCx) maxCx = r.x1;
      if (r.y1 > maxCy) maxCy = r.y1;
    }
    const columns = maxCx - minCx + 1;
    const rows = maxCy - minCy + 1;
    const starts = new Int32Array(columns * rows + 1);
    for (let index = 0; index < tileCount; index++)
      for (let cy = ranges[index * 4 + 1]; cy <= ranges[index * 4 + 3]; cy++)
        for (let cx = ranges[index * 4]; cx <= ranges[index * 4 + 2]; cx++)
          starts[(cy - minCy) * columns + (cx - minCx) + 1]++;
    for (let i = 1; i < starts.length; i++) starts[i] += starts[i - 1];
    const fill = starts.slice(0, columns * rows);
    const tiles = new Int32Array(starts[starts.length - 1]);
    for (let index = 0; index < tileCount; index++)
      for (let cy = ranges[index * 4 + 1]; cy <= ranges[index * 4 + 3]; cy++)
        for (let cx = ranges[index * 4]; cx <= ranges[index * 4 + 2]; cx++)
          tiles[fill[(cy - minCy) * columns + (cx - minCx)]++] = index;
    return { map, rotation, minCx, minCy, columns, rows, starts, tiles };
  }

  private visibleChunkRange(camera: Camera, viewportWidth: number, viewportHeight: number) {
    const halfWidth = viewportWidth / camera.zoom / 2;
    const halfHeight = viewportHeight / camera.zoom / 2;
    return chunkRange(
      camera.x - halfWidth,
      camera.y - halfHeight,
      camera.x + halfWidth,
      camera.y + halfHeight,
      GROUND_CHUNK_SIZE,
    );
  }

  /** Renders any visible ground chunk that is missing from the cache into its own texture. */
  private ensureGroundChunks(
    map: MapData,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
  ): void {
    const range = this.visibleChunkRange(camera, viewportWidth, viewportHeight);
    const visible = (range.x1 - range.x0 + 1) * (range.y1 - range.y0 + 1);
    this.groundChunks.capacity = Math.max(GROUND_CHUNK_CAPACITY, visible + 8);
    let index = this.groundIndex;
    for (let cy = range.y0; cy <= range.y1; cy++) {
      for (let cx = range.x0; cx <= range.x1; cx++) {
        if (this.groundChunks.get(chunkKey(cx, cy))) continue;
        index ??= this.groundIndex = this.buildGroundIndex(map, camera.rotation);
        this.buildGroundChunk(map, index, cx, cy, camera.rotation);
      }
    }
  }

  private buildGroundChunk(
    map: MapData,
    index: GroundIndex,
    cx: number,
    cy: number,
    rotation: Rotation,
  ): void {
    const gl = this.gl;
    const framebuffer = this.groundFramebuffer;
    if (!gl || !framebuffer) return;
    const texture = this.createChunkTexture();

    this.count = 0;
    const column = cx - index.minCx;
    const row = cy - index.minCy;
    this.buildingGroundChunk = true;
    if (column >= 0 && column < index.columns && row >= 0 && row < index.rows) {
      const cell = row * index.columns + column;
      for (let i = index.starts[cell]; i < index.starts[cell + 1]; i++)
        this.appendGroundTile(map, index.tiles[i], rotation);
    }
    this.buildingGroundChunk = false;
    this.uploadInPainterOrder();

    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.viewport(0, 0, GROUND_CHUNK_PIXELS, GROUND_CHUNK_PIXELS);
    gl.clearColor(...BACKGROUND);
    gl.clear(gl.COLOR_BUFFER_BIT);
    // Ground tiles within a chunk are painted back to front; the chunk has no depth buffer.
    gl.disable(gl.DEPTH_TEST);
    enableSpriteAlphaBlending(gl);
    this.drawRuns(
      GROUND_CHUNK_SIZE,
      GROUND_CHUNK_SIZE,
      map,
      cx * GROUND_CHUNK_SIZE + GROUND_CHUNK_SIZE / 2,
      cy * GROUND_CHUNK_SIZE + GROUND_CHUNK_SIZE / 2,
      1,
      rotation,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.count = 0;
    this.groundChunks.set(chunkKey(cx, cy), texture);
  }

  private createChunkTexture(): WebGLTexture {
    const gl = this.gl;
    if (!gl) throw new Error('WebGL2 unavailable');
    const texture = gl.createTexture();
    if (!texture) throw new Error('Could not allocate ground chunk texture');
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      GROUND_CHUNK_PIXELS,
      GROUND_CHUNK_PIXELS,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  /** Draws the visible cached chunks, clearing first only when one is still missing. */
  private drawGroundChunks(
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
    sky: Rgb,
    idMode: boolean,
    offscreen: boolean,
  ): void {
    const gl = this.gl;
    const program = this.groundProgram;
    const uniforms = this.groundUniforms;
    if (!gl || !program || !uniforms || !this.vao) return;
    const range = this.visibleChunkRange(camera, viewportWidth, viewportHeight);
    let covered = true;
    for (let cy = range.y0; cy <= range.y1 && covered; cy++)
      for (let cx = range.x0; cx <= range.x1; cx++)
        if (!this.groundChunks.get(chunkKey(cx, cy))) {
          covered = false;
          break;
        }
    if (idMode) {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    } else if (!covered || offscreen) {
      gl.clearColor(sky[0] / 255, sky[1] / 255, sky[2] / 255, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.disable(gl.BLEND);
    // The cached chunks only paint colour; drawGroundDepth lays the ground's depth exactly.
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(program);
    gl.uniform1f(uniforms.idMode, idMode ? 1 : 0);
    gl.uniform3f(uniforms.sky, sky[0] / 255, sky[1] / 255, sky[2] / 255);
    gl.bindVertexArray(this.vao);
    gl.uniform1i(uniforms.ground, 0);
    gl.uniform2f(uniforms.viewport, viewportWidth, viewportHeight);
    gl.uniform2f(uniforms.camera, camera.x, camera.y);
    gl.uniform1f(uniforms.zoom, camera.zoom);
    for (let cy = range.y0; cy <= range.y1; cy++) {
      for (let cx = range.x0; cx <= range.x1; cx++) {
        const texture = this.groundChunks.get(chunkKey(cx, cy));
        if (!texture) continue;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.uniform4f(
          uniforms.rect,
          cx * GROUND_CHUNK_SIZE,
          cy * GROUND_CHUNK_SIZE,
          (cx + 1) * GROUND_CHUNK_SIZE,
          (cy + 1) * GROUND_CHUNK_SIZE,
        );
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }
  }

  /**
   * Lays the depth of every visible tile's terrain and cliff faces, with colour writes off. The
   * meshes carry their true height per vertex, so ground depth is exact at every zoom, unlike the
   * zoom-1 colour cache drawn under it. All ground is needed, not only raised tiles: track,
   * supports and other objects may reach below the surface of flat ground.
   */
  private drawGroundDepth(
    map: MapData,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
  ): void {
    const gl = this.gl;
    const uniforms = this.depthUniforms;
    if (!gl || !this.depthProgram || !uniforms || !this.groundDepthVao || !this.groundDepthBuffer)
      return;
    const range = this.visibleChunkRange(camera, viewportWidth, viewportHeight);
    const key = `${camera.rotation}:${this.trenches.signature}:${this.activeCutHeight ?? -1}:${range.x0}:${range.y0}:${range.x1}:${range.y1}`;
    if (key !== this.groundDepthKey) {
      this.buildGroundDepth(map, camera.rotation, range);
      this.groundDepthKey = key;
      this.groundDepthCount = this.count;
      for (let i = 0; i < this.count; i++)
        expandQuad(this.instanceData, i * INSTANCE_FLOATS, this.quadData, i * QUAD_FLOATS);
      this.ensureQuadCapacity(this.count);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.groundDepthBuffer);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        this.quadData.subarray(0, this.count * QUAD_FLOATS),
        gl.DYNAMIC_DRAW,
      );
      this.count = 0;
    }
    if (this.groundDepthCount === 0) return;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.colorMask(false, false, false, false);
    // Ground loses an exact tie with whatever rests on it, as in the oracle and Canvas2D, where
    // ground is composited first and a later surface wins an equal height.
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1, 1);
    gl.useProgram(this.depthProgram);
    gl.bindVertexArray(this.groundDepthVao);
    gl.uniform2f(uniforms.viewport, viewportWidth, viewportHeight);
    gl.uniform2f(uniforms.mapSize, map.width, map.height);
    gl.uniform2f(uniforms.camera, camera.x, camera.y);
    gl.uniform1f(uniforms.zoom, camera.zoom);
    gl.uniform1f(uniforms.rotation, camera.rotation);
    this.drawQuads(0, this.groundDepthCount);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.colorMask(true, true, true, true);
  }

  /** Rebuilds the GPU depth meshes when the map, rotation, visible chunks or trenches change. */
  private buildGroundDepth(map: MapData, rotation: Rotation, range: ChunkRange): void {
    const index = (this.groundIndex ??= this.buildGroundIndex(map, rotation));
    if (this.groundStamps.length !== map.width * map.height) {
      this.groundStamps = new Uint32Array(map.width * map.height);
      this.groundStamp = 0;
    }
    const stamp = ++this.groundStamp;
    this.count = 0;
    for (let cy = range.y0; cy <= range.y1; cy++)
      for (let cx = range.x0; cx <= range.x1; cx++) {
        const column = cx - index.minCx;
        const row = cy - index.minCy;
        if (column < 0 || column >= index.columns || row < 0 || row >= index.rows) continue;
        const cell = row * index.columns + column;
        for (let i = index.starts[cell]; i < index.starts[cell + 1]; i++) {
          const tile = index.tiles[i];
          if (this.groundStamps[tile] === stamp) continue;
          this.groundStamps[tile] = stamp;
          this.appendGroundTile(map, tile, rotation, true);
        }
      }
  }

  private buildTileLists(map: MapData, rotation: Rotation): TileLists {
    const water: number[] = [];
    const waterX: number[] = [];
    const waterY: number[] = [];
    for (let index = 0; index < map.width * map.height; index++) {
      const x = index % map.width;
      const y = (index - x) / map.width;
      const level = map.waterLevel?.[index] ?? 0;
      if (waterIntersectsTerrainTile(level, map.slope[index], map.heights[index])) {
        project(
          x * TILE_UNITS,
          y * TILE_UNITS,
          level * 64 - WATER_BANK.surfaceInset,
          map.width,
          map.height,
          rotation,
          this.projected,
        );
        water.push(index);
        waterX.push(this.projected[0]);
        waterY.push(this.projected[1]);
      }
    }
    return {
      map,
      rotation,
      water: Int32Array.from(water),
      waterX: Float32Array.from(waterX),
      waterY: Float32Array.from(waterY),
    };
  }

  /** Adds the on-screen water planes and their bank faces. */
  private appendWater(
    map: MapData,
    snapshot: Snapshot | null,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
    tick: number,
  ): void {
    const lists = (this.tileLists ??= this.buildTileLists(map, camera.rotation));
    const aquariumGeo = aquariumMapGeometry(map);
    const halfWidth = viewportWidth / camera.zoom / 2 + TILE_W;
    const bottom = viewportHeight / camera.zoom / 2 + TILE_H + Z_PIXELS;
    const top = bottom + 31 * Z_PIXELS;
    const frame = waterSpriteName(waterFrameIndex(tick));
    for (let i = 0; i < lists.water.length; i++) {
      if (Math.abs(lists.waterX[i] - camera.x) > halfWidth) continue;
      const dy = lists.waterY[i] - camera.y;
      if (dy < -top || dy > bottom) continue;
      const index = lists.water[i];
      const level = map.waterLevel![index];
      if (isBaseAboveCutAway(level, this.activeCutHeight)) continue;
      const x = index % map.width;
      const y = (index - x) / map.width;
      rotateForDraw(x, y, map.width, map.height, camera.rotation, this.tileCoordinates);
      const mask = map.slope[index];
      const height = map.heights[index];
      const corners = viewTerrainCornerHeights(
        [
          (height + (mask & 1)) * 64,
          (height + ((mask >> 1) & 1)) * 64,
          (height + ((mask >> 2) & 1)) * 64,
          (height + ((mask >> 3) & 1)) * 64,
        ],
        camera.rotation,
      );
      const shoreEdges = waterShoreViewEdges(map, x, y, level, camera.rotation);
      const isTank = aquariumGeo.hasTanks && aquariumGeo.tankTiles[index] === 1;
      const clarity = isTank ? tileAquariumClarity(snapshot, index) / 100 : 1;
      if (isTank) {
        // Underwater luminous turquoise light absorption & animated caustics on the tank seabed
        // (sits directly above the floor so swimming Orcas/Dolphins/Sharks/Mantas stay razor-sharp!)
        this.append(
          this.tileCoordinates[0] * TILE_UNITS,
          this.tileCoordinates[1] * TILE_UNITS,
          height * 64 + 2,
          TILE_W,
          TILE_H,
          frame,
          anchorKey(
            map,
            camera.rotation,
            (x + 0.5) * TILE_UNITS,
            (y + 0.5) * TILE_UNITS,
            height * Z_STEP,
          ) - 0.1,
          3,
          corners,
          4 + clarity,
          waterFrameIndex(tick),
        );
      }
      const shade = isTank ? 2 + clarity : 1;
      const shorePacked = packWaterShoreCode(map, x, y, shoreEdges, camera.rotation);
      this.append(
        this.tileCoordinates[0] * TILE_UNITS,
        this.tileCoordinates[1] * TILE_UNITS,
        level * 64 - WATER_BANK.surfaceInset,
        TILE_W,
        TILE_H,
        frame,
        anchorKey(
          map,
          camera.rotation,
          (x + 0.5) * TILE_UNITS,
          (y + 0.5) * TILE_UNITS,
          level * Z_STEP,
        ),
        3,
        corners,
        shade,
        shorePacked,
      );
    }
  }

  /**
   * Renders translucent vertical blue-tinted Aquarium Glass & deep water-column panels along
   * every AquariumGlass barrier so swimming marine life is clearly visible through the glass.
   */
  private appendAquariumGlassPanels(
    map: MapData,
    snapshot: Snapshot | null,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
  ): void {
    const geo = aquariumMapGeometry(map);
    if (!geo.hasTanks || geo.glassWalls.length === 0) return;
    const halfWidth = viewportWidth / camera.zoom / 2 + TILE_W * 1.5;
    const halfHeight = viewportHeight / camera.zoom / 2 + TILE_H * 6;
    const INSET = 0.04;
    for (const wall of geo.glassWalls) {
      if (isBaseAboveCutAway(wall.base, this.activeCutHeight)) continue;
      let wx: number;
      let wy: number;
      let sx = 0;
      let sy = 0;
      switch (wall.edge) {
        case 0:
          wx = wall.x + 1 - INSET;
          wy = wall.y;
          sy = 1;
          break;
        case 1:
          wx = wall.x;
          wy = wall.y + 1 - INSET;
          sx = 1;
          break;
        case 2:
          wx = wall.x + INSET;
          wy = wall.y;
          sy = 1;
          break;
        default:
          wx = wall.x;
          wy = wall.y + INSET;
          sx = 1;
          break;
      }
      const midX = (wx + sx * 0.5) * TILE_UNITS;
      const midY = (wy + sy * 0.5) * TILE_UNITS;
      const midZ = (wall.base + wall.clear) * 0.5 * Z_STEP;
      project(midX, midY, midZ, map.width, map.height, camera.rotation, this.projected);
      if (
        Math.abs(this.projected[0] - camera.x) > halfWidth ||
        Math.abs(this.projected[1] - camera.y) > halfHeight
      )
        continue;
      const spanLevels = Math.max(0.1, wall.clear - wall.base);
      const waterSurface =
        wall.waterLevel > wall.base ? aquariumWaterSurfaceHeight(wall.waterLevel) : wall.base;
      const waterRatio = Math.max(0, Math.min(1, (waterSurface - wall.base) / spanLevels));
      const clarity = tileAquariumClarity(snapshot, wall.waterTile) / 100;
      const topZ = wall.clear * Z_STEP;
      const bottomZ = wall.base * Z_STEP;
      this.ghostMode = this.activeVisibility.seeThroughScenery ? SEE_THROUGH_GHOST_MODE : 0;
      this.append(
        wx * TILE_UNITS,
        wy * TILE_UNITS,
        bottomZ,
        sx * TILE_UNITS,
        sy * TILE_UNITS,
        0,
        anchorKey(map, camera.rotation, midX, midY, bottomZ),
        AQUARIUM_GLASS_MODE,
        [topZ, topZ, bottomZ, bottomZ],
        clarity,
        waterRatio,
      );
    }
    this.ghostMode = 0;
  }

  private appendPatrolAreas(
    snapshot: Snapshot,
    map: MapData,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
  ): void {
    if (this.patrolStaffId === null) return;
    let area = 0;
    for (let slot = 0; slot < snapshot.staff.count; slot++)
      if (snapshot.staffIds[slot] === this.patrolStaffId) area = snapshot.patrolAreaIds[slot]!;
    const blocksWide = Math.ceil(map.width / 4);
    const blocksHigh = Math.ceil(map.height / 4);
    const maskStart = area > 0 ? (area - 1) * snapshot.patrolWordsPerArea : 0;
    for (let by = 0; by < blocksHigh; by++)
      for (let bx = 0; bx < blocksWide; bx++) {
        const block = by * blocksWide + bx;
        const marked =
          area > 0 &&
          (snapshot.patrolAreas[maskStart + (block >>> 5)]! & (1 << (block & 31))) !== 0;
        const previewed =
          this.patrolPreview !== null &&
          this.patrolPreview[0] >>> 2 === bx &&
          this.patrolPreview[1] >>> 2 === by;
        if (!marked && (!previewed || this.patrolPreviewRemove)) continue;
        const meshMode = marked ? (previewed && this.patrolPreviewRemove ? 2.1 : 1.5) : 1.6;
        for (let y = by * 4; y < Math.min(map.height, by * 4 + 4); y++)
          for (let x = bx * 4; x < Math.min(map.width, bx * 4 + 4); x++) {
            this.appendSurfaceTile(map, camera, viewportWidth, viewportHeight, x, y, meshMode);
          }
      }
  }

  /**
   * The land overlay on every tile the park does not own, while land tools are open: a translucent
   * surface on the terrain, so anything in front of it hides it.
   */
  private appendLandOverlay(
    map: MapData,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
  ): void {
    if (!this.landOverlay) return;
    for (const tile of landOverlayTiles(map)) {
      let viewBorders = 0;
      for (let edge = 0; edge < 4; edge++)
        if (tile.borders & (1 << edge))
          viewBorders |= 1 << ((rotateDirection(edge as Direction, camera.rotation) + 1) & 3);
      const offer = tile.sale === SALE_LAND ? 1 : tile.sale === SALE_RIGHTS ? 2 : tile.sale ? 3 : 0;
      this.appendSurfaceTile(
        map,
        camera,
        viewportWidth,
        viewportHeight,
        tile.x,
        tile.y,
        LAND_OVERLAY_MODE,
        viewBorders + offer * 16,
      );
    }
  }

  private appendHabitatHeatmap(
    map: MapData,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
  ): void {
    const heatmap = this.habitatHeatmap;
    if (heatmap?.width !== map.width || heatmap.height !== map.height) return;
    for (let tile = 0; tile < heatmap.scores.length; tile++) {
      const score = heatmap.scores[tile]!;
      if (score < 0) continue;
      this.appendSurfaceTile(
        map,
        camera,
        viewportWidth,
        viewportHeight,
        tile % map.width,
        Math.floor(tile / map.width),
        HABITAT_HEATMAP_MODE,
        score,
      );
    }
  }

  private appendSurfaceTile(
    map: MapData,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
    x: number,
    y: number,
    meshMode: number,
    data = 0,
  ): void {
    const index = y * map.width + x;
    const height = map.heights[index]!;
    if (isBaseAboveCutAway(height, this.activeCutHeight)) return;
    rotateForDraw(x, y, map.width, map.height, camera.rotation, this.tileCoordinates);
    const rx = this.tileCoordinates[0];
    const ry = this.tileCoordinates[1];
    project(
      (x + 0.5) * TILE_UNITS,
      (y + 0.5) * TILE_UNITS,
      height * 64,
      map.width,
      map.height,
      camera.rotation,
      this.projected,
    );
    if (
      Math.abs(this.projected[0]! - camera.x) > viewportWidth / camera.zoom / 2 + TILE_W ||
      Math.abs(this.projected[1]! - camera.y) >
        viewportHeight / camera.zoom / 2 + TILE_H + 32 * Z_PIXELS
    )
      return;
    const mask = map.slope[index]!;
    const worldCorners = [
      (height + (mask & 1)) * 64,
      (height + ((mask >> 1) & 1)) * 64,
      (height + ((mask >> 2) & 1)) * 64,
      (height + ((mask >> 3) & 1)) * 64,
    ] as const;
    const corners = viewTerrainCornerHeights(worldCorners, camera.rotation);
    this.append(
      rx * TILE_UNITS,
      ry * TILE_UNITS,
      height * 64,
      TILE_W,
      TILE_H,
      0,
      2 * (rx + ry) - height,
      meshMode,
      corners,
      1,
      data,
    );
  }

  /**
   * Appends one tile's terrain, edge cliff faces and flat path fill; `meshesOnly` leaves out the
   * path fill sprite, for the terrain depth pass.
   */
  private appendGroundTile(
    map: MapData,
    index: number,
    rotation: Rotation,
    meshesOnly = false,
  ): void {
    const x = index % map.width;
    const y = (index - x) / map.width;
    rotateForDraw(x, y, map.width, map.height, rotation, this.tileCoordinates);
    const rx = this.tileCoordinates[0];
    const ry = this.tileCoordinates[1];
    const height = map.heights[index];
    const surface = map.surface[index];
    const appearance = terrainTileAppearance(map, index);
    const terrainSurface = terrainMaterial(appearance).key;
    const mask = map.slope[index];
    const worldCorners = [
      (height + (mask & 1)) * 64,
      (height + ((mask >> 1) & 1)) * 64,
      (height + ((mask >> 2) & 1)) * 64,
      (height + ((mask >> 3) & 1)) * 64,
    ] as const;
    const corners = viewTerrainCornerHeights(worldCorners, rotation);
    const cutHeight = this.activeCutHeight;
    const hideTop = isBaseAboveCutAway(height, cutHeight);
    const tileWater = map.waterLevel?.[index] ?? 0;
    const waterMesh: MeshExtras =
      tileWater > height ? { colour: waterSurfaceCode(tileWater) } : NO_MESH_EXTRAS;
    if (!hideTop) {
      if (meshesOnly) {
        const trench = this.trenches.tiles.get(index);
        this.appendDepthInstance(
          rx * TILE_UNITS,
          ry * TILE_UNITS,
          height * 64,
          TILE_W,
          TILE_H,
          corners,
          1,
          trench && !trench.headOnly ? 1 + ((trench.axis + rotation) & 1) : 0,
        );
      } else {
        // Ground chunks paint back-to-front with depth testing off, so order strictly by view
        // diagonal (rx + ry) so raised mesas and front cliff rims always paint over tiles and
        // vertical cliff faces behind them regardless of sheer height drops.
        const depth = (rx + ry) * 4;
        const rawShade = terrainLightFactor(corners) * terrainMowFactor(terrainSurface, x, y);
        const shade = shorelineSlopeShade(
          rawShade,
          (map.waterLevel?.[index] ?? 0) > height && mask !== 0,
        );
        const contours = this.gridlinesActive ? terrainContourViewEdges(map, x, y, rotation) : 0;
        this.append(
          rx * TILE_UNITS,
          ry * TILE_UNITS,
          height * Z_STEP,
          TILE_W,
          TILE_H,
          terrainSurfaceSpriteName(terrainSurface),
          depth,
          1,
          corners,
          shade,
          contours,
          waterMesh,
        );
        for (let edge = 0; edge < 4; edge++) {
          const blend = terrainBlendMaterial(map, x, y, edge, terrainSurface);
          if (!blend) continue;
          this.append(
            rx * TILE_UNITS,
            ry * TILE_UNITS,
            height * Z_STEP,
            TILE_W,
            TILE_H,
            terrainFeatherSprite(blend, (edge + rotation) & 3),
            depth + 0.5,
            TERRAIN_FEATHER_MODE,
            corners,
            shade,
            contours,
            waterMesh,
          );
        }
        for (let corner = 0; corner < 4; corner++) {
          const blend = terrainCornerBlendMaterial(map, x, y, corner, terrainSurface);
          if (!blend) continue;
          this.append(
            rx * TILE_UNITS,
            ry * TILE_UNITS,
            height * Z_STEP,
            TILE_W,
            TILE_H,
            terrainCornerFeatherSprite(blend, (corner + rotation) & 3),
            depth + 0.6,
            TERRAIN_FEATHER_MODE,
            corners,
            shade,
            contours,
            waterMesh,
          );
        }
        for (let edge = 0; edge < 4; edge++) {
          const grounding = terrainEdgeGrounding(map, x, y, edge, terrainSurface);
          if (!grounding) continue;
          this.append(
            rx * TILE_UNITS,
            ry * TILE_UNITS,
            height * Z_STEP,
            TILE_W,
            TILE_H,
            terrainGroundingSprite(grounding, (edge + rotation) & 3),
            depth + 0.7,
            TERRAIN_FEATHER_MODE,
            corners,
            shade,
            contours,
            waterMesh,
          );
        }
      }
    }
    const tileCorners = terrainTileCorners(x, y, height, mask);
    for (let direction = 0; direction < 4; direction++) {
      if (!terrainEdgeFacesViewer(direction, rotation)) continue;
      const neighborHeights = terrainNeighborEdgeHeights(map, x, y, direction);
      const face = terrainEdgeFace(tileCorners, direction, neighborHeights);
      if (!face) continue;
      let topStartH = face.start.height;
      let topEndH = face.end.height;
      if (cutHeight !== null) {
        if (face.bottomStart >= cutHeight && face.bottomEnd >= cutHeight) continue;
        topStartH = Math.min(topStartH, cutHeight);
        topEndH = Math.min(topEndH, cutHeight);
        if (topStartH <= face.bottomStart && topEndH <= face.bottomEnd) continue;
      }
      const bottom = Math.min(face.bottomStart, face.bottomEnd);
      const cliffCorners = [
        topStartH * Z_STEP,
        topEndH * Z_STEP,
        face.bottomEnd * Z_STEP,
        face.bottomStart * Z_STEP,
      ];
      if (meshesOnly)
        this.appendDepthInstance(
          face.start.x * TILE_UNITS,
          face.start.y * TILE_UNITS,
          bottom * 64,
          (face.end.x - face.start.x) * TILE_UNITS,
          (face.end.y - face.start.y) * TILE_UNITS,
          cliffCorners,
          4,
        );
      else {
        const viewDirection = (direction + rotation) & 3;
        const cliffShade = cliffFaceShade(terrainEdge(appearance).key, viewDirection);
        this.append(
          face.start.x * TILE_UNITS,
          face.start.y * TILE_UNITS,
          bottom * 64,
          (face.end.x - face.start.x) * TILE_UNITS,
          (face.end.y - face.start.y) * TILE_UNITS,
          terrainTileCliffSprite(appearance, viewDirection),
          // Paint immediately after this tile's top and before any tile closer to the viewer.
          (rx + ry) * 4 + 1,
          4,
          cliffCorners,
          cliffShade,
          0,
          cliffWaterMesh(map, x, y, direction),
        );
      }
    }
    const waterLevel = map.waterLevel?.[index] ?? 0;
    if (
      !hideTop &&
      !meshesOnly &&
      map.pathElements === undefined &&
      !waterIntersectsTerrainTile(waterLevel, mask, height) &&
      (surface === 3 || surface === 6)
    )
      this.append(
        (x + 0.5) * TILE_UNITS,
        (y + 0.5) * TILE_UNITS,
        height * 64 + 1,
        44,
        24,
        pathSpriteName(surface === 6 ? 'queue' : 'tarmac', 0),
        (rx + ry) * 4 + 1.5,
      );
  }

  /** Adds the floor, retaining walls and headwalls of every trench tile in view. */
  private appendTrenches(
    map: MapData,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
  ): void {
    const rotation = camera.rotation;
    for (const trench of this.trenches.tiles.values()) {
      const x = trench.index % map.width;
      const y = (trench.index - x) / map.width;
      const base = map.heights[trench.index]!;
      if (isBaseAboveCutAway(base, this.activeCutHeight)) continue;
      project(
        (x + 0.5) * TILE_UNITS,
        (y + 0.5) * TILE_UNITS,
        base * 64,
        map.width,
        map.height,
        rotation,
        this.projected,
      );
      if (
        Math.abs(this.projected[0]! - camera.x) > viewportWidth / camera.zoom / 2 + TILE_W ||
        Math.abs(this.projected[1]! - camera.y) >
          viewportHeight / camera.zoom / 2 + TILE_H + 32 * Z_PIXELS
      )
        continue;
      rotateForDraw(x, y, map.width, map.height, rotation, this.tileCoordinates);
      const key = 2 * (this.tileCoordinates[0] + this.tileCoordinates[1]) - base;
      for (const face of trenchFaces(trench, x, y, base, map.slope[trench.index]!, rotation)) {
        if (face.kind === 'floor') this.appendTrenchFloor(trench, face, map, rotation, base, key);
        else if (face.kind === 'wall') this.appendTrenchWall(trench, face, rotation, key);
        else this.appendTrenchHead(trench, face, rotation, key);
      }
    }
  }

  private appendTrenchFloor(
    trench: TrenchTile,
    face: TrenchFace,
    map: MapData,
    rotation: Rotation,
    base: number,
    key: number,
  ): void {
    const low = face.top[0].height * 64;
    const high = face.bottom[0].height * 64;
    const lowCorner = trench.axis === 0 ? [true, false, false, true] : [true, true, false, false];
    const corners = viewTerrainCornerHeights(
      lowCorner.map((isLow) => (isLow ? low : high)) as [number, number, number, number],
      rotation,
    );
    const x = trench.index % map.width;
    const y = (trench.index - x) / map.width;
    rotateForDraw(x, y, map.width, map.height, rotation, this.tileCoordinates);
    this.append(
      this.tileCoordinates[0] * TILE_UNITS,
      this.tileCoordinates[1] * TILE_UNITS,
      base * 64,
      TILE_W,
      TILE_H,
      'terrain/trench/floor',
      key,
      1,
      corners,
      terrainLightFactor(corners),
      0,
      { hole: 3 + ((trench.axis + rotation) & 1) },
    );
  }

  private appendTrenchWall(
    trench: TrenchTile,
    wall: TrenchFace,
    rotation: Rotation,
    key: number,
  ): void {
    const facing = (trenchFaceFacing(trench, wall) + rotation) & 3;
    if (facing >= 2) return;
    const shade = facing === 0 ? TRENCH_WALL_LIT : TRENCH_WALL_DARK;
    const out = wall.side * TRENCH_EDGE_OVERLAP;
    const strips = wallStrips(wall);
    for (let i = 0; i < strips.length; i++) {
      const strip = strips[i]!;
      const [start, end] = strip.top;
      const bottom = strip.bottom[0].height;
      const top = (start.height + end.height) / 2;
      const shown = Math.min(1, ((top - bottom) * Z_PIXELS) / TRENCH_WALL_TEXTURE_HEIGHT);
      this.append(
        (start.x + (trench.axis === 1 ? out : 0)) * TILE_UNITS,
        (start.y + (trench.axis === 0 ? out : 0)) * TILE_UNITS,
        bottom * 64,
        (end.x - start.x) * TILE_UNITS,
        (end.y - start.y) * TILE_UNITS,
        'terrain/trench/wall',
        key,
        4,
        [start.height * 64, end.height * 64, bottom * 64, bottom * 64],
        shade,
        0,
        { crop: [i / strips.length, (i + 1) / strips.length, 0, shown] },
      );
    }
  }

  private appendTrenchHead(
    trench: TrenchTile,
    face: TrenchFace,
    rotation: Rotation,
    key: number,
  ): void {
    const facing = (trenchFaceFacing(trench, face) + rotation) & 3;
    if (facing >= 2) return;
    const shade = facing === 0 ? TRENCH_HEAD_LIT : TRENCH_HEAD_DARK;
    const [start, end] = face.top;
    const floor = face.bottom[0].height;
    const archLevels = TRENCH_ARCH_LEVELS;
    const archStart = Math.min(start.height, floor + archLevels);
    const archEnd = Math.min(end.height, floor + archLevels);
    const shown = Math.min(1, (archStart + archEnd) / 2 - floor);
    this.append(
      start.x * TILE_UNITS,
      start.y * TILE_UNITS,
      floor * 64,
      (end.x - start.x) * TILE_UNITS,
      (end.y - start.y) * TILE_UNITS,
      'terrain/trench/arch',
      key,
      4,
      [archStart * 64, archEnd * 64, floor * 64, floor * 64],
      shade,
      0,
      { crop: [0, 1, 1 - shown / archLevels, 1] },
    );
    const above = (start.height + end.height) / 2 - (floor + archLevels);
    if (above <= 0.02) return;
    this.append(
      start.x * TILE_UNITS,
      start.y * TILE_UNITS,
      (floor + archLevels) * 64,
      (end.x - start.x) * TILE_UNITS,
      (end.y - start.y) * TILE_UNITS,
      'terrain/trench/wall',
      key,
      4,
      [start.height * 64, end.height * 64, (floor + archLevels) * 64, (floor + archLevels) * 64],
      shade,
      0,
      { crop: [0, 1, 0, Math.min(1, (above * Z_PIXELS) / TRENCH_WALL_TEXTURE_HEIGHT)] },
    );
  }

  private appendGrounds(
    snapshot: Snapshot,
    map: MapData,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
  ): void {
    const count = Math.min(map.width * map.height, snapshot.grounds.length);
    for (let index = 0; index < count; index++) {
      if ((snapshot.grounds[index] & FLOWER_BED) === 0) continue;
      const x = index % map.width;
      const y = Math.floor(index / map.width);
      const baseHeight = map.heights[index]!;
      if (isBaseAboveCutAway(baseHeight, this.activeCutHeight)) continue;
      const z = flowerBedGroundZ(baseHeight, map.slope[index]!, camera.rotation);
      const worldX = x * TILE_UNITS + TILE_UNITS / 2;
      const worldY = y * TILE_UNITS + TILE_UNITS / 2;
      const depth = anchorKey(map, camera.rotation, worldX, worldY, z);
      project(worldX, worldY, z, map.width, map.height, camera.rotation, this.projected);
      if (
        inViewport(
          this.projected[0],
          this.projected[1],
          camera,
          viewportWidth,
          viewportHeight,
          FLOWER_BED_BOX.width,
          FLOWER_BED_BOX.height,
        )
      ) {
        this.ghostMode = this.activeVisibility.seeThroughTrees ? SEE_THROUGH_GHOST_MODE : 0;
        this.append(
          worldX,
          worldY,
          z,
          FLOWER_BED_BOX.width,
          FLOWER_BED_BOX.height,
          flowerBedSpriteName(x, y, camera.rotation, map.slope[index]!),
          depth,
        );
        this.ghostMode = 0;
      }
    }
  }

  private appendParkGate(
    snapshot: Snapshot,
    map: MapData,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
  ): void {
    const { entranceX, entranceY } = snapshot.park;
    if (entranceX < 0 || entranceY < 0 || entranceX >= map.width || entranceY >= map.height) return;
    const gateLevel = map.heights[entranceY * map.width + entranceX]!;
    if (isBaseAboveCutAway(gateLevel, this.activeCutHeight)) return;
    const z = gateLevel * Z_STEP + 1;
    const worldX = entranceX * TILE_UNITS + TILE_UNITS / 2;
    const worldY = entranceY * TILE_UNITS + TILE_UNITS / 2;
    const depth = anchorKey(map, camera.rotation, worldX, worldY, z);
    project(worldX, worldY, z, map.width, map.height, camera.rotation, this.projected);
    if (
      inViewport(
        this.projected[0],
        this.projected[1],
        camera,
        viewportWidth,
        viewportHeight,
        PARK_GATE_BOX.width,
        PARK_GATE_BOX.height,
      )
    ) {
      this.ghostMode = this.activeVisibility.seeThroughScenery ? SEE_THROUGH_GHOST_MODE : 0;
      this.append(
        worldX,
        worldY,
        z,
        46,
        40,
        parkEntranceSpriteKey(map, entranceX, entranceY, camera.rotation),
        depth,
      );
      this.ghostMode = 0;
    }
  }

  private appendPathGhosts(
    map: MapData,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
  ): void {
    for (const ghost of this.ghosts) {
      const z = ghost.level * Z_STEP;
      const worldX = ghost.x * TILE_UNITS + 128;
      const worldY = ghost.y * TILE_UNITS + 128;
      const depth = anchorKey(map, camera.rotation, worldX, worldY, z);
      project(worldX, worldY, z, map.width, map.height, camera.rotation, this.projected);
      if (
        !inViewport(
          this.projected[0],
          this.projected[1],
          camera,
          viewportWidth,
          viewportHeight,
          40,
          26,
        )
      )
        continue;
      this.ghostMode = ghost.tone === 'refused' ? 2 : 1;
      this.append(
        worldX,
        worldY,
        z,
        40,
        26,
        pathElementSprite(ghost.flags, ghost.surface, camera.rotation),
        depth,
      );
      for (const rail of queueRailSprites(ghost.flags, camera.rotation, ghost.surface))
        this.append(
          worldX,
          worldY,
          z,
          40,
          26,
          rail.sprite,
          anchorKey(map, camera.rotation, worldX, worldY, z),
        );
      this.ghostMode = 0;
    }
  }

  private appendFoundationFaces(faces: readonly FoundationFace[], depth: number): void {
    for (const { kind, points, colour } of faces) {
      const [a, b, c, d] = points;
      const cap = kind === 'cap';
      this.append(
        a.x * TILE_UNITS,
        a.y * TILE_UNITS,
        a.height * Z_STEP,
        ((cap ? c.x : b.x) - a.x) * TILE_UNITS,
        ((cap ? c.y : b.y) - a.y) * TILE_UNITS,
        0,
        depth,
        cap ? 7 : 6,
        [a.height * Z_STEP, b.height * Z_STEP, c.height * Z_STEP, d.height * Z_STEP],
        1,
        0,
        { colour },
      );
    }
  }

  private appendFoundation(
    map: MapData,
    camera: Camera,
    x: number,
    y: number,
    level: number,
    source: FoundationSource,
    depth: number,
  ): void {
    const geometry = this.ghostMode === 0 ? placedSceneryFoundation : sceneryFoundation;
    this.appendFoundationFaces(geometry(map, x, y, level, camera.rotation, source), depth);
  }

  /** Ride and scenery previews, sorted with the built piece each one stands in for. */
  private appendSpriteGhosts(
    map: MapData,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
  ): void {
    for (const ghost of this.spriteGhosts) {
      const z = ghost.level * Z_STEP;
      const worldX = ghost.x * TILE_UNITS + TILE_UNITS / 2;
      const worldY = ghost.y * TILE_UNITS + TILE_UNITS / 2;
      const item =
        ghost.foundation?.item === undefined ? undefined : renderedScenery(ghost.foundation.item);
      const [depthX, depthY] = item
        ? sceneryDepthTile(item, ghost.x, ghost.y, ghost.foundation!.facing, camera.rotation, map)
        : [ghost.x, ghost.y];
      const depth = anchorKey(
        map,
        camera.rotation,
        (depthX + 0.5) * TILE_UNITS,
        (depthY + 0.5) * TILE_UNITS,
        z,
      );
      const [spriteName, frameSuffix] = ghost.sprite.split('#');
      const entry = spritePages.resolve(spriteName!);
      const frame = entry?.frames[Number(frameSuffix ?? 0)] ?? entry?.frames[0];
      const pixelScale = entry?.pixelScale ?? 1;
      const ghostWidth = ghost.width ?? (frame ? frame.width / pixelScale : 12);
      const ghostHeight = ghost.height ?? (frame ? frame.height / pixelScale : 14);
      // A lazy wall atlas can arrive after the placement check. Wait for the actual edge art.
      if (ghost.edgeWall && (!frame || !this.ensurePageTexture(frame.page, true))) continue;
      project(worldX, worldY, z, map.width, map.height, camera.rotation, this.projected);
      if (
        !inViewport(
          this.projected[0],
          this.projected[1],
          camera,
          viewportWidth,
          viewportHeight,
          ghostWidth,
          ghostHeight,
        )
      )
        continue;
      if (ghost.foundation && ghost.tone === 'ok') {
        this.ghostMode = 1;
        this.appendFoundation(map, camera, ghost.x, ghost.y, ghost.level, ghost.foundation, depth);
      }
      // Overlapping walls have their own per-pixel depth, which could hide the exact edge preview.
      this.ghostMode = (ghost.tone === 'refused' ? 2 : 1) + (ghost.edgeWall ? 2 : 0);
      this.spriteTint = ghost.tone === 'ok' ? (ghost.tint ?? 0) : 0;
      this.append(worldX, worldY, z, ghostWidth, ghostHeight, ghost.sprite, depth);
      this.spriteTint = 0;
      this.ghostMode = 0;
    }
  }

  private appendPathElements(
    map: MapData,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
  ): void {
    const paths = map.pathElements;
    const count = Math.min(map.pathCount ?? 0, paths ? paths.length / 6 : 0);
    if (!paths) return;
    const lowest = lowestPathBases(map);
    for (let i = 0; i < count; i++) {
      const o = i * 6;
      const x = paths[o];
      const y = paths[o + 1];
      const baseHeight = paths[o + 2]!;
      if (isBaseAboveCutAway(baseHeight, this.activeCutHeight)) continue;
      const groundHeight = map.heights[y * map.width + x]!;
      const elevated = baseHeight > groundHeight;
      const seeThroughSupports = this.activeVisibility.seeThroughPathsAndSupports;
      const seeThroughPath = elevated && seeThroughSupports;
      const z = baseHeight * Z_STEP;
      for (const support of pathSupports(
        groundHeight,
        baseHeight,
        lowest[y * map.width + x]!,
        pathElementSurface(paths[o + 3]!, paths[o + 5]!),
      )) {
        if (isBaseAboveCutAway(support.level, this.activeCutHeight)) continue;
        const entry = spritePages.resolve(support.sprite);
        const frame = entry?.frames[0];
        if (!entry || !frame) continue;
        const pixelScale = entry.pixelScale ?? 1;
        const logicalWidth = frame.width / pixelScale;
        const logicalHeight = frame.height / pixelScale;
        const supportZ = support.level * Z_STEP;
        const supportX = x * TILE_UNITS + 128;
        const supportY = y * TILE_UNITS + 128;
        project(
          supportX,
          supportY,
          supportZ,
          map.width,
          map.height,
          camera.rotation,
          this.projected,
        );
        if (
          !inViewport(
            this.projected[0],
            this.projected[1],
            camera,
            viewportWidth,
            viewportHeight,
            logicalWidth,
            logicalHeight,
          )
        )
          continue;
        this.ghostMode = seeThroughSupports ? SEE_THROUGH_GHOST_MODE : 0;
        this.append(
          supportX,
          supportY,
          supportZ,
          logicalWidth,
          logicalHeight,
          support.sprite,
          anchorKey(map, camera.rotation, supportX, supportY, supportZ) - 0.01,
        );
        this.ghostMode = 0;
      }
      const flags = paths[o + 3];
      const sprite = pathElementSprite(flags, paths[o + 5]!, camera.rotation);
      const worldX = x * TILE_UNITS + 128;
      const worldY = y * TILE_UNITS + 128;
      const depth = anchorKey(map, camera.rotation, worldX, worldY, z);
      project(worldX, worldY, z, map.width, map.height, camera.rotation, this.projected);
      this.ghostMode = seeThroughPath ? SEE_THROUGH_GHOST_MODE : 0;
      if (
        inViewport(
          this.projected[0],
          this.projected[1],
          camera,
          viewportWidth,
          viewportHeight,
          40,
          26,
        )
      ) {
        this.append(worldX, worldY, z, 40, 26, sprite, depth);
        for (const rail of queueRailSprites(flags, camera.rotation, paths[o + 5]!))
          this.append(worldX, worldY, z, 40, 26, rail.sprite, depth);
      }
      const data = paths[o + 4];
      if (hasPathAddition(flags, data)) {
        if (flags & PathFlag.Shelter) {
          const shelterZ = pathAdditionGroundZ(baseHeight, flags);
          const box = pathAdditionBox(flags);
          this.append(
            worldX,
            worldY,
            shelterZ,
            box.width,
            box.height,
            pathAdditionSpriteName(flags, camera.rotation, data),
            anchorKey(map, camera.rotation, worldX, worldY, shelterZ),
          );
        } else
          for (const placement of pathAdditionPlacements(flags, baseHeight, data)) {
            const view = pathAdditionView(placement.edge, camera.rotation);
            const box = pathAdditionBox(flags, view, data);
            this.append(
              worldX + placement.x,
              worldY + placement.y,
              placement.groundZ,
              box.width,
              box.height,
              pathAdditionSpriteName(flags, view, data),
              anchorKey(
                map,
                camera.rotation,
                worldX + placement.x,
                worldY + placement.y,
                placement.groundZ,
              ),
            );
          }
      }
      this.ghostMode = 0;
    }
  }

  private appendSceneryElements(
    map: MapData,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
    tick: number,
  ): void {
    const items = map.sceneryElements;
    const count = Math.min(map.sceneryCount ?? 0, items ? items.length / 5 : 0);
    if (!items) return;
    for (let i = 0; i < count; i++) {
      const offset = i * 5;
      const x = items[offset];
      const y = items[offset + 1];
      const tile = y * map.width + x;
      const flags = items[offset + 3]!;
      const item = renderedScenery(items[offset + 4]);
      if (!item) continue;
      const ground = map.heights[tile]!;
      const base = items[offset + 2]!;
      if (isBaseAboveCutAway(base, this.activeCutHeight)) continue;
      const groundSlope = map.slope[tile]!;
      const z = sceneryDrawZ(
        item,
        ground,
        groundSlope,
        base,
        camera.rotation,
        map.waterLevel?.[tile] ?? 0,
      );
      const box = sceneryBox(item);
      const worldX = x * TILE_UNITS + TILE_UNITS / 2;
      const worldY = y * TILE_UNITS + TILE_UNITS / 2;
      project(worldX, worldY, z, map.width, map.height, camera.rotation, this.projected);
      const spriteHeight = box.height;
      if (
        !inViewport(
          this.projected[0],
          this.projected[1],
          camera,
          viewportWidth,
          viewportHeight,
          box.width,
          spriteHeight,
        )
      )
        continue;
      const slope = scenerySpriteSlope(item, ground, groundSlope, base);
      const [depthX, depthY] = sceneryDepthTile(item, x, y, flags, camera.rotation, map);
      const depth = anchorKey(
        map,
        camera.rotation,
        (depthX + 0.5) * TILE_UNITS,
        (depthY + 0.5) * TILE_UNITS,
        z,
      );
      const key = placedSceneryKey(item, x, y, flags, slope, camera.rotation);
      const frame = scenerySpriteFrame(tick, spritePages.resolve(key, 'high')?.frames.length ?? 0);
      this.ghostMode = isScenerySeeThrough(item, this.activeVisibility)
        ? SEE_THROUGH_GHOST_MODE
        : item.id === SceneryItem.AviaryMeshCanopy
          ? TRANSLUCENT_CANOPY_GHOST_MODE
          : 0;
      if (item.id >= 0)
        this.appendFoundation(map, camera, x, y, base, { item: item.id, facing: flags }, depth);
      this.spriteTint = packedSceneryColourRgb(map.sceneryColours?.[i] ?? 0);
      this.append(
        worldX,
        worldY,
        z,
        box.width,
        spriteHeight,
        frame === 0 ? key : `${key}#${frame}`,
        depth,
      );
      this.spriteTint = 0;
      this.ghostMode = 0;
    }
  }

  /** The park boundary fence: a wall-style sprite on every edge of owned land. */
  private appendParkFence(
    map: MapData,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
  ): void {
    const edges = parkBoundaryEdges(map);
    const fenceGhost = this.activeVisibility.seeThroughScenery ? SEE_THROUGH_GHOST_MODE : 0;
    for (let i = 0; i < edges.length; i += 3) {
      const x = edges[i]!;
      const y = edges[i + 1]!;
      const tile = y * map.width + x;
      const height = map.heights[tile]!;
      if (isBaseAboveCutAway(height, this.activeCutHeight)) continue;
      const z = height * Z_STEP;
      const worldX = x * TILE_UNITS + TILE_UNITS / 2;
      const worldY = y * TILE_UNITS + TILE_UNITS / 2;
      project(worldX, worldY, z, map.width, map.height, camera.rotation, this.projected);
      if (
        !inViewport(
          this.projected[0],
          this.projected[1],
          camera,
          viewportWidth,
          viewportHeight,
          64,
          48,
        )
      )
        continue;
      this.ghostMode = fenceGhost;
      this.append(
        worldX,
        worldY,
        z,
        64,
        48,
        wallSpriteName(PARK_FENCE, edges[i + 2]!, map.slope[tile]!, camera.rotation),
        anchorKey(map, camera.rotation, worldX, worldY, z),
      );
      this.ghostMode = 0;
    }
  }

  private appendRideMarkers(
    snapshot: Snapshot,
    map: MapData,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
  ): void {
    for (let i = 0; i < snapshot.rides.count; i++) {
      const o = i * RIDE_INFO_STRIDE;
      const category = RIDE_CATALOG[snapshot.rideInfo[o + RideInfo.Type] as RideType]?.category;
      if (['shop', 'stall', 'facility'].includes(category ?? '')) continue;
      const flags = snapshot.rideInfo[o + RideInfo.Flags];
      const markers: [number, number, number, 'entrance' | 'exit'][] = [
        [RideFlag.EntrancePlaced, RideInfo.EntranceX, RideInfo.EntranceY, 'entrance'],
        [RideFlag.ExitPlaced, RideInfo.ExitX, RideInfo.ExitY, 'exit'],
      ];
      for (const [flag, xField, yField, part] of markers) {
        if ((flags & flag) === 0) continue;
        const x = snapshot.rideInfo[o + xField];
        const y = snapshot.rideInfo[o + yField];
        if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
        const type = snapshot.rideInfo[o + RideInfo.Type] as RideType;
        const liftRiseLevels = snapshot.rideInfo[o + RideInfo.TowerHeight] || LIFT_RISE_LEVELS;
        const levelField =
          part === 'entrance' ? RideInfo.EntranceBaseLevel : RideInfo.ExitBaseLevel;
        const preferredLevel =
          type === RideType.TerraceLift
            ? (snapshot.rideInfo[o + RideInfo.CursorZ] * TRACK_Z_STEP) / Z_STEP +
              (part === 'exit' ? liftRiseLevels : 0)
            : undefined;
        const rideId = snapshot.rideInfo[o + RideInfo.Id];
        const hut = rideHutPlacement(
          map,
          type,
          snapshot.rideInfo[o + RideInfo.RideX],
          snapshot.rideInfo[o + RideInfo.RideY],
          snapshot.rideInfo[o + RideInfo.Dir],
          x,
          y,
          part,
          snapshot.rideInfo[o + RideInfo.MazeSize],
          type === RideType.Maze
            ? snapshot.mazeLayouts?.find((m) => m.rideId === rideId)?.tiles
            : undefined,
          preferredLevel,
          RIDE_CATALOG[type]?.usesTrack ? rideStationTiles(snapshot.tracks, rideId) : undefined,
        );
        const index = y * map.width + x;
        const hutLevel =
          type === RideType.TerraceLift
            ? hut.level
            : Math.max(hut.level, snapshot.rideInfo[o + levelField]!, map.heights[index]!);
        if (isBaseAboveCutAway(hutLevel, this.activeCutHeight)) continue;
        const z = hutLevel * Z_STEP + 1;
        const centerX = x * TILE_UNITS + 128;
        const centerY = y * TILE_UNITS + 128;
        const depth = anchorKey(map, camera.rotation, centerX, centerY, z);
        project(centerX, centerY, z, map.width, map.height, camera.rotation, this.projected);
        if (
          inViewport(
            this.projected[0],
            this.projected[1],
            camera,
            viewportWidth,
            viewportHeight,
            RIDE_HUT_SPRITE_BOUNDS.x,
            RIDE_HUT_SPRITE_BOUNDS.y,
          )
        ) {
          if (hutLevel > map.heights[index]! && !hasPathSupportAt(map, x, y, hutLevel)) {
            this.ghostMode =
              this.activeVisibility.seeThroughRides ||
              this.activeVisibility.seeThroughPathsAndSupports
                ? SEE_THROUGH_GHOST_MODE
                : 0;
            this.appendFoundationFaces(
              placedRideScaffolding(
                map,
                `hut:${x}:${y}`,
                [[x, y]],
                hutLevel,
                camera.rotation,
                type === RideType.Maze ? 'timber' : 'steel',
              ),
              depth - 0.5,
            );
            this.ghostMode = 0;
          }
          this.ghostMode = this.activeVisibility.seeThroughRides ? SEE_THROUGH_GHOST_MODE : 0;
          this.append(
            centerX,
            centerY,
            z,
            30,
            28,
            rideHutSpriteKey(
              type,
              part,
              hut.facing,
              camera.rotation,
              snapshot.rideInfo[o + RideInfo.StationStyle],
            ),
            depth,
          );
          this.ghostMode = 0;
        }
      }
    }
  }

  private readonly guestOverlays: string[] = [];
  private readonly guestOffset = new Float64Array(2);

  private appendGuests(
    snapshot: Snapshot,
    map: MapData,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
  ): void {
    if (this.activeVisibility.hideGuestsAndStaff) return;
    const { guests: layer, guestIds, tick, guestDetails } = snapshot;
    for (let i = 0, offset = 0; i < layer.count; i++, offset += SNAPSHOT_STRIDE) {
      const metadata = layer.data[offset + 3];
      if (isRidingGuestRow(metadata) || i === this.heldGuestSlot) continue;
      if (isLevelAboveCutAway(layer.data[offset + 2]! / Z_STEP, this.activeCutHeight)) continue;
      if (isDrowningGuestRow(metadata)) {
        const gx = layer.data[offset]!;
        const gy = layer.data[offset + 1]!;
        const gz =
          layer.data[offset + 2]! -
          WATER_BANK.surfaceInset +
          DROWNING_GUEST_LIFT_PX * (Z_STEP / Z_PIXELS);
        project(gx, gy, gz, map.width, map.height, camera.rotation, this.projected);
        if (
          !inViewport(
            this.projected[0]!,
            this.projected[1]!,
            camera,
            viewportWidth,
            viewportHeight,
            DROWNING_GUEST_SIZE,
            DROWNING_GUEST_SIZE,
          )
        )
          continue;
        const art =
          EffectArt.DrowningGuest +
          drowningGuestOffset(metadata, tick, this.reducedMotion?.matches ?? false);
        this.append(
          gx,
          gy,
          gz,
          DROWNING_GUEST_SIZE,
          DROWNING_GUEST_SIZE,
          FIRST_EFFECT_CELL + art,
          anchorKey(map, camera.rotation, gx, gy, gz),
          UPRIGHT_EFFECT_MODE,
          undefined,
          1,
          0,
          NO_MESH_EXTRAS,
          0,
        );
        continue;
      }
      guestRenderOffset(guestIds[i] ?? 0, metadata, this.guestOffset);
      const gx = layer.data[offset]! + this.guestOffset[0]!;
      const gy = layer.data[offset + 1]! + this.guestOffset[1]!;
      const gz = layer.data[offset + 2]! + PATH_SURFACE_Z;
      if (isLevelAboveCutAway(gz / Z_STEP, this.activeCutHeight)) continue;
      project(gx, gy, gz, map.width, map.height, camera.rotation, this.projected);
      if (
        !inViewport(
          this.projected[0],
          this.projected[1],
          camera,
          viewportWidth,
          viewportHeight,
          GUEST_BOX.width,
          GUEST_BOX.height,
        )
      )
        continue;
      const inventory = guestDetails[i * GUEST_DETAIL_STRIDE + GUEST_INVENTORY_OFFSET] ?? 0;
      const depth = anchorKey(map, camera.rotation, gx, gy, gz);
      this.append(
        gx,
        gy,
        gz,
        GUEST_BOX.width,
        GUEST_BOX.height,
        guestSpriteName(metadata, tick, camera.rotation, inventory),
        depth,
      );
      for (const sprite of guestOverlaySprites(
        metadata,
        inventory,
        tick,
        camera.rotation,
        this.guestOverlays,
      )) {
        if (!spritePages.resolve(sprite.split('#')[0])) continue;
        this.append(gx, gy, gz, GUEST_BOX.width, GUEST_BOX.height, sprite, depth);
      }
    }
  }

  private appendReleasedBalloons(
    snapshot: Snapshot,
    map: MapData,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
  ): void {
    if (this.activeVisibility.hideGuestsAndStaff) return;
    const fallbackEntry = spritePages.resolve('people/carried');
    forEachReleasedBalloon(
      snapshot.releasedBalloons,
      snapshot.tick,
      this.reducedMotion?.matches ?? false,
      (x, y, z, _id, color) => {
        if (isLevelAboveCutAway(z / Z_STEP, this.activeCutHeight)) return;
        const spriteKey = releasedBalloonSprite(color);
        const sheetName = spriteKey.split('#')[0]!;
        const resolved = spritePages.resolve(sheetName);
        const entry = resolved ?? fallbackEntry;
        const frame = entry?.frames[0];
        if (!entry || !frame) return;
        const pixelScale = entry.pixelScale ?? 1;
        const logicalWidth = frame.width / pixelScale;
        const logicalHeight = frame.height / pixelScale;
        project(x, y, z, map.width, map.height, camera.rotation, this.projected);
        if (
          !inViewport(
            this.projected[0],
            this.projected[1],
            camera,
            viewportWidth,
            viewportHeight,
            logicalWidth,
            logicalHeight,
          )
        )
          return;
        this.append(
          x,
          y,
          z,
          logicalWidth,
          logicalHeight,
          resolved ? spriteKey : RELEASED_BALLOON_SPRITE,
          anchorKey(map, camera.rotation, x, y, z),
        );
      },
      this.poppedBalloons,
    );
  }

  /** Draws coaster track, supports and cars from the atlas; false when the atlas has none. */
  private appendCoasters(
    snapshot: Snapshot,
    map: MapData,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
  ): boolean {
    const scene = this.coasterScene;
    scene.build(
      snapshot,
      map,
      camera.rotation,
      this.undergroundView,
      this.trenches.tiles,
      this.trackHeatmap,
    );
    const hasSprite = scene.items
      .slice(0, scene.length)
      .some((item) => spritePages.resolve(item.key.split('#')[0]));
    if (!hasSprite) return false;
    for (let i = 0; i < scene.length; i++) {
      const item = scene.items[i];
      if (isLevelAboveCutAway(item.z / Z_STEP, this.activeCutHeight)) continue;
      const hash = item.key.lastIndexOf('#');
      const spriteName = hash < 0 ? item.key : item.key.slice(0, hash);
      const entry = spritePages.resolve(spriteName);
      const frameIndex = hash < 0 ? 0 : Number(item.key.slice(hash + 1));
      const frame = entry?.frames[frameIndex] ?? entry?.frames[0];
      const seeThrough =
        this.activeVisibility.seeThroughRides ||
        (item.part === 'support' && this.activeVisibility.seeThroughPathsAndSupports);
      if (!frame) {
        if (item.key.includes('/track/') || item.key.startsWith('track/')) {
          this.ghostMode = item.xray ? 3 : seeThrough ? SEE_THROUGH_GHOST_MODE : 0;
          this.append(item.x, item.y, item.z, 12, 12, 27, item.depth);
          this.ghostMode = 0;
        }
        continue;
      }
      const pixelScale = entry!.pixelScale ?? 1;
      const logicalWidth = frame.width / pixelScale;
      const logicalHeight = frame.height / pixelScale;
      project(item.x, item.y, item.z, map.width, map.height, camera.rotation, this.projected);
      if (
        inViewport(
          this.projected[0],
          this.projected[1],
          camera,
          viewportWidth,
          viewportHeight,
          logicalWidth,
          logicalHeight,
        )
      ) {
        this.ghostMode = item.xray ? 3 : seeThrough ? SEE_THROUGH_GHOST_MODE : 0;
        this.spriteTint = scene.colourOf(item);
        this.append(item.x, item.y, item.z, logicalWidth, logicalHeight, item.key, item.depth);
        this.ghostMode = 0;
        this.spriteTint = 0;
      }
    }
    return true;
  }

  private appendLayer(
    layer: SnapshotLayer,
    sprite: number | string,
    map: MapData,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
    width: number,
    height: number,
    offset = 0,
    skip?: (word: number) => boolean,
  ): void {
    for (let i = 0; i < layer.count; i++) {
      const dataOffset = i * SNAPSHOT_STRIDE;
      if (skip?.(layer.data[dataOffset + 3])) continue;
      const depth =
        2 *
          rotatedPositionSum(
            layer.data[dataOffset],
            layer.data[dataOffset + 1],
            map,
            camera.rotation,
          ) -
        layer.data[dataOffset + 2] / 64 +
        offset;
      this.appendLayerSprite(
        layer,
        dataOffset,
        sprite,
        map,
        camera,
        viewportWidth,
        viewportHeight,
        width,
        height,
        depth,
      );
    }
  }

  private appendRideCells(
    snapshot: Snapshot,
    map: MapData,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
  ): void {
    const scene = this.rideCells;
    for (let i = 0; i < scene.length; i++) {
      const item = scene.items[i];
      if (isLevelAboveCutAway(item.z / Z_STEP, this.activeCutHeight)) continue;
      const entry = spritePages.resolve(item.key);
      if (!entry) continue;
      const frameIndex = rideSpriteFrame(
        item.phase,
        snapshot.tick,
        entry.frames.length,
        item.phaseProgress,
      );
      const frame = entry.frames[frameIndex] ?? entry.frames[0];
      const pixelScale = entry.pixelScale ?? 1;
      const logicalWidth = frame.width / pixelScale;
      const logicalHeight = frame.height / pixelScale;
      project(item.x, item.y, item.z, map.width, map.height, camera.rotation, this.projected);
      if (
        !inViewport(
          this.projected[0],
          this.projected[1],
          camera,
          viewportWidth,
          viewportHeight,
          logicalWidth,
          logicalHeight,
        )
      )
        continue;
      this.ghostMode = this.activeVisibility.seeThroughRides ? SEE_THROUGH_GHOST_MODE : 0;
      this.spriteTint = item.colour;
      this.append(
        item.x,
        item.y,
        item.z,
        logicalWidth,
        logicalHeight,
        `${item.key}#${frameIndex}`,
        item.depth,
      );
      this.ghostMode = 0;
      this.spriteTint = 0;
    }
  }

  private appendSlicedRideScaffolding(
    snapshot: Snapshot,
    map: MapData,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
  ): void {
    const info = snapshot.rideInfo;
    for (let i = 0; i < snapshot.rides.count; i++) {
      const o = i * RIDE_INFO_STRIDE;
      const type = info[o + RideInfo.Type] as RideType;
      if (!isSlicedRide(type)) continue;
      const definition = RIDE_CATALOG[type];
      if (!definition) continue;
      const base = info[o + RideInfo.BaseLevel]!;
      if (base <= 0 || isBaseAboveCutAway(base, this.activeCutHeight)) continue;
      const rideId = info[o + RideInfo.Id]!;
      const rx = info[o + RideInfo.RideX]!;
      const ry = info[o + RideInfo.RideY]!;
      const dir = info[o + RideInfo.Dir]!;
      const mazeSize = info[o + RideInfo.MazeSize]!;
      let tiles: Array<[number, number]>;
      if (type === RideType.Maze) {
        const custom = snapshotMazeLayout(snapshot, rideId);
        if (custom && custom.tiles.length >= 3) {
          tiles = [];
          for (let k = 0; k + 2 < custom.tiles.length; k += 3) {
            tiles.push([custom.tiles[k]!, custom.tiles[k + 1]!]);
          }
        } else {
          tiles = rideFootprintTiles(definition, rx, ry, dir, mazeSize);
        }
      } else {
        tiles = rideFootprintTiles(definition, rx, ry, dir, mazeSize);
      }
      let anyElevated = false;
      let anyVisible = false;
      let maxDepth = -Infinity;
      for (const [tx, ty] of tiles) {
        if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) continue;
        const ground = map.heights[ty * map.width + tx]!;
        if (base <= ground) continue;
        anyElevated = true;
        const wx = tx * TILE_UNITS + 128;
        const wy = ty * TILE_UNITS + 128;
        const d = anchorKey(map, camera.rotation, wx, wy, base * Z_STEP);
        if (d > maxDepth) maxDepth = d;
        if (!anyVisible) {
          project(wx, wy, ground * Z_STEP, map.width, map.height, camera.rotation, this.projected);
          if (
            inViewport(
              this.projected[0],
              this.projected[1],
              camera,
              viewportWidth,
              viewportHeight,
              TILE_W * 2,
              TILE_H * 4 + (base - ground) * Z_PIXELS,
            )
          ) {
            anyVisible = true;
          }
        }
      }
      if (!anyElevated || !anyVisible) continue;
      const faces = placedRideScaffolding(
        map,
        `ride:${rideId}:${rx}:${ry}:${dir}:${tiles.length}`,
        tiles,
        base,
        camera.rotation,
        type === RideType.Maze ? 'timber' : 'steel',
      );
      if (faces.length > 0) {
        this.ghostMode =
          this.activeVisibility.seeThroughRides || this.activeVisibility.seeThroughPathsAndSupports
            ? SEE_THROUGH_GHOST_MODE
            : 0;
        this.appendFoundationFaces(faces, maxDepth - 0.5);
        this.ghostMode = 0;
      }
    }
  }

  private appendRides(
    snapshot: Snapshot,
    map: MapData,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
  ): void {
    this.appendSlicedRideScaffolding(snapshot, map, camera, viewportWidth, viewportHeight);
    this.appendRideCells(snapshot, map, camera, viewportWidth, viewportHeight);
    for (let i = 0; i < snapshot.rides.count; i++) {
      const offset = i * RIDE_INFO_STRIDE;
      const type = snapshot.rideInfo[offset + RideInfo.Type] as RideType;
      const definition = RIDE_CATALOG[type];
      const tileX = snapshot.rideInfo[offset + RideInfo.RideX];
      const tileY = snapshot.rideInfo[offset + RideInfo.RideY];
      if (
        !definition ||
        definition.usesTrack ||
        isSlicedRide(type) ||
        tileX < 0 ||
        tileY < 0 ||
        tileX >= map.width ||
        tileY >= map.height
      )
        continue;

      const worldX = tileX * TILE_UNITS + TILE_UNITS / 2;
      const worldY = tileY * TILE_UNITS + TILE_UNITS / 2;
      const tile = tileY * map.width + tileX;
      const isFacility = ['shop', 'stall', 'facility'].includes(definition.category);
      const level = Math.max(
        snapshot.rideInfo[offset + RideInfo.BaseLevel]!,
        isFacility ? stallFloorLevel(map.heights[tile]!, map.slope[tile]!) : map.heights[tile]!,
      );
      if (isBaseAboveCutAway(level, this.activeCutHeight)) continue;
      const z = level * Z_STEP;
      const key = isFacility
        ? facilitySpriteKey(type, snapshot.rideInfo[offset + RideInfo.Dir], camera.rotation)
        : rideSpriteKey(type, camera.rotation);
      const entry = spritePages.resolve(key);
      const frameIndex = rideSpriteFrame(
        snapshot.rideInfo[offset + RideInfo.Phase],
        snapshot.tick,
        entry?.frames.length ?? 1,
        snapshot.rideInfo[offset + RideInfo.PhaseProgress],
      );
      const frame = entry?.frames[frameIndex] ?? entry?.frames[0];
      const width = frame?.width ?? 12;
      const height = frame?.height ?? 14;
      const depth = anchorKey(map, camera.rotation, worldX, worldY, z);
      project(worldX, worldY, z, map.width, map.height, camera.rotation, this.projected);
      if (
        !inViewport(
          this.projected[0],
          this.projected[1],
          camera,
          viewportWidth,
          viewportHeight,
          width,
          height,
        )
      )
        continue;
      if (isFacility) {
        this.ghostMode = this.activeVisibility.seeThroughRides ? SEE_THROUGH_GHOST_MODE : 0;
        this.appendFoundation(map, camera, tileX, tileY, level, { facing: 0 }, depth);
        this.ghostMode = 0;
      } else if (level > map.heights[tile]!) {
        this.ghostMode =
          this.activeVisibility.seeThroughRides || this.activeVisibility.seeThroughPathsAndSupports
            ? SEE_THROUGH_GHOST_MODE
            : 0;
        this.appendFoundationFaces(
          placedRideScaffolding(
            map,
            `flat:${tileX}:${tileY}`,
            [[tileX, tileY]],
            level,
            camera.rotation,
          ),
          depth - 0.5,
        );
        this.ghostMode = 0;
      }
      this.ghostMode = this.activeVisibility.seeThroughRides ? SEE_THROUGH_GHOST_MODE : 0;
      this.spriteTint = isFacility
        ? 0
        : rideColourRgb(snapshot.rideInfo[offset + RideInfo.VehicleColour]);
      this.append(worldX, worldY, z, width, height, entry ? `${key}#${frameIndex}` : 26, depth);
      this.ghostMode = 0;
      this.spriteTint = 0;
    }
  }

  private appendVariantLayer(
    layer: SnapshotLayer,
    spriteFor: (kind: number) => number | string,
    map: MapData,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
    width: number,
    height: number,
  ): void {
    for (let i = 0; i < layer.count; i++) {
      const offset = i * SNAPSHOT_STRIDE;
      const dataOffset = offset + 3;
      const depth = anchorKey(
        map,
        camera.rotation,
        layer.data[offset],
        layer.data[offset + 1],
        layer.data[offset + 2] + PATH_SURFACE_Z,
      );
      this.appendLayerSprite(
        layer,
        offset,
        spriteFor(layer.data[dataOffset] & 0xff),
        map,
        camera,
        viewportWidth,
        viewportHeight,
        width,
        height,
        depth,
        PATH_SURFACE_Z,
      );
    }
  }

  private appendStaff(
    layer: SnapshotLayer,
    tick: number,
    map: MapData,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
  ): void {
    if (this.activeVisibility.hideGuestsAndStaff) return;
    for (let i = 0, offset = 0; i < layer.count; i++, offset += SNAPSHOT_STRIDE) {
      if (i === this.heldStaffSlot) continue;
      const metadata = layer.data[offset + 3];
      const kind = metadata & 0xff;
      const x = layer.data[offset];
      const y = layer.data[offset + 1];
      const z = layer.data[offset + 2] + PATH_SURFACE_Z;
      if (isLevelAboveCutAway(z / Z_STEP, this.activeCutHeight)) continue;
      const key = staffRowSpriteKey(metadata, camera.rotation);
      const entry = spritePages.resolve(key);
      const frame = entry?.frames[0];
      const width = frame?.width ?? 16;
      const height = frame?.height ?? 24;
      const depth = anchorKey(map, camera.rotation, x, y, z);
      project(x, y, z, map.width, map.height, camera.rotation, this.projected);
      if (
        inViewport(
          this.projected[0],
          this.projected[1],
          camera,
          viewportWidth,
          viewportHeight,
          width,
          height,
        )
      )
        this.append(
          x,
          y,
          z,
          width,
          height,
          entry ? `${key}#${walkingFrame(tick)}` : staffSpriteName(kind),
          depth,
        );
    }
  }

  private appendAnimals(
    snapshot: Snapshot,
    map: MapData,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
  ): void {
    const { animals: layer, tick, animalIds } = snapshot;
    for (let i = 0, offset = 0; i < layer.count; i++, offset += SNAPSHOT_STRIDE) {
      const sprite = animalSprite(layer.data[offset + 3], tick, camera.rotation, animalIds[i]);
      if (!sprite) continue;
      const entry = spritePages.resolve(sprite.slice(0, sprite.lastIndexOf('#')));
      const frame = entry?.frames[0];
      if (!entry || !frame) continue;
      const pixelScale = entry.pixelScale ?? 1;
      const depth = anchorKey(
        map,
        camera.rotation,
        layer.data[offset],
        layer.data[offset + 1],
        layer.data[offset + 2],
      );
      this.appendLayerSprite(
        layer,
        offset,
        sprite,
        map,
        camera,
        viewportWidth,
        viewportHeight,
        frame.width / pixelScale,
        frame.height / pixelScale,
        depth,
      );
    }
  }

  private appendLayerSprite(
    layer: SnapshotLayer,
    offset: number,
    sprite: number | string,
    map: MapData,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
    width: number,
    height: number,
    depth: number,
    lift = 0,
  ): void {
    const x = layer.data[offset];
    const y = layer.data[offset + 1];
    const z = layer.data[offset + 2] + lift;
    if (isLevelAboveCutAway(z / Z_STEP, this.activeCutHeight)) return;
    project(x, y, z, map.width, map.height, camera.rotation, this.projected);
    if (
      !inViewport(
        this.projected[0],
        this.projected[1],
        camera,
        viewportWidth,
        viewportHeight,
        width,
        height,
      )
    )
      return;
    this.append(x, y, z, width, height, sprite, depth);
  }

  private append(
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
    sprite: number | string,
    depth: number,
    meshMode = 0,
    cornerHeights?: readonly number[],
    terrainShade = 1,
    contourEdges = 0,
    mesh: MeshExtras = NO_MESH_EXTRAS,
    screenShift = 0,
  ): void {
    if (this.count === this.depths.length) this.grow();
    const anchorZ = z;
    const offset = this.count * INSTANCE_FLOATS;
    let frame: PageFrame | undefined;
    let entry: SpriteEntry | undefined;
    let frameIndex = 0;
    let fallbackIndex = -1;
    let anchorShift = 0;
    if (typeof sprite === 'string') {
      const hash = sprite.lastIndexOf('#');
      let spriteName = sprite;
      if (hash > 0 && hash < sprite.length - 1) {
        const parsed = Number(sprite.slice(hash + 1));
        if (Number.isInteger(parsed) && parsed >= 0) {
          spriteName = sprite.slice(0, hash);
          frameIndex = parsed;
        }
      }
      entry = spritePages.resolve(spriteName, 'high');
      frame = entry?.frames[frameIndex] ?? entry?.frames[0];
    } else {
      fallbackIndex = sprite;
    }
    let u0: number;
    let v0: number;
    let u1: number;
    let v1: number;
    if (frame && !this.ensurePageTexture(frame.page, meshMode === 0)) frame = undefined;
    if (!frame && meshMode === TERRAIN_FEATHER_MODE) return;
    let page = -1;
    if (frame) {
      page = frame.page;
      const { width: pageWidth, height: pageHeight } = spritePages.pageInfos[page];
      // Direct ImageBitmap upload (UNPACK_FLIP_Y = false): v1 is the top of the frame, v0 the bottom.
      // Inset tiled ground/water/cliff frames by half a texel so sloped triangles never sample the black gutter.
      const tiledMesh =
        meshMode === 1 || meshMode === TERRAIN_FEATHER_MODE || meshMode === 3 || meshMode === 4;
      const insetX = tiledMesh && frame.width >= 4 ? 0.5 : 0;
      const insetY = tiledMesh && frame.height >= 4 ? 0.5 : 0;
      u0 = (frame.x + insetX) / pageWidth;
      v0 = (frame.y + frame.height - insetY) / pageHeight;
      u1 = (frame.x + frame.width - insetX) / pageWidth;
      v1 = (frame.y + insetY) / pageHeight;
      if (!meshMode && entry?.native) {
        const pixelScale = entry.pixelScale ?? 1;
        width = frame.width / pixelScale;
        height = frame.height / pixelScale;
        z += nativeSpriteWorldOffset(height, entry.anchor.y / pixelScale);
        anchorShift = spriteAnchorScreenShift(frame.width, entry.anchor.x, width);
      } else if (!meshMode && entry) {
        z += spriteAnchorWorldOffset(frame.height, entry.anchor.y, height);
        anchorShift = spriteAnchorScreenShift(frame.width, entry.anchor.x, width);
      }
      if (mesh.crop) {
        const [left, right, top, bottom] = mesh.crop;
        const cropU0 = u0 + (u1 - u0) * left;
        const cropU1 = u0 + (u1 - u0) * right;
        const cropV1 = v1 - (v1 - v0) * top;
        const cropV0 = v1 - (v1 - v0) * bottom;
        u0 = cropU0;
        u1 = cropU1;
        v0 = cropV0;
        v1 = cropV1;
      }
      if (meshMode === 2) {
        const insetX = 0.28;
        const oldU0 = u0;
        const oldV0 = v0;
        u0 = oldU0 + (u1 - oldU0) * insetX;
        u1 = oldU0 + (u1 - oldU0) * (1 - insetX);
        v0 = oldV0 + (v1 - oldV0) * 0.28;
        v1 = oldV0 + (v1 - oldV0) * 0.72;
      }
    } else {
      if (fallbackIndex < 0) {
        fallbackIndex =
          typeof sprite === 'string' ? (fallbackTerrainTextures.get(sprite) ?? -1) : 0;
        if (typeof sprite === 'string') {
          if (sprite.startsWith('paths/')) fallbackIndex = sprite.includes('/queue/') ? 10 : 9;
          else if (sprite.startsWith('water/')) fallbackIndex = 8;
          else if (sprite.includes('/bench'))
            fallbackIndex = sprite.includes('/view-')
              ? 40 + Number(sprite.match(/view-(\d)/)?.[1] ?? 0)
              : 29;
          else if (sprite.includes('/bin'))
            fallbackIndex = sprite.includes('/view-')
              ? 44 + Number(sprite.match(/view-(\d)/)?.[1] ?? 0)
              : 28;
          else if (sprite.includes('/lamp'))
            fallbackIndex = sprite.includes('/view-')
              ? 48 + Number(sprite.match(/view-(\d)/)?.[1] ?? 0)
              : 30;
          else if (sprite.startsWith('scenery/queue-tv/')) fallbackIndex = QUEUE_TV_FALLBACK;
          else if (sprite.includes('/park-entrance')) fallbackIndex = 31;
          else if (sprite.includes('/flower-bed')) fallbackIndex = 0;
          else if (
            sprite.startsWith('people/guest-walk') ||
            sprite.startsWith('people/guest-shirt')
          )
            fallbackIndex = 11 + Math.floor(frameIndex / 16);
          else if (sprite.startsWith('people/guest-sit'))
            fallbackIndex = 11 + Math.floor(frameIndex / 4);
          else if (sprite.startsWith('people/staff-costumes'))
            fallbackIndex = 19 + Math.floor(frameIndex / 4);
        }
        if (fallbackIndex < 0) {
          // Upright sprites (animals, coasters, rides, scenery, barriers) whose lazy atlas page
          // is still downloading or queued for GPU upload have no procedural fallback cell; skip
          // drawing instead of flashing a giant grass diamond (cell 0).
          if (meshMode === 0) return;
          fallbackIndex = 0;
        }
      }
      const x = (fallbackIndex % ATLAS_COLUMNS) * CELL;
      const y = Math.floor(fallbackIndex / ATLAS_COLUMNS) * CELL;
      u0 = x / FALLBACK_WIDTH;
      v0 = 1 - (y + CELL) / FALLBACK_HEIGHT;
      u1 = (x + CELL) / FALLBACK_WIDTH;
      v1 = 1 - y / FALLBACK_HEIGHT;
    }
    this.instanceData[offset] = x;
    this.instanceData[offset + 1] = y;
    this.instanceData[offset + 2] = z;
    this.instanceData[offset + 3] = width;
    this.instanceData[offset + 4] = height;
    this.instanceData[offset + 5] = u0;
    this.instanceData[offset + 6] = v0;
    this.instanceData[offset + 7] = u1;
    this.instanceData[offset + 8] = v1;
    this.instanceData[offset + 9] = meshMode;
    this.instanceData[offset + 10] = cornerHeights ? (cornerHeights[0] ?? z) : z;
    this.instanceData[offset + 11] = cornerHeights ? (cornerHeights[1] ?? z) : z;
    this.instanceData[offset + 12] = cornerHeights ? (cornerHeights[2] ?? z) : z;
    this.instanceData[offset + 13] = cornerHeights ? (cornerHeights[3] ?? z) : z;
    const groundOverlay = meshMode === LAND_OVERLAY_MODE || meshMode === HABITAT_HEATMAP_MODE;
    this.instanceData[offset + 14] =
      groundOverlay || meshMode === 3 || meshMode === AQUARIUM_GLASS_MODE
        ? contourEdges
        : (meshMode === 1 || meshMode === TERRAIN_FEATHER_MODE) && this.gridlinesActive
          ? 1 + contourEdges
          : 0;
    this.instanceData[offset + 15] = terrainShade;
    this.instanceData[offset + ANCHOR_SHIFT_FLOAT] = anchorShift + screenShift;
    this.instanceData[offset + GHOST_FLOAT] = this.ghostMode;
    const objectId = this.objectIdFor(meshMode);
    this.instanceData[offset + OBJECT_ID_FLOAT] = objectId;
    this.instanceData[offset + ANCHOR_Z_FLOAT] = anchorZ;
    this.instanceData[offset + HEIGHT_SCALE_FLOAT] =
      frame && !meshMode ? (height * (entry?.pixelScale ?? 1)) / frame.height : 1;
    this.instanceData[offset + HOLE_FLOAT] = mesh.hole ?? 0;
    this.instanceData[offset + TINT_FLOAT] = mesh.colour ?? this.spriteTint;
    this.translucent[this.count] = groundOverlay
      ? PASS_GROUND_OVERLAY
      : this.ghostMode !== 0 ||
          meshMode < 0 ||
          meshMode === 3 ||
          meshMode === AQUARIUM_GLASS_MODE ||
          (meshMode > 1.4 && meshMode < 2.5)
        ? PASS_TRANSLUCENT
        : PASS_OPAQUE;
    if (this.captureRecords)
      this.captureRecords[this.count] =
        objectId < FIRST_INSTANCE_OBJECT_ID
          ? undefined
          : {
              id: objectId,
              kind: frame && typeof sprite === 'string' ? objectKind(sprite) : 'other',
              frame: frame && meshMode === 0 ? frame : undefined,
            };
    this.depths[this.count] = Math.round(depth * 2);
    this.pageIds[this.count] = page;
    this.count++;
  }

  private appendGroundShadow(tile: GroundShadowTile, map: MapData, rotation: Rotation): void {
    const { x, y, base, slope, major, minor } = tile;
    const [wx, wy] = unrotateTile(x, y, map.width, map.height, rotation);
    const trench = this.trenches.tiles.get(wy * map.width + wx);
    for (let i = 0; i < 4; i++) this.shadowCorners[i] = (base + ((slope >> i) & 1)) * Z_STEP;
    this.appendDepthInstance(
      x * TILE_UNITS,
      y * TILE_UNITS,
      base * Z_STEP,
      1 / major,
      1 / minor,
      this.shadowCorners,
      1,
      trench && !trench.headOnly ? 1 + ((trench.axis + rotation) & 1) : 0,
    );
    const index = this.count - 1;
    const offset = index * INSTANCE_FLOATS;
    this.instanceData[offset + 5] = tile.u;
    this.instanceData[offset + 6] = tile.v;
    this.instanceData[offset + 7] = Math.min(tile.spanU, tile.u + tile.reachU);
    this.instanceData[offset + 8] = Math.min(tile.spanV, tile.v + tile.reachV);
    this.instanceData[offset + 14] = Math.max(0, tile.u - tile.reachU);
    this.instanceData[offset + 15] = tile.alpha;
    this.instanceData[offset + ANCHOR_SHIFT_FLOAT] = Math.max(0, tile.v - tile.reachV);
    this.instanceData[offset + GHOST_FLOAT] = tile.axisX;
    this.instanceData[offset + OBJECT_ID_FLOAT] = tile.axisY;
    this.instanceData[offset + ANCHOR_Z_FLOAT] = tile.ribbonHalf;
    this.instanceData[offset + HEIGHT_SCALE_FLOAT] = tile.feather;
    this.instanceData[offset + TINT_FLOAT] = tile.water;
    this.depths[index] = 0;
    this.pageIds[index] = -1;
    this.translucent[index] = tile.water < 0 ? PASS_WATER_SHADOW : PASS_GROUND_SHADOW;
  }

  /** Adds terrain geometry for the depth pass without resolving atlas and painter-order data. */
  private appendDepthInstance(
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
    corners: ArrayLike<number>,
    meshMode: number,
    hole = 0,
  ): void {
    if (this.count === this.depths.length) this.grow();
    const offset = this.count * INSTANCE_FLOATS;
    this.instanceData[offset] = x;
    this.instanceData[offset + 1] = y;
    this.instanceData[offset + 2] = z;
    this.instanceData[offset + 3] = width;
    this.instanceData[offset + 4] = height;
    this.instanceData[offset + 5] = 0;
    this.instanceData[offset + 6] = 0;
    this.instanceData[offset + 7] = 1;
    this.instanceData[offset + 8] = 1;
    this.instanceData[offset + 9] = meshMode;
    this.instanceData[offset + 10] = corners[0] ?? z;
    this.instanceData[offset + 11] = corners[1] ?? z;
    this.instanceData[offset + 12] = corners[2] ?? z;
    this.instanceData[offset + 13] = corners[3] ?? z;
    this.instanceData[offset + 14] = 0;
    this.instanceData[offset + 15] = 1;
    this.instanceData[offset + 16] = 0;
    this.instanceData[offset + 17] = 0;
    this.instanceData[offset + 18] = 0;
    this.instanceData[offset + 19] = 0;
    this.instanceData[offset + 20] = z;
    this.instanceData[offset + 21] = 1;
    this.instanceData[offset + HOLE_FLOAT] = hole;
    this.instanceData[offset + TINT_FLOAT] = 0;
    this.count++;
  }

  /**
   * Ground meshes share one id, water another and the land overlay a third; patrol overlays and
   * placement previews have none; every other instance gets its own.
   */
  private objectIdFor(meshMode: number): number {
    if (meshMode === 1 || meshMode >= 4) return GROUND_OBJECT_ID;
    if (meshMode === 3) return WATER_OBJECT_ID;
    if (meshMode === LAND_OVERLAY_MODE) return LAND_OVERLAY_OBJECT_ID;
    if (meshMode !== 0 || this.ghostMode !== 0) return 0;
    return this.nextObjectId++;
  }

  private grow(): void {
    const nextCapacity = this.depths.length * 2;
    const nextData = new Float32Array(nextCapacity * INSTANCE_FLOATS);
    nextData.set(this.instanceData);
    this.instanceData = nextData;
    const nextDepths = new Int32Array(nextCapacity);
    nextDepths.set(this.depths);
    this.depths = nextDepths;
    const nextPages = new Int16Array(nextCapacity);
    nextPages.set(this.pageIds);
    this.pageIds = nextPages;
    const nextTranslucent = new Uint8Array(nextCapacity);
    nextTranslucent.set(this.translucent);
    this.translucent = nextTranslucent;
    this.quadData = new Float32Array(nextCapacity * QUAD_FLOATS);
    this.order = new Int32Array(nextCapacity);
    this.partition = new Int32Array(nextCapacity);
    this.orderedPages = new Int16Array(nextCapacity);
  }

  private uploadInPainterOrder(): void {
    const gl = this.gl;
    const buffer = this.instanceBuffer;
    if (!gl || !buffer) return;
    sortByDepth(this.depths, this.count, this.order);
    // Ground overlays, opaque sprites, shadows, then translucent surfaces. Rows in each pass
    // keep their back-to-front order.
    const partition = this.partition;
    let next = 0;
    for (const pass of [
      PASS_GROUND_OVERLAY,
      PASS_OPAQUE,
      PASS_GROUND_SHADOW,
      PASS_TRANSLUCENT,
      PASS_WATER_SHADOW,
    ])
      for (let i = 0; i < this.count; i++)
        if (this.translucent[this.order[i]] === pass) partition[next++] = this.order[i];
    let underlay = 0;
    let opaque = 0;
    let shadow = 0;
    let translucent = 0;
    for (let i = 0; i < this.count; i++)
      if (this.translucent[i] === PASS_GROUND_OVERLAY) underlay++;
      else if (this.translucent[i] === PASS_OPAQUE) opaque++;
      else if (this.translucent[i] === PASS_GROUND_SHADOW) shadow++;
      else if (this.translucent[i] === PASS_TRANSLUCENT) translucent++;
    opaque += underlay;
    shadow += opaque;
    translucent += shadow;
    this.partition = this.order;
    this.order = partition;
    for (let i = 0; i < this.count; i++) {
      const source = this.order[i];
      expandQuad(this.instanceData, source * INSTANCE_FLOATS, this.quadData, i * QUAD_FLOATS);
      this.orderedPages[i] = this.pageIds[source];
    }
    const sections = [
      { from: 0, to: underlay },
      { from: underlay, to: opaque },
      { from: opaque, to: shadow },
      { from: shadow, to: translucent },
      { from: translucent, to: this.count },
    ];
    this.runs.length = 0;
    const runStarts: number[] = [];
    for (const { from, to } of sections) {
      runStarts.push(this.runs.length);
      const built = buildTextureRuns(this.orderedPages.subarray(from, to), TEXTURE_SLOTS);
      for (const run of built.runs) this.runs.push({ ...run, start: run.start + from });
      for (let i = from; i < to; i++) {
        const slot = built.slots[i - from];
        const at = i * QUAD_FLOATS + SLOT_FLOAT;
        for (let vertex = 0; vertex < QUAD_VERTICES; vertex++)
          this.quadData[at + vertex * INSTANCE_FLOATS] = slot;
      }
    }
    this.opaqueRun = runStarts[1];
    this.shadowRun = runStarts[2];
    this.translucentRun = runStarts[3];
    this.waterShadowRun = runStarts[4];
    this.ensureQuadCapacity(this.count);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    if (this.depths.length > this.bufferCapacity) {
      gl.bufferData(gl.ARRAY_BUFFER, this.quadData.byteLength, gl.DYNAMIC_DRAW);
      this.bufferCapacity = this.depths.length;
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.quadData, 0, this.count * QUAD_FLOATS);
  }
}

const QUAD_CORNERS = [0, 0, 1, 0, 0, 1, 1, 1];

/** Writes one instance's attributes to each of its quad's four vertices. */
function expandQuad(source: Float32Array, from: number, target: Float32Array, to: number): void {
  for (let vertex = 0; vertex < QUAD_VERTICES; vertex++) {
    const at = to + vertex * INSTANCE_FLOATS;
    for (let j = 0; j < INSTANCE_FLOATS; j++) target[at + j] = source[from + j];
  }
}

function drawAtlas(ctx: CanvasRenderingContext2D): void {
  for (let i = 0; i < ATLAS_COLUMNS * ATLAS_ROWS; i++) {
    const x = (i % ATLAS_COLUMNS) * CELL;
    const y = Math.floor(i / ATLAS_COLUMNS) * CELL;
    ctx.save();
    ctx.translate(x, y);
    if (i <= 8) drawTerrain(ctx, i);
    else if (i === 9 || i === 10) drawPath(ctx, i === 10);
    else if (i >= 11 && i <= 18) drawGuest(ctx, i - 11);
    else if (i >= 19 && i <= 22) drawStaff(ctx, i - 19);
    else if (i === 23) drawTrain(ctx);
    else if (i === 24 || i === 25) drawLitter(ctx, i === 25);
    else if (i === 26) drawRide(ctx);
    else if (i === 27) drawTrack(ctx);
    else if (i === 28) drawPathAddition(ctx, 'bin');
    else if (i === 29) drawPathAddition(ctx, 'bench');
    else if (i === 30) drawPathAddition(ctx, 'lamp');
    else if (i === 31) drawMarker(ctx, 'in');
    else if (i === 32) drawMarker(ctx, 'out');
    else if (i >= 33 && i <= 36) drawRamp(ctx, i - 33);
    else if (i === 37) drawPathAddition(ctx, 'shelter');
    else if (i === QUEUE_TV_FALLBACK) {
      ctx.scale(CELL / 16, CELL / 28);
      drawQueueTvFallback(ctx, 8, 28);
    } else if (i >= 40 && i <= 43) drawPathAddition(ctx, 'bench', i - 40);
    else if (i >= 44 && i <= 47) drawPathAddition(ctx, 'bin', i - 44);
    else if (i >= 48 && i <= 51) drawPathAddition(ctx, 'lamp', i - 48);
    else if (i >= FIRST_TERRAIN_TEXTURE && i < FIRST_TERRAIN_TEXTURE + TERRAIN_MATERIALS.length) {
      ctx.fillStyle = TERRAIN_MATERIALS[i - FIRST_TERRAIN_TEXTURE]!.color;
      ctx.fillRect(0, 0, CELL, CELL);
    }
    ctx.restore();
  }
}

function drawTerrain(ctx: CanvasRenderingContext2D, sprite: number): void {
  const colors = [
    '#56a84f',
    '#62ad55',
    '#d5c184',
    '#c7ad6a',
    '#987044',
    '#a0784b',
    '#8b8c91',
    '#777980',
    '#4388bb',
  ];
  ctx.fillStyle = colors[sprite];
  ctx.beginPath();
  ctx.moveTo(32, 8);
  ctx.lineTo(60, 32);
  ctx.lineTo(32, 56);
  ctx.lineTo(4, 32);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = sprite === 8 ? '#75b8da' : '#3c7139';
  ctx.lineWidth = 2;
  ctx.stroke();
  if (sprite % 2 === 1 && sprite < 8) {
    ctx.fillStyle = 'rgba(255,255,255,0.24)';
    ctx.beginPath();
    ctx.moveTo(32, 8);
    ctx.lineTo(60, 32);
    ctx.lineTo(32, 32);
    ctx.closePath();
    ctx.fill();
  }
}

function drawPath(ctx: CanvasRenderingContext2D, queue: boolean): void {
  ctx.fillStyle = queue ? '#b77d9d' : '#b59a70';
  ctx.fillRect(24, 14, 16, 36);
  ctx.fillRect(14, 24, 36, 16);
  ctx.strokeStyle = '#715b3f';
  ctx.strokeRect(24, 14, 16, 36);
}

function drawGuest(ctx: CanvasRenderingContext2D, variant: number): void {
  const colors = [
    '#e7474d',
    '#edc53b',
    '#3cb66d',
    '#4194d0',
    '#a46bc6',
    '#eee9db',
    '#e58c43',
    '#34b9a3',
  ];
  ctx.fillStyle = '#252a31';
  ctx.beginPath();
  ctx.arc(32, 27, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = colors[variant];
  ctx.fillRect(23, 35, 18, 15);
  ctx.fillStyle = '#f3d7ad';
  ctx.beginPath();
  ctx.arc(32, 25, 6, 0, Math.PI * 2);
  ctx.fill();
}

function drawStaff(ctx: CanvasRenderingContext2D, kind: number): void {
  const coats = ['#4ca95b', '#397cb3', '#855ea8', '#de8840'];
  ctx.fillStyle = coats[kind] ?? coats[0];
  ctx.fillRect(22, 18, 20, 33);
  if (kind === 0) {
    ctx.fillStyle = '#dfd6ad';
    ctx.fillRect(18, 21, 28, 4);
  } else if (kind === 1) {
    ctx.fillStyle = '#d0d8e2';
    ctx.fillRect(28, 29, 10, 7);
  } else if (kind === 2) {
    ctx.fillStyle = '#e7d45d';
    ctx.fillRect(27, 29, 10, 7);
  } else {
    ctx.fillStyle = '#f0d5a5';
    ctx.fillRect(25, 10, 14, 4);
  }
  ctx.fillStyle = '#f6d6ac';
  ctx.beginPath();
  ctx.arc(32, 17, 7, 0, Math.PI * 2);
  ctx.fill();
}

function drawTrain(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#d8483d';
  ctx.fillRect(10, 26, 44, 17);
  ctx.fillStyle = '#f2d987';
  ctx.fillRect(16, 20, 10, 8);
  ctx.fillRect(32, 20, 10, 8);
  ctx.fillStyle = '#34383e';
  ctx.beginPath();
  ctx.arc(20, 46, 5, 0, Math.PI * 2);
  ctx.arc(45, 46, 5, 0, Math.PI * 2);
  ctx.fill();
}

function drawLitter(ctx: CanvasRenderingContext2D, vomit: boolean): void {
  ctx.fillStyle = vomit ? '#91b84b' : '#6b4f2a';
  ctx.beginPath();
  ctx.ellipse(32, 42, vomit ? 4 : 3, 2, 0, 0, Math.PI * 2);
  ctx.fill();
  if (!vomit) {
    ctx.fillStyle = '#b2a47d';
    ctx.fillRect(29, 39, 6, 2);
  }
}

function drawRide(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#6f75bd';
  ctx.fillRect(13, 19, 38, 28);
  ctx.fillStyle = '#c9d7ec';
  ctx.fillRect(18, 24, 28, 4);
  ctx.fillStyle = '#f2bf42';
  ctx.fillRect(25, 31, 14, 12);
}

function drawTrack(ctx: CanvasRenderingContext2D): void {
  ctx.strokeStyle = '#cf5650';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(10, 45);
  ctx.lineTo(22, 23);
  ctx.lineTo(40, 37);
  ctx.lineTo(54, 16);
  ctx.stroke();
  ctx.strokeStyle = '#453e3b';
  ctx.lineWidth = 2;
  for (let i = 14; i < 53; i += 10) {
    ctx.beginPath();
    ctx.moveTo(i, 46);
    ctx.lineTo(i + 4, 50);
    ctx.stroke();
  }
}

function drawPathAddition(
  ctx: CanvasRenderingContext2D,
  kind: 'bin' | 'bench' | 'lamp' | 'shelter',
  view = 0,
): void {
  if (view !== 0) {
    ctx.translate(32, 32);
    ctx.rotate((view * Math.PI) / 2);
    ctx.translate(-32, -32);
  }
  if (kind === 'bin') {
    ctx.fillStyle = '#547d58';
    ctx.fillRect(23, 23, 18, 27);
    ctx.fillStyle = '#bbc3aa';
    ctx.fillRect(21, 22, 22, 5);
    ctx.fillStyle = '#29392d';
    ctx.fillRect(27, 30, 10, 3);
  } else if (kind === 'bench') {
    ctx.fillStyle = '#805535';
    ctx.fillRect(17, 33, 30, 7);
    ctx.fillRect(21, 40, 4, 10);
    ctx.fillRect(39, 40, 4, 10);
    ctx.fillRect(17, 28, 30, 4);
  } else if (kind === 'lamp') {
    ctx.fillStyle = '#424951';
    ctx.fillRect(30, 25, 4, 28);
    ctx.fillStyle = '#e9d784';
    ctx.beginPath();
    ctx.arc(32, 21, 7, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = '#5c6fa1';
    ctx.beginPath();
    ctx.moveTo(12, 30);
    ctx.quadraticCurveTo(32, 8, 52, 30);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#554b44';
    ctx.fillRect(29, 29, 6, 24);
  }
}

function drawMarker(ctx: CanvasRenderingContext2D, kind: 'in' | 'out'): void {
  ctx.fillStyle = kind === 'in' ? '#46ae72' : '#d36355';
  ctx.beginPath();
  ctx.moveTo(32, 8);
  ctx.lineTo(53, 20);
  ctx.lineTo(32, 32);
  ctx.lineTo(11, 20);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#fff4cf';
  ctx.font = 'bold 16px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(kind === 'in' ? 'IN' : 'OUT', 32, 26);
}

function drawRamp(ctx: CanvasRenderingContext2D, direction: number): void {
  ctx.fillStyle = '#b59a70';
  ctx.beginPath();
  const offsets = [
    [-14, 9],
    [14, 9],
    [14, -9],
    [-14, -9],
  ][direction & 3];
  ctx.moveTo(32 - offsets[0], 32 - offsets[1]);
  ctx.lineTo(32 + offsets[0], 32 + offsets[1]);
  ctx.lineTo(48, 32);
  ctx.lineTo(32, 48);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#715b3f';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(32 - offsets[0], 32 - offsets[1]);
  ctx.lineTo(32 + offsets[0], 32 + offsets[1]);
  ctx.stroke();
}

/** Maps a tile to its view-space coordinates for the given quarter-turn count. */
function rotateForDraw(
  x: number,
  y: number,
  width: number,
  height: number,
  rotation: Rotation,
  out: Int32Array,
): void {
  const [rx, ry] = rotateTile(x, y, width, height, rotation);
  out[0] = rx;
  out[1] = ry;
}

function chunkKey(cx: number, cy: number): number {
  return (cy + 4096) * 8192 + (cx + 4096);
}

function inViewport(
  x: number,
  y: number,
  camera: Camera,
  viewportWidth: number,
  viewportHeight: number,
  width: number,
  height: number,
): boolean {
  const halfWidth = viewportWidth / camera.zoom / 2 + width;
  const halfHeight = viewportHeight / camera.zoom / 2 + height;
  return Math.abs(x - camera.x) <= halfWidth && Math.abs(y - camera.y) <= halfHeight;
}

export { rotatedPositionSum };
