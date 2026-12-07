import { beam, box, cylinder, loft, material, polygon, quad } from '../../mesh';
import type { Material, Mesh, Triangle, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import type { ThemeMaterials } from './world-props';

export type WallPattern =
  | 'trellis'
  | 'balustrade'
  | 'blocks'
  | 'mullions'
  | 'pilings'
  | 'rivets'
  | 'guardrail'
  | 'lanterns'
  | 'snow'
  | 'logs'
  | 'pennants'
  | 'coral';

const edge = 0.43;

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

/** Procedural warm travertine / marble masonry shader with subtle vein & course variation. */
function travertineMaterial(
  baseRgb: readonly [number, number, number],
  rampName: string,
  levelBias = 0,
  seed = 11,
): Material {
  return material(ramp(rampName), {
    levelBias,
    finish: 'masonry',
    rgbShader: ([x, y, z]) => {
      const course = Math.floor(z * 14);
      const along = Math.floor((x + y) * 6 + (course & 1) * 0.5);
      const blockVar = (hash2(along, course, seed) - 0.5) * 16;
      const grain =
        (hash2(Math.floor(x * 36), Math.floor(y * 36) + Math.floor(z * 48), seed + 7) - 0.5) * 12;
      const inCourse = z * 14 - course;
      const seam = inCourse < 0.08 ? -18 : 0;
      return [
        clampByte(baseRgb[0] + blockVar + grain + seam),
        clampByte(baseRgb[1] + blockVar + grain + seam),
        clampByte(baseRgb[2] + blockVar * 0.85 + grain + seam),
      ];
    },
  });
}

/** Procedural rose-copper & terracotta Roman barrel roof tile shader. */
function roseCopperTileMaterial(seed = 23): Material {
  return material(ramp('brick'), {
    levelBias: 1,
    finish: 'masonry',
    rgbShader: ([x, y, z]) => {
      const rib = Math.sin(x * Math.PI * 14) * 0.5 + 0.5;
      const course = Math.floor((y + 0.5) * 8 + z * 4);
      const lap = (y + 0.5) * 8 - Math.floor((y + 0.5) * 8);
      const tileVar = (hash2(Math.floor((x + 0.5) * 10), course, seed) - 0.5) * 24;
      const grain = (hash2(Math.floor(x * 40), Math.floor(y * 40), seed + 5) - 0.5) * 10;
      const lapShadow = lap < 0.14 ? -22 : lap > 0.88 ? 12 : 0;
      const ribMod = (rib - 0.5) * 24;
      return [
        clampByte(224 + tileVar + ribMod + lapShadow + grain),
        clampByte(120 + tileVar * 0.72 + ribMod * 0.65 + lapShadow * 0.78 + grain * 0.7),
        clampByte(76 + tileVar * 0.55 + ribMod * 0.5 + lapShadow * 0.6 + grain * 0.6),
      ];
    },
  });
}

/** Procedural burnished rose-bronze / copper cornice & standing-seam trim shader. */
function copperTrimMaterial(seed = 31): Material {
  return material(ramp('orange'), {
    levelBias: 0,
    finish: 'metal',
    rgbShader: ([x, y, z]) => {
      const speck =
        (hash2(Math.floor(x * 32), Math.floor(y * 32) + Math.floor(z * 48), seed) - 0.5) * 16;
      const patina = hash2(Math.floor(x * 14), Math.floor(y * 14), seed + 19) > 0.86 ? 1 : 0;
      return [
        clampByte(206 + speck - patina * 36),
        clampByte(128 + speck * 0.8 + patina * 24),
        clampByte(78 + speck * 0.6 + patina * 22),
      ];
    },
  });
}

/** Procedural dressed ochre / amber slate shingle roof shader. */
function amberSlateMaterial(seed = 41): Material {
  return material(ramp('yellow'), {
    levelBias: 0,
    finish: 'masonry',
    rgbShader: ([x, y, z]) => {
      const course = Math.floor(z * 18);
      const col = Math.floor((x + 0.5) * 7 + (course & 1) * 0.5);
      const inCourse = z * 18 - course;
      const inCol = (x + 0.5) * 7 + (course & 1) * 0.5 - col;
      const joint = inCourse < 0.12 || inCol < 0.08 ? -26 : 0;
      const slateVar = (hash2(col, course, seed) - 0.5) * 28;
      const grain = (hash2(Math.floor(x * 36), Math.floor(y * 36), seed + 11) - 0.5) * 12;
      return [
        clampByte(226 + slateVar + joint + grain),
        clampByte(170 + slateVar * 0.82 + joint * 0.85 + grain * 0.8),
        clampByte(92 + slateVar * 0.55 + joint * 0.65 + grain * 0.6),
      ];
    },
  });
}

/** Procedural warm weathered sandstone / timber shader for quarry gable & trim. */
function sandstoneTimberMaterial(
  baseRgb: readonly [number, number, number],
  rampName: string,
  seed = 53,
): Material {
  return material(ramp(rampName), {
    finish: 'masonry',
    rgbShader: ([x, y, z]) => {
      const course = Math.floor(z * 12);
      const col = Math.floor((x + y) * 5 + (course & 1) * 0.5);
      const v = (hash2(col, course, seed) - 0.5) * 20;
      const g = (hash2(Math.floor(x * 32), Math.floor(y * 32), seed + 3) - 0.5) * 10;
      return [
        clampByte(baseRgb[0] + v + g),
        clampByte(baseRgb[1] + v * 0.85 + g * 0.85),
        clampByte(baseRgb[2] + v * 0.7 + g * 0.7),
      ];
    },
  });
}

function panel(y0: number, y1: number, z0: number, z1: number, material: Material): Mesh {
  return box([edge - 0.05, y0, z0], [0.498, y1, z1], material);
}

function uprights(positions: readonly number[], top: number, material: Material): Mesh {
  return positions.flatMap((y) => panel(y - 0.036, y + 0.036, 0, top, material));
}

function flutedColumn(cx: number, cy: number, z0: number, z1: number, r: number): Mesh {
  const marble = travertineMaterial([250, 242, 224], 'animal-ivory', 1, 13);
  const travertine = travertineMaterial([224, 208, 178], 'paving', 0, 17);
  const h = z1 - z0;
  const baseH = h * 0.09;
  const capH = h * 0.11;
  const shaft0 = z0 + baseH;
  const shaft1 = z1 - capH;
  const mesh: Mesh = [
    // Molded plinth & torus base
    ...box(
      [cx - r * 1.32, cy - r * 1.32, z0],
      [cx + r * 1.32, cy + r * 1.32, z0 + baseH * 0.62],
      travertine,
    ),
    ...cylinder(cx, cy, z0 + baseH * 0.55, shaft0, r * 1.24, r * 1.04, 10, marble),
    // Tapered Doric/Ionic column shaft
    ...cylinder(cx, cy, shaft0, shaft1, r * 1.02, r * 0.84, 10, marble),
    // Echinus & abacus capital receiving the architrave flush
    ...cylinder(cx, cy, shaft1, z1 - capH * 0.42, r * 0.86, r * 1.2, 10, travertine),
    ...box(
      [cx - r * 1.34, cy - r * 1.34, z1 - capH * 0.45],
      [cx + r * 1.34, cy + r * 1.34, z1],
      marble,
    ),
  ];
  // 8 crisp vertical flutes catching warm upper-left sunlight
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    mesh.push(
      ...beam(
        [cx + Math.cos(a) * r * 0.98, cy + Math.sin(a) * r * 0.98, shaft0 + 0.02],
        [cx + Math.cos(a) * r * 0.82, cy + Math.sin(a) * r * 0.82, shaft1 - 0.015],
        r * 0.16,
        travertine,
      ),
    );
  }
  return mesh;
}

/**
 * Hero Stackable Classical Pillar Wall (`sundial-court-wall`).
 * Full-height travertine plinth + sturdy corner pilasters + 3 fluted marble columns +
 * stepped marble architrave & copper-trimmed flat cornice cap at exact `z = 1.0`,
 * spanning `y ∈ [-0.50, +0.50]` so stacked stories and 90° corners fuse with zero gaps.
 */
export function classicalPillarWall(): Mesh {
  const marble = travertineMaterial([250, 242, 224], 'animal-ivory', 1, 13);
  const travertine = travertineMaterial([228, 212, 184], 'paving', 0, 17);
  const warmStone = travertineMaterial([208, 190, 160], 'paving', 0, 19);
  const bronze = copperTrimMaterial(31);
  const cx = 0.426;
  const mesh: Mesh = [
    // Continuous stepped travertine base plinth spanning full tile edge [-0.50..+0.50]
    ...box([0.34, -0.5, 0], [0.498, 0.5, 0.095], warmStone),
    ...box([0.352, -0.5, 0.092], [0.494, 0.5, 0.142], travertine),
    // Subtle recessed low dado sill between plinth and column bases
    ...box([0.376, -0.49, 0.138], [0.474, 0.49, 0.185], marble),
    // Corner square pilasters flush at y = ±0.50 so 90° corners & tile runs lock seamlessly
    ...[-0.455, 0.455].flatMap((py) => [
      ...box(
        [0.348, Math.max(-0.5, py - 0.052), 0.135],
        [0.496, Math.min(0.5, py + 0.052), 0.82],
        travertine,
      ),
      ...box(
        [0.342, Math.max(-0.5, py - 0.058), 0.76],
        [0.498, Math.min(0.5, py + 0.058), 0.835],
        marble,
      ),
    ]),
    // 3 sculpted fluted marble columns across the bay
    ...[-0.24, 0, 0.24].flatMap((cy) => flutedColumn(cx, cy, 0.14, 0.825, 0.055)),
    // Stepped Classical entablature: marble architrave + bronze frieze + flat top travertine cornice
    // Reaches exact z = 1.000 so story 2 plinth or Rose Copper Roof sits 100% flush on top!
    ...box([0.346, -0.5, 0.82], [0.496, 0.5, 0.905], marble),
    ...box([0.34, -0.5, 0.902], [0.498, 0.5, 0.948], bronze),
    ...box([0.336, -0.5, 0.946], [0.498, 0.5, 1.0], travertine),
  ];
  // Decorative dentil blocks along the outer frieze face
  for (let i = -4; i <= 4; i++) {
    const dy = i * 0.105;
    mesh.push(...box([0.486, dy - 0.024, 0.865], [0.498, dy + 0.024, 0.902], travertine));
  }
  return mesh;
}

/**
 * Hero Flush Classical Rose Copper Roof (`sundial-court-roof`).
 * Full-tile travertine cornice deck seated at exact `z = 0` (`x,y ∈ [-0.50, +0.50]`),
 * carved triangular marble pediments with gold medallion on both gable ends,
 * and corrugated terracotta-copper Roman barrel tiles with standing-seam ribs & bronze ridge.
 */
export function classicalCopperRoof(): Mesh {
  const marble = travertineMaterial([250, 242, 224], 'animal-ivory', 1, 21);
  const travertine = travertineMaterial([228, 212, 184], 'paving', 0, 23);
  const tiles = roseCopperTileMaterial(27);
  const copper = copperTrimMaterial(33);
  const gold = material(ramp('yellow'), { levelBias: 1, finish: 'metal' });

  const eaveZ = 0.095;
  const ridgeZ = 0.44;
  const hw = 0.498;
  const hl = 0.498;
  const panels = 8;
  const step = (hl * 2) / panels;

  const mesh: Mesh = [
    // Solid full-tile cornice soffit deck seated dead-flush at z = 0 onto wall entablature!
    ...box([-hw, -hl, 0], [hw, hl, 0.056], travertine),
    ...box([-hw, -hl, 0.054], [hw, hl, eaveZ], marble),
    // Copper gutter eaves along both long flanks
    ...box([-hw, -hl, eaveZ - 0.015], [-hw + 0.055, hl, eaveZ + 0.025], copper),
    ...box([hw - 0.055, -hl, eaveZ - 0.015], [hw, hl, eaveZ + 0.025], copper),
    // Copper ridge beam & finials
    ...beam([0, -hl, ridgeZ], [0, hl, ridgeZ], 0.046, copper),
  ];

  // Corrugated terracotta-copper roof slopes with crisp standing-seam ribs
  const section = (py: number, dz: number): Vec3[] => [
    [-hw, py, eaveZ + dz],
    [0, py, ridgeZ + dz],
    [hw, py, eaveZ + dz],
  ];
  for (let i = 0; i < panels; i++) {
    const py = -hl + step * i;
    mesh.push(...loft(section(py, 0), section(py + step * 0.96, 0.012), tiles));
    // Standing seam copper rib between tile bays
    const ribY = py + step * 0.97;
    const ribPts = section(ribY, 0.015);
    mesh.push(
      ...beam(ribPts[0]!, ribPts[1]!, 0.018, copper),
      ...beam(ribPts[1]!, ribPts[2]!, 0.018, copper),
    );
  }

  // Solid marble triangular tympanum pediments & raking cornices at both gable ends
  for (const side of [-1, 1]) {
    const gy = side * (hl - 0.01);
    const tri: Vec3[] = [
      [-hw + 0.02, gy, eaveZ - 0.01],
      [hw - 0.02, gy, eaveZ - 0.01],
      [0, gy, ridgeZ - 0.015],
    ];
    mesh.push(
      ...polygon(tri, travertine),
      // Molded raking cornice edges framing the pediment
      ...beam([-hw, gy, eaveZ], [0, gy, ridgeZ], 0.036, marble),
      ...beam([0, gy, ridgeZ], [hw, gy, eaveZ], 0.036, marble),
      ...beam([-hw, gy, eaveZ], [hw, gy, eaveZ], 0.032, marble),
      // Classical gold-bronze solar medallion in pediment center
      ...box([-0.065, gy - 0.012, eaveZ + 0.08], [0.065, gy + 0.012, eaveZ + 0.175], gold),
      // Ridge acroterion crest
      ...box([-0.036, gy - 0.016, ridgeZ - 0.01], [0.036, gy + 0.016, ridgeZ + 0.045], copper),
    );
  }

  return mesh;
}

/**
 * Flush Quarry Amber Slate Roof (`amber-quarry-roof`).
 * Solid dressed-sandstone cornice base & gable ends with stepped ochre-amber slate courses
 * and weathered timber ridge beam — zero hollow gaps, seated flush at `z = 0`.
 */
export function quarrySlateRoof(): Mesh {
  const stone = sandstoneTimberMaterial([224, 184, 122], 'paving', 61);
  const timber = sandstoneTimberMaterial([148, 98, 56], 'wood', 67);
  const slate = amberSlateMaterial(71);
  const hw = 0.498;
  const hl = 0.498;
  const eaveZ = 0.09;
  const ridgeZ = 0.43;

  const mesh: Mesh = [
    // Solid dressed sandstone eave cornice deck flush at z = 0
    ...box([-hw, -hl, 0], [hw, hl, 0.055], timber),
    ...box([-hw, -hl, 0.052], [hw, hl, eaveZ], stone),
    // Weathered timber ridge beam
    ...beam([0, -hl, ridgeZ], [0, hl, ridgeZ], 0.048, timber),
  ];

  // Stepped overlapping amber slate courses climbing both slopes
  const courses = 5;
  for (let c = 0; c < courses; c++) {
    const t0 = c / courses;
    const t1 = (c + 1) / courses;
    const z0 = eaveZ + t0 * (ridgeZ - eaveZ);
    const z1 = eaveZ + t1 * (ridgeZ - eaveZ);
    const xOut = hw * (1 - t0);
    const xIn = hw * (1 - t1);
    const stepLift = 0.014;
    // Left slope course (-x)
    mesh.push(
      ...quad(
        [
          [-xOut, -hl, z0],
          [-xIn, -hl, z1 + stepLift],
          [-xIn, hl, z1 + stepLift],
          [-xOut, hl, z0],
        ],
        slate,
      ),
      // Right slope course (+x)
      ...quad(
        [
          [xOut, hl, z0],
          [xIn, hl, z1 + stepLift],
          [xIn, -hl, z1 + stepLift],
          [xOut, -hl, z0],
        ],
        slate,
      ),
    );
  }

  // Solid sandstone gable triangles & heavy timber bargeboards at both ends
  for (const side of [-1, 1]) {
    const gy = side * (hl - 0.01);
    mesh.push(
      ...polygon(
        [
          [-hw + 0.015, gy, eaveZ - 0.01],
          [hw - 0.015, gy, eaveZ - 0.01],
          [0, gy, ridgeZ - 0.01],
        ],
        stone,
      ),
      ...beam([-hw, gy, eaveZ], [0, gy, ridgeZ], 0.036, timber),
      ...beam([0, gy, ridgeZ], [hw, gy, eaveZ], 0.036, timber),
    );
  }
  return mesh;
}

export function wall(pattern: WallPattern, { primary, accent, frame }: ThemeMaterials): Mesh {
  switch (pattern) {
    case 'trellis': {
      const sticks = [-0.48, -0.31, -0.13, 0.05, 0.23, 0.41];
      return [
        ...panel(-0.5, 0.5, 0, 0.1, frame),
        ...uprights([-0.464, 0.464], 1, frame),
        ...panel(-0.5, 0.5, 0.88, 1, frame),
        ...sticks.flatMap((start) => {
          const end = Math.min(start + 0.46, 0.48);
          const low = Math.max(0.08, 0.86 - ((end - start) / 0.46) * 0.78);
          return [
            ...beam([edge, start, low], [edge, end, 0.88], 0.032, primary),
            ...beam([edge, -start, low], [edge, -end, 0.88], 0.032, accent),
          ];
        }),
      ];
    }
    case 'balustrade':
      return classicalPillarWall();
    case 'blocks':
      return [
        ...box([edge - 0.035, -0.5, 0], [0.498, 0.5, 0.9], frame),
        ...Array.from({ length: 4 }, (_, row) =>
          Array.from({ length: 4 }, (_, col) => {
            const y0 = Math.max(-0.5, -0.6 + col * 0.27 + (row % 2) * 0.1);
            const y1 = Math.min(0.5, -0.34 + col * 0.27 + (row % 2) * 0.1);
            return panel(
              y0,
              y1,
              row * 0.22 + 0.015,
              row * 0.22 + 0.21,
              (col + row) % 3 ? primary : accent,
            );
          }).flat(),
        ).flat(),
        ...box([edge - 0.055, -0.5, 0.89], [0.498, 0.5, 1], frame),
      ];
    case 'mullions':
      return [
        ...panel(-0.5, 0.5, 0, 0.18, frame),
        ...panel(-0.48, 0.48, 0.16, 0.9, primary),
        ...uprights([-0.464, -0.22, 0, 0.22, 0.464], 1, frame),
        ...panel(-0.5, 0.5, 0.49, 0.54, frame),
        ...panel(-0.5, 0.5, 0.88, 1, accent),
      ];
    case 'pilings':
      return [
        ...panel(-0.5, 0.5, 0, 0.12, frame),
        ...[-0.44, -0.22, 0, 0.22, 0.44].flatMap((y) =>
          cylinder(edge, y, 0.08, 0.92, 0.072, 0.066, 6, frame),
        ),
        ...panel(-0.5, 0.5, 0.62, 0.74, accent),
        ...panel(-0.5, 0.5, 0.3, 0.42, primary),
        ...panel(-0.5, 0.5, 0.9, 1, frame),
      ];
    case 'rivets':
      return [
        ...panel(-0.5, 0.5, 0, 0.9, frame),
        ...uprights([-0.464, -0.16, 0.16, 0.464], 1, primary),
        ...[-0.32, 0, 0.32].flatMap((y) =>
          box([0.485, y - 0.022, 0.68], [0.498, y + 0.022, 0.76], accent),
        ),
        ...panel(-0.5, 0.5, 0.88, 1, primary),
      ];
    case 'guardrail':
      return [
        ...panel(-0.5, 0.5, 0, 0.12, frame),
        ...uprights([-0.464, 0, 0.464], 1, primary),
        ...panel(-0.5, 0.5, 0.68, 0.8, accent),
        ...panel(-0.5, 0.5, 0.38, 0.5, accent),
        ...panel(-0.5, 0.5, 0.88, 1, primary),
      ];
    case 'lanterns':
      return [
        ...panel(-0.5, 0.5, 0, 0.14, frame),
        ...uprights([-0.464, 0, 0.464], 1, primary),
        ...panel(-0.5, 0.5, 0.88, 1, frame),
        ...[-0.23, 0.23].flatMap((y) => [
          ...box([0.4, y - 0.11, 0.32], [0.485, y + 0.11, 0.72], frame),
          ...box([0.482, y - 0.075, 0.37], [0.498, y + 0.075, 0.67], accent),
        ]),
      ];
    case 'snow':
      return [
        ...panel(-0.5, 0.5, 0, 0.88, primary),
        ...panel(-0.5, 0.5, 0.17, 0.25, frame),
        ...panel(-0.5, 0.5, 0.46, 0.55, frame),
        ...panel(-0.5, 0.5, 0.86, 1, accent),
      ];
    case 'logs':
      return [
        ...panel(-0.5, 0.5, 0, 0.1, frame),
        ...[-0.45, 0.45].flatMap((y) => cylinder(edge, y, 0, 1, 0.068, 0.056, 6, frame)),
        ...beam([edge, -0.5, 0.28], [edge, 0.5, 0.34], 0.088, accent),
        ...beam([edge, -0.5, 0.64], [edge, 0.5, 0.58], 0.092, accent),
        ...panel(-0.5, 0.5, 0.9, 1, frame),
      ];
    case 'pennants':
      return [
        ...panel(-0.5, 0.5, 0, 0.2, accent),
        ...uprights([-0.464, 0.464], 1, accent),
        ...panel(-0.5, 0.5, 0.88, 1, frame),
        ...[-0.3, -0.1, 0.1, 0.3].flatMap<Triangle>((y, i) => {
          const x = 0.492;
          return [
            {
              v: [
                [x, y - 0.09, 0.88],
                [x, y + 0.09, 0.88],
                [x, y + 0.04, 0.44],
              ],
              material: i % 2 ? accent : primary,
            },
          ];
        }),
      ];
    case 'coral':
      return [
        ...panel(-0.5, 0.5, 0, 0.2, frame),
        ...[-0.44, -0.22, 0, 0.22, 0.44].flatMap((y) => [
          ...cylinder(edge - 0.01, y, 0.14, 0.92, 0.075, 0.045, 6, primary),
          ...cylinder(edge - 0.01, y - 0.02, 0.44, 0.58, 0.088, 0.065, 6, accent),
        ]),
        ...panel(-0.5, 0.5, 0.88, 1, frame),
      ];
  }
}

export type RoofProfile = readonly (readonly [across: number, elevation: number])[];

export function ribbedRoof(
  profile: RoofProfile,
  { primary, accent, frame }: ThemeMaterials,
  strips: number,
  alternating: boolean,
): Mesh {
  const minElev = Math.min(...profile.map(([, h]) => h));
  function section(x: number): Vec3[] {
    return profile.map(([y, height]) => [
      x,
      y * (0.498 / 0.46),
      Math.max(0.06, height - minElev + 0.06),
    ]);
  }
  return [
    ...box([-0.498, -0.498, 0], [0.498, 0.498, 0.08], frame),
    ...Array.from({ length: strips }, (_, i) => {
      const left = -0.498 + (i * 0.996) / strips;
      const right = -0.498 + ((i + 1) * 0.996) / strips;
      const cross = section(left + 0.004);
      return [
        ...loft(section(left), section(right), alternating && i % 2 ? accent : primary),
        ...cross.slice(1).flatMap((vertex, index) => beam(cross[index]!, vertex, 0.018, frame)),
      ];
    }).flat(),
  ];
}

export function crownRoof(
  { primary, accent, frame }: ThemeMaterials,
  shape: 'pagoda' | 'ridge',
): Mesh {
  const phase = { phase: Math.PI / 4 };
  return [
    ...box([-0.498, -0.498, 0], [0.498, 0.498, 0.08], frame),
    ...cylinder(0, 0, 0.06, 0.24, 0.7, 0.7, 4, frame, phase),
    ...cylinder(0, 0, 0.24, 0.5, 0.7, 0.36, 4, primary, phase),
    ...cylinder(0, 0, 0.5, 0.92, 0.36, 0.028, 4, shape === 'pagoda' ? frame : primary, phase),
    ...cylinder(0, 0, 0.85, 1.0, 0.11, 0.035, 8, accent),
  ];
}
