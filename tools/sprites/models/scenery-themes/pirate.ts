import { beam, box, cylinder, loft, polygon, quad, rotateY, translateMesh } from '../../mesh';
import type { Mesh, Vec3 } from '../../mesh';
import { edge, ellipsoid, glow, line, paint, turn } from './landmark-mesh';

const oak = { ...paint('wood'), finish: 'wood' } as const;
const salt = { ...paint('timber'), finish: 'wood' } as const;
const tar = paint('animal-chestnut', -1);
const iron = paint('animal-slate', -1);
const brass = paint('yellow');
const canvas = paint('animal-ivory');
const hemp = paint('animal-gold');
const coral = paint('red');
const chalk = paint('stone', 1);
const rock = { ...paint('paving'), finish: 'masonry' } as const;
const teal = paint('signal');
const light = glow('yellow');

function wreck(): Mesh {
  // Half breadth at the keel, five strakes, and the sheer at each station along the bow.
  const stations = [
    [-0.43, 0.72, 0.23, 0.88],
    [0.23, 0.87, 0.11, 0.99],
    [1.1, 0.84, 0.1, 1.12],
    [1.85, 0.56, 0.17, 1.3],
    [2.37, 0.045, 0.31, 1.56],
  ] as const;
  const strake = (index: number, fraction: number, side: number): Vec3[] =>
    stations.map(([x, breadth, keel, top]) => {
      const t = (index + fraction) / 6;
      return [x, 0.5 + side * breadth * (0.16 + 0.84 * Math.sin(t * 1.6)), keel + (top - keel) * t];
    });
  const sides = [-1, 1].flatMap((side) => {
    const sheer = strake(6, 0, side);
    return [
      ...Array.from({ length: 6 }, (_, i) => [
        ...loft(strake(i, 0, side), strake(i, 0.87, side), [oak, salt, oak, tar, oak, salt][i]!),
        ...loft(strake(i, 0.87, side), strake(i + 1, 0, side), tar),
      ]).flat(),
      ...line(sheer, 0.059, oak),
      ...sheer
        .slice(0, -1)
        .flatMap(([x, y, z], i) =>
          beam([x, y, z - 0.04], [x + 0.12, y, z + 0.16 + (i % 2) * 0.09], 0.06, salt),
        ),
    ];
  });
  const deck = loft(strake(5, 0.35, -1), strake(5, 0.35, 1), tar);
  const sail = Array.from({ length: 6 }, (_, i) => {
    const y = -0.31 + i * 0.265;
    const billow = 0.32 * Math.sin((i / 6) * Math.PI);
    const foot = [1.9, 1.86, 2.14, 1.84, 1.71, 1.97, 2.13];
    return [
      [0.55, y, 2.94 - Math.abs(y - 0.5) * 0.19],
      [0.74 + billow, y, foot[i]!],
    ] as const;
  });
  return [
    ...sides,
    ...deck,
    ...sail
      .slice(1)
      .flatMap(([top, hem], i) =>
        quad([sail[i]![0], top, hem, sail[i]![1]], i % 3 === 1 ? hemp : canvas),
      ),
    ...line(
      sail.map(([top]) => top),
      0.045,
      oak,
    ),
    ...beam([0.52, 0.5, 0.81], [0.46, 0.5, 3.14], 0.09, oak),
    ...beam([1.87, 0.5, 1.08], [2.45, 0.5, 1.76], 0.067, salt),
    ...[-1, 1].flatMap((side) => [
      ...line(
        [
          [0.46, 0.5, 3.1],
          [0.63, 0.5 + side * 0.61, 1.85],
          [0.22, 0.5 + side * 0.84, 1.01],
        ],
        0.019,
        hemp,
      ),
      ...beam([0.47, 0.5, 2.97], [2.4, 0.5, 1.73], 0.018, hemp),
      ...beam([0.68, 0.5, 2.67], [1.76, 0.5 + side * 0.6, 1.17], 0.023, hemp),
    ]),
    ...polygon(
      [
        [0.46, 0.5, 3.14],
        [-0.1, 0.58, 3.04],
        [0.08, 0.59, 2.94],
        [0.46, 0.5, 2.96],
      ],
      coral,
    ),
    ...ellipsoid([2.36, 0.5, 1.35], [0.105, 0.11, 0.23], teal),
    ...ellipsoid([2.35, 0.5, 1.58], [0.089, 0.102, 0.1], brass),
    ...[0.05, 0.29, 0.6, 0.83, 1.15].flatMap((x, i) =>
      beam(
        [x - 0.35, -0.443 + i * 0.045, 0.025],
        [x + 0.04, -0.31, 0.075],
        0.088,
        i % 2 ? oak : salt,
      ),
    ),
  ];
}

function skullArch(): Mesh {
  return [
    ...[-0.31, 1.31].flatMap((x) => [
      ...ellipsoid([x, 0, 0.22], [0.165, 0.36, 0.24], rock, 7),
      ...ellipsoid([x, -0.04, 0.68], [0.155, 0.28, 0.58], chalk, 7),
      ...ellipsoid([x * 0.85 + 0.075, -0.06, 1.18], [0.24, 0.26, 0.34], rock, 7),
    ]),
    ...ellipsoid([0.5, -0.08, 1.63], [0.76, 0.33, 0.46], chalk, 10),
    ...ellipsoid([0.5, 0.199, 1.39], [0.43, 0.18, 0.24], canvas),
    ...[-1, 1].flatMap((side) => [
      ...ellipsoid([0.5 + side * 0.263, 0.209, 1.61], [0.174, 0.116, 0.145], iron, 9),
      ...beam([0.5 + side * 0.13, 0.3, 1.72], [0.5 + side * 0.45, 0.2, 1.83], 0.091, chalk),
    ]),
    ...polygon(
      [
        [0.43, 0.359, 1.42],
        [0.5, 0.369, 1.55],
        [0.57, 0.358, 1.42],
      ],
      tar,
    ),
    ...Array.from({ length: 6 }, (_, i) => {
      const x = 0.18 + i * 0.117;
      return box([x, 0.213, 1.08 + Math.abs(i - 2.5) * 0.025], [x + 0.084, 0.366, 1.315], canvas);
    }).flat(),
    ...[
      [-0.31, 0.34],
      [1.33, 0.33],
      [1.12, -0.34],
    ].flatMap(([x, y], i) => ellipsoid([x!, y!, 0.1], [0.11, 0.1, 0.12], i % 2 ? chalk : rock, 7)),
  ];
}

function broadside(): Mesh {
  const barrel = turn(
    0,
    0,
    [
      [0, 0.112, brass],
      [0.065, 0.112, brass],
      [0.075, 0.085, brass],
      [0.33, 0.074, brass],
      [0.39, 0.112, brass],
      [0.49, 0.115, brass],
    ],
    12,
  );
  return [
    ...translateMesh(rotateY(barrel, 1.36, 0, 0), -0.19, -0.06, 0.32),
    ...ellipsoid([0.304, -0.06, 0.421], [0.024, 0.077, 0.075], tar),
    ...[-0.22, 0.08].flatMap((y) => [
      ...box([-0.27, y - 0.058, 0.1], [0.19, y + 0.058, 0.27], oak),
      ...[-0.2, 0.12].flatMap((x) => [
        ...ellipsoid([x, y, 0.123], [0.114, 0.047, 0.123], iron),
        ...ellipsoid([x, y + 0.033, 0.123], [0.07, 0.026, 0.074], salt),
      ]),
    ]),
    ...[
      [0.24, 0.29, 0.055],
      [0.35, 0.29, 0.055],
      [0.29, 0.39, 0.055],
      [0.29, 0.33, 0.132],
    ].flatMap(([x, y, z]) => ellipsoid([x!, y!, z!], [0.06, 0.06, 0.06], iron, 8)),
  ];
}

function hoard(): Mesh {
  return [
    ...box([-0.41, -0.3, 0], [0.18, 0.19, 0.22], oak),
    ...box([-0.41, -0.34, 0.22], [0.18, -0.268, 0.56], tar),
    ...[-0.37, 0.085].flatMap((x) => [
      ...box([x, -0.35, 0.23], [x + 0.045, -0.257, 0.56], brass),
      ...box([x, 0.182, 0.018], [x + 0.045, 0.208, 0.24], brass),
    ]),
    ...box([-0.05, 0.187, 0.13], [0.044, 0.219, 0.23], brass),
    ...box([0.02, 0.246, 0], [0.4, 0.447, 0.145], salt),
    ...Array.from({ length: 26 }, (_, i) => {
      const x = -0.322 + (i % 7) * 0.071;
      const y = -0.22 + Math.floor(i / 7) * 0.099;
      return cylinder(x, y, 0.218, 0.236 + (i % 3) * 0.032, 0.041, 0.035, 7, i % 5 ? brass : teal);
    }).flat(),
    ...[
      [-0.18, 0.25],
      [-0.23, 0.37],
      [-0.32, 0.27],
      [-0.14, 0.4],
    ].flatMap(([x, y]) => cylinder(x!, y!, 0, 0.035, 0.052, 0.048, 8, brass)),
  ];
}

function lighthouse(): Mesh {
  return [
    ...box([-0.41, -0.43, 0], [1.38, 0.43, 0.12], rock),
    ...turn(0.46, 0, [
      [0.12, 0.38, rock],
      [0.37, 0.354, chalk],
      [0.85, 0.318, coral],
      [1.32, 0.285, chalk],
      [1.8, 0.241, coral],
      [2.3, 0.206, chalk],
      [2.41, 0.31, iron],
      [2.49, 0.31, iron],
    ]),
    ...cylinder(0.46, 0, 2.47, 2.96, 0.182, 0.182, 8, light),
    ...Array.from({ length: 8 }, (_, i) => {
      const a = (i * Math.PI) / 4;
      const x = 0.46 + 0.187 * Math.cos(a);
      const y = 0.187 * Math.sin(a);
      return beam([x, y, 2.45], [x, y, 2.99], 0.029, iron);
    }).flat(),
    ...turn(0.46, 0, [
      [2.93, 0.26, iron],
      [3.01, 0.262, coral],
      [3.27, 0.034, coral],
    ]),
    ...beam([0.46, 0, 3.21], [0.46, 0, 3.42], 0.033, brass),
    ...box([0.32, 0.325, 0.12], [0.6, 0.372, 0.56], tar),
    ...box([1.03, -0.21, 0.12], [1.35, 0.2, 0.28], salt),
    ...[0.67, 1.27, 1.85].flatMap((z) =>
      box([0.708 - 0.072 * z, 0.09, z], [0.793 - 0.072 * z, 0.17, z + 0.16], iron),
    ),
  ];
}

function anchor(): Mesh {
  return [
    ...box([-0.43, -0.42, 0], [0.32, 0.4, 0.11], rock),
    ...beam([-0.06, 0, 0.26], [0.07, 0, 1.12], 0.108, iron),
    ...beam([0.03, -0.32, 0.9], [0.03, 0.32, 0.9], 0.115, oak),
    ...[-1, 1].flatMap((side) => [
      ...line(
        [
          [-0.06, 0, 0.26],
          [-0.06, side * 0.28, 0.2],
          [0.01, side * 0.39, 0.35],
          [0.04, side * 0.36, 0.52],
        ],
        0.088,
        iron,
      ),
      ...polygon(
        [
          [-0.06, side * 0.25, 0.385],
          [0.04, side * 0.41, 0.57],
          [0.16, side * 0.46, 0.375],
        ],
        iron,
      ),
    ]),
    ...line(
      [
        [0.07, 0, 1.06],
        [0.064, -0.104, 1.18],
        [0.064, 0, 1.29],
        [0.064, 0.104, 1.18],
        [0.07, 0, 1.06],
      ],
      0.046,
      iron,
    ),
    ...line(
      [
        [0.069, -0.083, 1.13],
        [0.165, -0.14, 0.82],
        [0.17, 0.06, 0.57],
        [0.33, 0.19, 0.12],
      ],
      0.045,
      brass,
    ),
  ];
}

function bollard(): Mesh {
  return [
    ...turn(-0.04, 0, [
      [0, 0.22, iron],
      [0.05, 0.2, oak],
      [0.38, 0.124, oak],
      [0.45, 0.184, iron],
      [0.52, 0.116, iron],
    ]),
    ...[0.15, 0.202, 0.254, 0.306].flatMap((z) =>
      turn(-0.04, 0, [
        [z, 0.167, hemp],
        [z + 0.03, 0.174, hemp],
        [z + 0.047, 0.167, hemp],
      ]),
    ),
    ...line(
      [
        [0.1, 0.07, 0.22],
        [0.26, 0.12, 0.035],
        [0.38, -0.1, 0.028],
        [0.22, -0.3, 0.027],
        [-0.03, -0.33, 0.025],
      ],
      0.052,
      hemp,
    ),
  ];
}

function barrel(x: number, y: number, z: number, radius: number): Mesh {
  return turn(
    x,
    y,
    [
      [z, radius * 0.78, oak],
      [z + radius * 0.22, radius * 0.87, oak],
      [z + radius * 0.33, radius * 0.94, iron],
      [z + radius, radius, salt],
      [z + radius * 1.6, radius * 0.94, oak],
      [z + radius * 1.72, radius * 0.91, iron],
      [z + radius * 1.9, radius * 0.81, oak],
    ],
    10,
  );
}

function barrels(): Mesh {
  return [
    ...box([-0.43, -0.39, 0], [0.43, 0.42, 0.067], tar),
    ...barrel(-0.205, -0.11, 0.067, 0.215),
    ...barrel(0.2, 0.135, 0.067, 0.2),
    ...barrel(0.092, -0.08, 0.43, 0.155),
    ...box([-0.33, 0.201, 0.067], [-0.095, 0.4, 0.25], salt),
    ...beam([-0.32, 0.402, 0.084], [-0.11, 0.403, 0.235], 0.028, oak),
  ];
}

function pennant(): Mesh {
  return [
    ...box([-0.448, -0.155, 0], [0.085, 0.214, 0.061], rock),
    ...cylinder(-0.32, 0.03, 0, 0.16, 0.13, 0.09, 8, chalk),
    ...beam([-0.32, 0.03, 0.12], [-0.32, 0.03, 1.56], 0.07, oak),
    ...ellipsoid([-0.32, 0.03, 1.56], [0.06, 0.06, 0.06], brass),
    ...quad(
      [
        [-0.32, 0.026, 1.49],
        [0.07, 0.09, 1.46],
        [0.07, 0.09, 0.99],
        [-0.32, 0.026, 1.04],
      ],
      iron,
    ),
    ...polygon(
      [
        [0.07, 0.09, 1.46],
        [0.452, -0.03, 1.4],
        [0.36, -0.003, 1.2],
        [0.46, -0.03, 1.01],
        [0.07, 0.09, 0.99],
      ],
      iron,
    ),
    ...ellipsoid([-0.067, 0.071, 1.285], [0.093, 0.024, 0.084], canvas),
    ...box([-0.113, 0.052, 1.186], [-0.01, 0.093, 1.256], canvas),
    ...[-0.105, -0.033].flatMap((x) => ellipsoid([x, 0.095, 1.286], [0.019, 0.012, 0.022], tar, 7)),
    ...beam([-0.2, 0.099, 1.12], [0.055, 0.114, 1.179], 0.029, canvas),
    ...beam([-0.195, 0.1, 1.18], [0.06, 0.114, 1.104], 0.029, canvas),
  ];
}

function lantern(x = 0, y = 0, z = 0): Mesh {
  return translateMesh(
    [
      ...turn(
        0,
        0,
        [
          [0, 0.116, iron],
          [0.05, 0.105, iron],
          [0.23, 0.093, light],
          [0.31, 0.128, iron],
          [0.4, 0.043, iron],
        ],
        6,
      ),
      ...[-1, 1].flatMap((side) => [
        ...beam([0.086, 0.068 * side, 0.035], [0.081, 0.062 * side, 0.265], 0.025, iron),
        ...beam([-0.086, 0.068 * side, 0.035], [-0.081, 0.062 * side, 0.265], 0.025, iron),
      ]),
    ],
    x,
    y,
    z,
  );
}

function lampPost(): Mesh {
  return [
    ...box([-0.36, -0.17, 0], [-0.013, 0.15, 0.082], chalk),
    ...beam([-0.195, 0, 0.065], [-0.195, 0, 1.43], 0.126, oak),
    ...line(
      [
        [-0.195, 0, 1.21],
        [-0.06, 0.034, 1.4],
        [0.229, 0.034, 1.4],
        [0.229, 0.034, 1.32],
      ],
      0.05,
      iron,
    ),
    ...lantern(0.229, 0.034, 0.94),
    ...[0.22, 0.31, 0.4].flatMap((z) => box([-0.279, -0.082, z], [-0.11, 0.082, z + 0.03], hemp)),
  ];
}

function buoy(): Mesh {
  return [
    ...turn(0, 0, [
      [0, 0.29, iron],
      [0.12, 0.39, coral],
      [0.26, 0.366, coral],
      [0.36, 0.28, canvas],
      [0.46, 0.17, coral],
      [0.61, 0.05, coral],
    ]),
    ...cylinder(0, 0, 0.58, 0.76, 0.055, 0.043, 8, iron),
    ...ellipsoid([0, 0, 0.76], [0.084, 0.084, 0.085], brass),
  ];
}

function wharfWall(): Mesh {
  return [
    ...edge(-0.49, 0.49, 0.23, 0.32, salt),
    ...edge(-0.49, 0.49, 0.61, 0.74, oak),
    ...[-0.39, 0, 0.39].flatMap((y, i) => [
      ...cylinder(0.418, y, 0, 0.86 + (i % 2) * 0.059, 0.07, 0.061, 8, i % 2 ? oak : salt),
      ...[0.67, 0.72, 0.77].flatMap((z) => cylinder(0.418, y, z, z + 0.027, 0.075, 0.075, 8, hemp)),
    ]),
  ];
}

function wharfRoof(): Mesh {
  const profile: readonly (readonly [number, number])[] = [
    [-0.48, 0.04],
    [-0.35, 0.09],
    [-0.05, 0.47],
    [0.41, 0.125],
    [0.48, 0.11],
  ];
  const slateShingle = (bias: number) => ({
    ...paint('animal-slate', bias),
    finish: 'masonry' as const,
  });
  return [
    ...Array.from({ length: 12 }, (_, i) => {
      const y = -0.48 + i * 0.08;
      return loft(
        profile.map(([x, z]) => [x, y, z]),
        profile.map(([x, z]) => [x, y + 0.077, z]),
        slateShingle((i % 3) - 1),
      );
    }).flat(),
    ...profile.flatMap(([x, z], i) =>
      i === 2 || i === 0 || i === 4 ? beam([x, -0.49, z], [x, 0.49, z], 0.045, oak) : [],
    ),
    ...[-0.42, 0.42].flatMap((y) =>
      line(
        profile.map(([x, z]) => [x, y, z - 0.031]),
        0.051,
        salt,
      ),
    ),
  ];
}

function gantry(): Mesh {
  return [
    ...[-0.2, 1.22].flatMap((x) => [
      ...box([x - 0.21, -0.43, 0], [x + 0.21, 0.43, 0.081], rock),
      ...[-0.29, 0.29].flatMap((y) => [
        ...beam([x, y, 0.06], [x, y, 1.31], 0.151, oak),
        ...beam([x - 0.14, y, 0.34], [x + 0.128, y, 0.97], 0.071, salt),
      ]),
      ...beam([x, -0.3, 1.22], [x, 0.3, 1.22], 0.133, oak),
      ...lantern(x, 0.3, 0.91),
    ]),
    ...beam([-0.44, 0.12, 1.32], [1.446, 0.12, 1.32], 0.128, salt),
    ...line(
      [
        [-0.2, 0.12, 1.28],
        [0.51, 0.22, 1.03],
        [1.22, 0.12, 1.28],
      ],
      0.023,
      hemp,
    ),
    ...Array.from({ length: 5 }, (_, i) => {
      const x = 0.02 + i * 0.218;
      const z = 1.03 + Math.abs(i - 2) * 0.075;
      return polygon(
        [
          [x - 0.07, 0.205, z],
          [x + 0.082, 0.215, z],
          [x + 0.03, 0.225, z - 0.22],
        ],
        i % 2 ? coral : teal,
      );
    }).flat(),
  ];
}

export const PIRATE_MODELS = {
  'saltwind-harbor-small': buoy,
  'saltwind-harbor-large': gantry,
  'saltwind-harbor-wall': wharfWall,
  'saltwind-harbor-roof': wharfRoof,
  'saltwind-harbor-wreck': wreck,
  'saltwind-harbor-skull-arch': skullArch,
  'saltwind-harbor-cannon': broadside,
  'saltwind-harbor-chests': hoard,
  'saltwind-harbor-lighthouse': lighthouse,
  'saltwind-harbor-anchor': anchor,
  'saltwind-harbor-bollard': bollard,
  'saltwind-harbor-barrels': barrels,
  'saltwind-harbor-flag': pennant,
  'saltwind-harbor-lantern': lampPost,
};
