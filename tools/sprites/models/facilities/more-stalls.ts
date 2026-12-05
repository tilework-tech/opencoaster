import { beam, box, cylinder, polygon, rotateY, rotateZ } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import type { FacilityModel } from './common';
import {
  counterBooth,
  facilityMaterials as m,
  gabledRoof,
  oval,
  stripedCanopy,
  tubing,
} from './common';
import { cupSculpture } from './drink-stall';

type StallLook = {
  slug: string;
  wall: Material;
  roof: Material;
  stripes: readonly [Material, Material];
  sign: (frame: number) => Mesh;
};

const ROOF = 0.44;

function cups(body: Material, trim: Material, hot = false): (frame: number) => Mesh {
  return (frame) => cupSculpture(body, trim, frame, hot);
}

function bowl(rim: Material, broth: Material, noodles = false): (frame: number) => Mesh {
  return (frame) => {
    const mesh: Mesh = [
      ...cylinder(0, 0, ROOF, 0.55, 0.18, 0.228, 18, rim),
      ...cylinder(0, 0, 0.55, 0.701, 0.228, 0.34, 18, rim),
      ...cylinder(0, 0, 0.65, 0.683, 0.311, 0.335, 18, m.white),
      ...cylinder(0, 0, 0.7, 0.724, 0.345, 0.34, 18, rim),
      ...cylinder(0, 0, 0.723, 0.729, 0.31, 0.31, 18, broth),
    ];
    if (noodles) {
      for (const y of [-0.11, 0, 0.11]) {
        mesh.push(
          ...tubing(
            [
              [-0.24, y, 0.744],
              [-0.11, y + 0.045, 0.765],
              [0.04, y - 0.025, 0.757],
              [0.2, y + 0.025, 0.747],
            ],
            0.042,
            m.yellow,
          ),
        );
      }
      for (const x of [0.05, 0.13])
        mesh.push(...beam([x - 0.22, 0.23, 0.73], [x + 0.19, -0.27, 0.98], 0.034, m.timber));
    } else {
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        mesh.push(
          ...oval(
            [Math.cos(a) * 0.17, Math.sin(a) * 0.17, 0.735],
            0.079,
            0.065,
            broth === m.brick ? m.wood : m.white,
          ),
        );
      }
      const sway = 0.05 * Math.sin((frame * Math.PI) / 2);
      mesh.push(
        ...tubing(
          [
            [0, 0, 0.81],
            [-0.035, 0, 0.869],
            [0.04 + sway, 0, 0.933],
            [sway, 0, 0.981],
          ],
          0.038,
          m.white,
        ),
      );
    }
    return mesh;
  };
}

/** A sculpted sandwich or sausage, with a filling visible along the serving face. */
function longFood(outer: Material, inner: Material, sausage = false): () => Mesh {
  return () => {
    const mesh: Mesh = [];
    for (const x of [-0.24, -0.12, 0, 0.12, 0.24]) {
      mesh.push(
        ...oval([x, -0.05, 0.586], 0.137, 0.14, outer),
        ...oval([x, 0.05, 0.657], 0.142, sausage ? 0.109 : 0.14, sausage ? inner : outer),
      );
    }
    mesh.push(
      ...tubing(
        [
          [-0.3, 0.13, 0.59],
          [-0.16, 0.19, 0.63],
          [0, 0.16, 0.59],
          [0.16, 0.19, 0.63],
          [0.31, 0.11, 0.59],
        ],
        0.07,
        sausage ? m.yellow : inner,
      ),
    );
    return rotateZ(mesh, -0.25);
  };
}

function doughnut(): Mesh {
  const ring = (z: number, radius: number): Vec3[] =>
    Array.from({ length: 25 }, (_, i) => {
      const a = (i / 24) * Math.PI * 2;
      return [Math.cos(a) * radius, 0, z + Math.sin(a) * radius];
    });
  const mesh = [
    ...tubing(ring(0.706, 0.211), 0.145, m.orange),
    ...tubing(
      ring(0.724, 0.213).map(([x, , z]) => [x, 0.052, z]),
      0.112,
      m.pink,
    ),
  ];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const x = Math.cos(a) * 0.214;
    const z = 0.724 + Math.sin(a) * 0.214;
    mesh.push(
      ...beam(
        [x - 0.014, 0.111, z + 0.011],
        [x + 0.016, 0.111, z - 0.01],
        0.018,
        i % 2 ? m.white : m.yellow,
      ),
    );
  }
  return rotateZ(mesh, 0.24);
}

function pretzel(): Mesh {
  const points: Vec3[] = [
    [-0.16, 0.06, 0.9],
    [0, 0.06, 0.735],
    [0.27, 0.06, 0.6],
    [0.28, 0, 0.51],
    [0.17, 0, 0.46],
    [0, 0, 0.51],
    [-0.17, 0, 0.46],
    [-0.28, 0, 0.51],
    [-0.27, 0.06, 0.6],
    [0, 0.12, 0.735],
    [0.16, 0.12, 0.9],
  ];
  return [
    ...tubing(points, 0.095, m.orange),
    ...points
      .filter((_, i) => i % 2 === 0)
      .flatMap(([x, y, z]) =>
        box([x - 0.025, y + 0.048, z - 0.014], [x + 0.024, y + 0.071, z + 0.016], m.white),
      ),
  ];
}

function roundFood(base: Material, topping: Material, drizzle = false): () => Mesh {
  return () => {
    const mesh: Mesh = [
      ...cylinder(0, 0, 0.49, 0.58, 0.3, 0.32, 18, base),
      ...cylinder(0, 0, 0.58, 0.608, 0.32, 0.3, 18, base),
    ];
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4;
      const r = 0.24 * Math.sqrt(i / 9);
      mesh.push(
        ...oval([Math.cos(a) * r, Math.sin(a) * r, 0.612], drizzle ? 0.071 : 0.042, 0.022, topping),
      );
    }
    return rotateY(mesh, 0.45, 0, 0.49);
  };
}

function toffeeApple(): Mesh {
  return [
    ...oval([-0.087, 0, 0.68], 0.222, 0.225, m.red),
    ...oval([0.083, 0, 0.675], 0.217, 0.222, m.red),
    ...cylinder(0.017, 0, 0.855, 1.024, 0.029, 0.023, 8, m.timber),
    ...polygon(
      [
        [0, 0, 0.884],
        [0.13, -0.016, 1.012],
        [0.26, 0.02, 0.99],
        [0.16, 0.06, 0.911],
      ],
      m.green,
    ),
  ];
}

function chickenBucket(): Mesh {
  return [
    ...cylinder(0, 0, ROOF, 0.746, 0.18, 0.31, 14, m.red),
    ...cylinder(0, 0, 0.54, 0.61, 0.23, 0.26, 14, m.white),
    ...cylinder(0, 0, 0.726, 0.767, 0.315, 0.32, 14, m.white),
    ...oval([-0.14, 0.02, 0.8], 0.138, 0.114, m.orange),
    ...oval([0.097, 0.1, 0.78], 0.159, 0.116, m.orange),
    ...oval([0.074, -0.1, 0.866], 0.145, 0.133, m.orange),
    ...beam([0.105, -0.087, 0.874], [0.27, -0.07, 0.977], 0.072, m.white),
  ];
}

function sunglassesSign(): Mesh {
  return [
    ...box([-0.35, 0.025, 0.466], [-0.035, 0.133, 0.756], m.yellow),
    ...box([0.035, 0.025, 0.466], [0.35, 0.133, 0.756], m.yellow),
    ...box([-0.302, 0.133, 0.51], [-0.071, 0.153, 0.712], m.glass),
    ...box([0.071, 0.133, 0.51], [0.302, 0.153, 0.712], m.glass),
    ...beam([-0.075, 0.095, 0.663], [0.075, 0.095, 0.663], 0.053, m.yellow),
    ...beam([-0.328, 0.1, 0.7], [-0.29, -0.29, 0.57], 0.071, m.yellow),
    ...beam([0.328, 0.1, 0.7], [0.29, -0.29, 0.57], 0.071, m.yellow),
  ];
}

function cuddlyToy(frame: number): Mesh {
  const wave = 0.052 * Math.sin((frame * Math.PI) / 2);
  return [
    ...oval([0, 0, 0.599], 0.193, 0.16, m.timber),
    ...oval([0, 0.013, 0.823], 0.179, 0.169, m.timber),
    ...oval([0, 0.136, 0.78], 0.102, 0.069, m.orange),
    ...oval([-0.137, 0.032, 0.958], 0.08, 0.077, m.timber),
    ...oval([0.137, 0.032, 0.958], 0.08, 0.077, m.timber),
    ...oval([-0.064, 0.167, 0.853], 0.026, 0.029, m.dark),
    ...oval([0.064, 0.167, 0.853], 0.026, 0.029, m.dark),
    ...oval([0, 0.226, 0.808], 0.039, 0.026, m.dark),
    ...oval([0.23, 0.016, 0.654 + wave], 0.095, 0.108, m.timber),
    ...oval([-0.22, 0.018, 0.58], 0.093, 0.093, m.timber),
  ];
}

function shirt(colour: Material): Mesh {
  const sleeveShape: readonly Vec3[] = [
    [-0.13, 0.02, 0.83],
    [-0.31, 0.02, 0.73],
    [-0.25, 0.02, 0.64],
    [-0.12, 0.02, 0.686],
  ];
  return [
    ...box([-0.145, -0.03, ROOF], [0.145, 0.045, 0.83], colour),
    ...polygon(sleeveShape, colour),
    ...polygon(
      sleeveShape.map(([x, y, z]) => [-x, y, z]),
      colour,
    ),
    ...tubing(
      [
        [-0.076, 0.053, 0.83],
        [-0.04, 0.053, 0.777],
        [0.04, 0.053, 0.777],
        [0.076, 0.053, 0.83],
      ],
      0.031,
      m.white,
    ),
    ...box([-0.042, 0.049, 0.607], [0.042, 0.061, 0.682], m.yellow),
  ];
}

function seafood(): Mesh {
  const mesh: Mesh = [...oval([0, 0, 0.661], 0.23, 0.16, m.orange)];
  for (const side of [-1, 1]) {
    mesh.push(
      ...tubing(
        [
          [side * 0.12, 0.1, 0.63],
          [side * 0.27, 0.17, 0.67],
          [side * 0.32, 0.18, 0.78],
        ],
        0.065,
        m.red,
      ),
      ...oval([side * 0.35, 0.17, 0.805], 0.098, 0.1, m.red),
      ...beam([side * 0.3, 0.17, 0.8], [side * 0.28, 0.19, 0.912], 0.061, m.orange),
      ...oval([side * 0.083, 0.18, 0.78], 0.048, 0.053, m.white),
      ...oval([side * 0.086, 0.216, 0.793], 0.027, 0.033, m.dark),
    );
  }
  return mesh;
}

const LOOKS: readonly StallLook[] = [
  {
    slug: 'hot-dog-stall',
    wall: m.yellow,
    roof: m.red,
    stripes: [m.red, m.yellow],
    sign: longFood(m.orange, m.red, true),
  },
  {
    slug: 'fried-chicken-stall',
    wall: m.white,
    roof: m.red,
    stripes: [m.red, m.white],
    sign: chickenBucket,
  },
  {
    slug: 'toffee-apple-stall',
    wall: m.timber,
    roof: m.green,
    stripes: [m.green, m.red],
    sign: toffeeApple,
  },
  {
    slug: 'doughnut-stall',
    wall: m.purple,
    roof: m.white,
    stripes: [m.purple, m.yellow],
    sign: doughnut,
  },
  {
    slug: 'cookie-stall',
    wall: m.brick,
    roof: m.yellow,
    stripes: [m.orange, m.yellow],
    sign: roundFood(m.timber, m.wood),
  },
  {
    slug: 'funnel-cake-stall',
    wall: m.blue,
    roof: m.yellow,
    stripes: [m.yellow, m.white],
    sign: roundFood(m.yellow, m.white, true),
  },
  {
    slug: 'pretzel-stall',
    wall: m.wood,
    roof: m.blue,
    stripes: [m.blue, m.white],
    sign: pretzel,
  },
  {
    slug: 'sub-sandwich-stall',
    wall: m.green,
    roof: m.yellow,
    stripes: [m.green, m.yellow],
    sign: longFood(m.timber, m.green),
  },
  {
    slug: 'roast-sausage-stall',
    wall: m.stone,
    roof: m.brick,
    stripes: [m.brick, m.white],
    sign: longFood(m.brick, m.red, true),
  },
  {
    slug: 'seafood-stall',
    wall: m.blue,
    roof: m.white,
    stripes: [m.blue, m.white],
    sign: seafood,
  },
  {
    slug: 'beef-noodle-stall',
    wall: m.red,
    roof: m.timber,
    stripes: [m.red, m.yellow],
    sign: bowl(m.blue, m.brick, true),
  },
  {
    slug: 'fried-rice-noodle-stall',
    wall: m.orange,
    roof: m.timber,
    stripes: [m.orange, m.white],
    sign: bowl(m.blue, m.yellow, true),
  },
  {
    slug: 'wonton-soup-stall',
    wall: m.white,
    roof: m.red,
    stripes: [m.red, m.white],
    sign: bowl(m.red, m.yellow),
  },
  {
    slug: 'meatball-soup-stall',
    wall: m.yellow,
    roof: m.brick,
    stripes: [m.brick, m.yellow],
    sign: bowl(m.red, m.brick),
  },
  {
    slug: 'coffee-stall',
    wall: m.timber,
    roof: m.brick,
    stripes: [m.brick, m.white],
    sign: cups(m.white, m.brick, true),
  },
  {
    slug: 'hot-chocolate-stall',
    wall: m.brick,
    roof: m.white,
    stripes: [m.brick, m.white],
    sign: cups(m.red, m.wood, true),
  },
  {
    slug: 'iced-tea-stall',
    wall: m.green,
    roof: m.white,
    stripes: [m.green, m.yellow],
    sign: cups(m.glass, m.orange),
  },
  {
    slug: 'lemonade-stall',
    wall: m.yellow,
    roof: m.green,
    stripes: [m.yellow, m.white],
    sign: cups(m.yellow, m.green),
  },
  {
    slug: 'fruit-juice-stall',
    wall: m.orange,
    roof: m.green,
    stripes: [m.orange, m.green],
    sign: cups(m.orange, m.red),
  },
  {
    slug: 'soybean-milk-stall',
    wall: m.white,
    roof: m.green,
    stripes: [m.green, m.white],
    sign: cups(m.white, m.green),
  },
  {
    slug: 'sujeonggwa-stall',
    wall: m.timber,
    roof: m.red,
    stripes: [m.red, m.orange],
    sign: cups(m.wood, m.red),
  },
  {
    slug: 'sunglasses-stall',
    wall: m.blue,
    roof: m.yellow,
    stripes: [m.yellow, m.blue],
    sign: sunglassesSign,
  },
  {
    slug: 'toy-stall',
    wall: m.purple,
    roof: m.green,
    stripes: [m.purple, m.green],
    sign: cuddlyToy,
  },
  {
    slug: 't-shirt-stall',
    wall: m.stone,
    roof: m.red,
    stripes: [m.red, m.white],
    sign: () => shirt(m.blue),
  },
];

export const MORE_STALL_MODELS: readonly FacilityModel[] = LOOKS.map((look) => ({
  key: `facilities/${look.slug}`,
  frames: 4,
  build: (frame: number): Mesh => [
    ...counterBooth(look.wall, look.roof, frame),
    ...stripedCanopy(...look.stripes),
    ...look.sign(frame),
  ],
}));

/** A white cabin with a red cross on each face and a flashing roof light. */
export const firstAid: FacilityModel = {
  key: 'facilities/first-aid',
  frames: 4,
  build(frame) {
    const cross = (y: number): Mesh => [
      ...box([-0.04, y, 0.14], [0.04, y + 0.02, 0.36], m.red),
      ...box([-0.11, y, 0.21], [0.11, y + 0.02, 0.29], m.red),
    ];
    return [
      ...box([-0.38, -0.34, 0], [0.38, 0.34, 0.45], m.white),
      ...box([-0.42, -0.38, 0.45], [0.42, 0.38, 0.5], m.stone),
      ...gabledRoof(0.82, 0.74, 0.5, 0.72, m.red, m.white),
      ...box([-0.12, 0.34, 0.025], [0.12, 0.37, 0.215], m.glass),
      ...box([-0.12, 0.34, 0.0], [0.12, 0.36, 0.12], m.steel),
      ...cross(0.373),
      ...cross(-0.36),
      ...cylinder(0, 0, 0.71, 0.81, 0.064, 0.059, 8, frame % 2 === 0 ? m.red : m.white, {
        capTop: true,
      }),
    ];
  },
};

/** A free-standing cash machine with a lit screen and a canopy. */
export const cashMachine: FacilityModel = {
  key: 'facilities/cash-machine',
  frames: 4,
  build(frame) {
    return [
      ...box([-0.4, -0.36, 0], [0.4, 0.36, 0.03], m.stone),
      ...box([-0.24, -0.2, 0.03], [0.24, 0.2, 0.42], m.steel),
      ...box([-0.16, 0.2, 0.24], [0.16, 0.22, 0.36], frame % 2 === 0 ? m.glass : m.blue),
      ...box([-0.12, 0.2, 0.14], [0.12, 0.25, 0.2], m.stone),
      ...box([-0.08, 0.2, 0.08], [0.08, 0.22, 0.1], m.green),
      ...box([-0.3, -0.26, 0.42], [0.3, 0.3, 0.48], m.green),
      ...gabledRoof(0.61, 0.56, 0.48, 0.69, m.green, m.yellow),
      ...box([-0.31, 0.275, 0.18], [-0.28, 0.305, 0.46], m.wood),
      ...box([0.28, 0.275, 0.18], [0.31, 0.305, 0.46], m.wood),
      ...box([-0.22, 0.3, 0.43], [0.22, 0.32, 0.47], m.yellow),
    ];
  },
};
