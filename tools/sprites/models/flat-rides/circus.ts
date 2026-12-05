import { beam, box, cylinder, polygon, rotateZ } from '../../mesh';
import type { Mesh, Vec3 } from '../../mesh';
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
  color: (typeof M)[keyof typeof M],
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

/** Circus, 3 x 3: ornate striped big-top tent with scalloped valances, guy ropes, arched marquee & ticket booth. */
export function circus(frame: number): Mesh {
  const mesh: Mesh = [
    // Stepped fairground cobblestone plaza with warm timber curb
    ...steppedPlinth(2.92, 2.92, BASE_Z, M.stoneDark, M.paving, M.stone),
    // Circular raised dirt/wood show-ring apron curb
    ...cylinder(0, 0, BASE_Z, BASE_Z + 0.035, 1.34, 1.32, SEGMENTS, M.wood),
    ...cylinder(0, 0, BASE_Z + 0.035, BASE_Z + 0.055, 1.29, 1.27, SEGMENTS, M.gold),
  ];

  // Striped canvas drum sidewalls (24 rich alternating crimson/red & ivory panels)
  mesh.push(...stripedWall(1.24, BASE_Z + 0.04, WALL_TOP, SEGMENTS, M.red, M.ivory));

  // Decorative dark-red lower baseboard skirt band around tent drum
  mesh.push(
    ...cylinder(0, 0, BASE_Z + 0.04, BASE_Z + 0.14, 1.255, 1.255, SEGMENTS, M.crimson, {
      capTop: false,
    }),
    ...cylinder(0, 0, BASE_Z + 0.14, BASE_Z + 0.165, 1.26, 1.26, SEGMENTS, M.gold, {
      capTop: false,
    }),
  );

  // Swooping concave multi-tier striped big-top canopy
  for (let i = 0; i + 1 < ROOF_TIERS.length; i++) {
    const [z0, r0] = ROOF_TIERS[i]!;
    const [z1, r1] = ROOF_TIERS[i + 1]!;
    mesh.push(...stripedCone(0, 0, z0, z1, r0, r1, SEGMENTS, M.red, M.ivory));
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
          M.gold,
        ),
      );
    }
  }

  // Gilded eave cornice band + 24 draped scalloped valance skirts with gold fringe
  mesh.push(
    ...cylinder(0, 0, WALL_TOP - 0.02, WALL_TOP + 0.032, 1.32, 1.345, SEGMENTS, M.gold, {
      capTop: false,
    }),
    ...scallopedValance(1.325, WALL_TOP - 0.015, WALL_TOP - 0.135, 24, M.crimson, M.ivory, M.gold),
  );

  // Tension guy ropes & angled wooden stakes driven into the plaza edge
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU + TAU / 24;
    // Leave clear walkway directly in front of the +y marquee entrance
    if (Math.sin(a) > 0.85) continue;
    const eaveX = Math.cos(a) * 1.32;
    const eaveY = Math.sin(a) * 1.32;
    const stakeR = 1.44;
    const sx = Math.cos(a) * stakeR;
    const sy = Math.sin(a) * stakeR;
    const stakeTipX = Math.cos(a) * (stakeR + 0.035);
    const stakeTipY = Math.sin(a) * (stakeR + 0.035);
    mesh.push(
      // Wooden anchor stake angled outward against tension
      ...beam([sx, sy, BASE_Z], [stakeTipX, stakeTipY, BASE_Z + 0.13], 0.028, M.wood),
      // Guy rope from eave grommet to stake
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
    // Gilded cupola collar & scalloped base ring
    ...cylinder(0, 0, CUPOLA_Z - 0.02, CUPOLA_Z + 0.025, 0.28, 0.27, 12, M.gold),
    // Louvered cupola drum with recessed dark vents and gold mullions
    ...cylinder(0, 0, CUPOLA_Z + 0.025, CUPOLA_Z + 0.13, 0.23, 0.22, 12, M.gloom),
    ...stripedWall(0.242, CUPOLA_Z + 0.03, CUPOLA_Z + 0.125, 12, M.gold, M.crimson),
    // Upper cupola eaves & striped mini-cone cap
    ...cylinder(0, 0, CUPOLA_Z + 0.125, CUPOLA_Z + 0.155, 0.27, 0.26, 12, M.gold),
    ...stripedCone(0, 0, CUPOLA_Z + 0.155, ROOF_TOP, 0.26, 0.05, 12, M.red, M.ivory),
    // Golden finial orb & tall mast
    ...dome(0, 0, ROOF_TOP - 0.01, 0.075, 0.075, 4, 8, M.gold, {
      startAngle: -Math.PI / 2,
      endAngle: Math.PI / 2,
    }),
    ...post(0, 0, ROOF_TOP + 0.04, POLE_TOP, 0.024, M.gold),
    ...dome(0, 0, POLE_TOP, 0.036, 0.036, 3, 6, M.lit, {
      startAngle: -Math.PI / 2,
      endAngle: Math.PI / 2,
    }),
  );

  // Main streaming animated swallowtail pennant at the summit
  const mainAngle = (Math.max(frame, 0) / 8) * TAU;
  mesh.push(...pennantFlag(0, 0, POLE_TOP - 0.01, 0.34, 0.16, mainAngle, M.blue));

  // Four quarter-pole secondary masts piercing the mid-roof with fluttering pennants
  const flagColors = [M.yellow, M.blue, M.green, M.orange] as const;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + TAU / 8;
    const px = Math.cos(a) * 0.72;
    const py = Math.sin(a) * 0.72;
    const mastTop = 1.24;
    mesh.push(
      ...post(px, py, 0.9, mastTop, 0.018, M.gold),
      ...dome(px, py, mastTop, 0.028, 0.028, 3, 6, M.gold, {
        startAngle: -Math.PI / 2,
        endAngle: Math.PI / 2,
      }),
      ...pennantFlag(px, py, mastTop - 0.01, 0.2, 0.095, mainAngle + i * 0.9, flagColors[i]!),
    );
  }

  // Ornate gilded arched marquee entryway on +y (keep animated bulbs visible across all 4 views!)
  const entY0 = 1.06;
  const entY1 = 1.44;
  mesh.push(
    // Red carpet welcome runner
    ...box([-0.26, entY0, BASE_Z], [0.26, 1.47, BASE_Z + 0.025], M.crimson),
    ...box([-0.29, entY0, BASE_Z], [-0.25, 1.47, BASE_Z + 0.028], M.gold),
    ...box([0.25, entY0, BASE_Z], [0.29, 1.47, BASE_Z + 0.028], M.gold),
    // Entrance pavilion flanking pilasters & deep crimson walls
    ...box([-0.42, entY0, BASE_Z], [0.42, entY1 - 0.04, 0.56], M.crimson),
    // Dark recessed interior tunnel
    ...box([-0.22, entY1 - 0.08, BASE_Z + 0.02], [0.22, entY1 - 0.02, 0.48], M.gloom),
    // Parted crimson velvet entrance curtains gathered with gold tie-backs
    ...polygon(
      [
        [-0.23, entY1 - 0.01, 0.48],
        [-0.04, entY1 - 0.01, 0.48],
        [-0.18, entY1 - 0.01, 0.26],
        [-0.23, entY1 - 0.01, 0.1],
      ],
      M.red,
    ),
    ...polygon(
      [
        [0.23, entY1 - 0.01, 0.48],
        [0.04, entY1 - 0.01, 0.48],
        [0.18, entY1 - 0.01, 0.26],
        [0.23, entY1 - 0.01, 0.1],
      ],
      M.red,
    ),
    // Twin fluted gilded marquee columns with bases & capitals
    ...[-0.36, 0.36].flatMap((cx) => [
      ...box(
        [cx - 0.065, entY1 - 0.07, BASE_Z],
        [cx + 0.065, entY1 + 0.02, BASE_Z + 0.07],
        M.ivory,
      ),
      ...cylinder(cx, entY1 - 0.02, BASE_Z + 0.07, 0.54, 0.045, 0.042, 8, M.gold),
      ...box([cx - 0.065, entY1 - 0.07, 0.54], [cx + 0.065, entY1 + 0.02, 0.59], M.gold),
    ]),
    // Curved gilded marquee arch framing the doorway
    ...archCurve(0, entY1 - 0.01, 0.42, 0.36, 0.22, 0.048, 'x', 10, M.gold, 0.06),
    // Royal blue sunburst pediment gable backing the arch
    ...polygon(
      [
        [-0.45, entY1 - 0.03, 0.58],
        [0.45, entY1 - 0.03, 0.58],
        [0.28, entY1 - 0.06, 0.84],
        [0, entY1 - 0.07, 0.96],
        [-0.28, entY1 - 0.06, 0.84],
      ],
      M.blue,
    ),
    // Gilded marquee gable trim & sunburst crown rays
    ...beam([-0.46, entY1 - 0.02, 0.58], [0, entY1 - 0.05, 0.97], 0.042, M.gold),
    ...beam([0.46, entY1 - 0.02, 0.58], [0, entY1 - 0.05, 0.97], 0.042, M.gold),
    ...beam([-0.46, entY1 - 0.02, 0.58], [0.46, entY1 - 0.02, 0.58], 0.044, M.gold),
    // Elevated illuminated marquee crest board (visible from EVERY camera view for cell-5 animation!)
    ...box([-0.34, entY1 - 0.1, 0.86], [0.34, entY1 - 0.03, 0.97], M.navy),
    ...box([-0.36, entY1 - 0.11, 0.96], [0.36, entY1 - 0.02, 0.99], M.gold),
    // Chasing warm bulb strips on both top crest (all views) and lower marquee fascia
    ...bulbs([-0.31, entY1 - 0.06, 1.015], [0.31, entY1 - 0.06, 1.015], 8, frame, 4, 0.046),
    ...bulbs([-0.38, entY1 + 0.015, 0.6], [0.38, entY1 + 0.015, 0.6], 9, frame + 2, 4, 0.04),
  );

  // Miniature Victorian Circus Ticket Booth tucked neatly on the right flank of the entryway
  const bx = 0.68;
  const by = 1.24;
  mesh.push(
    // Booth pedestal & crimson wainscoted body
    ...box([bx - 0.19, by - 0.16, BASE_Z], [bx + 0.19, by + 0.16, BASE_Z + 0.04], M.wood),
    ...box([bx - 0.17, by - 0.14, BASE_Z + 0.04], [bx + 0.17, by + 0.14, 0.28], M.crimson),
    // Ticket counter shelf
    ...box([bx - 0.2, by - 0.16, 0.28], [bx + 0.2, by + 0.18, 0.31], M.gold),
    // Upper recessed glass ticket booth window & corner posts
    ...box([bx - 0.15, by - 0.12, 0.31], [bx + 0.15, by + 0.12, 0.48], M.glass),
    ...[-0.15, 0.15].flatMap((ox) =>
      [-0.12, 0.12].flatMap((oy) => post(bx + ox, by + oy, 0.3, 0.5, 0.022, M.gold)),
    ),
    // Striped mini-pavilion cupola roof on ticket booth
    ...stripedCone(bx, by, 0.49, 0.64, 0.24, 0.03, 8, M.red, M.ivory),
    ...dome(bx, by, 0.64, 0.035, 0.035, 3, 6, M.gold, {
      startAngle: -Math.PI / 2,
      endAngle: Math.PI / 2,
    }),
    // Warm ticket booth lantern
    ...box(
      [bx - 0.03, by + 0.14, 0.39],
      [bx + 0.03, by + 0.19, 0.45],
      frame >= 0 ? M.lit : M.ivory,
    ),
  );

  return mesh;
}

export const model = animatedRide('Circus', circus);
