import { describe, expect, it } from 'vitest';
import { TICKS_PER_MONTH, TICKS_PER_YEAR } from '../sim/economy/calendar';
import { LedgerCategory, post, rollMonth } from '../sim/economy/ledger';
import { World } from '../sim/core/world';
import { findScenario } from '../sim/scenario/catalog';
import { createSnapshot, writeSnapshot } from '../worker/snapshot';
import { applyScenario, ObjectiveKind, ScenarioStatus } from '../sim/scenario/scenario';
import type { SnapshotScenario } from '../worker/snapshot';
import { deadlineLabel, objectiveLines } from './objective';

function scenario(
  overrides: Partial<SnapshotScenario> & {
    byTick?: number;
    kind?: ObjectiveKind;
    tick?: number;
    loan?: number;
  } = {},
) {
  const {
    tick = 0,
    loan = 0,
    byTick = TICKS_PER_YEAR - 1,
    kind = ObjectiveKind.GuestsAndRating,
    ...rest
  } = overrides;
  const snapshot = createSnapshot({ guests: 0, staff: 0, vehicles: 0, litter: 0 });
  snapshot.tick = tick;
  snapshot.park.loan = loan;
  snapshot.scenario = {
    zooEnabled: false,
    status: ScenarioStatus.Active,
    objective: { kind, target: 10, rating: 600, categoryMask: 0, byTick },
    metric: 4,
    parkRating: 512,
    restrictions: {},
    ...rest,
  };
  return snapshot;
}

describe('objectiveLines', () => {
  it('shows guest and rating progress against the targets and the deadline', () => {
    expect(objectiveLines(scenario({ tick: 1024 }))).toEqual([
      'Objective: 4 / 10 guests · rating 512 / 600',
      'Deadline: end of October, year 1 (8 months left)',
    ]);
  });

  it('shows the rating as pending until the first rating refresh', () => {
    expect(objectiveLines(scenario())[0]).toBe('Objective: 4 / 10 guests · rating pending / 600');
  });

  it('reports a met objective once the scenario is won', () => {
    const lines = objectiveLines(scenario({ status: ScenarioStatus.Won, metric: 12 }));
    expect(lines[0]).toMatch(/^Objective met/);
  });

  it('reports a missed objective once the deadline has passed', () => {
    const lines = objectiveLines(scenario({ status: ScenarioStatus.Lost }));
    expect(lines[0]).toMatch(/^Objective missed/);
  });

  it('formats money in dollars for park value objectives', () => {
    const lines = objectiveLines(
      scenario({
        kind: ObjectiveKind.ParkValue,
        metric: 123_456,
        objective: {
          kind: ObjectiveKind.ParkValue,
          target: 500_000,
          rating: 0,
          categoryMask: 0,
          byTick: TICKS_PER_YEAR,
        },
      }),
    );
    expect(lines[0]).toBe('Objective: $1,234.56 / $5,000.00 park value');
  });

  it('names the loan for repay objectives', () => {
    const lines = objectiveLines(
      scenario({
        loan: 250_000,
        objective: {
          kind: ObjectiveKind.RepayLoanAndParkValue,
          target: 0,
          rating: 0,
          categoryMask: 0,
          byTick: TICKS_PER_YEAR,
        },
      }),
    );
    expect(lines[0]).toBe('Objective: repay the $2,500.00 loan and reach park value $0.00');
  });

  it.each(['acacia-reserve', 'juniper-crossing'])(
    'shows current and completed donations separately in %s',
    (id) => {
      const def = findScenario(id)!;
      const world = new World({ seed: def.seed, width: def.mapWidth, height: def.mapHeight });
      applyScenario(world, def);
      const snapshot = createSnapshot({ guests: 0, staff: 0, vehicles: 0, litter: 0 });
      const progress = () => {
        writeSnapshot(world, snapshot);
        return objectiveLines(snapshot).join('\n');
      };
      post(world.economy, LedgerCategory.Donations, 7036);
      expect(progress()).toMatch(/this month so far.*\$70\.36/i);
      expect(progress()).toContain('$0.00 /');
      rollMonth(world.economy);
      expect(progress()).toContain('$70.36 /');
      expect(progress()).toMatch(/this month so far.*\$0\.00/i);
      post(world.economy, LedgerCategory.Donations, 23);
      expect(progress()).toContain('$70.36 /');
      expect(progress()).toMatch(/this month so far.*\$0\.23/i);
    },
  );

  it('counts down the months left until the deadline', () => {
    const lines = objectiveLines(scenario({ tick: TICKS_PER_YEAR - 2 * TICKS_PER_MONTH }));
    expect(lines[1]).toBe('Deadline: end of October, year 1 (2 months left)');
  });

  it('keeps the strip and the title card on the same deadline date', () => {
    expect(deadlineLabel(TICKS_PER_YEAR - 1)).toBe('end of October, year 1');
    expect(objectiveLines(scenario({ tick: TICKS_PER_YEAR - TICKS_PER_MONTH / 2 }))[1]).toBe(
      'Deadline: end of October, year 1 (this month)',
    );
  });

  it('shows the calendar day for an in-year deadline', () => {
    expect(objectiveLines(scenario({ byTick: TICKS_PER_MONTH }))[1]).toBe(
      'Deadline: April 1, year 1 (1 months left)',
    );
  });

  it('is empty for sandbox games', () => {
    expect(objectiveLines(scenario({ objective: null }))).toEqual([]);
  });
});
