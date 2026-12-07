import {
  beam,
  box,
  cylinder,
  loft,
  material,
  PHYSICAL_Z,
  polygon,
  quad,
  rotateY,
  translateMesh,
} from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import { botanicalFoliageMaterial, leafCluster } from '../botanical-trees';
import { edge, ellipsoid, line, turn } from './landmark-mesh';

const clamp = (v: number): number => (v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v));

/** Salt-weathered ship oak timber with horizontal hull-strake caulk seams & wood fiber grain. */
const oak: Material = material(ramp('wood'), {
  finish: 'wood',
  rgbShader: ([x, y, z], normal) => {
    const pz = z / PHYSICAL_Z;
    const along = Math.abs(normal[0]) > Math.abs(normal[1]) ? y : x;
    const plank = pz * 14;
    const row = Math.floor(plank);
    const fz = plank - row;
    const grain = (hash2(Math.floor(along * 36), Math.floor(pz * 72), 211) - 0.5) * 22;
    const rowVar = (hash2(row, Math.floor(along * 3), 223) - 0.5) * 18;
    const caulk = Math.abs(normal[2]) < 0.65 && fz < 0.12 ? -32 : fz > 0.88 ? 10 : 0;
    const saltFade = pz < 0.28 ? (0.28 - pz) * 24 : 0;
    const d = grain + rowVar + caulk;
    return [
      clamp(124 + d - saltFade * 0.3),
      clamp(86 + d * 0.8 + saltFade * 0.1),
      clamp(56 + d * 0.62 + saltFade * 0.4),
    ];
  },
});

/** Sun-bleached driftwood & caulked ship deck planking. */
const salt: Material = material(ramp('timber'), {
  finish: 'wood',
  rgbShader: ([x, y, z], normal) => {
    const pz = z / PHYSICAL_Z;
    const isTop = Math.abs(normal[2]) > 0.55;
    const board = isTop ? y * 13 : pz * 13;
    const row = Math.floor(board);
    const frac = board - row;
    const grain =
      (hash2(Math.floor((x + y) * 34), Math.floor((isTop ? x : pz) * 56), 227) - 0.5) * 18;
    const seam = frac < 0.1 ? -28 : 0;
    const rowVar = (hash2(row, 7, 229) - 0.5) * 16;
    const d = grain + seam + rowVar;
    return [clamp(158 + d), clamp(130 + d * 0.9), clamp(98 + d * 0.78)];
  },
});

/** Dark pitch-tarred keel, hull wales & charred oak beams. */
const tar: Material = material(ramp('animal-chestnut'), {
  finish: 'wood',
  levelBias: -0.45,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const grain = (hash2(Math.floor((x + y) * 36), Math.floor(pz * 64), 233) - 0.5) * 18;
    return [clamp(72 + grain), clamp(52 + grain * 0.8), clamp(38 + grain * 0.68)];
  },
});

/** Sea-rusted forged wrought iron with subtle warm rust patina flecks. */
const iron: Material = material(ramp('animal-slate'), {
  finish: 'metal',
  levelBias: -0.35,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const rust = hash2(Math.floor((x + y) * 34), Math.floor(pz * 34), 239);
    const grain = (hash2(Math.floor(x * 52), Math.floor((y + pz) * 52), 241) - 0.5) * 20;
    if (rust > 0.82)
      return [clamp(112 + grain * 0.6), clamp(68 + grain * 0.5), clamp(46 + grain * 0.4)];
    return [clamp(68 + grain), clamp(74 + grain), clamp(84 + grain * 1.05)];
  },
});

/** Burnished cast naval cannon bronze & ship's bell brass. */
const brass: Material = material(ramp('yellow'), {
  finish: 'metal',
  levelBias: 0.1,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const sheen = Math.sin((x + y) * 16 + pz * 18) * 16;
    const patina = hash2(Math.floor((x - y) * 40), Math.floor(pz * 40), 251);
    if (patina > 0.89) return [114, 134, 108];
    return [clamp(192 + sheen), clamp(148 + sheen * 0.82), clamp(64 + sheen * 0.5)];
  },
});

/** Gleaming pirate hoard gold doubloons. */
const goldCoin: Material = material(ramp('yellow'), {
  finish: 'metal',
  levelBias: 0.35,
  rgbShader: ([x, y, z]) => {
    const glint = (hash2(Math.floor(x * 64), Math.floor((y + z) * 64), 257) - 0.5) * 30;
    return [clamp(228 + glint), clamp(186 + glint * 0.85), clamp(68 + glint * 0.5)];
  },
});

/** Woven sea-weathered sailcloth canvas with stitched vertical seams & warm sun-bleached tone. */
const canvas: Material = material(ramp('animal-ivory'), {
  levelBias: 0.18,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const stitch = Math.abs(((((y + 1) * 5.5) % 1) + 1) % 1) < 0.06 ? -18 : 0;
    const weave = (hash2(Math.floor((x + y) * 56), Math.floor(pz * 56), 263) - 0.5) * 14;
    const stain = pz < 0.4 ? -10 : 0;
    const d = stitch + weave + stain;
    return [clamp(222 + d), clamp(210 + d * 0.96), clamp(184 + d * 0.88)];
  },
});

/** Braided twisted hemp hawser & rigging rope. */
const hemp: Material = material(ramp('animal-gold'), {
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const twist = Math.sin((x + y) * 44 + pz * 44) * 16;
    const fiber = (hash2(Math.floor(x * 50), Math.floor((y + pz) * 50), 269) - 0.5) * 14;
    const d = twist + fiber;
    return [clamp(176 + d), clamp(144 + d * 0.88), clamp(94 + d * 0.72)];
  },
});

/** Weathered maritime lighthouse crimson-terracotta (never harsh plastic red). */
const coral: Material = material(ramp('red'), {
  finish: 'masonry',
  rgbShader: ([x, y, z], normal) => {
    const pz = z / PHYSICAL_Z;
    const along = Math.abs(normal[0]) > Math.abs(normal[1]) ? y : x;
    const course = pz * 12;
    const fz = course - Math.floor(course);
    const seam = Math.abs(normal[2]) < 0.55 && fz < 0.12 ? -24 : 0;
    const grit = (hash2(Math.floor(along * 42), Math.floor(pz * 42), 271) - 0.5) * 18;
    const d = seam + grit;
    return [clamp(158 + d), clamp(52 + d * 0.55), clamp(44 + d * 0.48)];
  },
});

/** Salt-weathered coastal limestone & lighthouse chalk masonry. */
const chalk: Material = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, y, z], normal) => {
    const pz = z / PHYSICAL_Z;
    const along = Math.abs(normal[0]) > Math.abs(normal[1]) ? y : x;
    const course = pz * 11;
    const row = Math.floor(course);
    const fz = course - row;
    const block = along * 5 + (row & 1) * 0.5;
    const col = Math.floor(block);
    const fx = block - col;
    const seam = Math.abs(normal[2]) < 0.55 && (fz < 0.11 || fx < 0.08) ? -24 : 0;
    const bVar = (hash2(col, row, 277) - 0.5) * 20;
    const grit = (hash2(Math.floor(along * 46), Math.floor(pz * 46), 281) - 0.5) * 12;
    const d = seam + bVar + grit;
    return [clamp(198 + d), clamp(191 + d * 0.96), clamp(176 + d * 0.92)];
  },
});

/** Sea-carved coastal tide-rock with barnacle & damp moss weathering. */
const rock: Material = material(ramp('paving'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const strata = Math.sin(pz * 24 + (x + y) * 7) * 14;
    const grit = (hash2(Math.floor(x * 44), Math.floor(y * 44 + pz * 32), 283) - 0.5) * 24;
    const damp = pz < 0.35 ? (0.35 - pz) * -45 : 0;
    const moss = pz < 0.32 && hash2(Math.floor(x * 11), Math.floor(y * 11), 293) > 0.62 ? 22 : 0;
    const d = strata + grit + damp;
    return [clamp(136 + d - moss), clamp(132 + d + moss * 0.6), clamp(120 + d - moss)];
  },
});

/** Aged weathered ivory skull bone with micro-crevice patina. */
const skullBone: Material = material(ramp('animal-ivory'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const grain = (hash2(Math.floor((x + y) * 44), Math.floor(pz * 44), 307) - 0.5) * 18;
    const weather = Math.sin(x * 16 + pz * 14) * 9;
    const d = grain + weather;
    return [clamp(212 + d), clamp(202 + d * 0.96), clamp(178 + d * 0.9)];
  },
});

/** Faceted pirate emerald / verdigris maritime accent. */
const teal: Material = material(ramp('signal'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const facet = (hash2(Math.floor(x * 48), Math.floor((y + z) * 48), 311) - 0.5) * 28;
    return [clamp(48 + facet * 0.6), clamp(146 + facet), clamp(128 + facet * 0.9)];
  },
});

/** Warm flickering oil-lantern & lighthouse Fresnel amber glass. */
const light: Material = material(ramp('yellow'), {
  fixedLevel: 4,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const glow = Math.sin(pz * 24 + (x - y) * 18) * 16;
    return [clamp(250), clamp(208 + glow), clamp(104 + glow)];
  },
});

/** Weathered harbor slate roof shingles. */
const harborSlate: Material = material(ramp('animal-slate'), {
  finish: 'masonry',
  rgbShader: ([x, y, z], normal) => {
    const pz = z / PHYSICAL_Z;
    const along = Math.abs(normal[0]) > Math.abs(normal[1]) ? y : x;
    const course = pz * 16;
    const row = Math.floor(course);
    const fz = course - row;
    const col = Math.floor(along * 9 + (row & 1) * 0.5);
    const fx = along * 9 + (row & 1) * 0.5 - col;
    const seam = fz < 0.15 || fx < 0.1 ? -24 : 0;
    const tVar = (hash2(col, row, 313) - 0.5) * 22;
    const d = seam + tVar;
    return [clamp(82 + d), clamp(90 + d), clamp(102 + d)];
  },
});

const seaMoss = botanicalFoliageMaterial('green', [20, 44, 24], [42, 74, 38], [72, 108, 52], {
  seed: 3301,
  zMin: 0.02,
  zMax: 0.55,
  freq: 15,
  canopyR: 0.35,
  fringe: 0.34,
});

function wreck(): Mesh {
  // Smoothly lofted galleon bow with 8 hull strakes, wales, gunports, caulked deck, hatch, wheel & rigging.
  const stations = [
    [-0.43, 0.72, 0.22, 0.9],
    [0.2, 0.87, 0.1, 1.0],
    [1.06, 0.84, 0.09, 1.13],
    [1.82, 0.57, 0.16, 1.32],
    [2.38, 0.045, 0.3, 1.58],
  ] as const;
  const strake = (index: number, fraction: number, side: number): Vec3[] =>
    stations.map(([x, breadth, keel, top]) => {
      const t = (index + fraction) / 7;
      return [
        x,
        0.5 + side * breadth * (0.14 + 0.86 * Math.sin(t * 1.58)),
        keel + (top - keel) * t,
      ];
    });
  const sides = [-1, 1].flatMap((side) => {
    const sheer = strake(7, 0, side);
    return [
      ...Array.from({ length: 7 }, (_, i) => [
        ...loft(
          strake(i, 0, side),
          strake(i, 0.88, side),
          [tar, oak, salt, oak, tar, oak, salt][i]!,
        ),
        ...loft(strake(i, 0.88, side), strake(i + 1, 0, side), tar),
      ]).flat(),
      // Bulwark rail cap & broken hull frame timbers
      ...line(sheer, 0.062, oak),
      ...sheer.slice(0, -1).flatMap(([x, y, z], i) => [
        ...beam([x, y, z - 0.05], [x + 0.11, y, z + 0.17 + (i % 2) * 0.08], 0.058, salt),
        // Bronze gunport trim on mid-hull strakes
        ...(i === 1 || i === 2
          ? [
              ...box(
                [x - 0.06, y + side * 0.02, z - 0.32],
                [x + 0.08, y + side * 0.05, z - 0.19],
                tar,
              ),
              ...cylinder(x + 0.01, y + side * 0.05, z - 0.26, z - 0.24, 0.032, 0.028, 8, brass),
            ]
          : []),
      ]),
    ];
  });
  const deck = loft(strake(6, 0.2, -1), strake(6, 0.2, 1), salt);
  // Billowing tattered mainsail with stitched panels & curved yardarm
  const sail = Array.from({ length: 7 }, (_, i) => {
    const y = -0.32 + i * 0.23;
    const billow = 0.34 * Math.sin((i / 6) * Math.PI);
    const foot = [1.88, 1.84, 2.12, 1.82, 1.7, 1.94, 2.08];
    return [
      [0.54, y, 2.94 - Math.abs(y - 0.5) * 0.18],
      [0.74 + billow, y, foot[i]!],
    ] as const;
  });
  return [
    ...sides,
    ...deck,
    // Deck hatch grating, oak coaming & ship's helm capstan
    ...box([0.85, 0.22, 0.94], [1.45, 0.78, 1.05], oak),
    ...box([0.92, 0.28, 1.04], [1.38, 0.72, 1.08], tar),
    ...[0.98, 1.1, 1.22, 1.34].flatMap((gx) =>
      beam([gx, 0.29, 1.08], [gx, 0.71, 1.08], 0.022, salt),
    ),
    ...cylinder(0.05, 0.5, 0.84, 1.14, 0.11, 0.085, 12, oak),
    ...cylinder(0.05, 0.5, 1.13, 1.17, 0.125, 0.125, 12, brass),
    // Tattered sail panels + yardarm + crow's nest + mast
    ...sail.slice(1).flatMap(([top, hem], i) => quad([sail[i]![0], top, hem, sail[i]![1]], canvas)),
    ...line(
      sail.map(([top]) => top),
      0.048,
      oak,
    ),
    ...cylinder(0.49, 0.5, 0.82, 3.16, 0.068, 0.042, 12, oak),
    // Crow's nest wooden basket near masthead
    ...turn(
      0.47,
      0.5,
      [
        [2.54, 0.08, tar],
        [2.62, 0.16, oak],
        [2.74, 0.18, salt],
      ],
      10,
    ),
    // Tapered bowsprit spar with iron bands
    ...beam([1.84, 0.5, 1.08], [2.46, 0.5, 1.78], 0.064, salt),
    // Shrouds, forestay & ratline cross-rungs
    ...[-1, 1].flatMap((side) => [
      ...line(
        [
          [0.47, 0.5, 3.1],
          [0.62, 0.5 + side * 0.61, 1.85],
          [0.22, 0.5 + side * 0.84, 1.02],
        ],
        0.02,
        hemp,
      ),
      ...beam([0.47, 0.5, 2.97], [2.42, 0.5, 1.74], 0.018, hemp),
      ...beam([0.68, 0.5, 2.66], [1.75, 0.5 + side * 0.6, 1.18], 0.022, hemp),
    ]),
    // Crimson swallowtail masthead pennant
    ...polygon(
      [
        [0.47, 0.5, 3.16],
        [-0.12, 0.58, 3.05],
        [0.08, 0.59, 2.94],
        [0.47, 0.5, 2.96],
      ],
      coral,
    ),
    // Carved gilded maritime siren figurehead at the bow
    ...ellipsoid([2.35, 0.5, 1.32], [0.11, 0.11, 0.24], teal, 12),
    ...ellipsoid([2.37, 0.5, 1.56], [0.088, 0.095, 0.1], brass, 10),
    // Washed-up driftwood timbers & coastal sea-moss at the hull waterline
    ...[0.05, 0.3, 0.6, 0.86, 1.16].flatMap((x, i) =>
      beam(
        [x - 0.35, -0.44 + i * 0.044, 0.028],
        [x + 0.04, -0.3, 0.075],
        0.084,
        i % 2 ? oak : salt,
      ),
    ),
    ...leafCluster([0.2, -0.35, 0.11], [0.16, 0.14, 0.09], seaMoss, seaMoss, 3310, 7),
    ...leafCluster([1.3, -0.3, 0.12], [0.18, 0.14, 0.09], seaMoss, seaMoss, 3311, 7),
  ];
}

/** High-latitude smooth ellipsoid (10 bands) so curved organic craniums & boulders never band-facet. */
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

function skullArch(): Mesh {
  return [
    // Continuous craggy tiered coastal monolith pillars seamlessly supporting the skull's temples!
    ...[-0.31, 1.31].flatMap((x, idx) => {
      const inward = idx === 0 ? 1 : -1;
      return [
        ...smoothDome([x, 0, 0.22], [0.18, 0.36, 0.25], rock, 14),
        ...smoothDome([x + inward * 0.04, -0.02, 0.6], [0.185, 0.31, 0.44], chalk, 14),
        ...smoothDome([x + inward * 0.14, -0.04, 1.04], [0.22, 0.29, 0.36], rock, 14),
        ...smoothDome([x + inward * 0.28, -0.05, 1.38], [0.24, 0.28, 0.28], chalk, 14),
        ...leafCluster([x, 0.27, 0.16], [0.13, 0.11, 0.09], seaMoss, seaMoss, 3320 + idx, 7),
        ...leafCluster(
          [x + inward * 0.12, 0.21, 0.92],
          [0.11, 0.09, 0.08],
          seaMoss,
          seaMoss,
          3325 + idx,
          6,
        ),
      ];
    }),
    // High-resolution anatomically sculpted sea-rock skull cranium (10-band smooth dome!)
    ...smoothDome([0.5, -0.05, 1.66], [0.76, 0.36, 0.45], skullBone, 18),
    // Pronounced overhanging brow ridge & sculpted zygomatic cheekbones
    ...smoothDome([0.5, 0.21, 1.72], [0.58, 0.15, 0.125], skullBone, 16),
    ...[-1, 1].flatMap((side) => [
      ...smoothDome([0.5 + side * 0.41, 0.2, 1.47], [0.2, 0.15, 0.16], skullBone, 14),
      // Deep dark recessed eye sockets with warm flickering ship-lantern embers inside
      ...smoothDome([0.5 + side * 0.235, 0.24, 1.595], [0.165, 0.11, 0.135], iron, 14),
      ...ellipsoid([0.5 + side * 0.235, 0.27, 1.585], [0.052, 0.038, 0.048], light, 10),
    ]),
    // Sculpted upper maxilla jawbone + inverted heart nasal cavity
    ...smoothDome([0.5, 0.21, 1.36], [0.42, 0.185, 0.21], skullBone, 14),
    ...polygon(
      [
        [0.435, 0.368, 1.4],
        [0.5, 0.382, 1.535],
        [0.565, 0.368, 1.4],
      ],
      tar,
    ),
    // 6 carved distinct beveled upper jaw teeth
    ...Array.from({ length: 6 }, (_, i) => {
      const tx = 0.21 + i * 0.116;
      const zBot = 1.07 + Math.abs(i - 2.5) * 0.026;
      return [
        ...box([tx - 0.04, 0.23, zBot + 0.04], [tx + 0.04, 0.368, 1.3], skullBone),
        ...ellipsoid([tx, 0.3, zBot + 0.04], [0.04, 0.065, 0.045], skullBone, 8),
      ];
    }).flat(),
    // Crossed weathered driftwood timbers & coastal tide boulders at the passage feet
    ...beam([-0.38, 0.22, 0.08], [-0.14, 0.34, 0.56], 0.05, oak),
    ...beam([1.36, 0.2, 0.08], [1.14, 0.34, 0.54], 0.05, oak),
    ...[
      [-0.32, 0.34],
      [1.33, 0.33],
      [1.12, -0.34],
    ].flatMap(([x, y], i) =>
      ellipsoid([x!, y!, 0.1], [0.12, 0.11, 0.11], i % 2 ? chalk : rock, 10),
    ),
  ];
}

function broadside(): Mesh {
  // Smooth 16-segment turned cast-bronze naval cannon barrel with cascabel & astragal rings
  const barrel = turn(
    0,
    0,
    [
      [-0.04, 0.045, brass],
      [0, 0.118, brass],
      [0.065, 0.118, brass],
      [0.08, 0.092, brass],
      [0.2, 0.086, brass],
      [0.215, 0.098, brass],
      [0.34, 0.076, brass],
      [0.39, 0.114, brass],
      [0.48, 0.118, brass],
      [0.5, 0.095, brass],
    ],
    16,
  );
  return [
    // Caulked ship deck base pad
    ...box([-0.34, -0.32, 0], [0.42, 0.44, 0.045], salt),
    ...translateMesh(rotateY(barrel, 1.36, 0, 0), -0.19, -0.06, 0.33),
    ...ellipsoid([0.312, -0.06, 0.432], [0.022, 0.074, 0.072], tar, 12),
    // Stepped naval oak gun carriage cheeks with iron caps & 4 turned spoked truck wheels
    ...[-0.21, 0.09].flatMap((y) => [
      ...box([-0.28, y - 0.055, 0.11], [0.18, y + 0.055, 0.26], oak),
      ...box([-0.24, y - 0.052, 0.26], [0.06, y + 0.052, 0.31], oak),
      ...box([-0.14, y - 0.056, 0.28], [-0.04, y + 0.056, 0.325], iron),
      ...[-0.19, 0.12].flatMap((x) => [
        ...ellipsoid([x, y, 0.13], [0.11, 0.046, 0.115], iron, 12),
        ...ellipsoid([x, y + 0.028, 0.13], [0.068, 0.028, 0.072], salt, 10),
        ...ellipsoid([x, y + 0.046, 0.13], [0.026, 0.018, 0.026], brass, 8),
      ]),
    ]),
    // Coiled hemp breeching rope & pyramid of 4 cast-iron cannonballs
    ...line(
      [
        [-0.27, -0.2, 0.22],
        [-0.32, -0.06, 0.18],
        [-0.27, 0.08, 0.22],
      ],
      0.032,
      hemp,
    ),
    ...[
      [0.24, 0.28, 0.095],
      [0.35, 0.28, 0.095],
      [0.295, 0.38, 0.095],
      [0.295, 0.315, 0.175],
    ].flatMap(([x, y, z]) => ellipsoid([x!, y!, z!], [0.058, 0.058, 0.058], iron, 12)),
  ];
}

function hoard(): Mesh {
  return [
    // Caulked timber dock pad
    ...box([-0.44, -0.38, 0], [0.43, 0.46, 0.038], salt),
    // Iron-banded oak treasure chest body + curved propped-open arched lid
    ...box([-0.4, -0.3, 0.035], [0.18, 0.19, 0.24], oak),
    ...box([-0.4, -0.35, 0.23], [0.18, -0.265, 0.56], tar),
    ...cylinder(-0.11, -0.31, 0.24, 0.55, 0.04, 0.04, 8, oak),
    // Forged iron bands & ornate brass hasp lockplate
    ...[-0.36, -0.11, 0.1].flatMap((x) => [
      ...box([x, -0.358, 0.235], [x + 0.042, -0.258, 0.565], iron),
      ...box([x, 0.185, 0.038], [x + 0.042, 0.212, 0.25], iron),
    ]),
    ...box([-0.06, 0.19, 0.13], [0.05, 0.225, 0.235], brass),
    // Strapped supply crate beside the chest
    ...box([0.04, 0.24, 0.035], [0.4, 0.44, 0.17], salt),
    ...beam([0.05, 0.442, 0.05], [0.39, 0.442, 0.155], 0.025, oak),
    // Overflowing mound of gold doubloons, gilded chalice & sparkling emerald gems
    ...ellipsoid([-0.11, -0.05, 0.24], [0.24, 0.19, 0.085], goldCoin, 12),
    ...Array.from({ length: 18 }, (_, i) => {
      const x = -0.31 + (i % 6) * 0.078;
      const y = -0.21 + Math.floor(i / 6) * 0.11;
      return i % 5 === 0
        ? ellipsoid([x, y, 0.28 + (i % 2) * 0.025], [0.045, 0.045, 0.052], teal, 8)
        : cylinder(x, y, 0.23, 0.255 + (i % 3) * 0.026, 0.04, 0.038, 10, goldCoin);
    }).flat(),
    // Gilded pirate chalice resting atop the hoard
    ...turn(
      -0.2,
      -0.02,
      [
        [0.29, 0.05, brass],
        [0.35, 0.022, brass],
        [0.42, 0.062, goldCoin],
        [0.46, 0.068, goldCoin],
      ],
      10,
    ),
    // Spilled coins on the dock planks
    ...[
      [-0.18, 0.26],
      [-0.24, 0.37],
      [-0.32, 0.28],
      [-0.13, 0.4],
    ].flatMap(([x, y]) => cylinder(x!, y!, 0.035, 0.065, 0.048, 0.046, 10, goldCoin)),
  ];
}

function lighthouse(): Mesh {
  return [
    // Stepped rocky coastal breakwater plinth with flanking tide boulders
    ...box([-0.42, -0.43, 0], [1.39, 0.43, 0.13], rock),
    ...box([-0.36, -0.37, 0.12], [1.33, 0.37, 0.18], chalk),
    ...ellipsoid([-0.24, 0.26, 0.16], [0.16, 0.14, 0.11], rock, 10),
    ...ellipsoid([1.15, 0.25, 0.14], [0.15, 0.13, 0.1], rock, 10),
    // Smooth 18-segment tapering coursed masonry lighthouse tower in weathered red & chalk bands
    ...turn(
      0.46,
      0,
      [
        [0.16, 0.39, rock],
        [0.4, 0.358, chalk],
        [0.86, 0.32, coral],
        [1.33, 0.285, chalk],
        [1.81, 0.245, coral],
        [2.29, 0.21, chalk],
        [2.38, 0.29, chalk],
        [2.44, 0.325, iron],
        [2.51, 0.325, iron],
      ],
      18,
    ),
    // Wrought-iron circumferential catwalk balustrade posts & rail
    ...Array.from({ length: 12 }, (_, i) => {
      const a = (i / 12) * Math.PI * 2;
      const aNext = ((i + 1) / 12) * Math.PI * 2;
      const r = 0.315;
      return [
        ...beam(
          [0.46 + r * Math.cos(a), r * Math.sin(a), 2.5],
          [0.46 + r * Math.cos(a), r * Math.sin(a), 2.66],
          0.018,
          iron,
        ),
        ...beam(
          [0.46 + r * Math.cos(a), r * Math.sin(a), 2.65],
          [0.46 + r * Math.cos(aNext), r * Math.sin(aNext), 2.65],
          0.02,
          iron,
        ),
      ];
    }).flat(),
    // 12-sided glass lantern room with warm glowing Fresnel lens & mullions
    ...cylinder(0.46, 0, 2.5, 2.97, 0.188, 0.188, 12, light),
    ...Array.from({ length: 8 }, (_, i) => {
      const a = (i * Math.PI) / 4;
      const x = 0.46 + 0.195 * Math.cos(a);
      const y = 0.195 * Math.sin(a);
      return beam([x, y, 2.49], [x, y, 3.0], 0.026, iron);
    }).flat(),
    // Ribbed domed lantern cupola & brass lightning rod
    ...turn(
      0.46,
      0,
      [
        [2.95, 0.265, iron],
        [3.03, 0.25, coral],
        [3.16, 0.17, coral],
        [3.28, 0.04, coral],
        [3.35, 0.045, brass],
        [3.44, 0.012, brass],
      ],
      16,
    ),
    // Recessed arched oak keeper's doorway with stone hood + timber supply crate
    ...box([0.3, 0.31, 0.16], [0.62, 0.375, 0.62], chalk),
    ...box([0.34, 0.34, 0.16], [0.58, 0.39, 0.57], tar),
    ...box([1.02, -0.22, 0.16], [1.34, 0.18, 0.33], salt),
    ...beam([1.04, 0.185, 0.18], [1.32, 0.185, 0.31], 0.024, oak),
    // Staircase recessed iron-framed windows
    ...[0.7, 1.3, 1.88].flatMap((z) => [
      ...box([0.695 - 0.072 * z, 0.08, z], [0.785 - 0.072 * z, 0.175, z + 0.17], iron),
      ...box([0.71 - 0.072 * z, 0.1, z + 0.025], [0.775 - 0.072 * z, 0.16, z + 0.145], light),
    ]),
  ];
}

function anchor(): Mesh {
  return [
    ...box([-0.43, -0.42, 0], [0.34, 0.41, 0.12], rock),
    ...leafCluster([-0.32, 0.28, 0.12], [0.11, 0.1, 0.07], seaMoss, seaMoss, 3330, 6),
    // Heavy forged wrought-iron Admiralty anchor shank + iron-banded oak cross-stock
    ...beam([-0.06, 0, 0.25], [0.07, 0, 1.12], 0.105, iron),
    ...beam([0.03, -0.34, 0.91], [0.03, 0.34, 0.91], 0.11, oak),
    ...[-0.24, 0.24].flatMap((y) => box([-0.035, y - 0.025, 0.84], [0.095, y + 0.025, 0.98], iron)),
    // Smoothly curved anchor crown, fluke arms & wide pointed palms
    ...[-1, 1].flatMap((side) => [
      ...line(
        [
          [-0.06, 0, 0.25],
          [-0.06, side * 0.22, 0.19],
          [-0.02, side * 0.35, 0.28],
          [0.02, side * 0.4, 0.42],
          [0.05, side * 0.36, 0.54],
        ],
        0.082,
        iron,
      ),
      ...polygon(
        [
          [-0.06, side * 0.25, 0.39],
          [0.05, side * 0.42, 0.58],
          [0.16, side * 0.46, 0.38],
        ],
        iron,
      ),
    ]),
    // Smooth 12-segment shackle ring & heavy draped brass/iron anchor chain
    ...line(
      Array.from({ length: 13 }, (_, i) => {
        const a = (i / 12) * Math.PI * 2;
        return [0.066, Math.sin(a) * 0.11, 1.18 + Math.cos(a) * 0.11] as Vec3;
      }),
      0.04,
      iron,
    ),
    ...line(
      [
        [0.068, -0.09, 1.12],
        [0.15, -0.14, 0.85],
        [0.175, 0.04, 0.58],
        [0.24, 0.16, 0.32],
        [0.33, 0.2, 0.11],
      ],
      0.044,
      brass,
    ),
  ];
}

function bollard(): Mesh {
  return [
    ...box([-0.34, -0.34, 0], [0.38, 0.3, 0.04], salt),
    // Smooth 14-segment turned cast-iron mushroom mooring bollard
    ...turn(
      -0.04,
      0,
      [
        [0.035, 0.22, iron],
        [0.08, 0.19, oak],
        [0.37, 0.125, oak],
        [0.42, 0.185, iron],
        [0.48, 0.19, iron],
        [0.53, 0.11, iron],
      ],
      14,
    ),
    // 5 tightly wound braided hemp rope coils + coiled deck hawser tail
    ...[0.13, 0.18, 0.23, 0.28, 0.33].flatMap((z) =>
      turn(
        -0.04,
        0,
        [
          [z, 0.165, hemp],
          [z + 0.025, 0.175, hemp],
          [z + 0.045, 0.165, hemp],
        ],
        14,
      ),
    ),
    ...line(
      [
        [0.1, 0.07, 0.22],
        [0.25, 0.13, 0.065],
        [0.37, -0.08, 0.06],
        [0.23, -0.28, 0.058],
        [0.0, -0.32, 0.055],
      ],
      0.052,
      hemp,
    ),
  ];
}

function barrel(x: number, y: number, z: number, radius: number): Mesh {
  return turn(
    x,
    y,
    [
      [z, radius * 0.78, oak],
      [z + radius * 0.2, radius * 0.88, oak],
      [z + radius * 0.3, radius * 0.96, iron],
      [z + radius * 0.38, radius * 0.94, oak],
      [z + radius, radius * 1.02, salt],
      [z + radius * 1.56, radius * 0.95, oak],
      [z + radius * 1.66, radius * 0.94, iron],
      [z + radius * 1.88, radius * 0.81, oak],
    ],
    14,
  );
}

function barrels(): Mesh {
  return [
    ...box([-0.43, -0.39, 0], [0.43, 0.42, 0.07], tar),
    ...barrel(-0.205, -0.11, 0.07, 0.215),
    ...barrel(0.2, 0.135, 0.07, 0.2),
    ...barrel(0.085, -0.08, 0.44, 0.155),
    // Braced cargo crate & coiled hemp rope
    ...box([-0.34, 0.195, 0.07], [-0.09, 0.4, 0.265], salt),
    ...beam([-0.33, 0.404, 0.085], [-0.1, 0.404, 0.25], 0.028, oak),
    ...beam([-0.33, 0.404, 0.25], [-0.1, 0.404, 0.085], 0.024, oak),
  ];
}

function pennant(): Mesh {
  return [
    ...box([-0.44, -0.16, 0], [0.09, 0.22, 0.065], rock),
    ...cylinder(-0.32, 0.03, 0.05, 0.19, 0.13, 0.095, 12, chalk),
    ...cylinder(-0.32, 0.03, 0.14, 1.56, 0.042, 0.03, 10, oak),
    ...ellipsoid([-0.32, 0.03, 1.58], [0.058, 0.058, 0.062], brass, 10),
    // Billowing weathered black Jolly Roger flag with crisp skull & crossed bones
    ...quad(
      [
        [-0.32, 0.026, 1.49],
        [0.07, 0.092, 1.46],
        [0.07, 0.092, 0.99],
        [-0.32, 0.026, 1.04],
      ],
      iron,
    ),
    ...polygon(
      [
        [0.07, 0.092, 1.46],
        [0.455, -0.028, 1.4],
        [0.36, -0.002, 1.2],
        [0.46, -0.028, 1.01],
        [0.07, 0.092, 0.99],
      ],
      iron,
    ),
    ...ellipsoid([-0.065, 0.074, 1.29], [0.095, 0.026, 0.086], skullBone, 12),
    ...box([-0.11, 0.055, 1.19], [-0.015, 0.096, 1.255], skullBone),
    ...[-0.102, -0.032].flatMap((x) => ellipsoid([x, 0.098, 1.29], [0.02, 0.014, 0.023], tar, 8)),
    ...beam([-0.2, 0.1, 1.12], [0.06, 0.116, 1.182], 0.028, skullBone),
    ...beam([-0.195, 0.1, 1.182], [0.06, 0.116, 1.105], 0.028, skullBone),
  ];
}

function lantern(x = 0, y = 0, z = 0): Mesh {
  return translateMesh(
    [
      // 8-sided brass-and-iron nautical ship's oil lantern with domed cap & warm amber glass
      ...turn(
        0,
        0,
        [
          [0, 0.05, brass],
          [0.02, 0.12, iron],
          [0.06, 0.108, brass],
          [0.23, 0.096, light],
          [0.3, 0.135, iron],
          [0.37, 0.085, brass],
          [0.415, 0.032, iron],
        ],
        8,
      ),
      ...Array.from({ length: 4 }, (_, i) => {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        return beam(
          [Math.cos(a) * 0.108, Math.sin(a) * 0.108, 0.04],
          [Math.cos(a) * 0.1, Math.sin(a) * 0.1, 0.28],
          0.022,
          iron,
        );
      }).flat(),
    ],
    x,
    y,
    z,
  );
}

function lampPost(): Mesh {
  return [
    ...box([-0.36, -0.17, 0], [-0.01, 0.16, 0.09], chalk),
    ...cylinder(-0.195, 0, 0.06, 1.44, 0.072, 0.06, 10, oak),
    ...ellipsoid([-0.195, 0, 1.46], [0.068, 0.068, 0.052], brass, 10),
    // Scrollwork wrought-iron lantern bracket arm
    ...line(
      [
        [-0.195, 0, 1.2],
        [-0.06, 0.03, 1.4],
        [0.23, 0.03, 1.4],
        [0.23, 0.03, 1.32],
      ],
      0.044,
      iron,
    ),
    ...beam([-0.14, 0.01, 1.08], [0.06, 0.03, 1.39], 0.026, iron),
    ...lantern(0.23, 0.03, 0.94),
    // Rope lashing coils around the timber wharf post
    ...[0.2, 0.27, 0.34, 0.41].flatMap((z) =>
      cylinder(-0.195, 0, z, z + 0.035, 0.082, 0.082, 10, hemp),
    ),
  ];
}

function buoy(): Mesh {
  return [
    // Smooth 16-segment riveted maritime channel bell buoy
    ...turn(
      0,
      0,
      [
        [0, 0.3, iron],
        [0.12, 0.4, coral],
        [0.24, 0.375, coral],
        [0.34, 0.3, chalk],
        [0.44, 0.19, coral],
        [0.54, 0.11, iron],
      ],
      16,
    ),
    // 4 wrought-iron lattice tower struts supporting a brass ship's bell & beacon
    ...Array.from({ length: 4 }, (_, i) => {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      return beam(
        [Math.cos(a) * 0.14, Math.sin(a) * 0.14, 0.46],
        [Math.cos(a) * 0.055, Math.sin(a) * 0.055, 0.76],
        0.024,
        iron,
      );
    }).flat(),
    ...turn(
      0,
      0,
      [
        [0.54, 0.068, brass],
        [0.64, 0.045, brass],
        [0.68, 0.025, iron],
      ],
      10,
    ),
    ...ellipsoid([0, 0, 0.78], [0.065, 0.065, 0.072], light, 10),
  ];
}

function wharfWall(): Mesh {
  return [
    ...edge(-0.49, 0.49, 0.22, 0.32, salt),
    ...edge(-0.49, 0.49, 0.6, 0.73, oak),
    // Diagonal timber bracing
    ...beam([0.41, -0.38, 0.28], [0.41, 0, 0.64], 0.044, salt),
    ...beam([0.41, 0, 0.64], [0.41, 0.38, 0.28], 0.044, salt),
    // 12-segment round weathered pier pilings with beveled caps & braided hemp lashings
    ...[-0.39, 0, 0.39].flatMap((y, i) => [
      ...cylinder(0.418, y, 0, 0.86 + (i % 2) * 0.06, 0.074, 0.064, 12, i % 2 ? oak : salt),
      ...cylinder(0.418, y, 0.86 + (i % 2) * 0.06, 0.9 + (i % 2) * 0.06, 0.064, 0.032, 12, salt),
      ...[0.65, 0.7, 0.75].flatMap((z) => cylinder(0.418, y, z, z + 0.03, 0.078, 0.078, 12, hemp)),
    ]),
  ];
}

function wharfRoof(): Mesh {
  const profile: readonly (readonly [number, number])[] = [
    [-0.48, 0.04],
    [-0.35, 0.1],
    [-0.04, 0.47],
    [0.41, 0.13],
    [0.48, 0.11],
  ];
  return [
    ...Array.from({ length: 12 }, (_, i) => {
      const y = -0.48 + i * 0.08;
      return loft(
        profile.map(([x, z]) => [x, y, z]),
        profile.map(([x, z]) => [x, y + 0.08, z]),
        harborSlate,
      );
    }).flat(),
    ...profile.flatMap(([x, z], i) =>
      i === 2 || i === 0 || i === 4 ? beam([x, -0.49, z], [x, 0.49, z], 0.048, oak) : [],
    ),
    ...[-0.44, -0.15, 0.15, 0.44].flatMap((y) =>
      line(
        profile.map(([x, z]) => [x, y, z - 0.028]),
        0.042,
        salt,
      ),
    ),
  ];
}

function gantry(): Mesh {
  return [
    ...[-0.2, 1.22].flatMap((x) => [
      ...box([x - 0.22, -0.43, 0], [x + 0.22, 0.43, 0.095], rock),
      ...[-0.29, 0.29].flatMap((y) => [
        ...cylinder(x, y, 0.08, 1.32, 0.082, 0.072, 12, oak),
        ...beam([x - 0.14, y, 0.34], [x + 0.13, y, 0.98], 0.068, salt),
        ...[0.24, 0.3, 0.36].flatMap((z) => cylinder(x, y, z, z + 0.028, 0.088, 0.088, 10, hemp)),
      ]),
      ...beam([x, -0.32, 1.22], [x, 0.32, 1.22], 0.128, oak),
      ...lantern(x, 0.3, 0.9),
    ]),
    // Heavy overhead timber sign-gantry beam with iron strap caps
    ...beam([-0.44, 0.12, 1.33], [1.445, 0.12, 1.33], 0.128, salt),
    ...[-0.2, 1.22].flatMap((x) => box([x - 0.08, 0.04, 1.25], [x + 0.08, 0.2, 1.41], iron)),
    // Sagging hemp rigging line with 5 weathered nautical signal pennants
    ...line(
      [
        [-0.2, 0.12, 1.28],
        [0.15, 0.18, 1.11],
        [0.51, 0.22, 1.04],
        [0.87, 0.18, 1.11],
        [1.22, 0.12, 1.28],
      ],
      0.024,
      hemp,
    ),
    ...Array.from({ length: 5 }, (_, i) => {
      const x = 0.02 + i * 0.22;
      const z = 1.04 + Math.abs(i - 2) * 0.072;
      return polygon(
        [
          [x - 0.075, 0.205, z],
          [x + 0.085, 0.215, z],
          [x + 0.025, 0.225, z - 0.22],
        ],
        i % 3 === 0 ? coral : i % 3 === 1 ? teal : canvas,
      );
    }).flat(),
  ];
}

export const PIRATE_MODELS = {
  'saltwind-harbor-small': buoy,
  'saltwind-harbor-large': gantry,
  'saltwind-harbor-wall': wharfWall,
  'saltwind-harbor-roof': wharfRoof,
  'saltwind-harbor-wreck': wreck,
  'saltwind-harbor-skull-arch': skullArch,
  'saltwind-harbor-cannon': broadside,
  'saltwind-harbor-chests': hoard,
  'saltwind-harbor-lighthouse': lighthouse,
  'saltwind-harbor-anchor': anchor,
  'saltwind-harbor-bollard': bollard,
  'saltwind-harbor-barrels': barrels,
  'saltwind-harbor-flag': pennant,
  'saltwind-harbor-lantern': lampPost,
};
