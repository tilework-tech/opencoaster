import type { Mesh } from '../mesh';
import { AQUARIUM_ENRICHMENT_MODELS } from './scenery-themes/aquarium-enrichment';
import { ARCTIC_BIOME_MODELS } from './scenery-themes/biome-arctic';
import { BASE_MODELS } from './scenery-themes/base';
import { DESERT_BIOME_MODELS } from './scenery-themes/biome-desert';
import { RAINFOREST_BIOME_MODELS } from './scenery-themes/biome-rainforest';
import { GRAND_MODELS } from './scenery-themes/grand';
import { HABITAT_MODELS } from './scenery-themes/habitat';
import { MAZE_MODELS } from './scenery-themes/maze';
import { WORLD_MODELS } from './scenery-themes/world';
import { ZOO_VIEWING_MODELS } from './scenery-themes/zoo-viewing';

export * from './scenery-themes/base';

/** Native scenery models keyed by the sprite name in the simulation catalog. */
export const SCENERY_MODELS: Readonly<Record<string, () => Mesh>> = {
  ...BASE_MODELS,
  ...WORLD_MODELS,
  ...GRAND_MODELS,
  ...MAZE_MODELS,
  ...HABITAT_MODELS,
  ...RAINFOREST_BIOME_MODELS,
  ...ARCTIC_BIOME_MODELS,
  ...DESERT_BIOME_MODELS,
  ...ZOO_VIEWING_MODELS,
  ...AQUARIUM_ENRICHMENT_MODELS,
};
