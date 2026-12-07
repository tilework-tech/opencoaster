import type { TrackPieceDef } from '../../../src/sim/track/track-types';
import { beam, box, cylinder, loft, material } from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import { ramp } from '../palette';
import { offsetPoint, orientVehicle, pieceFrames, toLevels } from './coaster';
import { HEADLAMP_MAT, loftStations } from './transport-track';
import type { CarPitch, TransportStyle } from './transport-track';

const mat = (name: string, options?: Parameters<typeof material>[1]) =>
  material(ramp(name), options);

type Rgb3 = readonly [number, number, number];

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function aeroPaint(rampName: string, rgb: Rgb3, gloss = 0.82): Material {
  return material(ramp(rampName), {
    finish: 'paint',
    rgbShader: (_p, normal, ndotl) => {
      const spec = Math.pow(Math.max(0, ndotl), 2.8) * gloss * 54 + Math.max(0, normal[2]) * 14;
      return [
        clamp255(rgb[0] + spec * 1.04),
        clamp255(rgb[1] + spec * 0.98),
        clamp255(rgb[2] + spec * 0.9),
      ];
    },
  });
}

function brushedChrome(rampName: string, rgb: Rgb3, sheen = 0.88): Material {
  return material(ramp(rampName), {
    finish: 'metal',
    rgbShader: (p, normal, ndotl) => {
      const band = Math.sin(p[0] * 34 + p[2] * 24) * 6;
      const glint = Math.pow(Math.max(0, ndotl), 2.2) * sheen * 64 + Math.max(0, normal[2]) * 16;
      return [
        clamp255(rgb[0] + band + glint),
        clamp255(rgb[1] + band + glint * 0.98),
        clamp255(rgb[2] + band + glint * 0.94),
      ];
    },
  });
}

function tintedAeroGlass(): Material {
  return material(ramp('glass'), {
    finish: 'glass',
    rgbShader: (p, normal, ndotl) => {
      const glintBand = Math.sin(p[0] * 18 + p[1] * 20 - p[2] * 28);
      const streak = glintBand > 0.72 ? (glintBand - 0.72) * 180 : 0;
      const spec = Math.pow(Math.max(0, ndotl), 2.4) * 44 + Math.max(0, normal[2]) * 18;
      return [
        clamp255(36 + spec * 0.85 + streak * 0.82),
        clamp255(64 + spec * 0.95 + streak * 0.95),
        clamp255(104 + spec * 1.1 + streak),
      ];
    },
  });
}

const CONCRETE = mat('white', { finish: 'masonry' });
const CONCRETE_SHADE = mat('stone', { finish: 'masonry' });
const STEEL = brushedChrome('steel', [158, 172, 190], 0.8);
const CHROME = brushedChrome('white', [206, 218, 232], 0.95);
const DARK_STEEL = brushedChrome('gloom', [44, 52, 66], 0.45);
const BODY_PEARL = aeroPaint('white', [236, 240, 244], 0.86);
const STRIPE_BLUE = aeroPaint('blue', [38, 102, 192], 0.84);
const ACCENT_CRIMSON = aeroPaint('red', [210, 56, 58], 0.82);
const GLASS = tintedAeroGlass();
const TAIL_GLOW = material(ramp('red'), {
  fixedLevel: 4,
  selfLitRgb: true,
  rgbShader: () => [255, 92, 76],
});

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

/** Smooth 10-point aerodynamic fuselage cross-section straddling the beamway. */
function fuselageSection(
  x: number,
  halfW: number,
  skirtZ: number,
  beltZ: number,
  shoulderZ: number,
  eaveZ: number,
  crownZ: number,
): Vec3[] {
  return [
    [x, -halfW * 0.86, skirtZ],
    [x, -halfW * 1.02, beltZ],
    [x, -halfW, shoulderZ],
    [x, -halfW * 0.88, eaveZ],
    [x, -halfW * 0.52, crownZ],
    [x, halfW * 0.52, crownZ],
    [x, halfW * 0.88, eaveZ],
    [x, halfW, shoulderZ],
    [x, halfW * 1.02, beltZ],
    [x, halfW * 0.86, skirtZ],
    [x, -halfW * 0.86, skirtZ],
  ];
}

/**
 * Sleek streamlined chrome-and-pearl aerodynamic monorail train straddling the concrete girder,
 * featuring a smoothly sculpted bullet nose, tinted wraparound cockpit canopy with sunlit sky
 * reflection, flush panoramic passenger windows with aluminum frames, sapphire & crimson metallic
 * livery stripe, low-profile chrome roof HVAC fairing, and brushed-steel lower bogie skirts.
 */
function monorailTrain(): Mesh {
  const mesh: Mesh = [];

  // ---- 1. LEAD AERODYNAMIC BULLET MOTOR COACH (x = -0.015 .. +0.305) ----
  const leadStations: Vec3[][] = [
    fuselageSection(-0.015, 0.098, 0.016, 0.072, 0.132, 0.194, 0.226),
    fuselageSection(0.145, 0.098, 0.016, 0.072, 0.132, 0.194, 0.226),
    fuselageSection(0.218, 0.088, 0.022, 0.078, 0.128, 0.174, 0.2),
    fuselageSection(0.268, 0.06, 0.034, 0.08, 0.114, 0.142, 0.158),
    fuselageSection(0.298, 0.028, 0.052, 0.08, 0.096, 0.11, 0.118),
    fuselageSection(0.312, 0.012, 0.066, 0.078, 0.088, 0.094, 0.098),
  ];
  mesh.push(
    ...loftStations(leadStations, BODY_PEARL, {
      capStart: DARK_STEEL,
      capEnd: CHROME,
    }),
  );

  // ---- 2. FLUSH ARTICULATED ACCORDION BELLOWS (x = -0.054 .. -0.014) ----
  mesh.push(
    ...box([-0.054, -0.082, 0.032], [-0.014, 0.082, 0.208], DARK_STEEL),
    ...box([-0.044, -0.086, 0.038], [-0.036, 0.086, 0.212], STEEL),
    ...box([-0.028, -0.086, 0.038], [-0.02, 0.086, 0.212], STEEL),
  );

  // ---- 3. TRAILING STREAMLINED PASSENGER COACH (x = -0.285 .. -0.052) ----
  const trailStations: Vec3[][] = [
    fuselageSection(-0.288, 0.058, 0.034, 0.078, 0.116, 0.152, 0.172),
    fuselageSection(-0.242, 0.094, 0.02, 0.074, 0.13, 0.192, 0.222),
    fuselageSection(-0.052, 0.098, 0.016, 0.072, 0.132, 0.194, 0.226),
  ];
  mesh.push(
    ...loftStations(trailStations, BODY_PEARL, {
      capStart: CHROME,
      capEnd: DARK_STEEL,
    }),
  );

  // ---- 4. BRUSHED-CHROME LOWER BEAM-STRADDLING BOGIE SKIRTS ----
  for (const [x0, x1] of [
    [-0.242, -0.058],
    [-0.004, 0.224],
  ] as const) {
    for (const side of [-1, 1]) {
      const yIn = side * 0.082;
      const yOut = side * 0.106;
      mesh.push(
        ...box([x0, Math.min(yIn, yOut), -0.048], [x1, Math.max(yIn, yOut), 0.044], STEEL),
        ...box(
          [x0, Math.min(yIn, yOut) - 0.002, 0.032],
          [x1, Math.max(yIn, yOut) + 0.002, 0.046],
          CHROME,
        ),
        // Dark recessed bogie cooling vents
        ...box(
          [x0 + 0.024, Math.min(yIn, yOut) - 0.003, -0.034],
          [x1 - 0.024, Math.max(yIn, yOut) + 0.003, -0.004],
          DARK_STEEL,
        ),
      );
    }
  }

  // ---- 5. METALLIC SAPPHIRE & CRIMSON RACING LIVERY STRIPE + TWIN LED HEADLIGHTS ----
  for (const [x0, x1] of [
    [-0.252, -0.052],
    [-0.014, 0.244],
  ] as const) {
    mesh.push(
      ...box([x0, -0.104, 0.068], [x1, 0.104, 0.102], STRIPE_BLUE),
      ...box([x0, -0.106, 0.102], [x1, 0.106, 0.114], ACCENT_CRIMSON),
      ...box([x0, -0.105, 0.06], [x1, 0.105, 0.068], CHROME),
    );
  }
  // Curved nose accent wrap + twin glowing headlights + tail marker strip
  mesh.push(
    ...box([0.236, -0.074, 0.07], [0.292, 0.074, 0.098], STRIPE_BLUE),
    ...box([0.278, -0.048, 0.074], [0.302, -0.018, 0.096], HEADLAMP_MAT),
    ...box([0.278, 0.018, 0.074], [0.302, 0.048, 0.096], HEADLAMP_MAT),
    ...box([-0.292, -0.044, 0.078], [-0.278, 0.044, 0.096], TAIL_GLOW),
  );

  // ---- 6. PANORAMIC WRAP-AROUND TINTED COCKPIT CANOPY ----
  const windStations: Vec3[][] = [
    [
      [0.148, -0.096, 0.12],
      [0.148, -0.088, 0.194],
      [0.148, 0.088, 0.194],
      [0.148, 0.096, 0.12],
    ],
    [
      [0.228, -0.086, 0.114],
      [0.218, -0.076, 0.176],
      [0.218, 0.076, 0.176],
      [0.228, 0.086, 0.114],
    ],
    [
      [0.274, -0.052, 0.104],
      [0.26, -0.044, 0.144],
      [0.26, 0.044, 0.144],
      [0.274, 0.052, 0.104],
    ],
  ];
  mesh.push(...loftStations(windStations, GLASS));

  // ---- 7. FLUSH PANORAMIC PASSENGER WINDOWS WITH BRUSHED ALUMINUM FRAMES ----
  for (const [wx0, wx1] of [
    [-0.23, -0.152],
    [-0.138, -0.066],
    [0.002, 0.072],
    [0.086, 0.146],
  ] as const) {
    mesh.push(
      ...box([wx0, -0.098, 0.128], [wx1, 0.098, 0.184], GLASS),
      ...box([wx0 - 0.004, -0.1, 0.122], [wx1 + 0.004, 0.1, 0.129], CHROME),
      ...box([wx0 - 0.004, -0.1, 0.183], [wx1 + 0.004, 0.1, 0.19], CHROME),
    );
  }

  // ---- 8. SLEEK LOW-PROFILE BRUSHED-CHROME ROOF FAIRING & HVAC PODS ----
  for (const [ax0, ax1] of [
    [-0.205, -0.086],
    [0.012, 0.138],
  ] as const) {
    mesh.push(
      ...box([ax0, -0.048, 0.222], [ax1, 0.048, 0.238], CHROME),
      ...box([ax0 + 0.014, -0.028, 0.236], [ax1 - 0.014, 0.028, 0.246], STEEL),
    );
  }
  // Subtle chrome dorsal aero rib running smoothly down the spine
  mesh.push(
    ...box([-0.22, -0.01, 0.224], [-0.07, 0.01, 0.244], CHROME),
    ...box([0.004, -0.01, 0.224], [0.168, 0.01, 0.244], CHROME),
  );

  return mesh;
}

export const MONORAIL_STYLE: TransportStyle = {
  style: 'monorail',
  track: monorailTrack,
  car: (heading: number, pitch: CarPitch) => orientVehicle(monorailTrain(), heading, pitch),
};
