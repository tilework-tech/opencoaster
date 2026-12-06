import { beam, box, cylinder, loft, polygon, quad, rotateY } from '../../mesh';
import type { Mesh, Vec3 } from '../../mesh';
import { edge, ellipsoid, glow, line, paint, square, turn } from './landmark-mesh';
import { arch, gable, lantern, steppingBase } from './park-mesh';

const snow = paint('foam', 2);
const ice = { ...paint('signal', 1), finish: 'glass' } as const;
const deepIce = { ...paint('blue'), finish: 'glass' } as const;
const wood = { ...paint('wood'), finish: 'wood' } as const;
const cutWood = { ...paint('timber'), finish: 'wood' } as const;
const stone = { ...paint('stone'), finish: 'masonry' } as const;
const fir = paint('green', -1);
const red = paint('red', 1);
const dark = paint('animal-slate', -1);
const brass = paint('animal-gold', 1);

function icicle(x: number, y: number, top: number, length: number, radius: number): Mesh {
  return cylinder(x, y, top - length, top, 0, radius, 5, ice);
}

function snowRoof(x: number, y: number, eave: number, rw: number, rl: number, rise: number): Mesh {
  return [
    ...gable(x, y, eave, rw, rl, rise, 11, snow, ice, wood),
    ...[-1, 1].flatMap((s) => [
      ...beam([x + s * rw, y - rl, eave - 0.022], [x + s * rw, y + rl, eave - 0.022], 0.043, wood),
      ...Array.from({ length: 9 }, (_, i) => {
        const py = y + (rl * (i - 4)) / 4.25;
        return icicle(
          x + s * rw * 0.99,
          py,
          eave,
          Math.min(eave - 0.004, 0.052 + (i % 3) * 0.044),
          0.014,
        );
      }).flat(),
    ]),
  ];
}

function gauge(): Mesh {
  return [
    ...cylinder(0, 0, 0, 0.14, 0.331, 0.315, 11, stone),
    ...cylinder(0, 0, 0.136, 0.183, 0.32, 0.299, 11, snow),
    ...box([-0.083, -0.078, 0.145], [0.083, 0.076, 0.968], wood),
    ...box([-0.077, 0.079, 0.205], [0.077, 0.095, 0.907], ice),
    ...Array.from({ length: 8 }, (_, i) => {
      const z = 0.235 + i * 0.082;
      return box([-0.048, 0.095, z], [i % 2 ? 0.015 : 0.055, 0.104, z + 0.02], deepIce);
    }).flat(),
    ...ellipsoid([0, 0, 0.964], [0.164, 0.157, 0.066], snow, 9),
  ];
}

function spillgate(): Mesh {
  return [
    ...[-0.32, 1.32].flatMap((x) => [
      ...steppingBase(x, 0, 0.16, 0.4, stone, ice),
      ...box([x - 0.135, -0.3, 0.159], [x + 0.135, 0.3, 0.96], wood),
      ...[-0.095, 0.095].flatMap((dx) =>
        beam([x + dx, 0.308, 0.231], [x + dx, 0.308, 0.94], 0.038, cutWood),
      ),
      ...snowRoof(x, 0, 0.955, 0.15, 0.34, 0.28),
      ...box([x - 0.065, 0.303, 0.567], [x + 0.065, 0.324, 0.752], glow('orange')),
    ]),
    ...beam([-0.18, 0, 0.92], [1.18, 0, 0.92], 0.082, wood),
    ...beam([-0.18, 0.165, 0.93], [1.18, 0.165, 0.93], 0.048, cutWood),
    ...box([-0.18, -0.165, 0.945], [1.18, 0.165, 1.055], deepIce),
    ...box([-0.185, -0.175, 1.05], [1.185, 0.175, 1.105], snow),
    ...Array.from({ length: 7 }, (_, i) => {
      const x = -0.04 + i * 0.18;
      return icicle(x, 0.175, 0.93, 0.08 + (i % 3) * 0.02, 0.024);
    }).flat(),
  ];
}

function chaletWall(): Mesh {
  return [
    ...edge(-0.475, 0.475, 0, 0.144, stone),
    ...Array.from({ length: 6 }, (_, i) => {
      const y = 0.444 + (i % 2) * 0.02;
      const z = 0.197 + i * 0.112;
      return [
        ...beam([0.409, -y, z], [0.409, y, z], 0.109, i % 2 ? cutWood : wood),
        ...ellipsoid([0.414, y, z], [0.046, 0.015, 0.051], cutWood, 8),
      ];
    }).flat(),
    ...edge(-0.484, 0.484, 0.836, 0.973, snow),
    ...[-0.308, -0.07, 0.171, 0.326].flatMap((y, i) =>
      icicle(0.466, y, 0.89, 0.099 + (i % 3) * 0.057, 0.023),
    ),
  ];
}

function palace(): Mesh {
  const turret = (x: number, y: number, r: number, h: number): Mesh => [
    ...turn(
      x,
      y,
      [
        [0.17, r * 1.16, deepIce],
        [0.3, r, snow],
        [h * 0.73, r * 0.83, ice],
        [h * 0.8, r * 1.06, snow],
        [h * 0.85, r * 0.79, ice],
        [h, 0.019, snow],
      ],
      8,
    ),
    ...Array.from({ length: 6 }, (_, i) => {
      const a = (i * Math.PI) / 3;
      const px = x + Math.cos(a) * r * 0.87;
      const py = y + Math.sin(a) * r * 0.87;
      return cylinder(px, py, h * 0.713, h * 0.862, r * 0.19, 0.01, 5, i % 2 ? ice : snow);
    }).flat(),
  ];
  return [
    ...steppingBase(1, 0.5, 1.445, 0.943, deepIce, snow),
    ...box([-0.013, -0.235, 0.188], [2.013, 1.239, 1.074], ice),
    ...box([0.445, 0.117, 0.7], [1.555, 1.012, 1.45], deepIce),
    ...turret(1, 0.427, 0.403, 2.62),
    ...[-0.08, 2.08].flatMap((x) => [
      ...turret(x, 1.094, 0.283, 1.74),
      ...turret(x, -0.114, 0.246, 1.521),
      ...box([x - 0.078, 1.329, 0.617], [x + 0.078, 1.361, 0.887], deepIce),
    ]),
    ...box([0.727, 1.239, 0.193], [1.273, 1.259, 0.719], deepIce),
    ...arch(1, 1.258, 0.665, 0.268, 0.08, 0.107, snow, ice),
    ...[0.32, 0.47, 0.62, 1.38, 1.53, 1.68].flatMap((x) =>
      icicle(x, 1.281, 1.057, 0.205 + (x % 0.12), 0.036),
    ),
  ];
}

function snowman(): Mesh {
  return [
    ...ellipsoid([0, 0, 0.093], [0.436, 0.415, 0.093], snow, 13),
    ...ellipsoid([0, 0, 0.399], [0.337, 0.328, 0.358], snow),
    ...ellipsoid([0, 0.025, 0.825], [0.261, 0.248, 0.296], snow),
    ...ellipsoid([0, 0.067, 1.203], [0.225, 0.208, 0.245], snow),
    ...cylinder(0, 0.056, 0.99, 1.078, 0.227, 0.203, 13, red),
    ...box([0.064, 0.235, 0.742], [0.173, 0.281, 1.033], red),
    ...rotateY(
      turn(
        0,
        0.069,
        [
          [1.352, 0.257, dark],
          [1.396, 0.257, dark],
          [1.404, 0.142, red],
          [1.474, 0.152, red],
          [1.684, 0.137, dark],
        ],
        12,
      ),
      -0.18,
      0,
      1.38,
    ),
    ...[-1, 1].flatMap((s) => [
      ...ellipsoid([s * 0.084, 0.239, 1.255], [0.036, 0.03, 0.038], dark, 7),
      ...line(
        [
          [s * 0.184, 0.012, 0.801],
          [s * 0.313, 0.012, 0.919],
          [s * 0.464, 0.04, 1.045],
        ],
        0.038,
        wood,
      ),
      ...beam([s * 0.356, 0.031, 0.964], [s * 0.396, 0.027, 1.098], 0.026, wood),
    ]),
    ...polygon(
      [
        [-0.053, 0.255, 1.208],
        [0.067, 0.253, 1.203],
        [0.024, 0.447, 1.149],
      ],
      red,
    ),
    ...[0.439, 0.655, 0.837].flatMap((z) =>
      ellipsoid([0, z < 0.5 ? 0.321 : 0.254, z], [0.042, 0.037, 0.045], dark, 8),
    ),
  ];
}

function evergreen(): Mesh {
  return [
    ...cylinder(0, 0, 0, 0.46, 0.095, 0.076, 9, wood),
    ...Array.from({ length: 5 }, (_, i) => {
      const r = 0.455 - i * 0.073;
      const z = 0.26 + i * 0.34;
      return [
        ...cylinder(0, 0.008 * i, z, z + 0.58, r, r * 0.17, 10, fir, { phase: i * 0.31 }),
        ...cylinder(0, 0.008 * i, z + 0.167, z + 0.611, r * 0.828, 0.012, 10, snow, {
          phase: i * 0.31,
        }),
        ...Array.from({ length: 10 }, (_, j) => {
          const a = (j * Math.PI) / 5 + i * 0.31;
          return ellipsoid(
            [r * 0.627 * Math.cos(a), 0.008 * i + r * 0.627 * Math.sin(a), z + 0.237],
            [r * 0.214, r * 0.214, 0.052],
            snow,
            8,
          );
        }).flat(),
      ];
    }).flat(),
  ];
}

function candyLamp(): Mesh {
  return [
    ...cylinder(0, 0, 0, 0.127, 0.212, 0.157, 10, stone),
    ...Array.from({ length: 12 }, (_, i) =>
      cylinder(0, 0, 0.12 + i * 0.081, 0.201 + i * 0.081, 0.055, 0.055, 10, i % 2 ? red : snow),
    ).flat(),
    ...lantern(0, 0, 1.09, 0.127, wood, glow('yellow')),
    ...ellipsoid([0, 0, 1.421], [0.129, 0.129, 0.059], snow, 10),
  ];
}

function iceArch(): Mesh {
  return [
    ...[-0.31, 1.31].flatMap((x) => [
      ...steppingBase(x, 0, 0.165, 0.31, deepIce, snow),
      ...square(x, 0, 0.17, 1.02, 0.135, 0.105, ice),
      ...cylinder(x + (x < 0.5 ? -0.06 : 0.06), 0.155, 0.266, 0.9, 0.075, 0.004, 5, deepIce),
    ]),
    ...arch(0.5, 0, 0.96, 0.675, 0.165, 0.34, ice, deepIce),
    ...arch(0.5, 0.004, 0.975, 0.825, 0.045, 0.27, snow, ice),
    ...Array.from({ length: 7 }, (_, i) => {
      const x = -0.02 + i * 0.173;
      const z = 0.98 + Math.sqrt(Math.max(0, 0.675 ** 2 - (x - 0.5) ** 2));
      return icicle(x, 0.145, z, 0.13 + (i % 3) * 0.055, 0.026);
    }).flat(),
  ];
}

function cabin(): Mesh {
  return [
    ...steppingBase(0.5, 0.5, 0.937, 0.925, stone, snow),
    ...box([-0.249, -0.198, 0.175], [1.249, 1.197, 1.206], wood),
    ...Array.from({ length: 8 }, (_, i) => {
      const z = 0.229 + i * 0.134;
      return [-1, 1].flatMap((s) => [
        ...beam(
          [-0.289, 0.5 + s * 0.696, z],
          [1.289, 0.5 + s * 0.696, z],
          0.116,
          i % 2 ? cutWood : wood,
        ),
        ...beam([0.5 + s * 0.741, -0.257, z], [0.5 + s * 0.741, 1.257, z], 0.116, wood),
      ]);
    }).flat(),
    ...snowRoof(0.5, 0.5, 1.218, 0.893, 0.89, 0.755),
    ...box([0.824, 0.788, 1.416], [1.026, 1.007, 1.925], stone),
    ...box([0.799, 0.759, 1.903], [1.052, 1.029, 1.975], snow),
    ...box([0.358, 1.254, 0.178], [0.642, 1.293, 0.983], cutWood),
    ...box([0.4, 1.294, 0.182], [0.6, 1.315, 0.91], wood),
    ...[0.052, 0.952].flatMap((x) => [
      ...box([x - 0.134, 1.254, 0.588], [x + 0.134, 1.294, 0.895], cutWood),
      ...box([x - 0.104, 1.295, 0.615], [x + 0.104, 1.311, 0.868], glow('orange')),
      ...beam([x - 0.104, 1.314, 0.744], [x + 0.104, 1.314, 0.744], 0.025, wood),
      ...beam([x, 1.314, 0.61], [x, 1.314, 0.875], 0.025, wood),
    ]),
  ];
}

function frozenFountain(): Mesh {
  return [
    ...turn(
      0,
      0,
      [
        [0, 0.356, stone],
        [0.09, 0.452, deepIce],
        [0.181, 0.453, snow],
        [0.21, 0.389, ice],
        [0.214, 0.35, deepIce],
      ],
      14,
    ),
    ...cylinder(0, 0, 0.191, 0.823, 0.102, 0.034, 7, ice),
    ...Array.from({ length: 7 }, (_, i) => {
      const a = (i * 2 * Math.PI) / 7;
      const p = (r: number, z: number): Vec3 => [r * Math.cos(a), r * Math.sin(a), z];
      return [
        ...line(
          [p(0.044, 0.61), p(0.155, 0.736), p(0.277, 0.612), p(0.364, 0.222)],
          0.059,
          i % 2 ? ice : snow,
        ),
        ...icicle(0.24 * Math.cos(a), 0.24 * Math.sin(a), 0.628, 0.215 + (i % 3) * 0.048, 0.032),
      ];
    }).flat(),
  ];
}

function sleigh(): Mesh {
  const profile = (y: number): Vec3[] => [
    [-0.372, y, 0.213],
    [-0.382, y, 0.644],
    [-0.234, y, 0.592],
    [0.049, y, 0.337],
    [0.301, y, 0.372],
    [0.407, y, 0.538],
  ];
  return [
    ...[-0.239, 0.239].flatMap((y) => [
      ...line(
        [
          [-0.405, y, 0.045],
          [0.291, y, 0.045],
          [0.416, y, 0.128],
          [0.434, y, 0.273],
          [0.362, y, 0.31],
        ],
        0.054,
        brass,
      ),
      ...[-0.22, 0.184].flatMap((x) => beam([x, y, 0.061], [x + 0.034, y, 0.228], 0.063, wood)),
      ...polygon([...profile(y), [0.361, y, 0.21]], red),
      ...line(profile(y).slice(1), 0.05, brass),
    ]),
    ...loft(profile(-0.239).slice(0, 2), profile(0.239).slice(0, 2), red),
    ...box([-0.328, -0.227, 0.218], [0.388, 0.227, 0.294], wood),
    ...box([-0.251, -0.222, 0.282], [-0.047, 0.221, 0.384], fir),
    ...quad(
      [
        [-0.195, -0.078, 0.393],
        [0.143, -0.078, 0.303],
        [0.143, 0.139, 0.303],
        [-0.195, 0.139, 0.393],
      ],
      snow,
    ),
  ];
}

export const WINTER_MODELS: Readonly<Record<string, () => Mesh>> = {
  'winter-weir-small': gauge,
  'winter-weir-large': spillgate,
  'winter-weir-wall': chaletWall,
  'winter-weir-roof': () => snowRoof(0, 0, 0.136, 0.449, 0.466, 0.74),
  'winter-weir-palace': palace,
  'winter-weir-snowman': snowman,
  'winter-weir-fir': evergreen,
  'winter-weir-lantern': candyLamp,
  'winter-weir-arch': iceArch,
  'winter-weir-cabin': cabin,
  'winter-weir-fountain': frozenFountain,
  'winter-weir-sleigh': sleigh,
};
