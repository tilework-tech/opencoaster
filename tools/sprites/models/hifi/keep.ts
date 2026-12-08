/**
 * Crownwatch Keep, 3 x 2 footprint, gatehouse on the +y face. Modelled on Edwardian gatehouse
 * keeps and Norman tower keeps: a rectangular ashlar keep on a battered plinth, four clasping round
 * towers (the rear pair under conical slate roofs, the front pair open-topped behind crenellations),
 * a projecting gatehouse with a voussoired round arch, half-raised portcullis and studded oak doors,
 * string courses, a corbelled machicolation parapet with merlons and embrasures, arrow slits,
 * twin-light mullioned windows, a hidden slate hip roof and a heraldic banner.
 */
import { mapMesh, rotateZ } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { bevelBox, block, ellipsoid, extrude, lathe, merge, rod, TAU, torus } from './geom';
import { bulb, finish } from './kit';
import {
  brass,
  canvas,
  glass,
  glow,
  lamp,
  masonry,
  metal,
  plain,
  shingles,
  wood,
} from './textures';
import type { Rgb } from './textures';

const STONE = masonry([178, 166, 142], { course: 0.075, length: 0.16, damp: 0.55, seed: 501 });
const TOWER_STONE = masonry([172, 161, 138], {
  course: 0.075,
  length: 0.13,
  damp: 0.55,
  seed: 502,
});
const PLINTH = masonry([140, 134, 120], {
  course: 0.09,
  length: 0.2,
  damp: 0.8,
  rough: 0.16,
  seed: 503,
});
const DRESSED = masonry([190, 180, 156], {
  course: 0.5,
  length: 0.5,
  variation: 0.06,
  rough: 0.05,
  seed: 504,
});
const FLAGS = masonry([138, 132, 120], { course: 0.22, length: 0.26, variation: 0.12, seed: 505 });
const SLATE = shingles([86, 88, 96], { row: 0.05, width: 0.055, seed: 506 });
const LEAD = plain([104, 108, 112], 'metal', 507);
const OAK = wood([104, 72, 46], { verticalBoards: true, board: 0.045, seed: 508 });
const IRON = metal([66, 68, 74], { rust: 0.18, seed: 509 });
const GOLD = brass([200, 158, 70], 510);
const SLIT = plain([28, 26, 32], 'paint', 511);
const TUNNEL = plain([34, 30, 34], 'paint', 512);
const PANE = glass([52, 66, 84], 513);
const LIT = glow([236, 178, 92], 514);
const FLAME = lamp([255, 196, 104]);
const TIMBER = wood([92, 64, 42], { board: 0.04, seed: 515 });
const CRIMSON: Rgb = [138, 38, 40];
const GILT: Rgb = [200, 160, 72];
const BANNER = canvas((p) => {
  // Crimson field with a gold border band and a gold chevron.
  const border = Math.abs(p[0] - 1) > 0.15 || p[2] < 1.36 || p[2] > 1.74;
  const chevron = Math.abs(p[2] - 1.5 + Math.abs(p[0] - 1) * 0.9) < 0.03;
  return border || chevron ? GILT : CRIMSON;
}, 516);
const PENNANT = canvas(() => CRIMSON, 517);
const TOWER_BANNER = canvas((p) => {
  const edge = (p[2] * 14) % 1;
  return Math.abs(p[0] + p[1] - Math.round(p[0] + p[1])) < 0.02 || edge < 0.06
    ? GILT
    : [52, 66, 112];
}, 518);

/** Rear and front tower centres. */
const TOWERS: ReadonlyArray<readonly [number, number, boolean]> = [
  [0.07, -0.05, true],
  [1.93, -0.05, true],
  [0.07, 1.06, false],
  [1.93, 1.06, false],
];
const TOWER_R = 0.34;

/**
 * Wall-local builder: `a` runs along the wall, `b` outward from it, `z` up. `face` picks which
 * side of the keep (`plane` is that face's coordinate, `centre` the along-wall origin).
 */
function onFace(mesh: Mesh, face: '+y' | '-y' | '+x' | '-x', plane: number, centre: number): Mesh {
  return mapMesh(mesh, ([a, b, z]) => {
    switch (face) {
      case '+y':
        return [centre + a, plane + b, z];
      case '-y':
        return [centre - a, plane - b, z];
      case '+x':
        return [plane + b, centre - a, z];
      case '-x':
        return [plane - b, centre + a, z];
    }
  });
}

/** Round-headed opening outline (a semicircle over a rectangle), points `[a, z]`. */
function archOutline(w: number, h: number, segments = 8): Array<[number, number]> {
  const r = w / 2;
  const pts: Array<[number, number]> = [
    [-r, 0],
    [r, 0],
  ];
  for (let i = 0; i <= segments; i++) {
    const t = (i / segments) * Math.PI;
    pts.push([Math.cos(t) * r, h - r + Math.sin(t) * r]);
  }
  return pts;
}

/** Extrudes an `[a, z]` outline out of a wall-local face by `depth`, sitting `proud` in front. */
function wallPlate(
  outline: Array<[number, number]>,
  proud: number,
  depth: number,
  mat: Material,
  side?: Material,
): Mesh {
  // extrude() pushes along u x v = (1,0,0) x (0,0,1) = (0,-1,0), i.e. into the wall.
  return extrude(outline, [0, proud, 0], [1, 0, 0], [0, 0, 1], depth, mat, side ?? mat);
}

/** Twin-light mullioned window with dressed surround and sill, wall-local, base at z. */
function twinWindow(z: number, lit: boolean): Mesh {
  const out: Mesh = [];
  const w = 0.09;
  const h = 0.27;
  for (const a of [-0.058, 0.058]) {
    out.push(
      ...mapMesh(
        wallPlate(archOutline(w + 0.03, h + 0.02, 6), 0.018, 0.02, DRESSED),
        ([x, y, zz]) => [x + a, y, zz + z - 0.01],
      ),
    );
    out.push(
      ...mapMesh(
        wallPlate(archOutline(w, h, 6), 0.022, 0.006, lit && a < 0 ? LIT : PANE),
        ([x, y, zz]) => [x + a, y, zz + z],
      ),
    );
    // Glazing bars.
    out.push(...block(a, 0.023, z + h * 0.45, w, 0.006, z + h * 0.45 + 0.008, 0, IRON));
  }
  // Hood mould and sill.
  out.push(...block(0, 0.012, z - 0.03, 0.28, 0.05, z - 0.005, 0.006, DRESSED));
  out.push(...block(0, 0.012, z + h + 0.03, 0.28, 0.04, z + h + 0.05, 0.006, DRESSED));
  // Central mullion.
  out.push(...block(0, 0.02, z, 0.024, 0.02, z + h - 0.02, 0.004, DRESSED));
  return out;
}

/** Arrow slit with splayed dressed surround, wall-local, centred at z. */
function arrowSlit(z: number, h = 0.16): Mesh {
  return [
    ...block(0, 0.004, z - h / 2 - 0.02, 0.06, 0.012, z + h / 2 + 0.02, 0.004, DRESSED),
    ...block(0, 0.01, z - h / 2, 0.016, 0.006, z + h / 2, 0, SLIT),
    ...block(0, 0.01, z - 0.01, 0.05, 0.006, z + 0.01, 0, SLIT),
  ];
}

/** Merlons with embrasures along a straight parapet, wall-local, from a0 to a1, on top at z. */
function merlons(a0: number, a1: number, z: number, thick: number): Mesh {
  const out: Mesh = [];
  const pitch = 0.16;
  const n = Math.max(2, Math.round((a1 - a0) / pitch));
  const step = (a1 - a0) / n;
  for (let i = 0; i < n; i++) {
    const c = a0 + step * (i + 0.5);
    out.push(...block(c, -thick / 2 + 0.03, z, step * 0.58, thick, z + 0.15, 0.01, STONE));
    out.push(
      ...block(
        c,
        -thick / 2 + 0.03,
        z + 0.15,
        step * 0.64,
        thick + 0.012,
        z + 0.172,
        0.006,
        DRESSED,
      ),
    );
  }
  return out;
}

/** Corbel table (stepped brackets under the projecting parapet), wall-local. */
function corbels(a0: number, a1: number, z: number): Mesh {
  const out: Mesh = [];
  const n = Math.max(2, Math.round((a1 - a0) / 0.1));
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    out.push(...block(a, 0.02, z - 0.1, 0.035, 0.04, z - 0.05, 0.006, DRESSED));
    out.push(...block(a, 0.035, z - 0.05, 0.035, 0.07, z, 0.006, DRESSED));
  }
  return out;
}

function keepBlock(): Mesh {
  const out: Mesh = [];
  const x0 = 0.2;
  const x1 = 1.8;
  const y0 = -0.27;
  const y1 = 0.98;
  const top = 2.08;
  // Battered plinth: a sloped talus that widens towards the ground.
  const tal = 0.07;
  out.push(
    ...extrude(
      [
        [x0 - tal, y0 - tal],
        [x1 + tal, y0 - tal],
        [x1 + tal, y1 + tal],
        [x0 - tal, y1 + tal],
      ],
      [0, 0, 0.06],
      [1, 0, 0],
      [0, 1, 0],
      -0.02,
      PLINTH,
    ),
  );
  for (const face of ['+y', '-y', '+x', '-x'] as const) {
    const along = face === '+y' || face === '-y' ? (x1 - x0) / 2 : (y1 - y0) / 2;
    const plane = face === '+y' ? y1 : face === '-y' ? -y0 : face === '+x' ? x1 : -x0;
    const centre = face === '+y' || face === '-y' ? (x0 + x1) / 2 : (y0 + y1) / 2;
    const p = face === '-y' || face === '-x' ? -plane : plane;
    out.push(
      ...onFace(
        [
          // Talus face.
          ...extrude(
            [
              [-along - tal, 0.06],
              [along + tal, 0.06],
              [along, 0.32],
              [-along, 0.32],
            ],
            [0, 0, 0],
            [1, 0, 0],
            [0, 0.0, 1],
            0,
            PLINTH,
          ).map((t) => ({
            ...t,
            v: t.v.map(([a, , z]) => [a, z < 0.2 ? tal : 0, z] as Vec3) as unknown as typeof t.v,
          })),
          // Ashlar wall face.
          ...extrude(
            [
              [-along, 0.32],
              [along, 0.32],
              [along, top],
              [-along, top],
            ],
            [0, 0, 0],
            [1, 0, 0],
            [0, 0, 1],
            0,
            STONE,
          ),
          // String courses.
          ...block(0, 0.008, 0.3, along * 2 + 0.02, 0.03, 0.34, 0.008, DRESSED),
          ...block(0, 0.008, 1.02, along * 2, 0.03, 1.055, 0.008, DRESSED),
          // Corbelled machicolation parapet projecting from the wall head.
          ...corbels(-along + 0.08, along - 0.08, top),
          ...block(0, 0.04, top, along * 2 + 0.1, 0.1, top + 0.1, 0.01, STONE),
          ...block(0, 0.045, top + 0.1, along * 2 + 0.11, 0.11, top + 0.12, 0.006, DRESSED),
          ...merlons(-along + 0.06, along - 0.06, top + 0.12, 0.1),
        ],
        face,
        p,
        centre,
      ),
    );
  }
  // Top: lead flat behind the parapet and a slate hip roof.
  out.push(...bevelBox([x0, y0, top], [x1, y1, top + 0.02], 0, LEAD));
  const rx0 = x0 + 0.12;
  const rx1 = x1 - 0.12;
  const ry0 = y0 + 0.12;
  const ry1 = y1 - 0.12;
  const rz = top + 0.02;
  const ridgeZ = 2.58;
  const rmid = (ry0 + ry1) / 2;
  const inset = (ry1 - ry0) / 2;
  out.push(
    ...extrude(
      [
        [rx0, ry0],
        [rx1, ry0],
        [rx1 - inset, rmid],
        [rx0 + inset, rmid],
      ],
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
      0,
      SLATE,
    ).map((t) => ({
      ...t,
      v: t.v.map(
        ([x, y]) => [x, y, rz + (ridgeZ - rz) * (1 - Math.abs(y - rmid) / inset)] as Vec3,
      ) as unknown as typeof t.v,
    })),
    ...extrude(
      [
        [rx0, ry1],
        [rx0 + inset, rmid],
        [rx1 - inset, rmid],
        [rx1, ry1],
      ],
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
      0,
      SLATE,
    ).map((t) => ({
      ...t,
      v: t.v.map(
        ([x, y]) => [x, y, rz + (ridgeZ - rz) * (1 - Math.abs(y - rmid) / inset)] as Vec3,
      ) as unknown as typeof t.v,
    })),
  );
  for (const [xa, xb] of [
    [rx0, rx0 + inset],
    [rx1, rx1 - inset],
  ] as const)
    out.push(
      ...extrude(
        [
          [xa, ry0],
          [xb, rmid],
          [xa, ry1],
        ],
        [0, 0, 0],
        [1, 0, 0],
        [0, 1, 0],
        0,
        SLATE,
      ).map((t) => ({
        ...t,
        v: t.v.map(
          ([x, y]) =>
            [
              x,
              y,
              rz +
                (ridgeZ - rz) *
                  Math.min(1 - Math.abs(y - rmid) / inset, 1 - Math.abs(x - xa) / inset),
            ] as Vec3,
        ) as unknown as typeof t.v,
      })),
    );
  out.push(...rod([rx0 + inset, rmid, ridgeZ], [rx1 - inset, rmid, ridgeZ], 0.014, LEAD, 6));
  // Flagpole with gilt finial and a swallow-tailed pennant.
  out.push(...rod([1.0, rmid, ridgeZ], [1.0, rmid, 3.45], 0.014, TIMBER, 6));
  out.push(...ellipsoid([1.0, rmid, 3.47], 0.026, 0.026, 0.03, GOLD, 8, 5));
  out.push(
    ...extrude(
      [
        [0, 3.42],
        [0.5, 3.36],
        [0.36, 3.3],
        [0.5, 3.22],
        [0, 3.2],
      ],
      [1.0, rmid, 0],
      [1, 0, 0],
      [0, 0, 1],
      0.008,
      PENNANT,
    ).map((t) => ({
      ...t,
      v: t.v.map(
        ([x, y, z]) => [x, y + Math.sin((x - 1) * 9) * 0.04, z] as Vec3,
      ) as unknown as typeof t.v,
    })),
  );
  return out;
}

function windowsAndSlits(): Mesh {
  const out: Mesh = [];
  // Upper hall windows on every face (lit on the gate side), slits low down.
  out.push(...onFace(merge(twinWindow(1.28, true), arrowSlit(0.62)), '+y', 0.98, 0.42));
  out.push(...onFace(merge(twinWindow(1.28, false), arrowSlit(0.62)), '+y', 0.98, 1.58));
  for (const c of [0.55, 1.0, 1.45])
    out.push(
      ...onFace(
        merge(twinWindow(1.25, c > 1.2), twinWindow(1.62, c < 0.5), arrowSlit(0.62)),
        '-y',
        -0.27,
        c,
      ),
    );
  out.push(
    ...onFace(
      merge(twinWindow(1.25, true), twinWindow(1.62, false), arrowSlit(0.62)),
      '+x',
      1.8,
      0.36,
    ),
  );
  out.push(
    ...onFace(
      merge(twinWindow(1.25, false), twinWindow(1.62, false), arrowSlit(0.62)),
      '-x',
      0.2,
      0.36,
    ),
  );
  // Pilaster buttresses between the window bays on the long back face.
  for (const a of [-0.225, 0.225])
    out.push(
      ...onFace(
        merge(
          block(0, 0.03, 0.32, 0.12, 0.06, 1.0, 0.01, STONE),
          block(0, 0.022, 1.0, 0.1, 0.044, 2.0, 0.01, STONE),
          block(0, 0.04, 0.98, 0.13, 0.05, 1.02, 0.008, DRESSED),
        ),
        '-y',
        -0.27,
        1 + a,
      ),
    );
  return out;
}

function tower(cx: number, cy: number, roofed: boolean): Mesh {
  const out: Mesh = [];
  const r = TOWER_R;
  const shaftTop = roofed ? 2.32 : 2.42;
  out.push(
    ...lathe(
      [
        [r + 0.08, 0],
        [r + 0.08, 0.06],
        [r + 0.02, 0.34],
        [r, 0.36],
        [r, shaftTop],
      ],
      (_s, e) => (e < 2 ? PLINTH : TOWER_STONE),
      { cx, cy, segments: 28, crease: 25, capTop: false },
    ),
  );
  out.push(...torus([cx, cy, 0.36], [1, 0, 0], [0, 1, 0], r + 0.008, 0.016, DRESSED, 28, 5));
  out.push(...torus([cx, cy, 1.04], [1, 0, 0], [0, 1, 0], r + 0.008, 0.016, DRESSED, 28, 5));
  // Corbelled parapet ring.
  out.push(
    ...lathe(
      [
        [r, shaftTop - 0.08],
        [r + 0.06, shaftTop],
        [r + 0.06, shaftTop + 0.1],
        [r - 0.04, shaftTop + 0.1],
      ],
      STONE,
      { cx, cy, segments: 28, crease: 30, capTop: false },
    ),
  );
  const merlonCount = 9;
  for (let i = 0; i < merlonCount; i++) {
    const a = (i / merlonCount) * TAU;
    out.push(
      ...rotateZ(
        merge(
          block(r + 0.01, 0, shaftTop + 0.1, 0.09, 0.11, shaftTop + 0.24, 0.01, TOWER_STONE),
          block(r + 0.01, 0, shaftTop + 0.24, 0.1, 0.125, shaftTop + 0.26, 0.005, DRESSED),
        ),
        a,
        0,
        0,
      ).map((t) => ({
        ...t,
        v: t.v.map(([x, y, z]) => [x + cx, y + cy, z] as Vec3) as unknown as typeof t.v,
      })),
    );
  }
  // Arrow slits around the shaft at staggered heights.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + (cy > 0.5 ? 0.3 : 0);
    const z = i & 1 ? 0.7 : 1.45;
    const slit = mapMesh(arrowSlit(z, 0.14), ([sa, sb, sz]) => [r - 0.004 + sb, sa, sz]);
    out.push(
      ...rotateZ(slit, a, 0, 0).map((t) => ({
        ...t,
        v: t.v.map(([x, y, z2]) => [x + cx, y + cy, z2] as Vec3) as unknown as typeof t.v,
      })),
    );
  }
  if (!roofed) {
    // Long heraldic banner hung from the parapet on the outward face.
    const ox = cx < 1 ? -1 : 1;
    const along = Math.atan2(0.7, ox * 0.7);
    const bx = cx + Math.cos(along) * (r + 0.012);
    const by = cy + Math.sin(along) * (r + 0.012);
    const tx = -Math.sin(along);
    const ty = Math.cos(along);
    out.push(
      ...extrude(
        [
          [-0.08, shaftTop - 0.1],
          [0.08, shaftTop - 0.1],
          [0.08, 1.34],
          [0, 1.26],
          [-0.08, 1.34],
        ],
        [bx, by, 0],
        [tx, ty, 0],
        [0, 0, 1],
        0.006,
        TOWER_BANNER,
      ),
      ...rod(
        [bx - tx * 0.1, by - ty * 0.1, shaftTop - 0.1],
        [bx + tx * 0.1, by + ty * 0.1, shaftTop - 0.1],
        0.008,
        GOLD,
        5,
      ),
    );
  }
  if (roofed) {
    // Conical slate roof with a bell-cast eave, lead hip roll and gilt finial.
    out.push(
      ...lathe(
        [
          [r + 0.1, shaftTop + 0.14],
          [r + 0.02, shaftTop + 0.22],
          [r * 0.55, shaftTop + 0.52],
          [0.02, 3.18],
        ],
        SLATE,
        { cx, cy, segments: 28, crease: 30, capTop: false },
      ),
    );
    out.push(...torus([cx, cy, shaftTop + 0.14], [1, 0, 0], [0, 1, 0], r + 0.1, 0.01, LEAD, 28, 4));
    out.push(...rod([cx, cy, 3.15], [cx, cy, 3.28], 0.008, IRON, 5));
    out.push(...ellipsoid([cx, cy, 3.22], 0.022, 0.022, 0.03, GOLD, 8, 5));
  } else {
    // Open fighting top: lead floor, a timber hoist frame and a brazier.
    out.push(
      ...lathe(
        [
          [r - 0.04, shaftTop + 0.06],
          [0, shaftTop + 0.06],
        ],
        LEAD,
        { cx, cy, segments: 20, capTop: false },
      ),
    );
    out.push(
      ...lathe(
        [
          [0.05, shaftTop + 0.06],
          [0.07, shaftTop + 0.16],
          [0.08, shaftTop + 0.19],
        ],
        IRON,
        { cx, cy, segments: 10, capTop: false },
      ),
    );
    out.push(...ellipsoid([cx, cy, shaftTop + 0.21], 0.05, 0.05, 0.05, FLAME, 8, 5));
  }
  return out;
}

function gatehouse(): Mesh {
  const out: Mesh = [];
  const cx = 1.0;
  const face = 1.24;
  const half = 0.36;
  // Projecting gate block on a plinth.
  out.push(...bevelBox([cx - half, 0.96, 0.06], [cx + half, face, 1.62], 0.012, STONE));
  out.push(
    ...bevelBox(
      [cx - half - 0.03, 0.96, 0.06],
      [cx + half + 0.03, face + 0.04, 0.3],
      0.015,
      PLINTH,
    ),
  );
  out.push(
    ...bevelBox([cx - half - 0.02, 0.96, 1.62], [cx + half + 0.02, face + 0.05, 1.7], 0.01, STONE),
  );
  out.push(
    ...bevelBox(
      [cx - half - 0.025, 0.96, 1.7],
      [cx + half + 0.025, face + 0.055, 1.72],
      0.006,
      DRESSED,
    ),
  );
  out.push(...onFace(corbels(-half + 0.04, half - 0.04, 1.62), '+y', face, cx));
  out.push(...onFace(merlons(-half + 0.02, half - 0.02, 1.72, 0.1), '+y', face + 0.05, cx));
  out.push(...block(cx - half, 1.1, 1.72, 0.06, 0.28, 1.9, 0.008, STONE));
  out.push(...block(cx + half, 1.1, 1.72, 0.06, 0.28, 1.9, 0.008, STONE));
  // Dark gate passage, voussoired arch with keystone, oak doors and half-raised portcullis.
  const gw = 0.36;
  const gh = 0.62;
  out.push(
    ...onFace(
      wallPlate(
        archOutline(gw, gh, 10).map(([a, z]) => [a, z + 0.3] as [number, number]),
        0.004,
        0.004,
        TUNNEL,
      ),
      '+y',
      face,
      cx,
    ),
  );
  const vous = 11;
  const r0 = gw / 2;
  const r1 = gw / 2 + 0.07;
  const springZ = 0.3 + gh - r0;
  for (let i = 0; i < vous; i++) {
    const t0 = (i / vous) * Math.PI;
    const t1 = ((i + 1) / vous) * Math.PI - 0.025;
    const key = i === Math.floor(vous / 2);
    const rr = key ? r1 + 0.03 : r1;
    out.push(
      ...onFace(
        wallPlate(
          [
            [Math.cos(t0) * r0, springZ + Math.sin(t0) * r0],
            [Math.cos(t0) * rr, springZ + Math.sin(t0) * rr],
            [Math.cos(t1) * rr, springZ + Math.sin(t1) * rr],
            [Math.cos(t1) * r0, springZ + Math.sin(t1) * r0],
          ],
          key ? 0.03 : 0.022,
          0.03,
          DRESSED,
        ),
        '+y',
        face,
        cx,
      ),
    );
  }
  // Jambs.
  for (const s of [-1, 1])
    for (let k = 0; k < 4; k++)
      out.push(
        ...onFace(
          block(
            s * (r0 + 0.035),
            0.01,
            0.3 + k * ((springZ - 0.3) / 4),
            k & 1 ? 0.06 : 0.08,
            0.03,
            0.3 + (k + 1) * ((springZ - 0.3) / 4) - 0.006,
            0.005,
            DRESSED,
          ),
          '+y',
          face,
          cx,
        ),
      );
  // Oak doors folded back against the passage sides, glimpsed in the opening.
  for (const s of [-1, 1])
    out.push(
      ...onFace(
        block(s * (gw / 2 - 0.02), 0.0, 0.3, 0.03, 0.006, 0.3 + gh - r0 - 0.02, 0.003, OAK),
        '+y',
        face + 0.006,
        cx,
      ),
    );
  // Portcullis raised to show its lower half: bars, rails and spiked feet.
  const pz = 0.58;
  for (let i = -3; i <= 3; i++) {
    const a = i * 0.048;
    out.push(
      ...onFace(rod([a, 0.012, pz], [a, 0.012, springZ + 0.12], 0.008, IRON, 5), '+y', face, cx),
    );
    out.push(
      ...onFace(
        lathe(
          [
            [0, pz - 0.04],
            [0.012, pz - 0.01],
            [0.008, pz],
          ],
          IRON,
          { cx: a, cy: 0.012, segments: 5 },
        ),
        '+y',
        face,
        cx,
      ),
    );
  }
  for (const z of [pz + 0.06, pz + 0.2])
    out.push(...onFace(rod([-0.16, 0.014, z], [0.16, 0.014, z], 0.008, IRON, 5), '+y', face, cx));
  // Heraldic banner above the gate on a gilt pole.
  out.push(...onFace(rod([-0.2, 0.04, 1.78], [0.2, 0.04, 1.78], 0.01, GOLD, 6), '+y', face, cx));
  out.push(
    ...extrude(
      [
        [0.84, 1.77],
        [1.16, 1.77],
        [1.16, 1.36],
        [1.0, 1.28],
        [0.84, 1.36],
      ],
      [0, face + 0.04, 0],
      [1, 0, 0],
      [0, 0, 1],
      0.008,
      BANNER,
    ),
  );
  // Wall torches either side of the gate.
  for (const s of [-1, 1]) {
    const a = s * 0.27;
    out.push(
      ...onFace(
        merge(
          rod([a, 0, 0.82], [a, 0.07, 0.92], 0.009, IRON, 5),
          lathe(
            [
              [0.012, 0.9],
              [0.026, 0.95],
            ],
            IRON,
            { cx: a, cy: 0.07, segments: 6 },
          ),
          bulb([a, 0.07, 0.975], 0.026, FLAME),
        ),
        '+y',
        face,
        cx,
      ),
    );
  }
  return out;
}

function forecourt(): Mesh {
  return [
    ...bevelBox([-0.46, -0.44, 0], [2.46, 1.46, 0.06], 0.012, FLAGS),
    // Timber mounting block and a rain-butt by the gate.
    ...block(0.48, 1.36, 0.06, 0.12, 0.1, 0.14, 0.006, TIMBER),
    ...lathe(
      [
        [0.055, 0.06],
        [0.065, 0.12],
        [0.055, 0.2],
      ],
      (_s, e) => (e === 0 ? TIMBER : TIMBER),
      { cx: 1.56, cy: 1.36, segments: 14 },
    ),
    ...torus([1.56, 1.36, 0.1], [1, 0, 0], [0, 1, 0], 0.063, 0.006, IRON, 14, 4),
    ...torus([1.56, 1.36, 0.17], [1, 0, 0], [0, 1, 0], 0.06, 0.006, IRON, 14, 4),
  ];
}

/** Crownwatch Keep, authored over a 3 x 2 footprint from tile (0, 0) with its gate on +y. */
function build(): Mesh {
  const mesh = merge(
    forecourt(),
    keepBlock(),
    windowsAndSlits(),
    gatehouse(),
    ...TOWERS.map(([x, y, roofed]) => tower(x, y, roofed)),
  );
  return finish(mesh, { cell: 0.035, maxEdge: 0.2, reach: 0.45 });
}

let cached: Mesh | undefined;

/** The baked model is static, so it is built once and shared (callers map rather than mutate). */
export function crownwatchKeep(): Mesh {
  cached ??= build();
  return [...cached];
}
