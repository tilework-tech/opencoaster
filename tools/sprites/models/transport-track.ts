import type { TrackPieceDef } from '../../../src/sim/track/track-types';
import { beam, cylinder, loft, mapMesh, material, polygon } from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import { ramp } from '../palette';

export type CarPitch = 'flat' | 'up25' | 'up60' | 'down25' | 'down60';

/** Track and vehicle art for one transport ride family, keyed by its sprite style name. */
export interface TransportStyle {
  /** Atlas path segment: `track/<style>/...` and `vehicles/<style>/...`. */
  style: string;
  pieces?: readonly TrackPieceDef[];
  variants?: number;
  /** Track geometry of one catalog piece in height levels, entering along +x at the tile's west edge. */
  track: (piece: TrackPieceDef) => Mesh;
  /** One vehicle at the given heading (eighths of a turn) and track pitch, in height levels. */
  car: (heading: number, pitch: CarPitch, variant?: number) => Mesh;
}

/** Cylinder aligned along the X axis from `x0` to `x1`, centred at `(cy, cz)`. */
export function xCylinder(
  x0: number,
  x1: number,
  cy: number,
  cz: number,
  r0: number,
  r1: number,
  segments: number,
  mat: Material,
  options: { capStart?: boolean; capEnd?: boolean; phase?: number } = {},
): Mesh {
  return mapMesh(
    cylinder(0, 0, x0, x1, r0, r1, segments, mat, {
      capBottom: options.capStart ?? true,
      capTop: options.capEnd ?? true,
      phase: options.phase,
    }),
    ([u, v, h]) => [h, cy + u, cz + v],
  );
}

/** Cylinder aligned along the Y axis (wheel axle) from `y0` to `y1`, centred at `(cx, cz)`. */
export function yCylinder(
  cx: number,
  y0: number,
  y1: number,
  cz: number,
  r0: number,
  r1: number,
  segments: number,
  mat: Material,
  options: { capLeft?: boolean; capRight?: boolean; phase?: number } = {},
): Mesh {
  return mapMesh(
    cylinder(0, 0, y0, y1, r0, r1, segments, mat, {
      capBottom: options.capLeft ?? true,
      capTop: options.capRight ?? true,
      phase: options.phase,
    }),
    ([u, v, h]) => [cx + u, h, cz + v],
  );
}

/** Wheel oriented around a Y-axis axle with outer tire/rim, inner hubcap, and optional spokes. */
export function axleWheel(
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  width: number,
  rimMat: Material,
  hubMat: Material,
  spokeMat?: Material,
): Mesh {
  const half = width / 2;
  const out: Mesh = [
    ...yCylinder(cx, cy - half, cy + half, cz, radius, radius, 10, rimMat),
    ...yCylinder(
      cx,
      cy - half - 0.005,
      cy + half + 0.005,
      cz,
      radius * 0.44,
      radius * 0.44,
      8,
      hubMat,
    ),
  ];
  if (spokeMat) {
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI;
      const dx = Math.cos(a) * radius * 0.85;
      const dz = Math.sin(a) * radius * 0.85;
      const side = cy >= 0 ? cy + half + 0.003 : cy - half - 0.003;
      out.push(...beam([cx - dx, side, cz - dz], [cx + dx, side, cz + dz], 0.009, spokeMat));
    }
  }
  return out;
}

/** Lofted multi-station hull along the X axis from cross-section station arrays. */
export function loftStations(
  stations: readonly (readonly Vec3[])[],
  mat: Material,
  options: { capStart?: Material; capEnd?: Material } = {},
): Mesh {
  const out: Mesh = [];
  for (let i = 0; i + 1 < stations.length; i++) {
    out.push(...loft(stations[i]!, stations[i + 1]!, mat));
  }
  if (options.capStart && stations.length > 0) {
    out.push(...polygon([...stations[0]!].slice(0, -1).reverse(), options.capStart));
  }
  if (options.capEnd && stations.length > 0) {
    out.push(...polygon([...stations[stations.length - 1]!].slice(0, -1), options.capEnd));
  }
  return out;
}

/** Seated rider figure with torso, head, hair/helmet, and arms. */
export function seatedPassenger(
  x: number,
  y: number,
  z: number,
  shirtMat: Material,
  skinMat: Material,
  headgearMat: Material,
  scale = 1,
): Mesh {
  const s = scale;
  const out: Mesh = [
    ...cylinder(x, y, z, z + 0.065 * s, 0.02 * s, 0.025 * s, 7, shirtMat),
    ...cylinder(x + 0.004 * s, y, z + 0.062 * s, z + 0.108 * s, 0.02 * s, 0.022 * s, 8, skinMat),
    ...cylinder(x + 0.001 * s, y, z + 0.1 * s, z + 0.125 * s, 0.024 * s, 0.017 * s, 8, headgearMat),
  ];
  for (const side of [-1, 1]) {
    const sy = y + side * 0.024 * s;
    out.push(
      ...beam([x, sy, z + 0.052 * s], [x + 0.032 * s, sy, z + 0.028 * s], 0.014 * s, shirtMat),
    );
  }
  return out;
}

/** Shared bright headlamp material (unshaded warm yellow glow). */
export const HEADLAMP_MAT: Material = material(ramp('yellow'), { fixedLevel: 4 });

/** Shared warm glowing lantern material. */
export const LANTERN_GLOW_MAT: Material = material(ramp('orange'), { fixedLevel: 4 });
