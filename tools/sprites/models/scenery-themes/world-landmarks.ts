import { beam, box, cylinder, quad, translateMesh } from '../../mesh';
import type { Material, Mesh } from '../../mesh';
import { botanicalBarkMaterial, botanicalFoliageMaterial, leafCluster } from '../botanical-trees';
import { linkedBeams, texturedThemeMat } from './world-props';
import type { ThemeMaterials } from './world-props';

type Landmark = (colors: ThemeMaterials) => Mesh;

const lmFoliageDeep = botanicalFoliageMaterial('green', [20, 48, 22], [40, 80, 34], [68, 114, 48], {
  seed: 791,
  zMin: 0.08,
  zMax: 0.9,
  freq: 14,
  canopyR: 0.45,
  fringe: 0.36,
});
const lmFoliageSun = botanicalFoliageMaterial(
  'grass',
  [36, 70, 28],
  [68, 110, 44],
  [108, 148, 60],
  {
    seed: 792,
    zMin: 0.1,
    zMax: 0.92,
    freq: 14,
    canopyR: 0.45,
    fringe: 0.36,
  },
);
const juniperPineDeep = botanicalFoliageMaterial(
  'green',
  [16, 40, 24],
  [32, 66, 38],
  [54, 94, 52],
  {
    seed: 793,
    zMin: 0.12,
    zMax: 0.85,
    freq: 15,
    canopyR: 0.28,
    fringe: 0.42,
  },
);
const juniperPineSun = botanicalFoliageMaterial(
  'grass',
  [28, 56, 34],
  [52, 86, 48],
  [84, 118, 68],
  {
    seed: 794,
    zMin: 0.14,
    zMax: 0.86,
    freq: 15,
    canopyR: 0.28,
    fringe: 0.42,
  },
);
const lmBark = botanicalBarkMaterial('wood', [52, 37, 26], [88, 64, 44], [116, 86, 60], {
  seed: 795,
});

function foundation(depth: 1 | 2, color: Material): Mesh {
  const base = texturedThemeMat(color, 'stone', 31);
  return [
    ...box([-0.44, -0.44, 0], [1.44, depth - 0.56, 0.07], base),
    ...box([-0.41, -0.41, 0.07], [1.41, depth - 0.59, 0.13], base),
  ];
}

function post(x: number, y: number, h: number, frame: Material): Mesh {
  return cylinder(x, y, 0.12, h, 0.052, 0.044, 10, frame);
}

function tent(
  width: number,
  eaves: number,
  ridge: number,
  cover: (index: number) => Material,
  valance = false,
): Mesh {
  return Array.from({ length: 10 }, (_, i) => {
    const x0 = -0.44 + i * 0.188;
    const x1 = x0 + 0.188;
    const mat = cover(i);
    const out: Mesh = [
      ...quad(
        [
          [x0, 0, ridge],
          [x1, 0, ridge],
          [x1, width, eaves],
          [x0, width, eaves],
        ],
        mat,
      ),
      ...quad(
        [
          [x0, -width, eaves],
          [x1, -width, eaves],
          [x1, 0, ridge],
          [x0, 0, ridge],
        ],
        mat,
      ),
    ];
    if (valance) {
      const xm = (x0 + x1) * 0.5;
      for (const side of [-1, 1]) {
        const ey = side * width;
        out.push(
          ...quad(
            [
              [x0, ey, eaves],
              [x1, ey, eaves],
              [x1, ey, eaves - 0.05],
              [x0, ey, eaves - 0.05],
            ],
            mat,
          ),
          {
            v: [
              [x0, ey, eaves - 0.05],
              [x1, ey, eaves - 0.05],
              [xm, ey, eaves - 0.085],
            ],
            material: mat,
          },
        );
      }
    }
    return out;
  }).flat();
}

function wallBetweenTowers(color: Material, accent: Material, shape: 'gantry' | 'weir'): Mesh {
  const towerStone = texturedThemeMat(color, 'stone', 41);
  const trim = texturedThemeMat(accent, shape === 'weir' ? 'glass' : 'fabric', 43);
  const mesh: Mesh = [];
  for (const x of [-0.23, 1.23]) {
    mesh.push(...box([x - 0.14, -0.26, 0.12], [x + 0.14, 0.26, 0.92], towerStone));
    mesh.push(...box([x - 0.185, -0.29, 0.88], [x + 0.185, 0.29, 0.99], trim));
  }
  mesh.push(...box([-0.32, -0.19, 0.72], [1.32, 0.19, 0.85], towerStone));
  switch (shape) {
    case 'gantry':
      for (const x of [0.04, 0.32, 0.61, 0.9]) {
        mesh.push(
          ...quad(
            [
              [x, -0.2, 0.76],
              [x + 0.19, -0.2, 0.76],
              [x + 0.12, -0.2, 0.41],
              [x + 0.05, -0.2, 0.5],
            ],
            trim,
          ),
        );
      }
      break;
    case 'weir':
      mesh.push(...box([-0.24, -0.12, 0.14], [1.24, 0.12, 0.65], trim));
      for (const x of [0.04, 0.32, 0.61, 0.9]) {
        mesh.push(...box([x, -0.155, 0.14], [x + 0.04, -0.115, 0.63], towerStone));
      }
      break;
  }
  return mesh;
}

/** Multi-tiered evergreen conifer built from botanical bark & layered leafClusters. */
function alpineJuniper(x: number, y: number, z0: number, seed: number): Mesh {
  return [
    ...cylinder(x, y, z0, z0 + 0.26, 0.044, 0.024, 8, lmBark),
    ...leafCluster([x, y, z0 + 0.26], [0.18, 0.17, 0.12], juniperPineSun, juniperPineDeep, seed, 8),
    ...leafCluster(
      [x, y, z0 + 0.43],
      [0.14, 0.13, 0.11],
      juniperPineSun,
      juniperPineDeep,
      seed + 1,
      8,
    ),
    ...leafCluster(
      [x, y, z0 + 0.58],
      [0.09, 0.085, 0.09],
      juniperPineSun,
      juniperPineDeep,
      seed + 2,
      7,
    ),
  ];
}

export const landmarks: Readonly<Record<string, Landmark>> = {
  // 1. Fern Observatory: Arched cedar garden footbridge with botanical fern banks!
  'fern-observatory': ({ primary, accent }) => {
    const deck = texturedThemeMat(accent, 'wood', 51);
    return [
      ...foundation(1, primary),
      ...[-0.32, -0.16, 0, 0.16, 0.32, 0.48, 0.64, 0.8, 0.96, 1.12, 1.28].flatMap((x) => {
        const z = 0.11 + 0.24 * Math.sin(((x + 0.36) / 1.72) * Math.PI);
        return box([x, -0.19, z], [x + 0.135, 0.19, z + 0.058], deck);
      }),
      ...[-0.27, 0.27].flatMap((y, yi) => [
        ...[-0.34, 0.09, 0.5, 0.91, 1.34].flatMap((x) => post(x, y, 0.72, lmBark)),
        ...linkedBeams(
          [
            [-0.36, y, 0.52],
            [0.18, y, 0.75],
            [0.82, y, 0.75],
            [1.36, y, 0.52],
          ],
          0.052,
          lmBark,
        ),
        ...[0.02, 0.42, 0.82, 1.18].flatMap((x, i) =>
          leafCluster(
            [x, y * 1.12, 0.26 + (i % 2) * 0.06],
            [0.14, 0.12, 0.11],
            lmFoliageSun,
            lmFoliageDeep,
            800 + yi * 10 + i,
            8,
          ),
        ),
      ]),
    ];
  },

  // 2. Sundial Court: Classical terraced marble & gilded brass plaza sundial
  'sundial-court': ({ primary, accent, frame }) => {
    const dialStone = texturedThemeMat(primary, 'stone', 61);
    const brass = texturedThemeMat(accent, 'metal', 67);
    return [
      ...foundation(2, frame),
      ...cylinder(0.5, 0.5, 0.12, 0.24, 0.79, 0.75, 20, dialStone),
      ...cylinder(0.5, 0.5, 0.24, 0.265, 0.71, 0.7, 20, brass),
      ...Array.from({ length: 12 }, (_, i) => {
        const angle = (i * Math.PI) / 6;
        const x = 0.5 + 0.62 * Math.cos(angle);
        const y = 0.5 + 0.62 * Math.sin(angle);
        return cylinder(x, y, 0.25, 0.34, 0.052, 0.044, 8, brass);
      }).flat(),
      ...quad(
        [
          [0.24, 0.45, 0.24],
          [1.1, 0.45, 0.24],
          [0.33, 0.46, 0.96],
          [0.27, 0.46, 0.88],
        ],
        brass,
      ),
      ...quad(
        [
          [0.24, 0.5, 0.24],
          [0.27, 0.5, 0.88],
          [0.33, 0.5, 0.96],
          [1.1, 0.5, 0.24],
        ],
        brass,
      ),
      ...beam([0.27, 0.475, 0.9], [1.1, 0.475, 0.26], 0.055, dialStone),
    ];
  },

  // 3. Amber Quarry: Stratified stone quarry stacks & hexagonal glowing amber crystal veins
  'amber-quarry': ({ primary, accent, frame }) => {
    const rock = texturedThemeMat(frame, 'stone', 71);
    const band = texturedThemeMat(primary, 'stone', 73);
    const amber = texturedThemeMat(accent, 'glow', 79);
    return [
      ...foundation(1, frame),
      ...[-0.02, 0.5, 0.99].flatMap((x, i) => [
        ...cylinder(x, 0.05, 0.11, 0.44 + i * 0.06, 0.36, 0.3, 10, rock),
        ...cylinder(x, 0.05, 0.42 + i * 0.06, 0.57 + i * 0.07, 0.31, 0.29, 10, band),
        ...cylinder(x, 0.05, 0.55 + i * 0.07, 0.7 + i * 0.08, 0.29, 0.2, 10, rock),
        ...cylinder(x - 0.05, -0.17, 0.16, 0.62 + i * 0.07, 0.125, 0.105, 6, amber),
        ...cylinder(x - 0.05, -0.17, 0.62 + i * 0.07, 0.8 + i * 0.08, 0.105, 0, 6, amber),
      ]),
    ];
  },

  // 4. Glasshouse Row: Victorian riveted iron-and-glass conservatory with lush botanical planters!
  'glasshouse-row': ({ primary, accent, frame }) => {
    const iron = texturedThemeMat(frame, 'metal', 83);
    const glass = texturedThemeMat(primary, 'glass', 89);
    const mullion = texturedThemeMat(accent, 'metal', 97);
    return [
      ...foundation(2, frame),
      ...[-0.36, 0.07, 0.5, 0.93, 1.36].flatMap((x) => [
        ...post(x, -0.29, 0.63, iron),
        ...post(x, 1.29, 0.63, iron),
        ...linkedBeams(
          [
            [x, -0.29, 0.62],
            [x, 0.5, 1.01],
            [x, 1.29, 0.62],
          ],
          0.036,
          mullion,
        ),
      ]),
      ...translateMesh(
        tent(0.79, 0.62, 0.98, (i) => (i % 3 === 0 ? mullion : glass)),
        0,
        0.5,
        0,
      ),
      ...beam([-0.44, 0.5, 1.02], [1.44, 0.5, 1.02], 0.042, iron),
      // Interior brick planter beds overflowing with botanical leafClusters!
      ...box([-0.34, -0.22, 0.13], [1.34, -0.1, 0.34], iron),
      ...box([-0.34, 1.1, 0.13], [1.34, 1.22, 0.34], iron),
      ...[-0.1, 0.5, 1.1].flatMap((x, i) => [
        ...leafCluster(
          [x, -0.15, 0.42],
          [0.19, 0.13, 0.11],
          lmFoliageSun,
          lmFoliageDeep,
          820 + i,
          7,
        ),
        ...leafCluster(
          [x, 1.15, 0.42],
          [0.19, 0.13, 0.11],
          lmFoliageSun,
          lmFoliageDeep,
          830 + i,
          7,
        ),
      ]),
    ];
  },

  // 5. Saltwind Harbor: Stone breakwater gantry with twin lighthouse-beacon turrets
  'saltwind-harbor': ({ primary, accent, frame }) => [
    ...foundation(1, frame),
    ...wallBetweenTowers(frame, primary, 'gantry'),
    ...[-0.23, 1.23].flatMap((x) => [
      ...cylinder(x, 0, 0.95, 1.11, 0.115, 0.085, 12, texturedThemeMat(accent, 'glow', 101)),
      ...cylinder(x, 0, 1.11, 1.18, 0.125, 0.02, 12, texturedThemeMat(frame, 'metal', 103)),
    ]),
  ],

  // 6. Cinderworks: Riveted industrial foundry blast furnace with glowing hearth grate!
  cinderworks: ({ primary, accent, frame }) => {
    const iron = texturedThemeMat(frame, 'metal', 107);
    const hull = texturedThemeMat(primary, 'metal', 109);
    const hearth = texturedThemeMat(accent, 'glow', 113);
    return [
      ...foundation(2, frame),
      ...cylinder(0.3, 0.45, 0.12, 0.62, 0.59, 0.56, 16, hull),
      ...cylinder(0.3, 0.45, 0.34, 0.39, 0.605, 0.605, 16, iron),
      ...cylinder(0.3, 0.45, 0.61, 0.85, 0.56, 0.33, 16, iron),
      ...cylinder(0.26, 0.61, 0.84, 1.13, 0.175, 0.165, 14, hull),
      ...cylinder(0.26, 0.61, 1.09, 1.18, 0.22, 0.2, 14, iron),
      ...box([0.93, 0.1, 0.12], [1.38, 0.82, 0.6], iron),
      ...box([0.62, 0.3, 0.62], [1.42, 0.6, 0.8], hull),
      ...box([0.05, -0.06, 0.18], [0.54, 0.03, 0.45], hearth),
    ];
  },

  // 7. Starling Aerodrome: Airfield tarmac pad with sculpted swept-wing glider on steel pylons
  'starling-aerodrome': ({ primary, accent, frame }) => {
    const wingMat = texturedThemeMat(primary, 'fabric', 127);
    const trimMat = texturedThemeMat(accent, 'metal', 131);
    const steelMat = texturedThemeMat(frame, 'metal', 137);
    return [
      ...foundation(1, frame),
      ...box([-0.32, -0.07, 0.23], [1.28, 0.07, 0.44], trimMat),
      ...box([0.97, -0.125, 0.22], [1.32, 0.125, 0.56], wingMat),
      ...quad(
        [
          [-0.33, -0.31, 0.67],
          [1.35, -0.04, 0.61],
          [0.6, 0.41, 0.55],
          [-0.18, 0.32, 0.63],
        ],
        wingMat,
      ),
      ...quad(
        [
          [-0.33, -0.31, 0.63],
          [1.35, -0.04, 0.57],
          [0.6, 0.41, 0.51],
          [-0.18, 0.32, 0.59],
        ],
        wingMat,
      ),
      ...beam([-0.3, -0.3, 0.67], [1.32, -0.05, 0.61], 0.038, trimMat),
      ...beam([0.12, -0.13, 0.12], [0.28, 0, 0.51], 0.066, steelMat),
      ...beam([0.86, 0.14, 0.12], [0.68, 0, 0.51], 0.066, steelMat),
    ];
  },

  // 8. Moss Lanterns: Pagoda garden pavilion with glowing corner lanterns & mossy fern clusters!
  'moss-lanterns': ({ primary, accent, frame }) => {
    const roof = texturedThemeMat(primary, 'stone', 139);
    const trim = texturedThemeMat(frame, 'wood', 149);
    const glow = texturedThemeMat(accent, 'glow', 151);
    return [
      ...foundation(2, primary),
      ...[-0.27, 1.27].flatMap((x, xi) =>
        [-0.27, 1.27].flatMap((y, yi) => [
          ...post(x, y, 0.92, trim),
          ...box([x - 0.082, y - 0.082, 0.47], [x + 0.082, y + 0.082, 0.69], glow),
          ...leafCluster(
            [x * 0.9, y * 0.9, 0.2],
            [0.13, 0.12, 0.08],
            lmFoliageSun,
            lmFoliageDeep,
            840 + xi * 2 + yi,
            7,
          ),
        ]),
      ),
      ...cylinder(0.5, 0.5, 0.79, 1.12, 1.32, 0.74, 4, trim, { phase: Math.PI / 4 }),
      ...cylinder(0.5, 0.5, 1.09, 1.43, 0.74, 0.03, 4, roof, { phase: Math.PI / 4 }),
      ...cylinder(0.5, 0.5, 1.41, 1.58, 0.09, 0.03, 10, glow),
    ];
  },

  // 9. Winter Weir: Frosted stone sluice weir & cascading crystalline ice sheet
  'winter-weir': ({ primary, accent, frame }) => {
    const ice = texturedThemeMat(accent, 'glass', 157);
    const snow = texturedThemeMat(primary, 'stone', 163);
    return [
      ...foundation(1, primary),
      ...wallBetweenTowers(frame, accent, 'weir'),
      ...box([-0.36, -0.4, 0.12], [1.36, -0.13, 0.18], ice),
      ...box([-0.26, 0.12, 0.17], [1.26, 0.35, 0.22], snow),
    ];
  },

  // 10. Juniper Ridge: Rustic timber alpine fire-lookout tower surrounded by 4 botanical evergreen pines!
  'juniper-ridge': ({ primary, accent }) => {
    const cabinWood = texturedThemeMat(primary, 'wood', 167);
    const roofMat = texturedThemeMat(accent, 'wood', 173);
    return [
      ...foundation(2, primary),
      ...[0.26, 0.74].flatMap((x) => [0.24, 0.76].flatMap((y) => post(x, y, 1.05, lmBark))),
      ...beam([0.26, 0.24, 0.2], [0.74, 0.24, 0.63], 0.03, lmBark),
      ...beam([0.26, 0.76, 0.2], [0.74, 0.76, 0.63], 0.03, lmBark),
      ...box([0.11, 0.11, 0.62], [0.89, 0.91, 0.76], cabinWood),
      ...box([0.1, 0.1, 0.96], [0.9, 0.9, 1.03], lmBark),
      ...cylinder(0.5, 0.5, 1.02, 1.46, 0.62, 0.04, 4, roofMat, { phase: Math.PI / 4 }),
      // Four lush botanical juniper pine trees (NO low-poly cones!)
      ...[
        [-0.02, 1.12],
        [1.18, 1.08],
        [-0.08, -0.02],
        [1.08, 0.06],
      ].flatMap(([x, y], i) => alpineJuniper(x!, y!, 0.12, 850 + i * 5)),
    ];
  },

  // 11. Orchard Fair: Striped woven-canvas market stall with scalloped valance & harvest counters!
  'orchard-fair': ({ primary, accent, frame }) => {
    const stripeA = texturedThemeMat(primary, 'fabric', 179);
    const stripeB = texturedThemeMat(accent, 'fabric', 181);
    const wood = texturedThemeMat(frame, 'wood', 191);
    return [
      ...foundation(1, frame),
      ...[-0.38, 1.38].flatMap((x) => [-0.34, 0.34].flatMap((y) => post(x, y, 0.81, lmBark))),
      ...tent(0.43, 0.74, 1.18, (i) => (i % 2 ? stripeA : stripeB), true),
      ...[0, 0.97].flatMap((x, i) => [
        ...box([x - 0.29, -0.22, 0.12], [x + 0.28, 0.25, 0.31], wood),
        ...box([x - 0.33, -0.26, 0.3], [x + 0.32, 0.3, 0.37], stripeA),
        ...leafCluster([x, 0, 0.43], [0.2, 0.15, 0.08], lmFoliageSun, lmFoliageDeep, 870 + i, 7),
      ]),
    ];
  },

  // 12. Tideglass Reef: Carved limestone tidepool sanctuary with sculpted branching coral spires!
  'tideglass-reef': ({ primary, accent, frame }) => {
    const pool = texturedThemeMat(accent, 'glass', 193);
    const coral = texturedThemeMat(primary, 'stone', 197);
    const rock = texturedThemeMat(frame, 'stone', 199);
    return [
      ...foundation(2, frame),
      ...cylinder(0.5, 0.5, 0.11, 0.19, 0.74, 0.72, 18, pool),
      ...[
        [-0.05, 0.15],
        [0.32, 1.15],
        [1, -0.14],
        [1.17, 0.76],
        [0.78, 1.18],
      ].flatMap(([x, y], i) => {
        const z = 0.56 + (i % 3) * 0.23;
        return [
          ...cylinder(x!, y!, 0.11, 0.22, 0.24, 0.19, 10, rock),
          ...cylinder(x!, y!, 0.18, z, 0.16, 0.065, 10, coral),
          ...beam([x!, y!, z * 0.62], [x! - 0.13, y! + 0.11, z + 0.12], 0.072, coral),
          ...beam([x!, y!, z * 0.5], [x! + 0.12, y! - 0.1, z * 0.88], 0.064, coral),
          ...cylinder(
            x!,
            y!,
            z - 0.04,
            z + 0.04,
            0.095,
            0.055,
            10,
            texturedThemeMat(accent, 'glow', 211 + i),
          ),
        ];
      }),
    ];
  },
};
