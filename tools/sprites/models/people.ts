import { box, cylinder, material, physicalToLevels, rotateZ } from '../mesh';
import type { Mesh } from '../mesh';
import { ramp } from '../palette';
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
const STAFF_CLOTHES = ['green', 'blue', 'purple', 'orange'] as const;

interface Outfit {
  clothes: string;
  leggings: string;
  details: Mesh;
}

function walker(clothes: string, frame: number, staff: boolean, outfit?: Outfit): Mesh {
  const stride = [0.035, 0.012, -0.035, -0.012][frame & 3]!;
  const swing = [0.028, 0.01, -0.028, -0.01][frame & 3]!;
  const garment = material(ramp(clothes));
  const leg = material(ramp(outfit?.leggings ?? (staff ? 'asphalt' : 'steel')));
  const shoe = material(ramp('wood'));
  const mesh: Mesh = [
    ...cylinder(0, 0, 0.12, 0.29, 0.031, 0.042, 6, garment, { phase: Math.PI / 6 }),
    ...(outfit?.details ?? [
      ...cylinder(0, 0, 0.29, 0.37, 0.034, 0.034, 8, SKIN),
      ...cylinder(0, 0, 0.36, 0.388, 0.035, 0.035, 8, HAIR),
    ]),
    ...box([-0.018 + stride, -0.025, 0.025], [0.005 + stride, 0.002, 0.125], leg),
    ...box([-0.005 - stride, 0.002, 0.025], [0.018 - stride, 0.025, 0.125], leg),
    ...box([-0.024 + stride, -0.032, 0.015], [0.009 + stride, 0.005, 0.04], shoe),
    ...box([-0.009 - stride, 0.005, 0.015], [0.024 - stride, 0.032, 0.04], shoe),
    ...box([0.027, -0.039, 0.17 - swing], [0.043, -0.02, 0.26 - swing], garment),
    ...box([-0.043, 0.02, 0.17 + swing], [-0.027, 0.039, 0.26 + swing], garment),
  ];
  if (staff && !outfit) {
    mesh.push(...box([-0.04, -0.04, 0.375], [0.04, 0.04, 0.387], material(ramp('white'))));
  }
  return mesh;
}

const DARK = material(ramp('gloom'));
const WHITE = material(ramp('white'));
const ORANGE = material(ramp('orange'));
const METAL = material(ramp('steel'));
const RED = material(ramp('red'));
const GOLD = material(ramp('yellow'));
const VISOR = material(ramp('glass'));
const REFLECTION = material(ramp('foam'));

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
export function personMesh(kind: number, direction: number, frame: number, staff = false): Mesh {
  const clothes = staff ? STAFF_CLOTHES[kind % STAFF_CLOTHES.length] : GUEST_CLOTHES[kind % 8];
  return rotateZ(
    physicalToLevels(walker(clothes, frame & 3, staff)),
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
    physicalToLevels(walker(outfit.clothes, frame, true, outfit)),
    ((direction & 3) * Math.PI) / 2,
  );
}

/** Guest sitting in a ride vehicle: torso, head and arms forward on a lap bar, no legs. */
function seated(clothes: string): Mesh {
  const garment = material(ramp(clothes));
  return [
    ...cylinder(0, 0, 0.0, 0.17, 0.034, 0.04, 6, garment, { phase: Math.PI / 6 }),
    ...cylinder(0, 0, 0.17, 0.25, 0.034, 0.034, 8, SKIN),
    ...cylinder(0, 0, 0.245, 0.272, 0.035, 0.035, 8, HAIR),
    ...box([0.03, -0.045, 0.07], [0.075, -0.025, 0.12], garment),
    ...box([0.03, 0.025, 0.07], [0.075, 0.045, 0.12], garment),
  ];
}

/** Small seated rider facing a cardinal world direction, tinted like the guest palette. */
export function seatedRiderMesh(kind: number, direction: number): Mesh {
  return rotateZ(
    physicalToLevels(seated(GUEST_CLOTHES[kind % 8])),
    ((direction & 3) * Math.PI) / 2,
  );
}

/** Top of the seat planks of the path bench, in the units of `path-additions.ts`. */
const BENCH_SEAT_TOP = 0.134;

/**
 * Guest sitting on a path bench, facing +x like the walkers: back toward -x against the bench's
 * backrest, thighs along the seat, shins hanging past its front edge to the ground and hands on
 * the knees. The origin is the middle of the seat, so the sprite is placed on a seat position.
 */
function sitter(clothes: string): Mesh {
  const garment = material(ramp(clothes));
  const trousers = material(ramp('steel'));
  const shoe = material(ramp('wood'));
  const top = BENCH_SEAT_TOP;
  return [
    ...cylinder(0, 0, top, top + 0.13, 0.031, 0.04, 6, garment, { phase: Math.PI / 6 }),
    ...cylinder(0, 0, top + 0.13, top + 0.205, 0.034, 0.034, 8, SKIN),
    ...cylinder(0, 0, top + 0.2, top + 0.228, 0.035, 0.035, 8, HAIR),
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
  return rotateZ(
    physicalToLevels(sitter(GUEST_CLOTHES[kind % 8])),
    ((direction & 3) * Math.PI) / 2,
  );
}

/** Held or worn items drawn over a walking guest, in `Carried` order: balloon, hat, umbrella. */
export function carriedItemMesh(item: number): Mesh {
  const red = material(ramp('red'));
  const blue = material(ramp('blue'));
  const purple = material(ramp('purple'));
  const white = material(ramp('white'));
  const mesh: Mesh =
    item === 0
      ? [
          ...cylinder(0.04, -0.03, 0.22, 0.5, 0.008, 0.008, 6, white),
          ...cylinder(0.04, -0.03, 0.5, 0.56, 0.05, 0.07, 8, red),
          ...cylinder(0.04, -0.03, 0.56, 0.64, 0.07, 0.02, 8, red),
        ]
      : item === 1
        ? [
            ...cylinder(0, 0, 0.372, 0.384, 0.056, 0.056, 10, blue, { capBottom: true }),
            ...cylinder(0, 0, 0.384, 0.44, 0.042, 0.036, 10, blue),
          ]
        : [
            ...cylinder(0.035, -0.03, 0.2, 0.46, 0.008, 0.008, 6, white),
            ...cylinder(0.035, -0.03, 0.46, 0.52, 0.12, 0.02, 10, purple, { capBottom: true }),
          ];
  return physicalToLevels(mesh);
}
