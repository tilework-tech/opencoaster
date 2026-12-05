import { beam, box, cylinder, quad } from '../../mesh';
import type { Mesh } from '../../mesh';
import { animatedRide } from '../rides/common';
import {
  CAR_COLOURS,
  M,
  dome,
  latticeBay,
  post,
  railSegment,
  sculptedRider,
  steppedPlinth,
  torusRing,
} from './parts';

const BASE_Z = 0.14;
const TOP = 5.32;
const HALF = 0.2;
/** Car floor height through a pneumatic launch: fired up, cresting, falling back and settling. */
const CAR_Z = [1.0, 2.65, 4.35, 4.75, 3.85, 2.25, 0.95, 0.52] as const;
const REST_Z = 0.3;

/** Open 4-chord industrial steel lattice truss tower with internal pneumatic launch cylinders & crown pulleys. */
function launchTower(frame: number): Mesh {
  const out: Mesh = [];
  const corners = [
    [-HALF, -HALF],
    [HALF, -HALF],
    [HALF, HALF],
    [-HALF, HALF],
  ] as const;

  // Four main vertical steel truss chords
  for (const [cx, cy] of corners) {
    out.push(...beam([cx, cy, BASE_Z + 0.1], [cx, cy, TOP], 0.056, M.steel));
  }

  // Dense structural X-bracing & yellow stiffener collars up the entire shaft
  for (let z = BASE_Z + 0.25; z < TOP - 0.3; z += 0.44) {
    out.push(...latticeBay(corners, z, Math.min(TOP, z + 0.44), M.chrome, M.gold, 0.028));
  }

  // Twin internal high-pressure pneumatic launch piston tubes visible inside the open lattice!
  for (const px of [-0.075, 0.075]) {
    out.push(
      ...cylinder(px, 0, BASE_Z + 0.12, TOP - 0.2, 0.048, 0.045, 8, M.copper),
      ...cylinder(px, 0, BASE_Z + 0.12, BASE_Z + 1.4, 0.062, 0.062, 8, M.navy),
    );
  }

  // Heavy industrial crown headframe, 4 corner cable sheave wheels, warning beacons & twin antennas!
  out.push(
    ...box([-0.34, -0.34, TOP - 0.04], [0.34, 0.34, TOP + 0.06], M.darkSteel),
    ...box([-0.28, -0.28, TOP + 0.06], [0.28, 0.28, TOP + 0.26], M.crimson),
    ...box([-0.32, -0.32, TOP + 0.24], [0.32, 0.32, TOP + 0.3], M.gold),
  );
  // 4 visible corner cable sheave pulley wheels at the tower crown
  for (const [cx, cy] of [
    [-0.31, 0],
    [0.31, 0],
    [0, -0.31],
    [0, 0.31],
  ] as const) {
    const plane = cx !== 0 ? 'xz' : 'yz';
    out.push(...torusRing(cx, cy, TOP + 0.16, 0.085, 0.026, 8, plane, M.gold));
  }
  // Crown strobe beacon & twin telemetry lightning antennas (maxZ ~ 6.08 -> 16.2 GH)
  const beaconMat = frame >= 0 && frame % 2 === 1 ? M.redGlow : M.lit;
  out.push(
    ...dome(0, 0, TOP + 0.28, 0.11, 0.09, 3, 8, beaconMat),
    ...cylinder(-0.1, -0.1, TOP + 0.3, TOP + 0.72, 0.024, 0.008, 6, M.chrome),
    ...cylinder(0.1, 0.1, TOP + 0.3, TOP + 0.62, 0.02, 0.008, 6, M.chrome),
    ...dome(-0.1, -0.1, TOP + 0.72, 0.032, 0.032, 3, 6, M.redGlow),
  );

  return out;
}

/**
 * 4-sided launch gondola framing the square lattice tower: 2 seats on each of the 4 sides (8 riders),
 * individual contoured seat shells, bright orange/yellow OTSR harnesses, footrest bars, guide bogies
 * and vertical copper magnetic brake fins!
 */
function fourSidedCarriage(z: number, withRiders: boolean): Mesh {
  const out: Mesh = [
    // Square heavy steel carriage chassis deck wrapping the tower
    ...box([-0.54, -0.54, z], [0.54, 0.54, z + 0.09], M.navy),
    ...box([-0.56, -0.56, z + 0.06], [0.56, 0.56, z + 0.11], M.gold),
    // Corner guide-roller bogie housings clamping onto the 4 steel tower chords
    ...[-0.24, 0.24].flatMap((gx) =>
      [-0.24, 0.24].flatMap((gy) => [
        ...box([gx - 0.075, gy - 0.075, z - 0.12], [gx + 0.075, gy + 0.075, z + 0.42], M.darkSteel),
        ...box([gx - 0.085, gy - 0.085, z + 0.36], [gx + 0.085, gy + 0.085, z + 0.44], M.orange),
      ]),
    ),
    // Vertical magnetic brake fins projecting cleanly beneath all 4 carriage faces
    ...box([-0.44, -0.028, z - 0.22], [-0.28, 0.028, z + 0.02], M.copper),
    ...box([0.28, -0.028, z - 0.22], [0.44, 0.028, z + 0.02], M.copper),
    ...box([-0.028, -0.44, z - 0.22], [0.028, -0.28, z + 0.02], M.copper),
    ...box([-0.028, 0.28, z - 0.22], [0.028, 0.44, z + 0.02], M.copper),
    // Upper structural restraint canopy ring tying the 4 sides together
    ...box([-0.38, -0.38, z + 0.39], [0.38, 0.38, z + 0.45], M.crimson),
  ];

  // 4 faces × 2 seats = 8 outward-facing sculpted seats with OTSR harnesses & riders!
  const faces: ReadonlyArray<{ nx: number; ny: number; tx: number; ty: number; heading: number }> =
    [
      { nx: 1, ny: 0, tx: 0, ty: 1, heading: 0 },
      { nx: 0, ny: 1, tx: -1, ty: 0, heading: Math.PI / 2 },
      { nx: -1, ny: 0, tx: 0, ty: -1, heading: Math.PI },
      { nx: 0, ny: -1, tx: 1, ty: 0, heading: -Math.PI / 2 },
    ];

  let seatIdx = 0;
  for (const f of faces) {
    // Footrest guard bar along each face
    const fx0 = f.nx * 0.56 - f.tx * 0.34;
    const fy0 = f.ny * 0.56 - f.ty * 0.34;
    const fx1 = f.nx * 0.56 + f.tx * 0.34;
    const fy1 = f.ny * 0.56 + f.ty * 0.34;
    out.push(...beam([fx0, fy0, z + 0.04], [fx1, fy1, z + 0.04], 0.026, M.chrome));

    for (const offset of [-0.17, 0.17]) {
      const seatX = f.nx * 0.36 + f.tx * offset;
      const seatY = f.ny * 0.36 + f.ty * offset;
      const riderX = f.nx * 0.45 + f.tx * offset;
      const riderY = f.ny * 0.45 + f.ty * offset;
      const harnessX = f.nx * 0.53 + f.tx * offset;
      const harnessY = f.ny * 0.53 + f.ty * offset;
      const seatMat = seatIdx % 2 === 0 ? M.blue : M.crimson;

      // Sculpted contoured seat shell & high headrest
      out.push(
        ...beam([seatX, seatY, z + 0.1], [seatX, seatY, z + 0.4], 0.11, seatMat),
        ...box(
          [seatX - 0.045, seatY - 0.045, z + 0.37],
          [seatX + 0.045, seatY + 0.045, z + 0.44],
          M.darkSteel,
        ),
      );

      if (withRiders) {
        out.push(
          ...sculptedRider(
            riderX,
            riderY,
            z + 0.1,
            f.heading,
            CAR_COLOURS[(seatIdx * 2 + 1) % CAR_COLOURS.length]!,
            seatIdx % 2 === 0 ? M.darkWood : M.chestnut,
          ),
        );
      }

      // Bright yellow/orange Over-The-Shoulder Restraint (OTSR) harness bars!
      for (const side of [-1, 1]) {
        const ox = f.tx * side * 0.048;
        const oy = f.ty * side * 0.048;
        out.push(
          ...beam(
            [seatX + ox, seatY + oy, z + 0.39],
            [harnessX + ox, harnessY + oy, z + 0.23],
            0.024,
            M.yellow,
          ),
        );
      }
      out.push(
        ...beam(
          [harnessX - f.tx * 0.05, harnessY - f.ty * 0.05, z + 0.23],
          [harnessX + f.tx * 0.05, harnessY + f.ty * 0.05, z + 0.23],
          0.026,
          M.orange,
        ),
      );
      seatIdx++;
    }
  }
  return out;
}

/** Launched Freefall, 3 x 3: open steel lattice tower, pneumatic base tanks, station canopy, crown pulleys & 4-sided carriage. */
export function launchedFreefall(frame: number): Mesh {
  const mesh: Mesh = [
    // Stepped industrial launchpad plaza with hazard edging
    ...steppedPlinth(2.76, 2.76, BASE_Z, M.stoneDark, M.asphalt, M.gold),
    // Octagonal reinforced concrete launch pad base beneath the tower
    ...cylinder(0, 0, BASE_Z, BASE_Z + 0.1, 0.84, 0.78, 8, M.steel),
    ...cylinder(0, 0, BASE_Z + 0.08, BASE_Z + 0.11, 0.82, 0.8, 8, M.yellow, { capTop: false }),
    ...launchTower(frame),
  ];

  // Four heavy sloped diagonal steel buttress A-frame anchor legs & concrete thrust blocks
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      mesh.push(
        ...box(
          [sx * 0.88 - 0.11, sy * 0.88 - 0.11, BASE_Z],
          [sx * 0.88 + 0.11, sy * 0.88 + 0.11, BASE_Z + 0.16],
          M.stone,
        ),
        ...beam([sx * 0.88, sy * 0.88, BASE_Z + 0.12], [sx * HALF, sy * HALF, 0.88], 0.095, M.blue),
        ...beam([sx * 0.62, sy * 0.62, BASE_Z + 0.1], [sx * HALF, sy * HALF, 0.52], 0.045, M.gold),
      );
    }
  }

  // Twin industrial compressed-air launch receiver tanks & manifold piping (-x, -y flank)
  for (const oy of [-1.05, -0.78]) {
    mesh.push(
      ...beam([-1.18, oy, BASE_Z + 0.14], [-0.62, oy, BASE_Z + 0.14], 0.17, M.orange),
      ...beam([-1.2, oy, BASE_Z + 0.14], [-1.12, oy, BASE_Z + 0.14], 0.19, M.darkSteel),
      ...beam([-0.68, oy, BASE_Z + 0.14], [-0.6, oy, BASE_Z + 0.14], 0.19, M.darkSteel),
      ...beam([-0.62, oy, BASE_Z + 0.14], [-0.18, oy * 0.2, BASE_Z + 0.2], 0.04, M.copper),
    );
  }

  // Perimeter safety guardrails + operator control kiosk + industrial steel boarding canopy on +y!
  mesh.push(
    ...railSegment([-1.24, -1.24, BASE_Z], [1.24, -1.24, BASE_Z], 0.22, 4, M.steel, M.yellow),
    ...railSegment([1.24, -1.24, BASE_Z], [1.24, 0.56, BASE_Z], 0.22, 3, M.steel, M.yellow),
    ...railSegment([-1.24, -0.5, BASE_Z], [-1.24, 0.56, BASE_Z], 0.22, 2, M.steel, M.yellow),
    // Operator control booth (+x, +y)
    ...box([0.74, 0.7, BASE_Z], [1.22, 1.2, BASE_Z + 0.26], M.darkSteel),
    ...box([0.78, 0.74, BASE_Z + 0.26], [1.18, 1.16, BASE_Z + 0.52], M.glass),
    ...box([0.72, 0.68, BASE_Z + 0.52], [1.24, 1.22, BASE_Z + 0.6], M.blue),
    ...box([0.72, 0.68, BASE_Z + 0.59], [1.24, 1.22, BASE_Z + 0.63], M.yellow),
    // Industrial ribbed steel boarding canopy sheltering the +y entrance queue
    ...post(-1.12, 1.22, BASE_Z, BASE_Z + 0.66, 0.036, M.steel),
    ...post(-0.24, 1.22, BASE_Z, BASE_Z + 0.66, 0.036, M.steel),
    ...post(-1.12, 0.86, BASE_Z, BASE_Z + 0.74, 0.034, M.steel),
    ...post(-0.24, 0.86, BASE_Z, BASE_Z + 0.74, 0.034, M.steel),
  );
  for (let i = 0; i < 5; i++) {
    const x0 = -1.2 + (i / 5) * 1.06;
    const x1 = -1.2 + ((i + 1) / 5) * 1.06;
    mesh.push(
      ...quad(
        [
          [x0, 0.82, BASE_Z + 0.76],
          [x1, 0.82, BASE_Z + 0.76],
          [x1, 1.28, BASE_Z + 0.62],
          [x0, 1.28, BASE_Z + 0.62],
        ],
        i % 2 === 0 ? M.blue : M.chrome,
      ),
    );
  }
  mesh.push(...beam([-1.2, 1.28, BASE_Z + 0.62], [-0.14, 1.28, BASE_Z + 0.62], 0.038, M.yellow));

  // 4-sided launch carriage with visible OTSR restraints & brake fins!
  const z = frame < 0 ? REST_Z : CAR_Z[frame]!;
  mesh.push(...fourSidedCarriage(z, frame >= 0));

  return mesh;
}

export const model = animatedRide('Launched Freefall', launchedFreefall);
