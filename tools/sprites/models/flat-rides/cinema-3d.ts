import { beam, box, cylinder, polygon, quad } from '../../mesh';
import type { Mesh, Vec3 } from '../../mesh';
import { animatedRide } from '../rides/common';
import { M, TAU, bulbs, dome, post, steppedPlinth } from './parts';

const BASE_Z = 0.1;
const DOME_SEGS = 12;

/** Geodesic dome profile (z, radius), staying under 1.46 so total height fits 2..4 GH cleanly. */
const DOME_RINGS: ReadonlyArray<readonly [z: number, r: number]> = [
  [BASE_Z + 0.04, 1.24],
  [0.44, 1.22],
  [0.74, 1.11],
  [1.0, 0.9],
  [1.2, 0.62],
  [1.33, 0.3],
];

/** Geodesic triangulated dome shell with raised Art-Deco architectural ribs & faceted panels. */
function geodesicDome(): Mesh {
  const out: Mesh = [];
  const ringPt = (ringIdx: number, segIdx: number, radiusBoost = 0): Vec3 => {
    const [z, r] = DOME_RINGS[ringIdx]!;
    const phase = (ringIdx % 2) * (Math.PI / DOME_SEGS);
    const a = (segIdx / DOME_SEGS) * TAU + phase;
    return [Math.cos(a) * (r + radiusBoost), Math.sin(a) * (r + radiusBoost), z];
  };

  for (let r = 0; r + 1 < DOME_RINGS.length; r++) {
    for (let i = 0; i < DOME_SEGS; i++) {
      const iNext = (i + 1) % DOME_SEGS;
      const p00 = ringPt(r, i);
      const p01 = ringPt(r, iNext);
      const p10 = ringPt(r + 1, i);
      const p11 = ringPt(r + 1, iNext);
      const upper = r % 2 === 0 ? p10 : p11;
      const lower = r % 2 === 0 ? p01 : p00;
      const matA = (r + i) % 2 === 0 ? M.ivory : M.chrome;
      const matB = (r + i) % 2 === 0 ? M.steel : M.white;
      out.push(...polygon([p00, p01, upper], matA), ...polygon([lower, p11, p10], matB));
      // Raised geodesic triangular lattice ribs in navy & gold
      const g00 = ringPt(r, i, 0.014);
      const g01 = ringPt(r, iNext, 0.014);
      const g10 = ringPt(r + 1, i, 0.014);
      const g11 = ringPt(r + 1, iNext, 0.014);
      out.push(
        ...beam(g00, g01, 0.022, r % 2 === 0 ? M.gold : M.navy),
        ...beam(g00, r % 2 === 0 ? g10 : g11, 0.024, M.navy),
      );
    }
  }

  // Primary meridian Art-Deco architectural ribs sweeping up to the crown oculus
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + TAU / 12;
    for (let r = 0; r + 1 < DOME_RINGS.length; r++) {
      const [z0, r0] = DOME_RINGS[r]!;
      const [z1, r1] = DOME_RINGS[r + 1]!;
      out.push(
        ...beam(
          [Math.cos(a) * (r0 + 0.032), Math.sin(a) * (r0 + 0.032), z0],
          [Math.cos(a) * (r1 + 0.032), Math.sin(a) * (r1 + 0.032), z1],
          0.042,
          M.gold,
        ),
      );
    }
  }

  // Stepped Art-Deco oculus cap & glowing spire finial at dome apex
  out.push(
    ...cylinder(0, 0, 1.31, 1.37, 0.34, 0.24, 12, M.navy),
    ...cylinder(0, 0, 1.37, 1.41, 0.24, 0.14, 12, M.gold),
    ...dome(0, 0, 1.4, 0.11, 0.06, 3, 10, M.cyanGlow),
  );

  // Decorative stone/navy Art-Deco base drum collar around the dome
  out.push(
    ...cylinder(0, 0, BASE_Z, BASE_Z + 0.14, 1.29, 1.27, 24, M.navy),
    ...cylinder(0, 0, BASE_Z + 0.14, BASE_Z + 0.175, 1.3, 1.28, 24, M.gold, { capTop: false }),
  );
  return out;
}

/** 3D Cinema, 3 x 3: classic Art-Deco geodesic movie dome with glowing marquee, velvet awning & poster cases. */
export function cinema3d(frame: number): Mesh {
  const mesh: Mesh = [
    // Stepped terrazzo cinema plaza plinth
    ...steppedPlinth(2.92, 2.92, BASE_Z, M.stoneDark, M.paving, M.gold),
    // Red velvet arrival carpet & brass stanchions on the +y forecourt
    ...box([-0.26, 0.96, BASE_Z], [0.26, 1.47, BASE_Z + 0.02], M.crimson),
    ...box([-0.29, 0.96, BASE_Z], [-0.25, 1.47, BASE_Z + 0.024], M.gold),
    ...box([0.25, 0.96, BASE_Z], [0.29, 1.47, BASE_Z + 0.024], M.gold),
    ...geodesicDome(),
  ];

  // Brass velvet-rope stanchions flanking the red carpet
  for (const sx of [-0.34, 0.34]) {
    mesh.push(
      ...post(sx, 1.43, BASE_Z, BASE_Z + 0.18, 0.018, M.gold),
      ...beam([sx, 1.33, BASE_Z + 0.14], [sx, 1.43, BASE_Z + 0.14], 0.016, M.crimson),
    );
  }

  // Grand Art-Deco marquee entrance pavilion projecting along +y
  const fy0 = 0.86;
  const fy1 = 1.34;
  mesh.push(
    // Main burgundy & navy Art-Deco theater facade box
    ...box([-0.68, fy0, BASE_Z], [0.68, fy1, 0.64], M.royalPurple),
    // Stepped Art-Deco ivory/gold fluted pilasters flanking the entrance
    ...[-0.66, -0.3, 0.3, 0.66].flatMap((px) => [
      ...box([px - 0.055, fy1 - 0.04, BASE_Z], [px + 0.055, fy1 + 0.04, 0.66], M.ivory),
      ...box([px - 0.065, fy1 - 0.05, 0.62], [px + 0.065, fy1 + 0.05, 0.68], M.gold),
    ]),
    // Double glass cinema doors & warm glowing lobby interior
    ...box([-0.24, fy1 - 0.04, BASE_Z + 0.02], [0.24, fy1 + 0.01, 0.44], M.glass),
    ...beam([0, fy1 + 0.015, BASE_Z + 0.02], [0, fy1 + 0.015, 0.44], 0.024, M.gold),
    // Miniature Art-Deco brass & glass ticket kiosk centered in the lobby alcove
    ...box([-0.1, fy1 - 0.02, BASE_Z + 0.02], [0.1, fy1 + 0.09, 0.24], M.crimson),
    ...box([-0.11, fy1 - 0.02, 0.24], [0.11, fy1 + 0.1, 0.27], M.gold),
    ...box([-0.08, fy1, 0.27], [0.08, fy1 + 0.08, 0.4], M.warmGlow),
  );

  // Sculpted red velvet scalloped cinema awning projecting over the entry doors!
  for (let i = 0; i < 6; i++) {
    const x0 = -0.58 + (i / 6) * 1.16;
    const x1 = -0.58 + ((i + 1) / 6) * 1.16;
    const awnMat = i % 2 === 0 ? M.crimson : M.red;
    mesh.push(
      ...quad(
        [
          [x0, fy1, 0.59],
          [x1, fy1, 0.59],
          [x1, fy1 + 0.16, 0.48],
          [x0, fy1 + 0.16, 0.48],
        ],
        awnMat,
      ),
      ...polygon(
        [
          [x0, fy1 + 0.16, 0.48],
          [x0 + 0.03, fy1 + 0.16, 0.43],
          [x1 - 0.03, fy1 + 0.16, 0.43],
          [x1, fy1 + 0.16, 0.48],
        ],
        M.gold,
      ),
    );
  }

  // Illuminated movie poster display cases flanking the entry doors
  for (const [px, posterMat, accentMat] of [
    [-0.48, M.orange, M.cyanGlow],
    [0.48, M.blue, M.lit],
  ] as const) {
    mesh.push(
      // Brass poster cabinet frame
      ...box([px - 0.13, fy1 - 0.01, 0.16], [px + 0.13, fy1 + 0.045, 0.52], M.gold),
      // Glowing poster art backing & colorful graphic silhouette
      ...box([px - 0.095, fy1 + 0.035, 0.195], [px + 0.095, fy1 + 0.055, 0.485], posterMat),
      ...box([px - 0.06, fy1 + 0.05, 0.26], [px + 0.06, fy1 + 0.062, 0.42], accentMat),
      ...box([px - 0.08, fy1 + 0.045, 0.485], [px + 0.08, fy1 + 0.06, 0.51], M.lit),
    );
  }

  // Bold projecting glowing Art-Deco marquee signboard & stepped starburst crown!
  mesh.push(
    // Main projecting marquee canopy box
    ...box([-0.74, fy1 - 0.12, 0.62], [0.74, fy1 + 0.13, 0.9], M.navy),
    // Glowing illuminated ivory/cream marquee fascia display face
    ...box([-0.68, fy1 + 0.115, 0.66], [0.68, fy1 + 0.145, 0.85], M.ivory),
    // Bold glowing "3D" geometric chevron relief emblems on the marquee face
    ...box([-0.54, fy1 + 0.14, 0.71], [-0.26, fy1 + 0.16, 0.81], M.crimson),
    ...box([-0.14, fy1 + 0.14, 0.71], [0.14, fy1 + 0.16, 0.81], M.cyanGlow),
    ...box([0.26, fy1 + 0.14, 0.71], [0.54, fy1 + 0.16, 0.81], M.crimson),
    // Art-Deco stepped gold marquee crown & twin vertical neon fin pylons
    ...box([-0.78, fy1 - 0.13, 0.89], [0.78, fy1 + 0.14, 0.94], M.gold),
    ...box([-0.46, fy1 - 0.08, 0.94], [0.46, fy1 + 0.1, 1.04], M.crimson),
    ...box([-0.24, fy1 - 0.06, 1.04], [0.24, fy1 + 0.08, 1.15], M.gold),
    ...box([-0.08, fy1 - 0.04, 1.15], [0.08, fy1 + 0.06, 1.24], M.lit),
    ...[-0.64, 0.64].flatMap((fx) => [
      ...box([fx - 0.045, fy1 - 0.02, 0.92], [fx + 0.045, fy1 + 0.11, 1.14], M.ivory),
      ...box(
        [fx - 0.02, fy1 + 0.09, 0.95],
        [fx + 0.02, fy1 + 0.13, 1.12],
        frame >= 0 ? M.cyanGlow : M.blue,
      ),
    ]),
    // Double rows of chasing warm marquee bulbs along top & bottom of signboard (8-frame chase)
    ...bulbs([-0.68, fy1 + 0.155, 0.875], [0.68, fy1 + 0.155, 0.875], 11, frame, 8, 0.042),
    ...bulbs([-0.68, fy1 + 0.155, 0.645], [0.68, fy1 + 0.155, 0.645], 11, frame + 4, 8, 0.042),
  );

  // Chasing warm architectural uplights ringing the base of the geodesic dome (8 distinct operating poses in every view!)
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    const ux = Math.cos(a) * 1.35;
    const uy = Math.sin(a) * 1.35;
    if (uy > 1.0 && Math.abs(ux) < 0.72) continue;
    const step = (i + 2 * Math.max(frame, 0)) % 16;
    const lit = frame >= 0 && (step < 4 || (step >= 8 && step < 11));
    mesh.push(
      ...cylinder(ux, uy, BASE_Z, BASE_Z + 0.07, 0.045, 0.036, 6, M.darkSteel),
      ...box(
        [ux - 0.032, uy - 0.032, BASE_Z + 0.065],
        [ux + 0.032, uy + 0.032, BASE_Z + 0.115],
        lit ? M.lit : M.navy,
      ),
    );
  }

  return mesh;
}

export const model = animatedRide('3D Cinema', cinema3d);
