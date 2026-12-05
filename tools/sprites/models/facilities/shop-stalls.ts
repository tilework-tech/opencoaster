import { beam, box, cylinder, polygon, quad, rotateMesh, rotatePoint } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import type { FacilityModel } from './common';
import { counterBooth, facilityMaterials as m, gabledRoof, oval, stripedCanopy } from './common';

type ShopStyle = {
  slug: string;
  wall: Material;
  roof: Material;
  stripes: readonly [Material, Material];
  display: (frame: number) => Mesh;
};

function balloonBunch(frame: number): Mesh {
  const balloons: readonly [number, number, number, Material][] = [
    [-0.23, 0.05, 0.84, m.red],
    [0.23, -0.02, 0.84, m.yellow],
    [0.04, -0.18, 1.02, m.blue],
    [-0.13, -0.12, 0.98, m.green],
    [0, 0.14, 0.91, m.pink],
    [0.16, 0.13, 1.02, m.purple],
  ];
  return balloons.flatMap(([x, y, z, color], i) => {
    const bob = 0.025 * Math.sin((frame / 4) * Math.PI * 2 + i);
    return [
      ...beam([0, 0, 0.44], [x, y, z - 0.13 + bob], 0.02, m.white),
      ...oval([x, y, z + bob], 0.134, 0.166, color),
    ];
  });
}

function topHat(): Mesh {
  return [
    ...cylinder(0, 0, 0.44, 0.49, 0.27, 0.39, 20, m.purple),
    ...cylinder(0, 0, 0.49, 0.52, 0.39, 0.36, 20, m.yellow),
    ...cylinder(0, 0, 0.52, 0.83, 0.23, 0.286, 20, m.purple),
    ...cylinder(0, 0, 0.54, 0.628, 0.244, 0.257, 20, m.red),
    ...box([-0.055, 0.253, 0.552], [0.055, 0.277, 0.623], m.yellow),
    ...box([-0.027, 0.277, 0.566], [0.027, 0.281, 0.608], m.purple),
  ];
}

function iceCreamCone(): Mesh {
  const mesh: Mesh = [
    ...cylinder(0, 0, 0.44, 0.735, 0.075, 0.24, 18, m.timber),
    ...cylinder(0, 0, 0.716, 0.755, 0.235, 0.252, 18, m.orange),
    ...oval([0, 0, 0.775], 0.252, 0.102, m.white),
  ];
  for (const direction of [-1, 1])
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      mesh.push(
        ...beam(
          [Math.cos(a) * 0.081, Math.sin(a) * 0.081, 0.451],
          [Math.cos(a + direction * 0.5) * 0.228, Math.sin(a + direction * 0.5) * 0.228, 0.714],
          0.025,
          m.orange,
        ),
      );
    }
  for (let i = 0; i < 24; i++) {
    const t = i / 23;
    const angle = t * Math.PI * 4.5;
    const orbit = 0.186 * (1 - t);
    const radius = 0.083 - t * 0.055;
    mesh.push(
      ...oval(
        [Math.cos(angle) * orbit, Math.sin(angle) * orbit, 0.817 + t * 0.285],
        radius,
        radius,
        i % 3 === 0 ? m.pink : m.white,
      ),
    );
  }
  return mesh;
}

function candyflossCone(): Mesh {
  return [
    ...beam([-0.1, 0, 0.44], [-0.12, -0.03, 0.89], 0.052, m.white),
    ...beam([0.13, 0, 0.44], [0.16, 0.05, 0.83], 0.05, m.white),
    ...oval([-0.13, -0.04, 0.89], 0.22, 0.243, m.pink),
    ...oval([0.16, 0.07, 0.811], 0.18, 0.195, m.purple),
    ...oval([-0.235, 0.05, 0.96], 0.106, 0.12, m.pink),
    ...oval([0.185, 0.157, 0.859], 0.1, 0.105, m.pink),
  ];
}

function popcornTub(): Mesh {
  const mesh: Mesh = stripeCarton(0.45, 0.61, 0.44, 0.8);
  for (let i = 0; i < 14; i++) {
    const a = i * 2.4;
    const r = 0.235 * Math.sqrt(i / 14);
    mesh.push(
      ...oval(
        [Math.cos(a) * r, Math.sin(a) * r, 0.862 - r * 0.16],
        0.085,
        0.067,
        i % 3 === 0 ? m.yellow : m.white,
      ),
    );
  }
  return mesh;
}

function pizzaWedge(): Mesh {
  const a: Vec3 = [-0.37, -0.13, 0.92];
  const b: Vec3 = [0.34, -0.12, 0.92];
  const tip: Vec3 = [0.13, 0.32, 0.49];
  const pepperoni: Vec3[] = [
    [-0.175, -0.023, 0.832],
    [0.16, -0.025, 0.836],
    [0.075, 0.101, 0.716],
    [0.19, 0.166, 0.655],
  ];
  return [
    ...polygon([a, b, tip], m.yellow),
    ...polygon(
      [
        [-0.37, -0.21, 0.88],
        [0.34, -0.2, 0.88],
        [0.13, 0.23, 0.45],
      ],
      m.orange,
    ),
    ...beam(a, b, 0.115, m.orange),
    ...beam(a, tip, 0.055, m.orange),
    ...beam(b, tip, 0.055, m.orange),
    ...pepperoni.flatMap((point) => oval(point, 0.061, 0.026, m.red)),
  ];
}

function stripeCarton(bottom: number, top: number, z0: number, z1: number): Mesh {
  const mesh: Mesh = [];
  for (let side = 0; side < 4; side++) {
    for (let stripe = 0; stripe < 7; stripe++) {
      const panel = (t: number, size: number, z: number): Vec3 =>
        rotatePoint([(t - 0.5) * size, size / 2, z], side);
      const t0 = stripe / 7;
      const t1 = (stripe + 1) / 7;
      mesh.push(
        ...quad(
          [panel(t0, bottom, z0), panel(t1, bottom, z0), panel(t1, top, z1), panel(t0, top, z1)],
          stripe % 2 ? m.white : m.red,
        ),
      );
    }
    mesh.push(
      ...rotateMesh(beam([-top / 2, top / 2, z1], [top / 2, top / 2, z1], 0.035, m.red), side),
    );
  }
  mesh.push(...box([-bottom / 2, -bottom / 2, z0], [bottom / 2, bottom / 2, z1 - 0.02], m.red));
  return mesh;
}

function friesCarton(): Mesh {
  const mesh = stripeCarton(0.43, 0.63, 0.44, 0.755);
  for (let i = 0; i < 10; i++) {
    const x = ((i % 5) - 2) * 0.102;
    const y = i < 5 ? 0.082 : -0.092;
    mesh.push(
      ...beam(
        [x, y, 0.69],
        [x * 1.3, y - 0.065, 0.91 + ((i * 7) % 5) * 0.047],
        0.073,
        i % 3 === 0 ? m.orange : m.yellow,
      ),
    );
  }
  return mesh;
}

function souvenirPennants(): Mesh {
  const mesh: Mesh = [
    ...gabledRoof(0.78, 0.72, 0.44, 0.71, m.blue, m.yellow),
    ...beam([-0.34, 0.08, 0.45], [-0.3, 0.08, 0.89], 0.032, m.wood),
    ...beam([0.34, 0.08, 0.45], [0.3, 0.08, 0.89], 0.032, m.wood),
    ...beam([-0.3, 0.08, 0.86], [0, 0.08, 0.76], 0.026, m.yellow),
    ...beam([0, 0.08, 0.76], [0.3, 0.08, 0.86], 0.026, m.yellow),
  ];
  for (const [i, color] of [m.red, m.green, m.orange, m.pink].entries()) {
    const x = -0.23 + i * 0.145;
    const z = 0.76 + Math.abs(x) / 3;
    mesh.push(
      ...polygon(
        [
          [x - 0.055, 0.09, z + 0.016],
          [x + 0.055, 0.09, z - 0.016],
          [x, 0.125, z - 0.125],
        ],
        color,
      ),
    );
  }
  return mesh;
}

const STYLES: readonly ShopStyle[] = [
  {
    slug: 'chips-stall',
    wall: m.timber,
    roof: m.yellow,
    stripes: [m.yellow, m.white],
    display: friesCarton,
  },
  {
    slug: 'ice-cream-stall',
    wall: m.white,
    roof: m.blue,
    stripes: [m.blue, m.white],
    display: iceCreamCone,
  },
  {
    slug: 'candyfloss-stall',
    wall: m.purple,
    roof: m.red,
    stripes: [m.purple, m.white],
    display: candyflossCone,
  },
  {
    slug: 'balloon-stall',
    wall: m.blue,
    roof: m.red,
    stripes: [m.red, m.yellow],
    display: balloonBunch,
  },
  {
    slug: 'pizza-stall',
    wall: m.brick,
    roof: m.green,
    stripes: [m.green, m.white],
    display: pizzaWedge,
  },
  {
    slug: 'popcorn-stall',
    wall: m.red,
    roof: m.white,
    stripes: [m.red, m.white],
    display: popcornTub,
  },
  {
    slug: 'hat-stall',
    wall: m.green,
    roof: m.orange,
    stripes: [m.orange, m.white],
    display: topHat,
  },
  {
    slug: 'souvenir-stall',
    wall: m.stone,
    roof: m.blue,
    stripes: [m.blue, m.yellow],
    display: souvenirPennants,
  },
];

export const SHOP_STALL_MODELS: readonly FacilityModel[] = STYLES.map((style) => ({
  key: `facilities/${style.slug}`,
  frames: 4,
  build: (frame: number): Mesh => [
    ...counterBooth(style.wall, style.roof, frame),
    ...stripedCanopy(...style.stripes),
    ...style.display(frame),
  ],
}));
