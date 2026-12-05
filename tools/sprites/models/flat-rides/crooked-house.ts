import { beam, box, cylinder, mapMesh, polygon, quad } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { animatedRide } from '../rides/common';
import { M, foliageMaterial, post, steppedPlinth } from './parts';

const BASE_Z = 0.08;
const FLOOR1_TOP = 0.62;
const FLOOR2_TOP = 1.24;
const RIDGE_Z = 1.82;
const FOLIAGE = foliageMaterial(7);

/** Whimsical fairy-tale skew: ground story leans left, upper story swings right & twists playfully. */
function skew(mesh: Mesh): Mesh {
  return mapMesh(mesh, ([x, y, z]) => {
    const h = Math.max(0, z - BASE_Z);
    const t = h / (RIDGE_Z - BASE_Z);
    // S-curve lean + subtle whimsical twist & vertical wave
    const leanX = 0.13 * Math.sin(t * Math.PI * 0.85) - 0.06 * t * t;
    const leanY = -0.07 * t + 0.05 * Math.sin(t * Math.PI);
    const twist = 0.055 * t;
    const c = Math.cos(twist);
    const s = Math.sin(twist);
    const rx = x * c - y * s;
    const ry = x * s + y * c;
    return [rx + leanX, ry + leanY, z];
  });
}

/** Mullioned storybook window with dark oak frame, cross bars, tilted green shutters & flower box. */
function storybookWindow(
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  normalAxis: '+y' | '-y' | '+x' | '-x',
  lit: boolean,
  withFlowerBox: boolean,
  flowerColor: Material,
): Mesh {
  const out: Mesh = [];
  const paneMat = lit ? M.lit : M.glass;
  const hw = w / 2;
  const hh = h / 2;
  const tilt = 0.025;

  const mapLocal = (u: number, v: number, depth: number): Vec3 => {
    // Slightly crooked diamond/rhomboid tilt on window frames
    const uu = u + (v / hh) * tilt;
    const vv = v + (u / hw) * (tilt * 0.6);
    if (normalAxis === '+y') return [cx + uu, cy + depth, cz + vv];
    if (normalAxis === '-y') return [cx - uu, cy - depth, cz + vv];
    if (normalAxis === '+x') return [cx + depth, cy - uu, cz + vv];
    return [cx - depth, cy + uu, cz + vv];
  };

  // Glass / glowing pane
  out.push(
    ...quad(
      [
        mapLocal(-hw, -hh, 0.012),
        mapLocal(hw, -hh, 0.012),
        mapLocal(hw, hh, 0.012),
        mapLocal(-hw, hh, 0.012),
      ],
      paneMat,
    ),
  );

  // Dark oak perimeter frame & crisp cross-mullions (+)
  const frameT = 0.026;
  out.push(
    ...beam(mapLocal(-hw, -hh, 0.022), mapLocal(hw, -hh, 0.022), frameT, M.darkWood),
    ...beam(mapLocal(-hw, hh, 0.022), mapLocal(hw, hh, 0.022), frameT, M.darkWood),
    ...beam(mapLocal(-hw, -hh, 0.022), mapLocal(-hw, hh, 0.022), frameT, M.darkWood),
    ...beam(mapLocal(hw, -hh, 0.022), mapLocal(hw, hh, 0.022), frameT, M.darkWood),
    // Vertical & horizontal mullions
    ...beam(mapLocal(0, -hh, 0.026), mapLocal(0, hh, 0.026), 0.018, M.darkWood),
    ...beam(mapLocal(-hw, 0, 0.026), mapLocal(hw, 0, 0.026), 0.018, M.darkWood),
  );

  // Tilted louvered green shutters flanking the window
  for (const side of [-1, 1]) {
    const sIn = side * (hw + 0.012);
    const sOut = side * (hw + 0.088);
    const sDrop = side * 0.018;
    out.push(
      ...quad(
        [
          mapLocal(sIn, -hh - sDrop, 0.024),
          mapLocal(sOut, -hh + sDrop, 0.042),
          mapLocal(sOut, hh + sDrop, 0.042),
          mapLocal(sIn, hh - sDrop, 0.024),
        ],
        M.green,
      ),
      // Shutter rail slats
      ...beam(mapLocal(sIn, 0, 0.03), mapLocal(sOut, sDrop, 0.048), 0.016, M.emerald),
    );
  }

  // Sill & optional overflowing wooden flower box
  out.push(
    ...beam(
      mapLocal(-hw - 0.04, -hh - 0.02, 0.038),
      mapLocal(hw + 0.04, -hh - 0.02, 0.038),
      0.036,
      M.wood,
    ),
  );
  if (withFlowerBox) {
    out.push(
      ...beam(
        mapLocal(-hw - 0.02, -hh - 0.055, 0.058),
        mapLocal(hw + 0.02, -hh - 0.055, 0.058),
        0.055,
        M.timber,
        0.06,
      ),
    );
    // Leafy greenery & bright flower blooms nestled in the box
    for (let i = -2; i <= 2; i++) {
      const u = (i / 2.4) * hw;
      const p = mapLocal(u, -hh - 0.015, 0.068);
      out.push(
        ...box(
          [p[0] - 0.032, p[1] - 0.032, p[2] - 0.02],
          [p[0] + 0.032, p[1] + 0.032, p[2] + 0.024],
          FOLIAGE,
        ),
      );
      if (i % 2 === 0) {
        out.push(
          ...box(
            [p[0] - 0.022, p[1] - 0.022, p[2] + 0.014],
            [p[0] + 0.022, p[1] + 0.022, p[2] + 0.05],
            i === 0 ? M.yellow : flowerColor,
          ),
        );
      }
    }
  }
  return out;
}

/** Sagging multi-segment storybook shingled gable roof along X with bowed ridge & bargeboards. */
function saggingGableRoof(): Mesh {
  const out: Mesh = [];
  const xMin = -1.04;
  const xMax = 1.04;
  const yHalf = 0.96;
  const segs = 8;
  const courses = 6;

  const ridgeZAt = (t: number): number => RIDGE_Z - 0.16 * Math.sin(t * Math.PI);
  const eaveZAt = (t: number, side: number): number =>
    FLOOR2_TOP - 0.06 - 0.08 * Math.sin(t * Math.PI) + side * 0.035 * (t - 0.5);

  for (let i = 0; i < segs; i++) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const x0 = xMin + (xMax - xMin) * t0;
    const x1 = xMin + (xMax - xMin) * t1;
    const rz0 = ridgeZAt(t0);
    const rz1 = ridgeZAt(t1);

    for (const side of [-1, 1]) {
      const ez0 = eaveZAt(t0, side);
      const ez1 = eaveZAt(t1, side);
      // Layered horizontal sagging Victorian roof shingle courses with stepped tile lips
      for (let c = 0; c < courses; c++) {
        const u0 = c / courses;
        const u1 = (c + 1) / courses;
        const y0 = side * yHalf * u0;
        const y1 = side * yHalf * u1;
        // Distinct sagging droop along the roof slope
        const bow0 = -0.032 * Math.sin(u0 * Math.PI);
        const bow1 = -0.032 * Math.sin(u1 * Math.PI);
        const p00: Vec3 = [x0, y0, rz0 + (ez0 - rz0) * u0 + bow0];
        const p10: Vec3 = [x1, y0, rz1 + (ez1 - rz1) * u0 + bow0];
        const p11: Vec3 = [x1, y1, rz1 + (ez1 - rz1) * u1 + bow1];
        const p01: Vec3 = [x0, y1, rz0 + (ez0 - rz0) * u1 + bow1];
        // Natural horizontal slate/plum shingle courses with occasional weathered tile accent
        const weathered = (i * 5 + c * 3) % 11 === 0;
        const shingleMat = weathered ? M.purple : c % 2 === 0 ? M.royalPurple : M.slate;
        out.push(...quad([p00, p10, p11, p01], shingleMat));
        // Raised horizontal overlapping shingle course lip
        out.push(...beam(p01, p11, 0.015, c % 2 === 0 ? M.slate : M.royalPurple));
      }
      // Scalloped eaves gutter trim
      out.push(...beam([x0, side * yHalf, ez0], [x1, side * yHalf, ez1], 0.034, M.darkWood));
    }
    // Wavy timber ridge beam & decorative roof cresting tiles
    out.push(...beam([x0, 0, rz0 + 0.02], [x1, 0, rz1 + 0.02], 0.052, M.wood));
    out.push(
      ...box(
        [(x0 + x1) / 2 - 0.03, -0.025, (rz0 + rz1) / 2 + 0.03],
        [(x0 + x1) / 2 + 0.03, 0.025, (rz0 + rz1) / 2 + 0.08],
        M.gold,
      ),
    );
  }

  // Timber-framed gable end walls + carved ivory bargeboards
  for (const [endX, t] of [
    [xMin + 0.06, 0],
    [xMax - 0.06, 1],
  ] as const) {
    const rz = ridgeZAt(t);
    const ezL = eaveZAt(t, -1);
    const ezR = eaveZAt(t, 1);
    const wY = 0.88;
    out.push(
      ...polygon(
        [
          [endX, -wY, FLOOR2_TOP - 0.02],
          [endX, wY, FLOOR2_TOP - 0.02],
          [endX, 0, rz],
        ],
        M.ivory,
      ),
      // Half-timber gable studs & king post
      ...beam([endX, 0, FLOOR2_TOP - 0.02], [endX, 0, rz], 0.044, M.darkWood),
      ...beam(
        [endX, -wY * 0.5, FLOOR2_TOP - 0.02],
        [endX, -wY * 0.5, FLOOR2_TOP + (rz - FLOOR2_TOP) * 0.5],
        0.036,
        M.darkWood,
      ),
      ...beam(
        [endX, wY * 0.5, FLOOR2_TOP - 0.02],
        [endX, wY * 0.5, FLOOR2_TOP + (rz - FLOOR2_TOP) * 0.5],
        0.036,
        M.darkWood,
      ),
      ...beam(
        [endX, -wY * 0.6, FLOOR2_TOP + 0.2],
        [endX, wY * 0.6, FLOOR2_TOP + 0.2],
        0.036,
        M.darkWood,
      ),
      // Overhanging carved bargeboards
      ...beam(
        [endX + (endX > 0 ? 0.05 : -0.05), -yHalf, ezL],
        [endX + (endX > 0 ? 0.05 : -0.05), 0, rz + 0.02],
        0.05,
        M.timber,
      ),
      ...beam(
        [endX + (endX > 0 ? 0.05 : -0.05), yHalf, ezR],
        [endX + (endX > 0 ? 0.05 : -0.05), 0, rz + 0.02],
        0.05,
        M.timber,
      ),
      // Gable apex spire finial
      ...post(endX + (endX > 0 ? 0.04 : -0.04), 0, rz - 0.06, rz + 0.22, 0.024, M.darkWood),
    );
  }
  return out;
}

/** Crooked House, 3 x 3: whimsical skewed Victorian half-timbered storybook cottage with dormer, slanted chimney & bowed porch. */
export function crookedHouse(frame: number): Mesh {
  const mesh: Mesh = [
    // Cobblestone storybook yard plinth
    ...steppedPlinth(2.9, 2.9, BASE_Z, M.stoneDark, M.paving, M.stone),
  ];

  // Crooked stepping stones leading to the front porch (+y)
  for (let i = 0; i < 3; i++) {
    const sx = 0.08 + (i % 2 === 0 ? -0.05 : 0.06);
    const sy = 1.08 + i * 0.14;
    mesh.push(
      ...box([sx - 0.14, sy - 0.06, BASE_Z], [sx + 0.14, sy + 0.06, BASE_Z + 0.022], M.stone),
    );
  }

  // Whimsical crooked wooden yard corner fence posts & low garden bushes
  for (const [fx, fy] of [
    [-1.32, 1.32],
    [1.32, 1.32],
    [-1.32, -1.32],
    [1.32, -1.32],
  ] as const) {
    mesh.push(
      ...beam([fx, fy, BASE_Z], [fx * 0.96, fy * 0.96, BASE_Z + 0.22], 0.042, M.wood),
      ...box(
        [fx * 0.85 - 0.12, fy * 0.85 - 0.12, BASE_Z],
        [fx * 0.85 + 0.12, fy * 0.85 + 0.12, BASE_Z + 0.14],
        FOLIAGE,
      ),
    );
  }
  mesh.push(
    ...beam([-1.3, 1.3, BASE_Z + 0.14], [-0.46, 1.32, BASE_Z + 0.12], 0.025, M.timber),
    ...beam([0.52, 1.3, BASE_Z + 0.12], [1.3, 1.32, BASE_Z + 0.15], 0.025, M.timber),
  );

  const house: Mesh = [];

  // 1. Stone cottage foundation & ground floor (narrower than overhanging 2nd story!)
  const gX = 0.82;
  const gY = 0.78;
  house.push(
    ...box([-gX - 0.03, -gY - 0.03, BASE_Z], [gX + 0.03, gY + 0.03, BASE_Z + 0.14], M.stone),
    ...box([-gX, -gY, BASE_Z + 0.14], [gX, gY, FLOOR1_TOP], M.ivory),
    // Subtle warm rose-terracotta stucco accent bay on the left wing
    ...box(
      [-gX - 0.008, -gY + 0.12, BASE_Z + 0.16],
      [-0.08, gY + 0.008, FLOOR1_TOP - 0.02],
      M.pink,
    ),
  );

  // Ground-floor dark-oak half-timber framing (posts, sill, braces)
  for (const sx of [-gX, -0.35, 0.35, gX]) {
    for (const sy of [-gY, gY]) {
      house.push(...beam([sx, sy, BASE_Z + 0.12], [sx, sy, FLOOR1_TOP], 0.044, M.darkWood));
    }
  }
  for (const sy of [-gY, 0, gY]) {
    for (const sx of [-gX, gX]) {
      house.push(...beam([sx, sy, BASE_Z + 0.12], [sx, sy, FLOOR1_TOP], 0.044, M.darkWood));
    }
  }
  // Diagonal Tudor timber braces on ground floor corners
  house.push(
    ...beam([-gX, gY, BASE_Z + 0.14], [-0.45, gY, FLOOR1_TOP], 0.036, M.darkWood),
    ...beam([gX, gY, BASE_Z + 0.14], [0.45, gY, FLOOR1_TOP], 0.036, M.darkWood),
    ...beam([gX, -gY, BASE_Z + 0.14], [gX, -0.25, FLOOR1_TOP], 0.036, M.darkWood),
    ...beam([gX, gY, BASE_Z + 0.14], [gX, 0.25, FLOOR1_TOP], 0.036, M.darkWood),
  );

  // 2. Cantilevered overhanging upper story ("jetty") with carved timber corbels!
  const uX = 0.94;
  const uY = 0.88;
  house.push(
    // Heavy overhanging jetty floor joist collar
    ...box(
      [-uX - 0.02, -uY - 0.02, FLOOR1_TOP - 0.02],
      [uX + 0.02, uY + 0.02, FLOOR1_TOP + 0.06],
      M.darkWood,
    ),
    // Upper storybook plaster walls (warm ivory + dusty rose panel)
    ...box([-uX, -uY, FLOOR1_TOP + 0.06], [uX, uY, FLOOR2_TOP], M.ivory),
    ...box(
      [0.04, -uY - 0.006, FLOOR1_TOP + 0.08],
      [uX + 0.008, uY + 0.008, FLOOR2_TOP - 0.04],
      M.pink,
    ),
  );
  // Corbel brackets supporting the jetty overhang
  for (const cx of [-0.72, -0.24, 0.24, 0.72]) {
    for (const side of [-1, 1]) {
      house.push(
        ...beam(
          [cx, side * gY, FLOOR1_TOP - 0.14],
          [cx, side * uY, FLOOR1_TOP + 0.02],
          0.042,
          M.wood,
        ),
      );
    }
  }
  // Half-timber vertical, horizontal & X-brace framing on upper story
  for (const sx of [-uX, -0.42, 0.04, 0.48, uX]) {
    for (const sy of [-uY, uY]) {
      house.push(...beam([sx, sy, FLOOR1_TOP + 0.04], [sx, sy, FLOOR2_TOP], 0.042, M.darkWood));
    }
  }
  for (const sy of [-uY, -0.36, 0.36, uY]) {
    for (const sx of [-uX, uX]) {
      house.push(...beam([sx, sy, FLOOR1_TOP + 0.04], [sx, sy, FLOOR2_TOP], 0.042, M.darkWood));
    }
  }
  house.push(
    ...beam([-uX, uY, FLOOR1_TOP + 0.06], [-0.42, uY, FLOOR2_TOP], 0.032, M.darkWood),
    ...beam([uX, uY, FLOOR1_TOP + 0.06], [0.48, uY, FLOOR2_TOP], 0.032, M.darkWood),
    ...beam([uX, -uY, FLOOR1_TOP + 0.06], [uX, -0.36, FLOOR2_TOP], 0.032, M.darkWood),
    ...beam([uX, uY, FLOOR1_TOP + 0.06], [uX, 0.36, FLOOR2_TOP], 0.032, M.darkWood),
    // Upper wall plate beam
    ...box(
      [-uX - 0.03, -uY - 0.03, FLOOR2_TOP - 0.04],
      [uX + 0.03, uY + 0.03, FLOOR2_TOP + 0.02],
      M.darkWood,
    ),
  );

  // 3. Sagging shingled gable roof + cross-gable front accent
  house.push(...saggingGableRoof());

  // 4. Protruding crooked dormer window on the front (+y) roof slope
  const dX = -0.38;
  const dY0 = 0.22;
  const dY1 = 0.84;
  const dZ0 = FLOOR2_TOP + 0.04;
  const dZ1 = FLOOR2_TOP + 0.42;
  const dPeak = FLOOR2_TOP + 0.62;
  house.push(
    ...box([dX - 0.24, dY0, dZ0], [dX + 0.24, dY1, dZ1], M.ivory),
    // Dormer pitched roof + bargeboards
    ...quad(
      [
        [dX - 0.3, dY0 - 0.06, dZ1 - 0.02],
        [dX - 0.3, dY1 + 0.08, dZ1 - 0.04],
        [dX, dY1 + 0.08, dPeak],
        [dX, dY0 - 0.06, dPeak + 0.02],
      ],
      M.royalPurple,
    ),
    ...quad(
      [
        [dX + 0.3, dY0 - 0.06, dZ1 - 0.02],
        [dX + 0.3, dY1 + 0.08, dZ1 - 0.04],
        [dX, dY1 + 0.08, dPeak],
        [dX, dY0 - 0.06, dPeak + 0.02],
      ],
      M.slate,
    ),
    ...polygon(
      [
        [dX - 0.24, dY1, dZ1],
        [dX + 0.24, dY1, dZ1],
        [dX, dY1, dPeak - 0.02],
      ],
      M.timber,
    ),
    ...beam([dX - 0.3, dY1 + 0.08, dZ1 - 0.04], [dX, dY1 + 0.08, dPeak], 0.036, M.timber),
    ...beam([dX + 0.3, dY1 + 0.08, dZ1 - 0.04], [dX, dY1 + 0.08, dPeak], 0.036, M.timber),
    // Dormer glowing mullioned window
    ...storybookWindow(
      dX,
      dY1,
      dZ0 + 0.19,
      0.24,
      0.22,
      '+y',
      frame >= 0 && frame % 4 < 2,
      false,
      M.red,
    ),
  );

  // 5. Slanted stone chimney stack with corbeled brick crown & crooked terracotta chimney pot
  const chimBase = FLOOR2_TOP - 0.05;
  const chimTop = RIDGE_Z + 0.14;
  house.push(
    ...mapMesh(box([0.36, -0.34, chimBase], [0.64, -0.06, chimTop], M.stone), ([x, y, z]) => {
      const t = (z - chimBase) / (chimTop - chimBase);
      return [x - t * 0.2 + 0.03 * Math.sin(t * Math.PI), y + t * 0.12, z];
    }),
    // Corbeled brick chimney cap
    ...mapMesh(
      box([0.32, -0.38, chimTop - 0.05], [0.68, -0.02, chimTop + 0.03], M.brick),
      ([x, y, z]) => [x - 0.2, y + 0.12, z],
    ),
    // Extra-crooked terracotta chimney pot perched askew on top!
    ...mapMesh(
      cylinder(0.3, -0.08, chimTop + 0.03, chimTop + 0.16, 0.072, 0.058, 8, M.orange),
      ([x, y, z]) => [x + (z - chimTop) * 0.35, y - (z - chimTop) * 0.2, z],
    ),
    ...mapMesh(
      cylinder(0.3, -0.08, chimTop + 0.14, chimTop + 0.18, 0.082, 0.078, 8, M.brick),
      ([x, y, z]) => [x + (z - chimTop) * 0.35, y - (z - chimTop) * 0.2, z],
    ),
  );

  // 6. Bowed porch steps, leaning porch canopy & crooked arched oak front door (+y)
  const pX = 0.08;
  house.push(
    // Warped porch deck & 3 bowed steps descending toward +y
    ...box([pX - 0.34, gY - 0.02, BASE_Z], [pX + 0.34, gY + 0.28, BASE_Z + 0.14], M.wood),
    ...box([pX - 0.31, gY + 0.24, BASE_Z], [pX + 0.33, gY + 0.38, BASE_Z + 0.095], M.timber),
    ...box([pX - 0.33, gY + 0.35, BASE_Z], [pX + 0.3, gY + 0.48, BASE_Z + 0.05], M.wood),
    // Crooked porch posts supporting a pitched shingle porch hood
    ...beam([pX - 0.29, gY + 0.24, BASE_Z + 0.14], [pX - 0.33, gY + 0.28, 0.56], 0.04, M.darkWood),
    ...beam([pX + 0.29, gY + 0.24, BASE_Z + 0.14], [pX + 0.33, gY + 0.24, 0.54], 0.04, M.darkWood),
    // Pitched crooked porch canopy roof
    ...quad(
      [
        [pX - 0.38, gY - 0.02, 0.65],
        [pX + 0.38, gY - 0.02, 0.63],
        [pX + 0.4, gY + 0.34, 0.52],
        [pX - 0.38, gY + 0.36, 0.55],
      ],
      M.royalPurple,
    ),
    ...beam([pX - 0.38, gY + 0.36, 0.55], [pX + 0.4, gY + 0.34, 0.52], 0.036, M.timber),
    // Crooked arched oak front door with brass doorknob & transom light
    ...box([pX - 0.16, gY - 0.02, BASE_Z + 0.14], [pX + 0.16, gY + 0.03, 0.54], M.darkWood),
    ...box([pX - 0.12, gY + 0.025, BASE_Z + 0.16], [pX + 0.12, gY + 0.045, 0.51], M.wood),
    ...box([pX + 0.05, gY + 0.04, 0.31], [pX + 0.09, gY + 0.07, 0.35], M.gold),
    // Warm porch lantern beside the door
    ...box(
      [pX - 0.22, gY + 0.02, 0.44],
      [pX - 0.16, gY + 0.08, 0.51],
      frame >= 0 ? M.warmGlow : M.ivory,
    ),
  );

  // 7. Warm glowing mullioned windows with shutters & flower boxes on all 4 facades
  const windowSpecs: ReadonlyArray<{
    x: number;
    y: number;
    z: number;
    w: number;
    h: number;
    axis: '+y' | '-y' | '+x' | '-x';
    flowers: boolean;
    bloom: Material;
    room: number;
  }> = [
    // Front (+y) ground & upper
    { x: -0.5, y: gY, z: 0.38, w: 0.24, h: 0.24, axis: '+y', flowers: true, bloom: M.red, room: 0 },
    {
      x: 0.56,
      y: gY,
      z: 0.38,
      w: 0.22,
      h: 0.24,
      axis: '+y',
      flowers: true,
      bloom: M.pink,
      room: 1,
    },
    {
      x: -0.58,
      y: uY,
      z: 0.94,
      w: 0.25,
      h: 0.26,
      axis: '+y',
      flowers: true,
      bloom: M.orange,
      room: 2,
    },
    { x: 0.0, y: uY, z: 0.96, w: 0.24, h: 0.26, axis: '+y', flowers: false, bloom: M.red, room: 3 },
    { x: 0.58, y: uY, z: 0.92, w: 0.24, h: 0.26, axis: '+y', flowers: true, bloom: M.red, room: 4 },
    // Right (+x) ground & upper + gable attic window
    {
      x: gX,
      y: -0.34,
      z: 0.38,
      w: 0.24,
      h: 0.24,
      axis: '+x',
      flowers: true,
      bloom: M.red,
      room: 5,
    },
    {
      x: gX,
      y: 0.32,
      z: 0.38,
      w: 0.24,
      h: 0.24,
      axis: '+x',
      flowers: true,
      bloom: M.pink,
      room: 6,
    },
    {
      x: uX,
      y: -0.38,
      z: 0.94,
      w: 0.25,
      h: 0.26,
      axis: '+x',
      flowers: true,
      bloom: M.orange,
      room: 7,
    },
    { x: uX, y: 0.36, z: 0.94, w: 0.25, h: 0.26, axis: '+x', flowers: true, bloom: M.red, room: 0 },
    {
      x: uX + 0.04,
      y: 0,
      z: 1.44,
      w: 0.2,
      h: 0.2,
      axis: '+x',
      flowers: false,
      bloom: M.red,
      room: 2,
    },
    // Back (-y)
    {
      x: -0.45,
      y: -gY,
      z: 0.38,
      w: 0.24,
      h: 0.24,
      axis: '-y',
      flowers: true,
      bloom: M.red,
      room: 3,
    },
    {
      x: 0.45,
      y: -gY,
      z: 0.38,
      w: 0.24,
      h: 0.24,
      axis: '-y',
      flowers: true,
      bloom: M.pink,
      room: 4,
    },
    {
      x: -0.48,
      y: -uY,
      z: 0.94,
      w: 0.25,
      h: 0.26,
      axis: '-y',
      flowers: false,
      bloom: M.red,
      room: 5,
    },
    {
      x: 0.48,
      y: -uY,
      z: 0.94,
      w: 0.25,
      h: 0.26,
      axis: '-y',
      flowers: true,
      bloom: M.orange,
      room: 6,
    },
    // Left (-x)
    {
      x: -gX,
      y: -0.34,
      z: 0.38,
      w: 0.24,
      h: 0.24,
      axis: '-x',
      flowers: true,
      bloom: M.pink,
      room: 7,
    },
    {
      x: -gX,
      y: 0.34,
      z: 0.38,
      w: 0.24,
      h: 0.24,
      axis: '-x',
      flowers: true,
      bloom: M.red,
      room: 1,
    },
    {
      x: -uX,
      y: -0.36,
      z: 0.94,
      w: 0.25,
      h: 0.26,
      axis: '-x',
      flowers: true,
      bloom: M.red,
      room: 2,
    },
    {
      x: -uX,
      y: 0.36,
      z: 0.94,
      w: 0.25,
      h: 0.26,
      axis: '-x',
      flowers: false,
      bloom: M.orange,
      room: 3,
    },
    {
      x: -uX - 0.04,
      y: 0,
      z: 1.44,
      w: 0.2,
      h: 0.2,
      axis: '-x',
      flowers: false,
      bloom: M.red,
      room: 4,
    },
  ];

  for (const w of windowSpecs) {
    const lit = frame >= 0 && (w.room + frame) % 8 < 3;
    house.push(...storybookWindow(w.x, w.y, w.z, w.w, w.h, w.axis, lit, w.flowers, w.bloom));
  }

  mesh.push(...skew(house));
  return mesh;
}

export const model = animatedRide('Crooked House', crookedHouse);
