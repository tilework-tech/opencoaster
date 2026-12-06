import type { World } from '../core/world';
import { AnimalFlag } from './animal-store';
import type { SpeciesDef } from './species';

/** Non-negative news awardId base for Conservation Release-to-Wild announcements (keeps AnimalNews 8-slot negative stride intact). */
export const CONSERVATION_NEWS_AWARD_BASE = 5_000;

/** Minimum health (0..255) required to release an adult animal to the wild (~69%). */
export const RELEASE_MIN_HEALTH = 175;
/** Minimum happiness (0..255) required to release an adult animal to the wild (~65%). */
export const RELEASE_MIN_HAPPINESS = 165;
/** Zoo Appeal / Park Rating bonus per animal released to the wild. */
export const CONSERVATION_APPEAL_PER_RELEASE = 12;
/** Maximum Zoo Appeal / Park Rating bonus from Conservation Releases. */
export const MAX_CONSERVATION_APPEAL_BONUS = 60;

export interface ConservationSave {
  releasedCount: number;
  grantsEarnedCents: number;
}

export class ConservationState {
  releasedCount = 0;
  grantsEarnedCents = 0;
}

export function conservationAppealBonus(state: ConservationState): number {
  return Math.min(
    MAX_CONSERVATION_APPEAL_BONUS,
    state.releasedCount * CONSERVATION_APPEAL_PER_RELEASE,
  );
}

/** Fair partial refund when safely rehoming an animal out of the park. */
export function rehomeRefundCents(species: Pick<SpeciesDef, 'price'>, flags: number): number {
  const rate = flags & (AnimalFlag.Adopted | AnimalFlag.Juvenile) ? 0.35 : 0.5;
  return Math.max(1000, Math.floor(species.price * rate));
}

/** Conservation grant awarded for releasing a healthy, high-welfare adult animal to its native habitat. */
export function conservationGrantCents(
  species: Pick<SpeciesDef, 'price'>,
  parkBorn = false,
): number {
  const rate = parkBorn ? 0.95 : 0.75;
  return Math.max(1500, Math.floor(species.price * rate));
}

export interface ReleaseEligibility {
  readonly eligible: boolean;
  readonly reason?: string;
}

export function checkReleaseToWildEligibility(
  flags: number,
  ageDays: number,
  health: number,
  happiness: number,
  species: Pick<SpeciesDef, 'maturityAgeDays'>,
): ReleaseEligibility {
  if ((flags & AnimalFlag.Juvenile) !== 0 || ageDays < species.maturityAgeDays) {
    return {
      eligible: false,
      reason: 'Only mature adult animals can be released to the wild.',
    };
  }
  if ((flags & AnimalFlag.Sick) !== 0 || health < RELEASE_MIN_HEALTH) {
    return {
      eligible: false,
      reason: `Animal must be healthy (Health ≥ ${Math.round((RELEASE_MIN_HEALTH / 255) * 100)}%) before wild release.`,
    };
  }
  if (happiness < RELEASE_MIN_HAPPINESS) {
    return {
      eligible: false,
      reason: `Animal needs high welfare (Happiness ≥ ${Math.round((RELEASE_MIN_HAPPINESS / 255) * 100)}%) before wild release.`,
    };
  }
  return { eligible: true };
}

export function saveConservation(state: ConservationState): ConservationSave | undefined {
  if (state.releasedCount === 0 && state.grantsEarnedCents === 0) return undefined;
  return {
    releasedCount: state.releasedCount,
    grantsEarnedCents: state.grantsEarnedCents,
  };
}

export function restoreConservation(world: World, input: unknown): void {
  if (!input || typeof input !== 'object') {
    throw new Error('Save has invalid conservation state');
  }
  const { releasedCount, grantsEarnedCents } = input as Partial<ConservationSave>;
  if (
    !Number.isSafeInteger(releasedCount) ||
    (releasedCount as number) < 0 ||
    !Number.isSafeInteger(grantsEarnedCents) ||
    (grantsEarnedCents as number) < 0
  ) {
    throw new Error('Save has invalid conservation counters');
  }
  world.conservation.releasedCount = releasedCount as number;
  world.conservation.grantsEarnedCents = grantsEarnedCents as number;
}
