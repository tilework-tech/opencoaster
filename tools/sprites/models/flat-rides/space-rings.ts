import { beam, box, cylinder, rotateX, rotateY, rotateZ, translateMesh } from '../../mesh';
import type { Material, Mesh } from '../../mesh';
import { animatedRide } from '../rides/common';
import {
  M,
  TAU,
  archCurve,
  dome,
  post,
  railSegment,
  sculptedRider,
  steppedPlinth,
  torusRing,
} from './parts';

const BASE_Z = 0.09;
const HUB_Z = 0.72;
const ARCH_TOP = 1.4;
const OUTER_R = 0.41;
const MID_R = 0.32;
const INNER_R = 0.235;

const CENTRES: ReadonlyArray<readonly [number, number]> = [
  [-0.58, -0.58],
  [0.58, -0.58],
  [-0.58, 0.58],
  [0.58, 0.58],
];

/**
 * Three nested concentric metallic/painted gyroscopic rings with rivets, pivot trunnion hubs,
 * and a clearly sculpted central bucket rider seat & tumbling rider.
 */
function gyroPod(frame: number, phaseIdx: number, ringColor: Material, riderColor: Material): Mesh {
  const spinOuter = frame < 0 ? 0.35 * phaseIdx : ((frame + phaseIdx * 2) / 8) * TAU;
  const pitchMid = frame < 0 ? 0.25 : ((frame * 2 + phaseIdx * 3) / 8) * TAU;
  const rollInner = frame < 0 ? -0.15 : ((frame * 3 + phaseIdx) / 8) * TAU;

  // Inner ring (dark steel + gold harness frame) + clearly sculpted bucket seat & rider
  const inner: Mesh = [
    ...torusRing(0, 0, 0, INNER_R, 0.03, 12, 'xz', M.darkSteel, M.gold, 3),
    // Inner gimbal cross-axle
    ...beam([-INNER_R, 0, 0], [INNER_R, 0, 0], 0.024, M.chrome),
    // Sculpted ergonomic bucket seat shell (base, side bolsters, high backrest)
    ...box([-0.085, -0.075, -0.135], [0.085, 0.075, -0.07], M.navy),
    ...box([-0.09, -0.08, -0.085], [0.09, -0.035, 0.115], M.navy),
    ...box([-0.095, -0.075, -0.12], [-0.065, 0.065, 0.04], M.blue),
    ...box([0.065, -0.075, -0.12], [0.095, 0.065, 0.04], M.blue),
    // Yellow over-the-shoulder harness bars & footrest bar
    ...beam([-0.055, -0.04, 0.08], [-0.045, 0.065, -0.02], 0.024, M.yellow),
    ...beam([0.055, -0.04, 0.08], [0.045, 0.065, -0.02], 0.024, M.yellow),
    ...beam([-0.07, 0.075, -0.155], [0.07, 0.075, -0.155], 0.02, M.chrome),
  ];
  if (frame >= 0) {
    inner.push(...sculptedRider(0, 0.01, -0.075, Math.PI / 2, riderColor, M.darkWood));
  }

  // Middle ring (painted accent color with metallic rivet studs & orthogonal trunnion hubs)
  const mid: Mesh = [
    ...torusRing(0, 0, 0, MID_R, 0.038, 14, 'yz', ringColor, M.chrome, 4),
    // Pivot hubs linking middle ring to inner ring along X
    ...beam([-MID_R, 0, 0], [-INNER_R, 0, 0], 0.036, M.gold),
    ...beam([INNER_R, 0, 0], [MID_R, 0, 0], 0.036, M.gold),
    // Rivet bosses around middle ring
    ...[-1, 1].flatMap((s) => [
      ...box(
        [-0.028, s * (MID_R - 0.01) - 0.028, -0.028],
        [0.028, s * (MID_R - 0.01) + 0.028, 0.028],
        M.chrome,
      ),
      ...box(
        [-0.028, -0.028, s * (MID_R - 0.01) - 0.028],
        [0.028, 0.028, s * (MID_R - 0.01) + 0.028],
        M.chrome,
      ),
    ]),
    ...rotateY(inner, rollInner, 0, 0),
  ];

  // Outer ring (gleaming brushed steel & gold rivets) linked to middle ring along Z/Y
  const outer: Mesh = [
    ...torusRing(0, 0, 0, OUTER_R, 0.044, 16, 'xz', M.chrome, M.navy, 4),
    // Pivot trunnion hubs linking outer ring to middle ring along Z
    ...beam([0, 0, MID_R], [0, 0, OUTER_R], 0.042, M.gold),
    ...beam([0, 0, -MID_R], [0, 0, -OUTER_R], 0.042, M.gold),
    // Side rivet hub caps on outer ring
    ...[-1, 1].flatMap((s) => [
      ...cylinder(s * OUTER_R, 0, -0.032, 0.032, 0.036, 0.036, 6, M.gold, { capBottom: true }),
    ]),
    ...rotateX(mid, pitchMid, 0, 0),
  ];

  return rotateZ(outer, spinOuter);
}

/** Space Rings, 3 x 3: dramatic futuristic twin-arch gantry frame with control console & 3-ring nested gyroscopes. */
export function spaceRings(frame: number): Mesh {
  const mesh: Mesh = [
    // Stepped futuristic octagonal-trimmed base deck
    ...steppedPlinth(2.92, 2.92, BASE_Z, M.darkSteel, M.steel, M.navy),
    // Recessed darker metallic launch bay pit deck
    ...box([-1.28, -1.28, BASE_Z], [1.28, 1.28, BASE_Z + 0.014], M.asphalt),
  ];

  // Glowing cyan floor safety circles beneath each of the 4 gyroscopic ring stations
  for (const [cx, cy] of CENTRES) {
    mesh.push(
      ...cylinder(cx, cy, BASE_Z + 0.012, BASE_Z + 0.022, 0.44, 0.44, 16, M.teal),
      ...cylinder(cx, cy, BASE_Z + 0.022, BASE_Z + 0.028, 0.37, 0.37, 16, M.darkSteel),
      ...cylinder(cx, cy, BASE_Z + 0.026, BASE_Z + 0.032, 0.14, 0.14, 8, M.steel),
    );
  }

  // Low perimeter futuristic safety guardrails with glowing cyan corner bollards
  for (const [ax, ay, bx, by] of [
    [-1.36, -1.36, 1.36, -1.36],
    [-1.36, -1.36, -1.36, 1.36],
    [1.36, -1.36, 1.36, 0.55],
    [-1.36, 1.36, 0.35, 1.36],
  ] as const) {
    mesh.push(...railSegment([ax, ay, BASE_Z], [bx, by, BASE_Z], 0.18, 3, M.steel, M.teal));
  }
  for (const [bx, by] of [
    [-1.36, -1.36],
    [1.36, -1.36],
    [-1.36, 1.36],
    [1.36, 1.36],
  ] as const) {
    mesh.push(
      ...cylinder(bx, by, BASE_Z, BASE_Z + 0.22, 0.045, 0.038, 6, M.navy),
      ...box(
        [bx - 0.025, by - 0.025, BASE_Z + 0.21],
        [bx + 0.025, by + 0.025, BASE_Z + 0.26],
        frame >= 0 ? M.cyanGlow : M.lit,
      ),
    );
  }

  // Dedicated sci-fi operator control console podium at the front-right corner (+x, +y)
  const conX = 1.12;
  const conY = 1.14;
  mesh.push(
    ...box([conX - 0.22, conY - 0.16, BASE_Z], [conX + 0.22, conY + 0.16, BASE_Z + 0.26], M.navy),
    ...box(
      [conX - 0.2, conY - 0.14, BASE_Z + 0.26],
      [conX + 0.2, conY + 0.14, BASE_Z + 0.34],
      M.steel,
    ),
    // Angled glowing radar/telemetry screen & indicator buttons
    ...box(
      [conX - 0.14, conY - 0.1, BASE_Z + 0.33],
      [conX + 0.14, conY + 0.04, BASE_Z + 0.42],
      M.glass,
    ),
    ...box(
      [conX - 0.11, conY - 0.07, BASE_Z + 0.36],
      [conX + 0.02, conY + 0.02, BASE_Z + 0.435],
      frame >= 0 ? M.cyanGlow : M.teal,
    ),
    ...box(
      [conX + 0.05, conY - 0.05, BASE_Z + 0.35],
      [conX + 0.11, conY + 0.02, BASE_Z + 0.4],
      M.redGlow,
    ),
    ...box(
      [conX - 0.1, conY + 0.06, BASE_Z + 0.34],
      [conX + 0.1, conY + 0.11, BASE_Z + 0.37],
      M.lit,
    ),
  );

  // Dramatic sweeping twin-arch metallic gantry frame spanning cleanly over the 4 gyroscope bays!
  for (const gy of [-0.58, 0.58]) {
    // Heavy bolted arch anchor shoes on -x and +x
    for (const sx of [-1.26, 1.26]) {
      mesh.push(
        ...box([sx - 0.14, gy - 0.14, BASE_Z], [sx + 0.14, gy + 0.14, BASE_Z + 0.2], M.darkSteel),
        ...box([sx - 0.1, gy - 0.1, BASE_Z + 0.2], [sx + 0.1, gy + 0.1, BASE_Z + 0.3], M.gold),
      );
    }
    // Primary parabolic cobalt-blue & chrome twin arch chords
    mesh.push(
      ...archCurve(
        0,
        gy,
        BASE_Z + 0.22,
        1.26,
        ARCH_TOP - (BASE_Z + 0.22),
        0.088,
        'x',
        12,
        M.blue,
        0.095,
      ),
      ...archCurve(
        0,
        gy,
        BASE_Z + 0.14,
        1.16,
        ARCH_TOP - (BASE_Z + 0.24),
        0.05,
        'x',
        12,
        M.chrome,
        0.055,
      ),
    );
    // Radial web struts tying inner and outer arch chords into a dramatic open truss arch!
    for (let i = 1; i < 12; i++) {
      const a = (i / 12) * Math.PI;
      const ox = Math.cos(a) * 1.26;
      const oz = BASE_Z + 0.22 + Math.sin(a) * (ARCH_TOP - (BASE_Z + 0.22));
      const ix = Math.cos(a) * 1.16;
      const iz = BASE_Z + 0.14 + Math.sin(a) * (ARCH_TOP - (BASE_Z + 0.24));
      mesh.push(...beam([ox, gy, oz], [ix, gy, iz], 0.028, M.gold));
    }
  }

  // Overhead longitudinal spine trusses & glowing cyan light strips connecting the twin arches
  for (const sx of [-0.58, 0, 0.58]) {
    const zArc = BASE_Z + 0.22 + Math.sin(Math.acos(sx / 1.26)) * (ARCH_TOP - (BASE_Z + 0.22));
    mesh.push(
      ...beam([sx, -0.62, zArc], [sx, 0.62, zArc], 0.068, M.steel),
      ...box(
        [sx - 0.03, -0.45, zArc + 0.032],
        [sx + 0.03, 0.45, zArc + 0.06],
        frame >= 0 ? M.cyanGlow : M.white,
      ),
    );
  }
  // Central overhead atomic crest hub between the twin arches
  mesh.push(
    ...dome(0, 0, ARCH_TOP - 0.04, 0.12, 0.08, 3, 8, M.gold),
    ...dome(0, 0, ARCH_TOP + 0.02, 0.06, 0.05, 3, 8, frame >= 0 ? M.cyanGlow : M.lit),
  );

  // 4 nested 3-ring gyroscope pods suspended from the twin arches
  const ringColors = [M.red, M.yellow, M.green, M.orange] as const;
  const riderColors = [M.blue, M.crimson, M.purple, M.teal] as const;
  CENTRES.forEach(([cx, cy], k) => {
    const zSuspend = BASE_Z + 0.18 + Math.sin(Math.acos(cx / 1.26)) * (ARCH_TOP - (BASE_Z + 0.22));
    mesh.push(
      // Gimbal swivel housing & suspension drop rod
      ...cylinder(cx, cy, zSuspend - 0.08, zSuspend + 0.04, 0.068, 0.058, 8, M.darkSteel),
      ...post(cx, cy, HUB_Z + OUTER_R, zSuspend - 0.06, 0.028, M.chrome),
      ...cylinder(cx, cy, HUB_Z + OUTER_R - 0.02, HUB_Z + OUTER_R + 0.04, 0.048, 0.048, 8, M.gold),
      // 3-ring nested gyro pod
      ...translateMesh(gyroPod(frame, k, ringColors[k]!, riderColors[k]!), cx, cy, HUB_Z),
    );
  });

  return mesh;
}

export const model = animatedRide('Space Rings', spaceRings);
