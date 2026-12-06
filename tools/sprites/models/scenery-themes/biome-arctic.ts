import {
  PHYSICAL_Z,
  beam,
  box,
  cylinder,
  loft,
  material,
  orientedBox,
  polygon,
  quad,
  rotateX,
  rotateY,
} from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp, worldRamp } from '../../palette';
import { ellipsoid, glow, line, paint, turn } from './landmark-mesh';

// --- Procedural Arctic & Tundra Materials ---

function snowMaterial(seed: number, bias = 1): Material {
  const foam = worldRamp(ramp('foam'));
  const white = worldRamp(ramp('white'));
  return material(ramp('foam'), {
    finish: 'paint',
    levelBias: bias,
    shader: ([x, y, z], level) => {
      const n = hash2(Math.floor(x * 32), Math.floor(y * 32 + z * 18), seed);
      const base = Math.round(level * 2 + bias * 1.4 + (n - 0.45) * 1.6);
      const clamped = Math.max(0, Math.min(foam.length - 1, base));
      // Sunlit crests sparkle pure white; shaded hollows stay cool glacial snow-blue.
      if (clamped >= foam.length - 2 || (n > 0.84 && level >= 2)) {
        return white[Math.min(white.length - 1, Math.max(5, clamped))]!;
      }
      return foam[Math.max(2, clamped)]!;
    },
  });
}

function birchBarkMaterial(): Material {
  const white = worldRamp(ramp('white'));
  const slate = worldRamp(ramp('animal-slate'));
  return material(ramp('white'), {
    finish: 'wood',
    shader: ([x, y, z], level) => {
      const physZ = z / PHYSICAL_Z;
      const angle = Math.atan2(y, x);
      const band = Math.floor(physZ * 26);
      const inBand = physZ * 26 - band;
      const seg = Math.floor(((angle + Math.PI) / (Math.PI * 2)) * 7);
      const h = hash2(band * 13 + seg * 7, seg * 19, 43);
      // Dark fissured bark collar near the frozen root base.
      if (physZ < 0.14 && h > 0.32) {
        return slate[Math.max(0, Math.min(3, Math.round(level * 1.1)))]!;
      }
      // Signature horizontal charcoal birch lenticels.
      if (inBand < 0.24 && h > 0.62) {
        return slate[Math.max(0, Math.min(3, Math.round(level * 0.9)))]!;
      }
      const shade = Math.round(level * 2 + 1.1 + (h - 0.5) * 1.1);
      return white[Math.max(2, Math.min(white.length - 1, shade))]!;
    },
  });
}

function spruceBarkMaterial(): Material {
  const wood = worldRamp(ramp('wood'));
  return material(ramp('wood'), {
    finish: 'wood',
    shader: ([x, y, z], level) => {
      const grain = hash2(Math.floor((x - y) * 34), Math.floor(z * 16), 29);
      const furrow = (grain - 0.5) * 2.4;
      const idx = Math.round(level * 1.8 - 1.2 + furrow);
      return wood[Math.max(0, Math.min(wood.length - 1, idx))]!;
    },
  });
}

function glacialIceMaterial(seed: number, deep = false): Material {
  const blue = worldRamp(ramp('blue'));
  const signal = worldRamp(ramp('signal'));
  const foam = worldRamp(ramp('foam'));
  return material(ramp(deep ? 'blue' : 'signal'), {
    finish: 'glass',
    shader: ([x, y, z], level) => {
      const physZ = z / PHYSICAL_Z;
      const striation = hash2(Math.floor((x + y) * 18), Math.floor(physZ * 10), seed);
      const facet = Math.sin((x * 11 - y * 13 + physZ * 7) * Math.PI);
      if (level >= 4 && (striation > 0.52 || facet > 0.4)) {
        return foam[Math.min(foam.length - 1, 6 + Math.round(striation * 2))]!;
      }
      if (deep || level <= 1 || striation < 0.28) {
        const idx = Math.round(level * 1.8 + (deep ? 0.5 : 1.5) + (striation - 0.5) * 1.6);
        return blue[Math.max(0, Math.min(blue.length - 1, idx))]!;
      }
      if (striation > 0.72) {
        const idx = Math.round(level * 1.7 + 2.2);
        return foam[Math.max(2, Math.min(foam.length - 1, idx))]!;
      }
      const idx = Math.round(level * 1.9 + 0.6 + (striation - 0.5) * 1.4);
      return signal[Math.max(1, Math.min(signal.length - 1, idx))]!;
    },
  });
}

function iglooBlockMaterial(): Material {
  const foam = worldRamp(ramp('foam'));
  const white = worldRamp(ramp('white'));
  const signal = worldRamp(ramp('signal'));
  return material(ramp('foam'), {
    finish: 'paint',
    shader: ([x, y, z], level) => {
      const physZ = z / PHYSICAL_Z;
      const courseH = 0.082;
      const course = Math.floor(physZ / courseH + 1e-5);
      const inCourse = physZ / courseH - course;
      const angle = Math.atan2(y, x) + Math.PI;
      const blockCount = Math.max(5, 10 - Math.floor(course * 0.65));
      const along = (angle / (Math.PI * 2)) * blockCount + (course & 1 ? 0.5 : 0);
      const block = Math.floor(along);
      const inBlock = along - block;
      // Crisp recessed curved ice-block seams shaded cool cyan-blue.
      if (inCourse < 0.14 || inBlock < 0.09) {
        const seamIdx = Math.max(1, Math.min(signal.length - 2, Math.round(level * 1.5 + 1.2)));
        return level <= 1 ? signal[seamIdx]! : foam[Math.max(0, Math.min(4, level + 1))]!;
      }
      const variation = hash2(block * 17, course * 23, 61);
      const shade = Math.round(level * 2 + 1.3 + (variation - 0.5) * 1.3);
      if (level >= 3 && variation > 0.35) {
        return white[Math.max(4, Math.min(white.length - 1, shade))]!;
      }
      return foam[Math.max(2, Math.min(foam.length - 1, shade))]!;
    },
  });
}

function graniteMaterial(seed: number): Material {
  const slate = worldRamp(ramp('animal-slate'));
  const asphalt = worldRamp(ramp('asphalt'));
  const foam = worldRamp(ramp('foam'));
  return material(ramp('animal-slate'), {
    finish: 'masonry',
    shader: ([x, y, z], level) => {
      const fleck = hash2(Math.floor(x * 36 + y * 17), Math.floor(z * 22), seed);
      const frost = hash2(Math.floor(x * 16), Math.floor(y * 16 + z * 8), seed + 9);
      // Frosty crevices catching cold light on rough granite faces.
      if (frost > 0.88 && level >= 2) {
        return foam[Math.max(2, Math.min(6, Math.round(level * 1.4)))]!;
      }
      const idx = Math.round(level * 1.8 - 0.5 + (fleck - 0.5) * 2.1);
      if (fleck < 0.38) {
        return asphalt[Math.max(0, Math.min(asphalt.length - 1, idx))]!;
      }
      return slate[Math.max(0, Math.min(slate.length - 1, idx))]!;
    },
  });
}

function slateStoneMaterial(seed: number): Material {
  const slate = worldRamp(ramp('animal-slate'));
  const stone = worldRamp(ramp('stone'));
  return material(ramp('stone'), {
    finish: 'masonry',
    shader: ([x, y, z], level) => {
      const layer = Math.floor((z / PHYSICAL_Z) * 28);
      const grain = hash2(Math.floor((x + y) * 24), layer, seed);
      const idx = Math.round(level * 1.8 - 0.4 + (grain - 0.5) * 2.0);
      if ((layer + Math.floor(grain * 3)) % 3 === 0) {
        return slate[Math.max(0, Math.min(slate.length - 1, idx + 1))]!;
      }
      return stone[Math.max(0, Math.min(stone.length - 1, idx))]!;
    },
  });
}

const SNOW = snowMaterial(11, 1);
const SNOW_CRISP = snowMaterial(23, 2);
const SNOW_SHADOW = material(ramp('foam'), { finish: 'paint', levelBias: -1 });
const ICE_CRYSTAL = glacialIceMaterial(37, false);
const ICE_DEEP = glacialIceMaterial(53, true);
const ICE_PALE = material(ramp('foam'), { finish: 'glass', levelBias: 1 });
const ICE_ICICLE = material(ramp('signal'), { finish: 'glass', levelBias: 1 });
const IGLOO_BLOCKS = iglooBlockMaterial();
const SPRUCE_BARK = spruceBarkMaterial();
const BIRCH_BARK = birchBarkMaterial();
const GRANITE = graniteMaterial(71);
const GRANITE_DARK = material(ramp('animal-slate'), { finish: 'masonry', levelBias: -1 });
const SLATE = slateStoneMaterial(83);
const PINE_DEEP = paint('green', -2);
const PINE_MID = paint('green', -1);
const PINE_FROST = material(ramp('foam'), { finish: 'paint', levelBias: -1 });
const RIME_SAGE = paint('grass', -1);
const IRON = material(ramp('steel'), { finish: 'metal', levelBias: -2 });
const STEEL_TRIM = material(ramp('steel'), { finish: 'metal', levelBias: 0 });
const WOOD_SLED = material(ramp('wood'), { finish: 'wood', levelBias: 0 });
const TIMBER_SLED = material(ramp('timber'), { finish: 'wood', levelBias: 0 });
const CANVAS_LIGHT = material(ramp('animal-ivory'), { finish: 'paint', levelBias: 0 });
const CANVAS_TAN = material(ramp('paving'), { finish: 'paint', levelBias: 0 });
const ROPE_GOLD = material(ramp('animal-gold'), { finish: 'wood', levelBias: 0 });
const BRASS = material(ramp('yellow'), { finish: 'metal', levelBias: 0 });
const SCARF_RED = paint('red', 1);
const SCARF_DARK = paint('red', -1);
const CARROT = paint('orange', 1);
const COAL = material(ramp('gloom'), { finish: 'masonry', fixedLevel: 1 });
const HAT_DARK = material(ramp('animal-slate'), { finish: 'paint', levelBias: -2 });
const HOLLY_GREEN = paint('green', 0);
const CAVE_GLOOM = material(ramp('gloom'), { fixedLevel: 0 });
const AMBER_GLOW = glow('orange');
const FLAME_GLOW = glow('yellow');

// --- Shared Sculptural Geometry Helpers ---

interface TubeStation {
  readonly at: Vec3;
  readonly radius: number;
}

function curvedTube(stations: readonly TubeStation[], segments: number, mat: Material): Mesh {
  const ring = (st: TubeStation): Vec3[] =>
    Array.from({ length: segments }, (_, i) => {
      const a = (i / segments) * Math.PI * 2;
      return [st.at[0] + Math.cos(a) * st.radius, st.at[1] + Math.sin(a) * st.radius, st.at[2]];
    });
  const out: Mesh = [];
  for (let k = 0; k + 1 < stations.length; k++) {
    const low = ring(stations[k]!);
    const high = ring(stations[k + 1]!);
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments;
      out.push(...quad([low[i]!, low[j]!, high[j]!, high[i]!], mat));
    }
  }
  const top = ring(stations[stations.length - 1]!);
  out.push(...polygon(top, mat));
  return out;
}

function icicle(x: number, y: number, topZ: number, length: number, radius: number): Mesh {
  const tipZ = Math.max(0.01, topZ - length);
  return cylinder(x, y, tipZ, topZ, 0.002, radius, 5, ICE_ICICLE, { capTop: true });
}

/** Organic windblown snowdrift pillow: grounded skirt rising to a softly sculpted dome. */
function snowPillow(center: Vec3, radii: Vec3, seed: number, mat: Material = SNOW): Mesh {
  const [cx, cy, cz] = center;
  const [rx, ry, rz] = radii;
  const segs = 8;
  const ring = (rScale: number, zFrac: number, wobble: number): Vec3[] =>
    Array.from({ length: segs }, (_, i) => {
      const a = (i / segs) * Math.PI * 2;
      const jitter = 1 + (hash2(i * 7, seed, 17) - 0.5) * wobble;
      return [
        cx + Math.cos(a) * rx * rScale * jitter,
        cy + Math.sin(a) * ry * rScale * jitter,
        Math.max(0, cz + rz * zFrac * (1 + (hash2(i * 11, seed, 3) - 0.5) * wobble * 0.45)),
      ];
    });
  const base = ring(1.0, 0, 0.24);
  const mid = ring(0.88, 0.58, 0.2);
  const crown = ring(0.46, 0.94, 0.14);
  const apex: Vec3 = [cx, cy, cz + rz];
  const out: Mesh = [];
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs;
    out.push(
      ...quad([base[i]!, base[j]!, mid[j]!, mid[i]!], mat),
      ...quad([mid[i]!, mid[j]!, crown[j]!, crown[i]!], mat),
      { v: [crown[i]!, crown[j]!, apex], material: SNOW_CRISP },
    );
  }
  return out;
}

/** Chiseled faceted granite/slate rock with natural craggy facets and optional sculpted snowcap. */
function sculptedRock(
  center: Vec3,
  radii: Vec3,
  seed: number,
  rockMat: Material,
  snowCap = false,
): Mesh {
  const [cx, cy, cz] = center;
  const [rx, ry, rz] = radii;
  const segs = 7;
  const ring = (rScale: number, zFrac: number, phase: number): Vec3[] =>
    Array.from({ length: segs }, (_, i) => {
      const a = ((i + phase) / segs) * Math.PI * 2;
      const rough = 0.78 + hash2(i * 13 + Math.round(phase * 10), seed, 29) * 0.36;
      const zJit = zFrac === 0 ? 0 : (hash2(i * 5, seed + 4, 11) - 0.45) * 0.16;
      return [
        cx + Math.cos(a) * rx * rScale * rough,
        cy + Math.sin(a) * ry * rScale * rough,
        Math.max(0, cz + rz * Math.max(0, zFrac + zJit)),
      ];
    });
  const r0 = ring(0.98, 0, 0);
  const r1 = ring(1.02, 0.38, 0.25);
  const r2 = ring(0.76, 0.76, 0.55);
  const apex: Vec3 = [
    cx + (hash2(seed, 1, 5) - 0.5) * rx * 0.25,
    cy + (hash2(seed, 2, 7) - 0.5) * ry * 0.25,
    cz + rz,
  ];
  const out: Mesh = [...polygon(r0, rockMat)];
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs;
    out.push(
      ...quad([r0[i]!, r0[j]!, r1[j]!, r1[i]!], rockMat),
      ...quad([r1[i]!, r1[j]!, r2[j]!, r2[i]!], rockMat),
      { v: [r2[i]!, r2[j]!, apex], material: rockMat },
    );
  }
  if (snowCap) {
    // Draped rounded snowcap hugging the rock shoulder & crown.
    const capRing = r2.map(([px, py, pz], i): Vec3 => [
      cx + (px - cx) * 1.14,
      cy + (py - cy) * 1.14,
      Math.max(cz + rz * 0.58, pz - rz * 0.09 + (hash2(i, seed, 53) - 0.5) * 0.03),
    ]);
    const capUpper = r2.map(([px, py, pz]): Vec3 => [
      cx + (px - cx) * 0.72,
      cy + (py - cy) * 0.72,
      pz + rz * 0.14,
    ]);
    const capApex: Vec3 = [apex[0], apex[1], apex[2] + rz * 0.11];
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs;
      out.push(...quad([capRing[i]!, capRing[j]!, capUpper[j]!, capUpper[i]!], SNOW), {
        v: [capUpper[i]!, capUpper[j]!, capApex],
        material: SNOW_CRISP,
      });
    }
  }
  return out;
}

/** Faceted hexagonal/pentagonal glacial crystal shard with angled bevelled chisel tip. */
function crystalShard(
  base: Vec3,
  tip: Vec3,
  radiusX: number,
  radiusY: number,
  sides: number,
  bodyMat: Material,
  edgeMat: Material,
  seed: number,
): Mesh {
  const dx = tip[0] - base[0];
  const dy = tip[1] - base[1];
  const dz = tip[2] - base[2];
  const len = Math.hypot(dx, dy, dz) || 1;
  const dir: Vec3 = [dx / len, dy / len, dz / len];
  const ref: Vec3 = Math.abs(dir[2]) > 0.94 ? [1, 0, 0] : [0, 0, 1];
  const cross = (a: Vec3, b: Vec3): Vec3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const norm = (a: Vec3): Vec3 => {
    const l = Math.hypot(...a) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  };
  const u = norm(cross(dir, ref));
  const v = norm(cross(dir, u));

  const ring = (t: number, scale: number, twist: number): Vec3[] =>
    Array.from({ length: sides }, (_, i) => {
      const a = twist + (i / sides) * Math.PI * 2;
      const facetVar = 0.85 + hash2(i, seed, 31) * 0.28;
      const ca = Math.cos(a) * radiusX * scale * facetVar;
      const sa = Math.sin(a) * radiusY * scale * facetVar;
      return [
        base[0] + dx * t + u[0] * ca + v[0] * sa,
        base[1] + dy * t + u[1] * ca + v[1] * sa,
        Math.max(0, base[2] + dz * t + u[2] * ca + v[2] * sa),
      ];
    });

  const phase = hash2(seed, 5, 19) * Math.PI;
  const rBase = ring(0, 1.05, phase);
  const rMid = ring(0.46, 0.88, phase + 0.04);
  const rShoulder = ring(0.78, 0.56, phase + 0.08);
  const out: Mesh = [];
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    const facetMat = i % 3 === 0 ? edgeMat : bodyMat;
    out.push(
      ...quad([rBase[i]!, rBase[j]!, rMid[j]!, rMid[i]!], facetMat),
      ...quad([rMid[i]!, rMid[j]!, rShoulder[j]!, rShoulder[i]!], facetMat),
      { v: [rShoulder[i]!, rShoulder[j]!, tip], material: i % 2 === 0 ? ICE_PALE : facetMat },
    );
  }
  return out;
}

// ============================================================================
// 1. 10040 Snowy pine tree (height: 4 -> maxZ <= 1.62)
// ============================================================================
function snowyPineTree(): Mesh {
  const out: Mesh = [];

  // Ground snowdrift cushion + exposed spruce root buttresses & textured bark trunk
  out.push(
    ...snowPillow([0, 0, 0], [0.36, 0.34, 0.09], 101, SNOW),
    ...cylinder(0, 0, 0, 0.42, 0.092, 0.068, 9, SPRUCE_BARK),
    ...cylinder(0, 0, 0.38, 1.32, 0.066, 0.022, 8, SPRUCE_BARK),
  );
  for (let r = 0; r < 4; r++) {
    const a = (r / 4) * Math.PI * 2 + 0.4;
    out.push(
      ...beam(
        [Math.cos(a) * 0.06, Math.sin(a) * 0.06, 0.14],
        [Math.cos(a) * 0.19, Math.sin(a) * 0.19, 0.02],
        0.042,
        SPRUCE_BARK,
      ),
    );
  }

  // 6 tiered, scalloped, drooping boreal bough rings draped in thick sculpted snowdrifts
  const tiers: ReadonlyArray<readonly [z: number, radius: number, boughs: number, droop: number]> =
    [
      [0.24, 0.45, 9, 0.13],
      [0.48, 0.39, 9, 0.12],
      [0.71, 0.33, 8, 0.11],
      [0.93, 0.27, 8, 0.095],
      [1.14, 0.2, 7, 0.08],
      [1.32, 0.13, 6, 0.06],
    ];

  for (const [tierIdx, [baseZ, radius, boughs, droop]] of tiers.entries()) {
    const tierPhase = tierIdx * 0.43;
    // Inner shadowed evergreen core cone so no gaps peek through between boughs
    out.push(
      ...cylinder(0, 0, baseZ - 0.02, baseZ + 0.26, radius * 0.72, radius * 0.26, 8, PINE_DEEP, {
        phase: tierPhase,
      }),
    );

    for (let i = 0; i < boughs; i++) {
      const a = tierPhase + (i / boughs) * Math.PI * 2;
      const reach = radius * (0.9 + hash2(i, tierIdx, 19) * 0.18);
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const px = -sa;
      const py = ca;
      const halfW = radius * 0.42 * (8 / boughs) * (0.92 + hash2(i, tierIdx, 7) * 0.16);

      const rootTop: Vec3 = [ca * radius * 0.12, sa * radius * 0.12, baseZ + 0.19];
      const rootBot: Vec3 = [ca * radius * 0.12, sa * radius * 0.12, baseZ + 0.07];
      const midTop: Vec3 = [ca * reach * 0.56, sa * reach * 0.56, baseZ + 0.11];
      const tip: Vec3 = [ca * reach, sa * reach, Math.max(0.06, baseZ - droop * 0.65)];
      const leftF: Vec3 = [
        ca * reach * 0.68 + px * halfW,
        sa * reach * 0.68 + py * halfW,
        Math.max(0.05, baseZ - droop * 0.3),
      ];
      const rightF: Vec3 = [
        ca * reach * 0.68 - px * halfW,
        sa * reach * 0.68 - py * halfW,
        Math.max(0.05, baseZ - droop * 0.3),
      ];

      // Deep evergreen bough underside & side sprays
      out.push(
        ...quad([rootTop, leftF, tip, midTop], PINE_MID),
        ...quad([rootTop, midTop, tip, rightF], PINE_DEEP),
        ...polygon([rootBot, leftF, tip], PINE_DEEP),
        ...polygon([rootBot, tip, rightF], PINE_DEEP),
      );

      // Thick sculpted overhanging snowdrift draped over each evergreen bough
      const snowLift = 0.052 - tierIdx * 0.004;
      const sRoot: Vec3 = [rootTop[0], rootTop[1], rootTop[2] + snowLift * 0.72];
      const sMid: Vec3 = [midTop[0], midTop[1], midTop[2] + snowLift * 1.15];
      const sTip: Vec3 = [ca * reach * 0.94, sa * reach * 0.94, tip[2] + 0.036];
      const sLeft: Vec3 = [
        ca * reach * 0.64 + px * halfW * 0.88,
        sa * reach * 0.64 + py * halfW * 0.88,
        leftF[2] + 0.032,
      ];
      const sRight: Vec3 = [
        ca * reach * 0.64 - px * halfW * 0.88,
        sa * reach * 0.64 - py * halfW * 0.88,
        rightF[2] + 0.032,
      ];
      out.push(
        ...quad([sRoot, sLeft, sTip, sMid], SNOW_CRISP),
        ...quad([sRoot, sMid, sTip, sRight], SNOW),
        // Rounded snow lip thickness hanging over the bough edge
        ...quad([sLeft, leftF, tip, sTip], SNOW_SHADOW),
        ...quad([sTip, tip, rightF, sRight], SNOW_SHADOW),
      );
    }
  }

  // Snow-laden evergreen leader spire at crown (maxZ ≈ 1.56)
  out.push(
    ...cylinder(0, 0, 1.32, 1.51, 0.092, 0.015, 7, PINE_MID),
    ...cylinder(0, 0, 1.37, 1.57, 0.082, 0.005, 7, SNOW_CRISP),
    ...ellipsoid([0, 0, 1.46], [0.075, 0.072, 0.054], SNOW_CRISP, 8),
  );
  return out;
}

// ============================================================================
// 2. 10041 Frosty birch tree (height: 3 -> maxZ <= 1.21)
// ============================================================================
function frostyBirchTree(): Mesh {
  const out: Mesh = [];

  // Frosty snowdrift root mound & subtle icy stones at base
  out.push(
    ...snowPillow([0, 0, 0], [0.35, 0.33, 0.085], 202, SNOW),
    ...sculptedRock([-0.16, 0.14, 0], [0.09, 0.08, 0.065], 204, GRANITE, true),
  );

  // Primary slender curving white-and-charcoal northern birch trunk
  const mainTrunk: TubeStation[] = [
    { at: [-0.04, -0.02, 0], radius: 0.066 },
    { at: [-0.03, -0.01, 0.18], radius: 0.05 },
    { at: [0.0, 0.02, 0.42], radius: 0.041 },
    { at: [0.02, 0.01, 0.68], radius: 0.031 },
    { at: [0.0, -0.01, 0.96], radius: 0.018 },
  ];
  out.push(...curvedTube(mainTrunk, 9, BIRCH_BARK));

  // Secondary graceful leaning companion birch stem
  const sideTrunk: TubeStation[] = [
    { at: [0.05, 0.04, 0], radius: 0.044 },
    { at: [0.09, 0.07, 0.2], radius: 0.034 },
    { at: [0.14, 0.1, 0.46], radius: 0.026 },
    { at: [0.16, 0.11, 0.74], radius: 0.016 },
  ];
  out.push(...curvedTube(sideTrunk, 8, BIRCH_BARK));

  // Delicate arching forked northern birch branches & drooping frosted twigs
  const branches: ReadonlyArray<readonly [Vec3, Vec3, Vec3]> = [
    [
      [0.0, 0.02, 0.44],
      [-0.15, 0.12, 0.64],
      [-0.26, 0.18, 0.74],
    ],
    [
      [0.01, 0.01, 0.54],
      [-0.18, -0.13, 0.74],
      [-0.28, -0.19, 0.84],
    ],
    [
      [0.01, 0.0, 0.64],
      [0.14, -0.15, 0.84],
      [0.23, -0.21, 0.94],
    ],
    [
      [0.01, -0.01, 0.76],
      [-0.1, 0.14, 0.95],
      [-0.18, 0.19, 1.04],
    ],
    [
      [0.0, -0.01, 0.84],
      [0.1, 0.07, 1.0],
      [0.16, 0.11, 1.09],
    ],
    [
      [0.14, 0.1, 0.48],
      [0.25, 0.16, 0.66],
      [0.31, 0.19, 0.74],
    ],
    [
      [0.15, 0.11, 0.62],
      [0.22, -0.04, 0.79],
      [0.28, -0.08, 0.87],
    ],
  ];

  for (const [root, mid, tip] of branches) {
    out.push(
      ...beam(root, mid, 0.024, BIRCH_BARK),
      ...beam(mid, tip, 0.014, GRANITE_DARK),
      // Delicate drooping icy birch twiglet
      ...beam(tip, [tip[0] * 1.12, tip[1] * 1.12, tip[2] - 0.09], 0.009, ICE_PALE),
      ...beam(mid, [mid[0] * 1.16, mid[1] * 1.16, mid[2] + 0.09], 0.01, ICE_PALE),
    );
  }

  // Airy, clustered, organically layered glacial rime foliage crown (tall oval birch silhouette, maxZ ≈ 1.18)
  const tufts: ReadonlyArray<readonly [Vec3, Vec3, number]> = [
    // Lower skirt tufts
    [[-0.22, 0.16, 0.66], [0.14, 0.13, 0.12], 211],
    [[-0.24, -0.16, 0.73], [0.14, 0.13, 0.12], 212],
    [[0.26, 0.16, 0.66], [0.13, 0.12, 0.11], 213],
    [[0.21, -0.18, 0.77], [0.13, 0.12, 0.12], 214],
    [[0.02, 0.21, 0.76], [0.13, 0.12, 0.11], 215],
    // Mid-crown dense overlapping frosted rime clouds
    [[-0.14, 0.06, 0.82], [0.15, 0.14, 0.13], 216],
    [[0.14, 0.05, 0.84], [0.15, 0.14, 0.13], 217],
    [[-0.12, -0.14, 0.87], [0.14, 0.13, 0.13], 218],
    [[0.16, -0.07, 0.89], [0.14, 0.13, 0.12], 219],
    [[0.0, 0.12, 0.92], [0.15, 0.14, 0.13], 220],
    // Upper tapered birch crown spires
    [[-0.11, 0.1, 0.98], [0.13, 0.12, 0.12], 221],
    [[0.1, 0.07, 1.0], [0.12, 0.12, 0.12], 222],
    [[0.04, -0.08, 0.99], [0.13, 0.12, 0.12], 223],
    [[-0.04, -0.02, 1.05], [0.13, 0.12, 0.11], 224],
    [[0.02, 0.02, 1.09], [0.1, 0.095, 0.09], 225], // maxZ ≈ 1.18
  ];

  for (const [pos, rad, seed] of tufts) {
    // Underside delicate icy-blue & wintry sage rime depth
    out.push(
      ...ellipsoid(
        [pos[0], pos[1], pos[2] - rad[2] * 0.22],
        [rad[0] * 0.95, rad[1] * 0.95, rad[2] * 0.72],
        seed % 3 === 0 ? RIME_SAGE : PINE_FROST,
        8,
      ),
      // Upper sculpted glacial frost-rime tuft
      ...snowPillow(
        [pos[0], pos[1], pos[2] - 0.015],
        rad,
        seed,
        seed % 3 === 1 ? ICE_PALE : SNOW_CRISP,
      ),
    );
  }

  return out;
}

// ============================================================================
// 3. 10042 Glacier ice spire (height: 3 -> maxZ <= 1.21)
// ============================================================================
function glacierIceSpire(): Mesh {
  const out: Mesh = [];

  // Frosty wind-sculpted snow mound & dark glacial bedrock collar at base
  out.push(
    ...snowPillow([0, 0, 0], [0.43, 0.41, 0.14], 301, SNOW),
    ...sculptedRock([-0.16, -0.18, 0], [0.16, 0.14, 0.15], 302, GRANITE, true),
    ...sculptedRock([0.2, 0.14, 0], [0.15, 0.13, 0.13], 303, GRANITE, true),
  );

  // Towering central cerulean-and-cyan glacial crystal spire (maxZ = 1.18)
  out.push(
    ...crystalShard([0, 0, 0.06], [0.02, -0.02, 1.18], 0.175, 0.155, 6, ICE_CRYSTAL, ICE_DEEP, 310),
    // Tall flanking crystalline blades leaning outward dramatically
    ...crystalShard(
      [-0.08, 0.07, 0.05],
      [-0.26, 0.22, 0.92],
      0.125,
      0.105,
      5,
      ICE_DEEP,
      ICE_CRYSTAL,
      311,
    ),
    ...crystalShard(
      [0.1, -0.06, 0.05],
      [0.3, -0.18, 0.85],
      0.12,
      0.105,
      6,
      ICE_CRYSTAL,
      ICE_PALE,
      312,
    ),
    ...crystalShard(
      [-0.07, -0.1, 0.05],
      [-0.22, -0.28, 0.74],
      0.11,
      0.095,
      5,
      ICE_PALE,
      ICE_CRYSTAL,
      313,
    ),
    // Lower sharp jutting crystalline shards around the skirt
    ...crystalShard(
      [0.11, 0.11, 0.04],
      [0.34, 0.25, 0.56],
      0.095,
      0.085,
      5,
      ICE_DEEP,
      ICE_PALE,
      314,
    ),
    ...crystalShard(
      [-0.15, 0.0, 0.04],
      [-0.38, 0.02, 0.48],
      0.085,
      0.075,
      5,
      ICE_CRYSTAL,
      ICE_DEEP,
      315,
    ),
    ...crystalShard(
      [0.04, 0.14, 0.04],
      [0.12, 0.36, 0.44],
      0.08,
      0.07,
      5,
      ICE_PALE,
      ICE_CRYSTAL,
      316,
    ),
  );

  // Caught snowdrifts wedged between the crystal roots
  out.push(
    ...snowPillow([0.15, 0.04, 0.06], [0.16, 0.14, 0.09], 320, SNOW_CRISP),
    ...snowPillow([-0.14, 0.13, 0.07], [0.15, 0.12, 0.08], 321, SNOW),
  );

  return out;
}

// ============================================================================
// 4. 10043 Iceberg cluster (height: 2 -> maxZ <= 0.81)
// ============================================================================
function tabularBerg(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  height: number,
  seed: number,
  tiltX = 0,
): Mesh {
  const segs = 6;
  const makeRing = (scale: number, z: number, jitterAmt: number): Vec3[] =>
    Array.from({ length: segs }, (_, i) => {
      const a = (i / segs) * Math.PI * 2 + hash2(seed, 2, 13) * 0.8;
      const rough = 0.8 + hash2(i * 11, seed, 23) * jitterAmt;
      const px = cx + Math.cos(a) * rx * scale * rough;
      const py = cy + Math.sin(a) * ry * scale * rough;
      const slope = z > 0.03 ? (px - cx) * tiltX : 0;
      return [px, py, Math.max(0, z + slope)];
    });
  // Steep sheer angular ice cliffs rising to a crisp flat tabular snow plateau
  const base = makeRing(1.06, 0.01, 0.34);
  const shelf = makeRing(1.02, height * 0.44, 0.3);
  const rim = makeRing(0.95, height * 0.88, 0.26);
  const snowLip = rim.map(([px, py, pz]): Vec3 => [
    cx + (px - cx) * 0.92,
    cy + (py - cy) * 0.92,
    Math.max(0.02, pz + Math.min(0.055, height * 0.12)),
  ]);

  const out: Mesh = [];
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs;
    out.push(
      // Deep glacial-blue sheared lower ice face
      ...quad([base[i]!, base[j]!, shelf[j]!, shelf[i]!], i % 3 === 0 ? ICE_CRYSTAL : ICE_DEEP),
      // Bright translucent cyan faceted upper cliff wall
      ...quad([shelf[i]!, shelf[j]!, rim[j]!, rim[i]!], i % 2 === 0 ? ICE_CRYSTAL : ICE_PALE),
      // Crisp wind-carved snow cornice edge
      ...quad([rim[i]!, rim[j]!, snowLip[j]!, snowLip[i]!], SNOW),
    );
  }
  out.push(...polygon(snowLip, SNOW_CRISP));
  return out;
}

function icebergCluster(): Mesh {
  const out: Mesh = [];

  // Angular frozen drift-ice shelf / floe aprons at waterline (z = 0..0.06)
  out.push(
    ...tabularBerg(0.0, 0.0, 0.44, 0.41, 0.065, 400),
    ...tabularBerg(0.24, -0.22, 0.2, 0.16, 0.11, 405, 0.12),
    ...tabularBerg(-0.24, 0.23, 0.19, 0.15, 0.13, 406, -0.1),
  );

  // Main dramatic broad tabular arctic iceberg with stepped glacier terrace (maxZ ≈ 0.74)
  out.push(...tabularBerg(-0.1, -0.08, 0.31, 0.25, 0.65, 401, -0.18));
  // Stepped mid-height tabular shelf jutting forward
  out.push(...tabularBerg(0.14, 0.12, 0.24, 0.2, 0.39, 402, 0.14));
  // Secondary angular tilted tabular floe
  out.push(...tabularBerg(0.22, -0.16, 0.17, 0.14, 0.28, 403, 0.22));
  // Sharp jagged glacial pressure-ridge fin along the back edge (maxZ ≈ 0.76)
  out.push(
    ...crystalShard(
      [-0.16, -0.14, 0.34],
      [-0.21, -0.19, 0.76],
      0.1,
      0.065,
      5,
      ICE_CRYSTAL,
      ICE_PALE,
      408,
    ),
    ...crystalShard(
      [-0.02, -0.18, 0.28],
      [0.02, -0.24, 0.62],
      0.08,
      0.055,
      5,
      ICE_DEEP,
      ICE_CRYSTAL,
      409,
    ),
  );

  return out;
}

// ============================================================================
// 5. 10044 Snow-capped boulders (height: 2 -> maxZ <= 0.81)
// ============================================================================
function snowCappedBoulders(): Mesh {
  const out: Mesh = [];

  // Soft snowdrift floor linking the tundra boulder cluster
  out.push(...snowPillow([0, 0, 0], [0.44, 0.42, 0.09], 501, SNOW));

  // Primary rugged dark granite crag with thick rounded snowcap (maxZ ≈ 0.75)
  out.push(...sculptedRock([-0.06, -0.05, 0.02], [0.31, 0.27, 0.65], 510, GRANITE, true));
  // Secondary sturdy granite boulder on +x/+y flank with snowcap
  out.push(...sculptedRock([0.2, 0.14, 0.01], [0.22, 0.2, 0.45], 511, GRANITE, true));
  // Flanking dark stone crag on -x/+y
  out.push(...sculptedRock([-0.22, 0.19, 0.01], [0.18, 0.17, 0.36], 512, GRANITE_DARK, true));
  // Low angular scree stones peeking through snowdrifts
  out.push(
    ...sculptedRock([0.23, -0.21, 0], [0.15, 0.13, 0.24], 513, GRANITE, true),
    ...sculptedRock([-0.24, -0.22, 0], [0.14, 0.12, 0.2], 514, GRANITE_DARK, false),
  );

  // Soft windblown snowdrifts nestled in the crevices between rocks
  out.push(
    ...snowPillow([0.09, 0.04, 0.06], [0.19, 0.16, 0.13], 520, SNOW_CRISP),
    ...snowPillow([-0.08, 0.21, 0.04], [0.16, 0.13, 0.11], 521, SNOW),
    ...snowPillow([0.1, -0.19, 0.03], [0.15, 0.12, 0.1], 522, SNOW_CRISP),
  );

  return out;
}

// ============================================================================
// 6. 10045 Arctic igloo (directional: true, shelter, height: 2 -> maxZ <= 0.81)
// ============================================================================
function arcticIgloo(): Mesh {
  const out: Mesh = [];

  // Packed snow apron base
  out.push(...snowPillow([-0.03, 0, 0], [0.45, 0.44, 0.055], 601, SNOW));

  // Classic plump hemispherical snow-block igloo dome (centered at x = -0.07)
  const cx = -0.07;
  const cy = 0;
  const domeR = 0.375;
  const domeH = 0.55;
  const courses = 8;
  const domeProfile: Array<readonly [number, number, Material]> = [
    [0.03, domeR * 1.02, IGLOO_BLOCKS],
  ];
  for (let c = 1; c <= courses; c++) {
    const t = c / courses;
    const phi = t * Math.PI * 0.485;
    const z = 0.03 + Math.sin(phi) * domeH;
    const r = Math.cos(phi) * domeR;
    domeProfile.push([z, Math.max(0.055, r), IGLOO_BLOCKS]);
  }
  out.push(...turn(cx, cy, domeProfile, 14));

  // Carved apex smoke-vent collar & snow cap ring (maxZ ≈ 0.63)
  out.push(
    ...cylinder(cx, cy, 0.56, 0.615, 0.084, 0.076, 10, SNOW_CRISP, { capTop: false }),
    ...cylinder(cx, cy, 0.58, 0.625, 0.054, 0.054, 10, CAVE_GLOOM, { capTop: true }),
    ...ellipsoid([cx - 0.03, -0.02, 0.605], [0.115, 0.105, 0.026], SNOW_CRISP, 10),
  );

  // Projecting arched snow-block tunnel entrance extending along +x (generous inviting arch!)
  const archCount = 9;
  const tunnelX0 = 0.14;
  const tunnelX1 = 0.455;
  const outerR = 0.235;
  const innerR = 0.165;
  const springZ = 0.035;

  // Build 3 stepped snow-block arch rings along +x so tunnel block seams pop cleanly
  for (let ringIdx = 0; ringIdx < 3; ringIdx++) {
    const x0 = tunnelX0 + (ringIdx * (tunnelX1 - tunnelX0)) / 3;
    const x1 = tunnelX0 + ((ringIdx + 0.94) * (tunnelX1 - tunnelX0)) / 3;
    const rScale = 1 - ringIdx * 0.03;
    for (let i = 0; i < archCount; i++) {
      const a0 = ((i + 0.04) / archCount) * Math.PI;
      const a1 = ((i + 0.96) / archCount) * Math.PI;
      const sec = (a: number): Vec3[] => {
        const yIn = Math.cos(a) * innerR * rScale;
        const zIn = springZ + Math.sin(a) * innerR * rScale * 1.26;
        const yOut = Math.cos(a) * outerR * rScale;
        const zOut = springZ + Math.sin(a) * outerR * rScale * 1.26;
        return [
          [x0, yIn, zIn],
          [x0, yOut, zOut],
          [x1, yOut, zOut],
          [x1, yIn, zIn],
          [x0, yIn, zIn],
        ];
      };
      const sA = sec(a0);
      const sB = sec(a1);
      const blockMat = (i + ringIdx) % 3 === 0 ? SNOW_CRISP : IGLOO_BLOCKS;
      out.push(
        ...loft(sA, sB, blockMat),
        ...polygon(sA.slice(0, 4), blockMat),
        ...polygon(sB.slice(0, 4), blockMat),
      );
    }
  }

  // Snowdrift ridge topping the entrance tunnel
  out.push(...snowPillow([0.29, 0, 0.3], [0.16, 0.15, 0.075], 605, SNOW_CRISP));

  // Warm cozy glowing amber interior arched doorway inset inside the tunnel mouth
  const doorRing = Array.from({ length: 9 }, (_, i): Vec3 => {
    const a = (i / 8) * Math.PI;
    return [0.365, Math.cos(a) * (innerR * 0.94), springZ + Math.sin(a) * (innerR * 1.18)];
  });
  const flameRing = Array.from({ length: 9 }, (_, i): Vec3 => {
    const a = (i / 8) * Math.PI;
    return [0.38, Math.cos(a) * (innerR * 0.58), springZ + 0.015 + Math.sin(a) * (innerR * 0.72)];
  });
  out.push(
    ...polygon(
      [[0.365, innerR * 0.94, springZ], ...doorRing, [0.365, -innerR * 0.94, springZ]],
      AMBER_GLOW,
    ),
    ...polygon(
      [
        [0.38, innerR * 0.58, springZ + 0.015],
        ...flameRing,
        [0.38, -innerR * 0.58, springZ + 0.015],
      ],
      FLAME_GLOW,
    ),
    // Subtle warm threshold floor snow glow spilling out of the tunnel
    ...box([0.28, -0.13, 0.02], [0.445, 0.13, 0.055], AMBER_GLOW),
  );

  // Handcrafted spare cut glacial ice blocks stacked beside the igloo flank
  out.push(
    ...orientedBox(-0.26, 0.32, 0.03, 0.14, 0.09, 0.08, 0.28, ICE_PALE),
    ...orientedBox(-0.14, 0.35, 0.03, 0.13, 0.085, 0.075, -0.15, IGLOO_BLOCKS),
    ...orientedBox(-0.22, 0.33, 0.11, 0.12, 0.08, 0.07, 0.12, ICE_CRYSTAL),
  );

  return out;
}

// ============================================================================
// 7. 10046 Ice cave den (footprint: [2, 1], directional: true, shelter, height: 3 -> maxZ <= 1.21)
//    x spans [-0.47, 1.47] centered at x = 0.5; y spans [-0.47, 0.47]
//    Grand cavern mouth opens toward +y!
// ============================================================================
function iceCaveDen(): Mesh {
  const out: Mesh = [];

  // Frozen snow-and-slate cavern foundation spanning both tiles (kept strictly inside X[-0.47,1.47] Y[-0.47,0.47])
  out.push(
    ...box([-0.42, -0.4, 0], [1.42, 0.38, 0.065], SNOW_SHADOW),
    ...snowPillow([0.5, 0.02, 0], [0.92, 0.39, 0.085], 701, SNOW),
    ...snowPillow([0.1, -0.26, 0], [0.38, 0.17, 0.12], 702, SNOW),
    ...snowPillow([0.9, -0.26, 0], [0.38, 0.17, 0.12], 703, SNOW),
    // Recessed dark sheltered den interior floor & deep shadow back wall
    ...box([-0.14, -0.26, 0.05], [1.14, 0.26, 0.095], CAVE_GLOOM),
    ...box([-0.16, -0.32, 0.06], [1.16, -0.16, 0.72], CAVE_GLOOM),
  );

  // Rugged granite & slate rock mountain walls framing the left, right, and rear cavern ridge
  // Left buttress pillar (around x = -0.25)
  out.push(
    ...sculptedRock([-0.24, 0.06, 0.02], [0.2, 0.28, 0.76], 710, GRANITE, true),
    ...sculptedRock([-0.2, -0.22, 0.02], [0.22, 0.21, 0.92], 711, GRANITE_DARK, true),
    ...sculptedRock([-0.31, 0.25, 0.01], [0.13, 0.14, 0.38], 712, GRANITE, true),
  );
  // Right buttress pillar (around x = 1.25)
  out.push(
    ...sculptedRock([1.24, 0.06, 0.02], [0.2, 0.28, 0.8], 713, GRANITE, true),
    ...sculptedRock([1.2, -0.22, 0.02], [0.22, 0.21, 0.95], 714, GRANITE_DARK, true),
    ...sculptedRock([1.31, 0.24, 0.01], [0.13, 0.15, 0.42], 715, GRANITE, true),
  );
  // Solid rear rocky mountain spine along -y (so the cavern is a true enclosed shelter from behind)
  out.push(
    ...sculptedRock([0.14, -0.26, 0.02], [0.32, 0.17, 0.94], 716, GRANITE, true),
    ...sculptedRock([0.52, -0.27, 0.02], [0.36, 0.17, 1.0], 717, GRANITE_DARK, true),
    ...sculptedRock([0.88, -0.26, 0.02], [0.32, 0.17, 0.92], 718, GRANITE, true),
  );

  // Sweeping faceted crystalline glacial ice roof arch spanning the 2-tile cavern opening
  const archSegments = 12;
  const cx = 0.5;
  const spanX = 0.72;
  const springZ = 0.24;
  const archRise = 0.62;
  const thick = 0.2;

  for (let i = 0; i < archSegments; i++) {
    const a0 = (i / archSegments) * Math.PI;
    const a1 = ((i + 1) / archSegments) * Math.PI;
    const jitter0 = (hash2(i, 7, 31) - 0.5) * 0.05;
    const jitter1 = (hash2(i + 1, 7, 31) - 0.5) * 0.05;
    const sec = (a: number, j: number): Vec3[] => {
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const xIn = cx - ca * (spanX - 0.04);
      const zIn = springZ + sa * archRise;
      const xOut = cx - ca * (spanX + thick);
      const zOut = springZ + sa * (archRise + thick + j);
      return [
        [xIn, -0.22, zIn],
        [xOut, -0.28, zOut],
        [xOut, 0.36, zOut - 0.03],
        [xIn, 0.31, zIn],
        [xIn, -0.22, zIn],
      ];
    };
    const sA = sec(a0, jitter0);
    const sB = sec(a1, jitter1);
    const archMat = i % 3 === 0 ? ICE_DEEP : i % 2 === 0 ? ICE_CRYSTAL : ICE_PALE;
    out.push(...loft(sA, sB, archMat));
    if (i === 0) out.push(...polygon(sA.slice(0, 4), ICE_DEEP));
    if (i === archSegments - 1) out.push(...polygon(sB.slice(0, 4), ICE_DEEP));
  }

  // Sculpted snowdrifts blanketing the top of the glacial cave arch
  out.push(
    ...snowPillow([0.16, 0.04, 0.8], [0.36, 0.34, 0.18], 730, SNOW),
    ...snowPillow([0.52, 0.02, 0.88], [0.42, 0.34, 0.2], 731, SNOW_CRISP),
    ...snowPillow([0.88, 0.04, 0.8], [0.36, 0.32, 0.18], 732, SNOW),
  );

  // Dramatic crystalline ice shards erupting along the cavern crest (maxZ ≈ 1.18)
  out.push(
    ...crystalShard(
      [0.46, -0.08, 0.82],
      [0.41, -0.12, 1.18],
      0.12,
      0.1,
      6,
      ICE_CRYSTAL,
      ICE_PALE,
      740,
    ),
    ...crystalShard(
      [0.62, -0.1, 0.8],
      [0.74, -0.15, 1.14],
      0.1,
      0.09,
      5,
      ICE_DEEP,
      ICE_CRYSTAL,
      741,
    ),
    ...crystalShard(
      [0.22, -0.06, 0.74],
      [0.1, -0.12, 1.07],
      0.095,
      0.085,
      5,
      ICE_PALE,
      ICE_CRYSTAL,
      742,
    ),
    ...crystalShard(
      [0.96, -0.04, 0.72],
      [1.12, -0.1, 1.02],
      0.09,
      0.08,
      5,
      ICE_CRYSTAL,
      ICE_DEEP,
      743,
    ),
    // Flanking entrance ice crystal accents
    ...crystalShard(
      [-0.32, 0.2, 0.06],
      [-0.39, 0.29, 0.5],
      0.072,
      0.062,
      5,
      ICE_CRYSTAL,
      ICE_PALE,
      744,
    ),
    ...crystalShard(
      [1.32, 0.2, 0.06],
      [1.39, 0.29, 0.54],
      0.075,
      0.062,
      5,
      ICE_DEEP,
      ICE_CRYSTAL,
      745,
    ),
  );

  // Glistening row of varied-length blue-white hanging icicles along the entire arched cavern brow!
  const icicleCount = 11;
  for (let i = 0; i < icicleCount; i++) {
    const a = ((i + 0.8) / (icicleCount + 0.6)) * Math.PI;
    const ix = cx - Math.cos(a) * (spanX - 0.06);
    const topZ = springZ + Math.sin(a) * archRise + 0.04;
    const dropLen = 0.14 + (i % 3) * 0.065 + Math.sin(a) * 0.07;
    out.push(...icicle(ix, 0.32, topZ, dropLen, 0.024 + (i % 2) * 0.006));
  }

  return out;
}

// ============================================================================
// 8. 10047 Jolly snowman (directional: true, height: 2 -> maxZ <= 0.81)
//    Faces +x (carrot nose, coal face & buttons toward +x; scarf trails toward +y)
// ============================================================================
function jollySnowman(): Mesh {
  const out: Mesh = [];

  // Trampled snow base drift
  out.push(...snowPillow([0, 0, 0], [0.34, 0.33, 0.065], 801, SNOW));

  // Charming plump 3-tier snowman body
  out.push(
    ...ellipsoid([0, 0, 0.19], [0.24, 0.235, 0.175], SNOW, 13),
    ...ellipsoid([0.006, 0, 0.405], [0.185, 0.18, 0.145], SNOW_CRISP, 12),
    ...ellipsoid([0.015, 0, 0.57], [0.135, 0.132, 0.115], SNOW_CRISP, 12),
  );

  // Bright red scarf wrapped snugly around neck + cheerful trailing tail fluttering toward +y
  out.push(
    ...cylinder(0.01, 0, 0.475, 0.528, 0.156, 0.146, 12, SCARF_RED),
    ...cylinder(0.01, 0, 0.488, 0.506, 0.16, 0.156, 12, SCARF_DARK),
    // Scarf knot on the +x/+y side
    ...ellipsoid([0.115, 0.115, 0.495], [0.052, 0.048, 0.042], SCARF_RED, 8),
  );
  // Flowing curved scarf tail trailing to the +y side with gold/white fringed tip
  const tailUpper: Vec3[] = [
    [0.105, 0.135, 0.505],
    [0.14, 0.21, 0.46],
    [0.145, 0.295, 0.415],
    [0.125, 0.355, 0.385],
  ];
  const tailLower: Vec3[] = tailUpper.map(([x, y, z]) => [x - 0.04, y, z - 0.068]);
  out.push(
    ...loft(tailUpper, tailLower, SCARF_RED),
    ...line(tailUpper, 0.022, SCARF_RED),
    ...line(tailLower, 0.022, SCARF_DARK),
    // Scarf stripe & tassels
    ...beam([0.12, 0.32, 0.398], [0.095, 0.32, 0.338], 0.02, CANVAS_LIGHT),
    ...beam([0.125, 0.355, 0.38], [0.118, 0.395, 0.358], 0.015, ROPE_GOLD),
    ...beam([0.105, 0.355, 0.35], [0.098, 0.392, 0.326], 0.015, ROPE_GOLD),
  );

  // Tapered orange carrot nose pointing briskly along +x
  out.push(
    ...rotateY(
      cylinder(0.135, 0, 0.568, 0.665, 0.027, 0.004, 8, CARROT),
      Math.PI / 2,
      0.135,
      0.568,
    ),
  );

  // Crisp coal eyes + 5-dot curved coal smile on +x face
  for (const sy of [-1, 1]) {
    out.push(...ellipsoid([0.135, sy * 0.052, 0.605], [0.022, 0.022, 0.022], COAL, 7));
  }
  for (let i = -2; i <= 2; i++) {
    const sy = i * 0.027;
    const sz = 0.532 + i * i * 0.0055;
    out.push(...ellipsoid([0.138 - Math.abs(i) * 0.007, sy, sz], [0.015, 0.015, 0.015], COAL, 6));
  }

  // 3 coal buttons down the belly (+x front)
  for (const [bx, bz] of [
    [0.188, 0.425],
    [0.215, 0.315],
    [0.236, 0.215],
  ] as const) {
    out.push(...ellipsoid([bx, 0, bz], [0.024, 0.024, 0.024], COAL, 7));
  }

  // Expressive forked twig arms raised cheerfully on both sides (-y / +y)
  for (const sy of [-1, 1]) {
    out.push(
      ...line(
        [
          [0.01, sy * 0.15, 0.42],
          [0.04, sy * 0.28, 0.49],
          [0.07, sy * 0.39, 0.575],
        ],
        0.024,
        WOOD_SLED,
      ),
      // Forked twig fingers
      ...beam([0.05, sy * 0.32, 0.52], [0.08, sy * 0.36, 0.615], 0.016, WOOD_SLED),
      ...beam([0.06, sy * 0.35, 0.545], [0.11, sy * 0.42, 0.545], 0.014, WOOD_SLED),
    );
  }

  // Classic dark top hat tilted jauntily on head with red ribbon band & holly sprig (maxZ ≈ 0.79)
  const hat: Mesh = [
    ...turn(
      0.015,
      0,
      [
        [0.648, 0.165, HAT_DARK],
        [0.668, 0.168, HAT_DARK],
        [0.672, 0.102, SCARF_RED],
        [0.706, 0.106, SCARF_RED],
        [0.71, 0.104, HAT_DARK],
        [0.788, 0.118, HAT_DARK],
      ],
      12,
    ),
    // Holly leaves & bright red berry tucked into the hatband (+x/+y side)
    ...orientedBox(0.11, 0.065, 0.688, 0.042, 0.024, 0.028, 0.45, HOLLY_GREEN),
    ...orientedBox(0.102, 0.09, 0.696, 0.036, 0.022, 0.024, -0.3, HOLLY_GREEN),
    ...ellipsoid([0.125, 0.078, 0.698], [0.018, 0.018, 0.018], SCARF_RED, 6),
    // Tiny dusting of snow on the hat crown
    ...ellipsoid([0.0, -0.015, 0.785], [0.085, 0.078, 0.018], SNOW_CRISP, 9),
  ];
  out.push(...rotateX(hat, 0.11, 0, 0.66));

  return out;
}

// ============================================================================
// 9. 10048 Inukshuk stone cairn (habitat: 'rock', directional: true, height: 2 -> maxZ <= 0.81)
//    Broad silhouette spans along y, facing +x
// ============================================================================
function stoneSlab(
  cx: number,
  cy: number,
  z0: number,
  rx: number,
  ry: number,
  thick: number,
  seed: number,
  mat: Material,
  snowTop = false,
): Mesh {
  const segs = 8;
  const ring = (scale: number, z: number): Vec3[] =>
    Array.from({ length: segs }, (_, i) => {
      const a = (i / segs) * Math.PI * 2;
      const rough = 0.86 + hash2(i * 9, seed, 37) * 0.24;
      return [cx + Math.cos(a) * rx * scale * rough, cy + Math.sin(a) * ry * scale * rough, z];
    });
  const bot = ring(0.95, z0);
  const mid = ring(1.03, z0 + thick * 0.5);
  const top = ring(0.9, z0 + thick);
  const out: Mesh = [...polygon(bot, mat), ...polygon(top, mat)];
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs;
    out.push(
      ...quad([bot[i]!, bot[j]!, mid[j]!, mid[i]!], mat),
      ...quad([mid[i]!, mid[j]!, top[j]!, top[i]!], mat),
    );
  }
  if (snowTop) {
    const snowH = Math.min(0.042, thick * 0.45);
    const sTop = ring(0.76, z0 + thick + snowH);
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs;
      out.push(...quad([top[i]!, top[j]!, sTop[j]!, sTop[i]!], SNOW));
    }
    out.push(...polygon(sTop, SNOW_CRISP));
  }
  return out;
}

function inukshukCairn(): Mesh {
  const out: Mesh = [];

  // Frosty tundra snow & cobble gravel plinth
  out.push(
    ...snowPillow([0, 0, 0], [0.36, 0.42, 0.07], 901, SNOW),
    ...stoneSlab(0.14, 0.28, 0.01, 0.1, 0.08, 0.055, 902, GRANITE_DARK, true),
    ...stoneSlab(-0.14, -0.27, 0.01, 0.09, 0.08, 0.05, 903, SLATE, true),
  );

  // Two stacked-slate leg pillars leaving a clean open window gap between them
  for (const [legIdx, ly] of [-0.135, 0.135].entries()) {
    const s = 910 + legIdx * 10;
    out.push(
      ...stoneSlab(0, ly, 0.03, 0.115, 0.088, 0.095, s + 1, GRANITE_DARK, false),
      ...stoneSlab(0.005, ly * 0.96, 0.12, 0.105, 0.082, 0.09, s + 2, SLATE, false),
      ...stoneSlab(-0.005, ly * 0.93, 0.205, 0.108, 0.084, 0.09, s + 3, GRANITE, false),
    );
  }

  // Broad horizontal hip/pelvis lintel stone bridging across both legs
  out.push(...stoneSlab(0, 0, 0.29, 0.125, 0.245, 0.1, 930, SLATE, true));

  // Tapered torso stone
  out.push(...stoneSlab(0, 0, 0.385, 0.115, 0.165, 0.105, 931, GRANITE, false));

  // Wide outstretched arm slabs spanning along -y and +y (signature Inukshuk landmark arms!)
  out.push(
    ...stoneSlab(0, 0, 0.485, 0.11, 0.395, 0.088, 932, SLATE, true),
    // Slight secondary stepped extension stones at each arm tip for organic stacked feel
    ...stoneSlab(0.005, -0.31, 0.495, 0.085, 0.12, 0.068, 933, GRANITE_DARK, true),
    ...stoneSlab(-0.005, 0.31, 0.495, 0.085, 0.12, 0.068, 934, GRANITE, true),
  );

  // Upper shoulder collar stone + balanced rounded-hexagonal head stone (maxZ ≈ 0.78)
  out.push(
    ...stoneSlab(0, 0, 0.568, 0.098, 0.145, 0.072, 935, GRANITE_DARK, false),
    ...stoneSlab(0, 0, 0.635, 0.095, 0.102, 0.108, 936, SLATE, true),
  );

  return out;
}

// ============================================================================
// 10. 10049 Arctic wooden sled (directional: true, height: 1 -> maxZ <= 0.405)
//     Curved bow runners point toward +x; driving handlebar at -x
// ============================================================================
function arcticWoodenSled(): Mesh {
  const out: Mesh = [];

  // Subtle snow runners tracks underneath
  out.push(...snowPillow([0.02, 0, 0], [0.43, 0.32, 0.025], 1001, SNOW));

  // Pair of curved timber-and-iron expedition runners along y = ±0.195
  for (const sy of [-1, 1]) {
    const ry = sy * 0.195;
    // Lower dark forged iron runner shoe (z = 0.012..0.03)
    out.push(
      ...line(
        [
          [-0.41, ry, 0.018],
          [0.24, ry, 0.018],
          [0.34, ry, 0.048],
          [0.41, ry, 0.125],
          [0.43, ry, 0.215],
        ],
        0.024,
        IRON,
      ),
      // Upper laminated hardwood runner blade
      ...line(
        [
          [-0.41, ry, 0.042],
          [0.24, ry, 0.042],
          [0.335, ry, 0.072],
          [0.398, ry, 0.145],
          [0.415, ry, 0.228],
          [0.355, ry, 0.245],
        ],
        0.032,
        WOOD_SLED,
      ),
      // Vertical stanchion struts supporting the cargo deck
      ...beam([-0.3, ry, 0.045], [-0.3, ry, 0.125], 0.032, WOOD_SLED),
      ...beam([-0.03, ry, 0.045], [-0.03, ry, 0.125], 0.032, WOOD_SLED),
      ...beam([0.21, ry, 0.045], [0.21, ry, 0.125], 0.032, WOOD_SLED),
      // Side cargo basket rails
      ...line(
        [
          [-0.36, ry, 0.125],
          [0.28, ry, 0.125],
          [0.36, ry, 0.235],
        ],
        0.026,
        TIMBER_SLED,
      ),
      ...beam([-0.34, ry, 0.21], [0.24, ry, 0.21], 0.022, TIMBER_SLED),
      ...beam([-0.14, ry, 0.125], [-0.14, ry, 0.21], 0.022, WOOD_SLED),
      ...beam([0.08, ry, 0.125], [0.08, ry, 0.21], 0.022, WOOD_SLED),
      // Swept rear driving handlebar uprights at -x (maxZ ≈ 0.39)
      ...line(
        [
          [-0.33, ry, 0.125],
          [-0.37, ry, 0.27],
          [-0.4, ry, 0.378],
        ],
        0.028,
        WOOD_SLED,
      ),
    );
  }

  // Cross-members: front curved brush-bow, deck slats, and rear handlebar crossbar
  out.push(
    ...beam([0.415, -0.2, 0.225], [0.415, 0.2, 0.225], 0.028, IRON),
    ...beam([-0.4, -0.205, 0.378], [-0.4, 0.205, 0.378], 0.03, TIMBER_SLED),
    ...beam([-0.36, -0.195, 0.25], [-0.36, 0.195, 0.25], 0.022, WOOD_SLED),
  );
  // Slatted hardwood cargo deck (7 crisp slats)
  for (let i = 0; i < 7; i++) {
    const x = -0.31 + i * 0.095;
    out.push(
      ...box(
        [x - 0.032, -0.195, 0.115],
        [x + 0.032, 0.195, 0.142],
        i % 2 ? TIMBER_SLED : WOOD_SLED,
      ),
    );
  }

  // Bundled canvas expedition supply packs strapped securely onto the deck
  out.push(
    // Rear large canvas pack
    ...box([-0.28, -0.155, 0.142], [-0.03, 0.155, 0.275], CANVAS_LIGHT),
    ...ellipsoid([-0.155, 0, 0.265], [0.125, 0.152, 0.055], CANVAS_LIGHT, 10),
    // Front khaki supply crate/duffel
    ...box([-0.01, -0.145, 0.142], [0.19, 0.145, 0.245], CANVAS_TAN),
    ...ellipsoid([0.09, 0, 0.238], [0.1, 0.14, 0.042], CANVAS_TAN, 10),
    // Rolled crimson expedition wool blanket atop the rear pack
    ...rotateX(cylinder(-0.18, 0, 0.295, 0.295, 0.058, 0.058, 8, SCARF_RED), Math.PI / 2, 0, 0.295),
    ...orientedBox(-0.18, 0, 0.292, 0.105, 0.29, 0.088, 0, SCARF_RED),
    // Leather lashing straps cinching both packs down to the sled rails
    ...box([-0.22, -0.165, 0.14], [-0.195, 0.165, 0.385], WOOD_SLED),
    ...box([-0.12, -0.165, 0.14], [-0.095, 0.165, 0.325], WOOD_SLED),
    ...box([0.075, -0.155, 0.14], [0.1, 0.155, 0.288], WOOD_SLED),
  );

  // Coiled hemp expedition rope perched on the front-left deck
  for (let r = 0; r < 3; r++) {
    const z = 0.248 + r * 0.022;
    out.push(
      ...cylinder(0.08, -0.06, z, z + 0.02, 0.068 - r * 0.008, 0.064 - r * 0.008, 10, ROPE_GOLD, {
        capTop: r === 2,
      }),
    );
  }

  // Gleaming brass expedition lantern lashed at the front bow (+x)
  out.push(
    ...turn(
      0.27,
      0.07,
      [
        [0.142, 0.056, BRASS],
        [0.172, 0.052, BRASS],
        [0.258, 0.044, FLAME_GLOW],
        [0.268, 0.056, BRASS],
        [0.302, 0.022, BRASS],
      ],
      8,
    ),
    // Tiny brass lantern bail handle & frame posts
    ...beam([0.27, 0.025, 0.17], [0.27, 0.025, 0.265], 0.012, IRON),
    ...beam([0.27, 0.115, 0.17], [0.27, 0.115, 0.265], 0.012, IRON),
  );

  return out;
}

// ============================================================================
// 11. 10050 Frozen lantern post (height: 2 -> maxZ <= 0.81)
//     Wrought-iron expedition lamp post with snow cap, icicles & warm amber beacon
// ============================================================================
function frozenLanternPost(): Mesh {
  const out: Mesh = [];

  // Octagonal snow-dusted granite pedestal plinth
  out.push(
    ...snowPillow([0, 0, 0], [0.28, 0.28, 0.055], 1101, SNOW),
    ...cylinder(0, 0, 0, 0.095, 0.185, 0.162, 8, GRANITE),
    ...cylinder(0, 0, 0.092, 0.122, 0.175, 0.155, 8, SNOW_CRISP),
    // Forged wrought-iron base collar & scrolled foot buttresses
    ...turn(
      0,
      0,
      [
        [0.115, 0.112, IRON],
        [0.175, 0.072, IRON],
        [0.215, 0.056, STEEL_TRIM],
        [0.245, 0.044, IRON],
        [0.445, 0.036, IRON],
        [0.475, 0.058, STEEL_TRIM],
        [0.505, 0.046, IRON],
      ],
      10,
    ),
  );

  // 4 wrought-iron base buttresses & ornate scrolled cross-brackets under the lamp head
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    out.push(
      ...beam([ca * 0.13, sa * 0.13, 0.11], [ca * 0.045, sa * 0.045, 0.24], 0.024, IRON),
      ...line(
        [
          [ca * 0.035, sa * 0.035, 0.42],
          [ca * 0.115, sa * 0.115, 0.465],
          [ca * 0.125, sa * 0.125, 0.515],
        ],
        0.02,
        IRON,
      ),
    );
  }

  // Hexagonal glazed expedition lantern cage with warm glowing amber beacon (z = 0.51..0.72)
  out.push(
    // Lower iron lantern gallery tray
    ...cylinder(0, 0, 0.502, 0.535, 0.105, 0.138, 6, IRON),
    // Warm amber outer glow panes + bright golden inner flame heart
    ...cylinder(0, 0, 0.535, 0.678, 0.104, 0.124, 6, AMBER_GLOW, { capTop: false }),
    ...ellipsoid([0, 0, 0.605], [0.068, 0.068, 0.058], FLAME_GLOW, 8),
    // Stepped overhanging wrought-iron lantern hood
    ...cylinder(0, 0, 0.676, 0.71, 0.175, 0.145, 6, IRON),
    ...cylinder(0, 0, 0.708, 0.752, 0.132, 0.048, 6, STEEL_TRIM),
    // Finial spike
    ...cylinder(0, 0, 0.745, 0.798, 0.024, 0.008, 6, IRON),
  );

  // 6 corner iron lantern cage ribs + hanging crystalline icicles around the frozen eaves!
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    out.push(
      ...beam([ca * 0.112, sa * 0.112, 0.525], [ca * 0.132, sa * 0.132, 0.684], 0.02, IRON),
      // Crisp translucent icicles dripping from each corner of the frozen hood
      ...icicle(ca * 0.165, sa * 0.165, 0.68, 0.088 + (i % 3) * 0.038, 0.017),
    );
  }

  // Sculpted thick snow cap perched warmly atop the lantern roof (maxZ ≈ 0.80)
  out.push(
    ...snowPillow([0, 0, 0.705], [0.165, 0.16, 0.088], 1110, SNOW_CRISP),
    ...ellipsoid([0, 0, 0.785], [0.042, 0.042, 0.018], SNOW_CRISP, 8),
  );

  return out;
}

export const ARCTIC_BIOME_MODELS: Readonly<Record<string, () => Mesh>> = {
  'snowy-pine-tree': snowyPineTree,
  'frosty-birch-tree': frostyBirchTree,
  'glacier-ice-spire': glacierIceSpire,
  'iceberg-cluster': icebergCluster,
  'snow-capped-boulders': snowCappedBoulders,
  'arctic-igloo': arcticIgloo,
  'ice-cave-den': iceCaveDen,
  'jolly-snowman': jollySnowman,
  'inukshuk-cairn': inukshukCairn,
  'arctic-wooden-sled': arcticWoodenSled,
  'frozen-lantern-post': frozenLanternPost,
};
