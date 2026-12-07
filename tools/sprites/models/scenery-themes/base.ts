import {
  PHYSICAL_Z,
  beam,
  box,
  cylinder,
  mapMesh,
  material,
  polygon,
  quad,
  rotateY,
  translateMesh,
} from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import { botanicalBarkMaterial, botanicalFoliageMaterial, leafCluster } from '../botanical-trees';
import { turn } from './landmark-mesh';
import { flower, leaf } from './park-mesh';

type Rgb = readonly [number, number, number];

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/** Deterministic pseudo-random sequence so a model is the same on every generation. */
function sequence(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 24-bit weathered mossy granite rock shader (organic mineral grain & clefts, zero zebra stripes!). */
function graniteRockMaterial(
  seed: number,
  dark: Rgb,
  mid: Rgb,
  light: Rgb,
  mossTop = true,
): Material {
  return material(ramp('stone'), {
    finish: 'masonry',
    rgbShader: ([x, y, z], normal) => {
      const pz = z / PHYSICAL_Z;
      const warp = Math.sin(x * 7.5 + y * 6.2 + pz * 4.5) * 0.14;
      const shelf = Math.sin((pz + warp) * 10.5) * 0.5 + 0.5;
      const mottle =
        (hash2(Math.floor(x * 16 + pz * 12), Math.floor(y * 16 - pz * 10), seed + 5) - 0.5) * 0.36;
      const mica = (hash2(Math.floor(x * 58 + pz * 40), Math.floor(y * 58), seed) - 0.5) * 0.24;
      const crack = Math.sin(x * 19 - y * 15 + pz * 14);
      const t = Math.max(
        0,
        Math.min(1, 0.32 + shelf * 0.28 + mottle + mica + (crack > 0.88 ? -0.26 : 0)),
      );
      let rgb = t < 0.5 ? mixRgb(dark, mid, t * 2) : mixRgb(mid, light, (t - 0.5) * 2);
      if (mossTop && normal[2] > 0.42 && pz > 0.08) {
        const mNoise = hash2(Math.floor(x * 22), Math.floor(y * 22 + pz * 18), seed + 17);
        const mossAmt = Math.max(0, (normal[2] - 0.42) / 0.58) * (mNoise > 0.36 ? 0.62 : 0.22);
        rgb = mixRgb(rgb, [50, 82, 38], mossAmt);
      }
      return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
    },
  });
}

/** 24-bit veined carved marble / limestone material for classical statues, urns, fountains & obelisk. */
function carvedStoneMaterial(
  fallbackRamp: string,
  base: Rgb,
  vein: Rgb,
  seed: number,
  levelBias = 0,
): Material {
  return material(ramp(fallbackRamp), {
    finish: 'masonry',
    levelBias,
    rgbShader: ([x, y, z]) => {
      const wave = Math.sin(x * 16 + y * 13 + z * 18 + Math.sin(x * 7 - y * 8) * 1.4);
      const vAmt = wave > 0.78 ? (wave - 0.78) / 0.22 : 0;
      const grain = (hash2(Math.floor(x * 52), Math.floor(y * 52 + z * 42), seed) - 0.5) * 16;
      const rgb = mixRgb(base, vein, vAmt * 0.45);
      return [
        clampByte(rgb[0] + grain),
        clampByte(rgb[1] + grain),
        clampByte(rgb[2] + grain * 0.92),
      ];
    },
  });
}

/** 24-bit coursed fieldstone / heritage stonework shader for wishing well & plinths. */
function fieldstoneMaterial(seed: number, base: Rgb, mortar: Rgb): Material {
  return material(ramp('stone'), {
    finish: 'masonry',
    rgbShader: ([x, y, z], normal) => {
      const fine = (hash2(Math.floor(x * 48 + z * 26), Math.floor(y * 48), seed + 9) - 0.5) * 18;
      if (Math.abs(normal[2]) < 0.6) {
        const ang = Math.atan2(y, x);
        const row = Math.floor(z * 14);
        const rf = z * 14 - row;
        const col = Math.floor((ang + Math.PI) * 3.2 + (row & 1 ? 0.5 : 0));
        const cf = (ang + Math.PI) * 3.2 + (row & 1 ? 0.5 : 0) - col;
        if (rf < 0.16 || cf < 0.12) {
          return [
            clampByte(mortar[0] + fine * 0.5),
            clampByte(mortar[1] + fine * 0.5),
            clampByte(mortar[2] + fine * 0.5),
          ];
        }
        const tone = (hash2(col, row, seed) - 0.5) * 32;
        const moss = z < 0.14 && hash2(col, row, seed + 23) > 0.5 ? 0.45 : 0;
        let rgb: Rgb = [
          base[0] + tone + fine * 0.6,
          base[1] + tone * 0.95 + fine * 0.6,
          base[2] + tone * 0.85 + fine * 0.5,
        ];
        if (moss > 0) rgb = mixRgb(rgb, [52, 82, 40], moss);
        return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
      }
      const topTone = (hash2(Math.floor(x * 16), Math.floor(y * 16), seed + 3) - 0.5) * 20;
      return [
        clampByte(base[0] + topTone + fine),
        clampByte(base[1] + topTone + fine),
        clampByte(base[2] + topTone * 0.9 + fine * 0.9),
      ];
    },
  });
}

/** 24-bit weathered cedar / oak plank wood shader. */
function weatheredWoodMaterial(base: Rgb, dark: Rgb, seed: number): Material {
  return material(ramp('wood'), {
    finish: 'wood',
    rgbShader: ([x, y, z]) => {
      const grain = Math.sin((x + y) * 32 + Math.sin(z * 14) * 1.4) * 0.5 + 0.5;
      const noise = (hash2(Math.floor(x * 48 + z * 24), Math.floor(y * 48), seed) - 0.5) * 20;
      const rgb = mixRgb(dark, base, 0.35 + grain * 0.55);
      return [
        clampByte(rgb[0] + noise),
        clampByte(rgb[1] + noise * 0.85),
        clampByte(rgb[2] + noise * 0.7),
      ];
    },
  });
}

/** 24-bit cedar roof shingle shader (warm weathered terracotta-cedar overlapping shakes). */
function shingleRoofMaterial(seed: number): Material {
  return material(ramp('brick'), {
    finish: 'wood',
    rgbShader: ([, y, z]) => {
      const course = z * 26;
      const row = Math.floor(course);
      const cf = course - row;
      const col = Math.floor((y + 0.5) * 14 + (row & 1 ? 0.5 : 0));
      const tone = (hash2(col, row, seed) - 0.5) * 30;
      const lip = cf < 0.2 ? -28 : cf > 0.85 ? 10 : 0;
      return [
        clampByte(138 + tone + lip),
        clampByte(68 + tone * 0.75 + lip * 0.8),
        clampByte(48 + tone * 0.6 + lip * 0.65),
      ];
    },
  });
}

/** 24-bit patinated metal shader (bronze, aged brass, wrought iron). */
function metalMaterial(
  fallbackRamp: string,
  base: Rgb,
  patina: Rgb,
  seed: number,
  patStrength = 0.32,
): Material {
  return material(ramp(fallbackRamp), {
    finish: 'metal',
    rgbShader: ([x, y, z]) => {
      const m = Math.sin(x * 24 - y * 20 + z * 12) * 0.5 + 0.5;
      const speck = (hash2(Math.floor(x * 48), Math.floor(y * 48 + z * 36), seed) - 0.5) * 18;
      const rgb = mixRgb(base, patina, m * patStrength);
      return [
        clampByte(rgb[0] + speck),
        clampByte(rgb[1] + speck * 0.95),
        clampByte(rgb[2] + speck * 0.85),
      ];
    },
  });
}

/** 24-bit PR #340-harmonized sparkling fountain water shader. */
function fountainWaterMaterial(seed: number): Material {
  return material(ramp('blue'), {
    selfLitRgb: true,
    rgbShader: ([x, y, z], normal) => {
      const r = Math.hypot(x, y);
      const ringWave = Math.sin(r * 44 - z * 12) * 0.5 + 0.5;
      const glint = hash2(Math.floor(x * 64), Math.floor(y * 64 + z * 32), seed);
      const deep: Rgb = [40, 88, 98];
      const mid: Rgb = [62, 128, 136];
      const spark: Rgb = [144, 204, 210];
      let rgb = mixRgb(deep, mid, 0.3 + ringWave * 0.55);
      if (glint > 0.85 || (ringWave > 0.88 && glint > 0.5)) rgb = mixRgb(rgb, spark, 0.7);
      const sun = Math.max(0, normal[0] * -0.35 + normal[1] * 0.55 + normal[2] * 0.75);
      const k = 0.84 + sun * 0.24;
      return [clampByte(rgb[0] * k), clampByte(rgb[1] * k), clampByte(rgb[2] * k)];
    },
  });
}

/** 24-bit frothy sparkling fountain spray shader. */
function sprayFoamMaterial(seed: number): Material {
  return material(ramp('foam'), {
    selfLitRgb: true,
    rgbShader: ([x, y, z], normal) => {
      const sun = Math.max(0, normal[0] * -0.35 + normal[1] * 0.55 + normal[2] * 0.75);
      const speck = hash2(Math.floor(x * 56), Math.floor(y * 56 + z * 40), seed);
      const rgb = mixRgb(
        [148, 198, 210],
        [238, 248, 250],
        Math.min(1, 0.3 + sun * 0.5 + (speck - 0.5) * 0.25),
      );
      return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
    },
  });
}

/** 24-bit self-lit flower petal shader (matches sunflowerPatchMesh quality!). */
function petalMaterial(fallbackRamp: string, base: Rgb, seed: number): Material {
  return material(ramp(fallbackRamp), {
    selfLitRgb: true,
    rgbShader: ([x, y, z], normal) => {
      const sun = Math.max(0, normal[0] * -0.35 + normal[1] * 0.55 + normal[2] * 0.75);
      const n = (hash2(Math.floor(x * 58 + z * 30), Math.floor(y * 58), seed) - 0.5) * 20;
      const lit = 0.76 + sun * 0.36;
      return [
        clampByte((base[0] + n) * lit),
        clampByte((base[1] + n * 0.9) * lit),
        clampByte((base[2] + n * 0.85) * lit),
      ];
    },
  });
}

// Shared rich 24-bit base materials
const GRANITE = graniteRockMaterial(3001, [74, 76, 82], [116, 118, 120], [156, 154, 148], true);
const GRANITE_DARK = graniteRockMaterial(3002, [58, 60, 68], [92, 94, 98], [130, 128, 124], true);
const LIMESTONE = carvedStoneMaterial('stone', [184, 176, 160], [126, 122, 114], 3003);
const MARBLE = carvedStoneMaterial('white', [224, 220, 210], [164, 168, 174], 3004, 0.1);
const MARBLE_TRIM = carvedStoneMaterial('stone', [196, 192, 184], [142, 146, 154], 3005);
const FIELDSTONE = fieldstoneMaterial(3006, [138, 134, 124], [82, 82, 86]);
const SOIL = material(ramp('dirt'), {
  rgbShader: ([x, y]) => {
    const n = hash2(Math.floor(x * 46), Math.floor(y * 46), 3007) - 0.5;
    return [clampByte(68 + n * 22), clampByte(50 + n * 18), clampByte(35 + n * 14)];
  },
});
const CEDAR = weatheredWoodMaterial([128, 86, 52], [78, 48, 28], 3008);
const OAK_BARK = botanicalBarkMaterial('wood', [44, 30, 22], [78, 54, 36], [104, 74, 48], {
  seed: 3009,
});
const HEARTWOOD = material(ramp('timber'), {
  finish: 'wood',
  rgbShader: ([x, y]) => {
    const r = Math.hypot(x, y);
    const rings = Math.sin(r * 74) * 0.5 + 0.5;
    const grain = (hash2(Math.floor(x * 64), Math.floor(y * 64), 3010) - 0.5) * 18;
    const rgb = mixRgb([124, 88, 52], [186, 146, 94], 0.25 + rings * 0.65);
    return [
      clampByte(rgb[0] + grain),
      clampByte(rgb[1] + grain * 0.85),
      clampByte(rgb[2] + grain * 0.7),
    ];
  },
});
const SHINGLE_ROOF = shingleRoofMaterial(3011);
const WATER = fountainWaterMaterial(3012);
const FOAM = sprayFoamMaterial(3013);
const BRASS = metalMaterial('yellow', [194, 150, 56], [122, 134, 92], 3014, 0.28);
const BRONZE = metalMaterial('orange', [126, 86, 48], [76, 114, 92], 3015, 0.36);
const IRON = metalMaterial('steel', [54, 60, 70], [88, 96, 108], 3016, 0.3);
const STEEL = metalMaterial('steel', [148, 156, 166], [194, 200, 208], 3017, 0.35);

// PR #340-harmonized botanical foliage materials shared across base plants & rocks
const LEAF_DEEP = botanicalFoliageMaterial('green', [16, 28, 17], [32, 54, 30], [56, 86, 48], {
  seed: 3020,
  zMin: 0.02,
  zMax: 0.95,
  freq: 17.5,
  canopyR: 0.45,
  fringe: 0.38,
  shadeShift: -0.14,
});
const LEAF_MAIN = botanicalFoliageMaterial('green', [22, 37, 21], [50, 78, 43], [92, 132, 70], {
  seed: 3021,
  zMin: 0.02,
  zMax: 0.95,
  freq: 18.0,
  canopyR: 0.45,
  fringe: 0.42,
});
const SAGE_LEAF = botanicalFoliageMaterial('green', [28, 44, 32], [58, 84, 62], [96, 126, 94], {
  seed: 3022,
  zMin: 0.02,
  zMax: 0.32,
  freq: 18.5,
  canopyR: 0.42,
  fringe: 0.36,
});
const MOSS_MAT = botanicalFoliageMaterial('green', [18, 34, 18], [44, 72, 38], [80, 114, 58], {
  seed: 3023,
  zMin: 0.02,
  zMax: 0.42,
  freq: 18.0,
  canopyR: 0.38,
  fringe: 0.38,
});

const ROSE_RED = petalMaterial('red', [186, 52, 58], 3030);
const ROSE_PINK = petalMaterial('pink', [218, 126, 146], 3031);
const ROSE_IVORY = petalMaterial('white', [236, 228, 212], 3032);
const BLOOM_APRICOT = petalMaterial('orange', [222, 144, 62], 3033);
const BLOOM_GOLD = petalMaterial('yellow', [228, 184, 66], 3034);
const LAVENDER_DEEP = petalMaterial('purple', [106, 74, 154], 3035);
const LAVENDER_LIGHT = petalMaterial('purple', [156, 120, 206], 3036);
const MUSHROOM_CAP = petalMaterial('animal-ivory', [212, 186, 146], 3037);
const CATTAIL_HEAD = botanicalBarkMaterial('wood', [54, 32, 22], [92, 56, 36], [122, 78, 50], {
  seed: 3038,
});

/** Smooth tapered curved 3D tube (for water arcs, log, curved reeds, rose trellis, statue limbs!). */
function curvedTube(
  points: readonly Vec3[],
  radii: readonly number[],
  segments: number,
  mat: Material,
  capEnds = false,
): Mesh {
  const rings: Vec3[][] = [];
  for (let k = 0; k < points.length; k++) {
    const p = points[k]!;
    const prev = points[Math.max(0, k - 1)]!;
    const next = points[Math.min(points.length - 1, k + 1)]!;
    let tx = next[0] - prev[0];
    let ty = next[1] - prev[1];
    let tz = next[2] - prev[2];
    const tLen = Math.hypot(tx, ty, tz) || 1;
    tx /= tLen;
    ty /= tLen;
    tz /= tLen;
    const ref: Vec3 = Math.abs(tz) > 0.9 ? [1, 0, 0] : [0, 0, 1];
    let ux = ty * ref[2] - tz * ref[1];
    let uy = tz * ref[0] - tx * ref[2];
    let uz = tx * ref[1] - ty * ref[0];
    const uLen = Math.hypot(ux, uy, uz) || 1;
    ux /= uLen;
    uy /= uLen;
    uz /= uLen;
    const vx = ty * uz - tz * uy;
    const vy = tz * ux - tx * uz;
    const vz = tx * uy - ty * ux;
    const r = radii[k]!;
    rings.push(
      Array.from({ length: segments }, (_, i) => {
        const a = (i / segments) * Math.PI * 2;
        const ca = Math.cos(a) * r;
        const sa = Math.sin(a) * r;
        return [p[0] + ux * ca + vx * sa, p[1] + uy * ca + vy * sa, p[2] + uz * ca + vz * sa];
      }),
    );
  }
  const out: Mesh = [];
  for (let k = 0; k + 1 < rings.length; k++) {
    const a = rings[k]!;
    const b = rings[k + 1]!;
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments;
      out.push(...quad([a[i]!, a[j]!, b[j]!, b[i]!], mat));
    }
  }
  if (capEnds && rings.length > 0) {
    out.push(...polygon(rings[0]!, mat), ...polygon(rings[rings.length - 1]!, mat));
  }
  return out;
}

/** Richly stratified-yet-smooth weathered granite boulder (replaces old 7-seg low-poly rock!). */
function sculptedRock(
  cx: number,
  cy: number,
  radiusX: number,
  radiusY: number,
  height: number,
  seed: number,
  mat: Material = GRANITE,
  segments = 11,
): Mesh {
  const next = sequence(seed);
  const levels: ReadonlyArray<readonly [z: number, scale: number]> = [
    [0.0, 0.96],
    [0.24, 1.04],
    [0.52, 0.92],
    [0.78, 0.64],
    [0.94, 0.32],
  ];
  const phaseJit = Array.from({ length: segments }, () => 0.85 + next() * 0.28);
  const rings = levels.map(([z, scale], level) =>
    Array.from({ length: segments }, (_, i): Vec3 => {
      const angle = ((i + level * 0.18) / segments) * Math.PI * 2;
      const ridge = phaseJit[i]! * (0.92 + next() * 0.16);
      return [
        cx + Math.cos(angle) * radiusX * scale * ridge,
        cy + Math.sin(angle) * radiusY * scale * ridge,
        height * z * (level === 0 ? 1 : 0.94 + next() * 0.12),
      ];
    }),
  );
  const apex: Vec3 = [
    cx + (next() - 0.5) * radiusX * 0.16,
    cy + (next() - 0.5) * radiusY * 0.16,
    height,
  ];
  const out: Mesh = [...polygon(rings[0]!, mat)];
  for (let level = 0; level + 1 < rings.length; level++) {
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments;
      out.push(
        ...quad(
          [rings[level]![i]!, rings[level]![j]!, rings[level + 1]![j]!, rings[level + 1]![i]!],
          mat,
        ),
      );
    }
  }
  const top = rings[rings.length - 1]!;
  for (let i = 0; i < segments; i++) {
    out.push({ v: [top[i]!, top[(i + 1) % segments]!, apex], material: mat });
  }
  return out;
}

/** Uncapped lathe turn so fountain basins & well shafts stay open to show water inside! */
function openTurn(
  x: number,
  y: number,
  profile: readonly (readonly [z: number, radius: number, paint: Material])[],
  segments = 14,
): Mesh {
  return profile.slice(1).flatMap(([high, radius, mat], index) => {
    const [low, previousRadius] = profile[index]!;
    return cylinder(x, y, low, high, previousRadius, radius, segments, mat, { capTop: false });
  });
}

/** Flat annular coping ring around an open circular basin or well rim. */
function rimAnnulus(
  cx: number,
  cy: number,
  z: number,
  rInner: number,
  rOuter: number,
  segments: number,
  mat: Material,
): Mesh {
  const pt = (r: number, i: number): Vec3 => {
    const a = (i / segments) * Math.PI * 2;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r, z];
  };
  return Array.from({ length: segments }, (_, i) =>
    quad([pt(rInner, i), pt(rInner, i + 1), pt(rOuter, i + 1), pt(rOuter, i)], mat),
  ).flat();
}

/** Thin tapered stalk leaning from `base` to `tip`. */
function stalk(base: Vec3, tip: Vec3, width: number, mat: Material): Mesh {
  return beam(base, tip, width, mat);
}

/** Cupped multi-petal botanical blossom rosette (no Minecraft cubes!). */
function blossomRosette(
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  petalMat: Material,
  eyeMat: Material,
): Mesh {
  return flower(cx, cy, cz, radius, petalMat, eyeMat);
}

export function sunflowerPatchMesh(): Mesh {
  // Lush organic multi-stemmed sunflower garden patch with weathered cedar border,
  // rich dark-loam earth, dense smooth-shaded leafy undergrowth, gracefully arched radiating stems,
  // broad drooping heart-shaped leaves, and full double-ring 3D golden-ochre flower heads facing the viewer!
  const soilMat = SOIL;
  const borderWood = CEDAR;
  const borderCap = weatheredWoodMaterial([154, 112, 68], [98, 66, 38], 3101);
  const stalkMat = botanicalFoliageMaterial('green', [22, 42, 20], [46, 78, 36], [82, 120, 52], {
    seed: 1101,
    zMin: 0.04,
    zMax: 0.85,
    freq: 14,
    canopyR: 0.38,
    fringe: 0,
  });
  const foliageDeep = botanicalFoliageMaterial('green', [18, 34, 18], [38, 66, 32], [68, 102, 46], {
    seed: 1102,
    zMin: 0.04,
    zMax: 0.55,
    freq: 15.0,
    canopyR: 0.38,
    fringe: 0.34,
  });
  const foliageSun = botanicalFoliageMaterial('grass', [28, 52, 24], [58, 92, 42], [102, 140, 62], {
    seed: 1103,
    zMin: 0.06,
    zMax: 0.65,
    freq: 15.0,
    canopyR: 0.38,
    fringe: 0.38,
  });
  const petalOuter = petalMaterial('yellow', [234, 176, 38], 1104);
  const petalInner = petalMaterial('orange', [214, 136, 28], 1105);
  const seedDisc = material(ramp('wood'), {
    selfLitRgb: true,
    rgbShader: ([x, y, z]) => {
      const stipple = Math.sin(x * 115) * Math.cos(y * 115 + z * 75) * 18;
      return [
        clampByte(78 + stipple),
        clampByte(46 + stipple * 0.7),
        clampByte(24 + stipple * 0.5),
      ];
    },
  });

  const out: Mesh = [
    ...box([-0.36, -0.35, 0], [0.36, 0.35, 0.045], soilMat),
    ...box([-0.385, -0.375, 0], [0.385, -0.33, 0.068], borderWood),
    ...box([-0.385, 0.33, 0], [0.385, 0.375, 0.068], borderWood),
    ...box([-0.385, -0.34, 0], [-0.34, 0.34, 0.068], borderWood),
    ...box([0.34, -0.34, 0], [0.385, 0.34, 0.068], borderWood),
    ...[
      [-0.365, -0.355],
      [0.365, -0.355],
      [0.365, 0.355],
      [-0.365, 0.355],
    ].flatMap(([cx, cy]) =>
      box([cx - 0.026, cy - 0.026, 0], [cx + 0.026, cy + 0.026, 0.085], borderCap),
    ),
  ];

  const underMounds: readonly [number, number, number, number][] = [
    [-0.22, -0.18, 0.12, 0.16],
    [0.02, -0.22, 0.13, 0.17],
    [0.22, -0.14, 0.12, 0.16],
    [-0.24, 0.06, 0.14, 0.16],
    [0.0, 0.02, 0.17, 0.2],
    [0.22, 0.12, 0.13, 0.17],
    [-0.14, 0.22, 0.12, 0.15],
    [0.14, 0.23, 0.12, 0.15],
  ];
  underMounds.forEach(([mx, my, mz, r], i) => {
    out.push(
      ...leafCluster(
        [mx, my, mz],
        [r, r * 0.94, 0.11],
        i % 2 === 0 ? foliageSun : foliageDeep,
        foliageDeep,
        1120 + i,
        8,
      ),
    );
  });

  const sunflowerHead = (
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    faceDir: Vec3,
    yaw: number,
  ): Mesh => {
    const fLen = Math.hypot(faceDir[0], faceDir[1], faceDir[2]);
    const fx = faceDir[0] / fLen;
    const fy = faceDir[1] / fLen;
    const fz = faceDir[2] / fLen;
    const upRef: Vec3 = Math.abs(fz) > 0.92 ? [1, 0, 0] : [0, 0, 1];
    const ux0 = upRef[1] * fz - upRef[2] * fy;
    const uy0 = upRef[2] * fx - upRef[0] * fz;
    const uz0 = upRef[0] * fy - upRef[1] * fx;
    const uLen = Math.hypot(ux0, uy0, uz0);
    const ux = ux0 / uLen;
    const uy = uy0 / uLen;
    const uz = uz0 / uLen;
    const vx = fy * uz - fz * uy;
    const vy = fz * ux - fx * uz;
    const vz = fx * uy - fy * ux;

    const pt = (r: number, ang: number, lift: number): Vec3 => {
      const ca = Math.cos(ang) * r;
      const sa = Math.sin(ang) * r;
      return [
        cx + ux * ca + vx * sa + fx * lift,
        cy + uy * ca + vy * sa + fy * lift,
        cz + uz * ca + vz * sa + fz * lift,
      ];
    };

    const head: Mesh = [];
    const calyxPts: Vec3[] = Array.from({ length: 8 }, (_, i) =>
      pt(radius * 0.56, yaw + (i / 8) * Math.PI * 2, -0.022),
    );
    const calyxBack = pt(0, 0, -0.044);
    for (let i = 0; i < 8; i++) {
      head.push({ v: [calyxPts[(i + 1) % 8]!, calyxPts[i]!, calyxBack], material: foliageDeep });
    }

    const petals = 12;
    const center = pt(0, 0, 0.004);
    for (let i = 0; i < petals; i++) {
      const a = yaw + (i / petals) * Math.PI * 2;
      const spread = (Math.PI * 2) / petals;
      const outer = i % 2 === 0;
      const rTip = radius * (outer ? 1.12 : 0.98);
      const rMid = radius * 0.56;
      const liftTip = outer ? -0.008 : 0.014;
      const liftMid = outer ? 0.006 : 0.018;
      const mat = outer ? petalOuter : petalInner;
      head.push(
        ...polygon(
          [
            center,
            pt(rMid, a - spread * 0.52, liftMid),
            pt(rTip, a, liftTip),
            pt(rMid, a + spread * 0.52, liftMid),
          ],
          mat,
        ),
      );
    }

    const seedSegs = 10;
    const seedBase = Array.from({ length: seedSegs }, (_, i) =>
      pt(radius * 0.46, yaw + (i / seedSegs) * Math.PI * 2, 0.016),
    );
    const seedCrown = pt(0, 0, 0.042);
    for (let i = 0; i < seedSegs; i++) {
      head.push({
        v: [seedBase[i]!, seedBase[(i + 1) % seedSegs]!, seedCrown],
        material: seedDisc,
      });
    }
    return head;
  };

  const stems: readonly [number, number, number, number, number, number, Vec3][] = [
    [-0.14, -0.14, -0.1, -0.04, 0.78, 0.125, [0.42, 0.45, 0.78]],
    [0.02, -0.18, 0.08, -0.04, 0.86, 0.132, [0.35, 0.52, 0.78]],
    [0.16, -0.1, 0.12, 0.04, 0.72, 0.12, [0.55, 0.36, 0.75]],
    [-0.18, 0.02, -0.1, 0.09, 0.62, 0.114, [0.3, 0.58, 0.76]],
    [-0.02, -0.02, 0.03, 0.04, 0.9, 0.138, [0.45, 0.45, 0.77]],
    [0.12, 0.08, 0.12, 0.1, 0.66, 0.118, [0.52, 0.46, 0.72]],
    [-0.1, 0.16, -0.08, 0.12, 0.52, 0.108, [0.38, 0.54, 0.75]],
    [0.06, 0.18, 0.08, 0.11, 0.56, 0.112, [0.48, 0.48, 0.73]],
    [0.2, 0.18, 0.08, 0.08, 0.44, 0.102, [0.54, 0.44, 0.72]],
  ];

  stems.forEach(([bx, by, lx, ly, topZ, headR, faceDir], idx) => {
    const mid: Vec3 = [bx + lx * 0.38, by + ly * 0.38, topZ * 0.55];
    const top: Vec3 = [bx + lx, by + ly, topZ];
    out.push(...stalk([bx, by, 0.045], mid, 0.026, stalkMat), ...stalk(mid, top, 0.021, stalkMat));
    for (let l = 0; l < 2; l++) {
      const lz = topZ * (0.34 + l * 0.28);
      const sx = bx + lx * (0.28 + l * 0.32);
      const sy = by + ly * (0.28 + l * 0.32);
      const ang = idx * 1.9 + l * Math.PI + 0.5;
      const reach = 0.135 + (idx % 2) * 0.022;
      const ax = Math.cos(ang);
      const ay = Math.sin(ang);
      out.push(
        ...leaf(
          [sx, sy, lz],
          [sx + ax * reach * 0.55, sy + ay * reach * 0.55, lz + 0.048],
          [sx + ax * reach, sy + ay * reach, lz - 0.015],
          0.056,
          foliageSun,
          foliageDeep,
        ),
      );
    }
    out.push(...sunflowerHead(top[0], top[1], top[2], headR, faceDir, idx * 0.65));
  });

  return out;
}

/** Lush Provencal lavender rows: cedar-edged loam bed, silvery-sage botanical cushions & graceful tapered violet spikes. */
export function lavenderRowsMesh(): Mesh {
  const out: Mesh = [
    ...box([-0.39, -0.39, 0], [0.39, 0.39, 0.036], SOIL),
    ...box([-0.415, -0.415, 0], [0.415, -0.375, 0.055], CEDAR),
    ...box([-0.415, 0.375, 0], [0.415, 0.415, 0.055], CEDAR),
    ...box([-0.415, -0.38, 0], [-0.375, 0.38, 0.055], CEDAR),
    ...box([0.375, -0.38, 0], [0.415, 0.38, 0.055], CEDAR),
  ];
  const next = sequence(3201);
  let idx = 0;
  for (const x of [-0.24, 0, 0.24]) {
    for (let k = 0; k < 4; k++) {
      const y = -0.27 + k * 0.18;
      // Soft rounded silvery-sage foliage cushion
      out.push(
        ...leafCluster([x, y, 0.11], [0.095, 0.1, 0.075], SAGE_LEAF, LEAF_DEEP, 3210 + idx++, 6),
      );
      // 4 gracefully fanning tapered purple-violet lavender flower plumes per mound
      for (let s = 0; s < 4; s++) {
        const a = (s / 4) * Math.PI * 2 + next() * 0.6;
        const sx = x + Math.cos(a) * 0.042;
        const sy = y + Math.sin(a) * 0.042;
        const leanX = Math.cos(a) * 0.035;
        const leanY = Math.sin(a) * 0.035;
        const topZ = 0.28 + next() * 0.08;
        const mat = s % 2 === 0 ? LAVENDER_LIGHT : LAVENDER_DEEP;
        out.push(
          ...curvedTube(
            [
              [sx, sy, 0.12],
              [sx + leanX * 0.6, sy + leanY * 0.6, topZ * 0.72],
              [sx + leanX, sy + leanY, topZ],
            ],
            [0.011, 0.022, 0.005],
            5,
            mat,
          ),
        );
      }
    }
  }
  return out;
}

/** Romantic climbing rose trellis arch: wrought-iron & cedar lattice wrapped in botanical vines & sculpted roses. */
export function roseArchMesh(): Mesh {
  const roses = [ROSE_RED, ROSE_PINK, ROSE_IVORY] as const;
  const centre: Vec3 = [0, 0, 0.72];
  const radius = 0.34;
  const out: Mesh = [];

  // Stone post plinths & twin framed cedar/iron trellis side uprights (leaving wide passThrough corridor!)
  for (const side of [-1, 1]) {
    const sy = side * 0.335;
    out.push(
      ...box([-0.065, sy - 0.055, 0], [0.065, sy + 0.055, 0.08], LIMESTONE),
      ...cylinder(-0.035, sy, 0.08, 0.74, 0.024, 0.022, 6, CEDAR),
      ...cylinder(0.035, sy, 0.08, 0.74, 0.024, 0.022, 6, CEDAR),
    );
    // Horizontal wrought-iron trellis rungs between paired uprights
    for (const rz of [0.22, 0.38, 0.54, 0.68]) {
      out.push(...beam([-0.038, sy, rz], [0.038, sy, rz], 0.014, IRON));
    }
  }

  // Smooth double-rail curved wooden & iron arch overhead
  const arcPts = (dx: number): Vec3[] =>
    Array.from({ length: 11 }, (_, i) => {
      const a = (i / 10) * Math.PI;
      return [dx, -Math.cos(a) * radius, centre[2] + Math.sin(a) * radius];
    });
  const leftArc = arcPts(-0.035);
  const rightArc = arcPts(0.035);
  out.push(
    ...curvedTube(leftArc, Array(11).fill(0.024), 6, CEDAR),
    ...curvedTube(rightArc, Array(11).fill(0.024), 6, CEDAR),
  );
  for (let i = 1; i < 10; i++) {
    out.push(...beam(leftArc[i]!, rightArc[i]!, 0.014, IRON));
  }

  // Lush climbing rose foliage clusters & multi-petal sculpted roses draping up both posts and over the crown
  const next = sequence(3301);
  const vineSpots: readonly [number, number, number][] = [
    [-0.03, -0.34, 0.24],
    [0.03, -0.33, 0.44],
    [-0.02, -0.34, 0.64],
    [0.02, -0.29, 0.84],
    [-0.03, -0.2, 0.98],
    [0.02, -0.08, 1.05],
    [-0.02, 0.07, 1.05],
    [0.03, 0.2, 0.98],
    [-0.02, 0.29, 0.84],
    [0.02, 0.34, 0.64],
    [-0.03, 0.33, 0.44],
    [0.03, 0.34, 0.24],
  ];
  vineSpots.forEach(([vx, vy, vz], i) => {
    const rMat = roses[i % 3]!;
    const rMat2 = roses[(i + 1) % 3]!;
    out.push(
      ...leafCluster(
        [vx, vy, vz],
        [0.074, 0.08, 0.07],
        i % 2 === 0 ? LEAF_MAIN : LEAF_DEEP,
        LEAF_DEEP,
        3310 + i,
        6,
      ),
      ...leafCluster(
        [vx + (next() - 0.5) * 0.05, vy + (next() - 0.5) * 0.05, vz + 0.044],
        [0.046, 0.046, 0.042],
        rMat,
        rMat,
        3340 + i,
        6,
      ),
      ...leafCluster(
        [vx + (i % 2 === 0 ? 0.048 : -0.048), vy + (next() - 0.5) * 0.03, vz + 0.012],
        [0.038, 0.038, 0.036],
        rMat2,
        rMat2,
        3370 + i,
        5,
      ),
    );
  });

  return out;
}

/** Classical carved veined-stone garden urn overflowing with cascading ivy & sculpted botanical blooms. */
export function flowerUrnMesh(): Mesh {
  const blooms = [ROSE_PINK, BLOOM_GOLD, BLOOM_APRICOT, ROSE_IVORY, ROSE_RED] as const;
  const out: Mesh = [
    // 14-segment turned classical fluted marble pedestal & bowl
    ...turn(
      0,
      0,
      [
        [0.0, 0.195, LIMESTONE],
        [0.045, 0.175, MARBLE_TRIM],
        [0.08, 0.115, MARBLE],
        [0.14, 0.088, MARBLE],
        [0.19, 0.11, MARBLE_TRIM],
        [0.24, 0.185, MARBLE],
        [0.31, 0.205, MARBLE],
        [0.35, 0.23, MARBLE_TRIM],
        [0.365, 0.19, MARBLE],
      ],
      14,
    ),
    ...cylinder(0, 0, 0.35, 0.37, 0.175, 0.175, 12, SOIL, { capTop: true }),
    // Lush overflowing leafy base cushion
    ...leafCluster([0, 0, 0.42], [0.19, 0.19, 0.1], LEAF_MAIN, LEAF_DEEP, 3401, 7),
    ...leafCluster([-0.08, 0.08, 0.44], [0.12, 0.12, 0.08], LEAF_MAIN, LEAF_DEEP, 3402, 6),
    ...leafCluster([0.09, -0.07, 0.44], [0.12, 0.12, 0.08], LEAF_DEEP, LEAF_DEEP, 3403, 6),
  ];
  // Sculpted cascading trailing ivy sprays over the carved marble rim
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.35;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    out.push(
      ...leaf(
        [ca * 0.17, sa * 0.17, 0.39],
        [ca * 0.24, sa * 0.24, 0.34],
        [ca * 0.23, sa * 0.23, 0.24],
        0.046,
        LEAF_MAIN,
        LEAF_DEEP,
      ),
    );
  }
  // Layered sculpted multi-petal bouquet crowning the urn
  const next = sequence(3410);
  for (let i = 0; i < 9; i++) {
    const angle = (i / 9) * Math.PI * 2;
    const reach = i % 3 === 0 ? 0.04 : 0.125;
    const x = Math.cos(angle) * reach;
    const y = Math.sin(angle) * reach;
    const z = 0.47 + (i % 3 === 0 ? 0.085 : 0.02) + next() * 0.025;
    out.push(...blossomRosette(x, y, z, 0.056, blooms[i % blooms.length]!, BLOOM_GOLD));
  }
  return out;
}

/** Crafted cedar timber planter trough with wrought-iron straps, overflowing botanical foliage & tulips/daisies. */
export function planterBoxMesh(): Mesh {
  const blooms = [ROSE_RED, ROSE_IVORY, BLOOM_APRICOT, ROSE_PINK, BLOOM_GOLD] as const;
  const out: Mesh = [
    ...box([-0.13, -0.29, 0.02], [0.13, 0.29, 0.2], CEDAR),
    // Molded top lip trim + mortised corner posts + dark wrought-iron corner bands
    ...box(
      [-0.14, -0.305, 0.195],
      [0.14, 0.305, 0.22],
      weatheredWoodMaterial([156, 114, 70], [96, 64, 38], 3450),
    ),
    ...box([-0.135, -0.295, 0.07], [0.135, 0.295, 0.095], IRON),
    ...box([-0.135, -0.295, 0.14], [0.135, 0.295, 0.16], IRON),
    ...box([-0.135, -0.295, 0], [-0.1, -0.26, 0.225], OAK_BARK),
    ...box([0.1, -0.295, 0], [0.135, -0.26, 0.225], OAK_BARK),
    ...box([-0.135, 0.26, 0], [-0.1, 0.295, 0.225], OAK_BARK),
    ...box([0.1, 0.26, 0], [0.135, 0.295, 0.225], OAK_BARK),
    ...box([-0.115, -0.275, 0.2], [0.115, 0.275, 0.225], SOIL),
  ];
  // Dense overflowing foliage mounds + sculpted floral stems along the trough
  for (let i = 0; i < 5; i++) {
    const y = -0.2 + i * 0.1;
    out.push(
      ...leafCluster(
        [0, y, 0.27],
        [0.11, 0.088, 0.075],
        i % 2 === 0 ? LEAF_MAIN : LEAF_DEEP,
        LEAF_DEEP,
        3460 + i,
        6,
      ),
    );
  }
  for (let i = 0; i < 6; i++) {
    const y = -0.22 + i * 0.088;
    for (const x of [-0.048, 0.048]) {
      const top = 0.36 + ((i + (x > 0 ? 1 : 0)) % 3) * 0.045;
      out.push(
        ...stalk([x, y, 0.22], [x * 1.12, y, top], 0.014, LEAF_DEEP),
        ...blossomRosette(
          x * 1.12,
          y,
          top + 0.015,
          0.046,
          blooms[(i + (x > 0 ? 2 : 0)) % blooms.length]!,
          BLOOM_GOLD,
        ),
      );
    }
  }
  return out;
}

/** Monumental weathered mossy granite boulder with flanking cobbles & woodland moss/fern tuft. */
export function boulderMesh(): Mesh {
  return [
    ...sculptedRock(0, 0, 0.27, 0.23, 0.5, 3501, GRANITE, 12),
    ...sculptedRock(0.17, -0.1, 0.09, 0.08, 0.12, 3502, GRANITE_DARK, 9),
    ...sculptedRock(-0.15, 0.13, 0.075, 0.065, 0.08, 3503, GRANITE_DARK, 8),
    // Soft organic mossy cushions tucked into the granite crevice & sunlit upper shoulder
    ...leafCluster([-0.12, -0.1, 0.12], [0.095, 0.08, 0.065], MOSS_MAT, LEAF_DEEP, 3504, 6),
    ...leafCluster([-0.06, 0.08, 0.39], [0.105, 0.09, 0.055], MOSS_MAT, LEAF_DEEP, 3505, 6),
    ...leaf(
      [-0.13, -0.11, 0.06],
      [-0.19, -0.15, 0.15],
      [-0.23, -0.18, 0.08],
      0.04,
      LEAF_MAIN,
      LEAF_DEEP,
    ),
  ];
}

/** Natural mossy granite rock cluster: stratified multi-sized boulders + botanical moss & woodland fern (ZERO green Lego brick!). */
export function rockClusterMesh(): Mesh {
  return [
    ...sculptedRock(-0.15, -0.07, 0.21, 0.18, 0.3, 3521, GRANITE, 11),
    ...sculptedRock(0.14, 0.1, 0.17, 0.15, 0.22, 3522, GRANITE_DARK, 10),
    ...sculptedRock(0.06, -0.24, 0.11, 0.095, 0.13, 3523, GRANITE, 9),
    ...sculptedRock(-0.22, 0.22, 0.085, 0.075, 0.09, 3524, GRANITE_DARK, 8),
    // Organic mossy pillows & delicate fern blades nestled between the boulders
    ...leafCluster([-0.14, -0.05, 0.27], [0.11, 0.09, 0.055], MOSS_MAT, LEAF_DEEP, 3525, 7),
    ...leafCluster([0.02, 0.02, 0.1], [0.1, 0.09, 0.06], MOSS_MAT, LEAF_DEEP, 3526, 6),
    ...leaf(
      [0.02, 0.02, 0.08],
      [-0.04, 0.14, 0.19],
      [-0.1, 0.22, 0.12],
      0.048,
      LEAF_MAIN,
      LEAF_DEEP,
    ),
    ...leaf(
      [0.02, 0.02, 0.08],
      [0.14, -0.06, 0.18],
      [0.22, -0.12, 0.1],
      0.045,
      LEAF_MAIN,
      LEAF_DEEP,
    ),
  ];
}

/** Mossy fallen forest log: furrowed botanical bark, concentric growth-ring ends, moss blanket, shelf mushrooms & branch stub. */
export function fallenLogMesh(): Mesh {
  const lengthways = (mesh: Mesh): Mesh =>
    translateMesh(rotateY(mesh, Math.PI / 2, 0, 0), 0, 0, 0.105);
  const barrel = cylinder(0, 0, -0.37, 0.37, 0.115, 0.098, 12, OAK_BARK);
  const end = (z: number, z2: number, r: number): Mesh =>
    lengthways(cylinder(0, 0, z, z2, r, r, 12, HEARTWOOD, { capTop: true, capBottom: true }));
  const out: Mesh = [
    ...lengthways(barrel),
    ...end(-0.375, -0.36, 0.106),
    ...end(0.36, 0.375, 0.09),
    // Broken crooked bark branch stub
    ...curvedTube(
      [
        [0.12, 0.01, 0.18],
        [0.17, 0.1, 0.26],
        [0.21, 0.17, 0.31],
      ],
      [0.034, 0.025, 0.014],
      6,
      OAK_BARK,
      true,
    ),
    // Velvety organic botanical moss blanket draping across the top of the log (ZERO green Lego block!)
    ...leafCluster([-0.14, 0.0, 0.2], [0.16, 0.11, 0.055], MOSS_MAT, LEAF_DEEP, 3540, 7),
    ...leafCluster([0.04, -0.02, 0.19], [0.11, 0.095, 0.05], MOSS_MAT, LEAF_DEEP, 3541, 6),
    // Woodland sprout leaves near branch stub
    ...leaf([0.16, 0.1, 0.25], [0.23, 0.18, 0.3], [0.29, 0.23, 0.26], 0.042, LEAF_MAIN, LEAF_DEEP),
    ...leaf(
      [0.15, 0.09, 0.25],
      [0.11, 0.19, 0.29],
      [0.08, 0.26, 0.24],
      0.038,
      LEAF_MAIN,
      LEAF_DEEP,
    ),
  ];
  // Clustered cream-amber shelf/bracket mushrooms sprouting on the shaded flank
  const shelves: readonly [number, number, number, number][] = [
    [-0.18, 0.115, 0.11, 0.052],
    [-0.12, 0.12, 0.14, 0.044],
    [-0.22, 0.11, 0.08, 0.038],
  ];
  for (const [mx, my, mz, mr] of shelves) {
    out.push(...cylinder(mx, my, mz, mz + 0.022, mr * 0.7, mr, 8, MUSHROOM_CAP, { capTop: true }));
  }
  return out;
}

/** Sawn woodland tree stump: flared furrowed oak bark, 6 curved anchor roots, concentric growth rings, moss & tiny fungi. */
export function treeStumpMesh(): Mesh {
  const out: Mesh = [
    ...cylinder(0, 0, 0, 0.025, 0.24, 0.2, 10, SOIL, { capBottom: true }),
    ...turn(
      0,
      0,
      [
        [0.01, 0.215, OAK_BARK],
        [0.08, 0.175, OAK_BARK],
        [0.16, 0.155, OAK_BARK],
        [0.23, 0.148, OAK_BARK],
      ],
      12,
    ),
    ...cylinder(0, 0, 0.228, 0.242, 0.142, 0.142, 12, HEARTWOOD, { capTop: true }),
    // Soft moss pillow & bracket fungus tucked against one root flare
    ...leafCluster([-0.14, 0.12, 0.06], [0.08, 0.07, 0.045], MOSS_MAT, LEAF_DEEP, 3560, 6),
    ...cylinder(0.14, 0.08, 0.08, 0.1, 0.032, 0.046, 8, MUSHROOM_CAP, { capTop: true }),
    ...cylinder(0.12, 0.11, 0.055, 0.072, 0.024, 0.036, 7, MUSHROOM_CAP, { capTop: true }),
  ];
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2 + 0.35;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    out.push(
      ...curvedTube(
        [
          [ca * 0.12, sa * 0.12, 0.12],
          [ca * 0.2, sa * 0.2, 0.055],
          [ca * 0.26, sa * 0.26, 0.018],
        ],
        [0.044, 0.036, 0.018],
        6,
        OAK_BARK,
      ),
    );
  }
  return out;
}

/** Graceful marshland reed clump: mossy tussock base, arching tapered reed blades & velvety cylindrical cattail heads. */
export function reedClumpMesh(): Mesh {
  const next = sequence(3601);
  const out: Mesh = [
    // Organic rounded damp marsh earth & moss tussock (ZERO flat square tan coaster!)
    ...cylinder(0, 0, 0, 0.03, 0.27, 0.22, 10, SOIL, { capBottom: true }),
    ...leafCluster([0, 0, 0.07], [0.24, 0.22, 0.08], MOSS_MAT, LEAF_DEEP, 3602, 7),
  ];
  // 20 gracefully curving arching marsh reed blades
  for (let i = 0; i < 20; i++) {
    const angle = (i / 20) * Math.PI * 2 + (next() - 0.5) * 0.25;
    const reach = 0.04 + next() * 0.17;
    const bx = Math.cos(angle) * reach;
    const by = Math.sin(angle) * reach;
    const topZ = 0.56 + next() * 0.34;
    const sway = 0.12 + next() * 0.12;
    const mx = bx + Math.cos(angle) * sway * 0.45;
    const my = by + Math.sin(angle) * sway * 0.45;
    const tx = bx + Math.cos(angle) * sway;
    const ty = by + Math.sin(angle) * sway;
    const bladeMat = i % 3 === 0 ? LEAF_MAIN : LEAF_DEEP;
    out.push(
      ...leaf([bx, by, 0.03], [mx, my, topZ * 0.62], [tx, ty, topZ], 0.028, bladeMat, LEAF_DEEP),
    );
    // 6 velvety tapered cylindrical cattail seed heads crowning the tallest stalks
    if (i % 3 === 0 && i < 18) {
      const cx = bx + Math.cos(angle) * sway * 0.72;
      const cy = by + Math.sin(angle) * sway * 0.72;
      const headBot = topZ - 0.18;
      const headTop = topZ - 0.04;
      out.push(
        ...curvedTube(
          [
            [bx, by, 0.04],
            [cx, cy, headBot],
          ],
          [0.011, 0.008],
          5,
          LEAF_DEEP,
        ),
        ...turn(
          cx,
          cy,
          [
            [headBot, 0.009, CATTAIL_HEAD],
            [headBot + 0.02, 0.023, CATTAIL_HEAD],
            [headTop - 0.02, 0.022, CATTAIL_HEAD],
            [headTop, 0.006, CATTAIL_HEAD],
            [headTop + 0.045, 0.003, LEAF_MAIN],
          ],
          7,
        ),
      );
    }
  }
  return out;
}

/** Classical two-tier veined-marble fountain with OPEN fluted basins, rippled turquoise water & smooth parabolic arcs. */
export function tieredFountainMesh(): Mesh {
  const out: Mesh = [
    // 14-segment sculpted carved marble OPEN lower basin & molded coping rim
    ...openTurn(
      0,
      0,
      [
        [0.0, 0.42, LIMESTONE],
        [0.04, 0.39, MARBLE_TRIM],
        [0.14, 0.38, MARBLE],
        [0.175, 0.42, MARBLE],
        [0.19, 0.41, MARBLE_TRIM],
      ],
      14,
    ),
    ...rimAnnulus(0, 0, 0.19, 0.355, 0.41, 14, MARBLE),
    ...cylinder(0, 0, 0.15, 0.19, 0.355, 0.355, 14, MARBLE_TRIM, { capTop: false }),
    ...cylinder(0, 0, 0.14, 0.168, 0.36, 0.36, 14, WATER, { capTop: true }),
    // Fluted classical marble pedestal & OPEN upper carved bowl
    ...openTurn(
      0,
      0,
      [
        [0.15, 0.11, MARBLE_TRIM],
        [0.28, 0.07, MARBLE],
        [0.44, 0.065, MARBLE],
        [0.51, 0.15, MARBLE_TRIM],
        [0.57, 0.275, MARBLE],
        [0.61, 0.285, MARBLE],
      ],
      14,
    ),
    ...rimAnnulus(0, 0, 0.61, 0.225, 0.285, 14, MARBLE),
    ...cylinder(0, 0, 0.58, 0.602, 0.23, 0.23, 14, WATER, { capTop: true }),
    // Bronze finial nozzle & sparkling upper spray plume
    ...turn(
      0,
      0,
      [
        [0.6, 0.05, BRONZE],
        [0.72, 0.032, BRONZE],
        [0.78, 0.045, BRASS],
        [0.82, 0.02, BRASS],
      ],
      8,
    ),
    ...turn(
      0,
      0,
      [
        [0.8, 0.024, FOAM],
        [0.88, 0.038, FOAM],
        [0.94, 0.012, FOAM],
      ],
      8,
    ),
  ];
  // 6 smooth curved parabolic upper jets + 6 lower cascades
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    out.push(
      ...curvedTube(
        [
          [ca * 0.03, sa * 0.03, 0.78],
          [ca * 0.11, sa * 0.11, 0.85],
          [ca * 0.19, sa * 0.19, 0.76],
          [ca * 0.23, sa * 0.23, 0.6],
        ],
        [0.012, 0.011, 0.012, 0.016],
        5,
        FOAM,
      ),
      ...curvedTube(
        [
          [ca * 0.27, sa * 0.27, 0.59],
          [ca * 0.31, sa * 0.31, 0.42],
          [ca * 0.34, sa * 0.34, 0.16],
        ],
        [0.013, 0.012, 0.017],
        5,
        FOAM,
      ),
    );
  }
  return out;
}

/** Wide sculpted marble & limestone plaza jet fountain with OPEN turquoise basin, bronze rosette & 8 parabolic water arcs. */
export function jetFountainMesh(): Mesh {
  const out: Mesh = [
    ...openTurn(
      0,
      0,
      [
        [0.0, 0.45, LIMESTONE],
        [0.05, 0.43, MARBLE_TRIM],
        [0.19, 0.42, MARBLE],
        [0.24, 0.455, MARBLE],
        [0.25, 0.44, MARBLE_TRIM],
      ],
      14,
    ),
    ...rimAnnulus(0, 0, 0.25, 0.375, 0.44, 14, MARBLE),
    ...cylinder(0, 0, 0.19, 0.25, 0.375, 0.375, 14, MARBLE_TRIM, { capTop: false }),
    ...cylinder(0, 0, 0.17, 0.215, 0.38, 0.38, 14, WATER, { capTop: true }),
    // Central bronze jet pedestal & frothy central water column
    ...turn(
      0,
      0,
      [
        [0.2, 0.1, BRONZE],
        [0.29, 0.068, BRONZE],
        [0.37, 0.055, BRASS],
      ],
      10,
    ),
    ...turn(
      0,
      0,
      [
        [0.36, 0.044, FOAM],
        [0.52, 0.036, FOAM],
        [0.64, 0.014, FOAM],
      ],
      8,
    ),
  ];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    out.push(
      ...curvedTube(
        [
          [ca * 0.04, sa * 0.04, 0.38],
          [ca * 0.13, sa * 0.13, 0.56],
          [ca * 0.23, sa * 0.23, 0.46],
          [ca * 0.3, sa * 0.3, 0.21],
        ],
        [0.012, 0.011, 0.013, 0.018],
        5,
        FOAM,
      ),
    );
  }
  return out;
}

/** Classical draped white-marble allegorical garden statue on a molded limestone plinth (replaces blocky stick-figure!). */
export function gardenStatueMesh(): Mesh {
  return [
    // Stepped classical carved limestone pedestal with recessed panels & cornice
    ...box([-0.19, -0.19, 0], [0.19, 0.19, 0.06], LIMESTONE),
    ...box([-0.155, -0.155, 0.06], [0.155, 0.155, 0.11], MARBLE_TRIM),
    ...box([-0.125, -0.125, 0.11], [0.125, 0.125, 0.3], LIMESTONE),
    ...box([-0.16, -0.16, 0.3], [0.16, 0.16, 0.35], MARBLE_TRIM),
    // Smoothly turned flowing pleated classical marble robe, waist, torso, neck & sculpted head
    ...turn(
      0,
      0,
      [
        [0.35, 0.135, MARBLE],
        [0.44, 0.11, MARBLE],
        [0.55, 0.088, MARBLE],
        [0.62, 0.072, MARBLE],
        [0.7, 0.095, MARBLE],
        [0.74, 0.078, MARBLE],
        [0.77, 0.038, MARBLE],
        [0.81, 0.062, MARBLE],
        [0.87, 0.06, MARBLE],
        [0.91, 0.03, MARBLE],
      ],
      12,
    ),
    // Sculpted draped marble shoulder cloak & golden laurel circlet
    ...turn(
      0,
      0,
      [
        [0.855, 0.064, BRASS],
        [0.872, 0.063, BRASS],
      ],
      10,
    ),
    // Gracefully raised right arm holding a gilded bronze torch/laurel toward +x (directional!)
    ...curvedTube(
      [
        [0.01, -0.09, 0.71],
        [0.12, -0.11, 0.78],
        [0.24, -0.11, 0.88],
      ],
      [0.036, 0.028, 0.022],
      7,
      MARBLE,
      true,
    ),
    // Sculpted gilded bronze torch/goblet held aloft
    ...turn(
      0.26,
      -0.11,
      [
        [0.85, 0.016, BRONZE],
        [0.91, 0.036, BRASS],
        [0.96, 0.044, BRASS],
        [0.99, 0.018, BLOOM_GOLD],
      ],
      8,
    ),
    // Relaxed left arm draped in a classical marble toga fold
    ...curvedTube(
      [
        [0.0, 0.095, 0.71],
        [0.03, 0.13, 0.59],
        [0.06, 0.11, 0.49],
      ],
      [0.036, 0.032, 0.026],
      7,
      MARBLE,
      true,
    ),
  ];
}

/** Classical carved limestone & rose-granite obelisk with bronze feet & gilded pyramidion apex. */
export function obeliskMesh(): Mesh {
  const obeliskShaft = carvedStoneMaterial('paving', [198, 184, 162], [142, 128, 108], 3701);
  return [
    ...box([-0.18, -0.18, 0], [0.18, 0.18, 0.07], LIMESTONE),
    ...box([-0.145, -0.145, 0.07], [0.145, 0.145, 0.14], MARBLE_TRIM),
    // Four bronze corner claw feet supporting the shaft
    ...[
      [-0.095, -0.095],
      [0.095, -0.095],
      [0.095, 0.095],
      [-0.095, 0.095],
    ].flatMap(([cx, cy]) => cylinder(cx, cy, 0.135, 0.175, 0.028, 0.022, 6, BRONZE)),
    ...box([-0.12, -0.12, 0.14], [0.12, 0.12, 0.185], BRONZE),
    ...cylinder(0, 0, 0.185, 0.99, 0.145, 0.074, 4, obeliskShaft, { phase: Math.PI / 4 }),
    ...cylinder(0, 0, 0.99, 1.16, 0.076, 0.0, 4, BRASS, { phase: Math.PI / 4 }),
  ];
}

/** Turned classical limestone baluster sundial with engraved patinated brass compass plate & pierced bronze gnomon. */
export function sundialMesh(): Mesh {
  const dialPlate = material(ramp('yellow'), {
    finish: 'metal',
    rgbShader: ([x, y]) => {
      const r = Math.hypot(x, y);
      const ang = Math.atan2(y, x);
      const tick = r > 0.14 && r < 0.21 && Math.abs(Math.sin(ang * 6)) < 0.16;
      const ring = Math.abs(r - 0.14) < 0.012 || Math.abs(r - 0.205) < 0.01;
      const base: Rgb = tick || ring ? [92, 68, 34] : [196, 156, 62];
      return [clampByte(base[0]), clampByte(base[1]), clampByte(base[2])];
    },
  });
  return [
    ...turn(
      0,
      0,
      [
        [0.0, 0.21, LIMESTONE],
        [0.05, 0.18, MARBLE_TRIM],
        [0.11, 0.11, MARBLE],
        [0.2, 0.135, MARBLE],
        [0.28, 0.095, MARBLE],
        [0.34, 0.135, MARBLE_TRIM],
        [0.38, 0.245, MARBLE],
        [0.4, 0.23, MARBLE_TRIM],
      ],
      12,
    ),
    ...cylinder(0, 0, 0.395, 0.415, 0.215, 0.215, 14, dialPlate, { capTop: true }),
    // Sculpted bronze gnomon blade facing +x (directional!)
    ...polygon(
      [
        [-0.12, -0.008, 0.415],
        [0.13, -0.008, 0.415],
        [-0.12, -0.008, 0.6],
      ],
      BRONZE,
    ),
    ...polygon(
      [
        [-0.12, 0.008, 0.415],
        [0.13, 0.008, 0.415],
        [-0.12, 0.008, 0.6],
      ],
      BRONZE,
    ),
    ...beam([-0.12, 0, 0.6], [0.13, 0, 0.415], 0.018, BRASS),
  ];
}

/** Crafted heritage park signboard: stone shoes, timber posts, pitched cedar-shingle rain hood & framed enamel map plaque. */
export function signBoardMesh(): Mesh {
  const plaque = material(ramp('red'), {
    rgbShader: ([, y, z]) => {
      // Account for scaled(..., 1.15) and physicalToLevels (z * PHYSICAL_Z) before rasterization!
      const across = (y / 1.15 + 0.37) / 0.74;
      const up = (z / (PHYSICAL_Z * 1.15) - 0.43) / 0.3;
      if (up < 0.1 || up > 0.9 || across < 0.05 || across > 0.95) return [192, 152, 62];
      // Heritage cream park welcome plaque with burgundy header banner & map lines
      if (up > 0.65) return [142, 42, 40];
      const line = Math.floor(up * 14) % 2 === 0 && across > 0.14 && across < 0.86 ? -36 : 0;
      const fine = (hash2(Math.floor(y * 64), Math.floor(z * 32), 3740) - 0.5) * 12;
      return [
        clampByte(230 + line + fine),
        clampByte(220 + line + fine),
        clampByte(196 + line + fine),
      ];
    },
  });
  return [
    // Carved stone post shoes & sturdy cedar posts
    ...box([-0.06, -0.34, 0], [0.06, -0.25, 0.1], LIMESTONE),
    ...box([-0.06, 0.25, 0], [0.06, 0.34, 0.1], LIMESTONE),
    ...box([-0.04, -0.325, 0.1], [0.04, -0.265, 0.76], CEDAR),
    ...box([-0.04, 0.265, 0.1], [0.04, 0.325, 0.76], CEDAR),
    // Decorative wrought-iron knee brackets
    ...beam([0, -0.27, 0.32], [0, -0.18, 0.44], 0.018, IRON),
    ...beam([0, 0.27, 0.32], [0, 0.18, 0.44], 0.018, IRON),
    // Framed enamel park signboard
    ...box([-0.032, -0.37, 0.43], [0.032, 0.37, 0.73], plaque),
    ...box([-0.045, -0.385, 0.41], [0.045, 0.385, 0.44], OAK_BARK),
    ...box([-0.045, -0.385, 0.72], [0.045, 0.385, 0.755], OAK_BARK),
    // Little pitched cedar-shingle rain hood crowning the signboard
    ...quad(
      [
        [0, -0.37, 0.81],
        [0, 0.37, 0.81],
        [-0.085, 0.37, 0.73],
        [-0.085, -0.37, 0.73],
      ],
      SHINGLE_ROOF,
    ),
    ...quad(
      [
        [0, -0.37, 0.81],
        [0, 0.37, 0.81],
        [0.085, 0.37, 0.73],
        [0.085, -0.37, 0.73],
      ],
      SHINGLE_ROOF,
    ),
    ...beam([0, -0.37, 0.81], [0, 0.37, 0.81], 0.024, OAK_BARK),
  ];
}

/** Graceful tapered park flagpole: stepped granite plinth, bronze collar, golden orb finial & rippling striped pennant. */
export function flagpoleMesh(): Mesh {
  const flagMat = material(ramp('red'), {
    rgbShader: ([x, , z]) => {
      const pz = z / PHYSICAL_Z;
      const stripe = Math.floor((pz - 1.52) / 0.055) % 2 === 0;
      const fold = Math.sin(x * 24) * 16;
      const base: Rgb = stripe ? [168, 44, 42] : [234, 226, 208];
      return [
        clampByte(base[0] + fold),
        clampByte(base[1] + fold * 0.9),
        clampByte(base[2] + fold * 0.85),
      ];
    },
  });
  const wave = (x: number): number => Math.sin(x * 11.5) * 0.04 * (x / 0.44);
  const segs = 8;
  const flagParts = Array.from({ length: segs }, (_, i) => {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const x0 = 0.025 + t0 * 0.4;
    const x1 = 0.025 + t1 * 0.4;
    const sag0 = t0 * t0 * 0.045;
    const sag1 = t1 * t1 * 0.045;
    const taper0 = t0 * 0.06;
    const taper1 = t1 * 0.06;
    return quad(
      [
        [x0, wave(x0), 1.84 - sag0 - taper0 * 0.5],
        [x1, wave(x1), 1.84 - sag1 - taper1 * 0.5],
        [x1, wave(x1), 1.52 - sag1 + taper1 * 0.5],
        [x0, wave(x0), 1.52 - sag0 + taper0 * 0.5],
      ],
      flagMat,
    );
  }).flat();
  return [
    ...turn(
      0,
      0,
      [
        [0.0, 0.145, LIMESTONE],
        [0.05, 0.125, MARBLE_TRIM],
        [0.09, 0.065, BRONZE],
        [0.16, 0.036, BRONZE],
      ],
      10,
    ),
    ...cylinder(0, 0, 0.15, 2.04, 0.026, 0.015, 10, STEEL),
    ...turn(
      0,
      0,
      [
        [2.02, 0.034, BRASS],
        [2.065, 0.046, BRASS],
        [2.11, 0.014, BRASS],
      ],
      10,
    ),
    ...flagParts,
  ];
}

/** Charming rustic harvest scarecrow: weathered cross-post, flannel tunic, straw cuffs, curved woven straw hat & perched crow. */
export function scarecrowMesh(): Mesh {
  const flannel = material(ramp('blue'), {
    rgbShader: ([, y, z]) => {
      const checkY = Math.floor((y + 1) / 0.042) % 2 === 0;
      const checkZ = Math.floor(z / 0.042) % 2 === 0;
      const grain = (hash2(Math.floor(y * 72), Math.floor(z * 72), 3801) - 0.5) * 14;
      const base: Rgb =
        checkY && checkZ ? [52, 78, 126] : checkY || checkZ ? [102, 126, 166] : [214, 206, 188];
      return [clampByte(base[0] + grain), clampByte(base[1] + grain), clampByte(base[2] + grain)];
    },
  });
  const burlap = weatheredWoodMaterial([192, 158, 106], [142, 110, 68], 3802);
  const straw = material(ramp('yellow'), {
    rgbShader: ([x, y, z]) => {
      const n = (hash2(Math.floor((x + y) * 60), Math.floor(z * 60), 3803) - 0.5) * 28;
      return [clampByte(214 + n), clampByte(174 + n * 0.85), clampByte(78 + n * 0.6)];
    },
  });
  const hatBand = petalMaterial('red', [156, 44, 42], 3804);
  const crow = metalMaterial('animal-slate', [32, 36, 44], [54, 60, 74], 3805, 0.4);

  return [
    // Earth mound base & sturdy weathered oak cross-post
    ...cylinder(0, 0, 0, 0.035, 0.14, 0.1, 8, SOIL, { capBottom: true }),
    ...cylinder(0, 0, 0.02, 0.88, 0.032, 0.024, 8, OAK_BARK),
    ...beam([0, -0.36, 0.65], [0, 0.36, 0.65], 0.038, OAK_BARK),
    // Tapered stuffed flannel tunic torso & draped sleeves
    ...turn(
      0,
      0,
      [
        [0.36, 0.115, flannel],
        [0.48, 0.095, flannel],
        [0.64, 0.11, flannel],
        [0.7, 0.065, flannel],
      ],
      10,
    ),
    ...beam([0, -0.32, 0.65], [0, -0.08, 0.65], 0.088, flannel, 0.095),
    ...beam([0, 0.08, 0.65], [0, 0.32, 0.65], 0.088, flannel, 0.095),
    // Golden straw bursts fanning from cuffs & hem
    ...cylinder(0, 0, 0.27, 0.37, 0.12, 0.095, 10, straw),
    ...curvedTube(
      [
        [0, -0.32, 0.65],
        [0, -0.4, 0.61],
      ],
      [0.042, 0.018],
      6,
      straw,
    ),
    ...curvedTube(
      [
        [0, 0.32, 0.65],
        [0, 0.4, 0.61],
      ],
      [0.042, 0.018],
      6,
      straw,
    ),
    // Rounded stitched burlap head (directional face towards +x!)
    ...turn(
      0,
      0,
      [
        [0.69, 0.045, burlap],
        [0.74, 0.082, burlap],
        [0.8, 0.078, burlap],
        [0.84, 0.048, burlap],
      ],
      10,
    ),
    ...box([0.072, -0.032, 0.76], [0.09, -0.014, 0.78], crow),
    ...box([0.072, 0.014, 0.76], [0.09, 0.032, 0.78], crow),
    // Floppy curved woven straw harvest hat with crimson ribbon band
    ...turn(
      0,
      0,
      [
        [0.81, 0.18, straw],
        [0.83, 0.1, straw],
        [0.855, 0.098, hatBand],
        [0.915, 0.08, straw],
        [0.955, 0.025, straw],
      ],
      12,
    ),
    // Tiny friendly black crow perched on the scarecrow's right arm!
    ...turn(
      0.01,
      -0.25,
      [
        [0.7, 0.032, crow],
        [0.745, 0.038, crow],
        [0.78, 0.022, crow],
      ],
      7,
    ),
    ...beam([0.03, -0.25, 0.76], [0.075, -0.25, 0.75], 0.014, BRASS),
  ];
}

/** Storybook stone wishing well: coursed fieldstone circular OPEN wall, deep turquoise water, timber windlass & cedar-shingle gable roof. */
export function wishingWellMesh(): Mesh {
  return [
    // Mossy fieldstone OPEN circular well wall & beveled limestone coping ring
    ...openTurn(
      0,
      0,
      [
        [0.0, 0.34, FIELDSTONE],
        [0.31, 0.315, FIELDSTONE],
        [0.33, 0.355, LIMESTONE],
        [0.37, 0.345, LIMESTONE],
      ],
      14,
    ),
    ...rimAnnulus(0, 0, 0.37, 0.245, 0.345, 14, LIMESTONE),
    ...cylinder(0, 0, 0.28, 0.37, 0.245, 0.245, 14, FIELDSTONE, { capTop: false }),
    // Deep shimmering blue-teal water visible down inside the well!
    ...cylinder(0, 0, 0.28, 0.315, 0.248, 0.248, 12, WATER, { capTop: true }),
    // Moss & small garden cobbles hugging the base of the well
    ...leafCluster([-0.28, 0.2, 0.05], [0.09, 0.08, 0.05], MOSS_MAT, LEAF_DEEP, 3901, 6),
    ...sculptedRock(0.28, -0.18, 0.075, 0.065, 0.07, 3902, GRANITE_DARK, 7),
    // Sturdy chamfered oak roof posts & angled timber knee braces
    ...box([-0.042, -0.3, 0.33], [0.042, -0.225, 0.98], CEDAR),
    ...box([-0.042, 0.225, 0.33], [0.042, 0.3, 0.98], CEDAR),
    ...beam([0, -0.25, 0.8], [0, -0.14, 0.93], 0.028, OAK_BARK),
    ...beam([0, 0.25, 0.8], [0, 0.14, 0.93], 0.028, OAK_BARK),
    // Wooden windlass drum, iron crank handle (+y directional!), hanging rope & coopered wooden bucket
    ...curvedTube(
      [
        [0, -0.26, 0.72],
        [0, 0.26, 0.72],
      ],
      [0.028, 0.028],
      8,
      HEARTWOOD,
    ),
    ...beam([0, 0.26, 0.72], [0, 0.34, 0.72], 0.016, IRON),
    ...beam([0, 0.34, 0.72], [0.08, 0.34, 0.78], 0.015, IRON),
    ...beam([0, 0.01, 0.72], [0, 0.01, 0.52], 0.012, HEARTWOOD),
    // Coopered wooden bucket with iron hoop hanging over the well
    ...turn(
      0,
      0.01,
      [
        [0.41, 0.052, CEDAR],
        [0.45, 0.06, IRON],
        [0.47, 0.062, CEDAR],
        [0.52, 0.068, IRON],
      ],
      10,
    ),
    // Warm cedar-shingle pitched gable roof with timber ridge beam & carved eaves
    ...quad(
      [
        [-0.025, -0.4, 1.13],
        [-0.025, 0.4, 1.13],
        [-0.35, 0.4, 0.88],
        [-0.35, -0.4, 0.88],
      ],
      SHINGLE_ROOF,
    ),
    ...quad(
      [
        [0.025, -0.4, 1.13],
        [0.025, 0.4, 1.13],
        [0.35, 0.4, 0.88],
        [0.35, -0.4, 0.88],
      ],
      SHINGLE_ROOF,
    ),
    ...box([-0.042, -0.41, 1.1], [0.042, 0.41, 1.145], OAK_BARK),
    ...polygon(
      [
        [-0.025, -0.39, 1.12],
        [0.025, -0.39, 1.12],
        [0.33, -0.39, 0.89],
        [-0.33, -0.39, 0.89],
      ],
      CEDAR,
    ),
    ...polygon(
      [
        [-0.025, 0.39, 1.12],
        [0.025, 0.39, 1.12],
        [0.33, 0.39, 0.89],
        [-0.33, 0.39, 0.89],
      ],
      CEDAR,
    ),
  ];
}

/** Uniform scale about the tile centre, keeping the model on the ground. */
function scaled(build: () => Mesh, factor: number): () => Mesh {
  return () => mapMesh(build(), (p) => [p[0] * factor, p[1] * factor, p[2] * factor]);
}

/** Model builders keyed by catalog sprite name. */
export const BASE_MODELS: Readonly<Record<string, () => Mesh>> = {
  'sunflower-patch': sunflowerPatchMesh,
  'lavender-rows': lavenderRowsMesh,
  'rose-arch': roseArchMesh,
  'flower-urn': scaled(flowerUrnMesh, 1.25),
  'planter-box': scaled(planterBoxMesh, 1.2),
  boulder: scaled(boulderMesh, 1.3),
  'rock-cluster': scaled(rockClusterMesh, 1.25),
  'fallen-log': scaled(fallenLogMesh, 1.3),
  'tree-stump': scaled(treeStumpMesh, 1.4),
  'reed-clump': reedClumpMesh,
  'tiered-fountain': scaled(tieredFountainMesh, 1.1),
  'jet-fountain': scaled(jetFountainMesh, 1.1),
  'garden-statue': scaled(gardenStatueMesh, 1.1),
  obelisk: obeliskMesh,
  sundial: scaled(sundialMesh, 1.25),
  'park-signboard': scaled(signBoardMesh, 1.15),
  flagpole: flagpoleMesh,
  scarecrow: scaled(scarecrowMesh, 1.15),
  'wishing-well': wishingWellMesh,
};
