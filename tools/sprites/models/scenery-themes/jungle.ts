import { beam, box, cylinder, polygon, rotateY, translateMesh } from '../../mesh';
import type { Mesh, Vec3 } from '../../mesh';
import { edge, ellipsoid, glow, line, paint, square, turn } from './landmark-mesh';
import { arch, flower, gable, leaf, steppingBase } from './park-mesh';
import { fernspring } from './world-props';

const stone = { ...paint('paving'), finish: 'masonry' } as const;
const mossStone = { ...paint('stone', -1), finish: 'masonry' } as const;
const cedar = { ...paint('wood'), finish: 'wood' } as const;
const bamboo = { ...paint('timber'), finish: 'wood' } as const;
const gold = paint('yellow');
const green = paint('green', -1);
const lime = paint('grass', 1);
const jade = paint('signal', -1);
const red = paint('orange', 1);
const dark = paint('gloom');
const clay = paint('brick');

function fronds(x: number, y: number, z: number, radius: number, seed: number): Mesh {
  return Array.from({ length: 7 }, (_, i) => {
    const a = (i * Math.PI * 2) / 7 + seed;
    const r = radius * (i % 2 ? 0.82 : 1);
    const point = (d: number, h: number): Vec3 => [
      x + Math.cos(a) * r * d,
      y + Math.sin(a) * r * d,
      z + h * r,
    ];
    return [
      ...leaf(point(0, 0), point(0.5, 0.42), point(1, -0.2), r * 0.2, green, lime),
      ...beam(point(0.05, 0.04), point(0.62, 0.34), 0.015, lime),
    ];
  }).flat();
}

function urn(): Mesh {
  return [
    ...turn(
      0,
      0,
      [
        [0, 0.19, dark],
        [0.08, 0.22, clay],
        [0.39, 0.26, jade],
        [0.48, 0.22, green],
        [0.52, 0.25, gold],
        [0.55, 0.24, clay],
      ],
      14,
    ),
    ...fronds(0, 0, 0.52, 0.34, 0.1),
    ...beam([0, 0, 0.51], [0.04, 0.033, 0.9], 0.035, green),
    ...ellipsoid([0.08, 0.036, 0.91], [0.074, 0.051, 0.071], lime, 8),
    ...flower(0.15, -0.12, 0.62, 0.055, red, gold),
  ];
}

function bridge(): Mesh {
  const stations = Array.from({ length: 15 }, (_, i) => {
    const x = -0.41 + (i * 1.82) / 14;
    return [x, 0.36 - 0.23 * Math.sin((i * Math.PI) / 14)] as const;
  });
  return [
    ...stations.flatMap(([x, z], i) => [
      ...box([x - 0.055, -0.24, z], [x + 0.055, 0.24, z + 0.056], i % 3 ? cedar : bamboo),
      ...[-0.24, 0.24].flatMap((y) => beam([x, y, z + 0.01], [x, y, z + 0.42], 0.028, bamboo)),
    ]),
    ...[-0.255, 0.255].flatMap((y) => [
      ...line(
        stations.map(([x, z]) => [x, y, z + 0.4]),
        0.044,
        bamboo,
      ),
      ...line(
        stations.map(([x, z]) => [x, y, z + 0.01]),
        0.036,
        cedar,
      ),
      ...[-0.37, 1.37].flatMap((x) => [
        ...box([x - 0.085, y - 0.08, 0], [x + 0.085, y + 0.08, 0.21], mossStone),
        ...cylinder(x, y, 0.15, 0.9, 0.055, 0.041, 9, cedar),
        ...cylinder(x, y, 0.72, 0.79, 0.067, 0.065, 9, bamboo),
      ]),
    ]),
    ...fronds(-0.27, 0.32, 0.13, 0.13, 0.2),
    ...fronds(1.26, -0.32, 0.15, 0.13, 1.6),
  ];
}

function vineWall(): Mesh {
  return [
    ...edge(-0.46, 0.46, 0.06, 0.15, cedar),
    ...edge(-0.46, 0.46, 0.83, 0.94, bamboo),
    ...[-0.43, -0.22, 0, 0.22, 0.43].flatMap((y, index) => [
      ...cylinder(0.41, y, 0, 0.98, 0.047, 0.038, 8, bamboo),
      ...line(
        [
          [0.455, y, 0.11],
          [0.465, y + 0.04, 0.44],
          [0.454, y - 0.027, 0.8],
        ],
        0.024,
        green,
      ),
      ...Array.from({ length: 5 }, (_, i) => {
        const z = 0.18 + i * 0.159;
        const side = (i + index) % 2 ? -1 : 1;
        const end = Math.max(-0.48, Math.min(0.48, y + side * 0.135));
        return leaf(
          [0.45, y, z],
          [0.47, (y + end) / 2, z - 0.013],
          [0.485, end, z - 0.05],
          0.027,
          green,
          lime,
        );
      }).flat(),
    ]),
  ];
}

function thatch(): Mesh {
  return [
    ...gable(0, 0, 0.12, 0.452, 0.46, 0.55, 15, bamboo, cedar, cedar),
    ...[-1, 1].flatMap((side) =>
      Array.from({ length: 10 }, (_, i) => {
        const y = (i - 4.5) * 0.09;
        return line(
          [
            [0, y, 0.68],
            [side * 0.29, y + 0.009, 0.33],
            [side * 0.45, y, 0.09],
          ],
          0.028,
          i % 3 ? bamboo : gold,
        );
      }).flat(),
    ),
    ...[-0.3, -0.1, 0.1, 0.3].flatMap((y) =>
      box([-0.037, y - 0.016, 0.641], [0.037, y + 0.016, 0.715], cedar),
    ),
  ];
}

function temple(): Mesh {
  return [
    ...steppingBase(1, 0.5, 1.46, 0.94, mossStone, stone),
    ...Array.from({ length: 5 }, (_, i) => {
      const inset = i * 0.142;
      const z = 0.18 + i * 0.255;
      return [
        ...box(
          [-0.41 + inset, -0.4 + inset * 0.52, z],
          [2.41 - inset, 1.4 - inset * 0.52, z + 0.23],
          stone,
        ),
        ...box(
          [-0.435 + inset, -0.41 + inset * 0.52, z + 0.204],
          [2.435 - inset, 1.41 - inset * 0.52, z + 0.25],
          mossStone,
        ),
        ...Array.from({ length: 8 - i }, (_, j) => {
          const x = -0.32 + inset + j * 0.32;
          const y = 1.406 - inset * 0.52;
          return box(
            [x, y - 0.015, z + 0.035],
            [x + 0.26, y + 0.018, z + 0.17],
            (i + j) % 3 ? stone : mossStone,
          );
        }).flat(),
      ];
    }).flat(),
    ...Array.from({ length: 11 }, (_, i) => {
      const y = 1.46 - i * 0.083;
      const z = 0.18 + i * 0.115;
      return box([0.69, y - 0.115, z - 0.115], [1.31, y, z], i % 3 ? stone : mossStone);
    }).flat(),
    ...box([0.55, 0.13, 1.4], [1.45, 0.88, 2.25], stone),
    ...box([0.83, 0.885, 1.42], [1.17, 0.905, 2.03], dark),
    ...box([0.5, 0.08, 2.22], [1.5, 0.93, 2.35], mossStone),
    ...square(1, 0.5, 2.35, 2.69, 0.39, 0.25, stone),
    ...square(1, 0.5, 2.68, 2.79, 0.26, 0.23, jade),
    ...ellipsoid([1, 0.5, 2.86], [0.13, 0.13, 0.11], gold, 9),
    ...fronds(0.31, 1.17, 0.48, 0.24, 0.8),
    ...fronds(1.95, 1.13, 0.48, 0.24, 2.5),
  ];
}

function idol(): Mesh {
  return [
    ...steppingBase(0, 0, 0.35, 0.32, mossStone, stone),
    ...cylinder(0, 0, 0.17, 1.51, 0.22, 0.21, 9, cedar),
    ...[-1, 1].flatMap((side) => [
      ...polygon(
        [
          [side * 0.15, 0.05, 1.27],
          [side * 0.45, 0.06, 1.54],
          [side * 0.31, 0.09, 1.02],
          [side * 0.17, 0.08, 0.81],
        ],
        jade,
      ),
      ...ellipsoid([side * 0.12, 0.204, 1.22], [0.086, 0.045, 0.081], gold, 8),
      ...ellipsoid([side * 0.115, 0.236, 1.22], [0.03, 0.016, 0.033], dark, 7),
      ...beam([side * 0.19, 0.204, 0.85], [side * 0.08, 0.23, 0.79], 0.052, red),
    ]),
    ...polygon(
      [
        [-0.105, 0.239, 1.17],
        [0.105, 0.239, 1.17],
        [0, 0.416, 0.88],
      ],
      red,
    ),
    ...box([-0.153, 0.194, 0.48], [0.153, 0.247, 0.62], jade),
    ...[-0.09, 0, 0.09].flatMap((x) =>
      box([x - 0.021, 0.24, 0.49], [x + 0.021, 0.261, 0.548], gold),
    ),
    ...cylinder(0, 0, 1.45, 1.58, 0.25, 0.19, 9, jade),
  ];
}

function stoneHead(): Mesh {
  return [
    ...steppingBase(0, 0, 0.43, 0.39, mossStone, stone),
    ...ellipsoid([0, 0.015, 0.89], [0.394, 0.332, 0.68], stone, 10),
    ...box([-0.245, 0.237, 0.42], [0.245, 0.353, 0.64], mossStone),
    ...box([-0.16, 0.353, 0.562], [0.16, 0.37, 0.597], dark),
    ...box([-0.079, 0.263, 0.7], [0.079, 0.43, 1.095], stone),
    ...[-1, 1].flatMap((s) => [
      ...ellipsoid([s * 0.162, 0.295, 1.047], [0.092, 0.048, 0.048], dark, 8),
      ...beam([s * 0.06, 0.322, 1.139], [s * 0.296, 0.23, 1.193], 0.083, mossStone),
    ]),
    ...fronds(0.06, 0.02, 1.475, 0.29, 0.5),
  ];
}

function torch(): Mesh {
  return [
    ...cylinder(0, 0, 0, 0.15, 0.23, 0.2, 8, mossStone),
    ...cylinder(0, 0, 0.12, 0.96, 0.051, 0.047, 8, bamboo),
    ...[0.33, 0.53, 0.76].flatMap((z) => cylinder(0, 0, z, z + 0.032, 0.062, 0.062, 8, cedar)),
    ...cylinder(0, 0, 0.84, 1.02, 0.08, 0.16, 9, cedar),
    ...Array.from({ length: 6 }, (_, i) => {
      const a = (i * Math.PI) / 3;
      return beam(
        [0.081 * Math.cos(a), 0.081 * Math.sin(a), 0.89],
        [0.16 * Math.cos(a), 0.16 * Math.sin(a), 1.17],
        0.03,
        bamboo,
      );
    }).flat(),
    ...ellipsoid([0.016, 0, 1.12], [0.13, 0.12, 0.17], glow('orange'), 9),
    ...rotateY(
      ellipsoid([0.045, 0, 1.25], [0.06, 0.063, 0.14], glow('yellow'), 8),
      0.26,
      0.045,
      1.25,
    ),
  ];
}

function templeArch(): Mesh {
  return [
    ...[-0.31, 1.31].flatMap((x) => [
      ...steppingBase(x, 0, 0.165, 0.31, mossStone, stone),
      ...Array.from({ length: 5 }, (_, i) =>
        box(
          [x - 0.125, -0.214, 0.18 + i * 0.158],
          [x + 0.125, 0.214, 0.325 + i * 0.158],
          i % 2 ? mossStone : stone,
        ),
      ).flat(),
      ...line(
        [
          [x - 0.06, 0.228, 0.28],
          [x + 0.075, 0.234, 0.48],
          [x - 0.065, 0.235, 0.68],
          [x + 0.06, 0.238, 0.9],
        ],
        0.056,
        jade,
      ),
      ...ellipsoid([x + 0.05, 0.247, 0.93], [0.065, 0.038, 0.06], lime, 8),
    ]),
    ...arch(0.5, 0, 0.88, 0.675, 0.155, 0.38, stone, mossStone),
    ...box([0.34, 0.181, 1.56], [0.66, 0.227, 1.72], jade),
    ...ellipsoid([0.5, 0.239, 1.644], [0.075, 0.021, 0.065], gold, 9),
  ];
}

function jaguar(): Mesh {
  return [
    ...steppingBase(0, 0, 0.45, 0.37, mossStone, stone),
    ...ellipsoid([-0.042, 0, 0.47], [0.322, 0.178, 0.208], jade),
    ...ellipsoid([0.251, 0, 0.63], [0.162, 0.169, 0.185], jade),
    ...ellipsoid([0.358, 0, 0.593], [0.126, 0.114, 0.082], stone, 9),
    ...box([0.447, -0.043, 0.612], [0.482, 0.043, 0.655], dark),
    ...[-1, 1].flatMap((s) => [
      ...ellipsoid([0.2, s * 0.121, 0.773], [0.052, 0.057, 0.055], jade, 8),
      ...ellipsoid([0.333, s * 0.111, 0.673], [0.034, 0.027, 0.034], gold, 7),
      ...ellipsoid([0.194, s * 0.103, 0.256], [0.179, 0.078, 0.065], jade, 9),
      ...[-0.24, -0.12, 0, 0.12].flatMap((x, i) =>
        ellipsoid([x, s * 0.143, 0.53 - (i % 2) * 0.085], [0.041, 0.028, 0.04], green, 7),
      ),
    ]),
    ...line(
      [
        [-0.305, 0, 0.43],
        [-0.405, 0.113, 0.54],
        [-0.345, 0.279, 0.64],
        [-0.17, 0.29, 0.729],
      ],
      0.059,
      jade,
    ),
  ];
}

function palms(): Mesh {
  const palm = (x: number, y: number, height: number, lean: number, radius: number): Mesh => {
    const trunk: Vec3[] = Array.from({ length: 8 }, (_, i) => [
      x + lean * (i / 7) ** 1.6,
      y,
      (height * i) / 7 + 0.008,
    ]);
    return [
      ...line(trunk, 0.073, cedar),
      ...trunk
        .slice(1)
        .flatMap(([tx, ty, z]) => cylinder(tx, ty, z - 0.021, z, 0.045, 0.043, 7, bamboo)),
      ...fronds(x + lean, y, height, radius, height),
    ];
  };
  return [
    ...ellipsoid([0, 0, 0.088], [0.368, 0.352, 0.088], mossStone, 9),
    ...palm(-0.21, -0.06, 1.49, 0.19, 0.38),
    ...palm(0.2, 0.15, 1.09, -0.14, 0.32),
    ...translateMesh(fronds(0, 0, 0.11, 0.22, 1.6), -0.12, 0.13, 0),
  ];
}

export function jungleFountain(phase: number): Mesh {
  const foam = paint('foam', 1);
  return [
    ...fernspring({ primary: jade, accent: foam, frame: mossStone }, phase),
    ...Array.from({ length: 12 }, (_, i) => {
      const a = (i * Math.PI) / 6;
      return ellipsoid(
        [0.38 * Math.cos(a), 0.38 * Math.sin(a), 0.163],
        [0.051, 0.051, 0.041],
        i % 3 ? stone : green,
        8,
      );
    }).flat(),
    ...turn(
      0,
      0,
      [
        [0.167, 0.124, mossStone],
        [0.227, 0.119, stone],
        [0.292, 0.082, jade],
        [0.35, 0.092, gold],
      ],
      9,
    ),
  ];
}

export const JUNGLE_MODELS: Readonly<Record<string, () => Mesh>> = {
  'fern-observatory-small': urn,
  'fern-observatory-large': bridge,
  'fern-observatory-wall': vineWall,
  'fern-observatory-roof': thatch,
  'fern-observatory-temple': temple,
  'fern-observatory-idol': idol,
  'fern-observatory-head': stoneHead,
  'fern-observatory-torch': torch,
  'fern-observatory-arch': templeArch,
  'fern-observatory-jaguar': jaguar,
  'fern-observatory-palms': palms,
};
