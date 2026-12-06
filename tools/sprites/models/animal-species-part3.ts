import type { AnimalPose, AnimalSpriteVariant } from '../../../src/render/animal-art';
import { material } from '../mesh';
import type { Vec3 } from '../mesh';
import { ramp } from '../palette';
import { animalMotion, stepFoot } from './animal-motion';
import {
  clamp,
  lerp,
  mixRgb,
  sculptCuppedEar,
  sculptEllipsoid,
  sculptTorsoLoft,
  sculptTube,
  shadeRgb,
  smoothstep,
  valueNoise3,
} from './animal-sculpt';
import type { Rgb, SculptMaterial, SculptMesh } from './animal-sculpt';

export type Part3SpeciesKey =
  | 'bengal-tiger'
  | 'polar-bear'
  | 'hippopotamus'
  | 'black-rhinoceros'
  | 'giant-panda'
  | 'greater-flamingo'
  | 'western-gorilla'
  | 'nile-crocodile';

export const PART3_UPGRADED_SPECIES: ReadonlySet<string> = new Set<Part3SpeciesKey>([
  'bengal-tiger',
  'polar-bear',
  'hippopotamus',
  'black-rhinoceros',
  'giant-panda',
  'greater-flamingo',
  'western-gorilla',
  'nile-crocodile',
]);

const SIDES = [-1, 1] as const;
const TAU = Math.PI * 2;

const PAL_ORANGE = material(ramp('orange'), { levelBias: 1 });
const PAL_IVORY = material(ramp('animal-ivory'), { levelBias: 1 });
const PAL_WHITE = material(ramp('white'));
const PAL_SLATE = material(ramp('animal-slate'));
const PAL_STONE = material(ramp('stone'));
const PAL_STEEL = material(ramp('steel'));
const PAL_GLOOM = material(ramp('gloom'));
const PAL_PINK = material(ramp('pink'), { levelBias: 1 });
const PAL_RED = material(ramp('red'), { levelBias: 1 });
const PAL_GREEN = material(ramp('green'));
const PAL_GRASS = material(ramp('grass'), { levelBias: 1 });
const PAL_GOLD = material(ramp('animal-gold'));
const PAL_CHESTNUT = material(ramp('animal-chestnut'));
const PAL_SKIN = material(ramp('skin'));

const EYE_DARK: SculptMaterial = {
  base: [20, 18, 22],
  fallback: PAL_GLOOM,
  spec: 0.94,
  specPower: 46,
  rim: 0.12,
  grain: 0,
};

const EYE_AMBER: SculptMaterial = {
  base: [232, 166, 36],
  fallback: PAL_GOLD,
  spec: 0.88,
  specPower: 40,
  rim: 0.16,
  grain: 0,
};

const EYE_GOLD_CROC: SculptMaterial = {
  base: [228, 192, 46],
  fallback: PAL_GOLD,
  spec: 0.9,
  specPower: 42,
  rim: 0.2,
  grain: 0,
};

const EYE_FLAMINGO: SculptMaterial = {
  base: [246, 214, 78],
  fallback: PAL_GOLD,
  spec: 0.88,
  specPower: 40,
  rim: 0.14,
  grain: 0,
};

const EYE_GLINT: SculptMaterial = {
  base: [255, 252, 242],
  fallback: PAL_WHITE,
  unlit: true,
};

const NOSE_BLACK: SculptMaterial = {
  base: [24, 22, 26],
  fallback: PAL_GLOOM,
  spec: 0.56,
  specPower: 32,
  rim: 0.18,
  grain: 1.4,
};

const NOSE_PINK: SculptMaterial = {
  base: [216, 122, 118],
  fallback: PAL_PINK,
  spec: 0.36,
  specPower: 24,
  rim: 0.2,
  grain: 1.5,
};

const CLAW_IVORY: SculptMaterial = {
  base: [218, 206, 182],
  fallback: PAL_IVORY,
  spec: 0.36,
  specPower: 22,
  rim: 0.22,
  grain: 1.8,
};

const PAD_DARK: SculptMaterial = {
  base: [36, 30, 32],
  fallback: PAL_GLOOM,
  spec: 0.24,
  specPower: 18,
  rim: 0.18,
  grain: 2,
};

const TOOTH_IVORY: SculptMaterial = {
  base: [244, 236, 214],
  fallback: PAL_WHITE,
  spec: 0.52,
  specPower: 30,
  rim: 0.22,
  grain: 0.8,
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
        [radius[0] * 1.26, radius[1] * 1.06, radius[2] * 1.26],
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
      [radius[0] * 0.35, radius[1] * 0.35, radius[2] * 0.35],
      EYE_GLINT,
      3,
      6,
    ),
  );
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
  footKind?: 'paw' | 'column' | 'clawed';
  plantigrade?: boolean;
  nailCount?: number;
}

function addQuadrupedLeg(mesh: SculptMesh, s: QuadLegSpec): void {
  const { hip, foot, end, side, asleep, lift, upperR, midR, ankleR, matUpper } = s;
  const matLower = s.matLower ?? matUpper;
  const bendMag = asleep ? 1.12 : 0.42 + lift * 2.6;

  const joint1: Vec3 =
    end > 0
      ? [
          lerp(hip[0], foot[0], 0.34) - 0.018 * (asleep ? 0.5 : 1),
          lerp(hip[1], foot[1], 0.32) + side * 0.005,
          lerp(hip[2], foot[2], 0.35),
        ]
      : [
          lerp(hip[0], foot[0], 0.3) + 0.036 * (asleep ? 1.2 : 1),
          lerp(hip[1], foot[1], 0.3) + side * 0.007,
          lerp(hip[2], foot[2], 0.33),
        ];

  const joint2: Vec3 =
    end > 0
      ? [
          lerp(hip[0], foot[0], 0.65) + 0.02 * bendMag,
          lerp(hip[1], foot[1], 0.66),
          lerp(hip[2], foot[2], 0.65),
        ]
      : [
          lerp(hip[0], foot[0], 0.62) - (s.plantigrade ? 0.03 : 0.048) * bendMag,
          lerp(hip[1], foot[1], 0.64),
          lerp(hip[2], foot[2], 0.63),
        ];

  const ankle: Vec3 = [
    lerp(joint2[0], foot[0], 0.78) - 0.005,
    lerp(joint2[1], foot[1], 0.8),
    lerp(joint2[2], foot[2], 0.82),
  ];

  // Muscular shoulder/haunch blend volume
  mesh.push(
    ...sculptEllipsoid(
      [hip[0] + (end > 0 ? 0.012 : -0.014), hip[1] * 0.9, hip[2] + upperR * 0.28],
      [upperR * 1.45, upperR * 0.96, upperR * 1.48],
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

  const pawM = s.pawMat ?? matLower;
  const footKind = s.footKind ?? 'paw';
  if (footKind === 'column') {
    const padCenter: Vec3 = [foot[0] + ankleR * 0.16, foot[1], Math.max(0.018, foot[2] + 0.006)];
    mesh.push(
      ...sculptEllipsoid(padCenter, [ankleR * 1.24, ankleR * 1.16, ankleR * 0.56], pawM, 5, 10),
    );
    const nails = s.nailCount ?? 3;
    const angles = nails === 4 ? [-0.72, -0.24, 0.24, 0.72] : [-0.62, 0, 0.62];
    for (const ang of angles) {
      const nx = padCenter[0] + Math.cos(ang) * ankleR * 1.08;
      const ny = padCenter[1] + Math.sin(ang) * ankleR * 0.98;
      mesh.push(
        ...sculptEllipsoid(
          [nx, ny, padCenter[2] - ankleR * 0.1],
          [ankleR * 0.26, ankleR * 0.22, ankleR * 0.24],
          CLAW_IVORY,
          4,
          6,
        ),
      );
    }
  } else {
    const [psX, psY, psZ] = s.pawScale ?? [1.5, 1.24, 0.76];
    const pawCenter: Vec3 = [
      foot[0] + ankleR * (s.plantigrade ? 0.74 : 0.56),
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
    );
    mesh.push(
      ...sculptEllipsoid(
        [pawCenter[0] + ankleR * 0.55, pawCenter[1], pawCenter[2] - ankleR * 0.18],
        [ankleR * 0.72, ankleR * 0.96, ankleR * 0.36],
        PAD_DARK,
        4,
        8,
      ),
    );
    if (footKind === 'clawed') {
      for (const toeOff of [-0.55, 0, 0.55]) {
        mesh.push(
          ...sculptTube(
            [
              [pawCenter[0] + ankleR * 0.85, pawCenter[1] + toeOff * ankleR * 0.9, pawCenter[2]],
              [
                pawCenter[0] + ankleR * 1.48,
                pawCenter[1] + toeOff * ankleR * 0.95,
                Math.max(0.008, pawCenter[2] - 0.012),
              ],
            ],
            [0.009, 0.004],
            CLAW_IVORY,
            5,
            'end',
          ),
        );
      }
    }
  }
}

// ============================================================================
// 1. BENGAL TIGER — Muscular striped big cat with burnt-orange coat, snow-white
//    belly & cheek ruffs, sharp irregular jet-black stripes, white ear ocelli,
//    coiled crouch stalking (pose 4) & bouncy play-bow (pose 5)
// ============================================================================
function tigerStripeMask(x: number, y: number, z: number, bodyZ: number): number {
  const warp = 0.024 * Math.sin(z * 19 + y * 13) + 0.016 * valueNoise3(x * 16, y * 16, z * 16, 73);
  const u = x + warp;
  // Forked double-band frequency for authentic irregular Bengal tiger stripes
  const primary = Math.cos(u * 42 + 0.85 * Math.sin(z * 14 + Math.abs(y) * 9));
  const fork = Math.cos(u * 76 - 1.4 * Math.abs(y) * 16 + z * 8);
  const combined = primary * 0.72 + fork * 0.36;
  // Taper stripes cleanly as they approach the snow-white ventral belly
  const bellyFade = smoothstep(bodyZ - 0.075, bodyZ - 0.015, z);
  // Slightly wider dorsal stripes near spine
  const spineBoost = 0.08 * smoothstep(bodyZ + 0.03, bodyZ + 0.11, z);
  return smoothstep(0.32 - spineBoost, 0.56 - spineBoost, combined) * bellyFade;
}

function buildBengalTiger(
  pose: AnimalPose,
  frame: number,
  variant: AnimalSpriteVariant,
): SculptMesh {
  const m = animalMotion(pose, frame);
  const { asleep, stalk, play, breath, wave, nibble } = m;
  const isCub = variant === 'juvenile';
  const grazes = pose === 'eat';

  const legH = isCub ? 0.215 : 0.242;
  const bodyLen = isCub ? 0.305 : 0.348;
  const bodyW = isCub ? 0.116 : 0.126;
  const bodyD = isCub ? 0.126 : 0.138;

  const stalkDrop = stalk ? 0.082 : 0;
  const playBounce = play ? Math.abs(wave) * 0.044 : 0;
  const playBow = play ? 0.056 * (0.5 + 0.5 * Math.sin(m.cycle * TAU)) : 0;
  const baseZ = asleep ? bodyD * 0.72 : legH + bodyD * 0.62 - stalkDrop + playBounce;
  const frontZ = baseZ - (grazes ? 0.048 : 0) - playBow - (stalk ? 0.02 : 0);
  const backZ = baseZ + (play ? 0.034 : 0) + (stalk ? 0.01 : 0);

  const ORANGE_TOP: Rgb = [234, 124, 34];
  const ORANGE_SPINE: Rgb = [208, 92, 22];
  const ORANGE_FLANK: Rgb = [244, 152, 54];
  const WHITE_BELLY: Rgb = [248, 242, 230];
  const STRIPE_INK: Rgb = [20, 18, 22];

  const coatMat: SculptMaterial = {
    base: ORANGE_TOP,
    fallback: PAL_ORANGE,
    spec: 0.1,
    specPower: 14,
    rim: 0.34,
    grain: 4.5,
    rgbShader: (p, n) => {
      const bellyT = smoothstep(baseZ - 0.015, baseZ - 0.095, p[2]);
      const spineT = smoothstep(0.35, 0.85, n[2]);
      const furNoise = valueNoise3(p[0] * 26, p[1] * 26, p[2] * 26, 101) * 0.06;
      let col = mixRgb(ORANGE_FLANK, ORANGE_TOP, smoothstep(-0.2, 0.45, n[2]));
      col = mixRgb(col, ORANGE_SPINE, spineT * 0.45);
      col = mixRgb(col, WHITE_BELLY, bellyT);
      const stripe = tigerStripeMask(p[0], p[1], p[2], baseZ);
      col = mixRgb(col, STRIPE_INK, stripe);
      return shadeRgb(col, 1 + furNoise);
    },
  };

  const legMat: SculptMaterial = {
    base: [238, 140, 48],
    fallback: PAL_ORANGE,
    spec: 0.08,
    rim: 0.3,
    grain: 4,
    rgbShader: (p, n) => {
      const innerWhite = smoothstep(0.15, -0.45, Math.abs(n[1])) * smoothstep(0.24, 0.06, p[2]);
      let col = mixRgb(
        [238, 134, 42],
        WHITE_BELLY,
        clamp(innerWhite + (p[2] < 0.065 ? 0.72 : 0), 0, 1),
      );
      const band = smoothstep(0.38, 0.62, Math.cos(p[2] * 58 + p[0] * 14));
      col = mixRgb(col, STRIPE_INK, band * smoothstep(0.055, 0.11, p[2]) * 0.92);
      return col;
    },
  };

  const whiteFurMat: SculptMaterial = {
    base: WHITE_BELLY,
    fallback: PAL_IVORY,
    spec: 0.06,
    rim: 0.32,
    grain: 4,
  };

  const headCoatMat: SculptMaterial = {
    base: ORANGE_TOP,
    fallback: PAL_ORANGE,
    spec: 0.1,
    rim: 0.32,
    grain: 4,
    rgbShader: (p, n) => {
      const cheekWhite =
        smoothstep(0.03, -0.05, p[2] - (frontZ + 0.06)) * smoothstep(0.02, 0.09, Math.abs(p[1]));
      let col = mixRgb(ORANGE_TOP, WHITE_BELLY, cheekWhite * 0.85);
      // Forehead crown bars ("Wang" stripes)
      const crown = smoothstep(0.2, 0.8, n[2]);
      const bars = smoothstep(0.35, 0.68, Math.cos(p[0] * 85) * Math.cos(p[1] * 26));
      col = mixRgb(col, STRIPE_INK, crown * bars * 0.92);
      return col;
    },
  };

  const earBackMat: SculptMaterial = {
    base: STRIPE_INK,
    fallback: PAL_GLOOM,
    spec: 0.08,
    rim: 0.22,
    grain: 3,
    rgbShader: (p) => {
      // Iconic white ocelli ("false eye" spot) on the back of each tiger ear
      const spot =
        1 -
        smoothstep(
          0.015,
          0.026,
          Math.hypot((p[1] - Math.sign(p[1]) * 0.082) * 1.1, p[2] - (frontZ + 0.185)),
        );
      return mixRgb(STRIPE_INK, WHITE_BELLY, spot);
    },
  };

  const earInnerMat: SculptMaterial = {
    base: [242, 224, 212],
    fallback: PAL_IVORY,
    spec: 0.06,
    rim: 0.24,
    grain: 3,
  };

  const tailMat: SculptMaterial = {
    base: ORANGE_TOP,
    fallback: PAL_ORANGE,
    spec: 0.08,
    rim: 0.3,
    grain: 3.5,
    rgbShader: (p) => {
      const tipBlack = smoothstep(-bodyLen * 0.95, -bodyLen * 1.18, p[0]);
      const rings = smoothstep(0.25, 0.56, Math.cos(p[0] * 48 + p[2] * 24));
      return mixRgb(ORANGE_TOP, STRIPE_INK, clamp(rings * 0.96 + tipBlack, 0, 1));
    },
  };

  const mesh: SculptMesh = [];

  // Long supple feline torso loft: muscular shoulders -> deep chest -> tucked loin -> powerful haunches
  mesh.push(
    ...sculptTorsoLoft(
      [
        {
          center: [-bodyLen * 0.56, 0, backZ - 0.01],
          ry: bodyW * 0.72,
          rzTop: bodyD * 0.76,
          rzBot: bodyD * 0.65,
        },
        {
          center: [-bodyLen * 0.36, 0, backZ + 0.015],
          ry: bodyW * 0.98,
          rzTop: bodyD * 0.96,
          rzBot: bodyD * 0.84,
        },
        {
          center: [-bodyLen * 0.06, 0, baseZ - 0.008 + breath],
          ry: bodyW * 0.84,
          rzTop: bodyD * 0.86,
          rzBot: bodyD * 0.68,
        },
        {
          center: [bodyLen * 0.26, 0, frontZ + 0.016 + breath],
          ry: bodyW * 1.05,
          rzTop: bodyD * 1.06,
          rzBot: bodyD * 0.95,
        },
        {
          center: [bodyLen * 0.52, 0, frontZ + 0.012],
          ry: bodyW * 0.92,
          rzTop: bodyD * 0.92,
          rzBot: bodyD * 0.82,
        },
      ],
      coatMat,
      14,
      0.045,
      0.045,
    ),
  );

  // Snow-white fluffy chest bib
  mesh.push(
    ...sculptEllipsoid(
      [bodyLen * 0.44, 0, frontZ - bodyD * 0.46],
      [0.095, bodyW * 0.68, bodyD * 0.52],
      whiteFurMat,
      6,
      10,
    ),
  );

  // Neck & broad tiger head
  const headPitch = grazes
    ? -0.15 - nibble * 0.035
    : asleep
      ? -0.14
      : stalk
        ? -0.045
        : play
          ? 0.035 + wave * 0.03
          : wave * 0.016;
  const neckStart: Vec3 = [bodyLen * 0.44, 0, frontZ + 0.035];
  const headPos: Vec3 = [
    bodyLen * 0.69 + (stalk ? 0.045 : 0),
    wave * (play ? 0.032 : 0.012),
    frontZ + 0.1 + headPitch,
  ];

  mesh.push(
    ...sculptTube(
      [neckStart, lerpVec(neckStart, headPos, 0.55), headPos],
      [
        [bodyW * 0.78, bodyD * 0.84],
        [bodyW * 0.66, bodyD * 0.72],
        [bodyW * 0.6, bodyD * 0.62],
      ],
      coatMat,
      10,
      'both',
    ),
  );

  const headR = isCub ? 0.108 : 0.106;
  // Cranium
  mesh.push(
    ...sculptEllipsoid(
      [headPos[0] + 0.018, headPos[1], headPos[2] + 0.018],
      [headR * 1.12, headR * 1.06, headR * 0.96],
      headCoatMat,
      8,
      12,
    ),
  );
  // Iconic swept-back snow-white tufted cheek ruffs
  for (const side of SIDES) {
    mesh.push(
      ...sculptEllipsoid(
        [headPos[0] - 0.004, headPos[1] + side * headR * 0.92, headPos[2] - 0.016],
        [headR * 0.56, headR * 0.48, headR * 0.52],
        whiteFurMat,
        6,
        10,
      ),
    );
  }
  // White whisker muzzle pads & sculpted elongated feline snout
  mesh.push(
    ...sculptEllipsoid(
      [headPos[0] + headR * 1.04, headPos[1], headPos[2] - 0.012],
      [headR * 0.68, headR * 0.6, headR * 0.48],
      whiteFurMat,
      6,
      10,
    ),
    ...sculptEllipsoid(
      [headPos[0] + headR * 1.24, headPos[1], headPos[2] + 0.012],
      [headR * 0.4, headR * 0.32, headR * 0.27],
      headCoatMat,
      5,
      8,
    ),
    // Salmon-pink tiger nose pad
    ...sculptEllipsoid(
      [headPos[0] + headR * 1.56, headPos[1], headPos[2] + 0.008],
      [0.022, 0.028, 0.022],
      NOSE_PINK,
      5,
      8,
    ),
  );
  // Piercing golden-amber tiger eyes + white brow flashes
  for (const side of SIDES) {
    addEye(
      mesh,
      [headPos[0] + headR * 0.72, headPos[1] + side * headR * 0.68, headPos[2] + headR * 0.34],
      [0.022, 0.018, 0.022],
      side,
      EYE_AMBER,
      true,
    );
    // Rounded feline ears with black backs + white ocelli
    mesh.push(
      ...sculptCuppedEar(
        [headPos[0] - 0.024, headPos[1] + side * headR * 0.7, headPos[2] + headR * 0.76],
        [headPos[0] - 0.04, headPos[1] + side * (headR * 0.96), headPos[2] + headR * 1.24],
        side,
        0.042,
        0.016,
        earBackMat,
        earInnerMat,
      ),
    );
  }

  // Articulated muscular tiger legs
  const stride = stalk ? 0.14 : play ? 0.16 : m.stride ? 0.13 : 0;
  const clearance = stalk ? 0.032 : play ? 0.088 : m.stride ? 0.056 : 0;
  const legSpecs: readonly (readonly [end: -1 | 1, side: -1 | 1, phase: number])[] = [
    [1, -1, 0],
    [1, 1, 0.5],
    [-1, -1, 0.75],
    [-1, 1, 0.25],
  ];
  for (const [end, side, phase] of legSpecs) {
    const step =
      m.stride && !asleep ? stepFoot(m.cycle, phase, stride, clearance) : { x: 0, lift: 0 };
    const hipX = end > 0 ? bodyLen * 0.34 : -bodyLen * 0.4;
    const hipZ = (end > 0 ? frontZ : backZ) - bodyD * 0.32;
    const footX = asleep ? hipX + end * 0.11 : hipX + step.x + (stalk && end > 0 ? 0.045 : 0);
    const pawSwat = play && end > 0 && side === 1 ? Math.max(0, wave) * 0.12 : 0;
    const footZ = asleep ? 0.02 : Math.max(0.018, step.lift + pawSwat);
    addQuadrupedLeg(mesh, {
      hip: [hipX, side * bodyW * 0.78, hipZ],
      foot: [footX + pawSwat * 0.6, side * bodyW * 0.84, footZ],
      end,
      side,
      asleep,
      lift: step.lift,
      upperR: 0.052,
      midR: 0.038,
      ankleR: 0.028,
      matUpper: legMat,
      pawMat: whiteFurMat,
      pawScale: [1.62, 1.32, 0.76],
    });
  }

  // Long banded sinuous tiger tail
  const tailSwing = (stalk ? 0.055 : play ? 0.11 : 0.045) * Math.sin(m.cycle * TAU + 0.6);
  const tailLift = asleep ? -0.14 : play ? 0.16 : stalk ? -0.07 : 0.02;
  const t0: Vec3 = [-bodyLen * 0.54, 0, backZ + 0.015];
  const t1: Vec3 = [
    -bodyLen * 0.82,
    tailSwing * 0.45,
    Math.max(0.045, backZ - 0.04 + tailLift * 0.4),
  ];
  const t2: Vec3 = [
    -bodyLen * 1.06,
    tailSwing * 0.9,
    Math.max(0.04, backZ - 0.06 + tailLift * 0.8),
  ];
  const t3: Vec3 = [-bodyLen * 1.24, tailSwing * 1.25, Math.max(0.05, backZ + 0.02 + tailLift)];
  mesh.push(...sculptTube([t0, t1, t2, t3], [0.032, 0.028, 0.024, 0.022], tailMat, 8, 'both'));

  return mesh;
}

// ============================================================================
// 2. POLAR BEAR — Massive arctic apex bear with elongated tapered hydrodynamic
//    neck & snout, warm creamy-ivory sunlit fur shifting to cool glacier-blue
//    in shadows (never flat white!), glossy black nose, broad swimming paws
// ============================================================================
function buildPolarBear(pose: AnimalPose, frame: number, variant: AnimalSpriteVariant): SculptMesh {
  const m = animalMotion(pose, frame);
  const { asleep, stalk, play, breath, wave, nibble } = m;
  const isCub = variant === 'juvenile';
  const grazes = pose === 'eat';

  const legH = isCub ? 0.22 : 0.26;
  const bodyLen = isCub ? 0.34 : 0.395;
  const bodyW = isCub ? 0.15 : 0.168;
  const bodyD = isCub ? 0.16 : 0.178;

  // Polar bears have lower sloping shoulders and higher powerful hindquarters vs Brown Bear!
  const swimDrop = stalk ? 0.065 : 0;
  const playLift = play ? Math.abs(wave) * 0.052 : 0;
  const baseZ = asleep ? bodyD * 0.72 : legH + bodyD * 0.62 - swimDrop + playLift;
  const frontZ = baseZ - 0.018 - (grazes ? 0.042 : 0) + (play ? 0.035 : 0);
  const backZ = baseZ + 0.034;

  const IVORY_SUN: Rgb = [248, 242, 224];
  const CREAM_MID: Rgb = [234, 228, 214];
  const GLACIER_SHADOW: Rgb = [174, 198, 220];

  const furMat: SculptMaterial = {
    base: IVORY_SUN,
    fallback: PAL_IVORY,
    spec: 0.12,
    specPower: 14,
    rim: 0.38,
    grain: 4.5,
    rgbShader: (p, n) => {
      const coolT =
        smoothstep(0.32, -0.58, n[2]) * 0.75 + smoothstep(baseZ, baseZ - 0.16, p[2]) * 0.35;
      const warmSun = smoothstep(0.25, 0.9, n[2]);
      const tuft = valueNoise3(p[0] * 20, p[1] * 20, p[2] * 20, 211) * 0.055;
      let col = mixRgb(CREAM_MID, IVORY_SUN, warmSun);
      col = mixRgb(col, GLACIER_SHADOW, clamp(coolT, 0, 0.88));
      return shadeRgb(col, 1 + tuft);
    },
  };

  const earInnerMat: SculptMaterial = {
    base: [188, 184, 192],
    fallback: PAL_STONE,
    spec: 0.06,
    rim: 0.24,
    grain: 3,
  };

  const mesh: SculptMesh = [];

  // Massive pear-shaped polar bear torso: towering rump tapering smoothly toward athletic shoulders
  mesh.push(
    ...sculptTorsoLoft(
      [
        {
          center: [-bodyLen * 0.56, 0, backZ - 0.012],
          ry: bodyW * 0.84,
          rzTop: bodyD * 0.84,
          rzBot: bodyD * 0.76,
        },
        {
          center: [-bodyLen * 0.3, 0, backZ + 0.026],
          ry: bodyW * 1.12,
          rzTop: bodyD * 1.08,
          rzBot: bodyD * 0.98,
        },
        {
          center: [0.02, 0, baseZ + 0.014 + breath],
          ry: bodyW * 1.04,
          rzTop: bodyD * 1.02,
          rzBot: bodyD * 0.94,
        },
        {
          center: [bodyLen * 0.3, 0, frontZ + 0.012 + breath],
          ry: bodyW * 0.96,
          rzTop: bodyD * 0.95,
          rzBot: bodyD * 0.88,
        },
        {
          center: [bodyLen * 0.54, 0, frontZ - 0.004],
          ry: bodyW * 0.76,
          rzTop: bodyD * 0.78,
          rzBot: bodyD * 0.72,
        },
      ],
      furMat,
      14,
      0.048,
      0.048,
    ),
  );

  // Signature elongated, tapered polar bear neck & hydrodynamic Roman-nosed head
  const neckReach = stalk ? 0.08 : 0;
  const headZOff = grazes
    ? -0.145 - nibble * 0.032
    : asleep
      ? -0.13
      : stalk
        ? -0.025
        : play
          ? 0.075
          : 0.01 + wave * 0.018;
  const n0: Vec3 = [bodyLen * 0.44, 0, frontZ + 0.02];
  const n1: Vec3 = [
    bodyLen * 0.64 + neckReach * 0.5,
    wave * 0.018,
    frontZ + 0.045 + headZOff * 0.5,
  ];
  const headPos: Vec3 = [bodyLen * 0.84 + neckReach, wave * 0.028, frontZ + 0.068 + headZOff];

  mesh.push(
    ...sculptTube(
      [n0, n1, headPos],
      [
        [bodyW * 0.72, bodyD * 0.74],
        [bodyW * 0.58, bodyD * 0.6],
        [bodyW * 0.46, bodyD * 0.48],
      ],
      furMat,
      11,
      'both',
    ),
  );

  // Tapered elongated arctic skull + Roman snout
  const hR = isCub ? 0.095 : 0.092;
  mesh.push(
    ...sculptEllipsoid(
      [headPos[0] + 0.032, headPos[1], headPos[2] + 0.008],
      [hR * 1.28, hR * 0.92, hR * 0.88],
      furMat,
      7,
      11,
    ),
    // Elongated tapered snout bridge
    ...sculptTube(
      [
        [headPos[0] + 0.06, headPos[1], headPos[2] + 0.002],
        [headPos[0] + 0.145, headPos[1], headPos[2] - 0.012],
        [headPos[0] + 0.192, headPos[1], headPos[2] - 0.022],
      ],
      [
        [hR * 0.62, hR * 0.56],
        [hR * 0.48, hR * 0.44],
        [hR * 0.34, hR * 0.34],
      ],
      furMat,
      9,
      'both',
    ),
    // Prominent glossy jet-black button nose
    ...sculptEllipsoid(
      [headPos[0] + 0.214, headPos[1], headPos[2] - 0.016],
      [0.026, 0.03, 0.025],
      NOSE_BLACK,
      6,
      9,
    ),
    // Dark polar bear lip line
    ...sculptEllipsoid(
      [headPos[0] + 0.162, headPos[1], headPos[2] - 0.044],
      [0.052, 0.032, 0.016],
      PAD_DARK,
      4,
      8,
    ),
  );

  for (const side of SIDES) {
    addEye(
      mesh,
      [headPos[0] + 0.096, headPos[1] + side * hR * 0.62, headPos[2] + hR * 0.34],
      [0.018, 0.016, 0.018],
      side,
      EYE_DARK,
    );
    // Small rounded furry arctic ears set back on skull
    mesh.push(
      ...sculptCuppedEar(
        [headPos[0] - 0.018, headPos[1] + side * hR * 0.66, headPos[2] + hR * 0.64],
        [headPos[0] - 0.03, headPos[1] + side * hR * 0.88, headPos[2] + hR * 1.02],
        side,
        0.032,
        0.016,
        furMat,
        earInnerMat,
      ),
    );
  }

  // Broad padded snowshoe / swimming paws & hefty limbs
  const stride = stalk ? 0.16 : play ? 0.15 : m.stride ? 0.135 : 0;
  const clearance = stalk ? 0.05 : play ? 0.095 : m.stride ? 0.054 : 0;
  const legs: readonly (readonly [end: -1 | 1, side: -1 | 1, phase: number])[] = [
    [1, -1, 0],
    [1, 1, 0.5],
    [-1, -1, 0.72],
    [-1, 1, 0.22],
  ];
  for (const [end, side, phase] of legs) {
    const step =
      m.stride && !asleep ? stepFoot(m.cycle, phase, stride, clearance) : { x: 0, lift: 0 };
    const hipX = end > 0 ? bodyLen * 0.32 : -bodyLen * 0.38;
    const hipZ = (end > 0 ? frontZ : backZ) - bodyD * 0.36;
    const footX = asleep ? hipX + end * 0.1 : hipX + step.x + (stalk && end > 0 ? 0.05 : 0);
    const splashLift = play && end > 0 && side === -1 ? Math.max(0, wave) * 0.11 : 0;
    addQuadrupedLeg(mesh, {
      hip: [hipX, side * bodyW * 0.76, hipZ],
      foot: [
        footX + splashLift * 0.4,
        side * bodyW * 0.82,
        asleep ? 0.022 : Math.max(0.02, step.lift + splashLift),
      ],
      end,
      side,
      asleep,
      lift: step.lift,
      upperR: 0.072,
      midR: 0.058,
      ankleR: 0.048,
      matUpper: furMat,
      pawMat: furMat,
      pawScale: [1.68, 1.48, 0.68],
      footKind: 'clawed',
      plantigrade: true,
    });
  }

  // Short fluffy round arctic bobtail
  mesh.push(
    ...sculptEllipsoid([-bodyLen * 0.6, 0, backZ - 0.008], [0.048, 0.044, 0.044], furMat, 5, 8),
  );

  return mesh;
}

// ============================================================================
// 3. HIPPOPOTAMUS — Barrel-chested heavyweight with massive broad squared snout,
//    raised nostril turrets & eye domes, plum-charcoal glossy wet hide with
//    rosy-tan underbelly/ear shading, stubby muscular legs, yawning tusk play!
// ============================================================================
function buildHippopotamus(
  pose: AnimalPose,
  frame: number,
  variant: AnimalSpriteVariant,
): SculptMesh {
  const m = animalMotion(pose, frame);
  const { asleep, stalk, play, breath, wave, nibble } = m;
  const isCalf = variant === 'juvenile';
  const grazes = pose === 'eat';

  const legH = isCalf ? 0.135 : 0.148;
  const bodyLen = isCalf ? 0.37 : 0.425;
  const bodyW = isCalf ? 0.185 : 0.206;
  const bodyD = isCalf ? 0.188 : 0.208;

  const baseZ = asleep
    ? bodyD * 0.76
    : legH + bodyD * 0.66 - (stalk ? 0.032 : 0) + (play ? Math.abs(wave) * 0.028 : 0);

  const PLUM_TOP: Rgb = [92, 74, 86];
  const SLATE_MID: Rgb = [72, 58, 68];
  const ROSY_BELLY: Rgb = [174, 126, 122];

  const hideMat: SculptMaterial = {
    base: PLUM_TOP,
    fallback: PAL_SLATE,
    spec: 0.38,
    specPower: 26,
    rim: 0.3,
    grain: 2.5,
    rgbShader: (p, n) => {
      const bellyT = smoothstep(baseZ - 0.035, baseZ - 0.145, p[2]);
      const flankT = smoothstep(0.65, -0.25, n[2]);
      // Subtle neck/haunch skin-fold crease shading
      const fold =
        0.08 * Math.sin((p[0] - 0.12) * 32) * smoothstep(0.18, 0.02, Math.abs(p[0] - 0.12));
      const grain = valueNoise3(p[0] * 18, p[1] * 18, p[2] * 18, 307) * 0.05;
      let col = mixRgb(PLUM_TOP, SLATE_MID, flankT * 0.55);
      col = mixRgb(col, ROSY_BELLY, bellyT * 0.88);
      return shadeRgb(col, 1 + grain - fold);
    },
  };

  const rosyMat: SculptMaterial = {
    base: [182, 130, 128],
    fallback: PAL_SKIN,
    spec: 0.32,
    specPower: 22,
    rim: 0.28,
    grain: 2,
  };

  const mouthInnerMat: SculptMaterial = {
    base: [188, 92, 102],
    fallback: PAL_PINK,
    spec: 0.42,
    specPower: 28,
    rim: 0.18,
    grain: 1.5,
  };

  const mesh: SculptMesh = [];

  // Massive barrel-chested drum torso hanging low between stubby muscular legs
  mesh.push(
    ...sculptTorsoLoft(
      [
        {
          center: [-bodyLen * 0.54, 0, baseZ - 0.008],
          ry: bodyW * 0.84,
          rzTop: bodyD * 0.86,
          rzBot: bodyD * 0.78,
        },
        {
          center: [-bodyLen * 0.28, 0, baseZ + 0.018],
          ry: bodyW * 1.05,
          rzTop: bodyD * 1.02,
          rzBot: bodyD * 0.96,
          topPinch: 1.15,
        },
        {
          center: [0.02, 0, baseZ + 0.012 + breath],
          ry: bodyW * 1.12,
          rzTop: bodyD * 1.04,
          rzBot: bodyD * 1.04,
          topPinch: 1.2,
        },
        {
          center: [bodyLen * 0.3, 0, baseZ + 0.016 + breath],
          ry: bodyW * 1.04,
          rzTop: bodyD * 1.0,
          rzBot: bodyD * 0.95,
          topPinch: 1.12,
        },
        {
          center: [bodyLen * 0.52, 0, baseZ + 0.01],
          ry: bodyW * 0.9,
          rzTop: bodyD * 0.88,
          rzBot: bodyD * 0.84,
        },
      ],
      hideMat,
      16,
      0.045,
      0.045,
    ),
  );

  // Heavy muscular neck roll & enormous broad squared-off hippo head + snout
  const jawOpen = play ? 0.042 + 0.032 * (0.5 + 0.5 * wave) : grazes ? 0.024 + nibble * 0.02 : 0;
  const headZ =
    baseZ +
    (asleep
      ? -0.055
      : grazes
        ? -0.055 - nibble * 0.025
        : stalk
          ? 0.035
          : play
            ? 0.04
            : 0.01 + wave * 0.012);
  const headX = bodyLen * 0.58;

  // Heavy neck collar fold
  mesh.push(
    ...sculptEllipsoid(
      [bodyLen * 0.49, 0, headZ - 0.008],
      [0.105, bodyW * 0.82, bodyD * 0.76],
      hideMat,
      7,
      12,
    ),
  );

  // Broad cranium + raised jaw cheeks
  mesh.push(
    ...sculptEllipsoid(
      [headX + 0.06, 0, headZ + 0.024],
      [0.135, bodyW * 0.76, bodyD * 0.62],
      hideMat,
      8,
      12,
    ),
    // Enormous broad squared upper snout (classic hippo twin-bulge muzzle!)
    ...sculptEllipsoid(
      [headX + 0.195, 0, headZ + 0.012 + jawOpen * 0.75],
      [0.135, bodyW * 0.74, bodyD * 0.44],
      hideMat,
      8,
      12,
    ),
  );
  // Twin fleshy snout cheek-bulges + raised nostril turrets on top of broad muzzle
  for (const side of SIDES) {
    mesh.push(
      ...sculptEllipsoid(
        [headX + 0.265, side * bodyW * 0.42, headZ + 0.008 + jawOpen * 0.8],
        [0.072, 0.062, 0.058],
        hideMat,
        6,
        10,
      ),
      // Raised nostril dome
      ...sculptEllipsoid(
        [headX + 0.275, side * bodyW * 0.26, headZ + 0.062 + jawOpen * 0.82],
        [0.032, 0.026, 0.024],
        hideMat,
        5,
        8,
      ),
      ...sculptEllipsoid(
        [headX + 0.295, side * bodyW * 0.26, headZ + 0.064 + jawOpen * 0.82],
        [0.014, 0.014, 0.012],
        NOSE_BLACK,
        4,
        6,
      ),
      // Periscope-style raised eye dome high on skull!
      ...sculptEllipsoid(
        [headX + 0.092, side * bodyW * 0.44, headZ + 0.102],
        [0.042, 0.036, 0.038],
        hideMat,
        6,
        9,
      ),
    );
    addEye(
      mesh,
      [headX + 0.118, side * bodyW * 0.5, headZ + 0.106],
      [0.02, 0.018, 0.02],
      side,
      EYE_DARK,
    );
    // Small neat pink-lined rounded hippo ears on top of skull
    mesh.push(
      ...sculptCuppedEar(
        [headX - 0.01, side * bodyW * 0.44, headZ + 0.112],
        [headX - 0.018, side * bodyW * 0.56, headZ + 0.172],
        side,
        0.028,
        0.014,
        hideMat,
        rosyMat,
      ),
    );
  }

  // Heavy rosy-shaded lower jaw (opens wide during joyous hippo yawn in play!)
  mesh.push(
    ...sculptEllipsoid(
      [headX + 0.185, 0, headZ - 0.056 - jawOpen * 0.72],
      [0.125, bodyW * 0.66, bodyD * 0.32],
      rosyMat,
      6,
      10,
    ),
  );
  if (jawOpen > 0.015) {
    // Rosy inner mouth cavity & iconic pale ivory lower hippo tusks!
    mesh.push(
      ...sculptEllipsoid(
        [headX + 0.165, 0, headZ - 0.018],
        [0.095, bodyW * 0.5, jawOpen * 0.95],
        mouthInnerMat,
        5,
        8,
      ),
    );
    for (const side of SIDES) {
      mesh.push(
        ...sculptTube(
          [
            [headX + 0.255, side * bodyW * 0.36, headZ - 0.042 - jawOpen * 0.6],
            [headX + 0.278, side * bodyW * 0.38, headZ - 0.005 - jawOpen * 0.15],
          ],
          [0.016, 0.008],
          TOOTH_IVORY,
          6,
          'end',
        ),
      );
    }
  }

  // Stubby muscular columnar legs with 4 pale toenails
  const stride = m.stride ? (stalk ? 0.12 : 0.1) : 0;
  const clearance = m.stride ? 0.032 : 0;
  const legs: readonly (readonly [end: -1 | 1, side: -1 | 1, phase: number])[] = [
    [1, -1, 0],
    [1, 1, 0.5],
    [-1, -1, 0.68],
    [-1, 1, 0.18],
  ];
  for (const [end, side, phase] of legs) {
    const step =
      m.stride && !asleep ? stepFoot(m.cycle, phase, stride, clearance) : { x: 0, lift: 0 };
    const hipX = end > 0 ? bodyLen * 0.32 : -bodyLen * 0.34;
    const hipZ = baseZ - bodyD * 0.42;
    addQuadrupedLeg(mesh, {
      hip: [hipX, side * bodyW * 0.68, hipZ],
      foot: [hipX + step.x, side * bodyW * 0.72, asleep ? 0.018 : Math.max(0.016, step.lift)],
      end,
      side,
      asleep,
      lift: step.lift,
      upperR: 0.078,
      midR: 0.066,
      ankleR: 0.058,
      matUpper: hideMat,
      footKind: 'column',
      nailCount: 4,
    });
  }

  // Short paddle tail flicking gently
  const tailFlick = 0.042 * Math.sin(m.cycle * TAU * 2);
  mesh.push(
    ...sculptTube(
      [
        [-bodyLen * 0.54, 0, baseZ + 0.01],
        [-bodyLen * 0.63, tailFlick * 0.5, baseZ - 0.055],
        [-bodyLen * 0.66, tailFlick, baseZ - 0.11],
      ],
      [0.024, 0.018, 0.02],
      hideMat,
      7,
      'both',
    ),
  );

  return mesh;
}

// ============================================================================
// 4. BLACK RHINOCEROS — Armored sculptural silhouette with layered hide plates,
//    towering muscular shoulder hump, iconic dual curved keratin horns,
//    pointed prehensile browsing lip, alert cupped ears, basalt-grey shading
// ============================================================================
function buildBlackRhinoceros(
  pose: AnimalPose,
  frame: number,
  variant: AnimalSpriteVariant,
): SculptMesh {
  const m = animalMotion(pose, frame);
  const { asleep, stalk, play, breath, wave, nibble } = m;
  const isCalf = variant === 'juvenile';
  const grazes = pose === 'eat';

  const legH = isCalf ? 0.195 : 0.22;
  const bodyLen = isCalf ? 0.37 : 0.43;
  const bodyW = isCalf ? 0.158 : 0.178;
  const bodyD = isCalf ? 0.168 : 0.188;

  const playBounce = play ? Math.abs(wave) * 0.036 : 0;
  const baseZ = asleep ? bodyD * 0.72 : legH + bodyD * 0.62 - (stalk ? 0.024 : 0) + playBounce;

  const BASALT_TOP: Rgb = [118, 114, 110];
  const BASALT_MID: Rgb = [92, 88, 90];
  const CREASE_DARK: Rgb = [58, 56, 62];
  const DUSTY_BELLY: Rgb = [114, 104, 92];

  const armorMat: SculptMaterial = {
    base: BASALT_TOP,
    fallback: PAL_STONE,
    spec: 0.18,
    specPower: 18,
    rim: 0.32,
    grain: 5,
    rgbShader: (p, n) => {
      // Layered armor fold creases behind shoulders & ahead of hindquarters!
      const shoulderCrease = Math.exp(-Math.pow((p[0] - 0.1) / 0.026, 2));
      const haunchCrease = Math.exp(-Math.pow((p[0] + 0.11) / 0.026, 2));
      const crease = clamp(shoulderCrease + haunchCrease, 0, 1);
      const bellyDust = smoothstep(baseZ - 0.04, baseZ - 0.14, p[2]);
      const leathery = valueNoise3(p[0] * 24, p[1] * 24, p[2] * 24, 409) * 0.065;
      let col = mixRgb(BASALT_MID, BASALT_TOP, smoothstep(-0.2, 0.75, n[2]));
      col = mixRgb(col, DUSTY_BELLY, bellyDust * 0.45);
      col = mixRgb(col, CREASE_DARK, crease * 0.72);
      return shadeRgb(col, 1 + leathery);
    },
  };

  const hornMat: SculptMaterial = {
    base: [188, 176, 152],
    fallback: PAL_IVORY,
    spec: 0.42,
    specPower: 26,
    rim: 0.32,
    grain: 3,
    rgbShader: (p) => {
      // Weathered charcoal horn base blending cleanly to pale sculpted keratin-ivory tip
      const tipLight = smoothstep(baseZ - 0.01, baseZ + 0.24, p[2]);
      return mixRgb([84, 78, 74], [224, 212, 186], tipLight);
    },
  };

  const earInnerMat: SculptMaterial = {
    base: [128, 114, 110],
    fallback: PAL_STONE,
    spec: 0.1,
    rim: 0.22,
    grain: 3,
  };

  const mesh: SculptMesh = [];

  // Armored torso with prominent tall nuchal/shoulder hump & deep barreled flanks
  mesh.push(
    ...sculptTorsoLoft(
      [
        {
          center: [-bodyLen * 0.56, 0, baseZ - 0.014],
          ry: bodyW * 0.78,
          rzTop: bodyD * 0.82,
          rzBot: bodyD * 0.74,
        },
        {
          center: [-bodyLen * 0.32, 0, baseZ + 0.016],
          ry: bodyW * 1.0,
          rzTop: bodyD * 1.02,
          rzBot: bodyD * 0.92,
        },
        {
          center: [-0.02, 0, baseZ + 0.01 + breath],
          ry: bodyW * 1.08,
          rzTop: bodyD * 0.98,
          rzBot: bodyD * 1.0,
          topPinch: 1.15,
        },
        // Powerful Black Rhino shoulder hump!
        {
          center: [bodyLen * 0.26, 0, baseZ + 0.048 + breath],
          ry: bodyW * 1.04,
          rzTop: bodyD * 1.18,
          rzBot: bodyD * 0.94,
        },
        {
          center: [bodyLen * 0.48, 0, baseZ + 0.02],
          ry: bodyW * 0.84,
          rzTop: bodyD * 0.94,
          rzBot: bodyD * 0.82,
        },
      ],
      armorMat,
      15,
      0.045,
      0.045,
    ),
  );

  // Sculpted overlapping armor shield plates (shoulder shield & rump shield ridges!)
  mesh.push(
    ...sculptEllipsoid(
      [bodyLen * 0.28, 0, baseZ + 0.018],
      [0.095, bodyW * 1.07, bodyD * 1.02],
      armorMat,
      7,
      12,
    ),
    ...sculptEllipsoid(
      [-bodyLen * 0.3, 0, baseZ + 0.012],
      [0.095, bodyW * 1.04, bodyD * 0.96],
      armorMat,
      7,
      12,
    ),
  );

  // Massive lowered armored head slung from shoulder hump
  const headDrop = grazes
    ? -0.115 - nibble * 0.032
    : asleep
      ? -0.11
      : stalk
        ? -0.075
        : play
          ? 0.065 + wave * 0.035
          : wave * 0.014;
  const headBase: Vec3 = [bodyLen * 0.56, 0, baseZ + 0.012 + headDrop * 0.65];
  const snoutTip: Vec3 = [bodyLen * 0.96, wave * 0.015, baseZ - 0.055 + headDrop];

  mesh.push(
    ...sculptTube(
      [[bodyLen * 0.42, 0, baseZ + 0.035], headBase, lerpVec(headBase, snoutTip, 0.55), snoutTip],
      [
        [bodyW * 0.72, bodyD * 0.84],
        [bodyW * 0.62, bodyD * 0.68],
        [bodyW * 0.5, bodyD * 0.52],
        [bodyW * 0.36, bodyD * 0.38],
      ],
      armorMat,
      11,
      'both',
    ),
  );

  // Signature pointed prehensile upper browsing lip of the Black Rhinoceros!
  mesh.push(
    ...sculptTube(
      [
        [snoutTip[0] - 0.01, snoutTip[1], snoutTip[2] - 0.008],
        [snoutTip[0] + 0.052, snoutTip[1], snoutTip[2] - 0.022],
        [snoutTip[0] + 0.066, snoutTip[1], snoutTip[2] - 0.044],
      ],
      [0.038, 0.026, 0.014],
      armorMat,
      7,
      'end',
    ),
  );

  // ICONIC DUAL CURVED KERATIN HORNS (dramatic long front horn + shorter rear horn; cute buds on calf!)
  const frontHornLen = isCalf ? 0.06 : 0.295;
  const rearHornLen = isCalf ? 0.032 : 0.138;
  const hornPitch = stalk ? 0.095 : 0; // Lowered forward in charge!
  const fh0: Vec3 = [snoutTip[0] - 0.015, snoutTip[1], snoutTip[2] + 0.045];
  const fh1: Vec3 = [fh0[0] + 0.038 + hornPitch * 0.5, fh0[1], fh0[2] + frontHornLen * 0.48];
  const fh2: Vec3 = [fh0[0] + 0.008 + hornPitch, fh0[1], fh0[2] + frontHornLen];
  mesh.push(
    ...sculptTube(
      [fh0, fh1, fh2],
      [isCalf ? 0.024 : 0.044, isCalf ? 0.016 : 0.03, 0.007],
      hornMat,
      9,
      'both',
    ),
  );
  const rh0: Vec3 = [snoutTip[0] - 0.095, snoutTip[1], snoutTip[2] + 0.068];
  const rh1: Vec3 = [rh0[0] - 0.012 + hornPitch * 0.4, rh0[1], rh0[2] + rearHornLen];
  mesh.push(...sculptTube([rh0, rh1], [isCalf ? 0.018 : 0.034, 0.008], hornMat, 8, 'both'));

  // Alert tubular cupped ears + deep-set dark eyes
  for (const side of SIDES) {
    addEye(
      mesh,
      [headBase[0] + 0.052, side * bodyW * 0.48, headBase[2] + 0.028],
      [0.018, 0.016, 0.018],
      side,
      EYE_DARK,
    );
    mesh.push(
      ...sculptCuppedEar(
        [headBase[0] - 0.036, side * bodyW * 0.44, headBase[2] + 0.096],
        [headBase[0] - 0.052, side * bodyW * 0.62, headBase[2] + 0.192],
        side,
        0.032,
        0.016,
        armorMat,
        earInnerMat,
      ),
    );
  }

  // Heavy pillar legs with 3 pale horn toes
  const stride = stalk ? 0.16 : play ? 0.15 : m.stride ? 0.125 : 0;
  const clearance = stalk ? 0.048 : play ? 0.068 : m.stride ? 0.042 : 0;
  const legs: readonly (readonly [end: -1 | 1, side: -1 | 1, phase: number])[] = [
    [1, -1, 0],
    [1, 1, 0.5],
    [-1, -1, 0.7],
    [-1, 1, 0.2],
  ];
  for (const [end, side, phase] of legs) {
    const step =
      m.stride && !asleep ? stepFoot(m.cycle, phase, stride, clearance) : { x: 0, lift: 0 };
    const hipX = end > 0 ? bodyLen * 0.3 : -bodyLen * 0.34;
    const hipZ = baseZ - bodyD * 0.36;
    addQuadrupedLeg(mesh, {
      hip: [hipX, side * bodyW * 0.72, hipZ],
      foot: [hipX + step.x, side * bodyW * 0.76, asleep ? 0.02 : Math.max(0.018, step.lift)],
      end,
      side,
      asleep,
      lift: step.lift,
      upperR: 0.078,
      midR: 0.062,
      ankleR: 0.052,
      matUpper: armorMat,
      footKind: 'column',
      nailCount: 3,
    });
  }

  // Thin tufted tail (flicks upright during play!)
  const tailUp = play ? 0.14 : 0;
  mesh.push(
    ...sculptTube(
      [
        [-bodyLen * 0.56, 0, baseZ + 0.01],
        [-bodyLen * 0.66, wave * 0.03, baseZ - 0.07 + tailUp * 0.6],
        [-bodyLen * 0.7, wave * 0.05, baseZ - 0.15 + tailUp],
      ],
      [0.018, 0.012, 0.02],
      armorMat,
      6,
      'both',
    ),
  );

  return mesh;
}

// ============================================================================
// 5. GIANT PANDA — Adorable rounded bear silhouette with crisp stark ink-black
//    ears, slanted eye patches, continuous shoulder saddle + forelegs, and black
//    hind legs vs warm creamy-white head & torso; bamboo-munching eat & rolling play!
// ============================================================================
function buildGiantPanda(
  pose: AnimalPose,
  frame: number,
  variant: AnimalSpriteVariant,
): SculptMesh {
  const m = animalMotion(pose, frame);
  const { asleep, stalk, play, breath, wave, nibble } = m;
  const isCub = variant === 'juvenile';
  const eating = pose === 'eat';

  const legH = isCub ? 0.175 : 0.198;
  const bodyLen = isCub ? 0.275 : 0.318;
  const bodyW = isCub ? 0.146 : 0.158;
  const bodyD = isCub ? 0.152 : 0.166;

  const WHITE_PANDA: Rgb = [248, 242, 228];
  const WHITE_SHADOW: Rgb = [202, 200, 198];
  const INK_BLACK: Rgb = [24, 24, 28];
  const BAMBOO_GREEN: Rgb = [68, 168, 56];

  const blackFurMat: SculptMaterial = {
    base: INK_BLACK,
    fallback: PAL_GLOOM,
    spec: 0.14,
    specPower: 16,
    rim: 0.34,
    grain: 3.5,
  };

  const whiteFurMat: SculptMaterial = {
    base: WHITE_PANDA,
    fallback: PAL_WHITE,
    spec: 0.08,
    specPower: 14,
    rim: 0.34,
    grain: 4,
    rgbShader: (p, n) => {
      const tuft = valueNoise3(p[0] * 24, p[1] * 24, p[2] * 24, 521) * 0.045;
      const col = mixRgb(WHITE_SHADOW, WHITE_PANDA, smoothstep(-0.45, 0.55, n[2]));
      return shadeRgb(col, 1 + tuft);
    },
  };

  const bambooMat: SculptMaterial = {
    base: BAMBOO_GREEN,
    fallback: PAL_GRASS,
    spec: 0.28,
    specPower: 22,
    rim: 0.32,
    grain: 2,
  };

  const mesh: SculptMesh = [];

  if (play) {
    // Adorable Giant Panda playful rocking roll on its plush white rump waving all 4 black paws!
    const rock = wave * 0.06;
    const rumpZ = 0.14 + Math.abs(wave) * 0.03;
    const torsoMat: SculptMaterial = {
      ...whiteFurMat,
      rgbShader: (p, n) => {
        const saddle = smoothstep(0.02, 0.065, p[0]) * smoothstep(0.18, 0.13, p[0]);
        const base = mixRgb(WHITE_SHADOW, WHITE_PANDA, smoothstep(-0.4, 0.6, n[2]));
        return mixRgb(base, INK_BLACK, saddle);
      },
    };
    mesh.push(
      ...sculptTorsoLoft(
        [
          {
            center: [-0.14 + rock, 0, rumpZ],
            ry: bodyW * 0.96,
            rzTop: bodyD * 0.95,
            rzBot: bodyD * 0.88,
          },
          {
            center: [0.02 + rock * 0.5, 0, rumpZ + 0.055],
            ry: bodyW * 1.06,
            rzTop: bodyD * 1.02,
            rzBot: bodyD * 0.96,
          },
          {
            center: [0.15, 0, rumpZ + 0.135],
            ry: bodyW * 0.92,
            rzTop: bodyD * 0.9,
            rzBot: bodyD * 0.84,
          },
        ],
        torsoMat,
        14,
        0.04,
        0.04,
      ),
    );
    // Cute waving black legs & arms
    for (const side of SIDES) {
      const kick = Math.sin(m.cycle * TAU + side * 1.2) * 0.06;
      mesh.push(
        ...sculptTube(
          [
            [-0.08 + rock, side * bodyW * 0.78, rumpZ + 0.05],
            [-0.12 + rock + kick, side * (bodyW * 1.05), rumpZ + 0.21 + kick * 0.6],
          ],
          [0.062, 0.052],
          blackFurMat,
          8,
          'both',
        ),
        ...sculptTube(
          [
            [0.12, side * bodyW * 0.78, rumpZ + 0.15],
            [0.2 - kick, side * (bodyW * 1.08), rumpZ + 0.29 - kick * 0.5],
          ],
          [0.058, 0.048],
          blackFurMat,
          8,
          'both',
        ),
      );
    }
    addPandaHead(
      mesh,
      [0.22, wave * 0.03, rumpZ + 0.26],
      isCub ? 0.122 : 0.118,
      whiteFurMat,
      blackFurMat,
    );
    return mesh;
  }

  const sitDrop = eating ? 0.11 : 0;
  const baseZ = asleep ? bodyD * 0.72 : legH + bodyD * 0.6 - (stalk ? 0.03 : 0);
  const frontZ = eating ? baseZ + 0.085 : baseZ;
  const backZ = eating ? baseZ - sitDrop : baseZ;

  // Crisp black shoulder saddle shader across the plump white torso!
  const saddleStart = eating ? bodyLen * 0.06 : bodyLen * 0.08;
  const saddleEnd = bodyLen * 0.44;
  const torsoMat: SculptMaterial = {
    ...whiteFurMat,
    rgbShader: (p, n) => {
      const saddle =
        smoothstep(saddleStart - 0.025, saddleStart + 0.025, p[0]) *
        (1 - smoothstep(saddleEnd - 0.025, saddleEnd + 0.025, p[0]));
      const tuft = valueNoise3(p[0] * 24, p[1] * 24, p[2] * 24, 523) * 0.04;
      let col = mixRgb(WHITE_SHADOW, WHITE_PANDA, smoothstep(-0.45, 0.55, n[2]));
      col = mixRgb(col, INK_BLACK, saddle);
      return shadeRgb(col, 1 + tuft);
    },
  };

  mesh.push(
    ...sculptTorsoLoft(
      [
        {
          center: [-bodyLen * 0.52, 0, backZ - 0.01],
          ry: bodyW * 0.88,
          rzTop: bodyD * 0.88,
          rzBot: bodyD * 0.82,
        },
        {
          center: [-bodyLen * 0.24, 0, backZ + 0.024],
          ry: bodyW * 1.08,
          rzTop: bodyD * 1.04,
          rzBot: bodyD * 1.0,
        },
        {
          center: [0.02, 0, lerp(backZ, frontZ, 0.48) + 0.012 + breath],
          ry: bodyW * 1.06,
          rzTop: bodyD * 1.02,
          rzBot: bodyD * 0.98,
        },
        {
          center: [bodyLen * 0.28, 0, frontZ + 0.018 + breath],
          ry: bodyW * 1.02,
          rzTop: bodyD * 1.0,
          rzBot: bodyD * 0.92,
        },
        {
          center: [bodyLen * 0.48, 0, frontZ + 0.01],
          ry: bodyW * 0.84,
          rzTop: bodyD * 0.84,
          rzBot: bodyD * 0.78,
        },
      ],
      torsoMat,
      14,
      0.044,
      0.044,
    ),
  );

  // Cute round white bobtail
  mesh.push(
    ...sculptEllipsoid(
      [-bodyLen * 0.56, 0, backZ + 0.01],
      [0.045, 0.044, 0.044],
      whiteFurMat,
      5,
      8,
    ),
  );

  // Big plush round white panda head with iconic ink-black ears & slanted eye patches
  const headPos: Vec3 = eating
    ? [bodyLen * 0.56, wave * 0.015, frontZ + 0.13 - nibble * 0.02]
    : [
        bodyLen * 0.6,
        wave * 0.018,
        frontZ + (asleep ? -0.075 : stalk ? 0.025 : 0.08 + wave * 0.012),
      ];
  addPandaHead(mesh, headPos, isCub ? 0.122 : 0.118, whiteFurMat, blackFurMat);

  // Chunky ink-black forelegs & hind legs
  const stride = m.stride ? (stalk ? 0.12 : 0.1) : 0;
  const clearance = m.stride ? 0.042 : 0;
  const legs: readonly (readonly [end: -1 | 1, side: -1 | 1, phase: number])[] = [
    [1, -1, 0],
    [1, 1, 0.5],
    [-1, -1, 0.72],
    [-1, 1, 0.22],
  ];
  for (const [end, side, phase] of legs) {
    if (eating && end > 0) {
      // Forepaws lifted holding lush green bamboo stalk to munch!
      const pawTarget: Vec3 = [
        headPos[0] + 0.095,
        side * 0.056,
        headPos[2] - 0.055 + nibble * 0.022,
      ];
      mesh.push(
        ...sculptTube(
          [[bodyLen * 0.3, side * bodyW * 0.76, frontZ - 0.02], pawTarget],
          [0.062, 0.048],
          blackFurMat,
          8,
          'both',
        ),
      );
      continue;
    }
    const step =
      m.stride && !asleep && !eating
        ? stepFoot(m.cycle, phase, stride, clearance)
        : { x: 0, lift: 0 };
    const hipX = end > 0 ? bodyLen * 0.28 : -bodyLen * 0.32;
    const hipZ = (end > 0 ? frontZ : backZ) - bodyD * 0.34;
    addQuadrupedLeg(mesh, {
      hip: [hipX, side * bodyW * 0.74, hipZ],
      foot: [
        eating ? hipX + 0.14 : asleep ? hipX + end * 0.08 : hipX + step.x,
        side * bodyW * 0.78,
        asleep || eating ? 0.022 : Math.max(0.018, step.lift),
      ],
      end,
      side,
      asleep: asleep || eating,
      lift: step.lift,
      upperR: 0.066,
      midR: 0.054,
      ankleR: 0.046,
      matUpper: blackFurMat,
      pawMat: blackFurMat,
      pawScale: [1.5, 1.32, 0.72],
      plantigrade: true,
    });
  }

  // Lush emerald-green bamboo stalk with crisp leaf blades when munching!
  if (eating) {
    const b0: Vec3 = [headPos[0] + 0.11, -0.095, headPos[2] - 0.14 + nibble * 0.02];
    const b1: Vec3 = [headPos[0] + 0.135, 0.02, headPos[2] - 0.03 + nibble * 0.02];
    const b2: Vec3 = [headPos[0] + 0.165, 0.14, headPos[2] + 0.15 + nibble * 0.02];
    mesh.push(
      ...sculptTube([b0, b1, b2], [0.017, 0.015, 0.012], bambooMat, 6, 'both'),
      ...sculptEllipsoid(
        [b2[0] + 0.025, b2[1] + 0.028, b2[2] + 0.018],
        [0.056, 0.022, 0.016],
        bambooMat,
        4,
        6,
        [0, -0.4, 0.5],
      ),
      ...sculptEllipsoid(
        [b2[0] - 0.015, b2[1] - 0.028, b2[2] + 0.045],
        [0.052, 0.02, 0.015],
        bambooMat,
        4,
        6,
        [0, 0.3, -0.4],
      ),
      ...sculptEllipsoid(
        [b1[0] + 0.032, b1[1] + 0.042, b1[2] + 0.045],
        [0.048, 0.019, 0.014],
        bambooMat,
        4,
        6,
        [0.2, -0.3, 0.6],
      ),
    );
  }

  return mesh;
}

function addPandaHead(
  mesh: SculptMesh,
  headPos: Vec3,
  r: number,
  whiteMat: SculptMaterial,
  blackMat: SculptMaterial,
): void {
  // Plush round domed white skull + chubby white cheeks
  mesh.push(
    ...sculptEllipsoid(headPos, [r * 1.04, r * 1.12, r * 0.98], whiteMat, 8, 12),
    // Soft rounded white muzzle
    ...sculptEllipsoid(
      [headPos[0] + r * 0.82, headPos[1], headPos[2] - r * 0.14],
      [r * 0.52, r * 0.54, r * 0.44],
      whiteMat,
      6,
      10,
    ),
    // Glossy black button nose
    ...sculptEllipsoid(
      [headPos[0] + r * 1.24, headPos[1], headPos[2] - r * 0.06],
      [0.024, 0.028, 0.022],
      NOSE_BLACK,
      5,
      8,
    ),
  );
  for (const side of SIDES) {
    // Signature round ink-black teddy-bear ears!
    mesh.push(
      ...sculptEllipsoid(
        [headPos[0] - r * 0.14, headPos[1] + side * r * 0.82, headPos[2] + r * 0.86],
        [r * 0.36, r * 0.32, r * 0.36],
        blackMat,
        6,
        10,
      ),
      // Iconic slanted oval black eye patches!
      ...sculptEllipsoid(
        [headPos[0] + r * 0.64, headPos[1] + side * r * 0.58, headPos[2] + r * 0.16],
        [r * 0.34, r * 0.3, r * 0.38],
        blackMat,
        6,
        10,
        [side * 0.32, 0.18, 0],
      ),
    );
    addEye(
      mesh,
      [headPos[0] + r * 0.88, headPos[1] + side * r * 0.64, headPos[2] + r * 0.22],
      [0.018, 0.016, 0.018],
      side,
      EYE_DARK,
    );
  }
}

// ============================================================================
// 6. GREATER FLAMINGO — Tall slender coral-pink wading bird with crimson &
//    black wing edges, sinuous S-curved neck, downward-bent black-tipped pink
//    beak, ultra-slender rose-pink legs (iconic ONE-LEG idle/sleep pose!),
//    upside-down water filter-feeding (eat) & flamboyant wing salute (play)!
// ============================================================================
function buildGreaterFlamingo(
  pose: AnimalPose,
  frame: number,
  variant: AnimalSpriteVariant,
): SculptMesh {
  const m = animalMotion(pose, frame);
  const { asleep, stalk, play, breath, wave, nibble } = m;
  const isChick = variant === 'juvenile';
  const eating = pose === 'eat';
  const oneLeg = pose === 'idle' || asleep;

  const legH = isChick ? 0.26 : 0.42;
  const bodyZ = legH + 0.065 + (play ? Math.abs(wave) * 0.025 : 0);

  const CORAL_SUN: Rgb = isChick ? [222, 220, 218] : [252, 152, 154];
  const SALMON_MID: Rgb = isChick ? [188, 188, 192] : [240, 114, 128];
  const BLUSH_LIGHT: Rgb = isChick ? [238, 236, 232] : [254, 212, 206];
  const CRIMSON_WING: Rgb = isChick ? [162, 162, 168] : [218, 46, 66];
  const BLACK_TIP: Rgb = [22, 20, 24];

  const plumageMat: SculptMaterial = {
    base: CORAL_SUN,
    fallback: isChick ? PAL_WHITE : PAL_PINK,
    spec: 0.14,
    specPower: 18,
    rim: 0.36,
    grain: 3.5,
    rgbShader: (p, n) => {
      const breastBlush = smoothstep(-0.02, 0.12, p[0]) * smoothstep(0.1, -0.5, n[2]);
      const feather = valueNoise3(p[0] * 30, p[1] * 30, p[2] * 30, 613) * 0.045;
      let col = mixRgb(SALMON_MID, CORAL_SUN, smoothstep(-0.35, 0.65, n[2]));
      col = mixRgb(col, BLUSH_LIGHT, breastBlush * 0.55);
      return shadeRgb(col, 1 + feather);
    },
  };

  const wingMat: SculptMaterial = {
    base: CRIMSON_WING,
    fallback: isChick ? PAL_STONE : PAL_RED,
    spec: 0.16,
    specPower: 20,
    rim: 0.34,
    grain: 3,
    rgbShader: (p) => {
      // Crisp coral shoulder -> vivid crimson coverts -> sharp jet-black flight feather tips!
      const rearTip = smoothstep(-0.045, -0.115, p[0]);
      const shoulderCoral = smoothstep(0.01, 0.09, p[0]);
      let col = mixRgb(CRIMSON_WING, CORAL_SUN, shoulderCoral * 0.65);
      if (!isChick) col = mixRgb(col, BLACK_TIP, rearTip * 0.98);
      return col;
    },
  };

  const legMat: SculptMaterial = {
    base: isChick ? [116, 114, 120] : [238, 124, 148],
    fallback: isChick ? PAL_STONE : PAL_PINK,
    spec: 0.24,
    specPower: 22,
    rim: 0.28,
    grain: 1.5,
  };

  const beakBaseMat: SculptMaterial = {
    base: isChick ? [102, 102, 108] : [250, 178, 186],
    fallback: isChick ? PAL_STONE : PAL_PINK,
    spec: 0.42,
    specPower: 28,
    rim: 0.24,
    grain: 1,
  };

  const beakTipMat: SculptMaterial = {
    base: BLACK_TIP,
    fallback: PAL_GLOOM,
    spec: 0.48,
    specPower: 30,
    rim: 0.2,
    grain: 1,
  };

  const mesh: SculptMesh = [];

  // Compact graceful teardrop feathered body
  mesh.push(
    ...sculptTorsoLoft(
      [
        { center: [-0.18, 0, bodyZ - 0.02], ry: 0.032, rzTop: 0.036, rzBot: 0.028 },
        { center: [-0.09, 0, bodyZ + 0.015], ry: 0.084, rzTop: 0.082, rzBot: 0.072 },
        { center: [0.02, 0, bodyZ + 0.018 + breath], ry: 0.092, rzTop: 0.088, rzBot: 0.086 },
        { center: [0.12, 0, bodyZ + 0.022], ry: 0.072, rzTop: 0.072, rzBot: 0.076 },
      ],
      plumageMat,
      12,
      0.03,
      0.03,
    ),
  );

  // Layered crimson-and-black folded wings (or spread wide in flamboyant courtship salute during play!)
  for (const side of SIDES) {
    if (play) {
      const flap = 0.06 * Math.sin(m.cycle * TAU);
      mesh.push(
        ...sculptEllipsoid(
          [-0.03, side * 0.17, bodyZ + 0.14 + flap],
          [0.14, 0.15, 0.032],
          wingMat,
          6,
          10,
          [side * (0.72 + flap * 2.5), -0.18, side * -0.15],
        ),
      );
    } else {
      const stalkLift = stalk ? 0.035 : 0;
      mesh.push(
        ...sculptEllipsoid(
          [-0.035, side * (0.078 + stalkLift * 0.6), bodyZ + 0.02 + stalkLift],
          [0.148, 0.034, 0.076],
          wingMat,
          6,
          10,
          [side * (0.14 + stalkLift * 3), -0.08, 0],
        ),
      );
    }
  }

  // Ultra-slender long rose-pink stilt legs with swollen ankle joints & webbed feet!
  const stride = m.stride ? (stalk ? 0.14 : 0.11) : 0;
  const clearance = m.stride ? 0.058 : 0;
  for (const side of SIDES) {
    const hip: Vec3 = [0.0, side * 0.042, bodyZ - 0.052];
    if (oneLeg && side === 1) {
      // Iconic ONE-LEG resting pose: right/left leg neatly tucked up under coral belly!
      const knee: Vec3 = [-0.048, side * 0.046, bodyZ - 0.16];
      const tuckedFoot: Vec3 = [0.032, side * 0.044, bodyZ - 0.095];
      mesh.push(
        ...sculptTube([hip, knee, tuckedFoot], [0.017, 0.014, 0.011], legMat, 7, 'both'),
        ...sculptEllipsoid(knee, [0.018, 0.018, 0.018], legMat, 4, 6),
      );
      continue;
    }
    const phase = side < 0 ? 0 : 0.5;
    const step =
      m.stride && !oneLeg ? stepFoot(m.cycle, phase, stride, clearance) : { x: 0, lift: 0 };
    const footX = step.x;
    const footY = oneLeg ? 0 : side * 0.044;
    const footZ = Math.max(0.01, step.lift);
    // Flamingo backward-bending intertarsal ("ankle") joint mid-way down the stilt leg
    const ankle: Vec3 = [
      lerp(hip[0], footX, 0.48) - 0.024,
      lerp(hip[1], footY, 0.5),
      lerp(hip[2], footZ, 0.5),
    ];
    mesh.push(
      ...sculptTube([hip, ankle, [footX, footY, footZ]], [0.018, 0.013, 0.011], legMat, 7, 'both'),
      // Swollen pink flamingo ankle knob
      ...sculptEllipsoid(ankle, [0.018, 0.018, 0.018], legMat, 4, 6),
      // Webbed rose-pink wading foot
      ...sculptEllipsoid([footX + 0.022, footY, footZ], [0.044, 0.036, 0.01], legMat, 4, 7),
    );
  }

  // Graceful S-CURVED flamingo neck + sculpted head + downward-bent black-tipped beak
  let neckPts: Vec3[];
  let headPos: Vec3;
  let beakDir: 'down' | 'upside-down' | 'tucked' = 'down';
  const sway = wave * 0.022;

  if (asleep) {
    // Neck curled gracefully backwards, head tucked into sunlit coral back feathers!
    headPos = [-0.04, 0.024, bodyZ + 0.096];
    neckPts = [
      [0.11, 0, bodyZ + 0.025],
      [0.145, 0.028, bodyZ + 0.088],
      [0.095, 0.046, bodyZ + 0.145],
      [0.01, 0.042, bodyZ + 0.132],
      headPos,
    ];
    beakDir = 'tucked';
  } else if (eating) {
    // Classic upside-down filter-feeding arch sweeping beak through water at z ~ 0.04!
    const sweep = Math.sin(m.cycle * TAU) * 0.045;
    headPos = [0.22 + nibble * 0.02, sweep, 0.085];
    neckPts = [
      [0.11, 0, bodyZ + 0.02],
      [0.19, sweep * 0.25, bodyZ - 0.04],
      [0.24, sweep * 0.5, bodyZ * 0.55],
      [0.235, sweep * 0.78, bodyZ * 0.28],
      headPos,
    ];
    beakDir = 'upside-down';
  } else {
    // Elegant tall S-curved neck (stretched extra proud during play!)
    const stretch = play ? 0.07 : stalk ? -0.02 : 0;
    const fwd = stalk ? 0.075 : 0;
    const topZ = bodyZ + (isChick ? 0.19 : 0.31) + stretch;
    headPos = [0.155 + fwd, sway, topZ];
    neckPts = [
      [0.105, 0, bodyZ + 0.022],
      [0.165 + fwd * 0.4, sway * 0.2, bodyZ + 0.075],
      [0.125 + fwd * 0.6, sway * 0.5, bodyZ + 0.155 + stretch * 0.4],
      [0.105 + fwd * 0.8, sway * 0.8, bodyZ + 0.24 + stretch * 0.75],
      headPos,
    ];
  }

  mesh.push(
    ...sculptTube(neckPts, [0.036, 0.024, 0.021, 0.02, 0.022], plumageMat, 8, 'both'),
    // Small sculpted bird cranium
    ...sculptEllipsoid(headPos, [0.046, 0.036, 0.038], plumageMat, 6, 9),
  );

  if (beakDir !== 'tucked') {
    for (const side of SIDES) {
      addEye(
        mesh,
        [headPos[0] + 0.018, headPos[1] + side * 0.028, headPos[2] + 0.01],
        [0.01, 0.009, 0.01],
        side,
        EYE_FLAMINGO,
      );
    }
    if (beakDir === 'upside-down') {
      // Bent beak dipping smoothly backward into shallow water
      mesh.push(
        ...sculptTube(
          [
            [headPos[0] + 0.028, headPos[1], headPos[2] - 0.01],
            [headPos[0] + 0.018, headPos[1], headPos[2] - 0.048],
          ],
          [0.018, 0.014],
          beakBaseMat,
          7,
          'start',
        ),
        ...sculptTube(
          [
            [headPos[0] + 0.018, headPos[1], headPos[2] - 0.048],
            [headPos[0] - 0.012, headPos[1], headPos[2] - 0.068],
          ],
          [0.014, 0.006],
          beakTipMat,
          7,
          'end',
        ),
      );
    } else {
      // Iconic sharply downward-hooked pink-base + jet-black-tip filter beak!
      const b0: Vec3 = [headPos[0] + 0.036, headPos[1], headPos[2] + 0.002];
      const bMid: Vec3 = [headPos[0] + 0.082, headPos[1], headPos[2] - 0.008];
      const bTip: Vec3 = [headPos[0] + 0.088, headPos[1], headPos[2] - 0.056];
      mesh.push(
        ...sculptTube([b0, bMid], [0.019, 0.015], beakBaseMat, 7, 'start'),
        ...sculptTube([bMid, bTip], [0.015, 0.006], beakTipMat, 7, 'end'),
      );
    }
  }

  return mesh;
}

// ============================================================================
// 7. WESTERN GORILLA — Sexually dimorphic (`SPECIES_WITH_FEMALE_ART`)!
//    - Adult Male (`adult`): Massive broad-chested Silverback with domed sagittal
//      crest & luminous sunlit silver-grey saddle across back and shoulders
//    - Adult Female (`female`): Distinct smaller, sleeker uniform dark-coated female
//    - Juvenile (`juvenile`): Playful compact young dark gorilla
//    - Knuckle-walking gait (walk) & iconic upright CHEST-BEATING display (play)!
// ============================================================================
function buildWesternGorilla(
  pose: AnimalPose,
  frame: number,
  variant: AnimalSpriteVariant,
): SculptMesh {
  const m = animalMotion(pose, frame);
  const { asleep, stalk, play, breath, wave, nibble } = m;
  const isSilverback = variant === 'adult';
  const isFemale = variant === 'female';
  const isJuvenile = variant === 'juvenile';
  const eating = pose === 'eat';

  // Noticeably larger broad-chested silverback vs smaller sleeker female
  const bulk = isSilverback ? 1.0 : isFemale ? 0.84 : 0.86;
  const bodyW = 0.172 * bulk;
  const bodyD = 0.168 * bulk;

  const FUR_DARK: Rgb = [32, 32, 36];
  const FUR_CROWN: Rgb = [54, 42, 36];
  const FUR_SHADOW: Rgb = [22, 24, 30];
  const SILVER_PEAK: Rgb = [218, 224, 232];
  const SILVER_EDGE: Rgb = [156, 164, 176];
  const SKIN_FACE: Rgb = [46, 44, 50];

  const darkFurMat: SculptMaterial = {
    base: FUR_DARK,
    fallback: PAL_GLOOM,
    spec: 0.14,
    specPower: 16,
    rim: 0.36,
    grain: 4.5,
    rgbShader: (p, n) => {
      const shaggy = valueNoise3(p[0] * 26, p[1] * 26, p[2] * 26, 709) * 0.08;
      const col = mixRgb(FUR_SHADOW, FUR_DARK, smoothstep(-0.35, 0.7, n[2]));
      return shadeRgb(col, 1 + shaggy);
    },
  };

  const torsoFurMat: SculptMaterial = {
    base: isSilverback ? [126, 130, 138] : FUR_DARK,
    fallback: isSilverback ? PAL_STEEL : PAL_GLOOM,
    spec: 0.15,
    specPower: 16,
    rim: 0.38,
    grain: 4.5,
    rgbShader: (p, n) => {
      const shaggy = valueNoise3(p[0] * 24, p[1] * 24, p[2] * 24, 719) * 0.065;
      let col = mixRgb(FUR_SHADOW, FUR_DARK, smoothstep(-0.4, 0.65, n[2]));
      if (isSilverback) {
        // Iconic luminous sunlit SILVER-GREY SADDLE sweeping across back, shoulders & upper flanks!
        const backMask = smoothstep(-0.24, -0.05, p[0]) * (1 - smoothstep(0.18, 0.28, p[0]));
        const dorsalMask = smoothstep(0.02, 0.52, n[2]) + smoothstep(0.24, 0.4, p[2]) * 0.48;
        const silverT = clamp(backMask * dorsalMask, 0, 1);
        const silverCol = mixRgb(SILVER_EDGE, SILVER_PEAK, smoothstep(0.22, 0.85, n[2]));
        col = mixRgb(col, silverCol, silverT * 0.96);
      }
      return shadeRgb(col, 1 + shaggy);
    },
  };

  const skinMat: SculptMaterial = {
    base: SKIN_FACE,
    fallback: PAL_SLATE,
    spec: 0.32,
    specPower: 26,
    rim: 0.24,
    grain: 2,
  };

  const crownMat: SculptMaterial = {
    base: FUR_CROWN,
    fallback: PAL_CHESTNUT,
    spec: 0.12,
    rim: 0.34,
    grain: 4,
  };

  const mesh: SculptMesh = [];

  // Sloped upright posture: gorilla shoulders tower high above lower hindquarters;
  // during PLAY it rears fully upright to beat its broad chest!
  const chestBeat = play;
  const rumpZ = asleep ? 0.11 : eating ? 0.12 : chestBeat ? 0.22 : 0.225 * bulk;
  const shoulderZ = asleep
    ? 0.13
    : eating
      ? 0.35 * bulk
      : chestBeat
        ? 0.48 * bulk + Math.abs(wave) * 0.025
        : (0.41 - (stalk ? 0.035 : 0)) * bulk;

  const rumpX = chestBeat ? -0.06 : eating ? -0.1 : -0.17 * bulk;
  const shoulderX = chestBeat ? 0.02 : eating ? 0.04 : 0.13 * bulk;

  // Massive broad-chested gorilla torso loft
  mesh.push(
    ...sculptTorsoLoft(
      [
        {
          center: [rumpX - 0.06, 0, rumpZ - 0.01],
          ry: bodyW * 0.82,
          rzTop: bodyD * 0.78,
          rzBot: bodyD * 0.76,
        },
        {
          center: [rumpX + 0.02, 0, rumpZ + 0.02],
          ry: bodyW * 0.94,
          rzTop: bodyD * 0.88,
          rzBot: bodyD * 0.88,
        },
        {
          center: [lerp(rumpX, shoulderX, 0.5), 0, lerp(rumpZ, shoulderZ, 0.48) + breath],
          ry: bodyW * 1.04,
          rzTop: bodyD * 0.96,
          rzBot: bodyD * 0.96,
        },
        {
          center: [shoulderX, 0, shoulderZ + breath],
          ry: bodyW * (isSilverback ? 1.18 : 1.0),
          rzTop: bodyD * 1.04,
          rzBot: bodyD * 0.98,
        },
      ],
      torsoFurMat,
      14,
      0.045,
      0.045,
    ),
  );

  // Broad dark leathery bare pectoral chest plate (iconic gorilla silhouette!)
  mesh.push(
    ...sculptEllipsoid(
      [shoulderX + 0.075 * bulk, 0, shoulderZ - 0.045 * bulk],
      [0.068 * bulk, bodyW * 0.78, bodyD * 0.62],
      skinMat,
      6,
      10,
    ),
  );

  // Domed gorilla skull + sagittal crest (prominent on Silverback male!) + sculpted dark face
  const headPos: Vec3 = [
    shoulderX + (chestBeat ? 0.04 : asleep ? 0.14 : 0.11) * bulk,
    wave * (chestBeat ? 0.022 : 0.012),
    shoulderZ + (asleep ? 0.02 : chestBeat ? 0.16 : 0.125) * bulk,
  ];
  const hR = isSilverback ? 0.102 : isFemale ? 0.088 : 0.094;

  // Skull cranium
  mesh.push(...sculptEllipsoid(headPos, [hR * 0.98, hR * 0.96, hR * 1.02], darkFurMat, 7, 11));
  // Prominent domed sagittal crest on mature Silverback male (subtle chestnut-tinted crown!)
  if (isSilverback) {
    mesh.push(
      ...sculptEllipsoid(
        [headPos[0] - 0.012, headPos[1], headPos[2] + hR * 0.68],
        [hR * 0.78, hR * 0.68, hR * 0.62],
        crownMat,
        6,
        10,
      ),
    );
  }
  // Hairless dark face mask, heavy brow ridge, broad gorilla nostrils & jaw
  mesh.push(
    ...sculptEllipsoid(
      [headPos[0] + hR * 0.56, headPos[1], headPos[2] - hR * 0.16],
      [hR * 0.66, hR * 0.68, hR * 0.68],
      skinMat,
      6,
      10,
    ),
    // Overhanging heavy supraorbital brow ridge
    ...sculptEllipsoid(
      [headPos[0] + hR * 0.76, headPos[1], headPos[2] + hR * 0.26],
      [hR * 0.42, hR * 0.66, hR * 0.22],
      darkFurMat,
      5,
      8,
    ),
    // Broad sculpted gorilla nose bridge & nostrils
    ...sculptEllipsoid(
      [headPos[0] + hR * 1.06, headPos[1], headPos[2] - hR * 0.08],
      [0.028, 0.038, 0.028],
      skinMat,
      5,
      8,
    ),
    // Prominent muzzle/jaw (slightly open roar during chest beat!)
    ...sculptEllipsoid(
      [headPos[0] + hR * 0.96, headPos[1], headPos[2] - hR * (chestBeat ? 0.48 : 0.36)],
      [0.044, 0.048, 0.036],
      skinMat,
      5,
      8,
    ),
  );

  for (const side of SIDES) {
    addEye(
      mesh,
      [headPos[0] + hR * 0.92, headPos[1] + side * hR * 0.36, headPos[2] + hR * 0.08],
      [0.015, 0.014, 0.015],
      side,
      EYE_DARK,
    );
    // Small flat rounded ape ears
    mesh.push(
      ...sculptEllipsoid(
        [headPos[0] - 0.005, headPos[1] + side * hR * 0.94, headPos[2] + hR * 0.06],
        [0.022, 0.014, 0.026],
        skinMat,
        4,
        6,
      ),
    );
  }

  // Long powerfully muscled knuckle-walking arms (or rapid alternating chest-beating during play!)
  const stride = m.stride && !chestBeat ? (stalk ? 0.14 : 0.12) : 0;
  const clearance = m.stride && !chestBeat ? 0.048 : 0;

  for (const side of SIDES) {
    const sh: Vec3 = [shoulderX + 0.02, side * bodyW * 0.94, shoulderZ + 0.01];
    if (chestBeat) {
      // Iconic alternating cupped-hand CHEST-BEATING display!
      const beat = Math.sin(m.cycle * TAU * 2 + (side > 0 ? Math.PI : 0));
      const elbow: Vec3 = [shoulderX + 0.06, side * (bodyW * 1.48), shoulderZ - 0.06 + beat * 0.04];
      const hand: Vec3 = [
        shoulderX + 0.135 * bulk + beat * 0.035,
        side * (0.045 + Math.max(0, -beat) * 0.08),
        shoulderZ - 0.03 + beat * 0.045,
      ];
      mesh.push(
        ...sculptTube(
          [sh, elbow, hand],
          [0.068 * bulk, 0.058 * bulk, 0.046 * bulk],
          darkFurMat,
          9,
          'both',
        ),
        ...sculptEllipsoid(hand, [0.044 * bulk, 0.042 * bulk, 0.044 * bulk], skinMat, 5, 8),
      );
    } else if (eating && side === 1) {
      // One hand lifting rainforest forage to mouth
      const elbow: Vec3 = [shoulderX + 0.09, side * bodyW * 1.15, shoulderZ - 0.08];
      const hand: Vec3 = [headPos[0] + 0.09, side * 0.04, headPos[2] - 0.04 + nibble * 0.025];
      mesh.push(
        ...sculptTube(
          [sh, elbow, hand],
          [0.066 * bulk, 0.054 * bulk, 0.044 * bulk],
          darkFurMat,
          8,
          'both',
        ),
        ...sculptEllipsoid(hand, [0.04 * bulk, 0.038 * bulk, 0.038 * bulk], skinMat, 5, 8),
        // Green rainforest shoot in hand
        ...sculptEllipsoid(
          [hand[0] + 0.025, hand[1], hand[2] + 0.02],
          [0.038, 0.024, 0.02],
          { base: [64, 152, 54], fallback: PAL_GREEN },
          4,
          6,
        ),
      );
    } else {
      // Authentic knuckle-walking arm planted forward on curled dark knuckles
      const phase = side < 0 ? 0 : 0.5;
      const step =
        m.stride && !asleep && !eating
          ? stepFoot(m.cycle, phase, stride, clearance)
          : { x: 0, lift: 0 };
      const handX = asleep ? shoulderX + 0.14 : shoulderX + 0.085 * bulk + step.x;
      const handZ = asleep ? 0.026 : Math.max(0.026, step.lift);
      const elbow: Vec3 = [
        lerp(sh[0], handX, 0.48) - 0.025,
        side * (bodyW * 1.08),
        lerp(sh[2], handZ, 0.48),
      ];
      mesh.push(
        ...sculptTube(
          [sh, elbow, [handX, side * bodyW * 0.92, handZ]],
          [0.072 * bulk, 0.062 * bulk, 0.05 * bulk],
          darkFurMat,
          9,
          'both',
        ),
        // Curled knuckle-walking hand
        ...sculptEllipsoid(
          [handX + 0.02, side * bodyW * 0.92, handZ],
          [0.052 * bulk, 0.044 * bulk, 0.036 * bulk],
          skinMat,
          5,
          8,
        ),
      );
    }
  }

  // Shorter sturdy flexed gorilla hind legs
  for (const side of SIDES) {
    const phase = side < 0 ? 0.72 : 0.22;
    const step =
      m.stride && !asleep && !eating && !chestBeat
        ? stepFoot(m.cycle, phase, stride, clearance * 0.8)
        : { x: 0, lift: 0 };
    const hip: Vec3 = [rumpX, side * bodyW * 0.74, rumpZ - 0.02];
    const footX = eating ? rumpX + 0.14 : asleep ? rumpX - 0.06 : rumpX - 0.02 + step.x;
    const footZ = asleep || eating ? 0.024 : Math.max(0.022, step.lift);
    const knee: Vec3 = [
      lerp(hip[0], footX, 0.48) + 0.055,
      side * bodyW * 0.88,
      lerp(hip[2], footZ, 0.48),
    ];
    mesh.push(
      ...sculptTube(
        [hip, knee, [footX, side * bodyW * 0.78, footZ]],
        [0.068 * bulk, 0.054 * bulk, 0.044 * bulk],
        darkFurMat,
        8,
        'both',
      ),
      ...sculptEllipsoid(
        [footX + 0.035, side * bodyW * 0.78, footZ],
        [0.058 * bulk, 0.042 * bulk, 0.024 * bulk],
        skinMat,
        5,
        8,
      ),
    );
  }

  // Subtle distinction for juvenile: slightly brighter alert eyes
  if (isJuvenile) {
    for (const side of SIDES) {
      addEye(
        mesh,
        [headPos[0] + hR * 0.94, headPos[1] + side * hR * 0.36, headPos[2] + hR * 0.08],
        [0.018, 0.016, 0.018],
        side,
        EYE_DARK,
      );
    }
  }

  return mesh;
}

// ============================================================================
// 8. NILE CROCODILE — Low-slung armored prehistoric reptile with long tapered
//    serrated toothed jaws, raised golden eye turrets, sculpted dorsal scute
//    ridges along back and powerful undulating ridged tail, olive-emerald &
//    bronze-ochre mottled scales, splayed clawed limbs, basking & swimming poses
// ============================================================================
function buildNileCrocodile(
  pose: AnimalPose,
  frame: number,
  variant: AnimalSpriteVariant,
): SculptMesh {
  const m = animalMotion(pose, frame);
  const { asleep, stalk, play, breath, wave, nibble } = m;
  const isHatchling = variant === 'juvenile';
  const eating = pose === 'eat';

  // Crocodiles are long, low, and armored: belly clears ground only during high-walk!
  const bellyZ = asleep ? 0.052 : stalk ? 0.058 : m.stride ? 0.088 : 0.064;
  const bodyW = isHatchling ? 0.11 : 0.125;
  const bodyD = isHatchling ? 0.066 : 0.074;
  // Sinusoidal S-wave undulation along spine & tail when walking, gliding/stalking, or thrashing!
  const undulate = stalk ? 0.095 : play ? 0.115 : m.stride ? 0.058 : 0.018;
  const swayAt = (x: number) => undulate * Math.sin(m.cycle * TAU - x * 6.5);

  const OLIVE_TOP: Rgb = [72, 98, 48];
  const BRONZE_SCALE: Rgb = [124, 108, 54];
  const BAND_DARK: Rgb = [38, 52, 32];
  const BELLY_CREAM: Rgb = [196, 184, 134];

  const scaleMat: SculptMaterial = {
    base: OLIVE_TOP,
    fallback: PAL_GREEN,
    spec: 0.34,
    specPower: 26,
    rim: 0.28,
    grain: 4.5,
    rgbShader: (p, n) => {
      const bellyT = smoothstep(bellyZ + 0.01, bellyZ - 0.052, p[2]);
      // Cross-banded dark olive bars across dorsal back & tail
      const band = smoothstep(0.22, 0.58, Math.cos(p[0] * 34 + 0.4 * Math.sin(p[1] * 20)));
      // Pebble-scale grid mottling
      const peb = 0.5 + 0.5 * Math.cos(p[0] * 78) * Math.cos(p[1] * 78);
      const mottle = valueNoise3(p[0] * 18, p[1] * 18, p[2] * 18, 811);
      let col = mixRgb(OLIVE_TOP, BRONZE_SCALE, clamp(0.45 + mottle * 0.45 + peb * 0.18, 0, 1));
      col = mixRgb(col, BAND_DARK, band * smoothstep(-0.2, 0.5, n[2]) * 0.65);
      col = mixRgb(col, BELLY_CREAM, bellyT * 0.92);
      return col;
    },
  };

  const scuteMat: SculptMaterial = {
    base: [52, 68, 38],
    fallback: PAL_GREEN,
    spec: 0.36,
    specPower: 28,
    rim: 0.34,
    grain: 3,
    rgbShader: (p) => {
      const ridgeTip = smoothstep(bellyZ + 0.04, bellyZ + 0.135, p[2]);
      return mixRgb([44, 58, 34], [122, 114, 62], ridgeTip);
    },
  };

  const mouthInnerMat: SculptMaterial = {
    base: [204, 146, 128],
    fallback: PAL_SKIN,
    spec: 0.36,
    specPower: 24,
    grain: 1.5,
  };

  const mesh: SculptMesh = [];

  // Broad armored low reptilian trunk loft
  mesh.push(
    ...sculptTorsoLoft(
      [
        {
          center: [-0.24, swayAt(-0.24), bellyZ - 0.004],
          ry: bodyW * 0.72,
          rzTop: bodyD * 0.82,
          rzBot: bodyD * 0.66,
        },
        {
          center: [-0.12, swayAt(-0.12), bellyZ + 0.006],
          ry: bodyW * 1.0,
          rzTop: bodyD * 1.02,
          rzBot: bodyD * 0.78,
          botPinch: 1.35,
        },
        {
          center: [0.02, swayAt(0.02), bellyZ + 0.01 + breath],
          ry: bodyW * 1.06,
          rzTop: bodyD * 1.06,
          rzBot: bodyD * 0.8,
          botPinch: 1.4,
        },
        {
          center: [0.16, swayAt(0.16), bellyZ + 0.006],
          ry: bodyW * 0.92,
          rzTop: bodyD * 0.94,
          rzBot: bodyD * 0.74,
        },
        {
          center: [0.26, swayAt(0.26), bellyZ + 0.002],
          ry: bodyW * 0.7,
          rzTop: bodyD * 0.78,
          rzBot: bodyD * 0.66,
        },
      ],
      scaleMat,
      14,
      0.032,
      0.032,
    ),
  );

  // Sculpted double row of raised osteoderm dorsal scute armor ridges along back!
  for (let i = 0; i < 6; i++) {
    const sx = -0.2 + i * 0.082;
    const sy = swayAt(sx);
    for (const side of SIDES) {
      mesh.push(
        ...sculptEllipsoid(
          [sx, sy + side * 0.044, bellyZ + bodyD * 0.95],
          [0.032, 0.018, 0.026],
          scuteMat,
          4,
          6,
        ),
      );
    }
  }

  // Long powerful laterally-compressed undulating swimming tail + serrated single dorsal crest!
  const tailPts: Vec3[] = [
    [-0.22, swayAt(-0.22), bellyZ],
    [-0.36, swayAt(-0.36), bellyZ - 0.004],
    [-0.5, swayAt(-0.5), bellyZ - 0.008],
    [-0.63, swayAt(-0.63), bellyZ - 0.01],
    [-0.75, swayAt(-0.75), bellyZ - 0.01],
  ];
  mesh.push(
    ...sculptTube(
      tailPts,
      [
        [bodyW * 0.62, bodyD * 0.74],
        [bodyW * 0.44, bodyD * 0.68],
        [bodyW * 0.3, bodyD * 0.58],
        [bodyW * 0.18, bodyD * 0.46],
        [0.014, 0.024],
      ],
      scaleMat,
      9,
      'both',
    ),
  );
  // Serrated vertical swimming scute finlets running down the tail!
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    const tx = lerp(-0.26, -0.7, t);
    const ty = swayAt(tx);
    const finH = lerp(0.036, 0.018, t);
    mesh.push(
      ...sculptEllipsoid(
        [tx, ty, bellyZ + lerp(0.052, 0.02, t)],
        [0.028, 0.01, finH],
        scuteMat,
        4,
        6,
      ),
    );
  }

  // Armored skull + long tapered serrated jaws + interlocking pale ivory teeth + golden eye turrets!
  const headY = swayAt(0.32);
  const headZ = bellyZ + (play ? 0.045 : eating ? 0.028 : 0.014);
  const jawGap = eating
    ? 0.055 + nibble * 0.035
    : play
      ? 0.062 * (0.5 + 0.5 * wave)
      : pose === 'idle'
        ? 0.016
        : 0;

  // Flat armored cranium
  mesh.push(
    ...sculptEllipsoid([0.32, headY, headZ + 0.014], [0.092, 0.078, 0.048], scaleMat, 7, 10),
    // Upper tapered serrated crocodilian snout
    ...sculptTube(
      [
        [0.36, headY, headZ + 0.016 + jawGap * 0.5],
        [0.48, headY, headZ + 0.012 + jawGap * 0.85],
        [0.585, headY, headZ + 0.008 + jawGap],
      ],
      [
        [0.062, 0.034],
        [0.046, 0.026],
        [0.034, 0.022],
      ],
      scaleMat,
      9,
      'both',
    ),
    // Lower jaw
    ...sculptTube(
      [
        [0.34, headY, headZ - 0.018],
        [0.47, headY, headZ - 0.022 - jawGap * 0.2],
        [0.575, headY, headZ - 0.02 - jawGap * 0.3],
      ],
      [
        [0.058, 0.026],
        [0.042, 0.022],
        [0.03, 0.018],
      ],
      scaleMat,
      8,
      'both',
    ),
  );

  // Inner mouth palate when jaws are agape
  if (jawGap > 0.012) {
    mesh.push(
      ...sculptEllipsoid(
        [0.44, headY, headZ + jawGap * 0.15],
        [0.095, 0.038, Math.max(0.012, jawGap * 0.45)],
        mouthInnerMat,
        4,
        8,
      ),
    );
  }

  // Interlocking conical pale ivory crocodilian teeth along both sides of the jaw!
  for (const side of SIDES) {
    for (let t = 0; t < 4; t++) {
      const tx = 0.41 + t * 0.044;
      const ty = headY + side * lerp(0.048, 0.028, t / 3);
      const tzUpper = headZ - 0.006 + jawGap * (0.62 + t * 0.11);
      mesh.push(...sculptEllipsoid([tx, ty, tzUpper], [0.008, 0.008, 0.017], TOOTH_IVORY, 3, 5));
      if (t === 1 || t === 3) {
        // Prominent signature protruding 4th lower mandibular tooth!
        mesh.push(
          ...sculptEllipsoid(
            [tx + 0.014, ty * 1.03, headZ - 0.004 - jawGap * 0.18],
            [0.008, 0.008, 0.018],
            TOOTH_IVORY,
            3,
            5,
          ),
        );
      }
    }
    // Raised golden crocodilian eye turret high atop the flat skull!
    mesh.push(
      ...sculptEllipsoid(
        [0.34, headY + side * 0.046, headZ + 0.052],
        [0.026, 0.022, 0.024],
        scaleMat,
        5,
        8,
      ),
    );
    addEye(
      mesh,
      [0.352, headY + side * 0.056, headZ + 0.056],
      [0.014, 0.013, 0.014],
      side,
      EYE_GOLD_CROC,
      true,
    );
    // Raised snout-tip nostrils
    mesh.push(
      ...sculptEllipsoid(
        [0.572, headY + side * 0.016, headZ + 0.026 + jawGap],
        [0.012, 0.01, 0.01],
        scuteMat,
        4,
        6,
      ),
    );
  }

  // Splayed muscular reptilian limbs (swept tightly back when water-gliding in stalk pose!)
  const stride = m.stride && !stalk ? 0.095 : 0;
  const clearance = m.stride && !stalk ? 0.024 : 0;
  const crocLegs: readonly (readonly [end: -1 | 1, side: -1 | 1, phase: number])[] = [
    [1, -1, 0],
    [1, 1, 0.5],
    [-1, -1, 0.5],
    [-1, 1, 0],
  ];
  for (const [end, side, phase] of crocLegs) {
    const hipX = end > 0 ? 0.16 : -0.14;
    const hipY = swayAt(hipX) + side * bodyW * 0.85;
    const hip: Vec3 = [hipX, hipY, bellyZ - 0.004];
    if (stalk) {
      // Limbs tucked tightly backward along flanks for sleek hydrodynamic water gliding!
      const elbow: Vec3 = [hipX - 0.05, hipY + side * 0.045, bellyZ - 0.016];
      const foot: Vec3 = [hipX - 0.115, hipY + side * 0.028, bellyZ - 0.022];
      mesh.push(
        ...sculptTube([hip, elbow, foot], [0.032, 0.024, 0.018], scaleMat, 7, 'both'),
        ...sculptEllipsoid(foot, [0.032, 0.024, 0.012], scaleMat, 4, 6),
      );
      continue;
    }
    const step =
      m.stride && !asleep ? stepFoot(m.cycle, phase, stride, clearance) : { x: 0, lift: 0 };
    const elbow: Vec3 = [
      hipX + (end > 0 ? 0.02 : -0.02) + step.x * 0.4,
      hipY + side * 0.075,
      Math.max(0.032, bellyZ - 0.01 + step.lift * 0.5),
    ];
    const foot: Vec3 = [
      hipX + (end > 0 ? 0.045 : -0.015) + step.x,
      hipY + side * 0.098,
      Math.max(0.012, step.lift),
    ];
    mesh.push(
      ...sculptTube([hip, elbow, foot], [0.034, 0.026, 0.02], scaleMat, 7, 'both'),
      ...sculptEllipsoid(
        [foot[0] + 0.015, foot[1], foot[2]],
        [0.036, 0.032, 0.013],
        scaleMat,
        4,
        7,
      ),
    );
    // Spread reptilian claws
    for (const ang of [-0.55, 0, 0.55]) {
      mesh.push(
        ...sculptEllipsoid(
          [
            foot[0] + 0.044 * Math.cos(ang),
            foot[1] + 0.032 * Math.sin(ang),
            Math.max(0.008, foot[2] - 0.004),
          ],
          [0.012, 0.006, 0.006],
          CLAW_IVORY,
          3,
          5,
        ),
      );
    }
  }

  return mesh;
}

function lerpVec(a: Vec3, b: Vec3, t: number): Vec3 {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

export function buildPart3Animal(
  species: Part3SpeciesKey,
  pose: AnimalPose,
  frame: number,
  variant: AnimalSpriteVariant,
): SculptMesh {
  switch (species) {
    case 'bengal-tiger':
      return buildBengalTiger(pose, frame, variant);
    case 'polar-bear':
      return buildPolarBear(pose, frame, variant);
    case 'hippopotamus':
      return buildHippopotamus(pose, frame, variant);
    case 'black-rhinoceros':
      return buildBlackRhinoceros(pose, frame, variant);
    case 'giant-panda':
      return buildGiantPanda(pose, frame, variant);
    case 'greater-flamingo':
      return buildGreaterFlamingo(pose, frame, variant);
    case 'western-gorilla':
      return buildWesternGorilla(pose, frame, variant);
    case 'nile-crocodile':
      return buildNileCrocodile(pose, frame, variant);
  }
}
