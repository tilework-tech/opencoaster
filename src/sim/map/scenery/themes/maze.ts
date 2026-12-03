import { SceneryCategory, SceneryItem } from '../definitions';
import type { SceneryDefinition } from '../definitions';

export const MAZE_SCENERY: readonly SceneryDefinition[] = [
  {
    id: SceneryItem.MazeHedge,
    name: 'Maze hedge',
    blurb: 'A clipped hedge wall inside a hedge maze.',
    sprite: 'hedge',
    category: SceneryCategory.Fences,
    priceCents: 0,
    removalPriceCents: 0,
    height: 2,
    width: 34,
    edgeWall: true,
    rideOnly: true,
  },
];
