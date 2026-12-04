import { ANIMAL_PRESENTATIONS } from '../../../src/sim/zoo/animal-presentation';
import type { AnimalSpriteKey } from '../../../src/sim/zoo/animal-presentation';
import { ANIMAL_POSES, animalSpriteKey } from '../../../src/render/animal-art';
import type { AnimalPose } from '../../../src/render/animal-art';
import { beam, mapMesh, material, physicalToLevels, quad, rotateMesh } from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import type { SpriteDef } from '../output';
import { ramp } from '../palette';
import { renderMesh } from '../raster';

const DARK = material(ramp('gloom'));
const LIGHT = material(ramp('white'));
const HORN = material(ramp('timber'));
const BEAK = material(ramp('orange'));
// The second pose is the square stance also used when an animal is idle.
const WALK_STRIDE = [1, 0, -1, -0.38];

interface Mammal {
  coat: string;
  accent: string;
  body: Vec3;
  head: Vec3;
  legs: number;
  neck: number;
  ears: number;
  tail: number;
  pattern?: 'stripes' | 'spots';
}

const MAMMALS = {
  lion: {
    coat: 'timber',
    accent: 'wood',
    body: [0.27, 0.12, 0.13],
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
    pattern: 'stripes',
  },
  elephant: {
    coat: 'steel',
    accent: 'stone',
    body: [0.36, 0.22, 0.25],
    head: [0.15, 0.14, 0.15],
    legs: 0.29,
    neck: 0.13,
    ears: 0.15,
    tail: 0.23,
  },
  giraffe: {
    coat: 'timber',
    accent: 'wood',
    body: [0.29, 0.13, 0.15],
    head: [0.1, 0.07, 0.075],
    legs: 0.56,
    neck: 0.52,
    ears: 0.053,
    tail: 0.28,
    pattern: 'spots',
  },
  bison: {
    coat: 'wood',
    accent: 'gloom',
    body: [0.3, 0.16, 0.17],
    head: [0.14, 0.1, 0.11],
    legs: 0.23,
    neck: 0.1,
    ears: 0.042,
    tail: 0.15,
  },
  moose: {
    coat: 'wood',
    accent: 'dirt',
    body: [0.32, 0.14, 0.17],
    head: [0.16, 0.065, 0.09],
    legs: 0.37,
    neck: 0.23,
    ears: 0.06,
    tail: 0.08,
  },
  'brown-bear': {
    coat: 'wood',
    accent: 'dirt',
    body: [0.27, 0.17, 0.16],
    head: [0.105, 0.1, 0.09],
    legs: 0.14,
    neck: 0.1,
    ears: 0.05,
    tail: 0.05,
  },
  'gray-wolf': {
    coat: 'steel',
    accent: 'stone',
    body: [0.23, 0.09, 0.1],
    head: [0.1, 0.06, 0.08],
    legs: 0.2,
    neck: 0.1,
    ears: 0.062,
    tail: 0.22,
  },
  'red-fox': {
    coat: 'orange',
    accent: 'gloom',
    body: [0.17, 0.065, 0.073],
    head: [0.073, 0.051, 0.058],
    legs: 0.13,
    neck: 0.074,
    ears: 0.07,
    tail: 0.21,
  },
  'snow-leopard': {
    coat: 'white',
    accent: 'steel',
    body: [0.23, 0.11, 0.1],
    head: [0.09, 0.075, 0.075],
    legs: 0.16,
    neck: 0.09,
    ears: 0.037,
    tail: 0.3,
    pattern: 'spots',
  },
} satisfies Record<Exclude<AnimalSpriteKey, 'ostrich' | 'penguin'>, Mammal>;

type Coat = (ring: number, side: number) => Material;

/** Faceted ellipsoid with rings running along the animal's forward axis. */
function oval(at: Vec3, radius: Vec3, coat: Material | Coat, rings = 6): Mesh {
  const sides = 8;
  const point = (ring: number, side: number): Vec3 => {
    const along = (ring * Math.PI) / rings;
    const around = (side * 2 * Math.PI) / sides;
    return [
      at[0] + radius[0] * Math.cos(along),
      at[1] + radius[1] * Math.sin(along) * Math.cos(around),
      at[2] + radius[2] * Math.sin(along) * Math.sin(around),
    ];
  };
  const mesh: Mesh = [];
  for (let ring = 0; ring < rings; ring++)
    for (let side = 0; side < sides; side++)
      mesh.push(
        ...quad(
          [
            point(ring, side),
            point(ring + 1, side),
            point(ring + 1, side + 1),
            point(ring, side + 1),
          ],
          typeof coat === 'function' ? coat(ring, side) : coat,
        ),
      );
  return mesh;
}

// Crouch, spring, tuck the feet, and land.
const PLAY_LIFT = [-0.025, 0.1, 0.065, 0.015];

function mammalMesh(key: keyof typeof MAMMALS, def: Mammal, pose: AnimalPose, frame: number): Mesh {
  const coat = material(ramp(def.coat));
  const accent = material(ramp(def.accent));
  const asleep = pose === 'sleep';
  const eating = pose === 'eat';
  const playing = pose === 'play';
  const lift = playing ? PLAY_LIFT[frame]! : 0;
  const stride = pose === 'walk' || playing ? WALK_STRIDE[frame]! : 0;
  const breath = asleep ? frame * 0.024 : 0;
  const [length, width, depth] = def.body;
  const [headLength, headWidth, headHeight] = def.head;
  const bodyZ = (asleep ? 0.026 : def.legs) + depth + breath / 2 + lift;
  const shoulder: Vec3 = [length * 0.63, 0, bodyZ + depth * 0.22];
  const head: Vec3 = [
    length * (eating ? 1.03 : asleep ? 0.82 : 0.98) + (eating ? def.neck * 0.4 : 0),
    asleep ? width * 0.52 : 0,
    eating
      ? headHeight + 0.025 + [0.04, 0.015, 0][frame]!
      : bodyZ + (asleep ? -depth * 0.44 : def.neck) + (playing ? stride * 0.045 : 0),
  ];
  const patterned: Coat = (ring, side) => {
    if (def.pattern === 'stripes') return ring % 3 === 1 ? accent : coat;
    return (ring * 7 + side * 3) % 5 === 1 ? accent : coat;
  };
  const mesh = oval(
    [0, 0, bodyZ],
    [length, width, depth + breath],
    def.pattern ? patterned : coat,
    14,
  );
  mesh.push(...beam(shoulder, head, headWidth * 1.3, coat));
  if (key === 'lion' || key === 'bison')
    mesh.push(
      ...oval(
        [shoulder[0] + 0.018, 0, (shoulder[2] + head[2]) / 2],
        [length * 0.47, width * 1.08, depth * 1.13],
        accent,
      ),
    );
  mesh.push(...oval(head, def.head, coat));
  const snout: Vec3 = [head[0] + headLength * 0.78, head[1], head[2] - headHeight * 0.22];
  mesh.push(
    ...oval(
      snout,
      [headLength * 0.55, headWidth * 0.73, headHeight * 0.53],
      key === 'red-fox' || key === 'snow-leopard' ? LIGHT : coat,
    ),
  );
  if (key !== 'elephant')
    mesh.push(
      ...oval(
        [snout[0] + headLength * 0.44, snout[1], snout[2] + 0.005],
        [0.017, headWidth * 0.44, 0.013],
        DARK,
        4,
      ),
    );

  for (const side of [-1, 1]) {
    if (key === 'elephant') {
      mesh.push(
        ...oval(
          [head[0] - headLength * 0.35, head[1] + side * headWidth * 0.91, head[2]],
          [0.063, 0.05, def.ears],
          accent,
        ),
      );
      mesh.push(
        ...beam(
          [snout[0], side * headWidth * 0.62, snout[2] - 0.07],
          [snout[0] + 0.12, side * headWidth * 0.73, snout[2] - 0.09],
          0.022,
          LIGHT,
        ),
      );
    } else {
      const ear: Vec3 = [
        head[0] - headLength * 0.45,
        head[1] + side * headWidth * 0.73,
        head[2] + headHeight * 0.65,
      ];
      mesh.push(...oval(ear, [def.ears * 0.45, def.ears * 0.53, def.ears], coat, 4));
      if (key === 'giraffe' || key === 'bison' || key === 'moose') {
        const spread = key === 'moose' ? 0.16 : key === 'bison' ? 0.085 : 0.012;
        const tine: Vec3 = [ear[0] - spread * 0.26, ear[1] + side * spread, ear[2] + 0.057];
        mesh.push(...beam(ear, tine, key === 'moose' ? 0.028 : 0.024, HORN));
        if (key === 'moose')
          mesh.push(
            ...beam(tine, [tine[0] + 0.04, tine[1] + side * 0.034, tine[2] + 0.075], 0.017, HORN),
          );
      }
    }
    if (!asleep)
      mesh.push(
        ...oval(
          [
            head[0] + headLength * 0.4,
            head[1] + side * headWidth * 0.9,
            head[2] + headHeight * 0.25,
          ],
          [0.016, 0.009, 0.012],
          DARK,
          4,
        ),
      );
    for (const end of [-1, 1]) {
      const gait = end * side * stride;
      const hip: Vec3 = [end * length * 0.62, side * width * 0.63, bodyZ - depth * 0.43];
      const foot: Vec3 = [
        hip[0] + (asleep ? -end * length * 0.33 : gait * def.legs * 0.36),
        hip[1] + (asleep ? side * 0.04 : 0),
        asleep ? 0.035 : Math.max(0, gait) * def.legs * 0.15 + 0.018 + Math.max(0, lift * 0.8),
      ];
      const legWidth = width * (key === 'elephant' ? 0.57 : 0.49);
      mesh.push(...beam(hip, foot, legWidth, coat));
      mesh.push(
        ...oval(
          foot,
          [legWidth * 0.78, legWidth * 0.53, Math.min(foot[2], legWidth * 0.48)],
          accent,
          4,
        ),
      );
    }
  }

  if (key === 'elephant') {
    const bend: Vec3 = [snout[0] + 0.04, snout[1], Math.max(0.08, snout[2] - 0.19)];
    const tip: Vec3 = [bend[0] + 0.075 + stride * 0.024, bend[1], Math.max(0.036, bend[2] - 0.07)];
    mesh.push(...beam(snout, bend, 0.1, coat), ...beam(bend, tip, 0.066, coat));
    mesh.push(...oval(tip, [0.042, 0.033, 0.034], coat, 4));
  }
  const rump: Vec3 = [-length * 0.88, 0, bodyZ + depth * 0.2];
  const tail: Vec3 = [
    rump[0] - def.tail * (asleep ? 0.45 : 0.82),
    def.tail * (asleep ? 0.6 : 0.18 * stride),
    asleep ? 0.044 : Math.max(0.053, bodyZ - def.tail * 0.44),
  ];
  const bushy = key === 'red-fox' || key === 'snow-leopard' || key === 'gray-wolf';
  mesh.push(...beam(rump, tail, bushy ? width * 0.68 : 0.026, coat));
  if (def.tail > 0.13)
    mesh.push(
      ...oval(tail, [0.046, bushy ? 0.04 : 0.027, 0.025], key === 'red-fox' ? LIGHT : accent, 4),
    );
  return mesh;
}

function birdMesh(key: 'ostrich' | 'penguin', pose: AnimalPose, frame: number): Mesh {
  const tall = key === 'ostrich';
  const asleep = pose === 'sleep';
  const eating = pose === 'eat';
  const playing = pose === 'play';
  const lift = playing ? PLAY_LIFT[frame]! : 0;
  const stride = pose === 'walk' || playing ? WALK_STRIDE[frame]! : 0;
  const bodyZ = (asleep ? 0.13 + frame * 0.016 : tall ? 0.4 : 0.18) + lift;
  const body: Vec3 = [0, 0, bodyZ];
  const head: Vec3 = [
    eating ? (tall ? 0.32 : 0.15) : asleep ? 0.13 : tall ? 0.15 : 0.04,
    asleep ? 0.052 : 0,
    (eating ? [0.13, 0.088, 0.068][frame]! : asleep ? 0.21 : tall ? 0.75 : 0.36) + lift,
  ];
  const darkCoat = material(ramp(tall ? 'asphalt' : 'steel'));
  const neck = tall ? material(ramp('skin')) : darkCoat;
  const bodyRadius: Vec3 = tall ? [0.22, 0.125, 0.13] : [0.105, 0.1, 0.15];
  const mesh = oval(
    body,
    [bodyRadius[0], bodyRadius[1], bodyRadius[2] + (asleep ? frame * 0.01 : 0)],
    darkCoat,
  );
  if (tall) {
    mesh.push(...oval([-0.17, 0, bodyZ + 0.055], [0.105, 0.116, 0.073], LIGHT));
    mesh.push(...beam([0.115, 0, bodyZ + 0.03], head, 0.059, neck));
  } else {
    mesh.push(...oval([0.059, 0, bodyZ - 0.008], [0.065, 0.084, 0.116], LIGHT));
    mesh.push(...beam(body, head, 0.09, darkCoat));
  }
  mesh.push(...oval(head, tall ? [0.058, 0.037, 0.043] : [0.068, 0.066, 0.066], neck));
  mesh.push(
    ...beam(
      [head[0] + 0.03, head[1], head[2] - 0.018],
      [head[0] + 0.1, head[1], head[2] - (eating ? 0.043 : 0.025)],
      0.032,
      BEAK,
    ),
  );
  for (const side of [-1, 1]) {
    if (!asleep)
      mesh.push(
        ...oval(
          [head[0] + 0.025, head[1] + side * (tall ? 0.034 : 0.06), head[2] + 0.012],
          [0.013, 0.011, 0.013],
          DARK,
          4,
        ),
      );
    const gait = side * stride;
    const foot: Vec3 = [
      gait * (tall ? 0.125 : 0.048),
      side * 0.061,
      0.017 + Math.max(0, lift * 0.8),
    ];
    mesh.push(
      ...beam([0, side * 0.064, bodyZ * 0.85], foot, tall ? 0.032 : 0.043, tall ? neck : BEAK),
    );
    mesh.push(...oval(foot, [0.049, 0.026, 0.017], BEAK, 4));
    const wing: Vec3 = [-0.009, side * bodyRadius[1] * 0.95, bodyZ + 0.019];
    if (tall) mesh.push(...oval(wing, [0.134, 0.046, 0.063], LIGHT));
    else
      mesh.push(
        ...beam(
          wing,
          [-0.042 + gait * 0.019, side * (playing ? 0.2 : 0.146), bodyZ - 0.098 + lift],
          0.049,
          darkCoat,
        ),
      );
  }
  return mesh;
}

const POSES = Object.entries(ANIMAL_POSES) as [AnimalPose, (typeof ANIMAL_POSES)[AnimalPose]][];

export function animalSprites(): SpriteDef[] {
  const sprites: SpriteDef[] = [];
  for (const { spriteKey } of ANIMAL_PRESENTATIONS)
    for (const [pose, { frames }] of POSES) {
      const meshes = Array.from({ length: frames }, (_, frame) =>
        spriteKey === 'ostrich' || spriteKey === 'penguin'
          ? birdMesh(spriteKey, pose, frame)
          : mammalMesh(spriteKey, MAMMALS[spriteKey], pose, frame),
      ).map(physicalToLevels);
      for (const juvenile of [false, true]) {
        // Scale before rasterizing so the sprite and its per-pixel heights stay aligned.
        const scaled = juvenile
          ? meshes.map((mesh) => mapMesh(mesh, ([x, y, z]) => [x * 0.65, y * 0.65, z * 0.65]))
          : meshes;
        for (let direction = 0; direction < 4; direction++)
          sprites.push({
            key: animalSpriteKey(spriteKey, pose, juvenile, direction),
            frames: scaled.map((mesh) => renderMesh(rotateMesh(mesh, direction))),
            footprint: { width: 1, height: 1 },
          });
      }
    }
  return sprites;
}
