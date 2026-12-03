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
