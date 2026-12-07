import {
  isFeatheredMaterial,
  TERRAIN_GROUNDING_KINDS,
  terrainCornerFeatherSprite,
  terrainFeatherSprite,
  terrainGroundingSprite,
} from '../../src/render/terrain-blend';
import { TERRAIN_EDGES, TERRAIN_MATERIALS } from '../../src/sim/map/styles';

export const PREPARED_TERRAIN_MATERIALS = ['grass', 'sand', 'dirt', 'rock'] as const;

export const PREPARED_PROP_SPRITES = [
  'trees/tree-oak',
  'trees/tree-conifer',
  'trees/tree-birch',
  'trees/tree-blossom',
  'trees/tree-autumn',
  'trees/tree-topiary',
  'scenery/shrub',
  'scenery/flower-bed',
  'scenery/wooden-fence',
  'scenery/stone-fence',
  'scenery/bench',
  'scenery/bin',
  'scenery/lamp',
  'scenery/park-entrance',
  'scenery/hedge',
  'scenery/queue-rail',
] as const;

export function preparedSpriteKeys(): string[] {
  return [
    ...PREPARED_PROP_SPRITES,
    ...proceduralTerrainSpriteKeys(),
    ...TERRAIN_MATERIALS.filter(({ key }) => isFeatheredMaterial(key)).flatMap(({ key }) => [
      ...Array.from({ length: 4 }, (_, edge) => terrainFeatherSprite(key, edge)),
      ...Array.from({ length: 4 }, (_, corner) => terrainCornerFeatherSprite(key, corner)),
    ]),
    ...TERRAIN_GROUNDING_KINDS.flatMap((kind) =>
      Array.from({ length: 4 }, (_, edge) => terrainGroundingSprite(kind, edge)),
    ),
    ...PREPARED_TERRAIN_MATERIALS.flatMap((material) => [
      ...Array.from(
        { length: 16 },
        (_, shape) => `terrain/${material}/shape-${shape.toString(16).padStart(2, '0')}`,
      ),
      `terrain/${material}/surface`,
      ...Array.from({ length: 4 }, (_, direction) => `terrain/${material}/cliff-face-${direction}`),
    ]),
  ];
}

export function proceduralTerrainSpriteKeys(): string[] {
  const sheets: readonly string[] = PREPARED_TERRAIN_MATERIALS;
  return [
    ...TERRAIN_MATERIALS.filter(({ key }) => !sheets.includes(key)).flatMap(({ key }) => [
      `terrain/${key}/surface`,
      ...Array.from({ length: 4 }, (_, direction) => `terrain/${key}/cliff-face-${direction}`),
    ]),
    ...TERRAIN_EDGES.filter(({ key }) => key !== 'natural').map(({ key }) => `terrain/edge/${key}`),
  ];
}
