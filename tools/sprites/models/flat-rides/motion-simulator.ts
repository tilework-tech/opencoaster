import { beam, box, cylinder, loft, polygon, quad, rotateX, rotateY } from '../../mesh';
import type { Mesh, Vec3 } from '../../mesh';
import { animatedRide } from '../rides/common';
import { M, TAU, dome, post, railSegment, steppedPlinth } from './parts';

const BASE_Z = 0.09;
const PEDESTAL_TOP = 0.28;
const PIVOT_Z = 0.68;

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

/** Sculpted aerodynamic sci-fi capsule fuselage with ribbed hull plates, visor, winglets, thrusters & beacons. */
function sciFiCapsule(frame: number): Mesh {
  const out: Mesh = [];
  const zMid = PIVOT_Z + 0.34;

  // Faceted octagonal fuselage cross-section along Y (back -0.58 to nose +0.62)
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

  // Loft hull sections with alternating pearl-white & brushed-steel panels
  for (let i = 0; i + 1 < stations.length; i++) {
    const secA = ringOf(stations[i]!);
    const secB = ringOf(stations[i + 1]!);
    const hullMat = i === 1 || i === 2 ? M.white : M.chrome;
    out.push(...loft(secA, secB, hullMat));
  }
  // Close nose cap & rear bulkhead
  const noseRing = ringOf(stations.at(-1)!).slice(0, -1);
  const rearRing = ringOf(stations[0]!).slice(0, -1);
  out.push(...polygon(noseRing, M.navy), ...polygon(rearRing, M.darkSteel));

  // Raised ribbed hull armor plates wrapping over the mid-fuselage spine & flanks
  for (const ry of [-0.26, -0.06, 0.14]) {
    out.push(
      ...box([-0.555, ry - 0.045, PIVOT_Z + 0.14], [0.555, ry + 0.045, PIVOT_Z + 0.54], M.steel),
      ...box([-0.34, ry - 0.05, PIVOT_Z + 0.64], [0.34, ry + 0.05, PIVOT_Z + 0.72], M.navy),
    );
  }

  // Cobalt-blue aerodynamic racing stripe & recessed flank intake vents
  for (const side of [-1, 1]) {
    out.push(
      ...box([side * 0.51, -0.34, PIVOT_Z + 0.22], [side * 0.565, 0.34, PIVOT_Z + 0.34], M.blue),
      // Side cooling intake louvered pod
      ...box(
        [side * 0.52, -0.32, PIVOT_Z + 0.36],
        [side * 0.59, -0.02, PIVOT_Z + 0.5],
        M.darkSteel,
      ),
      ...box([side * 0.57, -0.28, PIVOT_Z + 0.4], [side * 0.6, -0.06, PIVOT_Z + 0.47], M.cyanGlow),
      // Swept sci-fi lateral stabilizer winglets
      ...quad(
        [
          [side * 0.5, -0.36, PIVOT_Z + 0.18],
          [side * 0.76, -0.46, PIVOT_Z + 0.14],
          [side * 0.72, -0.14, PIVOT_Z + 0.22],
          [side * 0.5, -0.06, PIVOT_Z + 0.24],
        ],
        M.navy,
      ),
      ...beam(
        [side * 0.76, -0.46, PIVOT_Z + 0.14],
        [side * 0.72, -0.14, PIVOT_Z + 0.22],
        0.032,
        M.orange,
      ),
    );
  }

  // Wrap-around angled glossy cockpit visor & cyan instrument glow strip on the nose (+y)
  out.push(
    ...quad(
      [
        [-0.36, 0.39, PIVOT_Z + 0.54],
        [0.36, 0.39, PIVOT_Z + 0.54],
        [0.24, 0.57, PIVOT_Z + 0.37],
        [-0.24, 0.57, PIVOT_Z + 0.37],
      ],
      M.glass,
    ),
    // Visor specular highlight streak
    ...quad(
      [
        [-0.28, 0.43, PIVOT_Z + 0.52],
        [-0.08, 0.43, PIVOT_Z + 0.52],
        [-0.14, 0.54, PIVOT_Z + 0.4],
        [-0.22, 0.54, PIVOT_Z + 0.4],
      ],
      M.foam,
    ),
    // Nose bumper cowling & twin landing/beacon headlights
    ...box([-0.24, 0.55, PIVOT_Z + 0.16], [0.24, 0.62, PIVOT_Z + 0.26], M.orange),
    ...box([-0.28, 0.49, PIVOT_Z + 0.22], [-0.18, 0.59, PIVOT_Z + 0.3], M.lit),
    ...box([0.18, 0.49, PIVOT_Z + 0.22], [0.28, 0.59, PIVOT_Z + 0.3], M.lit),
  );

  // Dorsal spine fin, sensor housing & pulsing beacon lights
  const beaconMat = frame >= 0 && frame % 2 === 0 ? M.redGlow : M.warmGlow;
  out.push(
    ...box([-0.14, -0.34, PIVOT_Z + 0.67], [0.14, 0.2, PIVOT_Z + 0.77], M.steel),
    ...polygon(
      [
        [-0.025, -0.48, PIVOT_Z + 0.62],
        [-0.025, -0.14, PIVOT_Z + 0.76],
        [-0.025, -0.42, PIVOT_Z + 0.9],
      ],
      M.orange,
    ),
    ...polygon(
      [
        [0.025, -0.48, PIVOT_Z + 0.62],
        [0.025, -0.14, PIVOT_Z + 0.76],
        [0.025, -0.42, PIVOT_Z + 0.9],
      ],
      M.orange,
    ),
    ...beam([0, -0.42, PIVOT_Z + 0.9], [0, -0.14, PIVOT_Z + 0.76], 0.036, M.navy),
    // Dorsal pulsing beacon dome
    ...dome(0, 0.12, PIVOT_Z + 0.76, 0.065, 0.065, 3, 8, beaconMat),
    ...dome(0, -0.42, PIVOT_Z + 0.89, 0.045, 0.045, 3, 6, frame >= 0 ? M.cyanGlow : M.white),
  );

  // Twin recessed rear thruster nozzles with glowing plasma cores (-y)
  for (const tx of [-0.19, 0.19]) {
    out.push(
      ...box([tx - 0.12, -0.62, zMid - 0.12], [tx + 0.12, -0.52, zMid + 0.12], M.darkSteel),
      ...box(
        [tx - 0.085, -0.64, zMid - 0.085],
        [tx + 0.085, -0.59, zMid + 0.085],
        frame >= 0 ? M.cyanGlow : M.glass,
      ),
    );
  }
  // Bottom hydraulic gimbal mounting chassis plate
  out.push(...box([-0.4, -0.34, PIVOT_Z - 0.05], [0.4, 0.34, PIVOT_Z + 0.02], M.darkSteel));
  return out;
}

/** Motion Simulator, 2 x 2: detailed hydraulic-strut sci-fi capsule with thruster vents, ribbed hull & boarding gangway. */
export function motionSimulator(frame: number): Mesh {
  const mesh: Mesh = [
    // Stepped industrial motion-bay plinth with hazard border
    ...steppedPlinth(1.94, 1.94, BASE_Z, M.darkSteel, M.asphalt, M.gold),
    // Octagonal steel hydraulic motion base ring & central manifold hub
    ...cylinder(0, 0, BASE_Z, BASE_Z + 0.08, 0.62, 0.56, 8, M.steel),
    ...cylinder(0, 0, BASE_Z + 0.08, PEDESTAL_TOP, 0.34, 0.28, 8, M.darkSteel),
  ];

  // Hydraulic fluid accumulator tanks & pressure pipes on the back-left corner
  for (const ty of [-0.54, -0.32]) {
    mesh.push(
      ...cylinder(-0.72, ty, BASE_Z, BASE_Z + 0.32, 0.09, 0.09, 8, M.orange),
      ...dome(-0.72, ty, BASE_Z + 0.32, 0.09, 0.05, 3, 8, M.steel),
      ...beam([-0.66, ty, BASE_Z + 0.12], [-0.32, ty * 0.5, BASE_Z + 0.16], 0.028, M.darkSteel),
    );
  }

  // Perimeter yellow/steel safety stanchions on the front-left corner
  mesh.push(
    ...railSegment([-0.86, 0.86, BASE_Z], [-0.24, 0.86, BASE_Z], 0.22, 2, M.steel, M.yellow),
    ...railSegment([-0.86, 0.86, BASE_Z], [-0.86, 0.16, BASE_Z], 0.22, 2, M.steel, M.yellow),
  );

  // Detailed steel boarding gangway & operator platform on the +x side
  mesh.push(
    // Elevated boarding deck & support legs
    ...box([0.58, -0.32, 0.34], [0.92, 0.32, 0.4], M.steel),
    ...post(0.62, -0.28, BASE_Z, 0.35, 0.032, M.darkSteel),
    ...post(0.62, 0.28, BASE_Z, 0.35, 0.032, M.darkSteel),
    ...post(0.88, -0.28, BASE_Z, 0.35, 0.032, M.darkSteel),
    ...post(0.88, 0.28, BASE_Z, 0.35, 0.032, M.darkSteel),
    // Stepped metal boarding stair treads climbing from +y to the gangway deck
    ...box([0.62, 0.32, BASE_Z], [0.9, 0.46, 0.32], M.darkSteel),
    ...box([0.62, 0.46, BASE_Z], [0.9, 0.62, 0.24], M.steel),
    ...box([0.62, 0.62, BASE_Z], [0.9, 0.78, 0.16], M.darkSteel),
    // Gangway safety handrails & glowing boarding beacon post
    ...railSegment([0.9, -0.3, 0.4], [0.9, 0.3, 0.4], 0.24, 2, M.steel, M.yellow),
    ...railSegment([0.6, -0.3, 0.4], [0.9, -0.3, 0.4], 0.24, 1, M.steel, M.yellow),
    ...beam([0.9, 0.3, 0.64], [0.9, 0.78, BASE_Z + 0.24], 0.024, M.yellow),
    ...post(0.6, 0.32, 0.4, 0.68, 0.022, M.steel),
    ...box([0.57, 0.29, 0.67], [0.63, 0.35, 0.73], frame >= 0 ? M.cyanGlow : M.warmGlow),
  );

  // 6-DOF articulated Stewart-platform hydraulic struts tracking pod pitch & roll!
  const [pitch, roll] = frame < 0 ? [0, 0] : POSES[frame]!;
  const podMesh = rotateY(rotateX(sciFiCapsule(frame), roll, 0, PIVOT_Z), pitch, 0, PIVOT_Z);
  mesh.push(...podMesh);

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
      // Lower ball-joint clevis mount
      ...box(
        [bx - 0.04, by - 0.04, BASE_Z + 0.04],
        [bx + 0.04, by + 0.04, BASE_Z + 0.12],
        M.darkSteel,
      ),
      // Thick orange outer hydraulic actuator cylinder sleeve
      ...beam([bx, by, BASE_Z + 0.08], [midX, midY, midZ], 0.072, M.orange),
      // Gleaming chrome telescopic inner piston rod
      ...beam([midX, midY, midZ], [tx0, ty0, topZ], 0.04, M.chrome),
    );
  }

  return mesh;
}

export const model = animatedRide('Motion Simulator', motionSimulator);
