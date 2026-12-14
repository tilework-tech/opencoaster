import { TILE_UNITS } from '../sim/core/constants';
import { CLEARANCE_SLACK, groundHeightAt, ROOF_DEPTH } from '../sim/track/clearance';
import type { PovTrackSpline } from './coaster-pov-camera';
import { POV_TRAIN_PROFILE, povClearanceProfile } from './coaster-pov-clearance';
import type { MapData } from './renderer';

type Point = [number, number, number];
type Plane = (p: Point) => number;
type Quad = [Point, Point, Point, Point];
interface TunnelFace {
  corners: Quad;
  color: Point;
  floor: boolean;
}

interface Span {
  /** First and last spline sample of the span. */
  from: number;
  to: number;
  arc: number;
  faces: TunnelFace[];
  fromQuad: Quad;
  toQuad: Quad;
}

const wall: Point = [0.24, 0.19, 0.16];
const ceiling: Point = [0.13, 0.105, 0.09];
const floor: Point = [0.22, 0.19, 0.17];
const timber: Point = [0.43, 0.29, 0.16];
const stone: Point = [0.55, 0.48, 0.39];

/** Longest lining span, in spline samples, and how far it may stray from the samples it skips. */
const MAX_MERGE = 16;
const MERGE_TOLERANCE = 0.015;

/** Sweep a vertical cross section along the track. The lift includes banking and the deck,
 * so measure cover from the original track datum and clearance from the lifted car. Each
 * section bounds the banked clearance envelope, and runs of near-identical sections merge into
 * one span, since software GL pays per triangle. */
function tunnelSpans(map: MapData, sp: PovTrackSpline): Span[] {
  const spans: Span[] = [];
  const profile = povClearanceProfile(sp.style, sp.railRiseTiles);
  const n = sp.count;
  // Lateral (left, right) and vertical (bottom, top) bounds of the banked envelope per sample.
  const bounds = new Float32Array(n * 4);
  const trainTop = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = 3 * i;
    const fx = sp.forward[o],
      fz = sp.forward[o + 2];
    const h = Math.hypot(fx, fz) || 1;
    const lx = -fz / h,
      lz = fx / h;
    let left = Infinity,
      right = -Infinity,
      bottom = Infinity,
      top = -Infinity,
      train = -Infinity;
    for (const p of [profile, POV_TRAIN_PROFILE()])
      for (const across of [-p.halfWidth, p.halfWidth])
        for (const up of [p.down, p.top]) {
          const x = sp.right[o] * across + sp.up[o] * up,
            y = sp.right[o + 1] * across + sp.up[o + 1] * up,
            z = sp.right[o + 2] * across + sp.up[o + 2] * up;
          if (p !== profile) {
            train = Math.max(train, y);
            continue;
          }
          const lateral = x * lx + z * lz;
          left = Math.min(left, lateral);
          right = Math.max(right, lateral);
          bottom = Math.min(bottom, y);
          top = Math.max(top, y);
        }
    bounds[i * 4] = Math.min(-0.375, left - 0.1);
    bounds[i * 4 + 1] = Math.max(0.375, right + 0.1);
    bounds[i * 4 + 2] = bottom - 0.04;
    bounds[i * 4 + 3] = Math.max(0.43, top + 0.08);
    trainTop[i] = train + 0.02;
  }
  const roofAt = (i: number) => bounds[i * 4 + 3];
  // A covered roof stays under the lowest ground across each segment, so the hill over a
  // shallow tunnel stays whole. Where even the train would not fit beneath it, the cut stays open.
  const lids = new Float32Array(Math.max(0, n - 1));
  for (let i = 0; i + 1 < n; i++) {
    const o = 3 * i;
    const h = Math.hypot(sp.forward[o], sp.forward[o + 2]) || 1;
    const lx = -sp.forward[o + 2] / h,
      lz = sp.forward[o] / h;
    const x = (sp.pos[o] + sp.pos[o + 3]) * 0.5,
      z = (sp.pos[o + 2] + sp.pos[o + 5]) * 0.5;
    let ground = Infinity;
    for (const across of [bounds[i * 4], 0, bounds[i * 4 + 1]])
      ground = Math.min(
        ground,
        groundHeightAt(
          map,
          Math.round((x + lx * across) * TILE_UNITS),
          Math.round((z + lz * across) * TILE_UNITS),
        ),
      );
    lids[i] = ground / TILE_UNITS - 0.02;
  }
  const fitsUnder = (seg: number) =>
    lids[seg] - sp.pos[seg * 3 + 1] >= trainTop[seg] &&
    lids[seg] - sp.pos[seg * 3 + 4] >= trainTop[seg + 1];
  /** Roof over sample `i` of a covered span running from sample `a` to `b`. */
  const coveredRoof = (i: number, a: number, b: number) =>
    Math.min(
      roofAt(i),
      Math.min(lids[Math.max(a, i - 1)], lids[Math.min(b - 1, i)]) - sp.pos[i * 3 + 1],
    );
  function section(i: number, extra = 0, roof = roofAt(i)): Quad {
    const o = 3 * i;
    const x = sp.pos[o],
      y = sp.pos[o + 1],
      z = sp.pos[o + 2];
    const fx = sp.forward[o],
      fz = sp.forward[o + 2];
    const h = Math.hypot(fx, fz) || 1;
    const lx = -fz / h,
      lz = fx / h;
    const left = bounds[i * 4] - extra,
      right = bounds[i * 4 + 1] + extra,
      bottom = bounds[i * 4 + 2];
    return [
      [x + lx * left, y + bottom, z + lz * left],
      [x + lx * right, y + bottom, z + lz * right],
      [x + lx * right, y + roof, z + lz * right],
      [x + lx * left, y + roof, z + lz * left],
    ];
  }
  // Sampling mid-span avoids assigning a cliff edge to whichever tile has the larger coordinate.
  const cover = (i: number) => {
    if (i < 0 || i + 1 >= n) return 0;
    const o = i * 3;
    const x = (sp.pos[o] + sp.pos[o + 3]) * 0.5,
      z = (sp.pos[o + 2] + sp.pos[o + 5]) * 0.5;
    const datum = (sp.pos[o + 1] - sp.liftY[i] + sp.pos[o + 4] - sp.liftY[i + 1]) * 0.5;
    return (
      groundHeightAt(map, Math.round(x * TILE_UNITS), Math.round(z * TILE_UNITS)) -
      datum * TILE_UNITS
    );
  };
  const depths = Float32Array.from({ length: Math.max(0, n - 1) }, (_, i) => cover(i));
  const depth = (i: number) => (i < 0 || i >= depths.length ? 0 : depths[i]);
  const kind = (i: number) => {
    const d = depth(i);
    if (d <= CLEARANCE_SLACK) return 0;
    if (d < ROOF_DEPTH || !fitsUnder(i)) return 1;
    return Math.floor(sp.s[i] * 1.5) !== Math.floor(sp.s[i + 1] * 1.5) ? 3 : 2;
  };
  const rimAt = (j: number) => (depth(j - 1) + depth(j)) / 2 / TILE_UNITS - sp.liftY[j];
  const rim = (j: number) => section(j, 0, Math.max(-sp.liftY[j], rimAt(j)));
  // A run of samples may share one span while every skipped section stays on the straight
  // line between its ends, and an open approach keeps its rim on that line too.
  const fits = (a: number, b: number, open: boolean) => {
    const sec = (i: number) => (open ? section(i) : section(i, 0, coveredRoof(i, a, b)));
    const sa = sec(a),
      sb = sec(b);
    const ra = rimAt(a),
      rb = rimAt(b);
    for (let k = a + 1; k < b; k++) {
      const t = (sp.s[k] - sp.s[a]) / (sp.s[b] - sp.s[a] || 1);
      const sk = sec(k);
      for (let c = 0; c < 4; c++)
        for (let d = 0; d < 3; d++)
          if (Math.abs(sa[c][d] + (sb[c][d] - sa[c][d]) * t - sk[c][d]) > MERGE_TOLERANCE)
            return false;
      if (open && Math.abs(ra + (rb - ra) * t - rimAt(k)) > MERGE_TOLERANCE) return false;
    }
    return true;
  };
  for (let a = 0; a + 1 < n;) {
    const type = kind(a);
    if (type === 0) {
      a++;
      continue;
    }
    let b = a + 1;
    while (
      type !== 3 &&
      b + 1 < n &&
      b - a < MAX_MERGE &&
      kind(b) === type &&
      fits(a, b + 1, type === 1)
    )
      b++;
    const covered = type >= 2;
    const from = covered ? section(a, 0, coveredRoof(a, a, b)) : section(a),
      to = covered ? section(b, 0, coveredRoof(b, a, b)) : section(b);
    const faces: TunnelFace[] = [];
    const join = (p: Quad, q: Quad, k: number, color: Point) => {
      const j = (k + 1) % 4;
      faces.push({ corners: [p[k], p[j], q[j], q[k]], color, floor: k === 0 });
    };
    join(from, to, 0, floor);
    if (type >= 2) {
      const band = type === 3;
      for (const k of [1, 2, 3]) join(from, to, k, band ? timber : k === 2 ? ceiling : wall);
      // Keep the lining clear of the clearance envelope even at the arch shoulders.
      for (const side of [-1, 1]) {
        const shoulder = (q: Quad): [Point, Point] => {
          const p = q[side === 1 ? 2 : 3],
            other = q[side === 1 ? 3 : 2];
          return [
            [p[0], p[1] - 0.1, p[2]],
            [p[0] + (other[0] - p[0]) * 0.14, p[1], p[2] + (other[2] - p[2]) * 0.14],
          ];
        };
        const [p, q] = shoulder(from),
          [r, t] = shoulder(to);
        faces.push({
          corners: [p, q, t, r],
          color: band ? timber : [0.19, 0.15, 0.12],
          floor: false,
        });
      }
      for (const end of [0, 1]) {
        if (depth(end ? b : a - 1) >= ROOF_DEPTH) continue;
        const at = end ? b : a;
        const inner = end ? to : from;
        const outer = section(at, 0.085, coveredRoof(at, a, b) + 0.08);
        // Set the frame just outside the rock so it cannot fight the coplanar cliff.
        const offset = (end ? 1 : -1) * 0.008;
        const frame = (q: Quad) =>
          q.map(([x, y, z]) => [
            x + offset * sp.forward[at * 3],
            y,
            z + offset * sp.forward[at * 3 + 2],
          ]) as Quad;
        const front = frame(inner),
          back = frame(outer);
        for (const k of [1, 2, 3]) join(end ? back : front, end ? front : back, k, stone);
      }
    } else {
      // Retaining walls along an open approach stop at the ground.
      const p = rim(a),
        q = rim(b);
      for (const k of [1, 3]) join(p, q, k, stone);
    }
    spans.push({ from: a, to: b, arc: (sp.s[a] + sp.s[b]) / 2, faces, fromQuad: from, toQuad: to });
    a = b;
  }
  return spans;
}

/** Keep the positive half of a convex polygon, including intersections with the plane. */
function clipPolygon(points: Point[], distance: Plane): Point[] {
  const out: Point[] = [];
  let a = points[points.length - 1],
    da = distance(a);
  for (const b of points) {
    const db = distance(b);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db);
      out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])]);
    }
    if (db >= 0) out.push(b);
    a = b;
    da = db;
  }
  return out;
}

/** Vertical planes through the four footprint edges, plus the graded roof and floor. */
function cutPlanes({ fromQuad: a, toQuad: b }: Span): Plane[] {
  const planes: Plane[] = [];
  const footprint = [a[0], a[1], b[1], b[0]];
  for (let k = 0; k < 4; k++) {
    const u = footprint[k],
      v = footprint[(k + 1) % 4];
    const dx = v[0] - u[0],
      dz = v[2] - u[2];
    // Adjacent spans overlap slightly so a coplanar cliff is removed at either portal.
    const pad = 0.0001 * Math.hypot(dx, dz);
    planes.push((p) => dz * (p[0] - u[0]) - dx * (p[2] - u[2]) + pad);
  }
  const dx = (b[0][0] + b[1][0] - a[0][0] - a[1][0]) * 0.5;
  const dz = (b[0][2] + b[1][2] - a[0][2] - a[1][2]) * 0.5;
  const grade = (b[0][1] - a[0][1]) / (dx * dx + dz * dz || 1);
  const level = (p: Point) =>
    p[1] -
    grade * ((p[0] - (a[0][0] + a[1][0]) * 0.5) * dx + (p[2] - (a[0][2] + a[1][2]) * 0.5) * dz);
  planes.push(
    (p) => level(p) - a[0][1],
    (p) => a[2][1] - level(p),
  );
  return planes;
}

/** Terrain and cliffs are static. Index the cuts only at mesh build time. */
export class TunnelCuts {
  readonly faces: TunnelFace[] = [];
  readonly tiles = new Map<number, Plane[][]>();
  constructor(map: MapData, splines: Iterable<PovTrackSpline>) {
    for (const spline of splines)
      for (const span of tunnelSpans(map, spline)) {
        this.faces.push(...span.faces);
        const cut = cutPlanes(span);
        const points = [...span.fromQuad, ...span.toQuad];
        const xs = points.map((p) => p[0]),
          zs = points.map((p) => p[2]);
        for (let z = Math.floor(Math.min(...zs) - 0.001); z <= Math.max(...zs); z++)
          for (let x = Math.floor(Math.min(...xs) - 0.001); x <= Math.max(...xs); x++) {
            const index = z * map.width + x;
            const list = this.tiles.get(index);
            if (list) list.push(cut);
            else this.tiles.set(index, [cut]);
          }
      }
  }
}

/** For each prism, retain the outside pieces and discard only the part inside every plane. */
export function cutTerrain(points: Point[], cuts: Plane[][]): Point[][] {
  let parts = [points];
  for (const planes of cuts) {
    const kept: Point[][] = [];
    for (let part of parts) {
      if (planes.some((d) => part.every((p) => d(p) < 0))) {
        kept.push(part);
        continue;
      }
      for (const d of planes) {
        if (part.every((p) => d(p) >= 0)) continue;
        const outside = clipPolygon(part, (p) => -d(p));
        if (outside.length >= 3) kept.push(outside);
        part = clipPolygon(part, d);
        if (part.length < 3) break;
      }
    }
    parts = kept;
  }
  return parts;
}

/** The fallback paints the nearby lining along the ridden track, in painter's order.
 * Clip in world space first: rejecting a whole face behind the eye opens a gap overhead. */
export class CanvasTunnels {
  private spline?: PovTrackSpline;
  private terrainKey = '';
  private spans: Span[] = [];

  visible(map: MapData, key: string, spline: PovTrackSpline | null, arc: number): Span[] {
    if (!spline) return [];
    if (spline !== this.spline || key !== this.terrainKey) {
      this.spline = spline;
      this.terrainKey = key;
      this.spans = tunnelSpans(map, spline);
    }
    if (!this.spans.length) return this.spans;
    const distance = (span: Span) => {
      const d = Math.abs(span.arc - arc);
      return spline.closed ? Math.min(d, spline.totalLength - d) : d;
    };
    return this.spans.filter((s) => distance(s) < 12).sort((a, b) => distance(b) - distance(a));
  }

  paint(
    ctx: CanvasRenderingContext2D,
    spans: Span[],
    vp: Float32Array,
    near: number,
    redrawRails?: (from: number, to: number) => void,
  ): void {
    if (!spans.length) return;
    const { width, height } = ctx.canvas;
    const depth: Plane = ([x, y, z]) => vp[3] * x + vp[7] * y + vp[11] * z + vp[15] - near;
    ctx.save();
    ctx.lineWidth = 1.3;
    ctx.lineJoin = 'round';
    for (const span of spans) {
      for (const face of span.faces) {
        if (face.floor === Boolean(redrawRails)) continue;
        const polygon = clipPolygon(face.corners, depth);
        if (polygon.length < 3) continue;
        ctx.beginPath();
        for (const point of polygon) {
          const [x, y, z] = point,
            w = depth(point) + near;
          const px = (vp[0] * x + vp[4] * y + vp[8] * z + vp[12]) / w;
          const py = (vp[1] * x + vp[5] * y + vp[9] * z + vp[13]) / w;
          ctx.lineTo(((1 + px) * width) / 2, ((1 - py) * height) / 2);
        }
        ctx.closePath();
        const [r, g, b] = face.color;
        ctx.fillStyle = ctx.strokeStyle = `rgb(${r * 255},${g * 255},${b * 255})`;
        ctx.fill();
        ctx.stroke();
      }
      // A wall around a bend can be behind a nearer stretch of the same rail.
      redrawRails?.(span.from, span.to);
    }
    ctx.restore();
  }
}
