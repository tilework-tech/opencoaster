import { material } from '../mesh';
import type { Material, Vec3 } from '../mesh';
import { ramp } from '../palette';

const ink = ramp('gloom');
const ivory = ramp('animal-ivory');
const rosette = ramp('animal-slate');
const ochre = ramp('wood');

function local([x, y, z]: Vec3, origin: Vec3): Vec3 {
  return [x - origin[0], y - origin[1], z - origin[2]];
}

function sample(colors: readonly number[], level: number): number {
  return colors[Math.min(level, colors.length - 1)]!;
}

/** Model-relative coordinates keep markings fixed to the coat at every camera angle. */
export function zebraCoat(
  base: Material,
  origin: Vec3,
  axis: (p: Vec3) => number,
  spacing: number,
): Material {
  return material(base.ramp, {
    shader(point, level) {
      const p = local(point, origin);
      const bend = 0.019 * Math.sin(p[2] * 18 + p[1] * 7);
      const stripe = Math.cos(((axis(p) + bend) * Math.PI * 2) / spacing);
      return stripe > 0.29 + 0.17 * Math.cos(p[1] * 29)
        ? sample(ink, level)
        : sample(base.ramp, level);
    },
  });
}

function cellDistances(u: number, v: number): [number, number] {
  let nearest = Infinity;
  let next = Infinity;
  const column = Math.floor(u);
  const row = Math.floor(v);
  for (let i = column - 1; i <= column + 1; i++)
    for (let j = row - 1; j <= row + 1; j++) {
      const offsetX = Math.sin(i * 29 + j * 13) * 0.23;
      const offsetY = Math.sin(i * 11 - j * 37) * 0.23;
      const distance = (u - i - 0.5 - offsetX) ** 2 + (v - j - 0.5 - offsetY) ** 2;
      if (distance < nearest) {
        next = nearest;
        nearest = distance;
      } else next = Math.min(next, distance);
    }
  return [nearest, next];
}

export function giraffeCoat(base: Material, origin: Vec3, along: (p: Vec3) => number): Material {
  return material(base.ramp, {
    shader(point, level) {
      const p = local(point, origin);
      const [first, second] = cellDistances(along(p) * 10, (p[1] + p[2]) * 12);
      return sample(second - first < 0.22 ? ivory : ochre, level);
    },
  });
}

export function leopardCoat(base: Material, bodyHeight: number): Material {
  return material(base.ramp, {
    shader([x, y, z], level) {
      const [distance] = cellDistances(x * 15, (y + z - bodyHeight) * 14);
      const lightBelly = z < bodyHeight - 0.055;
      const colors = !lightBelly && distance > 0.029 && distance < 0.145 ? rosette : base.ramp;
      return sample(colors, level);
    },
  });
}
