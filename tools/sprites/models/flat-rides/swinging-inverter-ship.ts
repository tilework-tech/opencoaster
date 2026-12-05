import { beam, box, cylinder, loft, rotateX } from '../../mesh';
import type { Mesh, Vec3 } from '../../mesh';
import { animatedRide } from '../rides/common';
import {
  CAR_COLOURS,
  M,
  archCurve,
  dome,
  lantern,
  post,
  railSegment,
  sculptedRider,
  steppedPlinth,
} from './parts';

const BASE_Z = 0.12;
const AXLE_Z = 1.85;
const ARM = 1.02;

/**
 * Counterweighted box-girder pendulum boom & richly sculpted enclosed looping ship gondola
 * with clinker hull, golden shield bosses, dragon prow, stern castle, overhead safety cage & riders!
 */
function shipAndBoom(withRiders: boolean): Mesh {
  const hullZ = AXLE_Z - ARM;
  const mesh: Mesh = [
    // Heavy riveted box-girder steel pendulum boom + twin angled V-braces cradling the hull
    ...beam([0, 0, AXLE_Z], [0, 0, hullZ + 0.12], 0.125, M.steel),
    ...beam([0, 0, AXLE_Z - 0.1], [0, -0.46, hullZ + 0.24], 0.068, M.darkSteel),
    ...beam([0, 0, AXLE_Z - 0.1], [0, 0.46, hullZ + 0.24], 0.068, M.darkSteel),
    // Upper counterweight boom + heavy sculpted tapered counterweight hammer with hazard stripes!
    ...beam([0, 0, AXLE_Z], [0, 0, AXLE_Z + 0.56], 0.145, M.steel),
    ...box([-0.2, -0.22, AXLE_Z + 0.52], [0.2, 0.22, AXLE_Z + 0.78], M.darkSteel),
    ...box([-0.22, -0.24, AXLE_Z + 0.58], [0.22, 0.24, AXLE_Z + 0.65], M.yellow),
    ...box([-0.22, -0.24, AXLE_Z + 0.72], [0.22, 0.24, AXLE_Z + 0.79], M.crimson),
    ...box([-0.16, -0.18, AXLE_Z + 0.78], [0.16, 0.18, AXLE_Z + 0.85], M.chrome),
  ];

  // Deep clinker-planked lofted wooden & crimson looping ship hull
  const section = (t: number): Vec3[] => {
    const w = 0.34 - 0.16 * Math.abs(t) ** 3;
    const zGunwale = hullZ + 0.1 + 0.26 * Math.abs(t) ** 2.6;
    const zKeel = hullZ - 0.16 + 0.1 * Math.abs(t) ** 2.8;
    const y = t * 0.82;
    return [
      [-w, y, zGunwale],
      [-w * 0.82, y, zKeel + 0.08],
      [-w * 0.48, y, zKeel],
      [w * 0.48, y, zKeel],
      [w * 0.82, y, zKeel + 0.08],
      [w, y, zGunwale],
    ];
  };
  for (let i = 0; i < 12; i++) {
    const t0 = i / 6 - 1;
    const t1 = (i + 1) / 6 - 1;
    const a = section(t0);
    const b = section(t1);
    mesh.push(...loft(a, b, i % 2 === 0 ? M.wood : M.crimson));
    // Gilded gunwale rub-rail & keel spine
    for (const edge of [0, 5]) mesh.push(...beam(a[edge]!, b[edge]!, 0.048, M.gold));
    mesh.push(...beam(a[2]!, b[2]!, 0.036, M.darkWood), ...beam(a[3]!, b[3]!, 0.036, M.darkWood));
  }

  // Interior timber deck planking & golden galleon shield bosses along both gunwales
  mesh.push(...box([-0.24, -0.66, hullZ - 0.08], [0.24, 0.66, hullZ + 0.02], M.timber));
  for (const side of [-1, 1]) {
    for (let i = -2; i <= 2; i++) {
      const sy = i * 0.24;
      mesh.push(
        ...box(
          [side * 0.325 - 0.02, sy - 0.055, hullZ + 0.02],
          [side * 0.325 + 0.02, sy + 0.055, hullZ + 0.12],
          i % 2 === 0 ? M.gold : M.navy,
        ),
      );
    }
  }

  // Sculpted decorative dragon/serpent prow (+y) & ornate high stern castle with stern lantern (-y)!
  mesh.push(
    // Sweeping gilded prow bowsprit & carved dragon head crest (+y)
    ...beam([0, 0.76, hullZ + 0.26], [0, 0.96, hullZ + 0.5], 0.082, M.gold),
    ...beam([0, 0.96, hullZ + 0.5], [0, 0.86, hullZ + 0.62], 0.075, M.crimson),
    ...box([-0.06, 0.84, hullZ + 0.56], [0.06, 0.98, hullZ + 0.66], M.gold),
    // Ornate raised aft stern castle & glowing gilded stern lantern (-y)
    ...box([-0.26, -0.84, hullZ + 0.06], [0.26, -0.68, hullZ + 0.42], M.crimson),
    ...box([-0.28, -0.86, hullZ + 0.38], [0.28, -0.66, hullZ + 0.45], M.gold),
    ...lantern(0, -0.86, hullZ + 0.43, 0.9, M.gold, M.warmGlow),
  );

  // Enclosed overhead steel looping safety cage bars arching cleanly over all rider rows!
  for (let i = -3; i <= 3; i++) {
    const cy = i * 0.21;
    const archH = 0.36;
    mesh.push(...archCurve(0, cy, hullZ + 0.1, 0.3, archH, 0.024, 'x', 8, M.chrome, 0.024));
  }
  // Longitudinal overhead cage spine & side safety rails tying all roll-bar hoops together
  mesh.push(
    ...beam([0, -0.68, hullZ + 0.46], [0, 0.68, hullZ + 0.46], 0.036, M.gold),
    ...beam([-0.22, -0.66, hullZ + 0.36], [-0.22, 0.66, hullZ + 0.36], 0.022, M.steel),
    ...beam([0.22, -0.66, hullZ + 0.36], [0.22, 0.66, hullZ + 0.36], 0.022, M.steel),
  );

  // Sculpted seats & 12 colorful riders safely secured inside the enclosed looping cage!
  for (let row = 0; row < 6; row++) {
    const ry = -0.5 + row * 0.2;
    mesh.push(...box([-0.22, ry - 0.055, hullZ + 0.02], [0.22, ry + 0.055, hullZ + 0.09], M.navy));
    if (withRiders) {
      for (const sx of [-0.14, 0.14]) {
        mesh.push(
          ...sculptedRider(
            sx,
            ry,
            hullZ + 0.05,
            row < 3 ? Math.PI / 2 : -Math.PI / 2,
            CAR_COLOURS[(row * 2 + (sx > 0 ? 1 : 0)) % CAR_COLOURS.length]!,
            row % 2 === 0 ? M.darkWood : M.chestnut,
          ),
        );
      }
    }
  }
  return mesh;
}

/** Ship angle, in radians from hanging, through a full looping cycle. */
const SWING = [0.55, -0.95, 1.55, -2.25, Math.PI, 2.25, -1.55, 0.95] as const;

/** Swinging Inverter Ship, 1 x 4: heavy structural twin A-frame steel towers, catwalk/hub machinery & enclosed looping ship. */
export function swingingInverterShip(frame: number): Mesh {
  const mesh: Mesh = [
    // Stepped reinforced industrial concrete & steel station deck
    ...steppedPlinth(0.94, 3.84, BASE_Z, M.stoneDark, M.asphalt, M.gold),
    // Recessed boarding bay deck & perimeter safety rails at ends
    ...box([-0.38, -1.78, BASE_Z], [0.38, 1.78, BASE_Z + 0.02], M.paving),
    ...railSegment([-0.42, 1.82, BASE_Z], [0.42, 1.82, BASE_Z], 0.2, 2, M.steel, M.yellow),
    ...railSegment([-0.42, -1.82, BASE_Z], [0.42, -1.82, BASE_Z], 0.2, 2, M.steel, M.yellow),
    // Compact steel operator control booth tucked safely outside the swing envelope (+y end)
    ...box([-0.34, 1.46, BASE_Z], [0.34, 1.76, BASE_Z + 0.24], M.navy),
    ...box([-0.3, 1.5, BASE_Z + 0.24], [0.3, 1.72, BASE_Z + 0.44], M.glass),
    ...box([-0.36, 1.44, BASE_Z + 0.44], [0.36, 1.78, BASE_Z + 0.5], M.crimson),
  ];

  // Heavy structural twin A-frame steel truss towers on x = ±0.43!
  for (const x of [-0.43, 0.43]) {
    for (const side of [-1, 1]) {
      // Bolted heavy steel foundation anchor shoe
      mesh.push(
        ...box(
          [x - 0.07, side * 1.24 - 0.14, BASE_Z],
          [x + 0.07, side * 1.24 + 0.14, BASE_Z + 0.18],
          M.darkSteel,
        ),
        // Double-chord main heavy A-frame leg members rising to the axle knee & apex
        ...beam([x, side * 1.28, BASE_Z + 0.12], [x, side * 0.72, 1.22], 0.11, M.blue),
        ...beam([x, side * 0.72, 1.22], [x, 0, AXLE_Z], 0.105, M.blue),
        // Inner secondary structural truss chord & diagonal web bracing
        ...beam([x, side * 1.06, BASE_Z + 0.12], [x, side * 0.54, 1.18], 0.052, M.steel),
        ...beam([x, side * 0.54, 1.18], [x, 0, AXLE_Z - 0.18], 0.052, M.steel),
        ...beam([x, side * 1.24, BASE_Z + 0.2], [x, side * 0.58, 1.12], 0.032, M.chrome),
        ...beam([x, side * 1.04, BASE_Z + 0.2], [x, side * 0.72, 1.2], 0.032, M.chrome),
        ...beam([x, side * 0.72, 1.2], [x, 0, AXLE_Z - 0.18], 0.032, M.gold),
      );
    }
    // Horizontal A-frame tie-girders & gusset plates
    mesh.push(
      ...beam([x, -0.74, 1.22], [x, 0.74, 1.22], 0.062, M.gold),
      ...box([x - 0.065, -0.16, AXLE_Z - 0.16], [x + 0.065, 0.16, AXLE_Z + 0.16], M.darkSteel),
    );
  }

  // Elevated hub maintenance catwalk, safety railing & drive motor machinery housings at the axle!
  mesh.push(
    // Heavy main forged-steel drive axle shaft
    ...beam([-0.48, 0, AXLE_Z], [0.48, 0, AXLE_Z], 0.135, M.chrome),
    // Twin exterior electric drive motor drums & brass gearboxes mounted on tower peaks
    ...[-0.44, 0.44].flatMap((mx) => [
      ...cylinder(mx, 0, AXLE_Z - 0.14, AXLE_Z + 0.14, 0.13, 0.13, 8, M.crimson, {
        capBottom: true,
      }),
      ...box([mx - 0.075, -0.22, AXLE_Z + 0.06], [mx + 0.075, 0.22, AXLE_Z + 0.22], M.darkSteel),
      // Maintenance catwalk grated platform & yellow safety railing at hub level
      ...box([mx - 0.06, -0.34, AXLE_Z - 0.24], [mx + 0.06, 0.34, AXLE_Z - 0.19], M.steel),
      ...beam([mx, -0.34, AXLE_Z - 0.04], [mx, 0.34, AXLE_Z - 0.04], 0.022, M.yellow),
      ...post(mx, -0.32, AXLE_Z - 0.2, AXLE_Z - 0.03, 0.016, M.yellow),
      ...post(mx, 0.32, AXLE_Z - 0.2, AXLE_Z - 0.03, 0.016, M.yellow),
      // Glowing hub aviation warning beacon
      ...dome(
        mx,
        0,
        AXLE_Z + 0.21,
        0.055,
        0.05,
        3,
        6,
        frame >= 0 && frame % 2 === 0 ? M.redGlow : M.warmGlow,
      ),
    ]),
  );

  // Rotating counterweighted enclosed looping ship!
  const angle = frame < 0 ? 0 : SWING[frame]!;
  mesh.push(...rotateX(shipAndBoom(frame >= 0), angle, 0, AXLE_Z));

  return mesh;
}

export const model = animatedRide('Swinging Inverter Ship', swingingInverterShip);
