import { beam, box, cylinder, material, PHYSICAL_Z, polygon } from '../../mesh';
import type { Material, Mesh } from '../../mesh';
import { hash2 } from '../../noise';
import { PALETTE, ramp } from '../../palette';
import { animatedRide } from '../rides/common';
import { bumperCarPositions } from './bumper-cars';
import {
  M,
  TAU,
  checkeredFloor,
  dome,
  post,
  sculptedRider,
  steppedPlinth,
  torusRing,
} from './parts';

const HALF = 1.9;
const FLOOR = 0.09;
const PYLON_TOP = 0.71;

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

/** Perforated brushed-aluminum & dark-slate air-cushion arena floor panels. */
const AIR_DECK_DARK: Material = material(ramp('asphalt'), {
  finish: 'metal',
  rgbShader: ([x, y]) => {
    const holeX = Math.abs((((x + 4) * 14) % 1) - 0.5);
    const holeY = Math.abs((((y + 4) * 14) % 1) - 0.5);
    const vent = holeX < 0.16 && holeY < 0.16 ? -24 : 0;
    const brush = (hash2(Math.floor(x * 46), Math.floor(y * 46), 19) - 0.5) * 14;
    const d = vent + brush;
    return [clampByte(68 + d), clampByte(76 + d), clampByte(88 + d)];
  },
});

const AIR_DECK_LIGHT: Material = material(ramp('steel'), {
  finish: 'metal',
  rgbShader: ([x, y]) => {
    const holeX = Math.abs((((x + 4) * 14) % 1) - 0.5);
    const holeY = Math.abs((((y + 4) * 14) % 1) - 0.5);
    const vent = holeX < 0.16 && holeY < 0.16 ? -22 : 0;
    const brush = (hash2(Math.floor(x * 46), Math.floor(y * 46), 23) - 0.5) * 14;
    const d = vent + brush;
    return [clampByte(106 + d), clampByte(116 + d), clampByte(128 + d)];
  },
});

/** Harmonized retro-futuristic anodized teal plenum & accent metal (replaces harsh electric cyan). */
const RETRO_TEAL: Material = material(ramp('signal'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const brush = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 29) - 0.5) * 14;
    return [clampByte(46 + brush * 0.7), clampByte(118 + brush), clampByte(124 + brush)];
  },
});

const PLENUM_GLOW: Material = material(ramp('signal'), {
  finish: 'glass',
  rgbShader: ([x, y]) => {
    const pulse = Math.sin(Math.hypot(x, y) * 14) * 10;
    return [clampByte(72 + pulse * 0.7), clampByte(156 + pulse), clampByte(164 + pulse)];
  },
});

const BRUSHED_CHROME: Material = material(ramp('white'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const b = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 31) - 0.5) * 16;
    return [clampByte(178 + b), clampByte(184 + b), clampByte(192 + b)];
  },
});

const SLATE_NAVY: Material = material(ramp('blue'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const g = (hash2(Math.floor((x + y) * 42), Math.floor(z * 42), 37) - 0.5) * 14;
    return [clampByte(42 + g * 0.7), clampByte(62 + g * 0.9), clampByte(96 + g)];
  },
});

const RUBBER_SKIRT: Material = material(ramp('gloom'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const rib = Math.sin((z / PHYSICAL_Z) * 84) * 8;
    const g = (hash2(Math.floor(x * 52), Math.floor(y * 52), 41) - 0.5) * 12;
    const d = rib + g;
    return [clampByte(36 + d), clampByte(38 + d), clampByte(46 + d)];
  },
});

const ANTIQUE_BRASS: Material = material(ramp('yellow'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const b = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 47) - 0.5) * 14;
    return [clampByte(192 + b), clampByte(154 + b * 0.9), clampByte(66 + b * 0.6)];
  },
});

const CANOPY_GLASS: Material = material(ramp('glass'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const diag = ((x + y) * 5 + (z / PHYSICAL_Z) * 5) % 1;
    const p = diag < 0 ? diag + 1 : diag;
    const glint = p > 0.22 && p < 0.36 ? 62 : 0;
    return [clampByte(38 + glint), clampByte(62 + glint), clampByte(86 + glint * 1.1)];
  },
});

function metallicHull(rampName: string): Material {
  const r = ramp(rampName);
  const rgb = PALETTE[r[2]!]!;
  return material(r, {
    finish: 'metal',
    rgbShader: ([x, y, z]) => {
      const flake = (hash2(Math.floor(x * 52), Math.floor((y + z) * 52), 53) - 0.5) * 14;
      return [
        clampByte(rgb[0] * 0.88 + flake),
        clampByte(rgb[1] * 0.88 + flake),
        clampByte(rgb[2] * 0.88 + flake),
      ];
    },
  });
}

const UFO_COLOURS = [
  metallicHull('red'),
  metallicHull('blue'),
  metallicHull('yellow'),
  metallicHull('green'),
  metallicHull('orange'),
  metallicHull('purple'),
] as const;

/** Sculpted retro-futuristic domed UFO bumper saucer with ribbed skirt, brushed flange & canopy. */
function ufoSaucer(
  x: number,
  y: number,
  hoverZ: number,
  heading: number,
  hullColor: Material,
  riderColor: Material,
  frame: number,
  index: number,
): Mesh {
  const out: Mesh = [
    ...(frame >= 0 ? cylinder(x, y, FLOOR + 0.015, hoverZ + 0.01, 0.2, 0.18, 12, PLENUM_GLOW) : []),
    ...cylinder(x, y, hoverZ, hoverZ + 0.048, 0.255, 0.262, 14, RUBBER_SKIRT, { capBottom: true }),
    ...cylinder(x, y, hoverZ + 0.046, hoverZ + 0.074, 0.262, 0.238, 14, BRUSHED_CHROME),
    ...cylinder(x, y, hoverZ + 0.072, hoverZ + 0.125, 0.235, 0.145, 14, hullColor),
    ...cylinder(x, y, hoverZ + 0.12, hoverZ + 0.142, 0.15, 0.135, 12, BRUSHED_CHROME),
    ...cylinder(x, y, hoverZ + 0.135, hoverZ + 0.152, 0.125, 0.12, 12, M.darkSteel),
  ];

  for (let lamp = 0; lamp < 6; lamp++) {
    const a = (lamp / 6) * TAU + index * 0.55;
    const lx = x + Math.cos(a) * 0.205;
    const ly = y + Math.sin(a) * 0.205;
    const lit = frame >= 0 && (lamp + frame + index) % 2 === 0;
    out.push(
      ...box(
        [lx - 0.018, ly - 0.018, hoverZ + 0.088],
        [lx + 0.018, ly + 0.018, hoverZ + 0.116],
        lit ? M.lit : RETRO_TEAL,
      ),
    );
  }

  if (frame >= 0) {
    out.push(
      ...sculptedRider(x, y, hoverZ + 0.095, heading, riderColor, M.darkWood),
      ...cylinder(x, y, hoverZ + 0.14, hoverZ + 0.205, 0.132, 0.105, 10, CANOPY_GLASS, {
        capTop: false,
      }),
      ...cylinder(x, y, hoverZ + 0.2, hoverZ + 0.215, 0.108, 0.102, 10, BRUSHED_CHROME, {
        capTop: false,
      }),
    );
  } else {
    out.push(
      ...dome(x, y, hoverZ + 0.14, 0.128, 0.115, 4, 12, CANOPY_GLASS),
      ...dome(x, y, hoverZ + 0.22, 0.055, 0.036, 2, 8, BRUSHED_CHROME),
    );
  }

  return out;
}

/** Sleek retro-futuristic mid-century atomic corner pylon (strictly <= 0.72 so height fits 0.5..2 GH). */
function cornerPylon(cx: number, cy: number, frame: number): Mesh {
  const sx = Math.sign(cx);
  const sy = Math.sign(cy);
  const tipX = cx - sx * 0.26;
  const tipY = cy - sy * 0.26;
  const finX = cx - sx * 0.08;
  const finY = cy - sy * 0.08;

  return [
    ...box([cx - 0.14, cy - 0.14, FLOOR], [cx + 0.14, cy + 0.14, FLOOR + 0.12], SLATE_NAVY),
    ...beam([cx, cy, FLOOR + 0.1], [tipX, tipY, PYLON_TOP - 0.06], 0.085, BRUSHED_CHROME),
    ...beam(
      [finX, finY, FLOOR + 0.1],
      [tipX + sx * 0.05, tipY + sy * 0.05, PYLON_TOP - 0.16],
      0.048,
      SLATE_NAVY,
    ),
    ...polygon(
      [
        [cx, cy, FLOOR + 0.14],
        [cx, cy, FLOOR + 0.44],
        [tipX, tipY, PYLON_TOP - 0.08],
      ],
      RETRO_TEAL,
    ),
    ...box(
      [tipX - 0.14, tipY - 0.14, PYLON_TOP - 0.08],
      [tipX + 0.14, tipY + 0.14, PYLON_TOP - 0.03],
      SLATE_NAVY,
    ),
    ...dome(tipX, tipY, PYLON_TOP - 0.04, 0.062, 0.052, 3, 8, frame >= 0 ? M.lit : ANTIQUE_BRASS),
  ];
}

/** Flying Saucers, 4 x 4: mid-century spaceport perforated air-cushion arena with brushed chrome rim, pylons & domed UFOs. */
export function flyingSaucers(frame: number): Mesh {
  const mesh: Mesh = [
    ...steppedPlinth(3.94, 3.94, FLOOR, M.darkSteel, AIR_DECK_DARK),
    ...checkeredFloor(3.64, 3.64, FLOOR, 8, 8, AIR_DECK_DARK, AIR_DECK_LIGHT, 0.014),
  ];

  // Recessed anodized teal & brass concentric air-cushion plenum rings (harmonious, never neon!)
  for (const [radius, ringMat] of [
    [0.58, RETRO_TEAL],
    [1.14, ANTIQUE_BRASS],
    [1.62, RETRO_TEAL],
  ] as const) {
    mesh.push(...torusRing(0, 0, FLOOR + 0.018, radius, 0.038, 28, 'xy', ringMat));
  }
  mesh.push(
    ...cylinder(0, 0, FLOOR + 0.018, FLOOR + 0.032, 0.28, 0.26, 12, BRUSHED_CHROME),
    ...cylinder(
      0,
      0,
      FLOOR + 0.032,
      FLOOR + 0.038,
      0.16,
      0.16,
      12,
      frame >= 0 ? PLENUM_GLOW : SLATE_NAVY,
    ),
  );

  // Armored rubber & brushed-chrome perimeter rim with subtle teal accent strip & brass guardrail
  for (const side of [-1, 1]) {
    const edge = side * (HALF - 0.04);
    const inner = side * (HALF - 0.1);
    const railZ = FLOOR + 0.22;
    mesh.push(
      ...box(
        [-HALF + 0.04, Math.min(edge, inner), FLOOR],
        [HALF - 0.04, Math.max(edge, inner), FLOOR + 0.13],
        RUBBER_SKIRT,
      ),
      ...box(
        [Math.min(edge, inner), -HALF + 0.04, FLOOR],
        [Math.max(edge, inner), HALF - 0.04, FLOOR + 0.13],
        RUBBER_SKIRT,
      ),
      ...beam(
        [-HALF + 0.04, edge, FLOOR + 0.14],
        [HALF - 0.04, edge, FLOOR + 0.14],
        0.056,
        BRUSHED_CHROME,
      ),
      ...beam(
        [edge, -HALF + 0.04, FLOOR + 0.14],
        [edge, HALF - 0.04, FLOOR + 0.14],
        0.056,
        BRUSHED_CHROME,
      ),
      ...beam(
        [-HALF + 0.1, edge + side * 0.022, FLOOR + 0.155],
        [HALF - 0.1, edge + side * 0.022, FLOOR + 0.155],
        0.024,
        frame >= 0 ? PLENUM_GLOW : RETRO_TEAL,
      ),
      ...beam(
        [edge + side * 0.022, -HALF + 0.1, FLOOR + 0.155],
        [edge + side * 0.022, HALF - 0.1, FLOOR + 0.155],
        0.024,
        frame >= 0 ? PLENUM_GLOW : RETRO_TEAL,
      ),
      ...beam([-HALF + 0.06, edge, railZ], [HALF - 0.06, edge, railZ], 0.024, ANTIQUE_BRASS),
      ...beam([edge, -HALF + 0.06, railZ], [edge, HALF - 0.06, railZ], 0.024, ANTIQUE_BRASS),
    );
    for (let i = -3; i <= 3; i++) {
      const p = i * 0.56;
      mesh.push(
        ...post(p, edge, FLOOR + 0.08, railZ + 0.02, 0.022, M.steel),
        ...post(edge, p, FLOOR + 0.08, railZ + 0.02, 0.022, M.steel),
      );
    }
  }

  for (const [cx, cy] of [
    [-HALF + 0.08, -HALF + 0.08],
    [HALF - 0.08, -HALF + 0.08],
    [-HALF + 0.08, HALF - 0.08],
    [HALF - 0.08, HALF - 0.08],
  ] as const) {
    mesh.push(...cornerPylon(cx, cy, frame));
  }

  // Retro atomic operator console perched at the front-center rim (+y)
  mesh.push(
    ...box([-0.24, HALF - 0.16, FLOOR], [0.24, HALF + 0.02, FLOOR + 0.28], SLATE_NAVY),
    ...box([-0.18, HALF - 0.12, FLOOR + 0.28], [0.18, HALF - 0.01, FLOOR + 0.34], BRUSHED_CHROME),
    ...box(
      [-0.12, HALF - 0.08, FLOOR + 0.33],
      [0.12, HALF - 0.02, FLOOR + 0.38],
      frame >= 0 ? PLENUM_GLOW : M.lit,
    ),
  );

  bumperCarPositions(frame, 12, HALF - 0.12).forEach(({ at: [x, y], heading }, k) => {
    const hover = frame < 0 ? FLOOR + 0.014 : FLOOR + 0.055 + 0.024 * ((k + frame) % 2);
    const hullColor = UFO_COLOURS[k % UFO_COLOURS.length]!;
    const riderColor = UFO_COLOURS[(k + 2) % UFO_COLOURS.length]!;
    mesh.push(...ufoSaucer(x, y, hover, heading, hullColor, riderColor, frame, k));
  });

  return mesh;
}

export const model = animatedRide('Flying Saucers', flyingSaucers);
