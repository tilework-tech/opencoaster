import { terrainEdge, terrainMaterial } from '../sim/map/styles';
import type { TerrainMaterialKey } from '../sim/map/styles';
import type { MapData } from './renderer';
import { terrainNeighborEdgeHeights } from './terrain-geometry';
import { terrainTileAppearance } from './world-art';

const EDGE_X = [0, 1, 0, -1];
const EDGE_Y = [-1, 0, 1, 0];
const CORNER_X = [-1, 1, 1, -1];
const CORNER_Y = [-1, -1, 1, 1];

export type TerrainGroundingKind = 'cliff-natural' | 'cliff-wall' | 'path-verge';

export const TERRAIN_GROUNDING_KINDS: readonly TerrainGroundingKind[] = [
  'cliff-natural',
  'cliff-wall',
  'path-verge',
];

export function isFeatheredMaterial(key: TerrainMaterialKey): boolean {
  return key !== 'checker' && key !== 'grid';
}

function isGroundPathSurface(surface: number): boolean {
  return surface === 3 || surface === 6;
}

/** World edge 0 is north. Both corners must meet before the materials can mix. */
export function terrainBlendMaterial(
  map: MapData,
  x: number,
  y: number,
  edge: number,
  own = terrainMaterial(terrainTileAppearance(map, y * map.width + x)).key,
): TerrainMaterialKey | null {
  const nx = x + EDGE_X[edge]!;
  const ny = y + EDGE_Y[edge]!;
  if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) return null;
  const other = terrainMaterial(terrainTileAppearance(map, ny * map.width + nx)).key;
  if (own === other || !isFeatheredMaterial(own) || !isFeatheredMaterial(other)) return null;
  const index = y * map.width + x;
  const base = map.heights[index]!;
  const slope = map.slope[index]!;
  const [start, end] = terrainNeighborEdgeHeights(map, x, y, (edge + 3) & 3);
  return start === base + ((slope >> edge) & 1) && end === base + ((slope >> ((edge + 1) & 3)) & 1)
    ? other
    : null;
}

/**
 * World corner 0 is north-west. Blends both concave L-corners (where both adjacent cardinal edges
 * share the same foreign material) and convex outer corners (where a diagonal neighbour's vertex
 * meets this corner at the same elevation without an intervening cliff).
 */
export function terrainCornerBlendMaterial(
  map: MapData,
  x: number,
  y: number,
  corner: number,
  own = terrainMaterial(terrainTileAppearance(map, y * map.width + x)).key,
): TerrainMaterialKey | null {
  if (!isFeatheredMaterial(own)) return null;
  const edgeA = (corner + 3) & 3;
  const edgeB = corner;
  const blendA = terrainBlendMaterial(map, x, y, edgeA, own);
  const blendB = terrainBlendMaterial(map, x, y, edgeB, own);
  if (blendA && blendA === blendB) return blendA;

  const dx = CORNER_X[corner]!;
  const dy = CORNER_Y[corner]!;
  const nx = x + dx;
  const ny = y + dy;
  if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) return null;
  const diagIndex = ny * map.width + nx;
  const other = terrainMaterial(terrainTileAppearance(map, diagIndex)).key;
  if (other === own || !isFeatheredMaterial(other) || other === blendA || other === blendB)
    return null;

  const index = y * map.width + x;
  const ownCornerH = map.heights[index]! + ((map.slope[index]! >> corner) & 1);
  const oppCorner = (corner + 2) & 3;
  const diagCornerH = map.heights[diagIndex]! + ((map.slope[diagIndex]! >> oppCorner) & 1);
  if (diagCornerH !== ownCornerH) return null;

  // Require at least one adjacent cardinal tile to meet the same shared vertex so cliffs never bleed diagonally.
  const sideAIndex = (y + EDGE_Y[edgeA]!) * map.width + (x + EDGE_X[edgeA]!);
  const sideBIndex = (y + EDGE_Y[edgeB]!) * map.width + (x + EDGE_X[edgeB]!);
  const sideACorner = (corner + 1) & 3;
  const sideBCorner = (corner + 3) & 3;
  const sideAMatches =
    map.heights[sideAIndex]! + ((map.slope[sideAIndex]! >> sideACorner) & 1) === ownCornerH;
  const sideBMatches =
    map.heights[sideBIndex]! + ((map.slope[sideBIndex]! >> sideBCorner) & 1) === ownCornerH;
  return sideAMatches || sideBMatches ? other : null;
}

/**
 * Contact grounding along world edge `edge` where a dry tile meets the foot of a taller cliff or
 * retaining wall, or where an organic terrain tile borders a same-elevation ground footpath.
 */
export function terrainEdgeGrounding(
  map: MapData,
  x: number,
  y: number,
  edge: number,
  own = terrainMaterial(terrainTileAppearance(map, y * map.width + x)).key,
): TerrainGroundingKind | null {
  const nx = x + EDGE_X[edge]!;
  const ny = y + EDGE_Y[edge]!;
  if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) return null;
  const index = y * map.width + x;
  const base = map.heights[index]!;
  if ((map.waterLevel?.[index] ?? 0) > base) return null;

  const slope = map.slope[index]!;
  const ownStart = base + ((slope >> edge) & 1);
  const ownEnd = base + ((slope >> ((edge + 1) & 3)) & 1);
  const [nStart, nEnd] = terrainNeighborEdgeHeights(map, x, y, (edge + 3) & 3);
  const nIndex = ny * map.width + nx;

  if (nStart > ownStart || nEnd > ownEnd) {
    const edgeKey = terrainEdge(terrainTileAppearance(map, nIndex)).key;
    return edgeKey === 'natural' ? 'cliff-natural' : 'cliff-wall';
  }

  if (
    nStart === ownStart &&
    nEnd === ownEnd &&
    isFeatheredMaterial(own) &&
    !isGroundPathSurface(map.surface[index]!) &&
    isGroundPathSurface(map.surface[nIndex]!)
  ) {
    return 'path-verge';
  }

  return null;
}

/** A textured band with an organic undulating width. The two sides give an equal mix at the shared edge. */
export function terrainFeatherAlpha(distance: number, along: number): number {
  const angle = along * 2 * Math.PI;
  const width =
    0.25 + 0.065 * Math.cos(3 * angle) + 0.04 * Math.cos(7 * angle) + 0.022 * Math.cos(13 * angle);
  const fade = Math.min(1, Math.max(0, distance) / width);
  return 0.5 * (1 - fade * fade * (3 - 2 * fade));
}

/** Organic radial corner blend envelope from a tile vertex (0,0), symmetric under dx <-> dy. */
export function terrainCornerFeatherAlpha(dx: number, dy: number): number {
  const r = Math.hypot(dx, dy);
  if (r <= 0) return 0.44;
  const theta = Math.atan2(dy, dx);
  const sym = Math.abs(theta - Math.PI * 0.25);
  const radius = 0.28 + 0.045 * Math.cos(sym * 8) + 0.02 * Math.cos(sym * 16);
  const fade = Math.min(1, r / radius);
  return 0.44 * (1 - fade * fade * (3 - 2 * fade));
}

export function terrainFeatherSprite(material: TerrainMaterialKey, viewEdge: number): string {
  return `terrain/${material}/feather-${viewEdge}`;
}

export function terrainCornerFeatherSprite(
  material: TerrainMaterialKey,
  viewCorner: number,
): string {
  return `terrain/${material}/corner-${viewCorner}`;
}

export function terrainGroundingSprite(kind: TerrainGroundingKind, viewEdge: number): string {
  return `terrain/grounding/${kind}-${viewEdge}`;
}
