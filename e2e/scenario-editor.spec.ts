import { expect, test } from './support/test';

test('exports, reopens and plays a scenario authored from the title screen', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Scenario Editor' }).click();
  await expect(page.getByRole('heading', { name: 'Scenario Editor' })).toBeVisible();
  const map = page.getByLabel('Scenario map', { exact: true });
  await expect(map).toBeVisible();
  await page.getByLabel('Map width').fill('36');
  await page.getByLabel('Entrance side').selectOption('west');
  await page.getByLabel('Map tool').selectOption('raise');
  const bounds = (await map.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width * 0.63, bounds.y + bounds.height * 0.25);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width * 0.7, bounds.y + bounds.height * 0.35);
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Undo map edit' })).toBeEnabled();

  await page.getByRole('button', { name: 'Park setup' }).click();
  await page.getByLabel('Scenario name').fill('River Bend Test');
  await page.getByLabel('Starting cash', { exact: true }).fill('4321');
  await page.getByRole('button', { name: 'Objectives and rules' }).click();
  await page.getByRole('combobox', { name: 'Objective', exact: true }).selectOption('guests');
  await page.getByLabel('Target guests').fill('222');

  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save scenario file' }).click();
  const filePath = test.info().outputPath('river-bend.json');
  await (await downloaded).saveAs(filePath);
  await page.getByRole('button', { name: 'Back to title' }).click();
  await page.getByRole('button', { name: 'Scenario Editor' }).click();
  await page.getByRole('button', { name: 'New scenario', exact: true }).click();
  await page.getByLabel('Open scenario file', { exact: true }).setInputFiles(filePath);
  await expect(page.getByRole('status', { name: 'Editor status' })).toContainText(
    'River Bend Test',
  );
  await page.getByRole('button', { name: 'Play scenario' }).click();
  await expect(page.getByRole('button', { name: 'Scenario Editor' })).toBeHidden();
  await expect(page.getByLabel('Park status')).toContainText('$4,321.00');
  await page.getByRole('button', { name: 'Zoo tools' }).click();
  await expect(
    page.getByRole('group', { name: 'Zoo tools' }).getByRole('button', {
      name: 'Biome brush',
    }),
  ).toBeVisible();
});
