import { beam, box, cylinder, loft, polygon, quad, rotateZ } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { edge, ellipsoid, glow, line, paint, turn } from './landmark-mesh';

const bone = { ...paint('animal-ivory', 1), finish: 'masonry' } as const;
const oldBone = { ...paint('animal-gold'), finish: 'masonry' } as const;
const shale = { ...paint('animal-slate', -1), finish: 'masonry' } as const;
const gravel = { ...paint('paving'), finish: 'masonry' } as const;
const amber = { ...paint('orange', 1), finish: 'masonry' } as const;
const honey = paint('yellow', 1);
const wood = paint('wood');
const basalt = paint('animal-slate', -2);
const clay = paint('brick');
const leaf = paint('green');
const fern = paint('grass', 1);
const lava = glow('orange');

function bones(points: readonly Vec3[], width: number): Mesh {
  return [
    ...line(points, width, bone),
    ...points
      .slice(1, -1)
      .flatMap((p) => ellipsoid(p, [width * 0.75, width * 0.69, width * 0.69], oldBone, 8)),
  ];
}

function fossilBase(): Mesh {
  return [
    ...box([-0.452, -0.433, 0], [2.44, 1.43, 0.06], shale),
    ...box([-0.42, -0.4, 0.061], [2.409, 1.398, 0.13], gravel),
    ...[
      [-0.28, 0.05],
      [2.27, 1.23],
      [0.09, 1.22],
    ].flatMap(([x, y]) => ellipsoid([x!, y!, 0.16], [0.128, 0.105, 0.076], oldBone, 7)),
  ];
}

function tyrant(): Mesh {
  const spine: readonly Vec3[] = [
    [-0.37, 0.31, 0.62],
    [0.13, 0.42, 1.14],
    [0.55, 0.48, 1.53],
    [0.93, 0.53, 1.64],
    [1.37, 0.54, 1.75],
    [1.63, 0.55, 2.27],
    [1.88, 0.57, 2.51],
  ];
  return [
    ...fossilBase(),
    ...bones(spine, 0.113),
    ...beam([1.08, 0.55, 0.132], [1.08, 0.55, 1.63], 0.04, shale),
    ...ellipsoid([0.88, 0.53, 1.602], [0.29, 0.213, 0.16], oldBone),
    ...[-1, 1].flatMap((side) => {
      const y = 0.54 + side * 0.27;
      return [
        ...bones(
          [
            [0.88, y, 1.6],
            [1.08, y, 1.064],
            [0.79, y + side * 0.076, 0.59],
            [1.08, y, 0.234],
          ],
          0.108,
        ),
        ...[-0.08, 0, 0.082].flatMap((dy) =>
          bones(
            [
              [1.05, y, 0.239],
              [1.37, y + dy, 0.17],
            ],
            0.051,
          ),
        ),
        ...Array.from({ length: 6 }, (_, i) => {
          const x = 0.85 + i * 0.114;
          return bones(
            [
              [x, 0.54, 1.65 + i * 0.024],
              [x + 0.065, 0.54 + side * 0.31, 1.54 + i * 0.017],
              [x + 0.026, 0.54 + side * 0.365, 1.28 + i * 0.021],
              [x - 0.055, 0.54 + side * 0.21, 1.135 + i * 0.031],
            ],
            0.048,
          );
        }).flat(),
        ...bones(
          [
            [1.45, 0.54 + side * 0.15, 1.71],
            [1.49, 0.54 + side * 0.3, 1.42],
            [1.74, 0.54 + side * 0.37, 1.495],
          ],
          0.056,
        ),
        ...bones(
          [
            [1.72, 0.54 + side * 0.37, 1.48],
            [1.83, 0.54 + side * 0.36, 1.44],
          ],
          0.028,
        ),
        ...ellipsoid([1.948, 0.57 + side * 0.198, 2.493], [0.11, 0.031, 0.1], shale),
        ...bones(
          [
            [1.99, 0.57 + side * 0.17, 2.31],
            [2.13, 0.57 + side * 0.164, 2.147],
            [2.389, 0.57 + side * 0.137, 2.182],
          ],
          0.085,
        ),
        ...Array.from({ length: 5 }, (_, i) => {
          const x = 2.02 + i * 0.083;
          return polygon(
            [
              [x, 0.57 + side * 0.147, 2.409],
              [x + 0.058, 0.57 + side * 0.147, 2.397],
              [x + 0.031, 0.57 + side * 0.163, 2.321 - (i % 2) * 0.019],
            ],
            bone,
          );
        }).flat(),
      ];
    }),
    ...ellipsoid([1.92, 0.57, 2.49], [0.254, 0.218, 0.267], bone),
    ...ellipsoid([2.237, 0.57, 2.491], [0.225, 0.19, 0.122], oldBone),
    ...ellipsoid([2.343, 0.57, 2.444], [0.148, 0.15, 0.091], bone),
  ];
}

function fronds(x: number, y: number, z: number, size: number): Mesh {
  return Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI) / 4;
    const at = (along: number, across: number, height: number): Vec3 => [
      x + size * (along * Math.cos(a) - across * Math.sin(a)),
      y + size * (along * Math.sin(a) + across * Math.cos(a)),
      z + height * size,
    ];
    return [
      ...line(
        [at(0, 0, 0), at(0.47, 0, 0.25), at(0.9, 0, 0.03), at(1, 0, -0.1)],
        size * 0.048,
        fern,
      ),
      ...Array.from({ length: 6 }, (_, j) => {
        const t = 0.13 + j * 0.128;
        const length = Math.sin(t * Math.PI) * 0.265;
        const height = Math.sin(t * Math.PI * 1.25) * 0.22;
        return [-1, 1].flatMap((side) =>
          quad(
            [
              at(t - 0.071, 0, height - 0.019),
              at(t + 0.065, side * length * 0.73, height + 0.05),
              at(t + 0.213, side * length, height - 0.103),
              at(t + 0.078, 0, height),
            ],
            (i + j) % 3 ? leaf : fern,
          ),
        );
      }).flat(),
    ];
  }).flat();
}

function cycad(x: number, y: number, height: number, width: number): Mesh {
  return [
    ...turn(
      x,
      y,
      [
        [0, width * 0.29, gravel],
        [height * 0.48, width * 0.195, wood],
        [height, width * 0.22, oldBone],
      ],
      9,
    ),
    ...[0.24, 0.43, 0.62, 0.81].flatMap((t) =>
      cylinder(x, y, height * t, height * t + width * 0.085, width * 0.25, width * 0.23, 7, wood),
    ),
    ...fronds(x, y, height, width),
  ];
}

function longneck(): Mesh {
  const moss = paint('green', 1);
  return [
    ...fossilBase(),
    ...ellipsoid([0.878, 0.55, 1.132], [0.651, 0.441, 0.501], leaf),
    ...ellipsoid([0.919, 0.577, 0.967], [0.504, 0.396, 0.311], fern),
    ...ellipsoid([1.326, 0.58, 1.249], [0.397, 0.342, 0.413], moss),
    ...[-1, 1].flatMap((side) =>
      [0.424, 1.225].flatMap((x) => {
        const y = 0.57 + side * 0.262;
        return [
          ...ellipsoid([x, y, 0.65], [0.148, 0.142, 0.458], leaf),
          ...cylinder(x + 0.025, y, 0.136, 0.48, 0.143, 0.127, 9, moss),
          ...ellipsoid([x + 0.071, y, 0.19], [0.183, 0.139, 0.061], fern),
        ];
      }),
    ),
    ...ellipsoid([0.346, 0.55, 1.083], [0.403, 0.198, 0.204], moss),
    ...ellipsoid([0.022, 0.533, 0.916], [0.348, 0.115, 0.117], leaf),
    ...beam([-0.191, 0.534, 0.875], [-0.387, 0.639, 0.816], 0.079, moss),
    ...ellipsoid([1.493, 0.586, 1.566], [0.191, 0.208, 0.47], moss),
    ...ellipsoid([1.577, 0.586, 1.927], [0.141, 0.145, 0.479], leaf),
    ...ellipsoid([1.698, 0.586, 2.306], [0.128, 0.115, 0.373], moss),
    ...ellipsoid([1.862, 0.586, 2.566], [0.216, 0.122, 0.166], moss),
    ...ellipsoid([2.023, 0.586, 2.525], [0.174, 0.101, 0.082], fern),
    ...[-1, 1].flatMap((side) => [
      ...ellipsoid([1.929, 0.586 + side * 0.102, 2.589], [0.036, 0.024, 0.032], honey),
      ...ellipsoid([1.943, 0.586 + side * 0.122, 2.59], [0.014, 0.01, 0.019], basalt, 7),
      ...beam(
        [1.968, 0.586 + side * 0.091, 2.506],
        [2.135, 0.586 + side * 0.075, 2.503],
        0.016,
        leaf,
      ),
    ]),
    ...cycad(1.99, 1.095, 0.5, 0.276),
    ...cycad(0.01, 0.994, 0.332, 0.263),
  ];
}

function volcano(): Mesh {
  const profile = [
    [0, 0.926],
    [0.146, 0.899],
    [0.445, 0.689],
    [0.734, 0.503],
    [1.006, 0.405],
    [1.239, 0.27],
    [1.13, 0.178],
  ] as const;
  const point = (i: number, [z, radius]: readonly [number, number]): Vec3 => {
    const angle = (i * Math.PI) / 8;
    const r = radius * (1 + Math.sin((i % 16) * 4.13) * 0.065);
    return [
      0.5 + r * Math.cos(angle),
      0.5 + r * Math.sin(angle),
      z + z * 0.082 * Math.cos((i % 16) * 3.25),
    ];
  };
  return [
    ...Array.from({ length: 16 }, (_, i) =>
      loft(
        profile.map((p) => point(i, p)),
        profile.map((p) => point(i + 1, p)),
        i % 3 ? basalt : clay,
      ),
    ).flat(),
    ...cylinder(0.5, 0.5, 1.091, 1.142, 0.206, 0.205, 12, lava),
    ...line(
      [
        [0.61, 0.745, 1.216],
        [0.658, 0.9, 1.016],
        [0.53, 1.042, 0.76],
        [0.606, 1.186, 0.485],
        [0.76, 1.302, 0.208],
        [0.685, 1.421, 0.058],
      ],
      0.075,
      lava,
    ),
    ...line(
      [
        [0.73, 0.62, 1.224],
        [0.869, 0.702, 1.017],
        [0.94, 0.768, 0.782],
        [1.079, 0.886, 0.448],
      ],
      0.05,
      glow('red'),
    ),
    ...[
      [0.47, 0.49, 1.33, 0.14],
      [0.435, 0.49, 1.55, 0.19],
      [0.48, 0.45, 1.77, 0.225],
      [0.651, 0.4, 1.98, 0.259],
      [0.836, 0.315, 2.14, 0.206],
    ].flatMap(([x, y, z, r], i) =>
      ellipsoid([x!, y!, z!], [r!, r! * 0.75, r! * 0.87], paint('asphalt', (i % 3) - 1), 10),
    ),
  ];
}

function nest(): Mesh {
  return [
    ...cylinder(0, 0.019, 0, 0.126, 0.423, 0.438, 15, wood),
    ...Array.from({ length: 23 }, (_, i) => {
      const a = (i / 23) * Math.PI * 2;
      const at = (theta: number, radius: number, z: number): Vec3 => [
        Math.cos(theta) * radius,
        0.012 + Math.sin(theta) * radius,
        z,
      ];
      return beam(
        at(a, 0.425, 0.039 + (i % 3) * 0.034),
        at(a + 0.68, 0.399, 0.16 + (i % 2) * 0.024),
        0.041,
        i % 2 ? wood : oldBone,
      );
    }).flat(),
    ...[
      [-0.16, -0.111, 0.17],
      [0.15, -0.115, 0.168],
      [0.01, 0.188, 0.147],
    ].flatMap(([x, y, r], i) => [
      ...ellipsoid([x!, y!, 0.302], [r!, r! * 0.91, r! * 1.54], i === 2 ? oldBone : bone),
      ...[0.6, 1.7, 2.9, 4.3, 5.7].flatMap((a, j) => {
        const t = 0.78 + (j % 3) * 0.082;
        return ellipsoid(
          [x! + Math.cos(a) * r! * t, y! + Math.sin(a) * r! * t * 0.92, 0.365 + (j % 3) * 0.062],
          [0.028, 0.026, 0.026],
          clay,
          7,
        );
      }),
    ]),
  ];
}

function ribArch(): Mesh {
  return [
    ...[-0.212, 1.196].flatMap((x) =>
      box([x - 0.237, -0.447, 0], [x + 0.237, 0.443, 0.12], gravel),
    ),
    ...[-0.27, -0.08, 0.142, 0.33].flatMap((y, i) => {
      const rise = 1.6 - i * 0.065;
      return [
        ...[-1, 1].flatMap((s) =>
          bones(
            [
              [0.5 + s * 0.68, y, 0.105],
              [0.5 + s * 0.735, y, 0.54],
              [0.5 + s * 0.56, y - 0.022, rise - 0.44],
              [0.5 + s * 0.338, y - 0.055, rise - 0.148],
              [0.5, y - 0.087, rise],
            ],
            0.081,
          ),
        ),
        ...ellipsoid([0.5, y - 0.087, rise], [0.114, 0.139, 0.108], oldBone),
      ];
    }),
  ];
}

function basaltPillar(): Mesh {
  return [
    ...ellipsoid([0, 0, 0.129], [0.439, 0.418, 0.15], clay, 8),
    ...[
      [-0.17, 0, 1.55],
      [0.119, -0.167, 1.24],
      [0.108, 0.149, 0.94],
      [0.246, 0.079, 0.6],
    ].flatMap(([x, y, z], i) =>
      turn(
        x!,
        y!,
        [
          [0.095, 0.172, shale],
          [z! * 0.57, 0.158, basalt],
          [z!, 0.126, i % 2 ? shale : basalt],
        ],
        6,
      ),
    ),
    ...line(
      [
        [-0.014, -0.02, 0.12],
        [-0.014, -0.03, 0.874],
        [-0.014, -0.067, 1.151],
      ],
      0.022,
      glow('red'),
    ),
  ];
}

function hutWall(): Mesh {
  return [
    ...edge(-0.49, 0.49, 0, 0.121, wood),
    ...Array.from({ length: 3 }, (_, row) =>
      Array.from({ length: 5 }, (_, i) => {
        const y = -0.383 + i * 0.189 + (row % 2) * 0.02;
        return ellipsoid(
          [0.402, y, 0.129 + row * 0.167],
          [0.074, 0.105, 0.107],
          (row + i) % 3 ? gravel : shale,
          7,
        );
      }).flat(),
    ).flat(),
    ...edge(-0.49, 0.49, 0.55, 0.639, oldBone),
    ...[-0.405, 0.402].flatMap((y) => [
      ...cylinder(0.408, y, 0, 0.751, 0.08, 0.059, 7, wood),
      ...cylinder(0.408, y, 0.584, 0.627, 0.08, 0.077, 7, oldBone),
    ]),
  ];
}

function thatchRoof(): Mesh {
  return [
    ...[-1, 1].flatMap((side) =>
      Array.from({ length: 4 }, (_, i) => {
        const t = i / 4;
        const x = side * (0.481 - t * 0.448);
        const next = side * (0.346 - t * 0.42);
        const z = 0.134 + t * 0.5;
        return [
          ...quad(
            [
              [x, -0.485, z],
              [x, 0.486, z],
              [next, 0.487, z + 0.184],
              [next, -0.485, z + 0.184],
            ],
            i % 2 ? oldBone : paint('animal-gold', 1),
          ),
          ...Array.from({ length: 13 }, (_, j) => {
            const y = -0.455 + 0.075 * j;
            return beam(
              [x, y, z + (j % 3) * 0.014],
              [next, y - 0.013, z + 0.17],
              0.026,
              j % 3 ? oldBone : honey,
            );
          }).flat(),
        ];
      }).flat(),
    ),
    ...beam([0, -0.48, 0.666], [0, 0.48, 0.666], 0.087, oldBone),
  ];
}

function gem(x: number, y: number, height: number, radius: number, angle: number): Mesh {
  return rotateZ(
    turn(
      x,
      y,
      [
        [0.03, radius * 0.79, amber],
        [height * 0.39, radius, amber],
        [height * 0.81, radius * 0.89, honey],
        [height, radius * 0.22, amber],
      ],
      5,
    ),
    angle,
    x,
    y,
  );
}

function monolith(): Mesh {
  return [
    ...ellipsoid([0, 0, 0.152], [0.428, 0.38, 0.192], shale, 7),
    ...gem(-0.033, -0.042, 1.55, 0.268, 0.24),
    ...gem(0.229, 0.148, 0.65, 0.138, -0.2),
    ...ellipsoid([-0.014, 0.209, 0.867], [0.039, 0.015, 0.122], wood, 8),
    ...[-1, 1].flatMap((s) =>
      [0.79, 0.86, 0.93].flatMap((z, i) =>
        beam([-0.011, 0.221, z], [-0.011 + s * 0.09, 0.212, z + (i - 1) * 0.065], 0.019, wood),
      ),
    ),
  ];
}

function outcrop(): Mesh {
  return [
    ...ellipsoid([0, 0, 0.119], [0.437, 0.398, 0.16], shale, 7),
    ...gem(-0.145, -0.103, 0.77, 0.206, -0.24),
    ...gem(0.217, -0.034, 0.571, 0.159, 0.18),
    ...gem(0.018, 0.201, 0.463, 0.136, -0.31),
  ];
}

function quarry(): Mesh {
  return [
    ...box([-0.437, -0.431, 0], [1.427, 0.441, 0.12], shale),
    ...Array.from({ length: 7 }, (_, i) => {
      const z = 0.071 + i * 0.212;
      const x = i * 0.052;
      return [
        ...box(
          [-0.447 + x, -0.429 + i * 0.003, z],
          [1.42 - x, 0.36 - i * 0.078, z + 0.2],
          i % 2 ? shale : gravel,
        ),
        ...beam(
          [-0.407 + x, 0.366 - i * 0.078, z + 0.182],
          [1.39 - x, 0.358 - i * 0.078, z + 0.19],
          0.035,
          i === 2 || i === 4 ? honey : clay,
        ),
      ];
    }).flat(),
    ...gem(0.918, 0.268, 0.532, 0.145, 0.24),
    ...gem(1.19, 0.198, 0.405, 0.139, -0.1),
  ];
}

function slateRoof(): Mesh {
  const terracotta = { ...clay, finish: 'masonry' } as const;
  const darkSlate = { ...shale, finish: 'masonry' } as const;
  return [
    // Solid eaves fascia & ridge coping timbers so the pitched tile roof sits cleanly on quarry walls
    ...beam([-0.485, -0.49, 0.068], [-0.485, 0.49, 0.068], 0.042, wood),
    ...beam([0.485, -0.49, 0.675], [0.485, 0.49, 0.675], 0.044, wood),
    ...beam([-0.485, -0.485, 0.078], [0.485, -0.485, 0.672], 0.036, wood),
    ...beam([-0.485, 0.485, 0.078], [0.485, 0.485, 0.672], 0.036, wood),
    ...Array.from({ length: 7 }, (_, row) =>
      Array.from({ length: 6 }, (_, i) => {
        const y = -0.48 + i * 0.16;
        const x = -0.475 + row * 0.139;
        const z = 0.09 + row * 0.084;
        const pick = (row * 5 + i * 3) % 5;
        const mat: Material = pick === 0 ? amber : pick === 2 ? oldBone : terracotta;
        return [
          ...quad(
            [
              [x, y, z],
              [x + 0.14, y, z + 0.098],
              [x + 0.14, y + 0.158, z + 0.098],
              [x, y + 0.158, z],
            ],
            mat,
          ),
          // Crisp overlapping shingle course shadow lip underneath each course
          ...beam([x, y, z - 0.015], [x, y + 0.158, z - 0.015], 0.028, darkSlate),
        ];
      }).flat(),
    ).flat(),
  ];
}

export const PREHISTORIC_MODELS = {
  'amber-quarry-small': outcrop,
  'amber-quarry-large': quarry,
  'amber-quarry-wall': () => [
    // Recessed dark mortar core so dressed dry-stacked stone blocks project cleanly on both faces!
    ...box([0.394, -0.491, 0], [0.456, 0.491, 0.65], shale),
    ...Array.from({ length: 4 }, (_, row) =>
      Array.from({ length: 4 }, (_, i) => {
        const y0 = -0.489 + i * 0.246 + (row % 2) * 0.03;
        const y1 = Math.min(0.491, y0 + 0.219);
        const proud = ((row * 3 + i) % 3) * 0.004;
        return box(
          [0.378 - proud, y0, row * 0.163],
          [0.472 + proud, y1, row * 0.163 + 0.146],
          (row + i) % 3 ? gravel : oldBone,
        );
      }).flat(),
    ).flat(),
    // Projecting beveled amber-sandstone coping cap along the top of the wall
    ...box([0.372, -0.49, 0.639], [0.478, 0.49, 0.727], amber),
  ],
  'amber-quarry-roof': slateRoof,
  'amber-quarry-rex': tyrant,
  'amber-quarry-sauropod': longneck,
  'amber-quarry-volcano': volcano,
  'amber-quarry-nest': nest,
  'amber-quarry-rib-arch': ribArch,
  'amber-quarry-cycads': () => [
    ...cycad(-0.1, -0.08, 1.05, 0.375),
    ...cycad(0.213, 0.149, 0.63, 0.243),
    ...cycad(-0.181, 0.217, 0.385, 0.247),
  ],
  'amber-quarry-basalt': basaltPillar,
  'amber-quarry-hut-wall': hutWall,
  'amber-quarry-thatch': thatchRoof,
  'amber-quarry-monolith': monolith,
};
