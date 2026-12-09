import { realtimeLod } from './hifi/kit';
import { beam, box, cylinder, material, PHYSICAL_Z, polygon, quad, rotateZ } from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import { RIDE_CATALOG } from '../../../src/sim/rides/ride-types';
import type { RideCategory } from '../../../src/sim/rides/ride-types';
import type { TrackArt } from '../../../src/render/coaster-art';
import { hash2 } from '../noise';
import { ramp } from '../palette';
import { ellipsoid } from './scenery-themes/landmark-mesh';
import { coasterStationHut } from './hifi/station-hut';

type Rgb = readonly [number, number, number];

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

/** 24-bit weathered painted/metallic solid material with subtle micro-grain (zero flat plastic). */
function weatheredMat(
  rampName: string,
  base: Rgb,
  options: { finish?: Material['finish']; grain?: number; levelBias?: number; seed?: number } = {},
): Material {
  const gAmt = options.grain ?? 14;
  const seed = options.seed ?? 37;
  return material(ramp(rampName), {
    ...(options.finish ? { finish: options.finish } : {}),
    ...(options.levelBias !== undefined ? { levelBias: options.levelBias } : {}),
    rgbShader: ([x, y, z]) => {
      const gx = Math.floor((x + 1) * 38);
      const gy = Math.floor((y + 1) * 38);
      const gz = Math.floor((z / PHYSICAL_Z + 1) * 38);
      const n = (hash2(gx * 19 + gz, gy * 23 - gz, seed) - 0.5) * gAmt;
      return [clampByte(base[0] + n), clampByte(base[1] + n * 0.97), clampByte(base[2] + n * 0.92)];
    },
  });
}

/** Overlapping architectural roof shingles with crisp course shadow lines & per-tile weathering. */
function shingledRoof(rampName: string, base: Rgb, seed = 79): Material {
  return material(ramp(rampName), {
    finish: 'masonry',
    rgbShader: ([x, y, z]) => {
      const course = (z / PHYSICAL_Z) * 20;
      const row = Math.floor(course);
      const fz = course - row;
      const across = (x + y) * 9.5 + (row & 1) * 0.5;
      const col = Math.floor(across);
      const fx = across - col;
      const seam = fz < 0.17 || fx < 0.11;
      const tileVar = (hash2(col, row, seed) - 0.5) * 26;
      const warmShift = (hash2(col, row, seed + 13) - 0.5) * 10;
      const grain = (hash2(Math.floor((x + 1) * 48), Math.floor((y + 1) * 48), seed + 5) - 0.5) * 9;
      const lip = seam ? -34 : fz > 0.8 ? 14 : fz < 0.28 ? -8 : 0;
      return [
        clampByte(base[0] + tileVar + warmShift + grain + lip),
        clampByte(base[1] + tileVar * 0.96 + grain + lip * 0.96),
        clampByte(base[2] + tileVar * 0.9 - warmShift * 0.5 + grain + lip * 0.88),
      ];
    },
  });
}

/** Standing-seam ribbed architectural metal canopy roof with vertical seam grooves & brushed sheen. */
function ribbedMetalRoof(
  rampName: string,
  base: Rgb,
  ribAxis: 'x' | 'y' = 'x',
  seed = 97,
): Material {
  return material(ramp(rampName), {
    finish: 'metal',
    rgbShader: ([x, y, z]) => {
      const coord = ribAxis === 'x' ? x : y;
      const rib = (coord + 2) * 6.5;
      const col = Math.floor(rib);
      const f = rib - col;
      const seam = f < 0.13 ? -30 : f < 0.24 ? 18 : f > 0.88 ? -12 : 0;
      const panelVar = (hash2(col, Math.floor((z / PHYSICAL_Z) * 3), seed) - 0.5) * 16;
      const brush =
        (hash2(Math.floor((x + 1) * 44), Math.floor((y + 1) * 44), seed + 11) - 0.5) * 10;
      const d = seam + panelVar + brush;
      return [clampByte(base[0] + d), clampByte(base[1] + d * 0.98), clampByte(base[2] + d * 0.95)];
    },
  });
}

// --- Harmonized 24-bit Architectural Materials (matching PR #340 earthy miniature standard) ---

const WROUGHT_IRON = weatheredMat('steel', [58, 64, 76], { finish: 'metal', grain: 12, seed: 11 });
const RIVETED_STEEL = weatheredMat('steel', [108, 118, 130], {
  finish: 'metal',
  grain: 16,
  seed: 13,
});
const ANTIQUE_BRASS = weatheredMat('animal-gold', [182, 146, 74], {
  finish: 'metal',
  grain: 14,
  seed: 19,
});
const BURNISHED_COPPER = weatheredMat('orange', [168, 102, 66], {
  finish: 'metal',
  grain: 16,
  seed: 23,
});
const PATINA_VERDIGRIS = weatheredMat('signal', [74, 120, 110], {
  finish: 'metal',
  grain: 18,
  seed: 29,
});
const CREAM_TRIM = weatheredMat('animal-ivory', [192, 182, 160], {
  finish: 'wood',
  grain: 12,
  seed: 31,
});
const WOOD_TIMBER = weatheredMat('timber', [152, 112, 72], {
  finish: 'wood',
  grain: 18,
  seed: 41,
});
const WALNUT_DARK = weatheredMat('wood', [96, 62, 42], { finish: 'wood', grain: 16, seed: 43 });
const STONE_DRESSED = weatheredMat('stone', [158, 152, 138], {
  finish: 'masonry',
  grain: 18,
  seed: 47,
});
const STONE_DARK = weatheredMat('stone', [114, 112, 106], {
  finish: 'masonry',
  grain: 16,
  seed: 53,
});
const HERITAGE_CRIMSON = weatheredMat('red', [148, 56, 50], {
  finish: 'paint',
  grain: 14,
  seed: 59,
});
const HERITAGE_GREEN = weatheredMat('green', [58, 96, 62], {
  finish: 'paint',
  grain: 14,
  seed: 61,
});
const HERITAGE_NAVY = weatheredMat('blue', [58, 80, 112], {
  finish: 'paint',
  grain: 14,
  seed: 67,
});
const HERITAGE_RUST = weatheredMat('orange', [158, 86, 52], {
  finish: 'paint',
  grain: 14,
  seed: 71,
});
const SAFETY_OCHRE = weatheredMat('animal-gold', [194, 156, 72], {
  finish: 'masonry',
  grain: 14,
  seed: 73,
});
const GLOOM = material(ramp('gloom'), { fixedLevel: 1 });
const WARM_BULB = material(ramp('yellow'), { fixedLevel: 4 });
const EMERALD_BULB = material(ramp('green'), { fixedLevel: 4 });
const SIGN_LETTER = material(ramp('animal-ivory'), { fixedLevel: 4 });
const FLOWER_RED = weatheredMat('red', [176, 68, 58], { grain: 12, seed: 83 });
const FLOWER_GOLD = weatheredMat('yellow', [204, 166, 66], { grain: 12, seed: 89 });

/** Coursed heritage brick wall with recessed cool mortar & warm brick variation. */
const BRICK_WALL = material(ramp('brick'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const course = (z / PHYSICAL_Z) * 18;
    const row = Math.floor(course);
    const fz = course - row;
    const along = (x + y) * 7.5 + (row & 1) * 0.5;
    const col = Math.floor(along);
    const fx = along - col;
    if (fz < 0.16 || fx < 0.1) return [88, 76, 74];
    const tone = (hash2(col, row, 23) - 0.5) * 28;
    const warm = (hash2(col, row, 67) - 0.5) * 14;
    const lip = fz > 0.84 ? 12 : fz < 0.25 ? -9 : 0;
    return [
      clampByte(148 + tone + warm + lip),
      clampByte(78 + tone * 0.85 + lip * 0.9),
      clampByte(60 + tone * 0.7 - warm * 0.4 + lip * 0.8),
    ];
  },
});

/** Dressed ashlar limestone wall with staggered joints & subtle block relief. */
const STONE_WALL = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const course = (z / PHYSICAL_Z) * 13;
    const row = Math.floor(course);
    const fz = course - row;
    const along = (x + y) * 5.2 + (row & 1) * 0.5;
    const col = Math.floor(along);
    const fx = along - col;
    if (fz < 0.14 || fx < 0.09) return [96, 96, 98];
    const blockVar = (hash2(col, row, 31) - 0.5) * 24;
    const lip = fz > 0.85 ? 12 : fz < 0.24 ? -8 : 0;
    return [
      clampByte(154 + blockVar + lip),
      clampByte(148 + blockVar * 0.96 + lip),
      clampByte(136 + blockVar * 0.9 + lip * 0.9),
    ];
  },
});

/** Weathered vertical cedar lodge timber wall with crisp board grooves & grain. */
const TIMBER_WALL = material(ramp('wood'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const board = (x + y + 2) * 10;
    const col = Math.floor(board);
    const frac = board - col;
    const grain = (hash2(Math.floor(board * 3), Math.floor((z / PHYSICAL_Z) * 24), 47) - 0.5) * 16;
    const plankVar = (hash2(col, 3, 53) - 0.5) * 18;
    const seam = frac < 0.13 ? -34 : frac < 0.23 ? 10 : 0;
    const d = grain + plankVar + seam;
    return [clampByte(132 + d), clampByte(90 + d * 0.85), clampByte(56 + d * 0.7)];
  },
});

/** Overlapping warm painted cream clapboard siding with crisp lap shadows. */
const CLAPBOARD_WALL = material(ramp('animal-ivory'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const course = (z / PHYSICAL_Z) * 18;
    const row = Math.floor(course);
    const frac = course - row;
    const grain = (hash2(Math.floor((x + y + 2) * 26), row * 3, 17) - 0.5) * 12;
    const plankVar = (hash2(row, 7, 19) - 0.5) * 12;
    const lap = frac < 0.17 ? -30 : frac < 0.28 ? -8 : frac > 0.82 ? 12 : 0;
    const d = grain + plankVar + lap;
    return [clampByte(188 + d), clampByte(178 + d * 0.96), clampByte(156 + d * 0.9)];
  },
});

/** Weathered timber plank boarding deck (running lengthwise along X with cross plank seams). */
const TIMBER_DECK = material(ramp('timber'), {
  finish: 'wood',
  rgbShader: ([x, y]) => {
    const plank = (y + 2) * 16;
    const row = Math.floor(plank);
    const fy = plank - row;
    const joint = ((x + 2) * 2.2 + (row & 1) * 0.5) % 1;
    const grain = (hash2(Math.floor((x + 2) * 32), Math.floor(plank * 2), 61) - 0.5) * 16;
    const boardVar = (hash2(row, Math.floor((x + 2) * 2.2), 67) - 0.5) * 18;
    const gap = fy < 0.15 || joint < 0.04 ? -32 : fy > 0.84 ? 10 : 0;
    const d = grain + boardVar + gap;
    return [clampByte(152 + d), clampByte(116 + d * 0.88), clampByte(78 + d * 0.72)];
  },
});

/** Coursed warm flagstone / slate station platform deck. */
const SLATE_DECK = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, y]) => {
    const row = Math.floor((y + 2) * 9);
    const fy = (y + 2) * 9 - row;
    const col = Math.floor((x + 2) * 6 + (row & 1) * 0.5);
    const fx = (x + 2) * 6 + (row & 1) * 0.5 - col;
    const mortar = fy < 0.12 || fx < 0.1;
    const tileVar = (hash2(col, row, 71) - 0.5) * 22;
    const grit = (hash2(Math.floor((x + 2) * 44), Math.floor((y + 2) * 44), 73) - 0.5) * 12;
    const d = mortar ? -28 : tileVar + grit + (fy > 0.86 ? 8 : 0);
    return [clampByte(144 + d), clampByte(139 + d * 0.98), clampByte(128 + d * 0.94)];
  },
});

/** Deep recessed ticket/attendant booth window with warm amber interior glow & subtle sky reflection. */
const WARM_BOOTH_GLASS = material(ramp('glass'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const lz = z / PHYSICAL_Z;
    const diag = ((x + y + 2) * 5.2 + lz * 4.2) % 1;
    const glint = diag > 0.22 && diag < 0.35 ? 1 : diag > 0.39 && diag < 0.44 ? 0.45 : 0;
    // Warm cozy lantern light visible inside the lower half of the recessed ticket booth
    const warmInterior = Math.max(0, Math.min(1, (0.37 - lz) * 7.5));
    const r = 34 + warmInterior * 88 + glint * 56;
    const g = 46 + warmInterior * 62 + glint * 66;
    const b = 64 + warmInterior * 18 + glint * 78;
    return [clampByte(r), clampByte(g), clampByte(b)];
  },
});

/** Sunlit Victorian conservatory ribbed glass for the Glass Pavilion station. */
const CONSERVATORY_GLASS = material(ramp('glass'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const diag = ((x + y + 2) * 4.5 + (z / PHYSICAL_Z) * 4.0) % 1;
    const glint = diag > 0.18 && diag < 0.32 ? 28 : diag > 0.38 && diag < 0.46 ? 12 : 0;
    const grit = (hash2(Math.floor((x + 1) * 32), Math.floor((y + 1) * 32), 83) - 0.5) * 10;
    return [
      clampByte(108 + glint + grit),
      clampByte(142 + glint * 1.1 + grit),
      clampByte(164 + glint * 1.15 + grit),
    ];
  },
});

// Pre-built harmonized roofs
const ROOF_CRIMSON = shingledRoof('red', [152, 62, 54], 79);
const ROOF_EVERGREEN = shingledRoof('green', [62, 102, 66], 83);
const ROOF_CEDAR = shingledRoof('wood', [152, 98, 60], 89);
const ROOF_NAVY_SHINGLE = shingledRoof('blue', [64, 88, 118], 97);
const ROOF_RUST_METAL = ribbedMetalRoof('orange', [154, 88, 56], 'y', 101);
const ROOF_COPPER_METAL = ribbedMetalRoof('orange', [164, 100, 62], 'x', 103);
const ROOF_VERDIGRIS_METAL = ribbedMetalRoof('signal', [76, 120, 110], 'x', 107);

// Coaster station canopy roofs (along X track axis)
const STATION_ROOF_WOOD = shingledRoof('brick', [152, 82, 56], 109);
const STATION_ROOF_STEEL = ribbedMetalRoof('blue', [68, 94, 126], 'x', 113);
const STATION_ROOF_SUSPENDED = ribbedMetalRoof('purple', [92, 78, 108], 'x', 127);
const STATION_ROOF_JUNIOR = shingledRoof('green', [68, 106, 70], 131);
const STATION_ROOF_SINGLE = ribbedMetalRoof('signal', [74, 116, 106], 'x', 137);
const STATION_ROOF_TROUGH = shingledRoof('blue', [70, 98, 122], 139);

interface StationCanopyTheme {
  deck: Material;
  roof: Material;
  column: Material;
  truss: Material;
  valanceA: Material;
  valanceB: Material;
  rail: Material;
  ridge: Material;
  eaveZ: number;
  ridgeZ: number;
}

const COASTER_STATION_THEMES: Record<TrackArt, StationCanopyTheme> = {
  wood: {
    deck: TIMBER_DECK,
    roof: STATION_ROOF_WOOD,
    column: WALNUT_DARK,
    truss: WOOD_TIMBER,
    valanceA: WALNUT_DARK,
    valanceB: CREAM_TRIM,
    rail: WOOD_TIMBER,
    ridge: ANTIQUE_BRASS,
    eaveZ: 0.355,
    ridgeZ: 0.49,
  },
  steel: {
    deck: SLATE_DECK,
    roof: STATION_ROOF_STEEL,
    column: CREAM_TRIM,
    truss: WROUGHT_IRON,
    valanceA: HERITAGE_CRIMSON,
    valanceB: CREAM_TRIM,
    rail: WROUGHT_IRON,
    ridge: ANTIQUE_BRASS,
    eaveZ: 0.355,
    ridgeZ: 0.49,
  },
  suspended: {
    deck: SLATE_DECK,
    roof: STATION_ROOF_SUSPENDED,
    column: WROUGHT_IRON,
    truss: RIVETED_STEEL,
    valanceA: HERITAGE_NAVY,
    valanceB: ANTIQUE_BRASS,
    rail: WROUGHT_IRON,
    ridge: ANTIQUE_BRASS,
    eaveZ: 0.375,
    ridgeZ: 0.505,
  },
  junior: {
    deck: TIMBER_DECK,
    roof: STATION_ROOF_JUNIOR,
    column: CREAM_TRIM,
    truss: WOOD_TIMBER,
    valanceA: HERITAGE_CRIMSON,
    valanceB: CREAM_TRIM,
    rail: WOOD_TIMBER,
    ridge: ANTIQUE_BRASS,
    eaveZ: 0.355,
    ridgeZ: 0.49,
  },
  'single-rail': {
    deck: SLATE_DECK,
    roof: STATION_ROOF_SINGLE,
    column: RIVETED_STEEL,
    truss: WROUGHT_IRON,
    valanceA: PATINA_VERDIGRIS,
    valanceB: CREAM_TRIM,
    rail: WROUGHT_IRON,
    ridge: ANTIQUE_BRASS,
    eaveZ: 0.355,
    ridgeZ: 0.49,
  },
  trough: {
    deck: TIMBER_DECK,
    roof: STATION_ROOF_TROUGH,
    column: WOOD_TIMBER,
    truss: WALNUT_DARK,
    valanceA: HERITAGE_NAVY,
    valanceB: CREAM_TRIM,
    rail: WOOD_TIMBER,
    ridge: BURNISHED_COPPER,
    eaveZ: 0.355,
    ridgeZ: 0.49,
  },
};

/**
 * Architectural coaster & tracked-ride station platform and canopy for one tile (x in [-0.5, 0.5]).
 * Tiles seamlessly end-to-end into a continuous theme-park station house with weathered timber/slate
 * boarding decks, subtle safety edge, trackside air-gate dividers, perimeter railings, braced columns,
 * ribbed/shingled pitched roof, scalloped fascia valances, and warm hanging eaves lanterns.
 */
export function coasterStationPlatformMesh(art: TrackArt): Mesh {
  const theme = COASTER_STATION_THEMES[art] ?? COASTER_STATION_THEMES.steel;
  const out: Mesh = [];
  const eave = theme.eaveZ;
  const ridge = theme.ridgeZ;
  const roofW = 0.445;

  for (const side of [-1, 1]) {
    const inner = side * 0.135;
    const outer = side * 0.375;
    const minY = Math.min(inner, outer);
    const maxY = Math.max(inner, outer);
    const safeA = side * 0.135;
    const safeB = side * 0.165;

    // 1. Stepped dressed-stone platform foundation + weathered plank/flagstone boarding deck
    out.push(
      ...box([-0.5, minY, -0.02], [0.5, maxY, 0.032], STONE_DARK),
      ...box([-0.5, minY, 0.032], [0.5, maxY, 0.062], theme.deck),
      // Outer coping lip molding along the platform edge
      ...box(
        [-0.5, side > 0 ? outer - 0.028 : outer, 0.032],
        [0.5, side > 0 ? outer + 0.008 : outer + 0.028, 0.066],
        STONE_DRESSED,
      ),
      // Subtle weathered ochre safety edge strip along trackside boarding lip
      ...box(
        [-0.5, Math.min(safeA, safeB), 0.06],
        [0.5, Math.max(safeA, safeB), 0.068],
        SAFETY_OCHRE,
      ),
    );

    // 2. Trackside boarding air-gate dividers (miniature stanchions + swinging gate bars)
    const gateY = side * 0.18;
    for (const gx of [-0.46, -0.02, 0.46]) {
      out.push(
        ...box([gx - 0.015, gateY - 0.015, 0.062], [gx + 0.015, gateY + 0.015, 0.16], WROUGHT_IRON),
        ...box(
          [gx - 0.018, gateY - 0.018, 0.156],
          [gx + 0.018, gateY + 0.018, 0.17],
          ANTIQUE_BRASS,
        ),
      );
    }
    for (const [x0, x1] of [
      [-0.43, -0.05],
      [0.01, 0.43],
    ] as const) {
      out.push(
        ...beam([x0, gateY, 0.142], [x1, gateY, 0.142], 0.014, ANTIQUE_BRASS),
        ...beam([x0, gateY, 0.098], [x1, gateY, 0.098], 0.012, WROUGHT_IRON),
      );
    }

    // 3. Outer station perimeter railing (handrail, mid-rail & vertical balusters between columns)
    const railY = side * 0.355;
    out.push(
      ...beam([-0.42, railY, 0.165], [0.42, railY, 0.165], 0.018, theme.rail),
      ...beam([-0.42, railY, 0.105], [0.42, railY, 0.105], 0.012, theme.rail),
    );
    for (const bx of [-0.26, -0.09, 0.09, 0.26]) {
      out.push(
        ...box([bx - 0.01, railY - 0.01, 0.062], [bx + 0.01, railY + 0.01, 0.165], theme.rail),
      );
    }

    // 4. Sculpted structural columns with stone plinths, capitals & 45-degree knee braces
    const colY = side * 0.34;
    for (const cx of [-0.43, 0.43]) {
      out.push(
        ...box([cx - 0.036, colY - 0.036, 0.062], [cx + 0.036, colY + 0.036, 0.105], STONE_DRESSED),
        ...box(
          [cx - 0.025, colY - 0.025, 0.105],
          [cx + 0.025, colY + 0.025, eave + 0.005],
          theme.column,
        ),
        ...box(
          [cx - 0.034, colY - 0.034, eave - 0.035],
          [cx + 0.034, colY + 0.034, eave + 0.005],
          theme.truss,
        ),
        // Longitudinal diagonal knee brace under the eaves beam
        ...beam(
          [cx, colY, eave - 0.1],
          [cx - Math.sign(cx) * 0.12, colY, eave - 0.015],
          0.018,
          theme.truss,
        ),
        // Transverse diagonal knee brace supporting the canopy roof rafter
        ...beam([cx, colY, eave - 0.085], [cx, side * 0.2, eave + 0.04], 0.018, theme.truss),
      );
    }

    // Longitudinal eaves girder beam & warm hanging station lantern under center bay
    out.push(
      ...beam([-0.5, colY, eave - 0.015], [0.5, colY, eave - 0.015], 0.03, theme.truss),
      ...box(
        [-0.016, side * 0.275 - 0.016, eave - 0.045],
        [0.016, side * 0.275 + 0.016, eave - 0.005],
        WARM_BULB,
      ),
      ...box(
        [-0.022, side * 0.275 - 0.022, eave - 0.008],
        [0.022, side * 0.275 + 0.022, eave + 0.008],
        WROUGHT_IRON,
      ),
    );

    // 5. Pitched 24-bit textured canopy roof slope + raised rafters + eaves fascia + scalloped valance
    const yEave = side * roofW;
    out.push(
      ...quad(
        side < 0
          ? [
              [-0.5, yEave, eave],
              [0.5, yEave, eave],
              [0.5, 0, ridge],
              [-0.5, 0, ridge],
            ]
          : [
              [-0.5, yEave, eave],
              [-0.5, 0, ridge],
              [0.5, 0, ridge],
              [0.5, yEave, eave],
            ],
        theme.roof,
      ),
      // Molded eaves gutter / fascia trim beam
      ...beam([-0.5, yEave, eave - 0.012], [0.5, yEave, eave - 0.012], 0.028, theme.valanceA),
      ...beam([-0.5, yEave, eave + 0.004], [0.5, yEave, eave + 0.004], 0.014, theme.ridge),
    );
    // Raised structural roof rafters along the slope
    for (const rx of [-0.46, 0, 0.46]) {
      out.push(...beam([rx, yEave, eave + 0.005], [rx, 0, ridge + 0.004], 0.018, theme.truss));
    }
    // Decorative scalloped valance pendants hanging cleanly under the eaves
    for (let i = 0; i < 6; i++) {
      const x0 = -0.5 + i / 6;
      const x1 = -0.5 + (i + 1) / 6;
      const xm = (x0 + x1) * 0.5;
      out.push(
        ...polygon(
          [
            [x0, yEave, eave - 0.018],
            [x0 + 0.02, yEave, eave - 0.048],
            [xm, yEave, eave - 0.056],
            [x1 - 0.02, yEave, eave - 0.048],
            [x1, yEave, eave - 0.018],
          ],
          i % 2 === 0 ? theme.valanceA : theme.valanceB,
        ),
      );
    }
  }

  // Sculpted ridge cap beam & subtle ridge cresting finials along X
  out.push(...beam([-0.5, 0, ridge + 0.006], [0.5, 0, ridge + 0.006], 0.032, theme.ridge));
  for (const fx of [-0.33, 0, 0.33]) {
    out.push(
      ...box([fx - 0.014, -0.014, ridge + 0.016], [fx + 0.014, 0.014, ridge + 0.036], theme.ridge),
    );
  }

  return out;
}

interface CategorySpec {
  wall: Material;
  post: Material;
  trim: Material;
  roof: Material;
  shutter?: Material;
  valanceA: Material;
  valanceB: Material;
  sign: Material;
  deck: Material;
  styleKind: 'victorian' | 'industrial' | 'timber' | 'railway' | 'nautical';
}

const CATEGORY_STYLE: Record<string, CategorySpec> = {
  gentle: {
    wall: BRICK_WALL,
    post: CREAM_TRIM,
    trim: STONE_DRESSED,
    roof: ROOF_CRIMSON,
    shutter: HERITAGE_CRIMSON,
    valanceA: HERITAGE_CRIMSON,
    valanceB: CREAM_TRIM,
    sign: HERITAGE_CRIMSON,
    deck: TIMBER_DECK,
    styleKind: 'victorian',
  },
  thrill: {
    wall: STONE_WALL,
    post: WROUGHT_IRON,
    trim: RIVETED_STEEL,
    roof: ROOF_RUST_METAL,
    valanceA: WROUGHT_IRON,
    valanceB: HERITAGE_RUST,
    sign: HERITAGE_NAVY,
    deck: SLATE_DECK,
    styleKind: 'industrial',
  },
  coaster: {
    wall: TIMBER_WALL,
    post: WALNUT_DARK,
    trim: WOOD_TIMBER,
    roof: ROOF_CEDAR,
    shutter: WALNUT_DARK,
    valanceA: WALNUT_DARK,
    valanceB: CREAM_TRIM,
    sign: WALNUT_DARK,
    deck: TIMBER_DECK,
    styleKind: 'timber',
  },
  transport: {
    wall: BRICK_WALL,
    post: CREAM_TRIM,
    trim: STONE_DRESSED,
    roof: ROOF_NAVY_SHINGLE,
    shutter: HERITAGE_NAVY,
    valanceA: HERITAGE_NAVY,
    valanceB: CREAM_TRIM,
    sign: HERITAGE_NAVY,
    deck: SLATE_DECK,
    styleKind: 'railway',
  },
  water: {
    wall: CLAPBOARD_WALL,
    post: CREAM_TRIM,
    trim: WOOD_TIMBER,
    roof: ROOF_NAVY_SHINGLE,
    valanceA: HERITAGE_NAVY,
    valanceB: CREAM_TRIM,
    sign: HERITAGE_NAVY,
    deck: TIMBER_DECK,
    styleKind: 'nautical',
  },
};

export const STATION_CATEGORIES = Array.from(
  new Set(
    Object.values(RIDE_CATALOG)
      .map((ride) => ride.category)
      .filter((category) => !['shop', 'stall', 'facility'].includes(category)),
  ),
) as RideCategory[];

function arch(x: number, y: number, spring: number, radius: number): Vec3[] {
  return Array.from({ length: 9 }, (_, i) => {
    const a = (i * Math.PI) / 8;
    return [x + Math.cos(a) * radius, y, spring + Math.sin(a) * radius];
  });
}

/** Recessed ticket/attendant booth arched window with warm interior depth, muntins & flower box. */
function archedWindow(y: number, frameMat: Material, shutterMat?: Material): Mesh {
  const spring = 0.355;
  const rim = arch(0, y, spring, 0.12);
  const pane = arch(0, y + 0.006, spring, 0.09);
  const out: Mesh = [
    ...polygon([[0.12, y, 0.235], ...rim, [-0.12, y, 0.235]], frameMat),
    ...polygon([[0.09, y + 0.006, 0.258], ...pane, [-0.09, y + 0.006, 0.258]], WARM_BOOTH_GLASS),
    // Projecting carved stone sill & ticket counter ledge
    ...box([-0.14, y - 0.014, 0.228], [0.14, y + 0.032, 0.26], frameMat),
    // Fine cream window muntin crossbars
    ...box([-0.007, y + 0.004, 0.258], [0.007, y + 0.014, 0.442], CREAM_TRIM),
    ...box([-0.088, y + 0.004, 0.338], [0.088, y + 0.014, 0.352], CREAM_TRIM),
  ];
  if (shutterMat) {
    out.push(
      ...box([-0.168, y - 0.004, 0.258], [-0.12, y + 0.016, 0.425], shutterMat),
      ...box([0.12, y - 0.004, 0.258], [0.168, y + 0.016, 0.425], shutterMat),
      // Miniature timber flower box with lush foliage & warm blossoms
      ...box([-0.112, y + 0.012, 0.192], [0.112, y + 0.044, 0.232], WALNUT_DARK),
      ...box([-0.098, y + 0.016, 0.232], [0.098, y + 0.042, 0.256], HERITAGE_GREEN),
      ...box([-0.075, y + 0.02, 0.252], [-0.045, y + 0.038, 0.272], FLOWER_RED),
      ...box([0.045, y + 0.02, 0.252], [0.075, y + 0.038, 0.272], FLOWER_GOLD),
    );
  }
  return out;
}

/** Circular antique-brass nautical porthole window for water ride stations. */
function portholeWindow(y: number): Mesh {
  const cx = 0;
  const cz = 0.34;
  const outer = Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2;
    return [cx + Math.cos(a) * 0.11, y + 0.005, cz + Math.sin(a) * 0.11] as Vec3;
  });
  const inner = Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2;
    return [cx + Math.cos(a) * 0.078, y + 0.01, cz + Math.sin(a) * 0.078] as Vec3;
  });
  return [
    ...polygon(outer, ANTIQUE_BRASS),
    ...polygon(inner, WARM_BOOTH_GLASS),
    ...box([-0.075, y + 0.008, cz - 0.008], [0.075, y + 0.016, cz + 0.008], ANTIQUE_BRASS),
    ...box([-0.008, y + 0.008, cz - 0.075], [0.008, y + 0.016, cz + 0.075], ANTIQUE_BRASS),
  ];
}

/** Compact wall-mounted antique-iron station carriage lantern sconce. */
function wallLantern(x: number, y: number, z: number, glowMat: Material): Mesh {
  return [
    ...box([x - 0.012, y - 0.014, z - 0.018], [x + 0.012, y + 0.024, z], WROUGHT_IRON),
    ...cylinder(x, y + 0.024, z - 0.012, z + 0.038, 0.018, 0.022, 6, glowMat),
    ...cylinder(x, y + 0.024, z + 0.038, z + 0.058, 0.028, 0.006, 6, WROUGHT_IRON),
  ];
}

/** Visible antique-brass turnstile (entrance) or twin swinging half-gates (exit) near the front threshold. */
function stationAirGate(part: 'entrance' | 'exit', railMat: Material): Mesh {
  const out: Mesh = [];
  // Position turnstile forward toward the +y/+x camera-facing threshold so it reads crisply at 2.5x!
  const ty = 0.14;
  for (const sx of [-1, 1]) {
    const px = sx * 0.145;
    out.push(
      ...box([px - 0.018, ty - 0.032, 0.062], [px + 0.018, ty + 0.032, 0.255], WROUGHT_IRON),
      ...box([px - 0.024, ty - 0.024, 0.252], [px + 0.024, ty + 0.024, 0.278], ANTIQUE_BRASS),
    );
  }
  if (part === 'entrance') {
    // Classic three-arm brass rotary turnstile hub & gleaming barrier bars
    out.push(
      ...cylinder(-0.12, ty, 0.17, 0.235, 0.032, 0.032, 6, ANTIQUE_BRASS),
      ...beam([-0.12, ty, 0.21], [0.095, ty + 0.055, 0.21], 0.018, railMat),
      ...beam([-0.12, ty, 0.21], [0.065, ty - 0.075, 0.21], 0.018, railMat),
      ...beam([0.135, ty, 0.21], [0.05, ty + 0.01, 0.21], 0.016, railMat),
    );
  } else {
    // Twin one-way paneled iron & brass swinging exit half-gates
    out.push(
      ...box([-0.132, ty - 0.012, 0.11], [-0.022, ty + 0.012, 0.225], WROUGHT_IRON),
      ...box([0.022, ty - 0.012, 0.11], [0.132, ty + 0.012, 0.225], WROUGHT_IRON),
      ...beam([-0.132, ty, 0.225], [-0.022, ty, 0.225], 0.016, railMat),
      ...beam([0.022, ty, 0.225], [0.132, ty, 0.225], 0.016, railMat),
    );
  }
  return out;
}

/** Crisp 4x5 pixel glyphs with clean open counters so IN and OUT read clearly at both 1x and 2.5x. */
const GLYPHS: Record<'I' | 'N' | 'O' | 'U' | 'T', readonly number[]> = {
  I: [0b111, 0b010, 0b010, 0b010, 0b111],
  N: [0b1001, 0b1101, 0b1011, 0b1001, 0b1001],
  O: [0b111, 0b101, 0b101, 0b101, 0b111],
  U: [0b101, 0b101, 0b101, 0b101, 0b111],
  T: [0b111, 0b010, 0b010, 0b010, 0b010],
};

const GLYPH_WIDTH: Record<'I' | 'N' | 'O' | 'U' | 'T', number> = {
  I: 3,
  N: 4,
  O: 3,
  U: 3,
  T: 3,
};

/** Refined miniature antique-bronze & charcoal entrance/exit arch signboard. */
function marquee(part: 'entrance' | 'exit', color: Material, y = 0.358, zBottom = 0.52): Mesh {
  const spacing = 0.022;
  const text = part === 'entrance' ? (['I', 'N'] as const) : (['O', 'U', 'T'] as const);
  const totalCols = text.reduce((sum, ch) => sum + GLYPH_WIDTH[ch], 0) + (text.length - 1) * 1.5;
  const zTop = zBottom + 0.135;
  const bulbMat = part === 'entrance' ? WARM_BULB : EMERALD_BULB;
  const mesh: Mesh = [
    // Slim molded antique-brass lower & upper cornice frames
    ...box([-0.238, y - 0.006, zBottom - 0.012], [0.238, y + 0.038, zBottom], ANTIQUE_BRASS),
    ...box([-0.238, y - 0.006, zTop], [0.238, y + 0.038, zTop + 0.012], ANTIQUE_BRASS),
    ...box([-0.234, y, zBottom], [0.234, y + 0.034, zTop], color),
    // Recessed charcoal signboard face
    ...box([-0.214, y + 0.033, zBottom + 0.012], [0.214, y + 0.04, zTop - 0.012], GLOOM),
  ];
  // Delicate corner carriage bulbs framing the placard
  for (const x of [-0.188, 0.188]) {
    for (const dz of [0.036, 0.098]) {
      mesh.push(
        ...box(
          [x - 0.012, y + 0.039, zBottom + dz - 0.011],
          [x + 0.012, y + 0.047, zBottom + dz + 0.011],
          bulbMat,
        ),
      );
    }
  }
  let cursor = -totalCols / 2;
  for (const letter of text) {
    const cols = GLYPH_WIDTH[letter];
    GLYPHS[letter].forEach((mask, row) => {
      for (let col = 0; col < cols; col++) {
        if (!(mask & (1 << (cols - 1 - col)))) continue;
        const x = (cursor + col) * spacing;
        const z = zBottom + 0.094 - row * 0.016;
        mesh.push(
          ...box([x, y + 0.04, z], [x + spacing * 0.92, y + 0.047, z + 0.015], SIGN_LETTER),
        );
      }
    });
    cursor += cols + 1.5;
  }
  return mesh;
}

/**
 * Charming miniature theme-park gatehouse for each ride category: stepped stone plinth, weathered
 * plank/slate walk-through deck, visible brass turnstile, shadowed arch ceiling, 24-bit textured
 * brick/stone/timber/clapboard walls, recessed warm-lit attendant windows, overhanging shingled or
 * ribbed metal pitched roof with scalloped valances, antique-bronze ridge & crisp IN/OUT signage.
 * Sized strictly within RIDE_HUT_SPRITE_BOUNDS (width <= 64, anchor.y <= 48, bottom <= 16).
 */
export function stationHutMesh(category: RideCategory, part: 'entrance' | 'exit'): Mesh {
  if (category === 'coaster') return realtimeLod(coasterStationHut(part), 2600);
  const spec = CATEGORY_STYLE[category] ?? CATEGORY_STYLE.gentle;
  const roof = part === 'exit' ? ROOF_EVERGREEN : spec.roof;
  const valanceA = part === 'exit' ? HERITAGE_GREEN : spec.valanceA;
  const sign = marquee(part, part === 'exit' ? HERITAGE_GREEN : spec.sign);
  const lampGlow = part === 'entrance' ? WARM_BULB : EMERALD_BULB;

  const mesh: Mesh = [
    // Stepped dressed-stone plinth + weathered plank/slate walk-through deck
    ...box([-0.405, -0.395, 0], [0.405, 0.395, 0.032], STONE_DARK),
    ...box([-0.38, -0.37, 0.032], [0.38, 0.37, 0.058], STONE_DRESSED),
    ...box([-0.31, -0.35, 0.058], [0.31, 0.35, 0.068], spec.deck),
    // Carved threshold sills & visible front turnstile / swinging exit half-gates
    ...box([-0.185, -0.358, 0.058], [0.185, -0.308, 0.072], STONE_DRESSED),
    ...box([-0.185, 0.308, 0.058], [0.185, 0.358, 0.072], STONE_DRESSED),
    ...stationAirGate(part, spec.styleKind === 'industrial' ? RIVETED_STEEL : ANTIQUE_BRASS),

    // Deep shadowed interior archway ceiling soffit (gives real depth inside the gatehouse!)
    ...box([-0.18, -0.33, 0.51], [0.18, 0.33, 0.56], GLOOM),

    // Flanking masonry/timber gatehouse walls
    ...box([-0.355, -0.34, 0.058], [-0.175, 0.34, 0.565], spec.wall),
    ...box([0.175, -0.34, 0.058], [0.355, 0.34, 0.565], spec.wall),

    // Molded lower plinth wainscot & upper cornice belt along side walls
    ...box([-0.368, -0.35, 0.058], [-0.345, 0.35, 0.125], spec.trim),
    ...box([0.345, -0.35, 0.058], [0.368, 0.35, 0.125], spec.trim),
    ...box([-0.372, -0.355, 0.53], [-0.342, 0.355, 0.57], spec.post),
    ...box([0.342, -0.355, 0.53], [0.372, 0.355, 0.57], spec.post),

    // Side ticket/attendant windows tailored to category character
    ...(spec.styleKind === 'nautical'
      ? [
          ...rotateZ(portholeWindow(0.355), Math.PI / 2),
          ...rotateZ(portholeWindow(0.355), -Math.PI / 2),
        ]
      : [
          ...rotateZ(
            archedWindow(
              0.355,
              spec.trim,
              part === 'exit' && spec.shutter ? HERITAGE_GREEN : spec.shutter,
            ),
            Math.PI / 2,
          ),
          ...rotateZ(
            archedWindow(
              0.355,
              spec.trim,
              part === 'exit' && spec.shutter ? HERITAGE_GREEN : spec.shutter,
            ),
            -Math.PI / 2,
          ),
        ]),

    // Refined illuminated IN / OUT marquees on both front and back gables
    ...sign,
    ...rotateZ(sign, Math.PI),
  ];

  // Front (+y) and back (-y) arched portals, corner quoins/pilasters, gable trusses, and sconces.
  for (const ySign of [-1, 1]) {
    const y = ySign * 0.342;
    const opening = arch(0, y, 0.34, 0.175);
    const trimArch = arch(0, ySign * 0.354, 0.34, 0.214);
    const innerArch = arch(0, ySign * 0.354, 0.34, 0.175);

    for (let i = 0; i < opening.length - 1; i++) {
      const [a, b] = [opening[i]!, opening[i + 1]!];
      const voussoirMat = i === 3 || i === 4 ? CREAM_TRIM : i % 2 === 0 ? spec.trim : spec.post;
      mesh.push(
        ...quad([a, b, [b[0], y, 0.565], [a[0], y, 0.565]], spec.wall),
        ...quad([innerArch[i]!, innerArch[i + 1]!, trimArch[i + 1]!, trimArch[i]!], voussoirMat),
      );
    }

    // Gable pediment triangle + exposed gable king-post timber trusses
    mesh.push(
      ...polygon(
        [
          [-0.355, y, 0.565],
          [0.355, y, 0.565],
          [0, y, 0.85],
        ],
        spec.styleKind === 'timber' ? WALNUT_DARK : CREAM_TRIM,
      ),
      ...beam([0, ySign * 0.352, 0.66], [0, ySign * 0.352, 0.845], 0.024, spec.trim),
      ...beam([-0.24, ySign * 0.352, 0.57], [0, ySign * 0.352, 0.775], 0.02, spec.trim),
      ...beam([0.24, ySign * 0.352, 0.57], [0, ySign * 0.352, 0.775], 0.02, spec.trim),
    );

    // Railway depot gets a miniature classic station clock in the gable peak
    if (spec.styleKind === 'railway') {
      const cy = ySign * 0.36;
      mesh.push(
        ...box([-0.05, cy - 0.008, 0.715], [0.05, cy + 0.008, 0.805], ANTIQUE_BRASS),
        ...box([-0.038, cy - 0.012, 0.727], [0.038, cy + 0.012, 0.793], CREAM_TRIM),
        ...box([-0.006, cy - 0.015, 0.755], [0.006, cy + 0.015, 0.788], WROUGHT_IRON),
        ...box([0, cy - 0.015, 0.755], [0.025, cy + 0.015, 0.766], WROUGHT_IRON),
      );
    }

    for (const xSign of [-1, 1]) {
      const jambX = xSign * 0.194;
      mesh.push(
        ...box([jambX - 0.022, y - 0.015, 0.058], [jambX + 0.022, y + 0.015, 0.345], spec.trim),
      );

      if (spec.styleKind === 'industrial' || spec.styleKind === 'timber') {
        const cx = xSign * 0.345;
        mesh.push(
          ...box([cx - 0.032, y - 0.024, 0.058], [cx + 0.032, y + 0.024, 0.575], spec.post),
          ...beam(
            [cx, ySign * 0.365, 0.44],
            [xSign * 0.42, ySign * 0.365, 0.555],
            0.022,
            spec.trim,
          ),
        );
      } else {
        for (let row = 0; row < 5; row++) {
          const z = 0.078 + row * 0.092;
          const reach = row % 2 === 0 ? 0.072 : 0.045;
          const qx = xSign * (0.355 - reach / 2);
          mesh.push(
            ...box([qx - reach / 2, y - 0.02, z], [qx + reach / 2, y + 0.02, z + 0.075], spec.trim),
          );
        }
      }

      const lanternMesh = wallLantern(xSign * 0.275, 0.355, 0.39, lampGlow);
      mesh.push(...(ySign === 1 ? lanternMesh : rotateZ(lanternMesh, Math.PI)));
    }
  }

  // Deep overhanging pitched shingled/ribbed canopy roof with carved bargeboards & scalloped valance
  for (const side of [-1, 1]) {
    const x = side * 0.436;
    mesh.push(
      ...quad(
        [
          [x, -0.422, 0.548],
          [x, 0.422, 0.548],
          [0, 0.422, 0.88],
          [0, -0.422, 0.88],
        ],
        roof,
      ),
      // Molded eaves gutter / fascia beam
      ...beam([x, -0.422, 0.544], [x, 0.422, 0.544], 0.03, spec.post),
    );
    // Subtle dark timber/iron bargeboards at gable ends + light roof seam ribs
    for (const ry of [-0.422, -0.142, 0.142, 0.422]) {
      const isGable = Math.abs(ry) > 0.3;
      mesh.push(
        ...beam(
          [x, ry, 0.55],
          [0, ry, 0.88],
          isGable ? 0.03 : 0.016,
          isGable ? spec.post : WALNUT_DARK,
        ),
      );
    }
    // Decorative scalloped eaves valance trim
    for (let i = 0; i < 6; i++) {
      const y0 = -0.42 + i * 0.14;
      mesh.push(
        ...polygon(
          [
            [x, y0, 0.538],
            [x, y0 + 0.024, 0.498],
            [x, y0 + 0.116, 0.498],
            [x, y0 + 0.14, 0.538],
          ],
          i % 2 === 0 ? valanceA : spec.valanceB,
        ),
      );
    }
  }

  // Sculpted antique-bronze / wrought-iron ridge cap & subtle finials (z <= 0.91 for bounds)
  const ridgeMat = spec.styleKind === 'industrial' ? WROUGHT_IRON : ANTIQUE_BRASS;
  mesh.push(...beam([0, -0.432, 0.882], [0, 0.432, 0.882], 0.036, ridgeMat));
  for (const sy of [-0.418, 0.418]) {
    mesh.push(...ellipsoid([0, sy, 0.898], [0.022, 0.022, 0.022], ridgeMat, 6));
  }

  return mesh;
}

/**
 * Themed station boarding pavilions (1 = Copper Canopy, 2 = Glass Pavilion, 3 = Timber Depot).
 * Upgraded to PR #340's weathered 24-bit architectural miniature standard (zero neon cyan/yellow).
 */
export function themedStationHutMesh(style: number, part: 'entrance' | 'exit'): Mesh {
  const lampGlow = part === 'entrance' ? WARM_BULB : EMERALD_BULB;

  if (style === 1) {
    // STYLE 1: COPPER CANOPY — Weathered burnished copper & authentic verdigris patina pagoda pavilion.
    const out: Mesh = [
      ...box([-0.405, -0.395, 0], [0.405, 0.395, 0.034], STONE_DARK),
      ...box([-0.38, -0.37, 0.034], [0.38, 0.37, 0.06], STONE_DRESSED),
      ...box([-0.31, -0.35, 0.06], [0.31, 0.35, 0.07], TIMBER_DECK),
      ...box([-0.18, -0.33, 0.48], [0.18, 0.33, 0.52], GLOOM),
      ...stationAirGate(part, ANTIQUE_BRASS),

      ...box([-0.36, -0.34, 0.06], [-0.185, 0.34, 0.52], BRICK_WALL),
      ...box([0.185, -0.34, 0.06], [0.36, 0.34, 0.52], BRICK_WALL),
      ...box([-0.375, -0.355, 0.06], [-0.175, 0.355, 0.13], STONE_DRESSED),
      ...box([0.175, -0.355, 0.06], [0.375, 0.355, 0.13], STONE_DRESSED),
      ...box([-0.38, -0.36, 0.47], [0.38, 0.36, 0.52], STONE_DRESSED),
      ...rotateZ(archedWindow(0.36, STONE_DRESSED), Math.PI / 2),
      ...rotateZ(archedWindow(0.36, STONE_DRESSED), -Math.PI / 2),
    ];

    for (const ySign of [-1, 1]) {
      const y = ySign * 0.345;
      const opening = arch(0, y, 0.32, 0.18);
      const trimArch = arch(0, ySign * 0.358, 0.32, 0.215);
      for (let i = 0; i < opening.length - 1; i++) {
        const [a, b] = [opening[i]!, opening[i + 1]!];
        out.push(
          ...quad([a, b, [b[0], y, 0.48], [a[0], y, 0.48]], BRICK_WALL),
          ...quad(
            [a, b, trimArch[i + 1]!, trimArch[i]!],
            i === 3 || i === 4 ? ANTIQUE_BRASS : PATINA_VERDIGRIS,
          ),
        );
      }
      for (const sx of [-1, 1]) {
        const l = wallLantern(sx * 0.275, 0.36, 0.36, lampGlow);
        out.push(...(ySign === 1 ? l : rotateZ(l, Math.PI)));
      }
    }

    const tiers: readonly [inset: number, z0: number, z1: number, mat: Material][] = [
      [0, 0.51, 0.62, ROOF_COPPER_METAL],
      [0.08, 0.62, 0.72, ROOF_VERDIGRIS_METAL],
      [0.16, 0.72, 0.81, ROOF_COPPER_METAL],
      [0.24, 0.81, 0.865, PATINA_VERDIGRIS],
    ];
    for (const [inset, z0, z1, mat] of tiers) {
      const r0 = 0.432 - inset;
      const r1 = Math.max(0.06, r0 - 0.065);
      const lo: Vec3[] = [
        [-r0, -r0 * 0.96, z0],
        [r0, -r0 * 0.96, z0],
        [r0, r0 * 0.96, z0],
        [-r0, r0 * 0.96, z0],
      ];
      const hi: Vec3[] = [
        [-r1, -r1 * 0.96, z1],
        [r1, -r1 * 0.96, z1],
        [r1, r1 * 0.96, z1],
        [-r1, r1 * 0.96, z1],
      ];
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        out.push(...quad([lo[i]!, lo[j]!, hi[j]!, hi[i]!], mat));
        out.push(...beam(lo[i]!, hi[i]!, 0.02, ANTIQUE_BRASS));
      }
      out.push(...polygon(hi, mat));
    }
    out.push(...ellipsoid([0, 0, 0.892], [0.032, 0.032, 0.03], ANTIQUE_BRASS, 8));
    const sign = marquee(
      part,
      part === 'entrance' ? BURNISHED_COPPER : PATINA_VERDIGRIS,
      0.362,
      0.485,
    );
    out.push(...sign, ...rotateZ(sign, Math.PI));
    return out;
  }

  if (style === 2) {
    // STYLE 2: GLASS PAVILION — Ornate Victorian wrought-iron & ribbed conservatory glass vault.
    const out: Mesh = [
      ...box([-0.405, -0.395, 0], [0.405, 0.395, 0.034], STONE_DARK),
      ...box([-0.38, -0.37, 0.034], [0.38, 0.37, 0.06], STONE_DRESSED),
      ...box([-0.32, -0.35, 0.06], [0.32, 0.35, 0.07], SLATE_DECK),
      ...stationAirGate(part, RIVETED_STEEL),
      ...box([-0.365, -0.34, 0.06], [-0.28, 0.34, 0.21], STONE_WALL),
      ...box([0.28, -0.34, 0.06], [0.365, 0.34, 0.21], STONE_WALL),
      ...box([-0.34, -0.31, 0.21], [-0.305, 0.31, 0.54], CONSERVATORY_GLASS),
      ...box([0.305, -0.31, 0.21], [0.34, 0.31, 0.54], CONSERVATORY_GLASS),
    ];

    for (const sx of [-1, 1]) {
      const cx = sx * 0.345;
      for (const cy of [-0.33, 0, 0.33]) {
        out.push(
          ...cylinder(cx, cy, 0.06, 0.14, 0.044, 0.034, 8, WROUGHT_IRON),
          ...cylinder(cx, cy, 0.14, 0.5, 0.028, 0.028, 8, RIVETED_STEEL),
          ...cylinder(cx, cy, 0.5, 0.545, 0.028, 0.044, 8, WROUGHT_IRON),
        );
      }
      out.push(
        ...box([cx - 0.03, -0.37, 0.525], [cx + 0.03, 0.37, 0.565], WROUGHT_IRON),
        ...beam([cx, -0.32, 0.22], [cx, 0, 0.52], 0.014, PATINA_VERDIGRIS),
        ...beam([cx, 0, 0.22], [cx, -0.32, 0.52], 0.014, PATINA_VERDIGRIS),
        ...beam([cx, 0, 0.22], [cx, 0.32, 0.52], 0.014, PATINA_VERDIGRIS),
        ...beam([cx, 0.32, 0.22], [cx, 0, 0.52], 0.014, PATINA_VERDIGRIS),
      );
    }

    const vaultRadius = 0.408;
    const springZ = 0.55;
    const rise = 0.31;
    const segs = 8;
    const bays = 3;
    const vaultPt = (i: number, y: number): Vec3 => {
      const a = (i / segs) * Math.PI;
      return [Math.cos(a) * vaultRadius, y, springZ + Math.sin(a) * rise];
    };
    const ys = Array.from({ length: bays + 1 }, (_, b) => -0.408 + (b / bays) * 0.816);
    for (let b = 0; b < bays; b++) {
      const y0 = ys[b]!;
      const y1 = ys[b + 1]!;
      for (let i = 0; i < segs; i++) {
        out.push(
          ...quad(
            [vaultPt(i, y0), vaultPt(i + 1, y0), vaultPt(i + 1, y1), vaultPt(i, y1)],
            CONSERVATORY_GLASS,
          ),
        );
      }
    }
    for (const y of ys) {
      for (let i = 0; i < segs; i++) {
        out.push(
          ...beam(
            vaultPt(i, y),
            vaultPt(i + 1, y),
            Math.abs(y) > 0.3 ? 0.026 : 0.018,
            WROUGHT_IRON,
          ),
        );
      }
    }
    for (const i of [0, 2, 4, 6, 8]) {
      out.push(
        ...beam(
          vaultPt(i, -0.412),
          vaultPt(i, 0.412),
          i === 4 ? 0.03 : 0.018,
          i === 4 ? ANTIQUE_BRASS : WROUGHT_IRON,
        ),
      );
    }
    for (const ySign of [-1, 1]) {
      for (const sx of [-1, 1]) {
        const l = wallLantern(sx * 0.31, 0.35, 0.4, lampGlow);
        out.push(...(ySign === 1 ? l : rotateZ(l, Math.PI)));
      }
    }
    const sign = marquee(part, part === 'entrance' ? HERITAGE_NAVY : HERITAGE_GREEN, 0.362, 0.475);
    out.push(...sign, ...rotateZ(sign, Math.PI));
    return out;
  }

  // STYLE 3: TIMBER DEPOT — Rustic alpine cedar log lodge with deep moss-pine shingled roof & trusses.
  const out: Mesh = [
    ...box([-0.405, -0.395, 0], [0.405, 0.395, 0.035], STONE_DARK),
    ...box([-0.38, -0.37, 0.035], [0.38, 0.37, 0.062], STONE_DRESSED),
    ...box([-0.31, -0.35, 0.062], [0.31, 0.35, 0.074], TIMBER_DECK),
    ...box([-0.21, -0.33, 0.5], [0.21, 0.33, 0.54], GLOOM),
    ...stationAirGate(part, WOOD_TIMBER),

    ...box([-0.36, -0.34, 0.062], [-0.21, 0.34, 0.54], TIMBER_WALL),
    ...box([0.21, -0.34, 0.062], [0.36, 0.34, 0.54], TIMBER_WALL),
    ...rotateZ(archedWindow(0.36, WALNUT_DARK, HERITAGE_GREEN), Math.PI / 2),
    ...rotateZ(archedWindow(0.36, WALNUT_DARK, HERITAGE_GREEN), -Math.PI / 2),
  ];

  for (const sx of [-1, 1]) {
    const px = sx * 0.35;
    for (const sy of [-1, 1]) {
      const py = sy * 0.34;
      out.push(
        ...box([px - 0.044, py - 0.044, 0.062], [px + 0.044, py + 0.044, 0.14], STONE_DRESSED),
        ...box([px - 0.034, py - 0.034, 0.14], [px + 0.034, py + 0.034, 0.56], WALNUT_DARK),
        ...beam([px, py, 0.38], [px - sx * 0.14, py, 0.54], 0.026, WOOD_TIMBER),
        ...beam([px, py, 0.4], [sx * 0.43, py, 0.53], 0.022, WOOD_TIMBER),
      );
    }
  }
  for (const ySign of [-1, 1]) {
    const y = ySign * 0.345;
    out.push(
      ...box([-0.37, y - 0.024, 0.51], [0.37, y + 0.024, 0.565], WALNUT_DARK),
      ...polygon(
        [
          [-0.36, y, 0.56],
          [0.36, y, 0.56],
          [0, y, 0.865],
        ],
        TIMBER_WALL,
      ),
      ...beam([0, ySign * 0.355, 0.56], [0, ySign * 0.355, 0.865], 0.03, WALNUT_DARK),
      ...beam([-0.22, ySign * 0.355, 0.56], [0, ySign * 0.355, 0.74], 0.022, WALNUT_DARK),
      ...beam([0.22, ySign * 0.355, 0.56], [0, ySign * 0.355, 0.74], 0.022, WALNUT_DARK),
    );
    for (const sx of [-1, 1]) {
      const l = wallLantern(sx * 0.28, 0.36, 0.37, lampGlow);
      out.push(...(ySign === 1 ? l : rotateZ(l, Math.PI)));
    }
  }

  for (const side of [-1, 1]) {
    const x = side * 0.442;
    out.push(
      ...quad(
        [
          [x, -0.428, 0.525],
          [x, 0.428, 0.525],
          [0, 0.428, 0.892],
          [0, -0.428, 0.892],
        ],
        ROOF_EVERGREEN,
      ),
      ...beam([x, -0.428, 0.522], [x, 0.428, 0.522], 0.034, WALNUT_DARK),
    );
    for (const ry of [-0.428, -0.144, 0.144, 0.428]) {
      out.push(
        ...beam([x, ry, 0.525], [0, ry, 0.892], Math.abs(ry) > 0.3 ? 0.034 : 0.018, WALNUT_DARK),
      );
    }
  }
  out.push(...beam([0, -0.44, 0.892], [0, 0.44, 0.892], 0.044, WOOD_TIMBER));

  const sign = marquee(part, part === 'entrance' ? WALNUT_DARK : HERITAGE_GREEN, 0.362, 0.495);
  out.push(...sign, ...rotateZ(sign, Math.PI));
  return out;
}
