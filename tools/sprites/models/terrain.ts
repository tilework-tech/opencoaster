import type { TerrainMaterialKey } from '../../../src/sim/map/styles';
import { hash2, orderedDither, voronoi } from '../noise';

export const TERRAIN_TEXTURE_SIZE = 96;

type TerrainSample = readonly [shade: number, warmth: number];

function periodicNoise(u: number, v: number, cells: number, seed: number): number {
  const x = u * cells;
  const y = v * cells;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const at = (dx: number, dy: number) =>
    hash2((((ix + dx) % cells) + cells) % cells, (((iy + dy) % cells) + cells) % cells, seed);
  const ease = (t: number) => t * t * (3 - 2 * t);
  const tx = ease(x - ix);
  const ty = ease(y - iy);
  const top = at(0, 0) * (1 - tx) + at(1, 0) * tx;
  const bottom = at(0, 1) * (1 - tx) + at(1, 1) * tx;
  return top * (1 - ty) + bottom * ty;
}

function terrainSample(key: TerrainMaterialKey, x: number, y: number): TerrainSample {
  const u = x / TERRAIN_TEXTURE_SIZE;
  const v = y / TERRAIN_TEXTURE_SIZE;
  const patches = periodicNoise(u, v, 4, 29) - 0.5;
  const clumps = periodicNoise(u, v, 12, 13) - 0.5;
  const grit = hash2(x, y, 43) - 0.5;
  const dither = orderedDither(x, y) * 3;
  const tileUnit = TERRAIN_TEXTURE_SIZE / 4;

  switch (key) {
    case 'grass':
    case 'meadow':
    case 'savanna-grass': {
      const dry = key === 'savanna-grass';
      const blade =
        periodicNoise(u + Math.sin(v * Math.PI * 2) * 0.025, v, 24, 19) > (dry ? 0.7 : 0.65);
      const tuft = clumps > 0.09 && hash2(x >> 2, y >> 2, 5) > 0.43;
      const sun = blade ? 14 : tuft ? 8 : 0;
      return [patches * 24 + clumps * 18 + grit * 12 + sun + dither, patches * 11 + sun * 0.4];
    }
    case 'sand':
    case 'rose-sand':
    case 'desert-sand': {
      const waves = Math.sin((v * (key === 'desert-sand' ? 6 : 8) + patches * 0.35) * Math.PI * 2);
      return [
        patches * 17 + waves * 5 + grit * 15 + (grit < -0.44 ? -11 : 0) + dither,
        -patches * 10,
      ];
    }
    case 'dirt':
    case 'rainforest-floor': {
      const litter = periodicNoise(u, v, 21, 73);
      const leaf = litter > 0.73 ? (key === 'dirt' ? 9 : 21) : 0;
      return [patches * 29 + clumps * 20 + grit * 19 + leaf + dither, leaf * 0.75 - patches * 9];
    }
    case 'rock':
    case 'basalt': {
      const facet = voronoi(u - 0.5, v - 0.5, 6, 21);
      const face = (hash2(facet.id, 1, 7) - 0.5) * 32;
      const edge = facet.gap < 0.09 ? -20 : facet.gap < 0.23 ? 9 : 0;
      return [face + edge + patches * 15 + clumps * 12 + grit * 16 + dither, face * 0.32];
    }
    case 'frost':
    case 'tundra-snow': {
      const crust = clumps > 0.18 ? 9 : 0;
      const glint = grit > 0.46 ? 9 : 0;
      const blueShadow = patches < -0.13 ? 7 : 0;
      return [patches * 28 + clumps * 19 + grit * 8 + crust + glint + dither, -blueShadow];
    }
    case 'wetland-mud': {
      const pool = patches + clumps * 0.24;
      const slick = pool < -0.04 && pool > -0.11 ? 10 : 0;
      return [pool * 50 + slick + grit * 16 + dither, pool * 19 - slick * 0.55];
    }
    case 'checker':
      return [
        ((Math.floor(x / tileUnit) + Math.floor(y / tileUnit)) % 2 === 0 ? 36 : -28) + grit * 9,
        0,
      ];
    case 'grid':
      return [(x % tileUnit < 2 || y % tileUnit < 2 ? 35 : 0) + patches * 16 + grit * 10, 0];
  }
}

export function terrainTexture(key: TerrainMaterialKey, color: string): Uint8Array {
  const size = TERRAIN_TEXTURE_SIZE;
  const rgba = new Uint8Array(size * size * 4);
  const rgb = Number.parseInt(color.slice(1), 16);
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [shade, warmth] = terrainSample(key, x, y);
      const i = (y * size + x) * 4;
      rgba[i] = clamp((rgb >> 16) + shade + warmth);
      rgba[i + 1] = clamp(((rgb >> 8) & 255) + shade);
      rgba[i + 2] = clamp((rgb & 255) + shade - warmth);
      rgba[i + 3] = 255;
    }
  }
  return rgba;
}
