import { beam, box, cylinder, loft, rotateX, translateMesh } from '../mesh';
import type { Mesh, Vec3 } from '../mesh';
import { facilityMaterials as m, gabledRoof, oval } from './facilities/common';

const SPRING_Z = 0.48;
const ARCH_STONES = 11;

function arch(): Mesh {
  const mesh: Mesh = [];
  for (let i = 0; i < ARCH_STONES; i++) {
    const keystone = i === Math.floor(ARCH_STONES / 2);
    const section = (radius: number, angle: number, y: number): Vec3 => [
      radius * Math.cos(angle),
      y,
      SPRING_Z + radius * Math.sin(angle),
    ];
    const a = (i / ARCH_STONES) * Math.PI + 0.009;
    const b = ((i + 1) / ARCH_STONES) * Math.PI - 0.009;
    const inner = keystone ? 0.268 : 0.287;
    const outer = keystone ? 0.415 : 0.385;
    const row = (y: number) => [
      section(inner, a, y),
      section(inner, b, y),
      section(outer, b, y),
      section(outer, a, y),
      section(inner, a, y),
    ];
    const stone = keystone || i % 3 === 0 ? m.white : m.stone;
    mesh.push(
      ...loft(row(-0.192), row(0.192), stone),
      ...loft(row(-0.192).slice(0, 2), row(-0.192).slice(2, 4).reverse(), stone),
      ...loft(row(0.192).slice(0, 2), row(0.192).slice(2, 4).reverse(), stone),
    );
  }
  return mesh;
}

function ticketBooth(x: number): Mesh {
  const mesh: Mesh = [
    ...box([-0.12, -0.215, 0], [0.12, 0.23, 0.066], m.stone),
    ...box([-0.095, -0.17, 0.066], [0.095, 0.18, 0.68], m.brick),
    ...box([-0.11, -0.192, 0.431], [0.11, 0.198, SPRING_Z], m.stone),
    ...box([-0.11, -0.194, 0.64], [0.11, 0.204, 0.675], m.white),
    ...box([-0.086, 0.181, 0.2], [0.086, 0.217, 0.374], m.wood),
    ...box([-0.062, 0.218, 0.25], [0.062, 0.226, 0.35], m.glass),
    ...box([-0.092, 0.219, 0.211], [0.092, 0.251, 0.243], m.wood),
    ...box([-0.019, 0.227, 0.249], [0.019, 0.237, 0.353], m.white),
    ...gabledRoof(0.253, 0.439, 0.675, 0.825, m.green, m.yellow),
  ];
  return translateMesh(mesh, x, 0, 0);
}

function clock(face: number): Mesh {
  const y = face * 0.225;
  return [
    ...translateMesh(
      rotateX(cylinder(0, 0, 0, 0.036, 0.083, 0.083, 16, m.yellow), Math.PI / 2, 0, 0),
      0,
      y + 0.018,
      0.975,
    ),
    ...translateMesh(
      rotateX(cylinder(0, 0, 0, 0.043, 0.063, 0.063, 16, m.white), Math.PI / 2, 0, 0),
      0,
      y + 0.022,
      0.975,
    ),
    ...beam([0, 1.12 * y, 1.021], [0, 1.12 * y, 0.975], 0.018, m.dark),
    ...beam([0, 1.12 * y, 0.975], [0.038, 1.12 * y, 0.955], 0.018, m.dark),
  ];
}

export function parkEntranceMesh(frame: number): Mesh {
  const mesh: Mesh = [
    ...ticketBooth(-0.39),
    ...ticketBooth(0.39),
    ...arch(),
    ...box([-0.287, -0.181, 0.824], [0.287, 0.181, 0.9], m.brick),
    ...gabledRoof(0.64, 0.426, 0.896, 1.145, m.green, m.timber),
    ...clock(-1),
    ...clock(1),
    ...oval([0, 0, 1.162], 0.04, 0.031, m.yellow),
  ];
  for (const face of [-1, 1]) {
    const y = face * 0.204;
    mesh.push(
      ...box([-0.219, y - 0.023, 0.809], [0.219, y + 0.023, 0.888], m.yellow),
      ...box([-0.186, y - 0.028, 0.825], [0.186, y + 0.028, 0.873], m.red),
    );
    for (const x of [-0.137, -0.069, 0, 0.069, 0.137])
      mesh.push(...box([x - 0.013, y - 0.032, 0.834], [x + 0.013, y + 0.032, 0.864], m.white));
    for (const x of [-0.39, 0.39]) {
      mesh.push(
        ...beam([x, y, 0.518], [x, face * 0.275, 0.518], 0.025, m.steel),
        ...oval([x, face * 0.277, 0.485], 0.039, 0.046, frame % 2 ? m.white : m.lamp),
      );
    }
  }
  for (const x of [-0.209, 0.209]) {
    mesh.push(...cylinder(x, 0.05, 0.012, 0.222, 0.035, 0.032, 8, m.steel));
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      mesh.push(
        ...beam(
          [x, 0.05, 0.208],
          [x + Math.cos(a) * 0.104, 0.05 + Math.sin(a) * 0.104, 0.208],
          0.027,
          m.yellow,
        ),
      );
    }
  }
  return mesh;
}
