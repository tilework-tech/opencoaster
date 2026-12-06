import { beam, box, cylinder, polygon, quad } from '../../mesh';
import type { Mesh, Vec3 } from '../../mesh';
import { edge, ellipsoid, glow, line, paint, square, turn } from './landmark-mesh';

const sand = paint('animal-gold', 1);
const limestone = paint('animal-ivory');
const shadow = paint('timber', -1);
const gold = paint('yellow', 1);
const lapis = paint('blue', 1);
const turquoise = paint('foam', 1);
const basalt = paint('animal-slate', -1);
const water = paint('blue', 2);
const leaf = paint('green');
const sunleaf = paint('grass', 1);

function dawnPyramid(): Mesh {
  const courses = Array.from({ length: 12 }, (_, course) => {
    const z = 0.12 + course * 0.23;
    const radius = 1.4 - course * 0.106;
    return [
      ...square(1, 1, z, z + 0.042, radius, radius - 0.015, shadow),
      ...square(1, 1, z + 0.042, z + 0.23, radius, radius - 0.087, course % 3 ? sand : limestone),
    ];
  }).flat();
  return [
    ...box([-0.47, -0.47, 0], [2.47, 2.47, 0.12], limestone),
    ...courses,
    ...square(1, 1, 2.88, 3.32, 0.148, 0, gold),
    ...box([2.22, 0.71, 0.12], [2.46, 1.29, 0.56], sand),
    ...box([2.456, 0.8, 0.12], [2.473, 1.2, 0.45], basalt),
    ...box([2.44, 0.72, 0.46], [2.49, 1.28, 0.55], lapis),
    ...box([2.45, 0.92, 0.53], [2.492, 1.08, 0.62], gold),
  ];
}

function royalHead(x: number, y: number, base: number, size: number): Mesh {
  const p = (dx: number, dy: number, dz: number): Vec3 => [
    x + dx * size,
    y + dy * size,
    base + dz * size,
  ];
  return [
    ...ellipsoid(p(-0.085, 0, 0.31), [size * 0.29, size * 0.33, size * 0.39], lapis),
    ...ellipsoid(p(0.083, 0, 0.29), [size * 0.23, size * 0.236, size * 0.31], sand),
    ...polygon([p(0.26, -0.063, 0.37), p(0.35, 0, 0.245), p(0.26, 0.063, 0.37)], limestone),
    ...box(p(0.267, -0.09, 0.12), p(0.286, 0.09, 0.15), shadow),
    ...[-1, 1].flatMap((side) => [
      ...beam(p(0.248, side * 0.085, 0.38), p(0.233, side * 0.175, 0.365), size * 0.025, basalt),
      ...polygon(
        [
          p(-0.19, side * 0.275, 0.48),
          p(0.16, side * 0.26, 0.47),
          p(0.17, side * 0.38, -0.04),
          p(-0.23, side * 0.3, 0.06),
        ],
        lapis,
      ),
      ...[0.07, 0.17, 0.27, 0.37, 0.47].flatMap((z) =>
        beam(
          p(-0.19, side * (0.348 - z * 0.16), z),
          p(0.173, side * (0.38 - z * 0.23), z),
          size * 0.035,
          gold,
        ),
      ),
    ]),
    ...beam(p(-0.22, 0, 0.62), p(0.22, 0, 0.57), size * 0.05, gold),
    ...beam(p(0.24, 0, 0.56), p(0.24, 0, 0.72), size * 0.075, gold),
  ];
}

function sphinx(): Mesh {
  return [
    ...box([-0.46, -0.46, 0], [2.45, 1.45, 0.09], shadow),
    ...box([-0.43, -0.42, 0.09], [2.43, 1.42, 0.17], limestone),
    ...ellipsoid([0.59, 0.5, 0.48], [0.9, 0.62, 0.34], sand),
    ...ellipsoid([1.32, 0.5, 0.58], [0.44, 0.49, 0.5], sand),
    ...[-1, 1].flatMap((side) => {
      const y = 0.5 + side * 0.38;
      return [
        ...ellipsoid([1.62, y, 0.315], [0.76, 0.21, 0.15], limestone),
        ...ellipsoid([2.18, y, 0.31], [0.24, 0.25, 0.15], sand),
        ...[-0.12, 0, 0.12].flatMap((offset) =>
          beam([2.27, y + offset, 0.42], [2.4, y + offset, 0.34], 0.026, shadow),
        ),
      ];
    }),
    ...line(
      [
        [-0.18, 0.75, 0.38],
        [-0.29, 1, 0.21],
        [0.15, 1.21, 0.21],
        [0.66, 1.08, 0.27],
      ],
      0.08,
      sand,
    ),
    ...royalHead(1.39, 0.5, 0.83, 0.92),
  ];
}

function guardian(): Mesh {
  return [
    ...box([-0.42, -0.38, 0], [0.42, 0.38, 0.13], sand),
    ...box([-0.34, -0.3, 0.13], [0.34, 0.3, 0.22], limestone),
    ...[-0.115, 0.115].flatMap((y) => [
      ...box([-0.13, y - 0.07, 0.22], [0.15, y + 0.07, 0.33], basalt),
      ...beam([-0.035, y, 0.28], [-0.06, y, 0.98], 0.13, basalt),
    ]),
    ...square(-0.055, 0, 0.92, 1.39, 0.205, 0.12, lapis),
    ...square(-0.055, 0, 1.32, 1.42, 0.146, 0.13, gold),
    ...ellipsoid([-0.054, 0, 1.55], [0.18, 0.26, 0.25], basalt),
    ...ellipsoid([-0.035, 0, 1.88], [0.14, 0.155, 0.24], basalt),
    ...beam([0.01, 0, 1.84], [0.28, 0, 1.78], 0.11, basalt, 0.095),
    ...[-1, 1].flatMap((side) => [
      ...polygon(
        [
          [-0.15, side * 0.1, 2],
          [0.068, side * 0.151, 2.04],
          [-0.065, side * 0.15, 2.43],
        ],
        basalt,
      ),
      ...polygon(
        [
          [-0.075, side * 0.105, 2.08],
          [0.044, side * 0.147, 2.105],
          [-0.058, side * 0.15, 2.34],
        ],
        lapis,
      ),
      ...beam([0.09, side * 0.12, 1.95], [0.133, side * 0.075, 1.93], 0.035, gold),
    ]),
    ...line(
      [
        [-0.04, -0.215, 1.61],
        [0.035, -0.24, 1.28],
        [0.18, -0.32, 1.34],
      ],
      0.095,
      basalt,
    ),
    ...line(
      [
        [-0.04, 0.215, 1.62],
        [0.01, 0.31, 1.36],
        [0.2, 0.335, 1.63],
      ],
      0.105,
      basalt,
    ),
    ...beam([0.215, 0.335, 0.23], [0.215, 0.335, 2.03], 0.046, gold),
    ...ellipsoid([0.215, 0.335, 2.08], [0.076, 0.076, 0.114], gold, 8),
  ];
}

/** Incised decorative motifs, built from strokes on a +x-facing stone face. */
function relief(x: number, y: number, z: number, size: number): Mesh {
  const p = (dy: number, dz: number): Vec3 => [x, y + dy * size, z + dz * size];
  return [
    ...line(
      [
        p(-0.12, 0.015),
        p(-0.21, 0.31),
        p(-0.06, 0.49),
        p(0.1, 0.3),
        p(-0.12, 0.015),
        p(-0.02, -0.33),
      ],
      size * 0.085,
      shadow,
    ),
    ...beam(p(-0.25, -0.08), p(0.145, -0.08), size * 0.077, shadow),
  ];
}

function obelisk(): Mesh {
  return [
    ...square(0, 0, 0, 0.12, 0.35, 0.35, shadow),
    ...square(0, 0, 0.12, 0.24, 0.29, 0.28, limestone),
    ...square(0, 0, 0.24, 0.31, 0.25, 0.25, lapis),
    ...square(0, 0, 0.31, 2.14, 0.185, 0.125, sand),
    ...square(0, 0, 2.14, 2.48, 0.127, 0, gold),
    ...[0.57, 0.89, 1.23, 1.53, 1.82].flatMap((z) => relief(0.195 - z * 0.032, 0, z, 0.35)),
  ];
}

function column(x: number, y: number): Mesh {
  return [
    ...square(x, y, 0, 0.09, 0.18, 0.18, shadow),
    ...turn(
      x,
      y,
      [
        [0.09, 0.16, sand],
        [0.19, 0.145, limestone],
        [1.08, 0.132, sand],
        [1.16, 0.14, lapis],
        [1.38, 0.205, turquoise],
        [1.44, 0.203, gold],
      ],
      10,
    ),
    ...Array.from({ length: 10 }, (_, i) => {
      const angle = (i / 10) * Math.PI * 2;
      return beam(
        [x + Math.cos(angle) * 0.145, y + Math.sin(angle) * 0.145, 0.2],
        [x + Math.cos(angle) * 0.131, y + Math.sin(angle) * 0.131, 1.075],
        0.025,
        limestone,
      );
    }).flat(),
  ];
}

function templeGate(): Mesh {
  return [
    ...[-0.31, 1.31].flatMap((x) => [
      ...box([x - 0.165, -0.34, 0], [x + 0.165, 0.34, 0.09], limestone),
      ...square(x, 0, 0.09, 0.22, 0.165, 0.15, shadow),
      ...square(x, 0, 0.22, 1.31, 0.15, 0.12, sand),
      ...square(x, 0, 1.31, 1.43, 0.13, 0.165, gold),
      ...square(x, 0, 1.43, 1.53, 0.165, 0.17, limestone),
    ]),
    ...box([-0.38, -0.18, 1.05], [1.38, 0.18, 1.37], lapis),
    ...box([-0.44, -0.24, 1.37], [1.44, 0.24, 1.43], gold),
    ...ellipsoid([0.5, 0.225, 1.21], [0.127, 0.065, 0.105], gold),
    ...[-1, 1].flatMap((side) =>
      quad(
        [
          [0.5, side * 0.265, 1.21],
          [0.5 + side * 0.5, side * 0.265, 1.35],
          [0.5 + side * 0.39, side * 0.265, 1.17],
          [0.5, side * 0.265, 1.16],
        ],
        limestone,
      ),
    ),
  ];
}

function inscribedWall(): Mesh {
  return [
    ...edge(-0.49, 0.49, 0, 0.14, shadow),
    ...edge(-0.49, 0.49, 0.14, 0.94, sand),
    ...edge(-0.49, 0.49, 0.89, 0.99, lapis),
    ...edge(-0.49, 0.49, 0.99, 1.06, gold),
    ...[-0.35, 0, 0.35].flatMap((y) => [
      ...relief(0.477, y + 0.02, 0.6, 0.46),
      ...box([0.469, y - 0.105, 0.31], [0.482, y + 0.103, 0.35], shadow),
      ...box([0.469, y - 0.1, 0.82], [0.483, y + 0.095, 0.859], turquoise),
    ]),
  ];
}

function cornice(): Mesh {
  return [
    ...box([-0.48, -0.48, 0], [0.48, 0.48, 0.08], shadow),
    ...square(0, 0, 0.08, 0.21, 0.47, 0.4, sand),
    ...box([-0.42, -0.44, 0.21], [0.42, 0.44, 0.29], lapis),
    ...square(0, 0, 0.29, 0.39, 0.38, 0.3, limestone),
    ...box([-0.31, -0.32, 0.39], [0.31, 0.32, 0.44], gold),
    ...box([-0.11, -0.33, 0.44], [0.11, 0.33, 0.57], lapis),
    ...[-0.27, -0.09, 0.09, 0.27].flatMap((y) =>
      box([0.416, y - 0.031, 0.211], [0.43, y + 0.031, 0.29], turquoise),
    ),
  ];
}

function palm(x: number, y: number, h: number): Mesh {
  const crown: Vec3 = [x + 0.12, y - 0.06, h];
  return [
    ...line([[x, y, 0.07], [x - 0.06, y - 0.015, h * 0.48], crown], 0.105, shadow),
    ...Array.from({ length: 7 }, (_, i) => {
      const a = (i / 7) * Math.PI * 2;
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      const length = i % 2 ? 0.43 : 0.51;
      const mid: Vec3 = [crown[0] + dx * length * 0.58, crown[1] + dy * length * 0.58, h + 0.11];
      const end: Vec3 = [crown[0] + dx * length, crown[1] + dy * length, h - 0.18];
      return [
        ...polygon([crown, [mid[0] - dy * 0.11, mid[1] + dx * 0.11, h + 0.035], end, mid], leaf),
        ...polygon([crown, mid, end, [mid[0] + dy * 0.11, mid[1] - dx * 0.11, h + 0.035]], sunleaf),
      ];
    }).flat(),
    ...ellipsoid([crown[0], crown[1], h - 0.034], [0.09, 0.08, 0.1], gold, 8),
  ];
}

function oasis(): Mesh {
  return [
    ...cylinder(0.48, 0.47, 0, 0.1, 0.97, 0.96, 14, sand),
    ...cylinder(0.5, 0.5, 0.095, 0.11, 0.72, 0.72, 14, water),
    ...cylinder(0.48, 0.46, 0.105, 0.115, 0.54, 0.54, 14, turquoise),
    ...cylinder(0.43, 0.4, 0.114, 0.12, 0.42, 0.42, 14, water),
    ...palm(0.84, 0.03, 1.49),
    ...palm(0.37, 1.01, 1.07),
    ...[
      [-0.19, 0.62],
      [1.17, 0.54],
      [0.18, 1.27],
      [1.11, 1],
    ].flatMap(([x, y]) =>
      [-1, 0, 1].flatMap((side) =>
        polygon(
          [
            [x - 0.04, y, 0.1],
            [x + 0.044, y, 0.1],
            [x + side * 0.11, y + side * 0.05, 0.34],
          ],
          sunleaf,
        ),
      ),
    ),
  ];
}

function brazier(): Mesh {
  return [
    ...square(0, 0, 0, 0.065, 0.23, 0.23, shadow),
    ...turn(0, 0, [
      [0.065, 0.145, sand],
      [0.25, 0.074, sand],
      [0.32, 0.15, gold],
      [0.42, 0.25, shadow],
      [0.49, 0.254, gold],
      [0.52, 0.202, basalt],
    ]),
    ...ellipsoid([0, 0, 0.56], [0.13, 0.14, 0.09], glow('orange')),
    ...[-0.11, 0.025, 0.11].flatMap((y, i) =>
      polygon(
        [
          [-0.105, y - 0.041, 0.52],
          [0.1, y + 0.03, 0.53],
          [0.04, y, 0.81 + (i % 2) * 0.16],
        ],
        i === 1 ? glow('yellow') : glow('orange'),
      ),
    ),
  ];
}

function scarabFountain(): Mesh {
  return [
    ...turn(
      0,
      0,
      [
        [0, 0.38, sand],
        [0.07, 0.46, shadow],
        [0.16, 0.45, sand],
        [0.205, 0.464, gold],
        [0.22, 0.37, water],
      ],
      16,
    ),
    ...ellipsoid([-0.05, 0, 0.35], [0.23, 0.16, 0.14], lapis),
    ...ellipsoid([0.145, 0, 0.35], [0.109, 0.117, 0.095], gold),
    ...[-1, 1].flatMap((side) => [
      ...ellipsoid([-0.043, side * 0.095, 0.38], [0.186, 0.074, 0.105], turquoise),
      ...line(
        [
          [0.16, side * 0.065, 0.37],
          [0.265, side * 0.087, 0.425],
          [0.305, side * 0.16, 0.37],
        ],
        0.035,
        gold,
      ),
    ]),
    ...[
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ].flatMap(([x, y]) => [
      ...beam([x * 0.14, y * 0.14, 0.48], [x * 0.27, y * 0.27, 0.42], 0.024, glow('foam')),
      ...beam([x * 0.27, y * 0.27, 0.42], [x * 0.37, y * 0.37, 0.226], 0.023, turquoise),
    ]),
  ];
}

export const EGYPTIAN_MODELS: Readonly<Record<string, () => Mesh>> = {
  'dune-archive-small': () => [
    ...square(0, 0, 0, 0.1, 0.28, 0.28, shadow),
    ...square(0, 0, 0.1, 0.51, 0.238, 0.164, sand),
    ...relief(0.21, 0, 0.29, 0.44),
    ...square(0, 0, 0.51, 0.57, 0.17, 0.18, lapis),
    ...square(0, 0, 0.57, 0.66, 0.181, 0.15, gold),
  ],
  'dune-archive-large': templeGate,
  'dune-archive-wall': inscribedWall,
  'dune-archive-roof': cornice,
  'dune-archive-pyramid': dawnPyramid,
  'dune-archive-sphinx': sphinx,
  'dune-archive-anubis': guardian,
  'dune-archive-obelisk': obelisk,
  'dune-archive-columns': () => [...column(-0.07, -0.23), ...column(0.065, 0.232)],
  'dune-archive-oasis': oasis,
  'dune-archive-bust': () => [
    ...square(0, 0, 0, 0.12, 0.34, 0.33, limestone),
    ...square(0, 0, 0.12, 0.42, 0.31, 0.23, lapis),
    ...ellipsoid([0, 0, 0.435], [0.21, 0.385, 0.13], gold),
    ...royalHead(0.012, 0, 0.47, 1.01),
  ],
  'dune-archive-brazier': brazier,
  'dune-archive-scarab': scarabFountain,
};
