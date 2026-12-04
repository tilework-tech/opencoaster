import { describe, expect, it } from 'vitest';
import { Simulation } from '../sim/core/simulation';
import { EntertainerCostume, StaffKind, spawnStaff } from '../sim/staff/staff-store';
import { deserialize, serialize } from './save';
import { allWorldViews, withoutColumns } from './legacy-save-fixtures';

function parkWithStaff() {
  const sim = new Simulation({ seed: 52, width: 8, height: 8 });
  spawnStaff(sim.world, StaffKind.Entertainer);
  spawnStaff(sim.world, StaffKind.Mechanic);
  return sim;
}

describe('saved staff costumes', () => {
  it('preserves the chosen costume across a save and leaves other staff unchanged', () => {
    const sim = parkWithStaff();
    const [entertainer, mechanic] = sim.world.staff.slotToId;
    sim.enqueue({
      type: 'setStaffCostume',
      staffId: entertainer,
      costume: EntertainerCostume.Tiger,
    });
    sim.enqueue({ type: 'setStaffCostume', staffId: mechanic, costume: EntertainerCostume.Pirate });
    sim.applyPendingCommands();

    const { staff } = deserialize(serialize(sim.world));
    expect(staff.cols.costume[staff.idToSlot[entertainer]]).toBe(EntertainerCostume.Tiger);
    expect(staff.cols.costume[staff.idToSlot[mechanic]]).toBe(EntertainerCostume.Classic);
  });

  it.each([51, 52, 53])(
    'loads version %i staff in Classic without shifting the following stores',
    (version) => {
      const { world } = parkWithStaff();
      world.staff.cols.guestsEntertained[0] = 123;
      world.litter.spawn();
      world.litter.cols.x[0] = 640;
      const legacy = withoutColumns(serialize(world), version, allWorldViews(world), []);
      const loaded = deserialize(legacy);

      expect(loaded.staff.cols.costume[0]).toBe(EntertainerCostume.Classic);
      expect(loaded.staff.cols.guestsEntertained[0]).toBe(123);
      expect(loaded.litter.cols.x[0]).toBe(640);
    },
  );
});
