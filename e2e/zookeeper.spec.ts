import { serialize } from '../src/save/save';
import { createStarterWorld, startStarterPark } from './footpath-helpers';
import { expect, test } from './support/test';

test('zoo parks can hire keepers and change their orders', async ({ page }, testInfo) => {
  await startStarterPark(page);
  const toolbar = page.locator('.game-toolbar');
  const manageStaff = toolbar.getByRole('button', { name: 'Staff', exact: true });
  const roster = page.getByRole('group', { name: 'Staff', exact: true });
  await manageStaff.click();
  await expect(roster.getByRole('tab', { name: 'Zookeepers' })).toBeHidden();

  const world = createStarterWorld();
  world.scenario.zoo = { enabled: true };
  await page.goto('/');
  await page.getByRole('button', { name: 'Import save file' }).click();
  await page.locator('[aria-label="Title screen"] input[type="file"]').setInputFiles({
    name: 'keeper-park.ocsave',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(serialize(world)),
  });
  await expect(page.getByRole('button', { name: 'Import save file' })).toBeHidden();

  await manageStaff.click();
  await roster.getByRole('tab', { name: 'Zookeepers' }).click();
  await roster.getByRole('button', { name: 'Hire Zookeeper' }).click();
  const workerButton = roster.getByRole('button', { name: /Open Zookeeper .* details/ });
  await workerButton.click();
  const worker = page.getByRole('group', { name: 'Worker', exact: true });
  await worker.getByRole('tab', { name: 'Orders' }).click();
  const feed = worker.getByRole('checkbox', { name: 'Feed animals' });
  await expect(feed).toBeChecked();
  await feed.uncheck();
  await expect(feed).not.toBeChecked();
  await expect(worker.getByRole('checkbox', { name: 'Clean exhibits' })).toBeChecked();
  await testInfo.attach('keeper orders', {
    body: await worker.screenshot(),
    contentType: 'image/png',
  });
});
