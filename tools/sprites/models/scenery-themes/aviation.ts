import { beam, box, cylinder, loft, material, polygon, quad, rotateX } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import { edge, ellipsoid, line, turn } from './landmark-mesh';

type Rgb = readonly [number, number, number];

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

// ============================================================================
// Rich 24-bit Vintage Aerodrome Materials (Doped Canvas, Riveted Alloy, Mahogany)
// ============================================================================

const tarmacApron = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, y]) => {
    const gx = Math.floor((x + 4) * 2.5);
    const gy = Math.floor((y + 4) * 2.5);
    const fx = (x + 4) * 2.5 - gx;
    const fy = (y + 4) * 2.5 - gy;
    const joint = fx < 0.045 || fy < 0.045 ? -22 : 0;
    const slabVar = (hash2(gx, gy, 307) - 0.5) * 14;
    const aggregate = (hash2(Math.floor(x * 52), Math.floor(y * 52), 311) - 0.5) * 20;
    const d = joint + slabVar + aggregate;
    return [clampByte(118 + d), clampByte(119 + d), clampByte(116 + d)];
  },
});

const concreteCurb = material(ramp('paving'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const grit = (hash2(Math.floor(x * 46), Math.floor(y * 46 + z * 34), 313) - 0.5) * 20;
    const seam = Math.abs(((x + y + 4) * 3) % 1) < 0.05 ? -18 : 0;
    const d = grit + seam;
    return [clampByte(142 + d), clampByte(139 + d), clampByte(130 + d)];
  },
});

const rivetedCobalt = material(ramp('blue'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const panel =
      Math.abs((z * 5.5) % 1) < 0.055 || Math.abs(((x + y + 4) * 4) % 1) < 0.045 ? -20 : 0;
    const rivet =
      Math.abs(((z * 5.5) % 1) - 0.14) < 0.05 && Math.abs(((x + y + 4) * 14) % 1) < 0.16 ? 14 : 0;
    const brush = (hash2(Math.floor((x + y) * 44), Math.floor(z * 28), 317) - 0.5) * 12;
    const d = panel + rivet + brush;
    return [clampByte(54 + d * 0.7), clampByte(88 + d * 0.85), clampByte(138 + d)];
  },
});

const corrugatedBlue = material(ramp('blue'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const flute = Math.sin((y * 54 + x * 54) * 1.1) * 18;
    const purlin = Math.abs((z * 4) % 1) < 0.06 ? -18 : 0;
    const wear = (hash2(Math.floor(y * 36), Math.floor(z * 36), 331) - 0.5) * 12;
    const d = flute + purlin + wear;
    return [clampByte(56 + d * 0.7), clampByte(90 + d * 0.85), clampByte(136 + d)];
  },
});

const vintageCrimson = material(ramp('red'), {
  finish: 'metal',
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    const panel = Math.abs(((x + y + 4) * 5) % 1) < 0.05 ? -18 : 0;
    const brush = (hash2(Math.floor(x * 46), Math.floor(y * 46 + z * 34), 337) - 0.5) * 12;
    const d = panel + brush;
    return [clampByte(176 + d), clampByte(50 + d * 0.6), clampByte(46 + d * 0.5)];
  },
});

const dopedCanvas = material(ramp('animal-ivory'), {
  finish: 'wood',
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    // Stretched vintage linen wing fabric with stitched rib ridges & subtle weave
    const rib = Math.sin((x + 4) * 38) * 11;
    const weave = (hash2(Math.floor(x * 54), Math.floor(y * 54 + z * 36), 347) - 0.5) * 10;
    const d = rib + weave;
    return [clampByte(206 + d), clampByte(194 + d * 0.96), clampByte(164 + d * 0.88)];
  },
});

const brushedAluminum = material(ramp('steel'), {
  finish: 'metal',
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    const swirl =
      Math.sin(x * 42 + y * 36) * 8 +
      (hash2(Math.floor((x + y) * 52), Math.floor(z * 32), 349) - 0.5) * 12;
    const seam = Math.abs((z * 6) % 1) < 0.05 ? -18 : 0;
    const d = swirl + seam;
    return [clampByte(168 + d), clampByte(174 + d), clampByte(180 + d)];
  },
});

const darkSteel = material(ramp('animal-slate'), {
  finish: 'metal',
  levelBias: -1,
  rgbShader: ([x, y, z]) => {
    const n = (hash2(Math.floor(x * 48), Math.floor(y * 48 + z * 38), 353) - 0.5) * 14;
    return [clampByte(56 + n), clampByte(62 + n), clampByte(70 + n)];
  },
});

const burnishedBrass = material(ramp('animal-gold'), {
  finish: 'metal',
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    const rib = Math.sin((x + 4) * 28) * 10;
    const patina = (hash2(Math.floor(x * 42), Math.floor(y * 42 + z * 36), 359) - 0.5) * 18;
    const d = rib + patina;
    return [clampByte(192 + d), clampByte(152 + d * 0.88), clampByte(74 + d * 0.65)];
  },
});

const mahoganyWood = material(ramp('wood'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    // Laminated aircraft propeller mahogany-walnut layers
    const lam = Math.sin((y * 48 + z * 48) * 1.1) * 14;
    const grain = (hash2(Math.floor(x * 44), Math.floor((y + z) * 44), 367) - 0.5) * 14;
    const d = lam + grain;
    return [clampByte(116 + d), clampByte(64 + d * 0.8), clampByte(38 + d * 0.65)];
  },
});

const deckTimber = material(ramp('timber'), {
  finish: 'wood',
  rgbShader: ([x, y]) => {
    const plank = Math.floor((y + 2) * 16);
    const frac = (y + 2) * 16 - plank;
    const seam = frac < 0.09 ? -24 : 0;
    const tone = (hash2(plank, Math.floor(x * 3), 373) - 0.5) * 18;
    const d = seam + tone;
    return [clampByte(138 + d), clampByte(106 + d * 0.9), clampByte(72 + d * 0.78)];
  },
});

const cockpitGlass = material(ramp('signal'), {
  finish: 'glass',
  rgbShader: ([x, y, z], normal) => {
    const sky = Math.max(0, Math.min(1, 0.35 + normal[2] * 0.4 + z * 0.15));
    const glint = Math.sin((x - y) * 24 + z * 14) * 12;
    const base = mixRgb([44, 102, 114], [122, 188, 198], sky);
    return [clampByte(base[0] + glint), clampByte(base[1] + glint), clampByte(base[2] + glint)];
  },
});

const treadRubber = material(ramp('asphalt'), {
  finish: 'masonry',
  rgbShader: ([, y, z]) => {
    const tread = Math.sin(y * 55 + z * 55) * 8;
    return [clampByte(42 + tread), clampByte(44 + tread), clampByte(48 + tread)];
  },
});

const beaconAmberGlow = material(ramp('yellow'), {
  fixedLevel: 4,
  selfLitRgb: true,
  rgbShader: ([, , z], normal) => {
    const lens = Math.sin(z * 68) * 16;
    const hot = Math.max(0, normal[2] * 0.3 + 0.6);
    const base = mixRgb([214, 146, 36], [254, 232, 132], Math.min(1, hot));
    return [clampByte(base[0] + lens), clampByte(base[1] + lens), clampByte(base[2] + lens * 0.6)];
  },
});

const beaconRedGlow = material(ramp('red'), {
  fixedLevel: 4,
  selfLitRgb: true,
  rgbShader: (_p, normal) => {
    const hot = Math.max(0, normal[2] * 0.35 + 0.6);
    const base = mixRgb([186, 36, 32], [252, 116, 94], Math.min(1, hot));
    return [clampByte(base[0]), clampByte(base[1]), clampByte(base[2])];
  },
});

/** Weathered tarmac display apron with chamfered concrete curb & amber runway edge lines. */
function airfieldPad(cx: number, cy: number, rx: number, ry: number): Mesh {
  return [
    ...box([cx - rx, cy - ry, 0], [cx + rx, cy + ry, 0.085], concreteCurb),
    ...box(
      [cx - rx * 0.94, cy - ry * 0.94, 0.085],
      [cx + rx * 0.94, cy + ry * 0.94, 0.16],
      tarmacApron,
    ),
    // Subtle amber taxiway perimeter marking strips along front & rear edges
    ...box(
      [cx - rx * 0.84, cy + ry * 0.8, 0.158],
      [cx + rx * 0.84, cy + ry * 0.86, 0.168],
      burnishedBrass,
    ),
    ...box(
      [cx - rx * 0.84, cy - ry * 0.86, 0.158],
      [cx + rx * 0.84, cy - ry * 0.8, 0.168],
      burnishedBrass,
    ),
  ];
}

/** 3D sculpted cambered airfoil wing slab with rounded tips & leading-edge trim. */
function airfoilWing(
  cx: number,
  yFront: number,
  yBack: number,
  z: number,
  halfSpan: number,
  thickness: number,
  skinMat: Material,
  leadMat: Material,
): Mesh {
  const depth = yBack - yFront;
  const profile = (x: number, taper: number): Vec3[] => {
    const yf = yFront + depth * (1 - taper) * 0.15;
    const yb = yBack - depth * (1 - taper) * 0.15;
    const ym1 = yf + (yb - yf) * 0.28;
    const ym2 = yf + (yb - yf) * 0.68;
    const th = thickness * taper;
    return [
      [x, yf, z + th * 0.22],
      [x, ym1, z + th],
      [x, ym2, z + th * 0.72],
      [x, yb, z + th * 0.1],
      [x, ym2, z],
      [x, ym1, z],
      [x, yf, z + th * 0.22],
    ];
  };
  const stations: readonly [number, number][] = [
    [-halfSpan, 0.45],
    [-halfSpan * 0.92, 0.94],
    [-halfSpan * 0.35, 1.0],
    [halfSpan * 0.35, 1.0],
    [halfSpan * 0.92, 0.94],
    [halfSpan, 0.45],
  ];
  const out: Mesh = [];
  for (let i = 0; i + 1 < stations.length; i++) {
    const a = profile(cx + stations[i]![0], stations[i]![1]);
    const b = profile(cx + stations[i + 1]![0], stations[i + 1]![1]);
    out.push(...loft(a, b, skinMat));
  }
  // Cap wingtips & add painted leading edge strip
  out.push(
    ...polygon(profile(cx - halfSpan, 0.45).slice(0, 6), leadMat),
    ...polygon(
      profile(cx + halfSpan, 0.45)
        .slice(0, 6)
        .reverse(),
      leadMat,
    ),
    ...box(
      [cx - halfSpan * 0.92, yFront - 0.005, z + thickness * 0.15],
      [cx + halfSpan * 0.92, yFront + depth * 0.16, z + thickness * 0.92],
      leadMat,
    ),
  );
  return out;
}

// ============================================================================
// 1. STARLING WINDSOCK (1x1, h=3)
// ============================================================================
function windsock(): Mesh {
  const rings: Vec3[][] = Array.from({ length: 8 }, (_, i) => {
    const t = i / 7;
    const radius = 0.14 - t * 0.088;
    const sag = t * t * 0.19 + Math.sin(t * Math.PI * 2.5) * 0.012;
    return Array.from({ length: 14 }, (_, j) => {
      const a = (j / 14) * Math.PI * 2;
      return [-0.12 + t * 0.56, radius * Math.cos(a), 1.07 - sag + radius * Math.sin(a)];
    });
  });
  return [
    ...turn(
      -0.3,
      0,
      [
        [0, 0.175, concreteCurb],
        [0.095, 0.13, tarmacApron],
        [0.18, 0.072, rivetedCobalt],
        [0.24, 0.055, brushedAluminum],
        [1.15, 0.032, dopedCanvas],
        [1.22, 0.046, burnishedBrass],
      ],
      14,
    ),
    // Swivel bracket & spreader hoop
    ...line(
      [
        [-0.3, 0, 1.12],
        [-0.12, -0.1, 1.08],
        [-0.12, 0.1, 1.08],
        [-0.3, 0, 1.12],
      ],
      0.02,
      darkSteel,
    ),
    ...rings
      .slice(1)
      .flatMap((ring, i) =>
        ring.flatMap((point, j) =>
          quad(
            [rings[i]![j]!, point, ring[(j + 1) % 14]!, rings[i]![(j + 1) % 14]!],
            i % 2 ? dopedCanvas : vintageCrimson,
          ),
        ),
      ),
  ];
}

// ============================================================================
// 2. AERODROME GUARDRAIL (edgeWall, h=2)
// ============================================================================
function guardrail(): Mesh {
  return [
    ...edge(-0.48, 0.48, 0, 0.09, concreteCurb),
    ...edge(-0.48, 0.48, 0.24, 0.35, rivetedCobalt),
    ...edge(-0.48, 0.48, 0.65, 0.79, rivetedCobalt),
    ...[-0.42, 0, 0.42].flatMap((y) => [
      ...box([0.34, y - 0.058, 0], [0.485, y + 0.058, 0.16], concreteCurb),
      ...box([0.375, y - 0.036, 0.14], [0.46, y + 0.036, 0.94], brushedAluminum),
      ...box([0.415, y - 0.052, 0.71], [0.478, y + 0.052, 0.785], darkSteel),
      ...box([0.455, y - 0.024, 0.84], [0.475, y + 0.024, 0.91], burnishedBrass),
    ]),
  ];
}

// ============================================================================
// 3. AERODROME HANGAR ROOF (roof, h=2)
// ============================================================================
function hangarRoof(): Mesh {
  const section = (y: number, dz: number): Vec3[] =>
    Array.from({ length: 15 }, (_, i) => {
      const a = (i * Math.PI) / 14;
      return [-0.46 * Math.cos(a), y, 0.1 + Math.sin(a) * 0.64 + dz];
    });
  return [
    ...loft(section(-0.475, 0), section(0.475, 0), corrugatedBlue),
    // Skylight glass clerestory band running along the crown
    ...loft(section(-0.34, 0.014).slice(5, 10), section(0.34, 0.014).slice(5, 10), cockpitGlass),
    // Riveted curved steel arch ribs
    ...Array.from({ length: 11 }, (_, i) =>
      line(section(-0.46 + i * 0.092, 0.015), 0.024, i % 3 === 0 ? brushedAluminum : darkSteel),
    ).flat(),
    // Eaves drainage gutters
    ...[-0.46, 0.46].flatMap((x) => [
      ...beam([x, -0.475, 0.095], [x, 0.475, 0.095], 0.042, brushedAluminum),
      ...beam([x, -0.475, 0.125], [x, 0.475, 0.125], 0.022, burnishedBrass),
    ]),
  ];
}

// ============================================================================
// 4. GLIDER RIG (2x1, h=3)
// ============================================================================
function glider(): Mesh {
  return [
    ...airfieldPad(0.5, 0, 0.94, 0.44),
    // Tubular steel display cradle with cross-tie
    ...[-0.04, 0.93].flatMap((x) =>
      line(
        [
          [x, -0.24, 0.16],
          [x, 0, 0.7],
          [x, 0.24, 0.16],
        ],
        0.064,
        rivetedCobalt,
      ),
    ),
    ...beam([-0.04, 0, 0.44], [0.93, 0, 0.44], 0.036, brushedAluminum),
    // Sleek 18-segment doped-canvas fuselage & glazed teardrop canopy
    ...ellipsoid([0.52, 0, 0.74], [0.72, 0.092, 0.098], dopedCanvas, 18),
    ...ellipsoid([-0.06, 0, 0.805], [0.185, 0.064, 0.068], cockpitGlass, 14),
    ...beam([-0.14, 0, 0.855], [0.06, 0, 0.85], 0.018, brushedAluminum),
    // 3D swept airfoil wings with cobalt leading edges & wingtip skids
    ...[-1, 1].flatMap((s) => [
      ...quad(
        [
          [0.22, 0, 0.77],
          [0.54, s * 0.46, 0.93],
          [0.68, s * 0.44, 0.945],
          [0.56, 0, 0.815],
        ],
        dopedCanvas,
      ),
      ...quad(
        [
          [0.22, 0, 0.74],
          [0.54, s * 0.46, 0.91],
          [0.68, s * 0.44, 0.925],
          [0.56, 0, 0.785],
        ],
        dopedCanvas,
      ),
      ...beam([0.22, 0, 0.77], [0.54, s * 0.455, 0.932], 0.034, rivetedCobalt),
      ...beam([0.54, s * 0.455, 0.93], [0.68, s * 0.44, 0.945], 0.026, vintageCrimson),
      ...polygon(
        [
          [0.98, 0, 0.755],
          [1.28, s * 0.27, 0.795],
          [1.34, 0, 0.795],
        ],
        rivetedCobalt,
      ),
    ]),
    // Sculpted vertical tailfin with rudder stripe
    ...box([1.14, -0.016, 0.78], [1.34, 0.016, 1.07], dopedCanvas),
    ...polygon(
      [
        [0.98, 0, 0.78],
        [1.22, 0, 1.11],
        [1.37, 0, 1.08],
        [1.34, 0, 0.8],
      ],
      vintageCrimson,
    ),
  ];
}

// ============================================================================
// 5. SCULPTED LAMINATED MAHOGANY PROPELLER HELPER
// ============================================================================
function propeller(x: number, y: number, z: number, radius: number, blades = 3): Mesh {
  const angles = Array.from({ length: blades }, (_, i) => -0.4 + (i * Math.PI * 2) / blades);
  return [
    ...angles.flatMap((a) => {
      const pt = (r: number, t: number, dx = 0): Vec3 => [
        x + dx,
        y + (Math.cos(a) * r - Math.sin(a) * t) * radius,
        z + (Math.sin(a) * r + Math.cos(a) * t) * radius,
      ];
      return [
        // Thick sculpted laminated mahogany blade
        ...polygon(
          [
            pt(0, 0, -0.014),
            pt(0.54, -0.135, -0.01),
            pt(0.92, -0.092, -0.004),
            pt(1, 0.042, 0),
            pt(0.62, 0.175, 0.01),
          ],
          mahoganyWood,
        ),
        ...polygon(
          [
            pt(0, 0, 0.014),
            pt(0.54, -0.135, 0.01),
            pt(0.92, -0.092, 0.004),
            pt(1, 0.042, 0),
            pt(0.62, 0.175, -0.01),
          ],
          mahoganyWood,
        ),
        // Gleaming brass protective tip sheath
        ...polygon(
          [
            pt(0.8, -0.102, -0.006),
            pt(0.92, -0.092, -0.004),
            pt(1, 0.042, 0),
            pt(0.8, 0.106, 0.006),
          ],
          burnishedBrass,
        ),
        ...beam(pt(0.1, 0, 0), pt(0.9, 0.02, 0), 0.022, mahoganyWood),
      ];
    }),
    // Engine-turned aluminum spinner cone & brass hub bolt ring
    ...ellipsoid(
      [x - 0.018, y, z],
      [radius * 0.3, radius * 0.2, radius * 0.2],
      brushedAluminum,
      12,
    ),
    ...ellipsoid(
      [x - 0.005, y, z],
      [radius * 0.15, radius * 0.22, radius * 0.22],
      burnishedBrass,
      12,
    ),
  ];
}

// ============================================================================
// 6. COPPER SWIFT BIPLANE (3x2, h=6)
// ============================================================================
function biplane(): Mesh {
  const wing = (z: number, ends: number): Mesh => [
    ...airfoilWing(0.72, 0.33, 0.79, z, ends, 0.068, dopedCanvas, vintageCrimson),
    // Stitched rib tape accents
    ...Array.from({ length: 12 }, (_, i) => {
      const x = 0.72 - ends * 0.88 + ((i + 0.5) * ends * 1.76) / 12;
      return beam([x, 0.4, z + 0.066], [x, 0.77, z + 0.05], 0.011, burnishedBrass);
    }).flat(),
    // Concentric vintage aviation roundels (cobalt outer, cream mid, crimson bullseye!)
    ...[-1, 1].flatMap((s) => [
      ...ellipsoid(
        [0.72 + s * ends * 0.67, 0.56, z + 0.064],
        [0.135, 0.125, 0.012],
        rivetedCobalt,
        14,
      ),
      ...ellipsoid(
        [0.72 + s * ends * 0.67, 0.56, z + 0.07],
        [0.088, 0.082, 0.011],
        dopedCanvas,
        12,
      ),
      ...ellipsoid(
        [0.72 + s * ends * 0.67, 0.56, z + 0.075],
        [0.044, 0.042, 0.01],
        vintageCrimson,
        10,
      ),
    ]),
  ];

  const plane: Mesh = [
    // Smooth 20-segment lacquered crimson fuselage + brushed aluminum engine cowling
    ...ellipsoid([0.72, 0.66, 1.18], [0.195, 0.76, 0.175], vintageCrimson, 20),
    ...ellipsoid([0.72, 0.055, 1.185], [0.192, 0.17, 0.17], brushedAluminum, 16),
    // Exposed radial engine cylinder heads + brass exhaust pipes
    ...Array.from({ length: 7 }, (_, i) => {
      const a = (i / 7) * Math.PI * 2;
      return beam(
        [0.72, 0.04, 1.185],
        [0.72 + Math.cos(a) * 0.21, 0.04, 1.185 + Math.sin(a) * 0.195],
        0.044,
        darkSteel,
      );
    }).flat(),
    ...[-1, 1].flatMap((s) =>
      beam([0.72 + s * 0.185, 0.12, 1.15], [0.72 + s * 0.195, 0.52, 1.13], 0.024, burnishedBrass),
    ),
    // Open leather-coamed cockpit + glazed windscreen + leather headrest fairing
    ...ellipsoid([0.72, 0.48, 1.31], [0.105, 0.15, 0.055], darkSteel, 12),
    ...ellipsoid([0.72, 0.48, 1.325], [0.12, 0.165, 0.032], mahoganyWood, 12),
    ...ellipsoid([0.72, 0.66, 1.34], [0.068, 0.11, 0.052], mahoganyWood, 10),
    ...quad(
      [
        [0.64, 0.35, 1.34],
        [0.8, 0.35, 1.34],
        [0.78, 0.42, 1.43],
        [0.66, 0.42, 1.43],
      ],
      cockpitGlass,
    ),
    // Upper & lower cambered airfoil wings + wingtip navigation lamps
    ...wing(1.04, 0.98),
    ...wing(1.62, 1.13),
    ...ellipsoid([0.72 - 1.11, 0.44, 1.67], [0.036, 0.036, 0.036], beaconRedGlow, 8),
    ...ellipsoid([0.72 + 1.11, 0.44, 1.67], [0.036, 0.036, 0.036], cockpitGlass, 8),
    // Mahogany interplane struts + crossed rigging wires + cabane struts
    ...[-1, 1].flatMap((s) => [
      ...[0.4, 0.74].flatMap((y) => [
        ...beam([0.72 + s * 0.78, y + 0.02, 1.1], [0.72 + s * 0.85, y, 1.62], 0.038, mahoganyWood),
        ...beam([0.72 + s * 0.82, y, 1.62], [0.72 + s * 0.32, y + 0.045, 1.1], 0.012, darkSteel),
        ...beam([0.72 + s * 0.32, y + 0.045, 1.62], [0.72 + s * 0.82, y, 1.1], 0.012, darkSteel),
      ]),
      ...beam([0.72 + s * 0.14, 0.44, 1.29], [0.72 + s * 0.22, 0.44, 1.62], 0.024, darkSteel),
      ...beam([0.72 + s * 0.14, 0.68, 1.28], [0.72 + s * 0.22, 0.68, 1.62], 0.024, darkSteel),
    ]),
    // Sculpted tailplane & vertical rudder fin with stripe trim
    ...box([0.32, 1.1, 1.18], [1.12, 1.35, 1.23], vintageCrimson),
    ...box([0.34, 1.29, 1.185], [1.1, 1.355, 1.235], dopedCanvas),
    ...box([0.705, 1.06, 1.22], [0.735, 1.37, 1.54], vintageCrimson),
    ...polygon(
      [
        [0.72, 1.0, 1.23],
        [0.72, 1.23, 1.58],
        [0.72, 1.37, 1.55],
        [0.72, 1.37, 1.23],
      ],
      vintageCrimson,
    ),
    // Sculpted laminated mahogany propeller + polished spinner at nose (-y)
    ...beam([0.72, -0.12, 0.96], [0.72, -0.12, 1.41], 0.052, mahoganyWood),
    ...beam([0.72, -0.12, 0.96], [0.72, -0.12, 1.03], 0.056, burnishedBrass),
    ...beam([0.72, -0.12, 1.34], [0.72, -0.12, 1.41], 0.056, burnishedBrass),
    ...ellipsoid([0.72, -0.13, 1.19], [0.082, 0.068, 0.075], brushedAluminum, 12),
    // Undercarriage V-struts, axle & treaded rubber wheels with brass hubcaps
    ...beam([0.46, 0.29, 0.885], [0.98, 0.29, 0.885], 0.026, darkSteel),
    ...[-1, 1].flatMap((s) => [
      ...beam([0.72 + s * 0.1, 0.35, 1.09], [0.72 + s * 0.25, 0.29, 0.89], 0.03, brushedAluminum),
      ...beam([0.72 + s * 0.1, 0.22, 1.09], [0.72 + s * 0.25, 0.29, 0.89], 0.026, darkSteel),
      ...ellipsoid([0.72 + s * 0.25, 0.29, 0.88], [0.058, 0.112, 0.115], treadRubber, 14),
      ...ellipsoid([0.72 + s * 0.265, 0.29, 0.88], [0.035, 0.062, 0.064], burnishedBrass, 10),
    ]),
  ];

  return [
    ...airfieldPad(1, 0.5, 1.45, 0.94),
    // Painted runway centerline dashes on the tarmac apron
    ...[-0.1, 0.6, 1.3, 2.0].flatMap((x) =>
      box([x - 0.14, 0.45, 0.158], [x + 0.14, 0.55, 0.168], dopedCanvas),
    ),
    // Aerodynamic brushed-steel monument pylon + bolted base collar
    ...cylinder(1.12, 0.72, 0.15, 0.25, 0.18, 0.14, 12, darkSteel),
    ...beam([1.12, 0.72, 0.16], [0.73, 0.64, 1.07], 0.115, brushedAluminum),
    ...rotateX(plane, -0.11, 0.64, 1.19),
  ];
}

// ============================================================================
// 7. STARLING FLIGHT TOWER (1x2, h=7)
// ============================================================================
function tower(): Mesh {
  const y = 0.47;
  return [
    ...airfieldPad(0, 0.5, 0.455, 0.94),
    // Smooth 16-segment Art Deco banded tower shaft & flared observation deck
    ...turn(
      0,
      y,
      [
        [0.16, 0.315, darkSteel],
        [0.24, 0.3, rivetedCobalt],
        [0.42, 0.265, dopedCanvas],
        [0.64, 0.228, rivetedCobalt],
        [0.88, 0.198, dopedCanvas],
        [1.13, 0.188, rivetedCobalt],
        [1.26, 0.235, brushedAluminum],
        [1.42, 0.37, brushedAluminum],
        [1.49, 0.42, darkSteel],
        [1.54, 0.39, rivetedCobalt],
        [1.86, 0.395, cockpitGlass],
        [1.92, 0.445, dopedCanvas],
        [2.05, 0.31, rivetedCobalt],
        [2.1, 0.16, burnishedBrass],
      ],
      16,
    ),
    // Exterior cantilevered catwalk handrail around the control cab
    ...Array.from({ length: 12 }, (_, i) => {
      const a0 = (i / 12) * Math.PI * 2;
      const a1 = ((i + 1) / 12) * Math.PI * 2;
      return [
        ...beam(
          [0.42 * Math.cos(a0), y + 0.42 * Math.sin(a0), 1.48],
          [0.42 * Math.cos(a0), y + 0.42 * Math.sin(a0), 1.66],
          0.018,
          darkSteel,
        ),
        ...beam(
          [0.42 * Math.cos(a0), y + 0.42 * Math.sin(a0), 1.66],
          [0.42 * Math.cos(a1), y + 0.42 * Math.sin(a1), 1.66],
          0.02,
          brushedAluminum,
        ),
      ];
    }).flat(),
    // Angled mullion ribs on the control-cab windows
    ...Array.from({ length: 12 }, (_, i) => {
      const a = (i / 12) * Math.PI * 2;
      return beam(
        [0.398 * Math.cos(a), y + 0.398 * Math.sin(a), 1.52],
        [0.402 * Math.cos(a), y + 0.402 * Math.sin(a), 1.88],
        0.022,
        brushedAluminum,
      );
    }).flat(),
    // Roof radar cross-bar, comms mast & glowing red warning beacon
    ...cylinder(0, y, 2.04, 2.42, 0.026, 0.016, 10, brushedAluminum),
    ...beam([-0.28, y, 2.24], [0.28, y, 2.24], 0.028, darkSteel),
    ...box([-0.29, y - 0.04, 2.2], [-0.25, y + 0.04, 2.28], burnishedBrass),
    ...box([0.25, y - 0.04, 2.2], [0.29, y + 0.04, 2.28], burnishedBrass),
    ...ellipsoid([0, y, 2.43], [0.052, 0.052, 0.058], beaconRedGlow, 10),
    // Art Deco steel entrance portico at base (+y)
    ...box([-0.14, 0.72, 0.16], [0.14, 0.87, 0.47], rivetedCobalt),
    ...box([-0.16, 0.85, 0.44], [0.16, 0.92, 0.5], brushedAluminum),
    ...box([-0.08, 0.865, 0.17], [0.08, 0.885, 0.41], darkSteel),
  ];
}

// ============================================================================
// 8. BRASS FINCH AIRSHIP MAST (2x1, h=6)
// ============================================================================
function airship(): Mesh {
  return [
    ...airfieldPad(0.5, 0, 0.94, 0.41),
    // Tapered riveted lattice mooring mast with intermediate decks & cross-bracing
    ...[-1, 1].flatMap((s) =>
      [-1, 1].flatMap((t) =>
        beam(
          [0.93 + s * 0.21, t * 0.21, 0.16],
          [0.97 + s * 0.06, t * 0.055, 1.62],
          0.04,
          rivetedCobalt,
        ),
      ),
    ),
    ...[0.36, 0.69, 1.02, 1.35].flatMap((z, i) => {
      const w = 0.19 - i * 0.037;
      return [
        ...line(
          [
            [0.95 - w, -w, z],
            [0.95 + w, -w, z],
            [0.95 + w, w, z],
            [0.95 - w, w, z],
            [0.95 - w, -w, z],
          ],
          0.026,
          brushedAluminum,
        ),
        ...beam([0.95 - w, w, z], [0.95 + w, w * 0.77, z + 0.27], 0.024, burnishedBrass),
        ...beam([0.95 + w, -w, z], [0.95 - w, -w * 0.77, z + 0.27], 0.024, burnishedBrass),
      ];
    }),
    // Mooring turret collar at mast apex
    ...cylinder(0.97, 0, 1.52, 1.62, 0.12, 0.09, 12, darkSteel),
    // Smooth 24-segment ribbed burnished-brass & doped-gold Zeppelin envelope!
    ...ellipsoid([0.42, 0, 1.56], [0.85, 0.3, 0.34], burnishedBrass, 24),
    // Nose cone & circumferential stiffening rings
    ...ellipsoid([1.22, 0, 1.56], [0.08, 0.11, 0.12], brushedAluminum, 12),
    ...[-0.16, 0.02, 0.22, 0.42, 0.62, 0.82, 1.02].flatMap((x) => {
      const f = Math.sqrt(Math.max(0.04, 1 - ((x - 0.42) / 0.85) ** 2));
      return line(
        Array.from({ length: 17 }, (_, i) => {
          const a = (i / 16) * Math.PI * 2;
          return [x, Math.cos(a) * f * 0.304, 1.56 + Math.sin(a) * f * 0.348];
        }),
        0.016,
        brushedAluminum,
      );
    }),
    // Suspended underslung Art Deco passenger gondola with illuminated panoramic windows
    ...box([0.24, -0.115, 1.09], [0.76, 0.115, 1.28], rivetedCobalt),
    ...box([0.26, -0.12, 1.07], [0.74, 0.12, 1.11], burnishedBrass),
    ...[0.33, 0.47, 0.61].flatMap((x) => [
      ...box([x - 0.045, 0.112, 1.165], [x + 0.045, 0.128, 1.24], cockpitGlass),
      ...box([x - 0.045, -0.128, 1.165], [x + 0.045, -0.112, 1.24], cockpitGlass),
    ]),
    // Twin side engine pods
    ...[-0.17, 0.17].flatMap((ey) => [
      ...beam([0.5, 0, 1.2], [0.5, ey, 1.17], 0.022, darkSteel),
      ...ellipsoid([0.5, ey, 1.17], [0.09, 0.04, 0.04], brushedAluminum, 10),
    ]),
    // Cruciform dorsal, ventral & horizontal tail stabilizer fins!
    ...polygon(
      [
        [-0.31, 0, 1.59],
        [-0.44, 0, 1.9],
        [-0.18, 0, 1.87],
        [0.02, 0, 1.59],
      ],
      rivetedCobalt,
    ),
    ...polygon(
      [
        [-0.31, 0, 1.52],
        [-0.4, 0, 1.28],
        [-0.18, 0, 1.32],
        [-0.02, 0, 1.52],
      ],
      vintageCrimson,
    ),
    ...[-1, 1].flatMap((s) =>
      polygon(
        [
          [-0.31, 0, 1.56],
          [-0.41, s * 0.34, 1.56],
          [-0.18, s * 0.3, 1.56],
          [0.0, 0, 1.56],
        ],
        rivetedCobalt,
      ),
    ),
  ];
}

// ============================================================================
// 9. CORRUGATED STARLING WALL (edgeWall, h=3)
// ============================================================================
function hangarWall(): Mesh {
  return [
    ...edge(-0.48, 0.48, 0, 0.12, concreteCurb),
    ...edge(-0.48, 0.48, 0.1, 0.94, corrugatedBlue),
    // Vertical structural steel pilasters & horizontal girts
    ...[-0.44, 0, 0.44].flatMap((y) =>
      box([0.445, y - 0.026, 0.1], [0.486, y + 0.026, 0.93], brushedAluminum),
    ),
    // Upper clerestory workshop glass windows
    ...[-0.22, 0.22].flatMap((y) => [
      ...box([0.455, y - 0.14, 0.65], [0.485, y + 0.14, 0.83], darkSteel),
      ...box([0.465, y - 0.12, 0.67], [0.488, y + 0.12, 0.81], cockpitGlass),
    ]),
    ...edge(-0.48, 0.48, 0.86, 0.95, darkSteel),
    ...[-0.4, -0.2, 0, 0.2, 0.4].flatMap((y) =>
      ellipsoid([0.476, y, 0.905], [0.016, 0.018, 0.024], burnishedBrass, 8),
    ),
  ];
}

// ============================================================================
// 10. CLOUDWATCH OBSERVATION DECK (2x1, h=3)
// ============================================================================
function deck(): Mesh {
  return [
    ...airfieldPad(0.5, 0, 0.94, 0.43),
    // Riveted structural columns with diagonal cross-bracing
    ...[0.04, 0.48, 0.92, 1.32].flatMap((x) =>
      [-0.26, 0.26].flatMap((y) => [
        ...cylinder(x, y, 0.15, 0.23, 0.055, 0.048, 8, darkSteel),
        ...beam([x, y, 0.17], [x + 0.03, y, 0.7], 0.056, rivetedCobalt),
      ]),
    ),
    ...beam([0.04, 0.26, 0.24], [0.48, 0.26, 0.66], 0.024, brushedAluminum),
    ...beam([0.48, 0.26, 0.24], [0.92, 0.26, 0.66], 0.024, brushedAluminum),
    // Steel deck frame + warm timber-planked upper viewing floor!
    ...box([-0.08, -0.38, 0.65], [1.38, 0.38, 0.74], darkSteel),
    ...box([-0.06, -0.35, 0.74], [1.36, 0.35, 0.785], deckTimber),
    // Steel staircase with stair stringers & handrails
    ...Array.from({ length: 7 }, (_, i) =>
      box(
        [-0.42 + i * 0.088, -0.24, 0.14 + i * 0.088],
        [-0.28 + i * 0.088, 0.24, 0.14 + i * 0.088 + 0.052],
        i % 2 ? brushedAluminum : tarmacApron,
      ),
    ).flat(),
    ...[-0.25, 0.25].flatMap((y) => beam([-0.4, y, 0.42], [-0.04, y, 1.05], 0.026, rivetedCobalt)),
    // Perimeter safety railings
    ...[-0.36, 0.36].flatMap((y) => [
      ...beam([-0.05, y, 1.06], [1.37, y, 1.06], 0.038, rivetedCobalt),
      ...beam([-0.05, y, 0.91], [1.37, y, 0.91], 0.02, brushedAluminum),
      ...[-0.02, 0.32, 0.68, 1.02, 1.35].flatMap((x) =>
        beam([x, y, 0.75], [x, y, 1.06], 0.032, dopedCanvas),
      ),
    ]),
    ...beam([1.35, -0.36, 1.06], [1.35, 0.36, 1.06], 0.038, rivetedCobalt),
    // Mounted vintage brass sightseeing binoculars on front deck rail!
    ...cylinder(1.16, 0.24, 0.78, 1.12, 0.026, 0.02, 8, darkSteel),
    ...beam([1.12, 0.24, 1.14], [1.26, 0.28, 1.18], 0.048, burnishedBrass),
  ];
}

// ============================================================================
// 11. STARLING TAILFIN SIGN (1x1, h=3)
// ============================================================================
function tailfin(): Mesh {
  return [
    ...airfieldPad(0, 0, 0.4, 0.33),
    ...box([-0.36, -0.095, 0.15], [0.41, 0.095, 0.31], rivetedCobalt),
    // Thick 3D sculpted crimson vertical stabilizer tailfin (not paper-thin!)
    ...loft(
      [
        [-0.36, -0.036, 0.28],
        [0.09, -0.022, 1.24],
        [0.4, -0.022, 1.24],
        [0.32, -0.036, 0.28],
        [-0.36, -0.036, 0.28],
      ],
      [
        [-0.36, 0.036, 0.28],
        [0.09, 0.022, 1.24],
        [0.4, 0.022, 1.24],
        [0.32, 0.036, 0.28],
        [-0.36, 0.036, 0.28],
      ],
      vintageCrimson,
    ),
    ...polygon(
      [
        [-0.36, 0.036, 0.28],
        [0.09, 0.022, 1.24],
        [0.4, 0.022, 1.24],
        [0.32, 0.036, 0.28],
      ],
      vintageCrimson,
    ),
    ...polygon(
      [
        [-0.36, -0.036, 0.28],
        [0.32, -0.036, 0.28],
        [0.4, -0.022, 1.24],
        [0.09, -0.022, 1.24],
      ],
      vintageCrimson,
    ),
    // Riveted brushed aluminum fuselage name band & brass chevron wing emblem
    ...box([-0.3, -0.095, 0.44], [0.35, 0.095, 0.7], rivetedCobalt),
    ...box([-0.27, -0.1, 0.47], [0.32, 0.1, 0.67], brushedAluminum),
    ...[-1, 1].flatMap((s) =>
      line(
        [
          [0.06, s * 0.035, 1.18],
          [0.16, s * 0.035, 0.92],
          [0.33, s * 0.035, 0.87],
        ],
        0.038,
        burnishedBrass,
      ),
    ),
    ...ellipsoid([0.24, 0, 1.26], [0.038, 0.032, 0.032], beaconRedGlow, 8),
  ];
}

export const AVIATION_MODELS: Readonly<Record<string, () => Mesh>> = {
  'starling-aerodrome-small': windsock,
  'starling-aerodrome-large': glider,
  'starling-aerodrome-wall': guardrail,
  'starling-aerodrome-roof': hangarRoof,
  'starling-aerodrome-biplane': biplane,
  'starling-aerodrome-tower': tower,
  'starling-aerodrome-airship': airship,
  'starling-aerodrome-propeller': () => [
    ...airfieldPad(0, 0, 0.42, 0.42),
    ...box([-0.1, -0.1, 0.15], [0.15, 0.1, 0.73], rivetedCobalt),
    ...box([-0.11, -0.075, 0.3], [-0.09, 0.075, 0.48], burnishedBrass),
    ...propeller(-0.11, 0, 0.76, 0.43, 3),
  ],
  'starling-aerodrome-hangar-wall': hangarWall,
  'starling-aerodrome-beacon': () => [
    ...turn(
      0,
      0,
      [
        [0, 0.37, concreteCurb],
        [0.09, 0.31, vintageCrimson],
        [0.16, 0.255, dopedCanvas],
        [0.22, 0.22, vintageCrimson],
        [0.26, 0.21, darkSteel],
      ],
      16,
    ),
    // Luminous Fresnel runway beacon with octagonal steel cage & brass dome
    ...cylinder(0, 0, 0.26, 0.56, 0.165, 0.155, 16, beaconAmberGlow),
    ...Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * Math.PI * 2;
      return beam(
        [Math.cos(a) * 0.172, Math.sin(a) * 0.172, 0.26],
        [Math.cos(a) * 0.165, Math.sin(a) * 0.165, 0.57],
        0.022,
        darkSteel,
      );
    }).flat(),
    ...turn(
      0,
      0,
      [
        [0.56, 0.205, darkSteel],
        [0.64, 0.12, burnishedBrass],
        [0.7, 0.025, burnishedBrass],
      ],
      14,
    ),
  ],
  'starling-aerodrome-deck': deck,
  'starling-aerodrome-tailfin': tailfin,
};
