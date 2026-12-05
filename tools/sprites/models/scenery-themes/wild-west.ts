import { beam, box, cylinder, loft, polygon, quad, rotateX } from '../../mesh';
import type { Mesh, Vec3 } from '../../mesh';
import { edge, ellipsoid, glow, line, paint, turn } from './landmark-mesh';

const pine = { ...paint('timber'), finish: 'wood' } as const;
const oak = { ...paint('wood'), finish: 'wood' } as const;
const umber = paint('wood', -2);
const leather = paint('animal-chestnut');
const tin = { ...paint('steel'), finish: 'metal' } as const;
const iron = paint('animal-slate', -1);
const canvas = paint('animal-ivory');
const dust = paint('animal-gold');
const adobe = paint('brick', 1);
const red = paint('red');
const gold = paint('yellow');
const blue = paint('signal');
const dark = paint('gloom');

function siding(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  low: number,
  high: number,
  rows: number,
): Mesh {
  const step = (high - low) / rows;
  return Array.from({ length: rows }, (_, row) => {
    const z = low + row * step;
    return box([x0, y0, z], [x1, y1 + (row % 3) * 0.011, z + step * 0.938], row % 3 ? pine : oak);
  }).flat();
}

function porchRoof(span = 0.49, y = 0, z = 0, sawtooth = false): Mesh {
  const profiles: readonly (readonly [number, number])[][] = sawtooth
    ? [
        [
          [-0.46, 0.06],
          [-0.17, 0.55],
          [-0.17, 0.12],
        ],
        [
          [-0.17, 0.12],
          [0.14, 0.58],
          [0.14, 0.15],
        ],
        [
          [0.14, 0.15],
          [0.46, 0.62],
          [0.46, 0.1],
        ],
      ]
    : [
        [
          [-0.16, 0.12],
          [0.08, 0.076],
          [0.5, 0.022],
        ],
      ];
  const strips = Math.round(span * 24);
  const step = (2 * span) / strips;
  return profiles.flatMap((profile) => [
    ...Array.from({ length: strips }, (_, i) => {
      const x = -span + i * step;
      const section = (dx: number, up: number): Vec3[] =>
        profile.map(([dy, dz]) => [x + dx, y + dy, z + dz + up]);
      return [
        ...loft(section(0, 0), section(step * 0.27, 0.027), tin),
        ...loft(section(step * 0.27, 0.027), section(step * 0.56, 0.024), i % 4 ? tin : iron),
        ...loft(section(step * 0.56, 0.024), section(step, 0), iron),
      ];
    }).flat(),
    ...line(
      profile.map(([dy, dz]) => [-span, y + dy, z + dz - 0.009]),
      0.035,
      oak,
    ),
    ...line(
      profile.map(([dy, dz]) => [span, y + dy, z + dz - 0.009]),
      0.035,
      oak,
    ),
  ]);
}

function saloon(): Mesh {
  return [
    ...box([-0.447, -0.423, 0], [2.449, 1.44, 0.1], umber),
    ...siding(-0.399, 2.393, -0.39, 0.87, 0.1, 2.294, 18),
    ...siding(-0.393, 2.391, 0.784, 0.927, 2.294, 2.619, 4),
    ...box([0.062, 0.782, 2.59], [1.946, 0.961, 2.802], oak),
    ...box([0.367, 0.81, 2.77], [1.668, 0.95, 2.956], leather),
    ...beam([-0.41, 0.937, 2.61], [2.412, 0.937, 2.61], 0.053, oak),
    ...beam([0.064, 0.958, 2.805], [1.946, 0.958, 2.805], 0.063, dust),
    ...box([0.27, 0.921, 2.414], [1.731, 0.96, 2.718], umber),
    ...beam([0.289, 0.966, 2.433], [1.714, 0.966, 2.433], 0.037, gold),
    // The sign's letters are beams in the facade plane so they share its depth and lighting.
    ...[
      [
        [0.16, 0.16],
        [0, 0.16],
        [0, 0.08],
        [0.16, 0.08],
        [0.16, 0],
        [0, 0],
      ],
      [
        [0, 0],
        [0.03, 0.16],
        [0.145, 0.16],
        [0.175, 0],
        [0.145, 0.079],
        [0.026, 0.079],
      ],
      [
        [0, 0.16],
        [0, 0],
        [0.154, 0],
      ],
      [
        [0, 0],
        [0, 0.16],
        [0.153, 0.16],
        [0.153, 0],
        [0, 0],
      ],
      [
        [0, 0],
        [0, 0.16],
        [0.153, 0.16],
        [0.153, 0],
        [0, 0],
      ],
      [
        [0, 0],
        [0, 0.16],
        [0.156, 0],
        [0.156, 0.16],
      ],
    ].flatMap((glyph, i) =>
      line(
        glyph.map(([x, z]) => [0.374 + i * 0.222 + x!, 0.974, 2.491 + z!]),
        0.022,
        canvas,
      ),
    ),
    ...[-0.24, 0.61, 1.39, 2.237].flatMap((x) => [
      ...beam([x, 1.32, 0.1], [x, 1.32, 1.183], 0.099, oak),
      ...beam([x, 1.32, 1.069], [x, 1.079, 1.229], 0.066, pine),
      ...beam([x, 0.906, 1.413], [x, 0.906, 2.273], 0.064, oak),
    ]),
    ...[-0.06, 0.979, 1.992].flatMap((x) => [
      ...box([x - 0.2, 0.912, 1.55], [x + 0.2, 0.96, 2.065], oak),
      ...box([x - 0.157, 0.961, 1.591], [x + 0.157, 0.973, 2.02], iron),
      ...beam([x, 0.981, 1.592], [x, 0.981, 2.016], 0.039, pine),
      ...beam([x - 0.156, 0.981, 1.791], [x + 0.156, 0.981, 1.791], 0.034, pine),
      ...box([x - 0.229, 0.924, 1.52], [x + 0.229, 1.004, 1.583], pine),
    ]),
    ...porchRoof(1.437, 0.924, 1.156).map(({ v, material }) => ({
      material,
      v: v.map(([x, y, z]) => [x + 1, y, z]) as unknown as typeof v,
    })),
    ...box([0.635, 0.902, 0.12], [1.365, 0.944, 1.081], dark),
    ...[0.669, 1.035].flatMap((x) => [
      ...box([x, 0.945, 0.375], [x + 0.298, 0.98, 0.816], oak),
      ...cylinder(x + 0.149, 0.962, 0.815, 0.876, 0.147, 0.036, 7, pine),
    ]),
    ...mineBarrel(1.948, 1.129, 0.104, 0.184),
  ];
}

function mineBarrel(x: number, y: number, z: number, r: number): Mesh {
  return turn(
    x,
    y,
    [
      [z, r * 0.8, oak],
      [z + r * 0.23, r * 0.89, tin],
      [z + r, r, pine],
      [z + r * 1.42, r * 0.938, oak],
      [z + r * 1.61, r * 0.91, tin],
      [z + r * 1.9, r * 0.8, oak],
    ],
    12,
  );
}

function minePortal(): Mesh {
  return [
    ...box([-0.437, -0.436, 0], [1.443, 0.434, 0.079], dust),
    ...ellipsoid([0.5, -0.21, 0.723], [0.93, 0.255, 0.814], adobe, 9),
    ...ellipsoid([0.5, 0.048, 0.53], [0.506, 0.092, 0.587], dark, 10),
    ...[-0.03, 1.041].flatMap((x) => [
      ...beam([x, 0.155, 0.1], [x, 0.133, 1.144], 0.161, oak),
      ...beam([x, 0.137, 0.89], [0.5 + (x - 0.5) * 0.61, 0.146, 1.15], 0.078, pine),
      ...box([x - 0.102, 0.057, 0.071], [x + 0.102, 0.259, 0.166], tin),
    ]),
    ...beam([-0.18, 0.142, 1.165], [1.17, 0.142, 1.165], 0.164, pine),
    ...box([0.228, 0.211, 1.22], [0.768, 0.265, 1.406], umber),
    ...line(
      [
        [0.363, 0.269, 1.309],
        [0.647, 0.269, 1.309],
        [0.574, 0.269, 1.365],
      ],
      0.036,
      gold,
    ),
    ...[0.234, 0.778].flatMap((x) => beam([x, -0.123, 0.106], [x, 0.459, 0.125], 0.047, tin)),
    ...[-0.038, 0.127, 0.292, 0.406].flatMap((y) =>
      beam([0.154, y, 0.097], [0.866, y, 0.097], 0.067, oak),
    ),
    ...ellipsoid([1.264, 0.235, 0.188], [0.166, 0.189, 0.194], adobe, 7),
  ];
}

function cactus(x: number, y: number, z: number, r: number): Mesh {
  const skin = paint('green');
  const rib = paint('grass', 1);
  return [
    ...turn(
      x,
      y,
      [
        [0, r * 0.83, skin],
        [z * 0.87, r, skin],
        [z, r * 0.61, skin],
      ],
      10,
    ),
    ...Array.from({ length: 8 }, (_, i) => {
      const a = (i * Math.PI) / 4;
      const p = (radius: number, height: number): Vec3 => [
        x + Math.cos(a) * radius,
        y + Math.sin(a) * radius,
        height,
      ];
      return line(
        [p(r * 0.86, 0.12), p(r, z * 0.66), p(r * 0.97, z * 0.881), p(r * 0.66, z * 0.99)],
        0.021,
        rib,
      );
    }).flat(),
    ...[-1, 1].flatMap((s) => {
      const dz = z * (s === 1 ? 0.7 : 0.51);
      return [
        ...ellipsoid([x + s * r * 1.19, y, dz], [r * 1.19, r * 0.63, r * 0.67], skin),
        ...turn(
          x + s * r * 1.94,
          y,
          [
            [dz - r * 0.026, r * 0.69, skin],
            [dz + r * 2.09, r * 0.65, skin],
            [dz + r * 2.6, r * 0.21, skin],
          ],
          8,
        ),
      ];
    }),
  ];
}

function grove(): Mesh {
  return [
    ...ellipsoid([0, 0, 0.087], [0.448, 0.413, 0.104], dust, 8),
    ...cactus(-0.113, -0.13, 1.5, 0.111),
    ...cactus(0.18, 0.136, 0.94, 0.074),
    ...cactus(-0.135, 0.256, 0.645, 0.067),
    ...ellipsoid([-0.301, 0.077, 0.141], [0.091, 0.075, 0.102], adobe, 7),
  ];
}

function wheel(x: number, y: number, r: number): Mesh {
  const point = (a: number, radius: number): Vec3 => [
    x + radius * Math.cos(a),
    y,
    r + radius * Math.sin(a),
  ];
  return [
    ...line(
      Array.from({ length: 13 }, (_, i) => point((i * Math.PI) / 6, r - 0.02)),
      0.047,
      iron,
    ),
    ...Array.from({ length: 10 }, (_, i) =>
      beam([x, y, r], point((i * Math.PI) / 5, r - 0.025), 0.029, oak),
    ).flat(),
    ...ellipsoid([x, y, r], [0.061, 0.037, 0.061], tin, 8),
  ];
}

function wagon(): Mesh {
  const hood = (x: number): Vec3[] =>
    Array.from({ length: 10 }, (_, i) => {
      const a = (i * Math.PI) / 9;
      return [x, 0.332 * Math.cos(a), 0.82 + 0.448 * Math.sin(a)];
    });
  return [
    ...box([-0.434, -0.311, 0.345], [1.123, 0.311, 0.528], umber),
    ...siding(-0.423, 1.11, -0.316, 0.31, 0.49, 0.836, 4),
    ...[-0.213, 0.806].flatMap((x) => [
      ...wheel(x, -0.366, 0.246),
      ...wheel(x, 0.366, 0.246),
      ...beam([x, -0.38, 0.246], [x, 0.38, 0.246], 0.063, iron),
    ]),
    ...Array.from({ length: 7 }, (_, i) => {
      const x = -0.439 + i * 0.228;
      return loft(hood(x), hood(x + 0.227), i % 3 ? canvas : dust);
    }).flat(),
    ...[-0.437, -0.023, 0.414, 0.786, 1.15].flatMap((x) => line(hood(x + 0.012), 0.028, dust)),
    ...polygon(hood(-0.427), leather),
    ...[-0.187, 0.19].flatMap((y) => beam([1.082, y, 0.44], [1.456, y * 0.78, 0.309], 0.056, oak)),
  ];
}

function waterTower(): Mesh {
  return [
    ...box([-0.432, -0.439, 0], [1.429, 0.439, 0.102], dust),
    ...[0.132, 0.952].flatMap((x) =>
      [-0.322, 0.322].flatMap((y) => [
        ...beam([x, y, 0.099], [x * 0.83 + 0.09, y * 0.73, 1.802], 0.125, oak),
        ...beam([x, y, 0.23], [(1.084 - x) * 0.83 + 0.09, y * 0.73, 1.644], 0.062, pine),
      ]),
    ),
    ...box([0.043, -0.412, 1.584], [1.016, 0.413, 1.692], oak),
    ...turn(
      0.538,
      0,
      [
        [1.655, 0.38, pine],
        [1.742, 0.402, tin],
        [1.839, 0.414, pine],
        [2.239, 0.414, pine],
        [2.307, 0.414, tin],
        [2.473, 0.417, oak],
        [2.517, 0.439, iron],
        [2.7, 0.076, tin],
      ],
      14,
    ),
    ...Array.from({ length: 14 }, (_, i) => {
      const angle = (i * Math.PI) / 7;
      const x = 0.538 + 0.406 * Math.cos(angle);
      const y = 0.406 * Math.sin(angle);
      return beam([x, y, 1.84], [x, y, 2.47], 0.018, umber);
    }).flat(),
    ...line(
      [
        [0.88, 0.04, 1.695],
        [1.138, 0.04, 1.69],
        [1.138, 0.04, 1.25],
        [1.35, 0.04, 1.25],
        [1.35, 0.04, 1.114],
      ],
      0.095,
      tin,
    ),
    ...[0.057, 0.217].flatMap((x) => beam([x, 0.386, 0.1], [x + 0.029, 0.359, 1.665], 0.045, oak)),
    ...Array.from({ length: 9 }, (_, i) =>
      beam([0.063, 0.377, 0.22 + i * 0.16], [0.259, 0.377, 0.22 + i * 0.16], 0.036, pine),
    ).flat(),
  ];
}

function porchWall(): Mesh {
  return [
    ...edge(-0.49, 0.49, 0, 0.087, umber),
    ...Array.from({ length: 11 }, (_, i) => {
      const y = -0.488 + i * 0.089;
      return edge(y, y + 0.082, 0.085, 0.431 + (i % 2) * 0.011, i % 3 ? pine : oak);
    }).flat(),
    ...edge(-0.49, 0.49, 0.422, 0.49, oak),
    ...edge(-0.49, 0.49, 0.781, 0.86, pine),
    ...[-0.43, -0.14, 0.145, 0.43].flatMap((y) =>
      beam([0.42, y, 0.463], [0.42, y, 0.791], 0.077, oak),
    ),
  ];
}

function outpost(): Mesh {
  const star = Array.from({ length: 10 }, (_, i) => {
    const angle = (i / 5) * Math.PI;
    const r = i % 2 ? 0.084 : 0.169;
    return [0.025 + r * Math.sin(angle), 0.097, 1.032 + r * Math.cos(angle)] as const;
  });
  return [
    ...box([-0.276, -0.16, 0], [0.194, 0.16, 0.092], dust),
    ...beam([-0.083, 0, 0.08], [-0.083, 0, 1.288], 0.09, oak),
    ...box([-0.355, -0.061, 0.9], [0.36, 0.075, 1.174], umber),
    ...star.flatMap((point, i) =>
      polygon([[0.025, 0.103, 1.032], point, star[(i + 1) % star.length]!], gold),
    ),
    ...polygon(
      [
        [-0.447, 0.047, 0.658],
        [-0.349, 0.048, 0.779],
        [0.284, 0.071, 0.779],
        [0.284, 0.071, 0.589],
        [-0.349, 0.048, 0.589],
      ],
      pine,
    ),
    ...polygon(
      [
        [-0.29, 0.048, 0.493],
        [0.344, 0.062, 0.508],
        [0.439, 0.066, 0.42],
        [0.344, 0.062, 0.338],
        [-0.29, 0.048, 0.331],
      ],
      red,
    ),
    ...beam([-0.253, 0.082, 0.67], [0.169, 0.081, 0.674], 0.026, umber),
    ...beam([-0.202, 0.078, 0.42], [0.246, 0.078, 0.421], 0.023, canvas),
  ];
}

function hitch(): Mesh {
  return [
    ...mineBarrel(-0.258, 0.165, 0, 0.173),
    ...[-0.321, 0.34].flatMap((x) => beam([x, -0.182, 0], [x, -0.182, 0.7], 0.11, oak)),
    ...beam([-0.403, -0.183, 0.629], [0.435, -0.183, 0.629], 0.084, pine),
    ...line(
      [
        [0.157, -0.185, 0.653],
        [0.228, -0.102, 0.601],
        [0.25, -0.075, 0.411],
        [0.194, -0.062, 0.321],
        [0.113, -0.064, 0.389],
        [0.133, -0.097, 0.59],
      ],
      0.034,
      dust,
    ),
    ...line(
      [
        [-0.242, -0.131, 0.636],
        [-0.218, -0.131, 0.535],
        [-0.167, -0.131, 0.511],
        [-0.12, -0.131, 0.536],
        [-0.104, -0.131, 0.631],
      ],
      0.026,
      tin,
    ),
  ];
}

function mesa(): Mesh {
  const strata = [
    [0, 0.92],
    [0.14, 0.914],
    [0.31, 0.76],
    [0.51, 0.705],
    [0.66, 0.574],
    [0.81, 0.584],
    [1.115, 0.459],
    [1.258, 0.438],
    [1.47, 0.345],
  ] as const;
  const point = (i: number, [z, r]: readonly [number, number]): Vec3 => {
    const a = (i * Math.PI) / 5;
    return [
      0.48 + Math.cos(a) * r * (1 + Math.cos(i * 3.77) * 0.039) - z * 0.067,
      0.5 + Math.sin(a) * r * 0.85,
      z + z * Math.sin(i * 2.51) * 0.045,
    ];
  };
  return [
    ...strata
      .slice(1)
      .flatMap((band, i) => [
        ...Array.from({ length: 10 }, (_, j) =>
          quad(
            [point(j, strata[i]!), point(j + 1, strata[i]!), point(j + 1, band), point(j, band)],
            [adobe, dust, leather, adobe, dust, adobe, leather, adobe][i]!,
          ),
        ).flat(),
      ]),
    ...polygon(
      Array.from({ length: 10 }, (_, i) => point(i, strata.at(-1)!)),
      adobe,
    ),
    ...[
      [0.254, 1.313],
      [0.9, 1.174],
      [1.285, 0.714],
      [1.242, 0.014],
    ].flatMap(([x, y], i) =>
      ellipsoid([x!, y!, 0.127], [0.168, 0.128, 0.14 + (i % 2) * 0.07], i % 2 ? adobe : dust, 7),
    ),
  ];
}

function trough(): Mesh {
  return [
    ...box([-0.426, -0.207, 0.06], [0.431, 0.204, 0.18], oak),
    ...box([-0.43, -0.218, 0.165], [0.433, -0.167, 0.285], pine),
    ...box([-0.43, 0.165, 0.165], [0.433, 0.221, 0.285], pine),
    ...[-0.383, 0.348].flatMap((x) => [
      ...box([x - 0.036, -0.216, 0.134], [x + 0.077, 0.216, 0.284], oak),
      ...box([x - 0.035, -0.184, 0], [x + 0.047, 0.185, 0.076], umber),
    ]),
    ...box([-0.346, -0.167, 0.194], [0.348, 0.165, 0.221], blue),
    ...beam([-0.283, 0.028, 0.224], [-0.036, 0.051, 0.224], 0.009, paint('foam')),
    ...line(
      [
        [-0.386, -0.113, 0.077],
        [-0.386, -0.113, 0.415],
        [-0.247, -0.113, 0.414],
        [-0.247, -0.113, 0.344],
      ],
      0.042,
      tin,
    ),
  ];
}

function kettle(): Mesh {
  return [
    ...turn(
      0,
      0,
      [
        [0, 0.273, iron],
        [0.19, 0.383, iron],
        [0.445, 0.31, tin],
        [0.502, 0.333, iron],
      ],
      12,
    ),
    ...cylinder(0, 0, 0.5, 0.513, 0.27, 0.269, 12, glow('red')),
    ...cylinder(0, 0, 0.513, 0.529, 0.177, 0.176, 10, glow('orange')),
    ...[-1, 1].flatMap((s) => [
      ...ellipsoid([0, s * 0.317, 0.339], [0.107, 0.096, 0.108], tin, 8),
      ...ellipsoid([0, s * 0.398, 0.345], [0.05, 0.028, 0.052], iron, 8),
    ]),
  ];
}

function furnace(): Mesh {
  return [
    ...box([-0.441, -0.432, 0], [1.427, 1.43, 0.095], iron),
    ...box([-0.234, -0.167, 0.091], [0.662, 0.769, 0.931], adobe),
    ...box([-0.158, 0.773, 0.134], [0.575, 0.81, 0.543], iron),
    ...box([0.055, 0.807, 0.183], [0.359, 0.829, 0.437], glow('orange')),
    ...turn(
      0.218,
      0.24,
      [
        [0.8, 0.389, iron],
        [1.07, 0.263, tin],
        [1.59, 0.209, iron],
        [1.784, 0.282, tin],
      ],
      10,
    ),
    ...line(
      [
        [0.231, 0.249, 1.34],
        [0.79, 0.249, 1.36],
        [1.052, 0.557, 1.19],
        [1.052, 0.864, 0.822],
      ],
      0.169,
      tin,
    ),
    ...[0.291, 0.984].flatMap((x) => [
      ...turn(
        x,
        1.01,
        [
          [0.097, 0.205, iron],
          [0.36, 0.237, iron],
          [0.61, 0.319, tin],
          [0.854, 0.309, iron],
        ],
        8,
      ),
      ...cylinder(x, 1.01, 0.854, 0.869, 0.225, 0.225, 8, adobe),
    ]),
    ...rotateX(beam([0, 0.82, 0.545], [0.45, 0.82, 0.545], 0.069, tin), 0.08, 0.82, 0.545),
  ];
}

export const WILD_WEST_MODELS = {
  'cinderworks-small': kettle,
  'cinderworks-large': furnace,
  'cinderworks-wall': () => [
    ...edge(-0.49, 0.49, 0, 0.9, iron),
    ...[-0.465, -0.235, -0.005, 0.225].flatMap((y) => [
      ...box([0.409, y, 0.041], [0.472, y + 0.216, 0.861], tin),
      ...[0.11, 0.78].flatMap((z) =>
        ellipsoid([0.471, y + 0.06, z], [0.027, 0.026, 0.026], pine, 7),
      ),
    ]),
    ...beam([0.471, -0.443, 0.325], [0.471, 0.45, 0.592], 0.061, red, 0.045),
    ...edge(-0.49, 0.49, 0.86, 0.965, tin),
  ],
  'cinderworks-roof': () => porchRoof(0.478, 0, 0, true),
  'cinderworks-saloon': saloon,
  'cinderworks-mine': minePortal,
  'cinderworks-saguaro': grove,
  'cinderworks-wagon': wagon,
  'cinderworks-water-tower': waterTower,
  'cinderworks-porch': porchWall,
  'cinderworks-sign': outpost,
  'cinderworks-hitch': hitch,
  'cinderworks-mesa': mesa,
  'cinderworks-trough': trough,
};
