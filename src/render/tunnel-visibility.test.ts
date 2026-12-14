import { describe, expect, it } from 'vitest';
import { TILE_UNITS, Z_STEP } from '../sim/core/constants';
import { groundHeightAt } from '../sim/track/clearance';
import { auditPovClearance, summarizePovClearanceAudit } from './coaster-pov-clearance-audit';
import { loadBramblewoodPark } from './coaster-pov-clearance-fixtures';
import { povClearanceCanyonBorePark } from './coaster-pov-clearance-parks';
import { buildAllPovTracksFromSnapshot, samplePovSpline } from './coaster-pov-camera';
import { buildTerrainMesh, LIT_VERTEX_STRIDE, type LitMeshData } from './coaster-pov-mesh';
import { TrenchIndex } from './trench-index';
import { trenchFaces } from './trench-geometry';
import { trenchPaintTriangles } from './trench-paint';

const canyonBore = povClearanceCanyonBorePark;

// Intersect a line through the rider parallel to one world axis with the actual scene triangles.
function intersections(mesh: LitMeshData, point: number[], axis: number): number[] {
  const hits: number[] = [];
  const v = mesh.vertices;
  const u = (axis + 1) % 3,
    w = (axis + 2) % 3;
  for (let a = 0; a < v.length; a += 3 * LIT_VERTEX_STRIDE) {
    const b = a + LIT_VERTEX_STRIDE,
      c = b + LIT_VERTEX_STRIDE;
    const bu = v[b + u] - v[a + u],
      bw = v[b + w] - v[a + w],
      cu = v[c + u] - v[a + u],
      cw = v[c + w] - v[a + w];
    const det = bu * cw - bw * cu;
    if (Math.abs(det) < 1e-10) continue;
    const du = point[u] - v[a + u],
      dw = point[w] - v[a + w];
    const s = (du * cw - dw * cu) / det,
      t = (dw * bu - du * bw) / det;
    if (s >= 0 && t >= 0 && s + t <= 1)
      hits.push((1 - s - t) * v[a + axis] + s * v[b + axis] + t * v[c + axis] - point[axis]);
  }
  return hits;
}

describe('Canyon Bore through independently raised land', () => {
  const { snapshot, map } = canyonBore();
  const trenches = new TrenchIndex();
  trenches.update(snapshot, map);
  const splines = buildAllPovTracksFromSnapshot(snapshot);
  const { eye } = samplePovSpline([...splines.values()][0], 87);
  const rider = [eye.x, eye.y, eye.z];
  const mesh = buildTerrainMesh(map, false, undefined, splines);
  it('places the two mouths on the cliff faces at rail height without cutting the plateau', () => {
    const faces = [...trenches.tiles.values()].flatMap((t) =>
      trenchFaces(
        t,
        t.index % map.width,
        Math.floor(t.index / map.width),
        map.heights[t.index],
        map.slope[t.index],
        0,
      ),
    );
    expect(
      faces
        .filter((f) => f.kind === 'head')
        .map((f) => [f.bottom[0].y, f.bottom[0].height])
        .sort(),
    ).toEqual([
      [30, 4],
      [34, 4],
    ]);
    expect(faces.filter((f) => f.kind === 'floor')).toHaveLength(0);
  });
  it.each([0, 1, 2, 3] as const)('shows one full arch in rotation %i', (rotation) => {
    const arch = trenchPaintTriangles(
      trenches.tiles,
      map,
      { x: 0, y: 0, zoom: 4, rotation },
      800,
      500,
      1,
    ).filter((t) => t.texture === 'arch');
    expect(arch).toHaveLength(2);
    const heights = arch.flatMap((t) => [t.a.height, t.b.height, t.c.height]);
    expect(Math.min(...heights)).toBe(4);
    expect(Math.max(...heights) - Math.min(...heights)).toBeCloseTo(1);
  });
  it('keeps the seated sightline clear through both ends while retaining the cliff beside the train', () => {
    expect(intersections(mesh, rider, 2).filter((d) => Math.abs(d) < 4)).toEqual([]);
    expect(
      intersections(mesh, [eye.x + 0.6, eye.y, eye.z], 2).filter((d) => Math.abs(d) < 4),
    ).toHaveLength(2);
  });
  it('encloses the rider on both sides and below the surface', () => {
    const sides = intersections(mesh, rider, 0);
    for (const sign of [-1, 1])
      expect(sides.some((d) => d * sign > 0.24 && d * sign < 0.5)).toBe(true);
    expect(
      intersections(mesh, rider, 1).some((d) => d > 0.05 && d < (7 * Z_STEP) / TILE_UNITS - eye.y),
    ).toBe(true);
  });
});

// Software WebGL2 pays per triangle (see coaster-pov-culling.ts).
const TUNNEL_TRIANGLE_BUDGET = 1.2;

describe('Coaster Cam tunnels stay clear and cheap', () => {
  const parks = [
    ['Canyon Bore', canyonBore],
    ['Bramblewood Hollow', loadBramblewoodPark],
  ] as const;
  it.each(parks)('%s: no rock or lining inside any train or rider', (_, load) => {
    const { snapshot, map } = load();
    const after = summarizePovClearanceAudit(auditPovClearance(snapshot, map, null, true));
    expect(after.rides).toBeGreaterThan(0);
    expect(after.triangles, JSON.stringify(after)).not.toHaveProperty('tunnel lining');
    expect(after.triangles, JSON.stringify(after)).not.toHaveProperty('terrain');
    const uncut = summarizePovClearanceAudit(auditPovClearance(snapshot, map, null, false));
    expect(uncut.triangles.terrain).toBeGreaterThan(0);
  });
  it.each(parks)('%s: tunnels add at most a fifth to the terrain triangles', (_, load) => {
    const { snapshot, map } = load();
    const splines = buildAllPovTracksFromSnapshot(snapshot);
    // The lit terrain mesh is unindexed: three vertices per triangle.
    const plain = buildTerrainMesh(map, false).vertexCount;
    const tunneled = buildTerrainMesh(map, false, undefined, splines).vertexCount;
    expect(tunneled).toBeGreaterThan(plain);
    expect(tunneled).toBeLessThanOrEqual(plain * TUNNEL_TRIANGLE_BUDGET);
  });
});

describe('A tunnel under shallow cover in Bramblewood Hollow', () => {
  const { snapshot, map } = loadBramblewoodPark();
  const splines = buildAllPovTracksFromSnapshot(snapshot);
  const mesh = buildTerrainMesh(map, false, undefined, splines);
  // Ride 13 runs two levels under the meadow at these arcs.
  it.each([116, 126])('keeps the meadow whole over the rider at arc %i', (arc) => {
    const { eye } = samplePovSpline(splines.get(13)!, arc);
    const ground =
      groundHeightAt(map, Math.round(eye.x * TILE_UNITS), Math.round(eye.z * TILE_UNITS)) /
      TILE_UNITS;
    const above = intersections(mesh, [eye.x, eye.y, eye.z], 1)
      .filter((d) => d > 0)
      .map((d) => eye.y + d);
    expect(above.length).toBeGreaterThan(1);
    expect(Math.max(...above)).toBeCloseTo(ground, 2);
  });
});
