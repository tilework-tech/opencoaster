import { beam, box, cylinder, loft, material, polygon, quad, rotateX } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import { botanicalBarkMaterial, botanicalFoliageMaterial } from '../botanical-trees';
import { edge, ellipsoid, line, turn } from './landmark-mesh';
import { arch, leaf } from './park-mesh';

type Rgb = readonly [number, number, number];

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

// ============================================================================
// Rich 24-bit Coastal, Reef, Driftwood, Lighthouse & Mother-of-Pearl Materials
// ============================================================================

const coastalGranite = material(ramp('stone'), {
  finish: 'masonry',
  levelBias: -1,
  rgbShader: ([x, y, z]) => {
    const grain = (hash2(Math.floor(x * 48), Math.floor(y * 48 + z * 40), 409) - 0.5) * 26;
    const wet = z < 0.14 ? -16 : 0;
    const moss = z < 0.18 && hash2(Math.floor(x * 16), Math.floor(y * 16), 419) > 0.65 ? 1 : 0;
    return [
      clampByte(104 + grain + wet - moss * 26),
      clampByte(108 + grain + wet + moss * 14),
      clampByte(112 + grain + wet - moss * 20),
    ];
  },
});

const sandstoneFlag = material(ramp('paving'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const row = Math.floor(z * 18);
    const fz = z * 18 - row;
    const col = Math.floor((x + y + 4) * 5 + (row & 1) * 0.5);
    const fx = (x + y + 4) * 5 + (row & 1) * 0.5 - col;
    const mortar = fz < 0.11 || fx < 0.08 ? -24 : 0;
    const grit = (hash2(Math.floor(x * 44), Math.floor(y * 44 + z * 36), 421) - 0.5) * 20;
    const vary = (hash2(col, row, 431) - 0.5) * 18;
    const d = mortar + grit + vary;
    return [clampByte(168 + d), clampByte(154 + d * 0.96), clampByte(126 + d * 0.88)];
  },
});

const lighthouseWhite = material(ramp('animal-ivory'), {
  finish: 'masonry',
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    const course = Math.floor(z * 20);
    const fz = z * 20 - course;
    const seam = fz < 0.1 ? -14 : 0;
    const salt = (hash2(Math.floor(x * 46), Math.floor(y * 46 + z * 42), 433) - 0.5) * 18;
    const baseWeath = z < 0.55 ? -10 : 0;
    const d = seam + salt + baseWeath;
    return [clampByte(206 + d), clampByte(200 + d * 0.98), clampByte(184 + d * 0.92)];
  },
});

const lighthouseRed = material(ramp('red'), {
  finish: 'masonry',
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    const course = Math.floor(z * 20);
    const fz = z * 20 - course;
    const seam = fz < 0.1 ? -18 : 0;
    const salt = (hash2(Math.floor(x * 46), Math.floor(y * 46 + z * 42), 439) - 0.5) * 20;
    const d = seam + salt;
    return [clampByte(178 + d), clampByte(56 + d * 0.65), clampByte(48 + d * 0.55)];
  },
});

const seaWaterDeep = material(ramp('blue'), {
  finish: 'glass',
  levelBias: -1,
  rgbShader: ([x, y]) => {
    const r = Math.hypot(x - 0.5, y - 0.5);
    const ripple = Math.sin(r * 34 + x * 12) * 10 + Math.cos((x - y) * 22) * 8;
    const base = mixRgb([36, 98, 118], [62, 134, 148], Math.min(1, r * 1.1));
    return [
      clampByte(base[0] + ripple),
      clampByte(base[1] + ripple),
      clampByte(base[2] + ripple * 0.9),
    ];
  },
});

const seaWaterShallow = material(ramp('signal'), {
  finish: 'glass',
  rgbShader: ([x, y]) => {
    const ripple = Math.sin((x + y) * 28) * 12 + Math.cos((x - y) * 32) * 8;
    const glint = ripple > 14 ? 26 : 0;
    return [
      clampByte(68 + ripple + glint),
      clampByte(152 + ripple + glint),
      clampByte(158 + ripple + glint),
    ];
  },
});

const seaFoamMat = material(ramp('foam'), {
  finish: 'paint',
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    const froth = (hash2(Math.floor(x * 52), Math.floor(y * 52 + z * 42), 443) - 0.5) * 22;
    return [clampByte(198 + froth), clampByte(216 + froth), clampByte(218 + froth)];
  },
});

const motherOfPearl = material(ramp('foam'), {
  finish: 'glass',
  levelBias: 1,
  rgbShader: ([x, y, z], normal) => {
    const irid = Math.sin((x + y) * 26 + z * 18) * 16;
    const sheen = Math.max(0, normal[2] * 0.4 + 0.5);
    const base = mixRgb([184, 198, 206], [228, 214, 218], sheen);
    return [
      clampByte(base[0] + irid),
      clampByte(base[1] + irid * 0.7),
      clampByte(base[2] - irid * 0.5),
    ];
  },
});

const pearlGlowMat = material(ramp('foam'), {
  fixedLevel: 4,
  selfLitRgb: true,
  rgbShader: ([x, y, z], normal) => {
    const spec = Math.max(0, normal[2] * 0.55 - normal[0] * 0.35 + normal[1] * 0.35);
    const irid = Math.sin((x - y) * 32 + z * 24) * 10;
    const base = mixRgb([192, 214, 218], [252, 248, 242], Math.min(1, spec + 0.35));
    return [
      clampByte(base[0] + irid),
      clampByte(base[1] + irid * 0.6),
      clampByte(base[2] - irid * 0.4),
    ];
  },
});

const coralRose = material(ramp('pink'), {
  finish: 'masonry',
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    const pore = (hash2(Math.floor(x * 64), Math.floor(y * 64 + z * 54), 449) - 0.5) * 30;
    return [clampByte(202 + pore), clampByte(96 + pore * 0.75), clampByte(114 + pore * 0.8)];
  },
});

const coralOrange = material(ramp('orange'), {
  finish: 'masonry',
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    const ridge = Math.sin(x * 52 + y * 48 + z * 42) * 14;
    const pore = (hash2(Math.floor(x * 60), Math.floor(y * 60 + z * 52), 457) - 0.5) * 24;
    const d = ridge + pore;
    return [clampByte(206 + d), clampByte(112 + d * 0.8), clampByte(58 + d * 0.6)];
  },
});

const coralCrimson = material(ramp('red'), {
  finish: 'masonry',
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    const pore = (hash2(Math.floor(x * 60), Math.floor(y * 60 + z * 50), 461) - 0.5) * 28;
    return [clampByte(188 + pore), clampByte(66 + pore * 0.65), clampByte(64 + pore * 0.6)];
  },
});

const whaleSkin = material(ramp('blue'), {
  finish: 'paint',
  levelBias: -1,
  rgbShader: ([x, y, z]) => {
    const mottle = (hash2(Math.floor(x * 36), Math.floor(y * 36 + z * 30), 463) - 0.5) * 18;
    const barnacle = z < 0.7 && hash2(Math.floor(x * 28), Math.floor(z * 28), 467) > 0.88 ? 46 : 0;
    const belly = Math.max(0, 1 - z * 0.65) * 18;
    return [
      clampByte(54 + mottle + barnacle + belly),
      clampByte(92 + mottle + barnacle + belly * 1.1),
      clampByte(122 + mottle + barnacle * 0.85 + belly * 1.15),
    ];
  },
});

const whaleUnderside = material(ramp('signal'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const groove = Math.sin(x * 46) * 10;
    const mottle = (hash2(Math.floor(x * 38), Math.floor(y * 38 + z * 34), 479) - 0.5) * 16;
    const d = groove + mottle;
    return [clampByte(92 + d), clampByte(142 + d), clampByte(162 + d)];
  },
});

const weatheredDriftwood = botanicalBarkMaterial(
  'timber',
  [66, 54, 42],
  [108, 90, 70],
  [142, 124, 100],
  {
    seed: 487,
  },
);

const manilaRope = material(ramp('animal-gold'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const strand = Math.sin((x + y) * 85 + z * 110) * 16;
    const fuzz = (hash2(Math.floor(x * 56), Math.floor(z * 56), 491) - 0.5) * 14;
    const d = strand + fuzz;
    return [clampByte(174 + d), clampByte(146 + d * 0.9), clampByte(96 + d * 0.72)];
  },
});

const weatheredBronze = material(ramp('animal-gold'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const patina = hash2(Math.floor(x * 26), Math.floor(y * 26 + z * 26), 499) > 0.72 ? 1 : 0;
    const n = (hash2(Math.floor(x * 44), Math.floor(z * 44), 503) - 0.5) * 18;
    return [
      clampByte(164 + n - patina * 66),
      clampByte(128 + n * 0.9 + patina * 14),
      clampByte(68 + n * 0.7 + patina * 44),
    ];
  },
});

const castIron = material(ramp('animal-slate'), {
  finish: 'metal',
  levelBias: -1,
  rgbShader: ([x, y, z]) => {
    const rust = hash2(Math.floor(x * 24), Math.floor(y * 24 + z * 24), 509) > 0.78 ? 1 : 0;
    const n = (hash2(Math.floor(x * 48), Math.floor(y * 48 + z * 42), 521) - 0.5) * 16;
    return [
      clampByte(56 + n + rust * 34),
      clampByte(60 + n + rust * 12),
      clampByte(66 + n - rust * 12),
    ];
  },
});

const lanternWarmGlow = material(ramp('yellow'), {
  fixedLevel: 4,
  selfLitRgb: true,
  rgbShader: ([, , z], normal) => {
    const lens = Math.sin(z * 70) * 14;
    const hot = Math.max(0, normal[2] * 0.3 + 0.62);
    const base = mixRgb([214, 152, 42], [254, 236, 146], Math.min(1, hot));
    return [clampByte(base[0] + lens), clampByte(base[1] + lens), clampByte(base[2] + lens * 0.6)];
  },
});

const kelpDeep = botanicalFoliageMaterial('green', [18, 52, 34], [36, 86, 52], [66, 122, 72], {
  seed: 971,
  zMin: 0.04,
  zMax: 1.0,
  freq: 13,
  canopyR: 0.42,
  fringe: 0.14,
});
const kelpSun = botanicalFoliageMaterial('grass', [34, 78, 44], [64, 118, 62], [108, 156, 82], {
  seed: 972,
  zMin: 0.06,
  zMax: 1.0,
  freq: 13,
  canopyR: 0.42,
  fringe: 0.14,
});

function coastalBase(cx: number, cy: number, rx: number, ry: number): Mesh {
  return [
    ...box([cx - rx, cy - ry, 0], [cx + rx, cy + ry, 0.09], coastalGranite),
    ...box(
      [cx - rx * 0.93, cy - ry * 0.93, 0.09],
      [cx + rx * 0.93, cy + ry * 0.93, 0.18],
      sandstoneFlag,
    ),
  ];
}

function branchingCoral(
  x: number,
  y: number,
  z: number,
  height: number,
  width: number,
  angle: number,
  mat: Material,
): Mesh {
  const p = (r: number, h: number): Vec3 => [
    x + Math.cos(angle) * r * width,
    y + Math.sin(angle) * r * width,
    z + h * height,
  ];
  return [
    ...line([p(0, 0), p(-0.14, 0.38), p(0.1, 0.72), p(-0.1, 1)], width * 0.32, mat),
    ...ellipsoid(p(-0.1, 1), [width * 0.12, width * 0.12, 0.04], seaFoamMat, 8),
    ...[-1, 1].flatMap((s) => [
      ...line([p(0, 0.28), p(s * 0.54, 0.56), p(s * 0.8, 0.8)], width * 0.24, mat),
      ...line([p(s * 0.54, 0.56), p(s * 0.86, 0.63), p(s, 0.73)], width * 0.15, mat),
      ...ellipsoid(p(s * 0.8, 0.8), [width * 0.11, width * 0.11, 0.038], seaFoamMat, 8),
    ]),
  ];
}

// ============================================================================
// 1. TIDEGLASS ANEMONE (1x1, h=2)
// ============================================================================
function anemone(): Mesh {
  return [
    ...ellipsoid([0, 0, 0.105], [0.42, 0.37, 0.098], coastalGranite, 14),
    ...ellipsoid([0.16, -0.14, 0.09], [0.18, 0.15, 0.085], sandstoneFlag, 10),
    ...ellipsoid([0, 0, 0.21], [0.27, 0.24, 0.11], coralCrimson, 14),
    ...Array.from({ length: 16 }, (_, i) => {
      const a = (i * 2 * Math.PI) / 16;
      const p = (r: number, z: number): Vec3 => [Math.cos(a) * r, Math.sin(a) * r, z];
      const tip = p(0.32 + (i % 2) * 0.055, 0.5 + (i % 3) * 0.085);
      return [
        ...line([p(0.11, 0.21), p(0.22, 0.43), tip], 0.058, i % 2 ? coralRose : coralOrange),
        ...ellipsoid(tip, [0.038, 0.038, 0.042], i % 2 ? seaFoamMat : coralRose, 8),
      ];
    }).flat(),
    ...ellipsoid([0, 0.01, 0.31], [0.115, 0.105, 0.055], pearlGlowMat, 10),
  ];
}

// ============================================================================
// 2. TIDEGLASS REEF MOUND (2x2, h=4)
// ============================================================================
function reef(): Mesh {
  return [
    ...coastalBase(0.5, 0.5, 0.945, 0.945),
    // Layered reef limestone rock perimeter & multi-depth turquoise tidepool
    ...ellipsoid([0.55, 0.64, 0.2], [0.8, 0.72, 0.11], seaWaterShallow, 18),
    ...ellipsoid([0.54, 0.64, 0.215], [0.62, 0.5, 0.105], seaWaterDeep, 18),
    // Sculpted brain coral domes & branching staghorn colonies
    ...ellipsoid([0.22, 0.68, 0.26], [0.19, 0.16, 0.16], coralOrange, 12),
    ...ellipsoid([0.84, 0.62, 0.25], [0.17, 0.15, 0.14], coralRose, 12),
    ...[
      [0.08, 0.09, 1.24, 0.26],
      [0.54, 0.04, 1.12, 0.22],
      [1.08, 0.22, 1.4, 0.21],
      [1.2, 0.72, 0.88, 0.17],
      [-0.17, 0.82, 0.8, 0.16],
      [0.76, 1.15, 0.7, 0.16],
    ].flatMap(([x, y, z, r], i) => [
      ...ellipsoid([x!, y!, 0.21], [r! * 1.05, r! * 0.95, 0.135], coastalGranite, 12),
      ...branchingCoral(
        x!,
        y!,
        0.25,
        z!,
        r!,
        i * 1.23,
        i % 3 === 0 ? coralCrimson : i % 2 ? coralRose : coralOrange,
      ),
      ...leaf(
        [x! + 0.08, y! - 0.04, 0.24],
        [x! + 0.13, y! - 0.09, 0.44 + (i % 3) * 0.12],
        [x! + 0.09, y! - 0.12, 0.62 + (i % 3) * 0.12],
        0.055,
        kelpDeep,
        kelpSun,
      ),
    ]),
    // Seafoam wave ripples along pool edge
    ...line(
      [
        [0.24, 1.18, 0.285],
        [0.42, 1.3, 0.3],
        [0.62, 1.31, 0.3],
      ],
      0.028,
      seaFoamMat,
    ),
  ];
}

// ============================================================================
// 3. REEF TIDEPOOL WALL (edgeWall, h=2)
// ============================================================================
function seawall(): Mesh {
  return [
    ...edge(-0.48, 0.48, 0, 0.16, coastalGranite),
    ...edge(-0.482, 0.482, 0.82, 0.94, sandstoneFlag),
    ...box([0.345, -0.475, 0.15], [0.458, 0.475, 0.84], coastalGranite),
    // Coursed weathered harbor blocks with mortar relief & barnacle/shell encrustations
    ...Array.from({ length: 4 }, (_, row) =>
      Array.from({ length: 4 }, (_, col) => {
        const y = -0.54 + col * 0.254 + (row % 2) * 0.064;
        return box(
          [0.448, Math.max(-0.476, y), 0.168 + row * 0.166],
          [0.48, Math.min(0.476, y + 0.236), 0.31 + row * 0.166],
          (col + row) % 3 ? sandstoneFlag : coastalGranite,
        );
      }).flat(),
    ).flat(),
    // Encrusted shells, bronze mooring ring & subtle coral tuft
    ...[-0.33, -0.11, 0.19, 0.34].flatMap((y, i) =>
      ellipsoid([0.478, y, 0.34 + (i % 3) * 0.13], [0.015, 0.036, 0.044], motherOfPearl, 8),
    ),
    ...ellipsoid([0.476, 0, 0.56], [0.016, 0.055, 0.055], weatheredBronze, 10),
  ];
}

// ============================================================================
// 4. TIDEGLASS SCALLOP ROOF (roof, h=2) — FULL SCULPTED SCALLOP SHELL DOME!
// ============================================================================
function shellRoof(): Mesh {
  // Generous full-tile rounded fluted scallop-shell dome roof with bronze ribs & pearl finial!
  const ribs = 16;
  const ring = (rScale: number, z: number, fluteAmp: number): Vec3[] =>
    Array.from({ length: ribs }, (_, i) => {
      const a = (i / ribs) * Math.PI * 2;
      const flute = 1 + (i % 2 === 0 ? fluteAmp : -fluteAmp * 0.65);
      return [Math.cos(a) * 0.45 * rScale * flute, Math.sin(a) * 0.45 * rScale * flute, z];
    });
  const r0 = ring(1.02, 0.12, 0.06);
  const r1 = ring(0.95, 0.3, 0.08);
  const r2 = ring(0.76, 0.5, 0.07);
  const r3 = ring(0.44, 0.65, 0.04);
  const apex: Vec3 = [0, 0, 0.72];

  const dome: Mesh = [];
  for (let i = 0; i < ribs; i++) {
    const j = (i + 1) % ribs;
    const mat = i % 2 === 0 ? motherOfPearl : seaWaterShallow;
    const lowerMat = i % 2 === 0 ? coralRose : seaWaterDeep;
    dome.push(
      ...quad([r0[i]!, r0[j]!, r1[j]!, r1[i]!], lowerMat),
      ...quad([r1[i]!, r1[j]!, r2[j]!, r2[i]!], mat),
      ...quad([r2[i]!, r2[j]!, r3[j]!, r3[i]!], mat),
      { v: [r3[i]!, r3[j]!, apex], material: motherOfPearl },
    );
    if (i % 2 === 0) {
      dome.push(...line([r0[i]!, r1[i]!, r2[i]!, r3[i]!, apex], 0.022, weatheredBronze));
    }
  }
  return [
    // Carved sandstone cornice base covering the full tile cleanly
    ...box([-0.46, -0.46, 0], [0.46, 0.46, 0.085], coastalGranite),
    ...box([-0.45, -0.45, 0.085], [0.45, 0.45, 0.135], sandstoneFlag),
    ...dome,
    // Luminous pearl & bronze finial atop the scalloped dome
    ...cylinder(0, 0, 0.69, 0.74, 0.08, 0.055, 10, weatheredBronze),
    ...ellipsoid([0, 0, 0.78], [0.068, 0.068, 0.068], pearlGlowMat, 10),
  ];
}

// ============================================================================
// 5. NEEDLEPOINT LIGHTHOUSE (1x2, h=8)
// ============================================================================
function lighthouse(): Mesh {
  const y = 0.53;
  const segs = 20;
  const stripe: Mesh = Array.from({ length: 18 }, (_, layer) => {
    const a = layer / 18;
    const b = (layer + 1) / 18;
    const p = (t: number, face: number): Vec3 => {
      const theta = (face / segs) * Math.PI * 2;
      const r = 0.345 - t * 0.138;
      return [Math.cos(theta) * r, y + Math.sin(theta) * r, 0.25 + 1.85 * t];
    };
    return Array.from({ length: segs }, (_, face) =>
      quad(
        [p(a, face), p(a, face + 1), p(b, face + 1), p(b, face)],
        Math.floor(layer / 3) % 2 ? lighthouseWhite : lighthouseRed,
      ),
    ).flat();
  }).flat();

  return [
    ...coastalBase(0, 0.5, 0.45, 0.94),
    // Rugged coastal granite rocks hugging the lighthouse base
    ...ellipsoid([-0.24, -0.14, 0.2], [0.22, 0.24, 0.16], coastalGranite, 10),
    ...ellipsoid([0.22, -0.18, 0.18], [0.19, 0.21, 0.14], coastalGranite, 10),
    ...ellipsoid([-0.26, 0.16, 0.17], [0.16, 0.18, 0.12], coastalGranite, 8),
    // Cut-stone lighthouse plinth ring
    ...cylinder(0, y, 0.17, 0.26, 0.4, 0.36, 18, coastalGranite),
    ...stripe,
    // Corbeled gallery deck, lantern watchroom & domed copper cupola!
    ...turn(
      0,
      y,
      [
        [2.07, 0.225, castIron],
        [2.15, 0.34, weatheredBronze],
        [2.23, 0.335, castIron],
        [2.25, 0.185, lighthouseWhite],
        [2.29, 0.19, castIron],
      ],
      18,
    ),
    // Glowing volumetric Fresnel lantern room + iron mullions + copper dome + lightning rod
    ...cylinder(0, y, 2.28, 2.54, 0.165, 0.16, 16, lanternWarmGlow),
    ...Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * Math.PI * 2;
      return beam(
        [Math.cos(a) * 0.172, y + Math.sin(a) * 0.172, 2.27],
        [Math.cos(a) * 0.168, y + Math.sin(a) * 0.168, 2.55],
        0.02,
        castIron,
      );
    }).flat(),
    ...turn(
      0,
      y,
      [
        [2.54, 0.205, castIron],
        [2.64, 0.16, weatheredBronze],
        [2.72, 0.08, weatheredBronze],
        [2.79, 0.02, weatheredBronze],
        [2.86, 0.008, castIron],
      ],
      16,
    ),
    // Gallery deck handrail & stanchions
    ...Array.from({ length: 14 }, (_, i) => {
      const a = (i / 14) * Math.PI * 2;
      const b = ((i + 1) / 14) * Math.PI * 2;
      const pos = (ang: number, z: number): Vec3 => [
        0.32 * Math.cos(ang),
        y + 0.32 * Math.sin(ang),
        z,
      ];
      return [
        ...beam(pos(a, 2.22), pos(a, 2.41), 0.019, castIron),
        ...beam(pos(a, 2.41), pos(b, 2.41), 0.022, weatheredBronze),
      ];
    }).flat(),
    // Recessed paneled wooden keeper's door & stair windows
    ...box([-0.1, 0.84, 0.18], [0.1, 0.9, 0.48], coastalGranite),
    ...box([-0.075, 0.875, 0.19], [0.075, 0.91, 0.45], weatheredDriftwood),
    ...box([-0.058, 0.81, 0.8], [0.058, 0.84, 0.94], castIron),
    ...box([-0.042, 0.822, 0.82], [0.042, 0.846, 0.92], lanternWarmGlow),
    ...box([-0.052, 0.75, 1.38], [0.052, 0.78, 1.5], castIron),
    ...box([-0.036, 0.762, 1.4], [0.036, 0.786, 1.48], lanternWarmGlow),
  ];
}

// ============================================================================
// 6. FAN CORAL GATEWAY (2x1, h=5)
// ============================================================================
function coralArch(): Mesh {
  return [
    ...[-0.31, 1.31].flatMap((x, i) => [
      ...coastalBase(x, 0, 0.17, 0.37),
      ...box([x - 0.13, -0.2, 0.18], [x + 0.13, 0.2, 0.88], sandstoneFlag),
      ...box([x - 0.15, -0.22, 0.82], [x + 0.15, 0.22, 0.9], coastalGranite),
      ...branchingCoral(x, 0.19, 0.32, 0.74, 0.13, i ? -0.4 : 0.4, coralRose),
      ...branchingCoral(x + (i ? 0.05 : -0.05), -0.2, 0.2, 0.58, 0.1, 1.5, coralOrange),
    ]),
    ...arch(0.5, 0, 0.84, 0.675, 0.15, 0.36, sandstoneFlag, coastalGranite),
    ...branchingCoral(0.48, 0.04, 1.63, 0.42, 0.26, 0.1, coralCrimson),
    ...branchingCoral(0.06, 0.14, 1.46, 0.34, 0.17, 0.6, coralOrange),
    ...branchingCoral(0.94, 0.14, 1.46, 0.34, 0.17, -0.6, coralRose),
    ...ellipsoid([0.49, 0.21, 1.56], [0.13, 0.05, 0.085], motherOfPearl, 12),
    ...ellipsoid([0.49, 0.24, 1.56], [0.065, 0.04, 0.065], pearlGlowMat, 10),
  ];
}

// ============================================================================
// 7. BLUEWATER WHALE TAIL (2x1, h=5) — SCULPTED THICK ORGANIC FLUKE!
// ============================================================================
function whaleTail(): Mesh {
  // Thick sculpted organic whale tail with graceful 3D yaw sweep so BOTH flukes read broad and majestic!
  const fluke = (side: number): Mesh => {
    const sec = (t: number): Vec3[] => {
      const r = 0.05 + t * 0.82;
      const lift = 1.0 + Math.sin(t * Math.PI * 0.72) * 0.46 + t * 0.15;
      // Gentle forward-swept S-curve (+y on +x side, -y on -x side) avoids edge-on foreshortening!
      const sweepY = side * t * 0.16 + Math.sin(t * Math.PI) * 0.16;
      const chord = 0.34 * Math.sin(Math.min(1, t * 1.05 + 0.16) * Math.PI * 0.85) + 0.09;
      const thick = (1 - t * 0.58) * 0.095;
      const x = 0.5 + side * r;
      return [
        [x, sweepY - chord * 0.45, lift - thick * 0.25],
        [x, sweepY + chord * 0.1, lift + thick],
        [x, sweepY + chord * 0.55, lift + thick * 0.15],
        [x, sweepY + chord * 0.12, lift - thick * 0.85],
        [x, sweepY - chord * 0.45, lift - thick * 0.25],
      ];
    };
    const out: Mesh = [];
    const steps = 8;
    for (let i = 0; i < steps; i++) {
      out.push(...loft(sec(i / steps), sec((i + 1) / steps), i < 4 ? whaleSkin : whaleUnderside));
    }
    return out;
  };
  return [
    ...coastalBase(0.5, 0, 0.94, 0.44),
    // Turquoise splash pool & foaming crest ring
    ...ellipsoid([0.5, 0, 0.2], [0.8, 0.37, 0.095], seaWaterDeep, 18),
    ...ellipsoid([0.5, 0, 0.225], [0.66, 0.31, 0.09], seaWaterShallow, 18),
    // Muscular curved peduncle rising from the surge
    ...turn(
      0.5,
      -0.02,
      [
        [0.19, 0.25, whaleSkin],
        [0.44, 0.19, whaleSkin],
        [0.74, 0.135, whaleSkin],
        [1.04, 0.16, whaleUnderside],
        [1.12, 0.11, whaleSkin],
      ],
      16,
    ),
    ...fluke(-1),
    ...fluke(1),
    // Dynamic curling seafoam splash plumes & coastal granite splash rocks
    ...[-1, 1].flatMap((s) => [
      ...line(
        [
          [0.5 + s * 0.2, 0.05, 0.22],
          [0.5 + s * 0.38, 0.2, 0.42],
          [0.5 + s * 0.54, 0.27, 0.26],
        ],
        0.052,
        seaFoamMat,
      ),
      ...ellipsoid([0.5 + s * 0.67, -0.14, 0.2], [0.14, 0.115, 0.085], coastalGranite, 10),
      ...ellipsoid([0.5 + s * 0.48, 0.25, 0.23], [0.11, 0.085, 0.055], seaFoamMat, 8),
    ]),
  ];
}

// ============================================================================
// 8. LOWTIDE ANCHOR (1x1, h=3)
// ============================================================================
function anchor(): Mesh {
  const ring: Vec3[] = Array.from({ length: 17 }, (_, i) => {
    const a = (i / 16) * Math.PI * 2;
    return [0.13 + 0.08 * Math.cos(a), -0.015, 1.13 + 0.08 * Math.sin(a)];
  });
  return [
    ...ellipsoid([0, 0, 0.11], [0.43, 0.37, 0.105], coastalGranite, 14),
    ...ellipsoid([-0.18, 0.18, 0.09], [0.15, 0.13, 0.075], sandstoneFlag, 10),
    // Heavy iron ring, shank, wooden Admiralty stock & curved barbed flukes!
    ...line(ring, 0.042, weatheredBronze),
    ...beam([-0.068, 0.015, 0.3], [0.13, -0.015, 1.05], 0.096, castIron),
    ...beam([-0.2, -0.02, 0.9], [0.36, 0.004, 0.78], 0.078, weatheredDriftwood),
    ...[-0.14, 0.3].flatMap((x) => cylinder(x, -0.01, 0.77, 0.9, 0.044, 0.044, 8, weatheredBronze)),
    ...line(
      [
        [-0.41, 0.02, 0.63],
        [-0.29, 0.042, 0.32],
        [-0.068, 0.015, 0.29],
        [0.178, 0.012, 0.32],
        [0.355, 0.02, 0.56],
      ],
      0.1,
      castIron,
    ),
    ...[-1, 1].flatMap((s) =>
      polygon(
        [
          [s * 0.42, 0.05, 0.64],
          [s * 0.22, 0.046, 0.48],
          [s * 0.39, 0.045, 0.47],
        ],
        weatheredBronze,
      ),
    ),
    // Heavy draped iron & rope anchor chain coils
    ...Array.from({ length: 8 }, (_, i) => {
      const x = 0.095 - i * 0.032;
      const z = 1.02 - i * 0.1;
      return ellipsoid(
        [x, 0.058 + i * 0.018, z],
        [0.044, 0.03, 0.054],
        i % 2 ? castIron : manilaRope,
        10,
      );
    }).flat(),
  ];
}

// ============================================================================
// 9. MOONPEARL CLAM FOUNTAIN (1x1, h=3)
// ============================================================================
function clam(): Mesh {
  const hinge: Vec3 = [0, -0.24, 0.28];
  const fan = (tilt: number, base: Material): Mesh =>
    Array.from({ length: 14 }, (_, i) => {
      const angle = (j: number) => -Math.PI * 0.38 + (j * Math.PI * 0.76) / 14;
      const pt = (a: number, f: number): Vec3 => [
        Math.sin(a) * 0.465 * f,
        -0.24 + Math.cos(a) * 0.58 * f * Math.cos(tilt),
        0.28 + Math.cos(a) * 0.58 * f * Math.sin(tilt) - 0.068 * Math.sin(f * Math.PI),
      ];
      return [
        ...quad([hinge, pt(angle(i), 0.76), pt(angle(i + 1), 0.76), pt(angle(i + 1), 0.09)], base),
        ...quad(
          [pt(angle(i), 0.76), pt(angle(i), 1), pt(angle(i + 1), 1), pt(angle(i + 1), 0.76)],
          i % 2 ? motherOfPearl : base,
        ),
        ...line(
          [pt(angle(i), 0.13), pt(angle(i), 0.63), pt(angle(i), 1)],
          0.03,
          i % 2 ? motherOfPearl : coralRose,
        ),
      ];
    }).flat();
  return [
    ...turn(
      0,
      0,
      [
        [0, 0.38, coastalGranite],
        [0.08, 0.455, sandstoneFlag],
        [0.16, 0.425, seaWaterShallow],
        [0.19, 0.36, seaWaterDeep],
      ],
      18,
    ),
    ...fan(0.085, coralRose),
    ...fan(1.72, motherOfPearl),
    // Luminous iridescent giant sea pearl
    ...ellipsoid([0, 0.035, 0.495], [0.135, 0.135, 0.135], pearlGlowMat, 16),
    // Graceful overflowing fountain water arcs from clam rim
    ...[-1, 1].flatMap((s) =>
      line(
        [
          [s * 0.2, 0.2, 0.28],
          [s * 0.245, 0.25, 0.235],
          [s * 0.295, 0.26, 0.175],
        ],
        0.026,
        seaFoamMat,
      ),
    ),
  ];
}

// ============================================================================
// 10. RIBBONS OF THE REEF / KELP (1x1, h=3)
// ============================================================================
function reefKelp(): Mesh {
  return [
    ...[-0.22, 0.02, 0.21].flatMap((x, i) =>
      ellipsoid(
        [x, (i % 2) * 0.15, 0.105],
        [0.19, 0.17, 0.105],
        i % 2 ? sandstoneFlag : coastalGranite,
        12,
      ),
    ),
    ...ellipsoid([0.1, -0.14, 0.1], [0.11, 0.1, 0.09], coralOrange, 10),
    ...Array.from({ length: 14 }, (_, i) => {
      const a = 2.4 * i;
      const r = 0.09 + (i % 3) * 0.065;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      const z = 0.6 + (i % 5) * 0.12;
      const root: Vec3 = [x * 0.38, y * 0.48, 0.1];
      const mid: Vec3 = [x + 0.04, y + 0.08, z * 0.65];
      const tip: Vec3 = [x * 1.38 - 0.025, y * 1.24 - 0.025, z];
      return [
        ...leaf(root, mid, tip, 0.08, kelpDeep, kelpSun),
        ...line([root, mid, tip], 0.017, kelpDeep),
      ];
    }).flat(),
  ];
}

// ============================================================================
// 11. DRIFTWOOD PIER GATE (2x1, h=4)
// ============================================================================
function pierGate(): Mesh {
  return [
    ...[-0.31, 1.31].flatMap((x) => [
      ...coastalBase(x, 0, 0.17, 0.3),
      // Weathered bark-grained timber dock pilings with coiled manila harbor ropes
      ...cylinder(x, 0, 0.16, 1.48, 0.112, 0.09, 14, weatheredDriftwood),
      ...cylinder(x, 0, 1.47, 1.52, 0.1, 0.085, 14, weatheredBronze),
      ...[0.28, 0.33, 0.38, 1.1, 1.15, 1.2].flatMap((z) =>
        cylinder(x, 0, z, z + 0.032, 0.122, 0.118, 14, manilaRope),
      ),
      // Angled timber knee braces
      ...line(
        [
          [x, 0.075, 0.95],
          [x + (x > 0.5 ? -0.25 : 0.25), 0.075, 1.31],
        ],
        0.072,
        weatheredDriftwood,
      ),
    ]),
    // Heavy weathered cross-beam lintel with sea-glass crest trim & iron brackets
    ...beam([-0.46, 0, 1.335], [1.46, 0, 1.39], 0.2, weatheredDriftwood),
    ...beam([-0.45, 0.095, 1.38], [1.45, 0.095, 1.425], 0.042, seaWaterShallow),
    // Hanging harbor signboard with bronze chains & sea-glass medallion
    ...box([0.2, 0.095, 1.09], [0.8, 0.185, 1.31], castIron),
    ...box([0.24, 0.182, 1.125], [0.76, 0.2, 1.275], seaWaterShallow),
    ...rotateX(
      ellipsoid([0.5, 0.21, 1.2], [0.095, 0.018, 0.052], pearlGlowMat, 10),
      0.1,
      0.21,
      1.2,
    ),
    // Hanging glowing brass wharf lantern tucked under the left brace!
    ...cylinder(-0.08, 0.08, 1.06, 1.24, 0.058, 0.052, 10, lanternWarmGlow),
    ...cylinder(-0.08, 0.08, 1.24, 1.29, 0.072, 0.025, 10, weatheredBronze),
  ];
}

export const OCEAN_MODELS: Readonly<Record<string, () => Mesh>> = {
  'tideglass-reef-small': anemone,
  'tideglass-reef-large': reef,
  'tideglass-reef-wall': seawall,
  'tideglass-reef-roof': shellRoof,
  'tideglass-reef-lighthouse': lighthouse,
  'tideglass-reef-arch': coralArch,
  'tideglass-reef-tail': whaleTail,
  'tideglass-reef-anchor': anchor,
  'tideglass-reef-clam': clam,
  'tideglass-reef-lantern': () => [
    ...turn(
      0,
      0,
      [
        [0, 0.205, coastalGranite],
        [0.105, 0.195, sandstoneFlag],
        [0.21, 0.11, weatheredBronze],
        [0.99, 0.044, castIron],
        [1.06, 0.092, weatheredBronze],
      ],
      14,
    ),
    // Volumetric warm brass-caged breakwater lantern
    ...cylinder(0, 0, 1.06, 1.28, 0.108, 0.102, 12, lanternWarmGlow),
    ...Array.from({ length: 6 }, (_, i) => {
      const a = (i / 6) * Math.PI * 2;
      return beam(
        [Math.cos(a) * 0.115, Math.sin(a) * 0.115, 1.05],
        [Math.cos(a) * 0.11, Math.sin(a) * 0.11, 1.29],
        0.018,
        castIron,
      );
    }).flat(),
    ...turn(
      0,
      0,
      [
        [1.28, 0.135, weatheredBronze],
        [1.36, 0.055, weatheredBronze],
        [1.41, 0.015, weatheredBronze],
      ],
      12,
    ),
    ...[-1, 1].flatMap((s) =>
      line(
        [
          [0, 0, 0.78],
          [0, s * 0.155, 0.955],
          [0, s * 0.14, 1.1],
        ],
        0.028,
        weatheredBronze,
      ),
    ),
  ],
  'tideglass-reef-kelp': reefKelp,
  'tideglass-reef-gate': pierGate,
};
