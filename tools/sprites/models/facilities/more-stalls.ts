import {
  beam,
  box,
  cylinder,
  material,
  PHYSICAL_Z,
  polygon,
  quad,
  rotateY,
  rotateZ,
} from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import { ellipsoid, glow } from '../scenery-themes/landmark-mesh';
import type { FacilityModel } from './common';
import {
  counterBooth,
  facilityMaterials as m,
  gabledRoof,
  oval,
  stripedCanopy,
  tubing,
} from './common';

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

// --- Shared 24-bit weathered classic miniature materials for stalls, First Aid & ATM ---

const BRASS: Material = material(ramp('yellow'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const b = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 17) - 0.5) * 14;
    return [clampByte(194 + b), clampByte(156 + b * 0.9), clampByte(66 + b * 0.6)];
  },
});

const DARK_OAK: Material = material(ramp('wood'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const g = (hash2(Math.floor((x + y) * 38), Math.floor(z * 26), 23) - 0.5) * 16;
    return [clampByte(88 + g), clampByte(56 + g * 0.85), clampByte(38 + g * 0.7)];
  },
});

const WARM_CREAM: Material = material(ramp('animal-ivory'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const g = (hash2(Math.floor((x + y) * 42), Math.floor(z * 42), 29) - 0.5) * 12;
    return [clampByte(206 + g), clampByte(196 + g * 0.95), clampByte(174 + g * 0.9)];
  },
});

const IRON: Material = material(ramp('steel'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const p = (hash2(Math.floor(x * 46), Math.floor((y + z) * 46), 31) - 0.5) * 12;
    return [clampByte(50 + p), clampByte(56 + p), clampByte(66 + p)];
  },
});

const BRICK_WALL: Material = material(ramp('brick'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const course = (z / PHYSICAL_Z) * 18;
    const row = Math.floor(course);
    const fz = course - row;
    const along = (x + y) * 8 + (row & 1) * 0.5;
    const col = Math.floor(along);
    const fx = along - col;
    const mortar = fz < 0.15 || fx < 0.1;
    if (mortar) return [98, 90, 80];
    const tone = (hash2(col, row, 41) - 0.5) * 24;
    const lip = fz > 0.84 ? 12 : fz < 0.24 ? -10 : 0;
    return [
      clampByte(150 + tone + lip),
      clampByte(76 + tone * 0.75 + lip * 0.8),
      clampByte(58 + tone * 0.6 + lip * 0.6),
    ];
  },
});

const ASHLAR_STONE: Material = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const grit = (hash2(Math.floor((x + y) * 38), Math.floor(z * 38), 47) - 0.5) * 18;
    return [clampByte(160 + grit), clampByte(156 + grit * 0.97), clampByte(146 + grit * 0.92)];
  },
});

const STONE_DARK: Material = material(ramp('stone'), {
  finish: 'masonry',
  levelBias: -0.6,
});

const TERRACOTTA_SHINGLES: Material = material(ramp('brick'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const course = (z / PHYSICAL_Z) * 20;
    const row = Math.floor(course);
    const fz = course - row;
    const across = (x + y) * 10 + (row & 1) * 0.5;
    const col = Math.floor(across);
    const fx = across - col;
    const seam = fz < 0.16 || fx < 0.11;
    const tile = (hash2(col, row, 53) - 0.5) * 24;
    const d = (seam ? -30 : fz > 0.8 ? 14 : 0) + tile;
    return [clampByte(164 + d), clampByte(74 + d * 0.78), clampByte(58 + d * 0.65)];
  },
});

const COPPER_GREEN_ROOF: Material = material(ramp('green'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const course = (z / PHYSICAL_Z) * 20;
    const row = Math.floor(course);
    const fz = course - row;
    const across = (x + y) * 10 + (row & 1) * 0.5;
    const col = Math.floor(across);
    const fx = across - col;
    const seam = fz < 0.16 || fx < 0.11;
    const tile = (hash2(col, row, 59) - 0.5) * 22;
    const d = (seam ? -28 : fz > 0.8 ? 12 : 0) + tile;
    return [clampByte(48 + d * 0.75), clampByte(96 + d), clampByte(72 + d * 0.85)];
  },
});

const HERITAGE_GREEN_PANEL: Material = material(ramp('green'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const h = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 61) - 0.5) * 14;
    return [clampByte(38 + h * 0.7), clampByte(82 + h), clampByte(56 + h * 0.8)];
  },
});

const PALE_GLASS: Material = material(ramp('foam'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const glint = Math.abs(((x + y) * 5 + z * 5) % 1) < 0.16 ? 34 : 0;
    return [clampByte(138 + glint), clampByte(168 + glint), clampByte(184 + glint)];
  },
});

const WARM_GLOW: Material = glow('yellow');
const CRIMSON_CROSS: Material = material(ramp('red'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const g = (hash2(Math.floor(x * 48), Math.floor((y + z) * 48), 67) - 0.5) * 10;
    return [clampByte(174 + g), clampByte(38 + g * 0.6), clampByte(38 + g * 0.6)];
  },
});
const BEACON_RED_GLOW: Material = material(ramp('red'), { fixedLevel: 4 });

/** Baked golden bread / dough crust shader for buns, pretzels, cookies & doughnuts. */
const BAKED_CRUST: Material = material(ramp('orange'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const bake = (hash2(Math.floor(x * 48), Math.floor((y + z) * 48), 71) - 0.5) * 26;
    return [clampByte(188 + bake), clampByte(122 + bake * 0.82), clampByte(58 + bake * 0.6)];
  },
});

const DARK_BAKED: Material = material(ramp('wood'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const bake = (hash2(Math.floor(x * 48), Math.floor((y + z) * 48), 73) - 0.5) * 22;
    return [clampByte(146 + bake), clampByte(84 + bake * 0.8), clampByte(42 + bake * 0.65)];
  },
});

const CHAR_SAUSAGE: Material = material(ramp('red'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const grill = Math.abs((((x * 16 + y * 6) % 1) + 1) % 1) < 0.18 ? -32 : 0;
    const n = (hash2(Math.floor(x * 44), Math.floor(z * 44), 79) - 0.5) * 16;
    return [
      clampByte(162 + grill + n),
      clampByte(66 + grill * 0.7 + n * 0.6),
      clampByte(46 + grill * 0.5 + n * 0.5),
    ];
  },
});

const CRISPY_CHICKEN: Material = material(ramp('orange'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const crunch = (hash2(Math.floor(x * 62), Math.floor((y + z) * 62), 83) - 0.5) * 34;
    return [clampByte(186 + crunch), clampByte(116 + crunch * 0.82), clampByte(52 + crunch * 0.6)];
  },
});

const CANDY_GLAZE_RED: Material = material(ramp('red'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const sheen = (hash2(Math.floor(x * 36), Math.floor((y + z) * 36), 89) - 0.5) * 10;
    return [clampByte(174 + sheen), clampByte(34 + sheen * 0.5), clampByte(38 + sheen * 0.5)];
  },
});

const BERRY_ICING: Material = material(ramp('pink'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const sheen = (hash2(Math.floor(x * 40), Math.floor((y + z) * 40), 97) - 0.5) * 12;
    return [clampByte(204 + sheen), clampByte(112 + sheen * 0.8), clampByte(142 + sheen * 0.8)];
  },
});

const PLUSH_BEAR: Material = material(ramp('timber'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const fuzz = (hash2(Math.floor(x * 68), Math.floor((y + z) * 68), 101) - 0.5) * 26;
    return [clampByte(168 + fuzz), clampByte(126 + fuzz * 0.9), clampByte(82 + fuzz * 0.75)];
  },
});

const SUNGLASS_LENS: Material = material(ramp('glass'), {
  finish: 'glass',
  rgbShader: ([x, , z]) => {
    const diag = (((x * 5 + (z / PHYSICAL_Z) * 4.5) % 1) + 1) % 1;
    const glint = diag > 0.22 && diag < 0.36 ? 58 : 0;
    return [clampByte(28 + glint), clampByte(46 + glint), clampByte(66 + glint * 1.1)];
  },
});

const TORTOISE_FRAME: Material = material(ramp('wood'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const mottle = hash2(Math.floor(x * 36), Math.floor((y + z) * 36), 103);
    return mottle > 0.5 ? [146, 86, 36] : [64, 38, 22];
  },
});

const LOBSTER_SHELL: Material = material(ramp('red'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const seg = Math.abs((((x * 10 + y * 6) % 1) + 1) % 1) < 0.14 ? -22 : 0;
    const n = (hash2(Math.floor(x * 44), Math.floor(z * 44), 107) - 0.5) * 16;
    return [
      clampByte(186 + seg + n),
      clampByte(62 + seg * 0.7 + n * 0.6),
      clampByte(42 + seg * 0.5 + n * 0.5),
    ];
  },
});

const DENIM_TEE: Material = material(ramp('blue'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const weave = (hash2(Math.floor(x * 56), Math.floor((y + z) * 56), 109) - 0.5) * 16;
    return [clampByte(56 + weave), clampByte(94 + weave), clampByte(142 + weave)];
  },
});

const CERAMIC_BLUE: Material = material(ramp('blue'), {
  finish: 'glass',
  rgbShader: ([, , z]) => {
    const band = Math.abs(z / PHYSICAL_Z - 0.64) < 0.02 ? 32 : 0;
    return [clampByte(52 + band), clampByte(82 + band), clampByte(124 + band)];
  },
});

const CERAMIC_RED: Material = material(ramp('red'), {
  finish: 'glass',
  rgbShader: ([, , z]) => {
    const band = Math.abs(z / PHYSICAL_Z - 0.64) < 0.02 ? 28 : 0;
    return [clampByte(148 + band), clampByte(42 + band * 0.6), clampByte(42 + band * 0.6)];
  },
});

const ATM_SCREEN_LIT: Material = material(ramp('glass'), {
  fixedLevel: 4,
  rgbShader: ([x, , z]) => {
    const u = (x + 0.13) / 0.26;
    const v = (z / PHYSICAL_Z - 0.245) / 0.11;
    const scan = Math.sin(v * 20 * Math.PI) * 5;
    if (v > 0.75) return [42, 92, 118];
    const bar = Math.abs(u - 0.5) < 0.3 && Math.abs(v - 0.45) < 0.14;
    if (bar) return [218, 188, 92];
    return [clampByte(56 + scan), clampByte(138 + scan), clampByte(116 + scan)];
  },
});

type StallLook = {
  slug: string;
  wall: Material;
  roof: Material;
  stripes: readonly [Material, Material];
  sign: (frame: number) => Mesh;
};

const ROOF = 0.44;

/** Carved rooftop oak-and-brass collar mount + fascia sign bar for every specialty stall. */
function stallCrownBase(accent: Material): Mesh {
  return [
    ...cylinder(0, 0, ROOF, ROOF + 0.026, 0.295, 0.278, 14, DARK_OAK),
    ...cylinder(0, 0, ROOF + 0.024, ROOF + 0.042, 0.286, 0.274, 14, BRASS, { capTop: false }),
    ...box([-0.22, 0.315, ROOF - 0.004], [0.22, 0.365, ROOF + 0.056], DARK_OAK),
    ...box([-0.2, 0.358, ROOF + 0.006], [0.2, 0.374, ROOF + 0.046], BRASS),
    ...box([-0.17, 0.368, ROOF + 0.014], [0.17, 0.38, ROOF + 0.038], accent),
  ];
}

/** Upgraded porcelain/ceramic rooftop cup with saucer, curved handle & steam/straw + counter prop. */
function artisanCup(body: Material, trim: Material, hot = false): (frame: number) => Mesh {
  return (frame) => {
    const cupBody = body === m.white ? WARM_CREAM : body;
    const out: Mesh = [
      ...stallCrownBase(trim),
      // Wide scalloped porcelain saucer platter (guarantees spanX > 0.42 & rich silhouette!)
      ...cylinder(0, 0, ROOF + 0.035, ROOF + 0.068, 0.32, 0.355, 18, WARM_CREAM),
      ...cylinder(0, 0, ROOF + 0.066, ROOF + 0.078, 0.355, 0.34, 18, BRASS, { capTop: false }),
      // Tapered ceramic cup vessel with decorative waist band & beveled lip
      ...cylinder(0, 0, ROOF + 0.065, 0.825, 0.195, 0.285, 18, cupBody),
      ...cylinder(0, 0, 0.57, 0.675, 0.224, 0.252, 18, trim, { capTop: false }),
      ...cylinder(0, 0, 0.808, 0.848, 0.296, 0.298, 18, WARM_CREAM),
      ...cylinder(0, 0, 0.848, 0.876, 0.282, 0.232, 18, hot ? DARK_BAKED : WARM_CREAM),
      // Counter pitcher & serving cup
      ...cylinder(-0.1, 0.3, 0.225, 0.295, 0.036, 0.042, 8, cupBody),
      ...cylinder(-0.02, 0.31, 0.225, 0.278, 0.028, 0.032, 8, WARM_CREAM),
    ];
    if (hot) {
      out.push(
        ...tubing(
          [
            [0.22, 0, 0.77],
            [0.355, 0, 0.77],
            [0.405, 0, 0.705],
            [0.365, 0, 0.615],
            [0.235, 0, 0.595],
          ],
          0.052,
          cupBody,
        ),
      );
      for (const x of [-0.095, 0.055]) {
        const drift = Math.sin((frame * Math.PI) / 2 + x * 10) * 0.026;
        out.push(
          ...tubing(
            [
              [x, 0, 0.905],
              [x - 0.024, 0, 0.968],
              [x + 0.032 + drift, 0, 1.032],
              [x + drift, 0, 1.09],
            ],
            0.03,
            WARM_CREAM,
          ),
        );
      }
    } else {
      // Striped drinking straw & citrus wheel garnish on rim
      out.push(
        ...tubing(
          [
            [0.06, 0.03, 0.87],
            [0.04, 0.03, 1.05],
            [0.145, 0.03, 1.115],
          ],
          0.044,
          CRIMSON_CROSS,
        ),
        ...tubing(
          [
            [0.047, 0.03, 0.995],
            [0.042, 0.03, 1.03],
          ],
          0.048,
          WARM_CREAM,
        ),
        ...oval([-0.24, 0.06, 0.84], 0.082, 0.068, m.yellow),
      );
    }
    return out;
  };
}

function bowl(rim: Material, broth: Material, noodles = false): (frame: number) => Mesh {
  return (frame) => {
    const glaze = rim === m.blue ? CERAMIC_BLUE : CERAMIC_RED;
    const mesh: Mesh = [
      ...stallCrownBase(glaze),
      // Footed glazed stoneware noodle/soup bowl
      ...cylinder(0, 0, ROOF + 0.03, 0.56, 0.165, 0.228, 18, glaze),
      ...cylinder(0, 0, 0.56, 0.715, 0.228, 0.345, 18, glaze),
      ...cylinder(0, 0, 0.655, 0.688, 0.312, 0.336, 18, WARM_CREAM, { capTop: false }),
      ...cylinder(0, 0, 0.708, 0.734, 0.352, 0.346, 18, BRASS),
      ...cylinder(0, 0, 0.732, 0.74, 0.315, 0.315, 18, broth),
      // Miniature serving bowl on counter ledge
      ...cylinder(-0.08, 0.305, 0.225, 0.268, 0.032, 0.052, 8, glaze),
    ];
    if (noodles) {
      for (const y of [-0.115, 0, 0.115]) {
        mesh.push(
          ...tubing(
            [
              [-0.24, y, 0.752],
              [-0.11, y + 0.045, 0.778],
              [0.04, y - 0.028, 0.768],
              [0.2, y + 0.028, 0.756],
            ],
            0.038,
            m.yellow,
          ),
        );
      }
      // Scallion rings & lacquered bamboo chopsticks resting across the bowl
      for (const [gx, gy] of [
        [-0.08, 0.08],
        [0.1, -0.06],
        [0.02, 0.04],
      ] as const) {
        mesh.push(...oval([gx, gy, 0.768], 0.035, 0.018, m.green));
      }
      for (const x of [0.05, 0.125]) {
        mesh.push(...beam([x - 0.22, 0.24, 0.74], [x + 0.19, -0.26, 0.99], 0.026, DARK_OAK));
      }
    } else {
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        mesh.push(
          ...oval(
            [Math.cos(a) * 0.165, Math.sin(a) * 0.165, 0.748],
            0.072,
            0.058,
            broth === m.brick ? DARK_BAKED : WARM_CREAM,
          ),
        );
      }
      const sway = 0.042 * Math.sin((frame * Math.PI) / 2);
      mesh.push(
        ...tubing(
          [
            [0, 0, 0.815],
            [-0.032, 0, 0.875],
            [0.036 + sway, 0, 0.938],
            [sway, 0, 0.99],
          ],
          0.032,
          WARM_CREAM,
        ),
      );
    }
    return mesh;
  };
}

/** Sculpted artisan hot-dog / sub sandwich / bratwurst resting on a wooden serving cradle. */
function longFood(outer: Material, inner: Material, sausage = false): () => Mesh {
  return () => {
    const bun = outer === m.orange ? BAKED_CRUST : outer === m.brick ? DARK_BAKED : BAKED_CRUST;
    const filling = sausage ? CHAR_SAUSAGE : inner;
    const food: Mesh = [];
    for (const x of [-0.25, -0.125, 0, 0.125, 0.25]) {
      food.push(
        ...ellipsoid([x, -0.055, 0.61], [0.125, 0.11, 0.115], bun, 10),
        ...ellipsoid(
          [x, 0.055, 0.675],
          [0.13, 0.105, sausage ? 0.095 : 0.115],
          sausage ? filling : bun,
          10,
        ),
      );
    }
    // Sinusoidal golden mustard ribbon (sausage) or crisp lettuce/tomato ribbon (sub)
    food.push(
      ...tubing(
        [
          [-0.29, 0.135, 0.625],
          [-0.15, 0.19, 0.665],
          [0, 0.16, 0.625],
          [0.15, 0.19, 0.665],
          [0.29, 0.12, 0.625],
        ],
        0.052,
        sausage ? m.yellow : inner,
      ),
    );
    return [
      ...stallCrownBase(filling),
      ...box([-0.32, -0.14, ROOF + 0.035], [0.32, 0.14, ROOF + 0.075], DARK_OAK),
      ...rotateZ(food, -0.22),
      // Mustard/ketchup squeeze bottles on counter ledge
      ...cylinder(-0.08, 0.305, 0.225, 0.282, 0.018, 0.014, 8, m.yellow),
      ...cylinder(-0.03, 0.305, 0.225, 0.282, 0.018, 0.014, 8, CRIMSON_CROSS),
    ];
  };
}

function doughnut(): Mesh {
  const ring = (z: number, radius: number): Vec3[] =>
    Array.from({ length: 25 }, (_, i) => {
      const a = (i / 24) * Math.PI * 2;
      return [Math.cos(a) * radius, 0, z + Math.sin(a) * radius];
    });
  const mesh: Mesh = [
    ...tubing(ring(0.73, 0.21), 0.138, BAKED_CRUST),
    ...tubing(
      ring(0.748, 0.212).map(([x, , z]) => [x, 0.048, z]),
      0.108,
      BERRY_ICING,
    ),
  ];
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const x = Math.cos(a) * 0.214;
    const z = 0.748 + Math.sin(a) * 0.214;
    mesh.push(
      ...beam(
        [x - 0.016, 0.106, z + 0.012],
        [x + 0.016, 0.106, z - 0.012],
        0.016,
        i % 3 === 0 ? WARM_CREAM : i % 3 === 1 ? m.yellow : m.green,
      ),
    );
  }
  return [
    ...stallCrownBase(BERRY_ICING),
    ...cylinder(0, 0, ROOF + 0.035, ROOF + 0.095, 0.18, 0.14, 12, BRASS),
    ...rotateZ(mesh, 0.24),
  ];
}

function pretzel(): Mesh {
  const points: Vec3[] = [
    [-0.17, 0.06, 0.94],
    [0, 0.06, 0.77],
    [0.27, 0.06, 0.64],
    [0.29, 0, 0.545],
    [0.175, 0, 0.495],
    [0, 0, 0.545],
    [-0.175, 0, 0.495],
    [-0.29, 0, 0.545],
    [-0.27, 0.06, 0.64],
    [0, 0.12, 0.77],
    [0.17, 0.12, 0.94],
  ];
  return [
    ...stallCrownBase(BAKED_CRUST),
    ...cylinder(0, -0.02, ROOF + 0.035, 0.82, 0.024, 0.02, 8, BRASS),
    ...tubing(points, 0.092, BAKED_CRUST),
    ...points
      .filter((_, i) => i % 2 === 0)
      .flatMap(([x, y, z]) =>
        box([x - 0.024, y + 0.048, z - 0.016], [x + 0.024, y + 0.072, z + 0.018], WARM_CREAM),
      ),
  ];
}

function roundFood(base: Material, topping: Material, drizzle = false): () => Mesh {
  return () => {
    const dough = base === m.timber ? BAKED_CRUST : m.yellow;
    const topMat = topping === m.white ? WARM_CREAM : DARK_OAK;
    const food: Mesh = [
      ...cylinder(0, 0, 0.51, 0.59, 0.29, 0.315, 20, dough),
      ...cylinder(0, 0, 0.59, 0.618, 0.315, 0.295, 20, dough),
    ];
    for (let i = 0; i < 12; i++) {
      const a = i * 2.39996;
      const r = 0.235 * Math.sqrt(i / 12);
      food.push(
        ...oval([Math.cos(a) * r, Math.sin(a) * r, 0.622], drizzle ? 0.068 : 0.04, 0.022, topMat),
      );
    }
    if (drizzle) {
      food.push(...ellipsoid([0, 0, 0.648], [0.065, 0.065, 0.048], CANDY_GLAZE_RED, 8));
    }
    return [
      ...stallCrownBase(dough),
      ...beam([-0.14, -0.14, ROOF + 0.03], [-0.1, -0.05, 0.6], 0.028, IRON),
      ...beam([0.14, -0.14, ROOF + 0.03], [0.1, -0.05, 0.6], 0.028, IRON),
      ...rotateY(food, 0.44, 0, 0.51),
    ];
  };
}

function toffeeApple(): Mesh {
  return [
    ...stallCrownBase(CANDY_GLAZE_RED),
    ...ellipsoid([-0.08, 0, 0.71], [0.21, 0.215, 0.215], CANDY_GLAZE_RED, 14),
    ...ellipsoid([0.08, 0, 0.705], [0.205, 0.21, 0.212], CANDY_GLAZE_RED, 14),
    // Golden caramel collar drip around base of stick
    ...cylinder(0, 0, 0.875, 0.905, 0.11, 0.06, 12, BAKED_CRUST),
    ...cylinder(0.012, 0, 0.87, 1.045, 0.026, 0.02, 8, m.timber),
    ...polygon(
      [
        [0, 0, 0.905],
        [0.135, -0.015, 1.03],
        [0.26, 0.02, 1.005],
        [0.16, 0.058, 0.928],
      ],
      m.green,
    ),
  ];
}

function chickenBucket(): Mesh {
  return [
    ...stallCrownBase(CRIMSON_CROSS),
    ...cylinder(0, 0, ROOF + 0.03, 0.76, 0.18, 0.31, 16, CRIMSON_CROSS),
    ...cylinder(0, 0, 0.555, 0.625, 0.228, 0.258, 16, WARM_CREAM, { capTop: false }),
    ...cylinder(0, 0, 0.742, 0.782, 0.318, 0.322, 16, BRASS),
    // Crispy golden-breaded drumsticks with white paper frill cuffs
    ...ellipsoid([-0.14, 0.02, 0.82], [0.135, 0.115, 0.11], CRISPY_CHICKEN, 12),
    ...ellipsoid([0.095, 0.095, 0.8], [0.15, 0.12, 0.11], CRISPY_CHICKEN, 12),
    ...ellipsoid([0.07, -0.1, 0.88], [0.14, 0.125, 0.125], CRISPY_CHICKEN, 12),
    ...beam([0.1, -0.085, 0.885], [0.27, -0.07, 0.99], 0.056, WARM_CREAM),
    ...beam([-0.16, 0.02, 0.83], [-0.29, 0.05, 0.935], 0.048, WARM_CREAM),
  ];
}

function sunglassesSign(): Mesh {
  return [
    ...stallCrownBase(TORTOISE_FRAME),
    // Sculpted tortoiseshell & brass wayfarer sunglasses with reflective dark lenses
    ...box([-0.345, 0.025, 0.505], [-0.038, 0.125, 0.765], TORTOISE_FRAME),
    ...box([0.038, 0.025, 0.505], [0.345, 0.125, 0.765], TORTOISE_FRAME),
    // Brass brow-bar accent across top of frames
    ...box([-0.352, 0.04, 0.745], [0.352, 0.132, 0.778], BRASS),
    // Deep reflective sky-glint tinted lenses
    ...box([-0.305, 0.118, 0.54], [-0.075, 0.144, 0.725], SUNGLASS_LENS),
    ...box([0.075, 0.118, 0.54], [0.305, 0.144, 0.725], SUNGLASS_LENS),
    // Nose bridge & swept-back tortoiseshell temple arms
    ...beam([-0.068, 0.095, 0.685], [0.068, 0.095, 0.685], 0.044, BRASS),
    ...beam([-0.33, 0.095, 0.725], [-0.28, -0.28, 0.59], 0.058, TORTOISE_FRAME),
    ...beam([0.33, 0.095, 0.725], [0.28, -0.28, 0.59], 0.058, TORTOISE_FRAME),
  ];
}

function cuddlyToy(frame: number): Mesh {
  const wave = 0.048 * Math.sin((frame * Math.PI) / 2);
  return [
    ...stallCrownBase(CRIMSON_CROSS),
    // Plush stitched teddy bear torso, head, ears, snout & red bow tie
    ...ellipsoid([0, 0, 0.62], [0.19, 0.17, 0.165], PLUSH_BEAR, 14),
    ...ellipsoid([0, 0.015, 0.84], [0.175, 0.165, 0.165], PLUSH_BEAR, 14),
    ...ellipsoid([0, 0.138, 0.795], [0.095, 0.075, 0.068], WARM_CREAM, 10),
    ...ellipsoid([-0.135, 0.03, 0.97], [0.075, 0.055, 0.075], PLUSH_BEAR, 10),
    ...ellipsoid([0.135, 0.03, 0.97], [0.075, 0.055, 0.075], PLUSH_BEAR, 10),
    // Button eyes & stitched nose
    ...oval([-0.062, 0.165, 0.87], 0.024, 0.026, m.dark),
    ...oval([0.062, 0.165, 0.87], 0.024, 0.026, m.dark),
    ...oval([0, 0.215, 0.82], 0.036, 0.024, m.dark),
    // Red satin bow tie at neck
    ...box([-0.09, 0.12, 0.69], [0.09, 0.165, 0.74], CRIMSON_CROSS),
    // Waving plush arms
    ...ellipsoid([0.22, 0.02, 0.675 + wave], [0.088, 0.082, 0.1], PLUSH_BEAR, 10),
    ...ellipsoid([-0.215, 0.02, 0.605], [0.088, 0.082, 0.09], PLUSH_BEAR, 10),
  ];
}

function shirt(): Mesh {
  const sleeveShape: readonly Vec3[] = [
    [-0.13, 0.02, 0.86],
    [-0.31, 0.02, 0.76],
    [-0.25, 0.02, 0.665],
    [-0.12, 0.02, 0.715],
  ];
  return [
    ...stallCrownBase(DENIM_TEE),
    // Wooden boutique clothing display rack & brass hanger hook
    ...beam([-0.34, 0, ROOF + 0.03], [-0.34, 0, 0.94], 0.026, DARK_OAK),
    ...beam([0.34, 0, ROOF + 0.03], [0.34, 0, 0.94], 0.026, DARK_OAK),
    ...beam([-0.36, 0, 0.94], [0.36, 0, 0.94], 0.024, BRASS),
    ...beam([0, 0, 0.86], [0, 0, 0.94], 0.018, BRASS),
    // Draped woven denim-blue park T-shirt with ribbed collar & golden park crest
    ...box([-0.145, -0.03, 0.49], [0.145, 0.045, 0.86], DENIM_TEE),
    ...polygon(sleeveShape, DENIM_TEE),
    ...polygon(
      sleeveShape.map(([x, y, z]) => [-x, y, z]),
      DENIM_TEE,
    ),
    ...tubing(
      [
        [-0.076, 0.052, 0.86],
        [-0.04, 0.052, 0.808],
        [0.04, 0.052, 0.808],
        [0.076, 0.052, 0.86],
      ],
      0.028,
      WARM_CREAM,
    ),
    ...box([-0.055, 0.048, 0.64], [0.055, 0.062, 0.725], BRASS),
  ];
}

function seafood(): Mesh {
  const mesh: Mesh = [
    ...stallCrownBase(LOBSTER_SHELL),
    // Carved nautical platter & segmented crimson lobster torso + fanned tail
    ...cylinder(0, 0, ROOF + 0.035, ROOF + 0.075, 0.3, 0.32, 16, WARM_CREAM),
    ...ellipsoid([0, 0.02, 0.66], [0.165, 0.215, 0.135], LOBSTER_SHELL, 14),
    ...ellipsoid([0, -0.17, 0.635], [0.12, 0.11, 0.095], LOBSTER_SHELL, 10),
    // Fanned tail flukes at rear (-Y)
    ...polygon(
      [
        [0, -0.22, 0.62],
        [-0.15, -0.34, 0.58],
        [0, -0.36, 0.59],
        [0.15, -0.34, 0.58],
      ],
      LOBSTER_SHELL,
    ),
  ];
  for (const side of [-1, 1]) {
    mesh.push(
      // Symmetrical curved lobster pincer arms & large rounded claws raised forward (+Y)
      ...tubing(
        [
          [side * 0.12, 0.11, 0.65],
          [side * 0.26, 0.2, 0.72],
          [side * 0.22, 0.25, 0.85],
        ],
        0.052,
        LOBSTER_SHELL,
      ),
      ...ellipsoid([side * 0.2, 0.24, 0.885], [0.088, 0.072, 0.108], LOBSTER_SHELL, 10),
      ...beam([side * 0.15, 0.24, 0.86], [side * 0.11, 0.25, 0.96], 0.038, LOBSTER_SHELL),
      // Swept-back antennae & glossy eyes
      ...beam([side * 0.05, 0.18, 0.74], [side * 0.18, 0.06, 0.92], 0.018, BAKED_CRUST),
      ...oval([side * 0.068, 0.21, 0.74], 0.03, 0.034, m.dark),
    );
  }
  return mesh;
}

const LOOKS: readonly StallLook[] = [
  {
    slug: 'hot-dog-stall',
    wall: m.yellow,
    roof: m.red,
    stripes: [m.red, m.yellow],
    sign: longFood(m.orange, m.red, true),
  },
  {
    slug: 'fried-chicken-stall',
    wall: m.white,
    roof: m.red,
    stripes: [m.red, m.white],
    sign: chickenBucket,
  },
  {
    slug: 'toffee-apple-stall',
    wall: m.timber,
    roof: m.green,
    stripes: [m.green, m.red],
    sign: toffeeApple,
  },
  {
    slug: 'doughnut-stall',
    wall: m.purple,
    roof: m.white,
    stripes: [m.purple, m.yellow],
    sign: doughnut,
  },
  {
    slug: 'cookie-stall',
    wall: m.brick,
    roof: m.yellow,
    stripes: [m.orange, m.yellow],
    sign: roundFood(m.timber, m.wood),
  },
  {
    slug: 'funnel-cake-stall',
    wall: m.blue,
    roof: m.yellow,
    stripes: [m.yellow, m.white],
    sign: roundFood(m.yellow, m.white, true),
  },
  {
    slug: 'pretzel-stall',
    wall: m.wood,
    roof: m.blue,
    stripes: [m.blue, m.white],
    sign: pretzel,
  },
  {
    slug: 'sub-sandwich-stall',
    wall: m.green,
    roof: m.yellow,
    stripes: [m.green, m.yellow],
    sign: longFood(m.timber, m.green),
  },
  {
    slug: 'roast-sausage-stall',
    wall: m.stone,
    roof: m.brick,
    stripes: [m.brick, m.white],
    sign: longFood(m.brick, m.red, true),
  },
  {
    slug: 'seafood-stall',
    wall: m.blue,
    roof: m.white,
    stripes: [m.blue, m.white],
    sign: seafood,
  },
  {
    slug: 'beef-noodle-stall',
    wall: m.red,
    roof: m.timber,
    stripes: [m.red, m.yellow],
    sign: bowl(m.blue, m.brick, true),
  },
  {
    slug: 'fried-rice-noodle-stall',
    wall: m.orange,
    roof: m.timber,
    stripes: [m.orange, m.white],
    sign: bowl(m.blue, m.yellow, true),
  },
  {
    slug: 'wonton-soup-stall',
    wall: m.white,
    roof: m.red,
    stripes: [m.red, m.white],
    sign: bowl(m.red, m.yellow),
  },
  {
    slug: 'meatball-soup-stall',
    wall: m.yellow,
    roof: m.brick,
    stripes: [m.brick, m.yellow],
    sign: bowl(m.red, m.brick),
  },
  {
    slug: 'coffee-stall',
    wall: m.timber,
    roof: m.brick,
    stripes: [m.brick, m.white],
    sign: artisanCup(m.white, m.brick, true),
  },
  {
    slug: 'hot-chocolate-stall',
    wall: m.brick,
    roof: m.white,
    stripes: [m.brick, m.white],
    sign: artisanCup(m.red, m.wood, true),
  },
  {
    slug: 'iced-tea-stall',
    wall: m.green,
    roof: m.white,
    stripes: [m.green, m.yellow],
    sign: artisanCup(m.glass, m.orange),
  },
  {
    slug: 'lemonade-stall',
    wall: m.yellow,
    roof: m.green,
    stripes: [m.yellow, m.white],
    sign: artisanCup(m.yellow, m.green),
  },
  {
    slug: 'fruit-juice-stall',
    wall: m.orange,
    roof: m.green,
    stripes: [m.orange, m.green],
    sign: artisanCup(m.orange, m.red),
  },
  {
    slug: 'soybean-milk-stall',
    wall: m.white,
    roof: m.green,
    stripes: [m.green, m.white],
    sign: artisanCup(m.white, m.green),
  },
  {
    slug: 'sujeonggwa-stall',
    wall: m.timber,
    roof: m.red,
    stripes: [m.red, m.orange],
    sign: artisanCup(m.wood, m.red),
  },
  {
    slug: 'sunglasses-stall',
    wall: m.blue,
    roof: m.yellow,
    stripes: [m.yellow, m.blue],
    sign: sunglassesSign,
  },
  {
    slug: 'toy-stall',
    wall: m.purple,
    roof: m.green,
    stripes: [m.purple, m.green],
    sign: cuddlyToy,
  },
  {
    slug: 't-shirt-stall',
    wall: m.stone,
    roof: m.red,
    stripes: [m.red, m.white],
    sign: shirt,
  },
];

export const MORE_STALL_MODELS: readonly FacilityModel[] = LOOKS.map((look) => ({
  key: `facilities/${look.slug}`,
  frames: 4,
  build: (frame: number): Mesh => [
    ...counterBooth(look.wall, look.roof, frame),
    ...stripedCanopy(...look.stripes),
    ...look.sign(frame),
  ],
}));

/** Shuttered side clinic window for the Victorian First Aid Cottage. */
function clinicSideWindow(side: -1 | 1): Mesh {
  const x = side * 0.368;
  const xOut = side * 0.384;
  const x0 = Math.min(x, xOut);
  const x1 = Math.max(x, xOut);
  return [
    ...box([x0 - 0.006, -0.14, 0.235], [x1 + 0.006, 0.14, 0.264], ASHLAR_STONE),
    ...box([x0, -0.12, 0.264], [x1, 0.12, 0.41], DARK_OAK),
    ...box([x0 - 0.003, -0.092, 0.28], [x1 + 0.003, 0.092, 0.392], PALE_GLASS),
    ...box([x0 - 0.006, -0.01, 0.278], [x1 + 0.006, 0.01, 0.396], WARM_CREAM),
    ...box([x0 - 0.006, -0.095, 0.33], [x1 + 0.006, 0.095, 0.346], WARM_CREAM),
    ...box([x0 - 0.004, -0.175, 0.266], [x1 + 0.004, -0.122, 0.408], CRIMSON_CROSS),
    ...box([x0 - 0.004, 0.122, 0.266], [x1 + 0.004, 0.175, 0.408], CRIMSON_CROSS),
  ];
}

/**
 * Victorian Park First Aid Clinic Cottage: stepped ashlar plinth & entry stoop, coursed brick
 * wainscot, warm cream stucco half-timbered upper walls, recessed glazed clinic door with brass
 * handle, cantilevered shingled porch hood & glowing brass sconces, terracotta-shingled gabled roof,
 * brass-framed Red Cross gable medallions, and an octagonal rooftop emergency beacon cupola.
 */
export const firstAid: FacilityModel = {
  key: 'facilities/first-aid',
  frames: 4,
  build(frame) {
    const beaconMat = frame % 2 === 0 ? BEACON_RED_GLOW : WARM_GLOW;
    const lanternMat = frame % 2 === 0 ? WARM_GLOW : BRASS;
    const out: Mesh = [
      // Stepped dressed-stone plinth & accessible front threshold stoop
      ...box([-0.425, -0.385, 0], [0.425, 0.415, 0.036], STONE_DARK),
      ...box([-0.395, -0.358, 0.036], [0.395, 0.388, 0.068], ASHLAR_STONE),
      ...box([-0.24, 0.388, 0], [0.24, 0.448, 0.036], ASHLAR_STONE),
      // Coursed brick lower wainscot + limestone belt course + warm cream stucco upper walls
      ...box([-0.368, -0.335, 0.068], [0.368, 0.328, 0.235], BRICK_WALL),
      ...box([-0.38, -0.348, 0.228], [0.38, 0.34, 0.258], ASHLAR_STONE),
      ...box([-0.362, -0.33, 0.256], [0.362, 0.322, 0.488], WARM_CREAM),
      // Half-timbered dark-oak corner posts & eaves beam
      ...[-1, 1].flatMap((sx) =>
        [-1, 1].flatMap((sy) =>
          box(
            [sx * 0.352 - 0.028, sy * 0.32 - 0.028, 0.068],
            [sx * 0.352 + 0.028, sy * 0.32 + 0.028, 0.496],
            DARK_OAK,
          ),
        ),
      ),
      ...box([-0.382, -0.35, 0.462], [0.382, 0.342, 0.498], DARK_OAK),
      // Shuttered clinic windows on both sides
      ...clinicSideWindow(-1),
      ...clinicSideWindow(1),
      // Recessed front (+y) clinic entry door with stone surround, glazed upper pane & brass handle
      ...box([-0.155, 0.32, 0.068], [0.155, 0.356, 0.412], ASHLAR_STONE),
      ...box([-0.125, 0.34, 0.072], [0.125, 0.364, 0.39], m.dark),
      ...box([-0.112, 0.355, 0.074], [0.112, 0.372, 0.382], WARM_CREAM),
      ...box([-0.082, 0.368, 0.235], [0.082, 0.382, 0.355], PALE_GLASS),
      ...box([-0.01, 0.378, 0.232], [0.01, 0.386, 0.358], DARK_OAK),
      ...box([0.058, 0.372, 0.175], [0.088, 0.39, 0.225], BRASS),
      // Cantilevered terracotta-shingled entry porch canopy & timber brackets
      ...quad(
        [
          [-0.28, 0.335, 0.465],
          [0.28, 0.335, 0.465],
          [0.295, 0.455, 0.405],
          [-0.295, 0.455, 0.405],
        ],
        TERRACOTTA_SHINGLES,
      ),
      ...box([-0.3, 0.438, 0.392], [0.3, 0.462, 0.414], DARK_OAK),
      ...[-0.24, 0.24].flatMap((bx) => [
        ...beam([bx, 0.34, 0.32], [bx, 0.435, 0.405], 0.022, DARK_OAK),
        // Glowing brass porch sconce lanterns flanking the doorway
        ...box([bx - 0.014, 0.338, 0.34], [bx + 0.014, 0.388, 0.356], IRON),
        ...cylinder(bx, 0.384, 0.35, 0.395, 0.02, 0.024, 6, lanternMat),
        ...cylinder(bx, 0.384, 0.395, 0.415, 0.028, 0.008, 6, IRON),
      ]),
    ];

    // Steep pitched terracotta-shingled gabled roof with bargeboards & half-timbered gables
    const eaveX = 0.438;
    const eaveY = 0.395;
    const eaveZ = 0.482;
    const ridgeZ = 0.785;
    for (const side of [-1, 1]) {
      out.push(
        ...quad(
          [
            [side * eaveX, -eaveY, eaveZ],
            [side * eaveX, eaveY, eaveZ],
            [0, eaveY, ridgeZ],
            [0, -eaveY, ridgeZ],
          ],
          TERRACOTTA_SHINGLES,
        ),
        ...beam(
          [side * eaveX, -eaveY, eaveZ - 0.005],
          [side * eaveX, eaveY, eaveZ - 0.005],
          0.028,
          DARK_OAK,
        ),
        ...beam([side * eaveX, -eaveY, eaveZ], [0, -eaveY, ridgeZ], 0.032, DARK_OAK),
        ...beam([side * eaveX, eaveY, eaveZ], [0, eaveY, ridgeZ], 0.032, DARK_OAK),
      );
    }
    out.push(...beam([0, -eaveY - 0.01, ridgeZ], [0, eaveY + 0.01, ridgeZ], 0.036, ASHLAR_STONE));

    // Gable wall triangles + prominent brass-framed Red Cross emblem plaques on both front & rear gables!
    for (const ySign of [-1, 1]) {
      const gy = ySign * 0.332;
      const py = ySign * 0.365;
      out.push(
        ...polygon(
          [
            [-0.36, gy, 0.488],
            [0.36, gy, 0.488],
            [0, gy, 0.76],
          ],
          WARM_CREAM,
        ),
        // Framed Red Cross crest plaque mounted prominently on front & rear gables
        ...box([-0.158, py - 0.018, 0.5], [0.158, py + 0.018, 0.688], BRASS),
        ...box([-0.14, py - 0.024, 0.516], [0.14, py + 0.024, 0.672], WARM_CREAM),
        ...box([-0.036, py - 0.032, 0.53], [0.036, py + 0.032, 0.658], CRIMSON_CROSS),
        ...box([-0.098, py - 0.032, 0.562], [0.098, py + 0.032, 0.626], CRIMSON_CROSS),
      );
    }

    // Octagonal rooftop emergency beacon cupola with brass cage & pulsing red/amber lantern!
    out.push(
      ...cylinder(0, 0, 0.735, 0.79, 0.115, 0.105, 8, DARK_OAK),
      ...cylinder(0, 0, 0.79, 0.885, 0.082, 0.078, 8, beaconMat),
      ...cylinder(0, 0, 0.885, 0.945, 0.105, 0.018, 8, IRON),
      ...cylinder(0, 0, 0.942, 0.995, 0.014, 0.005, 6, BRASS),
    );
    return out;
  },
};

/**
 * Heritage Park Bank Kiosk / Cash Machine (ATM): stepped dressed-stone plinth, fluted heritage-green
 * & iron armored ATM pavilion, recessed hooded backlit screen & keypad, brass protective bollards,
 * overhanging copper-green shingled gabled canopy with timber brackets & illuminated "$" crest.
 */
export const cashMachine: FacilityModel = {
  key: 'facilities/cash-machine',
  frames: 4,
  build(frame) {
    const crestGlow = frame % 2 === 0 ? WARM_GLOW : BRASS;
    const out: Mesh = [
      // Two-tier stepped ashlar stone base plinth
      ...box([-0.415, -0.37, 0], [0.415, 0.39, 0.032], STONE_DARK),
      ...box([-0.385, -0.34, 0.032], [0.385, 0.36, 0.06], ASHLAR_STONE),
      // Fluted heritage-green armored ATM enclosure with dark-iron base & brass belt moldings
      ...box([-0.265, -0.225, 0.06], [0.265, 0.215, 0.455], HERITAGE_GREEN_PANEL),
      ...box([-0.278, -0.238, 0.06], [0.278, 0.228, 0.11], IRON),
      ...box([-0.278, -0.238, 0.425], [0.278, 0.228, 0.462], BRASS),
      // Corner iron pilasters & privacy side wings flanking the ATM console
      ...[-0.255, 0.255].flatMap((px) => [
        ...box([px - 0.025, 0.19, 0.06], [px + 0.025, 0.31, 0.45], HERITAGE_GREEN_PANEL),
        ...box([px - 0.03, 0.295, 0.06], [px + 0.03, 0.325, 0.455], BRASS),
      ]),
      // Recessed dark steel ATM bezel, backlit glowing screen, angled keypad shelf, card & cash slots
      ...box([-0.185, 0.205, 0.115], [0.185, 0.238, 0.395], IRON),
      ...box(
        [-0.14, 0.228, 0.242],
        [0.14, 0.248, 0.362],
        frame % 2 === 0 ? ATM_SCREEN_LIT : PALE_GLASS,
      ),
      // Overhanging anti-glare steel visor hood over the ATM screen
      ...box([-0.17, 0.22, 0.362], [0.17, 0.285, 0.388], IRON),
      // Angled brass-trimmed stainless keypad deck
      ...box([-0.145, 0.225, 0.165], [0.145, 0.288, 0.212], ASHLAR_STONE),
      ...box([-0.115, 0.245, 0.21], [0.055, 0.278, 0.222], IRON),
      // Glowing emerald cash-dispenser & card reader slots
      ...box([-0.095, 0.23, 0.125], [0.095, 0.252, 0.15], BRASS),
      ...box([0.085, 0.24, 0.215], [0.13, 0.268, 0.232], m.green),
      // Twin brass protective security bollards flanking the front approach
      ...[-0.31, 0.31].flatMap((bx) => [
        ...cylinder(bx, 0.315, 0.06, 0.215, 0.028, 0.024, 8, IRON),
        ...ellipsoid([bx, 0.315, 0.222], [0.03, 0.03, 0.028], BRASS, 6),
        // Turned oak canopy support columns rising from stone plinth to eaves
        ...cylinder(bx, 0.29, 0.21, 0.475, 0.024, 0.022, 8, DARK_OAK),
        ...beam([bx, 0.22, 0.37], [bx, 0.29, 0.455], 0.02, BRASS),
      ]),
      // Moulded eaves fascia & steeply pitched copper-green shingled gabled canopy
      ...box([-0.34, -0.28, 0.455], [0.34, 0.335, 0.502], DARK_OAK),
      ...box([-0.352, -0.29, 0.495], [0.352, 0.345, 0.515], BRASS),
      ...gabledRoof(0.74, 0.68, 0.512, 0.76, COPPER_GREEN_ROOF, BRASS),
      // Illuminated brass-framed BANK / "$" pediment crest mounted cleanly on the front gable
      ...box([-0.155, 0.325, 0.515], [0.155, 0.365, 0.65], BRASS),
      ...box([-0.135, 0.358, 0.53], [0.135, 0.372, 0.635], HERITAGE_GREEN_PANEL),
      // Stylized glowing "$" currency emblem on the pediment plaque
      ...box([-0.016, 0.368, 0.542], [0.016, 0.382, 0.624], crestGlow),
      ...box([-0.068, 0.368, 0.594], [0.068, 0.382, 0.614], crestGlow),
      ...box([-0.068, 0.368, 0.554], [0.068, 0.382, 0.574], crestGlow),
      // Turned brass roof finial spire
      ...cylinder(0, 0, 0.755, 0.835, 0.018, 0.006, 8, BRASS),
      ...ellipsoid([0, 0, 0.842], [0.026, 0.026, 0.026], crestGlow, 6),
    ];
    return out;
  },
};
