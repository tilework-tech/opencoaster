import {
  beam,
  box,
  cylinder,
  mapMesh,
  material,
  polygon,
  quad,
  rotateX,
  rotateY,
  rotateZ,
  translateMesh,
} from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import { botanicalFoliageMaterial, leafCluster } from '../botanical-trees';
import { edge, ellipsoid, line, square, turn } from './landmark-mesh';

type Rgb = readonly [number, number, number];

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

// ============================================================================
// Rich 24-bit Aerospace, Titanium, Ceramic-Tile & Plasma Materials
// ============================================================================

const brushedAlloy = material(ramp('steel'), {
  finish: 'metal',
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    const brush = (hash2(Math.floor((x + y) * 52), Math.floor(z * 18), 211) - 0.5) * 14;
    const seamZ = Math.abs((z * 4.5) % 1) < 0.06 ? -22 : 0;
    const seamXY = Math.abs(((x - y + 4) * 3.5) % 1) < 0.05 ? -16 : 0;
    const rivet =
      Math.abs(((z * 4.5) % 1) - 0.14) < 0.05 && Math.abs(((x + y + 4) * 12) % 1) < 0.14 ? -18 : 0;
    const d = brush + seamZ + seamXY + rivet;
    return [clampByte(158 + d), clampByte(166 + d), clampByte(176 + d * 1.05)];
  },
});

const darkTitanium = material(ramp('animal-slate'), {
  finish: 'metal',
  levelBias: -1,
  rgbShader: ([x, y, z]) => {
    const grain = (hash2(Math.floor(x * 46), Math.floor(y * 46 + z * 34), 223) - 0.5) * 14;
    const panel =
      Math.abs(((x + 4) * 4) % 1) < 0.05 ||
      Math.abs(((y + 4) * 4) % 1) < 0.05 ||
      Math.abs((z * 5) % 1) < 0.05
        ? -16
        : 0;
    const d = grain + panel;
    return [clampByte(68 + d), clampByte(75 + d), clampByte(88 + d)];
  },
});

const ceramicHull = material(ramp('white'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    // Subtle aerospace thermal-tile grid & satin off-white fuselage finish (never glaring plastic!)
    const ang = Math.atan2(y, x);
    const tileZ = Math.abs((z * 6.5) % 1) < 0.065 ? -18 : 0;
    const tileA = Math.abs(((ang + Math.PI) * 3.5) % 1) < 0.05 ? -12 : 0;
    const grain = (hash2(Math.floor(x * 44), Math.floor(y * 44 + z * 36), 227) - 0.5) * 10;
    const d = tileZ + tileA + grain;
    return [clampByte(198 + d), clampByte(200 + d), clampByte(204 + d)];
  },
});

const launchDeckPad = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, y]) => {
    const gx = Math.floor((x + 4) * 4);
    const gy = Math.floor((y + 4) * 4);
    const fx = (x + 4) * 4 - gx;
    const fy = (y + 4) * 4 - gy;
    const joint = fx < 0.06 || fy < 0.06 ? -20 : 0;
    const grit = (hash2(Math.floor(x * 48), Math.floor(y * 48), 229) - 0.5) * 18;
    const slabVar = (hash2(gx, gy, 233) - 0.5) * 12;
    const scorch = Math.hypot(x - 0.71, y - 0.7) < 0.48 ? -24 : 0;
    const d = joint + grit + slabVar + scorch;
    return [clampByte(106 + d), clampByte(110 + d), clampByte(116 + d)];
  },
});

const crimsonLivery = material(ramp('red'), {
  finish: 'metal',
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    const seam = Math.abs((z * 5.5) % 1) < 0.055 ? -20 : 0;
    const grain = (hash2(Math.floor(x * 42), Math.floor(y * 42 + z * 32), 239) - 0.5) * 12;
    const d = seam + grain;
    return [clampByte(188 + d), clampByte(56 + d * 0.6), clampByte(48 + d * 0.5)];
  },
});

const hazardChevron = material(ramp('yellow'), {
  finish: 'paint',
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    const stripe = Math.floor((x + y + z) * 14) & 1;
    return stripe === 0 ? [216, 174, 48] : [48, 52, 58];
  },
});

const safetyOrange = material(ramp('orange'), {
  finish: 'metal',
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    const rib = Math.sin(x * 46) * 8;
    const seam = Math.abs((z * 6) % 1) < 0.05 ? -16 : 0;
    const grain = (hash2(Math.floor(x * 42), Math.floor(y * 42), 241) - 0.5) * 12;
    const d = rib + seam + grain;
    return [clampByte(206 + d), clampByte(104 + d * 0.8), clampByte(42 + d * 0.5)];
  },
});

const goldFoil = material(ramp('yellow'), {
  finish: 'metal',
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    const crinkle =
      Math.sin(x * 38 + y * 29) * 14 +
      Math.cos(y * 42 - z * 34) * 10 +
      (hash2(Math.floor(x * 44), Math.floor(y * 44 + z * 44), 251) - 0.5) * 16;
    return [
      clampByte(198 + crinkle),
      clampByte(156 + crinkle * 0.85),
      clampByte(62 + crinkle * 0.6),
    ];
  },
});

const solarPanelMat = material(ramp('blue'), {
  finish: 'glass',
  rgbShader: ([x, y]) => {
    const cellX = Math.abs(((x + 4) * 18) % 1) < 0.1;
    const cellY = Math.abs(((y + 4) * 18) % 1) < 0.1;
    if (cellX || cellY) return [142, 168, 198];
    const sheen = Math.sin((x + y) * 16) * 10;
    return [clampByte(38 + sheen), clampByte(72 + sheen * 1.1), clampByte(132 + sheen * 1.2)];
  },
});

const obsGlass = material(ramp('glass'), {
  finish: 'glass',
  levelBias: 1,
  rgbShader: ([x, y, z], normal) => {
    const skyT = Math.max(0, Math.min(1, 0.3 + normal[2] * 0.45 + z * 0.2));
    const shimmer = Math.sin((x - y) * 18 + z * 12) * 12;
    const base = mixRgb([56, 102, 134], [134, 186, 212], skyT);
    return [
      clampByte(base[0] + shimmer),
      clampByte(base[1] + shimmer),
      clampByte(base[2] + shimmer),
    ];
  },
});

const obsGlassDeep = material(ramp('blue'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const shimmer = Math.cos((x + y) * 20 - z * 16) * 10;
    return [clampByte(42 + shimmer), clampByte(84 + shimmer), clampByte(126 + shimmer)];
  },
});

const ionCyanGlow = material(ramp('signal'), {
  fixedLevel: 4,
  selfLitRgb: true,
  rgbShader: ([x, y, z], normal) => {
    const rim = Math.max(0, normal[2] * 0.35 + (-normal[0] * 0.3 + normal[1] * 0.3) + 0.55);
    const pulse = Math.sin(z * 26 + (x + y) * 14) * 14;
    const base = mixRgb([44, 174, 196], [156, 244, 250], Math.min(1, rim));
    return [
      clampByte(base[0] + pulse * 0.5),
      clampByte(base[1] + pulse),
      clampByte(base[2] + pulse),
    ];
  },
});

const magentaGlow = material(ramp('pink'), {
  fixedLevel: 4,
  selfLitRgb: true,
  rgbShader: ([x, , z], normal) => {
    const glowAmt = Math.max(
      0,
      Math.min(1, 0.5 + normal[2] * 0.35 + Math.sin(z * 20 + x * 12) * 0.15),
    );
    const base = mixRgb([166, 56, 134], [244, 148, 212], glowAmt);
    return [clampByte(base[0]), clampByte(base[1]), clampByte(base[2])];
  },
});

const anodizedViolet = material(ramp('purple'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const brush = (hash2(Math.floor((x + y) * 44), Math.floor(z * 24), 257) - 0.5) * 14;
    const seam = Math.abs(((x - y + 4) * 4) % 1) < 0.05 ? -18 : 0;
    return [
      clampByte(96 + brush + seam),
      clampByte(76 + brush + seam),
      clampByte(132 + brush + seam),
    ];
  },
});

const ionCrystalMat = material(ramp('signal'), {
  finish: 'glass',
  levelBias: 1,
  rgbShader: ([x, y, z], normal) => {
    const core = Math.max(0, Math.min(1, z * 0.85 + normal[2] * 0.25));
    const facet = Math.sin(x * 32 - y * 28 + z * 18) * 14;
    const base = mixRgb([34, 118, 152], [116, 232, 240], core);
    return [clampByte(base[0] + facet), clampByte(base[1] + facet), clampByte(base[2] + facet)];
  },
});

const lunarRegolith = material(ramp('stone'), {
  finish: 'masonry',
  levelBias: -1,
  rgbShader: ([x, y, z]) => {
    const n1 = (hash2(Math.floor(x * 42), Math.floor(y * 42 + z * 36), 263) - 0.5) * 26;
    const pit = hash2(Math.floor(x * 18), Math.floor(y * 18), 269) > 0.82 ? -18 : 0;
    const speck = hash2(Math.floor(x * 64), Math.floor(y * 64), 271) > 0.88 ? 16 : 0;
    const d = n1 + pit + speck;
    return [clampByte(94 + d), clampByte(96 + d), clampByte(104 + d)];
  },
});

const alienBasalt = material(ramp('gloom'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const glyphLine = Math.abs((z * 7) % 1) < 0.05 ? 14 : 0;
    const grain = (hash2(Math.floor(x * 48), Math.floor(y * 48 + z * 42), 277) - 0.5) * 14;
    const d = glyphLine + grain;
    return [clampByte(46 + d), clampByte(50 + d), clampByte(62 + d)];
  },
});

const bioFoliageDeep = botanicalFoliageMaterial(
  'green',
  [22, 48, 22],
  [42, 78, 34],
  [74, 112, 48],
  {
    seed: 951,
    zMin: 0.06,
    zMax: 0.5,
    freq: 14,
    canopyR: 0.25,
    fringe: 0.35,
  },
);
const bioFoliageSun = botanicalFoliageMaterial(
  'grass',
  [36, 70, 28],
  [68, 108, 44],
  [108, 146, 60],
  {
    seed: 952,
    zMin: 0.08,
    zMax: 0.52,
    freq: 14,
    canopyR: 0.25,
    fringe: 0.35,
  },
);

/** Thick 3D swept rocket fin with leading/trailing chamfer thickness. */
function rocketFin3D(mat: Material, trimMat: Material): Mesh {
  const t = 0.022;
  const pts: readonly [number, number][] = [
    [0.24, 0.34],
    [0.54, 0.24],
    [0.52, 0.42],
    [0.42, 0.94],
    [0.22, 1.36],
  ];
  const side = (y: number): Vec3[] => pts.map(([x, z]) => [x, y, z]);
  const l = side(-t);
  const r = side(t);
  const out: Mesh = [...polygon(l, mat), ...polygon([...r].reverse(), mat)];
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    out.push(...quad([l[i]!, l[j]!, r[j]!, r[i]!], i === 1 || i === 2 ? trimMat : mat));
  }
  return out;
}

// ============================================================================
// 1. VANGUARD LAUNCHPAD (2x2, h=10)
// ============================================================================
function launchpad(): Mesh {
  const bodyX = 0.71;
  const bodyY = 0.7;
  const fin = rocketFin3D(crimsonLivery, darkTitanium);

  // Detailed steel umbilical gantry tower with cross-bracing, platforms & swing-arm crew walkway
  const serviceTower: Mesh = [
    ...box([-0.39, -0.36, 0.1], [0.08, 0.04, 0.2], darkTitanium),
    ...[-0.35, 0.04].flatMap((x) =>
      [-0.32, -0.02].flatMap((y) => cylinder(x, y, 0.16, 2.86, 0.026, 0.024, 8, brushedAlloy)),
    ),
    ...Array.from({ length: 6 }, (_, level) => {
      const base = 0.2 + level * 0.43;
      return [
        ...beam([-0.35, -0.32, base], [0.04, -0.32, base], 0.036, darkTitanium),
        ...beam([-0.35, -0.02, base], [0.04, -0.02, base], 0.036, darkTitanium),
        ...beam([-0.35, -0.32, base], [-0.35, -0.02, base], 0.032, darkTitanium),
        ...beam([0.04, -0.32, base], [0.04, -0.02, base], 0.032, darkTitanium),
        ...beam([-0.35, -0.32, base], [0.04, -0.32, base + 0.42], 0.028, safetyOrange),
        ...beam([-0.35, -0.02, base], [0.04, -0.02, base + 0.42], 0.028, brushedAlloy),
      ];
    }).flat(),
    // Upper crew boarding swing-arm bridge & safety rails
    ...box([-0.37, -0.33, 2.75], [0.5, 0.09, 2.84], brushedAlloy),
    ...beam([-0.37, -0.32, 2.91], [0.5, -0.32, 2.91], 0.022, safetyOrange),
    ...beam([0.5, -0.32, 2.91], [0.5, 0.08, 2.91], 0.022, safetyOrange),
    ...beam([-0.37, 0.08, 2.91], [0.5, 0.08, 2.91], 0.022, safetyOrange),
    // Fuel umbilical conduit running vertically up gantry & beacon on top
    ...cylinder(0.08, -0.17, 0.15, 2.76, 0.028, 0.028, 8, safetyOrange),
    ...cylinder(-0.35, -0.32, 2.86, 3.08, 0.016, 0.012, 6, brushedAlloy),
    ...ellipsoid([-0.35, -0.32, 3.1], [0.036, 0.036, 0.036], crimsonLivery, 8),
  ];

  return [
    // Concrete launchpad deck with beveled edge & recessed flame trench
    ...box([-0.46, -0.46, 0], [1.46, 1.46, 0.095], darkTitanium),
    ...box([-0.43, -0.43, 0.095], [1.43, 1.43, 0.135], launchDeckPad),
    ...square(bodyX, bodyY, 0.12, 0.22, 0.62, 0.54, brushedAlloy),
    // Four heavy hold-down launch clamps around rocket base
    ...[0.78, 2.35, 3.92, 5.5].flatMap((a) => {
      const cx = bodyX + Math.cos(a) * 0.34;
      const cy = bodyY + Math.sin(a) * 0.34;
      return [
        ...box([cx - 0.055, cy - 0.055, 0.18], [cx + 0.055, cy + 0.055, 0.34], darkTitanium),
        ...beam(
          [cx, cy, 0.32],
          [bodyX + Math.cos(a) * 0.24, bodyY + Math.sin(a) * 0.24, 0.38],
          0.038,
          safetyOrange,
        ),
      ];
    }),
    // Clustered dark engine bells beneath main fuselage
    ...[0, 2.09, 4.19].flatMap((a) =>
      cylinder(
        bodyX + Math.cos(a) * 0.12,
        bodyY + Math.sin(a) * 0.12,
        0.18,
        0.34,
        0.095,
        0.055,
        12,
        darkTitanium,
      ),
    ),
    // Smooth 20-segment multi-stage ceramic-tile & crimson-livery rocket fuselage!
    ...turn(
      bodyX,
      bodyY,
      [
        [0.3, 0.275, darkTitanium],
        [0.42, 0.265, brushedAlloy],
        [0.64, 0.235, brushedAlloy],
        [0.74, 0.26, crimsonLivery],
        [1.04, 0.264, ceramicHull],
        [1.26, 0.26, crimsonLivery],
        [1.46, 0.26, darkTitanium],
        [2.38, 0.26, ceramicHull],
        [2.46, 0.262, crimsonLivery],
        [2.72, 0.242, ceramicHull],
        [2.98, 0.194, ceramicHull],
        [3.24, 0.118, crimsonLivery],
        [3.54, 0.018, crimsonLivery],
        [3.68, 0.008, brushedAlloy],
      ],
      20,
    ),
    // 4 thick 3D swept tail fins
    ...[0, 1, 2, 3].flatMap((i) =>
      mapMesh(rotateZ(fin, (i / 4) * Math.PI * 2), ([x, y, z]) => [x + bodyX, y + bodyY, z]),
    ),
    // Sculpted riveted capsule viewport with glowing cyan ring
    ...ellipsoid([bodyX + 0.242, bodyY, 2.38], [0.056, 0.105, 0.122], darkTitanium, 12),
    ...ellipsoid([bodyX + 0.262, bodyY, 2.38], [0.044, 0.082, 0.096], obsGlass, 12),
    ...ellipsoid([bodyX + 0.275, bodyY + 0.015, 2.41], [0.025, 0.042, 0.046], ionCyanGlow, 10),
    ...translateMesh(serviceTower, 0, 0.72, 0),
    // Perimeter hazard chevron warning blocks
    ...[-0.32, -0.04, 0.24, 0.52].flatMap((x) =>
      box([x, 1.31, 0.132], [x + 0.16, 1.42, 0.15], hazardChevron),
    ),
  ];
}

// ============================================================================
// 2. LANDED SAUCER (2x2, h=4)
// ============================================================================
function saucer(): Mesh {
  return [
    // Ventral glowing antigravity thruster core
    ...cylinder(0.5, 0.5, 0.2, 0.27, 0.26, 0.34, 18, ionCyanGlow),
    // Smooth 24-segment brushed-titanium & anodized-violet retro-futuristic saucer!
    ...turn(
      0.5,
      0.5,
      [
        [0.24, 0.32, darkTitanium],
        [0.37, 0.62, darkTitanium],
        [0.5, 0.92, brushedAlloy],
        [0.56, 0.97, ceramicHull],
        [0.64, 0.97, anodizedViolet],
        [0.72, 0.88, brushedAlloy],
        [0.82, 0.68, ceramicHull],
        [0.94, 0.42, brushedAlloy],
        [1.08, 0.35, anodizedViolet],
        [1.22, 0.28, obsGlass],
        [1.32, 0.14, obsGlass],
        [1.36, 0.02, brushedAlloy],
      ],
      24,
    ),
    // Top sensor mast & glowing telemetry orb
    ...cylinder(0.5, 0.5, 1.34, 1.48, 0.024, 0.012, 8, brushedAlloy),
    ...ellipsoid([0.5, 0.5, 1.49], [0.04, 0.04, 0.04], ionCyanGlow, 10),
    // 12 recessed perimeter viewport pods with alloy bezels & glowing plasma lenses
    ...Array.from({ length: 12 }, (_, i) => {
      const angle = (i / 12) * Math.PI * 2;
      const vx = 0.5 + Math.cos(angle) * 0.9;
      const vy = 0.5 + Math.sin(angle) * 0.9;
      return [
        ...ellipsoid([vx, vy, 0.675], [0.072, 0.072, 0.068], darkTitanium, 10),
        ...ellipsoid(
          [0.5 + Math.cos(angle) * 0.925, 0.5 + Math.sin(angle) * 0.925, 0.68],
          [0.052, 0.052, 0.05],
          i % 2 ? ionCyanGlow : magentaGlow,
          10,
        ),
      ];
    }).flat(),
    // 3 articulated hydraulic landing struts with shock dampers & heavy beveled footpads
    ...[0.38, 2.48, 4.58].flatMap((angle) => {
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      return [
        ...line(
          [
            [0.5 + dx * 0.4, 0.5 + dy * 0.4, 0.46],
            [0.5 + dx * 0.64, 0.5 + dy * 0.64, 0.25],
            [0.5 + dx * 0.67, 0.5 + dy * 0.67, 0.065],
          ],
          0.072,
          darkTitanium,
        ),
        ...beam(
          [0.5 + dx * 0.48, 0.5 + dy * 0.48, 0.39],
          [0.5 + dx * 0.65, 0.5 + dy * 0.65, 0.14],
          0.036,
          brushedAlloy,
        ),
        ...cylinder(0.5 + dx * 0.67, 0.5 + dy * 0.67, 0, 0.045, 0.135, 0.115, 12, darkTitanium),
        ...cylinder(0.5 + dx * 0.67, 0.5 + dy * 0.67, 0.045, 0.08, 0.105, 0.088, 12, brushedAlloy),
      ];
    }),
  ];
}

// ============================================================================
// 3. GEODESIC BIODOME (2x2, h=4)
// ============================================================================
function biodome(): Mesh {
  const sectors = 12;
  const rings = Array.from({ length: 4 }, (_, ring) => {
    const angle = (ring * Math.PI) / 8;
    return Array.from({ length: sectors }, (_, sector): Vec3 => {
      const heading = ((sector + (ring % 2) / 2) / sectors) * Math.PI * 2;
      return [
        0.5 + Math.cos(heading) * Math.cos(angle) * 0.88,
        0.5 + Math.sin(heading) * Math.cos(angle) * 0.88,
        0.24 + Math.sin(angle) * 1.06,
      ];
    });
  });
  const dome = rings.flatMap((ring, band) =>
    ring.flatMap((a, i) => {
      const b = ring[(i + 1) % sectors]!;
      const upper = rings[band + 1];
      const c = upper?.[(i + (band % 2)) % sectors] ?? [0.5, 0.5, 1.3];
      const mesh = [
        ...polygon([a, b, c], (i + band) % 2 === 0 ? obsGlass : obsGlassDeep),
        ...line([a, b, c, a], 0.026, ceramicHull),
      ];
      if (!upper) return mesh;
      const d = upper[(i + (band % 2) + 1) % sectors]!;
      return [
        ...mesh,
        ...polygon([b, d, c], (i + band) % 2 === 1 ? obsGlass : obsGlassDeep),
        ...beam(b, d, 0.024, brushedAlloy),
      ];
    }),
  );
  return [
    // Concrete & titanium deck apron with perimeter vents
    ...box([-0.46, -0.46, 0], [1.46, 1.46, 0.085], darkTitanium),
    ...box([-0.43, -0.43, 0.085], [1.43, 1.43, 0.12], launchDeckPad),
    // Stepped circular alloy foundation collar
    ...turn(
      0.5,
      0.5,
      [
        [0.11, 0.94, darkTitanium],
        [0.19, 0.93, ceramicHull],
        [0.25, 0.88, brushedAlloy],
      ],
      18,
    ),
    ...dome,
    // Apex environmental ventilator cupola with glowing cyan status band
    ...cylinder(0.5, 0.5, 1.24, 1.33, 0.18, 0.14, 12, brushedAlloy),
    ...cylinder(0.5, 0.5, 1.28, 1.31, 0.185, 0.185, 12, ionCyanGlow),
    // Detailed pressurized airlock vestibule (+x entrance)
    ...box([1.06, 0.22, 0.1], [1.44, 0.78, 0.4], ceramicHull),
    ...box([1.08, 0.24, 0.39], [1.45, 0.76, 0.44], brushedAlloy),
    ...box([1.41, 0.3, 0.12], [1.46, 0.7, 0.36], darkTitanium),
    ...box([1.43, 0.34, 0.14], [1.465, 0.66, 0.32], obsGlass),
    ...box([1.44, 0.34, 0.34], [1.47, 0.66, 0.375], ionCyanGlow),
    // Botanical exterior hydroponic beds with lush botanical leafClusters & glowing grow-arch!
    ...[-0.18, 1.18].flatMap((y) => [
      ...box([0.92, y - 0.17, 0.1], [1.36, y + 0.17, 0.21], darkTitanium),
      ...leafCluster(
        [1.14, y, 0.28],
        [0.2, 0.17, 0.13],
        bioFoliageSun,
        bioFoliageDeep,
        y > 0 ? 961 : 962,
        9,
      ),
      ...leafCluster(
        [1.04, y + (y > 0 ? -0.05 : 0.05), 0.34],
        [0.12, 0.11, 0.08],
        bioFoliageSun,
        bioFoliageDeep,
        y > 0 ? 963 : 964,
        7,
      ),
    ]),
    // Auxiliary solar collector array mounted on -x rear deck
    ...box([-0.38, 0.18, 0.12], [-0.2, 0.82, 0.24], darkTitanium),
    ...rotateY(box([-0.34, 0.2, 0.24], [-0.22, 0.8, 0.28], solarPanelMat), 0.35, -0.28, 0.26),
  ];
}

// ============================================================================
// 4. DEEP SIGNAL DISH (1x1, h=5)
// ============================================================================
function radar(): Mesh {
  const reflector = turn(
    0,
    0,
    [
      [0.98, 0.0, darkTitanium],
      [1.03, 0.2, brushedAlloy],
      [1.14, 0.34, ceramicHull],
      [1.24, 0.43, ceramicHull],
      [1.28, 0.425, brushedAlloy],
      [1.28, 0.395, ceramicHull],
      [1.17, 0.315, brushedAlloy],
      [1.08, 0.185, ceramicHull],
      [1.03, 0.0, brushedAlloy],
    ],
    20,
  );
  const feed = [
    ...cylinder(0, 0, 1.37, 1.44, 0.072, 0.056, 12, darkTitanium),
    ...ellipsoid([0, 0, 1.45], [0.072, 0.072, 0.068], ionCyanGlow, 10),
    ...[0, 2.09, 4.19].flatMap((a) =>
      beam([Math.cos(a) * 0.37, Math.sin(a) * 0.37, 1.21], [0, 0, 1.42], 0.025, darkTitanium),
    ),
  ];
  return [
    // Concrete & titanium foundation plinth + telemetry control box
    ...square(0, 0, 0, 0.11, 0.41, 0.37, darkTitanium),
    ...square(0, 0, 0.11, 0.17, 0.35, 0.32, launchDeckPad),
    ...box([-0.26, -0.24, 0.16], [-0.08, 0.04, 0.36], brushedAlloy),
    ...box([-0.27, -0.18, 0.25], [-0.25, -0.02, 0.32], ionCyanGlow),
    // Open lattice quad-leg mast with horizontal collars & crimson cross-braces
    ...[-0.2, 0.2].flatMap((x) =>
      [-0.2, 0.2].flatMap((y) => beam([x, y, 0.15], [x * 0.3, y * 0.3, 1.08], 0.052, brushedAlloy)),
    ),
    ...square(0, 0, 0.52, 0.57, 0.17, 0.16, darkTitanium),
    ...beam([-0.16, 0.16, 0.2], [0.09, 0.09, 0.72], 0.032, crimsonLivery),
    ...beam([0.16, -0.16, 0.2], [-0.09, -0.09, 0.72], 0.032, crimsonLivery),
    // Rotating azimuth gimbal head
    ...cylinder(0, 0, 1.0, 1.12, 0.11, 0.095, 12, darkTitanium),
    ...rotateY([...reflector, ...feed], 0.67, 0, 1.08),
  ];
}

// ============================================================================
// 5. PATHFINDER ROVER (1x1, h=2)
// ============================================================================
function rover(): Mesh {
  const wheel = rotateX(
    turn(
      0,
      0,
      [
        [-0.068, 0.11, darkTitanium],
        [-0.045, 0.15, darkTitanium],
        [0.045, 0.15, darkTitanium],
        [0.068, 0.11, darkTitanium],
        [0.072, 0.068, brushedAlloy],
      ],
      14,
    ),
    Math.PI / 2,
    0,
    0,
  );
  return [
    // Rocker-bogie suspension struts
    ...[-0.31, 0.31].flatMap((y) => [
      ...beam([-0.31, y * 0.88, 0.16], [0, y * 0.88, 0.22], 0.026, brushedAlloy),
      ...beam([0, y * 0.88, 0.22], [0.31, y * 0.88, 0.16], 0.026, brushedAlloy),
    ]),
    // Six sculpted 14-segment planetary wheels
    ...[-0.31, 0, 0.31].flatMap((x) =>
      [-0.34, 0.34].flatMap((y) => mapMesh(wheel, ([px, py, pz]) => [px + x, py + y, pz + 0.15])),
    ),
    // Brushed alloy lower chassis & crinkled gold-foil thermal instrument bay
    ...box([-0.35, -0.26, 0.14], [0.34, 0.26, 0.235], brushedAlloy),
    ...box([-0.32, -0.23, 0.235], [0.29, 0.23, 0.355], goldFoil),
    ...box([-0.34, -0.24, 0.335], [0.3, 0.24, 0.365], darkTitanium),
    // Rear angled photovoltaic solar panel deck
    ...box([-0.43, -0.22, 0.32], [-0.11, 0.22, 0.37], solarPanelMat),
    // Articulated front sample arm (+x)
    ...line(
      [
        [0.28, 0.12, 0.28],
        [0.42, 0.14, 0.36],
        [0.45, 0.06, 0.22],
      ],
      0.024,
      brushedAlloy,
    ),
    // Stereo panoramic camera mast & glowing twin optical sensors
    ...cylinder(0.18, -0.11, 0.35, 0.62, 0.026, 0.022, 10, brushedAlloy),
    ...box([0.13, -0.22, 0.59], [0.31, -0.01, 0.71], ceramicHull),
    ...box([0.3, -0.2, 0.61], [0.325, -0.03, 0.685], darkTitanium),
    ...ellipsoid([0.325, -0.155, 0.65], [0.02, 0.028, 0.028], ionCyanGlow, 8),
    ...ellipsoid([0.325, -0.075, 0.65], [0.02, 0.028, 0.028], obsGlass, 8),
    // Rear high-gain comms mini-dish
    ...cylinder(-0.24, 0.14, 0.36, 0.52, 0.016, 0.014, 8, brushedAlloy),
    ...ellipsoid([-0.24, 0.14, 0.55], [0.08, 0.08, 0.03], ceramicHull, 10),
  ];
}

// ============================================================================
// 6. ION CRYSTAL CLUSTER (1x1, h=3)
// ============================================================================
function crystal(x: number, y: number, radius: number, height: number, lean: number): Mesh {
  const form = turn(
    0,
    0,
    [
      [0.06, radius * 0.82, obsGlassDeep],
      [height * 0.76, radius, ionCrystalMat],
      [height, 0, ionCyanGlow],
    ],
    6,
  );
  return mapMesh(form, ([px, py, pz]) => [x + px + pz * lean, y + py, pz]);
}

function crystalCluster(): Mesh {
  return [
    ...cylinder(0, 0, 0, 0.11, 0.43, 0.36, 14, lunarRegolith),
    ...ellipsoid([-0.14, 0.16, 0.08], [0.18, 0.15, 0.09], lunarRegolith, 10),
    ...ellipsoid([0.18, -0.12, 0.07], [0.16, 0.14, 0.08], darkTitanium, 10),
    ...crystal(0.01, -0.02, 0.135, 1.0, 0.06),
    ...crystal(0.15, 0.14, 0.112, 0.72, 0.17),
    ...crystal(-0.18, 0.12, 0.098, 0.62, -0.13),
    ...crystal(0.04, -0.24, 0.076, 0.46, 0.04),
    ...crystal(-0.17, -0.13, 0.078, 0.52, -0.08),
    ...crystal(0.24, -0.06, 0.064, 0.36, 0.15),
    ...crystal(-0.04, 0.25, 0.056, 0.32, -0.05),
  ];
}

// ============================================================================
// 7. ALIEN MONOLITH (1x1, h=5)
// ============================================================================
function monolith(): Mesh {
  return [
    // Stepped research containment plinth with corner emitter bollards
    ...square(0, 0, 0, 0.07, 0.38, 0.34, darkTitanium),
    ...square(0, 0, 0.07, 0.13, 0.31, 0.27, brushedAlloy),
    ...[-0.28, 0.28].flatMap((x) =>
      [-0.28, 0.28].flatMap((y) => [
        ...cylinder(x, y, 0.07, 0.21, 0.032, 0.024, 8, darkTitanium),
        ...ellipsoid([x, y, 0.22], [0.026, 0.026, 0.026], ionCyanGlow, 8),
      ]),
    ),
    // Towering chamfered obsidian-basalt monolith slab
    ...box([-0.155, -0.275, 0.11], [0.135, 0.275, 1.67], alienBasalt),
    // Chamfered top crown
    ...polygon(
      [
        [-0.155, -0.275, 1.67],
        [-0.155, 0.275, 1.67],
        [0.065, 0.175, 1.94],
        [0.09, -0.205, 1.82],
      ],
      brushedAlloy,
    ),
    ...polygon(
      [
        [0.135, -0.275, 1.67],
        [0.135, 0.275, 1.67],
        [0.065, 0.175, 1.94],
        [0.09, -0.205, 1.82],
      ],
      alienBasalt,
    ),
    // Glowing recessed alien circuit glyph channel on front (+x) & subtle rear cyan rune
    ...line(
      [
        [0.142, -0.05, 0.22],
        [0.142, 0.11, 0.56],
        [0.142, -0.1, 0.92],
        [0.142, 0.06, 1.29],
        [0.142, -0.04, 1.62],
      ],
      0.048,
      magentaGlow,
    ),
    ...ellipsoid([0.146, 0.06, 1.29], [0.042, 0.068, 0.072], ionCyanGlow, 10),
    ...ellipsoid([0.146, -0.1, 0.92], [0.034, 0.05, 0.052], ionCyanGlow, 8),
    // Subtle metallic harmonic banding collars along the monolith edges
    ...[0.48, 1.05, 1.52].flatMap((gz) =>
      box([-0.162, -0.282, gz], [0.142, 0.282, gz + 0.024], brushedAlloy),
    ),
    ...line(
      [
        [-0.16, 0, 0.35],
        [-0.16, 0, 1.45],
      ],
      0.032,
      ionCyanGlow,
    ),
  ];
}

// ============================================================================
// 8. AIRLOCK GATE (edgeWall, h=3)
// ============================================================================
function airlock(): Mesh {
  return [
    ...edge(-0.485, 0.485, 0, 1.04, darkTitanium),
    ...edge(-0.485, 0.485, 0.98, 1.11, ceramicHull),
    // Heavy pressure hatch ring (16-segment beveled circular vault door!)
    ...mapMesh(
      turn(
        0,
        0,
        [
          [0, 0.41, brushedAlloy],
          [0.022, 0.38, ceramicHull],
          [0.042, 0.3, darkTitanium],
          [0.05, 0.24, brushedAlloy],
        ],
        16,
      ),
      ([x, y, z]) => [0.452 + z, y, 0.53 + x],
    ),
    // Central vertical seam, wheel spokes & glowing cyan pressure bar
    ...beam([0.506, 0, 0.31], [0.506, 0, 0.75], 0.026, darkTitanium),
    ...beam([0.512, -0.095, 0.54], [0.512, 0.095, 0.54], 0.036, ionCyanGlow),
    // Vertical chevron hazard flank strips & overhead beacon
    ...[-0.435, 0.435].flatMap((y) =>
      box([0.458, y - 0.038, 0.06], [0.482, y + 0.038, 0.96], hazardChevron),
    ),
    ...box([0.455, -0.12, 1.0], [0.49, 0.12, 1.06], crimsonLivery),
  ];
}

// ============================================================================
// 9. ALLOY BULKHEAD (edgeWall, h=3)
// ============================================================================
function bulkhead(): Mesh {
  return [
    ...edge(-0.485, 0.485, 0, 1.08, darkTitanium),
    ...edge(-0.485, 0.485, 0.04, 0.16, brushedAlloy),
    ...edge(-0.485, 0.485, 1.01, 1.13, brushedAlloy),
    // Three recessed armored hull bays with diagonal glowing cyan viewport slits
    ...[-0.31, 0, 0.31].flatMap((y) => [
      ...polygon(
        [
          [0.478, y - 0.135, 0.18],
          [0.478, y + 0.135, 0.18],
          [0.478, y + 0.115, 0.43],
          [0.478, y - 0.115, 0.55],
        ],
        ceramicHull,
      ),
      ...polygon(
        [
          [0.478, y - 0.13, 0.64],
          [0.478, y + 0.13, 0.52],
          [0.478, y + 0.135, 0.99],
          [0.478, y - 0.135, 0.99],
        ],
        brushedAlloy,
      ),
      ...beam([0.484, y - 0.112, 0.575], [0.484, y + 0.112, 0.472], 0.034, ionCyanGlow),
    ]),
  ];
}

// ============================================================================
// 10. CRYO CARGO POD (1x1, h=2)
// ============================================================================
function cargoPod(): Mesh {
  return [
    // Heavy steel pallet skid with corner bumpers
    ...box([-0.4, -0.3, 0], [0.4, 0.3, 0.088], darkTitanium),
    ...[-0.34, 0.34].flatMap((x) =>
      box([x - 0.04, -0.31, 0.01], [x + 0.04, 0.31, 0.1], hazardChevron),
    ),
    // Smooth 18-segment ribbed international-orange pressurized cryo vessel
    ...ellipsoid([0, 0, 0.355], [0.43, 0.29, 0.27], safetyOrange, 18),
    // Twin reinforced ceramic-white & alloy clamp rings
    ...[-0.26, 0.26].flatMap((x) =>
      mapMesh(
        cylinder(0, 0, -0.048, 0.048, 0.255, 0.255, 16, ceramicHull, { capTop: false }),
        ([px, py, pz]) => [x + pz, py * 1.14, 0.35 + px],
      ),
    ),
    // Side cryo-telemetry control panel with glowing status bars
    ...box([-0.165, 0.245, 0.255], [0.165, 0.305, 0.475], darkTitanium),
    ...box([-0.125, 0.3, 0.31], [0.125, 0.32, 0.425], ionCyanGlow),
    ...[-0.075, 0, 0.075].flatMap((x) =>
      box([x, 0.318, 0.31], [x + 0.015, 0.33, 0.425], brushedAlloy),
    ),
    // Top pressure relief valve & handle
    ...cylinder(0, 0, 0.61, 0.66, 0.06, 0.055, 10, brushedAlloy),
  ];
}

// ============================================================================
// 11. TRANSIT PORTAL (2x1, h=5)
// ============================================================================
function transitArch(): Mesh {
  const arch = (y: number): readonly Vec3[] => [
    [-0.27, y, 0.08],
    [-0.27, y, 1.07],
    [0.02, y, 1.6],
    [0.98, y, 1.6],
    [1.27, y, 1.07],
    [1.27, y, 0.08],
  ];
  return [
    ...[-0.27, 1.27].flatMap((x) => [
      ...box([x - 0.18, -0.4, 0], [x + 0.18, 0.4, 0.085], darkTitanium),
      ...box([x - 0.16, -0.37, 0.08], [x + 0.16, 0.37, 0.12], hazardChevron),
      ...square(x, 0, 0.11, 0.32, 0.148, 0.132, crimsonLivery),
    ]),
    ...line(arch(0), 0.26, brushedAlloy),
    ...line(arch(-0.145), 0.048, ionCyanGlow),
    ...line(arch(0.145), 0.048, ionCyanGlow),
    // Overhead sensor & destination holo-sign housing
    ...box([0.24, -0.22, 1.56], [0.76, 0.22, 1.8], darkTitanium),
    ...box([0.28, -0.23, 1.62], [0.72, -0.21, 1.72], ionCyanGlow),
    ...box([0.28, 0.21, 1.62], [0.72, 0.23, 1.72], ionCyanGlow),
    ...cylinder(0.32, 0, 1.8, 1.94, 0.018, 0.01, 8, brushedAlloy),
    ...cylinder(0.68, 0, 1.8, 1.94, 0.018, 0.01, 8, brushedAlloy),
  ];
}

export const SPACE_MODELS: Readonly<Record<string, () => Mesh>> = {
  'moonseed-station-small': () => [
    ...square(0, 0, 0, 0.095, 0.34, 0.3, darkTitanium),
    ...turn(
      0,
      0,
      [
        [0.09, 0.25, brushedAlloy],
        [0.36, 0.16, brushedAlloy],
        [0.4, 0.145, ionCyanGlow],
        [0.78, 0.145, ionCyanGlow],
        [0.83, 0.24, anodizedViolet],
        [1.04, 0.21, obsGlass],
        [1.12, 0.13, ionCyanGlow],
        [1.18, 0.05, ceramicHull],
      ],
      16,
    ),
    ...[0, 2.09, 4.19].flatMap((angle) =>
      rotateZ(
        [
          ...box([0.14, -0.022, 0.09], [0.28, 0.022, 0.62], ceramicHull),
          ...beam([0.26, 0, 0.6], [0.16, 0, 0.92], 0.044, brushedAlloy),
        ],
        angle,
      ),
    ),
  ],
  'moonseed-station-large': biodome,
  'moonseed-station-wall': bulkhead,
  'moonseed-station-roof': () => [
    ...turn(
      0,
      0,
      [
        [0, 0.47, darkTitanium],
        [0.12, 0.47, brushedAlloy],
        [0.24, 0.41, ceramicHull],
        [0.37, 0.25, brushedAlloy],
        [0.42, 0.225, anodizedViolet],
        [0.47, 0.16, obsGlass],
        [0.49, 0.1, ionCyanGlow],
      ],
      8,
    ),
    ...[0, 2.09, 4.19].flatMap((angle) =>
      rotateZ(
        [
          ...box([0.2, -0.038, 0.2], [0.43, 0.038, 0.325], darkTitanium),
          ...box([0.22, -0.02, 0.325], [0.4, 0.02, 0.35], safetyOrange),
        ],
        angle,
      ),
    ),
  ],
  'moonseed-station-rocket': launchpad,
  'moonseed-station-saucer': saucer,
  'moonseed-station-radar': radar,
  'moonseed-station-rover': rover,
  'moonseed-station-crystal': crystalCluster,
  'moonseed-station-monolith': monolith,
  'moonseed-station-airlock': airlock,
  'moonseed-station-crate': cargoPod,
  'moonseed-station-arch': transitArch,
  'moonseed-station-crater': () => [
    // Pitted lunar regolith impact bowl with raised ejecta rim
    ...turn(
      0,
      0,
      [
        [0, 0.475, lunarRegolith],
        [0.085, 0.42, lunarRegolith],
        [0.175, 0.32, darkTitanium],
        [0.08, 0.24, lunarRegolith],
        [0.035, 0.18, alienBasalt],
      ],
      18,
    ),
    // Meteorite core & glowing space mineral shards
    ...ellipsoid([-0.07, 0.03, 0.095], [0.145, 0.155, 0.09], darkTitanium, 12),
    ...crystal(0.085, -0.075, 0.052, 0.18, 0.12),
    ...crystal(-0.15, -0.09, 0.038, 0.14, -0.1),
    ...ellipsoid([-0.2, 0.31, 0.04], [0.09, 0.062, 0.055], lunarRegolith, 10),
    ...ellipsoid([0.24, 0.25, 0.035], [0.075, 0.06, 0.048], lunarRegolith, 10),
  ],
};
