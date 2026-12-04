import type { World } from '../core/world';
import { TICKS_PER_MONTH } from '../economy/calendar';
import type { ParkNewsItem } from '../economy/ledger';

export const enum AnimalNews {
  Birth,
  Escape,
  Neglect,
  OldAge,
  Sickness,
  PreyEaten,
  GuestEaten,
  Recapture,
}

const NEWS_LIMIT = 32;
const NEWS_KIND_SLOTS = 8;

/** Negative keys distinguish separately saved animal events from park awards. */
export function reportAnimalNews(world: World, id: number, kind: AnimalNews, text: string): void {
  if (kind === AnimalNews.Escape) world.economy.lastAnimalEscapeTick = world.tick;
  const items = world.economy.parkNews;
  items.push({
    tick: world.tick,
    awardId: -(1 + id * NEWS_KIND_SLOTS + kind),
    text,
    positive: kind === AnimalNews.Birth || kind === AnimalNews.Recapture,
  });
  if (items.length > NEWS_LIMIT) items.splice(0, items.length - NEWS_LIMIT);
}

function animalNewsKind(item: ParkNewsItem): AnimalNews | undefined {
  return item.awardId < 0 ? (-item.awardId - 1) % NEWS_KIND_SLOTS : undefined;
}

/** Recovers the latest retained escape from saves made before the escape tick was tracked. */
export function lastEscapeTickInNews(items: readonly ParkNewsItem[]): number | undefined {
  for (let i = items.length - 1; i >= 0; i--) {
    if (animalNewsKind(items[i]) === AnimalNews.Escape) return items[i].tick;
  }
  return undefined;
}

export function recentAnimalIncidentPenalty(world: World): number {
  if (!world.scenario.zoo?.enabled) return 0;
  let penalty = 0;
  for (const item of world.economy.parkNews) {
    if (item.awardId >= 0 || world.tick - item.tick >= TICKS_PER_MONTH) continue;
    const kind = animalNewsKind(item);
    if (kind === AnimalNews.Escape) penalty += 25;
    if (kind === AnimalNews.Neglect) penalty += 40;
    if (kind === AnimalNews.GuestEaten) penalty += 150;
  }
  return Math.min(200, penalty);
}
