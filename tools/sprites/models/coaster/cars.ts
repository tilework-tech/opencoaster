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

type Rgb3 = readonly [number, number, number];

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Glossy 24-bit automotive/fiberglass/clearcoat material for sculpted coaster cars.
 * Adds warm sunlit upper-left clearcoat specular sheen while keeping the rasterizer's
 * directional lighting and cool shadow roll-off intact.
 */
function glossCarMat(rampName: string, rgb: Rgb3, gloss = 0.65): Material {
  return material(ramp(rampName), {
    finish: 'paint',
    rgbShader: (_p, normal, ndotl) => {
      const up = Math.max(0, normal[2]);
      const fresnel = Math.pow(Math.max(0, ndotl), 3.0) * gloss * 48 + up * gloss * 14;
      return [
        clamp255(rgb[0] + fresnel * 1.05),
        clamp255(rgb[1] + fresnel * 0.96),
        clamp255(rgb[2] + fresnel * 0.82),
      ];
    },
  });
}

/** Rich lacquered hardwood / mahogany plank material with warm longitudinal wood grain. */
function timberCarMat(rampName: string, base: Rgb3, grain: Rgb3): Material {
  return material(ramp(rampName), {
    finish: 'wood',
    rgbShader: (p, normal, ndotl) => {
      const wave = Math.sin(p[0] * 38 + Math.sin(p[1] * 26) * 1.2) * 0.5 + 0.5;
      const plank = Math.abs(Math.floor(p[2] * 36)) % 2 === 0 ? 0.08 : -0.05;
      const t = Math.max(0, Math.min(1, wave * 0.42 + plank + 0.2));
      const spec = Math.pow(Math.max(0, ndotl), 3.4) * 28 + Math.max(0, normal[2]) * 8;
      return [
        clamp255(base[0] * (1 - t) + grain[0] * t + spec),
        clamp255(base[1] * (1 - t) + grain[1] * t + spec * 0.86),
        clamp255(base[2] * (1 - t) + grain[2] * t + spec * 0.65),
      ];
    },
  });
}

/** Brushed chrome / metallic alloy / burnished brass material with sharp sunlit glint. */
function alloyMat(rampName: string, rgb: Rgb3, sheen = 0.78): Material {
  return material(ramp(rampName), {
    finish: 'metal',
    rgbShader: (_p, normal, ndotl) => {
      const glint = Math.pow(Math.max(0, ndotl), 2.4) * sheen * 62 + Math.max(0, normal[2]) * 14;
      return [
        clamp255(rgb[0] + glint * 1.04),
        clamp255(rgb[1] + glint * 0.98),
        clamp255(rgb[2] + glint * 0.9),
      ];
    },
  });
}

const mat = (name: string): Material => material(ramp(name));
const chassis = alloyMat('glass', [48, 58, 76], 0.45);
const steel = alloyMat('steel', [152, 166, 184], 0.75);
const chrome = alloyMat('white', [214, 224, 236], 0.92);
const brass = alloyMat('yellow', [216, 174, 62], 0.85);
const iron = alloyMat('gloom', [44, 48, 60], 0.42);
const tyre = material(ramp('gloom'), {
  finish: 'masonry',
  rgbShader: () => [36, 38, 46],
});
const lamp = material(ramp('yellow'), {
  fixedLevel: 4,
  selfLitRgb: true,
  rgbShader: () => [255, 244, 178],
});
const upholstery = material(ramp('glass'), {
  finish: 'paint',
  rgbShader: () => [54, 62, 80],
});
const leatherSeat = material(ramp('wood'), {
  finish: 'paint',
  rgbShader: () => [124, 52, 42],
});

const RAMP_TO_RGB: Readonly<Record<string, Rgb3>> = {
  red: [204, 50, 48],
  orange: [222, 114, 42],
  yellow: [232, 188, 52],
  green: [54, 148, 84],
  blue: [54, 116, 202],
  purple: [128, 76, 186],
  pink: [218, 96, 148],
  white: [232, 232, 228],
  foam: [132, 214, 222],
  steel: [134, 148, 168],
  wood: [152, 92, 52],
  timber: [192, 144, 88],
};

function richPaint(name: string, gloss = 0.65): Material {
  const rgb = RAMP_TO_RGB[name];
  if (!rgb) return mat(name);
  if (name === 'wood' || name === 'timber') {
    return timberCarMat(name, rgb, name === 'wood' ? [108, 60, 32] : [148, 102, 56]);
  }
  return glossCarMat(name, rgb, gloss);
}

interface CarLook {
  length: number;
  width: number;
  body: Material;
  trim: Material;
  seat: Material;
  stripe?: Material;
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
    body: richPaint(colors[0], hull === 'timber' || hull === 'mine' ? 0.35 : 0.72),
    trim: richPaint(colors[1], 0.8),
    seat: richPaint(colors[2], 0.35),
    hull,
  };
}

function suspendedLook(family: CoasterFamily, colors: readonly [string, string, string]): CarLook {
  const { length, width, rows, swinging } = SUSPENDED_CABINS.get(family)!;
  return carLook(length, width, rows, colors, swinging ? 'swinging' : 'hanging');
}

const CAR_LOOKS: Record<CoasterFamily, CarLook> = {
  wood: {
    // Classic PTC curved bullnose wooden coaster train: deep lacquered cherry-mahogany + slender cream/gold pinstripes
    length: 0.22,
    width: 0.22,
    body: timberCarMat('orange', [176, 68, 34], [116, 40, 22]),
    trim: alloyMat('yellow', [228, 186, 68], 0.85),
    stripe: glossCarMat('white', [244, 236, 214], 0.55),
    seat: leatherSeat,
    rows: 2,
    hull: 'timber',
    bakedRiders: true,
  },
  steel: {
    // Sleek aero steel looping train: glossy candy-crimson fiberglass + pearl white stripes & OTSR harnesses
    length: 0.22,
    width: 0.22,
    body: glossCarMat('red', [208, 46, 46], 0.85),
    trim: glossCarMat('white', [240, 240, 238], 0.75),
    stripe: alloyMat('yellow', [238, 196, 68], 0.8),
    seat: upholstery,
    rows: 2,
    hull: 'looping',
    bakedRiders: true,
  },
  junior: {
    length: 0.18,
    width: 0.19,
    body: glossCarMat('yellow', [236, 192, 48], 0.78),
    trim: glossCarMat('blue', [50, 114, 204], 0.72),
    seat: upholstery,
    rows: 2,
    bakedRiders: true,
  },
  mouse: {
    length: 0.19,
    width: 0.18,
    body: glossCarMat('steel', [156, 174, 196], 0.82),
    trim: glossCarMat('white', [244, 242, 236], 0.75),
    stripe: glossCarMat('red', [212, 54, 52], 0.75),
    seat: glossCarMat('purple', [124, 72, 176], 0.45),
    rows: 1,
    hull: 'mouse',
    bakedRiders: true,
  },
  coil: {
    length: 0.22,
    width: 0.22,
    body: glossCarMat('orange', [224, 110, 38], 0.8),
    trim: chrome,
    seat: upholstery,
    rows: 2,
    nose: brass,
    hull: 'looping',
  },
  quarry: {
    // Timber mine-train locomotive + flared rustic cedar ore carts with brass lanterns & iron bands
    length: 0.22,
    width: 0.21,
    body: timberCarMat('wood', [148, 90, 48], [98, 56, 28]),
    trim: brass,
    seat: leatherSeat,
    rows: 2,
    hull: 'mine',
  },
  summit: {
    length: 0.21,
    width: 0.21,
    body: glossCarMat('purple', [132, 74, 192], 0.82),
    trim: glossCarMat('foam', [144, 224, 230], 0.75),
    seat: upholstery,
    rows: 2,
    nose: glossCarMat('pink', [228, 102, 158], 0.8),
    hull: 'streamlined',
  },
  saddle: {
    length: 0.21,
    width: 0.15,
    body: glossCarMat('green', [52, 150, 86], 0.75),
    trim: brass,
    seat: timberCarMat('timber', [176, 128, 76], [134, 92, 48]),
    rows: 1,
    nose: brass,
    hull: 'saddle',
  },
  skyline: {
    length: 0.24,
    width: 0.25,
    body: glossCarMat('blue', [48, 114, 204], 0.84),
    trim: glossCarMat('foam', [148, 226, 234], 0.78),
    seat: upholstery,
    rows: 2,
    nose: glossCarMat('orange', [234, 126, 46], 0.82),
    hull: 'streamlined',
  },
  switchback: {
    length: 0.18,
    width: 0.18,
    body: glossCarMat('red', [202, 52, 48], 0.72),
    trim: timberCarMat('timber', [196, 152, 92], [148, 108, 58]),
    seat: leatherSeat,
    rows: 1,
    nose: brass,
    hull: 'timber',
  },
  whirlpool: {
    length: 0.22,
    width: 0.22,
    body: glossCarMat('pink', [224, 96, 150], 0.78),
    trim: brass,
    seat: glossCarMat('purple', [124, 74, 182], 0.45),
    rows: 1,
    hull: 'round',
  },
  boardwalk: {
    length: 0.21,
    width: 0.22,
    body: timberCarMat('timber', [194, 146, 86], [146, 102, 52]),
    trim: glossCarMat('white', [244, 240, 228], 0.65),
    stripe: glossCarMat('green', [52, 146, 86], 0.6),
    seat: leatherSeat,
    rows: 2,
    hull: 'timber',
  },
  alpine: {
    length: 0.25,
    width: 0.17,
    body: glossCarMat('white', [238, 240, 244], 0.85),
    trim: glossCarMat('blue', [48, 116, 206], 0.8),
    seat: upholstery,
    rows: 2,
    nose: glossCarMat('orange', [232, 116, 44], 0.8),
    hull: 'sled',
  },
  'iron-vortex': carLook(0.23, 0.23, 2, ['red', 'yellow', 'steel'], 'looping'),
  cloudbreaker: carLook(0.25, 0.25, 2, ['white', 'blue', 'steel'], 'streamlined'),
  'horizon-giant': carLook(0.26, 0.25, 2, ['orange', 'white', 'blue'], 'streamlined'),
  'cliff-plunge': carLook(0.19, 0.32, 1, ['blue', 'red', 'white'], 'wing'),
  highstep: carLook(0.2, 0.22, 2, ['green', 'yellow', 'white'], 'high-seat'),
  'night-talon': suspendedLook('night-talon', ['purple', 'orange', 'steel']),
  'canopy-swing': suspendedLook('canopy-swing', ['green', 'yellow', 'wood']),
  'lantern-gliders': suspendedLook('lantern-gliders', ['yellow', 'red', 'steel']),
  crosswind: suspendedLook('crosswind', ['red', 'white', 'blue']),
  'kite-switchback': suspendedLook('kite-switchback', ['blue', 'foam', 'orange']),
  'rail-pulse': suspendedLook('rail-pulse', ['steel', 'pink', 'purple']),
  'sunray-flight': carLook(0.24, 0.27, 1, ['yellow', 'orange', 'blue'], 'prone'),
  'starboard-glide': carLook(0.25, 0.22, 1, ['foam', 'blue', 'orange'], 'reclined'),
  'axis-shift': carLook(0.21, 0.36, 1, ['steel', 'yellow', 'pink'], 'wing'),
  'ribbon-roll': carLook(0.24, 0.16, 1, ['purple', 'white', 'blue'], 'reclined'),
  'pinwheel-dash': carLook(0.21, 0.23, 1, ['pink', 'foam', 'blue'], 'round'),
  'timber-turnabout': carLook(0.23, 0.21, 2, ['timber', 'red', 'yellow'], 'timber'),
  'estuary-run': carLook(0.25, 0.25, 2, ['green', 'foam', 'wood'], 'boat'),
  'pocket-sled': carLook(0.23, 0.17, 1, ['orange', 'white', 'steel'], 'sled'),
  'magline-loop': carLook(0.22, 0.22, 2, ['red', 'purple', 'yellow'], 'looping'),
  'pressure-spike': carLook(0.26, 0.21, 2, ['white', 'orange', 'blue'], 'sled'),
  'echo-drop': carLook(0.22, 0.21, 2, ['blue', 'steel', 'foam'], 'streamlined'),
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
    cylinder(0, 0, -width / 2, width / 2, radius, radius, 10, mat, { capBottom: true }),
    ([u, v, h]) => [x + u, y + h, z - v],
  );
}

/** Cylinder aligned along the X axis (boiler barrels, headlamps, couplers). */
function xCyl(
  x0: number,
  x1: number,
  cy: number,
  cz: number,
  r0: number,
  r1: number,
  segs: number,
  m: Material,
): Mesh {
  return mapMesh(
    cylinder(0, 0, x0, x1, r0, r1, segs, m, { capBottom: true, capTop: true }),
    ([u, v, h]) => [h, cy + u, cz + v],
  );
}

/** Articulated rail-hugging road & upstop wheel bogie assemblies with sleek brushed-steel hubs. */
function bogies(l: number, w: number, heavy = false): Mesh {
  const mesh: Mesh = [];
  const r = heavy ? 0.031 : 0.025;
  // Underside longitudinal steel chassis spine + rear link coupler
  mesh.push(
    ...box([-l * 0.85, -w * 0.36, 0.028], [l * 0.82, w * 0.36, 0.048], chassis),
    ...xCyl(-l - 0.024, -l + 0.015, 0, 0.045, 0.013, 0.013, 6, steel),
  );
  for (const x of [-l * 0.62, l * 0.62]) {
    mesh.push(...box([x - 0.024, -w * 1.0, 0.026], [x + 0.024, w * 1.0, 0.05], chassis));
    for (const side of [-1, 1]) {
      mesh.push(
        ...wheel(x, side * w, r, r, 0.026, tyre),
        ...wheel(x, side * (w + 0.013), r, r * 0.42, 0.01, heavy ? brass : steel),
      );
    }
  }
  return mesh;
}

/** Sculpted contoured OTSR (over-the-shoulder restraint) horseshoe harnesses with dark chest pads. */
function shoulderRestraints(x: number, w: number, z: number, trim: Material): Mesh {
  const mesh: Mesh = [];
  for (const seat of [-w * 0.46, w * 0.46]) {
    const half = w * 0.25;
    // Ergonomic sculpted winged headrest behind shoulder hinge
    mesh.push(
      ...box(
        [x - 0.008, seat - half * 1.08, z - 0.012],
        [x + 0.016, seat + half * 1.08, z + 0.052],
        upholstery,
      ),
      ...box(
        [x - 0.004, seat - half * 0.85, z + 0.048],
        [x + 0.014, seat + half * 0.85, z + 0.068],
        trim,
      ),
    );
    for (const side of [-1, 1]) {
      const y = seat + side * half;
      // Curved padded horseshoe arches sweeping smoothly over rider shoulders down to chest grab bar
      mesh.push(
        ...beam([x + 0.006, y, z + 0.052], [x + 0.036, y, z + 0.046], 0.02, trim),
        ...beam([x + 0.036, y, z + 0.046], [x + 0.056, y, z + 0.012], 0.019, trim),
        ...beam([x + 0.056, y, z + 0.012], [x + 0.058, y, z - 0.024], 0.017, upholstery),
      );
    }
    // Horizontal contoured chest grab handle bar
    mesh.push(
      ...beam(
        [x + 0.058, seat - half, z - 0.024],
        [x + 0.058, seat + half, z - 0.024],
        0.018,
        chrome,
      ),
    );
  }
  return mesh;
}

const RIDER_SHIRTS: readonly Rgb3[] = [
  [54, 134, 214], // sky cobalt
  [234, 188, 56], // marigold gold
  [52, 162, 118], // park teal-emerald
  [218, 76, 68], // warm coral-red
  [148, 88, 198], // orchid violet
  [238, 136, 56], // sunlit tangerine
];

const RIDER_SKINS: readonly Rgb3[] = [
  [238, 188, 152],
  [182, 126, 88],
  [222, 168, 128],
  [146, 96, 68],
];

const RIDER_HAIRS: readonly Rgb3[] = [
  [64, 42, 32],
  [36, 30, 34],
  [186, 146, 72],
  [126, 64, 38],
];

export function carRiderMesh(x: number, y: number, z: number, row: number, raised: boolean): Mesh {
  const idx = Math.abs(row);
  const shirtRgb = RIDER_SHIRTS[idx % RIDER_SHIRTS.length]!;
  const skinRgb = RIDER_SKINS[idx % RIDER_SKINS.length]!;
  const hairRgb = RIDER_HAIRS[idx % RIDER_HAIRS.length]!;
  const shirt = glossCarMat('blue', shirtRgb, 0.25);
  const skin = glossCarMat('skin', skinRgb, 0.15);
  const hair = glossCarMat('wood', hairRgb, 0.2);

  const mesh = [
    ...cylinder(x, y, z, z + 0.076, 0.025, 0.031, 8, shirt),
    ...cylinder(x + 0.005, y, z + 0.071, z + 0.122, 0.024, 0.026, 10, skin),
    ...cylinder(x + 0.001, y, z + 0.114, z + 0.139, 0.028, 0.019, 10, hair),
  ];
  for (const side of [-1, 1]) {
    const elbow: Vec3 = [x + 0.021, y + side * 0.032, z + (raised ? 0.108 : 0.038)];
    const hand: Vec3 = [
      x + (raised ? 0.008 : 0.052),
      elbow[1] + side * 0.009,
      z + (raised ? 0.174 : 0.055),
    ];
    mesh.push(
      ...beam([x, y + side * 0.023, z + 0.064], elbow, 0.021, shirt),
      ...beam(elbow, hand, 0.019, skin),
    );
  }
  return mesh;
}

/** Smooth 8-point rounded cross-section for curved fiberglass & PTC wooden coaster hulls. */
function roundedSection(x: number, w: number, keel: number, belt: number, top: number): Vec3[] {
  return [
    [x, -w * 0.64, keel],
    [x, -w * 0.94, keel + (belt - keel) * 0.52],
    [x, -w, belt],
    [x, -w * 0.86, top],
    [x, w * 0.86, top],
    [x, w, belt],
    [x, w * 0.94, keel + (belt - keel) * 0.52],
    [x, w * 0.64, keel],
    [x, -w * 0.64, keel],
  ];
}

function sculptedBody(l: number, w: number, look: CarLook): Mesh {
  const aero =
    look.hull === 'streamlined' ||
    look.hull === 'looping' ||
    look.hull === 'sled' ||
    look.hull === 'boat';
  const bullnose = look.hull === 'timber' || look.hull === 'mouse';

  const stations: Vec3[][] = aero
    ? [
        roundedSection(-l, w * 0.84, 0.036, 0.072, 0.106),
        roundedSection(-l * 0.56, w, 0.034, 0.078, 0.114),
        roundedSection(l * 0.34, w, 0.034, 0.076, 0.108),
        roundedSection(l * 0.78, w * 0.76, 0.038, 0.068, 0.094),
        roundedSection(l * 1.12, w * 0.38, 0.044, 0.062, 0.076),
      ]
    : bullnose
      ? [
          roundedSection(-l, w * 0.86, 0.038, 0.074, 0.114),
          roundedSection(-l * 0.52, w, 0.036, 0.082, 0.12),
          roundedSection(l * 0.52, w, 0.036, 0.082, 0.12),
          roundedSection(l * 0.94, w * 0.9, 0.04, 0.08, 0.114),
          roundedSection(l * 1.16, w * 0.6, 0.046, 0.074, 0.098),
          roundedSection(l * 1.24, w * 0.3, 0.056, 0.07, 0.082),
        ]
      : [
          roundedSection(-l, w * 0.85, 0.036, 0.072, 0.104),
          roundedSection(-l * 0.55, w, 0.036, 0.078, 0.112),
          roundedSection(l * 0.42, w, 0.036, 0.076, 0.108),
          roundedSection(l, w * 0.78, 0.04, 0.068, 0.096),
        ];

  const mesh: Mesh = [];
  for (let i = 0; i + 1 < stations.length; i++) {
    mesh.push(...loft(stations[i]!, stations[i + 1]!, look.body));
  }
  mesh.push(
    ...polygon(stations[0]!.slice(0, -1).reverse(), look.body),
    ...polygon(stations.at(-1)!.slice(0, -1), look.trim),
  );

  // Sculpted slender side belt pinstripe hugging the hull curve without obscuring wood/fiberglass body
  const stripeMat = look.stripe ?? look.trim;
  const trimThickness = bullnose ? 0.011 : 0.014;
  for (let i = 0; i + 1 < stations.length; i++) {
    const a = stations[i]!;
    const b = stations[i + 1]!;
    for (const sideIdx of [2, 5]) {
      mesh.push(...beam(a[sideIdx]!, b[sideIdx]!, trimThickness, look.trim));
    }
    if (look.stripe) {
      for (const upperIdx of [3, 4]) {
        mesh.push(...beam(a[upperIdx]!, b[upperIdx]!, 0.009, stripeMat));
      }
    }
  }
  // Recessed cockpit floor deck + sculpted side gunwale bolsters
  mesh.push(...box([-l * 0.82, -w * 0.74, 0.056], [l * 0.58, w * 0.74, 0.078], upholstery));
  return mesh;
}

/** Sculpted overhead bogie & aerodynamic yoke spine for inverted/suspended coasters. */
function cabinSuspension(l: number, w: number, look: CarLook): Mesh {
  return [
    // Curved aerodynamic overhead suspension spine + twin angled steel support yokes
    ...beam([-l * 0.58, 0, 0.255], [-l * 0.78, 0, 0.102], 0.054, look.body),
    ...beam([l * 0.58, 0, 0.255], [l * 0.78, 0, 0.102], 0.054, look.body),
    ...beam([-l * 0.62, 0, 0.245], [l * 0.62, 0, 0.245], 0.044, chrome),
    // Sculpted yoke shoulder cowls
    ...box([-l * 0.82, -w * 0.55, 0.145], [l * 0.82, w * 0.55, 0.175], look.trim),
    // Contoured floorless seat carrier beam & glossy side aero pods
    ...box([-l * 0.98, -w * 0.98, 0.024], [l * 0.98, w * 0.98, 0.064], look.body),
    ...box([-l * 0.76, -w * 0.36, 0.056], [l * 0.76, w * 0.36, 0.108], chassis),
    // Aerodynamic front nose cone fairing on inverted carrier
    ...box([l * 0.88, -w * 0.68, 0.032], [l * 1.12, w * 0.68, 0.072], look.trim),
  ];
}

/** One car centred on the rail line, nose toward +x, standing on the rails (z = 0 is rail level). */
function carShape(family: CoasterFamily, pitch: number, trailing: boolean): Mesh {
  const look = CAR_LOOKS[family];
  const l = look.length / 2;
  const w = look.width / 2;

  if (look.hull === 'hanging' || look.hull === 'swinging' || look.hull === 'prone') {
    const mesh = cabinSuspension(l, w, look);
    if (look.hull === 'prone') {
      for (const side of [-1, 1]) {
        const y = side * w * 0.5;
        mesh.push(
          ...box([-l, y - 0.044, 0.032], [l, y + 0.044, 0.086], look.seat),
          ...box([l * 0.58, y - 0.038, 0.08], [l * 1.28, y + 0.038, 0.114], look.trim),
          ...beam([-l * 0.8, y, 0.086], [l * 0.65, y, 0.095], 0.018, chrome),
        );
      }
    } else {
      for (let row = 0; row < look.rows; row++) {
        const x = -l + (2 * l * row) / look.rows;
        mesh.push(
          ...box([x, -w * 0.84, 0.052], [x + 0.03, w * 0.84, 0.168], look.seat),
          ...box([x + 0.022, -w * 0.82, 0.056], [x + 0.058, w * 0.82, 0.082], upholstery),
          ...shoulderRestraints(x, w, 0.146, look.trim),
        );
      }
      for (const side of [-1, 1]) {
        const y = side * w;
        mesh.push(
          ...beam([-l, y, 0.052], [l, y * 0.92, 0.062], 0.024, look.trim),
          ...beam([-l * 0.8, y * 1.04, 0.04], [l * 0.8, y * 0.98, 0.044], 0.016, chrome),
        );
      }
    }
    return mesh;
  }

  if (look.hull === 'reclined') {
    const mesh = [
      ...sculptedBody(l, w, look),
      ...bogies(l, w),
      ...box([-l * 0.85, -w * 0.72, 0.072], [l * 0.72, w * 0.72, 0.112], look.seat),
      ...box([-l * 0.96, -w * 0.94, 0.104], [-l * 0.66, w * 0.94, 0.172], look.trim),
      ...box([l * 0.66, -w * 0.86, 0.074], [l * 1.02, w * 0.86, 0.128], look.trim),
      ...beam([-l * 0.6, -w * 0.75, 0.14], [l * 0.65, -w * 0.75, 0.12], 0.015, chrome),
      ...beam([-l * 0.6, w * 0.75, 0.14], [l * 0.65, w * 0.75, 0.12], 0.015, chrome),
    ];
    return mesh;
  }

  if (look.hull === 'wing') {
    const mesh = [
      ...bogies(l, w * 0.5),
      ...box([-l, -w, 0.038], [l, w, 0.076], look.body),
      ...box([-l * 1.08, -0.056, 0.018], [l * 1.12, 0.056, 0.094], chassis),
      ...box([l * 0.82, -0.044, 0.042], [l * 1.24, 0.044, 0.088], look.trim),
    ];
    for (const side of [-1, 1]) {
      const y = side * w * 0.68;
      mesh.push(
        ...box([-l, y - 0.046, 0.074], [-l + 0.054, y + 0.046, 0.162], look.seat),
        ...box([l - 0.044, y - 0.05, 0.074], [l + 0.022, y + 0.05, 0.122], look.trim),
        ...beam([-l + 0.03, y, 0.16], [l * 0.35, y, 0.124], 0.018, chrome),
      );
    }
    return mesh;
  }

  if (look.hull === 'round') {
    return [
      ...bogies(l * 0.8, w * 0.75),
      ...cylinder(0, 0, 0.024, 0.084, 0.08, w * 1.04, 14, look.body),
      ...cylinder(0, 0, 0.084, 0.128, w * 1.04, w + 0.018, 14, look.trim, { capTop: false }),
      ...cylinder(0, 0, 0.074, 0.088, w * 0.88, w * 0.88, 12, upholstery),
      ...box([-0.042, -0.072, 0.084], [0.042, 0.072, 0.142], look.seat),
      ...cylinder(0, 0, 0.084, 0.146, 0.02, 0.018, 8, chrome),
    ];
  }

  const out = [...sculptedBody(l, w, look), ...bogies(l, w, look.hull === 'mine')];

  if (look.hull === 'timber' || look.hull === 'mouse') {
    const timber = look.hull === 'timber';
    // Curved chrome tubular front bumper + PTC center brass headlamp & dual wing lamps
    out.push(
      ...beam([l * 1.12, -w * 0.72, 0.056], [l * 1.26, 0, 0.058], 0.015, chrome),
      ...beam([l * 1.26, 0, 0.058], [l * 1.12, w * 0.72, 0.056], 0.015, chrome),
      ...xCyl(l * 1.06, l * 1.26, 0, 0.088, 0.025, 0.019, 10, timber ? brass : look.trim),
      ...xCyl(l * 1.25, l * 1.3, 0, 0.088, 0.018, 0.018, 10, lamp),
    );
    for (const side of [-1, 1]) {
      const y = side * w * 0.56;
      out.push(
        ...xCyl(l * 0.94, l * 1.14, y, 0.094, 0.018, 0.018, 8, timber ? brass : chrome),
        ...xCyl(l * 1.13, l * 1.17, y, 0.094, 0.014, 0.014, 8, lamp),
      );
      if (timber) {
        // Slender gold/cream side grab rail without hiding the mahogany body panels
        out.push(
          ...beam(
            [-l * 0.76, side * w * 0.94, 0.122],
            [l * 0.56, side * w * 0.94, 0.122],
            0.013,
            look.trim,
          ),
        );
      }
    }
  }

  if (look.hull === 'looping' || look.hull === 'streamlined') {
    // Sleek fiberglass aerodynamic prow chin splitter, twin nose vents & tail spoiler fin
    out.push(
      ...beam([l * 0.86, -w * 0.72, 0.052], [l * 1.16, 0, 0.056], 0.018, chrome),
      ...beam([l * 1.16, 0, 0.056], [l * 0.86, w * 0.72, 0.052], 0.018, chrome),
      // Glossy aerodynamic front cowl stripe
      ...box([l * 0.62, -w * 0.24, 0.092], [l * 1.08, w * 0.24, 0.106], look.trim),
      // Rear aerodynamic fairing deck behind last row
      ...box([-l * 1.02, -w * 0.84, 0.102], [-l * 0.76, w * 0.84, 0.132], look.body),
      ...box([-l * 1.04, -w * 0.88, 0.126], [-l * 0.82, w * 0.88, 0.14], look.trim),
    );
  }

  if (look.hull === 'mine') {
    if (trailing) {
      // Outward-flared rustic cedar/oak ore tub with dark forged-iron ribs & brass corner rivets
      for (const side of [-1, 1]) {
        const y = side * w;
        out.push(
          ...polygon(
            [
              [-l, y * 0.74, 0.056],
              [-l, y * 1.06, 0.124],
              [l, y * 1.06, 0.124],
              [l, y * 0.74, 0.056],
            ],
            look.body,
          ),
          ...beam([-l, y * 1.06, 0.126], [l, y * 1.06, 0.126], 0.019, iron),
          ...beam([-l, y * 0.92, 0.092], [l, y * 0.92, 0.092], 0.012, brass),
        );
        for (const x of [-l * 0.72, 0, l * 0.68]) {
          out.push(...beam([x, y * 0.76, 0.056], [x, y * 1.08, 0.126], 0.019, iron));
        }
      }
      // Corner brass miner's lanterns on rear bulkhead
      for (const side of [-1, 1]) {
        out.push(
          ...cylinder(-l * 0.92, side * w * 0.88, 0.12, 0.156, 0.016, 0.014, 8, brass),
          ...cylinder(-l * 0.92, side * w * 0.88, 0.126, 0.148, 0.017, 0.017, 8, lamp),
        );
      }
    } else {
      // Cast-iron & brass mine-train steam locomotive with horizontal boiler, flared stack & glowing brass lantern!
      out.push(
        // Cylindrical iron boiler barrel + twin gleaming brass bands
        ...xCyl(l * 0.05, l * 0.96, 0, 0.126, 0.056, 0.054, 12, iron),
        ...xCyl(l * 0.28, l * 0.36, 0, 0.126, 0.06, 0.06, 12, brass),
        ...xCyl(l * 0.66, l * 0.74, 0, 0.126, 0.06, 0.06, 12, brass),
        // Tall Victorian flared diamond smokestack + brass crown collar
        ...cylinder(l * 0.68, 0, 0.168, 0.228, 0.022, 0.036, 10, iron),
        ...cylinder(l * 0.68, 0, 0.224, 0.242, 0.038, 0.032, 10, brass),
        // Polished brass steam dome
        ...cylinder(l * 0.26, 0, 0.17, 0.214, 0.028, 0.018, 10, brass),
        // Large brass front headlamp lantern with bright glowing lens
        ...box([l * 0.88, -0.028, 0.152], [l * 1.12, 0.028, 0.194], brass),
        ...box([l * 1.1, -0.022, 0.158], [l * 1.18, 0.022, 0.188], lamp),
        // Slatted front iron cowcatcher & heavy crimson/iron buffer beam
        ...box([l * 0.86, -w * 0.94, 0.044], [l * 1.18, w * 0.94, 0.072], iron),
        ...beam([l * 1.06, -w * 0.86, 0.038], [l * 1.28, 0, 0.036], 0.018, brass),
        ...beam([l * 1.06, w * 0.86, 0.038], [l * 1.28, 0, 0.036], 0.018, brass),
      );
    }
  }

  if (look.hull === 'saddle') {
    out.push(
      ...box([-0.068, -0.028, 0.114], [0.048, 0.028, 0.152], look.seat),
      ...box([0.042, -0.02, 0.114], [0.078, 0.02, 0.194], look.body),
      ...box([0.062, -0.024, 0.164], [0.108, 0.024, 0.202], look.trim),
      ...beam([0.068, -0.056, 0.184], [0.068, 0.056, 0.184], 0.014, chrome),
    );
  }

  if (look.hull === 'boat') {
    out.push(
      ...polygon(
        [
          [l, -w, 0.038],
          [l + 0.072, 0, 0.132],
          [l, w, 0.038],
        ],
        look.body,
      ),
      ...beam([l, -w, 0.116], [l + 0.072, 0, 0.132], 0.026, look.trim),
      ...beam([l + 0.072, 0, 0.132], [l, w, 0.116], 0.026, look.trim),
    );
  }

  if (look.hull === 'sled') {
    out.push(
      ...box([-l, -w * 1.02, 0.016], [l + 0.05, -w + 0.016, 0.044], chrome),
      ...box([-l, w - 0.016, 0.016], [l + 0.05, w * 1.02, 0.044], chrome),
      ...box([l * 0.4, -w * 0.56, 0.096], [l * 1.04, w * 0.56, 0.116], look.trim),
    );
  }

  // Sculpted contoured seat rows, cushioned headrests, restraints & expressive riders
  const rowSpacing = (look.length - 0.052) / look.rows;
  for (let row = 0; row < look.rows; row++) {
    const x = -l + 0.034 + row * rowSpacing;
    if (look.hull === 'mine' && !trailing && row > 0) break;
    // Cushioned bench seat + contoured seatback + twin raised headrests
    out.push(
      ...box([x - 0.004, -w + 0.022, 0.076], [x + 0.032, w - 0.022, 0.142], look.seat),
      ...box([x - 0.002, -w * 0.72, 0.138], [x + 0.024, -w * 0.14, 0.164], look.seat),
      ...box([x - 0.002, w * 0.14, 0.138], [x + 0.024, w * 0.72, 0.164], look.seat),
      // Ergonomic chrome / padded lap bar restraint
      ...beam([x + 0.054, -w + 0.022, 0.126], [x + 0.054, w - 0.022, 0.126], 0.016, chrome),
      ...beam([x + 0.054, -w + 0.026, 0.078], [x + 0.054, -w + 0.026, 0.126], 0.012, chassis),
      ...beam([x + 0.054, w - 0.026, 0.078], [x + 0.054, w - 0.026, 0.126], 0.012, chassis),
    );
    if (look.hull === 'high-seat') {
      for (const y of [-w * 0.55, w * 0.55])
        out.push(
          ...box([x, y - 0.03, 0.082], [x + 0.028, y + 0.03, 0.242], look.trim),
          ...box([x + 0.026, y - 0.028, 0.154], [x + 0.06, y + 0.028, 0.18], look.seat),
        );
    }
    if (look.hull === 'looping') out.push(...shoulderRestraints(x, w, 0.15, look.trim));
    if (look.bakedRiders) {
      const raised = pitch <= -2 && (look.hull === 'timber' || look.hull === 'mouse');
      for (const side of [-1, 1]) {
        const riderIdx = row * 2 + (side > 0 ? 1 : 0) + (family === 'steel' ? 2 : 0);
        out.push(...carRiderMesh(x + 0.026, side * w * 0.48, 0.118, riderIdx, raised));
      }
    }
  }

  if (look.nose) {
    out.push(
      ...xCyl(l * 0.82, l * 1.16, 0, 0.09, 0.032, 0.018, 8, look.nose),
      ...box([-l + 0.018, -w + 0.008, 0.118], [-l + 0.052, -w + 0.042, 0.168], look.nose),
      ...box([-l + 0.018, w - 0.042, 0.118], [-l + 0.052, w - 0.008, 0.168], look.nose),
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
    const bogie = mapMesh(bogies(length, 0.096), ([x, y, z]) => [x, y, z + 0.24]);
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
    const y = side * 0.019;
    const knee: Vec3 = [0.05, y, -0.016];
    const ankle: Vec3 = [0.066, y, -0.088];
    mesh.push(
      ...beam([0.004, y, 0.006], knee, 0.029, upholstery),
      ...beam(knee, ankle, 0.025, steel),
      ...box([0.051, y - 0.015, -0.1], [0.09, y + 0.015, -0.077], tyre),
    );
  }
  const rolledRider = rotateX(mesh, (-carBankDegrees(bank, swinging) * Math.PI) / 180, 0, 0);
  const pitched = rotateY(rolledRider, (-CAR_PITCH_DEGREES[pitch + 3] * Math.PI) / 180, 0, 0);
  return toLevels(rotateZ(pitched, (heading * Math.PI) / 4));
}
