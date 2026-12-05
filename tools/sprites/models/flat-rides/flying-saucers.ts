import { beam, box, cylinder, polygon } from '../../mesh';
import type { Material, Mesh } from '../../mesh';
import { animatedRide } from '../rides/common';
import { bumperCarPositions } from './bumper-cars';
import {
  CAR_COLOURS,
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

/** Sculpted retro-futuristic domed UFO bumper saucer with rubber ring, hover glow, cockpit glass & rider. */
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
    // Glowing cyan air-cushion hover halo under the skirt when operating
    ...(frame >= 0 ? cylinder(x, y, FLOOR + 0.015, hoverZ + 0.01, 0.21, 0.19, 12, M.cyanGlow) : []),
    // Thick black wrap-around rubber bumper tire ring
    ...cylinder(x, y, hoverZ, hoverZ + 0.048, 0.255, 0.262, 14, M.gloom, { capBottom: true }),
    // Gleaming brushed-chrome lower saucer flange
    ...cylinder(x, y, hoverZ + 0.046, hoverZ + 0.074, 0.262, 0.238, 14, M.chrome),
    // Sculpted colorful upper domed saucer hull
    ...cylinder(x, y, hoverZ + 0.072, hoverZ + 0.125, 0.235, 0.145, 14, hullColor),
    // Cockpit rim collar
    ...cylinder(x, y, hoverZ + 0.12, hoverZ + 0.142, 0.15, 0.135, 12, M.chrome),
    // Recessed cockpit bowl & seated rider inside
    ...cylinder(x, y, hoverZ + 0.135, hoverZ + 0.152, 0.125, 0.12, 12, M.darkSteel),
  ];

  // Perimeter glowing alien porthole lights around the saucer flange
  for (let lamp = 0; lamp < 6; lamp++) {
    const a = (lamp / 6) * TAU + index * 0.55;
    const lx = x + Math.cos(a) * 0.205;
    const ly = y + Math.sin(a) * 0.205;
    const lit = frame >= 0 && (lamp + frame + index) % 2 === 0;
    out.push(
      ...box(
        [lx - 0.02, ly - 0.02, hoverZ + 0.088],
        [lx + 0.02, ly + 0.02, hoverZ + 0.118],
        lit ? M.lit : M.cyanGlow,
      ),
    );
  }

  if (frame >= 0) {
    out.push(...sculptedRider(x, y, hoverZ + 0.095, heading, riderColor, M.darkWood));
    // Retro curved half-bubble glass cockpit windshield dome behind/around rider
    out.push(
      ...cylinder(x, y, hoverZ + 0.14, hoverZ + 0.205, 0.132, 0.105, 10, M.glass, {
        capTop: false,
      }),
      ...cylinder(x, y, hoverZ + 0.2, hoverZ + 0.215, 0.108, 0.102, 10, M.foam, { capTop: false }),
    );
  } else {
    // Closed translucent glass cockpit canopy dome when idle
    out.push(
      ...dome(x, y, hoverZ + 0.14, 0.128, 0.115, 4, 12, M.glass),
      ...dome(x, y, hoverZ + 0.22, 0.06, 0.04, 2, 8, M.foam),
    );
  }

  return out;
}

/** Sleek retro-futuristic atomic corner canopy pylon (strictly <= 0.72 so total height fits 0.5..2 GH!). */
function cornerPylon(cx: number, cy: number, frame: number): Mesh {
  const sx = Math.sign(cx);
  const sy = Math.sign(cy);
  const tipX = cx - sx * 0.26;
  const tipY = cy - sy * 0.26;
  const finX = cx - sx * 0.08;
  const finY = cy - sy * 0.08;

  return [
    // Heavy steel pylon pedestal base
    ...box([cx - 0.14, cy - 0.14, FLOOR], [cx + 0.14, cy + 0.14, FLOOR + 0.12], M.navy),
    // Swept-back metallic atomic tower boom leaning gracefully over the arena
    ...beam([cx, cy, FLOOR + 0.1], [tipX, tipY, PYLON_TOP - 0.06], 0.085, M.chrome),
    // Secondary aerodynamic fin strut & teal accent plate
    ...beam(
      [finX, finY, FLOOR + 0.1],
      [tipX + sx * 0.05, tipY + sy * 0.05, PYLON_TOP - 0.16],
      0.048,
      M.navy,
    ),
    ...polygon(
      [
        [cx, cy, FLOOR + 0.14],
        [cx, cy, FLOOR + 0.44],
        [tipX, tipY, PYLON_TOP - 0.08],
      ],
      M.teal,
    ),
    // Futuristic flying-wing corner canopy fin & glowing beacon orb at top
    ...box(
      [tipX - 0.14, tipY - 0.14, PYLON_TOP - 0.08],
      [tipX + 0.14, tipY + 0.14, PYLON_TOP - 0.03],
      M.navy,
    ),
    ...dome(tipX, tipY, PYLON_TOP - 0.04, 0.062, 0.052, 3, 8, frame >= 0 ? M.cyanGlow : M.lit),
  ];
}

/** Flying Saucers, 4 x 4: retro-futuristic air-cushion arena with glowing metallic rim, checkered floor, pylons & domed UFOs. */
export function flyingSaucers(frame: number): Mesh {
  const mesh: Mesh = [
    // Stepped metallic spaceport platform
    ...steppedPlinth(3.94, 3.94, FLOOR, M.darkSteel, M.steel),
    // Crisp 8x8 checkered retro-futuristic metallic air-cushion floor panels
    ...checkeredFloor(3.64, 3.64, FLOOR, 8, 8, M.asphalt, M.steel, 0.014),
  ];

  // Concentric hollow glowing cyan/teal air-cushion plenum rings (leaving checkered panels fully visible!)
  for (const [radius, ringMat] of [
    [0.58, M.cyanGlow],
    [1.14, M.teal],
    [1.62, M.cyanGlow],
  ] as const) {
    mesh.push(...torusRing(0, 0, FLOOR + 0.018, radius, 0.042, 28, 'xy', ringMat));
  }
  mesh.push(
    ...cylinder(0, 0, FLOOR + 0.018, FLOOR + 0.032, 0.28, 0.26, 12, M.steel),
    ...cylinder(
      0,
      0,
      FLOOR + 0.032,
      FLOOR + 0.038,
      0.16,
      0.16,
      12,
      frame >= 0 ? M.cyanGlow : M.navy,
    ),
  );

  // Glowing metallic perimeter rim (cushioned rubber inner wall, brushed steel curb, neon cyan light strip & safety rail)
  for (const side of [-1, 1]) {
    const edge = side * (HALF - 0.04);
    const inner = side * (HALF - 0.1);
    const railZ = FLOOR + 0.22;
    mesh.push(
      // Inner rubber bumper wall + outer brushed-steel armored rim
      ...box(
        [-HALF + 0.04, Math.min(edge, inner), FLOOR],
        [HALF - 0.04, Math.max(edge, inner), FLOOR + 0.13],
        M.gloom,
      ),
      ...box(
        [Math.min(edge, inner), -HALF + 0.04, FLOOR],
        [Math.max(edge, inner), HALF - 0.04, FLOOR + 0.13],
        M.gloom,
      ),
      ...beam(
        [-HALF + 0.04, edge, FLOOR + 0.14],
        [HALF - 0.04, edge, FLOOR + 0.14],
        0.056,
        M.chrome,
      ),
      ...beam(
        [edge, -HALF + 0.04, FLOOR + 0.14],
        [edge, HALF - 0.04, FLOOR + 0.14],
        0.056,
        M.chrome,
      ),
      // Glowing cyan neon rim accent strip running cleanly around the whole arena!
      ...beam(
        [-HALF + 0.1, edge + side * 0.022, FLOOR + 0.155],
        [HALF - 0.1, edge + side * 0.022, FLOOR + 0.155],
        0.026,
        frame >= 0 ? M.cyanGlow : M.teal,
      ),
      ...beam(
        [edge + side * 0.022, -HALF + 0.1, FLOOR + 0.155],
        [edge + side * 0.022, HALF - 0.1, FLOOR + 0.155],
        0.026,
        frame >= 0 ? M.cyanGlow : M.teal,
      ),
      // Upper sleek chrome tubular perimeter guardrail
      ...beam([-HALF + 0.06, edge, railZ], [HALF - 0.06, edge, railZ], 0.026, M.yellow),
      ...beam([edge, -HALF + 0.06, railZ], [edge, HALF - 0.06, railZ], 0.026, M.yellow),
    );
    for (let i = -3; i <= 3; i++) {
      const p = i * 0.56;
      mesh.push(
        ...post(p, edge, FLOOR + 0.08, railZ + 0.02, 0.022, M.steel),
        ...post(edge, p, FLOOR + 0.08, railZ + 0.02, 0.022, M.steel),
      );
    }
  }

  // Four dramatic swept-back retro-futuristic corner canopy pylons + glowing tension cables between corners
  const pylonCorners: ReadonlyArray<readonly [number, number]> = [
    [-HALF + 0.08, -HALF + 0.08],
    [HALF - 0.08, -HALF + 0.08],
    [-HALF + 0.08, HALF - 0.08],
    [HALF - 0.08, HALF - 0.08],
  ];
  for (const [cx, cy] of pylonCorners) {
    mesh.push(...cornerPylon(cx, cy, frame));
  }

  // Retro atomic operator console perched at the front-center rim (+y)
  mesh.push(
    ...box([-0.24, HALF - 0.16, FLOOR], [0.24, HALF + 0.02, FLOOR + 0.28], M.navy),
    ...box([-0.18, HALF - 0.12, FLOOR + 0.28], [0.18, HALF - 0.01, FLOOR + 0.34], M.chrome),
    ...box(
      [-0.12, HALF - 0.08, FLOOR + 0.33],
      [0.12, HALF - 0.02, FLOOR + 0.38],
      frame >= 0 ? M.cyanGlow : M.lit,
    ),
  );

  // 12 sculpted hovering domed UFO bumper saucers with riders!
  bumperCarPositions(frame, 12, HALF - 0.12).forEach(({ at: [x, y], heading }, k) => {
    const hover = frame < 0 ? FLOOR + 0.014 : FLOOR + 0.055 + 0.024 * ((k + frame) % 2);
    const hullColor = CAR_COLOURS[k % CAR_COLOURS.length]!;
    const riderColor = CAR_COLOURS[(k + 2) % CAR_COLOURS.length]!;
    mesh.push(...ufoSaucer(x, y, hover, heading, hullColor, riderColor, frame, k));
  });

  return mesh;
}

export const model = animatedRide('Flying Saucers', flyingSaucers);
