import { beam, box, cylinder, polygon, quad, rotateX, rotateZ, translateMesh } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ellipsoid, glow, line, paint, square, turn } from './landmark-mesh';

// Warm desert & oasis palette materials with tuned surface finishes.
const sand = { ...paint('animal-gold', 1), finish: 'masonry' } as const;
const warmSand = { ...paint('animal-gold'), finish: 'masonry' } as const;
const ochre = { ...paint('orange'), finish: 'masonry' } as const;
const burntOchre = { ...paint('orange', -1), finish: 'masonry' } as const;
const terracotta = { ...paint('brick'), finish: 'masonry' } as const;
const litTerracotta = { ...paint('brick', 1), finish: 'masonry' } as const;
const canyonShadow = { ...paint('animal-chestnut', -1), finish: 'masonry' } as const;
const adobeWall = { ...paint('animal-gold'), finish: 'masonry' } as const;
const adobeSun = { ...paint('animal-ivory', -1), finish: 'masonry' } as const;
const sandstone = { ...paint('timber'), finish: 'masonry' } as const;
const paleStone = { ...paint('stone', 1), finish: 'masonry' } as const;
const boneIvory = { ...paint('animal-ivory', 1), finish: 'masonry' } as const;
const boneShade = { ...paint('animal-ivory', -1), finish: 'masonry' } as const;
const hornTint = { ...paint('stone'), finish: 'wood' } as const;
const barkWood = { ...paint('wood'), finish: 'wood' } as const;
const barkLight = { ...paint('timber'), finish: 'wood' } as const;
const barkDark = { ...paint('animal-chestnut', -1), finish: 'wood' } as const;
const cedar = { ...paint('wood', 1), finish: 'wood' } as const;
const cactusGreen = paint('green');
const cactusLit = paint('grass', 1);
const cactusDark = paint('green', -1);
const sageLeaf = paint('foam', -1);
const palmDark = paint('green', -1);
const palmMid = paint('green');
const palmLit = paint('grass', 1);
const dateAmber = paint('orange', 1);
const dateGold = paint('yellow');
const creamBloom = paint('animal-ivory', 1);
const magentaBloom = paint('pink', 1);
const deepMagenta = paint('pink', -1);
const goldAccent = { ...paint('yellow', 1), finish: 'metal' } as const;
const brass = { ...paint('yellow'), finish: 'metal' } as const;
const crimsonCloth = paint('red');
const brightCrimson = paint('red', 1);
const goldCloth = paint('yellow', 1);
const wovenCream = paint('animal-ivory', 1);
const rugIndigo = paint('blue');
const springDeep = { ...paint('blue', 1), finish: 'glass' } as const;
const springTurquoise = { ...paint('signal', 1), finish: 'glass' } as const;
const springShallow = { ...paint('foam', 1), finish: 'glass' } as const;
const springSparkle = glow('foam');
const lanternCore = glow('yellow');
const lanternWarm = glow('orange');
const shadeInterior = paint('gloom');
const potteryClay = { ...paint('brick', 1), finish: 'paint' } as const;
const potteryBand = paint('animal-ivory');

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function norm(v: Vec3): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

/** Smooth circular/polygonal lofted tube along a 3D centerline with per-station radius. */
function tube(
  stations: readonly (readonly [Vec3, number, Material?])[],
  segments: number,
  defaultMat: Material,
  capEnds: { start?: boolean; end?: boolean } = {},
): Mesh {
  if (stations.length < 2) return [];
  const rings: Vec3[][] = [];
  for (let i = 0; i < stations.length; i++) {
    const [p, r] = stations[i]!;
    const prev = stations[Math.max(0, i - 1)]![0];
    const next = stations[Math.min(stations.length - 1, i + 1)]![0];
    const tangent = norm([next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]]);
    const ref: Vec3 = Math.abs(tangent[2]) > 0.92 ? [1, 0, 0] : [0, 0, 1];
    const u = norm(cross(tangent, ref));
    const v = norm(cross(tangent, u));
    const ring: Vec3[] = [];
    for (let s = 0; s < segments; s++) {
      const a = (s / segments) * Math.PI * 2;
      const ca = Math.cos(a) * r;
      const sa = Math.sin(a) * r;
      ring.push([
        p[0] + u[0] * ca + v[0] * sa,
        p[1] + u[1] * ca + v[1] * sa,
        p[2] + u[2] * ca + v[2] * sa,
      ]);
    }
    rings.push(ring);
  }
  const mesh: Mesh = [];
  for (let i = 0; i < stations.length - 1; i++) {
    const a = rings[i]!;
    const b = rings[i + 1]!;
    const mat = stations[i + 1]![2] ?? stations[i]![2] ?? defaultMat;
    for (let s = 0; s < segments; s++) {
      const next = (s + 1) % segments;
      mesh.push(...quad([a[s]!, a[next]!, b[next]!, b[s]!], mat));
    }
  }
  if (capEnds.start) mesh.push(...polygon(rings[0]!, stations[0]![2] ?? defaultMat));
  if (capEnds.end)
    mesh.push(
      ...polygon(rings[rings.length - 1]!, stations[stations.length - 1]![2] ?? defaultMat),
    );
  return mesh;
}

/** Organic uneven rock/dune mound with faceted strata silhouette. */
function organicMound(
  at: Vec3,
  radius: Vec3,
  seed: number,
  sideMat: Material,
  topMat: Material,
  segments = 9,
  taper = 0.72,
): Mesh {
  const [x, y, z] = at;
  const [rx, ry, rz] = radius;
  const ring = (widthScale: number, level: number, phaseSeed: number): Vec3[] =>
    Array.from({ length: segments }, (_, i): Vec3 => {
      const a = (i * Math.PI * 2) / segments;
      const rough = 0.8 + hash2(i, seed, phaseSeed) * 0.28;
      return [
        x + Math.cos(a) * rx * widthScale * rough,
        y + Math.sin(a) * ry * widthScale * rough,
        z + rz * (level + hash2(i, seed, phaseSeed + 7) * 0.1),
      ];
    });
  const low = ring(0.95, 0, 11);
  const mid = ring(1.0, 0.48, 23);
  const top = ring(taper, 0.92, 37);
  const mesh = polygon(top, topMat);
  for (let i = 0; i < segments; i++) {
    const n = (i + 1) % segments;
    mesh.push(
      ...quad([low[i]!, low[n]!, mid[n]!, mid[i]!], sideMat),
      ...quad([mid[i]!, mid[n]!, top[n]!, top[i]!], i % 3 === 0 ? topMat : sideMat),
    );
  }
  return mesh;
}

/** Sculpted five-petal flower blossom with a bright center core. */
function blossom(at: Vec3, radius: number, petalMat: Material, centerMat: Material): Mesh {
  const [x, y, z] = at;
  const mesh: Mesh = [
    ...ellipsoid(
      [x, y, z + radius * 0.22],
      [radius * 0.35, radius * 0.35, radius * 0.26],
      centerMat,
      6,
    ),
  ];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const px = -dy * radius * 0.42;
    const py = dx * radius * 0.42;
    mesh.push(
      ...polygon(
        [
          [x + dx * radius * 0.15, y + dy * radius * 0.15, z + radius * 0.12],
          [x + dx * radius * 0.65 + px, y + dy * radius * 0.65 + py, z + radius * 0.28],
          [x + dx * radius, y + dy * radius, z + radius * 0.18],
          [x + dx * radius * 0.65 - px, y + dy * radius * 0.65 - py, z + radius * 0.28],
        ],
        petalMat,
      ),
    );
  }
  return mesh;
}

/** Folded, sunlit dagger leaf or reed blade from root to tip. */
function foldedBlade(
  root: Vec3,
  tip: Vec3,
  width: number,
  arch: number,
  mat: Material,
  highlight: Material,
): Mesh {
  const dx = tip[0] - root[0];
  const dy = tip[1] - root[1];
  const reach = Math.hypot(dx, dy) || 1;
  const mid: Vec3 = [root[0] + dx * 0.52, root[1] + dy * 0.52, (root[2] + tip[2]) * 0.5 + arch];
  const left: Vec3 = [mid[0] - (dy * width) / reach, mid[1] + (dx * width) / reach, mid[2] - 0.015];
  const right: Vec3 = [
    mid[0] + (dy * width) / reach,
    mid[1] - (dx * width) / reach,
    mid[2] - 0.015,
  ];
  return [...quad([root, left, tip, mid], mat), ...quad([root, mid, tip, right], highlight)];
}

/** Small cluster of dry desert grass / scrub tufts. */
function desertScrub(x: number, y: number, z: number, scale: number, seed: number): Mesh {
  const mesh: Mesh = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + hash2(i, seed, 3) * 0.4;
    const r = (0.06 + hash2(i, seed, 9) * 0.05) * scale;
    const h = (0.09 + hash2(i, seed, 17) * 0.07) * scale;
    mesh.push(
      ...foldedBlade(
        [x, y, z],
        [x + Math.cos(a) * r, y + Math.sin(a) * r, z + h],
        0.018 * scale,
        0.016 * scale,
        i % 2 === 0 ? sageLeaf : cactusLit,
        i % 3 === 0 ? sandstone : cactusLit,
      ),
    );
  }
  return mesh;
}

// ---------------------------------------------------------------------------
// 1. 10060 — Giant Saguaro Cactus (height: 3, maxZ <= 1.22)
// ---------------------------------------------------------------------------
function giantSaguaroCactus(): Mesh {
  const mesh: Mesh = [
    // Warm desert sand apron & pebbles
    ...organicMound([0, 0, 0], [0.32, 0.29, 0.07], 60, warmSand, sand, 10, 0.65),
    ...organicMound([0.19, -0.14, 0.01], [0.09, 0.07, 0.055], 61, terracotta, litTerracotta, 7),
    ...organicMound([-0.21, 0.13, 0.01], [0.075, 0.065, 0.045], 62, sandstone, sand, 7),
    ...desertScrub(0.16, 0.17, 0.03, 1.0, 60),
    // Fluted main saguaro trunk (z: 0.03 -> 1.13)
    ...turn(
      0,
      0,
      [
        [0.03, 0.092, cactusDark],
        [0.2, 0.105, cactusGreen],
        [0.58, 0.118, cactusGreen],
        [0.95, 0.11, cactusGreen],
        [1.08, 0.088, cactusLit],
        [1.14, 0.035, cactusLit],
      ],
      12,
    ),
  ];
  // 10 crisp fluted vertical ribs running up the main trunk
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    mesh.push(
      ...line(
        [
          [c * 0.095, s * 0.095, 0.07],
          [c * 0.112, s * 0.112, 0.3],
          [c * 0.123, s * 0.123, 0.62],
          [c * 0.114, s * 0.114, 0.96],
          [c * 0.072, s * 0.072, 1.11],
        ],
        0.022,
        i % 2 === 0 ? cactusLit : cactusDark,
      ),
    );
  }
  // Asymmetric curved saguaro arms
  const addArm = (
    angle: number,
    startZ: number,
    reach: number,
    peakZ: number,
    radius: number,
    withFlowers: boolean,
  ): void => {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const stations: (readonly [Vec3, number, Material])[] = [
      [[dx * 0.07, dy * 0.07, startZ], radius * 0.82, cactusDark],
      [[dx * (reach * 0.62), dy * (reach * 0.62), startZ - 0.015], radius * 0.9, cactusGreen],
      [[dx * (reach * 0.94), dy * (reach * 0.94), startZ + 0.08], radius * 0.95, cactusGreen],
      [[dx * reach, dy * reach, startZ + (peakZ - startZ) * 0.48], radius, cactusGreen],
      [[dx * reach, dy * reach, peakZ - 0.055], radius * 0.92, cactusGreen],
      [[dx * reach, dy * reach, peakZ], radius * 0.45, cactusLit],
    ];
    mesh.push(...tube(stations, 10, cactusGreen, { end: true }));
    // Fluted arm ribs
    for (let r = 0; r < 6; r++) {
      const ra = (r / 6) * Math.PI * 2;
      const rx = Math.cos(ra) * (radius * 1.03);
      const ry = Math.sin(ra) * (radius * 1.03);
      mesh.push(
        ...line(
          [
            [dx * reach + rx, dy * reach + ry, startZ + 0.12],
            [dx * reach + rx, dy * reach + ry, peakZ - 0.06],
            [dx * reach + rx * 0.55, dy * reach + ry * 0.55, peakZ - 0.005],
          ],
          0.016,
          r % 2 === 0 ? cactusLit : cactusDark,
        ),
      );
    }
    if (withFlowers) {
      mesh.push(
        ...blossom(
          [dx * reach + 0.025, dy * reach + 0.015, peakZ + 0.004],
          0.042,
          creamBloom,
          dateGold,
        ),
        ...blossom(
          [dx * reach - 0.02, dy * reach - 0.02, peakZ - 0.005],
          0.036,
          creamBloom,
          dateGold,
        ),
      );
    }
  };

  // Classic tall right arm & lower-left arm aligned with the isometric horizontal diagonal
  // so the iconic saguaro silhouette reads boldly from view 0, plus a third arm on the cross axis.
  addArm(-0.68, 0.48, 0.31, 1.04, 0.072, true);
  addArm(2.44, 0.35, 0.29, 0.89, 0.068, true);
  addArm(0.88, 0.56, 0.22, 0.8, 0.056, true);

  // Delicate cream-white saguaro crown flowers ringing the main top (maxZ ~ 1.18)
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    mesh.push(
      ...blossom([Math.cos(a) * 0.052, Math.sin(a) * 0.052, 1.135], 0.048, creamBloom, dateGold),
    );
  }
  mesh.push(...blossom([0, 0, 1.152], 0.052, creamBloom, dateGold));
  return mesh;
}

// ---------------------------------------------------------------------------
// 2. 10061 — Prickly Pear & Barrel Cacti (height: 1, maxZ <= 0.40)
// ---------------------------------------------------------------------------
function pricklyPearPad(
  at: Vec3,
  rx: number,
  thickness: number,
  rz: number,
  yaw: number,
  tilt: number,
  mat: Material,
  edgeMat: Material,
): Mesh {
  // Sculpted flattened teardrop pad using an 8-sided beveled cushion
  const profile = [
    [-rz * 0.45, rx * 0.45, thickness * 0.7],
    [-rz * 0.1, rx * 0.92, thickness],
    [rz * 0.28, rx, thickness * 0.92],
    [rz * 0.55, rx * 0.68, thickness * 0.62],
  ] as const;
  const segments = 10;
  const rings = profile.map(([dz, w, t]) =>
    Array.from({ length: segments }, (_, i): Vec3 => {
      const a = (i / segments) * Math.PI * 2;
      return [Math.cos(a) * w, Math.sin(a) * t, dz];
    }),
  );
  const local: Mesh = [...polygon(rings[0]!, mat), ...polygon(rings[rings.length - 1]!, edgeMat)];
  for (let r = 0; r < rings.length - 1; r++) {
    const lo = rings[r]!;
    const hi = rings[r + 1]!;
    for (let i = 0; i < segments; i++) {
      const n = (i + 1) % segments;
      local.push(...quad([lo[i]!, lo[n]!, hi[n]!, hi[i]!], r === rings.length - 2 ? edgeMat : mat));
    }
  }
  return translateMesh(rotateZ(rotateX(local, tilt, 0, 0), yaw, 0, 0), at[0], at[1], at[2]);
}

function goldenBarrelCactus(x: number, y: number, z: number, r: number, h: number): Mesh {
  const mesh: Mesh = [
    ...turn(
      x,
      y,
      [
        [z, r * 0.72, cactusDark],
        [z + h * 0.35, r, cactusGreen],
        [z + h * 0.76, r * 0.94, cactusGreen],
        [z + h * 0.96, r * 0.54, cactusLit],
        [z + h, r * 0.22, dateGold],
      ],
      12,
    ),
    // Woolly golden crown cap
    ...ellipsoid([x, y, z + h * 0.95], [r * 0.44, r * 0.44, h * 0.14], dateGold, 8),
  ];
  // 10 crisp golden spine ribs curving over the barrel
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    mesh.push(
      ...line(
        [
          [x + c * r * 0.8, y + s * r * 0.8, z + h * 0.12],
          [x + c * r * 1.07, y + s * r * 1.07, z + h * 0.46],
          [x + c * r * 0.98, y + s * r * 0.98, z + h * 0.82],
          [x + c * r * 0.46, y + s * r * 0.46, z + h * 0.98],
        ],
        r * 0.13,
        i % 2 === 0 ? dateGold : sand,
      ),
    );
  }
  return mesh;
}

function pricklyPearCluster(): Mesh {
  const mesh: Mesh = [
    // Soft warm desert sand mound & terracotta gravel
    ...organicMound([0, 0, 0], [0.43, 0.39, 0.06], 61, warmSand, sand, 11, 0.74),
    ...organicMound([-0.28, -0.18, 0.015], [0.1, 0.08, 0.055], 63, terracotta, litTerracotta, 7),
    ...organicMound([0.26, 0.21, 0.01], [0.08, 0.065, 0.04], 64, sandstone, sand, 7),
    // Branching prickly-pear cactus cluster on the -x / +y side (maxZ ~ 0.39)
    ...pricklyPearPad(
      [-0.15, 0.04, 0.12],
      0.105,
      0.036,
      0.132,
      0.35,
      0.12,
      cactusDark,
      cactusGreen,
    ),
    ...pricklyPearPad([-0.26, 0.13, 0.195], 0.09, 0.031, 0.12, -0.5, -0.22, cactusGreen, cactusLit),
    ...pricklyPearPad([-0.03, 0.15, 0.2], 0.092, 0.031, 0.12, 1.05, 0.24, cactusGreen, cactusLit),
    ...pricklyPearPad(
      [-0.16, -0.09, 0.185],
      0.09,
      0.031,
      0.115,
      -0.95,
      0.25,
      cactusGreen,
      cactusLit,
    ),
    // Second-tier pads reaching upward
    ...pricklyPearPad([-0.28, 0.06, 0.3], 0.08, 0.028, 0.105, 0.45, -0.18, cactusGreen, cactusLit),
    ...pricklyPearPad([-0.11, 0.2, 0.31], 0.082, 0.029, 0.108, -0.25, 0.16, cactusLit, cactusLit),
    ...pricklyPearPad([-0.01, -0.02, 0.29], 0.078, 0.027, 0.1, 0.85, -0.15, cactusGreen, cactusLit),
    ...pricklyPearPad(
      [-0.22, -0.18, 0.255],
      0.074,
      0.027,
      0.095,
      0.2,
      0.28,
      cactusGreen,
      cactusLit,
    ),
    // Vibrant magenta blooms & tunas crowning the prickly-pear pads (maxZ ~ 0.39)
    ...blossom([-0.28, 0.06, 0.36], 0.054, magentaBloom, dateGold),
    ...blossom([-0.11, 0.2, 0.37], 0.056, magentaBloom, dateGold),
    ...blossom([-0.01, -0.02, 0.345], 0.05, magentaBloom, dateGold),
    ...blossom([-0.22, -0.18, 0.305], 0.044, deepMagenta, dateGold),
    ...ellipsoid([-0.04, 0.16, 0.265], [0.028, 0.025, 0.035], deepMagenta, 6),
    // Pair of ribbed golden barrel cacti on the +x / -y side
    ...goldenBarrelCactus(0.18, -0.06, 0.035, 0.145, 0.24),
    ...goldenBarrelCactus(0.08, -0.23, 0.03, 0.092, 0.16),
    ...goldenBarrelCactus(0.29, 0.08, 0.03, 0.078, 0.13),
    ...desertScrub(0.02, 0.27, 0.02, 0.95, 61),
  ];
  return mesh;
}

// ---------------------------------------------------------------------------
// 3. 10062 — Oasis Date Palm (height: 4, maxZ <= 1.63)
// ---------------------------------------------------------------------------
function featheredPalmFrond(
  crown: Vec3,
  angle: number,
  reach: number,
  rise: number,
  droop: number,
  mat: Material,
  litMat: Material,
): Mesh {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const pt = (t: number): Vec3 => {
    const zCurve = rise * Math.sin(t * Math.PI * 0.72) - droop * t * t;
    return [crown[0] + dx * reach * t, crown[1] + dy * reach * t, crown[2] + zCurve];
  };
  const mesh: Mesh = [...line([pt(0), pt(0.28), pt(0.56), pt(0.8), pt(1.0)], 0.018, barkLight)];
  // 5 paired feathered leaflets along each frond
  for (let i = 1; i <= 5; i++) {
    const t = i / 5.6;
    const root = pt(t);
    const ahead = pt(Math.min(1, t + 0.19));
    const leafW = 0.088 * Math.sin((t + 0.08) * Math.PI * 0.85);
    for (const side of [-1, 1]) {
      const tip: Vec3 = [
        ahead[0] - dy * leafW * side,
        ahead[1] + dx * leafW * side,
        ahead[2] - 0.045 - t * 0.04,
      ];
      mesh.push(...foldedBlade(root, tip, leafW * 0.42, 0.018, side > 0 ? mat : litMat, litMat));
    }
  }
  return mesh;
}

function oasisDatePalm(): Mesh {
  // Gracefully curved spine for the palm trunk (z: 0.03 -> 1.24)
  const spine = (t: number): Vec3 => [
    -0.06 + Math.sin(t * Math.PI * 0.82) * 0.14 + t * 0.05,
    0.04 - Math.sin(t * Math.PI * 0.65) * 0.08,
    0.03 + t * 1.21,
  ];
  const mesh: Mesh = [
    // Sandy oasis root mound & base grass blades
    ...organicMound([-0.06, 0.04, 0], [0.27, 0.25, 0.075], 62, warmSand, sand, 10, 0.68),
    ...desertScrub(-0.16, 0.12, 0.03, 1.1, 62),
    ...desertScrub(0.08, -0.06, 0.03, 0.95, 65),
  ];
  // 13 overlapping flared bark rings along the curved trunk
  const rings = 13;
  for (let i = 0; i < rings; i++) {
    const t0 = i / rings;
    const t1 = (i + 1.08) / rings;
    const p0 = spine(t0);
    const p1 = spine(Math.min(1, t1));
    const baseR = 0.095 - t0 * 0.036;
    const flareR = baseR * 1.22;
    mesh.push(
      ...tube(
        [
          [p0, baseR, i % 2 === 0 ? barkWood : barkDark],
          [
            [(p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5, (p0[2] + p1[2]) * 0.5],
            baseR * 0.96,
            barkWood,
          ],
          [p1, flareR, i % 2 === 0 ? barkLight : barkWood],
        ],
        9,
        barkWood,
        { end: i === rings - 1 },
      ),
    );
  }
  const crown = spine(1); // ~ [0.066, -0.031, 1.24]
  // Fibrous golden-brown crown heart
  mesh.push(
    ...ellipsoid([crown[0], crown[1], crown[2] + 0.03], [0.095, 0.095, 0.085], barkDark, 9),
  );

  // 4 lush hanging golden-amber date bunches beneath the fronds
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.45;
    const bx = crown[0] + Math.cos(a) * 0.12;
    const by = crown[1] + Math.sin(a) * 0.12;
    mesh.push(
      ...beam([crown[0], crown[1], crown[2] + 0.01], [bx, by, crown[2] - 0.1], 0.022, dateGold),
      ...ellipsoid([bx, by, crown[2] - 0.155], [0.058, 0.058, 0.072], dateAmber, 8),
      ...ellipsoid(
        [bx + Math.cos(a) * 0.025, by + Math.sin(a) * 0.025, crown[2] - 0.19],
        [0.044, 0.044, 0.052],
        dateGold,
        7,
      ),
    );
  }

  // Lower tier: 8 wide gracefully drooping outer fronds (staying inside [-0.48, 0.48])
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.15;
    const reach = 0.4 + (i % 2) * 0.04;
    mesh.push(...featheredPalmFrond(crown, a, reach, 0.2, 0.35, palmDark, palmMid));
  }
  // Upper tier: 6 rising sunlit star-burst fronds (apex around z ~ 1.57)
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.52;
    const reach = 0.32 + (i % 2) * 0.03;
    mesh.push(
      ...featheredPalmFrond(
        [crown[0], crown[1], crown[2] + 0.04],
        a,
        reach,
        0.3,
        0.14,
        palmMid,
        palmLit,
      ),
    );
  }
  // Central young upright spear shoots (maxZ ~ 1.57)
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    mesh.push(
      ...foldedBlade(
        [crown[0], crown[1], crown[2] + 0.05],
        [crown[0] + Math.cos(a) * 0.09, crown[1] + Math.sin(a) * 0.09, 1.56],
        0.032,
        0.02,
        palmMid,
        palmLit,
      ),
    );
  }
  return mesh;
}

// ---------------------------------------------------------------------------
// 4. 10063 — Joshua Tree (height: 3, maxZ <= 1.22)
// ---------------------------------------------------------------------------
function yuccaRosette(at: Vec3, radius: number, seed: number): Mesh {
  const [x, y, z] = at;
  // Shaggy dried golden-tan leaf skirt beneath the green rosette
  const mesh: Mesh = [
    ...turn(
      x,
      y,
      [
        [z - radius * 0.52, radius * 0.38, barkLight],
        [z - radius * 0.18, radius * 0.52, barkWood],
        [z + radius * 0.05, radius * 0.35, cactusDark],
      ],
      8,
    ),
  ];
  // 18 spiky radiating yucca dagger leaves forming a dense bristled sunburst
  for (let i = 0; i < 18; i++) {
    const golden = i * 2.399963 + seed * 0.7;
    const elev = -0.25 + (i / 17) * 1.65; // from slightly downward to straight up
    const len = radius * (0.88 + hash2(i, seed, 5) * 0.28);
    const horiz = Math.cos(elev) * len;
    const vert = Math.sin(elev) * len;
    const tip: Vec3 = [x + Math.cos(golden) * horiz, y + Math.sin(golden) * horiz, z + vert];
    const mat = i % 3 === 0 ? cactusDark : cactusGreen;
    const hi = i % 4 === 0 ? sageLeaf : cactusLit;
    mesh.push(...foldedBlade([x, y, z], tip, radius * 0.18, 0.012, mat, hi));
  }
  return mesh;
}

function joshuaTree(): Mesh {
  const mesh: Mesh = [
    // Rocky Mojave desert sand & weathered stones
    ...organicMound([0, 0, 0], [0.35, 0.32, 0.075], 63, warmSand, sand, 10, 0.7),
    ...organicMound([0.2, 0.15, 0.01], [0.1, 0.08, 0.055], 66, sandstone, paleStone, 7),
    ...organicMound([-0.22, -0.1, 0.01], [0.09, 0.075, 0.05], 67, terracotta, sandstone, 7),
    ...desertScrub(-0.18, 0.18, 0.025, 0.9, 63),
    // Gnarled fibrous lower trunk curving gently to the primary fork
    ...tube(
      [
        [[0.02, -0.02, 0.03], 0.1, barkDark],
        [[-0.02, 0.01, 0.22], 0.088, barkWood],
        [[-0.04, 0.03, 0.44], 0.08, barkWood],
      ],
      9,
      barkWood,
    ),
    // Fibrous bark texture ridges along the main trunk
    ...line(
      [
        [0.08, -0.04, 0.08],
        [0.05, 0.02, 0.27],
        [0.02, 0.05, 0.43],
      ],
      0.026,
      barkLight,
    ),
    ...line(
      [
        [-0.06, -0.05, 0.09],
        [-0.08, 0.01, 0.29],
        [-0.09, 0.04, 0.43],
      ],
      0.024,
      barkDark,
    ),
    // Primary fork 1: bold screen-left (-x, +y) gnarled arm splitting into two upturned heads
    ...tube(
      [
        [[-0.04, 0.03, 0.42], 0.072, barkWood],
        [[-0.18, 0.14, 0.57], 0.062, barkWood],
        [[-0.29, 0.21, 0.74], 0.054, barkLight],
        [[-0.31, 0.22, 0.89], 0.048, barkWood],
      ],
      8,
      barkWood,
    ),
    ...tube(
      [
        [[-0.18, 0.14, 0.57], 0.052, barkDark],
        [[-0.1, 0.27, 0.69], 0.046, barkWood],
        [[-0.11, 0.3, 0.82], 0.042, barkLight],
      ],
      7,
      barkWood,
    ),
    // Primary fork 2: tall central-right (+x, -y) crooked crown limb reaching highest (rosette peak ~ 1.18)
    ...tube(
      [
        [[-0.04, 0.03, 0.43], 0.07, barkWood],
        [[0.1, -0.08, 0.62], 0.06, barkWood],
        [[0.22, -0.17, 0.81], 0.054, barkLight],
        [[0.19, -0.14, 1.0], 0.048, barkWood],
      ],
      8,
      barkWood,
    ),
    // Secondary branch off central limb reaching wide out right (+x, +y)
    ...tube(
      [
        [[0.1, -0.08, 0.62], 0.052, barkDark],
        [[0.25, 0.05, 0.73], 0.045, barkWood],
        [[0.31, 0.09, 0.87], 0.04, barkLight],
      ],
      7,
      barkWood,
    ),
    // Primary fork 3: sculptural crooked elbow reaching back-left (-x, -y)
    ...tube(
      [
        [[-0.03, 0.02, 0.41], 0.06, barkDark],
        [[-0.11, -0.17, 0.54], 0.052, barkWood],
        [[-0.19, -0.25, 0.68], 0.045, barkWood],
        [[-0.18, -0.26, 0.8], 0.04, barkLight],
      ],
      7,
      barkWood,
    ),
    // 5 lush spiky green leaf rosettes crowning the forked limbs (maxZ ~ 1.18)
    ...yuccaRosette([0.19, -0.14, 1.01], 0.165, 1),
    ...yuccaRosette([-0.31, 0.22, 0.9], 0.155, 2),
    ...yuccaRosette([0.31, 0.09, 0.88], 0.145, 3),
    ...yuccaRosette([-0.11, 0.3, 0.83], 0.138, 4),
    ...yuccaRosette([-0.18, -0.26, 0.81], 0.142, 5),
  ];
  return mesh;
}

// ---------------------------------------------------------------------------
// 5. 10064 — Red Rock Arch (footprint: [2, 1], directional, height: 3, maxZ <= 1.22)
// ---------------------------------------------------------------------------
function redRockArch(): Mesh {
  const mesh: Mesh = [
    // Wind-swept red-sandstone scree aprons at both pier feet (x in [-0.47, 1.47])
    ...organicMound([-0.16, 0.03, 0], [0.31, 0.36, 0.14], 64, canyonShadow, terracotta, 10, 0.78),
    ...organicMound([1.18, -0.04, 0], [0.28, 0.31, 0.12], 65, terracotta, ochre, 10, 0.76),
    // Eroded talus boulders & desert scrub near the massive western buttress
    ...organicMound([-0.33, 0.24, 0.02], [0.13, 0.11, 0.12], 66, burntOchre, litTerracotta, 7),
    ...organicMound([1.3, 0.2, 0.015], [0.11, 0.1, 0.095], 67, terracotta, warmSand, 7),
    ...organicMound([0.05, -0.26, 0.015], [0.12, 0.09, 0.085], 68, canyonShadow, terracotta, 7),
    ...desertScrub(0.06, 0.26, 0.02, 1.0, 64),
    ...desertScrub(1.02, -0.24, 0.02, 0.9, 65),
  ];

  // Sculpt the wind-carved arch by lofting 13 irregular stratified cross-sections
  // Asymmetric: heavier terraced abutment on the -x side, sleeker wind-carved pier on +x
  const stations = 13;
  const ringSides = 10;
  const strataMats: readonly Material[] = [
    canyonShadow,
    terracotta,
    ochre,
    litTerracotta,
    burntOchre,
    warmSand,
    terracotta,
    ochre,
    litTerracotta,
    terracotta,
    burntOchre,
    canyonShadow,
  ];
  const archRings: Vec3[][] = [];
  for (let i = 0; i < stations; i++) {
    const t = i / (stations - 1); // 0 -> 1 along arch span
    const angle = Math.PI * (1 - t); // PI -> 0
    const cx = 0.5 + Math.cos(angle) * 0.69;
    const cy = Math.sin(t * Math.PI * 1.4 - 0.35) * 0.085; // graceful natural wind S-bend
    const cz = 0.04 + Math.sin(angle) * 0.92;
    // Asymmetric radius: massive on west abutment (t near 0), sculpted thinner span near apex
    const spanThin = 0.62 + 0.38 * Math.pow(Math.cos(angle), 2);
    const westWeight = 1.18 - t * 0.26;
    const rx = 0.21 * spanThin * westWeight * (0.94 + hash2(i, 64, 3) * 0.14);
    const ry = 0.23 * spanThin * westWeight * (0.92 + hash2(i, 64, 9) * 0.16);
    const rz = 0.19 * (0.85 + 0.35 * Math.sin(angle)) * (0.94 + hash2(i, 64, 15) * 0.14);

    // Local arch normal & tangent in x-z plane
    const tx = Math.sin(angle);
    const tz = Math.cos(angle);
    const ring: Vec3[] = [];
    for (let s = 0; s < ringSides; s++) {
      const a = (s / ringSides) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const strataJitter = 0.88 + hash2(i * 11 + s, 64, 21) * 0.22;
      // Flatten the arch crown slightly for authentic sedimentary table-rock look
      const flatTop = sa > 0.4 && Math.sin(angle) > 0.7 ? 0.82 : 1;
      const localN = ca * rx * strataJitter;
      const localY = sa * ry * strataJitter;
      const px = Math.max(-0.46, Math.min(1.46, cx + tz * localN));
      const py = Math.max(-0.43, Math.min(0.43, cy + localY));
      const pz = Math.max(0.02, Math.min(1.18, cz - tx * localN * (rz / rx) * flatTop));
      ring.push([px, py, pz]);
    }
    archRings.push(ring);
  }
  for (let i = 0; i < stations - 1; i++) {
    const a = archRings[i]!;
    const b = archRings[i + 1]!;
    const bandMat = strataMats[i % strataMats.length]!;
    const altMat = strataMats[(i + 2) % strataMats.length]!;
    for (let s = 0; s < ringSides; s++) {
      const n = (s + 1) % ringSides;
      // Emphasize horizontal sedimentary bands by varying material with ring side
      const mat = s === 2 || s === 7 ? warmSand : s % 3 === 0 ? altMat : bandMat;
      mesh.push(...quad([a[s]!, a[n]!, b[n]!, b[s]!], mat));
    }
  }
  // Sculpted sedimentary ledge shelves jutting out along the western & eastern piers
  mesh.push(
    ...organicMound([-0.24, -0.02, 0.28], [0.22, 0.28, 0.16], 70, burntOchre, warmSand, 8, 0.85),
    ...organicMound([-0.14, 0.06, 0.56], [0.21, 0.24, 0.15], 71, terracotta, ochre, 8, 0.82),
    ...organicMound([1.19, -0.05, 0.26], [0.19, 0.23, 0.14], 72, terracotta, warmSand, 8, 0.84),
    // Dramatic sculpted caprock bridge ridge along the arch crest (maxZ ~ 1.18)
    ...organicMound([0.36, 0.04, 0.96], [0.34, 0.22, 0.2], 73, ochre, litTerracotta, 9, 0.78),
    ...organicMound([0.66, -0.01, 0.94], [0.3, 0.19, 0.19], 74, terracotta, warmSand, 9, 0.75),
    // Hardy desert sage tuft clinging to the sunlit western ledge
    ...desertScrub(-0.24, 0.12, 0.43, 0.85, 75),
  );
  return mesh;
}

// ---------------------------------------------------------------------------
// 6. 10065 — Canyon Mesa Spire (height: 3, maxZ <= 1.22)
// ---------------------------------------------------------------------------
function canyonMesaSpire(): Mesh {
  // Stacked horizontal strata profile: broad talus base -> pinched wind-scoured neck -> overhanging caprock crown
  const tiers: readonly (readonly [
    z0: number,
    z1: number,
    rx: number,
    ry: number,
    dx: number,
    dy: number,
    sideMat: Material,
    topMat: Material,
  ])[] = [
    [0.0, 0.12, 0.42, 0.37, 0.0, 0.0, canyonShadow, terracotta],
    [0.1, 0.23, 0.34, 0.3, -0.02, 0.01, terracotta, ochre],
    [0.21, 0.33, 0.27, 0.24, -0.03, 0.01, burntOchre, warmSand],
    [0.31, 0.43, 0.23, 0.2, -0.04, 0.02, terracotta, litTerracotta],
    [0.41, 0.54, 0.19, 0.17, -0.04, 0.02, canyonShadow, terracotta],
    [0.52, 0.64, 0.16, 0.145, -0.03, 0.01, ochre, warmSand],
    [0.62, 0.74, 0.125, 0.115, -0.02, 0.0, burntOchre, terracotta], // pinched hoodoo neck
    [0.72, 0.84, 0.14, 0.13, -0.02, 0.0, terracotta, ochre],
    [0.82, 0.96, 0.27, 0.23, -0.01, 0.01, canyonShadow, litTerracotta], // flaring caprock underside
    [0.94, 1.09, 0.32, 0.27, -0.01, 0.01, terracotta, ochre], // wide overhanging caprock crown
    [1.06, 1.18, 0.25, 0.21, 0.0, 0.0, ochre, warmSand], // sunlit weathered mesa top
  ];
  const mesh: Mesh = [];
  for (let i = 0; i < tiers.length; i++) {
    const [z0, z1, rx, ry, dx, dy, sideMat, topMat] = tiers[i]!;
    mesh.push(
      ...organicMound([dx, dy, z0], [rx, ry, z1 - z0], 100 + i * 7, sideMat, topMat, 10, 0.86),
    );
  }
  // Companion junior hoodoo spirelet & fallen sandstone boulders for a dynamic silhouette
  mesh.push(
    ...organicMound([0.24, 0.18, 0.04], [0.14, 0.12, 0.16], 180, terracotta, ochre, 8, 0.76),
    ...organicMound([0.24, 0.19, 0.18], [0.1, 0.09, 0.15], 181, burntOchre, warmSand, 8, 0.72),
    ...organicMound(
      [0.24, 0.19, 0.31],
      [0.135, 0.115, 0.12],
      182,
      terracotta,
      litTerracotta,
      8,
      0.82,
    ),
    ...organicMound([-0.26, -0.22, 0.01], [0.13, 0.1, 0.09], 183, sandstone, warmSand, 7),
    ...desertScrub(0.18, -0.26, 0.03, 0.9, 184),
  );
  return mesh;
}

// ---------------------------------------------------------------------------
// 7. 10066 — Sun-Bleached Desert Bones (directional, height: 1, maxZ <= 0.40)
// ---------------------------------------------------------------------------
function desertBones(): Mesh {
  const mesh: Mesh = [
    // Swept golden desert sand drift cradling the half-buried skeleton
    ...organicMound([0, 0, 0], [0.44, 0.38, 0.065], 66, warmSand, sand, 11, 0.72),
    ...organicMound([-0.14, -0.06, 0.02], [0.27, 0.22, 0.065], 69, sand, warmSand, 9, 0.65),
    ...organicMound([0.25, 0.21, 0.01], [0.09, 0.075, 0.05], 70, terracotta, sandstone, 7),
    // Desert scrub tufts framing the drift
    ...desertScrub(-0.28, 0.18, 0.02, 1.0, 66),
    ...desertScrub(0.24, -0.23, 0.02, 0.85, 67),
  ];

  // --- Weathered ivory horned skull at front-right (x ~ 0.14, y ~ 0.06) ---
  // Cranium dome & cheekbone arches
  mesh.push(
    ...ellipsoid([0.1, 0.04, 0.145], [0.105, 0.095, 0.078], boneIvory, 10),
    // Tapered snout / muzzle pointing toward +x, +y
    ...tube(
      [
        [[0.13, 0.05, 0.135], 0.068, boneIvory],
        [[0.23, 0.1, 0.115], 0.052, boneIvory],
        [[0.32, 0.14, 0.095], 0.034, boneShade],
      ],
      8,
      boneIvory,
      { end: true },
    ),
    // Hollow dark eye sockets & nasal cleft
    ...ellipsoid([0.185, 0.118, 0.15], [0.032, 0.022, 0.028], shadeInterior, 7),
    ...ellipsoid([0.155, -0.025, 0.145], [0.032, 0.022, 0.028], shadeInterior, 7),
    ...ellipsoid([0.305, 0.135, 0.106], [0.026, 0.018, 0.018], shadeInterior, 6),
    // Sculpted brow ridge
    ...beam([0.09, -0.02, 0.195], [0.15, 0.11, 0.195], 0.032, boneIvory),
  );

  // Two dramatic sweeping curved horns rising boldly up to z ~ 0.39
  mesh.push(
    ...tube(
      [
        [[0.07, 0.1, 0.185], 0.042, hornTint],
        [[0.01, 0.22, 0.24], 0.036, hornTint],
        [[0.05, 0.33, 0.32], 0.025, boneShade],
        [[0.15, 0.36, 0.385], 0.01, boneIvory],
      ],
      8,
      hornTint,
      { end: true },
    ),
    ...tube(
      [
        [[0.04, -0.02, 0.18], 0.042, hornTint],
        [[-0.03, -0.15, 0.235], 0.036, hornTint],
        [[0.02, -0.27, 0.315], 0.025, boneShade],
        [[0.12, -0.3, 0.375], 0.01, boneIvory],
      ],
      8,
      hornTint,
      { end: true },
    ),
  );

  // --- Curved vertebral spine & 5 pairs of arching sun-bleached ribs ---
  const spinePts: Vec3[] = [
    [-0.04, -0.02, 0.105],
    [-0.12, -0.05, 0.115],
    [-0.21, -0.07, 0.11],
    [-0.3, -0.05, 0.095],
    [-0.37, 0.01, 0.075],
  ];
  mesh.push(...line(spinePts, 0.038, boneShade));
  for (let i = 0; i < spinePts.length; i++) {
    const p = spinePts[i]!;
    // Vertebra spinous knob
    mesh.push(...ellipsoid([p[0], p[1], p[2] + 0.022], [0.022, 0.018, 0.024], boneIvory, 6));
    const archH = 0.23 - i * 0.022;
    const span = 0.145 - i * 0.012;
    // Sweeping upper rib arching high out of the sand
    mesh.push(
      ...tube(
        [
          [p, 0.02, boneShade],
          [[p[0] - 0.01, p[1] + span * 0.55, p[2] + archH * 0.62], 0.018, boneIvory],
          [[p[0] + 0.015, p[1] + span * 0.92, p[2] + archH * 0.9], 0.015, boneIvory],
          [[p[0] + 0.045, p[1] + span * 0.72, p[2] + archH * 0.55], 0.01, boneShade],
        ],
        6,
        boneIvory,
        { end: true },
      ),
    );
    // Counterpart rib curving into the sand on the opposite side
    mesh.push(
      ...tube(
        [
          [p, 0.02, boneShade],
          [[p[0] - 0.015, p[1] - span * 0.6, p[2] + archH * 0.52], 0.017, boneIvory],
          [[p[0] + 0.01, p[1] - span * 0.95, p[2] + archH * 0.18], 0.013, boneShade],
        ],
        6,
        boneIvory,
        { end: true },
      ),
    );
  }
  // Loose weathered femur resting beside the ribcage
  mesh.push(
    ...beam([-0.04, 0.25, 0.068], [0.16, 0.31, 0.072], 0.026, boneIvory),
    ...ellipsoid([-0.045, 0.248, 0.072], [0.03, 0.026, 0.026], boneIvory, 6),
    ...ellipsoid([0.165, 0.312, 0.075], [0.028, 0.024, 0.024], boneIvory, 6),
  );
  return mesh;
}

// ---------------------------------------------------------------------------
// 8. 10067 — Desert Oasis Pool (height: 1, maxZ <= 0.40)
// ---------------------------------------------------------------------------
function desertOasisPool(): Mesh {
  const mesh: Mesh = [
    // Contoured sandy oasis bank
    ...organicMound([0, 0, 0], [0.43, 0.41, 0.055], 67, warmSand, sand, 14, 0.86),
    // Layered sparkling turquoise spring water (glass finish for crisp sheen)
    ...cylinder(0.01, 0.01, 0.04, 0.068, 0.34, 0.33, 14, springShallow),
    ...cylinder(-0.01, 0.0, 0.064, 0.076, 0.27, 0.265, 14, springTurquoise),
    ...cylinder(-0.02, -0.01, 0.072, 0.082, 0.165, 0.16, 12, springDeep),
    // Shimmering sunlit water ripples
    ...box([-0.14, 0.04, 0.08], [-0.01, 0.062, 0.087], springSparkle),
    ...box([0.03, -0.07, 0.08], [0.15, -0.048, 0.087], springSparkle),
    ...box([-0.06, -0.15, 0.076], [0.05, -0.132, 0.083], springSparkle),
    // Floating oasis lily pads with tiny pink & golden blooms
    ...cylinder(0.11, 0.08, 0.076, 0.086, 0.055, 0.055, 8, palmLit),
    ...blossom([0.11, 0.08, 0.088], 0.036, magentaBloom, dateGold),
    ...cylinder(-0.15, -0.07, 0.076, 0.085, 0.048, 0.048, 8, palmMid),
    ...blossom([-0.15, -0.07, 0.087], 0.032, creamBloom, dateGold),
  ];

  // Irregular ring of warm flat-topped sandstone slabs & stepping boulders rimming the pool
  const rimStones: readonly (readonly [
    number,
    number,
    number,
    number,
    number,
    Material,
    Material,
  ])[] = [
    [-0.28, -0.21, 0.15, 0.125, 0.15, terracotta, warmSand],
    [-0.08, -0.32, 0.17, 0.115, 0.13, sandstone, sand],
    [0.19, -0.27, 0.15, 0.125, 0.16, ochre, warmSand],
    [0.33, -0.07, 0.125, 0.145, 0.14, terracotta, litTerracotta],
    [0.27, 0.21, 0.14, 0.125, 0.12, sandstone, sand],
    [0.03, 0.32, 0.16, 0.105, 0.1, warmSand, paleStone],
    [-0.24, 0.25, 0.15, 0.125, 0.15, terracotta, ochre],
    [-0.33, 0.03, 0.125, 0.15, 0.17, burntOchre, warmSand],
  ];
  for (let i = 0; i < rimStones.length; i++) {
    const [sx, sy, rx, ry, h, sMat, tMat] = rimStones[i]!;
    mesh.push(...organicMound([sx, sy, 0.02], [rx, ry, h], 200 + i * 5, sMat, tMat, 8, 0.8));
  }

  // 3 graceful clusters of desert oasis reeds, fern leaves & tiny bank blossoms (maxZ ~ 0.37)
  const reedClusters: readonly (readonly [number, number, number])[] = [
    [-0.31, -0.14, 0.37],
    [0.28, -0.2, 0.35],
    [-0.22, 0.28, 0.33],
  ];
  for (let c = 0; c < reedClusters.length; c++) {
    const [rx, ry, maxH] = reedClusters[c]!;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + c * 0.9;
      const lean = 0.07 + hash2(i, c + 67, 4) * 0.06;
      const h = maxH * (0.72 + hash2(i, c + 67, 11) * 0.28);
      const mid: Vec3 = [rx + Math.cos(a) * lean * 0.45, ry + Math.sin(a) * lean * 0.45, h * 0.55];
      const tip: Vec3 = [rx + Math.cos(a) * lean, ry + Math.sin(a) * lean, h];
      mesh.push(
        ...line([[rx, ry, 0.07], mid, tip], 0.018, i % 2 === 0 ? palmMid : palmLit),
        ...foldedBlade(
          [rx, ry, 0.08],
          [rx + Math.cos(a) * lean * 1.4, ry + Math.sin(a) * lean * 1.4, h * 0.62],
          0.026,
          0.02,
          palmDark,
          palmLit,
        ),
      );
      if (i % 3 === 0) {
        mesh.push(
          ...cylinder(tip[0], tip[1], tip[2] - 0.06, tip[2] - 0.008, 0.019, 0.016, 6, barkWood),
        );
      }
    }
    mesh.push(
      ...blossom(
        [rx + 0.06, ry - 0.04, 0.18],
        0.036,
        c === 1 ? dateGold : magentaBloom,
        creamBloom,
      ),
    );
  }
  return mesh;
}

// ---------------------------------------------------------------------------
// 9. 10068 — Adobe Mud-Brick Shelter (footprint: [2, 1], directional, height: 3, maxZ <= 1.22)
// ---------------------------------------------------------------------------
function terracottaAmphora(x: number, y: number, z: number, scale: number): Mesh {
  return [
    ...turn(
      x,
      y,
      [
        [z, 0.05 * scale, terracotta],
        [z + 0.06 * scale, 0.088 * scale, potteryClay],
        [z + 0.13 * scale, 0.092 * scale, potteryBand],
        [z + 0.18 * scale, 0.074 * scale, potteryClay],
        [z + 0.22 * scale, 0.042 * scale, terracotta],
        [z + 0.26 * scale, 0.058 * scale, litTerracotta],
      ],
      10,
    ),
    // Twin curved amphora handles
    ...[-1, 1].flatMap((s) =>
      line(
        [
          [x + s * 0.045 * scale, y, z + 0.225 * scale],
          [x + s * 0.095 * scale, y, z + 0.195 * scale],
          [x + s * 0.082 * scale, y, z + 0.135 * scale],
        ],
        0.015 * scale,
        terracotta,
      ),
    ),
  ];
}

function adobeShelter(): Mesh {
  const mesh: Mesh = [
    // Packed terracotta desert plinth (footprint x: [-0.47, 1.47], y: [-0.45, 0.45])
    ...box([-0.46, -0.44, 0], [1.46, 0.44, 0.07], terracotta),
    ...box([-0.42, -0.4, 0.07], [1.42, 0.4, 0.105], warmSand),
    // Shaded cool interior floor & dark rear shadow recess so the pavilion reads deeply 3D
    ...box([-0.34, -0.34, 0.105], [1.34, 0.14, 0.125], canyonShadow),
    ...box([-0.31, -0.32, 0.12], [1.31, -0.14, 0.78], shadeInterior),
  ];

  // Battered (gently tapered) sun-baked adobe rear & side walls with cohesive warm stucco plaster
  const wallCourses = 5;
  for (let c = 0; c < wallCourses; c++) {
    const t = c / wallCourses;
    const z0 = 0.1 + t * 0.76;
    const z1 = 0.1 + ((c + 1) / wallCourses) * 0.76 + 0.01;
    const inset = t * 0.055;
    const wMat = c === 0 ? litTerracotta : c === wallCourses - 1 ? sand : adobeWall;
    // Solid rear wall (-y side)
    mesh.push(
      ...box([-0.41 + inset, -0.4 + inset, z0], [1.41 - inset, -0.26 + inset * 0.4, z1], wMat),
    );
    // Left (-x) and Right (+x) battered wing walls
    mesh.push(
      ...box(
        [-0.41 + inset, -0.4 + inset, z0],
        [-0.25 + inset * 0.4, 0.14 - inset * 0.5, z1],
        wMat,
      ),
      ...box([1.25 - inset * 0.4, -0.4 + inset, z0], [1.41 - inset, 0.14 - inset * 0.5, z1], wMat),
    );
    // Front stubby corner pilasters framing the wide open animal entry
    mesh.push(
      ...box([-0.41 + inset, 0.06, z0], [-0.14 + inset * 0.5, 0.19 - inset * 0.4, z1], wMat),
      ...box([1.14 - inset * 0.5, 0.06, z0], [1.41 - inset, 0.19 - inset * 0.4, z1], wMat),
    );
  }

  // Thick carved cedar lintel beam spanning the wide front opening + stepped adobe roof parapet
  mesh.push(
    ...beam([-0.24, 0.13, 0.78], [1.24, 0.13, 0.78], 0.088, cedar),
    // Flat adobe roof deck
    ...box([-0.37, -0.36, 0.82], [1.37, 0.16, 0.91], adobeWall),
    // Stepped southwestern parapet coping along back, sides, and central raised crest (z up to 1.07)
    ...box([-0.37, -0.37, 0.91], [1.37, -0.27, 1.0], adobeSun),
    ...box([0.05, -0.37, 0.98], [0.95, -0.27, 1.08], litTerracotta),
    ...box([-0.37, -0.36, 0.91], [-0.27, 0.16, 0.99], adobeSun),
    ...box([1.27, -0.36, 0.91], [1.37, 0.16, 0.99], adobeSun),
    ...box([-0.37, 0.08, 0.91], [1.37, 0.16, 0.97], adobeWall),
    ...box([0.12, 0.08, 0.96], [0.88, 0.16, 1.03], litTerracotta),
  );

  // Projecting cedar viga beams (iconic Pueblo log rafters sticking cleanly out front and back)
  for (let i = 0; i < 6; i++) {
    const vx = -0.22 + i * 0.288;
    mesh.push(...beam([vx, -0.45, 0.84], [vx, 0.27, 0.84], 0.052, barkWood));
  }

  // Woven shade awning extending over the front terrace (+y side) supported by carved cedar posts
  for (const px of [-0.34, 0.5, 1.34]) {
    mesh.push(
      ...box([px - 0.055, 0.34, 0.08], [px + 0.055, 0.44, 0.16], terracotta),
      ...beam([px, 0.39, 0.14], [px, 0.39, 0.62], 0.062, cedar),
    );
  }
  mesh.push(...beam([-0.38, 0.39, 0.62], [1.38, 0.39, 0.62], 0.048, barkWood));
  const awningStrips = 10;
  for (let i = 0; i < awningStrips; i++) {
    const x0 = -0.38 + (i * 1.76) / awningStrips;
    const x1 = -0.38 + ((i + 1) * 1.76) / awningStrips;
    const cloth = i % 3 === 0 ? terracotta : i % 3 === 1 ? wovenCream : ochre;
    mesh.push(
      ...quad(
        [
          [x0, 0.14, 0.77],
          [x1, 0.14, 0.77],
          [x1, 0.42, 0.61],
          [x0, 0.42, 0.61],
        ],
        cloth,
      ),
      // Hanging scalloped front valance flap
      ...quad(
        [
          [x0, 0.42, 0.61],
          [x1, 0.42, 0.61],
          [x1, 0.425, 0.535 - (i % 2) * 0.025],
          [x0, 0.425, 0.535 - (i % 2) * 0.025],
        ],
        i % 2 === 0 ? terracotta : goldCloth,
      ),
    );
  }

  // Pueblo wooden roof ladder leaning against the right front pilaster (reaches z ~ 1.17)
  mesh.push(
    ...beam([1.06, 0.3, 0.1], [1.06, 0.13, 1.17], 0.032, barkLight),
    ...beam([1.22, 0.3, 0.1], [1.22, 0.13, 1.17], 0.032, barkLight),
  );
  for (let r = 0; r < 6; r++) {
    const t = 0.14 + r * 0.15;
    const ly = 0.3 - t * 0.17;
    const lz = 0.1 + t * 1.07;
    mesh.push(...beam([1.05, ly, lz], [1.23, ly, lz], 0.024, barkWood));
  }

  // Terracotta amphora jars & woven desert pottery beside the entrance
  mesh.push(
    ...terracottaAmphora(-0.18, 0.29, 0.105, 1.05),
    ...terracottaAmphora(-0.02, 0.32, 0.105, 0.78),
    ...terracottaAmphora(0.89, 0.28, 0.105, 0.88),
  );
  return mesh;
}

// ---------------------------------------------------------------------------
// 10. 10069 — Sandstone Pyramid Cairn (height: 2, maxZ <= 0.81)
// ---------------------------------------------------------------------------
function sandstonePyramid(): Mesh {
  const mesh: Mesh = [
    // Windblown desert sand apron banking gently against the pyramid base (strictly inside [-0.47, 0.47])
    ...organicMound([0.0, -0.02, 0], [0.43, 0.42, 0.058], 69, warmSand, sand, 12, 0.82),
    ...organicMound([-0.28, 0.24, 0.01], [0.13, 0.11, 0.07], 70, sand, warmSand, 8),
    ...organicMound([0.31, -0.25, 0.01], [0.095, 0.08, 0.055], 71, terracotta, sandstone, 7),
  ];

  // 6 sculpted stepped golden-sandstone monument tiers with carved relief bands (z: 0.04 -> 0.67)
  const tiers: readonly (readonly [
    z0: number,
    z1: number,
    r0: number,
    r1: number,
    main: Material,
    trim: Material,
  ])[] = [
    [0.04, 0.155, 0.39, 0.365, sandstone, canyonShadow],
    [0.155, 0.265, 0.335, 0.312, warmSand, terracotta],
    [0.265, 0.37, 0.28, 0.258, sand, ochre],
    [0.37, 0.47, 0.228, 0.208, warmSand, terracotta],
    [0.47, 0.57, 0.178, 0.158, adobeSun, ochre],
    [0.57, 0.665, 0.132, 0.114, sand, terracotta],
  ];
  for (let i = 0; i < tiers.length; i++) {
    const [z0, z1, r0, r1, mainMat, trimMat] = tiers[i]!;
    // Recessed shadow / terracotta relief band at the base of each tier
    mesh.push(
      ...square(0, 0, z0, z0 + 0.024, r0, r0 - 0.006, trimMat),
      ...square(0, 0, z0 + 0.024, z1, r0 - 0.004, r1, mainMat),
    );
    // Carved geometric dentil relief notches around the tier faces
    if (i < 5) {
      const notchZ0 = z0 + 0.036;
      const notchZ1 = z1 - 0.022;
      const edge = (r0 + r1) * 0.5 + 0.006;
      const count = 5 - i;
      for (let n = 0; n < count; n++) {
        const offset = count === 1 ? 0 : ((n / (count - 1)) * 2 - 1) * (r1 * 0.62);
        mesh.push(
          ...box(
            [edge - 0.012, offset - 0.02, notchZ0],
            [edge + 0.008, offset + 0.02, notchZ1],
            trimMat,
          ),
          ...box(
            [offset - 0.02, edge - 0.012, notchZ0],
            [offset + 0.02, edge + 0.008, notchZ1],
            trimMat,
          ),
        );
      }
    }
  }

  // Ceremonial stepped sandstone stair ascending the +x face
  for (let s = 0; s < 6; s++) {
    const sz = 0.04 + s * 0.088;
    const sx = 0.41 - s * 0.044;
    mesh.push(
      ...box([sx - 0.04, -0.085, sz], [sx + 0.04, 0.085, sz + 0.068], adobeSun),
      ...box([sx - 0.035, -0.11, sz], [sx + 0.035, -0.082, sz + 0.095], terracotta),
      ...box([sx - 0.035, 0.082, sz], [sx + 0.035, 0.11, sz + 0.095], terracotta),
    );
  }

  // Four low carved corner obelisk markers around the monument plinth
  for (const cx of [-0.36, 0.36]) {
    for (const cy of [-0.36, 0.36]) {
      mesh.push(
        ...square(cx, cy, 0.04, 0.13, 0.045, 0.035, sandstone),
        ...square(cx, cy, 0.13, 0.18, 0.035, 0.0, ochre),
      );
    }
  }

  // Gleaming sunlit golden capstone & collar (maxZ ~ 0.79)
  mesh.push(
    ...square(0, 0, 0.665, 0.692, 0.116, 0.105, terracotta),
    ...square(0, 0, 0.692, 0.79, 0.104, 0.0, goldAccent),
  );
  return mesh;
}

// ---------------------------------------------------------------------------
// 11. 10070 — Caravan Market Tent (directional, height: 2, maxZ <= 0.81)
// ---------------------------------------------------------------------------
function caravanTent(): Mesh {
  const mesh: Mesh = [
    // Warm sand floor pad
    ...organicMound([0, 0.03, 0], [0.46, 0.45, 0.03], 70, warmSand, sand, 12, 0.9),
    // Woven desert carpet floor extending slightly out the front (+y) entrance
    ...box([-0.33, -0.26, 0.025], [0.33, 0.42, 0.044], crimsonCloth),
    ...box([-0.26, -0.19, 0.042], [0.26, 0.35, 0.05], goldCloth),
    ...box([-0.19, -0.12, 0.048], [0.19, 0.28, 0.055], rugIndigo),
    ...box([-0.09, -0.02, 0.053], [0.09, 0.18, 0.06], wovenCream),
    // Carpet fringe tassels along the front edge
    ...[-0.27, -0.18, -0.09, 0, 0.09, 0.18, 0.27].flatMap((fx) =>
      box([fx - 0.02, 0.415, 0.028], [fx + 0.02, 0.455, 0.04], wovenCream),
    ),
    // Cozy desert cushions tucked inside the shaded tent interior
    ...ellipsoid([-0.17, -0.06, 0.085], [0.09, 0.075, 0.042], brightCrimson, 8),
    ...ellipsoid([0.16, -0.04, 0.085], [0.085, 0.07, 0.042], goldCloth, 8),
    // Shaded tent interior backdrop
    ...box([-0.32, -0.31, 0.04], [0.32, -0.26, 0.41], shadeInterior),
  ];

  // Four corner wooden tent poles + tension guy-ropes staked into the sand
  const eaveZ = 0.43;
  const eaveR = 0.36;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const px = sx * eaveR;
      const py = sy * eaveR;
      mesh.push(
        ...beam([px, py, 0.02], [px, py, eaveZ + 0.03], 0.036, cedar),
        ...ellipsoid([px, py, eaveZ + 0.045], [0.028, 0.028, 0.028], brass, 6),
        // Angled guy-rope & wooden tent stake
        ...beam([px, py, eaveZ], [sx * 0.46, sy * 0.45, 0.03], 0.013, wovenCream),
        ...beam([sx * 0.46, sy * 0.45, 0.0], [sx * 0.45, sy * 0.44, 0.075], 0.02, barkWood),
      );
    }
  }

  // Sculpted draped side & back curtains (leaving front +y open with parted tie-back flaps!)
  const drapeStrips = 5;
  for (let i = 0; i < drapeStrips; i++) {
    const t0 = -eaveR + (i * (eaveR * 2)) / drapeStrips;
    const t1 = -eaveR + ((i + 1) * (eaveR * 2)) / drapeStrips;
    const mat = i % 2 === 0 ? crimsonCloth : wovenCream;
    // Back curtain (-y)
    mesh.push(
      ...quad(
        [
          [t0, -eaveR, 0.04],
          [t1, -eaveR, 0.04],
          [t1, -eaveR, eaveZ],
          [t0, -eaveR, eaveZ],
        ],
        mat,
      ),
    );
    // Left (-x) and Right (+x) side walls
    mesh.push(
      ...quad(
        [
          [-eaveR, t0, 0.04],
          [-eaveR, t1, 0.04],
          [-eaveR, t1, eaveZ],
          [-eaveR, t0, eaveZ],
        ],
        mat,
      ),
      ...quad(
        [
          [eaveR, t0, 0.04],
          [eaveR, t1, 0.04],
          [eaveR, t1, eaveZ],
          [eaveR, t0, eaveZ],
        ],
        mat,
      ),
    );
  }

  // Parted front (+y) draped entry flaps swept gracefully to the left & right corner poles with gold tie-backs
  for (const side of [-1, 1]) {
    mesh.push(
      ...polygon(
        [
          [0, eaveR, eaveZ],
          [side * eaveR, eaveR, eaveZ],
          [side * eaveR, eaveR, 0.04],
          [side * 0.26, eaveR + 0.015, 0.04],
          [side * 0.31, eaveR + 0.02, 0.23],
          [side * 0.16, eaveR + 0.01, 0.36],
        ],
        brightCrimson,
      ),
      // Gold silk tie-back sash cinching each parted flap
      ...beam(
        [side * 0.29, eaveR + 0.028, 0.23],
        [side * eaveR, eaveR + 0.01, 0.24],
        0.026,
        goldCloth,
      ),
    );
  }

  // Gently sagging catenary 4-sided pavilion canopy in vibrant crimson, gold & cream stripes
  const peak: Vec3 = [0, 0, 0.72];
  const gores = 6;
  const canopyPoint = (cornerA: Vec3, cornerB: Vec3, u: number, v: number): Vec3 => {
    const ex = cornerA[0] + (cornerB[0] - cornerA[0]) * u;
    const ey = cornerA[1] + (cornerB[1] - cornerA[1]) * u;
    const sag = -0.042 * Math.sin(v * Math.PI); // authentic draped cloth catenary sag
    return [
      peak[0] + (ex - peak[0]) * v,
      peak[1] + (ey - peak[1]) * v,
      peak[2] + (eaveZ - peak[2]) * v + sag,
    ];
  };
  const corners: readonly Vec3[] = [
    [-eaveR - 0.03, -eaveR - 0.03, eaveZ],
    [eaveR + 0.03, -eaveR - 0.03, eaveZ],
    [eaveR + 0.03, eaveR + 0.03, eaveZ],
    [-eaveR - 0.03, eaveR + 0.03, eaveZ],
  ];
  for (let face = 0; face < 4; face++) {
    const cA = corners[face]!;
    const cB = corners[(face + 1) % 4]!;
    for (let g = 0; g < gores; g++) {
      const u0 = g / gores;
      const u1 = (g + 1) / gores;
      const stripeMat = g % 3 === 0 ? brightCrimson : g % 3 === 1 ? goldCloth : wovenCream;
      // 3 vertical bands per gore so the catenary curve reads smoothly at 2x Retina
      for (let b = 0; b < 3; b++) {
        const v0 = b / 3;
        const v1 = (b + 1) / 3;
        mesh.push(
          ...quad(
            [
              canopyPoint(cA, cB, u0, v0),
              canopyPoint(cA, cB, u1, v0),
              canopyPoint(cA, cB, u1, v1),
              canopyPoint(cA, cB, u0, v1),
            ],
            stripeMat,
          ),
        );
      }
      // Scalloped tasseled valance flaps around all four eaves
      const p0 = canopyPoint(cA, cB, u0, 1);
      const p1 = canopyPoint(cA, cB, u1, 1);
      const midX = (p0[0] + p1[0]) * 0.5;
      const midY = (p0[1] + p1[1]) * 0.5;
      mesh.push(
        ...polygon([p0, p1, [midX, midY, eaveZ - 0.068]], g % 2 === 0 ? goldCloth : crimsonCloth),
      );
    }
  }

  // Ornate brass tent finial crowning the peak (maxZ ~ 0.79)
  mesh.push(
    ...turn(
      0,
      0,
      [
        [0.7, 0.048, crimsonCloth],
        [0.725, 0.04, brass],
        [0.752, 0.032, goldAccent],
        [0.772, 0.018, brass],
        [0.79, 0.004, goldAccent],
      ],
      10,
    ),
  );

  // Warm glowing hanging brass lantern suspended at the front (+y) entrance
  const lx = 0;
  const ly = eaveR + 0.01;
  mesh.push(
    ...beam([lx, ly, eaveZ + 0.01], [lx, ly, 0.365], 0.014, brass),
    ...turn(
      lx,
      ly,
      [
        [0.245, 0.012, brass],
        [0.268, 0.04, goldAccent],
        [0.285, 0.046, lanternWarm],
        [0.34, 0.044, lanternCore],
        [0.358, 0.048, goldAccent],
        [0.38, 0.018, brass],
      ],
      8,
    ),
    // Brass ribs framing the glowing glass lantern core
    ...Array.from({ length: 4 }, (_, i) => {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const rx = lx + Math.cos(a) * 0.046;
      const ry = ly + Math.sin(a) * 0.046;
      return beam([rx, ry, 0.275], [rx, ry, 0.358], 0.01, brass);
    }).flat(),
  );

  return mesh;
}

export const DESERT_BIOME_MODELS: Readonly<Record<string, () => Mesh>> = {
  'giant-saguaro-cactus': giantSaguaroCactus,
  'prickly-pear-cluster': pricklyPearCluster,
  'oasis-date-palm': oasisDatePalm,
  'joshua-tree': joshuaTree,
  'red-rock-arch': redRockArch,
  'canyon-mesa-spire': canyonMesaSpire,
  'desert-bones': desertBones,
  'desert-oasis-pool': desertOasisPool,
  'adobe-shelter': adobeShelter,
  'sandstone-pyramid': sandstonePyramid,
  'caravan-tent': caravanTent,
};
