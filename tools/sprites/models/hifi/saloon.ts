/**
 * Copper Spur Saloon, 3 x 2 footprint, street front on +y. Modelled on 1870s-1880s false-front
 * saloons of Nevada and California mining towns (Virginia City, Bodie): a two-storey board-sided
 * hall behind a stepped false front with a bracketed cornice and painted sign board, a plank
 * boardwalk under an upper balcony on turned posts with a baluster railing, batwing doors between
 * multi-pane display windows, shuttered sash windows on every side, an exterior side stair, a
 * brick chimney, a corrugated-iron back lean-to with a woodpile, a hitching rail and a water trough.
 */
import { mapMesh } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { bevelBox, block, ellipsoid, extrude, lathe, merge, rod, torus } from './geom';
import { bulb, finish } from './kit';
import {
  brass,
  corrugated,
  glass,
  glow,
  masonry,
  metal,
  paint,
  plain,
  shingles,
  wood,
} from './textures';

const SIDING = wood([150, 114, 80], { board: 0.042, weather: 0.55, seed: 601 });
const FRONT = wood([176, 138, 84], {
  verticalBoards: true,
  board: 0.05,
  painted: [178, 136, 82],
  seed: 602,
});
const TRIM = paint([214, 202, 174], { seed: 603, wear: 0.12, under: [130, 110, 84], grime: 0.3 });
const DARK_TRIM = paint([92, 58, 44], { seed: 604, wear: 0.08, under: [140, 110, 80] });
const SHUTTER = wood([70, 96, 74], {
  verticalBoards: true,
  board: 0.025,
  painted: [70, 98, 78],
  seed: 605,
});
const SIGN = paint([58, 44, 38], { seed: 606, wear: 0.04, grime: 0.1 });
const LETTER = plain([226, 210, 168], 'paint', 607);
const DECK = wood([138, 102, 70], { board: 0.05, axis: 'x', weather: 0.45, seed: 608 });
const POST = wood([132, 98, 66], { board: 0.2, weather: 0.35, seed: 609 });
const ROOF = shingles([112, 88, 70], {
  row: 0.04,
  width: 0.05,
  variation: 0.16,
  seed: 610,
  finish: 'wood',
});
const TIN = corrugated([140, 142, 140], { rust: 0.28, seed: 611 });
const BRICK = masonry([150, 82, 62], {
  course: 0.042,
  length: 0.095,
  mortar: [176, 164, 144],
  variation: 0.12,
  seed: 612,
});
const PANE = glass([60, 72, 82], 613);
const LIT = glow([238, 182, 98], 614);
const INTERIOR = plain([46, 34, 30], 'paint', 615);
const IRON = metal([70, 70, 74], { rust: 0.2, seed: 616 });
const BRASS = brass([196, 150, 70], 617);
const LOG = wood([120, 86, 56], { board: 0.03, weather: 0.3, seed: 618 });
const WATER = plain([70, 92, 98], 'glass', 619, 'glass');

type Face = '+y' | '-y' | '+x' | '-x';

/** Wall-local (`a` along, `b` outward, `z` up) to model space on one face of the hall. */
function onFace(mesh: Mesh, face: Face, plane: number, centre: number): Mesh {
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

/** Sash window with casing, sill, head and optional shutters; wall-local, sill at z. */
function sash(
  w: number,
  h: number,
  z: number,
  cols: number,
  rows: number,
  lit: boolean,
  shutters: boolean,
  casing: Material = TRIM,
): Mesh {
  const out: Mesh = [];
  out.push(...block(0, 0.004, z, w, 0.008, z + h, 0, lit ? LIT : PANE));
  for (let i = 1; i < cols; i++)
    out.push(...block(-w / 2 + (w * i) / cols, 0.01, z, 0.008, 0.008, z + h, 0, casing));
  for (let j = 1; j < rows; j++)
    out.push(
      ...block(0, 0.01, z + (h * j) / rows, w, 0.008, z + (h * j) / rows + 0.008, 0, casing),
    );
  // Meeting rail, casing, sill and pedimented head.
  out.push(...block(0, 0.012, z + h / 2 - 0.006, w, 0.012, z + h / 2 + 0.006, 0, casing));
  for (const s of [-1, 1])
    out.push(
      ...block(s * (w / 2 + 0.012), 0.012, z - 0.01, 0.024, 0.024, z + h + 0.01, 0.004, casing),
    );
  out.push(...block(0, 0.02, z - 0.03, w + 0.08, 0.04, z - 0.008, 0.005, casing));
  out.push(...block(0, 0.016, z + h + 0.008, w + 0.06, 0.032, z + h + 0.04, 0.005, casing));
  out.push(...block(0, 0.024, z + h + 0.04, w + 0.09, 0.048, z + h + 0.052, 0.004, casing));
  if (shutters)
    for (const s of [-1, 1]) {
      const c = s * (w / 2 + 0.024 + w * 0.26);
      out.push(...block(c, 0.012, z, w * 0.5, 0.012, z + h, 0.003, SHUTTER));
      for (let k = 1; k < 5; k++)
        out.push(
          ...block(
            c,
            0.019,
            z + (h * k) / 5 - 0.004,
            w * 0.44,
            0.004,
            z + (h * k) / 5,
            0,
            DARK_TRIM,
          ),
        );
    }
  return out;
}

/** 5 x 7 pixel glyphs for the sign lettering. */
const GLYPHS: Record<string, readonly string[]> = {
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
};

/** Raised painted lettering, wall-local, centred at a = 0 with its baseline at z. */
function lettering(text: string, z: number, px: number): Mesh {
  const out: Mesh = [];
  const width = text.length * 6 - 1;
  for (const [i, ch] of [...text].entries()) {
    const g = GLYPHS[ch]!;
    for (let row = 0; row < 7; row++)
      for (let col = 0; col < 5; col++) {
        if (g[row]![col] !== '1' || (col > 0 && g[row]![col - 1] === '1')) continue;
        // Paint each horizontal run of pixels as one stroke.
        let end = col;
        while (end + 1 < 5 && g[row]![end + 1] === '1') end++;
        const a0 = (i * 6 + col - width / 2) * px;
        const a1 = (i * 6 + end + 1 - width / 2) * px;
        const zz = z + (6 - row) * px;
        out.push(...block((a0 + a1) / 2, 0.006, zz, a1 - a0, 0.012, zz + px, 0, LETTER));
      }
  }
  return out;
}

/** Turned porch post (lathe) from z0 to z1 at (x, y). */
function turnedPost(x: number, y: number, z0: number, z1: number): Mesh {
  const h = z1 - z0;
  return [
    ...block(x, y, z0, 0.06, 0.06, z0 + h * 0.12, 0.006, POST),
    ...lathe(
      [
        [0.022, z0 + h * 0.12],
        [0.03, z0 + h * 0.16],
        [0.018, z0 + h * 0.22],
        [0.02, z0 + h * 0.5],
        [0.028, z0 + h * 0.56],
        [0.018, z0 + h * 0.62],
        [0.02, z0 + h * 0.86],
        [0.03, z0 + h * 0.9],
      ],
      POST,
      { cx: x, cy: y, segments: 10, crease: 50 },
    ),
    ...block(x, y, z0 + h * 0.9, 0.06, 0.06, z1, 0.006, POST),
  ];
}

const X0 = -0.36;
const X1 = 2.36;
const Y0 = -0.18;
const Y1 = 0.86;
const EAVE = 1.86;
const RIDGE = 2.3;
const BALCONY = 0.98;

function hall(): Mesh {
  const out: Mesh = [];
  // Stone footing and board-sided walls with corner boards.
  out.push(
    ...bevelBox(
      [X0 - 0.01, Y0 - 0.01, 0],
      [X1 + 0.01, Y1, 0.09],
      0.008,
      masonry([132, 122, 108], { course: 0.045, length: 0.11, seed: 620 }),
    ),
  );
  out.push(...bevelBox([X0, Y0, 0.09], [X1, Y1, EAVE], 0.004, SIDING));
  for (const x of [X0, X1])
    for (const y of [Y0, Y1]) out.push(...block(x, y, 0.09, 0.05, 0.05, EAVE, 0.006, TRIM));
  // Water table and frieze boards.
  out.push(
    ...bevelBox([X0 - 0.012, Y0 - 0.012, 0.09], [X1 + 0.012, Y1 + 0.004, 0.13], 0.004, DARK_TRIM),
  );
  out.push(...bevelBox([X0 - 0.012, Y0 - 0.012, EAVE - 0.08], [X1 + 0.012, Y1, EAVE], 0.004, TRIM));
  // Gable roof (ridge front to back) with overhanging eaves and a ridge board.
  const mid = (X0 + X1) / 2;
  for (const [xe, side] of [
    [X0 - 0.07, -1],
    [X1 + 0.07, 1],
  ] as const) {
    const eaveZ = EAVE - 0.03;
    out.push(
      ...extrude(
        [
          [mid, Y0 - 0.07],
          [mid, Y1],
          [xe, Y1],
          [xe, Y0 - 0.07],
        ],
        [0, 0, 0],
        [1, 0, 0],
        [0, 1, 0],
        0.025,
        ROOF,
        DARK_TRIM,
      ).map((t) => ({
        ...t,
        v: t.v.map(
          ([x, y, z]) => [x, y, z + RIDGE + ((eaveZ - RIDGE) * (x - mid)) / (xe - mid)] as Vec3,
        ) as unknown as typeof t.v,
      })),
    );
    void side;
  }
  out.push(...rod([mid, Y0 - 0.07, RIDGE + 0.03], [mid, Y1, RIDGE + 0.03], 0.016, DARK_TRIM, 4));
  // Rear gable end with an attic louvre.
  out.push(
    ...extrude(
      [
        [X0, EAVE],
        [X1, EAVE],
        [mid, RIDGE],
      ],
      [0, Y0, 0],
      [1, 0, 0],
      [0, 0, 1],
      0.004,
      SIDING,
    ),
  );
  out.push(
    ...onFace(
      merge(
        block(0, 0.006, 1.96, 0.16, 0.012, 2.14, 0.004, TRIM),
        ...[0, 1, 2, 3].map((k) =>
          block(0, 0.014, 1.99 + k * 0.035, 0.12, 0.008, 2.005 + k * 0.035, 0, DARK_TRIM),
        ),
      ),
      '-y',
      Y0,
      mid,
    ),
  );
  // Brick chimney through the -x roof slope.
  out.push(...block(0.1, 0.36, 1.6, 0.16, 0.16, 2.64, 0.006, BRICK));
  out.push(...block(0.1, 0.36, 2.6, 0.2, 0.2, 2.65, 0.006, BRICK));
  out.push(
    ...lathe(
      [
        [0.03, 2.65],
        [0.03, 2.74],
        [0.04, 2.76],
      ],
      IRON,
      { cx: 0.1, cy: 0.36, segments: 8 },
    ),
  );
  return out;
}

function falseFront(): Mesh {
  const out: Mesh = [];
  const y = Y1;
  const lo = 2.42;
  const hi = 2.66;
  const a0 = X0 - 0.02;
  const a1 = X1 + 0.02;
  // Stepped parapet: shoulders, then the raised centre.
  out.push(...bevelBox([a0, y, EAVE - 0.1], [a1, y + 0.045, lo], 0, FRONT));
  out.push(...bevelBox([0.38, y, lo], [1.62, y + 0.045, lo + 0.1], 0, FRONT));
  out.push(...bevelBox([0.52, y, lo + 0.1], [1.48, y + 0.045, hi], 0, FRONT));
  // Bracketed cornices on each step.
  const cornice = (b0: number, b1: number, z: number): void => {
    out.push(...bevelBox([b0 - 0.03, y, z - 0.035], [b1 + 0.03, y + 0.11, z + 0.012], 0.008, TRIM));
    out.push(
      ...bevelBox([b0 - 0.02, y, z - 0.06], [b1 + 0.02, y + 0.075, z - 0.035], 0.005, DARK_TRIM),
    );
    const n = Math.max(2, Math.round((b1 - b0) / 0.14));
    for (let i = 0; i <= n; i++) {
      const x = b0 + ((b1 - b0) * i) / n;
      out.push(
        ...extrude(
          [
            [0, 0],
            [0.07, 0],
            [0.07, 0.02],
            [0.02, -0.06],
            [0, -0.07],
          ],
          [x - 0.01, y + 0.045, z - 0.06],
          [0, 1, 0],
          [0, 0, 1],
          0.02,
          TRIM,
        ),
      );
    }
  };
  cornice(a0, 0.38, lo);
  cornice(1.62, a1, lo);
  cornice(0.52, 1.48, hi);
  // Pilasters with caps framing the front.
  for (const x of [a0 + 0.03, a1 - 0.03])
    out.push(
      ...block(
        x,
        y + 0.06,
        EAVE - 0.08,
        0.05,
        0.03,
        x > 0.3 && x < 1.7 ? lo + 0.06 : lo - 0.04,
        0.006,
        TRIM,
      ),
    );
  // Raking timber braces behind the false front, bearing on the roof.
  for (const x of [0.0, 0.7, 1.3, 2.0]) {
    const top = x > 0.5 && x < 1.5 ? hi - 0.06 : lo - 0.06;
    out.push(
      ...rod([x, y - 0.01, top], [x, y - 0.42, 2.26 - Math.abs(x - 1) * 0.3], 0.016, POST, 4),
    );
    out.push(...block(x, y - 0.012, EAVE, 0.04, 0.024, top, 0.004, POST));
  }
  out.push(...block(1.0, y - 0.012, lo - 0.1, a1 - a0 - 0.1, 0.02, lo - 0.06, 0.004, POST));
  // Sign board with moulded frame and raised lettering.
  out.push(...block(1.0, y + 0.06, 2.02, 1.3, 0.02, 2.36, 0.006, SIGN));
  out.push(...block(1.0, y + 0.065, 2.0, 1.36, 0.02, 2.02, 0.004, TRIM));
  out.push(...block(1.0, y + 0.065, 2.36, 1.36, 0.02, 2.38, 0.004, TRIM));
  out.push(...onFace(lettering('SALOON', 2.07, 0.034), '+y', y + 0.07, 1.0));
  // Small date panel and gilt star on the raised centre.
  out.push(...block(1.0, y + 0.06, 2.44, 0.4, 0.015, 2.58, 0.005, SIGN));
  out.push(...ellipsoid([1.0, y + 0.072, 2.51], 0.04, 0.008, 0.04, BRASS, 5, 3));
  return out;
}

function streetFront(): Mesh {
  const out: Mesh = [];
  const y = Y1;
  // Doorway with dark interior, batwing doors, transom and lamps.
  out.push(...onFace(block(0, 0.002, 0.13, 0.3, 0.006, 0.76, 0, INTERIOR), '+y', y, 1.0));
  out.push(...onFace(block(0, 0.004, 0.62, 0.3, 0.006, 0.74, 0, LIT), '+y', y, 1.0));
  for (const s of [-1, 1]) {
    out.push(...onFace(block(s * 0.17, 0.014, 0.13, 0.04, 0.028, 0.8, 0.005, TRIM), '+y', y, 1.0));
    // Batwing leaf: slatted panel with a scalloped top, slightly ajar.
    const leaf: Mesh = [
      ...block(s * 0.075, 0.03, 0.27, 0.14, 0.012, 0.52, 0.003, SHUTTER),
      ...lathe(
        [
          [0.07, 0.52],
          [0.0, 0.57],
        ],
        SHUTTER,
        { cx: s * 0.075, cy: 0.03, segments: 8, sweep: 0.5, phase: 0 },
      ),
    ];
    for (let k = 0; k < 4; k++)
      leaf.push(
        ...block(s * 0.075, 0.037, 0.3 + k * 0.05, 0.11, 0.004, 0.31 + k * 0.05, 0, DARK_TRIM),
      );
    out.push(...onFace(leaf, '+y', y, 1.0));
    // Kerosene wall lamps.
    out.push(
      ...onFace(
        merge(
          rod([s * 0.26, 0.0, 0.66], [s * 0.26, 0.06, 0.7], 0.007, IRON, 4),
          bulb([s * 0.26, 0.06, 0.68], 0.022, LIT),
          torus([s * 0.26, 0.06, 0.71], [1, 0, 0], [0, 1, 0], 0.02, 0.005, BRASS, 8, 4),
        ),
        '+y',
        y,
        1.0,
      ),
    );
  }
  out.push(...onFace(block(0, 0.014, 0.76, 0.38, 0.03, 0.8, 0.005, TRIM), '+y', y, 1.0));
  // Display windows over panelled wainscot.
  for (const c of [0.32, 1.68]) {
    out.push(...onFace(sash(0.46, 0.42, 0.34, 4, 2, c > 1, false), '+y', y, c));
    out.push(
      ...onFace(
        merge(
          block(0, 0.008, 0.13, 0.5, 0.012, 0.3, 0.004, DARK_TRIM),
          block(-0.12, 0.016, 0.16, 0.18, 0.006, 0.27, 0.003, TRIM),
          block(0.12, 0.016, 0.16, 0.18, 0.006, 0.27, 0.003, TRIM),
        ),
        '+y',
        y,
        c,
      ),
    );
  }
  // Upper floor: two shuttered sashes and a half-glazed balcony door.
  for (const c of [0.2, 1.8])
    out.push(...onFace(sash(0.18, 0.34, 1.2, 2, 2, c < 1, true), '+y', y, c));
  out.push(
    ...onFace(
      merge(
        block(0, 0.006, BALCONY + 0.04, 0.2, 0.012, 1.52, 0.004, DARK_TRIM),
        block(0, 0.014, 1.24, 0.14, 0.006, 1.46, 0, PANE),
        block(0, 0.016, 1.52, 0.26, 0.02, 1.56, 0.004, TRIM),
      ),
      '+y',
      y,
      1.0,
    ),
  );
  // Boardwalk, steps and balcony on turned posts.
  out.push(...bevelBox([-0.46, y, 0], [2.46, 1.3, 0.1], 0.006, DECK));
  out.push(...bevelBox([-0.46, 1.28, 0.0], [2.46, 1.3, 0.1], 0.003, DARK_TRIM));
  out.push(...bevelBox([0.74, 1.3, 0], [1.26, 1.38, 0.05], 0.004, DECK));
  out.push(...bevelBox([X0 - 0.04, y, BALCONY - 0.04], [X1 + 0.04, 1.3, BALCONY], 0.005, DECK));
  out.push(
    ...bevelBox([X0 - 0.04, 1.26, BALCONY - 0.1], [X1 + 0.04, 1.3, BALCONY - 0.04], 0.004, TRIM),
  );
  for (const x of [-0.34, 0.38, 1.0 - 0.27, 1.27, 1.62, 2.34]) {
    if (x === 1.0 - 0.27 || x === 1.27) continue;
    out.push(...turnedPost(x, 1.25, 0.1, BALCONY - 0.1));
    for (const s of [-1, 1])
      out.push(
        ...extrude(
          [
            [0, 0],
            [0.09, 0],
            [0, -0.09],
          ],
          [x + s * 0.03, 1.25, BALCONY - 0.1],
          [s, 0, 0],
          [0, 0, 1],
          0.014,
          TRIM,
        ).map((t) => ({
          ...t,
          v: t.v.map(([px, py, pz]) => [px, py + 0.007, pz] as Vec3) as unknown as typeof t.v,
        })),
      );
  }
  // Balcony railing: posts, top and bottom rails, square balusters.
  out.push(
    ...block(1.0, 1.28, BALCONY + 0.19, X1 - X0 + 0.08, 0.035, BALCONY + 0.215, 0.006, TRIM),
  );
  out.push(...block(1.0, 1.28, BALCONY + 0.02, X1 - X0 + 0.08, 0.025, BALCONY + 0.04, 0.004, TRIM));
  for (let x = X0; x <= X1 + 1e-6; x += 0.07)
    out.push(...block(x, 1.28, BALCONY + 0.04, 0.012, 0.012, BALCONY + 0.19, 0, TRIM));
  for (const x of [X0 - 0.02, X1 + 0.02]) {
    out.push(...block(x, 1.07, BALCONY + 0.19, 0.03, 0.4, BALCONY + 0.215, 0.005, TRIM));
    for (let yy = 0.9; yy < 1.27; yy += 0.07)
      out.push(...block(x, yy, BALCONY, 0.012, 0.012, BALCONY + 0.19, 0, TRIM));
  }
  // Hitching rail and water trough at the street edge.
  for (const x of [-0.36, 0.28]) out.push(...block(x, 1.42, 0, 0.04, 0.04, 0.22, 0.006, POST));
  out.push(...rod([-0.38, 1.42, 0.2], [0.3, 1.42, 0.2], 0.016, POST, 6));
  for (const x of [-0.18, 0.1])
    out.push(...torus([x, 1.42, 0.17], [0, 1, 0], [0, 0, 1], 0.018, 0.004, IRON, 8, 4));
  out.push(...bevelBox([1.72, 1.36, 0], [2.32, 1.48, 0.12], 0.008, LOG));
  out.push(...bevelBox([1.74, 1.38, 0.08], [2.3, 1.46, 0.105], 0, WATER));
  for (const x of [1.78, 2.26]) out.push(...block(x, 1.42, 0.02, 0.016, 0.13, 0.11, 0, IRON));
  return out;
}

function sides(): Mesh {
  const out: Mesh = [];
  // -x side: two windows per floor and a rain barrel.
  for (const c of [0.05, 0.6]) {
    out.push(...onFace(sash(0.18, 0.32, 0.34, 2, 2, c > 0.3, true), '-x', X0, c));
    out.push(...onFace(sash(0.18, 0.32, 1.2, 2, 2, false, true), '-x', X0, c));
  }
  out.push(
    ...lathe(
      [
        [0.058, 0],
        [0.07, 0.1],
        [0.058, 0.2],
      ],
      LOG,
      { cx: -0.428, cy: 0.78, segments: 14 },
    ),
  );
  for (const z of [0.04, 0.16])
    out.push(...torus([-0.428, 0.78, z], [1, 0, 0], [0, 1, 0], 0.063, 0.006, IRON, 14, 4));
  // +x side: windows and an exterior stair up to a side door at balcony height.
  out.push(...onFace(sash(0.18, 0.32, 0.34, 2, 2, true, true), '+x', X1, 0.6));
  out.push(...onFace(sash(0.18, 0.32, 1.2, 2, 2, false, true), '+x', X1, 0.08));
  out.push(
    ...onFace(
      merge(
        block(0, 0.006, BALCONY + 0.02, 0.18, 0.012, 1.48, 0.004, DARK_TRIM),
        block(0, 0.014, 1.5, 0.24, 0.02, 1.54, 0.004, TRIM),
      ),
      '+x',
      X1,
      0.66,
    ),
  );
  const steps = 11;
  const runY0 = -0.14;
  const runY1 = 0.5;
  for (let i = 0; i < steps; i++) {
    const t0 = i / steps;
    const yy = runY0 + (runY1 - runY0) * t0;
    const z = (BALCONY * (i + 1)) / steps;
    out.push(
      ...bevelBox(
        [X1 + 0.02, yy, z - 0.02],
        [2.48, yy + (runY1 - runY0) / steps + 0.01, z],
        0.003,
        DECK,
      ),
    );
  }
  out.push(...bevelBox([X1 + 0.02, runY1, BALCONY - 0.04], [2.48, 0.86, BALCONY], 0.004, DECK));
  for (const x of [2.47]) {
    out.push(...rod([x, runY0, 0.0], [x, runY1, BALCONY], 0.012, POST, 4));
    out.push(...rod([x, runY0, 0.2], [x, runY1, BALCONY + 0.2], 0.01, TRIM, 4));
    for (let k = 0; k <= 4; k++) {
      const t = k / 4;
      const yy = runY0 + (runY1 - runY0) * t;
      out.push(...rod([x, yy, BALCONY * t], [x, yy, BALCONY * t + 0.2], 0.008, TRIM, 4));
    }
    out.push(...rod([x, runY1, BALCONY + 0.2], [x, 0.86, BALCONY + 0.2], 0.01, TRIM, 4));
    out.push(...rod([x, 0.86, BALCONY], [x, 0.86, BALCONY + 0.2], 0.008, TRIM, 4));
    out.push(...rod([x, runY1, 0], [x, runY1, BALCONY], 0.016, POST, 4));
  }
  return out;
}

function backLeanTo(): Mesh {
  const out: Mesh = [];
  const ly0 = -0.46;
  // Lean-to shed on posts with board walls, a door and a corrugated-iron roof.
  out.push(...bevelBox([0.3, ly0 + 0.02, 0.0], [1.7, Y0, 0.72], 0.004, SIDING));
  out.push(
    ...extrude(
      [
        [0.26, ly0],
        [1.74, ly0],
        [1.74, Y0],
        [0.26, Y0],
      ],
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
      0.012,
      TIN,
      DARK_TRIM,
    ).map((t) => ({
      ...t,
      v: t.v.map(
        ([x, y, z]) => [x, y, z + 0.92 - ((Y0 - y) / (Y0 - ly0)) * 0.22] as Vec3,
      ) as unknown as typeof t.v,
    })),
  );
  for (const x of [0.3, 1.7])
    out.push(
      ...extrude(
        [
          [ly0 + 0.02, 0.72],
          [Y0, 0.72],
          [Y0, 0.92],
        ],
        [x, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
        0.004,
        SIDING,
      ),
    );
  out.push(
    ...onFace(
      merge(
        block(0, 0.004, 0.02, 0.2, 0.012, 0.56, 0.004, DARK_TRIM),
        block(0, 0.012, 0.56, 0.24, 0.02, 0.6, 0.004, TRIM),
        bulb([0.07, 0.018, 0.3], 0.012, BRASS),
      ),
      '-y',
      ly0 + 0.02,
      1.25,
    ),
  );
  out.push(...onFace(sash(0.16, 0.2, 0.34, 2, 1, false, false), '-y', ly0 + 0.02, 0.62));
  // Upper rear windows of the hall above the lean-to roof.
  for (const c of [0.2, 1.0, 1.8])
    out.push(...onFace(sash(0.18, 0.3, 1.24, 2, 2, c === 1.0, true), '-y', Y0, c));
  // Woodpile against the lean-to.
  for (let row = 0; row < 3; row++)
    for (let k = 0; k < 6 - row; k++) {
      const x = 1.78 + 0.05 * row * 0.5;
      const y = ly0 + 0.03 + k * 0.05 + row * 0.025;
      out.push(
        ...rod(
          [x - 0.0, y, 0.025 + row * 0.045],
          [x + 0.18, y, 0.025 + row * 0.045],
          0.022,
          LOG,
          6,
        ),
      );
    }
  return out;
}

/** Copper Spur Saloon, authored over a 3 x 2 footprint from tile (0, 0) with its front on +y. */
function build(): Mesh {
  const mesh = merge(hall(), falseFront(), streetFront(), sides(), backLeanTo());
  return finish(mesh, { cell: 0.03, maxEdge: 0.18, reach: 0.4 });
}

let cached: Mesh | undefined;

/** The baked model is static, so it is built once and shared (callers map rather than mutate). */
export function copperSpurSaloon(): Mesh {
  cached ??= build();
  return [...cached];
}
