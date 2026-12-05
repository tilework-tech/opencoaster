import { beam, box, cylinder, material, PHYSICAL_Z, polygon, quad } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp, worldRamp } from '../../palette';
import { ellipsoid, glow, paint } from '../scenery-themes/landmark-mesh';
import type { FacilityModel } from './common';
import { facilityMaterials as m } from './common';

function brickWainscotMaterial(): Material {
  const colors = ramp('brick');
  const shades = worldRamp(colors);
  return material(colors, {
    finish: 'masonry',
    shader: ([x, y, z], level) => {
      const course = (z / PHYSICAL_Z) * 16;
      const row = Math.floor(course);
      const brick = (x + y) * 7 + (row & 1) * 0.5;
      const jointZ = course - row;
      const jointX = brick - Math.floor(brick);
      const mortar = jointZ < 0.14 || jointX < 0.1;
      const tone = (hash2(Math.floor(brick), row, 23) - 0.5) * 2.4;
      const idx = Math.round(level * 2 - 1 + (mortar ? -2.6 : 0.4) + tone);
      return shades[Math.max(0, Math.min(shades.length - 1, idx))]!;
    },
  });
}

function shingledRoofMaterial(): Material {
  const colors = ramp('brick');
  const shades = worldRamp(colors);
  return material(colors, {
    shader: ([x, y, z], level) => {
      const course = (z / PHYSICAL_Z - 0.46) * 18;
      const row = Math.floor(course);
      const shingle = (x + y) * 10 + (row & 1) * 0.5;
      const fracZ = course - row;
      const fracX = shingle - Math.floor(shingle);
      const seam = fracZ < 0.15 || fracX < 0.11;
      const tone = (hash2(Math.floor(shingle), row, 41) - 0.5) * 2.5;
      const idx = Math.round(level * 2 - 1 + (seam ? -2.8 : fracZ < 0.3 ? 1.1 : 0) + tone);
      return shades[Math.max(0, Math.min(shades.length - 1, idx))]!;
    },
  });
}

const BRICK_WALL = brickWainscotMaterial();
const SHINGLE_ROOF = shingledRoofMaterial();
const CREAM_STUCCO = paint('animal-ivory', 0);
const TIMBER_DARK = material(ramp('wood'), { finish: 'wood', levelBias: -1 });
const IRON = material(ramp('steel'), { finish: 'metal', levelBias: -2 });
const BRASS = material(ramp('yellow'), { finish: 'metal' });
const WARM_GLOW = glow('yellow');
const PALE_GLASS = material(ramp('foam'), { finish: 'glass', levelBias: 1 });
const STONE_DARK = material(ramp('stone'), { finish: 'masonry', levelBias: -1 });
const COPPER = material(ramp('orange'), { finish: 'metal' });

/** Frosted arched washhouse clerestory window with timber shutters for side elevations. */
function sideWashhouseWindow(side: -1 | 1): Mesh {
  const x = side * 0.37;
  const xOut = side * 0.386;
  const x0 = Math.min(x, xOut);
  const x1 = Math.max(x, xOut);
  return [
    // Stone sill & timber frame
    ...box([x0 - 0.008, -0.145, 0.24], [x1 + 0.008, 0.145, 0.272], m.stone),
    ...box([x0, -0.125, 0.272], [x1, 0.125, 0.425], TIMBER_DARK),
    // Frosted pale-glass panes with muntin bars
    ...box([x0 - 0.003, -0.095, 0.29], [x1 + 0.003, 0.095, 0.405], PALE_GLASS),
    ...box([x0 - 0.006, -0.01, 0.285], [x1 + 0.006, 0.01, 0.41], m.white),
    ...box([x0 - 0.006, -0.1, 0.34], [x1 + 0.006, 0.1, 0.358], m.white),
    // Flanking park-blue louvered shutters
    ...box([x0 - 0.004, -0.185, 0.275], [x1 + 0.004, -0.128, 0.422], m.blue),
    ...box([x0 - 0.004, 0.128, 0.275], [x1 + 0.004, 0.185, 0.422], m.blue),
  ];
}

/**
 * Charming classic brick-and-timber park washhouse: stepped stone plinth & entry stoop,
 * coursed red-brick wainscot, cream half-timbered upper walls, recessed dual doors with
 * cantilevered timber porch hood & glowing brass sconces, pitched shingled roof, stone chimney,
 * and a central louvered ridge ventilation cupola with brass finial.
 */
export const toilets: FacilityModel = {
  key: 'facilities/toilets',
  frames: 4,
  build(frame) {
    const lanternMat = frame % 2 === 0 ? WARM_GLOW : m.yellow;
    const out: Mesh = [
      // Stepped dressed-stone plinth & front entry threshold stoop
      ...box([-0.435, -0.39, 0], [0.435, 0.42, 0.036], STONE_DARK),
      ...box([-0.405, -0.365, 0.036], [0.405, 0.395, 0.068], m.stone),
      // Front stoop entry steps
      ...box([-0.33, 0.395, 0], [0.33, 0.445, 0.034], m.stone),

      // Coursed brick lower wainscot + warm cream stucco upper walls
      ...box([-0.37, -0.34, 0.068], [0.37, 0.33, 0.24], BRICK_WALL),
      ...box([-0.382, -0.352, 0.232], [0.382, 0.342, 0.262], m.stone),
      ...box([-0.365, -0.335, 0.26], [0.365, 0.325, 0.495], CREAM_STUCCO),

      // Half-timbered corner posts, eaves beam, and rear decorative Tudor X-bracing
      ...[-1, 1].flatMap((sx) =>
        [-1, 1].flatMap((sy) => [
          ...box(
            [sx * 0.355 - 0.03, sy * 0.325 - 0.03, 0.068],
            [sx * 0.355 + 0.03, sy * 0.325 + 0.03, 0.505],
            TIMBER_DARK,
          ),
        ]),
      ),
      ...box([-0.385, -0.355, 0.465], [0.385, 0.345, 0.505], TIMBER_DARK),
      // Rear wall half-timbering & copper rain downspout
      ...box([-0.022, -0.348, 0.255], [0.022, -0.33, 0.49], TIMBER_DARK),
      ...beam([-0.34, -0.342, 0.265], [-0.02, -0.342, 0.475], 0.022, TIMBER_DARK),
      ...beam([0.34, -0.342, 0.265], [0.02, -0.342, 0.475], 0.022, TIMBER_DARK),
      ...cylinder(-0.372, -0.335, 0.068, 0.49, 0.016, 0.016, 6, COPPER),

      // Frosted clerestory side windows with shutters
      ...sideWashhouseWindow(-1),
      ...sideWashhouseWindow(1),
    ];

    // Recessed dual entry alcoves (front +Y face): stone surrounds, paneled blue & green doors,
    // frosted fanlight transoms, brass push-plates & handles, and twin porch lanterns.
    for (const [idx, x] of ([-0.175, 0.175] as const).entries()) {
      const doorColor = idx === 0 ? m.blue : m.green;
      out.push(
        // Projecting brick/stone door surround frame & deep dark shadow recess
        ...box([x - 0.135, 0.322, 0.068], [x + 0.135, 0.362, 0.415], m.stone),
        ...box([x - 0.108, 0.342, 0.072], [x + 0.108, 0.368, 0.39], m.dark),
        // Paneled wooden washhouse door set inside the recess
        ...box([x - 0.098, 0.358, 0.074], [x + 0.098, 0.376, 0.375], doorColor),
        // Raised lower timber kick-panel & decorative trim molding
        ...box([x - 0.078, 0.374, 0.095], [x + 0.078, 0.384, 0.205], m.white),
        // Frosted upper transom window pane
        ...box([x - 0.066, 0.374, 0.245], [x + 0.066, 0.386, 0.342], PALE_GLASS),
        ...box([x - 0.008, 0.382, 0.242], [x + 0.008, 0.39, 0.345], m.white),
        // Brass push-plate & door handle
        ...box([x + 0.048, 0.376, 0.18], [x + 0.078, 0.394, 0.235], BRASS),
      );
    }

    // Center timber pilaster between the two entries + cantilevered entry porch hood on curved brackets
    out.push(
      ...box([-0.032, 0.325, 0.068], [0.032, 0.38, 0.465], TIMBER_DARK),
      // Sloped shingled entry porch canopy sheltering both doorways
      ...quad(
        [
          [-0.35, 0.34, 0.47],
          [0.35, 0.34, 0.47],
          [0.36, 0.465, 0.405],
          [-0.36, 0.465, 0.405],
        ],
        SHINGLE_ROOF,
      ),
      ...box([-0.365, 0.445, 0.39], [0.365, 0.472, 0.415], TIMBER_DARK),
      // Three diagonal timber brackets supporting the porch hood
      ...[-0.32, 0, 0.32].flatMap((bx) =>
        beam([bx, 0.345, 0.31], [bx, 0.445, 0.405], 0.026, TIMBER_DARK),
      ),
      // Twin glowing brass porch sconce lanterns flanking the entries
      ...[-0.325, 0.325].flatMap((lx) => [
        ...box([lx - 0.015, 0.34, 0.345], [lx + 0.015, 0.39, 0.362], IRON),
        ...cylinder(lx, 0.388, 0.355, 0.402, 0.02, 0.024, 6, lanternMat),
        ...cylinder(lx, 0.388, 0.402, 0.422, 0.03, 0.008, 6, IRON),
      ]),
    );

    // Steep pitched shingled roof with overhanging eaves, bargeboards, and half-timbered gables
    const eaveX = 0.445;
    const eaveY = 0.405;
    const eaveZ = 0.485;
    const ridgeZ = 0.815;
    for (const side of [-1, 1]) {
      out.push(
        ...quad(
          [
            [side * eaveX, -eaveY, eaveZ],
            [side * eaveX, eaveY, eaveZ],
            [0, eaveY, ridgeZ],
            [0, -eaveY, ridgeZ],
          ],
          SHINGLE_ROOF,
        ),
        ...beam(
          [side * eaveX, -eaveY, eaveZ - 0.006],
          [side * eaveX, eaveY, eaveZ - 0.006],
          0.03,
          TIMBER_DARK,
        ),
      );
      for (const ry of [-eaveY, -0.14, 0.14, eaveY]) {
        out.push(
          ...beam(
            [side * eaveX, ry, eaveZ],
            [0, ry, ridgeZ],
            Math.abs(ry) > 0.3 ? 0.034 : 0.02,
            TIMBER_DARK,
          ),
        );
      }
    }
    // Gable wall triangles & half-timbered gable trusses
    for (const ySign of [-1, 1]) {
      const gy = ySign * 0.335;
      out.push(
        ...polygon(
          [
            [-0.365, gy, 0.495],
            [0.365, gy, 0.495],
            [0, gy, 0.785],
          ],
          CREAM_STUCCO,
        ),
        ...beam([0, ySign * 0.345, 0.495], [0, ySign * 0.345, 0.785], 0.024, TIMBER_DARK),
        ...beam([-0.18, ySign * 0.345, 0.495], [0, ySign * 0.345, 0.65], 0.02, TIMBER_DARK),
        ...beam([0.18, ySign * 0.345, 0.495], [0, ySign * 0.345, 0.65], 0.02, TIMBER_DARK),
      );
    }
    out.push(...beam([0, -eaveY - 0.01, ridgeZ], [0, eaveY + 0.01, ridgeZ], 0.038, m.stone));

    // Framed restroom signage plaque mounted cleanly on the front gable above the porch
    out.push(
      ...box([-0.195, 0.365, 0.505], [0.195, 0.398, 0.62], m.blue),
      ...box([-0.182, 0.396, 0.518], [0.182, 0.406, 0.606], m.white),
      // Stylized dual restroom silhouettes + glowing divider bar
      ...box([-0.125, 0.404, 0.532], [-0.072, 0.418, 0.594], m.blue),
      ...box([0.072, 0.404, 0.532], [0.125, 0.418, 0.594], m.green),
      ...box([-0.018, 0.404, 0.53], [0.018, 0.42, 0.596], lanternMat),
    );

    // Charming central louvered ridge ventilation cupola with mini hipped cap & brass finial!
    const cz0 = 0.76;
    const cz1 = 0.895;
    out.push(
      ...box([-0.105, -0.105, cz0], [0.105, 0.105, cz0 + 0.035], TIMBER_DARK),
      ...box([-0.088, -0.088, cz0 + 0.035], [0.088, 0.088, cz1], CREAM_STUCCO),
      // Dark louvered vent slats on all 4 cupola faces
      ...box([-0.094, -0.058, cz0 + 0.052], [0.094, 0.058, cz1 - 0.018], m.dark),
      ...box([-0.058, -0.094, cz0 + 0.052], [0.058, 0.094, cz1 - 0.018], m.dark),
      // Mini pitched pyramid copper/slate cupola cap & brass weathervane finial
      ...(() => {
        const capBase: Vec3[] = [
          [-0.12, -0.12, cz1],
          [0.12, -0.12, cz1],
          [0.12, 0.12, cz1],
          [-0.12, 0.12, cz1],
        ];
        const apex: Vec3 = [0, 0, cz1 + 0.095];
        const cap: Mesh = [];
        for (let i = 0; i < 4; i++) {
          const j = (i + 1) % 4;
          cap.push(...polygon([capBase[i]!, capBase[j]!, apex], m.blue));
        }
        return cap;
      })(),
      ...cylinder(0, 0, cz1 + 0.088, cz1 + 0.155, 0.012, 0.005, 6, BRASS),
      ...ellipsoid([0, 0, cz1 + 0.16], [0.022, 0.022, 0.022], WARM_GLOW, 6),
    );

    // Brick corner chimney stack with stepped stone cap
    out.push(
      ...box([0.19, -0.24, 0.56], [0.285, -0.14, 0.8], BRICK_WALL),
      ...box([0.175, -0.255, 0.8], [0.3, -0.125, 0.835], m.stone),
      ...cylinder(0.237, -0.19, 0.835, 0.875, 0.024, 0.02, 6, m.brick),
    );

    return out;
  },
};
