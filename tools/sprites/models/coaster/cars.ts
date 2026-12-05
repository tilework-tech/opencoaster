import {
  beam,
  box,
  cylinder,
  loft,
  mapMesh,
  material,
  polygon,
  rotateX,
  rotateY,
  rotateZ,
} from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { ramp } from '../../palette';
import { rolled, toLevels } from './frames';
import {
  CAR_PITCH_DEGREES,
  SUSPENDED_CABINS,
  SWING_PIVOT,
  carBankDegrees,
} from '../../../../src/render/coaster-art';
import type { CoasterFamily } from '../../../../src/render/coaster-art';

export const CAR_HEADINGS = 8;
export const CAR_PITCH_NAMES = [
  'down90',
  'down60',
  'down25',
  'flat',
  'up25',
  'up60',
  'up90',
] as const;
export const CAR_BANK_NAMES = ['level', 'left', 'right', 'inverted'] as const;

const mat = (name: string): Material => material(ramp(name));
const metal = (name: string): Material => material(ramp(name), { finish: 'metal' });
const chassis = metal('glass');
const steel = metal('steel');
const tyre = mat('gloom');
const lamp = material(ramp('yellow'), { fixedLevel: 4 });
const upholstery = mat('glass');

interface CarLook {
  length: number;
  width: number;
  body: Material;
  trim: Material;
  seat: Material;
  nose?: Material;
  rows: number;
  hull?:
    | 'round'
    | 'saddle'
    | 'sled'
    | 'high-seat'
    | 'hanging'
    | 'swinging'
    | 'prone'
    | 'reclined'
    | 'wing'
    | 'boat'
    | 'timber'
    | 'looping'
    | 'mine'
    | 'streamlined'
    | 'mouse';
  bakedRiders?: true;
}

function carLook(
  length: number,
  width: number,
  rows: number,
  colors: readonly [body: string, trim: string, seat: string],
  hull?: CarLook['hull'],
): CarLook {
  return {
    length,
    width,
    rows,
    body: mat(colors[0]),
    trim: mat(colors[1]),
    seat: mat(colors[2]),
    hull,
  };
}

function suspendedLook(family: CoasterFamily, colors: readonly [string, string, string]): CarLook {
  const { length, width, rows, swinging } = SUSPENDED_CABINS.get(family)!;
  return carLook(length, width, rows, colors, swinging ? 'swinging' : 'hanging');
}

const CAR_LOOKS: Record<CoasterFamily, CarLook> = {
  wood: {
    length: 0.17,
    width: 0.2,
    body: mat('orange'),
    trim: mat('yellow'),
    seat: mat('wood'),
    rows: 2,
    hull: 'timber',
    bakedRiders: true,
  },
  steel: {
    length: 0.17,
    width: 0.2,
    body: mat('red'),
    trim: mat('white'),
    seat: mat('steel'),
    rows: 2,
    hull: 'looping',
    bakedRiders: true,
  },
  junior: {
    length: 0.15,
    width: 0.17,
    body: mat('yellow'),
    trim: mat('blue'),
    seat: mat('steel'),
    rows: 2,
    bakedRiders: true,
  },
  mouse: {
    length: 0.16,
    width: 0.15,
    body: mat('steel'),
    trim: mat('white'),
    seat: mat('purple'),
    rows: 1,
    hull: 'mouse',
    bakedRiders: true,
  },
  coil: {
    length: 0.19,
    width: 0.2,
    body: mat('orange'),
    trim: mat('steel'),
    seat: mat('white'),
    rows: 2,
    nose: mat('yellow'),
  },
  quarry: {
    length: 0.19,
    width: 0.19,
    body: mat('wood'),
    trim: mat('yellow'),
    seat: mat('steel'),
    rows: 2,
    hull: 'mine',
  },
  summit: {
    length: 0.18,
    width: 0.19,
    body: mat('purple'),
    trim: mat('foam'),
    seat: mat('blue'),
    rows: 2,
    nose: mat('pink'),
  },
  saddle: {
    length: 0.2,
    width: 0.13,
    body: mat('green'),
    trim: mat('yellow'),
    seat: mat('timber'),
    rows: 1,
    nose: mat('yellow'),
    hull: 'saddle',
  },
  skyline: {
    length: 0.22,
    width: 0.24,
    body: mat('blue'),
    trim: mat('foam'),
    seat: mat('steel'),
    rows: 2,
    nose: mat('orange'),
  },
  switchback: {
    length: 0.15,
    width: 0.16,
    body: mat('red'),
    trim: mat('timber'),
    seat: mat('wood'),
    rows: 1,
    nose: mat('yellow'),
  },
  whirlpool: {
    length: 0.2,
    width: 0.2,
    body: mat('pink'),
    trim: mat('yellow'),
    seat: mat('purple'),
    rows: 1,
    hull: 'round',
  },
  boardwalk: {
    length: 0.19,
    width: 0.21,
    body: mat('timber'),
    trim: mat('white'),
    seat: mat('green'),
    rows: 2,
  },
  alpine: {
    length: 0.24,
    width: 0.15,
    body: mat('white'),
    trim: mat('blue'),
    seat: mat('steel'),
    rows: 2,
    nose: mat('orange'),
    hull: 'sled',
  },
  'iron-vortex': carLook(0.21, 0.22, 2, ['red', 'yellow', 'steel'], 'looping'),
  cloudbreaker: carLook(0.24, 0.24, 2, ['white', 'blue', 'steel'], 'streamlined'),
  'horizon-giant': carLook(0.25, 0.25, 2, ['orange', 'white', 'blue'], 'streamlined'),
  'cliff-plunge': carLook(0.17, 0.31, 1, ['blue', 'red', 'white'], 'wing'),
  highstep: carLook(0.19, 0.21, 2, ['green', 'yellow', 'white'], 'high-seat'),
  'night-talon': suspendedLook('night-talon', ['purple', 'orange', 'steel']),
  'canopy-swing': suspendedLook('canopy-swing', ['green', 'yellow', 'wood']),
  'lantern-gliders': suspendedLook('lantern-gliders', ['yellow', 'red', 'steel']),
  crosswind: suspendedLook('crosswind', ['red', 'white', 'blue']),
  'kite-switchback': suspendedLook('kite-switchback', ['blue', 'foam', 'orange']),
  'rail-pulse': suspendedLook('rail-pulse', ['steel', 'pink', 'purple']),
  'sunray-flight': carLook(0.23, 0.26, 1, ['yellow', 'orange', 'blue'], 'prone'),
  'starboard-glide': carLook(0.24, 0.21, 1, ['foam', 'blue', 'orange'], 'reclined'),
  'axis-shift': carLook(0.2, 0.36, 1, ['steel', 'yellow', 'pink'], 'wing'),
  'ribbon-roll': carLook(0.23, 0.14, 1, ['purple', 'white', 'blue'], 'reclined'),
  'pinwheel-dash': carLook(0.2, 0.22, 1, ['pink', 'foam', 'blue'], 'round'),
  'timber-turnabout': carLook(0.22, 0.19, 2, ['timber', 'red', 'yellow'], 'timber'),
  'estuary-run': carLook(0.24, 0.24, 2, ['green', 'foam', 'wood'], 'boat'),
  'pocket-sled': carLook(0.22, 0.15, 1, ['orange', 'white', 'steel'], 'sled'),
  'magline-loop': carLook(0.21, 0.21, 2, ['red', 'purple', 'yellow']),
  'pressure-spike': carLook(0.26, 0.2, 2, ['white', 'orange', 'blue'], 'sled'),
  'echo-drop': carLook(0.2, 0.19, 2, ['blue', 'steel', 'foam']),
};

/** Turn a small cylinder on its side, around a wheel axle parallel to the track ties. */
function wheel(
  x: number,
  y: number,
  z: number,
  radius: number,
  width: number,
  mat: Material,
): Mesh {
  return mapMesh(
    cylinder(0, 0, -width / 2, width / 2, radius, radius, 8, mat, { capBottom: true }),
    ([u, v, h]) => [x + u, y + h, z - v],
  );
}

function bogies(l: number, w: number): Mesh {
  const mesh: Mesh = [];
  for (const x of [-l * 0.62, l * 0.62]) {
    mesh.push(...box([x - 0.025, -w, 0.027], [x + 0.025, w, 0.051], chassis));
    for (const side of [-1, 1]) {
      mesh.push(
        ...wheel(x, side * w, 0.026, 0.026, 0.027, tyre),
        ...wheel(x, side * (w + 0.014), 0.026, 0.014, 0.011, steel),
      );
    }
  }
  return mesh;
}

function shoulderRestraints(x: number, w: number, z: number, trim: Material): Mesh {
  const mesh: Mesh = [];
  for (const seat of [-w * 0.48, w * 0.48]) {
    const half = w * 0.27;
    for (const side of [-1, 1]) {
      const y = seat + side * half;
      mesh.push(
        ...beam([x, y, z + 0.047], [x + 0.034, y, z + 0.039], 0.018, trim),
        ...beam([x + 0.034, y, z + 0.039], [x + 0.052, y, z - 0.024], 0.016, trim),
      );
    }
    mesh.push(
      ...beam(
        [x + 0.052, seat - half, z - 0.024],
        [x + 0.052, seat + half, z - 0.024],
        0.017,
        trim,
      ),
    );
  }
  return mesh;
}

export function carRiderMesh(x: number, y: number, z: number, row: number, raised: boolean): Mesh {
  const shirt = mat(row % 2 === 0 ? 'foam' : 'yellow');
  const skin = mat(row % 2 === 0 ? 'skin' : 'animal-chestnut');
  const hair = mat(row % 2 === 0 ? 'wood' : 'gloom');
  const mesh = [
    ...cylinder(x, y, z, z + 0.072, 0.022, 0.027, 6, shirt),
    ...cylinder(x + 0.005, y, z + 0.067, z + 0.117, 0.022, 0.024, 8, skin),
    ...cylinder(x + 0.002, y, z + 0.11, z + 0.133, 0.025, 0.018, 8, hair),
  ];
  for (const side of [-1, 1]) {
    const elbow: Vec3 = [x + 0.02, y + side * 0.03, z + (raised ? 0.104 : 0.036)];
    const hand: Vec3 = [
      x + (raised ? 0.008 : 0.049),
      elbow[1] + side * 0.008,
      z + (raised ? 0.168 : 0.053),
    ];
    mesh.push(
      ...beam([x, y + side * 0.02, z + 0.061], elbow, 0.019, shirt),
      ...beam(elbow, hand, 0.018, skin),
    );
  }
  return mesh;
}

function bodySection(x: number, w: number, belt: number, top: number): Vec3[] {
  return [
    [x, -w * 0.73, 0.035],
    [x, -w, belt],
    [x, -w * 0.87, top],
    [x, w * 0.87, top],
    [x, w, belt],
    [x, w * 0.73, 0.035],
    [x, -w * 0.73, 0.035],
  ];
}

function sculptedBody(l: number, w: number, look: CarLook): Mesh {
  const tail = bodySection(-l, w * 0.83, 0.063, 0.09);
  const middle = bodySection(-l * 0.61, w, 0.07, 0.1);
  const shoulder = bodySection(l * 0.37, w, 0.067, 0.095);
  const roundedNose = look.hull === 'streamlined' || look.hull === 'sled' || look.hull === 'boat';
  const tip = bodySection(l, w * (roundedNose ? 0.43 : 0.83), 0.057, roundedNose ? 0.076 : 0.094);
  const mesh = [
    ...loft(tail, middle, look.body),
    ...loft(middle, shoulder, look.body),
    ...loft(shoulder, tip, look.body),
    ...polygon(tail.slice(0, -1).reverse(), look.body),
    ...polygon(tip.slice(0, -1), look.trim),
  ];
  for (const [from, to] of [
    [tail, middle],
    [middle, shoulder],
    [shoulder, tip],
  ]) {
    for (const side of [1, 4]) mesh.push(...beam(from[side], to[side], 0.015, look.trim));
  }
  return mesh;
}

/** Bogie above the cabin. The track model places its rails one height level above the car path. */
function cabinSuspension(l: number, w: number, look: CarLook): Mesh {
  return [
    ...beam([-l * 0.6, 0, 0.26], [-l * 0.8, 0, 0.105], 0.05, look.trim),
    ...beam([l * 0.6, 0, 0.26], [l * 0.8, 0, 0.105], 0.05, look.trim),
    ...box([-l * 0.95, -w * 0.94, 0.024], [l * 0.95, w * 0.94, 0.056], look.body),
    ...box([-l * 0.72, -w * 0.32, 0.052], [l * 0.72, w * 0.32, 0.1], chassis),
  ];
}

/** One car centred on the rail line, nose toward +x, standing on the rails (z = 0 is rail level). */
function carShape(family: CoasterFamily, pitch: number, trailing: boolean): Mesh {
  const look = CAR_LOOKS[family];
  const l = look.length / 2;
  const w = look.width / 2;
  const dark = mat('steel');
  if (look.hull === 'hanging' || look.hull === 'swinging' || look.hull === 'prone') {
    const mesh = cabinSuspension(l, w, look);
    if (look.hull === 'prone') {
      for (const side of [-1, 1]) {
        const y = side * w * 0.5;
        mesh.push(
          ...box([-l, y - 0.042, 0.03], [l, y + 0.042, 0.08], look.seat),
          ...box([l * 0.6, y - 0.036, 0.078], [l * 1.25, y + 0.036, 0.105], look.trim),
        );
      }
    } else {
      for (let row = 0; row < look.rows; row++) {
        const x = -l + (2 * l * row) / look.rows;
        mesh.push(
          ...box([x, -w * 0.81, 0.051], [x + 0.026, w * 0.81, 0.158], look.seat),
          ...box([x + 0.022, -w * 0.79, 0.055], [x + 0.053, w * 0.79, 0.076], upholstery),
          ...shoulderRestraints(x, w, 0.138, look.trim),
        );
      }
      for (const side of [-1, 1]) {
        const y = side * w;
        mesh.push(...beam([-l, y, 0.05], [l, y * 0.92, 0.058], 0.022, look.trim));
      }
    }
    return mesh;
  }
  if (look.hull === 'reclined') {
    return [
      ...box([-l, -w, 0.03], [l, w, 0.07], look.body),
      ...box([-l, -w * 0.7, 0.07], [l * 0.7, w * 0.7, 0.105], look.seat),
      ...box([-l, -w, 0.1], [-l * 0.72, w, 0.16], look.trim),
      ...box([l * 0.68, -w, 0.07], [l, w, 0.12], look.trim),
    ];
  }
  if (look.hull === 'wing') {
    const mesh = [
      ...box([-l, -w, 0.037], [l, w, 0.07], look.body),
      ...box([-l, -0.05, 0.01], [l, 0.05, 0.085], dark),
    ];
    for (const side of [-1, 1]) {
      const y = side * w * 0.68;
      mesh.push(
        ...box([-l, y - 0.041, 0.07], [-l + 0.05, y + 0.041, 0.15], look.seat),
        ...box([l - 0.042, y - 0.045, 0.07], [l + 0.015, y + 0.045, 0.114], look.trim),
      );
    }
    return mesh;
  }
  if (look.hull === 'round') {
    return [
      ...cylinder(0, 0, 0.02, 0.08, 0.075, w, 12, look.body),
      ...cylinder(0, 0, 0.08, 0.12, w, w + 0.015, 12, look.trim, { capTop: false }),
      ...box([-0.038, -0.065, 0.08], [0.038, 0.065, 0.128], look.seat),
    ];
  }
  const out = [...sculptedBody(l, w, look), ...bogies(l, w)];
  if (look.hull === 'timber' || look.hull === 'mouse') {
    const timber = look.hull === 'timber';
    out.push(
      ...box([l - 0.015, -w * 0.85, 0.045], [l + 0.021, w * 0.85, 0.073], chassis),
      ...box([-l - 0.019, -0.021, 0.037], [-l + 0.02, 0.021, 0.058], steel),
    );
    for (const side of [-1, 1]) {
      const y = side * w * 0.57;
      out.push(
        ...box([l - 0.007, y - 0.018, 0.072], [l + 0.014, y + 0.018, 0.101], look.trim),
        ...box([l + 0.014, y - 0.013, 0.078], [l + 0.017, y + 0.013, 0.096], lamp),
      );
      if (timber)
        out.push(
          ...beam(
            [-l * 0.72, side * w * 0.93, 0.097],
            [l * 0.53, side * w * 0.93, 0.097],
            0.018,
            look.trim,
          ),
        );
    }
  }
  if (look.hull === 'mine') {
    if (trailing) {
      // Open ore tub with outward-flared plank sides and exposed steel straps.
      for (const side of [-1, 1]) {
        const y = side * w;
        out.push(
          ...polygon(
            [
              [-l, y * 0.75, 0.055],
              [-l, y, 0.11],
              [l, y, 0.11],
              [l, y * 0.75, 0.055],
            ],
            look.body,
          ),
          ...beam([-l, y, 0.11], [l, y, 0.11], 0.017, look.trim),
        );
        for (const x of [-l * 0.63, l * 0.58])
          out.push(...beam([x, y * 0.78, 0.055], [x, y, 0.11], 0.018, steel));
      }
    } else {
      // A brass-collared mine locomotive with a headlamp, chimney and front buffer.
      out.push(
        ...box([l * 0.18, -w * 0.48, 0.08], [l * 0.89, w * 0.48, 0.146], steel),
        ...cylinder(l * 0.59, 0, 0.135, 0.191, 0.019, 0.021, 8, chassis),
        ...cylinder(l * 0.59, 0, 0.184, 0.2, 0.027, 0.026, 8, look.trim),
        ...box([l * 0.89, -0.02, 0.104], [l * 1.08, 0.02, 0.137], lamp),
        ...box([l * 0.86, -w * 0.88, 0.046], [l * 1.16, w * 0.88, 0.069], chassis),
      );
    }
    out.push(...box([-l - 0.028, -0.017, 0.042], [-l + 0.015, 0.017, 0.06], steel));
  }
  if (look.hull === 'saddle') {
    out.push(
      ...box([-0.065, -0.026, 0.11], [0.045, 0.026, 0.145], look.seat),
      ...box([0.041, -0.018, 0.11], [0.075, 0.018, 0.185], look.body),
      ...box([0.061, -0.022, 0.16], [0.103, 0.022, 0.195], look.trim),
    );
  }
  if (look.hull === 'boat') {
    out.push(
      ...polygon(
        [
          [l, -w, 0.035],
          [l + 0.06, 0, 0.12],
          [l, w, 0.035],
        ],
        look.body,
      ),
      ...beam([l, -w, 0.11], [l + 0.06, 0, 0.12], 0.026, look.trim),
      ...beam([l + 0.06, 0, 0.12], [l, w, 0.11], 0.026, look.trim),
    );
  }
  if (look.hull === 'sled') {
    out.push(
      ...box([-l, -w, 0.015], [l + 0.04, -w + 0.014, 0.041], look.trim),
      ...box([-l, w - 0.014, 0.015], [l + 0.04, w, 0.041], look.trim),
    );
  }
  const rowSpacing = (look.length - 0.05) / look.rows;
  for (let row = 0; row < look.rows; row++) {
    const x = -l + 0.035 + row * rowSpacing;
    if (look.hull === 'mine' && !trailing && row > 0) break;
    out.push(
      ...box([x, -w + 0.025, 0.075], [x + 0.03, w - 0.025, 0.135], look.seat),
      ...box([x + 0.05, -w + 0.02, 0.075], [x + 0.058, w - 0.02, 0.125], look.trim),
    );
    if (look.hull === 'high-seat') {
      for (const y of [-w * 0.55, w * 0.55])
        out.push(
          ...box([x, y - 0.028, 0.08], [x + 0.025, y + 0.028, 0.235], look.trim),
          ...box([x + 0.025, y - 0.026, 0.15], [x + 0.058, y + 0.026, 0.175], look.seat),
        );
    }
    if (look.hull === 'looping') out.push(...shoulderRestraints(x, w, 0.145, look.trim));
    if (look.bakedRiders) {
      const raised = pitch <= -2 && (look.hull === 'timber' || look.hull === 'mouse');
      for (const side of [-1, 1])
        out.push(
          ...carRiderMesh(x + 0.023, side * w * 0.51, 0.114, row + Number(side > 0), raised),
        );
    }
  }

  if (look.nose) {
    out.push(
      ...box([l - 0.015, -0.03, 0.075], [l + 0.03, 0.03, 0.105], look.nose),
      ...box([-l + 0.02, -w + 0.01, 0.115], [-l + 0.05, -w + 0.04, 0.16], look.nose),
      ...box([-l + 0.02, w - 0.04, 0.115], [-l + 0.05, w - 0.01, 0.16], look.nose),
    );
  }
  return out;
}

/** A car at one of 8 world headings, pitched and rolled to sit on track of the given class. */
export function carMesh(
  family: CoasterFamily,
  heading: number,
  pitch: number,
  bank: number,
  trailing = false,
): Mesh {
  const look = CAR_LOOKS[family];
  const swinging = look.hull === 'swinging';
  const hangs = swinging || look.hull === 'hanging' || look.hull === 'prone';
  const frame = rolled([0, 1, 0], [0, 0, 1], carBankDegrees(bank, swinging));
  const pivot = swinging ? SWING_PIVOT : 0;
  const roll = (p: Vec3): Vec3 => [
    p[0],
    p[1] * frame.right[1] + (p[2] - pivot) * frame.up[1],
    p[1] * frame.right[2] + (p[2] - pivot) * frame.up[2] + pivot,
  ];
  const rolledMesh = mapMesh(carShape(family, pitch, trailing), roll);
  if (hangs) {
    const length = look.length * 0.375;
    const bogie = mapMesh(bogies(length, 0.093), ([x, y, z]) => [x, y, z + 0.24]);
    rolledMesh.push(...(swinging ? bogie : mapMesh(bogie, roll)));
  }
  const pitched = rotateY(rolledMesh, (-CAR_PITCH_DEGREES[pitch + 3] * Math.PI) / 180, 0, 0);
  return toLevels(rotateZ(pitched, (heading / CAR_HEADINGS) * Math.PI * 2));
}

/** A single rider whose boots hang below the open seat, pivoting with the car. */
export function suspendedRiderMesh(
  heading: number,
  pitch: number,
  bank: number,
  swinging: boolean,
): Mesh {
  const mesh = carRiderMesh(0, 0, 0, 0, false);
  for (const side of [-1, 1]) {
    const y = side * 0.017;
    const knee: Vec3 = [0.049, y, -0.016];
    const ankle: Vec3 = [0.065, y, -0.087];
    mesh.push(
      ...beam([0.004, y, 0.006], knee, 0.027, upholstery),
      ...beam(knee, ankle, 0.023, steel),
      ...box([0.051, y - 0.014, -0.099], [0.089, y + 0.014, -0.077], tyre),
    );
  }
  const rolledRider = rotateX(mesh, (-carBankDegrees(bank, swinging) * Math.PI) / 180, 0, 0);
  const pitched = rotateY(rolledRider, (-CAR_PITCH_DEGREES[pitch + 3] * Math.PI) / 180, 0, 0);
  return toLevels(rotateZ(pitched, (heading * Math.PI) / 4));
}
