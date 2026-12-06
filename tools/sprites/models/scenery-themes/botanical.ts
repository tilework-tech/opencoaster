import { beam, box, cylinder, loft, polygon, quad } from '../../mesh';
import type { Mesh, Vec3 } from '../../mesh';
import { edge, ellipsoid, glow, line, paint, turn } from './landmark-mesh';
import { arch, flower, lantern, leaf, steppingBase } from './park-mesh';

const iron = { ...paint('green', -2), finish: 'metal' } as const;
const verdigris = { ...paint('signal', -1), finish: 'metal' } as const;
const brass = { ...paint('yellow', 1), finish: 'metal' } as const;
const clay = { ...paint('brick', 1), finish: 'masonry' } as const;
const stone = { ...paint('animal-ivory'), finish: 'masonry' } as const;
const glass = { ...paint('signal'), finish: 'glass' } as const;
const paleGlass = { ...paint('foam', 1), finish: 'glass' } as const;
const water = paint('blue', 1);
const pink = paint('pink', 1);
const purple = paint('purple', 1);
const red = paint('red', 1);
const green = paint('green');
const lime = paint('grass', 1);

function planter(x: number, y: number, z: number, radius: number): Mesh {
  return [
    ...cylinder(x, y, z, z + 0.22, radius * 0.67, radius, 14, clay),
    ...cylinder(x, y, z + 0.185, z + 0.244, radius * 1.045, radius * 1.045, 14, clay),
    ...cylinder(x, y, z + 0.246, z + 0.252, radius * 0.88, radius * 0.88, 14, iron),
    ...Array.from({ length: 10 }, (_, i) => {
      const a = (i * Math.PI) / 5;
      return flower(
        x + Math.cos(a) * radius * 0.7,
        y + Math.sin(a) * radius * 0.7,
        z + 0.31 + (i % 2) * 0.038,
        0.053,
        i % 2 ? pink : purple,
        brass,
      );
    }).flat(),
  ];
}

function cloche(): Mesh {
  return [
    ...planter(0, 0, 0, 0.35),
    ...turn(
      0,
      0,
      [
        [0.25, 0.184, verdigris],
        [0.29, 0.183, paleGlass],
        [0.59, 0.18, glass],
        [0.69, 0.14, paleGlass],
        [0.756, 0.075, paleGlass],
        [0.796, 0.034, brass],
        [0.831, 0.052, brass],
      ],
      14,
    ),
    ...line(
      [
        [0.107, 0.13, 0.335],
        [0.112, 0.131, 0.58],
        [0.08, 0.102, 0.682],
      ],
      0.019,
      paleGlass,
    ),
    ...[-0.225, 0, 0.225].flatMap((x) =>
      ellipsoid([x, 0.24, 0.105], [0.044, 0.023, 0.055], brass, 7),
    ),
  ];
}

function vault(
  cx: number,
  cy: number,
  z: number,
  rx: number,
  ry: number,
  rise: number,
  bays: number,
): Mesh {
  const profile = (y: number): Vec3[] =>
    Array.from({ length: 11 }, (_, i) => {
      const a = (i * Math.PI) / 10;
      return [cx - Math.cos(a) * rx, y, z + Math.sin(a) * rise];
    });
  const stations = Array.from({ length: bays + 1 }, (_, i) => cy - ry + (i * 2 * ry) / bays);
  return [
    ...stations.flatMap((y) => line(profile(y), 0.039, iron)),
    ...stations.slice(1).flatMap((y, i) => {
      const front = profile(y);
      const back = profile(stations[i]);
      return [
        ...front
          .slice(1)
          .flatMap((point, j) =>
            quad([front[j], point, back[j + 1], back[j]], (i + j) % 4 ? glass : paleGlass),
          ),
        ...front.flatMap((point, j) =>
          beam(point, back[j], j % 2 === 0 ? 0.022 : 0.014, verdigris),
        ),
      ];
    }),
  ];
}

function glassWall(): Mesh {
  return [
    ...edge(-0.476, 0.476, 0, 0.176, stone),
    ...edge(-0.477, 0.477, 0.859, 0.955, iron),
    ...box([0.393, -0.441, 0.14], [0.442, 0.441, 0.88], glass),
    ...[-0.437, -0.218, 0, 0.218, 0.437].flatMap((y) => [
      ...cylinder(0.424, y, 0.126, 0.986, 0.036, 0.031, 8, iron),
      ...beam([0.453, y, 0.815], [0.453, y, 0.922], 0.039, brass),
    ]),
    ...[-0.33, -0.11, 0.11, 0.33].flatMap((y) =>
      line(
        [
          [0.447, y - 0.08, 0.49],
          [0.447, y, 0.67],
          [0.447, y + 0.08, 0.49],
          [0.447, y, 0.33],
          [0.447, y - 0.08, 0.49],
        ],
        0.023,
        verdigris,
      ),
    ),
    ...edge(-0.461, 0.461, 0.461, 0.501, iron),
  ];
}

function conservatory(): Mesh {
  const cx = 0.5;
  const cy = 0.5;
  return [
    ...steppingBase(cx, cy, 0.944, 0.945, clay, stone),
    ...cylinder(cx, cy, 0.18, 0.319, 0.812, 0.796, 16, clay),
    ...cylinder(cx, cy, 0.31, 0.965, 0.779, 0.766, 16, glass),
    ...cylinder(cx, cy, 0.941, 0.991, 0.803, 0.809, 16, brass),
    ...turn(
      cx,
      cy,
      [
        [0.966, 0.772, paleGlass],
        [1.188, 0.725, glass],
        [1.422, 0.581, paleGlass],
        [1.589, 0.353, glass],
        [1.665, 0.097, paleGlass],
      ],
      16,
    ),
    ...Array.from({ length: 16 }, (_, i) => {
      const a = (i * Math.PI) / 8;
      const pt = (r: number, z: number): Vec3 => [cx + r * Math.cos(a), cy + r * Math.sin(a), z];
      return [
        ...line(
          [
            pt(0.785, 0.318),
            pt(0.78, 0.98),
            pt(0.734, 1.192),
            pt(0.589, 1.426),
            pt(0.36, 1.593),
            pt(0.104, 1.672),
          ],
          0.039,
          iron,
        ),
        ...beam(
          pt(0.786, 0.678),
          [cx + 0.786 * Math.cos(a + Math.PI / 8), cy + 0.786 * Math.sin(a + Math.PI / 8), 0.678],
          0.025,
          verdigris,
        ),
      ];
    }).flat(),
    ...cylinder(cx, cy, 1.641, 1.75, 0.112, 0.055, 9, brass),
    ...ellipsoid([cx, cy, 1.766], [0.056, 0.056, 0.074], brass, 9),
    ...box([0.322, 1.258, 0.17], [0.678, 1.325, 0.827], iron),
    ...box([0.366, 1.328, 0.25], [0.633, 1.351, 0.739], paleGlass),
    ...beam([0.5, 1.352, 0.232], [0.5, 1.352, 0.777], 0.023, iron),
    ...planter(-0.184, 1.134, 0.18, 0.19),
    ...planter(1.184, 1.134, 0.18, 0.19),
  ];
}

function gazebo(): Mesh {
  return [
    ...steppingBase(0.5, 0, 0.934, 0.443, stone, clay),
    ...[-0.25, 0.5, 1.25].flatMap((x) =>
      [-0.31, 0.31].flatMap((y) => [
        ...cylinder(x, y, 0.16, 1.2, 0.034, 0.024, 9, iron),
        ...line(
          [
            [x, y, 0.74],
            [x + 0.09, y, 0.947],
            [x, y, 1.114],
            [x - 0.09, y, 0.947],
            [x, y, 0.74],
          ],
          0.024,
          verdigris,
        ),
        ...ellipsoid([x, y, 1.066], [0.05, 0.05, 0.055], brass, 8),
      ]),
    ),
    ...loft(
      [
        [-0.394, -0.418, 1.151],
        [-0.285, -0.324, 1.263],
        [0.5, -0.08, 1.687],
        [1.285, -0.324, 1.263],
        [1.394, -0.418, 1.151],
      ],
      [
        [-0.394, 0.418, 1.151],
        [-0.285, 0.324, 1.263],
        [0.5, 0.08, 1.687],
        [1.285, 0.324, 1.263],
        [1.394, 0.418, 1.151],
      ],
      verdigris,
    ),
    ...[-1, 1].flatMap((s) => [
      ...polygon(
        [
          [-0.394, s * 0.418, 1.151],
          [0.5, s * 0.08, 1.687],
          [1.394, s * 0.418, 1.151],
        ],
        iron,
      ),
      ...line(
        [
          [-0.394, s * 0.425, 1.157],
          [0.5, s * 0.08, 1.69],
          [1.394, s * 0.425, 1.157],
        ],
        0.04,
        brass,
      ),
    ]),
    ...cylinder(0.5, 0, 1.627, 1.79, 0.08, 0.016, 8, brass),
  ];
}

function pyramid(): Mesh {
  return [
    ...steppingBase(0, 0, 0.442, 0.442, stone, clay),
    ...[0.368, 0.283, 0.199, 0.109].flatMap((r, level) => {
      const z = 0.18 + level * 0.26;
      return [
        ...cylinder(0, 0, z, z + 0.218, r * 0.93, r, 14, clay),
        ...cylinder(0, 0, z + 0.208, z + 0.23, r * 1.04, r * 1.04, 14, stone),
        ...Array.from({ length: 14 - level * 3 }, (_, i) => {
          const a = (i * 2 * Math.PI) / (14 - level * 3);
          return flower(
            Math.cos(a) * r * 0.85,
            Math.sin(a) * r * 0.85,
            z + 0.278 + (i % 2) * 0.06,
            0.066,
            [red, purple, pink, paleGlass][level],
            brass,
          );
        }).flat(),
      ];
    }),
  ];
}

function lamp(): Mesh {
  return [
    ...turn(
      0,
      0,
      [
        [0, 0.17, stone],
        [0.09, 0.151, iron],
        [0.26, 0.105, iron],
        [0.352, 0.051, brass],
        [1.02, 0.034, iron],
        [1.065, 0.083, brass],
      ],
      10,
    ),
    ...lantern(0, 0, 1.049, 0.125, iron, glow('yellow')),
    ...[-1, 1].flatMap((s) =>
      line(
        [
          [0, 0, 0.83],
          [s * 0.112, 0, 0.961],
          [s * 0.105, 0, 1.058],
          [s * 0.044, 0, 1.052],
        ],
        0.026,
        verdigris,
      ),
    ),
  ];
}

function glassArch(): Mesh {
  return [
    ...[-0.31, 1.31].flatMap((x) => [
      ...steppingBase(x, 0, 0.155, 0.273, stone, clay),
      ...cylinder(x, 0, 0.174, 1.08, 0.095, 0.082, 10, iron),
      ...cylinder(x, 0, 1.03, 1.13, 0.112, 0.105, 10, brass),
    ]),
    ...arch(0.5, 0, 1.06, 0.68, 0.135, 0.24, iron, brass),
    ...arch(0.5, 0, 1.06, 0.815, 0.095, 0.099, glass, paleGlass),
    ...arch(0.5, 0, 1.06, 0.915, 0.032, 0.115, iron, verdigris),
    ...ellipsoid([0.5, 0.02, 2.04], [0.111, 0.048, 0.066], brass, 9),
  ];
}

function hedge(): Mesh {
  return [
    ...edge(-0.47, 0.47, 0, 0.135, clay),
    ...box([0.298, -0.449, 0.118], [0.477, 0.449, 0.611], green),
    ...[-0.337, -0.112, 0.112, 0.337].flatMap((y, i) => [
      ...ellipsoid(
        [0.363, y, 0.552 + (i % 2) * 0.07],
        [0.124, 0.141, 0.233],
        i % 2 ? green : lime,
        9,
      ),
      ...flower(0.451, y, 0.575 + (i % 2) * 0.07, 0.038, pink, brass),
    ]),
  ];
}

function lilyFountain(): Mesh {
  return [
    ...turn(
      0,
      0,
      [
        [0, 0.355, clay],
        [0.08, 0.435, stone],
        [0.162, 0.419, verdigris],
        [0.179, 0.373, water],
        [0.183, 0.35, glass],
      ],
      15,
    ),
    ...turn(
      0,
      0,
      [
        [0.17, 0.131, stone],
        [0.34, 0.085, verdigris],
        [0.66, 0.036, iron],
      ],
      10,
    ),
    ...Array.from({ length: 8 }, (_, i) => {
      const a = (i * Math.PI) / 4;
      const point = (r: number, z: number): Vec3 => [Math.cos(a) * r, Math.sin(a) * r, z];
      return [
        ...leaf(
          point(0.018, 0.59),
          point(0.141, 0.625),
          point(0.275, 0.72),
          0.058,
          paleGlass,
          pink,
        ),
        ...line([point(0.27, 0.716), point(0.314, 0.6), point(0.342, 0.2)], 0.025, glass),
      ];
    }).flat(),
    ...ellipsoid([0, 0, 0.699], [0.063, 0.063, 0.083], brass, 9),
  ];
}

function pergola(): Mesh {
  return [
    ...[-0.317, 1.317].flatMap((x) => steppingBase(x, 0, 0.128, 0.437, stone, clay)),
    ...[-0.317, 1.317].flatMap((x) =>
      [-0.287, 0.287].flatMap((y) => [
        ...cylinder(x, y, 0.15, 1.163, 0.039, 0.032, 8, iron),
        ...line(
          [
            [x, y, 0.22],
            [x + 0.038, y + 0.024, 0.56],
            [x - 0.068, y, 0.87],
            [x, y, 1.13],
          ],
          0.035,
          lime,
        ),
      ]),
    ),
    ...[-0.305, 0, 0.305].flatMap((y) => beam([-0.431, y, 1.1], [1.431, y, 1.1], 0.063, verdigris)),
    ...Array.from({ length: 11 }, (_, i) => {
      const x = -0.4 + i * 0.18;
      return [
        ...beam([x, -0.398, 1.15], [x, 0.398, 1.15], 0.042, iron),
        ...ellipsoid(
          [x, i % 2 ? 0.27 : -0.25, 1.05],
          [0.083, 0.082, 0.076 + (i % 3) * 0.054],
          i % 2 ? purple : pink,
          8,
        ),
      ];
    }).flat(),
    ...[0, 0.57, 1.0].flatMap((x, i) =>
      [-1, 1].flatMap((s) => [
        ...leaf(
          [x, 0, 1.17],
          [x - 0.02, s * 0.09, 1.29],
          [x - 0.118, s * 0.174, 1.33],
          0.056,
          brass,
          i % 2 ? purple : pink,
        ),
        ...leaf(
          [x, 0, 1.17],
          [x + 0.071, s * 0.063, 1.23],
          [x + 0.115, s * 0.136, 1.26],
          0.044,
          brass,
          pink,
        ),
      ]),
    ),
  ];
}

export const BOTANICAL_MODELS: Readonly<Record<string, () => Mesh>> = {
  'glasshouse-row-small': cloche,
  'glasshouse-row-large': conservatory,
  'glasshouse-row-wall': glassWall,
  'glasshouse-row-roof': () => vault(0, 0, 0.13, 0.455, 0.465, 0.65, 5),
  'glasshouse-row-gazebo': gazebo,
  'glasshouse-row-pyramid': pyramid,
  'glasshouse-row-lamp': lamp,
  'glasshouse-row-arch': glassArch,
  'glasshouse-row-hedge': hedge,
  'glasshouse-row-fountain': lilyFountain,
  'glasshouse-row-pergola': pergola,
};
