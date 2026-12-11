import { stallFloorLevel } from '../sim/rides/stall-front';
import { SceneryItem } from '../sim/map/scenery/definitions';
import { hasPathSupportAt, placedRideScaffolding } from './ride-scaffolding';
import { placedSceneryFoundation, sceneryFoundation } from './scenery-foundation';
import type { FoundationFace, FoundationSource } from './scenery-foundation';
import { rideFootprintTiles } from '../sim/rides/ride-footprint';
import {
  aquariumMapGeometry,
  aquariumWaterPalette,
  aquariumWaterSurfaceHeight,
  shorelineSlopeShade,
  tileAquariumClarity,
  waterVertexShoreDistance,
} from './aquarium-water';
import { renderedScenery } from './barrier-art';
import { HABITAT_HEATMAP_ALPHA, habitatHeatmapColor } from './habitat-heatmap';
import type { HabitatHeatmap } from './habitat-heatmap';
import { rgbHex, type TrackHeatmap } from './track-heatmap';
import { LIFT_RISE_LEVELS } from '../sim/track/pieces/water-transport';
import { pathSurfaceAppearance, terrainEdge, terrainMaterial } from '../sim/map/styles';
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
import { ParkLightBuffer, atmosphereAt, collectParkLights } from './night-lighting';
import { waterSkyLight, type WaterSkyLight } from './water-look';
import { waterBodyCss, waterCanvasLayers } from './water-look-canvas';
import { GroundShadows } from './ground-shadows';
import { paintGroundShadow } from './ground-shadows-canvas';
import { CanvasNightPass } from './night-pass-canvas';
import { ParkEffects } from './park-effects';
import { EffectArt, canvasEffectFrame, paintEffectCell } from './park-effect-art';
import { CanvasTerrainBlend } from './terrain-blend-canvas';
import { TILE_H, TILE_W, Z_PIXELS, project, unrotateTile, viewSize } from './projection';
import {
  GUEST_DETAIL_STRIDE,
  GUEST_INVENTORY_OFFSET,
  SNAPSHOT_STRIDE,
  isDrowningGuestRow,
  isRidingGuestRow,
} from '../worker/snapshot';
import type { Snapshot, SnapshotLayer } from '../worker/snapshot';
import { RideFlag, RideInfo, RIDE_INFO_STRIDE, snapshotMazeLayout } from '../worker/snapshot';
import {
  hasPathAddition,
  PathFlag,
  PATH_DONATION_BOX,
  PATH_INFO_SIGN,
  PATH_QUEUE_TV,
  SALE_LAND,
  SALE_RIGHTS,
} from '../sim/map/tile-map';
import { SCENERY_BY_ID, SceneryCategory } from '../sim/map/scenery';
import { TILE_UNITS, TRACK_Z_STEP, Z_STEP } from '../sim/core/constants';
import { RIDE_CATALOG, RideType } from '../sim/rides/ride-types';
import {
  drawAnchoredSprite,
  drawBoxedSprite,
  drawGhostSprite,
  drawTileFrame,
  drawTileTexture,
  drawTextureTriangle,
} from './canvas-atlas';
import { spritePages } from './sprite-pages';
import { CoasterScene } from './coaster-scene';
import { TrenchIndex } from './trench-index';
import { trenchPaintTriangles } from './trench-paint';
import { RideCellScene, isSlicedRide } from './ride-scene';
import type { RideCellDraw } from './ride-scene';
import { rideColourRgb } from '../sim/rides/ride-colours';
import { packedSceneryColourRgb } from '../sim/map/scenery-colours';
import type { CanvasAtlas } from './canvas-atlas';
import type { PathSurface } from './world-art';
import {
  WATER_BANK,
  flowerBedSpriteName,
  pathElementSprite,
  lowestPathBases,
  pathElementSurface,
  pathSupports,
  queueRailSprites,
  pathAdditionSpriteName,
  parkEntranceSpriteKey,
  drawQueueTvFallback,
  litterSpriteName,
  placedSceneryKey,
  sceneryDepthTile,
  sceneryDrawZ,
  scenerySpriteSlope,
  scenerySpriteFrame,
  wallSpriteName,
  rideSpriteFrame,
  rideSpriteKey,
  facilitySpriteKey,
  LITTER_SPRITE_SIZE,
  RIDE_HUT_SPRITE_BOUNDS,
  rideHutPlacement,
  rideHutSpriteKey,
  rideStationTiles,
  waterFrameIndex,
  terrainTileAppearance,
  terrainTileCliffSprite,
  terrainSurfaceSpriteName,
} from './world-art';
import { DepthSurface } from './depth-surface';
import { PARK_FENCE, landOverlayTiles, parkBoundaryEdges } from './park-boundary';
import { terrainTriangles } from './oracle-terrain';
import { GROUND_OBJECT_ID, LAND_OVERLAY_OBJECT_ID, WATER_OBJECT_ID } from './object-kinds';
import type { ObjectIdCapture } from './webgl2-renderer';
import type { TerrainSurface } from './world-art';
import { buildObjectPickTargets, pickTopmostObject } from '../input/object-picking';
import type { ObjectPickTarget } from '../input/object-picking';
import { staffSpriteName } from './webgl2-renderer';
import { anchorKey } from './depth-key';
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
import { FLOWER_BED } from '../sim/staff/grounds';
import { FLOWER_BED_BOX, GUEST_BOX, STAFF_BOX } from './sprite-layout';
import {
  PATH_SURFACE_Z,
  pathAdditionBox,
  pathAdditionPlacements,
  pathAdditionGroundZ,
  pathAdditionView,
  flowerBedGroundZ,
  sceneryBox,
  sceneryGroundZ,
} from './ground-anchor';
import {
  cliffFaceShade,
  clipTerrainTileTrianglesBelowHeight,
  terrainContourViewEdges,
  terrainEdgeFace,
  terrainEdgeFacesViewer,
  terrainNeighborEdgeHeights,
  terrainLightFactor,
  terrainMowFactor,
  terrainTileCorners,
  waterShoreViewEdges,
} from './terrain-geometry';
import { cpuContext2d } from './cpu-canvas';

/** Cached 8-frame world-space seamless underwater caustic ribbon tiles for Canvas2D Aquariums. */
const CAUSTIC_PATTERN_SIZE = 160;
const CAUSTIC_FRAMES = 8;
const causticCanvases: (HTMLCanvasElement | null)[] = Array.from(
  { length: CAUSTIC_FRAMES },
  () => null,
);

function aquariumCausticPattern(
  ctx: CanvasRenderingContext2D,
  frame: number,
): CanvasPattern | null {
  if (typeof ctx.createPattern !== 'function') return null;
  const f = ((frame % CAUSTIC_FRAMES) + CAUSTIC_FRAMES) % CAUSTIC_FRAMES;
  let tile = causticCanvases[f];
  if (!tile && typeof document !== 'undefined') {
    tile = document.createElement('canvas');
    tile.width = CAUSTIC_PATTERN_SIZE;
    tile.height = CAUSTIC_PATTERN_SIZE;
    const g = cpuContext2d(tile);
    if (g && typeof g.createImageData === 'function') {
      const img = g.createImageData(CAUSTIC_PATTERN_SIZE, CAUSTIC_PATTERN_SIZE);
      const data = img.data;
      const t = (f * Math.PI * 2) / CAUSTIC_FRAMES;
      const tau = Math.PI * 2;
      for (let py = 0; py < CAUSTIC_PATTERN_SIZE; py++) {
        const v = (py / CAUSTIC_PATTERN_SIZE) * tau;
        for (let px = 0; px < CAUSTIC_PATTERN_SIZE; px++) {
          const u = (px / CAUSTIC_PATTERN_SIZE) * tau;
          // Periodic tileable domain-warped caustic web (matching WebGL2 causticWeb ribbons)
          const wx = Math.sin(v * 2 + t + Math.cos(u * 2 - t) * 0.65) * 0.68;
          const wy = Math.cos(u * 2 - t + Math.sin(v * 2 + t) * 0.65) * 0.68;
          const rx = u * 2 + wx;
          const ry = v * 3 + wy;
          const w1 = 1 - Math.abs(Math.sin(rx + ry * 0.65 - t));
          const w2 = 1 - Math.abs(Math.sin(rx * 0.6 - ry + t));
          const web = Math.min(1, Math.max(w1 ** 4.2, w2 ** 4.2) * 0.78 + (w1 * w2) ** 2.4 * 0.58);
          const idx = (py * CAUSTIC_PATTERN_SIZE + px) * 4;
          data[idx] = 152;
          data[idx + 1] = 212;
          data[idx + 2] = 222;
          data[idx + 3] = Math.round(web * 255);
        }
      }
      g.putImageData(img, 0, 0);
    }
    causticCanvases[f] = tile;
  }
  return tile ? ctx.createPattern(tile, 'repeat') : null;
}

function smooth(edge0: number, edge1: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Linear gradient (or flat colour) of the water body across one view triangle of a tile. */
function waterTriangleFill(
  ctx: CanvasRenderingContext2D,
  light: WaterSkyLight,
  px: readonly number[],
  py: readonly number[],
  mixes: readonly number[],
  i0: number,
  i1: number,
  i2: number,
): string | CanvasGradient {
  const f0 = mixes[i0]!;
  const f1 = mixes[i1]!;
  const f2 = mixes[i2]!;
  const lo = Math.min(f0, f1, f2);
  const hi = Math.max(f0, f1, f2);
  if (hi - lo < 0.01) return waterBodyCss((lo + hi) / 2, light);
  const d1x = px[i1]! - px[i0]!;
  const d1y = py[i1]! - py[i0]!;
  const d2x = px[i2]! - px[i0]!;
  const d2y = py[i2]! - py[i0]!;
  const det = d1x * d2y - d1y * d2x;
  const gx = ((f1 - f0) * d2y - (f2 - f0) * d1y) / det;
  const gy = (d1x * (f2 - f0) - d2x * (f1 - f0)) / det;
  const g2 = gx * gx + gy * gy;
  const grad = ctx.createLinearGradient(
    px[i0]! + (gx * (lo - f0)) / g2,
    py[i0]! + (gy * (lo - f0)) / g2,
    px[i0]! + (gx * (hi - f0)) / g2,
    py[i0]! + (gy * (hi - f0)) / g2,
  );
  grad.addColorStop(0, waterBodyCss(lo, light));
  grad.addColorStop(0.5, waterBodyCss((lo + hi) / 2, light));
  grad.addColorStop(1, waterBodyCss(hi, light));
  return grad;
}

/** Colour of terrain under water, seen as the damp bank above the lowered water surface. */
const LAKE_BED_COLOR = '#9c8a66';

/**
 * Applies the same rich warm-sun / cool-shadow terrain and cliff lighting as WebGL2
 * onto the currently traced path: crisp sunlit slope lift above 1, deep forest-shadow multiply below 1.
 */
function applyTerrainShade(ctx: CanvasRenderingContext2D, shade: number): void {
  if (shade > 1.001) {
    const lift = shade - 1;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = `rgba(124, 128, 86, ${Math.min(0.54, lift * 0.92)})`;
    ctx.fill();
    ctx.restore();
  } else if (shade < 0.999) {
    const dim = 1 - shade;
    const r = Math.max(0, Math.round(255 * (1 - dim * 1.1)));
    const g = Math.max(0, Math.round(255 * (1 - dim * 1.04)));
    const b = Math.max(0, Math.round(255 * (1 - dim * 0.94)));
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
    ctx.fill();
    ctx.restore();
  }
}
const GUEST_TINTS = [
  '#e63946',
  '#f1c40f',
  '#2ecc71',
  '#3498db',
  '#9b59b6',
  '#ecf0f1',
  '#e67e22',
  '#1abc9c',
];
/** Largest coaster sprite half-extent in pixels, for viewport culling. */
/** Levels added to the height of track drawn through the terrain, so it wins every depth test. */
const XRAY_HEIGHT_BOOST = 200;
const XRAY_ALPHA = 0.55;
const COASTER_CULL_RADIUS = 160;
const SEAM = 0.5;
/**
 * Slack, in world-screen pixels, around a tile's own ground drawing (terrain, cliff faces, water,
 * foam strokes and seams) when deciding whether any of it can land on the canvas.
 */
const GROUND_DRAW_MARGIN = 16;
/** Ground-layer key offset of a raised tile repainted over the cliff faces behind it. */
const PATH_DX = [1, 0, -1, 0];
const PATH_DY = [0, 1, 0, -1];
const TREE_COLORS = ['#397b35', '#285f48', '#bf6c98'];
const SHRUB_COLOR = '#397b35';
const FLOWER_COLORS = ['#f4c542', '#e85b86', '#f2eeee'];

/** Flat-colour tiles + dots. Placeholder art only; exists to exercise the data path. */

export class Canvas2DRenderer implements Renderer {
  readonly backend = 'Canvas2D';
  private ctx: CanvasRenderingContext2D | null = null;
  private map: MapData | null = null;
  private cw = 1;
  private ch = 1;
  private dpr = 1;
  private readonly nightPass = new CanvasNightPass();
  private readonly parkEffects = new ParkEffects();
  private readonly poppedBalloons = new Set<number>();
  private lastBalloonEpoch = 0;
  private lastBalloonTick = -1;
  private readonly groundShadows = new GroundShadows();
  private readonly terrainBlend = new CanvasTerrainBlend();
  private readonly reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  private readonly lampLights = new ParkLightBuffer();
  private readonly tmp = new Float64Array(2);
  private readonly cliffPoints = Array.from({ length: 4 }, () => new Float64Array(2));
  private readonly pathLow = new Float64Array(2);
  private readonly pathHigh = new Float64Array(2);
  private readonly tile = new Int32Array(2);
  private pathOffsets = new Int32Array(0);
  private pathIndices = new Int32Array(0);
  private sceneryOffsets = new Int32Array(0);
  private sceneryIndices = new Int32Array(0);
  private visibleCount = 0;
  private ghosts: readonly PathPieceGhost[] = [];
  private ghostsByTile: Map<number, PathPieceGhost[]> | null = null;
  private spriteGhosts: readonly SpriteGhost[] = [];
  private spriteGhostsByTile: Map<number, SpriteGhost[]> | null = null;
  private atlas: CanvasAtlas | null = null;
  private readonly coasterScene = new CoasterScene();
  private readonly trenches = new TrenchIndex();
  private readonly rideCells = new RideCellScene();
  private tick = 0;
  private waterLight: WaterSkyLight = waterSkyLight({
    sky: [0, 0, 0],
    tint: [255, 255, 255],
    light: 0,
  });
  private waterSeconds = 0;
  /** Tile-local water body fills keyed by quantised corner depth mixes, for `waterLight`. */
  private waterFills = new Map<
    number,
    readonly [string | CanvasGradient, string | CanvasGradient | null]
  >();
  private waterFillsLight: WaterSkyLight | null = null;

  /**
   * Upper and lower view-triangle fills of a fully flooded tile centred on the origin. Each
   * triangle is linear in its corner mixes, so a linear gradient matches it exactly.
   */
  private waterTileFill(
    ctx: CanvasRenderingContext2D,
    key: number,
  ): readonly [string | CanvasGradient, string | CanvasGradient | null] {
    if (this.waterFillsLight !== this.waterLight) {
      this.waterFills.clear();
      this.waterFillsLight = this.waterLight;
    }
    const cached = this.waterFills.get(key);
    if (cached) return cached;
    const mixes = [(key >> 18) & 63, (key >> 12) & 63, (key >> 6) & 63, key & 63].map(
      (m) => m / 32,
    );
    const px = [0, TILE_W / 2, 0, -TILE_W / 2];
    const py = [-TILE_H / 2, 0, TILE_H / 2, 0];
    const upper = waterTriangleFill(ctx, this.waterLight, px, py, mixes, 0, 1, 3);
    const lower =
      mixes[2] !== mixes[0] || mixes[1] !== mixes[3]
        ? waterTriangleFill(ctx, this.waterLight, px, py, mixes, 1, 2, 3)
        : null;
    const fill = [upper, lower] as const;
    this.waterFills.set(key, fill);
    return fill;
  }
  private patrolStaffId: number | null = null;
  private patrolPreview: readonly [number, number] | null = null;
  private patrolPreviewRemove = false;
  private drawOrder: {
    depth: number;
    order: number;
    draw: () => void;
    ground: boolean;
    translucent: boolean;
  }[] = [];
  private surface: DepthSurface | null = null;
  private recordIds = false;
  private landOverlay = false;
  private habitatHeatmap: HabitatHeatmap | null = null;
  private trackHeatmap: TrackHeatmap | null = null;
  private readonly heatmapA = new Float64Array(2);
  private readonly heatmapB = new Float64Array(2);
  private undergroundView = false;
  private viewVisibility: ViewVisibility = defaultViewVisibility();
  private activeVisibility: ViewVisibility = defaultViewVisibility();
  private activeCutHeight: number | null = null;
  private landOverlayMap: MapData | null = null;
  private landOverlayCodes = new Int16Array(0);
  /** Bumped with every new map, keying the composite's cached ground heights. */
  private groundRevision = 0;
  private nextDrawOrder = 0;
  private pickCacheKey = '';
  private pickCacheSnapshot: Snapshot | null = null;
  private pickTargets: ObjectPickTarget[] = [];
  private readonly viewportRenderers = new Map<
    string,
    { canvas: HTMLCanvasElement; renderer: Canvas2DRenderer; map: MapData | null }
  >();
  private tileCaptureRenderer: {
    canvas: HTMLCanvasElement;
    renderer: Canvas2DRenderer;
    map: MapData | null;
  } | null = null;

  get visibleSpriteCount(): number {
    return this.visibleCount;
  }

  objectTargets(
    snapshot: Snapshot | null,
    camera: Camera,
    viewport: { width: number; height: number },
  ): readonly ObjectPickTarget[] {
    if (!this.map || !this.atlas) return [];
    const vis = camera.viewVisibility ?? this.viewVisibility;
    const effectiveCamera = camera.viewVisibility ? camera : { ...camera, viewVisibility: vis };
    const key = `${snapshot?.revision ?? -1}:${camera.x}:${camera.y}:${camera.zoom}:${camera.rotation}:${viewport.width}:${viewport.height}:${this.atlas.version}:${viewVisibilitySignature(vis)}`;
    if (key !== this.pickCacheKey || snapshot !== this.pickCacheSnapshot) {
      this.pickTargets = buildObjectPickTargets(
        snapshot,
        this.map,
        effectiveCamera,
        viewport,
        this.atlas,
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

  attach(canvas: HTMLCanvasElement): void {
    // Sprites are depth-composited in memory each frame, so keep the canvas readable cheaply.
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
    if (!ctx) throw new Error('2D canvas unavailable');
    this.ctx = ctx;
    const surface = new DepthSurface(ctx, spritePages);
    this.surface = surface.available ? surface : null;
    this.atlas = spritePages;
    spritePages.start();
  }

  resize(width: number, height: number, dpr: number): void {
    this.dpr = dpr;
    this.cw = width * dpr;
    this.ch = height * dpr;
    const c = this.ctx?.canvas;
    if (c) {
      c.width = this.cw;
      c.height = this.ch;
    }
  }

  setMap(map: MapData): void {
    this.map = map;
    this.groundRevision++;
    this.pickCacheKey = '';
    this.pickCacheSnapshot = null;
    this.ghostsByTile = null;
    const paths = map.pathElements;
    const count = Math.min(map.pathCount ?? 0, paths?.length ? paths.length / 6 : 0);
    this.pathOffsets = new Int32Array(map.width * map.height + 1);
    this.pathIndices = new Int32Array(count);
    if (paths && count > 0) {
      for (let i = 0; i < count; i++) {
        const tile = paths[i * 6 + 1] * map.width + paths[i * 6];
        if (tile >= 0 && tile < map.width * map.height) this.pathOffsets[tile + 1]++;
      }
      for (let tile = 1; tile < this.pathOffsets.length; tile++)
        this.pathOffsets[tile] += this.pathOffsets[tile - 1];
      const cursor = this.pathOffsets.slice(0, -1);
      for (let i = 0; i < count; i++) {
        const tile = paths[i * 6 + 1] * map.width + paths[i * 6];
        if (tile >= 0 && tile < map.width * map.height) this.pathIndices[cursor[tile]++] = i;
      }
    }

    const scenery = map.sceneryElements;
    const sceneryCount = Math.min(map.sceneryCount ?? 0, scenery?.length ? scenery.length / 5 : 0);
    this.sceneryOffsets = new Int32Array(map.width * map.height + 1);
    this.sceneryIndices = new Int32Array(sceneryCount);
    if (scenery && sceneryCount > 0) {
      for (let i = 0; i < sceneryCount; i++) {
        const tile = scenery[i * 5 + 1] * map.width + scenery[i * 5];
        if (tile >= 0 && tile < map.width * map.height) this.sceneryOffsets[tile + 1]++;
      }
      for (let tile = 1; tile < this.sceneryOffsets.length; tile++)
        this.sceneryOffsets[tile] += this.sceneryOffsets[tile - 1];
      const cursor = this.sceneryOffsets.slice(0, -1);
      for (let i = 0; i < sceneryCount; i++) {
        const tile = scenery[i * 5 + 1] * map.width + scenery[i * 5];
        if (tile >= 0 && tile < map.width * map.height) this.sceneryIndices[cursor[tile]++] = i;
      }
    }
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
    this.ghostsByTile = null;
  }

  setSpriteGhosts(ghosts: readonly SpriteGhost[]): void {
    this.spriteGhosts = ghosts;
    this.spriteGhostsByTile = null;
  }

  draw(snapshot: Snapshot | null, cam: Camera): void {
    spritePages.worldDraw(() => this.drawWorld(snapshot, cam));
  }

  private drawWorld(snapshot: Snapshot | null, cam: Camera): void {
    const real = this.ctx;
    const map = this.map;
    if (!real) return;
    spritePages.start();
    const ctx = this.surface?.context ?? real;
    this.activeVisibility = cam.viewVisibility ?? this.viewVisibility;
    this.activeCutHeight = cutAwayLimit(this.activeVisibility);
    this.resolveHeldSlots(snapshot);
    this.visibleCount = 0;
    this.tick = snapshot?.tick ?? 0;
    this.drawOrder = [];
    this.nextDrawOrder = 0;
    const atmosphere = atmosphereAt(
      snapshot?.tick ?? 0,
      snapshot?.weather.kind ?? 0,
      !this.recordIds && Boolean(cam.dayNight),
      this.reducedMotion?.matches ?? false,
      this.recordIds ? undefined : cam.frozenHour,
    );
    ctx.fillStyle = `rgb(${atmosphere.sky.join(',')})`;
    ctx.fillRect(0, 0, this.cw, this.ch);
    if (!map) return;
    const waterLight = waterSkyLight(atmosphere);
    if (
      waterLight.sky.some((c, i) => c !== this.waterLight.sky[i]) ||
      waterLight.sun.some((c, i) => c !== this.waterLight.sun[i])
    )
      this.waterLight = waterLight;
    this.waterSeconds = this.reducedMotion?.matches ? 0 : (performance.now() / 1000) % 3600;

    const z = cam.zoom;
    const scale = z * this.dpr;
    const transform = { scale, x: this.cw / 2 - cam.x * scale, y: this.ch / 2 - cam.y * scale };
    ctx.setTransform(scale, 0, 0, scale, transform.x, transform.y);
    if (snapshot) this.rideCells.build(snapshot, map, cam.rotation);
    else this.rideCells.reset();
    if (snapshot) this.trenches.update(snapshot, map);
    else this.trenches.clear();
    this.drawTiles(ctx, map, cam, snapshot);
    this.drawParkFence(ctx, map, cam);
    if (snapshot) {
      this.drawParkGate(ctx, snapshot, map, cam);
      this.drawRideMarkers(ctx, snapshot, map, cam);
      const coasterSprites = this.drawCoasters(ctx, snapshot, map, cam);
      if (snapshot.tracks && !coasterSprites)
        this.drawLayer(ctx, snapshot.tracks, map, cam, 5, '#cf5650');
      this.drawLayer(
        ctx,
        snapshot.vehicles,
        map,
        cam,
        4,
        '#c0392b',
        coasterSprites ? (word) => this.coasterScene.drawsRide(word >>> 16) : undefined,
      );
      this.drawLitter(ctx, snapshot.litter, map, cam);
      if (this.atlas) this.drawStaff(ctx, snapshot.staff, map, cam, snapshot.tick);
      else
        this.drawLayer(ctx, snapshot.staff, map, cam, 3, [
          '#4ca95b',
          '#397cb3',
          '#855ea8',
          '#de8840',
        ]);
      this.drawRides(ctx, snapshot, map, cam);
      this.appendAnimals(ctx, snapshot, map, cam);
      this.drawGuests(ctx, snapshot, map, cam);
      if (!this.recordIds) {
        const epoch = snapshot.visualEpoch ?? 0;
        if (epoch !== this.lastBalloonEpoch || snapshot.tick < this.lastBalloonTick) {
          this.poppedBalloons.clear();
        }
        this.lastBalloonEpoch = epoch;
        this.lastBalloonTick = snapshot.tick;
        if (snapshot.releasedBalloons?.count)
          this.drawReleasedBalloons(ctx, snapshot.releasedBalloons, snapshot.tick, map, cam);
      }
    }
    this.drawOrder.sort(
      (a, b) =>
        Number(a.translucent) - Number(b.translucent) || a.depth - b.depth || a.order - b.order,
    );
    for (const item of this.drawOrder) if (item.ground) item.draw();
    const surface = this.surface;
    if (surface)
      surface.compose(
        real.canvas.width,
        real.canvas.height,
        transform,
        `${this.groundRevision}:${cam.x}:${cam.y}:${cam.zoom}:${cam.rotation}:${this.dpr}:${this.landOverlay}:${this.trenches.signature}:${this.activeCutHeight ?? -1}`,
        () =>
          terrainTriangles(
            map,
            cam,
            this.cw / this.dpr,
            this.ch / this.dpr,
            this.dpr,
            this.landOverlay,
            this.trenches.tiles,
            this.activeCutHeight,
          ),
        this.recordIds,
        () =>
          trenchPaintTriangles(
            this.trenches.tiles,
            map,
            cam,
            this.cw / this.dpr,
            this.ch / this.dpr,
            this.dpr,
          ),
      );
    for (const item of this.drawOrder) if (!item.ground) item.draw();
    if (surface && !this.recordIds) this.drawAquariumVolumes(surface, map, snapshot, cam);
    if (surface && !this.recordIds)
      this.parkEffects.draw(
        snapshot,
        map,
        cam,
        this.cw / this.dpr,
        this.ch / this.dpr,
        this.reducedMotion?.matches ?? false,
        performance.now(),
        (art, _x, _y, z, sx, sy, w, h, alpha, flat) =>
          surface.effectSprite(
            canvasEffectFrame(art),
            sx,
            sy,
            w,
            h,
            z / Z_STEP,
            flat ? 0 : h / Z_PIXELS,
            alpha,
          ),
        atmosphere.light,
        this.activeCutHeight,
        this.activeVisibility.seeThroughScenery,
      );
    surface?.finish(
      snapshot && !this.recordIds && !this.habitatHeatmap
        ? (image, heights) => {
            this.groundShadows.draw(
              snapshot,
              map,
              cam.viewVisibility ? cam : { ...cam, viewVisibility: this.activeVisibility },
              this.cw / this.dpr,
              this.ch / this.dpr,
              atmosphere.light,
              this.coasterScene,
              (tile) => paintGroundShadow(tile, image, heights, transform),
              this.heldGuestSlot,
              this.trenches.tiles,
            );
          }
        : undefined,
    );
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (!this.recordIds && this.trackHeatmap && this.trackHeatmap.segments.length > 0) {
      this.drawTrackHeatmapRibbon(real, map, cam, this.trackHeatmap);
    }
    if (snapshot && !this.recordIds) {
      const lightCount =
        cam.lampLights && atmosphere.light > 0
          ? collectParkLights(
              snapshot,
              map,
              cam,
              this.cw / this.dpr,
              this.ch / this.dpr,
              this.lampLights,
            )
          : 0;
      this.nightPass.draw(real, atmosphere, this.lampLights, lightCount, cam.zoom, this.dpr);
    }
  }

  drawViewports(
    snapshot: Snapshot | null,
    viewports: readonly RenderViewport[],
    refreshIds: readonly string[],
  ): void {
    if (!this.ctx) return;
    const active = new Set(viewports.map((viewport) => viewport.id));
    for (const [id, target] of this.viewportRenderers) {
      if (active.has(id)) continue;
      target.renderer.dispose();
      this.viewportRenderers.delete(id);
    }
    for (const viewport of viewports) {
      const width = Math.max(1, Math.round(viewport.rect.width));
      const height = Math.max(1, Math.round(viewport.rect.height));
      let target = this.viewportRenderers.get(viewport.id);
      if (!target) {
        const canvas = document.createElement('canvas');
        const renderer = new Canvas2DRenderer();
        renderer.attach(canvas);
        target = { canvas, renderer, map: null };
        this.viewportRenderers.set(viewport.id, target);
      }
      if (this.map && target.map !== this.map) {
        target.renderer.setMap(this.map);
        target.map = this.map;
      }
      target.renderer.setLandOverlay(this.landOverlay);
      target.renderer.setHabitatHeatmap(this.habitatHeatmap);
      target.renderer.setTrackHeatmap(this.trackHeatmap);
      target.renderer.setUndergroundView(this.undergroundView);
      target.renderer.setViewVisibility(this.viewVisibility);
      let redraw = refreshIds.includes(viewport.id);
      if (target.canvas.width !== width || target.canvas.height !== height) {
        target.renderer.resize(width, height, 1);
        redraw = true;
      }
      if (redraw) {
        target.renderer.setGhosts(this.ghosts);
        target.renderer.setSpriteGhosts(this.spriteGhosts);
        target.renderer.setPatrolStaff(this.patrolStaffId);
        target.renderer.setPatrolPreview(this.patrolPreview, this.patrolPreviewRemove);
        target.renderer.setHeldPerson(this.heldPerson?.person ?? null, this.heldPerson?.id);
        target.renderer.draw(snapshot, viewport.camera);
      }
      const output = viewport.output;
      const resized = output.width !== width || output.height !== height;
      if (resized) {
        output.width = width;
        output.height = height;
      }
      if (redraw || resized) output.getContext('2d')?.drawImage(target.canvas, 0, 0);
    }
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
    if (!this.map) return false;
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    if (!this.tileCaptureRenderer) {
      const canvas = document.createElement('canvas');
      const renderer = new Canvas2DRenderer();
      renderer.attach(canvas);
      this.tileCaptureRenderer = { canvas, renderer, map: null };
    }
    const tileTarget = this.tileCaptureRenderer;
    if (tileTarget.map !== this.map) {
      tileTarget.renderer.setMap(this.map);
      tileTarget.map = this.map;
    }
    tileTarget.renderer.setLandOverlay(this.landOverlay);
    tileTarget.renderer.setHabitatHeatmap(this.habitatHeatmap);
    tileTarget.renderer.setUndergroundView(this.undergroundView);
    tileTarget.renderer.setViewVisibility(camera.viewVisibility ?? this.viewVisibility);
    tileTarget.renderer.setGhosts([]);
    tileTarget.renderer.setSpriteGhosts([]);
    tileTarget.renderer.setPatrolStaff(null);
    tileTarget.renderer.setPatrolPreview(null, false);
    tileTarget.renderer.setHeldPerson(null);
    if (tileTarget.canvas.width !== w || tileTarget.canvas.height !== h) {
      tileTarget.renderer.resize(w, h, 1);
    }
    tileTarget.renderer.draw(snapshot, camera);
    target.drawImage(tileTarget.canvas, destX, destY);
    return true;
  }

  /**
   * Draws one frame and returns its object-ID image: the id of the object seen at every backing
   * pixel, in the same format as the WebGL2 renderer's capture (see object-kinds.ts).
   */
  captureObjectIds(snapshot: Snapshot | null, cam: Camera): ObjectIdCapture {
    if (!this.surface || !this.map) throw new Error('Canvas2D renderer cannot capture object ids');
    this.recordIds = true;
    try {
      this.draw(snapshot, cam);
    } finally {
      this.recordIds = false;
    }
    const { ids, sprites, kinds } = this.surface.capture();
    kinds.set(GROUND_OBJECT_ID, 'ground');
    kinds.set(WATER_OBJECT_ID, 'water');
    kinds.set(LAND_OVERLAY_OBJECT_ID, 'land-overlay');
    const pages = [...new Set(sprites.map((sprite) => sprite.page))].sort((a, b) => a - b);
    const { width, height } = this.ctx!.canvas;
    return { width, height, ids, sprites, kinds, pages };
  }

  private enqueue(
    map: MapData,
    cam: Camera,
    x: number,
    y: number,
    z: number,
    draw: () => void,
    translucent = false,
  ): void {
    this.queueAtDepth(anchorKey(map, cam.rotation, x, y, z), draw, false, translucent);
  }

  private queueAtDepth(depth: number, draw: () => void, ground = false, translucent = false): void {
    this.drawOrder.push({
      depth,
      order: this.nextDrawOrder++,
      draw,
      ground,
      translucent,
    });
  }

  private withAlpha(ctx: CanvasRenderingContext2D, alpha: number, draw: () => void): void {
    if (alpha >= 1) {
      draw();
      return;
    }
    ctx.save();
    ctx.globalAlpha *= alpha;
    try {
      draw();
    } finally {
      ctx.restore();
    }
  }

  /**
   * Projects a sprite's ground pivot into `out` and makes its height the anchor height of the
   * next sprite composited (docs.md, "Occlusion model").
   */
  private anchor(
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
    rotation: Camera['rotation'],
    out: Float64Array | number[],
  ): void {
    project(x, y, z, width, height, rotation, out as Float64Array);
    if (this.surface) this.surface.anchorHeight = z / Z_STEP;
  }

  /**
   * Composites translucent Aquarium Tank water surfaces and vertical blue-tinted Aquarium Glass
   * water-column panels using per-pixel depth testing after opaque swimming marine animals.
   */
  private drawAquariumVolumes(
    surface: DepthSurface,
    map: MapData,
    snapshot: Snapshot | null,
    cam: Camera,
  ): void {
    const geo = aquariumMapGeometry(map);
    if (!geo.hasTanks) return;
    const cutHeight = this.activeCutHeight;
    const t = this.tmp;
    const pt = (wx: number, wy: number, h: number) => {
      project(wx * TILE_UNITS, wy * TILE_UNITS, h * Z_STEP, map.width, map.height, cam.rotation, t);
      return { x: t[0]!, y: t[1]!, height: h };
    };
    const water = map.waterLevel;
    // 1. Translucent Aquarium Tank top water surfaces (depth-tested against submerged/breaching animals)
    if (water) {
      const total = map.width * map.height;
      for (let tile = 0; tile < total; tile++) {
        if (geo.tankTiles[tile] !== 1) continue;
        const level = water[tile]!;
        if (level <= map.heights[tile]!) continue;
        if (isBaseAboveCutAway(level, cutHeight)) continue;
        const x = tile % map.width;
        const y = (tile / map.width) | 0;
        const surfaceH = aquariumWaterSurfaceHeight(level);
        project(
          (x + 0.5) * TILE_UNITS,
          (y + 0.5) * TILE_UNITS,
          surfaceH * Z_STEP,
          map.width,
          map.height,
          cam.rotation,
          t,
        );
        if (!this.isVisible(t[0]!, t[1]!, cam, TILE_W)) continue;
        const palette = aquariumWaterPalette(tileAquariumClarity(snapshot, tile));
        surface.solidQuad(
          [
            pt(x, y, surfaceH),
            pt(x + 1, y, surfaceH),
            pt(x + 1, y + 1, surfaceH),
            pt(x, y + 1, surfaceH),
          ],
          palette.topRgb,
          palette.topAlpha,
        );
      }
    }
    // 2. Vertical translucent Aquarium Glass & water-column panels sorted back-to-front
    const INSET = 0.04;
    const sortedWalls = geo.glassWalls
      .map((wall) => {
        const ax = wall.edge === 0 ? wall.x + 1 - INSET : wall.edge === 2 ? wall.x + INSET : wall.x;
        const ay = wall.edge === 1 ? wall.y + 1 - INSET : wall.edge === 3 ? wall.y + INSET : wall.y;
        const bx = wall.edge === 0 || wall.edge === 2 ? ax : wall.x + 1;
        const by = wall.edge === 1 || wall.edge === 3 ? ay : wall.y + 1;
        const midX = (ax + bx) * 0.5 * TILE_UNITS;
        const midY = (ay + by) * 0.5 * TILE_UNITS;
        return {
          wall,
          ax,
          ay,
          bx,
          by,
          depth: anchorKey(map, cam.rotation, midX, midY, wall.base * Z_STEP),
        };
      })
      .sort((a, b) => a.depth - b.depth);

    for (const { wall, ax, ay, bx, by } of sortedWalls) {
      if (isBaseAboveCutAway(wall.base, cutHeight)) continue;
      project(
        (ax + bx) * 0.5 * TILE_UNITS,
        (ay + by) * 0.5 * TILE_UNITS,
        (wall.base + wall.clear) * 0.5 * Z_STEP,
        map.width,
        map.height,
        cam.rotation,
        t,
      );
      if (!this.isVisible(t[0]!, t[1]!, cam, TILE_W * 2)) continue;
      const clarity = tileAquariumClarity(snapshot, wall.waterTile);
      const palette = aquariumWaterPalette(clarity);
      const glassScale = this.activeVisibility.seeThroughScenery ? SEE_THROUGH_ALPHA : 1;
      const waterTop =
        wall.waterLevel > wall.base
          ? Math.min(wall.clear, aquariumWaterSurfaceHeight(wall.waterLevel))
          : wall.base;
      if (waterTop > wall.base + 0.05) {
        // 5-band vertical water-depth gradient behind acrylic glass so marine life pops smoothly
        const span = waterTop - wall.base;
        const mixRgb = (a: number, b: number, f: number) => {
          const r = Math.round(((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * f);
          const g = Math.round(((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * f);
          const bl = Math.round((a & 255) + ((b & 255) - (a & 255)) * f);
          return ((r & 255) << 16) | ((g & 255) << 8) | (bl & 255);
        };
        const bands = 5;
        for (let b = 0; b < bands; b++) {
          const f0 = b / bands;
          const f1 = (b + 1) / bands;
          const fMid = (f0 + f1) * 0.5;
          const hHi = waterTop - span * f0;
          const hLo = waterTop - span * f1;
          const col =
            fMid < 0.5
              ? mixRgb(palette.columnTopRgb, palette.columnRgb, fMid * 2)
              : mixRgb(palette.columnRgb, palette.columnBottomRgb, (fMid - 0.5) * 2);
          const bandAlpha = Math.min(0.84, palette.columnAlpha * (0.88 + fMid * 0.28)) * glassScale;
          surface.solidQuad(
            [pt(ax, ay, hHi), pt(bx, by, hHi), pt(bx, by, hLo), pt(ax, ay, hLo)],
            col,
            bandAlpha,
          );
        }
        // Subtle animated underwater caustic refraction ribbon in upper water column
        if (palette.causticAlpha > 0.02) {
          const anim = (this.reducedMotion?.matches ? 0 : this.tick) * 0.04;
          const sway = 0.5 + 0.5 * Math.sin(anim + (wall.x + wall.y) * 1.35);
          const u0 = 0.1 + sway * 0.24;
          const u1 = Math.min(0.95, u0 + 0.22);
          const cx0 = ax + (bx - ax) * u0;
          const cy0 = ay + (by - ay) * u0;
          const cx1 = ax + (bx - ax) * u1;
          const cy1 = ay + (by - ay) * u1;
          const cTop = wall.base + span * 0.94;
          const cBot = wall.base + span * 0.34;
          surface.solidQuad(
            [pt(cx0, cy0, cTop), pt(cx1, cy1, cTop), pt(cx1, cy1, cBot), pt(cx0, cy0, cBot)],
            palette.causticRgb,
            palette.causticAlpha * 0.58 * glassScale,
          );
        }
        // Sparkling waterline meniscus ribbon
        const menHalf = 0.09;
        surface.solidQuad(
          [
            pt(ax, ay, Math.min(wall.clear, waterTop + menHalf)),
            pt(bx, by, Math.min(wall.clear, waterTop + menHalf)),
            pt(bx, by, Math.max(wall.base, waterTop - menHalf)),
            pt(ax, ay, Math.max(wall.base, waterTop - menHalf)),
          ],
          palette.meniscusRgb,
          palette.meniscusAlpha * glassScale,
        );
      }
      if (wall.clear > waterTop + 0.05) {
        // Upper dry acrylic glass pane above waterline
        surface.solidQuad(
          [
            pt(ax, ay, wall.clear),
            pt(bx, by, wall.clear),
            pt(bx, by, waterTop),
            pt(ax, ay, waterTop),
          ],
          palette.dryGlassRgb,
          palette.dryGlassAlpha * glassScale,
        );
      }
      // Subtle diagonal acrylic specular reflection ribbon
      const rx0 = ax + (bx - ax) * 0.16;
      const ry0 = ay + (by - ay) * 0.16;
      const rx1 = ax + (bx - ax) * 0.3;
      const ry1 = ay + (by - ay) * 0.3;
      const rx2 = ax + (bx - ax) * 0.48;
      const ry2 = ay + (by - ay) * 0.48;
      const rx3 = ax + (bx - ax) * 0.34;
      const ry3 = ay + (by - ay) * 0.34;
      const hBot = wall.base + (wall.clear - wall.base) * 0.14;
      const hTop = wall.base + (wall.clear - wall.base) * 0.88;
      surface.solidQuad(
        [pt(rx3, ry3, hTop), pt(rx2, ry2, hTop), pt(rx1, ry1, hBot), pt(rx0, ry0, hBot)],
        0xeafaff,
        0.13 * glassScale,
      );
    }
  }

  private drawTiles(
    ctx: CanvasRenderingContext2D,
    map: MapData,
    cam: Camera,
    snapshot: Snapshot | null,
  ): void {
    const [vw, vh] = viewSize(map.width, map.height, cam.rotation);
    let patrolArea = 0;
    if (snapshot && this.patrolStaffId !== null) {
      for (let slot = 0; slot < snapshot.staff.count; slot++)
        if (snapshot.staffIds[slot] === this.patrolStaffId)
          patrolArea = snapshot.patrolAreaIds[slot]!;
    }
    const z = cam.zoom;
    const minX = cam.x - this.cw / 2 / (z * this.dpr) - TILE_W;
    const maxX = cam.x + this.cw / 2 / (z * this.dpr) + TILE_W;
    // Raised terrain draws above its tile's base row and anything standing up to 32 levels above
    // the terrain (raised paths, track) draws above it, so tiles are kept 32 levels beyond both
    // edges.
    const minY = cam.y - this.ch / 2 / (z * this.dpr) - TILE_H - 32 * Z_PIXELS;
    const maxY = cam.y + this.ch / 2 / (z * this.dpr) + TILE_H + 32 * Z_PIXELS;
    // The canvas in world-screen pixels. A tile's ground drawing spans its diamond raised to its
    // highest corner or water level, down to its cliff faces, which end at ground level or above.
    const viewLeft = cam.x - this.cw / 2 / (z * this.dpr) - GROUND_DRAW_MARGIN;
    const viewRight = cam.x + this.cw / 2 / (z * this.dpr) + GROUND_DRAW_MARGIN;
    const viewTop = cam.y - this.ch / 2 / (z * this.dpr) - GROUND_DRAW_MARGIN;
    const viewBottom = cam.y + this.ch / 2 / (z * this.dpr) + GROUND_DRAW_MARGIN;
    const aquariumGeo = aquariumMapGeometry(map);
    const vertexShoreDist = waterVertexShoreDistance(map);
    const waterTick = this.reducedMotion?.matches ? 0 : this.tick;
    const waterFrame = waterFrameIndex(waterTick);
    const causticPat = aquariumGeo.hasTanks ? aquariumCausticPattern(ctx, waterFrame) : null;
    const waterLayers = map.waterLevel ? waterCanvasLayers(ctx, this.waterSeconds) : null;
    // Painter's order in view space: far (small rx+ry) to near.
    for (let ry = 0; ry < vh; ry++) {
      for (let rx = 0; rx < vw; rx++) {
        const sx = (rx - ry) * (TILE_W / 2);
        const sy = (rx + ry) * (TILE_H / 2);
        if (sx < minX || sx > maxX || sy < minY || sy > maxY) continue;
        unrotateForDraw(rx, ry, map.width, map.height, cam.rotation, this.tile);
        const x = this.tile[0];
        const y = this.tile[1];
        const i = y * map.width + x;
        const tileHeight = map.heights[i]!;
        const cutHeight = this.activeCutHeight;
        const hideTerrain = isBaseAboveCutAway(tileHeight, cutHeight);
        const lift = tileHeight * Z_PIXELS;
        const terrainZ = tileHeight * Z_STEP;
        // View-space top/right/bottom/left vertices are tile corners starting at (4 - rot) & 3.
        const top = (4 - cam.rotation) & 3;
        const mask = map.slope[i];
        const liftTop = lift + ((mask >> top) & 1) * Z_PIXELS;
        const liftRight = lift + ((mask >> ((top + 1) & 3)) & 1) * Z_PIXELS;
        const liftBottom = lift + ((mask >> ((top + 2) & 3)) & 1) * Z_PIXELS;
        const liftLeft = lift + ((mask >> ((top + 3) & 3)) & 1) * Z_PIXELS;
        const waterLevel = map.waterLevel?.[i] ?? 0;
        // Ground drawn wholly off the canvas changes no pixels, so it is skipped; the tile's
        // paths and props are still queued below.
        const groundOnScreen =
          sx + TILE_W / 2 >= viewLeft &&
          sx - TILE_W / 2 <= viewRight &&
          sy + TILE_H >= viewTop &&
          sy - Math.max(tileHeight + 2, waterLevel) * Z_PIXELS <= viewBottom;
        const appearance = terrainTileAppearance(map, i);
        const material = terrainMaterial(appearance);
        const terrainSurface = material.key;
        if (!hideTerrain && groundOnScreen) {
          ctx.fillStyle = waterLevel > tileHeight ? LAKE_BED_COLOR : material.color;
          ctx.beginPath();
          // Tiles overlap their neighbours by SEAM px so antialiased edges leave no background gaps.
          ctx.moveTo(sx, sy - liftTop - SEAM);
          ctx.lineTo(sx + TILE_W / 2 + SEAM * 2, sy + TILE_H / 2 - liftRight);
          ctx.lineTo(sx, sy + TILE_H - liftBottom + SEAM);
          ctx.lineTo(sx - TILE_W / 2 - SEAM * 2, sy + TILE_H / 2 - liftLeft);
          ctx.closePath();
          ctx.fill();
          this.drawTerrainTexture(
            ctx,
            map,
            x,
            y,
            terrainSurface,
            sx,
            sy - lift,
            mask,
            cam.rotation,
          );
          const slopeLight =
            mask !== 0
              ? terrainLightFactor([
                  ((mask >> top) & 1) * 64,
                  ((mask >> ((top + 1) & 3)) & 1) * 64,
                  ((mask >> ((top + 2) & 3)) & 1) * 64,
                  ((mask >> ((top + 3) & 3)) & 1) * 64,
                ])
              : 1;
          const rawLight = slopeLight * terrainMowFactor(terrainSurface, x, y);
          const light = shorelineSlopeShade(rawLight, waterLevel > tileHeight && mask !== 0);
          if (light !== 1) {
            ctx.beginPath();
            ctx.moveTo(sx, sy - liftTop - SEAM);
            ctx.lineTo(sx + TILE_W / 2 + SEAM * 2, sy + TILE_H / 2 - liftRight);
            ctx.lineTo(sx, sy + TILE_H - liftBottom + SEAM);
            ctx.lineTo(sx - TILE_W / 2 - SEAM * 2, sy + TILE_H / 2 - liftLeft);
            ctx.closePath();
            applyTerrainShade(ctx, light);
          }
          const blocksWide = Math.ceil(map.width / 4);
          const block = (y >>> 2) * blocksWide + (x >>> 2);
          const patrolOffset = patrolArea > 0 ? (patrolArea - 1) * snapshot!.patrolWordsPerArea : 0;
          const marked =
            patrolArea > 0 &&
            (snapshot!.patrolAreas[patrolOffset + (block >>> 5)]! & (1 << (block & 31))) !== 0;
          if (marked) {
            this.drawPatrolTile(ctx, map, cam, x, y, i, mask, 'active');
          }
          if (
            this.patrolPreview &&
            this.patrolPreview[0] >>> 2 === x >>> 2 &&
            this.patrolPreview[1] >>> 2 === y >>> 2 &&
            (this.patrolPreviewRemove ? marked : !marked)
          ) {
            this.drawPatrolTile(
              ctx,
              map,
              cam,
              x,
              y,
              i,
              mask,
              this.patrolPreviewRemove ? 'remove' : 'add',
            );
          }
          const habitatFill = this.habitatFillFor(map, i);
          if (habitatFill) {
            ctx.fillStyle = habitatFill;
            ctx.beginPath();
            ctx.moveTo(sx, sy - liftTop);
            ctx.lineTo(sx + TILE_W / 2, sy + TILE_H / 2 - liftRight);
            ctx.lineTo(sx, sy + TILE_H - liftBottom);
            ctx.lineTo(sx - TILE_W / 2, sy + TILE_H / 2 - liftLeft);
            ctx.closePath();
            ctx.fill();
          }
          const overlay = this.landOverlay ? this.landOverlayFor(map)[i]! : -1;
          if (overlay >= 0) this.drawLandOverlayTile(ctx, map, cam, x, y, i, mask, overlay);
          if (cam.showGridlines) {
            ctx.strokeStyle = 'rgba(28, 34, 26, 0.18)';
            ctx.lineWidth = 0.7;
            ctx.stroke();
            const contours = terrainContourViewEdges(map, x, y, cam.rotation);
            if (contours !== 0) {
              const vertices = [
                [sx, sy - liftTop],
                [sx + TILE_W / 2, sy + TILE_H / 2 - liftRight],
                [sx, sy + TILE_H - liftBottom],
                [sx - TILE_W / 2, sy + TILE_H / 2 - liftLeft],
              ] as const;
              ctx.strokeStyle = 'rgba(18, 26, 12, 0.45)';
              ctx.lineWidth = 1.2;
              ctx.beginPath();
              for (let edge = 0; edge < 4; edge++) {
                if (!(contours & (1 << edge))) continue;
                const from = vertices[edge]!;
                const to = vertices[(edge + 1) & 3]!;
                ctx.moveTo(from[0], from[1]);
                ctx.lineTo(to[0], to[1]);
              }
              ctx.stroke();
            }
          }
        }
        // Paint viewer-facing cliff walls inline in painter's order so foreground rims always
        // cover vertical cliff faces behind them cleanly across arbitrary sheer height drops.
        if (groundOnScreen) this.drawCliffFaces(ctx, map, cam, x, y, i, mask, appearance);
        const isAquariumWater = aquariumGeo.hasTanks && aquariumGeo.tankTiles[i] === 1;
        if (groundOnScreen && !hideTerrain && isAquariumWater && waterLevel > tileHeight) {
          // Clear deep tropical teal underwater light absorption + seamless world-space caustic light ribbons
          const aqPalette = aquariumWaterPalette(tileAquariumClarity(snapshot, i));
          const br = (aqPalette.seabedRgb >> 16) & 255;
          const bg = (aqPalette.seabedRgb >> 8) & 255;
          const bb = aqPalette.seabedRgb & 255;
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(sx, sy - liftTop - SEAM);
          ctx.lineTo(sx + TILE_W / 2 + SEAM * 2, sy + TILE_H / 2 - liftRight);
          ctx.lineTo(sx, sy + TILE_H - liftBottom + SEAM);
          ctx.lineTo(sx - TILE_W / 2 - SEAM * 2, sy + TILE_H / 2 - liftLeft);
          ctx.closePath();
          ctx.fillStyle = `rgba(${br}, ${bg}, ${bb}, ${aqPalette.seabedAlpha})`;
          ctx.fill();
          if (aqPalette.causticAlpha > 0.02 && causticPat) {
            ctx.clip();
            ctx.globalAlpha = Math.min(0.62, aqPalette.causticAlpha * 2.1);
            ctx.fillStyle = causticPat;
            ctx.fillRect(sx - TILE_W / 2 - 2, sy - lift - 2, TILE_W + 4, TILE_H + 4);
            ctx.globalAlpha = 1;
          }
          ctx.restore();
        }
        if (
          groundOnScreen &&
          waterLevel > 0 &&
          !isAquariumWater &&
          !isBaseAboveCutAway(waterLevel, cutHeight)
        ) {
          const waterLift = waterLevel * Z_PIXELS - WATER_BANK.surfaceInset / (Z_STEP / Z_PIXELS);
          const waterHeight = waterLevel - WATER_BANK.surfaceInset / 64;
          const tileCorners = terrainTileCorners(x, y, map.heights[i]!, mask);
          const clipped = clipTerrainTileTrianglesBelowHeight(
            tileCorners,
            waterHeight,
            cam.rotation,
          );
          if (clipped.length > 0) {
            const tracePolygons = (polygons: typeof clipped, flat: boolean): void => {
              for (const polygon of polygons) {
                for (let corner = 0; corner < polygon.length; corner++) {
                  const point = polygon[corner]!;
                  project(
                    point.x * TILE_UNITS,
                    point.y * TILE_UNITS,
                    (flat ? waterHeight : point.height) * Z_STEP,
                    map.width,
                    map.height,
                    cam.rotation,
                    this.tmp,
                  );
                  if (corner === 0) ctx.moveTo(this.tmp[0]!, this.tmp[1]!);
                  else ctx.lineTo(this.tmp[0]!, this.tmp[1]!);
                }
                ctx.closePath();
              }
            };
            const traceWater = (polygons: typeof clipped): void => tracePolygons(polygons, true);
            const belowDepth = (depth: number) =>
              clipTerrainTileTrianglesBelowHeight(
                tileCorners,
                waterHeight - depth / Z_STEP,
                cam.rotation,
              );
            const maxTileCornerH =
              mask === 0 ? tileHeight : mask === 15 ? tileHeight + 2 : tileHeight + 1;
            const fullWaterTile = maxTileCornerH <= waterHeight;
            if (!fullWaterTile && !hideTerrain) {
              // Damp bank just above the waterline.
              ctx.beginPath();
              tracePolygons(
                clipTerrainTileTrianglesBelowHeight(tileCorners, waterHeight + 0.2, cam.rotation),
                false,
              );
              tracePolygons(clipped, false);
              ctx.fillStyle = 'rgba(38, 34, 22, 0.26)';
              ctx.fill('evenodd');
            }
            ctx.save();
            ctx.beginPath();
            if (fullWaterTile) {
              // Overlap fully submerged water tiles by SEAM px (matching terrain tiles) so zero hairline grid seams appear
              ctx.moveTo(sx, sy - waterLift - SEAM);
              ctx.lineTo(sx + TILE_W / 2 + SEAM * 2, sy + TILE_H / 2 - waterLift);
              ctx.lineTo(sx, sy + TILE_H - waterLift + SEAM);
              ctx.lineTo(sx - TILE_W / 2 - SEAM * 2, sy + TILE_H / 2 - waterLift);
              ctx.closePath();
            } else {
              traceWater(clipped);
            }
            ctx.clip();
            const strideV = map.width + 1;
            const w0 = vertexShoreDist[y * strideV + x]!;
            const w1 = vertexShoreDist[y * strideV + x + 1]!;
            const w2 = vertexShoreDist[(y + 1) * strideV + x + 1]!;
            const w3 = vertexShoreDist[(y + 1) * strideV + x]!;
            const world = [w0, w1, w2, w3] as const;
            const viewCorners = [
              world[top]!,
              world[(top + 1) & 3]!,
              world[(top + 2) & 3]!,
              world[(top + 3) & 3]!,
            ] as const;
            const depthMixAt = (corner: number, shoreDist: number): number => {
              const bedHeight = tileHeight + ((mask >> ((top + corner) & 3)) & 1);
              return Math.min(
                1,
                Math.max(
                  smooth(2, WATER_BANK.deepDepth, (waterHeight - bedHeight) * Z_STEP),
                  smooth(0.15, 2.6, (shoreDist * 3) / 7) * 0.85,
                ),
              );
            };
            const light = this.waterLight;
            const rect = (): void =>
              ctx.fillRect(sx - TILE_W / 2 - 2, sy - waterLift - 2, TILE_W + 4, TILE_H + 4);
            if (fullWaterTile) {
              // Opaque body graded from the shallow corner to the deep one: the bed shows through
              // as colour, so neighbouring tiles never double up translucent seams.
              const mixTop = depthMixAt(0, viewCorners[0]);
              const mixRight = depthMixAt(1, viewCorners[1]);
              const mixBottom = depthMixAt(2, viewCorners[2]);
              const mixLeft = depthMixAt(3, viewCorners[3]);
              const q = (m: number) => Math.round(m * 32);
              const key =
                (q(mixTop) << 18) | (q(mixRight) << 12) | (q(mixBottom) << 6) | q(mixLeft);
              const cy = sy + TILE_H / 2 - waterLift;
              ctx.translate(sx, cy);
              const [upper, lower] = this.waterTileFill(ctx, key);
              ctx.fillStyle = upper;
              ctx.fillRect(-TILE_W / 2 - 2, -TILE_H / 2 - 2, TILE_W + 4, TILE_H + 4);
              if (lower) {
                ctx.beginPath();
                ctx.moveTo(TILE_W / 2 + 1, 0);
                ctx.lineTo(0, TILE_H / 2 + 1);
                ctx.lineTo(-TILE_W / 2 - 1, 0);
                ctx.closePath();
                ctx.fillStyle = lower;
                ctx.fill();
              }
              ctx.translate(-sx, -cy);
            } else {
              // Sloped shore: translucent shallows over the real bank, deepening as the bed drops.
              ctx.fillStyle = waterBodyCss(0.1, light, 0.66);
              rect();
              ctx.beginPath();
              traceWater(belowDepth(WATER_BANK.shallowDepth * 0.6));
              ctx.fillStyle = waterBodyCss(0.5, light, 0.5);
              ctx.fill();
              ctx.beginPath();
              traceWater(belowDepth(WATER_BANK.deepDepth * 0.6));
              ctx.fillStyle = waterBodyCss(1, light, 0.7);
              ctx.fill();
            }
            if (waterLayers) {
              const { rippleX: dx, rippleY: dy } = waterLayers;
              ctx.translate(dx, dy);
              ctx.fillStyle = waterLayers.ripple;
              ctx.fillRect(
                sx - TILE_W / 2 - 2 - dx,
                sy - waterLift - 2 - dy,
                TILE_W + 4,
                TILE_H + 4,
              );
              ctx.translate(-dx, -dy);
            }
            // Broken foam lapping at the waterline of sloped banks and against walls.
            const foamPat = waterLayers?.foam;
            if (foamPat && waterLayers) {
              // Paths are fixed when built; translating just for the fill drifts only the lace.
              const { foamX: fx, foamY: fy } = waterLayers;
              const lap = Math.sin(this.waterSeconds * 1.1 + (x + y) * 0.9);
              ctx.fillStyle = foamPat;
              if (!fullWaterTile) {
                ctx.beginPath();
                traceWater(clipped);
                traceWater(belowDepth(WATER_BANK.foamDepth * (1.3 + 0.35 * lap)));
                ctx.translate(fx, fy);
                ctx.globalAlpha = 0.6;
                ctx.fill('evenodd');
                ctx.globalAlpha = 1;
                ctx.translate(-fx, -fy);
              }
              // Walls and cliffs: a flooded tile meets dry ground straight along its edge.
              const shoreEdges = fullWaterTile
                ? waterShoreViewEdges(map, x, y, waterLevel, cam.rotation)
                : 0;
              if (shoreEdges !== 0) {
                const waterVerts = [
                  [sx, sy - waterLift],
                  [sx + TILE_W / 2, sy + TILE_H / 2 - waterLift],
                  [sx, sy + TILE_H - waterLift],
                  [sx - TILE_W / 2, sy + TILE_H / 2 - waterLift],
                ] as const;
                ctx.strokeStyle = foamPat;
                ctx.globalAlpha = 0.55;
                ctx.lineWidth = 3 + lap * 0.8;
                ctx.lineCap = 'round';
                ctx.beginPath();
                for (let edge = 0; edge < 4; edge++) {
                  if ((shoreEdges & (1 << edge)) === 0) continue;
                  const a = waterVerts[edge]!;
                  const b = waterVerts[(edge + 1) & 3]!;
                  ctx.moveTo(a[0], a[1]);
                  ctx.lineTo(b[0], b[1]);
                }
                ctx.translate(fx, fy);
                ctx.stroke();
                ctx.translate(-fx, -fy);
                ctx.globalAlpha = 1;
              }
            }
            ctx.restore();
          }
        }
        const centerX = x * TILE_UNITS + TILE_UNITS / 2;
        const centerY = y * TILE_UNITS + TILE_UNITS / 2;
        const groundFlowerBed = Boolean((snapshot?.grounds[i] ?? 0) & FLOWER_BED);
        let sceneryFlowerBed = false;
        const tileScenery = map.sceneryElements;
        if (tileScenery) {
          for (let item = this.sceneryOffsets[i]!; item < this.sceneryOffsets[i + 1]!; item++) {
            const sceneryIndex = this.sceneryIndices[item]!;
            const definition = SCENERY_BY_ID[tileScenery[sceneryIndex * 5 + 4] ?? -1];
            if (definition?.sprite === 'flower-bed') {
              sceneryFlowerBed = true;
              break;
            }
          }
        }
        if (this.atlas && !hideTerrain)
          this.enqueue(
            map,
            cam,
            centerX,
            centerY,
            groundFlowerBed || sceneryFlowerBed
              ? flowerBedGroundZ(tileHeight, mask, cam.rotation)
              : sceneryGroundZ(tileHeight, mask, cam.rotation),
            () =>
              this.withAlpha(
                ctx,
                this.activeVisibility.seeThroughTrees ? SEE_THROUGH_ALPHA : 1,
                () => this.drawGroundProps(ctx, map, cam, snapshot, i, x, y),
              ),
            this.activeVisibility.seeThroughTrees,
          );
        const seeThroughSupports = this.activeVisibility.seeThroughPathsAndSupports;
        for (
          let path = this.pathOffsets[i];
          map.pathElements && path < this.pathOffsets[i + 1];
          path++
        ) {
          const element = this.pathIndices[path]! * 6;
          const pathBase = map.pathElements[element + 2]!;
          if (isBaseAboveCutAway(pathBase, cutHeight)) continue;
          const elevated = pathBase > tileHeight;
          const pathAlpha = elevated && seeThroughSupports ? SEE_THROUGH_ALPHA : 1;
          const flags = map.pathElements[element + 3]!;
          const data = map.pathElements[element + 4]!;
          const surfaceCode = map.pathElements[element + 5]!;
          if (this.atlas) {
            this.enqueue(
              map,
              cam,
              centerX,
              centerY,
              pathBase * Z_STEP - 1,
              () =>
                this.withAlpha(ctx, seeThroughSupports ? SEE_THROUGH_ALPHA : 1, () =>
                  this.drawPathSupports(
                    ctx,
                    map,
                    cam,
                    x,
                    y,
                    pathBase,
                    pathElementSurface(flags, surfaceCode),
                    centerX,
                    centerY,
                  ),
                ),
              seeThroughSupports,
            );
          }
          this.enqueue(
            map,
            cam,
            centerX,
            centerY,
            pathBase * Z_STEP,
            () =>
              this.withAlpha(ctx, pathAlpha, () =>
                this.drawPathSlab(ctx, map, cam, element, centerX, centerY),
              ),
            pathAlpha < 1,
          );
          for (const rail of queueRailSprites(flags, cam.rotation, surfaceCode))
            this.enqueue(
              map,
              cam,
              centerX,
              centerY,
              pathBase * Z_STEP,
              () =>
                this.withAlpha(ctx, pathAlpha, () =>
                  this.drawQueueRail(ctx, map, cam, x, y, pathBase, rail.sprite),
                ),
              pathAlpha < 1,
            );
          if (hasPathAddition(flags, data)) {
            this.enqueue(
              map,
              cam,
              centerX,
              centerY,
              Math.max(terrainZ, pathBase * Z_STEP),
              () =>
                this.withAlpha(ctx, pathAlpha, () => {
                  project(
                    centerX,
                    centerY,
                    pathAdditionGroundZ(pathBase, flags),
                    map.width,
                    map.height,
                    cam.rotation,
                    this.tmp,
                  );
                  if (!this.isVisible(this.tmp[0]!, this.tmp[1]!, cam, 22)) return;
                  this.drawPathAdditions(ctx, map, cam, flags, data, pathBase, centerX, centerY);
                }),
              pathAlpha < 1,
            );
          }
        }
        for (const ghost of this.ghostsAt(map, i))
          this.enqueue(
            map,
            cam,
            centerX,
            centerY,
            ghost.level * Z_STEP,
            () => this.drawPathGhost(ctx, map, cam, ghost),
            true,
          );
        if (tileScenery)
          for (let item = this.sceneryOffsets[i]!; item < this.sceneryOffsets[i + 1]!; item++) {
            const offset = this.sceneryIndices[item]! * 5;
            const definition = renderedScenery(tileScenery[offset + 4]!);
            if (!definition) continue;
            const facing = tileScenery[offset + 3]!;
            const base = tileScenery[offset + 2]!;
            if (isBaseAboveCutAway(base, cutHeight)) continue;
            const z = sceneryDrawZ(
              definition,
              tileHeight,
              mask,
              base,
              cam.rotation,
              map.waterLevel?.[i] ?? 0,
            );
            const [depthX, depthY] = sceneryDepthTile(definition, x, y, facing, cam.rotation, map);
            const seeThrough = isScenerySeeThrough(definition, this.activeVisibility);
            const aviaryCanopy = definition.id === SceneryItem.AviaryMeshCanopy;
            const alpha = seeThrough ? SEE_THROUGH_ALPHA : aviaryCanopy ? 0.72 : 1;
            this.enqueue(
              map,
              cam,
              (depthX + 0.5) * TILE_UNITS,
              (depthY + 0.5) * TILE_UNITS,
              definition.sprite === 'flower-bed' ? z + 1 : z,
              () => this.drawSceneryElement(ctx, map, cam, offset, z, alpha),
              seeThrough || aviaryCanopy,
            );
          }
        for (const ghost of this.spriteGhostsAt(map, i)) {
          if (ghost.kind === 'scenery') {
            const item =
              ghost.foundation?.item === undefined
                ? undefined
                : SCENERY_BY_ID[ghost.foundation.item];
            const [depthX, depthY] = item
              ? sceneryDepthTile(item, x, y, ghost.foundation!.facing, cam.rotation, map)
              : [x, y];
            this.enqueue(
              map,
              cam,
              (depthX + 0.5) * TILE_UNITS,
              (depthY + 0.5) * TILE_UNITS,
              ghost.level * Z_STEP,
              () => this.drawSpriteGhost(ctx, map, cam, ghost),
              true,
            );
          } else if (ghost.kind === 'path-addition')
            this.enqueue(
              map,
              cam,
              ghost.x * TILE_UNITS + TILE_UNITS / 2,
              ghost.y * TILE_UNITS + TILE_UNITS / 2,
              ghost.level * Z_STEP,
              () => this.drawSpriteGhost(ctx, map, cam, ghost),
              true,
            );
        }
        this.visibleCount++;
      }
    }
  }

  /** Per tile: -1 where the park owns the land, else sale borders (world edges) + 16 * offer. */
  private landOverlayFor(map: MapData): Int16Array {
    if (this.landOverlayMap === map) return this.landOverlayCodes;
    const codes = new Int16Array(map.width * map.height).fill(-1);
    for (const tile of landOverlayTiles(map))
      codes[tile.y * map.width + tile.x] = tile.borders + tile.sale * 16;
    this.landOverlayMap = map;
    this.landOverlayCodes = codes;
    return codes;
  }

  /**
   * The land overlay on one tile, painted onto the ground during the terrain walk so terrain in
   * front still covers it and world sprites composite over it: a dark wash and dashed sale borders.
   */
  private drawLandOverlayTile(
    ctx: CanvasRenderingContext2D,
    map: MapData,
    cam: Camera,
    x: number,
    y: number,
    index: number,
    mask: number,
    code: number,
  ): void {
    const corners = terrainTileCorners(x, y, map.heights[index]!, mask);
    const points = corners.map((corner) => {
      project(
        corner.x * TILE_UNITS,
        corner.y * TILE_UNITS,
        corner.height * Z_STEP,
        map.width,
        map.height,
        cam.rotation,
        this.tmp,
      );
      return [this.tmp[0]!, this.tmp[1]!] as const;
    });
    ctx.beginPath();
    points.forEach(([px, py], corner) => (corner === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.closePath();
    ctx.fillStyle = 'rgba(10, 14, 10, 0.58)';
    ctx.fill();
    const sale = code >> 4;
    if (sale === 0) return;
    // World edge e runs from corner (e + 1) & 3 to corner (e + 2) & 3.
    ctx.lineWidth = 2.5 / (cam.zoom * this.dpr);
    ctx.strokeStyle = sale === SALE_RIGHTS ? '#63c3e8' : '#f3ce57';
    ctx.setLineDash(sale === SALE_LAND ? [5, 3] : sale === SALE_RIGHTS ? [2, 2] : [1, 4]);
    for (let edge = 0; edge < 4; edge++) {
      if (!(code & (1 << edge))) continue;
      const [ax, ay] = points[(edge + 1) & 3]!;
      const [bx, by] = points[(edge + 2) & 3]!;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  private drawPatrolTile(
    ctx: CanvasRenderingContext2D,
    map: MapData,
    cam: Camera,
    x: number,
    y: number,
    index: number,
    mask: number,
    tone: 'active' | 'add' | 'remove',
  ): void {
    const corners = terrainTileCorners(x, y, map.heights[index]!, mask);
    ctx.beginPath();
    corners.forEach((corner, cornerIndex) => {
      project(
        corner.x * TILE_UNITS,
        corner.y * TILE_UNITS,
        corner.height * Z_STEP,
        map.width,
        map.height,
        cam.rotation,
        this.tmp,
      );
      if (cornerIndex === 0) ctx.moveTo(this.tmp[0]!, this.tmp[1]!);
      else ctx.lineTo(this.tmp[0]!, this.tmp[1]!);
    });
    ctx.closePath();
    ctx.fillStyle =
      tone === 'active'
        ? 'rgba(67, 137, 255, 0.28)'
        : tone === 'add'
          ? 'rgba(255, 255, 255, 0.16)'
          : 'rgba(230, 68, 54, 0.3)';
    ctx.strokeStyle = tone === 'active' ? '#9fc8ff' : tone === 'add' ? '#ffffff' : '#ff594f';
    ctx.lineWidth = (tone === 'active' ? 1.5 : 2) / (cam.zoom * this.dpr);
    ctx.setLineDash(
      tone === 'active' ? [] : [3 / (cam.zoom * this.dpr), 3 / (cam.zoom * this.dpr)],
    );
    ctx.fill();
    ctx.stroke();
    if (tone !== 'active') ctx.setLineDash([]);
  }

  private habitatFillFor(map: MapData, tile: number): string | null {
    const heatmap = this.habitatHeatmap;
    if (this.recordIds || heatmap?.width !== map.width || heatmap.height !== map.height)
      return null;
    const score = heatmap.scores[tile] ?? -1;
    if (score < 0) return null;
    const [r, g, b] = habitatHeatmapColor(score);
    return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${HABITAT_HEATMAP_ALPHA})`;
  }

  private drawTerrainTexture(
    ctx: CanvasRenderingContext2D,
    map: MapData,
    tileX: number,
    tileY: number,
    surface: TerrainSurface,
    x: number,
    y: number,
    mask: number,
    rotation: number,
  ): void {
    if (!this.atlas) return;
    const top = (4 - rotation) & 3;
    const cornerLifts =
      mask === 0 || mask === 15
        ? undefined
        : ([
            ((mask >> top) & 1) * Z_PIXELS,
            ((mask >> ((top + 1) & 3)) & 1) * Z_PIXELS,
            ((mask >> ((top + 2) & 3)) & 1) * Z_PIXELS,
            ((mask >> ((top + 3) & 3)) & 1) * Z_PIXELS,
          ] as const);
    const topY = mask === 15 ? y - Z_PIXELS : y;
    const blend = this.terrainBlend.resolve(this.atlas, map, rotation, tileX, tileY, surface);
    if (blend) drawTileFrame(ctx, blend.image, blend.frame, x, topY, TILE_W, TILE_H, cornerLifts);
    else
      drawTileTexture(
        ctx,
        this.atlas,
        terrainSurfaceSpriteName(surface),
        0,
        x,
        topY,
        TILE_W,
        TILE_H,
        cornerLifts,
      );
  }

  private drawCliffFaces(
    ctx: CanvasRenderingContext2D,
    map: MapData,
    cam: Camera,
    x: number,
    y: number,
    index: number,
    mask: number,
    appearance: number,
  ): void {
    const corners = terrainTileCorners(x, y, map.heights[index]!, mask);
    const cutHeight = this.activeCutHeight;
    for (let direction = 0; direction < 4; direction++) {
      if (!terrainEdgeFacesViewer(direction, cam.rotation)) continue;
      const neighborHeights = terrainNeighborEdgeHeights(map, x, y, direction);
      const face = terrainEdgeFace(corners, direction, neighborHeights);
      if (!face) continue;
      let topStartH = face.start.height;
      let topEndH = face.end.height;
      if (cutHeight !== null) {
        if (face.bottomStart >= cutHeight && face.bottomEnd >= cutHeight) continue;
        topStartH = Math.min(topStartH, cutHeight);
        topEndH = Math.min(topEndH, cutHeight);
        if (topStartH <= face.bottomStart && topEndH <= face.bottomEnd) continue;
      }

      const [start, end, endBottom, startBottom] = this.cliffPoints;
      project(
        face.start.x * TILE_UNITS,
        face.start.y * TILE_UNITS,
        topStartH * Z_STEP,
        map.width,
        map.height,
        cam.rotation,
        start!,
      );
      project(
        face.end.x * TILE_UNITS,
        face.end.y * TILE_UNITS,
        topEndH * Z_STEP,
        map.width,
        map.height,
        cam.rotation,
        end!,
      );
      project(
        face.end.x * TILE_UNITS,
        face.end.y * TILE_UNITS,
        face.bottomEnd * Z_STEP,
        map.width,
        map.height,
        cam.rotation,
        endBottom!,
      );
      project(
        face.start.x * TILE_UNITS,
        face.start.y * TILE_UNITS,
        face.bottomStart * Z_STEP,
        map.width,
        map.height,
        cam.rotation,
        startBottom!,
      );

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(start![0]!, start![1]!);
      ctx.lineTo(end![0]!, end![1]!);
      ctx.lineTo(endBottom![0]!, endBottom![1]!);
      ctx.lineTo(startBottom![0]!, startBottom![1]!);
      ctx.closePath();
      const viewDirection = (direction + cam.rotation) & 3;
      const edgeStyle = terrainEdge(appearance);
      const cliff = this.atlas?.resolve(terrainTileCliffSprite(appearance, viewDirection));
      const frame = cliff?.frames[0];
      const image = frame && this.atlas?.pageImage(frame.page);
      if (frame && image) {
        ctx.clip();
        ctx.imageSmoothingEnabled = false;
        drawTextureTriangle(
          ctx,
          image,
          frame,
          [
            [0, 0],
            [frame.width, 0],
            [0, frame.height],
          ],
          [start!, end!, startBottom!],
        );
        drawTextureTriangle(
          ctx,
          image,
          frame,
          [
            [frame.width, 0],
            [frame.width, frame.height],
            [0, frame.height],
          ],
          [end!, endBottom!, startBottom!],
        );
        ctx.beginPath();
        ctx.moveTo(start![0]!, start![1]!);
        ctx.lineTo(end![0]!, end![1]!);
        ctx.lineTo(endBottom![0]!, endBottom![1]!);
        ctx.lineTo(startBottom![0]!, startBottom![1]!);
        ctx.closePath();
        applyTerrainShade(ctx, cliffFaceShade(edgeStyle.key, viewDirection));
      } else {
        ctx.fillStyle = edgeStyle.key === 'natural' ? '#9c633b' : edgeStyle.color;
        ctx.fill();
        applyTerrainShade(ctx, cliffFaceShade(edgeStyle.key, viewDirection));
      }
      ctx.restore();
    }
  }

  private drawPathAddition(
    ctx: CanvasRenderingContext2D,
    flags: number,
    data: number,
    view: number,
  ): void {
    const sprite = pathAdditionSpriteName(flags, view, data);
    const box = pathAdditionBox(flags, view, data);
    if (this.atlas && sprite) {
      const drawn =
        flags & PathFlag.Shelter
          ? drawBoxedSprite(
              ctx,
              this.atlas,
              sprite,
              this.tmp[0],
              this.tmp[1],
              box.width,
              box.height,
            )
          : drawAnchoredSprite(ctx, this.atlas, sprite, this.tmp[0], this.tmp[1]);
      if (drawn) return;
    }
    const x = this.tmp[0];
    const y = this.tmp[1];
    if (data & PATH_QUEUE_TV) {
      drawQueueTvFallback(ctx, x, y);
    } else if (data & PATH_DONATION_BOX) {
      ctx.fillStyle = '#3f6b45';
      ctx.fillRect(x - 3, y - 14, 6, 9);
      ctx.fillStyle = '#c9a54a';
      ctx.fillRect(x - 1, y - 5, 2, 5);
    } else if (data & PATH_INFO_SIGN) {
      ctx.fillStyle = '#7a5434';
      ctx.fillRect(x - 5, y - 6, 1, 6);
      ctx.fillRect(x + 4, y - 6, 1, 6);
      ctx.fillStyle = '#3f6b45';
      ctx.fillRect(x - 6, y - 14, 12, 8);
    } else if (flags & PathFlag.Bin) {
      ctx.fillStyle = '#547d58';
      ctx.fillRect(
        x - (view & 1 ? 13 : 3),
        y - (view & 1 ? 3 : 13),
        view & 1 ? 9 : 6,
        view & 1 ? 6 : 9,
      );
    } else if (flags & PathFlag.Bench) {
      ctx.fillStyle = '#805535';
      if (view & 1) {
        ctx.fillRect(x - 2, y - 9, 4, 18);
        ctx.fillRect(x - 5, y - 9, 3, 18);
      } else {
        ctx.fillRect(x - 9, y - 11, 18, 3);
      }
    } else if (flags & PathFlag.Shelter) {
      ctx.fillStyle = '#5c6fa1';
      ctx.beginPath();
      ctx.moveTo(x - 7, y - 9);
      ctx.quadraticCurveTo(x, y - 19, x + 7, y - 9);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(x - 1, y - 9, 2, 9);
    } else if (flags & PathFlag.Lamp) {
      ctx.fillStyle = '#e9d784';
      ctx.beginPath();
      ctx.arc(x, y - 13, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** Posts under a raised footpath piece, from the ground up to the piece. */
  private drawPathSupports(
    ctx: CanvasRenderingContext2D,
    map: MapData,
    cam: Camera,
    x: number,
    y: number,
    base: number,
    surface: PathSurface,
    centerX: number,
    centerY: number,
  ): void {
    const tile = y * map.width + x;
    for (const support of pathSupports(
      map.heights[tile]!,
      base,
      lowestPathBases(map)[tile]!,
      surface,
    )) {
      if (isBaseAboveCutAway(support.level, this.activeCutHeight)) continue;
      this.anchor(
        centerX,
        centerY,
        support.level * Z_STEP,
        map.width,
        map.height,
        cam.rotation,
        this.pathHigh,
      );
      if (!this.isVisible(this.pathHigh[0]!, this.pathHigh[1]!, cam, 48)) continue;
      if (drawAnchoredSprite(ctx, this.atlas!, support.sprite, this.pathHigh[0], this.pathHigh[1]))
        this.visibleCount++;
    }
  }

  private drawPathAdditions(
    ctx: CanvasRenderingContext2D,
    map: MapData,
    cam: Camera,
    flags: number,
    data: number,
    baseHeight: number,
    centerX: number,
    centerY: number,
  ): void {
    if (!hasPathAddition(flags, data)) return;
    if (flags & PathFlag.Shelter) {
      this.anchor(
        centerX,
        centerY,
        pathAdditionGroundZ(baseHeight, flags),
        map.width,
        map.height,
        cam.rotation,
        this.tmp,
      );
      this.drawPathAddition(ctx, flags, data, cam.rotation);
      return;
    }
    for (const placement of pathAdditionPlacements(flags, baseHeight, data)) {
      this.anchor(
        centerX + placement.x,
        centerY + placement.y,
        placement.groundZ,
        map.width,
        map.height,
        cam.rotation,
        this.tmp,
      );
      this.drawPathAddition(ctx, flags, data, pathAdditionView(placement.edge, cam.rotation));
    }
  }

  private drawPathSlab(
    ctx: CanvasRenderingContext2D,
    map: MapData,
    cam: Camera,
    o: number,
    centerX: number,
    centerY: number,
  ): void {
    const paths = map.pathElements;
    if (!paths) return;
    const z = paths[o + 2]! * Z_STEP;
    const flags = paths[o + 3]!;
    const direction = (flags & PathFlag.SlopeDir) >> 10;
    const sloped = (flags & PathFlag.Sloped) !== 0;
    project(
      centerX,
      centerY,
      pathAdditionGroundZ(paths[o + 2]!, flags),
      map.width,
      map.height,
      cam.rotation,
      this.tmp,
    );
    if (!this.isVisible(this.tmp[0], this.tmp[1], cam, 22)) return;
    this.anchor(centerX, centerY, z, map.width, map.height, cam.rotation, this.pathLow);
    if (
      this.atlas &&
      drawAnchoredSprite(
        ctx,
        this.atlas,
        pathElementSprite(flags, paths[o + 5]!, cam.rotation),
        this.pathLow[0],
        this.pathLow[1],
      )
    ) {
      this.visibleCount++;
      return;
    }
    ctx.fillStyle = pathSurfaceAppearance(paths[o + 5]!, (flags & PathFlag.Queue) !== 0).color;
    if (sloped) {
      const dx = PATH_DX[direction] ?? 0;
      const dy = PATH_DY[direction] ?? 0;
      project(
        centerX - dx * 64,
        centerY - dy * 64,
        z,
        map.width,
        map.height,
        cam.rotation,
        this.pathLow,
      );
      project(
        centerX + dx * 64,
        centerY + dy * 64,
        z + Z_STEP,
        map.width,
        map.height,
        cam.rotation,
        this.pathHigh,
      );
      const vx = this.pathHigh[0] - this.pathLow[0];
      const vy = this.pathHigh[1] - this.pathLow[1];
      const length = Math.hypot(vx, vy) || 1;
      const nx = (-vy / length) * 4;
      const ny = (vx / length) * 4;
      ctx.beginPath();
      ctx.moveTo(this.pathLow[0] + nx, this.pathLow[1] + ny);
      ctx.lineTo(this.pathHigh[0] + nx, this.pathHigh[1] + ny);
      ctx.lineTo(this.pathHigh[0] - nx, this.pathHigh[1] - ny);
      ctx.lineTo(this.pathLow[0] - nx, this.pathLow[1] - ny);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#725f4b';
      ctx.lineWidth = 1;
      ctx.stroke();
    } else {
      ctx.fillRect(this.tmp[0] - 9, this.tmp[1] - 4, 18, 8);
    }
    if (flags & PathFlag.Queue) {
      ctx.fillStyle = '#d7bb65';
      ctx.fillRect(this.tmp[0] - 7, this.tmp[1] - 5, 14, 1.5);
      ctx.fillRect(this.tmp[0] - 7, this.tmp[1] - 1, 14, 1.5);
      ctx.fillRect(this.tmp[0] - 6, this.tmp[1] - 5, 1, 6);
      ctx.fillRect(this.tmp[0] + 5, this.tmp[1] - 5, 1, 6);
    }
    this.visibleCount++;
  }

  private ghostsAt(map: MapData, tile: number): readonly PathPieceGhost[] {
    if (!this.ghostsByTile) {
      this.ghostsByTile = new Map();
      for (const ghost of this.ghosts) {
        const index = ghost.y * map.width + ghost.x;
        const list = this.ghostsByTile.get(index);
        if (list) list.push(ghost);
        else this.ghostsByTile.set(index, [ghost]);
      }
    }
    return this.ghostsByTile.get(tile) ?? [];
  }

  private spriteGhostsAt(map: MapData, tile: number): readonly SpriteGhost[] {
    if (!this.spriteGhostsByTile) {
      this.spriteGhostsByTile = new Map();
      for (const ghost of this.spriteGhosts) {
        if (ghost.kind === 'ride') continue;
        const index = (ghost.tileY ?? ghost.y) * map.width + (ghost.tileX ?? ghost.x);
        const list = this.spriteGhostsByTile.get(index);
        if (list) list.push(ghost);
        else this.spriteGhostsByTile.set(index, [ghost]);
      }
    }
    return this.spriteGhostsByTile.get(tile) ?? [];
  }

  private drawFoundationFaces(
    ctx: CanvasRenderingContext2D,
    map: MapData,
    cam: Camera,
    faces: readonly FoundationFace[],
    alpha = 1,
  ): void {
    if (faces.length === 0) return;
    const projected = new Float64Array(2);
    for (const { points, colour } of faces) {
      const quad = points.map((p) => {
        project(
          p.x * TILE_UNITS,
          p.y * TILE_UNITS,
          p.height * Z_STEP,
          map.width,
          map.height,
          cam.rotation,
          projected,
        );
        return { x: projected[0], y: projected[1], height: p.height };
      });
      if (this.surface) this.surface.solidQuad(quad, colour, alpha);
      else {
        ctx.save();
        ctx.fillStyle = `#${colour.toString(16).padStart(6, '0')}`;
        ctx.globalAlpha *= alpha;
        ctx.beginPath();
        ctx.moveTo(quad[0].x, quad[0].y);
        for (const point of quad.slice(1)) ctx.lineTo(point.x, point.y);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
  }

  private drawFoundation(
    ctx: CanvasRenderingContext2D,
    map: MapData,
    cam: Camera,
    x: number,
    y: number,
    level: number,
    source: FoundationSource,
    alpha = 1,
  ): void {
    const geometry = alpha === 1 ? placedSceneryFoundation : sceneryFoundation;
    this.drawFoundationFaces(
      ctx,
      map,
      cam,
      geometry(map, x, y, level, cam.rotation, source),
      alpha,
    );
  }

  /** Draws a sprite preview at the built piece's projected ground pivot and box. */
  private drawSpriteGhost(
    ctx: CanvasRenderingContext2D,
    map: MapData,
    cam: Camera,
    ghost: SpriteGhost,
  ): void {
    if (!this.atlas) return;
    this.anchor(
      ghost.x * TILE_UNITS + TILE_UNITS / 2,
      ghost.y * TILE_UNITS + TILE_UNITS / 2,
      ghost.level * Z_STEP,
      map.width,
      map.height,
      cam.rotation,
      this.pathLow,
    );
    const [name, frameIndex] = ghost.sprite.split('#');
    const entry = this.atlas.resolve(name);
    const frame = entry?.frames[Number(frameIndex ?? 0)] ?? entry?.frames[0];
    const pixelScale = entry?.pixelScale ?? 1;
    const logicalWidth = frame ? frame.width / pixelScale : 0;
    const logicalHeight = frame ? frame.height / pixelScale : 0;
    const radius = Math.max(40, ghost.width ?? logicalWidth, ghost.height ?? logicalHeight);
    if (!this.isVisible(this.pathLow[0]!, this.pathLow[1]!, cam, radius)) return;
    if (ghost.foundation && ghost.tone === 'ok' && frame && this.atlas.pageImage(frame.page)) {
      this.drawFoundation(ctx, map, cam, ghost.x, ghost.y, ghost.level, ghost.foundation, 0.55);
      ctx.save();
      ctx.globalAlpha *= 0.55;
      if (this.surface && ghost.tint) this.surface.spriteTint = ghost.tint;
      if (entry?.native || ghost.edgeWall || ghost.sprite.startsWith('scenery/shrub/'))
        drawAnchoredSprite(ctx, this.atlas, ghost.sprite, this.pathLow[0], this.pathLow[1]);
      else
        drawBoxedSprite(
          ctx,
          this.atlas,
          ghost.sprite,
          this.pathLow[0],
          this.pathLow[1],
          ghost.width ?? logicalWidth,
          ghost.height ?? logicalHeight,
        );
      if (this.surface && ghost.tint) this.surface.spriteTint = 0;
      ctx.restore();
      return;
    }
    if (this.surface && ghost.tint && ghost.tone === 'ok') this.surface.spriteTint = ghost.tint;
    if (
      ghost.sprite.startsWith('scenery/flower-bed/') ||
      ghost.sprite.startsWith('scenery/shrub/') ||
      ghost.sprite.includes('/edge-') ||
      entry?.native
    )
      drawGhostSprite(
        ctx,
        this.atlas,
        ghost.sprite,
        Math.round(this.pathLow[0]!),
        Math.round(this.pathLow[1]!),
        ghost.tone,
      );
    else
      drawGhostSprite(
        ctx,
        this.atlas,
        ghost.sprite,
        this.pathLow[0]!,
        this.pathLow[1]!,
        ghost.tone,
        ghost.width,
        ghost.height,
      );
    if (this.surface && ghost.tint && ghost.tone === 'ok') this.surface.spriteTint = 0;
  }

  private drawPathGhost(
    ctx: CanvasRenderingContext2D,
    map: MapData,
    cam: Camera,
    ghost: PathPieceGhost,
  ): void {
    if (!this.atlas) return;
    this.anchor(
      ghost.x * TILE_UNITS + 128,
      ghost.y * TILE_UNITS + 128,
      ghost.level * Z_STEP,
      map.width,
      map.height,
      cam.rotation,
      this.pathLow,
    );
    if (!this.isVisible(this.pathLow[0], this.pathLow[1], cam, 22)) return;
    drawGhostSprite(
      ctx,
      this.atlas,
      pathElementSprite(ghost.flags, ghost.surface, cam.rotation),
      this.pathLow[0],
      this.pathLow[1],
      ghost.tone,
    );
    for (const rail of queueRailSprites(ghost.flags, cam.rotation, ghost.surface))
      drawGhostSprite(ctx, this.atlas, rail.sprite, this.pathLow[0], this.pathLow[1], ghost.tone);
  }

  /** One queue rail along a tile edge, drawn after the people standing on the tile. */
  private drawQueueRail(
    ctx: CanvasRenderingContext2D,
    map: MapData,
    cam: Camera,
    x: number,
    y: number,
    base: number,
    sprite: string,
  ): void {
    if (!this.atlas) return;
    this.anchor(
      x * TILE_UNITS + 128,
      y * TILE_UNITS + 128,
      base * Z_STEP,
      map.width,
      map.height,
      cam.rotation,
      this.pathLow,
    );
    if (!this.isVisible(this.pathLow[0], this.pathLow[1], cam, 22)) return;
    drawAnchoredSprite(ctx, this.atlas, sprite, this.pathLow[0], this.pathLow[1]);
  }

  /** The park boundary fence: a wall-style sprite on every edge of owned land. */
  private drawParkFence(ctx: CanvasRenderingContext2D, map: MapData, cam: Camera): void {
    const atlas = this.atlas;
    if (!atlas) return;
    const edges = parkBoundaryEdges(map);
    const seeThrough = this.activeVisibility.seeThroughScenery;
    const alpha = seeThrough ? SEE_THROUGH_ALPHA : 1;
    for (let i = 0; i < edges.length; i += 3) {
      const x = edges[i]!;
      const y = edges[i + 1]!;
      const edge = edges[i + 2]!;
      const tile = y * map.width + x;
      const height = map.heights[tile]!;
      if (isBaseAboveCutAway(height, this.activeCutHeight)) continue;
      const z = height * Z_STEP;
      const worldX = x * TILE_UNITS + TILE_UNITS / 2;
      const worldY = y * TILE_UNITS + TILE_UNITS / 2;
      this.enqueue(
        map,
        cam,
        worldX,
        worldY,
        z,
        () => {
          this.anchor(worldX, worldY, z, map.width, map.height, cam.rotation, this.tmp);
          if (!this.isVisible(this.tmp[0]!, this.tmp[1]!, cam, 64)) return;
          this.withAlpha(ctx, alpha, () => {
            drawAnchoredSprite(
              ctx,
              atlas,
              wallSpriteName(PARK_FENCE, edge, map.slope[tile]!, cam.rotation),
              this.tmp[0]!,
              this.tmp[1]!,
            );
          });
        },
        seeThrough,
      );
    }
  }

  private drawSceneryElement(
    ctx: CanvasRenderingContext2D,
    map: MapData,
    cam: Camera,
    offset: number,
    z: number,
    alpha = 1,
  ): void {
    const scenery = map.sceneryElements;
    if (!scenery) return;
    const x = scenery[offset];
    const y = scenery[offset + 1];
    const tile = y * map.width + x;
    const flags = scenery[offset + 3]!;
    const definition = renderedScenery(scenery[offset + 4]);
    if (!definition) return;
    const box = sceneryBox(definition);
    this.anchor(
      x * TILE_UNITS + TILE_UNITS / 2,
      y * TILE_UNITS + TILE_UNITS / 2,
      z,
      map.width,
      map.height,
      cam.rotation,
      this.tmp,
    );
    if (!this.isVisible(this.tmp[0], this.tmp[1], cam, Math.max(box.width, box.height))) return;
    const base = scenery[offset + 2];
    if (definition.id >= 0)
      this.drawFoundation(ctx, map, cam, x, y, base, { item: definition.id, facing: flags }, alpha);
    const slope = scenerySpriteSlope(definition, map.heights[tile], map.slope[tile], base);
    const sprite = placedSceneryKey(definition, x, y, flags, slope, cam.rotation);
    const frame = scenerySpriteFrame(this.tick, this.atlas?.resolve(sprite)?.frames.length ?? 0);
    const colour = packedSceneryColourRgb(map.sceneryColours?.[offset / 5] ?? 0);
    let drewSprite = false;
    this.withAlpha(ctx, alpha, () => {
      if (this.surface && colour) this.surface.spriteTint = colour;
      drewSprite = Boolean(
        this.atlas &&
        (definition.edgeWall ||
        definition.native ||
        definition.sprite === 'flower-bed' ||
        definition.sprite === 'shrub'
          ? drawAnchoredSprite(ctx, this.atlas, sprite, this.tmp[0]!, this.tmp[1]!, frame)
          : drawBoxedSprite(
              ctx,
              this.atlas,
              sprite,
              this.tmp[0]!,
              this.tmp[1]!,
              box.width,
              box.height,
            )),
      );
      if (this.surface && colour) this.surface.spriteTint = 0;
      if (drewSprite) return;
      const crownHeight = Math.max(5, definition.height * Z_PIXELS * 0.55);
      if (definition.category === SceneryCategory.Trees) {
        ctx.fillStyle = '#76502e';
        ctx.fillRect(this.tmp[0] - 1.5, this.tmp[1] - crownHeight * 0.45, 3, crownHeight * 0.45);
        ctx.fillStyle = TREE_COLORS[scenery[offset + 4]] ?? TREE_COLORS[0];
        ctx.beginPath();
        ctx.arc(
          this.tmp[0],
          this.tmp[1] - crownHeight * 0.7,
          Math.max(5, definition.width * 0.22),
          0,
          Math.PI * 2,
        );
        ctx.fill();
      } else if (definition.category === SceneryCategory.Gardens) {
        ctx.fillStyle = '#745135';
        ctx.fillRect(this.tmp[0] - 11, this.tmp[1] - 4, 22, 7);
        for (let flower = 0; flower < 3; flower++) {
          ctx.fillStyle = FLOWER_COLORS[flower];
          ctx.beginPath();
          ctx.arc(this.tmp[0] + (flower - 1) * 6, this.tmp[1] - 2, 2, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (definition.category === SceneryCategory.Fences) {
        ctx.fillStyle = scenery[offset + 4] === 7 ? '#8b8a84' : '#9a7048';
        const vertical = (scenery[offset + 3] & 1) === 1;
        ctx.fillRect(this.tmp[0] - (vertical ? 2 : 12), this.tmp[1] - 9, vertical ? 4 : 24, 3);
        ctx.fillRect(this.tmp[0] - (vertical ? 2 : 12), this.tmp[1] - 3, vertical ? 4 : 24, 3);
      } else {
        ctx.fillStyle = SHRUB_COLOR;
        ctx.fillRect(this.tmp[0] - 10, this.tmp[1] - 7, 20, 8);
      }
    });
    this.visibleCount++;
  }

  private drawRideMarkers(
    ctx: CanvasRenderingContext2D,
    snapshot: Snapshot,
    map: MapData,
    cam: Camera,
  ): void {
    const colors = [
      [RideFlag.EntrancePlaced, RideInfo.EntranceX, RideInfo.EntranceY, 'entrance'],
      [RideFlag.ExitPlaced, RideInfo.ExitX, RideInfo.ExitY, 'exit'],
    ] as const;
    for (let i = 0; i < snapshot.rides.count; i++) {
      const o = i * RIDE_INFO_STRIDE;
      const category = RIDE_CATALOG[snapshot.rideInfo[o + RideInfo.Type] as RideType]?.category;
      if (['shop', 'stall', 'facility'].includes(category ?? '')) continue;
      const flags = snapshot.rideInfo[o + RideInfo.Flags];
      for (const [flag, xField, yField, part] of colors) {
        if ((flags & flag) === 0) continue;
        const x = snapshot.rideInfo[o + xField];
        const y = snapshot.rideInfo[o + yField];
        if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
        const type = snapshot.rideInfo[o + RideInfo.Type] as RideType;
        const worldX = x * TILE_UNITS + 128;
        const worldY = y * TILE_UNITS + 128;
        const liftRiseLevels = snapshot.rideInfo[o + RideInfo.TowerHeight] || LIFT_RISE_LEVELS;
        const levelField =
          part === 'entrance' ? RideInfo.EntranceBaseLevel : RideInfo.ExitBaseLevel;
        const preferredLevel =
          type === RideType.TerraceLift
            ? (snapshot.rideInfo[o + RideInfo.CursorZ] * TRACK_Z_STEP) / Z_STEP +
              (part === 'exit' ? liftRiseLevels : 0)
            : undefined;
        const rideId = snapshot.rideInfo[o + RideInfo.Id]!;
        const hut = rideHutPlacement(
          map,
          type,
          snapshot.rideInfo[o + RideInfo.RideX]!,
          snapshot.rideInfo[o + RideInfo.RideY]!,
          snapshot.rideInfo[o + RideInfo.Dir]!,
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
        const hutLevel =
          type === RideType.TerraceLift
            ? hut.level
            : Math.max(
                hut.level,
                snapshot.rideInfo[o + levelField]!,
                map.heights[y * map.width + x]!,
              );
        if (isBaseAboveCutAway(hutLevel, this.activeCutHeight)) continue;
        const z = hutLevel * Z_STEP;
        const seeThroughHut = this.activeVisibility.seeThroughRides;
        const seeThroughScaffold =
          this.activeVisibility.seeThroughRides || this.activeVisibility.seeThroughPathsAndSupports;
        const hutAlpha = seeThroughHut ? SEE_THROUGH_ALPHA : 1;
        const scaffoldAlpha = seeThroughScaffold ? SEE_THROUGH_ALPHA : 1;
        this.enqueue(
          map,
          cam,
          worldX,
          worldY,
          z,
          () => {
            this.anchor(worldX, worldY, z, map.width, map.height, cam.rotation, this.tmp);
            if (!this.isVisible(this.tmp[0]!, this.tmp[1]!, cam, RIDE_HUT_SPRITE_BOUNDS.y)) return;
            if (
              hutLevel > map.heights[y * map.width + x]! &&
              !hasPathSupportAt(map, x, y, hutLevel)
            ) {
              this.drawFoundationFaces(
                ctx,
                map,
                cam,
                placedRideScaffolding(
                  map,
                  `hut:${x}:${y}`,
                  [[x, y]],
                  hutLevel,
                  cam.rotation,
                  type === RideType.Maze ? 'timber' : 'steel',
                ),
                scaffoldAlpha,
              );
            }
            this.withAlpha(ctx, hutAlpha, () => {
              if (
                !this.atlas ||
                !drawAnchoredSprite(
                  ctx,
                  this.atlas,
                  rideHutSpriteKey(
                    type,
                    part,
                    hut.facing,
                    cam.rotation,
                    snapshot.rideInfo[o + RideInfo.StationStyle],
                  ),
                  this.tmp[0]!,
                  this.tmp[1]!,
                )
              ) {
                ctx.fillStyle = part === 'entrance' ? '#46ae72' : '#d36355';
                ctx.beginPath();
                ctx.arc(this.tmp[0]!, this.tmp[1]! - 4, 5, 0, Math.PI * 2);
                ctx.fill();
              }
            });
          },
          seeThroughHut,
        );
      }
    }
  }

  private drawParkGate(
    ctx: CanvasRenderingContext2D,
    snapshot: Snapshot,
    map: MapData,
    cam: Camera,
  ): void {
    const x = snapshot.park.entranceX;
    const y = snapshot.park.entranceY;
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) return;
    const gateLevel = map.heights[y * map.width + x]!;
    if (isBaseAboveCutAway(gateLevel, this.activeCutHeight)) return;
    const worldX = x * TILE_UNITS + TILE_UNITS / 2;
    const worldY = y * TILE_UNITS + TILE_UNITS / 2;
    const z = gateLevel * Z_STEP;
    const seeThrough = this.activeVisibility.seeThroughScenery;
    const alpha = seeThrough ? SEE_THROUGH_ALPHA : 1;
    this.enqueue(
      map,
      cam,
      worldX,
      worldY,
      z,
      () => {
        this.anchor(worldX, worldY, z, map.width, map.height, cam.rotation, this.tmp);
        if (!this.isVisible(this.tmp[0]!, this.tmp[1]!, cam, 40)) return;
        const key = parkEntranceSpriteKey(map, x, y, cam.rotation);
        this.withAlpha(ctx, alpha, () => {
          if (this.atlas) drawAnchoredSprite(ctx, this.atlas, key, this.tmp[0]!, this.tmp[1]!);
        });
      },
      seeThrough,
    );
  }

  private enqueueSlicedRideScaffolding(
    ctx: CanvasRenderingContext2D,
    snapshot: Snapshot,
    map: MapData,
    cam: Camera,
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
      let minDepth = Infinity;
      for (const [tx, ty] of tiles) {
        if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) continue;
        const ground = map.heights[ty * map.width + tx]!;
        if (base <= ground) continue;
        anyElevated = true;
        const wx = tx * TILE_UNITS + 128;
        const wy = ty * TILE_UNITS + 128;
        const d = anchorKey(map, cam.rotation, wx, wy, base * Z_STEP);
        if (d < minDepth) minDepth = d;
        if (!anyVisible) {
          project(wx, wy, ground * Z_STEP, map.width, map.height, cam.rotation, this.tmp);
          if (
            this.isVisible(this.tmp[0]!, this.tmp[1]!, cam, TILE_W * 2 + (base - ground) * Z_PIXELS)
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
        cam.rotation,
        type === RideType.Maze ? 'timber' : 'steel',
      );
      if (faces.length > 0) {
        const seeThrough =
          this.activeVisibility.seeThroughRides || this.activeVisibility.seeThroughPathsAndSupports;
        const alpha = seeThrough ? SEE_THROUGH_ALPHA : 1;
        this.queueAtDepth(
          minDepth - 0.5,
          () => this.drawFoundationFaces(ctx, map, cam, faces, alpha),
          false,
          seeThrough,
        );
      }
    }
  }

  private drawRides(
    ctx: CanvasRenderingContext2D,
    snapshot: Snapshot,
    map: MapData,
    cam: Camera,
  ): void {
    this.enqueueSlicedRideScaffolding(ctx, snapshot, map, cam);
    const seeThroughRides = this.activeVisibility.seeThroughRides;
    const rideAlpha = seeThroughRides ? SEE_THROUGH_ALPHA : 1;
    const scaffoldAlpha =
      seeThroughRides || this.activeVisibility.seeThroughPathsAndSupports ? SEE_THROUGH_ALPHA : 1;
    for (let i = 0; i < this.rideCells.length; i++) {
      const item = this.rideCells.items[i]!;
      if (isLevelAboveCutAway(item.z / Z_STEP, this.activeCutHeight)) continue;
      this.queueAtDepth(
        item.depth,
        () => this.drawRideCell(ctx, item, snapshot, map, cam, rideAlpha),
        false,
        seeThroughRides,
      );
    }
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

      const tile = tileY * map.width + tileX;
      const isFacility = ['shop', 'stall', 'facility'].includes(definition.category);
      const level = Math.max(
        snapshot.rideInfo[offset + RideInfo.BaseLevel]!,
        isFacility ? stallFloorLevel(map.heights[tile]!, map.slope[tile]!) : map.heights[tile]!,
      );
      if (isBaseAboveCutAway(level, this.activeCutHeight)) continue;
      const z = level * Z_STEP;
      const worldX = tileX * TILE_UNITS + TILE_UNITS / 2;
      const worldY = tileY * TILE_UNITS + TILE_UNITS / 2;
      this.enqueue(
        map,
        cam,
        worldX,
        worldY,
        z,
        () => {
          this.anchor(worldX, worldY, z, map.width, map.height, cam.rotation, this.tmp);
          const colour = isFacility
            ? 0
            : rideColourRgb(snapshot.rideInfo[offset + RideInfo.VehicleColour]);
          const key = isFacility
            ? facilitySpriteKey(type, snapshot.rideInfo[offset + RideInfo.Dir]!, cam.rotation)
            : rideSpriteKey(type, cam.rotation);
          const entry = this.atlas?.resolve(key);
          const frameIndex = rideSpriteFrame(
            snapshot.rideInfo[offset + RideInfo.Phase]!,
            snapshot.tick,
            entry?.frames.length ?? 1,
            snapshot.rideInfo[offset + RideInfo.PhaseProgress]!,
          );
          const frame = entry?.frames[frameIndex] ?? entry?.frames[0];
          if (frame && this.atlas) {
            const pixelScale = entry!.pixelScale ?? 1;
            const margin =
              Math.max(frame.width - entry!.anchor.x, entry!.anchor.x, frame.height) / pixelScale;
            if (!this.isVisible(this.tmp[0]!, this.tmp[1]!, cam, margin)) return;
            if (isFacility) {
              this.drawFoundation(ctx, map, cam, tileX, tileY, level, { facing: 0 }, rideAlpha);
            } else if (level > map.heights[tile]!) {
              this.drawFoundationFaces(
                ctx,
                map,
                cam,
                placedRideScaffolding(
                  map,
                  `flat:${tileX}:${tileY}`,
                  [[tileX, tileY]],
                  level,
                  cam.rotation,
                ),
                scaffoldAlpha,
              );
            }
            this.withAlpha(ctx, rideAlpha, () => {
              if (this.surface) this.surface.spriteTint = colour;
              drawAnchoredSprite(ctx, this.atlas!, key, this.tmp[0]!, this.tmp[1]!, frameIndex);
              if (this.surface) this.surface.spriteTint = 0;
            });
          } else {
            if (!this.isVisible(this.tmp[0]!, this.tmp[1]!, cam, 8)) return;
            this.withAlpha(ctx, rideAlpha, () => {
              ctx.fillStyle = '#6f75bd';
              ctx.fillRect(this.tmp[0]! - 4, this.tmp[1]! - 4, 8, 8);
            });
          }
          this.visibleCount++;
        },
        seeThroughRides,
      );
    }
    for (const ghost of this.spriteGhosts) {
      if (ghost.kind !== 'ride') continue;
      const worldX = ghost.x * TILE_UNITS + TILE_UNITS / 2;
      const worldY = ghost.y * TILE_UNITS + TILE_UNITS / 2;
      this.enqueue(
        map,
        cam,
        worldX,
        worldY,
        ghost.level * Z_STEP,
        () => this.drawSpriteGhost(ctx, map, cam, ghost),
        true,
      );
    }
  }

  /** One footprint slice of a flat ride; a slice missing from the atlas is simply not drawn. */
  private drawRideCell(
    ctx: CanvasRenderingContext2D,
    item: RideCellDraw,
    snapshot: Snapshot,
    map: MapData,
    cam: Camera,
    alpha = 1,
  ): void {
    const atlas = this.atlas;
    const entry = atlas?.resolve(item.key);
    if (!atlas || !entry) return;
    this.anchor(item.x, item.y, item.z, map.width, map.height, cam.rotation, this.tmp);
    const frameIndex = rideSpriteFrame(
      item.phase,
      snapshot.tick,
      entry.frames.length,
      item.phaseProgress,
    );
    const frame = entry.frames[frameIndex] ?? entry.frames[0]!;
    const pixelScale = entry.pixelScale ?? 1;
    const margin =
      Math.max(frame.width - entry.anchor.x, entry.anchor.x, frame.height) / pixelScale;
    if (!this.isVisible(this.tmp[0]!, this.tmp[1]!, cam, margin)) return;
    this.withAlpha(ctx, alpha, () => {
      if (this.surface) this.surface.spriteTint = item.colour;
      drawAnchoredSprite(ctx, atlas, item.key, this.tmp[0]!, this.tmp[1]!, frameIndex);
      if (this.surface) this.surface.spriteTint = 0;
    });
    this.visibleCount++;
  }

  /** Draws coaster track, supports and cars from the atlas in painter order; false without art. */
  private drawCoasters(
    ctx: CanvasRenderingContext2D,
    snapshot: Snapshot,
    map: MapData,
    cam: Camera,
  ): boolean {
    const atlas = this.atlas;
    if (!atlas) return false;
    const scene = this.coasterScene;
    scene.build(
      snapshot,
      map,
      cam.rotation,
      this.undergroundView,
      this.trenches.tiles,
      this.trackHeatmap,
    );
    const hasSprite = scene.items
      .slice(0, scene.length)
      .some((item) => atlas.resolve(item.key.split('#')[0]));
    if (!hasSprite) return false;
    const items = scene.items.slice(0, scene.length);
    items.sort((a, b) => a.depth - b.depth);
    const t = this.tmp;
    ctx.imageSmoothingEnabled = false;
    for (const item of items) {
      if (isLevelAboveCutAway(item.z / Z_STEP, this.activeCutHeight)) continue;
      const seeThrough =
        this.activeVisibility.seeThroughRides ||
        (item.part === 'support' && this.activeVisibility.seeThroughPathsAndSupports);
      const translucent = item.xray || seeThrough;
      this.queueAtDepth(
        item.depth,
        () => {
          this.anchor(item.x, item.y, item.z, map.width, map.height, cam.rotation, t);
          if (!this.isVisible(t[0]!, t[1]!, cam, COASTER_CULL_RADIUS)) return;
          if (item.xray) {
            if (this.surface) this.surface.anchorHeight += XRAY_HEIGHT_BOOST;
            ctx.globalAlpha = XRAY_ALPHA;
          } else if (seeThrough) {
            ctx.globalAlpha = SEE_THROUGH_ALPHA;
          }
          if (this.surface) this.surface.spriteTint = scene.colourOf(item);
          const drawn = drawAnchoredSprite(ctx, atlas, item.key, t[0]!, t[1]!);
          if (this.surface) this.surface.spriteTint = 0;
          if (translucent) ctx.globalAlpha = 1;
          if (drawn) {
            this.visibleCount++;
          } else if (item.key.includes('/track/') || item.key.startsWith('track/')) {
            ctx.fillStyle = '#cf5650';
            ctx.fillRect(t[0]! - 5, t[1]! - 5, 10, 10);
            this.visibleCount++;
          }
        },
        false,
        translucent,
      );
    }
    return true;
  }

  private drawTrackHeatmapRibbon(
    ctx: CanvasRenderingContext2D,
    map: MapData,
    cam: Camera,
    heatmap: TrackHeatmap,
  ): void {
    const viewportWidth = this.cw / this.dpr;
    const viewportHeight = this.ch / this.dpr;
    const cx = viewportWidth / 2;
    const cy = viewportHeight / 2;
    const zoom = cam.zoom;
    const coreWidth = Math.max(4.8, Math.min(13, 6.4 * zoom));
    const casingWidth = coreWidth + Math.max(2.4, Math.min(5.2, 2.8 * zoom));
    const pad = casingWidth + 16;
    const zLift = 10;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Pass 1: subtle dark casing
    ctx.strokeStyle = 'rgba(13, 20, 36, 0.72)';
    ctx.lineWidth = casingWidth;
    ctx.beginPath();
    for (let i = 0; i < heatmap.segments.length; i++) {
      const s = heatmap.segments[i]!;
      project(s.x1, s.y1, s.z1 + zLift, map.width, map.height, cam.rotation, this.heatmapA);
      project(s.x2, s.y2, s.z2 + zLift, map.width, map.height, cam.rotation, this.heatmapB);
      const sx1 = cx + (this.heatmapA[0]! - cam.x) * zoom;
      const sy1 = cy + (this.heatmapA[1]! - cam.y) * zoom;
      const sx2 = cx + (this.heatmapB[0]! - cam.x) * zoom;
      const sy2 = cy + (this.heatmapB[1]! - cam.y) * zoom;
      if (
        (sx1 < -pad && sx2 < -pad) ||
        (sx1 > viewportWidth + pad && sx2 > viewportWidth + pad) ||
        (sy1 < -pad && sy2 < -pad) ||
        (sy1 > viewportHeight + pad && sy2 > viewportHeight + pad)
      )
        continue;
      ctx.moveTo(sx1, sy1);
      ctx.lineTo(sx2, sy2);
    }
    ctx.stroke();

    // Pass 2: vivid per-segment colored ribbon
    ctx.lineWidth = coreWidth;
    ctx.globalAlpha = 0.94;
    for (let i = 0; i < heatmap.segments.length; i++) {
      const s = heatmap.segments[i]!;
      project(s.x1, s.y1, s.z1 + zLift, map.width, map.height, cam.rotation, this.heatmapA);
      project(s.x2, s.y2, s.z2 + zLift, map.width, map.height, cam.rotation, this.heatmapB);
      const sx1 = cx + (this.heatmapA[0]! - cam.x) * zoom;
      const sy1 = cy + (this.heatmapA[1]! - cam.y) * zoom;
      const sx2 = cx + (this.heatmapB[0]! - cam.x) * zoom;
      const sy2 = cy + (this.heatmapB[1]! - cam.y) * zoom;
      if (
        (sx1 < -pad && sx2 < -pad) ||
        (sx1 > viewportWidth + pad && sx2 > viewportWidth + pad) ||
        (sy1 < -pad && sy2 < -pad) ||
        (sy1 > viewportHeight + pad && sy2 > viewportHeight + pad)
      )
        continue;
      ctx.strokeStyle = rgbHex(s.color);
      ctx.beginPath();
      ctx.moveTo(sx1, sy1);
      ctx.lineTo(sx2, sy2);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawLayer(
    ctx: CanvasRenderingContext2D,
    layer: SnapshotLayer,
    map: MapData,
    cam: Camera,
    r: number,
    color: string | readonly string[],
    skip?: (word: number) => boolean,
  ): void {
    const d = layer.data;
    const t = this.tmp;
    for (let i = 0, o = 0; i < layer.count; i++, o += SNAPSHOT_STRIDE) {
      if (skip?.(d[o + 3])) continue;
      const x = d[o]!;
      const y = d[o + 1]!;
      const z = d[o + 2]!;
      if (isLevelAboveCutAway(z / Z_STEP, this.activeCutHeight)) continue;
      const metadata = d[o + 3]!;
      this.enqueue(map, cam, x, y, z, () => {
        ctx.fillStyle = typeof color === 'string' ? color : (color[metadata & 0xff] ?? color[0]);
        this.anchor(x, y, z, map.width, map.height, cam.rotation, t);
        if (!this.isVisible(t[0]!, t[1]!, cam, r * 2)) return;
        ctx.fillRect(t[0]! - r, t[1]! - r, r * 2, r * 2);
        this.visibleCount++;
      });
    }
  }

  private drawLitter(
    ctx: CanvasRenderingContext2D,
    layer: SnapshotLayer,
    map: MapData,
    cam: Camera,
  ): void {
    const data = layer.data;
    const t = this.tmp;
    for (let index = 0, offset = 0; index < layer.count; index++, offset += SNAPSHOT_STRIDE) {
      const x = data[offset]!;
      const y = data[offset + 1]!;
      const z = data[offset + 2]! + PATH_SURFACE_Z;
      if (isLevelAboveCutAway(z / Z_STEP, this.activeCutHeight)) continue;
      const kind = data[offset + 3]! & 0xff;
      this.enqueue(map, cam, x, y, z, () => {
        this.anchor(x, y, z, map.width, map.height, cam.rotation, t);
        if (!this.isVisible(t[0]!, t[1]!, cam, 8)) return;
        if (
          !this.atlas ||
          !drawBoxedSprite(
            ctx,
            this.atlas,
            litterSpriteName(kind, cam.rotation),
            t[0]!,
            t[1]!,
            LITTER_SPRITE_SIZE.width,
            LITTER_SPRITE_SIZE.height,
          )
        ) {
          ctx.fillStyle = kind === 1 ? '#9fc35b' : '#6b4f2a';
          ctx.fillRect(t[0]! - 2, t[1]! - 1, 4, 2);
        }
        this.visibleCount++;
      });
    }
  }

  private appendAnimals(
    ctx: CanvasRenderingContext2D,
    snapshot: Snapshot,
    map: MapData,
    cam: Camera,
  ): void {
    const atlas = this.atlas;
    if (!atlas) return;
    const t = this.tmp;
    const { animals: layer, tick, animalIds } = snapshot;
    for (let i = 0, offset = 0; i < layer.count; i++, offset += SNAPSHOT_STRIDE) {
      const sprite = animalSprite(layer.data[offset + 3]!, tick, cam.rotation, animalIds[i]);
      if (!sprite) continue;
      const entry = atlas.resolve(sprite.slice(0, sprite.lastIndexOf('#')));
      const frame = entry?.frames[0];
      if (!entry || !frame) continue;
      const pixelScale = entry.pixelScale ?? 1;
      const x = layer.data[offset]!;
      const y = layer.data[offset + 1]!;
      const z = layer.data[offset + 2]!;
      if (isLevelAboveCutAway(z / Z_STEP, this.activeCutHeight)) continue;
      this.enqueue(map, cam, x, y, z, () => {
        this.anchor(x, y, z, map.width, map.height, cam.rotation, t);
        if (!this.isVisible(t[0]!, t[1]!, cam, Math.max(frame.width, frame.height) / pixelScale))
          return;
        if (drawAnchoredSprite(ctx, atlas, sprite, t[0]!, t[1]!)) this.visibleCount++;
      });
    }
  }

  private readonly guestOverlays: string[] = [];
  private readonly guestOffset = new Float64Array(2);

  private drawGuests(
    ctx: CanvasRenderingContext2D,
    snapshot: Snapshot,
    map: MapData,
    cam: Camera,
  ): void {
    if (this.activeVisibility.hideGuestsAndStaff) return;
    const { guests: layer, guestIds, tick, guestDetails } = snapshot;
    const d = layer.data;
    const t = this.tmp;
    for (let i = 0, o = 0; i < layer.count; i++, o += SNAPSHOT_STRIDE) {
      const metadata = d[o + 3]!;
      if (isRidingGuestRow(metadata) || i === this.heldGuestSlot) continue;
      if (isLevelAboveCutAway(d[o + 2]! / Z_STEP, this.activeCutHeight)) continue;
      if (isDrowningGuestRow(metadata)) {
        const x = d[o]!;
        const y = d[o + 1]!;
        const drownZ =
          d[o + 2]! - WATER_BANK.surfaceInset + DROWNING_GUEST_LIFT_PX * (Z_STEP / Z_PIXELS);
        const art =
          EffectArt.DrowningGuest +
          drowningGuestOffset(metadata, tick, this.reducedMotion?.matches ?? false);
        this.enqueue(map, cam, x, y, drownZ, () => {
          this.anchor(x, y, drownZ, map.width, map.height, cam.rotation, t);
          if (!this.isVisible(t[0]!, t[1]!, cam, DROWNING_GUEST_SIZE)) return;
          if (this.surface && !this.recordIds) {
            this.surface.effectSprite(
              canvasEffectFrame(art),
              t[0]!,
              t[1]!,
              DROWNING_GUEST_SIZE,
              DROWNING_GUEST_SIZE,
              drownZ / Z_STEP,
              DROWNING_GUEST_SIZE / Z_PIXELS,
              1,
            );
          } else {
            ctx.save();
            ctx.translate(t[0]! - DROWNING_GUEST_SIZE / 2, t[1]! - DROWNING_GUEST_SIZE / 2);
            ctx.scale(DROWNING_GUEST_SIZE / 64, DROWNING_GUEST_SIZE / 64);
            paintEffectCell(ctx, art, 0, 0);
            ctx.restore();
          }
          this.visibleCount++;
        });
        continue;
      }
      guestRenderOffset(guestIds[i] ?? 0, metadata, this.guestOffset);
      const x = d[o]! + this.guestOffset[0]!;
      const y = d[o + 1]! + this.guestOffset[1]!;
      const z = d[o + 2]! + PATH_SURFACE_Z;
      const inventory = guestDetails[i * GUEST_DETAIL_STRIDE + GUEST_INVENTORY_OFFSET] ?? 0;
      this.enqueue(map, cam, x, y, z, () => {
        this.anchor(x, y, z, map.width, map.height, cam.rotation, t);
        if (!this.isVisible(t[0]!, t[1]!, cam, GUEST_BOX.height)) return;
        const sprite = guestSpriteName(metadata, tick, cam.rotation, inventory);
        if (!this.atlas || !drawAnchoredSprite(ctx, this.atlas, sprite, t[0]!, t[1]!)) {
          ctx.fillStyle = GUEST_TINTS[(metadata & 0xff) % GUEST_TINTS.length];
          ctx.fillRect(t[0]! - 1.5, t[1]! - 1.5, 3, 3);
        }
        if (this.atlas)
          for (const overlay of guestOverlaySprites(
            metadata,
            inventory,
            tick,
            cam.rotation,
            this.guestOverlays,
          ))
            drawAnchoredSprite(ctx, this.atlas, overlay, t[0]!, t[1]!);
        this.visibleCount++;
      });
    }
  }

  popBalloon(id: number, color: number, x: number, y: number, z: number): void {
    this.poppedBalloons.add(id);
    this.parkEffects.addBalloonPop(x, y, z, color, performance.now());
  }

  isBalloonPopped(id: number): boolean {
    return this.poppedBalloons.has(id);
  }

  private drawReleasedBalloons(
    ctx: CanvasRenderingContext2D,
    layer: SnapshotLayer,
    tick: number,
    map: MapData,
    cam: Camera,
  ): void {
    if (this.activeVisibility.hideGuestsAndStaff) return;
    const atlas = this.atlas;
    if (!atlas) return;
    const t = this.tmp;
    forEachReleasedBalloon(
      layer,
      tick,
      this.reducedMotion?.matches ?? false,
      (x, y, z, _id, color) => {
        if (isLevelAboveCutAway(z / Z_STEP, this.activeCutHeight)) return;
        this.enqueue(map, cam, x, y, z, () => {
          this.anchor(x, y, z, map.width, map.height, cam.rotation, t);
          if (!this.isVisible(t[0]!, t[1]!, cam, GUEST_BOX.height)) return;
          const spriteKey = releasedBalloonSprite(color);
          if (
            drawAnchoredSprite(ctx, atlas, spriteKey, t[0]!, t[1]!) ||
            drawAnchoredSprite(ctx, atlas, RELEASED_BALLOON_SPRITE, t[0]!, t[1]!)
          )
            this.visibleCount++;
        });
      },
      this.poppedBalloons,
    );
  }

  private drawStaff(
    ctx: CanvasRenderingContext2D,
    layer: SnapshotLayer,
    map: MapData,
    cam: Camera,
    tick: number,
  ): void {
    if (this.activeVisibility.hideGuestsAndStaff) return;
    const d = layer.data;
    const t = this.tmp;
    for (let i = 0, o = 0; i < layer.count; i++, o += SNAPSHOT_STRIDE) {
      const x = d[o]!;
      const y = d[o + 1]!;
      const z = d[o + 2]! + PATH_SURFACE_Z;
      const metadata = d[o + 3]!;
      if (i === this.heldStaffSlot) continue;
      if (isLevelAboveCutAway(z / Z_STEP, this.activeCutHeight)) continue;
      this.enqueue(map, cam, x, y, z, () => {
        this.anchor(x, y, z, map.width, map.height, cam.rotation, t);
        if (!this.isVisible(t[0]!, t[1]!, cam, Math.max(STAFF_BOX.height, 24))) return;
        const kind = metadata & 0xff;
        const sprite = `${staffRowSpriteKey(metadata, cam.rotation)}#${walkingFrame(tick)}`;
        if (!drawAnchoredSprite(ctx, this.atlas!, sprite, t[0]!, t[1]!))
          drawBoxedSprite(
            ctx,
            this.atlas!,
            staffSpriteName(kind),
            t[0]!,
            t[1]!,
            STAFF_BOX.width,
            STAFF_BOX.height,
          );
        this.visibleCount++;
      });
    }
  }

  /** Flower beds that are stored as grounds effects rather than map scenery elements. */
  private drawGroundProps(
    ctx: CanvasRenderingContext2D,
    map: MapData,
    cam: Camera,
    snapshot: Snapshot | null,
    tile: number,
    x: number,
    y: number,
  ): void {
    const atlas = this.atlas;
    if (!atlas) return;
    const z = sceneryGroundZ(map.heights[tile]!, map.slope[tile]!, cam.rotation);
    const worldX = x * TILE_UNITS + TILE_UNITS / 2;
    const worldY = y * TILE_UNITS + TILE_UNITS / 2;
    const place = (name: string, offsetZ: number, width: number, height: number): void => {
      this.anchor(worldX, worldY, z + offsetZ, map.width, map.height, cam.rotation, this.tmp);
      if (!this.isVisible(this.tmp[0], this.tmp[1], cam, Math.max(width, height))) return;
      const drawn = name.includes('/flower-bed/')
        ? drawAnchoredSprite(ctx, atlas, name, this.tmp[0], this.tmp[1])
        : drawBoxedSprite(ctx, atlas, name, this.tmp[0], this.tmp[1], width, height);
      if (drawn) this.visibleCount++;
    };
    if (snapshot && ((snapshot.grounds[tile] ?? 0) & FLOWER_BED) !== 0)
      place(
        flowerBedSpriteName(x, y, cam.rotation, map.slope[tile]!),
        flowerBedGroundZ(map.heights[tile]!, map.slope[tile]!, cam.rotation) - z,
        FLOWER_BED_BOX.width,
        FLOWER_BED_BOX.height,
      );
  }

  private isVisible(x: number, y: number, cam: Camera, margin: number): boolean {
    const halfWidth = this.cw / (cam.zoom * this.dpr) / 2 + margin;
    const halfHeight = this.ch / (cam.zoom * this.dpr) / 2 + margin;
    return Math.abs(x - cam.x) <= halfWidth && Math.abs(y - cam.y) <= halfHeight;
  }

  dispose(): void {
    for (const target of this.viewportRenderers.values()) target.renderer.dispose();
    this.viewportRenderers.clear();
    if (this.tileCaptureRenderer) {
      this.tileCaptureRenderer.renderer.dispose();
      this.tileCaptureRenderer = null;
    }
    this.ctx = null;
    this.map = null;
  }
}

function unrotateForDraw(
  x: number,
  y: number,
  width: number,
  height: number,
  rotation: Camera['rotation'],
  out: Int32Array,
): void {
  const [ux, uy] = unrotateTile(x, y, width, height, rotation);
  out[0] = ux;
  out[1] = uy;
}
