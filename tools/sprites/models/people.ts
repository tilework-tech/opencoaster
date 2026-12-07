import {
  beam,
  box,
  cylinder,
  mapMesh,
  material,
  PHYSICAL_Z,
  physicalToLevels,
  polygon,
  rotateZ,
  translateMesh,
} from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import { ramp, worldRamp } from '../palette';
import { BALLOON_RAMPS } from '../../../src/render/people-art';
import type { HeldPropStyle } from '../../../src/render/people-art';
import { EntertainerCostume, StaffKind } from '../../../src/sim/staff/staff-store';

type Rgb3 = readonly [number, number, number];

const SKIN = material(ramp('skin'));
const HAIR = material(ramp('wood'));
const DARK = material(ramp('gloom'));
const WHITE = material(ramp('white'));
const ORANGE = material(ramp('orange'));
const METAL = material(ramp('steel'), { finish: 'metal' });
const RED = material(ramp('red'));
const GOLD = material(ramp('yellow'));
const VISOR = material(ramp('glass'));
const REFLECTION = material(ramp('foam'));
const DENIM = material(ramp('blue'), { levelBias: -1 });
const KHAKI = material(ramp('paving'));
const BOOT = material(ramp('wood'), { levelBias: -1 });

interface Outfit {
  clothes: string;
  leggings: string;
  details: Mesh;
}

interface GuestLook {
  /** Nominal palette ramp kept on `sprite.pixels` for garment inspection & tests. */
  shirtRamp: string;
  trouserRamp: string;
  hairRamp: string;
  skinRamp: string;
  shirtRgb: Rgb3;
  collarRgb: Rgb3;
  /** Optional horizontal chest stripe color (e.g. Breton polo). */
  stripeRgb?: Rgb3;
  trouserRgb: Rgb3;
  skinRgb: Rgb3;
  hairRgb: Rgb3;
  shoeRgb: Rgb3;
  soleRgb: Rgb3;
  longHair: boolean;
  shorts: boolean;
  longSleeve: boolean;
  hatCrownRgb: Rgb3;
  hatBrimRgb: Rgb3;
  hatBadgeRgb: Rgb3;
}

/**
 * Eight distinct, natural classic theme-park guest outfits (zero duplicate clones,
 * zero harsh neon jumpsuits). Tints 0/1/2/4 preserve crimson/marigold/emerald/violet
 * identities for directional color stability verification.
 */
const GUEST_WARDROBE: readonly GuestLook[] = [
  {
    // 0: Cherry crimson park jacket + medium-indigo denim + ivory collar
    shirtRamp: 'red',
    trouserRamp: 'blue',
    hairRamp: 'wood',
    skinRamp: 'skin',
    shirtRgb: [212, 58, 54],
    collarRgb: [236, 228, 212],
    trouserRgb: [62, 96, 148],
    skinRgb: [238, 188, 154],
    hairRgb: [72, 46, 34],
    shoeRgb: [228, 226, 220],
    soleRgb: [76, 84, 102],
    longHair: false,
    shorts: false,
    longSleeve: true,
    hatCrownRgb: [206, 54, 52],
    hatBrimRgb: [52, 74, 118],
    hatBadgeRgb: [242, 206, 86],
  },
  {
    // 1: Sunlit marigold crewneck + deep navy trousers + dark bob
    shirtRamp: 'yellow',
    trouserRamp: 'glass',
    hairRamp: 'gloom',
    skinRamp: 'skin',
    shirtRgb: [234, 188, 52],
    collarRgb: [248, 232, 168],
    trouserRgb: [46, 62, 98],
    skinRgb: [216, 162, 122],
    hairRgb: [48, 34, 30],
    shoeRgb: [96, 62, 44],
    soleRgb: [52, 42, 38],
    longHair: true,
    shorts: false,
    longSleeve: true,
    hatCrownRgb: [46, 74, 128],
    hatBrimRgb: [236, 192, 62],
    hatBadgeRgb: [248, 244, 234],
  },
  {
    // 2: Classic park emerald zip-jacket + warm khaki chinos
    shirtRamp: 'green',
    trouserRamp: 'paving',
    hairRamp: 'gloom',
    skinRamp: 'animal-chestnut',
    shirtRgb: [52, 156, 88],
    collarRgb: [238, 232, 214],
    trouserRgb: [178, 154, 114],
    skinRgb: [162, 110, 76],
    hairRgb: [36, 28, 30],
    shoeRgb: [66, 52, 46],
    soleRgb: [216, 212, 204],
    longHair: false,
    shorts: false,
    longSleeve: true,
    hatCrownRgb: [48, 146, 84],
    hatBrimRgb: [174, 146, 102],
    hatBadgeRgb: [246, 226, 134],
  },
  {
    // 3: Sky-cobalt pullover hoodie + charcoal-slate trousers + blonde hair
    shirtRamp: 'blue',
    trouserRamp: 'asphalt',
    hairRamp: 'timber',
    skinRamp: 'skin',
    shirtRgb: [56, 128, 212],
    collarRgb: [224, 234, 246],
    trouserRgb: [68, 76, 90],
    skinRgb: [242, 196, 164],
    hairRgb: [204, 166, 84],
    shoeRgb: [232, 232, 228],
    soleRgb: [86, 108, 146],
    longHair: false,
    shorts: false,
    longSleeve: true,
    hatCrownRgb: [234, 190, 56],
    hatBrimRgb: [54, 116, 194],
    hatBadgeRgb: [248, 246, 238],
  },
  {
    // 4: Royal orchid-violet cardigan + dark indigo denim + auburn long hair
    shirtRamp: 'purple',
    trouserRamp: 'blue',
    hairRamp: 'brick',
    skinRamp: 'skin',
    shirtRgb: [138, 84, 196],
    collarRgb: [240, 234, 244],
    trouserRgb: [54, 76, 122],
    skinRgb: [220, 168, 130],
    hairRgb: [142, 68, 42],
    shoeRgb: [86, 54, 48],
    soleRgb: [212, 204, 196],
    longHair: true,
    shorts: false,
    longSleeve: false,
    hatCrownRgb: [136, 82, 190],
    hatBrimRgb: [234, 124, 168],
    hatBadgeRgb: [250, 236, 152],
  },
  {
    // 5: Warm ivory Breton-striped summer polo + khaki shorts
    shirtRamp: 'white',
    trouserRamp: 'paving',
    hairRamp: 'gloom',
    skinRamp: 'animal-chestnut',
    shirtRgb: [236, 230, 216],
    collarRgb: [52, 78, 124],
    stripeRgb: [56, 86, 136],
    trouserRgb: [176, 150, 108],
    skinRgb: [132, 88, 62],
    hairRgb: [32, 30, 36],
    shoeRgb: [232, 230, 224],
    soleRgb: [62, 82, 118],
    longHair: false,
    shorts: true,
    longSleeve: false,
    hatCrownRgb: [234, 228, 212],
    hatBrimRgb: [48, 76, 126],
    hatBadgeRgb: [212, 64, 58],
  },
  {
    // 6: Vibrant coral-tangerine summer tee + washed denim shorts (no monochrome jumpsuit!)
    shirtRamp: 'orange',
    trouserRamp: 'blue',
    hairRamp: 'wood',
    skinRamp: 'skin',
    shirtRgb: [232, 124, 54],
    collarRgb: [248, 228, 198],
    trouserRgb: [72, 108, 154],
    skinRgb: [228, 176, 136],
    hairRgb: [104, 62, 38],
    shoeRgb: [234, 230, 224],
    soleRgb: [198, 92, 54],
    longHair: false,
    shorts: true,
    longSleeve: false,
    hatCrownRgb: [228, 118, 52],
    hatBrimRgb: [242, 232, 212],
    hatBadgeRgb: [52, 124, 186],
  },
  {
    // 7: Mediterranean teal/turquoise windbreaker + warm sand chinos + russet hair
    shirtRamp: 'blue',
    trouserRamp: 'timber',
    hairRamp: 'timber',
    skinRamp: 'skin',
    shirtRgb: [44, 166, 172],
    collarRgb: [240, 236, 222],
    trouserRgb: [184, 162, 122],
    skinRgb: [236, 184, 148],
    hairRgb: [118, 68, 42],
    shoeRgb: [88, 60, 44],
    soleRgb: [222, 216, 206],
    longHair: true,
    shorts: false,
    longSleeve: true,
    hatCrownRgb: [44, 162, 168],
    hatBrimRgb: [242, 234, 214],
    hatBadgeRgb: [238, 186, 62],
  },
];

const BALLOON_RGBS: readonly Rgb3[] = [
  [234, 62, 56], // 0: crimson red
  [246, 204, 52], // 1: sunny yellow
  [64, 184, 92], // 2: vivid emerald
  [58, 140, 234], // 3: sky cobalt
  [154, 92, 228], // 4: royal violet
  [238, 98, 164], // 5: cotton-candy pink
  [244, 136, 48], // 6: bright tangerine
  [76, 210, 198], // 7: turquoise aqua
];

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * View-space upper-left warm-sun / cool-shadow 24-bit shading for guest figures & carried items.
 * Preserves rich miniature 3D volume (warm sunlit upper-left, cool indigo-slate lower-right)
 * while guaranteeing heading/camera rotations never flip a guest's garment hue or luminance.
 */
function guestRgbMaterial(
  rampName: string,
  baseRgb: Rgb3,
  zMin: number,
  zMax: number,
  options: {
    span?: number;
    baseLight?: number;
    centerX?: number;
    centerY?: number;
    gloss?: number;
    stripeRgb?: Rgb3;
    stripeZ0?: number;
    stripeZ1?: number;
  } = {},
): Material {
  const shades = worldRamp(ramp(rampName));
  const maxIdx = shades.length - 1;
  const span = options.span ?? 0.088;
  const baseLight = options.baseLight ?? 0.57;
  const cx = options.centerX ?? 0;
  const cy = options.centerY ?? 0;
  const gloss = options.gloss ?? 0;
  const zMinLevels = zMin * PHYSICAL_Z;
  const zRange = Math.max(0.01, (zMax - zMin) * PHYSICAL_Z);
  const sZ0 = options.stripeZ0 !== undefined ? options.stripeZ0 * PHYSICAL_Z : -1e9;
  const sZ1 = options.stripeZ1 !== undefined ? options.stripeZ1 * PHYSICAL_Z : -1e9;

  return material(ramp(rampName), {
    fixedLevel: 2,
    selfLitRgb: true,
    shader: (p) => {
      const side = Math.max(-1, Math.min(1, (p[1] - cy - (p[0] - cx)) / span));
      const height = Math.max(0, Math.min(1, (p[2] - zMinLevels) / zRange));
      const t = baseLight + side * 0.22 + (height - 0.5) * 0.2;
      const idx = Math.max(1, Math.min(maxIdx - 1, Math.round(t * maxIdx)));
      return shades[idx]!;
    },
    rgbShader: (p) => {
      const side = Math.max(-1, Math.min(1, (p[1] - cy - (p[0] - cx)) / span));
      const height = Math.max(0, Math.min(1, (p[2] - zMinLevels) / zRange));
      const useStripe = options.stripeRgb !== undefined && p[2] >= sZ0 && p[2] <= sZ1;
      const rgb = useStripe ? options.stripeRgb! : baseRgb;
      const light = baseLight + side * 0.23 + (height - 0.48) * 0.21;
      const mul = 0.62 + Math.max(0, Math.min(1, light)) * 0.54;
      const warm = Math.max(0, light - 0.58) * 24;
      const cool = Math.max(0, 0.46 - light) * 24;
      const spec =
        gloss > 0 && side > 0.28 && height > 0.56
          ? Math.pow(Math.min(1, (side - 0.28) * 1.4) * Math.min(1, (height - 0.56) * 2.1), 1.4) *
            gloss *
            95
          : 0;
      return [
        clamp255(rgb[0] * mul + warm * 0.9 - cool * 0.42 + spec),
        clamp255(rgb[1] * mul + warm * 0.68 - cool * 0.22 + spec * 0.96),
        clamp255(rgb[2] * mul - warm * 0.22 + cool * 0.72 + spec * 0.9),
      ];
    },
  });
}

function guestLook(kind: number): GuestLook {
  return GUEST_WARDROBE[((kind % 8) + 8) % 8]!;
}

function face(skin: Material, hair: Material, longHair: boolean): Mesh {
  return [
    // Neck & gently rounded chin-to-crown head silhouette
    ...cylinder(0, 0, 0.272, 0.306, 0.017, 0.022, 8, skin),
    ...cylinder(0.002, 0, 0.294, 0.326, 0.024, 0.036, 10, skin),
    ...cylinder(0, 0, 0.326, 0.368, 0.036, 0.035, 10, skin),
    ...cylinder(0, 0, 0.366, 0.386, 0.035, 0.027, 10, skin),
    // Rounded sculpted hair cap + organically tapered back/side hair volume
    ...cylinder(-0.005, 0, 0.36, 0.392, 0.039, 0.033, 10, hair),
    ...cylinder(-0.006, 0, 0.39, 0.408, 0.033, 0.019, 10, hair),
    ...box([-0.035, -0.028, 0.332], [-0.012, 0.028, 0.376], hair),
    ...(longHair
      ? [
          ...box([-0.033, -0.024, 0.296], [-0.014, 0.024, 0.336], hair),
          ...box([-0.029, -0.018, 0.276], [-0.015, 0.018, 0.3], hair),
          ...box([-0.02, -0.036, 0.298], [0.003, -0.024, 0.366], hair),
          ...box([-0.02, 0.024, 0.298], [0.003, 0.036, 0.366], hair),
        ]
      : []),
    // Subtle nose bridge and crisp eyes on front face
    ...box([0.028, -0.008, 0.322], [0.044, 0.008, 0.342], skin),
    ...box([0.025, -0.024, 0.345], [0.036, -0.013, 0.354], DARK),
    ...box([0.025, 0.013, 0.345], [0.036, 0.024, 0.354], DARK),
  ];
}

function cap(crown: Material, brim: Material): Mesh {
  return [
    ...cylinder(-0.004, 0, 0.368, 0.396, 0.043, 0.038, 10, crown),
    ...cylinder(-0.004, 0, 0.395, 0.412, 0.038, 0.023, 10, crown),
    ...cylinder(0.026, 0, 0.366, 0.377, 0.039, 0.037, 10, brim, { capBottom: true }),
  ];
}

const STAFF_OUTFITS: Record<StaffKind, Outfit> = {
  [StaffKind.Handyman]: {
    clothes: 'blue',
    leggings: 'blue',
    details: [
      ...cap(DENIM, DENIM),
      ...box([0.029, -0.028, 0.166], [0.04, 0.028, 0.22], DENIM),
      ...box([0.035, -0.028, 0.215], [0.042, 0.028, 0.224], REFLECTION),
    ],
  },
  [StaffKind.Mechanic]: {
    clothes: 'red',
    leggings: 'glass',
    details: [
      ...cap(RED, DENIM),
      ...box([0.031, -0.011, 0.137], [0.038, 0.011, 0.259], DENIM),
      ...box([0.033, -0.026, 0.213], [0.042, -0.01, 0.231], WHITE),
    ],
  },
  [StaffKind.Security]: {
    clothes: 'glass',
    leggings: 'glass',
    details: [
      ...cap(VISOR, DARK),
      ...box([0.032, -0.027, 0.214], [0.044, -0.008, 0.24], GOLD),
      ...box([-0.022, 0.026, 0.12], [0.018, 0.052, 0.168], DARK),
    ],
  },
  [StaffKind.Entertainer]: {
    clothes: 'purple',
    leggings: 'orange',
    details: [
      ...cylinder(0, 0, 0.373, 0.387, 0.056, 0.056, 8, GOLD),
      ...cylinder(-0.008, 0, 0.387, 0.453, 0.034, 0.012, 8, ORANGE),
      ...cylinder(0, 0, 0.241, 0.268, 0.052, 0.034, 9, GOLD),
      ...box([0.03, -0.036, 0.176], [0.042, 0.036, 0.199], ORANGE),
    ],
  },
  [StaffKind.Zookeeper]: {
    clothes: 'paving',
    leggings: 'wood',
    details: [
      ...cylinder(0, 0, 0.369, 0.382, 0.062, 0.059, 10, KHAKI, { capBottom: true }),
      ...cylinder(0, 0, 0.378, 0.392, 0.043, 0.041, 8, HAIR),
      ...cylinder(0, 0, 0.392, 0.425, 0.041, 0.027, 8, KHAKI),
      ...box([0.025, -0.036, 0.136], [0.039, 0.036, 0.24], KHAKI),
      ...box([0.037, -0.033, 0.151], [0.049, -0.009, 0.189], HAIR),
      ...box([0.037, 0.009, 0.151], [0.049, 0.033, 0.189], HAIR),
    ],
  },
};

function workTool(role: StaffKind, hand: Vec3): Mesh {
  const [x, y, z] = hand;
  if (role === StaffKind.Handyman) {
    const head: Vec3 = [x - 0.053, y - 0.004, 0.046];
    return [
      ...beam(head, [x + 0.041, y - 0.012, z + 0.122], 0.016, HAIR),
      ...box([head[0] - 0.03, y - 0.026, 0.023], [head[0] + 0.03, y + 0.019, 0.049], GOLD),
      ...box([head[0] - 0.031, y - 0.027, 0.049], [head[0] + 0.031, y + 0.02, 0.061], HAIR),
    ];
  }
  if (role === StaffKind.Mechanic)
    return [
      ...beam([x - 0.04, y, z - 0.046], [x + 0.042, y, z + 0.033], 0.017, METAL),
      ...beam([x + 0.028, y, z + 0.028], [x + 0.033, y, z + 0.062], 0.016, METAL),
      ...beam([x + 0.042, y, z + 0.02], [x + 0.065, y, z + 0.037], 0.016, METAL),
    ];
  return [];
}

const STRIDE = [0.056, 0.022, -0.056, -0.022] as const;

function walkingGrip(frame: number, side: number): Vec3 {
  const travel = STRIDE[frame & 3] * side;
  const lift = (frame & 1) !== 0 && travel < 0 ? 0.019 : 0;
  return [-travel * 0.92 + 0.02, side * 0.064, 0.13 + lift];
}

function guestProportions(mesh: Mesh, kind: number): Mesh {
  const k = ((kind % 8) + 8) % 8;
  const xy = 0.96 + (k % 3) * 0.04;
  const zScale = 0.96 + (k % 4) * 0.022;
  return mapMesh(mesh, ([x, y, z]) => [x * xy, y * xy, z * zScale]);
}

function walker(
  kind: number,
  frame: number,
  role?: StaffKind,
  costume?: Outfit,
  wearsShirt = false,
): Mesh {
  const outfit = costume ?? (role === undefined ? undefined : STAFF_OUTFITS[role]);
  const look = guestLook(kind);
  const stride = STRIDE[frame & 3];
  const passing = (frame & 1) !== 0;
  const isGuest = role === undefined;

  const garment = isGuest
    ? wearsShirt
      ? guestRgbMaterial('foam', [236, 232, 222], 0.11, 0.285, {
          stripeRgb: [46, 138, 178],
          stripeZ0: 0.185,
          stripeZ1: 0.225,
        })
      : guestRgbMaterial(look.shirtRamp, look.shirtRgb, 0.11, 0.285, {
          stripeRgb: look.stripeRgb,
          stripeZ0: 0.185,
          stripeZ1: 0.218,
        })
    : material(ramp(outfit?.clothes ?? look.shirtRamp));
  const collarMat = isGuest
    ? guestRgbMaterial('white', wearsShirt ? [46, 86, 146] : look.collarRgb, 0.255, 0.29, {
        baseLight: 0.6,
      })
    : garment;
  const beltMat = isGuest
    ? guestRgbMaterial('gloom', [54, 46, 44], 0.115, 0.14, { baseLight: 0.48 })
    : DARK;
  const leg = isGuest
    ? guestRgbMaterial(look.trouserRamp, look.trouserRgb, 0.03, 0.145, { baseLight: 0.54 })
    : material(ramp(outfit?.leggings ?? look.trouserRamp));
  const skin = isGuest
    ? guestRgbMaterial(look.skinRamp, look.skinRgb, 0.06, 0.38, { span: 0.09, baseLight: 0.6 })
    : SKIN;
  const hair = isGuest
    ? guestRgbMaterial(look.hairRamp, look.hairRgb, 0.27, 0.41, { span: 0.085, baseLight: 0.52 })
    : material(ramp(look.hairRamp));
  const shoeMat = isGuest
    ? guestRgbMaterial('wood', look.shoeRgb, 0, 0.04, { baseLight: 0.55 })
    : BOOT;
  const soleMat = isGuest
    ? guestRgbMaterial('asphalt', look.soleRgb, 0, 0.018, { baseLight: 0.48 })
    : DARK;
  const sleeveMat =
    isGuest && wearsShirt
      ? guestRgbMaterial('blue', [50, 96, 158], 0.16, 0.27, { baseLight: 0.56 })
      : garment;

  const mesh: Mesh = [
    // Tailored pelvis/waist base + fuller articulated torso + crisp shoulder yoke
    ...cylinder(0, 0, 0.11, 0.145, 0.041, 0.042, 10, isGuest ? leg : garment),
    ...cylinder(0, 0, 0.125, 0.228, 0.04, 0.052, 10, garment),
    ...cylinder(0, 0, 0.228, 0.28, 0.052, 0.035, 10, garment),
    ...(isGuest
      ? [
          // Crisp waist belt / hem separation and neckline collar trim
          ...cylinder(0, 0, 0.124, 0.138, 0.043, 0.043, 10, beltMat, { capTop: false }),
          ...cylinder(0, 0, 0.266, 0.284, 0.035, 0.026, 8, collarMat),
        ]
      : []),
    ...(costume ? [] : face(skin, hair, isGuest && look.longHair)),
    ...(outfit?.details ?? []),
    ...(wearsShirt
      ? [
          // Crisp coaster-park emblem on souvenir ringer tee
          ...box(
            [0.044, -0.022, 0.214],
            [0.054, 0.022, 0.246],
            guestRgbMaterial('yellow', [242, 188, 56], 0.21, 0.25, { baseLight: 0.62 }),
          ),
        ]
      : []),
  ];

  const calfMat = isGuest && look.shorts ? skin : leg;
  const forearmMat = costume ? garment : isGuest && look.longSleeve && !wearsShirt ? garment : skin;

  for (const side of [-1, 1]) {
    const y = side * 0.03;
    const travel = stride * side;
    const lift = passing && travel < 0 ? 0.02 : 0;
    const knee: Vec3 = [travel * 0.58 + 0.01, y, 0.088 + lift];
    const ankle: Vec3 = [travel, y, 0.036 + lift];
    mesh.push(
      // Sturdier articulated thigh & calf (zero stick-figure legs at 2.5x zoom!)
      ...beam([0, y, 0.136], knee, 0.036, leg),
      ...beam(knee, ankle, 0.03, calfMat),
      // Defined sneaker / shoe with contrasting sole
      ...box(
        [ankle[0] - 0.019, y - 0.018, lift + 0.011],
        [ankle[0] + 0.038, y + 0.018, 0.036 + lift],
        shoeMat,
      ),
      ...box(
        [ankle[0] - 0.02, y - 0.019, lift],
        [ankle[0] + 0.04, y + 0.019, 0.013 + lift],
        soleMat,
      ),
    );
    const carriesTool = side === -1 && (role === StaffKind.Handyman || role === StaffKind.Mechanic);
    const elbow: Vec3 = [-travel * 0.5, side * 0.06, 0.184];
    const hand: Vec3 = carriesTool ? [0.046, side * 0.062, 0.198] : walkingGrip(frame, side);
    mesh.push(
      ...beam([0, side * 0.044, 0.256], elbow, 0.036, sleeveMat),
      ...beam(elbow, hand, 0.026, forearmMat),
      ...cylinder(
        hand[0],
        hand[1],
        hand[2] - 0.011,
        hand[2] + 0.017,
        0.014,
        0.015,
        6,
        costume ? garment : skin,
      ),
    );
    if (carriesTool) mesh.push(...workTool(role, hand));
  }
  return role === undefined ? guestProportions(mesh, kind) : mesh;
}

const OUTFITS: Record<Exclude<EntertainerCostume, EntertainerCostume.Classic>, Outfit> = {
  [EntertainerCostume.Panda]: {
    clothes: 'white',
    leggings: 'gloom',
    details: [
      ...cylinder(0, 0, 0.29, 0.39, 0.047, 0.049, 8, WHITE),
      ...cylinder(0, -0.038, 0.382, 0.43, 0.019, 0.015, 6, DARK),
      ...cylinder(0, 0.038, 0.382, 0.43, 0.019, 0.015, 6, DARK),
      ...box([0.038, -0.035, 0.342], [0.049, -0.012, 0.369], DARK),
      ...box([0.038, 0.012, 0.342], [0.049, 0.035, 0.369], DARK),
      ...box([0.046, -0.012, 0.315], [0.06, 0.012, 0.337], DARK),
      ...cylinder(0, 0, 0.245, 0.278, 0.041, 0.046, 8, DARK),
    ],
  },
  [EntertainerCostume.Tiger]: {
    clothes: 'orange',
    leggings: 'orange',
    details: [
      ...cylinder(0, 0, 0.29, 0.39, 0.048, 0.046, 8, ORANGE),
      ...cylinder(0, -0.033, 0.38, 0.416, 0.016, 0.009, 6, ORANGE),
      ...cylinder(0, 0.033, 0.38, 0.416, 0.016, 0.009, 6, ORANGE),
      ...box([0.038, -0.034, 0.308], [0.058, 0.034, 0.337], WHITE),
      ...box([0.054, -0.014, 0.327], [0.062, 0.014, 0.346], DARK),
      ...cylinder(0, 0, 0.206, 0.225, 0.039, 0.04, 8, DARK),
      ...cylinder(0, 0, 0.253, 0.274, 0.043, 0.044, 8, DARK),
      ...box([0.04, -0.016, 0.36], [0.05, 0.016, 0.393], DARK),
    ],
  },
  [EntertainerCostume.Knight]: {
    clothes: 'steel',
    leggings: 'steel',
    details: [
      ...cylinder(0, 0, 0.29, 0.39, 0.045, 0.043, 8, METAL),
      ...box([0.033, -0.033, 0.344], [0.048, 0.033, 0.366], DARK),
      ...box([-0.029, -0.012, 0.383], [0.025, 0.012, 0.44], RED),
      ...box([0.041, 0.034, 0.144], [0.057, 0.087, 0.27], RED),
      ...box([0.057, 0.049, 0.173], [0.063, 0.073, 0.245], GOLD),
    ],
  },
  [EntertainerCostume.Astronaut]: {
    clothes: 'white',
    leggings: 'white',
    details: [
      ...cylinder(0, 0, 0.289, 0.328, 0.043, 0.055, 10, WHITE),
      ...cylinder(0, 0, 0.328, 0.417, 0.055, 0.045, 10, WHITE),
      ...box([0.032, -0.04, 0.328], [0.062, 0.04, 0.397], VISOR),
      ...box([0.062, -0.031, 0.369], [0.065, 0.015, 0.388], REFLECTION),
      ...box([-0.077, -0.04, 0.158], [-0.029, 0.04, 0.27], WHITE),
      ...box([0.029, -0.019, 0.211], [0.041, 0.019, 0.25], RED),
    ],
  },
  [EntertainerCostume.Pirate]: {
    clothes: 'red',
    leggings: 'glass',
    details: [
      ...cylinder(0, 0, 0.29, 0.38, 0.034, 0.034, 8, SKIN),
      ...box([0.03, -0.03, 0.34], [0.041, -0.008, 0.361], DARK),
      ...cylinder(0, 0, 0.37, 0.39, 0.055, 0.059, 6, DARK),
      ...box([-0.03, -0.059, 0.385], [0.033, 0.059, 0.426], DARK),
      ...box([0.033, -0.016, 0.39], [0.043, 0.016, 0.42], GOLD),
      ...cylinder(0, 0, 0.152, 0.186, 0.035, 0.041, 8, GOLD),
    ],
  },
};

/** Articulated theme-park people with four walking poses, oriented to a cardinal world direction. */
export function personMesh(
  kind: number,
  direction: number,
  frame: number,
  staff = false,
  wearsShirt = false,
): Mesh {
  return rotateZ(
    physicalToLevels(
      walker(kind, frame, staff ? (kind as StaffKind) : undefined, undefined, wearsShirt),
    ),
    ((direction & 3) * Math.PI) / 2,
  );
}

/** An entertainer in a themed outfit, using the same four walking poses as other staff. */
export function entertainerMesh(
  costume: EntertainerCostume,
  direction: number,
  frame: number,
): Mesh {
  if (costume === EntertainerCostume.Classic)
    return personMesh(StaffKind.Entertainer, direction, frame, true);
  const outfit = OUTFITS[costume];
  return rotateZ(
    physicalToLevels(walker(StaffKind.Entertainer, frame, StaffKind.Entertainer, outfit)),
    ((direction & 3) * Math.PI) / 2,
  );
}

/** Seated passenger with hands forward and knees bent around the seat edge. */
function seated(kind: number): Mesh {
  const look = guestLook(kind);
  const garment = guestRgbMaterial(look.shirtRamp, look.shirtRgb, 0, 0.155, {
    span: 0.08,
    stripeRgb: look.stripeRgb,
    stripeZ0: 0.06,
    stripeZ1: 0.095,
  });
  const trousers = guestRgbMaterial(look.trouserRamp, look.trouserRgb, -0.02, 0.055, {
    span: 0.09,
    baseLight: 0.54,
  });
  const hair = guestRgbMaterial(look.hairRamp, look.hairRgb, 0.2, 0.255, {
    span: 0.075,
    baseLight: 0.52,
  });
  const skin = guestRgbMaterial(look.skinRamp, look.skinRgb, 0.07, 0.225, {
    span: 0.08,
    baseLight: 0.6,
  });
  const shoe = guestRgbMaterial('wood', look.shoeRgb, -0.035, -0.005, { baseLight: 0.54 });
  const mesh: Mesh = [
    ...cylinder(-0.006, 0, 0, 0.108, 0.033, 0.038, 10, garment),
    ...cylinder(0, 0, 0.108, 0.152, 0.038, 0.028, 10, garment),
    ...cylinder(0.004, 0, 0.144, 0.218, 0.025, 0.03, 10, skin),
    ...cylinder(-0.002, 0, 0.205, 0.244, 0.033, 0.02, 10, hair),
    ...box([0.027, -0.009, 0.167], [0.043, 0.009, 0.189], skin),
  ];
  for (const side of [-1, 1]) {
    const y = side * 0.025;
    mesh.push(
      ...beam([0, y, 0.027], [0.058, y, 0.033], 0.03, trousers),
      ...beam([0.058, y, 0.033], [0.064, y, -0.014], 0.026, look.shorts ? skin : trousers),
      ...box([0.052, y - 0.013, -0.032], [0.084, y + 0.013, -0.008], shoe),
      ...beam([-0.007, side * 0.033, 0.128], [0.019, side * 0.042, 0.074], 0.026, garment),
      ...beam([0.019, side * 0.042, 0.074], [0.075, side * 0.036, 0.081], 0.022, skin),
    );
  }
  return mesh;
}

/** Small seated rider facing a cardinal world direction, tinted like the guest palette. */
export function seatedRiderMesh(kind: number, direction: number): Mesh {
  return rotateZ(physicalToLevels(seated(kind % 8)), ((direction & 3) * Math.PI) / 2);
}

/** Top of the seat planks of the path bench, in the units of `path-additions.ts`. */
const BENCH_SEAT_TOP = 0.134;

/**
 * Guest sitting on a path bench, facing +x like the walkers: back toward -x against the bench's
 * backrest, thighs along the seat, shins hanging past its front edge to the ground and hands on
 * the knees. Matches the walker's exact 24-bit wardrobe & hair for seamless continuity.
 */
function sitter(kind: number): Mesh {
  const look = guestLook(kind);
  const top = BENCH_SEAT_TOP;
  const garment = guestRgbMaterial(look.shirtRamp, look.shirtRgb, top, top + 0.138, {
    span: 0.088,
    stripeRgb: look.stripeRgb,
    stripeZ0: top + 0.05,
    stripeZ1: top + 0.08,
  });
  const collar = guestRgbMaterial('white', look.collarRgb, top + 0.12, top + 0.142, {
    baseLight: 0.6,
  });
  const trousers = guestRgbMaterial(look.trouserRamp, look.trouserRgb, 0.02, top + 0.035, {
    span: 0.09,
    baseLight: 0.54,
  });
  const skin = guestRgbMaterial(look.skinRamp, look.skinRgb, 0.02, top + 0.22, {
    span: 0.085,
    baseLight: 0.6,
  });
  const hair = guestRgbMaterial(look.hairRamp, look.hairRgb, top + 0.19, top + 0.24, {
    span: 0.08,
    baseLight: 0.52,
  });
  const shoe = guestRgbMaterial('wood', look.shoeRgb, 0, 0.028, { baseLight: 0.55 });
  const shinMat = look.shorts ? skin : trousers;
  return [
    ...cylinder(0, 0, top, top + 0.134, 0.036, 0.046, 10, garment),
    ...cylinder(0, 0, top + 0.122, top + 0.14, 0.036, 0.027, 8, collar),
    ...cylinder(0, 0, top + 0.138, top + 0.208, 0.035, 0.035, 10, skin),
    ...cylinder(-0.004, 0, top + 0.198, top + 0.236, 0.038, 0.024, 10, hair),
    ...(look.longHair
      ? [...box([-0.035, -0.028, top + 0.138], [-0.014, 0.028, top + 0.215], hair)]
      : []),
    // Thighs along seat + shins hanging cleanly to shoes
    ...box([-0.02, -0.034, top], [0.088, -0.005, top + 0.034], trousers),
    ...box([-0.02, 0.005, top], [0.088, 0.034, top + 0.034], trousers),
    ...box([0.058, -0.033, 0.022], [0.089, -0.005, top + 0.032], shinMat),
    ...box([0.058, 0.005, 0.022], [0.089, 0.033, top + 0.032], shinMat),
    ...box([0.056, -0.035, 0], [0.108, -0.003, 0.024], shoe),
    ...box([0.056, 0.003, 0], [0.108, 0.035, 0.024], shoe),
    // Relaxed arms resting down on knees
    ...box([-0.014, -0.052, top + 0.036], [0.014, -0.034, top + 0.122], garment),
    ...box([-0.014, 0.034, top + 0.036], [0.014, 0.052, top + 0.122], garment),
    ...box(
      [-0.014, -0.05, top + 0.034],
      [0.072, -0.034, top + 0.054],
      look.longSleeve ? garment : skin,
    ),
    ...box(
      [-0.014, 0.034, top + 0.034],
      [0.072, 0.05, top + 0.054],
      look.longSleeve ? garment : skin,
    ),
  ];
}

/** Guest sitting on a bench, facing a cardinal world direction, tinted like the guest palette. */
export function benchSitterMesh(kind: number, direction: number): Mesh {
  return rotateZ(physicalToLevels(sitter(kind)), ((direction & 3) * Math.PI) / 2);
}

function balloon(color: Material): Mesh {
  const x = 0.022;
  const y = -0.004;
  const stringMat = guestRgbMaterial('white', [236, 236, 232], 0, 0.35, { baseLight: 0.62 });
  return [
    // Crisp, delicate taut balloon string (not a chunky stick!)
    ...beam([0, 0, 0], [0.014, -0.016, 0.19], 0.0085, stringMat),
    ...beam([0.014, -0.016, 0.19], [x, y, 0.348], 0.0085, stringMat),
    // Sculpted glossy teardrop balloon bulb + tied knot
    ...cylinder(x, y, 0.34, 0.358, 0.013, 0.01, 8, color),
    ...cylinder(x, y, 0.355, 0.398, 0.018, 0.06, 12, color),
    ...cylinder(x, y, 0.398, 0.456, 0.06, 0.068, 12, color),
    ...cylinder(x, y, 0.456, 0.502, 0.068, 0.044, 12, color),
    ...cylinder(x, y, 0.502, 0.522, 0.044, 0.012, 12, color),
  ];
}

function hat(tint = 0): Mesh {
  const look = guestLook(tint);
  const crown = guestRgbMaterial('blue', look.hatCrownRgb, 0.365, 0.415, {
    span: 0.085,
    baseLight: 0.56,
  });
  const brim = guestRgbMaterial('blue', look.hatBrimRgb, 0.362, 0.382, {
    span: 0.085,
    baseLight: 0.52,
  });
  const badge = guestRgbMaterial('yellow', look.hatBadgeRgb, 0.38, 0.405, {
    span: 0.08,
    baseLight: 0.64,
  });
  return [...cap(crown, brim), ...box([0.028, -0.016, 0.382], [0.042, 0.016, 0.401], badge)];
}

function openUmbrella(): Mesh {
  const center: Vec3 = [0, 0.012, 0.395];
  const shaftMat = guestRgbMaterial('steel', [148, 158, 174], 0, 0.41, { baseLight: 0.58 });
  const handleMat = guestRgbMaterial('wood', [132, 82, 48], -0.02, 0.03, { baseLight: 0.52 });
  const ferruleMat = guestRgbMaterial('yellow', [218, 180, 74], 0.39, 0.42, { baseLight: 0.64 });
  const umbrella: Mesh = [
    ...beam([0, 0, 0], center, 0.013, shaftMat),
    // Classic curved wooden J-handle
    ...beam([0, 0, 0], [-0.028, 0, 0.014], 0.018, handleMat),
    ...cylinder(center[0], center[1], center[2], 0.416, 0.011, 0.007, 8, ferruleMat),
  ];
  // Classic vibrant theme-park multi-colored parasol canopy (crimson, sunlit gold, cobalt, ivory)
  const goreMaterials: readonly Material[] = [
    guestRgbMaterial('red', [218, 58, 54], 0.31, 0.4, { span: 0.22, baseLight: 0.58 }),
    guestRgbMaterial('white', [244, 238, 224], 0.31, 0.4, { span: 0.22, baseLight: 0.6 }),
    guestRgbMaterial('blue', [52, 126, 212], 0.31, 0.4, { span: 0.22, baseLight: 0.58 }),
    guestRgbMaterial('yellow', [240, 194, 54], 0.31, 0.4, { span: 0.22, baseLight: 0.6 }),
  ];
  const rimTrim = guestRgbMaterial('gloom', [48, 54, 72], 0.31, 0.34, {
    span: 0.24,
    baseLight: 0.5,
  });
  const ribs = Array.from({ length: 8 }, (_, i) => (i * Math.PI) / 4);
  const ring = (angle: number, radius: number, z: number): Vec3 => [
    center[0] + Math.cos(angle) * radius,
    center[1] + Math.sin(angle) * radius,
    z,
  ];
  ribs.forEach((angle, index) => {
    const next = angle + Math.PI / 4;
    const shoulder = ring(angle, 0.092, 0.376);
    const end = ring(angle, 0.16, 0.324);
    const color = goreMaterials[index % goreMaterials.length]!;
    umbrella.push(
      ...polygon([center, shoulder, ring(next, 0.092, 0.376)], color),
      ...polygon([shoulder, end, ring(next, 0.16, 0.324), ring(next, 0.092, 0.376)], color),
      ...beam(end, ring(next, 0.16, 0.324), 0.011, rimTrim),
    );
  });
  return umbrella;
}

function heldFood(style: HeldPropStyle): Mesh {
  const x = 0.022;
  const cupRed = guestRgbMaterial('red', [218, 52, 50], -0.03, 0.09, {
    baseLight: 0.58,
    stripeRgb: [244, 240, 232],
    stripeZ0: 0.008,
    stripeZ1: 0.024,
  });
  const creamWhite = guestRgbMaterial('white', [248, 244, 234], -0.03, 0.12, { baseLight: 0.62 });
  const strawCyan = guestRgbMaterial('foam', [88, 214, 224], 0.04, 0.11, { baseLight: 0.64 });
  const waffleTan = guestRgbMaterial('paving', [206, 154, 88], -0.035, 0.055, { baseLight: 0.58 });
  const berryPink = guestRgbMaterial('pink', [244, 138, 178], 0.04, 0.12, {
    baseLight: 0.62,
    gloss: 0.35,
  });
  const cottonLavender = guestRgbMaterial('pink', [248, 166, 206], 0.05, 0.16, {
    span: 0.1,
    baseLight: 0.64,
  });
  const fryGold = guestRgbMaterial('yellow', [246, 198, 62], 0.02, 0.1, { baseLight: 0.62 });
  const bunGold = guestRgbMaterial('orange', [224, 152, 68], -0.01, 0.06, { baseLight: 0.6 });
  const pattyBrown = guestRgbMaterial('wood', [118, 66, 42], 0.005, 0.035, { baseLight: 0.54 });
  const lettuceGreen = guestRgbMaterial('green', [84, 182, 76], 0.015, 0.038, { baseLight: 0.62 });
  const bowlBlue = guestRgbMaterial('blue', [64, 132, 198], -0.015, 0.04, { baseLight: 0.58 });
  const mapPaper = guestRgbMaterial('white', [244, 236, 214], -0.01, 0.095, { baseLight: 0.62 });
  const mapPark = guestRgbMaterial('green', [82, 156, 86], 0, 0.085, { baseLight: 0.58 });
  const mapLake = guestRgbMaterial('blue', [72, 146, 206], 0, 0.085, { baseLight: 0.58 });

  switch (style) {
    case 'drink':
      return [
        // Crisp striped park soda cup, domed lid & angled straw
        ...cylinder(x, 0, -0.022, 0.05, 0.025, 0.036, 10, cupRed),
        ...cylinder(x, 0, 0.048, 0.064, 0.038, 0.034, 10, creamWhite),
        ...beam([x, 0, 0.058], [x + 0.022, 0, 0.104], 0.011, strawCyan),
      ];
    case 'ice-cream':
      return [
        // Golden waffle cone with swirled vanilla & strawberry soft-serve + cherry
        ...cylinder(x, 0, -0.034, 0.048, 0.008, 0.029, 8, waffleTan),
        ...cylinder(x, 0, 0.045, 0.072, 0.036, 0.033, 10, creamWhite),
        ...cylinder(x, 0, 0.07, 0.096, 0.032, 0.02, 10, berryPink),
        ...cylinder(x, 0, 0.094, 0.108, 0.012, 0.006, 8, cupRed),
      ];
    case 'cotton-candy':
      return [
        // Rolled white paper cone + big fluffy pink cotton candy cloud!
        ...cylinder(x, 0, -0.036, 0.054, 0.007, 0.016, 7, creamWhite),
        ...cylinder(x, 0, 0.048, 0.088, 0.028, 0.056, 10, cottonLavender),
        ...cylinder(x, 0, 0.088, 0.132, 0.056, 0.052, 10, berryPink),
        ...cylinder(x, 0, 0.13, 0.156, 0.05, 0.022, 10, cottonLavender),
      ];
    case 'fries':
      return [
        // Scalloped red fry sleeve overflowing with golden french fries
        ...cylinder(x, 0, -0.03, 0.046, 0.026, 0.038, 6, cupRed),
        ...box([x - 0.024, -0.022, 0.042], [x + 0.016, 0.022, 0.078], fryGold),
        ...box([x - 0.012, -0.016, 0.046], [x + 0.026, 0.014, 0.094], fryGold),
      ];
    case 'popcorn':
      return [
        // Striped popcorn tub overflowing with heaped buttery popcorn
        ...cylinder(x, 0, -0.032, 0.052, 0.026, 0.04, 6, cupRed),
        ...cylinder(x, 0, 0.05, 0.078, 0.042, 0.034, 8, creamWhite),
        ...cylinder(x + 0.006, 0.008, 0.068, 0.092, 0.026, 0.014, 8, fryGold),
      ];
    case 'bowl':
      return [
        // Ceramic glazed bowl with warm broth/noodles & chopsticks
        ...cylinder(x, 0, -0.014, 0.034, 0.024, 0.052, 10, bowlBlue),
        ...cylinder(x, 0, 0.032, 0.042, 0.044, 0.042, 10, fryGold),
        ...beam([x - 0.01, -0.02, 0.038], [x + 0.044, 0.028, 0.076], 0.008, waffleTan),
      ];
    case 'map':
      return [
        // Crisp open folded cream park map with emerald lawns & blue lake markings
        ...box([x - 0.008, -0.052, 0.006], [x + 0.014, 0.052, 0.088], mapPaper),
        ...box([x + 0.01, -0.042, 0.02], [x + 0.018, 0.012, 0.074], mapPark),
        ...box([x + 0.01, 0.014, 0.026], [x + 0.018, 0.042, 0.066], mapLake),
      ];
    case 'food':
      return [
        // Crisp layered park burger: bottom bun, savory patty, green lettuce, cheese, sesame crown
        ...cylinder(x, 0, -0.012, 0.008, 0.038, 0.046, 10, bunGold),
        ...cylinder(x, 0, 0.008, 0.025, 0.047, 0.048, 10, pattyBrown),
        ...cylinder(x, 0, 0.024, 0.033, 0.051, 0.05, 10, lettuceGreen),
        ...cylinder(x, 0, 0.032, 0.054, 0.048, 0.034, 10, bunGold),
      ];
  }
}

/** Legacy three-frame sheet including the released balloon. */
export function carriedItemMesh(item: number): Mesh {
  if (item === 0) {
    const redBulb = guestRgbMaterial('red', BALLOON_RGBS[0]!, 0.47, 0.65, {
      span: 0.12,
      baseLight: 0.6,
      gloss: 0.7,
    });
    return physicalToLevels(translateMesh(balloon(redBulb), 0.024, -0.077, 0.138));
  }
  if (item === 1) return physicalToLevels(hat(0));
  return physicalToLevels(translateMesh(openUmbrella(), 0.028, 0.061, 0.135));
}

/** The item sits at the same origin as its walker; its mesh follows the hand or head. */
export function guestPropMesh(
  prop: 'balloon' | 'hat' | 'umbrella' | HeldPropStyle,
  direction: number,
  frame: number,
  tint = 0,
  offHand = false,
): Mesh {
  let mesh: Mesh;
  if (prop === 'hat') {
    mesh = guestProportions(hat(tint), tint);
  } else {
    const side = prop === 'balloon' || offHand ? -1 : 1;
    const grip = walkingGrip(frame, side);
    let shape: Mesh;
    if (prop === 'balloon') {
      const rot = (direction * Math.PI) / 2;
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      const bx = grip[0] + 0.022;
      const by = grip[1] - 0.004;
      const cx = bx * cos - by * sin;
      const cy = bx * sin + by * cos;
      const k = ((tint % 8) + 8) % 8;
      shape = balloon(
        guestRgbMaterial(BALLOON_RAMPS[k]!, BALLOON_RGBS[k]!, 0.47, 0.66, {
          span: 0.13,
          baseLight: 0.6,
          centerX: cx,
          centerY: cy,
          gloss: 0.72,
        }),
      );
    } else {
      shape = prop === 'umbrella' ? openUmbrella() : heldFood(prop);
    }
    mesh = translateMesh(shape, ...grip);
  }
  return rotateZ(physicalToLevels(mesh), (direction * Math.PI) / 2);
}
