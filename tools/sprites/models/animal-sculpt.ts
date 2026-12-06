import { rotateOffset } from '../../../src/render/projection';
import { PHYSICAL_Z, rotatePoint } from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import { hash2 } from '../noise';
import { OUTLINE } from '../palette';
import { LEVEL_PX, SPRITE_PIXEL_SCALE, TILE_H, TILE_W, TRANSPARENT } from '../raster';
import type { Sprite } from '../raster';

export type Rgb = readonly [number, number, number];

/** Model-space procedural RGB surface shader (evaluated in unscaled, unrotated physical tile units). */
export interface SculptMaterial {
  /** Base RGB colour (0..255). */
  base: Rgb;
  /** Optional per-pixel procedural RGB coat/hide/pattern shader in physical model coordinates. */
  rgbShader?: (p: Vec3, n: Vec3) => Rgb;
  /** Fallback palette material for 3D Coaster POV vertex baking & palette index coverage. */
  fallback: Material;
  /** Specular highlight intensity (0 for matte fur, 0.35 for hooves/tusks, 0.85 for glossy eyes). */
  spec?: number;
  /** Specular sharpness exponent (default 18). */
  specPower?: number;
  /** Subtle warm grazing rim-light multiplier (default 0.32). */
  rim?: number;
  /** Surface micro-grain noise amplitude in RGB units (default 4.5). */
  grain?: number;
  /** Optional fixed unlit RGB (e.g. bright eye catchlight). */
  unlit?: boolean;
  /** Double-sided thin surface (e.g. elephant ear pinna) that flips normal toward view ray. */
  doubleSided?: boolean;
}

export interface SculptTri {
  v: readonly [Vec3, Vec3, Vec3];
  n: readonly [Vec3, Vec3, Vec3];
  material: SculptMaterial;
}

export type SculptMesh = SculptTri[];

const TAU = Math.PI * 2;

/** Direction towards the primary upper-left sun (matches tools/sprites/raster.ts). */
const LIGHT: Vec3 = (() => {
  const v: Vec3 = [-0.35, 0.55, 0.75];
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
})();

/** Unit vector toward the dimetric camera (camera looks along -1, -1, -2 in level-scaled space). */
const VIEW: Vec3 = (() => {
  const v: Vec3 = [1, 1, 2];
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
})();

const HALF_LIGHT: Vec3 = (() => {
  const v: Vec3 = [LIGHT[0] + VIEW[0], LIGHT[1] + VIEW[1], LIGHT[2] + VIEW[2]];
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
})();

export function normalize(x: number, y: number, z: number): Vec3 {
  const l = Math.hypot(x, y, z);
  return l > 1e-8 ? [x / l, y / l, z / l] : [0, 0, 1];
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = clamp(t, 0, 1);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

export function shadeRgb(c: Rgb, factor: number): Rgb {
  return [clamp(c[0] * factor, 0, 255), clamp(c[1] * factor, 0, 255), clamp(c[2] * factor, 0, 255)];
}

/** Smooth 3D value noise in [-1, 1] for subtle organic fur/hide texture without blurriness. */
export function valueNoise3(x: number, y: number, z: number, seed = 17): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const xf = x - xi;
  const yf = y - yi;
  const zf = z - zi;
  const ux = xf * xf * (3 - 2 * xf);
  const uy = yf * yf * (3 - 2 * yf);
  const uz = zf * zf * (3 - 2 * zf);
  const n = (ix: number, iy: number, iz: number) => hash2(ix + iz * 57, iy - iz * 31, seed);
  const x00 = lerp(n(xi, yi, zi), n(xi + 1, yi, zi), ux);
  const x10 = lerp(n(xi, yi + 1, zi), n(xi + 1, yi + 1, zi), ux);
  const x01 = lerp(n(xi, yi, zi + 1), n(xi + 1, yi, zi + 1), ux);
  const x11 = lerp(n(xi, yi + 1, zi + 1), n(xi + 1, yi + 1, zi + 1), ux);
  return lerp(lerp(x00, x10, uy), lerp(x01, x11, uy), uz) * 2 - 1;
}

/** Converts a SculptMesh into a standard palette Mesh for 3D Coaster POV baking. */
export function sculptToPaletteMesh(mesh: SculptMesh): Mesh {
  return mesh.map((t) => ({ v: t.v, material: t.material.fallback }));
}

function rotateEuler(p: Vec3, rx: number, ry: number, rz: number): Vec3 {
  let [x, y, z] = p;
  if (rx !== 0) {
    const c = Math.cos(rx);
    const s = Math.sin(rx);
    const ny = y * c - z * s;
    const nz = y * s + z * c;
    y = ny;
    z = nz;
  }
  if (ry !== 0) {
    const c = Math.cos(ry);
    const s = Math.sin(ry);
    const nx = x * c + z * s;
    const nz = -x * s + z * c;
    x = nx;
    z = nz;
  }
  if (rz !== 0) {
    const c = Math.cos(rz);
    const s = Math.sin(rz);
    const nx = x * c - y * s;
    const ny = x * s + y * c;
    x = nx;
    y = ny;
  }
  return [x, y, z];
}

/**
 * Smooth oriented ellipsoid with exact analytic outward vertex normals.
 * `rotX/rotY/rotZ` orient the ellipsoid in radians before translating to `center`.
 */
export function sculptEllipsoid(
  center: Vec3,
  radius: Vec3,
  material: SculptMaterial,
  rings = 8,
  sides = 12,
  rot: Vec3 = [0, 0, 0],
): SculptMesh {
  const [cx, cy, cz] = center;
  const [rx, ry, rz] = radius;
  const [ax, ay, az] = rot;
  const invX = rx > 1e-6 ? 1 / rx : 0;
  const invY = ry > 1e-6 ? 1 / ry : 0;
  const invZ = rz > 1e-6 ? 1 / rz : 0;
  const pts: Vec3[][] = [];
  const norms: Vec3[][] = [];
  for (let i = 0; i <= rings; i++) {
    const phi = (i * Math.PI) / rings;
    const sp = Math.sin(phi);
    const cp = Math.cos(phi);
    const rowP: Vec3[] = [];
    const rowN: Vec3[] = [];
    for (let j = 0; j < sides; j++) {
      const th = (j * TAU) / sides;
      const lx = rx * cp;
      const ly = ry * sp * Math.cos(th);
      const lz = rz * sp * Math.sin(th);
      const rp = rotateEuler([lx, ly, lz], ax, ay, az);
      rowP.push([cx + rp[0], cy + rp[1], cz + rp[2]]);
      const ln = normalize(cp * invX, sp * Math.cos(th) * invY, sp * Math.sin(th) * invZ);
      const rn = rotateEuler(ln, ax, ay, az);
      rowN.push(normalize(rn[0], rn[1], rn[2]));
    }
    pts.push(rowP);
    norms.push(rowN);
  }
  const out: SculptMesh = [];
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < sides; j++) {
      const next = (j + 1) % sides;
      const p00 = pts[i]![j]!;
      const p10 = pts[i + 1]![j]!;
      const p11 = pts[i + 1]![next]!;
      const p01 = pts[i]![next]!;
      const n00 = norms[i]![j]!;
      const n10 = norms[i + 1]![j]!;
      const n11 = norms[i + 1]![next]!;
      const n01 = norms[i]![next]!;
      if (i > 0) out.push({ v: [p00, p10, p01], n: [n00, n10, n01], material });
      if (i < rings - 1) out.push({ v: [p10, p11, p01], n: [n10, n11, n01], material });
    }
  }
  return out;
}

export interface LoftStation {
  /** Station center along the anatomical spine (in physical model units). */
  center: Vec3;
  /** Half-width along lateral axis (left/right). */
  ry: number;
  /** Half-height above center (+z / dorsal). */
  rzTop: number;
  /** Half-height below center (-z / ventral). Defaults to rzTop. */
  rzBot?: number;
  /** Optional profile pinch/flatness: >1 squarer ribs, <1 sharper ridge. */
  topPinch?: number;
  /** Optional ventral flatness/keel factor. */
  botPinch?: number;
}

/**
 * Smooth anatomical loft along an arbitrary X-oriented spine (torso, neck, rump, hump, chest).
 * Computes smooth cross-derivative vertex normals and rounded hemispherical endcaps!
 */
export function sculptTorsoLoft(
  stations: readonly LoftStation[],
  material: SculptMaterial,
  sides = 14,
  capFront = 0.04,
  capBack = 0.04,
): SculptMesh {
  const all: LoftStation[] = [];
  const first = stations[0]!;
  const last = stations[stations.length - 1]!;
  if (capBack > 0) {
    const dx = first.center[0] - stations[1]!.center[0];
    const dy = first.center[1] - stations[1]!.center[1];
    const dz = first.center[2] - stations[1]!.center[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    const dir: Vec3 = [dx / len, dy / len, dz / len];
    all.push({
      center: [
        first.center[0] + dir[0] * capBack,
        first.center[1] + dir[1] * capBack,
        first.center[2] + dir[2] * capBack,
      ],
      ry: 0.002,
      rzTop: 0.002,
      rzBot: 0.002,
    });
    all.push({
      center: [
        first.center[0] + dir[0] * capBack * 0.55,
        first.center[1] + dir[1] * capBack * 0.55,
        first.center[2] + dir[2] * capBack * 0.55,
      ],
      ry: first.ry * 0.72,
      rzTop: first.rzTop * 0.72,
      rzBot: (first.rzBot ?? first.rzTop) * 0.72,
    });
  }
  all.push(...stations);
  if (capFront > 0) {
    const prev = stations[stations.length - 2]!;
    const dx = last.center[0] - prev.center[0];
    const dy = last.center[1] - prev.center[1];
    const dz = last.center[2] - prev.center[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    const dir: Vec3 = [dx / len, dy / len, dz / len];
    all.push({
      center: [
        last.center[0] + dir[0] * capFront * 0.55,
        last.center[1] + dir[1] * capFront * 0.55,
        last.center[2] + dir[2] * capFront * 0.55,
      ],
      ry: last.ry * 0.72,
      rzTop: last.rzTop * 0.72,
      rzBot: (last.rzBot ?? last.rzTop) * 0.72,
    });
    all.push({
      center: [
        last.center[0] + dir[0] * capFront,
        last.center[1] + dir[1] * capFront,
        last.center[2] + dir[2] * capFront,
      ],
      ry: 0.002,
      rzTop: 0.002,
      rzBot: 0.002,
    });
  }

  const rings: Vec3[][] = all.map((st) => {
    const [cx, cy, cz] = st.center;
    const rzBot = st.rzBot ?? st.rzTop;
    const topP = st.topPinch ?? 1;
    const botP = st.botPinch ?? 1;
    return Array.from({ length: sides }, (_, j): Vec3 => {
      const a = (j * TAU) / sides;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const rz = sa >= 0 ? st.rzTop : rzBot;
      const pinch = sa >= 0 ? topP : botP;
      const yOff = st.ry * Math.sign(ca) * Math.pow(Math.abs(ca), 1 / pinch);
      const zOff = rz * Math.sign(sa) * Math.pow(Math.abs(sa), 1 / pinch);
      return [cx, cy + yOff, cz + zOff];
    });
  });

  return meshFromGrid(rings, material, true);
}

/**
 * Smooth articulated tube/limb/neck/trunk/tail/horn with elliptical cross-sections
 * (`radiiX` along local U, `radiiY` along local V) and smooth analytical normals.
 */
export function sculptTube(
  points: readonly Vec3[],
  radii: readonly (number | readonly [number, number])[],
  material: SculptMaterial,
  sides = 10,
  capEnds: boolean | 'start' | 'end' | 'both' = 'both',
): SculptMesh {
  const nPts = points.length;
  const rings: Vec3[][] = [];
  let prevU: Vec3 | null = null;
  for (let i = 0; i < nPts; i++) {
    const p = points[i]!;
    const a = points[Math.max(0, i - 1)]!;
    const b = points[Math.min(nPts - 1, i + 1)]!;
    const tang = normalize(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    let u: Vec3;
    if (prevU) {
      // Parallel transport frame prevents twisting at bends (necks, trunks, legs, horns)!
      const dot = prevU[0] * tang[0] + prevU[1] * tang[1] + prevU[2] * tang[2];
      const px = prevU[0] - tang[0] * dot;
      const py = prevU[1] - tang[1] * dot;
      const pz = prevU[2] - tang[2] * dot;
      const pl = Math.hypot(px, py, pz);
      u =
        pl > 1e-5
          ? [px / pl, py / pl, pz / pl]
          : Math.abs(tang[1]) < 0.9
            ? normalize(tang[2], 0, -tang[0])
            : normalize(0, -tang[2], tang[1]);
    } else {
      // Start with U aligned cleanly to Y (lateral) whenever tangent isn't purely Y
      const ref: Vec3 = Math.abs(tang[1]) < 0.85 ? [0, 1, 0] : [1, 0, 0];
      u = normalize(
        tang[1] * ref[2] - tang[2] * ref[1],
        tang[2] * ref[0] - tang[0] * ref[2],
        tang[0] * ref[1] - tang[1] * ref[0],
      );
    }
    prevU = u;
    const v = normalize(
      tang[1] * u[2] - tang[2] * u[1],
      tang[2] * u[0] - tang[0] * u[2],
      tang[0] * u[1] - tang[1] * u[0],
    );
    const rSpec = radii[i]!;
    const ru = typeof rSpec === 'number' ? rSpec : rSpec[0];
    const rv = typeof rSpec === 'number' ? rSpec : rSpec[1];
    rings.push(
      Array.from({ length: sides }, (_, j): Vec3 => {
        const ang = (j * TAU) / sides;
        const c = Math.cos(ang) * ru;
        const s = Math.sin(ang) * rv;
        return [p[0] + c * u[0] + s * v[0], p[1] + c * u[1] + s * v[1], p[2] + c * u[2] + s * v[2]];
      }),
    );
  }

  const wantStart = capEnds === true || capEnds === 'both' || capEnds === 'start';
  const wantEnd = capEnds === true || capEnds === 'both' || capEnds === 'end';

  const finalRings: Vec3[][] = [];
  if (wantStart) {
    const p0 = points[0]!;
    const p1 = points[1]!;
    const d = normalize(p0[0] - p1[0], p0[1] - p1[1], p0[2] - p1[2]);
    const r0 = typeof radii[0]! === 'number' ? radii[0]! : (radii[0]![0] + radii[0]![1]) * 0.5;
    const tip: Vec3 = [
      p0[0] + d[0] * r0 * 0.65,
      p0[1] + d[1] * r0 * 0.65,
      p0[2] + d[2] * r0 * 0.65,
    ];
    finalRings.push(Array<Vec3>(sides).fill(tip));
  }
  finalRings.push(...rings);
  if (wantEnd) {
    const pn = points[nPts - 1]!;
    const pm = points[nPts - 2]!;
    const d = normalize(pn[0] - pm[0], pn[1] - pm[1], pn[2] - pm[2]);
    const rnSpec = radii[nPts - 1]!;
    const rn = typeof rnSpec === 'number' ? rnSpec : (rnSpec[0] + rnSpec[1]) * 0.5;
    const tip: Vec3 = [
      pn[0] + d[0] * rn * 0.65,
      pn[1] + d[1] * rn * 0.65,
      pn[2] + d[2] * rn * 0.65,
    ];
    finalRings.push(Array<Vec3>(sides).fill(tip));
  }

  return meshFromGrid(finalRings, material, true);
}

/**
 * Builds a smooth-normal SculptMesh from a 2D grid of rings (closed in `j` when `wrapJ` is true).
 * Ensures every vertex normal points cleanly outward from the ring center!
 */
export function meshFromGrid(
  rings: readonly (readonly Vec3[])[],
  material: SculptMaterial,
  wrapJ: boolean,
): SculptMesh {
  const nI = rings.length;
  const nJ = rings[0]!.length;
  // Compute smooth outward normals via finite differences, oriented away from each ring's centroid
  const norms: Vec3[][] = [];
  for (let i = 0; i < nI; i++) {
    const ring = rings[i]!;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let j = 0; j < nJ; j++) {
      cx += ring[j]![0];
      cy += ring[j]![1];
      cz += ring[j]![2];
    }
    cx /= nJ;
    cy /= nJ;
    cz /= nJ;
    const rowN: Vec3[] = [];
    for (let j = 0; j < nJ; j++) {
      const i0 = Math.max(0, i - 1);
      const i1 = Math.min(nI - 1, i + 1);
      const j0 = wrapJ ? (j - 1 + nJ) % nJ : Math.max(0, j - 1);
      const j1 = wrapJ ? (j + 1) % nJ : Math.min(nJ - 1, j + 1);
      const di: Vec3 = [
        rings[i1]![j]![0] - rings[i0]![j]![0],
        rings[i1]![j]![1] - rings[i0]![j]![1],
        rings[i1]![j]![2] - rings[i0]![j]![2],
      ];
      const dj: Vec3 = [
        ring[j1]![0] - ring[j0]![0],
        ring[j1]![1] - ring[j0]![1],
        ring[j1]![2] - ring[j0]![2],
      ];
      let nx = di[1] * dj[2] - di[2] * dj[1];
      let ny = di[2] * dj[0] - di[0] * dj[2];
      let nz = di[0] * dj[1] - di[1] * dj[0];
      const l = Math.hypot(nx, ny, nz);
      const p = ring[j]!;
      const radX = p[0] - cx;
      const radY = p[1] - cy;
      const radZ = p[2] - cz;
      if (l < 1e-8) {
        // Pole/tip cap normal points along the spine away from neighbor ring
        const nb = rings[i === 0 ? Math.min(1, nI - 1) : Math.max(0, i - 1)]!;
        let ncx = 0;
        let ncy = 0;
        let ncz = 0;
        for (let k = 0; k < nJ; k++) {
          ncx += nb[k]![0];
          ncy += nb[k]![1];
          ncz += nb[k]![2];
        }
        ncx /= nJ;
        ncy /= nJ;
        ncz /= nJ;
        rowN.push(normalize(p[0] - ncx, p[1] - ncy, p[2] - ncz));
      } else {
        nx /= l;
        ny /= l;
        nz /= l;
        if (wrapJ && nx * radX + ny * radY + nz * radZ < 0) {
          nx = -nx;
          ny = -ny;
          nz = -nz;
        }
        rowN.push([nx, ny, nz]);
      }
    }
    norms.push(rowN);
  }

  const out: SculptMesh = [];
  const jLim = wrapJ ? nJ : nJ - 1;
  for (let i = 0; i < nI - 1; i++) {
    for (let j = 0; j < jLim; j++) {
      const next = (j + 1) % nJ;
      const p00 = rings[i]![j]!;
      const p10 = rings[i + 1]![j]!;
      const p11 = rings[i + 1]![next]!;
      const p01 = rings[i]![next]!;
      const n00 = norms[i]![j]!;
      const n10 = norms[i + 1]![j]!;
      const n11 = norms[i + 1]![next]!;
      const n01 = norms[i]![next]!;
      out.push(
        { v: [p00, p10, p11], n: [n00, n10, n11], material },
        { v: [p00, p11, p01], n: [n00, n11, n01], material },
      );
    }
  }
  return out;
}

/**
 * Smooth cupped ear pinna with separate outer back surface and warm inner concave dish.
 */
export function sculptCuppedEar(
  base: Vec3,
  tip: Vec3,
  side: number,
  width: number,
  thickness: number,
  outerMat: SculptMaterial,
  innerMat: SculptMaterial,
): SculptMesh {
  const dx = tip[0] - base[0];
  const dy = tip[1] - base[1];
  const dz = tip[2] - base[2];
  const len = Math.hypot(dx, dy, dz) || 1;
  const along: Vec3 = [dx / len, dy / len, dz / len];
  // Forward-facing normal of ear opening faces roughly (+x, side*0.45, 0)
  const fwdRef = normalize(0.92, side * 0.35, -0.1);
  const crossU = normalize(
    along[1] * fwdRef[2] - along[2] * fwdRef[1],
    along[2] * fwdRef[0] - along[0] * fwdRef[2],
    along[0] * fwdRef[1] - along[1] * fwdRef[0],
  );
  const fwd = normalize(
    crossU[1] * along[2] - crossU[2] * along[1],
    crossU[2] * along[0] - crossU[0] * along[2],
    crossU[0] * along[1] - crossU[1] * along[0],
  );
  const uSteps = 5;
  const vSteps = 5;
  const outerGrid: Vec3[][] = [];
  const innerGrid: Vec3[][] = [];
  for (let i = 0; i <= uSteps; i++) {
    const u = i / uSteps;
    const profile = Math.sin(u * Math.PI) * Math.pow(1 - u * 0.25, 0.55);
    const outRow: Vec3[] = [];
    const inRow: Vec3[] = [];
    for (let j = 0; j <= vSteps; j++) {
      const v = (j / vSteps) * 2 - 1; // -1..1 across ear width
      const wOff = v * width * profile;
      const cup = (1 - v * v) * thickness * 1.4 * profile;
      const bx = base[0] + along[0] * len * u + crossU[0] * wOff;
      const by = base[1] + along[1] * len * u + crossU[1] * wOff;
      const bz = base[2] + along[2] * len * u + crossU[2] * wOff;
      outRow.push([
        bx - fwd[0] * (cup + thickness * 0.5),
        by - fwd[1] * (cup + thickness * 0.5),
        bz - fwd[2] * (cup + thickness * 0.5),
      ]);
      inRow.push([
        bx - fwd[0] * (cup - thickness * 0.35),
        by - fwd[1] * (cup - thickness * 0.35),
        bz - fwd[2] * (cup - thickness * 0.35),
      ]);
    }
    outerGrid.push(outRow);
    innerGrid.push(inRow);
  }
  return [...meshFromGrid(outerGrid, outerMat, false), ...meshFromGrid(innerGrid, innerMat, false)];
}

function depthOf(p: Vec3): number {
  return p[0] + p[1] + 2 * p[2];
}

function rotateNormalQuarter(n: Vec3, direction: number): Vec3 {
  const [rx, ry] = rotateOffset(n[0], n[1], (((direction % 4) + 4) % 4) as 0 | 1 | 2 | 3);
  return [rx, ry, n[2]];
}

/**
 * High-craft 24-bit Phong-shaded animal rasterizer at 2x Retina pixel density:
 * - Barycentric interpolated smooth vertex normals
 * - Warm golden top-left sunlight + cool blue-violet shadow hue shifting + ground bounce + rim-light
 * - Screen-space multi-radius crevice & contact AO
 * - Crisp tinted dark-charcoal/umber silhouette outline with exact depth propagation
 * - Populates `pixels` (valid palette indices), `rgba` (true 24-bit colour), and `heights` (Float32Array)
 */
export function rasterSculptedAnimal(
  mesh: SculptMesh,
  direction: number,
  scale: number,
  pixelScale = SPRITE_PIXEL_SCALE,
): Sprite {
  const margin = 1;
  const halfW = (TILE_W / 2) * pixelScale;
  const halfH = (TILE_H / 2) * pixelScale;
  const levelPx = LEVEL_PX * pixelScale;
  const triCount = mesh.length;

  // Transform vertices & normals into rotated, level-scaled raster space while keeping physical model coords for shaders
  const projected = new Float64Array(triCount * 6);
  const worldV = new Float64Array(triCount * 9);
  const physV = new Float64Array(triCount * 9);
  const rotN = new Float64Array(triCount * 9);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < triCount; i++) {
    const tri = mesh[i]!;
    const pBase = i * 6;
    const vBase = i * 9;
    for (let k = 0; k < 3; k++) {
      const mp = tri.v[k]!;
      const mn = tri.n[k]!;
      const wp = rotatePoint([mp[0] * scale, mp[1] * scale, mp[2] * scale * PHYSICAL_Z], direction);
      const wn = rotateNormalQuarter(mn, direction);
      const sx = (wp[0] - wp[1]) * halfW;
      const sy = (wp[0] + wp[1]) * halfH - wp[2] * levelPx;
      projected[pBase + k * 2] = sx;
      projected[pBase + k * 2 + 1] = sy;
      worldV[vBase + k * 3] = wp[0];
      worldV[vBase + k * 3 + 1] = wp[1];
      worldV[vBase + k * 3 + 2] = wp[2];
      physV[vBase + k * 3] = mp[0];
      physV[vBase + k * 3 + 1] = mp[1];
      physV[vBase + k * 3 + 2] = mp[2];
      rotN[vBase + k * 3] = wn[0];
      rotN[vBase + k * 3 + 1] = wn[1];
      rotN[vBase + k * 3 + 2] = wn[2];
      if (sx < minX) minX = sx;
      if (sx > maxX) maxX = sx;
      if (sy < minY) minY = sy;
      if (sy > maxY) maxY = sy;
    }
  }

  let left = Math.floor(minX) - margin;
  const right = Math.ceil(maxX) + margin;
  let top = Math.floor(minY) - margin;
  const bottom = Math.ceil(maxY) + margin;
  const half = Math.max(-left, right);
  left = -half;
  if ((bottom - top) % 2 !== 0) top -= 1;
  const width = half * 2;
  const height = bottom - top;

  const pixels = new Uint8Array(width * height).fill(TRANSPARENT);
  const rgba = new Uint8Array(width * height * 4);
  const depth = new Float32Array(width * height).fill(-Infinity);
  const heights = new Float32Array(width * height).fill(NaN);
  const faces = new Int32Array(width * height).fill(-1);
  const planes = new Float32Array(triCount * 2);
  const scratchP: [number, number, number] = [0, 0, 0];
  const scratchN: [number, number, number] = [0, 0, 0];

  for (let i = 0; i < triCount; i++) {
    const tri = mesh[i]!;
    const pBase = i * 6;
    const vBase = i * 9;
    const pax = projected[pBase]!;
    const pay = projected[pBase + 1]!;
    const pbx = projected[pBase + 2]!;
    const pby = projected[pBase + 3]!;
    const pcx = projected[pBase + 4]!;
    const pcy = projected[pBase + 5]!;
    const area = (pbx - pax) * (pcy - pay) - (pby - pay) * (pcx - pax);
    if (Math.abs(area) < 1e-9) continue;
    const invArea = 1 / area;

    const w0x = worldV[vBase]!;
    const w0y = worldV[vBase + 1]!;
    const w0z = worldV[vBase + 2]!;
    const w1x = worldV[vBase + 3]!;
    const w1y = worldV[vBase + 4]!;
    const w1z = worldV[vBase + 5]!;
    const w2x = worldV[vBase + 6]!;
    const w2y = worldV[vBase + 7]!;
    const w2z = worldV[vBase + 8]!;
    const da = depthOf([w0x, w0y, w0z]);
    const db = depthOf([w1x, w1y, w1z]);
    const dc = depthOf([w2x, w2y, w2z]);

    const du = db - da;
    const dv = dc - da;
    planes[i * 2] = (du * (pcy - pay) - dv * (pby - pay)) * invArea;
    planes[i * 2 + 1] = (dv * (pbx - pax) - du * (pcx - pax)) * invArea;

    const m0x = physV[vBase]!;
    const m0y = physV[vBase + 1]!;
    const m0z = physV[vBase + 2]!;
    const m1x = physV[vBase + 3]!;
    const m1y = physV[vBase + 4]!;
    const m1z = physV[vBase + 5]!;
    const m2x = physV[vBase + 6]!;
    const m2y = physV[vBase + 7]!;
    const m2z = physV[vBase + 8]!;

    const n0x = rotN[vBase]!;
    const n0y = rotN[vBase + 1]!;
    const n0z = rotN[vBase + 2]!;
    const n1x = rotN[vBase + 3]!;
    const n1y = rotN[vBase + 4]!;
    const n1z = rotN[vBase + 5]!;
    const n2x = rotN[vBase + 6]!;
    const n2y = rotN[vBase + 7]!;
    const n2z = rotN[vBase + 8]!;

    const mat = tri.material;
    const specStr = mat.spec ?? 0.05;
    const specPow = mat.specPower ?? 18;
    const rimStr = mat.rim ?? 0.3;
    const grainAmt = mat.grain ?? 4.5;
    const doubleSided = mat.doubleSided ?? false;
    const unlit = mat.unlit ?? false;
    const rgbShader = mat.rgbShader;
    const fallbackRamp = mat.fallback.ramp;
    const fallbackLen = fallbackRamp.length;

    const x0 = Math.max(0, Math.floor(Math.min(pax, pbx, pcx) - left));
    const x1 = Math.min(width - 1, Math.ceil(Math.max(pax, pbx, pcx) - left));
    const y0 = Math.max(0, Math.floor(Math.min(pay, pby, pcy) - top));
    const y1 = Math.min(height - 1, Math.ceil(Math.max(pay, pby, pcy) - top));
    const dw0dx = (pby - pcy) * invArea;
    const dw1dx = (pcy - pay) * invArea;
    const sx0 = x0 + 0.5 + left;

    for (let py = y0; py <= y1; py++) {
      const sy = py + 0.5 + top;
      let bw0 = ((pbx - sx0) * (pcy - sy) - (pby - sy) * (pcx - sx0)) * invArea;
      let bw1 = ((pcx - sx0) * (pay - sy) - (pcy - sy) * (pax - sx0)) * invArea;
      const rowOff = py * width;
      for (let px = x0; px <= x1; px++, bw0 += dw0dx, bw1 += dw1dx) {
        const bw2 = 1 - bw0 - bw1;
        if (bw0 < -1e-5 || bw1 < -1e-5 || bw2 < -1e-5) continue;
        const d = bw0 * da + bw1 * db + bw2 * dc;
        const at = rowOff + px;
        if (d <= depth[at]! + 1e-6) continue;
        depth[at] = d;
        const pzLvl = bw0 * w0z + bw1 * w1z + bw2 * w2z;
        heights[at] = pzLvl;
        faces[at] = unlit ? -1 : i;

        const mx = bw0 * m0x + bw1 * m1x + bw2 * m2x;
        const my = bw0 * m0y + bw1 * m1y + bw2 * m2y;
        const mz = bw0 * m0z + bw1 * m1z + bw2 * m2z;

        let nx = bw0 * n0x + bw1 * n1x + bw2 * n2x;
        let ny = bw0 * n0y + bw1 * n1y + bw2 * n2y;
        let nz = bw0 * n0z + bw1 * n1z + bw2 * n2z;
        const nl = Math.hypot(nx, ny, nz);
        if (nl > 1e-6) {
          nx /= nl;
          ny /= nl;
          nz /= nl;
        } else {
          nx = 0;
          ny = 0;
          nz = 1;
        }
        let ndotv = nx * VIEW[0] + ny * VIEW[1] + nz * VIEW[2];
        if (doubleSided && ndotv < 0) {
          nx = -nx;
          ny = -ny;
          nz = -nz;
          ndotv = -ndotv;
        }

        let baseColor: Rgb;
        if (rgbShader) {
          scratchP[0] = mx;
          scratchP[1] = my;
          scratchP[2] = mz;
          // Unrotate normal into physical model space for orientation-aware coat shaders
          const [mnx, mny] = rotateOffset(nx, ny, (((-direction % 4) + 4) % 4) as 0 | 1 | 2 | 3);
          scratchN[0] = mnx;
          scratchN[1] = mny;
          scratchN[2] = nz;
          baseColor = rgbShader(scratchP, scratchN);
        } else {
          baseColor = mat.base;
        }

        let r: number;
        let g: number;
        let b: number;
        let palLevel: number;

        if (unlit) {
          r = baseColor[0];
          g = baseColor[1];
          b = baseColor[2];
          palLevel = fallbackLen - 1;
        } else {
          const ndotl = nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2];
          const lambert = Math.max(0, ndotl);
          const wrap = Math.max(0, (ndotl + 0.36) / 1.36);
          const sunAmt = 0.56 * lambert + 0.44 * wrap;
          const upFill = Math.max(0, nz) * 0.14;
          const groundBounce = Math.max(0, -nz) * 0.16;

          // Warm golden top-left sunlight + cool slate-blue-violet shadow hue shift!
          const lR = 0.43 + sunAmt * 0.72 + upFill * 0.25 + groundBounce * 0.78;
          const lG = 0.47 + sunAmt * 0.62 + upFill * 0.32 + groundBounce * 0.66;
          const lB = 0.59 + sunAmt * 0.38 + upFill * 0.44 + groundBounce * 0.44;

          // Subtle ground-proximity belly/hoof AO
          const groundProx =
            mz < 0.14 ? (1 - mz / 0.14) * (0.45 + 0.55 * Math.max(0, -nz)) * 0.16 : 0;
          const gAo = 1 - groundProx;

          // Warm top-left grazing rim-light for sculpted miniature pop
          const fresnel = Math.pow(1 - clamp(ndotv, 0, 1), 2.3);
          const rim = fresnel * Math.max(0, ndotl + 0.42) * rimStr;

          // Blinn-Phong specular highlight
          const ndoth = Math.max(0, nx * HALF_LIGHT[0] + ny * HALF_LIGHT[1] + nz * HALF_LIGHT[2]);
          const spec = specStr > 0 ? specStr * Math.pow(ndoth, specPow) : 0;

          // Smooth coherent model-space micro-grain (preserves tactile fur/hide texture without hurting PNG deflate)
          const micro =
            grainAmt > 0 ? valueNoise3(mx * 26, my * 26, mz * 26, 13) * grainAmt * 0.55 : 0;

          r = baseColor[0] * lR * gAo + rim * 44 + spec * 255 + micro;
          g = baseColor[1] * lG * gAo + rim * 34 + spec * 246 + micro * 0.9;
          b = baseColor[2] * lB * gAo + rim * 18 + spec * 228 + micro * 0.75;
          palLevel = clamp(Math.floor(sunAmt * fallbackLen), 0, fallbackLen - 1);
        }

        const cOff = at * 4;
        // Smooth 6-bit/channel rounding (262k colours): visually identical while compressing 3x smaller in PNG atlases
        rgba[cOff] = clamp(Math.round(r / 4) * 4, 0, 255);
        rgba[cOff + 1] = clamp(Math.round(g / 4) * 4, 0, 255);
        rgba[cOff + 2] = clamp(Math.round(b / 4) * 4, 0, 255);
        rgba[cOff + 3] = 255;
        pixels[at] = fallbackRamp[palLevel]!;
      }
    }
  }

  // Smooth multi-radius screen-space crevice & contact AO (darkens & cool-shifts crevices between legs, mane, belly, ears)
  const step1 = Math.max(1, Math.round(pixelScale));
  const step2 = Math.max(2, Math.round(2 * pixelScale));
  const offsets: readonly (readonly [number, number, number])[] = [
    [-step1, 0, 1.0],
    [step1, 0, 1.0],
    [0, -step1, 1.0],
    [0, step1, 1.0],
    [-step2, -step1, 0.65],
    [step2, -step1, 0.65],
    [-step2, step1, 0.65],
    [step2, step1, 0.65],
  ];
  for (let y = step2; y < height - step2; y++) {
    const rowOff = y * width;
    for (let x = step2; x < width - step2; x++) {
      const at = rowOff + x;
      const fi = faces[at]!;
      if (fi < 0 || pixels[at] === TRANSPARENT) continue;
      const d = depth[at]!;
      const pdx = planes[fi * 2]!;
      const pdy = planes[fi * 2 + 1]!;
      let occ = 0;
      for (const [ox, oy, weight] of offsets) {
        const nd = depth[(y + oy) * width + (x + ox)]!;
        const diff = nd - (d + pdx * ox + pdy * oy);
        if (diff > 0.045 && diff < 0.85) {
          occ += weight * smoothstep(0.045, 0.28, diff);
        }
      }
      if (occ > 0.01) {
        const ao = Math.min(0.42, occ * 0.11);
        const cOff = at * 4;
        // Cool-shift crevice shadows subtly (darken R/G slightly more than B)
        rgba[cOff] = Math.round(rgba[cOff]! * (1 - ao * 1.04));
        rgba[cOff + 1] = Math.round(rgba[cOff + 1]! * (1 - ao * 0.98));
        rgba[cOff + 2] = Math.round(rgba[cOff + 2]! * (1 - ao * 0.82));
      }
    }
  }

  // Crisp tinted dark-charcoal/umber 1px silhouette outline (reads cleanly on grass, savanna, mud, and snow)
  const srcPixels = pixels.slice();
  const srcHeights = heights.slice();
  const srcRgba = rgba.slice();
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const at = rowOff + x;
      if (srcPixels[at] !== TRANSPARENT) continue;
      let bestH = -Infinity;
      let bestIdx = -1;
      if (x > 0 && srcPixels[at - 1] !== TRANSPARENT && srcHeights[at - 1]! > bestH) {
        bestH = srcHeights[at - 1]!;
        bestIdx = at - 1;
      }
      if (x < width - 1 && srcPixels[at + 1] !== TRANSPARENT && srcHeights[at + 1]! > bestH) {
        bestH = srcHeights[at + 1]!;
        bestIdx = at + 1;
      }
      if (y > 0 && srcPixels[at - width] !== TRANSPARENT && srcHeights[at - width]! > bestH) {
        bestH = srcHeights[at - width]!;
        bestIdx = at - width;
      }
      if (
        y < height - 1 &&
        srcPixels[at + width] !== TRANSPARENT &&
        srcHeights[at + width]! > bestH
      ) {
        bestH = srcHeights[at + width]!;
        bestIdx = at + width;
      }
      if (bestIdx < 0) continue;
      pixels[at] = OUTLINE;
      heights[at] = bestH;
      const nb = bestIdx * 4;
      const cOff = at * 4;
      // Rich deep warm charcoal tinted 24% by the darkened neighbor surface color
      rgba[cOff] = Math.round(26 * 0.76 + srcRgba[nb]! * 0.24 * 0.34);
      rgba[cOff + 1] = Math.round(20 * 0.76 + srcRgba[nb + 1]! * 0.24 * 0.32);
      rgba[cOff + 2] = Math.round(18 * 0.76 + srcRgba[nb + 2]! * 0.24 * 0.36);
      rgba[cOff + 3] = 255;
    }
  }

  return {
    width,
    height,
    anchor: { x: half, y: -top },
    pixels,
    rgba,
    heights,
    ...(pixelScale !== 1 ? { pixelScale } : {}),
  };
}
