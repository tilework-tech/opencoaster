import { beam, box, cylinder, material, PHYSICAL_Z, polygon, rotateZ } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import { stripedCone } from '../flat-rides';
import { animatedRide } from '../rides/common';
import {
  M,
  TAU,
  archCurve,
  bulbs,
  dome,
  post,
  scallopedValance,
  steppedPlinth,
  stripedWall,
} from './parts';

const BASE_Z = 0.08;
const WALL_TOP = 0.58;
const CUPOLA_Z = 1.32;
const ROOF_TOP = 1.56;
const POLE_TOP = 1.82;
const SEGMENTS = 24;

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

/** Weathered cobblestone fairground plaza deck (eliminates glaring flat beige plinth). */
const FAIRGROUND_COBBLES: Material = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, y]) => {
    const row = Math.floor((y + 2) * 8);
    const fy = (y + 2) * 8 - row;
    const along = (x + 2) * 7 + (row & 1) * 0.5;
    const col = Math.floor(along);
    const fx = along - col;
    const mortar = fy < 0.12 || fx < 0.1;
    const tone = (hash2(col, row, 17) - 0.5) * 24;
    const grit = (hash2(Math.floor(x * 38), Math.floor(y * 38), 29) - 0.5) * 14;
    const d = (mortar ? -26 : 0) + tone + grit;
    return [clampByte(134 + d), clampByte(126 + d * 0.96), clampByte(114 + d * 0.9)];
  },
});

/** Woven vintage carnival crimson canvas with cloth weave & catenary fold shading. */
const CANVAS_CRIMSON: Material = material(ramp('red'), {
  rgbShader: ([x, y, z]) => {
    const angle = Math.atan2(y, x);
    const panel = ((((angle / TAU) * SEGMENTS) % 1) + 1) % 1;
    const sag = Math.sin(panel * Math.PI) * 14 - 7;
    const seam = panel < 0.07 || panel > 0.93 ? -22 : 0;
    const weave = (hash2(Math.floor(x * 48), Math.floor((y + z / PHYSICAL_Z) * 48), 41) - 0.5) * 14;
    const d = sag + seam + weave;
    return [clampByte(152 + d), clampByte(42 + d * 0.62), clampByte(40 + d * 0.6)];
  },
});

/** Woven warm weathered vintage-cream big-top canvas (replaces stark bright plastic white). */
const CANVAS_CREAM: Material = material(ramp('animal-ivory'), {
  rgbShader: ([x, y, z]) => {
    const angle = Math.atan2(y, x);
    const panel = ((((angle / TAU) * SEGMENTS) % 1) + 1) % 1;
    const sag = Math.sin(panel * Math.PI) * 14 - 7;
    const seam = panel < 0.07 || panel > 0.93 ? -22 : 0;
    const weave = (hash2(Math.floor(x * 48), Math.floor((y + z / PHYSICAL_Z) * 48), 53) - 0.5) * 14;
    const d = sag + seam + weave;
    return [clampByte(198 + d), clampByte(186 + d * 0.96), clampByte(160 + d * 0.9)];
  },
});

const ANTIQUE_BRASS: Material = material(ramp('yellow'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const b = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 59) - 0.5) * 14;
    return [clampByte(194 + b), clampByte(156 + b * 0.9), clampByte(66 + b * 0.6)];
  },
});

const VELVET_DEEP_RED: Material = material(ramp('red'), {
  rgbShader: ([x, y, z]) => {
    const pleat = Math.sin(x * 42) * 12;
    const g = (hash2(Math.floor(x * 48), Math.floor((y + z) * 48), 61) - 0.5) * 12;
    const d = pleat + g;
    return [clampByte(126 + d), clampByte(32 + d * 0.55), clampByte(36 + d * 0.55)];
  },
});

const HERITAGE_NAVY: Material = material(ramp('blue'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const g = (hash2(Math.floor((x + y) * 42), Math.floor(z * 42), 67) - 0.5) * 14;
    return [clampByte(44 + g * 0.7), clampByte(68 + g * 0.9), clampByte(108 + g)];
  },
});

const TIMBER_OAK: Material = material(ramp('wood'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const g = (hash2(Math.floor((x + y) * 38), Math.floor(z * 26), 71) - 0.5) * 16;
    return [clampByte(116 + g), clampByte(74 + g * 0.85), clampByte(46 + g * 0.7)];
  },
});

/** Smooth concave catenary big-top roof profile (z, radius). */
const ROOF_TIERS: ReadonlyArray<readonly [z: number, r: number]> = [
  [WALL_TOP, 1.32],
  [0.72, 1.06],
  [0.88, 0.82],
  [1.04, 0.6],
  [1.19, 0.41],
  [CUPOLA_Z, 0.25],
];

function pennantFlag(
  x: number,
  y: number,
  zTop: number,
  length: number,
  height: number,
  angle: number,
  color: Material,
): Mesh {
  const wave = Math.sin(angle * 2) * 0.025;
  const flag = [
    ...polygon(
      [
        [0.014, 0, zTop],
        [length * 0.55, wave, zTop - height * 0.22],
        [length, -wave * 0.8, zTop - height * 0.34],
        [length * 0.72, wave * 0.4, zTop - height * 0.5],
        [length, -wave * 0.8, zTop - height * 0.68],
        [length * 0.55, wave, zTop - height * 0.8],
        [0.014, 0, zTop - height],
      ],
      color,
    ),
  ];
  return rotateZ(flag, angle).map((tri) => ({
    material: tri.material,
    v: tri.v.map(([px, py, pz]) => [px + x, py + y, pz] as Vec3) as unknown as typeof tri.v,
  }));
}

/** Circus, 3 x 3: Victorian woven-canvas big-top pavilion with scalloped valances, guy ropes, arched marquee & ticket kiosk. */
export function circus(frame: number): Mesh {
  const mesh: Mesh = [
    ...steppedPlinth(2.92, 2.92, BASE_Z, M.stoneDark, FAIRGROUND_COBBLES, M.brick),
    // Circular timber show-ring apron curb & brass trim
    ...cylinder(0, 0, BASE_Z, BASE_Z + 0.036, 1.34, 1.32, SEGMENTS, TIMBER_OAK),
    ...cylinder(0, 0, BASE_Z + 0.036, BASE_Z + 0.056, 1.29, 1.27, SEGMENTS, ANTIQUE_BRASS),
  ];

  // Woven striped vintage crimson & warm-cream canvas drum sidewalls
  mesh.push(
    ...stripedWall(1.24, BASE_Z + 0.04, WALL_TOP, SEGMENTS, CANVAS_CRIMSON, CANVAS_CREAM),
    ...cylinder(0, 0, BASE_Z + 0.04, BASE_Z + 0.145, 1.255, 1.255, SEGMENTS, VELVET_DEEP_RED, {
      capTop: false,
    }),
    ...cylinder(0, 0, BASE_Z + 0.145, BASE_Z + 0.17, 1.26, 1.26, SEGMENTS, ANTIQUE_BRASS, {
      capTop: false,
    }),
  );

  // Swooping concave multi-tier woven striped big-top canopy
  for (let i = 0; i + 1 < ROOF_TIERS.length; i++) {
    const [z0, r0] = ROOF_TIERS[i]!;
    const [z1, r1] = ROOF_TIERS[i + 1]!;
    mesh.push(...stripedCone(0, 0, z0, z1, r0, r1, SEGMENTS, CANVAS_CRIMSON, CANVAS_CREAM));
  }

  // Raised canvas ridge seam ropes from cupola to eaves
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    for (let t = 0; t + 1 < ROOF_TIERS.length; t++) {
      const [z0, r0] = ROOF_TIERS[t]!;
      const [z1, r1] = ROOF_TIERS[t + 1]!;
      mesh.push(
        ...beam(
          [Math.cos(a) * (r0 + 0.01), Math.sin(a) * (r0 + 0.01), z0 + 0.006],
          [Math.cos(a) * (r1 + 0.01), Math.sin(a) * (r1 + 0.01), z1 + 0.006],
          0.016,
          ANTIQUE_BRASS,
        ),
      );
    }
  }

  // Gilded eave cornice band + 24 draped scalloped valance skirts with antique brass fringe
  mesh.push(
    ...cylinder(0, 0, WALL_TOP - 0.02, WALL_TOP + 0.032, 1.32, 1.345, SEGMENTS, ANTIQUE_BRASS, {
      capTop: false,
    }),
    ...scallopedValance(
      1.325,
      WALL_TOP - 0.015,
      WALL_TOP - 0.135,
      24,
      VELVET_DEEP_RED,
      CANVAS_CREAM,
      ANTIQUE_BRASS,
    ),
  );

  // Tension hemp guy ropes & angled oak stakes driven into the cobblestone edge
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU + TAU / 24;
    if (Math.sin(a) > 0.85) continue;
    const eaveX = Math.cos(a) * 1.32;
    const eaveY = Math.sin(a) * 1.32;
    const stakeR = 1.44;
    const sx = Math.cos(a) * stakeR;
    const sy = Math.sin(a) * stakeR;
    mesh.push(
      ...beam(
        [sx, sy, BASE_Z],
        [Math.cos(a) * (stakeR + 0.035), Math.sin(a) * (stakeR + 0.035), BASE_Z + 0.13],
        0.028,
        TIMBER_OAK,
      ),
      ...beam([eaveX, eaveY, WALL_TOP - 0.01], [sx, sy, BASE_Z + 0.09], 0.012, M.timber),
    );
  }

  // Warm chasing fairy bulb garland around the entire tent eave
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    const bx = Math.cos(a) * 1.345;
    const by = Math.sin(a) * 1.345;
    mesh.push(
      ...bulbs(
        [bx, by, WALL_TOP + 0.035],
        [bx, by, WALL_TOP + 0.035],
        1,
        frame + i,
        4,
        0.044,
        M.lit,
        M.warmGlow,
      ),
    );
  }

  // Layered octagonal ventilator cupola peak
  mesh.push(
    ...cylinder(0, 0, CUPOLA_Z - 0.02, CUPOLA_Z + 0.025, 0.28, 0.27, 12, ANTIQUE_BRASS),
    ...cylinder(0, 0, CUPOLA_Z + 0.025, CUPOLA_Z + 0.13, 0.23, 0.22, 12, M.gloom),
    ...stripedWall(0.242, CUPOLA_Z + 0.03, CUPOLA_Z + 0.125, 12, ANTIQUE_BRASS, VELVET_DEEP_RED),
    ...cylinder(0, 0, CUPOLA_Z + 0.125, CUPOLA_Z + 0.155, 0.27, 0.26, 12, ANTIQUE_BRASS),
    ...stripedCone(0, 0, CUPOLA_Z + 0.155, ROOF_TOP, 0.26, 0.05, 12, CANVAS_CRIMSON, CANVAS_CREAM),
    ...dome(0, 0, ROOF_TOP - 0.01, 0.075, 0.075, 4, 8, ANTIQUE_BRASS, {
      startAngle: -Math.PI / 2,
      endAngle: Math.PI / 2,
    }),
    ...post(0, 0, ROOF_TOP + 0.04, POLE_TOP, 0.024, ANTIQUE_BRASS),
    ...dome(0, 0, POLE_TOP, 0.036, 0.036, 3, 6, M.lit, {
      startAngle: -Math.PI / 2,
      endAngle: Math.PI / 2,
    }),
  );

  // Main streaming animated swallowtail pennant & four quarter-pole masts with fluttering pennants
  const mainAngle = (Math.max(frame, 0) / 8) * TAU;
  mesh.push(...pennantFlag(0, 0, POLE_TOP - 0.01, 0.34, 0.16, mainAngle, HERITAGE_NAVY));

  const flagColors = [ANTIQUE_BRASS, HERITAGE_NAVY, M.emerald, M.orange] as const;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + TAU / 8;
    const px = Math.cos(a) * 0.72;
    const py = Math.sin(a) * 0.72;
    const mastTop = 1.24;
    mesh.push(
      ...post(px, py, 0.9, mastTop, 0.018, ANTIQUE_BRASS),
      ...dome(px, py, mastTop, 0.028, 0.028, 3, 6, ANTIQUE_BRASS, {
        startAngle: -Math.PI / 2,
        endAngle: Math.PI / 2,
      }),
      ...pennantFlag(px, py, mastTop - 0.01, 0.2, 0.095, mainAngle + i * 0.9, flagColors[i]!),
    );
  }

  // Ornate gilded arched marquee entryway on +y (elevated crest bulbs visible across ALL 4 views!)
  const entY0 = 1.06;
  const entY1 = 1.44;
  mesh.push(
    ...box([-0.26, entY0, BASE_Z], [0.26, 1.47, BASE_Z + 0.025], VELVET_DEEP_RED),
    ...box([-0.29, entY0, BASE_Z], [-0.25, 1.47, BASE_Z + 0.028], ANTIQUE_BRASS),
    ...box([0.25, entY0, BASE_Z], [0.29, 1.47, BASE_Z + 0.028], ANTIQUE_BRASS),
    ...box([-0.42, entY0, BASE_Z], [0.42, entY1 - 0.04, 0.56], VELVET_DEEP_RED),
    ...box([-0.22, entY1 - 0.08, BASE_Z + 0.02], [0.22, entY1 - 0.02, 0.48], M.gloom),
    // Parted pleated crimson velvet curtains gathered with gold tie-backs
    ...polygon(
      [
        [-0.23, entY1 - 0.01, 0.48],
        [-0.04, entY1 - 0.01, 0.48],
        [-0.18, entY1 - 0.01, 0.26],
        [-0.23, entY1 - 0.01, 0.1],
      ],
      CANVAS_CRIMSON,
    ),
    ...polygon(
      [
        [0.23, entY1 - 0.01, 0.48],
        [0.04, entY1 - 0.01, 0.48],
        [0.18, entY1 - 0.01, 0.26],
        [0.23, entY1 - 0.01, 0.1],
      ],
      CANVAS_CRIMSON,
    ),
    ...[-0.36, 0.36].flatMap((cx) => [
      ...box(
        [cx - 0.065, entY1 - 0.07, BASE_Z],
        [cx + 0.065, entY1 + 0.02, BASE_Z + 0.07],
        CANVAS_CREAM,
      ),
      ...cylinder(cx, entY1 - 0.02, BASE_Z + 0.07, 0.54, 0.045, 0.042, 8, ANTIQUE_BRASS),
      ...box([cx - 0.065, entY1 - 0.07, 0.54], [cx + 0.065, entY1 + 0.02, 0.59], ANTIQUE_BRASS),
    ]),
    ...archCurve(0, entY1 - 0.01, 0.42, 0.36, 0.22, 0.048, 'x', 10, ANTIQUE_BRASS, 0.06),
    ...polygon(
      [
        [-0.45, entY1 - 0.03, 0.58],
        [0.45, entY1 - 0.03, 0.58],
        [0.28, entY1 - 0.06, 0.84],
        [0, entY1 - 0.07, 0.96],
        [-0.28, entY1 - 0.06, 0.84],
      ],
      HERITAGE_NAVY,
    ),
    ...beam([-0.46, entY1 - 0.02, 0.58], [0, entY1 - 0.05, 0.97], 0.042, ANTIQUE_BRASS),
    ...beam([0.46, entY1 - 0.02, 0.58], [0, entY1 - 0.05, 0.97], 0.042, ANTIQUE_BRASS),
    ...beam([-0.46, entY1 - 0.02, 0.58], [0.46, entY1 - 0.02, 0.58], 0.044, ANTIQUE_BRASS),
    // Elevated illuminated marquee crest board (visible from EVERY camera view for cell-5 animation!)
    ...box([-0.34, entY1 - 0.1, 0.86], [0.34, entY1 - 0.03, 0.97], HERITAGE_NAVY),
    ...box([-0.36, entY1 - 0.11, 0.96], [0.36, entY1 - 0.02, 0.99], ANTIQUE_BRASS),
    ...bulbs([-0.31, entY1 - 0.06, 1.015], [0.31, entY1 - 0.06, 1.015], 8, frame, 4, 0.046),
    ...bulbs([-0.38, entY1 + 0.015, 0.6], [0.38, entY1 + 0.015, 0.6], 9, frame + 2, 4, 0.04),
  );

  // Miniature Victorian Circus Ticket Booth tucked neatly on the right flank of the entryway
  const bx = 0.68;
  const by = 1.24;
  mesh.push(
    ...box([bx - 0.19, by - 0.16, BASE_Z], [bx + 0.19, by + 0.16, BASE_Z + 0.04], TIMBER_OAK),
    ...box([bx - 0.17, by - 0.14, BASE_Z + 0.04], [bx + 0.17, by + 0.14, 0.28], VELVET_DEEP_RED),
    ...box([bx - 0.2, by - 0.16, 0.28], [bx + 0.2, by + 0.18, 0.31], ANTIQUE_BRASS),
    ...box([bx - 0.15, by - 0.12, 0.31], [bx + 0.15, by + 0.12, 0.48], M.glass),
    ...[-0.15, 0.15].flatMap((ox) =>
      [-0.12, 0.12].flatMap((oy) => post(bx + ox, by + oy, 0.3, 0.5, 0.022, ANTIQUE_BRASS)),
    ),
    ...stripedCone(bx, by, 0.49, 0.64, 0.24, 0.03, 8, CANVAS_CRIMSON, CANVAS_CREAM),
    ...dome(bx, by, 0.64, 0.035, 0.035, 3, 6, ANTIQUE_BRASS, {
      startAngle: -Math.PI / 2,
      endAngle: Math.PI / 2,
    }),
    ...box(
      [bx - 0.03, by + 0.14, 0.39],
      [bx + 0.03, by + 0.19, 0.45],
      frame >= 0 ? M.lit : CANVAS_CREAM,
    ),
  );

  return mesh;
}

export const model = animatedRide('Circus', circus);
