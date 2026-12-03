import { MAX_STAFF } from '../core/constants';
import { StaffKind } from '../staff/staff-store';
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

export const keeperActions = actionHandler(accepts, (world, action) => {
  const { exhibitId: id } = action;
  const metadata = world.exhibitMetadata.get(id);
  const exists =
    metadata !== undefined ||
    world.exhibits.composition(id) !== undefined ||
    world.exhibits.keeperAccess?.gates().some((gate) => gate.exhibitId === id);
  if (action.type === 'setExhibitQuarantine') {
    if (!exists) return { code: ZooResult.InvalidExhibit, subject: id };
    world.exhibitMetadata.set(id, { ...metadata, quarantined: action.quarantined });
    return { code: ZooResult.Ok, subject: id };
  }

  const { staffId, assigned } = action;
  const slot = world.staff.idToSlot[staffId];
  if (slot < 0 || world.staff.cols.kind[slot] !== StaffKind.Zookeeper)
    return { code: ZooResult.InvalidKeeper, subject: staffId };
  const assignments = world.keepers.assignments;
  const previous = assignments.get(staffId) ?? [];
  if (assigned && !exists) return { code: ZooResult.InvalidExhibit, subject: id };
  const updated = assigned
    ? previous.includes(id)
      ? previous
      : [...previous, id].sort((a, b) => a - b)
    : previous.filter((existing) => existing !== id);
  if (updated.length > 0) assignments.set(staffId, updated);
  else assignments.delete(staffId);
  return { code: ZooResult.Ok, subject: id };
});
