import type { MapData, SpriteGhost } from '../../render/renderer';
import type { Rotation } from '../../render/projection';
import { MAX_SCENERY_BRUSH_TILES, sceneryBrushTiles } from '../../sim/map/scenery-brush';
import type {
  SceneryBrush,
  SceneryBrushPaint,
  SceneryBrushPreview,
  SceneryBrushSize,
  SceneryBrushTile,
} from '../../sim/map/scenery-brush';
import { SCENERY_BY_ID, SceneryResult } from '../../sim/map/scenery';
import { OWNED, RIGHTS_OWNED, Surface } from '../../sim/map/tile-map';
import type { SimClient } from '../../worker/sim-client';
import { flowerbedPreviewGhost } from './flowerbed-preview';
import { sceneryPreviewGhost } from './scenery-preview';

export interface SceneryBrushSettings {
  paint: SceneryBrushPaint;
  size: SceneryBrushSize;
}

export class SceneryStroke {
  readonly tiles = new Map<number, SceneryBrushTile>();

  constructor(
    readonly settings: SceneryBrushSettings,
    private readonly map: Pick<MapData, 'width' | 'height'>,
    public last: SceneryBrushTile,
  ) {
    this.add(last);
  }

  add(anchor: SceneryBrushTile): void {
    for (const tile of sceneryBrushTiles(anchor, this.settings.size, this.map)) {
      if (this.tiles.size === MAX_SCENERY_BRUSH_TILES) return;
      this.tiles.set(tile.y * this.map.width + tile.x, tile);
    }
  }

  brush(): SceneryBrush {
    return { ...this.settings.paint, tiles: [...this.tiles.values()] };
  }
}

/** Draw the footprint immediately while the worker checks the full placement rules. */
function draftBrush(brush: SceneryBrush, map: MapData): SceneryBrushPreview[] {
  return brush.tiles.map(({ x, y }) => {
    const tile = y * map.width + x;
    const ownership = map.ownership?.[tile] ?? OWNED;
    let result = SceneryResult.Ok;
    if ((ownership & (OWNED | RIGHTS_OWNED)) === 0) result = SceneryResult.NotOwned;
    else if ('flowers' in brush) {
      if (map.surface[tile] !== Surface.Grass) result = SceneryResult.Blocked;
    } else if (SCENERY_BY_ID[brush.item]?.aquatic) {
      if ((map.waterLevel?.[tile] ?? 0) <= map.heights[tile]) result = SceneryResult.NeedsWater;
    } else if ((map.waterLevel?.[tile] ?? 0) > map.heights[tile]) result = SceneryResult.Underwater;
    return { x, y, result };
  });
}

/** Holds one authoritative request in flight as the cursor moves. */
export class SceneryBrushGhosts {
  private request: SceneryBrush | null = null;
  private map: MapData | null = null;
  private result: SceneryBrushPreview[] = [];
  private pending = false;
  private requestedAt = -Infinity;
  private requestedBrush: SceneryBrush | null = null;
  private requestedMap: MapData | null = null;
  private drawnResult: SceneryBrushPreview[] | null = null;
  private drawnView: Rotation | null = null;
  private ghosts: SpriteGhost[] = [];

  constructor(private readonly sim: SimClient) {}

  update(
    brush: SceneryBrush | null,
    map: MapData | null,
    view: Rotation,
    now: number,
  ): SpriteGhost[] {
    if (this.request !== brush || this.map !== map) {
      this.request = brush;
      this.map = map;
      this.result = brush && map ? draftBrush(brush, map) : [];
    }
    if (!brush || !map) return [];
    const changed = brush !== this.requestedBrush || map !== this.requestedMap;
    // Keep fast strokes within the multiplayer preview request budget.
    if (!this.pending && now - this.requestedAt >= (changed ? 75 : 500)) {
      this.pending = true;
      this.requestedAt = now;
      this.requestedBrush = brush;
      this.requestedMap = map;
      void this.sim.previewSceneryBrush(brush).then((result) => {
        this.pending = false;
        if (result.length > 0 && this.request === brush && this.map === map) this.result = result;
      });
    }
    if (this.drawnResult !== this.result || this.drawnView !== view) {
      this.drawnResult = this.result;
      this.drawnView = view;
      this.ghosts = this.result.map(({ x, y, result }) => {
        const tile = y * map.width + x;
        const level = map.heights[tile];
        const slopeMask = map.slope[tile];
        if ('flowers' in brush)
          return {
            ...flowerbedPreviewGhost(x, y, level, slopeMask, view),
            tone: result === SceneryResult.Ok && brush.flowers ? 'ok' : 'refused',
          };
        return sceneryPreviewGhost(
          {
            x,
            y,
            level,
            slopeMask,
            item: brush.item,
            rotation: brush.rotation,
            viewRotation: view,
          },
          result,
        );
      });
    }
    return this.ghosts;
  }
}
