import { expect, test } from './support/test';

test.use({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true });

test('mobile single-row scrollable toolbar exposes labeled controls with 44px touch targets', async ({
  page,
}) => {
  page.setDefaultTimeout(5_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'Sandbox' }).tap();

  const toolbar = page.locator('.game-toolbar');
  const toolbarBox = (await toolbar.boundingBox())!;
  expect(toolbarBox.height).toBeLessThanOrEqual(50);

  const actions = [
    'Pause',
    'Footpaths',
    'New ride',
    'Rides',
    'Finances',
    'Staff',
    'Park',
    'Save / Load',
  ];
  for (const label of actions) {
    const button = toolbar.getByRole('button', { name: label, exact: true });
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeVisible();
    const size = await button.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    });
    expect(size.width, `${label} width`).toBeGreaterThanOrEqual(44);
    expect(size.height, `${label} height`).toBeGreaterThanOrEqual(44);
  }
  const rides = toolbar.getByRole('button', { name: 'Rides', exact: true });
  await rides.scrollIntoViewIfNeeded();
  await rides.tap();
  await expect(page.locator('[data-panel="ride-list"]')).toBeVisible();
});
