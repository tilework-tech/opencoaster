import { realtimeLod } from '../hifi/kit';
import { PHYSICAL_Z, translateMesh } from '../../mesh';
import type { Mesh } from '../../mesh';
import { dropTowerBase, dropTowerRing, dropTowerShaft, dropTowerTop } from '../hifi/drop-tower';
import { animatedRide } from '../rides/common';

const LEVEL_Z = 1 / PHYSICAL_Z;
const TOP = 5.45;
/** Ring floor height: a slow turning climb, a pause at the top, the drop and magnetic braking. */
const RING_Z = [0.75, 1.75, 2.85, 3.95, 4.78, 4.78, 2.1, 0.56] as const;
const REST_Z = 0.34;

/** One mast level (z 0..one height level) that tiles up the tower: tube, flange, rails, ladder. */
export function rotoDropShaftSection(): Mesh {
  return dropTowerShaft();
}

/** Crown machinery house, service platform, cable sheaves and beacons; `frame` 0..2 cycles the beacons. */
export function rotoDropTop(frame: number): Mesh {
  return realtimeLod(dropTowerTop(frame), 3400);
}

/** Frame 0 = empty idle ring; frames 1..8 = rotating 16-seat ring with riders (loops smoothly). */
export function rotoDropRing(frame: number): Mesh {
  return realtimeLod(dropTowerRing(frame), 3400);
}

/** 3 x 3 station: fenced pad, loading ring, buffers, brake fins, booth, queue canopy and lowest mast level. */
export function rotoDropBase(): Mesh {
  return realtimeLod(dropTowerBase(), 2600);
}

/** Combined default-height Roto-Drop mesh (for catalog/test references). */
export function rotoDrop(frame: number): Mesh {
  const mesh = [...rotoDropBase()];
  const shaft = rotoDropShaftSection();
  for (let i = 1; i < Math.ceil(TOP / LEVEL_Z); i++)
    mesh.push(...translateMesh(shaft, 0, 0, i * LEVEL_Z));
  mesh.push(...translateMesh(rotoDropTop(frame < 0 ? 0 : (frame % 2) + 1), 0, 0, TOP));
  const z = frame < 0 ? REST_Z : RING_Z[frame]!;
  mesh.push(...translateMesh(rotoDropRing(frame < 0 ? 0 : frame + 1), 0, 0, z));
  return mesh;
}

export const model = animatedRide('Roto-Drop', rotoDrop);
