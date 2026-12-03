import { MAX_STAFF } from '../core/constants';
import { actionHandler, exhibitId, integer, isRecord, ZooResult } from './action';

export type KeeperAction =
  | { type: 'assignKeeper'; staffId: number; exhibitId: number; assigned: boolean }
  | { type: 'setExhibitQuarantine'; exhibitId: number; quarantined: boolean };

function accepts(value: unknown): value is KeeperAction {
  if (!isRecord(value) || !exhibitId(value.exhibitId)) return false;
  return (
    (value.type === 'assignKeeper' &&
      integer(value.staffId, 0, MAX_STAFF - 1) &&
      typeof value.assigned === 'boolean') ||
    (value.type === 'setExhibitQuarantine' && typeof value.quarantined === 'boolean')
  );
}

export const keeperActions = actionHandler(accepts, () => ({ code: ZooResult.NotImplemented }));
