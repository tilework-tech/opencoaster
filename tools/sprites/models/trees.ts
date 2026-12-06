import { beam, cylinder, material, polygon, quad } from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import { hash2 } from '../noise';
import { ramp, worldRamp } from '../palette';
import { botanicalFoliageMaterial } from './botanical-trees';
import { ellipsoid, glow, paint } from './scenery-themes/landmark-mesh';
import { flower } from './scenery-themes/park-mesh';

function palmBarkMaterial(): Material {
  const colors = ramp('wood');
  return material(colors, {
    finish: 'wood',
    rgbShader: ([x, y, z]) => {
      // Horizontal leaf-scar rings along the trunk with warm fibrous tropical bark grain.
      const ringPhase = z * 7.8;
      const ring = Math.floor(ringPhase);
      const frac = ringPhase - ring;
      const grain = hash2(Math.floor((x + y) * 28), Math.floor(z * 26), 19) - 0.5;
      const ringVar = (hash2(ring, 3, 7) - 0.5) * 18;
      const scar = frac < 0.2 ? -28 : frac > 0.8 ? 14 : 0;
      const r = Math.max(0, Math.min(255, Math.round(134 + scar + ringVar + grain * 22)));
      const g = Math.max(
        0,
        Math.min(255, Math.round(98 + scar * 0.85 + ringVar * 0.8 + grain * 18)),
      );
      const b = Math.max(
        0,
        Math.min(255, Math.round(68 + scar * 0.7 + ringVar * 0.65 + grain * 14)),
      );
      return [r, g, b];
    },
  });
}

function cactusSkinMaterial(): Material {
  const colors = ramp('green');
  const shades = worldRamp(colors);
  return material(colors, {
    shader: ([x, y, z], level) => {
      // Vertical pleat ribs and subtle desert-wax stippling.
      const angle = Math.atan2(y, x);
      const pleat = Math.cos(angle * 10);
      const stipple = hash2(Math.floor(x * 36), Math.floor(z * 32), 41);
      const ribShade = pleat > 0.35 ? 1.6 : pleat < -0.35 ? -2.1 : 0;
      const idx = Math.round(level * 2 - 1 + ribShade + (stipple - 0.5) * 1.4);
      return shades[Math.max(0, Math.min(shades.length - 1, idx))]!;
    },
  });
}

const PALM_BARK = palmBarkMaterial();
const PALM_ROOT = material(ramp('wood'), { finish: 'wood', levelBias: -1 });
const PALM_COLLAR = material(ramp('timber'), { finish: 'wood', levelBias: -1 });
const SAND_MOUND = material(ramp('paving'), { finish: 'masonry', levelBias: -1 });
const STONE_ACCENT = material(ramp('stone'), { finish: 'masonry', levelBias: -1 });

const FROND_DEEP = botanicalFoliageMaterial('green', [20, 48, 22], [38, 76, 30], [60, 102, 40], {
  seed: 701,
  zMin: 1.6,
  zMax: 2.9,
  freq: 9.0,
  levelBias: -0.25,
});
const FROND_MID = botanicalFoliageMaterial('green', [30, 62, 26], [54, 96, 36], [84, 126, 48], {
  seed: 702,
  zMin: 1.7,
  zMax: 3.0,
  freq: 9.0,
});
const FROND_BRIGHT = botanicalFoliageMaterial(
  'grass',
  [44, 80, 32],
  [74, 118, 44],
  [112, 148, 58],
  { seed: 703, zMin: 1.9, zMax: 3.1, freq: 9.0 },
);
const FROND_SUNLIT = botanicalFoliageMaterial(
  'grass',
  [58, 96, 36],
  [92, 134, 52],
  [132, 166, 68],
  { seed: 704, zMin: 2.1, zMax: 3.2, freq: 9.0, levelBias: 0.15 },
);
const FROND_RACHIS = paint('timber', -1);

const COCONUT_RIPE = material(ramp('wood'), { finish: 'wood', levelBias: -1 });
const COCONUT_YOUNG = paint('green', -1);

const CACTUS_SKIN = cactusSkinMaterial();
const CACTUS_DEEP = paint('green', -2);
const CACTUS_RIB_HIGHLIGHT = paint('grass', 1);
const CACTUS_SPINE = paint('animal-ivory', 1);
const BLOOM_PETAL = paint('pink', 1);
const BLOOM_CREAM = paint('animal-ivory', 1);
const BLOOM_CORE = glow('yellow');

interface Station {
  at: Vec3;
  radius: number;
}

/** Tapered tube through a sequence of stations, each ring lying in a horizontal plane. */
function tube(stations: readonly Station[], segments: number, mat: Material): Mesh {
  const ring = (station: Station): Vec3[] =>
    Array.from({ length: segments }, (_, i) => {
      const a = (i / segments) * Math.PI * 2;
      return [
        station.at[0] + Math.cos(a) * station.radius,
        station.at[1] + Math.sin(a) * station.radius,
        station.at[2],
      ];
    });
  const out: Mesh = [];
  for (let k = 0; k + 1 < stations.length; k++) {
    const low = ring(stations[k]!);
    const high = ring(stations[k + 1]!);
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments;
      out.push(...quad([low[i]!, low[j]!, high[j]!, high[i]!], mat));
    }
  }
  return out;
}

/**
 * Rich sculpted palm frond: a 3D curved central rachis with V-folded leaflet pinnae along both
 * sides so the crown catches directional light and has an organic feathery silhouette.
 */
function palmFrond(
  origin: Vec3,
  heading: number,
  length: number,
  archRise: number,
  droop: number,
  maxWidth: number,
  upperMat: Material,
  lowerMat: Material,
): Mesh {
  const steps = 8;
  const alongX = Math.cos(heading);
  const alongY = Math.sin(heading);
  const acrossX = -alongY;
  const acrossY = alongX;

  const spine = (s: number): Vec3 => [
    origin[0] + alongX * length * s,
    origin[1] + alongY * length * s,
    origin[2] + archRise * Math.sin(Math.PI * s * 0.85) - droop * s * s,
  ];
  const halfWidth = (s: number): number => {
    const envelope = Math.sin(Math.PI * Math.min(1, s * 1.02)) ** 0.58;
    // Slight pinnate serration along the frond margin.
    const notch = 0.86 + 0.14 * Math.sin(s * Math.PI * 10);
    return maxWidth * envelope * notch;
  };

  const out: Mesh = [];
  for (let k = 0; k < steps; k++) {
    const s0 = k / steps;
    const s1 = (k + 1) / steps;
    const p0 = spine(s0);
    const p1 = spine(s1);
    const w0 = halfWidth(s0);
    const w1 = halfWidth(s1);
    // V-fold drop gives each side of the frond a distinct surface normal for shading depth.
    const fold0 = w0 * 0.42;
    const fold1 = w1 * 0.42;
    const ridge0: Vec3 = [p0[0], p0[1], p0[2] + 0.018 * (1 - s0 * 0.6)];
    const ridge1: Vec3 = [p1[0], p1[1], p1[2] + 0.018 * (1 - s1 * 0.6)];
    const left0: Vec3 = [p0[0] + acrossX * w0, p0[1] + acrossY * w0, p0[2] - fold0];
    const left1: Vec3 = [p1[0] + acrossX * w1, p1[1] + acrossY * w1, p1[2] - fold1];
    const right0: Vec3 = [p0[0] - acrossX * w0, p0[1] - acrossY * w0, p0[2] - fold0];
    const right1: Vec3 = [p1[0] - acrossX * w1, p1[1] - acrossY * w1, p1[2] - fold1];

    out.push(
      ...quad([ridge0, ridge1, left1, left0], upperMat),
      ...quad([ridge0, right0, right1, ridge1], lowerMat),
    );
    if (k < 4) {
      out.push(...beam(p0, p1, 0.022 * (1 - s0 * 0.5), FROND_RACHIS));
    }
  }
  // Pointed leaflet tip
  const pen = spine((steps - 0.35) / steps);
  const tip = spine(1.06);
  const tipW = maxWidth * 0.22;
  out.push(
    ...polygon(
      [
        [pen[0] + acrossX * tipW, pen[1] + acrossY * tipW, pen[2] - 0.02],
        tip,
        [pen[0] - acrossX * tipW, pen[1] - acrossY * tipW, pen[2] - 0.02],
      ],
      upperMat,
    ),
  );
  return out;
}

/** Palm in physical tile units: root-flared ringed trunk, fibrous crownshaft, coconuts, and lush multi-tier fronds. */
export function palmTreeMesh(): Mesh {
  const height = 2.62;
  const bendX = 0.24;
  const bendY = -0.08;
  const out: Mesh = [];

  // Root-flared base & radiating anchor root spurs gripping a sandy mound.
  out.push(
    ...cylinder(0, 0, 0, 0.055, 0.24, 0.17, 10, SAND_MOUND, { capBottom: true }),
    ...cylinder(0, 0, 0.04, 0.19, 0.16, 0.105, 10, PALM_ROOT),
  );
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.25;
    out.push(
      ...beam(
        [Math.cos(a) * 0.07, Math.sin(a) * 0.07, 0.17],
        [Math.cos(a) * 0.21, Math.sin(a) * 0.21, 0.02],
        0.045,
        PALM_ROOT,
      ),
    );
  }

  // Gracefully curved trunk with subtle ringed leaf-scar undulations.
  const stationCount = 15;
  const stations: Station[] = Array.from({ length: stationCount }, (_, k) => {
    const t = k / (stationCount - 1);
    const curve = t * t * (1.15 - 0.15 * t);
    const ringStep = k > 1 && k < stationCount - 1 ? (k % 2 === 0 ? 0.008 : -0.004) : 0;
    const baseFlare = t < 0.16 ? (0.16 - t) * 0.26 : 0;
    return {
      at: [bendX * curve, bendY * curve, height * t],
      radius: 0.095 - 0.036 * t + baseFlare + ringStep,
    };
  });
  out.push(...tube(stations, 10, PALM_BARK));

  const crown: Vec3 = [bendX, bendY, height - 0.04];

  // Fibrous crownshaft & dry leaf-stub skirt beneath the canopy.
  out.push(
    ...cylinder(
      crown[0],
      crown[1],
      crown[2] - 0.22,
      crown[2] + 0.04,
      0.072,
      0.108,
      10,
      PALM_COLLAR,
    ),
  );
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.4;
    out.push(
      ...beam(
        [crown[0] + Math.cos(a) * 0.07, crown[1] + Math.sin(a) * 0.07, crown[2] - 0.05],
        [crown[0] + Math.cos(a) * 0.15, crown[1] + Math.sin(a) * 0.15, crown[2] - 0.24],
        0.036,
        PALM_COLLAR,
      ),
    );
  }

  // Cluster of rounded ovoid coconuts nestled under the fronds.
  const coconuts: readonly [number, number, number, Material][] = [
    [-0.085, -0.055, -0.15, COCONUT_RIPE],
    [0.085, -0.04, -0.17, COCONUT_RIPE],
    [0.015, 0.088, -0.14, COCONUT_YOUNG],
    [-0.065, 0.072, -0.19, COCONUT_RIPE],
    [0.068, 0.062, -0.12, COCONUT_YOUNG],
  ];
  for (const [dx, dy, dz, mat] of coconuts) {
    out.push(
      ...ellipsoid([crown[0] + dx, crown[1] + dy, crown[2] + dz], [0.052, 0.052, 0.064], mat, 8),
    );
  }

  // Tier 1: Lower mature sweeping fronds (dark shaded underside depth).
  for (let k = 0; k < 6; k++) {
    const h = (k / 6) * Math.PI * 2 + 0.15;
    out.push(
      ...palmFrond(
        [crown[0], crown[1], crown[2] - 0.06],
        h,
        1.14 + (k % 2) * 0.08,
        0.12,
        0.72 + (k % 3) * 0.08,
        0.165,
        FROND_MID,
        FROND_DEEP,
      ),
    );
  }

  // Tier 2: Mid full-canopy arching fronds (vibrant sunlit foliage).
  for (let k = 0; k < 6; k++) {
    const h = ((k + 0.5) / 6) * Math.PI * 2 + 0.22;
    out.push(
      ...palmFrond(
        [crown[0], crown[1], crown[2] + 0.02],
        h,
        1.02 + (k % 2) * 0.09,
        0.27,
        0.48 + (k % 2) * 0.08,
        0.155,
        FROND_BRIGHT,
        FROND_MID,
      ),
    );
  }

  // Tier 3: Upper young ascending fronds + sunlit central spear shoot.
  for (let k = 0; k < 4; k++) {
    const h = (k / 4) * Math.PI * 2 + 0.65;
    out.push(
      ...palmFrond(
        [crown[0], crown[1], crown[2] + 0.07],
        h,
        0.64 + (k % 2) * 0.08,
        0.34,
        0.18,
        0.12,
        FROND_SUNLIT,
        FROND_BRIGHT,
      ),
    );
  }
  out.push(
    ...beam(
      [crown[0], crown[1], crown[2] + 0.04],
      [crown[0] + 0.04, crown[1] - 0.02, crown[2] + 0.36],
      0.032,
      FROND_SUNLIT,
    ),
  );

  return out;
}

/** Fluted star-section column with rounded dome cap for authentic saguaro ribs. */
function flutedColumn(
  cx: number,
  cy: number,
  z0: number,
  z1: number,
  baseRadius: number,
  midRadius: number,
  topRadius: number,
  ribs: number,
): Mesh {
  const pts = ribs * 2;
  const levels = 7;
  const ringAt = (z: number, rScale: number, pleatDepth: number): Vec3[] =>
    Array.from({ length: pts }, (_, i) => {
      const a = (i / pts) * Math.PI * 2;
      const r = rScale * (i % 2 === 0 ? 1 + pleatDepth : 1 - pleatDepth);
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r, z];
    });

  const rings: Vec3[][] = [];
  for (let k = 0; k <= levels; k++) {
    const t = k / levels;
    const z = z0 + (z1 - z0) * t;
    // Slight saguaro swell in the middle and subtle taper toward top.
    const r =
      t < 0.25
        ? baseRadius + (midRadius - baseRadius) * (t / 0.25)
        : midRadius + (topRadius - midRadius) * ((t - 0.25) / 0.75);
    rings.push(ringAt(z, r, 0.14));
  }
  // Rounded dome crown
  const dome1 = ringAt(z1 + topRadius * 0.45, topRadius * 0.72, 0.09);
  const dome2 = ringAt(z1 + topRadius * 0.78, topRadius * 0.34, 0.04);
  const apex: Vec3 = [cx, cy, z1 + topRadius * 0.92];
  rings.push(dome1, dome2);

  const out: Mesh = [];
  for (let k = 0; k + 1 < rings.length; k++) {
    const low = rings[k]!;
    const high = rings[k + 1]!;
    for (let i = 0; i < pts; i++) {
      const j = (i + 1) % pts;
      const mat = i % 2 === 0 ? CACTUS_SKIN : CACTUS_DEEP;
      out.push(...quad([low[i]!, low[j]!, high[j]!, high[i]!], mat));
    }
  }
  for (let i = 0; i < pts; i++) {
    const j = (i + 1) % pts;
    out.push(...polygon([dome2[i]!, dome2[j]!, apex], CACTUS_RIB_HIGHLIGHT));
  }
  return out;
}

/** Curved saguaro arm sweeping smoothly out from the trunk and rising into a fluted upright limb. */
function cactusArm(
  heading: number,
  attachZ: number,
  reach: number,
  rise: number,
  radius: number,
): Mesh {
  const dx = Math.cos(heading);
  const dy = Math.sin(heading);
  const out: Mesh = [];

  // Smooth 5-step curved elbow sweeping out and upward.
  const elbowSteps = 5;
  const elbowPts: Vec3[] = Array.from({ length: elbowSteps + 1 }, (_, i) => {
    const t = i / elbowSteps;
    const ang = (t * Math.PI) / 2;
    return [
      dx * (0.09 + (reach - 0.09) * Math.sin(ang)),
      dy * (0.09 + (reach - 0.09) * Math.sin(ang)),
      attachZ + (1 - Math.cos(ang)) * (reach * 0.78),
    ];
  });
  for (let i = 0; i < elbowSteps; i++) {
    const p0 = elbowPts[i]!;
    const p1 = elbowPts[i + 1]!;
    const w = radius * (1.72 + 0.14 * Math.sin((i / elbowSteps) * Math.PI));
    out.push(...beam(p0, p1, w, CACTUS_SKIN));
  }

  // Upright fluted arm segment rising from the elbow end.
  const base = elbowPts[elbowSteps]!;
  out.push(
    ...flutedColumn(
      base[0],
      base[1],
      base[2] - 0.04,
      base[2] + rise,
      radius * 0.94,
      radius * 1.05,
      radius * 0.92,
      6,
    ),
  );
  return out;
}

/** Saguaro-style cactus in physical tile units: rocky desert base, deeply fluted trunk, three curved arms, and desert blooms. */
export function cactusTreeMesh(): Mesh {
  const height = 2.22;
  const out: Mesh = [];

  // Rocky desert earth base with clustered red-sandstone pebbles.
  out.push(
    ...cylinder(0, 0, 0, 0.055, 0.28, 0.21, 10, SAND_MOUND, { capBottom: true }),
    ...ellipsoid([-0.19, 0.11, 0.05], [0.1, 0.075, 0.06], STONE_ACCENT, 7),
    ...ellipsoid([0.18, -0.14, 0.045], [0.085, 0.07, 0.05], STONE_ACCENT, 7),
    ...ellipsoid([0.07, 0.2, 0.035], [0.07, 0.06, 0.04], SAND_MOUND, 7),
  );

  // Main deeply fluted columnar saguaro trunk.
  out.push(...flutedColumn(0, 0, 0.03, height, 0.175, 0.19, 0.15, 8));

  // Subtle vertical cream spine-areole beads along the outer ribs.
  for (let i = 0; i < 8; i += 2) {
    const a = (i / 8) * Math.PI * 2;
    for (let k = 0; k < 5; k++) {
      const z = 0.42 + k * 0.38;
      out.push(
        ...ellipsoid(
          [Math.cos(a) * 0.195, Math.sin(a) * 0.195, z],
          [0.018, 0.018, 0.022],
          CACTUS_SPINE,
          5,
        ),
      );
    }
  }

  // Three asymmetric curved arms at varied heights & headings for 4 iconic silhouettes.
  out.push(
    ...cactusArm(0.15, 0.72, 0.45, 0.78, 0.105),
    ...cactusArm(Math.PI * 0.58, 1.08, 0.41, 0.74, 0.098),
    ...cactusArm(-Math.PI * 0.72, 0.92, 0.36, 0.52, 0.088),
  );

  // Vibrant desert crown blossoms atop the main stem and tallest arm.
  const crownZ = height + 0.14;
  out.push(
    ...flower(0, 0, crownZ + 0.03, 0.09, BLOOM_CREAM, BLOOM_CORE),
    ...flower(0.06, -0.04, crownZ, 0.068, BLOOM_PETAL, BLOOM_CORE),
    ...flower(-0.055, 0.05, crownZ - 0.01, 0.062, BLOOM_PETAL, BLOOM_CORE),
  );
  // Secondary bloom crowning the higher arm
  const arm2Heading = Math.PI * 0.58;
  const arm2X = Math.cos(arm2Heading) * 0.41;
  const arm2Y = Math.sin(arm2Heading) * 0.41;
  const arm2TopZ = 1.08 + 0.41 * 0.78 + 0.74 + 0.09;
  out.push(...flower(arm2X, arm2Y, arm2TopZ, 0.068, BLOOM_PETAL, BLOOM_CORE));

  return out;
}
