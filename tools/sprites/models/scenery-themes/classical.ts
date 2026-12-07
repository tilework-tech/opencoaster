import { beam, box, cylinder, loft, material, PHYSICAL_Z, polygon, quad } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import { botanicalFoliageMaterial, leafCluster } from '../botanical-trees';
import { ellipsoid, line, turn } from './landmark-mesh';

const clamp = (v: number): number => (v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v));

/** Veined Carrara marble with subtle warm ivory body and delicate grey-taupe mineral veins. */
const marble: Material = material(ramp('animal-ivory'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const vein = Math.sin(x * 6.5 - y * 4.2 + pz * 8.5 + Math.sin(x * 13 + pz * 11) * 0.9);
    const streak = vein > 0.72 ? (vein - 0.72) * -58 : 0;
    const grit = (hash2(Math.floor(x * 48), Math.floor((y + pz) * 48), 11) - 0.5) * 12;
    const d = streak + grit;
    return [clamp(220 + d), clamp(213 + d * 0.98), clamp(199 + d * 0.94)];
  },
});

/** Fluted marble shaft shader adding crisp vertical carved flute shading around cylindrical shafts. */
const flutedMarble: Material = material(ramp('white'), {
  finish: 'masonry',
  rgbShader: ([x, y, z], normal) => {
    const pz = z / PHYSICAL_Z;
    const ang = Math.atan2(normal[1], normal[0]);
    const flute = Math.sin(ang * 16) * 18;
    const drum = Math.abs((((pz * 3.8) % 1) + 1) % 1) < 0.055 ? -18 : 0;
    const grit = (hash2(Math.floor((x + y) * 44), Math.floor(pz * 44), 19) - 0.5) * 10;
    const d = flute + drum + grit;
    return [clamp(216 + d), clamp(209 + d * 0.97), clamp(195 + d * 0.93)];
  },
});

/** Weathered Roman travertine ashlar stone with sedimentary pores and subtle dressed-block mortar. */
const travertine: Material = material(ramp('paving'), {
  finish: 'masonry',
  rgbShader: ([x, y, z], normal) => {
    const pz = z / PHYSICAL_Z;
    const along = Math.abs(normal[0]) > Math.abs(normal[1]) ? y : x;
    const course = pz * 10.5;
    const row = Math.floor(course);
    const fz = course - row;
    const block = along * 4.2 + (row & 1) * 0.5;
    const col = Math.floor(block);
    const fx = block - col;
    const isVert = Math.abs(normal[2]) < 0.55;
    const seam = isVert && (fz < 0.1 || fx < 0.075);
    const blockVar = (hash2(col, row, 29) - 0.5) * 24;
    const strata = Math.sin(pz * 34 + along * 5) * 7;
    const pore = (hash2(Math.floor(along * 46), Math.floor(pz * 46), 37) - 0.5) * 14;
    const damp = pz < 0.22 ? (0.22 - pz) * -45 : 0;
    if (seam) return [clamp(132 + pore * 0.4), clamp(120 + pore * 0.4), clamp(104 + pore * 0.4)];
    const d = blockVar + strata + pore + damp + (isVert && fz > 0.88 ? 10 : 0);
    return [clamp(192 + d), clamp(175 + d * 0.94), clamp(148 + d * 0.86)];
  },
});

/** Carved cornice limestone with warm chiseled finish. */
const limestone: Material = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const grit = (hash2(Math.floor(x * 42), Math.floor((y + pz) * 42), 43) - 0.5) * 18;
    const joint = Math.abs(((((x + y) * 4.5) % 1) + 1) % 1) < 0.05 ? -20 : 0;
    const d = grit + joint;
    return [clamp(202 + d), clamp(191 + d * 0.96), clamp(171 + d * 0.9)];
  },
});

/** Sun-baked terracotta Roman barrel roof tiles with curved channel shading & weathered tone variation. */
const terracotta: Material = material(ramp('brick'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const tilePan = Math.sin((x + y) * 28) * 14;
    const course = Math.floor(pz * 14);
    const fz = pz * 14 - course;
    const col = Math.floor((x - y) * 9);
    const tileVar = (hash2(col, course, 53) - 0.5) * 28;
    const overlap = fz < 0.14 ? -28 : fz > 0.86 ? 12 : 0;
    const d = tilePan + tileVar + overlap;
    return [clamp(168 + d), clamp(84 + d * 0.65), clamp(56 + d * 0.52)];
  },
});

/** Patinated antique Roman bronze with subtle verdigris weathering in fine pits. */
const bronze: Material = material(ramp('orange'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const patina = hash2(Math.floor((x + y) * 38), Math.floor(pz * 38), 61);
    const grain = (hash2(Math.floor(x * 52), Math.floor(y * 52 + pz * 24), 67) - 0.5) * 20;
    if (patina > 0.86)
      return [clamp(94 + grain * 0.5), clamp(122 + grain * 0.5), clamp(102 + grain * 0.5)];
    return [clamp(138 + grain), clamp(94 + grain * 0.8), clamp(54 + grain * 0.6)];
  },
});

/** Burnished antique temple gold with warm metallic sheen. */
const gold: Material = material(ramp('yellow'), {
  finish: 'metal',
  levelBias: 0.2,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const sheen = Math.sin((x - y) * 16 + pz * 14) * 14;
    const grit = (hash2(Math.floor(x * 46), Math.floor((y + pz) * 46), 73) - 0.5) * 16;
    const d = sheen + grit;
    return [clamp(218 + d), clamp(174 + d * 0.85), clamp(68 + d * 0.5)];
  },
});

/** Warm backlit golden hourglass sand. */
const sandGlow: Material = material(ramp('yellow'), {
  levelBias: 0.5,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const speck = (hash2(Math.floor(x * 64), Math.floor((y + pz) * 64), 79) - 0.5) * 24;
    return [clamp(228 + speck), clamp(188 + speck * 0.85), clamp(92 + speck * 0.5)];
  },
});

/** Deep shadowed bronze-door & recess dark finish. */
const darkWood: Material = material(ramp('wood'), {
  finish: 'wood',
  levelBias: -0.6,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const panel = Math.abs(((((x + y) * 10) % 1) + 1) % 1) < 0.08 ? -14 : 0;
    const grain = (hash2(Math.floor((x + y) * 32), Math.floor(pz * 50), 83) - 0.5) * 14;
    const d = panel + grain;
    return [clamp(68 + d), clamp(48 + d * 0.8), clamp(38 + d * 0.7)];
  },
});

/** Natural sunlit Mediterranean slate-teal fountain water (harmonized with PR #340 water). */
const water: Material = material(ramp('signal'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const r = Math.hypot(x, y);
    const ripple = Math.sin(r * 42 - pz * 18) * 14 + Math.cos((x - y) * 28) * 8;
    const glint = ripple > 15 ? 28 : 0;
    return [clamp(66 + ripple + glint), clamp(114 + ripple + glint), clamp(124 + ripple + glint)];
  },
});

/** Frothy sunlit falling water cascade stream. */
const waterCascade: Material = material(ramp('foam'), {
  finish: 'glass',
  levelBias: 0.3,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const streak = Math.sin(pz * 38 + (x + y) * 24) * 16;
    return [clamp(186 + streak), clamp(216 + streak), clamp(224 + streak * 0.8)];
  },
});

const laurelSun = botanicalFoliageMaterial('green', [26, 52, 24], [54, 88, 38], [94, 126, 54], {
  seed: 3101,
  zMin: 0.45,
  zMax: 1.45,
  freq: 15,
  canopyR: 0.32,
  fringe: 0.34,
});
const laurelDeep = botanicalFoliageMaterial('grass', [20, 42, 20], [42, 72, 32], [74, 106, 46], {
  seed: 3102,
  zMin: 0.45,
  zMax: 1.45,
  freq: 15,
  canopyR: 0.32,
  fringe: 0.3,
});

/** Molded stepped classical plinth base with recessed bevel risers. */
function classicalPlinth(x: number, y: number, rx: number, ry: number, h = 0.2): Mesh {
  return [
    ...box([x - rx, y - ry, 0], [x + rx, y + ry, h * 0.44], travertine),
    ...box(
      [x - rx * 0.96, y - ry * 0.96, h * 0.44],
      [x + rx * 0.96, y + ry * 0.96, h * 0.56],
      limestone,
    ),
    ...box([x - rx * 0.92, y - ry * 0.92, h * 0.56], [x + rx * 0.92, y + ry * 0.92, h], marble),
  ];
}

/** Smooth 16-segment fluted Ionic/Corinthian classical column with Attic base & carved capital. */
function column(x: number, y: number, z: number, height: number, r: number, detail = true): Mesh {
  const segs = detail ? 16 : 12;
  const out: Mesh = [
    // Square plinth + molded Attic torus-scotia-torus base
    ...box([x - r * 1.38, y - r * 1.38, z], [x + r * 1.38, y + r * 1.38, z + 0.065], travertine),
    ...turn(
      x,
      y,
      [
        [z + 0.062, r * 1.28, marble],
        [z + 0.095, r * 1.12, limestone],
        [z + 0.135, r * 1.2, marble],
        [z + 0.17, r * 1.0, flutedMarble],
        [z + height * 0.45, r * 0.96, flutedMarble],
        [z + height - 0.22, r * 0.82, flutedMarble],
        [z + height - 0.185, r * 0.94, gold],
        [z + height - 0.125, r * 1.14, marble],
        [z + height - 0.08, r * 1.24, limestone],
      ],
      segs,
    ),
    // Molded abacus cap
    ...box(
      [x - r * 1.32, y - r * 1.32, z + height - 0.082],
      [x + r * 1.32, y + r * 1.32, z + height],
      marble,
    ),
  ];
  if (detail) {
    // 8 carved acanthus/volute leaves ringing the capital neck
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      out.push(
        ...ellipsoid(
          [x + Math.cos(a) * r * 1.02, y + Math.sin(a) * r * 1.02, z + height - 0.13],
          [r * 0.28, r * 0.28, 0.055],
          i % 2 ? marble : limestone,
          7,
        ),
      );
    }
  }
  return out;
}

/** Layered Roman terracotta barrel-tile gable roof with ridge tiles, dentils & acroteria finials. */
function romanRoof(
  x: number,
  y: number,
  eave: number,
  halfWidth: number,
  halfLength: number,
  rise: number,
  infill?: Material,
): Mesh {
  const mesh: Mesh = [];
  // Two full sloped tile planes
  const leftSlope = quad(
    [
      [x - halfWidth, y - halfLength, eave],
      [x, y - halfLength, eave + rise],
      [x, y + halfLength, eave + rise],
      [x - halfWidth, y + halfLength, eave],
    ],
    terracotta,
  );
  const rightSlope = quad(
    [
      [x, y - halfLength, eave + rise],
      [x + halfWidth, y - halfLength, eave],
      [x + halfWidth, y + halfLength, eave],
      [x, y + halfLength, eave + rise],
    ],
    terracotta,
  );
  mesh.push(...leftSlope, ...rightSlope);

  // Raised terracotta imbrex barrel ribs running down both roof slopes
  const ribCount = Math.max(7, Math.round(halfLength * 11));
  for (let i = 0; i <= ribCount; i++) {
    const py = y - halfLength + (i / ribCount) * (halfLength * 2);
    mesh.push(
      ...beam([x - halfWidth, py, eave + 0.014], [x, py, eave + rise + 0.018], 0.024, terracotta),
      ...beam([x + halfWidth, py, eave + 0.014], [x, py, eave + rise + 0.018], 0.024, terracotta),
    );
  }
  // Ornate ridge beam + tiled ridge cap
  mesh.push(
    ...beam(
      [x, y - halfLength - 0.01, eave + rise + 0.015],
      [x, y + halfLength + 0.01, eave + rise + 0.015],
      0.055,
      bronze,
    ),
    ...beam(
      [x - halfWidth, y - halfLength, eave],
      [x - halfWidth, y + halfLength, eave],
      0.042,
      limestone,
    ),
    ...beam(
      [x + halfWidth, y - halfLength, eave],
      [x + halfWidth, y + halfLength, eave],
      0.042,
      limestone,
    ),
  );
  // Front & back gable tympanums with molded raking cornice & corner acroteria
  for (const side of [-1, 1]) {
    const py = y + side * halfLength;
    const tri: Vec3[] = [
      [x - halfWidth, py, eave],
      [x, py, eave + rise],
      [x + halfWidth, py, eave],
    ];
    if (infill) mesh.push(...polygon(tri, infill));
    mesh.push(...line(tri, 0.052, marble));
    // Apex & corner palmette acroteria ornaments
    mesh.push(
      ...ellipsoid([x, py, eave + rise + 0.055], [0.045, 0.03, 0.06], gold, 8),
      ...ellipsoid([x - halfWidth + 0.02, py, eave + 0.04], [0.032, 0.026, 0.045], bronze, 7),
      ...ellipsoid([x + halfWidth - 0.02, py, eave + 0.04], [0.032, 0.026, 0.045], bronze, 7),
    );
  }
  return mesh;
}

/** Smooth 13-voussoir classical molded stone arch with coffered soffit and projecting keystone. */
function classicalArch(
  cx: number,
  y: number,
  spring: number,
  radius: number,
  thickness: number,
  depth: number,
): Mesh {
  const count = 13;
  return Array.from({ length: count }, (_, i) => {
    const a0 = ((i + 0.02) / count) * Math.PI;
    const a1 = ((i + 0.98) / count) * Math.PI;
    const isKey = i === 6;
    const outer = radius + thickness + (isKey ? 0.055 : i % 2 === 0 ? 0.012 : 0);
    const dHalf = depth / 2 + (isKey ? 0.025 : 0);
    const sec = (a: number): Vec3[] => {
      const pt = (r: number, dy: number): Vec3 => [
        cx + Math.cos(a) * r,
        y + dy,
        spring + Math.sin(a) * r,
      ];
      return [
        pt(radius, -dHalf),
        pt(outer, -dHalf),
        pt(outer, dHalf),
        pt(radius, dHalf),
        pt(radius, -dHalf),
      ];
    };
    const s0 = sec(a0);
    const s1 = sec(a1);
    const mat = isKey ? gold : i % 3 === 1 ? limestone : marble;
    return [...loft(s0, s1, mat), ...polygon(s0.slice(0, 4), mat), ...polygon(s1.slice(0, 4), mat)];
  }).flat();
}

function hourglass(): Mesh {
  return [
    ...classicalPlinth(0, 0, 0.34, 0.32, 0.19),
    ...column(0, 0, 0.18, 0.45, 0.165, true),
    // Molded bronze base plate + glass & sand hourglass bulbs + top astrolabe finial
    ...turn(
      0,
      0,
      [
        [0.62, 0.185, bronze],
        [0.67, 0.195, gold],
        [0.71, 0.145, bronze],
        [0.82, 0.12, sandGlow],
        [0.92, 0.068, sandGlow],
        [0.97, 0.024, gold],
        [1.03, 0.088, sandGlow],
        [1.14, 0.145, gold],
        [1.18, 0.195, bronze],
        [1.22, 0.17, gold],
        [1.26, 0.06, bronze],
        [1.31, 0.015, gold],
      ],
      16,
    ),
    // 4 turned brass cage colonnettes with ring collars
    ...[-1, 1].flatMap((sx) =>
      [-1, 1].flatMap((sy) => [
        ...cylinder(sx * 0.135, sy * 0.135, 0.67, 1.18, 0.018, 0.018, 8, gold),
        ...ellipsoid([sx * 0.135, sy * 0.135, 0.93], [0.028, 0.028, 0.028], bronze, 8),
      ]),
    ),
  ];
}

function sundial(): Mesh {
  return [
    ...classicalPlinth(0.5, 0.5, 0.95, 0.95, 0.2),
    // Stepped circular Roman mosaic dial plinth & bronze zodiac rim
    ...turn(
      0.5,
      0.5,
      [
        [0.19, 0.86, terracotta],
        [0.3, 0.83, terracotta],
        [0.33, 0.8, bronze],
        [0.38, 0.77, travertine],
        [0.44, 0.75, marble],
      ],
      28,
    ),
    // Inner engraved bronze compass ring
    ...cylinder(0.5, 0.5, 0.44, 0.455, 0.52, 0.52, 24, travertine, { capTop: true }),
    ...cylinder(0.5, 0.5, 0.455, 0.468, 0.22, 0.2, 18, bronze, { capTop: true }),
    // Sculpted pierced bronze & gilt gnomon fin with ornate scroll strut & sun-disc crest
    ...polygon(
      [
        [0.06, 0.5, 0.45],
        [1.04, 0.5, 0.45],
        [0.06, 0.5, 1.44],
      ],
      gold,
    ),
    ...line(
      [
        [0.06, 0.5, 0.46],
        [0.06, 0.5, 1.44],
        [1.04, 0.5, 0.46],
        [0.06, 0.5, 0.46],
      ],
      0.052,
      bronze,
    ),
    // Decorative scroll brace & sun medallion on the gnomon
    ...beam([0.08, 0.5, 0.82], [0.58, 0.5, 0.47], 0.034, bronze),
    ...ellipsoid([0.24, 0.5, 0.84], [0.095, 0.036, 0.095], gold, 12),
    // 12 Roman-numeral radial bronze & gilt hour markers
    ...Array.from({ length: 12 }, (_, i) => {
      const a = (i * Math.PI) / 6;
      const major = i % 3 === 0;
      const pt = (r: number): Vec3 => [0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r, 0.462];
      return [
        ...beam(pt(major ? 0.5 : 0.6), pt(0.73), major ? 0.05 : 0.025, major ? gold : bronze),
        ...(major ? ellipsoid(pt(0.76), [0.032, 0.032, 0.028], bronze, 8) : []),
      ];
    }).flat(),
    // 4 corner classical stone bollards around the square podium
    ...[
      [-0.34, -0.34],
      [1.34, -0.34],
      [1.34, 1.34],
      [-0.34, 1.34],
    ].flatMap(([cx, cy]) => [
      ...cylinder(cx, cy, 0.19, 0.42, 0.075, 0.062, 10, marble),
      ...ellipsoid([cx, cy, 0.45], [0.068, 0.068, 0.068], bronze, 8),
    ]),
  ];
}

function colonnade(): Mesh {
  return [
    // Molded travertine sill base
    ...box([0.32, -0.485, 0], [0.492, 0.485, 0.115], travertine),
    ...box([0.335, -0.485, 0.115], [0.48, 0.485, 0.155], marble),
    // 5 finely turned fluted miniature columns
    ...[-0.375, -0.188, 0, 0.188, 0.375].flatMap((y) => column(0.41, y, 0.14, 0.67, 0.05, false)),
    // Molded marble architrave + dentils + patinated bronze coping rail
    ...box([0.328, -0.485, 0.805], [0.486, 0.485, 0.892], marble),
    ...Array.from({ length: 11 }, (_, i) => {
      const y = -0.44 + i * 0.088;
      return box([0.484, y - 0.018, 0.85], [0.498, y + 0.018, 0.895], limestone);
    }).flat(),
    ...box([0.32, -0.492, 0.892], [0.495, 0.492, 0.948], bronze),
  ];
}

function pediment(): Mesh {
  return [
    ...box([-0.465, -0.465, 0], [0.465, 0.465, 0.085], marble),
    ...romanRoof(0, 0, 0.08, 0.46, 0.46, 0.415, travertine),
    ...ellipsoid([0, 0.466, 0.23], [0.105, 0.025, 0.09], gold, 12),
    ...ellipsoid([0, 0.474, 0.23], [0.055, 0.022, 0.05], bronze, 10),
  ];
}

function portico(): Mesh {
  return [
    // Three-step grand crepidoma podium
    ...box([-0.465, -0.44, 0], [2.465, 1.44, 0.095], travertine),
    ...box([-0.385, -0.375, 0.095], [2.385, 1.375, 0.19], limestone),
    ...box([-0.3, -0.31, 0.19], [2.3, 1.31, 0.3], marble),
    // Recessed ashlar travertine temple cella with coffered bronze portal
    ...box([0.1, -0.27, 0.29], [1.9, 0.62, 1.63], travertine),
    ...box([0.56, 0.615, 0.3], [1.44, 0.66, 1.34], marble),
    ...box([0.64, 0.635, 0.3], [1.36, 0.675, 1.27], darkWood),
    // Bronze door center stile & gilded door bosses
    ...beam([1.0, 0.68, 0.31], [1.0, 0.68, 1.26], 0.032, bronze),
    ...[0.78, 1.22].flatMap((x) => [
      ...ellipsoid([x, 0.685, 0.72], [0.04, 0.022, 0.04], gold, 8),
      ...ellipsoid([x, 0.685, 1.05], [0.04, 0.022, 0.04], gold, 8),
    ]),
    // 12 fluted Corinthian-style columns (front hexastyle + back + side flanks)
    ...[-0.185, 0.21, 0.605, 1.395, 1.79, 2.185].flatMap((x) => [
      ...column(x, 1.08, 0.3, 1.32, 0.116, true),
      ...column(x, -0.17, 0.3, 1.32, 0.102, false),
    ]),
    // Side flank columns
    ...[0.24, 0.66].flatMap((y) => [
      ...column(-0.185, y, 0.3, 1.32, 0.105, false),
      ...column(2.185, y, 0.3, 1.32, 0.105, false),
    ]),
    // Full 3-tier Classical entablature: architrave + triglyph frieze + dentil cornice
    ...box([-0.34, -0.33, 1.615], [2.34, 1.29, 1.72], marble),
    ...box([-0.355, -0.345, 1.72], [2.355, 1.31, 1.81], limestone),
    // Sculpted triglyph tablets & bronze frieze metope medallions along the front facade
    ...Array.from({ length: 9 }, (_, i) => {
      const fx = -0.2 + i * 0.3;
      return [
        ...box([fx - 0.036, 1.305, 1.725], [fx + 0.036, 1.335, 1.805], travertine),
        ...(i < 8 ? ellipsoid([fx + 0.15, 1.318, 1.765], [0.042, 0.018, 0.032], bronze, 8) : []),
      ];
    }).flat(),
    ...box([-0.385, -0.37, 1.808], [2.385, 1.345, 1.875], marble),
    // Deeply ribbed terracotta barrel-tile gable roof with acroteria
    ...romanRoof(1, 0.485, 1.87, 1.42, 0.855, 0.635, marble),
    // Recessed tympanum sunburst & laurel sculpture relief on front gable
    ...ellipsoid([1, 1.352, 2.13], [0.22, 0.045, 0.165], gold, 14),
    ...ellipsoid([1, 1.372, 2.13], [0.11, 0.038, 0.09], bronze, 12),
    ...[-0.55, 0.55].flatMap((dx) =>
      ellipsoid([1 + dx, 1.348, 2.02], [0.18, 0.03, 0.065], travertine, 10),
    ),
    // Grand front marble approach stair with flanking cheek walls & bronze braziers
    ...[0, 1, 2, 3].flatMap((i) =>
      box(
        [0.34 + i * 0.05, 1.15 - i * 0.055, i * 0.072],
        [1.66 - i * 0.05, 1.445 - i * 0.065, (i + 1) * 0.075],
        i % 2 ? marble : travertine,
      ),
    ),
    ...[0.28, 1.72].flatMap((cx) => [
      ...box([cx - 0.06, 1.24, 0], [cx + 0.06, 1.45, 0.34], limestone),
      ...ellipsoid([cx, 1.36, 0.38], [0.055, 0.055, 0.055], bronze, 8),
    ]),
  ];
}

function triumphal(): Mesh {
  return [
    ...[-0.31, 1.31].flatMap((x) => [
      ...classicalPlinth(x, 0, 0.175, 0.375, 0.18),
      // Main dressed marble pier with recessed decorative niche
      ...box([x - 0.135, -0.24, 0.17], [x + 0.135, 0.24, 1.07], marble),
      ...box([x - 0.07, 0.235, 0.36], [x + 0.07, 0.262, 0.88], travertine),
      ...ellipsoid([x, 0.265, 0.62], [0.045, 0.025, 0.09], bronze, 8),
      // Engaged paired fluted columns on front and back
      ...[-1, 1].flatMap((s) => column(x, s * 0.268, 0.18, 0.91, 0.064, false)),
      // Projecting impost cornice
      ...box([x - 0.165, -0.355, 1.04], [x + 0.165, 0.355, 1.145], limestone),
    ]),
    // Sculpted 13-voussoir molded arch with gilt keystone
    ...classicalArch(0.5, 0, 1.04, 0.675, 0.2, 0.42),
    // Spandrel wall fill behind arch shoulders + carved bronze triumphal roundels
    ...box([-0.445, -0.22, 1.14], [-0.15, 0.22, 1.88], travertine),
    ...box([1.15, -0.22, 1.14], [1.445, 0.22, 1.88], travertine),
    ...[-0.29, 1.29].flatMap((rx) => [
      ...ellipsoid([rx, 0.225, 1.66], [0.088, 0.026, 0.088], bronze, 10),
      ...ellipsoid([rx, 0.238, 1.66], [0.048, 0.02, 0.048], gold, 8),
    ]),
    // Entablature + dentil cornice + raised attic story
    ...box([-0.46, -0.3, 1.84], [1.46, 0.3, 1.93], limestone),
    ...box([-0.44, -0.275, 1.93], [1.44, 0.275, 2.13], marble),
    ...box([-0.48, -0.328, 2.12], [1.48, 0.328, 2.195], limestone),
    // Framed bronze dedicatory tablet & gilt laurel crest
    ...box([0.16, 0.272, 1.965], [0.84, 0.305, 2.095], bronze),
    ...ellipsoid([0.5, 0.312, 2.03], [0.13, 0.025, 0.052], gold, 12),
    // Four bronze attic urn finials crowning the arch corners
    ...[-0.36, 1.36].flatMap((x) =>
      [-0.22, 0.22].flatMap((y) => [
        ...turn(
          x,
          y,
          [
            [2.19, 0.055, marble],
            [2.24, 0.042, bronze],
            [2.31, 0.064, bronze],
            [2.36, 0.025, gold],
          ],
          10,
        ),
      ]),
    ),
  ];
}

function statue(): Mesh {
  const wreathPts: Vec3[] = Array.from({ length: 12 }, (_, i) => {
    const a = (i / 12) * Math.PI * 2;
    return [-0.245 + Math.cos(a) * 0.1, 0.075, 1.385 + Math.sin(a) * 0.1];
  });
  return [
    ...classicalPlinth(0, 0, 0.34, 0.32, 0.2),
    // Molded pedestal die with recessed bronze inscription plaque
    ...box([-0.22, -0.21, 0.2], [0.22, 0.21, 0.36], travertine),
    ...box([-0.14, 0.205, 0.23], [0.14, 0.222, 0.33], bronze),
    ...box([-0.25, -0.24, 0.36], [0.25, 0.24, 0.42], marble),
    // Gracefully sculpted draped chiton & contrapposto torso
    ...turn(
      0,
      0,
      [
        [0.41, 0.185, marble],
        [0.58, 0.148, marble],
        [0.78, 0.11, marble],
        [0.92, 0.135, marble],
        [1.04, 0.168, marble],
        [1.12, 0.108, marble],
      ],
      16,
    ),
    // Sculpted vertical & diagonal chiton toga drapery folds
    ...[-0.125, -0.055, 0.025, 0.1].flatMap((x, i) =>
      beam([x, 0.142, 0.43], [x * 0.62, 0.095 + (i % 2) * 0.02, 0.92], 0.028, limestone),
    ),
    ...beam([-0.14, 0.11, 1.03], [0.12, 0.115, 0.72], 0.044, limestone),
    // Neck, sculpted classical head, brow, wavy laurel-crowned hair
    ...cylinder(0.01, 0.01, 1.1, 1.18, 0.052, 0.046, 12, marble),
    ...ellipsoid([0.012, 0.018, 1.245], [0.088, 0.086, 0.118], marble, 14),
    ...ellipsoid([0.014, -0.022, 1.288], [0.096, 0.078, 0.085], limestone, 12),
    // Raised right arm holding victory laurel wreath
    ...line(
      [
        [-0.125, 0.02, 1.02],
        [-0.255, 0.055, 1.13],
        [-0.25, 0.074, 1.285],
      ],
      0.068,
      marble,
    ),
    // Lowered left arm holding gilded scroll
    ...line(
      [
        [0.125, 0.01, 1.01],
        [0.195, 0.05, 0.84],
        [0.13, 0.135, 0.76],
      ],
      0.072,
      marble,
    ),
    ...cylinder(0.13, 0.155, 0.72, 0.85, 0.025, 0.025, 10, gold),
    // Lush golden-and-laurel victory wreath
    ...line([...wreathPts, wreathPts[0]!], 0.026, gold),
    ...wreathPts.flatMap(([wx, wy, wz], i) =>
      ellipsoid([wx, wy + 0.014, wz], [0.032, 0.022, 0.026], i % 2 ? laurelSun : gold, 7),
    ),
  ];
}

function fountain(): Mesh {
  return [
    // Lower molded 18-segment marble basin with carved curb & shimmering water pool
    ...turn(
      0,
      0,
      [
        [0, 0.42, travertine],
        [0.055, 0.455, limestone],
        [0.145, 0.44, marble],
        [0.185, 0.468, marble],
        [0.205, 0.445, limestone],
        [0.19, 0.395, water],
      ],
      18,
    ),
    // Central fluted baluster stem & middle scalloped bowl
    ...turn(
      0,
      0,
      [
        [0.18, 0.125, travertine],
        [0.28, 0.095, marble],
        [0.45, 0.068, flutedMarble],
        [0.52, 0.19, marble],
        [0.565, 0.285, marble],
        [0.605, 0.305, limestone],
        [0.618, 0.255, water],
      ],
      16,
    ),
    // Upper tier & gilded bronze lotus-cone finial
    ...turn(
      0,
      0,
      [
        [0.61, 0.078, travertine],
        [0.75, 0.052, flutedMarble],
        [0.85, 0.045, marble],
        [0.9, 0.155, marble],
        [0.945, 0.172, limestone],
        [0.958, 0.135, water],
        [1.04, 0.048, bronze],
        [1.105, 0.022, gold],
      ],
      14,
    ),
    // Graceful 8-stream parabolic water cascades with frothy splash rings
    ...Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * Math.PI * 2;
      const pt = (r: number, z: number): Vec3 => [r * Math.cos(a), r * Math.sin(a), z];
      return [
        ...line([pt(0.05, 1.07), pt(0.11, 1.04), pt(0.145, 0.96)], 0.016, waterCascade),
        ...line([pt(0.155, 0.94), pt(0.205, 0.87), pt(0.235, 0.62)], 0.02, waterCascade),
        ...line([pt(0.285, 0.59), pt(0.335, 0.49), pt(0.365, 0.205)], 0.024, waterCascade),
        ...ellipsoid(pt(0.365, 0.202), [0.036, 0.036, 0.014], waterCascade, 7),
      ];
    }).flat(),
  ];
}

function urn(): Mesh {
  return [
    // Stepped marble garden plinth
    ...classicalPlinth(0, 0, 0.23, 0.23, 0.11),
    // Sculpted 18-segment Classical bronze & gilded Campana krater urn
    ...turn(
      0,
      0,
      [
        [0.105, 0.17, travertine],
        [0.16, 0.13, bronze],
        [0.24, 0.105, gold],
        [0.32, 0.175, bronze],
        [0.44, 0.265, bronze],
        [0.56, 0.278, gold],
        [0.64, 0.228, bronze],
        [0.71, 0.242, marble],
        [0.76, 0.268, gold],
        [0.785, 0.23, bronze],
      ],
      18,
    ),
    // Paired ornate S-scroll volute bronze handles
    ...[-1, 1].flatMap((s) => [
      ...line(
        [
          [s * 0.22, 0, 0.39],
          [s * 0.355, 0, 0.46],
          [s * 0.4, 0, 0.61],
          [s * 0.33, 0, 0.7],
          [s * 0.24, 0, 0.675],
        ],
        0.048,
        gold,
      ),
      ...ellipsoid([s * 0.38, 0, 0.54], [0.036, 0.032, 0.036], bronze, 8),
    ]),
    // Lush botanical clipped Mediterranean bay-laurel crown (smooth volumetric foliage!)
    ...leafCluster([0, 0, 0.91], [0.24, 0.23, 0.19], laurelSun, laurelDeep, 3110, 10),
    ...Array.from({ length: 6 }, (_, i) => {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      return leafCluster(
        [Math.cos(a) * 0.13, Math.sin(a) * 0.13, 0.84 + (i % 2) * 0.06],
        [0.125, 0.12, 0.11],
        i % 2 ? laurelSun : laurelDeep,
        laurelDeep,
        3120 + i,
        8,
      );
    }).flat(),
    // Subtle golden bay-laurel buds peeking from the crown
    ...Array.from({ length: 5 }, (_, i) => {
      const a = (i / 5) * Math.PI * 2;
      return ellipsoid(
        [Math.cos(a) * 0.16, Math.sin(a) * 0.16, 0.92 + (i % 2) * 0.05],
        [0.025, 0.025, 0.025],
        gold,
        6,
      );
    }).flat(),
  ];
}

function steps(): Mesh {
  return [
    ...classicalPlinth(0.5, 0, 0.94, 0.445, 0.15),
    // 6 sweeping curved Roman amphitheater risers with molded marble treads
    ...Array.from({ length: 6 }, (_, i) => {
      const r = 0.91 - i * 0.128;
      const z = 0.145 + i * 0.122;
      const outer: Vec3[] = Array.from({ length: 15 }, (_, j) => {
        const angle = (j * Math.PI) / 14;
        return [0.5 + r * Math.cos(angle), -0.32 + r * 0.78 * Math.sin(angle), z + 0.118];
      });
      const apron = outer.map(([x, y]): Vec3 => [x, y, z]);
      return [
        ...polygon(outer, i % 2 ? marble : limestone),
        ...loft(apron, outer, travertine),
        ...line(outer, 0.032, marble),
      ];
    }).flat(),
    // Rear carved marble retaining parapet & cheek finials
    ...box([-0.415, -0.41, 0.14], [1.415, -0.31, 0.34], marble),
    ...[-0.36, 1.36].flatMap((cx) => [
      ...box([cx - 0.065, -0.425, 0.14], [cx + 0.065, -0.295, 0.42], limestone),
      ...ellipsoid([cx, -0.36, 0.46], [0.055, 0.055, 0.055], bronze, 8),
    ]),
    // Central fluted orator's podium dais topped with a bronze sun medallion
    ...column(0.5, -0.22, 0.76, 0.36, 0.142, true),
    ...ellipsoid([0.5, -0.22, 1.15], [0.085, 0.085, 0.055], gold, 10),
  ];
}

function wayfinder(): Mesh {
  return [
    ...classicalPlinth(0, 0, 0.185, 0.39, 0.18),
    ...[-0.285, 0.285].flatMap((y) => column(0, y, 0.175, 0.69, 0.062, false)),
    // Ornate patinated bronze plaque housing with gilded frame & miniature pediment cap
    ...box([-0.062, -0.335, 0.43], [0.062, 0.335, 0.815], bronze),
    ...box([-0.069, -0.292, 0.47], [0.069, 0.292, 0.775], darkWood),
    // Gilded relief header & map divider rules on both faces
    ...[-0.072, 0.072].flatMap((x) => [
      ...beam([x, -0.27, 0.74], [x, 0.27, 0.74], 0.022, gold),
      ...beam([x, -0.22, 0.64], [x, 0.22, 0.64], 0.016, limestone),
      ...beam([x, -0.22, 0.56], [x, 0.16, 0.56], 0.016, limestone),
    ]),
    // Miniature classical pediment crest & golden palmette finial
    ...box([-0.08, -0.37, 0.81], [0.08, 0.37, 0.865], marble),
    ...polygon(
      [
        [0, -0.36, 0.865],
        [0, 0, 0.96],
        [0, 0.36, 0.865],
      ],
      travertine,
    ),
    ...line(
      [
        [0, -0.37, 0.865],
        [0, 0, 0.965],
        [0, 0.37, 0.865],
      ],
      0.042,
      bronze,
    ),
    ...ellipsoid([0, 0, 0.985], [0.036, 0.068, 0.055], gold, 10),
  ];
}

export const CLASSICAL_MODELS: Readonly<Record<string, () => Mesh>> = {
  'sundial-court-small': hourglass,
  'sundial-court-large': sundial,
  'sundial-court-wall': colonnade,
  'sundial-court-roof': pediment,
  'sundial-court-wayfinder': wayfinder,
  'sundial-court-portico': portico,
  'sundial-court-arch': triumphal,
  'sundial-court-statue': statue,
  'sundial-court-column': () => column(0, 0, 0, 1.55, 0.195, true),
  'sundial-court-fountain': fountain,
  'sundial-court-urn': urn,
  'sundial-court-steps': steps,
};
