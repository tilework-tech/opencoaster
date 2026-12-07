import {
  beam,
  box,
  cylinder,
  material,
  PHYSICAL_Z,
  rotateX,
  rotateY,
  rotateZ,
  translateMesh,
} from '../../mesh';
import type { Material, Mesh } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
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

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

/** Weathered observatory dark-slate launch bay deck with metallic panel grid. */
const LAUNCH_BAY_DECK: Material = material(ramp('asphalt'), {
  finish: 'metal',
  rgbShader: ([x, y]) => {
    const gx = Math.abs(((x + 2) * 3) % 1);
    const gy = Math.abs(((y + 2) * 3) % 1);
    const seam = gx < 0.05 || gy < 0.05;
    const brush = (hash2(Math.floor(x * 46), Math.floor(y * 46), 19) - 0.5) * 16;
    const d = (seam ? -22 : 0) + brush;
    return [clampByte(72 + d), clampByte(78 + d), clampByte(90 + d)];
  },
});

const BRUSHED_STEEL: Material = material(ramp('steel'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const seam = Math.abs(((z / PHYSICAL_Z) * 9) % 1) < 0.08 ? -16 : 0;
    const b = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 23) - 0.5) * 14;
    const d = seam + b;
    return [clampByte(126 + d), clampByte(136 + d), clampByte(150 + d)];
  },
});

const BRUSHED_ALUMINUM: Material = material(ramp('white'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const b = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 29) - 0.5) * 14;
    return [clampByte(198 + b), clampByte(204 + b), clampByte(212 + b)];
  },
});

const SLATE_COBALT: Material = material(ramp('blue'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const rivet = Math.abs(((x + y) * 10 + (z / PHYSICAL_Z) * 10) % 1) < 0.08 ? -18 : 0;
    const b = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 31) - 0.5) * 14;
    const d = rivet + b;
    return [clampByte(48 + d * 0.7), clampByte(74 + d * 0.9), clampByte(116 + d)];
  },
});

const ANTIQUE_BRASS: Material = material(ramp('yellow'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const b = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 37) - 0.5) * 14;
    return [clampByte(192 + b), clampByte(154 + b * 0.9), clampByte(66 + b * 0.6)];
  },
});

const RETRO_TEAL: Material = material(ramp('signal'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const b = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 41) - 0.5) * 14;
    return [clampByte(46 + b * 0.7), clampByte(116 + b), clampByte(122 + b)];
  },
});

const CONSOLE_TEAL: Material = material(ramp('signal'), {
  finish: 'glass',
  rgbShader: ([x, , z]) => {
    const s = Math.sin(x * 30 + z * 30) * 10;
    return [clampByte(68 + s * 0.6), clampByte(156 + s), clampByte(164 + s)];
  },
});

const RING_CRIMSON = material(ramp('red'), { finish: 'metal', levelBias: -0.2 });
const RING_OCHRE = material(ramp('yellow'), { finish: 'metal', levelBias: -0.15 });
const RING_EMERALD = material(ramp('green'), { finish: 'metal', levelBias: -0.2 });
const RING_COPPER = material(ramp('orange'), { finish: 'metal', levelBias: -0.15 });

/** Three nested concentric metallic gyroscopic rings with brass trunnions & tumbling rider. */
function gyroPod(frame: number, phaseIdx: number, ringColor: Material, riderColor: Material): Mesh {
  const spinOuter = frame < 0 ? 0.35 * phaseIdx : ((frame + phaseIdx * 2) / 8) * TAU;
  const pitchMid = frame < 0 ? 0.25 : ((frame * 2 + phaseIdx * 3) / 8) * TAU;
  const rollInner = frame < 0 ? -0.15 : ((frame * 3 + phaseIdx) / 8) * TAU;

  const inner: Mesh = [
    ...torusRing(0, 0, 0, INNER_R, 0.03, 12, 'xz', M.darkSteel, ANTIQUE_BRASS, 3),
    ...beam([-INNER_R, 0, 0], [INNER_R, 0, 0], 0.024, BRUSHED_ALUMINUM),
    ...box([-0.085, -0.075, -0.135], [0.085, 0.075, -0.07], SLATE_COBALT),
    ...box([-0.09, -0.08, -0.085], [0.09, -0.035, 0.115], SLATE_COBALT),
    ...box([-0.095, -0.075, -0.12], [-0.065, 0.065, 0.04], M.blue),
    ...box([0.065, -0.075, -0.12], [0.095, 0.065, 0.04], M.blue),
    ...beam([-0.055, -0.04, 0.08], [-0.045, 0.065, -0.02], 0.024, ANTIQUE_BRASS),
    ...beam([0.055, -0.04, 0.08], [0.045, 0.065, -0.02], 0.024, ANTIQUE_BRASS),
    ...beam([-0.07, 0.075, -0.155], [0.07, 0.075, -0.155], 0.02, BRUSHED_ALUMINUM),
  ];
  if (frame >= 0) {
    inner.push(...sculptedRider(0, 0.01, -0.075, Math.PI / 2, riderColor, M.darkWood));
  }

  const mid: Mesh = [
    ...torusRing(0, 0, 0, MID_R, 0.038, 14, 'yz', ringColor, BRUSHED_ALUMINUM, 4),
    ...beam([-MID_R, 0, 0], [-INNER_R, 0, 0], 0.036, ANTIQUE_BRASS),
    ...beam([INNER_R, 0, 0], [MID_R, 0, 0], 0.036, ANTIQUE_BRASS),
    ...[-1, 1].flatMap((s) => [
      ...box(
        [-0.028, s * (MID_R - 0.01) - 0.028, -0.028],
        [0.028, s * (MID_R - 0.01) + 0.028, 0.028],
        BRUSHED_ALUMINUM,
      ),
      ...box(
        [-0.028, -0.028, s * (MID_R - 0.01) - 0.028],
        [0.028, 0.028, s * (MID_R - 0.01) + 0.028],
        BRUSHED_ALUMINUM,
      ),
    ]),
    ...rotateY(inner, rollInner, 0, 0),
  ];

  const outer: Mesh = [
    ...torusRing(0, 0, 0, OUTER_R, 0.044, 16, 'xz', BRUSHED_ALUMINUM, SLATE_COBALT, 4),
    ...beam([0, 0, MID_R], [0, 0, OUTER_R], 0.042, ANTIQUE_BRASS),
    ...beam([0, 0, -MID_R], [0, 0, -OUTER_R], 0.042, ANTIQUE_BRASS),
    ...[-1, 1].flatMap((s) => [
      ...cylinder(s * OUTER_R, 0, -0.032, 0.032, 0.036, 0.036, 6, ANTIQUE_BRASS, {
        capBottom: true,
      }),
    ]),
    ...rotateX(mid, pitchMid, 0, 0),
  ];

  return rotateZ(outer, spinOuter);
}

/** Space Rings, 3 x 3: retro-observatory twin-arch riveted gantry frame with telemetry podium & 4 nested gyroscopes. */
export function spaceRings(frame: number): Mesh {
  const mesh: Mesh = [
    ...steppedPlinth(2.92, 2.92, BASE_Z, M.darkSteel, BRUSHED_STEEL, SLATE_COBALT),
    ...box([-1.28, -1.28, BASE_Z], [1.28, 1.28, BASE_Z + 0.014], LAUNCH_BAY_DECK),
  ];

  // Restrained oxidized-teal & brass observatory floor station rings beneath each gyro pod
  for (const [cx, cy] of CENTRES) {
    mesh.push(
      ...cylinder(cx, cy, BASE_Z + 0.012, BASE_Z + 0.022, 0.44, 0.44, 16, RETRO_TEAL),
      ...cylinder(cx, cy, BASE_Z + 0.022, BASE_Z + 0.028, 0.37, 0.37, 16, M.darkSteel),
      ...cylinder(cx, cy, BASE_Z + 0.026, BASE_Z + 0.032, 0.14, 0.14, 8, ANTIQUE_BRASS),
    );
  }

  for (const [ax, ay, bx, by] of [
    [-1.36, -1.36, 1.36, -1.36],
    [-1.36, -1.36, -1.36, 1.36],
    [1.36, -1.36, 1.36, 0.55],
    [-1.36, 1.36, 0.35, 1.36],
  ] as const) {
    mesh.push(
      ...railSegment([ax, ay, BASE_Z], [bx, by, BASE_Z], 0.18, 3, BRUSHED_STEEL, RETRO_TEAL),
    );
  }
  for (const [bx, by] of [
    [-1.36, -1.36],
    [1.36, -1.36],
    [-1.36, 1.36],
    [1.36, 1.36],
  ] as const) {
    mesh.push(
      ...cylinder(bx, by, BASE_Z, BASE_Z + 0.22, 0.045, 0.038, 6, SLATE_COBALT),
      ...box(
        [bx - 0.024, by - 0.024, BASE_Z + 0.21],
        [bx + 0.024, by + 0.024, BASE_Z + 0.26],
        frame >= 0 ? M.lit : ANTIQUE_BRASS,
      ),
    );
  }

  // Mission-control telemetry console podium at front-right corner
  const conX = 1.12;
  const conY = 1.14;
  mesh.push(
    ...box(
      [conX - 0.22, conY - 0.16, BASE_Z],
      [conX + 0.22, conY + 0.16, BASE_Z + 0.26],
      SLATE_COBALT,
    ),
    ...box(
      [conX - 0.2, conY - 0.14, BASE_Z + 0.26],
      [conX + 0.2, conY + 0.14, BASE_Z + 0.34],
      BRUSHED_STEEL,
    ),
    ...box(
      [conX - 0.14, conY - 0.1, BASE_Z + 0.33],
      [conX + 0.14, conY + 0.04, BASE_Z + 0.42],
      M.glass,
    ),
    ...box(
      [conX - 0.11, conY - 0.07, BASE_Z + 0.36],
      [conX + 0.02, conY + 0.02, BASE_Z + 0.435],
      frame >= 0 ? CONSOLE_TEAL : RETRO_TEAL,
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

  // Twin riveted parabolic gantry arches spanning over the 4 gyroscope stations
  for (const gy of [-0.58, 0.58]) {
    for (const sx of [-1.26, 1.26]) {
      mesh.push(
        ...box([sx - 0.14, gy - 0.14, BASE_Z], [sx + 0.14, gy + 0.14, BASE_Z + 0.2], M.darkSteel),
        ...box(
          [sx - 0.1, gy - 0.1, BASE_Z + 0.2],
          [sx + 0.1, gy + 0.1, BASE_Z + 0.3],
          ANTIQUE_BRASS,
        ),
      );
    }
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
        SLATE_COBALT,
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
        BRUSHED_ALUMINUM,
        0.055,
      ),
    );
    for (let i = 1; i < 12; i++) {
      const a = (i / 12) * Math.PI;
      const ox = Math.cos(a) * 1.26;
      const oz = BASE_Z + 0.22 + Math.sin(a) * (ARCH_TOP - (BASE_Z + 0.22));
      const ix = Math.cos(a) * 1.16;
      const iz = BASE_Z + 0.14 + Math.sin(a) * (ARCH_TOP - (BASE_Z + 0.24));
      mesh.push(...beam([ox, gy, oz], [ix, gy, iz], 0.028, ANTIQUE_BRASS));
    }
  }

  for (const sx of [-0.58, 0, 0.58]) {
    const zArc = BASE_Z + 0.22 + Math.sin(Math.acos(sx / 1.26)) * (ARCH_TOP - (BASE_Z + 0.22));
    mesh.push(
      ...beam([sx, -0.62, zArc], [sx, 0.62, zArc], 0.068, BRUSHED_STEEL),
      ...box(
        [sx - 0.028, -0.45, zArc + 0.032],
        [sx + 0.028, 0.45, zArc + 0.058],
        frame >= 0 ? CONSOLE_TEAL : BRUSHED_ALUMINUM,
      ),
    );
  }
  mesh.push(
    ...dome(0, 0, ARCH_TOP - 0.04, 0.12, 0.08, 3, 8, ANTIQUE_BRASS),
    ...dome(0, 0, ARCH_TOP + 0.02, 0.06, 0.05, 3, 8, frame >= 0 ? M.lit : RETRO_TEAL),
  );

  const ringColors = [RING_CRIMSON, RING_OCHRE, RING_EMERALD, RING_COPPER] as const;
  const riderColors = [SLATE_COBALT, M.crimson, M.purple, RETRO_TEAL] as const;
  CENTRES.forEach(([cx, cy], k) => {
    const zSuspend = BASE_Z + 0.18 + Math.sin(Math.acos(cx / 1.26)) * (ARCH_TOP - (BASE_Z + 0.22));
    mesh.push(
      ...cylinder(cx, cy, zSuspend - 0.08, zSuspend + 0.04, 0.068, 0.058, 8, M.darkSteel),
      ...post(cx, cy, HUB_Z + OUTER_R, zSuspend - 0.06, 0.028, BRUSHED_ALUMINUM),
      ...cylinder(
        cx,
        cy,
        HUB_Z + OUTER_R - 0.02,
        HUB_Z + OUTER_R + 0.04,
        0.048,
        0.048,
        8,
        ANTIQUE_BRASS,
      ),
      ...translateMesh(gyroPod(frame, k, ringColors[k]!, riderColors[k]!), cx, cy, HUB_Z),
    );
  });

  return mesh;
}

export const model = animatedRide('Space Rings', spaceRings);
