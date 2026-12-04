import { beam, box, cylinder, material, quad } from '../../mesh';
import type { Mesh, Vec3 } from '../../mesh';
import { ramp } from '../../palette';

const wood = material(ramp('wood'));
const timber = material(ramp('timber'));
const grass = material(ramp('grass'));
const leaf = material(ramp('green'));
const teal = material(ramp('blue'));
const stone = material(ramp('stone'));
const sand = material(ramp('yellow'));
const canvas = material(ramp('white'));
const clay = material(ramp('brick'));

function savannaAcacia(): Mesh {
  return [
    ...cylinder(0, 0, 0, 0.68, 0.07, 0.04, 6, wood),
    ...beam([0, 0, 0.39], [-0.25, 0.06, 0.77], 0.055, wood),
    ...beam([0, 0, 0.58], [0.23, -0.1, 0.82], 0.045, wood),
    ...cylinder(-0.21, 0.08, 0.74, 0.95, 0.26, 0.18, 7, grass),
    ...cylinder(0.17, -0.08, 0.79, 1.02, 0.32, 0.22, 8, leaf),
  ];
}

function rosette(
  count: number,
  reach: number,
  top: number,
  mat: ReturnType<typeof material>,
): Mesh {
  const mesh: Mesh = [];
  for (let i = 0; i < count; i++) {
    const angle = (i * 2 * Math.PI) / count;
    const x = Math.cos(angle);
    const y = Math.sin(angle);
    const tip = reach * (i % 2 === 0 ? 1 : 0.75);
    const mid = tip * 0.48;
    const z = top * (i % 2 === 0 ? 1 : 0.76);
    mesh.push(
      ...quad(
        [
          [0, 0, 0.03],
          [x * mid - y * 0.1, y * mid + x * 0.1, z * 0.75],
          [x * tip, y * tip, z],
          [x * mid + y * 0.1, y * mid - x * 0.1, z * 0.75],
        ],
        mat,
      ),
    );
  }
  return mesh;
}

function wetlandRushes(): Mesh {
  const stems: readonly Vec3[] = [
    [-0.18, 0.14, 0.54],
    [-0.12, -0.07, 0.65],
    [0.06, 0.03, 0.71],
    [0.18, -0.11, 0.58],
    [0.16, 0.16, 0.51],
    [-0.14, -0.19, 0.45],
    [0.03, -0.22, 0.52],
  ];
  return stems.flatMap(([x, y, z]) => [
    ...beam([x * 0.45, y * 0.45, 0], [x, y, z], 0.035, grass),
    ...cylinder(x, y, z - 0.12, z, 0.035, 0.027, 5, sand),
  ]);
}

function shadeCanopy(): Mesh {
  const low: Vec3 = [-0.44, -0.42, 0.81];
  const high: Vec3 = [-0.44, 0.42, 1.17];
  const farLow: Vec3 = [1.44, -0.42, 0.81];
  const farHigh: Vec3 = [1.44, 0.42, 1.17];
  return [
    ...box([-0.4, -0.38, 0], [-0.33, -0.31, 0.85], wood),
    ...box([1.33, -0.38, 0], [1.4, -0.31, 0.85], wood),
    ...box([-0.4, 0.31, 0], [-0.33, 0.38, 1.16], wood),
    ...box([1.33, 0.31, 0], [1.4, 0.38, 1.16], wood),
    ...quad([low, farLow, farHigh, high], canvas),
    ...beam(low, farLow, 0.035, timber),
    ...beam(high, farHigh, 0.035, timber),
  ];
}

function timberDen(): Mesh {
  return [
    ...box([-0.46, -0.41, 0], [-0.35, 0.41, 0.46], wood),
    ...box([-0.35, -0.41, 0], [0.4, -0.31, 0.46], timber),
    ...box([-0.35, 0.31, 0], [0.4, 0.41, 0.46], timber),
    ...quad(
      [
        [-0.48, -0.47, 0.47],
        [0.46, -0.47, 0.47],
        [0.46, 0, 0.76],
        [-0.48, 0, 0.76],
      ],
      clay,
    ),
    ...quad(
      [
        [-0.48, 0, 0.76],
        [0.46, 0, 0.76],
        [0.46, 0.47, 0.47],
        [-0.48, 0.47, 0.47],
      ],
      clay,
    ),
  ];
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
  'broadleaf-fern': () => rosette(9, 0.41, 0.47, leaf),
  'tundra-willow': () => [
    ...cylinder(-0.16, 0.03, 0, 0.29, 0.22, 0.18, 6, grass),
    ...cylinder(0.15, -0.06, 0.03, 0.4, 0.24, 0.14, 7, grass),
    ...cylinder(0.13, 0.21, 0, 0.24, 0.15, 0.13, 6, leaf),
  ],
  'desert-agave': () => rosette(7, 0.36, 0.73, teal),
  'wetland-rushes': wetlandRushes,
  'sandstone-outcrop': () => [
    ...cylinder(-0.03, 0, 0, 0.17, 0.39, 0.4, 6, stone),
    ...cylinder(-0.04, 0.01, 0.17, 0.36, 0.4, 0.32, 6, sand),
    ...cylinder(-0.05, 0.02, 0.36, 0.52, 0.32, 0.24, 6, clay),
  ],
  'shade-canopy': shadeCanopy,
  'timber-den': timberDen,
  'play-ball': playBall,
  'climbing-frame': climbingFrame,
  'scratching-post': scratchingPost,
  'wallowing-trough': wallowingTrough,
  'exhibit-feeder': () => [
    ...box([-0.29, -0.12, 0], [-0.22, 0.12, 0.21], wood),
    ...box([0.22, -0.12, 0], [0.29, 0.12, 0.21], wood),
    ...box([-0.35, -0.18, 0.18], [0.35, 0.18, 0.24], timber),
    ...box([-0.35, -0.18, 0.24], [0.35, -0.13, 0.32], timber),
    ...box([-0.35, 0.13, 0.24], [0.35, 0.18, 0.32], timber),
    ...box([-0.35, -0.13, 0.24], [-0.3, 0.13, 0.32], timber),
    ...box([0.3, -0.13, 0.24], [0.35, 0.13, 0.32], timber),
  ],
};
