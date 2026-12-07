import { beam, box, cylinder, material, PHYSICAL_Z, polygon, quad } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import { animatedRide } from '../rides/common';
import { M, TAU, bulbs, dome, post, steppedPlinth } from './parts';

const BASE_Z = 0.1;
const DOME_SEGS = 12;

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

/** Weathered Art-Deco terrazzo tile cinema forecourt plaza (eliminates glaring beige slab). */
const TERRAZZO_PLAZA: Material = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, y]) => {
    const gx = ((x + 2) * 3.5) % 1;
    const gy = ((y + 2) * 3.5) % 1;
    const joint = gx < 0.06 || gy < 0.06;
    const checker = (Math.floor((x + 2) * 3.5) + Math.floor((y + 2) * 3.5)) & 1;
    const fleck = (hash2(Math.floor(x * 46), Math.floor(y * 46), 19) - 0.5) * 20;
    const base = checker ? 136 : 124;
    const d = (joint ? -26 : 0) + fleck;
    return [clampByte(base + d), clampByte(base - 2 + d * 0.96), clampByte(base - 8 + d * 0.92)];
  },
});

/** Brushed warm champagne-pewter & weathered alabaster geodesic dome shell panels. */
const DOME_ALABASTER: Material = material(ramp('animal-ivory'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const brush = (hash2(Math.floor((x + y) * 42), Math.floor(z * 42), 29) - 0.5) * 16;
    const alt = Math.sin((z / PHYSICAL_Z) * 14) * 6;
    const d = brush + alt;
    return [clampByte(178 + d), clampByte(172 + d * 0.98), clampByte(162 + d * 0.95)];
  },
});

const DOME_PEWTER: Material = material(ramp('steel'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const brush = (hash2(Math.floor((x + y) * 42), Math.floor(z * 42), 37) - 0.5) * 16;
    return [clampByte(142 + brush), clampByte(148 + brush), clampByte(158 + brush)];
  },
});

const SLATE_NAVY: Material = material(ramp('blue'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const g = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 43) - 0.5) * 14;
    return [clampByte(42 + g * 0.7), clampByte(62 + g * 0.9), clampByte(94 + g)];
  },
});

const ANTIQUE_BRASS: Material = material(ramp('yellow'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const b = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 53) - 0.5) * 14;
    return [clampByte(192 + b), clampByte(154 + b * 0.9), clampByte(68 + b * 0.6)];
  },
});

const ART_DECO_BURGUNDY: Material = material(ramp('red'), {
  finish: 'masonry',
  rgbShader: ([x, , z]) => {
    const flute = Math.sin(x * 46) * 8;
    const grit = (hash2(Math.floor(x * 42), Math.floor(z * 42), 59) - 0.5) * 14;
    const d = flute + grit;
    return [clampByte(116 + d), clampByte(42 + d * 0.6), clampByte(54 + d * 0.7)];
  },
});

const VELVET_CRIMSON: Material = material(ramp('red'), {
  rgbShader: ([x, y, z]) => {
    const fold = Math.sin(x * 32) * 12;
    const weave = (hash2(Math.floor(x * 52), Math.floor((y + z) * 52), 61) - 0.5) * 12;
    const d = fold + weave;
    return [clampByte(146 + d), clampByte(38 + d * 0.6), clampByte(42 + d * 0.6)];
  },
});

const LIMESTONE: Material = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, , z]) => {
    const flute = Math.sin(x * 54) * 8;
    const grit = (hash2(Math.floor(x * 40), Math.floor(z * 40), 67) - 0.5) * 14;
    const d = flute + grit;
    return [clampByte(178 + d), clampByte(170 + d * 0.96), clampByte(152 + d * 0.9)];
  },
});

const WARM_MARQUEE_BACKLIT: Material = material(ramp('animal-ivory'), {
  finish: 'paint',
  rgbShader: ([x, , z]) => {
    const zu = z / PHYSICAL_Z;
    const row = (zu * 28) % 1;
    const track = Math.abs(row) < 0.14 ? -18 : 0;
    // Subtle dark-crimson cinema marquee letter-tile blocks across the backlit ivory board
    const cell = Math.floor((x + 2) * 18);
    const letter =
      row > 0.28 && row < 0.78 && hash2(cell, Math.floor(zu * 28), 79) > 0.42 ? -76 : 0;
    const g = (hash2(Math.floor(x * 40), Math.floor(z * 40), 71) - 0.5) * 10;
    const d = track + g;
    return [
      clampByte(226 + d + letter * 0.75),
      clampByte(214 + d * 0.95 + letter * 1.15),
      clampByte(178 + d * 0.85 + letter * 1.05),
    ];
  },
});

const TEAL_DECO_ACCENT: Material = material(ramp('signal'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const g = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 73) - 0.5) * 14;
    return [clampByte(54 + g * 0.7), clampByte(126 + g), clampByte(132 + g)];
  },
});

const LOBBY_GLASS: Material = material(ramp('glass'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const warm = Math.max(0, Math.min(1, (0.42 - z / PHYSICAL_Z) * 3.5));
    const glint = Math.abs(((x + y) * 5 + z * 4) % 1) < 0.14 ? 42 : 0;
    return [
      clampByte(48 + warm * 68 + glint),
      clampByte(56 + warm * 54 + glint),
      clampByte(68 + warm * 18 + glint * 1.1),
    ];
  },
});

/** Geodesic dome profile (z, radius), staying under 1.46 so total height fits 2..4 GH cleanly. */
const DOME_RINGS: ReadonlyArray<readonly [z: number, r: number]> = [
  [BASE_Z + 0.04, 1.24],
  [0.44, 1.22],
  [0.74, 1.11],
  [1.0, 0.9],
  [1.2, 0.62],
  [1.33, 0.3],
];

/** Geodesic triangulated Art-Deco dome shell with champagne-pewter panels & brass/slate ribs. */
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
      const matA = (r + i) % 2 === 0 ? DOME_ALABASTER : DOME_PEWTER;
      const matB = (r + i) % 2 === 0 ? DOME_PEWTER : DOME_ALABASTER;
      out.push(...polygon([p00, p01, upper], matA), ...polygon([lower, p11, p10], matB));
      const g00 = ringPt(r, i, 0.014);
      const g01 = ringPt(r, iNext, 0.014);
      const g10 = ringPt(r + 1, i, 0.014);
      const g11 = ringPt(r + 1, iNext, 0.014);
      out.push(
        ...beam(g00, g01, 0.022, r % 2 === 0 ? ANTIQUE_BRASS : SLATE_NAVY),
        ...beam(g00, r % 2 === 0 ? g10 : g11, 0.024, SLATE_NAVY),
      );
    }
  }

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
          ANTIQUE_BRASS,
        ),
      );
    }
  }

  // Stepped Art-Deco oculus cap & warm amber glass lantern crown at dome apex
  out.push(
    ...cylinder(0, 0, 1.31, 1.37, 0.34, 0.24, 12, SLATE_NAVY),
    ...cylinder(0, 0, 1.37, 1.41, 0.24, 0.14, 12, ANTIQUE_BRASS),
    ...dome(0, 0, 1.4, 0.11, 0.06, 3, 10, TEAL_DECO_ACCENT),
    // Base drum collar around the dome
    ...cylinder(0, 0, BASE_Z, BASE_Z + 0.14, 1.29, 1.27, 24, SLATE_NAVY),
    ...cylinder(0, 0, BASE_Z + 0.14, BASE_Z + 0.175, 1.3, 1.28, 24, ANTIQUE_BRASS, {
      capTop: false,
    }),
  );
  return out;
}

/** 3D Cinema, 3 x 3: classic 1930s Art-Deco geodesic movie palace with brass marquee, velvet canopy & poster cases. */
export function cinema3d(frame: number): Mesh {
  const mesh: Mesh = [
    ...steppedPlinth(2.92, 2.92, BASE_Z, M.stoneDark, TERRAZZO_PLAZA, ANTIQUE_BRASS),
    // Velvet arrival carpet & brass stanchions on the +y forecourt
    ...box([-0.26, 0.96, BASE_Z], [0.26, 1.47, BASE_Z + 0.02], VELVET_CRIMSON),
    ...box([-0.29, 0.96, BASE_Z], [-0.25, 1.47, BASE_Z + 0.024], ANTIQUE_BRASS),
    ...box([0.25, 0.96, BASE_Z], [0.29, 1.47, BASE_Z + 0.024], ANTIQUE_BRASS),
    ...geodesicDome(),
  ];

  for (const sx of [-0.34, 0.34]) {
    mesh.push(
      ...post(sx, 1.43, BASE_Z, BASE_Z + 0.18, 0.018, ANTIQUE_BRASS),
      ...beam([sx, 1.33, BASE_Z + 0.14], [sx, 1.43, BASE_Z + 0.14], 0.016, VELVET_CRIMSON),
    );
  }

  // Grand Art-Deco marquee entrance pavilion projecting along +y
  const fy0 = 0.86;
  const fy1 = 1.34;
  mesh.push(
    ...box([-0.68, fy0, BASE_Z], [0.68, fy1, 0.64], ART_DECO_BURGUNDY),
    // Fluted limestone Art-Deco pilasters with brass capitals
    ...[-0.66, -0.3, 0.3, 0.66].flatMap((px) => [
      ...box([px - 0.055, fy1 - 0.04, BASE_Z], [px + 0.055, fy1 + 0.04, 0.66], LIMESTONE),
      ...box([px - 0.065, fy1 - 0.05, 0.62], [px + 0.065, fy1 + 0.05, 0.68], ANTIQUE_BRASS),
    ]),
    // Warm-lit double glazed lobby doors & brass mullion
    ...box([-0.24, fy1 - 0.04, BASE_Z + 0.02], [0.24, fy1 + 0.01, 0.44], LOBBY_GLASS),
    ...beam([0, fy1 + 0.015, BASE_Z + 0.02], [0, fy1 + 0.015, 0.44], 0.024, ANTIQUE_BRASS),
    // Miniature Art-Deco brass & glass ticket booth centered in the lobby alcove
    ...box([-0.1, fy1 - 0.02, BASE_Z + 0.02], [0.1, fy1 + 0.09, 0.24], VELVET_CRIMSON),
    ...box([-0.11, fy1 - 0.02, 0.24], [0.11, fy1 + 0.1, 0.27], ANTIQUE_BRASS),
    ...box([-0.08, fy1, 0.27], [0.08, fy1 + 0.08, 0.4], M.warmGlow),
  );

  // Draped burgundy velvet scalloped cinema canopy with brass valance fringe
  for (let i = 0; i < 6; i++) {
    const x0 = -0.58 + (i / 6) * 1.16;
    const x1 = -0.58 + ((i + 1) / 6) * 1.16;
    mesh.push(
      ...quad(
        [
          [x0, fy1, 0.59],
          [x1, fy1, 0.59],
          [x1, fy1 + 0.16, 0.48],
          [x0, fy1 + 0.16, 0.48],
        ],
        i % 2 === 0 ? VELVET_CRIMSON : ART_DECO_BURGUNDY,
      ),
      ...polygon(
        [
          [x0, fy1 + 0.16, 0.48],
          [x0 + 0.03, fy1 + 0.16, 0.43],
          [x1 - 0.03, fy1 + 0.16, 0.43],
          [x1, fy1 + 0.16, 0.48],
        ],
        ANTIQUE_BRASS,
      ),
    );
  }

  // Brass-framed vintage illuminated movie poster cases flanking the entry doors
  for (const [px, posterMat, accentMat] of [
    [-0.48, M.orange, TEAL_DECO_ACCENT],
    [0.48, SLATE_NAVY, M.warmGlow],
  ] as const) {
    mesh.push(
      ...box([px - 0.13, fy1 - 0.01, 0.16], [px + 0.13, fy1 + 0.045, 0.52], ANTIQUE_BRASS),
      ...box([px - 0.095, fy1 + 0.035, 0.195], [px + 0.095, fy1 + 0.055, 0.485], posterMat),
      ...box([px - 0.06, fy1 + 0.05, 0.26], [px + 0.06, fy1 + 0.062, 0.42], accentMat),
      ...box([px - 0.08, fy1 + 0.045, 0.485], [px + 0.08, fy1 + 0.06, 0.51], M.lit),
    );
  }

  // Stepped Art-Deco bronze & backlit ivory marquee signboard with chasing warm bulbs
  mesh.push(
    ...box([-0.74, fy1 - 0.12, 0.62], [0.74, fy1 + 0.13, 0.9], SLATE_NAVY),
    ...box([-0.68, fy1 + 0.115, 0.66], [0.68, fy1 + 0.145, 0.85], WARM_MARQUEE_BACKLIT),
    // Bold crimson & teal-glass "3D" relief crest emblems on the marquee letterboard
    ...box([-0.54, fy1 + 0.14, 0.71], [-0.26, fy1 + 0.16, 0.81], VELVET_CRIMSON),
    ...box([-0.14, fy1 + 0.14, 0.71], [0.14, fy1 + 0.16, 0.81], TEAL_DECO_ACCENT),
    ...box([0.26, fy1 + 0.14, 0.71], [0.54, fy1 + 0.16, 0.81], VELVET_CRIMSON),
    // Stepped Art-Deco antique brass marquee crown & twin limestone vertical pylons
    ...box([-0.78, fy1 - 0.13, 0.89], [0.78, fy1 + 0.14, 0.94], ANTIQUE_BRASS),
    ...box([-0.46, fy1 - 0.08, 0.94], [0.46, fy1 + 0.1, 1.04], VELVET_CRIMSON),
    ...box([-0.24, fy1 - 0.06, 1.04], [0.24, fy1 + 0.08, 1.15], ANTIQUE_BRASS),
    ...box([-0.08, fy1 - 0.04, 1.15], [0.08, fy1 + 0.06, 1.24], M.warmGlow),
    ...[-0.64, 0.64].flatMap((fx) => [
      ...box([fx - 0.045, fy1 - 0.02, 0.92], [fx + 0.045, fy1 + 0.11, 1.14], LIMESTONE),
      ...box(
        [fx - 0.02, fy1 + 0.09, 0.95],
        [fx + 0.02, fy1 + 0.13, 1.12],
        frame >= 0 ? M.warmGlow : TEAL_DECO_ACCENT,
      ),
    ]),
    ...bulbs([-0.68, fy1 + 0.155, 0.875], [0.68, fy1 + 0.155, 0.875], 11, frame, 8, 0.042),
    ...bulbs([-0.68, fy1 + 0.155, 0.645], [0.68, fy1 + 0.155, 0.645], 11, frame + 4, 8, 0.042),
  );

  // Chasing warm architectural uplights ringing the base of the geodesic dome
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
        lit ? M.lit : SLATE_NAVY,
      ),
    );
  }

  return mesh;
}

export const model = animatedRide('3D Cinema', cinema3d);
