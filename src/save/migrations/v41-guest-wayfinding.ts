import { GuestState } from '../../sim/guests/guest-store';
import { LEAVING_COUNTDOWN, RIDE_GOAL_COUNTDOWN } from '../../sim/guests/navigation';
import type { SaveMigration } from './types';

/** Reset repurposed navigation columns and let guests finish searches in progress. */
export const guestWayfindingMigration: SaveMigration = {
  version: 41,
  after: 'stores',
  appendedColumns: { guests: 5 },
  apply: ({ guests, rides }) => {
    const g = guests.cols;
    g.navGoal.fill(0, 0, guests.count);
    g.pathCursor.fill(0, 0, guests.count);
    g.wanderSteps.fill(0, 0, guests.count);
    for (let slot = 0; slot < guests.count; slot++) {
      if (g.state[slot] === GuestState.Leaving) g.lostCountdown[slot] = LEAVING_COUNTDOWN;
      else if (g.state[slot] === GuestState.Wandering && rides.isAlive(g.targetRide[slot]))
        g.lostCountdown[slot] = RIDE_GOAL_COUNTDOWN;
    }
  },
};
