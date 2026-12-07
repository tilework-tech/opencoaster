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
 * Sleek timber bridge posts: clean wooden corner posts with trim dark iron splice bands —
 * completely open underneath so Zoo exhibits & greenery stay unobstructed.
 */
function timberColumn(): Mesh {
  const out: Mesh = [];
  const half = 0.03;
  for (const [sx, sy] of CORNERS) {
    const cx = sx * POST_OFFSET;
    const cy = sy * POST_OFFSET;
    out.push(
      ...box([cx - half, cy - half, 0], [cx + half, cy + half, LEVEL], TIMBER_DARK),
      // Trim bolted iron collar band at mid-height
      ...box(
        [cx - half - 0.005, cy - half - 0.005, LEVEL * 0.47],
        [cx + half + 0.005, cy + half + 0.005, LEVEL * 0.53],
        IRON,
      ),
    );
  }
  return out;
}

/** Sleek timber deck cap: trim wooden posts, neat ledger beams, and compact angled corner brackets. */
function timberCap(): Mesh {
  const out: Mesh = [];
  const half = 0.031;
  for (const [sx, sy] of CORNERS) {
    const cx = sx * POST_OFFSET;
    const cy = sy * POST_OFFSET;
    out.push(
      ...box([cx - half, cy - half, 0], [cx + half, cy + half, LEVEL], TIMBER_DARK),
      ...box([cx - 0.038, cy - 0.038, LEVEL - 0.04], [cx + 0.038, cy + 0.038, LEVEL], IRON),
    );
  }
  for (const [[ax, ay], [bx, by]] of SIDES) {
    const x0 = ax * POST_OFFSET;
    const y0 = ay * POST_OFFSET;
    const x1 = bx * POST_OFFSET;
    const y1 = by * POST_OFFSET;
    const q1x = x0 + (x1 - x0) * 0.22;
    const q1y = y0 + (y1 - y0) * 0.22;
    const q2x = x0 + (x1 - x0) * 0.78;
    const q2y = y0 + (y1 - y0) * 0.78;
    out.push(
      ...beam([x0, y0, LEVEL - 0.02], [x1, y1, LEVEL - 0.02], 0.034, TIMBER_LIGHT, 0.038),
      ...beam([x0, y0, LEVEL - 0.095], [q1x, q1y, LEVEL - 0.028], 0.018, TIMBER_DARK),
      ...beam([x1, y1, LEVEL - 0.095], [q2x, q2y, LEVEL - 0.028], 0.018, TIMBER_DARK),
    );
  }
  return out;
}

/**
 * Builds a sleek recessed masonry spandrel arch spanning between two corner piers along one face
 * of the tile, with curved underside intrados and compact keystone.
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
  const nx = (y0 + y1 === 0 ? Math.sign(x0 + x1) : 0) || (x0 + x1 === 0 ? 0 : dy / len);
  const ny = (x0 + x1 === 0 ? Math.sign(y0 + y1) : 0) || (y0 + y1 === 0 ? 0 : -dx / len);
  const halfThick = 0.034;
  const steps = 6;
  const rise = zTop - zSpring - 0.03;
  const spanInset = 0.1;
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
  const mx = (x0 + x1) * 0.5;
  const my = (y0 + y1) * 0.5;
  const kx = Math.abs(nx) > 0.5 ? halfThick + 0.009 : 0.032;
  const ky = Math.abs(ny) > 0.5 ? halfThick + 0.009 : 0.032;
  out.push(
    ...box([mx - kx, my - ky, zSpring + rise - 0.014], [mx + kx, my + ky, zTop + 0.002], trimMat),
  );
  return out;
}

/** Refined masonry bridge piers: slender coursed stone/brick corner columns with clean open bays. */
function masonryColumn(paletteName: string): Mesh {
  const mat = coursedMasonry(paletteName);
  const trim = paletteName === 'stone' || paletteName === 'paving' ? STONE_DARK : STONE_TRIM;
  const out: Mesh = [];
  const half = 0.044;
  for (const [sx, sy] of CORNERS) {
    const cx = sx * POST_OFFSET;
    const cy = sy * POST_OFFSET;
    out.push(
      ...box([cx - half, cy - half, 0], [cx + half, cy + half, LEVEL], mat),
      ...box(
        [cx - half - 0.007, cy - half - 0.007, LEVEL * 0.46],
        [cx + half + 0.007, cy + half + 0.007, LEVEL * 0.54],
        trim,
      ),
    );
  }
  return out;
}

/** Refined masonry viaduct cap: slender stone/brick piers, graceful shallow arches, and trim cornice. */
function masonryCap(paletteName: string): Mesh {
  const mat = coursedMasonry(paletteName);
  const trim = paletteName === 'stone' || paletteName === 'paving' ? STONE_DARK : STONE_TRIM;
  const out: Mesh = [];
  const half = 0.046;
  for (const [sx, sy] of CORNERS) {
    const cx = sx * POST_OFFSET;
    const cy = sy * POST_OFFSET;
    out.push(
      ...box([cx - half, cy - half, 0], [cx + half, cy + half, LEVEL - 0.024], mat),
      ...box(
        [cx - half - 0.01, cy - half - 0.01, LEVEL - 0.038],
        [cx + half + 0.01, cy + half + 0.01, LEVEL],
        trim,
      ),
    );
  }
  for (const [a, b] of SIDES) {
    out.push(...masonryArchFace(a, b, LEVEL * 0.42, LEVEL - 0.018, mat, trim));
    out.push(
      ...beam(
        [a[0] * POST_OFFSET, a[1] * POST_OFFSET, LEVEL - 0.014],
        [b[0] * POST_OFFSET, b[1] * POST_OFFSET, LEVEL - 0.014],
        0.066,
        trim,
        0.024,
      ),
    );
  }
  return out;
}

/**
 * Sleek classic isometric steel bridge posts: slender vertical structural steel corner columns —
 * zero cage-like horizontal ladders or X-trusses, so Aquarium tanks & Zoo exhibits stay wide open.
 */
function steelColumn(paletteName: string): Mesh {
  const postMat =
    paletteName === 'asphalt'
      ? STEEL_WEB
      : material(ramp(paletteName), { finish: 'metal', levelBias: -1 });
  const out: Mesh = [];
  const half = 0.026;
  for (const [sx, sy] of CORNERS) {
    const cx = sx * POST_OFFSET;
    const cy = sy * POST_OFFSET;
    out.push(
      ...box([cx - half, cy - half, 0], [cx + half, cy + half, LEVEL], postMat),
      ...box(
        [cx - half - 0.005, cy - half - 0.005, LEVEL * 0.47],
        [cx + half + 0.005, cy + half + 0.005, LEVEL * 0.53],
        STEEL_FLANGE,
      ),
    );
  }
  return out;
}

/** Sleek steel bridge cap: slim corner posts supporting a trim perimeter beam & crisp tiny brackets. */
function steelCap(paletteName: string): Mesh {
  const girderMat =
    paletteName === 'asphalt'
      ? STEEL_FLANGE
      : material(ramp(paletteName), { finish: 'metal', levelBias: 0 });
  const out: Mesh = [];
  const half = 0.027;
  for (const [sx, sy] of CORNERS) {
    const cx = sx * POST_OFFSET;
    const cy = sy * POST_OFFSET;
    out.push(
      ...box([cx - half, cy - half, 0], [cx + half, cy + half, LEVEL], STEEL_WEB),
      ...box([cx - 0.036, cy - 0.036, LEVEL - 0.042], [cx + 0.036, cy + 0.036, LEVEL], IRON),
    );
  }
  for (const [[ax, ay], [bx, by]] of SIDES) {
    const x0 = ax * POST_OFFSET;
    const y0 = ay * POST_OFFSET;
    const x1 = bx * POST_OFFSET;
    const y1 = by * POST_OFFSET;
    const q1x = x0 + (x1 - x0) * 0.18;
    const q1y = y0 + (y1 - y0) * 0.18;
    const q2x = x0 + (x1 - x0) * 0.82;
    const q2y = y0 + (y1 - y0) * 0.82;
    out.push(
      ...beam([x0, y0, LEVEL - 0.022], [x1, y1, LEVEL - 0.022], 0.03, girderMat, 0.038),
      ...beam([x0, y0, LEVEL - 0.007], [x1, y1, LEVEL - 0.007], 0.042, IRON, 0.012),
      ...beam([x0, y0, LEVEL - 0.082], [q1x, q1y, LEVEL - 0.038], 0.014, IRON),
      ...beam([x1, y1, LEVEL - 0.082], [q2x, q2y, LEVEL - 0.038], 0.014, IRON),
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

/** Compact bevelled stone masonry footings with trim iron anchor plates at each corner post. */
export function pathSupportBaseMesh(): Mesh {
  const out: Mesh = [];
  for (const [sx, sy] of CORNERS) {
    const cx = sx * POST_OFFSET;
    const cy = sy * POST_OFFSET;
    out.push(...box([cx - 0.068, cy - 0.068, 0], [cx + 0.068, cy + 0.068, 0.022], STONE_DARK));
    const low = 0.064;
    const high = 0.048;
    const z0 = 0.022;
    const z1 = 0.046;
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
      ...box([cx - 0.042, cy - 0.042, z1], [cx + 0.042, cy + 0.042, z1 + 0.012], IRON),
    );
  }
  return inLevels(out);
}
