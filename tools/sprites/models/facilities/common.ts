import { beam, box, cylinder, material, polygon, quad } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { ramp } from '../../palette';

export type FacilityModel = {
  key: string;
  frames: number;
  build: (frame: number) => Mesh;
};

export const facilityMaterials = {
  wood: material(ramp('wood'), { finish: 'wood' }),
  timber: material(ramp('timber'), { finish: 'wood' }),
  red: material(ramp('red')),
  orange: material(ramp('orange')),
  yellow: material(ramp('yellow'), { finish: 'metal' }),
  green: material(ramp('green')),
  blue: material(ramp('blue')),
  purple: material(ramp('purple')),
  pink: material(ramp('pink')),
  white: material(ramp('white')),
  stone: material(ramp('stone'), { finish: 'masonry' }),
  brick: material(ramp('brick'), { finish: 'masonry' }),
  steel: material(ramp('steel'), { finish: 'metal' }),
  glass: material(ramp('glass'), { finish: 'glass' }),
  dark: material(ramp('gloom')),
  lamp: material(ramp('yellow'), { fixedLevel: 4 }),
};

const m = facilityMaterials;

/** The serving face is +Y. Leave the upper front open so the counter has actual depth. */
export function counterBooth(wall: Material, trim: Material, frame: number): Mesh {
  const mesh: Mesh = [
    ...box([-0.4, -0.36, 0], [0.4, 0.38, 0.045], m.stone),
    ...box([-0.35, -0.32, 0.045], [0.35, 0.31, 0.19], wall),
    ...box([-0.34, -0.32, 0.19], [0.34, -0.22, 0.39], m.dark),
    ...box([-0.35, -0.27, 0.19], [-0.27, 0.31, 0.4], wall),
    ...box([0.27, -0.27, 0.19], [0.35, 0.31, 0.4], wall),
    ...box([-0.38, -0.35, 0.39], [0.38, 0.37, 0.44], trim),
    ...box([-0.37, 0.18, 0.18], [0.37, 0.39, 0.22], m.wood),
    ...box([-0.25, -0.215, 0.265], [0.15, -0.2, 0.366], trim),
    ...box([0.17, 0.28, 0.22], [0.25, 0.35, 0.265], m.steel),
  ];
  for (const x of [-0.34, 0.34]) {
    mesh.push(
      ...box([x - 0.035, 0.302, 0.05], [x + 0.035, 0.35, 0.39], trim),
      ...box(
        [x - 0.028, 0.347, 0.287],
        [x + 0.028, 0.38, 0.348],
        frame % 4 === 0 ? m.lamp : m.white,
      ),
    );
  }
  for (let i = 0; i < 4; i++) {
    const x = -0.215 + i * 0.09;
    mesh.push(...box([x, -0.199, 0.285], [x + 0.055, -0.192, 0.341], i % 2 ? m.white : m.lamp));
  }
  for (const side of [-1, 1]) {
    const x = side * 0.353;
    mesh.push(
      ...box([x - 0.012, -0.18, 0.235], [x + 0.012, 0.1, 0.355], trim),
      ...box([x - 0.018, -0.146, 0.259], [x + 0.018, 0.066, 0.33], m.glass),
    );
  }
  return mesh;
}

/** Shallow striped awning with a hanging scallop at the end of each panel. */
export function stripedCanopy(first: Material, second: Material): Mesh {
  const mesh: Mesh = [];
  for (let i = 0; i < 8; i++) {
    const x0 = -0.4 + i * 0.1;
    const x1 = x0 + 0.1;
    const trim = i % 2 === 0 ? first : second;
    mesh.push(
      ...quad(
        [
          [x0, 0.26, 0.455],
          [x1, 0.26, 0.455],
          [x1, 0.48, 0.371],
          [x0, 0.48, 0.371],
        ],
        trim,
      ),
      ...polygon(
        [
          [x0, 0.48, 0.371],
          [x0 + 0.018, 0.48, 0.331],
          [x1 - 0.018, 0.48, 0.331],
          [x1, 0.48, 0.371],
        ],
        trim,
      ),
    );
  }
  return mesh;
}

export function gabledRoof(
  width: number,
  depth: number,
  eave: number,
  ridge: number,
  roof: Material,
  trim: Material,
): Mesh {
  const x = width / 2;
  const y = depth / 2;
  const peak = (end: number): Vec3 => [0, end, ridge];
  const mesh: Mesh = [];
  for (const side of [-1, 1]) {
    const edge = (end: number): Vec3 => [x * side, end, eave];
    mesh.push(...quad([edge(-y), edge(y), peak(y), peak(-y)], roof));
    for (const end of [-y, y]) mesh.push(...beam(edge(end), peak(end), 0.035, trim));
    for (let i = 1; i < 5; i++) {
      const t = i / 5;
      const seam = (end: number): Vec3 => [side * x * t, end, ridge + (eave - ridge) * t];
      mesh.push(...beam(seam(-y), seam(y), 0.017, trim));
    }
  }
  for (const end of [-y, y])
    mesh.push(...polygon([[-x, end, eave], [x, end, eave], peak(end)], trim));
  return mesh;
}

/** A rounded ornament made of a handful of latitude bands. */
export function oval(center: Vec3, radius: number, height: number, color: Material): Mesh {
  const [x, y, z] = center;
  const mesh: Mesh = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6 - 0.5) * Math.PI;
    const b = ((i + 1) / 6 - 0.5) * Math.PI;
    mesh.push(
      ...cylinder(
        x,
        y,
        z + height * Math.sin(a),
        z + height * Math.sin(b),
        radius * Math.cos(a),
        radius * Math.cos(b),
        12,
        color,
        { capTop: false },
      ),
    );
  }
  return mesh;
}

/** Flexible tube for curved food sculptures, piping, and steam. */
export function tubing(points: readonly Vec3[], width: number, color: Material): Mesh {
  return points.slice(1).flatMap((point, i) => beam(points[i], point, width, color));
}
