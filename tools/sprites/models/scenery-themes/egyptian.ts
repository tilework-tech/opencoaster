import { beam, box, cylinder, material, PHYSICAL_Z, polygon, quad } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import { botanicalFoliageMaterial, leafCluster } from '../botanical-trees';
import { edge, ellipsoid, line, square, turn } from './landmark-mesh';

const clamp = (v: number): number => (v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v));

/** Warm sun-baked Nile sandstone with horizontal sedimentary strata & dressed ashlar joints. */
const sand: Material = material(ramp('animal-gold'), {
  finish: 'masonry',
  rgbShader: ([x, y, z], normal) => {
    const pz = z / PHYSICAL_Z;
    const along = Math.abs(normal[0]) > Math.abs(normal[1]) ? y : x;
    const course = pz * 9.5;
    const row = Math.floor(course);
    const fz = course - row;
    const block = along * 4.2 + (row & 1) * 0.5;
    const col = Math.floor(block);
    const fx = block - col;
    const isVert = Math.abs(normal[2]) < 0.55;
    const seam = isVert && (fz < 0.095 || fx < 0.075);
    const strata = Math.sin(pz * 36 + along * 4) * 9;
    const bVar = (hash2(col, row, 401) - 0.5) * 22;
    const grit = (hash2(Math.floor(along * 48), Math.floor(pz * 48), 409) - 0.5) * 14;
    if (seam) return [clamp(144 + grit * 0.4), clamp(114 + grit * 0.4), clamp(76 + grit * 0.4)];
    const d = strata + bVar + grit + (isVert && fz > 0.88 ? 8 : 0);
    return [clamp(204 + d), clamp(168 + d * 0.88), clamp(112 + d * 0.68)];
  },
});

/** Pale weathered Tura desert limestone with fine dressed stone grain. */
const limestone: Material = material(ramp('animal-ivory'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const grit = (hash2(Math.floor((x + y) * 44), Math.floor(pz * 44), 419) - 0.5) * 16;
    const slab = Math.abs(((((x - y) * 4.5) % 1) + 1) % 1) < 0.05 ? -18 : 0;
    const d = grit + slab;
    return [clamp(216 + d), clamp(198 + d * 0.94), clamp(162 + d * 0.86)];
  },
});

/** Sun-baked dark ochre relief & weathered shadow sandstone. */
const shadow: Material = material(ramp('timber'), {
  finish: 'masonry',
  levelBias: -0.3,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const grit = (hash2(Math.floor(x * 46), Math.floor((y + pz) * 46), 421) - 0.5) * 18;
    return [clamp(146 + grit), clamp(110 + grit * 0.82), clamp(72 + grit * 0.65)];
  },
});

/** Burnished hammered antique Egyptian electrum/gold (warm metallic, zero neon yellow). */
const gold: Material = material(ramp('yellow'), {
  finish: 'metal',
  levelBias: 0.15,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const sheen = Math.sin((x - y) * 18 + pz * 16) * 16;
    const hammer = (hash2(Math.floor(x * 48), Math.floor((y + pz) * 48), 431) - 0.5) * 16;
    const d = sheen + hammer;
    return [clamp(218 + d), clamp(174 + d * 0.84), clamp(66 + d * 0.5)];
  },
});

/** Museum-grade deep royal lapis lazuli with subtle whisper-fine mineral pyrite shimmer. */
const lapis: Material = material(ramp('blue'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const pyrite = hash2(Math.floor((x + y) * 58), Math.floor(pz * 58), 433);
    const grain = (hash2(Math.floor(x * 44), Math.floor((y + pz) * 44), 439) - 0.5) * 16;
    if (pyrite > 0.968) return [150, 132, 92];
    return [clamp(44 + grain * 0.6), clamp(70 + grain * 0.8), clamp(130 + grain)];
  },
});

/** Antique glazed Egyptian turquoise faience ceramic. */
const turquoise: Material = material(ramp('foam'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const glaze = Math.sin((x + y) * 20 + pz * 16) * 12;
    const grit = (hash2(Math.floor(x * 46), Math.floor((y + pz) * 46), 443) - 0.5) * 14;
    const d = glaze + grit;
    return [clamp(62 + d * 0.7), clamp(142 + d), clamp(136 + d * 0.96)];
  },
});

/** Polished carved Nile black-basalt granite with crystalline mineral speckle. */
const basalt: Material = material(ramp('animal-slate'), {
  finish: 'masonry',
  levelBias: -0.3,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const speck = (hash2(Math.floor(x * 58), Math.floor((y + pz) * 58), 449) - 0.5) * 22;
    return [clamp(56 + speck), clamp(58 + speck), clamp(68 + speck * 1.05)];
  },
});

/** Natural sunlit desert-oasis turquoise-slate spring water. */
const water: Material = material(ramp('signal'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const r = Math.hypot(x - 0.5, y - 0.5);
    const rip = Math.sin(r * 36 - pz * 14) * 12 + Math.cos((x + y) * 22) * 8;
    return [clamp(62 + rip), clamp(118 + rip), clamp(126 + rip)];
  },
});

const waterSpray: Material = material(ramp('foam'), {
  finish: 'glass',
  levelBias: 0.2,
  rgbShader: ([x, y, z]) => {
    const s = Math.sin((z / PHYSICAL_Z) * 40 + (x + y) * 20) * 14;
    return [clamp(186 + s), clamp(216 + s), clamp(224 + s * 0.8)];
  },
});

/** Ringed date-palm trunk bark with diamond frond-scar ridges. */
const palmBark: Material = material(ramp('wood'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const ring = (((pz * 18) % 1) + 1) % 1;
    const ridge = ring < 0.25 ? -24 : ring > 0.78 ? 14 : 0;
    const grain = (hash2(Math.floor((x + y) * 38), Math.floor(pz * 38), 457) - 0.5) * 18;
    const d = ridge + grain;
    return [clamp(112 + d), clamp(78 + d * 0.78), clamp(52 + d * 0.62)];
  },
});

const flameOuter: Material = material(ramp('orange'), {
  fixedLevel: 4,
  rgbShader: ([x, y, z]) => {
    const f = Math.sin((z / PHYSICAL_Z) * 28 + (x + y) * 18) * 16;
    return [clamp(238), clamp(128 + f), clamp(36 + f * 0.4)];
  },
});

const flameInner: Material = material(ramp('yellow'), {
  fixedLevel: 4,
  rgbShader: ([x, y, z]) => {
    const f = Math.cos((z / PHYSICAL_Z) * 32 - (x - y) * 18) * 14;
    return [252, clamp(216 + f), clamp(96 + f)];
  },
});

const palmSun = botanicalFoliageMaterial('grass', [24, 52, 22], [52, 86, 36], [92, 126, 48], {
  seed: 3401,
  zMin: 0.1,
  zMax: 1.8,
  freq: 14,
  canopyR: 0.65,
  fringe: 0.3,
});
const palmDeep = botanicalFoliageMaterial('green', [18, 42, 20], [38, 70, 30], [70, 102, 42], {
  seed: 3402,
  zMin: 0.1,
  zMax: 1.8,
  freq: 14,
  canopyR: 0.65,
  fringe: 0.28,
});

function dawnPyramid(): Mesh {
  const courses = Array.from({ length: 14 }, (_, course) => {
    const z = 0.12 + course * 0.197;
    const radius = 1.41 - course * 0.091;
    return [
      ...square(1, 1, z, z + 0.036, radius, radius - 0.014, shadow),
      ...square(
        1,
        1,
        z + 0.036,
        z + 0.197,
        radius,
        radius - 0.077,
        course % 3 === 0 ? limestone : sand,
      ),
    ];
  }).flat();
  return [
    // Stepped dressed limestone desert terrace base
    ...box([-0.47, -0.47, 0], [2.47, 2.47, 0.12], limestone),
    ...courses,
    // Lapis collar & gleaming burnished electrum/gold pyramidion capstone
    ...square(1, 1, 2.86, 2.93, 0.16, 0.142, lapis),
    ...square(1, 1, 2.93, 3.34, 0.144, 0, gold),
    // Entrance sanctuary pylon with flanking lotus colonnettes & winged sun lintel
    ...box([2.18, 0.66, 0.12], [2.45, 1.34, 0.62], sand),
    ...box([2.442, 0.78, 0.12], [2.466, 1.22, 0.48], basalt),
    ...box([2.425, 0.68, 0.49], [2.478, 1.32, 0.58], lapis),
    ...box([2.42, 0.66, 0.58], [2.482, 1.34, 0.635], gold),
    ...ellipsoid([2.465, 1.0, 0.54], [0.024, 0.085, 0.055], gold, 10),
    ...[0.72, 1.28].flatMap((py) => [
      ...cylinder(2.42, py, 0.12, 0.5, 0.044, 0.038, 10, limestone),
      ...cylinder(2.42, py, 0.48, 0.54, 0.048, 0.058, 10, turquoise),
    ]),
  ];
}

function royalHead(x: number, y: number, base: number, size: number): Mesh {
  const p = (dx: number, dy: number, dz: number): Vec3 => [
    x + dx * size,
    y + dy * size,
    base + dz * size,
  ];
  return [
    // Smooth sculpted nemes headdress dome & facial head mass
    ...ellipsoid(p(-0.08, 0, 0.32), [size * 0.3, size * 0.34, size * 0.4], lapis, 16),
    ...ellipsoid(p(0.085, 0, 0.295), [size * 0.23, size * 0.23, size * 0.31], sand, 16),
    // Sculpted nose bridge, lips & ceremonial braided Pharaoh beard
    ...polygon([p(0.265, -0.058, 0.37), p(0.355, 0, 0.255), p(0.265, 0.058, 0.37)], limestone),
    ...box(p(0.265, -0.08, 0.13), p(0.29, 0.08, 0.16), shadow),
    ...beam(p(0.21, 0, 0.07), p(0.24, 0, -0.09), size * 0.08, lapis),
    ...beam(p(0.22, 0, 0.02), p(0.245, 0, -0.04), size * 0.086, gold),
    // Kohl-lined almond eyes & pleated royal lapis-and-gold nemes lappets
    ...[-1, 1].flatMap((side) => [
      ...beam(p(0.255, side * 0.078, 0.385), p(0.235, side * 0.175, 0.365), size * 0.028, basalt),
      ...ellipsoid(
        p(0.255, side * 0.115, 0.348),
        [size * 0.024, size * 0.042, size * 0.022],
        limestone,
        8,
      ),
      ...polygon(
        [
          p(-0.19, side * 0.28, 0.49),
          p(0.16, side * 0.265, 0.475),
          p(0.175, side * 0.39, -0.04),
          p(-0.235, side * 0.31, 0.06),
        ],
        lapis,
      ),
      ...[0.06, 0.145, 0.23, 0.315, 0.4, 0.48].flatMap((z) =>
        beam(
          p(-0.195, side * (0.352 - z * 0.16), z),
          p(0.175, side * (0.385 - z * 0.23), z),
          size * 0.032,
          gold,
        ),
      ),
    ]),
    // Golden royal headband & coiled uraeus cobra hood crest
    ...beam(p(-0.22, 0, 0.625), p(0.225, 0, 0.575), size * 0.052, gold),
    ...line([p(0.22, 0, 0.56), p(0.26, 0, 0.65), p(0.235, 0, 0.74)], size * 0.068, gold),
    ...ellipsoid(p(0.25, 0, 0.72), [size * 0.045, size * 0.06, size * 0.055], turquoise, 8),
  ];
}

/** Smooth 10-band sculpted ellipsoid for monumental Sphinx & Pharaoh forms. */
function smoothDome([x, y, z]: Vec3, [rx, ry, rz]: Vec3, mat: Material, segs = 18): Mesh {
  const rings = 10;
  const layers: Vec3[][] = [];
  for (let b = 0; b <= rings; b++) {
    const phi = (b / rings) * Math.PI;
    const sp = Math.sin(phi);
    const cp = Math.cos(phi);
    const layer: Vec3[] = [];
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      layer.push([x + Math.cos(a) * rx * sp, y + Math.sin(a) * ry * sp, Math.max(0, z - cp * rz)]);
    }
    layers.push(layer);
  }
  const out: Mesh = [];
  for (let b = 0; b < rings; b++) {
    const lo = layers[b]!;
    const hi = layers[b + 1]!;
    for (let s = 0; s < segs; s++) {
      const sn = (s + 1) % segs;
      out.push(...quad([lo[s]!, lo[sn]!, hi[sn]!, hi[s]!], mat));
    }
  }
  return out;
}

function sphinx(): Mesh {
  return [
    // Stepped dressed temple terrace with inlaid lapis side trim
    ...box([-0.46, -0.46, 0], [2.45, 1.45, 0.095], shadow),
    ...box([-0.43, -0.42, 0.095], [2.43, 1.42, 0.18], limestone),
    // Smooth 10-band anatomically sculpted recumbent lion body (haunches, spine, ribcage, chest)
    ...smoothDome([0.52, 0.5, 0.46], [0.88, 0.6, 0.34], sand, 18),
    ...smoothDome([0.08, 0.5, 0.42], [0.46, 0.54, 0.32], limestone, 16),
    ...smoothDome([1.3, 0.5, 0.59], [0.45, 0.48, 0.48], sand, 18),
    // Broad sculpted gold & turquoise pectoral collar across the Sphinx's chest
    ...smoothDome([1.58, 0.5, 0.68], [0.22, 0.36, 0.16], lapis, 14),
    ...smoothDome([1.62, 0.5, 0.74], [0.19, 0.32, 0.11], gold, 14),
    // Outstretched monumental forelegs & carved lion paws with articulated toes
    ...[-1, 1].flatMap((side) => {
      const y = 0.5 + side * 0.38;
      return [
        ...smoothDome([1.62, y, 0.31], [0.76, 0.21, 0.155], limestone, 16),
        ...smoothDome([2.19, y, 0.305], [0.24, 0.25, 0.155], sand, 14),
        ...[-0.12, 0, 0.12].flatMap((offset) =>
          beam([2.27, y + offset, 0.41], [2.41, y + offset, 0.33], 0.025, shadow),
        ),
      ];
    }),
    // Sculpted lion tail curving gracefully around the flank
    ...line(
      [
        [-0.22, 0.68, 0.38],
        [-0.31, 0.98, 0.23],
        [0.14, 1.22, 0.22],
        [0.66, 1.09, 0.27],
      ],
      0.078,
      sand,
    ),
    ...ellipsoid([0.68, 1.08, 0.27], [0.085, 0.065, 0.065], shadow, 8),
    ...royalHead(1.39, 0.5, 0.84, 0.92),
  ];
}

function guardian(): Mesh {
  return [
    // Stepped temple plinth with lapis collar
    ...box([-0.42, -0.38, 0], [0.42, 0.38, 0.13], sand),
    ...box([-0.35, -0.31, 0.13], [0.35, 0.31, 0.23], limestone),
    ...box([-0.31, -0.27, 0.22], [0.31, 0.27, 0.265], lapis),
    // Sculpted basalt legs with gold anklets
    ...[-0.115, 0.115].flatMap((y) => [
      ...ellipsoid([0.02, y, 0.31], [0.145, 0.072, 0.06], basalt, 10),
      ...cylinder(-0.045, y, 0.29, 0.98, 0.078, 0.072, 12, basalt),
      ...cylinder(-0.045, y, 0.35, 0.41, 0.086, 0.086, 12, gold),
    ]),
    // Pleated royal lapis shendyt kilt with inlaid gold belt & turquoise sash
    ...square(-0.055, 0, 0.93, 1.38, 0.205, 0.125, lapis),
    ...square(-0.055, 0, 1.32, 1.42, 0.148, 0.135, gold),
    ...box([0.07, -0.045, 0.94], [0.16, 0.045, 1.35], turquoise),
    // Sculpted basalt chest, broad gold-and-turquoise usekh collar & jackal head
    ...ellipsoid([-0.054, 0, 1.56], [0.185, 0.265, 0.245], basalt, 14),
    ...turn(
      -0.05,
      0,
      [
        [1.68, 0.235, gold],
        [1.74, 0.21, turquoise],
        [1.79, 0.165, gold],
      ],
      14,
    ),
    ...ellipsoid([-0.035, 0, 1.9], [0.145, 0.155, 0.22], basalt, 14),
    ...beam([0.02, 0, 1.86], [0.3, 0, 1.8], 0.102, basalt, 0.092),
    // Tall pointed jackal ears with lapis inner inlay & piercing golden eyes
    ...[-1, 1].flatMap((side) => [
      ...polygon(
        [
          [-0.15, side * 0.095, 2.01],
          [0.07, side * 0.152, 2.05],
          [-0.065, side * 0.15, 2.45],
        ],
        basalt,
      ),
      ...polygon(
        [
          [-0.075, side * 0.105, 2.09],
          [0.045, side * 0.148, 2.115],
          [-0.058, side * 0.152, 2.36],
        ],
        lapis,
      ),
      ...ellipsoid([0.115, side * 0.105, 1.95], [0.025, 0.03, 0.018], gold, 8),
    ]),
    // Sculpted arms holding golden was-scepter (left) and ankh (right)
    ...line(
      [
        [-0.04, -0.22, 1.62],
        [0.035, -0.245, 1.29],
        [0.18, -0.32, 1.35],
      ],
      0.092,
      basalt,
    ),
    ...line(
      [
        [-0.04, 0.22, 1.63],
        [0.01, 0.31, 1.37],
        [0.2, 0.335, 1.64],
      ],
      0.098,
      basalt,
    ),
    ...cylinder(0.215, 0.335, 0.24, 2.04, 0.025, 0.024, 10, gold),
    ...ellipsoid([0.215, 0.335, 2.09], [0.078, 0.072, 0.112], gold, 10),
    // Golden ankh in left hand
    ...beam([0.18, -0.32, 1.15], [0.18, -0.32, 1.36], 0.026, gold),
    ...beam([0.18, -0.38, 1.28], [0.18, -0.26, 1.28], 0.024, gold),
    ...ellipsoid([0.18, -0.32, 1.39], [0.025, 0.045, 0.055], gold, 8),
  ];
}

/** Incised decorative Egyptian hieroglyphic ankh & scarab motifs on a +x-facing stone face. */
function relief(x: number, y: number, z: number, size: number): Mesh {
  const p = (dy: number, dz: number): Vec3 => [x, y + dy * size, z + dz * size];
  return [
    ...line(
      [p(-0.11, 0.02), p(-0.2, 0.3), p(-0.05, 0.48), p(0.1, 0.3), p(-0.11, 0.02), p(-0.02, -0.32)],
      size * 0.078,
      shadow,
    ),
    ...beam(p(-0.24, -0.07), p(0.14, -0.07), size * 0.072, shadow),
  ];
}

function obelisk(): Mesh {
  return [
    ...square(0, 0, 0, 0.12, 0.36, 0.36, shadow),
    ...square(0, 0, 0.12, 0.24, 0.3, 0.285, limestone),
    ...square(0, 0, 0.24, 0.32, 0.255, 0.255, lapis),
    ...square(0, 0, 0.32, 0.355, 0.24, 0.23, gold),
    ...square(0, 0, 0.355, 2.15, 0.188, 0.126, sand),
    // Golden collar & gleaming burnished pyramidion apex
    ...square(0, 0, 2.12, 2.165, 0.132, 0.13, turquoise),
    ...square(0, 0, 2.165, 2.5, 0.128, 0, gold),
    // Recessed hieroglyphic cartouche column along the +x face
    ...[0.6, 0.92, 1.24, 1.54, 1.84].flatMap((z) => relief(0.194 - z * 0.031, 0, z, 0.34)),
  ];
}

function column(x: number, y: number): Mesh {
  return [
    ...square(x, y, 0, 0.095, 0.19, 0.19, shadow),
    ...turn(
      x,
      y,
      [
        [0.09, 0.175, limestone],
        [0.16, 0.162, sand],
        [0.24, 0.145, sand],
        [1.06, 0.13, sand],
        [1.12, 0.142, gold],
        [1.18, 0.144, lapis],
        [1.24, 0.165, turquoise],
        [1.38, 0.215, turquoise],
        [1.43, 0.218, gold],
        [1.46, 0.19, limestone],
      ],
      16,
    ),
    // Bundled papyrus-reed vertical fluting around the shaft
    ...Array.from({ length: 12 }, (_, i) => {
      const a = (i / 12) * Math.PI * 2;
      return beam(
        [x + Math.cos(a) * 0.146, y + Math.sin(a) * 0.146, 0.23],
        [x + Math.cos(a) * 0.132, y + Math.sin(a) * 0.132, 1.07],
        0.022,
        limestone,
      );
    }).flat(),
  ];
}

function templeGate(): Mesh {
  return [
    // Twin battered Egyptian temple pylon towers with recessed relief panels & cavetto crowns
    ...[-0.31, 1.31].flatMap((x) => [
      ...box([x - 0.175, -0.35, 0], [x + 0.175, 0.35, 0.095], limestone),
      ...square(x, 0, 0.095, 0.22, 0.17, 0.155, shadow),
      ...square(x, 0, 0.22, 1.3, 0.155, 0.122, sand),
      ...square(x, 0, 1.29, 1.35, 0.128, 0.14, lapis),
      ...square(x, 0, 1.35, 1.44, 0.14, 0.172, gold),
      ...square(x, 0, 1.44, 1.54, 0.172, 0.175, limestone),
    ]),
    // Polychrome cavetto lintel & projecting golden cornice
    ...box([-0.38, -0.19, 1.04], [1.38, 0.19, 1.36], lapis),
    ...box([-0.41, -0.21, 1.02], [1.41, 0.21, 1.07], turquoise),
    ...box([-0.45, -0.25, 1.36], [1.45, 0.25, 1.435], gold),
    // Sculpted gilded winged solar disc spanning the temple gateway lintel
    ...ellipsoid([0.5, 0.22, 1.2], [0.125, 0.068, 0.105], gold, 14),
    ...[-1, 1].flatMap((side) => [
      ...quad(
        [
          [0.5, 0.23, 1.22],
          [0.5 + side * 0.54, 0.23, 1.35],
          [0.5 + side * 0.44, 0.23, 1.2],
          [0.5, 0.23, 1.16],
        ],
        gold,
      ),
      ...quad(
        [
          [0.5, 0.24, 1.18],
          [0.5 + side * 0.48, 0.24, 1.24],
          [0.5 + side * 0.38, 0.24, 1.12],
          [0.5, 0.24, 1.13],
        ],
        turquoise,
      ),
    ]),
  ];
}

function inscribedWall(): Mesh {
  return [
    ...edge(-0.49, 0.49, 0, 0.14, shadow),
    ...edge(-0.49, 0.49, 0.14, 0.9, sand),
    ...edge(-0.49, 0.49, 0.89, 0.99, lapis),
    ...edge(-0.49, 0.49, 0.99, 1.065, gold),
    // Three carved hieroglyphic relief panels with turquoise faience friezes
    ...[-0.33, 0, 0.33].flatMap((y) => [
      ...relief(0.476, y + 0.02, 0.59, 0.44),
      ...box([0.468, y - 0.105, 0.29], [0.484, y + 0.105, 0.335], shadow),
      ...box([0.468, y - 0.1, 0.82], [0.484, y + 0.1, 0.865], turquoise),
    ]),
  ];
}

function cornice(): Mesh {
  return [
    ...box([-0.485, -0.485, 0], [0.485, 0.485, 0.08], shadow),
    ...square(0, 0, 0.08, 0.21, 0.475, 0.41, sand),
    ...box([-0.425, -0.445, 0.21], [0.425, 0.445, 0.295], lapis),
    ...square(0, 0, 0.295, 0.395, 0.385, 0.31, limestone),
    ...box([-0.32, -0.33, 0.395], [0.32, 0.33, 0.445], gold),
    ...box([-0.14, -0.33, 0.445], [0.14, 0.33, 0.565], lapis),
    ...box([-0.15, -0.34, 0.555], [0.15, 0.34, 0.59], gold),
    // Polychrome turquoise faience reed accents along the cornice band
    ...[-0.28, -0.1, 0.1, 0.28].flatMap((y) => [
      ...box([0.416, y - 0.032, 0.212], [0.436, y + 0.032, 0.294], turquoise),
      ...box([y - 0.032, 0.436, 0.212], [y + 0.032, 0.454, 0.294], turquoise),
    ]),
  ];
}

function palm(x: number, y: number, h: number, seed: number): Mesh {
  const crown: Vec3 = [x + 0.12, y - 0.05, h];
  const trunkPts: Vec3[] = [
    [x, y, 0.07],
    [x - 0.055, y - 0.015, h * 0.35],
    [x + 0.01, y - 0.035, h * 0.7],
    crown,
  ];
  const out: Mesh = [];
  // Smooth tapering ringed date-palm trunk
  for (let i = 0; i + 1 < trunkPts.length; i++) {
    out.push(...beam(trunkPts[i]!, trunkPts[i + 1]!, 0.115 - i * 0.016, palmBark));
  }
  // 10 gracefully arching feathery botanical date-palm fronds (2-tier crown!)
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + (seed % 3) * 0.2;
    const upper = i % 2 === 0;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const len = upper ? 0.43 : 0.47;
    const lift = upper ? 0.17 : 0.09;
    const drop = upper ? -0.06 : -0.22;
    const mid: Vec3 = [crown[0] + dx * len * 0.52, crown[1] + dy * len * 0.52, h + lift];
    const end: Vec3 = [crown[0] + dx * len, crown[1] + dy * len, h + drop];
    const w = 0.088;
    out.push(
      ...polygon([crown, [mid[0] - dy * w, mid[1] + dx * w, mid[2] - 0.04], end, mid], palmSun),
      ...polygon([crown, mid, end, [mid[0] + dy * w, mid[1] - dx * w, mid[2] - 0.04]], palmDeep),
    );
  }
  // Lush botanical crown tuft + hanging golden date clusters
  out.push(
    ...leafCluster([crown[0], crown[1], h + 0.06], [0.22, 0.22, 0.14], palmSun, palmDeep, seed, 8),
    ...ellipsoid([crown[0] + 0.06, crown[1] + 0.04, h - 0.06], [0.065, 0.065, 0.085], gold, 8),
    ...ellipsoid([crown[0] - 0.05, crown[1] - 0.04, h - 0.07], [0.06, 0.06, 0.08], shadow, 8),
  );
  return out;
}

function oasis(): Mesh {
  return [
    // Contoured 20-segment desert sandbank rim & weathered limestone shoreline boulders
    ...cylinder(0.48, 0.48, 0, 0.105, 0.98, 0.96, 20, sand),
    ...cylinder(0.5, 0.5, 0.095, 0.112, 0.74, 0.74, 20, water),
    ...cylinder(0.47, 0.46, 0.106, 0.118, 0.52, 0.52, 18, turquoise),
    ...cylinder(0.44, 0.42, 0.114, 0.122, 0.36, 0.36, 16, water),
    // Shoreline desert stones
    ...[
      [-0.22, 0.25, 0.14],
      [1.16, 0.78, 0.13],
      [0.65, 1.24, 0.12],
      [-0.1, 0.95, 0.11],
    ].flatMap(([rx, ry, rr], i) =>
      ellipsoid([rx!, ry!, 0.12], [rr!, rr! * 0.85, 0.085], i % 2 ? limestone : shadow, 9),
    ),
    // Two tall graceful ringed date palms with lush botanical fronds
    ...palm(0.8, 0.12, 1.5, 3410),
    ...palm(0.36, 0.94, 1.12, 3420),
    // Lush botanical oasis reed & sedge clumps ringing the spring
    ...[
      [-0.19, 0.62],
      [1.17, 0.52],
      [0.18, 1.26],
      [1.1, 1.02],
    ].flatMap(([rx, ry], i) => [
      ...leafCluster([rx!, ry!, 0.22], [0.14, 0.14, 0.16], palmSun, palmDeep, 3430 + i, 7),
      ...beam([rx!, ry!, 0.1], [rx! + 0.04, ry! - 0.03, 0.38], 0.02, palmDeep),
    ]),
  ];
}

function brazier(): Mesh {
  return [
    ...square(0, 0, 0, 0.07, 0.24, 0.24, shadow),
    ...turn(
      0,
      0,
      [
        [0.065, 0.16, limestone],
        [0.14, 0.12, sand],
        [0.25, 0.078, sand],
        [0.32, 0.16, gold],
        [0.41, 0.25, shadow],
        [0.46, 0.265, turquoise],
        [0.5, 0.262, gold],
        [0.53, 0.205, basalt],
      ],
      16,
    ),
    ...ellipsoid([0, 0, 0.56], [0.15, 0.15, 0.085], flameOuter, 12),
    ...[
      [-0.08, -0.05, 0.84],
      [0.06, 0.04, 0.96],
      [-0.02, 0.08, 0.86],
    ].flatMap(([fx, fy, topZ], i) =>
      turn(
        fx!,
        fy!,
        [
          [0.53, 0.08, flameOuter],
          [0.7, 0.055, flameOuter],
          [topZ!, 0, i === 1 ? flameInner : flameOuter],
        ],
        8,
      ),
    ),
  ];
}

function scarabFountain(): Mesh {
  return [
    // 18-segment carved sandstone & gilded temple fountain basin with sunlit water
    ...turn(
      0,
      0,
      [
        [0, 0.39, shadow],
        [0.06, 0.465, sand],
        [0.16, 0.45, limestone],
        [0.205, 0.468, gold],
        [0.225, 0.38, water],
      ],
      18,
    ),
    // Sculpted iridescent lapis & turquoise sacred scarab beetle holding a golden solar orb
    ...ellipsoid([-0.05, 0, 0.35], [0.23, 0.165, 0.14], lapis, 14),
    ...ellipsoid([0.15, 0, 0.35], [0.105, 0.115, 0.095], gold, 12),
    ...[-1, 1].flatMap((side) => [
      ...ellipsoid([-0.045, side * 0.095, 0.385], [0.185, 0.075, 0.105], turquoise, 12),
      ...line(
        [
          [0.16, side * 0.065, 0.37],
          [0.265, side * 0.088, 0.425],
          [0.305, side * 0.16, 0.37],
        ],
        0.032,
        gold,
      ),
    ]),
    // Four parabolic sparkling water jets arching into frothy splash rings
    ...[
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ].flatMap(([x, y]) => [
      ...line(
        [
          [x * 0.14, y * 0.14, 0.48],
          [x * 0.25, y * 0.25, 0.44],
          [x * 0.33, y * 0.33, 0.34],
          [x * 0.37, y * 0.37, 0.228],
        ],
        0.022,
        waterSpray,
      ),
      ...ellipsoid([x * 0.37, y * 0.37, 0.228], [0.04, 0.04, 0.015], waterSpray, 7),
    ]),
  ];
}

export const EGYPTIAN_MODELS: Readonly<Record<string, () => Mesh>> = {
  'dune-archive-small': () => [
    ...square(0, 0, 0, 0.1, 0.3, 0.3, shadow),
    ...square(0, 0, 0.1, 0.14, 0.27, 0.26, limestone),
    ...square(0, 0, 0.14, 0.51, 0.24, 0.168, sand),
    ...relief(0.212, 0, 0.31, 0.42),
    ...square(0, 0, 0.51, 0.575, 0.175, 0.186, lapis),
    ...square(0, 0, 0.575, 0.63, 0.188, 0.16, turquoise),
    ...square(0, 0, 0.63, 0.69, 0.16, 0.04, gold),
  ],
  'dune-archive-large': templeGate,
  'dune-archive-wall': inscribedWall,
  'dune-archive-roof': cornice,
  'dune-archive-pyramid': dawnPyramid,
  'dune-archive-sphinx': sphinx,
  'dune-archive-anubis': guardian,
  'dune-archive-obelisk': obelisk,
  'dune-archive-columns': () => [...column(-0.07, -0.23), ...column(0.065, 0.232)],
  'dune-archive-oasis': oasis,
  'dune-archive-bust': () => [
    ...square(0, 0, 0, 0.12, 0.35, 0.34, limestone),
    ...square(0, 0, 0.12, 0.42, 0.31, 0.235, lapis),
    ...ellipsoid([0, 0, 0.435], [0.22, 0.39, 0.13], gold, 14),
    ...ellipsoid([0.02, 0, 0.465], [0.19, 0.34, 0.09], turquoise, 12),
    ...royalHead(0.012, 0, 0.47, 1.01),
  ],
  'dune-archive-brazier': brazier,
  'dune-archive-scarab': scarabFountain,
};
