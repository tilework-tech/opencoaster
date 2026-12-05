import { beam, box, cylinder, loft, polygon, quad, rotateX } from '../../mesh';
import type { Mesh, Vec3 } from '../../mesh';
import { edge, ellipsoid, glow, line, paint, square, turn } from './landmark-mesh';

const red = paint('red', 1);
const lacquer = paint('red', -1);
const jade = paint('signal');
const tile = paint('green', -1);
const ridge = paint('grass', 1);
const wood = { ...paint('wood', -1), finish: 'wood' } as const;
const stone = { ...paint('stone'), finish: 'masonry' } as const;
const cream = paint('animal-ivory');
const brass = { ...paint('yellow', 1), finish: 'metal' } as const;
const bronze = paint('orange');
const dark = paint('animal-slate', -1);
const light = glow('yellow');
const violet = paint('purple');

function curvedRoof(x: number, y: number, z: number, rx: number, ry: number, rise: number): Mesh {
  const profile = [
    [1, 0.12],
    [0.85, 0.052],
    [0.66, 0.22],
    [0.44, 0.52],
    [0.276, 0.83],
  ] as const;
  const point = (face: number, t: number, [r, dz]: readonly [number, number]): Vec3 => {
    const cos = Math.cos((face * Math.PI) / 2);
    const sin = Math.sin((face * Math.PI) / 2);
    return [
      x + r * rx * (cos - t * sin),
      y + r * ry * (sin + t * cos),
      z + rise * (dz + t ** 4 * r * 0.26),
    ];
  };
  return [
    ...Array.from({ length: 4 }, (_, face) => [
      ...Array.from({ length: 12 }, (_, i) => {
        const t = -1 + i / 6;
        const other = t + 1 / 6;
        const side = (at: number, up: number): Vec3[] =>
          profile.map((p) => {
            const [px, py, pz] = point(face, at, p);
            return [px, py, pz + up];
          });
        return [
          ...loft(side(t, 0), side(t + 0.04, 0.018), tile),
          ...loft(side(t + 0.04, 0.018), side(other, 0), i % 3 ? jade : tile),
          ...beam(point(face, t, profile[0]), point(face, other, profile[0]), 0.038, jade),
        ];
      }).flat(),
      ...line(
        profile.map((p) => point(face, 1, p)),
        0.047,
        ridge,
      ),
      ...beam(point(face, 0.942, profile[0]), point(face, 1, [1, 0.233]), 0.043, brass),
    ]).flat(),
    ...box(
      [x - rx * 0.277, y - ry * 0.277, z + rise * 0.808],
      [x + rx * 0.277, y + ry * 0.277, z + rise * 0.913],
      tile,
    ),
  ];
}

function gallery(x: number, y: number, z: number, rx: number, ry: number, height: number): Mesh {
  return [
    ...box([x - rx, y - ry, z], [x + rx, y + ry, z + 0.12], lacquer),
    ...box(
      [x - rx * 0.77, y - ry * 0.76, z + 0.12],
      [x + rx * 0.77, y + ry * 0.76, z + height],
      cream,
    ),
    ...box(
      [x - rx * 0.88, y - ry * 0.9, z + height - 0.072],
      [x + rx * 0.88, y + ry * 0.9, z + height + 0.051],
      red,
    ),
    ...[-1, 1].flatMap((side) => [
      ...[-0.86, -0.45, 0, 0.45, 0.86].flatMap((t, i) => [
        ...beam(
          [x + t * rx, y + side * ry * 0.85, z + 0.11],
          [x + t * rx, y + side * ry * 0.85, z + height],
          0.075,
          red,
        ),
        ...beam(
          [x + side * rx * 0.851, y + t * ry, z + 0.11],
          [x + side * rx * 0.851, y + t * ry, z + height],
          0.075,
          red,
        ),
        ...box(
          [x + t * rx - 0.038, y + side * ry * 0.846 - 0.042, z + height - 0.038],
          [x + t * rx + 0.038, y + side * ry * 0.846 + 0.042, z + height + 0.031],
          i % 2 ? lacquer : brass,
        ),
      ]),
      ...beam(
        [x - rx * 0.88, y + side * ry * 0.86, z + height * 0.44],
        [x + rx * 0.88, y + side * ry * 0.86, z + height * 0.44],
        0.049,
        lacquer,
      ),
      ...beam(
        [x + side * rx * 0.86, y - ry * 0.88, z + height * 0.44],
        [x + side * rx * 0.86, y + ry * 0.88, z + height * 0.44],
        0.049,
        lacquer,
      ),
    ]),
  ];
}

function pagoda(): Mesh {
  return [
    ...box([-0.445, -0.431, 0], [2.445, 1.445, 0.115], stone),
    ...box([-0.291, -0.33, 0.105], [2.288, 1.327, 0.208], cream),
    ...gallery(1, 0.5, 0.2, 1.072, 0.667, 0.91),
    ...curvedRoof(1, 0.5, 1.05, 1.404, 0.896, 0.72),
    ...gallery(1, 0.5, 1.46, 0.834, 0.553, 0.801),
    ...curvedRoof(1, 0.5, 2.23, 1.13, 0.729, 0.6),
    ...gallery(1, 0.5, 2.639, 0.599, 0.422, 0.68),
    ...curvedRoof(1, 0.5, 3.283, 0.866, 0.623, 0.59),
    ...turn(
      1,
      0.5,
      [
        [3.75, 0.104, brass],
        [3.918, 0.09, brass],
        [4.04, 0.14, brass],
        [4.195, 0.067, bronze],
        [4.275, 0, brass],
      ],
      10,
    ),
    ...box([0.734, 1.089, 0.205], [1.266, 1.131, 0.89], lacquer),
    ...box([0.808, 1.132, 0.209], [1.193, 1.155, 0.812], dark),
    ...[0.596, 1.405].flatMap((x) => hangingLamp(x, 1.12, 0.711)),
    ...[0.03, 0.071, 0.114].flatMap((z, i) =>
      box(
        [0.701 - z * 0.26, 1.21 - i * 0.036, z],
        [1.293 + z * 0.26, 1.41 - i * 0.087, z + 0.044],
        stone,
      ),
    ),
  ];
}

function moonGate(): Mesh {
  return [
    ...[-0.111, 1.103].flatMap((x) => [
      ...box([x - 0.224, -0.433, 0], [x + 0.224, 0.439, 0.103], stone),
      ...cylinder(x, 0, 0.09, 0.28, 0.134, 0.125, 10, dark),
      ...cylinder(x, 0, 0.27, 1.585, 0.111, 0.085, 10, red),
      ...cylinder(x, 0, 1.514, 1.56, 0.112, 0.114, 9, brass),
    ]),
    ...beam([-0.296, 0, 1.256], [1.297, 0, 1.256], 0.108, red),
    ...box([0.42, -0.079, 1.277], [0.592, 0.079, 1.617], lacquer),
    ...box([0.382, 0.078, 1.337], [0.618, 0.106, 1.57], dark),
    ...beam([0.441, 0.111, 1.405], [0.553, 0.111, 1.505], 0.035, brass),
    ...line(
      [
        [-0.4, 0, 1.795],
        [-0.237, 0, 1.683],
        [0.495, 0, 1.628],
        [1.244, 0, 1.684],
        [1.406, 0, 1.795],
      ],
      0.134,
      red,
    ),
    ...line(
      [
        [-0.426, 0, 1.88],
        [-0.26, 0, 1.785],
        [0.495, 0, 1.737],
        [1.26, 0, 1.785],
        [1.433, 0, 1.879],
      ],
      0.114,
      jade,
    ),
    ...line(
      [
        [-0.43, 0.066, 1.932],
        [-0.26, 0.066, 1.834],
        [0.495, 0.066, 1.782],
        [1.26, 0.066, 1.834],
        [1.435, 0.066, 1.93],
      ],
      0.035,
      brass,
    ),
  ];
}

function guardianLion(): Mesh {
  return [
    ...box([-0.429, -0.388, 0], [0.418, 0.391, 0.14], stone),
    ...box([-0.366, -0.322, 0.141], [0.365, 0.318, 0.235], cream),
    ...ellipsoid([-0.115, 0, 0.602], [0.24, 0.251, 0.392], jade),
    ...ellipsoid([0.031, 0, 1.045], [0.264, 0.286, 0.292], jade),
    ...ellipsoid([0.208, 0, 1.04], [0.181, 0.196, 0.204], ridge),
    ...ellipsoid([0.314, 0, 1.024], [0.108, 0.127, 0.107], jade),
    ...box([0.348, -0.097, 0.958], [0.377, 0.097, 0.99], dark),
    ...[-1, 1].flatMap((side) => [
      ...ellipsoid([0.024, side * 0.193, 1.293], [0.083, 0.079, 0.083], jade, 9),
      ...ellipsoid([0.221, side * 0.131, 1.142], [0.06, 0.051, 0.049], cream, 8),
      ...ellipsoid([0.273, side * 0.158, 1.137], [0.018, 0.018, 0.02], dark, 7),
      ...beam(
        [0.118, side * 0.156, 0.748],
        [0.183, side * 0.176, side === 1 ? 0.403 : 0.301],
        0.111,
        jade,
      ),
      ...ellipsoid([0.204, side * 0.181, side === 1 ? 0.434 : 0.3], [0.132, 0.095, 0.063], ridge),
      ...[0.48, 0.85, 1.19, 1.59, 1.96].flatMap((a, i) =>
        ellipsoid(
          [
            0.056 + 0.18 * Math.cos(a),
            side * (0.205 + (i % 2) * 0.044),
            0.92 + 0.281 * Math.sin(a),
          ],
          [0.075, 0.069, 0.072],
          i % 2 ? jade : ridge,
          7,
        ),
      ),
    ]),
    ...ellipsoid([0.227, 0.181, 0.324], [0.116, 0.11, 0.107], bronze),
    ...line(
      [
        [-0.309, -0.002, 0.475],
        [-0.376, 0.186, 0.562],
        [-0.244, 0.286, 0.765],
      ],
      0.079,
      jade,
    ),
  ];
}

function hangingLamp(x: number, y: number, z: number): Mesh {
  return [
    ...turn(
      x,
      y,
      [
        [z, 0.085, wood],
        [z + 0.04, 0.083, wood],
        [z + 0.18, 0.1, light],
        [z + 0.223, 0.105, lacquer],
        [z + 0.26, 0.047, brass],
      ],
      8,
    ),
    ...[-1, 1].flatMap((s) =>
      [-1, 1].flatMap((t) =>
        beam(
          [x + s * 0.061, y + t * 0.061, z + 0.034],
          [x + s * 0.065, y + t * 0.065, z + 0.198],
          0.019,
          lacquer,
        ),
      ),
    ),
  ];
}

function koiLantern(): Mesh {
  return [
    ...cylinder(0, 0, 0, 0.111, 0.415, 0.393, 11, stone),
    ...cylinder(0, 0, 0.111, 0.129, 0.337, 0.329, 11, jade),
    ...turn(
      0,
      0,
      [
        [0.11, 0.161, cream],
        [0.219, 0.144, stone],
        [0.624, 0.078, stone],
        [0.697, 0.158, cream],
      ],
      8,
    ),
    ...hangingLamp(0, 0, 0.684),
    ...turn(
      0,
      0,
      [
        [0.91, 0.288, stone],
        [0.962, 0.277, stone],
        [1.11, 0.074, cream],
        [1.167, 0.036, stone],
      ],
      8,
    ),
    ...[-1, 1].flatMap((s) => [
      ...ellipsoid([s * 0.191, s * 0.203, 0.165], [0.136, 0.072, 0.049], s === 1 ? cream : bronze),
      ...polygon(
        [
          [s * 0.079, s * 0.203, 0.179],
          [s * 0.045, s * 0.295, 0.16],
          [s * 0.007, s * 0.216, 0.186],
        ],
        s === 1 ? red : cream,
      ),
      ...ellipsoid([s * 0.23, s * 0.2, 0.208], [0.052, 0.043, 0.012], s === 1 ? bronze : cream, 8),
    ]),
  ];
}

function bamboo(): Mesh {
  return [
    ...ellipsoid([0, 0, 0.08], [0.416, 0.355, 0.112], stone, 8),
    ...[
      [-0.172, -0.15, 1.37],
      [-0.1, 0.016, 1.46],
      [0.052, -0.19, 1.67],
      [0.09, 0.115, 1.176],
      [0.226, 0.031, 1.29],
    ].flatMap(([x, y, h], i) => [
      ...cylinder(x!, y!, 0.081, h!, 0.055, 0.038, 8, i % 2 ? tile : ridge),
      ...Array.from({ length: 5 }, (_, j) => {
        const z = ((j + 1) * h!) / 6;
        return cylinder(x!, y!, z, z + 0.031, 0.06 - j * 0.003, 0.059 - j * 0.003, 8, jade);
      }).flat(),
      ...[0.49, 0.74, 0.92].flatMap((t, j) => {
        const z = h! * t;
        const direction = i * 2.1 + j * 1.8;
        const a = Math.cos(direction);
        const b = Math.sin(direction);
        const point = (along: number, across: number, dz: number): Vec3 => [
          x! + a * along - b * across,
          y! + b * along + a * across,
          z + dz,
        ];
        return [
          ...beam(point(0.005, 0, 0), point(0.182, 0, 0.11), 0.024, tile),
          ...[0.056, 0.101, 0.16].flatMap((r, k) =>
            [-1, 1].flatMap((s) =>
              quad(
                [
                  point(r - 0.019, 0, r * 0.67),
                  point(r + 0.035, s * 0.082, r * 0.67 + 0.051),
                  point(r + 0.1, s * 0.132, r * 0.67 + 0.013),
                  point(r + 0.041, 0, r * 0.67),
                ],
                (j + k) % 3 ? tile : ridge,
              ),
            ),
          ),
        ];
      }),
    ]),
  ];
}

function footbridge(): Mesh {
  const points = Array.from({ length: 11 }, (_, i) => {
    const x = -0.448 + i * 0.1896;
    return [x, 0.092 + 0.432 * Math.sin((i * Math.PI) / 10)] as const;
  });
  return [
    ...box([-0.451, -0.419, 0], [1.45, 0.418, 0.069], stone),
    ...box([0.042, -0.421, 0.071], [0.949, 0.421, 0.082], jade),
    ...points.slice(1).flatMap(([x, z], i) => {
      const [a, b] = points[i]!;
      return quad(
        [
          [a, -0.281, b],
          [x - 0.009, -0.281, z],
          [x - 0.009, 0.281, z],
          [a, 0.281, b],
        ],
        i % 2 ? cream : wood,
      );
    }),
    ...[-0.319, 0.32].flatMap((y) => [
      ...line(
        points.map(([x, z]) => [x, y, z]),
        0.085,
        lacquer,
      ),
      ...line(
        points.map(([x, z]) => [x, y, z + 0.328]),
        0.061,
        red,
      ),
      ...[0, 2, 5, 8, 10].flatMap((i) => {
        const [x, z] = points[i]!;
        return [
          ...beam([x, y, z], [x, y, z + 0.374], 0.06, lacquer),
          ...cylinder(x, y, z + 0.367, z + 0.413, 0.047, 0.038, 8, brass),
        ];
      }),
    ]),
  ];
}

function gongStand(): Mesh {
  return [
    ...box([-0.444, -0.302, 0], [0.446, 0.327, 0.095], stone),
    ...[-0.347, 0.346].flatMap((x) => [
      ...beam([x, 0.014, 0.088], [x, 0.014, 1.193], 0.089, lacquer),
      ...beam([x, 0.012, 0.514], [x, 0.254, 0.095], 0.055, wood),
      ...cylinder(x, 0.014, 1.182, 1.257, 0.059, 0.021, 8, brass),
    ]),
    ...line(
      [
        [-0.436, 0.016, 1.22],
        [-0.284, 0.016, 1.162],
        [0.277, 0.016, 1.162],
        [0.435, 0.016, 1.22],
      ],
      0.074,
      red,
    ),
    ...rotateX(
      turn(
        0,
        0,
        [
          [0, 0.28, bronze],
          [0.048, 0.283, brass],
          [0.062, 0.263, bronze],
          [0.082, 0.079, brass],
        ],
        20,
      ),
      -Math.PI / 2,
      0,
      0,
    ).map(({ v, material }) => ({
      material,
      v: v.map(([x, y, z]) => [x, y, z + 0.727]) as unknown as typeof v,
    })),
    ...[-0.124, 0.124].flatMap((x) => beam([x, 0.02, 1.156], [x, 0.056, 0.974], 0.026, brass)),
    ...beam([0.38, 0.213, 0.11], [0.22, 0.271, 0.785], 0.038, wood),
    ...ellipsoid([0.213, 0.275, 0.808], [0.049, 0.045, 0.062], red, 8),
  ];
}

function rakedGarden(): Mesh {
  return [
    ...box([-0.445, -0.44, 0], [1.441, 1.441, 0.099], stone),
    ...box([-0.375, -0.367, 0.098], [1.37, 1.355, 0.11], cream),
    ...[0.27, 0.405, 0.542, 0.679].flatMap((r) =>
      line(
        Array.from({ length: 21 }, (_, i) => {
          const a = (i * Math.PI) / 10;
          return [0.286 + Math.cos(a) * r * 0.956, 0.41 + Math.sin(a) * r, 0.113];
        }),
        0.022,
        stone,
      ),
    ),
    ...[
      [0.222, 0.381, 0.431],
      [0.465, 0.56, 0.248],
      [0.048, 0.421, 0.226],
    ].flatMap(([x, y, z], i) => [
      ...ellipsoid([x!, y!, 0.152], [0.19, 0.167, 0.069], tile, 8),
      ...ellipsoid([x!, y!, 0.173 + z! * 0.31], [0.132, 0.145, z! * 0.44], i % 2 ? stone : dark, 7),
    ]),
    ...[0.15, 0.417, 0.697, 0.961, 1.222].flatMap((y, i) =>
      ellipsoid([1.079 + Math.sin(i * 1.7) * 0.087, y, 0.132], [0.176, 0.11, 0.038], stone, 8),
    ),
  ];
}

function stoneLamp(): Mesh {
  return [
    ...square(0, 0, 0, 0.134, 0.259, 0.222, stone),
    ...square(0, 0, 0.132, 0.444, 0.126, 0.094, cream),
    ...square(0, 0, 0.444, 0.493, 0.19, 0.19, violet),
    ...hangingLamp(0, 0, 0.493),
    ...curvedRoof(0, 0, 0.714, 0.31, 0.31, 0.287),
  ];
}

function pavilion(): Mesh {
  return [
    ...box([-0.44, -0.44, 0], [1.44, 1.44, 0.11], stone),
    ...box([-0.302, -0.31, 0.105], [1.306, 1.299, 0.182], cream),
    ...[-0.217, 1.217].flatMap((x) =>
      [-0.217, 1.217].flatMap((y) => [
        ...cylinder(x, y, 0.179, 1.277, 0.078, 0.066, 9, wood),
        ...cylinder(x, y, 0.181, 0.31, 0.105, 0.096, 8, stone),
        ...hangingLamp(x, y, 0.973),
      ]),
    ),
    ...box([-0.342, -0.342, 1.18], [1.342, 1.342, 1.277], lacquer),
    ...curvedRoof(0.5, 0.5, 1.238, 0.908, 0.908, 0.698),
    ...turn(
      0.5,
      0.5,
      [
        [1.771, 0.09, dark],
        [1.959, 0.052, brass],
        [2.101, 0.019, brass],
      ],
      8,
    ),
  ];
}

function latticeWall(): Mesh {
  const lattice = (y: number, z: number, other: number, rise: number, mat: Material) =>
    beam([0.423, y, z], [0.423, other, rise], 0.033, mat);
  return [
    ...edge(-0.49, 0.49, 0, 0.138, stone),
    ...edge(-0.49, 0.49, 0.137, 0.253, lacquer),
    ...edge(-0.49, 0.49, 0.845, 0.968, tile),
    ...[-0.43, 0, 0.43].flatMap((y) => [
      ...beam([0.422, y, 0.121], [0.422, y, 0.875], 0.079, red),
      ...beam([0.423, y, 0.335], [0.423, y, 0.398], 0.088, brass),
    ]),
    ...[-0.414, 0.017].flatMap((y) => [
      ...lattice(y, 0.274, y + 0.396, 0.806, lacquer),
      ...lattice(y, 0.806, y + 0.396, 0.274, lacquer),
      ...lattice(y, 0.548, y + 0.396, 0.548, tile),
      ...lattice(y + 0.198, 0.274, y + 0.198, 0.814, jade),
    ]),
  ];
}

export const PAGODA_MODELS = {
  'moss-lanterns-small': stoneLamp,
  'moss-lanterns-large': pavilion,
  'moss-lanterns-wall': latticeWall,
  'moss-lanterns-roof': () => [
    ...curvedRoof(0, 0, 0.046, 0.463, 0.463, 0.663),
    ...turn(
      0,
      0,
      [
        [0.541, 0.062, tile],
        [0.65, 0.069, brass],
        [0.77, 0.022, brass],
      ],
      8,
    ),
  ],
  'moss-lanterns-pagoda': pagoda,
  'moss-lanterns-torii': moonGate,
  'moss-lanterns-lion': guardianLion,
  'moss-lanterns-koi': koiLantern,
  'moss-lanterns-bamboo': bamboo,
  'moss-lanterns-bridge': footbridge,
  'moss-lanterns-gong': gongStand,
  'moss-lanterns-garden': rakedGarden,
};
