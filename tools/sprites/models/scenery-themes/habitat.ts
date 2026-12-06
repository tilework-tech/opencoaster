import { beam, box, cylinder, material, polygon, quad } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import { botanicalBarkMaterial, botanicalFoliageMaterial, leafCluster } from '../botanical-trees';

const wood = material(ramp('wood'));
const timber = material(ramp('timber'));
const sand = material(ramp('yellow'));
const stone = material(ramp('stone'));
const teal = material(ramp('blue'));
const grass = material(ramp('grass'));
const leaf = material(ramp('green'));
const litLeaf = material(ramp('green'), { levelBias: 1 });
const blueLeaf = material(ramp('foam'), { levelBias: -1 });
const silver = material(ramp('stone'), { levelBias: 1 });
const canvas = material(ramp('animal-ivory'), { levelBias: 1 });
const shade = material(ramp('timber'), { levelBias: 1 });
const clay = material(ramp('brick'));
const darkClay = material(ramp('brick'), { levelBias: -1 });

/** Uneven, convex layers give canopy clumps and split stone distinct profiles. */
function mound(at: Vec3, radius: Vec3, seed: number, skirts: Material, crown: Material): Mesh {
  const [x, y, z] = at;
  const [rx, ry, rz] = radius;
  const points = (width: number, level: number) =>
    Array.from({ length: 7 }, (_, i): Vec3 => {
      const angle = (i * Math.PI * 2) / 7;
      const rough = 0.77 + hash2(i, seed, 13) * 0.28;
      return [
        x + Math.cos(angle) * rx * width * rough,
        y + Math.sin(angle) * ry * width * rough,
        z + rz * (level + hash2(i, seed, 2) * 0.13),
      ];
    });
  const lower = points(0.76, 0);
  const middle = points(1, 0.42);
  const top = points(0.66, 0.86);
  const mesh = polygon(top, crown);
  for (let i = 0; i < lower.length; i++) {
    const next = (i + 1) % lower.length;
    mesh.push(
      ...quad([lower[i], lower[next], middle[next], middle[i]], skirts),
      ...quad([middle[i], middle[next], top[next], top[i]], i % 3 === 0 ? crown : skirts),
    );
  }
  return mesh;
}

function savannaAcacia(): Mesh {
  const mesh = [
    ...cylinder(0, 0.03, 0, 0.62, 0.077, 0.041, 7, wood),
    ...beam([0, 0.03, 0.31], [-0.29, 0.13, 0.83], 0.074, wood),
    ...beam([0, 0.03, 0.49], [0.29, -0.14, 0.93], 0.067, timber),
    ...beam([0.04, 0, 0.57], [0.11, 0.22, 0.93], 0.05, wood),
    ...beam([-0.14, 0.075, 0.53], [-0.35, -0.13, 0.88], 0.05, wood),
  ];
  for (const [i, [x, y, z, radius]] of [
    [-0.31, 0.12, 0.79, 0.25],
    [-0.27, -0.15, 0.84, 0.24],
    [0.12, 0.23, 0.87, 0.25],
    [0.29, -0.13, 0.88, 0.26],
    [0.06, -0.08, 0.91, 0.27],
  ].entries()) {
    mesh.push(
      ...mound([x, y, z], [radius, radius * 0.81, 0.2], i + 11, grass, leaf),
      ...mound(
        [x + 0.035, y - 0.03, z + 0.12],
        [radius * 0.65, radius * 0.5, 0.085],
        i + 2,
        leaf,
        litLeaf,
      ),
    );
  }
  return mesh;
}

function foldedLeaf(
  root: Vec3,
  tip: Vec3,
  width: number,
  mat: Material,
  highlight: Material,
): Mesh {
  const dx = tip[0] - root[0];
  const dy = tip[1] - root[1];
  const reach = Math.hypot(dx, dy) || 1;
  const mid: Vec3 = [root[0] + dx * 0.55, root[1] + dy * 0.55, (root[2] + tip[2]) * 0.5 + 0.033];
  const left: Vec3 = [mid[0] - (dy * width) / reach, mid[1] + (dx * width) / reach, mid[2] - 0.023];
  const right: Vec3 = [
    mid[0] + (dy * width) / reach,
    mid[1] - (dx * width) / reach,
    mid[2] - 0.023,
  ];
  return [...quad([root, left, tip, mid], mat), ...quad([root, mid, tip, right], highlight)];
}

function fern(): Mesh {
  const mesh: Mesh = [];
  for (let frond = 0; frond < 9; frond++) {
    const angle = (frond * Math.PI * 2) / 9;
    const reach = 0.32 + 0.1 * hash2(frond, 4, 12);
    const height = 0.25 + 0.25 * hash2(frond, 13, 48);
    const x = Math.cos(angle);
    const y = Math.sin(angle);
    const point = (t: number): Vec3 => [
      x * reach * t,
      y * reach * t,
      height * Math.sin(t * Math.PI * 0.66),
    ];
    mesh.push(
      ...beam(point(0), point(0.55), 0.019, grass),
      ...beam(point(0.55), point(1), 0.013, litLeaf),
    );
    for (let i = 0; i < 4; i++) {
      const t = (i + 1) / 5;
      const root = point(t);
      const tip = point(t + 0.18);
      const width = 0.104 * (1 - t * 0.68);
      for (const side of [-1, 1])
        mesh.push(
          ...foldedLeaf(
            root,
            [tip[0] - y * width * side, tip[1] + x * width * side, tip[2] - 0.025],
            width * 0.39,
            leaf,
            litLeaf,
          ),
        );
    }
  }
  return mesh;
}

function agave(): Mesh {
  const mesh: Mesh = [];
  for (let i = 0; i < 13; i++) {
    const angle = i * 2.399963;
    const length = 0.19 + i * 0.016;
    const tip: Vec3 = [Math.cos(angle) * length, Math.sin(angle) * length, 0.75 - i * 0.033];
    mesh.push(
      ...foldedLeaf(
        [0, 0, 0.02],
        tip,
        i < 5 ? 0.057 : 0.078,
        leaf,
        i % 3 === 0 ? blueLeaf : litLeaf,
      ),
    );
  }
  return mesh;
}

function willow(): Mesh {
  // Graceful weeping dwarf willow (strictly <= 0.40 tall to satisfy height=1 clearance):
  // gnarled dark-barked trunk, arching primary limbs, and cascading curtains of silvery-sage willow fronds.
  const bark = botanicalBarkMaterial('wood', [56, 42, 32], [90, 68, 50], [116, 90, 68], {
    seed: 801,
  });
  const willowDeep = botanicalFoliageMaterial('green', [34, 60, 38], [62, 92, 56], [96, 126, 78], {
    seed: 802,
    zMin: 0.04,
    zMax: 0.39,
    freq: 11.0,
    levelBias: -0.2,
  });
  const willowSage = botanicalFoliageMaterial(
    'grass',
    [52, 82, 54],
    [94, 126, 82],
    [144, 170, 118],
    { seed: 803, zMin: 0.06, zMax: 0.4, freq: 11.0 },
  );
  const mesh: Mesh = [
    ...cylinder(0, 0, 0, 0.14, 0.085, 0.055, 8, bark),
    ...leafCluster([0, 0, 0.24], [0.22, 0.2, 0.12], willowSage, willowDeep, 810, 7),
  ];
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2 + 0.25;
    const reach = 0.24 + hash2(i, 1, 5) * 0.14;
    const ax = Math.cos(angle);
    const ay = Math.sin(angle);
    const px = -ay;
    const py = ax;
    const peakZ = 0.22 + hash2(i, 3, 7) * 0.065;
    const archMid: Vec3 = [ax * reach * 0.58, ay * reach * 0.58, peakZ];
    const outerTip: Vec3 = [ax * reach, ay * reach, 0.05 + (i % 2) * 0.03];
    // Arching woody willow bough
    mesh.push(...beam([0, 0, 0.11], archMid, 0.026, bark));
    // Soft upper foliage puff over the arching limb (strictly <= 0.395 <= 1/PHYSICAL_Z)
    mesh.push(
      ...leafCluster(
        [ax * reach * 0.62, ay * reach * 0.62, peakZ + 0.01],
        [0.14, 0.13, 0.075],
        i % 2 === 0 ? willowSage : willowDeep,
        willowDeep,
        820 + i,
        6,
      ),
    );
    // Cascading drooping weeping-willow frond curtains hanging from the arch toward the ground!
    for (const s of [-0.055, 0, 0.055]) {
      const top: Vec3 = [archMid[0] + px * s, archMid[1] + py * s, peakZ + 0.01];
      const mid: Vec3 = [
        ax * reach * 0.88 + px * s * 1.15,
        ay * reach * 0.88 + py * s * 1.15,
        peakZ * 0.58,
      ];
      const bot: Vec3 = [outerTip[0] + px * s * 0.9, outerTip[1] + py * s * 0.9, outerTip[2]];
      const w = 0.036;
      mesh.push(
        ...quad(
          [
            [top[0] - px * w, top[1] - py * w, top[2]],
            [top[0] + px * w, top[1] + py * w, top[2]],
            [mid[0] + px * w * 0.9, mid[1] + py * w * 0.9, mid[2]],
            [mid[0] - px * w * 0.9, mid[1] - py * w * 0.9, mid[2]],
          ],
          s === 0 ? willowSage : willowDeep,
        ),
        ...polygon(
          [
            [mid[0] - px * w * 0.85, mid[1] - py * w * 0.85, mid[2]],
            [mid[0] + px * w * 0.85, mid[1] + py * w * 0.85, mid[2]],
            bot,
          ],
          willowDeep,
        ),
      );
    }
  }
  return mesh;
}

function wetlandRushes(): Mesh {
  const mesh: Mesh = [];
  for (let i = 0; i < 14; i++) {
    const angle = i * 2.399963;
    const reach = 0.11 + hash2(i, 4, 12) * 0.2;
    const x = Math.cos(angle) * reach;
    const y = Math.sin(angle) * reach;
    const z = 0.34 + hash2(i, 1, 8) * 0.39;
    const middle: Vec3 = [x * 0.65, y * 0.65, z * 0.51];
    mesh.push(
      ...beam([x * 0.41, y * 0.41, 0], middle, 0.026, grass),
      ...beam(middle, [x, y, z], 0.019, litLeaf),
      ...foldedLeaf([x * 0.4, y * 0.4, 0.035], [x * 1.26, y * 1.26, z * 0.58], 0.033, grass, leaf),
    );
    if (i % 2 === 0) {
      mesh.push(
        ...cylinder(x, y, z - 0.11, z - 0.01, 0.028, 0.026, 6, wood),
        ...cylinder(x, y, z - 0.013, z + 0.022, 0.028, 0.009, 6, timber),
      );
    }
  }
  return mesh;
}

function sandstone(): Mesh {
  return [
    ...mound([0.01, 0.025, 0], [0.43, 0.37, 0.23], 7, clay, timber),
    ...mound([-0.062, -0.04, 0.13], [0.365, 0.28, 0.24], 14, timber, canvas),
    ...mound([-0.16, -0.04, 0.31], [0.275, 0.23, 0.28], 21, clay, timber),
    ...mound([0.24, 0.205, 0.01], [0.17, 0.13, 0.14], 51, timber, shade),
    ...mound([-0.24, -0.24, 0.01], [0.15, 0.12, 0.14], 15, clay, timber),
  ];
}

function shadeCanopy(): Mesh {
  const roof = (x: number, y: number): Vec3 => [x, y, 1.11 - y * 0.12 - Math.abs(y) * 0.47];
  const mesh: Mesh = [];
  for (const x of [-0.41, 1.41]) {
    for (const y of [-0.37, 0.37]) {
      const top = roof(x, y);
      mesh.push(
        ...box([x - 0.048, y - 0.048, 0], [x + 0.048, y + 0.048, 0.083], clay),
        ...beam([x, y, 0.04], top, 0.077, wood),
        ...beam(
          [x, y, top[2] - 0.24],
          [x + (x > 0 ? -0.22 : 0.22), y, top[2] - 0.04],
          0.039,
          timber,
        ),
      );
    }
  }
  for (const y of [-0.42, 0, 0.42])
    mesh.push(...beam(roof(-0.47, y), roof(1.47, y), 0.038, timber));
  for (let i = 0; i < 8; i++) {
    const x = -0.47 + (i * 1.94) / 8;
    const next = x + 1.94 / 8;
    const fabric = i % 2 === 0 ? canvas : shade;
    for (const [a, b] of [
      [-0.42, 0],
      [0, 0.42],
    ])
      mesh.push(...quad([roof(x, a), roof(next, a), roof(next, b), roof(x, b)], fabric));
  }
  return mesh;
}

function timberDen(): Mesh {
  const mesh: Mesh = [
    ...box([-0.46, -0.39, 0], [-0.38, 0.39, 0.44], wood),
    ...box([-0.46, -0.4, 0], [0.37, 0.4, 0.07], darkClay),
  ];
  for (let course = 0; course < 5; course++) {
    const z = 0.097 + course * 0.073;
    for (const y of [-0.34, 0.34])
      mesh.push(...beam([-0.44, y, z], [0.4, y, z], 0.071, course % 2 ? timber : wood));
  }
  for (const y of [-0.29, 0.29])
    mesh.push(...box([0.32, y - 0.055, 0.04], [0.433, y + 0.055, 0.49], timber));
  const roof = (x: number, y: number): Vec3 => [x, y, 0.76 - Math.abs(y) * 0.57];
  for (let i = 0; i < 6; i++) {
    const x = -0.49 + i * 0.16;
    for (const side of [-1, 1]) {
      const eave = side * 0.46;
      mesh.push(
        ...quad(
          [roof(x, 0), roof(x + 0.16, 0), roof(x + 0.16, eave), roof(x, eave)],
          i % 3 ? clay : darkClay,
        ),
      );
      mesh.push(...beam(roof(x, 0), roof(x, eave), 0.021, darkClay));
    }
  }
  mesh.push(...beam(roof(-0.49, 0), roof(0.48, 0), 0.035, clay));
  return mesh;
}

function feeder(): Mesh {
  const mesh: Mesh = [];
  for (const x of [-0.26, 0.26]) {
    mesh.push(
      ...box([x - 0.041, -0.13, 0], [x + 0.041, 0.13, 0.21], wood),
      ...box([x - 0.049, -0.141, 0.055], [x + 0.049, 0.141, 0.1], silver),
    );
  }
  mesh.push(
    ...box([-0.36, -0.19, 0.16], [0.36, 0.19, 0.22], wood),
    ...box([-0.31, -0.14, 0.22], [0.31, 0.14, 0.247], darkClay),
    ...box([-0.37, -0.2, 0.22], [0.37, -0.143, 0.333], timber),
    ...box([-0.37, 0.143, 0.22], [0.37, 0.2, 0.333], timber),
    ...box([-0.37, -0.14, 0.22], [-0.31, 0.14, 0.333], timber),
    ...box([0.31, -0.14, 0.22], [0.37, 0.14, 0.333], timber),
  );
  for (const y of [-0.184, 0.184])
    mesh.push(...beam([-0.35, y, 0.319], [0.35, y, 0.319], 0.031, silver));
  return mesh;
}

function playBall(): Mesh {
  const red = material(ramp('red'));
  const radii = [0.055, 0.125, 0.165, 0.17, 0.154, 0.111, 0.03];
  return radii
    .slice(1)
    .flatMap((radius, i) =>
      cylinder(0, 0, i * 0.052, (i + 1) * 0.052, radii[i]!, radius, 12, i === 3 ? sand : red),
    );
}

function climbingFrame(): Mesh {
  const mesh: Mesh = [
    ...box([-0.36, -0.29, 0.8], [0.36, 0.29, 0.88], timber),
    ...beam([-0.34, -0.28, 0.3], [0.34, -0.28, 0.8], 0.065, wood),
  ];
  for (const x of [-0.31, 0.31])
    for (const y of [-0.26, 0.26]) mesh.push(...cylinder(x, y, 0, 0.97, 0.049, 0.044, 6, wood));
  for (const z of [0.2, 0.4, 0.6])
    mesh.push(...beam([0.31, -0.26, z], [0.31, 0.26, z], 0.06, timber));
  return mesh;
}

function scratchingPost(): Mesh {
  const mesh: Mesh = [
    ...box([-0.23, -0.23, 0], [0.23, 0.23, 0.07], timber),
    ...cylinder(0, 0, 0.07, 0.72, 0.083, 0.081, 8, wood),
    ...cylinder(0, 0, 0.69, 0.76, 0.12, 0.115, 8, timber),
  ];
  for (let z = 0.15; z < 0.65; z += 0.043)
    mesh.push(...cylinder(0, 0, z, z + 0.031, 0.102, 0.098, 8, sand));
  return mesh;
}

function wallowingTrough(): Mesh {
  return [
    ...box([-0.38, -0.25, 0], [0.38, 0.25, 0.11], stone),
    ...box([-0.31, -0.18, 0.11], [0.31, 0.18, 0.145], teal),
    ...box([-0.38, -0.25, 0.11], [0.38, -0.18, 0.2], stone),
    ...box([-0.38, 0.18, 0.11], [0.38, 0.25, 0.2], stone),
    ...box([-0.38, -0.18, 0.11], [-0.31, 0.18, 0.2], stone),
    ...box([0.31, -0.18, 0.11], [0.38, 0.18, 0.2], stone),
    ...box([-0.2, -0.02, 0.144], [-0.03, -0.003, 0.15], canvas),
    ...box([0.04, 0.08, 0.144], [0.23, 0.096, 0.15], canvas),
  ];
}

export const HABITAT_MODELS: Readonly<Record<string, () => Mesh>> = {
  'savanna-acacia': savannaAcacia,
  'broadleaf-fern': fern,
  'tundra-willow': willow,
  'desert-agave': agave,
  'wetland-rushes': wetlandRushes,
  'sandstone-outcrop': sandstone,
  'shade-canopy': shadeCanopy,
  'timber-den': timberDen,
  'exhibit-feeder': feeder,
  'play-ball': playBall,
  'climbing-frame': climbingFrame,
  'scratching-post': scratchingPost,
  'wallowing-trough': wallowingTrough,
};
