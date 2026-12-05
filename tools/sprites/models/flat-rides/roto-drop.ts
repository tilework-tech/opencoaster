import { PHYSICAL_Z, beam, box, cylinder, quad, rotateZ, translateMesh } from '../../mesh';
import type { Mesh } from '../../mesh';
import { animatedRide } from '../rides/common';
import {
  CAR_COLOURS,
  M,
  TAU,
  dome,
  latticeBay,
  post,
  railSegment,
  sculptedRider,
  steppedPlinth,
  torusRing,
} from './parts';

const BASE_Z = 0.14;
const LEVEL_Z = 1 / PHYSICAL_Z;
const TOP = 5.45;
/** Ring floor height: a slow turning climb, a pause at the top, the drop and magnetic braking. */
const RING_Z = [0.75, 1.75, 2.85, 3.95, 4.78, 4.78, 2.1, 0.56] as const;
const REST_Z = 0.34;
const SEATS = 16;
const CHORD = 0.22;

const CORNERS = [
  [-CHORD, -CHORD],
  [CHORD, -CHORD],
  [CHORD, CHORD],
  [-CHORD, CHORD],
] as const;

/** Repeatable one-level steel lattice truss shaft with central spine & 4 exterior gold guide rails. */
export function rotoDropShaftSection(): Mesh {
  const mesh: Mesh = [...cylinder(0, 0, 0, LEVEL_Z, 0.11, 0.11, 10, M.darkSteel)];
  for (const [cx, cy] of CORNERS) {
    mesh.push(...beam([cx, cy, 0], [cx, cy, LEVEL_Z], 0.054, M.steel));
  }
  mesh.push(...latticeBay(CORNERS, 0.015, LEVEL_Z - 0.015, M.chrome, M.crimson, 0.028));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU;
    const rx = Math.cos(a) * 0.26;
    const ry = Math.sin(a) * 0.26;
    mesh.push(...beam([rx, ry, 0], [rx, ry, LEVEL_Z], 0.032, M.gold));
  }
  return mesh;
}

/** Crown machinery house, service catwalk, visible cable sheave pulleys, beacons & spire antenna. */
export function rotoDropTop(frame: number): Mesh {
  const beaconMat = frame === 1 ? M.redGlow : frame === 2 ? M.warmGlow : M.warmGlow;
  return [
    ...cylinder(0, 0, -0.04, 0.04, 0.44, 0.44, 12, M.darkSteel, { capBottom: true }),
    ...torusRing(0, 0, 0.18, 0.43, 0.02, 12, 'xy', M.yellow),
    ...cylinder(0, 0, 0.04, 0.34, 0.34, 0.3, 12, M.crimson),
    ...cylinder(0, 0, 0.34, 0.46, 0.38, 0.16, 12, M.gold),
    ...[-0.28, 0.28].flatMap((px) => [
      ...beam([px * 0.5, 0, 0.24], [px, 0, 0.24], 0.05, M.steel),
      ...torusRing(px, 0, 0.24, 0.09, 0.026, 8, 'xz', M.gold),
      ...post(px, 0, -0.04, 0.24, 0.016, M.chrome),
    ]),
    ...dome(0, 0, 0.44, 0.11, 0.09, 3, 8, beaconMat),
    ...cylinder(0, 0, 0.5, 0.82, 0.036, 0.012, 8, M.chrome),
    ...dome(0, 0, 0.81, 0.038, 0.038, 3, 6, frame > 0 ? M.lit : M.red),
  ];
}

/** Sculpted 16-seat circular gyro-drop ring gondola (local origin at ring floor z = 0). */
function ringGondola(withRiders: boolean): Mesh {
  const z = 0;
  const ring: Mesh = [
    ...cylinder(0, 0, z - 0.06, z + 0.04, 0.6, 0.68, 16, M.darkSteel, { capBottom: true }),
    ...cylinder(0, 0, z + 0.04, z + 0.13, 0.7, 0.7, 16, M.royalPurple),
    ...cylinder(0, 0, z + 0.065, z + 0.105, 0.72, 0.72, 16, M.gold, { capTop: false }),
    ...cylinder(0, 0, z - 0.02, z + 0.42, 0.36, 0.34, 12, M.steel),
    ...torusRing(0, 0, z + 0.44, 0.46, 0.036, 16, 'xy', M.gold),
    ...cylinder(0, 0, z + 0.42, z + 0.5, 0.38, 0.32, 12, M.crimson),
  ];

  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    ring.push(
      ...beam(
        [Math.cos(a) * 0.34, Math.sin(a) * 0.34, z + 0.42],
        [Math.cos(a) * 0.56, Math.sin(a) * 0.56, z + 0.12],
        0.028,
        M.steel,
      ),
    );
  }

  for (let seat = 0; seat < SEATS; seat++) {
    const a = (seat / SEATS) * TAU;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const tx = -sa;
    const ty = ca;
    const seatR = 0.5;
    const riderR = 0.57;
    const sx = ca * seatR;
    const sy = sa * seatR;
    const seatColor = CAR_COLOURS[seat % 4]!;

    ring.push(
      ...beam([sx, sy, z + 0.12], [sx, sy, z + 0.42], 0.072, seatColor),
      ...box([sx - 0.035, sy - 0.035, z + 0.38], [sx + 0.035, sy + 0.035, z + 0.44], M.darkSteel),
    );

    if (withRiders) {
      ring.push(
        ...sculptedRider(
          ca * riderR,
          sa * riderR,
          z + 0.11,
          a,
          CAR_COLOURS[(seat * 3 + 1) % CAR_COLOURS.length]!,
          seat % 2 === 0 ? M.darkWood : M.chestnut,
        ),
      );
    }

    const harnessFrontR = 0.64;
    for (const side of [-1, 1]) {
      const ox = tx * side * 0.038;
      const oy = ty * side * 0.038;
      ring.push(
        ...beam(
          [sx + ox, sy + oy, z + 0.39],
          [ca * harnessFrontR + ox, sa * harnessFrontR + oy, z + 0.25],
          0.022,
          M.yellow,
        ),
      );
    }
    ring.push(
      ...beam(
        [ca * harnessFrontR - tx * 0.04, sa * harnessFrontR - ty * 0.04, z + 0.25],
        [ca * harnessFrontR + tx * 0.04, sa * harnessFrontR + ty * 0.04, z + 0.25],
        0.024,
        M.yellow,
      ),
    );
  }

  return ring;
}

/** Frame 0 = empty idle ring; frames 1..8 = rotating 16-seat ring with riders (loops smoothly). */
export function rotoDropRing(frame: number): Mesh {
  if (frame <= 0) return ringGondola(false);
  const angle = ((frame - 1) / 8) * (TAU / 4);
  return rotateZ(ringGondola(true), angle);
}

/** 3 x 3 base station plaza, damper buffers, copper magnetic brake zone, canopy & lower shaft bay. */
export function rotoDropBase(): Mesh {
  const mesh: Mesh = [
    ...steppedPlinth(2.76, 2.76, BASE_Z, M.stoneDark, M.paving, M.stone),
    ...cylinder(0, 0, BASE_Z, BASE_Z + 0.05, 1.12, 1.08, 20, M.asphalt),
    ...cylinder(0, 0, BASE_Z + 0.045, BASE_Z + 0.065, 1.1, 1.08, 20, M.gold, { capTop: false }),
    ...cylinder(0, 0, BASE_Z + 0.05, BASE_Z + 0.28, 0.46, 0.36, 8, M.darkSteel),
    ...cylinder(0, 0, BASE_Z + 0.2, LEVEL_Z, 0.12, 0.11, 10, M.darkSteel),
  ];

  for (const [cx, cy] of CORNERS) {
    mesh.push(...beam([cx, cy, BASE_Z + 0.14], [cx, cy, LEVEL_Z], 0.054, M.steel));
  }
  mesh.push(...latticeBay(CORNERS, BASE_Z + 0.16, LEVEL_Z - 0.015, M.chrome, M.crimson, 0.028));

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU;
    const rx = Math.cos(a) * 0.26;
    const ry = Math.sin(a) * 0.26;
    mesh.push(...beam([rx, ry, BASE_Z + 0.2], [rx, ry, LEVEL_Z], 0.032, M.gold));
    // Magnetic copper eddy-current brake fin blades rising through the lower braking zone
    const fx = Math.cos(a + TAU / 8) * 0.29;
    const fy = Math.sin(a + TAU / 8) * 0.29;
    mesh.push(
      ...box(
        [fx - 0.025, fy - 0.025, BASE_Z + 0.12],
        [fx + 0.025, fy + 0.025, BASE_Z + 1.48],
        M.copper,
      ),
    );
  }

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + TAU / 8;
    const bx = Math.cos(a) * 0.52;
    const by = Math.sin(a) * 0.52;
    mesh.push(
      ...cylinder(bx, by, BASE_Z + 0.04, BASE_Z + 0.22, 0.055, 0.045, 8, M.orange),
      ...cylinder(bx, by, BASE_Z + 0.22, BASE_Z + 0.3, 0.038, 0.038, 8, M.chrome),
    );
  }

  mesh.push(
    ...railSegment([-1.24, -1.24, BASE_Z], [1.24, -1.24, BASE_Z], 0.22, 4, M.steel, M.gold),
    ...railSegment([-1.24, -1.24, BASE_Z], [-1.24, 0.5, BASE_Z], 0.22, 3, M.steel, M.gold),
    ...railSegment([1.24, -1.24, BASE_Z], [1.24, 0.5, BASE_Z], 0.22, 3, M.steel, M.gold),
    ...box([-1.22, 0.58, BASE_Z], [-0.72, 1.18, BASE_Z + 0.26], M.navy),
    ...box([-1.18, 0.62, BASE_Z + 0.26], [-0.76, 1.14, BASE_Z + 0.54], M.glass),
    ...box([-1.24, 0.56, BASE_Z + 0.54], [-0.7, 1.2, BASE_Z + 0.62], M.crimson),
    ...box([-1.25, 0.55, BASE_Z + 0.6], [-0.69, 1.21, BASE_Z + 0.65], M.gold),
    ...post(0.18, 1.24, BASE_Z, BASE_Z + 0.68, 0.038, M.steel),
    ...post(1.06, 1.24, BASE_Z, BASE_Z + 0.68, 0.038, M.steel),
    ...post(0.18, 0.84, BASE_Z, BASE_Z + 0.74, 0.034, M.steel),
    ...post(1.06, 0.84, BASE_Z, BASE_Z + 0.74, 0.034, M.steel),
  );
  for (let i = 0; i < 6; i++) {
    const x0 = 0.08 + (i / 6) * 1.08;
    const x1 = 0.08 + ((i + 1) / 6) * 1.08;
    mesh.push(
      ...quad(
        [
          [x0, 0.78, BASE_Z + 0.78],
          [x1, 0.78, BASE_Z + 0.78],
          [x1, 1.32, BASE_Z + 0.64],
          [x0, 1.32, BASE_Z + 0.64],
        ],
        i % 2 === 0 ? M.crimson : M.ivory,
      ),
    );
  }
  mesh.push(...beam([0.08, 1.32, BASE_Z + 0.64], [1.16, 1.32, BASE_Z + 0.64], 0.04, M.gold));
  return mesh;
}

/** Combined default-height Roto-Drop mesh (for catalog/test references). */
export function rotoDrop(frame: number): Mesh {
  const mesh = rotoDropBase();
  const shaft = rotoDropShaftSection();
  for (let i = 1; i < 12; i++) mesh.push(...translateMesh(shaft, 0, 0, i * LEVEL_Z));
  mesh.push(...translateMesh(rotoDropTop(frame < 0 ? 0 : (frame % 2) + 1), 0, 0, TOP));
  const z = frame < 0 ? REST_Z : RING_Z[frame]!;
  mesh.push(...translateMesh(rotoDropRing(frame < 0 ? 0 : frame + 1), 0, 0, z));
  return mesh;
}

export const model = animatedRide('Roto-Drop', rotoDrop);
