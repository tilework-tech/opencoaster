import { beam, box, cylinder, quad, rotateY, translateMesh } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';

export interface ThemeMaterials {
  primary: Material;
  accent: Material;
  frame: Material;
}

type Prop = (colors: ThemeMaterials) => Mesh;

export const smallProps: Readonly<Record<string, Prop>> = {
  'fern-observatory': ({ primary, accent, frame }) => [
    ...cylinder(0, 0, 0, 0.36, 0.21, 0.3, 8, frame),
    ...cylinder(0, 0, 0.32, 0.42, 0.32, 0.31, 8, accent),
    ...[-0.2, -0.09, 0.06, 0.2].flatMap((x, i) => [
      ...beam([0, 0, 0.37], [x, 0.08 * (i - 1.5), 0.76 + (i % 2) * 0.15], 0.055, primary),
      ...cylinder(
        x,
        0.08 * (i - 1.5),
        0.75 + (i % 2) * 0.15,
        0.87 + (i % 2) * 0.15,
        0.1,
        0.04,
        6,
        primary,
      ),
    ]),
  ],
  'sundial-court': ({ primary, accent, frame }) => [
    ...cylinder(0, 0, 0, 0.15, 0.31, 0.27, 8, frame),
    ...cylinder(0, 0, 0.15, 0.45, 0.16, 0.13, 8, primary),
    ...[-0.16, 0.16].flatMap((y) => box([-0.08, y - 0.019, 0.44], [-0.035, y + 0.019, 0.9], frame)),
    ...cylinder(0, 0, 0.45, 0.67, 0.23, 0.06, 8, accent),
    ...cylinder(0, 0, 0.67, 0.91, 0.06, 0.23, 8, accent),
    ...cylinder(0, 0, 0.89, 0.99, 0.23, 0.22, 8, primary),
  ],
  'amber-quarry': ({ primary, accent, frame }) => [
    ...cylinder(0, 0, 0, 0.24, 0.38, 0.29, 7, frame),
    ...cylinder(-0.13, 0.08, 0.19, 0.76, 0.15, 0.15, 5, primary),
    ...cylinder(-0.13, 0.08, 0.76, 1, 0.15, 0, 5, accent),
    ...cylinder(0.13, -0.12, 0.18, 0.63, 0.16, 0.025, 6, accent),
    ...cylinder(0.16, 0.13, 0.15, 0.53, 0.17, 0, 4, primary),
  ],
  'glasshouse-row': ({ primary, accent, frame }) => [
    ...cylinder(0, 0, 0, 0.12, 0.37, 0.34, 10, frame),
    ...cylinder(0, 0, 0.12, 0.55, 0.31, 0.31, 10, primary),
    ...cylinder(0, 0, 0.55, 0.88, 0.31, 0.11, 10, primary),
    ...cylinder(0, 0, 0.85, 0.95, 0.07, 0.08, 8, accent),
    ...beam([-0.26, 0.04, 0.53], [-0.07, 0.02, 0.86], 0.025, accent),
  ],
  'saltwind-harbor': ({ primary, accent, frame }) => [
    ...cylinder(0, 0, 0, 0.22, 0.29, 0.37, 8, frame),
    ...cylinder(0, 0, 0.22, 0.47, 0.37, 0.31, 8, primary),
    ...cylinder(0, 0, 0.47, 0.58, 0.31, 0.28, 8, accent),
    ...cylinder(0, 0, 0.58, 0.88, 0.28, 0.08, 8, primary),
    ...box([-0.055, -0.05, 0.85], [0.055, 0.05, 1], frame),
  ],
  cinderworks: ({ primary, accent, frame }) => [
    ...cylinder(0, 0, 0, 0.15, 0.26, 0.26, 8, frame),
    ...cylinder(0, 0, 0.13, 0.64, 0.24, 0.36, 9, frame),
    ...cylinder(0, 0, 0.63, 0.76, 0.36, 0.36, 9, primary),
    ...cylinder(0, 0, 0.76, 0.77, 0.27, 0.27, 9, accent),
    ...beam([-0.33, 0, 0.61], [-0.39, 0, 0.89], 0.07, frame),
    ...beam([0.33, 0, 0.61], [0.39, 0, 0.89], 0.07, frame),
  ],
  'starling-aerodrome': ({ primary, accent, frame }) => [
    ...cylinder(-0.18, 0, 0, 0.12, 0.19, 0.15, 7, frame),
    ...box([-0.212, -0.035, 0.1], [-0.148, 0.035, 1], frame),
    ...beam([-0.18, 0, 0.96], [0.38, 0.08, 0.72], 0.14, primary),
    ...beam([-0.12, 0.01, 0.934], [0.02, 0.03, 0.875], 0.151, accent),
    ...beam([0.16, 0.05, 0.81], [0.28, 0.065, 0.76], 0.151, accent),
  ],
  'moss-lanterns': ({ primary, accent, frame }) => [
    ...box([-0.22, -0.22, 0], [0.22, 0.22, 0.14], frame),
    ...cylinder(0, 0, 0.14, 0.33, 0.1, 0.15, 8, primary),
    ...box([-0.19, -0.19, 0.33], [0.19, 0.19, 0.42], frame),
    ...box([-0.14, -0.14, 0.42], [0.14, 0.14, 0.75], accent),
    ...cylinder(0, 0, 0.75, 0.96, 0.29, 0.015, 4, primary, { phase: Math.PI / 4 }),
  ],
  'copper-garden': ({ primary, accent, frame }) => [
    ...cylinder(0, 0, 0, 0.12, 0.2, 0.16, 6, primary),
    ...beam([0, 0, 0.1], [0, 0, 0.63], 0.08, frame),
    ...[
      [0, 0.37],
      [0.35, 0.11],
      [0, -0.37],
      [-0.35, -0.11],
    ].flatMap(([y, z]): Mesh =>
      quad(
        [
          [0, 0, 0.62],
          [0.03, y * 0.66 - 0.08, 0.62 + z],
          [0.1, y, 0.62 + z],
          [0.08, y + 0.07, 0.64 + z * 0.4],
        ],
        primary,
      ),
    ),
    ...box([-0.08, -0.086, 0.54], [0.12, 0.086, 0.7], accent),
  ],
  'winter-weir': ({ primary, accent, frame }) => [
    ...box([-0.27, -0.21, 0], [0.26, 0.21, 0.13], frame),
    ...box([-0.068, -0.25, 0.15], [0.068, -0.17, 0.93], frame),
    ...box([-0.11, -0.15, 0.2], [0.11, 0.27, 0.9], accent),
    ...[0.33, 0.48, 0.64, 0.8].flatMap((z, i) =>
      box([0.112, -0.04, z], [0.128, 0.22 - (i % 2) * 0.1, z + 0.043], primary),
    ),
    ...box([-0.151, -0.24, 0.9], [0.154, 0.31, 1], accent),
  ],
  'juniper-ridge': ({ primary, accent, frame }) => [
    ...cylinder(0, 0, 0, 0.45, 0.22, 0.16, 7, frame),
    ...cylinder(0.045, 0, 0.45, 0.72, 0.22, 0.17, 7, primary),
    ...cylinder(0.16, 0, 0.69, 0.96, 0.13, 0.1, 8, primary),
    ...beam([-0.03, 0, 0.55], [-0.37, 0, 0.75], 0.15, primary),
    ...box([0.23, -0.047, 0.78], [0.35, 0.047, 0.85], accent),
  ],
  'dune-archive': ({ primary, accent, frame }) => [
    ...box([-0.34, -0.28, 0], [0.34, 0.28, 0.13], frame),
    ...cylinder(0, 0, 0.13, 0.9, 0.39, 0.25, 4, primary, { phase: Math.PI / 4 }),
    ...box([0.19, -0.14, 0.33], [0.28, 0.14, 0.72], accent),
    ...box([0.244, -0.053, 0.39], [0.292, 0.053, 0.655], frame),
    ...box([-0.19, -0.19, 0.9], [0.19, 0.19, 0.98], accent),
  ],
  'orchard-fair': ({ primary, accent, frame }) => [
    ...box([-0.35, -0.28, 0], [0.35, 0.28, 0.24], frame),
    ...[-0.27, 0.22].flatMap((x) => box([x, -0.301, 0.01], [x + 0.07, 0.301, 0.26], accent)),
    ...[-0.22, 0, 0.22].flatMap((x, i) =>
      [-0.15, 0.13].flatMap((y, j) =>
        cylinder(x, y, 0.22, 0.54 + j * 0.025, 0.115, 0.054, 7, (i + j) % 2 ? accent : primary),
      ),
    ),
  ],
  'tideglass-reef': ({ primary, accent, frame }) => [
    ...cylinder(0, 0, 0, 0.16, 0.34, 0.27, 8, frame),
    ...[-0.2, -0.09, 0.08, 0.23].flatMap((x, i) => {
      const z = 0.63 + (i % 3) * 0.14;
      const y = i % 2 ? -0.13 : 0.12;
      return [
        ...beam([0, 0, 0.12], [x, y, z], 0.09, primary),
        ...cylinder(x, y, z - 0.04, z + 0.07, 0.105, 0.06, 7, accent),
      ];
    }),
  ],
  'moonseed-station': ({ primary, accent, frame }) => [
    ...cylinder(0, 0, 0, 0.22, 0.32, 0.25, 6, primary),
    ...cylinder(0, 0, 0.22, 0.7, 0.13, 0.18, 6, frame),
    ...cylinder(0, 0, 0.7, 1, 0.18, 0.055, 6, accent),
    ...[
      [0.31, 0],
      [-0.15, 0.26],
      [-0.15, -0.26],
    ].flatMap(([x, y]) => beam([x, y, 0.13], [0, 0, 0.72], 0.065, primary)),
  ],
};

export function wayfinder({ primary, accent, frame }: ThemeMaterials): Mesh {
  return [
    ...box([-0.1, -0.3, 0], [0.1, 0.3, 0.15], frame),
    ...[-0.24, 0.24].flatMap((y) =>
      box([-0.055, y - 0.035, 0.13], [0.055, y + 0.035, 0.74], frame),
    ),
    ...box([-0.062, -0.32, 0.49], [0.063, 0.32, 0.89], accent),
    ...box([-0.08, -0.27, 0.55], [0.08, 0.27, 0.83], primary),
  ];
}

export function fernspring({ primary, accent, frame }: ThemeMaterials, animationFrame = 0): Mesh {
  const mesh = [
    ...cylinder(0, 0, 0, 0.16, 0.42, 0.42, 12, frame),
    ...cylinder(0, 0, 0.16, 0.175, 0.37, 0.37, 12, accent),
    ...cylinder(0, 0, 0.15, 0.35, 0.092, 0.073, 8, primary),
  ];
  for (let jet = 0; jet < 4; jet++) {
    const theta = (jet * Math.PI) / 2 + Math.PI / 4;
    for (let bead = 0; bead < 8; bead++) {
      const t = (bead + ((animationFrame + jet * 2) % 8) / 8) / 8;
      const radius = 0.055 + t * 0.34;
      const z = 0.34 + 1.96 * t * (1 - t) - 0.15 * t;
      mesh.push(
        ...cylinder(
          radius * Math.cos(theta),
          radius * Math.sin(theta),
          z,
          z + 0.048,
          0.031,
          0.025,
          5,
          accent,
        ),
      );
    }
  }
  return mesh;
}

export function queueMonitor({ primary, accent, frame }: ThemeMaterials, animationFrame = 0): Mesh {
  const screen = rotateY(box([-0.072, -0.29, 0.45], [0.072, 0.29, 0.89], frame), -0.13, 0, 0.65);
  return [
    ...cylinder(0, 0, 0, 0.15, 0.18, 0.12, 6, primary),
    ...beam([0, 0, 0.14], [0, 0, 0.63], 0.1, primary),
    ...screen,
    ...translateMesh(
      rotateY(box([-0.002, -0.24, 0.51], [0.002, 0.24, 0.83], accent), -0.13, 0, 0.65),
      0.074,
      0,
      0,
    ),
    ...translateMesh(
      rotateY(
        box(
          [-0.002, -0.19, 0.555 + animationFrame * 0.054],
          [0.002, 0.19, 0.583 + animationFrame * 0.054],
          primary,
        ),
        -0.13,
        0,
        0.65,
      ),
      0.08,
      0,
      0,
    ),
  ];
}

export function linkedBeams(points: readonly Vec3[], width: number, material: Material): Mesh {
  return points.slice(1).flatMap((point, i) => beam(points[i]!, point, width, material));
}
