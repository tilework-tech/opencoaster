import { PHYSICAL_Z, beam, box, cylinder, quad, translateMesh } from '../../mesh';
import type { Mesh } from '../../mesh';
import { animatedRide } from '../rides/common';
import {
  ARCH,
  M,
  VINTAGE_CAR_COLOURS,
  dome,
  latticeBay,
  post,
  railSegment,
  sculptedRider,
  steppedPlinth,
  torusRing,
} from './parts';

const BASE_Z = 0.14;
const LEVEL_Z = 1 / PHYSICAL_Z;
const TOP = 5.32;
const HALF = 0.2;
/** Car floor height through a pneumatic launch: fired up, cresting, falling back and settling. */
const CAR_Z = [1.0, 2.65, 4.35, 4.75, 3.85, 2.25, 0.95, 0.52] as const;
const REST_Z = 0.3;

const CORNERS = [
  [-HALF, -HALF],
  [HALF, -HALF],
  [HALF, HALF],
  [-HALF, HALF],
] as const;

/** Repeatable one-level open 4-chord riveted steel lattice truss shaft with internal copper pneumatic cylinders. */
export function launchedFreefallShaftSection(): Mesh {
  const out: Mesh = [];
  for (const [cx, cy] of CORNERS) {
    out.push(...beam([cx, cy, 0], [cx, cy, LEVEL_Z], 0.056, ARCH.gunmetal));
  }
  out.push(
    ...latticeBay(CORNERS, 0.015, LEVEL_Z - 0.015, ARCH.steelPlate, ARCH.antiqueBrass, 0.026),
  );
  for (const px of [-0.075, 0.075]) {
    out.push(...cylinder(px, 0, 0, LEVEL_Z, 0.048, 0.048, 8, ARCH.copper));
  }
  return out;
}

/** Heavy industrial riveted steel crown headframe, 4 cable sheave pulleys, strobe beacon & twin antennas. */
export function launchedFreefallTop(frame: number): Mesh {
  const out: Mesh = [
    ...box([-0.34, -0.34, -0.04], [0.34, 0.34, 0.06], ARCH.gunmetal),
    ...box([-0.28, -0.28, 0.06], [0.28, 0.28, 0.26], ARCH.burgundy),
    ...box([-0.32, -0.32, 0.24], [0.32, 0.32, 0.295], ARCH.steelPlate),
    ...box([-0.33, -0.33, 0.275], [0.33, 0.33, 0.302], ARCH.antiqueBrass),
  ];
  for (const [cx, cy] of [
    [-0.31, 0],
    [0.31, 0],
    [0, -0.31],
    [0, 0.31],
  ] as const) {
    const plane = cx !== 0 ? 'xz' : 'yz';
    out.push(...torusRing(cx, cy, 0.16, 0.085, 0.026, 8, plane, ARCH.antiqueBrass));
  }
  const beaconMat = frame === 1 ? M.redGlow : frame === 2 ? M.lit : M.warmGlow;
  out.push(
    ...dome(0, 0, 0.295, 0.105, 0.085, 3, 8, beaconMat),
    ...cylinder(-0.1, -0.1, 0.3, 0.72, 0.024, 0.008, 6, ARCH.chrome),
    ...cylinder(0.1, 0.1, 0.3, 0.62, 0.02, 0.008, 6, ARCH.chrome),
    ...dome(-0.1, -0.1, 0.72, 0.03, 0.03, 3, 6, frame === 1 ? M.lit : M.redGlow),
  );
  return out;
}

/**
 * 4-sided launch gondola framing the square lattice tower (local origin at carriage floor z = 0):
 * 2 seats on each of the 4 sides (8 riders), contoured vintage shells, OTSR harnesses,
 * footrest bars, guide bogies and vertical copper magnetic brake fins.
 */
export function launchedFreefallCarriage(withRiders: boolean): Mesh {
  const z = 0;
  const out: Mesh = [
    ...box([-0.54, -0.54, z], [0.54, 0.54, z + 0.09], ARCH.navy),
    ...box([-0.56, -0.56, z + 0.06], [0.56, 0.56, z + 0.105], ARCH.antiqueBrass),
    ...[-0.24, 0.24].flatMap((gx) =>
      [-0.24, 0.24].flatMap((gy) => [
        ...box(
          [gx - 0.075, gy - 0.075, z - 0.12],
          [gx + 0.075, gy + 0.075, z + 0.42],
          ARCH.gunmetal,
        ),
        ...box([gx - 0.085, gy - 0.085, z + 0.36], [gx + 0.085, gy + 0.085, z + 0.44], ARCH.copper),
      ]),
    ),
    ...box([-0.44, -0.028, z - 0.22], [-0.28, 0.028, z + 0.02], ARCH.copper),
    ...box([0.28, -0.028, z - 0.22], [0.44, 0.028, z + 0.02], ARCH.copper),
    ...box([-0.028, -0.44, z - 0.22], [0.028, -0.28, z + 0.02], ARCH.copper),
    ...box([-0.028, 0.28, z - 0.22], [0.028, 0.44, z + 0.02], ARCH.copper),
    ...box([-0.38, -0.38, z + 0.39], [0.38, 0.38, z + 0.45], ARCH.burgundy),
  ];

  const faces: ReadonlyArray<{ nx: number; ny: number; tx: number; ty: number; heading: number }> =
    [
      { nx: 1, ny: 0, tx: 0, ty: 1, heading: 0 },
      { nx: 0, ny: 1, tx: -1, ty: 0, heading: Math.PI / 2 },
      { nx: -1, ny: 0, tx: 0, ty: -1, heading: Math.PI },
      { nx: 0, ny: -1, tx: 1, ty: 0, heading: -Math.PI / 2 },
    ];

  let seatIdx = 0;
  for (const f of faces) {
    const fx0 = f.nx * 0.56 - f.tx * 0.34;
    const fy0 = f.ny * 0.56 - f.ty * 0.34;
    const fx1 = f.nx * 0.56 + f.tx * 0.34;
    const fy1 = f.ny * 0.56 + f.ty * 0.34;
    out.push(...beam([fx0, fy0, z + 0.04], [fx1, fy1, z + 0.04], 0.026, ARCH.chrome));

    for (const offset of [-0.17, 0.17]) {
      const seatX = f.nx * 0.36 + f.tx * offset;
      const seatY = f.ny * 0.36 + f.ty * offset;
      const riderX = f.nx * 0.45 + f.tx * offset;
      const riderY = f.ny * 0.45 + f.ty * offset;
      const harnessX = f.nx * 0.53 + f.tx * offset;
      const harnessY = f.ny * 0.53 + f.ty * offset;
      const seatMat = seatIdx % 2 === 0 ? ARCH.slateBlue : ARCH.crimson;

      out.push(
        ...beam([seatX, seatY, z + 0.1], [seatX, seatY, z + 0.4], 0.11, seatMat),
        ...box(
          [seatX - 0.045, seatY - 0.045, z + 0.37],
          [seatX + 0.045, seatY + 0.045, z + 0.44],
          ARCH.gunmetal,
        ),
      );

      if (withRiders) {
        out.push(
          ...sculptedRider(
            riderX,
            riderY,
            z + 0.1,
            f.heading,
            VINTAGE_CAR_COLOURS[(seatIdx * 2 + 1) % VINTAGE_CAR_COLOURS.length]!,
            seatIdx % 2 === 0 ? ARCH.darkWood : M.chestnut,
          ),
        );
      }

      for (const side of [-1, 1]) {
        const ox = f.tx * side * 0.048;
        const oy = f.ty * side * 0.048;
        out.push(
          ...beam(
            [seatX + ox, seatY + oy, z + 0.39],
            [harnessX + ox, harnessY + oy, z + 0.23],
            0.024,
            ARCH.ochre,
          ),
        );
      }
      out.push(
        ...beam(
          [harnessX - f.tx * 0.05, harnessY - f.ty * 0.05, z + 0.23],
          [harnessX + f.tx * 0.05, harnessY + f.ty * 0.05, z + 0.23],
          0.026,
          ARCH.copper,
        ),
      );
      seatIdx++;
    }
  }
  return out;
}

/** 3 x 3 industrial weathered-concrete launchpad, riveted A-frame buttresses, copper receiver tanks & standing-seam boarding canopy. */
export function launchedFreefallBase(): Mesh {
  const mesh: Mesh = [
    ...steppedPlinth(2.76, 2.76, BASE_Z, ARCH.concreteDark, ARCH.asphalt, ARCH.concrete),
    // Heavy octagonal riveted steel launch plinth with subtle weathered ochre safety ring
    ...cylinder(0, 0, BASE_Z, BASE_Z + 0.1, 0.84, 0.78, 8, ARCH.steelPlate),
    ...cylinder(0, 0, BASE_Z + 0.08, BASE_Z + 0.11, 0.82, 0.8, 8, ARCH.ochre, { capTop: false }),
  ];

  // Lower lattice bay connecting the base pad seamlessly to level 1 + gunmetal launch jackets
  for (const [cx, cy] of CORNERS) {
    mesh.push(...beam([cx, cy, BASE_Z + 0.08], [cx, cy, LEVEL_Z], 0.056, ARCH.gunmetal));
  }
  mesh.push(
    ...latticeBay(
      CORNERS,
      BASE_Z + 0.1,
      LEVEL_Z - 0.015,
      ARCH.steelPlate,
      ARCH.antiqueBrass,
      0.026,
    ),
  );
  for (const px of [-0.075, 0.075]) {
    mesh.push(...cylinder(px, 0, BASE_Z + 0.1, BASE_Z + 1.15, 0.062, 0.062, 8, ARCH.navy));
  }

  // Four heavy sloped riveted heritage-navy steel A-frame anchor legs & dressed concrete thrust blocks
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      mesh.push(
        ...box(
          [sx * 0.88 - 0.11, sy * 0.88 - 0.11, BASE_Z],
          [sx * 0.88 + 0.11, sy * 0.88 + 0.11, BASE_Z + 0.16],
          ARCH.concrete,
        ),
        ...beam(
          [sx * 0.88, sy * 0.88, BASE_Z + 0.12],
          [sx * HALF, sy * HALF, 0.88],
          0.092,
          ARCH.navy,
        ),
        ...beam(
          [sx * 0.62, sy * 0.62, BASE_Z + 0.1],
          [sx * HALF, sy * HALF, 0.52],
          0.042,
          ARCH.antiqueBrass,
        ),
      );
    }
  }

  // Twin burnished copper compressed-air launch receiver tanks & manifold piping (-x, -y flank)
  for (const oy of [-1.05, -0.78]) {
    mesh.push(
      ...beam([-1.18, oy, BASE_Z + 0.14], [-0.62, oy, BASE_Z + 0.14], 0.17, ARCH.copper),
      ...beam([-1.2, oy, BASE_Z + 0.14], [-1.12, oy, BASE_Z + 0.14], 0.19, ARCH.gunmetal),
      ...beam([-0.68, oy, BASE_Z + 0.14], [-0.6, oy, BASE_Z + 0.14], 0.19, ARCH.gunmetal),
      ...beam([-0.62, oy, BASE_Z + 0.14], [-0.18, oy * 0.2, BASE_Z + 0.2], 0.04, ARCH.antiqueBrass),
    );
  }

  // Perimeter wrought-iron safety guardrails + industrial operator control booth + ribbed slate-steel boarding canopy
  mesh.push(
    ...railSegment(
      [-1.24, -1.24, BASE_Z],
      [1.24, -1.24, BASE_Z],
      0.22,
      4,
      ARCH.gunmetal,
      ARCH.antiqueBrass,
    ),
    ...railSegment(
      [1.24, -1.24, BASE_Z],
      [1.24, 0.56, BASE_Z],
      0.22,
      3,
      ARCH.gunmetal,
      ARCH.antiqueBrass,
    ),
    ...railSegment(
      [-1.24, -0.5, BASE_Z],
      [-1.24, 0.56, BASE_Z],
      0.22,
      2,
      ARCH.gunmetal,
      ARCH.antiqueBrass,
    ),
    // Operator control booth: riveted gunmetal base, recessed tinted glass, sloped ribbed slate roof & warning beacon
    ...box([0.74, 0.7, BASE_Z], [1.22, 1.2, BASE_Z + 0.26], ARCH.gunmetal),
    ...box([0.73, 0.69, BASE_Z + 0.24], [1.23, 1.21, BASE_Z + 0.272], ARCH.antiqueBrass),
    ...box([0.78, 0.74, BASE_Z + 0.26], [1.18, 1.16, BASE_Z + 0.52], ARCH.tintedGlass),
    // Corner mullions framing the control booth glass
    ...post(0.77, 0.73, BASE_Z + 0.26, BASE_Z + 0.54, 0.018, ARCH.gunmetal),
    ...post(1.19, 0.73, BASE_Z + 0.26, BASE_Z + 0.54, 0.018, ARCH.gunmetal),
    ...post(0.77, 1.17, BASE_Z + 0.26, BASE_Z + 0.54, 0.018, ARCH.gunmetal),
    ...post(1.19, 1.17, BASE_Z + 0.26, BASE_Z + 0.54, 0.018, ARCH.gunmetal),
    // Sloped standing-seam overhanging industrial roof + amber roof beacon
    ...quad(
      [
        [0.69, 0.65, BASE_Z + 0.62],
        [1.27, 0.65, BASE_Z + 0.62],
        [1.27, 1.25, BASE_Z + 0.51],
        [0.69, 1.25, BASE_Z + 0.51],
      ],
      ARCH.canopySlate,
    ),
    ...beam([0.69, 1.25, BASE_Z + 0.51], [1.27, 1.25, BASE_Z + 0.51], 0.032, ARCH.burgundy),
    ...beam([0.69, 0.65, BASE_Z + 0.62], [1.27, 0.65, BASE_Z + 0.62], 0.03, ARCH.antiqueBrass),
    ...beam([0.69, 0.65, BASE_Z + 0.62], [0.69, 1.25, BASE_Z + 0.51], 0.026, ARCH.gunmetal),
    ...beam([1.27, 0.65, BASE_Z + 0.62], [1.27, 1.25, BASE_Z + 0.51], 0.026, ARCH.gunmetal),
    ...cylinder(0.98, 0.88, BASE_Z + 0.56, BASE_Z + 0.62, 0.044, 0.036, 8, ARCH.gunmetal),
    ...dome(0.98, 0.88, BASE_Z + 0.61, 0.038, 0.036, 3, 6, M.warmGlow),
    // Boarding canopy steel posts with diagonal truss brackets
    ...post(-1.12, 1.22, BASE_Z, BASE_Z + 0.65, 0.036, ARCH.gunmetal),
    ...post(-0.24, 1.22, BASE_Z, BASE_Z + 0.65, 0.036, ARCH.gunmetal),
    ...post(-1.12, 0.86, BASE_Z, BASE_Z + 0.74, 0.034, ARCH.gunmetal),
    ...post(-0.24, 0.86, BASE_Z, BASE_Z + 0.74, 0.034, ARCH.gunmetal),
    ...beam([-1.12, 1.22, BASE_Z + 0.52], [-1.12, 0.86, BASE_Z + 0.72], 0.022, ARCH.steelPlate),
    ...beam([-0.24, 1.22, BASE_Z + 0.52], [-0.24, 0.86, BASE_Z + 0.72], 0.022, ARCH.steelPlate),
  );
  // Standing-seam corrugated slate-navy & brushed-steel industrial boarding canopy roof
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
        i % 2 === 0 ? ARCH.canopySlate : ARCH.canopySteel,
      ),
    );
  }
  mesh.push(
    ...beam([-1.2, 1.28, BASE_Z + 0.62], [-0.14, 1.28, BASE_Z + 0.62], 0.034, ARCH.burgundy),
    ...beam([-1.2, 1.28, BASE_Z + 0.635], [-0.14, 1.28, BASE_Z + 0.635], 0.016, ARCH.antiqueBrass),
  );
  return mesh;
}

/** Combined default-height Launched Freefall mesh (for catalog/test references). */
export function launchedFreefall(frame: number): Mesh {
  const mesh = launchedFreefallBase();
  const shaft = launchedFreefallShaftSection();
  for (let i = 1; i < 12; i++) mesh.push(...translateMesh(shaft, 0, 0, i * LEVEL_Z));
  mesh.push(...translateMesh(launchedFreefallTop(frame < 0 ? 0 : (frame % 2) + 1), 0, 0, TOP));
  const z = frame < 0 ? REST_Z : CAR_Z[frame]!;
  mesh.push(...translateMesh(launchedFreefallCarriage(frame >= 0), 0, 0, z));
  return mesh;
}

export const model = animatedRide('Launched Freefall', launchedFreefall);
