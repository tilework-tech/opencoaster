import { expect, test } from './support/test';
import { forceCanvas2D, openPage } from './support/park';

/**
 * A park with lazily loaded rides and stalls (Everbloom Manor: Ferris Wheel, Merry-Go-Round,
 * Spiral Slide, stalls) appears complete: the park stays behind the loading veil until every
 * sprite page its opening view draws has loaded, so no ride or stall pops in after the reveal.
 */
for (const renderer of ['webgl2', 'canvas2d'] as const) {
  test(`${renderer}: a new park is revealed with all of its sprites, without pop-in`, async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const page = await openPage(browser, false);
    if (renderer === 'canvas2d') await forceCanvas2D(page);
    const atlasRequests: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/atlas/')) atlasRequests.push(request.url());
    });

    await page.goto('/');
    // Let the title screen finish its eager terrain pages first, as a returning visitor's cache
    // does: the park's first frames then draw terrain alone, before any snapshot arrives.
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'New game' }).click();
    await page.waitForLoadState('networkidle');
    await page
      .locator('.scenario-card')
      .filter({ hasText: 'Everbloom Manor' })
      .getByRole('button', { name: 'Start', exact: true })
      .click();
    const veil = page.locator('.park-veil');
    // The veil covers the canvas while the rides' atlas pages load.
    await expect(veil).toHaveAttribute('data-state', /loading|ready/);
    await expect(veil).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
    await page.locator('.game-toolbar').getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(veil).toBeHidden();

    expect(await veil.getAttribute('data-timed-out')).toBe('false');
    const revealSprites = Number(await veil.getAttribute('data-reveal-sprites'));
    // The flagship rides and stalls are drawn in the revealed frame, colour and heights loaded.
    for (const category of ['flat-rides-ferris-wheel', 'flat-rides-merry-go-round', 'stalls']) {
      expect(atlasRequests.some((url) => url.includes(`/atlas/${category}-`))).toBe(true);
      expect(
        atlasRequests.some((url) => url.includes(`/atlas/${category}-`) && /\.depth\./.test(url)),
      ).toBe(true);
    }

    // Nothing appears later: once paused, later frames draw no more sprites than the first.
    await page.waitForTimeout(3_000);
    const hud = (await page.locator('.hud').textContent()) ?? '';
    const later = Number(/sprites (\d+)/.exec(hud)?.[1] ?? NaN);
    expect(later).toBeGreaterThan(0);
    expect(later).toBeLessThanOrEqual(Math.ceil(revealSprites * 1.02) + 4);
  });
}
