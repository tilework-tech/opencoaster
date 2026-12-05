import { beam, box, cylinder, loft, polygon } from '../../mesh';
import type { Mesh, Vec3 } from '../../mesh';
import { ellipsoid, glow, line, paint, turn } from './landmark-mesh';
import { arch, gable, steppingBase } from './park-mesh';

const marble = { ...paint('animal-ivory', 1), finish: 'masonry' } as const;
const travertine = { ...paint('paving'), finish: 'masonry' } as const;
const bronze = { ...paint('orange', -1), finish: 'metal' } as const;
const gold = { ...paint('yellow', 1), finish: 'metal' } as const;
const clay = { ...paint('brick', 1), finish: 'masonry' } as const;
const dark = paint('wood', -1);
const leaf = paint('green');
const water = paint('signal', 1);

function column(x: number, y: number, z: number, height: number, r: number): Mesh {
  return [
    ...box([x - r * 1.35, y - r * 1.35, z], [x + r * 1.35, y + r * 1.35, z + 0.07], travertine),
    ...turn(
      x,
      y,
      [
        [z + 0.065, r * 1.2, marble],
        [z + 0.15, r, marble],
        [z + height - 0.22, r * 0.78, marble],
        [z + height - 0.08, r * 1.18, marble],
      ],
      13,
    ),
    ...Array.from({ length: 12 }, (_, i) => {
      const a = (i * Math.PI) / 6;
      const point = (rr: number, dz: number): Vec3 => [
        x + Math.cos(a) * r * rr,
        y + Math.sin(a) * r * rr,
        z + dz,
      ];
      return [
        ...beam(point(1.012, 0.16), point(0.792, height - 0.23), r * 0.15, travertine),
        ...ellipsoid(point(0.96, height - 0.16), [r * 0.31, r * 0.31, 0.063], marble, 7),
      ];
    }).flat(),
    ...box(
      [x - r * 1.29, y - r * 1.29, z + height - 0.086],
      [x + r * 1.29, y + r * 1.29, z + height],
      marble,
    ),
  ];
}

function hourglass(): Mesh {
  return [
    ...steppingBase(0, 0, 0.32, 0.3, travertine, clay),
    ...column(0, 0, 0.19, 0.44, 0.16),
    ...turn(
      0,
      0,
      [
        [0.63, 0.164, bronze],
        [0.68, 0.173, gold],
        [0.72, 0.125, gold],
        [0.84, 0.1, glow('yellow')],
        [0.98, 0.028, bronze],
        [1.15, 0.15, gold],
        [1.19, 0.165, bronze],
      ],
      12,
    ),
    ...[-1, 1].flatMap((s) =>
      [-1, 1].flatMap((t) =>
        beam([s * 0.112, t * 0.107, 0.69], [s * 0.115, t * 0.108, 1.17], 0.024, gold),
      ),
    ),
  ];
}

function sundial(): Mesh {
  return [
    ...steppingBase(0.5, 0.5, 0.94, 0.94, travertine, marble),
    ...cylinder(0.5, 0.5, 0.2, 0.33, 0.83, 0.79, 24, clay),
    ...cylinder(0.5, 0.5, 0.33, 0.44, 0.754, 0.73, 24, travertine),
    ...polygon(
      [
        [0.12, 0.5, 0.44],
        [1.007, 0.5, 0.44],
        [0.12, 0.5, 1.39],
      ],
      gold,
    ),
    ...line(
      [
        [0.12, 0.5, 0.45],
        [0.12, 0.5, 1.39],
        [1.007, 0.5, 0.45],
      ],
      0.047,
      bronze,
    ),
    ...Array.from({ length: 12 }, (_, i) => {
      const a = (i * Math.PI) / 6;
      const point = (r: number): Vec3 => [0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r, 0.456];
      return beam(point(i % 3 ? 0.61 : 0.54), point(0.72), i % 3 ? 0.026 : 0.054, gold);
    }).flat(),
  ];
}

function colonnade(): Mesh {
  return [
    ...box([0.324, -0.475, 0], [0.488, 0.475, 0.123], travertine),
    ...[-0.375, -0.187, 0, 0.187, 0.375].flatMap((y) => column(0.412, y, 0.105, 0.73, 0.052)),
    ...box([0.33, -0.475, 0.82], [0.486, 0.475, 0.906], marble),
    ...box([0.323, -0.485, 0.904], [0.494, 0.485, 0.947], bronze),
  ];
}

function pediment(): Mesh {
  return [
    ...gable(0, 0, 0.08, 0.45, 0.46, 0.414, 11, clay, bronze, travertine),
    ...beam([-0.461, 0.465, 0.068], [0.461, 0.465, 0.068], 0.053, marble),
    ...ellipsoid([0, 0.459, 0.214], [0.089, 0.021, 0.075], gold, 9),
  ];
}

function portico(): Mesh {
  return [
    ...steppingBase(1, 0.5, 1.465, 0.95, travertine, marble),
    ...box([-0.27, -0.295, 0.18], [2.27, 1.275, 0.32], marble),
    ...box([0.115, -0.29, 0.3], [1.885, 0.6, 1.62], travertine),
    ...box([0.65, 0.602, 0.319], [1.35, 0.617, 1.297], dark),
    ...[-0.188, 0.21, 0.61, 1.39, 1.79, 2.188].flatMap((x) => [
      ...column(x, 1.06, 0.31, 1.32, 0.12),
      ...column(x, -0.18, 0.31, 1.32, 0.104),
    ]),
    ...box([-0.35, -0.341, 1.62], [2.35, 1.293, 1.807], marble),
    ...box([-0.37, -0.363, 1.794], [2.37, 1.325, 1.857], travertine),
    ...gable(1, 0.485, 1.857, 1.413, 0.848, 0.64, 15, clay, bronze, marble),
    ...box([-0.33, 1.334, 1.824], [2.33, 1.382, 1.881], marble),
    ...line(
      [
        [-0.34, 1.345, 1.878],
        [1, 1.345, 2.462],
        [2.34, 1.345, 1.878],
      ],
      0.068,
      marble,
    ),
    ...ellipsoid([1, 1.353, 2.104], [0.2, 0.043, 0.151], gold),
    ...[0, 1, 2].flatMap((i) =>
      box(
        [0.3 + i * 0.09, 1.17 - i * 0.06, i * 0.064],
        [1.7 - i * 0.09, 1.46 - i * 0.073, (i + 1) * 0.076],
        travertine,
      ),
    ),
  ];
}

function triumphal(): Mesh {
  return [
    ...[-0.074, 1.074].flatMap((x) => [
      ...steppingBase(x, 0, 0.257, 0.423, travertine, marble),
      ...box([x - 0.177, -0.229, 0.16], [x + 0.177, 0.229, 1.31], marble),
      ...[-1, 1].flatMap((s) => column(x, s * 0.264, 0.18, 1.15, 0.085)),
      ...box([x - 0.213, -0.338, 1.23], [x + 0.213, 0.338, 1.339], travertine),
    ]),
    ...arch(0.5, 0, 1.31, 0.397, 0.215, 0.406, marble, travertine),
    ...box([-0.271, -0.284, 1.912], [1.271, 0.284, 2.135], marble),
    ...box([-0.315, -0.321, 2.103], [1.315, 0.321, 2.183], travertine),
    ...box([0.261, 0.287, 1.96], [0.739, 0.311, 2.065], bronze),
    ...ellipsoid([0.5, 0.319, 2.015], [0.119, 0.023, 0.045], gold, 10),
  ];
}

function statue(): Mesh {
  const wreath: Vec3[] = Array.from({ length: 13 }, (_, i) => {
    const a = (i * Math.PI) / 6;
    return [-0.237 + Math.cos(a) * 0.104, 0.077, 1.391 + Math.sin(a) * 0.103];
  });
  return [
    ...steppingBase(0, 0, 0.34, 0.318, travertine, marble),
    ...turn(
      0,
      0,
      [
        [0.2, 0.196, marble],
        [0.35, 0.157, marble],
        [0.74, 0.102, travertine],
        [0.97, 0.172, marble],
        [1.07, 0.105, marble],
      ],
      12,
    ),
    ...ellipsoid([0.012, 0.018, 1.223], [0.089, 0.087, 0.13], marble, 11),
    ...ellipsoid([0.016, -0.02, 1.268], [0.096, 0.075, 0.091], travertine, 10),
    ...line(
      [
        [-0.125, 0.02, 1.008],
        [-0.267, 0.057, 1.116],
        [-0.257, 0.073, 1.286],
      ],
      0.072,
      marble,
    ),
    ...line(
      [
        [0.12, 0, 0.995],
        [0.19, 0.037, 0.815],
        [0.127, 0.133, 0.744],
      ],
      0.08,
      marble,
    ),
    ...line(wreath, 0.032, bronze),
    ...wreath
      .slice(1)
      .flatMap(([x, y, z], i) =>
        ellipsoid([x, y + 0.018, z], [0.034, 0.022, 0.027], i % 2 ? leaf : gold, 7),
      ),
    ...[-0.13, -0.065, 0.04, 0.11].flatMap((x) =>
      beam([x, 0.146, 0.265], [x * 0.65, 0.098, 0.766], 0.028, marble),
    ),
  ];
}

function fountain(): Mesh {
  return [
    ...turn(
      0,
      0,
      [
        [0, 0.383, travertine],
        [0.07, 0.45, marble],
        [0.157, 0.434, marble],
        [0.181, 0.382, water],
      ],
      16,
    ),
    ...turn(
      0,
      0,
      [
        [0.15, 0.104, travertine],
        [0.48, 0.062, marble],
        [0.53, 0.266, marble],
        [0.58, 0.291, travertine],
        [0.601, 0.241, water],
      ],
      14,
    ),
    ...turn(
      0,
      0,
      [
        [0.58, 0.07, travertine],
        [0.84, 0.044, marble],
        [0.89, 0.149, marble],
        [0.937, 0.161, travertine],
        [0.952, 0.128, water],
        [1.085, 0.033, gold],
      ],
      12,
    ),
    ...Array.from({ length: 6 }, (_, i) => {
      const a = (i * Math.PI) / 3;
      const point = (r: number, z: number): Vec3 => [r * Math.cos(a), r * Math.sin(a), z];
      return [
        ...line([point(0.143, 0.92), point(0.19, 0.872), point(0.223, 0.61)], 0.022, water),
        ...line([point(0.276, 0.55), point(0.32, 0.47), point(0.35, 0.185)], 0.026, water),
      ];
    }).flat(),
  ];
}

function urn(): Mesh {
  return [
    ...turn(
      0,
      0,
      [
        [0, 0.16, travertine],
        [0.11, 0.14, gold],
        [0.26, 0.135, bronze],
        [0.37, 0.244, bronze],
        [0.57, 0.263, gold],
        [0.65, 0.211, bronze],
        [0.73, 0.213, marble],
        [0.766, 0.227, bronze],
      ],
      14,
    ),
    ...[-1, 1].flatMap((s) =>
      line(
        [
          [s * 0.199, 0, 0.4],
          [s * 0.35, 0, 0.47],
          [s * 0.39, 0, 0.633],
          [s * 0.229, 0, 0.675],
        ],
        0.061,
        gold,
      ),
    ),
    ...Array.from({ length: 7 }, (_, i) => {
      const a = (i * Math.PI * 2) / 7;
      return ellipsoid(
        [0.146 * Math.cos(a), 0.139 * Math.sin(a), 0.817 + (i % 2) * 0.095],
        [0.106, 0.126, 0.145],
        leaf,
        9,
      );
    }).flat(),
  ];
}

function steps(): Mesh {
  return [
    ...steppingBase(0.5, 0, 0.93, 0.444, travertine, marble),
    ...Array.from({ length: 5 }, (_, i) => {
      const r = 0.91 - i * 0.148;
      const z = 0.17 + i * 0.141;
      const outer: Vec3[] = Array.from({ length: 11 }, (_, j) => {
        const angle = (j * Math.PI) / 10;
        return [0.5 + r * Math.cos(angle), -0.307 + r * 0.77 * Math.sin(angle), z + 0.135];
      });
      const apron = outer.map(([x, y]): Vec3 => [x, y, z]);
      return [
        ...polygon(outer, marble),
        ...loft(apron, outer, travertine),
        ...line(outer, 0.04, travertine),
      ];
    }).flat(),
    ...box([-0.406, -0.39, 0.125], [1.406, -0.3, 0.317], marble),
    ...column(0.49, -0.235, 0.722, 0.362, 0.138),
  ];
}

function wayfinder(): Mesh {
  return [
    ...steppingBase(0, 0, 0.165, 0.382, travertine, marble),
    ...[-0.283, 0.283].flatMap((y) => column(0, y, 0.192, 0.702, 0.065)),
    ...box([-0.059, -0.328, 0.452], [0.059, 0.328, 0.809], bronze),
    ...box([-0.066, -0.292, 0.486], [0.066, 0.292, 0.776], dark),
    ...beam([0.068, -0.299, 0.775], [0.068, 0.299, 0.775], 0.023, gold),
    ...ellipsoid([0.006, 0, 0.843], [0.034, 0.074, 0.053], gold, 9),
  ];
}

export const CLASSICAL_MODELS: Readonly<Record<string, () => Mesh>> = {
  'sundial-court-small': hourglass,
  'sundial-court-large': sundial,
  'sundial-court-wall': colonnade,
  'sundial-court-roof': pediment,
  'sundial-court-wayfinder': wayfinder,
  'sundial-court-portico': portico,
  'sundial-court-arch': triumphal,
  'sundial-court-statue': statue,
  'sundial-court-column': () => column(0, 0, 0, 1.55, 0.199),
  'sundial-court-fountain': fountain,
  'sundial-court-urn': urn,
  'sundial-court-steps': steps,
};
