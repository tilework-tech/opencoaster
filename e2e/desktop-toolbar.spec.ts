import { forceCanvas2D, startStarterPark } from './support/park';
import { expect, test } from './support/test';
import type { Locator, Page } from './support/test';

test.use({ serviceWorkers: 'block' });

const size = (width: number) => ({ width, height: width === 1280 ? 800 : 720 });

async function bounds(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Expected visible park interface element');
  return box;
}

async function drag(page: Page, handle: Locator, x: number, y: number) {
  const box = await bounds(handle);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 4 });
  await page.mouse.up();
}

for (const width of [1280, 960]) {
  test(`keeps desktop chrome readable with several windows open at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(size(width));
    if (width === 960) await forceCanvas2D(page);
    await startStarterPark(page);
    const toolbar = page.getByRole('navigation', { name: 'Park controls' });
    const action = (name: string) => toolbar.getByRole('button', { name, exact: true });
    const options = action('Game options');
    const compass = toolbar.getByRole('img', { name: 'North is up' });
    const performance = page.locator('.hud');
    const objective = page.locator('.objective-strip');
    const park = page.getByRole('group', { name: 'Park', exact: true });
    await options.click();
    await page.getByRole('tab', { name: 'Display' }).click();
    await page.getByRole('checkbox', { name: 'Performance overlay' }).check();
    await page.getByRole('button', { name: 'Close Options' }).click();

    await action('Staff').click();
    await action('Rides').click();
    await action('Zoo tools').click();
    await options.click({ trial: true });
    await expect
      .poll(async () => {
        const [hud, direction] = await Promise.all([bounds(performance), bounds(compass)]);
        return hud.x + hud.width <= direction.x;
      })
      .toBe(true);
    await expect
      .poll(async () => {
        const [strip, window] = await Promise.all([bounds(objective), bounds(park)]);
        return window.y >= strip.y + strip.height;
      })
      .toBe(true);

    const rides = await bounds(action('Rides'));
    const zoo = await bounds(action('Zoo tools'));
    expect(zoo.y).toBe(rides.y);
    expect(zoo.x - (rides.x + rides.width)).toBeLessThan(5);
    expect(zoo.x).toBeGreaterThanOrEqual(rides.x + rides.width);

    const headers: string[] = [];
    for (const name of ['Park', 'Staff', 'Rides and attractions', 'Zoo tools']) {
      const group = page.getByRole('group', { name, exact: true });
      const top = await bounds(toolbar);
      expect((await bounds(group)).y).toBeGreaterThanOrEqual(top.y + top.height);
      const title = group.getByText(name, { exact: true });
      headers.push(
        await title.evaluate(
          (element) => getComputedStyle(element.closest('header')!).backgroundImage,
        ),
      );
      const frame = await group.evaluate((element) => {
        const styles = getComputedStyle(element);
        return { border: styles.borderTopWidth, shadow: styles.boxShadow };
      });
      expect(frame.border).toBe('1px');
      expect(frame.shadow).toContain('inset');
      await expect
        .poll(
          () =>
            title.evaluate((element) => {
              const text = document.createRange();
              text.selectNodeContents(element);
              const { x, y, width, height } = text.getBoundingClientRect();
              const header = element.closest('header')!;
              const rect = header.getBoundingClientRect();
              return (
                [x + 1, x + width / 2, x + width - 1].every((sample) =>
                  element.contains(document.elementFromPoint(sample, y + height / 2)),
                ) &&
                [rect.left + 1, rect.left + rect.width / 2, rect.right - 1].every((sample) =>
                  header.contains(document.elementFromPoint(sample, rect.top + rect.height / 2)),
                )
              );
            }),
          { message: `${name} title text stays uncovered` },
        )
        .toBe(true);
      await group
        .getByRole('button', { name: `Close ${name}`, exact: true })
        .click({ trial: true });
    }
    expect(headers.every((header) => header.startsWith('linear-gradient('))).toBe(true);
    expect(new Set(headers).size).toBe(4);
  });
}

test('drags and resizes a desktop window within the usable area across the toolbar breakpoint', async ({
  page,
}) => {
  await startStarterPark(page);
  const toolbar = page.getByRole('navigation', { name: 'Park controls' });
  const park = page.getByRole('group', { name: 'Park', exact: true });
  const header = park.getByText('Park', { exact: true });
  await drag(page, header, 140, 0);

  await page.setViewportSize(size(960));
  await expect
    .poll(async () => {
      const [window, controls, objective] = await Promise.all([
        bounds(park),
        bounds(toolbar),
        bounds(page.locator('.objective-strip')),
      ]);
      return window.y - Math.max(controls.y + controls.height, objective.y + objective.height);
    })
    .toBeGreaterThanOrEqual(0);
  const twoRows = await bounds(toolbar);
  await drag(page, park.getByRole('button', { name: 'Resize Park window' }), 940, 718);
  const resized = await bounds(park);
  const status = await bounds(page.getByRole('button', { name: 'Cash', exact: true }));
  expect(resized.height).toBeGreaterThan(300);
  expect(resized.y + resized.height).toBeLessThanOrEqual(status.y);
  await park.getByRole('button', { name: 'Close Park' }).click({ trial: true });

  await page.setViewportSize(size(1280));
  const oneRow = await bounds(toolbar);
  expect(oneRow.height).toBeLessThan(twoRows.height);
  await drag(page, header, 140, 0);
  expect((await bounds(park)).y).toBeLessThan(resized.y);
});

test('exposes toolbar and ticker hints on hover and focus without trapping Tab', async ({
  page,
}) => {
  await startStarterPark(page);
  const toolbar = page.getByRole('navigation', { name: 'Park controls' });
  const rides = toolbar.getByRole('button', { name: 'Rides', exact: true });
  const zoo = toolbar.getByRole('button', { name: 'Zoo tools' });
  const map = page.getByRole('group', { name: 'Map', exact: true });
  await rides.hover();
  await rides.focus();
  await page.mouse.move(0, 200);
  await expect(page.getByRole('tooltip')).toHaveText('Rides (I)');
  await page.keyboard.press('Tab');
  await expect(zoo).toBeFocused();
  await expect(page.getByRole('tooltip')).toHaveText('Zoo tools');
  await expect(zoo).toHaveAccessibleDescription('Zoo tools');
  await expect(map).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await page.keyboard.press('Shift+Tab');
  await expect(rides).toBeFocused();

  await toolbar.getByRole('button', { name: 'Map', exact: true }).hover();
  await expect(page.getByRole('tooltip')).toHaveText('Map (K)');
  await page.keyboard.press('k');
  await expect(map).toBeVisible();

  const ticker = page.getByRole('button', { name: 'Welcome to your park' });
  await ticker.hover();
  await expect(page.getByRole('tooltip')).toHaveText('Welcome to your park');
  await expect(ticker).toHaveAccessibleDescription('Welcome to your park');
  await page.getByRole('tooltip').hover();
  await expect(page.getByRole('tooltip')).toBeVisible();
});
