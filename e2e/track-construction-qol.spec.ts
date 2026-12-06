import { expect, test } from './support/test';
import type { Page } from './support/test';
import {
  STATION_X,
  STATION_Y,
  SMALL_CIRCUIT,
  buildCircuit,
  createCoaster,
  flatOwnedSim,
} from '../src/sim/rides/coaster-fixtures';
import { serialize } from '../src/save/save';
import { centreOnTile, toolbarAction } from './support/park';

async function editCoaster(page: Page, count: number, cash?: number) {
  const sim = flatOwnedSim();
  createCoaster(sim);
  buildCircuit(sim, 0, SMALL_CIRCUIT.slice(0, count));
  if (cash !== undefined) sim.world.economy.cash = cash;
  await page.goto('/');
  await page.getByRole('button', { name: 'Sandbox' }).click();
  await toolbarAction(page, 'Game options');
  await page.getByRole('button', { name: 'Save, load and quit…' }).click();
  await page.getByRole('button', { name: 'Import save file' }).click();
  await page.locator('.save-menu input[type="file"]').setInputFiles({
    name: 'track-construction.ocsave',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(serialize(sim.world)),
  });
  await expect(page.locator('.save-menu')).toBeHidden();
  await toolbarAction(page, 'Pause');
  if (count > 1) await centreOnTile(page, STATION_X, STATION_Y, sim.world.map.width);
  await toolbarAction(page, 'Rides');
  await page
    .getByRole('group', { name: 'Rides and attractions' })
    .getByRole('button', { name: /Wooden Coaster 1/ })
    .click();
  await page.getByRole('button', { name: 'Edit track', exact: true }).click();
  const panel = page.getByRole('group', { name: 'Ride construction' });
  await expect(panel.locator('.coaster-info')).toContainText(
    `Track ${count} pieces · Circuit incomplete`,
  );
  return panel;
}

test('Auto-Complete Circuit previews and closes a coaster loop', async ({ page }) => {
  const panel = await editCoaster(page, 12);
  const complete = panel.getByRole('button', { name: 'Auto-Complete Circuit' });
  // A climbing small turn cannot be built off this flat endpoint, so only the route paints a ghost.
  await panel.getByRole('button', { name: 'Left small', exact: true }).click();
  await panel.getByRole('button', { name: 'Up', exact: true }).click();
  const overlay = page.locator('canvas.track-preview');
  await expect(overlay).toBeHidden();
  const cash = page.getByRole('button', { name: 'Cash', exact: true });
  const before = await cash.innerText();
  await complete.hover();
  await expect(complete).toHaveText(/Auto-Complete Circuit.*\$/);
  await expect(panel.locator('.coaster-info')).toContainText(
    'Track 12 pieces · Circuit incomplete',
  );
  await expect(cash).toHaveText(before);
  await expect
    .poll(() =>
      overlay.evaluate((canvas: HTMLCanvasElement) => {
        const { width, height } = canvas;
        const pixels = canvas.getContext('2d')!.getImageData(0, 0, width, height).data;
        return pixels.some((channel, index) => index % 4 === 3 && channel > 0);
      }),
    )
    .toBe(true);
  await complete.click();
  await expect(panel.locator('.coaster-info')).toContainText('Track 14 pieces · Circuit complete');
  await expect(complete).toBeHidden();
  await expect(cash).not.toHaveText(before);
});

test('construction shortcuts use the Build, Demolish, drive and bank controls', async ({
  page,
}) => {
  const panel = await editCoaster(page, 1);
  const straight = panel.getByRole('button', { name: 'Straight', exact: true });
  const drive = panel.getByLabel('Drive');
  const build = panel.getByRole('button', { name: 'Build piece' });
  const remove = panel.getByRole('button', { name: 'Demolish last piece' });
  await straight.click();
  await expect(build).toHaveAttribute('title', /\bB\b/);
  await expect(remove).toHaveAttribute('title', /Delete/);
  await page.keyboard.press('l');
  await expect(drive.locator('option:checked')).toHaveText('Chain lift');
  await page.keyboard.press('v');
  await expect(panel.getByRole('button', { name: 'Bank left' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('b');
  await expect(panel.locator('.coaster-info')).toContainText('Track 2 pieces');
  await page.keyboard.down('Delete');
  await page.keyboard.down('Delete');
  await page.keyboard.up('Delete');
  await expect(panel.locator('.coaster-info')).toContainText('Track 1 pieces');
  await expect(panel.getByRole('status')).toContainText('removed');
});

test('the construction window explains when the park cannot afford a piece', async ({ page }) => {
  const panel = await editCoaster(page, 1, 0);
  await panel.getByRole('button', { name: 'Straight', exact: true }).click();
  await panel.getByRole('button', { name: 'Build piece' }).click();
  await expect(panel.getByRole('status')).toContainText('Insufficient funds');
  await expect(panel.locator('.coaster-info')).toContainText('Track 1 pieces');
});

test.describe('touch construction', () => {
  test.use({ hasTouch: true });

  test('the first tap previews the route and the second tap builds it', async ({ page }) => {
    const panel = await editCoaster(page, 12);
    const complete = panel.getByRole('button', { name: 'Auto-Complete Circuit' });

    await complete.tap();
    await expect(complete).toHaveText(/Auto-Complete Circuit.*\$/);
    await expect(panel.locator('.coaster-info')).toContainText(
      'Track 12 pieces · Circuit incomplete',
    );
    await complete.tap();
    await expect(panel.locator('.coaster-info')).toContainText(
      'Track 14 pieces · Circuit complete',
    );
  });
});
