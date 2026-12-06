import type { AnimalPose, AnimalSpriteVariant } from '../../../src/render/animal-art';
import { material } from '../mesh';
import type { Vec3 } from '../mesh';
import { ramp } from '../palette';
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

export type MarinePhase1BKey =
  'green-sea-turtle' | 'giant-pacific-octopus' | 'beluga-whale' | 'coral-reef-fish';

export const MARINE_PHASE1B_SPECIES: ReadonlySet<string> = new Set<MarinePhase1BKey>([
  'green-sea-turtle',
  'giant-pacific-octopus',
  'beluga-whale',
  'coral-reef-fish',
]);

const SIDES = [-1, 1] as const;
const TAU = Math.PI * 2;

const PAL_GREEN = material(ramp('green'));
const PAL_GOLD = material(ramp('animal-gold'));
const PAL_RED = material(ramp('red'));
const PAL_ORANGE = material(ramp('orange'));
const PAL_BLUE = material(ramp('blue'));
const PAL_YELLOW = material(ramp('yellow'));
const PAL_WHITE = material(ramp('white'));
const PAL_FOAM = material(ramp('foam'));
const PAL_IVORY = material(ramp('animal-ivory'), { levelBias: 1 });
const PAL_GLOOM = material(ramp('gloom'));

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
  axis: 'vertical' | 'horizontal';
}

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
      const foilScale = ca >= 0 ? 1.0 : 0.72 + 0.28 * (1 + ca);
      const dx = halfChord * ca;
      const dt = halfThick * sa * foilScale;
      return sec.axis === 'vertical' ? [cx + dx, cy + dt, cz] : [cx + dx, cy, cz + dt];
    });
  });
  return meshFromGrid(rings, mat, true);
}

// ============================================================================
// 1. GREEN SEA TURTLE (ID 24)
// ============================================================================
function buildGreenSeaTurtle(
  pose: AnimalPose,
  frame: number,
  variant: AnimalSpriteVariant,
): SculptMesh {
  const phase = (frame / (pose === 'sleep' ? 4 : 8)) * TAU;
  const flap =
    pose === 'walk'
      ? Math.sin(phase)
      : pose === 'play'
        ? Math.sin(phase) * 1.2
        : pose === 'stalk'
          ? Math.sin(phase * 1.4) * 1.25
          : pose === 'sleep'
            ? Math.sin(phase) * 0.25
            : Math.sin(phase) * 0.55;
  const flapCos = Math.cos(phase);
  const isJuv = variant === 'juvenile';

  const shellEmerald: Rgb = isJuv ? [48, 128, 76] : [42, 108, 68];
  const shellAmber: Rgb = isJuv ? [196, 152, 66] : [174, 126, 52];
  const shellSeam: Rgb = [32, 46, 28];
  const shellRim: Rgb = [194, 162, 86];
  const plastronCream: Rgb = [232, 220, 174];
  const skinOlive: Rgb = isJuv ? [78, 134, 82] : [72, 118, 72];
  const skinSpot: Rgb = [38, 64, 38];
  const skinCream: Rgb = [192, 206, 152];

  // Geometric emerald-amber scute carapace shader
  const carapaceMat: SculptMaterial = {
    base: shellEmerald,
    fallback: PAL_GREEN,
    spec: 0.56,
    specPower: 30,
    rim: 0.36,
    grain: 2.0,
    rgbShader: (p) => {
      // Underbelly plastron below z = 0.20
      if (p[2] < 0.195) {
        return mixRgb(plastronCream, [212, 198, 146], smoothstep(0.14, 0.195, p[2]));
      }
      // Marginal rim scutes along outer oval perimeter
      const nx = (p[0] + 0.04) / 0.31;
      const ny = p[1] / 0.245;
      const radial = Math.hypot(nx, ny);
      const n = valueNoise3(p[0] * 14, p[1] * 14, p[2] * 10, 241) * 0.08;

      if (radial > 0.82) {
        // Warm golden-olive marginal rim plates with dark notches
        const angle = Math.atan2(ny, nx);
        const marginalNotch = Math.abs(Math.sin(angle * 11));
        const rimCol = mixRgb(shellEmerald, shellRim, 0.62 + n);
        return mixRgb(shellSeam, rimCol, smoothstep(0.08, 0.28, marginalNotch));
      }

      // Central vertebral scutes (|ny| < 0.34) & lateral costal scutes
      const inCenter = Math.abs(ny) < 0.34;
      const segX = inCenter ? (nx + 1.0) * 2.4 : (nx + 0.9) * 2.15;
      const segFx = Math.abs((((segX % 1) + 1) % 1) - 0.5) * 2;
      const seamX = smoothstep(0.84, 0.98, segFx);
      const seamY =
        Math.abs(Math.abs(ny) - 0.34) < 0.055 ? 1 - Math.abs(Math.abs(ny) - 0.34) / 0.055 : 0;
      const seam = Math.max(seamX, seamY * 0.92);

      // Sunburst amber-gold center inside each emerald-olive polygonal scute
      const scuteGlow = clamp(1 - segFx * 0.72 + n * 1.4, 0, 1);
      let col = mixRgb(shellEmerald, shellAmber, scuteGlow * 0.68);
      // Warm dorsal ridge glint
      col = mixRgb(col, [214, 174, 88], smoothstep(0.32, 0.4, p[2]) * 0.32);
      return mixRgb(col, shellSeam, seam * 0.82);
    },
  };

  const skinMat: SculptMaterial = {
    base: skinOlive,
    fallback: PAL_GREEN,
    spec: 0.34,
    specPower: 22,
    rim: 0.28,
    grain: 2.2,
    rgbShader: (p) => {
      const spot = valueNoise3(p[0] * 26, p[1] * 26, p[2] * 26, 247);
      const belly = smoothstep(0.22, 0.14, p[2]);
      let col = mixRgb(skinOlive, skinSpot, smoothstep(0.56, 0.76, spot) * 0.68);
      col = mixRgb(col, skinCream, belly * 0.65);
      // Warm amber-olive edging along leading flipper margin
      if (Math.abs(p[1]) > 0.22 && p[0] > -0.02) {
        col = mixRgb(col, shellRim, smoothstep(0.02, 0.14, p[0]) * 0.38);
      }
      return col;
    },
  };

  const mesh: SculptMesh = [];

  // 1. Sculpted domed oval carapace + flat plastron
  const shellStations: LoftStation[] = [
    { center: [-0.36, 0, 0.2], ry: 0.03, rzTop: 0.025, rzBot: 0.015 },
    { center: [-0.32, 0, 0.21], ry: 0.11, rzTop: 0.068, rzBot: 0.032 },
    { center: [-0.23, 0, 0.22], ry: 0.195, rzTop: 0.125, rzBot: 0.052 },
    { center: [-0.1, 0, 0.225], ry: 0.245, rzTop: 0.165, rzBot: 0.062 },
    { center: [0.04, 0, 0.225], ry: 0.25, rzTop: 0.172, rzBot: 0.062 },
    { center: [0.16, 0, 0.22], ry: 0.21, rzTop: 0.135, rzBot: 0.052 },
    { center: [0.24, 0, 0.215], ry: 0.14, rzTop: 0.085, rzBot: 0.04 },
    { center: [0.275, 0, 0.21], ry: 0.07, rzTop: 0.042, rzBot: 0.028 },
  ];
  mesh.push(...sculptTorsoLoft(shellStations, carapaceMat, 16, 0.025, 0.025));

  // Subtle dorsal keel ridge plates along top center of carapace
  for (const kx of [-0.14, -0.01, 0.11]) {
    mesh.push(...sculptEllipsoid([kx, 0, 0.378], [0.068, 0.045, 0.022], carapaceMat, 5, 8));
  }

  // 2. Expressive neck & sea-turtle head (lifts proudly in play / surface breathing!)
  const headLift = pose === 'play' ? 0.085 : pose === 'eat' ? -0.045 : flap * 0.014;
  const headReach = pose === 'sleep' ? -0.04 : 0;
  mesh.push(
    ...sculptTube(
      [
        [0.22, 0, 0.22],
        [0.29 + headReach * 0.5, 0, 0.235 + headLift * 0.55],
        [0.355 + headReach, 0, 0.25 + headLift],
      ],
      [0.056, 0.052, 0.048],
      skinMat,
      10,
    ),
  );
  const hx = 0.39 + headReach;
  const hz = 0.26 + headLift;
  mesh.push(
    ...sculptEllipsoid([hx, 0, hz], [0.082, 0.056, 0.054], skinMat, 8, 12),
    // Gentle rounded turtle snout & subtle herbivore beak
    ...sculptEllipsoid([hx + 0.055, 0, hz - 0.008], [0.042, 0.036, 0.034], skinMat, 6, 10),
  );
  for (const side of SIDES) {
    addEye(mesh, [hx + 0.024, side * 0.044, hz + 0.016], [0.016, 0.013, 0.016], side);
  }

  // 3. Long sweeping wing-like fore-flippers (figure-eight underwater flight!)
  for (const side of SIDES) {
    const zTip = 0.2 + flap * 0.135;
    const zMid = 0.21 + flap * 0.065;
    const sweepFwd = flapCos * 0.045;
    mesh.push(
      ...sculptFinBlade(
        [
          { center: [0.16, side * 0.15, 0.2], chord: 0.115, thickness: 0.04, axis: 'horizontal' },
          {
            center: [0.18 + sweepFwd * 0.5, side * 0.27, zMid],
            chord: 0.118,
            thickness: 0.032,
            axis: 'horizontal',
          },
          {
            center: [0.12 + sweepFwd, side * 0.4, (zMid + zTip) * 0.5],
            chord: 0.092,
            thickness: 0.024,
            axis: 'horizontal',
          },
          {
            center: [0.01 + sweepFwd * 0.7, side * 0.48, zTip],
            chord: 0.048,
            thickness: 0.015,
            axis: 'horizontal',
          },
        ],
        skinMat,
        10,
      ),
    );
  }

  // 4. Compact steering hind flippers & short tail
  for (const side of SIDES) {
    const hindWave = -flap * 0.028 * side;
    mesh.push(
      ...sculptFinBlade(
        [
          {
            center: [-0.26, side * 0.11, 0.195],
            chord: 0.078,
            thickness: 0.028,
            axis: 'horizontal',
          },
          {
            center: [-0.36, side * 0.185, 0.185 + hindWave],
            chord: 0.088,
            thickness: 0.022,
            axis: 'horizontal',
          },
          {
            center: [-0.44, side * 0.21, 0.18 + hindWave * 1.2],
            chord: 0.052,
            thickness: 0.014,
            axis: 'horizontal',
          },
        ],
        skinMat,
        8,
      ),
    );
  }
  mesh.push(...sculptEllipsoid([-0.37, 0, 0.19], [0.042, 0.022, 0.018], skinMat, 5, 8));

  const pitch =
    pose === 'play' ? -0.32 - 0.06 * Math.sin(phase) : pose === 'eat' ? 0.22 : -0.05 * flap;
  const liftZ = pose === 'play' ? 0.05 : 0.015 * flap;
  return transformSculptMesh(mesh, [0, 0, 0.24], pitch, flap * 0.06, liftZ);
}

// ============================================================================
// 2. GIANT PACIFIC OCTOPUS (ID 25)
// ============================================================================
function buildGiantPacificOctopus(
  pose: AnimalPose,
  frame: number,
  variant: AnimalSpriteVariant,
): SculptMesh {
  const phase = (frame / (pose === 'sleep' ? 4 : 8)) * TAU;
  const pulse = Math.sin(phase);
  const isJuv = variant === 'juvenile';
  const isPlay = pose === 'play';
  const isStalk = pose === 'stalk';

  // Rich coral-crimson & vermilion mantle; shifts luminous coral-orange during play!
  const mantleMain: Rgb = isPlay
    ? [236, 78, 52]
    : isJuv
      ? [218, 92, 74]
      : pose === 'sleep'
        ? [154, 48, 46]
        : [204, 62, 52];
  const mantleHighlight: Rgb = isPlay ? [254, 148, 82] : [240, 114, 86];
  const mantleDeep: Rgb = [122, 28, 34];
  const suckerCream: Rgb = [246, 232, 208];
  const eyeAmber: Rgb = [238, 174, 42];

  const mantleMat: SculptMaterial = {
    base: mantleMain,
    fallback: PAL_RED,
    spec: 0.58,
    specPower: 28,
    rim: 0.4,
    grain: 2.2,
    rgbShader: (p) => {
      const mottle = valueNoise3(p[0] * 18, p[1] * 18, p[2] * 18, 251);
      const papilla = valueNoise3(p[0] * 34, p[1] * 34, p[2] * 34, 259);
      let col = mixRgb(mantleDeep, mantleMain, smoothstep(0.24, 0.62, mottle));
      col = mixRgb(col, mantleHighlight, smoothstep(0.62, 0.85, papilla) * 0.58);
      if (isPlay) {
        // Shimmering chromatophore play ripple across mantle!
        const wave = 0.5 + 0.5 * Math.sin(p[0] * 24 + phase * 2);
        col = mixRgb(col, [255, 178, 92], wave * 0.28);
      }
      return col;
    },
  };

  const tentacleMat: SculptMaterial = {
    base: mantleMain,
    fallback: PAL_RED,
    spec: 0.48,
    specPower: 26,
    rim: 0.34,
    grain: 1.8,
    rgbShader: (p) => {
      // Pale creamy circular suckers lining the underside of every curling arm!
      const under = smoothstep(0.24, 0.11, p[2]);
      const suckerDot = Math.sin(p[0] * 62) * Math.sin(p[1] * 62);
      const mottle = valueNoise3(p[0] * 16, p[1] * 16, p[2] * 16, 263);
      let col = mixRgb(mantleDeep, mantleMain, 0.35 + mottle * 0.65);
      col = mixRgb(col, suckerCream, under * (0.48 + 0.42 * smoothstep(0.1, 0.65, suckerDot)));
      return col;
    },
  };

  const amberEyeMat: SculptMaterial = {
    base: eyeAmber,
    fallback: PAL_GOLD,
    spec: 0.85,
    specPower: 42,
    rim: 0.25,
    grain: 0,
    rgbShader: (p) => {
      // Characteristic horizontal octopus slit pupil across golden-amber iris
      const slit = Math.abs((p[2] - 0.31) * 18);
      return slit < 0.16 ? [18, 16, 22] : eyeAmber;
    },
  };

  const mesh: SculptMesh = [];

  // 1. Voluminous bulbous pear-shaped sculpted mantle (tilted back gracefully)
  const mantleStretch = isStalk ? 1.15 : 1 + pulse * 0.04;
  const mantleStations: LoftStation[] = [
    { center: [-0.28 * mantleStretch, 0, 0.44], ry: 0.04, rzTop: 0.035, rzBot: 0.035 },
    { center: [-0.22 * mantleStretch, 0, 0.45], ry: 0.13, rzTop: 0.11, rzBot: 0.095 },
    { center: [-0.11 * mantleStretch, 0, 0.44], ry: 0.168, rzTop: 0.145, rzBot: 0.118 },
    { center: [0.02, 0, 0.39], ry: 0.155, rzTop: 0.132, rzBot: 0.112 },
    { center: [0.12, 0, 0.33], ry: 0.125, rzTop: 0.095, rzBot: 0.092 },
    { center: [0.18, 0, 0.27], ry: 0.095, rzTop: 0.068, rzBot: 0.068 },
  ];
  mesh.push(...sculptTorsoLoft(mantleStations, mantleMat, 16, 0.03, 0.035));

  // Mantle siphon funnel tube tucked neatly beneath right brow
  mesh.push(
    ...sculptTube(
      [
        [0.04, 0.09, 0.28],
        [-0.04, 0.14, 0.265],
        [-0.09, 0.165, 0.255],
      ],
      [0.036, 0.03, 0.024],
      mantleMat,
      8,
    ),
  );

  // Prominent brow ridges & large golden-amber expressive eyes
  for (const side of SIDES) {
    mesh.push(
      ...sculptEllipsoid([0.11, side * 0.095, 0.345], [0.055, 0.042, 0.036], mantleMat, 6, 10),
      ...sculptEllipsoid([0.125, side * 0.115, 0.312], [0.034, 0.026, 0.032], amberEyeMat, 6, 10),
      ...sculptEllipsoid([0.142, side * 0.132, 0.326], [0.011, 0.009, 0.011], EYE_GLINT, 3, 6),
    );
  }

  // Sculpted oral web bell uniting the 8 arms
  mesh.push(...sculptEllipsoid([0.08, 0, 0.22], [0.16, 0.16, 0.07], mantleMat, 7, 12));

  // 2. All 8 curving undulating sculpted tentacles with curled tips!
  for (let arm = 0; arm < 8; arm++) {
    const baseAngle = ((arm + 0.5) / 8) * TAU;
    const armPhase = phase + arm * 0.85;
    const spread = isPlay ? 0.44 : pose === 'sleep' ? 0.24 : isStalk ? 0.18 : 0.36;
    const pts: Vec3[] = [];
    const radii: number[] = [];
    const segs = 8;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const r = 0.075 + t * spread;
      const swirl = Math.sin(armPhase - t * 3.1) * (0.045 + t * 0.085);
      let px: number;
      let py: number;
      let pz: number;
      if (isStalk) {
        // Streamlined trailing jet-propulsion ribbon behind the mantle
        const trailAngle = (arm - 3.5) * 0.24;
        px = 0.12 - t * 0.58;
        py = Math.sin(trailAngle) * (0.09 + t * 0.16) + Math.sin(armPhase - t * 4) * 0.035 * t;
        pz = 0.24 - t * 0.06 + Math.cos(armPhase - t * 3.2) * 0.045 * t;
      } else {
        const a = baseAngle + swirl * 0.9;
        px = 0.08 + Math.cos(a) * r;
        py = Math.sin(a) * r;
        // Billowing parasol arch in play; curling tips lifting gracefully
        const arch = isPlay
          ? Math.sin(t * Math.PI) * 0.12 + Math.pow(t, 2.2) * 0.14
          : Math.sin(armPhase - t * 2.6) * 0.055 * t + Math.pow(t, 2.5) * 0.07;
        pz = 0.21 - t * (pose === 'sleep' ? 0.09 : 0.07) + arch;
      }
      pts.push([px, py, Math.max(0.05, pz)]);
      radii.push(lerp(0.044, 0.009, Math.pow(t, 0.78)));
    }
    mesh.push(...sculptTube(pts, radii, tentacleMat, 8));
  }

  const liftZ = isPlay ? 0.09 + pulse * 0.03 : pulse * 0.022;
  const pitch = isStalk ? 0.16 : isPlay ? -0.18 : 0.04 * pulse;
  return transformSculptMesh(mesh, [0, 0, 0.3], pitch, pulse * 0.05, liftZ);
}

// ============================================================================
// 3. BELUGA WHALE (ID 26)
// ============================================================================
function buildBelugaWhale(
  pose: AnimalPose,
  frame: number,
  variant: AnimalSpriteVariant,
): SculptMesh {
  const phase = (frame / (pose === 'sleep' ? 4 : 8)) * TAU;
  const swimWave =
    pose === 'walk'
      ? Math.sin(phase)
      : pose === 'play'
        ? Math.sin(phase) * 1.15
        : pose === 'sleep'
          ? Math.sin(phase) * 0.35
          : Math.sin(phase) * 0.55;
  const isJuv = variant === 'juvenile';

  // Beloved creamy-pearl arctic white with warm sunlit ivory top & cool glacier-blue shadow shading!
  const pearlTop: Rgb = isJuv ? [184, 198, 214] : [250, 248, 238];
  const pearlMid: Rgb = isJuv ? [154, 172, 192] : [232, 238, 246];
  const glacierShadow: Rgb = isJuv ? [116, 136, 158] : [188, 214, 236];
  const ridgeTint: Rgb = isJuv ? [132, 148, 168] : [214, 224, 236];
  const smileLine: Rgb = [96, 114, 134];

  const belugaSkin: SculptMaterial = {
    base: pearlMid,
    fallback: PAL_WHITE,
    spec: 0.64,
    specPower: 36,
    rim: 0.44,
    grain: 1.2,
    rgbShader: (p) => {
      const n = valueNoise3(p[0] * 10, p[1] * 10, p[2] * 10, 267) * 0.035;
      const topBlend = smoothstep(0.18, 0.36, p[2] + n);
      const lowBlend = smoothstep(0.22, 0.08, p[2] + n);
      let col = mixRgb(pearlMid, pearlTop, topBlend);
      col = mixRgb(col, glacierShadow, lowBlend * 0.85);
      // Gentle dark smiling mouth contour along the short rostrum
      if (
        p[0] > 0.33 &&
        Math.abs(p[1]) < 0.075 &&
        Math.abs(p[2] - (0.195 + (p[0] - 0.33) * 0.12)) < 0.011
      ) {
        col = mixRgb(col, smileLine, 0.65);
      }
      // Subtle pearlescent dorsal ridge highlight
      if (p[0] > -0.18 && p[0] < 0.08 && Math.abs(p[1]) < 0.025 && p[2] > 0.35) {
        col = mixRgb(col, ridgeTint, 0.45);
      }
      return col;
    },
  };

  const finMat: SculptMaterial = {
    base: pearlMid,
    fallback: PAL_IVORY,
    spec: 0.56,
    specPower: 30,
    rim: 0.38,
    grain: 1.2,
    rgbShader: (p) => mixRgb(glacierShadow, pearlTop, smoothstep(0.12, 0.32, p[2])),
  };

  const bubbleMat: SculptMaterial = {
    base: [220, 248, 255],
    fallback: PAL_FOAM,
    spec: 0.92,
    specPower: 52,
    rim: 0.65,
    grain: 0,
    rgbShader: (p) => mixRgb([148, 224, 248], [250, 254, 255], smoothstep(0.2, 0.55, p[2])),
  };

  const tailBeat = swimWave * 0.068;
  const headNod = pose === 'play' ? 0.025 : Math.sin(phase * 0.5) * 0.014;
  const mesh: SculptMesh = [];

  // 1. Plump sculpted beluga torso with subtle flexible neck & tapered peduncle
  const bodyStations: LoftStation[] = [
    { center: [-0.44, 0, 0.22 + tailBeat * 1.35], ry: 0.022, rzTop: 0.022, rzBot: 0.022 },
    { center: [-0.34, 0, 0.225 + tailBeat * 0.9], ry: 0.044, rzTop: 0.052, rzBot: 0.046 },
    { center: [-0.22, 0, 0.235 + tailBeat * 0.42], ry: 0.09, rzTop: 0.098, rzBot: 0.082 },
    { center: [-0.06, 0, 0.245 + tailBeat * 0.1], ry: 0.148, rzTop: 0.142, rzBot: 0.125 },
    { center: [0.1, 0, 0.245], ry: 0.16, rzTop: 0.146, rzBot: 0.132 },
    { center: [0.22, 0, 0.24 + headNod * 0.5], ry: 0.128, rzTop: 0.118, rzBot: 0.106 }, // Subtle flexible neck crease!
    { center: [0.31, 0, 0.245 + headNod], ry: 0.112, rzTop: 0.122, rzBot: 0.088 },
    { center: [0.39, 0, 0.215 + headNod], ry: 0.068, rzTop: 0.06, rzBot: 0.052 },
    { center: [0.445, 0, 0.2 + headNod], ry: 0.038, rzTop: 0.028, rzBot: 0.025 }, // Short smiling rostrum!
  ];
  mesh.push(...sculptTorsoLoft(bodyStations, belugaSkin, 18, 0.025, 0.02));

  // 2. Signature rounded bulbous MELON forehead!
  mesh.push(
    ...sculptEllipsoid([0.335, 0, 0.295 + headNod], [0.118, 0.102, 0.105], belugaSkin, 10, 14),
    // Cheerful upturned lower jaw / smile chin
    ...sculptEllipsoid([0.415, 0, 0.188 + headNod], [0.056, 0.048, 0.03], belugaSkin, 6, 10),
  );

  // Expressive dark eyes tucked nicely beneath the melon
  for (const side of SIDES) {
    addEye(mesh, [0.335, side * 0.096, 0.228 + headNod], [0.015, 0.012, 0.015], side);
  }

  // 3. Authentic low notched dorsal ridge (no tall dorsal fin!)
  mesh.push(
    ...sculptFinBlade(
      [
        { center: [-0.05, 0, 0.365], chord: 0.22, thickness: 0.036, axis: 'vertical' },
        { center: [-0.07, 0, 0.392], chord: 0.14, thickness: 0.022, axis: 'vertical' },
        { center: [-0.09, 0, 0.402], chord: 0.06, thickness: 0.012, axis: 'vertical' },
      ],
      finMat,
      8,
    ),
  );

  // 4. Broad rounded paddle pectoral flippers (slightly upturned tips!)
  for (const side of SIDES) {
    const fz = 0.155 + swimWave * 0.02;
    mesh.push(
      ...sculptFinBlade(
        [
          {
            center: [0.14, side * 0.125, 0.175],
            chord: 0.135,
            thickness: 0.042,
            axis: 'horizontal',
          },
          { center: [0.1, side * 0.225, fz], chord: 0.138, thickness: 0.03, axis: 'horizontal' },
          {
            center: [0.05, side * 0.295, fz + 0.012],
            chord: 0.098,
            thickness: 0.02,
            axis: 'horizontal',
          },
          {
            center: [0.02, side * 0.325, fz + 0.024],
            chord: 0.05,
            thickness: 0.012,
            axis: 'horizontal',
          },
        ],
        finMat,
        10,
      ),
    );
  }

  // 5. Wide notched graceful horizontal tail flukes
  const flukeZ = 0.22 + tailBeat * 1.45;
  for (const side of SIDES) {
    mesh.push(
      ...sculptFinBlade(
        [
          {
            center: [-0.42, side * 0.015, flukeZ],
            chord: 0.12,
            thickness: 0.028,
            axis: 'horizontal',
          },
          {
            center: [-0.46, side * 0.12, flukeZ - tailBeat * 0.12],
            chord: 0.132,
            thickness: 0.02,
            axis: 'horizontal',
          },
          {
            center: [-0.52, side * 0.23, flukeZ - tailBeat * 0.2],
            chord: 0.068,
            thickness: 0.012,
            axis: 'horizontal',
          },
        ],
        finMat,
        8,
      ),
    );
  }

  // 6. Joyful bubble-ring halo blown right in front of the melon during play / breach!
  if (pose === 'play') {
    const ringDist = 0.56 + 0.05 * Math.sin(phase);
    const ringR = 0.085 + 0.015 * Math.cos(phase);
    const ringZ = 0.28 + 0.05 * Math.sin(phase);
    for (let b = 0; b < 10; b++) {
      const a = (b / 10) * TAU + phase * 0.5;
      const bx = ringDist + Math.cos(a * 2) * 0.012;
      const by = Math.cos(a) * ringR;
      const bz = ringZ + Math.sin(a) * ringR;
      const br = 0.02 + (b % 2) * 0.006;
      mesh.push(...sculptEllipsoid([bx, by, bz], [br, br, br], bubbleMat, 4, 6));
    }
  }

  const pitch =
    pose === 'play' ? -0.44 + Math.sin(phase) * 0.16 : pose === 'eat' ? 0.24 : -swimWave * 0.08;
  const liftZ = pose === 'play' ? 0.12 + 0.04 * Math.sin(phase) : swimWave * 0.016;
  return transformSculptMesh(mesh, [0, 0, 0.24], pitch, pose === 'play' ? 0.14 : 0, liftZ);
}

// ============================================================================
// 4. TROPICAL CORAL REEF FISH SCHOOL (ID 27)
// ============================================================================
type ReefFishKind = 'clown' | 'tang' | 'butterfly';

function addReefFish(
  mesh: SculptMesh,
  kind: ReefFishKind,
  pos: Vec3,
  scale: number,
  wag: number,
  pitch: number,
): void {
  const [cx, cy, cz] = pos;
  const bodyLen = 0.095 * scale;
  const bodyThick = 0.028 * scale;
  const bodyH = (kind === 'butterfly' ? 0.068 : 0.052) * scale;

  const fishMat: SculptMaterial =
    kind === 'clown'
      ? {
          base: [248, 118, 22],
          fallback: PAL_ORANGE,
          spec: 0.65,
          specPower: 34,
          rim: 0.42,
          grain: 0.8,
          rgbShader: (p) => {
            const lx = (p[0] - cx) / bodyLen;
            // Iconic 3 pure-white vertical clownfish bands edged with crisp jet-black trim!
            const bandA = Math.abs(lx - 0.34);
            const bandB = Math.abs(lx + 0.12);
            const bandC = Math.abs(lx + 0.68);
            const minBand = Math.min(bandA, bandB, bandC);
            if (minBand < 0.12) return [254, 252, 248];
            if (minBand < 0.185) return [22, 20, 28];
            return mixRgb([246, 108, 18], [255, 166, 48], smoothstep(-0.04, 0.05, p[2] - cz));
          },
        }
      : kind === 'tang'
        ? {
            base: [26, 98, 232],
            fallback: PAL_BLUE,
            spec: 0.7,
            specPower: 38,
            rim: 0.46,
            grain: 0.6,
            rgbShader: (p) => {
              const lx = (p[0] - cx) / bodyLen;
              const lz = (p[2] - cz) / bodyH;
              // Electric royal-blue body with signature jet-black palette swoosh & sunny yellow tail
              if (lx < -0.68) return [252, 218, 36];
              if (lx > -0.45 && lx < 0.45 && lz > -0.05 && lz < 0.68) {
                const oval = ((lx - 0.02) / 0.44) ** 2 + ((lz - 0.34) / 0.34) ** 2;
                if (oval < 0.92 && oval > 0.24) return [18, 22, 34];
              }
              return mixRgb([20, 74, 206], [48, 136, 252], smoothstep(-0.6, 0.8, lz));
            },
          }
        : {
            base: [250, 210, 38],
            fallback: PAL_YELLOW,
            spec: 0.66,
            specPower: 34,
            rim: 0.44,
            grain: 0.6,
            rgbShader: (p) => {
              const lx = (p[0] - cx) / bodyLen;
              const lz = (p[2] - cz) / bodyH;
              // Sunlit golden butterflyfish with dramatic black eye-mask bar & black ocellus tail-spot
              if (Math.abs(lx - 0.56) < 0.16) return [22, 20, 26];
              if (Math.hypot(lx + 0.52, lz - 0.22) < 0.22) return [24, 22, 30];
              if (lx > 0.22 && lz < 0.15) return [252, 248, 232];
              return mixRgb([238, 184, 24], [255, 234, 86], smoothstep(-0.5, 0.8, lz));
            },
          };

  const tailMat: SculptMaterial =
    kind === 'tang'
      ? { base: [252, 218, 36], fallback: PAL_YELLOW, spec: 0.62, specPower: 32, rim: 0.42 }
      : fishMat;

  const fish: SculptMesh = [];
  // Plump sculpted oval reef fish body
  fish.push(...sculptEllipsoid([cx, cy, cz], [bodyLen, bodyThick, bodyH], fishMat, 6, 10));
  // Dorsal fin crest
  fish.push(
    ...sculptFinBlade(
      [
        {
          center: [cx - bodyLen * 0.1, cy, cz + bodyH * 0.68],
          chord: bodyLen * 1.05,
          thickness: 0.012 * scale,
          axis: 'vertical',
        },
        {
          center: [cx - bodyLen * 0.22, cy, cz + bodyH * 1.24],
          chord: bodyLen * 0.62,
          thickness: 0.008 * scale,
          axis: 'vertical',
        },
      ],
      fishMat,
      6,
    ),
  );
  // Wagging caudal tail fin
  fish.push(
    ...sculptFinBlade(
      [
        {
          center: [cx - bodyLen * 0.88, cy, cz],
          chord: 0.032 * scale,
          thickness: 0.014 * scale,
          axis: 'vertical',
        },
        {
          center: [cx - bodyLen * 1.48, cy + wag * 0.036 * scale, cz + 0.036 * scale],
          chord: 0.026 * scale,
          thickness: 0.008 * scale,
          axis: 'vertical',
        },
      ],
      tailMat,
      6,
    ),
    ...sculptFinBlade(
      [
        {
          center: [cx - bodyLen * 0.88, cy, cz],
          chord: 0.032 * scale,
          thickness: 0.014 * scale,
          axis: 'vertical',
        },
        {
          center: [cx - bodyLen * 1.48, cy + wag * 0.036 * scale, cz - 0.034 * scale],
          chord: 0.026 * scale,
          thickness: 0.008 * scale,
          axis: 'vertical',
        },
      ],
      tailMat,
      6,
    ),
  );
  // Crisp tiny glossy eyes on both sides
  for (const side of SIDES) {
    addEye(
      fish,
      [cx + bodyLen * 0.56, cy + side * bodyThick * 0.82, cz + bodyH * 0.18],
      [0.011 * scale, 0.009 * scale, 0.011 * scale],
      side,
    );
  }
  mesh.push(...transformSculptMesh(fish, pos, pitch, wag * 0.12, 0));
}

interface SchoolSlot {
  kind: ReefFishKind;
  x: number;
  y: number;
  z: number;
  scale: number;
  phaseOffset: number;
}

const SCHOOL_SLOTS: readonly SchoolSlot[] = [
  // Front diamond vanguard
  { kind: 'tang', x: 0.24, y: 0.01, z: 0.34, scale: 1.08, phaseOffset: 0.0 },
  { kind: 'clown', x: 0.14, y: -0.15, z: 0.27, scale: 0.96, phaseOffset: 0.7 },
  { kind: 'butterfly', x: 0.12, y: 0.16, z: 0.42, scale: 1.0, phaseOffset: 1.4 },
  // Center vibrant core
  { kind: 'clown', x: 0.01, y: 0.04, z: 0.22, scale: 1.02, phaseOffset: 2.1 },
  { kind: 'butterfly', x: -0.02, y: -0.17, z: 0.45, scale: 0.94, phaseOffset: 2.8 },
  { kind: 'tang', x: -0.05, y: 0.18, z: 0.29, scale: 1.05, phaseOffset: 3.5 },
  // Trailing shimmering swirl tail
  { kind: 'butterfly', x: -0.16, y: -0.04, z: 0.36, scale: 0.98, phaseOffset: 4.2 },
  { kind: 'tang', x: -0.22, y: -0.14, z: 0.23, scale: 0.92, phaseOffset: 4.9 },
  { kind: 'clown', x: -0.24, y: 0.13, z: 0.41, scale: 0.95, phaseOffset: 5.6 },
];

function buildCoralReefFishSchool(
  pose: AnimalPose,
  frame: number,
  variant: AnimalSpriteVariant,
): SculptMesh {
  const phase = (frame / (pose === 'sleep' ? 4 : 8)) * TAU;
  const isJuv = variant === 'juvenile';
  const isPlay = pose === 'play';
  const slots = isJuv ? SCHOOL_SLOTS.slice(0, 6) : SCHOOL_SLOTS;
  const mesh: SculptMesh = [];

  for (const slot of slots) {
    const a = phase + slot.phaseOffset;
    const swirlR = isPlay ? 0.055 : pose === 'sleep' ? 0.012 : 0.028;
    const ox = Math.cos(a) * swirlR;
    const oy = Math.sin(a) * swirlR * (isPlay ? 1.4 : 1.0);
    const oz =
      Math.sin(a * 1.5) * (isPlay ? 0.055 : 0.028) + (isPlay ? 0.05 : pose === 'eat' ? -0.04 : 0);
    const wag = Math.sin(phase * 2 + slot.phaseOffset);
    const pitch = isPlay ? -0.18 - Math.cos(a) * 0.14 : pose === 'eat' ? 0.16 : -Math.cos(a) * 0.06;
    addReefFish(
      mesh,
      slot.kind,
      [slot.x + ox, slot.y + oy, Math.max(0.14, slot.z + oz)],
      slot.scale * (isJuv ? 0.9 : 1.0),
      wag,
      pitch,
    );
  }

  return mesh;
}

export function buildMarinePhase1BAnimal(
  species: MarinePhase1BKey,
  pose: AnimalPose,
  frame: number,
  variant: AnimalSpriteVariant,
): SculptMesh {
  switch (species) {
    case 'green-sea-turtle':
      return buildGreenSeaTurtle(pose, frame, variant);
    case 'giant-pacific-octopus':
      return buildGiantPacificOctopus(pose, frame, variant);
    case 'beluga-whale':
      return buildBelugaWhale(pose, frame, variant);
    case 'coral-reef-fish':
      return buildCoralReefFishSchool(pose, frame, variant);
  }
}
