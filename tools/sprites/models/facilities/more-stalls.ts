import { box, cylinder } from '../../mesh';
import type { Material, Mesh } from '../../mesh';
import type { FacilityModel } from './common';
import { counterBooth, facilityMaterials as m, stripedCanopy } from './common';

/** Counter stalls for the larger food, drink and souvenir range, each with its own colours and roof sign. */
type StallLook = {
  slug: string;
  wall: Material;
  roof: Material;
  stripes: readonly [Material, Material];
  sign: (frame: number) => Mesh;
};

const ROOF = 0.43;

/** A cup with a lid and straw on the roof, and three on the counter. */
function cups(cup: Material, lid: Material): (frame: number) => Mesh {
  return (frame) => [
    ...cylinder(0, 0.02, ROOF, ROOF + 0.18, 0.07, 0.1, 10, cup),
    ...cylinder(0, 0.02, ROOF + 0.18, ROOF + 0.21, 0.11, 0.11, 10, lid, { capTop: true }),
    ...box([0.03, 0.0, ROOF + 0.21], [0.045, 0.015, ROOF + 0.3 + (frame % 2) * 0.01], m.white),
    ...[-0.18, 0, 0.18].flatMap((x) => cylinder(x, 0.25, 0.2, 0.27, 0.035, 0.045, 8, cup)),
  ];
}

/** A steaming bowl on the roof. */
function bowl(rim: Material, broth: Material): (frame: number) => Mesh {
  return (frame) => [
    ...cylinder(0, 0.02, ROOF, ROOF + 0.1, 0.08, 0.16, 12, rim),
    ...cylinder(0, 0.02, ROOF + 0.09, ROOF + 0.1, 0.14, 0.14, 12, broth, { capTop: true }),
    ...box([-0.04, 0.0, ROOF + 0.12 + (frame % 2) * 0.02], [-0.02, 0.02, ROOF + 0.2], m.white),
    ...box([0.03, 0.0, ROOF + 0.14 - (frame % 2) * 0.02], [0.05, 0.02, ROOF + 0.22], m.white),
  ];
}

/** A long item lying on the roof: a bun and filling, a sandwich or a sausage. */
function longFood(outer: Material, inner: Material): () => Mesh {
  return () => [
    ...box([-0.2, -0.06, ROOF], [0.2, 0.08, ROOF + 0.08], outer),
    ...box([-0.24, -0.03, ROOF + 0.06], [0.24, 0.05, ROOF + 0.12], inner),
  ];
}

/** A round item on the roof with a darker topping: a doughnut, cookie, funnel cake or pretzel. */
function roundFood(base: Material, topping: Material, height = 0.07): () => Mesh {
  return () => [
    ...cylinder(0, 0.02, ROOF, ROOF + height, 0.16, 0.16, 12, base, { capTop: true }),
    ...cylinder(0, 0.02, ROOF + height, ROOF + height + 0.02, 0.12, 0.12, 12, topping, {
      capTop: true,
    }),
  ];
}

function toffeeApple(): Mesh {
  return [
    ...box([-0.01, 0.01, ROOF], [0.01, 0.03, ROOF + 0.26], m.wood),
    ...cylinder(0, 0.02, ROOF + 0.04, ROOF + 0.2, 0.12, 0.1, 10, m.red, { capTop: true }),
  ];
}

function chickenBucket(): Mesh {
  return [
    ...cylinder(0, 0.02, ROOF, ROOF + 0.2, 0.1, 0.14, 12, m.red),
    ...cylinder(0, 0.02, ROOF + 0.12, ROOF + 0.15, 0.135, 0.135, 12, m.white),
    ...cylinder(0, 0.02, ROOF + 0.2, ROOF + 0.25, 0.12, 0.08, 10, m.orange, { capTop: true }),
  ];
}

function sunglassesSign(): Mesh {
  return [
    ...box([-0.24, 0.0, ROOF + 0.06], [-0.04, 0.04, ROOF + 0.18], m.steel),
    ...box([0.04, 0.0, ROOF + 0.06], [0.24, 0.04, ROOF + 0.18], m.steel),
    ...box([-0.04, 0.0, ROOF + 0.13], [0.04, 0.04, ROOF + 0.16], m.steel),
    ...box([-0.02, 0.01, ROOF], [0.02, 0.03, ROOF + 0.06], m.steel),
  ];
}

function cuddlyToy(frame: number): Mesh {
  const wave = frame % 2 === 0 ? 0 : 0.02;
  return [
    ...cylinder(0, 0.02, ROOF, ROOF + 0.15, 0.1, 0.08, 10, m.wood, { capTop: true }),
    ...cylinder(0, 0.02, ROOF + 0.15, ROOF + 0.27, 0.08, 0.06, 10, m.wood, { capTop: true }),
    ...cylinder(-0.06, 0.02, ROOF + 0.25, ROOF + 0.3, 0.03, 0.03, 6, m.wood, { capTop: true }),
    ...cylinder(0.06, 0.02, ROOF + 0.25, ROOF + 0.3, 0.03, 0.03, 6, m.wood, { capTop: true }),
    ...box([0.08, 0.0, ROOF + 0.1 + wave], [0.14, 0.04, ROOF + 0.14 + wave], m.wood),
  ];
}

function shirt(colour: Material): Mesh {
  return [
    ...box([-0.1, 0.0, ROOF], [0.1, 0.04, ROOF + 0.2], colour),
    ...box([-0.18, 0.0, ROOF + 0.12], [0.18, 0.04, ROOF + 0.2], colour),
    ...box([-0.04, -0.005, ROOF + 0.16], [0.04, 0.0, ROOF + 0.2], m.white),
  ];
}

const LOOKS: readonly StallLook[] = [
  {
    slug: 'hot-dog-stall',
    wall: m.yellow,
    roof: m.red,
    stripes: [m.red, m.yellow],
    sign: longFood(m.orange, m.red),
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
    sign: roundFood(m.orange, m.purple),
  },
  {
    slug: 'cookie-stall',
    wall: m.brick,
    roof: m.yellow,
    stripes: [m.orange, m.yellow],
    sign: roundFood(m.wood, m.timber, 0.04),
  },
  {
    slug: 'funnel-cake-stall',
    wall: m.blue,
    roof: m.yellow,
    stripes: [m.yellow, m.white],
    sign: roundFood(m.yellow, m.white, 0.05),
  },
  {
    slug: 'pretzel-stall',
    wall: m.wood,
    roof: m.blue,
    stripes: [m.blue, m.white],
    sign: roundFood(m.timber, m.wood, 0.05),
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
    sign: longFood(m.brick, m.red),
  },
  {
    slug: 'seafood-stall',
    wall: m.blue,
    roof: m.white,
    stripes: [m.blue, m.white],
    sign: roundFood(m.orange, m.yellow, 0.05),
  },
  {
    slug: 'beef-noodle-stall',
    wall: m.red,
    roof: m.timber,
    stripes: [m.red, m.yellow],
    sign: bowl(m.blue, m.brick),
  },
  {
    slug: 'fried-rice-noodle-stall',
    wall: m.orange,
    roof: m.timber,
    stripes: [m.orange, m.white],
    sign: bowl(m.blue, m.yellow),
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
    sign: cups(m.white, m.brick),
  },
  {
    slug: 'hot-chocolate-stall',
    wall: m.brick,
    roof: m.white,
    stripes: [m.brick, m.white],
    sign: cups(m.red, m.wood),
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
    ...stripedCanopy(look.stripes[0], look.stripes[1], frame),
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
      ...box([-0.12, 0.34, 0.0], [0.12, 0.36, 0.12], m.steel),
      ...cross(0.34),
      ...cross(-0.36),
      ...cylinder(0, 0, 0.5, 0.58, 0.05, 0.05, 8, frame % 2 === 0 ? m.red : m.white, {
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
      ...box([-0.22, 0.3, 0.43], [0.22, 0.32, 0.47], m.yellow),
    ];
  },
};
