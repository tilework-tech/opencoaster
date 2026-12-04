import { VoucherKind } from '../../sim/economy/vouchers';
import type { SaveMigration } from './types';

/** Earlier rides start reporting profit at zero. Drop any offers for demolished attractions. */
export const marketingMigration: SaveMigration = {
  version: 52,
  after: 'stores',
  appendedColumns: { rides: 1 },
  apply({ guests, rides }) {
    const g = guests.cols;
    for (let slot = 0; slot < guests.count; slot++) {
      const target = g.voucherTarget[slot];
      if (target < 0 || rides.isAlive(target)) continue;
      g.voucherKind[slot] = VoucherKind.None;
      g.voucherTarget[slot] = -1;
    }
  },
};
