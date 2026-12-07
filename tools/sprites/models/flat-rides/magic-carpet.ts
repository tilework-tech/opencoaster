import { beam, box, cylinder, material, polygon, quad, translateMesh } from '../../mesh';
import type { Material, Mesh } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import { animatedRide } from '../rides/common';
import {
  CAR_COLOURS,
  M,
  TAU,
  archCurve,
  dome,
  lantern,
  post,
  sculptedRider,
  steppedPlinth,
} from './parts';

const BASE_Z = 0.14;
const AXLE_Z = 1.46;
const ARM = 0.98;
const PIVOTS = [-0.56, 0.56] as const;
const CAR_DROP = 0.16;

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

/** Carved warm sandstone & mosaic-inlaid Arabian palace stage deck. */
const PALACE_SANDSTONE: Material = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, y]) => {
    const gx = Math.abs(((x + 2) * 4) % 1);
    const gy = Math.abs(((y + 4) * 4) % 1);
    const joint = gx < 0.07 || gy < 0.07;
    const grit = (hash2(Math.floor(x * 42), Math.floor(y * 42), 19) - 0.5) * 20;
    const d = (joint ? -24 : 0) + grit;
    return [clampByte(168 + d), clampByte(150 + d * 0.94), clampByte(120 + d * 0.85)];
  },
});

/** Intricately woven Persian rug tapestry shader with geometric diamond medallion & border motif! */
const PERSIAN_TAPESTRY: Material = material(ramp('red'), {
  rgbShader: ([x, y]) => {
    const weave = (hash2(Math.floor(x * 64), Math.floor(y * 64), 29) - 0.5) * 16;
    const ax = Math.abs(x);
    const ay = Math.abs(y);
    // Outer antique-gold geometric fret border
    if (ax > 0.29 || ay > 0.68) {
      const fret = (Math.floor(x * 16) + Math.floor(y * 16)) & 1;
      return fret
        ? [clampByte(188 + weave), clampByte(148 + weave), clampByte(64 + weave)]
        : [clampByte(132 + weave), clampByte(36 + weave), clampByte(42 + weave)];
    }
    // Inner indigo & lapis diamond medallions
    const diamond = Math.abs(ax * 2.4) + Math.abs(((ay * 2.1) % 1) - 0.5);
    if (diamond < 0.28) {
      return [clampByte(48 + weave), clampByte(106 + weave), clampByte(112 + weave)];
    }
    if (diamond < 0.42) {
      return [clampByte(76 + weave), clampByte(48 + weave), clampByte(108 + weave)];
    }
    return [clampByte(146 + weave), clampByte(38 + weave), clampByte(44 + weave)];
  },
});

const ANTIQUE_GOLD: Material = material(ramp('yellow'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const hammer = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 37) - 0.5) * 16;
    return [clampByte(192 + hammer), clampByte(152 + hammer * 0.9), clampByte(64 + hammer * 0.6)];
  },
});

const ROYAL_PLUM: Material = material(ramp('purple'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const g = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 41) - 0.5) * 16;
    return [clampByte(88 + g), clampByte(50 + g * 0.8), clampByte(112 + g)];
  },
});

const LAPIS_TILE: Material = material(ramp('signal'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const tile = Math.abs(((x + y) * 12) % 1) < 0.1 ? -18 : 0;
    const g = (hash2(Math.floor((x + y) * 46), Math.floor(z * 46), 47) - 0.5) * 14;
    const d = tile + g;
    return [clampByte(44 + d * 0.7), clampByte(108 + d), clampByte(116 + d)];
  },
});

const DEEP_CRIMSON: Material = material(ramp('red'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const g = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 53) - 0.5) * 14;
    return [clampByte(142 + g), clampByte(38 + g * 0.6), clampByte(42 + g * 0.6)];
  },
});

const WARM_IVORY: Material = material(ramp('animal-ivory'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const g = (hash2(Math.floor((x + y) * 42), Math.floor(z * 42), 59) - 0.5) * 12;
    return [clampByte(198 + g), clampByte(188 + g * 0.95), clampByte(162 + g * 0.9)];
  },
});

/** Richly woven tasselled Persian flying carpet gondola with scrolled antique-gold end-rails & 12 riders. */
function flyingCarpet(withRiders: boolean): Mesh {
  const zDeck = -CAR_DROP;
  const mesh: Mesh = [
    ...box([-0.39, -0.82, zDeck - 0.035], [0.39, 0.82, zDeck], ANTIQUE_GOLD),
    ...box([-0.36, -0.78, zDeck], [0.36, 0.78, zDeck + 0.058], PERSIAN_TAPESTRY),
    ...box([-0.055, -0.72, zDeck + 0.055], [0.055, 0.72, zDeck + 0.22], ROYAL_PLUM),
    ...box([-0.065, -0.73, zDeck + 0.21], [0.065, 0.73, zDeck + 0.245], ANTIQUE_GOLD),
  ];

  for (const side of [-1, 1]) {
    mesh.push(
      ...beam(
        [side * 0.36, -0.76, zDeck + 0.05],
        [side * 0.36, 0.76, zDeck + 0.05],
        0.045,
        DEEP_CRIMSON,
      ),
      ...beam(
        [side * 0.36, -0.76, zDeck + 0.16],
        [side * 0.36, 0.76, zDeck + 0.16],
        0.032,
        ANTIQUE_GOLD,
      ),
    );
    for (let i = -3; i <= 3; i++) {
      mesh.push(...post(side * 0.36, i * 0.24, zDeck + 0.05, zDeck + 0.16, 0.016, ANTIQUE_GOLD));
    }

    const endY = side * 0.78;
    const tipY = side * 0.94;
    mesh.push(
      ...quad(
        [
          [-0.36, endY, zDeck],
          [0.36, endY, zDeck],
          [0.26, tipY, zDeck + 0.14],
          [-0.26, tipY, zDeck + 0.14],
        ],
        PERSIAN_TAPESTRY,
      ),
      ...beam([-0.37, endY, zDeck + 0.06], [-0.26, tipY, zDeck + 0.17], 0.04, ANTIQUE_GOLD),
      ...beam([0.37, endY, zDeck + 0.06], [0.26, tipY, zDeck + 0.17], 0.04, ANTIQUE_GOLD),
      ...beam(
        [-0.26, tipY, zDeck + 0.17],
        [0, tipY + side * 0.04, zDeck + 0.24],
        0.042,
        ANTIQUE_GOLD,
      ),
      ...beam(
        [0.26, tipY, zDeck + 0.17],
        [0, tipY + side * 0.04, zDeck + 0.24],
        0.042,
        ANTIQUE_GOLD,
      ),
      ...[-0.32, 0.32].flatMap((tx) => [
        ...post(tx, tipY - side * 0.05, zDeck - 0.08, zDeck + 0.06, 0.022, ANTIQUE_GOLD),
        ...cylinder(
          tx,
          tipY - side * 0.05,
          zDeck - 0.14,
          zDeck - 0.07,
          0.038,
          0.018,
          6,
          DEEP_CRIMSON,
        ),
      ]),
    );

    for (let i = 0; i < 9; i++) {
      const ty = -0.72 + (i / 8) * 1.44;
      mesh.push(
        ...box(
          [side * 0.385 - 0.02, ty - 0.032, zDeck - 0.095],
          [side * 0.385 + 0.02, ty + 0.032, zDeck - 0.01],
          i % 2 === 0 ? ANTIQUE_GOLD : M.orange,
        ),
      );
    }
  }

  for (let i = 0; i < 6; i++) {
    const ry = -0.62 + i * 0.248;
    for (const side of [-1, 1]) {
      const rx = side * 0.21;
      mesh.push(
        ...box([rx - 0.1, ry - 0.08, zDeck + 0.05], [rx + 0.1, ry + 0.08, zDeck + 0.11], M.navy),
        ...beam(
          [rx - 0.09, ry + 0.06, zDeck + 0.17],
          [rx + 0.09, ry + 0.06, zDeck + 0.17],
          0.02,
          ANTIQUE_GOLD,
        ),
      );
      if (withRiders) {
        mesh.push(
          ...sculptedRider(
            rx,
            ry,
            zDeck + 0.08,
            side > 0 ? 0 : Math.PI,
            CAR_COLOURS[(i * 2 + (side > 0 ? 0 : 1)) % CAR_COLOURS.length]!,
            i % 2 === 0 ? M.darkWood : M.chestnut,
          ),
        );
      }
    }
  }

  return mesh;
}

/** Magic Carpet, 1 x 4: carved sandstone Moorish palace stage, antique-brass filigree towers & woven Persian carpet. */
export function magicCarpet(frame: number): Mesh {
  const mesh: Mesh = [
    ...steppedPlinth(0.94, 3.84, BASE_Z, M.stoneDark, PALACE_SANDSTONE, ANTIQUE_GOLD),
    ...box([-0.3, -1.78, BASE_Z], [0.3, 1.78, BASE_Z + 0.025], PERSIAN_TAPESTRY),
    ...box([-0.33, -1.8, BASE_Z], [-0.29, 1.8, BASE_Z + 0.028], ANTIQUE_GOLD),
    ...box([0.29, -1.8, BASE_Z], [0.33, 1.8, BASE_Z + 0.028], ANTIQUE_GOLD),
    // Hammered golden genie-lamp centerpiece on the palace stage
    ...cylinder(0, 0, BASE_Z + 0.02, BASE_Z + 0.08, 0.2, 0.16, 8, M.stone),
    ...cylinder(0, 0, BASE_Z + 0.08, BASE_Z + 0.16, 0.08, 0.14, 8, ANTIQUE_GOLD),
    ...dome(0, 0, BASE_Z + 0.15, 0.14, 0.08, 3, 8, ANTIQUE_GOLD),
    ...beam([0, 0.1, BASE_Z + 0.16], [0, 0.24, BASE_Z + 0.23], 0.036, ANTIQUE_GOLD),
    ...dome(0, 0, BASE_Z + 0.22, 0.045, 0.055, 3, 6, LAPIS_TILE),
  ];

  // Four warm glowing Moroccan brass corner lanterns
  for (const sx of [-0.41, 0.41]) {
    for (const sy of [-1.76, 1.76]) {
      mesh.push(
        ...box([sx - 0.06, sy - 0.06, BASE_Z], [sx + 0.06, sy + 0.06, BASE_Z + 0.14], ROYAL_PLUM),
        ...post(sx, sy, BASE_Z + 0.14, BASE_Z + 0.36, 0.022, ANTIQUE_GOLD),
        ...lantern(sx, sy, BASE_Z + 0.35, 1.15, ANTIQUE_GOLD, frame >= 0 ? M.warmGlow : M.lit),
      );
    }
  }

  // Moorish horseshoe-arch twin A-frame support towers with lapis tile inlays
  for (const x of [-0.43, 0.43]) {
    for (const sy of [-1.42, 1.42]) {
      mesh.push(
        ...box([x - 0.06, sy - 0.12, BASE_Z], [x + 0.06, sy + 0.12, BASE_Z + 0.16], M.navy),
      );
    }
    mesh.push(
      ...beam([x, -1.42, BASE_Z + 0.12], [x, 0, AXLE_Z], 0.092, ROYAL_PLUM),
      ...beam([x, 1.42, BASE_Z + 0.12], [x, 0, AXLE_Z], 0.092, ROYAL_PLUM),
      ...beam([x, -1.24, BASE_Z + 0.12], [x, 0, AXLE_Z - 0.18], 0.042, ANTIQUE_GOLD),
      ...beam([x, 1.24, BASE_Z + 0.12], [x, 0, AXLE_Z - 0.18], 0.042, ANTIQUE_GOLD),
      ...beam([x, -0.92, 0.62], [x, 0.92, 0.62], 0.062, ANTIQUE_GOLD),
      ...archCurve(x, 0, 0.62, 0.68, 0.56, 0.04, 'y', 10, LAPIS_TILE, 0.048),
      ...cylinder(x, 0, AXLE_Z - 0.12, AXLE_Z + 0.12, 0.14, 0.14, 8, ANTIQUE_GOLD, {
        capBottom: true,
      }),
      ...box([x - 0.055, -0.1, AXLE_Z - 0.1], [x + 0.055, 0.1, AXLE_Z + 0.14], DEEP_CRIMSON),
    );
  }

  mesh.push(
    ...beam([-0.46, 0, AXLE_Z], [0.46, 0, AXLE_Z], 0.12, DEEP_CRIMSON),
    ...beam([-0.47, 0, AXLE_Z], [0.47, 0, AXLE_Z], 0.075, ANTIQUE_GOLD),
    ...cylinder(0, 0, AXLE_Z + 0.06, AXLE_Z + 0.14, 0.12, 0.14, 8, LAPIS_TILE),
    ...dome(0, 0, AXLE_Z + 0.13, 0.14, 0.14, 4, 8, ANTIQUE_GOLD),
    ...post(0, 0, AXLE_Z + 0.25, AXLE_Z + 0.38, 0.02, ANTIQUE_GOLD),
  );

  const a = frame < 0 ? 0 : (frame / 8) * TAU;
  const dy = Math.sin(a) * ARM;
  const dz = -Math.cos(a) * ARM;
  const cwScale = -0.34;

  for (const py of PIVOTS) {
    for (const x of [-0.32, 0.32]) {
      const pTop: [number, number, number] = [x, py + dy * cwScale, AXLE_Z + dz * cwScale];
      const pMid: [number, number, number] = [x, py, AXLE_Z];
      const pBot: [number, number, number] = [x, py + dy, AXLE_Z + dz];
      mesh.push(
        ...beam(pMid, pBot, 0.056, WARM_IVORY),
        ...beam(pMid, pBot, 0.032, ANTIQUE_GOLD),
        ...beam(pMid, pTop, 0.064, ROYAL_PLUM),
        ...box(
          [pTop[0] - 0.055, pTop[1] - 0.08, pTop[2] - 0.08],
          [pTop[0] + 0.055, pTop[1] + 0.08, pTop[2] + 0.08],
          ANTIQUE_GOLD,
        ),
        ...box(
          [pTop[0] - 0.042, pTop[1] - 0.065, pTop[2] - 0.065],
          [pTop[0] + 0.042, pTop[1] + 0.065, pTop[2] + 0.065],
          DEEP_CRIMSON,
        ),
      );
      const hY = py + dy * 0.5;
      const hZ = AXLE_Z + dz * 0.5;
      mesh.push(
        ...polygon(
          [
            [x, hY - 0.08, hZ],
            [x, hY, hZ + 0.1],
            [x, hY + 0.08, hZ],
            [x, hY, hZ - 0.1],
          ],
          ANTIQUE_GOLD,
        ),
      );
    }
    mesh.push(...beam([-0.36, py, AXLE_Z], [0.36, py, AXLE_Z], 0.055, ANTIQUE_GOLD));
  }

  mesh.push(...translateMesh(flyingCarpet(frame >= 0), 0, dy, AXLE_Z + dz));
  return mesh;
}

export const model = animatedRide('Magic Carpet', magicCarpet);
