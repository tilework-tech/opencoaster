import { beam, box, cylinder, loft, material, PHYSICAL_Z, rotateX } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import { animatedRide } from '../rides/common';
import {
  CAR_COLOURS,
  M,
  archCurve,
  dome,
  lantern,
  post,
  railSegment,
  sculptedRider,
  steppedPlinth,
} from './parts';

const BASE_Z = 0.12;
const AXLE_Z = 1.85;
const ARM = 1.02;

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

/** Weathered granite stone & riveted deck plate for the boarding bay (replaces flat beige slab). */
const STATION_STONE_DECK: Material = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, y]) => {
    const row = Math.floor((y + 3) * 6);
    const fy = (y + 3) * 6 - row;
    const along = (x + 2) * 5 + (row & 1) * 0.5;
    const col = Math.floor(along);
    const fx = along - col;
    const mortar = fy < 0.11 || fx < 0.09;
    const tone = (hash2(col, row, 19) - 0.5) * 22;
    const d = (mortar ? -24 : 0) + tone;
    return [clampByte(124 + d), clampByte(122 + d * 0.98), clampByte(116 + d * 0.94)];
  },
});

/** Riveted heritage slate-cobalt structural steel for the towering A-frame truss legs. */
const TRUSS_SLATE_BLUE: Material = material(ramp('blue'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const seam = Math.abs(((z / PHYSICAL_Z) * 9) % 1) < 0.09 ? -20 : 0;
    const brush = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 29) - 0.5) * 14;
    const d = seam + brush;
    return [clampByte(46 + d * 0.7), clampByte(72 + d * 0.9), clampByte(114 + d)];
  },
});

const RIVETED_STEEL: Material = material(ramp('steel'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const seam = Math.abs(((z / PHYSICAL_Z) * 10) % 1) < 0.09 ? -18 : 0;
    const brush = (hash2(Math.floor((x + y) * 42), Math.floor(z * 42), 31) - 0.5) * 16;
    const d = seam + brush;
    return [clampByte(118 + d), clampByte(128 + d), clampByte(142 + d)];
  },
});

const BRUSHED_CHROME: Material = material(ramp('white'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const b = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 37) - 0.5) * 14;
    return [clampByte(184 + b), clampByte(190 + b), clampByte(198 + b)];
  },
});

/** Horizontal clinker-planked oak timber hull shader for the looping galleon! */
const CLINKER_OAK: Material = material(ramp('wood'), {
  finish: 'wood',
  rgbShader: ([, y, z]) => {
    const strake = (z / PHYSICAL_Z) * 20;
    const row = Math.floor(strake);
    const fz = strake - row;
    const grain = (hash2(Math.floor(y * 38), Math.floor(strake * 3), 41) - 0.5) * 18;
    const lap = fz < 0.18 ? -30 : fz > 0.82 ? 14 : 0;
    const d = grain + lap;
    return [clampByte(126 + d), clampByte(78 + d * 0.85), clampByte(46 + d * 0.7)];
  },
});

const GALLEON_CRIMSON: Material = material(ramp('red'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const strake = (z / PHYSICAL_Z) * 20;
    const fz = strake - Math.floor(strake);
    const lap = fz < 0.16 ? -26 : 0;
    const g = (hash2(Math.floor((x + y) * 40), Math.floor(z * 40), 47) - 0.5) * 14;
    const d = lap + g;
    return [clampByte(142 + d), clampByte(40 + d * 0.6), clampByte(42 + d * 0.6)];
  },
});

const ANTIQUE_BRASS: Material = material(ramp('yellow'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const b = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 53) - 0.5) * 14;
    return [clampByte(194 + b), clampByte(156 + b * 0.9), clampByte(66 + b * 0.6)];
  },
});

const GRATED_CATWALK: Material = material(ramp('steel'), {
  finish: 'metal',
  rgbShader: ([x, y]) => {
    const grid = (Math.floor(x * 26) + Math.floor(y * 26)) & 1;
    const d = grid ? 12 : -18;
    return [clampByte(96 + d), clampByte(104 + d), clampByte(116 + d)];
  },
});

/**
 * Counterweighted riveted box-girder pendulum boom & richly sculpted clinker-planked looping galleon
 * with embossed brass shield bosses, gilded dragon prow, ornate stern castle, safety cage & 12 riders.
 */
function shipAndBoom(withRiders: boolean): Mesh {
  const hullZ = AXLE_Z - ARM;
  const mesh: Mesh = [
    ...beam([0, 0, AXLE_Z], [0, 0, hullZ + 0.12], 0.125, RIVETED_STEEL),
    ...beam([0, 0, AXLE_Z - 0.1], [0, -0.46, hullZ + 0.24], 0.068, M.darkSteel),
    ...beam([0, 0, AXLE_Z - 0.1], [0, 0.46, hullZ + 0.24], 0.068, M.darkSteel),
    // Upper counterweight boom & riveted nautical counterweight hammer with brass crest bands
    ...beam([0, 0, AXLE_Z], [0, 0, AXLE_Z + 0.56], 0.145, RIVETED_STEEL),
    ...box([-0.2, -0.22, AXLE_Z + 0.52], [0.2, 0.22, AXLE_Z + 0.78], RIVETED_STEEL),
    ...box([-0.225, -0.245, AXLE_Z + 0.56], [0.225, 0.245, AXLE_Z + 0.625], ANTIQUE_BRASS),
    ...box([-0.22, -0.24, AXLE_Z + 0.625], [0.22, 0.24, AXLE_Z + 0.725], GALLEON_CRIMSON),
    ...box([-0.225, -0.245, AXLE_Z + 0.725], [0.225, 0.245, AXLE_Z + 0.785], ANTIQUE_BRASS),
    ...box([-0.15, -0.17, AXLE_Z + 0.785], [0.15, 0.17, AXLE_Z + 0.85], TRUSS_SLATE_BLUE),
  ];

  const section = (t: number): Vec3[] => {
    const w = 0.34 - 0.16 * Math.abs(t) ** 3;
    const zGunwale = hullZ + 0.1 + 0.26 * Math.abs(t) ** 2.6;
    const zKeel = hullZ - 0.16 + 0.1 * Math.abs(t) ** 2.8;
    const y = t * 0.82;
    return [
      [-w, y, zGunwale],
      [-w * 0.82, y, zKeel + 0.08],
      [-w * 0.48, y, zKeel],
      [w * 0.48, y, zKeel],
      [w * 0.82, y, zKeel + 0.08],
      [w, y, zGunwale],
    ];
  };
  for (let i = 0; i < 12; i++) {
    const t0 = i / 6 - 1;
    const t1 = (i + 1) / 6 - 1;
    const a = section(t0);
    const b = section(t1);
    mesh.push(...loft(a, b, i % 2 === 0 ? CLINKER_OAK : GALLEON_CRIMSON));
    for (const edge of [0, 5]) mesh.push(...beam(a[edge]!, b[edge]!, 0.048, ANTIQUE_BRASS));
    mesh.push(...beam(a[2]!, b[2]!, 0.036, M.darkWood), ...beam(a[3]!, b[3]!, 0.036, M.darkWood));
  }

  mesh.push(...box([-0.24, -0.66, hullZ - 0.08], [0.24, 0.66, hullZ + 0.02], M.timber));
  for (const side of [-1, 1]) {
    for (let i = -2; i <= 2; i++) {
      const sy = i * 0.24;
      mesh.push(
        ...box(
          [side * 0.325 - 0.02, sy - 0.055, hullZ + 0.02],
          [side * 0.325 + 0.02, sy + 0.055, hullZ + 0.12],
          i % 2 === 0 ? ANTIQUE_BRASS : TRUSS_SLATE_BLUE,
        ),
      );
    }
  }

  // Carved gilded dragon prow (+y) & raised stern castle with glowing brass lantern (-y)
  mesh.push(
    ...beam([0, 0.76, hullZ + 0.26], [0, 0.96, hullZ + 0.5], 0.082, ANTIQUE_BRASS),
    ...beam([0, 0.96, hullZ + 0.5], [0, 0.86, hullZ + 0.62], 0.075, GALLEON_CRIMSON),
    ...box([-0.06, 0.84, hullZ + 0.56], [0.06, 0.98, hullZ + 0.66], ANTIQUE_BRASS),
    ...box([-0.26, -0.84, hullZ + 0.06], [0.26, -0.68, hullZ + 0.42], GALLEON_CRIMSON),
    ...box([-0.28, -0.86, hullZ + 0.38], [0.28, -0.66, hullZ + 0.45], ANTIQUE_BRASS),
    ...lantern(0, -0.86, hullZ + 0.43, 0.9, ANTIQUE_BRASS, M.warmGlow),
  );

  // Enclosed tubular steel overhead looping safety cage
  for (let i = -3; i <= 3; i++) {
    const cy = i * 0.21;
    mesh.push(...archCurve(0, cy, hullZ + 0.1, 0.3, 0.36, 0.024, 'x', 8, BRUSHED_CHROME, 0.024));
  }
  mesh.push(
    ...beam([0, -0.68, hullZ + 0.46], [0, 0.68, hullZ + 0.46], 0.036, ANTIQUE_BRASS),
    ...beam([-0.22, -0.66, hullZ + 0.36], [-0.22, 0.66, hullZ + 0.36], 0.022, RIVETED_STEEL),
    ...beam([0.22, -0.66, hullZ + 0.36], [0.22, 0.66, hullZ + 0.36], 0.022, RIVETED_STEEL),
  );

  for (let row = 0; row < 6; row++) {
    const ry = -0.5 + row * 0.2;
    mesh.push(
      ...box([-0.22, ry - 0.055, hullZ + 0.02], [0.22, ry + 0.055, hullZ + 0.09], TRUSS_SLATE_BLUE),
    );
    if (withRiders) {
      for (const sx of [-0.14, 0.14]) {
        mesh.push(
          ...sculptedRider(
            sx,
            ry,
            hullZ + 0.05,
            row < 3 ? Math.PI / 2 : -Math.PI / 2,
            CAR_COLOURS[(row * 2 + (sx > 0 ? 1 : 0)) % CAR_COLOURS.length]!,
            row % 2 === 0 ? M.darkWood : M.chestnut,
          ),
        );
      }
    }
  }
  return mesh;
}

const SWING = [0.55, -0.95, 1.55, -2.25, Math.PI, 2.25, -1.55, 0.95] as const;

/** Swinging Inverter Ship, 1 x 4: weathered granite deck, riveted twin A-frame towers, grated catwalk & clinker galleon. */
export function swingingInverterShip(frame: number): Mesh {
  const mesh: Mesh = [
    ...steppedPlinth(0.94, 3.84, BASE_Z, M.stoneDark, M.asphalt, ANTIQUE_BRASS),
    ...box([-0.38, -1.78, BASE_Z], [0.38, 1.78, BASE_Z + 0.022], STATION_STONE_DECK),
    ...railSegment(
      [-0.42, 1.82, BASE_Z],
      [0.42, 1.82, BASE_Z],
      0.2,
      2,
      RIVETED_STEEL,
      ANTIQUE_BRASS,
    ),
    ...railSegment(
      [-0.42, -1.82, BASE_Z],
      [0.42, -1.82, BASE_Z],
      0.2,
      2,
      RIVETED_STEEL,
      ANTIQUE_BRASS,
    ),
    // Compact heritage glass-walled operator booth at +y end
    ...box([-0.34, 1.46, BASE_Z], [0.34, 1.76, BASE_Z + 0.24], TRUSS_SLATE_BLUE),
    ...box([-0.3, 1.5, BASE_Z + 0.24], [0.3, 1.72, BASE_Z + 0.44], M.glass),
    ...box([-0.36, 1.44, BASE_Z + 0.44], [0.36, 1.78, BASE_Z + 0.5], GALLEON_CRIMSON),
    ...box([-0.37, 1.43, BASE_Z + 0.49], [0.37, 1.79, BASE_Z + 0.515], ANTIQUE_BRASS),
  ];

  // Riveted structural twin A-frame steel truss towers on x = ±0.43
  for (const x of [-0.43, 0.43]) {
    for (const side of [-1, 1]) {
      mesh.push(
        ...box(
          [x - 0.07, side * 1.24 - 0.14, BASE_Z],
          [x + 0.07, side * 1.24 + 0.14, BASE_Z + 0.18],
          M.darkSteel,
        ),
        ...beam([x, side * 1.28, BASE_Z + 0.12], [x, side * 0.72, 1.22], 0.11, TRUSS_SLATE_BLUE),
        ...beam([x, side * 0.72, 1.22], [x, 0, AXLE_Z], 0.105, TRUSS_SLATE_BLUE),
        ...beam([x, side * 1.06, BASE_Z + 0.12], [x, side * 0.54, 1.18], 0.052, RIVETED_STEEL),
        ...beam([x, side * 0.54, 1.18], [x, 0, AXLE_Z - 0.18], 0.052, RIVETED_STEEL),
        ...beam([x, side * 1.24, BASE_Z + 0.2], [x, side * 0.58, 1.12], 0.032, BRUSHED_CHROME),
        ...beam([x, side * 1.04, BASE_Z + 0.2], [x, side * 0.72, 1.2], 0.032, BRUSHED_CHROME),
        ...beam([x, side * 0.72, 1.2], [x, 0, AXLE_Z - 0.18], 0.032, ANTIQUE_BRASS),
      );
    }
    mesh.push(
      ...beam([x, -0.74, 1.22], [x, 0.74, 1.22], 0.062, ANTIQUE_BRASS),
      ...box([x - 0.065, -0.16, AXLE_Z - 0.16], [x + 0.065, 0.16, AXLE_Z + 0.16], M.darkSteel),
    );
  }

  // Elevated grated hub maintenance catwalk, drive gearboxes & forged axle shaft
  mesh.push(
    ...beam([-0.48, 0, AXLE_Z], [0.48, 0, AXLE_Z], 0.135, BRUSHED_CHROME),
    ...[-0.44, 0.44].flatMap((mx) => [
      ...cylinder(mx, 0, AXLE_Z - 0.14, AXLE_Z + 0.14, 0.13, 0.13, 8, GALLEON_CRIMSON, {
        capBottom: true,
      }),
      ...box([mx - 0.075, -0.22, AXLE_Z + 0.06], [mx + 0.075, 0.22, AXLE_Z + 0.22], M.darkSteel),
      ...box([mx - 0.06, -0.34, AXLE_Z - 0.24], [mx + 0.06, 0.34, AXLE_Z - 0.19], GRATED_CATWALK),
      ...beam([mx, -0.34, AXLE_Z - 0.04], [mx, 0.34, AXLE_Z - 0.04], 0.022, ANTIQUE_BRASS),
      ...post(mx, -0.32, AXLE_Z - 0.2, AXLE_Z - 0.03, 0.016, ANTIQUE_BRASS),
      ...post(mx, 0.32, AXLE_Z - 0.2, AXLE_Z - 0.03, 0.016, ANTIQUE_BRASS),
      ...dome(
        mx,
        0,
        AXLE_Z + 0.21,
        0.055,
        0.05,
        3,
        6,
        frame >= 0 && frame % 2 === 0 ? M.redGlow : M.warmGlow,
      ),
    ]),
  );

  const angle = frame < 0 ? 0 : SWING[frame]!;
  mesh.push(...rotateX(shipAndBoom(frame >= 0), angle, 0, AXLE_Z));

  return mesh;
}

export const model = animatedRide('Swinging Inverter Ship', swingingInverterShip);
