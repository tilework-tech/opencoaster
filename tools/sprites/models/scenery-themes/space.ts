import {
  beam,
  box,
  cylinder,
  mapMesh,
  polygon,
  rotateX,
  rotateY,
  rotateZ,
  translateMesh,
} from '../../mesh';
import type { Mesh, Vec3 } from '../../mesh';
import { edge, ellipsoid, glow, line, paint, square, turn } from './landmark-mesh';

const alloy = paint('steel', 1);
const gunmetal = paint('animal-slate', -1);
const hull = paint('white');
const marking = paint('red', 1);
const hazard = paint('yellow', 1);
const orange = paint('orange', 1);
const cyan = glow('signal');
const blue = paint('blue', 1);
const violet = paint('purple');
const quartz = paint('foam', 1);
const ionGlass = paint('signal', 1);
const glass = paint('glass', 1);

function launchpad(): Mesh {
  const bodyX = 0.71;
  const bodyY = 0.7;
  const fin: Mesh = polygon(
    [
      [0.245, 0, 0.36],
      [0.53, 0, 0.27],
      [0.43, 0, 0.91],
      [0.219, 0, 1.38],
    ],
    marking,
  );
  const serviceTower: Mesh = [
    ...[-0.35, 0.04].flatMap((x) =>
      [-0.32, -0.02].flatMap((y) => beam([x, y, 0.1], [x, y, 2.72], 0.045, alloy)),
    ),
    ...Array.from({ length: 6 }, (_, level) => {
      const base = 0.12 + level * 0.43;
      return [
        ...beam([-0.35, -0.32, base], [0.04, -0.32, base], 0.04, gunmetal),
        ...beam([-0.35, -0.32, base], [0.04, -0.32, base + 0.42], 0.036, orange),
        ...beam([-0.35, -0.02, base], [0.04, -0.02, base + 0.42], 0.036, alloy),
      ];
    }).flat(),
    ...box([-0.36, -0.32, 2.77], [0.51, 0.095, 2.84], alloy),
    ...beam([-0.36, -0.31, 2.906], [0.51, -0.31, 2.906], 0.024, orange),
    ...beam([0.51, -0.31, 2.906], [0.51, 0.095, 2.906], 0.024, orange),
  ];
  return [
    ...box([-0.45, -0.45, 0], [1.45, 1.45, 0.1], gunmetal),
    ...square(bodyX, bodyY, 0.1, 0.2, 0.62, 0.54, alloy),
    ...turn(
      bodyX,
      bodyY,
      [
        [0.2, 0.29, alloy],
        [0.27, 0.29, gunmetal],
        [0.58, 0.215, alloy],
        [0.71, 0.254, marking],
        [1.02, 0.258, hull],
        [1.26, 0.254, marking],
        [2.41, 0.254, hull],
        [2.46, 0.255, marking],
        [2.7, 0.239, hull],
        [2.97, 0.196, hull],
        [3.24, 0.118, marking],
        [3.58, 0.012, marking],
      ],
      16,
    ),
    ...[0, 1, 2, 3].flatMap((i) =>
      mapMesh(rotateZ(fin, (i / 4) * Math.PI * 2), ([x, y, z]) => [x + bodyX, y + bodyY, z]),
    ),
    ...ellipsoid([bodyX + 0.242, bodyY, 2.39], [0.053, 0.095, 0.115], glass),
    ...ellipsoid([bodyX + 0.27, bodyY + 0.018, 2.42], [0.027, 0.043, 0.047], cyan, 8),
    ...translateMesh(serviceTower, 0, 0.72, 0),
    ...[-0.33, -0.06, 0.23, 0.5].flatMap((x) =>
      box([x, 1.33, 0.101], [x + 0.12, 1.43, 0.113], hazard),
    ),
  ];
}

function saucer(): Mesh {
  return [
    ...turn(
      0.5,
      0.5,
      [
        [0.25, 0.29, gunmetal],
        [0.39, 0.59, gunmetal],
        [0.52, 0.92, alloy],
        [0.58, 0.96, hull],
        [0.66, 0.96, violet],
        [0.8, 0.73, alloy],
        [0.94, 0.39, hull],
        [1.17, 0.31, violet],
        [1.3, 0.15, glass],
        [1.33, 0, quartz],
      ],
      20,
    ),
    ...Array.from({ length: 10 }, (_, i) => {
      const angle = (i / 10) * Math.PI * 2;
      return ellipsoid(
        [0.5 + Math.cos(angle) * 0.89, 0.5 + Math.sin(angle) * 0.89, 0.683],
        [0.065, 0.065, 0.06],
        i % 2 ? cyan : glow('pink'),
        8,
      );
    }).flat(),
    ...[0.38, 2.5, 4.6].flatMap((angle) => {
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      return [
        ...line(
          [
            [0.5 + dx * 0.4, 0.5 + dy * 0.4, 0.46],
            [0.5 + dx * 0.624, 0.5 + dy * 0.624, 0.24],
            [0.5 + dx * 0.65, 0.5 + dy * 0.65, 0.065],
          ],
          0.07,
          gunmetal,
        ),
        ...cylinder(0.5 + dx * 0.65, 0.5 + dy * 0.65, 0, 0.066, 0.112, 0.094, 8, alloy),
      ];
    }),
  ];
}

function biodome(): Mesh {
  const sectors = 10;
  const rings = Array.from({ length: 4 }, (_, ring) => {
    const angle = (ring * Math.PI) / 8;
    return Array.from({ length: sectors }, (_, sector): Vec3 => {
      const heading = ((sector + (ring % 2) / 2) / sectors) * Math.PI * 2;
      return [
        0.5 + Math.cos(heading) * Math.cos(angle) * 0.88,
        0.5 + Math.sin(heading) * Math.cos(angle) * 0.88,
        0.24 + Math.sin(angle) * 1.06,
      ];
    });
  });
  const dome = rings.flatMap((ring, band) =>
    ring.flatMap((a, i) => {
      const b = ring[(i + 1) % sectors]!;
      const upper = rings[band + 1];
      const c = upper?.[(i + (band % 2)) % sectors] ?? [0.5, 0.5, 1.3];
      const top = [a, b, c] as const;
      const mesh = [
        ...polygon(top, (i + band) % 3 === 0 ? quartz : i % 2 ? glass : blue),
        ...line([a, b, c, a], 0.028, hull),
      ];
      if (!upper) return mesh;
      const d = upper[(i + (band % 2) + 1) % sectors]!;
      return [...mesh, ...polygon([b, d, c], (i + band) % 3 === 1 ? quartz : glass)];
    }),
  );
  return [
    ...box([-0.45, -0.45, 0], [1.45, 1.45, 0.1], gunmetal),
    ...turn(
      0.5,
      0.5,
      [
        [0.1, 0.94, gunmetal],
        [0.18, 0.94, hull],
        [0.24, 0.88, alloy],
      ],
      sectors,
    ),
    ...dome,
    ...box([1.09, 0.24, 0.095], [1.44, 0.76, 0.36], hull),
    ...box([1.405, 0.31, 0.105], [1.455, 0.69, 0.323], glass),
    ...box([1.445, 0.36, 0.29], [1.468, 0.64, 0.321], cyan),
    ...[-0.21, 1.19].flatMap((y) =>
      ellipsoid([1.13, y, 0.145], [0.12, 0.135, 0.13], paint('green', 1)),
    ),
  ];
}

function radar(): Mesh {
  const reflector = turn(
    0,
    0,
    [
      [0.98, 0.0, alloy],
      [1.03, 0.2, alloy],
      [1.14, 0.33, hull],
      [1.24, 0.42, hull],
      [1.27, 0.412, blue],
      [1.27, 0.387, hull],
      [1.17, 0.311, alloy],
      [1.075, 0.18, hull],
      [1.025, 0.0, hull],
    ],
    16,
  );
  const feed = [
    ...ellipsoid([0, 0, 1.42], [0.08, 0.08, 0.075], cyan, 8),
    ...[0, 2.09, 4.19].flatMap((a) =>
      beam([Math.cos(a) * 0.36, Math.sin(a) * 0.36, 1.2], [0, 0, 1.42], 0.028, gunmetal),
    ),
  ];
  return [
    ...square(0, 0, 0, 0.14, 0.38, 0.33, gunmetal),
    ...[-0.2, 0.2].flatMap((x) =>
      [-0.2, 0.2].flatMap((y) => beam([x, y, 0.14], [x * 0.31, y * 0.31, 1.1], 0.058, alloy)),
    ),
    ...beam([-0.163, 0.167, 0.21], [0.092, 0.093, 0.73], 0.037, marking),
    ...rotateY([...reflector, ...feed], 0.67, 0, 1.08),
  ];
}

function rover(): Mesh {
  const wheel = rotateX(
    turn(
      0,
      0,
      [
        [-0.065, 0.112, gunmetal],
        [-0.042, 0.152, gunmetal],
        [0.041, 0.152, gunmetal],
        [0.064, 0.117, gunmetal],
        [0.066, 0.071, alloy],
      ],
      10,
    ),
    Math.PI / 2,
    0,
    0,
  );
  return [
    ...box([-0.35, -0.27, 0.13], [0.34, 0.27, 0.235], alloy),
    ...box([-0.32, -0.235, 0.235], [0.29, 0.235, 0.335], hazard),
    ...[-0.318, 0, 0.315].flatMap((x) =>
      [-0.34, 0.34].flatMap((y) => mapMesh(wheel, ([px, py, pz]) => [px + x, py + y, pz + 0.153])),
    ),
    ...beam([0.174, -0.13, 0.32], [0.192, -0.12, 0.64], 0.049, alloy),
    ...box([0.137, -0.203, 0.59], [0.308, -0.031, 0.697], hull),
    ...box([0.3, -0.172, 0.607], [0.322, -0.063, 0.675], glass),
    ...box([-0.422, -0.203, 0.31], [-0.132, 0.203, 0.353], blue),
    ...[-0.14, 0, 0.14].flatMap((y) => beam([-0.417, y, 0.352], [-0.135, y, 0.352], 0.013, cyan)),
  ];
}

function crystal(x: number, y: number, radius: number, height: number, lean: number): Mesh {
  const form = turn(
    0,
    0,
    [
      [0.06, radius * 0.78, blue],
      [height * 0.8, radius, ionGlass],
      [height, 0, cyan],
    ],
    5,
  );
  return mapMesh(form, ([px, py, pz]) => [x + px + pz * lean, y + py, pz]);
}

function crystalCluster(): Mesh {
  return [
    ...cylinder(0, 0, 0, 0.12, 0.41, 0.34, 9, gunmetal),
    ...crystal(0.02, -0.02, 0.13, 0.98, 0.065),
    ...crystal(0.15, 0.14, 0.116, 0.68, 0.18),
    ...crystal(-0.18, 0.13, 0.094, 0.57, -0.135),
    ...crystal(0.035, -0.25, 0.07, 0.4, 0.035),
    ...crystal(-0.17, -0.12, 0.074, 0.48, -0.08),
  ];
}

function monolith(): Mesh {
  return [
    ...square(0, 0, 0, 0.095, 0.32, 0.27, alloy),
    ...box([-0.15, -0.27, 0.08], [0.13, 0.27, 1.67], gunmetal),
    ...polygon(
      [
        [-0.15, -0.27, 1.67],
        [-0.15, 0.27, 1.67],
        [0.07, 0.17, 1.93],
        [0.09, -0.21, 1.82],
      ],
      alloy,
    ),
    ...polygon(
      [
        [0.13, -0.27, 1.67],
        [0.13, 0.27, 1.67],
        [0.07, 0.17, 1.93],
        [0.09, -0.21, 1.82],
      ],
      gunmetal,
    ),
    ...line(
      [
        [0.14, -0.05, 0.2],
        [0.14, 0.11, 0.56],
        [0.14, -0.1, 0.92],
        [0.14, 0.055, 1.29],
        [0.14, -0.04, 1.62],
      ],
      0.055,
      glow('pink'),
    ),
    ...ellipsoid([0.14, 0.055, 1.29], [0.04, 0.065, 0.07], cyan, 8),
  ];
}

function airlock(): Mesh {
  return [
    ...edge(-0.49, 0.49, 0, 1.03, gunmetal),
    ...edge(-0.49, 0.49, 0.98, 1.11, hull),
    ...mapMesh(
      turn(
        0,
        0,
        [
          [0, 0.405, alloy],
          [0.025, 0.378, hull],
          [0.046, 0.296, gunmetal],
          [0.049, 0.244, alloy],
        ],
        12,
      ),
      ([x, y, z]) => [0.454 + z, y, 0.53 + x],
    ),
    ...beam([0.507, 0, 0.307], [0.507, 0, 0.757], 0.027, gunmetal),
    ...beam([0.513, -0.087, 0.55], [0.513, 0.087, 0.55], 0.039, cyan),
    ...[-0.438, 0.438].flatMap((y) =>
      [0.12, 0.3, 0.7, 0.9].flatMap((z) =>
        beam([0.475, y - 0.03, z], [0.474, y + 0.03, z + 0.056], 0.03, hazard),
      ),
    ),
  ];
}

function bulkhead(): Mesh {
  return [
    ...edge(-0.49, 0.49, 0, 1.08, gunmetal),
    ...edge(-0.49, 0.49, 0.06, 0.18, alloy),
    ...edge(-0.49, 0.49, 1.015, 1.13, alloy),
    ...[-0.32, 0, 0.32].flatMap((y) => [
      ...polygon(
        [
          [0.479, y - 0.139, 0.19],
          [0.479, y + 0.139, 0.19],
          [0.479, y + 0.115, 0.43],
          [0.479, y - 0.113, 0.55],
        ],
        hull,
      ),
      ...polygon(
        [
          [0.48, y - 0.13, 0.64],
          [0.48, y + 0.13, 0.52],
          [0.48, y + 0.135, 0.987],
          [0.48, y - 0.135, 0.987],
        ],
        alloy,
      ),
      ...beam([0.486, y - 0.11, 0.573], [0.486, y + 0.11, 0.47], 0.031, cyan),
    ]),
  ];
}

function cargoPod(): Mesh {
  return [
    ...box([-0.38, -0.28, 0], [0.38, 0.28, 0.086], gunmetal),
    ...ellipsoid([0, 0, 0.354], [0.43, 0.29, 0.27], orange),
    ...[-0.285, 0.25].flatMap((x) =>
      mapMesh(
        cylinder(0, 0, -0.046, 0.044, 0.23, 0.23, 8, hull, { capTop: false }),
        ([px, py, pz]) => [x + pz, py * 1.18, 0.343 + px],
      ),
    ),
    ...box([-0.163, 0.244, 0.26], [0.165, 0.304, 0.47], gunmetal),
    ...box([-0.12, 0.299, 0.314], [0.12, 0.318, 0.421], cyan),
    ...[-0.075, 0, 0.075].flatMap((x) => box([x, 0.316, 0.314], [x + 0.014, 0.329, 0.42], alloy)),
  ];
}

function transitArch(): Mesh {
  const arch = (y: number): readonly Vec3[] => [
    [-0.27, y, 0.08],
    [-0.27, y, 1.07],
    [0.02, y, 1.6],
    [0.98, y, 1.6],
    [1.27, y, 1.07],
    [1.27, y, 0.08],
  ];
  return [
    ...[-0.27, 1.27].flatMap((x) => box([x - 0.17, -0.39, 0], [x + 0.17, 0.39, 0.075], gunmetal)),
    ...line(arch(0), 0.255, alloy),
    ...line(arch(-0.143), 0.047, cyan),
    ...line(arch(0.143), 0.047, cyan),
    ...[-0.295, 1.302].flatMap((x) => square(x, 0, 0.075, 0.26, 0.14, 0.126, marking)),
    ...box([0.26, -0.21, 1.56], [0.74, 0.21, 1.77], gunmetal),
    ...box([0.32, -0.22, 1.62], [0.68, -0.207, 1.69], cyan),
  ];
}

export const SPACE_MODELS: Readonly<Record<string, () => Mesh>> = {
  'moonseed-station-small': () => [
    ...square(0, 0, 0, 0.09, 0.32, 0.3, gunmetal),
    ...turn(
      0,
      0,
      [
        [0.09, 0.24, alloy],
        [0.36, 0.15, alloy],
        [0.4, 0.14, cyan],
        [0.78, 0.14, cyan],
        [0.82, 0.235, violet],
        [1.03, 0.205, cyan],
        [1.14, 0.08, hull],
      ],
      9,
    ),
    ...[0, 2.09, 4.19].flatMap((angle) =>
      rotateZ(
        polygon(
          [
            [0.27, 0, 0.09],
            [0.3, 0, 0.61],
            [0.16, 0, 0.91],
            [0.14, 0, 0.09],
          ],
          hull,
        ),
        angle,
      ),
    ),
  ],
  'moonseed-station-large': biodome,
  'moonseed-station-wall': bulkhead,
  'moonseed-station-roof': () => [
    ...turn(
      0,
      0,
      [
        [0, 0.47, gunmetal],
        [0.13, 0.47, alloy],
        [0.25, 0.41, hull],
        [0.38, 0.245, alloy],
        [0.42, 0.223, violet],
        [0.48, 0.155, cyan],
      ],
      6,
    ),
    ...[0, 2.09, 4.19].flatMap((angle) =>
      rotateZ(box([0.205, -0.035, 0.207], [0.425, 0.035, 0.322], gunmetal), angle),
    ),
  ],
  'moonseed-station-rocket': launchpad,
  'moonseed-station-saucer': saucer,
  'moonseed-station-radar': radar,
  'moonseed-station-rover': rover,
  'moonseed-station-crystal': crystalCluster,
  'moonseed-station-monolith': monolith,
  'moonseed-station-airlock': airlock,
  'moonseed-station-crate': cargoPod,
  'moonseed-station-arch': transitArch,
  'moonseed-station-crater': () => [
    ...turn(
      0,
      0,
      [
        [0, 0.471, gunmetal],
        [0.08, 0.41, alloy],
        [0.17, 0.319, gunmetal],
        [0.08, 0.24, gunmetal],
        [0.04, 0.19, glass],
      ],
      11,
    ),
    ...ellipsoid([-0.075, 0.025, 0.091], [0.14, 0.152, 0.089], alloy, 7),
    ...crystal(0.084, -0.079, 0.049, 0.161, 0.12),
    ...ellipsoid([-0.19, 0.31, 0.03], [0.084, 0.057, 0.051], alloy, 7),
  ],
};
