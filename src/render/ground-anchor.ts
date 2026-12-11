import {
  DIR_DX,
  DIR_DY,
  PATH_DONATION_BOX,
  PATH_INFO_SIGN,
  PATH_PAYLOAD_ADDITIONS,
  PATH_QUEUE_TV,
  PathFlag,
  SLOPE_DIR_SHIFT,
} from '../sim/map/tile-map';
import type { SceneryDefinition } from '../sim/map/scenery';
import { Z_STEP } from '../sim/core/constants';
import { terrainMeshTriangles } from './terrain-geometry';
import {
  FLOWER_BED_BOX,
  NATIVE_PIXELS_PER_HEIGHT,
  SCENERY_PIXELS_PER_HEIGHT,
} from './sprite-layout';

export interface GroundBox {
  width: number;
  height: number;
}

export interface PathAdditionOffset {
  x: number;
  y: number;
}

const PATH_ADDITION_EDGE_OFFSET = 96;
const PATH_ADDITION_CORNERS: readonly (readonly [number, number])[] = [
  [1, 1],
  [-1, 1],
  [-1, -1],
  [1, -1],
];

export function pathAdditionEdgeOffset(edge: number): PathAdditionOffset {
  const direction = ((edge % 4) + 4) % 4;
  return {
    x: DIR_DX[direction]! * PATH_ADDITION_EDGE_OFFSET,
    y: DIR_DY[direction]! * PATH_ADDITION_EDGE_OFFSET,
  };
}

export function pathAdditionView(edge: number, rotation: number): number {
  return (((edge + rotation) % 4) + 4) % 4;
}

/**
 * Height of a footpath's walking surface above its base (the `SURFACE` of
 * tools/sprites/models/paths.ts). People, litter and path props stand on it, so the slab never
 * covers their feet.
 */
export const PATH_SURFACE_Z = Z_STEP / 16;

export function pathAdditionEdgeGroundZ(baseHeight: number, flags: number, edge: number): number {
  const baseZ = baseHeight * Z_STEP + PATH_SURFACE_Z;
  if ((flags & PathFlag.Sloped) === 0) return baseZ;
  const slopeDirection = (flags & PathFlag.SlopeDir) >> SLOPE_DIR_SHIFT;
  const direction = ((edge % 4) + 4) % 4;
  if (direction === slopeDirection) return baseZ + Z_STEP;
  if (direction === ((slopeDirection + 2) & 3)) return baseZ;
  return baseZ + Z_STEP / 2;
}

export function pathAdditionBox(flags: number, view = 0, data = 0): GroundBox {
  if (data & PATH_QUEUE_TV) return { width: 16, height: 28 };
  let box: GroundBox;
  if (data & PATH_DONATION_BOX) box = { width: 12, height: 20 };
  else if (data & PATH_INFO_SIGN) box = { width: 18, height: 18 };
  else if (flags & PathFlag.Shelter) box = { width: 54, height: 52 };
  else if (flags & PathFlag.Bench) box = { width: 22, height: 18 };
  else if (flags & PathFlag.Bin) box = { width: 8, height: 11 };
  else if (flags & PathFlag.Lamp) box = { width: 8, height: 25 };
  else return { width: 0, height: 0 };
  return view & 1 ? { width: box.height, height: box.width } : box;
}

export function pathConnectionEdges(flags: number): number {
  return (flags & PathFlag.Edges) | ((flags & PathFlag.Forced) >> 4);
}

export function pathAdditionGroundZ(baseHeight: number, flags: number): number {
  return baseHeight * Z_STEP + ((flags & PathFlag.Sloped) !== 0 ? Z_STEP / 2 : 0) + PATH_SURFACE_Z;
}

export function sceneryGroundZ(baseHeight: number, slopeMask: number, rotation: number): number {
  const corners = [0, 1, 2, 3].map((corner) => baseHeight + ((slopeMask >> corner) & 1));
  const [first, second] = terrainMeshTriangles(rotation);
  const diagonal = first.filter((corner) => second.includes(corner));
  return ((corners[diagonal[0]]! + corners[diagonal[1]]!) / 2) * Z_STEP;
}

export function flowerBedGroundZ(baseHeight: number, slopeMask: number, rotation: number): number {
  return sceneryGroundZ(baseHeight, slopeMask, rotation) + 1;
}

const CORE_TREE_BOXES: Readonly<Record<string, GroundBox>> = {
  'tree-oak': { width: 64, height: 84 },
  'tree-conifer': { width: 46, height: 96 },
  'tree-birch': { width: 40, height: 84 },
  'tree-blossom': { width: 62, height: 80 },
  'tree-autumn': { width: 64, height: 82 },
  'tree-topiary': { width: 30, height: 64 },
  'tree-palm': { width: 74, height: 68 },
  'tree-cactus': { width: 28, height: 60 },
};

export function sceneryBox(definition: SceneryDefinition): GroundBox {
  if (definition.sprite === 'flower-bed') return FLOWER_BED_BOX;
  const coreTree = CORE_TREE_BOXES[definition.sprite];
  if (coreTree) return coreTree;
  if (definition.native)
    return { width: definition.width, height: definition.height * NATIVE_PIXELS_PER_HEIGHT };
  return {
    width: definition.width,
    height: definition.height * SCENERY_PIXELS_PER_HEIGHT,
  };
}

export function spriteAnchorScreenShift(
  frameWidth: number,
  anchorX: number,
  renderedWidth: number,
): number {
  return renderedWidth * (0.5 - anchorX / frameWidth);
}

export interface PathAdditionPlacement {
  /** Tile edge (0-3) the copy stands on, before camera rotation. */
  edge: number;
  /** Offset from the tile centre in world units. */
  x: number;
  y: number;
  groundZ: number;
}

/**
 * Every copy of a bench, bin, or lamp a path tile draws: one on each open (unconnected) edge,
 * backed onto the grass and facing the path. Lamps use the corners at crossroads. A TV, Donation Box or Info Sign uses
 * one edge or one corner. Placements depend on the tile alone, so rotation only turns the sprite.
 */
export function pathAdditionPlacements(
  flags: number,
  baseHeight: number,
  data = 0,
): PathAdditionPlacement[] {
  const single = (data & PATH_PAYLOAD_ADDITIONS) !== 0;
  const connections = pathConnectionEdges(flags);
  const placements: PathAdditionPlacement[] = [];
  for (let edge = 0; edge < 4; edge++) {
    if (connections & (1 << edge)) continue;
    const offset = pathAdditionEdgeOffset(edge);
    placements.push({
      edge,
      x: offset.x,
      y: offset.y,
      groundZ: pathAdditionEdgeGroundZ(baseHeight, flags, edge),
    });
    if (single) return placements;
  }
  if (placements.length === 0 && (single || flags & PathFlag.Lamp))
    for (let corner = 0; corner < (single ? 1 : 4); corner++) {
      const [sx, sy] = PATH_ADDITION_CORNERS[corner]!;
      const first = pathAdditionEdgeGroundZ(baseHeight, flags, corner);
      const second = pathAdditionEdgeGroundZ(baseHeight, flags, corner + 1);
      placements.push({
        edge: corner,
        x: sx * PATH_ADDITION_EDGE_OFFSET,
        y: sy * PATH_ADDITION_EDGE_OFFSET,
        groundZ: (first + second) / 2,
      });
    }
  return placements;
}
