import { TILE_UNITS, Z_STEP } from '../sim/core/constants';
import { project } from '../render/projection';
import type { Rotation } from '../render/projection';
import type { Camera, SpriteGhost } from '../render/renderer';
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
  rideHutSpriteKey,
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

export interface RidePlacementGhost {
  type: RideType;
  x: number;
  y: number;
  /** Quarter turns the footprint is rotated by. */
  dir: number;
  /** Height level of a flat ride's floor. */
  baseLevel: number;
  facing: number;
  valid: boolean;
  towerHeight?: number;
  mazeSize?: number;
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
  const facility = ['shop', 'stall', 'facility'].includes(def.category);
  const sprite = def.usesTrack
    ? rideHutSpriteKey(ghost.type, 'entrance', ghost.facing, rotation)
    : facility
      ? facilitySpriteKey(ghost.type, ghost.facing, rotation)
      : rideSpriteKey(ghost.type, rotation);
  return [
    {
      x,
      y,
      level: facility ? ghost.baseLevel : (map.heights?.[y * map.width + x] ?? 0),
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

interface PreviewMap {
  width: number;
  height: number;
  heights?: Uint8Array;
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
    const fill = ghost.status === TrackResult.Ok ? VALID_FILL : INVALID_FILL;
    const tiles = footprintTiles(
      ghost.piece,
      ghost.placement.x,
      ghost.placement.y,
      ghost.placement.dir,
    );
    const z = ghost.level * Z_STEP;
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
    if (this.atlas) {
      ctx.globalAlpha = 0.72;
      const cells = trackPreviewSprites(
        ghost.rideType,
        ghost.piece.id,
        ghost.placement.dir,
        camera.rotation,
        0,
      );
      for (const cell of cells) {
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
        ctx.scale(camera.zoom * 0.75, camera.zoom * 0.75);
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
          ctx.scale(camera.zoom * 0.75, camera.zoom * 0.75);
          drawAnchoredSprite(ctx, this.atlas, part.key, 0, 0);
          ctx.restore();
        }
      }
      ctx.globalAlpha = 1;
    }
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
