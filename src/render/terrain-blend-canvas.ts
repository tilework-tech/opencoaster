import type { TerrainMaterialKey } from '../sim/map/styles';
import type { CanvasAtlas } from './canvas-atlas';
import type { MapData } from './renderer';
import type { PageFrame } from './sprite-pages';
import {
  terrainBlendMaterial,
  terrainCornerBlendMaterial,
  terrainCornerFeatherSprite,
  terrainEdgeGrounding,
  terrainFeatherSprite,
  terrainGroundingSprite,
} from './terrain-blend';
import { terrainSurfaceSpriteName } from './world-art';

interface BlendedTerrain {
  image: CanvasImageSource;
  frame: PageFrame;
}

const TEXTURE_LIMIT = 512;

/** Reuses the same precomposed material transitions and contact grounding on every matching tile. */
export class CanvasTerrainBlend {
  private map: MapData | null = null;
  private rotation = -1;
  private readonly tileKeys = new Map<number, readonly string[] | null>();
  private readonly textures = new Map<string, BlendedTerrain>();

  resolve(
    atlas: CanvasAtlas,
    map: MapData,
    rotation: number,
    x: number,
    y: number,
    surface: TerrainMaterialKey,
  ): BlendedTerrain | null {
    if (typeof document === 'undefined' || !atlas.isLoaded('world')) return null;
    if (this.map !== map || this.rotation !== rotation) {
      this.map = map;
      this.rotation = rotation;
      this.tileKeys.clear();
    }
    const tile = y * map.width + x;
    let names = this.tileKeys.get(tile);
    if (names === undefined) {
      const overlays: string[] = [];
      for (let edge = 0; edge < 4; edge++) {
        const neighbor = terrainBlendMaterial(map, x, y, edge, surface);
        if (neighbor) overlays.push(terrainFeatherSprite(neighbor, (edge + rotation) & 3));
      }
      for (let corner = 0; corner < 4; corner++) {
        const neighbor = terrainCornerBlendMaterial(map, x, y, corner, surface);
        if (neighbor) overlays.push(terrainCornerFeatherSprite(neighbor, (corner + rotation) & 3));
      }
      for (let edge = 0; edge < 4; edge++) {
        const grounding = terrainEdgeGrounding(map, x, y, edge, surface);
        if (grounding) overlays.push(terrainGroundingSprite(grounding, (edge + rotation) & 3));
      }
      names = overlays.length ? [terrainSurfaceSpriteName(surface), ...overlays] : null;
      this.tileKeys.set(tile, names);
    }
    if (!names) return null;
    const key = names.join('|');
    const found = this.textures.get(key);
    if (found) return found;

    const base = atlas.resolve(names[0]!)?.frames[0];
    if (!base) return null;
    const offscreen =
      typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(base.width, base.height) : null;
    const canvas = offscreen ?? document.createElement('canvas');
    canvas.width = base.width;
    canvas.height = base.height;
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
    if (!ctx) return null;
    for (const name of names) {
      const frame = atlas.resolve(name)?.frames[0];
      const sprite = frame && atlas.pageImage(frame.page);
      if (!frame || !sprite) return null;
      ctx.drawImage(
        sprite,
        frame.x,
        frame.y,
        frame.width,
        frame.height,
        0,
        0,
        canvas.width,
        canvas.height,
      );
    }
    const texture = {
      image: offscreen?.transferToImageBitmap() ?? canvas,
      frame: { page: -1, x: 0, y: 0, width: canvas.width, height: canvas.height },
    };
    if (this.textures.size >= TEXTURE_LIMIT) {
      const oldest = this.textures.keys().next().value!;
      const previous = this.textures.get(oldest);
      this.textures.delete(oldest);
      if (typeof ImageBitmap === 'function' && previous?.image instanceof ImageBitmap)
        previous.image.close();
    }
    this.textures.set(key, texture);
    return texture;
  }
}
