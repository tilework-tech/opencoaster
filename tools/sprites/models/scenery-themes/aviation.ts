import { beam, box, loft, polygon, quad, rotateX } from '../../mesh';
import type { Mesh, Vec3 } from '../../mesh';
import { edge, ellipsoid, glow, line, paint, turn } from './landmark-mesh';
import { lantern, steppingBase } from './park-mesh';

const blue = { ...paint('blue'), finish: 'metal' } as const;
const red = { ...paint('red', 1), finish: 'metal' } as const;
const silver = { ...paint('steel', 1), finish: 'metal' } as const;
const dark = { ...paint('animal-slate', -1), finish: 'metal' } as const;
const brass = { ...paint('animal-gold', 1), finish: 'metal' } as const;
const cream = paint('animal-ivory', 1);
const stone = { ...paint('stone'), finish: 'masonry' } as const;
const glass = { ...paint('signal'), finish: 'glass' } as const;
const rubber = paint('asphalt');

function windsock(): Mesh {
  const rings: Vec3[][] = Array.from({ length: 7 }, (_, i) => {
    const radius = 0.135 - i * 0.013;
    return Array.from({ length: 10 }, (_, j) => {
      const a = (j * Math.PI) / 5;
      return [
        -0.11 + i * 0.088,
        radius * Math.cos(a),
        1.06 - (i / 6) ** 2 * 0.184 + radius * Math.sin(a),
      ];
    });
  });
  return [
    ...turn(
      -0.299,
      0,
      [
        [0, 0.16, stone],
        [0.102, 0.106, silver],
        [0.191, 0.062, blue],
        [1.148, 0.035, cream],
        [1.214, 0.045, brass],
      ],
      10,
    ),
    ...line(
      [
        [-0.299, 0, 1.11],
        [-0.11, -0.094, 1.08],
        [-0.11, 0.094, 1.08],
        [-0.299, 0, 1.11],
      ],
      0.021,
      dark,
    ),
    ...rings
      .slice(1)
      .flatMap((ring, i) =>
        ring.flatMap((point, j) =>
          quad(
            [rings[i][j], point, ring[(j + 1) % 10], rings[i][(j + 1) % 10]],
            i % 2 ? cream : red,
          ),
        ),
      ),
  ];
}

function guardrail(): Mesh {
  return [
    ...edge(-0.478, 0.478, 0.226, 0.336, blue),
    ...edge(-0.478, 0.478, 0.652, 0.792, blue),
    ...[-0.422, 0, 0.422].flatMap((y) => [
      ...box([0.347, y - 0.053, 0], [0.484, y + 0.053, 0.151], stone),
      ...box([0.381, y - 0.034, 0.13], [0.456, y + 0.034, 0.948], cream),
      ...box([0.421, y - 0.05, 0.713], [0.474, y + 0.05, 0.778], silver),
      ...box([0.456, y - 0.02, 0.842], [0.47, y + 0.02, 0.905], brass),
    ]),
  ];
}

function hangarRoof(): Mesh {
  const section = (y: number, dz: number): Vec3[] =>
    Array.from({ length: 11 }, (_, i) => {
      const a = (i * Math.PI) / 10;
      return [-0.452 * Math.cos(a), y, 0.105 + Math.sin(a) * 0.639 + dz];
    });
  return [
    ...loft(section(-0.472, 0), section(0.472, 0), blue),
    ...Array.from({ length: 13 }, (_, i) =>
      line(section(-0.46 + i * 0.0765, 0.013), 0.022, i % 4 ? blue : silver),
    ).flat(),
    ...[-0.455, 0.455].flatMap((x) => beam([x, -0.475, 0.098], [x, 0.475, 0.098], 0.035, silver)),
  ];
}

function glider(): Mesh {
  return [
    ...steppingBase(0.5, 0, 0.937, 0.449, stone, silver),
    ...[-0.04, 0.93].flatMap((x) =>
      line(
        [
          [x, -0.23, 0.18],
          [x, 0, 0.704],
          [x, 0.23, 0.18],
        ],
        0.072,
        blue,
      ),
    ),
    ...ellipsoid([0.53, 0, 0.74], [0.7, 0.09, 0.095], cream, 14),
    ...ellipsoid([-0.045, 0, 0.803], [0.174, 0.062, 0.063], glass, 12),
    ...[-1, 1].flatMap((s) => [
      ...polygon(
        [
          [0.237, 0, 0.768],
          [0.537, s * 0.463, 0.928],
          [0.68, s * 0.442, 0.945],
          [0.56, 0, 0.813],
        ],
        cream,
      ),
      ...beam([0.237, 0, 0.774], [0.537, s * 0.456, 0.932], 0.031, blue),
      ...polygon(
        [
          [0.98, 0, 0.757],
          [1.276, s * 0.27, 0.794],
          [1.34, 0, 0.795],
        ],
        blue,
      ),
    ]),
    ...polygon(
      [
        [0.98, 0, 0.781],
        [1.23, 0, 1.1],
        [1.373, 0, 1.081],
        [1.344, 0, 0.804],
      ],
      cream,
    ),
  ];
}

function propeller(x: number, y: number, z: number, radius: number): Mesh {
  return [
    ...[-0.4, 1.694, 3.789].flatMap((a) => {
      const pt = (r: number, t: number): Vec3 => [
        x,
        y + (Math.cos(a) * r - Math.sin(a) * t) * radius,
        z + (Math.sin(a) * r + Math.cos(a) * t) * radius,
      ];
      return [
        ...polygon(
          [pt(0, 0), pt(0.56, -0.127), pt(0.92, -0.09), pt(1, 0.045), pt(0.63, 0.17)],
          silver,
        ),
        ...polygon([pt(0.81, -0.1), pt(0.92, -0.09), pt(1, 0.045), pt(0.81, 0.104)], brass),
        ...beam(pt(0.11, 0), pt(0.91, 0.02), 0.016, dark),
      ];
    }),
    ...ellipsoid([x - 0.014, y, z], [radius * 0.29, radius * 0.21, radius * 0.21], brass, 10),
  ];
}

function biplane(): Mesh {
  const wing = (z: number, ends: number): Mesh => [
    ...box([0.72 - ends, 0.33, z], [0.72 + ends, 0.791, z + 0.055], cream),
    ...box([0.72 - ends + 0.04, 0.327, z + 0.049], [0.72 + ends - 0.04, 0.396, z + 0.068], red),
    ...Array.from({ length: 14 }, (_, i) => {
      const x = 0.72 - ends + ((i + 0.5) * ends * 2) / 14;
      return beam([x, 0.399, z + 0.059], [x, 0.78, z + 0.059], 0.012, brass);
    }).flat(),
    ...[-1, 1].flatMap((s) =>
      ellipsoid([0.72 + s * ends * 0.69, 0.572, z + 0.06], [0.125, 0.119, 0.012], blue, 11),
    ),
  ];
  const plane: Mesh = [
    ...ellipsoid([0.72, 0.669, 1.18], [0.189, 0.75, 0.169], red, 16),
    ...ellipsoid([0.72, 0.059, 1.185], [0.185, 0.167, 0.164], silver, 12),
    ...ellipsoid([0.72, 0.451, 1.305], [0.098, 0.14, 0.056], dark, 11),
    ...wing(1.05, 0.989),
    ...wing(1.618, 1.134),
    ...[-1, 1].flatMap((s) =>
      [0.402, 0.735].flatMap((y) => [
        ...beam([0.72 + s * 0.785, y + 0.02, 1.107], [0.72 + s * 0.854, y, 1.618], 0.039, brass),
        ...beam([0.72 + s * 0.827, y, 1.62], [0.72 + s * 0.326, y + 0.048, 1.1], 0.013, dark),
      ]),
    ),
    ...box([0.32, 1.11, 1.186], [1.12, 1.344, 1.231], red),
    ...polygon(
      [
        [0.72, 1.01, 1.23],
        [0.72, 1.23, 1.57],
        [0.72, 1.364, 1.547],
        [0.72, 1.367, 1.23],
      ],
      red,
    ),
    ...beam([0.72, -0.116, 0.978], [0.72, -0.116, 1.395], 0.049, brass),
    ...ellipsoid([0.72, -0.124, 1.195], [0.079, 0.053, 0.071], dark, 10),
    ...[-1, 1].flatMap((s) => [
      ...beam([0.72 + s * 0.091, 0.343, 1.088], [0.72 + s * 0.245, 0.29, 0.898], 0.032, silver),
      ...ellipsoid([0.72 + s * 0.245, 0.29, 0.882], [0.055, 0.106, 0.112], rubber, 11),
    ]),
  ];
  return [
    ...steppingBase(1, 0.5, 1.451, 0.936, stone, silver),
    ...beam([1.12, 0.724, 0.14], [0.728, 0.646, 1.069], 0.117, silver),
    ...rotateX(plane, -0.11, 0.64, 1.19),
  ];
}

function tower(): Mesh {
  const y = 0.47;
  return [
    ...steppingBase(0, 0.5, 0.456, 0.944, stone, silver),
    ...turn(
      0,
      y,
      [
        [0.185, 0.298, blue],
        [0.33, 0.265, cream],
        [0.57, 0.226, blue],
        [0.837, 0.194, cream],
        [1.124, 0.186, blue],
        [1.247, 0.227, silver],
        [1.439, 0.362, silver],
        [1.49, 0.4, blue],
        [1.846, 0.391, glass],
        [1.91, 0.436, cream],
        [2.039, 0.304, blue],
      ],
      10,
    ),
    ...Array.from({ length: 10 }, (_, i) => {
      const a = (i * Math.PI) / 5;
      return beam(
        [0.402 * Math.cos(a), y + 0.402 * Math.sin(a), 1.483],
        [0.399 * Math.cos(a), y + 0.399 * Math.sin(a), 1.861],
        0.027,
        silver,
      );
    }).flat(),
    ...beam([0, y, 2], [0, y, 2.411], 0.036, silver),
    ...beam([-0.267, y, 2.241], [0.267, y, 2.241], 0.029, silver),
    ...ellipsoid([0, y, 2.412], [0.047, 0.045, 0.053], glow('red'), 8),
    ...box([-0.123, 0.745, 0.176], [0.123, 0.859, 0.459], blue),
    ...box([-0.145, 0.857, 0.448], [0.145, 0.91, 0.497], cream),
  ];
}

function airship(): Mesh {
  return [
    ...steppingBase(0.5, 0, 0.942, 0.404, stone, silver),
    ...[-1, 1].flatMap((s) =>
      [-1, 1].flatMap((t) =>
        beam(
          [0.929 + s * 0.202, t * 0.214, 0.18],
          [0.971 + s * 0.059, t * 0.055, 1.62],
          0.041,
          blue,
        ),
      ),
    ),
    ...[0.36, 0.69, 1.02, 1.35].flatMap((z, i) => {
      const w = 0.187 - i * 0.037;
      return [
        ...line(
          [
            [0.95 - w, -w, z],
            [0.95 + w, -w, z],
            [0.95 + w, w, z],
            [0.95 - w, w, z],
            [0.95 - w, -w, z],
          ],
          0.028,
          silver,
        ),
        ...beam([0.95 - w, w, z], [0.95 + w, w * 0.77, z + 0.265], 0.028, brass),
      ];
    }),
    ...ellipsoid([0.43, 0, 1.559], [0.845, 0.298, 0.341], brass, 18),
    ...[-0.155, 0.022, 0.229, 0.439, 0.649, 0.86, 1.029].flatMap((x) => {
      const f = Math.sqrt(1 - ((x - 0.43) / 0.845) ** 2);
      return line(
        Array.from({ length: 13 }, (_, i) => {
          const a = (i * Math.PI) / 6;
          return [x, Math.cos(a) * f * 0.299, 1.559 + Math.sin(a) * f * 0.351];
        }),
        0.017,
        silver,
      );
    }),
    ...box([0.266, -0.11, 1.1], [0.734, 0.11, 1.283], blue),
    ...[0.34, 0.48, 0.62].flatMap((x) =>
      box([x - 0.04, 0.111, 1.173], [x + 0.04, 0.125, 1.242], glass),
    ),
    ...polygon(
      [
        [-0.32, 0, 1.59],
        [-0.438, 0, 1.891],
        [-0.191, 0, 1.862],
        [0.003, 0, 1.59],
      ],
      blue,
    ),
  ];
}

function hangarWall(): Mesh {
  return [
    ...edge(-0.479, 0.479, 0, 0.105, stone),
    ...edge(-0.48, 0.48, 0.096, 0.924, blue),
    ...Array.from({ length: 15 }, (_, i) => {
      const y = -0.449 + i * 0.064;
      return box([0.457, y - 0.014, 0.12], [0.484, y + 0.014, 0.879], i % 4 ? blue : silver);
    }).flat(),
    ...edge(-0.48, 0.48, 0.862, 0.945, dark),
    ...[-0.402, -0.2, 0, 0.2, 0.402].flatMap((y) =>
      ellipsoid([0.474, y, 0.902], [0.016, 0.018, 0.026], brass, 7),
    ),
  ];
}

function deck(): Mesh {
  return [
    ...steppingBase(0.5, 0, 0.943, 0.433, stone, silver),
    ...[0.049, 0.471, 0.899].flatMap((x) =>
      [-0.255, 0.255].flatMap((y) => beam([x, y, 0.175], [x + 0.05, y, 0.71], 0.066, blue)),
    ),
    ...box([-0.08, -0.378, 0.655], [1.372, 0.378, 0.764], silver),
    ...Array.from({ length: 7 }, (_, i) =>
      box(
        [-0.417 + i * 0.089, -0.25, i * 0.093],
        [-0.279 + i * 0.089, 0.25, i * 0.093 + 0.06],
        i % 2 ? silver : stone,
      ),
    ).flat(),
    ...[-0.361, 0.361].flatMap((y) => [
      ...beam([-0.047, y, 1.056], [1.365, y, 1.056], 0.04, blue),
      ...[0, 0.327, 0.68, 0.989, 1.34].flatMap((x) =>
        beam([x, y, 0.743], [x, y, 1.056], 0.038, cream),
      ),
    ]),
    ...beam([1.347, -0.361, 1.051], [1.347, 0.361, 1.051], 0.04, blue),
  ];
}

function tailfin(): Mesh {
  return [
    ...steppingBase(0, 0, 0.385, 0.318, stone, silver),
    ...box([-0.352, -0.087, 0.15], [0.403, 0.087, 0.3], blue),
    ...polygon(
      [
        [-0.357, 0, 0.257],
        [0.088, 0, 1.24],
        [0.404, 0, 1.24],
        [0.317, 0, 0.25],
      ],
      red,
    ),
    ...box([-0.293, -0.09, 0.441], [0.341, 0.09, 0.696], blue),
    ...box([-0.267, -0.092, 0.467], [0.315, 0.092, 0.668], silver),
    ...line(
      [
        [0.066, 0.011, 1.19],
        [0.161, 0.011, 0.923],
        [0.33, 0.011, 0.875],
      ],
      0.042,
      brass,
    ),
  ];
}

export const AVIATION_MODELS: Readonly<Record<string, () => Mesh>> = {
  'starling-aerodrome-small': windsock,
  'starling-aerodrome-large': glider,
  'starling-aerodrome-wall': guardrail,
  'starling-aerodrome-roof': hangarRoof,
  'starling-aerodrome-biplane': biplane,
  'starling-aerodrome-tower': tower,
  'starling-aerodrome-airship': airship,
  'starling-aerodrome-propeller': () => [
    ...steppingBase(0, 0, 0.416, 0.43, stone, silver),
    ...box([-0.083, -0.088, 0.16], [0.143, 0.088, 0.727], blue),
    ...propeller(-0.1, 0, 0.763, 0.424),
  ],
  'starling-aerodrome-hangar-wall': hangarWall,
  'starling-aerodrome-beacon': () => [
    ...turn(
      0,
      0,
      [
        [0, 0.353, stone],
        [0.1, 0.302, red],
        [0.162, 0.249, cream],
        [0.217, 0.216, red],
      ],
      12,
    ),
    ...lantern(0, 0, 0.207, 0.185, dark, glow('yellow')),
  ],
  'starling-aerodrome-deck': deck,
  'starling-aerodrome-tailfin': tailfin,
};
