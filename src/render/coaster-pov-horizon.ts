import { SCENERY_BY_ID } from '../sim/map/scenery';
import { LandMaterial, terrainMaterial } from '../sim/map/styles';
import { Biome } from '../sim/zoo/biomes';
import type { MapData } from './renderer';
import { terrainTileAppearance } from './world-art';

/**
 * Landscape family of the 3D Coaster Cam backdrop outside the park boundary: the rolling
 * horizon rings, distant foliage, horizon fog, and the Canvas2D fallback backdrop.
 */
export type PovHorizonBiome =
  'temperate' | 'tundra' | 'desert' | 'tropical-coast' | 'savanna' | 'highland';

export const POV_HORIZON_BIOMES: readonly PovHorizonBiome[] = [
  'temperate',
  'tundra',
  'desert',
  'tropical-coast',
  'savanna',
  'highland',
];

/** Numeric shader index of each horizon biome (`uHorizonBiome`). */
export const POV_HORIZON_BIOME_INDEX: Readonly<Record<PovHorizonBiome, number>> = {
  temperate: 0,
  tundra: 1,
  desert: 2,
  'tropical-coast': 3,
  savanna: 4,
  highland: 5,
};

const enum LandGroup {
  Green = 0,
  Snow = 1,
  RedSand = 2,
  Sand = 3,
  Savanna = 4,
  Rock = 5,
  Neutral = 6,
}
const GROUP_COUNT = 7;

function landGroup(material: number): LandGroup {
  switch (material) {
    case LandMaterial.TundraSnow:
    case LandMaterial.Frost:
      return LandGroup.Snow;
    case LandMaterial.RoseSand:
    case LandMaterial.DesertSand:
      return LandGroup.RedSand;
    case LandMaterial.Sand:
      return LandGroup.Sand;
    case LandMaterial.SavannaGrass:
      return LandGroup.Savanna;
    case LandMaterial.Rock:
    case LandMaterial.Basalt:
      return LandGroup.Rock;
    case LandMaterial.Dirt:
      return LandGroup.Neutral;
    default:
      return LandGroup.Green;
  }
}

const TROPICAL_THEMES = new Set(['atlantis', 'tideglass-reef', 'saltwind-harbor']);
const TROPICAL_SPRITE = /palm|pirate|tiki|shipwreck|jungle|banana|surf|lagoon|coral|reef/;

/** Scenery cue counts that refine an ambiguous horizon classification. */
export interface PovHorizonSceneryCues {
  tropical: number;
  tundra: number;
  desert: number;
  savanna: number;
}

/** Counts the themed scenery items in `map` that point at a coastal, polar, arid, or savanna park. */
export function povHorizonSceneryCues(map: MapData): PovHorizonSceneryCues {
  const cues: PovHorizonSceneryCues = { tropical: 0, tundra: 0, desert: 0, savanna: 0 };
  const sc = map.sceneryElements;
  const count = Math.min(map.sceneryCount ?? 0, sc ? Math.floor(sc.length / 5) : 0);
  for (let i = 0; i < count; i++) {
    const id = sc![i * 5 + 4]!;
    if (id < 0) continue;
    const def = SCENERY_BY_ID[id];
    if (!def) continue;
    const biome = def.biome ?? 0;
    if (
      (def.theme !== undefined && TROPICAL_THEMES.has(def.theme)) ||
      TROPICAL_SPRITE.test(def.sprite) ||
      (biome & Biome.Rainforest) !== 0
    ) {
      cues.tropical++;
    }
    if ((biome & Biome.Tundra) !== 0) cues.tundra++;
    if ((biome & Biome.Desert) !== 0 || /cactus|saguaro|pyramid/.test(def.sprite)) cues.desert++;
    if ((biome & Biome.Savanna) !== 0) cues.savanna++;
  }
  return cues;
}

function isWaterTile(map: MapData, i: number): boolean {
  // Surface.Water = 2
  if (map.surface[i] === 2) return true;
  const wl = map.waterLevel?.[i] ?? 0;
  return wl > 0 && wl > (map.heights[i] ?? 0);
}

/**
 * Classifies the landscape surrounding the park from the land materials along its perimeter
 * band, its open water, and its themed scenery. Deterministic and allocation-light; call it
 * once per terrain or scenery change, never per frame.
 */
export function detectPovHorizonBiome(
  map: MapData,
  cues: PovHorizonSceneryCues = povHorizonSceneryCues(map),
): PovHorizonBiome {
  const w = map.width;
  const h = map.height;
  const tiles = w * h;
  if (tiles <= 0) return 'temperate';
  const band = Math.max(2, Math.min(4, Math.floor(Math.min(w, h) / 12)));
  const perim = new Array<number>(GROUP_COUNT).fill(0);
  const all = new Array<number>(GROUP_COUNT).fill(0);
  let perimLand = 0;
  let perimWater = 0;
  let allLand = 0;
  let allWater = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const edge = Math.min(x, y, w - 1 - x, h - 1 - y) < band;
      if (isWaterTile(map, i)) {
        allWater++;
        if (edge) perimWater++;
        continue;
      }
      const g = landGroup(terrainMaterial(terrainTileAppearance(map, i)).id);
      all[g]!++;
      allLand++;
      if (edge) {
        perim[g]!++;
        perimLand++;
      }
    }
  }

  const argmaxNonNeutral = (counts: number[]): [LandGroup, number] => {
    let best = LandGroup.Green;
    let bestCount = -1;
    for (let g = 0; g < GROUP_COUNT; g++) {
      if (g === LandGroup.Neutral) continue;
      if (counts[g]! > bestCount) {
        best = g as LandGroup;
        bestCount = counts[g]!;
      }
    }
    return [best, bestCount];
  };

  const waterFrac = allWater / tiles;
  const perimWaterFrac = perimWater / Math.max(1, perimLand + perimWater);
  const coastal = waterFrac >= 0.05 || perimWaterFrac >= 0.03 || cues.tropical >= 3;

  const classify = (group: LandGroup): PovHorizonBiome => {
    switch (group) {
      case LandGroup.Snow:
        return 'tundra';
      case LandGroup.RedSand:
        return 'desert';
      case LandGroup.Sand:
        return coastal ? 'tropical-coast' : 'desert';
      case LandGroup.Savanna:
        return 'savanna';
      case LandGroup.Rock:
        return 'highland';
      default:
        return 'temperate';
    }
  };

  const neutralShare = perim[LandGroup.Neutral]! / Math.max(1, perimLand);
  if (neutralShare < 0.5) {
    return classify(argmaxNonNeutral(perim)[0]);
  }

  // Bare-earth perimeter: follow the dominant non-earth material of the whole park, then
  // themed scenery, and finally the temperate countryside.
  const [group, count] = argmaxNonNeutral(all);
  if (count >= allLand * 0.08 && group !== LandGroup.Green) return classify(group);
  const strongest = Math.max(cues.tundra, cues.desert, cues.savanna, cues.tropical);
  if (strongest >= 3) {
    if (cues.tundra === strongest) return 'tundra';
    if (cues.desert === strongest) return 'desert';
    if (cues.savanna === strongest) return 'savanna';
    return 'tropical-coast';
  }
  return 'temperate';
}

// ---------------------------------------------------------------------------------------------
// Deterministic procedural landscape (pure functions of world position; zero RNG)
// ---------------------------------------------------------------------------------------------

function hash3(ix: number, iz: number, seed: number): number {
  let h =
    Math.imul(ix + 374761393, 668265263) ^
    Math.imul(iz + 1274126177, 2246822519) ^
    Math.imul(seed + 3266489917, 2654435761);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function valueNoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  let fx = x - ix;
  let fz = z - iz;
  fx = fx * fx * (3 - 2 * fx);
  fz = fz * fz * (3 - 2 * fz);
  const a = hash3(ix, iz, seed);
  const b = hash3(ix + 1, iz, seed);
  const c = hash3(ix, iz + 1, seed);
  const d = hash3(ix + 1, iz + 1, seed);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}

function fbm(x: number, z: number, seed: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise(x * f + o * 17.3, z * f - o * 11.7, seed + o * 31) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return sum / norm;
}

/** Sharp-crested ridge noise in `[0..1]` (crests at 1). */
function ridged(x: number, z: number, seed: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let f = 1;
  let weight = 1;
  for (let o = 0; o < octaves; o++) {
    let n = 1 - Math.abs(valueNoise(x * f + o * 7.1, z * f + o * 3.9, seed + o * 47) * 2 - 1);
    n *= n;
    n *= weight;
    weight = Math.min(1, Math.max(0, n * 1.6));
    sum += n * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2.07;
  }
  return sum / norm;
}

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Distance in tiles from `(wx, wz)` to the park rectangle `[0..w]×[0..h]` (0 inside). */
export function povOutsideDistance(w: number, h: number, wx: number, wz: number): number {
  const dx = wx < 0 ? -wx : wx > w ? wx - w : 0;
  const dz = wz < 0 ? -wz : wz > h ? wz - h : 0;
  return Math.hypot(dx, dz);
}

/** Mean perimeter land height (Y-up tile units) minus the skirt drop the horizon rings start at. */
export function povHorizonSkirtY(map: MapData, levelToY: number): number {
  const w = map.width;
  const h = map.height;
  let sum = 0;
  let cnt = 0;
  for (let x = 0; x < w; x++) {
    sum += (map.heights[x] ?? 0) * levelToY;
    sum += (map.heights[(h - 1) * w + x] ?? 0) * levelToY;
    cnt += 2;
  }
  for (let y = 1; y < h - 1; y++) {
    sum += (map.heights[y * w] ?? 0) * levelToY;
    sum += (map.heights[y * w + (w - 1)] ?? 0) * levelToY;
    cnt += 2;
  }
  return Math.max(0, (cnt > 0 ? sum / cnt : 0.5) - 0.06);
}

/** The PR #352 sunlit rolling countryside elevation (temperate horizon). */
export function temperateHorizonHeight(
  w: number,
  h: number,
  skirtY: number,
  wx: number,
  wz: number,
): number {
  const d = povOutsideDistance(w, h, wx, wz);
  if (d <= 1.2) return skirtY;
  const ramp = Math.min(1, Math.max(0, (d - 1.2) / 26));
  const smoothRamp = ramp * ramp * (3 - 2 * ramp);
  const farRamp = Math.min(1, Math.max(0, (d - 38) / 130));
  const ridge1 = Math.sin(wx * 0.032 + wz * 0.021) * Math.cos(wx * 0.019 - wz * 0.037);
  const ridge2 = Math.sin(wx * 0.068 - wz * 0.054 + 1.4) * 0.45;
  const ridge3 = Math.cos(wx * 0.014 + wz * 0.017 + 0.7) * 0.75;
  const rolling = 0.52 + 0.48 * ridge1 + ridge2 * 0.35 + ridge3 * 0.45;
  const nearHills = Math.max(0, rolling) * 5.8 * smoothRamp;
  const farMountains = Math.max(0, 0.45 + 0.55 * ridge1 + ridge3 * 0.65) * 18.5 * farRamp * farRamp;
  return skirtY + nearHills + farMountains;
}

/** Sea level of the tropical-coast ocean plane relative to the horizon skirt. */
export const POV_TROPICAL_SEA_DROP = 0.5;

/** A distant jungle volcanic island rising from the tropical-coast ocean. */
export interface PovHorizonIsland {
  x: number;
  z: number;
  /** Footprint radius in tiles at the seabed. */
  radius: number;
  /** Summit height above sea level. */
  peak: number;
  seed: number;
}

/** Deterministic far-horizon island chain around a `w × h` park. */
export function povHorizonIslands(w: number, h: number): PovHorizonIsland[] {
  const islands: PovHorizonIsland[] = [];
  const cx = w * 0.5;
  const cz = h * 0.5;
  const halfDiag = Math.hypot(w, h) * 0.5;
  const count = 9;
  for (let i = 0; i < count; i++) {
    const a = ((i + 0.2 + hash3(i, 3, 901) * 0.6) / count) * Math.PI * 2;
    const dist = halfDiag + 88 + hash3(i, 5, 907) * 70;
    const big = hash3(i, 7, 911);
    islands.push({
      x: cx + Math.cos(a) * dist,
      z: cz + Math.sin(a) * dist,
      radius: 15 + big * 17,
      peak: 7 + big * 17 + hash3(i, 9, 919) * 4,
      seed: i,
    });
  }
  return islands;
}

/** Island ground height above sea level at `(wx, wz)` (negative = seabed below the waterline). */
export function povIslandHeight(island: PovHorizonIsland, wx: number, wz: number): number {
  const r = Math.hypot(wx - island.x, wz - island.z);
  const ang = Math.atan2(wz - island.z, wx - island.x);
  const lobes =
    1 +
    0.16 * Math.sin(ang * 3 + island.seed * 1.7) +
    0.1 * Math.sin(ang * 5 + island.seed * 2.9) +
    0.06 * Math.sin(ang * 8 + island.seed);
  const t = Math.max(0, 1 - r / (island.radius * lobes));
  if (t <= 0) return -1.2;
  // Gentle beach shelf at the shore, steepening into a volcanic cone with a soft crater lip
  const cone = Math.pow(t, 1.65);
  const crater = smooth(0.86, 0.97, t) * 0.16;
  const gully =
    (fbm(wx * 0.11, wz * 0.11, 931 + island.seed, 3) - 0.5) * 0.18 * smooth(0.15, 0.6, t);
  return -1.2 + (island.peak + 1.2) * Math.max(0, cone - crater + gully);
}

/** Procedural elevation of a non-temperate horizon biome at `(wx, wz)`. */
export function biomeHorizonHeight(
  biome: PovHorizonBiome,
  w: number,
  h: number,
  skirtY: number,
  wx: number,
  wz: number,
): number {
  if (biome === 'temperate') return temperateHorizonHeight(w, h, skirtY, wx, wz);
  const d = povOutsideDistance(w, h, wx, wz);
  if (d <= 1.2) return skirtY;
  switch (biome) {
    case 'tundra': {
      // Smooth wind-sculpted snowdrifts at the boundary rising into a jagged alpine range
      const drift = smooth(1.2, 24, d) * (0.5 + 2.1 * fbm(wx * 0.045, wz * 0.045, 11, 3));
      const range = smooth(26, 118, d);
      const crest = ridged(wx * 0.017, wz * 0.017, 23, 4);
      const massif = fbm(wx * 0.006, wz * 0.006, 29, 2);
      const peaks = range * (3 + 36 * Math.pow(crest, 1.5) * (0.45 + 1.0 * massif));
      return skirtY + drift + peaks;
    }
    case 'desert': {
      // Wind-rippled sandstone dunes near the boundary, flat-topped red-rock mesas & buttes beyond
      const duneRamp = smooth(1.2, 18, d);
      const crestLine = 0.5 + 0.5 * Math.sin(wx * 0.085 + wz * 0.028 + 1.8 * Math.sin(wz * 0.034));
      const dune =
        (crestLine * crestLine * 1.7 + fbm(wx * 0.06, wz * 0.06, 37, 2) * 0.9) * duneRamp;
      const mesaRamp = smooth(28, 74, d);
      const n = fbm(wx * 0.0115, wz * 0.0115, 41, 3);
      const mesa = smooth(0.5, 0.545, n);
      const butte = smooth(0.62, 0.645, n);
      const top = 8.5 + 7.5 * valueNoise(wx * 0.005, wz * 0.005, 43);
      return skirtY + dune * (1 - mesaRamp * 0.55) + mesaRamp * (0.8 + mesa * top + butte * 5.5);
    }
    case 'tropical-coast': {
      // Sloping sand beach dropping gently beneath the turquoise sea, then a shelving seabed
      const beach = smooth(1.2, 11, d) * 1.25;
      const shelf = smooth(11, 46, d) * 1.6;
      return skirtY - beach - shelf;
    }
    case 'savanna': {
      // Broad golden plains with distant rounded granite kopjes and flat-topped sandstone mesas
      const plains = smooth(1.2, 28, d) * (0.4 + 1.9 * fbm(wx * 0.028, wz * 0.028, 61, 3));
      const kopRamp = smooth(24, 80, d);
      const kn = fbm(wx * 0.021, wz * 0.021, 67, 3);
      const kopje = smooth(0.58, 0.7, kn) * (4.5 + 4 * valueNoise(wx * 0.03, wz * 0.03, 69));
      const mesaRamp = smooth(90, 170, d);
      const mesa = smooth(0.52, 0.56, fbm(wx * 0.008, wz * 0.008, 71, 2)) * 9;
      return skirtY + plains + kopRamp * kopje + mesaRamp * mesa;
    }
    case 'highland': {
      // Rugged heather crags near the boundary climbing into dark slate highland ridges
      const near = smooth(1.2, 24, d) * (0.8 + 4.6 * ridged(wx * 0.032, wz * 0.032, 79, 3));
      const range = smooth(32, 130, d);
      const far = range * (5 + 24 * Math.pow(ridged(wx * 0.013, wz * 0.013, 83, 4), 1.3));
      return skirtY + near + far;
    }
  }
}

type Rgb = [number, number, number];

function mix3(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/**
 * Vertex albedo of a non-temperate horizon biome at `(wx, wz)` with elevation `wy` and surface
 * normal Y `ny`. Never returns a green-dominant colour except tropical island jungle.
 */
export function biomeHorizonColor(
  biome: PovHorizonBiome,
  w: number,
  h: number,
  skirtY: number,
  wx: number,
  wz: number,
  wy: number,
  ny: number,
): Rgb {
  const elev = wy - skirtY;
  const steep = smooth(0.9, 0.62, ny);
  const n = valueNoise(wx * 0.07, wz * 0.07, 97);
  switch (biome) {
    case 'tundra': {
      const snow: Rgb = [0.86 + n * 0.06, 0.9 + n * 0.05, 0.96 + n * 0.03];
      const iceShadow: Rgb = [0.7, 0.8, 0.92];
      const granite: Rgb = [0.3, 0.31, 0.35];
      // Wind-scoured blue-ice hollows between drifts
      const hollow = smooth(0.45, 0.15, valueNoise(wx * 0.05, wz * 0.05, 101)) * 0.5;
      const base = mix3(snow, iceShadow, hollow * smooth(0, 3, elev + 1));
      return mix3(base, granite, steep * 0.92);
    }
    case 'desert': {
      const sand: Rgb = [0.84 + n * 0.05, 0.66 + n * 0.05, 0.44 + n * 0.04];
      const mesaTop: Rgb = [0.74, 0.47, 0.3];
      const redRock: Rgb = [0.64, 0.32, 0.2];
      const onRock = smooth(3.2, 5.5, elev);
      return mix3(mix3(sand, mesaTop, onRock), redRock, Math.max(steep, onRock * 0.25));
    }
    case 'tropical-coast': {
      const drySand: Rgb = [0.92, 0.85, 0.66];
      const wetSand: Rgb = [0.72, 0.66, 0.5];
      const seabed: Rgb = [0.5, 0.56, 0.6];
      const below = skirtY - POV_TROPICAL_SEA_DROP - wy;
      return mix3(
        mix3(drySand, wetSand, smooth(-0.4, 0.05, below)),
        seabed,
        smooth(0.2, 1.4, below),
      );
    }
    case 'savanna': {
      const patch = hash3(
        Math.floor((wx + Math.sin(wz * 0.05) * 8) / 22),
        Math.floor(wz / 22),
        103,
      );
      const golden: Rgb =
        patch < 0.35 ? [0.78, 0.65, 0.35] : patch < 0.7 ? [0.72, 0.58, 0.3] : [0.66, 0.56, 0.3];
      const kopje: Rgb = [0.56, 0.48, 0.4];
      const sandstone: Rgb = [0.7, 0.48, 0.32];
      const rock = mix3(
        kopje,
        sandstone,
        smooth(6, 10, elev) * smooth(80, 150, povOutsideDistance(w, h, wx, wz)),
      );
      return mix3(golden, rock, Math.max(steep, smooth(3.5, 6, elev) * 0.45));
    }
    case 'highland': {
      const heather: Rgb = [0.42, 0.34, 0.37];
      const moss: Rgb = [0.36, 0.39, 0.26];
      const bracken: Rgb = [0.47, 0.37, 0.25];
      const slate: Rgb = [0.29, 0.31, 0.34];
      const pick = valueNoise(wx * 0.04, wz * 0.04, 107);
      const ground =
        pick < 0.4 ? mix3(heather, moss, pick / 0.4) : mix3(moss, bracken, (pick - 0.4) / 0.6);
      return mix3(ground, slate, Math.max(steep, smooth(9, 20, elev) * 0.7));
    }
    default:
      return [0.36, 0.54, 0.18];
  }
}

/** Island ground colour: sand shore, emerald jungle slopes, dark volcanic summit rock. */
export function islandColor(heightAboveSea: number, peak: number, ny: number): Rgb {
  const sand: Rgb = [0.9, 0.84, 0.64];
  const jungle: Rgb = [0.13, 0.42, 0.2];
  const rock: Rgb = [0.3, 0.27, 0.25];
  const onJungle = smooth(0.35, 1.3, heightAboveSea);
  const summit = smooth(peak * 0.72, peak * 0.95, heightAboveSea) * smooth(0.95, 0.7, ny);
  return mix3(mix3(sand, jungle, onJungle), rock, summit * 0.85);
}

/** Daytime fog / aerial-perspective colour of each horizon biome (Golden Hour keeps its sunset). */
export const POV_HORIZON_DAY_FOG: Readonly<Record<PovHorizonBiome, Rgb>> = {
  temperate: [0.79, 0.9, 0.98],
  tundra: [0.84, 0.91, 0.97],
  desert: [0.92, 0.84, 0.72],
  'tropical-coast': [0.72, 0.9, 0.95],
  savanna: [0.92, 0.85, 0.68],
  highland: [0.74, 0.8, 0.86],
};

/** Daytime below-horizon sky haze of each horizon biome. */
export const POV_HORIZON_DAY_BELOW: Readonly<Record<PovHorizonBiome, Rgb>> = {
  temperate: [0.56, 0.68, 0.54],
  tundra: [0.8, 0.86, 0.92],
  desert: [0.8, 0.62, 0.46],
  'tropical-coast': [0.2, 0.56, 0.62],
  savanna: [0.76, 0.64, 0.4],
  highland: [0.42, 0.46, 0.45],
};

/** Golden Hour below-horizon haze (temperate keeps its established dusk tone). */
export const POV_HORIZON_GOLDEN_BELOW: Readonly<Record<PovHorizonBiome, Rgb>> = {
  temperate: [0.26, 0.16, 0.18],
  tundra: [0.36, 0.26, 0.32],
  desert: [0.36, 0.18, 0.14],
  'tropical-coast': [0.16, 0.16, 0.24],
  savanna: [0.34, 0.2, 0.14],
  highland: [0.22, 0.15, 0.18],
};

export type PovHorizonSilhouette = 'rolling' | 'peaks' | 'mesas' | 'ocean' | 'kopjes' | 'crags';

/** Canvas2D fallback backdrop palette per horizon biome. */
export interface PovHorizonCanvasPalette {
  silhouette: PovHorizonSilhouette;
  far: string;
  near: string;
  ground: readonly string[];
  farGolden: string;
  nearGolden: string;
  groundGolden: readonly string[];
}

export const POV_HORIZON_CANVAS: Readonly<Record<PovHorizonBiome, PovHorizonCanvasPalette>> = {
  temperate: {
    silhouette: 'rolling',
    far: '#96b9ab',
    near: '#6b9d50',
    ground: ['#72a846', '#598d36', '#3e6b27'],
    farGolden: '#6f4a50',
    nearGolden: '#4e3f35',
    groundGolden: ['#44462c', '#202619'],
  },
  tundra: {
    silhouette: 'peaks',
    far: '#b9cde0',
    near: '#e4edf6',
    ground: ['#eef4fa', '#d4e0ec', '#aebfd2'],
    farGolden: '#7a5468',
    nearGolden: '#c49a9c',
    groundGolden: ['#9c8088', '#4a3c48'],
  },
  desert: {
    silhouette: 'mesas',
    far: '#c98e6c',
    near: '#a8573a',
    ground: ['#e0b27c', '#cf9660', '#b07446'],
    farGolden: '#7a3e3a',
    nearGolden: '#5a2c24',
    groundGolden: ['#8a5434', '#3a2018'],
  },
  'tropical-coast': {
    silhouette: 'ocean',
    far: '#3f7f62',
    near: '#1f9fa8',
    ground: ['#2ab0b4', '#e6d6a6', '#cdb985'],
    farGolden: '#3a2c40',
    nearGolden: '#7a5a64',
    groundGolden: ['#5a4a58', '#3a3028'],
  },
  savanna: {
    silhouette: 'kopjes',
    far: '#b79a78',
    near: '#a88b54',
    ground: ['#c8a55a', '#b08e48', '#8e7038'],
    farGolden: '#6e4440',
    nearGolden: '#56382a',
    groundGolden: ['#6a4c2c', '#2e2014'],
  },
  highland: {
    silhouette: 'crags',
    far: '#8a96a4',
    near: '#5e5a5e',
    ground: ['#6e6058', '#5a5048', '#3e3a38'],
    farGolden: '#5a4050',
    nearGolden: '#3e3034',
    groundGolden: ['#46383a', '#1e1a1c'],
  },
};
