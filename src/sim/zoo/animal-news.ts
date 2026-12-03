import type { World } from '../core/world';
import { TICKS_PER_MONTH } from '../economy/calendar';

export const enum AnimalNews {
  Birth,
  Escape,
  Neglect,
  OldAge,
  Sickness,
  PreyEaten,
  GuestEaten,
}

const NEWS_LIMIT = 32;
const NEWS_KIND_SLOTS = 8;

/** Negative keys distinguish separately saved animal events from park awards. */
export function reportAnimalNews(world: World, id: number, kind: AnimalNews, text: string): void {
  const items = world.economy.parkNews;
  items.push({
    tick: world.tick,
    awardId: -(1 + id * NEWS_KIND_SLOTS + kind),
    text,
    positive: kind === AnimalNews.Birth,
  });
  if (items.length > NEWS_LIMIT) items.splice(0, items.length - NEWS_LIMIT);
}

export function recentAnimalIncidentPenalty(world: World): number {
  if (!world.scenario.zoo?.enabled) return 0;
  let penalty = 0;
  for (const item of world.economy.parkNews) {
    if (item.awardId >= 0 || world.tick - item.tick >= TICKS_PER_MONTH) continue;
    const kind = (-item.awardId - 1) % NEWS_KIND_SLOTS;
    if (kind === AnimalNews.Escape) penalty += 25;
    if (kind === AnimalNews.Neglect) penalty += 40;
    if (kind === AnimalNews.GuestEaten) penalty += 150;
  }
  return Math.min(200, penalty);
}
