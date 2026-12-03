import { box, cylinder } from '../../mesh';
import type { Mesh } from '../../mesh';
import { material } from '../../mesh';
import { ramp } from '../../palette';
import { RIDE_MODELS } from '../rides';
import type { RideModel } from '../rides';

const BODY = material(ramp('blue'));
const ALT_BODY = material(ramp('red'));
const SKIN = material(ramp('skin'));

export type Seat = readonly [x: number, y: number, z: number];

export function rider(x: number, y: number, z: number, color = BODY): Mesh {
  return [
    ...box([x - 0.055, y - 0.05, z], [x + 0.055, y + 0.05, z + 0.15], color),
    ...cylinder(x, y, z + 0.15, z + 0.24, 0.05, 0.05, 6, SKIN, { capBottom: true }),
  ];
}

export function withRiders(name: string, seatsAt: (frame: number) => readonly Seat[]): RideModel {
  const base = RIDE_MODELS.find((model) => model.key === `rides/${slug(name)}`);
  if (!base) throw new Error(`Missing base ride model for ${name}`);
  return {
    key: base.key,
    frames: base.frames,
    build(frame) {
      if (frame === 0) return base.build(-1);
      const operationFrame = frame - 1;
      const mesh = base.build(operationFrame);
      for (const [index, [x, y, z]] of seatsAt(operationFrame).entries())
        mesh.push(...rider(x, y, z, index % 2 === 0 ? BODY : ALT_BODY));
      return mesh;
    },
  };
}

function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

/**
 * A flat-ride model whose meshes already include any visible riders: runtime frame 0 is the idle
 * pose `build(-1)` and frames 1..8 are the operating poses `build(0..7)`.
 */
export function animatedRide(name: string, build: (frame: number) => Mesh): RideModel {
  return {
    key: `rides/${slug(name)}`,
    frames: 9,
    build: (frame) => build(frame === 0 ? -1 : frame - 1),
  };
}
