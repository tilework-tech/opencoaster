import { devices, expect, test } from './support/test';
import type { Locator, Page } from '@playwright/test';
import { createTestContext } from './support/test-contexts';

const FOOTER_LINKS = [
  { name: /GitHub.*\(opens in a new tab\)/, href: 'https://github.com/tilework-tech/opencoaster' },
  { name: /Nori.*\(opens in a new tab\)/, href: 'https://noriagentic.com/' },
  {
    name: /Jiro.*\(opens in a new tab\)/,
    href: 'https://noriagentic.com/jiro-ai-engineering-teammate',
  },
];

const MENU_BUTTONS = [
  'New game',
  'Sandbox',
  'Continue',
  'Multiplayer',
  'Scenario Editor',
  'Load game',
  'Import save file',
];

type Box = { x: number; y: number; width: number; height: number };

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  return box!;
}

async function expectFooterLinksBesideMenu(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: 'OpenCoaster' })).toBeVisible();
  const notice = page.getByText(/MIT licensed/);
  await expect(notice).toBeInViewport({ ratio: 1 });
  const license = await boxOf(notice);
  const linkBoxes: Box[] = [];
  for (const { name, href } of FOOTER_LINKS) {
    const link = page.getByRole('link', { name });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', href);
    await expect(link).toHaveAttribute('target', '_blank');
    const rel = (await link.getAttribute('rel')) ?? '';
    expect(rel.split(/\s+/)).toEqual(expect.arrayContaining(['noopener', 'noreferrer']));
    await expect(link).toBeInViewport({ ratio: 1 });
    const logo = link.locator('img');
    await expect(logo).toBeVisible();
    await expect
      .poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
    const src = await logo.evaluate((img: HTMLImageElement) => img.currentSrc);
    expect(new URL(src).origin).toBe(new URL(page.url()).origin);
    const box = await boxOf(link);
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width).toBeLessThanOrEqual(license.x);
    expect(Math.abs(box.y + box.height / 2 - (license.y + license.height / 2))).toBeLessThan(1);
    const previous = linkBoxes.at(-1);
    if (previous) expect(previous.x + previous.width).toBeLessThanOrEqual(box.x);
    linkBoxes.push(box);
  }
  for (const name of MENU_BUTTONS) {
    const buttonBox = await boxOf(page.getByRole('button', { name, exact: true }));
    for (const linkBox of linkBoxes) {
      expect(overlaps(linkBox, buttonBox), `a footer link overlaps ${name}`).toBe(false);
    }
  }
}

test('Watch trailer opens the v1.1 video', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('link', { name: /Watch trailer/ })).toHaveAttribute(
    'href',
    'https://youtu.be/FEvcs4OtOX0',
  );
});

test('desktop menu shows GitHub, Nori and Jiro logos beside the MIT notice', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await expectFooterLinksBesideMenu(page);

  await page.getByRole('button', { name: 'Import save file' }).focus();
  for (const { name } of FOOTER_LINKS) {
    const link = page.getByRole('link', { name });
    await page.keyboard.press('Tab');
    await expect(link).toBeFocused();
    await expect(link).not.toHaveCSS('outline-style', 'none');
  }
  for (const { name } of FOOTER_LINKS) {
    const link = page.getByRole('link', { name });
    const background = await link.evaluate((el) => getComputedStyle(el).backgroundColor);
    await link.hover();
    await expect(link).not.toHaveCSS('background-color', background);
  }

  await page.getByRole('button', { name: 'New game', exact: true }).click();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expectFooterLinksBesideMenu(page);

  await page.getByRole('button', { name: 'Load game', exact: true }).click();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expectFooterLinksBesideMenu(page);
});

for (const device of ['Pixel 8', 'iPhone SE'] as const) {
  test(`the title screen footer links fit beside the menu on ${device}`, async ({ browser }) => {
    const { defaultBrowserType: _browserType, ...options } = devices[device];
    void _browserType;
    const context = await createTestContext(browser, options);
    const page = await context.newPage();
    await page.goto('/');
    await expectFooterLinksBesideMenu(page);
  });
}

test('the title screen footer links keep phone-sized touch targets in landscape', async ({
  browser,
}) => {
  const { defaultBrowserType: _browserType, ...options } = devices['Pixel 7 landscape'];
  void _browserType;
  const context = await createTestContext(browser, options);
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'OpenCoaster' })).toBeVisible();
  for (const { name, href } of FOOTER_LINKS) {
    const link = page.getByRole('link', { name });
    await link.scrollIntoViewIfNeeded();
    // The panel scrolls at fractional offsets, so allow sub-pixel clipping.
    await expect(link).toBeInViewport({ ratio: 0.95 });
    await expect(link).toHaveAttribute('href', href);
    expect((await boxOf(link)).height, `${name} touch target`).toBeGreaterThanOrEqual(44);
  }
});
