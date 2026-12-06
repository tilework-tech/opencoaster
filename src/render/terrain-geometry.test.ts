import { describe, expect, it } from 'vitest';
import {
  cliffFaceShade,
  terrainEdgeFacesViewer,
  terrainNeighborEdgeHeights,
  clipTerrainTileBelowHeight,
  clipTerrainTileTrianglesAboveHeight,
  clipTerrainTileTrianglesBelowHeight,
  terrainEdgeFace,
  terrainContourEdges,
  terrainContourViewEdges,
  terrainLightFactor,
  terrainMowFactor,
  terrainShorelineSegments,
  terrainTileCorners,
  viewTerrainCornerHeights,
  waterCoversTerrainTile,
  waterIntersectsTerrainTile,
  waterShoreViewEdges,
} from './terrain-geometry';

function polygonArea(polygon: readonly { x: number; y: number }[]): number {
  let doubledArea = 0;
  for (let index = 0; index < polygon.length; index++) {
    const start = polygon[index]!;
    const end = polygon[(index + 1) % polygon.length]!;
    doubledArea += start.x * end.y - end.x * start.y;
  }
  return Math.abs(doubledArea) / 2;
}

describe('terrain tile geometry', () => {
  it('joins shared raised corners between adjacent tiles', () => {
    const west = terrainTileCorners(8, 12, 2, 0b0110);
    const east = terrainTileCorners(9, 12, 2, 0b1001);

    expect(west[1]).toEqual(east[0]);
    expect(west[2]).toEqual(east[3]);
  });

  it('keeps the projected hill corners aligned after every quarter turn', () => {
    const corners = [10, 20, 30, 40] as const;
    expect([0, 1, 2, 3].map((rotation) => viewTerrainCornerHeights(corners, rotation))).toEqual([
      [10, 20, 30, 40],
      [40, 10, 20, 30],
      [30, 40, 10, 20],
      [20, 30, 40, 10],
    ]);
  });

  it('keeps flat terrain neutral and distinguishes faces with opposite slope directions', () => {
    expect(terrainLightFactor([64, 64, 64, 64])).toBe(1);
    expect(terrainLightFactor([0, 64, 64, 0])).toBeGreaterThan(1);
    expect(terrainLightFactor([64, 0, 0, 64])).toBeLessThan(1);
  });

  it('creates a cliff face only below an exposed raised edge', () => {
    const corners = terrainTileCorners(8, 12, 3, 0b0011);

    expect(terrainEdgeFace(corners, 0, [2, 2])).toEqual({
      start: { x: 9, y: 12, height: 4 },
      end: { x: 9, y: 13, height: 3 },
      bottomStart: 2,
      bottomEnd: 2,
    });
    expect(terrainEdgeFace(corners, 0, [4, 4])).toBeNull();
    expect(terrainEdgeFace(corners, 1, [4, 4])).toBeNull();
    expect(terrainEdgeFace(corners, 9, [2, 2])).toBeNull();
    expect(terrainEdgeFace(terrainTileCorners(0, 0, 2, 0), 0, [2, 2])).toBeNull();
  });

  it('covers a tile with water only when its entire surface is below water level', () => {
    expect(waterCoversTerrainTile(4, 0, 2)).toBe(true);
    expect(waterCoversTerrainTile(2, 0b0100, 2)).toBe(false);
    expect(waterCoversTerrainTile(0, 0, 4)).toBe(false);
  });

  it('keeps a partially submerged slope in the water render pass for shoreline clipping', () => {
    expect(waterIntersectsTerrainTile(3, 0b0100, 2)).toBe(true);
    expect(waterIntersectsTerrainTile(2, 0b0100, 2)).toBe(false);
    expect(waterIntersectsTerrainTile(0, 0, 0)).toBe(false);
  });

  it('clips the water footprint to submerged terrain corners and interpolates the shoreline', () => {
    const corners = terrainTileCorners(8, 12, 2, 0b0100);
    const wet = clipTerrainTileBelowHeight(corners, 2.5);

    expect(wet).toEqual([
      { x: 8, y: 12, height: 2 },
      { x: 9, y: 12, height: 2 },
      { x: 9, y: 12.5, height: 2.5 },
      { x: 8.5, y: 13, height: 2.5 },
      { x: 8, y: 13, height: 2 },
    ]);
    expect(clipTerrainTileBelowHeight(corners, 1.5)).toEqual([]);
    expect(clipTerrainTileBelowHeight(corners, 4)).toEqual(corners);
  });

  it('keeps water split across the raised diagonal on alternating corner heights', () => {
    const corners = terrainTileCorners(8, 12, 2, 0b1010);
    const submerged = clipTerrainTileTrianglesBelowHeight(corners, 2.5, 0);

    expect(submerged).toHaveLength(2);
    expect(submerged[0]).toContainEqual({ x: 8, y: 12, height: 2 });
    expect(submerged[1]).toContainEqual({ x: 9, y: 13, height: 2 });
    expect(terrainShorelineSegments(corners, 2.5, 0)).toHaveLength(2);
  });

  it('clips alternating corners along the diagonal each view rotation draws', () => {
    const corners = terrainTileCorners(8, 12, 2, 0b0101);
    const wetArea = (rotation: number) =>
      clipTerrainTileTrianglesBelowHeight(corners, 2.5, rotation).reduce(
        (sum, polygon) => sum + polygonArea(polygon),
        0,
      );

    expect(wetArea(0)).toBeCloseTo(0.75);
    expect(wetArea(1)).toBeCloseTo(0.25);
    expect(wetArea(2)).toBeCloseTo(0.75);
    expect(wetArea(3)).toBeCloseTo(0.25);
  });

  it('repaints only the dry part of a raised sloped pond bank', () => {
    const corners = terrainTileCorners(0, 0, 2, 0b0101);
    for (const rotation of [0, 1, 2, 3]) {
      const dry = clipTerrainTileTrianglesAboveHeight(corners, 2.5, rotation);
      const wet = clipTerrainTileTrianglesBelowHeight(corners, 2.5, rotation);
      expect(dry.flat().every((point) => point.height >= 2.5)).toBe(true);
      expect([...dry, ...wet].reduce((sum, polygon) => sum + polygonArea(polygon), 0)).toBeCloseTo(
        1,
      );
    }
    expect(clipTerrainTileTrianglesAboveHeight(corners, 3.5, 0)).toEqual([]);
  });

  it('gives adjacent shoreline tiles identical intersections on their shared edge', () => {
    const west = terrainTileCorners(8, 12, 2, 0b0010);
    const east = terrainTileCorners(9, 12, 2, 0b0001);
    const westWet = clipTerrainTileBelowHeight(west, 2.5);
    const eastWet = clipTerrainTileBelowHeight(east, 2.5);

    expect(westWet.filter((corner) => corner.x === 9)).toEqual(
      eastWet.filter((corner) => corner.x === 9),
    );
  });

  it('keeps every shoreline polygon finite and inside its terrain tile for all corner masks', () => {
    for (let mask = 0; mask < 16; mask++) {
      const clipped = clipTerrainTileBelowHeight(terrainTileCorners(8, 12, 2, mask), 2.5);
      expect(clipped.every((corner) => corner.x >= 8 && corner.x <= 9)).toBe(true);
      expect(clipped.every((corner) => corner.y >= 12 && corner.y <= 13)).toBe(true);
      expect(
        clipped.every((corner) => Number.isFinite(corner.height) && corner.height <= 2.5),
      ).toBe(true);
      expect(new Set(clipped.map(({ x, y }) => `${x},${y}`)).size).toBe(clipped.length);
    }
  });

  it('forms one or two complete waterline segments at convex and concave corners', () => {
    const corners = (mask: number) => terrainTileCorners(8, 12, 2, mask);
    expect(terrainShorelineSegments(corners(0b0100), 2.5, 0)).toHaveLength(1);
    expect(terrainShorelineSegments(corners(0b0101), 2.5, 0)).toHaveLength(2);
    const atCorner = clipTerrainTileBelowHeight(corners(0b0100), 3);
    expect(new Set(atCorner.map(({ x, y }) => `${x},${y}`)).size).toBe(atCorner.length);
  });
});

describe('terrain lighting', () => {
  it('lights slopes from one side so facing slopes differ clearly', () => {
    const rightUp = terrainLightFactor([0, 64, 64, 0]);
    const leftUp = terrainLightFactor([64, 0, 0, 64]);
    expect(rightUp).toBeGreaterThan(1.15);
    expect(leftUp).toBeLessThan(0.85);
  });

  it('darkens a slope that climbs away from the light and lightens one toward it', () => {
    expect(terrainLightFactor([64, 0, 0, 0])).toBeLessThan(1);
    expect(terrainLightFactor([0, 0, 64, 0])).toBeGreaterThan(1);
  });
});

describe('terrain contour edges', () => {
  function grid(width: number, height: number, level: number) {
    return {
      width,
      height,
      heights: new Uint8Array(width * height).fill(level),
      slope: new Uint8Array(width * height),
    };
  }

  it('has no contours on flat ground', () => {
    const map = grid(3, 3, 2);
    expect(terrainContourEdges(map, 1, 1)).toBe(0);
  });

  it('marks the edge where flat ground meets the foot of a slope', () => {
    const map = grid(3, 3, 2);
    // tile (1,1) rises along its far x edge: corners 1 and 2 raised
    map.slope[1 * 3 + 1] = 0b0110;
    // its foot (edge 3, corners 3 and 0) is level at 2 and the neighbour at x-1 is flat
    expect(terrainContourEdges(map, 1, 1) & 0b1000).toBe(0b1000);
    // the flat neighbour sees the same crease on its edge 1
    expect(terrainContourEdges(map, 0, 1) & 0b0010).toBe(0b0010);
  });

  it('does not mark an edge where a slope continues across the tile boundary', () => {
    const map = grid(3, 1, 2);
    map.slope[0] = 0b0110;
    map.heights[1] = 3;
    map.slope[1] = 0b0110;
    expect(terrainContourEdges(map, 0, 0) & 0b0010).toBe(0);
  });

  it('marks a step between tiles of different heights', () => {
    const map = grid(2, 1, 2);
    map.heights[1] = 4;
    expect(terrainContourEdges(map, 0, 0) & 0b0010).toBe(0b0010);
    expect(terrainContourEdges(map, 1, 0) & 0b1000).toBe(0b1000);
  });

  it('does not mark the outer edge of the map', () => {
    const map = grid(1, 1, 5);
    expect(terrainContourEdges(map, 0, 0)).toBe(0);
  });

  it('re-indexes world edges to view edges by rotation', () => {
    const map = grid(2, 1, 2);
    map.heights[1] = 4;
    // world edge 1 of tile (0,0); view edge index = (1 - top) & 3, top = (4 - rotation) & 3
    expect(terrainContourViewEdges(map, 0, 0, 0)).toBe(0b0010);
    expect(terrainContourViewEdges(map, 0, 0, 1)).toBe(0b0100);
    expect(terrainContourViewEdges(map, 0, 0, 2)).toBe(0b1000);
    expect(terrainContourViewEdges(map, 0, 0, 3)).toBe(0b0001);
  });
});

describe('terrain edge face bases', () => {
  const map = {
    width: 3,
    height: 3,
    heights: new Uint8Array([4, 4, 4, 4, 4, 1, 4, 4, 4]),
    slope: new Uint8Array(9),
  };

  it('pairs neighbour corners in the direction of the owning edge, with sea level at the border', () => {
    expect(terrainNeighborEdgeHeights(map, 0, 1, 0)).toEqual([4, 4]);
    expect(terrainNeighborEdgeHeights(map, 1, 1, 0)).toEqual([1, 1]);
    expect(terrainNeighborEdgeHeights(map, 2, 1, 0)).toEqual([0, 0]);
    const sloped = { ...map, slope: new Uint8Array([0, 0, 0, 0, 0, 0b0011, 0, 0, 0]) };
    expect(terrainNeighborEdgeHeights(sloped, 1, 1, 0)).toEqual([2, 1]);
    expect(terrainNeighborEdgeHeights(sloped, 2, 1, 2)).toEqual([4, 4]);
  });

  it('emits no wall along a continuous ramp running beside another ramp', () => {
    const ramps = {
      width: 2,
      height: 1,
      heights: Uint8Array.of(3, 3),
      slope: Uint8Array.of(12, 12),
    };
    const west = terrainTileCorners(0, 0, 3, 12);
    const east = terrainTileCorners(1, 0, 3, 12);
    expect(terrainEdgeFace(west, 0, terrainNeighborEdgeHeights(ramps, 0, 0, 0))).toBeNull();
    expect(terrainEdgeFace(east, 2, terrainNeighborEdgeHeights(ramps, 1, 0, 2))).toBeNull();
  });

  it('leaves a shared sloping bank intact between a wet tile and its dry neighbour', () => {
    const pond = {
      width: 2,
      height: 1,
      heights: Uint8Array.of(2, 2),
      slope: Uint8Array.of(2, 1),
      waterLevel: Uint8Array.of(3, 0),
    };
    const bank = terrainTileCorners(0, 0, 2, 2);
    expect(terrainEdgeFace(bank, 0, terrainNeighborEdgeHeights(pond, 0, 0, 0))).toBeNull();
    expect(terrainShorelineSegments(bank, 2.75, 0).flat()).toContainEqual({
      x: 1,
      y: 0.25,
      height: 2.75,
    });
  });

  it('keeps the lower edge sloped and clips crossed profiles at their intersection', () => {
    const corners = terrainTileCorners(0, 0, 2, 0b0010);
    expect(terrainEdgeFace(corners, 0, [2, 3])).toEqual({
      start: { x: 1, y: 0, height: 3 },
      end: { x: 1, y: 0.5, height: 2.5 },
      bottomStart: 2,
      bottomEnd: 2.5,
    });
    expect(terrainEdgeFace(terrainTileCorners(0, 0, 4, 0b0100), 0, [2, 3])).toMatchObject({
      bottomStart: 2,
      bottomEnd: 3,
    });
  });

  it('shows only the edges that turn toward the viewer', () => {
    expect([0, 1, 2, 3].filter((d) => terrainEdgeFacesViewer(d, 0))).toEqual([0, 1]);
    expect([0, 1, 2, 3].filter((d) => terrainEdgeFacesViewer(d, 1))).toEqual([0, 3]);
    expect([0, 1, 2, 3].filter((d) => terrainEdgeFacesViewer(d, 2))).toEqual([2, 3]);
  });

  it('alternates mowed grass stripes in world coordinates and keeps other biomes neutral', () => {
    expect(terrainMowFactor('grass', 0, 5)).toBeGreaterThan(1);
    expect(terrainMowFactor('grass', 1, 5)).toBeLessThan(1);
    expect(terrainMowFactor('grass', 2, 5)).toBe(terrainMowFactor('grass', 0, 5));
    expect(terrainMowFactor('meadow', 0, 0)).toBeGreaterThan(1);
    expect(terrainMowFactor('sand', 0, 0)).toBe(1);
    expect(terrainMowFactor('rock', 3, 4)).toBe(1);
  });

  it('shades sunlit vs shaded cliff faces consistently across natural and retaining edges', () => {
    expect(cliffFaceShade('natural', 1)).toBeGreaterThan(cliffFaceShade('natural', 0));
    expect(cliffFaceShade('masonry', 1)).toBeGreaterThan(1);
    expect(cliffFaceShade('masonry', 0)).toBeLessThan(0.85);
    expect(cliffFaceShade('timber', 1)).toBeGreaterThan(cliffFaceShade('timber', 0));
    expect(cliffFaceShade('ice', 1)).toBeGreaterThan(cliffFaceShade('ice', 0));
  });

  it('detects water shore edges bordering dry land or sheer cliffs across all four rotations', () => {
    // 3x3 map: center (1,1) is submerged (h=2, water=3), north (1,0) is dry (h=4), east (2,1) is water (h=2, water=3),
    // south (1,2) is a sheer cliff rising out of water (h=5, water=0), west (0,1) is water (h=2, water=3).
    const map = {
      width: 3,
      height: 3,
      heights: Uint8Array.of(4, 4, 4, 2, 2, 2, 4, 5, 4),
      slope: new Uint8Array(9),
      waterLevel: Uint8Array.of(0, 0, 0, 3, 3, 3, 0, 0, 0),
    };
    // Rotation 0: world north (bit 0) and south (bit 2) map to view edges 0 and 2.
    expect(waterShoreViewEdges(map, 1, 1, 3, 0)).toBe(0b0101);
    // Rotation 1: world north/south rotate to view edges 1 and 3.
    expect(waterShoreViewEdges(map, 1, 1, 3, 1)).toBe(0b1010);
    expect(waterShoreViewEdges(map, 1, 1, 3, 2)).toBe(0b0101);
    expect(waterShoreViewEdges(map, 1, 1, 3, 3)).toBe(0b1010);
  });
});
