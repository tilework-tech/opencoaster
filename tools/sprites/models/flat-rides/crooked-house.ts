import { beam, box, cylinder, mapMesh, material, PHYSICAL_Z, polygon, quad } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import { animatedRide } from '../rides/common';
import { M, foliageMaterial, post, steppedPlinth } from './parts';

const BASE_Z = 0.08;
const FLOOR1_TOP = 0.62;
const FLOOR2_TOP = 1.24;
const RIDGE_Z = 1.82;
const FOLIAGE = foliageMaterial(7);

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

/** Weathered garden cobblestone yard plinth (replaces glaring flat beige plinth). */
const GARDEN_COBBLES: Material = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, y]) => {
    const row = Math.floor((y + 2) * 8.5);
    const fy = (y + 2) * 8.5 - row;
    const along = (x + 2) * 7.5 + (row & 1) * 0.5;
    const col = Math.floor(along);
    const fx = along - col;
    const mortar = fy < 0.13 || fx < 0.11;
    const tone = (hash2(col, row, 17) - 0.5) * 26;
    const moss = hash2(col, row, 43) > 0.78 ? 1 : 0;
    const d = (mortar ? -26 : 0) + tone;
    return [
      clampByte(126 + d - moss * 14),
      clampByte(122 + d * 0.96 + moss * 12),
      clampByte(112 + d * 0.9 - moss * 10),
    ];
  },
});

/** Rough-cast aged warm parchment stucco plaster for fairy-tale half-timber bays. */
const AGED_PLASTER: Material = material(ramp('animal-ivory'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const trowel = (hash2(Math.floor((x + y) * 38), Math.floor(z * 38), 23) - 0.5) * 20;
    const damp = Math.max(0, 0.35 - (z / PHYSICAL_Z - BASE_Z)) * -28;
    const d = trowel + damp;
    return [clampByte(198 + d), clampByte(184 + d * 0.95), clampByte(156 + d * 0.88)];
  },
});

/** Earthy dusty-ochre terracotta stucco accent (replaces bright bubblegum pink). */
const TERRACOTTA_PLASTER: Material = material(ramp('brick'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const trowel = (hash2(Math.floor((x + y) * 38), Math.floor(z * 38), 29) - 0.5) * 20;
    return [clampByte(168 + trowel), clampByte(114 + trowel * 0.88), clampByte(94 + trowel * 0.82)];
  },
});

/** Hand-hewn weathered dark oak half-timbering with wood grain. */
const HEWN_OAK: Material = material(ramp('wood'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const grain = (hash2(Math.floor((x + y) * 42), Math.floor(z * 26), 31) - 0.5) * 18;
    return [clampByte(82 + grain), clampByte(54 + grain * 0.85), clampByte(38 + grain * 0.72)];
  },
});

const WARM_OAK: Material = material(ramp('timber'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const grain = (hash2(Math.floor((x + y) * 40), Math.floor(z * 26), 37) - 0.5) * 18;
    return [clampByte(138 + grain), clampByte(98 + grain * 0.88), clampByte(62 + grain * 0.74)];
  },
});

/** Weathered mossy fieldstone foundation & chimney masonry. */
const FIELDSTONE: Material = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const course = (z / PHYSICAL_Z) * 15;
    const row = Math.floor(course);
    const fz = course - row;
    const along = (x + y) * 6.5 + (row & 1) * 0.5;
    const col = Math.floor(along);
    const fx = along - col;
    const mortar = fz < 0.16 || fx < 0.11;
    const stoneVar = (hash2(col, row, 41) - 0.5) * 28;
    const d = (mortar ? -32 : 0) + stoneVar;
    return [clampByte(134 + d), clampByte(130 + d * 0.96), clampByte(120 + d * 0.9)];
  },
});

/** Authentic weathered plum-slate overlapping roof shingles with subtle lichen/moss accents! */
const SLATE_SHINGLES: Material = material(ramp('animal-slate'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const course = (z / PHYSICAL_Z) * 18;
    const row = Math.floor(course);
    const fz = course - row;
    const across = (x + y) * 9.5 + (row & 1) * 0.5;
    const col = Math.floor(across);
    const fx = across - col;
    const seam = fz < 0.16 || fx < 0.1;
    const tileVar = (hash2(col, row, 53) - 0.5) * 24;
    const plumTint = hash2(col, row, 67) > 0.52 ? 1 : 0;
    const moss = hash2(col, row, 79) > 0.86 ? 1 : 0;
    const d = (seam ? -30 : fz > 0.82 ? 12 : 0) + tileVar;
    return [
      clampByte((plumTint ? 92 : 76) + d - moss * 18),
      clampByte((plumTint ? 72 : 78) + d * 0.92 + moss * 14),
      clampByte((plumTint ? 98 : 90) + d * 0.96 - moss * 12),
    ];
  },
});

const SHUTTER_SAGE: Material = material(ramp('green'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const louver = Math.sin((z / PHYSICAL_Z) * 68) * 10;
    const g = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 83) - 0.5) * 12;
    const d = louver + g;
    return [clampByte(54 + d * 0.7), clampByte(96 + d), clampByte(62 + d * 0.75)];
  },
});

const CANDLE_WINDOW: Material = material(ramp('yellow'), {
  fixedLevel: 4,
  rgbShader: ([, , z]) => {
    const glow = Math.sin((z / PHYSICAL_Z) * 18) * 10;
    return [clampByte(236 + glow), clampByte(196 + glow), clampByte(118 + glow)];
  },
});

const DARK_PANE: Material = material(ramp('glass'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const glint = Math.abs(((x + y) * 5 + (z / PHYSICAL_Z) * 4) % 1) < 0.16 ? 44 : 0;
    return [clampByte(34 + glint), clampByte(48 + glint), clampByte(66 + glint * 1.1)];
  },
});

const ANTIQUE_BRASS: Material = material(ramp('yellow'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const b = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 89) - 0.5) * 14;
    return [clampByte(192 + b), clampByte(154 + b * 0.9), clampByte(66 + b * 0.6)];
  },
});

/** Whimsical fairy-tale skew: ground story leans left, upper story swings right & twists playfully. */
function skew(mesh: Mesh): Mesh {
  return mapMesh(mesh, ([x, y, z]) => {
    const h = Math.max(0, z - BASE_Z);
    const t = h / (RIDGE_Z - BASE_Z);
    const leanX = 0.13 * Math.sin(t * Math.PI * 0.85) - 0.06 * t * t;
    const leanY = -0.07 * t + 0.05 * Math.sin(t * Math.PI);
    const twist = 0.055 * t;
    const c = Math.cos(twist);
    const s = Math.sin(twist);
    const rx = x * c - y * s;
    const ry = x * s + y * c;
    return [rx + leanX, ry + leanY, z];
  });
}

/** Mullioned storybook window with dark oak frame, cross bars, louvered sage shutters & flower box. */
function storybookWindow(
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  normalAxis: '+y' | '-y' | '+x' | '-x',
  lit: boolean,
  withFlowerBox: boolean,
  flowerColor: Material,
): Mesh {
  const out: Mesh = [];
  const paneMat = lit ? CANDLE_WINDOW : DARK_PANE;
  const hw = w / 2;
  const hh = h / 2;
  const tilt = 0.025;

  const mapLocal = (u: number, v: number, depth: number): Vec3 => {
    const uu = u + (v / hh) * tilt;
    const vv = v + (u / hw) * (tilt * 0.6);
    if (normalAxis === '+y') return [cx + uu, cy + depth, cz + vv];
    if (normalAxis === '-y') return [cx - uu, cy - depth, cz + vv];
    if (normalAxis === '+x') return [cx + depth, cy - uu, cz + vv];
    return [cx - depth, cy + uu, cz + vv];
  };

  out.push(
    ...quad(
      [
        mapLocal(-hw, -hh, 0.012),
        mapLocal(hw, -hh, 0.012),
        mapLocal(hw, hh, 0.012),
        mapLocal(-hw, hh, 0.012),
      ],
      paneMat,
    ),
    ...beam(mapLocal(-hw, -hh, 0.022), mapLocal(hw, -hh, 0.022), 0.026, HEWN_OAK),
    ...beam(mapLocal(-hw, hh, 0.022), mapLocal(hw, hh, 0.022), 0.026, HEWN_OAK),
    ...beam(mapLocal(-hw, -hh, 0.022), mapLocal(-hw, hh, 0.022), 0.026, HEWN_OAK),
    ...beam(mapLocal(hw, -hh, 0.022), mapLocal(hw, hh, 0.022), 0.026, HEWN_OAK),
    ...beam(mapLocal(0, -hh, 0.026), mapLocal(0, hh, 0.026), 0.018, HEWN_OAK),
    ...beam(mapLocal(-hw, 0, 0.026), mapLocal(hw, 0, 0.026), 0.018, HEWN_OAK),
  );

  for (const side of [-1, 1]) {
    const sIn = side * (hw + 0.012);
    const sOut = side * (hw + 0.088);
    const sDrop = side * 0.018;
    out.push(
      ...quad(
        [
          mapLocal(sIn, -hh - sDrop, 0.024),
          mapLocal(sOut, -hh + sDrop, 0.042),
          mapLocal(sOut, hh + sDrop, 0.042),
          mapLocal(sIn, hh - sDrop, 0.024),
        ],
        SHUTTER_SAGE,
      ),
      ...beam(mapLocal(sIn, 0, 0.03), mapLocal(sOut, sDrop, 0.048), 0.016, HEWN_OAK),
    );
  }

  out.push(
    ...beam(
      mapLocal(-hw - 0.04, -hh - 0.02, 0.038),
      mapLocal(hw + 0.04, -hh - 0.02, 0.038),
      0.036,
      WARM_OAK,
    ),
  );
  if (withFlowerBox) {
    out.push(
      ...beam(
        mapLocal(-hw - 0.02, -hh - 0.055, 0.058),
        mapLocal(hw + 0.02, -hh - 0.055, 0.058),
        0.055,
        WARM_OAK,
        0.06,
      ),
    );
    for (let i = -2; i <= 2; i++) {
      const u = (i / 2.4) * hw;
      const p = mapLocal(u, -hh - 0.015, 0.068);
      out.push(
        ...box(
          [p[0] - 0.032, p[1] - 0.032, p[2] - 0.02],
          [p[0] + 0.032, p[1] + 0.032, p[2] + 0.024],
          FOLIAGE,
        ),
      );
      if (i % 2 === 0) {
        out.push(
          ...box(
            [p[0] - 0.022, p[1] - 0.022, p[2] + 0.014],
            [p[0] + 0.022, p[1] + 0.022, p[2] + 0.05],
            i === 0 ? M.yellow : flowerColor,
          ),
        );
      }
    }
  }
  return out;
}

/** Sagging multi-segment weathered plum-slate shingled gable roof with bowed ridge & carved bargeboards. */
function saggingGableRoof(): Mesh {
  const out: Mesh = [];
  const xMin = -1.04;
  const xMax = 1.04;
  const yHalf = 0.96;
  const segs = 8;
  const courses = 6;

  const ridgeZAt = (t: number): number => RIDGE_Z - 0.16 * Math.sin(t * Math.PI);
  const eaveZAt = (t: number, side: number): number =>
    FLOOR2_TOP - 0.06 - 0.08 * Math.sin(t * Math.PI) + side * 0.035 * (t - 0.5);

  for (let i = 0; i < segs; i++) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const x0 = xMin + (xMax - xMin) * t0;
    const x1 = xMin + (xMax - xMin) * t1;
    const rz0 = ridgeZAt(t0);
    const rz1 = ridgeZAt(t1);

    for (const side of [-1, 1]) {
      const ez0 = eaveZAt(t0, side);
      const ez1 = eaveZAt(t1, side);
      for (let c = 0; c < courses; c++) {
        const u0 = c / courses;
        const u1 = (c + 1) / courses;
        const y0 = side * yHalf * u0;
        const y1 = side * yHalf * u1;
        const bow0 = -0.032 * Math.sin(u0 * Math.PI);
        const bow1 = -0.032 * Math.sin(u1 * Math.PI);
        const p00: Vec3 = [x0, y0, rz0 + (ez0 - rz0) * u0 + bow0];
        const p10: Vec3 = [x1, y0, rz1 + (ez1 - rz1) * u0 + bow0];
        const p11: Vec3 = [x1, y1, rz1 + (ez1 - rz1) * u1 + bow1];
        const p01: Vec3 = [x0, y1, rz0 + (ez0 - rz0) * u1 + bow1];
        out.push(...quad([p00, p10, p11, p01], SLATE_SHINGLES), ...beam(p01, p11, 0.014, HEWN_OAK));
      }
      out.push(...beam([x0, side * yHalf, ez0], [x1, side * yHalf, ez1], 0.034, HEWN_OAK));
    }
    out.push(
      ...beam([x0, 0, rz0 + 0.02], [x1, 0, rz1 + 0.02], 0.052, WARM_OAK),
      ...box(
        [(x0 + x1) / 2 - 0.028, -0.024, (rz0 + rz1) / 2 + 0.03],
        [(x0 + x1) / 2 + 0.028, 0.024, (rz0 + rz1) / 2 + 0.075],
        ANTIQUE_BRASS,
      ),
    );
  }

  for (const [endX, t] of [
    [xMin + 0.06, 0],
    [xMax - 0.06, 1],
  ] as const) {
    const rz = ridgeZAt(t);
    const ezL = eaveZAt(t, -1);
    const ezR = eaveZAt(t, 1);
    const wY = 0.88;
    out.push(
      ...polygon(
        [
          [endX, -wY, FLOOR2_TOP - 0.02],
          [endX, wY, FLOOR2_TOP - 0.02],
          [endX, 0, rz],
        ],
        AGED_PLASTER,
      ),
      ...beam([endX, 0, FLOOR2_TOP - 0.02], [endX, 0, rz], 0.044, HEWN_OAK),
      ...beam(
        [endX, -wY * 0.5, FLOOR2_TOP - 0.02],
        [endX, -wY * 0.5, FLOOR2_TOP + (rz - FLOOR2_TOP) * 0.5],
        0.036,
        HEWN_OAK,
      ),
      ...beam(
        [endX, wY * 0.5, FLOOR2_TOP - 0.02],
        [endX, wY * 0.5, FLOOR2_TOP + (rz - FLOOR2_TOP) * 0.5],
        0.036,
        HEWN_OAK,
      ),
      ...beam(
        [endX, -wY * 0.6, FLOOR2_TOP + 0.2],
        [endX, wY * 0.6, FLOOR2_TOP + 0.2],
        0.036,
        HEWN_OAK,
      ),
      ...beam(
        [endX + (endX > 0 ? 0.05 : -0.05), -yHalf, ezL],
        [endX + (endX > 0 ? 0.05 : -0.05), 0, rz + 0.02],
        0.05,
        WARM_OAK,
      ),
      ...beam(
        [endX + (endX > 0 ? 0.05 : -0.05), yHalf, ezR],
        [endX + (endX > 0 ? 0.05 : -0.05), 0, rz + 0.02],
        0.05,
        WARM_OAK,
      ),
      ...post(endX + (endX > 0 ? 0.04 : -0.04), 0, rz - 0.06, rz + 0.22, 0.024, HEWN_OAK),
    );
  }
  return out;
}

/** Crooked House, 3 x 3: handcrafted fairy-tale half-timbered cottage with plum-slate shingles, stone chimney & bowed porch. */
export function crookedHouse(frame: number): Mesh {
  const mesh: Mesh = [...steppedPlinth(2.9, 2.9, BASE_Z, M.stoneDark, GARDEN_COBBLES, FIELDSTONE)];

  // Crooked stone stepping slabs leading to the front porch
  for (let i = 0; i < 3; i++) {
    const sx = 0.08 + (i % 2 === 0 ? -0.05 : 0.06);
    const sy = 1.08 + i * 0.14;
    mesh.push(
      ...box([sx - 0.14, sy - 0.06, BASE_Z], [sx + 0.14, sy + 0.06, BASE_Z + 0.022], FIELDSTONE),
    );
  }

  // Crooked wooden yard corner fence posts & lush rounded garden bushes
  for (const [fx, fy] of [
    [-1.32, 1.32],
    [1.32, 1.32],
    [-1.32, -1.32],
    [1.32, -1.32],
  ] as const) {
    mesh.push(
      ...beam([fx, fy, BASE_Z], [fx * 0.96, fy * 0.96, BASE_Z + 0.22], 0.042, HEWN_OAK),
      ...cylinder(fx * 0.84, fy * 0.84, BASE_Z, BASE_Z + 0.15, 0.15, 0.11, 8, FOLIAGE),
    );
  }
  mesh.push(
    ...beam([-1.3, 1.3, BASE_Z + 0.14], [-0.46, 1.32, BASE_Z + 0.12], 0.025, WARM_OAK),
    ...beam([0.52, 1.3, BASE_Z + 0.12], [1.3, 1.32, BASE_Z + 0.15], 0.025, WARM_OAK),
  );

  const house: Mesh = [];

  // 1. Fieldstone cottage foundation & ground floor
  const gX = 0.82;
  const gY = 0.78;
  house.push(
    ...box([-gX - 0.03, -gY - 0.03, BASE_Z], [gX + 0.03, gY + 0.03, BASE_Z + 0.15], FIELDSTONE),
    ...box([-gX, -gY, BASE_Z + 0.15], [gX, gY, FLOOR1_TOP], AGED_PLASTER),
    ...box(
      [-gX - 0.008, -gY + 0.12, BASE_Z + 0.16],
      [-0.08, gY + 0.008, FLOOR1_TOP - 0.02],
      TERRACOTTA_PLASTER,
    ),
  );

  for (const sx of [-gX, -0.35, 0.35, gX]) {
    for (const sy of [-gY, gY]) {
      house.push(...beam([sx, sy, BASE_Z + 0.12], [sx, sy, FLOOR1_TOP], 0.044, HEWN_OAK));
    }
  }
  for (const sy of [-gY, 0, gY]) {
    for (const sx of [-gX, gX]) {
      house.push(...beam([sx, sy, BASE_Z + 0.12], [sx, sy, FLOOR1_TOP], 0.044, HEWN_OAK));
    }
  }
  house.push(
    ...beam([-gX, gY, BASE_Z + 0.14], [-0.45, gY, FLOOR1_TOP], 0.036, HEWN_OAK),
    ...beam([gX, gY, BASE_Z + 0.14], [0.45, gY, FLOOR1_TOP], 0.036, HEWN_OAK),
    ...beam([gX, -gY, BASE_Z + 0.14], [gX, -0.25, FLOOR1_TOP], 0.036, HEWN_OAK),
    ...beam([gX, gY, BASE_Z + 0.14], [gX, 0.25, FLOOR1_TOP], 0.036, HEWN_OAK),
  );

  // 2. Cantilevered overhanging upper story ("jetty") with timber corbels
  const uX = 0.94;
  const uY = 0.88;
  house.push(
    ...box(
      [-uX - 0.02, -uY - 0.02, FLOOR1_TOP - 0.02],
      [uX + 0.02, uY + 0.02, FLOOR1_TOP + 0.06],
      HEWN_OAK,
    ),
    ...box([-uX, -uY, FLOOR1_TOP + 0.06], [uX, uY, FLOOR2_TOP], AGED_PLASTER),
    ...box(
      [0.04, -uY - 0.006, FLOOR1_TOP + 0.08],
      [uX + 0.008, uY + 0.008, FLOOR2_TOP - 0.04],
      TERRACOTTA_PLASTER,
    ),
  );
  for (const cx of [-0.72, -0.24, 0.24, 0.72]) {
    for (const side of [-1, 1]) {
      house.push(
        ...beam(
          [cx, side * gY, FLOOR1_TOP - 0.14],
          [cx, side * uY, FLOOR1_TOP + 0.02],
          0.042,
          WARM_OAK,
        ),
      );
    }
  }
  for (const sx of [-uX, -0.42, 0.04, 0.48, uX]) {
    for (const sy of [-uY, uY]) {
      house.push(...beam([sx, sy, FLOOR1_TOP + 0.04], [sx, sy, FLOOR2_TOP], 0.042, HEWN_OAK));
    }
  }
  for (const sy of [-uY, -0.36, 0.36, uY]) {
    for (const sx of [-uX, uX]) {
      house.push(...beam([sx, sy, FLOOR1_TOP + 0.04], [sx, sy, FLOOR2_TOP], 0.042, HEWN_OAK));
    }
  }
  house.push(
    ...beam([-uX, uY, FLOOR1_TOP + 0.06], [-0.42, uY, FLOOR2_TOP], 0.032, HEWN_OAK),
    ...beam([uX, uY, FLOOR1_TOP + 0.06], [0.48, uY, FLOOR2_TOP], 0.032, HEWN_OAK),
    ...beam([uX, -uY, FLOOR1_TOP + 0.06], [uX, -0.36, FLOOR2_TOP], 0.032, HEWN_OAK),
    ...beam([uX, uY, FLOOR1_TOP + 0.06], [uX, 0.36, FLOOR2_TOP], 0.032, HEWN_OAK),
    ...box(
      [-uX - 0.03, -uY - 0.03, FLOOR2_TOP - 0.04],
      [uX + 0.03, uY + 0.03, FLOOR2_TOP + 0.02],
      HEWN_OAK,
    ),
  );

  // 3. Sagging weathered plum-slate shingled gable roof
  house.push(...saggingGableRoof());

  // 4. Crooked dormer window on front (+y) roof slope
  const dX = -0.38;
  const dY0 = 0.22;
  const dY1 = 0.84;
  const dZ0 = FLOOR2_TOP + 0.04;
  const dZ1 = FLOOR2_TOP + 0.42;
  const dPeak = FLOOR2_TOP + 0.62;
  house.push(
    ...box([dX - 0.24, dY0, dZ0], [dX + 0.24, dY1, dZ1], AGED_PLASTER),
    ...quad(
      [
        [dX - 0.3, dY0 - 0.06, dZ1 - 0.02],
        [dX - 0.3, dY1 + 0.08, dZ1 - 0.04],
        [dX, dY1 + 0.08, dPeak],
        [dX, dY0 - 0.06, dPeak + 0.02],
      ],
      SLATE_SHINGLES,
    ),
    ...quad(
      [
        [dX + 0.3, dY0 - 0.06, dZ1 - 0.02],
        [dX + 0.3, dY1 + 0.08, dZ1 - 0.04],
        [dX, dY1 + 0.08, dPeak],
        [dX, dY0 - 0.06, dPeak + 0.02],
      ],
      SLATE_SHINGLES,
    ),
    ...polygon(
      [
        [dX - 0.24, dY1, dZ1],
        [dX + 0.24, dY1, dZ1],
        [dX, dY1, dPeak - 0.02],
      ],
      WARM_OAK,
    ),
    ...beam([dX - 0.3, dY1 + 0.08, dZ1 - 0.04], [dX, dY1 + 0.08, dPeak], 0.036, WARM_OAK),
    ...beam([dX + 0.3, dY1 + 0.08, dZ1 - 0.04], [dX, dY1 + 0.08, dPeak], 0.036, WARM_OAK),
    ...storybookWindow(
      dX,
      dY1,
      dZ0 + 0.19,
      0.24,
      0.22,
      '+y',
      frame >= 0 && frame % 4 < 2,
      false,
      M.red,
    ),
  );

  // 5. Slanted fieldstone chimney stack with corbeled brick crown & crooked terracotta pot
  const chimBase = FLOOR2_TOP - 0.05;
  const chimTop = RIDGE_Z + 0.14;
  house.push(
    ...mapMesh(box([0.36, -0.34, chimBase], [0.64, -0.06, chimTop], FIELDSTONE), ([x, y, z]) => {
      const t = (z - chimBase) / (chimTop - chimBase);
      return [x - t * 0.2 + 0.03 * Math.sin(t * Math.PI), y + t * 0.12, z];
    }),
    ...mapMesh(
      box([0.32, -0.38, chimTop - 0.05], [0.68, -0.02, chimTop + 0.03], M.brick),
      ([x, y, z]) => [x - 0.2, y + 0.12, z],
    ),
    ...mapMesh(
      cylinder(0.3, -0.08, chimTop + 0.03, chimTop + 0.16, 0.072, 0.058, 8, TERRACOTTA_PLASTER),
      ([x, y, z]) => [x + (z - chimTop) * 0.35, y - (z - chimTop) * 0.2, z],
    ),
    ...mapMesh(
      cylinder(0.3, -0.08, chimTop + 0.14, chimTop + 0.18, 0.082, 0.078, 8, M.brick),
      ([x, y, z]) => [x + (z - chimTop) * 0.35, y - (z - chimTop) * 0.2, z],
    ),
  );

  // 6. Bowed porch steps, leaning shingled porch hood & arched oak door (+y)
  const pX = 0.08;
  house.push(
    ...box([pX - 0.34, gY - 0.02, BASE_Z], [pX + 0.34, gY + 0.28, BASE_Z + 0.14], HEWN_OAK),
    ...box([pX - 0.31, gY + 0.24, BASE_Z], [pX + 0.33, gY + 0.38, BASE_Z + 0.095], WARM_OAK),
    ...box([pX - 0.33, gY + 0.35, BASE_Z], [pX + 0.3, gY + 0.48, BASE_Z + 0.05], HEWN_OAK),
    ...beam([pX - 0.29, gY + 0.24, BASE_Z + 0.14], [pX - 0.33, gY + 0.28, 0.56], 0.04, HEWN_OAK),
    ...beam([pX + 0.29, gY + 0.24, BASE_Z + 0.14], [pX + 0.33, gY + 0.24, 0.54], 0.04, HEWN_OAK),
    ...quad(
      [
        [pX - 0.38, gY - 0.02, 0.65],
        [pX + 0.38, gY - 0.02, 0.63],
        [pX + 0.4, gY + 0.34, 0.52],
        [pX - 0.38, gY + 0.36, 0.55],
      ],
      SLATE_SHINGLES,
    ),
    ...beam([pX - 0.38, gY + 0.36, 0.55], [pX + 0.4, gY + 0.34, 0.52], 0.036, WARM_OAK),
    ...box([pX - 0.16, gY - 0.02, BASE_Z + 0.14], [pX + 0.16, gY + 0.03, 0.54], HEWN_OAK),
    ...box([pX - 0.12, gY + 0.025, BASE_Z + 0.16], [pX + 0.12, gY + 0.045, 0.51], WARM_OAK),
    ...box([pX + 0.05, gY + 0.04, 0.31], [pX + 0.09, gY + 0.07, 0.35], ANTIQUE_BRASS),
    ...box(
      [pX - 0.22, gY + 0.02, 0.44],
      [pX - 0.16, gY + 0.08, 0.51],
      frame >= 0 ? M.warmGlow : AGED_PLASTER,
    ),
  );

  // 7. Warm candlelit mullioned windows with sage shutters & flower boxes on all 4 facades
  const windowSpecs: ReadonlyArray<{
    x: number;
    y: number;
    z: number;
    w: number;
    h: number;
    axis: '+y' | '-y' | '+x' | '-x';
    flowers: boolean;
    bloom: Material;
    room: number;
  }> = [
    { x: -0.5, y: gY, z: 0.38, w: 0.24, h: 0.24, axis: '+y', flowers: true, bloom: M.red, room: 0 },
    {
      x: 0.56,
      y: gY,
      z: 0.38,
      w: 0.22,
      h: 0.24,
      axis: '+y',
      flowers: true,
      bloom: M.orange,
      room: 1,
    },
    {
      x: -0.58,
      y: uY,
      z: 0.94,
      w: 0.25,
      h: 0.26,
      axis: '+y',
      flowers: true,
      bloom: M.orange,
      room: 2,
    },
    { x: 0.0, y: uY, z: 0.96, w: 0.24, h: 0.26, axis: '+y', flowers: false, bloom: M.red, room: 3 },
    { x: 0.58, y: uY, z: 0.92, w: 0.24, h: 0.26, axis: '+y', flowers: true, bloom: M.red, room: 4 },
    {
      x: gX,
      y: -0.34,
      z: 0.38,
      w: 0.24,
      h: 0.24,
      axis: '+x',
      flowers: true,
      bloom: M.red,
      room: 5,
    },
    {
      x: gX,
      y: 0.32,
      z: 0.38,
      w: 0.24,
      h: 0.24,
      axis: '+x',
      flowers: true,
      bloom: M.orange,
      room: 6,
    },
    {
      x: uX,
      y: -0.38,
      z: 0.94,
      w: 0.25,
      h: 0.26,
      axis: '+x',
      flowers: true,
      bloom: M.orange,
      room: 7,
    },
    { x: uX, y: 0.36, z: 0.94, w: 0.25, h: 0.26, axis: '+x', flowers: true, bloom: M.red, room: 0 },
    {
      x: uX + 0.04,
      y: 0,
      z: 1.44,
      w: 0.2,
      h: 0.2,
      axis: '+x',
      flowers: false,
      bloom: M.red,
      room: 2,
    },
    {
      x: -0.45,
      y: -gY,
      z: 0.38,
      w: 0.24,
      h: 0.24,
      axis: '-y',
      flowers: true,
      bloom: M.red,
      room: 3,
    },
    {
      x: 0.45,
      y: -gY,
      z: 0.38,
      w: 0.24,
      h: 0.24,
      axis: '-y',
      flowers: true,
      bloom: M.orange,
      room: 4,
    },
    {
      x: -0.48,
      y: -uY,
      z: 0.94,
      w: 0.25,
      h: 0.26,
      axis: '-y',
      flowers: false,
      bloom: M.red,
      room: 5,
    },
    {
      x: 0.48,
      y: -uY,
      z: 0.94,
      w: 0.25,
      h: 0.26,
      axis: '-y',
      flowers: true,
      bloom: M.orange,
      room: 6,
    },
    {
      x: -gX,
      y: -0.34,
      z: 0.38,
      w: 0.24,
      h: 0.24,
      axis: '-x',
      flowers: true,
      bloom: M.orange,
      room: 7,
    },
    {
      x: -gX,
      y: 0.34,
      z: 0.38,
      w: 0.24,
      h: 0.24,
      axis: '-x',
      flowers: true,
      bloom: M.red,
      room: 1,
    },
    {
      x: -uX,
      y: -0.36,
      z: 0.94,
      w: 0.25,
      h: 0.26,
      axis: '-x',
      flowers: true,
      bloom: M.red,
      room: 2,
    },
    {
      x: -uX,
      y: 0.36,
      z: 0.94,
      w: 0.25,
      h: 0.26,
      axis: '-x',
      flowers: false,
      bloom: M.orange,
      room: 3,
    },
    {
      x: -uX - 0.04,
      y: 0,
      z: 1.44,
      w: 0.2,
      h: 0.2,
      axis: '-x',
      flowers: false,
      bloom: M.red,
      room: 4,
    },
  ];

  for (const w of windowSpecs) {
    const lit = frame >= 0 && (w.room + frame) % 8 < 3;
    house.push(...storybookWindow(w.x, w.y, w.z, w.w, w.h, w.axis, lit, w.flowers, w.bloom));
  }

  mesh.push(...skew(house));
  return mesh;
}

export const model = animatedRide('Crooked House', crookedHouse);
