import type { TerrainMaterialKey } from '../sim/map/styles';
import type { CanvasAtlas } from './canvas-atlas';
import type { MapData } from './renderer';
import type { PageFrame } from './sprite-pages';
import { terrainBlendMaterial, terrainFeatherSprite } from './terrain-blend';
import { terrainSurfaceSpriteName } from './world-art';

interface BlendedTerrain {
  image: HTMLCanvasElement;
  frame: PageFrame;
}

const TEXTURE_LIMIT = 256;

/** Reuses the same precomposed material transitions on every tile with that edge pattern. */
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
      const edges = [];
      for (let edge = 0; edge < 4; edge++) {
        const neighbor = terrainBlendMaterial(map, x, y, edge, surface);
        if (neighbor) edges.push(terrainFeatherSprite(neighbor, (edge + rotation) & 3));
      }
      names = edges.length ? [terrainSurfaceSpriteName(surface), ...edges] : null;
      this.tileKeys.set(tile, names);
    }
    if (!names) return null;
    const key = names.join('|');
    const found = this.textures.get(key);
    if (found) return found;

    const base = atlas.resolve(names[0]!)?.frames[0];
    if (!base) return null;
    const image = document.createElement('canvas');
    image.width = base.width;
    image.height = base.height;
    const ctx = image.getContext('2d');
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
        image.width,
        image.height,
      );
    }
    const texture = {
      image,
      frame: { page: -1, x: 0, y: 0, width: image.width, height: image.height },
    };
    if (this.textures.size >= TEXTURE_LIMIT)
      this.textures.delete(this.textures.keys().next().value!);
    this.textures.set(key, texture);
    return texture;
  }
}
