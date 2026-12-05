import { terrainMaterial } from '../sim/map/styles';
import type { TerrainMaterialKey } from '../sim/map/styles';
import type { MapData } from './renderer';
import { terrainNeighborEdgeHeights } from './terrain-geometry';
import { terrainTileAppearance } from './world-art';

const EDGE_X = [0, 1, 0, -1];
const EDGE_Y = [-1, 0, 1, 0];

export function isFeatheredMaterial(key: TerrainMaterialKey): boolean {
  return key !== 'checker' && key !== 'grid';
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

/** A textured band with a varying width. The two sides give an equal mix at the shared edge. */
export function terrainFeatherAlpha(distance: number, along: number): number {
  const angle = along * 2 * Math.PI;
  const width = 0.26 + 0.07 * Math.cos(3 * angle) + 0.035 * Math.cos(7 * angle);
  const fade = Math.min(1, distance / width);
  return 0.5 * (1 - fade * fade * (3 - 2 * fade));
}

export function terrainFeatherSprite(material: TerrainMaterialKey, viewEdge: number): string {
  return `terrain/${material}/feather-${viewEdge}`;
}
