import { serialize } from '../src/save/save';
import { createRide } from '../src/sim/rides/ride-operations';
import { RideState } from '../src/sim/rides/ride-store';
import { RideType } from '../src/sim/rides/ride-types';
import { StaffKind, spawnStaff } from '../src/sim/staff/staff-store';
import { GuestThought, recordThought, spawnGuest } from '../src/sim/guests/guest-store';
import { Funding } from '../src/sim/research/research';
import { expect, importWorld, starterWorld, startStarterPark, toolbarAction } from './support/park';
import { test } from './support/test';

test.use({ serviceWorkers: 'block' });

test('management windows polish: multi-window 960x720 clamping, save Esc, minimap filters, and panel clarity', async ({
  page,
}) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(15_000);
  const world = starterWorld();
  world.tick = 100;
  world.research.funding = Funding.None;
  const r0 = createRide(world, RideType.MerryGoRound, 22, 41);
  if (r0 >= 0) {
    world.rides.cols.state[r0] = RideState.Broken;
    world.rides.cols.operatingProfitCents[r0] = -2500;
  }
  spawnStaff(world, StaffKind.Handyman);
  spawnStaff(world, StaffKind.Mechanic);
  if (spawnGuest(world)) {
    const slot = world.guests.count - 1;
    world.guests.cols.hunger[slot] = 35;
    recordThought(world, slot, GuestThought.Hungry);
  }

  await page.setViewportSize({ width: 1280, height: 800 });
  await startStarterPark(page);
  await toolbarAction(page, 'Pause');
  await importWorld(page, serialize(world));

  // Open 4 management windows at 1280x800, then resize to 960x720 and verify ALL stay fully on screen.
  await page.keyboard.press('Shift+Backspace');
  await toolbarAction(page, 'Park');
  await toolbarAction(page, 'Rides');
  await toolbarAction(page, 'Staff');
  await toolbarAction(page, 'Guests');
  await page.setViewportSize({ width: 960, height: 720 });
  await page.waitForTimeout(250);

  const boundsCheck = await page.evaluate(() => {
    const tb = document.querySelector('.game-toolbar')!.getBoundingClientRect();
    return [...document.querySelectorAll<HTMLElement>('.ui-window')].map((win) => {
      const r = win.getBoundingClientRect();
      const body = win.querySelector<HTMLElement>('.ui-body')!;
      return {
        panel: win.dataset.panel,
        left: r.left,
        right: r.right,
        top: r.top,
        toolbarBottom: tb.bottom,
        hOverflow: body.scrollWidth - body.clientWidth,
      };
    });
  });
  expect(boundsCheck.length).toBe(4);
  for (const w of boundsCheck) {
    expect(w.left, `${w.panel} left`).toBeGreaterThanOrEqual(0);
    expect(w.right, `${w.panel} right fits in 960px`).toBeLessThanOrEqual(960);
    expect(w.top, `${w.panel} clears 2-row toolbar`).toBeGreaterThanOrEqual(w.toolbarBottom - 1);
    expect(w.hOverflow, `${w.panel} zero horizontal overflow`).toBeLessThanOrEqual(1);
  }

  await page.setViewportSize({ width: 1280, height: 800 });

  // Rides List summary + Ride Inspector flat-ride trains hidden + colour swatch + operating profit.
  const rideList = page.locator('[data-panel="ride-list"]');
  await expect(rideList.locator('.ride-list-summary:visible')).toContainText('1 broken');
  await rideList.locator('.list-row:visible').first().click();
  const rideWin = page.locator('[data-panel="ride-0"]');
  await rideWin.getByRole('tab', { name: 'Description' }).click();
  await expect(rideWin.locator('.ride-colour-swatch:visible')).toHaveCount(1);
  await rideWin.getByRole('tab', { name: 'Mechanics' }).click();
  await expect(rideWin.getByText('Trains and cars per train (0 for automatic)')).toBeHidden();
  await rideWin.getByRole('tab', { name: 'Financial data' }).click();
  await expect(rideWin).toContainText('Operating profit');
  await rideWin.locator('[data-action="close-ride-0"]').click();

  // Guests: hidden redundant select on All tab + actionable cue in Thoughts Summary drill-down.
  const guestsWin = page.locator('[data-panel="guests"]');
  await expect(guestsWin.locator('.ui-pane[data-tab="all"] .guest-filter')).toBeHidden();
  await guestsWin.getByRole('tab', { name: 'Thoughts Summary' }).click();
  await guestsWin.getByRole('button', { name: /hungry/i }).click();
  await expect(guestsWin.locator('.thought-summary-advice')).toContainText('food stalls');

  // Staff: synced Remove tiles across tabs + Worker inspector Current task & patrol Remove tiles.
  const staffWin = page.locator('[data-panel="staff"]');
  await staffWin.getByRole('tab', { name: 'Handymen' }).click();
  await staffWin.getByRole('button', { name: 'Remove tiles' }).click();
  await staffWin.getByRole('tab', { name: 'Mechanics' }).click();
  await expect(staffWin.getByRole('button', { name: 'Remove tiles' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await staffWin.getByRole('button', { name: 'Remove tiles' }).click();
  await staffWin.getByRole('button', { name: /Open Mechanic .* details/ }).click();
  const workerWin = page.locator('[data-panel^="worker-"]').first();
  await expect(workerWin).toContainText('Current task');
  await workerWin.getByRole('tab', { name: 'Orders' }).click();
  await expect(workerWin.getByRole('button', { name: 'Remove tiles' })).toBeVisible();

  // Research paused funding notice & Map layer filter toggles.
  await page.keyboard.press('Shift+Backspace');
  await toolbarAction(page, 'Research');
  const researchWin = page.locator('[data-panel="research"]');
  await expect(researchWin).toContainText('None (paused)');
  await expect(researchWin.locator('.research-notice:visible')).toBeVisible();

  await toolbarAction(page, 'Map');
  const mapWin = page.locator('[data-panel="map"]');
  await expect(mapWin.getByRole('checkbox', { name: 'Guests' })).toBeChecked();
  await mapWin.getByRole('tab', { name: 'Objects' }).click();
  await expect(mapWin.getByRole('checkbox', { name: 'Rides' })).toBeChecked();

  // Options Controls keycaps & Display renderer readout.
  await toolbarAction(page, 'Game options');
  const optionsWin = page.locator('[data-panel="options"]');
  await optionsWin.getByRole('tab', { name: 'Display' }).click();
  await expect(optionsWin).toContainText(/Active renderer/);
  await optionsWin.getByRole('tab', { name: 'Controls' }).click();
  await expect(optionsWin.locator('kbd.shortcut-key').first()).toBeVisible();

  // Save menu closes on Escape.
  await optionsWin.getByRole('tab', { name: 'Game' }).click();
  await optionsWin.getByRole('button', { name: 'Save, load and quit…' }).click();
  await expect(page.locator('.save-menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.save-menu')).toBeHidden();

  // Multiplayer modal closes via header close button.
  await optionsWin.getByRole('button', { name: 'Multiplayer' }).click();
  await expect(page.locator('.multiplayer-dialog')).toBeVisible();
  await page.getByRole('button', { name: 'Close Multiplayer' }).click();
  await expect(page.locator('.multiplayer-dialog')).toBeHidden();
});
