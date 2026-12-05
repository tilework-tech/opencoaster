import { beam, box, material, polygon, quad } from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import { hash2 } from '../noise';
import { ramp, worldRamp } from '../palette';
import { PATH_MATERIALS } from './paths';
import type { PathStyle } from './paths';

/** Tile-unit height of one simulation height level. */
const LEVEL = 0.25;
/** Distance of each corner pier/post from the tile centre; piers stand under the slab's corners. */
const POST_OFFSET = 0.36;

const CORNERS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

const SIDES: ReadonlyArray<readonly [a: readonly [number, number], b: readonly [number, number]]> =
  [
    [
      [-1, -1],
      [1, -1],
    ],
    [
      [1, -1],
      [1, 1],
    ],
    [
      [1, 1],
      [-1, 1],
    ],
    [
      [-1, 1],
      [-1, -1],
    ],
  ];

const IRON = material(ramp('steel'), { finish: 'metal', levelBias: -2 });
const STEEL_WEB = material(ramp('steel'), { finish: 'metal', levelBias: -1 });
const STEEL_FLANGE = material(ramp('steel'), { finish: 'metal', levelBias: 0 });
const TIMBER_DARK = material(ramp('wood'), { finish: 'wood', levelBias: -1 });
const TIMBER_LIGHT = material(ramp('timber'), { finish: 'wood' });
const STONE_TRIM = material(ramp('stone'), { finish: 'masonry', levelBias: 0 });
const STONE_DARK = material(ramp('stone'), { finish: 'masonry', levelBias: -1 });

type SupportFamily = 'timber' | 'masonry' | 'steel';

function supportFamily(style: PathStyle): SupportFamily {
  if (style === 'boardwalk' || style === 'dirt') return 'timber';
  const pattern = PATH_MATERIALS[style].pattern;
  if (
    pattern === 'brick' ||
    pattern === 'brickwork' ||
    pattern === 'paving' ||
    style === 'ash' ||
    style === 'terracotta'
  ) {
    return 'masonry';
  }
  return 'steel';
}

const MASONRY_CACHE = new Map<string, Material>();
function coursedMasonry(paletteName: string): Material {
  const cached = MASONRY_CACHE.get(paletteName);
  if (cached) return cached;
  const colors = ramp(paletteName);
  const shades = worldRamp(colors);
  const mat = material(colors, {
    finish: 'masonry',
    shader: ([x, y, z], level) => {
      const course = z * 20;
      const row = Math.floor(course);
      const along = (x + y) * 7 + (row & 1) * 0.5;
      const jointZ = course - row;
      const jointX = along - Math.floor(along);
      const mortar = jointZ < 0.14 || jointX < 0.11;
      const bevel = !mortar && jointZ < 0.28 ? 1.1 : 0;
      const tone = (hash2(Math.floor(along), row, 29) - 0.5) * 2.2;
      const idx = Math.round(level * 2 - 1 + (mortar ? -2.6 : bevel) + tone);
      return shades[Math.max(0, Math.min(shades.length - 1, idx))]!;
    },
  });
  MASONRY_CACHE.set(paletteName, mat);
  return mat;
}

/** Heights are authored in tile units and rendered in simulation levels. */
function inLevels(mesh: Mesh): Mesh {
  return mesh.map((t) => ({
    material: t.material,
    v: t.v.map((p) => [p[0], p[1], p[2] / LEVEL]) as unknown as (typeof t)['v'],
  }));
}

/**
 * Timber trestle bent: heavy dark wood corner posts with iron splice bands and X-brace struts.
 */
function timberColumn(): Mesh {
  const out: Mesh = [];
  const half = 0.056;
  for (const [sx, sy] of CORNERS) {
    const cx = sx * POST_OFFSET;
    const cy = sy * POST_OFFSET;
    out.push(
      ...box([cx - half, cy - half, 0], [cx + half, cy + half, LEVEL], TIMBER_DARK),
      // Bolted iron collar plate at mid-height
      ...box(
        [cx - half - 0.008, cy - half - 0.008, LEVEL * 0.44],
        [cx + half + 0.008, cy + half + 0.008, LEVEL * 0.56],
        IRON,
      ),
    );
  }
  // Horizontal girt tie & diagonal X-bracing timber struts on all four trestle faces
  for (const [[ax, ay], [bx, by]] of SIDES) {
    const pA: Vec3 = [ax * POST_OFFSET, ay * POST_OFFSET, 0.025];
    const pB: Vec3 = [bx * POST_OFFSET, by * POST_OFFSET, 0.025];
    const tA: Vec3 = [ax * POST_OFFSET, ay * POST_OFFSET, LEVEL - 0.025];
    const tB: Vec3 = [bx * POST_OFFSET, by * POST_OFFSET, LEVEL - 0.025];
    out.push(
      ...beam(pA, tB, 0.036, TIMBER_LIGHT),
      ...beam(pB, tA, 0.036, TIMBER_LIGHT),
      ...beam(
        [ax * POST_OFFSET, ay * POST_OFFSET, LEVEL * 0.5],
        [bx * POST_OFFSET, by * POST_OFFSET, LEVEL * 0.5],
        0.038,
        TIMBER_DARK,
      ),
    );
  }
  return out;
}

/** Timber trestle deck cap: stout timber header beams, diagonal corbel knee braces, and iron gussets. */
function timberCap(): Mesh {
  const out: Mesh = [];
  const half = 0.058;
  for (const [sx, sy] of CORNERS) {
    const cx = sx * POST_OFFSET;
    const cy = sy * POST_OFFSET;
    out.push(
      ...box([cx - half, cy - half, 0], [cx + half, cy + half, LEVEL], TIMBER_DARK),
      ...box([cx - 0.072, cy - 0.072, LEVEL - 0.068], [cx + 0.072, cy + 0.072, LEVEL], IRON),
    );
  }
  for (const [[ax, ay], [bx, by]] of SIDES) {
    const x0 = ax * POST_OFFSET;
    const y0 = ay * POST_OFFSET;
    const x1 = bx * POST_OFFSET;
    const y1 = by * POST_OFFSET;
    const mx = (x0 + x1) * 0.5;
    const my = (y0 + y1) * 0.5;
    // Heavy upper ledger beam + paired diagonal corbel braces into mid-span
    out.push(
      ...beam([x0, y0, LEVEL - 0.032], [x1, y1, LEVEL - 0.032], 0.066, TIMBER_LIGHT),
      ...beam([x0, y0, 0.04], [mx, my, LEVEL - 0.045], 0.042, TIMBER_DARK),
      ...beam([x1, y1, 0.04], [mx, my, LEVEL - 0.045], 0.042, TIMBER_DARK),
      // Central timber bolster block under the deck
      ...box(
        [mx - 0.055, my - 0.055, LEVEL - 0.072],
        [mx + 0.055, my + 0.055, LEVEL],
        TIMBER_LIGHT,
      ),
    );
  }
  return out;
}

/**
 * Builds a recessed masonry spandrel arch spanning between two corner piers along one face of the
 * tile, with curved underside intrados and protruding keystone.
 */
function masonryArchFace(
  a: readonly [number, number],
  b: readonly [number, number],
  zSpring: number,
  zTop: number,
  wallMat: Material,
  trimMat: Material,
): Mesh {
  const x0 = a[0] * POST_OFFSET;
  const y0 = a[1] * POST_OFFSET;
  const x1 = b[0] * POST_OFFSET;
  const y1 = b[1] * POST_OFFSET;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  // Outward normal pointing away from tile center
  const nx = (y0 + y1 === 0 ? Math.sign(x0 + x1) : 0) || (x0 + x1 === 0 ? 0 : dy / len);
  const ny = (x0 + x1 === 0 ? Math.sign(y0 + y1) : 0) || (y0 + y1 === 0 ? 0 : -dx / len);
  const halfThick = 0.058;
  const steps = 6;
  const rise = zTop - zSpring - 0.045;
  const spanInset = 0.12;
  const out: Mesh = [];

  for (let i = 0; i < steps; i++) {
    const t0 = spanInset + (i / steps) * (1 - 2 * spanInset);
    const t1 = spanInset + ((i + 1) / steps) * (1 - 2 * spanInset);
    const a0 = (i / steps) * Math.PI;
    const a1 = ((i + 1) / steps) * Math.PI;
    const za0 = zSpring + Math.sin(a0) * rise;
    const za1 = zSpring + Math.sin(a1) * rise;
    const px0 = x0 + dx * t0;
    const py0 = y0 + dy * t0;
    const px1 = x0 + dx * t1;
    const py1 = y0 + dy * t1;

    for (const side of [-1, 1]) {
      const ox = nx * halfThick * side;
      const oy = ny * halfThick * side;
      out.push(
        ...quad(
          [
            [px0 + ox, py0 + oy, za0],
            [px1 + ox, py1 + oy, za1],
            [px1 + ox, py1 + oy, zTop],
            [px0 + ox, py0 + oy, zTop],
          ],
          wallMat,
        ),
      );
    }
    // Arch soffit (underside curve)
    out.push(
      ...quad(
        [
          [px0 - nx * halfThick, py0 - ny * halfThick, za0],
          [px1 - nx * halfThick, py1 - ny * halfThick, za1],
          [px1 + nx * halfThick, py1 + ny * halfThick, za1],
          [px0 + nx * halfThick, py0 + ny * halfThick, za0],
        ],
        trimMat,
      ),
    );
  }
  // Protruding carved stone keystone at the crown of the arch
  const mx = (x0 + x1) * 0.5;
  const my = (y0 + y1) * 0.5;
  const kx = Math.abs(nx) > 0.5 ? halfThick + 0.014 : 0.048;
  const ky = Math.abs(ny) > 0.5 ? halfThick + 0.014 : 0.048;
  out.push(
    ...box([mx - kx, my - ky, zSpring + rise - 0.018], [mx + kx, my + ky, zTop + 0.002], trimMat),
  );
  return out;
}

/** Masonry viaduct pier column: chunky coursed stone/brick corner piers with belt courses and lower tie arch. */
function masonryColumn(paletteName: string): Mesh {
  const mat = coursedMasonry(paletteName);
  const trim = paletteName === 'stone' || paletteName === 'paving' ? STONE_DARK : STONE_TRIM;
  const out: Mesh = [];
  const half = 0.082;
  for (const [sx, sy] of CORNERS) {
    const cx = sx * POST_OFFSET;
    const cy = sy * POST_OFFSET;
    out.push(
      ...box([cx - half, cy - half, 0], [cx + half, cy + half, LEVEL], mat),
      // Carved horizontal stone belt-course molding wrapping each pier
      ...box(
        [cx - half - 0.014, cy - half - 0.014, LEVEL * 0.42],
        [cx + half + 0.014, cy + half + 0.014, LEVEL * 0.58],
        trim,
      ),
    );
  }
  // Connecting lower masonry spandrel lintel/arch between piers
  for (const [a, b] of SIDES) {
    out.push(...masonryArchFace(a, b, LEVEL * 0.22, LEVEL * 0.56, mat, trim));
  }
  return out;
}

/** Masonry viaduct cap: heavy piers with stone capitals, sculpted full-height viaduct arches, and cornice band. */
function masonryCap(paletteName: string): Mesh {
  const mat = coursedMasonry(paletteName);
  const trim = paletteName === 'stone' || paletteName === 'paving' ? STONE_DARK : STONE_TRIM;
  const out: Mesh = [];
  const half = 0.084;
  for (const [sx, sy] of CORNERS) {
    const cx = sx * POST_OFFSET;
    const cy = sy * POST_OFFSET;
    out.push(
      ...box([cx - half, cy - half, 0], [cx + half, cy + half, LEVEL - 0.032], mat),
      // Flared moulded stone pier capital beneath the cornice
      ...box(
        [cx - half - 0.02, cy - half - 0.02, LEVEL - 0.052],
        [cx + half + 0.02, cy + half + 0.02, LEVEL],
        trim,
      ),
    );
  }
  for (const [a, b] of SIDES) {
    out.push(...masonryArchFace(a, b, 0.02, LEVEL - 0.024, mat, trim));
    // Projecting stone cornice molding directly beneath the elevated path slab
    out.push(
      ...beam(
        [a[0] * POST_OFFSET, a[1] * POST_OFFSET, LEVEL - 0.018],
        [b[0] * POST_OFFSET, b[1] * POST_OFFSET, LEVEL - 0.018],
        0.135,
        trim,
        0.036,
      ),
    );
  }
  return out;
}

/** Steel girder viaduct column: flanged H-section steel legs, X-bracing, and central riveted gusset plate. */
function steelColumn(paletteName: string): Mesh {
  const accent =
    paletteName === 'asphalt'
      ? STEEL_FLANGE
      : material(ramp(paletteName), { finish: 'metal', levelBias: -1 });
  const out: Mesh = [];
  for (const [sx, sy] of CORNERS) {
    const cx = sx * POST_OFFSET;
    const cy = sy * POST_OFFSET;
    // Flanged H-column silhouette (wider flanges + recessed dark web)
    out.push(
      ...box([cx - 0.058, cy - 0.024, 0], [cx + 0.058, cy + 0.024, LEVEL], STEEL_WEB),
      ...box([cx - 0.024, cy - 0.058, 0], [cx + 0.024, cy + 0.058, LEVEL], STEEL_WEB),
      ...box([cx - 0.064, cy - 0.064, LEVEL * 0.44], [cx + 0.064, cy + 0.064, LEVEL * 0.56], IRON),
    );
  }
  for (const [[ax, ay], [bx, by]] of SIDES) {
    const x0 = ax * POST_OFFSET;
    const y0 = ay * POST_OFFSET;
    const x1 = bx * POST_OFFSET;
    const y1 = by * POST_OFFSET;
    const mx = (x0 + x1) * 0.5;
    const my = (y0 + y1) * 0.5;
    // Crisp steel cross-bracing struts meeting at a central riveted gusset plate
    out.push(
      ...beam([x0, y0, 0.02], [x1, y1, LEVEL - 0.02], 0.026, STEEL_FLANGE),
      ...beam([x1, y1, 0.02], [x0, y0, LEVEL - 0.02], 0.026, STEEL_FLANGE),
      ...beam([x0, y0, LEVEL * 0.5], [x1, y1, LEVEL * 0.5], 0.032, accent),
      ...box([mx - 0.042, my - 0.042, LEVEL * 0.38], [mx + 0.042, my + 0.042, LEVEL * 0.62], IRON),
    );
  }
  return out;
}

/** Steel girder viaduct cap: deep flanged bridge I-girders with vertical stiffeners and diagonal haunch braces. */
function steelCap(paletteName: string): Mesh {
  const girderMat =
    paletteName === 'asphalt'
      ? STEEL_FLANGE
      : material(ramp(paletteName), { finish: 'metal', levelBias: 0 });
  const out: Mesh = [];
  for (const [sx, sy] of CORNERS) {
    const cx = sx * POST_OFFSET;
    const cy = sy * POST_OFFSET;
    out.push(
      ...box([cx - 0.062, cy - 0.026, 0], [cx + 0.062, cy + 0.026, LEVEL], STEEL_WEB),
      ...box([cx - 0.026, cy - 0.062, 0], [cx + 0.026, cy + 0.062, LEVEL], STEEL_WEB),
      ...box([cx - 0.076, cy - 0.076, LEVEL - 0.092], [cx + 0.076, cy + 0.076, LEVEL], IRON),
    );
  }
  for (const [[ax, ay], [bx, by]] of SIDES) {
    const x0 = ax * POST_OFFSET;
    const y0 = ay * POST_OFFSET;
    const x1 = bx * POST_OFFSET;
    const y1 = by * POST_OFFSET;
    // Deep bridge plate girder web + wider top & bottom steel flanges
    out.push(
      ...beam([x0, y0, LEVEL - 0.048], [x1, y1, LEVEL - 0.048], 0.056, girderMat, 0.084),
      ...beam([x0, y0, LEVEL - 0.012], [x1, y1, LEVEL - 0.012], 0.094, IRON, 0.022),
      ...beam([x0, y0, LEVEL - 0.088], [x1, y1, LEVEL - 0.088], 0.088, IRON, 0.022),
    );
    // Vertical web stiffeners along the steel plate girder
    for (const frac of [0.28, 0.5, 0.72]) {
      const sx = x0 + (x1 - x0) * frac;
      const sy = y0 + (y1 - y0) * frac;
      out.push(
        ...box(
          [sx - 0.036, sy - 0.036, LEVEL - 0.09],
          [sx + 0.036, sy + 0.036, LEVEL - 0.01],
          STEEL_WEB,
        ),
      );
    }
    // Diagonal steel haunch brackets transferring deck load into the columns
    const q1x = x0 + (x1 - x0) * 0.28;
    const q1y = y0 + (y1 - y0) * 0.28;
    const q2x = x0 + (x1 - x0) * 0.72;
    const q2y = y0 + (y1 - y0) * 0.72;
    out.push(
      ...beam([x0, y0, 0.025], [q1x, q1y, LEVEL - 0.082], 0.03, IRON),
      ...beam([x1, y1, 0.025], [q2x, q2y, LEVEL - 0.082], 0.03, IRON),
    );
  }
  return out;
}

/** One level of architectural bridge piers/trestles/girders tailored to the path's material family. */
export function pathSupportColumnMesh(style: PathStyle): Mesh {
  const family = supportFamily(style);
  const paletteName = PATH_MATERIALS[style].palette;
  if (family === 'timber') return inLevels(timberColumn());
  if (family === 'masonry') return inLevels(masonryColumn(paletteName));
  return inLevels(steelColumn(paletteName));
}

/** Topmost bridge level: sculpted arches, timber corbel caps, or flanged steel girders carrying the slab. */
export function pathSupportCapMesh(style: PathStyle): Mesh {
  const family = supportFamily(style);
  const paletteName = PATH_MATERIALS[style].palette;
  if (family === 'timber') return inLevels(timberCap());
  if (family === 'masonry') return inLevels(masonryCap(paletteName));
  return inLevels(steelCap(paletteName));
}

/** Tiered bevelled ashlar stone masonry footings with bolted dark iron anchor plates at each corner pier. */
export function pathSupportBaseMesh(): Mesh {
  const out: Mesh = [];
  for (const [sx, sy] of CORNERS) {
    const cx = sx * POST_OFFSET;
    const cy = sy * POST_OFFSET;
    // Lower wider stepped footing slab
    out.push(...box([cx - 0.115, cy - 0.115, 0], [cx + 0.115, cy + 0.115, 0.034], STONE_DARK));
    // Chamfered middle stone plinth block
    const low = 0.11;
    const high = 0.088;
    const z0 = 0.034;
    const z1 = 0.068;
    const lo: Vec3[] = [
      [cx - low, cy - low, z0],
      [cx + low, cy - low, z0],
      [cx + low, cy + low, z0],
      [cx - low, cy + low, z0],
    ];
    const hi: Vec3[] = [
      [cx - high, cy - high, z1],
      [cx + high, cy - high, z1],
      [cx + high, cy + high, z1],
      [cx - high, cy + high, z1],
    ];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      out.push(...quad([lo[i]!, lo[j]!, hi[j]!, hi[i]!], STONE_TRIM));
    }
    out.push(
      ...polygon(hi, STONE_TRIM),
      // Bolted iron anchor baseplate seated atop the stone pier footing
      ...box([cx - 0.072, cy - 0.072, z1], [cx + 0.072, cy + 0.072, z1 + 0.016], IRON),
    );
  }
  return inLevels(out);
}
