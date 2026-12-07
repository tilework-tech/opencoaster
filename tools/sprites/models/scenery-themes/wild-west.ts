import {
  beam,
  box,
  cylinder,
  loft,
  mapMesh,
  material,
  polygon,
  quad,
  rotateX,
  rotateZ,
} from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import { botanicalBarkMaterial, botanicalFoliageMaterial, leafCluster } from '../botanical-trees';
import { edge, ellipsoid, line, paint, turn } from './landmark-mesh';

type Rgb = readonly [number, number, number];

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function posMod(v: number, m: number): number {
  const r = v % m;
  return r < 0 ? r + m : r;
}

/** Smooth 3D value noise in [-1, 1] for sandstone strata, wood grain, and molten slag. */
function noise3(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);
  const h = (dx: number, dy: number, dz: number) =>
    hash2((ix + dx) * 37 + (iz + dz) * 17, (iy + dy) * 29 - (iz + dz) * 13, seed);
  const c00 = h(0, 0, 0) + (h(1, 0, 0) - h(0, 0, 0)) * ux;
  const c10 = h(0, 1, 0) + (h(1, 1, 0) - h(0, 1, 0)) * ux;
  const c01 = h(0, 0, 1) + (h(1, 0, 1) - h(0, 0, 1)) * ux;
  const c11 = h(0, 1, 1) + (h(1, 1, 1) - h(0, 1, 1)) * ux;
  const c0 = c00 + (c10 - c00) * uy;
  const c1 = c01 + (c11 - c01) * uy;
  return (c0 + (c1 - c0) * uz) * 2 - 1;
}

/** Rotation-invariant horizontal tangent coordinate along any vertical surface. */
function wallU(x: number, y: number, normal: Vec3): number {
  return -normal[1] * x + normal[0] * y;
}

/** Clamps all vertices cleanly inside the tile footprint and above ground (`z >= 0`). */
function clampBounds(mesh: Mesh, width = 1, depth = 1): Mesh {
  const maxX = width - 0.505;
  const maxY = depth - 0.505;
  return mapMesh(mesh, ([x, y, z]) => [
    Math.max(-0.495, Math.min(maxX, x)),
    Math.max(-0.495, Math.min(maxY, y)),
    Math.max(0, z),
  ]);
}

// ---------------------------------------------------------------------------
// Custom 24-bit Pre-Rendered 3D Miniature Materials (`rgbShader`)
// NOTE: `z` inside `rgbShader` is in HEIGHT LEVELS (`0` .. `item.height - 0.2`).
// ---------------------------------------------------------------------------

/** Sun-bleached western weathered pine clapboard siding (horizontal planks + grooves + nails). */
const pineClapboard: Material = material(ramp('timber'), {
  finish: 'wood',
  rgbShader: ([x, y, z], normal) => {
    if (Math.abs(normal[2]) > 0.65) {
      // Top/horizontal plank face
      const p = posMod(y * 7.5, 1);
      const plankIdx = Math.floor(y * 7.5);
      const grain = (hash2(Math.floor(x * 36), Math.floor(y * 28), 31) - 0.5) * 18;
      const pv = (hash2(plankIdx, 7, 19) - 0.5) * 16;
      const seam = p < 0.11 ? -34 : 0;
      return [
        clampByte(178 + grain + pv + seam),
        clampByte(138 + grain * 0.88 + pv * 0.85 + seam * 0.9),
        clampByte(92 + grain * 0.72 + pv * 0.7 + seam * 0.8),
      ];
    }
    const u = wallU(x, y, normal);
    const board = z * 4.8;
    const row = Math.floor(board);
    const fz = board - row;
    const plankSeg = Math.floor(u * 1.8 + (row & 1) * 0.5);
    const segFrac = posMod(u * 1.8 + (row & 1) * 0.5, 1);
    const plankVar = (hash2(row, plankSeg, 41) - 0.5) * 24;
    const sunBleach = hash2(row * 3, plankSeg, 53) * 14;
    const grain = (hash2(Math.floor(u * 26), Math.floor(board * 4), 29) - 0.5) * 16;
    const lapShadow = fz < 0.16 ? -38 : fz < 0.28 ? -10 : fz > 0.84 ? 14 : 0;
    const joint = segFrac < 0.03 ? -26 : 0;
    const nail =
      (Math.abs(segFrac - 0.08) < 0.025 || Math.abs(segFrac - 0.92) < 0.025) &&
      Math.abs(fz - 0.52) < 0.14
        ? -42
        : 0;
    const d = plankVar + grain + lapShadow + joint + nail;
    return [
      clampByte(174 + sunBleach * 0.5 + d),
      clampByte(134 + sunBleach * 0.65 + d * 0.92),
      clampByte(88 + sunBleach * 0.8 + d * 0.82),
    ];
  },
});

/** Vertical board-and-batten western pine siding for porch wainscots and trim. */
const boardAndBattenPine: Material = material(ramp('timber'), {
  finish: 'wood',
  rgbShader: ([x, y, z], normal) => {
    const u = wallU(x, y, normal);
    const col = Math.floor(u * 11);
    const fu = posMod(u * 11, 1);
    const batten = fu < 0.16 ? -36 : fu > 0.86 ? 14 : 0;
    const boardVar = (hash2(col, 13, 61) - 0.5) * 22;
    const grain = (hash2(Math.floor(u * 38), Math.floor(z * 16), 73) - 0.5) * 15;
    const dustBase = z < 0.35 ? (1 - z / 0.35) * 12 : 0;
    const d = batten + boardVar + grain;
    return [
      clampByte(168 + d + dustBase),
      clampByte(128 + d * 0.92 + dustBase * 0.7),
      clampByte(84 + d * 0.8 + dustBase * 0.35),
    ];
  },
});

/** Aged western dark oak timber for posts, beams, wagon beds, and trestles. */
const agedOak: Material = material(ramp('wood'), {
  finish: 'wood',
  rgbShader: ([x, y, z], normal) => {
    const u = Math.abs(normal[2]) > 0.6 ? x + y : wallU(x, y, normal);
    const fiber = noise3(u * 16, z * 4.2, (x - y) * 6, 89) * 16;
    const micro = (hash2(Math.floor(u * 34), Math.floor(z * 22), 97) - 0.5) * 14;
    const plank = Math.abs(normal[2]) > 0.6 && posMod(y * 7, 1) < 0.1 ? -26 : 0;
    const d = fiber + micro + plank;
    return [clampByte(116 + d), clampByte(74 + d * 0.82), clampByte(45 + d * 0.68)];
  },
});

/** Dusty planked frontier boardwalk decking with worn ochre footpath patina. */
const weatheredBoardwalk: Material = material(ramp('wood'), {
  finish: 'wood',
  levelBias: -1,
  rgbShader: ([x, y, z]) => {
    const plank = Math.floor(x * 7.5);
    const fx = posMod(x * 7.5, 1);
    const seam = fx < 0.11 ? -34 : fx > 0.9 ? 10 : 0;
    const boardVar = (hash2(plank, Math.floor(y * 2), 107) - 0.5) * 22;
    const grain = (hash2(Math.floor(x * 24), Math.floor(y * 36 + z * 18), 113) - 0.5) * 14;
    const dustPatina = Math.max(0, noise3(x * 2.2, y * 2.2, 1.5, 127)) * 24;
    const d = seam + boardVar + grain;
    return [
      clampByte(106 + d + dustPatina * 1.1),
      clampByte(76 + d * 0.88 + dustPatina * 0.85),
      clampByte(52 + d * 0.74 + dustPatina * 0.48),
    ];
  },
});

/** Oiled dark western walnut for signboards, plaques, and trim accents. */
const darkWalnut: Material = material(ramp('animal-chestnut'), {
  finish: 'wood',
  levelBias: -1,
  rgbShader: ([x, y, z], normal) => {
    const u = wallU(x, y, normal);
    const grain = (hash2(Math.floor(u * 30), Math.floor(z * 18), 131) - 0.5) * 14;
    const wave = noise3(x * 8, y * 8, z * 4, 137) * 10;
    const d = grain + wave;
    return [clampByte(72 + d), clampByte(46 + d * 0.82), clampByte(32 + d * 0.72)];
  },
});

/** Vertical-stave aged redwood cistern wood (with stave seams & moisture darkening). */
const staveRedwood: Material = material(ramp('wood'), {
  finish: 'wood',
  rgbShader: ([x, y, z], normal) => {
    const u = wallU(x, y, normal);
    const stave = Math.floor(u * 17);
    const fu = posMod(u * 17, 1);
    const seam = fu < 0.14 ? -34 : fu > 0.88 ? 10 : 0;
    const sv = (hash2(stave, 5, 149) - 0.5) * 26;
    const grain = (hash2(Math.floor(u * 42), Math.floor(z * 16), 151) - 0.5) * 14;
    const damp = z < 4.5 ? Math.max(0, (4.5 - z) * 18) : 0;
    const d = seam + sv + grain - damp;
    return [clampByte(138 + d), clampByte(78 + d * 0.82), clampByte(50 + d * 0.7)];
  },
});

/** Vertical-stave whiskey-oak barrel wood with coopered seam grooves. */
const staveOak: Material = material(ramp('timber'), {
  finish: 'wood',
  rgbShader: ([x, y, z], normal) => {
    if (Math.abs(normal[2]) > 0.7) {
      const p = posMod(x * 14, 1);
      const s = p < 0.12 ? -24 : 0;
      const g = (hash2(Math.floor(x * 36), Math.floor(y * 36), 157) - 0.5) * 14;
      return [
        clampByte(142 + s + g),
        clampByte(100 + s * 0.85 + g * 0.85),
        clampByte(62 + s * 0.7 + g * 0.7),
      ];
    }
    const u = wallU(x, y, normal);
    const stave = Math.floor(u * 19);
    const fu = posMod(u * 19, 1);
    const seam = fu < 0.16 ? -36 : fu > 0.88 ? 10 : 0;
    const sv = (hash2(stave, 9, 163) - 0.5) * 24;
    const grain = (hash2(Math.floor(u * 40), Math.floor(z * 20), 167) - 0.5) * 14;
    const d = seam + sv + grain;
    return [clampByte(144 + d), clampByte(98 + d * 0.86), clampByte(58 + d * 0.74)];
  },
});

/** Overlapping weathered cedar roof shakes/shingles for saloon & water tower roofs. */
const cedarShingle: Material = material(ramp('animal-chestnut'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const course = z * 7.2;
    const row = Math.floor(course);
    const fz = course - row;
    const along = (x + y) * 10.5 + (row & 1) * 0.5;
    const col = Math.floor(along);
    const fx = along - col;
    const seam = fz < 0.17 || fx < 0.12;
    const tileVar = (hash2(col, row, 173) - 0.5) * 28;
    const silver = hash2(col, row, 179) > 0.74 ? 14 : 0;
    const d = (seam ? -32 : fz > 0.82 ? 12 : 0) + tileVar;
    return [
      clampByte(92 + d + silver * 0.7),
      clampByte(64 + d * 0.88 + silver * 0.85),
      clampByte(48 + d * 0.82 + silver),
    ];
  },
});

/**
 * Stratified Monument-Valley Navajo red sandstone (`finish: 'paint'` -> ZERO brick mortar lines!).
 * Geological horizontal bands of burnt sienna, terracotta, ochre, and pale buff + wind flutes.
 */
const navajoSandstone: Material = material(ramp('dirt'), {
  finish: 'paint',
  rgbShader: ([x, y, z], normal) => {
    const warp = noise3(x * 1.35, y * 1.35, z * 0.42, 211) * 0.28;
    const ez = z + warp;
    // Rich horizontal sedimentary banding across terracotta, ochre, burnt sienna, and pale buff
    const strataWave = Math.sin(ez * 3.1) * 0.5 + 0.5;
    const fineBand = Math.sin(ez * 9.4 + noise3(x * 2.8, y * 2.8, z * 1.1, 223) * 0.8) * 0.5 + 0.5;
    const ledgeBand = posMod(ez * 1.85, 1);
    const sienna: Rgb = [126, 52, 34];
    const terracotta: Rgb = [174, 82, 48];
    const ochre: Rgb = [196, 122, 66];
    const buff: Rgb = [208, 162, 108];

    let rgb =
      strataWave < 0.45
        ? mixRgb(sienna, terracotta, strataWave / 0.45)
        : strataWave < 0.8
          ? mixRgb(terracotta, ochre, (strataWave - 0.45) / 0.35)
          : mixRgb(ochre, buff, (strataWave - 0.8) / 0.2);

    rgb = mixRgb(rgb, fineBand > 0.5 ? ochre : sienna, 0.22);
    if (ledgeBand < 0.08) {
      // Natural horizontal sedimentary cleavage crevice
      rgb = mixRgb(rgb, [74, 32, 24], 0.42);
    }

    // Vertical wind-carved canyon flute channels & iron-oxide desert varnish
    const flute = noise3(x * 6.8, y * 6.8, z * 0.65, 227);
    const varnish = noise3(x * 3.4, y * 3.4, z * 0.25, 229);
    const grit = (hash2(Math.floor(x * 44 + z * 19), Math.floor(y * 44 - z * 13), 233) - 0.5) * 16;
    const topDust = normal[2] > 0.58 ? (normal[2] - 0.58) / 0.42 : 0;

    if (topDust > 0) {
      rgb = mixRgb(rgb, [198, 146, 92], topDust * 0.52);
    } else if (varnish > 0.48) {
      rgb = mixRgb(rgb, [92, 42, 30], (varnish - 0.48) * 0.55);
    }

    const delta = flute * 16 + grit;
    return [
      clampByte(rgb[0] + delta),
      clampByte(rgb[1] + delta * 0.82),
      clampByte(rgb[2] + delta * 0.65),
    ];
  },
});

/** Sun-baked pale ochre-terracotta caprock & sandstone ledges (distinct fallback ramp for palette variety). */
const canyonCaprock: Material = material(ramp('animal-gold'), {
  finish: 'paint',
  rgbShader: ([x, y, z], normal) => {
    const warp = noise3(x * 1.6, y * 1.6, z * 0.5, 239) * 0.22;
    const band = Math.sin((z + warp) * 5.2) * 0.5 + 0.5;
    const base = mixRgb([166, 88, 52], [208, 152, 92], band);
    const grit = (hash2(Math.floor(x * 40), Math.floor(y * 40 + z * 20), 241) - 0.5) * 18;
    const flute = noise3(x * 7.5, y * 7.5, z * 0.8, 251) * 14;
    const capDust = normal[2] > 0.6 ? 12 : 0;
    const d = grit + flute + capDust;
    return [clampByte(base[0] + d), clampByte(base[1] + d * 0.86), clampByte(base[2] + d * 0.68)];
  },
});

/** Sun-baked dusty red-gold desert earth & gravel ground pads. */
const desertDust: Material = material(ramp('animal-gold'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const patch = noise3(x * 2.6, y * 2.6, z * 2.2, 257) * 0.5 + 0.5;
    const grit = (hash2(Math.floor(x * 48), Math.floor(y * 48), 263) - 0.5) * 20;
    const pebble = hash2(Math.floor(x * 28), Math.floor(y * 28), 269) > 0.88 ? -20 : 0;
    const base = mixRgb([172, 118, 72], [202, 156, 102], patch);
    const d = grit + pebble;
    return [clampByte(base[0] + d), clampByte(base[1] + d * 0.88), clampByte(base[2] + d * 0.74)];
  },
});

/** Soot-stained coursed foundry red brick (ONLY for the smelter blast kiln). */
const foundryBrick: Material = material(ramp('brick'), {
  finish: 'masonry',
  rgbShader: ([x, y, z], normal) => {
    const u = Math.abs(normal[2]) > 0.65 ? x + y : wallU(x, y, normal);
    const course = z * 5.6;
    const row = Math.floor(course);
    const fz = course - row;
    const along = u * 7.4 + (row & 1) * 0.5;
    const col = Math.floor(along);
    const fx = along - col;
    const mortar = fz < 0.16 || fx < 0.11;
    // Heavy charcoal soot staining near upper kiln flue & around firebox mouth
    const sootNearTop = Math.max(0, Math.min(1, (z - 1.35) / 0.95)) * 0.52;
    const sootMottle = Math.max(0, noise3(x * 3.2, y * 3.2, z * 1.8, 271)) * 0.34;
    const soot = Math.min(0.68, sootNearTop + sootMottle);
    if (mortar) {
      const m = 1 - soot * 0.55;
      return [clampByte(76 * m), clampByte(66 * m), clampByte(62 * m)];
    }
    const bv = (hash2(col, row, 277) - 0.5) * 32;
    const warm = (hash2(col, row, 281) - 0.5) * 16;
    const lip = fz > 0.84 ? 12 : fz < 0.24 ? -10 : 0;
    const rgb = mixRgb(
      [152 + bv + warm + lip, 68 + bv * 0.72 + lip * 0.8, 48 + bv * 0.55 + lip * 0.6],
      [34, 30, 32],
      soot,
    );
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Hammered dark cast iron with fine pitting and subtle oxidized rust patina. */
const castIron: Material = material(ramp('animal-slate'), {
  finish: 'metal',
  levelBias: -1,
  rgbShader: ([x, y, z]) => {
    const pit = (hash2(Math.floor(x * 46 + z * 22), Math.floor(y * 46 - z * 19), 283) - 0.5) * 14;
    const hammer = noise3(x * 9, y * 9, z * 7, 293) * 9;
    const rustPatch = Math.max(0, noise3(x * 3.8, y * 3.8, z * 2.4, 307) - 0.25);
    const base = mixRgb([56, 60, 70], [116, 64, 42], rustPatch * 0.55);
    const d = pit + hammer;
    return [clampByte(base[0] + d), clampByte(base[1] + d), clampByte(base[2] + d * 1.05)];
  },
});

/** Weathered brushed sheet iron with subtle bolted seam lines & delicate rust streaks. */
const weatheredIronSheet: Material = material(ramp('steel'), {
  finish: 'metal',
  rgbShader: ([x, y, z], normal) => {
    const u = Math.abs(normal[2]) > 0.65 ? x : wallU(x, y, normal);
    const brush = (hash2(Math.floor(u * 48), Math.floor(z * 14), 311) - 0.5) * 12;
    const seamZ = posMod(z * 1.25, 1) < 0.05 ? -22 : 0;
    const rust = Math.max(0, noise3(x * 4.5, y * 4.5, z * 2.1, 313) - 0.2);
    const base = mixRgb([92, 100, 112], [134, 78, 48], rust * 0.52);
    const d = brush + seamZ;
    return [clampByte(base[0] + d), clampByte(base[1] + d), clampByte(base[2] + d * 1.02)];
  },
});

/** Finely corrugated weathered galvanized tin (subtle sinusoidal ridges + warm patina, NO zebra bands). */
const corrugatedTin: Material = material(ramp('steel'), {
  finish: 'metal',
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    const ridge = Math.sin(x * 46) * 14;
    const grain = (hash2(Math.floor(x * 40), Math.floor(y * 36 + z * 18), 317) - 0.5) * 10;
    const patina = Math.max(0, noise3(x * 3.6, y * 3.6, z * 2.4, 331) - 0.18);
    const base = mixRgb([138, 146, 154], [148, 96, 64], patina * 0.45);
    const d = ridge + grain;
    return [clampByte(base[0] + d), clampByte(base[1] + d * 0.98), clampByte(base[2] + d * 0.95)];
  },
});

/** Sun-faded frontier barn-red painted steel/wood with dusty chipped patina. */
const barnRed: Material = material(ramp('red'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const wear = noise3(x * 5.2, y * 5.2, z * 3.4, 337) * 0.5 + 0.5;
    const grit = (hash2(Math.floor(x * 36), Math.floor((y + z) * 32), 347) - 0.5) * 16;
    const base = mixRgb([144, 38, 36], [176, 62, 48], wear);
    return [
      clampByte(base[0] + grit),
      clampByte(base[1] + grit * 0.75),
      clampByte(base[2] + grit * 0.65),
    ];
  },
});

/** Burnished antique brass for Sheriff star, signboard trim, rivets, and lanterns. */
const burnishedBrass: Material = material(ramp('yellow'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const sheen = noise3(x * 12, y * 12, z * 10, 349) * 16;
    const grain = (hash2(Math.floor(x * 40), Math.floor((y + z) * 40), 353) - 0.5) * 10;
    const d = sheen + grain;
    return [clampByte(212 + d), clampByte(168 + d * 0.85), clampByte(66 + d * 0.5)];
  },
});

/** Sun-bleached woven pioneer canvas with soft concave rib-fold shading & trail-dust hem. */
const pioneerCanvas: Material = material(ramp('animal-ivory'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    // Soft concave billow folds between the 5 hoop bows along x in [-0.45, 1.05]
    const ribPhase = posMod((x + 0.45) / 0.375, 1);
    const sag = Math.sin(ribPhase * Math.PI) * 14 - 7;
    const ribRidge = ribPhase < 0.08 || ribPhase > 0.92 ? 12 : 0;
    const weave =
      ((Math.floor(x * 64) + Math.floor((y + z) * 56)) & 1 ? 4 : -4) +
      (hash2(Math.floor(x * 48), Math.floor((y + z) * 44), 359) - 0.5) * 10;
    // Warm ochre trail dust gathered along the lower canvas hem (z ~ 1.95..2.5 levels)
    const dustHem = Math.max(0, Math.min(1, (2.48 - z) / 0.55));
    const base = mixRgb([222, 208, 178], [190, 152, 104], dustHem * 0.55);
    const d = sag + ribRidge + weave;
    return [clampByte(base[0] + d), clampByte(base[1] + d * 0.95), clampByte(base[2] + d * 0.88)];
  },
});

/** Braided golden-tan hemp lasso rope. */
const hempRope: Material = material(ramp('animal-gold'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const twist = Math.sin((x + y + z) * 38) * 16;
    const fiber = (hash2(Math.floor(x * 44), Math.floor((y + z) * 44), 367) - 0.5) * 14;
    const d = twist + fiber;
    return [clampByte(188 + d), clampByte(148 + d * 0.88), clampByte(88 + d * 0.72)];
  },
});

/** Glowing incandescent molten smelter slag (white-hot center -> molten orange -> dark crust). */
const moltenSlag: Material = material(ramp('orange'), {
  fixedLevel: 4,
  rgbShader: ([x, y, z]) => {
    const r = Math.hypot(x, y);
    const swirl = noise3(x * 9.5, y * 9.5, z * 6, 373) * 0.35;
    const heat = Math.max(0, Math.min(1, 1.05 - r * 3.1 + swirl));
    if (heat > 0.72) {
      const k = (heat - 0.72) / 0.28;
      const rgb = mixRgb([254, 196, 56], [255, 246, 184], k);
      return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
    }
    if (heat > 0.34) {
      const k = (heat - 0.34) / 0.38;
      const rgb = mixRgb([226, 86, 20], [254, 196, 56], k);
      return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
    }
    const rgb = mixRgb([118, 30, 18], [226, 86, 20], heat / 0.34);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Roaring smelter blast-kiln firebox glow (white-hot bed of coals -> orange-red flames). */
const fireboxGlow: Material = material(ramp('orange'), {
  fixedLevel: 4,
  selfLitRgb: true,
  rgbShader: ([x, y, z]) => {
    const flame = noise3(x * 11, y * 11, z * 7.5, 379) * 0.32;
    const heat = Math.max(0, Math.min(1, 1.18 - (z - 0.35) * 0.78 + flame));
    const rgb =
      heat > 0.54
        ? mixRgb([252, 152, 32], [255, 244, 166], (heat - 0.54) / 0.46)
        : mixRgb([204, 58, 18], [252, 152, 32], heat / 0.54);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Position-independent glowing furnace clinker & hearth ember bed (stays incandescent at any XY). */
const glowingClinker: Material = material(ramp('orange'), {
  fixedLevel: 4,
  selfLitRgb: true,
  rgbShader: ([x, y, z]) => {
    const ember = noise3(x * 14, y * 14, z * 10, 383) * 0.5 + 0.5;
    const hot = Math.max(0, Math.min(1, ember * 0.95 + 0.12));
    const rgb =
      hot > 0.62
        ? mixRgb([246, 134, 24], [255, 232, 134], (hot - 0.62) / 0.38)
        : mixRgb([152, 42, 16], [246, 134, 24], hot / 0.62);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Warm glowing amber oil-lamp saloon window interior. */
const saloonWindowGlow: Material = material(ramp('yellow'), {
  fixedLevel: 4,
  rgbShader: ([x, y, z]) => {
    const wave = noise3(x * 5, y * 5, z * 4, 383) * 14;
    const warmth = Math.max(0, Math.min(1, 1 - posMod(z * 0.72, 1) * 0.55));
    const rgb = mixRgb([164, 96, 36], [246, 194, 88], warmth);
    return [
      clampByte(rgb[0] + wave),
      clampByte(rgb[1] + wave * 0.8),
      clampByte(rgb[2] + wave * 0.4),
    ];
  },
});

/** Warm glowing hanging porch / miner's lantern core. */
const lanternGlow: Material = material(ramp('yellow'), {
  fixedLevel: 4,
  rgbShader: ([x, y, z]) => {
    const shimmer = (hash2(Math.floor(x * 32), Math.floor((y + z) * 32), 389) - 0.5) * 16;
    return [
      clampByte(252 + shimmer * 0.3),
      clampByte(214 + shimmer * 0.6),
      clampByte(108 + shimmer),
    ];
  },
});

/** Dusty glazed clerestory glass for foundry sawtooth roof vents. */
const foundryGlass: Material = material(ramp('glass'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const glint = posMod((x + y) * 4.5 + z * 2.2, 1);
    const sheen = glint > 0.25 && glint < 0.42 ? 42 : 0;
    const dust = (hash2(Math.floor(x * 36), Math.floor(z * 28), 397) - 0.5) * 14;
    return [
      clampByte(48 + sheen * 0.7 + dust),
      clampByte(66 + sheen * 0.85 + dust),
      clampByte(82 + sheen + dust),
    ];
  },
});

/** Shimmering translucent turquoise-blue horse trough water with soft ripple highlights. */
const troughWater: Material = material(ramp('signal'), {
  finish: 'glass',
  rgbShader: ([x, y]) => {
    const edgeDist = Math.min(0.36 - Math.abs(x), 0.155 - Math.abs(y));
    const depthShade = Math.max(0, Math.min(1, edgeDist / 0.09));
    const distSpout = Math.hypot(x + 0.21, y + 0.08);
    const ripple = Math.sin(distSpout * 42) * Math.exp(-distSpout * 4.2);
    const base = mixRgb([26, 98, 114], [54, 168, 182], depthShade);
    const hi = ripple > 0.25 ? (ripple - 0.25) * 95 : 0;
    return [
      clampByte(base[0] + hi),
      clampByte(base[1] + hi * 0.95),
      clampByte(base[2] + hi * 0.85),
    ];
  },
});

const creamLetter = material(ramp('animal-ivory'), { finish: 'paint', levelBias: 1 });
const darkInterior = paint('gloom');
const waterFoam = paint('foam', 1);

/** Barked rough-hewn desert oak posts (reusing `botanicalBarkMaterial` from botanical-trees). */
const hitchBark = botanicalBarkMaterial('wood', [48, 32, 22], [84, 58, 38], [116, 84, 56], {
  seed: 601,
});

// ---------------------------------------------------------------------------
// Reusable Sculpted Components (Barrels, Desert Sagebrush, Saguaro Cacti)
// ---------------------------------------------------------------------------

/** Builds a dusty desert sagebrush/scrub tuft using `botanicalFoliageMaterial` + `leafCluster`. */
function desertSageTuft(
  center: Vec3,
  scale: number,
  zMinLevels: number,
  zMaxLevels: number,
  seed: number,
  canopyR = 0.48,
): Mesh {
  const [cx, cy, cz] = center;
  const sageMain = botanicalFoliageMaterial('green', [42, 56, 38], [82, 102, 70], [132, 148, 106], {
    seed,
    zMin: zMinLevels,
    zMax: zMaxLevels,
    freq: 20,
    canopyR,
    fringe: 0.44,
    accentRgb: [164, 146, 94],
    accentStrength: 0.28,
  });
  const sageUnder = botanicalFoliageMaterial('grass', [32, 44, 30], [62, 78, 54], [102, 118, 84], {
    seed: seed + 17,
    zMin: zMinLevels,
    zMax: zMaxLevels,
    freq: 19,
    canopyR,
    fringe: 0.36,
    shadeShift: -0.18,
  });
  return [
    ...beam(
      [cx, cy, cz - 0.01],
      [cx - scale * 0.4, cy + scale * 0.25, cz + scale * 0.55],
      scale * 0.16,
      hitchBark,
    ),
    ...beam(
      [cx, cy, cz - 0.01],
      [cx + scale * 0.38, cy - scale * 0.2, cz + scale * 0.48],
      scale * 0.14,
      hitchBark,
    ),
    ...leafCluster(
      [cx, cy, cz + scale * 0.45],
      [scale * 0.86, scale * 0.78, scale * 0.58],
      sageMain,
      sageUnder,
      seed,
      7,
    ),
    ...leafCluster(
      [cx - scale * 0.48, cy + scale * 0.3, cz + scale * 0.36],
      [scale * 0.62, scale * 0.58, scale * 0.44],
      sageMain,
      sageUnder,
      seed + 3,
      6,
    ),
    ...leafCluster(
      [cx + scale * 0.46, cy - scale * 0.28, cz + scale * 0.34],
      [scale * 0.6, scale * 0.56, scale * 0.42],
      sageMain,
      sageUnder,
      seed + 7,
      6,
    ),
  ];
}

/** Detailed vertical-stave coopered whiskey barrel bound with 4 riveted iron hoops. */
function whiskeyBarrel(x: number, y: number, z: number, r: number, height = r * 2.3): Mesh {
  const h = height;
  const out: Mesh = [
    ...turn(
      x,
      y,
      [
        [z, r * 0.8, staveOak],
        [z + h * 0.22, r * 0.94, staveOak],
        [z + h * 0.5, r, staveOak],
        [z + h * 0.78, r * 0.94, staveOak],
        [z + h, r * 0.8, staveOak],
      ],
      14,
    ),
    // Recessed top barrel lid
    ...cylinder(x, y, z + h - 0.012, z + h - 0.002, r * 0.73, r * 0.73, 12, agedOak),
    // Wooden bung stopper on top lid
    ...cylinder(
      x + r * 0.26,
      y - r * 0.14,
      z + h - 0.004,
      z + h + 0.018,
      r * 0.11,
      r * 0.09,
      6,
      darkWalnut,
    ),
  ];
  const hoops: readonly [number, number][] = [
    [0.12, 0.89],
    [0.32, 0.985],
    [0.68, 0.985],
    [0.88, 0.89],
  ];
  for (const [f, rf] of hoops) {
    out.push(
      ...cylinder(x, y, z + h * (f - 0.032), z + h * (f + 0.032), r * rf, r * rf, 14, castIron, {
        capTop: false,
      }),
    );
  }
  return out;
}

/** Hanging forged brass frontier lantern (bracket, hood, glowing amber glass, base). */
function hangingLantern(x: number, y: number, zTop: number, size = 0.08): Mesh {
  return [
    ...cylinder(x, y, zTop - size * 0.35, zTop, size * 0.16, size * 0.16, 6, castIron),
    ...cylinder(
      x,
      y,
      zTop - size * 0.65,
      zTop - size * 0.35,
      size * 0.78,
      size * 0.26,
      8,
      castIron,
    ),
    ...cylinder(
      x,
      y,
      zTop - size * 1.45,
      zTop - size * 0.65,
      size * 0.44,
      size * 0.52,
      8,
      lanternGlow,
    ),
    ...cylinder(
      x,
      y,
      zTop - size * 1.68,
      zTop - size * 1.45,
      size * 0.58,
      size * 0.64,
      8,
      burnishedBrass,
    ),
  ];
}

/** Multi-station curved circular tube (used for smooth saguaro elbows, curved spouts, etc.). */
function curvedTube(
  stations: readonly { at: Vec3; r: number }[],
  segments: number,
  mat: Material,
  capEnd = true,
): Mesh {
  const rings = stations.map((st, idx) => {
    const prev = stations[Math.max(0, idx - 1)]!.at;
    const next = stations[Math.min(stations.length - 1, idx + 1)]!.at;
    const tx = next[0] - prev[0];
    const ty = next[1] - prev[1];
    const tz = next[2] - prev[2];
    const len = Math.hypot(tx, ty, tz) || 1;
    const dir: Vec3 = [tx / len, ty / len, tz / len];
    const ref: Vec3 = Math.abs(dir[2]) > 0.92 ? [1, 0, 0] : [0, 0, 1];
    const ux = dir[1] * ref[2] - dir[2] * ref[1];
    const uy = dir[2] * ref[0] - dir[0] * ref[2];
    const uz = dir[0] * ref[1] - dir[1] * ref[0];
    const ul = Math.hypot(ux, uy, uz) || 1;
    const u: Vec3 = [ux / ul, uy / ul, uz / ul];
    const v: Vec3 = [
      dir[1] * u[2] - dir[2] * u[1],
      dir[2] * u[0] - dir[0] * u[2],
      dir[0] * u[1] - dir[1] * u[0],
    ];
    return Array.from({ length: segments }, (_, i) => {
      const a = (i / segments) * Math.PI * 2;
      const ca = Math.cos(a) * st.r;
      const sa = Math.sin(a) * st.r;
      return [
        st.at[0] + u[0] * ca + v[0] * sa,
        st.at[1] + u[1] * ca + v[1] * sa,
        st.at[2] + u[2] * ca + v[2] * sa,
      ] as Vec3;
    });
  });
  const out: Mesh = [];
  for (let k = 0; k + 1 < rings.length; k++) {
    const lo = rings[k]!;
    const hi = rings[k + 1]!;
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments;
      out.push(...quad([lo[i]!, lo[j]!, hi[j]!, hi[i]!], mat));
    }
  }
  if (capEnd && rings.length > 0) {
    out.push(...polygon(rings.at(-1)!, mat));
  }
  return out;
}

/** Faceted angular sandstone boulder/crag (ZERO bricks!). */
function angularRock(center: Vec3, radius: Vec3, mat: Material, seed: number, segments = 7): Mesh {
  const [cx, cy, cz] = center;
  const [rx, ry, rz] = radius;
  const ring = (rScale: number, zOff: number, k: number): Vec3[] =>
    Array.from({ length: segments }, (_, i) => {
      const a = (i / segments) * Math.PI * 2 + (seed % 5) * 0.41;
      const jit = 0.8 + hash2(i + k * 13, seed, 409) * 0.42;
      const zj = (hash2(i * 7, seed + k, 419) - 0.5) * rz * 0.16;
      return [
        cx + Math.cos(a) * rx * rScale * jit,
        cy + Math.sin(a) * ry * rScale * jit,
        cz + rz * zOff + zj,
      ];
    });
  const base = ring(0.95, -0.5, 0);
  const mid = ring(1.04, 0.12, 1);
  const cap = ring(0.68, 0.62, 2);
  const out: Mesh = [];
  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments;
    out.push(
      ...quad([base[i]!, base[j]!, mid[j]!, mid[i]!], mat),
      ...quad([mid[i]!, mid[j]!, cap[j]!, cap[i]!], mat),
    );
  }
  out.push(...polygon(cap, mat));
  return out;
}

// ---------------------------------------------------------------------------
// 1. cinderworks-small: Heavy Riveted Cast-Iron Smelter Slag Kettle (1x1, h=2)
// ---------------------------------------------------------------------------
function kettle(): Mesh {
  const out: Mesh = [
    // Stone hearth slab & ash catch ring
    ...cylinder(0, 0, 0, 0.068, 0.43, 0.405, 10, canyonCaprock, { capBottom: true }),
    ...cylinder(0, 0, 0.068, 0.092, 0.34, 0.33, 12, castIron),
    // Heavy cast-iron slag kettle body (18-seg smooth turned belly + flanged rim)
    ...turn(
      0,
      0,
      [
        [0.14, 0.18, castIron],
        [0.24, 0.31, castIron],
        [0.37, 0.365, castIron],
        [0.52, 0.34, castIron],
        [0.61, 0.295, weatheredIronSheet],
        [0.665, 0.338, castIron],
        [0.695, 0.328, castIron],
      ],
      18,
    ),
    // Protruding riveted iron belly reinforcement bands
    ...cylinder(0, 0, 0.345, 0.395, 0.378, 0.376, 18, weatheredIronSheet, { capTop: false }),
    ...cylinder(0, 0, 0.565, 0.605, 0.326, 0.322, 18, weatheredIronSheet, { capTop: false }),
    // Incandescent molten slag pool + bubbling bright center crown
    ...cylinder(0, 0, 0.665, 0.698, 0.268, 0.264, 16, moltenSlag),
    ...cylinder(0, 0, 0.698, 0.722, 0.168, 0.112, 14, moltenSlag),
    // Floating crusted dark slag chunks on the molten surface
    ...ellipsoid([-0.11, 0.09, 0.702], [0.056, 0.044, 0.022], castIron, 6),
    ...ellipsoid([0.08, -0.12, 0.702], [0.048, 0.038, 0.02], castIron, 6),
    ...ellipsoid([0.04, 0.06, 0.722], [0.032, 0.028, 0.014], moltenSlag, 6),
    // Pouring spout lip on +X with glowing molten slag stream
    ...box([0.27, -0.085, 0.6], [0.435, 0.085, 0.665], castIron),
    ...box([0.28, -0.092, 0.64], [0.445, -0.055, 0.705], weatheredIronSheet),
    ...box([0.28, 0.055, 0.64], [0.445, 0.092, 0.705], weatheredIronSheet),
    ...box([0.26, -0.052, 0.655], [0.425, 0.052, 0.688], moltenSlag),
  ];

  // 3 stout curved forged iron trunnion legs with bolted foot pads
  for (const deg of [45, 165, 285]) {
    const a = (deg * Math.PI) / 180;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    out.push(
      ...line(
        [
          [ca * 0.28, sa * 0.28, 0.34],
          [ca * 0.37, sa * 0.37, 0.2],
          [ca * 0.36, sa * 0.36, 0.068],
        ],
        0.058,
        castIron,
      ),
      ...box(
        [ca * 0.36 - 0.045, sa * 0.36 - 0.045, 0.058],
        [ca * 0.36 + 0.045, sa * 0.36 + 0.045, 0.096],
        weatheredIronSheet,
      ),
    );
  }

  // Brass rivets around the belly reinforcement band
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    const rx = Math.cos(a) * 0.382;
    const ry = Math.sin(a) * 0.382;
    out.push(
      ...box([rx - 0.014, ry - 0.014, 0.36], [rx + 0.014, ry + 0.014, 0.386], burnishedBrass),
    );
  }

  // Forged side trunnion bosses + hanging lifting rings on +/-Y
  for (const s of [-1, 1]) {
    const bossY = s * 0.36;
    out.push(
      ...box([-0.055, bossY - 0.045, 0.43], [0.055, bossY + 0.045, 0.51], weatheredIronSheet),
    );
    const ringPts: Vec3[] = Array.from({ length: 11 }, (_, i) => {
      const a = (i / 10) * Math.PI * 2;
      return [Math.cos(a) * 0.072, s * (0.415 + Math.sin(a) * 0.014), 0.405 + Math.sin(a) * 0.072];
    });
    out.push(...line(ringPts, 0.022, weatheredIronSheet));
  }

  // Tiny floating glowing ember spark crowning top_target ~0.735
  out.push(...box([-0.018, -0.018, 0.722], [0.018, 0.018, 0.736], lanternGlow));

  return clampBounds(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 2. cinderworks-large: Frontier Smelter Furnace Complex (2x2, h=4)
// ---------------------------------------------------------------------------
function furnace(): Mesh {
  const out: Mesh = [
    // Heavy riveted iron floor plate occupying full 2x2 footprint
    ...box([-0.46, -0.46, 0], [1.46, 1.46, 0.075], weatheredIronSheet),
    // Perimeter cast-iron curb flanges
    ...box([-0.46, -0.46, 0.075], [1.46, -0.41, 0.105], castIron),
    ...box([-0.46, 1.41, 0.075], [1.46, 1.46, 0.105], castIron),
    ...box([-0.46, -0.41, 0.075], [-0.41, 1.41, 0.105], castIron),
    ...box([1.41, -0.41, 0.075], [1.46, 1.41, 0.105], castIron),
    // Soot-stained coursed foundry red-brick blast kiln (lower body + stepped crown)
    ...box([-0.28, -0.24, 0.075], [0.64, 0.72, 0.76], foundryBrick),
    ...box([-0.22, -0.18, 0.76], [0.58, 0.66, 0.94], foundryBrick),
    // Heavy cast-iron corner tie-straps & horizontal binding bands on the kiln
    ...box([-0.3, -0.26, 0.38], [0.66, 0.74, 0.43], castIron),
    ...box([-0.3, -0.26, 0.71], [0.66, 0.74, 0.76], castIron),
    ...box([-0.24, -0.2, 0.9], [0.6, 0.68, 0.955], castIron),
    // Arched cast-iron firebox surround on +Y face
    ...box([-0.14, 0.715, 0.075], [-0.02, 0.79, 0.56], castIron),
    ...box([0.38, 0.715, 0.075], [0.5, 0.79, 0.56], castIron),
    ...box([-0.16, 0.715, 0.52], [0.52, 0.805, 0.6], castIron),
    ...box([-0.1, 0.715, 0.58], [0.46, 0.795, 0.64], weatheredIronSheet),
    // Blazing incandescent molten firebox glow + iron grate bars
    ...box([-0.02, 0.72, 0.11], [0.38, 0.775, 0.52], fireboxGlow),
    ...[0.06, 0.18, 0.3].flatMap((gx) =>
      box([gx - 0.015, 0.77, 0.11], [gx + 0.015, 0.792, 0.52], castIron),
    ),
    // Hinged cast-iron firebox door swung slightly ajar on the left
    ...rotateZ(
      box([-0.14, 0.79, 0.14], [0.06, 0.825, 0.49], weatheredIronSheet),
      -0.65,
      -0.14,
      0.79,
    ),
    // Spilled glowing embers on iron hearth apron in front of firebox
    ...box([-0.06, 0.78, 0.075], [0.42, 0.9, 0.105], castIron),
    ...ellipsoid([0.18, 0.83, 0.105], [0.16, 0.06, 0.036], glowingClinker, 7),
    // Side coal chute on -X side filled with dark coal mound
    ...box([-0.44, -0.02, 0.075], [-0.28, 0.44, 0.46], weatheredIronSheet),
    ...rotateYBox(-0.37, 0.21, 0.47, 0.22, 0.42, 0.05, 0.42, castIron),
    ...ellipsoid([-0.35, 0.21, 0.47], [0.11, 0.18, 0.08], darkInterior, 7),
    // Flanged banded iron smokestack rising from kiln crown
    ...turn(
      0.18,
      0.22,
      [
        [0.92, 0.34, castIron],
        [1.06, 0.24, weatheredIronSheet],
        [1.1, 0.275, castIron],
        [1.14, 0.23, weatheredIronSheet],
        [1.34, 0.195, castIron],
        [1.375, 0.23, weatheredIronSheet],
        [1.41, 0.19, castIron],
        [1.45, 0.19, castIron],
      ],
      14,
    ),
    // Spark-arrestor conical hood on 4 wrought-iron struts
    ...turn(
      0.18,
      0.22,
      [
        [1.48, 0.285, castIron],
        [1.55, 0.03, weatheredIronSheet],
      ],
      12,
    ),
  ];

  // 4 struts holding the spark-arrestor hood + corner brass rivets on kiln bands
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    out.push(
      ...beam(
        [0.18 + Math.cos(a) * 0.17, 0.22 + Math.sin(a) * 0.17, 1.42],
        [0.18 + Math.cos(a) * 0.23, 0.22 + Math.sin(a) * 0.23, 1.49],
        0.022,
        castIron,
      ),
    );
  }
  for (const bx of [-0.28, 0.64]) {
    for (const by of [-0.24, 0.72]) {
      out.push(
        ...box([bx - 0.025, by - 0.025, 0.075], [bx + 0.025, by + 0.025, 0.76], castIron),
        ...box([bx - 0.032, by - 0.032, 0.39], [bx + 0.032, by + 0.032, 0.425], burnishedBrass),
        ...box([bx - 0.032, by - 0.032, 0.72], [bx + 0.032, by + 0.032, 0.755], burnishedBrass),
      );
    }
  }

  // Riveted overhead steel exhaust duct elbowing from stack into twin clinker hoppers
  out.push(
    ...line(
      [
        [0.24, 0.24, 1.24],
        [0.86, 0.24, 1.26],
        [1.06, 0.56, 1.14],
        [1.06, 1.0, 0.88],
      ],
      0.16,
      weatheredIronSheet,
    ),
    // Branch duct feeding the second hopper
    ...line(
      [
        [0.88, 0.46, 1.18],
        [0.44, 0.76, 1.04],
        [0.36, 1.02, 0.88],
      ],
      0.125,
      weatheredIronSheet,
    ),
    // Bolted flange collars on main exhaust duct
    ...box([0.52, 0.14, 1.15], [0.58, 0.34, 1.35], castIron),
    ...box([0.96, 0.46, 1.04], [1.16, 0.66, 1.24], castIron),
    // Diagonal steel support strut under the duct elbow
    ...beam([0.64, 0.34, 0.74], [0.92, 0.38, 1.18], 0.048, barnRed),
  );

  // Twin conical iron clinker hoppers on braced steel legs
  for (const hx of [0.36, 1.06]) {
    const hy = 1.02;
    out.push(
      ...turn(
        hx,
        hy,
        [
          [0.26, 0.09, castIron],
          [0.46, 0.25, castIron],
          [0.52, 0.285, weatheredIronSheet],
          [0.78, 0.285, weatheredIronSheet],
          [0.84, 0.305, castIron],
          [0.88, 0.28, castIron],
        ],
        12,
      ),
      ...cylinder(hx, hy, 0.87, 0.895, 0.21, 0.21, 10, foundryBrick),
      // Warm glowing clinker pile under each hopper spout
      ...ellipsoid([hx, hy, 0.1], [0.16, 0.15, 0.055], glowingClinker, 7),
    );
    // 4 braced steel support legs per hopper
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        out.push(
          ...beam(
            [hx + sx * 0.24, hy + sy * 0.24, 0.075],
            [hx + sx * 0.19, hy + sy * 0.19, 0.5],
            0.042,
            castIron,
          ),
        );
      }
    }
    out.push(
      ...beam([hx - 0.22, hy - 0.22, 0.26], [hx + 0.22, hy - 0.22, 0.26], 0.03, barnRed),
      ...beam([hx - 0.22, hy + 0.22, 0.26], [hx + 0.22, hy + 0.22, 0.26], 0.03, barnRed),
    );
  }

  return clampBounds(out, 2, 2);
}

/** Small helper to tilt a box around Y without bloating imports. */
function rotateYBox(
  cx: number,
  cy: number,
  cz: number,
  lx: number,
  ly: number,
  lz: number,
  angle: number,
  mat: Material,
): Mesh {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const b = box(
    [cx - lx / 2, cy - ly / 2, cz - lz / 2],
    [cx + lx / 2, cy + ly / 2, cz + lz / 2],
    mat,
  );
  return mapMesh(b, ([x, y, z]) => {
    const dx = x - cx;
    const dz = z - cz;
    return [cx + dx * c + dz * s, y, cz - dx * s + dz * c];
  });
}

// ---------------------------------------------------------------------------
// 3. cinderworks-wall: Riveted Industrial Frontier Iron Wall (edgeWall, h=3)
// ---------------------------------------------------------------------------
function ironWall(): Mesh {
  const out: Mesh = [
    // Cast-iron base sill with anchor curb
    ...box([0.36, -0.49, 0], [0.49, 0.49, 0.11], castIron),
    // Core heavy iron plate wall
    ...edge(-0.49, 0.49, 0.1, 1.03, castIron),
    // Flanged top I-beam cap (lower flange, recessed web, projecting top flange)
    ...box([0.365, -0.49, 1.01], [0.49, 0.49, 1.055], weatheredIronSheet),
    ...box([0.39, -0.49, 1.055], [0.465, 0.49, 1.095], castIron),
    ...box([0.355, -0.49, 1.095], [0.492, 0.49, 1.143], weatheredIronSheet),
  ];

  // 4 overlapping weathered sheet-iron panels with vertical flanged seam battens & brass rivet rows
  const panelStarts = [-0.47, -0.235, 0.0, 0.235];
  for (let i = 0; i < panelStarts.length; i++) {
    const y0 = panelStarts[i]!;
    const y1 = y0 + 0.22;
    const xFace = 0.466 + (i % 2) * 0.008;
    out.push(
      ...box([0.415, y0, 0.115], [xFace, y1, 1.005], weatheredIronSheet),
      // Vertical bolted seam strip
      ...box([0.45, y0 - 0.012, 0.11], [0.478, y0 + 0.012, 1.01], castIron),
    );
    // Crisp protruding rivet rows at bottom, mid, and top of each sheet
    for (const rz of [0.165, 0.56, 0.955]) {
      for (const ry of [y0 + 0.055, y0 + 0.165]) {
        out.push(
          ...box(
            [xFace - 0.004, ry - 0.014, rz - 0.015],
            [xFace + 0.018, ry + 0.014, rz + 0.015],
            burnishedBrass,
          ),
        );
      }
    }
  }
  // Rightmost vertical seam batten
  out.push(...box([0.45, 0.465, 0.11], [0.48, 0.49, 1.01], castIron));

  // Bold painted barn-red diagonal steel X-bracing girder + riveted center gusset plate
  out.push(
    ...beam([0.474, -0.44, 0.16], [0.474, 0.44, 0.96], 0.068, barnRed, 0.036),
    ...beam([0.474, -0.44, 0.96], [0.474, 0.44, 0.16], 0.068, barnRed, 0.036),
    // Center iron gusset diamond/plate with 4 brass bolts
    ...box([0.468, -0.085, 0.48], [0.493, 0.085, 0.64], castIron),
    ...[-0.05, 0.05].flatMap((dy) =>
      [0.515, 0.605].flatMap((dz) =>
        box([0.486, dy - 0.012, dz - 0.012], [0.495, dy + 0.012, dz + 0.012], burnishedBrass),
      ),
    ),
  );

  return clampBounds(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 4. cinderworks-roof: 3-Bay Foundry Sawtooth Roof (roof, h=2)
// ---------------------------------------------------------------------------
function sawtoothRoof(): Mesh {
  const span = 0.475;
  const bays: readonly [y0: number, y1: number, zLow: number, zPeak: number][] = [
    [-0.47, -0.165, 0.1, 0.66],
    [-0.165, 0.15, 0.12, 0.7],
    [0.15, 0.47, 0.11, 0.735],
  ];

  const out: Mesh = [
    // Weathered timber perimeter fascia frame & deck sill
    ...box([-0.485, -0.485, 0], [0.485, 0.485, 0.095], agedOak),
    ...box([-0.492, -0.492, 0.06], [0.492, -0.445, 0.115], pineClapboard),
    ...box([-0.492, 0.445, 0.06], [0.492, 0.492, 0.115], pineClapboard),
    ...box([-0.492, -0.492, 0.06], [-0.445, 0.492, 0.115], agedOak),
    ...box([0.445, -0.492, 0.06], [0.492, 0.492, 0.115], agedOak),
  ];

  for (const [y0, y1, zLow, zPeak] of bays) {
    // Smooth corrugated galvanized tin roof slope (no zebra strips — micro corrugation in rgbShader!)
    out.push(
      ...quad(
        [
          [-span, y0, zLow],
          [span, y0, zLow],
          [span, y1, zPeak],
          [-span, y1, zPeak],
        ],
        corrugatedTin,
      ),
      // Subtle weathered standing-seam ribs along the slope
      ...[-0.3, 0, 0.3].flatMap((rx) =>
        beam(
          [rx, y0 + 0.01, zLow + 0.016],
          [rx, y1 - 0.008, zPeak + 0.014],
          0.02,
          weatheredIronSheet,
        ),
      ),
      // Ridge timber fascia cap beam
      ...beam([-span - 0.01, y1, zPeak - 0.004], [span + 0.01, y1, zPeak - 0.004], 0.036, agedOak),
      // Glazed clerestory vent strip on the steep +Y drop face
      ...box(
        [-span + 0.03, y1 - 0.02, zLow + 0.05],
        [span - 0.03, y1 + 0.006, zPeak - 0.04],
        foundryGlass,
      ),
      // Cast-iron clerestory window frame (top, bottom, and 4 mullions)
      ...box([-span, y1 - 0.022, zLow + 0.02], [span, y1 + 0.014, zLow + 0.065], castIron),
      ...box([-span, y1 - 0.022, zPeak - 0.06], [span, y1 + 0.014, zPeak - 0.015], castIron),
      ...[-0.45, -0.15, 0.15, 0.45].flatMap((mx) =>
        box(
          [mx - 0.018, y1 - 0.016, zLow + 0.04],
          [mx + 0.018, y1 + 0.018, zPeak - 0.02],
          castIron,
        ),
      ),
      // Timber gable end triangles closing both +/-X sides cleanly
      ...polygon(
        [
          [-span, y0, zLow],
          [-span, y1, zLow],
          [-span, y1, zPeak],
        ],
        pineClapboard,
      ),
      ...polygon(
        [
          [span, y0, zLow],
          [span, y1, zPeak],
          [span, y1, zLow],
        ],
        pineClapboard,
      ),
      // Timber gable bargeboards
      ...beam([-span, y0, zLow - 0.005], [-span, y1, zPeak - 0.005], 0.032, agedOak),
      ...beam([span, y0, zLow - 0.005], [span, y1, zPeak - 0.005], 0.032, agedOak),
    );
  }

  // Valley iron rain gutters between the sawtooth bays
  for (const vy of [-0.165, 0.15]) {
    out.push(...box([-span - 0.01, vy - 0.026, 0.095], [span + 0.01, vy + 0.026, 0.135], castIron));
  }

  return clampBounds(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 5. cinderworks-saloon: Copper Spur Saloon (3x2, h=7)
// ---------------------------------------------------------------------------
function saloon(): Mesh {
  const out: Mesh = [
    // Weathered planked boardwalk deck + projecting front step
    ...box([-0.46, -0.44, 0], [2.46, 1.38, 0.115], weatheredBoardwalk),
    ...box([-0.43, 1.38, 0], [2.43, 1.475, 0.062], agedOak),
    // Main 2-story sun-bleached pine clapboard building volume (zero zebra stripes!)
    ...box([-0.4, -0.4, 0.115], [2.4, 0.86, 2.18], pineClapboard),
    // Dark weathered wainscot base molding around building perimeter
    ...box([-0.415, -0.415, 0.115], [2.415, 0.875, 0.24], agedOak),
    // Pitched dark cedar-shingled roof behind the grand false front
    ...quad(
      [
        [-0.43, -0.43, 2.15],
        [2.43, -0.43, 2.15],
        [2.43, 0.2, 2.52],
        [-0.43, 0.2, 2.52],
      ],
      cedarShingle,
    ),
    ...quad(
      [
        [-0.43, 0.82, 2.15],
        [2.43, 0.82, 2.15],
        [2.43, 0.2, 2.52],
        [-0.43, 0.2, 2.52],
      ],
      cedarShingle,
    ),
    ...polygon(
      [
        [-0.42, -0.42, 2.15],
        [-0.42, 0.82, 2.15],
        [-0.42, 0.2, 2.52],
      ],
      pineClapboard,
    ),
    ...polygon(
      [
        [2.42, -0.42, 2.15],
        [2.42, 0.2, 2.52],
        [2.42, 0.82, 2.15],
      ],
      pineClapboard,
    ),
    ...beam([-0.44, 0.2, 2.525], [2.44, 0.2, 2.525], 0.055, agedOak),
    // Small brick stove chimney rising from back roof slope
    ...box([0.04, -0.24, 2.26], [0.28, 0.0, 2.66], foundryBrick),
    ...box([0.02, -0.26, 2.64], [0.3, 0.02, 2.7], castIron),
    // Grand stepped false-front parapet wall
    ...box([-0.42, 0.74, 2.15], [2.42, 0.88, 2.46], pineClapboard),
    ...box([0.04, 0.75, 2.46], [1.96, 0.89, 2.64], agedOak),
    ...box([0.42, 0.76, 2.64], [1.58, 0.895, 2.776], darkWalnut),
    // Molded projecting timber cornices
    ...box([-0.45, 0.74, 2.13], [2.45, 0.93, 2.19], agedOak),
    ...box([-0.45, 0.75, 2.43], [2.45, 0.945, 2.495], agedOak),
    ...box([0.0, 0.76, 2.615], [2.0, 0.95, 2.67], pineClapboard),
    ...box([0.39, 0.77, 2.74], [1.61, 0.945, 2.776], burnishedBrass),
    // Decorative corbel brackets under the main false-front cornice
    ...[-0.32, 0.0, 0.34, 0.67, 1.0, 1.33, 1.66, 2.0, 2.32].flatMap((cx) =>
      box([cx - 0.032, 0.875, 2.35], [cx + 0.032, 0.935, 2.44], darkWalnut),
    ),
    // Vertical corner pilasters (rear pilasters terminate cleanly at the roof eave; front rise to false front)
    ...[-0.41, 2.35].flatMap((cx) => [
      ...box([cx, -0.41, 0.115], [cx + 0.06, -0.35, 2.155], agedOak),
      ...box([cx, 0.82, 0.115], [cx + 0.06, 0.88, 2.46], agedOak),
    ]),
    // Dark-walnut brass-trimmed signboard
    ...box([0.24, 0.88, 2.22], [1.76, 0.932, 2.575], darkWalnut),
    ...box([0.23, 0.922, 2.21], [1.77, 0.948, 2.248], burnishedBrass),
    ...box([0.23, 0.922, 2.545], [1.77, 0.948, 2.582], burnishedBrass),
    ...box([0.23, 0.922, 2.21], [0.268, 0.948, 2.582], burnishedBrass),
    ...box([1.732, 0.922, 2.21], [1.77, 0.948, 2.582], burnishedBrass),
  ];

  // Crisp raised cream "SALOON" lettering on the signboard
  const glyphs: readonly (readonly (readonly [number, number])[])[] = [
    [
      [0.155, 0.175],
      [0, 0.175],
      [0, 0.088],
      [0.155, 0.088],
      [0.155, 0],
      [0, 0],
    ],
    [
      [0, 0],
      [0.032, 0.175],
      [0.14, 0.175],
      [0.172, 0],
      [0.142, 0.084],
      [0.028, 0.084],
    ],
    [
      [0, 0.175],
      [0, 0],
      [0.15, 0],
    ],
    [
      [0, 0],
      [0, 0.175],
      [0.15, 0.175],
      [0.15, 0],
      [0, 0],
    ],
    [
      [0, 0],
      [0, 0.175],
      [0.15, 0.175],
      [0.15, 0],
      [0, 0],
    ],
    [
      [0, 0],
      [0, 0.175],
      [0.152, 0],
      [0.152, 0.175],
    ],
  ];
  glyphs.forEach((glyph, i) => {
    out.push(
      ...line(
        glyph.map(([gx, gz]) => [0.345 + i * 0.226 + gx, 0.952, 2.312 + gz] as Vec3),
        0.024,
        creamLetter,
      ),
    );
  });

  // 3 second-story multi-pane shuttered windows with warm glowing amber interiors
  for (const wx of [0.05, 1.0, 1.95]) {
    out.push(
      // Molded lintel & projecting sill
      ...box([wx - 0.24, 0.855, 1.99], [wx + 0.24, 0.94, 2.055], agedOak),
      ...box([wx - 0.24, 0.855, 1.46], [wx + 0.24, 0.945, 1.515], pineClapboard),
      // Window frame & warm amber interior pane
      ...box([wx - 0.195, 0.858, 1.515], [wx + 0.195, 0.912, 1.99], agedOak),
      ...box([wx - 0.15, 0.905, 1.55], [wx + 0.15, 0.926, 1.955], saloonWindowGlow),
      // Crisp wooden cross-muntins (+)
      ...box([wx - 0.016, 0.916, 1.545], [wx + 0.016, 0.938, 1.96], pineClapboard),
      ...box([wx - 0.155, 0.916, 1.735], [wx + 0.155, 0.938, 1.768], pineClapboard),
      // Flanking dark-walnut / barn-red louvered shutters
      ...box([wx - 0.305, 0.865, 1.515], [wx - 0.205, 0.915, 1.99], barnRed),
      ...box([wx + 0.205, 0.865, 1.515], [wx + 0.305, 0.915, 1.99], barnRed),
    );
  }

  // Weathered corrugated-tin porch awning + timber rafters & eaves fascia
  out.push(
    ...quad(
      [
        [-0.43, 0.85, 1.24],
        [2.43, 0.85, 1.24],
        [2.43, 1.4, 1.06],
        [-0.43, 1.4, 1.06],
      ],
      corrugatedTin,
    ),
    // Subtle standing-seam ribs on porch awning
    ...[-0.2, 0.28, 0.76, 1.24, 1.72, 2.2].flatMap((rx) =>
      beam([rx, 0.86, 1.25], [rx, 1.39, 1.074], 0.022, weatheredIronSheet),
    ),
    // Timber front fascia beam & gable edges under porch awning
    ...box([-0.44, 1.35, 1.015], [2.44, 1.415, 1.075], agedOak),
    ...beam([-0.425, 0.86, 1.225], [-0.425, 1.39, 1.045], 0.036, agedOak),
    ...beam([2.425, 0.86, 1.225], [2.425, 1.39, 1.045], 0.036, agedOak),
  );

  // 4 chamfered oak porch posts with plinths, capitals & diagonal knee braces
  for (const px of [-0.28, 0.56, 1.44, 2.28]) {
    out.push(
      ...box([px - 0.062, 1.255, 0.115], [px + 0.062, 1.38, 0.205], darkWalnut),
      ...box([px - 0.048, 1.27, 0.205], [px + 0.048, 1.365, 1.035], agedOak),
      ...box([px - 0.06, 1.258, 0.985], [px + 0.06, 1.376, 1.04], pineClapboard),
      // Diagonal knee brace back toward facade & sideways along fascia
      ...beam([px, 1.315, 0.88], [px, 1.08, 1.13], 0.045, pineClapboard),
    );
  }
  // Low timber porch railings flanking the central doorway
  for (const [rx0, rx1] of [
    [-0.24, 0.52],
    [1.48, 2.24],
  ] as const) {
    out.push(
      ...box([rx0, 1.29, 0.44], [rx1, 1.345, 0.49], pineClapboard),
      ...box([rx0, 1.298, 0.22], [rx1, 1.338, 0.255], agedOak),
      ...[0.2, 0.5, 0.8].flatMap((t) => {
        const bx = rx0 + (rx1 - rx0) * t;
        return box([bx - 0.02, 1.3, 0.24], [bx + 0.02, 1.335, 0.45], agedOak);
      }),
    );
  }

  // Hanging brass porch lantern over the central entrance
  out.push(...hangingLantern(1.0, 1.32, 1.03, 0.088));

  // Flanking ground-floor glowing saloon windows
  for (const wx of [0.08, 1.92]) {
    out.push(
      ...box([wx - 0.22, 0.855, 0.41], [wx + 0.22, 0.915, 0.94], agedOak),
      ...box([wx - 0.175, 0.9, 0.45], [wx + 0.175, 0.922, 0.9], saloonWindowGlow),
      ...box([wx - 0.015, 0.912, 0.445], [wx + 0.015, 0.934, 0.905], pineClapboard),
      ...box([wx - 0.18, 0.912, 0.655], [wx + 0.18, 0.934, 0.685], pineClapboard),
      ...box([wx - 0.24, 0.86, 0.375], [wx + 0.24, 0.945, 0.42], pineClapboard),
    );
  }

  // Recessed shadowed saloon doorway with twin louvered swinging batwing doors
  out.push(
    ...box([0.62, 0.855, 0.115], [1.38, 0.912, 1.035], agedOak),
    ...box([0.67, 0.84, 0.115], [1.33, 0.918, 0.99], darkInterior),
    // Transom window glow above the batwing doors
    ...box([0.69, 0.9, 0.86], [1.31, 0.924, 0.975], saloonWindowGlow),
    ...box([0.67, 0.895, 0.835], [1.33, 0.935, 0.868], pineClapboard),
  );
  // Twin louvered swinging batwing doors hovering cleanly above the threshold
  for (const [dx0, dx1, hingeSide] of [
    [0.69, 0.985, 0],
    [1.015, 1.31, 1],
  ] as const) {
    const mid = (dx0 + dx1) * 0.5;
    out.push(
      ...box([dx0, 0.92, 0.34], [dx1, 0.955, 0.77], agedOak),
      // Arched top rail of each batwing door
      ...cylinder(mid, 0.938, 0.768, 0.818, 0.14, 0.045, 7, pineClapboard),
      // Louvered horizontal slats
      ...[0.42, 0.51, 0.6, 0.69].flatMap((lz) =>
        box([dx0 + 0.025, 0.948, lz], [dx1 - 0.025, 0.968, lz + 0.032], pineClapboard),
      ),
      // Brass push plate near inner meeting edge
      ...box(
        [hingeSide === 0 ? dx1 - 0.065 : dx0 + 0.02, 0.952, 0.52],
        [hingeSide === 0 ? dx1 - 0.02 : dx0 + 0.065, 0.968, 0.64],
        burnishedBrass,
      ),
    );
  }

  // Side windows on +/-X walls so side views look crisp and detailed
  for (const side of [-1, 1]) {
    const sx = side === -1 ? -0.42 : 2.39;
    out.push(
      ...box([sx, 0.08, 1.5], [sx + 0.04, 0.48, 1.96], agedOak),
      ...box(
        [sx - (side === -1 ? 0.01 : 0), 0.13, 1.54],
        [sx + (side === 1 ? 0.05 : 0.03), 0.43, 1.92],
        saloonWindowGlow,
      ),
    );
  }

  // Whiskey barrel on the porch + dusty desert sagebrush tuft beside the boardwalk
  out.push(
    ...whiskeyBarrel(1.94, 1.12, 0.115, 0.165, 0.39),
    ...desertSageTuft([-0.33, 1.32, 0.08], 0.15, 0.12, 0.78, 511, 1.6),
  );

  return clampBounds(out, 3, 2);
}

// ---------------------------------------------------------------------------
// 6. cinderworks-mine: Red-Rock Canyon Mine Portal (2x1 passThrough, h=5)
// ---------------------------------------------------------------------------
function minePortal(): Mesh {
  const out: Mesh = [
    // Dusty desert earth footings under the left & right cliff buttresses
    ...box([-0.48, -0.45, 0], [-0.1, 0.45, 0.075], desertDust),
    ...box([1.1, -0.45, 0], [1.48, 0.45, 0.075], desertDust),
    // Sculpted stratified red-sandstone cliff buttresses (ZERO bricks!)
    ...angularRock([-0.34, -0.02, 0.34], [0.18, 0.38, 0.52], navajoSandstone, 61, 8),
    ...angularRock([-0.32, 0.06, 0.88], [0.21, 0.36, 0.56], navajoSandstone, 67, 8),
    ...angularRock([-0.26, -0.08, 1.38], [0.26, 0.34, 0.46], canyonCaprock, 71, 8),
    ...angularRock([1.34, 0.0, 0.34], [0.18, 0.38, 0.54], navajoSandstone, 73, 8),
    ...angularRock([1.32, -0.06, 0.9], [0.22, 0.36, 0.56], navajoSandstone, 79, 8),
    ...angularRock([1.26, 0.05, 1.4], [0.26, 0.34, 0.48], canyonCaprock, 83, 8),
    // Overhanging stratified red-sandstone canyon brow arching above the timber lintel
    ...angularRock([0.14, -0.04, 1.68], [0.46, 0.34, 0.34], navajoSandstone, 89, 8),
    ...angularRock([0.84, 0.02, 1.7], [0.46, 0.34, 0.36], navajoSandstone, 97, 8),
    ...angularRock([0.48, -0.02, 1.78], [0.44, 0.3, 0.28], canyonCaprock, 101, 8),
    // Tumbled red-sandstone scree boulders framing the entrance
    ...angularRock([1.32, 0.3, 0.14], [0.14, 0.14, 0.18], canyonCaprock, 103, 7),
    ...angularRock([-0.36, -0.3, 0.13], [0.13, 0.13, 0.16], navajoSandstone, 107, 7),
  ];

  // Heavy notched timber portal posts, double-beam lintels, tie-plates & diagonal knee braces
  for (const px of [-0.17, 1.17]) {
    const dir = px < 0.5 ? 1 : -1;
    out.push(
      // Front & rear heavy square oak portal posts
      ...beam([px, 0.21, 0.06], [px, 0.19, 1.38], 0.135, agedOak),
      ...beam([px, -0.21, 0.06], [px, -0.19, 1.38], 0.13, agedOak),
      // Cross cribbing connecting front & rear posts
      ...beam([px, -0.21, 0.52], [px, 0.21, 0.52], 0.085, pineClapboard),
      ...beam([px, -0.21, 1.02], [px, 0.21, 1.02], 0.085, pineClapboard),
      // Forged iron base shoes anchoring posts into rock
      ...box([px - 0.085, 0.115, 0.055], [px + 0.085, 0.305, 0.16], castIron),
      ...box([px - 0.085, -0.305, 0.055], [px + 0.085, -0.115, 0.16], castIron),
      // Diagonal timber knee braces framing the portal arch
      ...beam([px, 0.2, 1.0], [px + dir * 0.26, 0.2, 1.34], 0.082, pineClapboard),
      ...beam([px, -0.2, 1.0], [px + dir * 0.26, -0.2, 1.34], 0.078, pineClapboard),
      // Bolted iron tie-plates at post-to-lintel joints
      ...box([px - 0.08, 0.25, 1.27], [px + 0.08, 0.285, 1.44], castIron),
      ...box([px - 0.05, 0.28, 1.3], [px - 0.025, 0.295, 1.33], burnishedBrass),
      ...box([px + 0.025, 0.28, 1.3], [px + 0.05, 0.295, 1.33], burnishedBrass),
      ...box([px - 0.05, 0.28, 1.39], [px - 0.025, 0.295, 1.42], burnishedBrass),
      ...box([px + 0.025, 0.28, 1.39], [px + 0.05, 0.295, 1.42], burnishedBrass),
    );
  }

  // Double-beam notched timber lintels & overhead roof lagging planks
  out.push(
    ...beam([-0.34, 0.195, 1.38], [1.34, 0.195, 1.38], 0.15, pineClapboard),
    ...beam([-0.32, -0.195, 1.38], [1.32, -0.195, 1.38], 0.14, agedOak),
    ...[-0.1, 0.14, 0.38, 0.62, 0.86, 1.1].flatMap((lx) =>
      box([lx - 0.09, -0.25, 1.44], [lx + 0.09, 0.25, 1.495], agedOak),
    ),
  );

  // Narrow-gauge steel ore-cart tracks & weathered wooden cross-ties through the pass-through opening
  for (const ty of [-0.38, -0.19, 0.0, 0.19, 0.38]) {
    out.push(...box([0.15, ty - 0.036, 0.0], [0.85, ty + 0.036, 0.034], agedOak));
  }
  for (const rx of [0.27, 0.73]) {
    out.push(...box([rx - 0.024, -0.46, 0.032], [rx + 0.024, 0.46, 0.068], weatheredIronSheet));
  }

  // Rustic beveled wooden mine sign with gleaming sculpted brass directional arrow
  out.push(
    ...box([0.16, 0.265, 1.36], [0.84, 0.325, 1.58], darkWalnut),
    ...box([0.18, 0.315, 1.38], [0.82, 0.335, 1.56], agedOak),
    ...line(
      [
        [0.27, 0.345, 1.47],
        [0.71, 0.345, 1.47],
      ],
      0.042,
      burnishedBrass,
    ),
    ...line(
      [
        [0.6, 0.345, 1.535],
        [0.72, 0.345, 1.47],
        [0.6, 0.345, 1.405],
      ],
      0.036,
      burnishedBrass,
    ),
  );

  // Hanging miner's lantern dangling from the right portal knee brace
  out.push(...hangingLantern(0.98, 0.25, 1.25, 0.095));

  // Canyon desert sagebrush tufts (`botanicalFoliageMaterial` + `leafCluster`)
  out.push(
    ...desertSageTuft([-0.34, 0.29, 0.1], 0.13, 0.15, 0.9, 613, 1.1),
    ...desertSageTuft([1.22, -0.16, 1.56], 0.12, 3.6, 4.4, 617, 1.1),
  );

  return clampBounds(out, 2, 1);
}

// ---------------------------------------------------------------------------
// 7. cinderworks-saguaro: Copper Spur Saguaro Grove (1x1, h=4)
// ---------------------------------------------------------------------------
function flutedSaguaro(
  x: number,
  y: number,
  zBase: number,
  height: number,
  r: number,
  arms: readonly { angle: number; zFrac: number; reach: number; rise: number }[],
  bodyMat: Material,
  ribMat: Material,
): Mesh {
  const top = zBase + height;
  const out: Mesh = [
    // Main fluted trunk column with smooth swelling waist & rounded crown
    ...turn(
      x,
      y,
      [
        [zBase, r * 0.84, bodyMat],
        [zBase + height * 0.25, r * 0.96, bodyMat],
        [zBase + height * 0.62, r * 1.04, bodyMat],
        [zBase + height * 0.88, r * 0.94, bodyMat],
        [zBase + height * 0.96, r * 0.62, bodyMat],
        [top, r * 0.2, bodyMat],
      ],
      12,
    ),
  ];

  // 8 sculpted pleated vertical ribs running up the saguaro column
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.15;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    out.push(
      ...line(
        [
          [x + ca * r * 0.88, y + sa * r * 0.88, zBase + 0.04],
          [x + ca * r * 1.05, y + sa * r * 1.05, zBase + height * 0.58],
          [x + ca * r * 0.98, y + sa * r * 0.98, zBase + height * 0.87],
          [x + ca * r * 0.58, y + sa * r * 0.58, zBase + height * 0.97],
        ],
        r * 0.22,
        ribMat,
      ),
    );
  }

  // Delicate creamy-white saguaro crown blossoms around the apex
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    out.push(
      ...ellipsoid(
        [x + Math.cos(a) * r * 0.42, y + Math.sin(a) * r * 0.42, top - r * 0.05],
        [r * 0.26, r * 0.26, r * 0.22],
        creamLetter,
        6,
      ),
    );
  }
  out.push(...ellipsoid([x, y, top + r * 0.08], [r * 0.2, r * 0.2, r * 0.16], burnishedBrass, 6));

  // Smooth curved upward-elbow branching saguaro arms
  for (const arm of arms) {
    const ca = Math.cos(arm.angle);
    const sa = Math.sin(arm.angle);
    const az = zBase + height * arm.zFrac;
    const ar = r * 0.68;
    const tipZ = az + arm.rise;
    out.push(
      ...curvedTube(
        [
          { at: [x + ca * r * 0.55, y + sa * r * 0.55, az], r: ar * 0.78 },
          {
            at: [x + ca * (r + arm.reach * 0.48), y + sa * (r + arm.reach * 0.48), az - ar * 0.06],
            r: ar * 0.9,
          },
          {
            at: [
              x + ca * (r + arm.reach * 0.86),
              y + sa * (r + arm.reach * 0.86),
              az + arm.rise * 0.18,
            ],
            r: ar * 0.96,
          },
          {
            at: [x + ca * (r + arm.reach), y + sa * (r + arm.reach), az + arm.rise * 0.54],
            r: ar * 0.98,
          },
          {
            at: [
              x + ca * (r + arm.reach * 0.98),
              y + sa * (r + arm.reach * 0.98),
              az + arm.rise * 0.88,
            ],
            r: ar * 0.82,
          },
          {
            at: [x + ca * (r + arm.reach * 0.96), y + sa * (r + arm.reach * 0.96), tipZ],
            r: ar * 0.32,
          },
        ],
        8,
        bodyMat,
      ),
      // Sunlit outer rib ridge along the arm + tiny cream blossom at arm tip
      ...line(
        [
          [
            x + ca * (r + arm.reach + ar * 0.88),
            y + sa * (r + arm.reach + ar * 0.88),
            az + arm.rise * 0.25,
          ],
          [
            x + ca * (r + arm.reach + ar * 0.94),
            y + sa * (r + arm.reach + ar * 0.94),
            az + arm.rise * 0.82,
          ],
        ],
        ar * 0.24,
        ribMat,
      ),
      ...ellipsoid(
        [x + ca * (r + arm.reach * 0.96), y + sa * (r + arm.reach * 0.96), tipZ + ar * 0.14],
        [ar * 0.34, ar * 0.34, ar * 0.26],
        creamLetter,
        6,
      ),
    );
  }

  return out;
}

function grove(): Mesh {
  // Reuse `botanicalFoliageMaterial` for lush desert cactus-emerald bodies & pale-gold spine stipple!
  const cactusBody = botanicalFoliageMaterial('green', [22, 56, 32], [48, 102, 54], [88, 146, 76], {
    seed: 701,
    zMin: 0.22,
    zMax: 3.72,
    freq: 19,
    canopyR: 0.46,
    fringe: 0,
    accentRgb: [194, 176, 102],
    accentStrength: 0.2,
  });
  const cactusRib = botanicalFoliageMaterial('grass', [34, 74, 40], [72, 128, 66], [126, 174, 96], {
    seed: 709,
    zMin: 0.22,
    zMax: 3.75,
    freq: 22,
    canopyR: 0.46,
    fringe: 0,
    accentRgb: [224, 206, 134],
    accentStrength: 0.34,
  });
  const pricklyPad = botanicalFoliageMaterial(
    'grass',
    [36, 72, 38],
    [76, 118, 60],
    [118, 158, 82],
    {
      seed: 719,
      zMin: 0.15,
      zMax: 0.9,
      freq: 21,
      canopyR: 0.46,
      fringe: 0,
    },
  );

  const out: Mesh = [
    // Sculpted dusty desert earth mound & stratified red-sandstone rockery base
    ...cylinder(0, 0, 0, 0.085, 0.45, 0.39, 12, desertDust, { capBottom: true }),
    ...angularRock([-0.3, 0.1, 0.11], [0.12, 0.11, 0.13], navajoSandstone, 727, 7),
    ...angularRock([0.24, -0.24, 0.1], [0.11, 0.095, 0.11], canyonCaprock, 733, 7),
    ...angularRock([0.04, 0.31, 0.09], [0.09, 0.08, 0.09], navajoSandstone, 739, 6),
    // 3 stately multi-armed fluted Saguaro cacti
    ...flutedSaguaro(
      -0.11,
      -0.11,
      0.06,
      1.47,
      0.104,
      [
        { angle: 0.22, zFrac: 0.56, reach: 0.13, rise: 0.44 },
        { angle: 3.35, zFrac: 0.42, reach: 0.12, rise: 0.46 },
      ],
      cactusBody,
      cactusRib,
    ),
    ...flutedSaguaro(
      0.18,
      0.12,
      0.06,
      1.02,
      0.076,
      [
        { angle: -0.65, zFrac: 0.48, reach: 0.1, rise: 0.34 },
        { angle: 2.35, zFrac: 0.62, reach: 0.09, rise: 0.28 },
      ],
      cactusBody,
      cactusRib,
    ),
    ...flutedSaguaro(
      -0.15,
      0.24,
      0.06,
      0.7,
      0.062,
      [{ angle: 1.45, zFrac: 0.5, reach: 0.085, rise: 0.26 }],
      cactusBody,
      cactusRib,
    ),
    // Low prickly-pear cactus pads + crimson tuna fruit buds
    ...rotateZ(
      ellipsoid([0.23, -0.09, 0.15], [0.075, 0.032, 0.085], pricklyPad, 7),
      0.4,
      0.23,
      -0.09,
    ),
    ...rotateZ(
      ellipsoid([0.3, -0.04, 0.23], [0.062, 0.026, 0.072], pricklyPad, 7),
      -0.3,
      0.3,
      -0.04,
    ),
    ...ellipsoid([0.28, -0.04, 0.31], [0.024, 0.024, 0.032], barnRed, 6),
    ...ellipsoid([0.21, -0.1, 0.24], [0.022, 0.022, 0.028], barnRed, 6),
    // Dry desert sagebrush tuft (`leafCluster` + `botanicalFoliageMaterial`)
    ...desertSageTuft([-0.26, -0.24, 0.08], 0.125, 0.18, 0.85, 743, 0.48),
  ];

  return clampBounds(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 8. cinderworks-wagon: Classic Conestoga Covered Pioneer Wagon (2x1, h=4)
// ---------------------------------------------------------------------------
function wagonWheel(x: number, y: number, r: number): Mesh {
  const rimPts = (radius: number, segs: number): Vec3[] =>
    Array.from({ length: segs + 1 }, (_, i) => {
      const a = (i / segs) * Math.PI * 2;
      return [x + radius * Math.cos(a), y, r + radius * Math.sin(a)];
    });
  return [
    // Outer forged iron tire rim
    ...line(rimPts(r - 0.018, 14), 0.038, castIron),
    // Inner wooden felloe ring
    ...line(rimPts(r - 0.042, 14), 0.028, agedOak),
    // 10 finely spoked wooden spokes
    ...Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * Math.PI * 2;
      return beam(
        [x, y, r],
        [x + (r - 0.045) * Math.cos(a), y, r + (r - 0.045) * Math.sin(a)],
        0.024,
        pineClapboard,
      );
    }).flat(),
    // Turned iron-banded wheel hub
    ...rotateX(
      cylinder(x, y, r - 0.055, r + 0.055, 0.056, 0.056, 8, weatheredIronSheet),
      Math.PI / 2,
      y,
      r,
    ),
    ...ellipsoid([x, y + (y > 0 ? 0.035 : -0.035), r], [0.042, 0.032, 0.042], burnishedBrass, 6),
  ];
}

function wagon(): Mesh {
  // Classic Conestoga prairie-schooner canvas bonnet: gently flared higher at ends, dipped in center!
  const xStations = [-0.45, -0.24, 0.0, 0.25, 0.5, 0.76, 1.01];
  const hoodRing = (xi: number): Vec3[] => {
    const x = xStations[xi]!;
    const t = xi / (xStations.length - 1); // 0 rear -> 1 front
    const endFlare = Math.pow(Math.abs(t - 0.5) * 2, 1.8);
    const ribPinch = xi % 2 === 1 ? -0.018 : 0.012;
    const halfW = 0.345 + endFlare * 0.032 + ribPinch * 0.4;
    const crownH = 0.655 + endFlare * 0.088 + ribPinch;
    return Array.from({ length: 16 }, (_, i) => {
      const a = (i / 15) * Math.PI;
      return [x, halfW * Math.cos(a), 0.81 + crownH * Math.sin(a)];
    });
  };

  const rings = xStations.map((_, i) => hoodRing(i));
  const out: Mesh = [
    // Heavy rear & front axles + longitudinal undercarriage reach beam
    ...beam([-0.2, -0.4, 0.305], [-0.2, 0.4, 0.305], 0.062, castIron),
    ...beam([0.78, -0.4, 0.265], [0.78, 0.4, 0.265], 0.058, castIron),
    ...beam([-0.24, 0, 0.31], [0.84, 0, 0.29], 0.065, agedOak),
    // 4 finely spoked iron-rimmed wooden wheels (larger rear, slightly smaller front)
    ...wagonWheel(-0.2, -0.385, 0.305),
    ...wagonWheel(-0.2, 0.385, 0.305),
    ...wagonWheel(0.78, -0.385, 0.265),
    ...wagonWheel(0.78, 0.385, 0.265),
    // Weathered planked oak wagon bed & flared timber sides (ZERO zebra stripes!)
    ...box([-0.43, -0.31, 0.36], [1.02, 0.31, 0.52], agedOak),
    ...box([-0.44, -0.33, 0.5], [1.03, 0.33, 0.825], pineClapboard),
    // Forged iron corner straps & vertical side brace ribs
    ...[-0.44, 0.04, 0.54, 1.02].flatMap((sx) => [
      ...box([sx - 0.022, -0.342, 0.48], [sx + 0.022, -0.318, 0.835], castIron),
      ...box([sx - 0.022, 0.318, 0.48], [sx + 0.022, 0.342, 0.835], castIron),
    ]),
    // Driver's bench seat, backrest, footboard & forged iron brake lever
    ...box([0.92, -0.31, 0.72], [1.14, 0.31, 0.79], agedOak),
    ...box([0.91, -0.31, 0.79], [0.97, 0.31, 0.94], darkWalnut),
    ...box([1.06, -0.29, 0.52], [1.18, 0.29, 0.575], agedOak),
    ...beam([0.92, 0.34, 0.62], [1.06, 0.38, 0.96], 0.028, weatheredIronSheet),
    // Smoothly arched prairie-schooner canvas hood (`pioneerCanvas` rgbShader!)
    ...rings.slice(1).flatMap((ring, i) => loft(rings[i]!, ring, pioneerCanvas)),
    // Subtle arched hoop seams along canvas bows
    ...[0, 2, 4, 6].flatMap((idx) => line(rings[idx]!, 0.022, pioneerCanvas)),
    // Deep shadowed wagon interior at rear & front hood openings
    ...polygon(
      rings[0]!.map(([x, y, z]) => [x + 0.02, y * 0.88, 0.82 + (z - 0.81) * 0.88] as Vec3),
      darkInterior,
    ),
    ...polygon(
      rings.at(-1)!.map(([x, y, z]) => [x - 0.02, y * 0.88, 0.82 + (z - 0.81) * 0.88] as Vec3),
      darkInterior,
    ),
    // Lashed side oak water barrel + hemp lashing straps
    ...rotateX(whiskeyBarrel(0.28, 0.41, 0.55, 0.095, 0.24), Math.PI / 2, 0.41, 0.67),
    ...beam([0.19, 0.33, 0.6], [0.19, 0.42, 0.74], 0.02, hempRope),
    ...beam([0.37, 0.33, 0.6], [0.37, 0.42, 0.74], 0.02, hempRope),
    // Hanging glowing brass lantern at front corner of driver's box
    ...hangingLantern(1.12, 0.33, 0.94, 0.072),
    // Twin tapering front hitching shafts + iron singletree crossbar
    ...[-0.19, 0.19].flatMap((sy) =>
      beam([1.0, sy, 0.47], [1.475, sy * 0.76, 0.31], 0.052, agedOak),
    ),
    ...beam([1.22, -0.22, 0.42], [1.22, 0.22, 0.42], 0.036, weatheredIronSheet),
  ];

  return clampBounds(out, 2, 1);
}

// ---------------------------------------------------------------------------
// 9. cinderworks-water-tower: Old West Railroad Water Tower (2x1, h=7)
// ---------------------------------------------------------------------------
function waterTower(): Mesh {
  const cx = 0.49;
  const out: Mesh = [
    // Dusty earth pad occupying full 2x1 footprint
    ...box([-0.46, -0.44, 0], [1.46, 0.44, 0.08], desertDust),
    // Heavy plank catwalk deck + supporting timber cross-joists
    ...box([-0.06, -0.43, 1.5], [1.04, 0.43, 1.6], weatheredBoardwalk),
    ...[-0.32, 0, 0.32].flatMap((jy) =>
      box([-0.04, jy - 0.04, 1.43], [1.02, jy + 0.04, 1.51], agedOak),
    ),
    // Smooth 18-seg vertical-stave redwood cistern drum (`staveRedwood` rgbShader!)
    ...cylinder(cx, 0, 1.6, 2.38, 0.4, 0.39, 18, staveRedwood),
    // 4 protruding riveted iron tension hoops + turnbuckle lugs
    ...[1.69, 1.88, 2.07, 2.26].flatMap((hz) => [
      ...cylinder(cx, 0, hz - 0.024, hz + 0.024, 0.414, 0.414, 18, castIron, { capTop: false }),
      ...box([cx + 0.39, -0.045, hz - 0.032], [cx + 0.445, 0.045, hz + 0.032], weatheredIronSheet),
    ]),
    // Conical cedar-shingle roof with overhanging eaves & wrought-iron finial
    ...turn(
      cx,
      0,
      [
        [2.34, 0.465, agedOak],
        [2.38, 0.47, cedarShingle],
        [2.54, 0.26, cedarShingle],
        [2.68, 0.04, cedarShingle],
      ],
      18,
    ),
    ...cylinder(cx, 0, 2.66, 2.776, 0.026, 0.012, 8, castIron),
    ...ellipsoid([cx, 0, 2.71], [0.048, 0.048, 0.048], burnishedBrass, 7),
  ];

  // 4 stone footing pads, stout battered oak trestle legs, timber X-bracing & iron gussets
  const legXs = [0.06, 0.92] as const;
  const legYs = [-0.32, 0.32] as const;
  for (const lx of legXs) {
    for (const ly of legYs) {
      const topX = cx + (lx - cx) * 0.78;
      const topY = ly * 0.74;
      out.push(
        // Stepped sandstone footing pier
        ...box([lx - 0.1, ly - 0.1, 0.07], [lx + 0.1, ly + 0.1, 0.16], canyonCaprock),
        // Battered oak trestle post
        ...beam([lx, ly, 0.14], [topX, topY, 1.52], 0.115, agedOak),
        // Iron base collar & upper gusset plate
        ...box([lx - 0.075, ly - 0.075, 0.15], [lx + 0.075, ly + 0.075, 0.21], castIron),
        ...box([topX - 0.07, topY - 0.07, 1.38], [topX + 0.07, topY + 0.07, 1.48], castIron),
      );
    }
  }
  // Two tiers of horizontal girts & diagonal X-bracing across all 4 faces
  for (const ly of legYs) {
    const midY = ly * 0.87;
    out.push(
      ...beam([0.1, midY, 0.82], [0.88, midY, 0.82], 0.068, agedOak),
      ...beam([0.08, ly * 0.94, 0.24], [0.85, ly * 0.8, 1.38], 0.052, pineClapboard),
      ...beam([0.9, ly * 0.94, 0.24], [0.13, ly * 0.8, 1.38], 0.052, pineClapboard),
    );
  }
  for (const lx of legXs) {
    const midX = cx + (lx - cx) * 0.87;
    out.push(
      ...beam([midX, -0.28, 0.82], [midX, 0.28, 0.82], 0.068, agedOak),
      ...beam(
        [cx + (lx - cx) * 0.95, -0.3, 0.24],
        [cx + (lx - cx) * 0.82, 0.25, 1.38],
        0.05,
        pineClapboard,
      ),
      ...beam(
        [cx + (lx - cx) * 0.95, 0.3, 0.24],
        [cx + (lx - cx) * 0.82, -0.25, 1.38],
        0.05,
        pineClapboard,
      ),
    );
  }

  // Catwalk perimeter safety rail posts & handrails
  for (const px of [-0.03, 0.49, 1.01]) {
    for (const py of [-0.4, 0.4]) {
      out.push(...beam([px, py, 1.59], [px, py, 1.82], 0.038, agedOak));
    }
  }
  out.push(
    ...beam([-0.03, -0.4, 1.81], [1.01, -0.4, 1.81], 0.036, pineClapboard),
    ...beam([-0.03, 0.4, 1.81], [1.01, 0.4, 1.81], 0.036, pineClapboard),
    ...beam([-0.03, -0.4, 1.81], [-0.03, 0.4, 1.81], 0.036, pineClapboard),
  );

  // Counterweighted iron locomotive water spout, overhead pulley bracket & chain on +X side
  out.push(
    ...line(
      [
        [0.86, 0.02, 1.72],
        [1.12, 0.02, 1.72],
        [1.14, 0.02, 1.28],
        [1.42, 0.02, 1.08],
      ],
      0.095,
      castIron,
    ),
    // Flared pouring mouth collar on spout tip
    ...box([1.37, -0.05, 1.01], [1.46, 0.09, 1.12], weatheredIronSheet),
    // Overhead pulley crane arm & hanging chain + iron counterweight
    ...beam([0.84, 0.02, 2.34], [1.26, 0.02, 2.34], 0.048, castIron),
    ...beam([1.24, 0.02, 2.34], [1.38, 0.02, 1.14], 0.018, weatheredIronSheet),
    ...beam([0.96, -0.14, 2.34], [0.96, -0.14, 1.9], 0.018, weatheredIronSheet),
    ...cylinder(0.96, -0.14, 1.72, 1.92, 0.068, 0.068, 8, castIron),
  );

  // Wooden maintenance ladder climbing the +Y face from ground to roof eaves
  out.push(
    ...[0.06, 0.24].flatMap((lx) => [
      ...beam([lx, 0.4, 0.08], [lx + 0.04, 0.39, 1.62], 0.04, agedOak),
      ...beam([lx + 0.04, 0.41, 1.6], [lx + 0.04, 0.41, 2.36], 0.038, agedOak),
    ]),
    ...Array.from({ length: 13 }, (_, i) => {
      const lz = 0.2 + i * 0.172;
      const dx = lz < 1.6 ? ((lz - 0.08) / 1.54) * 0.04 : 0.04;
      const ly = lz < 1.6 ? 0.395 : 0.41;
      return beam([0.06 + dx, ly, lz], [0.24 + dx, ly, lz], 0.028, pineClapboard);
    }).flat(),
  );

  return clampBounds(out, 2, 1);
}

// ---------------------------------------------------------------------------
// 10. cinderworks-porch: Frontier Boardwalk Porch Rail (edgeWall, h=2)
// ---------------------------------------------------------------------------
function porchWall(): Mesh {
  const out: Mesh = [
    // Dark boardwalk timber sill curb
    ...box([0.365, -0.49, 0], [0.488, 0.49, 0.08], weatheredBoardwalk),
    // Textured vertical board-and-batten western pine wainscot
    ...box([0.382, -0.488, 0.08], [0.462, 0.488, 0.38], boardAndBattenPine),
    // Protruding vertical batten strips along the wainscot
    ...[-0.36, -0.22, -0.08, 0.08, 0.22, 0.36].flatMap((by) =>
      box([0.455, by - 0.018, 0.08], [0.478, by + 0.018, 0.375], pineClapboard),
    ),
    // Molded oak chair-rail ledge capping the wainscot
    ...box([0.365, -0.49, 0.37], [0.488, 0.49, 0.425], agedOak),
    // Stout beveled timber top handrail + lower rail fillet
    ...box([0.378, -0.49, 0.605], [0.475, 0.49, 0.642], agedOak),
    ...box([0.365, -0.49, 0.638], [0.49, 0.49, 0.69], pineClapboard),
  ];

  // 3 chamfered square porch posts with base collars & tiered molded caps
  for (const py of [-0.43, 0.0, 0.43]) {
    out.push(
      ...box([0.362, py - 0.056, 0.075], [0.492, py + 0.056, 0.145], darkWalnut),
      ...box([0.374, py - 0.046, 0.145], [0.482, py + 0.046, 0.68], agedOak),
      ...box([0.362, py - 0.058, 0.675], [0.492, py + 0.058, 0.71], pineClapboard),
      ...box([0.384, py - 0.04, 0.71], [0.47, py + 0.04, 0.735], darkWalnut),
    );
  }

  // 6 delicately turned balusters between the porch posts
  for (const by of [-0.32, -0.215, -0.11, 0.11, 0.215, 0.32]) {
    out.push(
      ...turn(
        0.428,
        by,
        [
          [0.42, 0.028, agedOak],
          [0.465, 0.02, pineClapboard],
          [0.52, 0.032, pineClapboard],
          [0.57, 0.018, agedOak],
          [0.612, 0.028, agedOak],
        ],
        8,
      ),
    );
  }

  return clampBounds(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 11. cinderworks-sign: Copper Spur Trailhead Outpost Sign (1x1, h=3)
// ---------------------------------------------------------------------------
function outpost(): Mesh {
  // Sculpted gleaming 3D 5-pointed Sheriff's star centered at (-0.01, 0.088, 0.90)
  const scx = -0.01;
  const scz = 0.905;
  const starRing: Vec3[] = Array.from({ length: 10 }, (_, i) => {
    const a = (i / 5) * Math.PI;
    const r = i % 2 ? 0.068 : 0.155;
    return [scx + r * Math.sin(a), 0.082, scz + r * Math.cos(a)];
  });
  const starApex: Vec3 = [scx, 0.128, scz];

  const out: Mesh = [
    // Dusty earth base + stratified sandstone rock cairn anchoring the post
    ...cylinder(-0.04, 0, 0, 0.055, 0.35, 0.31, 10, desertDust, { capBottom: true }),
    ...angularRock([-0.16, 0.09, 0.1], [0.13, 0.12, 0.14], navajoSandstone, 809, 7),
    ...angularRock([0.08, 0.11, 0.09], [0.12, 0.11, 0.12], canyonCaprock, 811, 7),
    ...angularRock([-0.06, -0.14, 0.11], [0.14, 0.11, 0.14], navajoSandstone, 821, 7),
    ...angularRock([0.14, -0.09, 0.08], [0.1, 0.09, 0.1], canyonCaprock, 823, 6),
    // Desert sagebrush tuft tucked beside the stone cairn
    ...desertSageTuft([0.23, 0.15, 0.05], 0.12, 0.1, 0.72, 827, 0.48),
    // Rough-hewn weathered barked timber post with iron collar & beveled cap
    ...cylinder(-0.05, 0, 0.05, 1.09, 0.062, 0.054, 9, hitchBark),
    ...box([-0.12, -0.07, 1.08], [0.02, 0.07, 1.143], agedOak),
    ...cylinder(-0.05, 0, 0.23, 0.275, 0.068, 0.068, 9, castIron, { capTop: false }),
    // Beveled dark-walnut Sheriff plaque with brass trim bars
    ...box([-0.33, -0.055, 0.76], [0.31, 0.07, 1.045], darkWalnut),
    ...box([-0.34, 0.052, 0.755], [0.32, 0.078, 0.785], burnishedBrass),
    ...box([-0.34, 0.052, 1.02], [0.32, 0.078, 1.05], burnishedBrass),
    // 3D faceted brass 5-pointed Sheriff's star + 5 tiny brass tip balls
    ...starRing.flatMap((pt, i) =>
      polygon([starApex, pt, starRing[(i + 1) % starRing.length]!], burnishedBrass),
    ),
    ...starRing
      .filter((_, i) => i % 2 === 0)
      .flatMap(([px, py, pz]) =>
        ellipsoid([px, py + 0.012, pz], [0.02, 0.02, 0.02], burnishedBrass, 6),
      ),
    // Upper beveled directional wooden arrow trailboard (warm pine, pointing -X)
    ...extrudedArrow(
      [
        [-0.45, 0.62],
        [-0.33, 0.715],
        [0.29, 0.715],
        [0.29, 0.535],
        [-0.33, 0.535],
      ],
      0.032,
      0.075,
      pineClapboard,
    ),
    ...box([-0.24, 0.072, 0.608], [0.18, 0.088, 0.642], darkWalnut),
    ...box([-0.085, 0.072, 0.665], [-0.045, 0.092, 0.695], castIron),
    ...box([-0.085, 0.072, 0.555], [-0.045, 0.092, 0.585], castIron),
    // Lower beveled directional wooden arrow trailboard (weathered barn-red, pointing +X)
    ...extrudedArrow(
      [
        [-0.3, 0.48],
        [0.33, 0.48],
        [0.45, 0.395],
        [0.33, 0.31],
        [-0.3, 0.31],
      ],
      0.032,
      0.075,
      barnRed,
    ),
    ...box([-0.2, 0.072, 0.38], [0.24, 0.088, 0.412], creamLetter),
    ...box([-0.085, 0.072, 0.43], [-0.045, 0.092, 0.46], castIron),
    ...box([-0.085, 0.072, 0.33], [-0.045, 0.092, 0.36], castIron),
  ];

  return clampBounds(out, 1, 1);
}

/** Extrudes a 2D (x, z) directional arrow outline into a solid 3D plank between y0 and y1. */
function extrudedArrow(
  pts: readonly (readonly [number, number])[],
  y0: number,
  y1: number,
  mat: Material,
): Mesh {
  const front: Vec3[] = pts.map(([x, z]) => [x, y1, z]);
  const back: Vec3[] = pts.map(([x, z]) => [x, y0, z]);
  const out: Mesh = [...polygon(front, mat), ...polygon([...back].reverse(), mat)];
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    out.push(...quad([back[i]!, back[j]!, front[j]!, front[i]!], mat));
  }
  return out;
}

// ---------------------------------------------------------------------------
// 12. cinderworks-hitch: Authentic Saloon Hitching Rail & Barrel (1x1, h=2)
// ---------------------------------------------------------------------------
function hitch(): Mesh {
  const out: Mesh = [
    // Subtle dusty saloon-front earth patch
    ...cylinder(0, 0, 0, 0.025, 0.45, 0.42, 12, desertDust, { capBottom: true }),
    // Barked rough-hewn oak posts (`botanicalBarkMaterial`) with pale cut timber tops
    ...cylinder(-0.32, -0.18, 0.01, 0.72, 0.068, 0.058, 10, hitchBark),
    ...cylinder(0.34, -0.18, 0.01, 0.735, 0.066, 0.056, 10, hitchBark),
    ...cylinder(-0.32, -0.18, 0.715, 0.725, 0.054, 0.054, 10, pineClapboard),
    ...cylinder(0.34, -0.18, 0.73, 0.736, 0.052, 0.052, 10, pineClapboard),
    // Forged iron notch tie-straps securing the crossbar to the posts
    ...box([-0.375, -0.235, 0.565], [-0.265, -0.125, 0.665], castIron),
    ...box([0.285, -0.235, 0.565], [0.395, -0.125, 0.665], castIron),
    // Heavy weathered notched timber crossbar
    ...beam([-0.45, -0.18, 0.615], [0.46, -0.18, 0.615], 0.088, pineClapboard),
    // Detailed vertical-stave iron-hooped whiskey barrel beside the rail
    ...whiskeyBarrel(-0.23, 0.19, 0.015, 0.18, 0.43),
  ];

  // Neatly coiled 3-loop braided hemp lasso rope draped naturally over the rail
  for (let loop = 0; loop < 3; loop++) {
    const dx = loop * 0.028;
    const dy = loop * 0.012;
    const dz = loop * 0.014;
    out.push(
      ...line(
        [
          [0.14 + dx, -0.235 + dy, 0.635],
          [0.155 + dx, -0.155 + dy, 0.665],
          [0.215 + dx, -0.105 + dy, 0.58],
          [0.235 + dx, -0.085 + dy, 0.39 - dz],
          [0.175 + dx, -0.075 + dy, 0.31 - dz],
          [0.1 + dx, -0.08 + dy, 0.38 - dz],
          [0.115 + dx, -0.115 + dy, 0.57],
          [0.14 + dx, -0.235 + dy, 0.635],
        ],
        0.026,
        hempRope,
      ),
    );
  }
  // Small hanging rope tail knot
  out.push(...beam([0.14, -0.085, 0.55], [0.06, -0.06, 0.43], 0.024, hempRope));

  // Forged iron horseshoe hanging on a wooden peg driven into the left post
  out.push(
    ...beam([-0.32, -0.14, 0.49], [-0.32, -0.07, 0.51], 0.024, agedOak),
    ...line(
      [
        [-0.37, -0.085, 0.41],
        [-0.375, -0.085, 0.475],
        [-0.345, -0.085, 0.515],
        [-0.295, -0.085, 0.515],
        [-0.265, -0.085, 0.475],
        [-0.27, -0.085, 0.41],
      ],
      0.024,
      weatheredIronSheet,
    ),
  );

  return clampBounds(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 13. cinderworks-mesa: Monument-Valley Stratified Red-Rock Butte (2x2, h=5)
// ---------------------------------------------------------------------------
function steppedButte(
  cx: number,
  cy: number,
  tiers: readonly (readonly [z: number, rx: number, ry: number, shiftX: number, shiftY: number])[],
  sides: number,
  seed: number,
  sideMat: Material,
  capMat: Material,
): Mesh {
  const rings = tiers.map(([z, rx, ry, sx, sy], ti) =>
    Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2 + 0.18;
      // Consistent angular canyon flutes & ledges across vertical tiers
      const flute =
        1 +
        Math.cos(a * 3 + seed) * 0.12 +
        Math.sin(a * 5 - seed * 0.7) * 0.07 +
        (hash2(i, seed + ti * 3, 907) - 0.5) * 0.08;
      const zWobble = ti === 0 ? 0 : Math.sin(a * 3 + ti) * 0.025;
      return [
        cx + sx + Math.cos(a) * rx * flute,
        cy + sy + Math.sin(a) * ry * flute,
        Math.max(0, z + zWobble),
      ] as Vec3;
    }),
  );
  const out: Mesh = [];
  for (let t = 0; t + 1 < rings.length; t++) {
    const lo = rings[t]!;
    const hi = rings[t + 1]!;
    const mat = t === rings.length - 2 ? capMat : sideMat;
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      out.push(...quad([lo[i]!, lo[j]!, hi[j]!, hi[i]!], mat));
    }
  }
  out.push(...polygon(rings.at(-1)!, capMat));
  return out;
}

function mesa(): Mesh {
  const out: Mesh = [
    // Broad dusty red-sandstone talus apron grounding the 2x2 formation
    ...cylinder(0.5, 0.5, 0, 0.075, 0.94, 0.88, 14, desertDust, { capBottom: true }),
    // Main towering Monument-Valley flat-topped red-rock butte (ZERO bricks!)
    ...steppedButte(
      0.42,
      0.48,
      [
        [0.02, 0.84, 0.78, 0.06, 0.04],
        [0.28, 0.78, 0.72, 0.04, 0.03],
        [0.54, 0.64, 0.58, 0.02, 0.02],
        [0.72, 0.62, 0.56, 0.0, 0.01],
        [1.06, 0.5, 0.44, -0.04, -0.02],
        [1.22, 0.48, 0.42, -0.05, -0.02],
        [1.56, 0.43, 0.37, -0.06, -0.03],
        [1.76, 0.46, 0.4, -0.07, -0.03],
        [1.96, 0.42, 0.36, -0.07, -0.03],
      ],
      14,
      911,
      navajoSandstone,
      canyonCaprock,
    ),
    // Secondary Monument-Valley "mitten" spire pinnacle rising on the +X shoulder
    ...steppedButte(
      1.08,
      0.24,
      [
        [0.04, 0.36, 0.34, 0, 0],
        [0.36, 0.3, 0.28, 0.02, -0.01],
        [0.72, 0.22, 0.21, 0.03, -0.02],
        [1.08, 0.19, 0.18, 0.04, -0.02],
        [1.3, 0.15, 0.14, 0.04, -0.02],
      ],
      10,
      919,
      navajoSandstone,
      canyonCaprock,
    ),
    // Lower projecting red-sandstone cliff shelf on the +Y/-X corner
    ...steppedButte(
      -0.06,
      0.96,
      [
        [0.03, 0.36, 0.34, 0, 0],
        [0.34, 0.32, 0.3, 0.02, -0.02],
        [0.64, 0.28, 0.26, 0.02, -0.03],
        [0.76, 0.25, 0.23, 0.02, -0.03],
      ],
      9,
      929,
      canyonCaprock,
      navajoSandstone,
    ),
    // Scattered angular sandstone talus scree boulders around the base
    ...angularRock([0.24, 1.32, 0.12], [0.16, 0.13, 0.15], navajoSandstone, 937, 7),
    ...angularRock([0.92, 1.24, 0.14], [0.18, 0.15, 0.18], canyonCaprock, 941, 7),
    ...angularRock([1.34, 0.78, 0.13], [0.15, 0.14, 0.16], navajoSandstone, 947, 7),
    ...angularRock([1.28, -0.14, 0.11], [0.14, 0.12, 0.13], canyonCaprock, 953, 7),
    ...angularRock([-0.34, 0.12, 0.11], [0.13, 0.12, 0.14], navajoSandstone, 967, 6),
    // Sparse desert sagebrush tufts (`botanicalFoliageMaterial` + `leafCluster`)
    ...desertSageTuft([-0.24, 1.18, 0.06], 0.13, 0.1, 0.85, 971, 1.3),
    ...desertSageTuft([1.2, 0.98, 0.06], 0.125, 0.1, 0.85, 977, 1.3),
    ...desertSageTuft([-0.04, 0.94, 0.76], 0.11, 1.75, 2.35, 983, 1.2),
  ];

  return clampBounds(out, 2, 2);
}

// ---------------------------------------------------------------------------
// 14. cinderworks-trough: Planked Oak Horse Trough & Hand Pump (1x1, h=1)
// ---------------------------------------------------------------------------
function trough(): Mesh {
  const out: Mesh = [
    // Subtle dusty earth pad beneath the timber skids
    ...box([-0.46, -0.26, 0], [0.46, 0.26, 0.018], desertDust),
    // Heavy oak ground skids
    ...[-0.34, 0.34].flatMap((sx) =>
      box([sx - 0.042, -0.23, 0.012], [sx + 0.042, 0.23, 0.056], darkWalnut),
    ),
    // Weathered planked oak trough bottom + thick side & end walls
    ...box([-0.425, -0.205, 0.052], [0.425, 0.205, 0.11], agedOak),
    ...box([-0.43, -0.218, 0.105], [0.43, -0.162, 0.208], pineClapboard),
    ...box([-0.43, 0.162, 0.105], [0.43, 0.218, 0.208], pineClapboard),
    ...box([-0.43, -0.218, 0.105], [-0.365, 0.218, 0.208], agedOak),
    ...box([0.365, -0.218, 0.105], [0.43, 0.218, 0.208], agedOak),
    // Forged iron binding straps wrapping the wooden trough + brass rivets
    ...[-0.39, 0.0, 0.39].flatMap((bx) => [
      ...box([bx - 0.02, -0.228, 0.075], [bx + 0.02, 0.228, 0.105], castIron),
      ...box([bx - 0.02, -0.228, 0.172], [bx + 0.02, 0.228, 0.198], castIron),
      ...box([bx - 0.01, -0.234, 0.178], [bx + 0.01, -0.224, 0.192], burnishedBrass),
      ...box([bx - 0.01, 0.224, 0.178], [bx + 0.01, 0.234, 0.192], burnishedBrass),
    ]),
    // Shimmering translucent turquoise-blue water surface + delicate ripple highlights
    ...box([-0.365, -0.162, 0.155], [0.365, 0.162, 0.18], troughWater),
    ...beam([-0.26, -0.05, 0.184], [-0.14, -0.01, 0.184], 0.012, waterFoam),
    ...beam([-0.14, 0.04, 0.184], [0.06, 0.06, 0.184], 0.01, waterFoam),
    ...beam([0.1, -0.06, 0.184], [0.24, -0.04, 0.184], 0.009, waterFoam),
    // Cast-iron hand-pump standpipe, base flange, domed cap, curved spout & trickle
    ...turn(
      -0.34,
      -0.09,
      [
        [0.05, 0.062, castIron],
        [0.09, 0.042, castIron],
        [0.24, 0.036, weatheredIronSheet],
        [0.285, 0.046, castIron],
        [0.326, 0.024, castIron],
      ],
      10,
    ),
    ...line(
      [
        [-0.33, -0.09, 0.275],
        [-0.24, -0.09, 0.285],
        [-0.2, -0.09, 0.255],
      ],
      0.03,
      castIron,
    ),
    // Thin glistening water trickle pouring from spout into trough
    ...beam([-0.2, -0.09, 0.25], [-0.2, -0.09, 0.18], 0.014, waterFoam),
    // Forged pump handle lever extending to -X with wooden grip
    ...line(
      [
        [-0.36, -0.09, 0.27],
        [-0.43, -0.09, 0.295],
        [-0.475, -0.09, 0.26],
      ],
      0.022,
      weatheredIronSheet,
    ),
    ...ellipsoid([-0.475, -0.09, 0.255], [0.024, 0.02, 0.024], agedOak, 6),
    // Hanging galvanized tin drinking cup hooked onto the front trough rim
    ...cylinder(-0.24, -0.245, 0.145, 0.215, 0.036, 0.04, 10, corrugatedTin),
    ...cylinder(-0.24, -0.245, 0.205, 0.218, 0.031, 0.031, 8, darkInterior),
    ...line(
      [
        [-0.24, -0.21, 0.212],
        [-0.24, -0.24, 0.235],
        [-0.24, -0.285, 0.195],
        [-0.24, -0.275, 0.162],
      ],
      0.011,
      weatheredIronSheet,
    ),
  ];

  return clampBounds(out, 1, 1);
}

export const WILD_WEST_MODELS = {
  'cinderworks-small': kettle,
  'cinderworks-large': furnace,
  'cinderworks-wall': ironWall,
  'cinderworks-roof': sawtoothRoof,
  'cinderworks-saloon': saloon,
  'cinderworks-mine': minePortal,
  'cinderworks-saguaro': grove,
  'cinderworks-wagon': wagon,
  'cinderworks-water-tower': waterTower,
  'cinderworks-porch': porchWall,
  'cinderworks-sign': outpost,
  'cinderworks-hitch': hitch,
  'cinderworks-mesa': mesa,
  'cinderworks-trough': trough,
};
