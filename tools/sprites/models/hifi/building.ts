/**
 * Architectural parts shared by the detailed park buildings (park gate, station huts, stalls):
 * raised sign lettering, roof slabs with real thickness, framed windows with muntins, carriage
 * lanterns and board trims. Parts are authored facing +y and turned with `faceTo`.
 */
import { beam, rotateZ, translateMesh } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { bevelBox, lathe, merge, torus, tube } from './geom';

/** Rotates a part authored facing +y to face `dir` (+y, -y, +x or -x), about the origin. */
export function faceTo(mesh: Mesh, dir: '+y' | '-y' | '+x' | '-x'): Mesh {
  const angle =
    dir === '+y' ? 0 : dir === '-y' ? Math.PI : dir === '+x' ? -Math.PI / 2 : Math.PI / 2;
  return angle === 0 ? mesh : rotateZ(mesh, angle);
}

const FONT: Record<string, readonly string[]> = {
  A: ['010', '101', '111', '101', '101'],
  C: ['011', '100', '100', '100', '011'],
  D: ['110', '101', '101', '101', '110'],
  E: ['111', '100', '110', '100', '111'],
  F: ['111', '100', '110', '100', '100'],
  I: ['111', '010', '010', '010', '111'],
  K: ['101', '101', '110', '101', '101'],
  L: ['100', '100', '100', '100', '111'],
  M: ['10001', '11011', '10101', '10001', '10001'],
  N: ['1001', '1101', '1011', '1001', '1001'],
  O: ['111', '101', '101', '101', '111'],
  P: ['110', '101', '110', '100', '100'],
  R: ['110', '101', '110', '101', '101'],
  S: ['011', '100', '010', '001', '110'],
  T: ['111', '010', '010', '010', '010'],
  U: ['101', '101', '101', '101', '111'],
  W: ['10001', '10001', '10101', '11011', '10001'],
  X: ['101', '101', '010', '101', '101'],
};

/** Width in pixel cells of `text` in the sign font (one blank cell between letters). */
export function textCells(text: string): number {
  let cells = 0;
  for (const ch of text) cells += (FONT[ch]?.[0]?.length ?? 3) + 1;
  return Math.max(0, cells - 1);
}

/**
 * Raised block letters centred on (0, 0, zMid) on a board facing +y at y = 0; each lit font cell is
 * a `px` square standing `depth` proud of the board.
 */
export function lettering(
  text: string,
  zMid: number,
  px: number,
  depth: number,
  mat: Material,
): Mesh {
  const out: Mesh = [];
  let cursor = -(textCells(text) * px) / 2;
  for (const ch of text) {
    const rows = FONT[ch];
    if (!rows) {
      cursor += 4 * px;
      continue;
    }
    rows.forEach((row, r) => {
      // Merge runs of lit cells in a row into one bar.
      let c = 0;
      while (c < row.length) {
        if (row[c] !== '1') {
          c++;
          continue;
        }
        let e = c;
        while (e < row.length && row[e] === '1') e++;
        const z = zMid + (2.5 - r - 1) * px;
        out.push(...bevelBox([cursor + c * px, 0, z], [cursor + e * px, depth, z + px], 0, mat));
        c = e;
      }
    });
    cursor += (rows[0]!.length + 1) * px;
  }
  return out;
}

/**
 * Roof slab with real thickness: `top` corners (any planar quad, in order) dropped by `thickness`
 * for the underside, closed by edge strips (the fascia and barge edges).
 */
export function slab(
  top: readonly [Vec3, Vec3, Vec3, Vec3],
  thickness: number,
  surface: Material,
  edge: Material,
  soffit: Material = edge,
): Mesh {
  const low = top.map((p) => [p[0], p[1], p[2] - thickness] as Vec3);
  const out: Mesh = [
    { v: [top[0], top[1], top[2]], material: surface },
    { v: [top[0], top[2], top[3]], material: surface },
    { v: [low[0]!, low[2]!, low[1]!], material: soffit },
    { v: [low[0]!, low[3]!, low[2]!], material: soffit },
  ];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    out.push(
      { v: [top[i]!, low[i]!, low[j]!], material: edge },
      { v: [top[i]!, low[j]!, top[j]!], material: edge },
    );
  }
  return out;
}

/** Rectangular board or timber from `a` to `b`, `w` wide (horizontal) and `d` deep. */
export function timber(a: Vec3, b: Vec3, w: number, d: number, mat: Material): Mesh {
  return beam(a, b, w, mat, d);
}

export interface WindowStyle {
  frame: Material;
  glass: Material;
  sill?: Material;
  /** Muntin divisions across and up. */
  cols?: number;
  rows?: number;
  /** Interior glow pane drawn just behind the glass. */
  glow?: Material;
  /** Round-arched head. */
  arched?: boolean;
}

/**
 * Framed window centred at (0, 0, zMid) in a wall whose outer face is the plane y = 0, facing +y:
 * recessed glass, a proud frame, muntin bars and a projecting sill.
 */
export function windowUnit(w: number, h: number, zMid: number, style: WindowStyle): Mesh {
  const out: Mesh = [];
  const f = Math.max(0.01, Math.min(w, h) * 0.12);
  const z0 = zMid - h / 2;
  const z1 = zMid + h / 2;
  const cols = style.cols ?? 2;
  const rows = style.rows ?? 2;
  // Recessed pane (and optional warm interior just behind it).
  out.push(...bevelBox([-w / 2, -0.012, z0], [w / 2, -0.004, z1], 0, style.glass));
  if (style.glow)
    out.push(...bevelBox([-w / 2 + f, -0.02, z0 + f], [w / 2 - f, -0.014, z1 - f], 0, style.glow));
  // Frame.
  out.push(
    ...bevelBox(
      [-w / 2 - f * 0.4, -0.006, z0 - f * 0.4],
      [w / 2 + f * 0.4, 0.008, z0 + f * 0.6],
      f * 0.25,
      style.frame,
    ),
  );
  out.push(
    ...bevelBox(
      [-w / 2 - f * 0.4, -0.006, z1 - f * 0.6],
      [w / 2 + f * 0.4, 0.008, z1 + f * 0.4],
      f * 0.25,
      style.frame,
    ),
  );
  out.push(
    ...bevelBox(
      [-w / 2 - f * 0.4, -0.006, z0],
      [-w / 2 + f * 0.6, 0.008, z1],
      f * 0.25,
      style.frame,
    ),
  );
  out.push(
    ...bevelBox([w / 2 - f * 0.6, -0.006, z0], [w / 2 + f * 0.4, 0.008, z1], f * 0.25, style.frame),
  );
  const bar = f * 0.45;
  for (let c = 1; c < cols; c++) {
    const x = -w / 2 + (w * c) / cols;
    out.push(...bevelBox([x - bar / 2, -0.008, z0], [x + bar / 2, 0.002, z1], 0, style.frame));
  }
  for (let r = 1; r < rows; r++) {
    const z = z0 + (h * r) / rows;
    out.push(
      ...bevelBox([-w / 2, -0.008, z - bar / 2], [w / 2, 0.002, z + bar / 2], 0, style.frame),
    );
  }
  if (style.arched) {
    // Fanlight arch above the head.
    const r = w / 2;
    const pts: Vec3[] = [];
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI - (i / 10) * Math.PI;
      pts.push([Math.cos(a) * r, 0.002, z1 + Math.sin(a) * r * 0.8]);
    }
    out.push(...tube(pts, f * 0.5, style.frame, { sides: 4 }));
    for (let i = 0; i < 8; i++) {
      const a = Math.PI - ((i + 0.5) / 8) * Math.PI;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const ca1 = Math.cos(a - Math.PI / 8);
      const sa1 = Math.sin(a - Math.PI / 8);
      out.push({
        v: [
          [0, -0.008, z1],
          [ca * r * 0.95, -0.008, z1 + sa * r * 0.76],
          [ca1 * r * 0.95, -0.008, z1 + sa1 * r * 0.76],
        ],
        material: style.glass,
      });
    }
  }
  if (style.sill)
    out.push(
      ...bevelBox(
        [-w / 2 - f, -0.004, z0 - f * 1.4],
        [w / 2 + f, 0.03, z0 - f * 0.4],
        f * 0.3,
        style.sill,
      ),
    );
  return out;
}

/** Wall-bracket carriage lantern hanging at `at` from a wall facing +y at y = at.y - reach. */
export function carriageLantern(
  at: Vec3,
  reach: number,
  body: Material,
  light: Material,
  scale = 1,
): Mesh {
  const s = scale;
  const [x, y, z] = at;
  return merge(
    // Scrolled bracket arm and wall plate.
    tube(
      [
        [x, y - reach, z + 0.05 * s],
        [x, y - reach * 0.5, z + 0.06 * s],
        [x, y, z + 0.05 * s],
      ],
      0.006 * s,
      body,
      { sides: 4 },
    ),
    tube(
      [
        [x, y - reach, z + 0.0],
        [x, y - reach * 0.55, z + 0.03 * s],
        [x, y - reach * 0.15, z + 0.055 * s],
      ],
      0.004 * s,
      body,
      { sides: 4 },
    ),
    bevelBox(
      [x - 0.01 * s, y - reach - 0.004, z - 0.005 * s],
      [x + 0.01 * s, y - reach + 0.002, z + 0.065 * s],
      0.002,
      body,
    ),
    // Lantern: hexagonal glass cage widening upward, cap, chimney and finial.
    lathe(
      [
        [0.008 * s, -0.035 * s],
        [0.018 * s, -0.03 * s],
        [0.018 * s, -0.024 * s],
      ],
      body,
      { cx: x, cy: y, segments: 6, capBottom: true, capTop: false },
    ).map((t) => ({
      ...t,
      v: t.v.map((p) => [p[0], p[1], p[2] + z] as Vec3) as unknown as typeof t.v,
    })),
    lathe(
      [
        [0.017 * s, -0.024 * s],
        [0.022 * s, 0.02 * s],
      ],
      light,
      { cx: x, cy: y, segments: 6, capTop: false },
    ).map((t) => ({
      ...t,
      v: t.v.map((p) => [p[0], p[1], p[2] + z] as Vec3) as unknown as typeof t.v,
    })),
    lathe(
      [
        [0.026 * s, 0.02 * s],
        [0.026 * s, 0.026 * s],
        [0.012 * s, 0.042 * s],
        [0.006 * s, 0.05 * s],
        [0.0, 0.058 * s],
      ],
      body,
      { cx: x, cy: y, segments: 6, crease: 30 },
    ).map((t) => ({
      ...t,
      v: t.v.map((p) => [p[0], p[1], p[2] + z] as Vec3) as unknown as typeof t.v,
    })),
    translateMesh(
      torus([0, 0, 0], [1, 0, 0], [0, 1, 0], 0.02 * s, 0.003 * s, body, 6, 3),
      x,
      y,
      z - 0.024 * s,
    ),
  );
}

/** Hip (pyramid) roof over the rectangle [x0, x1] x [y0, y1] from eave height `ze` to apex `za`. */
export function hipRoof(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  ze: number,
  za: number,
  ridge: number,
  surface: Material,
  edge: Material,
  thickness = 0.018,
): Mesh {
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const alongX = x1 - x0 >= y1 - y0;
  const r0: Vec3 = alongX ? [cx - ridge / 2, cy, za] : [cx, cy - ridge / 2, za];
  const r1: Vec3 = alongX ? [cx + ridge / 2, cy, za] : [cx, cy + ridge / 2, za];
  const c00: Vec3 = [x0, y0, ze];
  const c10: Vec3 = [x1, y0, ze];
  const c11: Vec3 = [x1, y1, ze];
  const c01: Vec3 = [x0, y1, ze];
  const faces: Array<readonly [Vec3, Vec3, Vec3, Vec3]> = alongX
    ? [
        [c00, c10, r1, r0],
        [c11, c01, r0, r1],
        [c10, c11, r1, r1],
        [c01, c00, r0, r0],
      ]
    : [
        [c10, c11, r1, r0],
        [c01, c00, r0, r1],
        [c00, c10, r0, r0],
        [c11, c01, r1, r1],
      ];
  const out: Mesh = [];
  for (const f of faces) out.push(...slab(f, thickness, surface, edge));
  return out;
}
