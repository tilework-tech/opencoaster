import type { TrackPieceDef } from '../../../src/sim/track/track-types';
import { beam, box, cylinder, loft, material } from '../mesh';
import type { Mesh, Vec3 } from '../mesh';
import { ramp } from '../palette';
import { offsetPoint, orientVehicle, pieceFrames, toLevels } from './coaster';
import { HEADLAMP_MAT, loftStations } from './transport-track';
import type { CarPitch, TransportStyle } from './transport-track';

const mat = (name: string, options?: Parameters<typeof material>[1]) =>
  material(ramp(name), options);

const CONCRETE = mat('white', { finish: 'masonry' });
const CONCRETE_SHADE = mat('stone', { finish: 'masonry' });
const STEEL = mat('steel', { finish: 'metal' });
const DARK_STEEL = mat('gloom', { finish: 'metal' });
const BODY_WHITE = mat('white', { finish: 'paint' });
const STRIPE_BLUE = mat('blue', { finish: 'paint' });
const ACCENT_CYAN = mat('signal', { finish: 'paint' });
const GLASS = mat('glass', { finish: 'glass' });
const TRIM_YELLOW = mat('yellow', { finish: 'metal' });

/**
 * Sculpted concrete box-girder beamway with chamfered shoulders, recessed concrete webs,
 * side steel guide rails, top traction plate, and tapered concrete piers with T-cap corbels.
 */
export function monorailTrack(piece: TrackPieceDef): Mesh {
  const frames = pieceFrames(piece);
  const mesh: Mesh = [];

  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i]!;
    const next = frames[i + 1];

    if (next) {
      // Sculpted chamfered concrete box-girder cross-section
      const girder = (f: typeof frame): Vec3[] => [
        offsetPoint(f, -0.062, -0.092),
        offsetPoint(f, -0.078, -0.065),
        offsetPoint(f, -0.078, 0.008),
        offsetPoint(f, -0.064, 0.025),
        offsetPoint(f, 0.064, 0.025),
        offsetPoint(f, 0.078, 0.008),
        offsetPoint(f, 0.078, -0.065),
        offsetPoint(f, 0.062, -0.092),
        offsetPoint(f, -0.062, -0.092),
      ];
      mesh.push(...loft(girder(frame), girder(next), CONCRETE));

      // Top steel running traction plate
      mesh.push(
        ...beam(offsetPoint(frame, 0, 0.03), offsetPoint(next, 0, 0.03), 0.075, STEEL, 0.012),
      );

      // Side steel guide & power busbar rails running along both girder flanks
      for (const side of [-1, 1]) {
        mesh.push(
          ...beam(
            offsetPoint(frame, side * 0.084, -0.018),
            offsetPoint(next, side * 0.084, -0.018),
            0.014,
            STEEL,
            0.016,
          ),
          ...beam(
            offsetPoint(frame, side * 0.083, -0.056),
            offsetPoint(next, side * 0.083, -0.056),
            0.012,
            STRIPE_BLUE,
            0.012,
          ),
        );
      }
    }

    // Tapered concrete piers placed at interior sample points (keeps tile-seam clipping clean)
    const isPier =
      frames.length <= 5
        ? i === Math.floor(frames.length / 2)
        : i > 0 && i < frames.length - 1 && i % 4 === 2;
    if (isPier) {
      const [px, py, pz] = frame.position;
      const capBottom = pz - 0.125;
      const capTop = pz - 0.085;
      // Flared concrete T-cap corbel cradling the box-girder
      mesh.push(
        ...beam(
          offsetPoint(frame, -0.09, -0.098),
          offsetPoint(frame, 0.09, -0.098),
          0.06,
          CONCRETE_SHADE,
          0.036,
        ),
      );
      if (capBottom > 0.01) {
        // Tapered octagonal concrete pier shaft + stepped plinth base
        mesh.push(
          ...cylinder(px, py, 0.025, capTop, 0.048, 0.038, 8, CONCRETE_SHADE),
          ...box([px - 0.068, py - 0.068, 0], [px + 0.068, py + 0.068, 0.032], CONCRETE),
        );
      }
    }
  }

  return toLevels(mesh);
}

/** Cross-section of the streamlined retro-futuristic monorail car straddling the beamway. */
function fuselageSection(
  x: number,
  halfW: number,
  skirtZ: number,
  beltZ: number,
  eaveZ: number,
  crownZ: number,
): Vec3[] {
  return [
    [x, -halfW * 0.88, skirtZ],
    [x, -halfW, beltZ],
    [x, -halfW * 0.94, eaveZ],
    [x, -halfW * 0.62, crownZ],
    [x, halfW * 0.62, crownZ],
    [x, halfW * 0.94, eaveZ],
    [x, halfW, beltZ],
    [x, halfW * 0.88, skirtZ],
    [x, -halfW * 0.88, skirtZ],
  ];
}

/**
 * Sleek streamlined retro-futuristic articulated monorail train straddling the beamway,
 * with panoramic wrap-around nose windshield, roof AC/fin pods, recessed passenger windows,
 * painted racing stripe, lower beam-straddling bogie skirts, and glowing twin headlights.
 */
function monorailTrain(): Mesh {
  const mesh: Mesh = [];

  // ---- 1. LEAD STREAMLINED MOTOR COACH (x = -0.01 .. +0.28) ----
  const leadStations: Vec3[][] = [
    fuselageSection(-0.015, 0.096, 0.015, 0.075, 0.198, 0.228),
    fuselageSection(0.145, 0.096, 0.015, 0.075, 0.198, 0.228),
    fuselageSection(0.218, 0.084, 0.02, 0.08, 0.175, 0.202),
    fuselageSection(0.268, 0.048, 0.035, 0.082, 0.125, 0.142),
    fuselageSection(0.288, 0.018, 0.058, 0.082, 0.098, 0.106),
  ];
  mesh.push(
    ...loftStations(leadStations, BODY_WHITE, {
      capStart: STEEL,
      capEnd: STRIPE_BLUE,
    }),
  );

  // ---- 2. FLEXIBLE RIBBED ARTICULATION BELLOWS (x = -0.055 .. -0.012) ----
  mesh.push(
    ...box([-0.055, -0.078, 0.032], [-0.012, 0.078, 0.208], DARK_STEEL),
    ...box([-0.044, -0.082, 0.036], [-0.036, 0.082, 0.212], STEEL),
    ...box([-0.028, -0.082, 0.036], [-0.02, 0.082, 0.212], STEEL),
  );

  // ---- 3. TRAILING ARTICULATED PASSENGER COACH (x = -0.275 .. -0.052) ----
  const trailStations: Vec3[][] = [
    fuselageSection(-0.275, 0.062, 0.03, 0.08, 0.152, 0.176),
    fuselageSection(-0.235, 0.092, 0.018, 0.076, 0.195, 0.224),
    fuselageSection(-0.052, 0.096, 0.015, 0.075, 0.198, 0.228),
  ];
  mesh.push(
    ...loftStations(trailStations, BODY_WHITE, {
      capStart: STRIPE_BLUE,
      capEnd: STEEL,
    }),
  );

  // ---- 4. LOWER BEAM-STRADDLING BOGIE SKIRTS (grip both flanks of concrete girder) ----
  for (const [x0, x1] of [
    [-0.235, -0.06],
    [0.0, 0.21],
  ] as const) {
    for (const side of [-1, 1]) {
      const yIn = side * 0.082;
      const yOut = side * 0.104;
      mesh.push(
        ...box([x0, Math.min(yIn, yOut), -0.048], [x1, Math.max(yIn, yOut), 0.042], STRIPE_BLUE),
        // Dark recessed bogie inspection grille
        ...box(
          [x0 + 0.025, Math.min(yIn, yOut) - 0.002, -0.035],
          [x1 - 0.025, Math.max(yIn, yOut) + 0.002, -0.005],
          DARK_STEEL,
        ),
      );
    }
  }

  // ---- 5. BOLD PAINTED RACING STRIPE & CYAN PINSTRIPE ALONG BOTH SIDES ----
  for (const [x0, x1] of [
    [-0.245, -0.052],
    [-0.014, 0.232],
  ] as const) {
    mesh.push(
      ...box([x0, -0.102, 0.07], [x1, 0.102, 0.105], STRIPE_BLUE),
      ...box([x0, -0.104, 0.104], [x1, 0.104, 0.118], ACCENT_CYAN),
    );
  }
  // Nose stripe wrap & glowing dual headlights
  mesh.push(
    ...box([0.228, -0.076, 0.072], [0.275, 0.076, 0.102], STRIPE_BLUE),
    ...box([0.268, -0.048, 0.076], [0.285, -0.018, 0.098], HEADLAMP_MAT),
    ...box([0.268, 0.018, 0.076], [0.285, 0.048, 0.098], HEADLAMP_MAT),
  );

  // ---- 6. PANORAMIC WRAP-AROUND NOSE WINDSHIELD ----
  const windStations: Vec3[][] = [
    [
      [0.148, -0.094, 0.122],
      [0.148, -0.088, 0.196],
      [0.148, 0.088, 0.196],
      [0.148, 0.094, 0.122],
    ],
    [
      [0.224, -0.084, 0.115],
      [0.214, -0.075, 0.178],
      [0.214, 0.075, 0.178],
      [0.224, 0.084, 0.115],
    ],
    [
      [0.266, -0.046, 0.108],
      [0.252, -0.04, 0.146],
      [0.252, 0.04, 0.146],
      [0.266, 0.046, 0.108],
    ],
  ];
  mesh.push(...loftStations(windStations, GLASS));

  // ---- 7. RECESSED PASSENGER WINDOWS WITH CRISP WHITE MULLION PILLARS ----
  for (const [wx0, wx1] of [
    [-0.22, -0.15],
    [-0.132, -0.066],
    [0.005, 0.07],
    [0.088, 0.145],
  ] as const) {
    mesh.push(...box([wx0, -0.1, 0.128], [wx1, 0.1, 0.19], GLASS));
    // Crisp metallic window frame sill
    mesh.push(...box([wx0 - 0.004, -0.102, 0.122], [wx1 + 0.004, 0.102, 0.13], STEEL));
  }

  // ---- 8. ROOF AC PODS & RETRO-FUTURISTIC AERODYNAMIC DORSAL FIN ----
  for (const [ax0, ax1] of [
    [-0.195, -0.095],
    [0.018, 0.125],
  ] as const) {
    mesh.push(
      ...box([ax0, -0.048, 0.224], [ax1, 0.048, 0.246], STEEL),
      ...box([ax0 + 0.012, -0.036, 0.244], [ax1 - 0.012, 0.036, 0.254], BODY_WHITE),
    );
  }
  // Swept dorsal roof fin along centerline
  mesh.push(
    ...box([-0.248, -0.011, 0.21], [-0.195, 0.011, 0.268], STRIPE_BLUE),
    ...box([-0.246, -0.013, 0.26], [-0.205, 0.013, 0.274], TRIM_YELLOW),
    ...box([0.125, -0.009, 0.22], [0.18, 0.009, 0.25], ACCENT_CYAN),
  );

  return mesh;
}

export const MONORAIL_STYLE: TransportStyle = {
  style: 'monorail',
  track: monorailTrack,
  car: (heading: number, pitch: CarPitch) => orientVehicle(monorailTrain(), heading, pitch),
};
