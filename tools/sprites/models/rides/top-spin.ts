import { beam, box, cylinder, material, PHYSICAL_Z, polygon, rotateY } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import { sculptedRider } from '../flat-rides/parts';
import type { RideModel } from '../rides';

const TOPSPIN_AXLE_Z = 1.85;
const TOPSPIN_ARM = 0.98;

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

/** Weathered coursed granite cobblestone fairground deck (eliminates flat beige plastic). */
const COBBLESTONE_DECK: Material = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, y]) => {
    const row = Math.floor((y + 2) * 8);
    const fy = (y + 2) * 8 - row;
    const along = (x + 2) * 7 + (row & 1) * 0.5;
    const col = Math.floor(along);
    const fx = along - col;
    const mortar = fy < 0.12 || fx < 0.1;
    const tone = (hash2(col, row, 19) - 0.5) * 24;
    const grit = (hash2(Math.floor(x * 36), Math.floor(y * 36), 31) - 0.5) * 14;
    const d = (mortar ? -26 : 0) + tone + grit;
    return [clampByte(132 + d), clampByte(128 + d * 0.98), clampByte(120 + d * 0.94)];
  },
});

const STONE_CURB: Material = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const grit = (hash2(Math.floor((x + y) * 40), Math.floor(z * 40), 23) - 0.5) * 18;
    return [clampByte(116 + grit), clampByte(114 + grit), clampByte(110 + grit)];
  },
});

/** Realistic deep turquoise-teal fountain splash pool harmonizing with PR #340 water palette. */
const FOUNTAIN_WATER: Material = material(ramp('glass'), {
  finish: 'glass',
  rgbShader: ([x, y]) => {
    const rNozzle = Math.min(
      Math.hypot(x, y),
      Math.hypot(x - 0.34, y),
      Math.hypot(x + 0.34, y),
      Math.hypot(x, y - 0.24),
      Math.hypot(x, y + 0.24),
    );
    const ring = Math.sin(rNozzle * 38) * 14;
    const ripple = Math.sin(x * 16 + Math.sin(y * 12)) * 8;
    const tile = Math.abs(((x + 1) * 6) % 1) < 0.08 || Math.abs(((y + 1) * 6) % 1) < 0.08 ? -10 : 0;
    const shimmer = (hash2(Math.floor(x * 34), Math.floor(y * 34), 41) - 0.5) * 14;
    const caustic = ring > 9 ? 22 : 0;
    const d = ring * 0.65 + ripple + tile + shimmer + caustic;
    return [clampByte(56 + d * 0.72), clampByte(112 + d), clampByte(118 + d * 1.05)];
  },
});

const WATER_SPRAY: Material = material(ramp('foam'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const fizz = (hash2(Math.floor(x * 54), Math.floor((y + z) * 54), 47) - 0.5) * 18;
    return [clampByte(208 + fizz), clampByte(228 + fizz), clampByte(232 + fizz)];
  },
});

/** Riveted heritage crimson & brushed structural steel for the HUSS A-frame towers. */
const CRIMSON_STEEL: Material = material(ramp('red'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const rivet = Math.abs(((z / PHYSICAL_Z) * 10) % 1) < 0.1 ? -22 : 0;
    const brush = (hash2(Math.floor((x + y) * 42), Math.floor(z * 42), 53) - 0.5) * 14;
    const d = rivet + brush;
    return [clampByte(154 + d), clampByte(42 + d * 0.65), clampByte(42 + d * 0.65)];
  },
});

const RIVETED_STEEL: Material = material(ramp('steel'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const seam = Math.abs(((z / PHYSICAL_Z) * 9) % 1) < 0.09 ? -18 : 0;
    const brush = (hash2(Math.floor((x + y) * 40), Math.floor(z * 40), 59) - 0.5) * 16;
    const d = seam + brush;
    return [clampByte(116 + d), clampByte(126 + d), clampByte(140 + d)];
  },
});

const GUNMETAL: Material = material(ramp('steel'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const pit = (hash2(Math.floor((x + y) * 46), Math.floor(z * 46), 61) - 0.5) * 14;
    return [clampByte(54 + pit), clampByte(62 + pit), clampByte(74 + pit)];
  },
});

const HERITAGE_NAVY: Material = material(ramp('blue'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const g = (hash2(Math.floor((x + y) * 42), Math.floor(z * 42), 67) - 0.5) * 14;
    return [clampByte(42 + g * 0.7), clampByte(66 + g * 0.9), clampByte(106 + g)];
  },
});

const ANTIQUE_BRASS: Material = material(ramp('yellow'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const b = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 71) - 0.5) * 14;
    return [clampByte(196 + b), clampByte(158 + b * 0.9), clampByte(68 + b * 0.6)];
  },
});

const GONDOLA_OCHRE: Material = material(ramp('orange'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const g = (hash2(Math.floor((x + y) * 42), Math.floor(z * 42), 73) - 0.5) * 14;
    return [clampByte(198 + g), clampByte(126 + g * 0.85), clampByte(48 + g * 0.6)];
  },
});

const SEAT_TAN: Material = material(ramp('yellow'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const g = (hash2(Math.floor((x + y) * 48), Math.floor(z * 48), 79) - 0.5) * 14;
    return [clampByte(206 + g), clampByte(168 + g * 0.9), clampByte(76 + g * 0.65)];
  },
});

const WARM_BULB: Material = material(ramp('yellow'), { fixedLevel: 4 });
const HAIR_DARK: Material = material(ramp('wood'), { finish: 'wood', levelBias: -1 });
const RIDER_COLOURS = [
  material(ramp('red'), { finish: 'paint', levelBias: -0.2 }),
  HERITAGE_NAVY,
  material(ramp('green'), { finish: 'paint', levelBias: -0.2 }),
  GONDOLA_OCHRE,
] as const;

function bead(center: Vec3, radius: number, height: number, m: Material): Mesh {
  const [x, y, z] = center;
  const top: Vec3 = [x, y, z + height];
  const bot: Vec3 = [x, y, z - height];
  const p0: Vec3 = [x + radius, y, z];
  const p1: Vec3 = [x, y + radius, z];
  const p2: Vec3 = [x - radius, y, z];
  const p3: Vec3 = [x, y - radius, z];
  return [
    ...polygon([p0, p1, top], m),
    ...polygon([p1, p2, top], m),
    ...polygon([p2, p3, top], m),
    ...polygon([p3, p0, top], m),
    ...polygon([p1, p0, bot], m),
    ...polygon([p2, p1, bot], m),
    ...polygon([p3, p2, bot], m),
    ...polygon([p0, p3, bot], m),
  ];
}

function bulbLine(
  a: Vec3,
  b: Vec3,
  count: number,
  radius: number,
  frame: number,
  period: number,
): Mesh {
  const out: Mesh = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const pt: Vec3 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    out.push(...bead(pt, radius, radius, (i + frame) % period === 0 ? WARM_BULB : ANTIQUE_BRASS));
  }
  return out;
}

function buildTopSpin(frame: number): Mesh {
  const mesh: Mesh = [];
  const f = Math.max(frame, 0);

  // --- Weathered Cobblestone Deck, Rippling Turquoise Fountain Splash Basin & Wrought-Iron Fence ---
  mesh.push(
    ...box([-1.44, -1.38, 0], [1.44, 1.38, 0.058], STONE_CURB),
    ...box([-1.36, -1.3, 0.058], [1.36, 1.3, 0.098], COBBLESTONE_DECK),
    ...beam([-1.42, -1.36, 0.056], [1.42, -1.36, 0.056], 0.034, CRIMSON_STEEL),
    ...beam([-1.42, 1.36, 0.056], [1.42, 1.36, 0.056], 0.034, CRIMSON_STEEL),
    ...beam([-1.42, -1.36, 0.056], [-1.42, 1.36, 0.056], 0.034, CRIMSON_STEEL),
    ...beam([1.42, -1.36, 0.056], [1.42, 1.36, 0.056], 0.034, CRIMSON_STEEL),
    // Dressed-stone fountain coping rim & deep turquoise rippling splash pool
    ...box([-0.84, -0.8, 0.078], [0.84, 0.8, 0.132], STONE_CURB),
    ...box([-0.74, -0.7, 0.092], [0.74, 0.7, 0.136], FOUNTAIN_WATER),
  );
  // Brass fountain jets & pulsing frothy water plumes across operating frames
  for (let i = -2; i <= 2; i++) {
    const active = frame >= 0 && (i + f) % 2 === 0;
    mesh.push(...cylinder(0, i * 0.28, 0.12, 0.185, 0.024, 0.02, 6, ANTIQUE_BRASS));
    if (active) {
      mesh.push(
        ...cylinder(0, i * 0.28, 0.185, 0.32, 0.022, 0.048, 6, WATER_SPRAY),
        ...bead([0, i * 0.28, 0.34], 0.048, 0.052, WATER_SPRAY),
      );
    }
  }
  // Four corner Victorian lamp stanchions & perimeter wrought-iron safety guardrails
  for (const cx of [-1.36, 1.36]) {
    for (const cy of [-1.3, 1.3]) {
      mesh.push(
        ...cylinder(cx, cy, 0.098, 0.34, 0.028, 0.024, 6, GUNMETAL),
        ...bead([cx, cy, 0.375], 0.044, 0.046, WARM_BULB),
      );
    }
    mesh.push(
      ...beam([cx, -1.28, 0.25], [cx, 1.28, 0.25], 0.022, ANTIQUE_BRASS),
      ...beam([cx, -1.28, 0.175], [cx, 1.28, 0.175], 0.014, GUNMETAL),
    );
  }
  for (const cy of [-1.3, 1.3]) {
    mesh.push(
      ...beam([-1.34, cy, 0.25], [1.34, cy, 0.25], 0.022, ANTIQUE_BRASS),
      ...beam([-1.34, cy, 0.175], [1.34, cy, 0.175], 0.014, GUNMETAL),
    );
  }

  // --- Riveted Structural A-Frame Truss Towers with Ornate Crest Panels & Chasing Bulbs ---
  for (const y of [-1.06, 1.06]) {
    const legL: Vec3 = [-0.62, y, 0.098];
    const legR: Vec3 = [0.62, y, 0.098];
    const crown: Vec3 = [0, y, TOPSPIN_AXLE_Z];
    mesh.push(
      ...beam(legL, crown, 0.165, CRIMSON_STEEL, 0.15),
      ...beam(legR, crown, 0.165, CRIMSON_STEEL, 0.15),
      ...beam([-0.46, y, 0.56], [0.46, y, 0.56], 0.075, RIVETED_STEEL),
      ...beam([-0.28, y, 1.1], [0.28, y, 1.1], 0.068, RIVETED_STEEL),
      ...beam([-0.54, y, 0.24], [0.44, y, 0.56], 0.042, ANTIQUE_BRASS),
      ...beam([0.54, y, 0.24], [-0.44, y, 0.56], 0.042, ANTIQUE_BRASS),
      ...beam([-0.42, y, 0.58], [0.26, y, 1.1], 0.038, ANTIQUE_BRASS),
      ...beam([0.42, y, 0.58], [-0.26, y, 1.1], 0.038, ANTIQUE_BRASS),
      // Fairground crest medallion box & brass bezel
      ...box([-0.22, y - 0.095, 0.6], [0.22, y + 0.095, 1.04], HERITAGE_NAVY),
      ...box([-0.16, y - 0.108, 0.68], [0.16, y + 0.108, 0.96], ANTIQUE_BRASS),
      ...box([-0.11, y - 0.114, 0.74], [0.11, y + 0.114, 0.9], CRIMSON_STEEL),
      // Bolted heavy steel tower anchor footings
      ...box([-0.78, y - 0.15, 0.098], [-0.44, y + 0.15, 0.235], GUNMETAL),
      ...box([0.44, y - 0.15, 0.098], [0.78, y + 0.15, 0.235], GUNMETAL),
      // Upper motor bearing drum & crown finial lantern
      ...box(
        [-0.2, y - 0.16, TOPSPIN_AXLE_Z - 0.18],
        [0.2, y + 0.16, TOPSPIN_AXLE_Z + 0.2],
        GUNMETAL,
      ),
      ...bead([0, y + (y > 0 ? 0.165 : -0.165), TOPSPIN_AXLE_Z], 0.135, 0.135, ANTIQUE_BRASS),
      ...bead([0, y, TOPSPIN_AXLE_Z + 0.25], 0.055, 0.06, WARM_BULB),
      ...bulbLine(legL, crown, 5, 0.028, f, 3),
      ...bulbLine(legR, crown, 5, 0.028, f + 1, 3),
    );
  }
  mesh.push(...beam([0, -1.2, TOPSPIN_AXLE_Z], [0, 1.2, TOPSPIN_AXLE_Z], 0.145, RIVETED_STEEL));

  // --- Articulated Dual Crank Arms, Sculpted Counterweight Drum & 2-Row Gondola with Riders ---
  const angle = frame < 0 ? 0 : (f * Math.PI) / 4;
  const arm: Mesh = [];
  for (const sy of [-0.88, 0.88]) {
    arm.push(
      ...beam(
        [-0.82, sy, TOPSPIN_AXLE_Z],
        [TOPSPIN_ARM, sy, TOPSPIN_AXLE_Z],
        0.14,
        RIVETED_STEEL,
        0.22,
      ),
      ...beam(
        [-0.78, sy, TOPSPIN_AXLE_Z + 0.09],
        [TOPSPIN_ARM - 0.04, sy, TOPSPIN_AXLE_Z + 0.09],
        0.046,
        ANTIQUE_BRASS,
      ),
      ...bulbLine(
        [-0.7, sy + (sy > 0 ? 0.09 : -0.09), TOPSPIN_AXLE_Z],
        [TOPSPIN_ARM - 0.1, sy + (sy > 0 ? 0.09 : -0.09), TOPSPIN_AXLE_Z],
        4,
        0.025,
        f,
        2,
      ),
    );
  }
  // Sculpted painted steel counterweight drum with brass end-caps
  arm.push(
    ...box(
      [-0.98, -0.82, TOPSPIN_AXLE_Z - 0.2],
      [-0.62, 0.82, TOPSPIN_AXLE_Z + 0.2],
      HERITAGE_NAVY,
    ),
    ...box(
      [-1.02, -0.78, TOPSPIN_AXLE_Z - 0.14],
      [-0.58, 0.78, TOPSPIN_AXLE_Z + 0.14],
      CRIMSON_STEEL,
    ),
    ...box(
      [-1.04, -0.72, TOPSPIN_AXLE_Z - 0.045],
      [-0.56, 0.72, TOPSPIN_AXLE_Z + 0.045],
      ANTIQUE_BRASS,
    ),
    ...box(
      [-0.96, -0.92, TOPSPIN_AXLE_Z - 0.18],
      [-0.64, -0.82, TOPSPIN_AXLE_Z + 0.18],
      ANTIQUE_BRASS,
    ),
    ...box(
      [-0.96, 0.82, TOPSPIN_AXLE_Z - 0.18],
      [-0.64, 0.92, TOPSPIN_AXLE_Z + 0.18],
      ANTIQUE_BRASS,
    ),
  );

  // Detailed 2-Row Back-to-Back Suspended Passenger Gondola on +X end
  const gx = TOPSPIN_ARM;
  arm.push(
    ...box(
      [gx - 0.34, -0.78, TOPSPIN_AXLE_Z - 0.16],
      [gx + 0.34, 0.78, TOPSPIN_AXLE_Z - 0.03],
      GONDOLA_OCHRE,
    ),
    ...box(
      [gx - 0.32, -0.82, TOPSPIN_AXLE_Z - 0.2],
      [gx + 0.32, 0.82, TOPSPIN_AXLE_Z - 0.15],
      GUNMETAL,
    ),
    ...box(
      [gx - 0.36, -0.76, TOPSPIN_AXLE_Z - 0.05],
      [gx + 0.36, 0.76, TOPSPIN_AXLE_Z + 0.01],
      ANTIQUE_BRASS,
    ),
    ...box(
      [gx - 0.12, -0.84, TOPSPIN_AXLE_Z - 0.16],
      [gx + 0.12, -0.74, TOPSPIN_AXLE_Z + 0.36],
      HERITAGE_NAVY,
    ),
    ...box(
      [gx - 0.12, 0.74, TOPSPIN_AXLE_Z - 0.16],
      [gx + 0.12, 0.84, TOPSPIN_AXLE_Z + 0.36],
      HERITAGE_NAVY,
    ),
    ...beam(
      [gx, -0.82, TOPSPIN_AXLE_Z + 0.35],
      [gx, 0.82, TOPSPIN_AXLE_Z + 0.35],
      0.08,
      CRIMSON_STEEL,
    ),
    ...bulbLine(
      [gx + 0.05, -0.68, TOPSPIN_AXLE_Z + 0.35],
      [gx + 0.05, 0.68, TOPSPIN_AXLE_Z + 0.35],
      5,
      0.025,
      f,
      2,
    ),
    ...box(
      [gx - 0.055, -0.72, TOPSPIN_AXLE_Z],
      [gx + 0.055, 0.72, TOPSPIN_AXLE_Z + 0.28],
      HERITAGE_NAVY,
    ),
  );

  // 8 ergonomic seats + OTSR harnesses + 8 sculpted riders rotating cleanly with the gondola
  let riderIdx = 0;
  for (const rowSide of [-1, 1]) {
    const sx = gx + rowSide * 0.17;
    for (let seat = 0; seat < 4; seat++) {
      const sy = -0.51 + seat * 0.34;
      arm.push(
        ...box(
          [sx - 0.1, sy - 0.1, TOPSPIN_AXLE_Z],
          [sx + 0.1, sy + 0.1, TOPSPIN_AXLE_Z + 0.07],
          SEAT_TAN,
        ),
        ...beam(
          [gx + rowSide * 0.06, sy - 0.06, TOPSPIN_AXLE_Z + 0.25],
          [sx + rowSide * 0.09, sy - 0.06, TOPSPIN_AXLE_Z + 0.14],
          0.025,
          CRIMSON_STEEL,
        ),
        ...beam(
          [gx + rowSide * 0.06, sy + 0.06, TOPSPIN_AXLE_Z + 0.25],
          [sx + rowSide * 0.09, sy + 0.06, TOPSPIN_AXLE_Z + 0.14],
          0.025,
          CRIMSON_STEEL,
        ),
        ...beam(
          [sx + rowSide * 0.09, sy - 0.065, TOPSPIN_AXLE_Z + 0.14],
          [sx + rowSide * 0.09, sy + 0.065, TOPSPIN_AXLE_Z + 0.14],
          0.026,
          ANTIQUE_BRASS,
        ),
      );
      if (frame >= 0) {
        arm.push(
          ...sculptedRider(
            sx,
            sy,
            TOPSPIN_AXLE_Z + 0.05,
            rowSide > 0 ? 0 : Math.PI,
            RIDER_COLOURS[riderIdx % RIDER_COLOURS.length]!,
            HAIR_DARK,
          ),
        );
      }
      riderIdx++;
    }
  }
  mesh.push(...rotateY(arm, angle, 0, TOPSPIN_AXLE_Z));
  return mesh;
}

export const model: RideModel = {
  key: 'rides/top-spin',
  frames: 9,
  build: (frame) => buildTopSpin(frame === 0 ? -1 : frame - 1),
};
