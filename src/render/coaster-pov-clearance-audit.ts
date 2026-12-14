import type { Snapshot } from '../worker/snapshot';
import { buildAllPovTracksFromSnapshot, type PovTrackSpline } from './coaster-pov-camera';
import {
  createPovClearanceReport,
  indexedMeshHit,
  PovClearanceField,
  type PovClearanceProfile,
  type PovClearanceReport,
} from './coaster-pov-clearance';
import {
  getInstancedFoliageArchetypes,
  getInstancedFurnitureArchetypes,
  INST_MESH_VERTEX_STRIDE,
  type IndexedInstMesh,
  type InstancedPlacement,
} from './coaster-pov-foliage';
import {
  buildAllTracksMesh,
  buildPathsMesh,
  buildTerrainMesh,
  FALLBACK_SUPPORT_RADIUS,
  kitInstancesHit,
  LIT_VERTEX_STRIDE,
  povFallbackSupportColumns,
  SUPPORT_ATTACH_ARC,
} from './coaster-pov-mesh';
import type { LitMeshData } from './coaster-pov-mesh';
import type { PovWorldModelProvider } from './coaster-pov-models';
import { TunnelCuts } from './coaster-pov-tunnels';
import type { TrackKitInstance } from './coaster-pov-track-kit';
import type { MapData } from './renderer';

/** Intersections between POV-drawn geometry and the coaster clearance envelope, by category. */
export interface PovClearanceAudit {
  /** Triangles of other geometry inside an envelope, per category. */
  triangles: Map<string, number>;
  /** Instances (supports, models, placements) inside an envelope, per category. */
  instances: Map<string, number>;
  /** What the builders trimmed and dropped (enforced runs only). */
  report: PovClearanceReport;
  rides: number;
}

/**
 * Measured train-and-rider cross-section (hi-fi cars ±0.21 wide, −0.06…+0.25 up, seated
 * rider heads to ~0.29) plus 1 cm. Track structure of one ride is checked against this rather
 * than the wider safety envelope, because two layouts may legally pass closer than the margin.
 */
export const POV_TRAIN_PROFILE = (): PovClearanceProfile => ({
  halfWidth: 0.23,
  down: -0.08,
  top: 0.3,
});

/**
 * Car body and seated riders above the floor pan. Ground is checked against this, because a
 * steeply banked car at grade may tip its floor pan a few centimetres into flat ground.
 */
export const POV_RIDER_PROFILE = (): PovClearanceProfile => ({
  halfWidth: 0.2,
  down: 0.04,
  top: 0.3,
});

function nearestArc(sp: PovTrackSpline, x: number, y: number, z: number): number {
  let best = Infinity;
  let arc = 0;
  for (let i = 0; i < sp.count; i++) {
    const d =
      (sp.pos[i * 3]! - x) ** 2 + (sp.pos[i * 3 + 1]! - y) ** 2 + (sp.pos[i * 3 + 2]! - z) ** 2;
    if (d < best) {
      best = d;
      arc = sp.s[i]!;
    }
  }
  return arc;
}

function bump(m: Map<string, number>, k: string, n = 1): void {
  if (n > 0) m.set(k, (m.get(k) ?? 0) + n);
}

function countMeshTriangles(field: PovClearanceField, mesh: LitMeshData): number {
  let n = 0;
  const v = mesh.vertices;
  for (let t = 0; t + 2 < mesh.vertexCount; t += 3) {
    const a = t * LIT_VERTEX_STRIDE;
    const b = a + LIT_VERTEX_STRIDE;
    const c = b + LIT_VERTEX_STRIDE;
    if (
      field.triangleHit(
        v[a]!,
        v[a + 1]!,
        v[a + 2]!,
        v[b]!,
        v[b + 1]!,
        v[b + 2]!,
        v[c]!,
        v[c + 1]!,
        v[c + 2]!,
      ) >= 0
    )
      n++;
  }
  return n;
}

function placementHits(
  field: PovClearanceField,
  meshes: readonly IndexedInstMesh[],
  p: InstancedPlacement,
): boolean {
  const cy = Math.cos(p.yawRad);
  const sy = Math.sin(p.yawRad);
  const place = (x: number, y: number, z: number, out: Float32Array, o: number): void => {
    const px = x * p.xyScale;
    const py = y * p.yScale;
    const pz = z * p.xyScale;
    out[o] = p.wx + px * cy - pz * sy + py * p.leanX;
    out[o + 1] = p.wy + py;
    out[o + 2] = p.wz + px * sy + pz * cy + py * p.leanZ;
  };
  return meshes.some(
    (m) =>
      indexedMeshHit(field, m.vertices, INST_MESH_VERTEX_STRIDE, m.vertexCount, m.indices, place) >=
      0,
  );
}

/**
 * Builds every static Coaster Cam layer for a park and counts geometry inside any coaster's
 * clearance envelope. With `enforce` off the builders run unfiltered (the pre-fix scene);
 * with it on they run as the renderer does and the result should be empty.
 */
export function auditPovClearance(
  snapshot: Snapshot,
  map: MapData,
  models: PovWorldModelProvider | null,
  enforce: boolean,
): PovClearanceAudit {
  const splines = buildAllPovTracksFromSnapshot(snapshot);
  const field = PovClearanceField.fromSplines(splines.values());
  const report = createPovClearanceReport();
  const triangles = new Map<string, number>();
  const instances = new Map<string, number>();

  // Track structure and supports: every kept support against all envelopes (its own track
  // only away from the attachment), and each ride's whole track mesh against other rides.
  for (const sp of splines.values()) {
    const kit: TrackKitInstance[] = [];
    const rideReport = createPovClearanceReport();
    rideReport.supportSpans = [];
    const mesh = buildAllTracksMesh(new Map([[sp.rideId, sp]]), map, kit, {
      field,
      enforce,
      report: rideReport,
    });
    for (const [k, n] of rideReport.dropped) bump(report.dropped, k, n);
    for (const span of rideReport.supportSpans) {
      const ignore = {
        rideId: span.rideId,
        arcLo: span.arc - SUPPORT_ATTACH_ARC,
        arcHi: span.arc + SUPPORT_ATTACH_ARC,
        loopLength: span.loopLength,
      };
      const hit =
        field.meshHit(mesh.vertices, LIT_VERTEX_STRIDE, span.firstVertex, span.endVertex, ignore) >=
          0 || kitInstancesHit(field, kit, span.firstKit, ignore, span.endKit) >= 0;
      if (hit) bump(instances, 'support');
    }
    const others = PovClearanceField.fromSplines(
      [...splines.values()].filter((o) => o.rideId !== sp.rideId),
      POV_TRAIN_PROFILE,
    );
    bump(triangles, 'track vs other train', countMeshTriangles(others, mesh));

    // Canvas2D fallback support lines
    const columns = povFallbackSupportColumns(sp, map, enforce ? field : null, null);
    for (let c = 0; c < columns.length; c += 4) {
      const arc = nearestArc(sp, columns[c]!, columns[c + 1]! + 0.06, columns[c + 2]!);
      const clear = field.columnClear(
        columns[c]!,
        columns[c + 2]!,
        FALLBACK_SUPPORT_RADIUS,
        columns[c + 3]!,
        columns[c + 1]!,
        {
          rideId: sp.rideId,
          arcLo: arc - SUPPORT_ATTACH_ARC,
          arcHi: arc + SUPPORT_ATTACH_ARC,
          loopLength: sp.closed ? sp.totalLength : 0,
        },
      );
      if (!clear) bump(instances, 'canvas2d support line');
    }
  }
  // Terrain and tunnel lining: rock never fills a train's path, and the lining never touches a train.
  const trains = PovClearanceField.fromSplines(splines.values(), POV_TRAIN_PROFILE);
  const riders = PovClearanceField.fromSplines(splines.values(), POV_RIDER_PROFILE);
  if (enforce) {
    let lining = 0;
    for (const face of new TunnelCuts(map, splines.values()).faces) {
      const [a, b, c, d] = face.corners;
      if (trains.triangleHit(...a, ...b, ...c) >= 0 || trains.triangleHit(...a, ...c, ...d) >= 0)
        lining++;
    }
    bump(triangles, 'tunnel lining', lining);
  }
  bump(
    triangles,
    'terrain',
    countMeshTriangles(
      riders,
      buildTerrainMesh(map, false, undefined, enforce ? splines : undefined),
    ),
  );

  if (!models) return { triangles, instances, report, rides: splines.size };

  // Static models and GPU-instanced placements.
  const built = models.buildStaticAndInstancedScene(map, snapshot, { field, enforce, report });
  if (!enforce) {
    for (const c of report.conflicts) bump(instances, c.category);
  }
  bump(triangles, 'static models', countMeshTriangles(field, built.staticMesh));
  const foliage = getInstancedFoliageArchetypes();
  for (const [kind, list] of built.instanced.foliage) {
    const a = foliage.get(kind);
    if (!a) continue;
    const meshes = [a.lod0Opaque, a.lod0Leaves, a.lod1Opaque, a.lod1Leaves];
    for (const p of list) if (placementHits(field, meshes, p)) bump(triangles, `instanced ${kind}`);
  }
  const furniture = getInstancedFurnitureArchetypes();
  for (const [kind, list] of built.instanced.furniture) {
    const a = furniture.get(kind);
    if (!a) continue;
    for (const p of list)
      if (placementHits(field, [a.mesh], p)) bump(triangles, `instanced ${kind}`);
  }

  // Footpaths, queues, railings and bridge piers.
  bump(triangles, 'paths', countMeshTriangles(field, buildPathsMesh(map)));

  return { triangles, instances, report, rides: splines.size };
}

/** Animated flat rides, tower cabins and animals at each time in `times` against the envelope. */
export function auditPovDynamicProps(
  snapshot: Snapshot,
  map: MapData,
  models: PovWorldModelProvider,
  times: readonly number[],
  enforce: boolean,
): number {
  const field = PovClearanceField.fromSplines(buildAllPovTracksFromSnapshot(snapshot).values());
  const eye = { x: map.width / 2, y: 4, z: map.height / 2 };
  const clearance = enforce ? { field, enforce: true } : null;
  let n = 0;
  for (const t of times) {
    n += countMeshTriangles(field, models.buildDynamicPropsMesh(snapshot, map, eye, t, clearance));
  }
  return n;
}

/** JSON-friendly form of an audit, for debug hooks and logs. */
export interface PovClearanceAuditSummary {
  rides: number;
  /** Instances and triangles still inside an envelope (0 when the scene is clear). */
  remaining: number;
  instances: Record<string, number>;
  triangles: Record<string, number>;
  trimmed: Record<string, number>;
  dropped: Record<string, number>;
}

export function summarizePovClearanceAudit(a: PovClearanceAudit): PovClearanceAuditSummary {
  let remaining = 0;
  for (const n of a.instances.values()) remaining += n;
  for (const n of a.triangles.values()) remaining += n;
  return {
    rides: a.rides,
    remaining,
    instances: Object.fromEntries(a.instances),
    triangles: Object.fromEntries(a.triangles),
    trimmed: Object.fromEntries(a.report.trimmed),
    dropped: Object.fromEntries(a.report.dropped),
  };
}
