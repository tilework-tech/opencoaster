import { beam, box, cylinder, quad, rotateZ } from '../../mesh';
import type { Mesh } from '../../mesh';
import { animatedRide } from '../rides/common';
import {
  CAR_COLOURS,
  M,
  TAU,
  dome,
  latticeBay,
  post,
  railSegment,
  sculptedRider,
  steppedPlinth,
  torusRing,
} from './parts';

const BASE_Z = 0.14;
const TOP = 5.45;
/** Ring floor height: a slow turning climb, a pause at the top, the drop and magnetic braking. */
const RING_Z = [0.75, 1.75, 2.85, 3.95, 4.78, 4.78, 2.1, 0.56] as const;
const REST_Z = 0.34;
const SEATS = 16;
const CHORD = 0.22;

/** Sculpted 16-seat circular gyro-drop ring gondola with OTSR harnesses, catch collar & riders. */
function ringGondola(z: number, withRiders: boolean): Mesh {
  const ring: Mesh = [
    // Lower structural steel chassis skirt & underside radial braces
    ...cylinder(0, 0, z - 0.06, z + 0.04, 0.6, 0.68, 16, M.darkSteel, { capBottom: true }),
    // Royal purple & gold armored passenger deck ring
    ...cylinder(0, 0, z + 0.04, z + 0.13, 0.7, 0.7, 16, M.royalPurple),
    ...cylinder(0, 0, z + 0.065, z + 0.105, 0.72, 0.72, 16, M.gold, { capTop: false }),
    // Inner structural hub collar clamping onto the tower guide rails
    ...cylinder(0, 0, z - 0.02, z + 0.42, 0.36, 0.34, 12, M.steel),
    // Upper overhead catch-car coupling ring & warning strobe crown
    ...torusRing(0, 0, z + 0.44, 0.46, 0.036, 16, 'xy', M.gold),
    ...cylinder(0, 0, z + 0.42, z + 0.5, 0.38, 0.32, 12, M.crimson),
  ];

  // Radial diagonal structural struts from inner collar to seat deck
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    ring.push(
      ...beam(
        [Math.cos(a) * 0.34, Math.sin(a) * 0.34, z + 0.42],
        [Math.cos(a) * 0.56, Math.sin(a) * 0.56, z + 0.12],
        0.028,
        M.steel,
      ),
    );
  }

  // 16 sculpted outward-facing bucket seats with visible bright yellow OTSR harnesses & riders!
  for (let seat = 0; seat < SEATS; seat++) {
    const a = (seat / SEATS) * TAU;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const tx = -sa;
    const ty = ca;
    const seatR = 0.5;
    const riderR = 0.57;
    const sx = ca * seatR;
    const sy = sa * seatR;
    const seatColor = CAR_COLOURS[seat % 4]!;

    // Contoured seat backrest & headrest
    ring.push(
      ...beam([sx, sy, z + 0.12], [sx, sy, z + 0.42], 0.072, seatColor),
      ...box([sx - 0.035, sy - 0.035, z + 0.38], [sx + 0.035, sy + 0.035, z + 0.44], M.darkSteel),
    );

    if (withRiders) {
      ring.push(
        ...sculptedRider(
          ca * riderR,
          sa * riderR,
          z + 0.11,
          a,
          CAR_COLOURS[(seat * 3 + 1) % CAR_COLOURS.length]!,
          seat % 2 === 0 ? M.darkWood : M.chestnut,
        ),
      );
    }

    // Clearly visible bright yellow Over-The-Shoulder Restraint (OTSR) harness bars!
    const harnessFrontR = 0.64;
    for (const side of [-1, 1]) {
      const ox = tx * side * 0.038;
      const oy = ty * side * 0.038;
      ring.push(
        ...beam(
          [sx + ox, sy + oy, z + 0.39],
          [ca * harnessFrontR + ox, sa * harnessFrontR + oy, z + 0.25],
          0.022,
          M.yellow,
        ),
      );
    }
    ring.push(
      ...beam(
        [ca * harnessFrontR - tx * 0.04, sa * harnessFrontR - ty * 0.04, z + 0.25],
        [ca * harnessFrontR + tx * 0.04, sa * harnessFrontR + ty * 0.04, z + 0.25],
        0.024,
        M.yellow,
      ),
    );
  }

  return ring;
}

/** Roto-Drop, 3 x 3: open steel lattice truss tower, magnetic brake fins, base station canopy, crown pulleys & 16-seat ring. */
export function rotoDrop(frame: number): Mesh {
  const mesh: Mesh = [
    // Stepped circular-trimmed concrete station plaza
    ...steppedPlinth(2.76, 2.76, BASE_Z, M.stoneDark, M.paving, M.stone),
    // Tiered circular boarding deck with yellow safety edge ring
    ...cylinder(0, 0, BASE_Z, BASE_Z + 0.05, 1.12, 1.08, 20, M.asphalt),
    ...cylinder(0, 0, BASE_Z + 0.045, BASE_Z + 0.065, 1.1, 1.08, 20, M.gold, { capTop: false }),
    // Heavy octagonal steel tower anchor pedestal
    ...cylinder(0, 0, BASE_Z + 0.05, BASE_Z + 0.28, 0.46, 0.36, 8, M.darkSteel),
  ];

  // Open 4-chord structural steel lattice truss tower around a slender internal guide spine!
  const corners = [
    [-CHORD, -CHORD],
    [CHORD, -CHORD],
    [CHORD, CHORD],
    [-CHORD, CHORD],
  ] as const;
  // Slender dark-steel central core & dual vertical gold/red guide tracks
  mesh.push(...cylinder(0, 0, BASE_Z + 0.2, TOP, 0.12, 0.1, 10, M.darkSteel));
  for (const [cx, cy] of corners) {
    mesh.push(...beam([cx, cy, BASE_Z + 0.14], [cx, cy, TOP], 0.054, M.steel));
  }
  for (let z = BASE_Z + 0.3; z < TOP - 0.35; z += 0.48) {
    mesh.push(...latticeBay(corners, z, Math.min(TOP, z + 0.48), M.chrome, M.crimson, 0.028));
  }
  // Vertical exterior guide rails & copper magnetic eddy-current brake fins along the lower braking zone
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU;
    const rx = Math.cos(a) * 0.26;
    const ry = Math.sin(a) * 0.26;
    mesh.push(...beam([rx, ry, BASE_Z + 0.2], [rx, ry, TOP - 0.1], 0.032, M.gold));
    // Magnetic copper/bronze brake fin blades on the lower 1.45 tiles
    const fx = Math.cos(a + TAU / 8) * 0.29;
    const fy = Math.sin(a + TAU / 8) * 0.29;
    mesh.push(
      ...box(
        [fx - 0.025, fy - 0.025, BASE_Z + 0.12],
        [fx + 0.025, fy + 0.025, BASE_Z + 1.48],
        M.copper,
      ),
    );
  }
  // Base hydraulic shock-absorber damper buffers beneath the ring
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + TAU / 8;
    const bx = Math.cos(a) * 0.52;
    const by = Math.sin(a) * 0.52;
    mesh.push(
      ...cylinder(bx, by, BASE_Z + 0.04, BASE_Z + 0.22, 0.055, 0.045, 8, M.orange),
      ...cylinder(bx, by, BASE_Z + 0.22, BASE_Z + 0.3, 0.038, 0.038, 8, M.chrome),
    );
  }

  // Themed base loading station: perimeter railings, operator control cabin & arched boarding canopy on +y!
  mesh.push(
    ...railSegment([-1.24, -1.24, BASE_Z], [1.24, -1.24, BASE_Z], 0.22, 4, M.steel, M.gold),
    ...railSegment([-1.24, -1.24, BASE_Z], [-1.24, 0.5, BASE_Z], 0.22, 3, M.steel, M.gold),
    ...railSegment([1.24, -1.24, BASE_Z], [1.24, 0.5, BASE_Z], 0.22, 3, M.steel, M.gold),
    // Operator control booth tucked on the front-left corner (-x, +y)
    ...box([-1.22, 0.58, BASE_Z], [-0.72, 1.18, BASE_Z + 0.26], M.navy),
    ...box([-1.18, 0.62, BASE_Z + 0.26], [-0.76, 1.14, BASE_Z + 0.54], M.glass),
    ...box([-1.24, 0.56, BASE_Z + 0.54], [-0.7, 1.2, BASE_Z + 0.62], M.crimson),
    ...box([-1.25, 0.55, BASE_Z + 0.6], [-0.69, 1.21, BASE_Z + 0.65], M.gold),
    // Cantilevered striped loading station canopy sheltering the +y boarding queue
    ...post(0.18, 1.24, BASE_Z, BASE_Z + 0.68, 0.038, M.steel),
    ...post(1.06, 1.24, BASE_Z, BASE_Z + 0.68, 0.038, M.steel),
    ...post(0.18, 0.84, BASE_Z, BASE_Z + 0.74, 0.034, M.steel),
    ...post(1.06, 0.84, BASE_Z, BASE_Z + 0.74, 0.034, M.steel),
  );
  // Striped sloped station boarding canopy roof panels
  for (let i = 0; i < 6; i++) {
    const x0 = 0.08 + (i / 6) * 1.08;
    const x1 = 0.08 + ((i + 1) / 6) * 1.08;
    mesh.push(
      ...quad(
        [
          [x0, 0.78, BASE_Z + 0.78],
          [x1, 0.78, BASE_Z + 0.78],
          [x1, 1.32, BASE_Z + 0.64],
          [x0, 1.32, BASE_Z + 0.64],
        ],
        i % 2 === 0 ? M.crimson : M.ivory,
      ),
    );
  }
  mesh.push(...beam([0.08, 1.32, BASE_Z + 0.64], [1.16, 1.32, BASE_Z + 0.64], 0.04, M.gold));

  // Detailed crown machinery house, service catwalk, visible cable sheave pulleys, beacons & spire antenna!
  mesh.push(
    // Service catwalk platform & perimeter safety rail
    ...cylinder(0, 0, TOP - 0.04, TOP + 0.04, 0.44, 0.44, 12, M.darkSteel, { capBottom: true }),
    ...torusRing(0, 0, TOP + 0.18, 0.43, 0.02, 12, 'xy', M.yellow),
    // Octagonal crimson/gold winch machinery crown house
    ...cylinder(0, 0, TOP + 0.04, TOP + 0.34, 0.34, 0.3, 12, M.crimson),
    ...cylinder(0, 0, TOP + 0.34, TOP + 0.46, 0.38, 0.16, 12, M.gold),
    // Twin visible cable sheave pulley wheels projecting out from the machinery head
    ...[-0.28, 0.28].flatMap((px) => [
      ...beam([px * 0.5, 0, TOP + 0.24], [px, 0, TOP + 0.24], 0.05, M.steel),
      ...torusRing(px, 0, TOP + 0.24, 0.09, 0.026, 8, 'xz', M.gold),
      ...post(px, 0, TOP - 0.04, TOP + 0.24, 0.016, M.chrome),
    ]),
    // Flashing aviation warning beacon & tall tapered radio spire antenna
    ...dome(
      0,
      0,
      TOP + 0.44,
      0.11,
      0.09,
      3,
      8,
      frame >= 0 && frame % 2 === 0 ? M.redGlow : M.warmGlow,
    ),
    ...cylinder(0, 0, TOP + 0.5, TOP + 0.82, 0.036, 0.012, 8, M.chrome),
    ...dome(0, 0, TOP + 0.81, 0.038, 0.038, 3, 6, frame >= 0 ? M.lit : M.red),
  );

  // Rotating 16-seat ring gondola!
  const z = frame < 0 ? REST_Z : RING_Z[frame]!;
  const angle = frame < 0 ? 0 : (frame / 8) * (TAU / 3);
  mesh.push(...rotateZ(ringGondola(z, frame >= 0), angle));

  return mesh;
}

export const model = animatedRide('Roto-Drop', rotoDrop);
