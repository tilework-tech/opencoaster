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
      // Classic 1px speckled botanical meadow turf matching OpenRCT2 micro-grain (|dx| p50 ~13.5, p75 ~26.5):
      // crisp sunlit blade tips, deep cool-forest root shadows, organic clover & subtle soil flecks (zero stripes).
      const bladeField = periodicNoise(u + Math.sin(v * Math.PI * 2) * 0.015, v, 32, 19);
      const tuftA = hash2(x, y, 61);
      const tuftB = hash2(x, y, 97);
      const sunlitTip = tuftA > 0.75 || (bladeField > 0.66 && tuftB > 0.5) ? 1 : 0;
      const brightBlade = tuftA > 0.89 ? 1 : 0;
      const deepRoot = tuftA < 0.29 || (bladeField < 0.34 && tuftB < 0.52) ? 1 : 0;
      const darkPocket = tuftA < 0.15 ? 1 : 0;
      const earthFleck = clumps < -0.18 && tuftB < 0.11 ? 1 : 0;
      const clover = clumps > 0.1 && hash2(x, y, 7) > 0.82 ? 1 : 0;
      const base = patches * 15 + clumps * 13 + fine * 9 + grit * 18 + dither * 1.1;
      const dr =
        base * 0.69 +
        sunlitTip * 12 +
        brightBlade * 12 +
        clover * 5 +
        earthFleck * 9 -
        deepRoot * 15 -
        darkPocket * 13;
      const dg =
        base * 1.04 +
        sunlitTip * 18 +
        brightBlade * 16 +
        clover * 8 -
        earthFleck * 4 -
        deepRoot * 22 -
        darkPocket * 19;
      const db =
        base * 0.62 +
        sunlitTip * 11 +
        brightBlade * 8 +
        clover * 5 -
        earthFleck * 4 -
        deepRoot * 12 -
        darkPocket * 10;
      return [dr, dg, db];
    }
    case 'meadow': {
      // Sunlit spring pasture with crisp 1px organic grass grain & delicate understated wildflower flecks.
      const blade = periodicNoise(u, v, 28, 31);
      const tuftA = hash2(x, y, 79);
      const tuftB = hash2(x, y, 103);
      const tip = tuftA > 0.76 || (blade > 0.66 && tuftB > 0.5) ? 1 : 0;
      const bright = tuftA > 0.9 ? 1 : 0;
      const root = tuftA < 0.28 || (blade < 0.33 && tuftB < 0.5) ? 1 : 0;
      const darkPocket = tuftA < 0.14 ? 1 : 0;
      const blossom = hash2(x, y, 91) > 0.986 ? 1 : 0;
      const base = patches * 14 + clumps * 12 + fine * 8 + grit * 20 + dither * 1.1;
      return [
        base * 0.69 + tip * 12 + bright * 11 - root * 14 - darkPocket * 12 + blossom * 26,
        base * 1.04 + tip * 18 + bright * 15 - root * 21 - darkPocket * 17 + blossom * 24,
        base * 0.62 + tip * 11 + bright * 8 - root * 11 - darkPocket * 9 + blossom * 12,
      ];
    }
    case 'savanna-grass': {
      // Warm grounded golden-ochre savanna tufts with crisp 1px sun-dried tips and terracotta earth flecks.
      const stalk = periodicNoise(u, v + Math.sin(u * Math.PI * 2) * 0.02, 24, 23);
      const tuft = hash2(x, y, 83);
      const goldenTip = stalk > 0.68 || tuft > 0.82 ? 1 : 0;
      const soil = (clumps < -0.16 && grit < -0.14) || tuft < 0.18 ? 1 : 0;
      const base = patches * 12 + clumps * 10 + fine * 8 + grit * 20 + dither * 1.1;
      return [
        base * 1.04 + goldenTip * 14 - soil * 8,
        base * 0.94 + goldenTip * 12 - soil * 14,
        base * 0.56 + goldenTip * 5 - soil * 10,
      ];
    }
    case 'sand':
    case 'desert-sand': {
      // Warm natural sunlit wind-rippled sand with fine quartz grain (grounded, never blinding).
      const freq = key === 'desert-sand' ? 5 : 6;
      const wave = Math.sin(((u * 0.35 + v) * freq + patches * 0.4) * Math.PI * 2);
      const crest = wave > 0.5 ? (wave - 0.5) * 14 : 0;
      const trough = wave < -0.5 ? (-wave - 0.5) * 12 : 0;
      const sparkle = grit > 0.48 ? 8 : 0;
      const pebble = grit < -0.45 ? -9 : 0;
      const base = patches * 9 + fine * 6 + grit * 7 + pebble + dither * 0.7;
      return [
        base + crest * 1.02 - trough * 0.78 + sparkle,
        base * 0.94 + crest * 0.9 - trough * 0.92 + sparkle,
        base * 0.74 + crest * 0.58 - trough * 0.84 + sparkle * 0.75,
      ];
    }
    case 'rose-sand': {
      // Natural terracotta red-rock sand with soft ochre wind ripples.
      const wave = Math.sin(((u * 0.25 + v) * 6 + patches * 0.35) * Math.PI * 2);
      const crest = wave > 0.45 ? (wave - 0.45) * 14 : 0;
      const trough = wave < -0.45 ? (-wave - 0.45) * 13 : 0;
      const ironPebble = grit < -0.43 ? -12 : grit > 0.46 ? 8 : 0;
      const base = patches * 11 + clumps * 8 + grit * 8 + ironPebble + dither * 0.7;
      return [
        base * 1.08 + crest * 1.05 - trough * 0.8,
        base * 0.84 + crest * 0.78 - trough * 0.98,
        base * 0.68 + crest * 0.48 - trough * 0.82,
      ];
    }
    case 'dirt': {
      // Rich earthy loam soil with subtle pebbles and organic clods.
      const pebble = periodicNoise(u, v, 24, 71) > 0.78 ? 9 : 0;
      const crack = clumps < -0.22 ? -9 : 0;
      const base = patches * 14 + clumps * 11 + grit * 10 + crack + dither * 0.7;
      return [
        base * 1.06 + pebble * 1.05,
        base * 0.94 + pebble * 0.92,
        base * 0.78 + pebble * 0.75,
      ];
    }
    case 'rainforest-floor': {
      // Rich mossy tropical humus with subdued emerald moss cushions and fallen leaves.
      const moss = periodicNoise(u, v, 8, 61);
      const mossPatch = moss > 0.58 ? (moss - 0.58) * 38 : 0;
      const leaf = periodicNoise(u, v, 22, 73) > 0.78 ? 1 : 0;
      const base = patches * 13 + clumps * 10 + grit * 9 + dither * 0.7;
      return [
        base * 0.94 - mossPatch * 0.25 + leaf * 16,
        base * 1.02 + mossPatch * 0.7 + leaf * 13,
        base * 0.76 - mossPatch * 0.2 + leaf * 3,
      ];
    }
    case 'rock':
    case 'basalt': {
      // Grounded weathered stone facets with restrained sunlit bevels and cool slate seams.
      const facet = voronoi(u - 0.5, v - 0.5, 6, 21);
      const face = (hash2(facet.id, 1, 7) - 0.5) * 20;
      const crevice = facet.gap < 0.085 ? 1 : 0;
      const bevel = !crevice && facet.gap < 0.21 ? (facet.light > 0 ? 10 : -6) : 0;
      const base = face + bevel + patches * 8 + clumps * 7 + grit * 9 + dither * 0.7;
      return [base * 0.97 - crevice * 18, base * 0.99 - crevice * 16, base * 1.05 - crevice * 12];
    }
    case 'frost':
    case 'tundra-snow': {
      // Natural sunlit snowpack with soft cool sky-shadow hollows and restrained ice grain.
      const drift = Math.sin((u * 3 + v * 5 + patches * 0.45) * Math.PI * 2) * 5;
      const crust = clumps > 0.16 ? 7 : 0;
      const glint = grit > 0.47 ? 11 : 0;
      const hollow = patches < -0.1 ? (-patches - 0.1) * 30 : 0;
      const base = patches * 11 + clumps * 9 + drift + grit * 5 + crust + dither * 0.6;
      return [
        base * 0.9 - hollow * 0.95 + glint,
        base * 0.96 - hollow * 0.45 + glint,
        base * 1.06 + hollow * 0.4 + glint,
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
