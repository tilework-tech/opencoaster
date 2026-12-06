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

export type UpgradedSpeciesKey = 'lion' | 'zebra' | 'elephant' | 'giraffe' | 'bison' | 'moose';

export const UPGRADED_SPECIES: ReadonlySet<string> = new Set<UpgradedSpeciesKey>([
  'lion',
  'zebra',
  'elephant',
  'giraffe',
  'bison',
  'moose',
]);

const SIDES = [-1, 1] as const;
const TAU = Math.PI * 2;

const PAL_GOLD = material(ramp('animal-gold'));
const PAL_CHESTNUT = material(ramp('animal-chestnut'));
const PAL_IVORY = material(ramp('animal-ivory'), { levelBias: 1 });
const PAL_SLATE = material(ramp('animal-slate'));
const PAL_GLOOM = material(ramp('gloom'));
const PAL_WOOD = material(ramp('wood'));
const PAL_TIMBER = material(ramp('timber'));
const PAL_DIRT = material(ramp('dirt'));
const PAL_WHITE = material(ramp('white'));

const EYE_DARK: SculptMaterial = {
  base: [26, 20, 18],
  fallback: PAL_GLOOM,
  spec: 0.92,
  specPower: 42,
  rim: 0.1,
  grain: 0,
};

const EYE_AMBER: SculptMaterial = {
  base: [188, 126, 36],
  fallback: PAL_GOLD,
  spec: 0.72,
  specPower: 34,
  rim: 0.15,
  grain: 0,
};

const EYE_GLINT: SculptMaterial = {
  base: [255, 250, 236],
  fallback: PAL_WHITE,
  unlit: true,
};

const HOOF_DARK: SculptMaterial = {
  base: [40, 34, 32],
  fallback: PAL_GLOOM,
  spec: 0.32,
  specPower: 22,
  rim: 0.25,
  grain: 2,
};

const NOSE_DARK: SculptMaterial = {
  base: [42, 32, 30],
  fallback: PAL_GLOOM,
  spec: 0.36,
  specPower: 24,
  rim: 0.18,
  grain: 2,
};

const NOSE_LION: SculptMaterial = {
  base: [108, 62, 54],
  fallback: PAL_CHESTNUT,
  spec: 0.34,
  specPower: 22,
  rim: 0.2,
  grain: 2,
};

function addEye(
  mesh: SculptMesh,
  pos: Vec3,
  radius: Vec3,
  side: number,
  irisMat: SculptMaterial = EYE_DARK,
): void {
  mesh.push(...sculptEllipsoid(pos, radius, irisMat, 5, 8));
  // Subtle pinpoint catchlight facing upper-front-outer
  const glint: Vec3 = [
    pos[0] + radius[0] * 0.42,
    pos[1] + side * radius[1] * 0.72,
    pos[2] + radius[2] * 0.42,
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

/** Articulated quadruped leg with shoulder/hip mass, bent elbow/knee/hock, slender ankle, and sculpted paw or hoof. */
interface LegSpec {
  hip: Vec3;
  foot: Vec3;
  end: -1 | 1; // +1 foreleg, -1 hindleg
  side: -1 | 1;
  asleep: boolean;
  lift: number;
  upperR: number;
  midR: number;
  ankleR: number;
  matUpper: SculptMaterial;
  matLower?: SculptMaterial;
  footKind: 'paw' | 'hoof' | 'cloven' | 'column';
  pawMat?: SculptMaterial;
  hoofMat?: SculptMaterial;
  nailMat?: SculptMaterial;
}

function addArticulatedLeg(mesh: SculptMesh, s: LegSpec): void {
  const { hip, foot, end, side, asleep, lift, upperR, midR, ankleR, matUpper } = s;
  const matLower = s.matLower ?? matUpper;
  const bendMag = asleep ? 1.15 : 0.42 + lift * 2.8;
  // Anatomically distinct joints:
  // Foreleg: shoulder -> elbow (slightly back) -> knee/carpus (slightly forward) -> fetlock -> foot
  // Hindleg: hip/pelvis -> stifle (forward) -> hock/tarsus (clearly back!) -> fetlock -> foot
  const joint1: Vec3 =
    end > 0
      ? [
          lerp(hip[0], foot[0], 0.34) - 0.022 * (asleep ? 0.5 : 1),
          lerp(hip[1], foot[1], 0.32) + side * 0.005,
          lerp(hip[2], foot[2], 0.34),
        ]
      : [
          lerp(hip[0], foot[0], 0.3) + 0.042 * (asleep ? 1.3 : 1),
          lerp(hip[1], foot[1], 0.3) + side * 0.008,
          lerp(hip[2], foot[2], 0.32),
        ];
  const joint2: Vec3 =
    end > 0
      ? [
          lerp(hip[0], foot[0], 0.64) + 0.028 * bendMag,
          lerp(hip[1], foot[1], 0.66),
          lerp(hip[2], foot[2], 0.64),
        ]
      : [
          lerp(hip[0], foot[0], 0.62) - 0.055 * bendMag,
          lerp(hip[1], foot[1], 0.64),
          lerp(hip[2], foot[2], 0.62),
        ];
  const fetlock: Vec3 = [
    lerp(joint2[0], foot[0], 0.78) - 0.008,
    lerp(joint2[1], foot[1], 0.8),
    lerp(joint2[2], foot[2], 0.82),
  ];

  // Muscular shoulder/thigh blend into torso
  mesh.push(
    ...sculptEllipsoid(
      [hip[0] + (end > 0 ? 0.01 : -0.015), hip[1] * 0.92, hip[2] + upperR * 0.3],
      [upperR * 1.45, upperR * 0.96, upperR * 1.55],
      matUpper,
      6,
      10,
    ),
  );

  if (matLower === matUpper) {
    mesh.push(
      ...sculptTube(
        [hip, joint1, joint2, fetlock, foot],
        [
          [upperR * 0.95, upperR * 1.2],
          [upperR * 0.78, upperR * 0.95],
          [midR * 0.92, midR * 1.05],
          [ankleR * 0.9, ankleR * 0.95],
          [ankleR * 0.96, ankleR * 1.05],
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
          [upperR * 0.95, upperR * 1.2],
          [upperR * 0.78, upperR * 0.95],
          [midR * 0.96, midR * 1.06],
        ],
        matUpper,
        9,
        'both',
      ),
      ...sculptTube(
        [joint2, fetlock, foot],
        [
          [midR * 0.9, midR * 1.0],
          [ankleR * 0.88, ankleR * 0.95],
          [ankleR * 0.96, ankleR * 1.05],
        ],
        matLower,
        9,
        'both',
      ),
    );
  }

  // Sculpted foot termination
  if (s.footKind === 'paw') {
    const pawM = s.pawMat ?? matLower;
    const pawCenter: Vec3 = [foot[0] + ankleR * 0.55, foot[1], Math.max(0.014, foot[2])];
    mesh.push(
      ...sculptEllipsoid(pawCenter, [ankleR * 1.5, ankleR * 1.25, ankleR * 0.78], pawM, 5, 9),
    );
    // Subtle dark toe/pad accent
    mesh.push(
      ...sculptEllipsoid(
        [pawCenter[0] + ankleR * 0.72, pawCenter[1], pawCenter[2] - ankleR * 0.2],
        [ankleR * 0.82, ankleR * 1.02, ankleR * 0.42],
        s.hoofMat ?? HOOF_DARK,
        4,
        8,
      ),
    );
  } else if (s.footKind === 'hoof' || s.footKind === 'cloven') {
    const hoofM = s.hoofMat ?? HOOF_DARK;
    const hZ = Math.max(0.015, foot[2]);
    if (s.footKind === 'cloven') {
      for (const toe of SIDES) {
        mesh.push(
          ...sculptEllipsoid(
            [foot[0] + ankleR * 0.42, foot[1] + toe * ankleR * 0.42, hZ],
            [ankleR * 1.22, ankleR * 0.56, Math.max(0.017, ankleR * 0.78)],
            hoofM,
            4,
            8,
          ),
        );
      }
    } else {
      mesh.push(
        ...sculptEllipsoid(
          [foot[0] + ankleR * 0.35, foot[1], hZ],
          [ankleR * 1.28, ankleR * 1.06, Math.max(0.019, ankleR * 0.82)],
          hoofM,
          5,
          9,
        ),
      );
    }
  } else if (s.footKind === 'column') {
    const padCenter: Vec3 = [foot[0] + ankleR * 0.14, foot[1], Math.max(0.022, foot[2] + 0.008)];
    mesh.push(
      ...sculptEllipsoid(padCenter, [ankleR * 1.24, ankleR * 1.18, ankleR * 0.52], matLower, 5, 10),
    );
    // Distinct pale cream elephant toenails around front edge of foot!
    const nailM = s.nailMat ?? {
      base: [216, 206, 184],
      fallback: PAL_IVORY,
      spec: 0.25,
      specPower: 16,
      grain: 2,
    };
    for (const ang of [-0.65, 0, 0.65]) {
      const nx = padCenter[0] + Math.cos(ang) * ankleR * 1.05;
      const ny = padCenter[1] + Math.sin(ang) * ankleR * 0.98;
      mesh.push(
        ...sculptEllipsoid(
          [nx, ny, padCenter[2] - ankleR * 0.12],
          [0.017, 0.014, 0.016],
          nailM,
          4,
          6,
        ),
      );
    }
  }
}

// ============================================================================
// 1. LION — Male (lush multi-layered golden-amber/chestnut mane), Female (sleek), Cub
// ============================================================================
function buildLion(pose: AnimalPose, frame: number, variant: AnimalSpriteVariant): SculptMesh {
  const m = animalMotion(pose, frame);
  const { asleep, stalk, play, breath, wave, nibble } = m;
  const isMale = variant === 'adult';
  const isCub = variant === 'juvenile';
  const isFemale = variant === 'female';
  const grazes = pose === 'eat';

  const legH = isFemale ? 0.225 : isCub ? 0.21 : 0.235;
  const bodyLen = isFemale ? 0.315 : isCub ? 0.285 : 0.325;
  const bodyW = isFemale ? 0.108 : isCub ? 0.115 : 0.122;
  const bodyD = isFemale ? 0.122 : isCub ? 0.124 : 0.136;

  // Classic feline crouch for stalking & bouncy bow for play
  const frontDip = stalk ? legH * 0.34 : play ? legH * (0.18 + Math.max(0, wave) * 0.24) : 0;
  const rearDip = stalk ? legH * 0.22 : 0;
  const strideBob = m.stride ? Math.cos(m.cycle * TAU * 2) * (stalk ? 0.008 : 0.014) : 0;
  const bodyZ =
    (asleep ? bodyD * 0.42 : legH) +
    bodyD * 0.95 +
    breath -
    (frontDip + rearDip) * 0.38 +
    strideBob;

  // Warm sunlit tawny coat blending smoothly to sunlit cream belly, chest, chin & inner legs
  const tawnyDorsal: Rgb = isCub ? [216, 168, 102] : isFemale ? [220, 172, 104] : [214, 160, 88];
  const tawnySide: Rgb = isCub ? [226, 182, 118] : isFemale ? [226, 182, 116] : [222, 170, 98];
  const creamBelly: Rgb = [242, 222, 180];
  const cubSpot: Rgb = [166, 114, 66];

  const coatMat: SculptMaterial = {
    base: tawnySide,
    fallback: PAL_GOLD,
    rim: 0.36,
    grain: 5.5,
    rgbShader(p, n) {
      const bellyMix =
        smoothstep(bodyZ - bodyD * 0.05, bodyZ - bodyD * 0.85, p[2]) * smoothstep(0.3, -0.5, n[2]);
      const dorsalMix = smoothstep(0.25, 0.88, n[2]);
      let col = mixRgb(tawnySide, tawnyDorsal, dorsalMix * 0.7);
      col = mixRgb(col, creamBelly, bellyMix * 0.88);
      // Subtle fur grain striations along body length
      const fur = valueNoise3(p[0] * 26, p[1] * 48, p[2] * 48, 31) * 0.06;
      col = shadeRgb(col, 1 + fur);
      if (isCub) {
        // Faint warm cub spots on flanks & hindquarters
        const s = valueNoise3(p[0] * 18, p[1] * 22, p[2] * 22, 91);
        const spotAmt = smoothstep(0.32, 0.62, s) * (1 - bellyMix);
        col = mixRgb(col, cubSpot, spotAmt * 0.38);
      }
      return col;
    },
  };

  const creamMat: SculptMaterial = {
    base: creamBelly,
    fallback: PAL_IVORY,
    rim: 0.3,
    grain: 4.5,
  };

  const earBackMat: SculptMaterial = {
    base: [46, 32, 26],
    fallback: PAL_GLOOM,
    rim: 0.22,
    grain: 3,
  };

  const innerEarMat: SculptMaterial = {
    base: [212, 168, 134],
    fallback: PAL_IVORY,
    rim: 0.15,
    grain: 3,
  };

  const tailTuftMat: SculptMaterial = {
    base: [58, 34, 24],
    fallback: PAL_CHESTNUT,
    rim: 0.28,
    grain: 6,
  };

  const mesh: SculptMesh = [];

  // Sculpted athletic feline torso: muscular shoulders -> deep chest -> lean tucked waist -> muscular haunches
  const shZ = bodyZ + bodyD * 0.16 - frontDip * 0.45;
  const rumpZ = bodyZ + bodyD * 0.06 - rearDip * 0.3;
  mesh.push(
    ...sculptTorsoLoft(
      [
        {
          center: [-bodyLen * 0.96, 0, rumpZ - 0.015],
          ry: bodyW * 0.72,
          rzTop: bodyD * 0.76,
          rzBot: bodyD * 0.58,
        },
        {
          center: [-bodyLen * 0.55, 0, rumpZ + 0.015],
          ry: bodyW * 0.96,
          rzTop: bodyD * 0.94,
          rzBot: bodyD * 0.76,
        },
        {
          center: [-bodyLen * 0.06, 0, bodyZ + 0.005],
          ry: bodyW * 0.84,
          rzTop: bodyD * 0.84,
          rzBot: bodyD * 0.62,
        }, // athletic waist tuck!
        {
          center: [bodyLen * 0.45, 0, shZ],
          ry: bodyW * (isMale ? 1.08 : 0.98),
          rzTop: bodyD * 1.02,
          rzBot: bodyD * 0.96,
        }, // deep ribcage/chest!
        {
          center: [bodyLen * 0.84, 0, shZ - 0.01],
          ry: bodyW * (isMale ? 0.96 : 0.84),
          rzTop: bodyD * 0.86,
          rzBot: bodyD * 0.82,
        },
      ],
      coatMat,
      14,
      0.045,
      0.04,
    ),
  );

  // Subtle cream chest brisket & belly highlight pad
  mesh.push(
    ...sculptEllipsoid(
      [bodyLen * 0.52, 0, shZ - bodyD * 0.58],
      [bodyLen * 0.34, bodyW * 0.68, bodyD * 0.44],
      creamMat,
      6,
      10,
    ),
  );

  const shoulder: Vec3 = [bodyLen * 0.64, 0, shZ + bodyD * 0.12];
  const headScale = isCub ? 1.18 : isFemale ? 0.95 : 1.04;
  const headX =
    bodyLen * (grazes ? 1.24 : asleep ? 0.95 : stalk ? 1.18 : 1.05) + (play ? 0.025 : 0);
  const headY = asleep ? bodyW * 0.55 : (play ? 0.045 : 0.014) * wave;
  const headZ = grazes
    ? 0.13 + nibble * 0.036
    : asleep
      ? 0.125 + breath
      : stalk
        ? shZ - 0.015 + wave * 0.008
        : shZ + (isFemale ? 0.115 : isCub ? 0.105 : 0.128) + wave * 0.014 - frontDip * 0.35;
  const head: Vec3 = [headX, headY, headZ];

  // Sculpted muscular neck connecting shoulder to skull
  const neckMid: Vec3 = [
    lerp(shoulder[0], head[0], 0.52),
    head[1] * 0.52,
    lerp(shoulder[2], head[2], 0.48) + (stalk ? -0.02 : 0.015),
  ];
  const neckW = (isFemale ? 0.072 : isCub ? 0.076 : 0.088) * (isMale ? 1.08 : 1);
  mesh.push(
    ...sculptTube(
      [shoulder, neckMid, [head[0] - 0.035, head[1], head[2] - 0.01]],
      [
        [neckW * 1.12, neckW * 1.24],
        [neckW * 0.92, neckW * 1.04],
        [neckW * 0.82, neckW * 0.9],
      ],
      coatMat,
      10,
      'both',
    ),
  );

  // ========================================================================
  // MALE LION LUSH MULTI-LAYERED MANE (Golden-Amber Inner Ruff -> Layered Chestnut Outer Locks)
  // ========================================================================
  if (isMale) {
    const maneCenter: Vec3 = [
      lerp(neckMid[0], head[0], 0.45),
      lerp(neckMid[1], head[1], 0.72),
      lerp(neckMid[2], head[2], 0.56) - 0.008,
    ];
    const maneMat: SculptMaterial = {
      base: [162, 94, 42],
      fallback: PAL_CHESTNUT,
      rim: 0.4,
      grain: 8,
      rgbShader(p, n) {
        // Golden-amber ruff framing face & crown, transitioning to deep burnt chestnut & espresso outer locks!
        const dx = p[0] - head[0];
        const dz = p[2] - head[2];
        const distFace = Math.hypot(dx + 0.02, p[1] - head[1], dz);
        const outerMix = smoothstep(0.08, 0.23, distFace);
        const lowMix = smoothstep(maneCenter[2] + 0.04, maneCenter[2] - 0.14, p[2]);
        const tuft = valueNoise3(p[0] * 38, p[1] * 38, p[2] * 38, 47);
        const goldenAmber: Rgb = [208, 138, 56];
        const richChestnut: Rgb = [132, 68, 32];
        const darkEspresso: Rgb = [74, 38, 24];
        let col = mixRgb(goldenAmber, richChestnut, clamp(outerMix * 0.85 + tuft * 0.24, 0, 1));
        col = mixRgb(
          col,
          darkEspresso,
          clamp(lowMix * 0.58 + Math.max(0, -dx * 2.3) * 0.34, 0, 0.85),
        );
        if (n[2] > 0.35) col = mixRgb(col, [224, 158, 72], (n[2] - 0.35) * 0.45);
        return shadeRgb(col, 1 + tuft * 0.11);
      },
    };

    // Core sculpted mane volume framing neck & shoulders (moves smoothly with neck/head in eat/stalk/play!)
    mesh.push(
      ...sculptEllipsoid(
        [maneCenter[0] - 0.014, maneCenter[1], maneCenter[2] + 0.005],
        [0.142, bodyW * 1.38, bodyD * 1.34],
        maneMat,
        10,
        14,
        [0, grazes ? 0.52 : 0.22, 0],
      ),
    );
    // Layered tapered fur locks radiating around the face ruff and sweeping dynamically backward over shoulders!
    const lockCount = 14;
    for (let i = 0; i < lockCount; i++) {
      const ang = (i * TAU) / lockCount;
      const ca = Math.cos(ang); // lateral
      const sa = Math.sin(ang); // vertical (+1 crown, -1 chin/chest bib)
      const rRadY = 0.092 + Math.abs(ca) * 0.024;
      const rRadZ = sa > 0 ? 0.094 : 0.112;
      const root: Vec3 = [
        head[0] - 0.018,
        head[1] + ca * rRadY * 0.86,
        head[2] + sa * rRadZ * 0.86,
      ];
      const mid: Vec3 = [
        head[0] - 0.068 - (i % 2) * 0.016,
        head[1] + ca * (rRadY * 1.24),
        head[2] + sa * (rRadZ * 1.18) - (sa < 0 ? 0.018 : 0),
      ];
      const tip: Vec3 = [
        lerp(mid[0], shoulder[0] - 0.085, 0.62) - (i % 3) * 0.014,
        lerp(mid[1], shoulder[1] + ca * bodyW * 1.18, 0.55),
        lerp(mid[2], shoulder[2] + sa * bodyD * 0.92, 0.52) - (sa < 0 ? 0.025 : 0.008),
      ];
      mesh.push(
        ...sculptTube(
          [root, mid, tip],
          [0.036, 0.032 + (i % 2) * 0.006, 0.012],
          maneMat,
          7,
          'both',
        ),
      );
    }
    // Deep shaggy chest bib & shoulder mantle sweeping smoothly back over withers
    mesh.push(
      ...sculptEllipsoid(
        [
          lerp(shoulder[0], neckMid[0], 0.35) - 0.035,
          neckMid[1] * 0.5,
          lerp(shoulder[2], neckMid[2], 0.3) + 0.02,
        ],
        [0.128, bodyW * 1.18, bodyD * 0.86],
        maneMat,
        8,
        12,
        [0, grazes ? 0.45 : 0.16, 0],
      ),
      ...sculptEllipsoid(
        [
          lerp(shoulder[0], head[0], 0.42),
          head[1] * 0.55,
          lerp(shoulder[2], head[2], 0.35) - 0.115,
        ],
        [0.095, bodyW * 0.92, 0.09],
        maneMat,
        7,
        10,
      ),
    );
  }

  // Sculpted expressive feline head: cranium, brow ridge, cheekbones, muzzle pads, cream chin, nose, eyes, dark-backed ears!
  const hL = 0.096 * headScale;
  const hW = 0.084 * headScale;
  const hH = 0.086 * headScale;
  const jawDrop = asleep ? 0 : nibble * 0.026 + (play ? Math.max(0, wave) * 0.02 : 0);

  mesh.push(
    // Main feline skull
    ...sculptEllipsoid(head, [hL, hW, hH], coatMat, 8, 12),
    // Sculpted brow ridge & forehead plane
    ...sculptEllipsoid(
      [head[0] + hL * 0.35, head[1], head[2] + hH * 0.42],
      [hL * 0.52, hW * 0.72, hH * 0.36],
      coatMat,
      6,
      10,
    ),
    // Broad feline snout bridge
    ...sculptEllipsoid(
      [head[0] + hL * 0.82, head[1], head[2] - hH * 0.08],
      [hL * 0.62, hW * 0.56, hH * 0.46],
      coatMat,
      7,
      10,
    ),
    // Cream lower chin & jaw
    ...sculptEllipsoid(
      [head[0] + hL * 0.78, head[1], head[2] - hH * 0.56 - jawDrop],
      [hL * 0.54, hW * 0.52, hH * 0.3],
      creamMat,
      6,
      10,
    ),
    // Sculpted dark terracotta nose leather
    ...sculptEllipsoid(
      [head[0] + hL * 1.36, head[1], head[2] - hH * 0.02],
      [0.022 * headScale, 0.029 * headScale, 0.02 * headScale],
      NOSE_LION,
      5,
      8,
    ),
  );

  // Whisker pads + cheeks + eyes + dark-backed rounded feline ears
  for (const side of SIDES) {
    // Cream muzzle whisker pad
    mesh.push(
      ...sculptEllipsoid(
        [head[0] + hL * 1.02, head[1] + side * hW * 0.36, head[2] - hH * 0.24],
        [hL * 0.38, hW * 0.32, hH * 0.28],
        creamMat,
        5,
        8,
      ),
    );
    // Warm amber-gold eye with catchlight
    if (!asleep && !(pose === 'idle' && frame === 4)) {
      const eyePos: Vec3 = [head[0] + hL * 0.52, head[1] + side * hW * 0.82, head[2] + hH * 0.22];
      addEye(
        mesh,
        eyePos,
        [0.017 * headScale, 0.011 * headScale, 0.015 * headScale],
        side,
        EYE_AMBER,
      );
      // Dark feline pupil
      mesh.push(
        ...sculptEllipsoid(
          [eyePos[0] + 0.006, eyePos[1] + side * 0.006, eyePos[2]],
          [0.01 * headScale, 0.008 * headScale, 0.011 * headScale],
          EYE_DARK,
          4,
          6,
        ),
      );
    }
    // Rounded feline ear with signature DARK EAR BACK & pale warm inner dish!
    const earBase: Vec3 = [head[0] - hL * 0.28, head[1] + side * hW * 0.72, head[2] + hH * 0.56];
    const earLen = (isCub ? 0.056 : 0.048) * headScale;
    const earTip: Vec3 = [
      earBase[0] - earLen * (stalk ? 0.65 : 0.22),
      earBase[1] + side * earLen * (stalk ? 0.68 : 0.45),
      earBase[2] + earLen * (stalk ? 0.52 : asleep ? 0.42 : 0.96) + wave * 0.006,
    ];
    mesh.push(
      ...sculptCuppedEar(earBase, earTip, side, earLen * 0.68, 0.012, earBackMat, innerEarMat),
    );
  }

  // 4 Articulated feline legs with paws
  for (const side of SIDES) {
    for (const end of SIDES) {
      const phase = (side > 0 ? 0.5 : 0) + (end > 0 ? 0.25 : 0);
      const strideLen = legH * (play ? 1.15 : stalk ? 0.78 : 0.8);
      const step = m.stride
        ? stepFoot(m.cycle, phase, strideLen, legH * (play ? 0.34 : stalk ? 0.16 : 0.24))
        : { x: 0, lift: 0 };
      const hip: Vec3 = [
        end * bodyLen * (end > 0 ? 0.62 : 0.68),
        side * bodyW * 0.66,
        (end > 0 ? shZ : rumpZ) - bodyD * 0.26,
      ];
      const foot: Vec3 = [
        hip[0] + (asleep ? (end > 0 ? 0.11 : -0.07) : step.x),
        hip[1] + (asleep ? side * bodyW * 0.45 : 0),
        0.018 + step.lift,
      ];
      addArticulatedLeg(mesh, {
        hip,
        foot,
        end,
        side,
        asleep,
        lift: step.lift,
        upperR: (isCub ? 0.05 : 0.054) * (end < 0 ? 1.08 : 1),
        midR: isCub ? 0.033 : 0.032,
        ankleR: isCub ? 0.026 : 0.024,
        matUpper: coatMat,
        footKind: 'paw',
        pawMat: creamMat,
        hoofMat: earBackMat,
      });
    }
  }

  // Long sweeping muscular feline tail with prominent sculpted dark spade tuft
  const rumpPt: Vec3 = [-bodyLen * 0.94, 0, rumpZ + bodyD * 0.18];
  const sway = wave * (play ? 0.16 : stalk ? 0.06 : 0.09);
  const tailLen = 0.34;
  const t1: Vec3 = [rumpPt[0] - tailLen * 0.36, sway * 0.35, asleep ? 0.07 : rumpPt[2] - 0.07];
  const t2: Vec3 = [
    rumpPt[0] - tailLen * 0.72,
    asleep ? 0.12 : sway * 0.85,
    asleep ? 0.03 : Math.max(0.07, rumpPt[2] - (stalk ? 0.11 : 0.15)),
  ];
  const tEnd: Vec3 = [
    rumpPt[0] - tailLen * (asleep ? 0.56 : 1.02),
    asleep ? 0.18 : sway * 1.25,
    asleep ? 0.032 : Math.max(0.08, t2[2] + (play ? 0.08 : stalk ? 0.03 : 0.045)),
  ];
  mesh.push(
    ...sculptTube([rumpPt, t1, t2, tEnd], [0.022, 0.017, 0.014, 0.011], coatMat, 8, 'both'),
    // Dark spade tuft at tail tip
    ...sculptEllipsoid(
      [tEnd[0] - 0.022, tEnd[1], tEnd[2] + 0.008],
      [0.048, 0.024, 0.028],
      tailTuftMat,
      6,
      10,
      [0, -0.35, 0],
    ),
  );

  return mesh;
}

// ============================================================================
// 2. ZEBRA — Crisp curved organic stripes wrapping neck/barrel/haunches/legs + upright striped mane
// ============================================================================
function buildZebra(pose: AnimalPose, frame: number, variant: AnimalSpriteVariant): SculptMesh {
  const m = animalMotion(pose, frame);
  const { asleep, stalk, play, breath, wave, nibble } = m;
  const isFoal = variant === 'juvenile';
  const grazes = pose === 'eat';

  const legH = isFoal ? 0.33 : 0.31;
  const bodyLen = isFoal ? 0.265 : 0.305;
  const bodyW = isFoal ? 0.105 : 0.128;
  const bodyD = isFoal ? 0.128 : 0.152;
  const frontDip = stalk ? legH * 0.16 : play ? legH * (0.1 + Math.max(0, wave) * 0.16) : 0;
  const strideBob = m.stride ? Math.cos(m.cycle * TAU * 2) * 0.013 : 0;
  const bodyZ = (asleep ? bodyD * 0.38 : legH) + bodyD * 0.92 + breath - frontDip * 0.4 + strideBob;

  const warmIvory: Rgb = [248, 240, 224];
  const velvetBlack: Rgb = [26, 24, 30];
  const shadowMuzzle: Rgb = [36, 32, 34];

  const shoulder: Vec3 = [bodyLen * 0.56, 0, bodyZ + bodyD * 0.24 - frontDip * 0.42];
  const neckLen = isFoal ? 0.21 : 0.245;
  const head: Vec3 = [
    grazes ? bodyLen * 1.18 + neckLen * 0.52 : asleep ? bodyLen * 0.92 : bodyLen * 0.96,
    asleep ? bodyW * 0.45 : (play ? 0.045 : 0.012) * wave,
    grazes
      ? 0.115 + nibble * 0.04
      : asleep
        ? 0.11 + breath
        : bodyZ + neckLen + wave * 0.014 - frontDip,
  ];
  const neckMid: Vec3 = [
    lerp(shoulder[0], head[0], 0.52),
    head[1] * 0.55,
    lerp(shoulder[2], head[2], 0.54) + 0.015,
  ];

  // Crisp subpixel-antialiased analytical 3D zebra stripe helper (ZERO blurry noise!)
  const stripeWave = (coord: number, spacing: number, duty = 0.16): number => {
    const c = Math.cos((coord * TAU) / spacing);
    // Razor-crisp edge transition over narrow band [duty - 0.14, duty + 0.14]
    return smoothstep(duty - 0.14, duty + 0.14, c);
  };

  // Body coat: vertical barrel stripes -> iconic sweeping diagonal haunch/rump bands -> clean ivory belly!
  const bodyStripeMat: SculptMaterial = {
    base: warmIvory,
    fallback: PAL_WHITE,
    rim: 0.32,
    grain: 3,
    rgbShader(p, n) {
      const lx = p[0];
      const lz = p[2] - bodyZ;
      const bellyFade = smoothstep(-bodyD * 0.48, -bodyD * 0.9, lz) * smoothstep(0.1, -0.6, n[2]);
      // Transition cleanly from vertical barrel stripes to broad sweeping diagonal Plains Zebra rump stripes behind x = -0.04!
      const rumpMix = smoothstep(-0.02, -0.16, lx);
      const barrelCoord = lx + 0.018 * Math.sin(lz * 15) + Math.abs(p[1]) * 0.08;
      const rumpCoord = lx * 0.58 - lz * 0.82 + 0.012 * Math.sin(p[1] * 14);
      const coord = lerp(barrelCoord, rumpCoord, rumpMix);
      const spacing = lerp(0.078, 0.092, rumpMix);
      let dark = stripeWave(coord, spacing, 0.16);
      // Clean dorsal spine stripe running down the middle of the back!
      const dorsalStripe = smoothstep(0.028, 0.01, Math.abs(p[1])) * smoothstep(0.58, 0.84, n[2]);
      dark = Math.max(dark, dorsalStripe);
      dark *= 1 - bellyFade * 0.88;
      return mixRgb(warmIvory, velvetBlack, dark);
    },
  };

  // Neck coat: crisp parallel stripes wrapping cleanly around the arched equine neck
  const neckDir = normalize(head[0] - shoulder[0], head[1] - shoulder[1], head[2] - shoulder[2]);
  const neckStripeMat: SculptMaterial = {
    base: warmIvory,
    fallback: PAL_WHITE,
    rim: 0.32,
    grain: 3.5,
    rgbShader(p) {
      const dx = p[0] - shoulder[0];
      const dy = p[1] - shoulder[1];
      const dz = p[2] - shoulder[2];
      const along = dx * neckDir[0] + dy * neckDir[1] + dz * neckDir[2];
      const dark = stripeWave(along + 0.01 * Math.sin(dy * 18), 0.062, 0.02);
      return mixRgb(warmIvory, velvetBlack, dark);
    },
  };

  // Face coat: delicate narrow stripes converging toward velvety dark muzzle
  const faceStripeMat: SculptMaterial = {
    base: warmIvory,
    fallback: PAL_WHITE,
    rim: 0.28,
    grain: 3,
    rgbShader(p) {
      const dx = p[0] - head[0];
      const dz = p[2] - head[2];
      const muzzleMix = smoothstep(0.075, 0.125, dx);
      const chevron = dx * 0.72 - dz * 0.68 - Math.abs(p[1] - head[1]) * 0.35;
      const dark = stripeWave(chevron, 0.036, 0.08);
      return mixRgb(mixRgb(warmIvory, velvetBlack, dark), shadowMuzzle, muzzleMix);
    },
  };

  // Leg coat: crisp horizontal rings down to dark pastern/hoof
  const legStripeMat: SculptMaterial = {
    base: warmIvory,
    fallback: PAL_WHITE,
    rim: 0.26,
    grain: 3,
    rgbShader(p) {
      const dark = stripeWave(p[2] + 0.008 * Math.sin(p[0] * 14), 0.048, 0.05);
      const coronet = smoothstep(0.058, 0.032, p[2]);
      return mixRgb(warmIvory, velvetBlack, Math.max(dark, coronet * 0.85));
    },
  };

  const muzzleMat: SculptMaterial = {
    base: shadowMuzzle,
    fallback: PAL_GLOOM,
    spec: 0.22,
    specPower: 18,
    rim: 0.22,
    grain: 3,
  };

  const maneMat: SculptMaterial = {
    base: velvetBlack,
    fallback: PAL_GLOOM,
    rim: 0.32,
    grain: 5,
    rgbShader(p) {
      const dx = p[0] - shoulder[0];
      const dy = p[1] - shoulder[1];
      const dz = p[2] - shoulder[2];
      const along = dx * neckDir[0] + dy * neckDir[1] + dz * neckDir[2];
      // Alternating crisp black & ivory upright mane tufts with dark top crest!
      const dark = stripeWave(along, 0.062, -0.15);
      return mixRgb(warmIvory, velvetBlack, dark);
    },
  };

  const mesh: SculptMesh = [];

  // Compact sturdy equine barrel torso with crisp withers & rounded muscular croup
  mesh.push(
    ...sculptTorsoLoft(
      [
        {
          center: [-bodyLen * 0.95, 0, bodyZ + 0.005],
          ry: bodyW * 0.76,
          rzTop: bodyD * 0.78,
          rzBot: bodyD * 0.62,
        },
        {
          center: [-bodyLen * 0.52, 0, bodyZ + 0.025],
          ry: bodyW * 0.98,
          rzTop: bodyD * 0.96,
          rzBot: bodyD * 0.84,
        }, // rounded croup
        {
          center: [0, 0, bodyZ - 0.008],
          ry: bodyW * 1.02,
          rzTop: bodyD * 0.94,
          rzBot: bodyD * 0.96,
        }, // deep barrel
        {
          center: [bodyLen * 0.5, 0, bodyZ + 0.025],
          ry: bodyW * 0.94,
          rzTop: bodyD * 1.06,
          rzBot: bodyD * 0.92,
        }, // prominent withers
        {
          center: [bodyLen * 0.82, 0, bodyZ - 0.015],
          ry: bodyW * 0.78,
          rzTop: bodyD * 0.82,
          rzBot: bodyD * 0.76,
        },
      ],
      bodyStripeMat,
      14,
      0.042,
      0.042,
    ),
  );

  // Arched muscular equine neck
  const neckW = isFoal ? 0.064 : 0.072;
  mesh.push(
    ...sculptTube(
      [shoulder, neckMid, [head[0] - 0.03, head[1], head[2] + 0.005]],
      [
        [neckW * 1.05, neckW * 1.48],
        [neckW * 0.82, neckW * 1.18],
        [neckW * 0.66, neckW * 0.88],
      ],
      neckStripeMat,
      10,
      'both',
    ),
  );

  // Iconic upright striped zebra mane ridge running from withers to poll!
  const manePts: Vec3[] = [];
  const maneRadii: (readonly [number, number])[] = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    const bx = lerp(shoulder[0] - 0.04, head[0] - 0.035, t);
    const by = lerp(shoulder[1], head[1], t);
    const bz = lerp(shoulder[2] + 0.085, head[2] + 0.068, t) + Math.sin(t * Math.PI) * 0.024;
    manePts.push([bx - 0.032, by, bz + 0.024]);
    const h = (isFoal ? 0.036 : 0.044) * (0.72 + 0.35 * Math.sin(t * Math.PI));
    maneRadii.push([0.017, h]);
  }
  mesh.push(...sculptTube(manePts, maneRadii, maneMat, 8, 'both'));

  // Sculpted equine head: refined sloping face, cheekbones, dark velvety muzzle & jaw
  const jawDrop = asleep ? 0 : nibble * 0.022 + (play ? Math.max(0, wave) * 0.016 : 0);
  const muzzle: Vec3 = [head[0] + 0.115, head[1], head[2] - 0.034];
  mesh.push(
    ...sculptEllipsoid(head, [0.092, 0.066, 0.074], faceStripeMat, 8, 12, [0, 0.25, 0]),
    ...sculptTube(
      [
        [head[0] + 0.025, head[1], head[2] - 0.008],
        [head[0] + 0.08, head[1], head[2] - 0.022],
        muzzle,
      ],
      [
        [0.052, 0.058],
        [0.042, 0.046],
        [0.036, 0.038],
      ],
      faceStripeMat,
      10,
      'both',
    ),
    // Velvety dark muzzle & lower lip
    ...sculptEllipsoid(
      [muzzle[0] + 0.02, muzzle[1], muzzle[2] - 0.004],
      [0.036, 0.036, 0.034],
      muzzleMat,
      6,
      10,
    ),
    ...sculptEllipsoid(
      [muzzle[0] + 0.005, muzzle[1], muzzle[2] - 0.028 - jawDrop],
      [0.034, 0.028, 0.02],
      muzzleMat,
      5,
      8,
    ),
  );

  // Tall pointed cupped zebra ears (white inner rim + dark tips) & dark eyes
  const innerEarWhite: SculptMaterial = {
    base: warmIvory,
    fallback: PAL_IVORY,
    rim: 0.2,
    grain: 2,
  };
  for (const side of SIDES) {
    if (!asleep && !(pose === 'idle' && frame === 4)) {
      addEye(
        mesh,
        [head[0] + 0.038, head[1] + side * 0.062, head[2] + 0.018],
        [0.015, 0.01, 0.014],
        side,
        EYE_DARK,
      );
    }
    const earBase: Vec3 = [head[0] - 0.034, head[1] + side * 0.048, head[2] + 0.056];
    const earTip: Vec3 = [
      earBase[0] - 0.018,
      earBase[1] + side * 0.034,
      earBase[2] + (asleep ? 0.036 : 0.078) + wave * 0.007,
    ];
    mesh.push(...sculptCuppedEar(earBase, earTip, side, 0.028, 0.009, muzzleMat, innerEarWhite));
  }

  // 4 Slender articulated equine legs with horizontal leg stripes & glossy dark hooves
  for (const side of SIDES) {
    for (const end of SIDES) {
      const phase = (side > 0 ? 0.5 : 0) + (end > 0 ? 0.25 : 0);
      const strideLen = legH * (play ? 1.08 : 0.72);
      const step = m.stride
        ? stepFoot(m.cycle, phase, strideLen, legH * (play ? 0.34 : 0.24))
        : { x: 0, lift: 0 };
      const hip: Vec3 = [
        end * bodyLen * 0.62,
        side * bodyW * 0.66,
        bodyZ - bodyD * 0.24 - (end > 0 ? frontDip * 0.45 : 0),
      ];
      const foot: Vec3 = [
        hip[0] + (asleep ? -end * bodyLen * 0.24 : step.x),
        hip[1] + (asleep ? side * bodyW * 0.48 : 0),
        0.018 + step.lift,
      ];
      addArticulatedLeg(mesh, {
        hip,
        foot,
        end,
        side,
        asleep,
        lift: step.lift,
        upperR: isFoal ? 0.044 : 0.052,
        midR: isFoal ? 0.025 : 0.028,
        ankleR: isFoal ? 0.017 : 0.019,
        matUpper: bodyStripeMat,
        matLower: legStripeMat,
        footKind: 'hoof',
        hoofMat: HOOF_DARK,
      });
    }
  }

  // Swishing striped tail with bold black horsehair tassel
  const rumpPt: Vec3 = [-bodyLen * 0.94, 0, bodyZ + bodyD * 0.28];
  const sway = wave * (play ? 0.14 : 0.075);
  const tMid: Vec3 = [rumpPt[0] - 0.08, sway * 0.55, asleep ? 0.09 : bodyZ - 0.04];
  const tEnd: Vec3 = [
    rumpPt[0] - (asleep ? 0.11 : 0.135),
    asleep ? 0.11 : sway * 1.15,
    asleep ? 0.032 : Math.max(0.08, bodyZ - 0.24),
  ];
  mesh.push(
    ...sculptTube([rumpPt, tMid, tEnd], [0.018, 0.013, 0.01], bodyStripeMat, 7, 'both'),
    ...sculptEllipsoid(
      [tEnd[0] - 0.01, tEnd[1], tEnd[2] - 0.025],
      [0.026, 0.022, 0.048],
      muzzleMat,
      6,
      8,
    ),
  );

  return mesh;
}

// ============================================================================
// 3. ELEPHANT — Domed cranium, wide rippled fanning ears w/ warm inner shading, S-curved trunk, tusks, toenails
// ============================================================================
function buildElephant(pose: AnimalPose, frame: number, variant: AnimalSpriteVariant): SculptMesh {
  const m = animalMotion(pose, frame);
  const { asleep, play, breath, wave, nibble } = m;
  const isCalf = variant === 'juvenile';
  const grazes = pose === 'eat';

  const legH = isCalf ? 0.26 : 0.305;
  const bodyLen = isCalf ? 0.33 : 0.405;
  const bodyW = isCalf ? 0.21 : 0.248;
  const bodyD = isCalf ? 0.23 : 0.275;
  const strideBob = m.stride ? Math.cos(m.cycle * TAU * 2) * 0.012 : 0;
  const bodyZ = (asleep ? bodyD * 0.42 : legH) + bodyD * 0.88 + breath + strideBob;

  // Textured warm slate-taupe-grey hide with subtle fold/crevice shading (NEVER flat metallic blue!)
  const hideWarm: Rgb = [148, 142, 134];
  const hideCool: Rgb = [114, 118, 126];
  const hideCrevice: Rgb = [76, 74, 78];

  const hideMat: SculptMaterial = {
    base: hideWarm,
    fallback: PAL_SLATE,
    rim: 0.3,
    grain: 6.5,
    rgbShader(p, n) {
      const sunTop = smoothstep(-0.2, 0.75, n[2]);
      let col = mixRgb(hideCool, hideWarm, sunTop);
      // Subtle organic leather skin fold creases (vertical flank folds + horizontal joint/trunk wrinkles)
      const flankFold = Math.sin(
        p[0] * 38 + valueNoise3(p[0] * 12, p[1] * 12, p[2] * 12, 19) * 1.8,
      );
      const kneeWrinkle = Math.sin(
        p[2] * 48 + valueNoise3(p[0] * 16, p[1] * 16, p[2] * 16, 23) * 1.4,
      );
      const foldLine = smoothstep(0.68, 0.96, Math.max(flankFold * 0.65, kneeWrinkle * 0.55));
      const dustyBack = smoothstep(0.55, 0.92, n[2]) * 0.14;
      col = mixRgb(col, hideCrevice, foldLine * 0.24);
      col = mixRgb(col, [164, 152, 134], dustyBack);
      return col;
    },
  };

  // Ringed elephant trunk material with crisp transverse muscular wrinkle bands!
  const trunkMat: SculptMaterial = {
    base: hideWarm,
    fallback: PAL_SLATE,
    rim: 0.32,
    grain: 6,
    rgbShader(p, n) {
      const sunTop = smoothstep(-0.2, 0.75, n[2]);
      let col = mixRgb(hideCool, hideWarm, sunTop);
      const rings = smoothstep(0.55, 0.95, Math.sin((p[0] * 0.65 - p[2] * 0.85) * 95));
      col = mixRgb(col, hideCrevice, rings * 0.26);
      return col;
    },
  };

  // Warm rose-terracotta / dusty-mauve inner-ear shading for large African fanning ears
  const innerEarMat: SculptMaterial = {
    base: [152, 126, 120],
    fallback: PAL_SLATE,
    rim: 0.25,
    grain: 5,
    doubleSided: true,
    rgbShader(p) {
      const vein = smoothstep(0.55, 0.92, Math.sin(p[2] * 44 - p[0] * 26));
      return mixRgb([154, 124, 118], [116, 98, 98], vein * 0.35);
    },
  };

  const outerEarMat: SculptMaterial = {
    base: hideWarm,
    fallback: PAL_SLATE,
    rim: 0.38,
    grain: 6,
    doubleSided: true,
    rgbShader(p, n) {
      const ripple = smoothstep(0.5, 0.92, Math.sin(p[2] * 38 + p[0] * 22));
      const base = mixRgb(hideCool, hideWarm, smoothstep(-0.2, 0.7, n[2]));
      return mixRgb(base, hideCrevice, ripple * 0.22);
    },
  };

  const tuskMat: SculptMaterial = {
    base: [246, 236, 208],
    fallback: PAL_IVORY,
    spec: 0.56,
    specPower: 28,
    rim: 0.42,
    grain: 2,
    rgbShader(p) {
      // Subtle warm amber darkening toward tusk root sheath
      const rootDark = smoothstep(0.58, 0.44, p[0]);
      return mixRgb([248, 238, 210], [202, 184, 148], rootDark * 0.55);
    },
  };

  const mesh: SculptMesh = [];

  // Iconic African savanna elephant torso: high shoulder arch -> subtle saddle dip -> sloped muscular rump -> massive deep barrel belly
  mesh.push(
    ...sculptTorsoLoft(
      [
        {
          center: [-bodyLen * 0.96, 0, bodyZ - 0.04],
          ry: bodyW * 0.68,
          rzTop: bodyD * 0.66,
          rzBot: bodyD * 0.54,
        },
        {
          center: [-bodyLen * 0.55, 0, bodyZ + 0.01],
          ry: bodyW * 0.94,
          rzTop: bodyD * 0.94,
          rzBot: bodyD * 0.84,
        },
        {
          center: [-bodyLen * 0.05, 0, bodyZ - 0.015],
          ry: bodyW * 1.04,
          rzTop: bodyD * 0.92,
          rzBot: bodyD * 1.04,
        }, // subtle saddle dip + full belly
        {
          center: [bodyLen * 0.46, 0, bodyZ + 0.032],
          ry: bodyW * 1.02,
          rzTop: bodyD * 1.06,
          rzBot: bodyD * 0.96,
        }, // high muscular shoulders!
        {
          center: [bodyLen * 0.82, 0, bodyZ + 0.01],
          ry: bodyW * 0.86,
          rzTop: bodyD * 0.88,
          rzBot: bodyD * 0.82,
        },
      ],
      hideMat,
      16,
      0.05,
      0.05,
    ),
  );

  // Massive sculpted high-domed elephant cranium!
  const headX = bodyLen * (grazes ? 1.12 : asleep ? 0.96 : 1.05);
  const headY = asleep ? bodyW * 0.25 : (play ? 0.04 : 0.01) * wave;
  const headZ = grazes
    ? bodyZ - 0.08 + nibble * 0.03
    : asleep
      ? 0.2 + breath
      : bodyZ + 0.105 + wave * 0.014;
  const head: Vec3 = [headX, headY, headZ];

  // Short thick muscular elephant neck blending seamlessly into cranium
  mesh.push(
    ...sculptTube(
      [
        [bodyLen * 0.62, 0, bodyZ + 0.055],
        [lerp(bodyLen * 0.62, head[0], 0.55), head[1] * 0.5, lerp(bodyZ + 0.055, head[2], 0.55)],
        [head[0] - 0.04, head[1], head[2] - 0.01],
      ],
      [
        [bodyW * 0.72, bodyD * 0.76],
        [bodyW * 0.62, bodyD * 0.66],
        [0.135, 0.145],
      ],
      hideMat,
      12,
      'both',
    ),
    // Main skull + iconic high domed forehead crown + prominent brow ridges + heavy lower jaw
    ...sculptEllipsoid(head, [0.162, 0.148, 0.168], hideMat, 10, 14),
    ...sculptEllipsoid(
      [head[0] - 0.01, head[1], head[2] + 0.115],
      [0.128, 0.122, 0.095],
      hideMat,
      8,
      12,
    ), // high dome!
    ...sculptEllipsoid(
      [head[0] + 0.065, head[1], head[2] + 0.025],
      [0.112, 0.116, 0.092],
      hideMat,
      7,
      10,
    ), // forehead slope
    ...sculptEllipsoid(
      [head[0] + 0.045, head[1], head[2] - 0.105],
      [0.092, 0.088, 0.065],
      hideMat,
      6,
      10,
    ), // chin/jaw
  );

  // ========================================================================
  // LARGE RIPPLED AFRICAN FANNING EARS (thin swept sculptural pinna, clean back vs warm inner dish)
  // ========================================================================
  const earFan = 0.05 + (play ? 0.08 : 0.035) * (0.5 + 0.5 * wave);
  for (const side of SIDES) {
    // Sculpted thin African-ear sheet fanning outward & backward cleanly from the temples!
    const rootX = head[0] - 0.028;
    const rootY = head[1] + side * 0.125;
    const rootZ = head[2] + 0.024;
    const earW = isCalf ? 0.165 : 0.21;
    const earH = isCalf ? 0.175 : 0.215;
    // Outward normal of the ear plane (front-facing inner surface vs rear outer surface)
    const earFrontN = normalize(0.76, side * 0.65, 0);
    const uSteps = 7;
    const vSteps = 7;
    const outerGrid: Vec3[][] = [];
    const innerGrid: Vec3[][] = [];
    for (let i = 0; i <= uSteps; i++) {
      const u = i / uSteps; // 0 = skull hinge -> 1 = outer ear rim
      const outRow: Vec3[] = [];
      const inRow: Vec3[] = [];
      for (let j = 0; j <= vSteps; j++) {
        const v = (j / vSteps) * 2 - 1; // -1 = tapered lower lobe, +1 = broad upper pinna rim
        const widthProfile = Math.sin(u * Math.PI * 0.92 + 0.12);
        const lobeTaper = v < 0 ? 1 + v * 0.44 : 1 - v * 0.14;
        const reach = u * earW * lobeTaper;
        // Ear sweeps wide outward & back over the shoulder without poking upward above the dome
        const sweepBack = -reach * (0.72 - earFan * 1.35) - (1 - Math.abs(v)) * 0.014;
        const flareOut = side * (reach * (0.72 + earFan * 1.45) + 0.014);
        const ripple = Math.sin(v * Math.PI * 2.5) * 0.01 * u;
        const zOff = (v * earH * 0.52 + 0.008) * (0.35 + 0.65 * widthProfile) - u * 0.042;
        const thick = 0.013 * (1 - u * 0.45);
        const px = rootX + sweepBack + ripple;
        const py = rootY + flareOut;
        const pz = rootZ + zOff;
        // Offset cleanly along the ear plane normal so inner rose-shaded cavity never bleeds through rear views!
        outRow.push([px - earFrontN[0] * thick, py - earFrontN[1] * thick, pz]);
        inRow.push([px + earFrontN[0] * thick, py + earFrontN[1] * thick, pz]);
      }
      outerGrid.push(outRow);
      innerGrid.push(inRow);
    }
    mesh.push(
      ...meshFromGrid(outerGrid, outerEarMat, false),
      ...meshFromGrid(innerGrid, innerEarMat, false),
    );

    // Sculpted eye tucked beneath prominent brow ridge
    if (!asleep && !(pose === 'idle' && frame === 4)) {
      addEye(
        mesh,
        [head[0] + 0.088, head[1] + side * 0.122, head[2] + 0.018],
        [0.018, 0.012, 0.016],
        side,
        EYE_DARK,
      );
    }

    // Gleaming curved ivory tusks emerging from sculpted maxillary sheaths (adult only; calf has tiny buds!)
    const sheath: Vec3 = [head[0] + 0.095, head[1] + side * 0.072, head[2] - 0.068];
    mesh.push(...sculptEllipsoid(sheath, [0.038, 0.028, 0.034], hideMat, 5, 8));
    if (!isCalf) {
      const tuskPts: Vec3[] = [
        sheath,
        [sheath[0] + 0.075, sheath[1] + side * 0.028, sheath[2] - 0.055],
        [sheath[0] + 0.165, sheath[1] + side * 0.048, sheath[2] - 0.042],
        [sheath[0] + 0.242, sheath[1] + side * 0.054, sheath[2] + 0.038],
      ];
      mesh.push(...sculptTube(tuskPts, [0.026, 0.021, 0.014, 0.003], tuskMat, 9, 'both'));
    } else {
      // Adorable tiny ivory tusk nubs on calf
      mesh.push(
        ...sculptTube(
          [sheath, [sheath[0] + 0.045, sheath[1] + side * 0.014, sheath[2] - 0.022]],
          [0.014, 0.004],
          tuskMat,
          7,
          'both',
        ),
      );
    }
  }

  // ========================================================================
  // GRACEFUL S-CURVED ARTICULATED TRUNK (6 stations tapering smoothly to twin-lipped tip)
  // ========================================================================
  const tBase: Vec3 = [head[0] + 0.125, head[1], head[2] - 0.018];
  const trunkLift = play ? 0.18 + wave * 0.09 : grazes ? -0.06 + nibble * 0.04 : wave * 0.028;
  const trunkSway = wave * (play ? 0.065 : 0.032);
  const t1: Vec3 = [
    tBase[0] + 0.064,
    tBase[1] + trunkSway * 0.2,
    Math.max(0.14, tBase[2] - 0.105 + trunkLift * 0.2),
  ];
  const t2: Vec3 = [
    t1[0] + 0.038,
    tBase[1] + trunkSway * 0.5,
    Math.max(0.082, t1[2] - 0.122 + trunkLift * 0.45),
  ];
  const t3: Vec3 = [
    t2[0] + (play ? 0.095 : grazes ? 0.075 : 0.042),
    tBase[1] + trunkSway * 0.85,
    Math.max(0.045, t2[2] - (play ? 0.015 : 0.105) + trunkLift * 0.8),
  ];
  const t4: Vec3 = [
    t3[0] + (play ? 0.08 : grazes ? 0.07 : 0.076),
    tBase[1] + trunkSway * 1.15,
    Math.max(0.038, t3[2] + (play ? 0.1 : grazes ? -0.015 : 0.024) + trunkLift * 0.4),
  ];
  const tTip: Vec3 = [
    t4[0] + (play ? 0.015 : 0.038),
    t4[1] + trunkSway * 0.25,
    Math.max(0.044, t4[2] + (play ? 0.06 : 0.042)),
  ];
  mesh.push(
    ...sculptTube(
      [tBase, t1, t2, t3, t4, tTip],
      [0.074, 0.058, 0.046, 0.036, 0.028, 0.022],
      trunkMat,
      10,
      'both',
    ),
    // Sculpted prehensile upper & lower trunk tip fingers
    ...sculptEllipsoid(
      [tTip[0] + 0.014, tTip[1], tTip[2] + 0.008],
      [0.022, 0.02, 0.013],
      trunkMat,
      4,
      8,
    ),
  );

  // 4 Sturdy columnar pillar legs with cushioned pads & pale cream toenails
  for (const side of SIDES) {
    for (const end of SIDES) {
      const phase = (side > 0 ? 0.5 : 0) + (end > 0 ? 0.25 : 0);
      const step = m.stride
        ? stepFoot(m.cycle, phase, legH * 0.56, legH * 0.18)
        : { x: 0, lift: 0 };
      const hip: Vec3 = [
        end * bodyLen * (end > 0 ? 0.54 : 0.6),
        side * bodyW * 0.62,
        bodyZ - bodyD * 0.24,
      ];
      const foot: Vec3 = [
        hip[0] + (asleep ? -end * bodyLen * 0.22 : step.x),
        hip[1] + (asleep ? side * bodyW * 0.36 : 0),
        0.024 + step.lift,
      ];
      addArticulatedLeg(mesh, {
        hip,
        foot,
        end,
        side,
        asleep,
        lift: step.lift,
        upperR: isCalf ? 0.08 : 0.094,
        midR: isCalf ? 0.066 : 0.078,
        ankleR: isCalf ? 0.058 : 0.068,
        matUpper: hideMat,
        footKind: 'column',
      });
    }
  }

  // Slender hanging elephant tail with dark coarse bristle brush
  const rumpPt: Vec3 = [-bodyLen * 0.96, 0, bodyZ + 0.015];
  const sway = wave * 0.055;
  const tailEnd: Vec3 = [
    rumpPt[0] - 0.075,
    asleep ? 0.12 : sway,
    asleep ? 0.04 : Math.max(0.08, bodyZ - 0.27),
  ];
  mesh.push(
    ...sculptTube(
      [rumpPt, [rumpPt[0] - 0.048, sway * 0.5, lerp(rumpPt[2], tailEnd[2], 0.5)], tailEnd],
      [0.022, 0.015, 0.011],
      hideMat,
      7,
      'both',
    ),
    ...sculptEllipsoid(
      [tailEnd[0] - 0.008, tailEnd[1], tailEnd[2] - 0.022],
      [0.022, 0.018, 0.042],
      NOSE_DARK,
      5,
      8,
    ),
  );

  return mesh;
}

// ============================================================================
// 4. GIRAFFE — Sloping back, tall neck w/ dark combed mane, ossicones, crisp reticulated patches fading down legs
// ============================================================================
function voronoiF1F2(u: number, v: number): [number, number, number] {
  let d1 = Infinity;
  let d2 = Infinity;
  let id = 0;
  const iu = Math.floor(u);
  const iv = Math.floor(v);
  for (let i = iu - 1; i <= iu + 1; i++) {
    for (let j = iv - 1; j <= iv + 1; j++) {
      // Deterministic jitter per Voronoi cell
      const jx = Math.sin(i * 127.1 + j * 311.7) * 0.34;
      const jy = Math.cos(i * 269.5 + j * 183.3) * 0.34;
      const dx = u - (i + 0.5 + jx);
      const dy = v - (j + 0.5 + jy);
      const d = Math.hypot(dx, dy);
      if (d < d1) {
        d2 = d1;
        d1 = d;
        id = Math.sin(i * 41.3 + j * 73.9);
      } else if (d < d2) {
        d2 = d;
      }
    }
  }
  return [d1, d2, id];
}

function buildGiraffe(pose: AnimalPose, frame: number, variant: AnimalSpriteVariant): SculptMesh {
  const m = animalMotion(pose, frame);
  const { asleep, play, breath, wave, nibble } = m;
  const isCalf = variant === 'juvenile';
  const grazes = pose === 'eat';

  const legH = isCalf ? 0.48 : 0.54;
  const bodyLen = isCalf ? 0.24 : 0.285;
  const bodyW = isCalf ? 0.095 : 0.112;
  const bodyD = isCalf ? 0.125 : 0.145;
  const strideBob = m.stride ? Math.cos(m.cycle * TAU * 2) * 0.012 : 0;
  const baseZ = (asleep ? bodyD * 0.42 : legH) + bodyD * 0.86 + breath + strideBob;

  // Classic giraffe silhouette: HIGH prominent withers/shoulders sloping steeply down to lower rump!
  const withersZ = baseZ + (asleep ? 0.04 : 0.095);
  const rumpZ = baseZ - (asleep ? 0.02 : 0.035);
  const shoulder: Vec3 = [bodyLen * 0.62, 0, withersZ + 0.03];
  const neckLen = isCalf ? 0.46 : 0.6;

  const head: Vec3 = [
    grazes ? bodyLen * 1.15 + neckLen * 0.72 : asleep ? bodyLen * 0.92 : bodyLen * 1.06,
    asleep ? bodyW * 0.55 : (play ? 0.05 : 0.015) * wave,
    grazes ? 0.12 + nibble * 0.045 : asleep ? 0.115 + breath : withersZ + neckLen + wave * 0.018,
  ];
  const neckMid: Vec3 = [
    lerp(shoulder[0], head[0], 0.52),
    head[1] * 0.55,
    lerp(shoulder[2], head[2], 0.5) + (grazes ? 0.08 : 0),
  ];

  const creamHide: Rgb = [248, 226, 174];
  const creamLowerLeg: Rgb = [242, 228, 192];
  const patchChestnut: Rgb = [160, 82, 36];
  const patchSienna: Rgb = [132, 62, 26];
  const maneDark: Rgb = [68, 38, 24];

  const neckDir = normalize(head[0] - shoulder[0], head[1] - shoulder[1], head[2] - shoulder[2]);

  // Crisp irregular polygonal reticulated chestnut/sienna patches over warm golden-cream hide!
  const reticulatedCoat = (mode: 'body' | 'neck' | 'leg'): SculptMaterial => ({
    base: creamHide,
    fallback: PAL_GOLD,
    rim: 0.34,
    grain: 4,
    rgbShader(p, n) {
      // Fade spots naturally down lower legs (below knee!) to clean pale golden-cream stockings!
      const legFade = mode === 'leg' ? smoothstep(legH * 0.52, legH * 0.84, p[2]) : 1;
      const bellyFade = mode === 'body' ? smoothstep(-0.35, -0.78, n[2]) : 0;
      let u: number;
      let v: number;
      if (mode === 'neck') {
        const dx = p[0] - shoulder[0];
        const dy = p[1] - shoulder[1];
        const dz = p[2] - shoulder[2];
        const along = dx * neckDir[0] + dy * neckDir[1] + dz * neckDir[2];
        const ang = Math.atan2(dy, dx - along * neckDir[0]);
        u = along * 11.5;
        v = ang * 1.45;
      } else {
        u = p[0] * 11.5;
        v = (p[2] - baseZ) * 11.5 + Math.sign(p[1]) * Math.abs(p[1]) * 4.5;
      }
      const [d1, d2, cellId] = voronoiF1F2(u, v);
      const edge = d2 - d1;
      // Crisp golden-cream reticulation veins separating irregular chestnut/sienna polygons!
      const isPatch = smoothstep(0.13, 0.21, edge) * legFade * (1 - bellyFade * 0.85);
      const patchCol = mixRgb(patchChestnut, patchSienna, cellId * 0.5 + 0.5);
      const bgCol = mode === 'leg' ? mixRgb(creamLowerLeg, creamHide, legFade) : creamHide;
      return mixRgb(bgCol, patchCol, isPatch);
    },
  });

  const bodyCoat = reticulatedCoat('body');
  const neckCoat = reticulatedCoat('neck');
  const legCoat = reticulatedCoat('leg');
  const lowerLegMat: SculptMaterial = {
    base: creamLowerLeg,
    fallback: PAL_IVORY,
    rim: 0.28,
    grain: 3.5,
  };
  const maneMat: SculptMaterial = { base: maneDark, fallback: PAL_CHESTNUT, rim: 0.26, grain: 5 };
  const muzzleMat: SculptMaterial = {
    base: [198, 174, 140],
    fallback: PAL_IVORY,
    rim: 0.24,
    grain: 3,
  };
  const ossiconeMat: SculptMaterial = {
    base: [168, 118, 68],
    fallback: PAL_TIMBER,
    rim: 0.28,
    grain: 3,
  };

  const mesh: SculptMesh = [];

  // Steeply sloping giraffe torso: low rounded hindquarters climbing to towering withers!
  mesh.push(
    ...sculptTorsoLoft(
      [
        {
          center: [-bodyLen * 0.94, 0, rumpZ - 0.01],
          ry: bodyW * 0.72,
          rzTop: bodyD * 0.74,
          rzBot: bodyD * 0.56,
        },
        {
          center: [-bodyLen * 0.45, 0, rumpZ + 0.02],
          ry: bodyW * 0.94,
          rzTop: bodyD * 0.88,
          rzBot: bodyD * 0.78,
        },
        {
          center: [bodyLen * 0.05, 0, lerp(rumpZ, withersZ, 0.45)],
          ry: bodyW * 0.96,
          rzTop: bodyD * 0.96,
          rzBot: bodyD * 0.88,
        },
        {
          center: [bodyLen * 0.52, 0, withersZ],
          ry: bodyW * 1.0,
          rzTop: bodyD * 1.14,
          rzBot: bodyD * 0.95,
        }, // high withers hump!
        {
          center: [bodyLen * 0.84, 0, withersZ - 0.02],
          ry: bodyW * 0.82,
          rzTop: bodyD * 0.88,
          rzBot: bodyD * 0.8,
        },
      ],
      bodyCoat,
      14,
      0.04,
      0.04,
    ),
  );

  // Graceful elongated giraffe neck tapering smoothly from shoulder base to delicate throat
  const neckPts: Vec3[] = [
    shoulder,
    [lerp(shoulder[0], neckMid[0], 0.5), neckMid[1] * 0.5, lerp(shoulder[2], neckMid[2], 0.5)],
    neckMid,
    [
      lerp(neckMid[0], head[0], 0.5),
      lerp(neckMid[1], head[1], 0.5),
      lerp(neckMid[2], head[2], 0.5),
    ],
    [head[0] - 0.02, head[1], head[2] - 0.01],
  ];
  mesh.push(
    ...sculptTube(
      neckPts,
      [
        [0.076, 0.105],
        [0.066, 0.088],
        [0.056, 0.074],
        [0.046, 0.06],
        [0.038, 0.048],
      ],
      neckCoat,
      10,
      'both',
    ),
  );

  // Crisp dark combed upright mane ridge running along the back of the giraffe's neck!
  const manePts = neckPts.map(([x, y, z], idx): Vec3 => [
    x - 0.052 + idx * 0.005,
    y,
    z + 0.028 - idx * 0.002,
  ]);
  mesh.push(
    ...sculptTube(
      manePts,
      [
        [0.015, 0.032],
        [0.014, 0.03],
        [0.013, 0.028],
        [0.012, 0.025],
        [0.01, 0.02],
      ],
      maneMat,
      7,
      'both',
    ),
  );

  // Delicate sculpted giraffe head: refined triangular face, forehead bump, velvety muzzle, ossicones & flared ears
  const jawDrop = asleep ? 0 : nibble * 0.022;
  const muzzle: Vec3 = [head[0] + 0.115, head[1], head[2] - 0.032];
  mesh.push(
    ...sculptEllipsoid(head, [0.082, 0.056, 0.064], neckCoat, 8, 12, [0, 0.25, 0]),
    // Median forehead boss/bump
    ...sculptEllipsoid(
      [head[0] + 0.042, head[1], head[2] + 0.038],
      [0.028, 0.022, 0.022],
      neckCoat,
      5,
      8,
    ),
    // Tapered slender snout & velvety muzzle
    ...sculptTube(
      [
        [head[0] + 0.02, head[1], head[2] - 0.008],
        [head[0] + 0.075, head[1], head[2] - 0.022],
        muzzle,
      ],
      [
        [0.044, 0.048],
        [0.032, 0.034],
        [0.026, 0.027],
      ],
      muzzleMat,
      9,
      'both',
    ),
    ...sculptEllipsoid(
      [muzzle[0] + 0.018, muzzle[1], muzzle[2] - 0.002],
      [0.024, 0.026, 0.022],
      muzzleMat,
      5,
      8,
    ),
    ...sculptEllipsoid(
      [muzzle[0] + 0.004, muzzle[1], muzzle[2] - 0.022 - jawDrop],
      [0.024, 0.02, 0.014],
      muzzleMat,
      4,
      8,
    ),
    ...sculptEllipsoid(
      [muzzle[0] + 0.036, muzzle[1], muzzle[2] + 0.004],
      [0.012, 0.018, 0.011],
      NOSE_DARK,
      4,
      6,
    ),
  );

  // Delicate paired ossicones with dark velvety hair tufts + expressive flared cupped ears + dark eyes
  for (const side of SIDES) {
    if (!asleep && !(pose === 'idle' && frame === 4)) {
      addEye(
        mesh,
        [head[0] + 0.03, head[1] + side * 0.054, head[2] + 0.016],
        [0.015, 0.01, 0.015],
        side,
        EYE_DARK,
      );
    }
    // Delicate ossicones rising cleanly from crown
    const oBase: Vec3 = [head[0] - 0.016, head[1] + side * 0.026, head[2] + 0.048];
    const oLen = isCalf ? 0.056 : 0.078;
    const oTip: Vec3 = [oBase[0] - 0.014, oBase[1] + side * 0.008, oBase[2] + oLen];
    mesh.push(
      ...sculptTube([oBase, oTip], [0.012, 0.01], ossiconeMat, 7, 'both'),
      ...sculptEllipsoid(oTip, [0.017, 0.016, 0.018], maneMat, 5, 8),
    );
    // Flared horizontal-swept giraffe ears below ossicones
    const eBase: Vec3 = [head[0] - 0.036, head[1] + side * 0.048, head[2] + 0.032];
    const eTip: Vec3 = [eBase[0] - 0.024, eBase[1] + side * 0.072, eBase[2] + 0.036 + wave * 0.008];
    mesh.push(...sculptCuppedEar(eBase, eTip, side, 0.024, 0.008, neckCoat, lowerLegMat));
  }

  // 4 Ultra-slender articulated giraffe legs (reticulated upper thigh fading cleanly to pale cream lower legs!)
  for (const side of SIDES) {
    for (const end of SIDES) {
      const phase = (side > 0 ? 0.5 : 0) + (end > 0 ? 0.25 : 0);
      const strideLen = legH * (play ? 0.78 : 0.54);
      const step = m.stride
        ? stepFoot(m.cycle, phase, strideLen, legH * (play ? 0.22 : 0.16))
        : { x: 0, lift: 0 };
      const splay = grazes && end > 0 ? side * 0.085 : 0; // Classic giraffe grazing splay!
      const hip: Vec3 = [
        end * bodyLen * 0.62,
        side * bodyW * 0.66,
        (end > 0 ? withersZ : rumpZ) - bodyD * 0.24,
      ];
      const foot: Vec3 = [
        hip[0] + (asleep ? -end * bodyLen * 0.28 : step.x) + (grazes && end > 0 ? 0.05 : 0),
        hip[1] + (asleep ? side * bodyW * 0.5 : splay),
        0.018 + step.lift,
      ];
      addArticulatedLeg(mesh, {
        hip,
        foot,
        end,
        side,
        asleep,
        lift: step.lift,
        upperR: isCalf ? 0.04 : 0.046,
        midR: isCalf ? 0.021 : 0.024,
        ankleR: isCalf ? 0.015 : 0.016,
        matUpper: legCoat,
        matLower: lowerLegMat,
        footKind: 'cloven',
        hoofMat: HOOF_DARK,
      });
    }
  }

  // Long swishing cream tail with rich dark brush tassel
  const rumpPt: Vec3 = [-bodyLen * 0.92, 0, rumpZ + 0.025];
  const sway = wave * (play ? 0.16 : 0.09);
  const tMid: Vec3 = [rumpPt[0] - 0.065, sway * 0.55, asleep ? 0.08 : rumpZ - 0.14];
  const tEnd: Vec3 = [
    rumpPt[0] - (asleep ? 0.09 : 0.115),
    asleep ? 0.1 : sway * 1.2,
    asleep ? 0.032 : Math.max(0.09, rumpZ - 0.34),
  ];
  mesh.push(
    ...sculptTube([rumpPt, tMid, tEnd], [0.015, 0.011, 0.008], lowerLegMat, 7, 'both'),
    ...sculptEllipsoid(
      [tEnd[0] - 0.006, tEnd[1], tEnd[2] - 0.028],
      [0.024, 0.02, 0.052],
      maneMat,
      6,
      8,
    ),
  );

  return mesh;
}

// ============================================================================
// 5. BISON — Towering shaggy dark-chocolate humped forequarters & beard contrasting lighter warm-brown hindquarters, curved dark horns
// ============================================================================
function buildBison(pose: AnimalPose, frame: number, variant: AnimalSpriteVariant): SculptMesh {
  const m = animalMotion(pose, frame);
  const { asleep, play, breath, wave, nibble } = m;
  const isCalf = variant === 'juvenile';
  const grazes = pose === 'eat';

  const legH = isCalf ? 0.21 : 0.235;
  const bodyLen = isCalf ? 0.28 : 0.33;
  const bodyW = isCalf ? 0.14 : 0.172;
  const bodyD = isCalf ? 0.145 : 0.176;
  const strideBob = m.stride ? Math.cos(m.cycle * TAU * 2) * 0.012 : 0;
  const bodyZ = (asleep ? bodyD * 0.42 : legH) + bodyD * 0.92 + breath + strideBob;

  // Signature dramatic bison contrast: deep shaggy dark chocolate-espresso forequarters vs lighter warm tawny-brown hindquarters!
  const shaggyDark: Rgb = isCalf ? [148, 88, 50] : [76, 48, 34];
  const shaggyHighlight: Rgb = isCalf ? [182, 114, 66] : [124, 78, 50];
  const hindLight: Rgb = isCalf ? [180, 120, 72] : [164, 114, 70];
  const hindDark: Rgb = isCalf ? [146, 92, 54] : [126, 84, 50];

  const hindMat: SculptMaterial = {
    base: hindLight,
    fallback: PAL_CHESTNUT,
    rim: 0.34,
    grain: 5.5,
    rgbShader(p, n) {
      // Smooth contrast line behind the massive shaggy cape (~x = -0.02)
      const capeMix = smoothstep(-0.08, 0.06, p[0]);
      const wool = valueNoise3(p[0] * 28, p[1] * 28, p[2] * 32, 61);
      const rearCol = mixRgb(hindDark, hindLight, smoothstep(-0.2, 0.75, n[2]));
      const frontCol = mixRgb(
        shaggyDark,
        shaggyHighlight,
        smoothstep(0.25, 0.88, n[2]) * 0.65 + wool * 0.25,
      );
      return shadeRgb(mixRgb(rearCol, frontCol, capeMix), 1 + wool * 0.07);
    },
  };

  const shaggyMat: SculptMaterial = {
    base: shaggyDark,
    fallback: PAL_WOOD,
    rim: 0.42,
    grain: 8,
    rgbShader(p, n) {
      // Rich woolly tufted fur locks across hump, cape, pantaloons & chin beard
      const tuft = valueNoise3(p[0] * 32, p[1] * 32, p[2] * 36, 73);
      const topSun = smoothstep(0.25, 0.9, n[2]);
      let col = mixRgb(shaggyDark, shaggyHighlight, clamp(topSun * 0.75 + tuft * 0.22, 0, 1));
      // Subtle espresso shadow depth inside lower fleece
      if (p[2] < bodyZ - 0.04) col = shadeRgb(col, 0.88);
      return shadeRgb(col, 1 + tuft * 0.12);
    },
  };

  // Curved dark slate-black horns with subtle lighter worn keratin curve so horns read cleanly against the shaggy crown!
  const hornMat: SculptMaterial = {
    base: [78, 70, 64],
    fallback: PAL_GLOOM,
    spec: 0.52,
    specPower: 26,
    rim: 0.42,
    grain: 2,
    rgbShader(p) {
      const midCurve = smoothstep(bodyZ + 0.04, bodyZ + 0.14, p[2]);
      const darkTip = smoothstep(bodyZ + 0.14, bodyZ + 0.19, p[2]);
      const col = mixRgb([56, 48, 46], [134, 122, 106], midCurve * 0.72);
      return mixRgb(col, [42, 36, 36], darkTip * 0.75);
    },
  };

  const mesh: SculptMesh = [];

  // Iconic dramatic bison wedge torso: lean lighter hindquarters rising sharply into colossal shaggy shoulder hump!
  const humpBoost = isCalf ? 0.055 : 0.125;
  mesh.push(
    ...sculptTorsoLoft(
      [
        {
          center: [-bodyLen * 0.96, 0, bodyZ - 0.03],
          ry: bodyW * 0.62,
          rzTop: bodyD * 0.62,
          rzBot: bodyD * 0.52,
        },
        {
          center: [-bodyLen * 0.52, 0, bodyZ - 0.01],
          ry: bodyW * 0.84,
          rzTop: bodyD * 0.78,
          rzBot: bodyD * 0.72,
        }, // leaner warm-brown hindquarters!
        {
          center: [-bodyLen * 0.06, 0, bodyZ + 0.02],
          ry: bodyW * 0.98,
          rzTop: bodyD * 0.96,
          rzBot: bodyD * 0.92,
        },
        {
          center: [bodyLen * 0.42, 0, bodyZ + humpBoost * 0.55],
          ry: bodyW * 1.12,
          rzTop: bodyD * 1.24 + humpBoost * 0.45,
          rzBot: bodyD * 1.12,
          topPinch: 0.82,
        }, // towering humped forequarters!
        {
          center: [bodyLen * 0.8, 0, bodyZ + humpBoost * 0.2],
          ry: bodyW * 1.0,
          rzTop: bodyD * 0.98,
          rzBot: bodyD * 1.02,
        },
      ],
      hindMat,
      16,
      0.045,
      0.04,
    ),
  );

  // Layered shaggy dark-chocolate wool cape draping over hump, shoulders & deep brisket!
  if (!isCalf) {
    mesh.push(
      // Towering dorsal wool hump crest
      ...sculptEllipsoid(
        [bodyLen * 0.36, 0, bodyZ + bodyD * 0.76],
        [bodyLen * 0.5, bodyW * 1.06, bodyD * 0.88],
        shaggyMat,
        9,
        14,
        [0, -0.22, 0],
      ),
      // Shaggy shoulder mantle & chest bib
      ...sculptEllipsoid(
        [bodyLen * 0.52, 0, bodyZ - bodyD * 0.14],
        [bodyLen * 0.46, bodyW * 1.18, bodyD * 0.98],
        shaggyMat,
        9,
        14,
      ),
      // Lower shaggy brisket/dewlap wool hanging between forelegs
      ...sculptEllipsoid(
        [bodyLen * 0.68, 0, bodyZ - bodyD * 0.85],
        [0.11, bodyW * 0.74, 0.095],
        shaggyMat,
        6,
        10,
      ),
    );
  }

  // Low-slung massive bearded bison head!
  const headX = bodyLen * (grazes ? 1.18 : asleep ? 0.96 : 1.05);
  const headY = asleep ? bodyW * 0.36 : (play ? 0.04 : 0.012) * wave;
  const headZ = grazes
    ? 0.13 + nibble * 0.036
    : asleep
      ? 0.135 + breath
      : bodyZ - 0.015 + wave * 0.012; // Bison carries its massive head LOW below the shoulder hump!
  const head: Vec3 = [headX, headY, headZ];

  const jawDrop = asleep ? 0 : nibble * 0.022;
  const muzzle: Vec3 = [head[0] + 0.105, head[1], head[2] - 0.045];
  mesh.push(
    // Thick muscular shaggy neck connecting low head to massive hump
    ...sculptTube(
      [
        [bodyLen * 0.52, 0, bodyZ + 0.05],
        [
          lerp(bodyLen * 0.52, head[0], 0.55),
          head[1] * 0.5,
          lerp(bodyZ + 0.05, head[2] + 0.02, 0.55),
        ],
        [head[0] - 0.03, head[1], head[2] + 0.01],
      ],
      [
        [bodyW * 0.88, bodyD * 0.92],
        [bodyW * 0.78, bodyD * 0.84],
        [0.115, 0.125],
      ],
      shaggyMat,
      10,
      'both',
    ),
    // Massive shaggy forehead crown cap
    ...sculptEllipsoid(
      [head[0] + 0.01, head[1], head[2] + 0.048],
      [0.118, 0.114, 0.105],
      shaggyMat,
      8,
      12,
    ),
    // Broad sculpted dark muzzle & lower jaw
    ...sculptEllipsoid(muzzle, [0.068, 0.062, 0.056], NOSE_DARK, 7, 10),
    ...sculptEllipsoid(
      [muzzle[0] - 0.008, muzzle[1], muzzle[2] - 0.04 - jawDrop],
      [0.052, 0.046, 0.028],
      NOSE_DARK,
      5,
      8,
    ),
    // Iconic long shaggy drooping chin beard!
    ...sculptTube(
      [
        [head[0] + 0.042, head[1], head[2] - 0.065],
        [head[0] + 0.028, head[1], head[2] - (isCalf ? 0.115 : 0.155)],
        [head[0] + 0.008, head[1], head[2] - (isCalf ? 0.145 : 0.215)],
      ],
      [
        [0.058, 0.062],
        [0.044, 0.048],
        [0.018, 0.022],
      ],
      shaggyMat,
      8,
      'both',
    ),
  );

  // Curved dark crescent horns, tucked ears, and deep-set glinting eyes
  for (const side of SIDES) {
    if (!asleep && !(pose === 'idle' && frame === 4)) {
      addEye(
        mesh,
        [head[0] + 0.056, head[1] + side * 0.098, head[2] + 0.015],
        [0.016, 0.011, 0.014],
        side,
        EYE_DARK,
      );
    }
    // Small ears tucked cleanly below the horns
    const eBase: Vec3 = [head[0] - 0.032, head[1] + side * 0.094, head[2] + 0.024];
    const eTip: Vec3 = [eBase[0] - 0.025, eBase[1] + side * 0.048, eBase[2] + 0.018];
    mesh.push(...sculptCuppedEar(eBase, eTip, side, 0.024, 0.009, shaggyMat, NOSE_DARK));

    // Curved dark slate crescent horns sweeping outward and hooking sharply upward/inward!
    const hBase: Vec3 = [head[0] - 0.005, head[1] + side * 0.088, head[2] + 0.062];
    if (!isCalf) {
      mesh.push(
        ...sculptTube(
          [
            hBase,
            [hBase[0] - 0.012, hBase[1] + side * 0.062, hBase[2] + 0.012],
            [hBase[0] + 0.002, hBase[1] + side * 0.095, hBase[2] + 0.064],
            [hBase[0] + 0.014, hBase[1] + side * 0.072, hBase[2] + 0.125],
          ],
          [0.028, 0.022, 0.014, 0.003],
          hornMat,
          9,
          'both',
        ),
      );
    } else {
      // Tiny dark horn nubs on bison calf
      mesh.push(
        ...sculptTube(
          [hBase, [hBase[0], hBase[1] + side * 0.028, hBase[2] + 0.028]],
          [0.014, 0.004],
          hornMat,
          7,
          'both',
        ),
      );
    }
  }

  // 4 Stocky legs: shaggy dark-chocolate "pantaloons" on upper forelegs + warm-brown hindlegs + dark cloven hooves!
  for (const side of SIDES) {
    for (const end of SIDES) {
      const phase = (side > 0 ? 0.5 : 0) + (end > 0 ? 0.25 : 0);
      const step = m.stride
        ? stepFoot(m.cycle, phase, legH * 0.68, legH * 0.22)
        : { x: 0, lift: 0 };
      const hip: Vec3 = [
        end * bodyLen * (end > 0 ? 0.56 : 0.64),
        side * bodyW * (end > 0 ? 0.68 : 0.58),
        bodyZ - bodyD * 0.28,
      ];
      const foot: Vec3 = [
        hip[0] + (asleep ? -end * bodyLen * 0.22 : step.x),
        hip[1] + (asleep ? side * bodyW * 0.42 : 0),
        0.018 + step.lift,
      ];
      // Iconic shaggy wool pantaloons on bison upper forelegs!
      if (end > 0 && !isCalf) {
        mesh.push(
          ...sculptEllipsoid(
            [hip[0] + 0.01, hip[1], hip[2] - 0.045],
            [0.078, 0.068, 0.095],
            shaggyMat,
            6,
            10,
          ),
        );
      }
      addArticulatedLeg(mesh, {
        hip,
        foot,
        end,
        side,
        asleep,
        lift: step.lift,
        upperR: end > 0 ? 0.068 : 0.056,
        midR: 0.036,
        ankleR: 0.023,
        matUpper: end > 0 ? shaggyMat : hindMat,
        matLower: end > 0 ? shaggyMat : hindMat,
        footKind: 'cloven',
        hoofMat: HOOF_DARK,
      });
    }
  }

  // Short warm-brown tail tipped with dark shaggy tassel
  const rumpPt: Vec3 = [-bodyLen * 0.94, 0, bodyZ - 0.01];
  const sway = wave * 0.06;
  const tailEnd: Vec3 = [
    rumpPt[0] - 0.085,
    asleep ? 0.08 : sway,
    asleep ? 0.04 : Math.max(0.08, bodyZ - 0.19),
  ];
  mesh.push(
    ...sculptTube(
      [rumpPt, [rumpPt[0] - 0.055, sway * 0.5, lerp(rumpPt[2], tailEnd[2], 0.5)], tailEnd],
      [0.019, 0.014, 0.01],
      hindMat,
      7,
      'both',
    ),
    ...sculptEllipsoid(
      [tailEnd[0] - 0.008, tailEnd[1], tailEnd[2] - 0.018],
      [0.026, 0.022, 0.038],
      shaggyMat,
      5,
      8,
    ),
  );

  return mesh;
}

// ============================================================================
// 6. MOOSE — Tall long-legged silhouette, shoulder hump, dark mahogany coat + pale stockings, overhanging muzzle, throat dewlap, GRAND palmate bull antlers (+ sculpted Cow & Calf!)
// ============================================================================
function buildMoose(pose: AnimalPose, frame: number, variant: AnimalSpriteVariant): SculptMesh {
  const m = animalMotion(pose, frame);
  const { asleep, play, breath, wave, nibble } = m;
  const isBull = variant === 'adult';
  const isCow = variant === 'female';
  const isCalf = variant === 'juvenile';
  const grazes = pose === 'eat';

  // Iconic tall stilt-legged boreal silhouette!
  const legH = isCalf ? 0.37 : isCow ? 0.405 : 0.425;
  const bodyLen = isCalf ? 0.28 : isCow ? 0.325 : 0.345;
  const bodyW = isCalf ? 0.118 : isCow ? 0.135 : 0.148;
  const bodyD = isCalf ? 0.14 : isCow ? 0.165 : 0.178;
  const strideBob = m.stride ? Math.cos(m.cycle * TAU * 2) * 0.013 : 0;
  const bodyZ = (asleep ? bodyD * 0.4 : legH) + bodyD * 0.88 + breath + strideBob;

  // Rich dark mahogany-espresso coat contrasting cleanly against pale buff-grey lower legs ("stockings")!
  const mahoganyDark: Rgb = isCalf ? [124, 68, 44] : isCow ? [86, 52, 38] : [74, 44, 30];
  const mahoganyHighlight: Rgb = isCalf ? [160, 94, 58] : isCow ? [124, 78, 54] : [118, 68, 44];
  const paleStocking: Rgb = [204, 192, 170];
  const paleStockingShadow: Rgb = [164, 152, 134];

  const coatMat: SculptMaterial = {
    base: mahoganyDark,
    fallback: PAL_CHESTNUT,
    rim: 0.4,
    grain: 6,
    rgbShader(p, n) {
      const sunTop = smoothstep(0.15, 0.88, n[2]);
      const fur = valueNoise3(p[0] * 30, p[1] * 30, p[2] * 34, 83);
      let col = mixRgb(mahoganyDark, mahoganyHighlight, clamp(sunTop * 0.76 + fur * 0.18, 0, 1));
      // Subtle darker espresso chest/belly depth
      if (p[2] < bodyZ - 0.04) col = shadeRgb(col, 0.86);
      return shadeRgb(col, 1 + fur * 0.09);
    },
  };

  // Pale buff-grey lower legs ("stockings") with smooth anatomical transition at knee/hock!
  const stockingMat: SculptMaterial = {
    base: paleStocking,
    fallback: PAL_IVORY,
    rim: 0.32,
    grain: 4,
    rgbShader(p, n) {
      const darkUpper = smoothstep(legH * 0.44, legH * 0.82, p[2]);
      const legCol = mixRgb(paleStockingShadow, paleStocking, smoothstep(-0.2, 0.75, n[2]));
      return mixRgb(legCol, mahoganyDark, darkUpper * 0.92);
    },
  };

  // Grand carved warm-bone / amber-tan palmate antlers with darker textured burrs & sculpted shading!
  const antlerMat: SculptMaterial = {
    base: [204, 178, 138],
    fallback: PAL_TIMBER,
    spec: 0.34,
    specPower: 22,
    rim: 0.22,
    grain: 4.5,
    rgbShader(p) {
      const distOut = Math.abs(p[1]);
      const baseBurr = smoothstep(0.15, 0.05, distOut);
      const tipPolish = smoothstep(0.22, 0.38, distOut);
      let col = mixRgb([196, 168, 128], [116, 84, 56], baseBurr * 0.72);
      col = mixRgb(col, [226, 210, 176], tipPolish * 0.55);
      return col;
    },
  };

  const innerEarMat: SculptMaterial = {
    base: [188, 166, 142],
    fallback: PAL_IVORY,
    rim: 0.2,
    grain: 3,
  };

  const muzzleMat: SculptMaterial = {
    base: isCalf ? [96, 62, 46] : [68, 48, 40],
    fallback: PAL_DIRT,
    spec: 0.2,
    specPower: 18,
    rim: 0.25,
    grain: 3.5,
  };

  const mesh: SculptMesh = [];

  // Towering moose torso with distinct high muscular shoulder hump & sloping back!
  const humpZ = bodyZ + (isCalf ? 0.04 : 0.088);
  const rumpZ = bodyZ - 0.025;
  mesh.push(
    ...sculptTorsoLoft(
      [
        {
          center: [-bodyLen * 0.94, 0, rumpZ - 0.01],
          ry: bodyW * 0.7,
          rzTop: bodyD * 0.74,
          rzBot: bodyD * 0.58,
        },
        {
          center: [-bodyLen * 0.48, 0, rumpZ + 0.015],
          ry: bodyW * 0.92,
          rzTop: bodyD * 0.88,
          rzBot: bodyD * 0.8,
        },
        {
          center: [0, 0, bodyZ + 0.015],
          ry: bodyW * 0.98,
          rzTop: bodyD * 0.96,
          rzBot: bodyD * 0.92,
        },
        {
          center: [bodyLen * 0.46, 0, humpZ],
          ry: bodyW * 1.04,
          rzTop: bodyD * 1.18,
          rzBot: bodyD * 0.96,
          topPinch: 0.85,
        }, // unmistakable moose shoulder hump!
        {
          center: [bodyLen * 0.82, 0, humpZ - 0.035],
          ry: bodyW * 0.86,
          rzTop: bodyD * 0.88,
          rzBot: bodyD * 0.84,
        },
      ],
      coatMat,
      14,
      0.045,
      0.04,
    ),
  );

  // Powerful forward-reaching moose neck
  const shoulder: Vec3 = [bodyLen * 0.62, 0, humpZ - 0.01];
  const neckLen = isCalf ? 0.19 : 0.23;
  const head: Vec3 = [
    grazes ? bodyLen * 1.18 + neckLen * 0.55 : asleep ? bodyLen * 0.95 : bodyLen * 1.06,
    asleep ? bodyW * 0.45 : (play ? 0.048 : 0.014) * wave,
    grazes
      ? 0.13 + nibble * 0.04
      : asleep
        ? 0.135 + breath
        : humpZ + (isCalf ? 0.14 : 0.175) + wave * 0.014,
  ];
  const neckMid: Vec3 = [
    lerp(shoulder[0], head[0], 0.52),
    head[1] * 0.55,
    lerp(shoulder[2], head[2], 0.48),
  ];

  mesh.push(
    ...sculptTube(
      [shoulder, neckMid, [head[0] - 0.035, head[1], head[2] - 0.01]],
      [
        [bodyW * 0.72, bodyD * 0.84],
        [bodyW * 0.58, bodyD * 0.7],
        [0.064, 0.08],
      ],
      coatMat,
      10,
      'both',
    ),
  );

  // Iconic shaggy hanging moose throat dewlap ("bell")!
  const bellLen = isBull ? 0.165 : isCow ? 0.115 : 0.068;
  const bellRoot: Vec3 = [head[0] - 0.055, head[1] * 0.78, head[2] - 0.055];
  mesh.push(
    ...sculptTube(
      [
        bellRoot,
        [bellRoot[0] - 0.015, bellRoot[1] + wave * 0.008, bellRoot[2] - bellLen * 0.52],
        [bellRoot[0] - 0.028, bellRoot[1] + wave * 0.016, bellRoot[2] - bellLen],
      ],
      [
        [0.034, 0.042],
        [0.026, 0.034],
        [0.011, 0.014],
      ],
      coatMat,
      8,
      'both',
    ),
  );

  // Iconic elongated moose head with bulbous overhanging Roman-nose muzzle!
  const jawDrop = asleep ? 0 : nibble * 0.022;
  const snoutLen = isCalf ? 0.115 : 0.165;
  const snoutMid: Vec3 = [head[0] + snoutLen * 0.52, head[1], head[2] - 0.02];
  const snoutTip: Vec3 = [head[0] + snoutLen, head[1], head[2] - 0.054];
  mesh.push(
    ...sculptEllipsoid(head, [0.095, 0.068, 0.076], coatMat, 8, 12, [0, 0.22, 0]),
    // Long arched Roman nasal bridge -> bulbous drooping fleshy upper lip!
    ...sculptTube(
      [[head[0] + 0.03, head[1], head[2] - 0.004], snoutMid, snoutTip],
      [
        [0.048, 0.058],
        [0.042, 0.052],
        [0.044, 0.05], // bulbous overhanging nose!
      ],
      muzzleMat,
      10,
      'both',
    ),
    // Drooping upper muzzle overhang & recessed lower chin
    ...sculptEllipsoid(
      [snoutTip[0] + 0.022, snoutTip[1], snoutTip[2] - 0.014],
      [0.036, 0.042, 0.04],
      muzzleMat,
      6,
      10,
    ),
    ...sculptEllipsoid(
      [snoutTip[0] - 0.025, snoutTip[1], snoutTip[2] - 0.044 - jawDrop],
      [0.042, 0.028, 0.02],
      muzzleMat,
      5,
      8,
    ),
    ...sculptEllipsoid(
      [snoutTip[0] + 0.046, snoutTip[1], snoutTip[2] - 0.008],
      [0.014, 0.026, 0.016],
      NOSE_DARK,
      4,
      6,
    ),
  );

  // Large mule-like moose ears + dark eyes + GRAND PALMATE MULTI-TINED ANTLERS (Bull only!)
  for (const side of SIDES) {
    if (!asleep && !(pose === 'idle' && frame === 4)) {
      addEye(
        mesh,
        [head[0] + 0.045, head[1] + side * 0.064, head[2] + 0.02],
        [0.015, 0.01, 0.015],
        side,
        EYE_DARK,
      );
    }
    // Large broad mule-like ears swept cleanly outward/upward
    const eBase: Vec3 = [head[0] - 0.038, head[1] + side * 0.054, head[2] + 0.052];
    const eLen = isCalf ? 0.092 : 0.105;
    const eTip: Vec3 = [
      eBase[0] - 0.035,
      eBase[1] + side * eLen * 0.72,
      eBase[2] + eLen * (asleep ? 0.35 : 0.78) + wave * 0.008,
    ];
    mesh.push(...sculptCuppedEar(eBase, eTip, side, 0.038, 0.011, coatMat, innerEarMat));

    // ======================================================================
    // GRAND BULL MOOSE PALMATE MULTI-TINED ANTLERS (sweeping cupped blade + 7 tines per side!)
    // ======================================================================
    if (isBull) {
      const burr: Vec3 = [head[0] + 0.004, head[1] + side * 0.044, head[2] + 0.066];
      const beamMid: Vec3 = [burr[0] - 0.018, burr[1] + side * 0.125, burr[2] + 0.052];
      const palmCenter: Vec3 = [burr[0] - 0.035, burr[1] + side * 0.245, burr[2] + 0.108];

      // Sturdy sweeping main antler beam from skull burr to cupped palm
      mesh.push(
        ...sculptTube([burr, beamMid, palmCenter], [0.028, 0.024, 0.028], antlerMat, 8, 'both'),
      );

      // Forward-curving brow fork (2 classic moose brow tines!)
      mesh.push(
        ...sculptTube(
          [
            beamMid,
            [beamMid[0] + 0.058, beamMid[1] + side * 0.048, beamMid[2] + 0.038],
            [beamMid[0] + 0.105, beamMid[1] + side * 0.042, beamMid[2] + 0.105],
          ],
          [0.018, 0.013, 0.003],
          antlerMat,
          7,
          'both',
        ),
        ...sculptTube(
          [
            [beamMid[0] + 0.035, beamMid[1] + side * 0.032, beamMid[2] + 0.025],
            [beamMid[0] + 0.072, beamMid[1] + side * 0.018, beamMid[2] + 0.095],
          ],
          [0.013, 0.003],
          antlerMat,
          6,
          'both',
        ),
      );

      // Broad sculpted cupped palmate blade (thin concave 3D dish curving gently upward & outward!)
      const uSteps = 5;
      const vSteps = 6;
      const topBlade: Vec3[][] = [];
      const botBlade: Vec3[][] = [];
      for (let i = 0; i <= uSteps; i++) {
        const u = i / uSteps; // 0 = inner beam attachment -> 1 = wide outer rim
        const tRow: Vec3[] = [];
        const bRow: Vec3[] = [];
        for (let j = 0; j <= vSteps; j++) {
          const v = (j / vSteps) * 2 - 1; // -1 = back edge -> +1 = front edge
          const fan = 0.28 + 0.72 * Math.sin(u * Math.PI * 0.72 + 0.25);
          const xOff = v * 0.145 * fan - u * 0.025;
          const yOff = side * (u * 0.165 - 0.045);
          // Graceful upward spoon cup!
          const zOff = u * u * 0.095 + v * v * 0.032 - 0.015;
          const thick = 0.015 * (1 - u * 0.48);
          const px = palmCenter[0] + xOff;
          const py = palmCenter[1] + yOff;
          const pz = palmCenter[2] + zOff;
          tRow.push([px, py, pz + thick]);
          bRow.push([px, py, pz - thick]);
        }
        topBlade.push(tRow);
        botBlade.push(bRow);
      }
      mesh.push(
        ...meshFromGrid(topBlade, antlerMat, false),
        ...meshFromGrid(botBlade, antlerMat, false),
      );

      // 6 Prominent upward-curving conical tines ringing the outer edge of the cupped palm!
      const tineSpecs: readonly (readonly [dx: number, dy: number, dz: number, len: number])[] = [
        [-0.125, 0.085, 0.055, 0.092],
        [-0.082, 0.122, 0.072, 0.115],
        [-0.028, 0.142, 0.082, 0.128],
        [0.032, 0.138, 0.08, 0.122],
        [0.086, 0.118, 0.068, 0.105],
        [0.124, 0.088, 0.052, 0.086],
      ];
      for (const [dx, dy, dz, len] of tineSpecs) {
        const tRoot: Vec3 = [
          palmCenter[0] + dx * 0.78,
          palmCenter[1] + side * dy * 0.78,
          palmCenter[2] + dz * 0.78,
        ];
        const tMid: Vec3 = [
          palmCenter[0] + dx * 1.05,
          palmCenter[1] + side * dy * 1.05,
          palmCenter[2] + dz + len * 0.48,
        ];
        const tTip: Vec3 = [
          palmCenter[0] + dx * 1.12,
          palmCenter[1] + side * dy * 0.96,
          palmCenter[2] + dz + len,
        ];
        mesh.push(...sculptTube([tRoot, tMid, tTip], [0.019, 0.012, 0.0025], antlerMat, 7, 'both'));
      }
    }
  }

  // 4 Tall graceful stilt-like moose legs (dark mahogany upper thighs -> crisp pale buff-cream stockings -> dark splayed hooves!)
  for (const side of SIDES) {
    for (const end of SIDES) {
      const phase = (side > 0 ? 0.5 : 0) + (end > 0 ? 0.25 : 0);
      const step = m.stride
        ? stepFoot(m.cycle, phase, legH * 0.68, legH * 0.24)
        : { x: 0, lift: 0 };
      const hip: Vec3 = [
        end * bodyLen * (end > 0 ? 0.58 : 0.64),
        side * bodyW * 0.65,
        (end > 0 ? humpZ : rumpZ) - bodyD * 0.28,
      ];
      const foot: Vec3 = [
        hip[0] + (asleep ? -end * bodyLen * 0.26 : step.x),
        hip[1] + (asleep ? side * bodyW * 0.48 : 0),
        0.018 + step.lift,
      ];
      addArticulatedLeg(mesh, {
        hip,
        foot,
        end,
        side,
        asleep,
        lift: step.lift,
        upperR: isCalf ? 0.048 : 0.056,
        midR: isCalf ? 0.028 : 0.031,
        ankleR: isCalf ? 0.019 : 0.021,
        matUpper: coatMat,
        matLower: stockingMat,
        footKind: 'cloven',
        hoofMat: HOOF_DARK,
      });
    }
  }

  // Short stubby dark mahogany moose tail
  mesh.push(
    ...sculptEllipsoid(
      [-bodyLen * 0.97, 0, rumpZ + 0.015],
      [0.046, 0.024, 0.032],
      coatMat,
      5,
      8,
      [0, 0.45, 0],
    ),
  );

  return mesh;
}

export function buildUpgradedAnimal(
  species: UpgradedSpeciesKey,
  pose: AnimalPose,
  frame: number,
  variant: AnimalSpriteVariant = 'adult',
): SculptMesh {
  switch (species) {
    case 'lion':
      return buildLion(pose, frame, variant);
    case 'zebra':
      return buildZebra(pose, frame, variant);
    case 'elephant':
      return buildElephant(pose, frame, variant);
    case 'giraffe':
      return buildGiraffe(pose, frame, variant);
    case 'bison':
      return buildBison(pose, frame, variant);
    case 'moose':
      return buildMoose(pose, frame, variant);
  }
}
