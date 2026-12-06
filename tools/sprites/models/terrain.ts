import type { TerrainMaterialKey } from '../../../src/sim/map/styles';
import { hash2, orderedDither, voronoi } from '../noise';

export const TERRAIN_TEXTURE_SIZE = 96;

type TerrainDelta = readonly [dr: number, dg: number, db: number];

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

function terrainSample(key: TerrainMaterialKey, x: number, y: number): TerrainDelta {
  const u = x / TERRAIN_TEXTURE_SIZE;
  const v = y / TERRAIN_TEXTURE_SIZE;
  const patches = periodicNoise(u, v, 4, 29) - 0.5;
  const clumps = periodicNoise(u, v, 12, 13) - 0.5;
  const fine = periodicNoise(u, v, 24, 53) - 0.5;
  const grit = hash2(x, y, 43) - 0.5;
  const dither = orderedDither(x, y) * 2.5;
  const tileUnit = TERRAIN_TEXTURE_SIZE / 4;

  switch (key) {
    case 'grass': {
      // Lush sunlit emerald mowed turf: subtle micro-mow brush + crisp sunlit blades + cool emerald depth.
      const mowMicro = Math.sin(u * Math.PI * 4) * 3.5;
      const bladeField = periodicNoise(u + Math.sin(v * Math.PI * 2) * 0.02, v * 1.0, 32, 19);
      const sunlitTip = bladeField > 0.67 ? 1 : 0;
      const deepRoot = bladeField < 0.28 ? 1 : 0;
      const clover = clumps > 0.14 && hash2(x >> 1, y >> 1, 7) > 0.62 ? 1 : 0;
      const base = patches * 14 + clumps * 13 + fine * 10 + grit * 9 + mowMicro + dither;
      const dr = base * 0.88 + sunlitTip * 16 + clover * 10 - deepRoot * 11;
      const dg = base * 1.12 + sunlitTip * 22 + clover * 14 - deepRoot * 8;
      const db = base * 0.62 + sunlitTip * 2 + clover * 4 + deepRoot * 3;
      return [dr, dg, db];
    }
    case 'meadow': {
      // Sunlit wildflower-kissed spring meadow with rich golden-chartreuse blades and dappled depth.
      const blade = periodicNoise(u, v, 28, 31);
      const tip = blade > 0.63 ? 1 : 0;
      const blossom = hash2(x >> 1, y >> 1, 91) > 0.968 ? 1 : 0;
      const base = patches * 18 + clumps * 16 + fine * 11 + grit * 10 + dither;
      return [
        base * 1.05 + tip * 18 + blossom * 56,
        base * 1.12 + tip * 20 + blossom * 48,
        base * 0.55 + tip * 2 + blossom * 8,
      ];
    }
    case 'savanna-grass': {
      // Warm sunlit golden-ochre savanna tufts with sun-bleached dry grass tips and terracotta soil specks.
      const stalk = periodicNoise(u * 1.0, v + Math.sin(u * Math.PI * 2) * 0.03, 24, 23);
      const goldenTip = stalk > 0.66 ? 1 : 0;
      const soil = clumps < -0.18 && grit < -0.15 ? 1 : 0;
      const base = patches * 20 + clumps * 16 + fine * 12 + grit * 12 + dither;
      return [
        base * 1.12 + goldenTip * 22 + soil * 6,
        base * 0.98 + goldenTip * 17 - soil * 14,
        base * 0.52 + goldenTip * 4 - soil * 12,
      ];
    }
    case 'sand':
    case 'desert-sand': {
      // Sun-baked diagonal wind-carved sand ripples with warm sunlit crests and fine quartz sparkle.
      const freq = key === 'desert-sand' ? 6 : 8;
      const wave = Math.sin(((u * 0.35 + v) * freq + patches * 0.45) * Math.PI * 2);
      const crest = wave > 0.55 ? (wave - 0.55) * 28 : 0;
      const trough = wave < -0.55 ? (-wave - 0.55) * 18 : 0;
      const sparkle = grit > 0.47 ? 16 : 0;
      const pebble = grit < -0.45 ? -14 : 0;
      const base = patches * 14 + fine * 8 + grit * 10 + pebble + dither;
      return [
        base + crest * 1.05 - trough * 0.72 + sparkle,
        base * 0.94 + crest * 0.92 - trough * 0.95 + sparkle,
        base * 0.72 + crest * 0.55 - trough * 0.85 + sparkle * 0.8,
      ];
    }
    case 'rose-sand': {
      // Warm sunlit Martian / red-rock terracotta sand with sculpted crimson-ochre wind ripples.
      const wave = Math.sin(((u * 0.25 + v) * 7 + patches * 0.4) * Math.PI * 2);
      const crest = wave > 0.45 ? (wave - 0.45) * 24 : 0;
      const trough = wave < -0.45 ? (-wave - 0.45) * 22 : 0;
      const ironPebble = grit < -0.43 ? -18 : grit > 0.46 ? 12 : 0;
      const base = patches * 18 + clumps * 12 + grit * 12 + ironPebble + dither;
      return [
        base * 1.12 + crest * 1.15 - trough * 0.78,
        base * 0.82 + crest * 0.78 - trough * 1.02,
        base * 0.65 + crest * 0.42 - trough * 0.82,
      ];
    }
    case 'dirt': {
      // Rich sunlit terracotta-loam earth with scattered river pebbles and organic clods.
      const pebble = periodicNoise(u, v, 24, 71) > 0.76 ? 14 : 0;
      const crack = clumps < -0.22 ? -14 : 0;
      const base = patches * 24 + clumps * 18 + grit * 15 + crack + dither;
      return [base * 1.08 + pebble * 1.1, base * 0.94 + pebble * 0.95, base * 0.76 + pebble * 0.75];
    }
    case 'rainforest-floor': {
      // Lush tropical mossy humus with vibrant emerald moss cushions and warm fallen leaves.
      const moss = periodicNoise(u, v, 8, 61);
      const mossPatch = moss > 0.56 ? (moss - 0.56) * 65 : 0;
      const leaf = periodicNoise(u, v, 22, 73) > 0.74 ? 1 : 0;
      const base = patches * 22 + clumps * 16 + grit * 14 + dither;
      return [
        base * 0.92 - mossPatch * 0.35 + leaf * 28,
        base * 1.04 + mossPatch * 0.95 + leaf * 22,
        base * 0.72 - mossPatch * 0.25 + leaf * 4,
      ];
    }
    case 'rock':
    case 'basalt': {
      // Chiseled polygonal stone facets with crisp sunlit bevels and cool blue-slate crevices.
      const facet = voronoi(u - 0.5, v - 0.5, 6, 21);
      const face = (hash2(facet.id, 1, 7) - 0.5) * 34;
      const crevice = facet.gap < 0.095 ? 1 : 0;
      const bevel = !crevice && facet.gap < 0.23 ? (facet.light > 0 ? 18 : -10) : 0;
      const base = face + bevel + patches * 12 + clumps * 10 + grit * 14 + dither;
      return [base * 0.96 - crevice * 30, base * 0.99 - crevice * 26, base * 1.08 - crevice * 18];
    }
    case 'frost':
    case 'tundra-snow': {
      // Sunlit sparkling snow & glacier crust with crisp sky-blue shadow pockets and ice glints.
      const drift = Math.sin((u * 3 + v * 5 + patches * 0.5) * Math.PI * 2) * 8;
      const crust = clumps > 0.14 ? 12 : 0;
      const glint = grit > 0.45 ? 24 : 0;
      const hollow = patches < -0.1 ? (-patches - 0.1) * 48 : 0;
      const base = patches * 18 + clumps * 14 + drift + grit * 6 + crust + dither;
      return [
        base * 0.88 - hollow * 1.1 + glint,
        base * 0.96 - hollow * 0.45 + glint,
        base * 1.08 + hollow * 0.55 + glint,
      ];
    }
    case 'wetland-mud': {
      // Mossy marshland hummocks with glossy sky-reflecting shallow pools.
      const pool = patches + clumps * 0.26;
      const water = pool < -0.08 ? 1 : 0;
      const sheen = pool < -0.04 && pool > -0.12 ? 16 : 0;
      const moss = pool > 0.14 ? 14 : 0;
      const base = pool * 38 + grit * 12 + dither;
      return [
        base * 0.88 - water * 14 - moss * 0.3 + sheen * 0.65,
        base * 1.02 - water * 4 + moss * 1.15 + sheen * 0.95,
        base * 0.84 + water * 16 - moss * 0.25 + sheen * 1.15,
      ];
    }
    case 'checker': {
      const lx = x % tileUnit;
      const ly = y % tileUnit;
      const lightSquare = (Math.floor(x / tileUnit) + Math.floor(y / tileUnit)) % 2 === 0;
      const bevel =
        lx === 0 || ly === 0 ? 12 : lx === tileUnit - 1 || ly === tileUnit - 1 ? -14 : 0;
      const vShift = (lightSquare ? 40 : -32) + bevel + grit * 8 + dither * 0.6;
      return [vShift * 1.02, vShift, vShift * (lightSquare ? 0.96 : 1.08)];
    }
    case 'grid': {
      const lx = x % tileUnit;
      const ly = y % tileUnit;
      const line = lx < 2 || ly < 2;
      const bevel = lx === 2 || ly === 2 ? -10 : 0;
      const base = (line ? 42 : bevel) + patches * 12 + grit * 8 + dither * 0.6;
      return [base * 0.88, base * 1.0, base * (line ? 1.18 : 1.05)];
    }
  }
}

export function terrainTexture(key: TerrainMaterialKey, color: string): Uint8Array {
  const size = TERRAIN_TEXTURE_SIZE;
  const rgba = new Uint8Array(size * size * 4);
  const rgb = Number.parseInt(color.slice(1), 16);
  const baseR = rgb >> 16;
  const baseG = (rgb >> 8) & 255;
  const baseB = rgb & 255;
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [dr, dg, db] = terrainSample(key, x, y);
      const i = (y * size + x) * 4;
      rgba[i] = clamp(baseR + dr);
      rgba[i + 1] = clamp(baseG + dg);
      rgba[i + 2] = clamp(baseB + db);
      rgba[i + 3] = 255;
    }
  }
  return rgba;
}
