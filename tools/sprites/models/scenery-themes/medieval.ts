import { beam, box, cylinder, loft, polygon, quad, translateMesh } from '../../mesh';
import type { Mesh, Vec3 } from '../../mesh';
import { edge, ellipsoid, glow, line, paint, turn } from './landmark-mesh';

const granite = { ...paint('stone'), finish: 'masonry' } as const;
const mortar = paint('stone', -2);
const trim = paint('animal-ivory');
const oak = { ...paint('wood', -1), finish: 'wood' } as const;
const cedar = { ...paint('timber'), finish: 'wood' } as const;
const slate = paint('blue', -1);
const iron = { ...paint('steel'), finish: 'metal' } as const;
const dark = paint('animal-slate', -2);
const red = paint('red', 1);
const gold = paint('yellow', 1);
const water = paint('signal', 1);

function turretRoof(x = 0, y = 0, z = 0, radius = 0.45): Mesh {
  const profile: readonly [number, number][] = [
    [0, 1],
    [0.07, 0.96],
    [0.21, 0.65],
    [0.45, 0.36],
    [0.77, 0.06],
  ];
  return [
    ...turn(
      x,
      y,
      profile.map(([dz, r], i) => [z + dz, r * radius, i % 2 ? paint('blue') : slate]),
      12,
    ),
    ...Array.from({ length: 12 }, (_, i) => {
      const angle = (i * Math.PI) / 6;
      return line(
        profile.map(([dz, r]) => [
          x + r * radius * Math.cos(angle),
          y + r * radius * Math.sin(angle),
          z + dz + 0.015,
        ]),
        0.02,
        dark,
      );
    }).flat(),
    ...cylinder(x, y, z + 0.74, z + 0.87, 0.04, 0.019, 8, gold),
  ];
}

function stoneTower(x: number, y: number, height: number): Mesh {
  return [
    ...turn(
      x,
      y,
      [
        [0, 0.414, granite],
        [0.13, 0.39, mortar],
        [0.24, 0.336, granite],
        [height - 0.3, 0.313, granite],
        [height - 0.19, 0.408, trim],
        [height, 0.408, granite],
      ],
      12,
    ),
    ...Array.from({ length: 12 }, (_, i) => {
      const a = (i * Math.PI) / 6;
      return box(
        [x + 0.334 * Math.cos(a) - 0.064, y + 0.334 * Math.sin(a) - 0.064, height - 0.015],
        [x + 0.334 * Math.cos(a) + 0.064, y + 0.334 * Math.sin(a) + 0.064, height + 0.17],
        i % 2 ? granite : trim,
      );
    }).flat(),
    ...[0.48, 1.31, 1.94].flatMap((z) => [
      ...box([x - 0.05, y + 0.303, z], [x + 0.05, y + 0.329, z + 0.22], dark),
      ...box([x - 0.091, y + 0.278, z - 0.024], [x + 0.091, y + 0.343, z], trim),
      ...box([x + 0.296, y - 0.049, z + 0.1], [x + 0.325, y + 0.049, z + 0.31], dark),
    ]),
  ];
}

function stoneArch(cx: number, y: number, bottom: number, radius: number): Mesh {
  return Array.from({ length: 9 }, (_, i) => {
    const a = (i / 9) * Math.PI + 0.018;
    const b = ((i + 1) / 9) * Math.PI - 0.018;
    const point = (angle: number, r: number, dy: number): Vec3 => [
      cx + r * Math.cos(angle),
      y + dy,
      bottom + r * Math.sin(angle),
    ];
    const panel = (dy: number): readonly [Vec3, Vec3, Vec3, Vec3] => [
      point(a, radius, dy),
      point(b, radius, dy),
      point(b, radius + 0.17, dy),
      point(a, radius + 0.17, dy),
    ];
    const front = panel(0.12);
    const back = panel(-0.16);
    const mat = i === 4 ? trim : granite;
    return [
      ...quad(front, mat),
      ...quad(back, mat),
      ...loft([...front, front[0]], [...back, back[0]], mat),
    ];
  }).flat();
}

function keep(): Mesh {
  return [
    ...box([-0.46, -0.43, 0], [2.46, 1.45, 0.09], mortar),
    ...box([0.23, -0.26, 0.08], [1.76, 0.92, 2.16], granite),
    ...box([0.19, -0.3, 1.94], [1.8, 1.02, 2.03], trim),
    ...[-0.025, 1.99].flatMap((x) => stoneTower(x, 1, 2.66)),
    ...stoneTower(1.89, -0.01, 2.32),
    ...turretRoof(1.89, -0.01, 2.44, 0.42),
    ...stoneTower(0, -0.02, 2.38),
    ...turretRoof(0, -0.02, 2.49, 0.42),
    ...box([0.61, 0.925, 0.1], [1.39, 0.985, 0.67], dark),
    ...polygon(
      [
        [0.61, 0.98, 0.67],
        [1.39, 0.98, 0.67],
        [1, 0.985, 1.08],
      ],
      dark,
    ),
    ...stoneArch(1, 1.032, 0.67, 0.39),
    ...[0.69, 0.84, 1, 1.16, 1.31].flatMap((x) =>
      beam([x, 0.995, 0.12], [x, 0.998, 0.96 - Math.abs(x - 1) * 0.67], 0.039, oak),
    ),
    ...[0.52, 0.82, 1.13, 1.43].flatMap((x) =>
      box([x, 0.88, 2.06], [x + 0.15, 1.04, 2.31], granite),
    ),
    ...beam([0.92, 0.37, 2.14], [0.92, 0.37, 3.48], 0.053, oak),
    ...polygon(
      [
        [0.92, 0.37, 3.43],
        [1.67, 0.44, 3.33],
        [1.39, 0.41, 3.22],
        [1.65, 0.44, 3.12],
        [0.92, 0.37, 3.16],
      ],
      red,
    ),
    ...box([0.815, 1.015, 1.3], [1.185, 1.054, 1.75], red),
    ...line(
      [
        [0.85, 1.06, 1.64],
        [0.94, 1.06, 1.47],
        [1, 1.06, 1.61],
        [1.065, 1.06, 1.47],
        [1.15, 1.06, 1.64],
      ],
      0.03,
      gold,
    ),
  ];
}

function drawbridge(): Mesh {
  return [
    ...[-0.32, 1.32].flatMap((x) => [
      ...box([x - 0.155, -0.32, 0], [x + 0.155, 0.28, 0.12], mortar),
      ...Array.from({ length: 5 }, (_, course) => {
        const z = 0.12 + course * 0.184;
        return box(
          [x - 0.142, -0.24, z],
          [x + 0.142, 0.21 + (course % 2) * 0.027, z + 0.172],
          course % 3 ? granite : trim,
        );
      }).flat(),
      ...beam(
        [x + (x < 0.5 ? -0.02 : 0.02), 0.266, 0.92],
        [x + (x < 0.5 ? -0.02 : 0.02), 0.42, 0.15],
        0.028,
        iron,
      ),
    ]),
    ...stoneArch(0.5, 0.07, 0.85, 0.67),
    ...box([-0.34, -0.02, 1.54], [1.34, 0.196, 1.64], mortar),
    ...[0.04, 0.27, 0.5, 0.73, 0.96].flatMap((x) =>
      beam([x, -0.06, 1.1], [x, -0.06, 1.38], 0.042, oak),
    ),
    ...beam([-0.14, -0.06, 1.24], [1.14, -0.06, 1.24], 0.05, iron),
  ];
}

function paladin(): Mesh {
  return [
    ...box([-0.39, -0.43, 0], [0.42, 0.43, 0.13], mortar),
    ...box([-0.33, -0.36, 0.13], [0.36, 0.36, 0.23], granite),
    ...[-0.129, 0.122].flatMap((y) => [
      ...ellipsoid([0.059, y, 0.283], [0.165, 0.091, 0.056], iron),
      ...line(
        [
          [-0.011, y, 0.3],
          [0.045, y, 0.591],
          [-0.048, y, 0.817],
        ],
        0.133,
        iron,
      ),
      ...ellipsoid([0.057, y, 0.587], [0.069, 0.079, 0.081], trim),
    ]),
    ...ellipsoid([-0.04, 0, 1.033], [0.18, 0.246, 0.299], iron),
    ...ellipsoid([-0.042, 0, 1.383], [0.151, 0.169, 0.189], iron),
    ...box([0.069, -0.107, 1.381], [0.121, 0.107, 1.423], dark),
    ...beam([-0.105, 0, 1.56], [-0.296, 0, 1.5], 0.101, red),
    ...[-1, 1].flatMap((side) => [
      ...ellipsoid([-0.045, side * 0.238, 1.201], [0.143, 0.123, 0.118], iron),
      ...beam([-0.033, side * 0.25, 1.14], [0.152, side * 0.253, 0.822], 0.11, iron),
    ]),
    ...polygon(
      [
        [0.204, 0.065, 1.033],
        [0.195, 0.423, 1.116],
        [0.218, 0.442, 0.828],
        [0.246, 0.303, 0.606],
        [0.233, 0.09, 0.775],
      ],
      red,
    ),
    ...line(
      [
        [0.215, 0.09, 1.015],
        [0.208, 0.409, 1.084],
        [0.227, 0.424, 0.833],
        [0.253, 0.3, 0.64],
        [0.242, 0.108, 0.78],
        [0.215, 0.09, 1.015],
      ],
      0.035,
      gold,
    ),
    ...beam([0.286, -0.27, 0.26], [0.185, -0.25, 0.95], 0.05, trim, 0.025),
    ...beam([0.195, -0.37, 0.83], [0.195, -0.13, 0.83], 0.055, gold),
  ];
}

function standard(): Mesh {
  return [
    ...cylinder(-0.26, -0.05, 0, 0.15, 0.15, 0.12, 8, granite),
    ...beam([-0.26, -0.05, 0.12], [-0.26, -0.05, 1.66], 0.059, oak),
    ...beam([-0.35, -0.05, 1.52], [0.445, -0.05, 1.52], 0.059, gold),
    ...polygon(
      [
        [-0.219, -0.047, 1.5],
        [0.383, -0.035, 1.5],
        [0.392, 0.019, 0.65],
        [0.069, 0.037, 0.798],
        [-0.217, 0.018, 0.65],
      ],
      red,
    ),
    ...polygon(
      [
        [-0.096, -0.006, 1.36],
        [0.113, -0.003, 1.224],
        [0.24, -0.006, 1.396],
        [0.18, 0.009, 1.094],
        [0.087, 0.009, 1.16],
        [-0.084, 0.009, 1.043],
      ],
      gold,
    ),
    ...line(
      [
        [-0.116, 0.012, 0.961],
        [0.029, 0.013, 0.909],
        [0.15, 0.013, 1.024],
        [0.12, 0.014, 1.194],
        [0.235, 0.015, 1.228],
        [0.286, 0.017, 1.178],
      ],
      0.034,
      gold,
    ),
    ...ellipsoid([-0.26, -0.05, 1.66], [0.054, 0.056, 0.103], gold, 8),
  ];
}

function battlement(): Mesh {
  return [
    // Recessed mortar core so individual dressed granite blocks stand out with crisp 3D depth.
    ...box([0.394, -0.49, 0], [0.456, 0.49, 0.78], mortar),
    ...Array.from({ length: 4 }, (_, row) =>
      Array.from({ length: 4 }, (_, col) => {
        const y = -0.49 + col * 0.25 + (row % 2) * 0.059;
        return box(
          [0.378, y, row * 0.177],
          [0.472, Math.min(0.49, y + 0.227), row * 0.177 + 0.158],
          (row + col) % 3 ? granite : trim,
        );
      }).flat(),
    ).flat(),
    ...box([0.372, -0.49, 0.731], [0.478, 0.49, 0.821], trim),
    ...[-0.49, -0.095, 0.296].flatMap((y) => [
      ...edge(y, y + 0.185, 0.811, 1.068, granite),
      ...box([0.372, y, 1.067], [0.478, y + 0.185, 1.111], trim),
    ]),
  ];
}

function guildhall(): Mesh {
  const profile: Vec3[] = [
    [-0.44, 0, 1.42],
    [-0.22, 0, 1.66],
    [0.5, 0, 2.29],
    [1.22, 0, 1.66],
    [1.45, 0, 1.42],
  ];
  return [
    ...box([-0.414, -0.389, 0], [1.41, 0.43, 0.2], granite),
    ...box([-0.376, -0.33, 0.2], [1.376, 0.363, 1.42], trim),
    ...polygon(
      profile.map(([x, , z]) => [x, 0.357, z]),
      trim,
    ),
    ...[0.23, 0.74, 1.4].flatMap((z) => beam([-0.385, 0.373, z], [1.385, 0.373, z], 0.056, oak)),
    ...[-0.337, 0.243, 0.751, 1.344].flatMap((x) =>
      beam([x, 0.376, 0.21], [x, 0.376, 1.41], 0.066, oak),
    ),
    ...[-0.29, 0.795].flatMap((x) => [
      ...beam([x, 0.38, 0.77], [x + 0.5, 0.38, 1.389], 0.053, oak),
      ...box([x + 0.13, 0.383, 0.91], [x + 0.33, 0.416, 1.2], dark),
      ...beam([x + 0.23, 0.425, 0.91], [x + 0.23, 0.425, 1.2], 0.025, cedar),
    ]),
    ...box([0.283, 0.374, 0.202], [0.718, 0.422, 0.713], oak),
    ...box([0.379, 0.385, 1.48], [0.618, 0.42, 1.76], dark),
    ...Array.from({ length: 8 }, (_, i) => {
      const y = -0.467 + i * 0.116;
      return loft(
        profile.map(([x, , z]) => [x, y, z]),
        profile.map(([x, , z]) => [x, y + 0.113, z]),
        i % 2 ? slate : paint('blue'),
      );
    }).flat(),
    ...line(
      profile.map(([x, , z]) => [x, 0.462, z]),
      0.057,
      oak,
    ),
    ...box([-0.22, -0.3, 1.52], [-0.04, -0.108, 2.049], granite),
  ];
}

function fountain(): Mesh {
  return [
    ...turn(
      0,
      0,
      [
        [0, 0.425, mortar],
        [0.075, 0.444, granite],
        [0.19, 0.42, granite],
        [0.22, 0.45, trim],
      ],
      12,
    ),
    ...cylinder(0, 0, 0.223, 0.229, 0.375, 0.375, 12, water),
    ...turn(
      0,
      0,
      [
        [0.22, 0.132, granite],
        [0.51, 0.08, granite],
        [0.655, 0.274, trim],
        [0.734, 0.286, granite],
      ],
      12,
    ),
    ...cylinder(0, 0, 0.735, 0.74, 0.242, 0.242, 12, water),
    ...turn(
      0,
      0,
      [
        [0.74, 0.093, granite],
        [0.9, 0.062, granite],
        [1.037, 0.089, trim],
      ],
      8,
    ),
    ...[0.15, 2.18, 4.27].flatMap((angle) =>
      line(
        [
          [0.25 * Math.cos(angle), 0.25 * Math.sin(angle), 0.746],
          [0.339 * Math.cos(angle), 0.339 * Math.sin(angle), 0.616],
          [0.367 * Math.cos(angle), 0.367 * Math.sin(angle), 0.229],
        ],
        0.042,
        paint('foam', 1),
      ),
    ),
    ...ellipsoid([0, 0, 0.998], [0.064, 0.062, 0.124], paint('foam')),
  ];
}

function stocks(): Mesh {
  return [
    ...[-0.365, 0.32].flatMap((x) => [
      ...box([x - 0.07, -0.32, 0], [x + 0.069, 0.39, 0.086], oak),
      ...beam([x, 0, 0.08], [x, 0, 0.78], 0.104, oak),
      ...beam([x, 0.01, 0.52], [x, 0.29, 0.08], 0.064, cedar),
      ...ellipsoid([x, 0.109, 0.66], [0.036, 0.024, 0.036], iron, 8),
    ]),
    ...box([-0.36, -0.066, 0.36], [0.324, 0.082, 0.584], cedar),
    ...box([-0.36, -0.063, 0.599], [0.324, 0.078, 0.755], cedar),
    ...[-0.229, -0.015, 0.198].flatMap((x) =>
      ellipsoid([x, 0.084, 0.58], [x === -0.015 ? 0.088 : 0.058, 0.018, 0.072], dark, 9),
    ),
    ...box([0.268, 0.082, 0.499], [0.347, 0.112, 0.705], iron),
  ];
}

function brazier(): Mesh {
  return [
    ...[0.2, 2.26, 4.31].flatMap((a) =>
      beam(
        [0.245 * Math.cos(a), 0.245 * Math.sin(a), 0.025],
        [0.122 * Math.cos(a), 0.122 * Math.sin(a), 0.481],
        0.074,
        dark,
      ),
    ),
    ...turn(
      0,
      0,
      [
        [0.43, 0.104, dark],
        [0.52, 0.182, iron],
        [0.7, 0.267, dark],
        [0.76, 0.29, iron],
      ],
      10,
    ),
    ...cylinder(0, 0, 0.762, 0.779, 0.242, 0.245, 10, glow('red')),
    ...[
      [-0.12, 0.071],
      [0.072, 0.079],
      [0.03, -0.1],
    ].flatMap(([x, y], i) =>
      turn(
        x!,
        y!,
        [
          [0.75, 0.104, red],
          [0.876, 0.084, glow('orange')],
          [1.15 + (i % 2) * 0.14, 0, glow('yellow')],
        ],
        6,
      ),
    ),
  ];
}

function pavilion(): Mesh {
  return [
    ...box([-0.44, -0.442, 0], [1.44, 0.438, 0.08], granite),
    ...[-0.31, 1.31].flatMap((x) =>
      [-0.314, 0.314].flatMap((y) => beam([x, y, 0.07], [x, y, 1], 0.082, oak)),
    ),
    ...Array.from({ length: 8 }, (_, i) => {
      const x = -0.451 + i * 0.237;
      const mat = i % 2 ? trim : red;
      const section = (dx: number): Vec3[] => [
        [dx, -0.447, 1.04],
        [dx, -0.273, 1.17],
        [dx, 0, 1.7],
        [dx, 0.27, 1.17],
        [dx, 0.445, 1.04],
      ];
      return [
        ...loft(section(x), section(x + 0.236), mat),
        ...polygon(
          [
            [x, 0.446, 1.056],
            [x + 0.236, 0.446, 1.056],
            [x + 0.128, 0.451, 0.9],
          ],
          mat,
        ),
      ];
    }).flat(),
    ...beam([0.5, 0, 1.66], [0.5, 0, 2.09], 0.052, oak),
    ...polygon(
      [
        [0.5, 0, 2.09],
        [0.9, 0.07, 1.999],
        [0.5, 0, 1.899],
      ],
      red,
    ),
    ...beam([-0.442, 0, 1.705], [1.441, 0, 1.705], 0.033, gold),
  ];
}

function rook(): Mesh {
  return [
    ...turn(
      0,
      0,
      [
        [0, 0.31, mortar],
        [0.14, 0.276, granite],
        [0.39, 0.2, oak],
        [0.46, 0.245, cedar],
      ],
      8,
    ),
    ...ellipsoid([-0.044, 0, 0.63], [0.223, 0.155, 0.228], paint('grass')),
    ...ellipsoid([0.076, 0, 0.827], [0.118, 0.104, 0.127], paint('green', 1)),
    ...polygon(
      [
        [0.151, -0.062, 0.848],
        [0.338, 0, 0.795],
        [0.15, 0.062, 0.827],
      ],
      gold,
    ),
    ...beam([-0.169, 0, 0.621], [-0.375, 0, 0.522], 0.075, paint('green', -1)),
    ...[-1, 1].flatMap((s) => [
      ...ellipsoid([-0.082, s * 0.114, 0.643], [0.161, 0.061, 0.095], paint('green')),
      ...ellipsoid([0.122, s * 0.09, 0.855], [0.025, 0.015, 0.025], dark, 7),
    ]),
  ];
}

function lookout(): Mesh {
  return [
    ...box([-0.44, -0.44, 0], [1.43, 1.43, 0.09], mortar),
    ...[0.1, 0.93].flatMap((x) =>
      [0.09, 0.94].flatMap((y) => beam([x, y, 0.08], [x, y, 1.49], 0.145, oak)),
    ),
    ...line(
      [
        [0.1, 0.94, 0.16],
        [0.94, 0.94, 1.26],
        [0.94, 0.09, 0.17],
      ],
      0.087,
      cedar,
    ),
    ...box([-0.018, -0.02, 1.13], [1.06, 1.06, 1.37], cedar),
    ...turretRoof(0.52, 0.52, 1.38, 0.77),
    ...[-0.22, 1.22].flatMap((x) =>
      ellipsoid([x, 1.14, 0.26], [0.217, 0.238, 0.27], paint('green'), 9),
    ),
    ...translateMesh(beam([0.22, 0, 0.17], [0.22, 0, 1.15], 0.056, cedar), 0, 1.02, 0),
    ...[0.22, 0.41, 0.6, 0.79, 0.99].flatMap((z) =>
      beam([0.19, 1.02, z], [0.39, 1.02, z], 0.044, cedar),
    ),
  ];
}

function splitRail(): Mesh {
  return [
    ...[-0.39, 0.385].flatMap((y) => [
      ...cylinder(0.42, y, 0, 0.89, 0.077, 0.069, 7, oak),
      ...cylinder(0.42, y, 0.89, 0.978, 0.069, 0, 7, cedar),
    ]),
    ...beam([0.416, -0.49, 0.38], [0.413, 0.49, 0.44], 0.075, cedar),
    ...beam([0.419, -0.49, 0.716], [0.417, 0.49, 0.693], 0.084, oak),
    ...beam([0.417, -0.36, 0.42], [0.422, 0.35, 0.701], 0.047, cedar),
  ];
}

export const MEDIEVAL_MODELS = {
  'juniper-ridge-small': rook,
  'juniper-ridge-large': lookout,
  'juniper-ridge-wall': splitRail,
  'juniper-ridge-roof': turretRoof,
  'juniper-ridge-keep': keep,
  'juniper-ridge-drawbridge': drawbridge,
  'juniper-ridge-knight': paladin,
  'juniper-ridge-banner': standard,
  'juniper-ridge-battlement': battlement,
  'juniper-ridge-tudor': guildhall,
  'juniper-ridge-fountain': fountain,
  'juniper-ridge-stocks': stocks,
  'juniper-ridge-brazier': brazier,
  'juniper-ridge-pavilion': pavilion,
};
