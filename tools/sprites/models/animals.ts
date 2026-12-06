import { ANIMAL_PRESENTATIONS } from '../../../src/sim/zoo/animal-presentation';
import type { AnimalSpriteKey } from '../../../src/sim/zoo/animal-presentation';
import {
  ANIMAL_POSES,
  animalSpriteKey,
  SPECIES_WITH_FEMALE_ART,
} from '../../../src/render/animal-art';
import type { AnimalPose, AnimalSpriteVariant } from '../../../src/render/animal-art';
import { mapMesh, material, PHYSICAL_Z, polygon, quad, rotatePoint } from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import type { SpriteDef } from '../output';
import { ramp } from '../palette';
import { renderMesh, SPRITE_PIXEL_SCALE } from '../raster';
import { giraffeCoat, leopardCoat, zebraCoat } from './animal-coats';
import { animalMotion, stepFoot } from './animal-motion';
import { rasterSculptedAnimal, sculptToPaletteMesh } from './animal-sculpt';
import { buildUpgradedAnimal, UPGRADED_SPECIES } from './animal-species-part1';
import type { UpgradedSpeciesKey } from './animal-species-part1';

const DARK = material(ramp('gloom'));
const LIGHT = material(ramp('animal-ivory'), { levelBias: 1 });
const HORN = material(ramp('timber'));
const INNER_EAR = material(ramp('animal-chestnut'));
const BEAK = material(ramp('orange'), { levelBias: 1 });
const SIDES = [-1, 1] as const;
const TAU = Math.PI * 2;

interface Mammal {
  coat: string;
  accent: string;
  body: Vec3;
  head: Vec3;
  legs: number;
  neck: number;
  ears: number;
  tail: number;
}

const MAMMALS = {
  lion: {
    coat: 'animal-gold',
    accent: 'animal-chestnut',
    body: [0.31, 0.115, 0.13],
    head: [0.1, 0.09, 0.1],
    legs: 0.22,
    neck: 0.12,
    ears: 0.036,
    tail: 0.31,
  },
  zebra: {
    coat: 'white',
    accent: 'gloom',
    body: [0.29, 0.12, 0.15],
    head: [0.11, 0.07, 0.08],
    legs: 0.3,
    neck: 0.23,
    ears: 0.062,
    tail: 0.24,
  },
  elephant: {
    coat: 'steel',
    accent: 'stone',
    body: [0.38, 0.24, 0.27],
    head: [0.15, 0.14, 0.15],
    legs: 0.29,
    neck: 0.13,
    ears: 0.15,
    tail: 0.23,
  },
  giraffe: {
    coat: 'animal-gold',
    accent: 'animal-chestnut',
    body: [0.27, 0.105, 0.14],
    head: [0.1, 0.07, 0.075],
    legs: 0.56,
    neck: 0.6,
    ears: 0.053,
    tail: 0.28,
  },
  bison: {
    coat: 'animal-chestnut',
    accent: 'wood',
    body: [0.3, 0.16, 0.17],
    head: [0.14, 0.1, 0.11],
    legs: 0.23,
    neck: 0.1,
    ears: 0.042,
    tail: 0.15,
  },
  moose: {
    coat: 'animal-chestnut',
    accent: 'dirt',
    body: [0.32, 0.14, 0.17],
    head: [0.16, 0.065, 0.09],
    legs: 0.37,
    neck: 0.23,
    ears: 0.06,
    tail: 0.08,
  },
  'brown-bear': {
    coat: 'animal-chestnut',
    accent: 'dirt',
    body: [0.29, 0.17, 0.19],
    head: [0.105, 0.1, 0.09],
    legs: 0.14,
    neck: 0.1,
    ears: 0.05,
    tail: 0.05,
  },
  'gray-wolf': {
    coat: 'steel',
    accent: 'stone',
    body: [0.26, 0.083, 0.11],
    head: [0.1, 0.06, 0.08],
    legs: 0.2,
    neck: 0.1,
    ears: 0.062,
    tail: 0.22,
  },
  'red-fox': {
    coat: 'orange',
    accent: 'gloom',
    body: [0.19, 0.068, 0.078],
    head: [0.073, 0.051, 0.058],
    legs: 0.13,
    neck: 0.074,
    ears: 0.07,
    tail: 0.27,
  },
  'snow-leopard': {
    coat: 'white',
    accent: 'steel',
    body: [0.25, 0.105, 0.1],
    head: [0.09, 0.075, 0.075],
    legs: 0.16,
    neck: 0.09,
    ears: 0.037,
    tail: 0.3,
  },
} satisfies Record<Exclude<AnimalSpriteKey, 'ostrich' | 'penguin'>, Mammal>;

/** Rounded volumes keep broad shoulders, narrow joints and small extremities readable. */
function oval(at: Vec3, radius: Vec3, mat: Material, rings = 6, sides = 10): Mesh {
  const points = Array.from({ length: rings + 1 }, (_, ring) => {
    const along = (ring * Math.PI) / rings;
    return Array.from({ length: sides }, (_, side): Vec3 => {
      const around = (side * TAU) / sides;
      return [
        at[0] + radius[0] * Math.cos(along),
        at[1] + radius[1] * Math.sin(along) * Math.cos(around),
        at[2] + radius[2] * Math.sin(along) * Math.sin(around),
      ];
    });
  });
  const mesh: Mesh = [];
  for (let i = 0; i < rings; i++)
    for (let j = 0; j < sides; j++) {
      const next = (j + 1) % sides;
      mesh.push(
        ...quad([points[i][j], points[i + 1][j], points[i + 1][next], points[i][next]], mat),
      );
    }
  return mesh;
}

/** Each station has an independent radius so limbs, horns and tails taper along their bends. */
function tapered(points: readonly Vec3[], radii: readonly number[], mat: Material): Mesh {
  const sides = 6;
  const rings = points.map((p, i) => {
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(points.length - 1, i + 1)];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const length = Math.hypot(dx, dy, dz);
    if (length < 1e-6) return Array<Vec3>(sides).fill(p);
    // Use the same reference along a chain so the cross-sections do not twist at joints.
    const along: Vec3 = [dx / length, dy / length, dz / length];
    const transverse = Math.hypot(dx, dz);
    const u: Vec3 = transverse < 1e-6 ? [1, 0, 0] : [dz / transverse, 0, -dx / transverse];
    const v: Vec3 = [
      along[1] * u[2] - along[2] * u[1],
      along[2] * u[0] - along[0] * u[2],
      along[0] * u[1] - along[1] * u[0],
    ];
    return Array.from({ length: sides }, (_, j): Vec3 => {
      const angle = (j * TAU) / sides;
      const r = radii[i];
      const c = Math.cos(angle) * r;
      const s = Math.sin(angle) * r;
      return [p[0] + c * u[0] + s * v[0], p[1] + c * u[1] + s * v[1], p[2] + c * u[2] + s * v[2]];
    });
  });
  const mesh = polygon(rings[0], mat);
  for (let i = 1; i < rings.length; i++)
    for (let j = 0; j < sides; j++) {
      const next = (j + 1) % sides;
      mesh.push(...quad([rings[i - 1][j], rings[i][j], rings[i][next], rings[i - 1][next]], mat));
    }
  mesh.push(...polygon(rings[rings.length - 1], mat));
  return mesh;
}

type MammalKey = keyof typeof MAMMALS;
type Motion = ReturnType<typeof animalMotion>;

function mammalMesh(key: MammalKey, def: Mammal, pose: AnimalPose, frame: number): Mesh {
  const motion = animalMotion(pose, frame);
  const { asleep, stalk, play, breath, wave, nibble } = motion;
  const [length, width, depth] = def.body;
  const [headLength, headWidth, headHeight] = def.head;
  const fur = material(ramp(def.coat));
  const accent = material(ramp(def.accent));
  const grazes = pose === 'eat';
  const hoofed = key === 'zebra' || key === 'giraffe' || key === 'moose' || key === 'bison';
  const frontDip = stalk ? def.legs * 0.23 : play ? def.legs * (0.12 + wave * 0.2) : 0;
  const bodyZ =
    (asleep ? depth * 0.36 : def.legs) +
    depth +
    breath -
    frontDip * 0.5 +
    (motion.stride ? Math.cos(motion.cycle * TAU * 2) * 0.012 : 0);
  const shoulder: Vec3 = [length * 0.62, 0, bodyZ + depth * 0.2 - frontDip * 0.52];
  const head: Vec3 = [
    length * (grazes ? 1.15 : asleep ? 0.9 : 0.98) +
      (grazes ? def.neck * (key === 'giraffe' ? 0.8 : 0.43) : 0) +
      (stalk ? 0.07 : 0),
    asleep ? width * 0.48 : (play ? 0.055 : 0.014) * wave,
    grazes
      ? headHeight + 0.048 + nibble * (key === 'elephant' ? 0.1 : 0.044)
      : asleep
        ? headHeight + 0.045 + breath
        : bodyZ + def.neck + wave * 0.016 - frontDip,
  ];
  const torso: Vec3 = [0, 0, bodyZ];
  const bodyCoat =
    key === 'zebra'
      ? zebraCoat(fur, torso, ([x]) => x, 0.102)
      : key === 'giraffe'
        ? giraffeCoat(fur, torso, ([x]) => x)
        : key === 'snow-leopard'
          ? leopardCoat(fur, bodyZ)
          : fur;
  const mesh = oval(torso, [length, width, depth + breath / 3], bodyCoat, 8);
  if (key === 'red-fox' || key === 'gray-wolf' || key === 'snow-leopard')
    mesh.push(
      ...oval(
        [length * 0.21, 0, bodyZ - depth * 0.46],
        [length * 0.67, width * 0.83, depth * 0.64],
        LIGHT,
      ),
    );
  if (key === 'gray-wolf')
    mesh.push(
      ...oval(
        [-length * 0.08, 0, bodyZ + depth * 0.48],
        [length * 0.89, width * 0.91, depth * 0.59],
        accent,
      ),
    );

  const neckMid: Vec3 = [
    shoulder[0] * 0.46 + head[0] * 0.54,
    head[1] * 0.57,
    shoulder[2] * 0.55 + head[2] * 0.45 + (key === 'giraffe' && grazes ? 0.096 : 0),
  ];
  const neckCoat =
    key === 'zebra'
      ? zebraCoat(fur, shoulder, ([x, , z]) => z * 0.7 + x, 0.078)
      : key === 'giraffe'
        ? giraffeCoat(fur, shoulder, ([x, , z]) => z + x * 0.55)
        : fur;
  const neckWidth = key === 'giraffe' ? 0.087 : headWidth;
  mesh.push(
    ...tapered(
      [shoulder, neckMid, head],
      [neckWidth * 1.16, neckWidth * 0.81, neckWidth * 0.62],
      neckCoat,
    ),
  );
  addShoulders(mesh, key, def, shoulder, neckMid, head, accent);

  const muzzle: Vec3 = [head[0] + headLength * 0.76, head[1], head[2] - headHeight * 0.25];
  const jawDrops = asleep ? 0 : nibble * 0.026 + (play ? Math.max(0, wave) * 0.019 : 0);
  const faceCoat = key === 'zebra' ? zebraCoat(fur, head, ([x, , z]) => x - z * 0.8, 0.052) : fur;
  const muzzleCoat =
    key === 'red-fox' || key === 'snow-leopard' || key === 'giraffe'
      ? LIGHT
      : key === 'zebra' || key === 'bison' || key === 'moose' || key === 'brown-bear'
        ? accent
        : fur;
  mesh.push(
    ...oval(head, def.head, faceCoat),
    ...oval(muzzle, [headLength * 0.67, headWidth * 0.72, headHeight * 0.57], muzzleCoat),
    ...oval(
      [muzzle[0], muzzle[1], muzzle[2] - jawDrops - headHeight * 0.39],
      [headLength * 0.52, headWidth * 0.55, headHeight * 0.34],
      muzzleCoat,
      4,
    ),
  );
  if (key !== 'elephant')
    mesh.push(
      ...oval(
        [muzzle[0] + headLength * 0.61, muzzle[1], muzzle[2] + 0.012],
        [0.019, headWidth * 0.45, 0.014],
        DARK,
        4,
      ),
    );
  else addTrunk(mesh, muzzle, fur, motion, grazes);

  for (const side of SIDES) {
    addEarAndHorns(mesh, key, def, head, muzzle, fur, accent, motion, side);
    if (!asleep && !(pose === 'idle' && frame === 4)) {
      const eye: Vec3 = [
        head[0] + headLength * 0.34,
        head[1] + side * headWidth * 0.94,
        head[2] + headHeight * 0.27,
      ];
      mesh.push(...oval(eye, [0.019, 0.011, 0.015], DARK, 4));
    }
    for (const end of SIDES) {
      const phase = (side > 0 ? 0.5 : 0) + (end > 0 ? 0.25 : 0);
      const stride = def.legs * (play ? 1.12 : stalk ? 0.63 : 0.74);
      const footStep = motion.stride
        ? stepFoot(motion.cycle, phase, stride, def.legs * (play ? 0.36 : 0.25))
        : { x: 0, lift: 0 };
      const hip: Vec3 = [
        end * length * 0.64,
        side * width * 0.65,
        bodyZ - depth * 0.25 - (end > 0 ? frontDip * 0.5 : 0),
      ];
      const foot: Vec3 = [
        hip[0] + (asleep ? -end * length * 0.23 : footStep.x),
        hip[1] + (asleep ? side * width * 0.5 : 0),
        0.018 + footStep.lift,
      ];
      const knee: Vec3 = [
        hip[0] * 0.47 +
          foot[0] * 0.53 +
          (end > 0 ? 0.06 : -0.08) * (asleep ? 1.24 : 0.48 + footStep.lift * 4),
        hip[1] * 0.55 + foot[1] * 0.45,
        hip[2] * (asleep ? 0.23 : 0.46) + foot[2] * 0.54,
      ];
      const thick =
        key === 'elephant' ? 0.079 : key === 'brown-bear' || key === 'bison' ? 0.061 : width * 0.42;
      const ankle = thick * (hoofed ? 0.38 : key === 'elephant' ? 0.78 : 0.51);
      const legCoat =
        key === 'zebra'
          ? zebraCoat(fur, hip, ([, , z]) => z, 0.069)
          : key === 'giraffe' && end > 0
            ? neckCoat
            : key === 'red-fox'
              ? accent
              : fur;
      mesh.push(
        ...oval(hip, [thick * 1.4, thick, thick * 1.45], key === 'zebra' ? bodyCoat : fur, 5),
        ...tapered([hip, knee, foot], [thick, thick * 0.56 + ankle * 0.25, ankle], legCoat),
        ...oval(
          [foot[0] + ankle * 0.36, foot[1], foot[2]],
          [ankle * 1.38, ankle * 1.07, 0.018],
          hoofed ? DARK : accent,
          4,
        ),
      );
    }
  }

  addTail(mesh, key, def, bodyZ, fur, accent, motion);
  return mesh;
}

function addShoulders(
  mesh: Mesh,
  key: MammalKey,
  def: Mammal,
  shoulder: Vec3,
  mid: Vec3,
  head: Vec3,
  accent: Material,
): void {
  const [length, width, depth] = def.body;
  if (key === 'lion') {
    const maneZ = shoulder[2] * 0.43 + head[2] * 0.57;
    mesh.push(
      ...oval(
        [shoulder[0] + 0.035, head[1] * 0.6, maneZ],
        [length * 0.44, width * 1.32, depth * 1.37],
        accent,
        6,
        9,
      ),
    );
    for (const side of SIDES)
      mesh.push(
        ...oval(
          [shoulder[0] - 0.04, head[1] * 0.55 + side * width * 0.81, maneZ - 0.085],
          [0.101, 0.056, 0.082],
          INNER_EAR,
          5,
        ),
      );
  } else if (key === 'bison' || key === 'brown-bear') {
    mesh.push(
      ...oval(
        [shoulder[0] - length * 0.32, 0, shoulder[2] + depth * 0.23],
        [length * 0.55, width * 1.08, depth * (key === 'bison' ? 1.22 : 0.89)],
        accent,
        7,
      ),
    );
    if (key === 'bison')
      mesh.push(
        ...oval([head[0] - 0.022, head[1], head[2] - 0.094], [0.071, 0.056, 0.088], accent, 5),
      );
  } else if (key === 'zebra' || key === 'giraffe') {
    const crest = ([x, y, z]: Vec3, offset: number): Vec3 => [x - offset, y, z + offset * 0.66];
    mesh.push(
      ...tapered(
        [crest(shoulder, 0.06), crest(mid, 0.045), crest(head, 0.04)],
        [0.038, 0.027, 0.015],
        key === 'zebra' ? DARK : accent,
      ),
    );
  } else if (key === 'moose') {
    mesh.push(
      ...oval([head[0] - 0.086, head[1], head[2] - 0.098], [0.046, 0.032, 0.107], accent, 5),
    );
  }
}

function addEarAndHorns(
  mesh: Mesh,
  key: MammalKey,
  def: Mammal,
  head: Vec3,
  muzzle: Vec3,
  fur: Material,
  accent: Material,
  { wave, asleep }: Motion,
  side: number,
): void {
  const [headLength, headWidth, headHeight] = def.head;
  const ear: Vec3 = [
    head[0] - headLength * 0.46,
    head[1] + side * headWidth * 0.73,
    head[2] + headHeight * 0.58,
  ];
  if (key === 'elephant') {
    const earY = head[1] + side * (headWidth + 0.055 + 0.018 * wave);
    const back = ear[0] - 0.102 + wave * 0.019;
    mesh.push(
      ...oval([back, earY, head[2] + 0.004], [0.092, 0.045, def.ears * 1.12], accent, 7),
      ...oval(
        [back + 0.041, earY + side * 0.016, head[2] + 0.016],
        [0.058, 0.032, def.ears * 0.81],
        fur,
        6,
      ),
    );
    const root: Vec3 = [muzzle[0] - 0.036, head[1] + side * headWidth * 0.58, muzzle[2] - 0.055];
    mesh.push(
      ...tapered(
        [
          root,
          [root[0] + 0.094, root[1] + side * 0.025, root[2] - 0.042],
          [root[0] + 0.176, root[1] + side * 0.035, root[2] + 0.008],
        ],
        [0.022, 0.016, 0.002],
        LIGHT,
      ),
    );
    return;
  }
  const pointed =
    key === 'gray-wolf' ||
    key === 'red-fox' ||
    key === 'zebra' ||
    key === 'moose' ||
    key === 'giraffe';
  const tip: Vec3 = [
    ear[0] - def.ears * 0.43,
    ear[1] + side * def.ears * (asleep ? 0.94 : 0.53),
    ear[2] + def.ears * (asleep ? 0.46 : 1.27) + wave * 0.009,
  ];
  if (pointed)
    mesh.push(...tapered([ear, tip], [def.ears * 0.53, 0.004], key === 'red-fox' ? DARK : fur));
  else mesh.push(...oval(tip, [def.ears * 0.69, def.ears * 0.77, def.ears * 0.63], fur, 5));
  mesh.push(
    ...oval(
      [tip[0] + 0.012, (ear[1] + tip[1]) * 0.5, (ear[2] + tip[2]) * 0.5],
      [0.014, def.ears * 0.31, def.ears * 0.48],
      pointed ? LIGHT : INNER_EAR,
      4,
    ),
  );

  const horn: Vec3 = [ear[0] + 0.038, ear[1] - side * headWidth * 0.2, ear[2] + 0.032];
  if (key === 'giraffe') {
    const end: Vec3 = [horn[0] - 0.015, horn[1], horn[2] + 0.083];
    mesh.push(
      ...tapered([horn, end], [0.016, 0.013], HORN),
      ...oval(end, [0.02, 0.018, 0.021], accent, 4),
    );
  } else if (key === 'bison') {
    mesh.push(
      ...tapered(
        [
          horn,
          [horn[0] - 0.026, horn[1] + side * 0.073, horn[2] + 0.029],
          [horn[0] - 0.016, horn[1] + side * 0.097, horn[2] + 0.105],
        ],
        [0.026, 0.018, 0.002],
        LIGHT,
      ),
    );
  } else if (key === 'moose') {
    const palm: Vec3 = [horn[0] - 0.082, horn[1] + side * 0.158, horn[2] + 0.107];
    mesh.push(...tapered([horn, palm], [0.033, 0.024], HORN));
    mesh.push(...oval(palm, [0.112, 0.105, 0.035], HORN, 6));
    for (const [x, y, z] of [
      [-0.1, 0.035, 0.081],
      [-0.029, 0.108, 0.081],
      [0.061, 0.084, 0.066],
      [0.112, 0.031, 0.049],
    ])
      mesh.push(
        ...tapered(
          [
            [palm[0] + x * 0.63, palm[1] + side * y * 0.52, palm[2]],
            [palm[0] + x, palm[1] + side * y, palm[2] + z],
          ],
          [0.022, 0.003],
          HORN,
        ),
      );
  }
}

function addTrunk(
  mesh: Mesh,
  muzzle: Vec3,
  coat: Material,
  { wave, asleep, nibble }: Motion,
  eating: boolean,
): void {
  const [x, y, z] = muzzle;
  const curl = eating ? 0.06 + nibble * 0.063 : 0.03 + wave * 0.027;
  const tip: Vec3 = [
    x + (asleep ? 0.144 : 0.125) + curl,
    y + wave * 0.042,
    Math.max(0.039, z - 0.29) + curl,
  ];
  mesh.push(
    ...tapered(
      [
        muzzle,
        [x + 0.043, y, Math.max(0.069, z - 0.126)],
        [tip[0] - 0.071, tip[1], Math.max(0.034, tip[2] - 0.047)],
        tip,
      ],
      [0.065, 0.049, 0.034, 0.022],
      coat,
    ),
    ...oval(tip, [0.026, 0.024, 0.015], coat, 4),
  );
}

function addTail(
  mesh: Mesh,
  key: MammalKey,
  def: Mammal,
  z: number,
  fur: Material,
  accent: Material,
  motion: Motion,
): void {
  const [length, width, depth] = def.body;
  const { tail } = def;
  const sway = motion.wave * (motion.play ? 0.46 : 0.23);
  const rump: Vec3 = [-length * 0.88, 0, z + depth * 0.28];
  const thick =
    key === 'red-fox'
      ? 0.052
      : key === 'snow-leopard'
        ? 0.044
        : key === 'gray-wolf'
          ? 0.034
          : 0.015;
  const drop = key === 'zebra' || key === 'giraffe' || key === 'elephant' ? 0.84 : 0.43;
  const end: Vec3 = [
    rump[0] - tail * (motion.asleep ? 0.38 : 0.94),
    tail * (motion.asleep ? 0.53 : sway),
    motion.asleep ? thick + 0.01 : Math.max(thick + 0.012, z - tail * (drop - sway)),
  ];
  const middle: Vec3 = [
    rump[0] * 0.42 + end[0] * 0.58,
    end[1] * 0.64,
    rump[2] * 0.37 + end[2] * 0.63,
  ];
  mesh.push(...tapered([rump, middle, end], [thick * 0.73, thick, thick * 0.58], fur));
  if (key === 'snow-leopard')
    mesh.push(
      ...tapered(
        [
          middle,
          [(middle[0] + end[0]) * 0.5, (middle[1] + end[1]) * 0.5, (middle[2] + end[2]) * 0.5],
        ],
        [thick * 1.02, thick * 0.82],
        accent,
      ),
    );
  if (tail > 0.13)
    mesh.push(
      ...oval(
        end,
        [0.048, Math.max(width * 0.24, thick * 0.82), thick * 0.76],
        key === 'red-fox' ? LIGHT : accent,
        4,
      ),
    );
}

function birdMesh(key: 'ostrich' | 'penguin', pose: AnimalPose, frame: number): Mesh {
  const tall = key === 'ostrich';
  const motion = animalMotion(pose, frame);
  const { asleep, stalk, play, breath, wave, nibble } = motion;
  const peck = pose === 'eat';
  const bodyZ =
    (asleep ? 0.13 : tall ? 0.45 : 0.22) +
    breath -
    (stalk ? (tall ? 0.08 : 0.03) : 0) +
    (play ? 0.029 * Math.sin(motion.cycle * Math.PI) : 0);
  const rock = (motion.stride ? wave : wave * 0.38) * (tall ? 0.023 : 0.036);
  const body: Vec3 = [0, rock * 0.5, bodyZ];
  const head: Vec3 = [
    peck ? (tall ? 0.37 : 0.195) : asleep ? 0.09 : tall ? 0.14 : 0.05,
    asleep ? 0.071 : rock,
    peck
      ? (tall ? 0.19 : 0.105) - nibble * 0.058
      : asleep
        ? bodyZ + 0.089
        : bodyZ + (tall ? 0.4 : 0.17) + wave * 0.023 - (stalk ? 0.055 : 0),
  ];
  const black = material(ramp('animal-slate'), { levelBias: -1 });
  const plumage = material(ramp(tall ? 'animal-chestnut' : 'animal-slate'));
  const skin = material(ramp('skin'));
  const bodyRadius: Vec3 = tall ? [0.24, 0.133, 0.138] : [0.124, 0.107, 0.17];
  const mesh = oval(body, bodyRadius, black, 8);
  const neck: Vec3 = tall ? [0.11, rock * 0.5, bodyZ + 0.049] : [0.027, rock * 0.5, bodyZ + 0.057];
  if (tall) {
    const bend: Vec3 = [peck ? 0.27 : 0.17, rock, (neck[2] + head[2]) * 0.5 + 0.044];
    mesh.push(...tapered([neck, bend, head], [0.036, 0.024, 0.022], skin));
    for (let i = -2; i <= 2; i++) {
      const root: Vec3 = [-0.125, body[1] + i * 0.032, bodyZ + 0.064];
      const tip: Vec3 = [
        -0.29 + Math.abs(i) * 0.022,
        body[1] + i * 0.052,
        bodyZ + 0.108 + wave * 0.014,
      ];
      mesh.push(...tapered([root, tip], [0.033, 0.009], LIGHT));
    }
  } else {
    mesh.push(
      ...oval([0.066, body[1], bodyZ - 0.018], [0.078, 0.087, 0.145], LIGHT),
      ...tapered([neck, head], [0.069, 0.055], black),
      ...oval([-0.1, body[1], bodyZ * 0.54], [0.078, 0.055, 0.037], plumage, 5),
    );
  }
  mesh.push(
    ...oval(head, tall ? [0.057, 0.043, 0.045] : [0.075, 0.07, 0.074], tall ? skin : black),
  );
  const beak: Vec3 = [head[0] + 0.04, head[1], head[2] - 0.016];
  const bill: Vec3 = [beak[0] + (tall ? 0.063 : 0.081), beak[1], beak[2] - 0.018 - nibble * 0.013];
  mesh.push(...tapered([beak, bill], [tall ? 0.028 : 0.021, 0.003], tall ? HORN : BEAK));
  for (const side of SIDES) {
    if (!asleep) {
      const eye: Vec3 = [head[0] + 0.029, head[1] + side * (tall ? 0.039 : 0.067), head[2] + 0.014];
      mesh.push(...oval(eye, [0.016, 0.011, 0.012], tall ? DARK : LIGHT, 4));
    }
    const step = motion.stride
      ? stepFoot(motion.cycle, side > 0 ? 0.5 : 0, tall ? 0.32 : 0.12, tall ? 0.107 : 0.042)
      : { x: 0, lift: 0 };
    const foot: Vec3 = [step.x, side * (tall ? 0.065 : 0.072), 0.015 + step.lift];
    const hip: Vec3 = [-0.024, body[1] + side * (tall ? 0.073 : 0.047), bodyZ * 0.86];
    const hock: Vec3 = [
      foot[0] * 0.63 - (tall ? 0.089 : 0.014),
      foot[1],
      (hip[2] + foot[2]) * 0.48,
    ];
    mesh.push(
      ...tapered(
        [hip, hock, foot],
        tall ? [0.037, 0.019, 0.013] : [0.035, 0.024, 0.018],
        tall ? skin : BEAK,
      ),
    );
    for (const toe of SIDES) {
      const tip: Vec3 = [
        foot[0] + (tall && toe > 0 ? 0.122 : 0.075),
        foot[1] + toe * 0.023,
        foot[2] * 0.8,
      ];
      mesh.push(...tapered([foot, tip], [0.018, 0.007], tall ? skin : BEAK));
    }
    const wing: Vec3 = [0.02, body[1] + side * bodyRadius[1] * 0.82, bodyZ + 0.029];
    const fan = (play ? 0.074 : 0.029) * (1 + motion.wave * side);
    if (tall) {
      for (let feather = 0; feather < 5; feather++) {
        const tip: Vec3 = [
          wing[0] - 0.12 - feather * 0.024,
          wing[1] + side * (0.016 + feather * 0.009 + fan),
          wing[2] + 0.032 - feather * 0.018 + fan * 0.36,
        ];
        mesh.push(
          ...tapered([wing, tip], [0.039 - feather * 0.003, 0.009], feather % 2 ? LIGHT : plumage),
        );
      }
    } else {
      const elbow: Vec3 = [
        wing[0] - 0.032 + step.x * 0.56,
        wing[1] + side * (0.036 + fan),
        bodyZ - 0.037,
      ];
      const tip: Vec3 = [
        elbow[0] - 0.045,
        elbow[1] + side * 0.025,
        Math.max(0.04, elbow[2] - 0.087) + fan,
      ];
      mesh.push(...tapered([wing, elbow, tip], [0.045, 0.034, 0.009], plumage));
      if (!asleep)
        mesh.push(
          ...oval(
            [head[0] + 0.019, head[1] + side * 0.057, head[2] - 0.034],
            [0.027, 0.015, 0.022],
            BEAK,
            4,
          ),
        );
    }
  }
  return mesh;
}

/** Project geometry and transform shader samples back to the original coat coordinates. */
function rasterAnimal(mesh: Mesh, direction: number, scale: number) {
  const transformed = mapMesh(mesh, ([x, y, z]) =>
    rotatePoint([x * scale, y * scale, z * scale * PHYSICAL_Z], direction),
  );
  const materials = new Map<Material, Material>();
  for (const triangle of transformed) {
    const original = triangle.material;
    const shade = original.shader;
    if (!shade) continue;
    let transformedMaterial = materials.get(original);
    if (!transformedMaterial) {
      transformedMaterial = {
        ...original,
        shader(point, level) {
          const [x, y, z] = rotatePoint(point, -direction);
          return shade([x / scale, y / scale, z / (scale * PHYSICAL_Z)], level);
        },
      };
      materials.set(original, transformedMaterial);
    }
    triangle.material = transformedMaterial;
  }
  return renderMesh(transformed, { pixelScale: SPRITE_PIXEL_SCALE });
}

const POSES = Object.entries(ANIMAL_POSES) as [AnimalPose, (typeof ANIMAL_POSES)[AnimalPose]][];

/** Pure 3D mesh for a zoo animal species in physical tile units (facing +x, ground at z = 0). */
export function animalMesh(
  species: AnimalSpriteKey,
  pose: AnimalPose,
  frame: number,
  variant: AnimalSpriteVariant = 'adult',
): Mesh {
  if (UPGRADED_SPECIES.has(species)) {
    return sculptToPaletteMesh(
      buildUpgradedAnimal(species as UpgradedSpeciesKey, pose, frame, variant),
    );
  }
  return species === 'ostrich' || species === 'penguin'
    ? birdMesh(species, pose, frame)
    : mammalMesh(species, MAMMALS[species], pose, frame);
}

export function animalSprites(): SpriteDef[] {
  const sprites: SpriteDef[] = [];
  for (const { spriteKey } of ANIMAL_PRESENTATIONS) {
    const upgraded = UPGRADED_SPECIES.has(spriteKey);
    const variants: readonly AnimalSpriteVariant[] = SPECIES_WITH_FEMALE_ART.has(spriteKey)
      ? ['adult', 'juvenile', 'female']
      : ['adult', 'juvenile'];
    for (const [pose, { frames }] of POSES) {
      if (upgraded) {
        const key = spriteKey as UpgradedSpeciesKey;
        for (const variant of variants) {
          const scale = variant === 'juvenile' ? 0.67 : 1;
          const sculpted = Array.from({ length: frames }, (_, frame) =>
            buildUpgradedAnimal(key, pose, frame, variant),
          );
          for (let direction = 0; direction < 4; direction++)
            sprites.push({
              key: animalSpriteKey(spriteKey, pose, variant, direction),
              frames: sculpted.map((mesh) => rasterSculptedAnimal(mesh, direction, scale)),
              footprint: { width: 1, height: 1 },
            });
        }
      } else {
        const meshes = Array.from({ length: frames }, (_, frame) =>
          animalMesh(spriteKey, pose, frame),
        );
        for (const juvenile of [false, true])
          for (let direction = 0; direction < 4; direction++)
            sprites.push({
              key: animalSpriteKey(spriteKey, pose, juvenile, direction),
              frames: meshes.map((mesh) => rasterAnimal(mesh, direction, juvenile ? 0.65 : 1)),
              footprint: { width: 1, height: 1 },
            });
      }
    }
  }
  return sprites;
}
