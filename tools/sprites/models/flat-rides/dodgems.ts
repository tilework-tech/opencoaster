import { beam, box, cylinder, polygon } from '../../mesh';
import type { Mesh } from '../../mesh';
import { animatedRide } from '../rides/common';
import { bumperCarPositions, sculptedBumperCar } from './bumper-cars';
import { CAR_COLOURS, M, bulbs, checkeredFloor, post, steppedPlinth } from './parts';

const HALF = 1.9;
const FLOOR = 0.1;
const MESH_Z = 0.78;
const FASCIA_BOT = 0.72;
const FASCIA_TOP = 0.94;
const CROWN_TOP = 1.08;

/** Ornate Art-Deco corner sunburst finial crest perched on the pavilion canopy corners. */
function artDecoCornerCrest(cx: number, cy: number): Mesh {
  const sx = Math.sign(cx);
  const sy = Math.sign(cy);
  const x0 = cx - sx * 0.22;
  const y0 = cy - sy * 0.22;
  return [
    ...box(
      [Math.min(x0, cx + sx * 0.02), Math.min(y0, cy + sy * 0.02), FASCIA_TOP],
      [Math.max(x0, cx + sx * 0.02), Math.max(y0, cy + sy * 0.02), FASCIA_TOP + 0.08],
      M.gold,
    ),
    ...box([cx - 0.09, cy - 0.09, FASCIA_TOP + 0.06], [cx + 0.09, cy + 0.09, CROWN_TOP], M.crimson),
    ...cylinder(cx, cy, CROWN_TOP - 0.01, CROWN_TOP + 0.035, 0.055, 0.018, 6, M.gold),
  ];
}

/** Dodgems, 4 x 4: classic Art-Deco fairground pavilion with checkered floor, spark mesh & sculpted bumper cars. */
export function dodgems(frame: number): Mesh {
  const mesh: Mesh = [
    // Stepped fairground base deck
    ...steppedPlinth(3.92, 3.92, FLOOR, M.darkSteel, M.steel),
    // Classic gleaming 8x8 checkered steel & warm parquet wood driving floor
    ...checkeredFloor(3.64, 3.64, FLOOR, 8, 8, M.ivory, M.asphalt, 0.014),
    // Brass perimeter floor strip bordering the driving pad
    ...box([-1.86, -1.86, FLOOR], [1.86, -1.81, FLOOR + 0.018], M.gold),
    ...box([-1.86, 1.81, FLOOR], [1.86, 1.86, FLOOR + 0.018], M.gold),
    ...box([-1.86, -1.86, FLOOR], [-1.81, 1.86, FLOOR + 0.018], M.gold),
    ...box([1.81, -1.86, FLOOR], [1.86, 1.86, FLOOR + 0.018], M.gold),
  ];

  // Perimeter cushioned bumper rails with rubber kickplate, crimson/gold skirt & chrome stanchions
  const railZ = FLOOR + 0.16;
  for (const side of [-1, 1]) {
    const edge = side * (HALF - 0.04);
    const inner = side * (HALF - 0.09);
    // Horizontal side runs (X)
    mesh.push(
      ...box(
        [-HALF + 0.04, Math.min(edge, inner), FLOOR + 0.01],
        [HALF - 0.04, Math.max(edge, inner), FLOOR + 0.11],
        M.gloom,
      ),
      ...beam(
        [-HALF + 0.04, edge, FLOOR + 0.125],
        [HALF - 0.04, edge, FLOOR + 0.125],
        0.048,
        M.crimson,
      ),
      ...beam([-HALF + 0.04, edge, railZ], [HALF - 0.04, edge, railZ], 0.036, M.gold),
      // Vertical side runs (Y)
      ...box(
        [Math.min(edge, inner), -HALF + 0.04, FLOOR + 0.01],
        [Math.max(edge, inner), HALF - 0.04, FLOOR + 0.11],
        M.gloom,
      ),
      ...beam(
        [edge, -HALF + 0.04, FLOOR + 0.125],
        [edge, HALF - 0.04, FLOOR + 0.125],
        0.048,
        M.crimson,
      ),
      ...beam([edge, -HALF + 0.04, railZ], [edge, HALF - 0.04, railZ], 0.036, M.gold),
    );
    for (let i = -3; i <= 3; i++) {
      const p = i * 0.56;
      mesh.push(
        ...post(p, edge, FLOOR, railZ + 0.03, 0.022, M.chrome),
        ...post(edge, p, FLOOR, railZ + 0.03, 0.022, M.chrome),
      );
    }
  }

  // Sculpted fluted Art-Deco pavilion columns (corners + mid-spans) with gold bases, capitals & warm sconces
  const colPositions: ReadonlyArray<readonly [number, number]> = [
    [-HALF + 0.08, -HALF + 0.08],
    [0, -HALF + 0.08],
    [HALF - 0.08, -HALF + 0.08],
    [-HALF + 0.08, 0],
    [HALF - 0.08, 0],
    [-HALF + 0.08, HALF - 0.08],
    [0, HALF - 0.08],
    [HALF - 0.08, HALF - 0.08],
  ];
  for (const [cx, cy] of colPositions) {
    mesh.push(
      ...box([cx - 0.08, cy - 0.08, FLOOR], [cx + 0.08, cy + 0.08, FLOOR + 0.16], M.navy),
      ...cylinder(cx, cy, FLOOR + 0.16, FASCIA_BOT - 0.05, 0.056, 0.052, 8, M.ivory),
      ...box(
        [cx - 0.085, cy - 0.085, FASCIA_BOT - 0.05],
        [cx + 0.085, cy + 0.085, FASCIA_BOT + 0.02],
        M.gold,
      ),
      // Glowing Art-Deco column sconce lamp
      ...box(
        [cx - 0.03, cy - 0.03, FLOOR + 0.36],
        [cx + 0.03, cy + 0.03, FLOOR + 0.48],
        frame >= 0 ? M.warmGlow : M.ivory,
      ),
    );
  }

  // Ornate Art-Deco perimeter canopy fascia frame (open central clerestory reveals spark mesh & cars!)
  const rimWidth = 0.44;
  const innerHalf = HALF - rimWidth;
  for (const side of [-1, 1]) {
    const e0 = side > 0 ? innerHalf : -HALF;
    const e1 = side > 0 ? HALF : -innerHalf;
    const outer = side * HALF;
    // Deep crimson & navy stepped Art-Deco fascia canopy borders along X and Y
    mesh.push(
      ...box([-HALF, e0, FASCIA_BOT], [HALF, e1, FASCIA_TOP - 0.06], M.navy),
      ...box([-HALF - 0.02, e0, FASCIA_TOP - 0.06], [HALF + 0.02, e1, FASCIA_TOP], M.crimson),
      ...box([e0, -innerHalf, FASCIA_BOT], [e1, innerHalf, FASCIA_TOP - 0.06], M.navy),
      ...box([e0, -innerHalf, FASCIA_TOP - 0.06], [e1, innerHalf, FASCIA_TOP], M.crimson),
      // Gilded Art-Deco lower & upper molding cornices
      ...beam([-HALF - 0.02, outer, FASCIA_BOT], [HALF + 0.02, outer, FASCIA_BOT], 0.042, M.gold),
      ...beam([-HALF - 0.02, outer, FASCIA_TOP], [HALF + 0.02, outer, FASCIA_TOP], 0.044, M.gold),
      ...beam([outer, -HALF - 0.02, FASCIA_BOT], [outer, HALF + 0.02, FASCIA_BOT], 0.042, M.gold),
      ...beam([outer, -HALF - 0.02, FASCIA_TOP], [outer, HALF + 0.02, FASCIA_TOP], 0.044, M.gold),
      // Stepped inner roof collar around the open spark-mesh skylight
      ...box(
        [-innerHalf - 0.06, side * (innerHalf - 0.02), FASCIA_TOP],
        [innerHalf + 0.06, side * (innerHalf + 0.06), FASCIA_TOP + 0.08],
        M.gold,
      ),
      ...box(
        [side * (innerHalf - 0.02), -innerHalf - 0.06, FASCIA_TOP],
        [side * (innerHalf + 0.06), innerHalf + 0.06, FASCIA_TOP + 0.08],
        M.gold,
      ),
      // Chasing warm marquee bulb strips along all 4 outer fascia faces!
      ...bulbs(
        [-HALF + 0.14, outer + side * 0.02, FASCIA_BOT + 0.08],
        [HALF - 0.14, outer + side * 0.02, FASCIA_BOT + 0.08],
        16,
        frame + (side > 0 ? 0 : 2),
        4,
        0.042,
      ),
      ...bulbs(
        [outer + side * 0.02, -HALF + 0.14, FASCIA_BOT + 0.08],
        [outer + side * 0.02, HALF - 0.14, FASCIA_BOT + 0.08],
        16,
        frame + (side > 0 ? 1 : 3),
        4,
        0.042,
      ),
    );

    // Art-Deco geometric chevron plaques & scalloped valance medallions along each side
    for (let i = -3; i <= 3; i++) {
      const p = i * 0.46;
      const matChevron = i % 2 === 0 ? M.gold : M.teal;
      mesh.push(
        ...polygon(
          [
            [p - 0.14, outer + side * 0.018, FASCIA_BOT + 0.18],
            [p + 0.14, outer + side * 0.018, FASCIA_BOT + 0.18],
            [p, outer + side * 0.026, FASCIA_BOT + 0.03],
          ],
          matChevron,
        ),
        ...polygon(
          [
            [outer + side * 0.018, p - 0.14, FASCIA_BOT + 0.18],
            [outer + side * 0.018, p + 0.14, FASCIA_BOT + 0.18],
            [outer + side * 0.026, p, FASCIA_BOT + 0.03],
          ],
          matChevron,
        ),
      );
    }

    // Center Art-Deco marquee gable crest on all 4 facades ("DODGEMS" signage pediment)
    mesh.push(
      ...box(
        [-0.55, outer - side * 0.08, FASCIA_TOP - 0.02],
        [0.55, outer + side * 0.04, CROWN_TOP - 0.02],
        M.crimson,
      ),
      ...box(
        [-0.58, outer - side * 0.09, CROWN_TOP - 0.02],
        [0.58, outer + side * 0.05, CROWN_TOP + 0.02],
        M.gold,
      ),
      ...bulbs(
        [-0.46, outer + side * 0.045, CROWN_TOP - 0.06],
        [0.46, outer + side * 0.045, CROWN_TOP - 0.06],
        7,
        frame + 1,
        3,
        0.04,
      ),
      ...box(
        [outer - side * 0.08, -0.55, FASCIA_TOP - 0.02],
        [outer + side * 0.04, 0.55, CROWN_TOP - 0.02],
        M.crimson,
      ),
      ...box(
        [outer - side * 0.09, -0.58, CROWN_TOP - 0.02],
        [outer + side * 0.05, 0.58, CROWN_TOP + 0.02],
        M.gold,
      ),
      ...bulbs(
        [outer + side * 0.045, -0.46, CROWN_TOP - 0.06],
        [outer + side * 0.045, 0.46, CROWN_TOP - 0.06],
        7,
        frame + 2,
        3,
        0.04,
      ),
    );
  }

  // Ornate Art-Deco corner crests
  for (const cx of [-HALF + 0.08, HALF - 0.08]) {
    for (const cy of [-HALF + 0.08, HALF - 0.08]) {
      mesh.push(...artDecoCornerCrest(cx, cy));
    }
  }

  // Overhead electrical spark-mesh ceiling grid spanning the open central pavilion!
  // Thin crossed conductive steel busbars let you see the spark mesh AND all the colorful cars below!
  for (let i = -3; i <= 3; i++) {
    const p = i * 0.44;
    const thick = i === 0 ? 0.036 : 0.02;
    const barMat = i === 0 ? M.steel : M.chrome;
    mesh.push(
      ...beam([-innerHalf, p, MESH_Z], [innerHalf, p, MESH_Z], thick, barMat),
      ...beam([p, -innerHalf, MESH_Z], [p, innerHalf, MESH_Z], thick, barMat),
    );
  }
  // Central overhead power junction ring & diagonal collector truss
  mesh.push(
    ...beam(
      [-innerHalf, -innerHalf, MESH_Z + 0.03],
      [innerHalf, innerHalf, MESH_Z + 0.03],
      0.026,
      M.gold,
    ),
    ...beam(
      [-innerHalf, innerHalf, MESH_Z + 0.03],
      [innerHalf, -innerHalf, MESH_Z + 0.03],
      0.026,
      M.gold,
    ),
    ...cylinder(0, 0, MESH_Z - 0.02, MESH_Z + 0.08, 0.16, 0.12, 8, M.navy),
    ...cylinder(0, 0, MESH_Z + 0.08, MESH_Z + 0.12, 0.08, 0.04, 8, M.gold),
  );

  // 12 richly sculpted bumper cars with rubber rings, chrome trim, steering wheels, riders & spark poles
  bumperCarPositions(frame, 12, HALF - 0.12).forEach(({ at: [x, y], heading }, k) => {
    const bodyColor = CAR_COLOURS[k % CAR_COLOURS.length]!;
    const riderColor = CAR_COLOURS[(k + 3) % CAR_COLOURS.length]!;
    const spark = frame >= 0 && (k + frame) % 3 === 0;
    mesh.push(
      ...sculptedBumperCar(
        x,
        y,
        FLOOR + 0.014,
        MESH_Z,
        heading,
        bodyColor,
        riderColor,
        frame >= 0,
        spark,
      ),
    );
  });

  return mesh;
}

export const model = animatedRide('Dodgems', dodgems);
