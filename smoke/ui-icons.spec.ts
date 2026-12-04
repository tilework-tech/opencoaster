import { expect, test } from '@playwright/test';

test('UI icon controls keep their accessible names and use native pixel art', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Sandbox' }).click();
  await expect(page.locator('.game-toolbar')).toBeVisible();

  const toolbar = page.locator('.game-toolbar');
  const zoo = toolbar.getByRole('button', { name: 'Zoo tools' });
  await expect(zoo).toBeVisible();
  await zoo.focus();
  await expect(zoo).toHaveAccessibleDescription('Zoo tools');
  const buttons = toolbar.locator('button[data-action]');
  const labels = await buttons.evaluateAll((items) =>
    items.map((item) => item.getAttribute('aria-label')),
  );
  expect(labels).toContain('Pause');
  expect(labels).toContain('New ride');
  expect(labels).toContain('Rotate right');
  expect(labels).toContain('Rotate left');
  expect(labels.slice(labels.indexOf('Rides'), labels.indexOf('Rides') + 2)).toEqual([
    'Rides',
    'Zoo tools',
  ]);
  expect(await toolbar.locator('svg.ui-icon').count()).toBe(0);

  const actionIcons = Object.fromEntries(
    await buttons.evaluateAll((items) =>
      items.map((item) => [
        item.getAttribute('data-action'),
        item.querySelector('img.ui-icon')?.getAttribute('data-icon-id'),
      ]),
    ),
  );
  expect(actionIcons['options']).toBe('options');
  expect(actionIcons['save-load']).toBe('saveLoad');
  expect(actionIcons['ride-select']).toBe('newRide');
  expect(actionIcons['ride-list']).toBe('wheel');
  expect(actionIcons['zoo']).toBe('shelter');

  await toolbar.getByRole('button', { name: 'Game options' }).click();
  const optionTabs = page.locator('.ui-window[data-panel="options"] .ui-tab');
  const optionTabIcons = await optionTabs
    .locator('img.ui-icon')
    .evaluateAll((images) => images.map((image) => image.getAttribute('data-icon-id')));
  expect(optionTabIcons).toEqual(['options', 'sound', 'news', 'view', 'info']);
  expect(new Set(optionTabIcons).size).toBe(5);

  const rendered = await buttons.locator('img.ui-icon').evaluateAll(async (images) => {
    await Promise.all(images.map((image) => image.decode()));
    return images.map((image) => ({
      id: image.getAttribute('data-icon-id'),
      complete: image.complete,
      naturalWidth: image.naturalWidth,
      naturalHeight: image.naturalHeight,
      width: image.getBoundingClientRect().width,
      height: image.getBoundingClientRect().height,
      imageRendering: getComputedStyle(image).imageRendering,
    }));
  });
  expect(rendered.length).toBeGreaterThan(0);
  expect(rendered.every((image) => image.id && image.complete)).toBe(true);
  expect(
    rendered.every(
      (image) => image.naturalWidth === image.width && image.naturalHeight === image.height,
    ),
  ).toBe(true);
  expect(
    rendered.every((image) => Number.isInteger(image.width) && Number.isInteger(image.height)),
  ).toBe(true);
  expect(rendered.every((image) => image.imageRendering === 'pixelated')).toBe(true);

  const speedButtons = toolbar.locator('.toolbar-speed-button');
  expect(await speedButtons.count()).toBe(3);
  expect(
    await speedButtons.evaluateAll((items) =>
      items.every(
        (item) => item.querySelector('img.ui-icon') && item.querySelector('.toolbar-speed-label'),
      ),
    ),
  ).toBe(true);

  await expect(page.locator('.ui-window[data-panel="park"]')).toBeVisible();
  const windowIcons = page.locator('.ui-window img.ui-icon');
  expect(await windowIcons.count()).toBeGreaterThan(0);
  expect(
    await page
      .locator('.ui-titlebtn img.ui-icon')
      .first()
      .evaluate((image) => image.naturalWidth),
  ).toBe(16);
  const windowActions = [
    'view',
    'map',
    'clear',
    'land',
    'water',
    'scenery',
    'paths',
    'ride-select',
    'finance',
    'research',
    'ride-list',
    'park',
    'staff',
    'guests',
    'news',
  ];
  for (const action of windowActions) {
    const window = page.locator(`.ui-window[data-panel="${action}"]`);
    // Toolbar buttons toggle their window; the park window is already open at this point.
    if (!(await window.isVisible())) await toolbar.locator(`[data-action="${action}"]`).click();
    await expect(window).toBeVisible();
    const tabSets = await page.locator('.ui-window').evaluateAll((windows) =>
      windows
        .map((window) => ({
          title: window.querySelector('.ui-title')?.textContent ?? '',
          icons: Array.from(window.querySelectorAll<HTMLImageElement>('.ui-tab img.ui-icon')).map(
            (image) => image.dataset.iconId ?? '',
          ),
        }))
        .filter(({ icons }) => icons.length > 0),
    );
    for (const { title, icons } of tabSets)
      expect(new Set(icons).size, `${title} tab icons`).toBe(icons.length);
  }

  await page.setViewportSize({ width: 800, height: 800 });
  await expect(zoo).toBeInViewport({ ratio: 1 });
  await expect(toolbar.getByRole('button', { name: 'Save / Load' })).toBeInViewport({ ratio: 1 });

  await page.setViewportSize({ width: 412, height: 915 });
  await page.getByRole('button', { name: 'Actions', exact: true }).click();
  await expect(page.locator('#toolbar-actions-menu')).toHaveClass(/open/);
  await expect(zoo).toBeVisible();
  const ridesBounds = await toolbar
    .getByRole('button', { name: 'Rides', exact: true })
    .boundingBox();
  const zooBounds = await zoo.boundingBox();
  expect(zooBounds?.y).toBe(ridesBounds?.y);
  expect(await page.locator('#toolbar-actions-menu img.ui-icon').count()).toBeGreaterThan(0);
  const clockwise = toolbar.getByRole('button', { name: 'Rotate right' });
  await clockwise.focus();
  await expect(clockwise).toHaveAccessibleDescription('Rotate right (Enter or Z)');
  const anticlockwise = toolbar.getByRole('button', { name: 'Rotate left' });
  await anticlockwise.focus();
  await expect(anticlockwise).toHaveAccessibleDescription('Rotate left (Shift+Enter or X)');
});

test('keeps Zoo window controls below the two-row toolbar', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 800 });
  await page.goto('./');
  await page.getByRole('button', { name: 'New game', exact: true }).click();
  await page
    .locator('.scenario-card')
    .filter({ hasText: 'Acacia Reserve' })
    .getByRole('button', { name: 'Start', exact: true })
    .click();
  const toolbar = page.getByRole('navigation', { name: 'Park controls' });
  await expect(page.locator('.hud')).toContainText('tick');
  await toolbar.getByRole('button', { name: 'Zoo tools' }).click();
  await page
    .getByRole('group', { name: 'Zoo tools' })
    .getByRole('button', { name: 'Buy animal' })
    .click();
  const shop = page.getByRole('group', { name: 'Buy animal' });
  await expect(shop.getByRole('listbox', { name: 'Species' }).getByRole('option')).toHaveCount(6);
  const toolbarBox = (await toolbar.boundingBox())!;
  const toolbarBottom = toolbarBox.y + toolbarBox.height;
  expect((await shop.boundingBox())!.y).toBeGreaterThanOrEqual(toolbarBottom);
  await shop.getByRole('button', { name: 'Close Buy animal' }).click();
});
