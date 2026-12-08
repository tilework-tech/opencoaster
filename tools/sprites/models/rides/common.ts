import type { Material, Mesh } from '../../mesh';
import { ellipsoid, merge, modelDetail } from '../hifi/geom';
import { plain } from '../hifi/textures';
import { RIDE_MODELS } from '../rides';
import type { RideModel } from '../rides';

const BODY = plain([70, 92, 128], 'paint', 3, 'blue');
const ALT_BODY = plain([150, 66, 58], 'paint', 4, 'red');
const SKIN = plain([214, 164, 128], 'paint', 5, 'skin');
const HAIR = plain([74, 52, 40], 'paint', 6, 'wood');

export type Seat = readonly [x: number, y: number, z: number];

/** Seated guest (0.24 tall from the seat): rounded torso, shoulders, neck, head and hair. */
export function rider(x: number, y: number, z: number, color: Material = BODY): Mesh {
  if (modelDetail() < 1)
    return merge(
      ellipsoid([x, y, z + 0.085], 0.055, 0.045, 0.085, color, 6, 3),
      ellipsoid([x, y, z + 0.198], 0.04, 0.038, 0.042, SKIN, 6, 3),
    );
  return merge(
    ellipsoid([x, y, z + 0.075], 0.05, 0.045, 0.078, color, 10, 6),
    ellipsoid([x, y, z + 0.13], 0.058, 0.042, 0.024, color, 10, 4),
    ellipsoid([x, y, z + 0.155], 0.018, 0.018, 0.02, SKIN, 6, 3),
    ellipsoid([x, y, z + 0.198], 0.04, 0.038, 0.042, SKIN, 10, 6),
    ellipsoid([x, y, z + 0.215], 0.042, 0.04, 0.026, HAIR, 10, 4),
  );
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
