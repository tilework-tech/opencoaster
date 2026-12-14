import { TILE_UNITS } from '../sim/core/constants';
import { CLEARANCE_SLACK, groundHeightAt, ROOF_DEPTH } from '../sim/track/clearance';
import type { PovTrackSpline } from './coaster-pov-camera';
import { povClearanceProfile } from './coaster-pov-clearance';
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
  index: number;
  arc: number;
  faces: TunnelFace[];
  from: Quad;
  to: Quad;
}

const wall: Point = [0.24, 0.19, 0.16];
const ceiling: Point = [0.13, 0.105, 0.09];
const floor: Point = [0.22, 0.19, 0.17];
const timber: Point = [0.43, 0.29, 0.16];
const stone: Point = [0.55, 0.48, 0.39];

/** Sweep a vertical cross section along the track. The lift includes banking and the deck,
 * so measure cover from the original track datum and clearance from the lifted car. */
function tunnelSpans(map: MapData, sp: PovTrackSpline): Span[] {
  const spans: Span[] = [];
  const profile = povClearanceProfile(sp.style, sp.railRiseTiles);
  const width = Math.max(0.375, profile.halfWidth + 0.1);
  const top = Math.max(0.43, profile.top + 0.08);
  const bottom = profile.down - 0.04;
  function section(i: number, half: number, roof: number): Quad {
    const o = 3 * i;
    const x = sp.pos[o],
      y = sp.pos[o + 1],
      z = sp.pos[o + 2];
    const fx = sp.forward[o],
      fz = sp.forward[o + 2];
    const scale = half / (Math.hypot(fx, fz) || 1);
    const dx = -fz * scale,
      dz = fx * scale;
    return [
      [x - dx, y + bottom, z - dz],
      [x + dx, y + bottom, z + dz],
      [x + dx, y + roof, z + dz],
      [x - dx, y + roof, z - dz],
    ];
  }
  // Sampling mid-span avoids assigning a cliff edge to whichever tile has the larger coordinate.
  const cover = (i: number) => {
    if (i < 0 || i + 1 >= sp.count) return 0;
    const o = i * 3;
    const x = (sp.pos[o] + sp.pos[o + 3]) * 0.5,
      z = (sp.pos[o + 2] + sp.pos[o + 5]) * 0.5;
    const datum = (sp.pos[o + 1] - sp.liftY[i] + sp.pos[o + 4] - sp.liftY[i + 1]) * 0.5;
    return (
      groundHeightAt(map, Math.round(x * TILE_UNITS), Math.round(z * TILE_UNITS)) -
      datum * TILE_UNITS
    );
  };
  let prev = 0,
    depth = cover(0);
  for (let i = 0; i + 1 < sp.count; i++) {
    const next = cover(i + 1);
    if (depth > CLEARANCE_SLACK) {
      const covered = depth >= ROOF_DEPTH;
      const from = section(i, width, top),
        to = section(i + 1, width, top);
      const faces: TunnelFace[] = [];
      const join = (a: Quad, b: Quad, k: number, color: Point) => {
        const j = (k + 1) % 4;
        faces.push({ corners: [a[k], a[j], b[j], b[k]], color, floor: k === 0 });
      };
      join(from, to, 0, floor);
      if (covered) {
        const band = Math.floor(sp.s[i] * 1.5) !== Math.floor(sp.s[i + 1] * 1.5);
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
          const [a, b] = shoulder(from),
            [c, d] = shoulder(to);
          faces.push({
            corners: [a, b, d, c],
            color: band ? timber : [0.19, 0.15, 0.12],
            floor: false,
          });
        }
        for (const end of [0, 1]) {
          if ((end ? next : prev) >= ROOF_DEPTH) continue;
          const inner = end ? to : from;
          const outer = section(i + end, width + 0.085, top + 0.08);
          // Set the frame just outside the rock so it cannot fight the coplanar cliff.
          const offset = (end ? 1 : -1) * 0.008;
          const frame = (q: Quad) =>
            q.map(([x, y, z]) => [
              x + offset * sp.forward[(i + end) * 3],
              y,
              z + offset * sp.forward[(i + end) * 3 + 2],
            ]) as Quad;
          const front = frame(inner),
            back = frame(outer);
          for (const k of [1, 2, 3]) join(end ? back : front, end ? front : back, k, stone);
        }
      } else {
        // Retaining walls along an open approach stop at the ground.
        const rim = (j: number, d: number) =>
          section(j, width, Math.max(0, d / TILE_UNITS) - sp.liftY[j]);
        const a = rim(i, (prev + depth) / 2),
          b = rim(i + 1, (depth + next) / 2);
        for (const k of [1, 3]) join(a, b, k, stone);
      }
      spans.push({ index: i, arc: (sp.s[i] + sp.s[i + 1]) / 2, faces, from, to });
    }
    prev = depth;
    depth = next;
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
function cutPlanes({ from: a, to: b }: Span): Plane[] {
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
        const points = [...span.from, ...span.to];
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
    redrawRails?: (index: number) => void,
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
      redrawRails?.(span.index);
    }
    ctx.restore();
  }
}
