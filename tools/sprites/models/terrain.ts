import type { TerrainMaterialKey } from '../../../src/sim/map/styles';
import {
  terrainCornerFeatherAlpha,
  terrainFeatherAlpha,
  type TerrainGroundingKind,
} from '../../../src/render/terrain-blend';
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

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function isTurfMaterial(key: TerrainMaterialKey): boolean {
  return (
    key === 'grass' || key === 'meadow' || key === 'savanna-grass' || key === 'rainforest-floor'
  );
}

function isRockMaterial(key: TerrainMaterialKey): boolean {
  return key === 'rock' || key === 'basalt';
}

function isSnowMaterial(key: TerrainMaterialKey): boolean {
  return key === 'tundra-snow' || key === 'frost';
}

/**
 * Computes strictly monotonic, crisp pixel-dithered organic alpha + subtle micro-contrast shift for
 * terrain material encroachment along an edge or corner. Expected coverage decreases smoothly from
 * 0.50 right on the geometric seam down to 0.00 in the tile interior so adjacent tiles blend with
 * zero straight diamond seam, zero double-ribbon, and crisp 1-2px organic tufts/pebbles/drifts.
 */
function organicFeatherPixel(
  key: TerrainMaterialKey,
  envelope: number,
  distance: number,
  along: number,
  x: number,
  y: number,
  seedOffset: number,
): readonly [alpha: number, shadeDelta: number] {
  if (envelope <= 0) return [0, 0];
  const size = TERRAIN_TEXTURE_SIZE;
  const u = (x + 0.5) / size;
  const v = (y + 0.5) / size;
  const grain = hash2(x, y, 71 + seedOffset);
  const dither = orderedDither(x, y); // [-0.5, 0.5]

  let rawPattern: number;
  let shadeDelta = 0;

  if (isTurfMaterial(key)) {
    // Elongated perpendicular grass-blade tufts & fine organic turf clumps encroaching across the seam.
    const bladeWave =
      0.5 +
      0.26 * Math.sin(along * Math.PI * 2 * 23 + seedOffset * 1.7) +
      0.2 * Math.cos(along * Math.PI * 2 * 43 - seedOffset * 0.9);
    const clump = periodicNoise(u, v, 14, 23 + seedOffset);
    const fineBlade = hash2(Math.floor(along * 72), Math.floor(distance * 22), 59 + seedOffset);
    rawPattern = clump * 0.42 + bladeWave * 0.24 + fineBlade * 0.18 + grain * 0.16;
    if (envelope < 0.28 && rawPattern > 0.6) shadeDelta = 6;
    else if (envelope > 0.3 && grain < 0.3) shadeDelta = -5;
  } else if (isRockMaterial(key)) {
    // Chiseled angular stone chips & scattered pebbles along rocky boundaries.
    const stone = voronoi(u - 0.5, v - 0.5, 11, 31 + seedOffset);
    const chip = hash2(stone.id, 3, 17 + seedOffset);
    const gravel = periodicNoise(u, v, 24, 67 + seedOffset);
    rawPattern = chip * 0.5 + gravel * 0.3 + grain * 0.2;
    if (stone.gap < 0.13) shadeDelta = -6;
    else if (chip > 0.72 && envelope < 0.3) shadeDelta = 5;
  } else if (isSnowMaterial(key)) {
    // Wind-sculpted scalloped snow-drift tongues with crisp 1px frost flecks at the fringe.
    const drift = periodicNoise(u, v, 11, 41 + seedOffset);
    const frost = periodicNoise(u, v, 26, 83 + seedOffset);
    rawPattern = drift * 0.54 + frost * 0.28 + grain * 0.18;
    if (envelope < 0.26 && grain > 0.65) shadeDelta = 6;
  } else {
    // Soil, sand & mud: organic scalloped tongues + crisp 1-2px scattered pebbles & loam clods.
    const clod = periodicNoise(u, v, 13, 37 + seedOffset);
    const pebbles = periodicNoise(u, v, 26, 73 + seedOffset);
    rawPattern = clod * 0.48 + pebbles * 0.32 + grain * 0.2;
    if (pebbles > 0.72 && envelope < 0.3) shadeDelta = 5;
    else if (grain < 0.22 && envelope > 0.24) shadeDelta = -4;
  }

  // Stretch blended noise so it fills [0, 1] evenly (avoids clustering around 0.5).
  // Gently center the low-frequency clump bias right on the 2px seam so row 0 averages ~0.50 across every edge.
  const seamCenter = 1 - smoothstep(0.0, 0.03, distance);
  const unbiasedRaw =
    rawPattern * (1 - seamCenter * 0.35) + (0.5 + (grain - 0.5) * 0.7) * (seamCenter * 0.35);
  const pattern = Math.max(0, Math.min(1, 0.5 + (unbiasedRaw - 0.5) * 2.2 + dither * 0.14));

  // Strictly monotonic dithered threshold calibrated so expected alpha is ~0.50 right on the seam
  // and decays cleanly to 0.00 in the tile interior with crisp organic pixel-dithered tufts/pebbles.
  const threshold = 1 - envelope * 1.08;
  const ditherMask = smoothstep(threshold - 0.11, threshold + 0.11, pattern);
  const crispPart = ditherMask * (0.66 + 0.32 * envelope);
  const softSeamTie = envelope * envelope * 0.78;
  const alpha = Math.max(0, Math.min(0.88, crispPart + softSeamTie * (1 - ditherMask)));
  return [alpha, ditherMask > 0.5 ? shadeDelta : 0];
}

/** Crisp pixel-dithered cardinal edge feather sprite for blending `key` across view edge `edge`. */
export function terrainFeatherPixels(
  surface: Uint8Array,
  key: TerrainMaterialKey,
  edge: number,
): Uint8Array {
  const size = TERRAIN_TEXTURE_SIZE;
  const pixels = new Uint8Array(surface);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const distance = [v, 1 - u, 1 - v, u][edge]!;
      const along = edge & 1 ? v : u;
      const envelope = terrainFeatherAlpha(distance, along);
      const [alpha, shade] = organicFeatherPixel(key, envelope, distance, along, x, y, edge * 13);
      const i = (y * size + x) * 4;
      if (alpha <= 0) {
        pixels[i + 3] = 0;
        continue;
      }
      if (shade !== 0) {
        pixels[i] = clampByte(pixels[i]! + shade * 0.85);
        pixels[i + 1] = clampByte(pixels[i + 1]! + shade);
        pixels[i + 2] = clampByte(pixels[i + 2]! + shade * 0.7);
      }
      pixels[i + 3] = clampByte(alpha * 255);
    }
  }
  return pixels;
}

/** Crisp pixel-dithered inner/outer corner feather sprite radiating from view corner `corner`. */
export function terrainCornerFeatherPixels(
  surface: Uint8Array,
  key: TerrainMaterialKey,
  corner: number,
): Uint8Array {
  const size = TERRAIN_TEXTURE_SIZE;
  const pixels = new Uint8Array(surface);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const dx = corner === 1 || corner === 2 ? 1 - u : u;
      const dy = corner === 2 || corner === 3 ? 1 - v : v;
      const envelope = terrainCornerFeatherAlpha(dx, dy);
      const r = Math.hypot(dx, dy);
      const angleFrac = Math.atan2(dy, dx) / (Math.PI * 0.5);
      const [alpha, shade] = organicFeatherPixel(
        key,
        envelope,
        r,
        angleFrac,
        x,
        y,
        53 + corner * 17,
      );
      const i = (y * size + x) * 4;
      if (alpha <= 0) {
        pixels[i + 3] = 0;
        continue;
      }
      if (shade !== 0) {
        pixels[i] = clampByte(pixels[i]! + shade * 0.85);
        pixels[i + 1] = clampByte(pixels[i + 1]! + shade);
        pixels[i + 2] = clampByte(pixels[i + 2]! + shade * 0.7);
      }
      pixels[i + 3] = clampByte(alpha * 255);
    }
  }
  return pixels;
}

/**
 * Generates subtle pixel-dithered contact grounding strips along view edge `edge` for cliff bases,
 * retaining-wall footings, and organic terrain verges bordering same-elevation ground footpaths.
 */
export function terrainGroundingPixels(kind: TerrainGroundingKind, edge: number): Uint8Array {
  const size = TERRAIN_TEXTURE_SIZE;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const distance = [v, 1 - u, 1 - v, u][edge]!;
      const along = edge & 1 ? v : u;
      const angle = along * Math.PI * 2;
      const grain = hash2(x, y, 109 + edge * 7);
      const dither = orderedDither(x, y);
      const clumps = periodicNoise(u, v, 16, 47 + edge * 11);
      const fine = periodicNoise(u, v, 28, 89 + edge * 5);
      const i = (y * size + x) * 4;

      if (kind === 'cliff-natural') {
        // Organic earth/tuft contact occlusion + tiny scattered fallen pebbles & soil at natural cliff feet.
        const width =
          0.145 + 0.032 * Math.cos(3 * angle) + 0.018 * Math.cos(7 * angle + 0.8) + clumps * 0.028;
        if (distance >= width) continue;
        const fade = 1 - distance / width;
        const curve = fade * fade;
        const tuft =
          smoothstep(0.28, 0.66, fade * 1.18 + (clumps - 0.45) * 0.45 + dither * 0.14) *
          (0.34 + 0.24 * curve);
        const isPebble = distance < width * 0.72 && fine > 0.75 && grain > 0.52;
        const isSoilFleck = distance < width * 0.64 && clumps < 0.38 && grain < 0.45;
        if (isPebble) {
          pixels[i] = 74;
          pixels[i + 1] = 56;
          pixels[i + 2] = 36;
          pixels[i + 3] = clampByte((0.46 + 0.2 * fade) * 255);
        } else if (isSoilFleck) {
          pixels[i] = 58;
          pixels[i + 1] = 44;
          pixels[i + 2] = 28;
          pixels[i + 3] = clampByte((0.4 + 0.18 * fade) * 255);
        } else {
          // Grounded deep umber-moss root shadow hugging the cliff foot
          pixels[i] = 28;
          pixels[i + 1] = 37;
          pixels[i + 2] = 20;
          pixels[i + 3] = clampByte(Math.min(0.48, tuft) * 255);
        }
      } else if (kind === 'cliff-wall') {
        // Architectural stone/timber retaining-wall footing: tight contact shadow + subtle moss/gravel tufts.
        const width = 0.115 + 0.02 * Math.cos(5 * angle) + clumps * 0.022;
        if (distance >= width) continue;
        const fade = 1 - distance / width;
        const curve = fade * fade;
        const baseAo =
          smoothstep(0.26, 0.64, fade * 1.2 + (clumps - 0.48) * 0.36 + dither * 0.12) *
          (0.38 + 0.22 * curve);
        const isMoss = distance < width * 0.68 && clumps > 0.64 && grain > 0.44;
        const isGravel = distance < width * 0.56 && fine > 0.76 && grain < 0.42;
        if (isMoss) {
          pixels[i] = 42;
          pixels[i + 1] = 58;
          pixels[i + 2] = 30;
          pixels[i + 3] = clampByte((0.42 + 0.16 * fade) * 255);
        } else if (isGravel) {
          pixels[i] = 58;
          pixels[i + 1] = 58;
          pixels[i + 2] = 54;
          pixels[i + 3] = clampByte((0.44 + 0.16 * fade) * 255);
        } else {
          pixels[i] = 24;
          pixels[i + 1] = 28;
          pixels[i + 2] = 24;
          pixels[i + 3] = clampByte(Math.min(0.5, baseAo) * 255);
        }
      } else {
        // Restrained path-edge verge grounding: whisper-subtle 1px neutral contact shadow beside ground paths.
        const width = 0.044 + 0.012 * Math.cos(5 * angle) + clumps * 0.01;
        if (distance >= width) continue;
        const fade = 1 - distance / width;
        const speck = smoothstep(0.38, 0.72, fade * 1.06 + (grain - 0.48) * 0.46 + dither * 0.18);
        const alpha = speck * (0.08 + 0.07 * fade * fade);
        if (alpha <= 0.01) continue;
        pixels[i] = 32;
        pixels[i + 1] = 36;
        pixels[i + 2] = 26;
        pixels[i + 3] = clampByte(alpha * 255);
      }
    }
  }
  return pixels;
}
