import { beam, box, cylinder, loft, polygon, quad, rotateX } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { edge, ellipsoid, glow, line, paint, turn } from './landmark-mesh';
import { arch, lantern, leaf, steppingBase } from './park-mesh';

const slate = { ...paint('stone', -1), finish: 'masonry' } as const;
const stone = { ...paint('paving'), finish: 'masonry' } as const;
const white = paint('animal-ivory', 1);
const foam = paint('foam', 1);
const teal = { ...paint('signal'), finish: 'glass' } as const;
const blue = paint('blue', -1);
const kelp = paint('green');
const lime = paint('grass', 1);
const rose = paint('pink', 1);
const vermilion = paint('red', 1);
const orange = paint('orange', 1);
const bronze = { ...paint('animal-gold'), finish: 'metal' } as const;
const iron = { ...paint('animal-slate', -1), finish: 'metal' } as const;
const driftwood = { ...paint('timber', -1), finish: 'wood' } as const;

function branching(
  x: number,
  y: number,
  z: number,
  height: number,
  width: number,
  angle: number,
  mat: Material,
): Mesh {
  const p = (r: number, h: number): Vec3 => [
    x + Math.cos(angle) * r * width,
    y + Math.sin(angle) * r * width,
    z + h * height,
  ];
  return [
    ...line([p(0, 0), p(-0.16, 0.39), p(0.1, 0.74), p(-0.12, 1)], width * 0.31, mat),
    ...[-1, 1].flatMap((s) => [
      ...line([p(0, 0.27), p(s * 0.56, 0.55), p(s * 0.8, 0.795)], width * 0.242, mat),
      ...line([p(s * 0.56, 0.55), p(s * 0.86, 0.62), p(s, 0.72)], width * 0.14, mat),
      ...ellipsoid(p(s * 0.8, 0.795), [width * 0.11, width * 0.11, 0.039], foam, 7),
    ]),
  ];
}

function anemone(): Mesh {
  return [
    ...ellipsoid([0, 0, 0.102], [0.407, 0.352, 0.102], slate, 10),
    ...ellipsoid([0, 0, 0.204], [0.251, 0.224, 0.091], vermilion, 12),
    ...Array.from({ length: 13 }, (_, i) => {
      const a = (i * 2 * Math.PI) / 13;
      const p = (r: number, z: number): Vec3 => [Math.cos(a) * r, Math.sin(a) * r, z];
      const tip = p(0.318 + (i % 2) * 0.047, 0.493 + (i % 3) * 0.081);
      return [
        ...line([p(0.12, 0.211), p(0.218, 0.435), tip], 0.061, i % 2 ? rose : orange),
        ...ellipsoid(tip, [0.038, 0.037, 0.041], rose, 8),
      ];
    }).flat(),
    ...ellipsoid([0.007, 0.018, 0.302], [0.112, 0.098, 0.053], white, 9),
  ];
}

function reef(): Mesh {
  return [
    ...steppingBase(0.5, 0.5, 0.945, 0.945, slate, stone),
    ...ellipsoid([0.571, 0.682, 0.223], [0.765, 0.678, 0.119], teal, 15),
    ...ellipsoid([0.551, 0.689, 0.229], [0.644, 0.507, 0.119], blue, 15),
    ...[
      [0.092, 0.09, 1.27, 0.265],
      [0.553, 0.034, 1.12, 0.218],
      [1.098, 0.24, 1.415, 0.209],
      [1.213, 0.717, 0.865, 0.16],
      [-0.172, 0.83, 0.78, 0.159],
      [0.77, 1.154, 0.689, 0.155],
    ].flatMap(([x, y, z, r], i) => [
      ...ellipsoid([x, y, 0.21], [r, r, 0.129], slate, 9),
      ...branching(x, y, 0.25, z, r, i * 1.23, i % 2 ? rose : orange),
      ...cylinder(x + 0.092, y - 0.036, 0.246, 0.45 + (i % 3) * 0.132, r * 0.3, r * 0.37, 8, teal),
    ]),
    ...line(
      [
        [0.258, 1.18, 0.294],
        [0.414, 1.3, 0.31],
        [0.592, 1.305, 0.31],
      ],
      0.026,
      foam,
    ),
  ];
}

function seawall(): Mesh {
  return [
    ...edge(-0.479, 0.479, 0, 0.153, blue),
    ...edge(-0.482, 0.482, 0.825, 0.938, stone),
    ...box([0.344, -0.476, 0.143], [0.456, 0.476, 0.839], slate),
    ...Array.from({ length: 4 }, (_, row) =>
      Array.from({ length: 4 }, (_, col) => {
        const y = -0.543 + col * 0.254 + (row % 2) * 0.064;
        return box(
          [0.448, Math.max(-0.477, y), 0.166 + row * 0.167],
          [0.478, Math.min(0.477, y + 0.238), 0.308 + row * 0.167],
          (col + row) % 3 ? stone : slate,
        );
      }).flat(),
    ).flat(),
    ...[-0.33, -0.113, 0.19, 0.33].flatMap((y, i) =>
      ellipsoid([0.481, y, 0.345 + (i % 3) * 0.133], [0.014, 0.033, 0.042], white, 8),
    ),
  ];
}

function shellRoof(): Mesh {
  const section = (a: number): Vec3[] => [
    [0, -0.342, 0.112],
    [Math.sin(a) * 0.25, -0.07 + Math.cos(a) * 0.14, 0.44],
    [Math.sin(a) * 0.423, 0.22 + Math.cos(a) * 0.19, 0.634],
    [Math.sin(a) * 0.446, 0.243 + Math.cos(a) * 0.195, 0.553],
  ];
  return [
    ...box([-0.448, -0.4, 0], [0.448, 0.421, 0.102], blue),
    ...Array.from({ length: 13 }, (_, i) => {
      const a = -Math.PI * 0.54 + (i * Math.PI * 1.08) / 13;
      const end = a + (Math.PI * 1.08) / 13;
      return [
        ...loft(section(a), section(end), i % 3 ? teal : blue),
        ...line(section(a), 0.033, i % 2 ? foam : rose),
      ];
    }).flat(),
    ...line(section(Math.PI * 0.54), 0.033, foam),
  ];
}

function lighthouse(): Mesh {
  const y = 0.53;
  const stripe: Mesh = Array.from({ length: 18 }, (_, layer) => {
    const a = layer / 18;
    const b = (layer + 1) / 18;
    const p = (t: number, face: number): Vec3 => {
      const theta = (face / 18) * Math.PI * 2;
      const r = 0.342 - t * 0.137;
      return [Math.cos(theta) * r, y + Math.sin(theta) * r, 0.24 + 1.87 * t];
    };
    return Array.from({ length: 18 }, (_, face) =>
      quad(
        [p(a, face), p(a, face + 1), p(b, face + 1), p(b, face)],
        Math.floor((layer + face / 3) / 3) % 2 ? white : vermilion,
      ),
    ).flat();
  }).flat();
  return [
    ...steppingBase(0, 0.5, 0.443, 0.943, slate, stone),
    ...cylinder(0, y, 0.164, 0.247, 0.395, 0.355, 14, slate),
    ...stripe,
    ...turn(
      0,
      y,
      [
        [2.078, 0.222, iron],
        [2.153, 0.332, bronze],
        [2.229, 0.326, iron],
        [2.249, 0.173, white],
        [2.282, 0.177, iron],
      ],
      14,
    ),
    ...lantern(0, y, 2.25, 0.175, iron, glow('yellow')),
    ...Array.from({ length: 12 }, (_, i) => {
      const a = (i * Math.PI) / 6;
      const pos = (b: number, z: number): Vec3 => [0.313 * Math.cos(b), y + 0.313 * Math.sin(b), z];
      return [
        ...beam(pos(a, 2.22), pos(a, 2.41), 0.022, iron),
        ...beam(pos(a, 2.409), pos(a + Math.PI / 6, 2.409), 0.023, bronze),
      ];
    }).flat(),
    ...box([-0.088, 0.853, 0.175], [0.088, 0.895, 0.446], iron),
    ...box([-0.059, 0.814, 0.803], [0.059, 0.837, 0.927], bronze),
  ];
}

function coralArch(): Mesh {
  return [
    ...[-0.023, 1.023].flatMap((x, i) => [
      ...steppingBase(x, 0, 0.355, 0.421, slate, stone),
      ...box([x - 0.153, -0.192, 0.184], [x + 0.153, 0.192, 1.1], stone),
      ...branching(x, 0.178, 0.34, 0.9, 0.205, i ? -0.5 : 0.59, rose),
      ...branching(x + 0.105, -0.194, 0.204, 0.69, 0.131, 1.5, orange),
    ]),
    ...arch(0.5, 0, 1.05, 0.369, 0.147, 0.348, stone, slate),
    ...branching(0.48, 0.037, 1.516, 0.451, 0.225, 0.1, vermilion),
    ...ellipsoid([0.49, 0.209, 1.425], [0.122, 0.045, 0.079], teal, 10),
  ];
}

function whaleTail(): Mesh {
  const fluke = (side: number): Mesh => {
    const p = (r: number, y: number, z: number): Vec3 => [0.5 + side * r, y, z];
    return [
      ...quad(
        [
          p(0, -0.067, 1.01),
          p(0.389, -0.115, 1.196),
          p(0.906, -0.069, 1.513),
          p(0.565, 0.129, 1.352),
        ],
        blue,
      ),
      ...quad(
        [
          p(0, -0.067, 1.01),
          p(0.565, 0.129, 1.352),
          p(0.291, 0.225, 1.155),
          p(0.067, 0.077, 1.006),
        ],
        teal,
      ),
      ...line(
        [
          p(0.067, 0.077, 1.006),
          p(0.291, 0.225, 1.155),
          p(0.565, 0.129, 1.352),
          p(0.906, -0.069, 1.513),
        ],
        0.053,
        teal,
      ),
    ];
  };
  return [
    ...steppingBase(0.5, 0, 0.939, 0.433, slate, foam),
    ...ellipsoid([0.51, 0, 0.233], [0.72, 0.367, 0.14], teal, 14),
    ...turn(
      0.5,
      -0.028,
      [
        [0.202, 0.221, teal],
        [0.435, 0.178, blue],
        [0.739, 0.124, teal],
        [1.098, 0.152, teal],
      ],
      13,
    ),
    ...fluke(-1),
    ...fluke(1),
    ...[-1, 1].flatMap((s) => [
      ...line(
        [
          [0.5 + s * 0.19, 0.048, 0.209],
          [0.5 + s * 0.37, 0.193, 0.367],
          [0.5 + s * 0.514, 0.266, 0.24],
        ],
        0.049,
        foam,
      ),
      ...ellipsoid([0.5 + s * 0.661, -0.147, 0.201], [0.123, 0.109, 0.076], slate, 8),
    ]),
  ];
}

function anchor(): Mesh {
  const ring: Vec3[] = Array.from({ length: 15 }, (_, i) => {
    const a = (i * Math.PI) / 7;
    return [0.132 + 0.078 * Math.cos(a), -0.015, 1.129 + 0.078 * Math.sin(a)];
  });
  return [
    ...ellipsoid([0, 0, 0.101], [0.427, 0.365, 0.101], slate, 10),
    ...line(ring, 0.044, bronze),
    ...beam([-0.067, 0.017, 0.305], [0.129, -0.015, 1.052], 0.099, iron),
    ...beam([-0.185, -0.02, 0.893], [0.346, 0.002, 0.782], 0.071, bronze),
    ...line(
      [
        [-0.407, 0.023, 0.628],
        [-0.29, 0.045, 0.32],
        [-0.067, 0.017, 0.293],
        [0.176, 0.013, 0.322],
        [0.353, 0.021, 0.56],
      ],
      0.101,
      iron,
    ),
    ...[-1, 1].flatMap((s) =>
      polygon(
        [
          [s * 0.418, 0.051, 0.64],
          [s * 0.224, 0.046, 0.483],
          [s * 0.388, 0.045, 0.469],
        ],
        bronze,
      ),
    ),
    ...Array.from({ length: 7 }, (_, i) => {
      const x = 0.097 - i * 0.034;
      const z = 1.031 - i * 0.105;
      return ellipsoid([x, 0.056 + i * 0.019, z], [0.043, 0.027, 0.052], i % 2 ? iron : bronze, 8);
    }).flat(),
  ];
}

function clam(): Mesh {
  const hinge: Vec3 = [0, -0.239, 0.281];
  const fan = (tilt: number, base: Material): Mesh =>
    Array.from({ length: 12 }, (_, i) => {
      const angle = (j: number) => -Math.PI * 0.38 + (j * Math.PI * 0.76) / 12;
      const pt = (a: number, f: number): Vec3 => [
        Math.sin(a) * 0.464 * f,
        -0.239 + Math.cos(a) * 0.58 * f * Math.cos(tilt),
        0.281 + Math.cos(a) * 0.58 * f * Math.sin(tilt) - 0.068 * Math.sin(f * Math.PI),
      ];
      return [
        ...quad([hinge, pt(angle(i), 0.76), pt(angle(i + 1), 0.76), pt(angle(i + 1), 0.09)], base),
        ...quad(
          [pt(angle(i), 0.76), pt(angle(i), 1), pt(angle(i + 1), 1), pt(angle(i + 1), 0.76)],
          i % 2 ? white : base,
        ),
        ...line(
          [pt(angle(i), 0.13), pt(angle(i), 0.63), pt(angle(i), 1)],
          0.033,
          i % 2 ? white : rose,
        ),
      ];
    }).flat();
  return [
    ...turn(
      0,
      0,
      [
        [0, 0.368, slate],
        [0.077, 0.452, white],
        [0.155, 0.423, foam],
        [0.182, 0.364, teal],
      ],
      15,
    ),
    ...fan(0.082, rose),
    ...fan(1.72, foam),
    ...ellipsoid([0, 0.034, 0.495], [0.131, 0.13, 0.133], glow('foam'), 13),
    ...line(
      [
        [-0.201, 0.198, 0.28],
        [-0.244, 0.25, 0.238],
        [-0.292, 0.256, 0.179],
      ],
      0.024,
      teal,
    ),
    ...line(
      [
        [0.201, 0.198, 0.28],
        [0.244, 0.25, 0.238],
        [0.292, 0.256, 0.179],
      ],
      0.024,
      teal,
    ),
  ];
}

function reefKelp(): Mesh {
  return [
    ...[-0.22, 0.022, 0.207].flatMap((x, i) =>
      ellipsoid([x, (i % 2) * 0.15, 0.107], [0.184, 0.167, 0.107], i % 2 ? teal : slate, 9),
    ),
    ...Array.from({ length: 11 }, (_, i) => {
      const a = 2.4 * i;
      const r = 0.1 + (i % 3) * 0.061;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      const z = 0.59 + (i % 5) * 0.124;
      const root: Vec3 = [x * 0.4, y * 0.5, 0.101];
      const mid: Vec3 = [x + 0.04, y + 0.081, z * 0.66];
      const tip: Vec3 = [x * 1.38 - 0.025, y * 1.24 - 0.025, z];
      return [...leaf(root, mid, tip, 0.075, kelp, lime), ...line([root, mid, tip], 0.019, teal)];
    }).flat(),
  ];
}

function pierGate(): Mesh {
  return [
    ...[-0.162, 1.162].flatMap((x) => [
      ...steppingBase(x, 0, 0.238, 0.305, slate, stone),
      ...cylinder(x, 0, 0.155, 1.47, 0.119, 0.092, 10, driftwood),
      ...[0.31, 0.36, 0.405, 1.119, 1.163, 1.21].flatMap((z) =>
        cylinder(x, 0, z, z + 0.029, 0.123, 0.123, 10, bronze),
      ),
      ...line(
        [
          [x, 0.083, 0.882],
          [x + (x > 0.5 ? -0.265 : 0.265), 0.084, 1.267],
        ],
        0.071,
        driftwood,
      ),
    ]),
    ...beam([-0.379, 0, 1.332], [1.379, 0, 1.391], 0.195, driftwood),
    ...beam([-0.373, 0.092, 1.374], [1.38, 0.092, 1.42], 0.043, teal),
    ...box([0.207, 0.104, 1.097], [0.793, 0.181, 1.308], iron),
    ...box([0.244, 0.181, 1.129], [0.756, 0.197, 1.269], teal),
    ...rotateX(ellipsoid([0.5, 0.207, 1.198], [0.087, 0.015, 0.048], foam, 8), 0.1, 0.207, 1.198),
  ];
}

export const OCEAN_MODELS: Readonly<Record<string, () => Mesh>> = {
  'tideglass-reef-small': anemone,
  'tideglass-reef-large': reef,
  'tideglass-reef-wall': seawall,
  'tideglass-reef-roof': shellRoof,
  'tideglass-reef-lighthouse': lighthouse,
  'tideglass-reef-arch': coralArch,
  'tideglass-reef-tail': whaleTail,
  'tideglass-reef-anchor': anchor,
  'tideglass-reef-clam': clam,
  'tideglass-reef-lantern': () => [
    ...turn(
      0,
      0,
      [
        [0, 0.191, slate],
        [0.104, 0.187, stone],
        [0.21, 0.104, bronze],
        [0.995, 0.04, iron],
        [1.068, 0.084, bronze],
      ],
      10,
    ),
    ...lantern(0, 0, 1.04, 0.128, bronze, glow('yellow')),
    ...[-1, 1].flatMap((s) =>
      line(
        [
          [0, 0, 0.78],
          [0, s * 0.15, 0.951],
          [0, s * 0.137, 1.094],
        ],
        0.029,
        teal,
      ),
    ),
  ],
  'tideglass-reef-kelp': reefKelp,
  'tideglass-reef-gate': pierGate,
};
