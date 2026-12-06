import type { AnimalPose, AnimalSpriteVariant } from '../../../src/render/animal-art';
import { material } from '../mesh';
import type { Vec3 } from '../mesh';
import { ramp } from '../palette';
import { animalMotion, stepFoot } from './animal-motion';
import {
  mixRgb,
  sculptEllipsoid,
  sculptTorsoLoft,
  sculptTube,
  shadeRgb,
  smoothstep,
  valueNoise3,
} from './animal-sculpt';
import type { Rgb, SculptMaterial, SculptMesh } from './animal-sculpt';

export type BirdSpeciesKey =
  'scarlet-macaw' | 'toco-toucan' | 'snowy-owl' | 'bald-eagle' | 'indian-peafowl' | 'crowned-crane';

export const BIRD_SPECIES: ReadonlySet<string> = new Set<BirdSpeciesKey>([
  'scarlet-macaw',
  'toco-toucan',
  'snowy-owl',
  'bald-eagle',
  'indian-peafowl',
  'crowned-crane',
]);

const SIDES = [-1, 1] as const;
const TAU = Math.PI * 2;

const PAL_RED = material(ramp('red'), { levelBias: 1 });
const PAL_ORANGE = material(ramp('orange'), { levelBias: 1 });
const PAL_GOLD = material(ramp('animal-gold'), { levelBias: 1 });
const PAL_BLUE = material(ramp('blue'), { levelBias: 1 });
const PAL_GREEN = material(ramp('green'), { levelBias: 1 });
const PAL_WHITE = material(ramp('white'));
const PAL_IVORY = material(ramp('animal-ivory'), { levelBias: 1 });
const PAL_SLATE = material(ramp('animal-slate'));
const PAL_GLOOM = material(ramp('gloom'));
const PAL_CHESTNUT = material(ramp('animal-chestnut'));
const PAL_WOOD = material(ramp('wood'));
const PAL_STONE = material(ramp('stone'));

const EYE_DARK: SculptMaterial = {
  base: [18, 16, 22],
  fallback: PAL_GLOOM,
  spec: 0.94,
  specPower: 48,
  rim: 0.14,
  grain: 0,
};

const EYE_GOLD: SculptMaterial = {
  base: [248, 198, 36],
  fallback: PAL_GOLD,
  spec: 0.92,
  specPower: 44,
  rim: 0.18,
  grain: 0,
};

const EYE_GLINT: SculptMaterial = {
  base: [255, 253, 244],
  fallback: PAL_WHITE,
  unlit: true,
};

const TALON_DARK: SculptMaterial = {
  base: [42, 40, 46],
  fallback: PAL_GLOOM,
  spec: 0.42,
  specPower: 28,
  rim: 0.18,
  grain: 1.5,
};

const TALON_YELLOW: SculptMaterial = {
  base: [238, 184, 46],
  fallback: PAL_GOLD,
  spec: 0.36,
  specPower: 24,
  rim: 0.24,
  grain: 1.8,
};

/** Helper: sculpted 3-toed bird foot / gripping talons at ground or perch level. */
function addBirdFoot(
  mesh: SculptMesh,
  x: number,
  y: number,
  z: number,
  mat: SculptMaterial,
  scale = 1,
): void {
  const s = scale;
  mesh.push(
    ...sculptTube(
      [
        [x - 0.015 * s, y, z + 0.008 * s],
        [x + 0.036 * s, y, z + 0.006 * s],
      ],
      [0.011 * s, 0.007 * s],
      mat,
      6,
    ),
    ...sculptTube(
      [
        [x, y, z + 0.008 * s],
        [x + 0.028 * s, y + 0.022 * s, z + 0.006 * s],
      ],
      [0.009 * s, 0.006 * s],
      mat,
      5,
    ),
    ...sculptTube(
      [
        [x, y, z + 0.008 * s],
        [x + 0.028 * s, y - 0.022 * s, z + 0.006 * s],
      ],
      [0.009 * s, 0.006 * s],
      mat,
      5,
    ),
    ...sculptTube(
      [
        [x, y, z + 0.008 * s],
        [x - 0.026 * s, y, z + 0.006 * s],
      ],
      [0.009 * s, 0.006 * s],
      mat,
      5,
    ),
  );
}

/** Helper: articulated two-segment flapping bird wing with optional fanned primary feathers. */
function addArticulatedWing(
  mesh: SculptMesh,
  side: -1 | 1,
  shoulder: Vec3,
  innerLen: number,
  outerLen: number,
  chord: number,
  flapAngle: number,
  sweepBack: number,
  innerMat: SculptMaterial,
  outerMat: SculptMaterial,
  tipFeathers = 4,
): void {
  const [sx, sy, sz] = shoulder;
  const elbowRoll = flapAngle * 0.85;
  const wristRoll = flapAngle * 1.38 - 0.14;
  const ex = sx - sweepBack * 0.35;
  const ey = sy + side * Math.cos(elbowRoll) * innerLen;
  const ez = sz + Math.sin(elbowRoll) * innerLen;
  // Inner arm / covert airfoil
  mesh.push(
    ...sculptEllipsoid(
      [(sx + ex) * 0.5, (sy + ey) * 0.5, (sz + ez) * 0.5],
      [chord * 0.58, innerLen * 0.58, chord * 0.15],
      innerMat,
      6,
      10,
      [side * elbowRoll, -0.1, side * -0.18],
    ),
  );
  // Outer hand / primary wing panel
  const wx = ex - sweepBack * 0.65;
  const wy = ey + side * Math.cos(wristRoll) * outerLen;
  const wz = ez + Math.sin(wristRoll) * outerLen;
  mesh.push(
    ...sculptEllipsoid(
      [(ex + wx) * 0.5, (ey + wy) * 0.5, (ez + wz) * 0.5],
      [chord * 0.48, outerLen * 0.6, chord * 0.11],
      outerMat,
      6,
      10,
      [side * wristRoll, -0.14, side * -0.26],
    ),
  );
  // Splayed fingered primary feathers at the wingtip
  for (let f = 0; f < tipFeathers; f++) {
    const t = tipFeathers > 1 ? f / (tipFeathers - 1) : 0.5;
    const fx = wx + (0.45 - t) * chord * 0.72;
    const fy = wy + side * (0.042 + (1 - Math.abs(t - 0.35)) * 0.032) * Math.cos(wristRoll);
    const fz = wz + (0.042 + (1 - Math.abs(t - 0.35)) * 0.032) * Math.sin(wristRoll);
    mesh.push(
      ...sculptTube(
        [
          [
            ex + (0.35 - t) * chord * 0.45,
            ey + side * outerLen * 0.5 * Math.cos(wristRoll),
            ez + outerLen * 0.5 * Math.sin(wristRoll),
          ],
          [fx, fy, fz],
        ],
        [chord * 0.11, chord * 0.055],
        outerMat,
        6,
      ),
    );
  }
}

// ============================================================================
// 28. SCARLET MACAW — Electric scarlet, canary-gold & cobalt-blue rainforest parrot
// ============================================================================
function buildScarletMacaw(
  pose: AnimalPose,
  frame: number,
  variant: AnimalSpriteVariant,
): SculptMesh {
  const m = animalMotion(pose, frame);
  const { asleep, play, breath, nibble } = m;
  const flying = pose === 'walk' || pose === 'stalk';
  const eating = pose === 'eat';
  const isChick = variant === 'juvenile';

  const SCARLET: Rgb = isChick ? [226, 74, 58] : [238, 36, 28];
  const SCARLET_DEEP: Rgb = [174, 18, 22];
  const GOLD: Rgb = [252, 206, 28];
  const COBALT: Rgb = [26, 98, 224];
  const AZURE: Rgb = [42, 148, 242];
  const CHEEK_WHITE: Rgb = [248, 242, 232];
  const BEAK_IVORY: Rgb = [244, 228, 190];

  const bodyMat: SculptMaterial = {
    base: SCARLET,
    fallback: PAL_RED,
    spec: 0.18,
    specPower: 20,
    rim: 0.38,
    grain: 3.2,
    rgbShader: (p, n) => {
      const sheen = smoothstep(-0.35, 0.7, n[2]);
      const noise = valueNoise3(p[0] * 32, p[1] * 32, p[2] * 32, 811) * 0.05;
      return shadeRgb(mixRgb(SCARLET_DEEP, SCARLET, sheen), 1 + noise);
    },
  };

  const wingInnerMat: SculptMaterial = {
    base: GOLD,
    fallback: PAL_GOLD,
    spec: 0.2,
    specPower: 22,
    rim: 0.36,
    grain: 3,
    rgbShader: (p) => {
      // Scarlet shoulder fading cleanly into bright canary-gold median coverts!
      const band = smoothstep(0.05, -0.05, p[0]);
      const greenTip = smoothstep(-0.08, -0.14, p[0]);
      let col = mixRgb(SCARLET, GOLD, band);
      col = mixRgb(col, [46, 174, 96], greenTip * 0.55);
      return col;
    },
  };

  const wingOuterMat: SculptMaterial = {
    base: COBALT,
    fallback: PAL_BLUE,
    spec: 0.24,
    specPower: 26,
    rim: 0.38,
    grain: 2.6,
    rgbShader: (p, n) => {
      const shimmer = smoothstep(0.0, 0.75, n[2]);
      const baseGold = smoothstep(-0.02, 0.08, p[0]) * 0.35;
      return mixRgb(mixRgb(COBALT, AZURE, shimmer), GOLD, baseGold);
    },
  };

  const tailMat: SculptMaterial = {
    base: SCARLET,
    fallback: PAL_RED,
    spec: 0.2,
    specPower: 20,
    rim: 0.35,
    grain: 2.5,
    rgbShader: (p) => {
      const tipBlue = smoothstep(-0.22, -0.44, p[0]);
      return mixRgb(SCARLET, AZURE, tipBlue * 0.85);
    },
  };

  const cheekMat: SculptMaterial = {
    base: CHEEK_WHITE,
    fallback: PAL_IVORY,
    spec: 0.14,
    specPower: 16,
    rim: 0.24,
    grain: 1.5,
  };

  const beakUpperMat: SculptMaterial = {
    base: BEAK_IVORY,
    fallback: PAL_IVORY,
    spec: 0.58,
    specPower: 34,
    rim: 0.26,
    grain: 1.2,
  };

  const mesh: SculptMesh = [];
  const flap = Math.sin(m.cycle * TAU);
  const idleSway = pose === 'idle' ? m.wave * 0.024 : 0;
  const bodyZ = flying ? 0.22 - flap * 0.032 : asleep ? 0.14 + breath * 1.4 : 0.21 + breath * 1.5;
  const pitch = flying ? 0.06 : eating ? 0.38 + nibble * 0.12 : -0.34;

  // Sleek feathered parrot torso (tilted proudly upright when perched, level & aerodynamic in flight!)
  const torsoOffset = (dx: number, dz: number): Vec3 => [
    dx * Math.cos(pitch) + dz * Math.sin(pitch),
    0,
    bodyZ - dx * Math.sin(pitch) + dz * Math.cos(pitch),
  ];
  mesh.push(
    ...sculptTorsoLoft(
      [
        { center: torsoOffset(-0.15, -0.01), ry: 0.032, rzTop: 0.034, rzBot: 0.028 },
        { center: torsoOffset(-0.06, 0.008), ry: 0.072, rzTop: 0.068, rzBot: 0.066 },
        { center: torsoOffset(0.04, 0.012), ry: 0.078, rzTop: 0.076, rzBot: 0.074 },
        { center: torsoOffset(0.12, 0.01), ry: 0.056, rzTop: 0.058, rzBot: 0.056 },
      ],
      bodyMat,
      12,
      0.026,
      0.022,
    ),
  );

  // Head with vivid scarlet crown, crisp white cheek patches & iconic hooked ivory parrot beak
  const headPos: Vec3 = flying
    ? [0.17, 0, bodyZ + 0.035]
    : asleep
      ? [0.05, 0.038, bodyZ + 0.095 + breath]
      : eating
        ? [0.16 + nibble * 0.03, 0, bodyZ - 0.01 - nibble * 0.045]
        : [0.09 + m.wave * 0.015, idleSway, bodyZ + 0.145 + breath * 1.4];
  mesh.push(
    ...sculptEllipsoid(headPos, [0.062, 0.054, 0.058], bodyMat, 8, 12),
    // Bare white macaw facial cheek patches & glossy eyes
    ...SIDES.flatMap((side) => [
      ...sculptEllipsoid(
        [headPos[0] + 0.024, headPos[1] + side * 0.044, headPos[2] - 0.004],
        [0.034, 0.015, 0.026],
        cheekMat,
        5,
        8,
      ),
      ...sculptEllipsoid(
        [headPos[0] + 0.026, headPos[1] + side * 0.053, headPos[2] + 0.006],
        [0.012, 0.011, 0.012],
        EYE_GOLD,
        5,
        8,
      ),
      ...sculptEllipsoid(
        [headPos[0] + 0.03, headPos[1] + side * 0.059, headPos[2] + 0.007],
        [0.007, 0.007, 0.007],
        EYE_DARK,
        4,
        6,
      ),
      ...sculptEllipsoid(
        [headPos[0] + 0.033, headPos[1] + side * 0.062, headPos[2] + 0.01],
        [0.003, 0.003, 0.003],
        EYE_GLINT,
        3,
        5,
      ),
    ]),
    // Sculpted hooked ivory upper bill + charcoal lower mandible
    ...sculptTube(
      [
        [headPos[0] + 0.044, headPos[1], headPos[2] + 0.012],
        [headPos[0] + 0.088, headPos[1], headPos[2] + 0.002],
        [headPos[0] + 0.098, headPos[1], headPos[2] - 0.032],
        [headPos[0] + 0.088, headPos[1], headPos[2] - 0.052],
      ],
      [0.028, 0.022, 0.013, 0.005],
      beakUpperMat,
      8,
    ),
    ...sculptEllipsoid(
      [headPos[0] + 0.056, headPos[1], headPos[2] - 0.024],
      [0.022, 0.018, 0.016],
      TALON_DARK,
      5,
      8,
    ),
  );

  // Long sweeping graduated scarlet-and-cobalt tail streamers
  const tailStart = torsoOffset(-0.14, -0.01);
  const tailEnd: Vec3 = flying
    ? [-0.46, 0, bodyZ - 0.015 + flap * 0.02]
    : [-0.28, 0, Math.max(0.02, bodyZ - 0.19)];
  mesh.push(
    ...sculptTube(
      [
        tailStart,
        [(tailStart[0] + tailEnd[0]) * 0.5, 0, (tailStart[2] + tailEnd[2]) * 0.5 - 0.01],
        tailEnd,
      ],
      [0.03, 0.022, 0.011],
      tailMat,
      8,
    ),
    ...SIDES.flatMap((side) =>
      sculptTube(
        [
          [tailStart[0], side * 0.018, tailStart[2]],
          [tailEnd[0] + 0.06, side * 0.026, tailEnd[2] + 0.02],
        ],
        [0.018, 0.009],
        wingOuterMat,
        6,
      ),
    ),
  );

  // Articulated wings: dramatic spread-wing flapping in flight, colorful layered folded wings when perched!
  for (const side of SIDES) {
    if (flying) {
      const wingAngle = pose === 'stalk' ? 0.14 + flap * 0.25 : 0.18 + flap * 0.72;
      addArticulatedWing(
        mesh,
        side,
        [0.03, side * 0.065, bodyZ + 0.025],
        0.18,
        0.19,
        0.135,
        wingAngle,
        0.1,
        wingInnerMat,
        wingOuterMat,
        4,
      );
    } else if (play) {
      const cheerFlap = 0.42 + Math.sin(m.cycle * TAU) * 0.34;
      addArticulatedWing(
        mesh,
        side,
        [0.02, side * 0.068, bodyZ + 0.03],
        0.15,
        0.15,
        0.12,
        cheerFlap,
        0.08,
        wingInnerMat,
        wingOuterMat,
        3,
      );
    } else {
      // Layered scarlet/gold/cobalt folded wing hugging the perched torso
      mesh.push(
        ...sculptEllipsoid(
          [torsoOffset(-0.02, 0.01)[0], side * 0.072, torsoOffset(-0.02, 0.01)[2]],
          [0.115, 0.028, 0.056],
          wingInnerMat,
          6,
          10,
          [side * 0.18, pitch + 0.1, 0],
        ),
        ...sculptEllipsoid(
          [torsoOffset(-0.1, -0.01)[0], side * 0.064, torsoOffset(-0.1, -0.01)[2]],
          [0.092, 0.022, 0.042],
          wingOuterMat,
          6,
          8,
          [side * 0.14, pitch + 0.14, 0],
        ),
      );
    }
  }

  // Legs & talons (tucked sleekly in flight, gripping cleanly when perched)
  for (const side of SIDES) {
    if (flying) {
      mesh.push(
        ...sculptEllipsoid(
          [-0.05, side * 0.032, bodyZ - 0.062],
          [0.026, 0.014, 0.014],
          TALON_DARK,
          4,
          6,
        ),
      );
    } else {
      const fx = 0.01;
      const fy = side * 0.042;
      mesh.push(
        ...sculptTube(
          [
            [fx - 0.01, fy, bodyZ - 0.06],
            [fx, fy, 0.015],
          ],
          [0.016, 0.012],
          TALON_DARK,
          6,
        ),
      );
      addBirdFoot(mesh, fx, fy, 0.002, TALON_DARK, 0.95);
    }
  }

  return mesh;
}

// ============================================================================
// 29. TOCO TOUCAN — Velvety black plumage, snow-white throat & iconic orange-gold bill!
// ============================================================================
function buildTocoToucan(
  pose: AnimalPose,
  frame: number,
  variant: AnimalSpriteVariant,
): SculptMesh {
  const m = animalMotion(pose, frame);
  const { asleep, play, breath, nibble } = m;
  const flying = pose === 'walk' || pose === 'stalk';
  const eating = pose === 'eat';
  const isChick = variant === 'juvenile';

  const JET_BLACK: Rgb = [22, 22, 28];
  const BLUE_SHEEN: Rgb = [42, 48, 72];
  const SNOW_WHITE: Rgb = [252, 250, 244];
  const BILL_ORANGE: Rgb = [254, 146, 18];
  const BILL_GOLD: Rgb = [255, 206, 46];
  const BILL_CRIMSON: Rgb = [232, 58, 22];
  const SKY_RING: Rgb = [52, 168, 238];

  const blackMat: SculptMaterial = {
    base: JET_BLACK,
    fallback: PAL_GLOOM,
    spec: 0.34,
    specPower: 30,
    rim: 0.34,
    grain: 2.2,
    rgbShader: (p, n) => {
      const sheen = smoothstep(0.25, 0.9, n[2]);
      const noise = valueNoise3(p[0] * 30, p[1] * 30, p[2] * 30, 823) * 0.04;
      return shadeRgb(mixRgb(JET_BLACK, BLUE_SHEEN, sheen * 0.55), 1 + noise);
    },
  };

  const bibMat: SculptMaterial = {
    base: SNOW_WHITE,
    fallback: PAL_WHITE,
    spec: 0.16,
    specPower: 18,
    rim: 0.3,
    grain: 2.5,
    rgbShader: (p) => {
      // Soft creamy-gold edge along the bottom of the crisp snow-white throat bib
      const edge = smoothstep(0.24, 0.16, p[2]);
      return mixRgb(SNOW_WHITE, [252, 224, 128], edge * 0.38);
    },
  };

  const billMat: SculptMaterial = {
    base: BILL_ORANGE,
    fallback: PAL_ORANGE,
    spec: 0.64,
    specPower: 38,
    rim: 0.32,
    grain: 1.2,
    rgbShader: (p, n) => {
      // Iconic Toco Toucan orange-gold gradient with warm crimson ridge & jet-black oval tip!
      const tip = smoothstep(0.32, 0.37, p[0]);
      const topGold = smoothstep(0.1, 0.85, n[2]);
      const midGlow = mixRgb(BILL_ORANGE, BILL_GOLD, topGold * 0.65);
      const warmRidge = mixRgb(midGlow, BILL_CRIMSON, smoothstep(0.24, 0.34, p[0]) * 0.45);
      return mixRgb(warmRidge, [16, 14, 18], tip * 0.98);
    },
  };

  const crimsonTailMat: SculptMaterial = {
    base: [224, 40, 42],
    fallback: PAL_RED,
    spec: 0.16,
    specPower: 18,
    rim: 0.3,
    grain: 2.2,
  };

  const eyeRingMat: SculptMaterial = {
    base: SKY_RING,
    fallback: PAL_BLUE,
    spec: 0.42,
    specPower: 28,
    rim: 0.2,
    grain: 0.8,
  };

  const footBlueMat: SculptMaterial = {
    base: [74, 108, 138],
    fallback: PAL_SLATE,
    spec: 0.3,
    specPower: 22,
    rim: 0.22,
    grain: 1.5,
  };

  const mesh: SculptMesh = [];
  const flap = Math.sin(m.cycle * TAU);
  const idleSway = pose === 'idle' ? m.wave * 0.026 : 0;
  const bodyZ = flying ? 0.22 - flap * 0.028 : asleep ? 0.14 + breath * 1.4 : 0.2 + breath * 1.5;
  const pitch = flying ? 0.04 : eating ? 0.34 + nibble * 0.14 : -0.28;

  const torsoPt = (dx: number, dz: number): Vec3 => [
    dx * Math.cos(pitch) + dz * Math.sin(pitch),
    0,
    bodyZ - dx * Math.sin(pitch) + dz * Math.cos(pitch),
  ];

  // Compact sleek jet-black body
  mesh.push(
    ...sculptTorsoLoft(
      [
        { center: torsoPt(-0.15, -0.005), ry: 0.036, rzTop: 0.038, rzBot: 0.032 },
        { center: torsoPt(-0.05, 0.008), ry: 0.076, rzTop: 0.072, rzBot: 0.07 },
        { center: torsoPt(0.05, 0.012), ry: 0.08, rzTop: 0.076, rzBot: 0.074 },
        { center: torsoPt(0.12, 0.01), ry: 0.058, rzTop: 0.058, rzBot: 0.058 },
      ],
      blackMat,
      12,
      0.025,
      0.022,
    ),
    // Crisp snow-white throat & upper chest bib
    ...sculptEllipsoid(torsoPt(0.095, -0.01), [0.056, 0.064, 0.062], bibMat, 7, 10),
    // Vibrant crimson undertail covert & sleek square black tail
    ...sculptEllipsoid(torsoPt(-0.15, -0.025), [0.042, 0.036, 0.028], crimsonTailMat, 5, 8),
    ...sculptEllipsoid(
      flying ? [-0.28, 0, bodyZ - 0.01] : [-0.23, 0, Math.max(0.04, bodyZ - 0.11)],
      [0.105, 0.044, 0.018],
      blackMat,
      5,
      8,
      [0, flying ? 0.05 : -0.45, 0],
    ),
  );

  // Head + bright blue orbital eye ring + ICONIC HUGE ORANGE-GOLD CURVED BILL!
  const headPos: Vec3 = flying
    ? [0.16, 0, bodyZ + 0.03]
    : asleep
      ? [0.04, 0.02, bodyZ + 0.09 + breath]
      : eating
        ? [0.15 + nibble * 0.035, 0, bodyZ + 0.01 - nibble * 0.05]
        : [
            0.095 + m.wave * 0.016,
            idleSway,
            bodyZ + 0.125 + (play ? Math.sin(m.cycle * TAU) * 0.02 : breath * 1.4),
          ];
  const billScale = isChick ? 0.72 : 1;
  mesh.push(
    ...sculptEllipsoid(headPos, [0.06, 0.055, 0.058], blackMat, 8, 12),
    ...sculptEllipsoid(
      [headPos[0] + 0.018, headPos[1], headPos[2] - 0.026],
      [0.045, 0.048, 0.038],
      bibMat,
      6,
      10,
    ),
    ...SIDES.flatMap((side) => [
      ...sculptEllipsoid(
        [headPos[0] + 0.026, headPos[1] + side * 0.048, headPos[2] + 0.008],
        [0.021, 0.013, 0.02],
        eyeRingMat,
        5,
        8,
      ),
      ...sculptEllipsoid(
        [headPos[0] + 0.029, headPos[1] + side * 0.056, headPos[2] + 0.009],
        [0.01, 0.009, 0.01],
        EYE_DARK,
        4,
        6,
      ),
      ...sculptEllipsoid(
        [headPos[0] + 0.032, headPos[1] + side * 0.06, headPos[2] + 0.012],
        [0.004, 0.004, 0.004],
        EYE_GLINT,
        3,
        5,
      ),
    ]),
  );

  // Oversized curved canoe-shaped Toco Toucan bill (tucked back over shoulder when sleeping!)
  if (asleep) {
    mesh.push(
      ...sculptTorsoLoft(
        [
          {
            center: [headPos[0] - 0.01, 0.035, headPos[2] + 0.005],
            ry: 0.026,
            rzTop: 0.034,
            rzBot: 0.022,
          },
          {
            center: [headPos[0] - 0.1, 0.048, headPos[2] + 0.015],
            ry: 0.022,
            rzTop: 0.028,
            rzBot: 0.018,
          },
          {
            center: [headPos[0] - 0.17, 0.045, headPos[2] - 0.005],
            ry: 0.012,
            rzTop: 0.015,
            rzBot: 0.01,
          },
        ],
        billMat,
        10,
        0.016,
        0.012,
      ),
    );
  } else {
    const billTilt = play ? 0.18 * Math.sin(m.cycle * TAU) : eating ? -0.18 : 0;
    const bPt = (lx: number, lz: number): Vec3 => [
      headPos[0] + 0.045 + lx * billScale,
      headPos[1],
      headPos[2] + (lz + lx * billTilt) * billScale,
    ];
    mesh.push(
      ...sculptTorsoLoft(
        [
          {
            center: bPt(0.0, 0.002),
            ry: 0.034 * billScale,
            rzTop: 0.044 * billScale,
            rzBot: 0.032 * billScale,
          },
          {
            center: bPt(0.08, 0.008),
            ry: 0.03 * billScale,
            rzTop: 0.041 * billScale,
            rzBot: 0.028 * billScale,
          },
          {
            center: bPt(0.16, 0.002),
            ry: 0.022 * billScale,
            rzTop: 0.031 * billScale,
            rzBot: 0.019 * billScale,
          },
          {
            center: bPt(0.225, -0.024),
            ry: 0.01 * billScale,
            rzTop: 0.015 * billScale,
            rzBot: 0.009 * billScale,
          },
        ],
        billMat,
        10,
        0.018,
        0.014,
      ),
      // Jet-black base collar framing the giant bill
      ...sculptEllipsoid(
        bPt(-0.004, 0.002),
        [0.014, 0.038 * billScale, 0.044 * billScale],
        blackMat,
        5,
        8,
      ),
    );
  }

  // Wings
  for (const side of SIDES) {
    if (flying) {
      const wingAngle = pose === 'stalk' ? 0.1 + flap * 0.25 : 0.15 + flap * 0.68;
      addArticulatedWing(
        mesh,
        side,
        [0.02, side * 0.068, bodyZ + 0.022],
        0.165,
        0.175,
        0.135,
        wingAngle,
        0.09,
        blackMat,
        blackMat,
        4,
      );
    } else if (play) {
      const flutter = 0.36 + Math.sin(m.cycle * TAU) * 0.3;
      addArticulatedWing(
        mesh,
        side,
        [0.01, side * 0.07, bodyZ + 0.025],
        0.14,
        0.13,
        0.115,
        flutter,
        0.07,
        blackMat,
        blackMat,
        3,
      );
    } else {
      mesh.push(
        ...sculptEllipsoid(
          [torsoPt(-0.03, 0.006)[0], side * 0.076, torsoPt(-0.03, 0.006)[2]],
          [0.125, 0.028, 0.06],
          blackMat,
          6,
          10,
          [side * 0.14, pitch + 0.08, 0],
        ),
      );
    }
  }

  // Slate-blue zygodactyl legs & toes
  for (const side of SIDES) {
    if (flying) {
      mesh.push(
        ...sculptEllipsoid(
          [-0.05, side * 0.032, bodyZ - 0.06],
          [0.024, 0.013, 0.013],
          footBlueMat,
          4,
          6,
        ),
      );
    } else {
      const fx = 0.01;
      const fy = side * 0.042;
      mesh.push(
        ...sculptTube(
          [
            [fx - 0.008, fy, bodyZ - 0.055],
            [fx, fy, 0.014],
          ],
          [0.015, 0.012],
          footBlueMat,
          6,
        ),
      );
      addBirdFoot(mesh, fx, fy, 0.002, footBlueMat, 0.95);
    }
  }

  return mesh;
}

// ============================================================================
// 30. SNOWY OWL — Glacier-white barred Arctic owl with piercing golden eyes!
// ============================================================================
function buildSnowyOwl(pose: AnimalPose, frame: number, variant: AnimalSpriteVariant): SculptMesh {
  const m = animalMotion(pose, frame);
  const { asleep, play, breath, nibble } = m;
  const flying = pose === 'walk' || pose === 'stalk';
  const eating = pose === 'eat';
  const isChick = variant === 'juvenile';

  const SNOW_WHITE: Rgb = isChick ? [232, 232, 236] : [250, 250, 252];
  const ICE_SHADOW: Rgb = [214, 222, 234];
  const BAR_CHARCOAL: Rgb = isChick ? [96, 94, 102] : [62, 60, 68];

  const owlPlumageMat: SculptMaterial = {
    base: SNOW_WHITE,
    fallback: PAL_WHITE,
    spec: 0.12,
    specPower: 16,
    rim: 0.4,
    grain: 3.4,
    rgbShader: (p, n) => {
      const soft = mixRgb(ICE_SHADOW, SNOW_WHITE, smoothstep(-0.3, 0.7, n[2]));
      // Subtle horizontal sepia-charcoal feather flecks on mantle & back (classic Snowy Owl barring)
      const dorsal = smoothstep(0.05, 0.55, n[2]) * smoothstep(0.08, -0.04, p[0]);
      const barWave = Math.sin(p[0] * 78 + valueNoise3(p[0] * 14, p[1] * 14, p[2] * 14, 839) * 2.2);
      const speck = smoothstep(0.62, 0.88, barWave) * dorsal * (isChick ? 0.55 : 0.42);
      return mixRgb(soft, BAR_CHARCOAL, speck);
    },
  };

  const owlFaceMat: SculptMaterial = {
    base: [254, 254, 255],
    fallback: PAL_WHITE,
    spec: 0.1,
    specPower: 14,
    rim: 0.36,
    grain: 2.5,
  };

  const owlWingMat: SculptMaterial = {
    base: SNOW_WHITE,
    fallback: PAL_WHITE,
    spec: 0.14,
    specPower: 16,
    rim: 0.38,
    grain: 3,
    rgbShader: (p) => {
      const bar = Math.sin(Math.abs(p[1]) * 48 + p[0] * 32);
      const fleck = smoothstep(0.55, 0.85, bar) * smoothstep(-0.02, -0.1, p[0]);
      return mixRgb(SNOW_WHITE, BAR_CHARCOAL, fleck * 0.5);
    },
  };

  const mesh: SculptMesh = [];
  const flap = Math.sin(m.cycle * TAU);
  const bodyZ = flying ? 0.24 - flap * 0.032 : asleep ? 0.16 + breath * 1.4 : 0.23 + breath * 1.5;
  const pitch = flying ? 0.05 : eating ? 0.42 + nibble * 0.14 : -0.45;

  const torsoPt = (dx: number, dz: number): Vec3 => [
    dx * Math.cos(pitch) + dz * Math.sin(pitch),
    0,
    bodyZ - dx * Math.sin(pitch) + dz * Math.cos(pitch),
  ];

  // Plush rounded Arctic owl torso
  mesh.push(
    ...sculptTorsoLoft(
      [
        { center: torsoPt(-0.15, -0.01), ry: 0.048, rzTop: 0.048, rzBot: 0.044 },
        { center: torsoPt(-0.05, 0.005), ry: 0.092, rzTop: 0.088, rzBot: 0.086 },
        { center: torsoPt(0.05, 0.01), ry: 0.096, rzTop: 0.094, rzBot: 0.092 },
        { center: torsoPt(0.13, 0.008), ry: 0.072, rzTop: 0.072, rzBot: 0.07 },
      ],
      owlPlumageMat,
      12,
      0.03,
      0.026,
    ),
    // Broad rounded snow-white tail fan
    ...sculptEllipsoid(
      flying ? [-0.26, 0, bodyZ - 0.01] : [-0.18, 0, Math.max(0.05, bodyZ - 0.14)],
      [0.105, 0.068, 0.022],
      owlWingMat,
      5,
      8,
      [0, flying ? 0.04 : -0.55, 0],
    ),
  );

  // Iconic broad rounded Snowy Owl dome head, flat facial disc & piercing golden eyes!
  const headTurn = play ? Math.sin(m.cycle * TAU) * 0.03 : pose === 'idle' ? m.wave * 0.028 : 0;
  const headPos: Vec3 = flying
    ? [0.165, 0, bodyZ + 0.028]
    : asleep
      ? [0.04, 0, bodyZ + 0.13 + breath]
      : eating
        ? [0.15 + nibble * 0.03, 0, bodyZ + 0.01 - nibble * 0.048]
        : [0.065 + m.wave * 0.014, headTurn, bodyZ + 0.165 + breath * 1.4];
  mesh.push(
    ...sculptEllipsoid(headPos, [0.078, 0.082, 0.074], owlPlumageMat, 8, 12),
    // Flat facial feather disc
    ...sculptEllipsoid(
      [headPos[0] + 0.042, headPos[1], headPos[2] - 0.004],
      [0.042, 0.068, 0.054],
      owlFaceMat,
      6,
      10,
    ),
    // Piercing golden-amber owl eyes (narrowed into sleepy crescents when asleep)
    ...SIDES.flatMap((side) => [
      ...sculptEllipsoid(
        [headPos[0] + 0.066, headPos[1] + side * 0.032, headPos[2] + 0.01],
        [0.016, 0.017, asleep ? 0.006 : 0.018],
        EYE_GOLD,
        5,
        8,
      ),
      ...sculptEllipsoid(
        [headPos[0] + 0.076, headPos[1] + side * 0.032, headPos[2] + 0.01],
        [0.009, 0.009, asleep ? 0.004 : 0.01],
        EYE_DARK,
        4,
        6,
      ),
      ...(asleep
        ? []
        : sculptEllipsoid(
            [headPos[0] + 0.081, headPos[1] + side * 0.035, headPos[2] + 0.015],
            [0.004, 0.004, 0.004],
            EYE_GLINT,
            3,
            5,
          )),
    ]),
    // Curved slate-black raptor beak nestled between facial plumes
    ...sculptTube(
      [
        [headPos[0] + 0.068, headPos[1], headPos[2] - 0.006],
        [headPos[0] + 0.092, headPos[1], headPos[2] - 0.018],
        [headPos[0] + 0.094, headPos[1], headPos[2] - 0.036],
      ],
      [0.018, 0.012, 0.005],
      TALON_DARK,
      7,
    ),
  );

  // Broad majestic silent-flight wings
  for (const side of SIDES) {
    if (flying) {
      const wingAngle = pose === 'stalk' ? 0.08 + flap * 0.22 : 0.14 + flap * 0.62;
      addArticulatedWing(
        mesh,
        side,
        [0.02, side * 0.078, bodyZ + 0.024],
        0.2,
        0.22,
        0.165,
        wingAngle,
        0.08,
        owlPlumageMat,
        owlWingMat,
        5,
      );
    } else if (play) {
      const mantle = 0.28 + Math.sin(m.cycle * TAU) * 0.28;
      addArticulatedWing(
        mesh,
        side,
        [0.01, side * 0.08, bodyZ + 0.028],
        0.17,
        0.16,
        0.14,
        mantle,
        0.07,
        owlPlumageMat,
        owlWingMat,
        4,
      );
    } else {
      mesh.push(
        ...sculptEllipsoid(
          [torsoPt(-0.03, 0.006)[0], side * 0.092, torsoPt(-0.03, 0.006)[2]],
          [0.14, 0.032, 0.076],
          owlWingMat,
          6,
          10,
          [side * 0.14, pitch + 0.1, 0],
        ),
      );
    }
  }

  // Fluffy feathered white legs ("snow boots") & curved black talons
  for (const side of SIDES) {
    if (flying) {
      const reach = pose === 'stalk' ? 0.07 : -0.05;
      mesh.push(
        ...sculptEllipsoid(
          [reach, side * 0.042, bodyZ - 0.07],
          [0.032, 0.02, 0.02],
          owlPlumageMat,
          4,
          6,
        ),
        ...sculptEllipsoid(
          [reach + 0.015, side * 0.042, bodyZ - 0.082],
          [0.016, 0.014, 0.014],
          TALON_DARK,
          4,
          6,
        ),
      );
    } else {
      const fx = 0.01;
      const fy = side * 0.052;
      mesh.push(
        ...sculptTube(
          [
            [fx - 0.008, fy, bodyZ - 0.07],
            [fx, fy, 0.018],
          ],
          [0.032, 0.024],
          owlPlumageMat,
          7,
        ),
      );
      addBirdFoot(mesh, fx, fy, 0.002, TALON_DARK, 1.05);
    }
  }

  return mesh;
}

// ============================================================================
// 31. BALD EAGLE — Majestic chocolate-umber raptor with snow-white hood, tail & golden beak!
// ============================================================================
function buildBaldEagle(pose: AnimalPose, frame: number, variant: AnimalSpriteVariant): SculptMesh {
  const m = animalMotion(pose, frame);
  const { asleep, play, breath, nibble } = m;
  const flying = pose === 'walk' || pose === 'stalk';
  const eating = pose === 'eat';
  const isChick = variant === 'juvenile';

  const UMBER: Rgb = [68, 44, 28];
  const UMBER_DARK: Rgb = [36, 24, 16];
  const FEATHER_WARM: Rgb = [96, 66, 42];
  const WHITE_HOOD: Rgb = isChick ? [116, 86, 58] : [250, 248, 244];
  const BEAK_GOLD: Rgb = isChick ? [118, 96, 64] : [252, 198, 34];

  const bodyMat: SculptMaterial = {
    base: UMBER,
    fallback: PAL_WOOD,
    spec: 0.2,
    specPower: 22,
    rim: 0.34,
    grain: 3.4,
    rgbShader: (p, n) => {
      const rimEdge = smoothstep(0.15, 0.85, n[2]);
      const barb = valueNoise3(p[0] * 34, p[1] * 34, p[2] * 34, 853) * 0.06;
      const col = mixRgb(UMBER_DARK, mixRgb(UMBER, FEATHER_WARM, rimEdge * 0.55), 0.72);
      if (isChick) {
        const mottle = smoothstep(0.25, 0.65, valueNoise3(p[0] * 18, p[1] * 18, p[2] * 18, 857));
        return mixRgb(col, [212, 194, 168], mottle * 0.45);
      }
      return shadeRgb(col, 1 + barb);
    },
  };

  const hoodMat: SculptMaterial = {
    base: WHITE_HOOD,
    fallback: isChick ? PAL_WOOD : PAL_WHITE,
    spec: 0.16,
    specPower: 18,
    rim: 0.38,
    grain: 3,
    rgbShader: (p, n) => {
      const base = mixRgb([224, 224, 228], WHITE_HOOD, smoothstep(-0.35, 0.75, n[2]));
      const noise = valueNoise3(p[0] * 30, p[1] * 30, p[2] * 30, 863) * 0.04;
      return isChick ? shadeRgb(WHITE_HOOD, 1 + noise) : shadeRgb(base, 1 + noise);
    },
  };

  const beakMat: SculptMaterial = {
    base: BEAK_GOLD,
    fallback: PAL_GOLD,
    spec: 0.62,
    specPower: 36,
    rim: 0.3,
    grain: 1.2,
  };

  const mesh: SculptMesh = [];
  const flap = Math.sin(m.cycle * TAU);
  const bodyZ = flying ? 0.26 - flap * 0.036 : asleep ? 0.18 + breath * 1.4 : 0.27 + breath * 1.5;
  const pitch = flying ? (pose === 'stalk' ? 0.24 : 0.04) : eating ? 0.44 + nibble * 0.14 : -0.38;

  const torsoPt = (dx: number, dz: number): Vec3 => [
    dx * Math.cos(pitch) + dz * Math.sin(pitch),
    0,
    bodyZ - dx * Math.sin(pitch) + dz * Math.cos(pitch),
  ];

  // Powerful deep-chested eagle torso
  mesh.push(
    ...sculptTorsoLoft(
      [
        { center: torsoPt(-0.18, -0.01), ry: 0.046, rzTop: 0.048, rzBot: 0.044 },
        { center: torsoPt(-0.06, 0.008), ry: 0.094, rzTop: 0.09, rzBot: 0.088 },
        { center: torsoPt(0.06, 0.015), ry: 0.102, rzTop: 0.098, rzBot: 0.096 },
        { center: torsoPt(0.15, 0.012), ry: 0.076, rzTop: 0.074, rzBot: 0.072 },
      ],
      bodyMat,
      12,
      0.03,
      0.026,
    ),
    // Snow-white feathered neck cape overlapping the chocolate mantle
    ...sculptEllipsoid(torsoPt(0.13, 0.02), [0.068, 0.076, 0.074], hoodMat, 7, 10),
    // Iconic fanned snow-white wedge tail
    ...sculptEllipsoid(
      flying ? [-0.31, 0, bodyZ - 0.012] : [-0.23, 0, Math.max(0.05, bodyZ - 0.16)],
      [0.13, flying ? 0.1 : 0.064, 0.02],
      hoodMat,
      5,
      10,
      [0, flying ? 0.04 : -0.48, 0],
    ),
  );

  // Regal snow-white raptor head, fierce brow ridge, golden eyes & massive hooked golden beak!
  const headPos: Vec3 = flying
    ? [0.22, 0, bodyZ + 0.042]
    : asleep
      ? [0.06, 0.035, bodyZ + 0.14 + breath]
      : eating
        ? [0.19 + nibble * 0.035, 0, bodyZ + 0.01 - nibble * 0.05]
        : [
            0.105 + m.wave * 0.018,
            pose === 'idle' ? m.wave * 0.026 : 0,
            bodyZ + 0.19 + (play ? 0.035 : breath * 1.4),
          ];
  mesh.push(
    ...sculptEllipsoid(headPos, [0.076, 0.062, 0.062], hoodMat, 8, 12),
    // Fierce raptor brow ridges & piercing golden eyes
    ...SIDES.flatMap((side) => [
      ...sculptEllipsoid(
        [headPos[0] + 0.028, headPos[1] + side * 0.05, headPos[2] + 0.022],
        [0.028, 0.014, 0.009],
        hoodMat,
        4,
        6,
      ),
      ...sculptEllipsoid(
        [headPos[0] + 0.032, headPos[1] + side * 0.054, headPos[2] + 0.008],
        [0.014, 0.012, 0.014],
        EYE_GOLD,
        5,
        8,
      ),
      ...sculptEllipsoid(
        [headPos[0] + 0.036, headPos[1] + side * 0.06, headPos[2] + 0.008],
        [0.008, 0.008, 0.008],
        EYE_DARK,
        4,
        6,
      ),
      ...sculptEllipsoid(
        [headPos[0] + 0.039, headPos[1] + side * 0.063, headPos[2] + 0.012],
        [0.003, 0.003, 0.003],
        EYE_GLINT,
        3,
        5,
      ),
    ]),
    // Heavy sculpted hooked golden raptor bill & cere
    ...sculptTube(
      [
        [headPos[0] + 0.056, headPos[1], headPos[2] + 0.01],
        [headPos[0] + 0.108, headPos[1], headPos[2] + 0.006],
        [headPos[0] + 0.128, headPos[1], headPos[2] - 0.02],
        [headPos[0] + 0.122, headPos[1], headPos[2] - 0.044],
      ],
      [0.028, 0.022, 0.013, 0.005],
      beakMat,
      8,
    ),
  );

  // Massive heroic Bald Eagle wingspan in flight, commanding folded mantle when perched!
  for (const side of SIDES) {
    if (flying) {
      const wingAngle = pose === 'stalk' ? -0.18 + flap * 0.16 : 0.12 + flap * 0.66;
      addArticulatedWing(
        mesh,
        side,
        [0.03, side * 0.085, bodyZ + 0.028],
        0.24,
        0.27,
        0.18,
        wingAngle,
        pose === 'stalk' ? 0.18 : 0.11,
        bodyMat,
        bodyMat,
        5,
      );
    } else if (play) {
      const salute = 0.45 + Math.sin(m.cycle * TAU) * 0.32;
      addArticulatedWing(
        mesh,
        side,
        [0.02, side * 0.088, bodyZ + 0.036],
        0.21,
        0.21,
        0.16,
        salute,
        0.09,
        bodyMat,
        bodyMat,
        5,
      );
    } else {
      mesh.push(
        ...sculptEllipsoid(
          [torsoPt(-0.03, 0.008)[0], side * 0.098, torsoPt(-0.03, 0.008)[2]],
          [0.165, 0.036, 0.086],
          bodyMat,
          6,
          10,
          [side * 0.14, pitch + 0.09, 0],
        ),
      );
    }
  }

  // Feathered dark thighs, bright yellow raptor legs & curved black talons
  for (const side of SIDES) {
    if (flying) {
      const talonX = pose === 'stalk' ? 0.09 : -0.07;
      const talonZ = pose === 'stalk' ? bodyZ - 0.12 : bodyZ - 0.075;
      mesh.push(
        ...sculptEllipsoid([talonX, side * 0.044, talonZ], [0.034, 0.02, 0.02], TALON_YELLOW, 4, 6),
        ...sculptEllipsoid(
          [talonX + 0.02, side * 0.044, talonZ - 0.012],
          [0.016, 0.014, 0.014],
          TALON_DARK,
          4,
          6,
        ),
      );
    } else {
      const fx = 0.01;
      const fy = side * 0.056;
      mesh.push(
        ...sculptEllipsoid([fx - 0.01, fy, bodyZ - 0.09], [0.038, 0.032, 0.048], bodyMat, 5, 8),
        ...sculptTube(
          [
            [fx - 0.005, fy, bodyZ - 0.11],
            [fx, fy, 0.018],
          ],
          [0.018, 0.015],
          TALON_YELLOW,
          6,
        ),
      );
      addBirdFoot(mesh, fx, fy, 0.002, TALON_YELLOW, 1.15);
    }
  }

  return mesh;
}

// ============================================================================
// 32. INDIAN PEAFOWL — DIMORPHIC!
//    • Adult Male: Iridescent sapphire-cobalt neck, golden crest, and showstopping
//      emerald-turquoise fanned eye-spot (ocelli) train in Play pose!
//    • Adult Female (Peahen): Warm chestnut-brown back, iridescent green neck sheen,
//      cream belly & compact tapered brown tail!
//    • Juvenile (Peachick): Fluffy fawn-and-buff chick!
// ============================================================================
function buildIndianPeafowl(
  pose: AnimalPose,
  frame: number,
  variant: AnimalSpriteVariant,
): SculptMesh {
  const m = animalMotion(pose, frame);
  const { asleep, play, breath, nibble } = m;
  const eating = pose === 'eat';
  const walking = pose === 'walk' || pose === 'stalk';
  const isFemale = variant === 'female';
  const isChick = variant === 'juvenile';
  const isMale = !isFemale && !isChick;

  const ROYAL_BLUE: Rgb = [22, 82, 212];
  const CERULEAN: Rgb = [26, 152, 224];
  const EMERALD: Rgb = [24, 164, 114];
  const TURQUOISE: Rgb = [32, 198, 178];
  const GOLD_OCELLUS: Rgb = [242, 194, 46];
  const BRONZE_WING: Rgb = [174, 134, 88];
  const PEAHEN_BROWN: Rgb = [134, 96, 68];
  const PEAHEN_CREAM: Rgb = [228, 214, 188];
  const CHICK_FAWN: Rgb = [194, 158, 116];

  const neckMat: SculptMaterial = isMale
    ? {
        base: ROYAL_BLUE,
        fallback: PAL_BLUE,
        spec: 0.48,
        specPower: 34,
        rim: 0.44,
        grain: 2,
        rgbShader: (_p, n) => {
          const irid = smoothstep(-0.2, 0.85, n[2] + n[0] * 0.35);
          const neckGlow = mixRgb(ROYAL_BLUE, CERULEAN, irid);
          const greenShift = smoothstep(0.35, 0.85, Math.abs(n[1]));
          return mixRgb(neckGlow, EMERALD, greenShift * 0.45);
        },
      }
    : isFemale
      ? {
          base: EMERALD,
          fallback: PAL_GREEN,
          spec: 0.32,
          specPower: 26,
          rim: 0.36,
          grain: 2.5,
          rgbShader: (p, n) => {
            const topBrown = smoothstep(0.38, 0.5, p[2]);
            const sheen = mixRgb([34, 126, 86], [52, 168, 118], smoothstep(-0.2, 0.7, n[2]));
            return mixRgb(sheen, PEAHEN_BROWN, topBrown * 0.85);
          },
        }
      : {
          base: CHICK_FAWN,
          fallback: PAL_CHESTNUT,
          spec: 0.14,
          specPower: 16,
          rim: 0.32,
          grain: 3.6,
        };

  const bodyMat: SculptMaterial = isMale
    ? {
        base: [26, 118, 156],
        fallback: PAL_BLUE,
        spec: 0.36,
        specPower: 28,
        rim: 0.38,
        grain: 2.5,
        rgbShader: (_p, n) => {
          const backGreen = smoothstep(0.1, 0.75, n[2]);
          return mixRgb(ROYAL_BLUE, EMERALD, backGreen * 0.7);
        },
      }
    : isFemale
      ? {
          base: PEAHEN_BROWN,
          fallback: PAL_CHESTNUT,
          spec: 0.14,
          specPower: 18,
          rim: 0.32,
          grain: 3.4,
          rgbShader: (p, n) => {
            const belly = smoothstep(0.1, -0.55, n[2]);
            const feather = valueNoise3(p[0] * 28, p[1] * 28, p[2] * 28, 877) * 0.05;
            return shadeRgb(mixRgb(PEAHEN_BROWN, PEAHEN_CREAM, belly * 0.78), 1 + feather);
          },
        }
      : {
          base: CHICK_FAWN,
          fallback: PAL_CHESTNUT,
          spec: 0.12,
          specPower: 16,
          rim: 0.32,
          grain: 3.8,
        };

  const wingMat: SculptMaterial = isMale
    ? {
        base: BRONZE_WING,
        fallback: PAL_CHESTNUT,
        spec: 0.22,
        specPower: 22,
        rim: 0.34,
        grain: 3,
        rgbShader: (p) => {
          const bar = Math.sin(p[0] * 85 + p[2] * 45);
          return mixRgb(BRONZE_WING, [86, 62, 42], smoothstep(0.35, 0.75, bar) * 0.45);
        },
      }
    : bodyMat;

  // Shimmering iridescent peacock train with procedural eye-spots (ocelli) shader!
  const trainMat: SculptMaterial = {
    base: EMERALD,
    fallback: PAL_GREEN,
    spec: 0.44,
    specPower: 32,
    rim: 0.45,
    grain: 2,
    doubleSided: true,
    rgbShader: (p) => {
      const fanMode = p[2] > 0.32;
      const u = fanMode ? p[1] * 8.5 : p[1] * 11;
      const v = fanMode ? (p[2] - 0.28) * 7.5 : (p[0] + 0.1) * 8;
      const cellU = u - Math.round(u);
      const cellV = v - Math.round(v);
      const dist = Math.hypot(cellU, cellV);
      // Concentric peacock eye-spot: deep sapphire center -> electric turquoise ring -> golden-bronze halo!
      if (dist < 0.14) return [18, 44, 152];
      if (dist < 0.25) return TURQUOISE;
      if (dist < 0.35) return GOLD_OCELLUS;
      const shimmer = 0.5 + 0.5 * Math.sin(u * 6 + v * 4);
      return mixRgb(EMERALD, [18, 132, 98], shimmer * 0.45);
    },
  };

  const legMat: SculptMaterial = {
    base: [152, 134, 114],
    fallback: PAL_STONE,
    spec: 0.22,
    specPower: 20,
    rim: 0.24,
    grain: 1.8,
  };

  const mesh: SculptMesh = [];
  const legH = isChick ? 0.16 : 0.22;
  const bodyZ = asleep
    ? 0.13 + breath * 1.4
    : legH + 0.045 + (play ? Math.abs(Math.sin(m.cycle * TAU)) * 0.015 : breath * 1.4);

  // Plump teardrop pheasant/peafowl body
  mesh.push(
    ...sculptTorsoLoft(
      [
        { center: [-0.15, 0, bodyZ - 0.01], ry: 0.046, rzTop: 0.048, rzBot: 0.042 },
        { center: [-0.04, 0, bodyZ + 0.015], ry: 0.09, rzTop: 0.086, rzBot: 0.082 },
        { center: [0.06, 0, bodyZ + 0.018 + breath], ry: 0.094, rzTop: 0.088, rzBot: 0.086 },
        { center: [0.14, 0, bodyZ + 0.025], ry: 0.066, rzTop: 0.066, rzBot: 0.064 },
      ],
      bodyMat,
      12,
      0.028,
      0.026,
    ),
  );

  // Graceful upright iridescent neck & crested head
  const headPos: Vec3 = asleep
    ? [0.08, 0.032, bodyZ + 0.13 + breath]
    : eating
      ? [0.24 + nibble * 0.03, 0, 0.09 - nibble * 0.045]
      : [
          0.17 + (walking ? Math.sin(m.cycle * TAU * 2) * 0.018 : m.wave * 0.018),
          pose === 'idle' ? m.wave * 0.026 : 0,
          bodyZ + 0.21 + breath * 1.4,
        ];
  mesh.push(
    ...sculptTube(
      [
        [0.11, 0, bodyZ + 0.035],
        [(0.11 + headPos[0]) * 0.5 + 0.02, headPos[1] * 0.5, (bodyZ + 0.035 + headPos[2]) * 0.5],
        headPos,
      ],
      [0.048, 0.034, 0.028],
      neckMat,
      9,
    ),
    ...sculptEllipsoid(headPos, [0.046, 0.036, 0.038], neckMat, 7, 10),
    // White facial eye-patch + glossy eyes + slender pale beak
    ...SIDES.flatMap((side) => [
      ...sculptEllipsoid(
        [headPos[0] + 0.012, headPos[1] + side * 0.031, headPos[2] + 0.002],
        [0.022, 0.009, 0.014],
        { base: [246, 244, 238], fallback: PAL_WHITE, spec: 0.12, rim: 0.2, grain: 1 },
        4,
        6,
      ),
      ...sculptEllipsoid(
        [headPos[0] + 0.018, headPos[1] + side * 0.037, headPos[2] + 0.006],
        [0.009, 0.008, 0.009],
        EYE_DARK,
        4,
        6,
      ),
      ...sculptEllipsoid(
        [headPos[0] + 0.021, headPos[1] + side * 0.04, headPos[2] + 0.009],
        [0.003, 0.003, 0.003],
        EYE_GLINT,
        3,
        5,
      ),
    ]),
    ...sculptTube(
      [
        [headPos[0] + 0.036, headPos[1], headPos[2] - 0.004],
        [headPos[0] + 0.074, headPos[1], headPos[2] - 0.014],
      ],
      [0.014, 0.005],
      legMat,
      6,
    ),
  );

  // Delicate royal fan crest aigrettes atop the head!
  const crestCount = isChick ? 2 : 4;
  for (let c = 0; c < crestCount; c++) {
    const spread = (c - (crestCount - 1) * 0.5) * 0.016;
    const tipZ = headPos[2] + (isMale ? 0.095 : 0.072);
    const tipX = headPos[0] - 0.012 + spread * 0.9;
    mesh.push(
      ...sculptTube(
        [
          [headPos[0], headPos[1], headPos[2] + 0.032],
          [tipX, headPos[1] + spread * 0.5, tipZ],
        ],
        [0.005, 0.004],
        TALON_DARK,
        4,
      ),
      ...sculptEllipsoid(
        [tipX, headPos[1] + spread * 0.5, tipZ + 0.008],
        [0.011, 0.009, 0.011],
        isMale ? { base: CERULEAN, fallback: PAL_BLUE, spec: 0.45, rim: 0.4, grain: 0 } : neckMat,
        4,
        6,
      ),
    );
  }

  // Folded wings
  for (const side of SIDES) {
    mesh.push(
      ...sculptEllipsoid(
        [-0.02, side * 0.088, bodyZ + 0.02],
        [0.125, 0.028, 0.064],
        wingMat,
        6,
        10,
        [side * (play && isMale ? 0.28 : 0.1), -0.08, 0],
      ),
    );
  }

  // TAIL / TRAIN:
  // Male Peacock in Play pose = SHOWSTOPPING UPRIGHT FANNED EYE-SPOT TRAIN!
  // Male Peacock walking/idle = Long sweeping shimmering emerald-turquoise train!
  // Female Peahen = Compact tapered warm brown tail!
  if (isMale && play) {
    const shimmerTilt = Math.sin(m.cycle * TAU * 2) * 0.04;
    const fanPlumes = 9;
    for (let i = 0; i < fanPlumes; i++) {
      const t = i / (fanPlumes - 1); // 0..1 across fan arc
      const angle = (t - 0.5) * 2.15; // wide ~123 deg semicircle fan!
      const len = 0.42 + (1 - Math.abs(t - 0.5) * 1.1) * 0.1;
      const py = Math.sin(angle) * len;
      const pz = bodyZ + 0.06 + Math.cos(angle) * len;
      const px = -0.11 + shimmerTilt - Math.abs(t - 0.5) * 0.05;
      mesh.push(
        ...sculptEllipsoid(
          [px, py * 0.56, (bodyZ + 0.06 + pz) * 0.5],
          [0.022, 0.078, len * 0.54],
          trainMat,
          6,
          10,
          [angle, -0.16, 0],
        ),
        // Glowing golden-turquoise ocellus medallion near the tip of each plume!
        ...sculptEllipsoid(
          [px + 0.012, py * 0.86, bodyZ + 0.06 + Math.cos(angle) * len * 0.86],
          [0.016, 0.036, 0.036],
          { base: GOLD_OCELLUS, fallback: PAL_GOLD, spec: 0.5, rim: 0.45, grain: 0 },
          4,
          7,
        ),
        ...sculptEllipsoid(
          [px + 0.022, py * 0.86, bodyZ + 0.06 + Math.cos(angle) * len * 0.86],
          [0.012, 0.02, 0.022],
          { base: [22, 68, 208], fallback: PAL_BLUE, spec: 0.6, rim: 0.4, grain: 0 },
          4,
          6,
        ),
      );
    }
  } else if (isMale) {
    // Luxurious sweeping emerald-and-turquoise trailing train with eye-spots
    const sway = walking ? Math.sin(m.cycle * TAU) * 0.035 : 0;
    mesh.push(
      ...sculptTorsoLoft(
        [
          { center: [-0.14, 0, bodyZ + 0.01], ry: 0.062, rzTop: 0.034, rzBot: 0.024 },
          { center: [-0.28, sway * 0.4, bodyZ - 0.055], ry: 0.094, rzTop: 0.026, rzBot: 0.018 },
          { center: [-0.42, sway * 0.8, 0.09], ry: 0.11, rzTop: 0.02, rzBot: 0.014 },
          { center: [-0.52, sway, 0.05], ry: 0.075, rzTop: 0.014, rzBot: 0.01 },
        ],
        trainMat,
        10,
        0.018,
        0.022,
      ),
    );
  } else {
    // Female Peahen / Juvenile: neat compact tapered brown tail
    mesh.push(
      ...sculptEllipsoid(
        [-0.22, 0, bodyZ - 0.02],
        [0.115, 0.052, 0.024],
        bodyMat,
        5,
        8,
        [0, -0.22, 0],
      ),
    );
  }

  // Walking / strutting legs & feet
  for (const side of SIDES) {
    if (asleep) continue;
    const step = walking
      ? stepFoot(m.cycle, side === -1 ? 0 : 0.5, 0.09, 0.045)
      : { x: 0, lift: 0 };
    const fx = step.x;
    const fy = side * 0.048;
    mesh.push(
      ...sculptTube(
        [
          [0.01, fy, bodyZ - 0.055],
          [fx, fy, 0.016 + step.lift],
        ],
        [0.016, 0.012],
        legMat,
        6,
      ),
    );
    addBirdFoot(mesh, fx, fy, step.lift, legMat, 1);
  }

  return mesh;
}

// ============================================================================
// 33. CROWNED CRANE — Tall slate-grey wetland bird with white/chestnut wings
//     and radiant GOLDEN SUNBURST BRISTLE CROWN CREST!
// ============================================================================
function buildCrownedCrane(
  pose: AnimalPose,
  frame: number,
  variant: AnimalSpriteVariant,
): SculptMesh {
  const m = animalMotion(pose, frame);
  const { asleep, play, breath, nibble } = m;
  const eating = pose === 'eat';
  const walking = pose === 'walk' || pose === 'stalk';
  const isChick = variant === 'juvenile';

  const SLATE_GREY: Rgb = isChick ? [154, 146, 138] : [96, 108, 122];
  const SILVER_NECK: Rgb = isChick ? [176, 168, 158] : [132, 144, 158];
  const CHESTNUT: Rgb = [168, 72, 34];
  const SNOW_WHITE: Rgb = [250, 248, 244];
  const CROWN_GOLD: Rgb = [254, 206, 52];
  const CRIMSON: Rgb = [226, 36, 44];

  const bodyMat: SculptMaterial = {
    base: SLATE_GREY,
    fallback: PAL_SLATE,
    spec: 0.16,
    specPower: 18,
    rim: 0.36,
    grain: 3,
    rgbShader: (p, n) => {
      const top = smoothstep(-0.2, 0.75, n[2]);
      const noise = valueNoise3(p[0] * 30, p[1] * 30, p[2] * 30, 887) * 0.045;
      return shadeRgb(mixRgb(SLATE_GREY, SILVER_NECK, top * 0.65), 1 + noise);
    },
  };

  const wingWhiteMat: SculptMaterial = {
    base: SNOW_WHITE,
    fallback: PAL_WHITE,
    spec: 0.18,
    specPower: 20,
    rim: 0.36,
    grain: 2.5,
    rgbShader: (p) => {
      // Crisp pure white wing coverts transitioning cleanly into rich chestnut secondaries & dark tips!
      const chestnutBand = smoothstep(-0.02, -0.09, p[0]);
      const tipDark = smoothstep(-0.12, -0.18, p[0]);
      let col = mixRgb(SNOW_WHITE, CHESTNUT, chestnutBand * 0.92);
      col = mixRgb(col, [26, 26, 32], tipDark * 0.9);
      return col;
    },
  };

  const chestnutMat: SculptMaterial = {
    base: CHESTNUT,
    fallback: PAL_CHESTNUT,
    spec: 0.18,
    specPower: 20,
    rim: 0.34,
    grain: 2.8,
  };

  const crownMat: SculptMaterial = {
    base: CROWN_GOLD,
    fallback: PAL_GOLD,
    spec: 0.42,
    specPower: 28,
    rim: 0.48,
    grain: 2,
    rgbShader: (p) => {
      const bristle = Math.sin(p[0] * 120 + p[1] * 120);
      return mixRgb([224, 162, 24], CROWN_GOLD, smoothstep(-0.3, 0.6, bristle));
    },
  };

  const wattleMat: SculptMaterial = {
    base: CRIMSON,
    fallback: PAL_RED,
    spec: 0.3,
    specPower: 22,
    rim: 0.25,
    grain: 1.5,
  };

  const mesh: SculptMesh = [];
  const legH = isChick ? 0.24 : 0.36;
  const danceHop = play ? Math.max(0, Math.sin(m.cycle * TAU)) * 0.055 : 0;
  const bodyZ = legH + 0.06 + danceHop + (asleep ? breath * 1.4 : breath * 1.2);

  // Sleek tall crane torso
  mesh.push(
    ...sculptTorsoLoft(
      [
        { center: [-0.17, 0, bodyZ - 0.015], ry: 0.038, rzTop: 0.042, rzBot: 0.036 },
        { center: [-0.05, 0, bodyZ + 0.015], ry: 0.086, rzTop: 0.082, rzBot: 0.076 },
        { center: [0.06, 0, bodyZ + 0.02 + breath], ry: 0.09, rzTop: 0.086, rzBot: 0.082 },
        { center: [0.14, 0, bodyZ + 0.03], ry: 0.064, rzTop: 0.064, rzBot: 0.062 },
      ],
      bodyMat,
      12,
      0.026,
      0.024,
    ),
    // Bustle of slate & chestnut tail plumes
    ...sculptEllipsoid(
      [-0.2, 0, bodyZ - 0.02],
      [0.09, 0.052, 0.038],
      chestnutMat,
      5,
      8,
      [0, -0.35, 0],
    ),
  );

  // Graceful upright crane neck & head
  const headPos: Vec3 = asleep
    ? [0.04, 0.045, bodyZ + 0.14 + breath]
    : eating
      ? [0.27 + nibble * 0.035, 0, 0.08 - nibble * 0.045]
      : [
          0.165 + (walking ? Math.sin(m.cycle * TAU * 2) * 0.02 : m.wave * 0.02),
          pose === 'idle' ? m.wave * 0.028 : 0,
          bodyZ + 0.27 + (play ? Math.sin(m.cycle * TAU) * 0.025 : breath * 1.4),
        ];
  mesh.push(
    ...sculptTube(
      [
        [0.115, 0, bodyZ + 0.04],
        [0.14 + (eating ? 0.08 : 0.01), headPos[1] * 0.4, (bodyZ + 0.04 + headPos[2]) * 0.5 + 0.02],
        headPos,
      ],
      [0.044, 0.028, 0.025],
      bodyMat,
      9,
    ),
    // Sleek black-capped head, pure white cheek patch, crimson throat wattle & slender crane bill
    ...sculptEllipsoid(headPos, [0.046, 0.038, 0.04], TALON_DARK, 7, 10),
    ...SIDES.flatMap((side) => [
      ...sculptEllipsoid(
        [headPos[0] + 0.008, headPos[1] + side * 0.034, headPos[2] - 0.002],
        [0.026, 0.011, 0.02],
        { base: SNOW_WHITE, fallback: PAL_WHITE, spec: 0.14, rim: 0.2, grain: 1 },
        4,
        7,
      ),
      ...sculptEllipsoid(
        [headPos[0] + 0.018, headPos[1] + side * 0.041, headPos[2] + 0.006],
        [0.009, 0.008, 0.009],
        EYE_DARK,
        4,
        6,
      ),
      ...sculptEllipsoid(
        [headPos[0] + 0.021, headPos[1] + side * 0.044, headPos[2] + 0.009],
        [0.003, 0.003, 0.003],
        EYE_GLINT,
        3,
        5,
      ),
    ]),
    // Crimson chin/throat wattle
    ...sculptEllipsoid(
      [headPos[0] + 0.02, headPos[1], headPos[2] - 0.036],
      [0.016, 0.014, 0.022],
      wattleMat,
      4,
      6,
    ),
    // Slender dark-slate crane beak
    ...sculptTube(
      [
        [headPos[0] + 0.036, headPos[1], headPos[2] - 0.004],
        [headPos[0] + 0.105, headPos[1], headPos[2] - 0.016],
      ],
      [0.014, 0.005],
      TALON_DARK,
      6,
    ),
  );

  // RADIANT GOLDEN SUNBURST BRISTLE CROWN CREST fanning atop the back of the head!
  const crownBase: Vec3 = [headPos[0] - 0.014, headPos[1], headPos[2] + 0.032];
  const crownScale = isChick ? 0.55 : 1;
  mesh.push(
    ...sculptEllipsoid(
      [crownBase[0] - 0.008, crownBase[1], crownBase[2] + 0.042 * crownScale],
      [0.048 * crownScale, 0.056 * crownScale, 0.052 * crownScale],
      crownMat,
      6,
      10,
      [0, -0.25, 0],
    ),
  );
  // Crisp golden sunburst rays fanning outward around the crown halo
  for (let r = 0; r < 7; r++) {
    const a = ((r - 3) / 3) * 1.15;
    const tip: Vec3 = [
      crownBase[0] - 0.026 * crownScale + Math.cos(a) * 0.018 * crownScale,
      crownBase[1] + Math.sin(a) * 0.072 * crownScale,
      crownBase[2] + (0.088 + Math.cos(a) * 0.025) * crownScale,
    ];
    mesh.push(
      ...sculptTube([crownBase, tip], [0.009 * crownScale, 0.005 * crownScale], crownMat, 5),
    );
  }

  // Crisp white & chestnut wings (dramatically spread in joyful flutter-dance during Play!)
  for (const side of SIDES) {
    if (play) {
      const danceFlap = 0.25 + Math.sin(m.cycle * TAU) * 0.45;
      addArticulatedWing(
        mesh,
        side,
        [0.01, side * 0.075, bodyZ + 0.03],
        0.18,
        0.18,
        0.14,
        danceFlap,
        0.09,
        wingWhiteMat,
        chestnutMat,
        4,
      );
    } else {
      const lift = pose === 'stalk' ? 0.04 : 0;
      mesh.push(
        ...sculptEllipsoid(
          [-0.025, side * (0.084 + lift * 0.5), bodyZ + 0.02 + lift],
          [0.155, 0.032, 0.072],
          wingWhiteMat,
          6,
          10,
          [side * (0.14 + lift * 2.5), -0.08, 0],
        ),
      );
    }
  }

  // Tall slender dark crane legs (one tucked gracefully when sleeping!)
  for (const side of SIDES) {
    const tucked = asleep && side === 1;
    const step = walking ? stepFoot(m.cycle, side === -1 ? 0 : 0.5, 0.1, 0.05) : { x: 0, lift: 0 };
    const fx = tucked ? -0.02 : step.x;
    const fy = side * 0.046;
    const footZ = tucked ? bodyZ - 0.14 : step.lift + danceHop * 0.65;
    mesh.push(
      ...sculptTube(
        [
          [0.0, fy, bodyZ - 0.05],
          [fx * 0.4 - 0.01, fy, (bodyZ - 0.05 + footZ) * 0.5],
          [fx, fy, footZ + 0.014],
        ],
        [0.018, 0.012, 0.01],
        TALON_DARK,
        6,
      ),
    );
    if (!tucked) addBirdFoot(mesh, fx, fy, footZ, TALON_DARK, 1.05);
  }

  return mesh;
}

export function buildBirdAnimal(
  species: BirdSpeciesKey,
  pose: AnimalPose,
  frame: number,
  variant: AnimalSpriteVariant,
): SculptMesh {
  const safeVariant: AnimalSpriteVariant =
    variant === 'female' && species !== 'indian-peafowl' ? 'adult' : variant;
  switch (species) {
    case 'scarlet-macaw':
      return buildScarletMacaw(pose, frame, safeVariant);
    case 'toco-toucan':
      return buildTocoToucan(pose, frame, safeVariant);
    case 'snowy-owl':
      return buildSnowyOwl(pose, frame, safeVariant);
    case 'bald-eagle':
      return buildBaldEagle(pose, frame, safeVariant);
    case 'indian-peafowl':
      return buildIndianPeafowl(pose, frame, safeVariant);
    case 'crowned-crane':
      return buildCrownedCrane(pose, frame, safeVariant);
  }
}
