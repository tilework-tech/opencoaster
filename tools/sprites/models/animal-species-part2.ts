import type { AnimalPose, AnimalSpriteVariant } from '../../../src/render/animal-art';
import { material } from '../mesh';
import type { Vec3 } from '../mesh';
import { ramp } from '../palette';
import { animalMotion, stepFoot } from './animal-motion';
import {
  clamp,
  lerp,
  meshFromGrid,
  mixRgb,
  normalize,
  sculptCuppedEar,
  sculptEllipsoid,
  sculptTorsoLoft,
  sculptTube,
  shadeRgb,
  smoothstep,
  valueNoise3,
} from './animal-sculpt';
import type { Rgb, SculptMaterial, SculptMesh } from './animal-sculpt';

export type Part2SpeciesKey =
  'brown-bear' | 'gray-wolf' | 'red-fox' | 'snow-leopard' | 'ostrich' | 'penguin';

export const PART2_UPGRADED_SPECIES: ReadonlySet<string> = new Set<Part2SpeciesKey>([
  'brown-bear',
  'gray-wolf',
  'red-fox',
  'snow-leopard',
  'ostrich',
  'penguin',
]);

const SIDES = [-1, 1] as const;
const TAU = Math.PI * 2;

const PAL_CHESTNUT = material(ramp('animal-chestnut'));
const PAL_GOLD = material(ramp('animal-gold'));
const PAL_IVORY = material(ramp('animal-ivory'), { levelBias: 1 });
const PAL_SLATE = material(ramp('animal-slate'));
const PAL_GLOOM = material(ramp('gloom'));
const PAL_DIRT = material(ramp('dirt'));
const PAL_STEEL = material(ramp('steel'));
const PAL_STONE = material(ramp('stone'));
const PAL_ORANGE = material(ramp('orange'), { levelBias: 1 });
const PAL_WHITE = material(ramp('white'));
const PAL_SKIN = material(ramp('skin'));
const PAL_TIMBER = material(ramp('timber'));

const EYE_DARK: SculptMaterial = {
  base: [22, 18, 20],
  fallback: PAL_GLOOM,
  spec: 0.94,
  specPower: 46,
  rim: 0.12,
  grain: 0,
};

const EYE_AMBER: SculptMaterial = {
  base: [212, 152, 42],
  fallback: PAL_GOLD,
  spec: 0.82,
  specPower: 38,
  rim: 0.16,
  grain: 0,
};

const EYE_ICE_GREEN: SculptMaterial = {
  base: [164, 206, 156],
  fallback: PAL_IVORY,
  spec: 0.86,
  specPower: 40,
  rim: 0.18,
  grain: 0,
};

const EYE_GLINT: SculptMaterial = {
  base: [255, 252, 242],
  fallback: PAL_WHITE,
  unlit: true,
};

const NOSE_BLACK: SculptMaterial = {
  base: [30, 26, 28],
  fallback: PAL_GLOOM,
  spec: 0.44,
  specPower: 28,
  rim: 0.18,
  grain: 1.5,
};

const CLAW_HORN: SculptMaterial = {
  base: [182, 168, 142],
  fallback: PAL_TIMBER,
  spec: 0.36,
  specPower: 22,
  rim: 0.24,
  grain: 2,
};

const PAD_DARK: SculptMaterial = {
  base: [38, 32, 32],
  fallback: PAL_GLOOM,
  spec: 0.26,
  specPower: 18,
  rim: 0.2,
  grain: 2,
};

function addEye(
  mesh: SculptMesh,
  pos: Vec3,
  radius: Vec3,
  side: number,
  irisMat: SculptMaterial = EYE_DARK,
  addDarkRim = false,
): void {
  if (addDarkRim) {
    mesh.push(
      ...sculptEllipsoid(
        [pos[0] - radius[0] * 0.1, pos[1] - side * radius[1] * 0.12, pos[2]],
        [radius[0] * 1.24, radius[1] * 1.05, radius[2] * 1.24],
        EYE_DARK,
        5,
        8,
      ),
    );
  }
  mesh.push(...sculptEllipsoid(pos, radius, irisMat, 5, 8));
  const glint: Vec3 = [
    pos[0] + radius[0] * 0.42,
    pos[1] + side * radius[1] * 0.72,
    pos[2] + radius[2] * 0.44,
  ];
  mesh.push(
    ...sculptEllipsoid(
      glint,
      [radius[0] * 0.34, radius[1] * 0.34, radius[2] * 0.34],
      EYE_GLINT,
      3,
      6,
    ),
  );
}

/** Deterministic 3D hash in [0, 1] for crisp organic Voronoi leopard rosettes. */
function hash3(ix: number, iy: number, iz: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 2147483647) + seed;
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

/**
 * Crisp organic 3D cellular rosette pattern for Snow Leopard:
 * Returns `{ ring, center, solid }` in [0, 1] with smooth organic domain warping
 * and natural broken-ring openings so rosettes look painterly rather than noisy speckles.
 */
function snowLeopardRosette(
  x: number,
  y: number,
  z: number,
  freqX: number,
  freqYZ: number,
): { ring: number; center: number; solid: number } {
  // Gentle low-frequency organic domain warp so cells aren't rigid circles
  const wx = x * freqX + valueNoise3(x * 11, y * 11, z * 11, 21) * 0.24;
  const wy = y * freqYZ + valueNoise3(x * 11 + 7, y * 11, z * 11, 43) * 0.24;
  const wz = z * freqYZ + valueNoise3(x * 11, y * 11 + 13, z * 11, 67) * 0.24;
  const gx = Math.floor(wx);
  const gy = Math.floor(wy);
  const gz = Math.floor(wz);

  let bestD2 = Infinity;
  let bestDx = 0;
  let bestDy = 0;
  let bestDz = 0;
  let bestSeed = 0;

  for (let ix = gx - 1; ix <= gx + 1; ix++) {
    for (let iy = gy - 1; iy <= gy + 1; iy++) {
      for (let iz = gz - 1; iz <= gz + 1; iz++) {
        const cx = ix + 0.18 + hash3(ix, iy, iz, 101) * 0.64;
        const cy = iy + 0.18 + hash3(ix, iy, iz, 211) * 0.64;
        const cz = iz + 0.18 + hash3(ix, iy, iz, 307) * 0.64;
        const dx = wx - cx;
        const dy = wy - cy;
        const dz = wz - cz;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < bestD2) {
          bestD2 = d2;
          bestDx = dx;
          bestDy = dy;
          bestDz = dz;
          bestSeed = hash3(ix, iy, iz, 419);
        }
      }
    }
  }

  const dist = Math.sqrt(bestD2);
  // Slight organic angular notch so rings break naturally like true snow leopard rosettes
  const ang = Math.atan2(bestDz, bestDx + bestDy * 0.6);
  const gapAngle = bestSeed * TAU;
  const angDiff = Math.abs(Math.atan2(Math.sin(ang - gapAngle), Math.cos(ang - gapAngle)));
  const gapFade = smoothstep(0.16, 0.58, angDiff);
  // Vary ring radius per cell for natural irregular rosettes
  const rMid = 0.25 + (bestSeed - 0.5) * 0.06;
  const ringHalfW = 0.114;
  const ringRaw = 1 - smoothstep(ringHalfW * 0.4, ringHalfW, Math.abs(dist - rMid));
  const ring = ringRaw * (0.34 + 0.66 * gapFade);
  const center = 1 - smoothstep(rMid * 0.35, rMid * 0.92, dist);
  const solid = 1 - smoothstep(0.16, 0.28, dist);
  return { ring, center, solid };
}

interface QuadLegSpec {
  hip: Vec3;
  foot: Vec3;
  end: -1 | 1;
  side: -1 | 1;
  asleep: boolean;
  lift: number;
  upperR: number;
  midR: number;
  ankleR: number;
  matUpper: SculptMaterial;
  matLower?: SculptMaterial;
  pawMat?: SculptMaterial;
  pawScale?: readonly [number, number, number];
  claws?: boolean;
  plantigrade?: boolean;
}

function addQuadrupedLeg(mesh: SculptMesh, s: QuadLegSpec): void {
  const { hip, foot, end, side, asleep, lift, upperR, midR, ankleR, matUpper } = s;
  const matLower = s.matLower ?? matUpper;
  const bendMag = asleep ? 1.12 : 0.44 + lift * 2.7;

  // Foreleg: shoulder -> elbow back -> wrist slightly forward -> paw
  // Hindleg: hip -> stifle forward -> hock back -> ankle -> paw
  const joint1: Vec3 =
    end > 0
      ? [
          lerp(hip[0], foot[0], 0.34) - 0.02 * (asleep ? 0.5 : 1),
          lerp(hip[1], foot[1], 0.32) + side * 0.005,
          lerp(hip[2], foot[2], 0.35),
        ]
      : [
          lerp(hip[0], foot[0], 0.3) + 0.038 * (asleep ? 1.25 : 1),
          lerp(hip[1], foot[1], 0.3) + side * 0.007,
          lerp(hip[2], foot[2], 0.33),
        ];

  const joint2: Vec3 =
    end > 0
      ? [
          lerp(hip[0], foot[0], 0.65) + 0.022 * bendMag,
          lerp(hip[1], foot[1], 0.66),
          lerp(hip[2], foot[2], 0.65),
        ]
      : [
          lerp(hip[0], foot[0], 0.62) - (s.plantigrade ? 0.032 : 0.052) * bendMag,
          lerp(hip[1], foot[1], 0.64),
          lerp(hip[2], foot[2], 0.63),
        ];

  const ankle: Vec3 = [
    lerp(joint2[0], foot[0], 0.78) - 0.006,
    lerp(joint2[1], foot[1], 0.8),
    lerp(joint2[2], foot[2], 0.82),
  ];

  // Muscular shoulder/haunch blend volume
  mesh.push(
    ...sculptEllipsoid(
      [hip[0] + (end > 0 ? 0.012 : -0.014), hip[1] * 0.9, hip[2] + upperR * 0.28],
      [upperR * 1.48, upperR * 0.98, upperR * 1.52],
      matUpper,
      6,
      10,
    ),
  );

  if (matLower === matUpper) {
    mesh.push(
      ...sculptTube(
        [hip, joint1, joint2, ankle, foot],
        [
          [upperR * 0.96, upperR * 1.18],
          [upperR * 0.82, upperR * 0.98],
          [midR * 0.94, midR * 1.06],
          [ankleR * 0.92, ankleR * 0.98],
          [ankleR * 0.98, ankleR * 1.06],
        ],
        matUpper,
        9,
        'both',
      ),
    );
  } else {
    mesh.push(
      ...sculptTube(
        [hip, joint1, joint2],
        [
          [upperR * 0.96, upperR * 1.18],
          [upperR * 0.82, upperR * 0.98],
          [midR * 0.98, midR * 1.06],
        ],
        matUpper,
        9,
        'both',
      ),
      ...sculptTube(
        [joint2, ankle, foot],
        [
          [midR * 0.94, midR * 1.02],
          [ankleR * 0.9, ankleR * 0.96],
          [ankleR * 0.98, ankleR * 1.06],
        ],
        matLower,
        9,
        'both',
      ),
    );
  }

  // Sculpted paw with toe pads and optional curved grizzly claws
  const pawM = s.pawMat ?? matLower;
  const [psX, psY, psZ] = s.pawScale ?? [1.52, 1.24, 0.78];
  const pawCenter: Vec3 = [
    foot[0] + ankleR * (s.plantigrade ? 0.72 : 0.56),
    foot[1],
    Math.max(0.015, foot[2]),
  ];
  mesh.push(
    ...sculptEllipsoid(
      pawCenter,
      [ankleR * psX, ankleR * psY, Math.max(0.014, ankleR * psZ)],
      pawM,
      5,
      9,
    ),
    ...sculptEllipsoid(
      [pawCenter[0] + ankleR * psX * 0.45, pawCenter[1], pawCenter[2] - ankleR * 0.16],
      [ankleR * 0.78, ankleR * psY * 0.82, Math.max(0.01, ankleR * 0.42)],
      PAD_DARK,
      4,
      8,
    ),
  );

  if (s.claws) {
    for (const cOff of [-0.68, 0, 0.68]) {
      const cRoot: Vec3 = [
        pawCenter[0] + ankleR * psX * 0.76,
        pawCenter[1] + cOff * ankleR * 0.78,
        pawCenter[2] + ankleR * 0.04,
      ];
      const cTip: Vec3 = [
        cRoot[0] + ankleR * 0.72,
        cRoot[1] + cOff * ankleR * 0.14,
        Math.max(0.008, cRoot[2] - ankleR * 0.36),
      ];
      mesh.push(...sculptTube([cRoot, cTip], [ankleR * 0.2, ankleR * 0.05], CLAW_HORN, 5, 'both'));
    }
  }
}

// ============================================================================
// 1. BROWN BEAR — Massive grizzly shoulder hump, broad dish head, tan muzzle,
//    shaggy chestnut-umber coat with sunlit golden highlights, stout clawed paws,
//    round stub tail, plus distinct sculpted adorable Cub variant!
// ============================================================================
function buildBrownBear(pose: AnimalPose, frame: number, variant: AnimalSpriteVariant): SculptMesh {
  const m = animalMotion(pose, frame);
  const { asleep, stalk, play, breath, wave, nibble } = m;
  const isCub = variant === 'juvenile';
  const grazes = pose === 'eat';

  const legH = isCub ? 0.155 : 0.168;
  const bodyLen = isCub ? 0.275 : 0.325;
  const bodyW = isCub ? 0.155 : 0.184;
  const bodyD = isCub ? 0.168 : 0.194;

  // Heavy rolling bear lumber in walk, low charging stalk crouch, playful front-paw bounce in play!
  const frontDip = stalk ? legH * 0.34 : 0;
  const playLift = play ? Math.max(0, Math.sin(m.cycle * Math.PI)) * 0.088 : 0;
  const lumberRoll = m.stride ? wave * (stalk ? 0.01 : 0.018) : 0;
  const strideBob = m.stride ? Math.cos(m.cycle * TAU * 2) * 0.012 : 0;
  const bodyZ =
    (asleep ? bodyD * 0.44 : legH) +
    bodyD * 0.88 +
    breath -
    frontDip * 0.42 +
    playLift * 0.35 +
    strideBob;

  // Shaggy chestnut-umber coat with sunlit golden-brown grizzly highlights & deep cool-umbra shadow fur
  const sunlitGold: Rgb = isCub ? [174, 118, 72] : [164, 108, 62];
  const chestnutMid: Rgb = isCub ? [134, 82, 48] : [120, 70, 40];
  const deepUmber: Rgb = isCub ? [78, 48, 34] : [66, 39, 28];
  const coolShadowFur: Rgb = [50, 32, 28];

  const coatMat: SculptMaterial = {
    base: chestnutMid,
    fallback: PAL_CHESTNUT,
    rim: 0.34,
    grain: 7.5,
    rgbShader(p, n) {
      // Anisotropic shaggy fur tufts
      const shag = valueNoise3(p[0] * 20, p[1] * 30, p[2] * 24, 53);
      const fine = valueNoise3(p[0] * 42, p[1] * 46, p[2] * 38, 89) * 0.35;
      const dorsalGlow = smoothstep(0.18, 0.85, n[2]);
      const lowShadow = smoothstep(bodyZ - bodyD * 0.12, bodyZ - bodyD * 0.92, p[2]);
      const legDark = smoothstep(legH + 0.04, 0.03, p[2]);

      let col = mixRgb(chestnutMid, sunlitGold, clamp(dorsalGlow * 0.82 + shag * 0.24, 0, 1));
      col = mixRgb(col, deepUmber, clamp(lowShadow * 0.64 - shag * 0.14, 0, 0.85));
      col = mixRgb(col, coolShadowFur, clamp(legDark * 0.58, 0, 0.72));
      return shadeRgb(col, 1 + (shag * 0.09 + fine * 0.07));
    },
  };

  const darkPawMat: SculptMaterial = {
    base: [52, 34, 28],
    fallback: PAL_DIRT,
    rim: 0.22,
    grain: 5,
  };

  const tanMuzzleMat: SculptMaterial = {
    base: isCub ? [188, 148, 108] : [176, 134, 92],
    fallback: PAL_GOLD,
    rim: 0.3,
    grain: 4,
    rgbShader(p, n) {
      const topBridge = smoothstep(0.35, 0.88, n[2]);
      const nVal = valueNoise3(p[0] * 34, p[1] * 34, p[2] * 34, 19) * 0.06;
      const baseM: Rgb = isCub ? [190, 150, 110] : [178, 136, 94];
      const warmBridge: Rgb = [142, 94, 58];
      return shadeRgb(mixRgb(baseM, warmBridge, topBridge * 0.45), 1 + nVal);
    },
  };

  const innerEarMat: SculptMaterial = {
    base: [164, 114, 84],
    fallback: PAL_TIMBER,
    rim: 0.16,
    grain: 3.5,
  };

  const mesh: SculptMesh = [];

  // Massive ursine barrel torso with broad, smoothly integrated grizzly shoulder hump!
  const humpExtra = isCub ? 0.024 : 0.052;
  const shZ = asleep
    ? bodyD * 0.62 + breath
    : bodyZ + bodyD * 0.16 - frontDip * 0.48 + playLift * 0.55;
  const rumpZ = asleep ? bodyD * 0.56 + breath * 0.6 : bodyZ + bodyD * 0.04;
  const midZ = asleep ? bodyD * 0.6 + breath : bodyZ + 0.02;

  mesh.push(
    ...sculptTorsoLoft(
      [
        {
          center: [-bodyLen * 0.95, lumberRoll * 0.3, rumpZ - 0.018],
          ry: bodyW * 0.78,
          rzTop: bodyD * 0.78,
          rzBot: bodyD * 0.72,
          topPinch: 1.15,
        },
        {
          center: [-bodyLen * 0.52, lumberRoll * 0.5, rumpZ + 0.012],
          ry: bodyW * 0.98,
          rzTop: bodyD * 0.94,
          rzBot: bodyD * 0.92,
          topPinch: 1.18,
          botPinch: 1.12,
        },
        {
          center: [-bodyLen * 0.02, lumberRoll * 0.7, midZ],
          ry: bodyW * 1.05,
          rzTop: bodyD * 1.0 + humpExtra * 0.35,
          rzBot: bodyD * 1.02,
          topPinch: 1.16,
          botPinch: 1.18,
        },
        {
          // Broad muscular rounded grizzly shoulder hump!
          center: [bodyLen * 0.46, lumberRoll, shZ + humpExtra * 0.35],
          ry: bodyW * 1.08,
          rzTop: bodyD * 1.02 + humpExtra,
          rzBot: bodyD * 0.96,
          topPinch: 1.14,
          botPinch: 1.12,
        },
        {
          center: [bodyLen * 0.84, lumberRoll, shZ - 0.012],
          ry: bodyW * 0.88,
          rzTop: bodyD * 0.86,
          rzBot: bodyD * 0.84,
        },
      ],
      coatMat,
      16,
      0.055,
      0.05,
    ),
  );

  // Broad smoothly blended muscular shoulder dome & heavy throat ruff
  mesh.push(
    ...sculptEllipsoid(
      [bodyLen * 0.38, lumberRoll * 0.9, shZ + bodyD * 0.42 + humpExtra * 0.25],
      [bodyLen * 0.46, bodyW * 0.92, bodyD * (isCub ? 0.36 : 0.48)],
      coatMat,
      8,
      12,
      [0, -0.1, 0],
    ),
    ...sculptEllipsoid(
      [bodyLen * 0.72, lumberRoll * 0.85, shZ - bodyD * 0.34],
      [bodyLen * 0.3, bodyW * 0.78, bodyD * 0.5],
      coatMat,
      7,
      10,
    ),
  );

  // Short muscular thick neck seamlessly joining broad hump to wide bear skull
  const shoulder: Vec3 = [bodyLen * 0.66, lumberRoll, shZ + bodyD * 0.14];
  const headScale = isCub ? 1.16 : 1.0;
  const head: Vec3 = [
    bodyLen * (grazes ? 1.18 : asleep ? 0.92 : stalk ? 1.16 : 1.04) + (play ? 0.02 : 0),
    asleep ? bodyW * 0.34 : lumberRoll + (play ? 0.048 : 0.016) * wave,
    grazes
      ? 0.14 + nibble * 0.036
      : asleep
        ? 0.13 + breath
        : stalk
          ? shZ - 0.03 + wave * 0.01
          : shZ + (isCub ? 0.088 : 0.095) + playLift * 0.45 + wave * 0.012,
  ];
  const neckMid: Vec3 = [
    lerp(shoulder[0], head[0], 0.52),
    lerp(shoulder[1], head[1], 0.55),
    lerp(shoulder[2], head[2], 0.48),
  ];
  mesh.push(
    ...sculptTube(
      [shoulder, neckMid, [head[0] - 0.032, head[1], head[2] - 0.006]],
      [
        [bodyW * 0.72, bodyD * 0.74],
        [bodyW * 0.64, bodyD * 0.64],
        [0.095 * headScale, 0.092 * headScale],
      ],
      coatMat,
      11,
      'both',
    ),
  );

  // Broad sculpted ursine skull with fluffy wide cheeks, dish-face brow, lighter tan muzzle & glossy dark nose!
  const hL = 0.106 * headScale;
  const hW = 0.104 * headScale;
  const hH = 0.094 * headScale;
  const jawDrop = asleep ? 0 : nibble * 0.028 + (play ? Math.max(0, wave) * 0.024 : 0);
  const muzzleCenter: Vec3 = [head[0] + hL * 0.86, head[1], head[2] - hH * 0.24];

  mesh.push(
    // Broad domed skull
    ...sculptEllipsoid(head, [hL, hW, hH], coatMat, 9, 13),
    // Prominent furry cheek ruffs giving classic round grizzly face width
    ...sculptEllipsoid(
      [head[0] - hL * 0.08, head[1] - hW * 0.66, head[2] - hH * 0.14],
      [hL * 0.66, hW * 0.56, hH * 0.68],
      coatMat,
      6,
      10,
    ),
    ...sculptEllipsoid(
      [head[0] - hL * 0.08, head[1] + hW * 0.66, head[2] - hH * 0.14],
      [hL * 0.66, hW * 0.56, hH * 0.68],
      coatMat,
      6,
      10,
    ),
    // Broad forehead / brow slope
    ...sculptEllipsoid(
      [head[0] + hL * 0.34, head[1], head[2] + hH * 0.42],
      [hL * 0.64, hW * 0.72, hH * 0.44],
      coatMat,
      6,
      10,
    ),
    // Lighter tan sculpted snout & upper muzzle
    ...sculptTube(
      [
        [head[0] + hL * 0.38, head[1], head[2] - hH * 0.1],
        muzzleCenter,
        [muzzleCenter[0] + hL * 0.52, muzzleCenter[1], muzzleCenter[2] - hH * 0.06],
      ],
      [
        [hW * 0.58, hH * 0.56],
        [hW * 0.48, hH * 0.46],
        [hW * 0.38, hH * 0.36],
      ],
      tanMuzzleMat,
      10,
      'both',
    ),
    // Articulated lower jaw & tan chin
    ...sculptEllipsoid(
      [muzzleCenter[0] + hL * 0.08, muzzleCenter[1], muzzleCenter[2] - hH * 0.36 - jawDrop],
      [hL * 0.52, hW * 0.4, hH * 0.25],
      tanMuzzleMat,
      5,
      9,
    ),
    // Broad glossy black-brown bear nose pad
    ...sculptEllipsoid(
      [muzzleCenter[0] + hL * 0.64, muzzleCenter[1], muzzleCenter[2] + hH * 0.06],
      [0.022 * headScale, 0.032 * headScale, 0.022 * headScale],
      NOSE_BLACK,
      5,
      8,
    ),
  );

  // Rounded furry bear ears & expressive dark eyes with crisp catchlight
  for (const side of SIDES) {
    if (!asleep && !(pose === 'idle' && frame === 4)) {
      addEye(
        mesh,
        [head[0] + hL * 0.56, head[1] + side * hW * 0.58, head[2] + hH * 0.2],
        [0.014 * headScale, 0.011 * headScale, 0.014 * headScale],
        side,
        EYE_DARK,
      );
    }
    const earScale = isCub ? 1.24 : 1.0;
    const earPos: Vec3 = [
      head[0] - hL * 0.26,
      head[1] + side * hW * 0.78,
      head[2] + hH * 0.84 + wave * 0.005,
    ];
    // Plump round outer bear ear + warm tan recessed inner ear cup
    mesh.push(
      ...sculptEllipsoid(
        earPos,
        [0.028 * earScale, 0.036 * earScale, 0.036 * earScale],
        coatMat,
        6,
        10,
        [side * 0.22, -0.15, 0],
      ),
      ...sculptEllipsoid(
        [earPos[0] + 0.012 * earScale, earPos[1] + side * 0.005, earPos[2] - 0.003],
        [0.016 * earScale, 0.022 * earScale, 0.022 * earScale],
        innerEarMat,
        5,
        8,
      ),
    );
  }

  // 4 Stout heavily muscled plantigrade ursine legs with dark paws & curved pale claws!
  for (const side of SIDES) {
    for (const end of SIDES) {
      const phase = (side > 0 ? 0.5 : 0) + (end > 0 ? 0.25 : 0);
      const strideLen = legH * (stalk ? 0.78 : play ? 0.92 : 0.82);
      const step = m.stride
        ? stepFoot(m.cycle, phase, strideLen, legH * (play ? 0.34 : 0.24))
        : { x: 0, lift: 0 };
      const hip: Vec3 = [
        end * bodyLen * (end > 0 ? 0.56 : 0.62),
        lumberRoll * 0.6 + side * bodyW * 0.64,
        (end > 0 ? shZ : rumpZ) - bodyD * 0.3,
      ];
      const frontPlayReach = end > 0 && play ? playLift * 0.85 : 0;
      const foot: Vec3 = [
        hip[0] + (asleep ? (end > 0 ? 0.14 : -0.1) : step.x) + frontPlayReach * 0.55,
        hip[1] + (asleep ? side * bodyW * 0.38 : 0),
        0.022 + step.lift + frontPlayReach,
      ];
      addQuadrupedLeg(mesh, {
        hip,
        foot,
        end,
        side,
        asleep,
        lift: step.lift,
        upperR: isCub ? 0.064 : 0.078,
        midR: isCub ? 0.05 : 0.06,
        ankleR: isCub ? 0.04 : 0.048,
        matUpper: coatMat,
        matLower: darkPawMat,
        pawMat: darkPawMat,
        pawScale: [1.58, 1.32, 0.74],
        claws: true,
        plantigrade: true,
      });
    }
  }

  // Cute round shaggy bear stub tail nestled on the broad rump!
  mesh.push(
    ...sculptEllipsoid(
      [-bodyLen * 0.98, lumberRoll * 0.25, rumpZ + 0.015],
      [0.042, 0.036, 0.038],
      coatMat,
      6,
      9,
    ),
  );

  return mesh;
}

// ============================================================================
// 2. GRAY WOLF — Lean athletic canine torso, deep chest & tucked flank, tufted
//    cheek/neck ruff, alert dark-rimmed ears, tapered snout, amber eyes,
//    silver-grey/charcoal dorsal mantle over warm cream-buff underbelly & legs,
//    full bushy dark-tipped tail, dramatic crouch-stalk & playful bow!
// ============================================================================
function buildGrayWolf(pose: AnimalPose, frame: number, variant: AnimalSpriteVariant): SculptMesh {
  const m = animalMotion(pose, frame);
  const { asleep, stalk, play, breath, wave, nibble } = m;
  const isPup = variant === 'juvenile';
  const grazes = pose === 'eat';

  const legH = isPup ? 0.195 : 0.228;
  const bodyLen = isPup ? 0.255 : 0.292;
  const bodyW = isPup ? 0.086 : 0.094;
  const bodyD = isPup ? 0.105 : 0.118;

  // Classic lupine crouch in stalk (low flat spine!) and joyful canine play-bow (front dropped, rump high!)
  const frontDip = stalk ? legH * 0.38 : play ? legH * (0.32 + Math.max(0, wave) * 0.18) : 0;
  const rearDip = stalk ? legH * 0.26 : play ? -0.025 : 0;
  const strideBob = m.stride ? Math.cos(m.cycle * TAU * 2) * (stalk ? 0.007 : 0.014) : 0;
  const bodyZ =
    (asleep ? bodyD * 0.42 : legH) +
    bodyD * 0.94 +
    breath -
    (frontDip + rearDip) * 0.38 +
    strideBob;

  // Multi-tone timber wolf coat: deep charcoal-slate dorsal mantle + silver-ash flanks -> warm cream-buff belly!
  const charcoalMantle: Rgb = isPup ? [82, 82, 90] : [54, 58, 68];
  const silverGrizzle: Rgb = isPup ? [154, 150, 144] : [142, 145, 150];
  const warmBuff: Rgb = [216, 200, 172];
  const creamBelly: Rgb = [240, 232, 214];

  const coatMat: SculptMaterial = {
    base: silverGrizzle,
    fallback: PAL_STEEL,
    rim: 0.36,
    grain: 6,
    rgbShader(p, n) {
      const grizzle = valueNoise3(p[0] * 26, p[1] * 38, p[2] * 34, 71);
      const dorsal = smoothstep(0.12, 0.78, n[2]);
      const saddleX =
        smoothstep(-bodyLen * 0.85, -bodyLen * 0.35, p[0]) *
        smoothstep(bodyLen * 0.9, bodyLen * 0.45, p[0]);
      const bellyMix =
        smoothstep(bodyZ - bodyD * 0.02, bodyZ - bodyD * 0.72, p[2]) *
        smoothstep(0.32, -0.45, n[2]);

      // Warm buff lower sides -> silver-ash mid flank -> charcoal-grizzled timber wolf mantle
      let col = mixRgb(
        warmBuff,
        silverGrizzle,
        smoothstep(bodyZ - bodyD * 0.35, bodyZ + bodyD * 0.35, p[2]),
      );
      col = mixRgb(
        col,
        charcoalMantle,
        clamp(dorsal * (0.62 + saddleX * 0.32) + grizzle * 0.22, 0, 0.92),
      );
      col = mixRgb(col, creamBelly, clamp(bellyMix * 0.92, 0, 1));
      return shadeRgb(col, 1 + grizzle * 0.08);
    },
  };

  const creamBuffMat: SculptMaterial = {
    base: creamBelly,
    fallback: PAL_IVORY,
    rim: 0.34,
    grain: 5,
    rgbShader(p, n) {
      const f = valueNoise3(p[0] * 32, p[1] * 36, p[2] * 32, 37) * 0.06;
      const topMix = smoothstep(0.3, 0.85, n[2]);
      return shadeRgb(mixRgb(creamBelly, warmBuff, topMix * 0.45), 1 + f);
    },
  };

  const legBuffMat: SculptMaterial = {
    base: warmBuff,
    fallback: PAL_STONE,
    rim: 0.3,
    grain: 4.5,
    rgbShader(p, n) {
      const lowCream = smoothstep(legH * 0.7, 0.04, p[2]);
      const frontTint = smoothstep(0.25, 0.85, n[0]);
      let col = mixRgb(silverGrizzle, warmBuff, clamp(0.45 + lowCream * 0.5, 0, 1));
      col = mixRgb(col, creamBelly, lowCream * 0.42);
      col = mixRgb(col, [128, 124, 120], frontTint * 0.22);
      return col;
    },
  };

  const earOuterMat: SculptMaterial = {
    base: [86, 86, 92],
    fallback: PAL_SLATE,
    rim: 0.28,
    grain: 4,
    rgbShader(p) {
      // Crisp dark charcoal ear rim & tip!
      const tipMix = smoothstep(0.02, 0.14, p[2] - bodyZ);
      return mixRgb([124, 118, 110], [42, 42, 48], clamp(tipMix * 0.72, 0.25, 0.88));
    },
  };

  const tailMat: SculptMaterial = {
    base: silverGrizzle,
    fallback: PAL_STEEL,
    rim: 0.36,
    grain: 6.5,
    rgbShader(p, n) {
      const distBack = smoothstep(-bodyLen * 1.15, -bodyLen * 1.72, p[0]);
      const under = smoothstep(0.15, -0.65, n[2]);
      const fluff = valueNoise3(p[0] * 30, p[1] * 36, p[2] * 36, 83) * 0.08;
      let col = mixRgb(silverGrizzle, charcoalMantle, smoothstep(0.15, 0.8, n[2]) * 0.75);
      col = mixRgb(col, creamBelly, under * 0.85);
      // Iconic dark charcoal wolf tail tip!
      col = mixRgb(col, [38, 38, 44], clamp(distBack * 0.92, 0, 0.95));
      return shadeRgb(col, 1 + fluff);
    },
  };

  const mesh: SculptMesh = [];

  // Lean athletic canine torso: deep ribcage/chest -> crisp tucked waist/flank -> strong hindquarters
  const shZ = bodyZ + bodyD * 0.14 - frontDip * 0.56;
  const rumpZ = bodyZ + bodyD * 0.08 - rearDip * 0.35;

  mesh.push(
    ...sculptTorsoLoft(
      [
        {
          center: [-bodyLen * 0.96, 0, rumpZ - 0.012],
          ry: bodyW * 0.66,
          rzTop: bodyD * 0.72,
          rzBot: bodyD * 0.52,
        },
        {
          center: [-bodyLen * 0.52, 0, rumpZ + 0.012],
          ry: bodyW * 0.9,
          rzTop: bodyD * 0.88,
          rzBot: bodyD * 0.64,
        },
        {
          // Crisp tucked athletic canine flank!
          center: [-bodyLen * 0.08, 0, bodyZ + 0.014],
          ry: bodyW * 0.78,
          rzTop: bodyD * 0.8,
          rzBot: bodyD * 0.52,
        },
        {
          // Deep athletic wolf chest!
          center: [bodyLen * 0.46, 0, shZ],
          ry: bodyW * 1.02,
          rzTop: bodyD * 0.96,
          rzBot: bodyD * 1.06,
          botPinch: 0.88, // keel-shaped deep canine chest
        },
        {
          center: [bodyLen * 0.84, 0, shZ - 0.008],
          ry: bodyW * 0.84,
          rzTop: bodyD * 0.84,
          rzBot: bodyD * 0.86,
        },
      ],
      coatMat,
      14,
      0.04,
      0.038,
    ),
    // Plush cream-buff chest brisket
    ...sculptEllipsoid(
      [bodyLen * 0.56, 0, shZ - bodyD * 0.56],
      [bodyLen * 0.32, bodyW * 0.66, bodyD * 0.44],
      creamBuffMat,
      6,
      10,
    ),
  );

  // Muscular neck + thick tufted winter neck/cheek ruff!
  const shoulder: Vec3 = [bodyLen * 0.64, 0, shZ + bodyD * 0.14];
  const headScale = isPup ? 1.15 : 1.0;
  const head: Vec3 = [
    bodyLen * (grazes ? 1.24 : asleep ? 0.62 : stalk ? 1.24 : 1.04) + (play ? 0.025 : 0),
    asleep ? bodyW * 0.95 : (play ? 0.05 : 0.014) * wave,
    grazes
      ? 0.12 + nibble * 0.032
      : asleep
        ? 0.1 + breath
        : stalk
          ? shZ + 0.008 + wave * 0.006
          : shZ + (isPup ? 0.105 : 0.132) + wave * 0.014,
  ];
  const neckMid: Vec3 = [
    lerp(shoulder[0], head[0], 0.52),
    head[1] * 0.52,
    lerp(shoulder[2], head[2], 0.48) + (stalk ? -0.012 : 0.01),
  ];

  mesh.push(
    ...sculptTube(
      [shoulder, neckMid, [head[0] - 0.03, head[1], head[2] - 0.008]],
      [
        [bodyW * 0.82, bodyD * 0.86],
        [bodyW * 0.72, bodyD * 0.76],
        [0.062 * headScale, 0.068 * headScale],
      ],
      coatMat,
      10,
      'both',
    ),
    // Thick shaggy cream-silver wolf neck ruff collar!
    ...sculptEllipsoid(
      [neckMid[0] + 0.01, neckMid[1], neckMid[2] - 0.028],
      [0.088, bodyW * 1.14, bodyD * 0.82],
      creamBuffMat,
      7,
      11,
      [0, 0.25, 0],
    ),
    // Dorsal silver-charcoal shoulder hackle ruff
    ...sculptEllipsoid(
      [shoulder[0] - 0.02, 0, shoulder[2] + 0.032],
      [0.105, bodyW * 1.02, 0.062],
      coatMat,
      7,
      10,
    ),
  );

  // Sculpted noble lupine head: angular skull, flared cheek ruffs, tapered snout, dark nose, amber eyes, pointed dark-rimmed ears!
  const hL = 0.094 * headScale;
  const hW = 0.072 * headScale;
  const hH = 0.074 * headScale;
  const jawDrop = asleep ? 0 : nibble * 0.024 + (play ? Math.max(0, wave) * 0.022 : 0);
  const snoutLen = isPup ? 0.088 : 0.118;
  const snoutMid: Vec3 = [head[0] + snoutLen * 0.54, head[1], head[2] - hH * 0.2];
  const snoutTip: Vec3 = [head[0] + snoutLen, head[1], head[2] - hH * 0.28];

  mesh.push(
    // Skull cranium
    ...sculptEllipsoid(head, [hL, hW, hH], coatMat, 8, 12),
    // Sleek sculpted tufted cheek ruffs sweeping backward from jawline!
    ...sculptEllipsoid(
      [head[0] - hL * 0.22, head[1] - hW * 0.76, head[2] - hH * 0.2],
      [hL * 0.62, hW * 0.44, hH * 0.48],
      creamBuffMat,
      6,
      10,
      [0.18, 0.14, -0.4],
    ),
    ...sculptEllipsoid(
      [head[0] - hL * 0.22, head[1] + hW * 0.76, head[2] - hH * 0.2],
      [hL * 0.62, hW * 0.44, hH * 0.48],
      creamBuffMat,
      6,
      10,
      [-0.18, 0.14, 0.4],
    ),
    // Tapered canine snout (upper nasal bridge + pale cheeks/lips)
    ...sculptTube(
      [[head[0] + hL * 0.28, head[1], head[2] - hH * 0.08], snoutMid, snoutTip],
      [
        [hW * 0.58, hH * 0.54],
        [hW * 0.4, hH * 0.38],
        [hW * 0.26, hH * 0.24],
      ],
      coatMat,
      10,
      'both',
    ),
    // Pale cream upper lip/whisker pads & lower jaw
    ...sculptEllipsoid(
      [snoutMid[0] + 0.01, snoutMid[1], snoutMid[2] - hH * 0.22],
      [snoutLen * 0.42, hW * 0.42, hH * 0.24],
      creamBuffMat,
      5,
      9,
    ),
    ...sculptEllipsoid(
      [snoutMid[0] + 0.008, snoutMid[1], snoutMid[2] - hH * 0.36 - jawDrop],
      [snoutLen * 0.4, hW * 0.32, hH * 0.18],
      creamBuffMat,
      5,
      8,
    ),
    // Glossy jet-black canine nose
    ...sculptEllipsoid(
      [snoutTip[0] + 0.014, snoutTip[1], snoutTip[2] + 0.006],
      [0.015 * headScale, 0.018 * headScale, 0.013 * headScale],
      NOSE_BLACK,
      4,
      7,
    ),
  );

  // Piercing amber wolf eyes + tall pointed alert dark-rimmed ears!
  for (const side of SIDES) {
    if (!asleep && !(pose === 'idle' && frame === 4)) {
      addEye(
        mesh,
        [head[0] + hL * 0.46, head[1] + side * hW * 0.72, head[2] + hH * 0.24],
        [0.014 * headScale, 0.01 * headScale, 0.013 * headScale],
        side,
        EYE_AMBER,
        true,
      );
    }
    const earLen = isPup ? 0.088 : 0.086;
    const eBase: Vec3 = [head[0] - hL * 0.2, head[1] + side * hW * 0.62, head[2] + hH * 0.64];
    const eTip: Vec3 = [
      eBase[0] + (stalk ? 0.016 : -0.012),
      eBase[1] + side * (asleep ? 0.042 : 0.022),
      eBase[2] + earLen * (asleep ? 0.48 : 1.0) + wave * 0.006,
    ];
    mesh.push(...sculptCuppedEar(eBase, eTip, side, 0.032, 0.009, earOuterMat, creamBuffMat));
  }

  // 4 Lean athletic digitigrade wolf legs (silver-grey shoulders -> warm cream-buff lower legs -> neat dark-padded paws)
  for (const side of SIDES) {
    for (const end of SIDES) {
      const phase = (side > 0 ? 0.5 : 0) + (end > 0 ? 0.25 : 0);
      const strideLen = legH * (play ? 1.1 : stalk ? 0.78 : 0.88);
      const step = m.stride
        ? stepFoot(m.cycle, phase, strideLen, legH * (play ? 0.34 : stalk ? 0.16 : 0.26))
        : { x: 0, lift: 0 };
      const hip: Vec3 = [
        end * bodyLen * (end > 0 ? 0.58 : 0.64),
        side * bodyW * 0.62,
        (end > 0 ? shZ : rumpZ) - bodyD * 0.28,
      ];
      const foot: Vec3 = [
        hip[0] + (asleep ? -end * bodyLen * 0.26 : step.x) + (play && end > 0 ? 0.08 : 0),
        hip[1] + (asleep ? side * bodyW * 0.55 : 0),
        0.016 + step.lift,
      ];
      addQuadrupedLeg(mesh, {
        hip,
        foot,
        end,
        side,
        asleep,
        lift: step.lift,
        upperR: isPup ? 0.042 : 0.046,
        midR: isPup ? 0.027 : 0.028,
        ankleR: isPup ? 0.021 : 0.021,
        matUpper: coatMat,
        matLower: legBuffMat,
        pawMat: creamBuffMat,
        pawScale: [1.52, 1.18, 0.72],
      });
    }
  }

  // Full bushy dark-tipped wolf tail! (Straight horizontal in stalk, lifted wagging in play, wrapped snugly in sleep!)
  const tRoot: Vec3 = [-bodyLen * 0.92, 0, rumpZ + bodyD * 0.18];
  const tSway = wave * (play ? 0.12 : stalk ? 0.025 : 0.055);
  const tPts: Vec3[] = asleep
    ? [
        tRoot,
        [-bodyLen * 0.96, bodyW * 1.1, 0.09],
        [-bodyLen * 0.45, bodyW * 1.48, 0.075],
        [bodyLen * 0.12, bodyW * 1.25, 0.072],
      ]
    : stalk
      ? [
          tRoot,
          [tRoot[0] - 0.1, tSway * 0.4, tRoot[2] - 0.01],
          [tRoot[0] - 0.2, tSway * 0.8, tRoot[2] - 0.022],
          [tRoot[0] - 0.28, tSway, tRoot[2] - 0.015],
        ]
      : play
        ? [
            tRoot,
            [tRoot[0] - 0.08, tSway * 0.45, tRoot[2] + 0.06],
            [tRoot[0] - 0.17, tSway * 0.85, tRoot[2] + 0.13],
            [tRoot[0] - 0.24, tSway * 1.15, tRoot[2] + 0.17],
          ]
        : [
            tRoot,
            [tRoot[0] - 0.08, tSway * 0.35, tRoot[2] - 0.04],
            [tRoot[0] - 0.16, tSway * 0.75, Math.max(0.06, tRoot[2] - 0.12)],
            [tRoot[0] - 0.24, tSway, Math.max(0.065, tRoot[2] - 0.15)],
          ];

  mesh.push(...sculptTube(tPts, [0.036, 0.056, 0.054, 0.022], tailMat, 10, 'both'));

  return mesh;
}

// ============================================================================
// 3. RED FOX — Slender agile silhouette, vibrant sunlit russet-orange coat,
//    crisp snow-white cheeks/chin/chest/belly, velvety jet-black stockings &
//    ear backs, sharp pointed ears, delicate tapered muzzle, and an iconic
//    plush oversized white-tipped bushy brush tail!
// ============================================================================
function buildRedFox(pose: AnimalPose, frame: number, variant: AnimalSpriteVariant): SculptMesh {
  const m = animalMotion(pose, frame);
  const { asleep, stalk, play, breath, wave, nibble } = m;
  const isKit = variant === 'juvenile';
  const grazes = pose === 'eat';

  const legH = isKit ? 0.135 : 0.158;
  const bodyLen = isKit ? 0.198 : 0.228;
  const bodyW = isKit ? 0.068 : 0.074;
  const bodyD = isKit ? 0.078 : 0.086;

  // Classic fox mousing crouch in stalk & springy fox pounce-hop in play!
  const frontDip = stalk ? legH * 0.38 : 0;
  const playArc = play ? Math.max(0, Math.sin(m.cycle * Math.PI)) * 0.072 : 0;
  const strideBob = m.stride ? Math.cos(m.cycle * TAU * 2) * 0.01 : 0;
  const bodyZ =
    (asleep ? bodyD * 0.44 : legH) + bodyD * 0.92 + breath - frontDip * 0.44 + playArc + strideBob;

  // Vibrant sunlit russet-orange coat with golden-ginger dorsal glow & crisp snow-white belly!
  const sunlitCopper: Rgb = [238, 126, 46];
  const russetRich: Rgb = isKit ? [214, 98, 42] : [216, 86, 30];
  const deepRusset: Rgb = [174, 58, 22];
  const snowWhite: Rgb = [250, 248, 242];
  const velvetBlack: Rgb = [30, 28, 34];

  const foxCoatMat: SculptMaterial = {
    base: russetRich,
    fallback: PAL_ORANGE,
    rim: 0.4,
    grain: 5.5,
    rgbShader(p, n) {
      const fur = valueNoise3(p[0] * 34, p[1] * 42, p[2] * 38, 29) * 0.07;
      const dorsal = smoothstep(0.18, 0.85, n[2]);
      const rumpTint = smoothstep(-bodyLen * 0.2, -bodyLen * 0.85, p[0]);
      // Crisp snow-white chest & underbelly boundary
      const bellyMix =
        smoothstep(bodyZ - bodyD * 0.08, bodyZ - bodyD * 0.56, p[2]) *
        smoothstep(0.24, -0.35, n[2]);
      let col = mixRgb(russetRich, sunlitCopper, dorsal * 0.72);
      col = mixRgb(col, deepRusset, rumpTint * 0.26);
      col = mixRgb(col, snowWhite, clamp(bellyMix * 0.96, 0, 1));
      return shadeRgb(col, 1 + fur);
    },
  };

  const snowWhiteMat: SculptMaterial = {
    base: snowWhite,
    fallback: PAL_WHITE,
    rim: 0.32,
    grain: 4,
  };

  const blackStockingMat: SculptMaterial = {
    base: velvetBlack,
    fallback: PAL_GLOOM,
    spec: 0.14,
    specPower: 18,
    rim: 0.28,
    grain: 3.5,
  };

  const mesh: SculptMesh = [];

  // Slender agile vulpine torso
  const shZ = bodyZ + bodyD * 0.12 - frontDip * 0.52;
  const rumpZ = bodyZ + bodyD * 0.1;

  mesh.push(
    ...sculptTorsoLoft(
      [
        {
          center: [-bodyLen * 0.95, 0, rumpZ - 0.008],
          ry: bodyW * 0.68,
          rzTop: bodyD * 0.74,
          rzBot: bodyD * 0.54,
        },
        {
          center: [-bodyLen * 0.5, 0, rumpZ + 0.01],
          ry: bodyW * 0.92,
          rzTop: bodyD * 0.92,
          rzBot: bodyD * 0.68,
        },
        {
          center: [-bodyLen * 0.05, 0, bodyZ + 0.01],
          ry: bodyW * 0.8,
          rzTop: bodyD * 0.82,
          rzBot: bodyD * 0.58,
        },
        {
          center: [bodyLen * 0.48, 0, shZ],
          ry: bodyW * 0.96,
          rzTop: bodyD * 0.94,
          rzBot: bodyD * 0.96,
        },
        {
          center: [bodyLen * 0.85, 0, shZ - 0.006],
          ry: bodyW * 0.78,
          rzTop: bodyD * 0.8,
          rzBot: bodyD * 0.82,
        },
      ],
      foxCoatMat,
      14,
      0.032,
      0.03,
    ),
    // Crisp snow-white chest bib & belly fur!
    ...sculptEllipsoid(
      [bodyLen * 0.56, 0, shZ - bodyD * 0.54],
      [bodyLen * 0.34, bodyW * 0.68, bodyD * 0.44],
      snowWhiteMat,
      6,
      10,
    ),
  );

  // Graceful slender neck with snowy-white throat bib
  const shoulder: Vec3 = [bodyLen * 0.64, 0, shZ + bodyD * 0.12];
  const headScale = isKit ? 1.16 : 1.0;
  const head: Vec3 = [
    bodyLen * (grazes ? 1.24 : asleep ? 0.54 : stalk ? 1.24 : 1.04) + (play ? 0.02 : 0),
    asleep ? bodyW * 1.08 : (play ? 0.042 : 0.012) * wave,
    grazes
      ? 0.092 + nibble * 0.028
      : asleep
        ? 0.078 + breath
        : stalk
          ? shZ + 0.008 + wave * 0.005
          : shZ + (isKit ? 0.086 : 0.104) + wave * 0.012,
  ];
  const neckMid: Vec3 = [
    lerp(shoulder[0], head[0], 0.5),
    head[1] * 0.52,
    lerp(shoulder[2], head[2], 0.48),
  ];

  mesh.push(
    ...sculptTube(
      [shoulder, neckMid, [head[0] - 0.022, head[1], head[2] - 0.006]],
      [
        [bodyW * 0.72, bodyD * 0.76],
        [bodyW * 0.62, bodyD * 0.64],
        [0.048 * headScale, 0.052 * headScale],
      ],
      foxCoatMat,
      10,
      'both',
    ),
    // Crisp white throat bib
    ...sculptEllipsoid(
      [neckMid[0] + 0.014, neckMid[1], neckMid[2] - 0.024],
      [0.052, bodyW * 0.64, 0.046],
      snowWhiteMat,
      6,
      10,
    ),
  );

  // Delicate wedge-shaped vulpine head: vibrant russet crown, crisp snow-white cheeks & chin, fine tapered snout!
  const hL = 0.074 * headScale;
  const hW = 0.058 * headScale;
  const hH = 0.058 * headScale;
  const jawDrop = asleep ? 0 : nibble * 0.02 + (play ? Math.max(0, wave) * 0.016 : 0);
  const snoutLen = isKit ? 0.074 : 0.098;
  const snoutMid: Vec3 = [head[0] + snoutLen * 0.52, head[1], head[2] - hH * 0.18];
  const snoutTip: Vec3 = [head[0] + snoutLen, head[1], head[2] - hH * 0.24];

  const foxHeadMat: SculptMaterial = {
    base: russetRich,
    fallback: PAL_ORANGE,
    rim: 0.38,
    grain: 4.5,
    rgbShader(p, n) {
      // Crisp white cheeks & lower jaw boundary right below the eye line!
      const whiteCheek =
        smoothstep(head[2] - hH * 0.02, head[2] - hH * 0.34, p[2]) *
        smoothstep(0.25, -0.35, n[2] - 0.18);
      const topGlow = smoothstep(0.2, 0.85, n[2]);
      let col = mixRgb(russetRich, sunlitCopper, topGlow * 0.6);
      col = mixRgb(col, snowWhite, clamp(whiteCheek * 0.98, 0, 1));
      return col;
    },
  };

  mesh.push(
    // Sleek fox skull
    ...sculptEllipsoid(head, [hL, hW, hH], foxHeadMat, 8, 12),
    // Crisp snow-white flared cheek tufts (unmistakable fox face triangle!)
    ...sculptEllipsoid(
      [head[0] - hL * 0.06, head[1] - hW * 0.86, head[2] - hH * 0.24],
      [hL * 0.56, hW * 0.62, hH * 0.46],
      snowWhiteMat,
      6,
      9,
    ),
    ...sculptEllipsoid(
      [head[0] - hL * 0.06, head[1] + hW * 0.86, head[2] - hH * 0.24],
      [hL * 0.56, hW * 0.62, hH * 0.46],
      snowWhiteMat,
      6,
      9,
    ),
    // Delicate sharply tapered vulpine muzzle
    ...sculptTube(
      [[head[0] + hL * 0.24, head[1], head[2] - hH * 0.06], snoutMid, snoutTip],
      [
        [hW * 0.5, hH * 0.46],
        [hW * 0.32, hH * 0.3],
        [hW * 0.18, hH * 0.17],
      ],
      foxHeadMat,
      9,
      'both',
    ),
    // Snow-white lower jaw & chin
    ...sculptEllipsoid(
      [snoutMid[0] + 0.005, snoutMid[1], snoutMid[2] - hH * 0.26 - jawDrop],
      [snoutLen * 0.42, hW * 0.32, hH * 0.17],
      snowWhiteMat,
      5,
      8,
    ),
    // Delicate jet-black button nose
    ...sculptEllipsoid(
      [snoutTip[0] + 0.01, snoutTip[1], snoutTip[2] + 0.004],
      [0.011 * headScale, 0.013 * headScale, 0.01 * headScale],
      NOSE_BLACK,
      4,
      7,
    ),
  );

  // Oversized sharp pointed triangular fox ears (velvety jet-black ear backs + snow-white inner cups!) + bright amber eyes
  for (const side of SIDES) {
    if (!asleep && !(pose === 'idle' && frame === 4)) {
      addEye(
        mesh,
        [head[0] + hL * 0.46, head[1] + side * hW * 0.72, head[2] + hH * 0.2],
        [0.012 * headScale, 0.009 * headScale, 0.011 * headScale],
        side,
        EYE_AMBER,
        true,
      );
    }
    const earLen = isKit ? 0.098 : 0.096;
    const eBase: Vec3 = [head[0] - hL * 0.16, head[1] + side * hW * 0.56, head[2] + hH * 0.6];
    const eTip: Vec3 = [
      eBase[0] + (stalk ? 0.018 : -0.008),
      eBase[1] + side * (asleep ? 0.042 : 0.026),
      eBase[2] + earLen * (asleep ? 0.48 : 1.0) + wave * 0.007,
    ];
    mesh.push(...sculptCuppedEar(eBase, eTip, side, 0.032, 0.008, blackStockingMat, snowWhiteMat));
  }

  // 4 Slender agile legs with crisp velvety jet-black stockings on lower legs & dainty paws!
  for (const side of SIDES) {
    for (const end of SIDES) {
      const phase = (side > 0 ? 0.5 : 0) + (end > 0 ? 0.25 : 0);
      const strideLen = legH * (play ? 1.12 : stalk ? 0.78 : 0.9);
      const step = m.stride
        ? stepFoot(m.cycle, phase, strideLen, legH * (play ? 0.38 : stalk ? 0.18 : 0.28))
        : { x: 0, lift: 0 };
      const hip: Vec3 = [
        end * bodyLen * (end > 0 ? 0.58 : 0.64),
        side * bodyW * 0.62,
        (end > 0 ? shZ : rumpZ) - bodyD * 0.24,
      ];
      const foot: Vec3 = [
        hip[0] + (asleep ? -end * bodyLen * 0.24 : step.x),
        hip[1] + (asleep ? side * bodyW * 0.5 : 0),
        0.013 + step.lift + (play ? playArc * 0.55 : 0),
      ];
      addQuadrupedLeg(mesh, {
        hip,
        foot,
        end,
        side,
        asleep,
        lift: step.lift,
        upperR: isKit ? 0.031 : 0.033,
        midR: isKit ? 0.02 : 0.02,
        ankleR: isKit ? 0.015 : 0.015,
        matUpper: foxCoatMat,
        matLower: blackStockingMat,
        pawMat: blackStockingMat,
        pawScale: [1.45, 1.15, 0.72],
      });
    }
  }

  // ICONIC PLUSH OVERSIZED WHITE-TIPPED BUSHY FOX TAIL!
  const tRoot: Vec3 = [-bodyLen * 0.9, 0, rumpZ + bodyD * 0.16];
  const tSway = wave * (play ? 0.14 : stalk ? 0.03 : 0.065);
  const tailPts: Vec3[] = asleep
    ? [
        tRoot,
        [-bodyLen * 0.92, bodyW * 1.35, 0.072],
        [-bodyLen * 0.28, bodyW * 1.72, 0.068],
        [bodyLen * 0.35, bodyW * 1.48, 0.064],
        [bodyLen * 0.72, bodyW * 0.92, 0.066],
      ]
    : stalk
      ? [
          tRoot,
          [tRoot[0] - 0.09, tSway * 0.35, tRoot[2] + 0.005],
          [tRoot[0] - 0.19, tSway * 0.7, tRoot[2] - 0.005],
          [tRoot[0] - 0.29, tSway, tRoot[2] - 0.012],
          [tRoot[0] - 0.37, tSway * 1.15, tRoot[2] - 0.006],
        ]
      : [
          tRoot,
          [tRoot[0] - 0.085, tSway * 0.35, tRoot[2] - 0.015 + (play ? 0.04 : 0)],
          [tRoot[0] - 0.18, tSway * 0.7, Math.max(0.065, tRoot[2] - 0.045) + (play ? 0.065 : 0)],
          [tRoot[0] - 0.28, tSway * 0.95, Math.max(0.07, tRoot[2] - 0.035) + (play ? 0.085 : 0)],
          [tRoot[0] - 0.36, tSway * 1.15, Math.max(0.08, tRoot[2] - 0.01) + (play ? 0.105 : 0)],
        ];

  const tipStart = tailPts[3]!;
  const tipEnd = tailPts[4]!;
  const tailDir = normalize(
    tipEnd[0] - tailPts[0]![0],
    tipEnd[1] - tailPts[0]![1],
    tipEnd[2] - tailPts[0]![2],
  );
  const tipThreshold =
    (tipStart[0] - tailPts[0]![0]) * tailDir[0] +
    (tipStart[1] - tailPts[0]![1]) * tailDir[1] +
    (tipStart[2] - tailPts[0]![2]) * tailDir[2];

  const foxTailMat: SculptMaterial = {
    base: russetRich,
    fallback: PAL_ORANGE,
    rim: 0.42,
    grain: 7,
    rgbShader(p, n) {
      const along =
        (p[0] - tailPts[0]![0]) * tailDir[0] +
        (p[1] - tailPts[0]![1]) * tailDir[1] +
        (p[2] - tailPts[0]![2]) * tailDir[2];
      const fluff = valueNoise3(p[0] * 34, p[1] * 36, p[2] * 34, 61);
      // Crisp gleaming snow-white brush tip on the final third!
      const whiteTip = smoothstep(
        tipThreshold - 0.055,
        tipThreshold - 0.005,
        along + fluff * 0.018,
      );
      const topGlow = smoothstep(0.15, 0.85, n[2]);
      let col = mixRgb(russetRich, sunlitCopper, topGlow * 0.65);
      col = mixRgb(col, deepRusset, smoothstep(0.2, -0.7, n[2]) * 0.32);
      col = mixRgb(col, snowWhite, clamp(whiteTip, 0, 1));
      return shadeRgb(col, 1 + fluff * 0.08);
    },
  };

  mesh.push(...sculptTube(tailPts, [0.036, 0.068, 0.078, 0.062, 0.018], foxTailMat, 11, 'both'));

  return mesh;
}

// ============================================================================
// 4. SNOW LEOPARD — Lithe muscular mountain cat with broad snowshoe paws,
//    lush smoky pearl-grey/ivory coat covered in crisp organic charcoal rosettes
//    & spots, pale chest/belly, pale ice-green eyes, and an extraordinarily long,
//    thick, fluffy spotted balancing tail (including dramatic alpine stalk pose!).
// ============================================================================
function buildSnowLeopard(
  pose: AnimalPose,
  frame: number,
  variant: AnimalSpriteVariant,
): SculptMesh {
  const m = animalMotion(pose, frame);
  const { asleep, stalk, play, breath, wave, nibble } = m;
  const isCub = variant === 'juvenile';
  const grazes = pose === 'eat';

  const legH = isCub ? 0.165 : 0.184;
  const bodyLen = isCub ? 0.255 : 0.295;
  const bodyW = isCub ? 0.098 : 0.112;
  const bodyD = isCub ? 0.098 : 0.11;

  // Low sinuous alpine crouch in stalk, agile mountain leap in play!
  const frontDip = stalk ? legH * 0.42 : 0;
  const rearDip = stalk ? legH * 0.3 : 0;
  const playArc = play ? Math.max(0, Math.sin(m.cycle * Math.PI)) * 0.085 : 0;
  const strideBob = m.stride ? Math.cos(m.cycle * TAU * 2) * (stalk ? 0.006 : 0.012) : 0;
  const bodyZ =
    (asleep ? bodyD * 0.44 : legH) +
    bodyD * 0.94 +
    breath -
    (frontDip + rearDip) * 0.38 +
    playArc +
    strideBob;

  // Lush smoky pearl-grey / ivory coat with crisp organic charcoal rosettes & pale creamy-white belly!
  const pearlDorsal: Rgb = isCub ? [196, 198, 204] : [182, 186, 194];
  const ivoryFlank: Rgb = isCub ? [222, 220, 216] : [214, 212, 208];
  const paleBelly: Rgb = [248, 246, 242];
  const rosetteCharcoal: Rgb = [32, 35, 44];
  const rosetteInnerTaupe: Rgb = [142, 138, 134];

  const coatMat: SculptMaterial = {
    base: ivoryFlank,
    fallback: PAL_WHITE,
    rim: 0.38,
    grain: 5.5,
    rgbShader(p, n) {
      const bellyMix =
        smoothstep(bodyZ - bodyD * 0.04, bodyZ - bodyD * 0.72, p[2]) *
        smoothstep(0.28, -0.45, n[2]);
      const dorsalMix = smoothstep(0.2, 0.85, n[2]);
      const fur = valueNoise3(p[0] * 28, p[1] * 38, p[2] * 36, 17) * 0.05;

      let col = mixRgb(ivoryFlank, pearlDorsal, dorsalMix * 0.78);
      col = mixRgb(col, paleBelly, clamp(bellyMix * 0.95, 0, 1));

      // Crisp organic charcoal rosettes on back, flanks & shoulders (absent from snow-white belly!)
      const mask = 1 - smoothstep(0.35, 0.78, bellyMix);
      if (mask > 0.05) {
        const ros = snowLeopardRosette(p[0], p[1], p[2] - bodyZ, 12.2, 13.0);
        col = mixRgb(col, rosetteInnerTaupe, ros.center * 0.56 * mask);
        col = mixRgb(col, rosetteCharcoal, ros.ring * 0.96 * mask);
      }
      return shadeRgb(col, 1 + fur);
    },
  };

  const headSpotMat: SculptMaterial = {
    base: ivoryFlank,
    fallback: PAL_WHITE,
    rim: 0.36,
    grain: 4.5,
    rgbShader(p, n) {
      const chinWhite = smoothstep(0.2, -0.55, n[2]);
      let col = mixRgb(ivoryFlank, pearlDorsal, smoothstep(0.25, 0.85, n[2]) * 0.65);
      col = mixRgb(col, paleBelly, chinWhite * 0.88);
      // Smaller crisp solid charcoal spots on forehead, crown & cheeks
      const sp = snowLeopardRosette(p[0], p[1], p[2] - bodyZ, 17.5, 17.5);
      const mask = (1 - chinWhite * 0.85) * smoothstep(-0.1, 0.45, n[2] + 0.35);
      col = mixRgb(col, rosetteCharcoal, sp.solid * 0.86 * mask);
      return col;
    },
  };

  const legSpotMat: SculptMaterial = {
    base: ivoryFlank,
    fallback: PAL_WHITE,
    rim: 0.34,
    grain: 4.5,
    rgbShader(p) {
      const pawPale = smoothstep(0.06, 0.02, p[2]);
      let col = mixRgb(ivoryFlank, paleBelly, pawPale * 0.7);
      const sp = snowLeopardRosette(p[0], p[1], p[2], 16.5, 16.5);
      col = mixRgb(col, rosetteCharcoal, sp.solid * 0.82 * (1 - pawPale * 0.65));
      return col;
    },
  };

  const paleBellyMat: SculptMaterial = {
    base: paleBelly,
    fallback: PAL_WHITE,
    rim: 0.34,
    grain: 4,
  };

  const earOuterMat: SculptMaterial = {
    base: [52, 54, 62],
    fallback: PAL_SLATE,
    rim: 0.26,
    grain: 3.5,
  };

  const noseMat: SculptMaterial = {
    base: [86, 68, 72],
    fallback: PAL_SLATE,
    spec: 0.38,
    specPower: 26,
    rim: 0.2,
    grain: 2,
  };

  const mesh: SculptMesh = [];

  // Lithe muscular mountain cat torso with deep supple chest & sleek waist
  const shZ = bodyZ + bodyD * 0.14 - frontDip * 0.5;
  const rumpZ = bodyZ + bodyD * 0.08 - rearDip * 0.35;

  mesh.push(
    ...sculptTorsoLoft(
      [
        {
          center: [-bodyLen * 0.96, 0, rumpZ - 0.012],
          ry: bodyW * 0.72,
          rzTop: bodyD * 0.76,
          rzBot: bodyD * 0.58,
        },
        {
          center: [-bodyLen * 0.52, 0, rumpZ + 0.012],
          ry: bodyW * 0.96,
          rzTop: bodyD * 0.92,
          rzBot: bodyD * 0.72,
        },
        {
          center: [-bodyLen * 0.06, 0, bodyZ + 0.008],
          ry: bodyW * 0.84,
          rzTop: bodyD * 0.84,
          rzBot: bodyD * 0.62,
        },
        {
          center: [bodyLen * 0.46, 0, shZ],
          ry: bodyW * 1.04,
          rzTop: bodyD * 1.0,
          rzBot: bodyD * 0.96,
        },
        {
          center: [bodyLen * 0.84, 0, shZ - 0.008],
          ry: bodyW * 0.88,
          rzTop: bodyD * 0.86,
          rzBot: bodyD * 0.82,
        },
      ],
      coatMat,
      14,
      0.042,
      0.038,
    ),
    // Plush snowy-ivory chest brisket
    ...sculptEllipsoid(
      [bodyLen * 0.54, 0, shZ - bodyD * 0.55],
      [bodyLen * 0.32, bodyW * 0.72, bodyD * 0.44],
      paleBellyMat,
      6,
      10,
    ),
  );

  // Muscular compact feline neck
  const shoulder: Vec3 = [bodyLen * 0.62, 0, shZ + bodyD * 0.12];
  const headScale = isCub ? 1.16 : 1.0;
  const head: Vec3 = [
    bodyLen * (grazes ? 1.2 : asleep ? 0.68 : stalk ? 1.2 : 1.02) + (play ? 0.025 : 0),
    asleep ? bodyW * 0.86 : (play ? 0.048 : 0.014) * wave,
    grazes
      ? 0.115 + nibble * 0.032
      : asleep
        ? 0.102 + breath
        : stalk
          ? shZ - 0.022 + wave * 0.006
          : shZ + (isCub ? 0.095 : 0.108) + wave * 0.012,
  ];
  const neckMid: Vec3 = [
    lerp(shoulder[0], head[0], 0.5),
    head[1] * 0.52,
    lerp(shoulder[2], head[2], 0.48),
  ];

  mesh.push(
    ...sculptTube(
      [shoulder, neckMid, [head[0] - 0.028, head[1], head[2] - 0.006]],
      [
        [bodyW * 0.76, bodyD * 0.82],
        [bodyW * 0.68, bodyD * 0.74],
        [0.066 * headScale, 0.068 * headScale],
      ],
      coatMat,
      10,
      'both',
    ),
  );

  // Classic snow leopard wide domed mountain-cat skull, short broad muzzle, pale ice-green eyes, small rounded ears!
  const hL = 0.088 * headScale;
  const hW = 0.084 * headScale;
  const hH = 0.082 * headScale;
  const jawDrop = asleep ? 0 : nibble * 0.024 + (play ? Math.max(0, wave) * 0.02 : 0);
  const muzzle: Vec3 = [head[0] + hL * 0.76, head[1], head[2] - hH * 0.22];

  mesh.push(
    // Wide high-domed alpine feline skull
    ...sculptEllipsoid(head, [hL, hW, hH], headSpotMat, 9, 12),
    // Distinct high rounded forehead dome
    ...sculptEllipsoid(
      [head[0] + hL * 0.3, head[1], head[2] + hH * 0.42],
      [hL * 0.6, hW * 0.72, hH * 0.46],
      headSpotMat,
      6,
      10,
    ),
    // Plump pale whisker/cheek pads
    ...sculptEllipsoid(
      [muzzle[0] - 0.008, muzzle[1] - hW * 0.38, muzzle[2] - 0.008],
      [hL * 0.44, hW * 0.42, hH * 0.36],
      paleBellyMat,
      5,
      8,
    ),
    ...sculptEllipsoid(
      [muzzle[0] - 0.008, muzzle[1] + hW * 0.38, muzzle[2] - 0.008],
      [hL * 0.44, hW * 0.42, hH * 0.36],
      paleBellyMat,
      5,
      8,
    ),
    // Short broad nasal bridge
    ...sculptEllipsoid(
      [muzzle[0], muzzle[1], muzzle[2] + 0.006],
      [hL * 0.46, hW * 0.44, hH * 0.36],
      headSpotMat,
      6,
      9,
    ),
    // Pale cream chin & lower jaw
    ...sculptEllipsoid(
      [muzzle[0] - 0.005, muzzle[1], muzzle[2] - hH * 0.36 - jawDrop],
      [hL * 0.42, hW * 0.38, hH * 0.22],
      paleBellyMat,
      5,
      8,
    ),
    // Subtle dark-rose feline nose
    ...sculptEllipsoid(
      [muzzle[0] + hL * 0.4, muzzle[1], muzzle[2] + 0.012],
      [0.013 * headScale, 0.019 * headScale, 0.012 * headScale],
      noseMat,
      4,
      7,
    ),
  );

  // Pale ice-green eyes with dark feline eyeliner + small rounded furry ears!
  for (const side of SIDES) {
    if (!asleep && !(pose === 'idle' && frame === 4)) {
      addEye(
        mesh,
        [head[0] + hL * 0.58, head[1] + side * hW * 0.64, head[2] + hH * 0.22],
        [0.016 * headScale, 0.012 * headScale, 0.016 * headScale],
        side,
        EYE_ICE_GREEN,
        true,
      );
    }
    const earPos: Vec3 = [
      head[0] - hL * 0.26,
      head[1] + side * hW * 0.72,
      head[2] + hH * 0.78 + wave * 0.005,
    ];
    // Compact rounded snow-leopard ears with charcoal outer rim & fluffy pale inner tuft
    mesh.push(
      ...sculptEllipsoid(
        earPos,
        [0.022 * headScale, 0.03 * headScale, 0.028 * headScale],
        earOuterMat,
        6,
        9,
        [side * 0.25, -0.1, 0],
      ),
      ...sculptEllipsoid(
        [earPos[0] + 0.01, earPos[1] + side * 0.004, earPos[2] - 0.002],
        [0.013 * headScale, 0.018 * headScale, 0.017 * headScale],
        paleBellyMat,
        5,
        8,
      ),
    );
  }

  // 4 Muscular alpine legs with extraordinarily broad plush snowshoe paws!
  for (const side of SIDES) {
    for (const end of SIDES) {
      const phase = (side > 0 ? 0.5 : 0) + (end > 0 ? 0.25 : 0);
      const strideLen = legH * (play ? 1.15 : stalk ? 0.8 : 0.88);
      const step = m.stride
        ? stepFoot(m.cycle, phase, strideLen, legH * (play ? 0.36 : stalk ? 0.16 : 0.24))
        : { x: 0, lift: 0 };
      const hip: Vec3 = [
        end * bodyLen * (end > 0 ? 0.58 : 0.64),
        side * bodyW * 0.64,
        (end > 0 ? shZ : rumpZ) - bodyD * 0.24,
      ];
      const foot: Vec3 = [
        hip[0] + (asleep ? -end * bodyLen * 0.24 : step.x),
        hip[1] + (asleep ? side * bodyW * 0.48 : 0),
        0.018 + step.lift + (play ? playArc * 0.55 : 0),
      ];
      addQuadrupedLeg(mesh, {
        hip,
        foot,
        end,
        side,
        asleep,
        lift: step.lift,
        upperR: isCub ? 0.048 : 0.054,
        midR: isCub ? 0.036 : 0.038,
        ankleR: isCub ? 0.029 : 0.031,
        matUpper: coatMat,
        matLower: legSpotMat,
        pawMat: paleBellyMat,
        pawScale: [1.72, 1.5, 0.78], // Broad iconic alpine snowshoe paws!
      });
    }
  }

  // EXTRAORDINARILY LONG, THICK, FLUFFY SPOTTED BALANCING TAIL!
  const tRoot: Vec3 = [-bodyLen * 0.9, 0, rumpZ + bodyD * 0.14];
  const tSway = wave * (play ? 0.16 : stalk ? 0.04 : 0.085);
  const tailPts: Vec3[] = asleep
    ? [
        // Snow leopard wraps its legendary thick tail snugly around its body & nose like a scarf!
        tRoot,
        [-bodyLen * 0.95, bodyW * 1.25, 0.09],
        [-bodyLen * 0.3, bodyW * 1.62, 0.082],
        [bodyLen * 0.35, bodyW * 1.5, 0.078],
        [bodyLen * 0.82, bodyW * 0.98, 0.082],
      ]
    : stalk
      ? [
          // Long sinuous balancing tail stretched straight back with subtle twitching curl at tip!
          tRoot,
          [tRoot[0] - 0.11, tSway * 0.3, tRoot[2] - 0.03],
          [tRoot[0] - 0.23, tSway * 0.6, Math.max(0.068, tRoot[2] - 0.065)],
          [tRoot[0] - 0.35, tSway * 0.9, Math.max(0.068, tRoot[2] - 0.07)],
          [tRoot[0] - 0.45, tSway * 1.25, Math.max(0.078, tRoot[2] - 0.045)],
        ]
      : [
          // Graceful sweeping S-curved plush balancing tail (thick & luxurious all the way to the tip!)
          tRoot,
          [tRoot[0] - 0.11, tSway * 0.35, tRoot[2] - 0.04 + (play ? 0.05 : 0)],
          [tRoot[0] - 0.23, tSway * 0.75, Math.max(0.075, tRoot[2] - 0.1) + (play ? 0.08 : 0)],
          [tRoot[0] - 0.35, tSway * 1.05, Math.max(0.085, tRoot[2] - 0.08) + (play ? 0.12 : 0)],
          [tRoot[0] - 0.44, tSway * 1.25, Math.max(0.12, tRoot[2] - 0.01) + (play ? 0.17 : 0)],
        ];

  const tailTipX = tailPts[4]![0];
  const tailMat: SculptMaterial = {
    base: ivoryFlank,
    fallback: PAL_WHITE,
    rim: 0.4,
    grain: 6.5,
    rgbShader(p, n) {
      const fluff = valueNoise3(p[0] * 30, p[1] * 34, p[2] * 32, 73) * 0.06;
      const under = smoothstep(0.15, -0.65, n[2]);
      let col = mixRgb(ivoryFlank, pearlDorsal, smoothstep(0.2, 0.85, n[2]) * 0.6);
      col = mixRgb(col, paleBelly, under * 0.78);
      // Bold thick charcoal rings/bands along the plush tail + rich charcoal tail tip!
      const bandWave = Math.cos(p[0] * 48 + valueNoise3(p[0] * 14, p[1] * 14, p[2] * 14, 97) * 1.2);
      const band = smoothstep(0.28, 0.72, bandWave) * (1 - under * 0.7);
      const tipDist = Math.hypot(p[0] - tailTipX, p[1] - tailPts[4]![1]);
      const darkTip = 1 - smoothstep(0.03, 0.085, tipDist);
      col = mixRgb(col, rosetteCharcoal, clamp(Math.max(band * 0.88, darkTip * 0.92), 0, 0.94));
      return shadeRgb(col, 1 + fluff);
    },
  };

  mesh.push(...sculptTube(tailPts, [0.044, 0.052, 0.056, 0.054, 0.036], tailMat, 11, 'both'));

  return mesh;
}

// ============================================================================
// 5. OSTRICH — Sexually dimorphic (`SPECIES_WITH_FEMALE_ART`):
//    - Male (`adult`): Glossy jet-black layered body plumage with crisp pure-white
//      wing & cascading tail plumes, white collar ring, rosy pinkish-tan neck/thighs!
//    - Female (`female`): Warm soft greyish-brown plumage with pale cream-taupe
//      wing & tail plumes, pale tan neck/thighs!
//    - Chick (`juvenile`): Fluffy dappled buff-tan chick down, big expressive eyes!
//    Graceful S-curved neck, expressive small head with large dark eyes & flat beak,
//    long muscular bare thighs & iconic two-toed striding feet!
// ============================================================================
function buildOstrich(pose: AnimalPose, frame: number, variant: AnimalSpriteVariant): SculptMesh {
  const m = animalMotion(pose, frame);
  const { asleep, stalk, play, breath, wave, nibble } = m;
  const isMale = variant === 'adult';
  const isFemale = variant === 'female';
  const isChick = variant === 'juvenile';
  const pecks = pose === 'eat';

  const legH = isChick ? 0.34 : 0.445;
  const bodyLen = isChick ? 0.21 : 0.245;
  const bodyW = isChick ? 0.125 : 0.142;
  const bodyD = isChick ? 0.128 : 0.146;

  const strideBob = m.stride ? Math.cos(m.cycle * TAU * 2) * 0.016 : 0;
  const playBounce = play ? Math.abs(Math.sin(m.cycle * Math.PI)) * 0.046 : 0;
  const bodyZ =
    (asleep ? bodyD * 0.92 : legH + bodyD * 0.16) +
    breath -
    (stalk ? 0.085 : 0) +
    playBounce +
    strideBob;
  const swayY = (m.stride ? wave : wave * 0.35) * 0.022;

  // Sexual dimorphism palettes!
  const maleBlack: Rgb = [28, 30, 38];
  const maleSheen: Rgb = [48, 54, 68];
  const femaleTaupeDark: Rgb = [126, 112, 96];
  const femaleTaupeLight: Rgb = [164, 150, 132];
  const chickBuff: Rgb = [188, 166, 130];
  const chickStripe: Rgb = [118, 92, 66];

  const bodyPlumageMat: SculptMaterial = isMale
    ? {
        base: maleBlack,
        fallback: PAL_GLOOM,
        spec: 0.26,
        specPower: 22,
        rim: 0.4,
        grain: 5.5,
        rgbShader(p, n) {
          // Layered glossy feather barbs with cool blue-black highlight sheen!
          const feather = valueNoise3(p[0] * 30, p[1] * 48, p[2] * 42, 41);
          const sheen = smoothstep(0.25, 0.88, n[2]);
          return shadeRgb(mixRgb(maleBlack, maleSheen, sheen * 0.65), 1 + feather * 0.11);
        },
      }
    : isFemale
      ? {
          base: femaleTaupeLight,
          fallback: PAL_STONE,
          rim: 0.34,
          grain: 6,
          rgbShader(p, n) {
            const feather = valueNoise3(p[0] * 28, p[1] * 44, p[2] * 38, 41);
            const dorsal = smoothstep(0.15, 0.85, n[2]);
            let col = mixRgb(femaleTaupeLight, femaleTaupeDark, dorsal * 0.65);
            col = mixRgb(col, [188, 178, 160], smoothstep(0.1, -0.65, n[2]) * 0.45);
            return shadeRgb(col, 1 + feather * 0.09);
          },
        }
      : {
          base: chickBuff,
          fallback: PAL_TIMBER,
          rim: 0.36,
          grain: 7.5,
          rgbShader(p) {
            // Fluffy mottled/dappled sandy ostrich chick plumage
            const mottle = valueNoise3(p[0] * 22, p[1] * 34, p[2] * 26, 59);
            return mixRgb(chickBuff, chickStripe, smoothstep(0.12, 0.58, mottle) * 0.72);
          },
        };

  const plumeMat: SculptMaterial = isMale
    ? {
        base: [248, 246, 240],
        fallback: PAL_WHITE,
        rim: 0.38,
        grain: 5,
        rgbShader(p) {
          const barb = valueNoise3(p[0] * 40, p[1] * 50, p[2] * 40, 77) * 0.05;
          return shadeRgb([248, 246, 240], 1 + barb);
        },
      }
    : isFemale
      ? {
          base: [204, 194, 176],
          fallback: PAL_IVORY,
          rim: 0.32,
          grain: 5.5,
        }
      : bodyPlumageMat;

  // Bare pinkish-tan neck & thighs (warmer rosy flush on breeding male, soft pale tan on female/chick)
  const skinBase: Rgb = isMale ? [224, 176, 158] : isFemale ? [208, 184, 162] : [214, 188, 156];
  const skinShadow: Rgb = isMale ? [196, 138, 124] : [178, 154, 134];
  const skinMat: SculptMaterial = {
    base: skinBase,
    fallback: PAL_SKIN,
    spec: 0.14,
    specPower: 14,
    rim: 0.3,
    grain: 3.5,
    rgbShader(p, n) {
      const f = valueNoise3(p[0] * 36, p[1] * 36, p[2] * 26, 23) * 0.05;
      const frontFlush = isMale ? smoothstep(0.25, 0.85, n[0]) * 0.42 : 0;
      return shadeRgb(mixRgb(skinBase, skinShadow, frontFlush), 1 + f);
    },
  };

  const beakMat: SculptMaterial = {
    base: isMale ? [232, 184, 146] : [214, 186, 148],
    fallback: PAL_TIMBER,
    spec: 0.32,
    specPower: 22,
    rim: 0.25,
    grain: 2,
  };

  const mesh: SculptMesh = [];

  // Plump rounded avian torso tilted gently upward toward chest
  mesh.push(
    ...sculptTorsoLoft(
      [
        {
          center: [-bodyLen * 0.92, swayY * 0.4, bodyZ - 0.015],
          ry: bodyW * 0.62,
          rzTop: bodyD * 0.66,
          rzBot: bodyD * 0.54,
        },
        {
          center: [-bodyLen * 0.42, swayY * 0.5, bodyZ + 0.012],
          ry: bodyW * 0.96,
          rzTop: bodyD * 0.96,
          rzBot: bodyD * 0.88,
        },
        {
          center: [bodyLen * 0.14, swayY * 0.5, bodyZ + 0.02],
          ry: bodyW * 1.0,
          rzTop: bodyD * 0.98,
          rzBot: bodyD * 0.94,
        },
        {
          center: [bodyLen * 0.72, swayY * 0.5, bodyZ + 0.012],
          ry: bodyW * 0.76,
          rzTop: bodyD * 0.78,
          rzBot: bodyD * 0.72,
        },
      ],
      bodyPlumageMat,
      15,
      0.042,
      0.04,
    ),
  );

  // Crisp fluffy white neck-base collar ring on adult Male (soft buff collar on Female)
  const neckBase: Vec3 = [bodyLen * 0.56, swayY * 0.55, bodyZ + bodyD * 0.48];
  if (!isChick) {
    mesh.push(
      ...sculptEllipsoid(
        [neckBase[0] + 0.008, neckBase[1], neckBase[2] + 0.018],
        [0.056, 0.056, 0.038],
        isMale ? plumeMat : bodyPlumageMat,
        6,
        10,
      ),
    );
  }

  // Graceful tall S-curved pale pinkish-tan neck!
  const neckH = isChick ? 0.25 : 0.43;
  const head: Vec3 = pecks
    ? [bodyLen * 1.55, swayY * 0.6, 0.115 - nibble * 0.048]
    : asleep
      ? [bodyLen * 0.32, bodyW * 0.88, bodyZ + 0.085 + breath]
      : stalk
        ? [bodyLen * 1.15, swayY, bodyZ + neckH * 0.68 + wave * 0.014]
        : [bodyLen * 0.68 + wave * 0.016, swayY * 1.15, bodyZ + neckH + wave * 0.02];

  const neckPts: Vec3[] = pecks
    ? [
        neckBase,
        [neckBase[0] + 0.12, swayY * 0.6, neckBase[2] + 0.04],
        [neckBase[0] + 0.21, swayY * 0.6, lerp(neckBase[2], head[2], 0.45) + 0.05],
        [head[0] - 0.05, head[1], head[2] + 0.06],
        head,
      ]
    : asleep
      ? [
          neckBase,
          [neckBase[0] + 0.07, bodyW * 0.45, neckBase[2] + 0.05],
          [neckBase[0] + 0.02, bodyW * 0.92, neckBase[2] + 0.04],
          head,
        ]
      : [
          neckBase,
          // Classic S-curve: sweeps forward from chest -> curves gracefully back -> rises straight up -> curves forward to head!
          [neckBase[0] + 0.072, lerp(neckBase[1], head[1], 0.25), lerp(neckBase[2], head[2], 0.22)],
          [neckBase[0] + 0.048, lerp(neckBase[1], head[1], 0.55), lerp(neckBase[2], head[2], 0.56)],
          [head[0] - 0.028, lerp(neckBase[1], head[1], 0.85), lerp(neckBase[2], head[2], 0.86)],
          head,
        ];

  const neckR = isChick ? 0.032 : 0.033;
  const neckRadii =
    neckPts.length === 4
      ? [neckR * 1.15, neckR * 0.88, neckR * 0.78, neckR * 0.72]
      : [neckR * 1.22, neckR * 0.94, neckR * 0.78, neckR * 0.72, neckR * 0.7];
  mesh.push(...sculptTube(neckPts, neckRadii, skinMat, 10, 'both'));

  // Small expressive ostrich head with downy crown tuft, large dark glossy eyes & flat pale beak!
  const hScale = isChick ? 1.18 : 1.0;
  const jawDrop = asleep ? 0 : nibble * 0.018 + (play ? Math.max(0, wave) * 0.014 : 0);
  const beakRoot: Vec3 = [head[0] + 0.038 * hScale, head[1], head[2] - 0.008];
  const beakTip: Vec3 = [beakRoot[0] + 0.072 * hScale, beakRoot[1], beakRoot[2] - 0.012];

  mesh.push(
    ...sculptEllipsoid(head, [0.058 * hScale, 0.042 * hScale, 0.044 * hScale], skinMat, 8, 12),
    // Soft downy crown cap on top of skull
    ...sculptEllipsoid(
      [head[0] - 0.005, head[1], head[2] + 0.024 * hScale],
      [0.044 * hScale, 0.034 * hScale, 0.024 * hScale],
      isMale ? { ...bodyPlumageMat, base: [64, 58, 56] } : bodyPlumageMat,
      5,
      9,
    ),
    // Broad flat upper ostrich bill
    ...sculptTube(
      [beakRoot, [lerp(beakRoot[0], beakTip[0], 0.55), beakRoot[1], beakRoot[2] - 0.005], beakTip],
      [
        [0.028 * hScale, 0.014 * hScale],
        [0.022 * hScale, 0.01 * hScale],
        [0.012 * hScale, 0.005 * hScale],
      ],
      beakMat,
      8,
      'both',
    ),
    // Lower mandible
    ...sculptTube(
      [
        [beakRoot[0], beakRoot[1], beakRoot[2] - 0.009],
        [beakTip[0] - 0.006, beakTip[1], beakTip[2] - 0.008 - jawDrop],
      ],
      [
        [0.023 * hScale, 0.009 * hScale],
        [0.01 * hScale, 0.004 * hScale],
      ],
      beakMat,
      7,
      'both',
    ),
  );

  // Large expressive glossy dark ostrich eyes!
  for (const side of SIDES) {
    if (!asleep && !(pose === 'idle' && frame === 4)) {
      addEye(
        mesh,
        [head[0] + 0.022 * hScale, head[1] + side * 0.037 * hScale, head[2] + 0.012 * hScale],
        [0.017 * hScale, 0.011 * hScale, 0.016 * hScale],
        side,
        EYE_DARK,
      );
    }
  }

  // Layered wing plumage (glossy jet-black upper coverts + crisp pure-white curled wing plume tips for Male;
  // warm greyish-brown over cream-buff for Female!) — fans out gracefully in play!
  for (const side of SIDES) {
    const wingRoot: Vec3 = [0.025, swayY * 0.5 + side * bodyW * 0.88, bodyZ + 0.032];
    const wingFlare = play
      ? 0.092 + Math.abs(wave) * 0.042
      : stalk
        ? 0.048
        : 0.022 + wave * side * 0.014;
    const wingLift = play ? 0.045 + Math.abs(wave) * 0.025 : stalk ? 0.015 : 0;

    // Upper layered covert plumage shield
    mesh.push(
      ...sculptEllipsoid(
        [
          wingRoot[0] - 0.055,
          wingRoot[1] + side * (0.018 + wingFlare * 0.35),
          wingRoot[2] + 0.012 + wingLift * 0.3,
        ],
        [0.148, 0.046, 0.086],
        bodyPlumageMat,
        7,
        10,
        [side * (0.12 + wingFlare * 0.9), -0.18, side * -0.2],
      ),
    );

    // Lush overlapping frothy wing plumes (crisp snowy-white tips on Male, soft sandy-cream on Female!)
    const plumeCount = isMale ? 7 : 5;
    for (let f = 0; f < plumeCount; f++) {
      const frac = f / (plumeCount - 1);
      const pRoot: Vec3 = [
        wingRoot[0] - 0.04 - frac * 0.11,
        wingRoot[1] + side * (0.02 + wingFlare * 0.4),
        wingRoot[2] + 0.02 - frac * 0.038 + wingLift * 0.4,
      ];
      const pMid: Vec3 = [
        pRoot[0] - 0.072 - frac * 0.018,
        pRoot[1] + side * (0.028 + wingFlare * (0.72 + frac * 0.2)),
        pRoot[2] + 0.01 + wingLift * 0.5,
      ];
      const pTip: Vec3 = [
        pMid[0] - 0.054,
        pMid[1] + side * (0.02 + wingFlare * 0.25),
        pMid[2] - 0.042,
      ];
      mesh.push(
        ...sculptTube(
          [pRoot, pMid, pTip],
          [
            [0.019, 0.038],
            [0.016, 0.034],
            [0.008, 0.017],
          ],
          plumeMat,
          7,
          'both',
        ),
      );
    }
  }

  // Lush cascading ostrich tail plume fan (pure snowy-white on Male, fuller plume count for Male vs Female!)
  const tailCount = isMale ? 8 : isFemale ? 5 : 4;
  const tailHalf = (tailCount - 1) / 2;
  for (let i = 0; i < tailCount; i++) {
    const spread = i - tailHalf;
    const tRoot: Vec3 = [
      -bodyLen * 0.7,
      swayY * 0.4 + spread * 0.02,
      bodyZ + 0.042 - Math.abs(spread) * 0.006,
    ];
    const tMid: Vec3 = [
      tRoot[0] - (isMale ? 0.12 : 0.1) + Math.abs(spread) * 0.01,
      tRoot[1] + spread * 0.03,
      tRoot[2] + 0.05 + wave * 0.01,
    ];
    const tTip: Vec3 = [
      tMid[0] - (isMale ? 0.088 : 0.068),
      tMid[1] + spread * 0.022,
      tMid[2] - 0.054 + wave * 0.014,
    ];
    mesh.push(
      ...sculptTube(
        [tRoot, tMid, tTip],
        [
          [0.02, 0.038],
          [0.018, 0.034],
          [0.009, 0.018],
        ],
        plumeMat,
        7,
        'both',
      ),
    );
  }

  // 2 Long muscular bare pinkish-tan thighs, backward avian hocks, slender shins & iconic TWO-TOED striding feet!
  for (const side of SIDES) {
    const step = m.stride
      ? stepFoot(m.cycle, side > 0 ? 0.5 : 0, isChick ? 0.24 : 0.36, isChick ? 0.08 : 0.115)
      : { x: 0, lift: 0 };
    const hip: Vec3 = [-0.018, swayY * 0.4 + side * bodyW * 0.54, bodyZ - bodyD * 0.38];
    const thighMid: Vec3 = [
      hip[0] + (asleep ? 0.08 : 0.025 + step.x * 0.3),
      hip[1] + side * (asleep ? 0.038 : 0.012),
      asleep ? bodyZ - bodyD * 0.65 : lerp(hip[2], 0.02, 0.34),
    ];
    const foot: Vec3 = [
      asleep ? hip[0] + 0.05 : step.x,
      side * (asleep ? bodyW * 0.62 : 0.072),
      0.015 + step.lift,
    ];
    const hock: Vec3 = [
      asleep ? hip[0] - 0.085 : lerp(thighMid[0], foot[0], 0.48) - 0.072,
      lerp(thighMid[1], foot[1], 0.5),
      asleep ? 0.042 : lerp(thighMid[2], foot[2], 0.48),
    ];

    // Muscular bare drumstick/thigh!
    mesh.push(
      ...sculptEllipsoid(
        [
          lerp(hip[0], thighMid[0], 0.45),
          lerp(hip[1], thighMid[1], 0.45),
          lerp(hip[2], thighMid[2], 0.45),
        ],
        [0.062, 0.046, 0.085],
        skinMat,
        7,
        10,
        [0, 0.18, 0],
      ),
      // Avian leg: thigh -> backward ankle/hock -> slender long tarsus shin -> foot
      ...sculptTube(
        [hip, thighMid, hock, foot],
        [
          [0.046, 0.052],
          [0.036, 0.042],
          [0.022, 0.025],
          [0.016, 0.018],
        ],
        skinMat,
        9,
        'both',
      ),
      // Iconic TWO-TOED ostrich foot: large thick main inner toe with dark claw + smaller outer stabilizer toe!
      ...sculptTube(
        [
          foot,
          [foot[0] + 0.075, foot[1] - side * 0.01, foot[2] * 0.72],
          [foot[0] + 0.132, foot[1] - side * 0.014, Math.max(0.01, foot[2] * 0.55)],
        ],
        [0.02, 0.017, 0.012],
        skinMat,
        7,
        'both',
      ),
      ...sculptEllipsoid(
        [foot[0] + 0.142, foot[1] - side * 0.015, Math.max(0.008, foot[2] * 0.5)],
        [0.018, 0.01, 0.009],
        PAD_DARK,
        4,
        6,
      ),
      // Smaller outer stabilizer toe
      ...sculptTube(
        [foot, [foot[0] + 0.074, foot[1] + side * 0.034, Math.max(0.01, foot[2] * 0.65)]],
        [0.015, 0.009],
        skinMat,
        6,
        'both',
      ),
    );
  }

  return mesh;
}

// ============================================================================
// 6. PENGUIN — Adorable plump torpedo posture with crisp tuxedo contrast
//    (glossy midnight-slate/blue-black back, flippers & head vs. gleaming
//    snowy-white chest/belly), warm golden-orange ear/collar gradient patches
//    (Emperor/King charm), sleek orange-rimmed beak, webbed orange feet,
//    articulated hydrofoil flippers (waddling, toboggan sliding/swimming,
//    resting), plus adorable fluffy grey-down Chick variant!
// ============================================================================
function buildPenguin(pose: AnimalPose, frame: number, variant: AnimalSpriteVariant): SculptMesh {
  const m = animalMotion(pose, frame);
  const { asleep, stalk, play, breath, wave, nibble } = m;
  const isChick = variant === 'juvenile';
  const eats = pose === 'eat';

  // Torpedo posture angles!
  // - walk: adorable side-to-side waddle roll!
  // - play: iconic belly-toboggan / joyous swim-slide tilted cleanly forward!
  // - stalk: sleek forward swim-glide torpedo pitch!
  // - eat: leaning forward to scoop fish!
  // - sleep: cozy low tucked upright huddle!
  const pitch = play
    ? 1.18 + Math.sin(m.cycle * TAU) * 0.08 // belly toboggan slide / swim glide!
    : stalk
      ? 0.58 // streamlined dive/swim lunge
      : eats
        ? 0.42 + nibble * 0.16
        : asleep
          ? 0.24 + breath * 1.4 // cozy tucked resting lean!
          : 0.08 + breath * 0.6;
  const roll = pose === 'walk' ? wave * 0.24 : play ? wave * 0.12 : asleep ? 0.18 : wave * 0.04;
  const pivotZ = play ? 0.105 : (asleep ? 0.124 : 0.175) + breath;

  // Helper to transform local torpedo-space point (origin at body center, +z up, +x forward, +y left/right)
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);
  const cosR = Math.cos(roll);
  const sinR = Math.sin(roll);
  const xform = (lx: number, ly: number, lz: number): Vec3 => {
    // Roll around X, then pitch around Y (positive pitch leans +Z forward toward +X!)
    const ry = ly * cosR - lz * sinR;
    const rz0 = ly * sinR + lz * cosR;
    const px = lx * cosP + rz0 * sinP;
    const pz = -lx * sinP + rz0 * cosP;
    return [px, ry, pivotZ + pz];
  };
  // Inverse transform from physical model space back to upright penguin-local coordinates for razor-sharp tuxedo shader!
  const invXform = (p: Vec3): Vec3 => {
    const px = p[0];
    const py = p[1];
    const pz = p[2] - pivotZ;
    const lx = px * cosP - pz * sinP;
    const rz0 = px * sinP + pz * cosP;
    const ly = py * cosR + rz0 * sinR;
    const lz = -py * sinR + rz0 * cosR;
    return [lx, ly, lz];
  };

  // Glossy midnight-slate/blue-black plumage vs gleaming snowy-white belly vs golden-orange Emperor/King collar!
  const midnightBack: Rgb = [24, 32, 46];
  const slateBlueSheen: Rgb = [46, 64, 92];
  const snowBelly: Rgb = [248, 250, 254];
  const goldEar: Rgb = [248, 166, 30];
  const lemonCollar: Rgb = [252, 214, 96];

  // Fluffy dove-grey down palette for Penguin Chick (`juvenile`)!
  const chickGreyLight: Rgb = [184, 190, 198];
  const chickGreyDark: Rgb = [142, 148, 158];
  const chickHoodBlack: Rgb = [32, 36, 44];

  const tuxedoMat: SculptMaterial = isChick
    ? {
        base: chickGreyLight,
        fallback: PAL_STONE,
        rim: 0.36,
        grain: 7.5,
        rgbShader(p) {
          const [lx, ly, lz] = invXform(p);
          const down = valueNoise3(lx * 38, ly * 38, lz * 38, 67);
          let col = mixRgb(chickGreyLight, chickGreyDark, smoothstep(-0.02, -0.1, lx) * 0.55);
          // Adorable dark charcoal chick head cap with crisp snowy-white fluffy cheek/eye patches!
          if (lz > 0.145) {
            const hood = smoothstep(0.145, 0.175, lz);
            const cheekDist = Math.hypot(
              (lx - 0.024) * 1.15,
              (Math.abs(ly) - 0.052) * 1.1,
              (lz - 0.21) * 1.15,
            );
            const whiteCheek = 1 - smoothstep(0.032, 0.048, cheekDist);
            const chinMask = smoothstep(0.01, 0.055, lx) * (1 - smoothstep(0.22, 0.25, lz));
            col = mixRgb(col, chickHoodBlack, hood * 0.94);
            col = mixRgb(col, snowBelly, clamp(Math.max(whiteCheek, chinMask * 0.72), 0, 1));
          }
          return shadeRgb(col, 1 + down * 0.1);
        },
      }
    : {
        base: midnightBack,
        fallback: PAL_SLATE,
        spec: 0.28,
        specPower: 26,
        rim: 0.42,
        grain: 3.5,
        rgbShader(p, n) {
          const [lx, ly, lz] = invXform(p);
          const sleek = valueNoise3(lx * 32, ly * 32, lz * 32, 31) * 0.04;
          const sheen = smoothstep(0.2, 0.85, n[2]);
          const backCol = mixRgb(midnightBack, slateBlueSheen, sheen * 0.62);

          // Razor-sharp tuxedo front-belly contour (curved snowy-white apron from lower throat down to belly!)
          const bellyTop = smoothstep(0.165, 0.135, lz);
          const bellyFront = smoothstep(
            -0.008 + Math.abs(ly) * 0.26,
            0.022 + Math.abs(ly) * 0.26,
            lx,
          );
          const whiteMask = bellyTop * bellyFront;

          let col = mixRgb(backCol, snowBelly, clamp(whiteMask, 0, 1));

          // Warm luminous golden-orange upper chest collar glow melting into snowy-white chest!
          const collarBand =
            smoothstep(0.045, 0.115, lz) *
            smoothstep(0.175, 0.132, lz) *
            smoothstep(0.01, 0.055, lx);
          col = mixRgb(col, lemonCollar, clamp(collarBand * 0.82, 0, 0.88));

          // Vivid Emperor/King golden-orange ear/cheek gradient patches sweeping neatly into collar!
          const earPatchDist = Math.hypot(
            (lx - 0.006) * 1.2,
            (Math.abs(ly) - 0.066) * 1.35,
            (lz - 0.19) * 0.82,
          );
          const earPatch = 1 - smoothstep(0.022, 0.048, earPatchDist);
          const earCore = 1 - smoothstep(0.012, 0.032, earPatchDist);
          col = mixRgb(col, lemonCollar, clamp(earPatch * 0.85, 0, 0.92));
          col = mixRgb(col, goldEar, clamp(earCore * 0.92, 0, 0.96));

          return shadeRgb(col, 1 + sleek);
        },
      };

  const flipperMat: SculptMaterial = isChick
    ? {
        base: chickGreyDark,
        fallback: PAL_STONE,
        rim: 0.34,
        grain: 6.5,
      }
    : {
        base: midnightBack,
        fallback: PAL_SLATE,
        spec: 0.3,
        specPower: 26,
        rim: 0.42,
        grain: 3,
        rgbShader(p, n) {
          // Glossy midnight-slate outer flipper with crisp pale-white trailing/inner edge!
          const [lx, ,] = invXform(p);
          const innerEdge = smoothstep(-0.01, 0.035, lx) * smoothstep(0.2, -0.5, n[2]);
          const sheen = smoothstep(0.2, 0.85, n[2]);
          let col = mixRgb(midnightBack, slateBlueSheen, sheen * 0.55);
          col = mixRgb(col, snowBelly, innerEdge * 0.68);
          return col;
        },
      };

  const beakUpperMat: SculptMaterial = {
    base: [32, 34, 42],
    fallback: PAL_GLOOM,
    spec: 0.55,
    specPower: 32,
    rim: 0.25,
    grain: 1.5,
  };

  const beakOrangeMat: SculptMaterial = {
    base: isChick ? [74, 72, 78] : [242, 126, 34],
    fallback: isChick ? PAL_SLATE : PAL_ORANGE,
    spec: 0.48,
    specPower: 28,
    rim: 0.28,
    grain: 1.5,
  };

  const footMat: SculptMaterial = {
    base: isChick ? [98, 102, 112] : [238, 132, 34],
    fallback: isChick ? PAL_SLATE : PAL_ORANGE,
    spec: 0.26,
    specPower: 18,
    rim: 0.3,
    grain: 3,
  };

  const mesh: SculptMesh = [];

  // Build plump smooth upright torpedo body + integrated head via rotated elliptical ring loft!
  // Stations from bottom belly (-0.155) -> plump mid belly -> chest -> sleek neck -> rounded crown (+0.295)
  const torpedoStations: readonly (readonly [lz: number, lxOff: number, rx: number, ry: number])[] =
    isChick
      ? [
          [-0.145, -0.004, 0.004, 0.004],
          [-0.125, -0.004, 0.098, 0.096],
          [-0.065, 0.004, 0.146, 0.142],
          [0.01, 0.008, 0.144, 0.14],
          [0.085, 0.006, 0.124, 0.118],
          [0.148, 0.004, 0.096, 0.094],
          [0.205, 0.008, 0.092, 0.09],
          [0.258, 0.004, 0.068, 0.066],
          [0.286, 0.0, 0.004, 0.004],
        ]
      : [
          [-0.16, -0.008, 0.004, 0.004],
          [-0.142, -0.006, 0.086, 0.08],
          [-0.082, 0.004, 0.126, 0.116],
          [-0.005, 0.012, 0.128, 0.118],
          [0.075, 0.01, 0.112, 0.104],
          [0.145, 0.005, 0.086, 0.082],
          [0.192, 0.006, 0.078, 0.076],
          [0.242, 0.008, 0.074, 0.072],
          [0.285, 0.002, 0.048, 0.046],
          [0.305, -0.002, 0.004, 0.004],
        ];

  const sides = 16;
  const bodyRings: Vec3[][] = torpedoStations.map(([lz, lxOff, rx, ry]) =>
    Array.from({ length: sides }, (_, j): Vec3 => {
      const a = (j * TAU) / sides;
      return xform(lxOff + Math.cos(a) * rx, Math.sin(a) * ry, lz);
    }),
  );
  mesh.push(...meshFromGrid(bodyRings, tuxedoMat, true));

  // Crisp stiff dark triangular penguin tail prop at rear base!
  const tailBase = xform(-0.085, 0, -0.115);
  const tailTip = xform(-0.175, 0, -0.142);
  mesh.push(
    ...sculptTube(
      [tailBase, tailTip],
      [
        [0.022, 0.046],
        [0.007, 0.014],
      ],
      flipperMat,
      7,
      'both',
    ),
  );

  // Sleek sculpted orange-rimmed beak (or cute stubby dark chick beak)!
  const headZ = isChick ? 0.212 : 0.236;
  const jawOpen = asleep ? 0 : nibble * 0.014 + (play ? Math.max(0, wave) * 0.012 : 0);
  const beakLen = isChick ? 0.064 : 0.098;
  const bRoot = xform(0.062, 0, headZ - 0.004);
  const bMid = xform(0.062 + beakLen * 0.55, 0, headZ - 0.012);
  const bTip = xform(0.062 + beakLen, 0, headZ - 0.026);
  const bLowMid = xform(0.062 + beakLen * 0.5, 0, headZ - 0.022 - jawOpen * 0.5);
  const bLowTip = xform(0.062 + beakLen * 0.88, 0, headZ - 0.032 - jawOpen);

  mesh.push(
    // Sleek glossy dark upper bill
    ...sculptTube(
      [bRoot, bMid, bTip],
      [
        [0.014, 0.019],
        [0.01, 0.013],
        [0.003, 0.004],
      ],
      beakUpperMat,
      8,
      'both',
    ),
    // Vivid coral-orange lower mandible / rim!
    ...sculptTube(
      [xform(0.056, 0, headZ - 0.014), bLowMid, bLowTip],
      [
        [0.011, 0.017],
        [0.008, 0.012],
        [0.0025, 0.0035],
      ],
      beakOrangeMat,
      8,
      'both',
    ),
  );

  // Glossy dark eyes + articulated hydrofoil flippers + webbed orange feet!
  for (const side of SIDES) {
    if (!asleep && !(pose === 'idle' && frame === 4)) {
      const eyeP = xform(0.044, side * (isChick ? 0.066 : 0.061), headZ + 0.014);
      addEye(mesh, eyeP, [0.014, 0.011, 0.014], side, EYE_DARK);
    }

    // Articulated sleek curved hydrofoil flippers!
    const fShoulder = xform(0.008, side * (isChick ? 0.112 : 0.098), 0.118);
    const flapOut = play
      ? 0.082 + Math.abs(wave) * 0.032
      : stalk
        ? 0.064
        : pose === 'walk'
          ? 0.052 + Math.abs(wave) * 0.022
          : asleep
            ? 0.008
            : 0.028 + wave * side * 0.012;
    // Note: in `play` (pitch = 1.18), local -z sweeps cleanly backward along the sliding torpedo!
    const flapBack = play
      ? 0.015
      : stalk
        ? -0.012
        : pose === 'walk'
          ? -0.018 + wave * side * 0.022
          : asleep
            ? 0.012
            : -0.022;
    const flapDrop = play ? -0.145 : stalk ? -0.14 : asleep ? -0.155 : -0.135;

    const fElbow = xform(
      flapBack * 0.55,
      side * ((isChick ? 0.126 : 0.112) + flapOut * 0.65),
      0.118 + flapDrop * 0.48,
    );
    const fTip = xform(
      flapBack - (play ? 0.018 : 0.03),
      side * ((isChick ? 0.12 : 0.108) + flapOut),
      0.118 + flapDrop + (play ? Math.sin(m.cycle * TAU) * 0.022 : 0),
    );

    mesh.push(
      ...sculptTube(
        [fShoulder, fElbow, fTip],
        [
          [0.016, 0.044],
          [0.012, 0.038],
          [0.005, 0.014],
        ],
        flipperMat,
        9,
        'both',
      ),
    );

    // Adorable webbed orange feet (kicking back playfully when toboggan-sliding, alternating waddle in walk!)
    const step =
      pose === 'walk' || pose === 'play'
        ? stepFoot(m.cycle, side > 0 ? 0.5 : 0, play ? 0.08 : 0.09, play ? 0.03 : 0.034)
        : { x: 0, lift: 0 };

    const anklePos: Vec3 = play
      ? xform(-0.045, side * 0.058, -0.145 + step.x * 0.45)
      : [step.x - 0.008, side * 0.056, 0.018 + step.lift];

    // Three-toed webbed orange paddle foot
    const toeFwd = play ? -0.068 : 0.072;
    const toeZ = play ? anklePos[2] + 0.012 : Math.max(0.01, anklePos[2] - 0.004);
    mesh.push(
      // Plump webbed foot pad
      ...sculptEllipsoid(
        [anklePos[0] + toeFwd * 0.45, anklePos[1], toeZ],
        [0.044, 0.034, 0.012],
        footMat,
        5,
        9,
      ),
      // 3 distinct sculpted webbed toes fanning cleanly forward!
      ...sculptTube(
        [anklePos, [anklePos[0] + toeFwd, anklePos[1] - 0.024, toeZ]],
        [0.013, 0.007],
        footMat,
        6,
        'both',
      ),
      ...sculptTube(
        [anklePos, [anklePos[0] + toeFwd * 1.12, anklePos[1], toeZ]],
        [0.014, 0.007],
        footMat,
        6,
        'both',
      ),
      ...sculptTube(
        [anklePos, [anklePos[0] + toeFwd, anklePos[1] + 0.024, toeZ]],
        [0.013, 0.007],
        footMat,
        6,
        'both',
      ),
    );
  }

  return mesh;
}

export function buildPart2Animal(
  species: Part2SpeciesKey,
  pose: AnimalPose,
  frame: number,
  variant: AnimalSpriteVariant = 'adult',
): SculptMesh {
  switch (species) {
    case 'brown-bear':
      return buildBrownBear(pose, frame, variant);
    case 'gray-wolf':
      return buildGrayWolf(pose, frame, variant);
    case 'red-fox':
      return buildRedFox(pose, frame, variant);
    case 'snow-leopard':
      return buildSnowLeopard(pose, frame, variant);
    case 'ostrich':
      return buildOstrich(pose, frame, variant);
    case 'penguin':
      return buildPenguin(pose, frame, variant);
  }
}
