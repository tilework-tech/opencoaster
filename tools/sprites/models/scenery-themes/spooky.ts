import {
  beam,
  box,
  cylinder,
  mapMesh,
  polygon,
  quad,
  rotateY,
  rotateZ,
  translateMesh,
} from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { edge, ellipsoid, glow, line, paint, square, turn } from './landmark-mesh';

const slate = paint('animal-slate');
const dark = paint('animal-slate', -1);
const stone = paint('stone');
const lichen = paint('green', -1);
const iron = paint('steel', -1);
const voidBlack = paint('gloom', -1);
const purple = paint('purple');
const bone = paint('animal-ivory', 1);
const wood = paint('animal-chestnut', -1);
const bark = paint('wood', 1);
const orange = paint('orange', 1);
const amber = glow('yellow');
const ghost = glow('green');

function pointedFace(
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  mat: Material,
): Mesh {
  const half = width / 2;
  return polygon(
    [
      [x, y - half, z],
      [x, y + half, z],
      [x, y + half, z + height * 0.62],
      [x, y, z + height],
      [x, y - half, z + height * 0.62],
    ],
    mat,
  );
}

function traceriedWindow(
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  mat: Material,
): Mesh {
  return [
    ...pointedFace(x, y, z - 0.038, width + 0.093, height + 0.113, stone),
    ...pointedFace(x + 0.008, y, z, width, height, voidBlack),
    ...pointedFace(x + 0.016, y, z + 0.042, width * 0.72, height * 0.8, mat),
    ...beam([x + 0.023, y, z + 0.04], [x + 0.023, y, z + height * 0.82], 0.031, iron),
    ...beam(
      [x + 0.022, y - width * 0.39, z + height * 0.48],
      [x + 0.022, y + width * 0.39, z + height * 0.48],
      0.028,
      iron,
    ),
  ];
}

function spire(x: number, y: number, start: number, width: number, height: number): Mesh {
  return [
    ...square(x, y, start, start + height * 0.13, width, width * 1.05, dark),
    ...square(
      x,
      y,
      start + height * 0.13,
      start + height * 0.28,
      width * 1.05,
      width * 0.76,
      purple,
    ),
    ...square(
      x,
      y,
      start + height * 0.28,
      start + height * 0.58,
      width * 0.76,
      width * 0.37,
      purple,
    ),
    ...square(
      x,
      y,
      start + height * 0.58,
      start + height * 0.9,
      width * 0.37,
      width * 0.075,
      purple,
    ),
    ...beam([x, y, start + height * 0.89], [x, y, start + height], width * 0.105, iron),
  ];
}

function crypt(): Mesh {
  const front = (mesh: Mesh): Mesh => rotateZ(mesh, Math.PI / 2);
  const windows = [-0.02, 2.02].flatMap((x) => [
    ...front(traceriedWindow(1.239, -x, 0.65, 0.272, 0.57, amber)),
    ...front(traceriedWindow(1.238, -x, 1.39, 0.205, 0.27, purple)),
  ]);
  return [
    ...box([-0.44, -0.45, 0], [2.44, 1.38, 0.08], dark),
    ...box([-0.37, -0.35, 0.08], [2.37, 1.34, 0.16], stone),
    ...box([0.18, -0.28, 0.16], [1.83, 0.99, 1.46], slate),
    ...box([0.63, 0.37, 0.16], [1.37, 1.238, 1.83], dark),
    ...spire(1, 0.84, 1.8, 0.438, 1.04),
    ...[-0.02, 2.02].flatMap((x) => [
      ...box([x - 0.311, 0.54, 0.16], [x + 0.311, 1.24, 1.75], slate),
      ...box([x - 0.343, 0.49, 1.52], [x + 0.343, 1.3, 1.61], stone),
      ...spire(x, 0.88, 1.72, 0.36, x > 1 ? 0.67 : 0.81),
      ...[0.23, 0.46, 1.03, 1.27].flatMap((z) =>
        box([x - 0.294, 1.23, z], [x - 0.164, 1.257, z + 0.052], stone),
      ),
    ]),
    ...windows,
    ...traceriedWindow(1.834, 0.08, 0.67, 0.36, 0.62, purple),
    ...front(pointedFace(1.249, -1, 0.19, 0.57, 1.06, stone)),
    ...front(pointedFace(1.258, -1, 0.21, 0.44, 0.98, voidBlack)),
    ...front(traceriedWindow(1.25, -1, 1.325, 0.274, 0.34, amber)),
    ...box([0.57, 1.16, 0.08], [1.43, 1.45, 0.18], stone),
    ...box([0.67, 1.22, 0.174], [1.33, 1.37, 0.244], dark),
    ...[0.53, 1.46].flatMap((x) => [
      ...cylinder(x, 1.32, 0.22, 0.64, 0.05, 0.057, 6, iron),
      ...ellipsoid([x, 1.32, 0.67], [0.072, 0.074, 0.09], ghost, 8),
    ]),
    ...box([0.23, -0.31, 1.43], [1.78, 0.52, 1.51], dark),
    ...quad(
      [
        [0.22, -0.32, 1.51],
        [1.79, -0.32, 1.51],
        [1.79, 0.11, 1.98],
        [0.22, 0.11, 1.98],
      ],
      purple,
    ),
    ...quad(
      [
        [0.22, 0.11, 1.98],
        [1.79, 0.11, 1.98],
        [1.79, 0.54, 1.51],
        [0.22, 0.54, 1.51],
      ],
      purple,
    ),
    ...polygon(
      [
        [1.79, -0.32, 1.51],
        [1.79, 0.11, 1.98],
        [1.79, 0.54, 1.51],
      ],
      slate,
    ),
    ...polygon(
      [
        [0.22, -0.32, 1.51],
        [0.22, 0.11, 1.98],
        [0.22, 0.54, 1.51],
      ],
      slate,
    ),
  ];
}

function pumpkin(): Mesh {
  const ribbed = Array.from({ length: 12 }, (_, rib) => {
    const angle = (rib / 12) * Math.PI * 2;
    return rotateZ(
      ellipsoid([0.213, 0, 0.545], [0.244, 0.174, 0.434], rib % 2 ? orange : paint('orange'), 9),
      angle,
    );
  }).flat();
  // Project the cuts across the front ribs, retaining their shadow edge.
  const face = (points: readonly (readonly [number, number])[], mat: Material): Mesh =>
    polygon(
      points.map(([y, z]): Vec3 => [0.485 - y * y * 1.08 - (z - 0.55) ** 2 * 1.06, y, z]),
      mat,
    );
  return [
    ...ellipsoid([0, 0, 0.517], [0.39, 0.394, 0.455], orange),
    ...ribbed,
    ...line(
      [
        [0, 0, 0.918],
        [0.012, -0.007, 1.05],
        [-0.12, -0.039, 1.18],
      ],
      0.126,
      lichen,
    ),
    ...face(
      [
        [-0.32, 0.51],
        [-0.172, 0.74],
        [-0.073, 0.548],
      ],
      voidBlack,
    ),
    ...face(
      [
        [0.065, 0.543],
        [0.164, 0.747],
        [0.318, 0.517],
      ],
      voidBlack,
    ),
    ...face(
      [
        [-0.283, 0.54],
        [-0.173, 0.684],
        [-0.109, 0.558],
      ],
      amber,
    ),
    ...face(
      [
        [0.103, 0.56],
        [0.167, 0.691],
        [0.279, 0.544],
      ],
      amber,
    ),
    ...face(
      [
        [-0.3, 0.434],
        [-0.021, 0.395],
        [0.305, 0.437],
        [0.216, 0.262],
        [-0.215, 0.262],
      ],
      voidBlack,
    ),
    ...face(
      [
        [-0.247, 0.4],
        [0.244, 0.406],
        [0.175, 0.307],
        [-0.183, 0.3],
      ],
      amber,
    ),
    ...face(
      [
        [-0.09, 0.409],
        [-0.021, 0.408],
        [-0.03, 0.333],
        [-0.093, 0.333],
      ],
      voidBlack,
    ),
    ...face(
      [
        [0.082, 0.3],
        [0.154, 0.308],
        [0.152, 0.366],
        [0.097, 0.368],
      ],
      voidBlack,
    ),
  ];
}

function deadTree(): Mesh {
  const branches: readonly (readonly Vec3[])[] = [
    [
      [0.01, 0, 0.77],
      [0.2, -0.24, 1.09],
      [0.307, -0.3, 1.49],
      [0.391, -0.19, 1.64],
    ],
    [
      [-0.16, 0.02, 1.09],
      [-0.38, 0.28, 1.32],
      [-0.41, 0.29, 1.71],
      [-0.3, 0.36, 1.85],
    ],
    [
      [-0.2, -0.06, 1.33],
      [-0.27, -0.35, 1.66],
      [-0.12, -0.42, 1.87],
    ],
    [
      [-0.14, 0.06, 1.59],
      [0.07, 0.21, 1.88],
      [0.12, 0.125, 2.11],
    ],
    [
      [0.283, -0.29, 1.4],
      [0.38, -0.4, 1.45],
    ],
    [
      [-0.398, 0.293, 1.57],
      [-0.471, 0.067, 1.7],
    ],
    [
      [0.04, 0.189, 1.85],
      [0.14, 0.39, 1.92],
    ],
  ];
  return [
    ...line(
      [
        [0.035, 0, 0.07],
        [0.11, 0.015, 0.49],
        [-0.14, 0.047, 1.19],
        [-0.11, 0.04, 1.63],
      ],
      0.21,
      wood,
    ),
    ...line(
      [
        [0.108, 0.065, 0.22],
        [0.173, 0.045, 0.53],
        [-0.059, 0.088, 1.12],
      ],
      0.073,
      bark,
    ),
    ...branches.flatMap((points, branch) =>
      points
        .slice(1)
        .flatMap((end, i) =>
          beam(
            points[i]!,
            end,
            0.085 / (1 + i * 0.78 + (branch > 3 ? 0.8 : 0)),
            branch % 2 ? bark : wood,
          ),
        ),
    ),
    ...[
      [0.42, -0.07],
      [-0.37, 0.08],
      [0.03, 0.405],
      [-0.16, -0.37],
    ].flatMap(([x, y]) =>
      line(
        [
          [0.04, 0, 0.22],
          [x * 0.6, y * 0.72, 0.08],
          [x, y, 0.024],
        ],
        0.069,
        wood,
      ),
    ),
  ];
}

function gargoyle(): Mesh {
  return [
    ...square(0, 0, 0, 0.115, 0.32, 0.31, stone),
    ...square(0, 0, 0.115, 0.78, 0.237, 0.202, dark),
    ...square(0, 0, 0.78, 0.9, 0.273, 0.289, slate),
    ...ellipsoid([-0.035, 0, 1.04], [0.21, 0.195, 0.212], slate),
    ...ellipsoid([0.087, 0, 1.245], [0.158, 0.144, 0.161], stone),
    ...ellipsoid([0.197, 0, 1.174], [0.109, 0.095, 0.071], slate),
    ...[-1, 1].flatMap((side) => [
      ...polygon(
        [
          [-0.15, side * 0.094, 1.075],
          [-0.235, side * 0.39, 1.503],
          [-0.274, side * 0.455, 1.21],
          [-0.202, side * 0.376, 1.245],
          [-0.134, side * 0.164, 0.985],
        ],
        slate,
      ),
      ...line(
        [
          [-0.139, side * 0.096, 1.035],
          [-0.227, side * 0.39, 1.503],
          [-0.268, side * 0.453, 1.21],
        ],
        0.033,
        stone,
      ),
      ...line(
        [
          [0.028, side * 0.09, 1.321],
          [0.012, side * 0.124, 1.47],
          [0.085, side * 0.117, 1.515],
        ],
        0.051,
        stone,
      ),
      ...ellipsoid([0.21, side * 0.087, 1.267], [0.022, 0.033, 0.026], ghost, 8),
      ...ellipsoid([0.13, side * 0.147, 0.928], [0.123, 0.078, 0.076], stone, 8),
    ]),
  ];
}

function ironwork(gate: boolean): Mesh {
  const top = (y: number): number => (gate ? 0.84 + 0.35 * (1 - Math.abs(y) / 0.48) : 0.71);
  return [
    ...[-0.448, 0.448].flatMap((y) => [
      ...edge(y - 0.047, y + 0.047, 0, 0.83, slate),
      ...square(0.417, y, 0.83, 0.946, 0.05, 0, stone),
    ]),
    ...edge(-0.425, 0.425, 0.18, 0.22, iron),
    ...Array.from({ length: 9 }, (_, i) => {
      const y = (i - 4) * 0.092;
      return [
        ...edge(y - 0.015, y + 0.015, 0.135, top(y), iron),
        ...square(0.425, y, top(y) - 0.01, top(y) + 0.082, 0.026, 0, stone),
        ...beam(
          [0.429, y, top(y) - 0.154],
          [0.429, y + 0.091, top(y + 0.091) - 0.154],
          0.024,
          iron,
        ),
      ];
    }).flat(),
    ...[-0.227, 0.227].flatMap((y) =>
      line(
        [
          [0.452, y - 0.089, 0.42],
          [0.452, y, 0.57],
          [0.452, y + 0.089, 0.42],
          [0.452, y, 0.27],
          [0.452, y - 0.089, 0.42],
        ],
        0.025,
        stone,
      ),
    ),
    ...(gate ? skull(0.445, 0, 1.051, 0.34) : []),
  ];
}

function skull(x: number, y: number, z: number, size: number): Mesh {
  const p = (dx: number, dy: number, dz: number): Vec3 => [
    x + dx * size,
    y + dy * size,
    z + dz * size,
  ];
  return [
    ...ellipsoid(p(-0.055, 0, 0.29), [0.216 * size, 0.222 * size, 0.24 * size], bone),
    ...box(p(0.001, -0.134, 0), p(0.174, 0.134, 0.23), bone),
    ...[-0.097, 0.097].flatMap((side) =>
      ellipsoid(p(0.145, side, 0.267), [0.038 * size, 0.069 * size, 0.076 * size], voidBlack, 8),
    ),
    ...polygon([p(0.183, -0.04, 0.16), p(0.183, 0.04, 0.16), p(0.183, 0, 0.225)], voidBlack),
    ...[-0.082, -0.029, 0.029, 0.082].flatMap((dy) =>
      beam(p(0.181, dy, 0.03), p(0.181, dy, 0.1), size * 0.016, dark),
    ),
  ];
}

function grave(x: number, y: number, width: number, height: number, tilt: number): Mesh {
  const face = traceriedWindow(0.062, 0, 0.09, width * 0.66, height - 0.16, slate);
  const stonework = [
    ...box([-0.086, -width / 2, 0], [0.063, width / 2, height * 0.69], stone),
    ...pointedFace(0.058, 0, height * 0.31, width, height * 0.69, stone),
    ...face,
  ];
  return translateMesh(rotateY(stonework, tilt, 0, 0), x, y, 0);
}

function witchfire(): Mesh {
  return [
    ...turn(0, 0, [
      [0.12, 0.18, iron],
      [0.23, 0.295, dark],
      [0.38, 0.345, iron],
      [0.47, 0.309, iron],
      [0.49, 0.363, slate],
      [0.56, 0.363, iron],
      [0.56, 0.275, dark],
      [0.507, 0.271, ghost],
    ]),
    ...[0, 2.09, 4.19].flatMap((a) => [
      ...beam(
        [Math.cos(a) * 0.24, Math.sin(a) * 0.24, 0],
        [Math.cos(a) * 0.22, Math.sin(a) * 0.22, 0.26],
        0.08,
        iron,
      ),
      ...ellipsoid(
        [Math.cos(a) * 0.14, Math.sin(a) * 0.14, 0.073],
        [0.095, 0.086, 0.07],
        purple,
        8,
      ),
    ]),
    ...[
      [-0.093, 0.047, 0.6],
      [0.151, -0.034, 0.68],
      [0.026, 0.119, 0.74],
      [-0.053, -0.116, 0.88],
    ].flatMap(([x, y, z], i) =>
      ellipsoid(
        [x, y, z],
        [0.066 - i * 0.009, 0.066 - i * 0.009, 0.055],
        i % 2 ? ghost : glow('grass'),
        8,
      ),
    ),
  ];
}

function lantern(): Mesh {
  return [
    ...square(0, 0, 0, 0.09, 0.27, 0.26, slate),
    ...cylinder(0, 0, 0.09, 0.41, 0.079, 0.052, 8, iron),
    ...square(0, 0, 0.38, 0.46, 0.193, 0.198, iron),
    ...ellipsoid([0.012, 0.006, 0.616], [0.161, 0.154, 0.177], ghost),
    ...[-0.143, 0.143].flatMap((x) =>
      [-0.143, 0.143].flatMap((y) => beam([x, y, 0.43], [x * 0.86, y * 0.86, 0.784], 0.037, iron)),
    ),
    ...square(0, 0, 0.778, 0.833, 0.187, 0.19, iron),
    ...square(0, 0, 0.833, 0.976, 0.186, 0, iron),
    ...[-0.055, 0.055].flatMap((y) =>
      ellipsoid([0.157, y, 0.658], [0.017, 0.027, 0.04], voidBlack, 8),
    ),
  ];
}

function cobwebArch(): Mesh {
  const support: readonly Vec3[] = [
    [-0.26, 0, 0.11],
    [-0.26, 0, 0.85],
    [-0.035, 0, 1.16],
    [0.5, 0, 1.54],
    [1.035, 0, 1.16],
    [1.26, 0, 0.85],
    [1.26, 0, 0.11],
  ];
  const hinge: Vec3 = [1.196, 0.12, 1.199];
  const spokes: Vec3[] = [
    [0.59, 0.12, 1.51],
    [0.664, 0.12, 1.182],
    [0.849, 0.12, 0.992],
    [1.08, 0.12, 0.854],
    [1.24, 0.12, 0.73],
  ];
  return [
    ...[-0.26, 1.26].flatMap((x) => box([x - 0.17, -0.34, 0], [x + 0.17, 0.34, 0.095], dark)),
    ...line(support, 0.215, slate),
    ...line(
      support.map(([x, , z]) => [x, 0.112, z]),
      0.051,
      stone,
    ),
    ...spokes.flatMap((point) => beam(hinge, point, 0.016, bone)),
    ...[0.26, 0.52, 0.79].flatMap((f) =>
      line(
        spokes.map(([x, y, z]) => [
          hinge[0] + (x - hinge[0]) * f,
          y,
          hinge[2] + (z - hinge[2]) * f,
        ]),
        0.015,
        bone,
      ),
    ),
  ];
}

function cage(): Mesh {
  return [
    ...square(0.026, -0.21, 0, 0.12, 0.21, 0.183, stone),
    ...line(
      [
        [0, -0.24, 0.1],
        [-0.03, -0.24, 1.16],
        [0, -0.04, 1.35],
        [0.026, 0.244, 1.31],
        [0.03, 0.27, 1.16],
      ],
      0.07,
      iron,
    ),
    ...beam([0.03, 0.27, 1.18], [0.03, 0.27, 1.02], 0.028, iron),
    ...turn(
      0.03,
      0.27,
      [
        [0.48, 0.175, iron],
        [0.53, 0.174, stone],
      ],
      8,
    ),
    ...turn(
      0.03,
      0.27,
      [
        [0.902, 0.163, iron],
        [1.04, 0.021, iron],
      ],
      8,
    ),
    ...Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * Math.PI * 2;
      const x = 0.03 + Math.cos(a) * 0.16;
      const y = 0.27 + Math.sin(a) * 0.16;
      return beam([x, y, 0.529], [x, y, 0.908], 0.022, iron);
    }).flat(),
    ...ellipsoid([0.02, 0.24, 0.65], [0.092, 0.081, 0.114], dark, 8),
    ...ellipsoid([0.091, 0.27, 0.756], [0.065, 0.053, 0.062], dark, 8),
    ...beam([0.13, 0.264, 0.745], [0.2, 0.272, 0.732], 0.031, bone),
    ...box([0.025, -0.32, 0.74], [0.073, 0.019, 0.916], wood),
    ...beam([0.076, -0.289, 0.853], [0.076, -0.012, 0.853], 0.025, bone),
  ];
}

export const SPOOKY_MODELS: Readonly<Record<string, () => Mesh>> = {
  'copper-garden-small': lantern,
  'copper-garden-large': () => [
    ...box([-0.42, -0.42, 0], [1.42, 1.42, 0.105], stone),
    ...box([0.08, 0.12, 0.102], [0.83, 0.89, 0.24], dark),
    ...box([0.201, 0.303, 0.213], [0.646, 0.704, 1.15], slate),
    ...spire(0.404, 0.501, 1.05, 0.361, 0.56),
    ...traceriedWindow(0.651, 0.5, 0.34, 0.17, 0.37, purple),
    ...mapMesh(cylinder(0, 0, 0, 0.053, 0.235, 0.235, 12, bone), ([x, y, z]) => [
      0.62 + z,
      0.5 + x,
      1.005 + y,
    ]),
    ...line(
      [
        [0.685, 0.561, 0.877],
        [0.685, 0.5, 1.005],
        [0.685, 0.409, 1.103],
      ],
      0.035,
      iron,
    ),
    ...translateMesh(lantern(), 1.12, -0.12, 0.105),
    ...translateMesh(lantern(), 1.12, 1.12, 0.105),
  ],
  'copper-garden-wall': () => [
    ...edge(-0.49, 0.49, 0, 0.87, slate),
    ...edge(-0.49, 0.49, 0.03, 0.115, dark),
    ...edge(-0.49, 0.49, 0.829, 0.918, stone),
    ...traceriedWindow(0.474, -0.22, 0.23, 0.234, 0.48, purple),
    ...traceriedWindow(0.474, 0.22, 0.23, 0.234, 0.48, purple),
  ],
  'copper-garden-roof': () => [
    ...spire(0, 0, 0, 0.464, 0.93),
    ...[-0.332, 0.332].flatMap((x) =>
      [-0.332, 0.332].flatMap((y) => spire(x, y, 0.105, 0.078, 0.42)),
    ),
  ],
  'copper-garden-crypt': crypt,
  'copper-garden-pumpkin': pumpkin,
  'copper-garden-dead-tree': deadTree,
  'copper-garden-gargoyle': gargoyle,
  'copper-garden-gate': () => ironwork(true),
  'copper-garden-fence': () => ironwork(false),
  'copper-garden-graves': () => [
    ...cylinder(0, 0, 0, 0.068, 0.413, 0.389, 10, lichen),
    ...grave(-0.21, 0.165, 0.32, 0.75, -0.25),
    ...grave(0.173, -0.233, 0.256, 0.57, 0.21),
    ...beam([0.185, 0.191, 0.065], [0.169, 0.193, 0.472], 0.075, bone),
    ...beam([0.178, 0.063, 0.338], [0.178, 0.299, 0.333], 0.062, bone),
    ...box([0.295, 0.08, 0.052], [0.392, 0.29, 0.11], stone),
  ],
  'copper-garden-skulls': () => [
    ...square(0, 0, 0, 0.12, 0.286, 0.26, dark),
    ...skull(0.09, -0.145, 0.12, 0.69),
    ...skull(0.051, 0.16, 0.14, 0.74),
    ...skull(-0.055, -0.009, 0.48, 0.94),
    ...box([-0.173, -0.098, 0.31], [-0.062, 0.124, 0.506], slate),
  ],
  'copper-garden-cauldron': witchfire,
  'copper-garden-web-arch': cobwebArch,
  'copper-garden-cage': cage,
};
