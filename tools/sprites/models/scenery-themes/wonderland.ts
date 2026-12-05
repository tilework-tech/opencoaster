import { beam, box, cylinder, loft, polygon, rotateY, translateMesh } from '../../mesh';
import type { Mesh, Vec3 } from '../../mesh';
import { edge, ellipsoid, line, paint, turn } from './landmark-mesh';
import { flower, leaf, steppingBase } from './park-mesh';

const cream = paint('animal-ivory', 1);
const pink = paint('pink', 1);
const berry = paint('purple');
const red = paint('red', 1);
const gold = { ...paint('yellow', 1), finish: 'metal' } as const;
const brass = { ...paint('animal-gold'), finish: 'metal' } as const;
const cedar = { ...paint('wood'), finish: 'wood' } as const;
const timber = { ...paint('timber'), finish: 'wood' } as const;
const dark = paint('animal-slate', -1);
const emerald = paint('green', -1);
const lime = paint('grass', 1);

function fruitCrate(): Mesh {
  return [
    ...box([-0.397, -0.317, 0], [0.397, 0.317, 0.126], cedar),
    ...[0.105, 0.221, 0.337].flatMap((z) =>
      [-1, 1].flatMap((s) => [
        ...box([-0.398, s * 0.301 - 0.025, z], [0.398, s * 0.301 + 0.025, z + 0.096], timber),
        ...box([s * 0.369 - 0.026, -0.298, z], [s * 0.369 + 0.026, 0.298, z + 0.096], cedar),
      ]),
    ),
    ...[-1, 1].flatMap((s) =>
      [-1, 1].flatMap((t) =>
        box(
          [s * 0.36 - 0.037, t * 0.3 - 0.031, 0.048],
          [s * 0.36 + 0.037, t * 0.3 + 0.031, 0.45],
          cedar,
        ),
      ),
    ),
    ...Array.from({ length: 12 }, (_, i) => {
      const x = -0.279 + (i % 4) * 0.177;
      const y = -0.167 + Math.floor(i / 4) * 0.153;
      const z = 0.425 + 0.05 * Math.sin(i * 1.83);
      return [
        ...ellipsoid([x, y, z], [0.09, 0.088, 0.091], i % 3 ? red : gold, 9),
        ...beam([x, y, z + 0.08], [x + 0.014, y + 0.021, z + 0.115], 0.014, cedar),
      ];
    }).flat(),
  ];
}

function stripedRoof(
  cx: number,
  cy: number,
  eave: number,
  rx: number,
  ry: number,
  rise: number,
  stripes: number,
): Mesh {
  const profile = (y: number): Vec3[] => [
    [cx - rx, y, eave - 0.068],
    [cx - rx, y, eave],
    [cx - rx * 0.56, y, eave + rise * 0.42],
    [cx, y, eave + rise],
    [cx + rx * 0.56, y, eave + rise * 0.42],
    [cx + rx, y, eave],
    [cx + rx, y, eave - 0.068],
  ];
  const step = (2 * ry) / stripes;
  return [
    ...Array.from({ length: stripes }, (_, i) => {
      const y = cy - ry + step * i;
      return loft(profile(y), profile(y + step), i % 2 ? cream : pink);
    }).flat(),
    ...[-1, 1].flatMap((s) => [
      ...line(profile(cy + s * ry), 0.042, gold),
      ...Array.from({ length: stripes }, (_, i) => {
        const y = cy - ry + step * (i + 0.5);
        return ellipsoid(
          [cx + s * rx, y, eave - 0.058],
          [0.02, step * 0.48, 0.049],
          i % 2 ? cream : pink,
          8,
        );
      }).flat(),
    ]),
    ...beam([cx, cy - ry, eave + rise], [cx, cy + ry, eave + rise], 0.039, red),
  ];
}

function marquee(): Mesh {
  return [
    ...steppingBase(0.5, 0, 0.936, 0.448, cedar, timber),
    ...[-0.347, 1.347].flatMap((x) =>
      [-0.322, 0.322].flatMap((y) => [
        ...cylinder(x, y, 0.162, 1.002, 0.034, 0.031, 9, cream),
        ...[0.318, 0.524, 0.73, 0.932].flatMap((z) =>
          cylinder(x, y, z, z + 0.042, 0.045, 0.044, 9, red),
        ),
      ]),
    ),
    ...stripedRoof(0.5, 0, 1.0, 0.924, 0.437, 0.435, 9),
    ...[0.071, 0.912].flatMap((x) => [
      ...cylinder(x, 0.057, 0.174, 0.48, 0.045, 0.052, 8, cedar),
      ...cylinder(x, 0.057, 0.46, 0.535, 0.247, 0.247, 12, berry),
      ...ellipsoid([x, 0.087, 0.577], [0.099, 0.095, 0.067], gold, 8),
    ]),
    ...ellipsoid([0.5, 0.043, 1.454], [0.064, 0.062, 0.077], gold, 9),
  ];
}

function pennantWall(): Mesh {
  return [
    ...edge(-0.48, 0.48, 0, 0.147, berry),
    ...edge(-0.476, 0.476, 0.722, 0.809, cream),
    ...[-0.42, -0.145, 0.145, 0.42].flatMap((y) => [
      ...box([0.378, y - 0.03, 0.127], [0.451, y + 0.03, 0.872], cream),
      ...ellipsoid([0.414, y, 0.887], [0.043, 0.047, 0.059], gold, 8),
      ...polygon(
        [
          [0.466, y - 0.047, 0.725],
          [0.466, Math.min(0.476, y + 0.1), 0.726],
          [0.471, y + 0.03, 0.482],
        ],
        y > 0 ? berry : red,
      ),
    ]),
  ];
}

function chessKing(): Mesh {
  return [
    ...turn(
      0,
      0,
      [
        [0, 0.421, dark],
        [0.091, 0.437, berry],
        [0.18, 0.386, brass],
        [0.305, 0.326, berry],
        [0.459, 0.255, berry],
        [1.034, 0.151, berry],
        [1.122, 0.252, gold],
        [1.18, 0.249, cream],
        [1.224, 0.192, gold],
        [1.388, 0.252, berry],
        [1.456, 0.169, brass],
      ],
      16,
    ),
    ...box([-0.066, -0.048, 1.418], [0.066, 0.048, 1.832], cream),
    ...box([-0.171, -0.048, 1.639], [0.171, 0.048, 1.747], cream),
    ...ellipsoid([0, 0.245, 1.329], [0.076, 0.037, 0.076], pink, 8),
    ...[-0.133, 0.133].flatMap((x) =>
      beam([x, 0.146, 0.544], [x * 0.55, 0.125, 1.105], 0.023, brass),
    ),
  ];
}

function mushroom(): Mesh {
  const x = -0.028;
  const y = 0.033;
  return [
    ...ellipsoid([0, 0, 0.082], [0.391, 0.357, 0.082], emerald, 10),
    ...turn(
      x,
      y,
      [
        [0.08, 0.193, cream],
        [0.306, 0.205, cream],
        [0.663, 0.132, cream],
        [0.872, 0.176, cream],
        [0.896, 0.335, brass],
      ],
      15,
    ),
    ...turn(
      x,
      y,
      [
        [0.882, 0.411, berry],
        [0.96, 0.46, red],
        [1.118, 0.395, pink],
        [1.292, 0.27, red],
        [1.38, 0.12, pink],
        [1.408, 0.015, pink],
      ],
      18,
    ),
    ...Array.from({ length: 11 }, (_, i) => {
      const a = i * 2.399;
      const outer = i % 2 === 0;
      const r = outer ? 0.334 : 0.216;
      return rotateY(
        ellipsoid(
          [x + r * Math.cos(a), y + r * Math.sin(a), outer ? 1.14 : 1.294],
          [0.055 + (i % 3) * 0.015, 0.052, 0.022],
          cream,
          9,
        ),
        Math.cos(a) * 0.31,
        x + r * Math.cos(a),
        outer ? 1.14 : 1.294,
      );
    }).flat(),
    ...ellipsoid([0.286, -0.146, 0.263], [0.149, 0.139, 0.109], red, 10),
  ];
}

function card(x: number, y: number, angle: number): Mesh {
  const outline = box([x - 0.261, y - 0.049, 0.13], [x + 0.261, y + 0.049, 1.571], cream);
  const heart = (s: number, dy: number): Mesh => [
    ...ellipsoid([x - s * 0.055, y + dy, 1.026], [0.076, 0.016, 0.08], red, 9),
    ...ellipsoid([x + s * 0.055, y + dy, 1.026], [0.076, 0.016, 0.08], red, 9),
    ...polygon(
      [
        [x - 0.124, y + dy, 1.028],
        [x + 0.124, y + dy, 1.028],
        [x, y + dy, 0.825],
      ],
      red,
    ),
    ...beam([x - 0.174, y + dy, 1.43], [x - 0.082, y + dy, 1.43], 0.024, berry),
  ];
  return rotateY([...outline, ...heart(1, 0.058), ...heart(-1, -0.058)], angle, x, 0.2);
}

function cardArch(): Mesh {
  return [
    ...[-0.09, 1.09].flatMap((x) => steppingBase(x, 0, 0.29, 0.319, berry, brass)),
    ...card(-0.082, 0, 0.29),
    ...card(1.082, 0, -0.29),
    ...rotateY(box([0.24, -0.064, 1.372], [0.76, 0.064, 1.704], cream), 0.126, 0.5, 1.5),
    ...ellipsoid([0.5, 0.071, 1.569], [0.129, 0.037, 0.089], red, 10),
    ...beam([0.338, 0.079, 1.54], [0.662, 0.079, 1.54], 0.029, gold),
  ];
}

function cup(): Mesh {
  return [
    ...turn(
      0,
      0,
      [
        [0, 0.289, dark],
        [0.044, 0.424, berry],
        [0.114, 0.438, cream],
        [0.15, 0.391, gold],
        [0.172, 0.284, berry],
      ],
      18,
    ),
    ...turn(
      -0.058,
      0,
      [
        [0.165, 0.168, gold],
        [0.219, 0.172, berry],
        [0.376, 0.24, pink],
        [0.589, 0.305, berry],
        [0.645, 0.318, gold],
        [0.686, 0.306, cream],
        [0.679, 0.263, cream],
        [0.574, 0.241, dark],
      ],
      18,
    ),
    ...line(
      [
        [0.177, 0.062, 0.304],
        [0.349, 0.062, 0.287],
        [0.435, 0.062, 0.397],
        [0.399, 0.062, 0.55],
        [0.242, 0.061, 0.559],
      ],
      0.069,
      gold,
    ),
    ...[-0.19, -0.058, 0.074].flatMap((x) =>
      ellipsoid([x, 0.272, 0.491], [0.039, 0.023, 0.045], cream, 8),
    ),
  ];
}

function clock(): Mesh {
  const watchRim = (r: number, y: number): Vec3[] =>
    Array.from({ length: 25 }, (_, i) => {
      const a = (i * Math.PI) / 12;
      return [0.53 + r * Math.cos(a), y, 1.46 + r * Math.sin(a)];
    });
  const hands = [
    ...beam([0.53, 0.315, 1.46], [0.714, 0.315, 1.585], 0.052, berry),
    ...beam([0.53, 0.315, 1.46], [0.445, 0.315, 1.747], 0.037, red),
  ];
  const dial = watchRim(0.456, 0.307);
  return [
    ...steppingBase(0.5, 0, 0.923, 0.369, berry, cream),
    ...[-0.19, 1.16].flatMap((x) => [
      ...line(
        [
          [x, 0, 0.19],
          [x + 0.12, 0, 0.766],
          [x - 0.04, 0, 1.408],
        ],
        0.146,
        berry,
      ),
      ...[0.309, 0.573, 0.809, 1.075].flatMap((z) =>
        box([x - 0.056, -0.088, z], [x + 0.141, 0.088, z + 0.085], cream),
      ),
    ]),
    ...beam([-0.214, 0, 1.407], [1.228, 0, 1.407], 0.094, pink),
    ...rotateY(
      [
        ...ellipsoid([0.53, 0.147, 1.46], [0.516, 0.152, 0.504], brass, 18),
        ...polygon(dial.slice(0, -1), cream),
        ...line(watchRim(0.473, 0.29), 0.058, gold),
        ...watchRim(0.392, 0.313)
          .slice(0, -1)
          .flatMap((p, i) =>
            i % 2
              ? []
              : beam(
                  p,
                  [0.53 + (p[0] - 0.53) * 0.87, p[1], 1.46 + (p[2] - 1.46) * 0.87],
                  0.029,
                  dark,
                ),
          ),
        ...hands,
        ...line(
          [
            [0.437, 0.131, 1.94],
            [0.404, 0.133, 2.08],
            [0.53, 0.14, 2.157],
            [0.656, 0.133, 2.08],
            [0.623, 0.131, 1.94],
          ],
          0.054,
          brass,
        ),
      ],
      0.176,
      0.53,
      1.46,
    ),
  ];
}

function hedge(): Mesh {
  return [
    ...edge(-0.48, 0.48, 0, 0.183, berry),
    ...Array.from({ length: 8 }, (_, i) =>
      edge(-0.478 + i * 0.12, -0.363 + i * 0.12, 0.037, 0.15, i % 2 ? cream : berry),
    ).flat(),
    ...box([0.291, -0.451, 0.18], [0.477, 0.451, 0.608], emerald),
    ...[-0.337, -0.112, 0.112, 0.337].flatMap((y, i) => [
      ...ellipsoid(
        [0.372, y, 0.596 + (i % 2) * 0.095],
        [0.11, 0.129, 0.189],
        i % 2 ? emerald : lime,
        10,
      ),
      ...ellipsoid([0.477, y, 0.583], [0.013, 0.032, 0.038], gold, 7),
    ]),
  ];
}

function checker(): Mesh {
  return [
    ...box([-0.455, -0.455, 0], [0.455, 0.455, 0.084], berry),
    ...box([-0.479, -0.479, 0.08], [0.479, 0.479, 0.158], gold),
    ...Array.from({ length: 36 }, (_, i) => {
      const x = i % 6;
      const y = Math.floor(i / 6);
      return box(
        [-0.45 + x * 0.15, -0.45 + y * 0.15, 0.153],
        [-0.301 + x * 0.15, -0.301 + y * 0.15, 0.183],
        (x + y) % 2 ? berry : cream,
      );
    }).flat(),
  ];
}

function roseTrellis(): Mesh {
  return [
    ...edge(-0.474, 0.474, 0, 0.1, cedar),
    ...edge(-0.472, 0.472, 0.951, 1.031, cream),
    ...[-0.42, 0, 0.42].flatMap((y) =>
      box([0.35, y - 0.043, 0.072], [0.44, y + 0.043, 1.043], cream),
    ),
    ...[-0.21, 0.21].flatMap((y) =>
      line(
        [
          [0.403, y, 0.16],
          [0.403, y + 0.204, 0.545],
          [0.403, y, 0.927],
          [0.403, y - 0.204, 0.545],
          [0.403, y, 0.16],
        ],
        0.034,
        cream,
      ),
    ),
    ...[-0.307, 0.072, 0.323].flatMap((y, i) => [
      ...line(
        [
          [0.437, y, 0.103],
          [0.461, y - 0.031, 0.421],
          [0.459, y + 0.054, 0.663],
          [0.454, y, 0.982],
        ],
        0.031,
        emerald,
      ),
      ...[0.24, 0.48, 0.72, 0.934].flatMap((z, j) => {
        const end = y + (j % 2 ? 0.095 : -0.095);
        return [
          ...leaf(
            [0.426, y, z],
            [0.45, (y + end) / 2, z - 0.024],
            [0.471, end, z - 0.051],
            0.029,
            emerald,
            lime,
          ),
          ...ellipsoid(
            [0.46, y + ((i + j) % 2 ? 0.053 : -0.042), z],
            [0.024, 0.048, 0.059],
            red,
            8,
          ),
        ];
      }),
    ]),
    ...translateMesh(flower(0, 0, 0.944, 0.037, pink, gold), 0.442, 0.164, 0),
  ];
}

export const WONDERLAND_MODELS: Readonly<Record<string, () => Mesh>> = {
  'orchard-fair-small': fruitCrate,
  'orchard-fair-large': marquee,
  'orchard-fair-wall': pennantWall,
  'orchard-fair-roof': () => stripedRoof(0, 0, 0.112, 0.447, 0.46, 0.608, 9),
  'orchard-fair-king': chessKing,
  'orchard-fair-mushroom': mushroom,
  'orchard-fair-arch': cardArch,
  'orchard-fair-teacup': cup,
  'orchard-fair-clock': clock,
  'orchard-fair-hedge': hedge,
  'orchard-fair-plinth': checker,
  'orchard-fair-trellis': roseTrellis,
};
