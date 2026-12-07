import {
  beam,
  box,
  cylinder,
  loft,
  material,
  PHYSICAL_Z,
  polygon,
  quad,
  rotateX,
  rotateY,
} from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import { animatedRide } from '../rides/common';
import { M, TAU, dome, post, railSegment, steppedPlinth } from './parts';

const BASE_Z = 0.09;
const PEDESTAL_TOP = 0.28;
const PIVOT_Z = 0.68;

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

/** Weathered aerospace tarmac deck with subtle expansion joints & oil speckles. */
const BAY_TARMAC: Material = material(ramp('asphalt'), {
  finish: 'masonry',
  rgbShader: ([x, y]) => {
    const seam = Math.abs(((x + 2) * 2.5) % 1) < 0.05 || Math.abs(((y + 2) * 2.5) % 1) < 0.05;
    const grit = (hash2(Math.floor(x * 46), Math.floor(y * 46), 19) - 0.5) * 18;
    const d = (seam ? -22 : 0) + grit;
    return [clampByte(76 + d), clampByte(82 + d), clampByte(92 + d)];
  },
});

/** Riveted aerospace satin-aluminum capsule fuselage hull panels (replaces glaring white plastic). */
const AERO_ALUMINUM: Material = material(ramp('white'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const panelY = Math.abs(((y + 1) * 6) % 1) < 0.07;
    const panelZ = Math.abs(((z / PHYSICAL_Z) * 8) % 1) < 0.07;
    const brush = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 29) - 0.5) * 14;
    const d = (panelY || panelZ ? -22 : 0) + brush;
    return [clampByte(178 + d), clampByte(182 + d), clampByte(188 + d)];
  },
});

const AERO_TITANIUM: Material = material(ramp('steel'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const seam = Math.abs(((y + 1) * 5) % 1) < 0.08 ? -18 : 0;
    const brush = (hash2(Math.floor((x + y) * 42), Math.floor(z * 42), 31) - 0.5) * 16;
    const d = seam + brush;
    return [clampByte(132 + d), clampByte(140 + d), clampByte(152 + d)];
  },
});

const GRATED_STEEL: Material = material(ramp('steel'), {
  finish: 'metal',
  rgbShader: ([x, y]) => {
    const grid = (Math.floor(x * 24) + Math.floor(y * 24)) & 1;
    const d = grid ? 12 : -18;
    return [clampByte(92 + d), clampByte(100 + d), clampByte(112 + d)];
  },
});

const SLATE_NAVY: Material = material(ramp('blue'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const g = (hash2(Math.floor((x + y) * 42), Math.floor(z * 42), 37) - 0.5) * 14;
    return [clampByte(42 + g * 0.7), clampByte(64 + g * 0.9), clampByte(98 + g)];
  },
});

const BURNT_ORANGE: Material = material(ramp('orange'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const g = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 41) - 0.5) * 14;
    return [clampByte(188 + g), clampByte(102 + g * 0.8), clampByte(44 + g * 0.6)];
  },
});

const VISOR_GLASS: Material = material(ramp('glass'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const diag = ((x + y) * 5 + (z / PHYSICAL_Z) * 5) % 1;
    const p = diag < 0 ? diag + 1 : diag;
    const glint = p > 0.2 && p < 0.34 ? 66 : 0;
    return [clampByte(28 + glint), clampByte(48 + glint), clampByte(74 + glint * 1.15)];
  },
});

const THRUSTER_TEAL: Material = material(ramp('signal'), {
  finish: 'glass',
  rgbShader: ([x, , z]) => {
    const glow = Math.sin(x * 24 + z * 24) * 12;
    return [clampByte(68 + glow * 0.6), clampByte(162 + glow), clampByte(174 + glow)];
  },
});

const HAZARD_YELLOW: Material = material(ramp('yellow'), {
  finish: 'metal',
  rgbShader: ([x, y]) => {
    const stripe = ((x + y) * 6) % 1;
    const dark = (stripe < 0 ? stripe + 1 : stripe) < 0.35;
    return dark ? [56, 60, 68] : [196, 158, 56];
  },
});

/** Pod pitch and roll, in radians, through one high-energy simulator programme. */
const POSES: ReadonlyArray<readonly [pitch: number, roll: number]> = [
  [0.14, 0.02],
  [0.22, 0.12],
  [0.06, 0.2],
  [-0.16, 0.1],
  [-0.22, -0.12],
  [-0.06, -0.2],
  [0.18, -0.14],
  [0.08, 0.15],
];

/** Sculpted aerospace satin-aluminum capsule fuselage with ribbed hull plates, dark visor, winglets & thrusters. */
function sciFiCapsule(frame: number): Mesh {
  const out: Mesh = [];
  const zMid = PIVOT_Z + 0.34;

  const stations: ReadonlyArray<{ y: number; rx: number; zBot: number; zTop: number }> = [
    { y: -0.56, rx: 0.34, zBot: PIVOT_Z + 0.08, zTop: PIVOT_Z + 0.56 },
    { y: -0.34, rx: 0.52, zBot: PIVOT_Z + 0.01, zTop: PIVOT_Z + 0.66 },
    { y: 0.08, rx: 0.54, zBot: PIVOT_Z, zTop: PIVOT_Z + 0.68 },
    { y: 0.38, rx: 0.44, zBot: PIVOT_Z + 0.04, zTop: PIVOT_Z + 0.56 },
    { y: 0.58, rx: 0.24, zBot: PIVOT_Z + 0.12, zTop: PIVOT_Z + 0.38 },
  ];

  const ringOf = (s: { y: number; rx: number; zBot: number; zTop: number }): Vec3[] => {
    const h = s.zTop - s.zBot;
    return [
      [-s.rx * 0.62, s.y, s.zBot],
      [s.rx * 0.62, s.y, s.zBot],
      [s.rx, s.y, s.zBot + h * 0.32],
      [s.rx * 0.94, s.y, s.zBot + h * 0.72],
      [s.rx * 0.54, s.y, s.zTop],
      [-s.rx * 0.54, s.y, s.zTop],
      [-s.rx * 0.94, s.y, s.zBot + h * 0.72],
      [-s.rx, s.y, s.zBot + h * 0.32],
      [-s.rx * 0.62, s.y, s.zBot],
    ];
  };

  for (let i = 0; i + 1 < stations.length; i++) {
    const secA = ringOf(stations[i]!);
    const secB = ringOf(stations[i + 1]!);
    const hullMat = i === 1 || i === 2 ? AERO_ALUMINUM : AERO_TITANIUM;
    out.push(...loft(secA, secB, hullMat));
  }
  const noseRing = ringOf(stations.at(-1)!).slice(0, -1);
  const rearRing = ringOf(stations[0]!).slice(0, -1);
  out.push(...polygon(noseRing, SLATE_NAVY), ...polygon(rearRing, M.darkSteel));

  // Ribbed aerospace hull armor frames wrapping over the mid-fuselage spine & flanks
  for (const ry of [-0.26, -0.06, 0.14]) {
    out.push(
      ...box(
        [-0.555, ry - 0.045, PIVOT_Z + 0.14],
        [0.555, ry + 0.045, PIVOT_Z + 0.54],
        AERO_TITANIUM,
      ),
      ...box([-0.34, ry - 0.05, PIVOT_Z + 0.64], [0.34, ry + 0.05, PIVOT_Z + 0.72], SLATE_NAVY),
    );
  }

  for (const side of [-1, 1]) {
    out.push(
      ...box(
        [side * 0.51, -0.34, PIVOT_Z + 0.22],
        [side * 0.565, 0.34, PIVOT_Z + 0.34],
        SLATE_NAVY,
      ),
      ...box(
        [side * 0.52, -0.32, PIVOT_Z + 0.36],
        [side * 0.59, -0.02, PIVOT_Z + 0.5],
        M.darkSteel,
      ),
      ...box(
        [side * 0.57, -0.28, PIVOT_Z + 0.4],
        [side * 0.6, -0.06, PIVOT_Z + 0.47],
        THRUSTER_TEAL,
      ),
      ...quad(
        [
          [side * 0.5, -0.36, PIVOT_Z + 0.18],
          [side * 0.76, -0.46, PIVOT_Z + 0.14],
          [side * 0.72, -0.14, PIVOT_Z + 0.22],
          [side * 0.5, -0.06, PIVOT_Z + 0.24],
        ],
        SLATE_NAVY,
      ),
      ...beam(
        [side * 0.76, -0.46, PIVOT_Z + 0.14],
        [side * 0.72, -0.14, PIVOT_Z + 0.22],
        0.032,
        BURNT_ORANGE,
      ),
    );
  }

  // Deep reflective wrap-around aerospace cockpit canopy visor & landing headlights
  out.push(
    ...quad(
      [
        [-0.36, 0.39, PIVOT_Z + 0.54],
        [0.36, 0.39, PIVOT_Z + 0.54],
        [0.24, 0.57, PIVOT_Z + 0.37],
        [-0.24, 0.57, PIVOT_Z + 0.37],
      ],
      VISOR_GLASS,
    ),
    ...box([-0.24, 0.55, PIVOT_Z + 0.16], [0.24, 0.62, PIVOT_Z + 0.26], BURNT_ORANGE),
    ...box([-0.28, 0.49, PIVOT_Z + 0.22], [-0.18, 0.59, PIVOT_Z + 0.3], M.lit),
    ...box([0.18, 0.49, PIVOT_Z + 0.22], [0.28, 0.59, PIVOT_Z + 0.3], M.lit),
  );

  // Dorsal fin, telemetry spine & warm pulsing navigation beacons
  const beaconMat = frame >= 0 && frame % 2 === 0 ? M.redGlow : M.warmGlow;
  out.push(
    ...box([-0.14, -0.34, PIVOT_Z + 0.67], [0.14, 0.2, PIVOT_Z + 0.77], AERO_TITANIUM),
    ...polygon(
      [
        [-0.025, -0.48, PIVOT_Z + 0.62],
        [-0.025, -0.14, PIVOT_Z + 0.76],
        [-0.025, -0.42, PIVOT_Z + 0.9],
      ],
      BURNT_ORANGE,
    ),
    ...polygon(
      [
        [0.025, -0.48, PIVOT_Z + 0.62],
        [0.025, -0.14, PIVOT_Z + 0.76],
        [0.025, -0.42, PIVOT_Z + 0.9],
      ],
      BURNT_ORANGE,
    ),
    ...beam([0, -0.42, PIVOT_Z + 0.9], [0, -0.14, PIVOT_Z + 0.76], 0.036, SLATE_NAVY),
    ...dome(0, 0.12, PIVOT_Z + 0.76, 0.065, 0.065, 3, 8, beaconMat),
    ...dome(
      0,
      -0.42,
      PIVOT_Z + 0.89,
      0.045,
      0.045,
      3,
      6,
      frame >= 0 ? THRUSTER_TEAL : AERO_ALUMINUM,
    ),
  );

  // Twin recessed rear thruster nozzles with glowing plasma cores
  for (const tx of [-0.19, 0.19]) {
    out.push(
      ...box([tx - 0.12, -0.62, zMid - 0.12], [tx + 0.12, -0.52, zMid + 0.12], M.darkSteel),
      ...box(
        [tx - 0.085, -0.64, zMid - 0.085],
        [tx + 0.085, -0.59, zMid + 0.085],
        frame >= 0 ? THRUSTER_TEAL : VISOR_GLASS,
      ),
    );
  }
  out.push(...box([-0.4, -0.34, PIVOT_Z - 0.05], [0.4, 0.34, PIVOT_Z + 0.02], M.darkSteel));
  return out;
}

/** Motion Simulator, 2 x 2: riveted aerospace satin-aluminum 6-DOF simulator bay with hydraulic actuators & grated gangway. */
export function motionSimulator(frame: number): Mesh {
  const mesh: Mesh = [
    ...steppedPlinth(1.94, 1.94, BASE_Z, M.darkSteel, BAY_TARMAC, HAZARD_YELLOW),
    ...cylinder(0, 0, BASE_Z, BASE_Z + 0.08, 0.62, 0.56, 8, AERO_TITANIUM),
    ...cylinder(0, 0, BASE_Z + 0.08, PEDESTAL_TOP, 0.34, 0.28, 8, M.darkSteel),
  ];

  for (const ty of [-0.54, -0.32]) {
    mesh.push(
      ...cylinder(-0.72, ty, BASE_Z, BASE_Z + 0.32, 0.09, 0.09, 8, BURNT_ORANGE),
      ...dome(-0.72, ty, BASE_Z + 0.32, 0.09, 0.05, 3, 8, AERO_TITANIUM),
      ...beam([-0.66, ty, BASE_Z + 0.12], [-0.32, ty * 0.5, BASE_Z + 0.16], 0.028, M.darkSteel),
    );
  }

  mesh.push(
    ...railSegment([-0.86, 0.86, BASE_Z], [-0.24, 0.86, BASE_Z], 0.22, 2, AERO_TITANIUM, M.gold),
    ...railSegment([-0.86, 0.86, BASE_Z], [-0.86, 0.16, BASE_Z], 0.22, 2, AERO_TITANIUM, M.gold),
  );

  // Grated steel boarding gangway & stairs on +x
  mesh.push(
    ...box([0.58, -0.32, 0.34], [0.92, 0.32, 0.4], GRATED_STEEL),
    ...post(0.62, -0.28, BASE_Z, 0.35, 0.032, M.darkSteel),
    ...post(0.62, 0.28, BASE_Z, 0.35, 0.032, M.darkSteel),
    ...post(0.88, -0.28, BASE_Z, 0.35, 0.032, M.darkSteel),
    ...post(0.88, 0.28, BASE_Z, 0.35, 0.032, M.darkSteel),
    ...box([0.62, 0.32, BASE_Z], [0.9, 0.46, 0.32], M.darkSteel),
    ...box([0.62, 0.46, BASE_Z], [0.9, 0.62, 0.24], GRATED_STEEL),
    ...box([0.62, 0.62, BASE_Z], [0.9, 0.78, 0.16], M.darkSteel),
    ...railSegment([0.9, -0.3, 0.4], [0.9, 0.3, 0.4], 0.24, 2, AERO_TITANIUM, M.gold),
    ...railSegment([0.6, -0.3, 0.4], [0.9, -0.3, 0.4], 0.24, 1, AERO_TITANIUM, M.gold),
    ...beam([0.9, 0.3, 0.64], [0.9, 0.78, BASE_Z + 0.24], 0.024, M.gold),
    ...post(0.6, 0.32, 0.4, 0.68, 0.022, AERO_TITANIUM),
    ...box([0.57, 0.29, 0.67], [0.63, 0.35, 0.73], frame >= 0 ? THRUSTER_TEAL : M.warmGlow),
  );

  const [pitch, roll] = frame < 0 ? [0, 0] : POSES[frame]!;
  mesh.push(...rotateY(rotateX(sciFiCapsule(frame), roll, 0, PIVOT_Z), pitch, 0, PIVOT_Z));

  for (let i = 0; i < 6; i++) {
    const aBase = (i / 6) * TAU + (i % 2 === 0 ? -0.18 : 0.18);
    const aTop = (i / 6) * TAU + (i % 2 === 0 ? 0.12 : -0.12);
    const bx = Math.cos(aBase) * 0.48;
    const by = Math.sin(aBase) * 0.48;
    const tx0 = Math.cos(aTop) * 0.34;
    const ty0 = Math.sin(aTop) * 0.32;
    const lift = frame < 0 ? 0 : tx0 * Math.sin(pitch) - ty0 * Math.sin(roll);
    const topZ = PIVOT_Z - 0.02 + lift;
    const midX = bx + (tx0 - bx) * 0.56;
    const midY = by + (ty0 - by) * 0.56;
    const midZ = BASE_Z + 0.08 + (topZ - (BASE_Z + 0.08)) * 0.56;
    mesh.push(
      ...box(
        [bx - 0.04, by - 0.04, BASE_Z + 0.04],
        [bx + 0.04, by + 0.04, BASE_Z + 0.12],
        M.darkSteel,
      ),
      ...beam([bx, by, BASE_Z + 0.08], [midX, midY, midZ], 0.072, BURNT_ORANGE),
      ...beam([midX, midY, midZ], [tx0, ty0, topZ], 0.04, AERO_ALUMINUM),
    );
  }

  return mesh;
}

export const model = animatedRide('Motion Simulator', motionSimulator);
