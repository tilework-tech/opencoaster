import type { TrackPieceDef } from '../../../src/sim/track/track-types';
import { beam, box, cylinder, loft, material, polygon } from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import { ramp } from '../palette';
import { offsetPoint, orientVehicle, pieceFrames, toLevels } from './coaster';
import { axleWheel, HEADLAMP_MAT, loftStations, xCylinder, yCylinder } from './transport-track';
import type { CarPitch, TransportStyle } from './transport-track';

type Rgb3 = readonly [number, number, number];

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function lacquerPaint(rampName: string, rgb: Rgb3, gloss = 0.78): Material {
  return material(ramp(rampName), {
    finish: 'paint',
    rgbShader: (_p, normal, ndotl) => {
      const spec = Math.pow(Math.max(0, ndotl), 2.8) * gloss * 52 + Math.max(0, normal[2]) * 12;
      return [
        clamp255(rgb[0] + spec * 1.04),
        clamp255(rgb[1] + spec * 0.96),
        clamp255(rgb[2] + spec * 0.84),
      ];
    },
  });
}

function polishedMetal(rampName: string, rgb: Rgb3, sheen = 0.88): Material {
  return material(ramp(rampName), {
    finish: 'metal',
    rgbShader: (_p, normal, ndotl) => {
      const glint = Math.pow(Math.max(0, ndotl), 2.2) * sheen * 64 + Math.max(0, normal[2]) * 14;
      return [
        clamp255(rgb[0] + glint * 1.04),
        clamp255(rgb[1] + glint * 0.96),
        clamp255(rgb[2] + glint * 0.82),
      ];
    },
  });
}

function varnishedWood(rampName: string, base: Rgb3, grain: Rgb3): Material {
  return material(ramp(rampName), {
    finish: 'wood',
    rgbShader: (p, normal, ndotl) => {
      const w = Math.sin(p[0] * 44 + p[2] * 26) * 0.5 + 0.5;
      const spec = Math.pow(Math.max(0, ndotl), 3.2) * 24 + Math.max(0, normal[2]) * 8;
      return [
        clamp255(base[0] * (1 - w * 0.35) + grain[0] * (w * 0.35) + spec),
        clamp255(base[1] * (1 - w * 0.35) + grain[1] * (w * 0.35) + spec * 0.86),
        clamp255(base[2] * (1 - w * 0.35) + grain[2] * (w * 0.35) + spec * 0.65),
      ];
    },
  });
}

const mat = (name: string, options?: Parameters<typeof material>[1]) =>
  material(ramp(name), options);

const STEEL = polishedMetal('steel', [176, 188, 204], 0.86);
const IRON = polishedMetal('gloom', [40, 44, 54], 0.48);
const BRASS = polishedMetal('yellow', [224, 180, 62], 0.92);
const COPPER = polishedMetal('orange', [206, 118, 64], 0.88);
const WOOD = varnishedWood('wood', [146, 84, 46], [96, 52, 26]);
const TIMBER = varnishedWood('timber', [196, 148, 92], [148, 104, 58]);
const STONE_RAMP = ramp('stone');
const ASPHALT_RAMP = ramp('asphalt');
const BALLAST = material(STONE_RAMP, {
  finish: 'masonry',
  shader: ([x, y, z], level) => {
    const h = Math.abs(
      Math.imul(Math.floor(x * 47), 73856093) ^
        Math.imul(Math.floor(y * 47), 19349663) ^
        Math.imul(Math.floor(z * 31), 83492791),
    );
    const speck = h % 7;
    if (speck === 0) return ASPHALT_RAMP[Math.max(0, Math.min(4, level - 1))]!;
    if (speck === 1) return STONE_RAMP[Math.min(4, level + 1)]!;
    return STONE_RAMP[Math.max(0, Math.min(4, level))]!;
  },
});
const RED = lacquerPaint('red', [196, 44, 44], 0.82);
const GREEN = lacquerPaint('green', [36, 108, 62], 0.86);
const CREAM = lacquerPaint('white', [242, 234, 214], 0.58);
const CANOPY_STRIPE = material(ramp('red'), {
  finish: 'paint',
  rgbShader: (p, normal, ndotl) => {
    const stripe = Math.abs(Math.floor(p[0] * 38)) % 2 === 0;
    const rgb: Rgb3 = stripe ? [196, 48, 48] : [242, 234, 214];
    const spec = Math.pow(Math.max(0, ndotl), 3.0) * 26 + Math.max(0, normal[2]) * 10;
    return [
      clamp255(rgb[0] + spec),
      clamp255(rgb[1] + spec * 0.94),
      clamp255(rgb[2] + spec * 0.82),
    ];
  },
});
const GLASS = material(ramp('glass'), {
  finish: 'glass',
  rgbShader: (_p, normal, ndotl) => {
    const spec = Math.pow(Math.max(0, ndotl), 2.4) * 52 + Math.max(0, normal[2]) * 16;
    return [clamp255(44 + spec), clamp255(78 + spec * 1.05), clamp255(118 + spec * 1.1)];
  },
});
const COAL = material(ramp('gloom'), {
  finish: 'masonry',
  rgbShader: (p, _n, ndotl) => {
    const sparkle = Math.sin(p[0] * 140 + p[1] * 120) > 0.82 ? 32 * Math.max(0, ndotl) : 0;
    return [clamp255(28 + sparkle), clamp255(30 + sparkle), clamp255(38 + sparkle)];
  },
});
const PLATFORM = mat('paving', { finish: 'masonry' });
const SAFETY_YELLOW = mat('yellow', { finish: 'paint' });

const GAUGE = 0.092;
const BALLAST_BASE_Z = 0.004;
const BALLAST_TOP_Z = 0.032;
const TIE_Z = 0.044;
const RAIL_WEB_Z = 0.058;
const RAIL_HEAD_Z = 0.072;

/** Narrow-gauge rails with chamfered timber ties, tie plates, and textured crushed-stone ballast. */
export function railTrack(piece: TrackPieceDef): Mesh {
  const frames = pieceFrames(piece);
  const mesh: Mesh = [];

  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i]!;
    const next = frames[i + 1];

    if (next) {
      // Trapezoidal sloped crushed-stone ballast embankment
      const ballastSection = (f: typeof frame): Vec3[] => [
        offsetPoint(f, -0.2, BALLAST_BASE_Z),
        offsetPoint(f, -0.145, BALLAST_TOP_Z),
        offsetPoint(f, 0.145, BALLAST_TOP_Z),
        offsetPoint(f, 0.2, BALLAST_BASE_Z),
      ];
      mesh.push(...loft(ballastSection(frame), ballastSection(next), BALLAST));

      // Twin steel I-rails (dark iron web + gleaming steel running head)
      for (const side of [-GAUGE, GAUGE]) {
        mesh.push(
          ...beam(
            offsetPoint(frame, side, RAIL_WEB_Z),
            offsetPoint(next, side, RAIL_WEB_Z),
            0.022,
            IRON,
            0.02,
          ),
          ...beam(
            offsetPoint(frame, side, RAIL_HEAD_Z),
            offsetPoint(next, side, RAIL_HEAD_Z),
            0.024,
            STEEL,
            0.014,
          ),
        );
      }
    }

    // Chamfered timber sleepers with iron tie plates at regular intervals
    if (i > 0 && i < frames.length - 1 && i % 2 === 1) {
      const sleeperMat = i % 4 === 1 ? WOOD : TIMBER;
      mesh.push(
        ...beam(
          offsetPoint(frame, -0.155, TIE_Z),
          offsetPoint(frame, 0.155, TIE_Z),
          0.036,
          sleeperMat,
          0.024,
        ),
        // Chamfered outer end caps
        ...beam(
          offsetPoint(frame, -0.172, TIE_Z - 0.004),
          offsetPoint(frame, -0.152, TIE_Z - 0.004),
          0.028,
          WOOD,
          0.018,
        ),
        ...beam(
          offsetPoint(frame, 0.152, TIE_Z - 0.004),
          offsetPoint(frame, 0.172, TIE_Z - 0.004),
          0.028,
          WOOD,
          0.018,
        ),
      );
      for (const side of [-GAUGE, GAUGE]) {
        mesh.push(
          ...beam(
            offsetPoint(frame, side - 0.018, TIE_Z + 0.013),
            offsetPoint(frame, side + 0.018, TIE_Z + 0.013),
            0.038,
            IRON,
            0.008,
          ),
        );
      }
    }
  }

  // Station timber/stone boarding ledges if this is a station piece
  if (piece.flags & 1) {
    const first = frames[0]!.position;
    const last = frames[frames.length - 1]!.position;
    const x0 = Math.min(first[0], last[0]) + 0.02;
    const x1 = Math.max(first[0], last[0]) - 0.02;
    for (const side of [-1, 1]) {
      const yInner = side * 0.21;
      const yOuter = side * 0.34;
      const minY = Math.min(yInner, yOuter);
      const maxY = Math.max(yInner, yOuter);
      mesh.push(...box([x0, minY, 0.005], [x1, maxY, 0.065], PLATFORM));
      const stripeMin = side > 0 ? yInner : yInner - 0.022;
      const stripeMax = side > 0 ? yInner + 0.022 : yInner;
      mesh.push(...box([x0, stripeMin, 0.064], [x1, stripeMax, 0.072], SAFETY_YELLOW));
    }
  }

  return toLevels(mesh);
}

/**
 * Classic vintage steam locomotive (front +x) with rounded brass-banded boiler, flared smokestack,
 * steam dome, slatted cowcatcher, glowing headlamp, windowed engineer cab, spoked drive wheels
 * with connecting rods, coal tender, and open slatted wooden excursion carriage with canopy roof.
 */
function railTrain(): Mesh {
  const mesh: Mesh = [];

  // ---- 1. LOCOMOTIVE CHASSIS & RUNNING BOARDS (x = -0.02 .. +0.23) ----
  mesh.push(
    ...box([-0.02, -0.068, 0.062], [0.225, 0.068, 0.095], IRON),
    // Side running boards with brass edging
    ...box([0.02, -0.088, 0.092], [0.215, 0.088, 0.106], RED),
    // Front crimson buffer beam
    ...box([0.215, -0.092, 0.065], [0.236, 0.092, 0.104], RED),
  );
  // Twin front iron buffers
  for (const side of [-0.056, 0.056]) {
    mesh.push(...xCylinder(0.235, 0.258, side, 0.085, 0.013, 0.018, 8, STEEL));
  }

  // ---- 2. SLATTED COWCATCHER / PILOT (x = +0.22 .. +0.295) ----
  const prow: Vec3 = [0.295, 0, 0.026];
  const leftBase: Vec3 = [0.225, -0.088, 0.028];
  const rightBase: Vec3 = [0.225, 0.088, 0.028];
  const topLeft: Vec3 = [0.225, -0.065, 0.078];
  const topRight: Vec3 = [0.225, 0.065, 0.078];
  const topNose: Vec3 = [0.242, 0, 0.082];
  mesh.push(
    ...polygon([leftBase, prow, topNose, topLeft], IRON),
    ...polygon([prow, rightBase, topRight, topNose], IRON),
    ...beam(leftBase, prow, 0.014, RED),
    ...beam(rightBase, prow, 0.014, RED),
    ...beam(topNose, prow, 0.012, BRASS),
  );
  for (const frac of [0.28, 0.56, 0.82]) {
    for (const side of [-1, 1]) {
      const bx = 0.225 + (0.295 - 0.225) * frac;
      const by = side * 0.086 * (1 - frac);
      const tx = 0.225 + (0.242 - 0.225) * frac;
      const ty = side * 0.062 * (1 - frac);
      mesh.push(...beam([bx, by, 0.03], [tx, ty, 0.08], 0.008, STEEL));
    }
  }

  // ---- 3. ROUNDED BOILER BARREL, BRASS BANDS, SMOKEBOX & HEADLAMP ----
  // Main deep-green cylindrical boiler barrel
  mesh.push(...xCylinder(0.035, 0.18, 0, 0.148, 0.056, 0.056, 12, GREEN));
  // Three polished brass boiler straps
  for (const bx of [0.062, 0.112, 0.162]) {
    mesh.push(...xCylinder(bx - 0.006, bx + 0.006, 0, 0.148, 0.06, 0.06, 12, BRASS));
  }
  // Iron smokebox at front of boiler
  mesh.push(
    ...xCylinder(0.178, 0.226, 0, 0.148, 0.058, 0.057, 12, IRON),
    // Domed smokebox front door + brass handle wheel
    ...xCylinder(0.224, 0.238, 0, 0.148, 0.044, 0.028, 10, IRON),
    ...xCylinder(0.237, 0.245, 0, 0.148, 0.014, 0.014, 8, BRASS),
  );
  // Side piston cylinders below smokebox
  for (const side of [-0.078, 0.078]) {
    mesh.push(...xCylinder(0.165, 0.22, side, 0.058, 0.022, 0.022, 8, IRON));
    mesh.push(...xCylinder(0.218, 0.228, side, 0.058, 0.023, 0.023, 8, BRASS));
  }

  // ---- 4. FLARED SMOKESTACK, STEAM DOME, SAND DOME & HEADLAMP ----
  // Tall flared Victorian funnel smokestack
  mesh.push(
    ...cylinder(0.202, 0, 0.195, 0.252, 0.022, 0.026, 10, IRON),
    ...cylinder(0.202, 0, 0.248, 0.285, 0.025, 0.04, 10, IRON),
    ...cylinder(0.202, 0, 0.282, 0.296, 0.041, 0.036, 10, BRASS),
    // Polished copper & brass steam dome
    ...cylinder(0.128, 0, 0.196, 0.232, 0.032, 0.029, 12, COPPER),
    ...cylinder(0.128, 0, 0.232, 0.25, 0.029, 0.014, 12, BRASS),
    // Sand dome & tiny brass steam whistle
    ...cylinder(0.078, 0, 0.196, 0.228, 0.026, 0.022, 10, GREEN),
    ...cylinder(0.078, 0, 0.226, 0.236, 0.022, 0.012, 10, BRASS),
    ...cylinder(0.055, 0.025, 0.195, 0.232, 0.008, 0.008, 6, BRASS),
    // Brass headlamp housing & glowing warm lens mounted atop front of smokebox
    ...box([0.215, -0.024, 0.198], [0.246, 0.024, 0.242], IRON),
    ...box([0.244, -0.019, 0.204], [0.252, 0.019, 0.236], HEADLAMP_MAT),
    ...box([0.212, -0.027, 0.238], [0.25, 0.027, 0.248], BRASS),
  );

  // ---- 5. ENGINEER CAB WITH WINDOWS & OVERHANGING ROOF (x = -0.04 .. +0.042) ----
  mesh.push(
    // Lower cab body (green with crimson/gold lining)
    ...box([-0.038, -0.084, 0.095], [0.042, 0.084, 0.168], GREEN),
    ...box([-0.04, -0.088, 0.155], [0.044, 0.088, 0.168], BRASS),
    // Glazed cab upper window band + dark corner mullions
    ...box([-0.034, -0.078, 0.168], [0.038, 0.078, 0.232], GLASS),
    // Four sturdy cab corner posts
    ...box([-0.04, -0.084, 0.165], [-0.026, -0.07, 0.242], GREEN),
    ...box([-0.04, 0.07, 0.165], [-0.026, 0.084, 0.242], GREEN),
    ...box([0.028, -0.084, 0.165], [0.042, -0.07, 0.242], GREEN),
    ...box([0.028, 0.07, 0.165], [0.042, 0.084, 0.242], GREEN),
  );
  // Curved arched cab roof overhanging the cab
  const cabRoofStation = (x: number): Vec3[] => [
    [x, -0.098, 0.235],
    [x, -0.068, 0.262],
    [x, 0, 0.274],
    [x, 0.068, 0.262],
    [x, 0.098, 0.235],
    [x, -0.098, 0.235],
  ];
  mesh.push(
    ...loftStations([cabRoofStation(-0.052), cabRoofStation(0.05)], RED, {
      capStart: IRON,
      capEnd: IRON,
    }),
  );

  // ---- 6. SPOKED DRIVE WHEELS & CONNECTING RODS ----
  for (const side of [-1, 1]) {
    const wy = side * 0.082;
    // Two large spoked red driving wheels + smaller front pilot wheel
    mesh.push(
      ...axleWheel(0.022, wy, 0.054, 0.042, 0.022, RED, BRASS, STEEL),
      ...axleWheel(0.112, wy, 0.054, 0.042, 0.022, RED, BRASS, STEEL),
      ...axleWheel(0.195, wy, 0.038, 0.028, 0.018, IRON, STEEL),
      // Steel horizontal connecting side rod linking driving wheels to piston cylinder
      ...beam([0.018, side * 0.097, 0.046], [0.185, side * 0.097, 0.052], 0.012, STEEL, 0.014),
    );
  }
  // Axles spanning under chassis
  for (const ax of [0.022, 0.112, 0.195]) {
    mesh.push(...yCylinder(ax, -0.078, 0.078, 0.048, 0.012, 0.012, 6, IRON));
  }

  // ---- 7. COUPLER + COAL TENDER & OPEN SLATTED WOODEN EXCURSION CARRIAGE (x = -0.29 .. -0.05) ----
  mesh.push(
    // Coupler link
    ...beam([-0.065, 0, 0.075], [-0.032, 0, 0.075], 0.022, IRON),
    // Carriage & tender chassis deck
    ...box([-0.285, -0.078, 0.062], [-0.058, 0.078, 0.088], IRON),
    // Compact coal tender bunker immediately behind the cab
    ...box([-0.105, -0.076, 0.088], [-0.058, 0.076, 0.155], GREEN),
    ...box([-0.107, -0.078, 0.152], [-0.056, 0.078, 0.164], BRASS),
    // Mounded black coal pile
    ...cylinder(-0.082, 0, 0.154, 0.188, 0.046, 0.02, 8, COAL),
  );

  // Open slatted wooden excursion carriage (x = -0.282 .. -0.11)
  mesh.push(
    // Plank floor deck
    ...box([-0.282, -0.082, 0.084], [-0.112, 0.082, 0.098], TIMBER),
    // End bulkheads (varnished wood with cream/brass trim)
    ...box([-0.284, -0.082, 0.098], [-0.268, 0.082, 0.162], WOOD),
    ...box([-0.124, -0.082, 0.098], [-0.112, 0.082, 0.162], WOOD),
    // Lower slatted wooden side panels with cream waist rail
    ...box([-0.282, -0.084, 0.098], [-0.112, -0.068, 0.154], WOOD),
    ...box([-0.282, 0.068, 0.098], [-0.112, 0.084, 0.154], WOOD),
    ...box([-0.284, -0.086, 0.146], [-0.11, -0.066, 0.158], CREAM),
    ...box([-0.284, 0.066, 0.146], [-0.11, 0.086, 0.158], CREAM),
    // Two interior timber passenger benches
    ...box([-0.248, -0.066, 0.1], [-0.214, 0.066, 0.128], TIMBER),
    ...box([-0.178, -0.066, 0.1], [-0.144, 0.066, 0.128], TIMBER),
  );
  // Slender brass canopy stanchions along both sides
  for (const px of [-0.275, -0.197, -0.118]) {
    for (const side of [-0.076, 0.076]) {
      mesh.push(...beam([px, side, 0.154], [px, side, 0.232], 0.011, BRASS));
    }
  }
  // Arched excursion canopy roof with cream eaves and red crown
  const carriageRoof = (x: number): Vec3[] => [
    [x, -0.092, 0.228],
    [x, -0.06, 0.252],
    [x, 0, 0.262],
    [x, 0.06, 0.252],
    [x, 0.092, 0.228],
    [x, -0.092, 0.228],
  ];
  mesh.push(
    ...loftStations([carriageRoof(-0.292), carriageRoof(-0.106)], CANOPY_STRIPE, {
      capStart: CREAM,
      capEnd: CREAM,
    }),
  );
  // Carriage spoked wheelsets
  for (const side of [-1, 1]) {
    const wy = side * 0.08;
    mesh.push(
      ...axleWheel(-0.24, wy, 0.044, 0.032, 0.018, IRON, STEEL),
      ...axleWheel(-0.14, wy, 0.044, 0.032, 0.018, IRON, STEEL),
    );
  }

  return mesh;
}

export const MINIATURE_RAILWAY_STYLE: TransportStyle = {
  style: 'miniature-railway',
  track: railTrack,
  car: (heading: number, pitch: CarPitch) => orientVehicle(railTrain(), heading, pitch),
};
