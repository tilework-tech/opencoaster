import { beam, box, cylinder, mapMesh, material } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { ramp } from '../../palette';

export function paint(name: string, levelBias = 0): Material {
  return material(ramp(name), { levelBias });
}

export function glow(name: string): Material {
  return material(ramp(name), { fixedLevel: 4 });
}

/** Stacks uncapped segments along a radius/height profile, with a cap at its exposed top. */
export function turn(
  x: number,
  y: number,
  profile: readonly (readonly [z: number, radius: number, paint: Material])[],
  segments = 12,
): Mesh {
  return profile.slice(1).flatMap(([high, radius, mat], index) => {
    const [low, previousRadius] = profile[index]!;
    return cylinder(x, y, low, high, previousRadius, radius, segments, mat, {
      capTop: index === profile.length - 2,
    });
  });
}

export function ellipsoid([x, y, z]: Vec3, [rx, ry, rz]: Vec3, mat: Material, segments = 12): Mesh {
  const profile = Array.from({ length: 7 }, (_, band) => {
    const angle = (band / 6) * Math.PI;
    return [z - Math.cos(angle) * rz, Math.sin(angle), mat] as const;
  });
  return mapMesh(turn(0, 0, profile, segments), ([px, py, pz]) => [x + px * rx, y + py * ry, pz]);
}

/** Square tapered stonework specified by half-width, aligned with the tile edges. */
export function square(
  x: number,
  y: number,
  low: number,
  high: number,
  lower: number,
  upper: number,
  mat: Material,
): Mesh {
  return cylinder(x, y, low, high, lower * Math.SQRT2, upper * Math.SQRT2, 4, mat, {
    phase: Math.PI / 4,
  });
}

export function line(points: readonly Vec3[], width: number, mat: Material): Mesh {
  return points.slice(1).flatMap((point, index) => beam(points[index]!, point, width, mat));
}

/** A wall centered just inside the +x tile edge, as expected by the native wall renderer. */
export function edge(minY: number, maxY: number, low: number, high: number, mat: Material): Mesh {
  return box([0.38, minY, low], [0.47, maxY, high], mat);
}
