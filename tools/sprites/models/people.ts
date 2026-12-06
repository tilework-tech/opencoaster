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

const SKIN = material(ramp('skin'));
const HAIR = material(ramp('wood'));
const GUEST_CLOTHES = [
  'red',
  'yellow',
  'green',
  'blue',
  'purple',
  'white',
  'orange',
  'blue',
] as const;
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

const GUEST_HAIR = ['wood', 'gloom', 'timber', 'wood', 'steel', 'gloom', 'brick', 'timber'];
const GUEST_TROUSERS = ['steel', 'glass', 'paving', 'asphalt', 'blue', 'glass', 'wood', 'steel'];

function face(skin: Material, hair: Material, longHair: boolean): Mesh {
  return [
    ...cylinder(0, 0, 0.269, 0.308, 0.016, 0.02, 6, skin),
    ...cylinder(0.003, 0, 0.29, 0.318, 0.021, 0.033, 8, skin),
    ...cylinder(0, 0, 0.318, 0.365, 0.033, 0.034, 8, skin),
    ...cylinder(-0.006, 0, 0.36, 0.399, 0.037, 0.024, 8, hair),
    ...box([-0.034, -0.027, longHair ? 0.278 : 0.337], [-0.016, 0.027, 0.371], hair),
    ...box([0.027, -0.009, 0.321], [0.045, 0.009, 0.342], skin),
    ...box([0.024, -0.025, 0.346], [0.035, -0.014, 0.354], DARK),
    ...box([0.024, 0.014, 0.346], [0.035, 0.025, 0.354], DARK),
  ];
}

function cap(crown: Material, brim: Material): Mesh {
  return [
    ...cylinder(-0.004, 0, 0.368, 0.405, 0.042, 0.031, 8, crown),
    ...cylinder(0.025, 0, 0.366, 0.376, 0.037, 0.035, 8, brim, { capBottom: true }),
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

const STRIDE = [0.055, 0.021, -0.055, -0.021] as const;

/**
 * View-space upper-left directional shading for tiny guest figures.
 * Preserves crisp 3D volume (lit upper-left, shaded lower-right) while preventing 90-degree
 * heading/camera rotations from flipping the entire torso or sleeves between cool shadow and
 * warm sunlight.
 */
function guestShadedMaterial(
  rampName: string,
  zMin: number,
  zMax: number,
  span = 0.085,
  baseLight = 0.56,
  centerX = 0,
  centerY = 0,
): Material {
  const shades = worldRamp(ramp(rampName));
  const maxIdx = shades.length - 1;
  const zMinLevels = zMin * PHYSICAL_Z;
  const zRange = Math.max(0.01, (zMax - zMin) * PHYSICAL_Z);
  return material(ramp(rampName), {
    fixedLevel: 2,
    shader: (p) => {
      const side = Math.max(-1, Math.min(1, (p[1] - centerY - (p[0] - centerX)) / span));
      const height = Math.max(0, Math.min(1, (p[2] - zMinLevels) / zRange));
      const t = baseLight + side * 0.24 + (height - 0.5) * 0.22;
      const idx = Math.max(1, Math.min(maxIdx - 1, Math.round(t * maxIdx)));
      return shades[idx]!;
    },
  });
}

function guestSkinRamp(kind: number): string {
  const k = ((kind % 8) + 8) % 8;
  return k === 2 || k === 5 ? 'animal-chestnut' : 'skin';
}

function walkingGrip(frame: number, side: number): Vec3 {
  const travel = STRIDE[frame & 3] * side;
  const lift = (frame & 1) !== 0 && travel < 0 ? 0.019 : 0;
  return [-travel * 0.94 + 0.016, side * 0.058, 0.123 + lift];
}

function guestProportions(mesh: Mesh, kind: number): Mesh {
  const xy = 0.94 + (kind % 3) * 0.045;
  const zScale = 0.95 + (kind % 4) * 0.025;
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
  const stride = STRIDE[frame & 3];
  const passing = (frame & 1) !== 0;
  const isGuest = role === undefined;
  const garment = isGuest
    ? guestShadedMaterial(wearsShirt ? 'foam' : GUEST_CLOTHES[kind % 8]!, 0.107, 0.282)
    : material(ramp(outfit?.clothes ?? GUEST_CLOTHES[kind % 8]!));
  const leg = isGuest
    ? guestShadedMaterial(GUEST_TROUSERS[kind % 8]!, 0.03, 0.14)
    : material(ramp(outfit?.leggings ?? GUEST_TROUSERS[kind % 8]!));
  const skin = isGuest ? guestShadedMaterial(guestSkinRamp(kind), 0.12, 0.37, 0.09, 0.58) : SKIN;
  const hair = isGuest
    ? guestShadedMaterial(GUEST_HAIR[kind % 8]!, 0.27, 0.4, 0.08, 0.5)
    : material(ramp(GUEST_HAIR[kind % 8]!));
  const mesh: Mesh = [
    ...cylinder(0, 0, 0.107, 0.22, 0.033, 0.046, 8, garment),
    ...cylinder(0, 0, 0.22, 0.282, 0.046, 0.032, 8, garment),
    ...(costume ? [] : face(skin, hair, isGuest && kind % 3 === 1)),
    ...(outfit?.details ?? []),
    ...(wearsShirt
      ? [
          ...cylinder(0, 0, 0.167, 0.201, 0.042, 0.045, 8, DENIM, { capTop: false }),
          ...box([0.04, -0.024, 0.215], [0.05, 0.024, 0.25], RED),
        ]
      : []),
  ];
  for (const side of [-1, 1]) {
    const y = side * 0.028;
    const travel = stride * side;
    const lift = passing && travel < 0 ? 0.019 : 0;
    const knee: Vec3 = [travel * 0.6 + 0.009, y, 0.09 + lift];
    const ankle: Vec3 = [travel, y, 0.034 + lift];
    mesh.push(
      ...beam([0, y, 0.132], knee, 0.031, leg),
      ...beam(knee, ankle, 0.026, leg),
      ...box(
        [ankle[0] - 0.017, y - 0.016, lift],
        [ankle[0] + 0.034, y + 0.016, 0.033 + lift],
        BOOT,
      ),
    );
    const carriesTool = side === -1 && (role === StaffKind.Handyman || role === StaffKind.Mechanic);
    const elbow: Vec3 = [-travel * 0.52, side * 0.055, 0.182];
    const hand: Vec3 = carriesTool ? [0.044, side * 0.058, 0.198] : walkingGrip(frame, side);
    mesh.push(
      ...beam([0, side * 0.037, 0.255], elbow, 0.033, garment),
      ...beam(elbow, hand, 0.023, costume ? garment : skin),
      ...cylinder(
        hand[0],
        hand[1],
        hand[2] - 0.01,
        hand[2] + 0.016,
        0.013,
        0.014,
        6,
        costume ? garment : skin,
      ),
    );
    if (carriesTool) mesh.push(...workTool(role, hand));
  }
  // Shoulder, hair and trouser combinations distinguish similarly tinted guests in a crowd.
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

/** Compact low-poly people with four walking poses, oriented to a cardinal world direction. */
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
  const garment = guestShadedMaterial(GUEST_CLOTHES[kind]!, 0, 0.15, 0.08, 0.56);
  const trousers = guestShadedMaterial(GUEST_TROUSERS[kind]!, -0.02, 0.05, 0.09, 0.52);
  const hair = guestShadedMaterial(GUEST_HAIR[kind]!, 0.2, 0.25, 0.07, 0.5);
  const skin = guestShadedMaterial(guestSkinRamp(kind), 0.07, 0.22, 0.08, 0.58);
  const mesh: Mesh = [
    ...cylinder(-0.006, 0, 0, 0.104, 0.029, 0.033, 8, garment),
    ...cylinder(0, 0, 0.104, 0.15, 0.033, 0.025, 8, garment),
    ...cylinder(0.005, 0, 0.141, 0.217, 0.023, 0.028, 8, skin),
    ...cylinder(-0.002, 0, 0.205, 0.241, 0.03, 0.019, 8, hair),
    ...box([0.027, -0.01, 0.167], [0.043, 0.01, 0.189], skin),
  ];
  for (const side of [-1, 1]) {
    const y = side * 0.023;
    mesh.push(
      ...beam([0, y, 0.027], [0.056, y, 0.033], 0.027, trousers),
      ...beam([0.056, y, 0.033], [0.063, y, -0.014], 0.024, trousers),
      ...box([0.052, y - 0.012, -0.032], [0.082, y + 0.012, -0.008], BOOT),
      ...beam([-0.007, side * 0.029, 0.124], [0.019, side * 0.04, 0.071], 0.024, garment),
      ...beam([0.019, side * 0.04, 0.071], [0.075, side * 0.035, 0.079], 0.021, skin),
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
 * the knees. The origin is the middle of the seat, so the sprite is placed on a seat position.
 */
function sitter(kind: number): Mesh {
  const k = ((kind % 8) + 8) % 8;
  const top = BENCH_SEAT_TOP;
  const garment = guestShadedMaterial(GUEST_CLOTHES[k]!, top, top + 0.13, 0.085, 0.56);
  const trousers = guestShadedMaterial(GUEST_TROUSERS[k]!, 0.02, top + 0.03, 0.09, 0.52);
  const skin = guestShadedMaterial(guestSkinRamp(k), top + 0.12, top + 0.21, 0.08, 0.58);
  const hair = guestShadedMaterial(GUEST_HAIR[k]!, top + 0.19, top + 0.23, 0.08, 0.5);
  const shoe = BOOT;
  return [
    ...cylinder(0, 0, top, top + 0.13, 0.031, 0.04, 6, garment, { phase: Math.PI / 6 }),
    ...cylinder(0, 0, top + 0.13, top + 0.205, 0.034, 0.034, 8, skin),
    ...cylinder(0, 0, top + 0.2, top + 0.228, 0.035, 0.035, 8, hair),
    ...box([-0.02, -0.03, top], [0.085, -0.004, top + 0.03], trousers),
    ...box([-0.02, 0.004, top], [0.085, 0.03, top + 0.03], trousers),
    ...box([0.06, -0.03, 0.02], [0.087, -0.004, top + 0.03], trousers),
    ...box([0.06, 0.004, 0.02], [0.087, 0.03, top + 0.03], trousers),
    ...box([0.058, -0.032, 0], [0.105, -0.002, 0.02], shoe),
    ...box([0.058, 0.002, 0], [0.105, 0.032, 0.02], shoe),
    ...box([-0.012, -0.048, top + 0.03], [0.012, -0.032, top + 0.115], garment),
    ...box([-0.012, 0.032, top + 0.03], [0.012, 0.048, top + 0.115], garment),
    ...box([-0.012, -0.048, top + 0.03], [0.07, -0.032, top + 0.05], garment),
    ...box([-0.012, 0.032, top + 0.03], [0.07, 0.048, top + 0.05], garment),
  ];
}

/** Guest sitting on a bench, facing a cardinal world direction, tinted like the guest palette. */
export function benchSitterMesh(kind: number, direction: number): Mesh {
  return rotateZ(physicalToLevels(sitter(kind)), ((direction & 3) * Math.PI) / 2);
}

function balloon(color: Material): Mesh {
  const x = 0.021;
  const y = -0.004;
  return [
    ...beam([0, 0, 0], [0.016, -0.02, 0.192], 0.014, WHITE),
    ...beam([0.016, -0.02, 0.192], [x, y, 0.345], 0.014, WHITE),
    ...cylinder(x, y, 0.34, 0.36, 0.014, 0.014, 6, color),
    ...cylinder(x, y, 0.353, 0.405, 0.02, 0.063, 10, color),
    ...cylinder(x, y, 0.405, 0.467, 0.063, 0.063, 10, color),
    ...cylinder(x, y, 0.467, 0.505, 0.063, 0.031, 10, color),
    ...cylinder(x, y, 0.504, 0.512, 0.031, 0.009, 10, color),
  ];
}

function hat(): Mesh {
  const crown = guestShadedMaterial('blue', 0.365, 0.405, 0.08, 0.48);
  const badge = guestShadedMaterial('yellow', 0.38, 0.4, 0.08, 0.6);
  return [...cap(crown, crown), ...box([0.027, -0.015, 0.382], [0.04, 0.015, 0.399], badge)];
}

function openUmbrella(): Mesh {
  const center: Vec3 = [0, 0.012, 0.38];
  const umbrella: Mesh = [
    ...beam([0, 0, 0], center, 0.016, METAL),
    ...beam([0, 0, 0], [-0.026, 0, 0.016], 0.02, DARK),
    ...cylinder(center[0], center[1], center[2], 0.393, 0.012, 0.009, 6, METAL),
  ];
  const purple = material(ramp('purple'));
  const panels = material(ramp('blue'), { levelBias: 1 });
  const ribs = Array.from({ length: 8 }, (_, i) => (i * Math.PI) / 4);
  const ring = (angle: number, radius: number, z: number): Vec3 => [
    center[0] + Math.cos(angle) * radius,
    center[1] + Math.sin(angle) * radius,
    z,
  ];
  ribs.forEach((angle, index) => {
    const next = angle + Math.PI / 4;
    const shoulder = ring(angle, 0.083, 0.364);
    const end = ring(angle, 0.146, 0.318);
    const color = index % 2 === 0 ? purple : panels;
    umbrella.push(
      ...polygon([center, shoulder, ring(next, 0.083, 0.364)], color),
      ...polygon([shoulder, end, ring(next, 0.146, 0.318), ring(next, 0.083, 0.364)], color),
      ...beam(end, ring(next, 0.146, 0.318), 0.013, purple),
    );
  });
  return umbrella;
}

function heldFood(style: HeldPropStyle): Mesh {
  const x = 0.018;
  switch (style) {
    case 'drink':
      return [
        ...cylinder(x, 0, -0.022, 0.042, 0.023, 0.032, 8, RED),
        ...cylinder(x, 0, 0.039, 0.052, 0.033, 0.033, 8, WHITE),
        ...beam([x, 0, 0.049], [x + 0.016, 0, 0.089], 0.012, REFLECTION),
      ];
    case 'ice-cream':
      return [
        ...cylinder(x, 0, -0.03, 0.048, 0.007, 0.026, 7, KHAKI),
        ...cylinder(x, 0, 0.045, 0.068, 0.032, 0.03, 8, WHITE),
        ...cylinder(x, 0, 0.068, 0.087, 0.03, 0.014, 8, WHITE),
      ];
    case 'fries':
    case 'popcorn':
      return [
        ...cylinder(x, 0, -0.03, 0.043, 0.024, 0.035, 4, RED),
        ...box([x - 0.021, -0.018, 0.04], [x + 0.017, 0.022, 0.067], GOLD),
        ...box(
          [x - 0.016, -0.006, 0.042],
          [x + 0.024, 0.009, 0.083],
          style === 'fries' ? GOLD : WHITE,
        ),
      ];
    case 'bowl':
      return [
        ...cylinder(x, 0, -0.012, 0.029, 0.022, 0.047, 8, REFLECTION),
        ...cylinder(x, 0, 0.029, 0.035, 0.039, 0.038, 8, GOLD),
      ];
    case 'food':
      return [
        ...cylinder(x, 0, -0.009, 0.011, 0.036, 0.044, 8, ORANGE),
        ...cylinder(x, 0, 0.01, 0.029, 0.043, 0.046, 8, HAIR),
        ...cylinder(x, 0, 0.029, 0.048, 0.046, 0.036, 8, GOLD),
      ];
  }
}

/** Legacy three-frame sheet including the released balloon. */
export function carriedItemMesh(item: number): Mesh {
  if (item === 0) return physicalToLevels(translateMesh(balloon(RED), 0.024, -0.077, 0.138));
  if (item === 1) return physicalToLevels(hat());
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
    mesh = guestProportions(hat(), tint);
  } else {
    const side = prop === 'balloon' || offHand ? -1 : 1;
    const grip = walkingGrip(frame, side);
    let shape: Mesh;
    if (prop === 'balloon') {
      const rot = (direction * Math.PI) / 2;
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      const bx = grip[0] + 0.021;
      const by = grip[1] - 0.004;
      const cx = bx * cos - by * sin;
      const cy = bx * sin + by * cos;
      shape = balloon(guestShadedMaterial(BALLOON_RAMPS[tint]!, 0.47, 0.64, 0.12, 0.58, cx, cy));
    } else {
      shape = prop === 'umbrella' ? openUmbrella() : heldFood(prop);
    }
    mesh = translateMesh(shape, ...grip);
  }
  return rotateZ(physicalToLevels(mesh), (direction * Math.PI) / 2);
}
