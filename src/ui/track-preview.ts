import { TILE_UNITS, Z_STEP } from '../sim/core/constants';
import { project } from '../render/projection';
import type { Rotation } from '../render/projection';
import type { Camera, SpriteGhost } from '../render/renderer';
import { DIR_DX, DIR_DY } from '../sim/map/tile-map';
import { TrackResult } from '../sim/track/track-types';
import type { TrackGhost } from './coaster-panel';
import { footprintTiles } from './track-tool';
import { RIDE_CATALOG, RideType } from '../sim/rides/ride-types';
import { drawAnchoredSprite } from '../render/canvas-atlas';
import { spritePages } from '../render/sprite-pages';
import type { CanvasAtlas } from '../render/canvas-atlas';
import {
  facilitySpriteKey,
  rideCellSpriteKey,
  rideSpriteKey,
  observationTowerPartSpriteKey,
  terraceLiftPartSpriteKey,
  towerBaseCellSpriteKey,
  towerPartSpriteKey,
} from '../render/world-art';
import {
  defaultRideHeight,
  isModularTowerRide,
  towerParts,
  towerRestLevel,
} from '../sim/rides/observation-tower';
import type { ObservationTowerPart } from '../sim/rides/observation-tower';
import { LIFT_RISE_LEVELS } from '../sim/track/pieces/water-transport';
import { PieceId } from '../sim/track/catalog';
import { isSlicedRide } from '../render/ride-scene';
import { rideFootprintTiles } from '../sim/rides/ride-footprint';
import { trackPreviewSprites } from './track-preview-art';

const VALID_FILL = 'rgba(90, 225, 130, 0.45)';
const INVALID_FILL = 'rgba(235, 80, 70, 0.5)';
const ENTRY_MARK = 'rgba(255, 245, 200, 0.95)';
const GROUND_OK_FILL = 'rgba(255, 208, 64, 0.34)';
const GROUND_OK_STROKE = 'rgba(255, 242, 150, 0.96)';
const GROUND_BAD_FILL = 'rgba(235, 72, 66, 0.38)';
const GROUND_BAD_STROKE = 'rgba(255, 170, 160, 0.96)';
const GROUND_HALO = 'rgba(16, 20, 18, 0.72)';
const PLUMB_OK_STROKE = 'rgba(255, 244, 170, 0.94)';
const PLUMB_BAD_STROKE = 'rgba(255, 165, 155, 0.94)';
const ARROW_OK_COLOR = 'rgb(255, 244, 145)';
const ARROW_BAD_COLOR = 'rgb(255, 125, 110)';

/** Piece ID of the initial station / dock / platform for a tracked ride. */
export function starterStationPieceId(type: RideType): number {
  const course = RIDE_CATALOG[type]?.trackRules?.course;
  if (course === 'lift') return PieceId.liftPlatform;
  if (course === 'hire') return PieceId.harborDock;
  return PieceId.Station;
}

/** Number of starter station tiles auto-placed on the first click for a tracked ride. */
export function starterStationMaxCount(type: RideType): number {
  const course = RIDE_CATALOG[type]?.trackRules?.course;
  return course === 'lift' || course === 'hire' || course === 'golf' ? 1 : 3;
}

export interface RidePlacementGhost {
  type: RideType;
  x: number;
  y: number;
  /** Quarter turns the footprint is rotated by. */
  dir: number;
  /** Height level of a flat ride's floor or starter station. */
  baseLevel: number;
  facing: number;
  valid: boolean;
  towerHeight?: number;
  mazeSize?: number;
  /** Number of starter station tiles to preview for a custom tracked ride. */
  starterCount?: number;
}

/**
 * The world-space sprites of a ride or stall preview: the ride's entrance hut, the facility
 * sprite facing its path, or one slice per footprint tile of a flat ride, in the camera's
 * rotation. Slices stand at the ride's floor level, so a large ride previews at its full footprint
 * and depth-sorts per tile like the built ride.
 */
export function rideGhostSprites(
  ghost: RidePlacementGhost,
  map: PreviewMap,
  rotation: Rotation,
): SpriteGhost[] {
  const def = RIDE_CATALOG[ghost.type];
  const tone = ghost.valid ? 'ok' : 'refused';
  const inside = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < map.width && y < map.height;
  if (isSlicedRide(ghost.type)) {
    if (isModularTowerRide(ghost.type)) {
      const height = ghost.towerHeight ?? defaultRideHeight(ghost.type);
      const rest = towerRestLevel(ghost.type);
      if (ghost.type === RideType.ObservationTower) {
        const parts: Array<[ObservationTowerPart, number]> = [
          ...towerParts(ghost.type, height).map(
            ({ part, level }): [ObservationTowerPart, number] => [part, ghost.baseLevel + level],
          ),
          ['cabin', ghost.baseLevel + rest],
        ];
        return parts.map(([part, level]) => ({
          x: ghost.x,
          y: ghost.y,
          level,
          sprite: observationTowerPartSpriteKey(part, rotation),
          kind: 'ride',
          tone,
        }));
      }
      const tiles = rideFootprintTiles(def, ghost.x, ghost.y, ghost.dir);
      const ghosts: SpriteGhost[] = [];
      tiles.forEach(([x, y], cell) => {
        if (!inside(x, y)) return;
        ghosts.push({
          x,
          y,
          level: ghost.baseLevel,
          sprite: towerBaseCellSpriteKey(ghost.type, cell, ghost.dir, rotation),
          kind: 'ride',
          tone,
        });
      });
      if (inside(ghost.x, ghost.y)) {
        for (const { part, level } of towerParts(ghost.type, height)) {
          if (part === 'base') continue;
          ghosts.push({
            x: ghost.x,
            y: ghost.y,
            level: ghost.baseLevel + level,
            sprite: towerPartSpriteKey(ghost.type, part, rotation, ghost.dir),
            kind: 'ride',
            tone,
          });
        }
        ghosts.push({
          x: ghost.x,
          y: ghost.y,
          level: ghost.baseLevel + rest,
          sprite: towerPartSpriteKey(ghost.type, 'cabin', rotation, ghost.dir),
          kind: 'ride',
          tone,
        });
      }
      return ghosts;
    }
    const tiles = rideFootprintTiles(def, ghost.x, ghost.y, ghost.dir, ghost.mazeSize);
    const ghosts: SpriteGhost[] = [];
    tiles.forEach(([x, y], cell) => {
      if (!inside(x, y)) return;
      ghosts.push({
        x,
        y,
        level: ghost.baseLevel,
        sprite: rideCellSpriteKey(ghost.type, cell, ghost.dir, rotation, ghost.mazeSize),
        kind: 'ride',
        tone,
      });
    });
    return ghosts;
  }
  const { x, y } = ghost;
  if (!inside(x, y)) return [];
  if (def.usesTrack) {
    const pieceId = starterStationPieceId(ghost.type);
    const dir = ghost.dir & 3;
    const cells = trackPreviewSprites(ghost.type, pieceId, dir, rotation, 0);
    const count = Math.max(1, ghost.starterCount ?? 1);
    const level = ghost.baseLevel;
    const ghosts: SpriteGhost[] = [];
    for (const cell of cells) {
      const spriteName = cell.key.split('#')[0]!;
      spritePages.resolve(spriteName, 'high');
    }
    for (let step = 0; step < count; step++) {
      const sx = x + DIR_DX[dir]! * step;
      const sy = y + DIR_DY[dir]! * step;
      for (const cell of cells) {
        const cx = sx + cell.dx;
        const cy = sy + cell.dy;
        if (!inside(cx, cy)) continue;
        ghosts.push({
          x: cx,
          y: cy,
          level,
          sprite: cell.key,
          kind: 'ride',
          tone,
        });
      }
    }
    if (ghost.type === RideType.TerraceLift && pieceId === PieceId.liftPlatform) {
      const rise = ghost.towerHeight ?? LIFT_RISE_LEVELS;
      const shaftKey = terraceLiftPartSpriteKey('shaft', dir, rotation);
      const topKey = terraceLiftPartSpriteKey('top', dir, rotation);
      spritePages.resolve(shaftKey, 'high');
      spritePages.resolve(topKey, 'high');
      for (let l = 0; l < rise; l++) {
        ghosts.push({ x, y, level: level + l, sprite: shaftKey, kind: 'ride', tone });
      }
      ghosts.push({ x, y, level: level + rise, sprite: topKey, kind: 'ride', tone });
    }
    return ghosts;
  }
  const facility = ['shop', 'stall', 'facility'].includes(def.category);
  const sprite = facility
    ? facilitySpriteKey(ghost.type, ghost.facing, rotation)
    : rideSpriteKey(ghost.type, rotation);
  return [
    {
      x,
      y,
      level:
        facility || (def.usesTrack && def.allowsWater)
          ? ghost.baseLevel
          : (map.heights?.[y * map.width + x] ?? 0),
      sprite,
      kind: 'ride',
      tone,
      ...(facility && { foundation: { facing: ghost.facing } }),
    },
  ];
}

/** A tile a refused placement points at; drawn red. */
export interface TileGhost {
  x: number;
  y: number;
}

export interface PreviewMap {
  width: number;
  height: number;
  heights?: Uint8Array;
  slope?: Uint8Array;
  waterLevel?: Uint8Array;
}

const TILE_CORNER_OFFSETS = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
] as const;

/** Corner heights (in land levels) of a terrain or water tile in world corner order. */
export function groundTileCornerLevels(
  map: PreviewMap,
  tx: number,
  ty: number,
): [number, number, number, number] {
  const index = ty * map.width + tx;
  const base = map.heights?.[index] ?? 0;
  const mask = map.slope?.[index] ?? 0;
  const water = map.waterLevel?.[index] ?? 0;
  const waterFloor = water > base ? water : 0;
  return [
    Math.max(base + (mask & 1), waterFloor),
    Math.max(base + ((mask >> 1) & 1), waterFloor),
    Math.max(base + ((mask >> 2) & 1), waterFloor),
    Math.max(base + ((mask >> 3) & 1), waterFloor),
  ];
}

/**
 * Draws a crisp directional arrow on tile (`tx`, `ty`) at height `level` pointing in world
 * cardinal direction `dir` (0 = +x, 1 = +y, 2 = -x, 3 = -y).
 */
export function drawDirectionArrow(
  ctx: CanvasRenderingContext2D,
  tx: number,
  ty: number,
  level: number,
  dir: number,
  map: PreviewMap,
  camera: Camera,
  viewport: { width: number; height: number },
  ok = true,
): void {
  const d = dir & 3;
  const dx = DIR_DX[d]!;
  const dy = DIR_DY[d]!;
  const z = level * Z_STEP;
  const from = new Float64Array(2);
  const to = new Float64Array(2);
  project(
    (tx + 0.5 - dx * 0.34) * TILE_UNITS,
    (ty + 0.5 - dy * 0.34) * TILE_UNITS,
    z,
    map.width,
    map.height,
    camera.rotation,
    from,
  );
  project(
    (tx + 0.5 + dx * 0.42) * TILE_UNITS,
    (ty + 0.5 + dy * 0.42) * TILE_UNITS,
    z,
    map.width,
    map.height,
    camera.rotation,
    to,
  );
  const fx = viewport.width / 2 + (from[0]! - camera.x) * camera.zoom;
  const fy = viewport.height / 2 + (from[1]! - camera.y) * camera.zoom;
  const ex = viewport.width / 2 + (to[0]! - camera.x) * camera.zoom;
  const ey = viewport.height / 2 + (to[1]! - camera.y) * camera.zoom;
  const angle = Math.atan2(ey - fy, ex - fx);
  const head = Math.max(8, Math.min(16, 10 * Math.sqrt(camera.zoom)));
  const shaftWidth = Math.max(2.5, Math.min(4.5, 3 * Math.sqrt(camera.zoom)));
  const color = ok ? ARROW_OK_COLOR : ARROW_BAD_COLOR;
  const shaftEndX = ex - Math.cos(angle) * head * 0.55;
  const shaftEndY = ey - Math.sin(angle) * head * 0.55;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = GROUND_HALO;
  ctx.lineWidth = shaftWidth + 3.5;
  ctx.beginPath();
  ctx.moveTo(fx, fy);
  ctx.lineTo(shaftEndX, shaftEndY);
  ctx.stroke();

  ctx.strokeStyle = color;
  ctx.lineWidth = shaftWidth;
  ctx.beginPath();
  ctx.moveTo(fx, fy);
  ctx.lineTo(shaftEndX, shaftEndY);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(ex + Math.cos(angle) * 1.5, ey + Math.sin(angle) * 1.5);
  ctx.lineTo(ex - Math.cos(angle - 0.55) * head, ey - Math.sin(angle - 0.55) * head);
  ctx.lineTo(ex - Math.cos(angle + 0.55) * head, ey - Math.sin(angle + 0.55) * head);
  ctx.closePath();
  ctx.strokeStyle = GROUND_HALO;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

/** Transparent canvas over the game view that outlines the track piece about to be placed. */
export class TrackPreviewOverlay {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly corner = new Float64Array(2);
  private atlas: CanvasAtlas | null = null;
  private hasContent = false;
  /** Viewport corners of each footprint tile of the drawn track preview, four (x, y) pairs each. */
  private ghostTiles: number[][] = [];

  constructor(parent: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'track-preview';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.hidden = true;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas is unavailable');
    this.ctx = ctx;
    parent.append(this.canvas);
    this.atlas = spritePages;
    spritePages.start();
  }

  draw(
    ghost: TrackGhost | null,
    map: PreviewMap,
    camera: Camera,
    viewport: { width: number; height: number },
    pixelRatio: number,
    tileGhost: TileGhost | null = null,
    circuitGhosts: readonly TrackGhost[] = [],
  ): void {
    const { canvas, ctx } = this;
    if (!ghost && !tileGhost && !circuitGhosts.length && !this.hasContent) return;
    const width = Math.round(viewport.width * pixelRatio);
    const height = Math.round(viewport.height * pixelRatio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.clearRect(0, 0, viewport.width, viewport.height);
    const active = ghost !== null || tileGhost !== null || circuitGhosts.length > 0;
    if (!active && this.hasContent) {
      // Force GPU-backed 2D canvases to flush cleared pixels when switching tools.
      canvas.width = 0;
      canvas.width = width;
    }
    this.hasContent = active;
    canvas.hidden = !active;
    if (tileGhost) this.drawTileGhost(tileGhost, map, camera, viewport);
    this.ghostTiles = [];
    if (ghost) this.drawTrackGhost(ghost, map, camera, viewport, this.ghostTiles);
    for (const piece of circuitGhosts) this.drawTrackGhost(piece, map, camera, viewport);
  }

  private drawTrackGhost(
    ghost: TrackGhost,
    map: PreviewMap,
    camera: Camera,
    viewport: { width: number; height: number },
    hitTiles?: number[][],
  ): void {
    const { ctx } = this;
    const ok = ghost.status === TrackResult.Ok;
    const fill = ok ? VALID_FILL : INVALID_FILL;
    const tiles = footprintTiles(
      ghost.piece,
      ghost.placement.x,
      ghost.placement.y,
      ghost.placement.dir,
    );
    const z = ghost.level * Z_STEP;

    // 1. Ground-tile footprint highlight + vertical plumb drop guides when elevated above ground.
    for (const [tx, ty] of tiles) {
      if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) continue;
      const corners = groundTileCornerLevels(map, tx, ty);
      const centerGroundLevel = (corners[0] + corners[1] + corners[2] + corners[3]) / 4;
      if (ghost.level <= centerGroundLevel + 1e-4) continue;
      this.drawGroundFootprint(tx, ty, corners, map, camera, viewport, ok);
      this.drawPlumbLine(tx, ty, z, centerGroundLevel * Z_STEP, map, camera, viewport, ok);
    }

    // 2. Elevated / ground-level track footprint quad(s).
    ctx.fillStyle = fill;
    ctx.strokeStyle = ENTRY_MARK;
    ctx.lineWidth = 1.5;
    for (const [tx, ty] of tiles) {
      const quad: number[] | undefined = hitTiles && [];
      if (quad) hitTiles?.push(quad);
      ctx.beginPath();
      this.corners(tx, ty, z, map, camera, viewport, (x, y, first) => {
        quad?.push(x, y);
        if (first) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // 3. Track / station piece sprite preview (high-priority lazy category fetch).
    if (this.atlas) {
      ctx.globalAlpha = 0.78;
      const cells = trackPreviewSprites(
        ghost.rideType,
        ghost.piece.id,
        ghost.placement.dir,
        camera.rotation,
        0,
      );
      for (const cell of cells) {
        this.atlas.resolve(cell.key.split('#')[0]!, 'high');
        project(
          (ghost.placement.x + cell.dx) * TILE_UNITS + TILE_UNITS / 2,
          (ghost.placement.y + cell.dy) * TILE_UNITS + TILE_UNITS / 2,
          z,
          map.width,
          map.height,
          camera.rotation,
          this.corner,
        );
        ctx.save();
        ctx.translate(
          viewport.width / 2 + (this.corner[0] - camera.x) * camera.zoom,
          viewport.height / 2 + (this.corner[1] - camera.y) * camera.zoom,
        );
        ctx.scale(camera.zoom, camera.zoom);
        drawAnchoredSprite(ctx, this.atlas, cell.key, 0, 0);
        ctx.restore();
      }
      if (ghost.rideType === RideType.TerraceLift && ghost.piece.id === PieceId.liftPlatform) {
        const rise = ghost.liftRise ?? LIFT_RISE_LEVELS;
        const liftParts: Array<{ key: string; levelZ: number }> = [];
        const shaftKey = terraceLiftPartSpriteKey('shaft', ghost.placement.dir, camera.rotation);
        for (let l = 0; l < rise; l++) liftParts.push({ key: shaftKey, levelZ: z + l * Z_STEP });
        liftParts.push({
          key: terraceLiftPartSpriteKey('top', ghost.placement.dir, camera.rotation),
          levelZ: z + rise * Z_STEP,
        });
        for (const part of liftParts) {
          this.atlas.resolve(part.key, 'high');
          project(
            ghost.placement.x * TILE_UNITS + TILE_UNITS / 2,
            ghost.placement.y * TILE_UNITS + TILE_UNITS / 2,
            part.levelZ,
            map.width,
            map.height,
            camera.rotation,
            this.corner,
          );
          ctx.save();
          ctx.translate(
            viewport.width / 2 + (this.corner[0] - camera.x) * camera.zoom,
            viewport.height / 2 + (this.corner[1] - camera.y) * camera.zoom,
          );
          ctx.scale(camera.zoom, camera.zoom);
          drawAnchoredSprite(ctx, this.atlas, part.key, 0, 0);
          ctx.restore();
        }
      }
      ctx.globalAlpha = 1;
    }

    // 4. Crisp directional arrow on station previews so rotation is immediately unmistakable.
    if (ghost.piece.shape === 'station') {
      drawDirectionArrow(
        ctx,
        ghost.placement.x,
        ghost.placement.y,
        ghost.level,
        ghost.placement.dir,
        map,
        camera,
        viewport,
        ok,
      );
    }
  }

  private drawGroundFootprint(
    tx: number,
    ty: number,
    corners: readonly [number, number, number, number],
    map: PreviewMap,
    camera: Camera,
    viewport: { width: number; height: number },
    ok: boolean,
  ): void {
    const { ctx } = this;
    ctx.save();
    ctx.beginPath();
    TILE_CORNER_OFFSETS.forEach(([dx, dy], i) => {
      project(
        (tx + dx) * TILE_UNITS,
        (ty + dy) * TILE_UNITS,
        corners[i]! * Z_STEP,
        map.width,
        map.height,
        camera.rotation as Rotation,
        this.corner,
      );
      const px = viewport.width / 2 + (this.corner[0]! - camera.x) * camera.zoom;
      const py = viewport.height / 2 + (this.corner[1]! - camera.y) * camera.zoom;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fillStyle = ok ? GROUND_OK_FILL : GROUND_BAD_FILL;
    ctx.fill();
    ctx.strokeStyle = GROUND_HALO;
    ctx.lineWidth = 3.2;
    ctx.stroke();
    ctx.strokeStyle = ok ? GROUND_OK_STROKE : GROUND_BAD_STROKE;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  }

  private drawPlumbLine(
    tx: number,
    ty: number,
    topZ: number,
    groundZ: number,
    map: PreviewMap,
    camera: Camera,
    viewport: { width: number; height: number },
    ok: boolean,
  ): void {
    const { ctx } = this;
    const cx = tx * TILE_UNITS + TILE_UNITS / 2;
    const cy = ty * TILE_UNITS + TILE_UNITS / 2;
    project(cx, cy, topZ, map.width, map.height, camera.rotation as Rotation, this.corner);
    const topX = viewport.width / 2 + (this.corner[0]! - camera.x) * camera.zoom;
    const topY = viewport.height / 2 + (this.corner[1]! - camera.y) * camera.zoom;
    project(cx, cy, groundZ, map.width, map.height, camera.rotation as Rotation, this.corner);
    const botX = viewport.width / 2 + (this.corner[0]! - camera.x) * camera.zoom;
    const botY = viewport.height / 2 + (this.corner[1]! - camera.y) * camera.zoom;

    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.lineCap = 'round';
    ctx.strokeStyle = GROUND_HALO;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(topX, topY);
    ctx.lineTo(botX, botY);
    ctx.stroke();

    ctx.strokeStyle = ok ? PLUMB_OK_STROKE : PLUMB_BAD_STROKE;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(topX, topY);
    ctx.lineTo(botX, botY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.arc(botX, botY, 3, 0, Math.PI * 2);
    ctx.fillStyle = ok ? GROUND_OK_STROKE : GROUND_BAD_STROKE;
    ctx.strokeStyle = GROUND_HALO;
    ctx.lineWidth = 1.5;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private drawTileGhost(
    ghost: TileGhost,
    map: PreviewMap,
    camera: Camera,
    viewport: { width: number; height: number },
  ): void {
    const { x, y } = ghost;
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) return;
    const z = (map.heights?.[y * map.width + x] ?? 0) * Z_STEP;
    ctxPath(this.ctx, INVALID_FILL, ENTRY_MARK, (visit) =>
      this.corners(x, y, z, map, camera, viewport, visit),
    );
  }

  /** Whether a viewport point lies on a tile of the track preview drawn last. */
  hits(x: number, y: number): boolean {
    return this.ghostTiles.some((quad) => {
      let inside = false;
      for (let i = 0, j = quad.length - 2; i < quad.length; j = i, i += 2) {
        const [xi, yi, xj, yj] = [quad[i], quad[i + 1], quad[j], quad[j + 1]];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
      return inside;
    });
  }

  dispose(): void {
    this.canvas.remove();
    this.atlas = null;
  }

  private corners(
    tx: number,
    ty: number,
    z: number,
    map: PreviewMap,
    camera: Camera,
    viewport: { width: number; height: number },
    visit: (x: number, y: number, first: boolean) => void,
  ): void {
    const offsets = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ] as const;
    offsets.forEach(([dx, dy], i) => {
      project(
        (tx + dx) * TILE_UNITS,
        (ty + dy) * TILE_UNITS,
        z,
        map.width,
        map.height,
        camera.rotation as Rotation,
        this.corner,
      );
      visit(
        viewport.width / 2 + (this.corner[0] - camera.x) * camera.zoom,
        viewport.height / 2 + (this.corner[1] - camera.y) * camera.zoom,
        i === 0,
      );
    });
  }
}

function ctxPath(
  ctx: CanvasRenderingContext2D,
  fill: string,
  stroke: string,
  draw: (visit: (x: number, y: number, first: boolean) => void) => void,
): void {
  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  draw((x, y, first) => (first ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}
