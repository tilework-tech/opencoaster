import type { TrackPieceDef } from '../../../src/sim/track/track-types';
import { beam, box, cylinder, material } from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import { ramp } from '../palette';
import { orientVehicle } from './coaster';
import { offsetPoint, pieceFrames, toLevels } from './coaster/frames';
import { loftStations, seatedPassenger, yCylinder } from './transport-track';
import type { CarPitch, TransportStyle } from './transport-track';

type Rgb3 = readonly [number, number, number];

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function chairPaint(rampName: string, rgb: Rgb3, gloss = 0.72): Material {
  return material(ramp(rampName), {
    finish: 'paint',
    rgbShader: (_p, normal, ndotl) => {
      const spec = Math.pow(Math.max(0, ndotl), 2.8) * gloss * 48 + Math.max(0, normal[2]) * 12;
      return [
        clamp255(rgb[0] + spec),
        clamp255(rgb[1] + spec * 0.96),
        clamp255(rgb[2] + spec * 0.88),
      ];
    },
  });
}

function chairMetal(rampName: string, rgb: Rgb3, sheen = 0.84): Material {
  return material(ramp(rampName), {
    finish: 'metal',
    rgbShader: (_p, normal, ndotl) => {
      const glint = Math.pow(Math.max(0, ndotl), 2.3) * sheen * 56 + Math.max(0, normal[2]) * 14;
      return [
        clamp255(rgb[0] + glint),
        clamp255(rgb[1] + glint * 0.97),
        clamp255(rgb[2] + glint * 0.9),
      ];
    },
  });
}

const mat = (name: string, options?: Parameters<typeof material>[1]) =>
  material(ramp(name), options);

const STEEL = chairMetal('steel', [166, 178, 194], 0.84);
const DARK_STEEL = chairMetal('gloom', [48, 54, 68], 0.48);
const STONE = mat('stone', { finish: 'masonry' });
const YELLOW = chairMetal('yellow', [232, 188, 56], 0.88);
const RED = chairPaint('red', [206, 52, 50], 0.78);
const WHITE = chairPaint('white', [242, 238, 228], 0.65);
const BLUE = chairPaint('blue', [48, 118, 206], 0.78);
const WOOD = material(ramp('timber'), {
  finish: 'wood',
  rgbShader: (p, normal, ndotl) => {
    const slat = Math.abs(Math.floor(p[0] * 56)) % 2 === 0 ? 10 : -8;
    const spec = Math.pow(Math.max(0, ndotl), 3.2) * 20 + Math.max(0, normal[2]) * 6;
    return [
      clamp255(188 + slat + spec),
      clamp255(140 + slat + spec * 0.88),
      clamp255(86 + slat + spec * 0.65),
    ];
  },
});
const SKIN = chairPaint('skin', [238, 188, 152], 0.15);
const HAIR_DARK = chairPaint('gloom', [44, 34, 38], 0.2);
const HAIR_BROWN = chairPaint('wood', [118, 68, 40], 0.2);
const JACKET_A = chairPaint('blue', [50, 128, 208], 0.45);
const JACKET_B = chairPaint('orange', [232, 124, 48], 0.45);

const CABLE_Z = 0.2;
const RETURN_OFFSET = -0.14;

/**
 * Detailed lattice steel ski-lift pylons with concrete plinth footings, 4-leg tapered lattice
 * truss shafts, crossarm beams with knee braces, multi-wheel sheave wheel batteries, and twin
 * parallel haul cables.
 */
export function chairliftTrack(piece: TrackPieceDef): Mesh {
  const frames = pieceFrames(piece);
  const mesh: Mesh = [];

  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i]!;
    const next = frames[i + 1];

    if (next) {
      // Twin haul cables: primary chair-carrying cable on centerline + parallel return cable
      mesh.push(
        ...beam(
          offsetPoint(frame, 0, CABLE_Z),
          offsetPoint(next, 0, CABLE_Z),
          0.02,
          DARK_STEEL,
          0.018,
        ),
        ...beam(
          offsetPoint(frame, RETURN_OFFSET, CABLE_Z),
          offsetPoint(next, RETURN_OFFSET, CABLE_Z),
          0.018,
          STEEL,
          0.016,
        ),
      );
    }

    // Place lattice steel pylon cleanly at the midpoint of each span (1 pylon per straight tile)
    const isTower =
      frames.length <= 10
        ? i === Math.floor(frames.length / 2)
        : i > 0 && i < frames.length - 1 && i % 8 === 4;
    if (isTower) {
      const pz = frame.position[2];
      const top = pz + CABLE_Z - 0.025;
      const baseZ = Math.min(0, pz - 0.02);
      const pylonCenter = offsetPoint(frame, RETURN_OFFSET * 0.5, 0);
      const cx = pylonCenter[0];
      const cy = pylonCenter[1];

      // Stepped concrete foundation plinth
      mesh.push(
        ...box([cx - 0.068, cy - 0.068, baseZ], [cx + 0.068, cy + 0.068, baseZ + 0.036], STONE),
        ...box(
          [cx - 0.052, cy - 0.052, baseZ + 0.036],
          [cx + 0.052, cy + 0.052, baseZ + 0.054],
          STEEL,
        ),
      );

      // Four tapered lattice corner legs rising from base to crossarm head
      const bHalf = 0.045;
      const tHalf = 0.024;
      const corners: readonly [number, number][] = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ];
      const legPoint = (c: readonly [number, number], frac: number): Vec3 => {
        const h = bHalf + (tHalf - bHalf) * frac;
        return [cx + c[0] * h, cy + c[1] * h, baseZ + 0.04 + (top - baseZ - 0.04) * frac];
      };
      for (const c of corners) {
        mesh.push(...beam(legPoint(c, 0), legPoint(c, 1), 0.014, STEEL));
      }
      // Diagonal X-bracing tiers up the lattice shaft
      const tiers = 3;
      for (let t = 0; t < tiers; t++) {
        const f0 = t / tiers;
        const f1 = (t + 1) / tiers;
        for (let e = 0; e < 4; e++) {
          const c0 = corners[e]!;
          const c1 = corners[(e + 1) % 4]!;
          mesh.push(
            ...beam(legPoint(c0, f0), legPoint(c1, f1), 0.008, STEEL),
            ...beam(legPoint(c1, f0), legPoint(c0, f1), 0.008, STEEL),
          );
        }
      }

      // Steel T-head crossarm spanning both cables + diagonal knee braces + service catwalk
      const armLeft = offsetPoint(frame, RETURN_OFFSET - 0.045, CABLE_Z - 0.022);
      const armRight = offsetPoint(frame, 0.048, CABLE_Z - 0.022);
      const braceAnchor = offsetPoint(frame, RETURN_OFFSET * 0.5, CABLE_Z - 0.11);
      mesh.push(
        ...beam(armLeft, armRight, 0.026, STEEL, 0.026),
        ...beam(
          offsetPoint(frame, RETURN_OFFSET - 0.04, CABLE_Z - 0.004),
          offsetPoint(frame, 0.042, CABLE_Z - 0.004),
          0.012,
          YELLOW,
          0.012,
        ),
        // Angled knee braces under crossarm
        ...beam(
          braceAnchor,
          offsetPoint(frame, RETURN_OFFSET - 0.02, CABLE_Z - 0.025),
          0.014,
          STEEL,
        ),
        ...beam(braceAnchor, offsetPoint(frame, 0.025, CABLE_Z - 0.025), 0.014, STEEL),
      );

      // Multi-wheel sheave roller batteries supporting both haul cables
      for (const cableSide of [0, RETURN_OFFSET]) {
        const barA = offsetPoint(frame, cableSide, CABLE_Z - 0.012, -0.058);
        const barB = offsetPoint(frame, cableSide, CABLE_Z - 0.012, 0.058);
        mesh.push(...beam(barA, barB, 0.015, YELLOW, 0.014));
        for (const along of [-0.042, 0, 0.042]) {
          const sheaveCenter = offsetPoint(frame, cableSide, CABLE_Z - 0.006, along);
          mesh.push(
            ...cylinder(
              sheaveCenter[0],
              sheaveCenter[1],
              sheaveCenter[2] - 0.016,
              sheaveCenter[2] + 0.016,
              0.016,
              0.016,
              8,
              YELLOW,
            ),
          );
        }
      }
    }
  }

  return toLevels(mesh);
}

/**
 * Sculpted hanging double-seat ski-lift chair with cable grip clamp, curved gooseneck hanger arm,
 * overhead weather canopy bar, cushioned double seat with backrest, pull-down safety bar,
 * hanging footrest, and two bundled-up seated riders.
 */
function chair(): Mesh {
  const mesh: Mesh = [];

  // ---- 1. CABLE GRIP CLAMP (clamped right onto haul cable at z = CABLE_Z) ----
  mesh.push(
    ...box([-0.032, -0.018, CABLE_Z - 0.012], [0.032, 0.018, CABLE_Z + 0.022], YELLOW),
    ...box([-0.018, -0.024, CABLE_Z - 0.018], [0.018, 0.024, CABLE_Z + 0.012], DARK_STEEL),
  );

  // ---- 2. CURVED GOOSENECK STEEL HANGER ARM & OVERHEAD CANOPY FRAME ----
  mesh.push(
    ...beam([0, 0, CABLE_Z - 0.01], [0, 0, 0.115], 0.016, STEEL),
    // Curved gooseneck sweeping back behind riders' heads and down to seat frame
    ...beam([0, 0, 0.118], [-0.068, 0, 0.092], 0.015, STEEL),
    ...beam([-0.068, 0, 0.092], [-0.072, 0, -0.035], 0.015, STEEL),
    // Twin diagonal hanger struts splitting to the left & right chair sides
    ...beam([-0.058, 0, 0.095], [-0.064, -0.072, 0.02], 0.011, STEEL),
    ...beam([-0.058, 0, 0.095], [-0.064, 0.072, 0.02], 0.011, STEEL),
    // Curved alpine weather-shield canopy roof atop hanger
    ...loftStations(
      [
        [
          [-0.082, -0.09, 0.104],
          [-0.082, -0.056, 0.128],
          [-0.082, 0, 0.138],
          [-0.082, 0.056, 0.128],
          [-0.082, 0.09, 0.104],
          [-0.082, -0.09, 0.104],
        ],
        [
          [0.048, -0.088, 0.106],
          [0.048, -0.054, 0.128],
          [0.048, 0, 0.136],
          [0.048, 0.054, 0.128],
          [0.048, 0.088, 0.106],
          [0.048, -0.088, 0.106],
        ],
      ],
      RED,
      { capStart: WHITE, capEnd: WHITE },
    ),
    ...beam([-0.082, -0.09, 0.104], [0.048, -0.088, 0.106], 0.012, WHITE),
    ...beam([-0.082, 0.09, 0.104], [0.048, 0.088, 0.106], 0.012, WHITE),
  );

  // ---- 3. SCULPTED DOUBLE-SEAT CHAIR BENCH, BACKREST & ARMRESTS ----
  mesh.push(
    // Tubular steel seat underframe
    ...box([-0.07, -0.082, -0.048], [0.058, 0.082, -0.032], DARK_STEEL),
    // Contoured cushioned seat pan (red cushion with timber slatted edges)
    ...box([-0.062, -0.078, -0.034], [0.062, 0.078, -0.01], RED),
    ...box([-0.055, -0.072, -0.012], [0.052, 0.072, -0.002], WOOD),
    // Contoured slatted backrest
    ...box([-0.074, -0.078, -0.02], [-0.052, 0.078, 0.062], RED),
    ...box([-0.058, -0.074, 0.012], [-0.048, 0.074, 0.054], WHITE),
    // Side armrests & center divider
    ...box([-0.062, -0.084, -0.01], [0.054, -0.07, 0.026], STEEL),
    ...box([-0.062, 0.07, -0.01], [0.054, 0.084, 0.026], STEEL),
    ...box([-0.055, -0.008, -0.01], [0.046, 0.008, 0.02], STEEL),
  );

  // ---- 4. PULL-DOWN SAFETY BAR & HANGING FOOTREST ----
  mesh.push(
    // Side pivot arms of safety bar
    ...beam([-0.052, -0.08, 0.058], [0.062, -0.08, 0.025], 0.01, BLUE),
    ...beam([-0.052, 0.08, 0.058], [0.062, 0.08, 0.025], 0.01, BLUE),
    // Front horizontal safety lap bar
    ...yCylinder(0.064, -0.082, 0.082, 0.025, 0.009, 0.009, 6, BLUE),
    // Vertical footrest stanchion & horizontal footrest tread bar below seat
    ...beam([0.048, 0, 0.024], [0.062, 0, -0.088], 0.01, DARK_STEEL),
    ...yCylinder(0.062, -0.072, 0.072, -0.088, 0.009, 0.009, 6, STEEL),
  );

  // ---- 5. TWO SEATED RIDERS WITH DANGLING LEGS ----
  mesh.push(
    ...seatedPassenger(-0.018, -0.04, -0.004, JACKET_A, SKIN, HAIR_DARK, 0.88),
    ...seatedPassenger(-0.018, 0.04, -0.004, JACKET_B, SKIN, HAIR_BROWN, 0.88),
  );
  // Rider legs hanging toward footrest
  for (const ry of [-0.04, 0.04]) {
    for (const leg of [-0.013, 0.013]) {
      mesh.push(...beam([0.025, ry + leg, -0.012], [0.056, ry + leg, -0.078], 0.014, DARK_STEEL));
    }
  }

  return mesh;
}

export const CHAIRLIFT_STYLE: TransportStyle = {
  style: 'chairlift',
  track: chairliftTrack,
  car: (heading: number, pitch: CarPitch) => orientVehicle(chair(), heading, pitch),
};
