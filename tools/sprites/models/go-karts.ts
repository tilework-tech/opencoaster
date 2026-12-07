import { PieceFlag } from '../../../src/sim/track/track-types';
import type { TrackPieceDef } from '../../../src/sim/track/track-types';
import { GO_KART_LIVERIES } from '../../../src/sim/rides/go-karts';
import { beam, box, cylinder, loft, material, quad, rotateMesh } from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import type { SpriteDef } from '../output';
import { ramp } from '../palette';
import { renderWorldMesh as renderMesh } from '../raster';
import { offsetPoint, orientVehicle, pieceFrames, toLevels } from './coaster';
import { axleWheel, loftStations, xCylinder } from './transport-track';
import type { CarPitch, TransportStyle } from './transport-track';

const ONE_TILE = { width: 1, height: 1 } as const;

const mat = (name: string, options?: Parameters<typeof material>[1]) =>
  material(ramp(name), options);

const ASPHALT_RAMP = ramp('asphalt');
const ASPHALT = material(ASPHALT_RAMP, {
  finish: 'masonry',
  shader: ([x, y], level) => {
    const h = Math.abs(
      Math.imul(Math.floor(x * 48), 374761393) ^ Math.imul(Math.floor(y * 48), 668265263),
    );
    const delta = h % 5 === 0 ? -1 : h % 7 === 0 ? 1 : 0;
    return ASPHALT_RAMP[Math.max(0, Math.min(4, level + delta))]!;
  },
});

type Rgb3 = readonly [number, number, number];

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function racingPaint(rampName: string, rgb: Rgb3, gloss = 0.85): Material {
  return material(ramp(rampName), {
    finish: 'paint',
    rgbShader: (_p, normal, ndotl) => {
      const spec = Math.pow(Math.max(0, ndotl), 2.5) * gloss * 58 + Math.max(0, normal[2]) * 14;
      return [
        clamp255(rgb[0] + spec * 1.05),
        clamp255(rgb[1] + spec * 0.98),
        clamp255(rgb[2] + spec * 0.9),
      ];
    },
  });
}

function kartChrome(rampName: string, rgb: Rgb3, sheen = 0.9): Material {
  return material(ramp(rampName), {
    finish: 'metal',
    rgbShader: (_p, normal, ndotl) => {
      const glint = Math.pow(Math.max(0, ndotl), 2.2) * sheen * 66 + Math.max(0, normal[2]) * 14;
      return [
        clamp255(rgb[0] + glint),
        clamp255(rgb[1] + glint * 0.98),
        clamp255(rgb[2] + glint * 0.94),
      ];
    },
  });
}

const CONCRETE = mat('stone', { finish: 'masonry' });
const TIMBER = mat('timber', { finish: 'wood' });
const WOOD = mat('wood', { finish: 'wood' });
const WHITE = racingPaint('white', [240, 240, 236], 0.82);
const RED = racingPaint('red', [216, 44, 44], 0.88);
const BLUE = racingPaint('blue', [42, 112, 212], 0.88);
const YELLOW = racingPaint('yellow', [244, 198, 42], 0.86);
const GREEN = racingPaint('green', [42, 156, 82], 0.86);
const ORANGE = racingPaint('orange', [238, 118, 36], 0.88);
const PURPLE = racingPaint('purple', [136, 72, 198], 0.86);
const STEEL = kartChrome('steel', [184, 196, 212], 0.9);
const IRON = kartChrome('gloom', [48, 52, 64], 0.5);
const TIRE = material(ramp('gloom'), {
  finish: 'masonry',
  rgbShader: (_p, normal, ndotl) => {
    const sheen = Math.pow(Math.max(0, ndotl), 3.6) * 20 + Math.max(0, normal[2]) * 6;
    return [clamp255(34 + sheen), clamp255(36 + sheen), clamp255(44 + sheen)];
  },
});
const VISOR = material(ramp('glass'), {
  finish: 'glass',
  rgbShader: (_p, normal, ndotl) => {
    const spec = Math.pow(Math.max(0, ndotl), 2.0) * 68 + Math.max(0, normal[2]) * 18;
    return [clamp255(28 + spec * 0.8), clamp255(48 + spec * 0.95), clamp255(82 + spec * 1.1)];
  },
});
const LIGHT_GREEN = mat('green', { fixedLevel: 4 });
const LIGHT_RED = mat('red', { fixedLevel: 4 });

/** Six distinct colorful open-wheel kart liveries: [chassis, helmet, trim/wing]. */
const KART_LIVERIES: ReadonlyArray<readonly [Material, Material, Material]> = [
  [RED, WHITE, YELLOW],
  [BLUE, YELLOW, WHITE],
  [GREEN, ORANGE, WHITE],
  [YELLOW, RED, TIRE],
  [ORANGE, BLUE, WHITE],
  [PURPLE, WHITE, YELLOW],
];

const ROAD_HALF = 0.27;
const DECK_TOP = 0.028;
const DECK_BOTTOM = -0.055;
const KERB_INNER = ROAD_HALF;
const KERB_OUTER = ROAD_HALF + 0.038;
const RAIL_SIDE = ROAD_HALF + 0.055;

/**
 * Checkered start/finish gantry arch, painted starting grid boxes, checkered finish line,
 * overhead starting light pod, and twin racing pennant flags for the Go-Karts station piece.
 */
function stationGantry(): Mesh {
  const mesh: Mesh = [];
  const lineX = 0.28;

  // Checkered start/finish line across the full asphalt roadway
  const cols = 8;
  const rows = 2;
  const cellW = 0.046;
  const cellY = (ROAD_HALF * 2) / cols;
  for (let r = 0; r < rows; r++) {
    const x0 = lineX - cellW + r * cellW;
    const x1 = x0 + cellW;
    for (let c = 0; c < cols; c++) {
      const y0 = -ROAD_HALF + c * cellY;
      const y1 = y0 + cellY;
      mesh.push(
        ...quad(
          [
            [x0, y0, DECK_TOP + 0.004],
            [x1, y0, DECK_TOP + 0.004],
            [x1, y1, DECK_TOP + 0.004],
            [x0, y1, DECK_TOP + 0.004],
          ],
          (r + c) % 2 === 0 ? WHITE : TIRE,
        ),
      );
    }
  }

  // Painted 2-lane staggered starting grid boxes behind the finish line
  for (const [gx, gy] of [
    [-0.14, -0.135],
    [-0.24, 0.135],
  ] as const) {
    mesh.push(
      ...beam(
        [gx + 0.08, gy - 0.08, DECK_TOP + 0.004],
        [gx + 0.08, gy + 0.08, DECK_TOP + 0.004],
        0.016,
        WHITE,
        0.005,
      ),
      ...beam(
        [gx - 0.06, gy - 0.08, DECK_TOP + 0.004],
        [gx + 0.08, gy - 0.08, DECK_TOP + 0.004],
        0.014,
        WHITE,
        0.005,
      ),
      ...beam(
        [gx - 0.06, gy + 0.08, DECK_TOP + 0.004],
        [gx + 0.08, gy + 0.08, DECK_TOP + 0.004],
        0.014,
        WHITE,
        0.005,
      ),
    );
  }

  // Twin steel truss gantry towers straddling the asphalt straightaway
  const gantryX = lineX;
  const postY = RAIL_SIDE + 0.01;
  const topZ = 0.39;
  for (const side of [-1, 1]) {
    const y = side * postY;
    mesh.push(
      // Red/concrete base plinth
      ...box(
        [gantryX - 0.044, y - 0.04, DECK_BOTTOM],
        [gantryX + 0.044, y + 0.04, DECK_TOP + 0.055],
        RED,
      ),
      // Main twin truss uprights
      ...beam(
        [gantryX - 0.022, y, DECK_TOP + 0.04],
        [gantryX - 0.022, y, topZ + 0.035],
        0.024,
        STEEL,
      ),
      ...beam(
        [gantryX + 0.022, y, DECK_TOP + 0.04],
        [gantryX + 0.022, y, topZ + 0.035],
        0.024,
        STEEL,
      ),
      // Cross braces between truss uprights
      ...beam(
        [gantryX - 0.022, y, DECK_TOP + 0.1],
        [gantryX + 0.022, y, DECK_TOP + 0.22],
        0.014,
        IRON,
      ),
      ...beam(
        [gantryX + 0.022, y, DECK_TOP + 0.1],
        [gantryX - 0.022, y, DECK_TOP + 0.22],
        0.014,
        IRON,
      ),
      ...beam([gantryX - 0.022, y, DECK_TOP + 0.22], [gantryX + 0.022, y, topZ], 0.014, IRON),
    );
  }

  // Overhead timing bridge beam with crisp checkered racing fascia
  mesh.push(
    ...box(
      [gantryX - 0.036, -postY - 0.02, topZ - 0.045],
      [gantryX + 0.036, postY + 0.02, topZ + 0.038],
      STEEL,
    ),
  );
  const bannerSquares = 8;
  for (let s = 0; s < bannerSquares; s++) {
    const y0 = -ROAD_HALF + (s / bannerSquares) * (ROAD_HALF * 2);
    const y1 = -ROAD_HALF + ((s + 1) / bannerSquares) * (ROAD_HALF * 2);
    mesh.push(
      ...box(
        [gantryX - 0.042, y0, topZ - 0.002],
        [gantryX + 0.042, y1, topZ + 0.034],
        s % 2 === 0 ? WHITE : TIRE,
      ),
      ...box(
        [gantryX - 0.042, y0, topZ - 0.038],
        [gantryX + 0.042, y1, topZ - 0.002],
        s % 2 === 0 ? TIRE : WHITE,
      ),
    );
  }

  // Centered starting-lights pod suspended under the timing bridge
  mesh.push(
    ...box([gantryX - 0.045, -0.09, topZ - 0.088], [gantryX + 0.045, 0.09, topZ - 0.042], TIRE),
    ...box(
      [gantryX - 0.05, -0.068, topZ - 0.078],
      [gantryX + 0.05, -0.034, topZ - 0.052],
      LIGHT_RED,
    ),
    ...box(
      [gantryX - 0.05, -0.018, topZ - 0.078],
      [gantryX + 0.05, 0.018, topZ - 0.052],
      LIGHT_GREEN,
    ),
    ...box(
      [gantryX - 0.05, 0.034, topZ - 0.078],
      [gantryX + 0.05, 0.068, topZ - 0.052],
      LIGHT_GREEN,
    ),
  );

  // Twin racing pennant flags atop the gantry towers
  for (const [idx, side] of ([-1, 1] as const).entries()) {
    const y = side * postY;
    const flagMat = idx === 0 ? RED : YELLOW;
    mesh.push(
      ...beam([gantryX, y, topZ + 0.03], [gantryX, y, topZ + 0.17], 0.014, WHITE),
      ...quad(
        [
          [gantryX, y, topZ + 0.11],
          [gantryX, y, topZ + 0.17],
          [gantryX - 0.085, y + side * 0.02, topZ + 0.155],
          [gantryX - 0.085, y + side * 0.02, topZ + 0.12],
        ],
        flagMat,
      ),
    );
  }

  return mesh;
}

/**
 * Full-width sculpted asphalt roadway for every Go-Karts track piece (station, straights,
 * 25-degree slopes & transitions, and 90-degree turns) with center dashes, alternating red/white
 * rumble curbs, steel guardrails, tire-stack barriers, and concrete/timber bridge deck underside.
 */
export function goKartsTrackMesh(piece: TrackPieceDef): Mesh {
  const mesh: Mesh = [];
  const frames = pieceFrames(piece);
  const isStation = (piece.flags & PieceFlag.Station) !== 0;

  // Cross-section deck slab (concrete/timber bridge deck underneath the asphalt)
  const deckProfile = (f: (typeof frames)[number]): Vec3[] => [
    offsetPoint(f, -KERB_OUTER, DECK_BOTTOM),
    offsetPoint(f, -KERB_OUTER, DECK_TOP - 0.004),
    offsetPoint(f, KERB_OUTER, DECK_TOP - 0.004),
    offsetPoint(f, KERB_OUTER, DECK_BOTTOM),
  ];

  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1]!;
    const b = frames[i]!;

    // Sturdy concrete/timber roadbed slab underneath
    mesh.push(...loft(deckProfile(a), deckProfile(b), CONCRETE));

    // Timber fascia stringers along both underside edges of elevated decks
    for (const side of [-1, 1]) {
      mesh.push(
        ...beam(
          offsetPoint(a, side * (KERB_OUTER + 0.006), DECK_BOTTOM + 0.022),
          offsetPoint(b, side * (KERB_OUTER + 0.006), DECK_BOTTOM + 0.022),
          0.024,
          TIMBER,
          0.038,
        ),
      );
    }

    // Wide dark textured asphalt racing surface
    mesh.push(
      ...quad(
        [
          offsetPoint(a, -ROAD_HALF, DECK_TOP),
          offsetPoint(b, -ROAD_HALF, DECK_TOP),
          offsetPoint(b, ROAD_HALF, DECK_TOP),
          offsetPoint(a, ROAD_HALF, DECK_TOP),
        ],
        ASPHALT,
      ),
    );

    // Crisp white center racing dashes (skip directly under the station finish line)
    if (i % 2 === 1 && !(isStation && i >= frames.length - 3)) {
      mesh.push(
        ...quad(
          [
            offsetPoint(a, -0.013, DECK_TOP + 0.003),
            offsetPoint(b, -0.013, DECK_TOP + 0.003),
            offsetPoint(b, 0.013, DECK_TOP + 0.003),
            offsetPoint(a, 0.013, DECK_TOP + 0.003),
          ],
          WHITE,
        ),
      );
    }

    // Raised alternating red/white motorsport rumble curbs along both edges
    const kerbMat = i % 2 === 0 ? RED : WHITE;
    for (const side of [-1, 1]) {
      const inner = side * KERB_INNER;
      const outer = side * KERB_OUTER;
      const lo = side < 0 ? outer : inner;
      const hi = side < 0 ? inner : outer;
      mesh.push(
        ...quad(
          [
            offsetPoint(a, lo, DECK_TOP + 0.014),
            offsetPoint(b, lo, DECK_TOP + 0.014),
            offsetPoint(b, hi, DECK_TOP + 0.014),
            offsetPoint(a, hi, DECK_TOP + 0.014),
          ],
          kerbMat,
        ),
        ...beam(
          offsetPoint(a, side * ((KERB_INNER + KERB_OUTER) * 0.5), DECK_TOP + 0.008),
          offsetPoint(b, side * ((KERB_INNER + KERB_OUTER) * 0.5), DECK_TOP + 0.008),
          0.044,
          kerbMat,
          0.016,
        ),
      );

      // Continuous steel guardrails flanking both edges of the roadway
      mesh.push(
        ...beam(
          offsetPoint(a, side * RAIL_SIDE, DECK_TOP + 0.072),
          offsetPoint(b, side * RAIL_SIDE, DECK_TOP + 0.072),
          0.018,
          STEEL,
          0.022,
        ),
        ...beam(
          offsetPoint(a, side * RAIL_SIDE, DECK_TOP + 0.036),
          offsetPoint(b, side * RAIL_SIDE, DECK_TOP + 0.036),
          0.015,
          IRON,
          0.016,
        ),
      );
    }

    // Guardrail posts & stacked rubber tire barriers spaced cleanly along the barriers
    if (i % 2 === 1 && i < frames.length - 1) {
      const capMat = i % 4 === 1 ? RED : WHITE;
      for (const side of [-1, 1]) {
        const postBase = offsetPoint(a, side * RAIL_SIDE, DECK_TOP);
        const postTop = offsetPoint(a, side * RAIL_SIDE, DECK_TOP + 0.088);
        mesh.push(...beam(postBase, postTop, 0.018, IRON));

        // Stacked rubber tire-wall bumper tucked just inside the steel guardrail
        const tire = offsetPoint(a, side * (KERB_OUTER + 0.008), DECK_TOP);
        mesh.push(
          ...cylinder(tire[0], tire[1], tire[2], tire[2] + 0.046, 0.028, 0.028, 8, TIRE),
          ...cylinder(tire[0], tire[1], tire[2] + 0.046, tire[2] + 0.068, 0.026, 0.026, 8, capMat),
        );
      }
    }
  }

  if (isStation) mesh.push(...stationGantry());

  return toLevels(mesh);
}

/**
 * Elevated concrete & timber bridge support bent (height in land levels) standing cleanly
 * underneath elevated Go-Karts roadways and overpass bridges.
 */
export function goKartsSupportSegmentMesh(heightLevels: number): Mesh {
  const h = Math.max(0.125, heightLevels);
  const mesh: Mesh = [];
  const pierY = 0.24;

  // Twin concrete/timber bridge piers flanking the roadway width
  for (const side of [-1, 1]) {
    const y = side * pierY;
    mesh.push(
      ...box([-0.055, y - 0.055, 0], [0.055, y + 0.055, h], CONCRETE),
      ...beam([0, y, 0], [0, y, h], 0.042, TIMBER),
    );
  }
  // Cross-braced timber X-struts between piers on taller segments
  if (h >= 0.45) {
    mesh.push(
      ...beam([0, -pierY, 0.06], [0, pierY, h - 0.06], 0.03, WOOD),
      ...beam([0, pierY, 0.06], [0, -pierY, h - 0.06], 0.03, WOOD),
    );
  }
  // Top concrete/steel crosshead girder supporting the wide asphalt deck
  mesh.push(
    ...box([-0.065, -pierY - 0.08, Math.max(0, h - 0.14)], [0.065, pierY + 0.08, h], CONCRETE),
    ...beam(
      [0, -pierY - 0.06, Math.max(0, h - 0.06)],
      [0, pierY + 0.06, Math.max(0, h - 0.06)],
      0.045,
      TIMBER,
    ),
  );

  return mesh;
}

/** Grounded concrete footing plinth at the base of a Go-Karts bridge pier. */
export function goKartsSupportBaseMesh(): Mesh {
  return [
    ...box([-0.1, -0.34, -0.02], [0.1, -0.14, 0.09], CONCRETE),
    ...box([-0.1, 0.14, -0.02], [0.1, 0.34, 0.09], CONCRETE),
    ...box([-0.06, -0.24, -0.02], [0.06, 0.24, 0.04], IRON),
  ];
}

/** Emits elevated bridge support sprites for Go-Karts (`track/go-karts/support-*`). */
export function goKartsSupportSprites(): SpriteDef[] {
  const out: SpriteDef[] = [];
  for (let view = 0; view < 4; view++) {
    out.push({
      key: `track/go-karts/support-column/view-${view}`,
      frames: [renderMesh(rotateMesh(goKartsSupportSegmentMesh(1), view))],
      footprint: ONE_TILE,
    });
    for (let quarters = 1; quarters <= 3; quarters++) {
      out.push({
        key: `track/go-karts/support-cap${quarters}/view-${view}`,
        frames: [renderMesh(rotateMesh(goKartsSupportSegmentMesh(quarters / 4), view))],
        footprint: ONE_TILE,
      });
    }
    out.push({
      key: `track/go-karts/support-base/view-${view}`,
      frames: [renderMesh(rotateMesh(goKartsSupportBaseMesh(), view))],
      footprint: ONE_TILE,
    });
  }
  return out;
}

/**
 * Richly sculpted open-wheel racing kart oriented across all 8 headings and 5 track pitches,
 * with 6 distinct colorful racing liveries, tapered formula nose cone, side pods, roll bar,
 * elevated rear wing, 4 wide racing slick tires with metallic hubs, and helmeted driver!
 */
export function goKartCarMesh(heading: number, pitch: CarPitch, variant = 0): Mesh {
  const [bodyMat, helmetMat, trimMat] =
    KART_LIVERIES[((variant % GO_KART_LIVERIES) + GO_KART_LIVERIES) % GO_KART_LIVERIES]!;
  const z = 0.032;
  const mesh: Mesh = [];

  // Smoothly tapered open-wheel formula monocoque & curved nose cone (4 stations)
  mesh.push(
    ...loftStations(
      [
        [
          [-0.148, -0.072, z + 0.012],
          [-0.148, 0.072, z + 0.012],
          [-0.148, 0.064, z + 0.062],
          [-0.148, -0.064, z + 0.062],
        ],
        [
          [0.038, -0.074, z + 0.01],
          [0.038, 0.074, z + 0.01],
          [0.038, 0.06, z + 0.062],
          [0.038, -0.06, z + 0.062],
        ],
        [
          [0.115, -0.052, z + 0.012],
          [0.115, 0.052, z + 0.012],
          [0.115, 0.04, z + 0.05],
          [0.115, -0.04, z + 0.05],
        ],
        [
          [0.168, -0.026, z + 0.016],
          [0.168, 0.026, z + 0.016],
          [0.168, 0.02, z + 0.036],
          [0.168, -0.02, z + 0.036],
        ],
      ],
      bodyMat,
      { capStart: bodyMat, capEnd: trimMat },
    ),
    // Sculpted aerodynamic front splitter wing + twin endplates + white nose number plate
    ...box([0.142, -0.112, z + 0.014], [0.178, 0.112, z + 0.032], trimMat),
    ...box([0.136, -0.116, z + 0.012], [0.182, -0.104, z + 0.044], bodyMat),
    ...box([0.136, 0.104, z + 0.012], [0.182, 0.116, z + 0.044], bodyMat),
    ...box([0.072, -0.032, z + 0.048], [0.132, 0.032, z + 0.058], WHITE),
    // Front nose racing stripe
    ...box([0.04, -0.014, z + 0.054], [0.156, 0.014, z + 0.064], trimMat),
  );

  // Sculpted tapered dual sidepods with recessed dark radiator intakes & accent stripes
  for (const side of [-1, 1]) {
    const sy = side * 0.078;
    mesh.push(
      ...box([-0.088, sy - 0.026, z + 0.014], [0.06, sy + 0.026, z + 0.058], bodyMat),
      ...box([-0.076, sy - 0.028, z + 0.048], [0.05, sy + 0.028, z + 0.062], trimMat),
      // Dark radiator scoop intake at front of each sidepod
      ...box([0.052, sy - 0.02, z + 0.02], [0.066, sy + 0.02, z + 0.05], IRON),
    );
  }

  // Bucket seat, metallic rear engine head, chrome roll hoop & dual-element rear racing wing
  mesh.push(
    ...box([-0.078, -0.054, z + 0.048], [0.012, 0.054, z + 0.094], TIRE),
    ...box([-0.146, -0.052, z + 0.048], [-0.074, 0.052, z + 0.092], IRON),
    ...box([-0.132, -0.038, z + 0.088], [-0.084, 0.038, z + 0.106], STEEL),
    // Curved chrome tubular roll-bar arch behind driver helmet
    ...beam([-0.084, -0.046, z + 0.078], [-0.084, -0.034, z + 0.148], 0.015, STEEL),
    ...beam([-0.084, 0.046, z + 0.078], [-0.084, 0.034, z + 0.148], 0.015, STEEL),
    ...beam([-0.084, -0.034, z + 0.148], [-0.084, 0.034, z + 0.148], 0.015, STEEL),
    // Elevated dual-element rear wing + sculpted endplates on twin chrome pylons
    ...box([-0.172, -0.114, z + 0.108], [-0.122, 0.114, z + 0.126], trimMat),
    ...box([-0.18, -0.114, z + 0.126], [-0.148, 0.114, z + 0.14], bodyMat),
    ...box([-0.182, -0.118, z + 0.096], [-0.116, -0.106, z + 0.144], bodyMat),
    ...box([-0.182, 0.106, z + 0.096], [-0.116, 0.118, z + 0.144], bodyMat),
    ...beam([-0.138, -0.044, z + 0.064], [-0.142, -0.044, z + 0.11], 0.014, STEEL),
    ...beam([-0.138, 0.044, z + 0.064], [-0.142, 0.044, z + 0.11], 0.014, STEEL),
    // Twin gleaming chrome exhaust stubs at rear
    ...xCylinder(-0.174, -0.128, -0.028, z + 0.044, 0.013, 0.013, 8, STEEL),
    ...xCylinder(-0.174, -0.128, 0.028, z + 0.044, 0.013, 0.013, 8, STEEL),
  );

  // Seated racing driver: racing suit, sculpted spherical glossy helmet, dark curved visor & steering wheel
  mesh.push(
    ...cylinder(-0.026, 0, z + 0.072, z + 0.14, 0.04, 0.044, 10, bodyMat),
    ...cylinder(-0.022, 0, z + 0.136, z + 0.176, 0.045, 0.048, 12, helmetMat),
    ...cylinder(-0.022, 0, z + 0.176, z + 0.204, 0.048, 0.032, 12, helmetMat),
    ...box([-0.002, -0.038, z + 0.152], [0.028, 0.038, z + 0.182], VISOR),
    ...beam([-0.02, -0.042, z + 0.124], [0.044, -0.032, z + 0.106], 0.017, bodyMat),
    ...beam([-0.02, 0.042, z + 0.124], [0.044, 0.032, z + 0.106], 0.017, bodyMat),
    ...beam([0.08, 0, z + 0.052], [0.044, 0, z + 0.11], 0.013, STEEL),
    ...box([0.038, -0.034, z + 0.096], [0.05, 0.034, z + 0.122], TIRE),
  );

  // Front & rear suspension wishbone axles + 4 wide rubber racing slicks with bright alloy rims
  mesh.push(
    ...beam([0.098, -0.11, z + 0.036], [0.098, 0.11, z + 0.036], 0.016, IRON),
    ...beam([-0.102, -0.116, z + 0.042], [-0.102, 0.116, z + 0.042], 0.018, IRON),
    ...axleWheel(0.098, -0.11, z + 0.036, 0.038, 0.038, TIRE, STEEL),
    ...axleWheel(0.098, 0.11, z + 0.036, 0.038, 0.038, TIRE, STEEL),
    ...axleWheel(-0.102, -0.116, z + 0.042, 0.046, 0.048, TIRE, STEEL),
    ...axleWheel(-0.102, 0.116, z + 0.042, 0.046, 0.048, TIRE, STEEL),
  );

  return orientVehicle(mesh, heading, pitch);
}

/** Tracked Go-Karts art style registered into the transport-track atlas generator. */
export const GO_KARTS_STYLE: TransportStyle = {
  style: 'go-karts',
  variants: GO_KART_LIVERIES,
  track: goKartsTrackMesh,
  car: goKartCarMesh,
};
