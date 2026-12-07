import { beam, cylinder, material, polygon, quad } from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import { hash2 } from '../noise';
import { ramp } from '../palette';
import { botanicalBarkMaterial } from './botanical-trees';
import { ellipsoid, glow } from './scenery-themes/landmark-mesh';
import { flower } from './scenery-themes/park-mesh';

type Rgb = readonly [number, number, number];

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

const LIGHT_LEN = Math.hypot(-0.35, 0.55, 0.75);
const LIGHT_X = -0.35 / LIGHT_LEN;
const LIGHT_Y = 0.55 / LIGHT_LEN;
const LIGHT_Z = 0.75 / LIGHT_LEN;

function palmBarkMaterial(): Material {
  const colors = ramp('wood');
  return material(colors, {
    finish: 'wood',
    rgbShader: ([x, y, z]) => {
      const ringPhase = z * 8.4;
      const ring = Math.floor(ringPhase);
      const frac = ringPhase - ring;
      const grain = hash2(Math.floor((x + y) * 32), Math.floor(z * 28), 19) - 0.5;
      const ringVar = (hash2(ring, 3, 7) - 0.5) * 18;
      const scar = frac < 0.22 ? -30 : frac > 0.8 ? 14 : 0;
      return [
        clampByte(132 + scar + ringVar + grain * 22),
        clampByte(96 + scar * 0.85 + ringVar * 0.8 + grain * 18),
        clampByte(66 + scar * 0.7 + ringVar * 0.65 + grain * 14),
      ];
    },
  });
}

/**
 * Crisp 24-bit pinnate palm frond shader:
 * - Renders individual feathery V-angled palm leaflets along each frond with subtle sunlit sheen,
 *   deep dark underside contrast, and alpha-cutout serrated pinnae gaps along the frond margin!
 */
function palmFrondMaterial(
  fallbackRamp: string,
  shadowRgb: Rgb,
  midRgb: Rgb,
  sunRgb: Rgb,
  origin: Vec3,
  heading: number,
  seed: number,
  shadeShift = 0,
): Material {
  const alongX = Math.cos(heading);
  const alongY = Math.sin(heading);
  const acrossX = -alongY;
  const acrossY = alongX;
  return material(ramp(fallbackRamp), {
    selfLitRgb: true,
    rgbShader: ([x, y, z], normal) => {
      const dx = x - origin[0];
      const dy = y - origin[1];
      const along = dx * alongX + dy * alongY;
      const across = Math.abs(dx * acrossX + dy * acrossY);
      // Crisp feathered pinnate leaflets radiating diagonally forward from the central rachis!
      const pinnaPhase = along * 28.0 - across * 16.0;
      const pinnaWave = Math.sin(pinnaPhase * Math.PI);
      // Carve organic narrow leaflet gaps near the outer edge of each frond
      if (across > 0.055 && pinnaWave < -0.46) return null;

      const ndotl = normal[0] * LIGHT_X + normal[1] * LIGHT_Y + normal[2] * LIGHT_Z;
      const grain = (hash2(Math.floor(x * 56 + z * 24), Math.floor(y * 56), seed) - 0.5) * 0.24;
      const vein = pinnaWave * 0.22;
      const ribBright = across < 0.025 ? 0.14 : 0;
      const t = Math.max(
        0,
        Math.min(1, 0.36 + ndotl * 0.42 + vein + ribBright + grain + shadeShift),
      );
      const rgb =
        t < 0.48 ? mixRgb(shadowRgb, midRgb, t / 0.48) : mixRgb(midRgb, sunRgb, (t - 0.48) / 0.52);
      return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
    },
  });
}

/** 24-bit waxy desert-sage saguaro cactus skin with deep vertical fluted pleat shadows & areole spine flecks. */
function cactusSkinMaterial(seed: number, isCrest = false): Material {
  return material(ramp('green'), {
    rgbShader: ([x, y, z], normal) => {
      const ang = Math.atan2(y, x);
      const pleat = Math.cos(ang * 10);
      const stipple = (hash2(Math.floor(x * 48), Math.floor(y * 48 + z * 38), seed) - 0.5) * 0.22;
      const areole =
        pleat > 0.72 &&
        Math.abs(((z * 9.5) % 1) - 0.5) < 0.12 &&
        hash2(Math.floor(ang * 10), Math.floor(z * 10), seed + 7) > 0.35;
      if (areole) {
        return [214, 206, 182];
      }
      const deep: Rgb = [22, 46, 25];
      const sage: Rgb = [56, 94, 52];
      const waxHi: Rgb = [108, 150, 82];
      const t = Math.max(
        0,
        Math.min(1, 0.38 + pleat * 0.34 + (isCrest ? 0.14 : 0) + normal[2] * 0.12 + stipple),
      );
      const rgb = t < 0.5 ? mixRgb(deep, sage, t * 2) : mixRgb(sage, waxHi, (t - 0.5) * 2);
      return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
    },
  });
}

function desertRockMaterial(seed: number, dark: Rgb, light: Rgb): Material {
  return material(ramp('paving'), {
    finish: 'masonry',
    rgbShader: ([x, y, z]) => {
      const strata = Math.sin(z * 32 + Math.sin(x * 8 + y * 8) * 1.1) * 0.5 + 0.5;
      const grain = (hash2(Math.floor(x * 48 + z * 24), Math.floor(y * 48), seed) - 0.5) * 0.26;
      const rgb = mixRgb(dark, light, Math.max(0, Math.min(1, 0.25 + strata * 0.55 + grain)));
      return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
    },
  });
}

const PALM_BARK = palmBarkMaterial();
const PALM_ROOT = botanicalBarkMaterial('wood', [56, 38, 26], [92, 66, 42], [118, 86, 56], {
  seed: 711,
});
const PALM_COLLAR = botanicalBarkMaterial('timber', [74, 52, 34], [112, 82, 52], [142, 106, 68], {
  seed: 712,
});
const SAND_MOUND = desertRockMaterial(713, [142, 118, 84], [192, 166, 122]);
const DESERT_STONE = desertRockMaterial(714, [118, 84, 62], [168, 124, 92]);
const FROND_RACHIS = botanicalBarkMaterial('timber', [64, 56, 32], [104, 92, 48], [134, 120, 62], {
  seed: 715,
});
const COCONUT_RIPE = botanicalBarkMaterial('wood', [48, 30, 20], [84, 54, 34], [112, 74, 46], {
  seed: 716,
});
const COCONUT_YOUNG = material(ramp('green'), {
  rgbShader: ([x, y, z]) => {
    const n = (hash2(Math.floor(x * 48), Math.floor(y * 48 + z * 40), 717) - 0.5) * 18;
    return [clampByte(54 + n), clampByte(88 + n), clampByte(42 + n * 0.8)];
  },
});

const CACTUS_SKIN = cactusSkinMaterial(721, false);
const CACTUS_CREST = cactusSkinMaterial(722, true);
const BLOOM_PETAL = material(ramp('pink'), {
  selfLitRgb: true,
  rgbShader: ([x, y, z], normal) => {
    const sun = Math.max(0, normal[0] * LIGHT_X + normal[1] * LIGHT_Y + normal[2] * LIGHT_Z);
    const n = (hash2(Math.floor(x * 58), Math.floor(y * 58 + z * 34), 723) - 0.5) * 18;
    const k = 0.78 + sun * 0.32;
    return [
      clampByte((224 + n) * k),
      clampByte((126 + n * 0.8) * k),
      clampByte((148 + n * 0.8) * k),
    ];
  },
});
const BLOOM_CREAM = material(ramp('animal-ivory'), {
  selfLitRgb: true,
  rgbShader: ([x, y, z], normal) => {
    const sun = Math.max(0, normal[0] * LIGHT_X + normal[1] * LIGHT_Y + normal[2] * LIGHT_Z);
    const n = (hash2(Math.floor(x * 58), Math.floor(y * 58 + z * 34), 724) - 0.5) * 16;
    const k = 0.8 + sun * 0.3;
    return [clampByte((242 + n) * k), clampByte((234 + n) * k), clampByte((212 + n) * k)];
  },
});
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
 * Organic arching palm frond with crisp pinnate leaflet feathering and V-folded sunlight capture!
 */
function palmFrond(
  origin: Vec3,
  heading: number,
  length: number,
  archRise: number,
  droop: number,
  maxWidth: number,
  shadowRgb: Rgb,
  midRgb: Rgb,
  sunRgb: Rgb,
  seed: number,
  shadeShift = 0,
): Mesh {
  const upperMat = palmFrondMaterial(
    'green',
    shadowRgb,
    midRgb,
    sunRgb,
    origin,
    heading,
    seed,
    shadeShift + 0.08,
  );
  const lowerMat = palmFrondMaterial(
    'green',
    shadowRgb,
    midRgb,
    sunRgb,
    origin,
    heading,
    seed + 13,
    shadeShift - 0.12,
  );
  const steps = 9;
  const alongX = Math.cos(heading);
  const alongY = Math.sin(heading);
  const acrossX = -alongY;
  const acrossY = alongX;

  const spine = (s: number): Vec3 => [
    origin[0] + alongX * length * s,
    origin[1] + alongY * length * s,
    origin[2] + archRise * Math.sin(Math.PI * s * 0.84) - droop * s * s,
  ];
  const halfWidth = (s: number): number => {
    const envelope = Math.sin(Math.PI * Math.min(1, s * 1.02)) ** 0.56;
    const notch = 0.82 + 0.18 * Math.sin(s * Math.PI * 14);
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
    const fold0 = w0 * 0.48;
    const fold1 = w1 * 0.48;
    const ridge0: Vec3 = [p0[0], p0[1], p0[2] + 0.02 * (1 - s0 * 0.65)];
    const ridge1: Vec3 = [p1[0], p1[1], p1[2] + 0.02 * (1 - s1 * 0.65)];
    const left0: Vec3 = [p0[0] + acrossX * w0, p0[1] + acrossY * w0, p0[2] - fold0];
    const left1: Vec3 = [p1[0] + acrossX * w1, p1[1] + acrossY * w1, p1[2] - fold1];
    const right0: Vec3 = [p0[0] - acrossX * w0, p0[1] - acrossY * w0, p0[2] - fold0];
    const right1: Vec3 = [p1[0] - acrossX * w1, p1[1] - acrossY * w1, p1[2] - fold1];

    out.push(
      ...quad([ridge0, ridge1, left1, left0], upperMat),
      ...quad([ridge0, right0, right1, ridge1], lowerMat),
    );
    if (k < 4) {
      out.push(...beam(p0, p1, 0.02 * (1 - s0 * 0.55), FROND_RACHIS));
    }
  }
  const pen = spine((steps - 0.35) / steps);
  const tip = spine(1.07);
  const tipW = maxWidth * 0.2;
  out.push(
    ...polygon(
      [
        [pen[0] + acrossX * tipW, pen[1] + acrossY * tipW, pen[2] - 0.024],
        tip,
        [pen[0] - acrossX * tipW, pen[1] - acrossY * tipW, pen[2] - 0.024],
      ],
      upperMat,
    ),
  );
  return out;
}

/** Palm in physical tile units: root-flared ringed trunk, fibrous crownshaft, coconuts, and crisp feathered pinnate fronds. */
export function palmTreeMesh(): Mesh {
  const height = 2.62;
  const bendX = 0.24;
  const bendY = -0.08;
  const out: Mesh = [];

  // Root-flared base & radiating anchor root spurs gripping a warm sandy mound.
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
        0.042,
        PALM_ROOT,
      ),
    );
  }

  // Gracefully curved ringed tropical coconut-palm trunk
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

  // Fibrous crownshaft & dry leaf-stub skirt beneath the canopy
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
        0.034,
        PALM_COLLAR,
      ),
    );
  }

  // Cluster of ripe & young coconuts nestled beneath the crownshaft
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

  // Harmonized PR #340 warm olive-palm foliage triad (deep interior shadows -> warm sunlit crown tips!)
  const palmShadow: Rgb = [18, 34, 18];
  const palmMid: Rgb = [52, 84, 42];
  const palmSun: Rgb = [108, 150, 76];

  // Tier 1: Lower mature sweeping fronds (deep lush shadow skirt)
  for (let k = 0; k < 6; k++) {
    const h = (k / 6) * Math.PI * 2 + 0.15;
    out.push(
      ...palmFrond(
        [crown[0], crown[1], crown[2] - 0.06],
        h,
        1.16 + (k % 2) * 0.08,
        0.13,
        0.74 + (k % 3) * 0.08,
        0.185,
        palmShadow,
        palmMid,
        palmSun,
        740 + k,
        -0.14,
      ),
    );
  }

  // Tier 2: Mid full-canopy arching fronds
  for (let k = 0; k < 6; k++) {
    const h = ((k + 0.5) / 6) * Math.PI * 2 + 0.22;
    out.push(
      ...palmFrond(
        [crown[0], crown[1], crown[2] + 0.02],
        h,
        1.04 + (k % 2) * 0.09,
        0.28,
        0.5 + (k % 2) * 0.08,
        0.17,
        palmShadow,
        palmMid,
        palmSun,
        760 + k,
        0.0,
      ),
    );
  }

  // Tier 3: Upper young ascending fronds + sunlit central spear shoot
  for (let k = 0; k < 5; k++) {
    const h = (k / 5) * Math.PI * 2 + 0.55;
    out.push(
      ...palmFrond(
        [crown[0], crown[1], crown[2] + 0.07],
        h,
        0.66 + (k % 2) * 0.08,
        0.35,
        0.18,
        0.135,
        palmShadow,
        palmMid,
        palmSun,
        780 + k,
        0.12,
      ),
    );
  }
  out.push(
    ...beam(
      [crown[0], crown[1], crown[2] + 0.04],
      [crown[0] + 0.04, crown[1] - 0.02, crown[2] + 0.36],
      0.028,
      COCONUT_YOUNG,
    ),
  );

  return out;
}

/** Smoothly fluted multi-ribbed saguaro column with rounded dome cap. */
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
    const r =
      t < 0.25
        ? baseRadius + (midRadius - baseRadius) * (t / 0.25)
        : midRadius + (topRadius - midRadius) * ((t - 0.25) / 0.75);
    rings.push(ringAt(z, r, 0.13));
  }
  const dome1 = ringAt(z1 + topRadius * 0.45, topRadius * 0.72, 0.08);
  const dome2 = ringAt(z1 + topRadius * 0.78, topRadius * 0.34, 0.04);
  const apex: Vec3 = [cx, cy, z1 + topRadius * 0.92];
  rings.push(dome1, dome2);

  const out: Mesh = [];
  for (let k = 0; k + 1 < rings.length; k++) {
    const low = rings[k]!;
    const high = rings[k + 1]!;
    for (let i = 0; i < pts; i++) {
      const j = (i + 1) % pts;
      const mat = i % 2 === 0 ? CACTUS_CREST : CACTUS_SKIN;
      out.push(...quad([low[i]!, low[j]!, high[j]!, high[i]!], mat));
    }
  }
  for (let i = 0; i < pts; i++) {
    const j = (i + 1) % pts;
    out.push(...polygon([dome2[i]!, dome2[j]!, apex], CACTUS_CREST));
  }
  return out;
}

/** Smooth swept fluted curved saguaro arm (ZERO boxy rectangular elbow beams!). */
function cactusArm(
  heading: number,
  attachZ: number,
  reach: number,
  rise: number,
  radius: number,
): Mesh {
  const dx = Math.cos(heading);
  const dy = Math.sin(heading);
  const perpX = -dy;
  const perpY = dx;
  const ribs = 6;
  const pts = ribs * 2;

  // Build continuous swept centerline from trunk interior -> curved elbow -> upright arm top
  const elbowSteps = 6;
  const riseSteps = 5;
  const centers: { p: Vec3; tangent: Vec3; r: number; pleat: number }[] = [];

  for (let i = 0; i <= elbowSteps; i++) {
    const t = i / elbowSteps;
    const ang = (t * Math.PI) / 2;
    const p: Vec3 = [
      dx * (0.08 + (reach - 0.08) * Math.sin(ang)),
      dy * (0.08 + (reach - 0.08) * Math.sin(ang)),
      attachZ + (1 - Math.cos(ang)) * (reach * 0.78),
    ];
    const tx = dx * Math.cos(ang);
    const ty = dy * Math.cos(ang);
    const tz = Math.sin(ang);
    const tLen = Math.hypot(tx, ty, tz) || 1;
    const r = radius * (0.86 + 0.16 * Math.sin(t * Math.PI * 0.8));
    centers.push({ p, tangent: [tx / tLen, ty / tLen, tz / tLen], r, pleat: 0.12 });
  }
  const elbowEnd = centers[centers.length - 1]!.p;
  for (let k = 1; k <= riseSteps; k++) {
    const t = k / riseSteps;
    const p: Vec3 = [elbowEnd[0], elbowEnd[1], elbowEnd[2] + rise * t];
    const r = radius * (1.02 - 0.12 * t);
    centers.push({ p, tangent: [0, 0, 1], r, pleat: 0.125 });
  }
  // Smooth rounded arm dome cap
  const armTopZ = elbowEnd[2] + rise;
  const topR = radius * 0.9;
  centers.push(
    {
      p: [elbowEnd[0], elbowEnd[1], armTopZ + topR * 0.45],
      tangent: [0, 0, 1],
      r: topR * 0.72,
      pleat: 0.07,
    },
    {
      p: [elbowEnd[0], elbowEnd[1], armTopZ + topR * 0.78],
      tangent: [0, 0, 1],
      r: topR * 0.34,
      pleat: 0.03,
    },
  );

  // Build orthonormal fluted cross-section rings along the smooth swept curve
  const rings: Vec3[][] = centers.map(({ p, tangent, r, pleat }) => {
    // u = perp in XY plane, v = tangent × u (lies cleanly in radial-vertical plane)
    const ux = perpX;
    const uy = perpY;
    const uz = 0;
    const vx = tangent[1] * uz - tangent[2] * uy;
    const vy = tangent[2] * ux - tangent[0] * uz;
    const vz = tangent[0] * uy - tangent[1] * ux;
    return Array.from({ length: pts }, (_, i) => {
      const a = (i / pts) * Math.PI * 2;
      const rad = r * (i % 2 === 0 ? 1 + pleat : 1 - pleat);
      const ca = Math.cos(a) * rad;
      const sa = Math.sin(a) * rad;
      return [p[0] + ux * ca + vx * sa, p[1] + uy * ca + vy * sa, p[2] + uz * ca + vz * sa];
    });
  });

  const out: Mesh = [];
  for (let k = 0; k + 1 < rings.length; k++) {
    const lo = rings[k]!;
    const hi = rings[k + 1]!;
    for (let i = 0; i < pts; i++) {
      const j = (i + 1) % pts;
      out.push(...quad([lo[i]!, lo[j]!, hi[j]!, hi[i]!], i % 2 === 0 ? CACTUS_CREST : CACTUS_SKIN));
    }
  }
  const capRing = rings[rings.length - 1]!;
  const apex: Vec3 = [elbowEnd[0], elbowEnd[1], armTopZ + topR * 0.92];
  for (let i = 0; i < pts; i++) {
    out.push(...polygon([capRing[i]!, capRing[(i + 1) % pts]!, apex], CACTUS_CREST));
  }
  return out;
}

/** Saguaro-style desert cactus in physical tile units: stratified sandstone base, deeply fluted trunk, smooth swept arms & desert blooms. */
export function cactusTreeMesh(): Mesh {
  const height = 2.22;
  const out: Mesh = [];

  // Stratified desert sandstone & warm sand base mound
  out.push(
    ...cylinder(0, 0, 0, 0.055, 0.28, 0.21, 10, SAND_MOUND, { capBottom: true }),
    ...ellipsoid([-0.19, 0.11, 0.05], [0.11, 0.08, 0.065], DESERT_STONE, 8),
    ...ellipsoid([0.18, -0.14, 0.045], [0.09, 0.075, 0.055], DESERT_STONE, 8),
    ...ellipsoid([0.07, 0.2, 0.035], [0.075, 0.065, 0.042], SAND_MOUND, 7),
  );

  // Main deeply fluted waxy desert-sage saguaro trunk
  out.push(...flutedColumn(0, 0, 0.03, height, 0.175, 0.19, 0.15, 8));

  // Three smoothly curved swept fluted arms at asymmetric heights & headings
  out.push(
    ...cactusArm(0.15, 0.72, 0.45, 0.78, 0.105),
    ...cactusArm(Math.PI * 0.58, 1.08, 0.41, 0.74, 0.098),
    ...cactusArm(-Math.PI * 0.72, 0.92, 0.36, 0.52, 0.088),
  );

  // Desert crown blossoms atop the main stem and arms
  const crownZ = height + 0.14;
  out.push(
    ...flower(0, 0, crownZ + 0.03, 0.115, BLOOM_CREAM, BLOOM_CORE),
    ...flower(0.065, -0.045, crownZ, 0.088, BLOOM_PETAL, BLOOM_CORE),
    ...flower(-0.06, 0.055, crownZ - 0.01, 0.082, BLOOM_PETAL, BLOOM_CORE),
  );
  const arm2Heading = Math.PI * 0.58;
  const arm2X = Math.cos(arm2Heading) * 0.41;
  const arm2Y = Math.sin(arm2Heading) * 0.41;
  const arm2TopZ = 1.08 + 0.41 * 0.78 + 0.74 + 0.09;
  out.push(...flower(arm2X, arm2Y, arm2TopZ, 0.088, BLOOM_PETAL, BLOOM_CORE));

  const arm1Heading = 0.15;
  const arm1X = Math.cos(arm1Heading) * 0.45;
  const arm1Y = Math.sin(arm1Heading) * 0.45;
  const arm1TopZ = 0.72 + 0.45 * 0.78 + 0.78 + 0.095;
  out.push(...flower(arm1X, arm1Y, arm1TopZ, 0.084, BLOOM_CREAM, BLOOM_CORE));

  return out;
}
