import { beam, box, cylinder, polygon } from '../../mesh';
import type { Mesh } from '../../mesh';
import { animatedRide } from '../rides/common';
import { bumperCarPositions, sculptedBumperCar } from './bumper-cars';
import { ARCH, M, VINTAGE_CAR_COLOURS, bulbs, checkeredFloor, post, steppedPlinth } from './parts';

const HALF = 1.9;
const FLOOR = 0.1;
const MESH_Z = 0.78;
const FASCIA_BOT = 0.72;
const FASCIA_TOP = 0.94;
const CROWN_TOP = 1.07;

/** Ornate Art-Deco corner bronze & burgundy finial crest perched on the pavilion canopy corners. */
function artDecoCornerCrest(cx: number, cy: number): Mesh {
  const sx = Math.sign(cx);
  const sy = Math.sign(cy);
  const x0 = cx - sx * 0.2;
  const y0 = cy - sy * 0.2;
  return [
    ...box(
      [Math.min(x0, cx + sx * 0.02), Math.min(y0, cy + sy * 0.02), FASCIA_TOP],
      [Math.max(x0, cx + sx * 0.02), Math.max(y0, cy + sy * 0.02), FASCIA_TOP + 0.065],
      ARCH.antiqueBrass,
    ),
    ...box(
      [cx - 0.085, cy - 0.085, FASCIA_TOP + 0.055],
      [cx + 0.085, cy + 0.085, CROWN_TOP],
      ARCH.burgundy,
    ),
    ...cylinder(cx, cy, CROWN_TOP - 0.01, CROWN_TOP + 0.04, 0.052, 0.016, 6, ARCH.antiqueBrass),
  ];
}

/** Dodgems, 4 x 4: classic vintage Art-Deco fairground pavilion with weathered parquet/steel floor, spark mesh & sculpted bumper cars. */
export function dodgems(frame: number): Mesh {
  const mesh: Mesh = [
    // Stepped dressed-stone & dark-iron fairground base deck
    ...steppedPlinth(3.92, 3.92, FLOOR, ARCH.concreteDark, ARCH.concrete),
    // Classic weathered 8x8 checkered oak-parquet & dark-steel driving floor
    ...checkeredFloor(3.64, 3.64, FLOOR, 8, 8, ARCH.parquet, ARCH.asphalt, 0.014),
    // Burnished antique-brass perimeter floor curb bordering the driving pad
    ...box([-1.86, -1.86, FLOOR], [1.86, -1.81, FLOOR + 0.018], ARCH.antiqueBrass),
    ...box([-1.86, 1.81, FLOOR], [1.86, 1.86, FLOOR + 0.018], ARCH.antiqueBrass),
    ...box([-1.86, -1.86, FLOOR], [-1.81, 1.86, FLOOR + 0.018], ARCH.antiqueBrass),
    ...box([1.81, -1.86, FLOOR], [1.86, 1.86, FLOOR + 0.018], ARCH.antiqueBrass),
  ];

  // Perimeter cushioned rubber bumper rails with burgundy/brass skirt & brushed-chrome stanchions
  const railZ = FLOOR + 0.16;
  for (const side of [-1, 1]) {
    const edge = side * (HALF - 0.04);
    const inner = side * (HALF - 0.09);
    mesh.push(
      ...box(
        [-HALF + 0.04, Math.min(edge, inner), FLOOR + 0.01],
        [HALF - 0.04, Math.max(edge, inner), FLOOR + 0.11],
        ARCH.rubber,
      ),
      ...beam(
        [-HALF + 0.04, edge, FLOOR + 0.125],
        [HALF - 0.04, edge, FLOOR + 0.125],
        0.048,
        ARCH.burgundy,
      ),
      ...beam([-HALF + 0.04, edge, railZ], [HALF - 0.04, edge, railZ], 0.034, ARCH.antiqueBrass),
      ...box(
        [Math.min(edge, inner), -HALF + 0.04, FLOOR + 0.01],
        [Math.max(edge, inner), HALF - 0.04, FLOOR + 0.11],
        ARCH.rubber,
      ),
      ...beam(
        [edge, -HALF + 0.04, FLOOR + 0.125],
        [edge, HALF - 0.04, FLOOR + 0.125],
        0.048,
        ARCH.burgundy,
      ),
      ...beam([edge, -HALF + 0.04, railZ], [edge, HALF - 0.04, railZ], 0.034, ARCH.antiqueBrass),
    );
    for (let i = -3; i <= 3; i++) {
      const p = i * 0.56;
      mesh.push(
        ...post(p, edge, FLOOR, railZ + 0.03, 0.022, ARCH.chrome),
        ...post(edge, p, FLOOR, railZ + 0.03, 0.022, ARCH.chrome),
      );
    }
  }

  // Sculpted fluted Art-Deco cream-limestone pavilion columns with navy plinths, bronze capitals & warm sconces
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
      ...box([cx - 0.08, cy - 0.08, FLOOR], [cx + 0.08, cy + 0.08, FLOOR + 0.16], ARCH.navy),
      ...cylinder(cx, cy, FLOOR + 0.16, FASCIA_BOT - 0.05, 0.056, 0.052, 8, ARCH.cream),
      ...box(
        [cx - 0.085, cy - 0.085, FASCIA_BOT - 0.05],
        [cx + 0.085, cy + 0.085, FASCIA_BOT + 0.02],
        ARCH.antiqueBrass,
      ),
      ...box(
        [cx - 0.028, cy - 0.028, FLOOR + 0.36],
        [cx + 0.028, cy + 0.028, FLOOR + 0.47],
        frame >= 0 ? M.warmGlow : ARCH.cream,
      ),
    );
  }

  // Classic heritage navy & ribbed burgundy Art-Deco perimeter canopy frame (open clerestory shows spark mesh & cars!)
  const rimWidth = 0.44;
  const innerHalf = HALF - rimWidth;
  for (const side of [-1, 1]) {
    const e0 = side > 0 ? innerHalf : -HALF;
    const e1 = side > 0 ? HALF : -innerHalf;
    const outer = side * HALF;
    mesh.push(
      // Deep heritage navy Art-Deco fascia skirt + ribbed burgundy upper canopy deck
      ...box([-HALF, e0, FASCIA_BOT], [HALF, e1, FASCIA_TOP - 0.06], ARCH.navy),
      ...box(
        [-HALF - 0.02, e0, FASCIA_TOP - 0.06],
        [HALF + 0.02, e1, FASCIA_TOP],
        ARCH.canopyBurgundy,
      ),
      ...box([e0, -innerHalf, FASCIA_BOT], [e1, innerHalf, FASCIA_TOP - 0.06], ARCH.navy),
      ...box([e0, -innerHalf, FASCIA_TOP - 0.06], [e1, innerHalf, FASCIA_TOP], ARCH.canopyBurgundy),
      // Burnished antique-brass lower & upper Art-Deco cornice moldings
      ...beam(
        [-HALF - 0.02, outer, FASCIA_BOT],
        [HALF + 0.02, outer, FASCIA_BOT],
        0.036,
        ARCH.antiqueBrass,
      ),
      ...beam(
        [-HALF - 0.02, outer, FASCIA_TOP],
        [HALF + 0.02, outer, FASCIA_TOP],
        0.038,
        ARCH.antiqueBrass,
      ),
      ...beam(
        [outer, -HALF - 0.02, FASCIA_BOT],
        [outer, HALF + 0.02, FASCIA_BOT],
        0.036,
        ARCH.antiqueBrass,
      ),
      ...beam(
        [outer, -HALF - 0.02, FASCIA_TOP],
        [outer, HALF + 0.02, FASCIA_TOP],
        0.038,
        ARCH.antiqueBrass,
      ),
      // Stepped gunmetal & brass inner skylight collar framing the open spark-mesh roof
      ...box(
        [-innerHalf - 0.06, side * (innerHalf - 0.02), FASCIA_TOP],
        [innerHalf + 0.06, side * (innerHalf + 0.06), FASCIA_TOP + 0.065],
        ARCH.gunmetal,
      ),
      ...box(
        [side * (innerHalf - 0.02), -innerHalf - 0.06, FASCIA_TOP],
        [side * (innerHalf + 0.06), innerHalf + 0.06, FASCIA_TOP + 0.065],
        ARCH.gunmetal,
      ),
      ...beam(
        [-innerHalf - 0.04, side * (innerHalf + 0.02), FASCIA_TOP + 0.068],
        [innerHalf + 0.04, side * (innerHalf + 0.02), FASCIA_TOP + 0.068],
        0.022,
        ARCH.antiqueBrass,
      ),
      ...beam(
        [side * (innerHalf + 0.02), -innerHalf - 0.04, FASCIA_TOP + 0.068],
        [side * (innerHalf + 0.02), innerHalf + 0.04, FASCIA_TOP + 0.068],
        0.022,
        ARCH.antiqueBrass,
      ),
      // Delicate warm fairground chasing marquee bulbs along all 4 outer fascia faces
      ...bulbs(
        [-HALF + 0.16, outer + side * 0.02, FASCIA_BOT + 0.08],
        [HALF - 0.16, outer + side * 0.02, FASCIA_BOT + 0.08],
        14,
        frame + (side > 0 ? 0 : 2),
        4,
        0.034,
        M.lit,
        ARCH.antiqueBrass,
      ),
      ...bulbs(
        [outer + side * 0.02, -HALF + 0.16, FASCIA_BOT + 0.08],
        [outer + side * 0.02, HALF - 0.16, FASCIA_BOT + 0.08],
        14,
        frame + (side > 0 ? 1 : 3),
        4,
        0.034,
        M.lit,
        ARCH.antiqueBrass,
      ),
    );

    // Subtle Art-Deco geometric bronze & patinated-teal chevron medallions along each fascia
    for (let i = -3; i <= 3; i++) {
      const p = i * 0.46;
      const matChevron = i % 2 === 0 ? ARCH.antiqueBrass : ARCH.teal;
      mesh.push(
        ...polygon(
          [
            [p - 0.13, outer + side * 0.018, FASCIA_BOT + 0.17],
            [p + 0.13, outer + side * 0.018, FASCIA_BOT + 0.17],
            [p, outer + side * 0.026, FASCIA_BOT + 0.035],
          ],
          matChevron,
        ),
        ...polygon(
          [
            [outer + side * 0.018, p - 0.13, FASCIA_BOT + 0.17],
            [outer + side * 0.018, p + 0.13, FASCIA_BOT + 0.17],
            [outer + side * 0.026, p, FASCIA_BOT + 0.035],
          ],
          matChevron,
        ),
      );
    }

    // Center Art-Deco marquee gable pediment on all 4 facades (stepped burgundy & sunburst brass crest)
    mesh.push(
      ...box(
        [-0.54, outer - side * 0.08, FASCIA_TOP - 0.02],
        [0.54, outer + side * 0.04, CROWN_TOP - 0.02],
        ARCH.burgundy,
      ),
      ...box(
        [-0.34, outer - side * 0.07, CROWN_TOP - 0.02],
        [0.34, outer + side * 0.045, CROWN_TOP + 0.045],
        ARCH.navy,
      ),
      ...box(
        [-0.57, outer - side * 0.09, CROWN_TOP - 0.02],
        [0.57, outer + side * 0.05, CROWN_TOP + 0.012],
        ARCH.antiqueBrass,
      ),
      ...box(
        [-0.36, outer - side * 0.075, CROWN_TOP + 0.042],
        [0.36, outer + side * 0.05, CROWN_TOP + 0.064],
        ARCH.antiqueBrass,
      ),
      ...polygon(
        [
          [-0.24, outer + side * 0.052, CROWN_TOP - 0.008],
          [0.24, outer + side * 0.052, CROWN_TOP - 0.008],
          [0, outer + side * 0.058, CROWN_TOP + 0.042],
        ],
        ARCH.antiqueBrass,
      ),
      ...bulbs(
        [-0.44, outer + side * 0.045, CROWN_TOP - 0.06],
        [0.44, outer + side * 0.045, CROWN_TOP - 0.06],
        7,
        frame + 1,
        3,
        0.032,
        M.lit,
        ARCH.antiqueBrass,
      ),
      ...box(
        [outer - side * 0.08, -0.54, FASCIA_TOP - 0.02],
        [outer + side * 0.04, 0.54, CROWN_TOP - 0.02],
        ARCH.burgundy,
      ),
      ...box(
        [outer - side * 0.07, -0.34, CROWN_TOP - 0.02],
        [outer + side * 0.045, 0.34, CROWN_TOP + 0.045],
        ARCH.navy,
      ),
      ...box(
        [outer - side * 0.09, -0.57, CROWN_TOP - 0.02],
        [outer + side * 0.05, 0.57, CROWN_TOP + 0.012],
        ARCH.antiqueBrass,
      ),
      ...box(
        [outer - side * 0.075, -0.36, CROWN_TOP + 0.042],
        [outer + side * 0.05, 0.36, CROWN_TOP + 0.064],
        ARCH.antiqueBrass,
      ),
      ...polygon(
        [
          [outer + side * 0.052, -0.24, CROWN_TOP - 0.008],
          [outer + side * 0.052, 0.24, CROWN_TOP - 0.008],
          [outer + side * 0.058, 0, CROWN_TOP + 0.042],
        ],
        ARCH.antiqueBrass,
      ),
      ...bulbs(
        [outer + side * 0.045, -0.44, CROWN_TOP - 0.06],
        [outer + side * 0.045, 0.44, CROWN_TOP - 0.06],
        7,
        frame + 2,
        3,
        0.032,
        M.lit,
        ARCH.antiqueBrass,
      ),
    );
  }

  for (const cx of [-HALF + 0.08, HALF - 0.08]) {
    for (const cy of [-HALF + 0.08, HALF - 0.08]) {
      mesh.push(...artDecoCornerCrest(cx, cy));
    }
  }

  // Overhead electrical conductive spark-mesh ceiling grid spanning the open pavilion
  for (let i = -3; i <= 3; i++) {
    const p = i * 0.44;
    const thick = i === 0 ? 0.032 : 0.018;
    const barMat = i === 0 ? ARCH.gunmetal : ARCH.steelPlate;
    mesh.push(
      ...beam([-innerHalf, p, MESH_Z], [innerHalf, p, MESH_Z], thick, barMat),
      ...beam([p, -innerHalf, MESH_Z], [p, innerHalf, MESH_Z], thick, barMat),
    );
  }
  mesh.push(
    ...beam(
      [-innerHalf, -innerHalf, MESH_Z + 0.028],
      [innerHalf, innerHalf, MESH_Z + 0.028],
      0.024,
      ARCH.antiqueBrass,
    ),
    ...beam(
      [-innerHalf, innerHalf, MESH_Z + 0.028],
      [innerHalf, -innerHalf, MESH_Z + 0.028],
      0.024,
      ARCH.antiqueBrass,
    ),
    ...cylinder(0, 0, MESH_Z - 0.02, MESH_Z + 0.08, 0.16, 0.12, 8, ARCH.navy),
    ...cylinder(0, 0, MESH_Z + 0.08, MESH_Z + 0.12, 0.08, 0.04, 8, ARCH.antiqueBrass),
  );

  // 12 sculpted vintage 1950s bumper cars with harmonized lacquer coats, riders & ceiling sparks
  bumperCarPositions(frame, 12, HALF - 0.12).forEach(({ at: [x, y], heading }, k) => {
    const bodyColor = VINTAGE_CAR_COLOURS[k % VINTAGE_CAR_COLOURS.length]!;
    const riderColor = VINTAGE_CAR_COLOURS[(k + 3) % VINTAGE_CAR_COLOURS.length]!;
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
