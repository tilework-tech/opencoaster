import { SCENERY_BY_ID, SCENERY_CATALOG } from '../map/scenery';
import { BARRIER_CATALOG } from '../zoo/barriers';
import { SPECIES_BY_ID, SPECIES_CATALOG } from '../zoo/species';
import type { ResearchInvention, ResearchState } from './research';

export const ZOO_RESEARCH_CATEGORY = 7;

const SPECIES_BASE = 0x20000;
const BARRIER_BASE = 0x30000;
const HABITAT_BASE = 0x40000;

export const speciesResearchId = (id: number): number => SPECIES_BASE + id;
export const barrierResearchId = (id: number): number => BARRIER_BASE + id;
export const habitatResearchId = (id: number): number => HABITAT_BASE + id;

const STARTER_SPECIES = new Set<string>([
  'lion',
  'zebra',
  'elephant',
  'bison',
  'red-fox',
  'ostrich',
]);

/** Add research for the remaining species while preserving explicit scenario assignments. */
export function additionalSpeciesInventions(
  available: ReadonlySet<number>,
  inventions: readonly ResearchInvention[],
): ResearchInvention[] {
  const scheduled = new Set(inventions.map(({ itemId }) => itemId));
  return SPECIES_CATALOG.flatMap(({ id, key }) => {
    const itemId = speciesResearchId(id);
    if (STARTER_SPECIES.has(key) || available.has(itemId) || scheduled.has(itemId)) return [];
    return [{ itemId, category: ZOO_RESEARCH_CATEGORY, workUnits: 112 }];
  });
}

export function zooResearchName(id: number): string | undefined {
  if (id >= HABITAT_BASE) {
    const item = SCENERY_BY_ID[id - HABITAT_BASE];
    return item?.habitat ? item.name : undefined;
  }
  if (id >= BARRIER_BASE) return BARRIER_CATALOG[id - BARRIER_BASE]?.name;
  if (id >= SPECIES_BASE) return SPECIES_BY_ID[id - SPECIES_BASE]?.name;
  return undefined;
}

export function zooResearchAvailable(research: ResearchState, id: number): boolean {
  return (
    research.unlocked.has(id) || !research.inventions.some((invention) => invention.itemId === id)
  );
}

export function lockedZooResearch(research: ResearchState): number[] {
  return research.inventions
    .filter(({ itemId }) => itemId >= SPECIES_BASE && !research.unlocked.has(itemId))
    .map(({ itemId }) => itemId);
}

export function zooResearchKey(kind: string, key: string): number | undefined {
  switch (kind) {
    case 'species': {
      const match = SPECIES_CATALOG.find((item) => item.key === key);
      return match && speciesResearchId(match.id);
    }
    case 'barrier': {
      const match = BARRIER_CATALOG.find((item) => item.key === key);
      return match && barrierResearchId(match.id);
    }
    case 'habitat': {
      const match = SCENERY_CATALOG.find((item) => item.habitat && item.sprite === key);
      return match && habitatResearchId(match.id);
    }
    default:
      return undefined;
  }
}
