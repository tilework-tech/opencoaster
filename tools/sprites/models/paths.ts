import {
  DEFAULT_QUEUE_STYLE,
  PATH_RAILINGS,
  PATH_STYLES as PAVING,
  PathRailing,
} from '../../../src/sim/map/styles';
import type { PathSpriteStyle } from '../../../src/sim/map/styles';
import { material, polygon, quad } from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import { ramp } from '../palette';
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
/** Kerb top above the ground. */
const KERB_TOP = 3 * PX;
const KERB_WIDTH = 0.09;
const HALF = 0.5;

/** Unit direction vectors of connection bits: 0 = +x, 1 = +y, 2 = -x, 3 = -y. */
const DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

function surfaceMaterial(style: PathStyle, direction: number): Material {
  const spec = PATH_MATERIALS[style];
  const colors = ramp(spec.palette);
  switch (spec.pattern) {
    case 'road':
    case 'asphalt': {
      return material(colors, {
        shader: (p, level) => {
          const along = p[direction % 2]!;
          const across = p[1 - (direction % 2)]!;
          if (spec.pattern === 'road' && Math.abs(across) < PX && Math.abs(along) < 0.26)
            return ramp('yellow')[3]!;
          const speck = hash2(Math.floor(p[0] * 64), Math.floor(p[1] * 64), 3);
          const shade = speck < 0.07 ? level - 1 : speck > 0.95 ? level + 1 : level;
          return colors[Math.max(0, Math.min(4, shade - 1))];
        },
      });
    }
    case 'paving': {
      return material(colors, {
        shader: (p, level) => {
          const cell = voronoi(p[0], p[1], 4, 5);
          if (cell.gap < 0.13) return colors[0];
          const tone = Math.floor(hash2(cell.id, 1, 9) * 3) - 1;
          return colors[Math.max(0, Math.min(4, level - 1 + tone))];
        },
      });
    }
    case 'gravel': {
      return material(colors, {
        shader: (p, level) => {
          const gx = Math.floor(p[0] * 32);
          const gy = Math.floor(p[1] * 32);
          const n = hash2(gx, gy, 11);
          const tone = n < 0.18 ? -1 : n > 0.9 ? 1 : 0;
          return colors[Math.max(0, Math.min(4, level - 1 + tone))];
        },
      });
    }
    case 'brick': {
      return material(colors, {
        shader: (p, level) => {
          const rowSeam = Math.floor((p[1] + 0.5) * 8) !== Math.floor((p[1] + 0.5 + PX / 2) * 8);
          const bond = Math.floor((p[1] + 0.5) * 8) % 2 === 0 ? 0 : 0.0625;
          const colSeam =
            Math.floor((p[0] + 0.5 + bond) * 4) !== Math.floor((p[0] + 0.5 + bond + PX / 2) * 4);
          const base = rowSeam || colSeam ? level : level - 1;
          return colors[Math.max(0, Math.min(4, base))];
        },
      });
    }
  }
}

function kerbMaterial(style: PathStyle): Material {
  return material(ramp(style === 'dirt' ? 'wood' : 'stone'));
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
  const railMaterial = material(ramp(style.rail));
  const postMaterial = material(ramp(style.post));
  const [dx, dy] = DIRECTIONS[direction];
  const mesh: Mesh = [];
  const inset = HALF - KERB_WIDTH / 2;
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
  const surface = surfaceMaterial(style, slope ?? (options.mask & 5 ? 0 : 1));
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
