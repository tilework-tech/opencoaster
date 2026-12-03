import { beam, box, cylinder, quad, rotateY, translateMesh } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { linkedBeams } from './world-props';
import type { ThemeMaterials } from './world-props';

type Landmark = (colors: ThemeMaterials) => Mesh;

function foundation(depth: 1 | 2, color: Material): Mesh {
  return box([-0.43, -0.43, 0], [1.43, depth - 0.57, 0.12], color);
}

function post(x: number, y: number, h: number, frame: Material): Mesh {
  return box([x - 0.045, y - 0.045, 0.12], [x + 0.045, y + 0.045, h], frame);
}

function tent(
  width: number,
  eaves: number,
  ridge: number,
  cover: (index: number) => Material,
): Mesh {
  return Array.from({ length: 8 }, (_, i) => {
    const x0 = -0.43 + i * 0.2325;
    const x1 = x0 + 0.2325;
    return [
      ...quad(
        [
          [x0, 0, ridge],
          [x1, 0, ridge],
          [x1, width, eaves],
          [x0, width, eaves],
        ],
        cover(i),
      ),
      ...quad(
        [
          [x0, -width, eaves],
          [x1, -width, eaves],
          [x1, 0, ridge],
          [x0, 0, ridge],
        ],
        cover(i),
      ),
    ];
  }).flat();
}

function wallBetweenTowers(
  color: Material,
  accent: Material,
  shape: 'gantry' | 'weir' | 'archive',
): Mesh {
  const mesh: Mesh = [];
  const tall = shape === 'archive';
  for (const x of [-0.23, 1.23]) {
    if (tall) {
      mesh.push(...cylinder(x, 0, 0.09, 0.92, 0.275, 0.18, 4, color, { phase: Math.PI / 4 }));
    } else {
      mesh.push(...box([x - 0.13, -0.25, 0.12], [x + 0.13, 0.25, 0.92], color));
      mesh.push(...box([x - 0.18, -0.28, 0.89], [x + 0.18, 0.28, 0.98], accent));
    }
  }
  mesh.push(...box([-0.32, -0.19, 0.73], [1.32, 0.19, 0.84], color));
  switch (shape) {
    case 'gantry':
      for (const x of [0.04, 0.32, 0.61, 0.9]) {
        mesh.push(
          ...quad(
            [
              [x, -0.2, 0.76],
              [x + 0.19, -0.2, 0.76],
              [x + 0.12, -0.2, 0.42],
              [x + 0.05, -0.2, 0.51],
            ],
            accent,
          ),
        );
      }
      break;
    case 'weir':
      mesh.push(...box([-0.25, -0.12, 0.15], [1.25, 0.12, 0.64], accent));
      for (const x of [0.04, 0.32, 0.61, 0.9]) {
        mesh.push(...box([x, -0.154, 0.15], [x + 0.037, -0.12, 0.61], color));
      }
      break;
    case 'archive':
      mesh.push(...box([-0.29, -0.22, 0.78], [1.29, 0.22, 0.93], accent));
      mesh.push(...box([-0.33, -0.24, 0.92], [1.33, 0.24, 0.99], color));
      break;
  }
  return mesh;
}

export const landmarks: Readonly<Record<string, Landmark>> = {
  'fern-observatory': ({ primary, accent, frame }) => [
    ...foundation(1, primary),
    ...[-0.32, -0.16, 0, 0.16, 0.32, 0.48, 0.64, 0.8, 0.96, 1.12, 1.28].flatMap((x) => {
      const z = 0.1 + 0.23 * Math.sin(((x + 0.36) / 1.72) * Math.PI);
      return box([x, -0.18, z], [x + 0.13, 0.18, z + 0.055], accent);
    }),
    ...[-0.28, 0.27].flatMap((y) => [
      ...[-0.34, 0.09, 0.5, 0.91, 1.34].flatMap((x) => post(x, y, 0.71, frame)),
      ...linkedBeams(
        [
          [-0.36, y, 0.51],
          [0.18, y, 0.74],
          [0.82, y, 0.74],
          [1.36, y, 0.51],
        ],
        0.055,
        frame,
      ),
      ...[0.03, 0.4, 0.8, 1.18].flatMap((x) => cylinder(x, y, 0.12, 0.61, 0.13, 0.025, 6, primary)),
    ]),
  ],
  'sundial-court': ({ primary, accent, frame }) => [
    ...foundation(2, frame),
    ...cylinder(0.5, 0.5, 0.11, 0.23, 0.77, 0.74, 12, primary),
    ...Array.from({ length: 12 }, (_, i) => {
      const angle = (i * Math.PI) / 6;
      const x = 0.5 + 0.62 * Math.cos(angle);
      const y = 0.5 + 0.62 * Math.sin(angle);
      return cylinder(x, y, 0.23, 0.32, 0.054, 0.053, 5, accent);
    }).flat(),
    ...quad(
      [
        [0.24, 0.46, 0.21],
        [1.11, 0.46, 0.21],
        [0.33, 0.47, 0.95],
        [0.27, 0.47, 0.87],
      ],
      accent,
    ),
    ...beam([0.27, 0.47, 0.89], [1.11, 0.47, 0.24], 0.052, primary),
  ],
  'amber-quarry': ({ primary, accent, frame }) => [
    ...foundation(1, frame),
    ...[-0.02, 0.5, 0.99].flatMap((x, i) => [
      ...cylinder(x, 0.05, 0.1, 0.44 + i * 0.06, 0.36, 0.3, 7, frame),
      ...cylinder(x, 0.05, 0.42 + i * 0.06, 0.57 + i * 0.07, 0.3, 0.29, 7, primary),
      ...cylinder(x, 0.05, 0.55 + i * 0.07, 0.69 + i * 0.08, 0.29, 0.21, 7, frame),
      ...cylinder(x - 0.05, -0.17, 0.18, 0.77 + i * 0.08, 0.13, 0.044, 5, accent),
    ]),
  ],
  'glasshouse-row': ({ primary, accent, frame }) => [
    ...foundation(2, frame),
    ...[0, 0.5, 1].flatMap((x) => [
      ...post(x, -0.28, 0.62, frame),
      ...post(x, 1.28, 0.62, frame),
      ...linkedBeams(
        [
          [x, -0.28, 0.61],
          [x, 0.5, 1],
          [x, 1.28, 0.61],
        ],
        0.045,
        accent,
      ),
    ]),
    ...translateMesh(
      tent(0.78, 0.62, 0.97, (i) => (i % 3 === 0 ? accent : primary)),
      0,
      0.5,
      0,
    ),
    ...box([-0.34, -0.21, 0.19], [1.34, -0.14, 0.48], frame),
    ...box([-0.34, 1.14, 0.19], [1.34, 1.21, 0.48], frame),
  ],
  'saltwind-harbor': ({ primary, accent, frame }) => [
    ...foundation(1, frame),
    ...wallBetweenTowers(frame, primary, 'gantry'),
    ...[-0.23, 1.23].flatMap((x) => cylinder(x, 0, 0.93, 1.13, 0.11, 0.04, 8, accent)),
  ],
  cinderworks: ({ primary, accent, frame }) => [
    ...foundation(2, frame),
    ...cylinder(0.3, 0.45, 0.12, 0.62, 0.58, 0.56, 10, primary),
    ...cylinder(0.3, 0.45, 0.61, 0.84, 0.56, 0.34, 10, frame),
    ...cylinder(0.26, 0.61, 0.84, 1.11, 0.17, 0.17, 8, primary),
    ...cylinder(0.26, 0.61, 1.08, 1.16, 0.21, 0.2, 8, frame),
    ...box([0.94, 0.1, 0.11], [1.37, 0.82, 0.59], frame),
    ...box([0.62, 0.31, 0.62], [1.42, 0.6, 0.79], primary),
    ...box([0.05, -0.055, 0.2], [0.54, 0.027, 0.44], accent),
  ],
  'starling-aerodrome': ({ primary, accent, frame }) => [
    ...foundation(1, frame),
    ...box([-0.31, -0.065, 0.23], [1.27, 0.065, 0.44], accent),
    ...box([0.97, -0.12, 0.22], [1.32, 0.12, 0.56], primary),
    ...quad(
      [
        [-0.33, -0.31, 0.67],
        [1.35, -0.04, 0.61],
        [0.6, 0.41, 0.55],
        [-0.18, 0.32, 0.63],
      ],
      primary,
    ),
    ...beam([-0.29, -0.3, 0.67], [1.3, -0.05, 0.61], 0.037, accent),
    ...beam([0.12, -0.13, 0.12], [0.28, 0, 0.51], 0.069, frame),
    ...beam([0.86, 0.14, 0.12], [0.68, 0, 0.51], 0.069, frame),
  ],
  'moss-lanterns': ({ primary, accent, frame }) => [
    ...foundation(2, primary),
    ...[-0.27, 1.27].flatMap((x) =>
      [-0.27, 1.27].flatMap((y) => [
        ...post(x, y, 0.93, frame),
        ...box([x - 0.083, y - 0.083, 0.47], [x + 0.083, y + 0.083, 0.69], accent),
      ]),
    ),
    ...cylinder(0.5, 0.5, 0.79, 1.11, 1.3, 0.73, 4, frame, { phase: Math.PI / 4 }),
    ...cylinder(0.5, 0.5, 1.08, 1.42, 0.73, 0.02, 4, primary, { phase: Math.PI / 4 }),
    ...cylinder(0.5, 0.5, 1.4, 1.57, 0.09, 0.035, 8, accent),
  ],
  'copper-garden': ({ primary, accent, frame }) => [
    ...foundation(2, frame),
    ...cylinder(0.5, 0.5, 0.11, 0.2, 0.81, 0.77, 12, primary),
    ...cylinder(0.5, 0.5, 0.2, 0.34, 0.46, 0.32, 10, accent),
    ...post(0.5, 0.5, 1.14, frame),
    ...Array.from({ length: 8 }, (_, i) => {
      const a = (i * Math.PI) / 4;
      const b = a + 0.38;
      return quad(
        [
          [0.52, 0.5, 0.9],
          [0.53, 0.5 + 0.55 * Math.cos(a), 0.9 + 0.55 * Math.sin(a)],
          [0.63, 0.5 + 0.65 * Math.cos(b), 0.9 + 0.65 * Math.sin(b)],
          [0.64, 0.5 + 0.31 * Math.cos(b), 0.9 + 0.3 * Math.sin(b)],
        ],
        i % 2 ? primary : accent,
      );
    }).flat(),
    ...box([0.45, 0.4, 0.8], [0.62, 0.6, 1], frame),
  ],
  'winter-weir': ({ primary, accent, frame }) => [
    ...foundation(1, primary),
    ...wallBetweenTowers(frame, accent, 'weir'),
    ...box([-0.36, -0.4, 0.12], [1.36, -0.13, 0.17], accent),
    ...box([-0.26, 0.12, 0.17], [1.26, 0.35, 0.21], primary),
  ],
  'juniper-ridge': ({ primary, accent, frame }) => [
    ...foundation(2, primary),
    ...[0.28, 0.7].flatMap((x) => [0.22, 0.75].flatMap((y) => post(x, y, 1.05, frame))),
    ...box([0.12, 0.11, 0.63], [0.88, 0.91, 0.75], accent),
    ...box([0.11, 0.1, 0.96], [0.89, 0.9, 1.03], frame),
    ...cylinder(0.5, 0.5, 1.02, 1.45, 0.61, 0.04, 4, accent, { phase: Math.PI / 4 }),
    ...[
      [0, 1.13],
      [1.21, 1.1],
      [-0.08, -0.03],
      [1.08, 0.07],
    ].flatMap(([x, y]) => cylinder(x, y, 0.11, 0.64, 0.18, 0.02, 7, primary)),
  ],
  'dune-archive': ({ primary, accent, frame }) => [
    ...foundation(1, frame),
    ...wallBetweenTowers(primary, accent, 'archive'),
    ...box([-0.39, -0.34, 0.12], [-0.08, 0.34, 0.26], frame),
    ...box([1.08, -0.34, 0.12], [1.39, 0.34, 0.26], frame),
  ],
  'orchard-fair': ({ primary, accent, frame }) => [
    ...foundation(1, frame),
    ...[-0.38, 1.38].flatMap((x) => [-0.34, 0.34].flatMap((y) => post(x, y, 0.81, frame))),
    ...tent(0.42, 0.74, 1.18, (i) => (i % 2 ? primary : accent)),
    ...[0, 0.97].flatMap((x) => [
      ...box([x - 0.29, -0.22, 0.12], [x + 0.28, 0.25, 0.31], frame),
      ...box([x - 0.33, -0.26, 0.3], [x + 0.32, 0.3, 0.37], primary),
    ]),
  ],
  'tideglass-reef': ({ primary, accent, frame }) => [
    ...foundation(2, frame),
    ...cylinder(0.5, 0.5, 0.1, 0.17, 0.71, 0.71, 12, accent),
    ...[
      [-0.05, 0.15],
      [0.32, 1.15],
      [1, -0.14],
      [1.17, 0.76],
      [0.78, 1.18],
    ].flatMap(([x, y], i) => {
      const z = 0.55 + (i % 3) * 0.23;
      return [
        ...cylinder(x, y, 0.1, z, 0.21, 0.07, 8, primary),
        ...beam([x, y, z * 0.67], [x - 0.12, y + 0.11, z + 0.12], 0.08, frame),
        ...cylinder(x, y, z - 0.06, z + 0.03, 0.12, 0.075, 8, accent),
      ];
    }),
  ],
  'moonseed-station': ({ primary, accent, frame }) => [
    ...foundation(2, frame),
    ...cylinder(0.5, 0.5, 0.13, 0.53, 0.77, 0.75, 6, primary),
    ...cylinder(0.5, 0.5, 0.52, 0.76, 0.67, 0.43, 6, frame),
    ...cylinder(0.5, 0.5, 0.75, 0.92, 0.18, 0.13, 6, primary),
    ...rotateY(cylinder(0.5, 0.5, 0.89, 1.03, 0.29, 0.59, 9, accent), -0.62, 0.5, 0.93),
    ...(
      [
        [1.08, 0.46, 0.24],
        [0.25, 1.04, 0.24],
        [0, 0.38, 0.24],
      ] satisfies Vec3[]
    ).flatMap((p) => cylinder(p[0], p[1], p[2] - 0.06, p[2] + 0.09, 0.12, 0.11, 6, accent)),
  ],
};
