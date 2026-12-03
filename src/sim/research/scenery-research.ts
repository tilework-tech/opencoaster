import { habitatResearchId, zooResearchAvailable } from './zoo-research';
import { SCENERY_BY_ID } from '../map/scenery';
import type { SceneryItem } from '../map/scenery';
import { WORLD_THEMES } from '../map/scenery/themes/world';
import type { ResearchState } from './research';

/** Research keys below this namespace are reserved for ride types. */
const SCENERY_RESEARCH_BASE = 0x10000;
export const SCENERY_RESEARCH_CATEGORY = 6;

export function sceneryThemeResearchId(theme: (typeof WORLD_THEMES)[number]): number {
  return SCENERY_RESEARCH_BASE + theme.researchItem;
}

export function sceneryResearchId(item: SceneryItem): number | undefined {
  const themeId = SCENERY_BY_ID[item]?.theme;
  const theme = WORLD_THEMES.find(({ id }) => id === themeId);
  return theme && sceneryThemeResearchId(theme);
}

export function sceneryResearchAvailable(research: ResearchState, item: SceneryItem): boolean {
  if (SCENERY_BY_ID[item]?.habitat) return zooResearchAvailable(research, habitatResearchId(item));
  const id = sceneryResearchId(item);
  return (
    id === undefined ||
    research.unlocked.has(id) ||
    !research.inventions.some((invention) => invention.itemId === id)
  );
}

export function sceneryResearchName(id: number): string | undefined {
  return WORLD_THEMES.find((theme) => sceneryThemeResearchId(theme) === id)?.label;
}
