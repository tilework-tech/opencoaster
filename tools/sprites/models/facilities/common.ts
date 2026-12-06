import { beam, box, cylinder, material, PHYSICAL_Z, polygon, quad } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { PALETTE, ramp } from '../../palette';

export type FacilityModel = {
  key: string;
  frames: number;
  build: (frame: number) => Mesh;
};

export const facilityMaterials = {
  wood: material(ramp('wood'), { finish: 'wood' }),
  timber: material(ramp('timber'), { finish: 'wood' }),
  red: material(ramp('red')),
  orange: material(ramp('orange')),
  yellow: material(ramp('yellow'), { finish: 'metal' }),
  green: material(ramp('green')),
  blue: material(ramp('blue')),
  purple: material(ramp('purple')),
  pink: material(ramp('pink')),
  white: material(ramp('white')),
  stone: material(ramp('stone'), { finish: 'masonry' }),
  brick: material(ramp('brick'), { finish: 'masonry' }),
  steel: material(ramp('steel'), { finish: 'metal' }),
  glass: material(ramp('glass'), { finish: 'glass' }),
  dark: material(ramp('gloom')),
  lamp: material(ramp('yellow'), { fixedLevel: 4 }),
};

const m = facilityMaterials;

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

/** Extract a representative grounded mid-tone RGB from any facility ramp. */
function rampMidRgb(mat: Material): readonly [number, number, number] {
  const idx = mat.ramp[Math.min(mat.ramp.length - 1, 2)] ?? mat.ramp[0]!;
  return PALETTE[idx]!;
}

/**
 * Architectural horizontal timber clapboard siding (or coursed brick/stone masonry when
 * `mat.finish === 'masonry'`), rendered in crisp 24-bit model-space micro-detail so stalls read
 * like handcrafted architectural miniatures at both 1x and >= 2.2x close-up zoom.
 */
function texturedWallMaterial(mat: Material): Material {
  const base = rampMidRgb(mat);
  if (mat.finish === 'masonry') {
    return material(mat.ramp, {
      finish: 'masonry',
      rgbShader: ([x, y, z]) => {
        const course = (z / PHYSICAL_Z) * 18;
        const row = Math.floor(course);
        const fz = course - row;
        const along = (x + y) * 7.5 + (row & 1) * 0.5;
        const col = Math.floor(along);
        const fx = along - col;
        const mortar = fz < 0.15 || fx < 0.1;
        const blockVar = (hash2(col, row, 23) - 0.5) * 28;
        const warmShift = (hash2(col, row, 67) - 0.5) * 14;
        if (mortar) {
          return [
            clampByte(base[0] * 0.62 - 6),
            clampByte(base[1] * 0.65 - 4),
            clampByte(base[2] * 0.72 + 4),
          ];
        }
        const lip = fz > 0.84 ? 14 : fz < 0.24 ? -10 : 0;
        return [
          clampByte(base[0] + blockVar + warmShift + lip),
          clampByte(base[1] + blockVar * 0.92 + lip),
          clampByte(base[2] + blockVar * 0.8 - warmShift * 0.5 + lip * 0.8),
        ];
      },
    });
  }
  return material(mat.ramp, {
    finish: 'wood',
    rgbShader: ([x, y, z]) => {
      // Crisp overlapping horizontal painted timber clapboards with plank shadow grooves & wood grain.
      const board = (z / PHYSICAL_Z) * 18;
      const row = Math.floor(board);
      const frac = board - row;
      const grain = (hash2(Math.floor((x + y) * 28), Math.floor(board * 4), 41) - 0.5) * 14;
      const plankVar = (hash2(row, Math.floor((x + y) * 2.5), 17) - 0.5) * 16;
      const lapShadow = frac < 0.17 ? -34 : frac < 0.3 ? -8 : frac > 0.82 ? 16 : 0;
      const d = grain + plankVar + lapShadow;
      return [clampByte(base[0] + d), clampByte(base[1] + d * 0.96), clampByte(base[2] + d * 0.9)];
    },
  });
}

/** Woven canvas awning fabric with subtle concave drape-fold shading & crisp cloth weave. */
function wovenAwningMaterial(mat: Material): Material {
  const base = rampMidRgb(mat);
  return material(mat.ramp, {
    rgbShader: ([x, y, z]) => {
      // Concave drape-fold across each 0.10-wide stripe panel + fine canvas weave.
      const stripePos = ((x + 0.4) * 10) % 1;
      const s = stripePos < 0 ? stripePos + 1 : stripePos;
      const fold = Math.sin(s * Math.PI) * 16 - 8;
      const seam = s < 0.08 || s > 0.92 ? -22 : 0;
      const weave = (hash2(Math.floor(x * 54), Math.floor((y + z) * 54), 53) - 0.5) * 10;
      const d = fold + seam + weave;
      return [clampByte(base[0] + d), clampByte(base[1] + d * 0.96), clampByte(base[2] + d * 0.92)];
    },
  });
}

/** Overlapping shingled/tiled roof material with crisp course shadow lines & subtle tile variation. */
function shingledRoofMaterial(mat: Material): Material {
  const base = rampMidRgb(mat);
  return material(mat.ramp, {
    finish: 'masonry',
    rgbShader: ([x, y, z]) => {
      const course = (z / PHYSICAL_Z) * 19;
      const row = Math.floor(course);
      const fz = course - row;
      const across = (y + x) * 9.5 + (row & 1) * 0.5;
      const col = Math.floor(across);
      const fx = across - col;
      const seam = fz < 0.16 || fx < 0.11;
      const tileVar = (hash2(col, row, 79) - 0.5) * 26;
      const d = seam ? -34 : (fz > 0.8 ? 14 : 0) + tileVar;
      return [clampByte(base[0] + d), clampByte(base[1] + d * 0.95), clampByte(base[2] + d * 0.88)];
    },
  });
}

const SHOP_GLASS = material(ramp('glass'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    // Deep recessed dark shop interior window with subtle diagonal sky-glint reflection.
    const diag = ((x + y) * 5.5 + (z / PHYSICAL_Z) * 4.5) % 1;
    const p = diag < 0 ? diag + 1 : diag;
    const glint = p > 0.2 && p < 0.34 ? 1 : p > 0.38 && p < 0.44 ? 0.5 : 0;
    const depthGrad = Math.max(0, Math.min(1, (z / PHYSICAL_Z - 0.24) * 5));
    const r = 24 + depthGrad * 18 + glint * 62;
    const g = 36 + depthGrad * 24 + glint * 76;
    const b = 56 + depthGrad * 32 + glint * 92;
    return [clampByte(r), clampByte(g), clampByte(b)];
  },
});

const BRASS_TRIM = material(ramp('yellow'), { finish: 'metal', levelBias: 0 });
const WARM_BULB = material(ramp('yellow'), { fixedLevel: 4 });

/** The serving face is +Y. Leave the upper front open so the counter has real architectural depth. */
export function counterBooth(wall: Material, trim: Material, frame: number): Mesh {
  const siding = texturedWallMaterial(wall);
  const darkTrim = material(trim.ramp, { finish: trim.finish ?? 'wood', levelBias: -0.3 });
  const warmCounter = material(ramp('timber'), { finish: 'wood', levelBias: 0.1 });
  const mesh: Mesh = [
    // Two-step dressed stone foundation plinth with beveled curb
    ...box([-0.415, -0.375, 0], [0.415, 0.395, 0.032], m.stone),
    ...box([-0.385, -0.345, 0.032], [0.385, 0.365, 0.056], m.stone),
    // Lower clapboard/brick counter skirt + wainscot baseboard & chair-rail molding
    ...box([-0.355, -0.325, 0.056], [0.355, 0.315, 0.2], siding),
    ...box([-0.366, -0.336, 0.054], [0.366, 0.326, 0.082], darkTrim),
    ...box([-0.365, -0.335, 0.182], [0.365, 0.325, 0.205], trim),
    // Deep shadowed serving booth interior back wall
    ...box([-0.34, -0.32, 0.2], [0.34, -0.22, 0.395], m.dark),
    // Clapboard/brick side walls framing the open serving counter
    ...box([-0.355, -0.325, 0.2], [-0.265, 0.315, 0.405], siding),
    ...box([0.265, -0.325, 0.2], [0.355, 0.315, 0.405], siding),
    // Recessed front decorative wainscot frame panels under the serving counter
    ...box([-0.26, 0.312, 0.09], [-0.03, 0.326, 0.172], darkTrim),
    ...box([0.03, 0.312, 0.09], [0.26, 0.326, 0.172], darkTrim),
    ...box([-0.24, 0.324, 0.102], [-0.05, 0.332, 0.16], siding),
    ...box([0.05, 0.324, 0.102], [0.24, 0.332, 0.16], siding),
    // Moulded projecting cornice fascia & roof deck slab
    ...box([-0.38, -0.35, 0.39], [0.38, 0.365, 0.415], darkTrim),
    ...box([-0.395, -0.365, 0.415], [0.395, 0.38, 0.445], trim),
    // Warm overhanging hardwood serving counter shelf with brass front lip & corbel brackets
    ...box([-0.375, 0.18, 0.188], [0.375, 0.395, 0.225], warmCounter),
    ...box([-0.378, 0.388, 0.196], [0.378, 0.402, 0.218], BRASS_TRIM),
    ...beam([-0.24, 0.32, 0.14], [-0.24, 0.38, 0.19], 0.022, darkTrim),
    ...beam([0.24, 0.32, 0.14], [0.24, 0.38, 0.19], 0.022, darkTrim),
    // Backlit framed menu board inside the recessed serving booth
    ...box([-0.255, -0.218, 0.26], [0.165, -0.198, 0.37], trim),
    ...box([-0.238, -0.204, 0.274], [0.148, -0.194, 0.356], m.dark),
    // Vintage cash register & counter tray props on the serving ledge
    ...box([0.165, 0.265, 0.225], [0.255, 0.345, 0.272], m.steel),
    ...box([0.18, 0.29, 0.272], [0.24, 0.33, 0.295], BRASS_TRIM),
    ...box([-0.22, 0.285, 0.225], [-0.12, 0.345, 0.245], m.white),
  ];

  // Crisp timber/trim corner pilasters on all four corners with base plinths & capitals
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const px = sx * 0.348;
      const py = sy * 0.312;
      mesh.push(
        ...box([px - 0.028, py - 0.028, 0.056], [px + 0.028, py + 0.028, 0.395], trim),
        ...box([px - 0.034, py - 0.034, 0.056], [px + 0.034, py + 0.034, 0.092], darkTrim),
        ...box([px - 0.034, py - 0.034, 0.368], [px + 0.034, py + 0.034, 0.398], darkTrim),
      );
    }
  }

  // Hanging glowing brass-framed front sconce lanterns on the two front corner pilasters
  for (const x of [-0.348, 0.348]) {
    mesh.push(
      ...box([x - 0.018, 0.335, 0.352], [x + 0.018, 0.375, 0.368], m.steel),
      ...box(
        [x - 0.024, 0.348, 0.296],
        [x + 0.024, 0.382, 0.352],
        frame % 4 === 0 ? WARM_BULB : m.white,
      ),
      ...box([x - 0.028, 0.344, 0.288], [x + 0.028, 0.386, 0.298], BRASS_TRIM),
    );
  }

  // Illuminated menu board items inside the booth
  for (let i = 0; i < 4; i++) {
    const x = -0.215 + i * 0.092;
    mesh.push(...box([x, -0.197, 0.288], [x + 0.06, -0.19, 0.342], i % 2 ? m.white : m.lamp));
  }

  // Recessed side shopfront windows with sills, lintels, dark glass panes & crisp cross-muntins (+)
  for (const side of [-1, 1]) {
    const x = side * 0.358;
    const xOut = side * 0.374;
    const x0 = Math.min(x, xOut);
    const x1 = Math.max(x, xOut);
    mesh.push(
      // Projecting window sill & upper cornice lintel
      ...box([x0 - 0.006, -0.205, 0.222], [x1 + 0.006, 0.125, 0.246], trim),
      ...box([x0 - 0.006, -0.205, 0.352], [x1 + 0.006, 0.125, 0.376], darkTrim),
      // Outer window frame & recessed dark glazed pane
      ...box([x0, -0.185, 0.246], [x1, 0.105, 0.354], trim),
      ...box([x0 - 0.002, -0.155, 0.26], [x1 + 0.002, 0.075, 0.34], SHOP_GLASS),
      // Crisp cross-muntin glazing bars (+)
      ...box([x0 - 0.005, -0.05, 0.258], [x1 + 0.005, -0.03, 0.342], m.white),
      ...box([x0 - 0.005, -0.158, 0.294], [x1 + 0.005, 0.078, 0.31], m.white),
    );
  }
  return mesh;
}

/** Draped woven striped fabric awning with 3D fold shading, scalloped valance & iron eaves brackets. */
export function stripedCanopy(first: Material, second: Material): Mesh {
  const clothA = wovenAwningMaterial(first);
  const clothB = wovenAwningMaterial(second);
  const mesh: Mesh = [
    // Iron eaves brackets under the outer awning edge
    ...beam([-0.36, 0.32, 0.32], [-0.36, 0.46, 0.37], 0.018, m.steel),
    ...beam([0.36, 0.32, 0.32], [0.36, 0.46, 0.37], 0.018, m.steel),
    ...beam([-0.4, 0.47, 0.368], [0.4, 0.47, 0.368], 0.016, m.steel),
  ];
  for (let i = 0; i < 8; i++) {
    const x0 = -0.4 + i * 0.1;
    const x1 = x0 + 0.1;
    const xm = (x0 + x1) * 0.5;
    const fabric = i % 2 === 0 ? clothA : clothB;
    // Slight curved/ribbed awning drop mounted cleanly under the front cornice fascia
    mesh.push(
      ...quad(
        [
          [x0, 0.34, 0.422],
          [x1, 0.34, 0.422],
          [x1, 0.415, 0.4],
          [x0, 0.415, 0.4],
        ],
        fabric,
      ),
      ...quad(
        [
          [x0, 0.415, 0.4],
          [x1, 0.415, 0.4],
          [x1, 0.485, 0.366],
          [x0, 0.485, 0.366],
        ],
        fabric,
      ),
      // Hanging scalloped fabric valance flap
      ...polygon(
        [
          [x0, 0.485, 0.372],
          [x0 + 0.012, 0.485, 0.338],
          [xm, 0.485, 0.326],
          [x1 - 0.012, 0.485, 0.338],
          [x1, 0.485, 0.372],
        ],
        fabric,
      ),
    );
  }
  return mesh;
}

export function gabledRoof(
  width: number,
  depth: number,
  eave: number,
  ridge: number,
  roof: Material,
  trim: Material,
): Mesh {
  const shingled = shingledRoofMaterial(roof);
  const x = width / 2;
  const y = depth / 2;
  const peak = (end: number): Vec3 => [0, end, ridge];
  const mesh: Mesh = [
    // Crisp ridge cap beam along roof crest
    ...beam([0, -y - 0.015, ridge + 0.008], [0, y + 0.015, ridge + 0.008], 0.036, trim),
  ];
  for (const side of [-1, 1]) {
    const edge = (end: number): Vec3 => [x * side, end, eave];
    mesh.push(
      ...quad([edge(-y), edge(y), peak(y), peak(-y)], shingled),
      // Eaves fascia gutter beam
      ...beam([x * side, -y, eave - 0.006], [x * side, y, eave - 0.006], 0.026, trim),
    );
    for (const end of [-y, y]) mesh.push(...beam(edge(end), peak(end), 0.034, trim));
    for (let i = 1; i < 5; i++) {
      const t = i / 5;
      const seam = (end: number): Vec3 => [side * x * t, end, ridge + (eave - ridge) * t];
      mesh.push(...beam(seam(-y), seam(y), 0.015, trim));
    }
  }
  for (const end of [-y, y])
    mesh.push(...polygon([[-x, end, eave], [x, end, eave], peak(end)], trim));
  return mesh;
}

/** A rounded ornament made of a handful of latitude bands. */
export function oval(center: Vec3, radius: number, height: number, color: Material): Mesh {
  const [x, y, z] = center;
  const mesh: Mesh = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6 - 0.5) * Math.PI;
    const b = ((i + 1) / 6 - 0.5) * Math.PI;
    mesh.push(
      ...cylinder(
        x,
        y,
        z + height * Math.sin(a),
        z + height * Math.sin(b),
        radius * Math.cos(a),
        radius * Math.cos(b),
        12,
        color,
        { capTop: false },
      ),
    );
  }
  return mesh;
}

/** Flexible tube for curved food sculptures, piping, and steam. */
export function tubing(points: readonly Vec3[], width: number, color: Material): Mesh {
  return points.slice(1).flatMap((point, i) => beam(points[i], point, width, color));
}
