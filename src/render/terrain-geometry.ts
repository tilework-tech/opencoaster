export interface TerrainCorner {
  x: number;
  y: number;
  height: number;
}

export interface TerrainEdgeFace {
  start: TerrainCorner;
  end: TerrainCorner;
  bottomStart: number;
  bottomEnd: number;
}

/** How strongly a slope's lean toward the light darkens or brightens a tile. */
const LIGHT_ACROSS = 0.44;
const LIGHT_VERTICAL = 0.08;
/** Gentle compression on the steepest shaded facets (`raw < 0.72`) so rolling hills sculpt smoothly without checkerboard jumps. */
const LIGHT_DEEP_SHADOW_KNEE = 0.72;
const LIGHT_DEEP_SHADOW_SLOPE = 0.68;
const LIGHT_MIN = 0.4;
const LIGHT_MAX = 1.6;

/**
 * Brightness multiplier for a terrain tile from its corner heights in view order (top, right,
 * bottom, left; 64 per level). The light is fixed on screen, so a slope rising toward the right
 * reads lighter, one rising toward the left reads darker, and a slope climbing toward the viewer
 * is a little lighter than one climbing away. Flat tiles are unchanged.
 */
export function terrainLightFactor(corners: readonly [number, number, number, number]): number {
  const alongRight = (corners[1] + corners[2] - corners[0] - corners[3]) / 2 / 64;
  const alongLeft = (corners[2] + corners[3] - corners[0] - corners[1]) / 2 / 64;
  const raw =
    1 + (alongRight - alongLeft) * LIGHT_ACROSS + (alongRight + alongLeft) * LIGHT_VERTICAL;
  const factor =
    raw < LIGHT_DEEP_SHADOW_KNEE
      ? LIGHT_DEEP_SHADOW_KNEE - (LIGHT_DEEP_SHADOW_KNEE - raw) * LIGHT_DEEP_SHADOW_SLOPE
      : raw;
  return Math.max(LIGHT_MIN, Math.min(LIGHT_MAX, factor));
}

/**
 * Natural meadow turf stays uniform across tiles (no harsh diagonal stadium-pitch stripes) so
 * fine organic grass/clover texture and colorful rides, tracks, and stalls lead the visual hierarchy.
 */
export function terrainMowFactor(_materialKey: string, _x: number, _y: number): number {
  void _materialKey;
  void _x;
  void _y;
  return 1;
}

/**
 * Directional lighting factor for a vertical cliff face (`viewDirection` 1 = sunlit left-facing
 * toward the upper-left sun, 0 = shaded right-facing). Retaining walls (`masonry`, `timber`, `ice`)
 * share one texture across faces so they receive stronger directional contrast than naturally
 * shaded earth cliffs.
 */
export function cliffFaceShade(edgeKey: string, viewDirection: number): number {
  const shaded = (viewDirection & 1) === 0;
  if (edgeKey === 'natural') return shaded ? 0.78 : 1.12;
  return shaded ? 0.68 : 1.15;
}

export interface ContourMap {
  width: number;
  height: number;
  heights: Uint8Array;
  slope: Uint8Array;
}

function worldCornerLevels(map: ContourMap, x: number, y: number): number[] {
  const index = y * map.width + x;
  const base = map.heights[index]!;
  const mask = map.slope[index]!;
  return [
    base + (mask & 1),
    base + ((mask >> 1) & 1),
    base + ((mask >> 2) & 1),
    base + ((mask >> 3) & 1),
  ];
}

const EDGE_NEIGHBOUR_BY_DIRECTION: readonly (readonly [number, number])[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

const EDGE_NEIGHBOUR: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

/**
 * Bit mask of a tile's world edges (edge j joins corners j and j+1) that lie on a contour: a
 * level edge where the ground changes inclination, or where it steps to a different height than
 * the neighbouring tile's matching edge.
 */
export function terrainContourEdges(map: ContourMap, x: number, y: number): number {
  const corners = worldCornerLevels(map, x, y);
  let mask = 0;
  for (let edge = 0; edge < 4; edge++) {
    const level = corners[edge]!;
    const next = corners[(edge + 1) & 3]!;
    if (level !== next) continue;
    const [dx, dy] = EDGE_NEIGHBOUR[edge]!;
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
    const other = worldCornerLevels(map, nx, ny);
    const shared = (edge + 2) & 3;
    if (other[shared] !== next || other[(shared + 1) & 3] !== level) {
      mask |= 1 << edge;
      continue;
    }
    const ownRise = (corners[(edge + 2) & 3]! + corners[(edge + 3) & 3]!) / 2 - level;
    const otherRise = (other[edge]! + other[(edge + 1) & 3]!) / 2 - level;
    if (ownRise + otherRise !== 0) mask |= 1 << edge;
  }
  return mask;
}

/** `terrainContourEdges` re-indexed to the view: bit k is the edge from view corner k to k+1. */
export function terrainContourViewEdges(
  map: ContourMap,
  x: number,
  y: number,
  rotation: number,
): number {
  const world = terrainContourEdges(map, x, y);
  const top = viewTopCorner(rotation);
  let mask = 0;
  for (let edge = 0; edge < 4; edge++) if (world & (1 << ((top + edge) & 3))) mask |= 1 << edge;
  return mask;
}

/** World corner index shown at the view's top-left corner after the given rotation. */
function viewTopCorner(rotation: number): number {
  return (((4 - rotation) % 4) + 4) % 4;
}

export function viewTerrainCornerHeights(
  worldCorners: readonly [number, number, number, number],
  rotation: number,
): [number, number, number, number] {
  const top = viewTopCorner(rotation);
  return [
    worldCorners[top]!,
    worldCorners[(top + 1) & 3]!,
    worldCorners[(top + 2) & 3]!,
    worldCorners[(top + 3) & 3]!,
  ];
}

/**
 * World corner indices of the two triangles the terrain quad is drawn with for a view rotation.
 * The quad is a triangle strip in view order, so its diagonal joins view corners 1 and 3, which is
 * world corners 1 and 3 on even rotations and world corners 0 and 2 on odd rotations.
 */
export function terrainMeshTriangles(
  rotation: number,
): [[number, number, number], [number, number, number]] {
  const top = viewTopCorner(rotation);
  const world = (view: number) => (top + view) & 3;
  return [
    [world(0), world(1), world(3)],
    [world(1), world(3), world(2)],
  ];
}

/** Samples the view's two terrain triangles at local tile coordinates in [0, 1]. */
export function terrainLocalHeight(
  corners: readonly TerrainCorner[],
  x: number,
  y: number,
  rotation: number,
): number {
  const a = corners[0].height;
  const b = corners[1].height;
  const c = corners[2].height;
  const d = corners[3].height;
  if (rotation & 1) {
    return y <= x ? a + (b - a) * x + (c - b) * y : a + (c - d) * x + (d - a) * y;
  }
  return x + y <= 1 ? a + (b - a) * x + (d - a) * y : c + (d - c) * (1 - x) + (b - c) * (1 - y);
}

export function terrainTileCorners(
  x: number,
  y: number,
  baseHeight: number,
  slopeMask: number,
): [TerrainCorner, TerrainCorner, TerrainCorner, TerrainCorner] {
  return [
    { x, y, height: baseHeight + (slopeMask & 1) },
    { x: x + 1, y, height: baseHeight + ((slopeMask >> 1) & 1) },
    { x: x + 1, y: y + 1, height: baseHeight + ((slopeMask >> 2) & 1) },
    { x, y: y + 1, height: baseHeight + ((slopeMask >> 3) & 1) },
  ];
}

/** Returns the part of a terrain tile below a horizontal water plane in consistent world order. */
export function clipTerrainTileBelowHeight(
  corners: readonly TerrainCorner[],
  waterHeight: number,
): TerrainCorner[] {
  return clipTerrainTileAtHeight(corners, waterHeight, true);
}

function clipTerrainTileAtHeight(
  corners: readonly TerrainCorner[],
  height: number,
  below: boolean,
): TerrainCorner[] {
  if (corners.length < 3) return [];
  const clipped: TerrainCorner[] = [];
  let previous = corners[corners.length - 1]!;
  let previousInside = below ? previous.height <= height : previous.height >= height;
  for (const current of corners) {
    const currentInside = below ? current.height <= height : current.height >= height;
    if (currentInside !== previousInside) {
      const amount = (height - previous.height) / (current.height - previous.height);
      if (amount > 0 && amount < 1)
        clipped.push({
          x: previous.x + (current.x - previous.x) * amount,
          y: previous.y + (current.y - previous.y) * amount,
          height,
        });
    }
    if (currentInside) clipped.push(current);
    previous = current;
    previousInside = currentInside;
  }
  return clipped;
}

/** Clips the same two-triangle surface, for this view rotation, that the WebGL terrain mesh draws. */
export function clipTerrainTileTrianglesBelowHeight(
  corners: readonly TerrainCorner[],
  waterHeight: number,
  rotation: number,
): TerrainCorner[][] {
  return clipTerrainTileTrianglesAtHeight(corners, waterHeight, rotation, true);
}

/** Dry portions of the terrain mesh that can be repainted over a sloped pond. */
export function clipTerrainTileTrianglesAboveHeight(
  corners: readonly TerrainCorner[],
  waterHeight: number,
  rotation: number,
): TerrainCorner[][] {
  return clipTerrainTileTrianglesAtHeight(corners, waterHeight, rotation, false);
}

function clipTerrainTileTrianglesAtHeight(
  corners: readonly TerrainCorner[],
  height: number,
  rotation: number,
  below: boolean,
): TerrainCorner[][] {
  if (corners.length !== 4) return [];
  return terrainMeshTriangles(rotation)
    .map((triangle) =>
      clipTerrainTileAtHeight(
        triangle.map((corner) => corners[corner]!),
        height,
        below,
      ),
    )
    .filter((polygon) => polygon.length >= 3);
}

/** Returns the waterline segments inside a tile, excluding tile edges shared by neighboring water. */
export function terrainShorelineSegments(
  corners: readonly TerrainCorner[],
  waterHeight: number,
  rotation: number,
): [TerrainCorner, TerrainCorner][] {
  const segments: [TerrainCorner, TerrainCorner][] = [];
  for (const polygon of clipTerrainTileTrianglesBelowHeight(corners, waterHeight, rotation)) {
    for (let index = 0; index < polygon.length; index++) {
      const start = polygon[index]!;
      const end = polygon[(index + 1) % polygon.length]!;
      if (
        start.height === waterHeight &&
        end.height === waterHeight &&
        (start.x !== end.x || start.y !== end.y)
      )
        segments.push([start, end]);
    }
  }
  return segments;
}

const EDGE_CORNERS: readonly (readonly [number, number])[] = [
  [1, 2],
  [2, 3],
  [3, 0],
  [0, 1],
];

/** Neighbour edge heights in this tile's start-to-end order, with sea level at the border. */
export function terrainNeighborEdgeHeights(
  map: ContourMap,
  x: number,
  y: number,
  direction: number,
): readonly [number, number] {
  const [dx, dy] = EDGE_NEIGHBOUR_BY_DIRECTION[direction]!;
  const nx = x + dx;
  const ny = y + dy;
  if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) return [0, 0];
  const index = ny * map.width + nx;
  const height = map.heights[index]!;
  const slope = map.slope[index]!;
  const [end, start] = EDGE_CORNERS[(direction + 2) & 3]!;
  return [height + ((slope >> start) & 1), height + ((slope >> end) & 1)];
}

/** Whether a face on the tile's `direction` edge turns toward the viewer at this rotation. */
export function terrainEdgeFacesViewer(direction: number, rotation: number): boolean {
  return ((direction + rotation) & 3) < 2;
}

/** Keeps only the interval where the owning tile stands above the matching neighbour edge. */
export function terrainEdgeFace(
  corners: readonly TerrainCorner[],
  direction: number,
  neighborHeights: readonly [number, number],
): TerrainEdgeFace | null {
  const edge = EDGE_CORNERS[direction];
  if (!edge) return null;
  const start = corners[edge[0]]!;
  const end = corners[edge[1]]!;
  const [bottomStart, bottomEnd] = neighborHeights;
  const startDrop = start.height - bottomStart;
  const endDrop = end.height - bottomEnd;
  if (startDrop <= 0 && endDrop <= 0) return null;
  if (startDrop >= 0 && endDrop >= 0) return { start, end, bottomStart, bottomEnd };

  const t = startDrop / (startDrop - endDrop);
  const intersection = {
    x: start.x + (end.x - start.x) * t,
    y: start.y + (end.y - start.y) * t,
    height: start.height + (end.height - start.height) * t,
  };
  return startDrop > 0
    ? { start, end: intersection, bottomStart, bottomEnd: intersection.height }
    : { start: intersection, end, bottomStart: intersection.height, bottomEnd };
}

export function waterCoversTerrainTile(
  waterLevel: number,
  slopeMask: number,
  baseHeight: number,
): boolean {
  if (waterLevel <= 0) return false;
  for (let corner = 0; corner < 4; corner++)
    if (baseHeight + ((slopeMask >> corner) & 1) > waterLevel) return false;
  return true;
}

export function waterIntersectsTerrainTile(
  waterLevel: number,
  slopeMask: number,
  baseHeight: number,
): boolean {
  if (waterLevel <= 0) return false;
  for (let corner = 0; corner < 4; corner++)
    if (baseHeight + ((slopeMask >> corner) & 1) < waterLevel) return true;
  return false;
}

export interface WaterShoreMap extends ContourMap {
  waterLevel?: Uint8Array;
}

/**
 * Bit mask of view-space edges (bit 0 = top-right v=0, 1 = bottom-right u=1, 2 = bottom-left v=1,
 * 3 = top-left u=0) where a submerged tile meets dry land or a rising cliff wall, used for crisp
 * lapping waterline foam around sheer cliffs and piers in both WebGL2 and Canvas2D.
 */
export function waterShoreViewEdges(
  map: WaterShoreMap,
  x: number,
  y: number,
  waterLevel: number,
  rotation: number,
): number {
  const water = map.waterLevel;
  if (!water || waterLevel <= 0) return 0;
  let worldMask = 0;
  for (let edge = 0; edge < 4; edge++) {
    const [dx, dy] = EDGE_NEIGHBOUR[edge]!;
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
    const nIdx = ny * map.width + nx;
    const nWater = water[nIdx] ?? 0;
    if (
      nWater >= waterLevel &&
      waterIntersectsTerrainTile(nWater, map.slope[nIdx]!, map.heights[nIdx]!)
    ) {
      // Even if neighbor has water, check if a sheer cliff rises above water along the shared edge
      const other = worldCornerLevels(map, nx, ny);
      const shared = (edge + 2) & 3;
      if (other[shared]! < waterLevel || other[(shared + 1) & 3]! < waterLevel) continue;
    }
    worldMask |= 1 << edge;
  }
  if (worldMask === 0) return 0;
  const top = viewTopCorner(rotation);
  let viewMask = 0;
  for (let edge = 0; edge < 4; edge++) {
    if (worldMask & (1 << ((top + edge) & 3))) viewMask |= 1 << edge;
  }
  return viewMask;
}
