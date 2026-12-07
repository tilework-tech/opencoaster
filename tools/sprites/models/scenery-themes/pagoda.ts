import {
  beam,
  box,
  cylinder,
  loft,
  material,
  PHYSICAL_Z,
  polygon,
  quad,
  rotateX,
  translateMesh,
} from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import { botanicalFoliageMaterial, leafCluster } from '../botanical-trees';
import { edge, ellipsoid, line, square, turn } from './landmark-mesh';

const clamp = (v: number): number => (v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v));

/** Hand-rubbed rich cinnabar/vermilion temple lacquer (harmonized crimson, zero neon red). */
const red: Material = material(ramp('red'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const grain = (hash2(Math.floor((x + y) * 40), Math.floor(pz * 68), 601) - 0.5) * 16;
    const satin = Math.sin(pz * 18 + (x - y) * 10) * 8;
    const d = grain + satin;
    return [clamp(168 + d), clamp(48 + d * 0.48), clamp(40 + d * 0.42)];
  },
});

/** Deep oxblood-mahogany lacquered structural joinery & eaves beams. */
const lacquer: Material = material(ramp('red'), {
  finish: 'wood',
  levelBias: -0.45,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const grain = (hash2(Math.floor((x + y) * 38), Math.floor(pz * 64), 607) - 0.5) * 16;
    return [clamp(114 + grain), clamp(36 + grain * 0.45), clamp(32 + grain * 0.4)];
  },
});

/** Antique glazed celadon-jade ceramic pagoda roof tiles (zero harsh neon cyan!). */
const jade: Material = material(ramp('signal'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const flute = Math.sin((x - y) * 34) * 12;
    const course = Math.floor(pz * 18);
    const fz = pz * 18 - course;
    const tVar = (hash2(Math.floor((x + y) * 10), course, 613) - 0.5) * 20;
    const seam = fz < 0.14 ? -22 : fz > 0.86 ? 10 : 0;
    const d = flute + tVar + seam;
    return [clamp(58 + d * 0.72), clamp(112 + d * 0.94), clamp(94 + d * 0.85)];
  },
});

/** Deep moss-emerald glazed ceramic tile troughs & shadowy eaves. */
const tile: Material = material(ramp('green'), {
  finish: 'masonry',
  levelBias: -0.25,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const tVar = (hash2(Math.floor((x + y) * 12), Math.floor(pz * 18), 617) - 0.5) * 22;
    return [clamp(44 + tVar * 0.7), clamp(86 + tVar * 0.9), clamp(72 + tVar * 0.8)];
  },
});

/** Patinated celadon-sage ceramic hip-ridges & corner crests. */
const ridge: Material = material(ramp('grass'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const grit = (hash2(Math.floor(x * 46), Math.floor((y + pz) * 46), 619) - 0.5) * 16;
    return [clamp(88 + grit * 0.8), clamp(134 + grit), clamp(106 + grit * 0.85)];
  },
});

/** Hand-planed aged dark Japanese hinoki/cedar timber. */
const wood: Material = material(ramp('wood'), {
  finish: 'wood',
  levelBias: -0.2,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const grain = (hash2(Math.floor((x + y) * 36), Math.floor(pz * 68), 631) - 0.5) * 20;
    return [clamp(96 + grain), clamp(64 + grain * 0.78), clamp(42 + grain * 0.62)];
  },
});

/** Weathered speckled Japanese garden granite with quartz mica & subtle damp base moss. */
const stone: Material = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const mica = (hash2(Math.floor(x * 54), Math.floor(y * 54 + pz * 42), 641) - 0.5) * 28;
    const mossN = hash2(Math.floor(x * 9), Math.floor(y * 9), 643);
    const moss = pz < 0.25 && mossN > 0.65 ? (0.25 - pz) * 120 : 0;
    return [
      clamp(144 + mica - moss * 0.45),
      clamp(142 + mica + moss * 0.25),
      clamp(134 + mica - moss * 0.45),
    ];
  },
});

/** Warm handcrafted washi shoji plaster & lantern screen paper with kumiko grid. */
const cream: Material = material(ramp('animal-ivory'), {
  finish: 'masonry',
  rgbShader: ([x, y, z], normal) => {
    const pz = z / PHYSICAL_Z;
    const along = Math.abs(normal[0]) > Math.abs(normal[1]) ? y : x;
    const isVert = Math.abs(normal[2]) < 0.55;
    const grid =
      isVert &&
      (Math.abs((((along * 9) % 1) + 1) % 1) < 0.08 || Math.abs((((pz * 9) % 1) + 1) % 1) < 0.08);
    const grit = (hash2(Math.floor(x * 46), Math.floor((y + pz) * 46), 647) - 0.5) * 12;
    if (grid) return [clamp(142 + grit), clamp(122 + grit), clamp(98 + grit)];
    return [clamp(214 + grit), clamp(202 + grit * 0.95), clamp(178 + grit * 0.88)];
  },
});

/** Crisp Zen Shirakawa raked granite garden gravel. */
const rakedGravel: Material = material(ramp('animal-ivory'), {
  finish: 'masonry',
  rgbShader: ([x, y]) => {
    const grit = (hash2(Math.floor(x * 74), Math.floor(y * 74), 653) - 0.5) * 24;
    return [clamp(192 + grit), clamp(186 + grit * 0.98), clamp(172 + grit * 0.94)];
  },
});

/** Burnished gilded temple brass finials & hardware. */
const brass: Material = material(ramp('yellow'), {
  finish: 'metal',
  levelBias: 0.15,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const sheen = Math.sin((x + y) * 16 + pz * 16) * 14;
    const grit = (hash2(Math.floor(x * 48), Math.floor(pz * 48), 659) - 0.5) * 14;
    const d = sheen + grit;
    return [clamp(212 + d), clamp(170 + d * 0.84), clamp(68 + d * 0.52)];
  },
});

/** Hammered patinated temple gong & brocade-orb bronze with concentric spun rings. */
const bronze: Material = material(ramp('orange'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const ring = Math.sin(Math.hypot(x, pz - 0.72) * 52) * 16;
    const hammer = (hash2(Math.floor(x * 50), Math.floor((y + pz) * 50), 661) - 0.5) * 18;
    const d = ring + hammer;
    return [clamp(162 + d), clamp(120 + d * 0.82), clamp(58 + d * 0.56)];
  },
});

/** Carved imperial celadon-jade granite stone for the Guardian Foo Lion (natural stone, NOT neon cyan!). */
const carvedJadeStone: Material = material(ramp('signal'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const vein = Math.sin(x * 14 - y * 11 + pz * 12) * 14;
    const grit = (hash2(Math.floor(x * 52), Math.floor((y + pz) * 52), 673) - 0.5) * 18;
    const d = vein + grit;
    return [clamp(118 + d * 0.82), clamp(146 + d * 0.96), clamp(128 + d * 0.86)];
  },
});

const dark: Material = material(ramp('animal-slate'), {
  finish: 'masonry',
  levelBias: -0.4,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const grit = (hash2(Math.floor(x * 46), Math.floor((y + pz) * 46), 677) - 0.5) * 20;
    return [clamp(62 + grit), clamp(60 + grit), clamp(66 + grit)];
  },
});

/** Warm paper-diffused amber Japanese temple lantern light. */
const light: Material = material(ramp('yellow'), {
  fixedLevel: 4,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const glow = Math.sin(pz * 24 + (x + y) * 18) * 14;
    return [250, clamp(206 + glow), clamp(106 + glow)];
  },
});

/** Natural sunlit Japanese garden koi-pond & rill slate-teal water. */
const rillWater: Material = material(ramp('signal'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const rip = Math.sin(x * 24 + y * 18 - pz * 12) * 12;
    return [clamp(64 + rip), clamp(114 + rip), clamp(118 + rip)];
  },
});

const koiOrange: Material = material(ramp('orange'), {
  rgbShader: ([x, y]) => {
    const spot = (hash2(Math.floor(x * 54), Math.floor(y * 54), 683) - 0.5) * 22;
    return [clamp(216 + spot), clamp(94 + spot * 0.7), clamp(38 + spot * 0.4)];
  },
});

const bambooStalk: Material = material(ramp('green'), {
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const grain = (hash2(Math.floor((x + y) * 48), Math.floor(pz * 36), 691) - 0.5) * 18;
    return [clamp(76 + grain * 0.8), clamp(114 + grain), clamp(58 + grain * 0.65)];
  },
});

const bambooSun = botanicalFoliageMaterial('grass', [22, 48, 22], [48, 84, 36], [84, 122, 48], {
  seed: 3601,
  zMin: 0.3,
  zMax: 1.8,
  freq: 15,
  canopyR: 0.42,
  fringe: 0.4,
});
const bambooDeep = botanicalFoliageMaterial('green', [16, 38, 18], [36, 68, 28], [66, 102, 40], {
  seed: 3602,
  zMin: 0.3,
  zMax: 1.8,
  freq: 15,
  canopyR: 0.42,
  fringe: 0.36,
});
const zenMoss = botanicalFoliageMaterial('grass', [22, 44, 20], [44, 74, 32], [74, 106, 44], {
  seed: 3603,
  zMin: 0.05,
  zMax: 0.35,
  freq: 16,
  canopyR: 0.3,
  fringe: 0.3,
});

function curvedRoof(x: number, y: number, z: number, rx: number, ry: number, rise: number): Mesh {
  const profile = [
    [1.02, 0.125],
    [0.86, 0.052],
    [0.66, 0.22],
    [0.44, 0.52],
    [0.275, 0.835],
  ] as const;
  const point = (face: number, t: number, [r, dz]: readonly [number, number]): Vec3 => {
    const cos = Math.cos((face * Math.PI) / 2);
    const sin = Math.sin((face * Math.PI) / 2);
    return [
      x + r * rx * (cos - t * sin),
      y + r * ry * (sin + t * cos),
      z + rise * (dz + t ** 4 * r * 0.27),
    ];
  };
  return [
    ...Array.from({ length: 4 }, (_, face) => [
      ...Array.from({ length: 12 }, (_, i) => {
        const t = -1 + i / 6;
        const other = t + 1 / 6;
        const side = (at: number, up: number): Vec3[] =>
          profile.map((p) => {
            const [px, py, pz] = point(face, at, p);
            return [px, py, pz + up];
          });
        return [
          ...loft(side(t, 0), side(t + 0.04, 0.02), tile),
          ...loft(side(t + 0.04, 0.02), side(other, 0), i % 2 ? jade : tile),
          ...beam(point(face, t, profile[0]), point(face, other, profile[0]), 0.036, jade),
        ];
      }).flat(),
      ...line(
        profile.map((p) => point(face, 1, p)),
        0.046,
        ridge,
      ),
      // Upturned gilded corner crest & miniature hanging bronze wind-bell
      ...beam(point(face, 0.94, profile[0]), point(face, 1, [1.03, 0.24]), 0.042, brass),
      ...ellipsoid(
        [
          point(face, 1, profile[0])[0],
          point(face, 1, profile[0])[1],
          point(face, 1, profile[0])[2] - 0.045,
        ],
        [0.024, 0.024, 0.036],
        brass,
        6,
      ),
    ]).flat(),
    ...box(
      [x - rx * 0.28, y - ry * 0.28, z + rise * 0.805],
      [x + rx * 0.28, y + ry * 0.28, z + rise * 0.915],
      tile,
    ),
  ];
}

function gallery(x: number, y: number, z: number, rx: number, ry: number, height: number): Mesh {
  return [
    ...box([x - rx, y - ry, z], [x + rx, y + ry, z + 0.12], lacquer),
    ...box(
      [x - rx * 0.77, y - ry * 0.76, z + 0.12],
      [x + rx * 0.77, y + ry * 0.76, z + height],
      cream,
    ),
    ...box(
      [x - rx * 0.89, y - ry * 0.91, z + height - 0.075],
      [x + rx * 0.89, y + ry * 0.91, z + height + 0.052],
      red,
    ),
    ...[-1, 1].flatMap((side) => [
      ...[-0.86, -0.45, 0, 0.45, 0.86].flatMap((t, i) => [
        ...cylinder(x + t * rx, y + side * ry * 0.85, z + 0.11, z + height, 0.04, 0.038, 8, red),
        ...cylinder(x + side * rx * 0.85, y + t * ry, z + 0.11, z + height, 0.04, 0.038, 8, red),
        // Traditional stepped dougong eaves bracket clusters
        ...box(
          [x + t * rx - 0.042, y + side * ry * 0.85 - 0.046, z + height - 0.044],
          [x + t * rx + 0.042, y + side * ry * 0.85 + 0.046, z + height + 0.034],
          i % 2 ? lacquer : brass,
        ),
      ]),
      ...beam(
        [x - rx * 0.89, y + side * ry * 0.86, z + height * 0.44],
        [x + rx * 0.89, y + side * ry * 0.86, z + height * 0.44],
        0.048,
        lacquer,
      ),
      ...beam(
        [x + side * rx * 0.86, y - ry * 0.89, z + height * 0.44],
        [x + side * rx * 0.86, y + ry * 0.89, z + height * 0.44],
        0.048,
        lacquer,
      ),
    ]),
  ];
}

function pagoda(): Mesh {
  return [
    ...box([-0.445, -0.435, 0], [2.445, 1.445, 0.115], stone),
    ...box([-0.295, -0.33, 0.105], [2.29, 1.33, 0.21], cream),
    ...gallery(1, 0.5, 0.2, 1.072, 0.667, 0.91),
    ...curvedRoof(1, 0.5, 1.05, 1.404, 0.896, 0.72),
    ...gallery(1, 0.5, 1.46, 0.834, 0.553, 0.801),
    ...curvedRoof(1, 0.5, 2.23, 1.13, 0.729, 0.6),
    ...gallery(1, 0.5, 2.639, 0.599, 0.422, 0.68),
    ...curvedRoof(1, 0.5, 3.283, 0.866, 0.623, 0.59),
    // Turned bronze sorin nine-ring spire finial
    ...turn(
      1,
      0.5,
      [
        [3.75, 0.11, bronze],
        [3.86, 0.082, brass],
        [3.93, 0.115, brass],
        [4.0, 0.075, bronze],
        [4.08, 0.12, brass],
        [4.19, 0.055, bronze],
        [4.28, 0.012, brass],
      ],
      14,
    ),
    // Recessed lacquered temple entrance portal, warm glowing shoji window accents & hanging lanterns
    ...box([0.73, 1.085, 0.205], [1.27, 1.135, 0.895], lacquer),
    ...box([0.81, 1.132, 0.21], [1.19, 1.158, 0.815], dark),
    ...beam([1.0, 1.162, 0.21], [1.0, 1.162, 0.81], 0.025, brass),
    // Warm lit shoji interior panes on 2nd and 3rd galleries
    ...box([0.82, 0.918, 1.68], [1.18, 0.942, 2.08], light),
    ...box([0.86, 0.748, 2.82], [1.14, 0.77, 3.16], light),
    ...[0.59, 1.41].flatMap((x) => hangingLamp(x, 1.12, 0.71)),
    ...[0.03, 0.072, 0.115].flatMap((z, i) =>
      box(
        [0.695 - z * 0.26, 1.21 - i * 0.036, z],
        [1.298 + z * 0.26, 1.415 - i * 0.088, z + 0.044],
        stone,
      ),
    ),
  ];
}

function moonGate(): Mesh {
  return [
    // Classic vermilion Myojin Torii gate on mossy granite shoes & dark nemaki collars
    ...[-0.3, 1.3].flatMap((x) => [
      ...box([x - 0.165, -0.4, 0], [x + 0.165, 0.4, 0.105], stone),
      ...cylinder(x, 0, 0.095, 0.29, 0.125, 0.114, 14, dark),
      ...cylinder(x, 0, 0.28, 1.59, 0.102, 0.082, 14, red),
      ...cylinder(x, 0, 1.515, 1.565, 0.108, 0.112, 12, brass),
    ]),
    // Lower tie-beam (nuki) with protruding wedges & central inscribed gakuzuka tablet
    ...beam([-0.44, 0, 1.256], [1.44, 0, 1.256], 0.108, red),
    ...box([0.41, -0.082, 1.275], [0.595, 0.082, 1.62], lacquer),
    ...box([0.375, 0.078, 1.33], [0.625, 0.11, 1.575], dark),
    ...beam([0.435, 0.114, 1.41], [0.565, 0.114, 1.505], 0.032, brass),
    ...beam([0.5, 0.114, 1.37], [0.5, 0.114, 1.54], 0.024, brass),
    // Sweeping upturned double-curved kasagi lintel capped with antique celadon tiles & brass ends
    ...line(
      [
        [-0.41, 0, 1.8],
        [-0.24, 0, 1.684],
        [0.5, 0, 1.628],
        [1.24, 0, 1.684],
        [1.41, 0, 1.8],
      ],
      0.135,
      red,
    ),
    ...line(
      [
        [-0.435, 0, 1.884],
        [-0.26, 0, 1.786],
        [0.5, 0, 1.738],
        [1.26, 0, 1.786],
        [1.435, 0, 1.884],
      ],
      0.116,
      jade,
    ),
    ...line(
      [
        [-0.44, 0.068, 1.935],
        [-0.26, 0.068, 1.835],
        [0.5, 0.068, 1.784],
        [1.26, 0.068, 1.835],
        [1.44, 0.068, 1.935],
      ],
      0.036,
      brass,
    ),
  ];
}

function guardianLion(): Mesh {
  return [
    // Stepped mossy granite & carved lotus temple plinth
    ...box([-0.43, -0.39, 0], [0.42, 0.39, 0.14], stone),
    ...box([-0.37, -0.325, 0.14], [0.37, 0.32, 0.24], cream),
    ...box([-0.34, -0.295, 0.235], [0.34, 0.295, 0.27], ridge),
    // Majestic sculpted celadon-jade-stone Imperial Foo Lion (natural stone, ZERO cyan balloon!)
    ...ellipsoid([-0.115, 0, 0.61], [0.245, 0.25, 0.39], carvedJadeStone, 16),
    ...ellipsoid([0.035, 0, 1.05], [0.265, 0.285, 0.29], carvedJadeStone, 16),
    ...ellipsoid([0.21, 0, 1.045], [0.18, 0.195, 0.2], ridge, 14),
    ...ellipsoid([0.315, 0, 1.028], [0.108, 0.128, 0.108], carvedJadeStone, 12),
    // Carved chest collar ribbon & hanging bronze temple bell
    ...ellipsoid([0.195, 0, 0.78], [0.065, 0.065, 0.068], brass, 10),
    ...box([0.345, -0.095, 0.96], [0.378, 0.095, 0.992], dark),
    ...[-1, 1].flatMap((side) => [
      ...ellipsoid([0.025, side * 0.195, 1.295], [0.084, 0.08, 0.084], carvedJadeStone, 10),
      ...ellipsoid([0.22, side * 0.132, 1.145], [0.06, 0.052, 0.05], cream, 10),
      ...ellipsoid([0.272, side * 0.158, 1.14], [0.02, 0.02, 0.022], dark, 8),
      // Muscular forelegs & carved stone paws
      ...beam(
        [0.118, side * 0.158, 0.75],
        [0.184, side * 0.178, side === 1 ? 0.41 : 0.305],
        0.11,
        carvedJadeStone,
      ),
      ...ellipsoid(
        [0.205, side * 0.182, side === 1 ? 0.438 : 0.305],
        [0.132, 0.095, 0.065],
        ridge,
        10,
      ),
      // Carved spiral stone mane curls framing the lion's head
      ...[0.45, 0.85, 1.25, 1.65, 2.05].flatMap((a, i) =>
        ellipsoid(
          [
            0.055 + 0.182 * Math.cos(a),
            side * (0.205 + (i % 2) * 0.044),
            0.92 + 0.28 * Math.sin(a),
          ],
          [0.076, 0.07, 0.074],
          i % 2 ? carvedJadeStone : ridge,
          9,
        ),
      ),
    ]),
    // Hammered bronze openwork brocade ball under the guardian's raised paw
    ...ellipsoid([0.228, 0.182, 0.33], [0.118, 0.112, 0.108], bronze, 12),
    ...line(
      [
        [-0.31, 0, 0.48],
        [-0.38, 0.185, 0.565],
        [-0.245, 0.288, 0.77],
      ],
      0.078,
      carvedJadeStone,
    ),
  ];
}

function hangingLamp(x: number, y: number, z: number): Mesh {
  return [
    ...turn(
      x,
      y,
      [
        [z, 0.088, wood],
        [z + 0.04, 0.084, lacquer],
        [z + 0.18, 0.102, light],
        [z + 0.225, 0.108, lacquer],
        [z + 0.265, 0.048, brass],
      ],
      10,
    ),
    ...[-1, 1].flatMap((s) =>
      [-1, 1].flatMap((t) =>
        beam(
          [x + s * 0.062, y + t * 0.062, z + 0.034],
          [x + s * 0.066, y + t * 0.066, z + 0.2],
          0.018,
          lacquer,
        ),
      ),
    ),
  ];
}

function koiLantern(): Mesh {
  return [
    // Carved 16-segment granite lotus moonpool basin with natural slate-teal water
    ...cylinder(0, 0, 0, 0.115, 0.42, 0.398, 16, stone),
    ...cylinder(0, 0, 0.112, 0.13, 0.34, 0.332, 16, rillWater),
    // Floating miniature botanical lily pads on the moonpool surface
    ...ellipsoid([-0.22, 0.18, 0.135], [0.072, 0.065, 0.012], zenMoss, 8),
    ...ellipsoid([0.2, -0.22, 0.135], [0.065, 0.058, 0.012], zenMoss, 8),
    // Traditional carved stone toro lantern pedestal, glowing fire-box & swept stone umbrella cap
    ...turn(
      0,
      0,
      [
        [0.115, 0.165, stone],
        [0.22, 0.145, stone],
        [0.625, 0.078, stone],
        [0.7, 0.162, cream],
      ],
      12,
    ),
    ...hangingLamp(0, 0, 0.686),
    ...turn(
      0,
      0,
      [
        [0.91, 0.295, stone],
        [0.965, 0.28, stone],
        [1.11, 0.078, cream],
        [1.175, 0.034, brass],
      ],
      12,
    ),
    // Two gracefully sculpted calico Nishikigoi koi swimming around the lantern base
    ...[-1, 1].flatMap((s) => [
      ...ellipsoid(
        [s * 0.19, s * 0.205, 0.165],
        [0.135, 0.07, 0.048],
        s === 1 ? cream : koiOrange,
        12,
      ),
      ...polygon(
        [
          [s * 0.078, s * 0.205, 0.178],
          [s * 0.044, s * 0.295, 0.16],
          [s * 0.008, s * 0.218, 0.185],
        ],
        s === 1 ? koiOrange : cream,
      ),
      ...ellipsoid(
        [s * 0.23, s * 0.2, 0.206],
        [0.054, 0.042, 0.014],
        s === 1 ? koiOrange : cream,
        8,
      ),
    ]),
  ];
}

function bamboo(): Mesh {
  return [
    // Velvety mossy garden rock mound
    ...ellipsoid([0, 0, 0.075], [0.42, 0.36, 0.105], stone, 12),
    ...leafCluster([0, 0, 0.13], [0.36, 0.32, 0.09], zenMoss, bambooDeep, 3610, 9),
    // 6 gently swaying multi-jointed bamboo canes with pale nodal rings & lush botanical leaf clouds!
    ...[
      [-0.175, -0.145, 1.38],
      [-0.1, 0.02, 1.48],
      [0.05, -0.19, 1.68],
      [0.095, 0.12, 1.2],
      [0.225, 0.03, 1.32],
      [-0.04, 0.19, 1.06],
    ].flatMap(([x, y, h], i) => [
      ...cylinder(x!, y!, 0.08, h!, 0.05, 0.034, 10, i % 2 ? bambooStalk : ridge),
      ...Array.from({ length: 5 }, (_, j) => {
        const z = ((j + 1) * h!) / 6;
        return cylinder(x!, y!, z, z + 0.026, 0.056 - j * 0.003, 0.055 - j * 0.003, 10, cream);
      }).flat(),
      // Lush delicate cascading botanical bamboo foliage clusters at upper nodes!
      ...leafCluster(
        [x! + Math.cos(i * 2.1) * 0.11, y! + Math.sin(i * 2.1) * 0.11, h! * 0.92],
        [0.2, 0.19, 0.15],
        bambooSun,
        bambooDeep,
        3620 + i,
        9,
      ),
      ...leafCluster(
        [x! - Math.cos(i * 1.7) * 0.12, y! - Math.sin(i * 1.7) * 0.12, h! * 0.68],
        [0.16, 0.15, 0.12],
        bambooDeep,
        bambooDeep,
        3630 + i,
        7,
      ),
    ]),
  ];
}

function footbridge(): Mesh {
  const points = Array.from({ length: 13 }, (_, i) => {
    const x = -0.44 + i * (1.88 / 12);
    return [x, 0.09 + 0.435 * Math.sin((i * Math.PI) / 12)] as const;
  });
  return [
    ...box([-0.455, -0.42, 0], [1.455, 0.42, 0.07], stone),
    ...box([0.04, -0.422, 0.07], [0.955, 0.422, 0.084], rillWater),
    // Floating lily pads on the ornamental rill beneath the bridge
    ...ellipsoid([0.32, 0.34, 0.09], [0.068, 0.056, 0.012], zenMoss, 8),
    ...ellipsoid([0.74, 0.3, 0.09], [0.058, 0.052, 0.012], zenMoss, 8),
    // Cambered weathered cedar timber deck planks
    ...points.slice(1).flatMap(([x, z], i) => {
      const [a, b] = points[i]!;
      return quad(
        [
          [a, -0.285, b],
          [x - 0.008, -0.285, z],
          [x - 0.008, 0.285, z],
          [a, 0.285, b],
        ],
        i % 2 ? cream : wood,
      );
    }),
    // Curved vermilion-lacquer drum-bridge railings with brass giboshi newel caps
    ...[-0.32, 0.32].flatMap((y) => [
      ...line(
        points.map(([x, z]) => [x, y, z]),
        0.084,
        lacquer,
      ),
      ...line(
        points.map(([x, z]) => [x, y, z + 0.18]),
        0.036,
        lacquer,
      ),
      ...line(
        points.map(([x, z]) => [x, y, z + 0.335]),
        0.06,
        red,
      ),
      ...[0, 3, 6, 9, 12].flatMap((i) => {
        const [x, z] = points[i]!;
        return [
          ...beam([x, y, z], [x, y, z + 0.375], 0.058, lacquer),
          ...turn(
            x,
            y,
            [
              [z + 0.365, 0.048, brass],
              [z + 0.4, 0.052, brass],
              [z + 0.435, 0.018, brass],
            ],
            10,
          ),
        ];
      }),
    ]),
  ];
}

function gongStand(): Mesh {
  return [
    ...box([-0.445, -0.305, 0], [0.445, 0.33, 0.098], stone),
    ...[-0.35, 0.35].flatMap((x) => [
      ...beam([x, 0.014, 0.09], [x, 0.014, 1.195], 0.088, lacquer),
      ...beam([x, 0.012, 0.52], [x, 0.255, 0.098], 0.054, wood),
      ...beam([x, 0.012, 0.52], [x, -0.23, 0.098], 0.05, wood),
      ...cylinder(x, 0.014, 1.18, 1.26, 0.06, 0.022, 10, brass),
    ]),
    // Curved upturned dragon-tail vermilion crossbar
    ...line(
      [
        [-0.44, 0.016, 1.225],
        [-0.285, 0.016, 1.162],
        [0.285, 0.016, 1.162],
        [0.44, 0.016, 1.225],
      ],
      0.074,
      red,
    ),
    // 24-segment hammered patinated bronze temple moon-gong with concentric boss
    ...translateMesh(
      rotateX(
        turn(
          0,
          0,
          [
            [0, 0.285, bronze],
            [0.045, 0.288, brass],
            [0.062, 0.265, bronze],
            [0.078, 0.14, bronze],
            [0.092, 0.075, brass],
          ],
          24,
        ),
        -Math.PI / 2,
        0,
        0,
      ),
      0,
      0,
      0.728,
    ),
    ...[-0.125, 0.125].flatMap((x) => beam([x, 0.02, 1.158], [x, 0.055, 0.975], 0.024, brass)),
    ...beam([0.38, 0.215, 0.11], [0.22, 0.27, 0.785], 0.036, wood),
    ...ellipsoid([0.213, 0.275, 0.81], [0.05, 0.046, 0.062], red, 10),
  ];
}

function rakedGarden(): Mesh {
  return [
    // Dressed mossy granite Zen border frame & pale Shirakawa raked gravel bed
    ...box([-0.448, -0.445, 0], [1.445, 1.445, 0.102], stone),
    ...box([-0.375, -0.37, 0.1], [1.375, 1.36, 0.115], rakedGravel),
    // Sculpted concentric Zen raked wave ripples circling the scholar rocks
    ...[0.26, 0.39, 0.52, 0.65, 0.78].flatMap((r) =>
      line(
        Array.from({ length: 25 }, (_, i) => {
          const a = (i * Math.PI) / 12;
          return [0.28 + Math.cos(a) * r * 0.94, 0.42 + Math.sin(a) * r, 0.118];
        }),
        0.02,
        stone,
      ),
    ),
    // Velvety botanical moss cushions cradling 3 craggy dark Suiseki scholar rocks
    ...[
      [0.22, 0.38, 0.44],
      [0.47, 0.56, 0.26],
      [0.05, 0.42, 0.24],
    ].flatMap(([x, y, z], i) => [
      ...leafCluster([x!, y!, 0.155], [0.2, 0.175, 0.072], zenMoss, bambooDeep, 3640 + i, 8),
      ...ellipsoid(
        [x!, y!, 0.175 + z! * 0.31],
        [0.135, 0.145, z! * 0.45],
        i % 2 ? stone : dark,
        11,
      ),
    ]),
    // Natural curved row of granite Zen stepping stones
    ...[0.15, 0.415, 0.695, 0.96, 1.22].flatMap((y, i) =>
      ellipsoid([1.08 + Math.sin(i * 1.7) * 0.088, y, 0.132], [0.178, 0.112, 0.04], stone, 10),
    ),
  ];
}

function stoneLamp(): Mesh {
  return [
    ...square(0, 0, 0, 0.135, 0.265, 0.225, stone),
    ...square(0, 0, 0.132, 0.445, 0.128, 0.095, cream),
    ...square(0, 0, 0.445, 0.495, 0.195, 0.195, lacquer),
    ...hangingLamp(0, 0, 0.495),
    ...curvedRoof(0, 0, 0.715, 0.315, 0.315, 0.29),
    ...ellipsoid([0, 0, 1.0], [0.04, 0.04, 0.048], brass, 8),
  ];
}

function pavilion(): Mesh {
  return [
    ...box([-0.445, -0.445, 0], [1.445, 1.445, 0.112], stone),
    ...box([-0.305, -0.31, 0.108], [1.31, 1.305, 0.185], cream),
    ...[-0.218, 1.218].flatMap((x) =>
      [-0.218, 1.218].flatMap((y) => [
        ...cylinder(x, y, 0.18, 1.28, 0.08, 0.068, 12, wood),
        ...cylinder(x, y, 0.182, 0.315, 0.11, 0.098, 12, stone),
        ...hangingLamp(x, y, 0.975),
      ]),
    ),
    ...box([-0.345, -0.345, 1.18], [1.345, 1.345, 1.28], lacquer),
    ...curvedRoof(0.5, 0.5, 1.24, 0.912, 0.912, 0.7),
    ...turn(
      0.5,
      0.5,
      [
        [1.77, 0.094, bronze],
        [1.92, 0.062, brass],
        [2.02, 0.072, brass],
        [2.11, 0.018, brass],
      ],
      12,
    ),
  ];
}

function latticeWall(): Mesh {
  const lattice = (y: number, z: number, other: number, rise: number, mat: Material) =>
    beam([0.423, y, z], [0.423, other, rise], 0.032, mat);
  return [
    ...edge(-0.49, 0.49, 0, 0.14, stone),
    ...edge(-0.49, 0.49, 0.138, 0.255, lacquer),
    ...edge(-0.49, 0.49, 0.845, 0.97, tile),
    ...[-0.43, 0, 0.43].flatMap((y) => [
      ...beam([0.422, y, 0.12], [0.422, y, 0.875], 0.078, red),
      ...beam([0.423, y, 0.335], [0.423, y, 0.4], 0.088, brass),
    ]),
    ...[-0.414, 0.017].flatMap((y) => [
      ...lattice(y, 0.275, y + 0.396, 0.808, lacquer),
      ...lattice(y, 0.808, y + 0.396, 0.275, lacquer),
      ...lattice(y, 0.548, y + 0.396, 0.548, tile),
      ...lattice(y + 0.198, 0.275, y + 0.198, 0.815, jade),
    ]),
  ];
}

export const PAGODA_MODELS = {
  'moss-lanterns-small': stoneLamp,
  'moss-lanterns-large': pavilion,
  'moss-lanterns-wall': latticeWall,
  'moss-lanterns-roof': () => [
    ...curvedRoof(0, 0, 0.046, 0.464, 0.464, 0.664),
    ...turn(
      0,
      0,
      [
        [0.54, 0.065, bronze],
        [0.65, 0.072, brass],
        [0.775, 0.02, brass],
      ],
      12,
    ),
  ],
  'moss-lanterns-pagoda': pagoda,
  'moss-lanterns-torii': moonGate,
  'moss-lanterns-lion': guardianLion,
  'moss-lanterns-koi': koiLantern,
  'moss-lanterns-bamboo': bamboo,
  'moss-lanterns-bridge': footbridge,
  'moss-lanterns-gong': gongStand,
  'moss-lanterns-garden': rakedGarden,
};
