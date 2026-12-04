import { writeFile } from 'node:fs/promises';
import { expect, test } from './support/test';
import { serialize } from '../src/save/save';
import { TILE_UNITS } from '../src/sim/core/constants';
import { buildCircuit, createCoaster, flatOwnedSim } from '../src/sim/rides/coaster-fixtures';
import { BreakdownReason } from '../src/sim/rides/breakdown-reasons';
import { triggerRideBreakdown } from '../src/sim/rides/ride-maintenance';
import { RidePhase, RideState } from '../src/sim/rides/ride-store';
import { layPath, row } from '../src/sim/integration/fixtures';
import { spawnStaff, StaffKind } from '../src/sim/staff/staff-store';
import { startStarterPark, toolbarTool } from './footpath-helpers';

test('a coaster operator can enable station synchronization and call a mechanic', async ({
  page,
}, testInfo) => {
  const sim = flatOwnedSim();
  const ride = createCoaster(sim);
  buildCircuit(sim, ride);
  const world = sim.world;
  const slot = world.rides.idToSlot[ride];
  layPath(world, row(15, 16, 22));
  spawnStaff(world, StaffKind.Mechanic);
  world.staff.cols.x[0] = 17 * TILE_UNITS + TILE_UNITS / 2;
  world.staff.cols.y[0] = 15 * TILE_UNITS + TILE_UNITS / 2;
  world.rides.cols.state[slot] = RideState.Open;
  triggerRideBreakdown(world, ride, BreakdownReason.ControlFailure);
  const savePath = testInfo.outputPath('coaster-maintenance.park');
  // Import a working, closed coaster so the automatic repair dispatcher will stay idle.
  // Keep its breakdown history to exercise the recovered ride's maintenance record.
  world.rides.cols.state[slot] = RideState.Closed;
  world.rides.cols.phase[slot] = RidePhase.Closed;
  world.rides.cols.inspectionIntervalTicks[slot] = 0;
  world.tick = 10_240;
  await writeFile(savePath, serialize(world));

  await startStarterPark(page);
  await toolbarTool(page, 'Save / Load');
  await page.getByRole('button', { name: 'Import save file' }).click();
  await page.locator('.save-menu input[type="file"]').setInputFiles(savePath);
  await expect(page.locator('.hud')).toContainText('tick');
  await toolbarTool(page, 'Rides');

  await page
    .locator('[data-panel="ride-list"] .list-row')
    .filter({ hasText: 'Wooden Coaster' })
    .click();
  const rideWindow = page.locator('[data-panel="ride-0"]');
  await rideWindow.getByRole('tab', { name: 'Mechanics', exact: true }).click();
  const sync = rideWindow.getByLabel('Synchronize with Adjacent Stations');
  await expect(sync).not.toBeChecked();
  await sync.check();
  await rideWindow.getByRole('tab', { name: 'Maintenance', exact: true }).click();
  await expect(rideWindow).toContainText('Reliability');
  await expect(rideWindow).toContainText('Breakdowns');
  await expect(rideWindow).toContainText('Control failure');
  await expect(rideWindow).toContainText('5 minutes ago');

  await rideWindow.getByRole('button', { name: 'Call Mechanic', exact: true }).click();
  await expect(rideWindow).toContainText('On the way');
  await page.screenshot({ path: testInfo.outputPath('mechanic-on-the-way.png') });
  await expect(rideWindow).toContainText('0 minutes ago', { timeout: 30_000 });
  await expect(rideWindow).toContainText('None needed');
  await page.screenshot({ path: testInfo.outputPath('inspection-complete.png') });
  await rideWindow.getByRole('tab', { name: 'Mechanics', exact: true }).click();
  await expect(sync).toBeChecked();
  await page.screenshot({ path: testInfo.outputPath('station-sync-enabled.png') });
});
