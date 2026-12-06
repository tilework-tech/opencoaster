import {
  DEFAULT_QUEUE_STYLE,
  PATH_RAILINGS,
  PATH_STYLES as PAVING,
  PathRailing,
} from '../../../src/sim/map/styles';
import type { PathSpriteStyle } from '../../../src/sim/map/styles';
import { material, polygon, quad } from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import { ramp, worldRamp } from '../palette';
import { hash2, voronoi } from '../noise';

export const PATH_STYLES: readonly PathSpriteStyle[] = [...PAVING, DEFAULT_QUEUE_STYLE].map(
  ({ key }) => key,
);
export type PathStyle = PathSpriteStyle;

export const PATH_MATERIALS = Object.fromEntries(
  [...PAVING, DEFAULT_QUEUE_STYLE].map((style) => [style.key, style]),
) as Record<PathStyle, (typeof PAVING)[number] | typeof DEFAULT_QUEUE_STYLE>;

const PX = 1 / 16;
/** Height of the path surface above the ground. */
const SURFACE = PX;
/** Flush low-profile path edge lip above the ground (no tall glowing curb border). */
const KERB_TOP = 1.45 * PX;
const KERB_WIDTH = 0.048;
const HALF = 0.5;

/** Unit direction vectors of connection bits: 0 = +x, 1 = +y, 2 = -x, 3 = -y. */
const DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

function surfaceMaterial(style: PathStyle, direction: number, sloped = false): Material {
  const spec = PATH_MATERIALS[style];
  const colors = ramp(spec.palette);
  const shades = worldRamp(colors);
  const yellow = ramp('yellow');
  const white = ramp('white');
  const shade = (value: number) =>
    shades[Math.max(0, Math.min(shades.length - 1, Math.round(value)))];
  return material(colors, {
    shader: ([x, y], level) => {
      const gx = Math.floor(x * 56);
      const gy = Math.floor(y * 56);
      const grain = hash2(gx, gy, 11);
      const coarse = hash2(gx >> 1, gy >> 1, 29);
      const base = level * 2 - 2;
      const along = direction % 2 === 0 ? x : y;
      const across = direction % 2 === 0 ? y : x;

      // Crisp 4-step architectural stair treads + shaded risers on sloped paved footpaths
      const stairOffset = (() => {
        if (!sloped || spec.pattern === 'road' || spec.pattern === 'gravel') return 0;
        const dirSign = direction < 2 ? 1 : -1;
        const progress = (along * dirSign + 0.5) * 4;
        const stepFrac = progress - Math.floor(progress);
        if (stepFrac < 0.2) return -3.2; // crisp vertical riser shadow
        if (stepFrac < 0.34) return 1.8; // sunlit nosing edge highlight
        return 0.35; // sunlit flat tread
      })();

      switch (spec.pattern) {
        case 'road':
          if (Math.abs(across) < 0.036 && Math.abs(along) < 0.27) return yellow[4]!;
          if (Math.abs(Math.abs(across) - 0.38) < 0.022) return white[2]!;
          return shade(
            base +
              (grain < 0.16 ? -1.2 : grain > 0.84 ? 1.1 : 0) +
              (coarse > 0.78 ? 0.6 : coarse < 0.22 ? -0.6 : 0),
          );
        case 'asphalt': {
          // Calm fine-grained mineral aggregate tarmac with restrained expansion seams & curb recess
          const nearCurb = Math.abs(x) > 0.39 || Math.abs(y) > 0.39;
          const expansion =
            Math.abs(Math.abs(x) - 0.485) < 0.014 || Math.abs(Math.abs(y) - 0.485) < 0.014;
          const pebble = grain > 0.85 ? 0.9 : grain < 0.14 ? -0.85 : 0;
          const mottle = (coarse - 0.5) * 0.95;
          const gutter = nearCurb ? -0.65 : 0;
          const seam = expansion ? -1.0 : 0;
          return shade(base + 0.3 + pebble + mottle + gutter + seam + stairOffset);
        }
        case 'gravel': {
          // Calm compacted earth/sandstone gravel with subtle pebbles & worn track center
          const cluster = hash2(gx >> 1, gy >> 1, 17);
          const wornCenter = Math.abs(across) < 0.2 ? 0.55 : -0.25;
          const pebble = cluster > 0.76 ? 1.15 : cluster < 0.16 ? -0.95 : 0;
          return shade(base + wornCenter + pebble + (grain - 0.5) * 2.2);
        }
        case 'paving': {
          // Calm, refined sunlit cobblestone / crazy-paving flagstones with soft warm grout (~52% lower contrast)
          const cell = voronoi(x, y, 4.5, 5);
          if (cell.gap < 0.09) return shade(base - 2.0);
          const stone = (hash2(cell.id, 1, 9) - 0.5) * 1.65;
          const bevel = cell.gap < 0.24 ? (cell.light > 0 ? 0.75 : -0.65) : 0;
          return shade(base + 0.25 + stone + bevel + (grain - 0.5) * 0.7 + stairOffset);
        }
        case 'brick': {
          // Clean, readable queue-line pavers with restrained mortar so guests & rails pop cleanly
          const edgeStripe = Math.abs(Math.abs(across) - 0.34) < 0.034;
          if (edgeStripe) return white[stairOffset < -1 ? 1 : 4]!;
          const course = (y + 0.5) * 6;
          const row = Math.floor(course);
          const brick = (x + 0.5) * 4 + (row & 1) * 0.5;
          const jointY = course - row;
          const jointX = brick - Math.floor(brick);
          if (jointY < 0.12 || jointX < 0.085) return shade(base - 2.0);
          const bevel = jointY < 0.26 || jointX > 0.87 ? 0.85 : jointY > 0.85 ? -0.6 : 0;
          const checkerAccent = ((Math.floor(brick) + row) & 1) === 0 ? 0.45 : -0.35;
          return shade(base + 0.45 + checkerAccent + bevel + (grain - 0.5) * 0.7 + stairOffset);
        }
        case 'brickwork': {
          // Refined warm terracotta brickwork with calm, low-contrast mortar & gentle clay variation
          const course = (y + 0.5) * 6;
          const row = Math.floor(course);
          const brick = (x + 0.5) * 4 + (row & 1) * 0.5;
          const jointY = course - row;
          const jointX = brick - Math.floor(brick);
          if (jointY < 0.115 || jointX < 0.085) return shade(base - 2.15);
          const bevel = jointY < 0.26 || jointX > 0.87 ? 0.85 : jointY > 0.85 ? -0.6 : 0;
          const fired = (hash2(Math.floor(brick) % 4, row, 23) - 0.5) * 1.6;
          return shade(base + 0.35 + fired + bevel + (grain - 0.5) * 0.85 + stairOffset);
        }
        case 'planks': {
          // Refined sunlit cedar boardwalk planks with clean restrained seams & gentle wood grain
          const course = (y + 0.5) * 7;
          const board = Math.floor(course);
          const seam = course - board;
          const end = (x + 0.5 + (board % 3) / 3) % 1;
          if (seam < 0.115 || end < 0.025) return shade(base - 2.25);
          const bolt =
            ((end > 0.05 && end < 0.09) || (end > 0.92 && end < 0.96)) &&
            (Math.abs(seam - 0.34) < 0.08 || Math.abs(seam - 0.72) < 0.08);
          if (bolt) return shade(base - 1.7);
          const fibre = hash2(Math.floor(x * 10), Math.floor(y * 116), 42);
          const knot = hash2(board, Math.floor(x * 21), 59) > 0.95;
          const edge = seam < 0.25 ? 0.8 : seam > 0.86 ? -0.65 : 0;
          const boardTint = (hash2(board, 0, 8) - 0.5) * 1.25;
          return shade(
            base + 0.35 + edge + fibre * 1.2 - 0.6 + (knot ? -1.0 : 0) + boardTint + stairOffset,
          );
        }
      }
    },
  });
}

function kerbMaterial(style: PathStyle): Material {
  const spec = PATH_MATERIALS[style];
  const wood = style === 'dirt' || style === 'boardwalk';
  const palette = wood
    ? 'wood'
    : spec.pattern === 'asphalt' || spec.pattern === 'road'
      ? 'asphalt'
      : spec.pattern === 'brickwork' || style === 'terracotta'
        ? 'brick'
        : spec.pattern === 'paving'
          ? 'paving'
          : 'stone';
  return material(ramp(palette), {
    finish: wood ? 'wood' : 'masonry',
    levelBias: -1,
  });
}

/** Kerb strip along one tile edge without end caps so adjacent tiles join cleanly. */
function kerbStrip(direction: number, lift: (x: number, y: number) => number, mat: Material): Mesh {
  const [dx, dy] = DIRECTIONS[direction];
  const along: readonly [number, number] = [-dy, dx];
  const point = (side: number, t: number, z: number): Vec3 => {
    const x = dx * side + along[0] * t;
    const y = dy * side + along[1] * t;
    return [x, y, z + lift(x, y)];
  };
  const out = HALF;
  const inner = HALF - KERB_WIDTH;
  return [
    ...quad(
      [
        point(inner, -HALF, KERB_TOP),
        point(out, -HALF, KERB_TOP),
        point(out, HALF, KERB_TOP),
        point(inner, HALF, KERB_TOP),
      ],
      mat,
    ),
    ...quad(
      [
        point(out, -HALF, 0),
        point(out, HALF, 0),
        point(out, HALF, KERB_TOP),
        point(out, -HALF, KERB_TOP),
      ],
      mat,
    ),
    ...quad(
      [
        point(inner, -HALF, SURFACE),
        point(inner, HALF, SURFACE),
        point(inner, HALF, KERB_TOP),
        point(inner, -HALF, KERB_TOP),
      ],
      mat,
    ),
  ];
}

function queueRails(
  direction: number,
  lift: (x: number, y: number) => number,
  railing: PathRailing = PathRailing.Default,
): Mesh {
  const style = PATH_RAILINGS[railing]!;
  const finish =
    style.key === 'timber' || style.key === 'rope'
      ? 'wood'
      : style.key === 'stone'
        ? 'masonry'
        : style.key === 'glass'
          ? 'glass'
          : 'metal';
  const railMaterial = material(ramp(style.rail), { finish });
  const postMaterial = material(ramp(style.post), { finish });
  const [dx, dy] = DIRECTIONS[direction];
  const mesh: Mesh = [];
  const inset = HALF - 0.045;
  const top = 8 * PX;
  const post = PX * 1.5;
  const bar = PX * 1.5;
  const postAt = (t: number): Mesh => {
    const x = dx * inset - dy * t;
    const y = dy * inset + dx * t;
    const z = lift(x, y);
    return [
      ...quad(
        [
          [x - post / 2, y - post / 2, z + top],
          [x + post / 2, y - post / 2, z + top],
          [x + post / 2, y + post / 2, z + top],
          [x - post / 2, y + post / 2, z + top],
        ],
        postMaterial,
      ),
      ...quad(
        [
          [x - post / 2, y + post / 2, z + KERB_TOP],
          [x + post / 2, y + post / 2, z + KERB_TOP],
          [x + post / 2, y + post / 2, z + top],
          [x - post / 2, y + post / 2, z + top],
        ],
        postMaterial,
      ),
      ...quad(
        [
          [x + post / 2, y - post / 2, z + KERB_TOP],
          [x + post / 2, y + post / 2, z + KERB_TOP],
          [x + post / 2, y + post / 2, z + top],
          [x + post / 2, y - post / 2, z + top],
        ],
        postMaterial,
      ),
    ];
  };
  const railAt = (z: number): Mesh => {
    const a: Vec3 = [dx * inset + dy * HALF, dy * inset - dx * HALF, 0];
    const b: Vec3 = [dx * inset - dy * HALF, dy * inset + dx * HALF, 0];
    const za = z + lift(a[0], a[1]);
    const zb = z + lift(b[0], b[1]);
    return quad(
      [
        [a[0], a[1], za],
        [b[0], b[1], zb],
        [b[0], b[1], zb + bar],
        [a[0], a[1], za + bar],
      ],
      railMaterial,
    );
  };
  mesh.push(...postAt(-HALF + PX), ...postAt(0), ...postAt(HALF - PX));
  if (style.key === 'glass') mesh.push(...railAt(top - 3 * PX));
  else
    for (let rail = 0; rail < style.bars; rail++)
      mesh.push(...railAt(top - (2 + rail * (style.bars === 3 ? 2 : 3.5)) * PX));
  return mesh;
}

/**
 * The rail and posts along one edge of a flat queue piece. Edges facing the camera (directions 0
 * and 1) are drawn as separate sprites after the people standing on the tile, so guests stand
 * between the rails; the piece itself carries only the edges behind them.
 */
export function queueRailMesh(
  direction: number,
  railing = PathRailing.Default,
  slope?: number,
): Mesh {
  const rise = slope === undefined ? undefined : DIRECTIONS[slope];
  return queueRails(direction, (x, y) => (rise ? x * rise[0] + y * rise[1] + HALF : 0), railing);
}

export interface PathOptions {
  style: PathStyle;
  /** Bit d set when the piece joins its neighbour in direction d. */
  mask: number;
  /** Direction the ramp rises toward, one level across the tile; omitted for flat pieces. */
  slope?: number;
  bare?: true;
}

/** Geometry of one footpath piece: surface slab, kerbs on the closed sides, queue rails. */
export function pathMesh(options: PathOptions): Mesh {
  const { style, slope } = options;
  const surface = surfaceMaterial(style, slope ?? (options.mask & 5 ? 0 : 1), slope !== undefined);
  const kerb = kerbMaterial(style);
  const lift =
    slope === undefined
      ? () => 0
      : (x: number, y: number): number => {
          const [dx, dy] = DIRECTIONS[slope];
          return (x * dx + y * dy + HALF) * 1;
        };
  const corner = (x: number, y: number): Vec3 => [x, y, SURFACE + lift(x, y)];
  const mesh: Mesh = quad(
    [corner(-HALF, -HALF), corner(HALF, -HALF), corner(HALF, HALF), corner(-HALF, HALF)],
    surface,
  );
  const closed =
    slope === undefined
      ? [0, 1, 2, 3].filter((d) => (options.mask & (1 << d)) === 0)
      : [(slope + 1) & 3, (slope + 3) & 3];
  for (const d of closed) {
    mesh.push(...kerbStrip(d, lift, kerb));
    const nearEdge = slope === undefined && d < 2;
    if (style === 'queue' && !options.bare && !nearEdge) mesh.push(...queueRails(d, lift));
  }
  if (slope !== undefined) {
    // Underside wedge on the two lateral sides keeps the ramp from floating above the ground.
    const [dx, dy] = DIRECTIONS[slope];
    for (const side of [1, -1]) {
      const sx = dy * side * HALF;
      const sy = -dx * side * HALF;
      const low: Vec3 = [sx - dx * HALF, sy - dy * HALF, 0];
      const high: Vec3 = [sx + dx * HALF, sy + dy * HALF, 0];
      mesh.push(
        ...polygon([low, high, [high[0], high[1], SURFACE + 1], [low[0], low[1], SURFACE]], kerb),
      );
    }
  }
  return mesh;
}
