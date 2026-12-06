import type { AnimalPose, AnimalSpriteVariant } from '../../../src/render/animal-art';
import { material } from '../mesh';
import type { Vec3 } from '../mesh';
import { ramp } from '../palette';
import { animalMotion } from './animal-motion';
import {
  clamp,
  lerp,
  meshFromGrid,
  mixRgb,
  normalize,
  sculptEllipsoid,
  sculptTorsoLoft,
  sculptTube,
  smoothstep,
  valueNoise3,
} from './animal-sculpt';
import type { LoftStation, Rgb, SculptMaterial, SculptMesh } from './animal-sculpt';

export type MarineSpeciesKey = 'bottlenose-dolphin' | 'orca' | 'great-white-shark' | 'manta-ray';

export const MARINE_SPECIES: ReadonlySet<string> = new Set<MarineSpeciesKey>([
  'bottlenose-dolphin',
  'orca',
  'great-white-shark',
  'manta-ray',
]);

const SIDES = [-1, 1] as const;
const TAU = Math.PI * 2;

const PAL_SLATE = material(ramp('animal-slate'));
const PAL_STEEL = material(ramp('steel'));
const PAL_WHITE = material(ramp('white'));
const PAL_GLOOM = material(ramp('gloom'));
const PAL_IVORY = material(ramp('animal-ivory'), { levelBias: 1 });
const PAL_FOAM = material(ramp('foam'));

const EYE_DARK: SculptMaterial = {
  base: [16, 18, 24],
  fallback: PAL_GLOOM,
  spec: 0.95,
  specPower: 48,
  rim: 0.14,
  grain: 0,
};

const EYE_GLINT: SculptMaterial = {
  base: [255, 253, 246],
  fallback: PAL_WHITE,
  unlit: true,
};

function addEye(mesh: SculptMesh, pos: Vec3, radius: Vec3, side: number): void {
  mesh.push(...sculptEllipsoid(pos, radius, EYE_DARK, 5, 8));
  const glint: Vec3 = [
    pos[0] + radius[0] * 0.42,
    pos[1] + side * radius[1] * 0.72,
    pos[2] + radius[2] * 0.46,
  ];
  mesh.push(
    ...sculptEllipsoid(
      glint,
      [radius[0] * 0.36, radius[1] * 0.36, radius[2] * 0.36],
      EYE_GLINT,
      3,
      6,
    ),
  );
}

/** Rotates an entire SculptMesh around a pivot by pitch (ry) and roll (rx) for breaching / banking poses. */
function transformSculptMesh(
  mesh: SculptMesh,
  pivot: Vec3,
  pitchY: number,
  rollX: number,
  liftZ: number,
): SculptMesh {
  if (pitchY === 0 && rollX === 0 && liftZ === 0) return mesh;
  const cp = Math.cos(pitchY);
  const sp = Math.sin(pitchY);
  const cr = Math.cos(rollX);
  const sr = Math.sin(rollX);
  const xformP = (p: Vec3): Vec3 => {
    let x = p[0] - pivot[0];
    let y = p[1] - pivot[1];
    let z = p[2] - pivot[2];
    if (rollX !== 0) {
      const ny = y * cr - z * sr;
      const nz = y * sr + z * cr;
      y = ny;
      z = nz;
    }
    if (pitchY !== 0) {
      const nx = x * cp + z * sp;
      const nz = -x * sp + z * cp;
      x = nx;
      z = nz;
    }
    return [x + pivot[0], y + pivot[1], z + pivot[2] + liftZ];
  };
  const xformN = (n: Vec3): Vec3 => {
    let [x, y, z] = n;
    if (rollX !== 0) {
      const ny = y * cr - z * sr;
      const nz = y * sr + z * cr;
      y = ny;
      z = nz;
    }
    if (pitchY !== 0) {
      const nx = x * cp + z * sp;
      const nz = -x * sp + z * cp;
      x = nx;
      z = nz;
    }
    return normalize(x, y, z);
  };
  return mesh.map((tri) => ({
    v: [xformP(tri.v[0]), xformP(tri.v[1]), xformP(tri.v[2])],
    n: [xformN(tri.n[0]), xformN(tri.n[1]), xformN(tri.n[2])],
    material: tri.material,
  }));
}

interface BladeSection {
  center: Vec3;
  chord: number;
  thickness: number;
  /** Orientation: 'vertical' = dorsal/caudal fin (thickness along Y), 'horizontal' = flipper/fluke (thickness along Z). */
  axis: 'vertical' | 'horizontal';
}

/** Lofts a smooth rounded hydrofoil fin blade from a sequence of chord/thickness cross-sections. */
function sculptFinBlade(
  sections: readonly BladeSection[],
  mat: SculptMaterial,
  ringSides = 10,
): SculptMesh {
  const rings: Vec3[][] = sections.map((sec) => {
    const [cx, cy, cz] = sec.center;
    const halfChord = sec.chord * 0.5;
    const halfThick = sec.thickness * 0.5;
    return Array.from({ length: ringSides }, (_, j): Vec3 => {
      const a = (j * TAU) / ringSides;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      // Slight teardrop hydrofoil bias: fuller leading edge (+x), sharper trailing edge (-x)
      const foilScale = ca >= 0 ? 1.0 : 0.72 + 0.28 * (1 + ca);
      const dx = halfChord * ca;
      const dt = halfThick * sa * foilScale;
      return sec.axis === 'vertical' ? [cx + dx, cy + dt, cz] : [cx + dx, cy, cz + dt];
    });
  });
  return meshFromGrid(rings, mat, true);
}

// ============================================================================
// 1. BOTTLENOSE DOLPHIN (ID 20)
// ============================================================================
function buildBottlenoseDolphin(
  pose: AnimalPose,
  frame: number,
  variant: AnimalSpriteVariant,
): SculptMesh {
  const motion = animalMotion(pose, frame);
  const phase = (frame / 8) * TAU;
  const swimWave =
    pose === 'walk'
      ? Math.sin(phase)
      : pose === 'stalk'
        ? Math.sin(phase * 1.5) * 1.25
        : pose === 'play'
          ? Math.sin(phase) * 1.15
          : pose === 'sleep'
            ? Math.sin((frame / 4) * TAU) * 0.45
            : Math.sin(phase) * 0.55;

  const isJuv = variant === 'juvenile';
  const dorsalRgb: Rgb = isJuv ? [116, 134, 152] : [86, 108, 130];
  const flankRgb: Rgb = isJuv ? [164, 180, 194] : [142, 162, 180];
  const bellyRgb: Rgb = [234, 240, 246];
  const darkTrim: Rgb = [56, 72, 92];

  const dolphinSkin: SculptMaterial = {
    base: flankRgb,
    fallback: PAL_STEEL,
    spec: 0.54,
    specPower: 34,
    rim: 0.36,
    grain: 1.6,
    rgbShader: (p) => {
      const n = valueNoise3(p[0] * 12, p[1] * 12, p[2] * 12, 201) * 0.04;
      // Smooth pelagic countershading: dark blue-slate dorsal cape -> silver flank -> pearl belly
      const zRel = p[2] - 0.16;
      const dorsalFactor = smoothstep(-0.02, 0.08, zRel + n);
      const bellyFactor = smoothstep(0.01, -0.075, zRel + n);
      let col = mixRgb(flankRgb, dorsalRgb, dorsalFactor);
      col = mixRgb(col, bellyRgb, bellyFactor);
      // Subtle dark eye-to-rostrum bridle stripe & melon crease
      if (p[0] > 0.17 && p[0] < 0.34 && Math.abs(p[1]) > 0.032 && Math.abs(zRel - 0.005) < 0.022) {
        col = mixRgb(col, darkTrim, 0.38);
      }
      // Slightly darker rostrum tip
      if (p[0] > 0.35) col = mixRgb(col, darkTrim, smoothstep(0.35, 0.42, p[0]) * 0.45);
      return col;
    },
  };

  const finMat: SculptMaterial = {
    base: [74, 94, 116],
    fallback: PAL_SLATE,
    spec: 0.48,
    specPower: 30,
    rim: 0.34,
    grain: 1.4,
    rgbShader: (p) => mixRgb([68, 86, 108], [108, 128, 148], smoothstep(0.14, 0.32, p[2])),
  };

  const tailBeat = swimWave * 0.055;
  const bodyFlex = swimWave * 0.018;
  const headNod = pose === 'eat' ? 0.035 + Math.sin(motion.cycle) * 0.018 : -bodyFlex * 0.5;
  const baseZ = 0.16;

  // Sleek hydrodynamic fusiform torso from narrow tail stock to rounded melon & beak base
  const stations: LoftStation[] = [
    { center: [-0.36, 0, baseZ + tailBeat], ry: 0.014, rzTop: 0.016, rzBot: 0.015 },
    { center: [-0.27, 0, baseZ + tailBeat * 0.65], ry: 0.026, rzTop: 0.034, rzBot: 0.028 },
    { center: [-0.17, 0, baseZ + tailBeat * 0.25], ry: 0.048, rzTop: 0.058, rzBot: 0.048 },
    { center: [-0.06, 0, baseZ - bodyFlex * 0.2], ry: 0.074, rzTop: 0.082, rzBot: 0.072 },
    { center: [0.05, 0, baseZ - bodyFlex * 0.3], ry: 0.082, rzTop: 0.088, rzBot: 0.076 },
    { center: [0.15, 0, baseZ + headNod * 0.3], ry: 0.072, rzTop: 0.078, rzBot: 0.066 },
    // Rounded melon forehead
    { center: [0.24, 0, baseZ + 0.008 + headNod * 0.7], ry: 0.054, rzTop: 0.064, rzBot: 0.048 },
    // Rostrum transition
    { center: [0.305, 0, baseZ - 0.006 + headNod], ry: 0.03, rzTop: 0.028, rzBot: 0.026 },
  ];

  const mesh: SculptMesh = [];
  mesh.push(...sculptTorsoLoft(stations, dolphinSkin, 14, 0.02, 0.012));

  // Sculpted Bottlenose rostrum / beak (upper & lower jaw for crisp dolphin silhouette!)
  mesh.push(
    ...sculptEllipsoid(
      [0.365, 0, baseZ - 0.004 + headNod],
      [0.072, 0.024, 0.018],
      dolphinSkin,
      6,
      10,
      [0, -0.05, 0],
    ),
  );
  const jawOpen = pose === 'eat' ? 0.14 : 0;
  mesh.push(
    ...sculptEllipsoid(
      [0.355, 0, baseZ - 0.018 + headNod - jawOpen * 0.08],
      [0.064, 0.02, 0.013],
      { ...dolphinSkin, base: bellyRgb },
      5,
      8,
      [0, jawOpen, 0],
    ),
  );

  // Curved falcate dorsal fin
  mesh.push(
    ...sculptFinBlade(
      [
        { center: [0.01, 0, baseZ + 0.076], chord: 0.135, thickness: 0.024, axis: 'vertical' },
        { center: [-0.015, 0, baseZ + 0.125], chord: 0.095, thickness: 0.017, axis: 'vertical' },
        { center: [-0.048, 0, baseZ + 0.172], chord: 0.058, thickness: 0.011, axis: 'vertical' },
        { center: [-0.075, 0, baseZ + 0.202], chord: 0.022, thickness: 0.006, axis: 'vertical' },
      ],
      finMat,
      10,
    ),
  );

  // Swept curved pectoral flippers
  for (const side of SIDES) {
    const flipRoll = pose === 'play' ? 0.025 : 0;
    mesh.push(
      ...sculptFinBlade(
        [
          {
            center: [0.11, side * 0.068, baseZ - 0.032],
            chord: 0.092,
            thickness: 0.018,
            axis: 'horizontal',
          },
          {
            center: [0.075, side * 0.132, baseZ - 0.055 + flipRoll],
            chord: 0.068,
            thickness: 0.013,
            axis: 'horizontal',
          },
          {
            center: [0.028, side * 0.188, baseZ - 0.072 + flipRoll * 1.5],
            chord: 0.036,
            thickness: 0.008,
            axis: 'horizontal',
          },
          {
            center: [-0.004, side * 0.215, baseZ - 0.078 + flipRoll * 1.8],
            chord: 0.014,
            thickness: 0.004,
            axis: 'horizontal',
          },
        ],
        finMat,
        8,
      ),
    );
    // Expressive glossy dark eyes with catchlight
    addEye(mesh, [0.255, side * 0.048, baseZ + 0.012 + headNod * 0.7], [0.013, 0.009, 0.013], side);
  }

  // Broad horizontal notched tail flukes (two swept lobes)
  const flukeZ = baseZ + tailBeat;
  const flukeTilt = swimWave * 0.024;
  for (const side of SIDES) {
    mesh.push(
      ...sculptFinBlade(
        [
          {
            center: [-0.355, side * 0.008, flukeZ],
            chord: 0.065,
            thickness: 0.015,
            axis: 'horizontal',
          },
          {
            center: [-0.388, side * 0.075, flukeZ - flukeTilt * 0.4],
            chord: 0.056,
            thickness: 0.011,
            axis: 'horizontal',
          },
          {
            center: [-0.425, side * 0.135, flukeZ - flukeTilt],
            chord: 0.034,
            thickness: 0.007,
            axis: 'horizontal',
          },
          {
            center: [-0.448, side * 0.165, flukeZ - flukeTilt * 1.2],
            chord: 0.014,
            thickness: 0.004,
            axis: 'horizontal',
          },
        ],
        finMat,
        8,
      ),
    );
  }

  // Dynamic arcing breach pose for 'play' (nose up -> high arch -> sleek re-entry dive!)
  if (pose === 'play') {
    const t = frame / 7;
    const pitch = lerp(-0.56, 0.5, t); // negative ry pitches +x nose UP!
    const roll = Math.sin(t * Math.PI) * 0.24;
    const lift = Math.sin(t * Math.PI) * 0.14;
    return transformSculptMesh(mesh, [0.02, 0, baseZ], pitch, roll, lift);
  }
  if (pose === 'walk' || pose === 'stalk') {
    const gentlePitch = -swimWave * 0.08;
    const bank = Math.cos(phase) * 0.07;
    return transformSculptMesh(mesh, [0, 0, baseZ], gentlePitch, bank, 0);
  }
  return mesh;
}

// ============================================================================
// 2. ORCA (ID 21 — Dimorphic adult male tall dorsal vs female curved dorsal!)
// ============================================================================
function buildOrca(pose: AnimalPose, frame: number, variant: AnimalSpriteVariant): SculptMesh {
  const phase = (frame / 8) * TAU;
  const swimWave =
    pose === 'walk'
      ? Math.sin(phase)
      : pose === 'stalk'
        ? Math.sin(phase * 1.4) * 1.2
        : pose === 'play'
          ? Math.sin(phase) * 1.15
          : pose === 'sleep'
            ? Math.sin((frame / 4) * TAU) * 0.45
            : Math.sin(phase) * 0.5;

  const isMale = variant === 'adult';
  const isJuv = variant === 'juvenile';
  const jetBlack: Rgb = [18, 22, 28];
  const snowWhite: Rgb = isJuv ? [246, 240, 224] : [246, 249, 254];
  const saddleGrey: Rgb = [148, 160, 174];
  const baseZ = 0.2;

  const orcaSkin: SculptMaterial = {
    base: jetBlack,
    fallback: PAL_GLOOM,
    spec: 0.62,
    specPower: 40,
    rim: 0.34,
    grain: 1.2,
    rgbShader: (p) => {
      const zRel = p[2] - baseZ;
      const ay = Math.abs(p[1]);
      // 1. Iconic snow-white oval eye patch behind & above each eye
      const epDx = (p[0] - 0.245) / 0.092;
      const epDz = (zRel - 0.024) / 0.036;
      const eyePatch = 1 - smoothstep(0.82, 1.04, epDx * epDx + epDz * epDz);
      if (eyePatch > 0.01 && ay > 0.04) {
        return mixRgb(jetBlack, snowWhite, eyePatch);
      }

      // 2. Crisp white chin, throat, and sweeping trilobed ventral belly + posterior flank blaze
      const chinWhite =
        p[0] > 0.2 && zRel < -0.02 + (p[0] - 0.2) * 0.08
          ? smoothstep(-0.012, -0.032, zRel - (p[0] - 0.2) * 0.08)
          : 0;
      const bellyBand = smoothstep(-0.042, -0.068, zRel) * smoothstep(0.115, 0.055, ay);
      // Sweeping rear flank white blaze flaring up behind the dorsal
      const flankDx = (p[0] + 0.145) / 0.125;
      const flankDz = (zRel + 0.008 - (p[0] + 0.145) * 0.32) / 0.045;
      const flankBlaze =
        ay > 0.025 ? 1 - smoothstep(0.75, 1.02, flankDx * flankDx + flankDz * flankDz) : 0;
      const whiteFactor = clamp(Math.max(chinWhite, bellyBand, flankBlaze), 0, 1);
      if (whiteFactor > 0.01) return mixRgb(jetBlack, snowWhite, whiteFactor);

      // 3. Pale silver-grey saddle patch behind dorsal fin
      const sadDx = (p[0] + 0.065) / 0.105;
      const sadDz = (zRel - 0.068) / 0.058;
      const saddle = 1 - smoothstep(0.62, 1.05, sadDx * sadDx + sadDz * sadDz);
      if (saddle > 0.01 && zRel > 0.015) return mixRgb(jetBlack, saddleGrey, saddle * 0.78);

      return jetBlack;
    },
  };

  const finBlack: SculptMaterial = {
    base: [18, 22, 30],
    fallback: PAL_GLOOM,
    spec: 0.56,
    specPower: 36,
    rim: 0.36,
    grain: 1.0,
  };

  const flukeMat: SculptMaterial = {
    base: jetBlack,
    fallback: PAL_GLOOM,
    spec: 0.52,
    specPower: 34,
    rim: 0.32,
    grain: 1.0,
    rgbShader: (_p, n) => (n[2] < -0.25 ? snowWhite : jetBlack),
  };

  const tailBeat = swimWave * 0.06;
  const bodyFlex = swimWave * 0.02;

  // Powerful robust cetacean torso (larger & stockier than dolphin, blunt conical head)
  const stations: LoftStation[] = [
    { center: [-0.46, 0, baseZ + tailBeat], ry: 0.018, rzTop: 0.022, rzBot: 0.02 },
    { center: [-0.35, 0, baseZ + tailBeat * 0.6], ry: 0.038, rzTop: 0.048, rzBot: 0.042 },
    { center: [-0.22, 0, baseZ + tailBeat * 0.2], ry: 0.072, rzTop: 0.084, rzBot: 0.072 },
    { center: [-0.08, 0, baseZ - bodyFlex * 0.2], ry: 0.108, rzTop: 0.118, rzBot: 0.102 },
    { center: [0.06, 0, baseZ - bodyFlex * 0.25], ry: 0.118, rzTop: 0.126, rzBot: 0.108 },
    { center: [0.2, 0, baseZ], ry: 0.106, rzTop: 0.114, rzBot: 0.095 },
    { center: [0.32, 0, baseZ - 0.004], ry: 0.084, rzTop: 0.092, rzBot: 0.072 },
    { center: [0.41, 0, baseZ - 0.012], ry: 0.052, rzTop: 0.056, rzBot: 0.042 },
  ];

  const mesh: SculptMesh = [];
  mesh.push(...sculptTorsoLoft(stations, orcaSkin, 16, 0.042, 0.016));

  // Majestic dorsal fin: iconic TALL straight blade on adult males, sleek curved falcate on females/calves!
  if (isMale) {
    mesh.push(
      ...sculptFinBlade(
        [
          { center: [0.02, 0, baseZ + 0.112], chord: 0.175, thickness: 0.036, axis: 'vertical' },
          { center: [0.012, 0, baseZ + 0.21], chord: 0.132, thickness: 0.026, axis: 'vertical' },
          { center: [0.002, 0, baseZ + 0.305], chord: 0.085, thickness: 0.018, axis: 'vertical' },
          { center: [-0.01, 0, baseZ + 0.382], chord: 0.042, thickness: 0.011, axis: 'vertical' },
          { center: [-0.018, 0, baseZ + 0.412], chord: 0.016, thickness: 0.006, axis: 'vertical' },
        ],
        finBlack,
        10,
      ),
    );
  } else {
    mesh.push(
      ...sculptFinBlade(
        [
          { center: [0.015, 0, baseZ + 0.112], chord: 0.155, thickness: 0.032, axis: 'vertical' },
          { center: [-0.015, 0, baseZ + 0.185], chord: 0.105, thickness: 0.022, axis: 'vertical' },
          { center: [-0.052, 0, baseZ + 0.252], chord: 0.056, thickness: 0.013, axis: 'vertical' },
          { center: [-0.082, 0, baseZ + 0.285], chord: 0.02, thickness: 0.007, axis: 'vertical' },
        ],
        finBlack,
        10,
      ),
    );
  }

  // Broad iconic paddle-shaped pectoral flippers
  for (const side of SIDES) {
    mesh.push(
      ...sculptFinBlade(
        [
          {
            center: [0.16, side * 0.095, baseZ - 0.045],
            chord: 0.125,
            thickness: 0.026,
            axis: 'horizontal',
          },
          {
            center: [0.13, side * 0.175, baseZ - 0.068],
            chord: 0.132,
            thickness: 0.02,
            axis: 'horizontal',
          },
          {
            center: [0.095, side * 0.242, baseZ - 0.082],
            chord: 0.108,
            thickness: 0.014,
            axis: 'horizontal',
          },
          {
            center: [0.072, side * 0.278, baseZ - 0.088],
            chord: 0.052,
            thickness: 0.008,
            axis: 'horizontal',
          },
        ],
        finBlack,
        10,
      ),
    );
    addEye(mesh, [0.33, side * 0.074, baseZ - 0.004], [0.014, 0.009, 0.014], side);
  }

  // Powerful horizontal white-underside tail flukes
  const flukeZ = baseZ + tailBeat;
  const flukeTilt = swimWave * 0.028;
  for (const side of SIDES) {
    mesh.push(
      ...sculptFinBlade(
        [
          {
            center: [-0.45, side * 0.012, flukeZ],
            chord: 0.088,
            thickness: 0.02,
            axis: 'horizontal',
          },
          {
            center: [-0.49, side * 0.095, flukeZ - flukeTilt * 0.4],
            chord: 0.082,
            thickness: 0.015,
            axis: 'horizontal',
          },
          {
            center: [-0.535, side * 0.178, flukeZ - flukeTilt],
            chord: 0.052,
            thickness: 0.009,
            axis: 'horizontal',
          },
          {
            center: [-0.562, side * 0.215, flukeZ - flukeTilt * 1.2],
            chord: 0.018,
            thickness: 0.005,
            axis: 'horizontal',
          },
        ],
        flukeMat,
        8,
      ),
    );
  }

  // Dramatic breaching leap pose
  if (pose === 'play') {
    const t = frame / 7;
    const pitch = lerp(-0.62, 0.52, t);
    const roll = Math.sin(t * Math.PI) * 0.36; // shows off snow-white belly & eye patch mid-breach!
    const lift = Math.sin(t * Math.PI) * 0.16;
    return transformSculptMesh(mesh, [0.02, 0, baseZ], pitch, roll, lift);
  }
  if (pose === 'walk' || pose === 'stalk') {
    return transformSculptMesh(mesh, [0, 0, baseZ], -swimWave * 0.06, Math.cos(phase) * 0.05, 0);
  }
  return mesh;
}

// ============================================================================
// 3. GREAT WHITE SHARK (ID 22)
// ============================================================================
function buildGreatWhiteShark(
  pose: AnimalPose,
  frame: number,
  variant: AnimalSpriteVariant,
): SculptMesh {
  const phase = (frame / (pose === 'sleep' ? 4 : 8)) * TAU;
  // Lateral S-wave swimming oscillation (sharks swim side-to-side!)
  const swayAmp =
    pose === 'stalk'
      ? 0.072
      : pose === 'walk'
        ? 0.052
        : pose === 'play'
          ? 0.06
          : pose === 'sleep'
            ? 0.036
            : 0.038;
  const sway = Math.sin(phase) * swayAmp;
  const midSway = Math.sin(phase - 1.1) * swayAmp * 0.34;
  const headSway = -Math.sin(phase - 2.1) * swayAmp * 0.16;

  const isJuv = variant === 'juvenile';
  const dorsalSlate: Rgb = isJuv ? [82, 96, 112] : [62, 76, 94];
  const darkCap: Rgb = [46, 58, 74];
  const bellyWhite: Rgb = [236, 240, 244];
  const gillShadow: Rgb = [26, 32, 42];
  const baseZ = 0.18;

  const sharkSkin: SculptMaterial = {
    base: dorsalSlate,
    fallback: PAL_SLATE,
    spec: 0.36,
    specPower: 24,
    rim: 0.32,
    grain: 2.6,
    rgbShader: (p) => {
      const zRel = p[2] - baseZ;
      const noise = valueNoise3(p[0] * 18, p[1] * 18, p[2] * 18, 223);
      // Iconic ragged sharp countershading line separating dark slate-blue back from stark white belly
      const raggedLine = -0.012 + Math.sin(p[0] * 26) * 0.008 + noise * 0.009;
      const isBelly = smoothstep(raggedLine + 0.01, raggedLine - 0.012, zRel);
      let col = mixRgb(dorsalSlate, darkCap, smoothstep(0.03, 0.095, zRel));
      col = mixRgb(col, bellyWhite, isBelly);

      // 5 crisp sculpted vertical gill slits ahead of pectoral fins on both flanks!
      if (p[0] > 0.145 && p[0] < 0.255 && Math.abs(p[1]) > 0.052 && zRel > -0.036 && zRel < 0.032) {
        const gillPos = (p[0] - 0.155) / 0.021;
        const idx = Math.round(gillPos);
        if (idx >= 0 && idx <= 4 && Math.abs(gillPos - idx) < 0.19) {
          col = mixRgb(col, gillShadow, 0.85);
        }
      }
      // Underslung jaw mouth crease & white teeth glint
      if (p[0] > 0.285 && p[0] < 0.385 && zRel < -0.022 && zRel > -0.044) {
        const mouthBand = 1 - smoothstep(0.004, 0.011, Math.abs(zRel + 0.032));
        col = mixRgb(
          col,
          pose === 'stalk' || pose === 'eat' ? [168, 56, 62] : gillShadow,
          mouthBand * 0.82,
        );
      }
      return col;
    },
  };

  const finMat: SculptMaterial = {
    base: [58, 72, 90],
    fallback: PAL_SLATE,
    spec: 0.34,
    specPower: 22,
    rim: 0.34,
    grain: 2.2,
    rgbShader: (p, n) => {
      if (n[2] < -0.35) {
        // Pale underside with characteristic dark shark pectoral tips
        return mixRgb(bellyWhite, [34, 42, 54], smoothstep(0.18, 0.28, Math.abs(p[1])));
      }
      return mixRgb(dorsalSlate, darkCap, smoothstep(0.18, 0.34, p[2]));
    },
  };

  // Muscular torpedo shark torso with narrow caudal peduncle and sharp conical snout
  const stations: LoftStation[] = [
    { center: [-0.42, sway, baseZ], ry: 0.016, rzTop: 0.02, rzBot: 0.018 },
    { center: [-0.31, sway * 0.62, baseZ], ry: 0.034, rzTop: 0.042, rzBot: 0.038 },
    { center: [-0.19, midSway, baseZ], ry: 0.062, rzTop: 0.072, rzBot: 0.064 },
    { center: [-0.05, midSway * 0.4, baseZ], ry: 0.092, rzTop: 0.1, rzBot: 0.088 },
    { center: [0.09, -headSway * 0.3, baseZ], ry: 0.098, rzTop: 0.106, rzBot: 0.092 },
    { center: [0.22, headSway * 0.5, baseZ], ry: 0.084, rzTop: 0.088, rzBot: 0.076 },
    { center: [0.33, headSway * 0.85, baseZ + 0.002], ry: 0.058, rzTop: 0.056, rzBot: 0.048 },
    // Conical pointed snout
    { center: [0.43, headSway, baseZ + 0.006], ry: 0.024, rzTop: 0.024, rzBot: 0.018 },
  ];

  const mesh: SculptMesh = [];
  mesh.push(...sculptTorsoLoft(stations, sharkSkin, 16, 0.045, 0.014));

  // Iconic tall triangular first dorsal fin
  mesh.push(
    ...sculptFinBlade(
      [
        {
          center: [0.02, midSway * 0.25, baseZ + 0.096],
          chord: 0.175,
          thickness: 0.03,
          axis: 'vertical',
        },
        {
          center: [-0.005, midSway * 0.25, baseZ + 0.175],
          chord: 0.125,
          thickness: 0.02,
          axis: 'vertical',
        },
        {
          center: [-0.03, midSway * 0.25, baseZ + 0.245],
          chord: 0.068,
          thickness: 0.013,
          axis: 'vertical',
        },
        {
          center: [-0.048, midSway * 0.25, baseZ + 0.285],
          chord: 0.02,
          thickness: 0.006,
          axis: 'vertical',
        },
      ],
      finMat,
      10,
    ),
  );
  // Small second dorsal fin
  mesh.push(
    ...sculptFinBlade(
      [
        {
          center: [-0.24, sway * 0.45, baseZ + 0.054],
          chord: 0.052,
          thickness: 0.012,
          axis: 'vertical',
        },
        {
          center: [-0.265, sway * 0.45, baseZ + 0.095],
          chord: 0.02,
          thickness: 0.006,
          axis: 'vertical',
        },
      ],
      finMat,
      8,
    ),
  );

  // Broad swept wing-like pectoral fins & smaller pelvic fins
  for (const side of SIDES) {
    mesh.push(
      ...sculptFinBlade(
        [
          {
            center: [0.12, side * 0.086 + headSway * 0.1, baseZ - 0.048],
            chord: 0.135,
            thickness: 0.022,
            axis: 'horizontal',
          },
          {
            center: [0.065, side * 0.178, baseZ - 0.068],
            chord: 0.105,
            thickness: 0.016,
            axis: 'horizontal',
          },
          {
            center: [0.005, side * 0.262, baseZ - 0.086],
            chord: 0.056,
            thickness: 0.01,
            axis: 'horizontal',
          },
          {
            center: [-0.03, side * 0.295, baseZ - 0.092],
            chord: 0.018,
            thickness: 0.005,
            axis: 'horizontal',
          },
        ],
        finMat,
        8,
      ),
    );
    // Pelvic fins
    mesh.push(
      ...sculptFinBlade(
        [
          {
            center: [-0.14, side * 0.048 + midSway, baseZ - 0.056],
            chord: 0.062,
            thickness: 0.012,
            axis: 'horizontal',
          },
          {
            center: [-0.178, side * 0.108 + midSway, baseZ - 0.072],
            chord: 0.024,
            thickness: 0.006,
            axis: 'horizontal',
          },
        ],
        finMat,
        6,
      ),
    );
    // Abyssal dark eyes
    addEye(
      mesh,
      [0.34, side * 0.054 + headSway * 0.85, baseZ + 0.008],
      [0.013, 0.009, 0.013],
      side,
    );
  }

  // Tall asymmetrical crescent (lunate) vertical caudal tail fin!
  const tailY = sway * 1.15;
  const tailTipY = sway * 1.48;
  // Upper lobe (taller)
  mesh.push(
    ...sculptFinBlade(
      [
        {
          center: [-0.415, tailY, baseZ + 0.005],
          chord: 0.078,
          thickness: 0.022,
          axis: 'vertical',
        },
        {
          center: [-0.455, lerp(tailY, tailTipY, 0.45), baseZ + 0.095],
          chord: 0.074,
          thickness: 0.015,
          axis: 'vertical',
        },
        {
          center: [-0.505, lerp(tailY, tailTipY, 0.8), baseZ + 0.175],
          chord: 0.046,
          thickness: 0.01,
          axis: 'vertical',
        },
        {
          center: [-0.542, tailTipY, baseZ + 0.222],
          chord: 0.016,
          thickness: 0.005,
          axis: 'vertical',
        },
      ],
      finMat,
      8,
    ),
  );
  // Lower lobe (slightly shorter, strong lunate sweep)
  mesh.push(
    ...sculptFinBlade(
      [
        { center: [-0.415, tailY, baseZ - 0.005], chord: 0.074, thickness: 0.02, axis: 'vertical' },
        {
          center: [-0.448, lerp(tailY, tailTipY, 0.45), baseZ - 0.078],
          chord: 0.064,
          thickness: 0.013,
          axis: 'vertical',
        },
        {
          center: [-0.488, lerp(tailY, tailTipY, 0.8), baseZ - 0.14],
          chord: 0.038,
          thickness: 0.008,
          axis: 'vertical',
        },
        {
          center: [-0.515, tailTipY, baseZ - 0.172],
          chord: 0.015,
          thickness: 0.004,
          axis: 'vertical',
        },
      ],
      finMat,
      8,
    ),
  );

  if (pose === 'play') {
    const t = frame / 7;
    const pitch = lerp(-0.48, 0.38, t);
    const lift = Math.sin(t * Math.PI) * 0.12;
    return transformSculptMesh(mesh, [0, 0, baseZ], pitch, 0, lift);
  }
  return mesh;
}

// ============================================================================
// 4. MANTA RAY (ID 23 — Hypnotic flapping diamond pectoral wings!)
// ============================================================================
function buildMantaRay(pose: AnimalPose, frame: number, variant: AnimalSpriteVariant): SculptMesh {
  const phase = (frame / (pose === 'sleep' ? 4 : 8)) * TAU;
  const flapAmp =
    pose === 'play'
      ? 0.145
      : pose === 'walk'
        ? 0.115
        : pose === 'stalk'
          ? 0.13
          : pose === 'sleep'
            ? 0.058
            : 0.075;
  const baseZ = 0.16;

  const isJuv = variant === 'juvenile';
  const dorsalIndigo: Rgb = isJuv ? [40, 52, 72] : [26, 35, 52];
  const chevronPale: Rgb = [212, 224, 236];
  const bellyCream: Rgb = [238, 236, 228];

  const mantaSkin: SculptMaterial = {
    base: dorsalIndigo,
    fallback: PAL_SLATE,
    spec: 0.48,
    specPower: 32,
    rim: 0.38,
    grain: 1.5,
    rgbShader: (p, n) => {
      // Creamy-white underside vs rich charcoal-indigo dorsal surface
      if (n[2] < -0.18) {
        const edgeRim = smoothstep(0.28, 0.44, Math.abs(p[1]));
        return mixRgb(bellyCream, [148, 158, 170], edgeRim * 0.35);
      }
      const ay = Math.abs(p[1]);
      // Iconic pale silver-white triangular shoulder chevrons behind the head on both wings!
      const chevX = (p[0] - (0.095 - ay * 0.38)) / 0.065;
      const chevY = (ay - 0.125) / 0.095;
      const chevron =
        ay > 0.032 && ay < 0.245 ? 1 - smoothstep(0.68, 1.05, chevX * chevX + chevY * chevY) : 0;
      let col = mixRgb(dorsalIndigo, chevronPale, chevron * 0.88);
      // Subtle pale trailing-edge shimmer
      if (p[0] < -0.11 && ay > 0.06) {
        col = mixRgb(col, [120, 138, 158], smoothstep(-0.11, -0.22, p[0]) * 0.35);
      }
      return col;
    },
  };

  const lobeMat: SculptMaterial = {
    base: [32, 42, 60],
    fallback: PAL_GLOOM,
    spec: 0.44,
    specPower: 28,
    rim: 0.34,
    grain: 1.4,
    rgbShader: (_p, n) => (n[1] * n[1] < 0.2 && n[2] < 0 ? bellyCream : [30, 40, 58]),
  };

  // Continuous sculpted diamond winged hydrofoil spanning y in [-0.46, +0.46]
  // with traveling sinusoidal wing-flap wave from root to tip!
  const spanSamples = 17; // odd so center spine (s=0) is exact
  const ringSides = 12;
  const wingRings: Vec3[][] = [];

  for (let i = 0; i < spanSamples; i++) {
    const s = (i / (spanSamples - 1)) * 2 - 1; // -1 (right tip) .. 0 (spine) .. +1 (left tip)
    const u = Math.abs(s); // 0 at centerline -> 1 at wingtip
    const y = s * 0.465;

    // Diamond planform: leading edge sweeps gently back, trailing edge sweeps strongly forward to sharp tip
    const xLead = 0.23 - u * 0.24 - u * u * 0.06;
    const xTrail = -0.25 + u * 0.14 + u * u * 0.04;
    const xCenter = (xLead + xTrail) * 0.5;
    const halfChord = Math.max(0.012, (xLead - xTrail) * 0.5);

    // Thick muscular central disc tapering smoothly to razor-sleek flexible wingtips
    const halfThick = 0.044 * Math.pow(1 - u, 1.35) + 0.005;

    // Traveling sinusoidal wing wave: wingtip lags slightly behind mid-wing for hypnotic underwater flight!
    const wingLift =
      u < 0.08 ? Math.sin(phase) * 0.008 : Math.sin(phase - u * 1.45) * flapAmp * Math.pow(u, 1.35);
    const zCenter = baseZ + wingLift;

    const ring: Vec3[] = [];
    for (let j = 0; j < ringSides; j++) {
      const a = (j * TAU) / ringSides;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const foil = ca >= 0 ? 1.0 : 0.78 + 0.22 * (1 + ca);
      const px = xCenter + halfChord * ca;
      const pz = zCenter + halfThick * sa * foil * (sa >= 0 ? 1.15 : 0.85);
      ring.push([px, y, pz]);
    }
    wingRings.push(ring);
  }

  const mesh: SculptMesh = [];
  mesh.push(...meshFromGrid(wingRings, mantaSkin, true));

  // Forward-projecting curved cephalic feeding lobes flanking the wide mouth!
  for (const side of SIDES) {
    const lobeOpen = pose === 'eat' ? 0.025 : 0;
    mesh.push(
      ...sculptTube(
        [
          [0.2, side * 0.085, baseZ + 0.004],
          [0.275, side * (0.072 + lobeOpen), baseZ - 0.004],
          [0.34, side * (0.052 + lobeOpen * 1.4), baseZ - 0.012],
          [0.375, side * (0.036 + lobeOpen * 1.5), baseZ - 0.016],
        ],
        [0.024, 0.02, 0.013, 0.007],
        lobeMat,
        7,
      ),
    );
    // Lateral eyes mounted cleanly at the base of each cephalic lobe
    addEye(mesh, [0.232, side * 0.096, baseZ + 0.01], [0.011, 0.009, 0.011], side);
  }

  // Tiny dorsal fin at the base of the tail
  mesh.push(
    ...sculptFinBlade(
      [
        { center: [-0.23, 0, baseZ + 0.022], chord: 0.05, thickness: 0.01, axis: 'vertical' },
        { center: [-0.255, 0, baseZ + 0.052], chord: 0.02, thickness: 0.005, axis: 'vertical' },
      ],
      lobeMat,
      6,
    ),
  );

  // Long graceful slender trailing whip tail
  const tailSway = Math.sin(phase - 1.2) * 0.026;
  const tailWaveZ = Math.cos(phase - 0.8) * 0.02;
  mesh.push(
    ...sculptTube(
      [
        [-0.23, 0, baseZ],
        [-0.34, tailSway * 0.4, baseZ + tailWaveZ * 0.4],
        [-0.45, tailSway * 0.85, baseZ + tailWaveZ * 0.8],
        [-0.56, tailSway * 1.25, baseZ + tailWaveZ],
      ],
      [0.018, 0.011, 0.0065, 0.0035],
      { base: [34, 42, 58], fallback: PAL_GLOOM, spec: 0.35, rim: 0.28, grain: 1 },
      6,
    ),
  );

  if (pose === 'play') {
    const t = frame / 7;
    const pitch = -Math.sin(t * Math.PI) * 0.24;
    const bank = Math.sin(t * TAU) * 0.22;
    const lift = Math.sin(t * Math.PI) * 0.07;
    return transformSculptMesh(mesh, [0, 0, baseZ], pitch, bank, lift);
  }
  return mesh;
}

export function buildMarineAnimal(
  species: MarineSpeciesKey,
  pose: AnimalPose,
  frame: number,
  variant: AnimalSpriteVariant,
): SculptMesh {
  switch (species) {
    case 'bottlenose-dolphin':
      return buildBottlenoseDolphin(pose, frame, variant);
    case 'orca':
      return buildOrca(pose, frame, variant);
    case 'great-white-shark':
      return buildGreatWhiteShark(pose, frame, variant);
    case 'manta-ray':
      return buildMantaRay(pose, frame, variant);
  }
}

void PAL_IVORY;
void PAL_FOAM;
