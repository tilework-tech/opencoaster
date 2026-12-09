/**
 * Bolted track hardware for the 3D Coaster Cam, modelled once and drawn GPU-instanced wherever
 * the track needs it. Sized from real steel and wooden coaster structure at 1 tile ≈ 6 m:
 *
 * - `steel-tie`: a tubular-track crosstie — welded sleeve around the spine, two box-section
 *   arms rising to the running rails, a cradle plate under each rail with bolted cheek plates
 *   and triangular gussets at the spine.
 * - `column-base`: chamfered concrete pier, steel base plate with four anchor studs, nuts and
 *   washers, and four gusset fins welding the column foot to the plate.
 * - `column-cap`: flared column head with a bolted flange ring under the track saddle.
 * - `column-splice`: a mid-height bolted flange splice on tall columns.
 * - `grating`: one bay of lift-hill catwalk — serrated bearing bars, cross rods and toe boards.
 * - `wood-footing`: concrete pier with a galvanised post anchor strap and through-bolts.
 * - `wood-joint`: a pair of carriage bolts with square washers where a ledger crosses a post.
 *
 * Local frame: x = track right, y = track up, z = track forward (columns: y = world up).
 */
import {
  bakeModel,
  hashNoise3,
  ModelBuilder,
  PaintSlot,
  type BakedModel,
  type Rgb,
  type Surface,
  type V3,
} from './coaster-pov-modeling';

const MAT_STEEL = 3;
const MAT_MASONRY = 10;
const MAT_METAL = 16;

export type TrackKitPart =
  | 'steel-tie'
  | 'column-base'
  | 'column-cap'
  | 'column-splice'
  | 'grating'
  | 'wood-footing'
  | 'wood-joint';

/** Paint: Primary = the part's structural colour (spine/support paint), Accent = rail colour. */
const PAINT: Surface = { col: [1, 1, 1], mat: MAT_STEEL, slot: PaintSlot.Primary, wear: 0.6 };
const PAINT_SHADE: Surface = {
  col: [0.86, 0.86, 0.86],
  mat: MAT_STEEL,
  slot: PaintSlot.Primary,
  wear: 0.6,
};
const RAIL_PAINT: Surface = { col: [1, 1, 1], mat: MAT_STEEL, slot: PaintSlot.Accent, wear: 0.4 };
const CONCRETE: Surface = { col: [0.72, 0.71, 0.67], mat: MAT_MASONRY, wear: 0.3 };
const GALV: Surface = { col: [0.62, 0.64, 0.66], mat: MAT_METAL };
const BOLT: Surface = { col: [0.5, 0.51, 0.53], mat: MAT_METAL };
const GRATE: Surface = { col: [0.5, 0.52, 0.55], mat: MAT_METAL };
const GRATE_DARK: Surface = { col: [0.34, 0.35, 0.37], mat: MAT_STEEL };

/** Track geometry shared with `buildAllTracksMesh`. */
export const KIT_GAUGE = 0.145;
export const KIT_RAIL_R = 0.021;
export const KIT_SPINE_U = -0.075;
export const KIT_SPINE_R = 0.036;
/** Steel column radius used by the support kit (matches the static column). */
export const KIT_COLUMN_R = 0.048;
/** Catwalk bay length along the track. */
export const KIT_GRATING_BAY = 0.1;

function steelTie(b: ModelBuilder): void {
  // Welded sleeve around the spine
  b.lathe(
    [0, KIT_SPINE_U, -0.02],
    [0, 0, 1],
    [
      [KIT_SPINE_R + 0.002, 0],
      [KIT_SPINE_R + 0.0065, 0.004],
      [KIT_SPINE_R + 0.0065, 0.036],
      [KIT_SPINE_R + 0.002, 0.04],
    ],
    12,
    PAINT_SHADE,
  );
  for (const side of [-1, 1] as const) {
    // Box-section arm from the sleeve shoulder up to the rail cradle
    const a: V3 = [side * (KIT_SPINE_R * 0.7), KIT_SPINE_U + KIT_SPINE_R * 0.55, 0];
    const c: V3 = [side * (KIT_GAUGE - 0.006), -KIT_RAIL_R - 0.012, 0];
    const dx = c[0] - a[0];
    const dy = c[1] - a[1];
    const len = Math.hypot(dx, dy);
    const ax: V3 = [dx / len, dy / len, 0];
    const ay: V3 = [-ax[1], ax[0], 0];
    b.roundedBox(
      [(a[0] + c[0]) * 0.5, (a[1] + c[1]) * 0.5, 0],
      [len * 0.5 + 0.004, 0.0085, 0.011],
      0.003,
      PAINT,
      { axes: [ax, ay, [0, 0, 1]], seg: 1 },
    );
    // Gusset under the arm at the spine
    const g: V3 = [side * (KIT_SPINE_R + 0.014), KIT_SPINE_U + 0.006, 0];
    b.roundedBox(g, [0.014, 0.012, 0.0022], 0.0015, PAINT_SHADE, {
      axes: [
        [Math.cos(0.6) * side, Math.sin(0.6), 0],
        [-Math.sin(0.6) * side, Math.cos(0.6), 0],
        [0, 0, 1],
      ],
      seg: 0,
    });
    // Rail cradle: saddle block under the rail and two cheek plates
    const rx = side * KIT_GAUGE;
    b.roundedBox([rx, -KIT_RAIL_R - 0.006, 0], [0.017, 0.007, 0.014], 0.0035, PAINT, { seg: 1 });
    for (const cz of [-1, 1] as const) {
      b.roundedBox(
        [rx, -KIT_RAIL_R * 0.45, cz * 0.0115],
        [0.019, 0.0155, 0.0024],
        0.0018,
        RAIL_PAINT,
        { seg: 0 },
      );
      // One four-sided through-bolt per cheek plate keeps the tie cheap to instance
      b.bolt([rx, -KIT_RAIL_R - 0.002, cz * 0.0139], [0, 0, cz], 0.0026, BOLT, 4);
    }
  }
}

function columnBase(b: ModelBuilder): void {
  // Pier: chamfered concrete, extends below grade so slopes never show its underside
  b.roundedBox([0, -0.02, 0], [0.078, 0.05, 0.078], 0.008, CONCRETE, { seg: 1 });
  // Base plate
  b.roundedBox([0, 0.0335, 0], [0.058, 0.0045, 0.058], 0.0025, PAINT, { seg: 1 });
  // Anchor studs: washer, nut, protruding thread
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      const p: V3 = [sx * 0.043, 0.038, sz * 0.043];
      b.lathe(
        p,
        [0, 1, 0],
        [
          [0.0085, 0],
          [0.0085, 0.0012],
          [0.0062, 0.0014],
          [0.0062, 0.0062],
          [0.005, 0.0072],
          [0.0034, 0.0074],
          [0.0034, 0.0118],
          [0.0026, 0.0128],
        ],
        6,
        GALV,
        { capEnd: true, smoothProfile: false, phase: Math.PI / 6 },
      );
    }
  }
  // Column foot: flared collar and four gusset fins
  b.lathe(
    [0, 0.038, 0],
    [0, 1, 0],
    [
      [KIT_COLUMN_R * 1.32, 0],
      [KIT_COLUMN_R * 1.18, 0.006],
      [KIT_COLUMN_R * 1.06, 0.016],
      [KIT_COLUMN_R * 1.04, 0.03],
    ],
    14,
    PAINT,
  );
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    const dir: V3 = [Math.cos(a), 0, Math.sin(a)];
    b.roundedBox(
      [dir[0] * (KIT_COLUMN_R + 0.012), 0.052, dir[2] * (KIT_COLUMN_R + 0.012)],
      [0.012, 0.014, 0.0022],
      0.0015,
      PAINT_SHADE,
      { axes: [dir, [0, 1, 0], [-dir[2], 0, dir[0]]], seg: 1 },
    );
  }
}

function boltedFlange(b: ModelBuilder, y: number, r: number, bolts: number): void {
  b.lathe(
    [0, y - 0.006, 0],
    [0, 1, 0],
    [
      [r * 0.98, 0],
      [r * 1.42, 0.0005],
      [r * 1.45, 0.003],
      [r * 1.45, 0.0052],
      [r * 1.42, 0.006],
      [r * 1.45, 0.0068],
      [r * 1.45, 0.0095],
      [r * 1.42, 0.012],
      [r * 0.98, 0.0125],
    ],
    16,
    PAINT_SHADE,
    { smoothProfile: false },
  );
  for (let k = 0; k < bolts; k++) {
    const a = (k / bolts) * Math.PI * 2;
    const p: V3 = [Math.cos(a) * r * 1.26, y + 0.0062, Math.sin(a) * r * 1.26];
    b.bolt(p, [0, 1, 0], 0.0028, BOLT);
  }
}

function columnCap(b: ModelBuilder): void {
  // Flared head under the saddle
  b.lathe(
    [0, -0.06, 0],
    [0, 1, 0],
    [
      [KIT_COLUMN_R * 1.01, 0],
      [KIT_COLUMN_R * 1.04, 0.02],
      [KIT_COLUMN_R * 1.2, 0.04],
      [KIT_COLUMN_R * 1.3, 0.046],
    ],
    14,
    PAINT,
  );
  boltedFlange(b, -0.008, KIT_COLUMN_R * 1.05, 8);
}

function columnSplice(b: ModelBuilder): void {
  boltedFlange(b, 0, KIT_COLUMN_R * 1.02, 8);
}

function grating(b: ModelBuilder): void {
  const halfW = 0.07;
  const halfL = KIT_GRATING_BAY * 0.5;
  if (b instanceof LiteBuilder) {
    b.roundedBox([0, -0.004, 0], [halfW, 0.0042, halfL], 0, GRATE_DARK, { seg: 0 });
    return;
  }
  // Bearing bars along the walkway
  const bars = 11;
  for (let k = 0; k < bars; k++) {
    const x = -halfW + (2 * halfW * k) / (bars - 1);
    b.roundedBox(
      [x, -0.004, 0],
      [0.0011, 0.0042, halfL - 0.0008],
      0,
      k === 0 || k === bars - 1 ? GRATE_DARK : GRATE,
      {
        seg: 0,
      },
    );
  }
  // Cross rods
  for (let k = 0; k < 4; k++) {
    const z = -halfL + (k + 0.5) * (KIT_GRATING_BAY / 4);
    b.roundedBox([0, -0.0035, z], [halfW, 0.0012, 0.0012], 0, GRATE_DARK, { seg: 0 });
  }
  // Toe boards on both edges
  for (const side of [-1, 1] as const) {
    b.roundedBox([side * (halfW + 0.0025), 0.006, 0], [0.0016, 0.012, halfL], 0.001, PAINT_SHADE, {
      seg: 1,
    });
  }
  // Support angle under the bay
  b.roundedBox([0, -0.011, 0], [halfW, 0.0022, 0.005], 0.0012, PAINT, { seg: 1 });
}

function woodFooting(b: ModelBuilder): void {
  b.roundedBox([0, -0.025, 0], [0.066, 0.05, 0.066], 0.008, CONCRETE, { seg: 1 });
  // Galvanised U-strap anchor gripping the post foot, through-bolted twice
  for (const side of [-1, 1] as const) {
    b.roundedBox([side * 0.031, 0.05, 0], [0.0022, 0.026, 0.017], 0.0012, GALV, { seg: 1 });
    for (const y of [0.04, 0.064]) b.bolt([side * 0.0332, y, 0], [side, 0, 0], 0.0034, BOLT);
  }
  b.roundedBox([0, 0.0265, 0], [0.034, 0.0022, 0.019], 0.0012, GALV, { seg: 1 });
}

function woodJoint(b: ModelBuilder): void {
  // Two carriage bolts with square washers through a ledger/post crossing, facing +z
  for (const y of [-0.009, 0.009]) {
    b.roundedBox([0, y, 0.0012], [0.0058, 0.0058, 0.0012], 0.0008, GALV, { seg: 1 });
    b.lathe(
      [0, y, 0.0024],
      [0, 0, 1],
      [
        [0.0042, 0],
        [0.0038, 0.0012],
        [0.0022, 0.0022],
        [0.0001, 0.0025],
      ],
      6,
      BOLT,
    );
  }
}

/**
 * Far-LOD builder: bolts are dropped, fillets become plain faces and lathes are capped at eight
 * sides, so distant hardware keeps its silhouette at a fraction of the triangles.
 */
class LiteBuilder extends ModelBuilder {
  override bolt(): void {}

  override roundedBox(
    center: V3,
    half: V3,
    _r: number,
    surf: Surface,
    opts: { axes?: readonly [V3, V3, V3]; seg?: number; inner?: number } = {},
  ): void {
    super.roundedBox(center, half, 0, surf, { ...opts, seg: 0 });
  }

  override lathe(
    origin: V3,
    axis: V3,
    profile: ReadonlyArray<readonly [number, number]>,
    segs: number,
    surf: Surface | ((k: number) => Surface),
    opts: { capStart?: boolean; capEnd?: boolean; phase?: number; smoothProfile?: boolean } = {},
  ): void {
    super.lathe(origin, axis, profile, Math.min(segs, 8), surf, opts);
  }
}

const BUILDERS: Record<TrackKitPart, (b: ModelBuilder) => void> = {
  'steel-tie': steelTie,
  'column-base': columnBase,
  'column-cap': columnCap,
  'column-splice': columnSplice,
  grating,
  'wood-footing': woodFooting,
  'wood-joint': woodJoint,
};

const baked = new Map<string, BakedModel>();

/** Baked kit part; `lite` is the far LOD. */
export function getTrackKitModel(part: TrackKitPart, lite = false): BakedModel {
  const key = `${part}|${lite ? 1 : 0}`;
  const hit = baked.get(key);
  if (hit) return hit;
  const b = lite ? new LiteBuilder() : new ModelBuilder();
  BUILDERS[part](b);
  const m = bakeModel(b, { voxel: 0.0022, aoRays: 14, aoReach: 0.03 });
  baked.set(key, m);
  return m;
}

/** Interleaved lit vertices (stride 10) for a kit part in a given paint scheme. */
export function colorTrackKit(
  part: TrackKitPart,
  paint: Rgb,
  railPaint: Rgb,
  lite = false,
): { vertices: Float32Array; index: Uint32Array } {
  const m = getTrackKitModel(part, lite);
  const out = new Float32Array(m.vertexCount * 10);
  for (let v = 0; v < m.vertexCount; v++) {
    const slot = m.slot[v]!;
    const base: Rgb =
      slot === PaintSlot.Primary ? paint : slot === PaintSlot.Accent ? railPaint : [1, 1, 1];
    let r = base[0] * m.col[v * 3]!;
    let g = base[1] * m.col[v * 3 + 1]!;
    let bl = base[2] * m.col[v * 3 + 2]!;
    const px = m.pos[v * 3]!;
    const py = m.pos[v * 3 + 1]!;
    const pz = m.pos[v * 3 + 2]!;
    const wear = m.wear[v]!;
    if (wear > 0) {
      // Edge wear toward bare steel and rust bloom in creases
      const edge = Math.max(0, (m.convex[v]! - 0.68) / 0.3) * wear;
      const n = hashNoise3(px * 220, py * 220, pz * 220);
      const chip = Math.min(1, edge * (n > 0.55 ? 0.8 : 0.2)) * 0.45;
      r += (0.55 - r) * chip;
      g += (0.55 - g) * chip;
      bl += (0.56 - bl) * chip;
      const crease = Math.max(0, (0.4 - m.convex[v]!) / 0.4) * 0.4 * wear;
      r += (0.32 - r) * crease;
      g += (0.2 - g) * crease;
      bl += (0.12 - bl) * crease;
    }
    const occl = 0.35 + 0.65 * Math.pow(m.ao[v]!, 1.1);
    const o = v * 10;
    out[o] = px;
    out[o + 1] = py;
    out[o + 2] = pz;
    out[o + 3] = m.nrm[v * 3]!;
    out[o + 4] = m.nrm[v * 3 + 1]!;
    out[o + 5] = m.nrm[v * 3 + 2]!;
    out[o + 6] = Math.min(1, r * occl);
    out[o + 7] = Math.min(1, g * occl);
    out[o + 8] = Math.min(1, bl * occl);
    out[o + 9] = m.mat[v]!;
  }
  return { vertices: out, index: m.index };
}

/** One placed kit part: column-major 4x4 transform (x, y, z axes and origin). */
export interface TrackKitInstance {
  part: TrackKitPart;
  paint: Rgb;
  railPaint: Rgb;
  m: Float32Array;
}

export function kitMatrix(
  pos: { x: number; y: number; z: number },
  X: { x: number; y: number; z: number },
  Y: { x: number; y: number; z: number },
  Z: { x: number; y: number; z: number },
): Float32Array {
  return new Float32Array([
    X.x,
    X.y,
    X.z,
    0,
    Y.x,
    Y.y,
    Y.z,
    0,
    Z.x,
    Z.y,
    Z.z,
    0,
    pos.x,
    pos.y,
    pos.z,
    1,
  ]);
}
