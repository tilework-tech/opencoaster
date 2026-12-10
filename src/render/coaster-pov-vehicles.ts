/**
 * Hand-modelled 3D Coaster Cam trains for the steel (over-the-shoulder and lap-bar) and wooden
 * coaster archetypes. Every part is built here in code from the `coaster-pov-modeling` kit,
 * sized from real trains at the Coaster Cam scale of 1 tile ≈ 6 m:
 *
 * - Steel cars follow modern sit-down looper trains: a molded fiberglass tub with tumblehome
 *   sides, a swage crease and a rolled vinyl coaming over a painted steel chassis; four
 *   running-gear assemblies, each with two tandem polyurethane road wheels on aluminium hubs,
 *   a side (guide) wheel and an up-stop wheel in a bolted steel yoke; molded seat shells with
 *   channel-stitched cushions; hinged over-the-shoulder harnesses with a ratchet cylinder or
 *   individual lap bars; drawbar couplers with rubber boots.
 * - Wooden cars follow classic wooden coaster trains: upright fiberglass bodies with a chrome
 *   rub rail and beltline beads, a tufted bench seat with a tall padded back and a chrome grab
 *   bar, one ratcheting lap bar per bench, articulated running gear under the floor and, on the
 *   lead car, a curved front fascia with headlights and a chrome bumper.
 *
 * Models are baked once per (archetype, variant, LOD) with voxel-traced ambient occlusion, then
 * coloured per livery. Local frame: x = right, y = up, z = forward, origin on the track
 * centreline at the running-rail centre height.
 */
import {
  bakeModel,
  hashNoise3,
  lerp3,
  ModelBuilder,
  PaintSlot,
  smoothPath,
  type BakedModel,
  type Rgb,
  type Surface,
  type V3,
} from './coaster-pov-modeling';

// PovMaterial ids (kept numerically in sync with `PovMaterial` in coaster-pov-mesh.ts)
const MAT_STEEL = 3;
const MAT_GLOSS = 4;
const MAT_EMISSIVE = 7;
const MAT_RUBBER = 14;
const MAT_UPHOLSTERY = 15;
const MAT_METAL = 16;

export type HifiCarArchetype = 'steel-otsr' | 'steel-lap' | 'wood';
export type HifiCarVariant = 'lead' | 'trailing' | 'cockpit';
export type HifiLod = 0 | 1 | 2;

export function isHifiCarArchetype(a: string): a is HifiCarArchetype {
  return a === 'steel-otsr' || a === 'steel-lap' || a === 'wood';
}

/** Steel running-rail half gauge and tube radius (match `buildAllTracksMesh`). */
const STEEL_GAUGE = 0.145;
const STEEL_RAIL_R = 0.021;
/** Wooden track: flat steel running strip centre and its top surface height. */
const WOOD_GAUGE = 0.155;
const WOOD_RAIL_TOP = 0.021;
/** Underside of the wooden stack's overhanging top laminations (up-stop running face). */
const WOOD_UPSTOP_FACE = -0.0292;

/** Seated eye height above the car origin (matches `SEATED_EYE_HEIGHT_TILES`). */
const EYE_U = 0.235;

// ---------------------------------------------------------------------------------------------
// Surfaces
// ---------------------------------------------------------------------------------------------

const WHITE: Rgb = [1, 1, 1];
const PAINT: Surface = { col: WHITE, mat: MAT_GLOSS, slot: PaintSlot.Primary, wear: 1 };
const PAINT_DARK: Surface = { col: WHITE, mat: MAT_GLOSS, slot: PaintSlot.PrimaryDark, wear: 0.7 };
const ACCENT: Surface = { col: WHITE, mat: MAT_GLOSS, slot: PaintSlot.Accent, wear: 0.9 };
const INTERIOR: Surface = {
  col: [0.8, 0.8, 0.8],
  mat: MAT_GLOSS,
  slot: PaintSlot.Primary,
  wear: 0.2,
};
const CHASSIS: Surface = { col: [0.34, 0.35, 0.38], mat: MAT_STEEL, wear: 0.55 };
const CHASSIS_LIGHT: Surface = { col: [0.5, 0.51, 0.54], mat: MAT_STEEL, wear: 0.5 };
const ALU: Surface = { col: [0.7, 0.72, 0.75], mat: MAT_METAL };
const CHROME: Surface = { col: [0.9, 0.91, 0.93], mat: MAT_METAL };
const BOLT: Surface = { col: [0.56, 0.57, 0.59], mat: MAT_METAL };
const TIRE_ROAD: Surface = { col: [0.085, 0.085, 0.09], mat: MAT_RUBBER };
const TIRE_GUIDE: Surface = { col: [0.62, 0.17, 0.08], mat: MAT_RUBBER };
const BOOT: Surface = { col: [0.06, 0.06, 0.065], mat: MAT_RUBBER };
const FLOOR_MAT: Surface = { col: [0.17, 0.17, 0.18], mat: MAT_RUBBER };
const COAMING: Surface = { col: [0.15, 0.15, 0.17], mat: MAT_UPHOLSTERY };
const SEAT_SHELL: Surface = { col: [0.13, 0.135, 0.15], mat: MAT_GLOSS, wear: 0.35 };
const VINYL_BLACK: Surface = { col: [0.105, 0.11, 0.125], mat: MAT_UPHOLSTERY };
const VINYL_PIPING: Surface = { col: [0.07, 0.072, 0.08], mat: MAT_UPHOLSTERY };
/** Restraint padding: vinyl dyed to the train's livery (dark shade of the paint colour). */
const FOAM: Surface = { col: [0.82, 0.82, 0.82], mat: MAT_UPHOLSTERY, slot: PaintSlot.PrimaryDark };
const VINYL_RED: Surface = { col: [0.56, 0.08, 0.07], mat: MAT_UPHOLSTERY };
const VINYL_RED_DEEP: Surface = { col: [0.4, 0.05, 0.05], mat: MAT_UPHOLSTERY };
const BELT: Surface = { col: [0.08, 0.08, 0.09], mat: MAT_UPHOLSTERY };
const LAMP: Surface = { col: [1.0, 0.93, 0.7], mat: MAT_EMISSIVE };

function segs(q: HifiLod, hi: number, mid: number, lo: number): number {
  return q === 0 ? hi : q === 1 ? mid : lo;
}

// ---------------------------------------------------------------------------------------------
// Shared parts
// ---------------------------------------------------------------------------------------------

/**
 * Polyurethane wheel on an aluminium hub. `axis` is the axle direction; the tyre has a crowned
 * tread with rounded shoulders; the hub has a raised boss, lightening recesses and lug bolts.
 */
function wheel(
  b: ModelBuilder,
  q: HifiLod,
  center: V3,
  axis: V3,
  radius: number,
  width: number,
  tire: Surface,
): void {
  const s = segs(q, 18, 12, 7);
  const hw = width * 0.5;
  if (q === 2) {
    b.lathe(
      center,
      axis,
      [
        [radius * 0.55, -hw],
        [radius, -hw * 0.7],
        [radius, hw * 0.7],
        [radius * 0.55, hw],
      ],
      s,
      tire,
      {
        capStart: true,
        capEnd: true,
      },
    );
    return;
  }
  if (q === 1) {
    b.lathe(
      center,
      axis,
      [
        [radius * 0.68, -hw],
        [radius * 0.95, -hw * 0.9],
        [radius, 0],
        [radius * 0.95, hw * 0.9],
        [radius * 0.68, hw],
      ],
      s,
      tire,
    );
    for (const sg of [-1, 1] as const) {
      b.lathe(
        center,
        [axis[0] * sg, axis[1] * sg, axis[2] * sg],
        [
          [radius * 0.68, hw * 0.95],
          [radius * 0.32, hw * 0.9],
          [radius * 0.22, hw * 1.25],
          [0.0001, hw * 1.3],
        ],
        s,
        ALU,
      );
    }
    return;
  }
  // Tyre: crowned tread, rounded shoulders, side walls down to the hub rim
  b.lathe(
    center,
    axis,
    [
      [radius * 0.7, -hw * 0.96],
      [radius * 0.92, -hw],
      [radius, -hw * 0.6],
      [radius * 1.004, 0],
      [radius, hw * 0.6],
      [radius * 0.92, hw],
      [radius * 0.7, hw * 0.96],
    ],
    s,
    tire,
  );
  // Hub: rim lip, recessed web, raised centre boss (both faces)
  b.lathe(
    center,
    [-axis[0], -axis[1], -axis[2]],
    [
      [radius * 0.7, hw * 0.92],
      [radius * 0.36, hw * 0.84],
      [radius * 0.24, hw * 1.2],
      [0.0001, hw * 1.26],
    ],
    s,
    ALU,
  );
  for (const sg of [1] as const) {
    b.lathe(
      center,
      [axis[0] * sg, axis[1] * sg, axis[2] * sg],
      [
        [radius * 0.7, hw * 0.92],
        [radius * 0.66, hw * 1.02],
        [radius * 0.56, hw * 0.86],
        [radius * 0.36, hw * 0.84],
        [radius * 0.3, hw * 1.12],
        [radius * 0.24, hw * 1.26],
        [radius * 0.12, hw * 1.32],
        [0.0001, hw * 1.34],
      ],
      s,
      ALU,
    );
    if (q === 0) {
      // Five lug bolts on the outer boss
      const A = normalize([axis[0] * sg, axis[1] * sg, axis[2] * sg]);
      const U = perp(A);
      const W = crossv(A, U);
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        const rr = radius * 0.46;
        const p: V3 = [
          center[0] + A[0] * hw * 0.86 + (U[0] * Math.cos(a) + W[0] * Math.sin(a)) * rr,
          center[1] + A[1] * hw * 0.86 + (U[1] * Math.cos(a) + W[1] * Math.sin(a)) * rr,
          center[2] + A[2] * hw * 0.86 + (U[2] * Math.cos(a) + W[2] * Math.sin(a)) * rr,
        ];
        b.bolt(p, A, radius * 0.06, BOLT);
      }
    }
  }
}

function normalize(a: V3): [number, number, number] {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}
function crossv(a: V3, b: V3): [number, number, number] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function perp(a: V3): [number, number, number] {
  const ref: V3 = Math.abs(a[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  return normalize(crossv(a, ref));
}

/** Row of bolts along a line on a surface facing `n`. */
function boltRow(b: ModelBuilder, a: V3, c: V3, count: number, n: V3, r: number): void {
  for (let k = 0; k < count; k++) {
    const t = count === 1 ? 0.5 : k / (count - 1);
    b.bolt(lerp3(a, c, t), n, r, BOLT);
  }
}

/**
 * Steel coaster running gear at axle station `fa`: a bolted yoke hugging the running rail with
 * two tandem road wheels above it, a guide wheel on its outer face and an up-stop wheel below.
 */
function steelRunningGear(b: ModelBuilder, q: HifiLod, fa: number): void {
  const gauge = STEEL_GAUGE;
  const rr = STEEL_RAIL_R;
  const roadR = 0.0215;
  const guideR = 0.0135;
  for (const side of [-1, 1] as const) {
    const xr = side * gauge;
    // Road wheels in tandem, axles across the rail
    for (const df of [-0.027, 0.027]) {
      wheel(b, q, [xr, rr + roadR, fa + df], [1, 0, 0], roadR, 0.019, TIRE_ROAD);
    }
    // Fork plates either side of the road wheels
    for (const s2 of [-1, 1] as const) {
      b.roundedBox([xr + s2 * 0.0175, rr + roadR, fa], [0.0032, 0.019, 0.05], 0.003, CHASSIS, {
        seg: segs(q, 2, 1, 0),
      });
    }
    // Top bridge carrying the assembly to the axle beam
    b.roundedBox(
      [xr + side * 0.006, rr + roadR * 2 + 0.008, fa],
      [0.03, 0.0055, 0.045],
      0.004,
      CHASSIS,
      {
        seg: segs(q, 2, 2, 0),
      },
    );
    // Outer yoke plate dropping past the rail to carry guide + up-stop wheels
    const outerX = xr + side * (rr + guideR * 2 + 0.006);
    b.roundedBox([outerX, -0.006, fa], [0.0045, 0.038, 0.03], 0.0035, CHASSIS, {
      seg: segs(q, 2, 1, 0),
    });
    // Guide wheel: vertical axle, rolling on the rail's outer face
    wheel(b, q, [xr + side * (rr + guideR), 0, fa], [0, 1, 0], guideR, 0.013, TIRE_GUIDE);
    // Guide-wheel axle arms above and below
    for (const du of [-1, 1] as const) {
      b.roundedBox(
        [xr + side * (rr + guideR + 0.002), du * 0.0105, fa],
        [guideR + 0.008, 0.0028, 0.012],
        0.002,
        CHASSIS_LIGHT,
        { seg: q === 2 ? 0 : 1 },
      );
    }
    // Up-stop wheel under the rail on an arm from the yoke
    const upU = -(rr + guideR);
    wheel(b, q, [xr, upU, fa], [1, 0, 0], guideR, 0.013, TIRE_GUIDE);
    b.roundedBox([xr + side * 0.02, upU, fa], [0.024, 0.0045, 0.016], 0.003, CHASSIS, {
      seg: segs(q, 2, 1, 0),
    });
    if (q === 0) {
      // Yoke bolts on the outer plate
      for (const du of [-0.03, 0.018]) {
        for (const df of [-0.019, 0.019]) {
          b.bolt([outerX + side * 0.0045, du, fa + df], [side, 0, 0], 0.0036, BOLT);
        }
      }
      boltRow(
        b,
        [xr + side * 0.006 - 0.02, rr + roadR * 2 + 0.0135, fa - 0.032],
        [xr + side * 0.006 + 0.02, rr + roadR * 2 + 0.0135, fa - 0.032],
        2,
        [0, 1, 0],
        0.0034,
      );
      boltRow(
        b,
        [xr + side * 0.006 - 0.02, rr + roadR * 2 + 0.0135, fa + 0.032],
        [xr + side * 0.006 + 0.02, rr + roadR * 2 + 0.0135, fa + 0.032],
        2,
        [0, 1, 0],
        0.0034,
      );
    }
  }
  // Axle beam joining both assemblies
  b.lathe(
    [-gauge + 0.02, rr + roadR * 2 + 0.01, fa],
    [1, 0, 0],
    [
      [0.011, 0],
      [0.013, 0.004],
      [0.013, gauge * 2 - 0.044],
      [0.011, gauge * 2 - 0.04],
    ],
    segs(q, 14, 10, 6),
    CHASSIS,
    { capStart: true, capEnd: true },
  );
}

/** Wooden-coaster running gear: road wheels on the flat steel strip, guides and long up-stop hangers. */
function woodRunningGear(b: ModelBuilder, q: HifiLod, fa: number): void {
  const roadR = 0.022;
  const guideR = 0.014;
  for (const side of [-1, 1] as const) {
    const xr = side * WOOD_GAUGE;
    wheel(b, q, [xr, WOOD_RAIL_TOP + roadR, fa], [1, 0, 0], roadR, 0.02, TIRE_ROAD);
    for (const s2 of [-1, 1] as const) {
      b.roundedBox(
        [xr + s2 * 0.0185, WOOD_RAIL_TOP + roadR, fa],
        [0.0032, 0.02, 0.03],
        0.003,
        CHASSIS,
        {
          seg: segs(q, 2, 1, 0),
        },
      );
    }
    b.roundedBox(
      [xr, WOOD_RAIL_TOP + roadR * 2 + 0.008, fa],
      [0.03, 0.0055, 0.034],
      0.004,
      CHASSIS,
      {
        seg: segs(q, 2, 2, 0),
      },
    );
    // Guide wheel against the inner side-friction strip
    const gx = xr - side * (0.035 + guideR);
    wheel(b, q, [gx, -0.004, fa], [0, 1, 0], guideR, 0.013, TIRE_GUIDE);
    b.roundedBox([gx, 0.014, fa], [guideR + 0.004, 0.003, 0.012], 0.002, CHASSIS_LIGHT, {
      seg: q === 2 ? 0 : 1,
    });
    // Up-stop hanger outside the stack; its wheel runs under the overhanging upper laminations
    const hx = xr + side * 0.062;
    b.roundedBox([hx, -0.012, fa], [0.005, 0.05, 0.022], 0.004, CHASSIS, {
      seg: segs(q, 2, 1, 0),
    });
    const upU = WOOD_UPSTOP_FACE - guideR;
    wheel(b, q, [xr + side * 0.04, upU, fa], [1, 0, 0], guideR, 0.012, TIRE_GUIDE);
    b.roundedBox([xr + side * 0.05, upU, fa], [0.012, 0.004, 0.012], 0.003, CHASSIS, {
      seg: q === 2 ? 0 : 1,
    });
    if (q === 0) {
      for (const du of [-0.045, -0.012, 0.02]) {
        b.bolt([hx + side * 0.005, du, fa], [side, 0, 0], 0.0034, BOLT);
      }
    }
  }
  b.lathe(
    [-WOOD_GAUGE + 0.02, WOOD_RAIL_TOP + 0.054, fa],
    [1, 0, 0],
    [
      [0.011, 0],
      [0.013, 0.004],
      [0.013, WOOD_GAUGE * 2 - 0.044],
      [0.011, WOOD_GAUGE * 2 - 0.04],
    ],
    segs(q, 14, 10, 6),
    CHASSIS,
    { capStart: true, capEnd: true },
  );
}

/** Superellipse point of a rounded-rectangle plan (x = half width, z = half length). */
function planPoint(theta: number, a: number, bF: number, bR: number, n: number): [number, number] {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const e = 2 / n;
  const x = a * Math.sign(c) * Math.pow(Math.abs(c), e);
  const bz = s >= 0 ? bF : bR;
  const z = bz * Math.sign(s) * Math.pow(Math.abs(s), e);
  return [x, z];
}

interface TubSpec {
  /** Body centre offset along z. */
  zc: number;
  /** Half length front/rear. */
  bF: number;
  bR: number;
  /** Superellipse exponent (higher = boxier). */
  n: number;
  /** Half width as a function of height. */
  width: (u: number) => number;
  /** Profile heights from the bottom tuck to the rim. */
  levels: ReadonlyArray<{ u: number; dw?: number; surf: Surface; detail?: boolean }>;
  rimU: number;
  rimR: number;
  rimSurf: Surface;
  wall: number;
  floorU: number;
  /** Rim height boost toward the rear (seat-back shoulders), 0 = level rim. */
  rearRise?: number;
  /** Rim lowered toward the front (lead cars, so the rider sees over the nose). */
  frontDrop?: { from: number; amount: number };
}

/**
 * Molded open tub: outer shell lofted through the profile `levels`, a rolled coaming along the
 * rim, an inset inner wall down to a rubber-matted floor and a closed underside.
 */
function tub(b: ModelBuilder, q: HifiLod, t: TubSpec): void {
  const N = segs(q, 48, 30, 14);
  const thetas: number[] = [];
  for (let j = 0; j < N; j++) thetas.push((j / N) * Math.PI * 2);
  const rimRise = (z: number) => {
    const rr = t.rearRise ?? 0;
    const back = Math.max(0, (t.zc - z) / t.bR);
    let h = rr > 0 ? rr * Math.pow(back, 3) : 0;
    if (t.frontDrop) {
      const span = Math.max(1e-3, t.zc + t.bF - t.frontDrop.from);
      const k = Math.min(1, Math.max(0, (z - t.frontDrop.from) / span));
      h -= t.frontDrop.amount * k * k * (3 - 2 * k);
    }
    return h;
  };
  const ring = (u: number, inset: number, dw = 0, rise = true): V3[] =>
    thetas.map((th) => {
      const a = t.width(u) + dw - inset;
      const [x, z] = planPoint(th, a, t.bF - inset, t.bR - inset, t.n);
      return [
        x,
        u + (rise ? rimRise(z + t.zc) * ((u - t.levels[0]!.u) / (t.rimU - t.levels[0]!.u)) : 0),
        z + t.zc,
      ];
    });
  const inside: V3 = [0, (t.levels[0]!.u + t.rimU) * 0.5, t.zc];
  const levels = q === 2 ? t.levels.filter((lv) => !lv.detail) : t.levels;
  const outer = levels.map((lv) => ring(lv.u, 0, lv.dw ?? 0));
  b.loft(outer, (i) => levels[Math.min(i, levels.length - 1)]!.surf, { closed: true, inside });

  // Rolled coaming: tube following the rim loop
  const rimLoop = ring(t.rimU, t.rimR * 0.6).map((p) => [p[0], p[1] + t.rimR * 0.4, p[2]] as V3);
  rimLoop.push(rimLoop[0]!);
  b.tube(rimLoop, t.rimR, segs(q, 10, 7, 4), t.rimSurf);

  // Inner wall
  const innerLevels = [t.rimU, (t.rimU + t.floorU) * 0.5, t.floorU];
  const inner = innerLevels.map((u) => ring(u, t.wall, 0));
  b.loft(inner, INTERIOR, { closed: true, inside, facesIn: true });

  // Floor mat (fan) and underside
  const floorRing = inner[inner.length - 1]!;
  const floorStart = b.vertexCount;
  for (const p of floorRing) b.vert(p, [0, 1, 0], FLOOR_MAT);
  const fr: number[] = [];
  for (let k = 0; k < floorRing.length; k++) fr.push(floorStart + k);
  b.fan(fr, [0, t.floorU, t.zc], [0, 1, 0], FLOOR_MAT);
  const bottom = outer[0]!;
  const bs = b.vertexCount;
  for (const p of bottom) b.vert(p, [0, -1, 0], CHASSIS);
  const br: number[] = [];
  for (let k = 0; k < bottom.length; k++) br.push(bs + k);
  b.fan(br, [0, t.levels[0]!.u, t.zc], [0, -1, 0], CHASSIS, true);

  if (q < 2) {
    // Ribs on the floor mat
    const ribs = q === 0 ? 11 : 5;
    const span = (t.bF + t.bR) * 0.7;
    for (let k = 0; k < ribs; k++) {
      const z = t.zc - span * 0.5 + (span * (k + 0.5)) / ribs;
      b.roundedBox(
        [0, t.floorU + 0.001, z],
        [t.width(t.floorU) - t.wall - 0.03, 0.001, 0.0022],
        0.0009,
        FLOOR_MAT,
        {
          seg: q === 2 ? 0 : 1,
        },
      );
    }
  }
}

/**
 * Channel-stitched cushion: `cols` padded channels separated by piping grooves, laid in the
 * plane spanned by `ax` (across) and `az` (along), thickness along `ay`.
 */
function cushion(
  b: ModelBuilder,
  q: HifiLod,
  center: V3,
  axes: readonly [V3, V3, V3],
  halfW: number,
  halfT: number,
  halfL: number,
  cols: number,
  surf: Surface,
  piping: Surface,
  rows = 1,
): void {
  const c = q === 2 ? 1 : cols;
  const r = q === 2 ? 1 : rows;
  const gap = q === 2 ? 0 : Math.min(0.003, halfW * 0.06);
  const cw = (halfW * 2 - gap * (c - 1)) / c;
  const ch = (halfL * 2 - gap * (r - 1)) / r;
  for (let i = 0; i < c; i++) {
    for (let k = 0; k < r; k++) {
      const off = -halfW + cw * 0.5 + i * (cw + gap);
      const offL = -halfL + ch * 0.5 + k * (ch + gap);
      // Outer channels sit proud like bolsters
      const bolster = c >= 3 && (i === 0 || i === c - 1) ? 1.25 : 1;
      const p: V3 = [
        center[0] + axes[0][0] * off + axes[2][0] * offL + axes[1][0] * halfT * (bolster - 1),
        center[1] + axes[0][1] * off + axes[2][1] * offL + axes[1][1] * halfT * (bolster - 1),
        center[2] + axes[0][2] * off + axes[2][2] * offL + axes[1][2] * halfT * (bolster - 1),
      ];
      b.roundedBox(
        p,
        [cw * 0.5, halfT * bolster, ch * 0.5],
        Math.min(cw * 0.42, halfT * bolster * 0.7),
        surf,
        {
          axes,
          seg: segs(q, 3, 2, 0),
        },
      );
    }
  }
  if (q === 0 && c > 1) {
    // Piping welt around the cushion perimeter
    const corners: V3[] = [];
    const steps = 6;
    const edge = (sx: number, sz: number): V3 => [
      center[0] + axes[0][0] * sx + axes[2][0] * sz - axes[1][0] * halfT * 0.55,
      center[1] + axes[0][1] * sx + axes[2][1] * sz - axes[1][1] * halfT * 0.55,
      center[2] + axes[0][2] * sx + axes[2][2] * sz - axes[1][2] * halfT * 0.55,
    ];
    for (let k = 0; k <= steps; k++) corners.push(edge(-halfW + (2 * halfW * k) / steps, halfL));
    for (let k = 1; k <= steps; k++) corners.push(edge(halfW, halfL - (2 * halfL * k) / steps));
    for (let k = 1; k <= steps; k++) corners.push(edge(halfW - (2 * halfW * k) / steps, -halfL));
    for (let k = 1; k <= steps; k++) corners.push(edge(-halfW, -halfL + (2 * halfL * k) / steps));
    b.tube(corners, halfT * 0.28, 6, piping);
  }
}

/** Rotation frame tilted back by `tilt` radians about +x (seat backs). */
function tiltedAxes(tilt: number): readonly [V3, V3, V3] {
  const c = Math.cos(tilt);
  const s = Math.sin(tilt);
  // across = x; thickness normal points forward-up; along runs up the back
  return [
    [1, 0, 0],
    [0, s, c],
    [0, c, -s],
  ];
}

const LEVEL_AXES: readonly [V3, V3, V3] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

/**
 * Molded seat for one rider centred at `x`: a fiberglass shell, channel-stitched cushion and
 * backrest, a headrest pad and a chrome grab handle on the back for the rider behind.
 */
function seat(
  b: ModelBuilder,
  q: HifiLod,
  x: number,
  opts: {
    halfW: number;
    cushionU: number;
    z: number;
    backTopU: number;
    headrest: boolean;
    vinyl: Surface;
    shell: Surface;
    grabHandle: boolean;
    channels: number;
  },
): void {
  const { halfW, cushionU, z, backTopU, vinyl, shell } = opts;
  const tilt = 0.2;
  const backAxes = tiltedAxes(tilt);
  // Cushion
  cushion(
    b,
    q,
    [x, cushionU, z + 0.008],
    LEVEL_AXES,
    halfW,
    0.011,
    0.05,
    opts.channels,
    vinyl,
    VINYL_PIPING,
  );
  // Shell pan under the cushion
  b.roundedBox([x, cushionU - 0.017, z + 0.004], [halfW + 0.008, 0.008, 0.058], 0.007, shell, {
    seg: segs(q, 2, 2, 0),
  });
  // Backrest: pads + molded shell behind them
  const backH = (backTopU - cushionU) * 0.5;
  const backCenterU = cushionU + backH + 0.006;
  const backZ = z - 0.06 - Math.sin(tilt) * backH;
  cushion(
    b,
    q,
    [x, backCenterU, backZ + 0.003],
    backAxes,
    halfW * 0.94,
    0.01,
    backH * 0.86,
    opts.channels,
    vinyl,
    VINYL_PIPING,
    q === 0 ? 2 : 1,
  );
  b.roundedBox(
    [x, backCenterU, backZ - 0.012],
    [halfW + 0.009, 0.009, backH + 0.008],
    0.008,
    shell,
    {
      axes: backAxes,
      seg: segs(q, 2, 2, 0),
    },
  );
  if (opts.headrest) {
    b.roundedBox(
      [x, backTopU + 0.012, backZ - 0.018 - Math.sin(tilt) * backH],
      [halfW * 0.62, 0.02, 0.013],
      0.012,
      vinyl,
      {
        axes: backAxes,
        seg: segs(q, 4, 3, 0),
      },
    );
  }
  if (opts.grabHandle && q < 2) {
    const hz = backZ - 0.024 - Math.sin(tilt) * backH * 0.2;
    const hu = backCenterU + backH * 0.35;
    const path = smoothPath(
      [
        [x - halfW * 0.7, hu - 0.02, hz + 0.006],
        [x - halfW * 0.7, hu, hz - 0.012],
        [x, hu + 0.004, hz - 0.016],
        [x + halfW * 0.7, hu, hz - 0.012],
        [x + halfW * 0.7, hu - 0.02, hz + 0.006],
      ],
      q === 0 ? 4 : 2,
    );
    b.tube(path, 0.0042, segs(q, 10, 6, 4), CHROME, { capStart: true, capEnd: true });
  }
}

/**
 * Hinged over-the-shoulder harness for a rider centred at `x`: a hinge housing on the seat back,
 * padded shoulder bars over the shoulders and down the chest, a lap pad, a crotch belt down to
 * the seat and a ratchet cylinder behind the seat. `spread` widens the shoulder arc (the rider's
 * own harness must clear the camera).
 */
function otsrHarness(
  b: ModelBuilder,
  q: HifiLod,
  x: number,
  z: number,
  cushionU: number,
  spread: number,
  hingeU: number,
): void {
  const ts = segs(q, 14, 9, 5);
  const hingeZ = z - 0.086;
  // Hinge housing and axle
  b.roundedBox([x, hingeU, hingeZ], [0.036 * spread, 0.012, 0.016], 0.008, CHASSIS, {
    seg: segs(q, 2, 2, 0),
  });
  b.rod(
    [x - 0.044 * spread, hingeU, hingeZ],
    [x + 0.044 * spread, hingeU, hingeZ],
    0.0052,
    segs(q, 12, 8, 5),
    ALU,
  );
  for (const side of [-1, 1] as const) {
    const sx = side * spread;
    const shoulder = smoothPath(
      [
        [x + sx * 0.024, hingeU + 0.004, hingeZ + 0.008],
        [x + sx * 0.036, hingeU + 0.012, hingeZ + 0.04],
        [x + sx * 0.044, hingeU + 0.004, z - 0.012],
        [x + sx * 0.042, hingeU - 0.024, z + 0.022],
        [x + sx * 0.034, cushionU + 0.055, z + 0.046],
        [x + sx * 0.02, cushionU + 0.03, z + 0.058],
      ],
      q === 0 ? 4 : q === 1 ? 3 : 1,
    );
    // Steel arm inside the pad (visible where it leaves the hinge)
    b.tube(shoulder.slice(0, Math.max(2, Math.floor(shoulder.length * 0.22))), 0.0058, ts, ALU);
    // Foam pad: fatter over the shoulder, tapering down the chest
    b.tube(
      shoulder.slice(Math.floor(shoulder.length * 0.12)),
      (t) => 0.0125 * (1 - 0.32 * t) + 0.002 * Math.sin(t * Math.PI),
      ts,
      FOAM,
      { capStart: true, capEnd: true, aspect: 1.25 },
    );
  }
  // Lap pad joining the two chest bars
  b.roundedBox([x, cushionU + 0.034, z + 0.06], [0.03 * spread, 0.013, 0.012], 0.0115, FOAM, {
    seg: segs(q, 4, 2, 0),
  });
  // Crotch belt and buckle down to the seat front
  b.roundedBox([x, cushionU + 0.012, z + 0.058], [0.0055, 0.016, 0.0018], 0.0012, BELT, {
    seg: q === 2 ? 0 : 1,
  });
  b.roundedBox([x, cushionU + 0.024, z + 0.06], [0.007, 0.0045, 0.0032], 0.0015, CHROME, {
    seg: q === 2 ? 0 : 1,
  });
  // Ratchet / hydraulic cylinder behind the seat
  if (q < 2) {
    b.rod(
      [x + 0.018, hingeU - 0.004, hingeZ - 0.014],
      [x + 0.018, cushionU - 0.01, hingeZ - 0.03],
      0.0055,
      segs(q, 10, 6, 4),
      CHASSIS_LIGHT,
    );
    b.rod(
      [x + 0.018, hingeU - 0.004, hingeZ - 0.014],
      [x + 0.018, hingeU - 0.04, hingeZ - 0.02],
      0.0032,
      segs(q, 10, 6, 4),
      CHROME,
    );
  }
}

/** Individual lap bar: padded U-bar over the thighs on two chrome arms from a floor pivot. */
function lapBar(
  b: ModelBuilder,
  q: HifiLod,
  x: number,
  z: number,
  cushionU: number,
  halfW: number,
  floorU: number,
): void {
  const ts = segs(q, 14, 9, 5);
  const barU = cushionU + 0.03;
  const barZ = z + 0.062;
  const pad = smoothPath(
    [
      [x - halfW, barU - 0.012, barZ + 0.004],
      [x - halfW * 0.6, barU, barZ],
      [x + halfW * 0.6, barU, barZ],
      [x + halfW, barU - 0.012, barZ + 0.004],
    ],
    q === 0 ? 5 : 2,
  );
  b.tube(pad, 0.0115, ts, FOAM, { capStart: true, capEnd: true, aspect: 1.3 });
  // Pivot housing on the floor ahead of the seat
  const pivot: V3 = [x, floorU + 0.014, z + 0.11];
  b.roundedBox(pivot, [0.022, 0.014, 0.016], 0.008, CHASSIS, { seg: segs(q, 2, 2, 0) });
  for (const side of [-1, 1] as const) {
    const arm = smoothPath(
      [
        [x + side * 0.014, pivot[1] + 0.006, pivot[2]],
        [x + side * halfW * 0.5, barU - 0.03, barZ + 0.03],
        [x + side * halfW * 0.55, barU - 0.004, barZ + 0.004],
      ],
      q === 0 ? 4 : 2,
    );
    b.tube(arm, 0.0045, segs(q, 10, 6, 4), CHROME);
  }
}

/** Front drawbar with clevis, pin and rubber boot; rear receiver bracket. */
function couplers(
  b: ModelBuilder,
  q: HifiLod,
  front: boolean,
  zFront: number,
  zRear: number,
  u: number,
): void {
  const s = segs(q, 14, 9, 5);
  if (front) {
    b.rod([0, u, zFront - 0.06], [0, u, zFront + 0.035], 0.0085, s, CHASSIS);
    // Rubber bellows boot where the drawbar leaves the body
    const boot: Array<readonly [number, number]> = [];
    const folds = q === 0 ? 6 : 3;
    for (let k = 0; k <= folds * 2; k++)
      boot.push([k % 2 === 0 ? 0.0155 : 0.0125, (k / (folds * 2)) * 0.03]);
    b.lathe([0, u, zFront - 0.032], [0, 0, 1], boot, s, BOOT);
    // Clevis + pin at the tip
    b.roundedBox([0, u, zFront + 0.04], [0.012, 0.014, 0.012], 0.005, CHASSIS_LIGHT, {
      seg: segs(q, 2, 2, 0),
    });
    b.rod([0, u - 0.022, zFront + 0.04], [0, u + 0.022, zFront + 0.04], 0.0042, s, CHROME);
  }
  // Rear receiver
  b.roundedBox([0, u, zRear - 0.008], [0.018, 0.016, 0.012], 0.006, CHASSIS, {
    seg: segs(q, 2, 2, 0),
  });
  b.roundedBox([0, u, zRear - 0.012], [0.01, 0.009, 0.014], 0.004, CHASSIS_LIGHT, {
    seg: q === 2 ? 0 : 1,
  });
}

// ---------------------------------------------------------------------------------------------
// Steel car
// ---------------------------------------------------------------------------------------------

const STEEL_RIM_U = 0.15;
const STEEL_FLOOR_U = 0.086;
const STEEL_CUSHION_U = 0.106;

function steelWidth(u: number): number {
  // Tumblehome above the swage line, tuck under the skirt
  if (u > 0.118) return 0.172 - (u - 0.118) * 0.3;
  if (u < 0.082) return 0.164 + (u - 0.07) * 0.35;
  return 0.172;
}

function buildSteelCar(
  arch: 'steel-otsr' | 'steel-lap',
  variant: HifiCarVariant,
  q: HifiLod,
): ModelBuilder {
  const b = new ModelBuilder();
  const cockpit = variant === 'cockpit';
  const lead = variant !== 'trailing';
  // Car extents along z: cockpit spans the existing seated envelope (rider centred over z = 0)
  const zc = cockpit ? -0.01 : 0;
  const bR = cockpit ? 0.215 : 0.205;
  const bF = cockpit ? 0.215 : 0.205;
  const axleF = zc + 0.145;
  const axleR = zc - 0.145;

  // 1. Chassis: central box spine, cross-members to the running gear
  b.roundedBox([0, 0.074, zc], [0.03, 0.012, bR * 0.92], 0.007, CHASSIS, {
    seg: segs(q, 2, 2, 0),
    inner: 2,
  });
  for (const fa of [axleF, axleR]) steelRunningGear(b, q, fa);
  for (const fa of [axleF, axleR]) {
    b.roundedBox([0, 0.072, fa], [0.12, 0.009, 0.014], 0.006, CHASSIS, { seg: segs(q, 2, 2, 0) });
  }
  if (q === 0) {
    // Bolted cross-member clamps on the spine's flanks
    for (const fa of [axleF, axleR]) {
      for (const side of [-1, 1] as const) {
        boltRow(
          b,
          [side * 0.031, 0.068, fa - 0.008],
          [side * 0.031, 0.068, fa + 0.008],
          2,
          [side, 0, 0],
          0.0028,
        );
      }
    }
  }

  // 2. Fiberglass tub with skirt lip, swage crease and accent band
  tub(b, q, {
    zc,
    bF,
    bR,
    n: 3.4,
    width: steelWidth,
    levels: [
      { u: 0.07, surf: PAINT_DARK },
      { u: 0.076, dw: 0.004, surf: PAINT_DARK, detail: true },
      { u: 0.082, dw: 0.006, surf: PAINT_DARK, detail: true },
      { u: 0.0855, dw: 0.0035, surf: PAINT, detail: true },
      { u: 0.1, surf: PAINT },
      { u: 0.112, surf: ACCENT },
      { u: 0.1165, dw: 0.0028, surf: ACCENT, detail: true },
      { u: 0.119, dw: 0.0035, surf: PAINT, detail: true },
      { u: 0.123, surf: PAINT },
      { u: 0.137, surf: PAINT },
      { u: STEEL_RIM_U, surf: PAINT },
    ],
    rimU: STEEL_RIM_U,
    rimR: 0.0048,
    rimSurf: COAMING,
    wall: 0.012,
    floorU: STEEL_FLOOR_U,
    frontDrop: lead ? { from: zc - 0.02 + 0.07, amount: 0.05 } : undefined,
  });

  // 3. Nose fairing on lead and cockpit cars
  // The rider's own car gets a short, low prow so the track ahead stays in view from the seat;
  // other trains' lead cars keep the long sculpted nose.
  if (cockpit) steelNose(b, q, zc + bF - 0.09, zc + bF + 0.1, COCKPIT_NOSE);
  else if (lead) steelNose(b, q, zc - 0.02 + 0.07, zc + bF + 0.15);

  // 4. Seats and restraints
  const seatZ = zc - 0.02;
  if (cockpit) {
    seat(b, q, 0, {
      halfW: 0.062,
      cushionU: STEEL_CUSHION_U,
      z: seatZ,
      backTopU: arch === 'steel-otsr' ? 0.188 : 0.2,
      headrest: arch !== 'steel-otsr',
      vinyl: VINYL_BLACK,
      shell: SEAT_SHELL,
      grabHandle: true,
      channels: 3,
    });
    if (arch === 'steel-otsr') otsrHarness(b, q, 0, seatZ, STEEL_CUSHION_U, 2.85, 0.172);
    else lapBar(b, q, 0, seatZ, STEEL_CUSHION_U, 0.07, STEEL_FLOOR_U);
  } else {
    for (const x of [-0.074, 0.074]) {
      seat(b, q, x, {
        halfW: 0.056,
        cushionU: STEEL_CUSHION_U,
        z: seatZ,
        backTopU: 0.208,
        headrest: arch !== 'steel-otsr',
        vinyl: VINYL_BLACK,
        shell: SEAT_SHELL,
        grabHandle: true,
        channels: 3,
      });
      if (arch === 'steel-otsr') otsrHarness(b, q, x, seatZ, STEEL_CUSHION_U, 1, 0.222);
      else lapBar(b, q, x, seatZ, STEEL_CUSHION_U, 0.05, STEEL_FLOOR_U);
    }
    // Centre console between the seats
    b.roundedBox(
      [0, STEEL_CUSHION_U + 0.004, seatZ + 0.01],
      [0.011, 0.016, 0.06],
      0.008,
      SEAT_SHELL,
      {
        seg: segs(q, 2, 2, 0),
      },
    );
  }

  // 5. Couplers
  couplers(b, q, variant === 'trailing', zc + bF, zc - bR, 0.07);
  return b;
}

/**
 * Sculpted nose fairing: a hood that starts at the rim just ahead of the front rider's knees and
 * sweeps down to a rounded prow, with a squared-off section, a raised centre crest carrying the
 * livery stripe, two side intakes and a bumper lip below.
 */
interface NoseShape {
  /** Hood height at the windscreen end. */
  top0: number;
  /** Total hood drop to the prow. */
  drop: number;
  /** Half-width at the windscreen end. */
  hw0: number;
  /** Fraction of the half-width lost by the prow (plan-view taper). */
  taper: number;
  /** Side intakes on the flanks. */
  intakes: boolean;
}

const LONG_NOSE: NoseShape = {
  top0: STEEL_RIM_U - 0.004,
  drop: 0.058,
  hw0: 0.168,
  taper: 0.6,
  intakes: true,
};
/** Rider's own car: a low prow that sits below the sightline from the front seat to the track. */
const COCKPIT_NOSE: NoseShape = {
  top0: 0.097,
  drop: 0.01,
  hw0: 0.164,
  taper: 0.2,
  intakes: false,
};

function steelNose(
  b: ModelBuilder,
  q: HifiLod,
  z0: number,
  zTip: number,
  shape: NoseShape = LONG_NOSE,
): void {
  const rows = segs(q, 18, 10, 4);
  const cols = segs(q, 32, 18, 8);
  const len = zTip - z0;
  const rings: V3[][] = [];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const z = z0 + t * len;
    const hw = shape.hw0 * (1 - Math.pow(t, 2.6) * shape.taper);
    const topU = shape.top0 - Math.pow(t, 1.3) * shape.drop;
    const botU = 0.07 + t * 0.01;
    const ring: V3[] = [];
    for (let j = 0; j <= cols; j++) {
      const a = (j / cols) * Math.PI; // 0 = left bottom .. pi = right bottom
      const c = Math.cos(a);
      const sn = Math.sin(a);
      const x = -Math.sign(c) * Math.pow(Math.abs(c), 0.55) * hw;
      const crest = 0.005 * Math.exp(-Math.pow(c * 7, 2)) * (1 - t * 0.5);
      const u = botU + (topU - botU) * Math.pow(sn, 0.45) + crest;
      ring.push([x, u, z]);
    }
    rings.push(ring);
  }
  b.loft(
    rings,
    (_i, j) => {
      // Darker lower flanks; the livery stripe is a separate decal strip below
      const sj = j / cols;
      return sj < 0.1 || sj > 0.9 ? PAINT_DARK : PAINT;
    },
    { inside: [0, 0.09, z0 + len * 0.35] },
  );
  // Livery stripe: a thin decal strip following the crest
  const stripe: V3[][] = [];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const z = z0 + t * len;
    const hw = shape.hw0 * (1 - Math.pow(t, 2.6) * shape.taper);
    const topU = shape.top0 - Math.pow(t, 1.3) * shape.drop;
    const botU = 0.07 + t * 0.01;
    const row: V3[] = [];
    for (const x of [-0.013, -0.0065, 0, 0.0065, 0.013]) {
      const c = Math.pow(Math.abs(x) / hw, 1 / 0.55);
      const sn = Math.sqrt(Math.max(0, 1 - c * c));
      const crest = 0.005 * Math.exp(-Math.pow(c * 7, 2)) * (1 - t * 0.5);
      row.push([x, botU + (topU - botU) * Math.pow(sn, 0.45) + crest + 0.0007, z]);
    }
    stripe.push(row);
  }
  b.loft(stripe, ACCENT, { inside: [0, 0.0, z0 + len * 0.35] });
  // Belly pan closing the underside of the nose
  b.loft(
    rings.map((r) => [r[0]!, [0, r[0]![1] - 0.002, r[0]![2]] as V3, r[cols]!]),
    CHASSIS,
    { inside: [0, 0.2, z0 + len * 0.35] },
  );
  // Prow cap
  const last = rings[rows]!;
  const capStart = b.vertexCount;
  for (const p of last) b.vert(p, [0, 0, 1], PAINT);
  const capRing: number[] = [];
  for (let k = 0; k < last.length; k++) capRing.push(capStart + k);
  b.fan(capRing, [0, 0.088, zTip + 0.003], [0, 0, 1], PAINT_DARK);
  // Bumper lip wrapping the prow
  const lip: V3[] = [];
  for (let k = 0; k <= 12; k++) {
    const a = (k / 12) * Math.PI;
    lip.push([Math.cos(a) * 0.075, 0.073, zTip - 0.03 + Math.sin(a) * 0.032]);
  }
  b.tube(smoothPath(lip, q === 0 ? 3 : 1), 0.0055, segs(q, 10, 6, 4), CHASSIS_LIGHT, {
    capStart: true,
    capEnd: true,
  });
  if (q < 2 && shape.intakes) {
    // Side intakes: recessed louvres on the nose flanks
    for (const side of [-1, 1] as const) {
      const zc = z0 + len * 0.58;
      const ang = 0.42 * side;
      const ax: readonly [V3, V3, V3] = [
        [Math.cos(ang), 0, -Math.sin(ang)],
        [0, 1, 0],
        [Math.sin(ang), 0, Math.cos(ang)],
      ];
      const hx = 0.168 * (1 - Math.pow(0.58, 2.6) * 0.6) - 0.002;
      b.roundedBox([side * hx, 0.097, zc], [0.004, 0.011, 0.03], 0.0035, CHASSIS, {
        axes: ax,
        seg: 2,
      });
      if (q === 0) {
        for (let k = 0; k < 3; k++) {
          b.roundedBox(
            [side * (hx + 0.002), 0.09 + k * 0.007, zc],
            [0.0015, 0.0012, 0.026],
            0.001,
            CHASSIS_LIGHT,
            { axes: ax, seg: 1 },
          );
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Wooden coaster car
// ---------------------------------------------------------------------------------------------

const WOOD_RIM_U = 0.158;
const WOOD_FLOOR_U = 0.09;
const WOOD_CUSHION_U = 0.11;

function woodWidth(u: number): number {
  return 0.164 + Math.max(0, u - 0.09) * 0.07;
}

function buildWoodCar(variant: HifiCarVariant, q: HifiLod): ModelBuilder {
  const b = new ModelBuilder();
  const cockpit = variant === 'cockpit';
  const lead = variant !== 'trailing';
  const zc = cockpit ? -0.01 : 0;
  const bF = 0.205;
  const bR = 0.205;

  // Underframe and running gear
  b.roundedBox([0, 0.08, zc], [0.11, 0.008, bR * 0.9], 0.005, CHASSIS, {
    seg: segs(q, 2, 1, 0),
    inner: 2,
  });
  for (const fa of [zc + 0.14, zc - 0.14]) woodRunningGear(b, q, fa);

  // Upright body: high back via rear rim rise, beltline beads, accent band
  tub(b, q, {
    zc,
    bF,
    bR,
    n: 4.2,
    width: woodWidth,
    levels: [
      { u: 0.074, surf: PAINT_DARK },
      { u: 0.08, dw: 0.004, surf: PAINT_DARK, detail: true },
      { u: 0.086, dw: 0.0045, surf: PAINT, detail: true },
      { u: 0.104, surf: PAINT },
      { u: 0.108, dw: 0.0032, surf: PAINT, detail: true },
      { u: 0.112, surf: ACCENT },
      { u: 0.124, surf: ACCENT },
      { u: 0.128, dw: 0.0032, surf: PAINT, detail: true },
      { u: 0.132, surf: PAINT },
      { u: WOOD_RIM_U, surf: PAINT },
    ],
    rimU: WOOD_RIM_U,
    rimR: 0.0062,
    rimSurf: CHROME,
    wall: 0.012,
    floorU: WOOD_FLOOR_U,
    rearRise: 0.058,
    frontDrop: lead ? { from: zc - 0.035 + 0.08, amount: 0.05 } : undefined,
  });

  // Bench seat (one per car, two riders), tufted channels, tall padded back
  const benchHalf = 0.138;
  const seatZ = zc - 0.035;
  cushion(
    b,
    q,
    [0, WOOD_CUSHION_U, seatZ + 0.01],
    LEVEL_AXES,
    benchHalf,
    0.012,
    0.055,
    7,
    VINYL_RED,
    VINYL_RED_DEEP,
  );
  const backAxes = tiltedAxes(0.16);
  const backH = 0.046;
  cushion(
    b,
    q,
    [0, WOOD_CUSHION_U + backH + 0.012, seatZ - 0.062],
    backAxes,
    benchHalf,
    0.011,
    backH,
    7,
    VINYL_RED,
    VINYL_RED_DEEP,
  );
  if (q < 2) {
    // Chrome grab bar across the back of the seat for the bench behind
    const gu = WOOD_CUSHION_U + backH * 1.5;
    const gz = seatZ - 0.086;
    b.tube(
      smoothPath(
        [
          [-benchHalf, gu - 0.02, gz + 0.012],
          [-benchHalf + 0.012, gu, gz - 0.004],
          [benchHalf - 0.012, gu, gz - 0.004],
          [benchHalf, gu - 0.02, gz + 0.012],
        ],
        q === 0 ? 4 : 2,
      ),
      0.005,
      segs(q, 12, 7, 4),
      CHROME,
      { capStart: true, capEnd: true },
    );
  }

  // Ratcheting lap bar spanning the bench on a centre post
  const barU = WOOD_CUSHION_U + 0.03;
  const barZ = seatZ + (cockpit ? 0.085 : 0.066);
  b.tube(
    smoothPath(
      [
        [-benchHalf * 0.86, barU - 0.006, barZ],
        [0, barU + 0.002, barZ],
        [benchHalf * 0.86, barU - 0.006, barZ],
      ],
      q === 0 ? 6 : 2,
    ),
    0.012,
    segs(q, 14, 9, 5),
    VINYL_RED_DEEP,
    { capStart: true, capEnd: true, aspect: 1.25 },
  );
  for (const side of [-1, 1] as const) {
    b.rod(
      [side * benchHalf * 0.86, barU - 0.006, barZ],
      [side * benchHalf * 0.93, barU - 0.006, barZ],
      0.009,
      segs(q, 12, 8, 5),
      CHROME,
    );
  }
  const post: V3 = [0, WOOD_FLOOR_U + 0.016, seatZ + 0.112];
  b.roundedBox(post, [0.026, 0.016, 0.018], 0.007, CHASSIS, { seg: segs(q, 2, 2, 0) });
  b.tube(
    smoothPath(
      [
        [0, post[1] + 0.01, post[2]],
        [0, barU - 0.03, barZ + 0.03],
        [0, barU - 0.008, barZ + 0.004],
      ],
      q === 0 ? 4 : 2,
    ),
    0.0062,
    segs(q, 12, 7, 4),
    CHROME,
  );
  if (q === 0) {
    // Ratchet teeth on the post housing
    for (let k = 0; k < 5; k++) {
      b.roundedBox(
        [0.03, post[1] - 0.008 + k * 0.004, post[2]],
        [0.003, 0.0012, 0.012],
        0.0008,
        CHASSIS_LIGHT,
        { seg: 1 },
      );
    }
  }

  // Rider's own car: a shallow cowl below the sightline so the track ahead stays visible
  if (cockpit) woodFascia(b, q, zc + bF - 0.08, zc + bF + 0.12, 0.14);
  else if (lead) woodFascia(b, q, zc - 0.035 + 0.08, zc + bF + 0.12);
  couplers(b, q, variant === 'trailing', zc + bF, zc - bR, 0.074);
  return b;
}

/**
 * Lead-car front: a bullnose cowl that covers the front of the tub at rim height and rolls down
 * to a front face carrying twin headlights in chrome bezels, a centre emblem and a chrome bumper.
 */
function woodFascia(
  b: ModelBuilder,
  q: HifiLod,
  zStart: number,
  zf: number,
  top0 = WOOD_RIM_U - 0.008,
): void {
  const rows = segs(q, 14, 8, 4);
  const cols = segs(q, 28, 16, 8);
  const len = zf - zStart;
  const rings: V3[][] = [];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    // Bullnose: flat for most of its length, then rolls down hard at the front
    const roll = Math.pow(t, 3.2);
    const z = zStart + len * (t - roll * 0.12);
    const hw = woodWidth(0.15) * (1 - roll * 0.1);
    const topU = top0 - t * 0.01 - roll * 0.026;
    const botU = 0.074;
    const ring: V3[] = [];
    for (let j = 0; j <= cols; j++) {
      const a = (j / cols) * Math.PI;
      const c = Math.cos(a);
      const sn = Math.sin(a);
      const x = -Math.sign(c) * Math.pow(Math.abs(c), 0.4) * hw;
      const u = botU + (topU - botU) * Math.pow(sn, 0.3);
      ring.push([x, u, z]);
    }
    rings.push(ring);
  }
  b.loft(rings, (i) => (i === Math.round(rows * 0.45) ? ACCENT : PAINT), {
    inside: [0, 0.1, zStart + len * 0.3],
  });
  // Belly pan under the cowl
  b.loft(
    rings.map((r) => [r[0]!, [0, r[0]![1] - 0.002, r[0]![2]] as V3, r[cols]!]),
    CHASSIS,
    { inside: [0, 0.2, zStart + len * 0.3] },
  );
  // Front face closing the roll-under
  const last = rings[rows]!;
  const cs = b.vertexCount;
  for (const p of last) b.vert(p, [0, 0, 1], PAINT_DARK);
  const ring: number[] = [];
  for (let k = 0; k < last.length; k++) ring.push(cs + k);
  b.fan(ring, [0, 0.085, zf - len * 0.12 + 0.002], [0, 0, 1], PAINT_DARK);
  // Chrome bumper
  b.tube(
    smoothPath(
      [
        [-0.168, 0.079, zf - 0.07],
        [-0.15, 0.079, zf - 0.02],
        [-0.1, 0.079, zf + 0.006],
        [0.1, 0.079, zf + 0.006],
        [0.15, 0.079, zf - 0.02],
        [0.168, 0.079, zf - 0.07],
      ],
      q === 0 ? 4 : 2,
    ),
    0.0075,
    segs(q, 14, 8, 5),
    CHROME,
    { capStart: true, capEnd: true },
  );
  // Headlights on the rolled front: chrome bezel, emissive lamp
  const faceZ = zf - len * 0.12 + 0.003;
  // Lamps and emblem sit on the front face, which is lower on the rider's shallow cowl
  const lampU = Math.min(0.097, top0 - 0.05);
  for (const side of [-1, 1] as const) {
    const c: V3 = [side * 0.098, lampU, faceZ - 0.004];
    const sg = segs(q, 18, 12, 6);
    b.lathe(
      c,
      [0, 0, 1],
      [
        [0.0132, -0.004],
        [0.0148, 0.003],
        [0.0136, 0.007],
        [0.011, 0.0074],
      ],
      sg,
      CHROME,
    );
    b.lathe(
      c,
      [0, 0, 1],
      [
        [0.011, 0.0047],
        [0.0062, 0.0074],
        [0.0001, 0.0086],
      ],
      sg,
      LAMP,
    );
  }
  if (q < 2) {
    // Centre emblem roundel on the front face
    b.lathe(
      [0, lampU + 0.002, faceZ - 0.003],
      [0, 0, 1],
      [
        [0.0095, 0],
        [0.0095, 0.003],
        [0.0066, 0.0048],
        [0.0001, 0.0055],
      ],
      segs(q, 16, 10, 6),
      ACCENT,
    );
  }
}

// ---------------------------------------------------------------------------------------------
// Baking, colouring and caching
// ---------------------------------------------------------------------------------------------

const bakedCache = new Map<string, BakedModel>();

export function hifiCarKey(arch: HifiCarArchetype, variant: HifiCarVariant, lod: HifiLod): string {
  return `${arch}|${variant}|${lod}`;
}

/** Cached baked model, or undefined while it has not been baked yet. */
export function peekHifiCarModel(
  arch: HifiCarArchetype,
  variant: HifiCarVariant,
  lod: HifiLod,
): BakedModel | undefined {
  return bakedCache.get(hifiCarKey(arch, variant, lod));
}

/** Stores a model baked elsewhere (the bake worker). */
export function storeHifiCarModel(key: string, model: BakedModel): void {
  bakedCache.set(key, model);
}

/** Baked, colour-independent car model (cached). */
export function getHifiCarModel(
  arch: HifiCarArchetype,
  variant: HifiCarVariant,
  lod: HifiLod,
): BakedModel {
  const key = hifiCarKey(arch, variant, lod);
  const hit = bakedCache.get(key);
  if (hit) return hit;
  const b = arch === 'wood' ? buildWoodCar(variant, lod) : buildSteelCar(arch, variant, lod);
  const baked = bakeModel(b, {
    voxel: lod === 0 ? 0.0024 : lod === 1 ? 0.0034 : 0.005,
    aoRays: lod === 0 ? 24 : lod === 1 ? 16 : 10,
    aoReach: 0.045,
  });
  bakedCache.set(key, baked);
  return baked;
}

function lumOf(c: Rgb): number {
  return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
}

/** Livery accent: dark trim on bright paint, warm ivory on dark paint. */
export function hifiAccentColor(primary: Rgb): Rgb {
  return lumOf(primary) > 0.64 ? [0.15, 0.17, 0.21] : [0.95, 0.92, 0.85];
}

/** Interleaved lit vertices for a coloured car (stride 10: pos, normal, rgb, material). */
export interface ColoredCarMesh {
  vertices: Float32Array;
  index: Uint32Array;
  vertexCount: number;
}

const coloredCache = new Map<string, ColoredCarMesh>();

/**
 * Applies a livery to a baked model: slot colours, gel-coat chips and scuffs on exposed edges
 * (`convex` × per-vertex noise), grime in creases and the baked ambient occlusion.
 */
export function colorHifiCar(
  arch: HifiCarArchetype,
  variant: HifiCarVariant,
  lod: HifiLod,
  primary: Rgb,
): ColoredCarMesh {
  const key = `${arch}|${variant}|${lod}|${primary[0].toFixed(3)},${primary[1].toFixed(3)},${primary[2].toFixed(3)}`;
  const hit = coloredCache.get(key);
  if (hit) return hit;
  const m = getHifiCarModel(arch, variant, lod);
  const accent = hifiAccentColor(primary);
  const dark: Rgb = [primary[0] * 0.62, primary[1] * 0.62, primary[2] * 0.62];
  const primer: Rgb = [0.78, 0.77, 0.74];
  const grime: Rgb = [0.16, 0.14, 0.12];
  const out = new Float32Array(m.vertexCount * 10);
  for (let v = 0; v < m.vertexCount; v++) {
    const slot = m.slot[v]!;
    const base: Rgb =
      slot === PaintSlot.Primary
        ? primary
        : slot === PaintSlot.PrimaryDark
          ? dark
          : slot === PaintSlot.Accent
            ? accent
            : WHITE;
    let r = base[0] * m.col[v * 3]!;
    let g = base[1] * m.col[v * 3 + 1]!;
    let bl = base[2] * m.col[v * 3 + 2]!;
    const px = m.pos[v * 3]!;
    const py = m.pos[v * 3 + 1]!;
    const pz = m.pos[v * 3 + 2]!;
    const wear = m.wear[v]!;
    if (wear > 0) {
      const edge = Math.max(0, (m.convex[v]! - 0.74) / 0.22);
      const n = hashNoise3(px * 160, py * 160, pz * 160);
      const chip = Math.min(1, edge * wear * (n > 0.62 ? 1 : 0.12)) * 0.45;
      r += (primer[0] - r) * chip;
      g += (primer[1] - g) * chip;
      bl += (primer[2] - bl) * chip;
      const crease = Math.max(0, (0.36 - m.convex[v]!) / 0.36) * 0.22 * wear;
      r += (grime[0] - r) * crease;
      g += (grime[1] - g) * crease;
      bl += (grime[2] - bl) * crease;
      // Subtle large-scale paint tone drift (sun fade / repaint patches)
      const drift = 0.985 + 0.03 * hashNoise3(px * 12 + 7, py * 12, pz * 12);
      r *= drift;
      g *= drift;
      bl *= drift;
    }
    const ao = m.ao[v]!;
    const occl = 0.38 + 0.62 * Math.pow(ao, 1.25);
    const mat = m.mat[v]!;
    const k = mat === MAT_EMISSIVE ? 1 : occl;
    const o = v * 10;
    out[o] = px;
    out[o + 1] = py;
    out[o + 2] = pz;
    out[o + 3] = m.nrm[v * 3]!;
    out[o + 4] = m.nrm[v * 3 + 1]!;
    out[o + 5] = m.nrm[v * 3 + 2]!;
    out[o + 6] = Math.min(1, r * k);
    out[o + 7] = Math.min(1, g * k);
    out[o + 8] = Math.min(1, bl * k);
    out[o + 9] = mat;
  }
  const mesh: ColoredCarMesh = { vertices: out, index: m.index, vertexCount: m.vertexCount };
  coloredCache.set(key, mesh);
  return mesh;
}

/** Minimal sink for transformed triangles (matches `FloatBuilder.pushVertex`). */
export interface LitVertexSink {
  pushVertex(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    r: number,
    g: number,
    b: number,
    mat: number,
  ): void;
}

/** Expands an indexed coloured car into world-space triangles in the car's (pos, R, U, F) frame. */
export function emitHifiCar(
  sink: LitVertexSink,
  mesh: ColoredCarMesh,
  pos: { x: number; y: number; z: number },
  R: { x: number; y: number; z: number },
  U: { x: number; y: number; z: number },
  F: { x: number; y: number; z: number },
): void {
  const v = mesh.vertices;
  const idx = mesh.index;
  for (let t = 0; t < idx.length; t++) {
    const o = idx[t]! * 10;
    const lx = v[o]!;
    const ly = v[o + 1]!;
    const lz = v[o + 2]!;
    const nx = v[o + 3]!;
    const ny = v[o + 4]!;
    const nz = v[o + 5]!;
    sink.pushVertex(
      pos.x + R.x * lx + U.x * ly + F.x * lz,
      pos.y + R.y * lx + U.y * ly + F.y * lz,
      pos.z + R.z * lx + U.z * ly + F.z * lz,
      R.x * nx + U.x * ny + F.x * nz,
      R.y * nx + U.y * ny + F.y * nz,
      R.z * nx + U.z * ny + F.z * nz,
      v[o + 6]!,
      v[o + 7]!,
      v[o + 8]!,
      v[o + 9]!,
    );
  }
}

/** Distance from the seated eye to the nearest vertex of a cockpit model (for tests). */
export function hifiCockpitEyeClearance(arch: HifiCarArchetype, lod: HifiLod): number {
  const m = getHifiCarModel(arch, 'cockpit', lod);
  let best = Infinity;
  for (let v = 0; v < m.vertexCount; v++) {
    const d = Math.hypot(m.pos[v * 3]!, m.pos[v * 3 + 1]! - EYE_U, m.pos[v * 3 + 2]!);
    if (d < best) best = d;
  }
  return best;
}
