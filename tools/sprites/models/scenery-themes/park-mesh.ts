import { beam, box, cylinder, loft, polygon, quad } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { line, turn } from './landmark-mesh';

/** Block voussoirs with recessed joints. The passage runs along y. */
export function arch(
  cx: number,
  y: number,
  spring: number,
  radius: number,
  thickness: number,
  depth: number,
  surface: Material,
  accent: Material,
): Mesh {
  const count = 11;
  return Array.from({ length: count }, (_, i) => {
    const first = ((i + 0.024) / count) * Math.PI;
    const last = ((i + 0.976) / count) * Math.PI;
    const section = (a: number): Vec3[] => {
      const point = (r: number, dy: number): Vec3 => [
        cx + Math.cos(a) * r,
        y + dy,
        spring + Math.sin(a) * r,
      ];
      const outer = radius + thickness + (i === 5 ? 0.032 : 0);
      return [
        point(radius, -depth / 2),
        point(outer, -depth / 2),
        point(outer, depth / 2),
        point(radius, depth / 2),
        point(radius, -depth / 2),
      ];
    };
    const a = section(first);
    const b = section(last);
    const mat = i % 3 === 2 ? accent : surface;
    return [...loft(a, b, mat), ...polygon(a.slice(0, 4), mat), ...polygon(b.slice(0, 4), mat)];
  }).flat();
}

export function gable(
  x: number,
  y: number,
  eave: number,
  halfWidth: number,
  halfLength: number,
  rise: number,
  panels: number,
  surface: Material,
  edging: Material,
  infill?: Material,
): Mesh {
  const step = (halfLength * 2) / panels;
  const section = (py: number, dz: number): Vec3[] => [
    [x - halfWidth, py, eave + dz],
    [x, py, eave + rise + dz],
    [x + halfWidth, py, eave + dz],
  ];
  const mesh: Mesh = [
    ...beam([x, y - halfLength, eave + rise], [x, y + halfLength, eave + rise], 0.05, edging),
  ];
  for (let i = 0; i < panels; i++) {
    const py = y - halfLength + step * i;
    mesh.push(...loft(section(py, 0), section(py + step * 0.95, 0.018), surface));
    mesh.push(...line(section(py + step * 0.95, 0.018), 0.023, edging));
  }
  for (const side of [-1, 1]) {
    const end = section(y + side * halfLength, 0);
    mesh.push(...line(end, 0.04, edging));
    if (infill) mesh.push(...polygon(end, infill));
  }
  return mesh;
}

export function flower(
  x: number,
  y: number,
  z: number,
  size: number,
  petals: Material,
  eye: Material,
): Mesh {
  const ring: Vec3[] = Array.from({ length: 10 }, (_, i) => {
    const a = (i * Math.PI) / 5;
    const r = size * (i % 2 === 0 ? 1 : 0.54);
    return [x + Math.cos(a) * r, y + Math.sin(a) * r, z + (i % 2 === 0 ? 0.027 : 0.011)];
  });
  return [
    ...ring.flatMap((point, i) =>
      polygon([[x, y, z - 0.012], point, ring[(i + 1) % ring.length]], petals),
    ),
    ...cylinder(x, y, z - 0.01, z + 0.029, size * 0.22, size * 0.27, 6, eye),
  ];
}

export function steppingBase(
  x: number,
  y: number,
  rx: number,
  ry: number,
  mat: Material,
  trim: Material,
): Mesh {
  return [
    ...box([x - rx, y - ry, 0], [x + rx, y + ry, 0.1], mat),
    ...box([x - rx * 0.93, y - ry * 0.93, 0.1], [x + rx * 0.93, y + ry * 0.93, 0.2], trim),
  ];
}

export function lantern(
  x: number,
  y: number,
  z: number,
  radius: number,
  frame: Material,
  glass: Material,
): Mesh {
  const r = radius;
  return [
    ...turn(
      x,
      y,
      [
        [z, r * 0.38, frame],
        [z + r * 0.34, r, frame],
        [z + r * 0.55, r * 0.91, frame],
        [z + r * 2.15, r * 0.87, glass],
        [z + r * 2.25, r * 1.06, frame],
        [z + r * 2.62, r * 0.38, frame],
        [z + r * 2.88, r * 0.1, frame],
      ],
      8,
    ),
    ...Array.from({ length: 8 }, (_, i) => {
      const a = (i * Math.PI) / 4;
      const point = (d: number, h: number): Vec3 => [
        x + Math.cos(a) * r * d,
        y + Math.sin(a) * r * d,
        z + h * r,
      ];
      return beam(point(0.92, 0.52), point(0.88, 2.19), r * 0.19, frame);
    }).flat(),
  ];
}

/** Extruded ribbon with a sharp center ridge that takes directional light. */
export function leaf(
  root: Vec3,
  mid: Vec3,
  tip: Vec3,
  width: number,
  left: Material,
  right: Material,
): Mesh {
  const length = Math.hypot(tip[0] - root[0], tip[1] - root[1]);
  const dx = ((tip[1] - root[1]) * width) / length;
  const dy = ((root[0] - tip[0]) * width) / length;
  const a: Vec3 = [mid[0] + dx, mid[1] + dy, mid[2] - width * 0.42];
  const b: Vec3 = [mid[0] - dx, mid[1] - dy, mid[2] - width * 0.42];
  return [...quad([root, a, tip, mid], left), ...quad([root, mid, tip, b], right)];
}
