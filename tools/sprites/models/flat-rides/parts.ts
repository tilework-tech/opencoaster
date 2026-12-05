import { box, cylinder, material, quad } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { ramp } from '../../palette';

const mat = (name: string, finish?: Material['finish']): Material =>
  material(ramp(name), { finish });

/** Shared materials for the flat-ride models in this folder. */
export const M = {
  white: mat('white'),
  red: mat('red'),
  blue: mat('blue'),
  yellow: mat('yellow'),
  green: mat('green'),
  orange: mat('orange'),
  pink: mat('pink'),
  purple: mat('purple'),
  steel: mat('steel', 'metal'),
  wood: mat('wood', 'wood'),
  timber: mat('timber', 'wood'),
  glass: mat('glass', 'glass'),
  stone: mat('stone', 'masonry'),
  brick: mat('brick', 'masonry'),
  paving: mat('paving'),
  asphalt: mat('asphalt'),
  gloom: mat('gloom'),
  lit: material(ramp('yellow'), { fixedLevel: 4 }),
} as const;

export const TAU = Math.PI * 2;

/** Colours handed out to cars and seats in turn. */
export const CAR_COLOURS: readonly Material[] = [
  M.red,
  M.blue,
  M.yellow,
  M.green,
  M.orange,
  M.purple,
  M.pink,
];

/** Rectangular plinth `width` x `length`, centred on the origin, `height` tall. */
export function plinth(width: number, length: number, height: number, m: Material = M.stone): Mesh {
  return box([-width / 2, -length / 2, 0], [width / 2, length / 2, height], m);
}

/** A row of bulbs along a line; bulb `i` is lit when `(i + frame) % period === 0` and frame >= 0. */
export function bulbs(
  from: Vec3,
  to: Vec3,
  count: number,
  frame: number,
  period = 8,
  size = 0.05,
): Mesh {
  const out: Mesh = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const x = from[0] + (to[0] - from[0]) * t;
    const y = from[1] + (to[1] - from[1]) * t;
    const z = from[2] + (to[2] - from[2]) * t;
    const on = frame >= 0 && (i + frame) % period === 0;
    out.push(
      ...box(
        [x - size / 2, y - size / 2, z - size / 2],
        [x + size / 2, y + size / 2, z + size / 2],
        on ? M.lit : M.white,
      ),
    );
  }
  return out;
}

/** Vertical cylinder wall whose panels alternate between two materials. */
export function stripedWall(
  r: number,
  z0: number,
  z1: number,
  segments: number,
  a: Material,
  b: Material,
): Mesh {
  const out: Mesh = [];
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * TAU;
    const a1 = ((i + 1) / segments) * TAU;
    out.push(
      ...quad(
        [
          [Math.cos(a0) * r, Math.sin(a0) * r, z0],
          [Math.cos(a1) * r, Math.sin(a1) * r, z0],
          [Math.cos(a1) * r, Math.sin(a1) * r, z1],
          [Math.cos(a0) * r, Math.sin(a0) * r, z1],
        ],
        i % 2 === 0 ? a : b,
      ),
    );
  }
  return out;
}

/** Slim vertical post. */
export function post(
  x: number,
  y: number,
  z0: number,
  z1: number,
  radius: number,
  m: Material,
): Mesh {
  return cylinder(x, y, z0, z1, radius, radius, 6, m);
}
