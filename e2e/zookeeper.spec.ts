import { startStarterPark } from './footpath-helpers';
import { expect, test } from './support/test';

test('Starter Park can hire keepers and change their orders', async ({ page }, testInfo) => {
  await startStarterPark(page);
  const toolbar = page.locator('.game-toolbar');
  const manageStaff = toolbar.getByRole('button', { name: 'Staff', exact: true });
  const roster = page.getByRole('group', { name: 'Staff', exact: true });
  await manageStaff.click();
  await roster.getByRole('tab', { name: 'Zookeepers' }).click();
  await roster.getByRole('button', { name: 'Hire Zookeeper' }).click();
  const workerButton = roster.getByRole('button', { name: /Open Zookeeper .* details/ });
  await workerButton.click();
  const worker = page.getByRole('group', { name: 'Worker', exact: true });
  await worker.getByRole('tab', { name: 'Orders' }).click();
  await expect(worker.getByRole('group', { name: 'Exhibit assignments' })).toBeVisible();
  await expect(worker.getByRole('button', { name: 'Edit this worker patrol area' })).toBeVisible();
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
